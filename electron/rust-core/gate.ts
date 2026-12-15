// The switch in front of every Rust call.
//
//   AGENTLAS_RUST_<GROUP> = off | shadow | on        groups: CONTEXT, RECALL, EMBED, BRIDGE, RUNTIME, ONE, MEMORY
//   AGENTLAS_RUST_CORE    = off | shadow | on        master default for every group that has no variable of its own
//
//   off     the TypeScript path only; the addon is not even loaded.
//   shadow  the TypeScript answer is returned; the Rust answer is computed too and compared. A difference is counted and written to
//           the log once per kind (function name, two short hashes, two lengths: never the text, never a path).
//   on      the Rust answer is returned; any Rust failure (no addon, an error, a panic) falls back to the TypeScript path for that call.
//
// one: on (crates/desktop-one, crates/desktop-longrun; scripts/rust-core-one-test.ts identical through off / shadow / on in UTC, Asia/Seoul, Asia/Kolkata; a call that parses a zone-less date-time stays on TypeScript when the zone is not a fixed-offset one, see one-call.ts localZoneIsFixed).
// runtime: on (crates/desktop-runtime; scripts/rust-core-runtime-test.ts identical through off / shadow / on, the extra cost is 1-20 microseconds per call, a per-turn total far below a millisecond; the Rust answer is the TypeScript answer except where the original throws, then TypeScript throws it).
// Defaults: on for context and recall (harness green, shadow test identical through off / shadow / on, a Rust failure falls back per
// call); bridge on at service granularity (one native call per page, push plan, list or frame; FUNCTION_CAPS holds sanitizeMobileBridgeText at shadow);
// off for embed (no call site yet); memory on, except where PLATFORM_CAPS says otherwise (win32). A missing addon is `off` for every group, silently,
// with the reason in `rustCoreStatus()`. A call that WRITES a store goes through `rustCallExclusive`: Rust or TypeScript per call, never both (shadow = TypeScript).
import { createHash } from "node:crypto";
import { loadRustCore, rustCoreStatus, rustCoreStatusIfLoaded, type RustCore } from "./loader";

export type RustGroup = "context" | "recall" | "embed" | "bridge" | "runtime" | "one" | "memory";
export type RustMode = "off" | "shadow" | "on";

const DEFAULTS: Record<RustGroup, RustMode> = { context: "on", recall: "on", embed: "off", bridge: "on", runtime: "on", one: "on", memory: "on" };
/**
 * A mode a platform cannot leave, whatever the variables say (data, not scattered ifs). memory on win32: the crate compiles for Windows (cfg branches,
 * checked with `cargo check --target x86_64-pc-windows-msvc`) but its harness has never run on Windows and its path helpers are the POSIX flavour of
 * Node's `path`. Lift this entry only after a Windows run of bench/memory-desktop exists.
 */
const PLATFORM_CAPS: Partial<Record<RustGroup, Partial<Record<NodeJS.Platform, RustMode>>>> = { memory: { win32: "off" } };

function parseMode(value: string | undefined): RustMode | null {
  const v = (value ?? "").trim().toLowerCase();
  return v === "off" || v === "shadow" || v === "on" ? v : null;
}

export function rustMode(group: RustGroup, env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): RustMode {
  return PLATFORM_CAPS[group]?.[platform] ?? parseMode(env[`AGENTLAS_RUST_${group.toUpperCase()}`]) ?? parseMode(env.AGENTLAS_RUST_CORE) ?? DEFAULTS[group];
}

export interface RustCounters { calls: number; compared: number; mismatches: number; rustErrors: number; fallbacks: number }
const counters = new Map<string, RustCounters>();
const counterGroups = new Map<string, RustGroup>();
/** The mode in force at the most recent counted call of each function (the diagnostics line names what actually ran, not what the variables say now). */
const counterModes = new Map<string, RustMode>();
const reported = new Set<string>();

function counterOf(fn: string, group: RustGroup): RustCounters {
  let c = counters.get(fn);
  if (!c) { c = { calls: 0, compared: 0, mismatches: 0, rustErrors: 0, fallbacks: 0 }; counters.set(fn, c); counterGroups.set(fn, group); }
  return c;
}

export function rustCounters(): Record<string, RustCounters> { return Object.fromEntries(counters); }
/** Tests only. */
export function resetRustCountersForTests(): void { counters.clear(); counterGroups.clear(); counterModes.clear(); reported.clear(); sampleSeen.clear(); }

const shortHash = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 8);

let logSink: (line: string) => void = (line) => console.warn(line);
/** Tests only: where the once-per-kind lines go. */
export function setRustLogSinkForTests(sink: ((line: string) => void) | null): void { logSink = sink ?? ((line) => console.warn(line)); }

function logOnce(kind: string, line: string): void {
  if (reported.has(kind)) return;
  reported.add(kind);
  try { logSink(line); } catch { /* logging never breaks a call */ }
}

export interface RustCallOptions<T> {
  /** Answers equal. Default: JSON text equality (numbers by their text, so -0 and 0 differ only if the text does). */
  equal?: (ts: T, rust: T) => boolean;
  /** Text the hashes and lengths in the log line are made of. Default JSON.stringify. Never logged itself. */
  digest?: (value: T) => string;
  /** False = this call is not eligible for Rust (too long, odd type): the TypeScript path answers, nothing is counted as a difference. */
  eligible?: boolean;
  /** Shadow only: compare the first `always` calls of this function, then one in `every`. Bounds the cost of a hot function. */
  sample?: { always: number; every: number };
}

const sampleSeen = new Map<string, number>();
function sampled(fn: string, sample: { always: number; every: number } | undefined): boolean {
  if (!sample) return true;
  const n = (sampleSeen.get(fn) ?? 0) + 1;
  sampleSeen.set(fn, n);
  return n <= sample.always || n % sample.every === 0;
}

const defaultDigest = (value: unknown): string => { try { return JSON.stringify(value) ?? "undefined"; } catch { return "unserializable"; } };

/**
 * One guarded call. `ts` is the original path, `rust` the addon path (it may throw). Returns the TypeScript answer in `off` and
 * `shadow`, the Rust answer in `on` (the TypeScript answer when Rust is unavailable or throws).
 */
/** Functions held below their group's mode until an open difference is explained (data, not scattered ifs). on > shadow > off: the lower wins.
 *  Empty now: the one runtime.codex.resolve difference was a V8 JSON.parse bug in the harness input (escaped non-ASCII key),
 *  not in codex.ts or Rust; the harness now writes non-ASCII literally and 20,000 cases × 10 seeds are identical. */
let FUNCTION_CAPS: Readonly<Record<string, RustMode>> = {
  // one (electron/one, electron/long-run; scripts/rust-core-one-test.ts, 83 functions identical through off / shadow / on in UTC, Asia/Seoul and Asia/Kolkata): every wired function adds 1-70 us per call
  //   on the harness cases (JSON in, native call, canonical answer out), except this one, held below the group:
  // one.home-mirror.waitingItemsOf: +76 to +159 us on the harness's large lists (100+ items), over the 100 us bar, and only home-mirror itself calls it per mirror pass: shadow until a list-level call exists.
  "one.home-mirror.waitingItemsOf": "shadow",
  // runtime.hosted selection (runtime/selection.ts): answers equal (scripts/rust-core-hosted-test.ts), but each call re-sends the whole runtime state list and costs
  //   +122 us (role_priority), +187 us (next_runnable) and +206 us (select_targets) per call under load (five quiet runs, spread under 5%), over the
  //   100 us bar: shadow until one native call takes the state list once per selection pass.
  "runtime.hosted.role_priority": "shadow",
  "runtime.hosted.next_runnable": "shadow",
  "runtime.hosted.select_targets": "shadow",
  // bridge, service granularity: the group is on; this one stays shadow.
  // sanitizeMobileBridgeText: the regex engine is no longer the cost (a history page sanitizes in 118 us against 587 us in V8); the native call itself is
  //   (+7 us at 80 units, +20 us at 340, against 1.3 and 3.6 us in V8), and projector.ts makes ~41 such calls per history page, so it stays shadow until a page-level service takes the page's texts in one call.
  // connectorsList is no longer capped: 1.5x TypeScript quiet, median 0.9-1.6x under load (+60-90 us per list, scripts/rust-core-bridge-test.ts), within the 2x budget.
  sanitizeMobileBridgeText: "shadow",
  // authorityRequest (mobile-bridge/authority-rust.ts) is no longer capped: the real authority, real store and real services were driven TS vs Rust on
  //   identical scratch state: 22 method cases, no difference in value or error text, 6286 Rust answers with 0 fallbacks, +0.04-0.4 ms per request (runtime.detect +5 ms).
};
/** Tests only: replaces the caps (the bridge test times the Rust answers of the capped functions). */
export function setFunctionCapsForTests(caps: Readonly<Record<string, RustMode>>): void { FUNCTION_CAPS = caps; }
const MODE_RANK: Record<RustMode, number> = { off: 0, shadow: 1, on: 2 };
export function rustFunctionMode(group: RustGroup, fn: string, env: NodeJS.ProcessEnv = process.env): RustMode {
  const mode = rustMode(group, env);
  const cap = FUNCTION_CAPS[fn];
  return cap !== undefined && MODE_RANK[cap] < MODE_RANK[mode] ? cap : mode;
}

/**
 * What an installed app can say about this process's Rust core without a debugger: the addon state (never its path), every group's effective mode, and per
 * called function the group, the mode in force, and the counters. Written into the resource sampler lines of Main and of the daemon (each process its own
 * counters: they are memory-only per process). Never loads the addon (a sample must not change when it loads) and never holds text or paths.
 */
export interface RustDiagnostics {
  platform: string;
  arch: string;
  addon: { loaded: boolean; available: boolean | null; reason: string | null; version: string | null };
  groups: Record<string, RustMode>;
  functions: Record<string, RustCounters & { group: RustGroup; mode: RustMode }>;
}
export function rustDiagnostics(): RustDiagnostics {
  const status = rustCoreStatusIfLoaded();
  const groups = Object.fromEntries((Object.keys(DEFAULTS) as RustGroup[]).map((g) => [g, rustMode(g)])) as Record<string, RustMode>;
  const functions: RustDiagnostics["functions"] = {};
  for (const [fn, c] of counters) {
    const group = counterGroups.get(fn) as RustGroup;
    functions[fn] = { group, mode: counterModes.get(fn) ?? rustFunctionMode(group, fn), ...c };
  }
  return {
    platform: process.platform, arch: process.arch,
    addon: status
      ? { loaded: status.available, available: status.available, reason: status.reason, version: typeof (status.info as { version?: unknown } | null)?.version === "string" ? (status.info as { version: string }).version : null }
      : { loaded: false, available: null, reason: "not_loaded_yet", version: null },
    groups, functions,
  };
}

/**
 * A function whose TypeScript twin is deleted: Rust answers alone, there is no other path. Mode switches do not apply (a group set to off or shadow
 * cannot bring back code that no longer exists); AGENTLAS_RUST_CORE_PATH=none still means "no addon" and fails here, which is how the tests drive it.
 * A missing, unloadable or failing addon throws RustCoreRequiredError (message `rust_core_unavailable:<reason>`), counted in rustErrors (never in
 * fallbacks: nothing was substituted) and visible in the diagnostics line. The throw is a failed call, never a process exit: the caller's own error
 * path (a failed turn setup) reports it and the host keeps running (see assertRustCoreAvailable for the startup side).
 */
export class RustCoreRequiredError extends Error {
  readonly code: string;
  constructor(reason: string) { super(`rust_core_unavailable:${reason}`); this.name = "RustCoreRequiredError"; this.code = "rust_core_unavailable"; }
}
/** A short token: lower-case letters, digits and underscores only (the loader's reason is prose such as "load failed: ERR_DLOPEN_FAILED"). */
const reasonToken = (text: string | null | undefined): string => (text ?? "unknown").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "unknown";

export function rustRequired<T>(group: RustGroup, fn: string, rust: (core: RustCore) => T): T {
  const c = counterOf(fn, group);
  c.calls += 1;
  counterModes.set(fn, "on");
  const core = loadRustCore();
  if (!core) {
    c.rustErrors += 1;
    const error = new RustCoreRequiredError(reasonToken(rustCoreStatus().reason));
    logOnce(`${fn}:required`, `[rust-core] ${fn}: ${error.message} (no TypeScript path exists for this function)`);
    throw error;
  }
  try { return rust(core); } catch (error) {
    c.rustErrors += 1;
    const wrapped = new RustCoreRequiredError(`call_failed_${reasonToken((error as { code?: string })?.code ?? "error")}`);
    logOnce(`${fn}:required`, `[rust-core] ${fn}: ${wrapped.message} (no TypeScript path exists for this function)`);
    throw wrapped;
  }
}

/**
 * Startup side of the same rule, called once by Main and by the daemon before their first turn. It loads the addon now (so the diagnostics line
 * shows the real state from the first sample) and reports an unavailable addon once. It never throws and never exits: a host that cannot load the
 * addon (a damaged install; release packages are refused by afterPack unless the pinned file is inside) keeps running everything that does not need
 * Rust, every Rust-only call fails with `rust_core_unavailable:<reason>`, and a restart loop (which would also hide the updater that can repair it)
 * is avoided. Returns the code for the caller to surface; null when the addon is loaded.
 */
export function assertRustCoreAvailable(): string | null {
  if (loadRustCore()) return null;
  const code = `rust_core_unavailable:${reasonToken(rustCoreStatus().reason)}`;
  logOnce("startup:required", `[rust-core] ${code} (${process.platform}-${process.arch}); calls that have no TypeScript twin will fail with this code`);
  return code;
}

export function rustCall<T>(group: RustGroup, fn: string, ts: () => T, rust: (core: RustCore) => T, options: RustCallOptions<T> = {}): T {
  const mode = rustFunctionMode(group, fn);
  if (mode === "off" || options.eligible === false) return ts();
  const core = loadRustCore();
  if (!core) return ts();
  // group `one` needs the addon build that carries it (an older build for another platform has no oneCall / longrunCall): no call, no error line
  if (group === "one" && typeof core.oneCall !== "function") return ts();
  const c = counterOf(fn, group);
  c.calls += 1;
  counterModes.set(fn, mode);
  if (mode === "on") {
    try { return rust(core); } catch (error) {
      c.rustErrors += 1; c.fallbacks += 1;
      logOnce(`${fn}:error`, `[rust-core] ${fn}: Rust call failed, TypeScript path used (${(error as { code?: string })?.code ?? "error"})`);
      return ts();
    }
  }
  // shadow
  const answer = ts();
  if (!sampled(fn, options.sample)) return answer;
  try {
    const other = rust(core);
    c.compared += 1;
    const same = options.equal ? options.equal(answer, other) : defaultDigest(answer) === defaultDigest(other);
    if (!same) {
      c.mismatches += 1;
      const digest = options.digest ?? defaultDigest;
      const a = digest(answer), b = digest(other);
      logOnce(`${fn}:mismatch`, `[rust-core] shadow mismatch fn=${fn} ts=${shortHash(a)}/${a.length} rust=${shortHash(b)}/${b.length} (further mismatches of this function are counted, not logged)`);
    }
  } catch (error) {
    c.rustErrors += 1;
    logOnce(`${fn}:error`, `[rust-core] shadow ${fn}: Rust call failed (${(error as { code?: string })?.code ?? "error"}); the TypeScript answer was used`);
  }
  return answer;
}

/**
 * A call that WRITES a store file (or may: opening a store catches up with the forget ledger). Per call it runs in Rust OR in TypeScript, never both on the
 * same file, so `shadow` answers from TypeScript only (the equivalence of these calls is proven by the crate harness and by scripts/rust-core-memory-test.ts on
 * separate copies of one workspace). `on`: Rust; when it throws, TypeScript answers (a failed Rust call may have done part of an idempotent catch-up).
 */
export function rustCallExclusive<T>(group: RustGroup, fn: string, ts: () => T, rust: (core: RustCore) => T, options: { eligible?: boolean } = {}): T {
  if (rustFunctionMode(group, fn) !== "on" || options.eligible === false) return ts();
  const core = loadRustCore();
  if (!core) return ts();
  const c = counterOf(fn, group);
  c.calls += 1;
  counterModes.set(fn, "on");
  try { return rust(core); } catch (error) {
    c.rustErrors += 1; c.fallbacks += 1;
    logOnce(`${fn}:error`, `[rust-core] ${fn}: Rust call failed, TypeScript path used (${(error as { code?: string })?.code ?? "error"})`);
    return ts();
  }
}

export { rustCoreStatus };
