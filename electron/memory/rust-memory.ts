// Requests and answers of the Rust memory calls (group `memory`, crates/agentlas-core-node/src/memory.rs). One JSON request per store operation; everything the
// originals read from the process (clock, working directory, agent root, special agents, ruleset, project-path keys) goes in the request, exactly as the crate
// harness feeds it (agentlas-core/crates/memory-desktop/examples/md2_jsonl.rs). The callers are in stores.ts, store-write.ts, store-set.ts, forget-stores.ts and
// pick Rust or TypeScript per call through `rustCall` / `rustCallExclusive` (electron/rust-core/gate.ts).
//
// Never imports stores.ts (they import this file); `./database` is loaded lazily (the product database is Electron-side).
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { agentHomeRoot } from "../agents/home";
import { rustMode } from "../rust-core/gate";
import { loadRustCore } from "../rust-core/loader";
import { loadCuratorRuleset } from "./curator-rules";
import { projectPathKey } from "./project-index";
import { specialStoreAgentIds } from "./special-store-agents";

const AGENT_FOLDER_ENV = "AGENTLAS_MEMORY_AGENT_FOLDER"; // same value as stores.ts AGENT_FOLDER_ENV

export interface MemoryContext { memoryRoot: string; owner: string; rootDb: Database.Database }

/** stores.ts bumps this whenever its agent-folder index is rebuilt: the Rust side then rebuilds its own, so the two caches never disagree for long. */
let agentIndexEpoch = 0;
export function noteAgentIndexRebuilt(): void { agentIndexEpoch += 1; }

let rulesetSent: string | null = null;
/** After any Rust failure the next call sends the ruleset again. */
export function forgetRulesetSent(): void { rulesetSent = null; }

let loadable: { revocations: boolean; stamp: boolean } | null = null;
/** `require("./revocations")` / `("./classification")` work in this build (the original loads them late inside try/catch: stores.ts memoryOwnerKey, forgetStampRules). */
export function loadableFlags(): { revocations: boolean; stamp: boolean } {
  if (loadable) return loadable;
  const works = (name: string): boolean => { try { require(name); return true; } catch { return false; } };
  const revocations = works("./revocations");
  loadable = { revocations, stamp: revocations && works("./classification") };
  return loadable;
}

function hostBlock(projectPaths: ReadonlyArray<string | null | undefined>): Record<string, unknown> {
  const pathKeys: Record<string, string> = {};
  for (const p of projectPaths) if (typeof p === "string" && p && pathKeys[p] === undefined) { try { pathKeys[p] = projectPathKey(p); } catch { /* the Rust call then fails and TypeScript answers */ } }
  const flags = loadableFlags();
  const host: Record<string, unknown> = {
    now: new Date().toISOString(),
    cwd: process.cwd(),
    agentRoot: agentHomeRoot(),
    agentFolderEnv: process.env[AGENT_FOLDER_ENV],
    special: specialStoreAgentIds(),
    revocationsLoadable: flags.revocations,
    stampLoadable: flags.stamp,
    pathKeys,
    agentIndexEpoch,
  };
  try {
    const { ruleset, sha } = loadCuratorRuleset();
    host.rulesetSha = sha;
    if (rulesetSent !== sha) { host.ruleset = ruleset; rulesetSent = sha; }
  } catch { host.rulesetNone = true; host.rulesetSha = ""; }
  return host;
}

/** The root memory store file behind `rootDb` (a facade over the product connection) when this call can use Rust: no open transaction, the file exists and is under the context's memory root. Null otherwise. */
export function rootFileOf(context: MemoryContext): string | null {
  try {
    if ((context.rootDb as { inTransaction?: boolean } | null | undefined)?.inTransaction) return null; // one transaction never spans both languages
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const file = (require("./database") as typeof import("./database")).memoryStorePath(context.owner);
    const base = path.resolve(context.memoryRoot) + path.sep;
    return path.resolve(file).startsWith(base) && fs.existsSync(file) ? file : null;
  } catch { return null; }
}

function call(name: "memoryReadUnion" | "memoryOpenForWrite" | "memoryForgetCatchUp" | "memorySetStores" | "memoryStoreForRow" | "memoryCloseStores" | "memoryReadAgentOwnRows" | "memoryStoreSkips" | "memoryUnionFingerprint", request: unknown): any {
  const core = loadRustCore();
  if (!core) throw new Error("rust_core_unavailable");
  try { return JSON.parse(core[name](JSON.stringify(request))); } catch (error) { forgetRulesetSent(); throw error; }
}

const cellOf = (value: unknown): unknown => {
  if (value && typeof value === "object") {
    const tagged = value as { b?: string; n?: string };
    if (typeof tagged.b === "string") return Buffer.from(tagged.b, "hex");
    if (typeof tagged.n === "string") return Number(tagged.n);
  }
  return value;
};
const rowOf = (pairs: Array<[string, unknown]>): Record<string, unknown> => { const row: Record<string, unknown> = {}; for (const [k, v] of pairs) row[k] = cellOf(v); return row; };

export function rustReadUnion(context: MemoryContext, rootFile: string, scope: { agentId?: string | null; projectPath?: string | null; projectId?: string | null },
  query: { actors: readonly (string | null)[]; projectPath: string | null; ids: readonly string[] | null }): { rows: Array<Record<string, unknown>>; notes: string[]; unread: string[] } {
  const out = call("memoryReadUnion", { memoryRoot: context.memoryRoot, owner: context.owner, rootFile, host: hostBlock([scope.projectPath, query.projectPath]),
    scope: { agentId: scope.agentId ?? null, projectPath: scope.projectPath ?? null, projectId: scope.projectId ?? null }, query });
  return { rows: (out.rows as Array<Array<[string, unknown]>>).map(rowOf), notes: out.notes, unread: out.unread };
}

export function rustReadAgentOwnRows(context: MemoryContext, rootFile: string, agentId: string, limit: number): Array<Record<string, unknown>> {
  const out = call("memoryReadAgentOwnRows", { memoryRoot: context.memoryRoot, owner: context.owner, rootFile, host: hostBlock([]), agentId, limit });
  return (out.rows as Array<Array<[string, unknown]>>).map(rowOf);
}

type ScopeShape = { agentId?: string | null; projectPath?: string | null; projectId?: string | null };
const scopeOf = (scope: ScopeShape): ScopeShape => ({ agentId: scope.agentId ?? null, projectPath: scope.projectPath ?? null, projectId: scope.projectId ?? null });

export function rustStoreSkips(context: MemoryContext, rootFile: string, scope: ScopeShape): Array<{ kind: string; code: string }> {
  return call("memoryStoreSkips", { memoryRoot: context.memoryRoot, owner: context.owner, rootFile, host: hostBlock([scope.projectPath]), scope: scopeOf(scope) }).skips;
}

export function rustUnionFingerprint(context: MemoryContext, rootFile: string, scope: ScopeShape): string {
  return call("memoryUnionFingerprint", { memoryRoot: context.memoryRoot, owner: context.owner, rootFile, host: hostBlock([scope.projectPath]), scope: scopeOf(scope) }).fingerprint;
}

export function rustOpenForWrite(context: MemoryContext, rootFile: string, ref: { kind: string; key: string | null; path: string }, tempSuffix: string): { ok: boolean; code: string | null } {
  return call("memoryOpenForWrite", { memoryRoot: context.memoryRoot, owner: context.owner, rootFile, host: hostBlock([]), ref, tempSuffix });
}

export interface CatchUpAnswer { opened: number; skipped: string[]; upToDate: boolean; ran: boolean; codes: string[]; enum: { listings: number; statted: number } }
export function rustForgetCatchUp(context: MemoryContext, rootFile: string): CatchUpAnswer {
  return call("memoryForgetCatchUp", { memoryRoot: context.memoryRoot, owner: context.owner, rootFile, host: hostBlock([]) });
}

export function rustSetStores(context: { memoryRoot: string; owner: string }, agentId: string | null | undefined): { stores: Array<{ ref: { kind: string; key: string | null; path: string }; mtimeMs: number; size: number; ctimeMs: number }>; enum: { listings: number; statted: number } } {
  const filter = agentId === undefined ? { all: true } : agentId === null ? { none: true } : { agent: agentId };
  return call("memorySetStores", { memoryRoot: context.memoryRoot, owner: context.owner, host: hostBlock([]), filter });
}

export function rustStoreForRow(context: { memoryRoot: string; owner: string; layout: string }, row: Record<string, unknown>, hint: string | null | undefined): { store: { kind: string; key: string | null; path: string }; stay: string | null } {
  const out = call("memoryStoreForRow", { memoryRoot: context.memoryRoot, owner: context.owner, layout: context.layout, host: hostBlock([row.projectPath as string | undefined]),
    row: JSON.parse(JSON.stringify(row)), hint: hint ?? null });
  return { store: out.ref, stay: out.stay };
}

export interface RevokeAnswer { receipt: Record<string, unknown> | null; codes: string[]; cleanupQueued: boolean; enum: { listings: number; statted: number } }
/** `revokeOneMemoryEntry` in Rust: ONE immediate transaction for the stamp, then the other stores' completion. `host` answers the Electron-side calls (revocations.ts). */
export function rustRevokeOne(context: MemoryContext, rootFile: string, id: string, agent: string, opts: Record<string, boolean>, subNatives: Record<string, string>, host: (call: string) => string): RevokeAnswer {
  const core = loadRustCore();
  if (!core) throw new Error("rust_core_unavailable");
  try {
    return JSON.parse(core.memoryRevokeOne(JSON.stringify({ memoryRoot: context.memoryRoot, owner: context.owner, rootFile, host: hostBlock([]), id, agent, opts, subNatives }), host)) as RevokeAnswer;
  } catch (error) { forgetRulesetSent(); throw error; }
}

/** The synchronous sweeps of store-delete.ts in Rust (`op`: projectRows | agentRowsRoot | projectAgentRowsRoot | accountStore | absorbed). `host` answers the Electron-side calls. */
export function rustStoreDelete(context: MemoryContext, rootFile: string, op: string, args: Record<string, unknown>, projectPaths: ReadonlyArray<string | null | undefined>, host: (call: string) => string): { out: unknown; cleanupQueued: boolean } {
  const core = loadRustCore();
  if (!core) throw new Error("rust_core_unavailable");
  try {
    return JSON.parse(core.memoryStoreDelete(JSON.stringify({ memoryRoot: context.memoryRoot, owner: context.owner, rootFile, host: hostBlock(projectPaths), op, ...args }), host));
  } catch (error) { forgetRulesetSent(); throw error; }
}

/** Closes the handles the addon keeps (the TypeScript close functions call this too, so a deleted or moved store is released in both). Never throws. */
export function rustCloseStores(request: { all: true } | { under: string } | { file: string }): void {
  if (rustMode("memory") === "off") return; // off: the addon is not even loaded
  const core = loadRustCore();
  if (!core) return;
  try {
    const host = "under" in request ? { host: hostBlock([]) } : {};
    core.memoryCloseStores(JSON.stringify({ ...request, ...host }));
  } catch { /* nothing open there, or no addon */ }
}
