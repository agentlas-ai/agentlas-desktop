// Argument and answer codec of the `runtime` group (crates/agentlas-core-node/src/runtime.rs). One JSON array in, one answer out:
//   {"r": value} | {"u": 1} (undefined) | {"e": "Class: message"} (the original throws).
// A `{"e"}` answer is thrown as RustRuntimeThrew: the gate then falls back, and the TypeScript original throws its own exception.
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
