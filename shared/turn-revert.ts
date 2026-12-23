/*
 * Undo of one answer's file edits, computed from the edits the answer's own calls recorded (pure: no disk, no model, no guess).
 *
 * An edit is undone only where it can be found again exactly: the text it put in must occur once, and only once, in the file as it is now,
 * and is replaced by the text it took out. Edits are undone last first. Anything else (the text is gone, occurs twice, an edit only deleted
 * text so there is nothing to find, a whole-file write that never said what was there) is refused for that file and the file is left alone.
 * Compared with a snapshot this undoes less, never more: a file the person or a later answer changed at the same place is not overwritten.
 */

/** The same shapes as renderer/lib/edit-changes.ts EditText: an old/new text pair, or a diff (unified or `*** Begin Patch` body). */
export type RevertEditText = { before: string; after: string } | { diff: string; returned?: boolean };

export interface RevertFileRequest {
  path: string;
  edits: readonly RevertEditText[];
  /**
   * The answer made this file: the runtime's own result said the path was new (Claude Code "File created successfully at:"), and this is the whole
   * text it wrote. Undo deletes the file, and only while it still holds exactly that text once the later edits are undone.
   */
  created?: { content: string };
}

export type RevertRefusal =
  /** The changed text is no longer in the file (undone already, or changed since). */
  | "changed"
  /** The changed text occurs more than once, so the place cannot be told. */
  | "ambiguous"
  /** An edit only removed text, carried no text, or its record masks what was there (a key, a password). */
  | "untold"
  | "missing"
  | "not-text"
  | "too-large"
  | "outside";

export type RevertOutcome = { ok: true; content: string } | { ok: false; reason: RevertRefusal };
export type RevertFileOutcome = { ok: true; content: string; remove: boolean } | { ok: false; reason: RevertRefusal };

interface Hunk { before: string; after: string }

const HEADER = /^(?:diff --git |index |--- |\+\+\+ |new file mode |deleted file mode |similarity index |rename (?:from|to) )/;

/** The hunks of a diff, in file order. A line outside `+`/`-`/` ` (a gap marker, `@@`, a header) ends the current hunk. */
export function hunksOfDiff(diff: string): Hunk[] {
  const lines = diff.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
  const hunks: Hunk[] = [];
  let before: string[] = [], after: string[] = [], changed = false, open = false;
  const close = (): void => {
    if (open && changed) hunks.push({ before: before.join("\n"), after: after.join("\n") });
    before = []; after = []; changed = false; open = false;
  };
  let inBody = false;
  for (const line of lines) {
    if (line.startsWith("@@") || line.startsWith("*** ")) { close(); inBody = true; open = true; continue; }
    if (!inBody && HEADER.test(line)) continue;
    if (line.startsWith("\\ ")) continue; // "\ No newline at end of file"
    inBody = true; open = true;
    const mark = line[0], text = line.slice(1);
    if (mark === "+") { after.push(text); changed = true; }
    else if (mark === "-") { before.push(text); changed = true; }
    else if (mark === " " || line === "") { before.push(text); after.push(text); }
    else { close(); }
  }
  close();
  return hunks;
}

/** A record masks keys and passwords. Putting the masked text back would write the mask over the real value, so such an edit cannot be undone. */
const MASK = /\[redacted(?:-[a-z-]+)?\]/i;

function hunksOf(edit: RevertEditText): Hunk[] | null {
  let hunks: Hunk[];
  if ("diff" in edit) {
    hunks = hunksOfDiff(edit.diff);
    if (!hunks.length) return null;
  } else hunks = edit.before === edit.after ? [] : [{ before: edit.before, after: edit.after }];
  return hunks.some((hunk) => MASK.test(hunk.before)) ? null : hunks;
}

function occurrences(haystack: string, needle: string): number {
  let count = 0;
  for (let at = haystack.indexOf(needle); at >= 0 && count < 2; at = haystack.indexOf(needle, at + 1)) count += 1;
  return count;
}

/** The file's content with the edits undone, or why it cannot be undone. `current` is the whole file as it is now. */
export function revertedContent(current: string, edits: readonly RevertEditText[]): RevertOutcome {
  if (!edits.length) return { ok: false, reason: "untold" };
  let content = current;
  for (let e = edits.length - 1; e >= 0; e--) {
    const hunks = hunksOf(edits[e]);
    if (!hunks) return { ok: false, reason: "untold" };
    for (let h = hunks.length - 1; h >= 0; h--) {
      const { before, after } = hunks[h];
      if (!after) return { ok: false, reason: "untold" };
      const found = occurrences(content, after);
      if (found === 0) return { ok: false, reason: "changed" };
      if (found > 1) return { ok: false, reason: "ambiguous" };
      const at = content.indexOf(after);
      content = content.slice(0, at) + before + content.slice(at + after.length);
    }
  }
  return { ok: true, content };
}

/** What undoing one requested file does to it: write `content` back, or remove a file the answer made. */
export function revertFile(current: string, request: Pick<RevertFileRequest, "edits" | "created">): RevertFileOutcome {
  if (!request.created) {
    const outcome = revertedContent(current, request.edits);
    return outcome.ok ? { ...outcome, remove: false } : outcome;
  }
  const outcome = request.edits.length ? revertedContent(current, request.edits) : { ok: true as const, content: current };
  if (!outcome.ok) return outcome;
  return outcome.content === request.created.content ? { ok: true, content: "", remove: true } : { ok: false, reason: "changed" };
}

/** Whether a file's recorded edits are the kind that can be undone at all (before the disk is asked). */
export function revertibleEdits(edits: readonly RevertEditText[] | undefined, untold: number | undefined): boolean {
  if (!edits?.length || untold) return false;
  return edits.every((edit) => {
    const hunks = hunksOf(edit);
    return hunks !== null && hunks.every((hunk) => hunk.after.length > 0);
  });
}

export interface RevertTurnResult {
  /** Files written back, or removed when the answer had made them. */
  reverted: string[];
  /** Files left as they are, with why. When any file is refused, no file is written (all or nothing). */
  refused: Array<{ path: string; reason: RevertRefusal }>;
}
