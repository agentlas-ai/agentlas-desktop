/**
 * The host looks at the filesystem itself — coordinator/owner direction 2026-09-25.
 *
 * File criteria used to be provable only by a receipt from the tool that wrote the file (Write/Edit/builtin/MCP
 * observers). A page written with shell redirection, an Edit where the sub-goal said "write", or codex apply_patch
 * without a matching receipt left the criterion unprovable while the file sat on disk — live: a two-strategy docs goal
 * and an automatic website goal never completed. Which tool wrote a file is not what the owner asked for; that the
 * file is there, with the right content, made by this goal, is.
 *
 * At verification the host reads the files the goal's own completion conditions name (sub-goal done_when, the
 * requested outcome), resolved only inside the goal's allowed roots — saved chat folder, then Project folder, then
 * agentRunCwd (the executor's order) — and records one host observation per file: existence, size, sha256, mtime and
 * whether it changed inside this goal's run window, plus a bounded text preview the judge can check content against.
 *
 * Safety:
 *  - Paths are resolved against the allowed roots only; `..`, absolute paths outside a root and symlinks whose real
 *    target leaves the root are refused. Nothing is written; directories are not listed.
 *  - Run-window binding: a file counts as this goal's write/edit only if its mtime is at or after the goal's run
 *    started (minus clock slack). A pre-existing file proves existence (read-kind criteria) but not creation.
 *  - Bounded: at most MAX_FILES names, MAX_HASH_BYTES hashed per file, FILE_TEXT_BUDGET of text shown to the judge.
 * Observations are recorded as host ledger events and cited by ref; the verifier re-hashes a chosen ref before it
 * persists a pass, so a file changed after judging never becomes proof.
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { getDb } from "../store/db";
import { getChat, getChatWorkingFolder } from "../store/chats";
import { getProject } from "../store/projects";
import { appendLongRunEvent } from "../store/long-runs";
import { agentRunCwd } from "../runtime/exec";

const MAX_FILES = 24;
/** Candidate names scanned from the conditions' prose. The 24-file cap counts files that EXIST, not names: the pattern also matches
 * `Next.js`, `e.g`, `docs.google.com`, and 6 of 13 verification attempts in the owner DB stopped at exactly 24 mentions, so real
 * files after the 24th were never looked at. */
const MAX_NAMED_CANDIDATES = 256;
const MAX_HASH_BYTES = 16 * 1024 * 1024;
/**
 * How much of the files' text the judge reads. The first 2,000 characters of each left a table at the end of a README, or most of a
 * program, unseen: the item stayed undecided although the file was right. `total` is shared (shareFileText), `each` bounds one file.
 */
export interface FileTextBudget { total: number; each: number }
export const FILE_TEXT_BUDGET: FileTextBudget = { total: 32_000, each: 12_000 };
/** A model on the person's own machine reads a small context: the leading text of each file, as before. */
export const SMALL_FILE_TEXT_BUDGET: FileTextBudget = { total: 48_000, each: 2_000 };
/** Clock slack between the ledger timestamp and filesystem mtimes. */
const WINDOW_SLACK_MS = 5_000;

export interface HostFileObservation {
  ref: string;
  relativePath: string;
  root: "chat" | "project" | "agent";
  exists: true;
  /** The name as the goal's condition wrote it. */
  namedAs: string;
  bytes: number;
  sha256: string;
  mtime: string;
  /** Modified at/after this goal's run started: counts as this goal's write/edit. */
  inRunWindow: boolean;
  /** The file's UTF-8 text for the judge's content check, bounded (null for binary or unreadable). */
  preview: string | null;
  /** Characters left out of the middle of `preview`, at its mark; absent when the text is whole. */
  previewOmitted?: number;
}

/**
 * A name is Unicode letters/digits and `_ @ . -`, joined by `/` or `\`, optionally behind a Windows drive (`C:\`), ending in
 * an ASCII extension. It must not start inside another name, and the extension may be followed directly by a Korean particle
 * (`report.docx를`) but not by more name characters. The ASCII-only form it replaces never saw `보고서.docx`, `산출물/a.md`,
 * `src\app\index.html` or `C:\Users\kim\report.xlsx`, so those Goals' file criteria could never be proven.
 */
const NAMED_FILE = /(?<![\p{L}\p{N}_@.\/\\-])((?:[A-Za-z]:[\\/]|\.{0,2}[\\/])?[\p{L}\p{N}_@.-]+(?:[\\/][\p{L}\p{N}_@.-]+)*\.[A-Za-z0-9]{1,10})(?![A-Za-z0-9_@-])/gu;

/** File-like names an AI-written condition mentions: tokens with an extension, optionally with directories. */
export function namedFiles(texts: readonly string[]): string[] {
  const names = new Set<string>();
  for (const text of texts) {
    for (const match of String(text).matchAll(NAMED_FILE)) {
      // One separator form: the allowed-root check and the observation's relative path work on `/` on every OS.
      const name = match[1].replace(/\\/g, "/").replace(/^\.\//, "");
      // An extension is letters (optionally with digits): "v1.2.3", "3.5" are versions and numbers, not files.
      if (!/\.[A-Za-z0-9]*[A-Za-z][A-Za-z0-9]*$/.test(name) || /^https?:/i.test(name) || name.includes("..")) continue;
      names.add(name);
      if (names.size >= MAX_NAMED_CANDIDATES) return [...names];
    }
  }
  return [...names];
}

function allowedRoots(chatId: string): Array<{ kind: HostFileObservation["root"]; dir: string }> {
  const roots: Array<{ kind: HostFileObservation["root"]; dir: string }> = [];
  const chatFolder = getChatWorkingFolder(chatId);
  if (chatFolder) roots.push({ kind: "chat", dir: chatFolder });
  const projectId = getChat(chatId)?.projectId;
  const projectFolder = projectId ? getProject(projectId)?.folderPath ?? null : null;
  if (projectFolder) roots.push({ kind: "project", dir: projectFolder });
  if (!roots.length) roots.push({ kind: "agent", dir: agentRunCwd() });
  return roots.flatMap((root) => {
    try { return [{ kind: root.kind, dir: fs.realpathSync(root.dir) }]; } catch { return []; }
  });
}

function inside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return Boolean(relative) && !relative.startsWith("..") && !path.isAbsolute(relative);
}

function observeOne(roots: ReturnType<typeof allowedRoots>, name: string, windowStartMs: number) {
  for (const root of roots) {
    const candidate = path.isAbsolute(name) ? name : path.resolve(root.dir, name);
    if (!inside(root.dir, candidate)) continue;
    let real: string;
    try { real = fs.realpathSync(candidate); } catch { continue; }
    // A symlink (at any level) whose real target leaves the allowed root is refused.
    if (!inside(root.dir, real)) continue;
    let stat: fs.Stats;
    try { stat = fs.statSync(real); } catch { continue; }
    if (!stat.isFile() || stat.size > MAX_HASH_BYTES) continue;
    let bytes: Buffer;
    try { bytes = fs.readFileSync(real); } catch { continue; }
    const text = bytes.includes(0) ? null : bytes.toString("utf8");
    return {
      relativePath: path.relative(root.dir, real), root: root.kind, bytes: stat.size,
      sha256: createHash("sha256").update(bytes).digest("hex"), mtime: stat.mtime.toISOString(),
      inRunWindow: stat.mtimeMs >= windowStartMs - WINDOW_SLACK_MS,
      text,
    };
  }
  return null;
}

/** Room for each text: the short ones whole, what they leave is shared by the long ones. */
export function shareFileText(lengths: readonly number[], budget: FileTextBudget): number[] {
  const room = lengths.map(() => 0);
  let left = budget.total;
  const order = lengths.map((length, i) => ({ i, want: Math.min(length, budget.each) })).sort((a, b) => a.want - b.want);
  order.forEach(({ i, want }, done) => { room[i] = Math.min(want, Math.floor(left / (order.length - done))); left -= room[i]; });
  return room;
}

/** The text within `room`: whole, or its beginning and its end with the number of characters between them. */
export function fileTextWithin(text: string, room: number): { preview: string; previewOmitted?: number } {
  if (text.length <= room) return { preview: text };
  const head = Math.ceil(room * 0.6), tail = room - head, omitted = text.length - room;
  return { preview: `${text.slice(0, head)}\n…[${omitted} characters left out]…\n${tail ? text.slice(-tail) : ""}`, previewOmitted: omitted };
}

/**
 * Observe the files named by `texts` for a Goal's long run and record each as a host ledger event.
 * Returns the observations with their citable refs (`long-run-event:<run>:<seq>`).
 */
export function recordHostFileObservations(input: { longRunId: string; chatId: string; verifierAttemptId: string; texts: readonly string[]; textBudget?: FileTextBudget }): HostFileObservation[] {
  const run = getDb().prepare("SELECT created_at FROM long_runs WHERE id = ?").get(input.longRunId) as { created_at: string } | undefined;
  if (!run) return [];
  const windowStartMs = Date.parse(run.created_at);
  const roots = allowedRoots(input.chatId);
  if (!roots.length || !Number.isFinite(windowStartMs)) return [];
  const found: Array<{ name: string; observed: NonNullable<ReturnType<typeof observeOne>> }> = [];
  const seen = new Set<string>();
  for (const name of namedFiles(input.texts)) {
    if (found.length >= MAX_FILES) break;
    const observed = observeOne(roots, name, windowStartMs);
    if (!observed || seen.has(`${observed.root}:${observed.relativePath}`)) continue;
    seen.add(`${observed.root}:${observed.relativePath}`);
    found.push({ name, observed });
  }
  const room = shareFileText(found.map(({ observed }) => observed.text?.length ?? 0), input.textBudget ?? FILE_TEXT_BUDGET);
  return found.map(({ name, observed: { text, ...recorded } }, i) => {
    const shown = text === null ? { preview: null } : fileTextWithin(text, room[i]!);
    // The same file with the same bytes and mtime is ONE observation: a verification that is retried (or the next one of the same
    // Goal) cites the row already written instead of adding another (147 of 197 rows in the owner DB repeated a (run, file, sha256)).
    const sourceEventId = `host-file:${createHash("sha256").update(JSON.stringify([input.longRunId, recorded.root, recorded.relativePath,
      recorded.sha256, recorded.mtime])).digest("hex")}`;
    const seq = appendLongRunEvent({ runId: input.longRunId, kind: "verification.host_file_observation", actorKind: "host", sourceEventId,
      payload: { schemaVersion: "agentlas.host-file-observation.v1", verifierAttemptId: input.verifierAttemptId, namedAs: name,
        ...recorded, previewSha256: shown.preview === null ? null : createHash("sha256").update(shown.preview).digest("hex") } });
    return { ref: `long-run-event:${input.longRunId}:${seq}`, exists: true, namedAs: name, ...recorded, ...shown };
  });
}

/** Re-hash a recorded observation right before a pass is persisted. False when the file changed or vanished. */
export function hostFileObservationStillHolds(observation: HostFileObservation, chatId: string, longRunId: string): boolean {
  const run = getDb().prepare("SELECT created_at FROM long_runs WHERE id = ?").get(longRunId) as { created_at: string } | undefined;
  if (!run) return false;
  const current = observeOne(allowedRoots(chatId).filter((root) => root.kind === observation.root), observation.relativePath, Date.parse(run.created_at));
  return Boolean(current && current.sha256 === observation.sha256 && current.bytes === observation.bytes);
}
