import type {
  ExperienceMcpRequirement,
} from "../../shared/types";

const SAFE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:@-]{2,255}$/;
const UNSAFE_ID_RE = /(?:^[/\\]|:\/\/|\\|\/Users\/|\/home\/|file:|api[_-]?key|token|secret|password|authorization|cookie)/i;

function safeId(value: unknown, label: string): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!SAFE_ID_RE.test(text) || UNSAFE_ID_RE.test(text)) {
    throw new Error(`${label} must be a value-free identifier.`);
  }
  return text;
}

export function normalizeExperienceMcpRequirements(
  value: unknown,
  fallbackCatalogIds: string[] = [],
): ExperienceMcpRequirement[] {
  const explicit = value !== undefined;
  const source = explicit
    ? value
    : fallbackCatalogIds.map((catalogId) => ({ catalogId, required: false, alternatives: [] }));
  if (!Array.isArray(source) || source.length > 32) {
    throw new Error("Experience MCP requirements must be an array of at most 32 catalog references.");
  }
  const byCatalog = new Map<string, ExperienceMcpRequirement>();
  for (const raw of source) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      if (explicit) throw new Error("Experience MCP requirement must be an object.");
      continue;
    }
    const item = raw as Record<string, unknown>;
    if (Object.keys(item).some((key) => !["catalogId", "required", "alternatives"].includes(key))) {
      throw new Error("Experience MCP requirement contains unsupported fields.");
    }
    let catalogId: string;
    try {
      catalogId = safeId(item.catalogId, "MCP catalogId");
    } catch (error) {
      if (explicit) throw error;
      continue;
    }
    if (typeof item.required !== "boolean") {
      throw new Error("Experience MCP requirement requires an explicit required boolean.");
    }
    if (!Array.isArray(item.alternatives) || item.alternatives.length > 8) {
      throw new Error("Experience MCP alternatives must be an array of at most 8 catalog IDs.");
    }
    const alternatives = [...new Set(item.alternatives.map((entry) => safeId(entry, "MCP alternative")))]
      .filter((entry) => entry !== catalogId)
      .sort();
    if (alternatives.length !== item.alternatives.length) {
      throw new Error("Experience MCP alternatives must be unique and cannot reference the primary catalog ID.");
    }
    if (byCatalog.has(catalogId)) {
      if (explicit) throw new Error("Experience MCP catalog IDs must be unique.");
      continue;
    }
    byCatalog.set(catalogId, { catalogId, required: item.required, alternatives });
  }
  return [...byCatalog.values()].sort((left, right) => left.catalogId.localeCompare(right.catalogId));
}

/**
 * Owner-only readable title for the local Experience Map. The map is a local
 * render surface (never exported), so real local titles are allowed here —
 * but secret-looking values are still dropped as defense in depth, and the
 * label is flattened to one short line.
 */
/**
 * The agent-facing copy of an experience map (app.call): the owner-local titles (localLabel) are removed, safeLabel stays.
 * The map is drawn for the owner; a local title (pack name, memory candidate text) never reaches an agent or a model.
 */
export function withoutOwnerLocalLabels<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => withoutOwnerLocalLabels(item)) as T;
  if (!value || typeof value !== "object") return value;
  const copy: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value as Record<string, unknown>)) if (key !== "localLabel") copy[key] = withoutOwnerLocalLabels(field);
  return copy as T;
}
