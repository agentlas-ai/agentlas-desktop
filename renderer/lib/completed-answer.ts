import { snapMarkdownAnchor } from "@shared/streaming-segments";

/** The mark refers to saved text. Only fold a prefix when the rendered
 * answer can still be mapped back to that text without guessing. */
export function completedAnswer(message: {
  text: string; answerStart?: number; busy?: boolean; streaming?: boolean;
  continuation?: boolean; continuationFrozen?: boolean;
}, shown: string) {
  const at = message.answerStart;
  if (!at || !Number.isSafeInteger(at) || at < 1 || at >= message.text.length ||
      message.busy || message.streaming || message.continuation || message.continuationFrozen) return null;
  const text = message.text;
  if (text.trim() !== shown.trim() || snapMarkdownAnchor(text, at) !== at) return null;
  const progress = text.slice(0, at).trim();
  const answer = text.slice(at).trim();
  if (!answer || !progress) return null;
  return { progress, answer, offset: at - (text.length - text.trimStart().length) + (shown.length - shown.trimStart().length) };
}
