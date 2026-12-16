// The Rust core call layer (plan: agentlas-core/docs/DESKTOP-SERVER-PREP.md section 6).
//
// The installed app has no switch: in every process of a packaged app (Main, daemon; code loaded from app.asar or app.asar.unpacked) every group
// runs Rust (`on`) and nothing reads a variable to change it.
// A Rust failure on a call that still has its TypeScript original answers from TypeScript for that call (counted as a fallback in the diagnostics
// line); a function whose original is deleted goes through `rustRequired` and fails loudly instead.
//
// Test harness only (code run from the source tree, e.g. tsx under Node or ELECTRON_RUN_AS_NODE): the twin tests drive each group through
//   AGENTLAS_RUST_<GROUP> = off | shadow | on        groups: CONTEXT, RECALL, BRIDGE, RUNTIME, ONE, MEMORY
//   AGENTLAS_RUST_CORE    = off | shadow | on        master default for every group that has no variable of its own
//   off     the TypeScript original only.
//   shadow  the TypeScript answer is returned; the Rust answer is computed too and compared (a difference is counted and logged once per kind:
//           function name, two short hashes, two lengths, never the text, never a path).
//   on      the Rust answer, as in the app.
// A call that WRITES a store goes through `rustCallExclusive`: Rust or TypeScript per call, never both (shadow = TypeScript).
import { createHash } from "node:crypto";
import { loadRustCore, rustCoreStatus, rustCoreStatusIfLoaded, type RustCore } from "./loader";

export type RustGroup = "context" | "recall" | "bridge" | "runtime" | "one" | "memory";
export type RustMode = "off" | "shadow" | "on";

const DEFAULTS: Record<RustGroup, RustMode> = { context: "on", recall: "on", bridge: "on", runtime: "on", one: "on", memory: "on" };
/** Only code run from the source tree (a test harness) may read the mode variables; a packaged app (its code is in app.asar or app.asar.unpacked,
 *  whatever the process: Main or daemon) never does. */
const testHarness = (): boolean => !__filename.includes("app.asar");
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
  const cap = PLATFORM_CAPS[group]?.[platform];
  if (cap) return cap;
  if (!testHarness()) return DEFAULTS[group];
  return parseMode(env[`AGENTLAS_RUST_${group.toUpperCase()}`]) ?? parseMode(env.AGENTLAS_RUST_CORE) ?? DEFAULTS[group];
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
/** Functions held below their group's mode (on > shadow > off: the lower wins). Empty: every wired function answers from Rust. The last
 *  five held at shadow only for cost (one.home-mirror.waitingItemsOf +76-159 us, runtime.hosted.{role_priority,next_runnable,select_targets} +122-206 us
 *  per call, sanitizeMobileBridgeText +7-20 us x ~41 per history page): answers were identical in their twin tests, and those costs are well under a
 *  millisecond per turn or page, so they are on like the rest. The bridge test may still set caps to time a function. */
let FUNCTION_CAPS: Readonly<Record<string, RustMode>> = {};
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
