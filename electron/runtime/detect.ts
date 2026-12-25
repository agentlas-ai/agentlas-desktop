import { managedOneConfigured, managedOneAuthentication } from "../managed-one/auth";
// CLI 자동 감지 통합 + 활성 백엔드 선택 상태 관리.
// PRD 3.1 FRE 6단계 — 사용자가 입력 안 해도 한 번 클릭으로 연결되도록.
import { probeClaudeCode, probeClaudeEfforts, probeClaudeModels } from "./claude-code";
import { claudeEffortsByModel, claudeExactVersions, claudeListedAliases, invalidateClaudeModelList, type ClaudeModelListing } from "./claude-models";
import { byokModelEfforts, effortRows, readGrokModelEfforts, readGrokModelNames } from "./model-efforts";
import { canonicalRuntimeBackend } from "../../shared/runtime-backends";
import { runtimeMatchesSelection as exactRuntimeMatchesSelection } from "../../shared/runtime-selection";
import { ollamaModelListIncludes, ollamaModelNamesEqual } from "../../shared/runtime-connect";
import { BYOK_BACKENDS_ALL } from "../../shared/models";
import { byokDiscoveryIdentity, fetchByokModelDiscovery } from "./providers";
import { allocationAdvertisement } from "./model-advertisement";
import { clearCodexBinCache, probeCodex } from "./codex";
import { readCodexModelDiscovery } from "./codex-models";
import { discoverySignInRequired, summarizeDiscovery, unsupportedDiscovery, type DiscoveryOutcome } from "../../shared/model-discovery";
import { POOL_AUTOPICK_ROLES, RUNTIME_ROLES, type RuntimeRole } from "../../shared/runtime-roles";
import { modelDiscoveryStoreStamp, recordResolvedAlias, reportDiscoveryLoudly, storedResolvedAliases } from "./model-discovery-store";
import { cliConfiguredClaudeEffort, cliConfiguredCodexEffort, cliConfiguredDefaultModel } from "./cli-default-model";
import { getModelCatalog, probeCatalogKey, registerProbeModels } from "./model-catalog";
import { resolveForBackend } from "../../shared/model-catalog";
import { LOCAL_RUNTIME_UNKNOWN_WINDOW } from "./session-generation";
import { ACP_AGENTS, forgetSignedOutAcpModelProbes, probeAcpModelsCached } from "./acp";
import { listAcpKindSpecs, resolveAcpCommand } from "./acp-agents";
import { realGrokHome, withForeignCliContext } from "./foreign-cli-context";
import { invalidateAntigravityModelDiscovery, probeAntigravity } from "./antigravity";
import { probeKimi } from "./kimi";
import { invalidateGrokModelDiscovery, probeGrok } from "./grok";
import { probeCursor } from "./cursor";
import { probeOllama } from "./ollama";
import { probeLMStudio } from "./lmstudio";
import { probeMLX } from "./mlx";
import { probeLocalServer } from "./local-probe-late";
import { emitDesktopStoreChange } from "../store/change-bus";
import { observeManagedLocalRuntime, probeManagedLocalRuntime } from "../local-model-hub/runtime-adapter";
import { hasApiKey } from "../secrets/vault";
import { isRuntimeCredentialUnavailable, probeRuntimeCredentialAccess } from "./credential-access";
import {
  AGENTLAS_SERVING_DEFAULT_MODEL,
  AGENTLAS_SERVING_MODELS,
  agentlasServingContextWindow,
} from "../../shared/agentlas-serving";
import { getDb } from "../store/db";
import {
  listResolvedModelRoles,
  markModelRolesOrigin,
  pickModelRoleFromPool,
  setModelRole,
  type ModelRolePoolPick,
  type ModelRolesOrigin,
} from "../store/model-roles";
import { peekProviderQuotaExhausted } from "../usage";
import type {
  RuntimeBackend,
  RuntimeKind,
  RuntimeSelection,
  RuntimeStatus,
} from "../../shared/types";
import {
  cliModelChoices,
  cliModels,
  registerCliExactVersions,
  registerListedCliModels,
  setResolvedCliModelAlias,
  resolvedCliModelAlias,
} from "../../shared/models";
import { recallRuntimeSelection, rememberRuntimeSelection } from "./selection-memory";
import { clearCliVersionProbeCache } from "./exec";
import { writeRuntimeSelectionMirror } from "./selection-mirror";
import { emitRuntimeSignal } from "./runtime-signals";

type ActiveRuntimeRow = {
  kind: RuntimeKind;
  backend: RuntimeBackend | null;
  source: string | null;
  acp_agent_id: string | null;
  runtime_label: string | null;
  model: string | null;
  long_context: number;
};

let detectCache: { at: number; providerIdentity: string; list: RuntimeStatus[] } | null = null;
let detectInFlight: Promise<RuntimeStatus[]> | null = null;
let observationCache: { at: number; generation: number; providerIdentity: string; list: RuntimeStatus[] } | null = null;
let observationFlight: { generation: number; providerIdentity: string; promise: Promise<RuntimeStatus[]> } | null = null;
let detectGeneration = 0;
let detectInFlightGeneration = -1;
let detectInFlightProviderIdentity: string | null = null;

function runtimeDetectCacheMs(): number {
  return Number(process.env.AGENTLAS_RUNTIME_DETECT_CACHE_MS ?? 10_000);
}

/** One probe is never allowed to hold every runtime's detection (Promise.all below, and every run waits for it). */
const KIMI_PROBE_BUDGET_MS = 15_000;
/** The first detection waits this long for Claude's own model list; a slower answer is on the next one (the list is kept). */
const CLAUDE_LIST_BUDGET_MS = 6_000;
function boundedProbe<T>(probe: Promise<T | null>, budgetMs: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    probe,
    new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), budgetMs); timer.unref?.(); }),
  ]).finally(() => { if (timer) clearTimeout(timer); });
}

function runtimeProbeDisabled(kind: RuntimeKind): boolean {
  const disabled = (process.env.AGENTLAS_DISABLED_RUNTIME_KINDS ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  return disabled.includes(kind);
}

function cloneRuntimeStatuses(list: RuntimeStatus[]): RuntimeStatus[] {
  return list.map((runtime) => ({
    ...runtime,
    localObservation: runtime.localObservation ? { ...runtime.localObservation } : undefined,
    credentialAccess: runtime.credentialAccess ? { ...runtime.credentialAccess } : undefined,
    availableModels: runtime.availableModels ? [...runtime.availableModels] : runtime.availableModels,
    allocationModels: runtime.allocationModels ? [...runtime.allocationModels] : runtime.allocationModels,
    allocationModelProfiles: runtime.allocationModelProfiles
      ? Object.fromEntries(Object.entries(runtime.allocationModelProfiles).map(([modelId, profile]) => [
        modelId,
        {
          ...profile,
          capabilities: profile.capabilities ? [...profile.capabilities] : profile.capabilities,
          efforts: profile.efforts ? [...profile.efforts] : profile.efforts,
        },
      ]))
      : runtime.allocationModelProfiles,
    activeRoles: runtime.activeRoles ? [...runtime.activeRoles] : runtime.activeRoles,
    roleSelections: runtime.roleSelections
      ? Object.fromEntries(
          Object.entries(runtime.roleSelections).map(([role, selection]) => [
            role,
            selection ? { ...selection } : selection,
          ]),
        )
      : runtime.roleSelections,
    efforts: runtime.efforts ? runtime.efforts.map((effort) => ({ ...effort })) : runtime.efforts,
  }));
}

/**
 * Local OpenAI-compatible runners expose model IDs but no trustworthy model
 * capability metadata or reasoning-effort control. Advertise only facts the
 * host itself enforces so the parent LLM can author an exactly executable
 * allocation instead of being rejected after planning.
 *
 * Tools are such a fact: Ollama, LM Studio and MLX all run Main's own tool loop (local-tool-loop.ts: tool admission,
 * approval, dispatch, effect ledger), so the lane takes tool work (A4 gap 10). A model that cannot emit tool calls is a
 * typed refusal of that run (workforce_broker_tool_protocol_unsupported for a team grant), never a silent tool-less pass.
 */
export function conservativeLocalRuntimeAllocation(models: string[], ollamaSelectedModel?: string | null, withoutTools: readonly string[] = []): Pick<
  RuntimeStatus,
  "allocationModels" | "allocationModelProfiles" | "effort" | "efforts"
> {
  const discoveredModels = [...new Set(models)];
  const aliasMatches = ollamaSelectedModel && !discoveredModels.includes(ollamaSelectedModel)
    ? discoveredModels.filter((modelId) => ollamaModelNamesEqual(modelId, ollamaSelectedModel)) : [];
  const allocationModels = aliasMatches.length === 1
    ? [...discoveredModels, ollamaSelectedModel!] : discoveredModels;
  return {
    allocationModels,
    allocationModelProfiles: Object.fromEntries(allocationModels.map((modelId) => [
      modelId,
      {
        costTier: "balanced" as const,
        contextWindow: LOCAL_RUNTIME_UNKNOWN_WINDOW,
        capabilities: [],
        supportsTools: !withoutTools.some((name) => name === modelId || ollamaModelNamesEqual(name, modelId)),
        supportsMultimodal: false,
        efforts: ["none"],
      },
    ])),
    effort: "none",
    efforts: [{ id: "none", label: "None" }],
  };
}

/** A local server answered after the list was made without it: the next read has it, and open screens read again. */
function localServerAnsweredLate(): void {
  clearDetectCache();
  emitDesktopStoreChange({ entity: "runtime" });
}

/** 감지 캐시 무효화 — 활성 런타임 변경·CLI 재로그인 직후 등 "연결" 칩이 낡으면 안 되는 시점에 호출. */
export function clearDetectCache(): void {
  detectCache = null;
  observationCache = null;
  detectGeneration += 1;
  // A successful CLI replacement invalidates both the assembled runtime list
  // and the lower-level `--version` probe. Keeping the latter would let a
  // fresh resident process run the new binary while runtime.detect() still
  // reports the previous generation until its probe TTL expires.
  clearCliVersionProbeCache();
  invalidateAntigravityModelDiscovery();
  invalidateGrokModelDiscovery();
  invalidateClaudeModelList();
  // A sign-in (Connect) is one of the reasons this runs: a cached "not signed in" ACP listing must not outlive it.
  forgetSignedOutAcpModelProbes();
  // `codex.ts` keeps the executable path separately for invocation; clearing
  // only the dashboard snapshot would pin a moved binary until app restart.
  clearCodexBinCache();
}

/**
 * BYOK 백엔드의 활성 모델. Picker는 provider /models의 라이브 ID를 저장할 수 있으므로
 * 정적 카탈로그 포함 여부로 복원을 거부하면 안 된다. 현재 백엔드에 저장된 비어 있지 않은
 * ID는 그대로 복원하고, 사용자가 아직 고른 적이 없을 때만 기본값을 쓴다.
 */
function byokModelOf(backend: RuntimeBackend, active: ActiveRuntimeRow | null): string | undefined {
  if (active?.kind === "byok" && active.backend === backend && active.model) {
    return active.model;
  }
  return recallRuntimeSelection("byok", backend)?.model ?? undefined;
}

/** BYOK 1M 토글 상태 — 활성 백엔드일 때만 저장값 반영, 그 외엔 off. */
function byokLongOf(backend: RuntimeBackend, active: ActiveRuntimeRow | null): boolean {
  if (active?.kind === "byok" && active.backend === backend) return !!active.long_context;
  return recallRuntimeSelection("byok", backend)?.longContext ?? false;
}

/** Preserve an explicit model across catalog updates; availability is a separate gate. */
function cliModelOf(
  kind: RuntimeKind,
  active: ActiveRuntimeRow | null,
  _availableModels = cliModels(kind).map((model) => model.id),
  backend?: RuntimeBackend,
): string | undefined {
  const candidate =
    active?.kind === kind && (!backend || canonicalRuntimeBackend(active.kind, active.backend) === backend)
      ? active.model
      : recallRuntimeSelection(kind, backend)?.model;
  return candidate || undefined;
}

// 작업량(effort) 영속 — active_runtime 컬럼 추가(마이그레이션) 대신 meta(key/value) 테이블 사용.
// 동시 편집 중인 스키마와 충돌하지 않게 무-마이그레이션으로 처리.
function getStoredEffort(): string | null {
  try {
    const row = getDb()
      .prepare("SELECT value FROM meta WHERE key = 'claude_effort'")
      .get() as { value: string } | undefined;
    return row?.value ?? null;
  } catch {
    return null;
  }
}
function setStoredEffort(effort: string | null | undefined): void {
  try {
    const db = getDb();
    if (effort && effort.trim()) {
      db.prepare("INSERT OR REPLACE INTO meta(key, value) VALUES ('claude_effort', ?)").run(
        effort.trim(),
      );
    } else {
      db.prepare("DELETE FROM meta WHERE key = 'claude_effort'").run();
    }
  } catch {
    // meta 테이블이 아직 없으면(구버전 DB) 무시 — 작업량 미설정으로 동작.
  }
}

function isActiveRuntime(status: RuntimeStatus, active: ActiveRuntimeRow | null): boolean {
  if (!active) return false;
  if (status.kind === "acp" || active.kind === "acp") {
    return status.kind === "acp"
      && active.kind === "acp"
      && Boolean(active.acp_agent_id)
      && status.acpAgentId === active.acp_agent_id;
  }
  // migration-only Ollama와 managed/local servers are single-runtime identities;
  // the selected model is projected separately on status.model.
  if (status.kind === "ollama" || status.kind === "lmstudio" || status.kind === "mlx" || status.kind === "agentlas-local") {
    return active.kind === status.kind;
  }
  if (active.source) {
    return (
      status.kind === active.kind &&
      status.backend === active.backend &&
      status.source === active.source
    );
  }
  if (active.backend) {
    return status.kind === active.kind && status.backend === active.backend;
  }
  return status.kind === active.kind;
}

function runtimeMatchesSelection(
  status: RuntimeStatus,
  selection: RuntimeSelection,
): boolean {
  return isActiveRuntime(status, {
    kind: selection.kind,
    backend: selection.backend ?? null,
    source: selection.source ?? null,
    acp_agent_id: selection.acpAgentId ?? null,
    runtime_label: selection.label ?? null,
    model: selection.model ?? null,
    long_context: selection.longContext ? 1 : 0,
  });
}

function saveActiveRuntime(status: RuntimeStatus | RuntimeSelection): void {
  // RuntimeSelection(longContext)과 RuntimeStatus(longContextEnabled) 양쪽에서 1M 토글을 읽는다.
  const longCtx =
    ("longContext" in status ? status.longContext : undefined) ??
    ("longContextEnabled" in status ? status.longContextEnabled : undefined) ??
    false;
  const db = getDb();
  const outgoing = db
    .prepare("SELECT kind, backend, source, acp_agent_id, runtime_label, model, long_context FROM active_runtime WHERE id = 1")
    .get() as ActiveRuntimeRow | undefined;
  db.transaction(() => {
    // Seed an install that predates per-runtime memory before replacing id=1.
    if (outgoing) {
      rememberRuntimeSelection(
        outgoing.kind,
        outgoing.backend,
        outgoing.model,
        !!outgoing.long_context,
        outgoing.acp_agent_id,
      );
    }
    rememberRuntimeSelection(status.kind, status.backend, status.model, longCtx, status.acpAgentId);
    db.prepare(
      "INSERT OR REPLACE INTO active_runtime(id, kind, backend, source, acp_agent_id, runtime_label, model, long_context) VALUES (1, ?, ?, ?, ?, ?, ?, ?)",
    ).run(
      status.kind,
      status.backend ?? null,
      status.source ?? null,
      status.acpAgentId ?? null,
      status.label ?? null,
      status.model ?? null,
      longCtx ? 1 : 0,
    );
  })();
  writeRuntimeSelectionMirror(status);
}

/**
 * 모든 런타임을 병렬로 감지. 메인 프로세스에서만 호출.
 * - 로컬 CLI 3종 + BYOK API 키 3종 = 최대 6개 후보 반환
 */
/*
 * 별칭 해석은 실행이 남긴 사실이라 앱을 껐다 켜면 메모리에서 사라진다. 감지 때 한 번
 * 되살려 두면, 아직 한 번도 안 돌린 상태에서도 화면이 마지막으로 확인된 실제 모델을
 * 보여 준다. 벤더가 세대를 올리면 다음 실행이 알아서 덮는다.
 */
/*
 * Read again whenever the file changed: Main and the daemon each run turns and each keep their own copy, so a version the
 * daemon's run reported used to reach Main's screens only after an app restart.
 */
let resolvedAliasesStamp: string | null = null;
function hydrateResolvedAliases(): void {
  const stamp = modelDiscoveryStoreStamp();
  if (resolvedAliasesStamp === stamp) return;
  resolvedAliasesStamp = stamp;
  try {
    for (const item of storedResolvedAliases()) {
      setResolvedCliModelAlias(item.runtime, item.alias, item.model);
    }
  } catch {
    // 저장본이 없거나 깨졌으면 별칭만 보인다 — 감지를 막을 이유는 아니다.
  }
}

/** A kept answer is news once: read again on every detection, it would put back a version a later run has already replaced. */
let adoptedClaudeListing: ClaudeModelListing | null = null;

/**
 * What the installed Claude Code says about its models becomes the app's list: the aliases with the version each runs now (kept in
 * the same store a run's report goes to, so the newest fact wins whichever way it came), the exact versions, and their levels.
 */
function adoptClaudeModelList(listing: ClaudeModelListing | null, cliLevels: readonly string[]): Record<string, string[]> {
  const models = listing?.models ?? [];
  // A stale list answers for names and levels, but its versions are not news: only a fresh one may replace what a run reported.
  if (models.length > 0) registerListedCliModels("claude-code", claudeListedAliases(models));
  if (listing?.outcome.status === "ok" && listing !== adoptedClaudeListing) {
    adoptedClaudeListing = listing;
    for (const model of models) {
      const alias = model.value === "default" ? "" : model.value;
      if (!model.resolvedModel) continue;
      setResolvedCliModelAlias("claude-code", alias, model.resolvedModel);
      recordResolvedAlias("claude-code", alias, model.resolvedModel);
    }
  }
  const aliases = cliModels("claude-code");
  const catalog = getModelCatalog();
  const versions = claudeExactVersions({ aliases, models,
    known: aliases.flatMap((alias) => (alias.resolvedId ? [alias.resolvedId] : [])),
    catalog: catalog.byProvider.get("anthropic")?.values() ?? [] });
  registerCliExactVersions("claude-code", versions);
  return claudeEffortsByModel({ models, versions, cliLevels, catalogRow: (id) => resolveForBackend(catalog, "anthropic", id) });
}

function managedServingRuntimes(): RuntimeStatus[] {
  if (!managedOneAuthentication()) return [];
  return [{ kind:"agentlas", backend:"agentlas", source:"agentlas:serving", version:null, active:true, label:"Agentlas", model:AGENTLAS_SERVING_DEFAULT_MODEL, availableModels:AGENTLAS_SERVING_MODELS.map(model=>model.id) }];
}

/** Stop only this caller's wait: a shared probe still owns its cache and cleanup. */
async function waitForRuntimeDetection<T>(start: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) throw signal.reason ?? new Error("invocation_cancelled");
  if (!signal) return start();
  let onAbort: (() => void) | undefined;
  const cancelled = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(signal.reason ?? new Error("invocation_cancelled"));
    signal.addEventListener("abort", onAbort, { once: true });
    if (signal.aborted) onAbort();
  });
  try {
    return await Promise.race([
      Promise.resolve().then(() => {
        if (signal.aborted) throw signal.reason ?? new Error("invocation_cancelled");
        return start();
      }),
      cancelled,
    ]);
  } finally {
    if (onAbort) signal.removeEventListener("abort", onAbort);
  }
}

/** Runtimes the last completed detection found usable (not waiting for a sign-in); null before the first detection of this process. */
let lastUsableRuntimes: Set<string> | null = null;
/**
 * A runtime that was not usable and is now (a CLI installed, a local engine started, a sign-in that detection now sees) is a fact a
 * stopped request waits for (runtime/runtime-signals.ts). Only a change signals: a routine detection that finds the same set does not,
 * and the first detection of a process has nothing to compare with.
 */
function signalNewlyUsableRuntimes(list: readonly RuntimeStatus[]): void {
  const usable = new Set<string>();
  for (const runtime of list) {
    if (runtime.signInRequired) continue;
    usable.add(JSON.stringify([runtime.kind, runtime.backend, runtime.source, runtime.model ?? null]));
  }
  const previous = lastUsableRuntimes;
  lastUsableRuntimes = usable;
  if (!previous) return;
  for (const key of usable) if (!previous.has(key)) { emitRuntimeSignal("detected", String((JSON.parse(key) as unknown[])[0])); return; }
}

export function detectRuntimes(force = false, signal?: AbortSignal): Promise<RuntimeStatus[]> {
  return waitForRuntimeDetection(() => detectRuntimesCore(force, signal), signal);
}

async function detectRuntimesCore(force = false, signal?: AbortSignal): Promise<RuntimeStatus[]> {
  if (managedOneConfigured()) return managedServingRuntimes();
  if (process.env.AGENTLAS_DISABLE_RUNTIME_PROBES === "1") return [];
  hydrateResolvedAliases();
  if (force) {
    // A normal Dashboard/Sidebar probe may already be running. Reusing it would
    // make the explicit "Run checks" action stale even after cache invalidation.
    // Let that generation settle, then clear both layers again and start (or
    // join) the first post-request generation.
    const previousGeneration = detectGeneration;
    const previousFlight = detectInFlight;
    if (previousFlight) await waitForRuntimeDetection(() => previousFlight.catch(() => []), signal);
    // A stopped waiter must not invalidate the cache or start a replacement after the shared flight settles.
    if (signal?.aborted) throw signal.reason ?? new Error("invocation_cancelled");
    // Another overlapping forced request or a store change may already have
    // invalidated this generation while we waited. Its next probe started
    // after our request too, so join that generation instead of cancelling
    // its cache and launching a duplicate probe.
    if (detectGeneration === previousGeneration) {
      clearDetectCache();
      clearCliVersionProbeCache();
    }
  }
  const now = Date.now();
  const providerIdentity = byokDiscoveryIdentity();
  if (detectCache && detectCache.providerIdentity === providerIdentity && now - detectCache.at < runtimeDetectCacheMs()) {
    return cloneRuntimeStatuses(detectCache.list);
  }
  if (detectInFlight && detectInFlightGeneration === detectGeneration && detectInFlightProviderIdentity === providerIdentity) {
    return cloneRuntimeStatuses(await detectInFlight);
  }

  const requestGeneration = detectGeneration;
  /*
   * 모델 미지정("엔진 설정 사용") 실행에서 실제로 쓰인 모델을 각 런타임에 실어 보낸다.
   * 레지스트리는 main 에만 있고 그 행은 렌더러가 만들기 때문에, 여기서 붙이지 않으면
   * 기본값으로 쓰는 사람은 실제 모델을 영영 못 본다(QA 실측 2026-09-08).
   * ★장식은 비행(flight) 안에서 한다 — 예전엔 처음 부른 쪽만 장식하고, 진행 중 비행에
   *   합류한 동시 호출자는 cliDefaultModel·observedDefaultModel 이 빠진 목록을 받았다
   *   (Alive 격리 실측 2026-09-24: 두 생명체가 동시에 감지 → 기본 모델 "opus"가 번갈아 사라짐).
   */
  const flight = detectRuntimesUncached().then((raw) => markSignedOutRuntimes(raw).map((runtime) => {
    const observed = resolvedCliModelAlias(runtime.kind, "");
    const configured = cliConfiguredDefaultModel(runtime.kind);
    return {
      ...runtime,
      ...(observed ? { observedDefaultModel: observed } : {}),
      ...(configured ? { cliDefaultModel: configured } : {}),
    };
  }));
  detectInFlight = flight;
  detectInFlightGeneration = requestGeneration;
  detectInFlightProviderIdentity = providerIdentity;
  try {
    const list = await flight;
    // A runtime update/store change may have invalidated this probe while it
    // was running. Let its caller finish, but never make that old generation
    // the source for a later dashboard read.
    if (requestGeneration === detectGeneration) {
      detectCache = { at: Date.now(), providerIdentity, list: cloneRuntimeStatuses(list) };
      signalNewlyUsableRuntimes(list);
    }
    return cloneRuntimeStatuses(list);
  } finally {
    if (detectInFlight === flight) {
      detectInFlight = null;
      detectInFlightGeneration = -1;
      detectInFlightProviderIdentity = null;
    }
  }
}

/** UI inventory has its own flight; it never joins local execution admission. */
export async function observeRuntimes(force = false): Promise<RuntimeStatus[]> {
  if (managedOneConfigured()) return managedServingRuntimes();
  if (process.env.AGENTLAS_DISABLE_RUNTIME_PROBES === "1") return [];
  hydrateResolvedAliases();
  if (force) clearDetectCache();
  const generation = detectGeneration;
  let raw: RuntimeStatus[];
  const providerIdentity = byokDiscoveryIdentity();
  if (observationCache?.generation === generation && observationCache.providerIdentity === providerIdentity && Date.now() - observationCache.at < runtimeDetectCacheMs()) {
    raw = cloneRuntimeStatuses(observationCache.list);
  } else {
    if (observationFlight?.generation !== generation || observationFlight.providerIdentity !== providerIdentity) {
      observationFlight = { generation, providerIdentity, promise: detectRuntimesUncached(true) };
    }
    const flight = observationFlight;
    try {
      raw = await flight.promise;
      if (generation === detectGeneration) observationCache = { at: Date.now(), generation, providerIdentity, list: cloneRuntimeStatuses(raw) };
    } finally {
      if (observationFlight === flight) observationFlight = null;
    }
  }
  if (generation !== detectGeneration) return observeRuntimes();
  // Local state is never stored in the display cache: a real snapshot's new
  // epoch/pending state is visible on the very next read, without invalidation.
  const local = runtimeProbeDisabled("agentlas-local") ? null : await observeManagedLocalRuntime();
  if (generation !== detectGeneration) return observeRuntimes();
  const list = cloneRuntimeStatuses(raw);
  if (local) list.push(local);
  const roles = listResolvedModelRoles();
  for (const runtime of list) {
    if (runtime.localObservation?.state === "pending") {
      const selection = roles.orchestrator?.selection.kind === "agentlas-local"
        ? roles.orchestrator.selection
        : RUNTIME_ROLES.map(role => roles[role]?.selection).find(selection => selection?.kind === "agentlas-local");
      // A pending row reflects one exact saved identity, never a source wildcard
      // that could make a different installed model pin appear selected.
      if (selection?.backend) runtime.backend = selection.backend;
      if (selection?.model) runtime.model = selection.model;
      if (selection?.source) runtime.source = selection.source;
    }
    runtime.activeRoles = RUNTIME_ROLES.filter(role => {
      const selection = roles[role]?.selection;
      return selection ? exactRuntimeMatchesSelection(runtime, selection) : false;
    });
    runtime.roleSelections = Object.fromEntries(runtime.activeRoles.map(role => [role, { ...roles[role]!.selection }]));
    runtime.active = runtime.activeRoles.includes("orchestrator");
  }
  return cloneRuntimeStatuses(markSignedOutRuntimes(list).map(runtime => {
    const observed = resolvedCliModelAlias(runtime.kind, "");
    const configured = cliConfiguredDefaultModel(runtime.kind);
    return { ...runtime,
      ...(observed ? { observedDefaultModel: observed } : {}),
      ...(configured ? { cliDefaultModel: configured } : {}),
    };
  }));
}

/**
 * Agentlas 서빙을 지금 쓸 수 있는가 = 로그인되어 있는가.
 *
 * 세션 확인은 동기 함수 하나지만, auth 모듈은 창·메뉴까지 끌어오므로 여기서 지연 로드한다.
 * 그리고 이 판정이 실패해도 감지 전체를 죽이지 않는다 — 한 줄의 실패가 다른 런타임을
 * 가리는 일은 이 파일의 원칙에 어긋난다.
 */
/**
 * 실행이 실제로 낸 인증 실패를 목록에 실어 준다.
 *
 * 감지는 "CLI 가 있는가"만 답할 수 있다. "로그인돼 있는가"는 실행해 봐야 아는 것이고, 우리는
 * 이미 그 답을 갖고 있다 — 인증 실패는 표식으로 기록해 두었고 성공 한 번으로만 지워진다.
 * 그 사실을 여기서 합치지 않으면 화면은 계속 "연결됨"이라고 쓴다.
 */
function markSignedOutRuntimes(list: RuntimeStatus[]): RuntimeStatus[] {
  return list.map((runtime) => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { runtimeSignedOut } = require("./runtime-cooldown") as {
        runtimeSignedOut: (r: RuntimeStatus) => { since: number; message: string } | null;
      };
      const out = runtimeSignedOut(runtime);
      return out
        ? { ...runtime, signInRequired: { since: new Date(out.since).toISOString(), message: out.message } }
        : runtime;
    } catch {
      // 이 표시가 실패해도 감지 전체를 죽이지 않는다.
      return runtime;
    }
  });
}

function hasAgentlasServingAccess(): boolean {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const auth = require("../auth") as { getSessionCookieHeader?: () => string | null };
    return Boolean(auth.getSessionCookieHeader?.() || require("../managed-one/auth").managedOneAuthentication());
  } catch {
    return false;
  }
}

/**
 * Both listings failed: which failure the runtime row carries. The CLI's own failure used to win always, so ACP's typed
 * "not signed in" (acp:auth-required) was dropped and a signed-out grok showed as a generic listing error
 * (yield-regression:3-lines-0-models at [error], Windows retest 2026-10-24). A typed sign-in state now wins over an
 * untyped failure; the CLI's last-good models (stale) stay on the row so the picker is not emptied.
 */
export function preferTypedSignIn(current: DiscoveryOutcome | undefined, viaAcp: DiscoveryOutcome): DiscoveryOutcome {
  if (!current) return viaAcp;
  if (!discoverySignInRequired(viaAcp.reason) || discoverySignInRequired(current.reason)) return current;
  return current.stale
    ? { ...viaAcp, models: [...current.models], stale: true, ...(current.previousCount !== undefined ? { previousCount: current.previousCount } : {}), ...(current.at ? { at: current.at } : {}) }
    : viaAcp;
}

async function detectRuntimesUncached(observationOnly = false): Promise<RuntimeStatus[]> {
  const db = getDb();
  const activeRow = db
    .prepare("SELECT kind, backend, source, acp_agent_id, runtime_label, model, long_context FROM active_runtime WHERE id = 1")
    .get() as ActiveRuntimeRow | undefined;
  const active = activeRow ?? null;
  if (active && !observationOnly) {
    writeRuntimeSelectionMirror({
      kind: active.kind,
      ...(active.backend ? { backend: active.backend } : {}),
      ...(active.source ? { source: active.source } : {}),
      ...(active.acp_agent_id ? { acpAgentId: active.acp_agent_id } : {}),
      ...(active.runtime_label ? { label: active.runtime_label } : {}),
      ...(active.model ? { model: active.model } : {}),
      longContext: Boolean(active.long_context),
      role: "orchestrator",
    });
  }

  const claudeCodeDisabled = runtimeProbeDisabled("claude-code");
  const codexDisabled = runtimeProbeDisabled("codex");
  const antigravityDisabled = runtimeProbeDisabled("antigravity");
  const kimiDisabled = runtimeProbeDisabled("kimi");
  const grokDisabled = runtimeProbeDisabled("grok");
  const cursorDisabled = runtimeProbeDisabled("cursor");
  const ollamaDisabled = runtimeProbeDisabled("ollama");
  const lmstudioDisabled = runtimeProbeDisabled("lmstudio");
  const mlxDisabled = runtimeProbeDisabled("mlx");
  const agentlasLocalDisabled = runtimeProbeDisabled("agentlas-local");

  const [
    cc,
    cx,
    codexModelDiscovery,
    agy,
    kimiCli,
    gr,
    cursor,
    ollama,
    lmstudio,
    mlx,
    managedLocal,
    claudeEfforts,
    claudeListing,
    apiKeyAccess,
  ] = await Promise.all([
    claudeCodeDisabled ? Promise.resolve(null) : probeClaudeCode(),
    codexDisabled ? Promise.resolve(null) : probeCodex(),
    codexDisabled
      ? Promise.resolve({ inventory: [], discovery: unsupportedDiscovery("runtime-disabled") })
      : readCodexModelDiscovery(),
    antigravityDisabled ? Promise.resolve(null) : probeAntigravity(),
    kimiDisabled ? Promise.resolve(null) : boundedProbe(probeKimi({ observationOnly, onSettled: clearDetectCache }), KIMI_PROBE_BUDGET_MS),
    grokDisabled ? Promise.resolve(null) : probeGrok(),
    cursorDisabled ? Promise.resolve(null) : probeCursor(),
    ollamaDisabled ? Promise.resolve(null) : probeLocalServer("ollama", probeOllama, localServerAnsweredLate),
    lmstudioDisabled ? Promise.resolve(null) : probeLocalServer("lmstudio", probeLMStudio, localServerAnsweredLate),
    mlxDisabled ? Promise.resolve(null) : probeLocalServer("mlx", probeMLX, localServerAnsweredLate),
    agentlasLocalDisabled || observationOnly ? Promise.resolve(null) : probeManagedLocalRuntime(),
    claudeCodeDisabled ? Promise.resolve([]) : probeClaudeEfforts(),
    claudeCodeDisabled ? Promise.resolve(null) : boundedProbe(probeClaudeModels().catch(() => null), CLAUDE_LIST_BUDGET_MS),
    Promise.all(BYOK_BACKENDS_ALL.map((backend) => probeRuntimeCredentialAccess(() => hasApiKey(backend)))),
  ]);

  const list: RuntimeStatus[] = [];
  const codexModelInventory = codexModelDiscovery.inventory;
  const codexDiscoveredModels = codexModelInventory.map((model) => model.id);
  // Discovery outcomes are reported once per change (loud, not spammy) and the
  // ok/stale rows feed the model catalog's probe layer (tier ③).
  const discoveryOf = (kind: string, outcome: DiscoveryOutcome): NonNullable<RuntimeStatus["modelDiscovery"]> => {
    reportDiscoveryLoudly(kind, outcome);
    if (outcome.models.length > 0) registerProbeModels(kind, outcome.models, undefined, outcome.names);
    return summarizeDiscovery(outcome);
  };
  // Kimi has no `models` command; when it speaks ACP, session/new is the list.
  // Cursor/Grok keep their cheap CLI probe and fall back to ACP when it fails.
  const acpDiscovery = async (kind: "cursor" | "grok" | "kimi", command: string, current?: DiscoveryOutcome): Promise<DiscoveryOutcome & { efforts?: string[] }> => {
    if (current && current.status === "ok") return current;
    // The probe opens a real ACP session (session/new). It runs in the product's CLI home like every product run, so the
    // empty probe session never lands in the person's own folder (2026-10-17: the owner's ~/.copilot held 23 of them).
    const viaAcp = await probeAcpModelsCached(ACP_AGENTS[kind], { command, env: withForeignCliContext(kind, process.env, undefined) });
    if (viaAcp.status === "ok") return viaAcp;
    return preferTypedSignIn(current, viaAcp);
  };
  const codexHostCatalog = new Map(cliModels("codex").map((model) => [model.id, model]));
  const codexModelProfiles: NonNullable<RuntimeStatus["allocationModelProfiles"]> =
    Object.fromEntries(codexModelInventory.map((model) => [
      model.id,
      {
        ...(codexHostCatalog.get(model.id)?.workforceTier
          ? { costTier: codexHostCatalog.get(model.id)!.workforceTier }
          : {}),
        ...(model.contextWindow !== null ? { contextWindow: model.contextWindow } : {}),
        capabilities: [...model.capabilities],
        ...(model.supportsTools !== null ? { supportsTools: model.supportsTools } : {}),
        ...(model.supportsMultimodal !== null
          ? { supportsMultimodal: model.supportsMultimodal }
          : {}),
        ...(model.efforts !== null ? { efforts: [...model.efforts] } : {}),
        ...(model.defaultEffort !== null ? { defaultEffort: model.defaultEffort } : {}),
      },
    ]));

  if (cc) {
    const selectedClaudeModel = cliModelOf("claude-code", active, undefined, "anthropic");
    const claudeModelEfforts = adoptClaudeModelList(claudeListing, claudeEfforts.map((effort) => effort.id));
    const claudeChoices = cliModelChoices("claude-code");
    list.push({
      kind: "claude-code",
      backend: "anthropic",
      source: cc.path,
      version: cc.version,
      active: false,
      // 컨텍스트는 CLI가 자동 관리하지만 모델은 --model로 선택 가능 (opus/sonnet/haiku).
      model: selectedClaudeModel,
      availableModels: claudeChoices.map((m) => m.id),
      modelLabels: Object.fromEntries(claudeChoices.map((m) => [m.id, m.label])),
      modelDiscovery: discoveryOf("claude-code", claudeListing?.outcome ?? unsupportedDiscovery("no-list-concept:cli-aliases")),
      // 디스커버리 개념이 없는 CLI라 카탈로그 별칭이 곧 광고다 — 선택 모델 1개만 광고하면
      // 부모 플래너가 워커 티어를 낮출 수 없다(2026-08-18 실측: economy 배정 0건의 원인).
      ...allocationAdvertisement({
        catalogKind: "claude-code",
        selected: selectedClaudeModel,
        catalogFallback: true,
        // An exact version is the person's own pin: it gets its levels, and an automatic allocation keeps choosing among the aliases.
        pinnable: claudeChoices.map((m) => m.id),
        liveProfiles: Object.fromEntries(Object.entries(claudeModelEfforts).map(([id, efforts]) => [id, { efforts }])),
        profileDefaults: {
          contextWindow: 200_000,
          capabilities: ["tools", "multimodal"],
          supportsTools: true,
          supportsMultimodal: true,
          efforts: claudeEfforts.map((effort) => effort.id),
          // No chip effort → no --effort flag: Claude Code applies its own per-model default (medium on 5.5 models).
          effortDefault: "provider",
        },
      }),
      // 작업량 — 현재 선택값 + 이 CLI가 지원하는 레벨(--help 파싱으로 자동 동기화).
      // A pick stored in the app wins; otherwise the person's own Claude Code setting, never the CLI's lower default.
      effort: getStoredEffort() ?? cliConfiguredClaudeEffort() ?? null,
      efforts: claudeEfforts,
    });
  }
  if (cx) {
    const codexConfiguredEffort = cliConfiguredCodexEffort();
    const codexModels =
      codexDiscoveredModels.length > 0
        ? codexDiscoveredModels
        : cliModels("codex").map((model) => model.id);
    list.push({
      kind: "codex",
      backend: "openai",
      source: cx.path,
      version: cx.version,
      active: false,
      // Codex도 선택 모델을 저장·복원해야 --model이 다음 대화까지 유지된다.
      model: cliModelOf("codex", active, codexModels, "openai"),
      availableModels: codexModels,
      modelDiscovery: discoveryOf("codex", codexModelDiscovery.discovery),
      // The person's own Codex effort (config.toml) is the runtime's default, not the model catalog's lowest-cost level:
      // otherwise a turn with no effort picked ran at "low" where their Codex runs at xhigh (cli-default-model.ts).
      ...(codexConfiguredEffort ? { effort: codexConfiguredEffort } : {}),
      ...allocationAdvertisement({
        catalogKind: "codex",
        live: codexDiscoveredModels,
        selected: cliModelOf("codex", active, codexModels, "openai"),
        catalogFallback: true,
        liveProfiles: codexModelProfiles,
      }),
    });
  }
  if (agy) {
    const antigravityModels = agy.models.length > 0
      ? agy.models
      : cliModels("antigravity").map((model) => model.id);
    list.push({
      kind: "antigravity",
      backend: "google",
      source: agy.path,
      version: agy.version,
      active: false,
      model: cliModelOf("antigravity", active, antigravityModels, "google"),
      availableModels: antigravityModels,
      modelDiscovery: discoveryOf("antigravity", agy.discovery),
      ...allocationAdvertisement({
        catalogKind: "antigravity",
        live: agy.models,
        selected: cliModelOf("antigravity", active, antigravityModels, "google"),
        catalogFallback: true,
      }),
    });
  }
  if (kimiCli) {
    const kimiDiscovery = await acpDiscovery("kimi", kimiCli.path);
    const kimiModels = kimiDiscovery.models;
    const selectedKimi = cliModelOf("kimi", active, kimiModels, "kimi");
    list.push({
      kind: "kimi",
      backend: "kimi",
      source: kimiCli.path,
      version: kimiCli.version,
      active: false,
      ...(selectedKimi ? { model: selectedKimi } : {}),
      ...(kimiModels.length > 0 ? { availableModels: kimiModels } : {}),
      ...allocationAdvertisement({
        catalogKind: "kimi",
        live: kimiModels,
        selected: selectedKimi ?? null,
        catalogFallback: true,
      }),
      ...(kimiDiscovery.efforts?.length ? { efforts: effortRows(kimiDiscovery.efforts) } : {}),
      modelDiscovery: discoveryOf("kimi", kimiDiscovery),
    });
  }
  if (gr) {
    // 모델: `grok models` 라이브 목록 우선(새 모델 자동 반영) → 실패 시 ACP session/new → 정적 카탈로그.
    const grokDiscovery = await acpDiscovery("grok", gr.path, gr.discovery);
    const grokLive = grokDiscovery.models.length > 0 ? grokDiscovery.models : gr.models;
    const grokModels = grokLive.length > 0 ? grokLive : cliModels("grok").map((m) => m.id);
    const storedGrok = cliModelOf("grok", active, grokModels, "custom");
    // Grok's own level is its default: with none picked nothing is sent (effortDefault "provider").
    const grokEfforts = readGrokModelEfforts(realGrokHome(process.env));
    list.push({
      kind: "grok",
      backend: "custom",
      source: gr.path,
      version: gr.version,
      active: false,
      model: storedGrok,
      availableModels: grokModels,
      modelDiscovery: discoveryOf("grok", { ...grokDiscovery, names: { ...grokDiscovery.names, ...readGrokModelNames(realGrokHome(process.env)) } }),
      ...allocationAdvertisement({
        catalogKind: "grok",
        live: grokLive,
        selected: storedGrok,
        catalogFallback: true,
        liveProfiles: Object.fromEntries(Object.entries(grokEfforts).map(([id, efforts]) => [id, { efforts, effortDefault: "provider" as const }])),
      }),
      ...(grokDiscovery.efforts?.length ? { efforts: effortRows(grokDiscovery.efforts) } : {}),
    });
  }
  if (cursor) {
    // Keep Auto available as an explicit option, without replacing the host default.
    // The display catalog does not prove entitlement when discovery is unavailable.
    const rememberedCursor =
      (active?.kind === "cursor" && active.backend === "cursor" ? active.model : undefined) ??
      recallRuntimeSelection("cursor", "cursor")?.model;
    const cursorDiscovery = await acpDiscovery("cursor", cursor.path, cursor.discovery);
    const cursorLive = cursorDiscovery.models.length > 0 ? cursorDiscovery.models : (cursor.models ?? []);
    const cursorModels = [
      "auto",
      ...cursorLive,
      ...(rememberedCursor && rememberedCursor !== "auto" ? [rememberedCursor] : []),
    ].filter((model, index, list) => Boolean(model) && list.indexOf(model) === index);
    list.push({
      kind: "cursor",
      backend: "cursor",
      source: cursor.path,
      version: cursor.version,
      active: false,
      model: cliModelOf("cursor", active, cursorModels, "cursor"),
      availableModels: cursorModels,
      modelDiscovery: discoveryOf("cursor", cursorDiscovery),
      // cursor 카탈로그는 표시 전용이라 실행 자격을 보증하지 못한다 — 폴백 금지 유지.
      ...allocationAdvertisement({
        live: ["auto", ...cursorLive],
        selected: cliModelOf("cursor", active, cursorModels, "cursor"),
        catalogFallback: false,
      }),
      ...(cursorDiscovery.efforts?.length ? { efforts: effortRows(cursorDiscovery.efforts) } : {}),
    });
  }
  if (ollama && ollama.models.length > 0) {
    const remembered = active?.kind === "ollama" ? active.model : recallRuntimeSelection("ollama", "ollama")?.model;
    const preferred = remembered && ollamaModelListIncludes(ollama.models, remembered) ? remembered : ollama.models[0] ?? null;
    list.push({ kind: "ollama", backend: "ollama", source: "ollama", version: ollama.version,
      active: active?.kind === "ollama", model: preferred, availableModels: ollama.models,
      ...conservativeLocalRuntimeAllocation(ollama.models, preferred, ollama.withoutTools) });
  }
  // LM Studio / MLX — OpenAI 호환 로컬 서버. Ollama와 동일한 "단일 런타임 + 동적 모델 목록" 모양.
  if (lmstudio && lmstudio.models.length > 0) {
    const remembered =
      active?.kind === "lmstudio"
        ? active.model
        : recallRuntimeSelection("lmstudio", "lmstudio")?.model;
    const preferred =
      remembered && lmstudio.models.includes(remembered) ? remembered : lmstudio.models[0] ?? null;
    list.push({
      kind: "lmstudio",
      backend: "lmstudio",
      source: "lmstudio",
      version: null,
      active: false,
      model: preferred,
      availableModels: lmstudio.models,
      ...conservativeLocalRuntimeAllocation(lmstudio.models),
    });
  }
  if (mlx && mlx.models.length > 0) {
    const remembered =
      active?.kind === "mlx" ? active.model : recallRuntimeSelection("mlx", "mlx")?.model;
    const preferred =
      remembered && mlx.models.includes(remembered) ? remembered : mlx.models[0] ?? null;
    list.push({
      kind: "mlx",
      backend: "mlx",
      source: "mlx",
      version: null,
      active: false,
      model: preferred,
      availableModels: mlx.models,
      ...conservativeLocalRuntimeAllocation(mlx.models),
    });
  }
  if (managedLocal) list.push(managedLocal);
  // kind "acp" — the open seat (PRD 2026-08-15 B-1): built-in ACP agents without a
  // dedicated kind (OpenCode, Goose, Copilot CLI) plus user profiles in ACP mode.
  // Presence = the command exists; models = ACP session/new (cached 10 min).
  // Detection is best-effort per spec: one broken agent never hides the others.
  // D12 (trial): the seats are probed side by side, each with its own limit (the probe's 20 s), so one slow agent (Copilot with no network: 20 s) no longer holds the others' probes back.
  // The list keeps the order of `listAcpKindSpecs()`; one broken agent is still only its own skip.
  const acpSeats = await Promise.all((runtimeProbeDisabled("acp") ? [] : listAcpKindSpecs()).map(async (spec): Promise<RuntimeStatus | null> => {
    try {
      const found = await resolveAcpCommand(spec);
      if (!found) return null;
      const discovery = await probeAcpModelsCached(spec, { command: found.path, env: withForeignCliContext(spec.id, process.env, undefined) });
      const acpModels = discovery.models;
      const remembered = active?.kind === "acp" && active.acp_agent_id === spec.id
        ? active.model || undefined
        : recallRuntimeSelection("acp", "custom", spec.id)?.model ?? undefined;
      return {
        kind: "acp",
        backend: "custom",
        source: found.path,
        version: found.version ?? "unknown",
        active: false,
        label: spec.label,
        acpAgentId: spec.id,
        ...(remembered ? { model: remembered } : {}),
        ...(acpModels.length > 0
          ? { availableModels: acpModels, allocationModels: acpModels }
          : {}),
        ...(discovery.efforts?.length ? { efforts: effortRows(discovery.efforts) } : {}),
        modelDiscovery: discoveryOf(`acp:${spec.id}`, discovery),
      };
    } catch (err) {
      console.warn(`[detect] acp agent ${spec.id} skipped: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }));
  for (const seat of acpSeats) if (seat) list.push(seat);
  /*
   * Agentlas 서빙 — CLI 도 API 키도 없는 사람의 실행 경로.
   *
   * 다른 런타임은 "이 기계에 실물이 있는가"를 재지만, 이건 잴 실물이 없다. 자격은
   * **로그인**이고, 그것이 이 줄의 프로브다. 로그인하지 않았으면 목록에 넣지 않는다 —
   * 고를 수는 있는데 누르면 실패하는 항목은 고장으로 읽힌다.
   */
  if (hasAgentlasServingAccess()) {
    const servingModels = AGENTLAS_SERVING_MODELS.map((model) => model.id);
    const selectedServingModel = cliModelOf("agentlas", active, servingModels, "agentlas")
      ?? AGENTLAS_SERVING_DEFAULT_MODEL;
    list.push({
      kind: "agentlas",
      backend: "agentlas",
      source: "agentlas:serving",
      version: null,
      active: false,
      label: "Agentlas",
      model: selectedServingModel,
      availableModels: servingModels,
      // 목록은 우리가 정한 세 개가 전부다 — 프로브로 알아낼 것이 없다(정직한 부재가 아니라
      // 원래 목록이 고정이다).
      modelDiscovery: discoveryOf("agentlas", unsupportedDiscovery("no-list-concept:serving-tiers")),
      ...allocationAdvertisement({
        live: servingModels,
        selected: selectedServingModel,
        catalogFallback: false,
      }),
      allocationModelProfiles: Object.fromEntries(AGENTLAS_SERVING_MODELS.map((model) => [
        model.id,
        {
          costTier: model.tier === "hard" ? "frontier" : model.tier === "normal" ? "balanced" : "economy",
          contextWindow: agentlasServingContextWindow(model.id),
          // The serving tool protocol runs Main's tool loop (agentlas-serving.ts runAgentlasServingWithTools).
          supportsTools: true,
          supportsMultimodal: false,
        },
      ])),
    });
  }

  const apiRuntimes = await Promise.all(BYOK_BACKENDS_ALL.map(async (backend, index): Promise<RuntimeStatus | null> => {
    const access = apiKeyAccess[index];
    if (access.status === "missing") return null;
    const selectedModel = byokModelOf(backend, active)?.trim() || undefined;
    const base: RuntimeStatus = {
      kind: "byok", backend, source: `byok:${backend}`, version: null, active: false,
      credentialAccess: { ...access }, model: selectedModel,
      longContextEnabled: byokLongOf(backend, active),
      availableModels: [], allocationModels: [], allocationModelProfiles: {},
    };
    if (access.status !== "available") return base;
    const discovery = await fetchByokModelDiscovery(backend, Date.now());
    const listedIds = [...new Set([...discovery.models.map((model) => model.id), ...(selectedModel ? [selectedModel] : [])])];
    registerProbeModels(probeCatalogKey(base), discovery.models.map((model) => model.id), undefined,
      Object.fromEntries(discovery.models.flatMap((model) => (model.label !== model.id ? [[model.id, model.label]] : []))));
    // Only a model the catalog names levels for gets any; with none picked the API's own default runs (effortDefault "provider").
    const effortProfiles = Object.fromEntries(listedIds.flatMap((id) => {
      const efforts = byokModelEfforts(backend, resolveForBackend(getModelCatalog(), backend, id));
      return efforts ? [[id, { efforts, effortDefault: "provider" as const }]] : [];
    }));
    return {
      ...base,
      availableModels: discovery.models.map(model => model.id),
      modelDiscovery: { status: discovery.status, reason: discovery.reason, stale: discovery.stale,
        count: discovery.models.length, source: "http", at: new Date(discovery.at).toISOString() },
      // OpenAI-compatible /models lists can include embeddings, audio and images.
      // Unknown capability permits only the owner's exact provider-scoped selection.
      ...allocationAdvertisement({ live: discovery.status === "ok" && !discovery.stale ? discovery.chatModels : [],
        selected: selectedModel, catalogFallback: false,
        pinnable: Object.keys(effortProfiles), liveProfiles: effortProfiles,
        // Every BYOK backend runs Main's tool loop (Anthropic tool_use, OpenAI-compatible tool_calls, Gemini function calls).
        profileDefaults: { supportsTools: true } }),
    };
  }));
  for (const runtime of apiRuntimes) if (runtime) list.push(runtime);

  let activeAssigned = false;
  for (const runtime of list) {
    const matchesActive = isActiveRuntime(runtime, active);
    runtime.active = matchesActive && !activeAssigned;
    if (runtime.active) activeAssigned = true;
  }

  // Initialize only a new store. An empty compatibility mirror must not replace
  // an explicitly configured orchestrator pool; role projection below activates it.
  const activeCredentialUnavailable = active?.kind === "byok" && isRuntimeCredentialUnavailable(
    list.find((runtime) => runtime.kind === "byok" && runtime.backend === active.backend),
  );
  const firstAvailable = list.find((runtime) => !isRuntimeCredentialUnavailable(runtime)
    && (runtime.kind !== "byok" || Boolean(runtime.model?.trim())));
  if (!observationOnly && !active && !list.some((runtime) => runtime.active) && !activeCredentialUnavailable && firstAvailable
    && !db.prepare("SELECT 1 FROM model_role_members WHERE role = 'orchestrator' LIMIT 1").get()) {
    firstAvailable.active = true;
    saveActiveRuntime(firstAvailable);
    setModelRole({
      kind: firstAvailable.kind,
      backend: firstAvailable.backend,
      source: firstAvailable.source,
      ...(firstAvailable.acpAgentId ? { acpAgentId: firstAvailable.acpAgentId } : {}),
      ...(firstAvailable.label ? { label: firstAvailable.label } : {}),
      model: firstAvailable.model ?? undefined,
      longContext: firstAvailable.longContextEnabled,
      effort: firstAvailable.effort ?? undefined,
      role: "orchestrator",
    });
  }

  // 역할 풀 해석: 순서(=우선순위)대로 첫 가용 멤버를 고른다.
  //  - runtime-unavailable: 그 kind/backend가 지금 이 컴퓨터에 감지되지 않음
  //  - quota-exceeded: 현재 사용량 한도 소진 + 사용 가능한 제공자 크레딧 없음
  // 전원 스킵이면 1순위를 그대로 쓴다(조용한 하향 대체 금지, 스킵 내역은 유지).
  const gates = rolePoolGates(list);
  const roleAssignments = listResolvedModelRoles();
  for (const role of observationOnly ? [] : POOL_AUTOPICK_ROLES) {
    if (credentialBlockedRolePick(role, list, roleAssignments)) continue;
    const pick = pickModelRoleFromPool(role, gates);
    if (pick) {
      roleAssignments[role] = {
        role,
        selection: pick.selection,
        inherited: pick.inherited,
        updatedAt: roleAssignments[role]?.updatedAt ?? null,
      };
    }
  }
  for (const runtime of list) {
    const activeRoles = RUNTIME_ROLES.filter((role) => {
      const selection = roleAssignments[role]?.selection;
      return selection ? runtimeMatchesSelection(runtime, selection) : false;
    });
    runtime.activeRoles = activeRoles;
    runtime.roleSelections = Object.fromEntries(
      activeRoles.map((role) => [role, { ...roleAssignments[role]!.selection }]),
    );
    // Legacy `active` remains the orchestrator alias.
    runtime.active = activeRoles.includes("orchestrator");
  }

  return list;
}

/** 로컬 서버가 실제 보유 목록을 돌려주는 런타임 — 모델 부재를 증명할 수 있다. */
const LOCAL_MODEL_INVENTORY_KINDS = new Set(["lmstudio", "mlx", "agentlas-local"]);
/**
 * 역할 풀 선택 게이트 — detect 본체와 UI 조회가 같은 규칙을 쓰게 한 곳에 둔다.
 * 두 벌로 두면 한쪽만 고쳐져 "설정 화면과 실제 실행이 다른 모델"이 된다.
 *
 * 그 경고가 맞았는데 두 번째 벌이 다른 파일에 있었다: 여기는 90%, 실행 선택
 * (runtime/selection.ts)은 100% 였다. 이제 둘 다 shared/runtime-quota 를 쓴다.
 */
function rolePoolGates(list: RuntimeStatus[]): {
  isRuntimeAvailable: (selection: RuntimeSelection) => boolean;
  isModelUnavailable: (selection: RuntimeSelection) => boolean;
  isQuotaExceeded: (selection: RuntimeSelection) => boolean;
} {
  const runtimeFor = (selection: RuntimeSelection): RuntimeStatus | undefined =>
    list.find((runtime) => runtimeMatchesSelection(runtime, selection));
  return {
    isRuntimeAvailable: (selection) => {
      const runtime = runtimeFor(selection);
      return Boolean(runtime) && runtime?.localObservation?.state !== "pending" && !isRuntimeCredentialUnavailable(runtime);
    },
    /**
     * 이 런타임이 실제로 가진 모델인가. **런타임이 광고한 인벤토리가 있을 때만**
     * 부재를 판정한다(로컬 inference의 설치 모델 조회 결과).
     * CLI 목록은 숨김 모델이나 별칭을 생략할 수 있고, BYOK는 정적 호스트
     * 카탈로그다. 둘 다 명시 모델의 부재를 증명하지 못한다.
     * 하드코딩 폴백 카탈로그로는 판정하지 않는다 — 계정이 새 모델을 받으면
     * 폴백이 곧바로 낡아 유효 모델을 차단하게 된다(실측: claude-code 폴백에
     * 없는 `fable`이 실제로는 정상 실행됨). 증명 못 하면 통과시키고 실패는
     * 호출 지점에서 정직하게 드러낸다. 모델 미지정(엔진 설정 사용)도 항상 통과.
     */
    isModelUnavailable: (selection) => {
      const model = selection.model?.trim();
      if (!model) return false;
      const runtime = runtimeFor(selection);
      if (!runtime) return false;
      if (runtime.modelDiscovery && (runtime.modelDiscovery.status !== "ok" || runtime.modelDiscovery.stale)) return false;
      const authoritative = LOCAL_MODEL_INVENTORY_KINDS.has(runtime.kind);
      if (!authoritative) return false;
      const catalog = runtime.availableModels ?? [];
      if (catalog.length === 0) return false;
      return !catalog.includes(model);
    },
    isQuotaExceeded: (selection) => {
      return peekProviderQuotaExhausted(selection.kind, Date.now(), selection.model ?? undefined);
    },
  };
}

/** Retain an explicit saved role; credential access failure is not permission to replace it. */
function credentialBlockedRolePick(
  role: RuntimeRole,
  list: RuntimeStatus[],
  assignments: ReturnType<typeof listResolvedModelRoles>,
): ModelRolePoolPick | null {
  const assignment = assignments[role];
  if (!assignment) return null;
  const selected = list.find((runtime) => runtime.kind === assignment.selection.kind
    && (assignment.selection.backend == null || runtime.backend === assignment.selection.backend)
    && (assignment.selection.kind !== "acp"
      || Boolean(assignment.selection.acpAgentId)
        && runtime.acpAgentId === assignment.selection.acpAgentId));
  if (!isRuntimeCredentialUnavailable(selected)) return null;
  return {
    role, selection: { ...assignment.selection }, inherited: assignment.inherited,
    position: null, skipped: [],
  };
}

/** UI/영수증용 — 마지막 detect와 동일한 규칙으로 풀 선택과 스킵 사유를 계산한다. */
export async function resolveRolePoolPicks(): Promise<
  Partial<Record<"orchestrator" | "worker", ModelRolePoolPick>>
> {
  const list = await detectRuntimes();
  const gates = rolePoolGates(list);
  const picks: Partial<Record<RuntimeRole, ModelRolePoolPick>> = {};
  const assignments = listResolvedModelRoles();
  for (const role of POOL_AUTOPICK_ROLES) {
    const pick = credentialBlockedRolePick(role, list, assignments) ?? pickModelRoleFromPool(role, gates);
    if (pick) picks[role] = pick;
  }
  return picks;
}

export async function setActiveRuntime(input: RuntimeSelection, origin: ModelRolesOrigin = "user"): Promise<RuntimeStatus[]> {
  const backend = canonicalRuntimeBackend(input.kind, input.backend);
  const selection: RuntimeSelection = backend ? { ...input, backend } : input;
  const role = selection.role ?? "orchestrator";
  setModelRole({ ...selection, role });
  markModelRolesOrigin(origin);
  if (role === "orchestrator") {
    // active_runtime is the orchestrator compatibility mirror.
    saveActiveRuntime(selection);
    // effort가 명시된 경우에만 갱신 — 모델만 바꾸는 호출은 기존 작업량을 유지.
    if (selection.effort !== undefined) setStoredEffort(selection.effort);
  } else if (!selection.inherit) {
    rememberRuntimeSelection(
      selection.kind,
      selection.backend,
      selection.model,
      Boolean(selection.longContext),
      selection.acpAgentId,
    );
  }
  clearDetectCache();
  return detectRuntimes();
}
