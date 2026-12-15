// Argument and answer codec of the `one` group (crates/agentlas-core-node/src/one.rs: `oneCall` for electron/one/*, `longrunCall` for electron/long-run/*
// and shared/auto-goal). The harness's own forms (agentlas-core bench/desktop-one, bench/desktop-longrun):
//   in   one JSON object of the NAMED arguments of the harness case; `undefined` is {"$u":1}, NaN / ±Infinity / -0 are {"$n":"NaN"|"Infinity"|"-Infinity"|"-0"};
//        the reserved key "$tz" is the local offset in minutes east of UTC that this call's Date.parse / local formatting uses
//   out  {"r": value} | {"e": "Name"} (the original throws), with numbers as {"$f": "<16 hex digits of the double>"} and undefined as {"$u":1}
// A {"e"} answer is thrown as RustOneThrew: the gate then falls back, and the TypeScript original throws its own exception.
import type { RustCore } from "./loader";

export class RustOneThrew extends Error {}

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

const view = new DataView(new ArrayBuffer(8));
function doubleOf(hex: string): number {
  view.setBigUint64(0, BigInt("0x" + hex));
  return view.getFloat64(0);
}

function decode(value: unknown): unknown {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) value[i] = decode(value[i]);
    return value;
  }
  if (value !== null && typeof value === "object") {
    const keys = Object.keys(value);
    if (keys.length === 1) {
      const only = (value as Record<string, unknown>)[keys[0]];
      if (keys[0] === "$f" && typeof only === "string") return doubleOf(only);
      if (keys[0] === "$u" && only === 1) return undefined;
    }
    const record = value as Record<string, unknown>;
    for (const key of keys) {
      const next = decode(record[key]);
      if (key === "__proto__") Object.defineProperty(record, key, { value: next, enumerable: true, writable: true, configurable: true });
      else record[key] = next;
    }
    return record;
  }
  return value;
}

function answerOf<T>(text: string): T {
  const answer = JSON.parse(text) as { r?: unknown; e?: string };
  if (typeof answer.e === "string") throw new RustOneThrew(answer.e);
  return decode(answer.r) as T;
}

/** The local offset (minutes east of UTC) at one instant, the quantity `new Date(ms).getTimezoneOffset()` negates. */
export function localOffsetMinutesAt(ms: number): number {
  const off = -new Date(ms).getTimezoneOffset();
  return Object.is(off, -0) ? 0 : off;
}

let zoneKey: string | null = null;
let zoneStable = false;
/**
 * True when the host's zone has ONE offset for every instant a legacy `Date.parse` of a zone-less date-time can name (1970 to 2100: no daylight
 * saving, no historical change). The Rust date reader takes one fixed offset per call, so a call that PARSES such a string is eligible only then
 * (UTC, Asia/Kolkata, Asia/Dubai ...); in a zone with daylight saving or an older rule (Asia/Seoul had both, America/New_York has both) the TypeScript
 * path answers. A call that only FORMATS a known instant passes that instant's own offset instead and needs no such zone.
 */
export function localZoneIsFixed(): boolean {
  const key = process.env.TZ ?? "";
  if (zoneKey === key) return zoneStable;
  const first = new Date(1970, 0, 1).getTimezoneOffset();
  let fixed = true;
  for (let year = 1970; year <= 2100 && fixed; year += 1) {
    if (new Date(year, 0, 1).getTimezoneOffset() !== first || new Date(year, 6, 1).getTimezoneOffset() !== first) fixed = false;
  }
  zoneKey = key;
  zoneStable = fixed;
  return fixed;
}

/** Calls one `electron/one` decision by its harness name with the harness's named arguments. */
export function oneRust<T>(core: RustCore, name: string, args: Record<string, unknown>): T {
  return answerOf<T>(core.oneCall(name, JSON.stringify(args, replacer)));
}

/** Calls one `electron/long-run` (or `shared/auto-goal`) decision by its harness name. */
export function longrunRust<T>(core: RustCore, name: string, args: Record<string, unknown>): T {
  return answerOf<T>(core.longrunCall(name, JSON.stringify(args, replacer)));
}
