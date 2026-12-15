// Argument and answer codec of the `runtime` group (crates/agentlas-core-node/src/runtime.rs). One JSON array in, one answer out:
//   {"r": value} | {"u": 1} (undefined) | {"e": "Class: message"} (the original throws).
// A `{"e"}` answer is thrown as RustRuntimeThrew: the gate then falls back, and the TypeScript original throws its own exception.
// A function whose original throws and whose TypeScript twin is deleted uses runtimeOutcome + settleOutcome instead: the `{"e"}` answer becomes the
// original's own exception (same class, same message), thrown by the caller's frame after rustRequired returned (so it is not a Rust failure).
import type { RustCore } from "./loader";

export class RustRuntimeThrew extends Error {}

function replacer(_key: string, value: unknown): unknown {
  if (value === undefined) return { $u: 1 };
  if (typeof value === "number") {
    if (Number.isNaN(value)) return { $n: "NaN" };
    if (value === Infinity) return { $n: "Infinity" };
    if (value === -Infinity) return { $n: "-Infinity" };
    if (Object.is(value, -0)) return { $n: "-0" };
  }
  return value;
}

/** Calls one runtime operation by its harness name. */
export function runtimeRust<T>(core: RustCore, name: string, args: unknown[]): T {
  const answer = JSON.parse(core.runtimeCall(name, JSON.stringify(args, replacer))) as { r?: T; u?: number; e?: string };
  if (typeof answer.e === "string") throw new RustRuntimeThrew(answer.e);
  return (answer.u === 1 ? undefined : answer.r) as T;
}

/** The standard exception classes an original can throw (V8's own TypeError / RangeError, an explicit `throw new Error(...)`). */
const THROWN: Readonly<Record<string, new (message?: string) => Error>> = { Error, TypeError, RangeError, SyntaxError, ReferenceError, EvalError, URIError };

/** One runtime operation whose original may throw: the value, or the original's exception rebuilt from `{"e": "Class: message"}`. */
export type RuntimeOutcome<T> = { value: T } | { thrown: Error };
export function runtimeOutcome<T>(core: RustCore, name: string, args: unknown[]): RuntimeOutcome<T> {
  const answer = JSON.parse(core.runtimeCall(name, JSON.stringify(args, replacer))) as { r?: T; u?: number; e?: string };
  if (typeof answer.e !== "string") return { value: (answer.u === 1 ? undefined : answer.r) as T };
  const cut = answer.e.indexOf(": ");
  const name_ = cut < 0 ? answer.e : answer.e.slice(0, cut);
  const Thrown = Object.prototype.hasOwnProperty.call(THROWN, name_) ? THROWN[name_] : undefined;
  // a class the host cannot rebuild is a Rust-side fault: rustRequired reports it (rust_core_unavailable:call_failed_...)
  if (!Thrown) throw new RustRuntimeThrew(answer.e);
  return { thrown: new Thrown(cut < 0 ? "" : answer.e.slice(cut + 2)) };
}
/** The value of a runtimeOutcome, or its exception thrown here (outside rustRequired, so it reaches the caller as the original's). */
export function settleOutcome<T>(outcome: RuntimeOutcome<T>): T {
  if ("thrown" in outcome) throw outcome.thrown;
  return outcome.value;
}
