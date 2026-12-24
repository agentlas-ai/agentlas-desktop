import { grantHostCall, hostCallMarks, hostToolIsRead } from "../harness/host-call-ticket";
import { consumeLoopApproval } from "../harness/loop-approval-note";
import {StreamableHTTPClientTransport as ScopedHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { markKeyProvenNow } from "./key-verdict";
import {preparedMcpScopedCredential} from './prepared-transport';
import { assertHistoryRuntimeFence, type HistoryRuntimeFence, type HistoryRuntimeToolInput } from "../one/history-runtime-fences";
import type http from "node:http";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { setMaxListeners } from "node:events";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";
import { createPreparedMcpTargetTransport, listCompleteToolInventory } from "./client";
import { bindPreparedMcpProxyAsk, preparedMcpConsentResource, preparedMcpTargetTransport, PreparedMcpScopeChangedError, type PreparedMcpBinding, type PreparedMcpProxyScope } from "./prepared-transport";
import { mcpToolSchemaDigest } from "./tool-schema";
import { instructionsForSurface } from "./hephaestus-tool-surface";
import { keepAnswers, readKeptAnswers } from "./known-answers";
import { electronAppVersion } from "../runtime-paths";
import { bindMainToolConsentResource } from "../runtime/tool-consent";
import { defaultRuntimeToolPermission, getRuntimeToolPermissionArbiter, toolApprovalRefusalText, type RuntimeToolPermissionAsk } from "../runtime/tool-approval";
import { everyModeRefusalText, mcpServerIsElsewhere } from "../runtime/every-mode-gate";
import { approvalToolAnnotations, type ApprovalToolAnnotations } from "../runtime/approval-rule-main";
import { beginMainMcpEffect } from "./effect-receipts";
import { RUNTIME_MCP_SUPPORT } from "../../shared/runtime-mcp";
import type { RuntimeKind } from "../../shared/types";
import { recordMcpProxyEvent, safeProxyReason } from "./proxy-event-log";
import { isCanonicalSystemTimeMcpServer } from "./system-time-server";
import type { BeforeMcpToolResult } from "../runtime/runner";
import { currentSlotLease, registerSlotLeaseSignal, type SlotLease } from "../runtime/run-slot-lease";
import { BROWSER_SIGN_IN_NEEDED, browserSignInNeededResult, isBrowserSignInNeeded } from "../../shared/browser-sign-in-needed";

export type McpProxyGate = {
  /** Main-owned closure; not part of the serialized approval scope. */
  beforeMcpToolResult?: BeforeMcpToolResult;
  /** Native opaque invocation callback; excluded from delegated JSON. */
  historyRuntimeFence?: HistoryRuntimeFence;
  serverKey: string; runtime: string; sessionKey: string; permission?: "read" | "write" | "full";
  cwd?: string; chatId?: string; unattended?: boolean; simulation?: boolean; planMode?: boolean;
  catalogId: string | null; planReadAuthority?: "agentlas-browser" | "cua-driver"; planPath?: string;
  /** Main-minted read-only browser profile (mcp-config.ts); enforced before the arbiter. */
  readOnlyBrowser?: true;
  /** Stable Main-owned identity for an Antigravity browser resident scope. */
  residentKey?: string;
  /**
   * Raw server tool names this wire may list and call (hephaestus-tool-surface.ts). Main-minted at config build; a
   * tools/list reply is trimmed to it and a call to anything else is refused. The host's own inventory queries
   * (schema digests) still see the full upstream list.
   */
  toolSurface?: readonly string[];
  /** The surface is a first list (host-tool-servers.ts): tools/list is trimmed to it, but a call to another declared tool,
   *  found through the common search, is admitted and goes through the same arbiter as any call. */
  toolSurfaceDeferred?: true;
  /** Main-captured (prepareMcpProxyLaunch): the run slot of the turn that built this launch (N0b). In-process only. */
  slotLease?: SlotLease;
};
type Registration = {
  cwd: Readonly<{ path: string; dev: number; ino: number }>;
  gate: Readonly<McpProxyGate>;
  binding?: PreparedMcpBinding;
  /** New gate/binding held until activateMcpProxyLaunch commits the rebind. */
  pendingGate?: Readonly<McpProxyGate>;
  pendingGeneration?: string;
  /** Active generation is sent to proxy-child in the bridge response header. */
  generation?: string;
  /** A promoted launch survives per-turn cleanup until its resident owner closes. */
  resident?: { key: string; owner: string };
  timer?: NodeJS.Timeout;
  connections: Set<(cause?: unknown) => void>;
  /** One initialized upstream parked after a clean wire end; see parkIdleUpstream. */
  idle?: IdleUpstream;
  /** An upstream being started and greeted for the first wire (startUpstreamEarly); it ends parked, or closed. */
  warming?: Promise<void>;
};
/**
 * agy restarts its MCP clients every step, so each step opened a new wire and
 * Main spawned (then killed) a fresh Electron-as-node upstream per server:
 * ~106 cycles/h x 4 servers in main.log 2026-09-27. A cleanly ended wire may
 * park its upstream for a short linger; only the next wire of the SAME launch
 * handle, SAME generation, SAME binding and SAME gate object may adopt it.
 * Handles are per build/run and generations change on every resident rebind,
 * so an upstream never crosses a run, a turn rebind, or a scope.
 */
type IdleUpstream = {
  transport: Transport;
  binding: PreparedMcpBinding;
  generation: string;
  gate: Readonly<McpProxyGate>;
  init: UpstreamInit;
  timer: NodeJS.Timeout;
  revalidate: NodeJS.Timeout;
};
/** `noDiscover`: this server's own answer to the modern probe (`server/discover`), when that answer is "no such method". */
type UpstreamInit = { paramsKey: string; result: unknown; noDiscover?: { code: number; message: string } };
/** A legacy server's refusal of the modern probe says nothing about the client that asked, so it can be given again. */
const refusalOfDiscover = (error: Frame | undefined): UpstreamInit["noDiscover"] =>
  (error?.code === -32601 && typeof error.message === "string" ? { code: -32601, message: error.message } : undefined);
type Frame = Record<string, any>;
type Policy = {
  mutating: (input: { catalogId?: string | null; toolName: string; args?: unknown }) => boolean;
  planMutating: (input: { authority?: unknown; toolName: string; args?: unknown }) => boolean;
  readOnlyMutating?: (input: { toolName: string; args?: unknown }) => boolean;
};
const launches = new Map<string, Registration>();
const residentLaunches = new Map<string, string>();
/**
 * A stale native wire can keep reconnecting after Main has revoked its handle.
 * Refusing that wire is correct, but logging every poll made a broken client
 * amplify both the log and Main's work indefinitely. Keep the refusal path
 * bounded as well as the live registry.
 */
const refusedHandleLogAt = new Map<string, number>();
const MAX_FRAME_BYTES = 16 * 1024 * 1024;
const UNUSED_LAUNCH_MS = 5 * 60_000;
const MAX_ACTIVE_LAUNCHES = 256;
const MAX_CONNECTIONS_PER_LAUNCH = 8;
const REFUSED_LOG_COOLDOWN_MS = 30_000;
const IDLE_UPSTREAM_LINGER_MS = 60_000;
const MAX_IDLE_UPSTREAMS = 16;
/**
 * Client methods whose effect on the upstream is fully described by the
 * request/response pair. A wire that used anything else (subscriptions,
 * logging level, unknown extensions) leaves session state behind and is
 * never parked. Server-initiated requests (roots/sampling/elicitation) also
 * disqualify: the upstream may have cached the previous client's answers.
 */
const REUSE_SAFE_CLIENT_METHODS = new Set([
  "initialize", "notifications/initialized", "notifications/cancelled", "ping",
  "tools/list", "tools/call", "resources/list", "resources/templates/list", "resources/read",
  "prompts/list", "prompts/get", "completion/complete",
]);
/**
 * MCP 2026-07-28 ("modern") has no initialize: the client asks `server/discover`, and every request carries the protocol
 * envelope in `_meta`. Two places of this relay must know it. (1) A subscription is named by the id of the client's own
 * `subscriptions/listen` request, and this relay gives upstream another id, so the name is put back on the way down:
 * without it Claude Code never recognised the acknowledgement and held the whole turn for its 27 s limit (every one of 14
 * starts with the Filesystem server; 0.3 s with the name put back). (2) A tool call is admitted without an
 * initialize, and the relay's own tools/list carries the same envelope.
 */
const MODERN_META = "io.modelcontextprotocol/";
const SUBSCRIPTION_ID = `${MODERN_META}subscriptionId`;
/** The protocol envelope of a modern client request, or null for a request of the initialize era. */
function modernEnvelope(frame: Frame): Frame | null {
  const meta = frame.params?._meta;
  if (!meta || typeof meta !== "object" || typeof meta[`${MODERN_META}protocolVersion`] !== "string") return null;
  return Object.fromEntries(["protocolVersion", "clientInfo", "clientCapabilities"].map((key) => MODERN_META + key)
    .filter((key) => meta[key] !== undefined).map((key) => [key, meta[key]]));
}
const idleOwners = new Set<Registration>();
/** The failed call waits at most this long for the fallback ladder's synchronous rungs. */
const BROWSER_LADDER_WAIT_MS = 55_000;
function browserCallFailed(frame: Frame): boolean {
  return Boolean(frame && (frame.error || frame.result?.isError === true));
}
/** Input and approval refusals remain failed calls, but cannot be repaired by changing browser capability. */
function browserFailureNeedsRecovery(frame: Frame, toolName: string): boolean {
  if (!browserCallFailed(frame)) return false;
  const result = frame.result;
  if (!frame.error && result?.isError === true) {
    if (["approval_required", "approval_declined", "approval_expired", "cancelled"].includes(result.code)) return false;
    if (result._meta?.agentlasToolDispatch === "not-dispatched") {
      const code = result._meta.agentlasFailureCode;
      if (toolName === "browser_evaluate" && code === "browser_evaluate_function_required") return false;
      if (toolName === "browser_find" && ["browser_find_query_required", "browser_find_query_ambiguous", "browser_find_snapshot_ref_as_text"].includes(code)) return false;
    }
  }
  return true;
}
/** The launcher's typed mark: the browser did not start, so no page was reached and no call ran (never read from words). */
function browserStartFailed(frame: Frame): boolean {
  return frame?.result?._meta?.["agentlas/browserStartFailed"] === true;
}
function browserFailureText(frame: Frame): string {
  const parts: string[] = [];
  if (typeof frame.error?.message === "string") parts.push(frame.error.message);
  const content = frame.result?.content;
  if (Array.isArray(content)) for (const item of content) if (item && typeof item.text === "string") parts.push(item.text.slice(0, 16 * 1024));
  return parts.join("\n");
}
/** Keep the original error, add the ladder's machine block and one line for the agent. */
function annotateBrowserFailure(frame: Frame, answer: { meta: Record<string, unknown>; text: string }): Frame {
  if (frame.error) {
    return { jsonrpc: "2.0", id: frame.id, result: { isError: true, _meta: { agentlasBrowserLadder: answer.meta },
      content: [{ type: "text", text: String(frame.error.message ?? "browser call failed") }, { type: "text", text: answer.text }] } };
  }
  const result = frame.result ?? {};
  const content = Array.isArray(result.content) ? result.content : [];
  return { ...frame, result: { ...result, _meta: { ...(result._meta ?? {}), agentlasBrowserLadder: answer.meta },
    content: [...content, { type: "text", text: answer.text }] } };
}
/** What a tool result keeps when it cannot fit one wire frame. Past this a model could not read it anyway. */
const OVERSIZE_RESULT_KEEP_BYTES = 1024 * 1024;
/**
 * A tool result too large for one wire frame. The call already ran: dropping the frame (and the wire with it) left the model
 * with "call the tool again" for an effect whose result it never saw. Keep what fits, in order, and say so — in the text the
 * model reads and in a typed `_meta.agentlasResultTruncated`. Null when nothing useful can be sent (a stalled reader).
 */
function boundOversizeToolResult(frame: Frame, originalBytes: number, room: number): Frame | null {
  const result = frame.result;
  if (frame.error || !result || typeof result !== "object" || Array.isArray(result)) return null;
  for (let budget = Math.min(OVERSIZE_RESULT_KEEP_BYTES, room - 16 * 1024); budget >= 4096; budget = Math.floor(budget / 2)) {
    let left = budget, omitted = 0;
    const kept: unknown[] = [];
    for (const item of Array.isArray(result.content) ? result.content : []) {
      const text = item && typeof item === "object" && item.type === "text" && typeof item.text === "string" ? item.text as string : null;
      if (text === null) {
        let size = left + 1;
        try { size = Buffer.byteLength(JSON.stringify(item) ?? ""); } catch { /* an unserializable item is omitted */ }
        if (size <= left) { kept.push(item); left -= size; } else omitted += 1;
        continue;
      }
      if (left <= 0) { omitted += 1; continue; }
      let n = Math.min(text.length, left);
      while (n > 0 && Buffer.byteLength(text.slice(0, n)) > left) n = Math.floor(n * 0.9);
      if (n > 0 && n < text.length && (text.charCodeAt(n - 1) & 0xfc00) === 0xd800) n -= 1; // never split a surrogate pair
      if (n < text.length) omitted += 1;
      kept.push({ ...item, text: text.slice(0, n) }); left -= Buffer.byteLength(text.slice(0, n));
    }
    let structured: unknown;
    if (result.structuredContent !== undefined) {
      let size = left + 1;
      try { size = Buffer.byteLength(JSON.stringify(result.structuredContent) ?? ""); } catch { /* omitted below */ }
      if (size <= left) { structured = result.structuredContent; left -= size; } else omitted += 1;
    }
    let meta: Record<string, unknown> = {};
    try { if (result._meta && typeof result._meta === "object" && Buffer.byteLength(JSON.stringify(result._meta)) <= 16 * 1024) meta = result._meta; } catch { /* dropped */ }
    const keptBytes = budget - left;
    const bounded: Frame = { ...frame, result: {
      ...(result.isError === true ? { isError: true } : {}),
      content: [...kept, { type: "text", text: `[Result cut by the host: the tool returned ${originalBytes} bytes, more than one reply can carry; the first ${keptBytes} bytes are shown. `
        + "The call already ran once - do not repeat it to read the rest; narrow the request instead.]" }],
      ...(structured !== undefined ? { structuredContent: structured } : {}),
      _meta: { ...meta, agentlasResultTruncated: { originalBytes, keptBytes, omittedItems: omitted } } } };
    if (Buffer.byteLength(JSON.stringify(bounded)) + 1 <= room) return bounded; // escaping can outgrow the raw byte count: retry smaller
  }
  return null;
}
const upstreamStats = { spawned: 0, reused: 0, parked: 0, dropped: 0 };
function stableKey(value: unknown): string | null {
  try {
    const seen = new Set<unknown>();
    const walk = (node: unknown): unknown => {
      if (node === null || typeof node !== "object") return node;
      if (seen.has(node)) throw new Error("cycle");
      seen.add(node);
      if (Array.isArray(node)) return node.map(walk);
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(node as Record<string, unknown>).sort()) out[key] = walk((node as Record<string, unknown>)[key]);
      return out;
    };
    return JSON.stringify(walk(value === undefined ? null : value));
  } catch { return null; }
}
function detachTransport(transport: Transport): void {
  transport.onmessage = undefined; transport.onclose = undefined; transport.onerror = undefined;
}
function dropIdleUpstream(entry: Registration): void {
  const idle = entry.idle;
  if (!idle) return;
  entry.idle = undefined; idleOwners.delete(entry);
  clearTimeout(idle.timer); clearInterval(idle.revalidate);
  detachTransport(idle.transport);
  upstreamStats.dropped++;
  void idle.transport.close().catch(() => {});
}
/** Adopt only an exact same-handle/generation/binding/gate upstream; anything else is killed. */
function takeIdleUpstream(entry: Registration, binding: PreparedMcpBinding, generation: string, gate: Readonly<McpProxyGate>): IdleUpstream | null {
  const idle = entry.idle;
  if (!idle) return null;
  if (idle.binding !== binding || idle.generation !== generation || idle.gate !== gate
    || entry.binding !== binding || entry.generation !== generation || entry.gate !== gate) {
    dropIdleUpstream(entry); return null;
  }
  entry.idle = undefined; idleOwners.delete(entry);
  clearTimeout(idle.timer); clearInterval(idle.revalidate);
  detachTransport(idle.transport);
  upstreamStats.reused++;
  return idle;
}
function parkIdleUpstream(handle: string, entry: Registration, parked: Omit<IdleUpstream, "timer" | "revalidate">): boolean {
  if (launches.get(handle) !== entry || entry.binding !== parked.binding || entry.generation !== parked.generation || entry.gate !== parked.gate) return false;
  try { preparedMcpTargetTransport(parked.binding, parked.binding.server); validateLaunchCwd(entry.cwd); } catch { return false; }
  dropIdleUpstream(entry);
  while (idleOwners.size >= MAX_IDLE_UPSTREAMS) dropIdleUpstream(idleOwners.values().next().value!);
  const { transport } = parked;
  const drop = () => { if (entry.idle?.transport === transport) dropIdleUpstream(entry); else void transport.close().catch(() => {}); };
  // Nobody is listening while parked: a server request cannot be answered and
  // a response has no waiter, so either ends the linger. Notifications carry
  // no obligation; the adopting wire re-reads inventory on its own.
  transport.onmessage = (message) => { const frame = message as Frame; if (typeof frame?.method !== "string" || frame.id !== undefined) drop(); };
  transport.onclose = drop; transport.onerror = drop;
  const timer = setTimeout(drop, IDLE_UPSTREAM_LINGER_MS); timer.unref?.();
  const revalidate = setInterval(() => {
    if (launches.get(handle) !== entry || entry.binding !== parked.binding || entry.generation !== parked.generation || entry.gate !== parked.gate) { drop(); return; }
    try { preparedMcpTargetTransport(parked.binding, parked.binding.server); validateLaunchCwd(entry.cwd); } catch { drop(); }
  }, 5000);
  revalidate.unref?.();
  entry.idle = { ...parked, timer, revalidate }; idleOwners.add(entry);
  upstreamStats.parked++;
  return true;
}
const MAX_REFUSED_LOGS_PER_WINDOW = 32;
let refusedLogWindowStartedAt = 0;
let refusedLogsInWindow = 0;

function logRefusedHandle(handle: string, reason: string): void {
  // Request URLs are untrusted input. Keep only the bounded handle prefix in
  // the diagnostic cache so a caller cannot allocate one new long string per
  // refusal while still preserving the useful opaque-id correlation.
  const key = handle.slice(0, 64);
  const now = Date.now();
  if (now - refusedLogWindowStartedAt >= REFUSED_LOG_COOLDOWN_MS) {
    refusedLogWindowStartedAt = now;
    refusedLogsInWindow = 0;
  }
  // Per-handle cooldown alone cannot bound a stream of distinct invalid URLs.
  if (refusedLogsInWindow >= MAX_REFUSED_LOGS_PER_WINDOW) return;
  const previous = refusedHandleLogAt.get(key) ?? 0;
  if (now - previous < REFUSED_LOG_COOLDOWN_MS) return;
  // Delete before insertion: the previous expiry-only pass could retain every
  // fresh unique key and grow without limit under a burst of refused wires.
  if (refusedHandleLogAt.size >= MAX_ACTIVE_LAUNCHES) {
    for (const [cachedKey, at] of refusedHandleLogAt) {
      if (now - at >= REFUSED_LOG_COOLDOWN_MS) refusedHandleLogAt.delete(cachedKey);
    }
    if (refusedHandleLogAt.size >= MAX_ACTIVE_LAUNCHES) {
      refusedHandleLogAt.delete(refusedHandleLogAt.keys().next().value!);
    }
  }
  refusedHandleLogAt.set(key, now);
  refusedLogsInWindow++;
  console.warn(`[mcp-proxy] bridge refused handle=${key.slice(0, 8)} reason=${reason}`);
  recordMcpProxyEvent("refused", { handle: key, reason });
}

function evictIdleLaunches(): void {
  if (launches.size < MAX_ACTIVE_LAUNCHES) return;
  for (const [handle, entry] of launches) {
    if (entry.connections.size || entry.resident || entry.binding) continue;
    launches.delete(handle); dropIdleUpstream(entry);
    if (entry.timer) clearTimeout(entry.timer);
    if (launches.size < MAX_ACTIVE_LAUNCHES) return;
  }
}
function expireUnused(handle: string, entry: Registration): void {
  if (launches.get(handle) !== entry) return;
  if (entry.timer) clearTimeout(entry.timer);
  entry.timer = setTimeout(() => {
    // A promoted handle is owned by the resident CLI, not by the last HTTP
    // wire.  Its child may be idle for hours between turns; expiring the map
    // here would make that child hit terminal 403 and strand the session.
    if (launches.get(handle) !== entry || entry.connections.size || entry.resident) return;
    // A wire is only one adapter pass. Its sealed invocation may still own this
    // launch while thinking, or before the first wire. Keep only live authority,
    // never a stale seal, changed cwd, or an unactivated registration.
    if (entry.binding) {
      try {
        preparedMcpTargetTransport(entry.binding, entry.binding.server);
        validateLaunchCwd(entry.cwd);
        expireUnused(handle, entry);
        return;
      } catch { /* Invalid authority cannot extend the launch lifetime. */ }
    }
    revokeMcpProxyLaunch(handle);
  }, UNUSED_LAUNCH_MS);
  entry.timer.unref?.();
}
/** Main builder only. Serialized policy fields cannot register or upgrade a launch. */
export function prepareMcpProxyLaunch(gate: McpProxyGate): string {
  if(gate.historyRuntimeFence)assertHistoryRuntimeFence(gate.historyRuntimeFence);
  if (typeof gate.cwd !== "string" || !path.isAbsolute(gate.cwd)) throw new Error("mcp_proxy_cwd_invalid");
  let cwd: Registration["cwd"];
  try {
    const real = fs.realpathSync(gate.cwd), stat = fs.statSync(real);
    if (!stat.isDirectory()) throw new Error();
    fs.accessSync(real, fs.constants.R_OK | fs.constants.X_OK);
    cwd = Object.freeze({ path: real, dev: stat.dev, ino: stat.ino });
  } catch { throw new Error("mcp_proxy_cwd_unavailable"); }
  const slotLease = gate.slotLease ?? currentSlotLease();
  const normalizedGate = Object.freeze({ ...gate, cwd: cwd.path, ...(slotLease ? { slotLease } : {}) });
  if (gate.residentKey) {
    const existingHandle = residentLaunches.get(gate.residentKey);
    if (existingHandle) {
      const existing = launches.get(existingHandle);
      if (!existing?.resident || existing.resident.key !== gate.residentKey) {
        residentLaunches.delete(gate.residentKey);
      } else if (existing.gate.serverKey !== gate.serverKey || existing.gate.catalogId !== gate.catalogId
        || existing.cwd.path !== cwd.path || existing.cwd.dev !== cwd.dev || existing.cwd.ino !== cwd.ino) {
        throw new Error("mcp_proxy_resident_scope_conflict");
      } else {
        // Config materialization happens before the Antigravity pool lease is
        // acquired.  Never let a concurrent turn rebind an active resident
        // owner; that would interrupt its live browser call before the pool
        // has had a chance to serialize the turns.
        if (existing.binding) throw new Error("mcp_proxy_resident_scope_active");
        // A resident handle has one prepare -> activate transaction at a
        // time.  Without this fail-closed gate, two overlapping config builds
        // could overwrite pendingGate and activate turn B's policy with turn
        // A's prepared binding.  The caller may retry after the first build
        // either activates or cleans up the transaction.
        if (existing.pendingGate) throw new Error("mcp_proxy_resident_scope_busy");
        existing.pendingGate = normalizedGate;
        existing.pendingGeneration = randomUUID();
        return existingHandle;
      }
    }
  }
  evictIdleLaunches();
  if (launches.size >= MAX_ACTIVE_LAUNCHES) throw new Error("mcp_proxy_launch_capacity_exceeded");
  const handle = randomUUID();
  const entry: Registration = { cwd, gate: normalizedGate, connections: new Set(),
    ...(gate.residentKey ? { pendingGeneration: randomUUID() } : {}) };
  launches.set(handle, entry); expireUnused(handle, entry); return handle;
}
export function activateMcpProxyLaunch(handle: string, binding: PreparedMcpBinding): void {
  const entry = launches.get(handle);
  if (!entry || entry.gate.serverKey !== binding.configKey) throw new Error("mcp_proxy_launch_unapproved");
  const kind = preparedMcpTargetTransport(binding, binding.server).kind;
  if (kind !== "stdio" && kind !== "http" && kind !== "sse") throw new Error("mcp_proxy_transport_unsupported");
  if (entry.resident) {
    if (entry.binding) throw new Error("mcp_proxy_resident_scope_active");
    const nextGate = entry.pendingGate ?? entry.gate;
    const nextGeneration = entry.pendingGeneration ?? randomUUID();
    if (nextGate.serverKey !== binding.configKey || nextGate.residentKey !== entry.resident.key) {
      throw new Error("mcp_proxy_resident_scope_conflict");
    }
    // Rebinding is terminal for the old wire. Its child reconnects to the same
    // opaque handle and receives the new generation in the HTTP response.
    for (const close of [...entry.connections]) close("mcp_proxy_scope_rebound");
    dropIdleUpstream(entry);
    entry.gate = nextGate;
    entry.binding = binding;
    entry.generation = nextGeneration;
    entry.pendingGate = undefined;
    entry.pendingGeneration = undefined;
    return;
  }
  entry.binding = binding;
  entry.generation = entry.pendingGeneration ?? randomUUID();
  entry.pendingGeneration = undefined;
  startUpstreamEarly(handle, entry);
}
/**
 * The network tool server takes 0.6-1.1 s to start, and a CLI that starts its servers with its first request waited for it on every
 * message. The last greeting this runtime sent to it is known, so it is started and greeted when the launch is approved and parked
 * like an upstream whose wire just ended: the first wire adopts it only for a byte-identical greeting (takeIdleUpstream, receive).
 * An unused one ends with the ordinary idle linger. Only this server: it opens no window, holds no key and keeps no session state.
 */
const EARLY_UPSTREAM = "hephaestus-network";
const EARLY_UPSTREAM_TIMEOUT_MS = 6_000;
const lastGreeting = new Map<string, { params: Frame; noDiscover?: UpstreamInit["noDiscover"] }>();
/**
 * What this server answered last time, for the same program and arguments: its greeting and its tool list. A client that comes while the server
 * is still starting gets these at once instead of waiting for them (0.1-0.7 s before every message Claude Code sends in an open conversation),
 * and everything else it sends waits for the server. As soon as the server is there its own greeting and list are compared: another greeting
 * ends the wire (the child connects again and is greeted anew), another list is announced to the client. No answer about a call, and no
 * permission, is ever remembered.
 */
type KnownAnswers = { target: string; init: UpstreamInit; tools: Frame };
const knownAnswers = new Map<string, KnownAnswers>();
/** Both are kept over a restart of the app (known-answers.ts), so that its first message has them too; what this process learned itself comes first. */
let keptRead = false;
function readKept(): void {
  if (keptRead) return;
  keptRead = true;
  const kept = readKeptAnswers(electronAppVersion());
  for (const [key, value] of kept.greetings) if (!lastGreeting.has(key)) lastGreeting.set(key, value as { params: Frame });
  for (const [key, value] of kept.answers) if (!knownAnswers.has(key)) knownAnswers.set(key, value as KnownAnswers);
}
const keepKnown = (): void => keepAnswers(electronAppVersion(), () => ({ greetings: [...lastGreeting], answers: [...knownAnswers] }));
function targetKey(binding: PreparedMcpBinding): string | null {
  const target = preparedMcpTargetTransport(binding, binding.server);
  return target.kind === "stdio" ? stableKey([target.command, target.args]) : null;
}
const greetingKey = (gate: Readonly<McpProxyGate>): string => `${gate.runtime ?? ""}\0${gate.serverKey}`;
function startUpstreamEarly(handle: string, entry: Registration): void {
  if (entry.gate.catalogId !== EARLY_UPSTREAM) return;
  readKept();
  const { binding, generation, gate } = entry, { params, noDiscover } = lastGreeting.get(greetingKey(gate)) ?? {};
  if (!binding || !generation || !params || gate.catalogId !== EARLY_UPSTREAM || gate.historyRuntimeFence) return;
  const paramsKey = stableKey(params);
  if (!paramsKey || preparedMcpTargetTransport(binding, binding.server).kind !== "stdio") return;
  entry.warming = (async () => {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(new Error("mcp_proxy_early_timeout")), EARLY_UPSTREAM_TIMEOUT_MS);
    let transport: Transport | null = null;
    try {
      transport = await createPreparedMcpTargetTransport(binding, stop.signal, entry.cwd.path);
      const upstream = transport, id = `early:${randomUUID()}`;
      const greeted = new Promise<Frame>((resolve, reject) => {
        upstream.onmessage = (message) => { const frame = message as Frame; if (frame.id === id) resolve(frame); else if (frame.method && frame.id !== undefined) reject(new Error("mcp_proxy_early_request")); };
        upstream.onclose = () => reject(new Error("mcp_proxy_early_closed")); upstream.onerror = reject;
        stop.signal.addEventListener("abort", () => reject(stop.signal.reason), { once: true });
      });
      greeted.catch(() => undefined);
      await upstream.start();
      upstreamStats.spawned++;
      await upstream.send({ jsonrpc: "2.0", id, method: "initialize", params } as JSONRPCMessage);
      const { result, error } = await greeted;
      if (error || !result) throw new Error("mcp_proxy_early_refused");
      if (typeof result.protocolVersion === "string") upstream.setProtocolVersion?.(result.protocolVersion);
      await upstream.send({ jsonrpc: "2.0", method: "notifications/initialized" } as JSONRPCMessage);
      if (!parkIdleUpstream(handle, entry, { transport: upstream, binding, generation, gate, init: { paramsKey, result, ...(noDiscover ? { noDiscover } : {}) } })) throw new Error("mcp_proxy_early_unused");
    } catch { if (transport) { detachTransport(transport); void transport.close().catch(() => {}); } }
    finally { clearTimeout(timer); entry.warming = undefined; }
  })();
}
/** Builder-only capture of the launch actually prepared, including canonical
 * cwd identity. A resident transaction captures its pending gate. */
export function preparedMcpProxyLaunchScope(handle: string): PreparedMcpProxyScope {
  const entry = launches.get(handle);
  if (!entry) throw new Error("mcp_proxy_launch_unapproved");
  validateLaunchCwd(entry.cwd);
  const gate = entry.pendingGate ?? entry.gate;
  return Object.freeze({ runtime: gate.runtime, sessionKey: gate.sessionKey, permission: gate.permission,
    cwd: entry.cwd.path, cwdDev: entry.cwd.dev, cwdIno: entry.cwd.ino, chatId: gate.chatId,
    planMode: Boolean(gate.planMode), unattended: Boolean(gate.unattended) });
}
/** Revoke only this Main-minted launch, including its attached wires. */
export function revokeMcpProxyLaunch(handle: string): void {
  const entry = launches.get(handle);
  if (!entry) return;
  if (entry.resident) {
    deactivateMcpProxyLaunch(handle);
    return;
  }
  launches.delete(handle);
  if (entry.timer) clearTimeout(entry.timer);
  for (const close of [...entry.connections]) close();
  dropIdleUpstream(entry);
}
/**
 * Promote one already-prepared browser launch to a resident scope. This is
 * called only after the AGY resident process has produced a result; before
 * that point ordinary cleanup remains a hard revoke.
 */
export function promoteMcpProxyLaunch(handle: string): { key: string; owner: string } {
  const entry = launches.get(handle);
  const key = entry?.gate.residentKey;
  if (!entry || !key || !entry.binding) throw new Error("mcp_proxy_resident_promotion_unapproved");
  const currentHandle = residentLaunches.get(key);
  if (currentHandle && currentHandle !== handle) throw new Error("mcp_proxy_resident_scope_conflict");
  const owner = randomUUID();
  entry.resident = { key, owner };
  residentLaunches.set(key, handle);
  if (!entry.generation) entry.generation = entry.pendingGeneration ?? randomUUID();
  entry.pendingGeneration = undefined;
  return { key, owner };
}
/** A resident launch is inactive between turns but remains addressable. */
export function deactivateMcpProxyLaunch(handle: string): void {
  const entry = launches.get(handle);
  if (!entry) return;
  for (const close of [...entry.connections]) close("mcp_proxy_scope_revoked");
  dropIdleUpstream(entry);
  entry.binding = undefined;
  entry.pendingGate = undefined;
  entry.pendingGeneration = undefined;
  entry.generation = undefined;
}
/** Drop an uncommitted resident prepare without touching its active owner. */
export function cancelMcpProxyLaunchPreparation(handle: string): void {
  const entry = launches.get(handle);
  if (!entry?.resident) return;
  entry.pendingGate = undefined;
  entry.pendingGeneration = undefined;
}
/** Close the stable handle only if this exact resident owner still owns it. */
export function revokeMcpProxyResidentKey(key: string, owner: string): boolean {
  const handle = residentLaunches.get(key);
  const entry = handle ? launches.get(handle) : undefined;
  if (!entry?.resident || entry.resident.key !== key || entry.resident.owner !== owner) return false;
  residentLaunches.delete(key);
  entry.resident = undefined;
  launches.delete(handle!);
  if (entry.timer) clearTimeout(entry.timer);
  for (const close of [...entry.connections]) close("mcp_proxy_scope_revoked");
  dropIdleUpstream(entry);
  return true;
}
export function isPersistentMcpProxyLaunch(handle: string): boolean {
  return Boolean(launches.get(handle)?.resident);
}
export function mcpProxyLaunchResidentKey(handle: string): string | null {
  const entry = launches.get(handle);
  return entry?.gate.residentKey ?? entry?.resident?.key ?? null;
}
class McpProxyCwdChangedError extends Error {
  readonly code = "mcp_proxy_cwd_changed";
  constructor() { super("mcp_proxy_cwd_changed"); }
}
function validateLaunchCwd(cwd: { path: string; dev: number; ino: number }): void {
  try {
    const stat = fs.statSync(cwd.path);
    if (!stat.isDirectory() || fs.realpathSync(cwd.path) !== cwd.path
      || stat.dev !== cwd.dev || stat.ino !== cwd.ino) throw new McpProxyCwdChangedError();
    fs.accessSync(cwd.path, fs.constants.R_OK | fs.constants.X_OK);
  } catch { throw new McpProxyCwdChangedError(); }
}
export function stopMcpProxySessions(): void {
  const entries = [...launches.values()]; launches.clear();
  residentLaunches.clear();
  refusedHandleLogAt.clear();
  refusedLogWindowStartedAt = 0;
  refusedLogsInWindow = 0;
  for (const entry of entries) {
    if (entry.timer) clearTimeout(entry.timer);
    for (const close of [...entry.connections]) close();
    dropIdleUpstream(entry);
  }
  // Belt and braces: an owner already unlinked from launches still dies at quit.
  for (const entry of [...idleOwners]) dropIdleUpstream(entry);
}
function graphAllows(gate: Readonly<McpProxyGate>, tool: string): boolean {
  if (!gate.planPath) return true;
  const stat = fs.statSync(gate.planPath);
  if (!stat.isFile() || stat.size > 1024 * 1024) return false;
  const plan = JSON.parse(fs.readFileSync(gate.planPath, "utf8"));
  const name = `mcp__${gate.serverKey}__${tool}`;
  if (Array.isArray(plan.denyExact) && plan.denyExact.includes(name)) return false;
  return plan.denyUndeclaredMcp !== true || (Array.isArray(plan.allowPrefixes)
    && plan.allowPrefixes.some((prefix: unknown) => typeof prefix === "string" && name.startsWith(prefix)));
}

/** One persistent actual upstream per attached native wire, with no per-call process. */
export function handleMcpProxyBridge(req: http.IncomingMessage, res: http.ServerResponse, policy: Policy): void {
  const handle = (req.url ?? "").slice("/bridge/".length);
  const registration = launches.get(handle), candidate = registration?.binding;
  if (registration?.resident && !candidate && /^[a-f0-9-]{36}$/.test(handle)) {
    // A resident child remains alive between turns. Inactive is retryable;
    // only deletion/revocation is terminal 403. The next rebind supplies a
    // generation header and the child discards frames queued in this gap.
    logRefusedHandle(handle, "launch_scope_inactive");
    res.writeHead(409).end("mcp_proxy_scope_inactive"); return;
  }
  if (!registration || !candidate || !/^[a-f0-9-]{36}$/.test(handle)) {
    // 실측(2026-09-14): 컴퓨터 유즈가 한 앱 세션 안에서 35번 "not connected" 였는데 앱 로그엔 프록시 줄이 0건이었다.
    logRefusedHandle(handle, !registration ? "launch_unknown_or_expired" : !candidate ? "launch_not_activated" : "handle_invalid");
    res.writeHead(403).end("mcp_proxy_launch_unapproved"); return;
  }
  if (registration.connections.size >= MAX_CONNECTIONS_PER_LAUNCH) {
    logRefusedHandle(handle, "launch_connection_capacity_exceeded");
    res.writeHead(429).end("mcp_proxy_connection_capacity_exceeded"); return;
  }
  // A revoked seal cannot recover on the same handle. Reject before opening
  // a wire so proxy-child receives terminal 403, not a retryable socket reset.
  let scopedAttachment:ReturnType<typeof preparedMcpScopedCredential>=null;
  try { preparedMcpTargetTransport(candidate, candidate.server); validateLaunchCwd(registration.cwd); scopedAttachment=preparedMcpScopedCredential(candidate); }
  catch {
    revokeMcpProxyLaunch(handle);
    res.writeHead(403).end("mcp_proxy_launch_unapproved"); return;
  }
  const entry = registration, binding: PreparedMcpBinding = candidate, gate = entry.gate, lifetime = new AbortController();
  const generation = entry.generation;
  if (!generation) {
    console.warn(`[mcp-proxy] bridge refused handle=${handle.slice(0, 8)} reason=launch_generation_missing`);
    recordMcpProxyEvent("refused", { handle, reason: "launch_generation_missing" });
    res.writeHead(403).end("mcp_proxy_launch_unapproved"); return;
  }
  let transport: Transport | null = null, closed = false, initialized = false, buffer = "";
  // DD: this wire is the app's own MCP client (mcp-tools/client.ts `new Client({ name: "agentlas-desktop" })`: a harness describe / tool.call that has to see every tool of a
  // host server). The trimmed first list is for the MODEL's wire (a prompt-size choice, not a permission: a deferred tool may be called by name either way); on a DEFERRED surface (a host tool server) the app's own wire lists all. A hidden surface stays hidden on every wire.
  let appOwnWire = false;
  // Upstream reuse state (see IdleUpstream). `adopted` is provisional until the
  // first client frame: only an initialize with byte-identical params is
  // answered from the parked handshake; any other first frame swaps in a
  // freshly spawned upstream so the server sees exactly what a new one would.
  let adopted: UpstreamInit | null = null, upstreamInit: UpstreamInit | null = null, reusable = true;
  /** This upstream refused the modern probe, so the probe left no state behind in it. */
  let noDiscover: UpstreamInit["noDiscover"];
  let swallowInitialized = false, swapping: Promise<void> | null = null;
  /** Answers given from memory while the server starts (see knownAnswers); null once it is there. */
  let early: KnownAnswers | null = null;
  /** The client's protocol envelope while it speaks the modern protocol on this wire (see MODERN_META). */
  let envelope: Frame | null = null;
  setMaxListeners(0, lifetime.signal); // A lifetime can own any number of concurrent RPC waiters.
  const hostPrefix = `host:${randomUUID()}:`; let hostSequence = 0;
  const native = new Map<string, { id: string | number; method: string; controller?: AbortController; detach?: () => void; sent: boolean; effect?: ReturnType<typeof beginMainMcpEffect>; initParamsKey?: string | null;
    toolName?: string; resultFinishing?: boolean; onDelivered?: () => void;
    historyUpstream?: {resolve(frame:Frame):void;reject(error:unknown):void};
    /** agentlas-browser tools/call only: the call as sent, for one bounded ladder replay. */
    browserCall?: { frame: Frame; mutating: boolean; laddered: boolean } }>();
  const external = new Map<string, string>();
  const serverRequests = new Map<string, string | number>();
  const serverRequestIds = new Map<string, string>();
  const internal = new Map<string, { resolve: (frame: Frame) => void; reject: (error: Error) => void; cleanup: () => void }>();
  const idKey = (id: unknown) => JSON.stringify(id);
  const validate = (terminal=false) => {
    if(!terminal&&gate.historyRuntimeFence)assertHistoryRuntimeFence(gate.historyRuntimeFence);
    if (closed || lifetime.signal.aborted) throw new Error("mcp_proxy_closed");
    // Rebinding is a turn boundary.  An async approval/inventory continuation
    // from the old wire must never validate against the new binding or grant.
    if (entry.binding !== binding || entry.generation !== generation) throw new Error("mcp_proxy_scope_rebound");
    preparedMcpTargetTransport(binding, binding.server);
    validateLaunchCwd(entry.cwd);
  };
  const wireOpenedAt = Date.now();
  const close = (cause?: unknown, where?: string) => {
    if (closed) return; closed = true; clearInterval(revalidate);
    const invalidScope = cause instanceof PreparedMcpScopeChangedError || cause instanceof McpProxyCwdChangedError;
    if (invalidScope) revokeMcpProxyLaunch(handle);
    const greeted = initialized || envelope !== null; // a modern client never sends an initialize
    const reason = cause instanceof Error ? cause.message : typeof cause === "string" ? cause : greeted ? "wire_closed" : "closed_before_initialize";
    // An initialized wire that the client ended cleanly is the normal end of an MCP client
    // (a runtime exiting, or agy restarting its MCP clients each step). main.log 2026-09-20..27:
    // 3,210 of 3,370 closes were exactly this, 91% during antigravity runs, up to 424/hour —
    // noise that buried the abnormal closes. Those (aborted, upstream, scope, pre-initialize)
    // stay warnings; the clean end goes to debug (not mirrored to main.log).
    const line = `[mcp-proxy] bridge closed server=${gate.serverKey} handle=${handle.slice(0, 8)} initialized=${initialized} reason=${reason}`;
    // Fallback ladder rung 1 for a cut browser wire: proxy-child reconnects on its own; record the drop with the
    // calls it cut so the reopen (or its absence) is countable.
    const cutBrowserCalls = [...native.values()].filter((pending) => pending.browserCall).length;
    if (gate.catalogId === "agentlas-browser" && reason === "wire_aborted" && cutBrowserCalls > 0) {
      void import("../browser/fallback-ladder-runtime").then(({ noteBrowserBridgeWire }) =>
        noteBrowserBridgeWire("dropped", { chatId: gate.chatId ?? null, handle, inflight: cutBrowserCalls })).catch(() => undefined);
    }
    if (greeted && reason === "wire_ended") console.debug(line);
    else {
      console.warn(line);
      // The service's console is discarded; this line is what an operator can read (see proxy-event-log.ts).
      recordMcpProxyEvent("closed", { server: gate.serverKey, handle, initialized, reason: cause === undefined ? reason : cause,
        where: where ?? "wire", inflight: native.size, wireAgeMs: Date.now() - wireOpenedAt });
    }
    // Park only a quiescent upstream after a clean client end: nothing in
    // flight either way, one successful initialize, reuse-safe methods only.
    const parkable = !scopedAttachment && !invalidScope && reason === "wire_ended" && initialized && reusable && upstreamInit !== null
      && swapping === null && transport !== null && native.size === 0 && internal.size === 0 && serverRequests.size === 0;
    lifetime.abort(new Error("mcp_proxy_closed"));
    for (const pending of internal.values()) { pending.cleanup(); pending.reject(new Error("mcp_proxy_closed")); } internal.clear();
    for (const pending of native.values()) { pending.historyUpstream?.reject(new Error("mcp_proxy_closed")); pending.effect?.finish(); pending.controller?.abort(new Error("mcp_proxy_closed")); pending.detach?.(); }
    native.clear(); external.clear(); serverRequests.clear(); serverRequestIds.clear();
    const upstream = transport; transport = null;
    if (upstream) detachTransport(upstream);
    const parked = parkable && upstream !== null && upstreamInit !== null
      && parkIdleUpstream(handle, entry, { transport: upstream, binding, generation, gate, init: upstreamInit });
    if (!parked) void upstream?.close().catch(() => {});
    entry.connections.delete(close); if (!entry.connections.size) expireUnused(handle, entry);
    if (invalidScope && !res.headersSent && !res.destroyed) {
      // The seal may change while the upstream is starting, after admission
      // but before 200. This race is terminal too, not a transient reset.
      res.writeHead(403).end("mcp_proxy_launch_unapproved"); req.resume();
    } else { req.destroy(); res.destroy(); }
  };
  // cwd 재검증은 연결마다 초당 stat·realpath·access 3회였다 — 경로가 바뀌는 일은 드물다. 5초면 충분하다.
  const revalidate = setInterval(() => { try { validate(); } catch (error) { close(error, "revalidate"); } }, 5000); revalidate.unref?.();
  entry.connections.add(close); if (entry.timer) clearTimeout(entry.timer);
  req.on("aborted", () => close("wire_aborted")); req.on("end", () => close("wire_ended")); req.on("error", (error) => close(error, "request_error"));
  res.on("close", () => close("wire_response_closed")); res.on("error", (error) => close(error, "response_error"));
  /** True only when the frame was actually written to the wire: a delivery acknowledgement must never rest on anything less. */
  const down = (frame: Frame, bound?: (frame: Frame, originalBytes: number, room: number) => Frame | null): boolean => {
    if (closed || res.destroyed || res.writableEnded) return false;
    let line = JSON.stringify(frame) + "\n";
    if (Buffer.byteLength(line) > MAX_FRAME_BYTES || res.writableLength + Buffer.byteLength(line) > MAX_FRAME_BYTES) {
      // A tool result is cut to fit instead of being dropped with the wire (the call already ran).
      const smaller = bound?.(frame, Buffer.byteLength(line) - 1, MAX_FRAME_BYTES - res.writableLength);
      if (!smaller) { close("frame_limit", "down"); return false; }
      line = JSON.stringify(smaller) + "\n";
    }
    res.write(line);
    return true;
  };
  const historyToolInput = (frame:Frame,schemaDigest:string|null=null):HistoryRuntimeToolInput=>({kind:"mcp",serverId:binding.server.id,catalogId:gate.catalogId,toolName:String(frame.params?.name??""),args:frame.params?.arguments??{},schemaDigest});
  const up = async (frame: Frame, replayGuard?: () => void) => {
    replayGuard?.();
    const terminal=frame.method==="notifications/cancelled";validate(terminal);
    // Only a provisional-adoption swap ever sets this; frames queued behind it
    // resume in arrival order once the fresh upstream has started.
    if (swapping) { await swapping; validate(terminal); }
    replayGuard?.();
    if (!transport) throw new Error("mcp_proxy_not_ready");
    if(!terminal&&gate.historyRuntimeFence){assertHistoryRuntimeFence(gate.historyRuntimeFence);if(typeof frame.method==="string")gate.historyRuntimeFence.assertMcpMethod(frame.method);if(frame.method==="tools/call")gate.historyRuntimeFence.assertTool(historyToolInput(frame));}
    await transport.send(frame as JSONRPCMessage);
  };
  const finish = (wireId: string, frame: Frame) => {
    const pending = native.get(wireId); if (!pending || pending.resultFinishing) return;
    if(gate.historyRuntimeFence){try{assertHistoryRuntimeFence(gate.historyRuntimeFence);}catch(error){pending.effect?.finish(frame);pending.effect=undefined;pending.historyUpstream?.reject(error);close(error,"history_fence");return;}}
    // Browser fallback ladder (electron/browser/fallback-ladder.ts): a failed agentlas-browser call waits for the
    // bounded ladder, which may bring the surface back (then a read-only call is replayed once) or annotate the
    // error with a machine block and one line for the agent. Never more than one ladder per call.
    const browserCall = pending.browserCall;
    if (browserCall && !pending.controller?.signal.aborted && !browserCall.laddered && browserFailureNeedsRecovery(frame, String(browserCall.frame.params?.name ?? ""))) {
      browserCall.laddered = true;
      void browserLadderAnswer(frame, browserCall).then((answer) => {
        if (closed || native.get(wireId) !== pending || pending.resultFinishing) return;
        // Cancellation ends replay eligibility; retain the upstream result for the sent call.
        if (pending.controller?.signal.aborted) { finishNow(wireId, frame); return; }
        const replaySafe = (!browserCall.mutating && browserRequestReplaySafe(browserCall.frame)) || browserStartFailed(frame);
        if (!replaySafe && answer?.replay) {
          // The browser came back but this call is not safe to repeat for the model: hand it the original failure WITH the
          // ladder's line ("Call the browser tool again"), so the model repeats it deliberately instead of reading a bare error.
          finishNow(wireId, annotateBrowserFailure(frame, answer));
          return;
        }
        if (answer?.replay) {
          const replayGuard = () => {
            if (closed || native.get(wireId) !== pending || pending.resultFinishing) throw new Error("mcp_proxy_browser_replay_stale");
            pending.controller?.signal.throwIfAborted();
          };
          void up({ ...browserCall.frame, id: wireId }, replayGuard).catch(() => {
            if (closed || native.get(wireId) !== pending || pending.resultFinishing) return;
            finishNow(wireId, pending.controller?.signal.aborted ? frame : annotateBrowserFailure(frame, answer));
          });
          return;
        }
        finishNow(wireId, answer ? annotateBrowserFailure(frame, answer) : frame);
      }, () => { if (!closed && native.get(wireId) === pending) finishNow(wireId, frame); });
      return;
    }
    finishNow(wireId, frame);
  };
  const browserLadderAnswer = async (frame: Frame, call: { frame: Frame; mutating: boolean }) => {
    let nativeEndpoint: string | null = null;
    try {
      const target = preparedMcpTargetTransport(binding, binding.server);
      nativeEndpoint = target.kind === "stdio" ? target.env.AGENTLAS_NATIVE_BROWSER_ENDPOINT ?? null : null;
    } catch { nativeEndpoint = null; }
    const { onAgentlasBrowserToolFailure } = await import("../browser/fallback-ladder-runtime");
    const bounded = new Promise<null>((resolve) => { const t = setTimeout(() => resolve(null), BROWSER_LADDER_WAIT_MS); t.unref?.(); });
    return Promise.race([onAgentlasBrowserToolFailure({ chatId: gate.chatId ?? null, nativeEndpoint,
      toolName: `agentlas-browser.${String(call.frame.params?.name ?? "")}`, mutating: call.mutating,
      resultText: browserFailureText(frame), ...(browserStartFailed(frame) ? { neverRan: true } : {}) }), bounded]);
  };
  const finishNow = (wireId: string, frame: Frame) => {
    const pending = native.get(wireId); if (!pending || pending.resultFinishing) return;
    if(pending.historyUpstream){pending.effect?.finish(frame);pending.effect=undefined;pending.historyUpstream.resolve(frame);return;}
    pending.resultFinishing = true;
    // The operation already happened. Preserve its receipt even when Main parks
    // this exact run instead of releasing the result to the native provider.
    pending.effect?.finish(frame);
    pending.effect = undefined;
    const deliver = (outgoing: Frame = frame) => {
      if (closed || native.get(wireId) !== pending) return;
      validate();
      // A lifetime abort (wire closing, run parked) withholds the result. A client's own
      // notifications/cancelled is not that: its answer is the "cancelled" denial itself.
      // Throwing here closed the whole bridge (reason=mcp_proxy_call_cancelled), cut every
      // other call on the wire, and the proxy child told the model to "call the tool again"
      // for the call it had just cancelled (test-mcp-proxy, 2026-10-04; regressed in 1.2.53).
      const abortReason = pending.controller?.signal.reason;
      const clientCancelled = abortReason instanceof Error && abortReason.message === "mcp_proxy_call_cancelled";
      if (!clientCancelled) pending.controller?.signal.throwIfAborted();
      pending.detach?.(); native.delete(wireId); external.delete(idKey(pending.id));
      const bound = pending.method === "tools/call" ? (big: Frame, originalBytes: number, room: number) => {
        const smaller = boundOversizeToolResult(big, originalBytes, room);
        if (smaller) recordMcpProxyEvent("result_truncated", { server: gate.serverKey, handle, initialized, reason: "frame_limit", where: "down",
          inflight: native.size, wireAgeMs: Date.now() - wireOpenedAt });
        return smaller;
      } : undefined;
      // Only a frame that really went out is acknowledged: a dropped one leaves the stored copy for the repeat to be answered from (G12).
      const written = down({ ...outgoing, id: pending.id }, bound);
      if (!written) return;
      // The result is on the wire to the CLI: the stored copy kept for crash replay is acknowledged (effect ledger G12).
      try { pending.onDelivered?.(); } catch { /* never fails the delivery */ }
    };
    /*
     * The result-boundary hook refused to release this call's result (a login wall the owner must clear, a run being
     * stopped, or the hook itself failing: it asks Main over loopback when the run is hosted by the background service).
     * The result stays withheld either way. What changed is the answer: the wire used to be destroyed, so the proxy child
     * told the model "temporary connection reset - call the tool again" for a call that had already run, every time, with
     * nothing logged (service-owned runs, production 1.3.3, 2026-10-12: 26 of 26 browser / computer-use calls). The call
     * now gets one terminal, machine-readable failure and the wire (and every other call on it) stays. A scope change or
     * a wire that is already closing is still a revocation and still ends the wire.
     */
    const withhold = (error: unknown) => {
      if (closed || lifetime.signal.aborted || error instanceof PreparedMcpScopeChangedError || error instanceof McpProxyCwdChangedError) {
        close(error, "result_boundary"); return;
      }
      const code = safeProxyReason(error);
      recordMcpProxyEvent("result_withheld", { server: gate.serverKey, handle, initialized, reason: error, where: "result_boundary",
        inflight: native.size, wireAgeMs: Date.now() - wireOpenedAt });
      // A sign-in only the owner can do, in the owner's own One turn: the model is told the site and the turn goes on.
      const signIn = isBrowserSignInNeeded(error) ? error : null;
      try {
        deliver({ jsonrpc: "2.0", id: frame.id, result: { isError: true,
          _meta: { agentlasProxyFailure: signIn ? BROWSER_SIGN_IN_NEEDED : "result_withheld", agentlasProxyReason: code },
          content: [{ type: "text", text: signIn ? browserSignInNeededResult(signIn.site, signIn.step)
            : `MCP_PROXY_RESULT_WITHHELD (${code}): the tool ran, but its result was not released to you. Do not repeat the call blindly; its effect may already have happened.` }] } });
      } catch (deliverError) { close(deliverError, "deliver"); }
    };
    // VD: a tool call a subscription CLI made through this proxy that came back without an error is what a local program's keys were waiting for (key-verdict.ts): the same "saved -> connected" as for this app's own calls.
    if (pending.method === "tools/call" && !browserCallFailed(frame) && binding.server.envKeys.length > 0) { try { markKeyProvenNow(binding.server.id); } catch { /* a proof is only ever added */ } }
    if (pending.method === "tools/call" && pending.toolName && gate.beforeMcpToolResult) {
      void (async () => {
        try { await gate.beforeMcpToolResult!({ catalogId: gate.catalogId, toolName: pending.toolName!, isError: browserCallFailed(frame) }); }
        catch (error) { withhold(error); return; }
        try { deliver(); } catch (error) { close(error, "deliver"); }
      })();
    } else {
      try { deliver(); } catch (error) { close(error, "deliver"); }
    }
  };
  // The owner's read-only boundary is real, so a click or page script under it stays refused; what the model was told ("not authorized")
  // did not say why, and it retried browser_evaluate / browser_click 27 times in 7 days, every one on a read run (permissions "read").
  // The code stays the machine-readable cause (_meta.agentlasProxyFailure); the text names the permission and the way out.
  const denyReason: Record<string, string> = {
    read_only_denied: " This turn has read-only permission: the browser may only look (navigate, snapshot, take_screenshot, wait_for, find, console and network reads), not click, type, run page code or upload. Do the reading part and ask the owner to switch to execute permission for the rest; retrying this call will not change that.",
  };
  // `reason` is the approval rule's own line for a call it asks about (money, delete, sending out) that ended without a "yes":
  // what was refused, why (the owner said no / nobody answered / nobody to ask) and what to do next. Empty for every other denial,
  // whose text is unchanged. It is also the machine-readable cause in _meta.
  const deny = (wireId: string, code: string, reason = "") => finish(wireId, { jsonrpc: "2.0", result: { isError: true,
    _meta: { agentlasProxyFailure: code, ...(reason ? { agentlasApprovalRefusal: reason } : {}) },
    content: [{ type: "text", text: `MCP_PROXY_${code.toUpperCase()}: Tool execution was not authorized.${denyReason[code] ?? ""}${reason ? `\n${reason}` : ""}` }] } });
  function query(method: string, params: Frame, signal: AbortSignal): Promise<Frame> {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const id = `${hostPrefix}${++hostSequence}`;
      const abort = () => { const pending = internal.get(id); if (!pending) return; internal.delete(id); pending.cleanup(); reject(new Error("mcp_proxy_query_cancelled"));
        void up({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: id } }).catch(() => {}); };
      const timer = setTimeout(() => { const pending = internal.get(id); if (!pending) return; internal.delete(id); pending.cleanup(); reject(new Error("mcp_proxy_inventory_timeout")); }, 45_000);
      timer.unref?.();
      const cleanup = () => { clearTimeout(timer); signal.removeEventListener("abort", abort); };
      internal.set(id, { resolve, reject, cleanup }); signal.addEventListener("abort", abort, { once: true });
      void up({ jsonrpc: "2.0", id, method, params }).catch(() => { const p = internal.get(id); if (p) { internal.delete(id); p.cleanup(); p.reject(new Error("mcp_proxy_upstream_unavailable")); } });
      if (signal.aborted) abort();
    });
  }
  /*
   * 도구 목록은 호출마다 두 번(승인 전·후) 상류에 다시 묻고 있었다 — 컴퓨터 유즈 248회 호출이면 목록 왕복 ~500회.
   * 연결당 짧게 캐시하고, 상류가 notifications/tools/list_changed 를 보내면 비운다(승인 중 스키마 변경 감지는 유지).
   */
  const INVENTORY_TTL_MS = 30_000;
  // The same listing also carries what each tool says about itself (MCP annotations): kept beside the digest, no extra round trip.
  let inventoryCache: { at: number; digests: Map<string, string>; annotations: Map<string, ApprovalToolAnnotations> } | null = null;
  async function schema(tool: string, signal: AbortSignal): Promise<string> {
    if (!inventoryCache || Date.now() - inventoryCache.at > INVENTORY_TTL_MS) {
      const inventory = await listCompleteToolInventory({ listTools: async (params?: { cursor?: string }) => {
        const page = await query("tools/list", { ...params, ...(envelope ? { _meta: envelope } : {}) }, signal);
        if (page.error || !page.result || !Array.isArray(page.result.tools)) throw new Error("mcp_proxy_inventory_invalid");
        return page.result;
      } } as Parameters<typeof listCompleteToolInventory>[0], signal);
      const digests = new Map<string, string>();
      const counts = new Map<string, number>();
      const annotations = new Map<string, ApprovalToolAnnotations>();
      for (const row of inventory.tools) {
        counts.set(row.name, (counts.get(row.name) ?? 0) + 1); digests.set(row.name, mcpToolSchemaDigest(row));
        const marks = approvalToolAnnotations((row as { annotations?: unknown }).annotations);
        if (marks) annotations.set(row.name, marks);
      }
      for (const [name, n] of counts) if (n !== 1) { digests.delete(name); annotations.delete(name); }
      inventoryCache = { at: Date.now(), digests, annotations };
    }
    const digest = inventoryCache.digests.get(tool);
    if (!digest) throw new Error("mcp_proxy_tool_unavailable");
    return digest;
  }
  async function toolCall(wireId: string, frame: Frame, signal: AbortSignal): Promise<void> {
    try {
      const tool = frame.params?.name, args = frame.params?.arguments ?? {};
      if ((!initialized && !modernEnvelope(frame)) || typeof tool !== "string" || !tool || !args || typeof args !== "object" || Array.isArray(args)) throw new Error("mcp_proxy_call_invalid");
      if(gate.historyRuntimeFence){assertHistoryRuntimeFence(gate.historyRuntimeFence);gate.historyRuntimeFence.assertTool(historyToolInput(frame));}
      if (gate.toolSurface && !gate.toolSurfaceDeferred && !gate.toolSurface.includes(tool)) { deny(wireId, "tool_surface_denied"); return; }
      if (!graphAllows(gate, tool)) { deny(wireId, "plan_denied"); return; }
      // A connected app that lives on the server: only a tool the stored list marked as a read is one (harness/host-call-ticket.ts); every other is a change.
      const mutating = hostToolIsRead(gate.serverKey, tool) ? false : policy.mutating({ catalogId: gate.catalogId, toolName: tool, args });
      if ((gate.simulation && mutating) || (gate.planMode && policy.planMutating({ authority: gate.planReadAuthority, toolName: tool, args }))) { deny(wireId, "plan_denied"); return; }
      // Read-only observation profile: fail closed if the policy is missing, and deny before any
      // arbiter or durable consent rule can answer (a saved "always allow" never turns a look into a click).
      if (gate.readOnlyBrowser && (!policy.readOnlyMutating || policy.readOnlyMutating({ toolName: tool, args }))) { deny(wireId, "read_only_denied"); return; }
      const digest = await schema(tool, signal); validate(); signal.throwIfAborted();
      const ask: RuntimeToolPermissionAsk = { runtime: gate.runtime, sessionKey: gate.sessionKey,
        tool: `mcp__${gate.serverKey}__${tool}`, kind: "other", cwd: gate.cwd, permission: gate.permission,
        chatId: gate.chatId, unattended: gate.unattended, mutating, signal, ...(gate.planMode ? { planMode: true as const } : {}),
        // For the approval rule only: where the tool comes from (Main's registry identity) and what it says about itself.
        catalogId: gate.catalogId ?? null, annotations: (hostCallMarks(gate.serverKey, tool, args)?.costsMoneyHint === true ? { ...(inventoryCache?.annotations.get(tool) ?? {}), costsMoneyHint: true as const } : inventoryCache?.annotations.get(tool)) ?? null,
        // The gateway tool of a tool.call (reached through this proxy in plan mode and the history fence): the port asks the connector tool's own rule next.
        ...(gate.catalogId === "agentlas-turn" && tool === "harness_call" && (args as { operation?: unknown }).operation === "tool.call" ? { portAsksItsOwnRule: true as const } : {}) };
      bindMainToolConsentResource(ask, { tool: ask.tool, target: preparedMcpConsentResource(binding, binding.server), schema: digest, arguments: args });
      bindPreparedMcpProxyAsk(ask, binding);
      // Read apart from the ask: a command among the arguments is no reason for a card (the approval rule would read a delete in it), only for what no run may do.
      const refused = everyModeRefusalText({ tool: ask.tool, arguments: args, elsewhere: mcpServerIsElsewhere(binding.server) });
      if (refused) { deny(wireId, "policy_denied", refused); return; }
      const arbiter = getRuntimeToolPermissionArbiter();
      registerSlotLeaseSignal(signal, gate.slotLease); // N0b: a card raised for this call lets the building turn's run slot go
      // An in-process-loop runtime already asked this exact change in its own window (harness/loop-approval-note.ts): the same card is not asked a second time. No note = asked here, as before.
      const loopAsked = mutating && RUNTIME_MCP_SUPPORT[gate.runtime as RuntimeKind]?.delivery === "in-process-loop" && consumeLoopApproval(gate.serverKey, tool, args, Date.now(), gate.slotLease);
      const decision = loopAsked ? "allow_once" as const : arbiter ? await arbiter(ask) : defaultRuntimeToolPermission(ask);
      signal.throwIfAborted(); validate();
      if (decision === "deny") { deny(wireId, "policy_denied", toolApprovalRefusalText(ask)); return; }
      // The approval window answered "go" for this exact call: the connected-app bridge may send it as a change (it reads this record once).
      if (mutating) grantHostCall(gate.serverKey, tool, args);
      if (await schema(tool, signal) !== digest) { deny(wireId, "schema_changed"); return; }
      signal.throwIfAborted(); validate();
      const pending = native.get(wireId); if (!pending) return;
      // Pre-effect checkpoint (harness/effect-ledger.ts) for mutating calls: begun before the frame goes upstream,
      // settled from the same terminal hook the effect receipt uses (a cut wire after send is uncertain).
      // An in-process Main loop (API and local-model runtimes) already checkpointed this exact call under its own run
      // (local-tool-loop.ts, same chat + tool + arguments key) before it reached this proxy. A second begin under the
      // proxy's run found the loop's unsettled begin and answered EFFECT_UNCERTAIN to every mutating call (measured
      // 2026-10-28: an ollama turn on the shared chain, every host-server call). One checkpoint per effect: the loop's.
      if (mutating && RUNTIME_MCP_SUPPORT[gate.runtime as RuntimeKind]?.delivery !== "in-process-loop") {
        const ledger = await import("../harness/effect-ledger");
        const begun = await ledger.beginEffect({ surface: "mcp-proxy", chatId: gate.chatId ?? null, run: ledger.effectRunId(gate),
          tool: `mcp:${gate.catalogId ?? gate.serverKey}:${tool}`, args });
        signal.throwIfAborted(); validate();
        if (begun.status === "uncertain_prior") {
          finish(wireId, { jsonrpc: "2.0", result: { isError: true, _meta: { agentlasProxyFailure: "effect_uncertain" },
            content: [{ type: "text", text: begun.content }] } });
          return;
        }
        if (begun.status === "replayed") {
          // Settled before a crash, never delivered: answer with the stored (redacted) result instead of executing again.
          let stored: Record<string, any>;
          try { const parsed = JSON.parse(begun.content); stored = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : { content: [{ type: "text", text: begun.content }] }; }
          catch { stored = { content: [{ type: "text", text: begun.content }] }; }
          const priorRef = begun.priorRef;
          pending.onDelivered = () => { void ledger.acknowledgeEffect(priorRef).catch(() => undefined); };
          finish(wireId, { jsonrpc: "2.0", result: { ...stored, _meta: { ...(stored._meta ?? {}), agentlasReplayed: true, replayed: true } } });
          return;
        }
        const inner = pending.effect;
        let wentUpstream = false;
        pending.effect = {
          dispatched: () => { wentUpstream = true; inner?.dispatched(); },
          finish: (terminal?: Record<string, any>) => {
            inner?.finish(terminal);
            const result = terminal?.result;
            const state = !wentUpstream ? "failed" : !terminal ? "uncertain"
              : terminal.error != null || result?.isError === true ? "failed" : "settled";
            let stored: string | undefined;
            if (state === "settled" && result && typeof result === "object") { try { stored = JSON.stringify(result); } catch { stored = undefined; } }
            const ref = begun.ref;
            const written = ledger.settleEffect(ref, state, stored !== undefined ? { result: stored } : undefined).catch(() => false);
            // Delivery (down) follows this hook synchronously; the ack waits for the settle row so it never races it.
            if (stored !== undefined) pending.onDelivered = () => { void written.then((ok) => ok ? ledger.acknowledgeEffect(ref) : false).catch(() => undefined); };
          },
        };
      }
      const send=async()=>{pending.sent=true;pending.effect?.dispatched();if(gate.catalogId==="agentlas-browser")pending.browserCall={frame,mutating,laddered:false};await up({...frame,id:wireId});};
      if(gate.historyRuntimeFence){
        const response=await gate.historyRuntimeFence.withMcpToolCall(historyToolInput(frame,digest),async()=>{
          let resolve!:(value:Frame)=>void,reject!:(error:unknown)=>void;const result=new Promise<Frame>((yes,no)=>{resolve=yes;reject=no;});pending.historyUpstream={resolve,reject};
          try{return (await Promise.all([send(),result]))[1];}finally{pending.historyUpstream=undefined;}
        });
        finishNow(wireId,response);
      }else await send();
    } catch { deny(wireId, signal.aborted ? "cancelled" : "scope_or_schema_unavailable"); }
  }
  async function receive(frame: Frame): Promise<void> {
    validate(frame?.method==="notifications/cancelled");
    if (!frame || typeof frame !== "object" || Array.isArray(frame) || frame.jsonrpc !== "2.0") throw new Error("mcp_proxy_frame_invalid");
    // (read before the parked-upstream branch below: a wire that adopts a parked upstream answers its initialize there)
    if (frame.method === "initialize" && frame.params?.clientInfo?.name === "agentlas-desktop") appOwnWire = true;
    // A server that refused the modern probe is greeted with initialize next: from then on the wire is an initialize one.
    if (frame.method === "initialize" && !appOwnWire && gate.catalogId === EARLY_UPSTREAM && frame.params && typeof frame.params === "object") lastGreeting.set(greetingKey(gate), { params: frame.params, ...(noDiscover ? { noDiscover } : {}) });
    if (frame.method === "initialize") envelope = null; else if (frame.id !== undefined) envelope = modernEnvelope(frame) ?? envelope;
    if (adopted?.noDiscover && frame.method === "server/discover" && (typeof frame.id === "string" || typeof frame.id === "number")) {
      // A client of both eras asks this first: the parked server's own answer, and it stays parked for the greeting that follows.
      noDiscover = adopted.noDiscover;
      down({ jsonrpc: "2.0", id: frame.id, error: noDiscover });
      return;
    }
    if (adopted) {
      const parked = adopted; adopted = null;
      if (frame.method === "initialize" && (typeof frame.id === "string" || typeof frame.id === "number")
        && stableKey(frame.params) === parked.paramsKey) {
        // Same client, same handshake: the parked server already answered it
        // once. Never send a second initialize to a live MCP session.
        upstreamInit = parked; initialized = true; swallowInitialized = true;
        down({ jsonrpc: "2.0", id: frame.id, result: surfaceGreeting(parked.result) });
        return;
      }
      early = null; // a server still being started for the known greeting ends by itself (openEarly): this client does not wait for it
      swapping = (async () => {
        const stale = transport; transport = null;
        if (stale) { detachTransport(stale); void stale.close().catch(() => {}); }
        await spawnUpstream();
        swapping = null;
      })();
      swapping.catch((error) => close(error, "upstream_swap"));
    }
    if (swallowInitialized) {
      swallowInitialized = false;
      if (frame.method === "notifications/initialized" && frame.id === undefined) return;
    }
    if (early && frame.method === "tools/list" && frame.params?.cursor === undefined && (typeof frame.id === "string" || typeof frame.id === "number")) {
      down(surfaceToolList({ jsonrpc: "2.0", id: frame.id, result: early.tools }));
      return;
    }
    if (typeof frame.method === "string" && frame.method !== "server/discover" && !REUSE_SAFE_CLIENT_METHODS.has(frame.method)) reusable = false;
    if (typeof frame.method !== "string") {
      const original = serverRequests.get(idKey(frame.id));
      if (original === undefined) throw new Error("mcp_proxy_response_unmatched");
      serverRequests.delete(idKey(frame.id)); serverRequestIds.delete(idKey(original)); await up({ ...frame, id: original }); return;
    }
    if (frame.method === "notifications/cancelled") {
      const wireId = external.get(idKey(frame.params?.requestId));
      const pending = wireId ? native.get(wireId) : null;
      pending?.controller?.abort(new Error("mcp_proxy_call_cancelled"));
      if (wireId && pending?.sent) await up({ ...frame, params: { ...frame.params, requestId: wireId } });
      return;
    }
    if (frame.id === undefined) { if (frame.method === "tools/call") throw new Error("mcp_proxy_call_id_required"); await up(frame); return; }
    if ((typeof frame.id !== "string" && typeof frame.id !== "number") || external.has(idKey(frame.id))) throw new Error("mcp_proxy_request_id_invalid");
    const wireId = `client:${randomUUID()}`;
    const controller = frame.method === "tools/call" ? new AbortController() : undefined;
    const abort = () => controller?.abort(lifetime.signal.reason);
    if (controller) lifetime.signal.addEventListener("abort", abort, { once: true });
    const tool = frame.params?.name, args = frame.params?.arguments ?? {};
    const effect = controller && typeof tool === "string" && args && typeof args === "object" && !Array.isArray(args)
      ? beginMainMcpEffect(binding, tool, args, isCanonicalSystemTimeMcpServer(binding.server) ? "time"
        : gate.planReadAuthority === "agentlas-browser" ? "native-browser" : null) : undefined;
    native.set(wireId, { id: frame.id, method: frame.method, controller, sent: !controller, effect,
      ...(controller && typeof tool === "string" ? { toolName: tool } : {}),
      ...(frame.method === "initialize" ? { initParamsKey: stableKey(frame.params) } : {}),
      ...(controller ? { detach: () => lifetime.signal.removeEventListener("abort", abort) } : {}) });
    external.set(idKey(frame.id), wireId);
    if (controller) { void toolCall(wireId, frame, controller.signal); return; }
    await up({ ...frame, id: wireId });
  }
  /** The model-facing tools/list reply, trimmed to the wire's tool surface; every other wire is untouched. */
  function surfaceToolList(frame: Frame): Frame {
    const surface = gate.toolSurface;
    if (!surface || frame.error || !Array.isArray(frame.result?.tools)) return frame;
    if (appOwnWire && gate.toolSurfaceDeferred) return frame;
    return { ...frame, result: { ...frame.result, tools: frame.result.tools.filter((tool: { name?: unknown }) => typeof tool?.name === "string" && surface.includes(tool.name)) } };
  }
  /** The model-facing greeting: the hephaestus-network instructions name only tools this wire carries. */
  function surfaceGreeting(result: Frame["result"]): Frame["result"] {
    const surface = gate.toolSurface;
    if (!surface || gate.toolSurfaceDeferred || typeof result?.instructions !== "string") return result;
    const instructions = instructionsForSurface(result.instructions, surface);
    return instructions === result.instructions ? result : { ...result, instructions };
  }
  /** A subscription's name as the client knows it: the id of its own listen request, not the one this relay sent upstream. */
  function clientSubscription(frame: Frame, part: "params" | "result"): Frame {
    const meta = frame[part]?._meta, original = typeof meta?.[SUBSCRIPTION_ID] === "string" ? native.get(meta[SUBSCRIPTION_ID]) : undefined;
    return original ? { ...frame, [part]: { ...frame[part], _meta: { ...meta, [SUBSCRIPTION_ID]: original.id } } } : frame;
  }
  function attachUpstream(upstream: Transport): void {
    upstream.onclose = () => { if (transport === upstream) close("upstream_transport_closed", "upstream"); };
    upstream.onerror = (error) => { if (transport === upstream) close(error instanceof Error ? `upstream_transport_error:${error.message}` : "upstream_transport_error", "upstream"); };
    upstream.onmessage = message => {
      const frame = message as Frame;
      if (closed || transport !== upstream) return;
      if (typeof frame.method === "string") {
        if(gate.historyRuntimeFence){try{assertHistoryRuntimeFence(gate.historyRuntimeFence);gate.historyRuntimeFence.assertMcpMethod(frame.method);if(frame.id!==undefined)throw new Error("history_native_upstream_request_unavailable");}catch{close("history_native_upstream_method_denied","upstream");return;}}
        if (frame.id !== undefined) {
          // The upstream may cache this client's answer (roots, sampling):
          // never hand that session to a later client.
          reusable = false;
          if (serverRequestIds.has(idKey(frame.id))) { close("server_request_duplicate", "upstream"); return; }
          const id = `server:${randomUUID()}`;
          serverRequests.set(idKey(id), frame.id); serverRequestIds.set(idKey(frame.id), id); down({ ...frame, id });
        } else if (frame.method === "notifications/cancelled") {
          const id = serverRequestIds.get(idKey(frame.params?.requestId));
          if (id) down({ ...frame, params: { ...frame.params, requestId: id } });
        } else {
          if (frame.method === "notifications/tools/list_changed") inventoryCache = null;
          down(clientSubscription(frame, "params"));
        }
        return;
      }
      const host = internal.get(String(frame.id));
      if (host) { internal.delete(String(frame.id)); host.cleanup(); host.resolve(frame); return; }
      // A cancelled/timed-out inventory request can legitimately answer late.
      // The per-connection issued-id range retires it without retaining a set
      // proportional to lifetime tool count or disturbing unrelated waiters.
      if (typeof frame.id === "string" && frame.id.startsWith(hostPrefix)) {
        const sequence = Number(frame.id.slice(hostPrefix.length));
        if (Number.isSafeInteger(sequence) && sequence > 0 && sequence <= hostSequence) return;
      }
      const pending = native.get(String(frame.id));
      if (!pending) { close("upstream_response_unmatched", "upstream"); return; }
      if (pending.method === "server/discover") {
        noDiscover = refusalOfDiscover(frame.error);
        if (!noDiscover) reusable = false;
      }
      if (pending.method === "initialize" && !frame.error) {
        if (typeof frame.result?.protocolVersion === "string") transport?.setProtocolVersion?.(frame.result.protocolVersion);
        initialized = true;
        // Exactly one successful handshake per upstream may be replayed.
        if (upstreamInit || !pending.initParamsKey) reusable = false;
        else upstreamInit = { paramsKey: pending.initParamsKey, result: frame.result, ...(noDiscover ? { noDiscover } : {}) };
      }
      if (pending.method === "tools/list") rememberAnswers(frame);
      finish(String(frame.id), pending.method === "tools/list" ? surfaceToolList(frame)
        : (pending.method === "initialize" || pending.method === "server/discover") && !frame.error ? { ...frame, result: surfaceGreeting(frame.result) } : clientSubscription(frame, "result"));
    };
  }
  /** Only the server that is started early, only a complete list, and only next to the greeting it belongs to. */
  function rememberAnswers(frame: Frame): void {
    if (gate.catalogId !== EARLY_UPSTREAM || gate.historyRuntimeFence || appOwnWire || !upstreamInit || frame.error
      || !Array.isArray(frame.result?.tools) || frame.result.nextCursor !== undefined) return;
    const target = targetKey(binding);
    if (target) { readKept(); knownAnswers.set(greetingKey(gate), { target, init: upstreamInit, tools: frame.result }); keepKnown(); }
  }
  /** Opens the wire on remembered answers while the server starts; false when there are none for exactly this program. */
  function openEarly(): boolean {
    const known = entry.warming && !gate.historyRuntimeFence ? knownAnswers.get(greetingKey(gate)) : undefined;
    if (!known || known.target !== targetKey(binding)) return false;
    early = known; adopted = known.init;
    swapping = (async () => {
      await entry.warming;
      if (early !== known) { // the client greeted differently and has a server of its own by now
        const unused = takeIdleUpstream(entry, binding, generation!, gate);
        if (unused) void unused.transport.close().catch(() => {});
        return;
      }
      validate();
      const idle = takeIdleUpstream(entry, binding, generation!, gate);
      if (!idle || stableKey(idle.init.result) !== stableKey(known.init.result)) {
        if (idle) void idle.transport.close().catch(() => {});
        knownAnswers.delete(greetingKey(gate)); keepKnown();
        throw new Error("mcp_proxy_early_answers_stale");
      }
      transport = idle.transport; attachUpstream(idle.transport);
      swapping = null; early = null;
      const listed = await query("tools/list", {}, lifetime.signal).catch(() => null); // only a comparison: its failure is no reason to end the wire
      if (!listed || listed.error || !Array.isArray(listed.result?.tools) || stableKey(listed.result) === stableKey(known.tools)) return;
      knownAnswers.set(greetingKey(gate), { ...known, tools: listed.result }); keepKnown();
      inventoryCache = null;
      down({ jsonrpc: "2.0", method: "notifications/tools/list_changed" });
    })();
    swapping.catch((error) => close(error, "early_answers"));
    return true;
  }
  async function spawnUpstream(): Promise<void> {
    const scoped = preparedMcpScopedCredential(binding);
    const target = scoped ? preparedMcpTargetTransport(binding,binding.server) : null;
    if(scoped && target?.kind!=="http")throw new Error("one_mcp_scoped_proxy_unavailable");
    const upstream = scoped && target?.kind==="http"
      ? new ScopedHTTPClientTransport(new URL(target.url),{fetch:scoped.fetch,reconnectionOptions:{maxRetries:0,initialReconnectionDelay:1000,maxReconnectionDelay:1000,reconnectionDelayGrowFactor:1}})
      : await createPreparedMcpTargetTransport(binding, lifetime.signal, entry.cwd.path);
    upstreamStats.spawned++;
    if (closed) { void upstream.close().catch(() => {}); throw new Error("mcp_proxy_closed"); }
    transport = upstream; validate();
    attachUpstream(upstream);
    await upstream.start(); validate();
  }
  req.pause();
  void (async () => {
    validate();
    const opened = openEarly();
    if (!opened && entry.warming) { await entry.warming; validate(); }
    const idle = opened ? null : takeIdleUpstream(entry, binding, generation, gate);
    if (opened) { /* the server joins when it is there */ } else if (idle) {
      transport = idle.transport; adopted = idle.init;
      attachUpstream(idle.transport);
      validate();
    } else {
      await spawnUpstream();
    }
    if (gate.catalogId === "agentlas-browser") {
      void import("../browser/fallback-ladder-runtime").then(({ noteBrowserBridgeWire }) =>
        noteBrowserBridgeWire("reopened", { chatId: gate.chatId ?? null, handle, inflight: 0 })).catch(() => undefined);
    }
    res.writeHead(200, {
      "content-type": "application/x-ndjson",
      "cache-control": "no-store",
      // The native proxy child compares this before replaying frames queued
      // during a closed/rebound wire. A new generation never inherits them.
      "x-agentlas-mcp-proxy-generation": generation,
    }); res.flushHeaders();
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => {
      buffer += chunk;
      if (Buffer.byteLength(buffer) > MAX_FRAME_BYTES) { close("frame_limit", "read"); return; }
      let newline: number;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline); buffer = buffer.slice(newline + 1);
        if (!line.trim()) continue;
        try { void receive(JSON.parse(line)).catch((error) => close(error, "receive")); } catch { close("frame_invalid", "read"); return; }
      }
    });
    req.resume();
  })().catch((error) => close(error, "open"));
}

/** Automatic retry is narrower than read permission. Navigation/history,
 * tab creation/selection/closing and arbitrary code may change browser state
 * even when ordinary permission policy classifies them as reads. */
function browserRequestReplaySafe(frame: Frame): boolean {
  if (frame.method !== "tools/call" || typeof frame.params?.name !== "string") return false;
  const args = frame.params.arguments ?? {};
  if (!args || typeof args !== "object" || Array.isArray(args)) return false;
  const a = args as Record<string, unknown>;
  const keys = (...allowed: string[]) => Object.keys(a).every(key => allowed.includes(key));
  const optional = (key: string, type: string) => a[key] === undefined || typeof a[key] === type;
  switch (frame.params.name) {
    case "browser_tabs": return keys("action") && a.action === "list";
    case "browser_snapshot": return keys("target", "depth", "boxes")
      && optional("target", "string") && optional("boxes", "boolean")
      && (a.depth === undefined || (Number.isSafeInteger(a.depth) && Number(a.depth) >= 0));
    case "browser_find": return keys("text", "regex")
      && optional("text", "string") && optional("regex", "string")
      && ((typeof a.text === "string" && Boolean(a.text) && a.regex === undefined)
        || (typeof a.regex === "string" && Boolean(a.regex) && a.text === undefined));
    case "browser_take_screenshot": return keys("element", "target", "type", "fullPage", "scale")
      && optional("element", "string") && optional("target", "string") && optional("fullPage", "boolean")
      && (a.type === undefined || a.type === "png" || a.type === "jpeg")
      && (a.scale === undefined || (typeof a.scale === "number" && Number.isFinite(a.scale) && a.scale > 0));
    case "browser_wait_for": return keys("time", "text", "textGone")
      && optional("text", "string") && optional("textGone", "string")
      && (a.time === undefined || (typeof a.time === "number" && Number.isFinite(a.time) && a.time >= 0));
    case "browser_console_messages": return keys("level", "all") && optional("all", "boolean")
      && (a.level === undefined || ["error", "warning", "info", "debug"].includes(String(a.level)));
    case "browser_network_requests": return keys("static", "filter")
      && optional("static", "boolean") && optional("filter", "string");
    case "browser_network_request": return keys("index", "part") && Number.isSafeInteger(a.index) && Number(a.index) > 0
      && (a.part === undefined || ["request-headers", "request-body", "response-headers", "response-body"].includes(String(a.part)));
    case "browser_skill_list": return keys();
    default: return false;
  }
}
