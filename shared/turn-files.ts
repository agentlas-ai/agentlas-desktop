/*
 * The files one answer made or changed, for the line under it (Agentlas 2.0 AK; pictures desktop-impl-gaps-8 AK-1..AK-4).
 * Pure. The list comes from what the turn's own tool calls recorded (a finished write or edit of one path); nothing is read from the disk here and no
 * model is asked. The window (renderer/lib/turn-files.ts) and the phone's answer from Main (electron/mobile-bridge/turn-files.ts) share it.
 *
 * Where each value comes from:
 *   name, folder   <- the tool call's file path (relative paths are joined to the conversation's work folder)
 *   created        <- a finished `write` of the path (the tool that writes a whole file); edited <- only `edit`s of it
 *   kind icon      <- the file name's extension (closed list below)
 * Not recorded, so not drawn: a file written by a shell command or a script (no typed call names it), and whether a written path was new or
 * overwritten (a whole-file write is "created").
 */
import { diffOfEdits, editChangesOfCall, type EditText } from "./edit-changes";
import { redactSecrets } from "./secret-patterns";
import { normalizeToolCall } from "./tool-call-detail";
import { revertibleEdits, type RevertFileRequest } from "./turn-revert";

export type TurnFileKind = "text" | "code" | "table" | "image" | "pdf" | "other";
export type TurnFileOp = "created" | "edited";
export interface TurnFile {
  /** Absolute when the call or the work folder made it so; otherwise as the call wrote it. */
  path: string;
  name: string;
  /** The folder the file sits in: relative to the work folder when inside it, else absolute; "" for a bare name. Ends with "/" when not empty. */
  dir: string;
  op: TurnFileOp;
  kind: TurnFileKind;
  /** True when `path` is absolute (the folder can be opened and the preview asked). */
  absolute: boolean;
  /** What the turn's calls changed in it, in call order, when they carried text (edit-changes.ts). */
  edits?: readonly EditText[];
  /** Calls that touched it without any text to show. */
  untold?: number;
  /**
   * The whole text a write put in a path the runtime's own result called new (Claude Code "File created successfully at:"), when that write was the
   * answer's first touch of the path and its arguments arrived whole. Undo may remove such a file; without it a created file is never removed.
   */
  fresh?: string;
}

/** Claude Code's Write result for a path that did not exist; an overwrite says "has been updated". */
const FRESH_RESULT = /^\s*File created successfully at:/;
function freshContent(args: string | undefined, result: string | undefined): string | undefined {
  if (!result || !FRESH_RESULT.test(result) || !args) return undefined;
  try {
    const value = JSON.parse(args) as unknown;
    const content = value && typeof value === "object" ? (value as { content?: unknown }).content : undefined;
    return typeof content === "string" ? content : undefined;
  } catch { return undefined; }
}

const EXT: Record<TurnFileKind, readonly string[]> = {
  text: ["md", "markdown", "txt", "rtf", "doc", "docx", "odt", "pages", "tex", "rst"],
  code: ["ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "rb", "go", "rs", "java", "kt", "swift", "c", "cc", "cpp", "h", "hpp", "cs", "php", "sh", "bash", "zsh", "sql", "css", "scss", "html", "htm", "json", "yaml", "yml", "toml", "xml", "ipynb", "vue", "svelte"],
  table: ["csv", "tsv", "xls", "xlsx", "ods", "numbers"],
  image: ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "heic", "avif", "tiff", "ico"],
  pdf: ["pdf"],
  other: [],
};
const KIND_OF_EXT = new Map<string, TurnFileKind>(Object.entries(EXT).flatMap(([kind, list]) => list.map((ext) => [ext, kind as TurnFileKind] as const)));

export function turnFileKind(name: string): TurnFileKind {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? KIND_OF_EXT.get(name.slice(dot + 1).toLowerCase()) ?? "other" : "other";
}

const isAbsolutePath = (value: string): boolean => value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value) || value.startsWith("\\\\");
const slashed = (value: string): string => value.replace(/\\/g, "/");

function splitPath(full: string): { dir: string; name: string } {
  const normalized = slashed(full).replace(/\/+$/, "");
  const cut = normalized.lastIndexOf("/");
  return cut < 0 ? { dir: "", name: normalized } : { dir: normalized.slice(0, cut + 1), name: normalized.slice(cut + 1) };
}

/** Joined and cleaned of `.` / `..` segments (a path a tool wrote relative to the work folder). */
function joinPath(base: string, rel: string): string {
  const parts: string[] = [];
  const drive = /^[A-Za-z]:/.exec(slashed(base))?.[0] ?? "";
  for (const part of `${slashed(base).slice(drive.length)}/${slashed(rel)}`.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop(); else parts.push(part);
  }
  return `${drive}/${parts.join("/")}`;
}

/** One finished edit or whole-file write of a run, as its reader tells it (the window from its work cells, Main from the run's records). */
export interface TurnFileCall {
  /** The path the call names first; "" when only its arguments name files. */
  path: string;
  created: boolean;
  /** A diff the reader already holds; `returned`: the tool's own result reported it, so it wins over the request. */
  diff?: { text: string; returned: boolean };
  args?: string;
  result?: string;
}

/** The files one finished edit touched. The call names one path; its own arguments name the rest and carry the text. */
function touchedFiles(call: TurnFileCall): Array<{ path: string; created: boolean; texts: EditText[] }> {
  const calls = editChangesOfCall(call.args).map((change) => ({ path: change.path, created: change.created ?? false, texts: change.texts }));
  const named = { path: call.path, created: call.created, texts: [] as EditText[] };
  const files = calls.length > 1 || !call.path ? (calls.length ? calls : [named]) : [{ ...named, texts: calls[0]?.texts ?? [] }];
  const { diff } = call;
  if (diff?.text && files.length === 1 && (diff.returned || !files[0].texts.length) && !diff.text.startsWith("*** ")) files[0].texts = [{ diff: diff.text, returned: diff.returned }];
  return files;
}

/** The files of finished calls in the order they were first touched; one entry per path. Empty paths are left out. */
export function turnFilesOfCalls(calls: readonly TurnFileCall[], workspacePath: string | null | undefined): TurnFile[] {
  const base = workspacePath && isAbsolutePath(workspacePath) ? slashed(workspacePath).replace(/\/+$/, "") : null;
  const found = new Map<string, { created: boolean; edits: EditText[]; untold: number; fresh?: string }>();
  for (const call of calls) {
    const touched = touchedFiles(call);
    const fresh = touched.length === 1 && touched[0].created ? freshContent(call.args, call.result) : undefined;
    for (const file of touched) {
      const raw = file.path.trim();
      if (!raw) continue;
      const full = isAbsolutePath(raw) ? slashed(raw) : base ? joinPath(base, raw) : slashed(raw);
      const first = !found.has(full);
      const entry = found.get(full) ?? { created: false, edits: [], untold: 0 };
      entry.created ||= file.created;
      entry.edits.push(...file.texts);
      if (first && fresh !== undefined) entry.fresh = fresh;
      else if (!file.texts.length) entry.untold += 1;
      found.set(full, entry);
    }
  }
  const out: TurnFile[] = [];
  for (const [full, entry] of found) {
    const { dir, name } = splitPath(full);
    if (!name) continue;
    const absolute = isAbsolutePath(full);
    const inside = base && absolute && (full === base || full.startsWith(`${base}/`));
    out.push({
      path: full, name, absolute,
      dir: inside ? slashed(dir).slice(base.length + 1) : dir,
      op: entry.created ? "created" : "edited",
      kind: turnFileKind(name),
      ...(entry.edits.length ? { edits: entry.edits } : {}),
      ...(entry.untold ? { untold: entry.untold } : {}),
      ...(entry.fresh !== undefined ? { fresh: entry.fresh } : {}),
    });
  }
  return out;
}

/** One tool event of a run, from its live journal or its stored rows. A call has one or two: its start, and its end with a result. */
export interface TurnToolEvent { actor: string; id?: string; name: string; args?: string; result?: string; isError: boolean }

const textOrNone = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

/** The stored `mcp_tool-use` rows of a run as events (what the window's own replay takes from them, renderer/lib/one-activity.ts). */
export function toolEventsOfRows(rows: ReadonlyArray<{ nodeId?: string | null; agentId?: string | null; payload: Record<string, unknown> | null }>): TurnToolEvent[] {
  const seen = new Set<string>();
  return rows.flatMap(({ nodeId, agentId, payload }) => {
    const name = textOrNone(payload?.toolName);
    if (!payload || !name?.trim()) return [];
    const id = textOrNone(payload.toolId), args = textOrNone(payload.toolArgs), isError = payload.toolIsError === true;
    // A row with a result, or the second row of a call, is its end.
    const ended = isError || typeof payload.toolResultPreview === "string" || Boolean(id && seen.has(id));
    if (id) seen.add(id);
    return [{ actor: textOrNone(payload.agentNodeId) || nodeId || agentId || "", ...(id ? { id } : {}), name, ...(args ? { args } : {}),
      ...(ended ? { result: textOrNone(payload.toolResultPreview) ?? "" } : {}), isError }];
  });
}

/**
 * The run's files. `finished`: the run ended by itself, so a call whose end was never reported is taken as done, as the window does.
 * The window folds the same events into work cells (renderer/lib/turn-files.ts); scripts/work-turn-files-parity-test.cjs holds the two to one answer.
 */
export function filesOfToolEvents(events: readonly TurnToolEvent[], finished: boolean, workFolder: string | undefined): TurnFile[] {
  const calls: TurnToolEvent[] = [];
  const byId = new Map<string, TurnToolEvent[]>(), open = new Map<string, TurnToolEvent[]>();
  const under = (map: Map<string, TurnToolEvent[]>, key: string): TurnToolEvent[] => map.get(key) ?? map.set(key, []).get(key)!;
  for (const event of events) {
    const mine = (call: TurnToolEvent): boolean => !event.actor || call.actor === event.actor;
    const found = event.id ? under(byId, event.id).filter(mine)
      : under(open, event.name).filter((call) => mine(call) && call.result === undefined && !call.isError).slice(-1);
    // An end often repeats the call without its arguments: what the start said stays.
    if (found.length === 1) Object.assign(found[0], Object.fromEntries(Object.entries(event).filter(([key, value]) => value !== undefined && !(key === "actor" && !value))));
    else {
      const call = { ...event };
      calls.push(call);
      if (call.id) under(byId, call.id).push(call); else if (call.result === undefined && !call.isError) under(open, call.name).push(call);
    }
  }
  return turnFilesOfCalls(calls.flatMap((call): TurnFileCall[] => {
    if (call.isError || (call.result === undefined && !finished)) return [];
    const detail = normalizeToolCall({ name: call.name, args: call.args, result: call.result, cwd: workFolder });
    if (detail.type !== "edit" && detail.type !== "write") return [];
    return [{ path: detail.filePath, created: detail.type === "write", args: call.args, result: call.result,
      ...(detail.type === "edit" && detail.unifiedDiff ? { diff: { text: detail.unifiedDiff, returned: false } } : {}) }];
  }), workFolder);
}

/** Runs of one answer: item ids are unique only inside a run, so each run is read alone and the files are joined by path. */
export function mergeTurnFiles(perRun: ReadonlyArray<readonly TurnFile[]>): TurnFile[] {
  const found = new Map<string, TurnFile>();
  for (const files of perRun) for (const file of files) {
    const prior = found.get(file.path);
    const edits = [...(prior?.edits ?? []), ...(file.edits ?? [])], untold = (prior?.untold ?? 0) + (file.untold ?? 0);
    found.set(file.path, !prior ? file : {
      ...prior, op: prior.op === "created" || file.op === "created" ? "created" : "edited",
      ...(edits.length ? { edits } : {}), ...(untold || file.fresh !== undefined ? { untold: untold + (file.fresh !== undefined ? 1 : 0) } : {}),
    });
  }
  return [...found.values()];
}

/** The diff a press on the file opens, or null when its calls carried no text (the press then opens the file). Built on opening, not per frame. */
export function turnFileDiff(file: Pick<TurnFile, "edits">): { text: string; returned: boolean } | null {
  if (!file.edits?.length) return null;
  const { text, returned } = diffOfEdits(file.edits);
  return text ? { text: redactSecrets(text), returned } : null;
}

/**
 * The files of a whole conversation, answer by answer, with one rule applied across answers: a path an earlier answer already touched is "edited" when a
 * later answer writes it again (a whole-file write of a file that is already there is not a new file - the same refs.md read
 * "New" after its second change while another pane said "Edited"). The first answer to touch a path keeps what its own calls say. Pure; the input is
 * in conversation order and an answer with no files is an empty list.
 */
export function settleTurnFileOps(perAnswer: ReadonlyArray<readonly TurnFile[]>): TurnFile[][] {
  const touched = new Set<string>();
  return perAnswer.map((files) => {
    const settled = files.map((file) => (file.op === "created" && touched.has(file.path) ? { ...file, op: "edited" as const } : file));
    for (const file of files) touched.add(file.path);
    return settled;
  });
}

/** The conversation's files once each (first touch order): what the Overview's Outputs list names beside the files Main bound. */
export function distinctTurnFiles(perAnswer: ReadonlyArray<readonly TurnFile[]>): TurnFile[] {
  const seen = new Set<string>();
  const out: TurnFile[] = [];
  for (const files of perAnswer) for (const file of files) {
    if (seen.has(file.path)) continue;
    seen.add(file.path);
    out.push(file);
  }
  return out;
}

/**
 * The Outputs rows of the files the turns' own calls wrote, leaving out the ones a Main-bound artifact of the same name and kind already names (that
 * row opens through Main's verified binding and wins). Without this the Overview listed only the artifacts a result surface bound, so a file the
 * chat's answer showed as a chip sat under "Files and sites you create appear here".
 */
export function unboundTurnFiles(files: readonly TurnFile[], bound: ReadonlyArray<{ kind: string; label: string }>): TurnFile[] {
  const key = (kind: string, name: string): string => `${kind}\0${name.trim().toLocaleLowerCase()}`;
  const named = new Set(bound.map((item) => key(item.kind, item.label)));
  return files.filter((file) => !named.has(key(file.kind === "image" ? "image" : "file", file.name)));
}

/**
 * What the Undo under an answer can send: the edited files whose every recorded edit can be found again (shared/turn-revert.ts). A file the
 * answer created is sent only when the runtime said it was new and the whole written text is known (`fresh`): undo then removes it while it is unchanged.
 * Any other created file, or one with an edit that carried no text, is kept as it is (`kept`), because nothing says what was there before.
 */
export function turnFilesUndo(files: readonly TurnFile[]): { requests: RevertFileRequest[]; kept: TurnFile[] } {
  const requests: RevertFileRequest[] = [];
  const kept: TurnFile[] = [];
  for (const file of files) {
    if (file.absolute && file.fresh !== undefined && !file.untold && (!file.edits?.length || revertibleEdits(file.edits, 0))) {
      requests.push({ path: file.path, edits: file.edits ?? [], created: { content: file.fresh } });
    } else if (file.absolute && file.op === "edited" && revertibleEdits(file.edits, file.untold)) requests.push({ path: file.path, edits: file.edits ?? [] });
    else kept.push(file);
  }
  return { requests, kept };
}

export const TURN_FILES_CHIP_LIMIT = 3;
export const TURN_FILES_LIST_ROWS = 8;

export function turnFilesCounts(files: readonly Pick<TurnFile, "op">[]): { created: number; edited: number } {
  return { created: files.filter((f) => f.op === "created").length, edited: files.filter((f) => f.op === "edited").length };
}

type Lang = "ko" | "en";
export const turnFileWords = (lang: Lang) => lang === "ko"
  ? { created: "생성", edited: "수정", deleted: "삭제됨", more: (n: number) => `외 ${n}개`, head: (n: number) => `파일 ${n}개`, headCount: (c: number, e: number) => [c ? `생성 ${c}` : "", e ? `수정 ${e}` : ""].filter(Boolean).join(" · "), moreRows: (n: number) => `${n}개 더 보기`, preview: "미리보기", changes: "변경 내역", openFile: "파일 열기", untold: (n: number) => `내용이 기록되지 않은 수정이 ${n}건 더 있어요.`, folder: "폴더 열기", copy: "경로 복사", collapse: "접기", expand: "펼치기", undo: "되돌리기", undoTitle: (n: number) => `이 답변이 바꾸거나 만든 파일 ${n}개를 답변 전으로 되돌립니다`, undoing: "되돌리는 중…", undone: (n: number) => `파일 ${n}개를 되돌렸어요.`, kept: (n: number) => `새로 만들었거나 내용이 기록되지 않은 파일 ${n}개는 그대로 두었어요.`, refused: (names: string) => `이후에 바뀐 파일이 있어 아무 파일도 되돌리지 않았어요: ${names}`, undoFailed: "되돌리지 못했어요. 파일은 그대로예요." }
  : { created: "New", edited: "Edited", deleted: "Deleted", more: (n: number) => `${n} more`, head: (n: number) => `${n} files`, headCount: (c: number, e: number) => [c ? `${c} new` : "", e ? `${e} edited` : ""].filter(Boolean).join(" · "), moreRows: (n: number) => `${n} more`, preview: "Preview", changes: "Changes", openFile: "Open file", untold: (n: number) => `${n} more ${n === 1 ? "change has" : "changes have"} no recorded text.`, folder: "Show in folder", copy: "Copy path", collapse: "Collapse", expand: "Expand", undo: "Undo", undoTitle: (n: number) => `Put the ${n} ${n === 1 ? "file" : "files"} this answer changed or made back as they were`, undoing: "Undoing…", undone: (n: number) => `Undid ${n} ${n === 1 ? "file" : "files"}.`, kept: (n: number) => `${n} new or unrecorded ${n === 1 ? "file was" : "files were"} left as is.`, refused: (names: string) => `Nothing was undone because a file changed since: ${names}`, undoFailed: "Could not undo. The files are unchanged." };
