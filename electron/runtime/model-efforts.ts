// Effort levels a runtime publishes about its own models, read where the vendor keeps them. One rule for every runtime that has
// levels: a picker shows what the runtime says, in ascending order, and a runtime that says nothing shows no effort control.
//   claude-code  the CLI's own model list (claude-models.ts)          codex  its models_cache.json (codex-models.ts)
//   grok         its models_cache.json (here)                         ACP    the `thought_level` option of session/new (acp.ts)
//   antigravity  the level is part of the model id (antigravity-effort.ts)
//   byok         the host catalog's levels, for the three APIs whose adapter sends one (here)
import fs from "node:fs";
import path from "node:path";
import type { CatalogModel } from "../../shared/model-catalog";
import type { ByokBackend } from "../../shared/models";

const LEVELS = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"];
const LEVEL_RE = /^[a-z][a-z0-9_-]{0,31}$/;

/**
 * Ascending, without repeats. Empty unless at least one is a level word every vendor uses: Kimi's ACP `thinking` option offers
 * `off` and `on`, which is a switch, not an effort. A level this list does not know keeps its place after the known ones.
 */
export function orderedEfforts(values: readonly unknown[]): string[] {
  const levels = [...new Set(values.flatMap((value) => (typeof value === "string" && LEVEL_RE.test(value.trim().toLowerCase()) ? [value.trim().toLowerCase()] : [])))];
  if (!levels.some((level) => level !== "none" && LEVELS.includes(level))) return [];
  const rank = (level: string): number => { const at = LEVELS.indexOf(level); return at < 0 ? LEVELS.length : at; };
  return levels.sort((left, right) => rank(left) - rank(right));
}

/** The English name of a level, with the words of the screens (renderer/lib/effort-label.ts, the phone's own table). */
export function effortName(id: string): string {
  if (id === "xhigh") return "Extra high";
  return id.split(/[-_\s]+/).filter(Boolean).map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
}

/** The shape RuntimeStatus.efforts carries. Screens translate the names they know. */
export function effortRows(levels: readonly string[]): Array<{ id: string; label: string }> {
  return levels.map((id) => ({ id, label: effortName(id) }));
}

/** The rows of Grok Build's own cache, rewritten by every `grok models`. Unreadable = none. */
function grokCacheRows(grokHome: string): Array<[id: string, info: Record<string, unknown>]> {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(grokHome, "models_cache.json"), "utf8")) as { models?: Record<string, { info?: Record<string, unknown> }> };
    return Object.entries(parsed.models ?? {}).slice(0, 200).flatMap(([id, row]) => (row?.info ? [[id, row.info]] : []));
  } catch {
    return [];
  }
}

/** `models.<id>.info.name`: "Grok 4.7". */
export function readGrokModelNames(grokHome: string): Record<string, string> {
  return Object.fromEntries(grokCacheRows(grokHome).flatMap(([id, info]) => (typeof info.name === "string" && info.name.trim() ? [[id, info.name.trim()]] : [])));
}

/** `models.<id>.info.reasoning_efforts[].value`. */
export function readGrokModelEfforts(grokHome: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [id, info] of grokCacheRows(grokHome)) {
    const rows = Array.isArray(info.reasoning_efforts) ? info.reasoning_efforts as Array<{ value?: unknown }> : [];
    if (info.supports_reasoning_effort === false) out[id] = [];
    else if (rows.length > 0) out[id] = orderedEfforts(rows.map((level) => level?.value));
  }
  return out;
}

/** The APIs whose adapter puts an effort on the wire (byok.ts output_config.effort / thinkingLevel, openai-wire-family.ts). */
const BYOK_EFFORT_LEVELS: Partial<Record<ByokBackend, readonly string[]>> = {
  anthropic: ["low", "medium", "high", "xhigh", "max"],
  openai: ["none", "minimal", "low", "medium", "high", "xhigh", "max"],
  google: ["minimal", "low", "medium", "high"],
};

/** Levels of one API model: what the catalog says about it, kept to what the adapter can send. Undefined = not known, nothing offered. */
export function byokModelEfforts(backend: ByokBackend, row: Pick<CatalogModel, "reasoningEfforts"> | undefined): string[] | undefined {
  const sendable = BYOK_EFFORT_LEVELS[backend];
  if (!sendable || !row?.reasoningEfforts?.length) return undefined;
  const levels = orderedEfforts(row.reasoningEfforts).filter((level) => sendable.includes(level));
  return levels.length > 0 ? levels : undefined;
}
