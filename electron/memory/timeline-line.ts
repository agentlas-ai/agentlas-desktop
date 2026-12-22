/**
 * One "Recent work (observations)" line for the turn-start context.
 *
 * Episode summaries are stored up to 360 chars (tickets.ts) and are mostly the turn's running narration:
 * the opening sentence names the task, the rest is step-by-step progress that the next conversation rarely
 * needs and can still read in full through memory_search (types: episode). Measured on a real project
 * store, six such lines were the largest single block of the appended system prompt (~1.7k tokens).
 * Keep whole sentences up to TIMELINE_LINE_MAX_CHARS and mark a cut so the model knows more exists.
 */
export const TIMELINE_LINE_MAX_CHARS = 180;

// Sentence ends in the languages the summaries are written in: ". " "? " "! " and the Korean/CJK full stop forms.
const SENTENCE_END = /[.?!。？！](?=\s|$)/g;

export function compactTimelineSummary(summary: string, max = TIMELINE_LINE_MAX_CHARS): string {
  const text = String(summary ?? "").replace(/\s+/g, " ").trim();
  const chars = [...text];
  if (chars.length <= max) return text;
  const head = chars.slice(0, max).join("");
  let cut = -1;
  for (const match of head.matchAll(SENTENCE_END)) cut = (match.index ?? -1) + 1;
  // A sentence boundary too early would throw away most of the budget; fall back to a hard cut then.
  const kept = cut >= Math.floor(max * 0.4) ? head.slice(0, cut) : chars.slice(0, max - 1).join("").trimEnd();
  return `${kept.trimEnd()} …`;
}

export function timelineLine(createdAt: string, summary: string): string {
  return `- ${String(createdAt).slice(0, 10)} · ${compactTimelineSummary(summary)}`;
}
