// Minimal ACP (Agent Client Protocol) v1 transport: JSON-RPC 2.0 over an agent
// subprocess' stdio, newline-delimited (PRD D-5).
//
// Deliberately dependency-free. The official @agentclientprotocol/sdk is
// ESM-only (awkward inside the CJS Electron main bundle) and would have to be
// vendored twice — here and into the terminal's desktop-core copy. ~150 lines
// of transport is cheaper than that, and the terminal loads this very file.
//
// Roles (the naming trips people up): WE are the *client* (editor/host side),
// the runtime CLI is the *agent* and runs as our child. The agent may call
// back into us (session/request_permission, fs/*, terminal/*) — those arrive
// as requests with an id and must be answered.
import type { ChildProcess } from "node:child_process";
import { onJsonLines } from "./json-lines";
import { NativeTransportDiagnostics, NativeProtocolDiagnostics, nativeRequestMethod, nativeSpawnErrorCode, type NativeTransportSnapshot, type NativeProtocolCounters, type NativeFailureEvidence } from "./native-runtime-diagnostics";
import { types } from "node:util";
import { StringDecoder } from "node:string_decoder";
import { rustCall } from "../rust-core/gate";
import { runtimeRust } from "../rust-core/runtime-call";
export { createNativeRuntimeDiagnostic, NativeProtocolDiagnostics, NativeTransportDiagnostics, nativeProcessErrorCode } from "./native-runtime-diagnostics";

const acpFailures=new WeakMap<object,NativeFailureEvidence>();
const safeFailure=(category:NativeFailureEvidence["category"],method:unknown=null,rpcCode:unknown=null,timeoutMs:unknown=null):NativeFailureEvidence=>Object.freeze({category,requestMethod:nativeRequestMethod(method),rpcCode:typeof rpcCode==="number"&&Number.isInteger(rpcCode)&&rpcCode>=-2147483648&&rpcCode<=2147483647?rpcCode:null,timeoutMs:typeof timeoutMs==="number"&&Number.isSafeInteger(timeoutMs)&&timeoutMs>0&&timeoutMs<=86400000?timeoutMs:null});
export function classifyAcpFailure(error:unknown):NativeFailureEvidence { return error&&typeof error==="object"?acpFailures.get(error)??safeFailure("unknown"):safeFailure("unknown"); }
export class AcpTransportClosedError extends Error {
  readonly transport:NativeTransportSnapshot|null;
  constructor(message:string,transport:NativeTransportSnapshot|null){super(message);this.name="AcpTransportClosedError";this.transport=transport;acpFailures.set(this,safeFailure("transport-ended"));}
}


export const ACP_PROTOCOL_VERSION = 1;

export interface JsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

export class AcpRpcError extends Error {
  readonly code: number;
  readonly data: unknown;
  constructor(err: JsonRpcError, method?:string) {
    super(err.message || `ACP error ${err.code}`);
    this.name = "AcpRpcError";
    this.code = err.code;
    this.data = err.data;
    acpFailures.set(this,safeFailure("rpc-error",method,err.code));
  }
}

export class AcpTimeoutError extends Error {
  readonly method:string;
  readonly timeoutMs:number;
  constructor(method: string, ms: number) {
    super(`ACP ${method} timed out after ${ms}ms`);
    this.name = "AcpTimeoutError";
    this.method=method;this.timeoutMs=ms;
    acpFailures.set(this,safeFailure("rpc-timeout",method,null,ms));
  }
}

export interface AcpConnectionHandlers {
  /** session/update and other notifications (no id). */
  onNotification?: (method: string, params: any) => void;
  /** Agent → client requests. Return a result to answer; throw to answer with an error. */
  onRequest?: (method: string, params: any) => Promise<unknown> | unknown;
  /** Transport closed (agent exited or stdout ended). */
  onClose?: (code: number | null) => void;
}

interface Pending {
  resolve: (value: any) => void;
  reject: (err: Error) => void;
  timer?: NodeJS.Timeout;
  method: string;
  cleanup?: () => void;
}

/** One JSON-RPC connection over a child's stdio. */
export class AcpConnection {
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private closed = false;
  private stderrTail = "";
  private readonly transportDiagnostics=new NativeTransportDiagnostics();
  private readonly protocolDiagnostics=new NativeProtocolDiagnostics();

  constructor(private readonly child: ChildProcess, private readonly handlers: AcpConnectionHandlers = {}) {
    if (!child.stdout || !child.stdin) throw new Error("ACP agent must be spawned with piped stdio");
    // Split on "\n" only: readline also breaks at U+2028/U+2029, which JSON carries inside strings (./json-lines).
    onJsonLines(child.stdout, (line) => this.onLine(line));
    // One decoder per stream: a character split between two chunks must not become U+FFFD in the error text.
    const stderrDecoder = new StringDecoder("utf8");
    child.stderr?.on("data", (buf: Buffer) => {
      try{this.transportDiagnostics.addStderr(buf);}catch{/* Preserve legacy stderr handling if observation fails. */}
      this.stderrTail = (this.stderrTail + stderrDecoder.write(buf)).slice(-4000);
    });
    const finish = (code: number | null) => {
      if (this.closed) return;
      this.closed = true;
      let transport:NativeTransportSnapshot|null=null;
      try{transport=this.transportDiagnostics.snapshot();}catch{/* Optional diagnostics cannot gate pending rejection or close notification. */}
      const err = new AcpTransportClosedError(`ACP agent closed (exit ${code ?? "?"})${this.stderrTail ? `: ${this.stderrTail.trim().slice(-300)}` : ""}`,transport);
      for (const p of this.pending.values()) {
        p.cleanup?.();
        p.reject(err);
      }
      this.pending.clear();
      this.handlers.onClose?.(code);
    };
    child.on("close", (code,signal) => {try{this.transportDiagnostics.childClosed(code,signal);}catch{/* Observation must not block closure. */}finish(code);});
    child.on("error", (error) => {try{const code=error&&typeof error==="object"&&!types.isProxy(error)?Object.getOwnPropertyDescriptor(error,"code")?.value:undefined;this.transportDiagnostics.childError(nativeSpawnErrorCode(code));}catch{/* Observation must not block closure. */}finish(null);});
    child.stdout.on("end", () => {try{this.transportDiagnostics.transportEnded("stdout-end");}catch{/* Observation must not block closure. */}finish(child.exitCode);});
    // A write to an agent that has already exited fails asynchronously with EPIPE on stdin. With no listener that error was
    // uncaught and took the host process down: W7 ca1724ea , the daemon exited reason=error during the copilot
    // ACP model probe, and every GUI turn then failed native_gui_activation_prerequisites_missing until it re-attached.
    // ACP lanes, codex app-server (codex-session.ts) and the codex alive session all use this connection. Closed transport.
    child.stdin.on("error", () => {try{this.transportDiagnostics.transportEnded("child-error");}catch{/* Observation must not block closure. */}finish(child.exitCode);});
  }

  diagnosticSnapshot():{transport:NativeTransportSnapshot;protocol:NativeProtocolCounters} {return Object.freeze({transport:this.transportDiagnostics.snapshot(),protocol:this.protocolDiagnostics.snapshot()});}

  private noteProtocol(key:keyof NativeProtocolCounters):void {try{this.protocolDiagnostics.increment(key);}catch{/* Optional counters cannot alter parser or handler semantics. */}}

  get lastStderr(): string {
    return this.stderrTail;
  }

  private send(obj: unknown): void {
    if (this.closed) throw new Error("ACP connection closed");
    this.child.stdin!.write(JSON.stringify(obj) + "\n");
  }

  /** One line from the agent. Nothing a line holds (an `id` that is an object, a receiver that throws) may escape: this runs inside the stdout reader. */
  private onLine(line: string): void {
    try { this.onLineUnguarded(line); } catch { this.noteProtocol("handlerErrors"); }
  }

  private onLineUnguarded(line: string): void {
    this.noteProtocol("lines");
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg: any;
    try {
      msg = JSON.parse(trimmed);
      this.noteProtocol("parsed");
    } catch {
      this.noteProtocol("invalidJson");
      return; // agents sometimes log to stdout; ignore non-JSON lines
    }
    if (!msg || typeof msg !== "object") {this.noteProtocol("invalidShape");return;}
    if (msg.id !== undefined && msg.method) {
      this.noteProtocol("requests");
      void this.answer(msg);
      return;
    }
    if (msg.id !== undefined) {
      const p = this.pending.get(Number(msg.id));
      if (!p) {this.noteProtocol("unmatchedResponses");return;}
      this.pending.delete(Number(msg.id));
      p.cleanup?.();
      if (msg.error) p.reject(new AcpRpcError(msg.error,p.method));
      else p.resolve(msg.result ?? {});
      return;
    }
    if (msg.method) {this.noteProtocol("notifications");try{this.handlers.onNotification?.(String(msg.method), msg.params ?? {});}catch{this.noteProtocol("handlerErrors");/* A receiver that throws must not escape this stdout reader: it would end the reader mid-chunk, drop the later lines (the turn's final response) and surface as an uncaught exception in Main. */}}else this.noteProtocol("invalidShape");
  }

  private async answer(req: any): Promise<void> {
    let reply: any = { jsonrpc: "2.0", id: req.id };
    let method = "";
    try {
      method = typeof req.method === "string" ? req.method : "";
      if (!this.handlers.onRequest) throw new AcpRpcError({ code: -32601, message: `Method not found: ${method}` });
      const result = await this.handlers.onRequest(method, req.params ?? {});
      reply.result = result ?? {};
    } catch (err) {
      this.noteProtocol("handlerErrors");
      reply.error = err instanceof AcpRpcError
        ? { code: err.code, message: err.message, ...(err.data !== undefined ? { data: err.data } : {}) }
        : { code: -32603, message: err instanceof Error ? err.message : String(err) };
    }
    try {
      this.send(reply);
    } catch {
      /* connection gone */
    }
  }

  request(method: string, params: unknown, opts?: { timeoutMs?: number; signal?: AbortSignal }): Promise<any> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const pending: Pending = { resolve, reject, method };
      let onAbort: (() => void) | undefined;
      pending.cleanup = () => {
        if (pending.timer) clearTimeout(pending.timer);
        if (onAbort) opts?.signal?.removeEventListener("abort", onAbort);
      };
      if (opts?.timeoutMs && opts.timeoutMs > 0) {
        pending.timer = setTimeout(() => {
          this.pending.delete(id);
          pending.cleanup?.();
          reject(new AcpTimeoutError(method, opts.timeoutMs!));
        }, opts.timeoutMs);
        pending.timer.unref?.();
      }
      if (opts?.signal) {
        onAbort = () => {
          this.pending.delete(id);
          pending.cleanup?.();
          reject(new Error("aborted"));
        };
        if (opts.signal.aborted) return onAbort();
        opts.signal.addEventListener("abort", onAbort, { once: true });
      }
      this.pending.set(id, pending);
      try {
        this.send({ jsonrpc: "2.0", id, method, params });
      } catch (err) {
        this.pending.delete(id);
        pending.cleanup?.();
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  notify(method: string, params: unknown): void {
    try {
      this.send({ jsonrpc: "2.0", method, params });
    } catch {
      /* closed */
    }
  }

  close(): void {
    if (this.closed) return;
    try {
      this.child.stdin?.end();
    } catch {
      /* ignore */
    }
  }
}

/** Auth methods that need a secret env var to work — matched on the method id, not the vendor. */
const SECRET_AUTH_ENV: Array<{ match: RegExp; envVars: string[] }> = [
  { match: /api[-_]?key/i, envVars: ["CODEX_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY", "XAI_API_KEY", "KIMI_API_KEY", "MOONSHOT_API_KEY"] },
];

/** The variables an ACP `type: "env_var"` method reads: `vars[].name` (optional ones excluded), or the older single `varName`. */
function envVarMethodNames(method: Record<string, any>): string[] {
  if (Array.isArray(method.vars)) {
    return method.vars
      .filter((v: unknown) => v && typeof v === "object" && (v as Record<string, unknown>).optional !== true)
      .map((v: Record<string, unknown>) => String(v.name ?? "").trim())
      .filter(Boolean);
  }
  return typeof method.varName === "string" && method.varName.trim() ? [method.varName.trim()] : [];
}

/**
 * The one auth method this client may send without a person at the keyboard, or undefined.
 *
 * `authenticate` with an interactive method is a sign-in: the agent opens the browser on the
 * provider's sign-in page. ACP's default method type is "agent" (the agent runs its own flow), and
 * Grok's only method `grok.com` starts a device-code sign-in every time it is called (Windows test
 * of 1.3.88,: six accounts.x.ai tabs, each a new code, from model listing and its 1/2/4-minute
 * retries). Model listing, detection and turns never ask for that: signing in is the Connect action,
 * which runs the CLI's own login command (runtime-connect.ts). So only a method that signs in from
 * values already present qualifies:
 *  - `type: "env_var"` with every required variable set;
 *  - a method whose id names an API key (SECRET_AUTH_ENV) while that secret is set
 *    (codex-acp advertises [api-key, chat-gpt]; with the key present api-key is chosen).
 * Everything else ("agent", "terminal", untyped login methods) is never sent: a signed-in agent opens
 * its session without it (measured: grok 1.0.67 session/new succeeds signed in, and signed out answers
 * -32000 "Authentication required" with no browser), and a signed-out one gets the typed auth failure.
 * Never invent or ask for credentials.
 */
function chooseAuthMethodTs(
  methods: Array<Record<string, any>>,
  env: NodeJS.ProcessEnv,
): Record<string, any> | undefined {
  const present = (name: string): boolean => typeof env[name] === "string" && env[name]!.trim().length > 0;
  return methods.find((m) => {
    if (!m || typeof m !== "object" || !m.id) return false;
    if (m.type === "env_var") {
      const names = envVarMethodNames(m);
      return names.length > 0 && names.every(present);
    }
    if (m.type !== undefined && m.type !== "agent") return false;
    const id = String(m.id);
    const rule = SECRET_AUTH_ENV.find((r) => r.match.test(id));
    return rule ? rule.envVars.some(present) : false;
  });
}

/** ACP's typed "authentication required" refusal (schema error code -32000), read from the code, never the wording. */
export const ACP_AUTH_REQUIRED_CODE = -32000;
export function isAcpAuthRequired(error: unknown): boolean {
  return error instanceof AcpRpcError && error.code === ACP_AUTH_REQUIRED_CODE;
}

/**
 * Session modes from a session/new response. Two shapes are in the wild and both
 * are real: the spec's `modes: { currentModeId, availableModes }` and the
 * `configOptions[category=mode]` select (measured: grok advertises
 * neither, gemini/cursor use one of the two). Parsing only — which mode a run
 * should pick is policy and lives in acp.ts.
 */
function modeOptionsFromNewSessionTs(response: any): Array<{ id: string; name: string; description?: string; current?: boolean }> {
  const rows: Array<{ id: string; name: string; description?: string; current?: boolean }> = [];
  const seen = new Set<string>();
  const push = (id: unknown, name: unknown, description: unknown, current: boolean) => {
    const mid = String(id ?? "").trim();
    if (!mid || seen.has(mid)) return;
    seen.add(mid);
    rows.push({ id: mid, name: String(name ?? mid), ...(description ? { description: String(description) } : {}), ...(current ? { current: true } : {}) });
  };
  const modes = response?.modes;
  if (modes && Array.isArray(modes.availableModes)) {
    for (const mode of modes.availableModes) if (mode) push(mode.id, mode.name, mode.description, mode.id === modes.currentModeId);
  }
  const options: any[] = Array.isArray(response?.configOptions) ? response.configOptions : [];
  const picked = options.find((o) => o && o.category === "mode") ?? options.find((o) => o && o.id === "mode");
  if (picked && Array.isArray(picked.options)) {
    for (const choice of picked.options) if (choice) push(choice.value, choice.name, choice.description, choice.value === picked.currentValue);
  }
  return rows;
}

/** What the agent said it can do with MCP beyond the always-available stdio transport. */
export interface AcpMcpCapabilities {
  http?: boolean;
  sse?: boolean;
}

/** One translated `session/new` mcpServers row plus what we could not translate. */
export interface AcpMcpTranslation {
  servers: Array<Record<string, unknown>>;
  /** Server names dropped because the agent does not speak that transport. */
  unsupported: Array<{ name: string; transport: "http" | "sse" }>;
  /** Server names dropped because the entry had neither a command nor a url. */
  malformed: string[];
}

/**
 * Our MCP config (`{ mcpServers: { name: {command,args,env} | {url,headers} } }`,
 * the same file Claude Code takes as `--mcp-config`) → ACP's session/new
 * `mcpServers` parameter.
 *
 * ACP models env vars and headers as `[{ name, value }]` arrays, not objects,
 * and gates http/sse behind `agentCapabilities.mcpCapabilities`. stdio needs no
 * capability flag — it is the protocol's baseline transport.
 */
function acpMcpServersFromConfigTs(
  config: unknown,
  capabilities?: AcpMcpCapabilities | null,
): AcpMcpTranslation {
  const out: AcpMcpTranslation = { servers: [], unsupported: [], malformed: [] };
  const servers = (config as any)?.mcpServers;
  if (!servers || typeof servers !== "object") return out;
  const pairs = (value: unknown): Array<{ name: string; value: string }> =>
    value && typeof value === "object"
      ? Object.entries(value as Record<string, unknown>).map(([name, v]) => ({ name, value: String(v ?? "") }))
      : [];
  for (const [name, raw] of Object.entries(servers as Record<string, any>)) {
    if (!raw || typeof raw !== "object") { out.malformed.push(name); continue; }
    const command = typeof raw.command === "string" ? raw.command.trim() : "";
    const url = typeof raw.url === "string" ? raw.url.trim() : "";
    if (command) {
      out.servers.push({
        name,
        command,
        args: Array.isArray(raw.args) ? raw.args.map(String) : [],
        env: pairs(raw.env),
      });
      continue;
    }
    if (url) {
      const declared = String(raw.type ?? raw.transport ?? "").toLowerCase();
      const transport: "http" | "sse" = declared === "sse" || (!declared && !/^https?:\/\//i.test(url)) ? "sse" : "http";
      if (!capabilities?.[transport]) { out.unsupported.push({ name, transport }); continue; }
      out.servers.push({ type: transport, name, url, headers: pairs(raw.headers) });
      continue;
    }
    out.malformed.push(name);
  }
  return out;
}

/**
 * ACP select options are either a flat option list or a list of documented
 * `{ group, name, options }` groups. Treat mixed and merely nested lookalikes
 * as malformed instead of guessing a provider-specific shape.
 */
function sessionConfigSelectOptionEntries(options: unknown): any[] {
  if (!Array.isArray(options)) return [];
  const isOption = (value: unknown): value is { value: string } =>
    Boolean(value)
    && typeof value === "object"
    && typeof (value as { value?: unknown }).value === "string"
    && Boolean((value as { value: string }).value.trim());
  if (options.every(isOption)) return options;

  const isGroup = (value: unknown): value is { group: string; name: string; options: Array<{ value: string }> } => {
    if (!value || typeof value !== "object") return false;
    const group = value as { group?: unknown; name?: unknown; options?: unknown };
    return typeof group.group === "string"
      && typeof group.name === "string"
      && Array.isArray(group.options) && group.options.every(isOption);
  };
  if (!options.every(isGroup)) return [];
  return options.flatMap((group) => group.options);
}

/**
 * A model selector the ACP agent explicitly advertised through session/new or
 * session/load. `configId` is agent-owned: clients must send it back verbatim
 * to session/set_config_option instead of guessing that every selector is
 * named "model".
 */
export interface AcpModelConfigOption {
  configId: string;
  currentValue: string | null;
  values: string[];
}

/**
 * ACP v1's preferred model-selection contract. Categories are optional in the
 * protocol, so preserve the established exact `id: "model"` fallback after a
 * semantic category match. An acknowledgement is located by the exact config
 * id originally selected: agents need not repeat category or option order.
 */
function modelConfigOptionFromSessionTs(response: any, expectedConfigId?: string): AcpModelConfigOption | null {
  const options: any[] = Array.isArray(response?.configOptions) ? response.configOptions : [];
  const picked = expectedConfigId !== undefined
    ? options.find((option) => option && option.id === expectedConfigId)
    : options.find((option) => option && option.category === "model")
      ?? options.find((option) => option && option.id === "model");
  const configId = typeof picked?.id === "string" && picked.id.trim() ? picked.id : "";
  if (!configId) return null;
  const values: string[] = [...new Set<string>(sessionConfigSelectOptionEntries(picked?.options)
    .map((choice: any): string => typeof choice?.value === "string" ? choice.value : "")
    .filter((value: string) => Boolean(value.trim())))];
  if (values.length === 0) return null;
  const currentValue = typeof picked.currentValue === "string" && picked.currentValue.trim()
    ? picked.currentValue
    : null;
  return { configId, currentValue, values };
}

/**
 * Older agents sometimes expose the pre-configOptions vendor model envelope.
 * It has no config id or acknowledgement contract, so callers may use only
 * the legacy session/set_model method when this exact envelope is present.
 */
export interface AcpLegacyModelSelection {
  currentModelId: string | null;
  modelIds: string[];
}

function legacyModelSelectionFromSessionTs(response: any): AcpLegacyModelSelection | null {
  const models = response?.models;
  if (!models || !Array.isArray(models.availableModels)) return null;
  const modelIds: string[] = [...new Set<string>(models.availableModels
    .map((choice: any): string => typeof (choice?.modelId ?? choice?.id) === "string"
      ? String(choice.modelId ?? choice.id)
      : "")
    .filter((value: string) => Boolean(value.trim())))];
  if (modelIds.length === 0) return null;
  const currentModelId = typeof models.currentModelId === "string" && models.currentModelId.trim()
    ? models.currentModelId
    : null;
  return { currentModelId, modelIds };
}

/** Model options from a session/new response — configOptions[category=model] first, vendor models[] second. */
function modelOptionsFromNewSessionTs(response: any): Array<{ id: string; name: string; description?: string; current?: boolean }> {
  const rows: Array<{ id: string; name: string; description?: string; current?: boolean }> = [];
  const seen = new Set<string>();
  const push = (id: unknown, name: unknown, description: unknown, current: boolean) => {
    const mid = String(id ?? "").trim();
    if (!mid || seen.has(mid)) return;
    seen.add(mid);
    rows.push({ id: mid, name: String(name ?? mid), ...(description ? { description: String(description) } : {}), ...(current ? { current: true } : {}) });
  };
  const options: any[] = Array.isArray(response?.configOptions) ? response.configOptions : [];
  const picked = options.find((o) => o && o.category === "model") ?? options.find((o) => o && o.id === "model");
  if (picked) {
    for (const choice of sessionConfigSelectOptionEntries(picked.options)) {
      push(choice.value, choice.name, choice.description, choice.value === picked.currentValue);
    }
  }
  const vendor = response?.models;
  if (vendor && Array.isArray(vendor.availableModels)) {
    for (const choice of vendor.availableModels) if (choice) push(choice.modelId ?? choice.id, choice.name, choice.description, (choice.modelId ?? choice.id) === vendor.currentModelId);
  }
  return rows;
}

// ---- Rust runtime group (AGENTLAS_RUST_RUNTIME; crates/desktop-runtime). The TypeScript originals above keep the *Ts names. ----
export function chooseAuthMethod(...args: Parameters<typeof chooseAuthMethodTs>): ReturnType<typeof chooseAuthMethodTs> {
  return rustCall("runtime", "runtime.acp.auth", () => chooseAuthMethodTs(...args), (core) => runtimeRust(core, "acp.auth", args));
}
export function modeOptionsFromNewSession(...args: Parameters<typeof modeOptionsFromNewSessionTs>): ReturnType<typeof modeOptionsFromNewSessionTs> {
  return rustCall("runtime", "runtime.acp.modes", () => modeOptionsFromNewSessionTs(...args), (core) => runtimeRust(core, "acp.modes", args));
}
export function acpMcpServersFromConfig(...args: Parameters<typeof acpMcpServersFromConfigTs>): ReturnType<typeof acpMcpServersFromConfigTs> {
  return rustCall("runtime", "runtime.acp.mcp", () => acpMcpServersFromConfigTs(...args), (core) => runtimeRust(core, "acp.mcp", args));
}
export function modelConfigOptionFromSession(...args: Parameters<typeof modelConfigOptionFromSessionTs>): ReturnType<typeof modelConfigOptionFromSessionTs> {
  return rustCall("runtime", "runtime.acp.model_config", () => modelConfigOptionFromSessionTs(...args), (core) => runtimeRust(core, "acp.model_config", args));
}
export function legacyModelSelectionFromSession(...args: Parameters<typeof legacyModelSelectionFromSessionTs>): ReturnType<typeof legacyModelSelectionFromSessionTs> {
  return rustCall("runtime", "runtime.acp.legacy_model", () => legacyModelSelectionFromSessionTs(...args), (core) => runtimeRust(core, "acp.legacy_model", args));
}
export function modelOptionsFromNewSession(...args: Parameters<typeof modelOptionsFromNewSessionTs>): ReturnType<typeof modelOptionsFromNewSessionTs> {
  return rustCall("runtime", "runtime.acp.models", () => modelOptionsFromNewSessionTs(...args), (core) => runtimeRust(core, "acp.models", args));
}
