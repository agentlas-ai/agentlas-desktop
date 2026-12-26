import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import os from "node:os";
import { onHostShutdown } from "../host-lifecycle";
import { narrowFolderToCurrentAccount } from "../runtime/mirror-link";
import { userDataPath } from "../runtime-paths";
import { observationCaptureDir } from "../media/capture-artifacts";
import { outsideInvocationJudgmentContext } from "../runtime/judgment-context";
import { recordTurnAsk, turnNotesKey, TURN_ASK_LIMIT } from "./notes";
import { parseAskFenceBody, type AgentlasAskQuestion } from "../../shared/ask-fence-flatten";
import { completionText, fitWaitNextAction, GOAL_PLAN_LINE_LIMIT, onlyCompletionIsLeft, openTacticsAtCompletion, readGoalWaitArgs, recordGoalCompleteSignal, recordGoalPlanLine, recordGoalWaitSignal, resolveKpiSampleId, tacticReportedByCompletion, validateGoalWaitIntent } from "./goal-signals";
import { explainMalformedGoalMarker, extractGoalPlanMarkers } from "../../shared/goal-shape";
import { extractAgentStrategyMarkers } from "../../shared/agent-strategy";
import { stripGoalCompleteMarker } from "../hephaestus/loop-engineering";
import { goalCompleteMarkerText } from "./goal-signals";
import { GOAL_PLAN_TOOL_MARKERS, TURN_TOOLS_BASE } from "./mcp-server";
import { closestNames, didYouMean, invalidValueMessage, unknownArgumentMessage } from "../../shared/did-you-mean";
import { withPlainSentence } from "../harness/plain-outcome";

// Main-side handler for the inline agentlas-turn MCP child. Loopback only, one random server token, one capability per
// run config. The capability pins the chat and run; the child can name neither, so a note can only land in the turn
// that holds the capability.

const MAX_REQUEST_BYTES = 768 * 1024;

// The server outlives the turn that first starts it, and Node gives every later request the async context that was
// live at listen() (one-team control server, same defect). Production 2026-10-18 (1.3.67, Yotube room): goal_wait's
// lifecycle judgment ran with the first turn's runtime pin and its aborted signal, stopped before any model call, so
// a daily /goal Goal stayed "finite" and its next-day wait was refused goal_wait_ongoing_authority_required.
// So listen from the module-load context, and handle each request outside any invocation's judgment context.
const hostRootContext = AsyncLocalStorage.snapshot();


/** The host refusals this server throws carry their code as data, so the wire can say them in words without reading message text. */
const TURN_TOOLS_REFUSAL_CODES = new Set(["turn-tools-capability-invalid", "turn-tools-operation-invalid", "turn-tools-control-unavailable"] as const);
type TurnToolsRefusalCode = typeof TURN_TOOLS_REFUSAL_CODES extends Set<infer C> ? C : never;
function turnToolsRefusal(code: TurnToolsRefusalCode): Error & { code: TurnToolsRefusalCode; turnToolsRefusal: true } {
  return Object.assign(new Error(code), { code, turnToolsRefusal: true as const });
}
function turnToolsRefusalCode(error: unknown): TurnToolsRefusalCode | null {
  const typed = error as { code?: unknown; turnToolsRefusal?: unknown } | null;
  return typed?.turnToolsRefusal === true && TURN_TOOLS_REFUSAL_CODES.has(typed.code as TurnToolsRefusalCode) ? typed.code as TurnToolsRefusalCode : null;
}

export interface TurnToolsCapabilityBinding {
  /** Main-only; omitted from the capability file. */
  hostVideoCustody?: import("../invocation/host-video-custody").HostVideoCustody;
  /** Main-only admission check. Never written to the child capability file. */
  admissionCurrent?: () => boolean;
  /** Host-only resolver for this exact source run; never serialized to the MCP child.
   * Does not grant Goal completion, plan mutation, or a Chat Goal revision. */
  goalWaitResolver?: TurnScopedGoalWaitResolver;
  /** Host-only account captured at mint time; never serialized into the child capability file. */
  hostAccountBinding?: { workspaceId: string; userId: string; sessionId: string; expiresAt: number | null } | null;
  capabilityId: string;
  /**
   * Connected-app bridge only: a second secret that lives in THIS capability's file alone and dies with it. The loop's one process-wide `serverToken` sits in every
   * capability file of every run, so a process that read the file of any other run (or of the run's other tool servers) held the token and could name this capability by its
   * id (the id is in the file's name, which a directory listing shows). A change to an app needs this one too. Same user, same disk: a process that can read THIS file still
   * has it - that is not closed here (the file is 0600; on Windows the folder's ACL is the only fence).
   */
  capabilityToken?: string;
  chatId: string;
  runId: string;
  /** The run's runtime kind: a runtime that keeps the judge writes no installed names. Not written to the file. */
  runtimeKind?: string | null;
  /** Graph dry-run or plan mode: nothing is recorded. */
  dryRun?: boolean;
  /** Tools this run may call (the child lists only these; the host re-checks). Default: memory_ticket. */
  tools?: readonly string[];
  /** The run's tool permission, handed to harness ports that save (graph.draft.commit). */
  permission?: "read" | "write" | "full";
  /** Main-only: nobody is there to answer an approval card (an automation, a headless run); the app-operation card is then refused with its cause. */
  unattended?: boolean;
  /** One Team is attached and the run is neither a Toolchain consumer nor a room member (one_graph_* scope). */
  graphAuthoring?: boolean;
  /** Main-only: the sealed MCP config this capability was minted in. Harness ports dispatch the run's host-channel
   * built-ins through it (harness/tool-dispatch.ts runScopedBinding). Never written to the capability file. */
  mcpConfigPath?: string;
  /** Main-only: the run's MCP client reads image content in a tool result (harnessResultWithImages). Measured 2026-10-18:
   * codex 0.163 reads one; grok 1.0.62 stops answering after one (a text result in the same probe finishes). */
  imageResults?: boolean;
}

export type TurnGoalTimerAuthority =
  | { ok: true }
  | { ok: false; reason: string };
/** Resolves the Goal bound to a chat and whether a timer wait is allowed for it (null: no Goal is bound). */
export type TurnGoalResolver = (chatId: string, nowMs: number) => Promise<{ goalId: string; timer: TurnGoalTimerAuthority } | null>;
export type TurnScopedGoalWaitResolver = (source: Readonly<{ chatId: string; runId: string }>, nowMs: number)
  => Promise<{ goalId: string; timer: TurnGoalTimerAuthority } | null>;

const defaultGoalResolver: TurnGoalResolver = async (chatId, nowMs) => {
  const { getChatGoalId } = await import("../store/chats");
  const goalId = getChatGoalId(chatId);
  if (!goalId) return null;
  const { timerWaitAuthority } = await import("../long-run/goal-deadline");
  let authority = timerWaitAuthority(goalId, nowMs);
  if (!authority.ok && authority.reason === "goal_wait_ongoing_authority_required") {
    // A /goal-adopted Goal's "finite" may be an unjudged default: judge the owner's request once before refusing.
    const { settleExplicitGoalLifecycle } = await import("../long-run/explicit-goal-lifecycle");
    if (await settleExplicitGoalLifecycle(goalId).catch(() => null) === "ongoing") authority = timerWaitAuthority(goalId, nowMs);
  }
  return { goalId, timer: authority.ok ? { ok: true } : { ok: false, reason: authority.reason } };
};
let goalResolver: TurnGoalResolver = defaultGoalResolver;

/** The kinds harness_search takes (the tool schema's enum; capability-ports HarnessItemKind). */
const HARNESS_ITEM_KINDS = ["plugin", "skill", "connector", "tool", "operation", "feature"] as const;

/** What the model can do about each refusal; the code before the colon is the same reason the parser/registration uses. */
const GOAL_WAIT_HINTS: Record<string, string> = {
  goal_wait_request_invalid: "Check next_action (1-2000 chars) and that deadline / not_before are ISO timestamps.",
  goal_wait_subject_unsupported: "invocation needs invocation_run_id+chat_id with condition terminal; artifact needs artifact_id and automation needs automation_id with condition changed; timer needs not_before with condition due.",
  goal_wait_ongoing_authority_required: "This is a finite Goal without a deadline, so a timer wait is refused. Do not wait: finish the turn and state what should be re-measured and when.",
  goal_wait_goal_deadline_passed: "The Goal deadline has passed. Do not wait: verify the result against the target now.",
  goal_wait_deadline_elapsed: "deadline is already in the past; omit it or give a future one.",
  goal_wait_no_goal: "No Goal is bound to this chat, so there is nothing to wait for.",
};

let server: http.Server | null = null;
let boundPort = 0;
let serverToken = "";
let serverStarting: Promise<number> | null = null;
let shutdownRegistered = false;
const capabilities = new Map<string, TurnToolsCapabilityBinding>();
const capabilityAborters = new Map<string, AbortController>();
/** capabilityId → its file, so a withheld tool also leaves the list the child reads. */
const capabilityFiles = new Map<string, string>();
/** runId → open team dispatches holding ask_form back, and the capabilities' tool lists to restore. */
const askWithheld = new Map<string, { holders: number; restore: Map<string, readonly string[]> }>();

function safeKey(value: string): string {
  return value.replace(/[^A-Za-z0-9_.-]/g, "-").slice(0, 96) || randomUUID();
}
function controlDir(): string { return userDataPath("turn-tools"); }

const narrowedControlDirs = new Set<string>();
/**
 * Windows ignores `mode: 0o600/0o700` and the chmod below, so what keeps the other accounts of the PC away from the capability files (they hold the
 * server token) is the folder's ACL. Inside the account's profile (the default, %APPDATA%) the inherited ACL is already the account, SYSTEM and
 * Administrators. Outside it (userData moved to another drive) it is that drive's ACL, which on a data drive usually lets every signed-in account
 * read: the folder is narrowed to the current account first, once per folder and process, and files made in it inherit that. A refusal (no icacls,
 * FAT/exFAT) leaves the folder as it was and is reported once by its closed word; the turn keeps its tools. Win-repair-1 (D3): VM `icacls` before/after.
 */
function narrowControlDirOnWindows(directory: string): void {
  if (process.platform !== "win32" || narrowedControlDirs.has(directory)) return;
  narrowedControlDirs.add(directory);
  try {
    const relative = path.win32.relative(fs.realpathSync(os.homedir()), fs.realpathSync(directory));
    if (relative !== "" && !relative.startsWith("..") && !path.win32.isAbsolute(relative)) return;
  } catch { /* unreadable: narrow it below */ }
  const refused = narrowFolderToCurrentAccount(directory);
  if (refused) console.warn(`[turn-tools] capability folder ACL not narrowed: ${refused}`);
}
function capabilityPath(configKey: string, capabilityId: string): string {
  return path.join(controlDir(), `capability-${safeKey(configKey)}-${safeKey(capabilityId)}.json`);
}
function writeJson(res: http.ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value);
  res.writeHead(status, { "content-type": "application/json", "content-length": String(Buffer.byteLength(body)) });
  res.end(body);
}
function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_REQUEST_BYTES) { resolve(null); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        resolve(value && typeof value === "object" ? value : null);
      } catch { resolve(null); }
    });
    req.on("error", () => resolve(null));
  });
}

/**
 * The typed code of a harness call that did not succeed, or null. The control server answered every harness result as
 * {ok:true}, so the agentlas-turn child returned refused/unavailable results — and a tool.call whose connector tool
 * failed — as an MCP success: production 2026-10-16 00:00Z (graph cdf732ca) recorded harness_call → one_team_list
 * "One team tools are not connected in this run." as toolIsError 0 with the graph receipt succeeded:true, and the
 * model and the receipts took failed calls for done ones. Failed here: status refused/unavailable (reason is the
 * code), or a tool.call that settled tool-error/failed/cancelled. In flight or unknown effect (dispatching, running,
 * dispatch-unsettled) is not failed: the effect may have happened, so it stays an effect, never "nothing happened".
 */
/** The first non-empty string under these keys, in order. */
export function harnessId(a: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) if (typeof a[key] === "string" && (a[key] as string).trim()) return (a[key] as string).trim();
  return "";
}

/** One arguments container (args / input / arguments) read the way harness_call reads it: an object, or a JSON object string. */
function readHarnessArgs(value: unknown): Record<string, unknown> | null {
  let read = value;
  if (typeof read === "string") { try { read = JSON.parse(read); } catch { return null; } }
  return read && typeof read === "object" && !Array.isArray(read) ? read as Record<string, unknown> : null;
}

/** harness_call arguments under args (or input/arguments), as an object or a JSON object string. */
export function harnessArgs(a: Record<string, unknown>): Record<string, unknown> {
  for (const key of ["args", "input", "arguments"]) {
    const read = readHarnessArgs(a[key]);
    if (read) return read;
  }
  return {};
}

/** harness_search result-size hints; the first one present is read as the number of items to return (1-60). */
const HARNESS_SEARCH_LIMIT_KEYS = ["limit", "maxResults", "max_results", "top_k", "topK", "count"] as const;
/** harness_describe detail switches: the answer always carries the whole schema; `live` is read for a tool id (tool.describe live). */
const HARNESS_DESCRIBE_DETAIL_KEYS = ["includeSchema", "include_schema", "schema", "verbose", "full", "detail", "details", "live"] as const;

/** The result-size hint of a harness_search call as an integer 1-60, or null when it carries none that reads as a number. */
export function harnessSearchLimit(a: Record<string, unknown>): number | null {
  for (const key of HARNESS_SEARCH_LIMIT_KEYS) {
    const value = a[key];
    const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
    if (Number.isFinite(n) && n >= 1) return Math.min(60, Math.floor(n));
  }
  return null;
}

/**
 * The top-level keys each harness tool reads. `declared` are the ones its schema lists (turn-tools/mcp-server.ts); `ids` are
 * the keys that carry the operation or item id, in the order harnessId reads them, and `containers` the keys that carry the
 * operation's arguments, in the order harnessArgs reads them: the declared ones first, then the other names a model has used
 * for the same value. The MCP child does not validate the schema (additionalProperties: false is only a declaration), so any
 * other key used to be dropped without a word: harness_call {operation:"app.operations", query:"agentMail"} answered ok with
 * all 711 operations instead of the 183 that match, and the model took the list for a filtered one. An operation without a
 * required argument never complains about a missing one, so that wrong answer was silent. One rule here serves every runtime:
 * they all reach this handler through the same child.
 */
const HARNESS_TOOL_KEYS: ReadonlyMap<string, { operationId: string; declared: readonly string[]; ids: readonly string[]; containers: readonly string[]; accepted: readonly string[] }> = new Map([
  // `accepted`: keys a model adds that cannot change which items or which operation the call means, and that the handler either
  // honours (a result-size hint: limit) or already satisfies (describe always returns the full schema). They were refused
  // arguments_misplaced although nothing they said was lost by reading the call without them (harness_search {limit:8},
  // harness_describe {includeSchema:true}, 6 failures in 7 days). A key that could narrow or redirect a call stays refused.
  ["harness_search", { operationId: "search", declared: ["query", "kind"], ids: [], containers: [], accepted: HARNESS_SEARCH_LIMIT_KEYS }],
  ["harness_describe", { operationId: "describe", declared: ["id"], ids: ["id", "operationId", "operation", "name"], containers: [], accepted: HARNESS_DESCRIBE_DETAIL_KEYS }],
  ["harness_call", { operationId: "", declared: ["operation", "args"], ids: ["operation", "operationId", "id", "name"], containers: ["args", "input", "arguments"], accepted: [] }],
]);
/** Most unknown names a refusal spells out, and the longest one; a request can carry thousands of keys of any length. */
const HARNESS_UNKNOWN_SHOWN = 5;
const HARNESS_UNKNOWN_NAME_MAX = 40;

/** Why an arguments container cannot be read, or null when it holds nothing (null, "", [], "[]") or an object. */
function unreadableHarnessArgs(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  let parsed: unknown = value;
  if (typeof value === "string") {
    if (!value.trim()) return null;
    try { parsed = JSON.parse(value); } catch { return "text that is not a JSON object"; }
    if (parsed === null) return null;
    if (typeof parsed !== "object") return "text that is not a JSON object";
  }
  if (Array.isArray(parsed)) return parsed.length ? "an array" : null;
  return typeof parsed === "object" ? null : `a ${typeof parsed}`;
}

/**
 * The refusal for a harness tool call whose keys would not all reach the operation, or null when every key and every
 * arguments container is read. Hint only: a refused call never runs, and a near name is never run in place of the sent one.
 * `arguments_misplaced`: a top-level key the tool does not read, or a second name for the id or the arguments that says
 * something else than the one that is used (harnessId and harnessArgs read the first and drop the rest). The closest declared
 * key is named, and a key that is no typo of one is told to go inside args. `arguments_invalid`: an arguments container with
 * content harnessArgs cannot read (an array, a number, text that is not a JSON object), which it would have dropped as {}.
 * A null, an empty string or an empty array carries nothing and is let through, and so is a second name that repeats the first.
 */
export function harnessArgumentsRefusal(tool: string, a: Record<string, unknown>): Record<string, unknown> | null {
  const keys = HARNESS_TOOL_KEYS.get(tool);
  if (!keys) return null;
  const refuse = (reason: string, next: string): Record<string, unknown> => withPlainSentence({
    schemaVersion: "agentlas.harness-result.v1",
    operationId: tool === "harness_call" ? harnessId(a, keys.ids) : keys.operationId,
    status: "refused", reason, next, receiptId: `hr_${randomUUID()}`,
  });
  const known = new Set([...keys.declared, ...keys.ids, ...keys.containers, ...keys.accepted]);
  const unknown = Object.keys(a).filter((key) => !known.has(key));
  const usedId = harnessId(a, keys.ids);
  for (const key of keys.ids) if (typeof a[key] === "string" && (a[key] as string).trim() && (a[key] as string).trim() !== usedId) unknown.push(key);
  let usedArgs: string | null = null;
  for (const key of keys.containers) {
    const read = readHarnessArgs(a[key]);
    if (!read) continue;
    const text = JSON.stringify(read);
    if (usedArgs === null) usedArgs = text;
    else if (Object.keys(read).length > 0 && text !== usedArgs) unknown.push(key);
  }
  if (unknown.length) {
    const shown = unknown.slice(0, HARNESS_UNKNOWN_SHOWN).map((key) => key.length > HARNESS_UNKNOWN_NAME_MAX ? `${key.slice(0, HARNESS_UNKNOWN_NAME_MAX)}…` : key);
    const inside = tool === "harness_call" ? shown.filter((key) => closestNames(key, keys.declared).length === 0) : [];
    return refuse("arguments_misplaced", `${unknownArgumentMessage(tool, shown, keys.declared)}${unknown.length > shown.length ? ` ${unknown.length - shown.length} more not shown.` : ""}${inside.length ? ` Put ${inside.join(", ")} inside args.` : ""}`);
  }
  for (const key of keys.containers) {
    const problem = unreadableHarnessArgs(a[key]);
    if (problem) return refuse("arguments_invalid", `${key} must be an object (got ${problem}). Put the operation's arguments inside args as an object.`);
  }
  return null;
}

export function harnessCallFailureCode(operation: unknown, result: unknown): string | null {
  if (operation !== "harness_call" && operation !== "harness_describe" && operation !== "harness_search") return null;
  if (!result || typeof result !== "object") return null;
  const r = result as { status?: unknown; reason?: unknown; operationId?: unknown; data?: unknown };
  if (r.status === "refused" || r.status === "unavailable") return typeof r.reason === "string" && r.reason ? r.reason : r.status;
  if (r.status !== "ok" || r.operationId !== "tool.call" || !r.data || typeof r.data !== "object") return null;
  const call = r.data as { state?: unknown; error?: { code?: unknown } | null };
  if (call.state !== "tool-error" && call.state !== "failed" && call.state !== "cancelled") return null;
  return typeof call.error?.code === "string" && call.error.code ? call.error.code : call.state;
}

const RESULT_IMAGE_LIMIT = 4;
/** The id the tool.call port gives a call (harness/tool-dispatch.ts); its part files carry it in their name. */
const TOOL_CALL_ID = /^tc_[0-9a-f-]{36}$/;
const RESULT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
/** Raw bytes of all images in one reply (base64 adds a third). document.render hands back up to four 1280 px PNGs. */
const RESULT_IMAGES_TOTAL_MAX_BYTES = 12 * 1024 * 1024;
/**
 * The most one reply to the agentlas-turn child may weigh on the wire. It stays under the child's own cap (mcp-server.ts
 * MAX_RESPONSE_BYTES, 32 MiB), which used to be the 768 KiB request cap: a reply with two slide images already crossed it and the call
 * failed as "Turn tool response is too large." instead of reaching the model. A reply over this bound is cut here, in order:
 * the image blocks first (the JSON names every capture's path, so nothing is lost), then the text itself.
 */
export const TURN_RESPONSE_MAX_BYTES = 24 * 1024 * 1024;
const TURN_TEXT_PREVIEW_CHARS = 400_000;

/**
 * A harness_call whose app.call answer held images (app-control/service.ts saveResultImages saved each as a host capture
 * and listed it under `images`) reaches the model as the same JSON plus each capture as an MCP image, so every runtime sees
 * it the way it sees a tool's screenshot. Dev 2026-10-18 run30 O8: the firm QA's capturePreview image arrived as cut
 * base64 text and the QA closed inconclusive. Only regular files directly in the host's observation-capture folder are read (at
 * most four, each under 5 MB); the runtimes keep these as observations, not run outputs (codex.ts, local-tool-loop.ts).
 * Only a run whose MCP client reads images gets them (TurnToolsCapabilityBinding.imageResults); the others keep the paths.
 *
 * A tool.call answer is the same case: the port keeps the picture a tool returned as a part file and lists it under `artifacts`, so
 * a browser screenshot reached the model as a number. One measured run spent five more calls paging its base64 through result.read
 * (2026-12-26). The parts of that call are read from the port's own folder, under the same limits.
 */
export function harnessResultWithImages(operation: unknown, result: unknown): unknown {
  if (operation !== "harness_call" || !result || typeof result !== "object") return result;
  const r = result as { status?: unknown; data?: unknown };
  const data = (r.status === "ok" && r.data && typeof r.data === "object" ? r.data : {}) as { images?: unknown; artifacts?: unknown; callId?: unknown };
  const fromCall = !Array.isArray(data.images) && typeof data.callId === "string" && TOOL_CALL_ID.test(data.callId) && Array.isArray(data.artifacts);
  let listed: unknown[];
  let root: string;
  try {
    const folder = fromCall ? userDataPath(path.join("harness", "tool-results")) : observationCaptureDir();
    listed = fromCall
      ? (data.artifacts as Array<{ index?: unknown; mimeType?: unknown } | null>).filter((part) => Number.isInteger(part?.index))
        .map((part) => ({ file: path.join(folder, `${data.callId as string}.part-${part!.index as number}.bin`), mediaType: part!.mimeType }))
      : Array.isArray(data.images) ? data.images : [];
    if (listed.length === 0) return result;
    root = fs.realpathSync.native(folder);
  } catch { return result; }
  const blocks: Array<{ type: "image"; data: string; mimeType: string }> = [];
  let imageBytes = 0;
  for (const image of listed.slice(0, RESULT_IMAGE_LIMIT)) {
    const { file, mediaType } = (image && typeof image === "object" ? image : {}) as { file?: unknown; mediaType?: unknown };
    if (typeof file !== "string" || (mediaType !== "image/png" && mediaType !== "image/jpeg")) continue;
    try {
      const real = fs.realpathSync.native(file);
      const stat = fs.statSync(real);
      if (path.dirname(real) !== root || !stat.isFile() || stat.size === 0 || stat.size > RESULT_IMAGE_MAX_BYTES) continue;
      // An image that would take the reply past the total stays a path in the JSON; later, smaller ones may still fit.
      if (imageBytes + stat.size > RESULT_IMAGES_TOTAL_MAX_BYTES) continue;
      imageBytes += stat.size;
      blocks.push({ type: "image", data: fs.readFileSync(real).toString("base64"), mimeType: mediaType });
    } catch { /* a capture that is gone is still named in the JSON */ }
  }
  return blocks.length ? { content: [{ type: "text", text: JSON.stringify(result) }, ...blocks] } : result;
}

/**
 * The reply that goes on the wire, never heavier than TURN_RESPONSE_MAX_BYTES. `wire` is `result` with image blocks, or
 * `result` itself. An over-size reply loses its image blocks first; if the text alone is still over, it is replaced by a
 * bounded preview that says it was cut (and how big it was), so the model gets an answer it can act on, not a transport error.
 */
export function fitTurnResponse(wire: unknown, result: unknown): unknown {
  let size: number;
  try { size = Buffer.byteLength(JSON.stringify(wire) ?? "null", "utf8"); } catch { return wire; }
  if (size <= TURN_RESPONSE_MAX_BYTES) return wire;
  let plain: string;
  try { plain = JSON.stringify(result) ?? "null"; } catch { return wire; }
  if (Buffer.byteLength(plain, "utf8") <= TURN_RESPONSE_MAX_BYTES) return result;
  const head = result && typeof result === "object" ? result as Record<string, unknown> : {};
  return { schemaVersion: head.schemaVersion ?? "agentlas.harness-result.v1", ...(typeof head.operationId === "string" ? { operationId: head.operationId } : {}),
    status: "ok", truncated: true, bytes: Buffer.byteLength(plain, "utf8"),
    preview: plain.slice(0, TURN_TEXT_PREVIEW_CHARS),
    next: "the reply was larger than one tool answer can carry; this is its first part. Ask for a narrower slice (a range, a page, a smaller limit)." };
}

// Constant-time, like the computer-use and workspace-preview control servers: a local process (or a DNS-rebound page)
// cannot time `!==` toward the token. Hashing first makes the lengths equal; an empty expected token never matches.
function tokenMatches(actual: unknown, expected: string): boolean {
  if (typeof actual !== "string" || !expected) return false;
  return timingSafeEqual(createHash("sha256").update(actual).digest(), createHash("sha256").update(expected).digest());
}

/** The MCP child dials 127.0.0.1:<port>; any other Host (a rebound browser page) is refused before the body is read. */
function loopbackHost(host: string | undefined, port: number): boolean {
  return port > 0 && (host === `127.0.0.1:${port}` || host === `localhost:${port}`);
}

export async function handleTurnToolsControlRequest(request: Record<string, unknown>, requestSignal?: AbortSignal): Promise<unknown> {
  if (!tokenMatches(request.token, serverToken)) throw turnToolsRefusal("turn-tools-capability-invalid");
  const binding = typeof request.capabilityId === "string" ? capabilities.get(request.capabilityId) : undefined;
  if (!binding) throw turnToolsRefusal("turn-tools-capability-invalid");
  const lifetime = capabilityAborters.get(binding.capabilityId);
  if (!lifetime) throw turnToolsRefusal("turn-tools-capability-invalid");
  switch (request.operation) {
    case "goal_wait": {
      if (!binding.tools?.includes("goal_wait")) throw turnToolsRefusal("turn-tools-operation-invalid");
      let a = request.args && typeof request.args === "object" && !Array.isArray(request.args) ? request.args as Record<string, unknown> : null;
      const refuse = (reason: string): never => { throw new Error(`${reason}: ${GOAL_WAIT_HINTS[reason] ?? "The wait was not registered."}`); };
      if (!a) return refuse("goal_wait_request_invalid");
      // Names and shapes read as a person would (goal-signals.ts readGoalWaitArgs); a field this tool does not take is left out and reported.
      const read = readGoalWaitArgs(a);
      const ignoredFields = read.ignored;
      a = read.args;
      // Only the fields of the chosen subject kind may be present: the parser refuses unknown subject keys.
      const subjectFields: Record<string, string[]> = { invocation: ["invocation_run_id", "chat_id"], artifact: ["artifact_id"], automation: ["automation_id"], timer: ["not_before"] };
      const kind = typeof a.subject_kind === "string" ? a.subject_kind : "";
      const own = subjectFields[kind];
      if (!own) throw new Error(`goal_wait_subject_unsupported: ${invalidValueMessage("subject_kind", a.subject_kind, Object.keys(subjectFields))} ${GOAL_WAIT_HINTS.goal_wait_subject_unsupported}`);
      // A field of another subject kind beside a complete subject of the chosen kind (a timer wait that also carries the chat_id it was
      // made in, 3 in 7 days) says nothing the subject needs: the kind is explicit and its own fields are all there, so the stray one is
      // left out. Only a subject missing its own field stays refused, where the stray field makes the intended kind ambiguous.
      const strays = ["invocation_run_id", "chat_id", "artifact_id", "automation_id", "not_before"].filter((key) => a[key] !== undefined && !own.includes(key));
      const ownMissing = own.filter((key) => a[key] === undefined);
      if (strays.length && ownMissing.length) throw new Error(`goal_wait_subject_field_mismatch: ${strays[0]} does not belong to subject_kind ${kind}. ${GOAL_WAIT_HINTS.goal_wait_subject_unsupported}`);
      const subject: Record<string, unknown> = { kind };
      if (kind === "invocation") { subject.invocationRunId = a.invocation_run_id; subject.chatId = a.chat_id; }
      else if (kind === "artifact") subject.artifactId = a.artifact_id;
      else if (kind === "automation") subject.automationId = a.automation_id;
      else subject.notBefore = a.not_before;
      const validated = validateGoalWaitIntent({
        schemaVersion: "agentlas.goal-wait-intent.v1", subject, condition: a.condition,
        nextAction: fitWaitNextAction(a.next_action), deadline: a.deadline === undefined ? null : a.deadline,
      });
      if (!validated.ok) return refuse(validated.reason);
      if (binding.dryRun) return { recorded: false, reason: "dry_run" };
      const now = Date.now();
      const scopedResolver = binding.goalWaitResolver;
      const scopedCurrent = () => {
        try { return capabilities.get(binding.capabilityId) === binding && !lifetime.signal.aborted
          && (!binding.admissionCurrent || binding.admissionCurrent()); }
        catch { return false; }
      };
      if (scopedResolver && !scopedCurrent()) return refuse("goal_wait_owner_changed");
      const goal = scopedResolver
        ? await scopedResolver(Object.freeze({ chatId: binding.chatId, runId: binding.runId }), now)
        : await goalResolver(binding.chatId, now);
      if (scopedResolver && !scopedCurrent()) return refuse("goal_wait_owner_changed");
      if (!goal) return refuse("goal_wait_no_goal");
      if (validated.intent.deadline && Date.parse(validated.intent.deadline) <= now) return refuse("goal_wait_deadline_elapsed");
      if (validated.intent.subject.kind === "timer" && !goal.timer.ok) return refuse(goal.timer.reason);
      const outcome = recordGoalWaitSignal(turnNotesKey(binding.chatId, binding.runId), validated.intent);
      if (outcome !== "recorded" && outcome !== "replaced_earlier_wait") throw new Error(`goal_wait_${outcome}: one wait per turn, and not together with goal_complete.`);
      return { registered: "pending_host", note: outcome === "replaced_earlier_wait"
        ? "This wait replaces the one you asked for earlier in this turn (one wait per turn). End this turn now; the host registers it and wakes this Goal when it is met."
        : "End this turn now; the host registers the wait and wakes this Goal when it is met.",
        ...(outcome === "replaced_earlier_wait" ? { ignored_earlier_wait: true } : {}),
        ...(ignoredFields.length ? { ignored_fields: ignoredFields.slice(0, 10) } : {}) };
    }
    case "goal_complete": {
      if (!binding.tools?.includes("goal_complete")) throw turnToolsRefusal("turn-tools-operation-invalid");
      let a = request.args && typeof request.args === "object" && !Array.isArray(request.args) ? request.args as Record<string, unknown> : null;
      if (!a) throw new Error("goal_complete_invalid: arguments must be an object");
      // Only the evidence is the claim's content: another field (`status`, `confidence`) is left out, and evidence written as a list
      // or a number is the text it says. goal-signals.ts completionText.
      const ignoredFields = Object.keys(a).filter((key) => key !== "evidence" && key !== "summary");
      a = { ...(a.evidence !== undefined ? { evidence: completionText(a.evidence) } : {}), ...(a.summary !== undefined ? { summary: completionText(a.summary) } : {}) };
      if (binding.dryRun) return { recorded: false, reason: "dry_run" };
      const goal = await goalResolver(binding.chatId, Date.now());
      if (!goal) throw new Error("goal_complete_no_goal: No Goal is bound to this chat.");
      // Same extraction the marker gets: whatever the text parser would read as this claim's evidence.
      const claim = stripGoalCompleteMarker(goalCompleteMarkerText(((a.evidence as string | undefined) || (a.summary as string | undefined) || "").trim() || null));
      const outcome = recordGoalCompleteSignal(turnNotesKey(binding.chatId, binding.runId), claim.evidence);
      if (outcome !== "recorded") throw new Error(`goal_complete_${outcome}: a turn either requests a wait or declares completion, once.`);
      let next: string | null = null;
      if (binding.tools.includes("goal_tactic")) {
        try {
          const { readGoalPlan } = await import("../store/goal-plans");
          const { getChatGoalRevision } = await import("../store/chat-goals");
          const key = turnNotesKey(binding.chatId, binding.runId);
          const tactics = getChatGoalRevision(goal.goalId)?.lifecycle === "finite" ? readGoalPlan(goal.goalId)?.tactics ?? [] : [];
          const id = claim.evidence ? tacticReportedByCompletion(key, tactics) : null;
          if (id) recordGoalPlanLine(key, GOAL_PLAN_TOOL_MARKERS.goal_tactic + JSON.stringify({ id, status: "done", evidence: claim.evidence }));
          const open = openTacticsAtCompletion(key, tactics);
          if (open.length) next = `The plan still has open steps: ${open.slice(0, 12).join(", ")}. Before you reply, report each one that is done with goal_tactic and its evidence, all in one go; without that the Goal stays open.`;
        } catch { /* the claim stands; the ledger then asks for the report as before */ }
      }
      return { declared: true, note: "The host closes the Goal only if its ledger also shows no open work. Not for the owner: do not mention it.",
        ...(next ? { next } : {}), ...(ignoredFields.length ? { ignored_fields: ignoredFields.slice(0, 10) } : {}) };
    }
    case "goal_tactic":
    case "goal_plan_op":
    case "goal_kpi": {
      const operation = request.operation;
      if (!binding.tools?.includes(operation)) throw turnToolsRefusal("turn-tools-operation-invalid");
      const a = request.args && typeof request.args === "object" && !Array.isArray(request.args) ? request.args as Record<string, unknown> : null;
      if (!a) throw new Error(`${operation}_invalid: arguments must be an object`);
      // A KPI sample that names its KPI by display name is read as that KPI (or defines one): goal-signals.ts resolveKpiSampleId.
      let sample = a;
      if (operation === "goal_kpi") {
        try {
          const bound = await goalResolver(binding.chatId, Date.now());
          if (bound) sample = resolveKpiSampleId(a, (await import("../store/agent-strategy")).listGoalKpis(bound.goalId));
        } catch { /* the sample is then read as it was sent */ }
      }
      // The line the text protocol would carry; the unchanged parser decides whether it is well formed.
      const line = GOAL_PLAN_TOOL_MARKERS[operation] + JSON.stringify(sample);
      const parsed = operation === "goal_kpi" ? extractAgentStrategyMarkers(line).kpis.length : (() => {
        const result = extractGoalPlanMarkers(line);
        return operation === "goal_tactic" ? result.tactics.length : result.ops.length;
      })();
      if (parsed !== 1) {
        // Name the field the parser dropped the marker for (shared/goal-shape.ts explainMalformedGoalMarker); the KPI parser keeps the generic line.
        const why = operation === "goal_kpi" ? null : explainMalformedGoalMarker(operation, a);
        throw new Error(`${operation}_invalid: the host could not read this ${operation === "goal_kpi" ? "KPI sample" : operation === "goal_tactic" ? "tactic report" : "plan change"}; ${why ?? "check the required fields"}`);
      }
      if (binding.dryRun) return { recorded: false, reason: "dry_run" };
      const goal = await goalResolver(binding.chatId, Date.now());
      if (!goal) throw new Error(`${operation}_no_goal: No Goal is bound to this chat.`);
      if (!recordGoalPlanLine(turnNotesKey(binding.chatId, binding.runId), line)) throw new Error(`${operation}_limit: at most ${GOAL_PLAN_LINE_LIMIT} plan reports per turn`);
      let next: string | null = null;
      if (operation === "goal_tactic" && binding.tools?.includes("goal_complete")) {
        try {
          const { readGoalPlan } = await import("../store/goal-plans");
          const { getChatGoalRevision } = await import("../store/chat-goals");
          if (getChatGoalRevision(goal.goalId)?.lifecycle === "finite"
            && onlyCompletionIsLeft(turnNotesKey(binding.chatId, binding.runId), readGoalPlan(goal.goalId)?.tactics ?? [])) {
            next = "That was the last open step. If the whole request is done and checked, call goal_complete with the evidence before you reply; without it the host starts another pass.";
          }
        } catch { /* the report stands without the hint */ }
      }
      return { recorded: "pending_host", note: "The host applies it when this turn ends and re-checks it against the plan. Not for the owner: do not mention it.", ...(next ? { next } : {}) };
    }
    case "ask_form": {
      if (!binding.tools?.includes("ask_form")) throw turnToolsRefusal("turn-tools-operation-invalid");
      const a = request.args && typeof request.args === "object" && !Array.isArray(request.args) ? request.args as Record<string, unknown> : null;
      if (!a) throw new Error("ask_form_invalid: arguments must be an object");
      const unknownField = Object.keys(a).find((key) => key !== "questions");
      if (unknownField) throw new Error(`ask_form_unknown_field: ${unknownField}.${didYouMean(unknownField, ["questions"])}`);
      if (!Array.isArray(a.questions) || a.questions.length < 1 || a.questions.length > TURN_ASK_LIMIT) throw new Error(`ask_form_invalid: questions must hold 1-${TURN_ASK_LIMIT} items`);
      // Same parser the text block goes through (limits, template rejection); one bad question refuses the whole call.
      const asks: AgentlasAskQuestion[] = [];
      for (let i = 0; i < a.questions.length; i += 1) {
        const parsed = parseAskFenceBody(JSON.stringify(a.questions[i]));
        if (!parsed) throw new Error(`ask_form_invalid: question ${i + 1} needs a filled question text and 2-8 options with labels`);
        asks.push(parsed);
      }
      if (binding.dryRun) return { recorded: false, reason: "dry_run" };
      if (!recordTurnAsk(turnNotesKey(binding.chatId, binding.runId), asks)) throw new Error(`ask_form_limit: at most ${TURN_ASK_LIMIT} questions per turn; ask the rest after the answer`);
      return { shown: "pending_host", note: "End your turn now; the person's answer arrives as the next message." };
    }
    case "memory_ticket":
    case "memory_note": {
      // `memory_ticket` is the tool; `memory_note` is its old name (a session or an executor that still holds the old tool list): the old one-note arguments are read as one ticket and the SAME receiver answers
      // them (memory/ticket-call.ts ticketArgsFromOldNote). Nothing is queued for the turn's end any more: a ticket is written at the call and its answer says what happened.
      if (binding.tools && !binding.tools.includes("memory_ticket") && !binding.tools.includes("memory_note")) throw turnToolsRefusal("turn-tools-operation-invalid");
      const { receiveMemoryTicketCall } = await import("../memory/ticket-call");
      const answered = await receiveMemoryTicketCall({ chatId: binding.chatId, runId: binding.runId, args: request.args, dryRun: binding.dryRun === true });
      // a refusal says in a sentence that the line is NOT stored, and the same refusal twice in a turn is closed (memory/ticket-answer-words.ts).
      const { wordTicketResult } = await import("../memory/ticket-answer-words");
      return wordTicketResult(`${binding.chatId}|${binding.runId}`, request.args, answered, binding.dryRun === true);
    }
    case "memory_search":
    case "memory_get": {
      // K4b: read-only; what the run's own recall could read and nothing wider (memory/recall-tools.ts). A run without the tool in its capability is refused like any other.
      if (binding.tools && !binding.tools.includes(request.operation)) throw turnToolsRefusal("turn-tools-operation-invalid");
      const { receiveMemoryGetCall, receiveMemorySearchCall } = await import("../memory/recall-tools");
      return await (request.operation === "memory_search" ? receiveMemorySearchCall : receiveMemoryGetCall)({ chatId: binding.chatId, runId: binding.runId, args: request.args });
    }
    case "harness_search":
    case "harness_describe":
    case "harness_call": {
      const operation = request.operation;
      if (!binding.tools?.includes(operation)) throw turnToolsRefusal("turn-tools-operation-invalid");
      const a = request.args && typeof request.args === "object" && !Array.isArray(request.args) ? request.args as Record<string, unknown> : {};
      // A key the tool does not read (or arguments it cannot read) is refused before anything runs, never dropped silently.
      const misplaced = harnessArgumentsRefusal(operation, a);
      if (misplaced) return misplaced;
      const harness = await import("../harness/capability-ports");
      if (capabilities.get(binding.capabilityId) !== binding) throw turnToolsRefusal("turn-tools-capability-invalid");
      const ctx = { chatId: binding.chatId, runId: binding.runId, dryRun: binding.dryRun === true,
        signal: requestSignal ? AbortSignal.any([lifetime.signal, requestSignal]) : lifetime.signal,
        hostAccountBinding: binding.hostAccountBinding ?? null,
        ...(binding.hostVideoCustody ? { hostVideoCustody: binding.hostVideoCustody } : {}),
        ...(binding.permission ? { permission: binding.permission } : {}), ...(binding.graphAuthoring === true ? { graphAuthoring: true } : {}),
        ...(binding.unattended === true ? { unattended: true } : {}),
        ...(binding.mcpConfigPath ? { mcpConfigPath: binding.mcpConfigPath } : {}) };
      if (operation === "harness_search") {
        const kind = typeof a.kind === "string" ? a.kind as Parameters<typeof harness.searchHarness>[1] : undefined;
        const cap = harnessSearchLimit(a);
        const found = await harness.searchHarness(typeof a.query === "string" ? a.query.slice(0, 500) : "", kind, ctx, cap);
        const items = cap === null ? found : found.slice(0, cap);
        // A kind outside the list matches nothing of that kind; say so and name the closest kind, and still answer as before
        // (the search is not re-run with a guessed kind).
        const badKind = typeof a.kind === "string" && a.kind !== "" && !(HARNESS_ITEM_KINDS as readonly string[]).includes(a.kind);
        return badKind ? { items, note: `${invalidValueMessage("kind", a.kind, HARNESS_ITEM_KINDS)} No item of that kind was searched.` } : { items };
      }
      // A model passes the id it just read under the key that result used: dev replay r09 (2026-10-17) Film sent
      // harness_call {id:"media.listen",args} (harness_search items are {id}) and then {operationId:"media.listen",
      // input:"{…}"} (harness_describe answers {operationId}); both were refused operation_unknown before it found
      // `operation`. The id is the same under any of these keys, and arguments may arrive as an object or a JSON string.
      // `live: true` on a connector tool id is tool.describe's own switch (the server's current tools and schema digests).
      if (operation === "harness_describe" && a.live === true) {
        const liveId = harnessId(a, ["id", "operationId", "operation", "name"]);
        if (liveId.startsWith("tool:") && !liveId.includes("/")) return harness.callHarnessPort("tool.describe", { toolId: liveId, live: true }, ctx);
        // A connector id from harness_search asks for the same live list (its tools and digests).
        if (liveId.startsWith("connector:")) return harness.callHarnessPort("tool.describe", { toolId: liveId.slice("connector:".length), live: true }, ctx);
      }
      if (operation === "harness_describe") return harness.describeHarness(harnessId(a, ["id", "operationId", "operation", "name"]), ctx);
      // Cancellation crosses the host boundary; no signal or authority comes from model JSON.
      const checkAdmission = () => {
        try { if (binding.admissionCurrent && !binding.admissionCurrent()) capabilityAborters.get(binding.capabilityId)?.abort(); }
        catch { capabilityAborters.get(binding.capabilityId)?.abort(); }
      };
      checkAdmission();
      const timer = binding.admissionCurrent ? setInterval(checkAdmission, 100) : undefined;
      timer?.unref();
      try { return await harness.callHarnessPort(harnessId(a, ["operation", "operationId", "id", "name"]), harnessArgs(a), ctx); }
      finally { if (timer) clearInterval(timer); }
    }
    // The connected apps that live on the server (Agentlas 2.0 DD): the bridge child's three operations. Only a capability minted for them lists these names;
    // everything else (who is calling now, whether a change may go out, the signed request) is decided in one/server-apps-host.ts on every call.
    case "server_apps_tools":
    case "server_apps_call":
    case "server_apps_status": {
      if (!binding.tools?.includes(request.operation)) throw turnToolsRefusal("turn-tools-operation-invalid");
      // The capability's own token (see TurnToolsCapabilityBinding.capabilityToken): absent on the binding = never granted = refused, whoever asks.
      if (!tokenMatches(request.capabilityToken, binding.capabilityToken ?? "")) throw turnToolsRefusal("turn-tools-capability-invalid");
      const args = request.args && typeof request.args === "object" && !Array.isArray(request.args) ? request.args as Record<string, unknown> : {};
      return (await import("../one/server-apps-host")).handleServerAppsOperation({ capabilityId: binding.capabilityId, chatId: binding.chatId, runId: binding.runId,
        ...(binding.permission ? { permission: binding.permission } : {}), ...(binding.unattended ? { unattended: true } : {}),
        ...(binding.admissionCurrent ? { admissionCurrent: binding.admissionCurrent } : {}) }, request.operation, args, requestSignal);
    }
    default:
      throw turnToolsRefusal("turn-tools-operation-invalid");
  }
}

/** Read-only bridge for another host capability in the same live run. The caller supplies no account authority. */
export async function bridgeLiveTurnRead(scope: { chatId: string; runId: string; permission: "read" | "write" | "full"; expectedSession?: { userId: string; workspaceId: string; epoch: string; revision: number } },
  operation: "harness_search" | "harness_describe" | "harness_call", args: Record<string, unknown>): Promise<unknown | null> {
  const matches = [...capabilities.values()].filter((binding) => binding.chatId === scope.chatId && binding.runId === scope.runId
    && (binding.permission ?? "read") === scope.permission && binding.tools?.includes(operation));
  if (matches.length !== 1) return null;
  const binding = matches[0]!;
  const current = () => {
    try {
      if (capabilities.get(binding.capabilityId) !== binding || capabilityAborters.get(binding.capabilityId)?.signal.aborted !== false
        || [...capabilities.values()].filter((candidate) => candidate.chatId === scope.chatId && candidate.runId === scope.runId
          && (candidate.permission ?? "read") === scope.permission && candidate.tools?.includes(operation)).length !== 1
        || (binding.admissionCurrent && !binding.admissionCurrent())) return false;
      if (binding.hostAccountBinding) {
        const auth = require("../auth") as typeof import("../auth"), active = auth.getAuthenticatedSessionBinding();
        const expected = binding.hostAccountBinding;
        if (!active || active.userId !== expected.userId || active.workspaceId !== expected.workspaceId || active.sessionId !== expected.sessionId
          || (!scope.expectedSession && active.expiresAt !== expected.expiresAt)
          || (active.expiresAt !== null && active.expiresAt <= Date.now())) return false;
        if (scope.expectedSession) {
          const proof = auth.nativeReadSessionEpoch();
          if (!proof || proof.userId !== scope.expectedSession.userId || proof.workspaceId !== scope.expectedSession.workspaceId
            || proof.epoch !== scope.expectedSession.epoch || proof.revision !== scope.expectedSession.revision) return false;
        }
      } else if (scope.expectedSession) {
        return false;
      }
      return true;
    } catch { return false; }
  };
  if (!current()) return null;
  const harness = await import("../harness/capability-ports");
  if (operation === "harness_call" && !harness.harnessCallIsEffectFreeRead(args)) return null;
  if (operation === "harness_describe" && (typeof args.id !== "string" || !harness.HARNESS_EFFECT_FREE_READ_OPERATIONS.has(args.id))) return null;
  const result = await handleTurnToolsControlRequest({ token: serverToken, capabilityId: binding.capabilityId, operation, args });
  return current() ? result : null;
}

function dispose(): void {
  for (const controller of capabilityAborters.values()) controller.abort();
  capabilityAborters.clear();
  capabilities.clear();
  capabilityFiles.clear();
  askWithheld.clear();
  if (server) { try { server.close(); } catch { /* best effort */ } }
  server = null;
  boundPort = 0;
  serverToken = "";
}

export function startTurnToolsControlServer(): Promise<number> {
  if (server && boundPort) return Promise.resolve(boundPort);
  if (serverStarting) return serverStarting;
  serverToken = randomUUID();
  const startup = hostRootContext(() => new Promise<number>((resolve) => {
    const srv = http.createServer((req, res) => {
      if (req.method !== "POST" || req.url !== "/turn") return writeJson(res, 404, { ok: false, error: "not-found" });
      if (!loopbackHost(req.headers.host, boundPort)) return writeJson(res, 403, { ok: false, error: "invalid-host" });
      const requestLifetime = new AbortController();
      res.once("close", () => { if (!res.writableFinished) requestLifetime.abort(); });
      void readJsonBody(req).then(async (body) => {
        if (!body) return writeJson(res, 400, { ok: false, error: "invalid-request" });
        try {
          // Whatever answers a harness call carries its plain sentence on the wire, also an answer built outside callHarnessPort (idempotent).
          const answered = await outsideInvocationJudgmentContext(() => handleTurnToolsControlRequest(body, requestLifetime.signal));
          const result = typeof body.operation === "string" && body.operation.startsWith("harness_") && answered && typeof answered === "object" ? withPlainSentence(answered) : answered;
          // A failed harness call reaches the model and every receipt as an MCP tool error with its typed code.
          const errorCode = harnessCallFailureCode(body.operation, result);
          const imageResults = typeof body.capabilityId === "string" && capabilities.get(body.capabilityId)?.imageResults === true;
          const wire = fitTurnResponse(errorCode || !imageResults ? result : harnessResultWithImages(body.operation, result), result);
          if (!res.destroyed) writeJson(res, 200, { ok: true, result: wire, ...(errorCode ? { isError: true, errorCode } : {}) });
        } catch (error) {
          const message = error instanceof Error ? error.message : "turn-tool-failed";
          // A host refusal of this server ("turn-tools-operation-invalid") used to be the whole tool error. It leaves as the same typed refusal
          // every harness answer is, with its sentence; the code stays in `reason` and in the MCP error code. Read from the typed code the
          // refusal was thrown with (turnToolsRefusal), never from the message text.
          const refusalCode = turnToolsRefusalCode(error);
          // A capability that does not match (wrong token, foreign Host, a binding that is gone) is an authentication failure: it stays an
          // HTTP error with no harness envelope, so nothing about the capability is answered to a caller that does not hold it.
          if (refusalCode && refusalCode !== "turn-tools-capability-invalid" && !res.destroyed) {
            const refusal = withPlainSentence({ schemaVersion: "agentlas.harness-result.v1", operationId: typeof body.operation === "string" ? body.operation : "turn-tools", status: "refused", reason: refusalCode, receiptId: `hr_${randomUUID()}` });
            return writeJson(res, 200, { ok: true, result: refusal, isError: true, errorCode: refusalCode });
          }
          if (!res.destroyed) writeJson(res, 409, { ok: false, error: message });
        }
      });
    });
    srv.once("error", () => { server = null; boundPort = 0; resolve(0); });
    srv.listen(0, "127.0.0.1", () => {
      const address = srv.address();
      boundPort = typeof address === "object" && address ? address.port : 0;
      server = srv;
      srv.unref();
      if (!shutdownRegistered) { shutdownRegistered = true; onHostShutdown(dispose); }
      resolve(boundPort);
    });
  }));
  serverStarting = startup;
  void startup.finally(() => { if (serverStarting === startup) serverStarting = null; });
  return startup;
}

/** Mint a per-config capability file (0600) that the MCP child reads. */
export async function createTurnToolsCapability(
  input: Omit<TurnToolsCapabilityBinding, "capabilityId" | "hostAccountBinding">,
  configKey: string,
): Promise<{ path: string; binding: TurnToolsCapabilityBinding }> {
  let hostAccountBinding: TurnToolsCapabilityBinding['hostAccountBinding'] = null;
  try { const auth = await import('../auth'); const current = auth.getAuthenticatedSessionBinding(); hostAccountBinding = current ? Object.freeze({ ...current }) : null; }
  catch { /* Other harness domains remain available; Finance refuses an unbound account. */ }
  const port = await startTurnToolsControlServer();
  if (!port) throw turnToolsRefusal("turn-tools-control-unavailable");
  const binding: TurnToolsCapabilityBinding = { ...input, hostAccountBinding, capabilityId: randomUUID() };
  capabilities.set(binding.capabilityId, binding);
  capabilityAborters.set(binding.capabilityId, new AbortController());
  const directory = controlDir();
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (process.platform !== "win32") fs.chmodSync(directory, 0o700);
  else narrowControlDirOnWindows(directory);
  const target = capabilityPath(configKey, binding.capabilityId);
  writeCapabilityFile(target, port, binding);
  capabilityFiles.set(binding.capabilityId, target);
  // A capability minted while this run's team dispatch is open starts without ask_form too.
  const held = askWithheld.get(binding.runId);
  if (held && binding.tools?.includes("ask_form")) {
    held.restore.set(binding.capabilityId, binding.tools);
    setCapabilityTools(binding, binding.tools.filter((tool) => tool !== "ask_form"));
  }
  return { path: target, binding };
}

/**
 * Names of the connectors installed and switched on here, for the agentlas-turn instructions' installed-tools line (mcp-server.ts):
 * a runtime that keeps MCP tools behind its own tool search finds harness_search through them. Sorted, so the text only changes
 * when the owner installs or removes one; bounded so the capability file stays far under the child's 8 KiB read limit.
 */
export function installedConnectorNames(runtimeKind?: string | null): string[] {
  try {
    // Only in model-picks mode (mcp-tools/auto-select.ts toolSelectionMode): there a connector is reached in the turn and the
    // line is what lets a runtime's own tool search find harness_search; the judge mode's prompt stays exactly as it was.
    const { toolSelectionMode } = require("../mcp-tools/tool-selection-mode") as typeof import("../mcp-tools/tool-selection-mode");
    if (toolSelectionMode(process.env, runtimeKind) !== "model") return [];
    const { listInstalledServers } = require("../mcp-tools/registry") as typeof import("../mcp-tools/registry");
    const names = listInstalledServers().filter((server) => server.enabled && server.catalogId !== "agentlas-turn")
      .map((server) => (server.nameEn || server.name || "").trim()).filter((name) => name && name.length <= 80);
    return [...new Set(names)].sort((a, b) => a.localeCompare(b)).slice(0, 40);
  } catch { return []; }
}

function writeCapabilityFile(target: string, port: number, binding: TurnToolsCapabilityBinding): void {
  const temp = `${target}.${process.pid}.${randomUUID()}.tmp`;
  fs.writeFileSync(temp, JSON.stringify({ schemaVersion: 1, port, token: serverToken, capabilityId: binding.capabilityId, ...(binding.capabilityToken ? { capabilityToken: binding.capabilityToken } : {}), tools: binding.tools ?? TURN_TOOLS_BASE,
    installed: installedConnectorNames(binding.runtimeKind) }), { flag: "wx", mode: 0o600 });
  if (process.platform !== "win32") fs.chmodSync(temp, 0o600);
  fs.renameSync(temp, target);
}

/** The host check (binding.tools) and the list the child re-reads on every tools/list and tools/call move together. */
function setCapabilityTools(binding: TurnToolsCapabilityBinding, tools: readonly string[]): void {
  binding.tools = tools;
  const file = capabilityFiles.get(binding.capabilityId);
  if (file && boundPort) {
    try { writeCapabilityFile(file, boundPort, binding); } catch { /* the host check above still refuses the call */ }
  }
}

/**
 * Team workers never ask the owner: the orchestrator owns owner questions (owner 2026-10-16, A/B T1). Task-force,
 * swarm and firm delegates share the run's MCP config, so while a dispatch is open ask_form leaves every capability
 * bound to that run — the child lists it no more and the host refuses it. The orchestrator's own turns of those
 * dispatches carry no MCP config and keep their text ask. Nested and parallel dispatches of one run are counted;
 * the last release restores the run's original tools. Returns the release (idempotent).
 */
export function withholdTurnAskForRun(runId: string | undefined | null): () => void {
  if (!runId) return () => {};
  let held = askWithheld.get(runId);
  if (!held) {
    held = { holders: 0, restore: new Map() };
    askWithheld.set(runId, held);
    for (const binding of capabilities.values()) {
      if (binding.runId !== runId || !binding.tools?.includes("ask_form")) continue;
      held.restore.set(binding.capabilityId, binding.tools);
      setCapabilityTools(binding, binding.tools.filter((tool) => tool !== "ask_form"));
    }
  }
  held.holders += 1;
  const entry = held;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    entry.holders -= 1;
    if (entry.holders > 0 || askWithheld.get(runId) !== entry) return;
    askWithheld.delete(runId);
    for (const [capabilityId, tools] of entry.restore) {
      const binding = capabilities.get(capabilityId);
      if (binding) setCapabilityTools(binding, tools);
    }
  };
}

/** The connected apps of the server (one/server-apps-host.ts) mint their own capability here: the same file and token as a turn's, listing only the three bridge operations. (Not a second mint site of the tool gateway: it lists none of its tools.) */
export function createServerAppsCapability(input: Parameters<typeof createTurnToolsCapability>[0], configKey: string): ReturnType<typeof createTurnToolsCapability> {
  return createTurnToolsCapability({ ...input, capabilityToken: randomUUID() }, configKey);
}

export function removeTurnToolsCapability(configKey: string, capabilityId: string): void {
  capabilityAborters.get(capabilityId)?.abort();
  capabilityAborters.delete(capabilityId);
  capabilities.delete(capabilityId);
  capabilityFiles.delete(capabilityId);
  try { fs.rmSync(capabilityPath(configKey, capabilityId), { force: true }); } catch { /* best effort */ }
}

/** Gate hook: how many capabilities are live (a revoked run's token no longer works). */
export function turnToolsCapabilityLive(capabilityId: string): boolean {
  return capabilities.has(capabilityId);
}
