// Computer use, many steps per call.
//
// The model writes one command per line (`click 120 340`, `press #4`, `type #3 "서울역"`, `press command+t`, `scroll 0 600`, `done "..."`).
// The grammar lives in agentlas-core screen-act (lines_policy.json): this file reads the lines through Rust, maps each line to the same
// control-server action body a single tool call would send, and runs them in order through the same path (window scope, identity, lease,
// focus, audit). It stops at the first line that fails or that the grammar could not read; every line that ran has a receipt with its
// clock marks. `#N` element lines use the observation the call names; after the first effect that observation is retired and later `#N`
// lines are found again by what the element was (control-server findByLabel), which is the pre-act recheck: a changed or ambiguous
// element fails its line instead of pressing something else.
// No confirmation gate: nothing here refuses a line for what it does.
import type { NativeInputResult } from "./native-driver";

export interface ScreenActLine {
  op: string;
  acts: boolean;
  guide: boolean;
  line: number;
  [arg: string]: unknown;
}
export interface ActLinesDeps {
  /** screen-act through the Rust addon (`screenActCall`). */
  act(name: string, args: Record<string, unknown>): unknown;
  /** One control-server action, exactly as `/action` runs it. */
  runAction(body: Record<string, unknown>): Promise<NativeInputResult>;
  delay(ms: number): Promise<void>;
  now(): number;
}
export interface ActLineReceipt {
  line: number;
  op: string;
  ok: boolean;
  error?: string;
  message?: string;
  marks: { dispatched: number; app_responded: number };
}
export interface ActLinesResult {
  ok: boolean;
  ran: number;
  of: number;
  receipts: ActLineReceipt[];
  said: string[];
  done?: string;
  guide: ScreenActLine[];
  parseErrors: Array<{ line: number; reason: string }>;
  stoppedAt?: number;
  app: string;
}

/** The control-server bodies one line becomes (a scroll at a point is a move, then the scroll). */
export function bodiesForLine(line: ScreenActLine, base: Record<string, unknown>, observationId: string | undefined): Array<Record<string, unknown>> | { error: string } {
  const element = (operation: string, extra: Record<string, unknown> = {}) => {
    if (!observationId) return { error: "observation-required" };
    return [{ ...base, action: "elementAction", operation, observationId, element_index: line.ref, ...extra }];
  };
  switch (line.op) {
    case "move": return [{ ...base, action: "move", x: line.x, y: line.y }];
    case "click":
      if (typeof line.ref === "number") return element("click");
      return [{ ...base, action: "click", x: line.x, y: line.y, ...(line.button ? { button: line.button } : {}), ...(line.count ? { clickCount: line.count } : {}) }];
    case "double": {
      if (typeof line.ref === "number") {
        const one = element("click");
        return "error" in one ? one : [...one, ...one];
      }
      return [{ ...base, action: "click", x: line.x, y: line.y, clickCount: 2 }];
    }
    case "drag": return [{ ...base, action: "drag", from_x: line.x1, from_y: line.y1, to_x: line.x2, to_y: line.y2 }];
    case "scroll": {
      const scroll = { ...base, action: "scroll", deltaX: line.dx, deltaY: line.dy };
      return typeof line.x === "number" ? [{ ...base, action: "move", x: line.x, y: line.y }, scroll] : [scroll];
    }
    case "type":
      if (typeof line.ref === "number") return element("setValue", { value: line.text });
      return [{ ...base, action: "typeText", text: line.text }];
    case "press": {
      if (typeof line.ref === "number") return element("click");
      const keys = Array.isArray(line.keys) ? line.keys.map(String) : [];
      if (keys.length === 0) return { error: "invalid-keys" };
      return [{ ...base, action: "key", key: keys[keys.length - 1], modifiers: keys.slice(0, -1), repeat: 1 }];
    }
    case "focus": return element("click");
    case "open": return [{ ...base, action: "focusApp", app: line.target }];
    default: return { error: "not-an-action" };
  }
}

export async function runActLines(body: Record<string, unknown>, deps: ActLinesDeps): Promise<ActLinesResult> {
  let app = typeof body.app === "string" ? body.app : "";
  const parsed = deps.act("parse_lines", { text: typeof body.lines === "string" ? body.lines : "", surface: "desktop", guide: body.guide === true }) as {
    lines?: ScreenActLine[]; errors?: Array<{ line: number; reason: string }>; valid_prefix?: number;
  };
  const lines = Array.isArray(parsed?.lines) ? parsed.lines : [];
  const validPrefix = typeof parsed?.valid_prefix === "number" ? parsed.valid_prefix : 0;
  const result: ActLinesResult = { ok: true, ran: 0, of: lines.length, receipts: [], said: [], guide: [], parseErrors: parsed?.errors ?? [], app };
  let observationId = typeof body.observationId === "string" ? body.observationId : undefined;
  const passthrough: Record<string, unknown> = {};
  for (const key of ["sourceId", "oneOsExecution"]) if (body[key] !== undefined) passthrough[key] = body[key];
  for (let index = 0; index < validPrefix; index += 1) {
    const line = lines[index];
    if (line.guide) { result.guide.push(line); result.ran += 1; continue; }
    if (line.op === "say") { result.said.push(String(line.text ?? "")); result.ran += 1; continue; }
    if (line.op === "done") { result.done = typeof line.summary === "string" ? line.summary : ""; result.ran += 1; break; }
    const dispatched = deps.now();
    if (line.op === "wait") {
      await deps.delay(Number(line.ms) || 0);
      result.receipts.push({ line: line.line, op: line.op, ok: true, marks: { dispatched, app_responded: deps.now() } });
      result.ran += 1;
      continue;
    }
    const bodies = bodiesForLine(line, { ...passthrough, app }, observationId);
    let failure: { error: string; message?: string } | null = "error" in bodies ? { error: bodies.error } : null;
    if (!failure) {
      for (const one of bodies as Array<Record<string, unknown>>) {
        const outcome = await deps.runAction(one);
        if (!outcome.ok) { failure = { error: outcome.error ?? "action-failed", ...(outcome.message ? { message: outcome.message } : {}) }; break; }
      }
    }
    result.receipts.push({ line: line.line, op: line.op, ok: !failure, ...(failure ?? {}), marks: { dispatched, app_responded: deps.now() } });
    if (failure) { result.ok = false; result.stoppedAt = line.line; break; }
    result.ran += 1;
    if (line.op === "open" && typeof line.target === "string") { app = line.target; observationId = undefined; }
  }
  if (result.ok && result.parseErrors.length > 0) { result.ok = false; result.stoppedAt = result.parseErrors[0].line; }
  result.app = app;
  return result;
}
