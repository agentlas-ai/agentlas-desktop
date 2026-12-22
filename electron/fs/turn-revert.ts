// Undo of one answer's file edits (the "Undo" button under an answer's files). For the person only: the renderer calls this channel directly; the
// app-control route denies it (policy.ts), so no agent turn can call it.
//
// Every path must resolve inside the conversation's own work folder (the same scope the file chips read through). Each file is read whole,
// undone with shared/turn-revert.ts, and only when every requested file can be undone are they written back (temp file + rename, mode kept).
// A file that cannot be undone exactly leaves every file as it is. A file the answer made is removed, only while it holds exactly what was written.
import fs from "node:fs/promises";
import path from "node:path";
import { FsAccessDeniedError, resolveFsReadPath } from "./access";
import { revertFile, type RevertFileRequest, type RevertRefusal, type RevertTurnResult } from "../../shared/turn-revert";

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_FILES = 200;

type Planned = { path: string; resolved: string; content: string; mode: number; remove: boolean };

async function planFile(chatId: string, file: RevertFileRequest): Promise<Planned | { path: string; reason: RevertRefusal }> {
  let resolved: string;
  try {
    resolved = resolveFsReadPath(file.path, { kind: "chat-workspace", chatId });
  } catch (error) {
    return { path: file.path, reason: error instanceof FsAccessDeniedError && error.reason === "missing" ? "missing" : "outside" };
  }
  const stat = await fs.lstat(resolved).catch(() => null);
  if (!stat) return { path: file.path, reason: "missing" };
  if (!stat.isFile()) return { path: file.path, reason: "not-text" };
  if (stat.size > MAX_BYTES) return { path: file.path, reason: "too-large" };
  const bytes = await fs.readFile(resolved);
  const current = bytes.toString("utf8");
  if (current.includes("\u0000") || !Buffer.from(current, "utf8").equals(bytes)) return { path: file.path, reason: "not-text" };
  const outcome = revertFile(current, file);
  return outcome.ok ? { path: file.path, resolved, content: outcome.content, mode: stat.mode, remove: outcome.remove } : { path: file.path, reason: outcome.reason };
}

function validRequest(value: unknown): value is RevertFileRequest {
  if (!value || typeof value !== "object") return false;
  const file = value as Partial<RevertFileRequest>;
  return typeof file.path === "string" && path.isAbsolute(file.path) && Array.isArray(file.edits) && file.edits.every((edit) =>
    edit && typeof edit === "object" && (
      (typeof (edit as { before?: unknown }).before === "string" && typeof (edit as { after?: unknown }).after === "string")
      || typeof (edit as { diff?: unknown }).diff === "string"))
    && (file.created === undefined || (typeof file.created === "object" && file.created !== null && typeof file.created.content === "string"));
}

export async function revertTurnEdits(chatId: unknown, files: unknown): Promise<RevertTurnResult> {
  if (typeof chatId !== "string" || !chatId || !Array.isArray(files) || files.length === 0 || files.length > MAX_FILES || !files.every(validRequest)) {
    throw new Error("Undo needs the conversation and the files of one answer.");
  }
  // One request per path: two entries for the same file would each be undone against the same original content.
  const seen = new Set<string>();
  const unique = (files as RevertFileRequest[]).filter((file) => !seen.has(file.path) && Boolean(seen.add(file.path)));
  const planned = await Promise.all(unique.map((file) => planFile(chatId, file)));
  const refused = planned.filter((item): item is { path: string; reason: RevertRefusal } => "reason" in item);
  if (refused.length) return { reverted: [], refused };
  const writes = planned as Planned[];
  for (const item of writes) {
    if (item.remove) { await fs.unlink(item.resolved); continue; }
    const temp = path.join(path.dirname(item.resolved), `.${path.basename(item.resolved)}.agentlas-undo-${process.pid}-${Date.now()}`);
    await fs.writeFile(temp, item.content, { mode: item.mode & 0o7777 });
    try {
      await fs.rename(temp, item.resolved);
    } catch (error) {
      await fs.rm(temp, { force: true });
      throw error;
    }
  }
  return { reverted: writes.map((item) => item.path), refused: [] };
}
