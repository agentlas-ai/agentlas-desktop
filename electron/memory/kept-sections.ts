// The project's own sections (memory, notes, maps) stand in a conversation: a runner that continues it leaves out what it already holds
// (runner.turnContextStable). They were sent whole with every message (measured 2026-12-24: about 10 of the 26.6 KB of a Goal turn).
// Leaving text out is only safe while the copy the conversation holds LAST is the current one. So this remembers, per conversation, which copy of
// each section was current: one that comes back after another copy (edited, then put back) is marked, which makes it new text and has it sent
// again, and one that is gone is said to be gone. The folder is no part of the name: a conversation moved to another folder and back holds the
// other folder's copy last, so this folder's has to come again. Without that the model answered from the edit that was undone and from the note that was deleted.
import { createHash } from "node:crypto";

export const KEPT_SECTIONS_LINE = "Project sections already given in this conversation are not repeated until they change. The latest copy of a section replaces every earlier one.";
const CONVERSATIONS_MAX = 200;
type Standing = { current: string | null; mark: number; seen: Set<string>; title: string };
const conversations = new Map<string, Map<string, Standing>>();

const titleOf = (section: string): string => section.split("\n", 1)[0]!.replace(/^#+\s*/, "").slice(0, 120);
const hashOf = (section: string): string => createHash("sha256").update(section).digest("hex").slice(0, 24);

export class KeptSections {
  /** What the runner may leave out once its conversation holds it: exact pieces of the returned text. */
  readonly kept: string[] = [];
  private readonly standing: Map<string, Standing>;
  private readonly met = new Set<string>();

  constructor(conversation: string) {
    this.standing = conversations.get(conversation) ?? new Map();
    conversations.delete(conversation); conversations.set(conversation, this.standing); // the least recently used one goes first
    if (conversations.size > CONVERSATIONS_MAX) conversations.delete(conversations.keys().next().value!);
  }

  /** The section as this message carries it. */
  keep(kind: string, section: string): string {
    this.met.add(kind);
    const hash = hashOf(section), was = this.standing.get(kind) ?? { current: null, mark: 0, seen: new Set<string>(), title: "" };
    if (was.current !== hash && was.seen.has(hash)) was.mark += 1;
    was.current = hash; was.seen.add(hash); was.title = titleOf(section);
    this.standing.set(kind, was);
    const text = was.mark > 0 ? section.replace(/^[^\n]*/, (heading) => `${heading} [copy ${was.mark + 1}, current]`) : section;
    this.kept.push(text.trim());
    return text;
  }

  /** One line per section this conversation was given and this message has not. `forOneQuestion`: kinds that are picked for a question, whose absence says nothing. */
  gone(forOneQuestion: readonly string[] = []): string[] {
    const lines: string[] = [];
    for (const [kind, was] of this.standing) {
      if (this.met.has(kind) || forOneQuestion.includes(kind)) continue;
      if (was.current !== null) { was.current = null; was.mark += 1; }
      const line = `The section "${was.title}" given earlier is no longer given for this project (${was.mark}): it was removed or cannot be read now. Do not rely on it.`;
      this.kept.push(line); lines.push(line);
    }
    return lines;
  }
}
