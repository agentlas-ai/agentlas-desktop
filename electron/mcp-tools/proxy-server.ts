import { handleMcpProxyBridge, stopMcpProxySessions } from "./proxy-session";
// MCP 프록시 서버 — 등록된 stdio wire의 실제 upstream과 도구 승인을 Main이 소유한다.
//
// 판단은 새로 만들지 않는다. ACP·로컬 루프와 **같은 중재자 한 벌**
// (runtime/tool-approval.ts)이 답을 낸다 — 승인 정책이 표면마다 갈리면 사용자가
// 한 곳에서 거절한 것이 다른 곳에서 통과한다.
//
// 형태는 browser/approval-server.ts 선례를 따른다(127.0.0.1 임의 포트 + 토큰 +
// 인스턴스별 정보 파일). 다른 점은 하나뿐이다: 이쪽은 **모든 MCP 도구 호출**을 받는다.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { mcpProxyControlInfoPath } from "./proxy-channel";
import { readOnlyBrowserToolIsMutating } from "../../shared/read-only-browser-tools";
import { oneGraphReadPermissionCall } from "../../shared/one-graph-tool-permission";
import { harnessCallIsEffectFreeRead, harnessCallIsReadPermissionTerminal } from "../harness/capability-ports";
import {
  defaultRuntimeToolPermission,
  getRuntimeToolPermissionArbiter,
  type RuntimeToolPermissionAsk,
  approvalWireClosedReason,
} from "../runtime/tool-approval";
import { secretEquals } from "../security/secret-equals";
import { decideShellDelete } from "../runtime/shell-delete-gate";

let server: http.Server | null = null;
let boundPort = 0;
let token = "";
let starting: Promise<number> | null = null;
let pendingServer: http.Server | null = null;
let pendingResolve: ((port: number) => void) | null = null;
let generation = 0;
/**
 * True from stopMcpProxyApprovalServer() until the next explicit start: the host is shutting this gate down (app quit, daemon
 * drain, managed host stop). ensureMcpProxyApprovalServer never re-opens a retired gate, so a run that is still preparing while
 * the host quits keeps failing closed instead of re-binding a loopback port nobody will stop again.
 */
let retired = false;

function readBody(req: http.IncomingMessage, maxBytes = 256 * 1024): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (c: Buffer) => {
      total += c.length;
      if (total <= maxBytes) chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", () => resolve(""));
  });
}

interface ProxyApprovalRequest {
  /** 프록시가 대변하는 서버 키 — `mcp__<서버>__<도구>` 의 앞부분. */
  serverKey?: string;
  toolName?: string;
  sessionKey?: string;
  runtime?: string;
  permission?: RuntimeToolPermissionAsk["permission"];
  simulation?: boolean;
  planMode?: boolean;
  planReadAuthority?: "agentlas-browser" | "cua-driver";
  planArguments?: unknown;
  cwd?: string;
  chatId?: string;
  unattended?: boolean;
  /** Registry identity resolved by Main for this exact stdio server. */
  catalogId?: string | null;
}

/*
 * Read permission must still be able to inspect the web.  MCP itself has no
 * standard mutation annotation, so the safe answer is an exact allowlist for
 * the one browser runtime Main owns.  Everything else remains mutating by
 * default.  In particular click/type/evaluate/replay are deliberately absent:
 * a simulation may load and inspect X without being able to like, post, upload,
 * or run page JavaScript.
 */
const AGENTLAS_BROWSER_READ_TOOLS = new Set([
  "browser_tabs",
  "browser_console_messages",
  "browser_find",
  "browser_hover",
  "browser_navigate",
  "browser_navigate_back",
  "browser_network_request",
  "browser_network_requests",
  "browser_snapshot",
  "browser_take_screenshot",
  "browser_wait_for",
  "browser_skill_list",
  // Posts one owner card in this chat; the owner's own press presents the page.
  "browser_show_owner",
]);

// Native observation calls cannot change host state. Keep this list exact;
// focus, pointer, keyboard, scroll and element actions remain mutating.
const AGENTLAS_COMPUTER_USE_READ_TOOLS = new Set([
  "computer_status",
  "list_apps",
  "get_screen",
  "get_app_state",
]);

export function mcpToolIsMutating(input: {
  catalogId?: string | null;
  toolName: string;
  args?: unknown;
}): boolean {
  const browserRead = input.catalogId === "agentlas-browser"
    && AGENTLAS_BROWSER_READ_TOOLS.has(input.toolName);
  const nativeRead = input.catalogId === "cua-driver"
    && AGENTLAS_COMPUTER_USE_READ_TOOLS.has(input.toolName);
  // The app's two built-in servers whose tools only read (closed lists, literal ids, inside the function because gates lift it out of
  // the file). `filesystem` is the trusted catalog install (a custom server never carries a catalog id; mcp-config.ts scopes its one
  // allowed root to the run's folder), and write_file / edit_file / create_directory / move_file stay effects. `agentlas-time` is
  // the app's own clock (mcp-config.ts offers it only for its canonical launch): reading the time and converting it change nothing.
  // Before this, a plain read_text_file or list_directory was an "effect": a read-permission turn waited on a card nobody saw
  // (approval_declined) and a write turn checkpointed it, so its identical repeat was refused EFFECT_UNCERTAIN (21 events, 2026-10).
  const filesystemRead = input.catalogId === "filesystem" && ["read_file", "read_text_file", "read_media_file", "read_multiple_files",
    "list_directory", "list_directory_with_sizes", "directory_tree", "search_files", "get_file_info", "list_allowed_directories"].includes(input.toolName);
  const timeRead = input.catalogId === "agentlas-time" && (input.toolName === "get_current_time" || input.toolName === "convert_time");
  // agentlas-ui's tools return constant reference text: no input, no effect.
  // (Literal ids, as for the other reads here: gates lift this function out of the file.)
  const uiSchemaRead = input.catalogId === "agentlas-ui" && (input.toolName === "read_ui_schema" || input.toolName === "read_surface_protocol" || input.toolName === "read_automation_protocol");
  // agentlas-turn memory_ticket (and its old name memory_note) writes the owner's own memory on this computer only (ask_form a choice card for the person) in this run (Main re-checks the run capability and
  // a read-permission turn answers every ticket not_here and writes nothing): no outward effect, so it needs no write approval.
  // memory_search / memory_get (K4b) only read what the turn's own recall could read: no effect either.
  const turnNoteRead = input.catalogId === "agentlas-turn" && (input.toolName === "memory_ticket" || input.toolName === "memory_note" || input.toolName === "ask_form" || input.toolName === "memory_search" || input.toolName === "memory_get");
  // harness_search / harness_describe are inert discovery (no install, login or run).
  const harnessRead = input.catalogId === "agentlas-turn" && (input.toolName === "harness_search" || input.toolName === "harness_describe");
  // Stopping an exact bound target stays reachable after permission drops, for any port that declares it
  // (harness/capability-ports.ts terminalUnderReadPermission). The port's handler still checks the captured owner and refuses
  // dry runs; no enable/edit alias is admitted.
  const terminalStop = input.catalogId === "agentlas-turn" && input.toolName === "harness_call" && harnessCallIsReadPermissionTerminal(input.args);
  // A read through the one gateway, told apart by its own arguments: every runtime applies what codex-mcp-admission.ts applies on Codex,
  // so a read-permission turn never waits on a card for it. A call without arguments stays an effect.
  const gatewayRead = input.catalogId === "agentlas-turn" && input.toolName === "harness_call" && harnessCallIsEffectFreeRead(input.args);
  return !(browserRead || nativeRead || filesystemRead || timeRead || uiSchemaRead || turnNoteRead || harnessRead || terminalStop || gatewayRead || oneGraphReadPermissionCall(input));
}

/** Plan observation authority is minted from the actual host launcher, not a
 * catalog label. Closed arguments prevent read tools' save/close overloads. */
export function planMcpToolIsMutating(input: {
  authority?: unknown; toolName: string; args?: unknown;
}): boolean {
  const args = input.args;
  if (!args || typeof args !== "object" || Array.isArray(args)) return true;
  const a = args as Record<string, unknown>;
  const keys = (...allowed: string[]) => Object.keys(a).every(key => allowed.includes(key));
  const optional = (key: string, type: string) => a[key] === undefined || typeof a[key] === type;
  if (input.authority === "cua-driver") {
    // Only argument-free status/list observation is admitted here. Other native
    // methods retain their ordinary approval behavior outside Plan.
    return !(["computer_status", "list_apps"].includes(input.toolName) && keys());
  }
  if (input.authority !== "agentlas-browser") return true;
  switch (input.toolName) {
    case "browser_tabs": return !(keys("action") && a.action === "list");
    case "browser_snapshot": return !(keys("target", "depth", "boxes")
      && optional("target", "string") && optional("boxes", "boolean")
      && (a.depth === undefined || (Number.isSafeInteger(a.depth) && Number(a.depth) >= 0)));
    case "browser_network_request": return !(keys("index", "part")
      && Number.isSafeInteger(a.index) && Number(a.index) > 0
      && (a.part === undefined || ["request-headers", "request-body", "response-headers", "response-body"].includes(String(a.part))));
    case "browser_network_requests": return !(keys("static", "filter")
      && optional("static", "boolean") && optional("filter", "string"));
    case "browser_console_messages": return !(keys("level", "all") && optional("all", "boolean")
      && (a.level === undefined || ["error", "warning", "info", "debug"].includes(String(a.level))));
    default: return true;
  }
}

// The read-only observation browser profile lives in shared/read-only-browser-tools.ts
// (pure; the effect-boundary reader uses it too). Re-exported here for existing importers.
export { READ_ONLY_BROWSER_TOOLS, readOnlyBrowserToolIsMutating } from "../../shared/read-only-browser-tools";

/**
 * A simulation is already an explicit promise that external state will not be
 * changed. Asking the user to approve a mutating call at this point both breaks
 * that promise and leaves unattended graphs waiting forever. Deny it locally;
 * read-only browser inspection continues through the normal arbiter.
 */
export function mcpToolDeniedBySimulation(input: {
  simulation?: boolean;
  catalogId?: string | null;
  toolName: string;
}): boolean {
  return input.simulation === true && mcpToolIsMutating(input);
}

/**
 * 프록시 요청 하나를 중재자에게 묻는다. 중재자가 없거나 던지면 **거부**다 —
 * 실패가 허용으로 바뀌는 순간 이 관문은 없느니만 못하다(acp.ts·local-tool-loop 과 같은 규칙).
 */
async function decide(parsed: ProxyApprovalRequest, closed?: AbortSignal): Promise<"allow" | "deny"> {
  const toolName = parsed.toolName?.trim();
  if (!toolName) return "deny";
  if (mcpToolDeniedBySimulation({
    simulation: parsed.simulation,
    catalogId: parsed.catalogId,
    toolName,
  })) return "deny";
  if (parsed.planMode === true && planMcpToolIsMutating({
    authority: parsed.planReadAuthority, toolName, args: parsed.planArguments,
  })) return "deny";
  const serverKey = parsed.serverKey?.trim() || "mcp";
  const ask: RuntimeToolPermissionAsk = {
    runtime: parsed.runtime?.trim() || "mcp-proxy",
    sessionKey: parsed.sessionKey?.trim() || `mcp-proxy:${serverKey}`,
    // 사용자에게는 런타임이 부르는 이름 그대로 보여야 한다 — 승인 카드와 도구 목록의
    // 이름이 다르면 무엇을 허용하는지 알 수 없다.
    tool: `mcp__${serverKey}__${toolName}`,
    // MCP 도구 정의에는 표준 mutation 칸이 없다. Main이 소유한 정확한 브라우저
    // catalog만 위의 보수적 읽기 목록을 쓰고, 나머지는 전부 변이로 본다.
    kind: "other",
    cwd: parsed.cwd,
    permission: parsed.permission,
    ...(parsed.planMode === true ? { planMode: true as const } : {}),
    mutating: mcpToolIsMutating({ catalogId: parsed.catalogId, toolName }),
    ...(parsed.chatId ? { chatId: parsed.chatId } : {}),
    ...(parsed.unattended ? { unattended: true as const } : {}),
    ...(closed ? { closed } : {}),
  };
  const arbiter = getRuntimeToolPermissionArbiter();
  if (!arbiter) return defaultRuntimeToolPermission(ask) === "deny" ? "deny" : "allow";
  try {
    return (await arbiter(ask)) === "deny" ? "deny" : "allow";
  } catch {
    return "deny";
  }
}

/**
 * The /bridge/ wire is one long-lived POST whose body is the client's MCP stream. Node's http server
 * aborts any request whose body has not finished within requestTimeout (default 300 s, checked every
 * 30 s), so every bridge was cut about every 5.5 min: main.log 2026-09-28 shows
 * "bridge closed … reason=wire_aborted" per handle at :06:53 :12:23 :17:53 :23:23 :28:53, and a Threads
 * automation call in flight at 15:31:54.124Z failed with "agentlas proxy reconnecting
 * (bridge_response_error)" 4 ms after its wire was aborted. The server is loopback-only and every
 * request carries the bearer token; headersTimeout still bounds a client that never sends headers.
 */
export function allowLongLivedBridgeWires(srv: http.Server): http.Server {
  srv.requestTimeout = 0;
  return srv;
}

export function startMcpProxyApprovalServer(): Promise<number> {
  if (server && boundPort) return Promise.resolve(boundPort);
  if (starting) return starting;
  retired = false;
  const startingGeneration = ++generation;
  token = randomUUID();
  const capabilityToken = token;
  const pending = new Promise<number>((resolve) => {
    pendingResolve = resolve;
    const srv = http.createServer((req, res) => {
      if (req.method !== "POST" || (!(req.url ?? "").startsWith("/approve") && !(req.url ?? "").startsWith("/bridge/") && !(req.url ?? "").startsWith("/shell-approve"))) {
        res.writeHead(404).end("not found");
        return;
      }
      if (!secretEquals(req.headers["authorization"] ?? "", `Bearer ${capabilityToken}`)) {
        res.writeHead(401).end("unauthorized");
        return;
      }
      if ((req.url ?? "").startsWith("/shell-approve")) {
        // A CLI's PreToolUse hook asks about one shell command (runtime/shell-delete-gate.ts). It names a handle Main minted for the run and the
        // command, and the folder its shell stands in; the owner's card is withdrawn when the hook goes away (the CLI stopped it, its turn ended).
        const gone = new AbortController();
        res.on("close", () => { if (!res.writableEnded) gone.abort(approvalWireClosedReason()); });
        void readBody(req).then(async (body) => {
          let parsed: { handle?: unknown; command?: unknown; cwd?: unknown } = {};
          try { parsed = JSON.parse(body) as typeof parsed; } catch { /* a request of an unknown shape is a refusal below */ }
          const verdict = await decideShellDelete(parsed.handle, parsed.command, gone.signal, parsed.cwd).catch(() => ({ decision: "deny" as const, refusal: "" }));
          if (res.destroyed) return;
          res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(verdict));
        });
        return;
      }
      if ((req.url ?? "").startsWith("/bridge/")) {
        handleMcpProxyBridge(req, res, { mutating: mcpToolIsMutating, planMutating: planMcpToolIsMutating,
          readOnlyMutating: readOnlyBrowserToolIsMutating });
        return;
      }
      void readBody(req).then(async (body) => {
        let parsed: ProxyApprovalRequest;
        try {
          parsed = JSON.parse(body) as ProxyApprovalRequest;
        } catch {
          // 형태를 모르는 요청은 통과가 아니라 거부다.
          res.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify({ decision: "deny" }));
          return;
        }
        // The card of a remote Work's question is withdrawn when the CLI lets go of this wire (its tool-call time ran out, the turn ended): tool-approval.ts approvalWireClosedReason.
        const gone = new AbortController();
        res.on("close", () => { if (!res.writableEnded) gone.abort(approvalWireClosedReason()); });
        let decision: "allow" | "deny";
        try {
          decision = await decide(parsed, gone.signal);
        } catch {
          decision = "deny";
        }
        if (res.destroyed) return;
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ decision, ...(decision === "deny" ? { reason: "policy-denied" } : {}) }));
      });
    });
    pendingServer = srv;

    allowLongLivedBridgeWires(srv);
    srv.on("error", () => {
      if (startingGeneration === generation) {
        server = null;
        boundPort = 0;
        pendingServer = null;
        pendingResolve = null;
      }
      resolve(0);
    });

    srv.listen(0, "127.0.0.1", () => {
      if (startingGeneration !== generation) {
        try { srv.close(); } catch { /* stopped while binding */ }
        resolve(0);
        return;
      }
      const addr = srv.address();
      boundPort = typeof addr === "object" && addr ? addr.port : 0;
      server = srv;
      pendingServer = null;
      pendingResolve = null;
      try {
        const infoPath = mcpProxyControlInfoPath();
        const infoDir = path.dirname(infoPath);
        fs.mkdirSync(infoDir, { recursive: true, mode: 0o700 });
        try { fs.chmodSync(infoDir, 0o700); } catch { /* best-effort */ }
        const temp = `${infoPath}.${process.pid}.${randomUUID()}.tmp`;
        fs.writeFileSync(temp, JSON.stringify({ port: boundPort, token }), { mode: 0o600 });
        try { fs.chmodSync(temp, 0o600); } catch { /* best-effort */ }
        fs.renameSync(temp, infoPath);
      } catch {
        /* best-effort */
      }
      resolve(boundPort);
    });
  });
  starting = pending;
  void pending.finally(() => { if (starting === pending) starting = null; });
  return pending;
}

export function stopMcpProxyApprovalServer(): void {
  retired = true;
  generation += 1;
  pendingResolve?.(0);
  pendingResolve = null;
  if (pendingServer) {
    try { pendingServer.close(); } catch { /* bind callback retires it */ }
  }
  pendingServer = null;
  starting = null;
  stopMcpProxySessions();
  if (server) {
    try { server.close(); } catch { /* ignore */ }
  }
  server = null;
  boundPort = 0;
  try { fs.rmSync(mcpProxyControlInfoPath(), { force: true }); } catch { /* ignore */ }
}

/** 서버가 실제로 떠 있는가 — 프록시를 붙일지 결정하는 유일한 근거. */
export function mcpProxyApprovalPort(): number {
  return boundPort;
}

/**
 * The approval gate's port for a run that is about to need it, binding or re-binding the gate when it is not listening yet.
 *
 * A config build used to read the port once and refuse the whole run with mcp_proxy_gate_unavailable when it was 0
 * (production -23:09, three runs in a row: "Could not prepare this run's tool connections"). The port is 0
 * in three states that are not a refusal of anything: the boot start has not bound yet (it is started without waiting), a
 * start is in flight, or the listener went away on its own (a server error clears it). This waits for a start in flight,
 * otherwise starts the gate once, so the build sees the port it needs. The invariant is unchanged: a build that gets no
 * port still refuses (never an ungated launch), and a gate the host has retired (stopMcpProxyApprovalServer: quit, drain,
 * managed host stop) is not re-opened here, so a run preparing during shutdown still fails closed. Bounded: one bind per call.
 */
export async function ensureMcpProxyApprovalServer(): Promise<number> {
  if (boundPort > 0) return boundPort;
  if (starting) return starting;
  if (retired) return 0;
  return startMcpProxyApprovalServer();
}
