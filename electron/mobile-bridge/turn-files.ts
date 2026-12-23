/**
 * The files one answer made or changed, read from the run's own records for the paired phone (shared/mobile-turn-files.ts). The rules are
 * the window's (shared/turn-files.ts).
 */
import { createHash } from "node:crypto";
import { FsAccessDeniedError, resolveFsReadPath } from "../fs/access";
import { revertTurnEdits } from "../fs/turn-revert";
import { getDb } from "../store/db";
import { toolEventsOfRows, turnFileDiff, turnFilesUndo, type TurnFile, type TurnToolEvent } from "../../shared/turn-files";
import { MOBILE_TURN_FILE_DIFF_BYTES, MOBILE_TURN_FILE_ROWS, type MobileTurnFile, type MobileTurnFileChanges, type MobileTurnFiles,
  type MobileUndoTurnFilesResult } from "../../shared/mobile-turn-files";
import { sanitizeMobileToolBody } from "./tool-payload";
import { sanitizeMobileBridgeText } from "./sanitize";

const RUN_TOOL_ROWS = 5_000;

/**
 * The runs that wrote these answers, oldest first (the run's final row names the message it saved). The files of a run that saved more than one
 * message stand under its last, as in the window (OneShell.tsx turnFileLedger). A teammate's own final names its node (`agentNodeId`); the row's
 * agent_id says nothing here, every row has one.
 */
export function runsOfAnswers(chatId: string, messageIds: readonly string[]): Map<string, string[]> {
  const finals = getDb().prepare(`SELECT run_id, json_extract(payload_json, '$.durableMessageId') AS message_id FROM run_events
    WHERE chat_id = ? AND kind = 'mcp_final' AND json_extract(payload_json, '$.agentNodeId') IS NULL AND run_id IN (
      SELECT run_id FROM run_events WHERE chat_id = ? AND kind = 'mcp_final' AND json_extract(payload_json, '$.agentNodeId') IS NULL
        AND json_extract(payload_json, '$.durableMessageId') IN (${messageIds.map(() => "?").join(",")})) ORDER BY rowid ASC`)
    .all(chatId, chatId, ...messageIds) as Array<{ run_id: string; message_id: string | null }>;
  const last = new Map<string, string>();
  for (const row of finals) if (row.message_id) last.set(row.run_id, row.message_id);
  const runs = new Map<string, string[]>();
  for (const [runId, messageId] of last) if (messageIds.includes(messageId)) runs.set(messageId, [...(runs.get(messageId) ?? []), runId]);
  return runs;
}

/** The stored tool calls of a run. A stored call keeps the start of its arguments, with keys and passwords masked. */
export function storedToolEvents(chatId: string, runId: string): TurnToolEvent[] {
  const rows = getDb().prepare(`SELECT node_id, agent_id, payload_json FROM run_events WHERE run_id = ? AND chat_id = ? AND kind = 'mcp_tool-use' ORDER BY seq ASC LIMIT ?`)
    .all(runId, chatId, RUN_TOOL_ROWS) as Array<{ node_id: string | null; agent_id: string | null; payload_json: string }>;
  return toolEventsOfRows(rows.flatMap((row) => {
    try { return [{ nodeId: row.node_id, agentId: row.agent_id, payload: JSON.parse(row.payload_json) as Record<string, unknown> }]; } catch { return []; }
  }));
}

const idOf = (file: Pick<TurnFile, "path">): string => createHash("sha256").update(file.path).digest("hex").slice(0, 24);
const words = (value: string): string => sanitizeMobileBridgeText(value, 512);

function isMissing(chatId: string, file: TurnFile): boolean {
  if (!file.absolute) return false;
  try { resolveFsReadPath(file.path, { kind: "chat-workspace", chatId }); return false; }
  catch (error) { return error instanceof FsAccessDeniedError && error.reason === "missing"; }
}

/** What Undo can send now: a file that is gone has nothing to undo and would refuse the whole undo. */
function undoPlan(files: readonly TurnFile[], missing: ReadonlySet<string>) {
  const plan = turnFilesUndo(files);
  return { requests: plan.requests.filter((file) => !missing.has(file.path)), kept: plan.kept.filter((file) => !missing.has(file.path)) };
}

/** null: this answer made and changed no file. */
export function turnFilesForPhone(chatId: string, messageId: string, files: readonly TurnFile[]): MobileTurnFiles | null {
  if (!files.length) return null;
  const missing = new Set(files.filter((file) => isMissing(chatId, file)).map((file) => file.path));
  const plan = undoPlan(files, missing);
  return {
    messageId, total: files.length, undo: plan.requests.length, kept: plan.kept.length,
    files: files.slice(0, MOBILE_TURN_FILE_ROWS).map((file): MobileTurnFile => ({
      id: idOf(file), name: words(file.name),
      // `dir` is absolute for a file outside the work folder; such a path stays on this computer.
      dir: /^(?:[\\/]|[A-Za-z]:)/.test(file.dir) ? "" : words(file.dir),
      op: file.op, kind: file.kind, changes: Boolean(file.edits?.length),
      ...(missing.has(file.path) ? { missing: true as const } : {}),
    })),
  };
}

export function turnFileChangesForPhone(files: readonly TurnFile[], fileId: string): MobileTurnFileChanges | null {
  const file = files.find((item) => idOf(item) === fileId);
  if (!file) return null;
  // The marker line keeps a one-line change such as " 12" from being read as JSON; it is cut off again.
  const shown = turnFileDiff(file)?.text ?? "";
  let diff = shown ? sanitizeMobileToolBody(`@@\n${shown}`).text.slice(3) : "";
  let cut = false;
  if (Buffer.byteLength(diff) > MOBILE_TURN_FILE_DIFF_BYTES) {
    const head = Buffer.from(diff).subarray(0, MOBILE_TURN_FILE_DIFF_BYTES).toString("utf8");
    diff = head.slice(0, Math.max(0, head.lastIndexOf("\n")));
    cut = true;
  }
  return { id: fileId, text: diff, ...(cut ? { cut: true as const } : {}), ...(file.untold ? { untold: file.untold } : {}) };
}

export async function undoTurnFilesFromPhone(chatId: string, files: readonly TurnFile[]): Promise<MobileUndoTurnFilesResult> {
  const plan = undoPlan(files, new Set(files.filter((file) => isMissing(chatId, file)).map((file) => file.path)));
  if (!plan.requests.length) return { undone: [], removed: [], refused: [], kept: plan.kept.length };
  const result = await revertTurnEdits(chatId, plan.requests);
  const made = new Set(plan.requests.filter((request) => request.created).map((request) => request.path));
  return {
    undone: result.reverted.map((path) => idOf({ path })),
    removed: result.reverted.filter((path) => made.has(path)).map((path) => idOf({ path })),
    refused: result.refused.map((item) => ({ id: idOf(item), name: words(files.find((file) => file.path === item.path)?.name ?? ""), reason: item.reason })),
    kept: plan.kept.length,
  };
}
