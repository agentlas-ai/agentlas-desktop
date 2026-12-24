import { isLiveProviderRetry, type OneActivityItem, type OneActivityState } from "./one-activity";
import { providerRetryDoneText, providerRetryText } from "@shared/provider-retry";
import { diffStatFromUnifiedDiff, normalizeToolCall, mcpServerName, stripCwdPrefix, type ToolCallDetail } from "@shared/tool-call-detail";
import { mergeConsecutiveThoughts } from "@shared/turn-activity-rows";
import { parseShellCommand, stripShellWrapper } from "@shared/exploratory-shell";
import { toolFailureCopy, type ToolFailureCode } from "@shared/tool-failure";
import type { ToolInvocationOrigin } from "@shared/tool-invocation-origin";
import { redactSecrets } from "@shared/secret-patterns";
import { BUILTIN_ONE_AGENT_ID, BUILTIN_ORCHESTRATOR_AGENT_ID } from "@shared/builtin-agent-ids";
import type { InvocationPlanEntry } from "@shared/invocation-plan";
import { toolObservationAction } from "./tool-observation";
import { mcpToolLeafLabel, screenToolLabelLang } from "./tool-labels";
import {
  ownerActivityText,
  ownerAgentLabel,
  ownerAgentLabelOrNull,
  agentKey,
  type OwnerActivityContext,
} from "@shared/owner-visible-activity-text";

/**
 * One turn's work, in the shape Codex draws it.
 *
 * `OneActivityState` is the typed protocol projection (one row per event id).
 * This module folds those rows into the cells a person reads: consecutive
 * reads/lists/searches become one "Explored" cell, an `npm test` is "Ran", a
 * patch is "Edited file (+n −m)", a reasoning span is "Thought for Ns" whose
 * body is the model's own summary. Nothing here invents copy about *what* the
 * model is doing — the headline while working is the model's latest thought
 * headline; when a runtime gives none, the verb of the running cell is used.
 *
 * Reference: `openai/codex` `codex-rs/tui/src/exec_cell/render.rs`
 * (Exploring/Explored · Running/Ran · Read/List/Search lines) and
 * `history_cell/{patches,mcp,search,separators}.rs` (Edited · Called ·
 * Searched the web · "Worked for").
 */

export type OneWorkCellStatus = "running" | "completed" | "failed" | "cancelled";

export interface OneWorkExploreEntry {
  op: "read" | "list" | "search";
  /** A group may contain both finished and still running calls. */
  status?: OneWorkCellStatus;
  /** "a.ts, b.ts" · "src/" · "query in path" — already joined for display. */
  label: string;
  toolName?: string;
  origin?: ToolInvocationOrigin;
  callId?: string;
  /** Why this one call failed (the tool's own error, first line): a failed Read/List/Search row names its reason instead of a bare "Failed". */
  failure?: string;
}

const exploreLabels = {
  read: { running: ["읽는 중", "Reading"], completed: ["읽음", "Read"], failed: ["읽기 실패", "Read failed"], cancelled: ["읽기 취소", "Read cancelled"] },
  list: { running: ["목록 조회 중", "Listing"], completed: ["목록", "List"], failed: ["목록 조회 실패", "List failed"], cancelled: ["목록 조회 취소", "List cancelled"] },
  search: { running: ["검색 중", "Searching"], completed: ["검색", "Search"], failed: ["검색 실패", "Search failed"], cancelled: ["검색 취소", "Search cancelled"] },
} as const;

export function exploreEntryLabel(entry: OneWorkExploreEntry, locale: "ko" | "en"): string {
  const status = entry.status ?? (entry.failure ? "failed" : "completed");
  return exploreLabels[entry.op][status][locale === "ko" ? 0 : 1];
}

export interface OneWorkEditFile {
  path: string;
  op: "edit" | "write";
  added?: number;
  removed?: number;
}

interface CellBase {
  id: string;
  status: OneWorkCellStatus;
  startedAt: string;
  /**
   * Delegated teammate who performed this step (typed event attribution). In a
   * group room the tool log must say *who* called the tool (G-4); absent for
   * One's own orchestrator steps.
   */
  agent?: string;
  agentId?: string;
  model?: string;
  observedModel?: string;
  updatedAt?: string;
  toolName?: string;
  origin?: ToolInvocationOrigin;
  callId?: string;
}

export type OneWorkCell =
  | (CellBase & { kind: "thought"; headline?: string; body?: string; durationMs?: number })
  | (CellBase & { kind: "explore"; entries: OneWorkExploreEntry[] })
  | (CellBase & { kind: "run"; command: string; output?: string; exitCode?: number | null; summary?: string; failureCode?: ToolFailureCode })
  | (CellBase & { kind: "edit"; files: OneWorkEditFile[]; diff?: string; diffSource?: "request" | "result" })
  | (CellBase & { kind: "web_search"; query: string })
  | (CellBase & { kind: "fetch"; url: string; statusCode?: number })
  | (CellBase & { kind: "call"; label: string; detail?: string; args?: string; result?: string; failureCode?: ToolFailureCode })
  | (CellBase & { kind: "agent"; name: string; role?: string; phase?: OneActivityItem["phase"]; terminalObserved?: boolean })
  | (CellBase & { kind: "notice"; level: "info" | "success" | "warning" | "error"; message: string; details?: string; activityCode?: OneActivityItem["activityCode"] })
  /** Only when a turn had no thought and no tool: the one thing that happened was writing the answer. */
  | (CellBase & { kind: "answer"; chars?: number });

export interface OneWorkDivider {
  id: string;
  message: string;
  observedAt: string;
}

export interface OneWorkPresentation {
  cells: OneWorkCell[];
  /** Conversation-boundary notices (context compaction) — drawn outside the collapsible block. */
  dividers: OneWorkDivider[];
  running: boolean;
  /**
   * Live one-line status: the runtime's active plan step, else what is running now (tool label or the model's thought
   * headline), else the latest step, else a short verb. Structured data only.
   */
  headline: string;
  /** Immutable run duration once the lifecycle row settled. */
  durationMs?: number;
  /** Model/runtime label the run actually executed with (표시=실행, C-D-1). */
  model?: string;
  terminal?: "completed" | "failed" | "cancelled";
  /** Message carried by a failed/cancelled terminal row, if any. */
  terminalMessage?: string;
  terminalErrorCode?: string;
}

/** Unknown provider prose remains available in details, never used to guess a cause. */
export function terminalFailureCopy(code: string | undefined, locale: "ko" | "en"): string {
  const toolCopy = toolFailureCopy(code, locale);
  if (toolCopy) return toolCopy;
  if (code === "local_context_limit_exceeded") return locale === "ko"
    ? "선택한 모델의 문맥 한도를 넘었습니다. 입력을 줄이거나 모델 설정을 확인하세요."
    : "The selected model's context limit was exceeded. Reduce the input or check its settings.";
  if (code === "local_context_measurement_unavailable") return locale === "ko"
    ? "선택한 모델의 문맥 한도를 확인하지 못했습니다. 로컬 모델 상태를 확인하세요."
    : "The selected model's context capacity could not be checked. Check the local model's status.";
  return locale === "ko" ? "작업을 마치지 못했습니다. 상세 내용을 확인하세요." : "The task could not finish. Open the details.";
}

export function formatWorkElapsed(ms: number, locale?: "ko" | "en"): string {
  const seconds = Math.max(0, Math.floor(ms / 1_000));
  const ko = locale === "ko";
  if (seconds < 60) return ko ? `${seconds}초` : `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return ko ? `${minutes}분 ${seconds % 60}초` : `${minutes}m ${seconds % 60}s`;
  const hours = Math.floor(minutes / 60);
  return ko ? `${hours}시간 ${minutes % 60}분 ${seconds % 60}초` : `${hours}h ${minutes % 60}m ${seconds % 60}s`;
}

/** The step the runtime marked in progress, or undefined. */
export function activePlanStep(entries: readonly InvocationPlanEntry[] | undefined): InvocationPlanEntry | undefined {
  return entries?.find((entry) => entry.status === "in_progress");
}

const MARKDOWN_EMPHASIS_RE = /(\*\*|__|\*|_|`)/g;

/**
 * First readable line of a thought: Codex sends `**Headline**` lines, Gemini
 * `**Subject**\n\nbody`, Claude free prose. Strip emphasis/list markers and cap.
 */
export function thoughtHeadline(text: string | undefined, max = 96): string | undefined {
  if (!text) return undefined;
  const line = text
    .split(/\r?\n/)
    .map((candidate) => candidate.replace(MARKDOWN_EMPHASIS_RE, "").replace(/^\s*(?:[-*•]|\d+\.)\s+/, "").replace(/^#+\s*/, "").trim())
    .find((candidate) => candidate.length > 0);
  if (!line) return undefined;
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

function itemStatus(item: OneActivityItem): OneWorkCellStatus {
  if (item.status === "running" || item.status === "cancelling") return "running";
  if (item.status === "failed") return "failed";
  if (item.status === "cancelled") return "cancelled";
  return "completed";
}

function mergeStatus(a: OneWorkCellStatus, b: OneWorkCellStatus): OneWorkCellStatus {
  if (a === "running" || b === "running") return "running";
  if (a === "failed" || b === "failed") return "failed";
  if (a === "cancelled" || b === "cancelled") return "cancelled";
  return "completed";
}

function basename(path: string): string {
  return path.replace(/[\\/]+$/, "").split(/[\\/]/).filter(Boolean).at(-1) || path;
}

type Classified =
  | { cell: "explore"; entries: OneWorkExploreEntry[] }
  | { cell: "run"; command: string; output?: string; exitCode?: number | null; summary?: string }
  | { cell: "edit"; file: OneWorkEditFile; diff?: string; diffSource?: "request" | "result" }
  | { cell: "web_search"; query: string }
  | { cell: "fetch"; url: string; statusCode?: number }
  | { cell: "call"; label: string; detail?: string; connected?: boolean };

/** Sentinel label; localized at render ("연결된 도구 사용" / "Use connected tool"). */
export const CONNECTED_TOOL_LABEL = "__connected_tool__";

function parseJsonRecord(value: string | undefined): Record<string, unknown> {
  if (!value) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function pickText(source: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const candidate = source[key];
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
  }
  return undefined;
}

function exploreEntriesFromShell(command: string, cwd: string | null): OneWorkExploreEntry[] | null {
  const parsed = parseShellCommand(command);
  const rel = (value: string) => {
    const unquoted = value.replace(/^["']|["']$/g, "");
    return stripCwdPrefix(unquoted, cwd ?? undefined) || unquoted;
  };
  if (parsed.length === 0 || parsed.some((segment) => segment.op === "run")) return null;
  const entries: OneWorkExploreEntry[] = [];
  const reads: string[] = [];
  const flushReads = () => {
    if (reads.length > 0) {
      entries.push({ op: "read", label: [...new Set(reads)].join(", ") });
      reads.length = 0;
    }
  };
  for (const segment of parsed) {
    if (segment.op === "read") {
      reads.push(segment.name);
      continue;
    }
    flushReads();
    if (segment.op === "list") entries.push({ op: "list", label: rel(segment.path) });
    else if (segment.op === "search") {
      const label = segment.query && segment.path
        ? `${segment.query} in ${rel(segment.path)}`
        : segment.query ?? segment.cmd;
      entries.push({ op: "search", label });
    }
  }
  flushReads();
  return entries;
}

/** Presentation only. A return value cannot declare a new file or change the call's status. */
function returnedEditDiff(raw: string | undefined, path: string, cwd: string | null): string | undefined {
  if (!path || !raw || raw.length > 64_000) return;
  let value: unknown = raw;
  if (raw.trimStart().startsWith("{")) {
    const parsed = parseJsonRecord(raw);
    const data = parsed.structuredContent ?? parsed;
    if (!data || typeof data !== "object" || !("diff" in data) || parsed.isError === true) return;
    value = data.diff;
  }
  if (typeof value !== "string") return;
  const diff = value.replace(/\r\n/g, "\n");
  const lines = diff.split("\n");
  if (lines.length > 2000) return;
  let i = 0;
  if (lines[i]?.startsWith("diff --git ")) i++;
  if (lines[i]?.startsWith("index ")) i++;
  const from = lines[i++], to = lines[i++];
  if (!from?.startsWith("--- ") || !to?.startsWith("+++ ") || !lines[i]?.startsWith("@@ ")) return;
  const oldPath = from.slice(4).split("\t")[0], newPath = to.slice(4).split("\t")[0];
  const gitPaths = oldPath.startsWith("a/") && newPath.startsWith("b/");
  const matches = (name: string) => stripCwdPrefix(gitPaths ? name.slice(2) : name, cwd ?? undefined) === path;
  if (!matches(oldPath) || !matches(newPath)) return;
  for (; i < lines.length; i++) {
    if (lines[i].startsWith("diff --git ") || (lines[i].startsWith("--- ") && lines[i+1]?.startsWith("+++ "))) return;
  }
  return redactSecrets(diff);
}

function classifyTool(item: OneActivityItem, workspacePath: string | null): Classified {
  const tool = item.tool!;
  const detail: ToolCallDetail = normalizeToolCall({
    name: tool.name,
    args: tool.args,
    result: tool.result,
    cwd: workspacePath ?? undefined,
  });
  switch (detail.type) {
    case "read":
      return { cell: "explore", entries: [{ op: "read", label: basename(detail.filePath) || detail.filePath }] };
    case "list":
      return { cell: "explore", entries: [{ op: "list", label: detail.path || "." }] };
    case "search": {
      if (detail.mode === "web") return { cell: "web_search", query: detail.query };
      const searchPath = detail.path ? (stripCwdPrefix(detail.path, workspacePath ?? undefined) || detail.path) : "";
      const label = detail.query && searchPath ? `${detail.query} in ${searchPath}` : (detail.query || searchPath || "");
      return { cell: "explore", entries: [{ op: "search", label }] };
    }
    case "shell": {
      const command = stripShellWrapper(detail.command);
      const entries = command ? exploreEntriesFromShell(command, workspacePath) : null;
      if (entries && entries.length > 0) return { cell: "explore", entries };
      // The runtime's own one-line description of the command (Claude Code Bash `description`), an exact input field.
      const summary = pickText(parseJsonRecord(tool.args), ["description"]);
      return {
        cell: "run",
        command,
        ...(detail.output ? { output: detail.output } : {}),
        ...(detail.exitCode !== undefined ? { exitCode: detail.exitCode } : {}),
        ...(summary ? { summary: summary.replace(/\s+/g, " ").slice(0, 240) } : {}),
      };
    }
    case "edit": {
      const returned = item.status === "completed" && !tool.isError
        ? returnedEditDiff(tool.result, detail.filePath, workspacePath) : undefined;
      const diff = returned ?? (detail.unifiedDiff && redactSecrets(detail.unifiedDiff));
      const stat = returned ? diffStatFromUnifiedDiff(returned) : detail.diffStat;
      return {
        cell: "edit",
        file: {
          path: detail.filePath,
          op: "edit",
          ...(stat ? { added: stat.added, removed: stat.removed } : {}),
        },
        ...(diff ? { diff, diffSource: returned ? "result" as const : "request" as const } : {}),
      };
    }
    case "write":
      return { cell: "edit", file: { path: detail.filePath, op: "write" } };
    case "fetch":
      return { cell: "fetch", url: detail.url, ...(detail.statusCode !== undefined ? { statusCode: detail.statusCode } : {}) };
    case "sub_agent":
      return { cell: "call", label: detail.subAgentType ?? tool.name, ...(detail.description ? { detail: detail.description } : {}) };
    case "plan":
      return { cell: "call", label: "plan", ...(detail.text ? { detail: detail.text } : {}) };
    case "todo": {
      const done = detail.items.filter((entry) => entry.completed).length;
      return {
        cell: "call",
        label: "todo",
        detail: `${done}/${detail.items.length}\n${detail.items.map((entry) => `${entry.completed ? "☑" : "☐"} ${entry.text}`).join("\n")}`,
      };
    }
    case "browser":
      return { cell: "call", label: `browser:${detail.action}`, ...(detail.target ? { detail: detail.target } : {}) };
    case "plain_text":
      return { cell: "call", label: detail.label };
    case "unknown":
    default: {
      // Some Codex hosts expose only the `mcp_tool_call` envelope and omit the
      // private tool arguments from the durable ledger. The envelope name is
      // not an action a person can read; name the server/tool when the args
      // carry them, otherwise say truthfully that a connected tool was used.
      if (/^(?:mcp[_. -]*tool[_. -]*call|custom_tool_call)$/i.test(tool.name.trim())) {
        const parsed = parseJsonRecord(tool.args);
        const server = pickText(parsed, ["server", "server_name", "serverName", "mcp_server"]);
        const named = pickText(parsed, ["tool", "tool_name", "toolName", "name"]);
        const readable = server && named ? `${server} · ${named}` : named || server;
        return { cell: "call", label: readable ?? CONNECTED_TOOL_LABEL, connected: !readable };
      }
      // Agentlas's own harness door: the row names the operation it ran ("finance.search"), not the transport
      // ("agentlas-turn-harness_call"), which read as an internal id on the owner's screen.
      if (/^(?:mcp__)?agentlas[-_]turn(?:__|[-_.])harness[_-](?:call|describe)$/i.test(tool.name.trim())) {
        const parsed = parseJsonRecord(tool.args);
        const operation = pickText(parsed, ["operation", "id"]);
        return { cell: "call", label: operation ?? CONNECTED_TOOL_LABEL, connected: !operation };
      }
      const server = mcpServerName(tool.name);
      const leaf = server ? tool.name.split("__").slice(2).join("__").replace(/[-_]+/g, " ").trim() : "";
      // The leaf is named by the one tool-label table when it has a row for it ("one team · message send" in a Korean screen).
      const named = server ? mcpToolLeafLabel(tool.name, screenToolLabelLang()) : null;
      return { cell: "call", label: server ? (named ? named : leaf ? `${server} · ${leaf}` : server) : tool.name };
    }
  }
}

/** Identity is scoped to this single invocation projection. Names never join workers. */
function cellAttribution(item: OneActivityItem): Pick<CellBase, "agent" | "agentId" | "model" | "observedModel" | "updatedAt"> {
  return {
    ...(item.agentName?.trim() ? { agent: item.agentName.trim() } : {}),
    ...(item.agentId ? { agentId: item.agentId } : {}),
    ...(item.model ? { model: item.model } : {}),
    ...(item.observedModel ? { observedModel: item.observedModel } : {}),
    updatedAt: item.updatedAt ?? item.completedAt ?? item.observedAt,
  };
}

function sameCellActor(cell: OneWorkCell, item: OneActivityItem): boolean {
  if (cell.agentId || item.agentId) return Boolean(cell.agentId && cell.agentId === item.agentId);
  // Unattributed owner rows can fold; named workers without identity cannot.
  return !cell.agent && !item.agentName;
}

/**
 * A host note the owner does not need to act on: the app's own info/success
 * notice ("이번 실행에 고른 AI …", "연결된 도구로 작업을 계속합니다 …", "브라우저
 * 캡처를 저장했습니다"). The screen folds these into one quiet line per turn;
 * the rows themselves stay in the ledger and open from that line.
 *
 *
 * rows (Thread Marketing ledger: runtime-selected + mcp-selection-undecided on
 * every run, native-browser-capture-bound ×2–6 on browser runs, all level=info).
 * Decided by the typed level and activity code only — never by the wording.
 * Warnings, failures and live activity states (retry/queue) stay prominent.
 */
export function isQuietHostNote(cell: OneWorkCell): cell is Extract<OneWorkCell, { kind: "notice" }> {
  return cell.kind === "notice"
    && !cell.activityCode
    && cell.status !== "failed"
    && (cell.level === "info" || cell.level === "success");
}

/**
 * One is the turn's orchestrator, not a worker of it. Its rows stay inline
 * (attributed), but a worker card for it only repeated the latest row and read
 * "실행 모델 미확인" beside a header that already names the executed model.
 */
export function isOneOrchestratorGroup(group: Pick<OneWorkerWorkGroup, "agentId" | "name" | "lifecycle">): boolean {
  // The built-in orchestrator is the main agent of Work/Finance chats the way One is of One chats. A group that carries no
  // name and no delegation row is that main agent's own tool calls, not a worker: the owner saw "Unnamed worker ·
  // Execution model unconfirmed" on every Finance turn.
  return group.agentId === BUILTIN_ONE_AGENT_ID
    || group.agentId === BUILTIN_ORCHESTRATOR_AGENT_ID
    || (!group.name?.trim() && !group.lifecycle);
}

export interface OneWorkerWorkGroup {
  agentId: string;
  name?: string;
  model?: string;
  cells: OneWorkCell[];
  latest: OneWorkCell;
  lifecycle?: Extract<OneWorkCell, { kind: "agent" }>;
}

/** A completed observation belongs to history until the current worker call settles. */
export function workerModelLabel(group: OneWorkerWorkGroup, active: boolean, locale: "ko" | "en"): string {
  const running = active && group.lifecycle?.status === "running" && !group.lifecycle.terminalObserved;
  const unknown = locale === "ko" ? "실제 미확인" : "execution unconfirmed";
  if (running) return group.lifecycle?.model
    ? `${locale === "ko" ? "요청" : "Requested"}: ${group.lifecycle.model} · ${unknown}`
    : unknown;
  return group.model || (locale === "ko" ? "실행 모델 미확인" : "Execution model unconfirmed");
}

export function groupOneWorkerWork(cells: readonly OneWorkCell[]): OneWorkerWorkGroup[] {
  const groups = new Map<string, OneWorkerWorkGroup>();
  const modelTimes = new Map<string, number>();
  for (const cell of cells) {
    if (!cell.agentId) continue;
    let group = groups.get(cell.agentId);
    if (!group) {
      group = { agentId: cell.agentId, cells: [], latest: cell };
      groups.set(cell.agentId, group);
    }
    group.cells.push(cell);
    if (cell.agent) group.name = cell.agent;
    const observed = Date.parse(cell.updatedAt ?? cell.startedAt);
    if (cell.observedModel && (!modelTimes.has(cell.agentId) || observed >= modelTimes.get(cell.agentId)!)) {
      group.model = cell.observedModel;
      modelTimes.set(cell.agentId, observed);
    }
    if (Date.parse(cell.updatedAt ?? cell.startedAt) >= Date.parse(group.latest.updatedAt ?? group.latest.startedAt)) group.latest = cell;
    if (cell.kind === "agent" && (!group.lifecycle || Date.parse(cell.updatedAt ?? cell.startedAt) >= Date.parse(group.lifecycle.updatedAt ?? group.lifecycle.startedAt))) group.lifecycle = cell;
  }
  return [...groups.values()];
}

/** The first line of a failed call's own error, bounded; empty when the call carried none. */
export function failedCallReason(item: OneActivityItem): string {
  if (item.status !== "failed") return "";
  const raw = [item.tool?.result, item.detail].find((text) => typeof text === "string" && text.trim()) ?? "";
  const line = raw.split(/\r?\n/).map((part) => part.trim()).find(Boolean) ?? "";
  const flat = redactSecrets(line.replace(/^(?:error|failed)\s*[:-]\s*/i, "").replace(/\s+/g, " "));
  return flat.length > 200 ? `${flat.slice(0, 199)}…` : flat;
}

function pushExplore(cells: OneWorkCell[], item: OneActivityItem, entries: OneWorkExploreEntry[]) {
  const status = itemStatus(item);
  const failure = failedCallReason(item);
  const observedEntries = entries.map((entry) => ({
    ...entry,
    status,
    ...(failure ? { failure } : {}),
    ...(item.tool?.name ? { toolName: item.tool.name } : {}),
    ...(item.tool?.origin ? { origin: item.tool.origin } : {}),
    ...(item.tool?.id ? { callId: item.tool.id } : {}),
  }));
  const last = cells.at(-1);
  // Never coalesce steps performed by different teammates into one row — the
  // row's attribution (G-4) must stay truthful.
  if (last && last.kind === "explore" && sameCellActor(last, item)) {
    // Codex coalesces consecutive reads ("Read a, b") and keeps list/search lines in order.
    // Keep one entry per observed call. A compact semantic row may group calls,
    // but it must not erase the ninth read or a repeated call with a distinct
    // provider correlation identity.
    last.entries.push(...observedEntries);
    last.status = mergeStatus(last.status, status);
    last.updatedAt = item.updatedAt ?? item.completedAt ?? item.observedAt;
    return;
  }
  cells.push({
    kind: "explore",
    id: item.id,
    status,
    startedAt: item.observedAt,
    entries: observedEntries,
    ...cellAttribution(item),
  });
}

function pushEdit(cells: OneWorkCell[], item: OneActivityItem, file: OneWorkEditFile, diff?: string, diffSource?: "request" | "result") {
  const status = itemStatus(item);
  // A same-file follow-up may be a different provider call or even a
  // different executable source. Keep each observed edit as its own compact
  // row so its correlation identity and Main-authored provenance survive.
  cells.push({
    kind: "edit",
    id: item.id,
    status,
    startedAt: item.observedAt,
    files: [{ ...file }],
    ...(diff ? { diff, diffSource } : {}),
    ...(item.tool?.name ? { toolName: item.tool.name } : {}),
    ...(item.tool?.origin ? { origin: item.tool.origin } : {}),
    ...(item.tool?.id ? { callId: item.tool.id } : {}),
    ...cellAttribution(item),
  });
}

/** Display names the events themselves carried, keyed by agent id/slug (owner text never shows a slug). */
function ownerNamesFromState(state: OneActivityState): Map<string, string> {
  const names = new Map<string, string>();
  const put = (id: string | undefined, name: string | undefined) => {
    const label = name?.trim();
    if (id && label && !names.has(agentKey(id))) names.set(agentKey(id), label);
  };
  for (const item of state.items) put(item.agentId, item.agentName);
  for (const handoff of state.handoffs) {
    put(handoff.fromAgentId, handoff.fromAgentName);
    put(handoff.toAgentId, handoff.toAgentName);
  }
  return names;
}

export function buildOneWorkPresentation(
  state: OneActivityState,
  locale: "ko" | "en",
  workspacePath: string | null,
): OneWorkPresentation {
  const cells: OneWorkCell[] = [];
  const dividers: OneWorkDivider[] = [];
  const cwd = workspacePath ?? state.cwd ?? null;
  const ownerNames = ownerNamesFromState(state);
  const ownerCtx = (agentName?: string): OwnerActivityContext => ({ locale, names: ownerNames, ...(agentName ? { agentName } : {}) });
  let answerRow: OneActivityItem | undefined;
  let durationMs: number | undefined;
  let terminal: OneWorkPresentation["terminal"];
  let terminalMessage: string | undefined;
  let terminalErrorCode: string | undefined;

  for (const item of state.items) {
    switch (item.kind) {
      case "run": {
        if (item.durationMs != null) durationMs = item.durationMs;
        if (item.status === "failed") {
          terminal = "failed";
          terminalErrorCode = item.errorCode ?? item.failureCode;
          if (item.message?.trim()) terminalMessage = item.message.trim();
        } else if (item.status === "cancelled") terminal = "cancelled";
        else if (item.status === "completed") terminal = "completed";
        break;
      }
      case "terminal": {
        terminal = item.status === "failed" ? "failed" : item.status === "cancelled" ? "cancelled" : "completed";
        terminalErrorCode = item.errorCode ?? item.failureCode;
        if (item.message?.trim()) terminalMessage = item.message.trim();
        break;
      }
      case "result":
        // The answer streams beneath the block; a "Writing answer" row is not
        // something Codex draws and it double-counts the visible text. It is
        // kept aside and used only when nothing else happened (see below).
        if (item.id === "answer:stream") answerRow = item;
        break;
      case "reasoning": {
        const headline = thoughtHeadline(item.text);
        cells.push({
          kind: "thought",
          id: item.id,
          status: itemStatus(item),
          startedAt: item.observedAt,
          ...cellAttribution(item),
          ...(headline ? { headline } : {}),
          ...(item.text?.trim() ? { body: item.text.trim() } : {}),
          ...(item.durationMs != null ? { durationMs: item.durationMs } : {}),
        });
        break;
      }
      case "agent": {
        cells.push({
          kind: "agent",
          id: item.id,
          status: itemStatus(item),
          startedAt: item.observedAt,
          ...cellAttribution(item),
          name: [ownerAgentLabel(item.agentName ?? item.agentId, ownerCtx()), item.model].filter(Boolean).join(" · "),
          ...(ownerAgentLabelOrNull(item.role, ownerCtx()) && item.role?.trim() !== item.agentName?.trim()
            ? { role: ownerAgentLabelOrNull(item.role, ownerCtx())! } : {}),
          ...(item.phase ? { phase: item.phase } : {}),
          terminalObserved: item.agentTerminalObserved === true,
        });
        break;
      }
      case "notice": {
        // Owner text layer: plumbing notices (runtime selection, transport, diagnostics) are not rows; team-step
        // jargon is rewritten. The ledger keeps the original rows (this is display only).
        const rawMessage = (item.noticeI18n?.[locale] ?? item.message ?? "").trim();
        const message = rawMessage ? (ownerActivityText(rawMessage, ownerCtx(item.agentName)) ?? "") : "";
        if (!message && !item.activityCode) break;
        const level = item.noticeLevel ?? "info";
        // A `divider` notice (context compaction) is a boundary of the
        // conversation, not a step of this turn's work — Codex draws it as its
        // own line between messages. The typed display flag decides, never the
        // wording.
        if (message && item.noticeDisplay === "divider") {
          dividers.push({ id: item.id, message, observedAt: item.observedAt });
          break;
        }
        cells.push({
          kind: "notice",
          id: item.id,
          status: level === "error" ? "failed" : "completed",
          startedAt: item.observedAt,
          ...cellAttribution(item),
          level,
          message: item.activityCode === "provider_retry"
            ? isLiveProviderRetry(item) ? providerRetryText(item.retry, locale) : providerRetryDoneText(item.retry, locale)
            : message || activityCodeCopy(item.activityCode, locale),
          ...(item.activityCode ? { activityCode: item.activityCode } : {}),
          ...(item.detail?.trim() ? { details: item.detail.trim() } : {}),
        });
        break;
      }
      case "tool": {
        if (!item.tool) break;
        const classified = classifyTool(item, cwd);
        const agent = item.agentName?.trim();
        switch (classified.cell) {
          case "explore":
            pushExplore(cells, item, classified.entries);
            break;
          case "edit":
            pushEdit(cells, item, classified.file, classified.diff, classified.diffSource);
            break;
          case "run":
            cells.push({
              kind: "run",
              id: item.id,
              status: itemStatus(item),
              startedAt: item.observedAt,
              ...cellAttribution(item),
              toolName: item.tool.name,
              ...(item.tool.origin ? { origin: item.tool.origin } : {}),
              ...(item.tool.id ? { callId: item.tool.id } : {}),
              command: classified.command,
              ...(classified.output ? { output: classified.output } : {}),
              ...(classified.exitCode !== undefined ? { exitCode: classified.exitCode } : {}),
              ...(classified.summary ? { summary: classified.summary } : {}),
              ...(item.tool.failureCode ? { failureCode: item.tool.failureCode } : {}),
              ...(agent ? { agent } : {}),
            });
            break;
          case "web_search":
            cells.push({ kind: "web_search", id: item.id, status: itemStatus(item), startedAt: item.observedAt, ...cellAttribution(item), toolName: item.tool.name, ...(item.tool.origin ? { origin: item.tool.origin } : {}), ...(item.tool.id ? { callId: item.tool.id } : {}), query: classified.query, ...(agent ? { agent } : {}) });
            break;
          case "fetch":
            cells.push({
              kind: "fetch",
              id: item.id,
              status: itemStatus(item),
              startedAt: item.observedAt,
              ...cellAttribution(item),
              toolName: item.tool.name,
              ...(item.tool.origin ? { origin: item.tool.origin } : {}),
              ...(item.tool.id ? { callId: item.tool.id } : {}),
              url: classified.url,
              ...(classified.statusCode !== undefined ? { statusCode: classified.statusCode } : {}),
              ...(agent ? { agent } : {}),
            });
            break;
          case "call":
          default:
            cells.push({
              kind: "call",
              id: item.id,
              status: itemStatus(item),
              startedAt: item.observedAt,
              ...cellAttribution(item),
              label: classified.label,
              toolName: item.tool.name,
              ...(item.tool.origin ? { origin: item.tool.origin } : {}),
              ...(item.tool.id ? { callId: item.tool.id } : {}),
              ...(classified.detail ? { detail: classified.detail } : {}),
              ...(item.tool.args ? { args: item.tool.args } : {}),
              ...(item.tool.result ? { result: item.tool.result } : {}),
              ...(item.tool.failureCode ? { failureCode: item.tool.failureCode } : {}),
              ...(agent ? { agent } : {}),
            });
            break;
        }
        break;
      }
      default:
        break;
    }
  }

  const running = !state.terminalStatus && state.items.some((item) => item.status === "running" || item.status === "cancelling");
  // A turn with no thought and no tool still did one thing: it wrote the
  // answer. The block then reads "3s 동안 작업 › 답변 작성함 · 12자" instead of
  // opening onto nothing — every turn keeps its collapsible process.
  if (!cells.some((cell) => cell.kind !== "notice") && answerRow && (answerRow.status !== "running" || running)) {
    cells.push({
      kind: "answer",
      id: answerRow.id,
      status: itemStatus(answerRow),
      startedAt: answerRow.observedAt,
      ...(answerRow.answerChars != null ? { chars: answerRow.answerChars } : {}),
    });
  }
  // A worker named by its machine id (uuid / installed:slug) reads as the roster name the events carried, else stays unnamed.
  for (const cell of cells) {
    if (!cell.agent) continue;
    const label = ownerAgentLabelOrNull(cell.agent, ownerCtx());
    if (label) cell.agent = label;
    else delete cell.agent;
  }
  // 연속된 헤드라인 없는 생각은 한 칸으로 합쳐 시간을 누적한다(공용 규칙 shared/turn-activity-rows.ts).
  // Codex 처럼 헤드라인이 있는 생각은 각자 남는다.
  const merged = mergeConsecutiveThoughts(
    cells,
    (cell) => cell.kind === "thought" && !cell.headline && !cell.body && cell.status !== "running",
    (into, from) => (into.kind === "thought" && from.kind === "thought"
      ? { ...into, durationMs: (into.durationMs ?? 0) + (from.durationMs ?? 0), ...(from.updatedAt ? { updatedAt: from.updatedAt } : {}) }
      : into),
  );
  cells.length = 0;
  cells.push(...merged);
  return {
    cells,
    dividers,
    running,
    headline: liveHeadline(cells, state, locale),
    ...(durationMs !== undefined ? { durationMs } : {}),
    ...(state.model ? { model: state.model } : {}),
    ...(terminal ? { terminal } : {}),
    ...(terminalMessage ? { terminalMessage } : {}),
    ...(terminalErrorCode ? { terminalErrorCode } : {}),
  };
}

function activityCodeCopy(code: OneActivityItem["activityCode"], locale: "ko" | "en"): string {
  if (code === "runtime_wait") return locale === "ko" ? "실행 결과를 기다리는 중" : "Waiting for runtime output";
  if (code === "queue_wait") return locale === "ko" ? "차례를 기다리는 중" : "Waiting in queue";
  if (code === "recovery_retry") return locale === "ko" ? "중단된 단계를 다시 시도하는 중" : "Retrying a blocked step";
  if (code === "goal_pass_retry") return locale === "ko" ? "실패한 턴을 잠시 뒤 다시 시도하는 중" : "Retrying the failed pass shortly";
  if (code === "session_resume") return locale === "ko" ? "이전 실행을 이어가는 중" : "Resuming the previous run";
  return "";
}

/** Verb for a cell, in the tense its status calls for. */
export function cellVerb(cell: OneWorkCell, locale: "ko" | "en"): string {
  const running = cell.status === "running";
  const ko = locale === "ko";
  switch (cell.kind) {
    case "thought":
      return running ? (ko ? "생각하는 중" : "Thinking") : (ko ? "생각함" : "Thought");
    case "explore":
      return running ? (ko ? "탐색하는 중" : "Exploring") : (ko ? "탐색함" : "Explored");
    case "run":
      return running ? (ko ? "실행하는 중" : "Running") : (ko ? "실행함" : "Ran");
    case "edit": {
      if (cell.status === "failed" || cell.status === "cancelled") return ko ? "파일 수정" : "File edit";
      const allWrites = cell.files.every((file) => file.op === "write");
      if (allWrites) return running ? (ko ? "작성하는 중" : "Writing") : (ko ? "작성함" : "Wrote");
      return running ? (ko ? "편집하는 중" : "Editing") : (ko ? "편집함" : "Edited");
    }
    case "web_search":
      return running ? (ko ? "웹 검색하는 중" : "Searching the web") : (ko ? "웹 검색함" : "Searched the web");
    case "fetch":
      return running ? (ko ? "페이지 읽는 중" : "Fetching") : (ko ? "페이지 읽음" : "Fetched");
    case "call":
      return running ? (ko ? "호출하는 중" : "Calling") : (ko ? "호출함" : "Called");
    case "agent":
      // A whole-run final closes pending display rows too. Only the worker's
      // own typed terminal receipt can say that this agent finished.
      if (!running && !cell.terminalObserved) {
        if (cell.phase === "plan") return ko ? "계획 기록" : "Planning activity";
        if (cell.phase === "synthesize") return ko ? "종합 기록" : "Synthesis activity";
        return ko ? "작업자 실행 기록" : "Worker activity";
      }
      if (cell.status === "failed") return ko ? "단계 실패" : "Step failed";
      if (cell.status === "cancelled") return ko ? "단계 취소" : "Step cancelled";
      if (cell.phase === "plan") return running ? (ko ? "계획 중" : "Planning") : (ko ? "계획 완료" : "Planned");
      if (cell.phase === "synthesize") return running ? (ko ? "결과 종합 중" : "Synthesizing") : (ko ? "결과 종합 완료" : "Synthesized");
      return running ? (ko ? "작업자 실행 중" : "Worker running") : (ko ? "이번 실행 종료" : "Run ended");
    case "answer":
      return running ? (ko ? "답변 작성 중" : "Writing") : (ko ? "답변 작성함" : "Wrote the answer");
    case "notice":
      return "";
    default:
      return "";
  }
}

/** Short object of a cell for the running headline ("Running npm test"). */
export function cellObject(cell: OneWorkCell): string {
  switch (cell.kind) {
    case "explore":
      return cell.entries.at(-1)?.label ?? "";
    case "run": {
      const firstLine = cell.command.split(/\r?\n/).find((line) => line.trim())?.trim() ?? "";
      return firstLine.length > 60 ? `${firstLine.slice(0, 59)}…` : firstLine;
    }
    case "edit":
      return cell.files.map((file) => basename(file.path)).join(", ");
    case "web_search":
      return cell.query;
    case "fetch":
      return cell.url;
    case "call":
      return cell.label === CONNECTED_TOOL_LABEL ? "" : cell.label;
    case "agent":
      return cell.name;
    default:
      return "";
  }
}

/**
 * One readable line for a work cell, the same words its row uses: the runtime's own description of a command, the
 * typed tool action and target, or the verb and object.
 */
export function cellHeadline(cell: OneWorkCell, locale: "ko" | "en"): string {
  if (cell.kind === "thought") return cell.headline ?? cellVerb(cell, locale);
  if (cell.kind === "notice") return cell.message;
  if (cell.kind === "run" && cell.summary) return cell.summary;
  if (cell.kind === "call") {
    const fallbackLabel = cell.label === CONNECTED_TOOL_LABEL ? (locale === "ko" ? "연결된 도구 사용" : "Use connected tool") : cell.label;
    const action = toolObservationAction(cell.toolName ?? cell.label, fallbackLabel, cell.args, locale);
    return action.target ? `${action.label} · ${action.target}` : action.label;
  }
  const object = cellObject(cell);
  const verb = cellVerb(cell, locale);
  return object ? `${verb} · ${object}` : verb;
}

function liveHeadline(cells: OneWorkCell[], state: OneActivityState, locale: "ko" | "en"): string {
  const ko = locale === "ko";
  // 1. The runtime said which step of its own plan it is on.
  const step = state.terminalStatus ? undefined : activePlanStep(state.plan?.entries);
  if (step) return step.activeText ?? step.text;
  // 2. The model service refuses and the runtime asks again: said above "Thinking" (nothing thinks), below a step that does run.
  const retrying = state.terminalStatus ? undefined : state.items.filter(isLiveProviderRetry).at(-1);
  if (retrying && !cells.some((cell) => cell.status === "running" && cell.kind !== "notice" && cell.kind !== "thought" && cell.kind !== "answer")) {
    return providerRetryText(retrying.retry, locale);
  }
  // 3. What is running now.
  for (let index = cells.length - 1; index >= 0; index -= 1) {
    const cell = cells[index];
    if (cell.status !== "running" || cell.kind === "notice") continue;
    if (cell.kind === "thought") return cell.headline ?? (ko ? "생각하는 중" : "Thinking");
    return cellHeadline(cell, locale);
  }
  if (state.items.some((item) => item.id === "answer:stream" && item.status === "running")) {
    return ko ? "답변 작성 중" : "Writing";
  }
  // 아직 아무것도 안 일어난 실행이 큐에서 차례를 기다리는 중이라면 그렇게 말한다.
  // "작업 중"은 이 경우 사실이 아니고, 사실이 아닌 진행 표시가 재전송을 부른다.
  if (state.items.some((item) => item.kind === "run" && item.status === "running" && item.activityCode === "queue_wait")) {
    return ko ? "차례를 기다리는 중" : "Waiting in queue";
  }
  // 4. Between steps: the most recent tool step or model-written thought headline, whichever came last.
  for (let index = cells.length - 1; index >= 0; index -= 1) {
    const cell = cells[index];
    if (cell.kind === "notice" || cell.kind === "answer" || (cell.kind === "thought" && !cell.headline)) continue;
    return cellHeadline(cell, locale);
  }
  return ko ? "작업 중" : "Working";
}

/**
 * A command the approval gate stopped (declined, expired or still unanswered) never ran. The typed failure code decides, never the
 * output text: the work line counted it as "ran 1 command" with a warning mark, which said nothing about whether `rm` had happened.
 */
export function runWasRefused(cell: OneWorkCell): boolean {
  return cell.kind === "run"
    && (cell.failureCode === "approval_declined" || cell.failureCode === "approval_expired" || cell.failureCode === "approval_required");
}

/**
 * a step that failed and was then done by a LATER step of the same turn is history, not the turn's state. Typed facts only: the same kind of cell with the
 * same target (a command's text, an edit's file set, a call's label + arguments), the earlier one failed, a later one completed (a command's exit code 0 or none).
 * Returns the ids of the failed cells that were recovered; the others still count.
 */
export function recoveredFailedCellIds(cells: readonly OneWorkCell[]): Set<string> {
  const identity = (cell: OneWorkCell): string | null => {
    if (cell.kind === "run") return `run:${cell.command.trim()}`;
    if (cell.kind === "edit") return cell.files.length ? `edit:${cell.files.map((file) => file.path).sort().join("|")}` : null;
    if (cell.kind === "call") return `call:${cell.label}:${cell.args ?? ""}`;
    return null;
  };
  const failed = (cell: OneWorkCell): boolean => cell.status === "failed" || (cell.kind === "run" && cell.exitCode != null && cell.exitCode !== 0);
  const succeeded = (cell: OneWorkCell): boolean => cell.status === "completed" && !failed(cell);
  const out = new Set<string>();
  cells.forEach((cell, index) => {
    const key = identity(cell);
    if (key === null || !failed(cell)) return;
    for (let later = index + 1; later < cells.length; later += 1) {
      if (identity(cells[later]!) === key && succeeded(cells[later]!)) { out.add(cell.id); break; }
    }
  });
  return out;
}

/** The command part of a turn's one-line summary, or null when the turn ran none. */
export function commandWorkLabel(cells: readonly OneWorkCell[], locale: "ko" | "en"): string | null {
  const runs = cells.filter((cell) => cell.kind === "run");
  if (runs.length === 0) return null;
  const refused = runs.filter(runWasRefused).length;
  const ran = runs.length - refused;
  const ko = locale === "ko";
  if (ran === 0) return ko ? `명령 ${refused}개 · 승인되지 않아 실행 안 함` : `${refused} command${refused === 1 ? "" : "s"} not run: not approved`;
  // Claude's own settled line reads "실행됨 명령 5개" (past participle first, then what and how many).
  const head = ko ? `실행됨 명령 ${ran}개` : `Ran ${ran} command${ran === 1 ? "" : "s"}`;
  return refused > 0 ? `${head}${ko ? ` · ${refused}개는 승인되지 않아 실행 안 함` : ` · ${refused} not run: not approved`}` : head;
}

/**
 * The folded line of one work group: what the group did, in counts of typed cells ("실행됨 명령 5개, 파일 2개 수정").
 * Null when the group only thought (the caller says how long it worked instead).
 */
export function workSummaryLabel(cells: readonly OneWorkCell[], locale: "ko" | "en"): string | null {
  const ko = locale === "ko";
  const parts: string[] = [];
  const commands = commandWorkLabel(cells, locale);
  if (commands) parts.push(commands);
  let files: Set<string> | undefined;
  let unnamed = 0, failed = 0, cancelled = 0, running = 0;
  for (const cell of cells) {
    if (cell.kind !== "edit") continue;
    if (cell.status === "failed") failed++;
    else if (cell.status === "cancelled") cancelled++;
    else if (cell.status === "running") running++;
    else for (const file of cell.files) {
      if (file.path) (files ??= new Set<string>()).add(file.path);
      else unnamed++;
    }
  }
  const edited = (files?.size ?? 0) + unnamed;
  if (edited) parts.push(ko ? `파일 ${edited}개 수정` : `Edited ${edited} file${edited === 1 ? "" : "s"}`);
  if (failed) parts.push(ko ? `파일 수정 실패 ${failed}건` : `${failed} failed edit${failed === 1 ? "" : "s"}`);
  if (cancelled) parts.push(ko ? `취소 ${cancelled}건` : `${cancelled} cancelled edit${cancelled === 1 ? "" : "s"}`);
  if (running) parts.push(ko ? `수정 중 ${running}건` : `${running} edit${running === 1 ? "" : "s"} in progress`);
  const explored = cells.reduce((count, cell) => count + (cell.kind === "explore" ? Math.max(1, cell.entries.length) : 0), 0);
  if (explored > 0) parts.push(ko ? `탐색됨 항목 ${explored}개` : `Explored ${explored} item${explored === 1 ? "" : "s"}`);
  const web = cells.filter((cell) => cell.kind === "web_search" || cell.kind === "fetch").length;
  if (web > 0) parts.push(ko ? `웹 조회 ${web}건` : `${web} web lookup${web === 1 ? "" : "s"}`);
  const calls = cells.filter((cell) => cell.kind === "call").length;
  if (calls > 0) parts.push(ko ? `사용됨 도구 ${calls}개` : `Used ${calls} tool${calls === 1 ? "" : "s"}`);
  return parts.length > 0 ? parts.join(", ") : null;
}
