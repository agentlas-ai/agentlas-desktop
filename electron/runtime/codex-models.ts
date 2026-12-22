import fs from "node:fs/promises";
import { constants, type BigIntStats } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DiscoveryOutcome } from "../../shared/model-discovery";
import { settleDiscovery } from "./model-discovery-store";
import { registerDiscoveredCliModels } from "../../shared/models";

const MAX_MODEL_CACHE_BYTES = 2 * 1024 * 1024;
const MAX_MODEL_COUNT = 512;
const MAX_CONTEXT_WINDOW = 10_000_000;
const MODEL_ID_RE = /^[a-z0-9][a-z0-9._-]{0,127}$/;
const SAFE_TOKEN_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
// 알려진 값은 "정책 상한과 비교할 랭크"로만 쓴다 — "이 값이 유효한가" 게이트로 쓰지 않는다.
// 2026-07-28 라이브 실측: codex debug models가 gpt-5.6-sol에 supported_reasoning_levels로
// "ultra"(자동 위임)를 광고했는데, 이 배열로 게이트를 걸면 provider가 이미 지원을 시작한
// 값을 우리가 조용히 버린다. 새 값이 나올 때마다 이 배열을 고치는 게 아니라, provider가
// 보내는 순서(=능력 랭크, Codex 계약)를 신뢰하는 쪽으로 뒤집는다.
const KNOWN_CODEX_EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
const EFFORT_TOKEN_RE = /^[a-z][a-z0-9-]{0,23}$/;
const ACTIVE_APPLY_PATCH_TYPES = new Set(["freeform"]);
const ACTIVE_SHELL_TYPES = new Set(["shell_command"]);

/** 열린 어휘 — provider가 새 리즌 레벨을 추가해도 여기서 다시 코드를 고치지 않는다. */
export type CodexModelEffort = string;

export type CodexModelInventoryEntry = {
  id: string;
  /** Conservative usable context from the CLI cache, not the larger optional maximum. */
  contextWindow: number | null;
  capabilities: string[];
  supportsTools: boolean | null;
  supportsMultimodal: boolean | null;
  /** null means the cache did not provide a structurally valid per-model list. */
  efforts: CodexModelEffort[] | null;
  /** Provider-authored default for this exact model, when present and valid. */
  defaultEffort: CodexModelEffort | null;
};

type CodexModelCache = {
  models?: Array<{
    slug?: unknown;
    display_name?: unknown;
    visibility?: unknown;
    context_window?: unknown;
    effective_context_window_percent?: unknown;
    input_modalities?: unknown;
    apply_patch_tool_type?: unknown;
    shell_type?: unknown;
    supports_parallel_tool_calls?: unknown;
    supports_search_tool?: unknown;
    supported_reasoning_levels?: unknown;
    default_reasoning_level?: unknown;
  }>;
};

function sameFile(left: BigIntStats, right: BigIntStats): boolean {
  if (!left.isFile() || !right.isFile()) return false;
  if (left.dev > 0n && right.dev > 0n && left.dev !== right.dev) return false;
  if (left.ino > 0n && right.ino > 0n && left.ino !== right.ino) return false;
  if (left.birthtimeNs > 0n && right.birthtimeNs > 0n && left.birthtimeNs !== right.birthtimeNs) {
    return false;
  }
  return left.size === right.size &&
    left.mtimeNs === right.mtimeNs &&
    left.ctimeNs === right.ctimeNs;
}

/**
 * Codex replaces models_cache.json atomically (new inode), so a read that straddles the swap sees a
 * different inode/size between its lstat/fstat/lstat checks and was reported as "no-cache" 103 times in
 * the Youtube room's log (2026-10-07..10). A swap settles within milliseconds: retry the whole stable read
 * a few times before giving up. Genuinely absent/oversized/symlinked files still return null on the first pass.
 */
async function readStableCache(cachePath: string): Promise<string | null> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const text = await readStableCacheOnce(cachePath);
    if (text !== null) return text;
    if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
  }
  return null;
}

async function readStableCacheOnce(cachePath: string): Promise<string | null> {
  let handle: Awaited<ReturnType<typeof fs.open>> | null = null;
  try {
    const pathBefore = await fs.lstat(cachePath, { bigint: true });
    if (
      pathBefore.isSymbolicLink() ||
      !pathBefore.isFile() ||
      pathBefore.size <= 0n ||
      pathBefore.size > BigInt(MAX_MODEL_CACHE_BYTES)
    ) {
      return null;
    }

    const noFollow = typeof constants.O_NOFOLLOW === "number" ? constants.O_NOFOLLOW : 0;
    // O_NONBLOCK is not a portable regular-file flag on Windows. The cache is
    // bounded before opening, so a blocking descriptor read is both safe and
    // cross-platform.
    handle = await fs.open(cachePath, constants.O_RDONLY | noFollow);
    const before = await handle.stat({ bigint: true });
    if (!before.isFile() || !sameFile(pathBefore, before)) return null;

    const bytes = Buffer.allocUnsafe(Number(before.size));
    let offset = 0;
    while (offset < bytes.byteLength) {
      const result = await handle.read(bytes, offset, bytes.byteLength - offset, offset);
      if (result.bytesRead === 0) return null;
      offset += result.bytesRead;
    }
    const overflow = Buffer.allocUnsafe(1);
    if ((await handle.read(overflow, 0, 1, offset)).bytesRead !== 0) return null;

    const after = await handle.stat({ bigint: true });
    const pathAfter = await fs.lstat(cachePath, { bigint: true });
    if (pathAfter.isSymbolicLink() || !sameFile(before, after) || !sameFile(after, pathAfter)) {
      return null;
    }
    return bytes.toString("utf8");
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

function conservativeContextWindow(model: NonNullable<CodexModelCache["models"]>[number]): number | null {
  const rawWindow = model.context_window;
  const rawPercent = model.effective_context_window_percent;
  if (
    typeof rawWindow !== "number" ||
    !Number.isSafeInteger(rawWindow) ||
    rawWindow <= 0 ||
    rawWindow > MAX_CONTEXT_WINDOW ||
    typeof rawPercent !== "number" ||
    !Number.isFinite(rawPercent) ||
    rawPercent <= 0 ||
    rawPercent > 100
  ) {
    return null;
  }
  const effective = Math.floor(rawWindow * rawPercent / 100);
  return effective > 0 && effective <= rawWindow ? effective : null;
}

function multimodalSupport(model: NonNullable<CodexModelCache["models"]>[number]): boolean | null {
  if (!("input_modalities" in model)) return null;
  if (!Array.isArray(model.input_modalities) || model.input_modalities.length > 16) return null;
  const modalities: string[] = [];
  for (const raw of model.input_modalities) {
    if (typeof raw !== "string") return null;
    const modality = raw.trim().toLowerCase();
    if (!SAFE_TOKEN_RE.test(modality)) return null;
    modalities.push(modality);
  }
  return modalities.includes("image");
}

function toolSupport(model: NonNullable<CodexModelCache["models"]>[number]): boolean | null {
  const stringKeys = ["apply_patch_tool_type", "shell_type"] as const;
  const booleanKeys = ["supports_parallel_tool_calls", "supports_search_tool"] as const;
  let allPresentAndValid = true;
  let positive = false;

  for (const key of stringKeys) {
    if (!(key in model)) {
      allPresentAndValid = false;
      continue;
    }
    const value = model[key];
    if (value === null || value === "") continue;
    if (typeof value !== "string") {
      allPresentAndValid = false;
      continue;
    }
    const normalized = value.trim().toLowerCase();
    if (!SAFE_TOKEN_RE.test(normalized)) {
      allPresentAndValid = false;
      continue;
    }
    const activeValues = key === "apply_patch_tool_type"
      ? ACTIVE_APPLY_PATCH_TYPES
      : ACTIVE_SHELL_TYPES;
    if (activeValues.has(normalized)) positive = true;
    else allPresentAndValid = false;
  }
  for (const key of booleanKeys) {
    if (!(key in model)) {
      allPresentAndValid = false;
      continue;
    }
    const value = model[key];
    if (typeof value !== "boolean") {
      allPresentAndValid = false;
      continue;
    }
    if (value) positive = true;
  }
  if (positive) return true;
  return allPresentAndValid ? false : null;
}

function modelEfforts(model: NonNullable<CodexModelCache["models"]>[number]): CodexModelEffort[] | null {
  if (!("supported_reasoning_levels" in model)) return null;
  if (!Array.isArray(model.supported_reasoning_levels) || model.supported_reasoning_levels.length > 32) {
    // Present-but-invalid metadata must not fall through to a broader generic
    // Codex capability list in the allocator.
    return [];
  }
  // 순서를 그대로 보존한다 — Codex 계약상 이 배열의 순서 자체가 능력 랭크다
  // (실측: low, medium, high, xhigh, max, ultra 오름차순). 신택스만 검증하고
  // 값의 "화이트리스트 존재"는 더 이상 게이트로 쓰지 않는다.
  const found: CodexModelEffort[] = [];
  const seen = new Set<string>();
  for (const raw of model.supported_reasoning_levels) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const effort = (raw as { effort?: unknown }).effort;
    if (typeof effort !== "string") continue;
    const normalized = effort.trim().toLowerCase();
    if (!EFFORT_TOKEN_RE.test(normalized) || seen.has(normalized)) continue;
    seen.add(normalized);
    found.push(normalized);
  }
  return found;
}

function modelDefaultEffort(
  model: NonNullable<CodexModelCache["models"]>[number],
  efforts: readonly CodexModelEffort[] | null,
): CodexModelEffort | null {
  if (typeof model.default_reasoning_level !== "string") return null;
  const normalized = model.default_reasoning_level.trim().toLowerCase();
  if (!EFFORT_TOKEN_RE.test(normalized)) return null;
  // A structurally valid per-model list is authoritative. Never accept a
  // default that contradicts the supported values beside it in the same cache.
  if (efforts !== null && !efforts.includes(normalized)) return null;
  return normalized;
}

/**
 * Resolve the exact CLI effort from the same host cache used by allocation.
 * Unknown models retain the legacy max->xhigh guard that prevents a Claude
 * override from crashing Codex; an explicit model profile is authoritative.
 */
export function resolveCodexModelEffort(
  inventory: readonly CodexModelInventoryEntry[],
  modelId: string | null | undefined,
  requested: unknown,
): CodexModelEffort | null {
  if (typeof requested !== "string") return null;
  const normalized = requested.trim().toLowerCase();
  if (!EFFORT_TOKEN_RE.test(normalized)) return null;
  const profile = modelId ? inventory.find((candidate) => candidate.id === modelId) : undefined;
  if (profile?.efforts !== null && profile?.efforts !== undefined) {
    // 라이브 인벤토리가 있으면 그 모델이 광고한 목록이 유일한 진실이다.
    // 정확히 지원하면(예: 이 모델이 진짜 "ultra"를 안다) 그대로 통과.
    if (profile.efforts.includes(normalized)) return normalized;
    // 정확히 없으면 "이 모델이 지원하는 것 중 요청보다 낮거나 같은 랭크의 최고값"으로
    // 내린다. 랭크는 알려진 7단계 표에서만 구할 수 있다 — 요청값도 모델 목록의 값도
    // 그 표에 없으면(둘 다 미지의 새 어휘) 비교 근거가 없으므로 값을 지어내지 않고
    // null을 돌려 호출부가 effort 지정 없이 그 모델의 자체 기본값을 쓰게 한다.
    const requestedRank = KNOWN_CODEX_EFFORTS.indexOf(normalized as typeof KNOWN_CODEX_EFFORTS[number]);
    if (requestedRank === -1) return null;
    const below = profile.efforts.filter((candidate) => {
      const rank = KNOWN_CODEX_EFFORTS.indexOf(candidate as typeof KNOWN_CODEX_EFFORTS[number]);
      return rank !== -1 && rank <= requestedRank;
    });
    return below.at(-1) ?? null;
  }
  // 라이브 인벤토리 없음(계정 카탈로그 미조회) — 알려진 값만 안전하게 통과시키고,
  // 미지의 값은 이 모델이 실제로 지원하는지 증명할 방법이 없으므로 거절한다.
  if (!(KNOWN_CODEX_EFFORTS as readonly string[]).includes(normalized)) return null;
  return normalized === "max" ? "xhigh" : normalized;
}

/**
 * Resolve an explicit effort even when the caller selected only a model.
 *
 * Codex also reads a global `model_reasoning_effort` from config.toml. If a
 * chat pins Spark but leaves effort unset, allowing that global value through
 * can attach another model's `max` and make the provider reject the turn. The
 * exact model's advertised default wins; if older cache data omitted a default,
 * the lowest advertised supported value is the conservative executable choice.
 */
export function defaultCodexModelEffort(
  inventory: readonly CodexModelInventoryEntry[],
  modelId: string | null | undefined,
): CodexModelEffort | null {
  if (!modelId) return null;
  const profile = inventory.find((candidate) => candidate.id === modelId);
  if (!profile) return null;
  return profile.defaultEffort ?? profile.efforts?.[0] ?? null;
}

/**
 * Read the account-scoped model list that the installed Codex CLI fetched.
 * Modern Codex uses the GPT family directly (for example gpt-5.6-terra), so
 * Agentlas must not invent a parallel `*-codex` name or expose models that the
 * signed-in workspace cannot actually select.
 */
export async function readCodexModelInventory(
  codexHome = process.env.CODEX_HOME || path.join(os.homedir(), ".codex"),
): Promise<CodexModelInventoryEntry[]> {
  const cachePath = path.join(codexHome, "models_cache.json");
  try {
    return inventoryFromCacheText(await readStableCache(cachePath));
  } catch {
    // First launch/offline/corrupt cache: fail closed for this read. The last
    // valid process inventory remains registered, and the CLI keeps its own
    // account default when no explicit model is available.
    return [];
  }
}

function inventoryFromCacheText(raw: string | null): CodexModelInventoryEntry[] {
  try {
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CodexModelCache;
    if (!Array.isArray(parsed.models) || parsed.models.length > MAX_MODEL_COUNT) return [];

    const seen = new Set<string>();
    const inventory: CodexModelInventoryEntry[] = [];
    for (const model of parsed.models) {
      // `hide` entries are internal surfaces such as auto-review, not picker models.
      if (model?.visibility !== "list" || typeof model.slug !== "string") continue;
      const id = model.slug.trim();
      if (!MODEL_ID_RE.test(id) || seen.has(id)) continue;
      seen.add(id);
      const supportsTools = toolSupport(model);
      const supportsMultimodal = multimodalSupport(model);
      const efforts = modelEfforts(model);
      inventory.push({
        id,
        contextWindow: conservativeContextWindow(model),
        capabilities: [
          ...(supportsTools === true ? ["tools"] : []),
          ...(supportsMultimodal === true ? ["multimodal"] : []),
        ],
        supportsTools,
        supportsMultimodal,
        efforts,
        defaultEffort: modelDefaultEffort(model, efforts),
      });
    }
    if (inventory.length > 0) {
      // Keep the last valid account inventory. A transient/corrupt cache read
      // must not replace it with a compiled version list or erase allocation
      // tiers midway through the process lifetime.
      registerDiscoveredCliModels("codex", inventory.map((model) => model.id));
    }
    return inventory;
  } catch {
    // A corrupt or half-written cache yields no list; the last valid inventory stays registered.
    return [];
  }
}

/** The names Codex shows for the same models (`display_name`), by id. */
function namesFromCacheText(raw: string): Record<string, string> {
  try {
    const models = (JSON.parse(raw) as CodexModelCache).models;
    return Object.fromEntries((Array.isArray(models) ? models : []).slice(0, MAX_MODEL_COUNT).flatMap((model) =>
      typeof model?.slug === "string" && typeof model.display_name === "string" && model.display_name.trim()
        ? [[model.slug.trim(), model.display_name.trim()]] : []));
  } catch {
    return {};
  }
}

export async function readCodexModelIds(
  codexHome = process.env.CODEX_HOME || path.join(os.homedir(), ".codex"),
): Promise<string[]> {
  return (await readCodexModelInventory(codexHome)).map((model) => model.id);
}

/**
 * DiscoveryOutcome view of the codex inventory (PRD 2026-08-15 D-1). The
 * cache file is a vendor-owned structured source, so a present-but-unparsable
 * file is `failed` (loud) while an absent file on a fresh install is `failed`
 * with reason `no-cache` — the picker then shows the last-good list as stale.
 */
export async function readCodexModelDiscovery(
  codexHome = process.env.CODEX_HOME || path.join(os.homedir(), ".codex"),
): Promise<{ inventory: CodexModelInventoryEntry[]; discovery: DiscoveryOutcome }> {
  const cachePath = path.join(codexHome, "models_cache.json");
  let raw = "";
  try {
    raw = (await readStableCache(cachePath)) ?? "";
  } catch {
    raw = "";
  }
  // One read decides both "present" and the list. Reading the file a second time raced Codex rewriting it: the
  // first read saw the cache, the second an empty or half-written one, and discovery reported a false
  // "yield-regression:1-lines-0-models" (production 2026-10-04 four times, 2026-10-06 10:33Z).
  const inventory = inventoryFromCacheText(raw || null);
  const discovery = settleDiscovery("codex", {
    stdout: raw ? "cache:present" : "",
    models: inventory.map((model) => model.id),
    exitCode: null,
    source: "file",
  });
  if (discovery.status === "failed" && !raw) discovery.reason = "no-cache";
  return { inventory, discovery: { ...discovery, names: namesFromCacheText(raw) } };
}
