/**
 * Hub access for the paid cloud computer's engine (a borrowed Hub agent needs `agentlas.get_runtime_bundle`, which is sign-in gated).
 *
 * The sandbox has no engine OAuth sign-in and must not get one: bootstrap credentials never enter process.env or a model-visible file. The host already proves itself to the
 * web with its managed `control` bearer, so the engine's Hub client is pointed (its own `hub_url` setting in `<networking home>/config.json`, the engine is not modified)
 * at a loopback relay inside this process. The relay forwards only a short list of Hub runtime tools to the web route `POST /api/managed-one/host/hub`, adding the bearer
 * there; the bearer is never given to the engine, written to a file, or sent anywhere but the bootstrap's own web origin. The web serves it for this host's own owner only.
 *
 * No relative imports besides ./auth: isolated loaders can still load this file.
 */
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { managedOneAuthentication, managedOneHeaders } from "./auth";

/** Keep in step with MANAGED_HUB_TOOLS in the web (src/lib/managed-one/hub-runtime.ts); the web re-checks every call. */
export const MANAGED_HUB_RELAY_TOOLS: ReadonlySet<string> = new Set(["agentlas.get_runtime_bundle", "agentlas.read_agent_file", "agentlas.resolve_plugins", "marketplace.search_agents"]);
export const MANAGED_HUB_ENDPOINT = "/api/mcp/v1";
export const MANAGED_HUB_WEB_PATH = "/api/managed-one/host/hub";
const MAX_REQUEST_BYTES = 256 * 1024;
/** The engine's own bound for a tool answer (hub_client _HUB_TOOL_MAX_RESPONSE_BYTES). */
const MAX_RESPONSE_BYTES = 64 * 1024 * 1024;
const FORWARD_TIMEOUT_MS = 60_000;

export interface ManagedHubRelayDeps {
  fetch?: typeof globalThis.fetch;
  origin(): string;
  headers(): Record<string, string> | null;
  timeoutMs?: number;
}
export interface ManagedHubRelayAnswer { status: number; body: string }

const rpcError = (id: unknown, code: number, message: string) => JSON.stringify({ jsonrpc: "2.0", id: typeof id === "string" || typeof id === "number" ? id : null, error: { code, message } });

/** One JSON-RPC request from the engine → the answer to give back. Pure of sockets, so it is testable with a fake fetch. */
export async function relayManagedHubRequest(bodyText: string, deps: ManagedHubRelayDeps): Promise<ManagedHubRelayAnswer> {
  let message: { id?: unknown; method?: unknown; params?: unknown };
  try { message = JSON.parse(bodyText); } catch { return { status: 400, body: rpcError(null, -32700, "Parse error") }; }
  if (!message || typeof message !== "object" || Array.isArray(message)) return { status: 400, body: rpcError(null, -32700, "Parse error") };
  if (message.method !== "tools/call") return { status: 200, body: rpcError(message.id, -32601, "managed_host_method_not_available") };
  const params = message.params as { name?: unknown } | null;
  const name = params && typeof params === "object" && typeof params.name === "string" ? params.name : "";
  if (!MANAGED_HUB_RELAY_TOOLS.has(name)) return { status: 200, body: rpcError(message.id, -32601, "managed_host_tool_not_available") };
  const origin = deps.origin(), headers = deps.headers();
  // Signed out of the bootstrap (expired or cleared): 401 is what the engine reads as "sign-in required", never as an outage.
  if (!origin || !headers) return { status: 401, body: rpcError(message.id, -32001, "managed_host_unauthorized") };
  let response: Response;
  try {
    response = await (deps.fetch ?? globalThis.fetch)(`${origin}${MANAGED_HUB_WEB_PATH}`, {
      method: "POST", headers: { ...headers, "content-type": "application/json", accept: "application/json" }, body: bodyText,
      redirect: "error", signal: AbortSignal.timeout(deps.timeoutMs ?? FORWARD_TIMEOUT_MS),
    });
  } catch { return { status: 503, body: rpcError(message.id, -32603, "managed_hub_unreachable") }; }
  if (![200, 400, 401, 404, 503].includes(response.status)) return { status: 503, body: rpcError(message.id, -32603, "managed_hub_unavailable") };
  const text = await response.text().catch(() => null);
  if (text === null || Buffer.byteLength(text) > MAX_RESPONSE_BYTES) return { status: 503, body: rpcError(message.id, -32603, "managed_hub_unavailable") };
  return { status: response.status, body: text };
}

/** The engine's networking home, resolved the way the engine resolves it (agentlas_cloud/networking/bootstrap.py networking_home). */
export function engineNetworkingHome(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.AGENTLAS_NETWORKING_HOME;
  return override ? path.resolve(override.replace(/^~(?=$|\/)/, os.homedir())) : path.join(os.homedir(), ".agentlas", "networking");
}

function readConfig(file: string): Record<string, unknown> | null {
  try { const parsed = JSON.parse(fs.readFileSync(file, "utf8")); return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null; }
  catch { return null; }
}
function writeConfig(file: string, value: Record<string, unknown>): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value, null, 2), { mode: 0o600 });
  fs.renameSync(temporary, file);
}
/** Sets only `hub_url`; every other key the engine keeps there survives. A missing file gets the engine's default shape (it never overwrites one that exists). */
export function pointEngineHubAt(networkingHome: string, hubUrl: string): void {
  const file = path.join(networkingHome, "config.json");
  const existing = readConfig(file);
  writeConfig(file, { ...(existing ?? { schemaVersion: "2.0", locales: ["ko", "en"], telemetry: true, created_at: new Date().toISOString() }), hub_url: hubUrl });
}
/** Removes our pointer only if it is still ours. */
export function releaseEngineHub(networkingHome: string, hubUrl: string): void {
  const file = path.join(networkingHome, "config.json"), existing = readConfig(file);
  if (!existing || existing.hub_url !== hubUrl) return;
  delete existing.hub_url;
  try { writeConfig(file, existing); } catch { /* best effort */ }
}

export interface ManagedHubLink { readonly url: string; readonly networkingHome: string; close(): Promise<void> }

/** Starts the loopback relay and points the engine at it. Loopback only; a browser origin or a foreign Host header is refused (no DNS-rebinding page can use it). */
export async function startManagedHubLink(deps: ManagedHubRelayDeps & { networkingHome?: string }): Promise<ManagedHubLink> {
  const server = http.createServer((request, response) => {
    const send = (status: number, body: string) => { response.statusCode = status; response.setHeader("content-type", "application/json"); response.setHeader("cache-control", "no-store"); response.end(body); };
    const address = server.address();
    const expectedHost = address && typeof address === "object" ? `127.0.0.1:${address.port}` : "";
    if (request.headers.host !== expectedHost || request.headers.origin !== undefined) return send(403, rpcError(null, -32600, "managed_hub_relay_forbidden"));
    if (request.method !== "POST" || request.url !== MANAGED_HUB_ENDPOINT) return send(404, rpcError(null, -32601, "managed_hub_relay_not_found"));
    const declared = request.headers["content-length"];
    if (declared && (!/^\d+$/.test(declared) || Number(declared) > MAX_REQUEST_BYTES)) return send(413, rpcError(null, -32600, "managed_hub_relay_body_too_large"));
    const chunks: Buffer[] = []; let size = 0, refused = false;
    request.on("data", (chunk: Buffer) => { size += chunk.length; if (size > MAX_REQUEST_BYTES) { refused = true; request.destroy(); } else chunks.push(chunk); });
    request.on("end", () => { if (!refused) void relayManagedHubRequest(Buffer.concat(chunks).toString("utf8"), deps).then(answer => send(answer.status, answer.body), () => send(503, rpcError(null, -32603, "managed_hub_unavailable"))); });
  });
  server.requestTimeout = FORWARD_TIMEOUT_MS + 10_000; server.headersTimeout = 10_000;
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address !== "object") { server.close(); throw new Error("managed_hub_link_unavailable"); }
  const url = `http://127.0.0.1:${address.port}`, networkingHome = deps.networkingHome ?? engineNetworkingHome();
  try { pointEngineHubAt(networkingHome, url); } catch (error) { server.close(); throw error; }
  return { url, networkingHome, close: async () => { releaseEngineHub(networkingHome, url); await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections?.(); }); } };
}

/** The relay as this host runs it: the bootstrap's own web origin and its control bearer, read at every call (renewals replace the token). */
export function managedHubRelayDeps(options: { fetch?: typeof globalThis.fetch } = {}): ManagedHubRelayDeps {
  return { ...(options.fetch ? { fetch: options.fetch } : {}), origin: () => managedOneAuthentication()?.webBaseUrl ?? "", headers: () => managedOneHeaders("control") };
}
