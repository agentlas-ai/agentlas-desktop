/**
 * Does a scroll event end "follow the newest line"?
 *
 * A scroll event arrives a frame after the position was set. When a conversation that is still working is opened, its live steps, cards and pictures arrive in that
 * frame, so the event finds the end far below although nobody scrolled: reading only the distance released the follow, and the person who came back to a running
 * conversation was left in the middle of an older answer. Only a move UP is the reader's.
 */
export function readerLeftTheEnd(input: { following: boolean; atEnd: boolean; top: number; lastTop: number }): boolean {
  if (input.atEnd) return false;
  if (!input.following) return true;
  return input.top < input.lastTop - 1;
}
