/**
 * A text of the owner that the paired phone may change (the instructions of an automation, the goal and the instructions of a project), with the parts
 * that do not leave this computer (a place on it, a key) as numbered marks. What the phone sends back goes through `restoreHidden` before it is stored,
 * so a mask is never saved in place of what it hides.
 */
import { createHash } from "node:crypto";
import { sanitizeMobileBridgeText } from "./sanitize";

/** Names a stored text; a phone that saves over it sends back the one it read. */
export const revisionOf = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 24);

/** null: the text cannot be told apart safely, so it is not changed from the phone. */
export function hideForPhone(source: string): { text: string; hidden: string[] } | null {
  if (/«\d+»/.test(source)) return null;
  const pieces = sanitizeMobileBridgeText(source, 4 * source.length + 1_024).split(/\[(?:local-path|redacted-[a-z-]+)\]/);
  const hidden: string[] = [];
  if (!source.startsWith(pieces[0]!)) return null;
  let at = pieces[0]!.length, text = pieces[0]!;
  for (let index = 1; index < pieces.length; index += 1) {
    const piece = pieces[index]!, last = index === pieces.length - 1;
    const next = last ? (source.length - piece.length >= at && source.endsWith(piece) ? source.length - piece.length : -1) : source.indexOf(piece, at);
    if (next < 0) return null;
    hidden.push(source.slice(at, next));
    text += `«${hidden.length}»${piece}`;
    at = next + piece.length;
  }
  return at === source.length ? { text, hidden } : null;
}

export const restoreHidden = (text: string, hidden: readonly string[]): string => text.replace(/«(\d+)»/g, (mark, n: string) => hidden[Number(n) - 1] ?? mark);
