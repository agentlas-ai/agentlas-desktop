// Replay driver of the host-ordered functions of the `runtime` group (crates/desktop-runtime hosted.rs).
// The Rust function asks the host one question at a time ("cooldown", "pick", "members" ...). It is run again with the answers
// held so far; the first question it cannot answer comes back as {"need": [question, args]}, the caller answers it with the real
// host function, and the loop goes on. So the real host sees each question once, in the order the TypeScript original asks it.
import type { RustCore } from "./loader";
import { RustRuntimeThrew } from "./runtime-call";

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

/** `answer(question, args)` is the real host function. The pick answer may be any truthy object: it comes back as `{ $pick: n }` in the result. */
export function hostedRust<T>(core: RustCore, name: string, args: unknown[], answer: (question: string, args: unknown[], picks: unknown[]) => unknown): T {
  const wire = args.map((a) => (a === undefined ? { $undef: 1 } : a));
  const answers: unknown[] = [];
  const picks: unknown[] = [];
  for (;;) {
    const raw = core.runtimeCall("hosted.run", JSON.stringify([name, wire, { answers }], replacer));
    const reply = (JSON.parse(raw) as { r?: { done?: unknown; need?: [string, unknown[]]; threw?: string }; e?: string });
    if (typeof reply.e === "string") throw new RustRuntimeThrew(reply.e);
    const r = reply.r ?? {};
    if (typeof r.threw === "string") throw new RustRuntimeThrew(r.threw);
    if (r.need) {
      const a = answer(r.need[0], r.need[1], picks);
      answers.push(a === undefined ? null : a);
      continue;
    }
    return restorePicks(r.done, picks) as T;
  }
}

function restorePicks(value: unknown, picks: unknown[]): unknown {
  if (Array.isArray(value)) return value.map((v) => restorePicks(v, picks));
  if (value && typeof value === "object") {
    const keys = Object.keys(value as object);
    if (keys.length === 1 && keys[0] === "$pick") return picks[(value as { $pick: number }).$pick];
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as object)) out[k] = restorePicks(v, picks);
    return out;
  }
  return value;
}
