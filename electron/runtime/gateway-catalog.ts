import { API_GATEWAYS, type ApiGatewayBackend } from "../../shared/api-gateways";

export type GatewayModelWire = "chat" | "messages";
export type GatewayModel = { id: string; label: string; wire: GatewayModelWire; tools: boolean };
type FetchJson = (url: string, init: RequestInit) => Promise<unknown>;

type CatalogRow = {
  id?: string;
  name?: string;
  display_name?: string;
  status?: string;
  type?: string;
  endpoints?: string[];
  api?: Record<string, { base_url?: string }>;
  capabilities?: { tools?: { supported?: boolean } };
  architecture?: { input_modalities?: string[]; output_modalities?: string[] };
  supported_parameters?: string[];
};

function catalogRows(json: unknown): CatalogRow[] {
  const data = (json as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) throw new Error("invalid-response");
  return data.filter((row) => row && typeof row.id === "string" && row.id.trim());
}

const OPENROUTER_BASE = "https://openrouter.ai/api/v1";

/** The public /models endpoint accepts missing or invalid credentials. Check
 * the key first, then read the account's provider and privacy filtered list. */
export async function fetchOpenRouterCatalog(key: string, fetchJson: FetchJson): Promise<GatewayModel[]> {
  const request = { method: "GET", headers: { accept: "application/json", authorization: `Bearer ${key}` } };
  const keyResponse = await fetchJson(`${OPENROUTER_BASE}/key`, request) as {
    data?: { label?: unknown; is_management_key?: unknown; is_provisioning_key?: unknown };
  } | null;
  const details = keyResponse?.data;
  if (typeof details?.label !== "string" || !details.label.trim()) throw new Error("invalid-response");
  if (details.is_management_key === true || details.is_provisioning_key === true) throw new Error("management-key");

  const rows = await fetchJson(`${OPENROUTER_BASE}/models/user`, request);
  const models = new Map<string, GatewayModel>();
  for (const row of catalogRows(rows)) {
    const id = row.id!.trim();
    const input = row.architecture?.input_modalities;
    const output = row.architecture?.output_modalities;
    // Asynchronous batch and other endpoint-only entries can still advertise
    // text and tools. Require the live wire used by this runner separately.
    if (!Array.isArray(row.endpoints) || !row.endpoints.includes("/api/v1/chat/completions")
      || !Array.isArray(input) || !input.includes("text")
      || !Array.isArray(output) || !output.includes("text") || models.has(id)) continue;
    const label = typeof row.name === "string" && row.name.trim() ? row.name.trim() : id;
    const tools = Array.isArray(row.supported_parameters) && row.supported_parameters.includes("tools");
    models.set(id, { id, label, wire: "chat", tools });
  }
  return [...models.values()];
}

function bedrockWire(row: CatalogRow): GatewayModelWire | null {
  if (row.type && row.type !== "chat") return null;
  const id = row.id!.toLowerCase();
  if (/^(?:(?:global|us|eu|apac)\.)?anthropic\.claude-/.test(id)) return "messages";
  if (/embed|rerank|image|video|speech|audio|transcri|diffusion/.test(id)) return null;
  return "chat";
}

export async function fetchGatewayCatalog(
  backend: ApiGatewayBackend,
  key: string,
  fetchJson: FetchJson,
): Promise<GatewayModel[]> {
  const preset = API_GATEWAYS[backend];
  const auth = { headers: { authorization: `Bearer ${key}` } };
  const infistarPricing = "https://infistar.ai/api/pricing";
  const [json, metadata] = await Promise.all([
    fetchJson(preset.modelsUrl, auth),
    backend === "opengateway" ? fetchJson(`${preset.baseUrl}/credits`, auth)
      : backend === "infistar" ? fetchJson(infistarPricing, {}) : null,
  ]);
  const pricing = new Map<string, { display_name_en?: string; supported_endpoint_types?: string[] }>();
  if (backend === "infistar") {
    const entries = (metadata as { data?: Array<{ model_name?: string; display_name_en?: string; supported_endpoint_types?: string[] }> } | null)?.data;
    if (!Array.isArray(entries)) throw new Error("invalid-response");
    for (const entry of entries) if (typeof entry?.model_name === "string") pricing.set(entry.model_name, entry);
  }
  const rows: GatewayModel[] = [];
  for (const row of catalogRows(json)) {
    const id = row.id!.trim();
    const info = pricing.get(id);
    let wire: GatewayModelWire | null = null;
    if (backend === "opengateway" && row.status !== "retired" && Array.isArray(row.endpoints)) {
      wire = row.endpoints.includes("chat_completions") ? "chat" : row.endpoints.includes("messages") ? "messages" : null;
    } else if (backend === "opencode" && row.type === "chat") {
      const chat = row.api?.["chat-completions"]?.base_url === preset.baseUrl;
      const messages = row.api?.messages?.base_url === preset.messagesUrl.replace(/\/messages$/, "");
      wire = chat ? "chat" : messages ? "messages" : null;
    } else if (backend === "infistar" && Array.isArray(info?.supported_endpoint_types)) {
      wire = info.supported_endpoint_types.includes("openai") ? "chat" : info.supported_endpoint_types.includes("anthropic") ? "messages" : null;
    } else if (backend === "bedrock") {
      wire = bedrockWire(row);
    }
    if (wire) rows.push({
      id,
      label: row.display_name || row.name || info?.display_name_en || id,
      wire,
      tools: row.capabilities?.tools?.supported === true,
    });
  }
  return rows;
}
