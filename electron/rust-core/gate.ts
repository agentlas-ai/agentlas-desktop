// The switch in front of every Rust call.
//
//   AGENTLAS_RUST_<GROUP> = off | shadow | on        groups: CONTEXT, RECALL, EMBED, BRIDGE
//   AGENTLAS_RUST_CORE    = off | shadow | on        master default for every group that has no variable of its own
//
//   off     the TypeScript path only; the addon is not even loaded.
//   shadow  the TypeScript answer is returned; the Rust answer is computed too and compared. A difference is counted and written to
//           the log once per kind (function name, two short hashes, two lengths: never the text, never a path).
//   on      the Rust answer is returned; any Rust failure (no addon, an error, a panic) falls back to the TypeScript path for that call.
//
// Defaults: shadow for the groups whose harness is green and which have a wired call site (context, recall, bridge); off for embed
// (no call site yet). A missing addon is `off` for every group, silently, with the reason in `rustCoreStatus()`.
import { createHash } from "node:crypto";
import { loadRustCore, rustCoreStatus, type RustCore } from "./loader";

export type RustGroup = "context" | "recall" | "embed" | "bridge";
export type RustMode = "off" | "shadow" | "on";

const DEFAULTS: Record<RustGroup, RustMode> = { context: "shadow", recall: "shadow", embed: "off", bridge: "shadow" };

function parseMode(value: string | undefined): RustMode | null {
  const v = (value ?? "").trim().toLowerCase();
  return v === "off" || v === "shadow" || v === "on" ? v : null;
}

export function rustMode(group: RustGroup, env: NodeJS.ProcessEnv = process.env): RustMode {
  return parseMode(env[`AGENTLAS_RUST_${group.toUpperCase()}`]) ?? parseMode(env.AGENTLAS_RUST_CORE) ?? DEFAULTS[group];
}

export interface RustCounters { calls: number; compared: number; mismatches: number; rustErrors: number; fallbacks: number }
const counters = new Map<string, RustCounters>();
const reported = new Set<string>();

function counterOf(fn: string): RustCounters {
  let c = counters.get(fn);
  if (!c) { c = { calls: 0, compared: 0, mismatches: 0, rustErrors: 0, fallbacks: 0 }; counters.set(fn, c); }
  return c;
}

export function rustCounters(): Record<string, RustCounters> { return Object.fromEntries(counters); }
/** Tests only. */
export function resetRustCountersForTests(): void { counters.clear(); reported.clear(); sampleSeen.clear(); }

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
export function rustCall<T>(group: RustGroup, fn: string, ts: () => T, rust: (core: RustCore) => T, options: RustCallOptions<T> = {}): T {
  const mode = rustMode(group);
  if (mode === "off" || options.eligible === false) return ts();
  const core = loadRustCore();
  if (!core) return ts();
  const c = counterOf(fn);
  c.calls += 1;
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

export { rustCoreStatus };
