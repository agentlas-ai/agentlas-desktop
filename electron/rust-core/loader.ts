// Loader of the Rust addon `agentlas-core` (one napi-rs addon, crates/agentlas-core-node in agentlas-core). Electron Main only: the
// renderer never loads it, and nothing here imports Electron (the daemon and the terminal engine host may use it too).
//
// The addon is optional by design. A missing file for this platform, a wrong ABI, a load error: the answer is `null` and every caller
// keeps its TypeScript path. Nothing in this file throws.
//
// Where the file is looked for (first hit wins):
//   1. AGENTLAS_RUST_CORE_PATH (tests, one-off diagnosis; "none" forces "no addon")
//   2. <process.resourcesPath>/native/agentlas-core/agentlas-core.node   (packaged app: electron-builder extraResources)
//   3. <repo>/build-resources/native/agentlas-core/<os>-<arch>/agentlas-core.node   (development tree)
import * as fs from "node:fs";
import * as path from "node:path";

/** The functions of the addon this product calls (see crates/agentlas-core-node/src). */
export interface RustCore {
  coreInfo(): string;
  contextDecideSessionBudget(kind: string | null | undefined, lastInputTokens: number | null | undefined, lastCachedInputTokens: number | null | undefined,
    windowTokens: number | null | undefined, turnsOnThread: number | null | undefined, compactions: number | null | undefined, idleMs: number | null | undefined,
    prefixChanged: boolean, processRestarted: boolean): string;
  contextRotateAtTokens(windowTokens: number | null | undefined): number | null;
  contextCompactionLimit(windowTokens: number | null | undefined): number | null;
  contextEstimateTokens(text: string): number;
  memoryApproxTokens(text: string): number;
  memoryBlockKey(text: string): string;
  rankHybridLocal(inputJson: string): string;
  rankHybridLocalPacked(metaJson: string, vectors: Float64Array): string;
  lexicalOverlap(query: string, document: string): number;
  recallV2(inputJson: string): string;
  hashingEmbed(text: string, dimensions?: number | null, profile?: "reference" | "server" | "desktop" | null): Float64Array;
  contentHash(text: string): string;
  bridgeSanitizeText(value: string, maxBytes: number): string;
  bridgeSanitizeMailText(value: string, maxBytes: number): string;
  bridgeSanitizeMailLine(value: string, maxBytes: number): string;
  bridgeTruncateUtf8(value: string, maxBytes: number): string;
  bridgeRepairUtf16(value: string): string;
  bridgeCall(name: string, argsJson: string): string;
  // group bridge, service granularity (crates/agentlas-core-node/src/bridge.rs): one JSON request in, one JSON answer out ({"r": value} or {"e": "Name: message"})
  bridgeHistoryPage(requestJson: string): string;
  bridgePushPlan(requestJson: string): string;
  bridgeGoalPush(requestJson: string): string;
  bridgeLongOps(requestJson: string): string;
  /** The authority request port, one replay step (agentlas-core desktop-bridge authority_wire.rs); see mobile-bridge/authority-rust.ts. */
  bridgeAuthority(requestJson: string): string;
  bridgeConnectors(requestJson: string): string;
  bridgeServerFrame(requestJson: string): string;
  bridgeWireTables(): string;
  // group runtime (crates/agentlas-core-node/src/runtime.rs): one operation by name on a JSON array of arguments
  runtimeCall(name: string, argsJson: string): string;
  // group one (crates/agentlas-core-node/src/one.rs): one decision of electron/one/* (oneCall) or electron/long-run/* + shared/auto-goal (longrunCall) by harness name, on the JSON object of its named arguments
  oneCall(name: string, argsJson: string): string;
  longrunCall(name: string, argsJson: string): string;
  // group act (crates/agentlas-core-node/src/act.rs, crate screen-act): one screen-act function by name, JSON in, JSON out
  screenActCall(name: string, argsJson: string): string;
  // group memory (crates/agentlas-core-node/src/memory.rs): one JSON request in, one JSON answer out, all synchronous
  memoryReadUnion(requestJson: string): string;
  memoryOpenForWrite(requestJson: string): string;
  memoryForgetCatchUp(requestJson: string): string;
  memorySetStores(requestJson: string): string;
  memoryStoreForRow(requestJson: string): string;
  memoryCloseStores(requestJson: string): string;
  memoryReadAgentOwnRows(requestJson: string): string;
  memoryStoreSkips(requestJson: string): string;
  memoryUnionFingerprint(requestJson: string): string;
  memoryRevokeOne(requestJson: string, host: (call: string) => string): string;
  memoryStoreDelete(requestJson: string, host: (call: string) => string): string;
}

export interface RustCoreStatus { available: boolean; path: string | null; reason: string | null; info: unknown }

const OS_DIR: Record<string, string> = { darwin: "mac", win32: "win", linux: "linux" };

/** Candidate file paths, most specific first. Exported for the tests. */
export function rustCoreCandidates(env: NodeJS.ProcessEnv = process.env, resourcesPath: string | undefined = (process as { resourcesPath?: string }).resourcesPath): string[] {
  const forced = env.AGENTLAS_RUST_CORE_PATH;
  if (forced === "none") return [];
  if (forced) return [forced];
  const out: string[] = [];
  if (resourcesPath) out.push(path.join(resourcesPath, "native", "agentlas-core", "agentlas-core.node"));
  const osDir = OS_DIR[process.platform];
  if (osDir) {
    // dist/electron/rust-core -> repo root is three levels up; electron/rust-core (tsx) is two.
    // Only the one that matches how this file runs is probed, so nothing outside the repo (or the app bundle) is ever touched.
    const compiled = path.basename(path.dirname(path.dirname(__dirname))) === "dist";
    const up = compiled ? ["..", "..", ".."] : ["..", ".."];
    out.push(path.join(__dirname, ...up, "build-resources", "native", "agentlas-core", `${osDir}-${process.arch}`, "agentlas-core.node"));
  }
  return out;
}

let cached: { core: RustCore | null; status: RustCoreStatus } | null = null;

export function isRendererProcess(): boolean {
  return (process as { type?: string }).type === "renderer";
}

function loadOnce(): { core: RustCore | null; status: RustCoreStatus } {
  if (isRendererProcess()) return { core: null, status: { available: false, path: null, reason: "renderer", info: null } };
  const candidates = rustCoreCandidates();
  if (!candidates.length) return { core: null, status: { available: false, path: null, reason: "disabled", info: null } };
  let lastReason = "no addon file for this platform";
  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) continue;
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const core = require(file) as RustCore;
      if (typeof core?.coreInfo !== "function") { lastReason = "not an agentlas-core addon"; continue; }
      let info: unknown = null;
      try { info = JSON.parse(core.coreInfo()); } catch { /* info is a diagnostic only */ }
      return { core, status: { available: true, path: file, reason: null, info } };
    } catch (error) {
      lastReason = `load failed: ${(error as { code?: string })?.code ?? "error"}`;
    }
  }
  return { core: null, status: { available: false, path: null, reason: lastReason, info: null } };
}

/** The addon, or null when it is not available on this machine. Never throws; loads once. */
export function loadRustCore(): RustCore | null {
  if (!cached) cached = loadOnce();
  return cached.core;
}

export function rustCoreStatus(): RustCoreStatus {
  if (!cached) cached = loadOnce();
  return cached.status;
}

/** The status when a load was already attempted in this process, else null. Never triggers a load (diagnostics must not change when the addon loads). */
export function rustCoreStatusIfLoaded(): RustCoreStatus | null { return cached ? cached.status : null; }

/** Tests only. */
export function resetRustCoreForTests(): void { cached = null; }
