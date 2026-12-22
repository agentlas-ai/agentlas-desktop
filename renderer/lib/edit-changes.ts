/*
 * What one edit call says it changed, file by file, read from the call's own arguments (pure: no disk, no model, no guess).
 *
 * `texts` holds what can be drawn: the old and new text of the call, or a patch it carried. It is empty when the call names a file but no text for it:
 * a whole-file write (the call does not say what was there before), a runtime that reports only paths, or arguments the runner cut short.
 */
import { diffLines } from "@/components/agent-workspace/line-diff";

export type EditText =
  | { before: string; after: string }
  /** `returned`: the tool's own result reported this diff; otherwise it is what the call asked for. */
  | { diff: string; returned: boolean };

export interface EditChange {
  path: string;
  created?: boolean;
  texts: EditText[];
}

const PATH_KEYS = ["file_path", "filePath", "path", "absolute_path", "absolutePath", "AbsolutePath", "notebook_path", "notebookPath", "file", "filename", "target_file", "targetFile", "TargetFile"];
const BEFORE_KEYS = ["old_string", "oldString", "old_str", "oldText"];
const AFTER_KEYS = ["new_string", "newString", "new_str", "newText"];
const PATCH_KEYS = ["patch", "input", "diff"];

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
/** An empty old text is an insertion, so only the type is asked. */
const textOf = (source: Fields, keys: readonly string[]): string | undefined => {
  for (const key of keys) if (typeof source[key] === "string") return source[key] as string;
  return undefined;
};
const pathOf = (source: Fields): string => textOf(source, PATH_KEYS)?.trim() ?? "";

/** The complete leading fields of an arguments object that was cut off part way. A value counts only when its closing comma arrived. */
function leadingFields(text: string): Fields {
  const fields: Fields = {};
  const start = /^\s*\{/.exec(text);
  if (!start) return fields;
  const pair = /\s*("(?:[^"\\]|\\.)*")\s*:\s*("(?:[^"\\]|\\.)*"|true|false|null|-?\d[\d.eE+-]*)\s*,/y;
  pair.lastIndex = start[0].length;
  try {
    for (let match = pair.exec(text); match; match = pair.exec(text)) fields[JSON.parse(match[1]) as string] = JSON.parse(match[2]);
  } catch { /* what was read before it still stands */ }
  return fields;
}

function replacementOf(source: Fields): EditText[] {
  const before = textOf(source, BEFORE_KEYS), after = textOf(source, AFTER_KEYS);
  return before !== undefined && after !== undefined && before !== after ? [{ before, after }] : [];
}

/** The `*** Begin Patch` form: one entry per file. A patch with no end was cut, so its last file keeps no text. */
function changesOfPatch(patch: string): EditChange[] {
  const changes: EditChange[] = [];
  let body: string[] = [];
  const settle = (whole: boolean): void => {
    const change = changes[changes.length - 1];
    if (change && whole && body.some((line) => /^[+-]/.test(line))) change.texts.push({ diff: body.join("\n"), returned: false });
    body = [];
  };
  for (const line of patch.replace(/\r\n/g, "\n").split("\n")) {
    const head = /^\*\*\* (Add|Update|Delete) File: (.+)$/.exec(line);
    if (head) {
      settle(true);
      changes.push({ path: head[2].trim(), texts: [], ...(head[1] === "Add" ? { created: true } : {}) });
      continue;
    }
    const moved = /^\*\*\* Move to: (.+)$/.exec(line);
    if (moved && changes.length) { changes[changes.length - 1].path = moved[1].trim(); continue; }
    if (line === "*** End Patch") { settle(true); return changes; }
    if (changes.length && !line.startsWith("*** ")) body.push(line);
  }
  settle(false);
  return changes;
}

/** `[{ path, kind }]`: the paths a runtime reports after it applied a patch. */
function changesOfList(list: readonly unknown[]): EditChange[] {
  return list.filter(isFields).map((item) => {
    const kind = isFields(item.kind) ? item.kind.type : item.kind;
    return { path: pathOf(item), texts: [], ...(kind === "add" ? { created: true } : {}) };
  }).filter((change) => change.path);
}

export function editChangesOfCall(args: string | undefined): EditChange[] {
  const raw = args?.trim() ?? "";
  if (!raw) return [];
  if (raw.startsWith("*** Begin Patch")) return changesOfPatch(raw);
  let value: unknown;
  try { value = JSON.parse(raw); } catch { value = leadingFields(raw); }
  if (Array.isArray(value)) return changesOfList(value);
  if (!isFields(value)) return [];
  if (Array.isArray(value.changes)) return changesOfList(value.changes);
  const patch = textOf(value, PATCH_KEYS)?.trim();
  if (patch?.startsWith("*** Begin Patch")) return changesOfPatch(patch);
  const path = pathOf(value);
  if (!path) return [];
  const pieces = Array.isArray(value.edits) ? value.edits.filter(isFields) : [value];
  return [{ path, texts: pieces.flatMap(replacementOf) }];
}

const CONTEXT = 3;
/** Marks lines left out between two parts; no line numbers, because the call knows only its own fragment. */
export const EDIT_GAP = "@@ ⋯";

function linesOfText(text: EditText): string[] {
  if ("diff" in text) return text.diff.replace(/\n$/, "").split("\n");
  const rows = diffLines(text.before, text.after);
  const near = rows.map(() => false);
  rows.forEach((row, index) => {
    if (row.kind === "equal") return;
    for (let at = Math.max(0, index - CONTEXT); at <= Math.min(rows.length - 1, index + CONTEXT); at++) near[at] = true;
  });
  const lines: string[] = [];
  let skipped = false;
  rows.forEach((row, index) => {
    if (!near[index]) { skipped = true; return; }
    if (skipped && lines.length) lines.push(EDIT_GAP);
    skipped = false;
    lines.push(`${row.kind === "add" ? "+" : row.kind === "remove" ? "-" : " "}${row.text}`);
  });
  return lines;
}

/** All drawable changes of one file, in call order, as one diff text. "" when nothing can be drawn. */
export function diffOfEdits(texts: readonly EditText[]): { text: string; returned: boolean } {
  const parts = texts.map(linesOfText).filter((lines) => lines.length > 0);
  // File headers are kept only for a single reported diff; between joined parts they would read as removed and added lines.
  const joined = parts.length === 1 ? parts[0] : parts.flatMap((lines, index) => {
    const hunk = lines.findIndex((line) => line.startsWith("@@"));
    const headed = hunk > 1 && lines[hunk - 2].startsWith("--- ") && lines[hunk - 1].startsWith("+++ ");
    const body = headed ? lines.slice(hunk) : lines;
    return index > 0 && !body[0].startsWith("@@") ? [EDIT_GAP, ...body] : body;
  });
  return { text: joined.join("\n"), returned: texts.length > 0 && texts.every((text) => "diff" in text && text.returned) };
}
