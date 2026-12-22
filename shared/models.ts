// BYOK 모델 카탈로그 + 런타임별 컨텍스트 관리 정책.
// main(러너/감지)과 renderer(설정/채팅 UI)가 공유한다.
//
// 핵심 구분 (CONTEXT_MANAGED_BY):
//  - "runtime"  : CLI 도구(Claude Code/Codex/Antigravity)가 세션·컨텍스트 윈도우·압축을 자체적으로
//                 자동 관리한다. Agentlas는 위임만 하고 모델/압축을 손대지 않는다 → UI도 "자동"으로 표기.
//  - "agentlas" : BYOK 직접 API / Ollama — 대화 히스토리를 Agentlas가 직접 들고 있으므로
//                 모델 선택·1M 컨텍스트·히스토리 압축을 Agentlas가 구현/적용한다.
import type { RuntimeKind } from "./types";
import { API_GATEWAY_BACKENDS, type ApiGatewayBackend } from "./api-gateways";
import { AGENTLAS_SERVING_MODELS } from "./agentlas-serving";

export type ByokBackend =
  | "anthropic"
  | "openai"
  | "google"
  | "upstage"
  | "custom"
  | "glm"
  | "kimi"
  | "deepseek"
  | "minimax"
  | "xai"
  | "openrouter"
  | ApiGatewayBackend;

export interface ModelOption {
  /** vendor API에 그대로 전달되는 모델 ID */
  id: string;
  /** UI 표시 라벨 */
  label: string;
  /** 기본 컨텍스트 윈도우(토큰) — 압축 임계값 산정의 기준 */
  contextWindow: number;
  /** 이미지 입력(멀티모달) 지원 여부 */
  multimodal: boolean;
  /** 긴 컨텍스트(≥1M) 지원 모델이면 설정 */
  longContext?: {
    /** 확장 컨텍스트 토큰 수 (예: 1_000_000) */
    tokens: number;
    /**
     * - "auto"        : 모델이 기본 제공 (헤더/옵션 불필요) — OpenAI GPT-4.1, Gemini 등
     * - "beta-header" : Anthropic 1M 베타 헤더가 있어야 활성 → 사용자 토글(opt-in)
     */
    mode: "auto" | "beta-header";
  };
}

/** Anthropic 1M 컨텍스트 베타 헤더 값. beta-header 모델 + 사용자 토글 ON일 때만 전송. */
export const ANTHROPIC_1M_BETA = "context-1m-2025-08-07";

// Provider model IDs are intentionally not compiled into the app. The main
// process reads each provider's live catalog and the UI always offers a manual
// model-ID escape hatch. This keeps new model generations usable without a
// desktop release. Unknown capabilities stay unknown; we never invent a
// context-window or multimodal claim from a model-name regex.
export const BYOK_MODELS: Record<ByokBackend, ModelOption[]> = {
  anthropic: [],
  openai: [],
  google: [],
  upstage: [],
  custom: [],
  glm: [],
  kimi: [],
  deepseek: [],
  minimax: [],
  xai: [],
  openrouter: [],
  opengateway: [],
  opencode: [],
  infistar: [],
  bedrock: [],
};

/** No versioned BYOK default is pinned. Discovery/manual selection is authoritative. */
export const DEFAULT_BYOK_MODEL: Partial<Record<ByokBackend, string>> = {};

// BYOK 백엔드의 정본 목록 — providers.ts 등 다른 사본을 두지 말고 이걸 import한다.
// satisfies + Exclude 검사로 ByokBackend 유니온이 자라면 컴파일 에러가 난다.
export const BYOK_BACKENDS_ALL = [
  "anthropic",
  "openai",
  "google",
  "upstage",
  "custom",
  "glm",
  "kimi",
  "deepseek",
  "minimax",
  "xai",
  "openrouter",
  ...API_GATEWAY_BACKENDS,
] as const satisfies readonly ByokBackend[];

type _MissingByokBackend = Exclude<ByokBackend, (typeof BYOK_BACKENDS_ALL)[number]>;
const _byokExhaustive: _MissingByokBackend extends never ? true : never = true;
void _byokExhaustive;

function isByokBackend(backend: string): backend is ByokBackend {
  return (BYOK_BACKENDS_ALL as readonly string[]).includes(backend);
}

/**
 * Anthropic Messages API 호환 서드파티 프로바이더 프리셋.
 * base URL만 프리셋으로 바꾸면 Claude 호환 클라이언트(우리 앱 포함)로 그대로 호출된다.
 * 사용자는 키만 입력하면 되고(연결 시 base URL 자동 주입), 구독 플랜이 있으면 그 키로 구독 쿼터를 쓴다.
 */
export interface AnthropicCompatProvider {
  label: string;
  /** `${baseUrl}/v1/messages` 로 호출 */
  baseUrl: string;
  /** 키 발급 페이지 */
  signupUrl: string;
  /** 정액 구독(코딩 플랜) 존재 여부 — UI 안내용 */
  hasSubscription: boolean;
}

export const ANTHROPIC_COMPAT_PROVIDERS: Partial<Record<ByokBackend, AnthropicCompatProvider>> = {
  glm: {
    label: "GLM (Z.ai)",
    baseUrl: "https://api.z.ai/api/anthropic",
    signupUrl: "https://z.ai/subscribe",
    hasSubscription: true,
  },
};

export function anthropicCompatProvider(backend: string): AnthropicCompatProvider | undefined {
  return (ANTHROPIC_COMPAT_PROVIDERS as Record<string, AnthropicCompatProvider | undefined>)[backend];
}

export function byokModels(backend: string): ModelOption[] {
  return isByokBackend(backend) ? BYOK_MODELS[backend] : [];
}

export function findByokModel(
  backend: string,
  id: string | null | undefined,
): ModelOption | undefined {
  if (!id) return undefined;
  return byokModels(backend).find((m) => m.id === id);
}

export function defaultByokModel(backend: string): string | undefined {
  return isByokBackend(backend) ? DEFAULT_BYOK_MODEL[backend] : undefined;
}

/**
 * 모델이 긴 컨텍스트를 "지금" 쓸 수 있으면 토큰 수, 아니면 null.
 * - auto 모드: 항상 사용 가능
 * - beta-header 모드: enabled(사용자 토글)가 true일 때만
 */
export function activeLongContextTokens(
  backend: string,
  id: string | null | undefined,
  enabled: boolean,
): number | null {
  const m = findByokModel(backend, id);
  if (!m?.longContext) return null;
  if (m.longContext.mode === "auto" || enabled) return m.longContext.tokens;
  return null;
}

/**
 * Context-window lookup supplied by the main process from the 4-tier model
 * catalog (electron/runtime/model-catalog.ts). shared/ stays I/O-free, so the
 * catalog is injected rather than imported. Before this hook, BYOK_MODELS was
 * empty for every backend and this function returned the 128,000 constant for
 * every model — compaction thresholds were a guess (PRD 2026-08-15 D-4).
 */
export type ContextWindowResolver = (backend: string, id: string) => number | undefined;
let contextWindowResolver: ContextWindowResolver | null = null;
export function setContextWindowResolver(resolver: ContextWindowResolver | null): void {
  contextWindowResolver = resolver;
}

/** The last-resort default when no layer of the catalog knows the model. */
export const UNKNOWN_CONTEXT_WINDOW = 128_000;

/** Capacity provenance for an actual selected model. Unknown must not be
 * misreported as a discovered 128k model; callers may use a conservative
 * estimate but should surface that estimate explicitly. */
export function resolveEffectiveContextWindow(
  backend: string,
  id: string | null | undefined,
  longEnabled: boolean,
): { contextWindow: number | null; source: "built-in" | "catalog" | "unknown" } {
  const m = findByokModel(backend, id);
  const long = activeLongContextTokens(backend, id, longEnabled);
  if (long) return { contextWindow: long, source: "built-in" };
  if (m?.contextWindow) return { contextWindow: m.contextWindow, source: "built-in" };
  if (id && contextWindowResolver) {
    try {
      const known = contextWindowResolver(backend, id);
      if (typeof known === "number" && Number.isFinite(known) && known > 0) {
        return { contextWindow: Math.floor(known), source: "catalog" };
      }
    } catch { /* unresolved, never turn a lookup error into capacity evidence */ }
  }
  return { contextWindow: null, source: "unknown" };
}

/** 압축 임계값 산정용 — 긴 컨텍스트가 활성이면 그 토큰, 아니면 모델 기본 윈도우. */
export function effectiveContextWindow(
  backend: string,
  id: string | null | undefined,
  longEnabled: boolean,
): number {
  return resolveEffectiveContextWindow(backend, id, longEnabled).contextWindow ?? UNKNOWN_CONTEXT_WINDOW;
}

/** beta-header 토글이 의미 있는 모델인지 (UI에 1M 토글을 보여줄지 결정) */
export function needsLongContextToggle(
  backend: string,
  id: string | null | undefined,
): boolean {
  return findByokModel(backend, id)?.longContext?.mode === "beta-header";
}

/** 컨텍스트/압축을 누가 관리하는가. [[runner]] 위임 정책의 단일 출처. */
export const CONTEXT_MANAGED_BY: Record<RuntimeKind, "runtime" | "agentlas"> = {
  "claude-code": "runtime",
  codex: "runtime",
  antigravity: "runtime",
  kimi: "runtime",
  grok: "runtime",
  cursor: "runtime",
  byok: "agentlas",
  ollama: "agentlas",
  lmstudio: "agentlas",
  mlx: "agentlas",
  "agentlas-local": "agentlas",
  acp: "runtime",
  // 서빙 실행은 세션도 압축도 우리가 들고 있다 — CLI 처럼 위임할 상대가 없다.
  agentlas: "agentlas",
};

/**
 * 모델을 생략해도 되는 런타임은 자체 설정으로 모델을 결정한다.
 * BYOK·로컬·Agentlas 서빙은 그런 기본값 계약이 없으므로 실제 모델을 반드시 고른다.
 */
const EXPLICIT_MODEL_RUNTIME_KINDS = new Set<RuntimeKind>([
  "byok",
  "ollama",
  "lmstudio",
  "mlx",
  "agentlas-local",
  "agentlas",
]);

export function runtimeUsesEngineModelSetting(kind: RuntimeKind): boolean {
  return !EXPLICIT_MODEL_RUNTIME_KINDS.has(kind);
}

// ── CLI 런타임 모델 선택 ──────────────────────────────────
// CLI 도구는 컨텍스트·압축을 자체 관리하지만(CONTEXT_MANAGED_BY === "runtime"),
// 모델은 `--model`로 고를 수 있다. 컨텍스트 관리와 모델 선택은 독립.
// 빈 model(undefined)은 런타임 자체 설정 사용 — --model을 전달하지 않는다.
//
// 헤드리스(-p) 한계: Claude Code의 인터랙티브 메뉴에 있는 "빠른 모드"와 `model[1m]`(1M) 변형은
// CLI 플래그가 없어 옮길 수 없다. 대신 claude는 `--effort`(작업량)를 지원한다.
/** 보조 표기 키. 라벨은 하드코딩하지 말고 cliModelTagLabel()로 로케일 변환. */
export type CliModelTag = "legacy" | "preview" | "credits" | "newest" | "pinned";

export interface CliModelOption {
  /** CLI 모델 플래그에 전달하는 값. claude는 opus/sonnet/haiku 별칭 또는 풀ID(claude-opus-4-7 등) */
  id: string;
  label: string;
  /** Host-authored Workforce capacity tier. Omitted when the host has no stable classification. */
  workforceTier?: "economy" | "balanced" | "frontier";
  /** 보조 표기 키(로케일 무관). 표시 라벨은 cliModelTagLabel(tag, locale). */
  tag?: CliModelTag;
  /**
   * 이 별칭이 **실제로 어느 모델로 풀렸는지** — 실행이 알려준 값이지 우리가 적은 값이 아니다.
   *
   *
   *   "버전 바뀌어도 알아서 읽게 해라"). claude-code 는 모델 목록 명령이 없어서
   *   (detect.ts: `no-list-concept:cli-aliases`) 화면에 벤더 별칭 `opus` 만 보였다.
   *   버전을 여기 적어 두는 것은 답이 아니다 — 벤더가 세대를 올리는 순간 거짓이 된다
   *   (이 파일 아래 주석의 2026-07-28 실측이 같은 교훈이다).
   *   대신 실행 결과가 실제 모델 id 를 싣고 온다(claude `result.modelUsage` 키:
   *   "claude-opus-5[1m]"). 그것을 기록해 보여주면 세대가 바뀌어도 저절로 따라간다.
   */
  resolvedId?: string;
  /** Set on an exact version of an alias's family (`claude-opus-5-5` -> "opus"): it never moves to a newer one. Absent on the alias itself. */
  versionOf?: string;
}

// tag 키 → 로케일별 표시 라벨. IPC로는 키만 넘기고, 렌더러에서 로케일에 맞춰 변환.
const CLI_MODEL_TAG_LABELS: Record<CliModelTag, { ko: string; en: string }> = {
  legacy: { ko: "레거시", en: "Legacy" },
  preview: { ko: "프리뷰", en: "Preview" },
  // 고르기 **전에** 비용을 말한다. 쓰고 나서 알게 되면 그것은 통보지 선택이 아니다.
  credits: { ko: "크레딧 사용", en: "Uses credits" },
  // An alias and an exact version can carry the same name ("Opus 5.6"); these two say which one moves.
  newest: { ko: "항상 최신 버전", en: "Always the newest" },
  pinned: { ko: "이 버전 고정", en: "This version only" },
};

/** CLI 모델의 보조 표기(tag)를 로케일 라벨로. tag 없으면 빈 문자열. */
export function cliModelTagLabel(tag: string | undefined, locale: string): string {
  if (!tag) return "";
  const entry = CLI_MODEL_TAG_LABELS[tag as CliModelTag];
  if (!entry) return tag;
  return locale === "ko" ? entry.ko : entry.en;
}

// CLI inventories are runtime-authoritative. Only vendor-maintained aliases or
// non-versioned automatic selectors live here as offline fallbacks.
export const CLI_MODELS: Partial<Record<RuntimeKind, CliModelOption[]>> = {
  // Claude Code aliases follow the account's current generation.
  "claude-code": [
    { id: "opus", label: "Opus", workforceTier: "frontier" },
    { id: "sonnet", label: "Sonnet", workforceTier: "balanced" },
    { id: "haiku", label: "Haiku", workforceTier: "economy" },
    // Claude Code accepts this account model even when its local CLI does not
    // expose a model-list command. Keep it visible as a vendor alias rather
    // than treating an incomplete discovery result as proof that it is absent.
    { id: "fable", label: "Fable", workforceTier: "frontier" },
  ],
  codex: [],
  antigravity: [],
  // Kimi Code membership chooses the live account model. Keep the model
  // omitted unless the CLI itself exposes an authoritative inventory.
  kimi: [],
  grok: [],
  cursor: [{ id: "auto", label: "Cursor Auto" }],
  /*
   * Agentlas 서빙 — 세기 세 개가 목록의 전부다. 발견으로 늘어나지 않는다.
   * 라벨을 여기 두는 이유: 목록이 없으면 화면이 id 를 그대로 그려 "agentlas-normal" 이
   * 사용자에게 보인다.
   */
  agentlas: AGENTLAS_SERVING_MODELS.map((model) => ({
    id: model.id,
    label: model.label,
    tag: "credits" as const,
    workforceTier: model.tier === "hard" ? "frontier" : model.tier === "normal" ? "balanced" : "economy",
  })),
};

const DISCOVERED_CLI_MODELS = new Map<string, CliModelOption[]>();

// Codex publishes capacity siblings with stable semantic suffixes while the
// version prefix changes. Classify the suffix, never a versioned model ID.
// Completing a family only after two siblings were actually discovered keeps
// the host's Workforce tier map coherent without turning these inferred
// siblings into picker options; RuntimeStatus.availableModels remains the
// signed-in account's exact inventory.
const CODEX_WORKFORCE_SUFFIXES = [
  { suffix: "-sol", workforceTier: "frontier" },
  { suffix: "-terra", workforceTier: "balanced" },
  { suffix: "-luna", workforceTier: "economy" },
] as const satisfies ReadonlyArray<{
  suffix: string;
  workforceTier: NonNullable<CliModelOption["workforceTier"]>;
}>;

function codexTier(id: string): CliModelOption["workforceTier"] {
  return CODEX_WORKFORCE_SUFFIXES.find((entry) => id.endsWith(entry.suffix))?.workforceTier;
}

/** Register a runtime-owned CLI inventory without compiling model versions into Desktop. */
export function registerDiscoveredCliModels(kind: string, modelIds: readonly string[]): void {
  const unique = [...new Set(modelIds.map((id) => id.trim()).filter(Boolean))];
  const models = unique.map((id) => ({ id, label: id, ...(codexTier(id) ? { workforceTier: codexTier(id) } : {}) }));

  if (kind === "codex") {
    const families = new Map<string, Set<string>>();
    for (const id of unique) {
      const match = CODEX_WORKFORCE_SUFFIXES.find((entry) => id.endsWith(entry.suffix));
      if (!match) continue;
      const prefix = id.slice(0, -match.suffix.length);
      if (!prefix) continue;
      const siblings = families.get(prefix) ?? new Set<string>();
      siblings.add(match.suffix);
      families.set(prefix, siblings);
    }
    for (const [prefix, siblings] of families) {
      if (siblings.size < 2) continue;
      for (const entry of CODEX_WORKFORCE_SUFFIXES) {
        const id = `${prefix}${entry.suffix}`;
        if (!models.some((model) => model.id === id)) {
          models.push({ id, label: id, workforceTier: entry.workforceTier });
        }
      }
    }
  }

  DISCOVERED_CLI_MODELS.set(kind, models);
}

/** The rows a CLI named itself, with its own labels (Claude Code's aliases, claude-models.ts). */
export function registerListedCliModels(kind: string, models: readonly CliModelOption[]): void {
  DISCOVERED_CLI_MODELS.set(kind, models.map((model) => ({ ...model })));
}

/**
 * 별칭 → 실행에서 관측된 실제 모델 id. 키는 `${kind}:${alias}`.
 * 값의 출처는 오직 실행 결과다 — 여기에 손으로 넣는 값은 없다.
 */
const RESOLVED_CLI_ALIASES = new Map<string, string>();

/**
 * An exact Claude model id read as words: family, version, release date. `claude-opus-5-6` -> opus 5.6, `claude-opus-4-5-20251101`,
 * the older `claude-3-7-sonnet-20250219`, a context mark (`[1m]`) and a cloud prefix/suffix (`us.anthropic.…-v1:0`). Null for an alias
 * or any other id: nothing is guessed. The one place a version name is made; the numbers come from the id alone.
 */
export function parseClaudeModelId(id: string | null | undefined): { family: string; version: number[]; dated: boolean } | null {
  const text = (id ?? "").trim().toLowerCase().replace(/\[[^\]]*\]$/, "").replace(/-v\d+(?::\d+)?$/, "");
  const body = /(?:^|[./])claude-([a-z0-9-]+)$/.exec(text)?.[1];
  if (!body) return null;
  const match = /^([a-z]+)((?:-\d{1,2})+)(-\d{8})?$/.exec(body) ?? null;
  const older = match ? null : /^((?:\d{1,2}-)+)([a-z]+)(-\d{8})?$/.exec(body);
  const family = match?.[1] ?? older?.[2];
  const numbers = (match?.[2] ?? older?.[1])?.split("-").filter(Boolean).map(Number);
  return family && numbers?.length ? { family, version: numbers, dated: Boolean(match?.[3] ?? older?.[3]) } : null;
}

/** "Opus 5.6" for an exact Claude id, null for anything else. */
export function claudeModelName(id: string | null | undefined): string | null {
  const parsed = parseClaudeModelId(id);
  return parsed ? `${parsed.family.charAt(0).toUpperCase()}${parsed.family.slice(1)} ${parsed.version.join(".")}` : null;
}

/** Do two exact ids name one model? A release date or a context mark does not make another version. */
export function sameClaudeVersion(left: string | null | undefined, right: string | null | undefined): boolean {
  const a = claudeModelName(left);
  return a !== null && a === claudeModelName(right);
}

/**
 * May `resolvedId` be shown as what `alias` runs? A Claude run can end on another family (the CLI's own fallback model when the
 * asked one is busy), and an exact id can be answered by a newer version (a retired one): neither says what the alias means.
 */
export function cliAliasResolutionFits(kind: string, alias: string, resolvedId: string): boolean {
  if (kind !== "claude-code" || !alias) return true;
  if (parseClaudeModelId(alias)) return false;
  const family = parseClaudeModelId(resolvedId)?.family;
  const aliases = DISCOVERED_CLI_MODELS.get(kind) ?? CLI_MODELS["claude-code"] ?? [];
  return !family || family === alias || !aliases.some((option) => option.id === alias);
}

/** 실행이 알려준 실제 모델을 기록한다. 별칭과 같은 값이면 덧붙일 것이 없다. */
export function setResolvedCliModelAlias(kind: string, alias: string, resolvedId: string): void {
  const key = `${kind}:${alias}`;
  const value = resolvedId.trim();
  if (value && !cliAliasResolutionFits(kind, alias, value)) return;
  if (!value || value === alias) {
    RESOLVED_CLI_ALIASES.delete(key);
    return;
  }
  RESOLVED_CLI_ALIASES.set(key, value);
}

export function resolvedCliModelAlias(kind: string, alias: string): string | null {
  return RESOLVED_CLI_ALIASES.get(`${kind}:${alias}`) ?? null;
}

export function cliModels(kind: string): CliModelOption[] {
  const base = DISCOVERED_CLI_MODELS.get(kind) ??
    (CLI_MODELS as Record<string, CliModelOption[] | undefined>)[kind] ??
    [];
  if (RESOLVED_CLI_ALIASES.size === 0) return base;
  // 관측값이 있는 항목만 새 객체를 만든다 — 없으면 원본을 그대로 돌려준다.
  let annotated = false;
  const next = base.map((option) => {
    const resolved = RESOLVED_CLI_ALIASES.get(`${kind}:${option.id}`);
    if (!resolved) return option;
    annotated = true;
    const version = kind === "claude-code" ? claudeModelName(resolved) : null;
    return { ...option, ...(version ? { label: version } : {}), resolvedId: resolved };
  });
  return annotated ? next : base;
}

/**
 * Exact versions a person may pin, by runtime kind. Main fills it from the CLI's own model list, the versions runs reported and the
 * host-maintained catalog (electron/runtime/claude-models.ts); no version is written in the app.
 */
const CLI_EXACT_VERSIONS = new Map<string, CliModelOption[]>();

export function registerCliExactVersions(kind: string, versions: readonly CliModelOption[]): void {
  CLI_EXACT_VERSIONS.set(kind, versions.map((version) => ({ ...version })));
}

/**
 * What a model picker lists: the aliases (each named by the version it runs now) and, after them, the exact versions. An automatic
 * allocation keeps reading `cliModels` (aliases only), so a longer picker never changes what a planner is offered.
 */
export function cliModelChoices(kind: string): CliModelOption[] {
  const base = cliModels(kind);
  const exact = (CLI_EXACT_VERSIONS.get(kind) ?? []).filter((version) => !base.some((option) => option.id === version.id));
  if (exact.length === 0) return base;
  return [
    ...base.map((option) => (option.resolvedId && !option.tag ? { ...option, tag: "newest" as const } : option)),
    ...exact.map((option) => ({ ...option, tag: "pinned" as const })),
  ];
}
