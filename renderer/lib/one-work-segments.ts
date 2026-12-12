import { snapMarkdownAnchor } from "@shared/streaming-segments";
import type { OneActivityItem, OneActivityState } from "@/lib/one-activity";

/**
 * One turn in the order it happened: the model's progress sentences between its work groups, then the answer.
 *
 *   [text 0] [work 1] [text 1] [work 2] ... [work N]   + tail (the text after the last work group)
 *
 * The cut points are the Main-stamped `textAt` offsets of the main agent's tool and reasoning rows (how much answer text existed
 * when the row began). Everything here is a pure function of the typed state and the text that is shown; it never guesses from
 * wording. It answers `null` whenever the offsets do not fit the text on screen (a saved text that is not the streamed text, an
 * older run without offsets, an offset past the end, rows out of order): the caller then draws the work first and the answer
 * below, exactly as before.
 */
export type TurnPart =
  | { kind: "work"; key: string; items: OneActivityItem[] }
  | { kind: "text"; key: string; text: string };

export interface InterleavedTurn {
  parts: TurnPart[];
  /** The answer text after the last work group (may be empty while the run is still working). */
  tail: string;
}

/** Rows that describe the run itself, not a step of it; they stay with the last group so its line can settle. */
function isRunLevelItem(item: OneActivityItem): boolean {
  return item.kind === "run" || item.kind === "terminal" || item.kind === "result";
}

function hasOffset(item: OneActivityItem): item is OneActivityItem & { textAt: number } {
  return (item.kind === "tool" || item.kind === "reasoning")
    && typeof item.textAt === "number" && Number.isSafeInteger(item.textAt) && item.textAt >= 0;
}

/** A streamed answer longer than this is drawn the plain way: cutting it on every frame would cost more than the layout is worth. */
const MAX_INTERLEAVED_TEXT = 400_000;

export function interleaveTurn(
  items: readonly OneActivityItem[],
  text: string,
  /** The streamed answer's length when the ledger knows it (final `textLen`); offsets beyond it cannot belong to this text. */
  answerChars?: number,
): InterleavedTurn | null {
  if (!text.trim() || text.length > MAX_INTERLEAVED_TEXT) return null;
  const stamped = items.filter(hasOffset);
  if (stamped.length === 0) return null;
  let previous = 0;
  for (const item of stamped) {
    if (item.textAt > text.length || item.textAt < previous) return null;
    if (answerChars != null && item.textAt > answerChars) return null;
    previous = item.textAt;
  }

  const parts: TurnPart[] = [];
  const runLevel: OneActivityItem[] = [];
  let current: OneActivityItem[] = [];
  let cursor = 0;
  let sawText = false;
  // Items of one group share an offset; the fence-aware snap scans the text, so it runs once per distinct offset.
  const snapped = new Map<number, number>();
  const snap = (at: number) => {
    let cut = snapped.get(at);
    if (cut === undefined) { cut = snapMarkdownAnchor(text, at); snapped.set(at, cut); }
    return cut;
  };
  const closeWork = () => {
    if (current.length > 0) parts.push({ kind: "work", key: `work:${current[0]!.id}`, items: current });
    current = [];
  };
  for (const item of items) {
    if (isRunLevelItem(item)) { runLevel.push(item); continue; }
    if (hasOffset(item)) {
      const cut = snap(item.textAt);
      if (cut > cursor && text.slice(cursor, cut).trim()) {
        closeWork();
        parts.push({ kind: "text", key: `text:${cursor}`, text: text.slice(cursor, cut) });
        sawText = true;
        cursor = cut;
      }
    }
    current.push(item);
  }
  closeWork();
  if (!sawText) return null;
  // The run-level rows (lifecycle, terminal, answer stream) belong to the last group: its line is the one that settles.
  const lastWork = [...parts].reverse().find((part): part is Extract<TurnPart, { kind: "work" }> => part.kind === "work");
  if (!lastWork) return null;
  if (runLevel.length > 0) lastWork.items = [...lastWork.items, ...runLevel];
  // Text that follows the last work group is the tail; a text part after it would be the same thing twice.
  const last = parts[parts.length - 1]!;
  if (last.kind === "text") return null;
  return { parts, tail: text.slice(cursor) };
}

/** Keep the current words in view while work continues. Earlier prose may
 * move into the activity disclosure only at an actual tool boundary. A snap
 * forward across code or an unfinished sentence must never hide new text. */
export function liveWorkText(turn: InterleavedTurn | null, text: string, shown: string) {
  if (!turn || text.trim() !== shown.trim()) return null;
  const last = text.trimEnd().length;
  let end = 0;
  let at = 0;
  for (const part of turn.parts) {
    if (part.kind === "text") {
      end += part.text.length;
      continue;
    }
    if (end > 0 && end < last && part.items.some(item =>
      item.kind === "tool" && item.textAt === end)) at = end;
  }
  if (!at) return null;
  // Preserve indentation in code blocks and nested lists.
  const current = text.slice(at).replace(/^(?:[ \t]*\r?\n)+/, "");
  return { progress: text.slice(0, at).trim(), current };
}

/** A state holding only one group's rows: the turn-level plan and verdict belong to the first and last group. */
export function groupState(
  state: OneActivityState,
  items: OneActivityItem[],
  position: { first: boolean; last: boolean },
): OneActivityState {
  const { terminalStatus: _terminal, plan: _plan, ...rest } = state;
  return {
    ...rest,
    items,
    artifacts: position.last ? state.artifacts : [],
    sources: position.last ? state.sources : [],
    handoffs: position.last ? state.handoffs : [],
    ...(position.last && state.terminalStatus ? { terminalStatus: state.terminalStatus } : {}),
    // The plan's active step names what the live line says; only the group that is still working needs it.
    ...(position.last && state.plan ? { plan: state.plan } : {}),
  };
}
