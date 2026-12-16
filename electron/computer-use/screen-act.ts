// screen-act (agentlas-core) through the Rust addon. There is no TypeScript twin: without the addon a screen-act call fails with
// rust_core_unavailable:screen_act and the caller reports it (the single-action computer-use tools keep working).
import { loadRustCore } from "../rust-core/loader";

export class ScreenActUnavailable extends Error {
  readonly code = "rust_core_unavailable:screen_act";
  constructor() { super("rust_core_unavailable:screen_act"); }
}

export function screenAct(name: string, args: Record<string, unknown>): unknown {
  const core = loadRustCore();
  if (!core || typeof core.screenActCall !== "function") throw new ScreenActUnavailable();
  return JSON.parse(core.screenActCall(name, JSON.stringify(args)));
}
