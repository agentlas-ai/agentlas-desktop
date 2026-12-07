import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import type {
  ExternalCliFolderDiscovery,
  ExternalCliFolderImportInput,
  ExternalCliFolderImportResult,
  ExternalCliFolderImportRow,
  ExternalCliFolderSummary,
  Project,
  ExternalCliSessionImportInput,
  ExternalCliSessionSummary,
  CanonicalTaskWorkTarget,
  ChatHistoryEntry,
} from "../shared/types";
import { createChat, createProjectWorkChat, getChat, setChatRuntimeSelection, setChatWorkingFolder } from "./store/chats";
import { ensureCanonicalTaskForChat, getCanonicalTaskForChat } from "./store/tasks";
import { createProject, getProject, listProjects } from "./store/projects";
import { getDb } from "./store/db";
import { readJsonLines } from "./runtime/json-lines";
import { emitDesktopStoreChange } from "./store/change-bus";

type Provider = ExternalCliSessionSummary["provider"];

interface SourceFile {
  provider: Provider;
  filePath: string;
  sourceKey: string;
  modifiedAt: number;
  homeDir: string;
}

interface ParsedSession {
  summary: ExternalCliSessionSummary;
  messages: Omit<ChatHistoryEntry, "id">[];
  cwd: string;
}

const SOURCE_KEY_RE = /^sha256:[a-f0-9]{64}$/;
const MAX_SOURCE_FILES = 600;
const MAX_SOURCE_BYTES = 64 * 1024 * 1024;
const MAX_IMPORT_MESSAGES = 240;
const MAX_IMPORT_CHARS = 300_000;
const MAX_MESSAGE_CHARS = 12_000;

function sourceKey(provider: Provider, filePath: string): string {
  return `sha256:${createHash("sha256").update(`${provider}\0${filePath}`).digest("hex")}`;
}

function textValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return "";
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
    const item = entry as Record<string, unknown>;
    if (item.type !== "text" && item.type !== "input_text" && item.type !== "output_text") return [];
    return typeof item.text === "string" ? [item.text] : [];
  }).join("\n");
}

function messageText(value: unknown, limit = MAX_MESSAGE_CHARS): string {
  return textValue(value)
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .trim()
    .slice(0, limit);
}

function previewText(value: unknown, limit: number): string {
  return messageText(value, Math.max(limit * 4, limit)).replace(/\s+/g, " ").trim().slice(0, limit);
}

function isInternalContextEnvelope(text: string): boolean {
  const start = text
    .trimStart()
    .replace(/^(?:[─—-]+\s*)+/, "")
    .slice(0, 160)
    .toLowerCase();
  return [
    "[system]",
    "[developer]",
    "system message:",
    "developer message:",
    "<recommended_plugins",
    "<codex_internal_context",
    "<skills_instructions",
    "<environment_context",
    "<app-context",
    "<skill",
    "<command-message",
    "<command-name",
    "<local-command",
    "[agentlas session team policy]",
    "── previous turns ──",
    "── 이전 대화 ──",
    "previous turns",
    "이전 대화",
    "turn context (host-injected background",
    "turn context(host-injected background",
    "턴 컨텍스트 (호스트 주입",
    "턴 컨텍스트(호스트 주입",
    "# agents.md instructions",
  ].some((prefix) => start.startsWith(prefix));
}

function resolvedLocalPath(value: string): string {
  try {
    return fs.realpathSync(value);
  } catch {
    return path.resolve(value);
  }
}

function belongsToProject(cwd: string, projectFolder: string): boolean {
  if (!cwd || !projectFolder) return false;
  const candidate = resolvedLocalPath(cwd);
  const root = resolvedLocalPath(projectFolder);
  return candidate === root || candidate.startsWith(`${root}${path.sep}`);
}

function isPoorTitleCandidate(text: string): boolean {
  const start = text.trimStart().slice(0, 120).toLowerCase();
  return isInternalContextEnvelope(text)
    || start.startsWith("# files mentioned by the user:")
    || start.startsWith("referenced image files:");
}

function isPoorPreviewCandidate(text: string): boolean {
  const start = text.trimStart().slice(0, 160).toLowerCase();
  return isInternalContextEnvelope(text)
    || start.startsWith("## memory events")
    || start.startsWith("<turn_aborted>")
    || start.startsWith("<artifact:");
}

function stripInternalUserPrefix(text: string): string {
  const withoutTeamPolicy = text.replace(
    /^\[Agentlas (?:session team policy|세션 팀 정책)\][\s\S]*?\[\/Agentlas (?:session team policy|세션 팀 정책)\]\s*/i,
    "",
  ).trim();
  return isInternalContextEnvelope(withoutTeamPolicy) ? "" : withoutTeamPolicy;
}

function summaryText(text: string, source: SourceFile, limit: number): string {
  const homePattern = source.homeDir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return previewText(text, limit)
    .replace(new RegExp(homePattern, "g"), "[local home]")
    .replace(/\/(?:Users|home)\/[^/\s]+\/[^\s)>\],]+/g, "[local path]");
}

function validIso(value: unknown, fallbackMs: number): string {
  if (typeof value === "string" && Number.isFinite(Date.parse(value))) return new Date(value).toISOString();
  if (typeof value === "number" && Number.isFinite(value)) return new Date(value).toISOString();
  return new Date(fallbackMs).toISOString();
}

function collectJsonl(root: string, provider: Provider, homeDir: string): SourceFile[] {
  if (!fs.existsSync(root)) return [];
  const resolvedRoot = fs.realpathSync(root);
  const pending = [resolvedRoot];
  const rows: SourceFile[] = [];
  let visited = 0;
  while (pending.length > 0 && visited < 8_000) {
    const current = pending.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      visited += 1;
      if (visited >= 8_000) break;
      const candidate = path.join(current, entry.name);
      if (entry.isDirectory()) {
        pending.push(candidate);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith(".jsonl")) continue;
      try {
        const real = fs.realpathSync(candidate);
        if (real !== resolvedRoot && !real.startsWith(`${resolvedRoot}${path.sep}`)) continue;
        const stat = fs.statSync(real);
        if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_SOURCE_BYTES) continue;
        rows.push({ provider, filePath: real, sourceKey: sourceKey(provider, real), modifiedAt: stat.mtimeMs, homeDir });
      } catch {
        // A disappearing or unreadable CLI log is omitted from the local menu.
      }
    }
  }
  return rows;
}

function sourceFiles(homeDir: string): SourceFile[] {
  return [
    ...collectJsonl(path.join(homeDir, ".claude", "projects"), "claude-code", homeDir),
    ...collectJsonl(path.join(homeDir, ".codex", "sessions"), "codex", homeDir),
    ...collectJsonl(path.join(homeDir, ".codex", "archived_sessions"), "codex", homeDir),
  ].sort((left, right) => right.modifiedAt - left.modifiedAt).slice(0, MAX_SOURCE_FILES);
}

function pushMessage(
  messages: Omit<ChatHistoryEntry, "id">[],
  role: "user" | "assistant",
  rawText: unknown,
  timestamp: unknown,
  fallbackMs: number,
): void {
  const text = messageText(rawText);
  if (!text) return;
  messages.push({ role, text, createdAt: validIso(timestamp, fallbackMs) });
  while (messages.length > MAX_IMPORT_MESSAGES) messages.shift();
  let total = messages.reduce((sum, row) => sum + row.text.length, 0);
  while (total > MAX_IMPORT_CHARS && messages.length > 1) {
    total -= messages.shift()!.text.length;
  }
}

async function parseSession(source: SourceFile, includeMessages: boolean): Promise<ParsedSession | null> {
  const messages: Omit<ChatHistoryEntry, "id">[] = [];
  let sessionId = "";
  let cwd = "";
  let firstUser = "";
  let lastText = "";
  let lastPreviewText = "";
  let updatedAt = new Date(source.modifiedAt).toISOString();
  let observedMessages = 0;
  let observedChars = 0;
  let oversizedMessage = false;
  // Bytes, split on "\n" only: readline also breaks at U+2028/U+2029 inside JSON strings (runtime/json-lines).
  const stream = fs.createReadStream(source.filePath);
  try {
    for await (const line of readJsonLines(stream)) {
      if (!line || line.length > 2_000_000) continue;
      let row: Record<string, unknown>;
      try {
        const parsed = JSON.parse(line);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
        row = parsed as Record<string, unknown>;
      } catch {
        continue;
      }
      if (source.provider === "claude-code") {
        if (typeof row.sessionId === "string") sessionId = row.sessionId;
        if (typeof row.cwd === "string") cwd = row.cwd;
        const message = row.message && typeof row.message === "object" && !Array.isArray(row.message)
          ? row.message as Record<string, unknown>
          : null;
        const role = message?.role === "user" || message?.role === "assistant" ? message.role : null;
        if (!role || row.isMeta === true) continue;
        const extractedText = textValue(message?.content).replace(/\u0000/g, "").replace(/\r\n?/g, "\n").trim();
        const rawText = role === "user" ? stripInternalUserPrefix(extractedText) : extractedText;
        const text = rawText.slice(0, MAX_MESSAGE_CHARS);
        if (!text) continue;
        observedMessages += 1;
        observedChars += text.length;
        oversizedMessage ||= rawText.length > MAX_MESSAGE_CHARS;
        if (role === "user" && !firstUser && !isPoorTitleCandidate(text)) firstUser = text;
        lastText = text;
        if (!isPoorPreviewCandidate(text)) lastPreviewText = text;
        updatedAt = validIso(row.timestamp, source.modifiedAt);
        if (includeMessages) pushMessage(messages, role, text, row.timestamp, source.modifiedAt);
      } else {
        const payload = row.payload && typeof row.payload === "object" && !Array.isArray(row.payload)
          ? row.payload as Record<string, unknown>
          : null;
        if (row.type === "session_meta" && payload) {
          if (typeof payload.id === "string") sessionId = payload.id;
          if (typeof payload.cwd === "string") cwd = payload.cwd;
        }
        if (row.type !== "response_item" || payload?.type !== "message") continue;
        const role = payload.role === "user" || payload.role === "assistant" ? payload.role : null;
        if (!role) continue;
        const extractedText = textValue(payload.content).replace(/\u0000/g, "").replace(/\r\n?/g, "\n").trim();
        const rawText = role === "user" ? stripInternalUserPrefix(extractedText) : extractedText;
        const text = rawText.slice(0, MAX_MESSAGE_CHARS);
        if (!text) continue;
        observedMessages += 1;
        observedChars += text.length;
        oversizedMessage ||= rawText.length > MAX_MESSAGE_CHARS;
        if (role === "user" && !firstUser && !isPoorTitleCandidate(text)) firstUser = text;
        lastText = text;
        if (!isPoorPreviewCandidate(text)) lastPreviewText = text;
        updatedAt = validIso(row.timestamp, source.modifiedAt);
        if (includeMessages) pushMessage(messages, role, text, row.timestamp, source.modifiedAt);
      }
    }
  } finally {
    stream.destroy();
  }
  if (!sessionId || observedMessages === 0 || !firstUser) return null;
  const title = summaryText(firstUser, source, 72) || (source.provider === "codex" ? "Codex session" : "Claude Code session");
  return {
    summary: {
      sourceKey: source.sourceKey,
      provider: source.provider,
      title,
      preview: summaryText(lastPreviewText || lastText, source, 180),
      projectLabel: cwd ? path.basename(cwd) : null,
      updatedAt,
      messageCount: observedMessages,
      truncated: observedMessages > MAX_IMPORT_MESSAGES || observedChars > MAX_IMPORT_CHARS || oversizedMessage,
    },
    messages,
    cwd,
  };
}

async function mapLimited<T, R>(items: T[], concurrency: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index]);
    }
  }));
  return results;
}

export async function listExternalCliSessions(input: { projectId: string; query?: string; limit?: number; homeDir?: string }): Promise<ExternalCliSessionSummary[]> {
  if (!input || typeof input.projectId !== "string" || !input.projectId.trim()) throw new TypeError("Project is required");
  const project = getProject(input.projectId);
  if (!project?.folderPath) return [];
  const homeDir = input?.homeDir ?? os.homedir();
  const limit = Math.min(Math.max(Number(input?.limit) || 60, 1), 100);
  const query = String(input?.query ?? "").trim().toLocaleLowerCase();
  const parsed = await mapLimited(sourceFiles(homeDir), 6, async (source) => {
    try {
      return await parseSession(source, false);
    } catch {
      return null;
    }
  });
  return parsed.flatMap((row) => row && belongsToProject(row.cwd, project.folderPath!) ? [row.summary] : [])
    .filter((row) => !query || [row.title, row.preview, row.projectLabel ?? "", row.provider]
      .some((value) => value.toLocaleLowerCase().includes(query)))
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt))
    .slice(0, limit);
}

export async function importExternalCliSession(
  input: ExternalCliSessionImportInput,
  options?: { homeDir?: string },
): Promise<CanonicalTaskWorkTarget> {
  if (!input || typeof input.projectId !== "string" || !input.projectId.trim()) throw new TypeError("Project is required");
  if (typeof input.sourceKey !== "string" || !SOURCE_KEY_RE.test(input.sourceKey)) throw new TypeError("Invalid external session reference");
  const originSurface = input.originSurface === undefined ? "work" : input.originSurface;
  if (originSurface !== "work" && originSurface !== "one") throw new TypeError("Invalid import surface");
  const project = getProject(input.projectId);
  if (!project) throw new Error("Project is unavailable");
  const source = sourceFiles(options?.homeDir ?? os.homedir()).find((candidate) => candidate.sourceKey === input.sourceKey);
  if (!source) throw new Error("The CLI session is no longer available");
  const parsed = await parseSession(source, true);
  if (!parsed || parsed.messages.length === 0) throw new Error("The CLI session has no importable conversation");
  if (!project.folderPath || !belongsToProject(parsed.cwd, project.folderPath)) {
    throw new Error("This CLI session belongs to a different project folder");
  }

  const chat = originSurface === "work"
    ? createProjectWorkChat({ projectId: project.id, title: parsed.summary.title })
    : createChat({ projectId: project.id, title: parsed.summary.title, taskMode: "task", originSurface });
  if (project.folderPath) setChatWorkingFolder(chat.id, project.folderPath);
  setChatRuntimeSelection(chat.id, {
    kind: parsed.summary.provider,
    source: "external-cli-session-import",
    role: "orchestrator",
    inherit: false,
  }, "external-cli-import");
  const db = getDb();
  db.transaction(() => {
    for (const message of parsed.messages) {
      db.prepare("INSERT INTO chat_messages (id, chat_id, role, text, created_at) VALUES (?, ?, ?, ?, ?)")
        .run(randomUUID(), chat.id, message.role, message.text, message.createdAt);
    }
    db.prepare("UPDATE chats SET updated_at = ?, used_at = COALESCE(used_at, ?) WHERE id = ?")
      .run(parsed.summary.updatedAt, parsed.summary.updatedAt, chat.id);
  })();
  // Import is an explicit request to resume prior project work. One normally
  // starts Task-free, so promote this copied project transcript deliberately
  // instead of relying on createChat's Work-only default.
  ensureCanonicalTaskForChat(chat.id);
  emitDesktopStoreChange({ entity: "chat", id: chat.id });
  const stored = getChat(chat.id);
  const task = getCanonicalTaskForChat(chat.id);
  if (!stored || !task) throw new Error("Imported session could not be opened as project work");
  return { taskId: task.id, chatId: stored.id, title: stored.title };
}


// ── First-run onboarding: folders ────────────────────────────────────────────────────────────────────────────────────
// The onboarding chat needs "which folders did I use Claude Code / Codex in", but list() is per project and hides raw
// paths. These two functions give the renderer folder summaries keyed by an opaque hash; the path never leaves Main,
// and import only runs for keys the person approved (Main re-derives the path from its own scan).

const MAX_FOLDERS_LISTED = 100;
const DEFAULT_SESSIONS_PER_FOLDER = 20;

function folderKeyOf(resolvedPath: string): string {
  return `folder:${createHash("sha256").update(resolvedPath).digest("hex")}`;
}

interface FolderBucket {
  folderKey: string;
  resolved: string;
  label: string;
  sessions: ExternalCliSessionSummary[];
  providers: Set<Provider>;
}

function isDirectory(target: string): boolean {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

/** Home itself, the filesystem root and a drive root are never offered as a project. */
function isTooBroad(resolved: string, homeDir: string): boolean {
  const parsed = path.parse(resolved);
  return resolved === parsed.root || resolved === resolvedLocalPath(homeDir);
}

async function scanFolderBuckets(homeDir: string): Promise<Map<string, FolderBucket>> {
  const parsed = await mapLimited(sourceFiles(homeDir), 6, async (source) => {
    try {
      return await parseSession(source, false);
    } catch {
      return null;
    }
  });
  const buckets = new Map<string, FolderBucket>();
  for (const row of parsed) {
    if (!row || !row.cwd) continue;
    const resolved = resolvedLocalPath(row.cwd);
    const key = folderKeyOf(resolved);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { folderKey: key, resolved, label: path.basename(resolved) || resolved, sessions: [], providers: new Set() };
      buckets.set(key, bucket);
    }
    bucket.sessions.push(row.summary);
    bucket.providers.add(row.summary.provider);
  }
  for (const bucket of buckets.values()) {
    bucket.sessions.sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
  }
  return buckets;
}

function projectForFolder(resolved: string): Project | null {
  return listProjects().find((project) => project.folderPath && resolvedLocalPath(project.folderPath) === resolved) ?? null;
}

export async function discoverExternalCliFolders(options?: { homeDir?: string }): Promise<ExternalCliFolderDiscovery> {
  const homeDir = options?.homeDir ?? os.homedir();
  const buckets = await scanFolderBuckets(homeDir);
  const rows: ExternalCliFolderSummary[] = [];
  let totalSessions = 0;
  for (const bucket of buckets.values()) {
    if (isTooBroad(bucket.resolved, homeDir)) continue;
    totalSessions += bucket.sessions.length;
    rows.push({
      folderKey: bucket.folderKey,
      label: bucket.label,
      sessionCount: bucket.sessions.length,
      lastUsedAt: bucket.sessions[0]?.updatedAt ?? new Date(0).toISOString(),
      providers: [...bucket.providers].sort(),
      exists: isDirectory(bucket.resolved),
      alreadyProject: projectForFolder(bucket.resolved) !== null,
    });
  }
  rows.sort((left, right) => Date.parse(right.lastUsedAt) - Date.parse(left.lastUsedAt));
  return { folders: rows.slice(0, MAX_FOLDERS_LISTED), totalFolders: rows.length, totalSessions };
}

export async function importExternalCliFolders(
  input: ExternalCliFolderImportInput,
  options?: { homeDir?: string; onProjectCreated?: (project: Project) => void },
): Promise<ExternalCliFolderImportResult> {
  const keys = Array.isArray(input?.folderKeys)
    ? [...new Set(input.folderKeys.filter((key): key is string => typeof key === "string" && /^folder:[a-f0-9]{64}$/.test(key)))].slice(0, MAX_FOLDERS_LISTED)
    : [];
  if (keys.length === 0) throw new TypeError("At least one folder is required");
  const perFolder = Math.min(Math.max(Math.floor(Number(input?.maxSessionsPerFolder)) || DEFAULT_SESSIONS_PER_FOLDER, 1), 30);
  const homeDir = options?.homeDir ?? os.homedir();
  const buckets = await scanFolderBuckets(homeDir);
  const out: ExternalCliFolderImportRow[] = [];
  for (const key of keys) {
    const bucket = buckets.get(key);
    const row: ExternalCliFolderImportRow = { folderKey: key, label: bucket?.label ?? "", projectId: null, createdProject: false, imported: 0, skipped: 0, failed: 0, reason: null };
    out.push(row);
    if (!bucket) { row.reason = "unknown_folder"; continue; }
    if (isTooBroad(bucket.resolved, homeDir)) { row.reason = "too_broad"; continue; }
    if (!fs.existsSync(bucket.resolved)) { row.reason = "missing_folder"; continue; }
    if (!isDirectory(bucket.resolved)) { row.reason = "not_directory"; continue; }
    let project = projectForFolder(bucket.resolved);
    if (!project) {
      try {
        project = createProject({ name: bucket.label, sourceType: "local", folderPath: bucket.resolved });
        row.createdProject = true;
        options?.onProjectCreated?.(project);
      } catch {
        row.reason = "project_failed";
        continue;
      }
    }
    row.projectId = project.id;
    for (const session of bucket.sessions.slice(0, perFolder)) {
      // Running onboarding twice must not copy the same conversation twice: import sets the chat's title and
      // updated_at from the session summary, so the same pair in this project means it is already here.
      const present = getDb()
        .prepare("SELECT 1 AS hit FROM chats WHERE project_id = ? AND title = ? AND updated_at = ? LIMIT 1")
        .get(project.id, session.title, session.updatedAt) as { hit?: number } | undefined;
      if (present) { row.skipped += 1; continue; }
      try {
        await importExternalCliSession({ sourceKey: session.sourceKey, projectId: project.id, originSurface: "work" }, { homeDir });
        row.imported += 1;
      } catch (error) {
        if (process.env.AGENTLAS_DEBUG_ONBOARDING) console.error("[onboarding-import]", error);
        row.failed += 1;
      }
    }
    if (bucket.sessions.length === 0) row.reason = "no_sessions";
    else if (row.failed > 0) row.reason = "some_sessions_failed";
  }
  return { folders: out };
}
