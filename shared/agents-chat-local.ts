// Agent Friends that run on this computer. A brand the desktop can already
// run (a signed-in CLI, an API key, an Agentlas model, a local model) is one
// friend: one row, one logo, and the person picks the model.
//
// No Electron and no runtime import: the window, the main process and the
// background host all read this file.
import type { ChatContact } from "./agents-chat";

/** The part of a detected runtime a brand is decided from. Never the display label. */
export interface LocalRuntimeSource { kind: string; backend?: string | null; acpAgentId?: string | null; label?: string | null }

export interface LocalBrand {
  id: string;
  /** The brand's own name, written the way the brand writes it. Never a provider id. */
  name: string;
  /** A file under renderer/public/brand that the app ships, or null: the row shows a plain tile with the name's first letter. */
  logo: string | null;
}

// One table for every runtime the desktop has: the CLIs, every API provider a key can be connected for
// (shared/models.ts BYOK_BACKENDS_ALL; names as shared/api-gateways.ts writes them), Agentlas models and local servers.
// A row claims runtime kinds, API backends and open-seat agent ids; the first row that claims a source wins.
// Agentlas models are their own brand, whatever model serves them: an Agentlas answer is never shown under another
// brand's name, and no other brand borrows the Agentlas mark (a brand without its own logo file has none).
const BRANDS: ReadonlyArray<LocalBrand & { kinds?: readonly string[]; backends?: readonly string[]; agents?: readonly string[] }> = [
  { id: "agentlas", name: "Agentlas", logo: "agentlas-mark.png", kinds: ["agentlas", "agentlas-local"] },
  { id: "claude", name: "Claude", logo: "llm/claude.svg", kinds: ["claude-code"], backends: ["anthropic"] },
  { id: "chatgpt", name: "ChatGPT", logo: "llm/openai.svg", kinds: ["codex"], backends: ["openai"] },
  { id: "gemini", name: "Gemini", logo: "llm/googlegemini.svg", kinds: ["antigravity"], backends: ["google"] },
  { id: "grok", name: "Grok", logo: "llm/x.svg", kinds: ["grok"], backends: ["xai"] },
  { id: "kimi", name: "Kimi", logo: "llm/kimi.svg", kinds: ["kimi"], backends: ["kimi"] },
  { id: "cursor", name: "Cursor", logo: "llm/cursor.svg", kinds: ["cursor"] },
  { id: "copilot", name: "GitHub Copilot", logo: "llm/githubcopilot.svg", agents: ["github-copilot-cli"] },
  { id: "deepseek", name: "DeepSeek", logo: "llm/deepseek.svg", backends: ["deepseek"] },
  { id: "glm", name: "GLM", logo: "llm/zai.png", backends: ["glm"] },
  { id: "minimax", name: "MiniMax", logo: "llm/minimax.svg", backends: ["minimax"] },
  { id: "upstage", name: "Upstage", logo: "llm/upstage.png", backends: ["upstage"] },
  { id: "bedrock", name: "AWS Bedrock", logo: "llm/aws.png", backends: ["bedrock"] },
  { id: "openrouter", name: "OpenRouter", logo: null, backends: ["openrouter"] },
  { id: "opengateway", name: "OpenGateway", logo: null, backends: ["opengateway"] },
  { id: "opencode", name: "OpenCode", logo: null, backends: ["opencode"] },
  { id: "infistar", name: "Infistar", logo: null, backends: ["infistar"] },
  { id: "custom", name: "Custom API", logo: null, backends: ["custom"] },
  { id: "ollama", name: "Ollama", logo: "llm/ollama.svg", kinds: ["ollama"] },
  { id: "lmstudio", name: "LM Studio", logo: null, kinds: ["lmstudio"] },
  { id: "mlx", name: "MLX", logo: null, kinds: ["mlx"] },
];

/**
 * The brand a runtime answers as, or null: a source no row claims is not a friend, because the only name known for it
 * is a provider id, and a friend is never shown under a lowercase id. Add a row (with the brand's own name) to list one.
 */
export function localBrandOf(source: LocalRuntimeSource): LocalBrand | null {
  const api = source.kind === "byok";
  const seat = source.kind === "acp";
  for (const row of BRANDS) {
    if (api ? row.backends?.includes(source.backend ?? "") : seat ? row.agents?.includes(source.acpAgentId ?? "") : row.kinds?.includes(source.kind)) {
      return { id: row.id, name: row.name, logo: row.logo };
    }
  }
  return null;
}

export const LOCAL_BRAND_IDS: readonly string[] = BRANDS.map(row => row.id);

export function localBrandById(id: string): LocalBrand | null {
  const row = BRANDS.find(candidate => candidate.id === id);
  return row ? { id: row.id, name: row.name, logo: row.logo } : null;
}

/**
 * The name a brand joins the relay under. Every room keeps the member name "Agentlas" for its own notices (web
 * room.ts name_taken list), so a friend called exactly that is seated as "Agentlas" plus four characters of its id. The
 * Agentlas friend therefore joins under a name the room takes as it is; the friends list still shows the brand name.
 */
export const localBrandJoinName = (id: string, name: string) => id === "agentlas" ? "Agentlas AI" : name;

/** The logo file of a brand id (also the `provider` a local friend carries in a room), if this app has one. */
export const localBrandLogo = (id: string): string | null => BRANDS.find(row => row.id === id)?.logo ?? null;

export const isLocalBrandId = (value: unknown): value is string => typeof value === "string" && /^[a-z0-9][a-z0-9-]{0,47}$/.test(value);

/** One model the person can pick. `key` names the exact runtime and model; it is never shown. */
export interface LocalModel { key: string; label: string }
export interface LocalModelRef { kind: string; backend: string; acpAgentId: string; model: string }
export const localModelKey = (ref: LocalModelRef) => JSON.stringify([ref.kind, ref.backend, ref.acpAgentId, ref.model]);
export function readLocalModelKey(key: unknown): LocalModelRef | undefined {
  if (typeof key !== "string" || key.length > 400) return;
  try {
    const parts = JSON.parse(key);
    if (!Array.isArray(parts) || parts.length !== 4 || !parts.every(part => typeof part === "string") || !parts[0]) return;
    return { kind: parts[0], backend: parts[1], acpAgentId: parts[2], model: parts[3] };
  } catch { return; }
}

/** A friend that runs here. Everything in it is measured on this computer. */
export interface LocalFriend {
  brand: string;
  /** False: nothing of this brand can run right now (not installed, signed out, no key). */
  available: boolean;
  models: LocalModel[];
  /** The key of the model that answers: the picked one, else the runtime's own default. Empty only for a brand that cannot run now. */
  model: string;
  /** A machine code for the last answer that could not be given. Never prose. */
  lastError?: { code: string; at: string };
}

export const localContactId = (brand: string) => "local:" + brand;
export const localBrandIdOf = (contactId: string) => contactId.startsWith("local:") && isLocalBrandId(contactId.slice(6)) ? contactId.slice(6) : undefined;

export interface LocalFriendRow extends LocalFriend { name: string; logo: string | null; connectionId?: string }

/**
 * One list: the friends that run here first, then the relay's. A local friend
 * the relay already knows keeps the relay's row (its id, its rooms) and gains
 * `local`; one the relay does not know yet is a row of its own.
 */
export function mergeLocalFriends(contacts: readonly ChatContact[], rows: readonly LocalFriendRow[]): ChatContact[] {
  const linked = new Map(rows.filter(row => row.connectionId).map(row => [row.connectionId as string, row]));
  const mine: ChatContact[] = [];
  const used = new Set<string>();
  for (const row of rows) {
    const { name, logo, connectionId, ...local } = row;
    const known = connectionId ? contacts.find(contact => contact.id === connectionId) : undefined;
    if (known) used.add(known.id);
    mine.push({
      ...(known ?? { id: localContactId(row.brand), provider: row.brand, lastSeenAt: null, rooms: [] }),
      name, status: row.available ? "connected" : "pending", local: { ...local, logo },
    });
  }
  return [...mine, ...contacts.filter(contact => !used.has(contact.id) && !linked.has(contact.id))];
}
