/**
 * The files a plural Work wrote into its own output folder (<userData>/one/<oneId>/personal/output/<chatId>/, one-per-Work chat), as the metadata its finish report carries (`files`, service companion-handoff-files.mjs):
 * at most 8 of { name, path (relative to that folder, posix), size, mime, chatId }. The bytes stay here; the phone opens them from this host with its existing transport (`one.artifacts.recent { chatId }`, matched by path / name).
 * Dot names (.agentlas, .gitignore ...), symlinks, empty and over-cap files are skipped; the newest files come first. Bounded and synchronous: a folder of thousands of files costs a capped scan, never a hang. Pure over the folder it is given.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chatFileSourceText, rewriteChatFilePaths } from "../mobile-bridge/chat-file-links";

export interface PluralFile { name: string; path: string; size: number; mime: string; chatId: string; /** With `ordinal`: where the host can resolve the file for the phone's chat.file.open — the Work's answer message that names the file by its absolute path, and the file's 0-based position among that message's path tokens (chat-file-links.ts). Both or neither (neither only when there is no answer message). ordinal is 0-based. */ messageId?: string; ordinal?: number }
export const PLURAL_FILES_MAX = 8;
export const PLURAL_FILE_MAX_BYTES = 50 * 1024 * 1024;   // basis: set value (정한 값 — 근거 없음): the phone skips a chat file over 96 MB itself; a Work's output over 50 MB is not offered to a phone card.
const SCAN_DEPTH = 4, SCAN_ENTRIES = 400;
const NAME_OK = (n: string): boolean => n.length > 0 && [...n].length <= 180 && !/[\u0000-\u001f\u007f-\u009f\u2028\u2029\\/]/.test(n);
const MIME: Record<string, string> = {
  md: "text/markdown", markdown: "text/markdown", txt: "text/plain", csv: "text/csv", tsv: "text/tab-separated-values", json: "application/json", html: "text/html", htm: "text/html", xml: "application/xml", yaml: "application/yaml", yml: "application/yaml",
  pdf: "application/pdf", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", hwp: "application/x-hwp", hwpx: "application/hwp+zip", zip: "application/zip",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", mp3: "audio/mpeg", wav: "audio/wav", mp4: "video/mp4", mov: "video/quicktime",
  py: "text/x-python", ts: "text/typescript", js: "text/javascript", css: "text/css",
};
export const mimeOfName = (name: string): string => MIME[name.slice(name.lastIndexOf(".") + 1).toLowerCase()] ?? "application/octet-stream";

export function listWorkOutputFiles(outputDir: string, chatId: string): PluralFile[] {
  const found: Array<PluralFile & { at: number }> = [];
  let seen = 0;
  const walk = (dir: string, rel: string, depth: number): void => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (seen++ >= SCAN_ENTRIES) return;
      if (e.name.startsWith(".") || !NAME_OK(e.name)) continue;
      const full = path.join(dir, e.name), relPath = rel ? `${rel}/${e.name}` : e.name;
      let st: fs.Stats;
      try { st = fs.lstatSync(full); } catch { continue; }
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) { if (depth < SCAN_DEPTH) walk(full, relPath, depth + 1); continue; }
      if (!st.isFile() || st.size <= 0 || st.size > PLURAL_FILE_MAX_BYTES || [...relPath].length > 300) continue;
      found.push({ name: e.name, path: relPath, size: st.size, mime: mimeOfName(e.name), chatId, at: st.mtimeMs });
    }
  };
  try { if (!fs.statSync(outputDir).isDirectory()) return []; } catch { return []; }
  walk(outputDir, "", 0);
  return found.sort((a, b) => b.at - a.at || (a.path < b.path ? -1 : 1)).slice(0, PLURAL_FILES_MAX).map(({ at: _at, ...file }) => file);
}

/**
 * Files a Work made OUTSIDE its output folder where the person asked for them (the top level of their Desktop, Documents or Downloads) and that its
 * answer names: copied into the output folder so the phone can open them like the Work's own files (a Work told "on my desktop" writes to ~/Desktop).
 * Only a file BORN inside the run's window (`birthtimeMs`, a filesystem fact) whose exact name appears in the answer is taken: the folder's entries are
 * matched against the text, the text is never parsed for paths. The original stays where it is; a copy already present is kept (idempotent).
 * Bounded: three folders, SCAN_ENTRIES entries each, at most PLURAL_FILES_MAX copies, the same size cap. Returns how many were copied now.
 */
// basis: set value (정한 값): a write that lands just before the run's first event or just after its last
export function adoptNamedNewFiles(outputDir: string, answerText: string, window: { from: number; to: number }, home: string = os.homedir(), SLACK_MS = 60_000): number {
  if (!answerText || !Number.isFinite(window.from) || !Number.isFinite(window.to) || window.to < window.from) return 0;
  let copied = 0, taken = 0;
  for (const folder of ["Desktop", "Documents", "Downloads"]) {
    const dir = path.join(home, folder);
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }).slice(0, SCAN_ENTRIES); } catch { continue; }
    for (const e of entries) {
      if (taken >= PLURAL_FILES_MAX) return copied;
      if (!e.isFile() || e.name.startsWith(".") || !NAME_OK(e.name) || !answerText.includes(e.name)) continue;
      const full = path.join(dir, e.name);
      let st: fs.Stats;
      try { st = fs.lstatSync(full); } catch { continue; }
      if (!st.isFile() || st.size <= 0 || st.size > PLURAL_FILE_MAX_BYTES) continue;
      if (st.birthtimeMs < window.from - SLACK_MS || st.birthtimeMs > window.to + SLACK_MS) continue;
      taken += 1;
      const target = path.join(outputDir, e.name);
      try {
        if (fs.existsSync(target)) continue;
        fs.mkdirSync(outputDir, { recursive: true });
        fs.copyFileSync(full, target, fs.constants.COPYFILE_EXCL);
        copied += 1;
      } catch { /* a copy that cannot be made leaves that file out, never a failed end */ }
    }
  }
  return copied;
}

/**
 * Adds `messageId` + `ordinal` to the files the Work's ANSWER names by an absolute path (or `~/`): chat.file.open {chatId, messageId, ordinal, name} re-reads that stored message and takes the ordinal-th path token of it
 * (the same tokenizer as the history projection), then admits the path under the chat's asset roots. ORDINAL BASE: 0 (the first path token of the message is ordinal 0), exactly as chatFileTokenAt / the history links number them.
 * A file the answer does not name by such a path gets the same messageId and an ordinal past the last token (the host then opens it by name from the Work chat's own output folder). `answer` = the Work's final assistant message ({ id, text }); null = none known.
 */
export function withChatFileLinks(files: PluralFile[], outputDir: string, answer: { id: string; text: string } | null): PluralFile[] {
  if (!answer || typeof answer.id !== "string" || answer.id === "" || typeof answer.text !== "string" || files.length === 0) return files;
  let tokens: ReturnType<typeof rewriteChatFilePaths>["tokens"];
  try { tokens = rewriteChatFilePaths(chatFileSourceText(answer.text), false).tokens; } catch { return files; }
  const real = (p: string): string => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
  const taken = new Set<number>();
  let beyond = 0;
  return files.map((file) => {
    const abs = real(path.join(outputDir, ...file.path.split("/")));
    const hit = tokens.find((t) => !taken.has(t.ordinal) && t.linkable && t.name === file.name && (() => {
      let p = t.path; if (p === "~" || p.startsWith("~/")) p = path.join(os.homedir(), p.slice(1));
      return path.isAbsolute(p) && real(p) === abs;
    })());
    if (hit) { taken.add(hit.ordinal); return { ...file, messageId: answer.id, ordinal: hit.ordinal }; }
    // The answer does not name this file by a path the host reads back (a bare "파일: a.md"): the file still gets the answer's messageId and an ordinal PAST the last path token, so the host finds no token there and opens it by name from the
    // Work chat's own output folder (legacy-chat-video.ts openOwnOutputFile). Each such file has its own ordinal.
    const past = Math.min(tokens.length + beyond, 10_000); beyond += 1;
    return { ...file, messageId: answer.id, ordinal: past };
  });
}
