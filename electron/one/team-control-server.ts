import { withCurrentHistoryTool } from "./history-runtime-fences";
import { withOneHistoryNativeInvocation } from "./personal-integrations-runtime";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { onHostShutdown } from "../host-lifecycle";
import { userDataPath } from "../runtime-paths";
import { outsideInvocationJudgmentContext } from "../runtime/judgment-context";
import { oneGraphDispatch } from "./graph-dispatch";
import { registerOneToolchainNativeCapability, forgetOneToolchainNativeCapability,
  forgetAllOneToolchainNativeCapabilities, withOneToolchainNativeInvocation } from "./toolchain-native-runtime";
import { AGENTLAS_ONE_TEAM_TOOL_NAMES, PERSONAL_ROOM_TOOL_NAMES } from "./team-mcp-server";
import type { GraphTeamGrant } from "./graph-team-grant";
import { ONE_SUPERVISOR_TOOL_NAMES } from "../../shared/one-supervisor-tools";
import { personalOnePhoneToolName } from "../../shared/one-phone-tools";
import { ONE_PERSONAL_TOOL_NAMES } from '../../shared/one-personal-tools';
import { ONE_HISTORY_TOOL_NAMES } from '../../shared/one-history-tools';
import { createHistoryTeamDispatch } from './history-team-glue';
import { currentOneHistoryExecution, prepareOnePersonalIntegrationsNative } from './personal-integrations-runtime';
import { personalDataHash, personalDataError } from './personal-data-store';
import type { PersonalDataTarget } from '../../shared/one-personal-data';
import { getDb } from '../store/db';
import { guardPastedSecretInChat, guardTeamControlRequest, secretInRequestRefusal } from "./pasted-secret-guard";
import { supervisorError } from "../../shared/one-supervisor";
import { WORK_SESSION_TOOL_NAMES } from "../../shared/work-session-tools";
import type { RuntimeStatus, RuntimeSelection } from "../../shared/types";
import {
  oneTeamCreateMember,
  oneTeamList,
  oneTeamSessionStatus,
  oneTeamStartSession,
  oneTeamSteer,
  oneTeamStop,
  type OneTeamCaller,
} from "./team-dispatch";
import { oneTeamAddToChat, oneTeamAttachProject, oneTeamNewChat } from "./team-rooms";

// Main-side handler for the inline one-team MCP child. Loopback only, one
// random server token, one capability per run config (bound to the caller chat
// and its permission). Same shape as the agent-mail control server.

const MAX_REQUEST_BYTES = 64 * 1024;

// The server outlives the turn that first starts it, and Node gives every later
// request the async context that was live at listen(). Started inside a turn, it
// served all later chats with that finished turn's runtime pin and aborted
// signal: toolchain_publish's test model never ran ("isolated_runtime_failed").
// So listen from the module-load context, and handle each request outside any
// invocation's judgment context.
const hostRootContext = AsyncLocalStorage.snapshot();

export interface OneTeamCapabilityBinding extends OneTeamCaller {
  /** Exact Main invocation; optional for legacy capabilities, never supplied by the MCP child. */
  supervisorReplyRunId?: string;
  /** Exact same invocation as the live turn capability; Main-owned, never supplied by the child. */
  turnRunId?: string;
  /** A Work task: only `tools` (Toolchain search/run/result) may be called through this capability.
   * "graph-step": a room-saved graph's agent/action step acting for that room (graph-team-grant.ts), `tools` only. */
  scope?: "toolchain-consumer" | "room-member" | "graph-step" | "work-session";
  /** The run has nobody to answer an approval card (an automation, a headless run): a first message between conversations is then refused, not asked. */
  unattended?: boolean;
  /** Main-issued exact Work run and live allocation inventory, never tool arguments. */
  workSession?: { runId: string; runtimes?: RuntimeStatus[]; runtimeSelection?: RuntimeSelection; workspace?: string };
  tools?: readonly string[];
  /** graph-step only: the Main-minted grant, re-checked on every call (authority current, step not ended). */
  graphTeamGrant?: GraphTeamGrant;
  capabilityId: string;
  personalSource?: { commandId: string; runId: string; occurrenceId: string };
  historySource?: { commandId: string; runId: string };
}

let server: http.Server | null = null;
let boundPort = 0;
let serverToken = "";
let serverStarting: Promise<number> | null = null;
let shutdownRegistered = false;
const capabilities = new Map<string, OneTeamCapabilityBinding>();

function safeKey(value: string): string {
  return value.replace(/[^A-Za-z0-9_.-]/g, "-").slice(0, 96) || randomUUID();
}

function controlDir(): string {
  return userDataPath("one-team");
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
      if (total > MAX_REQUEST_BYTES) {
        resolve(null);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        resolve(value && typeof value === "object" ? value : null);
      } catch {
        resolve(null);
      }
    });
    req.on("error", () => resolve(null));
  });
}

/** Internal capability dispatch shared by the same-process host and the
 * authenticated original native source callback. Not an IPC/HTTP endpoint. */
async function checkedScienceAppOperation(operation: unknown, runId: string | undefined, service: {scienceAllowedForReply(id:string): boolean | Promise<boolean>}, args?:unknown): Promise<unknown> {
  if (typeof operation === "string" && (require("../app-control/policy") as typeof import("../app-control/policy")).isAppControlTerminalOperation(operation,args)) return operation;
  if (typeof operation === "string" && operation.startsWith("science.") && !(require("./science-reply-origin") as typeof import("./science-reply-origin")).scienceAppCallAllowed(operation, await service.scienceAllowedForReply(runId ?? ""),args)) throw supervisorError('science_mobile_disabled');
  return operation;
}

export async function dispatchOneSupervisorTool(binding: Pick<OneTeamCapabilityBinding,'chatId'|'supervisorReplyRunId'|'turnRunId'|'permission'>,name:string,input:Record<string,unknown>):Promise<unknown> {
  const result = await dispatchOneSupervisorToolUnrecorded(binding, name, input);
  // What a tool returned from another conversation (a room's talk, a task's result) is not the personal agent's memory: the host records
  // that text for the turn and the turn's memory step drops the candidates that restate it. A call that returns no room content - a status
  // list, the approvals, a receipt for a message sent INTO a room - blocks nothing (item 5; before this the whole turn's memory was lost).
  try {
    const exclusion = require("./turn-memory-exclusion") as typeof import("./turn-memory-exclusion"); // eslint-disable-line @typescript-eslint/no-require-imports
    if (exclusion.roomContentToolCall(name, input)) exclusion.recordTurnRoomContent(binding.chatId, binding.turnRunId ?? binding.supervisorReplyRunId, JSON.stringify(result) ?? "");
  } catch { /* the turn is not held up by its bookkeeping */ }
  return result;
}
async function dispatchOneSupervisorToolUnrecorded(binding: Pick<OneTeamCapabilityBinding,'chatId'|'supervisorReplyRunId'|'turnRunId'|'permission'>,name:string,input:Record<string,unknown>):Promise<unknown> {
    const {isPersonalSupervisorConversation,oneSupervisor} = require("./supervisor") as typeof import("./supervisor");
    if (!binding.chatId || !isPersonalSupervisorConversation(binding.chatId)) throw new Error("supervisor_personal_conversation_required");
    const service = (await import("./supervisor")).supervisorRunsInDaemon() ? oneSupervisor() : (await import("./supervisor-native-runtime")).oneSupervisorEndpoint();
    await service.assertConversation(binding.chatId);
    const phoneTool = personalOnePhoneToolName(name);
    if (phoneTool) {
      return (await import('./personal-one-phone-dispatch')).personalOnePhoneDispatch(binding, phoneTool, input);
    }
    // A secret the person pasted never leaves in a tool's words (pasted-secret-guard.ts): cut out of the brief or message, or the call is refused. One place for both hosts
    // (Main here, the background service through supervisor-native-runtime) and for every runtime: they all reach these tools through this function. A call with no secret keeps its own object.
    {
      const guarded = guardPastedSecretInChat(name, input, binding.chatId);
      if (guarded.action === "refused") return secretInRequestRefusal();
      input = guarded.input as Record<string, unknown>;
    }
    const terminalAppCall=name === "one_app_call" && typeof input.operation === "string" &&
      (require("../app-control/policy") as typeof import("../app-control/policy")).isAppControlTerminalOperation(input.operation,
        (require("../app-control/call-aliases") as typeof import("../app-control/call-aliases")).appCallInputOf(input));
    const observation = terminalAppCall || name === "one_supervisor_status" || name === "one_app_operations" || name === "one_approvals_list"
      || (name === "one_supervisor_checkin" && (input.action === "list" || input.action === "cancel"))
      || (name === "one_supervisor_control" && input.action === "cancel")
      // Reading where the hand-offs stand changes nothing; a cancel takes one back (and is an action the owner's turn allows, like the card's own button).
      || (name === "hand_off" && input.action === "list");
    if (!observation) {
      if(!binding.supervisorReplyRunId)throw supervisorError('supervisor_handoff_origin_invalid');
      await service.assertAutomaticWriteAllowed(binding.supervisorReplyRunId);
    }
    if (name === "one_app_call") await checkedScienceAppOperation(input.operation,binding.supervisorReplyRunId,service,
      (require("../app-control/call-aliases") as typeof import("../app-control/call-aliases")).appCallInputOf(input));
    // An automation saved from this conversation takes its agent, its project and its report destination from the call's own conversation, whichever
    // process hosts One (harness/automation-chat-project.ts; the harness app.call path does the same).
    if (name === "one_app_call") (await import("../harness/automation-chat-project")).defaultAutomationFromChat(input.operation,
      (require("../app-control/call-aliases") as typeof import("../app-control/call-aliases")).appCallInputOf(input), binding.chatId);
    // Who may reach what, the owner's turn for a destructive or consent action, and the card for a delete or a send (D1 and D2).
    if (name === "one_app_call") await (await import("../harness/one-app-call-guard")).guardOneAppCall(binding as Parameters<typeof import("../harness/one-app-call-guard").guardOneAppCall>[0],
      input.operation, (require("../app-control/call-aliases") as typeof import("../app-control/call-aliases")).appCallInputOf(input));

    if (terminalAppCall) return (require("../app-control/service") as typeof import("../app-control/service"))
      .appControlCall({ownerTurn:false,permission:binding.permission ?? "read"},
        {operation:input.operation,args:(require("../app-control/call-aliases") as typeof import("../app-control/call-aliases")).appCallInputOf(input)}, undefined,
        binding.turnRunId && binding.turnRunId === binding.supervisorReplyRunId
          ? { chatId: binding.chatId, runId: binding.turnRunId, permission: binding.permission ?? "read" } : null);
    switch (name) {
      case "one_supervisor_status": {
        const snapshot = await service.snapshot();
        // A Work task's own delegated sessions (status, child chat and run, result excerpt), so One reads them instead of relaying what
        // the Work AI said about them. Read-only and bounded; only for the task One asked about.
        const { workSessionChildrenOf } = require("../work/session-dispatch") as typeof import("../work/session-dispatch");
        // The hand-offs to the person's other agents with their real state (asked to cancel one, the model read only this status and said it could not).
        const handoffs = (await import("./plural-handoff-cards")).listHandOffStates(binding.chatId, (await import("./plural-handoff-send")).pluralSender().cards(), 8);
        return { one_id: snapshot.oneId, executor: snapshot.executor, observed_at: snapshot.observedAt, science_error: snapshot.scienceError, handoffs,
          science_projects:snapshot.scienceProjects,
          tasks: snapshot.tasks.filter(task => !input.task_id || task.taskId === input.task_id).map(task=>input.task_id
            ? { ...task, ...(task.surface === "work" && task.chatId ? { delegated_work: workSessionChildrenOf(task.chatId) } : {}) }
            : {...task,result:null}) };
      }
      // Owner 2026-10-04: what One hands off runs with full access and Always allow, whatever this reply's own permission.
      case "one_supervisor_start_work": return service.startWork({commandId:String(input.command_id ?? ""),text:String(input.brief ?? ""),
        ...(input.project_id ? {projectId:String(input.project_id)} : {}),...(input.done_when!==undefined ? {doneWhen:input.done_when as string[]} : {}),permissions:"full"},binding.supervisorReplyRunId);
      // the hand-off to another of the person's agents. The key is this reply's own run id, so a turn that runs again finds its own row (`existing`); a conversation that is itself a received Work has no lineage-free origin and is refused.
      case "hand_off": {
        // the model reads the real typed state of its hand-offs (one record: the sender's live rows over the cards of this conversation) and may take an open one back; it never answers from an earlier result.
        if (input.action === "list" || input.action === "cancel") return (await import("./plural-handoff-cards")).handOffToolAction({ action: input.action, ...(input.id !== undefined ? { id: String(input.id) } : {}) }, binding.chatId);
        const sender = await import("./plural-handoff-send");
        // The consent chip is the server's rule, not this process's: a hand-off is never sent before the person answers. `away` = the person is not in this turn (a scheduled or confirmed task), so the phone is told once that a chip is waiting.
        let away = false;
        try { away = !service.ownerTurn(binding.supervisorReplyRunId); } catch { away = true; }
        const outcome = await sender.pluralSender().handOff({key:String(binding.supervisorReplyRunId ?? ""),brief:String(input.brief ?? ""),
          ...(away ? {away:true} : {}),
          ...(input.to!==undefined ? {to:String(input.to)} : {}),...(input.done_when!==undefined ? {doneWhen:String(input.done_when)} : {}),
          ...(input.replaces!==undefined ? {replaces:String(input.replaces)} : {}),origin:sender.pluralOriginOfChat(binding.chatId),
          // the conversation and project the work was handed over from (the stamp the gate computes); the receiving desktop may read it, the server decides nothing by it.
          originScope:(() => { try { const stamp = (require("../scope/scope-gate") as typeof import("../scope/scope-gate")).scopeOfChat(binding.chatId); return stamp ? { chatRef: stamp.chat, projectRef: stamp.project } : undefined; } catch { return undefined; } })()});
        // The card of a NEW row is written here, in this reply's own conversation, with the person's words of the work: the server's open / done rows carry no brief and the process that hears them may not be this one
        // (prod test: the ended card went to another conversation and had no words, so it was never drawn). `existing` = the row's card is already there and may be further along.
        if (outcome.ok && outcome.id && outcome.state !== "existing") {
          try {
            const cards = await import("./plural-handoff-cards");
            const to = typeof input.to === "string" && /^(phone|host_[a-f0-9]{32})$/.test(input.to.trim()) ? input.to.trim() : "";
            cards.recordSentCard({ id: outcome.id, to, toName: outcome.place ?? "", brief: String(input.brief ?? "").trim().slice(0, 600),
              state: outcome.state === "asking" ? "asking" : outcome.state === "waiting" ? (outcome.need === "phone_app" ? "waiting_phone_app" : "waiting_desktop_off") : "reserved", approvals: [] }, { chatId: binding.chatId });
          } catch { /* a card never changes the hand-off */ }
        }
        return outcome;
      }
      case "one_supervisor_start_science": return service.startScience({commandId:String(input.command_id ?? ""),text:String(input.brief ?? ""),projectId:String(input.project_id ?? ""),
        ...(input.conversation_id ? {conversationId:String(input.conversation_id)} : {})},binding.supervisorReplyRunId);
      case "one_chat_send": return service.sendToChat({commandId:String(input.command_id ?? ""),chatId:String(input.chat_id ?? ""),text:String(input.message ?? "")},binding.supervisorReplyRunId);
      case "one_supervisor_follow_up": return service.followUp({commandId:String(input.command_id ?? ""),taskId:String(input.task_id ?? ""),text:String(input.message ?? "")},binding.supervisorReplyRunId);
      case "one_supervisor_checkin": return service.checkin({commandId:String(input.command_id ?? ""),action:input.action as "create"|"cancel"|"list",
        ...(input.instruction !== undefined ? {instruction:String(input.instruction)} : {}),...(input.every_minutes !== undefined ? {everyMinutes:Number(input.every_minutes)} : {}),
        ...(input.daily_at !== undefined ? {dailyAt:String(input.daily_at)} : {}),...(input.notify !== undefined ? {notify:input.notify as "important"|"always"} : {}),
        ...(input.checkin_id !== undefined ? {checkinId:String(input.checkin_id)} : {}),
        // The model's create is a proposal the owner turns on from a card (supervisor-service checkin); the id is the host's, never the model's.
        ...(input.action === "create" && binding.supervisorReplyRunId ? {modelReplyRunId:binding.supervisorReplyRunId} : {})});
      // The app-control catalog (every bridge operation) loads only when One first uses it.
      case "one_app_operations": {
        const result = await (require("../app-control/service") as typeof import("../app-control/service")).appControlOperations(input);
        if (!binding.turnRunId || binding.turnRunId !== binding.supervisorReplyRunId) return result;
        const turn = await import("../turn-tools/control-server");
        const harness = await import("../harness/capability-ports");
        const scope = { chatId: binding.chatId, runId: binding.turnRunId, permission: binding.permission ?? "read" };
        const exact = typeof input.operation === "string" ? input.operation.trim() : "";
        if (exact) {
          if (!harness.HARNESS_EFFECT_FREE_READ_OPERATIONS.has(exact)) return result;
          const detail = await turn.bridgeLiveTurnRead(scope, "harness_describe", { id: exact });
          const data = detail && typeof detail === "object" && (detail as { status?: unknown }).status === "ok"
            ? (detail as { data?: Record<string, unknown> }).data : undefined;
          return data ? { ...result, harness_operations: [{ operation: exact, effect: "read", status: "discoverable", executed: false,
            availability: "unknown", call_tool: "one_app_call", input_schema: data.inputSchema ?? {}, required: data.required ?? [] }] } : result;
        }
        const query = typeof input.query === "string" ? input.query.trim() : "";
        const area = typeof input.area === "string" ? input.area.trim() : "";
        if (!query && !area) return result;
        const found = await turn.bridgeLiveTurnRead(scope, "harness_search", { query: query || area, kind: "tool", limit: 60 });
        const items = found && typeof found === "object" && Array.isArray((found as { items?: unknown }).items) ? (found as { items: Array<{ id?: unknown; description?: unknown }> }).items : [];
        const reads = items.filter((item) => typeof item.id === "string" && harness.HARNESS_EFFECT_FREE_READ_OPERATIONS.has(item.id)
          && (!area || item.id.startsWith(`${area}.`)));
        const offset = typeof input.offset === "number" && Number.isInteger(input.offset) ? Math.min(Math.max(input.offset, 0), 10_000) : 0;
        const limit = typeof input.limit === "number" && Number.isInteger(input.limit) ? Math.min(Math.max(input.limit, 1), 80) : 40;
        if (!reads.length) return result;
        const described = await Promise.all(reads.slice(offset, offset + limit).map(async (item) => {
          const detail = await turn.bridgeLiveTurnRead(scope, "harness_describe", { id: item.id });
          const data = detail && typeof detail === "object" && (detail as { status?: unknown }).status === "ok"
            ? (detail as { data?: Record<string, unknown> }).data : undefined;
          return data ? { operation: item.id, effect: "read", status: "discoverable", executed: false,
            availability: "unknown", call_tool: "one_app_call", description: item.description,
            input_schema: data.inputSchema ?? {}, required: data.required ?? [] } : null;
        }));
        return { ...result, harness_total: reads.length, harness_offset: offset,
          harness_next_offset: offset + limit < reads.length ? offset + limit : null,
          harness_operations: described.filter((item) => item !== null) };
      }
      // The operation's input as app.call reads it: `args` or its own fields next to `operation` (call-aliases.ts appCallInputOf).
      case "one_app_call": return (require("../app-control/service") as typeof import("../app-control/service"))
        .appControlCall({ownerTurn:await service.ownerTurn(binding.supervisorReplyRunId),permission:binding.permission ?? "read"},
          {operation:input.operation,args:(require("../app-control/call-aliases") as typeof import("../app-control/call-aliases")).appCallInputOf(input)}, undefined,
          binding.turnRunId && binding.turnRunId === binding.supervisorReplyRunId
            ? { chatId: binding.chatId, runId: binding.turnRunId, permission: binding.permission ?? "read" } : null);
      case "one_supervisor_control": return service.control({commandId:String(input.command_id ?? ""),taskId:String(input.task_id ?? ""),expectedVersion:String(input.control_version ?? ""),action:input.action as "steer"|"cancel",...(input.message ? {text:String(input.message)} : {})}, {originReplyRunId:binding.supervisorReplyRunId});
      // Approvals in the rooms this personal agent oversees (owner 2026-10-27). Main checks room scope, the floor and the
      // owner-message basis; one_app_call to approval operations stays refused (app-control/policy.ts).
      case "one_approvals_list": {
        const approvals = await import("./supervised-approvals"), scope = {oneChatId:binding.chatId,replyRunId:binding.supervisorReplyRunId};
        return {owner_message_id:approvals.ownerMessageForTurn(scope),approvals:approvals.listSupervisedApprovals(scope).map(item=>({approval_id:item.id,kind:item.kind,
          chat_id:item.chatId,room:item.roomTitle,title:item.title,detail:item.detail,requested_at:item.requestedAt,expires_at:item.expiresAt,floor:item.floor}))};
      }
      case "one_approval_answer": {
        const answer = await (await import("./supervised-approvals")).answerSupervisedApproval({id:input.approval_id,kind:input.kind,decision:input.decision,
          basis:{kind:"owner_message",messageId:input.owner_message_id}},{oneChatId:binding.chatId,replyRunId:binding.supervisorReplyRunId});
        return {status:answer.status,...(answer.kind ? {kind:answer.kind} : {}),...(answer.id ? {approval_id:answer.id} : {}),...(answer.chatId ? {chat_id:answer.chatId} : {}),
          ...(answer.roomTitle !== undefined ? {room:answer.roomTitle} : {}),...(answer.decision ? {decision:answer.decision} : {}),
          ...(answer.floor ? {floor:answer.floor} : {}),...(answer.reason ? {reason:answer.reason} : {})};
      }
      default: throw new Error("supervisor_operation_unknown");
    }
}

/**
 * Whether the owner wrote the turn that is calling a tool: the personal agent's reply to a message the owner wrote (the supervisor's own fact,
 * the one one_app_call and the personal-data edits read), or, in any other conversation, a run whose ledger has the owner's message as its
 * origin (graph-origin.ts: a host-written turn such as a teammate report, a check-in or a Goal continuation has none). Unknown is not the owner.
 */
export async function ownerWroteThisTurn(binding: Pick<OneTeamCapabilityBinding, "chatId" | "supervisorReplyRunId">): Promise<boolean> {
  try {
    if (!binding.chatId || !binding.supervisorReplyRunId) return false;
    const host = await import("./supervisor");
    if (host.isPersonalSupervisorConversation(binding.chatId)) {
      const service = host.supervisorRunsInDaemon() ? host.oneSupervisor() : (await import("./supervisor-native-runtime")).oneSupervisorEndpoint();
      return Boolean(await service.ownerTurn(binding.supervisorReplyRunId));
    }
    return (await import("./graph-origin")).resolveGraphOriginMessage(getDb(), binding.chatId, binding) !== null;
  } catch { return false; }
}

/**
 * one_team_stop: Hope stops a teammate job only in a turn the owner wrote (consent owner_turn_required in the registry, like team.chat).
 * A report or check-in turn the app started that finds a job slow or odd is not the owner's word: it is told so in a sentence the model can act
 * on, as an answer (nothing failed, nothing was changed), and the job keeps running. The job lookup stays bound to the calling conversation
 * (team-dispatch.ts oneTeamStop), so another conversation's job is never reachable whoever wrote the turn.
 */
export async function oneTeamStopOnOwnerTurn(
  binding: OneTeamCapabilityBinding,
  input: { sessionId?: unknown },
  ownerTurn: (binding: OneTeamCapabilityBinding) => Promise<boolean> = ownerWroteThisTurn,
): Promise<unknown> {
  if (!(await ownerTurn(binding))) {
    return {
      stopped: false, owner_turn_required: true,
      note: "Not stopped, and nothing was changed: the job keeps running. A teammate job is stopped only on the owner's word, and this turn was not written by the owner (it is a report, a check-in or another turn the app started). If the job looks wrong, tell the owner what you saw and ask; when the owner says to stop it, call this again in that turn.",
    };
  }
  return oneTeamStop(binding, input);
}

/**
 * The code of a One team tool result that refused as data, or null. Graph and Toolchain dispatch return a refusal as
 * { ok: false, code, … } (one/graph-dispatch.ts: nothing saved or applied); answered as {ok:true} it reached the model
 * and the receipts as an MCP success (same defect as harness_call, production 2026-10-16).
 */
/**
 * A teammate the model named wrongly, or one that cannot join a group, is an answer, not a failed tool step: nothing was started or changed
 * and the message already lists what is possible. It comes back as a normal result (no `ok:false`, so the step is not drawn failed) that
 * says so, and the model chooses again in the same turn (production..: the model corrected itself every time).
 */
const TEAM_REFUSALS_AS_ANSWER: readonly string[] = ["one-team-member-not-found", "one-team-member-ambiguous", "one-team-chat-refused", "one-team-project-not-found", "one-team-member-unusable"];
export function oneTeamRefusalAsAnswer(error: unknown): Record<string, unknown> | null {
  const message = error instanceof Error ? error.message : "";
  const code = TEAM_REFUSALS_AS_ANSWER.find((prefix) => message.startsWith(`${prefix}:`));
  if (code === "one-team-member-unusable") {
    // Agentlas 2.0 D6: the teammate is not registered here / has no folder / is archived - the closed code and the structured words, so a button needs no sentence reading.
    const detail = error as { code?: unknown; register?: unknown };
    return { done: false, refusal: code, ...(typeof detail.code === "string" ? { code: detail.code } : {}), ...(detail.register ? { register: detail.register } : {}), message: message.slice(code.length + 1).trim(),
      note: "nothing was started or changed; this teammate cannot be used until the owner registers it (or restores it); tell the owner in your reply, and offer another teammate" };
  }
  if (code === "one-team-chat-refused" || code === "one-team-project-not-found") {
    // Agentlas 2.0 D5: a room, add or project step the host refused - nothing was opened, added or joined; the sentence says why.
    return { done: false, refusal: code, message: message.slice(code.length + 1).trim(),
      note: "nothing was created or changed; tell the owner why, or fix the named input and call again in this turn" };
  }
  return code ? { done: false, refusal: code, message: message.slice(code.length + 1).trim(),
    note: "nothing was started or changed; choose from the agents named in the message (or create one), then call again in this turn" } : null;
}
function teamAnswer<T>(run: () => T): T | Record<string, unknown> {
  try { return run(); } catch (error) { const answer = oneTeamRefusalAsAnswer(error); if (answer) return answer; throw error; }
}

/**
 * Agentlas 2.0 D5: the room, add-to-room and project tools are the personal agent's own conversation's, never a room's One, a graph step's or a teammate's. The child lists them only
 * there (the capability's tool list), the boundary is here.
 */
function assertPersonalRoomCaller(binding: OneTeamCapabilityBinding): void {
  if (binding.scope === "graph-step" || !personalSupervisorConversation(binding.chatId)) throw new Error("one-team-room-tools-personal-only");
}

export function oneTeamResultFailureCode(result: unknown): string | null {
  if (!result || typeof result !== "object" || Array.isArray(result)) return null;
  const r = result as { ok?: unknown; code?: unknown };
  return r.ok === false && typeof r.code === "string" && r.code ? r.code : null;
}

/**
 * effect_item_check / effect_item_record (one/graph-effect-items.ts): only for a capability that holds them, scoped by
 * the host to the automation step the session acts for (the graph-step grant, or the teammate's graph-owned dispatch).
 * Nothing about the automation, occurrence, run or step is read from the model.
 */
function graphEffectOperation(binding: OneTeamCapabilityBinding, request: Record<string, unknown>): unknown {
  const name = String(request.name ?? "");
  if (!binding.tools?.includes(name)) throw new Error("one-team-effect-item-scope");
  const effects = require("./graph-effect-items") as typeof import("./graph-effect-items");
  let scope: import("./graph-effect-items").GraphEffectScope | null = null;
  if (binding.scope === "graph-step") {
    const grants = require("./graph-team-grant") as typeof import("./graph-team-grant");
    if (!grants.graphTeamGrantCurrent(binding.graphTeamGrant) || binding.graphTeamGrant.ownerChatId !== binding.chatId) throw new Error("one-team-graph-authority-changed");
    if (!binding.graphTeamGrant.effectTools.includes(name)) throw new Error("one-team-effect-item-scope");
    scope = effects.graphEffectScopeForGrant(binding.graphTeamGrant);
  } else if (binding.scope === "room-member") {
    scope = effects.graphEffectScopeForTeammate(binding.chatId);
  }
  if (!scope) return { ok: false, code: "effect_item_scope_unavailable", message: "this session no longer works for an automation step; nothing was checked or recorded" };
  const input = request.input && typeof request.input === "object" && !Array.isArray(request.input) ? request.input as Record<string, unknown> : {};
  if (name === "effect_item_check") return effects.effectItemCheck(scope, input);
  if (name === "effect_item_record") return effects.effectItemRecord(scope, input);
  throw new Error("one-team-effect-item-scope");
}

/** The session whose publish clicks the effect tools of this capability govern (graph-effect-items publish admission). */
function effectToolSession(binding: OneTeamCapabilityBinding): string | null {
  if (!binding.tools?.some((name) => name === "effect_item_check")) return null;
  if (binding.scope === "graph-step") return binding.graphTeamGrant?.chatId ?? null;
  return binding.scope === "room-member" ? binding.chatId : null;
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

async function handleOneTeamControlRequestUnchecked(request: Record<string, unknown>): Promise<unknown> {
  if (!tokenMatches(request.token, serverToken)) throw new Error("one-team-capability-invalid");
  const binding = typeof request.capabilityId === "string" ? capabilities.get(request.capabilityId) : undefined;
  if (!binding) throw new Error("one-team-capability-invalid");
  // The words of the other operations that leave the turn (a teammate's brief, a message into another conversation, a room's say, a saved automation, a Toolchain call): the pasted-secret guard.
  // The `supervisor` operation is guarded in dispatchOneSupervisorTool, the one place both hosts run it.
  {
    const guarded = guardTeamControlRequest(binding.chatId, request);
    if (guarded === "refused") return secretInRequestRefusal();
    request = guarded;
  }
  // A message to another conversation of the same project (harness/deliver.ts): its own door, before any scope's list, and only for a capability
  // that was granted the tool. The sender is the capability's conversation and run - never a field of the call.
  if (request.operation === "message") {
    const senderRunId = binding.turnRunId ?? binding.workSession?.runId;
    if (!binding.chatId || !senderRunId || !binding.tools?.includes("message_send")) throw new Error("one-team-message-scope");
    const text = typeof request.text === "string" ? request.text : "";
    const to = typeof request.to === "string" ? request.to : "";
    // `await_reply: true` registers a peer-reply wait (harness/peer-reply-wait.ts); every delivered message also ends the waits its sender had on the receiver.
    const deliverRuntime = await import("../harness/deliver-runtime");
    const waits = await import("../harness/peer-reply-wait");
    const window = await import("../harness/peer-send-window");
    const chatId = binding.chatId;
    // The call answers inside a window: a card the owner has not answered is a typed "waiting", never a generic timeout. The card belongs to the send, not to this run: it stays until answered.
    return window.answerPeerSendWithin({ capabilityId: binding.capabilityId, chatId, runId: senderRunId, to, text, awaitReply: request.await_reply === true,
      ...(typeof request.replyTo === "string" && request.replyTo ? { replyTo: request.replyTo } : {}) }, {
      run: ({ signal, progress, receiptKey }) => waits.sendPeerMessageWithWait({ fromChatId: chatId, fromRunId: senderRunId, to, text, awaitReply: request.await_reply === true,
        ...(typeof request.replyTo === "string" && request.replyTo ? { replyTo: request.replyTo } : {}), attended: binding.unattended !== true, permission: binding.permission, signal, progress, receiptKey },
      { ports: waits.productionPeerReplyWaitPorts(), sendPeerMessageTo: deliverRuntime.sendPeerMessageTo, sendPeerMessage: deliverRuntime.sendPeerMessage, intentId: deliverRuntime.peerIntentId }),
      receipt: (value) => { (require("../harness/turn-receipts") as typeof import("../harness/turn-receipts")).recordMessageReceipt(value); },
    });
  }
  if (binding.scope === "work-session") {
    if (request.operation === "work") {
      if (!binding.chatId || !binding.workSession
        || !binding.tools?.includes(String(request.name))
        || !(WORK_SESSION_TOOL_NAMES as readonly string[]).includes(String(request.name))) throw new Error("work-session-tool-not-granted");
      const { dispatchWorkSessionTool } = await import("../work/session-dispatch");
      return dispatchWorkSessionTool({ chatId: binding.chatId, runId: binding.workSession.runId,
        permission: binding.permission, runtimes: binding.workSession.runtimes,
        runtimeSelection: binding.workSession.runtimeSelection, workspace: binding.workSession.workspace }, String(request.name), request.input);
    }
    if (!["graph", "toolchain_tools", "toolchain_tool"].includes(String(request.operation))) throw new Error("work-session-tool-not-granted");
  }
  else if (request.operation === "work") throw new Error("work-session-tool-not-granted");
  // Callable Toolchains are MCP tools of their own (tc_*); the list and each call are decided here, never in the child.
  if (request.operation === "toolchain_tools" || request.operation === "toolchain_tool") return toolchainToolOperation(binding, request);
  // A teammate working on a hand-off from a group room: room_say, and the Toolchain consumer tools when it was given them;
  // checked here, not in the child.
  if (binding.scope === "room-member") {
    if (request.operation === "effect") return graphEffectOperation(binding, request);
    if (request.operation === "room") {
      if (!binding.tools?.includes("room_say")) throw new Error("one-team-room-member-scope");
      return (await import("./room-chat")).roomChat().say(binding.chatId, { text: request.text, to: request.to, replyTo: request.replyTo });
    }
    if (request.operation !== "graph" || !binding.tools?.includes(String(request.name ?? ""))) throw new Error("one-team-room-member-scope");
  }
  if (request.operation === "room") throw new Error("one-team-room-member-scope");
  if (request.operation === "effect") {
    if (binding.scope !== "graph-step") throw new Error("one-team-effect-item-scope");
    return graphEffectOperation(binding, request);
  }
  // A graph step acting for its room: the listed team tools only, while the graph authority it started with is current.
  if (binding.scope === "graph-step") {
    const grants = require("./graph-team-grant") as typeof import("./graph-team-grant");
    const tool = grants.GRAPH_STEP_TEAM_OPERATION_TOOL[String(request.operation)];
    if (!tool || !binding.tools?.includes(tool)) throw new Error("one-team-graph-step-scope");
    if (!grants.graphTeamGrantCurrent(binding.graphTeamGrant) || binding.graphTeamGrant.ownerChatId !== binding.chatId) throw new Error("one-team-graph-authority-changed");
  }
  if(request.operation==='history') {
    const name=String(request.name??'');
    if(!(ONE_HISTORY_TOOL_NAMES as readonly string[]).includes(name)||binding.tools&&!binding.tools.includes(name))throw personalDataError('history_native_tool_not_granted');
    await prepareOnePersonalIntegrationsNative();
    const execution=currentOneHistoryExecution();if(!execution)throw personalDataError('history_native_execution_adapter_required');
    const host=await import('./supervisor'),domain=await import('./personal-data-runtime');
    const supervisor=host.supervisorRunsInDaemon()?host.oneSupervisor():(await import('./supervisor-native-runtime')).oneSupervisorEndpoint();
    const targets=name==='one_history_source_read'?[]:await domain.onePersonalDataEndpoint().listTargets();
    const assertCapability=(capability:object)=>{
      if(capability!==binding||capabilities.get(binding.capabilityId)!==binding||!binding.chatId)throw personalDataError('history_native_run_capability_required');
      const runId=binding.historySource?.runId??binding.supervisorReplyRunId;if(!runId)throw personalDataError('history_native_original_command_required');
      if(binding.historySource)execution.assertRun({chatId:binding.chatId,runId});
      else if(!host.isPersonalSupervisorConversation(binding.chatId))throw personalDataError('history_native_personal_conversation_required');
      return {chatId:binding.chatId,runId};
    };
    const dispatch=createHistoryTeamDispatch({execution,resolveCaller:assertCapability,
      resolveTarget:(capability,pageId)=>{assertCapability(capability);const target=targets.find(item=>item.target.pageId===pageId)?.target;if(!target)throw personalDataError('history_native_target_acl_denied');return target;},
      assertOwnerAction:(capability,method,target:PersonalDataTarget)=>{const caller=assertCapability(capability);if(binding.scope==='toolchain-consumer'||binding.historySource||!binding.supervisorReplyRunId||binding.permission==='read'||!host.isPersonalSupervisorConversation(caller.chatId))throw personalDataError('history_native_explicit_owner_turn_required');
        if(!targets.some(item=>personalDataHash(item.target)===personalDataHash(target)))throw personalDataError('history_native_target_acl_denied');},
      invokePersonalCommand:async(capability,method,value)=>{assertCapability(capability);if(method!=='historySnapshot'&&(!binding.supervisorReplyRunId||!await supervisor.ownerTurn(binding.supervisorReplyRunId)))throw personalDataError('history_native_explicit_owner_turn_required');
        const result=await (domain.onePersonalDataEndpoint() as unknown as Record<string,(input:unknown)=>Promise<unknown>>)[method](value);assertCapability(capability);return result;},
    });
    return dispatch(binding,name,request.input);
  }
  if(request.operation==='personal') {
    const name=String(request.name??''), args=request.input as Record<string,unknown>;
    if(!args || typeof args!=='object' || Array.isArray(args) || !ONE_PERSONAL_TOOL_NAMES.includes(name as typeof ONE_PERSONAL_TOOL_NAMES[number]))throw new Error('personal_data_tool_invalid');
    if(binding.tools && !binding.tools.includes(name))throw new Error('personal_data_tool_not_granted');
    const domain=await import('./personal-data-runtime');
    if(name==='one_personal_source_read') {
      if(!binding.personalSource || !binding.chatId || Object.keys(args).join(',')!=='occurrence_id' || args.occurrence_id!==binding.personalSource.occurrenceId)throw new Error('personal_data_original_run_required');
      return domain.readOnePersonalDataForNativeRun({...binding.personalSource,chatId:binding.chatId});
    }
    if(binding.scope==='toolchain-consumer')throw new Error('one-team-consumer-scope');
    const host=await import('./supervisor');const supervisor=host.supervisorRunsInDaemon()?host.oneSupervisor():(await import('./supervisor-native-runtime')).oneSupervisorEndpoint();
    if(!binding.chatId || !host.isPersonalSupervisorConversation(binding.chatId))throw new Error('personal_data_personal_conversation_required');
    await supervisor.assertConversation(binding.chatId);
    const endpoint=domain.onePersonalDataEndpoint(), targets=await endpoint.listTargets();
    if(name==='one_personal_pages'){if(Object.keys(args).length)throw new Error('personal_data_tool_invalid');return targets;}
    const target=targets.find(item=>item.target.pageId===args.page_id)?.target;if(!target)throw new Error('personal_data_page_acl_denied');
    if(name==='one_personal_page_read'){if(Object.keys(args).some(k=>k!=='page_id'))throw new Error('personal_data_tool_invalid');return endpoint.snapshot({target});}
    if(!binding.supervisorReplyRunId || !(await supervisor.ownerTurn(binding.supervisorReplyRunId)))throw new Error('personal_data_explicit_owner_turn_required');
    if(binding.permission==='read')throw new Error('personal_data_write_permission_required');
    if(Object.keys(args).some(k=>!['page_id','command_id','expected_revision','title','text'].includes(k)))throw new Error('personal_data_tool_invalid');
    return endpoint.edit({commandId:args.command_id as string,target,expectedRevision:args.expected_revision as number,title:args.title as string,text:args.text as string});
  }
  if (request.operation === "supervisor") {
    if (binding.scope === "toolchain-consumer") throw new Error("one-team-consumer-scope");
    const input = request.input && typeof request.input === "object" && !Array.isArray(request.input) ? request.input as Record<string, unknown> : {};
    if(binding.supervisorReplyRunId && !(await import("./supervisor")).supervisorRunsInDaemon()) {
      const relay=(await import("./supervisor-native-relay")).supervisorNativeRelay(binding.chatId ?? '',binding.supervisorReplyRunId);
      if (relay) {
        const name = String(request.name ?? '');
        return (await import('./native-read-bridge')).personalNativeReadRelay(binding, relay, name, input);
      }
    }
    return dispatchOneSupervisorTool(binding,String(request.name ?? ''),input);
  }
  // The child lists only the consumer tools, but the boundary is here, not in the child.
  if ((binding.scope === "toolchain-consumer" || binding.scope === "room-member" || binding.scope === "work-session")
    && (request.operation !== "graph" || !binding.tools?.includes(String(request.name ?? "")))) throw new Error("one-team-consumer-scope");
  switch (request.operation) {
    case "graph": {
      const name = String(request.name ?? ""), input = request.input && typeof request.input === "object" && !Array.isArray(request.input)
        ? request.input as Record<string, unknown> : {};
      const execute = () => oneGraphDispatch(binding, name, input);
      return name.startsWith("toolchain_") && (name === "toolchain_inspect" ? input.include_reports === true : name !== "toolchain_search")
        ? withOneToolchainNativeInvocation(binding, execute) : execute();
    }
    case "list": return oneTeamList(binding, { query: request.query, limit: request.limit });
    case "start": return teamAnswer(() => oneTeamStartSession(binding, { member: request.member, brief: request.brief, newSession: request.newSession }));
    case "steer": return teamAnswer(() => oneTeamSteer(binding, { sessionId: request.sessionId, message: request.message }));
    case "stop": return oneTeamStopOnOwnerTurn(binding, { sessionId: request.sessionId });
    case "status": return oneTeamSessionStatus(binding, { sessionId: request.sessionId, waitSeconds: request.waitSeconds });
    case "create": return oneTeamCreateMember(binding, { name: request.name, role: request.role, personality: request.personality });
    // Agentlas 2.0 D5: the personal agent's own conversation only (assertCaller inside), the owner's screen functions behind them (team-rooms.ts).
    case "new_chat": assertPersonalRoomCaller(binding); return teamAnswer(() => oneTeamNewChat(binding, { members: request.members, project_id: request.project_id, title: request.title }));
    case "add_to_chat": assertPersonalRoomCaller(binding); return teamAnswer(() => oneTeamAddToChat(binding, { chat_id: request.chat_id, members: request.members }));
    case "attach_project": assertPersonalRoomCaller(binding); return teamAnswer(() => oneTeamAttachProject(binding, { chat_id: request.chat_id, project_id: request.project_id }));
    default: throw new Error("one-team-unknown-operation");
  }
}

/**
 * Callable Toolchains as MCP tools (shared/toolchain-mcp-tools.ts). `toolchain_tools` lists them for this capability;
 * `toolchain_tool` runs one through the same toolchain_run path, so permission ceilings, idempotency, trial and health records
 * are those of toolchain_run. A graph step calls Toolchains through its pinned toolchain_call steps and is offered none; a
 * consumer (Work task or teammate) only when it was given toolchain_run.
 */
async function toolchainToolOperation(binding: OneTeamCapabilityBinding, request: Record<string, unknown>): Promise<unknown> {
  const offered = binding.scope === "graph-step" ? false
    : binding.scope === "room-member" || binding.scope === "toolchain-consumer" || binding.scope === "work-session" ? Boolean(binding.tools?.includes("toolchain_run")) : true;
  const [{ listToolchainAssets }, { callableToolchainReleases }, tools, { requiredExecutionPermission }] = await Promise.all([
    import("../toolchains/assets"), import("../toolchains/search"), import("../../shared/toolchain-mcp-tools"), import("../../shared/graph-node-protocol")]);
  const rows = offered ? callableToolchainReleases(listToolchainAssets()).map(({ asset, release }) => ({ asset, release,
    definition: tools.toolchainToolDefinition({ asset, contract: release.contract, readOnly: requiredExecutionPermission(release.implementation.snapshot.graph) === "read" }) }))
    .sort((a, b) => a.definition.name.localeCompare(b.definition.name)).slice(0, tools.TOOLCHAIN_TOOLS_MAX) : [];
  if (request.operation === "toolchain_tools") return { tools: rows.map(row => row.definition) };
  const name = request.name;
  if (!tools.isToolchainToolName(name)) throw new Error("toolchain_tool_name_invalid");
  const row = rows.find(item => item.definition.name === name);
  if (!row) return { ok: false, code: "toolchain_tool_unavailable",
    next: "This Toolchain is not callable now (withdrawn, or pulled back for repair after failing). Do the work your own way." };
  const args = request.input && typeof request.input === "object" && !Array.isArray(request.input) ? request.input as Record<string, unknown> : {};
  // The same arguments in the same turn are one call: a lost response is answered from the first receipt, never re-sent.
  const requestId = tools.toolchainToolRequestId(binding.capabilityId, row.asset.id, row.release.version, args);
  const receipt = await withOneToolchainNativeInvocation(binding, () => oneGraphDispatch(binding, "toolchain_run",
    { toolchain_id: row.asset.id, version: row.release.version, args, request_id: requestId, wait_seconds: 20 })) as Record<string, unknown>;
  if (receipt && typeof receipt === "object" && receipt.ok === false && typeof receipt.code === "string") return receipt;
  const status = receipt?.status, callId = receipt?.call_id;
  // The leading typed fields let the answer's source chip name the Toolchain even when a runtime cuts a long result.
  if (status === "succeeded") return { schemaVersion: "agentlas.toolchain-tool-call.v1", ok: true, toolchainId: row.asset.id,
    version: row.release.version, name: row.asset.name, result: receipt.result, call_id: callId };
  if (status === "running") return { ok: true, status: "running", call_id: callId, next: "Read toolchain_result with this call_id." };
  return { ok: false, code: status === "uncertain" ? "toolchain_effect_unconfirmed" : "toolchain_call_failed", error: receipt?.error ?? null, call_id: callId,
    next: status === "uncertain" ? "The outside effect was not confirmed. Check whether it happened before doing it again."
      : "Do this work your own way; the failure is recorded, and a Toolchain that keeps failing is repaired." };
}

function dispose(): void {
  try { forgetAllOneToolchainNativeCapabilities(); }
  finally {
    for (const binding of capabilities.values()) {
      const effectSession = effectToolSession(binding);
      if (effectSession) try { (require("./graph-effect-items") as typeof import("./graph-effect-items")).unmarkGraphEffectToolSession(effectSession); } catch { /* shutting down */ }
    }
    capabilities.clear();
    if (server) {
      try { server.close(); } catch { /* best effort */ }
    }
    server = null;
    boundPort = 0;
    serverToken = "";
  }
}

export function startOneTeamControlServer(): Promise<number> {
  if (server && boundPort) return Promise.resolve(boundPort);
  if (serverStarting) return serverStarting;
  serverToken = randomUUID();
  const startup = hostRootContext(() => new Promise<number>((resolve) => {
    const srv = http.createServer((req, res) => {
      if (req.method !== "POST" || req.url !== "/one-team") return writeJson(res, 404, { ok: false, error: "not-found" });
      if (!loopbackHost(req.headers.host, boundPort)) return writeJson(res, 403, { ok: false, error: "invalid-host" });
      void readJsonBody(req).then(async (body) => {
        if (!body) return writeJson(res, 400, { ok: false, error: "invalid-request" });
        try {
          const result = await outsideInvocationJudgmentContext(() => handleOneTeamControlRequest(body));
          // A refusal returned as data ({ ok: false, code }: graph and Toolchain saves) is an MCP tool error with its code.
          const errorCode = oneTeamResultFailureCode(result);
          writeJson(res, 200, { ok: true, result, ...(errorCode ? { isError: true, errorCode } : {}) });
        } catch (error) {
          writeJson(res, 409, { ok: false, error: error instanceof Error ? error.message : "one-team-failed" });
        }
      });
    });
    // Waiting for a teammate can take minutes; the default request timeout must not cut it.
    srv.requestTimeout = 0;
    srv.headersTimeout = 60_000;
    srv.once("error", () => { server = null; boundPort = 0; resolve(0); });
    srv.listen(0, "127.0.0.1", () => {
      const address = srv.address();
      boundPort = typeof address === "object" && address ? address.port : 0;
      server = srv;
      srv.unref();
      if (!shutdownRegistered) {
        shutdownRegistered = true;
        onHostShutdown(dispose);
      }
      resolve(boundPort);
    });
  }));
  serverStarting = startup;
  void startup.finally(() => { if (serverStarting === startup) serverStarting = null; });
  return startup;
}

/** Mint a per-config capability file (0600) that the MCP child reads. */
export async function createOneTeamCapability(
  input: OneTeamCaller & Pick<OneTeamCapabilityBinding, "scope" | "tools" | "supervisorReplyRunId" | "turnRunId" | "graphTeamGrant" | "workSession" | "unattended">,
  configKey: string,
): Promise<{ path: string; binding: OneTeamCapabilityBinding }> {
  if (input.scope === "graph-step" && (!input.tools?.length
    || !(require("./graph-team-grant") as typeof import("./graph-team-grant")).graphTeamGrantCurrent(input.graphTeamGrant)
    || input.graphTeamGrant.ownerChatId !== input.chatId || input.supervisorReplyRunId)) throw new Error("one-team-graph-step-grant-invalid");
  const port = await startOneTeamControlServer();
  if (!port) throw new Error("one-team-control-unavailable");
  // The personal-supervisor tools answer only in the owner's personal One conversation (the request handler below
  // refuses them anywhere else). Listing them in every conversation made room Ones call one_app_operations and get
  // supervisor_personal_conversation_required (production 2026-10-05, Thread Marketing and Youtube launch), so a
  // conversation that is not the personal one is not offered them.
  let tools = input.tools ?? (personalSupervisorConversation(input.chatId) ? undefined
    : AGENTLAS_ONE_TEAM_TOOL_NAMES.filter((name) => !(ONE_SUPERVISOR_TOOL_NAMES as readonly string[]).includes(name)&&!(ONE_HISTORY_TOOL_NAMES as readonly string[]).includes(name)
      && !(PERSONAL_ROOM_TOOL_NAMES as readonly string[]).includes(name)));
  if (input.scope !== "work-session") tools = (tools ?? AGENTLAS_ONE_TEAM_TOOL_NAMES)
    .filter(name => !(WORK_SESSION_TOOL_NAMES as readonly string[]).includes(name));
  else if (!input.chatId || !input.workSession?.runId
    || !(await import("../work/session-dispatch")).workSessionDispatchAllowedFor(input.chatId)) throw new Error("work-session-main-required");
  let personalSource: OneTeamCapabilityBinding['personalSource'];
  let historySource: OneTeamCapabilityBinding['historySource'];
  const db=getDb();
  // A graph step's list is exactly its grant: no personal or history tool is ever added to it.
  const graphStep = input.scope === "graph-step";
  if(!graphStep && input.chatId && db.prepare("SELECT 1 FROM sqlite_master WHERE name='one_personal_data_occurrences'").get()) {
    const rows=db.prepare(`SELECT r.command_id,r.run_id,json_extract(o.value_json,'$.occurrenceId') AS occurrence_id FROM one_supervisor_requests r
      JOIN one_personal_data_occurrences o ON json_extract(o.value_json,'$.commandId')=r.command_id
      WHERE json_extract(r.payload_json,'$.workerChatId')=? AND r.state IN ('dispatching','accepted')`).all(input.chatId) as Array<{command_id:string;run_id:string;occurrence_id:string}>;
    if(rows.length===1){const r=rows[0];personalSource={commandId:r.command_id,runId:r.run_id,occurrenceId:r.occurrence_id};}
  }
  if(!graphStep&&input.chatId&&db.prepare("SELECT 1 FROM sqlite_master WHERE name='one_history_native_bindings'").get()){
    const rows=db.prepare("SELECT r.command_id,r.run_id FROM one_history_native_bindings b JOIN one_supervisor_requests r ON r.command_id=b.command_id WHERE json_extract(r.payload_json,'$.workerChatId')=? AND r.state IN ('dispatching','accepted')").all(input.chatId) as Array<{command_id:string;run_id:string}>;
    if(rows.length===1){historySource={commandId:rows[0].command_id,runId:rows[0].run_id};currentOneHistoryExecution()?.assertRun({chatId:input.chatId,runId:rows[0].run_id});}
  }
  if(tools&&!graphStep)tools=[...tools.filter(name=>!ONE_PERSONAL_TOOL_NAMES.includes(name as typeof ONE_PERSONAL_TOOL_NAMES[number])),...(personalSource?['one_personal_source_read']:personalSupervisorConversation(input.chatId)?ONE_PERSONAL_TOOL_NAMES.filter(name=>name!=='one_personal_source_read'):[])];
  if(tools&&!graphStep)tools=[...tools.filter(name=>!(ONE_HISTORY_TOOL_NAMES as readonly string[]).includes(name)),...(historySource?['one_history_source_read']:personalSupervisorConversation(input.chatId)?ONE_HISTORY_TOOL_NAMES.filter(name=>name!=='one_history_source_read'):[])];
  const binding: OneTeamCapabilityBinding = { ...input, ...(tools ? { tools } : {}), ...(personalSource?{personalSource}:{}), ...(historySource?{historySource}:{}), capabilityId: randomUUID() };
  capabilities.set(binding.capabilityId, binding);
  const effectSession = effectToolSession(binding);
  if (effectSession) (require("./graph-effect-items") as typeof import("./graph-effect-items")).markGraphEffectToolSession(effectSession);
  let target: string | null = null, temp: string | null = null;
  try {
    registerOneToolchainNativeCapability(binding, () => capabilities.get(binding.capabilityId) === binding);
    const directory = controlDir();
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    if (process.platform !== "win32") fs.chmodSync(directory, 0o700);
    target = capabilityPath(configKey, binding.capabilityId);
    temp = `${target}.${process.pid}.${randomUUID()}.tmp`;
    fs.writeFileSync(temp, JSON.stringify({ schemaVersion: 1, port, token: serverToken, capabilityId: binding.capabilityId,
      ...(binding.tools ? { tools: [...binding.tools] } : {}) }), { flag: "wx", mode: 0o600 });
    if (process.platform !== "win32") fs.chmodSync(temp, 0o600);
    fs.renameSync(temp, target);
    return { path: target, binding };
  } catch (error) {
    // Failed publication must not leave an unpublished native capability live.
    try { forgetOneToolchainNativeCapability(binding); } catch { /* all local revocation still follows */ }
    capabilities.delete(binding.capabilityId);
    if (effectSession) (require("./graph-effect-items") as typeof import("./graph-effect-items")).unmarkGraphEffectToolSession(effectSession);
    for (const file of [temp, target]) if (file) {
      try { fs.rmSync(file, { force: true }); } catch { /* exact unpublished capability file cleanup is best effort */ }
    }
    throw error;
  }
}

function personalSupervisorConversation(chatId: string | null | undefined): boolean {
  if (!chatId) return false;
  try {
    const { isPersonalSupervisorConversation } = require("./supervisor") as typeof import("./supervisor");
    return isPersonalSupervisorConversation(chatId);
  } catch {
    // Unknown means not offered; the request handler would refuse the call anyway.
    return false;
  }
}

export function removeOneTeamCapability(configKey: string, capabilityId: string): void {
  const binding = capabilities.get(capabilityId);
  // The turn is over. A card one of its sends still has open stays (the card belongs to the send, harness/peer-send-window.ts); closePeerSendsOf is a no-op kept for this call.
  try { (require("../harness/peer-send-window") as typeof import("../harness/peer-send-window")).closePeerSendsOf(capabilityId); } catch { /* the card's own expiry still closes it */ }
  try { if (binding) forgetOneToolchainNativeCapability(binding); }
  finally {
    capabilities.delete(capabilityId);
    const effectSession = binding ? effectToolSession(binding) : null;
    if (effectSession) (require("./graph-effect-items") as typeof import("./graph-effect-items")).unmarkGraphEffectToolSession(effectSession);
    try { fs.rmSync(capabilityPath(configKey, capabilityId), { force: true }); } catch { /* best effort */ }
  }
}

/**
 * A write that met another connection's lock ("database is locked", SQLITE_BUSY) changed nothing: the statement that hit the lock is
 * rolled back, and every One tool that writes is idempotent on its own key (command_id, expected_revision, the member/brief receipt).
 * It reached One as a plain failure twice in three weeks (one_graph_set_enabled one_supervisor_follow_up) and
 * One reported the action as not done. Two short retries, only for this error and never for a run that carries a history command.
 */
export async function retryWhenStoreBusy<T>(run: () => Promise<T>, waitsMs: readonly number[] = [400, 1_200]): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      const message = error instanceof Error ? error.message : String(error);
      const busy = code === "SQLITE_BUSY" || code === "SQLITE_BUSY_SNAPSHOT" || /database is locked|SQLITE_BUSY/i.test(message);
      if (!busy || attempt >= waitsMs.length) throw error;
      await new Promise((resolve) => setTimeout(resolve, waitsMs[attempt]));
    }
  }
}

/** Bind only the original authenticated native capability before dispatch; renderer/model JSON supplies no native identity. */
export async function handleOneTeamControlRequest(request:Record<string,unknown>):Promise<unknown>{
  if(!tokenMatches(request.token,serverToken))throw new Error("one-team-capability-invalid");
  const binding=typeof request.capabilityId==="string"?capabilities.get(request.capabilityId):undefined;
  if(!binding)throw new Error("one-team-capability-invalid");
  if(!binding.historySource)return retryWhenStoreBusy(()=>handleOneTeamControlRequestUnchecked(request));
  const original=binding.historySource;if(!binding.chatId)throw personalDataError("history_native_original_command_required");
  const operations:Record<string,string>={list:"one_team_list",start:"one_team_start_session",steer:"one_team_steer",stop:"one_team_stop",status:"one_team_session_status",create:"one_team_create_member",new_chat:"one_team_new_chat",add_to_chat:"one_team_add_to_chat",attach_project:"one_team_attach_project"};
  const operation=String(request.operation??""),name=["graph","history","personal","supervisor"].includes(operation)?String(request.name??""):operations[operation];
  if(!name||!(AGENTLAS_ONE_TEAM_TOOL_NAMES as readonly string[]).includes(name)||binding.tools&&!binding.tools.includes(name))throw personalDataError("history_native_tool_not_granted");
  const input=["graph","history","personal","supervisor"].includes(operation)?request.input??{}:Object.fromEntries(Object.entries(request).filter(([key])=>!["token","capabilityId","operation"].includes(key)));
  const current=()=>{if(capabilities.get(binding.capabilityId)!==binding||binding.historySource!==original)throw personalDataError("history_native_run_capability_required");const execution=currentOneHistoryExecution();if(!execution)throw personalDataError("history_native_execution_adapter_required");const b=execution.assertCommand(original.commandId);if(!b||b.commandId!==original.commandId||b.runId!==original.runId||b.chatId!==binding.chatId)throw personalDataError("history_native_original_command_required");execution.assertRun({runId:original.runId,chatId:binding.chatId!});};
  return withOneHistoryNativeInvocation({runId:original.runId,chatId:binding.chatId},()=>withCurrentHistoryTool({kind:"builtin",serverId:null,catalogId:null,toolName:name,args:input,schemaDigest:null},async()=>{current();const result=await handleOneTeamControlRequestUnchecked(request);current();return result;}));
}
