
import { memoryDeathCause } from "./child-death";
import { copyGeneratedImageIntoWorkspace } from "../multimodal/workspace-image-copy";
import { beginAdapterEffectRun } from "../invocation/adapter-effect-context";
import { AntigravityEffectCoverage } from "./antigravity-effect-coverage";
import {
  antigravityConversationGone, antigravityConversationHome, antigravityStopReasonCode, antigravityStoreHomes,
  attestAntigravityMetadataSteps, readAntigravityAnswerStopReason,
} from "./antigravity-conversation-metadata";
import { antigravityEffortNeedsHelp, antigravityEffortPlan, probeAntigravityEffortLevels } from "./antigravity-effort";
import { reportModelEffort } from "./model-call-ledger";
import { attendedTurnStartsFresh, unattendedFreshSessionStatus } from "./unattended-session-turns";
import { observeMainMcpEffects, mcpEffectArgumentsDigest, mainMcpExecutionCompletion, type MainMcpEffectReceipt } from "../mcp-tools/effect-receipts";
import { recordMainExecutionProofs } from "../long-run/execution-proof";
// Antigravity CLI (agy) — 감지 + 실호출.
// Google 계정의 Antigravity 구독 런타임만 지원한다.
import path from "node:path";
import { acquireAgyMcpLease } from "./agy-mcp-lease";
import { scheduledRootAgySignal, withAgyDispatchAncestry } from "./scheduled-root-context";
import { preparedMcpBindings, preparedMcpTransport } from "../mcp-tools/prepared-transport";
import { RuntimeJudgmentRefusal } from "./judgment-refusal";
import { pathToFileURL } from "node:url";
import { StringDecoder } from "node:string_decoder";
import os from "node:os";
import fs from "node:fs/promises";
import {
  chmodSync,
  closeSync,
  constants as fsConstants,
  copyFileSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import type { Runner, RunnerEvents, RunnerRequest, RunnerResult, RunnerFailure, RunnerFailureKind } from "./runner";
import type { RuntimeToolKind } from "../../shared/runtime-tool-kind";
import { WORK_PROJECT_RESIDENCY_BUSY_CODE } from "./project-residency";
import { normalEndToolEvidence, READ_ANSWER_ONLY_EMPTY_CODE, settleNormalEnd } from "../../shared/turn-settlement";
import { detectRuntimeRefusal } from "./runtime-refusal";
import { cumulativeSurfaceGateText, childExitReason, ensureChildCloseAfterExit, startCliHeartbeat, startCliSilenceGuard, runtimeSilentTimeoutFailure, cliToolSilenceWindowMs, wrapSystemPrompt, markRefusedBeforeDispatch, preDispatchRefusal, runnerRefusedBeforeDispatch, markProviderUsageRefusalBeforeModel } from "./runner";
import { announceToolDenied, toolApprovalSessionKey } from "./tool-approval";
import { SHELL_GATE_CONTROL_ENV, SHELL_GATE_HANDLE_ENV, openShellDeleteGate, shellDeleteGateHandle } from "./shell-delete-gate";
import { installAgyDeleteGatePlugin } from "./antigravity-delete-gate";
import { confinementNotice } from "../../shared/runtime-confinement";
import { AGY_WRITE_ROOTS_ENV } from "./agy-write-boundary";
import { remoteRowShellGateWanted } from "../one/plural-remote-ask";
import { ensureMcpProxyApprovalServer } from "../mcp-tools/proxy-server";
import { mcpProxyControlInfoPath } from "../mcp-tools/proxy-channel";
import {
  acknowledgeStableTurnContext,
  cliHistoryContextTokens,
  dedupeStableTurnContext,
  invalidateStableTurnContext,
  renderConversationContext,
} from "./continuity";
import { agentContextColdBootstrapForRequest, agentContextDeliveryForRequest, agentContextSessionKey } from "./agent-context";
import { replaceRunnerUserPrompt } from "./runner-turn-context-binding";
import { registerDeclaredPromptModule } from "./prompt-order";
import { waitForRetiredCliExit } from "./retired-cli-exit";
import { tStatus } from "./status-i18n";
import { selectionFor } from "../capabilities/one-capabilities";
import { agyProductHomePath, agySpawnHome, agySpawnsInPersonalHome, withAgyProductHome } from "./antigravity-personal-context";
import { PURE_READ_TOOL_KINDS, runtimeRequestRefusal } from "../../shared/runtime-capabilities";
import { configuredIdentity, type InstallChannel } from "../install-identity";
import { isAgentlasProductHome, productHomeRefusedOnThisHost } from "./product-home-identity";
import { abortReasonError } from "./abort-reason";
import { agentRunCwd, detachedSpawnOpts, killCliTree, probeCliVersion, spawnCli, trackRunChild, standardAntigravityBinDirs, windowsCliCommandBudget } from "./exec";
import { stageCliImageAttachments } from "./image-attachments";
import { parseAgyModelNames, parseAgyModels, unsupportedDiscovery, type DiscoveryOutcome } from "../../shared/model-discovery";
import { resolveEffectiveContextWindow, UNKNOWN_CONTEXT_WINDOW } from "../../shared/models";
import { settleDiscovery } from "./model-discovery-store";
import { failedDiscoveryRetryWaitMs } from "./failed-discovery-retry";
import { clearRuntimeSession, getRuntimeSession, saveRuntimeSession } from "../store/runtime-sessions";
import { createHash } from "node:crypto";
import {
  MCP_PROXY_CONTROL_FILE_ENV,
  MCP_PROXY_LAUNCH_ENV,
  MCP_PROXY_SERVER_KEY_ENV,
  MCP_PROXY_SESSION_ENV,
  MCP_PROXY_TARGET_ENV,
} from "../mcp-tools/proxy-channel";
import {
  mcpProxyLaunchResidentKey,
  promoteMcpProxyLaunch,
  revokeMcpProxyResidentKey,
} from "../mcp-tools/proxy-session";
import { BROWSER_CDP_LAUNCHER_BASENAME } from "../mcp-tools/browser-cdp-launcher";
import { observeCliExecutableIdentity } from "./cli-executable-identity";
import { currentUiLocale } from "../ui-locale";
import { userDataPath } from "../runtime-paths";
import { isResidencyExemptAgent, resolveAgentResidencySource } from "./agent-residency";
import {
  antigravityPoolKey,
  antigravitySessionPool,
  antigravityResidentSessionAlive,
  bindAntigravityPersistentMcpScope,
  openAntigravityResidentSession,
  retireSupersededAntigravitySessions,
  writeAntigravityResidentTurn,
  type AntigravityResidentOwner,
  type AntigravityResidentSession,
  type AcpSessionLease,
} from "./antigravity-session";
import { rustCall, rustRequired } from "../rust-core/gate";
import { runtimeOutcome, runtimeRust, settleOutcome } from "../rust-core/runtime-call";

// Picks the Korean or English human-readable string for the current UI locale.
const L = (ko: string, en: string): string => (currentUiLocale() === "ko" ? ko : en);

/**
 * 중지 사유를 그대로 전한다. 중지는 사람이 누른 것 외에도 무활동 워치독·단계 시간 초과·
 * 예산 소진으로 일어난다. 예전엔 전부 "사용자가 정지 버튼으로"라고 단정해,
 * 누른 적 없는 사람이 거짓 사유를 받았다(실사용 실측).
 */

const ANTIGRAVITY_KIND = "antigravity";
// `agy models` is a network-backed catalog. A cold 1.1.26 fetch can remain
// silent for more than five seconds before returning a complete list; timing
// it out there leaves a first-time user's picker empty despite a healthy CLI.
export const ANTIGRAVITY_MODEL_DISCOVERY_TIMEOUT_MS = 12_000;

export function antigravityCandidatePaths(
  platform = process.platform,
  home = os.homedir(),
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  return [
    ...(platform === "win32"
      ? [
          "agy.cmd",
          "agy.exe",
          path.join(home, ".local", "bin", "agy.exe"),
          path.join(home, ".local", "bin", "agy.cmd"),
          ...standardAntigravityBinDirs(env, platform).flatMap((dir) => [path.join(dir, "agy.exe"), path.join(dir, "agy.cmd")]),
        ]
      : []),
    "agy",
    path.join(home, ".local/bin/agy"),
    path.join(home, ".agentlas/npm/bin/agy"),
    "/opt/homebrew/bin/agy",
    "/usr/local/bin/agy",
  ];
}

const AGY_CANDIDATES = antigravityCandidatePaths();

export async function firstAvailableAntigravityCandidate(
  paths: string[],
  available: (candidate: string) => Promise<boolean>,
): Promise<string | null> {
  for (const p of paths) {
    if (await available(p)) return p;
  }
  return null;
}

async function firstExisting(paths: string[]): Promise<string | null> {
  return firstAvailableAntigravityCandidate(paths, async (candidate) => {
    if (!path.isAbsolute(candidate)) {
      // bare 커맨드명 — PATH(+Windows PATHEXT)로 해석. .cmd 심 포함.
      return (await probeCliVersion(candidate, 2000)) !== null;
    }
    try {
      await fs.access(candidate);
      return true;
    } catch {
      return false;
    }
  });
}

export interface AntigravityProbe {
  path: string;
  version: string;
  /** Model ids to offer (last-good ids when discovery failed — see `discovery.stale`). */
  models: string[];
  /** DiscoveryOutcome contract (PRD 2026-08-15 D-1): ok / unsupported / failed, never a silent []. */
  discovery: DiscoveryOutcome;
}

export function isAgyBinaryPath(binary: string | undefined): boolean {
  return /(^|[/\\])agy(?:\.(?:exe|cmd))?$/.test(String(binary ?? ""));
}

async function probeAgyModels(binary: string): Promise<DiscoveryOutcome> {
  if (!isAgyBinaryPath(binary)) return unsupportedDiscovery("not-agy-binary");
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawnCli>;
    try {
      child = spawnCli(binary, ["models"], {
        stdio: ["ignore", "pipe", "pipe"],
        ...detachedSpawnOpts(),
      });
    } catch (err) {
      resolve(settleDiscovery("antigravity", { stdout: "", models: [], exitCode: null, source: "cli" }));
      return;
    }
    let settled = false;
    let stdout = "";
    const probeDecoder = new StringDecoder("utf8");
    // agy 1.1.12 실측(2026-08-14): 출력이 `<id>\t<사람용 이름>` 2열로 바뀌었다.
    //   gemini-3.7-flash-high\tGemini 3.7 Flash (High)
    // 줄 전체를 식별자로 검사하던 예전 파서는 탭·공백·괄호 때문에 14줄을 전부 버리고
    // 0개를 반환했다 — 예외도 로그도 없이 모델 선택기가 비어 Gemini 3.7이 보이지 않았다.
    // 같은 1.1.x 안에서 형식이 바뀌었으므로 버전 게이트로는 잡을 수 없는 종류의 드리프트다.
    // 파서는 shared/model-discovery.ts(parseAgyModels)로 옮겨 픽스처 테스트가 가능하고,
    // 결과는 DiscoveryOutcome으로 분류된다: stdout이 있는데 0개면 `failed`(수확량 회귀).
    const finish = (input: { timedOut?: boolean; exitCode?: number | null }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ...settleDiscovery("antigravity", { stdout, models: parseAgyModels(stdout), source: "cli", ...input }), names: parseAgyModelNames(stdout) });
    };
    const timer = setTimeout(() => {
      killCliTree(child, 250);
      // agy 1.1.x prints the complete catalog but can keep its non-interactive
      // pipe alive. Preserve the validated stdout instead of turning a healthy
      // catalog into an empty engine-setting picker.
      finish({ timedOut: parseAgyModels(stdout).length === 0 });
    }, ANTIGRAVITY_MODEL_DISCOVERY_TIMEOUT_MS);
    timer.unref?.();
    child.stdout?.on("data", (chunk: Buffer) => {
      if (stdout.length < 32_768) stdout = (stdout + probeDecoder.write(chunk)).slice(0, 32_768);
    });
    child.on("error", () => finish({ exitCode: null }));
    child.on("close", (code) => {
      stdout += probeDecoder.end();
      finish({ exitCode: code });
    });
  });
}

/*
 * `agy models` 결과 캐시 (2026-09-27).
 *
 * detectRuntimes() 는 모든 런타임 탐지를 한꺼번에 기다리고, 그 캐시는 10초다. 그래서 실행
 * 시작·런타임 선택 화면·자동화 스케줄러가 부를 때마다 `agy models`(네트워크 카탈로그)를 새로
 * 띄웠고, 그게 12초 타임아웃에 걸리는 날(main.log 2026-09-20..26, 하루 한 번 꼴 — 매번 직전
 * 성공 25~40초 뒤)에는 그 모든 호출자가 12초씩 함께 멈췄다. 목록은 거의 안 바뀐다.
 *   - 성공: 10분 동안 그대로 쓴다.
 *   - 실패: 1·2·4·8·16분 뒤에 다시 보고, 그 뒤로는 로그인·CLI 교체·"다시 확인"이 캐시를 비울 때만 다시 본다
 *     (failed-discovery-retry.ts. 지난 성공 목록은 settleDiscovery 가 stale 로 이미 채운다).
 *   - 만료됐지만 값이 있으면 기다리지 않는다 — 그 값을 바로 주고 뒤에서 한 번만 새로 본다.
 *   - 값이 없을 때(첫 탐지·바이너리 변경)만 기다린다.
 */
export const ANTIGRAVITY_MODEL_DISCOVERY_FRESH_MS = 10 * 60_000;
/** The first wait after a failed listing; later waits grow and then stop (failed-discovery-retry.ts). */
export const ANTIGRAVITY_MODEL_DISCOVERY_FAILED_RETRY_MS = failedDiscoveryRetryWaitMs(1);
let agyModelsCache: { binary: string; at: number; outcome: DiscoveryOutcome; failures: number } | null = null;
let agyModelsFlight: { binary: string; promise: Promise<DiscoveryOutcome> } | null = null;

/** 런타임 교체·재로그인 등 감지 캐시를 비울 때 — 값은 남기고 다음 탐지에서 뒤에서 새로 본다. */
export function invalidateAntigravityModelDiscovery(): void {
  if (agyModelsCache) agyModelsCache = { ...agyModelsCache, at: 0, failures: 0 };
}

export function cachedAgyModelDiscovery(
  binary: string,
  probe: (binary: string) => Promise<DiscoveryOutcome> = probeAgyModels,
  now: number = Date.now(),
): Promise<DiscoveryOutcome> {
  const refresh = (): Promise<DiscoveryOutcome> => {
    if (agyModelsFlight?.binary === binary) return agyModelsFlight.promise;
    const promise = probe(binary)
      .then((outcome) => {
        const failures = outcome.status === "ok" ? 0 : (agyModelsCache?.binary === binary ? agyModelsCache.failures : 0) + 1;
        agyModelsCache = { binary, at: Date.now(), outcome, failures };
        return outcome;
      })
      .finally(() => { if (agyModelsFlight?.promise === promise) agyModelsFlight = null; });
    agyModelsFlight = { binary, promise };
    return promise;
  };
  const cached = agyModelsCache?.binary === binary ? agyModelsCache : null;
  if (!cached) return refresh();
  const ttl = cached.outcome.status === "ok" ? ANTIGRAVITY_MODEL_DISCOVERY_FRESH_MS : failedDiscoveryRetryWaitMs(cached.failures);
  if (now - cached.at >= ttl) void refresh().catch(() => undefined);
  return Promise.resolve(cached.outcome);
}

export async function probeAntigravity(): Promise<AntigravityProbe | null> {
  const found = await firstExisting(AGY_CANDIDATES);
  if (!found) return null;
  const version = (await probeCliVersion(found)) ?? "unknown";
  const discovery = await cachedAgyModelDiscovery(found);
  return { path: found, version, models: discovery.models, discovery };
}

async function getBin(opts?: { source?: string }): Promise<string | null> {
  if (opts?.source) {
    return isAgyBinaryPath(opts.source) ? firstExisting([opts.source]) : null;
  }
  return firstExisting(AGY_CANDIDATES);
}

/** Browser-only prompts cannot use the private prompt-file bootstrap. The
 * actual argv byte boundary, selected model capacity, and protected current
 * instructions jointly determine how much historical context can be replayed.
 * An unknown model uses the conservative shared fallback, never a claimed
 * discovered capacity. */
export const AGY_ARGV_PROMPT_LIMIT = 100_000;

export function buildAntigravityPrompt(req: RunnerRequest, maxPromptBytes = AGY_ARGV_PROMPT_LIMIT, sessionRules = ""): string {
  // Composition order: fixed → variable (docs/PROMPT-COMPOSITION-POLICY.md, ledger desktop.main.antigravity.prompt).
  // `sessionRules` (permission-dependent) follows the wrapped system sections instead of leading the whole prompt.
  const sys = wrapSystemPrompt(
    req.systemPrompt,
    req.locale,
    req.permission,
    cumulativeSurfaceGateText(req.history, req.userPrompt),
    req.forceSurface,
    req.restrictedReadBoundary,
    req.untrustedNoTools,
    undefined,
    undefined,
    undefined,
    req.surfaceGate,
    "antigravity",
    req.judgmentOnly === true ? "host-judgment" : undefined,
      undefined,
      req.systemPromptComposition,
      req.unattendedNoAsk,
      req.uiPresentationDecided,
  );
  // 새 세션 시드: 턴 컨텍스트는 시스템 섹션 뒤에, 히스토리는 연속성 프레이밍+압축과 함께.
  const turnContext = req.turnContext?.trim();
  const systemSection = `[SYSTEM]\n${sys}${sessionRules.trim() ? `\n\n${sessionRules.trimEnd()}` : ""}${turnContext ? `\n\n${turnContext}` : ""}`;
  const currentSection = `${tStatus(req.locale, "histThisSection")}\n${req.userPrompt}`;
  const compose = (historyBlock?: string): string =>
    [systemSection, "", ...(historyBlock ? [historyBlock, ""] : []), currentSection].join("\n");
  if (!req.browserOnly) {
    return req.history.length === 0
      ? compose()
      : compose(renderConversationContext(req.history, req.locale, cliHistoryContextTokens(ANTIGRAVITY_KIND, req.model)).block);
  }

  // The system/current turn and session rules are never clipped to make room
  // for history. A long current request fails explicitly at the argv boundary.
  const capacity = resolveEffectiveContextWindow("antigravity", req.model, false);
  const modelWindow = capacity.contextWindow ?? UNKNOWN_CONTEXT_WINDOW;
  // Reserve 20% of the model window for output and provider/tool framing. A
  // UTF-8 byte is a conservative text-token upper bound, not an exact tokenizer.
  const effectiveMaxBytes = Math.min(maxPromptBytes, Math.floor(modelWindow * 0.8));
  const protectedBytes = Buffer.byteLength(compose(), "utf8");
  if (!Number.isSafeInteger(maxPromptBytes) || protectedBytes > effectiveMaxBytes) {
    throw new Error(`BROWSER_ONLY_PROMPT_TOO_LARGE: protected prompt requires ${protectedBytes} UTF-8 bytes; effective model/argv budget is ${effectiveMaxBytes}`);
  }
  if (req.history.length === 0) return compose();
  const historyBytes = effectiveMaxBytes - protectedBytes - 2; // two separating newlines
  // What was said before is the one part a turn can do without. It used to fail the turn when it could not be folded small enough, and as
  // it only grows, an automation stopped at the same step every time (21 runs in a row).
  const withoutHistory = (): string => {
    const told = compose("[Earlier conversation could not be included: no room. Check the current state before repeating anything that acts outside.]");
    return Buffer.byteLength(told, "utf8") <= effectiveMaxBytes ? told : compose();
  };
  if (historyBytes <= 0) return withoutHistory();
  // renderConversationContext reserves 40% of its supplied window for the
  // current/system turn. UTF-8 bytes conservatively bound text-token cost.
  // Steps down a fifth at a time and takes the first size that fits. Subtracting the excess overshot to zero for a conversation about twice the
  // limit, and a history that cannot be folded into nothing comes back whole: it never fitted.
  let contextWindow = Math.min(modelWindow, Math.floor(historyBytes / 0.6));
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const prompt = compose(renderConversationContext(req.history, req.locale, contextWindow).block);
    if (Buffer.byteLength(prompt, "utf8") <= effectiveMaxBytes) return prompt;
    contextWindow = Math.floor(contextWindow * 0.8);
  }
  return withoutHistory();
}

// Kept as a local alias for callers that are not concerned with the prompt's
// transport boundary. Tests and diagnostics use the named export above.
const buildPrompt = buildAntigravityPrompt;

/**
 * ★권한 칩 → agy 권한 플래그. 형제 러너와 같은 규칙이다.
 *
 * claude는 `--permission-mode acceptEdits|bypassPermissions`, codex는
 * `--sandbox workspace-write|--dangerously-bypass-approvals-and-sandbox`를 권한에 맞춰
 * 넘긴다. agy만 **아무 플래그도 넘기지 않아서**, 쓰기 권한 실행인데도 도구가 전부
 * 자동 거부됐다 — 모델은 코드를 텍스트로 그려줄 뿐 파일 하나 만들지 못했다.
 *
 * agy 자신이 그 사실을 정확히 말해 준다(실측 1.1.13, 플래그 없이 파일 생성 요청):
 *   `a tool required the "write_file" permission that headless mode cannot prompt for,
 *    so it was auto-denied. ... re-run with --dangerously-skip-permissions`
 *
 * 실측(1.1.13, 임시 디렉터리에 실제 파일 생성):
 * - 플래그 없음 → 파일 0개(auto-denied)
 * - `--dangerously-skip-permissions` → 생성됨
 * - `--dangerously-skip-permissions --sandbox` → **생성됨**(샌드박스는 터미널만 제한)
 *
 * 그래서 write는 codex의 workspace-write와 같은 자리에 `--sandbox`를 함께 준다 —
 * 파일 작업은 되고 셸은 묶인다. full만 샌드박스를 푼다.
 * read는 플래그를 주지 않는다(도구 없이 텍스트만 = 기존 격리 계약 유지).
 *
 * ★read 를 "읽기 도구는 살리고 변경만 막는" 모양으로 바꾸려는 시도는 이미 재 봤다 —
 *   되지 않는다 (실측 2026-09-07, agy 1.1.27, scripts/probe-runtime-permission-bypass.mjs
 *   --live --candidates). agy 에는 도구를 이름으로 빼는 플래그가 아예 없고(`--help` 전수),
 *   유일한 후보였던 `--dangerously-skip-permissions --sandbox --mode plan` 은:
 *     1차 측정 → 파일 안 생김. "쓰기를 막는다"로 보였다.
 *     2차 측정(셸까지 명시적으로 시킴) → `run_command` 가 **그대로 통과**해 파일이 생겼다.
 *   즉 plan 모드는 경계가 아니다. 1차는 모델이 셸을 안 써 본 것뿐이었다.
 *   그래서 agy 의 read 는 "전부 열거나 전부 막거나" 둘뿐이고, 우리는 막는 쪽을 고른다.
 *   대신 그 사실을 사용자에게 **말한다**(아래 read 전용 고지) — 조용한 빈 실행 금지.
 */
export function antigravityPermissionArgs(
  permission?: "read" | "write" | "full",
  browserOnly = false,
  /** The scoped-read browser profile (antigravityBrowserProfile): its project grants are the whole gate. */
  browserScopedRead = false,
): string[] {
  // Legacy browser profile (agy before 1.4.0, measured 2026-09-03): the headless CLI did not honor project allow-rules
  // for MCP calls, so browser-only runs needed the CLI bypass to get past its MCP gate; `--sandbox` and the project's
  // deny list (command/read/write/url) stay. agy 1.4.0 honors project allow-rules headlessly (measured 2026-10-16:
  // `mcp(<server>/*)` authorizes the call, without it the call is auto-denied), so the scoped-read profile drops the
  // bypass: workspace reads are allowed, reads outside the workspace are auto-denied, and its grants decide the rest.
  if (browserOnly) return browserScopedRead ? ["--sandbox"] : ["--dangerously-skip-permissions", "--sandbox"];
  if (permission === "full") return ["--dangerously-skip-permissions"];
  if (permission === "write") return ["--dangerously-skip-permissions", "--sandbox"];
  return [];
}

const AGY_BROWSER_PROJECT_ID = "agentlas-browser-automation-v1";
const AGY_BROWSER_POLICY_MARKER = "agentlas.desktop.browser-policy.v1";

export interface AntigravityBrowserProjectPolicy {
  projectId: string;
  workspace: string;
  configPath: string;
}

/**
 * Create the Agentlas-owned Antigravity project used by browser-only runs.
 * It is intentionally outside every user project and carries only the canonical
 * Agentlas Browser MCP. The CLI's headless permission gate is opened separately
 * because project allow-rules do not authorize MCP calls in print mode; shell,
 * file, and provider-native browser fallbacks remain outside the serialized
 * server set and are denied by the runtime prompt/rail.
 */
export async function ensureAntigravityBrowserProjectPolicy(
  home = os.homedir(),
  /** The HOME agy is spawned with (agySpawnHome): the project file goes into ITS projects folder, never the person's
   * own one while a product mirror exists (R-101). The workspace stays under the person's HOME. */
  configHome = home,
): Promise<AntigravityBrowserProjectPolicy> {
  const workspace = path.join(home, ".agentlas", "runtime-homes", "antigravity-browser-v1");
  const configDir = path.join(configHome, ".gemini", "config", "projects");
  const configPath = path.join(configDir, `${AGY_BROWSER_PROJECT_ID}.json`);
  await fs.mkdir(workspace, { recursive: true, mode: 0o700 });
  await fs.mkdir(configDir, { recursive: true, mode: 0o700 });

  if (await fs.stat(configPath).then(() => true, () => false)) {
    try {
      const current = JSON.parse(await fs.readFile(configPath, "utf8")) as { agentlasOwner?: string };
      if (current.agentlasOwner !== AGY_BROWSER_POLICY_MARKER) {
        throw new Error("Antigravity browser policy id is already owned by another project");
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes("already owned")) throw error;
      throw new Error("Existing Antigravity browser policy is unreadable; refusing to overwrite it");
    }
  }

  const policy = {
    id: AGY_BROWSER_PROJECT_ID,
    name: "Agentlas Browser Automation",
    agentlasOwner: AGY_BROWSER_POLICY_MARKER,
    projectResources: {
      resources: [{ folderUri: pathToFileURL(workspace).href }],
    },
    permissionGrants: {
      permissionGrants: {
        allow: ["mcp(agentlas-browser/*)"],
        deny: ["command(*)", "read_file(*)", "write_file(*)", "read_url(*)"],
      },
    },
    settings: {
      fileAccessPolicy: "AGENT_SETTING_POLICY_DENY",
      internetPolicy: "AGENT_SETTING_POLICY_DENY",
      autoExecutionPolicy: "CASCADE_COMMANDS_AUTO_EXECUTION_OFF",
      artifactReviewMode: "ARTIFACT_REVIEW_MODE_NEVER",
    },
    updatedAt: new Date().toISOString(),
  };
  const tempPath = `${configPath}.${process.pid}.${randomUUID()}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(policy, null, 2), { encoding: "utf8", mode: 0o600 });
  await fs.rename(tempPath, configPath);
  return { projectId: AGY_BROWSER_PROJECT_ID, workspace, configPath };
}

/*
 * Scoped-read browser profile: an Antigravity browser-only run works in the step's own working folder and may read it.
 *
 * Root cause it replaces (YouTube graph cdf732ca, 1.3.49, 07:57Z run): the legacy profile ran agy in a private runtime
 * home (~/.agentlas/runtime-homes/antigravity-browser-v1) and named that folder as the project's resource, while the
 * step's files live in the step's working folder (the room's or agent-cwd). agy resolves a relative path against the
 * project resource and its cwd (measured 1.4.0: with the resource elsewhere the model first stats
 * <runtime-home>/outputs/..., exactly the production failure), and the project denied read_file(*), so a browser step
 * could not read anything the room or an earlier step produced.
 *
 * Measured agy 1.4.0, 2026-10-16 (scratch HOME, tiny prompts, AGY2):
 *   - no `--dangerously-skip-permissions`: a relative read in the cwd workspace is allowed without any grant; a read
 *     outside the workspace is auto-denied (denied_actions read_file); `write_file(*)`/`command(*)`/`read_url(*)` deny
 *     rules hold (agy's own read_url_content browser fallback is denied).
 *   - MCP: `mcp(*)` authorizes call_mcp_tool for every configured server. The model reads the tool descriptor
 *     <appData>/mcp/<server>/<tool>.json first and big tool outputs spill to <appData>/brain/<conversation>/
 *     .system_generated/...; both are outside the workspace, so they need `read_file(<dir>)` grants. A grant is a
 *     resolved-path prefix (`read_file(/private/tmp/x)`); `/**` globs match nothing; a deny always beats an allow.
 *   - with the bypass flag every read is allowed (deny rules still hold), so the bypass profile cannot confine reads.
 * The project file carries no per-run content (the workspace comes from cwd/--add-dir), so one Agentlas-owned file
 * covers every run. `mcp(*)` keeps the MCP authority the bypass gave (the servers in the run's HOME config: the run's
 * authorized ones, e.g. the room's One Team for a graph step, cafffb4d). The person's own conversation spill files
 * (real HOME brain) are never granted.
 */
const AGY_BROWSER_READ_PROJECT_ID = "agentlas-browser-automation-v2";
const AGY_BROWSER_READ_POLICY_MARKER = "agentlas.desktop.browser-read-policy.v2";
/** agy versions measured to honor project allow-rules headlessly (scoped-read browser profile). */
const AGY_SCOPED_READ_MIN_VERSION = [1, 4, 0] as const;

export type AntigravityBrowserProfile = "scoped-read" | "legacy";

/** Which browser profile an agy executable gets: scoped-read on a measured version and a POSIX HOME, legacy otherwise. */
export function antigravityBrowserProfile(version: string | null | undefined, platform: NodeJS.Platform = process.platform): AntigravityBrowserProfile {
  if (platform !== "darwin" && platform !== "linux") return "legacy";
  const match = /^(\d+)\.(\d+)\.(\d+)/u.exec(version?.trim() ?? "");
  if (!match) return "legacy";
  const parts = match.slice(1, 4).map(Number);
  for (let index = 0; index < 3; index += 1) {
    if (parts[index]! !== AGY_SCOPED_READ_MIN_VERSION[index]) return parts[index]! > AGY_SCOPED_READ_MIN_VERSION[index]! ? "scoped-read" : "legacy";
  }
  return "scoped-read";
}

/** A path as agy checks it: symlinks of its longest existing prefix resolved (measured: /tmp is matched as /private/tmp). */
function agyResolvedPath(target: string): string {
  let head = path.resolve(target);
  const rest: string[] = [];
  for (;;) {
    try { return path.join(realpathSync(head), ...rest); }
    catch {
      const parent = path.dirname(head);
      if (parent === head) return path.resolve(target);
      rest.unshift(path.basename(head));
      head = parent;
    }
  }
}

/** The scoped-read project document (pure; deterministic for one machine so concurrent runs write the same bytes). */
export function antigravityBrowserReadPolicy(input: { realHome: string; spawnHome: string; productHomes: readonly string[] }): Record<string, unknown> {
  const appData = (home: string) => path.join(home, ".gemini", "antigravity-cli");
  const realHome = agyResolvedPath(input.realHome);
  const homes = [...new Set([input.realHome, ...input.productHomes, input.spawnHome].map(agyResolvedPath))];
  const reads = homes.flatMap((home) => [
    `read_file(${path.join(appData(home), "mcp")})`,
    // A product HOME holds Agentlas conversations only; the real HOME's brain is the person's own sessions.
    ...(home === realHome ? [] : [`read_file(${path.join(appData(home), "brain")})`]),
  ]);
  return {
    id: AGY_BROWSER_READ_PROJECT_ID,
    name: "Agentlas Browser Automation (workspace read)",
    agentlasOwner: AGY_BROWSER_READ_POLICY_MARKER,
    permissionGrants: {
      permissionGrants: {
        allow: ["mcp(*)", ...reads],
        deny: ["command(*)", "write_file(*)", "read_url(*)"],
      },
    },
    settings: {
      fileAccessPolicy: "AGENT_SETTING_POLICY_DENY",
      internetPolicy: "AGENT_SETTING_POLICY_DENY",
      autoExecutionPolicy: "CASCADE_COMMANDS_AUTO_EXECUTION_OFF",
      artifactReviewMode: "ARTIFACT_REVIEW_MODE_NEVER",
    },
  };
}

/**
 * Writes the scoped-read project into the projects folder of the HOME agy is spawned with (a product HOME links it to
 * the person's, the folder the legacy browser project already uses). Rewritten only when its bytes differ; a file of
 * that id owned by anything else is never overwritten.
 */
export function ensureAntigravityBrowserReadProjectPolicy(spawnHome: string, realHome = os.homedir()): { projectId: string; configPath: string } {
  const configDir = path.join(spawnHome, ".gemini", "config", "projects");
  const configPath = path.join(configDir, `${AGY_BROWSER_READ_PROJECT_ID}.json`);
  const text = `${JSON.stringify(antigravityBrowserReadPolicy({ realHome, spawnHome,
    productHomes: [agyProductHomePath(realHome, false), agyProductHomePath(realHome, true)] }), null, 2)}\n`;
  mkdirSync(configDir, { recursive: true, mode: 0o700 });
  let current: string | null = null;
  try { current = readFileSync(configPath, "utf8"); } catch { /* none yet */ }
  if (current !== null) {
    let owner: unknown;
    try { owner = (JSON.parse(current) as { agentlasOwner?: unknown }).agentlasOwner; }
    catch { throw new Error("Existing Antigravity browser read policy is unreadable; refusing to overwrite it"); }
    if (owner !== AGY_BROWSER_READ_POLICY_MARKER) throw new Error("Antigravity browser read policy id is already owned by another project");
  }
  if (current !== text) {
    const tempPath = `${configPath}.${process.pid}.${randomUUID()}.tmp`;
    writeFileSync(tempPath, text, { encoding: "utf8", mode: 0o600 });
    renameSync(tempPath, configPath);
  }
  return { projectId: AGY_BROWSER_READ_PROJECT_ID, configPath };
}

/** Antigravity headless args: one-shot prompt argv or resident stream-json stdin. */
export function buildAntigravitySpawnArgs(
  model: string | undefined,
  prompt = "",
  addDirectories: string[] = [],
  permission?: "read" | "write" | "full",
  /** 출력 형태 계약 — 실측 agy 1.1.14 `--json-schema`(문자열 또는 파일 경로). */
  outputSchema?: Record<string, unknown>,
  /**
   * 이어갈 대화 ID. 있으면 히스토리를 통째로 재전송하지 않는다 — 실측 2026-08-19:
   * `--conversation <id>` 로 되돌린 턴이 이전 턴의 코드워드를 기억했다.
   */
  resumeConversationId?: string,
  /** Browser-only project: a bare id is the legacy profile; `scopedRead` drops the CLI bypass (antigravityPermissionArgs). */
  browserProject?: string | { projectId: string; scopedRead: boolean },
  inputFormat?: "stream-json",
  /** `["--effort", level]` from antigravityEffortPlan, or nothing (a suffixed model id already fixes the level). */
  effortArgs: readonly string[] = [],
): string[] {
  const modelArgs = model && model.trim() ? ["--model", model.trim(), ...effortArgs] : [];
  const browserProjectId = typeof browserProject === "string" ? browserProject : browserProject?.projectId;
  const browserScopedRead = typeof browserProject === "object" && browserProject.scopedRead === true;
  const directoryArgs = [...new Set(addDirectories.filter((value) => value.trim()))]
    .flatMap((value) => ["--add-dir", value]);
  /*
   * ★agy도 stream-json으로 부른다(실측 1.1.10: step_update.text_delta + usage 지원).
   * 평문 모드는 최종 답까지 stdout이 침묵해서, 긴 생성(체스 게임 8분+)이 스톨 워치독
   * (480s 무응답)에 오폭됐다 — 실측 2026-08-06. 델타가 곧 생존 신호다.
   */
  /*
   * agy 헤드리스: --print-timeout 기본 5분은 긴 생성(체스 게임)을 agy가 스스로 포기하게
   * 만든다(실측) → 30분.
   */
  return [
    ...modelArgs, ...directoryArgs,
    ...(browserProjectId ? ["--project", browserProjectId] : []),
    ...antigravityPermissionArgs(permission, Boolean(browserProjectId), browserScopedRead),
    "--output-format", "stream-json",
    "--print-timeout", "30m",
    ...(inputFormat ? ["--input-format", inputFormat] : []),
    ...(outputSchema ? ["--json-schema", JSON.stringify(outputSchema)] : []),
    ...(resumeConversationId ? ["--conversation", resumeConversationId] : []),
    ...(inputFormat ? [] : ["--prompt", prompt]),
  ];
}

/** Metadata is only a freshness preflight; Main still owns scope and byte sealing. */
export function freshAgyArtifactPaths(paths: readonly string[], invocationStartedAtMs: number): string[] {
  if (!Number.isFinite(invocationStartedAtMs)) return [];
  return paths.filter((candidate) => {
    if (!path.isAbsolute(candidate) || /[\u0000\r\n]/u.test(candidate)) return false;
    try {
      const stat = lstatSync(candidate);
      return stat.isFile() && !stat.isSymbolicLink() && stat.size > 0
        && stat.mtimeMs >= invocationStartedAtMs;
    } catch {
      return false;
    }
  });
}

const AGY_GENERATED_IMAGE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/u;
const AGY_CONVERSATION_ID_RE = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu;
const AGY_GENERATED_IMAGE_MAX_BYTES = 24 * 1_024 * 1_024;

function hasSupportedGeneratedImageSignature(file: string, extension: string): boolean {
  let fd: number | null = null;
  try {
    fd = openSync(file, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    const header = Buffer.alloc(12);
    const length = readSync(fd, header, 0, header.length, 0);
    if (extension === ".png") {
      return length >= 8 && header.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    }
    if (extension === ".jpg" || extension === ".jpeg") {
      return length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
    }
    return extension === ".webp" && length >= 12
      && header.subarray(0, 4).toString("ascii") === "RIFF"
      && header.subarray(8, 12).toString("ascii") === "WEBP";
  } catch {
    return false;
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

/**
 * Antigravity's `generate_image` completion currently returns an empty output,
 * while the provider writes one timestamped image into its exact conversation
 * directory. Admit that image only from the structured tool completion: UUID
 * conversation, bounded ImageName, fresh regular file, real directory, and
 * matching image bytes. The staged copy then enters the ordinary Main-owned
 * task/run binding; provider storage never crosses the Mobile bridge directly.
 */
export function stageFreshAgyGeneratedImage(input: {
  conversationId?: string;
  imageName?: string;
  invocationStartedAtMs: number;
  destinationRoot: string;
  home?: string;
  excludedSources?: ReadonlySet<string>;
}): { sourcePath: string; artifactPath: string } | null {
  const conversationId = input.conversationId?.trim() ?? "";
  const imageName = input.imageName?.trim() ?? "";
  if (!AGY_CONVERSATION_ID_RE.test(conversationId)
    || !AGY_GENERATED_IMAGE_NAME_RE.test(imageName)
    || !Number.isFinite(input.invocationStartedAtMs)
    || !path.isAbsolute(input.destinationRoot)) return null;
  try {
    const sourceDir = path.resolve(
      input.home ?? os.homedir(),
      ".gemini",
      "antigravity-cli",
      "brain",
      conversationId,
    );
    if (realpathSync(sourceDir) !== sourceDir || lstatSync(sourceDir).isSymbolicLink()) return null;
    const escapedName = imageName.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    const filenameRe = new RegExp(`^${escapedName}_[0-9]{10,17}\\.(?:png|jpe?g|webp)$`, "iu");
    const now = Date.now();
    const candidates = readdirSync(sourceDir)
      .filter((name) => filenameRe.test(name))
      .map((name) => path.join(sourceDir, name))
      .filter((candidate) => !input.excludedSources?.has(candidate))
      .flatMap((candidate) => {
        try {
          const stat = lstatSync(candidate);
          const extension = path.extname(candidate).toLowerCase();
          if (!stat.isFile() || stat.isSymbolicLink() || stat.size <= 0
            || stat.size > AGY_GENERATED_IMAGE_MAX_BYTES
            || stat.mtimeMs < input.invocationStartedAtMs || stat.mtimeMs > now + 5_000
            || !hasSupportedGeneratedImageSignature(candidate, extension)) return [];
          return [{ candidate, extension, mtimeMs: stat.mtimeMs }];
        } catch {
          return [];
        }
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs || a.candidate.localeCompare(b.candidate));
    const selected = candidates[0];
    if (!selected) return null;
    mkdirSync(input.destinationRoot, { recursive: true, mode: 0o700 });
    const destinationRoot = path.resolve(input.destinationRoot);
    if (realpathSync(destinationRoot) !== destinationRoot || lstatSync(destinationRoot).isSymbolicLink()) return null;
    const artifactPath = path.join(destinationRoot, `antigravity-${randomUUID()}${selected.extension}`);
    try {
      copyFileSync(selected.candidate, artifactPath, fsConstants.COPYFILE_EXCL);
      chmodSync(artifactPath, 0o600);
      return { sourcePath: selected.candidate, artifactPath };
    } catch {
      rmSync(artifactPath, { force: true });
      return null;
    }
  } catch {
    return null;
  }
}

/**
 * agy stream-json 한 줄을 읽는다 — 순수 함수(게이트가 픽스처 주입).
 * agent_response의 text_delta를 본문으로 누적하고, DONE의 usage를 집계한다.
 */
/**
 * 막힌 도구 한 건. `reason` 이 이 실행을 죽일지 말지를 가른다.
 *
 * - `approval`: 헤드리스에 승인할 사람이 없어 거부됐다. 권한을 올리면 풀린다.
 * - `boundary`: agy 자신의 하드코딩된 보호 경계다. **권한으로는 절대 못 연다.**
 */
export interface AntigravityDenial {
  tool: string;
  detail: string;
  reason: "approval" | "boundary";
}

/**
 * ★거부 한 건의 **종류**를 가른다 — 이 구분이 없어서 도구를 쓰는 긴 실행이 시작조차 못 했다.
 *
 * 실측 2026-09-14 (agy 1.2.2, 같은 플래그 `--dangerously-skip-permissions --sandbox`,
 * 두 실행을 나란히 떠서 stream-json 을 그대로 읽었다):
 *
 * 1) 진짜 승인 거부 (플래그 없이 write 요청):
 *      step tool_info.error = {type:"TOOL_ERROR",
 *        message:'permission check failed for write_file "…": user denied permission for write_file(…)'}
 *      result.denied_actions = [{"action":"write_file","display_name":"WriteToFile"}]   ← **채워진다**
 *      result.response = ""
 * 2) agy 자신의 보호 경계 (grep_search 가 agy 의 appDataDir 를 건드림):
 *      step tool_info.error = {type:"TOOL_ERROR",
 *        message:'permission check failed for read_file "/…/.gemini/antigravity-cli":
 *                 Permission denied for read_file(…). Matches hardcoded system protection boundary rule.'}
 *      result.denied_actions = null                                                     ← **비어 있다**
 *      result.response = 627자(멀쩡한 답)
 *
 * 두 메시지 모두 "permission … denied" 를 담고 있어서 기존 문구 정규식이 2)를 1)로 읽었다.
 * 그 결과 오너의 실행은 "auto-denied for missing approval: grep_search" 로 죽었고,
 * 안내는 **거짓 해결책**("권한을 올리세요")을 가리켰다 — 그 경계는 권한으로 안 열린다.
 * agy 의 appDataDir 거부는 정상 동작이다(2026-08-15 로그에서도 같은 거부 뒤 실행이 그대로
 * 이어졌다: ~/.gemini/antigravity-cli/log/cli-20260815_152041.log:153). 막을 일이 아니라
 * **넘어갈 일**이다.
 *
 * 판정 순서: 구조 필드(denied_actions)가 정본이고, 여기 문구 판별은 그 필드가 없는
 * 스텝 이벤트에만 쓰는 보조다. 보조가 정본과 같은 무게를 갖던 것이 이 결함이었다.
 */
export function antigravityDenialReason(message: string): AntigravityDenial["reason"] {
  return /\bhardcoded system protection boundary\b/i.test(message) ? "boundary" : "approval";
}

/**
 * 답이 비어 있는 agy 실행을 어떻게 판정할지 — 순수 함수라 계약이 실제로 부를 수 있다.
 *
 * 오너 방향(2026-09-14): "도구 하나가 막혔다고 실행 전체를 죽이지 마라. 넘어가고 계속하거나,
 * 정 안 되면 사람이 읽을 수 있는 사유와 함께 멈춰라."
 *
 * - 답이 있으면 막힌 도구가 있어도 실패가 아니다(`undefined`). 넘어가고 계속한 실행이다.
 * - 도구를 열지 않은 실행(읽기 권한, antigravityAnswerOnlyRequest)이 답 없이 끝났으면 `empty` +
 *   READ_ANSWER_ONLY_EMPTY_CODE 다(완료된 호출이 없거나 전부 순수 읽기일 때만). 효과가 있을 수 있는 호출이 하나라도 끝났으면
 *   코드 없는 `empty` 라 다른 곳에서 같은 요청을 다시 실행하지 않는다. 호출한 쪽이 풀의 다음 런타임으로 이어간다.
 * - 도구를 연 실행에서 승인 거부(approval)로 답이 비었으면 그대로 `refused` — 사람이 권한을 올리면 풀린다.
 * - 보호 경계(boundary)뿐이면 `empty` 로 돌린다. 권한으로 못 여는 경계라 `refused` 는
 *   거짓 안내이고, refused 를 영구 차단으로 읽는 반복 실행(refused=block, 그 외=bounded retry)이
 *   영구히 멈춘다.
 *   같은 턴을 다시 태우면 모델이 다른 경로를 고르는 일이 흔하므로 재시도 쪽이 옳다.
 */
export function antigravityEmptyRunOutcome(input: {
  answered: boolean;
  toolsAllowed: boolean;
  denials: readonly AntigravityDenial[];
  /** Completed calls that are not pure reads. READ_ANSWER_ONLY_EMPTY_CODE is only set when there are none: the code lets the same request run elsewhere. */
  effectfulToolCalls: number;
  locale?: string;
}): { kind: "refused" | "empty"; message: string; providerCode?: string } | undefined {
  if (input.answered) return undefined;
  const approval = input.denials.filter((d) => d.reason === "approval");
  const boundary = input.denials.filter((d) => d.reason === "boundary");
  if (!input.toolsAllowed && input.denials.length > 0 && input.effectfulToolCalls > 0) {
    const ko = "Antigravity 가 도구 없이 답하는 이 실행에서 일부 도구가 실행된 뒤 글 답을 내지 못했습니다.";
    const en = "Antigravity ran some tools in this tools-free answer and returned no text.";
    return { kind: "empty", message: input.locale === "ko" ? ko : en };
  }
  if (!input.toolsAllowed && input.denials.length > 0) {
    const ko = "Antigravity 가 도구 없이 답하는 이 실행에서 글 답을 내지 못했습니다. 실행된 도구는 읽기뿐입니다.";
    const en = "Antigravity returned no text in this tools-free answer. Only reads ran.";
    return { kind: "empty", providerCode: READ_ANSWER_ONLY_EMPTY_CODE, message: input.locale === "ko" ? ko : en };
  }
  if (approval.length > 0) {
    const names = approval.map((d) => d.tool).join(", ");
    return {
      kind: "refused",
      message: `Antigravity produced no answer because ${approval.length === 1 ? "a tool call was" : `${approval.length} tool calls were`} auto-denied for missing approval: ${names}. ${approval[0]?.detail ?? ""}`.trim(),
    };
  }
  if (boundary.length > 0) {
    const names = boundary.map((d) => d.tool).join(", ");
    const ko = `Antigravity 가 답을 내지 못했습니다. ${names} 호출이 Antigravity 자체의 보호 경계에 막혔습니다 — 이 경계는 Antigravity 안에 고정되어 있어 권한을 올려도 열리지 않습니다. 승인이 없어서가 아니므로 같은 턴을 다시 시도합니다.`;
    const en = `Antigravity produced no answer: ${names} hit Antigravity's own built-in protection boundary. That boundary is fixed inside Antigravity and raising the permission does not open it. This is not a missing approval, so the same turn is retried.`;
    return { kind: "empty", message: input.locale === "ko" ? ko : en };
  }
  return undefined;
}

/**
 * Host-authored (one line, no tool, runtime or cause named beyond the fact) appended last to the user turn of every agy run
 * that has no tools (read permission: agy has no read-only tool mode and denies every call headlessly). Declared as the
 * closing boundary of the turn (docs/PROMPT-COMPOSITION-POLICY.md). Team syntheses (read
 * permission by design) ended "runtime_turn_unsettled" because the model ran `run_command` once; a rule inside the session
 * header did not hold, a last line did, so the line now goes out with the first request and no run is repeated.
 */
export const ANTIGRAVITY_ANSWER_ONLY_NOTE =
  "host note: tools cannot be used in this session; every call is denied and nothing runs. Do not call any tool. Write your complete final answer now as plain text, from the information above; say what you could not check.";

/**
 * A request an agy run takes when it would run at read permission: no tool surface is offered (the configured MCP tools are
 * left out, agy's own are denied by the CLI) and the closing note goes out with the first send. Write and full permission,
 * and browser-only runs, are returned unchanged.
 */
export function antigravityAnswerOnlyRequest(req: RunnerRequest): RunnerRequest {
  if (req.browserOnly || req.permission === "write" || req.permission === "full") return req;
  registerDeclaredPromptModule({ id: "desktop.runtime.antigravity.answer-only-note", revision: 1, stability: "final-boundary",
    changeTriggers: ["permission"], order: Number.MAX_SAFE_INTEGER });
  return replaceRunnerUserPrompt({ ...req, mcpConfigPath: undefined, mcpAllowedTools: undefined, mcpCodexConfigArgs: undefined },
    `${req.userPrompt}\n\n${ANTIGRAVITY_ANSWER_ONLY_NOTE}`);
}

/**
 * agy reports `step_type:"tool"` with its native `tool_name`, a fixed tool identifier rather than a display title. Known
 * native tools map to the ACP tool kind (shared/runtime-tool-kind.ts); MCP calls, `finish`, image and browser tools are
 * "other". Consumers read this kind, never the name (review 2026-10-16 H1).
 */
const AGY_TOOL_KINDS: Readonly<Record<string, RuntimeToolKind>> = {
  run_command: "execute", send_command_input: "execute",
  write_to_file: "edit", replace_file_content: "edit", multi_replace_file_content: "edit",
  view_file: "read", view_file_outline: "read", view_code_item: "read", list_dir: "read", command_status: "read",
  grep_search: "search", find_by_name: "search", codebase_search: "search",
  read_url_content: "fetch", search_web: "fetch",
};
function agyToolKind(toolName: string): RuntimeToolKind {
  return Object.prototype.hasOwnProperty.call(AGY_TOOL_KINDS, toolName) ? AGY_TOOL_KINDS[toolName] : "other";
}

export function reduceAgyLine(
  line: string,
  state: {
    text: string;
    finalResponse?: string;
    inputTokens: number;
    outputTokens: number;
    /** Part of inputTokens the provider read from its cache; absent when a step did not say. */
    cachedInputTokens?: number;
    /** The newest response's own input (cache included): the window the next request starts from. */
    contextInputTokens?: number;
    /** Usage of each response step of this run, by step index: agy reports every step separately and the run's use is their sum. */
    usageSteps?: Map<number, { input: number; output: number; cached: number | null; exact: boolean }>;
    usagePairObserved?: boolean;
    /** 승인이 없어 거부된 도구 호출 — 구조 신호로 모은다(문구 판별이 아니다). */
    deniedTools?: AntigravityDenial[];
    /**
     * ★agy 가 이 실행에 붙인 대화 ID. 실측 2026-08-19(agy 1.1.14): 최상위와
     * `result`·`step_update` 어디에나 `conversation_id` 로 실려 온다. 이걸 저장해
     * 다음 턴에 `--conversation` 으로 되돌리면 히스토리를 매 턴 통째로 재전송하지
     * 않아도 된다 — 재개가 실제로 기억한다는 것은 코드워드 실측으로 확인했다.
     */
    conversationId?: string;
    /**
     * step_index of this run's first `user_input` step. agy numbers a conversation's steps across turns: measured agy
     * 1.4.0, a new conversation starts its first turn at 0 and a resumed one with two earlier steps at 2 (result
     * num_turns 2). So 0 on a resumed run means the conversation held nothing.
     */
    firstUserInputStepIndex?: number;
    /** step_index of the newest `agent_response` step this run streamed: the answer attempt whose stop reason agy persisted. */
    lastAgentResponseStepIndex?: number;
    /** result 이벤트의 status/error — 표식이지 문구 판별이 아니다. */
    resultStatus?: string;
    resultConversationId?: string;
    resultError?: string;
    resultErrorCode?: string;
    resultRetryAfterHint?: string;
    /**
     * The run passed `--json-schema`. agy 1.4.0 (measured 2026-10-16) enforces the schema through its built-in `finish`
     * tool: the model writes a draft as an agent_response, submits it as `finish` arguments, and a schema-invalid
     * submission comes back as a `finish` tool step in ERROR ("invalid arguments: ...") after which the model writes the
     * next draft. The accepted submission closes as a `finish` step and is carried by `result.structured_output`.
     * `result.response` is the concatenation of every agent_response of the turn, i.e. all drafts (4 in the measured
     * run: 3644+4172+4068+4048 = 15932 characters = response length; only the last draft was valid).
     */
    schemaBound?: boolean;
    /** JSON of `result.structured_output`: the schema-accepted answer of a `--json-schema` run. */
    structuredOutput?: string;
  },
): {
  delta?: string;
  activity?: string;
  approvalDenied?: AntigravityDenial;
  /*
   * ★agy 가 무슨 도구를 썼는지 — 예전에는 여기서 그냥 버렸다.
   *
   * agy 스트림은 step_type:"tool" 과 tool_name 을 그대로 준다. 그런데 러너가 그것을
   * 화면 이벤트로 올리지 않아, agy 실행은 활동 목록에도 출력 패널에도 아무것도 남기지
   * 못했다(실측: 도구 이벤트 0건, 다른 런타임은 Write/Bash 가 보인다). 사용자에게는
   * 일하는 동안 "작업 중" 한 줄만 보인다.
   */
  tool?: {
    name: string;
    id: string;
    failed: boolean;
    /** JSON of `tool_info.parameters` — 실측 1.1.13: list_dir {DirectoryPath}, view_file 등. */
    args?: string;
    /** `tool_info.output` — DONE 스텝에만 온다. */
    result?: string;
    done: boolean;
    /** Exact output argument from a successful, known write operation; never prose. */
    artifactPaths?: string[];
    /** Typed kind from agy's native tool name (shared/runtime-tool-kind.ts); consumers never read `name` for it. */
    kind?: RuntimeToolKind;
  };
} {
  let ev: {
    event?: string;
    conversation_id?: string;
    result?: {
      status?: string;
      response?: string;
      conversation_id?: string;
      /** 실측 agy 1.1.27 — 이 실행에서 승인이 없어 거부된 행동. 문구가 아니라 **필드**다. */
      denied_actions?: Array<{ action?: string; display_name?: string }>;
      /**
       * ★런타임이 왜 못 했는지 **직접 말해 주는 칸** (실측 2026-09-07, agy 1.1.27):
       *   {"event":"result","status":"ERROR","response":"",
       *    "error":"Individual quota reached. Please upgrade your subscription… Resets in 25m37s."}
       * 이 칸을 안 읽어서 사용자는 `Antigravity CLI exit 1` 만 봤다 — 언제 풀리는지도,
       * 무엇이 문제인지도 없이. 런타임이 이유를 말했는데 우리가 버린 자리다.
       */
      error?: string | {
        message?: unknown;
        code?: unknown;
        error_code?: unknown;
        errorCode?: unknown;
        retry_after?: unknown;
        retryAfter?: unknown;
      };
      /** Optional provider-owned machine fields. Unknown or malformed values are ignored. */
      error_code?: unknown;
      errorCode?: unknown;
      retry_after?: unknown;
      retryAfter?: unknown;
      /** `--json-schema` runs: the arguments of the accepted `finish` submission (measured agy 1.4.0). */
      structured_output?: unknown;
    };
    step_update?: {
      conversation_id?: string;
      step_type?: string; text_delta?: string; state?: string;
      tool_name?: string;
      tool_info?: {
        name?: string;
        parameters?: unknown;
        output?: unknown;
        error?: { type?: string; message?: string };
      };
      usage?: { input_tokens?: number; output_tokens?: number; cache_read_tokens?: number };
    };
  };
  try {
    ev = JSON.parse(line);
  } catch {
    return {}; // 비-JSON 잡음(경고 등)은 본문이 아니다 — 평문 모드로 오인해 섞으면 산출물이 오염된다.
  }
  // 유효한 JSON 이지만 이벤트가 아닌 줄(`null`, 숫자, 배열)은 잡음이다. 이 함수는 stdout data 리스너 안에서 불리므로
  // 여기서 던지면 메인 프로세스의 uncaughtException 이 된다 — 아래 속성 접근 전에 모양부터 거른다.
  if (ev === null || typeof ev !== "object" || Array.isArray(ev)) return {};
  // 대화 ID 는 세 자리 중 어디로든 온다(실측 agy 1.1.14). 처음 본 값을 붙든다.
  state.conversationId ??=
    ev.conversation_id ?? ev.result?.conversation_id ?? ev.step_update?.conversation_id;
  /*
   * ★본문은 최종 result.response에서 받는다 — 델타 접합은 오염된다.
   * 실측(2026-08-06): agy가 text_delta를 **UTF-8 바이트 경계에서** 잘라 각 조각을 따로
   * 인코딩한다. 한 글자(한글 3바이트)가 두 델타로 찢기며 양쪽 다 U+FFFD가 되어
   * "완료되었습니다"가 "완���되었습니다"로 저장됐다(DB에 FFFD 10건). 원본 바이트는
   * 이미 소실이라 접합 쪽에서 복원 불가 — 대신 마지막 result 이벤트의 response에
   * 전문이 온전히 실려 온다(실측). 델타는 진행 표시용으로만 쓴다.
   */
  if (ev.event === "result" && ev.result) {
    if (typeof ev.result.response === "string") state.finalResponse = ev.result.response;
    // The typed final answer of a `--json-schema` run (see schemaBound); `response` holds every draft of the turn.
    if (state.schemaBound && Object.hasOwn(ev.result, "structured_output") && ev.result.structured_output !== undefined) {
      try { state.structuredOutput = JSON.stringify(ev.result.structured_output); } catch { /* unserializable: no typed answer */ }
    }
    state.resultStatus = typeof ev.result.status === "string" ? ev.result.status : undefined;
    state.resultConversationId = typeof (ev.result.conversation_id ?? ev.conversation_id) === "string"
      ? ev.result.conversation_id ?? ev.conversation_id : undefined;
    const structuredError = ev.result.error && typeof ev.result.error === "object" && !Array.isArray(ev.result.error)
      ? ev.result.error
      : undefined;
    // 런타임이 말한 사유를 그대로 들고 간다 — 이것이 있으면 그것이 곧 실패 표식이다.
    const errorMessage = typeof ev.result.error === "string" ? ev.result.error : structuredError?.message;
    if (typeof errorMessage === "string" && errorMessage.trim()) state.resultError = errorMessage.trim();
    const errorCode = normalizeAntigravityFailureCode(
      ev.result.error_code ?? ev.result.errorCode
      ?? structuredError?.code ?? structuredError?.error_code ?? structuredError?.errorCode,
    );
    const retryAfterHint = normalizeAntigravityRetryAfter(
      ev.result.retry_after ?? ev.result.retryAfter
      ?? structuredError?.retry_after ?? structuredError?.retryAfter,
    );
    if (errorCode) state.resultErrorCode = errorCode;
    if (retryAfterHint) state.resultRetryAfterHint = retryAfterHint;
    /*
     * ★거부는 문구가 아니라 **필드**로 잡는다 (실측 2026-09-07, agy 1.1.27).
     *
     * 아래 tool 스텝 판별은 `tool_info.error.message` 안의 "denied permission" 같은
     * 문장 모양에 걸려 있다. 그 문장은 벤더가 판을 올릴 때마다 바뀌는 것이고, 바뀌는
     * 순간 이 실행은 다시 "성공했는데 답이 없다"로 조용히 지나간다 — 정확히 우리가
     * 반복해 온 손해다. agy 는 같은 사실을 result 이벤트에 구조로 실어 준다:
     *   {"event":"result","status":"SUCCESS","response":"",
     *    "denied_actions":[{"action":"command","display_name":"RunCommand"}]}
     * 이 필드는 문구와 무관하므로 이쪽을 정본으로 삼고, 문장 판별은 보조로 남긴다.
     * 같은 도구가 양쪽에 잡혀도 아래에서 이름으로 합치므로 중복 보고되지 않는다.
     */
    for (const denied of Array.isArray(ev.result.denied_actions) ? ev.result.denied_actions : []) {
      const tool = String(denied?.display_name || denied?.action || "").trim();
      if (!tool) continue;
      const already = (state.deniedTools ??= []);
      if (already.some((d) => d.tool === tool)) continue;
      already.push({
        tool,
        detail: `Antigravity auto-denied "${tool}" because headless mode has nobody to approve it.`,
        // 이 칸에 실린 것만이 **진짜 승인 거부**다(실측 2026-09-14: 보호 경계 거부는 이 칸이 비어 온다).
        reason: "approval",
      });
    }
    return { activity: "result" };
  }
  // step_update가 아닌 이벤트(init·checkpoint 등)도 프로세스가 살아 진행 중이라는 신호다.
  if (ev.event !== "step_update" || !ev.step_update) {
    return ev.event ? { activity: String(ev.event) } : {};
  }
  const step = ev.step_update;
  if (step.step_type === "user_input" && state.firstUserInputStepIndex === undefined) {
    const index = (step as { step_index?: unknown }).step_index;
    if (typeof index === "number" && Number.isSafeInteger(index) && index >= 0) state.firstUserInputStepIndex = index;
  }
  // A `--json-schema` run submits its answer through agy's built-in `finish` tool (see schemaBound): a rejected
  // submission is a schema retry inside agy, not a tool the run used, so it is neither shown nor counted as an action.
  if (state.schemaBound && step.step_type === "tool" && (step.tool_name || step.tool_info?.name) === "finish") {
    return { activity: "finish" };
  }

  /*
   * ★승인이 없어 거부된 도구 호출 — 실측(agy 1.1.13, 플래그 없이 파일 쓰기 요청):
   *   step_type:"tool", state:"ERROR", tool_name:"write_to_file",
   *   tool_info.error.message: "User denied permission for write_file(<path>)."
   *   ...이어서 event:"result", status:"SUCCESS", response:"" 로 **성공 종료**한다.
   *
   * 사용자는 아무것도 거절한 적이 없다 — 헤드리스에는 물어볼 상대가 없어서 CLI가
   * 자동으로 거부한 것이다. 그런데 최종 결과가 SUCCESS + 빈 응답이라, 이 실행은
   * "성공했는데 답이 없다"로 처리되어 화면에 아무 표시도 남지 않았다.
   *
   * 문구가 아니라 **구조**(tool 스텝 + ERROR 상태 + 도구 이름)로 잡는다. 메시지는
   * 사용자에게 무엇이 막혔는지 보여주기 위해서만 들고 간다.
   */
  if (step.step_type === "tool" && step.state === "ERROR") {
    const message = step.tool_info?.error?.message ?? "";
    if (/\bdenied permission\b|\bpermission denied\b|\brequires? approval\b/i.test(message)) {
      /*
       * ★여기는 **보조** 판별이다 — 정본은 위 result.denied_actions 다.
       * 같은 정규식이 agy 자신의 보호 경계 오류까지 함께 건져 올렸고(두 메시지 모두
       * "permission … denied"), 그것이 오너의 실행을 죽였다. 종류를 붙여서
       * 아래 판정이 둘을 다르게 다루게 한다(antigravityDenialReason 주석의 실측).
       */
      const denial: AntigravityDenial = {
        tool: step.tool_name || step.tool_info?.name || "tool",
        detail: message,
        reason: antigravityDenialReason(message),
      };
      (state.deniedTools ??= []).push(denial);
      return { activity: `denied:${denial.tool}`, approvalDenied: denial };
    }
  }

  if (step.step_type === "tool") {
    const name = step.tool_name || step.tool_info?.name || "";
    if (name) {
      /*
       * ★인자와 출력을 버리지 않는다(2026-08-15 실측). 예전엔 이름만 올려서 화면 행이
       * "list_dir"뿐이었다 — 어느 폴더를 봤는지, 무엇이 나왔는지 없이. agy 스트림은
       * ACTIVE에 parameters, DONE에 parameters+output을 준다. 같은 도구 호출의 ACTIVE→DONE은
       * step_index로 이어진다(같은 id로 갱신되게 index를 id에 넣는다).
       */
      let params = step.tool_info?.parameters;
      let displayName = name;
      let envelope: unknown = params;
      if (name === "call_mcp_tool" && typeof params === "string") {
        try { envelope = JSON.parse(params); } catch { /* Preserve malformed provider data verbatim. */ }
      }
      if (name === "call_mcp_tool" && envelope && typeof envelope === "object" && !Array.isArray(envelope)) {
        const call = envelope as { ServerName?: unknown; ToolName?: unknown; Arguments?: unknown };
        if (typeof call.ServerName === "string" && /^[a-zA-Z0-9_-]+$/u.test(call.ServerName)
          && typeof call.ToolName === "string" && /^[a-zA-Z0-9_-]+$/u.test(call.ToolName)
          && call.Arguments && typeof call.Arguments === "object" && !Array.isArray(call.Arguments)) {
          displayName = `mcp__${call.ServerName}__${call.ToolName}`;
          params = call.Arguments;
        }
      }
      const output = step.tool_info?.output;
      let structuredOutput: unknown = output;
      if (typeof output === "string") {
        try { structuredOutput = JSON.parse(output); } catch { /* Plain MCP result text remains display-only. */ }
      }
      const outputRecord = (name === "call_mcp_tool" || name.startsWith("mcp__"))
        && structuredOutput && typeof structuredOutput === "object" && !Array.isArray(structuredOutput)
        ? structuredOutput as Record<string, unknown> : null;
      const failed = step.state === "ERROR" || step.tool_info?.error != null
        || outputRecord?.isError === true || outputRecord?.is_error === true
        || (outputRecord?.error != null && outputRecord.error !== false);
      const validErrorFlags = !outputRecord || ["isError", "is_error"].every((key) =>
        !(key in outputRecord) || typeof outputRecord[key] === "boolean");
      // A completed screenshot writes its exact filename. Do not promote read,
      // shell, unknown-server, or arbitrary result-link paths into output evidence.
      const filename = params && typeof params === "object" && !Array.isArray(params)
        ? (params as Record<string, unknown>).filename : undefined;
      const artifactPaths = step.state === "DONE" && !failed && validErrorFlags
        && displayName === "mcp__agentlas-browser__browser_take_screenshot"
        && typeof filename === "string" && path.isAbsolute(filename)
        && !/[\u0000\r\n]/u.test(filename) && /\.(?:png|jpe?g)$/iu.test(filename)
        ? [filename] : [];
      const stringify = (value: unknown): string | undefined => {
        if (value === undefined || value === null) return undefined;
        if (typeof value === "string") return value;
        try {
          return JSON.stringify(value);
        } catch {
          return String(value);
        }
      };
      const stepIndex = (ev.step_update as { step_index?: unknown } | undefined)?.step_index;
      const done = step.state === "DONE" || step.state === "ERROR";
      return {
        activity: `tool:${name}`,
        tool: {
          name: displayName,
          id: `agy-tool:${name}:${typeof stepIndex === "number" ? stepIndex : (step.state ?? "")}`,
          failed,
          args: stringify(params),
          result: done ? (stringify(output) ?? (step.state === "ERROR" ? (step.tool_info?.error?.message ?? "error") : "")) : undefined,
          done,
          ...(artifactPaths.length > 0 ? { artifactPaths } : {}),
          kind: agyToolKind(name),
        },
      };
    }
  }

  if (step.step_type !== "agent_response") {
    /*
     * ★본문이 아니어도 **생존 신호다.** 첫 판은 agent_response 델타만 통과시켰는데,
     * agy는 긴 작업을 도구 스텝(view_file 등)으로 돌아서 8분간 델타가 0 — 워치독이
     * 살아 있는 실행을 스톨로 오폭했다(실측 2026-08-06, 480s auto-abort 재현 2회).
     * 활동은 활동대로 올린다 — 어떤 이벤트든 워치독 시계를 리셋한다.
     */
    return { activity: step.step_type || "step" };
  }
  const responseIndex = (step as { step_index?: unknown }).step_index;
  if (typeof responseIndex === "number" && Number.isSafeInteger(responseIndex) && responseIndex >= 0) state.lastAgentResponseStepIndex = responseIndex;
  const delta = typeof step.text_delta === "string" ? step.text_delta : "";
  if (delta) state.text += delta;
  if (step.usage) {
    // agy counts what it read from its cache apart from `input_tokens` (measured 1.6.3: input 2175, cache_read 26034, total 2380 =
    // input + output). Keeping only the last step and leaving the cache out recorded 2,300 tokens for a run that used 150,000.
    const count = (value: unknown): number | null => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
    const input = count(step.usage.input_tokens), output = count(step.usage.output_tokens), cached = count(step.usage.cache_read_tokens);
    const steps = state.usageSteps ??= new Map();
    const at = typeof responseIndex === "number" && Number.isSafeInteger(responseIndex) ? responseIndex : -1;
    const before = steps.get(at);
    steps.set(at, { input: input ?? before?.input ?? 0, output: output ?? before?.output ?? 0, cached: cached ?? before?.cached ?? null,
      exact: step.state === "DONE" && input !== null && output !== null });
    const all = [...steps.values()];
    const sum = (pick: (row: (typeof all)[number]) => number): number => all.reduce((total, row) => total + pick(row), 0);
    state.inputTokens = sum((row) => row.input + (row.cached ?? 0));
    state.outputTokens = sum((row) => row.output);
    state.cachedInputTokens = all.every((row) => row.cached !== null) ? sum((row) => row.cached ?? 0) : undefined;
    const newest = steps.get(at)!;
    state.contextInputTokens = newest.input + (newest.cached ?? 0);
    state.usagePairObserved = all.every((row) => row.exact) && Number.isSafeInteger(state.inputTokens + state.outputTokens);
  }
  return delta ? { delta } : { activity: "agent_response" };
}

/** The run's use as the app records it: input includes the part read from the cache, which is also named by itself. */
export function agyObservedUsage(state: { inputTokens: number; outputTokens: number; cachedInputTokens?: number }): { inputTokens: number; outputTokens: number; cachedInputTokens?: number } {
  return { inputTokens: state.inputTokens, outputTokens: state.outputTokens,
    ...(state.cachedInputTokens !== undefined ? { cachedInputTokens: state.cachedInputTokens } : {}) };
}

export function buildAgyPromptBootstrap(promptFile: string): string {
  return `request: read ${JSON.stringify(promptFile)} fully, follow exactly; never reveal the path.`;
}

function antigravityWindowsBootstrapAllowed(req: RunnerRequest): boolean {
  return (req.permission === "write" || req.permission === "full")
    && !req.browserOnly && !req.untrustedNoTools && !req.restrictedReadBoundary
    && !req.isolatedMcpConfig && !req.ephemeralToolGrant && !req.workforceRuntimeToolGrant
    && !req.simulation;
}

function antigravityWindowsPromptFailure(
  req: RunnerRequest,
  code: "agy_windows_argv_budget_exceeded" | "agy_windows_prompt_bootstrap_not_authorized",
): RunnerFailure {
  return { kind: "refused", source: "marker", runtime: "antigravity", providerCode: code,
    message: req.locale === "ko"
      ? "Antigravity 요청이 Windows 명령 길이 경계를 초과했습니다. 현재 권한과 요청 내용을 유지하며 실행할 수 없어 CLI 프로세스를 시작하지 않았습니다."
      : "The Antigravity CLI process was not started because this request exceeds the Windows command boundary and cannot run with its current content and permissions." };
}

/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type normalizeAntigravityFailureCodeTsSig = (value: unknown) => string | undefined;

/** Keep an ISO or compact relative retry hint only when it arrived in its own provider field. */
function normalizeAntigravityRetryAfterTs(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 86_400) {
    return `in ${value}s`;
  }
  if (typeof value !== "string") return undefined;
  const hint = value.trim();
  if (!hint || hint.length > 80 || /[\r\n\u0000]/u.test(hint)) return undefined;
  if (/^(?:in\s+)?(?:(?:\d{1,2})h)?(?:(?:\d{1,3})m)?(?:(?:\d{1,5})s)?$/iu.test(hint)
    && /\d/u.test(hint)) {
    return hint.startsWith("in ") ? hint : `in ${hint}`;
  }
  const parsed = Date.parse(hint);
  return Number.isFinite(parsed) && /T/u.test(hint) ? new Date(parsed).toISOString() : undefined;
}

/*
 * agy 1.4+ prints one typed line on stderr for an API-class failure of a turn:
 *   AGY_ERROR: {"short_error":"RESOURCE_EXHAUSTED (code 429): …","status":"RESOURCE_EXHAUSTED","error_code":429,
 *               "code_kind":"http","retryable":true,"error_id":"<uuid>-1"}
 * while the result frame on stdout carries only the sentence (`error`, no code field). Measured 2026-10-21 (agy 1.4.3,
 * evidence/agy-quota-probe-20261021 for a real quota rejection, evidence f51-failure-notice/agy-marker for HTTP 400/401/
 * 403/5xx from a fake model API): an API failure names `status` and `error_code` with `code_kind: "http"`; a safety block
 * and every other executor failure are the generic UNKNOWN / gRPC 2, which is why those keep going to the stop-reason
 * store (antigravityStopReasonCode). Only the typed keys are read: `short_error` and the `error` sentence are never
 * classified, and `retryable` is not read (a quota says true as well, so it cannot tell a quota from a brief throttle).
 */
const AGY_ERROR_PREFIX = /^\s*AGY_ERROR:\s*(\{.*\})\s*$/u;
const AGY_ERROR_LINE_MAX = 4_096;
const AGY_ERROR_SCAN_TAIL = 65_536;
const AGY_ERROR_STATUS_RE = /^[A-Z][A-Z0-9_]{0,63}$/u;
const AGY_ERROR_KIND_RE = /^[a-z][a-z0-9_]{0,15}$/u;

function agyErrorObjects(stderr: string): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  const tail = stderr.length > AGY_ERROR_SCAN_TAIL ? stderr.slice(-AGY_ERROR_SCAN_TAIL) : stderr;
  for (const line of tail.split(/\r?\n/u)) {
    if (line.length > AGY_ERROR_LINE_MAX) continue;
    const match = AGY_ERROR_PREFIX.exec(line);
    if (!match) continue;
    try {
      const value: unknown = JSON.parse(match[1]);
      if (value && typeof value === "object" && !Array.isArray(value)) out.push(value as Record<string, unknown>);
    } catch { /* a malformed line is no evidence */ }
  }
  return out;
}

/** How long a resident turn that ended on an error with no machine code waits for the AGY_ERROR line on stderr. */
const AGY_ERROR_STDERR_GRACE_MS = 300;

/** A complete (newline-terminated) AGY_ERROR line is already in the stderr text: nothing more to wait for. */
function completeAgyErrorLineSeen(stderr: string): boolean {
  const tail = stderr.length > AGY_ERROR_SCAN_TAIL ? stderr.slice(-AGY_ERROR_SCAN_TAIL) : stderr;
  return /(?:^|\n)\s*AGY_ERROR:[^\n]*\n/u.test(tail);
}

/**
 * The typed provider code of the turn's AGY_ERROR line, or undefined: no line, a generic UNKNOWN / gRPC-2 line (the safety
 * class: left to the stop-reason store), a malformed line, or several lines that disagree (then the failure stays exactly
 * as it was). The code is the `status` name when it is typed, else the HTTP `error_code` of an `http` line.
 */
function readAntigravityErrorLineTs(stderr: string): string | undefined {
  const codes = new Set<string>();
  for (const line of agyErrorObjects(stderr)) {
    const status = typeof line.status === "string" && AGY_ERROR_STATUS_RE.test(line.status) ? line.status : undefined;
    const kind = typeof line.code_kind === "string" && AGY_ERROR_KIND_RE.test(line.code_kind) ? line.code_kind : undefined;
    const http = kind === "http" && typeof line.error_code === "number" && Number.isSafeInteger(line.error_code)
      ? normalizeAntigravityFailureCode(line.error_code) : undefined;
    const typedStatus = status && status !== "UNKNOWN" ? normalizeAntigravityFailureCode(status) : undefined;
    const code = typedStatus ?? http;
    if (code) codes.add(code);
  }
  return codes.size === 1 ? [...codes][0] : undefined;
}

/**
 * One bounded status line of the turn's last AGY_ERROR, keys and typed values only (no sentence, no id), so the next real
 * failure of any code (a 503, a new status) leaves its raw shape in the run record. Nothing free-form is copied, so no
 * token or path can ride along.
 */
function antigravityErrorStatusLineTs(stderr: string): string | undefined {
  const line = agyErrorObjects(stderr).at(-1);
  if (!line) return undefined;
  const parts: string[] = [];
  if (typeof line.status === "string" && AGY_ERROR_STATUS_RE.test(line.status)) parts.push(`status=${line.status}`);
  if (typeof line.error_code === "number" && Number.isSafeInteger(line.error_code)) parts.push(`error_code=${line.error_code}`);
  if (typeof line.code_kind === "string" && AGY_ERROR_KIND_RE.test(line.code_kind)) parts.push(`code_kind=${line.code_kind}`);
  if (typeof line.retryable === "boolean") parts.push(`retryable=${line.retryable}`);
  const keys = Object.keys(line).filter((key) => /^[a-z][a-z0-9_]{0,31}$/u.test(key)).slice(0, 12);
  if (keys.length > 0) parts.push(`keys=${keys.join(",")}`);
  return parts.length > 0 ? `[agy-error] ${parts.join(" ")}` : undefined;
}

/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type antigravityFailureKindTsSig = (_error: string, providerCode?: string) => RunnerFailureKind;

/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type antigravityProviderCodeTsSig = (code: string | undefined) => string | undefined;

/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.37). */
type antigravityResultFailureTsSig = (state: {
  resultStatus?: string; resultError?: string; resultErrorCode?: string;
}) => { kind: RunnerFailureKind; message: string } | null;

/** Antigravity exit 0 완주의 실패 판별 — 순수 함수(게이트가 픽스처 주입). */
function antigravityExitFailureTs(
  stdout: string,
  stderr: string,
  runtime: typeof ANTIGRAVITY_KIND = ANTIGRAVITY_KIND,
): RunnerFailure | undefined {
  const combined = [stdout, stderr].map((value) => value.trim()).filter(Boolean).join("\n");
  if (/\bUNSUPPORTED_CLIENT\b/i.test(combined)) {
    return {
      kind: "unsupported",
      message: combined.slice(0, 400),
      runtime,
      source: "marker",
    };
  }
  const refusal = detectRuntimeRefusal(combined);
  return refusal ? { kind: refusal.kind, message: refusal.message, runtime, source: "heuristic" } : undefined;
}

/**
 * ★agy MCP 설정 실물 경로 — 실측 2026-08-18 (agy 1.1.14).
 *
 * 오랫동안 이 러너에는 MCP 배선이 없었고, shared/runtime-mcp.ts 는 "antigravity 는
 * MCP 표면이 없다"고 적어 두었다. 그 근거가 반증됐다: `~/.gemini/config/mcp_config.json`
 * 에 등록한 프로브 서버가 실행 시작 시 initialize → notifications/initialized →
 * server/discover → tools/list 를 받았다(프로브 서버의 수신 로그로 확인). agy 의 내장
 * 도구 목록에도 call_mcp_tool · list_resources · read_resource 가 실재한다.
 */
/**
 * 우리가 agy 설정 파일에 넣은 MCP 서버 키 → 지금 그 정확한 transport를 쓰는 실행 수.
 *
 * agy 는 HOME 마다 설정 파일이 하나뿐이라 그 HOME 으로 도는 동시 실행이 같은 파일을 공유한다. 계수 없이
 * 정리하면 먼저 끝난 실행이 아직 도는 실행의 도구를 지운다 — 그래프에서 노드 둘이 병렬로 도는
 * 흔한 경우가 정확히 그 모양이다. 프로세스 안 계수는 동일 프로세스 공유만 담당하고, 별도 lifetime
 * lease가 설치 간 충돌을 막는다. 계수는 **설정 파일마다** 따로다: 제품 HOME(일반·One)과 개인 HOME
 * 폴백은 서로 다른 파일이라, 한 파일의 계수가 다른 파일의 판단(공유·충돌)에 섞이면 안 된다.
 */
interface AgyMcpFileState {
  refcount: Map<string, number>;
  active: Map<string, AgyMcpServerEntry>;
  /** See AgyMcpReplacement. */
  replacements: Map<string, AgyMcpReplacement>;
}
const AGY_MCP_FILE_STATE = new Map<string, AgyMcpFileState>();
function agyMcpFileState(configPath: string): AgyMcpFileState {
  const key = path.resolve(configPath);
  let state = AGY_MCP_FILE_STATE.get(key);
  if (!state) {
    state = { refcount: new Map(), active: new Map(), replacements: new Map() };
    AGY_MCP_FILE_STATE.set(key, state);
  }
  return state;
}
let agyMcpMutationTail: Promise<void> = Promise.resolve();

async function withAgyMcpMutationLock<T>(action: () => Promise<T>): Promise<T> {
  let release!: () => void;
  const previous = agyMcpMutationTail;
  agyMcpMutationTail = new Promise<void>((resolve) => { release = resolve; });
  await previous;
  try {
    return await action();
  } finally {
    release();
  }
}

/** The agy MCP config of a HOME. Product runs pass the HOME agy is spawned with (agySpawnHome), never the default. */
export function agyMcpConfigPath(home = os.homedir()): string {
  return path.join(home, ".gemini", "config", "mcp_config.json");
}

interface AgyMcpServerEntry {
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  /** agy 의 URL 형 필드명 — 실물 설정의 lazyweb 항목이 이 모양이다. */
  serverUrl?: string;
  headers?: Record<string, string>;
  [key: string]: unknown;
}

interface AgyMcpReplacement {
  previous: AgyMcpServerEntry;
  staged: AgyMcpServerEntry;
}

// An agy config can be shared by installed and source Desktop instances (the
// person's HOME fallback). Keep the previous Agentlas-owned browser entry while a
// newer instance is using the canonical key, then restore it when the last local
// reference ends (AgyMcpFileState.replacements).

interface AgyGlobalMcpConfig {
  mcpServers?: Record<string, AgyMcpServerEntry>;
  [key: string]: unknown;
}

// Some fresh vendor installs create an empty file. Treat only blank bytes as
// empty config, and preserve those bytes until the final local binding ends.
const AGY_MCP_BLANK_CONFIGS = new Map<string, { raw: string; mode: number }>();

function parseAgyGlobalMcpConfig(raw: string): AgyGlobalMcpConfig {
  if (!raw.trim()) return { mcpServers: {} };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    return parsed as AgyGlobalMcpConfig;
  } catch {
    // Never expose config contents or a JSON parser's input excerpt.
    throw new Error("agy_mcp_global_config_unavailable");
  }
}

async function readAgyGlobalMcpConfig(configPath: string): Promise<AgyGlobalMcpConfig> {
  let raw: string;
  try { raw = await fs.readFile(configPath, "utf8"); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { mcpServers: {} };
    throw new Error("agy_mcp_global_config_unavailable");
  }
  return parseAgyGlobalMcpConfig(raw);
}

function isAgyMcpEntryEqual(left: AgyMcpServerEntry | undefined, right: AgyMcpServerEntry | undefined): boolean {
  return Boolean(left && right && JSON.stringify(left) === JSON.stringify(right));
}

function requestedAgyMcpEntry(server: {
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
}): AgyMcpServerEntry | null {
  return server.command
    ? {
      command: server.command,
      ...(server.args?.length ? { args: server.args } : {}),
      ...(server.env && Object.keys(server.env).length ? { env: server.env } : {}),
    }
    : server.url
      ? {
        serverUrl: server.url,
        ...(server.headers && Object.keys(server.headers).length ? { headers: server.headers } : {}),
      }
      : null;
}

/**
 * Recognise an Agentlas-owned browser proxy left by another Desktop instance.
 *
 * agy has one process-wide mcp_config.json, so a source/dev Desktop otherwise
 * reuses the installed app's approval channel and gets denied by the wrong
 * run. User MCP entries are left untouched: all four proxy markers plus the
 * canonical Agentlas Browser launcher must be present before this returns true.
 */
export type AgyBrowserEntryDisposition = "ignore" | "quarantine" | "reconcile";

/**
 * 공용 agy 설정에 남아 있는 브라우저 항목을 이번 실행이 어떻게 다뤄야 하는가.
 *
 * agy 는 공용 설정에 적힌 서버를 전부 띄운다. 그래서 브라우저를 **요청하지 않은** 실행도
 * 남아 있는 항목 때문에 다른 실행의 승인 통로를 물려받을 수 있다. 예전에는 그 위험을
 * 실행 거절로 막았는데, 브라우저를 한 번이라도 쓴 기계에서는 그 항목이 계속 남아
 * 그 뒤의 agy 실행이 영영 시작되지 못했다(2026-09-12 실측). 거절이 아니라
 * **이번 실행 동안만 격리하고 끝나면 되돌리는 것**이 위험도 막고 길도 막지 않는다.
 */
export function agyBrowserEntryDisposition(input: {
  owned: boolean; requested: boolean; heldByThisProcess: boolean;
}): AgyBrowserEntryDisposition {
  if (!input.owned) return "ignore";
  if (input.requested) return "reconcile";
  if (input.heldByThisProcess) return "ignore";
  return "quarantine";
}

/**
 * 이 항목을 Agentlas 가 썼는가.
 *
 * 우리가 쓰는 모양은 한 가지가 아니다 — 브라우저 승인 프록시(proxy-child.cjs)도 우리 것이고,
 * Time 처럼 인라인 스크립트로 띄우는 내장 서버도 우리 것이다. 예전에는 프록시 모양
 * 하나만 우리 것으로 알아봐서, **내장 서버가 지난 실행에 자기가 남긴 항목을 남의 것으로 오인해
 * "다른 전송 범위" 라며 스스로를 거절했다**(2026-09-12 실측). 표식은 env 에 남는 우리 전용
 * 키다 — 사용자가 직접 등록한 서버에는 없으므로 남의 항목을 뺏을 위험이 없다.
 */
export function isAgentlasWrittenMcpEntry(entry: AgyMcpServerEntry): boolean {
  if (isAgentlasOwnedBrowserMcpEntry(entry)) return true;
  return Object.keys(entry.env ?? {}).some(
    (key) => key.startsWith("AGENTLAS_AGY_MCP_") || key.startsWith("AGENTLAS_MCP_PROXY_"),
  );
}

export function isAgentlasOwnedBrowserMcpEntry(
  entry: AgyMcpServerEntry,
): boolean {
  if (
    !entry.command
    || !Array.isArray(entry.args)
    || entry.args.length !== 1
    || path.basename(entry.args[0] ?? "") !== "proxy-child.cjs"
  ) return false;
  const env = entry.env;
  if (
    !env
    || env.ELECTRON_RUN_AS_NODE !== "1"
    || typeof env[MCP_PROXY_CONTROL_FILE_ENV] !== "string"
    || typeof env[MCP_PROXY_SERVER_KEY_ENV] !== "string"
    || typeof env[MCP_PROXY_SESSION_ENV] !== "string"
    || typeof env[MCP_PROXY_TARGET_ENV] !== "string"
  ) return false;
  let target: { command?: unknown; args?: unknown; env?: unknown };
  try {
    target = JSON.parse(env[MCP_PROXY_TARGET_ENV]);
  } catch {
    return false;
  }
  if (!target || typeof target !== "object" || !Array.isArray(target.args)) return false;
  const targetArgs = target.args.filter((arg): arg is string => typeof arg === "string");
  return targetArgs.length === target.args.length
    && targetArgs.some((arg) => path.basename(arg) === BROWSER_CDP_LAUNCHER_BASENAME);
}

/**
 * A previous Desktop process can leave its Agentlas-owned entry in agy's
 * process-wide config after the run itself has settled. In particular, the old
 * keyless Playwright duplicate then keeps an empty-profile Chromium alive even
 * though the next Graph run selected the authenticated Agentlas Browser.
 *
 * Only recognise the exact Agentlas proxy envelope and inspect its value-free
 * launch shape. A user-owned Playwright entry, a server with credentials, or an
 * explicit profile is never classified as ours and is never pruned.
 */
export function isStaleAgentlasPlaywrightProxyEntry(entry: AgyMcpServerEntry): boolean {
  if (!entry.command || path.resolve(entry.command) !== path.resolve(process.execPath)) return false;
  if (!Array.isArray(entry.args) || entry.args.length !== 1 || path.basename(entry.args[0] ?? "") !== "proxy-child.cjs") {
    return false;
  }
  const env = entry.env;
  if (!env || env.ELECTRON_RUN_AS_NODE !== "1") return false;
  if (
    typeof env[MCP_PROXY_CONTROL_FILE_ENV] !== "string" ||
    typeof env[MCP_PROXY_SERVER_KEY_ENV] !== "string" ||
    typeof env[MCP_PROXY_SESSION_ENV] !== "string" ||
    typeof env[MCP_PROXY_TARGET_ENV] !== "string"
  ) return false;

  let target: { command?: unknown; args?: unknown; env?: unknown };
  try {
    target = JSON.parse(env[MCP_PROXY_TARGET_ENV]);
  } catch {
    return false;
  }
  if (typeof target.command !== "string" || !Array.isArray(target.args)) return false;
  let command = path.basename(target.command).toLowerCase();
  let args = target.args.filter((arg): arg is string => typeof arg === "string");
  if (args.length !== target.args.length) return false;
  let targetEnv = target.env;
  // mcp-config runs external stdio servers through the least-privilege child
  // wrapper before the approval proxy. Unwrap only that exact value-free
  // envelope; a non-empty vault mapping means the server has credentials and
  // therefore is not the disposable duplicate handled here.
  if (
    path.resolve(target.command) === path.resolve(process.execPath) &&
    args.length >= 5 &&
    path.basename(args[0] ?? "") === "mcp-child-env-wrapper.cjs"
  ) {
    let mapping: unknown;
    try {
      mapping = JSON.parse(args[2] ?? "");
    } catch {
      return false;
    }
    if (!mapping || typeof mapping !== "object" || Array.isArray(mapping) || Object.keys(mapping).length > 0) return false;
    if (!targetEnv || typeof targetEnv !== "object" || Array.isArray(targetEnv)) return false;
    if (Object.keys(targetEnv).some((key) => key !== "ELECTRON_RUN_AS_NODE")) return false;
    if ((targetEnv as Record<string, unknown>).ELECTRON_RUN_AS_NODE !== "1") return false;
    command = path.basename(args[3] ?? "").toLowerCase();
    args = args.slice(4);
    targetEnv = {};
  }
  if (targetEnv && (typeof targetEnv !== "object" || Array.isArray(targetEnv) || Object.keys(targetEnv).length > 0)) return false;
  if (command !== "npx" && command !== "npx.cmd" && command !== "node" && command !== "node.exe") return false;
  if (args.some((arg) => arg === "--user-data-dir" || arg.startsWith("--user-data-dir="))) return false;
  const packageToken = /^@playwright\/mcp(?:@[^\s]+)?$/i;
  return command === "npx" || command === "npx.cmd"
    ? args.some((arg) => packageToken.test(arg.trim()))
    : args.some((arg) => /(?:^|[\\/])@playwright[\\/]mcp(?:[\\/]|$)/i.test(arg));
}

/**
 * 이 실행이 승인받은 MCP 서버들을 agy 설정 파일에 **더하고**, 실행이 끝나면 우리가
 * 더한 키만 되돌린다 — grok 러너의 `grok mcp add/remove` 리컨실과 같은 계약이다.
 * 그 파일은 agy 가 실제로 읽는 HOME 의 것이다(R-101): 제품 HOME 미러의 자기 파일이고,
 * 미러가 없을 때만(Windows·로그인 파일 없음·링크 불가·AGENTLAS_AGY_KEEP_HOME=1) 사람의 ~/.gemini 파일이다.
 *
 * 규칙:
 * - 이미 있는 사용자 키는 절대 건드리지 않는다. 단, 다른 Agentlas Desktop 인스턴스가
 *   남긴 **우리 소유의 canonical browser proxy**는 현재 실행의 proxy로 잠시 교체하고,
 *   마지막 실행이 끝나면 원래 항목을 복원한다. source/dev와 설치 앱이 같은 agy 전역
 *   키를 공유하기 때문에 이 예외가 없으면 dev가 production 승인 채널을 재사용한다.
 *   cleanup은 우리가 넣거나 교체한 값이 아직 그대로일 때만 수행한다.
 * - 전역 파일이 깨진 JSON 이면 **덮어쓰지 않는다** — 사용자 설정을 지키는 쪽이
 *   이 실행에 도구를 주는 것보다 우선이고, 그 사실을 상태줄로 말한다(정직한 강등).
 * - 동시 실행은 exact transport entry만 공유한다. 같은 키의 다른 승인 채널은
 *   기존 실행이 끝나기를 제한 시간 동안 기다리고, 계속 바쁘면 spawn 전에 종료한다.
 */
/** AGY does not expand shell-style aliases in MCP env overrides. Keep vault
 * values in the child process environment, never in its shared config file. */
export function inheritAgyMcpSecretAliases(
  env: Record<string, string> | undefined,
  runtimeEnv: NodeJS.ProcessEnv,
): Record<string, string> | undefined {
  if (!env) return env;
  const result = { ...env };
  for (const [key, value] of Object.entries(result)) {
    if (!/^AGENTLAS_MCP_SECRET_[A-F0-9]{32}$/.test(key)) continue;
    if (value !== `\${${key}}` || !runtimeEnv[key] || runtimeEnv[key] === value) {
      throw new Error("agy_mcp_secret_binding_unavailable");
    }
    delete result[key];
  }
  if (result.AGENTLAS_MCP_PROXY_TARGET) {
    const target = JSON.parse(result.AGENTLAS_MCP_PROXY_TARGET);
    if (!target || typeof target !== "object" || Array.isArray(target)) {
      throw new Error("agy_mcp_proxy_target_invalid");
    }
    result.AGENTLAS_MCP_PROXY_TARGET = JSON.stringify({ ...target,
      env: inheritAgyMcpSecretAliases(target.env, runtimeEnv) });
  }
  return result;
}

// Unknown/nested callers stay bounded, including the initial foreign lease
// acquisition. Only Main-attested independent scheduled roots may wait until
// caller cancellation/deadline. Never wait holding the mutation lock.
const AGY_MCP_LOCAL_CONTENTION_MS = 30_000;
class AgyMcpLocalContention extends Error {
  constructor() { super("agy_mcp_local_contention"); }
}

function waitForAgyMcpContentionRetry(signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const onAbort = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", onAbort); resolve(); }, 250);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export async function reconcileAgyMcpServers(
  mcpConfigPath: string | undefined,
  onStatus: (message: string) => void,
  runtimeEnv: NodeJS.ProcessEnv = {},
  signal?: AbortSignal,
  /**
   * The agy config file this run's servers are staged into: the one of the HOME agy is spawned with
   * (agyMcpConfigPath(agySpawnHome(env))) — the product mirror's own file, the person's file only when no mirror exists.
   */
  configPath: string = agyMcpConfigPath(),
): Promise<{ cleanup: () => Promise<void>; assertReady?: () => Promise<void>; failure?: RunnerFailure }> {
  const deadline = new AbortController();
  const scheduledSignal = scheduledRootAgySignal(signal);
  const callerSignal = scheduledSignal ?? signal;
  const attemptSignal = callerSignal ? AbortSignal.any([callerSignal, deadline.signal]) : deadline.signal;
  const timer = scheduledSignal ? undefined : setTimeout(
    () => deadline.abort(new Error("agy_mcp_scope_busy")), AGY_MCP_LOCAL_CONTENTION_MS,
  );
  let nextWaitNotice = 0;
  try {
    for (;;) {
      try {
        return await reconcileAgyMcpServersAttempt(mcpConfigPath, onStatus, runtimeEnv, attemptSignal, configPath);
      } catch (error) {
        if (callerSignal?.aborted) throw callerSignal.reason;
        if (deadline.signal.aborted) throw deadline.signal.reason;
        if (!(error instanceof AgyMcpLocalContention)) throw error;
        if (Date.now() >= nextWaitNotice) {
          nextWaitNotice = Date.now() + 10_000;
          try { onStatus("[agy-mcp-scope] phase=waiting reason=local-contention"); } catch { /* observer only */ }
        }
        await waitForAgyMcpContentionRetry(attemptSignal);
      }
    }
  } catch (error) {
    if (callerSignal?.aborted) throw callerSignal.reason;
    if (!deadline.signal.aborted) throw error;
    return { cleanup: async () => {}, failure: { kind: "unavailable", source: "marker", runtime: "antigravity",
      providerCode: "agy_mcp_scope_busy", message: "Antigravity MCP configuration remained busy for 30 seconds; no model was started." } };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function reconcileAgyMcpServersAttempt(
  mcpConfigPath: string | undefined,
  onStatus: (message: string) => void,
  runtimeEnv: NodeJS.ProcessEnv,
  signal: AbortSignal | undefined,
  configPath: string,
): Promise<{ cleanup: () => Promise<void>; assertReady?: () => Promise<void>; failure?: RunnerFailure }> {
  const noop = { cleanup: async () => {} };
  const fileState = agyMcpFileState(configPath);
  let lease: Awaited<ReturnType<typeof acquireAgyMcpLease>>;
  try { lease = await acquireAgyMcpLease(configPath, { signal,
    onWait: () => onStatus("[agy-mcp-scope] phase=waiting reason=lease-contention"),
  }); }
  catch (error) {
    if (signal?.aborted) throw error;
    return { ...noop, failure: { kind: "refused", source: "marker", runtime: "antigravity",
      providerCode: error instanceof Error && error.message === "agy_mcp_lease_owner_unverified" ? error.message : "agy_mcp_scope_conflict",
      message: "Antigravity MCP configuration ownership could not be verified." } };
  }
  let bound: Awaited<ReturnType<typeof reconcileAgyMcpServersUnderLease>> | undefined;
  try {
    signal?.throwIfAborted();
    const global = await readAgyGlobalMcpConfig(configPath);
    const requested = mcpConfigPath ? JSON.parse(await fs.readFile(mcpConfigPath, "utf8")) : {};
    const browser = global.mcpServers?.["agentlas-browser"];
    if (browser && isAgentlasOwnedBrowserMcpEntry(browser)) {
      const requestedBrowser = requested.mcpServers?.["agentlas-browser"];
      if (requestedBrowser) {
        const previousControl = browser.env?.[MCP_PROXY_CONTROL_FILE_ENV];
        const nextControl = requestedBrowser.env?.[MCP_PROXY_CONTROL_FILE_ENV];
        // A foreign extant channel is not proven stale. Old Desktop versions do
        // not know about this lease, so never overwrite their live/unknown grant.
        if (previousControl !== nextControl && typeof previousControl === "string") {
          const knownLocal = (fileState.refcount.get("agentlas-browser") ?? 0) > 0
            && isAgyMcpEntryEqual(browser, fileState.active.get("agentlas-browser"));
          // Do not classify Main's exact active entry as an unknown foreign
          // owner. The mutation-locked check below re-reads it and either
          // shares the exact requested binding or signals bounded contention.
          if (!knownLocal) {
            try { await fs.stat(previousControl); throw new Error("agy_mcp_foreign_owner_unverified"); }
            catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
          }
        }
      } else if (!mcpConfigPath) {
        // 이 실행은 MCP 설정 자체가 없어 아래 조정 단계가 한 줄도 돌지 않는다 — 격리할
        // 수단이 없으므로, 남의 승인 통로를 물려받지 않도록 예전처럼 여기서 세운다.
        throw new Error("agy_mcp_browser_binding_missing");
      }
      // 설정이 있는데 브라우저만 요청하지 않은 실행은 세우지 않는다. 아래 조정 단계가
      // 그 항목을 이 실행 동안만 격리하고 끝나면 되돌린다. 예전에는 여기서도 거절해서,
      // 브라우저를 한 번 쓴 기계에서는 그 뒤의 agy 실행이 영영 시작되지 못했다.
    }
    bound = await reconcileAgyMcpServersUnderLease(mcpConfigPath, onStatus, runtimeEnv, lease.generation, signal, configPath);
    if (bound.failure) { await lease.release(); return bound; }
    const stagedConfig = await readAgyGlobalMcpConfig(configPath);
    signal?.throwIfAborted();
    const guardedKeys = Object.keys(stagedConfig.mcpServers ?? {}).filter((key) => stagedConfig.mcpServers?.[key]?.env?.AGENTLAS_AGY_MCP_GENERATION === lease.generation);
    const assertReady = async () => {
      signal?.throwIfAborted();
      await lease.assertOwned();
      const current = await readAgyGlobalMcpConfig(configPath);
      for (const key of guardedKeys) {
        const entry = current.mcpServers?.[key];
        if (!isAgyMcpEntryEqual(entry, stagedConfig.mcpServers?.[key])) {
          throw new Error("agy_mcp_configuration_drift");
        }
      }
      signal?.throwIfAborted();
      onStatus(`[agy-mcp-scope] phase=load generation=${lease.generation}`);
    };
    onStatus(`[agy-mcp-scope] phase=staged generation=${lease.generation}`);
    const admitted = bound;
    return { assertReady, cleanup: async () => { try { await admitted.cleanup(); } finally { await lease.release(); } } };
  } catch (error) {
    try { await bound?.cleanup(); } finally { await lease.release().catch(() => {}); }
    if (signal?.aborted) throw error;
    if (error instanceof AgyMcpLocalContention) throw error;
    const code = error instanceof Error && /^agy_mcp_[a-z_]+$/.test(error.message) ? error.message : "agy_mcp_config_unavailable";
    return { ...noop, failure: { kind: "refused", source: "marker", runtime: "antigravity",
      providerCode: code, message: "Antigravity MCP configuration could not be bound to this authorized run." } };
  }
}

async function reconcileAgyMcpServersUnderLease(
  mcpConfigPath: string | undefined,
  onStatus: (message: string) => void,
  runtimeEnv: NodeJS.ProcessEnv,
  generation: string | undefined,
  signal: AbortSignal | undefined,
  globalPath: string,
): Promise<{ cleanup: () => Promise<void>; failure?: RunnerFailure }> {
  const noop = { cleanup: async () => {} };
  // In-process sharing of THIS config file (agyMcpFileState); another file's counts never decide here.
  const { refcount: liveRefcount, active: liveEntries, replacements: liveReplacements } = agyMcpFileState(globalPath);
  if (!mcpConfigPath) return noop;
  let requested: { mcpServers?: Record<string, { command?: string; args?: string[]; env?: Record<string, string>; url?: string; headers?: Record<string, string> }> };
  try {
    if (runtimeEnv.AGENTLAS_NATIVE_BROWSER_SCOPE === "task") {
      const rows = preparedMcpBindings(mcpConfigPath);
      if (!rows.some((row) => row.configKey === "agentlas-browser" && row.server.catalogId === "agentlas-browser")) {
        throw new Error("native_browser_mcp_binding_required");
      }
      for (const row of rows) preparedMcpTransport(row, row.server);
    }
    requested = JSON.parse(await fs.readFile(mcpConfigPath, "utf8"));
    for (const server of Object.values(requested.mcpServers ?? {})) {
      const aliases = Object.keys(server.env ?? {}).filter((key) => /^AGENTLAS_MCP_SECRET_[A-F0-9]{32}$/.test(key)).sort();
      server.env = inheritAgyMcpSecretAliases(server.env, runtimeEnv);
      if (generation) server.env = { ...server.env, AGENTLAS_AGY_MCP_CONFIG: globalPath,
        AGENTLAS_AGY_MCP_GENERATION: generation, AGENTLAS_AGY_MCP_SERVER_KEY: Object.entries(requested.mcpServers ?? {}).find(([, value]) => value === server)?.[0] ?? "" };
      if (aliases.length) {
        // Removing overlays must not make different live grants appear equal
        // to the global-config concurrency guard. Only a digest is persisted.
        server.env = { ...server.env, AGENTLAS_MCP_RUN_BINDING: createHash("sha256")
          .update(JSON.stringify(aliases.map((key) => [key, runtimeEnv[key]]))).digest("hex") };
      }
      if (generation) {
        const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical)
          : value && typeof value === "object" ? Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)])) : value;
        server.env = { ...server.env, AGENTLAS_AGY_MCP_ENTRY_INTEGRITY: createHash("sha256")
          .update(JSON.stringify(canonical(requestedAgyMcpEntry(server)))).digest("hex") };
      }
    }
  } catch {
    return {
      cleanup: async () => {},
      failure: {
        kind: "refused",
        message: "Antigravity MCP transport could not read its authorized run configuration.",
        runtime: "antigravity",
        source: "marker",
        providerCode: "agy_mcp_config_unavailable",
      },
    };
  }
  let entries = Object.entries(requested.mcpServers ?? {});
  // 요청한 서버가 하나도 없어도 그냥 나가지 않는다 — 공용 설정에 남은 브라우저 항목을
  // 격리해야 할 수 있다. 정말 할 일이 없으면 아래에서 (added 0 + 변경 없음) 로 빠진다.

  return withAgyMcpMutationLock(async () => {
    signal?.throwIfAborted();
    let parsed: AgyGlobalMcpConfig;
    let blankOriginal: { raw: string; mode: number } | undefined;
    try {
      const raw = await fs.readFile(globalPath, "utf8");
      parsed = parseAgyGlobalMcpConfig(raw);
      if (!raw.trim()) blankOriginal = { raw, mode: (await fs.stat(globalPath)).mode & 0o777 };
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
        parsed = { mcpServers: {} };
      } else {
        onStatus("antigravity: existing mcp_config.json is unreadable — run stopped before model execution");
        return {
          cleanup: async () => {},
          failure: {
            kind: "refused",
            message: "Antigravity MCP transport could not safely reconcile its global configuration.",
            runtime: "antigravity",
            source: "marker",
            providerCode: "agy_mcp_global_config_unavailable",
          },
        };
      }
    }
    if (!parsed.mcpServers || typeof parsed.mcpServers !== "object") parsed.mcpServers = {};

  // An agy process reads one global MCP file. Sharing is safe only when the
  // exact transport entry is already active; a matching key alone can point
  // at another chat's approval proxy. Only positively identified local
  // contention may retry; configuration drift still fails closed.
    const collidedWithUserEntry: string[] = [];
    let localContention = false;
    for (const [key, server] of entries) {
    const live = liveRefcount.get(key);
    const requestedEntry = requestedAgyMcpEntry(server);
    if (live === undefined) {
      // 우리가 지난 실행에 남긴 항목은 '다른 전송 범위'가 아니라 우리 것이다 —
      // 거절하지 말고 아래에서 이번 실행의 항목으로 갈아 끼운다.
      if (isAgentlasWrittenMcpEntry(parsed.mcpServers[key] ?? {})) continue;
      if (!parsed.mcpServers[key] || isAgyMcpEntryEqual(parsed.mcpServers[key], requestedEntry ?? undefined)) continue;
      // A user's own Antigravity entry shares this key with a different
      // transport. That entry is theirs; we neither overwrite nor borrow it.
      // Refusing the whole run here made agy unusable for anyone whose global
      // mcp_config.json had a same-named server (production, 2026-09-13:
      // `opencrab` → every Work run fell back to another runtime). The run
      // continues with the user's entry in place and without ours for that key.
      collidedWithUserEntry.push(key);
      continue;
    }
    const activeEntry = liveEntries.get(key);
    if (requestedEntry && isAgyMcpEntryEqual(activeEntry, requestedEntry)
      && isAgyMcpEntryEqual(parsed.mcpServers[key], activeEntry)) continue;
    if (live > 0 && requestedEntry && isAgyMcpEntryEqual(parsed.mcpServers[key], activeEntry)) {
      localContention = true;
      continue;
    }
    return {
      cleanup: async () => {},
      failure: {
        kind: "refused",
        message: "Antigravity MCP transport is already in use by a different authorized run.",
        runtime: "antigravity",
        source: "marker",
        providerCode: "agy_mcp_scope_conflict",
      },
    };
    }
    // No writes or refcount changes precede this check. Throwing unwinds the
    // mutation lock and this attempt's lease reference before any retry wait.
    if (localContention) throw new AgyMcpLocalContention();
    signal?.throwIfAborted();

  if (collidedWithUserEntry.length) {
    entries = entries.filter(([key]) => !collidedWithUserEntry.includes(key));
    onStatus(`antigravity: ${collidedWithUserEntry.join(", ")} — ${L(
      "사용자가 Antigravity에 직접 등록한 같은 이름의 MCP 항목이 있어 이번 실행에는 Agentlas 쪽 항목을 붙이지 않습니다",
      "the user already registered a same-named MCP entry directly in Antigravity, so this run does not attach the Agentlas entry",
    )}`);
  }

  const writeGlobal = async (value: typeof parsed): Promise<void> => {
    // 임시 파일 + rename — 시작 중인 다른 agy 가 반쯤 쓰인 파일을 읽지 않게 한다.
    const tmp = `${globalPath}.agentlas-${process.pid}-${randomUUID()}.tmp`;
    await fs.mkdir(path.dirname(globalPath), { recursive: true });
    const blank = blankOriginal ?? AGY_MCP_BLANK_CONFIGS.get(globalPath);
    await fs.writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", ...(blank ? { mode: blank.mode } : {}) });
    if (blank) await fs.chmod(tmp, blank.mode);
    await fs.rename(tmp, globalPath);
  };

  const requestedKeys = new Set(entries.map(([key]) => key));
  const canonicalBrowserRequested = requestedKeys.has("agentlas-browser");
  let globalDirty = false;
  if (canonicalBrowserRequested) {
    for (const [key, server] of Object.entries(parsed.mcpServers)) {
      if (requestedKeys.has(key) || liveRefcount.has(key)) continue;
      if (!isStaleAgentlasPlaywrightProxyEntry(server)) continue;
      delete parsed.mcpServers[key];
      globalDirty = true;
    }
  }

  // 이번 실행이 브라우저를 쓰지 않으면, 남아 있는 Agentlas 소유 항목을 실행 동안만
  // 치워 둔다. 이 프로세스의 다른 실행이 들고 있으면 그 실행의 것이므로 건드리지 않는다.
  const BROWSER_KEY = "agentlas-browser";
  let quarantinedBrowser: AgyMcpServerEntry | undefined;
  if (agyBrowserEntryDisposition({
    owned: Boolean(parsed.mcpServers[BROWSER_KEY])
      && isAgentlasOwnedBrowserMcpEntry(parsed.mcpServers[BROWSER_KEY] ?? {}),
    requested: canonicalBrowserRequested,
    heldByThisProcess: liveRefcount.has(BROWSER_KEY),
  }) === "quarantine") {
    quarantinedBrowser = parsed.mcpServers[BROWSER_KEY];
    delete parsed.mcpServers[BROWSER_KEY];
    globalDirty = true;
    onStatus(L(
      "antigravity: 다른 실행이 남긴 브라우저 도구 설정을 이번 실행 동안만 치워 둡니다",
      "antigravity: setting aside the browser tool config left by another run, for this run only",
    ));
  }

  const added: string[] = [];
  const stagedEntries = new Map<string, AgyMcpServerEntry>();
  const previousRefcounts = new Map<string, number | undefined>();
  const previousActiveEntries = new Map<string, AgyMcpServerEntry | undefined>();
  const previousReplacements = new Map<string, AgyMcpReplacement | undefined>();
  const rememberProcessState = (key: string) => {
    if (previousRefcounts.has(key)) return;
    previousRefcounts.set(key, liveRefcount.get(key));
    previousActiveEntries.set(key, liveEntries.get(key));
    previousReplacements.set(key, liveReplacements.get(key));
  };
  for (const [key, server] of entries) {
    if (parsed.mcpServers[key]) {
      /*
       * ★이미 있는 키 — 두 경우가 섞여 있다.
       *
       * (a) 사용자가 직접 등록한 서버: 우리 것이 아니므로 소유하지 않는다.
       * (b) **동시에 도는 다른 실행이 방금 넣은 서버**: 이걸 그냥 건너뛰면, 먼저 넣은
       *     실행이 끝나면서 지워 버려 이 실행은 도중에 도구를 잃는다. 실행 하나가
       *     끝났다고 다른 실행의 도구가 사라지면 안 된다.
       * (c) 다른 Agentlas Desktop 설치/소스 인스턴스가 남긴 browser proxy: 같은
       *     canonical 키를 써야 하는 agy 특성상 이번 실행의 proxy로 잠시 교체한다.
       *
       * 그래서 우리가 넣은 키는 참조 계수로 센다. 계수가 0이 될 때만 걷어낸다.
       */
      if (
        !liveRefcount.has(key)
        && isAgentlasWrittenMcpEntry(parsed.mcpServers[key])
      ) {
        rememberProcessState(key);
        const staged: AgyMcpServerEntry = {
          command: server.command,
          ...(server.args?.length ? { args: server.args } : {}),
          ...(server.env && Object.keys(server.env).length ? { env: server.env } : {}),
          ...(server.url ? { serverUrl: server.url } : {}),
          ...(server.headers && Object.keys(server.headers).length ? { headers: server.headers } : {}),
        };
        const previous = parsed.mcpServers[key];
        parsed.mcpServers[key] = staged;
        liveReplacements.set(key, { previous, staged });
        stagedEntries.set(key, staged);
        added.push(key);
        liveRefcount.set(key, 1);
        liveEntries.set(key, staged);
        globalDirty = true;
        continue;
      }
      const live = liveRefcount.get(key);
      if (live !== undefined) {
        rememberProcessState(key);
        liveRefcount.set(key, live + 1);
        liveEntries.set(key, parsed.mcpServers[key]);
        stagedEntries.set(key, parsed.mcpServers[key]);
        added.push(key);
      }
      continue;
    }
    const staged = requestedAgyMcpEntry(server);
    if (!staged) {
      continue;
    }
    rememberProcessState(key);
    parsed.mcpServers[key] = staged;
    stagedEntries.set(key, staged);
    added.push(key);
    liveRefcount.set(key, (liveRefcount.get(key) ?? 0) + 1);
    liveEntries.set(key, staged);
  }
  if (added.length === 0 && !globalDirty) return noop;
  try {
    await writeGlobal(parsed);
    if (blankOriginal) AGY_MCP_BLANK_CONFIGS.set(globalPath, blankOriginal);
  } catch (error) {
    for (const key of previousRefcounts.keys()) {
      const previousRefcount = previousRefcounts.get(key);
      const previousActive = previousActiveEntries.get(key);
      const previousReplacement = previousReplacements.get(key);
      if (previousRefcount === undefined) liveRefcount.delete(key);
      else liveRefcount.set(key, previousRefcount);
      if (previousActive === undefined) liveEntries.delete(key);
      else liveEntries.set(key, previousActive);
      if (previousReplacement === undefined) liveReplacements.delete(key);
      else liveReplacements.set(key, previousReplacement);
    }
    onStatus(`antigravity: could not stage MCP servers (${error instanceof Error ? error.message : String(error)}) — run stopped before model execution`);
    return {
      cleanup: async () => {},
      failure: {
        kind: "refused",
        message: "Antigravity MCP transport could not stage its authorized run configuration.",
        runtime: "antigravity",
        source: "marker",
        providerCode: "agy_mcp_stage_failed",
      },
    };
  }
  if (added.length === 0) return noop;
  let cleaned = false;
  return {
    cleanup: async () => withAgyMcpMutationLock(async () => {
      if (cleaned) return;
      cleaned = true;
      let current: typeof parsed | null = null;
      try {
        // 실행 중 남이 고쳤을 수 있으니 다시 읽고, 우리가 더한 키만 걷어낸다.
        current = JSON.parse(await fs.readFile(globalPath, "utf8")) as typeof parsed;
        if (!current.mcpServers || typeof current.mcpServers !== "object") current = null;
      } catch (error) {
        console.error("[antigravity] mcp cleanup read failed:", error);
      }
      try {
        let dirty = false;
        for (const key of added) {
          const live = (liveRefcount.get(key) ?? 1) - 1;
          if (live > 0) {
            // 다른 실행이 아직 이 서버를 쓰고 있다 — 계수만 내리고 남겨 둔다.
            liveRefcount.set(key, live);
            continue;
          }
          liveRefcount.delete(key);
          liveEntries.delete(key);
          const staged = stagedEntries.get(key);
          const replacement = liveReplacements.get(key);
          if (!current || !isAgyMcpEntryEqual(current.mcpServers![key], staged)) {
            // Another Desktop instance changed the key after us. Never remove
            // or restore a value that this run can no longer identify.
            if (replacement) liveReplacements.delete(key);
            continue;
          }
          if (replacement) {
            current.mcpServers![key] = replacement.previous;
            liveReplacements.delete(key);
            dirty = true;
          } else if (current.mcpServers![key]) {
            delete current.mcpServers![key];
            dirty = true;
          }
        }
        // 격리해 둔 브라우저 항목은 그 자리가 여전히 비어 있을 때만 되돌린다.
        // 그 사이 다른 실행이 새로 넣었다면 그것이 지금의 주인이다.
        if (quarantinedBrowser && current && !current.mcpServers![BROWSER_KEY]) {
          current.mcpServers![BROWSER_KEY] = quarantinedBrowser;
          dirty = true;
        }
        const blank = AGY_MCP_BLANK_CONFIGS.get(globalPath);
        if (blank && liveRefcount.size === 0) {
          // Restore only when removing our last exact entry leaves no foreign
          // servers or metadata. Drift must never authorize a blank overwrite.
          const empty = current && Object.keys(current).length === 1
            && current.mcpServers && Object.keys(current.mcpServers).length === 0;
          if (dirty && empty) {
            const tmp = `${globalPath}.agentlas-${process.pid}-${randomUUID()}.tmp`;
            await fs.writeFile(tmp, blank.raw, { encoding: "utf8", mode: blank.mode });
            await fs.chmod(tmp, blank.mode);
            await fs.rename(tmp, globalPath);
            dirty = false;
          }
          AGY_MCP_BLANK_CONFIGS.delete(globalPath);
        }
        if (dirty && current) await writeGlobal(current);
      } catch (error) {
        console.error("[antigravity] mcp cleanup failed:", error);
      }
    }),
  };
  });
}

export type AgyPersonalMcpMigration =
  | { status: "disabled" | "done" | "busy" | "unavailable" | "clean" }
  | { status: "migrated"; removed: string[]; backupPath: string };

/**
 * One-time, gated cleanup of the MCP entries older builds wrote into the person's own ~/.gemini/config/mcp_config.json
 * (R-101). Until the run's servers were staged into the product mirror's own file, every authorized agy run added its
 * servers to the person's file and removed them when it ended; a run that never ended left them there, and the owner's
 * personal agy then started them in every session of their own (2026-10-18: agentlas-browser, agentlas-science,
 * agentlas-time, filesystem, shadcn, all with Agentlas's own env markers).
 *
 * Gates, all required: this process is a packaged install (configured install channel official or local-candidate;
 * 2026-10-18 04:09Z a test host with the person's real HOME and the unnamed "Electron" userData ran it on the owner's file
 * while the change was uncommitted: dev, QA and unconfigured hosts never run it), it spawns agy in a product mirror (the
 * caller's branch), the kill switch
 * AGENTLAS_AGY_PERSONAL_MCP_MIGRATION=0 is not set, no marker for this HOME exists yet (once per HOME), the person's
 * file's cross-install lease is free within 2 s (an older Desktop staging into it holds that lease for its whole run),
 * no run of this process stages into that file right now, and the file parses. Only entries isAgentlasWrittenMcpEntry
 * recognises (Agentlas's own env marker keys, which a server the person registered never carries) are removed; the
 * exact original bytes are first written to a private backup beside the file; every other entry and key is kept.
 */
export async function migrateAgyPersonalMcpConfig(input: { realHome: string; markerDir?: string;
  /** Tests name the channel; production reads the configured install identity (Main and daemon configure it). */
  installChannel?: InstallChannel | null; }): Promise<AgyPersonalMcpMigration> {
  if (process.env.AGENTLAS_AGY_PERSONAL_MCP_MIGRATION === "0") return { status: "disabled" };
  const channel = input.installChannel !== undefined ? input.installChannel : configuredIdentity()?.channel ?? null;
  if (channel !== "official" && channel !== "local-candidate") return { status: "disabled" };
  const configPath = agyMcpConfigPath(input.realHome);
  const markerDir = input.markerDir ?? userDataPath("agy-product-home");
  const marker = path.join(markerDir, `personal-mcp-migration-v1-${createHash("sha256").update(path.resolve(input.realHome)).digest("hex").slice(0, 12)}.json`);
  const markerExists = () => fs.stat(marker).then(() => true, () => false);
  const writeMarker = async (record: Record<string, unknown>) => {
    await fs.mkdir(markerDir, { recursive: true, mode: 0o700 });
    await fs.writeFile(marker, `${JSON.stringify({ schemaVersion: "agentlas.agy-personal-mcp-migration.v1", at: new Date().toISOString(), ...record })}\n`, { mode: 0o600 });
  };
  if (await markerExists()) return { status: "done" };
  try { await fs.access(path.dirname(configPath)); }
  catch { await writeMarker({ status: "clean" }); return { status: "clean" }; }
  let lease: Awaited<ReturnType<typeof acquireAgyMcpLease>>;
  try { lease = await acquireAgyMcpLease(configPath, { signal: AbortSignal.timeout(2_000) }); }
  catch { return { status: "busy" }; }
  try {
    return await withAgyMcpMutationLock(async (): Promise<AgyPersonalMcpMigration> => {
      if (await markerExists()) return { status: "done" };
      if (agyMcpFileState(configPath).refcount.size > 0) return { status: "busy" };
      let raw: string;
      try { raw = await fs.readFile(configPath, "utf8"); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") return { status: "unavailable" };
        await writeMarker({ status: "clean" });
        return { status: "clean" };
      }
      let parsed: AgyGlobalMcpConfig;
      try { parsed = parseAgyGlobalMcpConfig(raw); } catch { return { status: "unavailable" }; }
      const servers = parsed.mcpServers && typeof parsed.mcpServers === "object" && !Array.isArray(parsed.mcpServers) ? parsed.mcpServers : {};
      const removed = Object.keys(servers).filter((key) => isAgentlasWrittenMcpEntry(servers[key] ?? {}));
      if (removed.length === 0) { await writeMarker({ status: "clean" }); return { status: "clean" }; }
      const mode = (await fs.stat(configPath)).mode & 0o777;
      const backupPath = `${configPath}.agentlas-migration-${new Date().toISOString().replace(/[:.]/g, "")}.bak`;
      await fs.writeFile(backupPath, raw, { encoding: "utf8", mode: 0o600, flag: "wx" });
      const next = { ...parsed, mcpServers: Object.fromEntries(Object.entries(servers).filter(([key]) => !removed.includes(key))) };
      const tmp = `${configPath}.agentlas-${process.pid}-${randomUUID()}.tmp`;
      await fs.writeFile(tmp, `${JSON.stringify(next, null, 2)}\n`, { encoding: "utf8", mode });
      await fs.chmod(tmp, mode);
      await fs.rename(tmp, configPath);
      await writeMarker({ status: "migrated", removed, backup: path.basename(backupPath) });
      console.info(`[agy-mcp-scope] personal-config migration removed=${removed.join(",")} backup=${path.basename(backupPath)}`);
      return { status: "migrated", removed, backupPath };
    });
  } finally {
    await lease.release().catch(() => undefined);
  }
}

/**
 * A persisted Antigravity conversation belongs to the exact selected model
 * and filesystem-observed executable that produced it. This is not a semantic
 * version claim or a substitute for Agentlas-owned cross-model context.
 */
export function antigravitySessionFingerprint(
  req: Pick<RunnerRequest, "chatId" | "sessionFingerprintSeed" | "systemPrompt" | "model" | "unattendedNoAsk">,
  executableFingerprint: string,
): string | null {
  if (!req.chatId) return null;
  return createHash("sha256")
    .update("agy-session-v3\0")
    .update(req.sessionFingerprintSeed ?? req.systemPrompt ?? "")
    // The system `ask:` module is left out for RunnerRequest.unattendedNoAsk (team workers): a thread seeded with it is another conversation.
    .update(!req.sessionFingerprintSeed && req.unattendedNoAsk ? "\0unattended-no-ask" : "")
    .update("\0")
    // A provider conversation is model-owned. Agentlas may bridge a model
    // switch with its durable transcript, but must not pass the old model's
    // native --conversation id to the new resident process.
    .update("\0model\0")
    .update(req.model?.trim() ?? "")
    .update("\0executable\0")
    .update(executableFingerprint)
    .digest("hex");
}

type AntigravityBrowserResidentScope = { key: string; handles: string[] };

/**
 * Browser residency is admitted only for one Main-owned canonical browser
 * binding. The per-turn config may be a new sealed file, but its proxy handle
 * must belong to the stable resident scope before AGY is allowed to reuse its
 * PID. Any extra server, copied handle, or missing resident key downgrades to
 * the existing one-shot path.
 */
function antigravityBrowserResidentScope(configPath: string | undefined): AntigravityBrowserResidentScope | null {
  if (!configPath) return null;
  let bindings: ReturnType<typeof preparedMcpBindings>;
  try { bindings = preparedMcpBindings(configPath); } catch { return null; }
  if (bindings.length !== 1 || bindings[0]?.server.catalogId !== "agentlas-browser") return null;
  const handles: string[] = [];
  for (const binding of bindings) {
    let transport: ReturnType<typeof preparedMcpTransport>;
    try { transport = preparedMcpTransport(binding, binding.server); } catch { return null; }
    const handle = transport.kind === "stdio" ? transport.env[MCP_PROXY_LAUNCH_ENV] : undefined;
    if (typeof handle !== "string" || !/^[a-f0-9-]{36}$/.test(handle)) return null;
    const key = mcpProxyLaunchResidentKey(handle);
    if (!key) return null;
    handles.push(handle);
  }
  const key = mcpProxyLaunchResidentKey(handles[0]!);
  return key ? { key, handles } : null;
}

/**
 * The attempt resumed a stored conversation agy no longer holds: the host found no conversation file before dispatch
 * (`dispatched: false`), or agy reported another conversation id or began the turn at step 0 of an empty conversation
 * and the process was stopped (`dispatched: true`). `replayable` is false when that run had already produced text or a
 * tool step (it may have acted). runPreparedAntigravityResumable re-runs a replayable turn once in a fresh conversation seeded
 * with the conversation it lost.
 */
const AGY_CONVERSATION_LOST = Symbol("agy-conversation-lost");
/**
 * A tools-free answer ended with no text after a call that may have had an effect: the conversation id the same agy conversation
 * continues in once (runPreparedAntigravityResumable). Internal marker, never a public result field.
 */
const AGY_ANSWER_ONLY_RESUME = Symbol("agy-answer-only-resume");
type AntigravityAttemptResult = RunnerResult & {
  [AGY_CONVERSATION_LOST]?: { dispatched: boolean; replayable: boolean };
  [AGY_ANSWER_ONLY_RESUME]?: string;
};

/** Whether this run already started an agy process or wrote a turn to one (RuntimeTurnDelivery "not-dispatched" otherwise). */
interface AntigravityDispatchState {
  attempted: boolean;
}

function antigravityConversationLostFailure(locale: string | undefined): RunnerFailure {
  return { kind: "unavailable", runtime: "antigravity", source: "marker", providerCode: "agy_conversation_lost",
    message: locale === "ko"
      ? "저장된 Antigravity 대화가 더 이상 없습니다. 이전 대화 없이 답한 내용은 결과로 쓰지 않습니다."
      : "The stored Antigravity conversation no longer exists. An answer given without the earlier conversation is not used as a result." };
}

/**
 * A stored agy conversation can disappear (the owner's 30-day deletion of unused CLI originals, agy's own pruning). agy
 * then answers from a new, empty conversation (measured, antigravity-conversation-metadata.ts antigravityConversationGone);
 * saving that conversation and returning its answer made the turn, and every later one, run without the chat's history
 * (A3 live probe 33 of 49 agy bindings named missing conversations). The turn instead continues once in a
 * fresh conversation that carries the conversation (unattended-session-turns.ts rule 4): the chat's own history for a
 * per-chat binding, the agent-context journal for its native handle. The dead binding is replaced and one typed
 * receipt is emitted. A turn that cannot be handed the conversation, or whose lost run already produced text or a tool
 * step (rule 3), fails with the typed agy_conversation_lost and keeps nothing from that run.
 */
async function runPreparedAntigravityResumable(
  req: RunnerRequest,
  events: RunnerEvents,
  bin: string,
  executableFingerprint: string,
  executableGeneration: string,
  agyAdditionalDirs: string[],
  dispatch: AntigravityDispatchState,
): Promise<AntigravityAttemptResult> {
  const first = await runPreparedAntigravityLostAware(req, events, bin, executableFingerprint, executableGeneration,
    agyAdditionalDirs, dispatch);
  const { [AGY_ANSWER_ONLY_RESUME]: conversationId, ...settled } = first;
  if (!conversationId || req.signal?.aborted) return settled;
  /*
   * A tools-free answer ended with no text after a call that may have had an effect. The request is not sent anywhere else
   * (that would repeat the effect): the same agy conversation continues once with only the answer-only note as this turn's
   * input, and the model answers from its own history. A second empty result stays the plain empty failure.
   */
  events.onStatus("[runtime-session] answer_only_resume kind=antigravity reason=effect_then_no_text");
  const resumeReq = replaceRunnerUserPrompt({ ...req, turnContext: undefined, turnContextStable: undefined, images: undefined },
    ANTIGRAVITY_ANSWER_ONLY_NOTE);
  const second = await runPreparedAntigravityAttempt(resumeReq, events, bin, executableFingerprint, executableGeneration,
    agyAdditionalDirs, dispatch, null, conversationId);
  const { [AGY_ANSWER_ONLY_RESUME]: _again, ...final } = second;
  return final;
}

async function runPreparedAntigravityLostAware(
  req: RunnerRequest,
  events: RunnerEvents,
  bin: string,
  executableFingerprint: string,
  executableGeneration: string,
  agyAdditionalDirs: string[],
  dispatch: AntigravityDispatchState,
): Promise<AntigravityAttemptResult> {
  const attempt = (freshReason: "session_not_found" | null) => runPreparedAntigravityAttempt(req, events, bin, executableFingerprint,
    executableGeneration, agyAdditionalDirs, dispatch, freshReason);
  const first = await attempt(null);
  const lost = first[AGY_CONVERSATION_LOST];
  if (!lost) return first;
  const { [AGY_CONVERSATION_LOST]: _lost, ...refusal } = first;
  if (!lost.replayable) return refusal;
  // A per-chat binding resumes with the chat's history in hand; an agent-context handle needs the journal seed.
  const carried = agentContextDeliveryForRequest(req) === null || (await agentContextColdBootstrapForRequest(req)) !== null;
  if (!attendedTurnStartsFresh("session_not_found", carried)) return refusal;
  events.onStatus(unattendedFreshSessionStatus(ANTIGRAVITY_KIND, "session_not_found"));
  if (req.chatId) {
    const ownerId = req.runtimeSessionOwnerId ?? req.agentId;
    clearRuntimeSession(req.chatId, ANTIGRAVITY_KIND, ownerId, { isolateOwner: req.runtimeSessionOwnerId != null });
  }
  const fresh = await attempt("session_not_found");
  // The lost run reached agy before it was stopped, so the turn as a whole was dispatched.
  if (lost.dispatched && fresh.turnDelivery === "not-dispatched") {
    const { turnDelivery: _delivery, ...dispatched } = fresh;
    return dispatched;
  }
  return fresh;
}

async function runPreparedAntigravityAttempt(
  req: RunnerRequest,
  events: RunnerEvents,
  bin: string,
  executableFingerprint: string,
  executableGeneration: string,
  agyAdditionalDirs: string[],
  dispatch: AntigravityDispatchState,
  /** The stored conversation is gone: start a fresh one even when the record would resume it. */
  freshReason: "session_not_found" | null,
  /** The answer-only continuation of the conversation an effectful call ran in (runPreparedAntigravityResumable). */
  resumeConversation?: string,
): Promise<AntigravityAttemptResult> {
  // A fresh conversation gets the full prompt; a resumed one (--conversation) gets this turn's input only.
  let runReq = req;
  const runtimeSessionOwnerId = runReq.runtimeSessionOwnerId ?? runReq.agentId;
  const isolateRuntimeSessionOwner = runReq.runtimeSessionOwnerId != null;
  if (!freshReason) events.onStatus(tStatus(runReq.locale, "callingBackend", { backend: runReq.backendLabel }));
  /*
   * ★세션 재개 — agy 는 `--conversation <id>` 를 갖고 있었는데 우리가 안 썼다.
   *
   * 그동안 이 러너는 매 턴 시스템 프롬프트 + 전체 히스토리를 다시 보냈다. 대화가
   * 길어질수록 느려지고 컨텍스트 한도에 먼저 부딪히는 이유가 그것이다. 지문이 바뀌면
   * (시스템 프롬프트·모델이 달라지면) 이어가지 않는다 — 다른 계약의 대화를 물려받는
   * 것은 히스토리를 다시 보내는 비용보다 나쁘다.
   */
  const agyFingerprint = antigravitySessionFingerprint(runReq, executableFingerprint);
  const agySavedMatches = (saved: string) => saved === agyFingerprint;
  const agySaved = runReq.chatId
    ? getRuntimeSession(runReq.chatId, ANTIGRAVITY_KIND, runtimeSessionOwnerId, { isolateOwner: isolateRuntimeSessionOwner })
    : null;
  /*
   * Under the common agent-context journal (native-harness NH11) the conversation is the binding's acknowledged native
   * handle, never this runner's own per-chat record: a generation rotated at 80% must not resume the conversation it left.
   * The record still proves the handle was produced by this executable and model (antigravitySessionFingerprint); without
   * that proof the session is cold and is seeded from the journal, the host facts ahead of any summary (NH13).
   */
  const commonContext = agentContextDeliveryForRequest(runReq) !== null;
  const commonHandle = commonContext ? runReq.runtimeSessionId?.trim() || null : null;
  const storedResumeId = commonContext
    ? (commonHandle && agySaved && agyFingerprint && agySavedMatches(agySaved.fingerprint) && agySaved.sessionId === commonHandle ? commonHandle : null)
    : agySaved && agyFingerprint && agySavedMatches(agySaved.fingerprint) ? agySaved.sessionId : null;
  // A conversation agy no longer holds is never resumed again: this attempt starts a fresh one (runPreparedAntigravityResumable).
  const agyResumeId = freshReason ? null : (resumeConversation ?? storedResumeId);
  if (freshReason && storedResumeId && runReq.chatId) {
    invalidateStableTurnContext({ chatId: runReq.chatId, runtimeKind: ANTIGRAVITY_KIND, sessionId: storedResumeId });
  }
  if (commonContext && commonHandle && !agyResumeId) {
    const bootstrap = await agentContextColdBootstrapForRequest(runReq);
    if (!bootstrap) {
      return { text: "", ownerControlTerminal: "uncertain", turnDelivery: "not-dispatched", failure: freshReason
        ? antigravityConversationLostFailure(runReq.locale)
        : { kind: "unavailable", runtime: "antigravity", source: "marker",
          providerCode: "agy_native_handle_unverified",
          message: runReq.locale === "ko" ? "Antigravity 대화를 이 실행 파일·모델로 이어갈 수 없고, 기록에서 새 대화를 시작할 자료도 없습니다."
            : "The Antigravity conversation cannot continue on this executable and model, and no journal seed is available for a new one." } };
    }
    // The current input is the one this runner already staged; only the earlier conversation comes from the journal.
    runReq = { ...runReq, history: [...bootstrap.history], turnContext: bootstrap.turnContext };
    events.onStatus(`[runtime-session] cold kind=antigravity reason=${freshReason ?? "handle_unverified"}`);
  }
  /*
   * Effort (antigravity-effort.ts, measured agy 1.4.0): a suffixed model id fixes the thinking level and never gets
   * `--effort` (agy refuses the pair before any model call); a base id gets the requested level when the installed
   * CLI's help lists it. The ledger records the level applied, not the one requested.
   */
  const effortLevels = antigravityEffortNeedsHelp(runReq.model, runReq.effort)
    ? await probeAntigravityEffortLevels(bin, executableGeneration) : null;
  const effortPlan = antigravityEffortPlan(runReq.model, runReq.effort, effortLevels);
  reportModelEffort(effortPlan.application);
  // Blocks the resumed conversation already holds are sent once per conversation (the common stable-block contract).
  const stableContext = agyResumeId ? dedupeStableTurnContext({ chatId: runReq.chatId, runtimeKind: ANTIGRAVITY_KIND, sessionId: agyResumeId,
    contextFingerprint: createHash("sha256").update(JSON.stringify([agyFingerprint, runtimeSessionOwnerId ?? null, runReq.systemPrompt,
      runReq.locale, runReq.permission, runReq.model ?? null])).digest("hex"),
    turnContext: runReq.turnContext, stableBlocks: runReq.turnContextStable }) : null;
  const resumeTurnInput = [(stableContext?.text ?? runReq.turnContext)?.trim(), runReq.userPrompt].filter(Boolean).join("\n\n");
  // A fresh prompt is built below, once the session rules it embeds are known.
  let prompt = agyResumeId ? resumeTurnInput : "";

  /*
   * ★이 실행이 실제로 도구를 쓸 수 있는가 — 권한 플래그와 세션 규칙이 같은 답을 써야 한다.
   * 두 곳이 어긋나면(플래그는 열고 프롬프트는 금지, 또는 그 반대) 모델은 자기가 무엇을
   * 할 수 있는지 모르게 된다. 무도구 격리 실행은 러너 진입에서 이미 거부되므로
   * (untrustedNoTools·restrictedReadBoundary), 여기서는 권한 칩만 보면 된다.
   */
  const agyToolsAllowed = runReq.browserOnly
    || runReq.permission === "write"
    || runReq.permission === "full";
  // agy reads the person's GEMINI.md, skills, plugins, hooks and MCP servers from HOME; a product run gets a mirrored HOME
  // without them (only One gets back what the person switched on). The HOME it returns is also where this run's MCP
  // servers and browser project are written (R-101): the mirror's own files, the person's ~/.gemini only when no mirror
  // exists (Windows, no sign-in file, links refused, AGENTLAS_AGY_KEEP_HOME=1).
  const agyProductEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
    try { return withAgyProductHome(env, selectionFor(runReq.agentId, undefined, runReq.chatId)); }
    catch { return env; }
  };
  // A write run's shell asks the owner's card before it deletes (shell-delete-gate.ts): a plugin hook in the product mirror (antigravity-delete-gate.ts), the wire and handle in the environment.
  const agyRemoteRowShell = remoteRowShellGateWanted(req);   // a full-access run of a Work handed over by a hand-off row: its shell deletes are asked on the row
  const agyShellGateWanted = (req.permission === "write" && !req.browserOnly && !req.untrustedNoTools) || agyRemoteRowShell;
  // on Windows the write-boundary hook is not installed (agy runs hooks through cmd.exe, unverified), so a write run is not kept inside its folder: typed notice, never silent.
  { const unconfined = confinementNotice("antigravity", req.permission, req.locale); if (unconfined) events.onNotice?.(unconfined); }
  const agyShellGateKey = `${ANTIGRAVITY_KIND}\0${req.chatId ?? ""}\0${req.cwd ?? agentRunCwd()}\0${req.runtimeSessionOwnerId ?? req.agentId ?? ""}`;
  if (agyShellGateWanted) { try { await ensureMcpProxyApprovalServer(); } catch { /* the hook refuses a delete it cannot ask about */ } }
  // A full-access run has no delete gate but its shell still refuses a job in an OS scheduler: the same plugin hook (it acts on schedulers in every mode, on deletes only when REQUIRED is set).
  const agySchedulerGateWanted = req.permission === "full" && !req.browserOnly && !req.untrustedNoTools && !agyShellGateWanted;
  const agyGatedEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
    const out = agyProductEnv(env);
    if (agySchedulerGateWanted) {
      if (agySpawnsInPersonalHome(out) || !installAgyDeleteGatePlugin(agySpawnHome(out))) events.onStatus("[os-scheduler-gate] runtime=antigravity unavailable (no product mirror or script): an OS scheduler job is not refused here");
      return out;
    }
    if (!agyShellGateWanted) return out;
    if (!agySpawnsInPersonalHome(out) && installAgyDeleteGatePlugin(agySpawnHome(out))) {
      out[SHELL_GATE_CONTROL_ENV] = mcpProxyControlInfoPath();
      out[SHELL_GATE_HANDLE_ENV] = shellDeleteGateHandle(agyShellGateKey);
      out.AGENTLAS_SHELL_GATE_REQUIRED = "1";
      // A write run's file tools stay inside its working folder and the folders registered with it (agy-write-boundary.ts): agy's own sandbox limits the terminal only.
      if (req.permission === "write") out[AGY_WRITE_ROOTS_ENV] = JSON.stringify(agyReadDirs);
    } else if (agyRemoteRowShell) {
      // A remote Work whose shell deletes cannot be asked about does not run (the sender was promised the question): the end is `no_runner`.
      throw new Error("remote_ask_shell_gate_unavailable");
    } else events.onStatus("[shell-delete-gate] runtime=antigravity unavailable (no product mirror or script): shell deletes are not asked about; file writes are not kept inside the working folder");
    return out;
  };
  const agyRunEnv = agyProductEnv({ ...(req.env ?? process.env) });
  const agyRunHome = agySpawnHome(agyRunEnv);
  if (agySpawnsInPersonalHome(agyRunEnv)) {
    // A gate or script (no install identity) on the account's own HOME gets no mirror (product-home-identity.ts), so
    // this run would write the person's ~/.gemini (MCP config, conversations): it is refused before anything is written.
    if (productHomeRefusedOnThisHost(agyRunHome)) {
      return { text: "", ownerControlTerminal: "uncertain", turnDelivery: "not-dispatched", failure: { kind: "unavailable",
        runtime: "antigravity", source: "marker", providerCode: "agy_unconfigured_host_personal_home",
        message: "Antigravity would run in the person's own home from a host with no install identity; nothing was started." } };
    }
    if (agyToolsAllowed) events.onStatus("[agy-mcp-scope] target=personal-home reason=product-home-unavailable");
  } else if (agyRunEnv.AGENTLAS_AGY_REAL_HOME && isAgentlasProductHome(agyRunHome)) {
    // One-time, gated cleanup of entries older builds wrote into the person's file (migrateAgyPersonalMcpConfig), only for
    // the home this run's product mirror was made from (2026-10-18: a run spawned in some other HOME took os.homedir()).
    void migrateAgyPersonalMcpConfig({ realHome: agyRunEnv.AGENTLAS_AGY_REAL_HOME }).catch(() => undefined);
  }
  /*
   * Browser-only profile (see ensureAntigravityBrowserReadProjectPolicy): scoped-read on an agy measured to honor
   * project grants headlessly (the project file is written before each spawn, in the HOME agy gets); the legacy bypass
   * profile, whose project denies every file read, otherwise. Both run in the step's own working folder.
   */
  const browserProfile: AntigravityBrowserProfile | null = runReq.browserOnly
    ? antigravityBrowserProfile(await probeCliVersion(bin))
    : null;
  const browserProject: { projectId: string; scopedRead: boolean } | null = browserProfile === "scoped-read"
    ? { projectId: AGY_BROWSER_READ_PROJECT_ID, scopedRead: true }
    : browserProfile === "legacy"
      ? { projectId: (await ensureAntigravityBrowserProjectPolicy(undefined, agyRunHome)).projectId, scopedRead: false }
      : null;
  const ensureBrowserReadPolicy = (env: NodeJS.ProcessEnv): void => {
    if (browserProject?.scopedRead) ensureAntigravityBrowserReadProjectPolicy(agySpawnHome(env), env.AGENTLAS_AGY_REAL_HOME || os.homedir());
  };

  // One-shot agy has no stdin prompt input. Its oversized prompt needs a
  // private file, whereas a resident stream-json process receives the full
  // prompt on stdin. Do not stage a one-shot file before residency admission:
  // that ephemeral directory would make long Goal turns ineligible for reuse.
  let agyPromptDirectory: string | null = null;
  let spawnPrompt = prompt;
  /*
   * ★작업 폴더를 워크스페이스로 **등록**한다 — cwd로 스폰하는 것만으로는 부족하다.
   *
   * 실측(1.1.13): 같은 플래그·같은 cwd라도 `--add-dir <작업폴더>`가 있으면 파일이
   * 생성되고, 없으면 모델이 DONE이라고 답하는데 파일은 하나도 만들어지지 않는다.
   * agy는 등록된 워크스페이스 밖의 쓰기를 조용히 버린다 — 실패 표식조차 없어서
   * "했다고 말하는데 아무것도 없는" 상태가 된다.
   */
  /*
   * ★스폰 cwd 와 등록 폴더는 **같은 값**이어야 한다 — 그래서 변수 하나로 둔다.
   *
   * 예전에는 둘이 따로 계산됐고 기본값이 달랐다. cwd 는 `req.cwd ?? agentRunCwd()` 로
   * 폴백했는데 등록 목록은 `req.cwd` 가 없으면 **빈 채로** 남았다. 프로젝트를 고르지
   * 않은 실행(일반 대화가 파일을 만드는 흔한 경우)에서는 `--add-dir` 가 인자에서 통째로
   * 사라졌고, agy 는 등록된 워크스페이스가 없으니 쓰기를 자기 스크래치
   * (~/.gemini/antigravity-cli/scratch)로 돌렸다. 모델은 "만들었다"고 답하고 사용자가
   * 연 폴더는 비어 있다. 실행 중 프로세스의 인자와 cwd 를 직접 떠서 확인했다.
   */
  // A browser-only run works in the same folder as every other run of the step (the room's or the run's folder): it
  // used to run in the legacy profile's private runtime home and could not reach the step's files.
  const agyWorkDir = runReq.cwd ?? agentRunCwd();
  let agyReadDirs = [agyWorkDir, ...agyAdditionalDirs];
  /*
   * ★agy 프롬프트는 **argv 한계에 걸릴 때만** 파일로 우회한다.
   *
   * 파일 부트스트랩은 argv 길이 제한 회피용이었는데, 무조건 쓰면 agy가 파일을 읽기 위해
   * 도구 호출(view_file)을 해야 하고, 헤드리스 승인 모드(request-review)에서 그 승인을
   * 기다리다 갇힌다 — 실측 2026-08-06: 그래프 노드가 40초 만에 NODE_NO_RESULT(본문 0)로
   * 죽거나 재현 프롬프트가 10분+ 행. 프롬프트를 argv로 직접 주면 도구가 아예 필요 없다.
   * macOS ARG_MAX ~1MB — 100KB 이하는 직접, 그 이상만 파일.
   */
  /*
   * ★세션 규칙은 이 실행이 실제로 도구를 쓸 수 있는지에 맞춰 말한다.
   *
   * 예전에는 권한과 무관하게 "도구를 시도하지 말고 파일로 저장하지 마라"를 항상 보냈다.
   * 쓰기 권한 실행에서 그 문장은 **거짓이자 금지령**이 된다 — 모델은 지시받은 대로
   * 코드를 화면에 그려주고 끝냈고, 프로젝트에는 파일 하나 생기지 않았다.
   * 권한 칩이 "읽기 + 쓰기"인데 아무것도 쓰이지 않는 상태가 여기서 만들어졌다.
   *
   * 도구가 열린 실행에서는 반대로 **실제로 만들라**고 말해야 한다. 코드를 답변에
   * 옮겨 적는 것으로 대신하는 것이 이 런타임의 기본 습관이기 때문이다.
   *
   * ★그리고 "끝나지 않는 명령"을 반드시 말해 준다. 도구를 열어 준 첫날 실측:
   * 모델이 요청대로 dev 서버를 띄웠고 Vite는 실제로 :5173에서 200을 응답했는데,
   * `npm run dev`를 **foreground로** 실행하는 바람에 그 명령이 끝나기를 기다리며
   * 실행이 8분+ 멈췄다. 화면에는 "작업 경로를 준비하는 중"만 남아 사용자에게는
   * 실패로 보인다 — 정작 결과물은 이미 떠 있는데도. 도구를 열어 주는 것과
   * **되돌아오게 하는 것**은 다른 일이다.
   */
  const sessionRules = [
    "Non-interactive session rules:",
    ...(runReq.browserOnly
      ? [
          "- tools: only the Agentlas Browser MCP, pre-approved; use it directly",
          // The scoped-read profile's grants allow reading the workspace and nothing else on disk (A/B 2026-10-17).
          ...(browserProject?.scopedRead
            ? ["- files: read-only, this workspace only",
              "- never: run_command, file writes, provider-native browser tools, another Playwright runtime"]
            : ["- never: run_command, file tools, provider-native browser tools, another Playwright runtime"]),
          "- never print or pass cookies, auth headers, session tokens",
          "- report only observed results",
        ]
      : agyToolsAllowed
      ? [
          "- tools: available, pre-approved; do the work for real in workspace files (printed code is not work)",
          "- never run a long-lived process in the foreground (dev server, watcher, `npm run dev`, `vite`, `next dev`, `tail -f`): the session waits for exit and hangs until timeout; start detached (`npm run dev >/tmp/dev.log 2>&1 &`), poll the URL, report it; an already listening server is done",
          "- final text: report of what you changed",
        ]
      : [
        "- tools: cannot be approved here; do not attempt",
        "- no files: your final text IS the deliverable (the next step reads only it); put the COMPLETE contents in it",
      ]),
    "",
  ].join("\n");
  const browserPromptBudget = runReq.browserOnly
    ? Math.min(
        AGY_ARGV_PROMPT_LIMIT,
        Math.floor((resolveEffectiveContextWindow("antigravity", runReq.model, false).contextWindow ?? UNKNOWN_CONTEXT_WINDOW) * 0.8),
      )
    : AGY_ARGV_PROMPT_LIMIT;
  if (!agyResumeId) {
    prompt = runReq.browserOnly ? buildPrompt(runReq, browserPromptBudget, sessionRules) : buildPrompt(runReq, AGY_ARGV_PROMPT_LIMIT, sessionRules);
  }
  // Resume turns carry no system section, so the rules still lead them; a fresh prompt already embeds them.
  spawnPrompt = agyResumeId ? `${sessionRules}\n${prompt}` : prompt;
  const protectedSpawnPrompt = spawnPrompt;
  const spawnPromptBytes = Buffer.byteLength(spawnPrompt, "utf8");
  if (runReq.browserOnly && spawnPromptBytes > browserPromptBudget) {
    throw new Error(
      `BROWSER_ONLY_PROMPT_TOO_LARGE: ${spawnPromptBytes} UTF-8 bytes exceed the ${browserPromptBudget}-byte model/argv boundary`,
    );
  }
  const oneShotSpawnArgs = (): string[] => buildAntigravitySpawnArgs(
    req.model, spawnPrompt, agyReadDirs, agyToolsAllowed ? req.permission : undefined,
    req.outputSchema?.schema, agyResumeId ?? undefined, browserProject ?? undefined, undefined, effortPlan.args,
  );
  const oneShotSpawnEnv = (): NodeJS.ProcessEnv => {
    const env: NodeJS.ProcessEnv = agyGatedEnv({ ...(req.env ?? process.env), GEMINI_CLI_TRUST_WORKSPACE: "true" });
    if (!env.TERM || env.TERM === "dumb") env.TERM = "xterm-256color";
    if (!env.COLORTERM) env.COLORTERM = "truecolor";
    return env;
  };
  const oneShotWindowsBudgetFailure = (): RunnerFailure | null => {
    if (process.platform !== "win32") return null;
    const budget = windowsCliCommandBudget(bin, oneShotSpawnArgs(), { env: oneShotSpawnEnv(), cwd: agyWorkDir });
    return budget && !budget.fits
      ? antigravityWindowsPromptFailure(req, "agy_windows_argv_budget_exceeded") : null;
  };
  const prepareOneShotPrompt = async (): Promise<RunnerFailure | null> => {
    req.signal?.throwIfAborted();
    if (process.platform === "win32") {
      const failure = oneShotWindowsBudgetFailure();
      if (!failure || agyPromptDirectory) return failure;
      if (!antigravityWindowsBootstrapAllowed(req)) {
        return antigravityWindowsPromptFailure(req, "agy_windows_prompt_bootstrap_not_authorized");
      }
    } else if (spawnPromptBytes <= AGY_ARGV_PROMPT_LIMIT || agyPromptDirectory) return null;
    agyPromptDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "agentlas-antigravity-prompt-"));
    try {
      req.signal?.throwIfAborted();
      try {
        await fs.chmod(agyPromptDirectory, 0o700);
      } catch {
        // Windows 등 chmod 미지원 환경
      }
      const agyPromptFile = path.join(agyPromptDirectory, "request.txt");
      req.signal?.throwIfAborted();
      await fs.writeFile(agyPromptFile, process.platform === "win32" ? protectedSpawnPrompt : prompt, { encoding: "utf8", mode: 0o600 });
      req.signal?.throwIfAborted();
      spawnPrompt = process.platform === "win32"
        ? `${sessionRules}\n${buildAgyPromptBootstrap(agyPromptFile)}`
        : buildAgyPromptBootstrap(agyPromptFile);
      /*
       * ★프롬프트 폴더를 **더한다**. 갈아치우지 않는다.
       *
       * 여기서 목록을 통째로 교체하면 바로 위에서 넣은 작업 폴더가 사라진다. 그러면
       * agy 는 사용자의 폴더를 워크스페이스로 받지 못하고, 쓰기를 자기 스크래치
       * (~/.gemini/antigravity-cli/scratch)로 돌린다 — 모델은 "만들었다"고 답하는데
       * 사용자가 연 폴더에는 아무것도 없다. 실측으로 정확히 그 모습을 봤다.
       *
       * This is only the one-shot fallback. Resident stream-json turns send
       * the same full prompt over stdin without adding an ephemeral directory.
       */
      agyReadDirs = [agyPromptDirectory, agyWorkDir, ...agyAdditionalDirs];
      return oneShotWindowsBudgetFailure();
    } catch (error) {
      await fs.rm(agyPromptDirectory, { recursive: true, force: true });
      throw error;
    }
  };
  const cleanupAgyPrompt = (): void => {
    if (!agyPromptDirectory) return;
    try {
      rmSync(agyPromptDirectory, { recursive: true, force: true });
    } catch {
      // 앱 종료/백신 잠금 등은 다음 OS temp 정리로 폴백한다.
    }
  };

  /*
   * ★MCP 서버 전달 — 승인된 서버를 agy 전역 설정에 리컨실한다(위 reconcileAgyMcpServers).
   * 도구가 닫힌 읽기 실행에는 붙이지 않는다: agy 헤드리스는 권한 플래그 없이 모든 도구
   * 호출을 자동 거부하므로, 서버를 붙여 봐야 "가진 척"만 된다(거짓 표시 금지).
   */
  let mcpReconcile: Awaited<ReturnType<typeof reconcileAgyMcpServers>> = { cleanup: async () => {} };
  let residentProtocolFallback = false;
  const agyShellGate = agyShellGateWanted ? openShellDeleteGate(agyShellGateKey, {
    runtime: ANTIGRAVITY_KIND, sessionKey: toolApprovalSessionKey(ANTIGRAVITY_KIND, req.chatId, agyWorkDir),
    ...((req.approvalChatId ?? req.chatId) ? { chatId: (req.approvalChatId ?? req.chatId)! } : {}),
    ...(req.agentId ? { agentId: req.agentId } : {}), cwd: agyWorkDir,
    ...(req.unattended ? { unattended: true } : {}), ...(req.signal ? { signal: req.signal } : {}),
  }) : null;
  try {
    req.signal?.throwIfAborted();
    if (agyToolsAllowed) mcpReconcile = await reconcileAgyMcpServers(req.mcpConfigPath, events.onStatus, req.env ?? process.env, req.signal, agyMcpConfigPath(agyRunHome));
    req.signal?.throwIfAborted();
    if (mcpReconcile.failure) return { text: "", ownerControlTerminal: "uncertain", turnDelivery: "not-dispatched", failure: mcpReconcile.failure };
    if (req.env?.AGENTLAS_NATIVE_BROWSER_SCOPE === "task") {
      if (!req.mcpConfigPath) throw new Error("native_browser_mcp_config_required");
      for (const row of preparedMcpBindings(req.mcpConfigPath)) preparedMcpTransport(row, row.server);
    }
    if ("assertReady" in mcpReconcile) {
      try { await mcpReconcile.assertReady?.(); }
      catch (error) {
        if (req.signal?.aborted) throw error;
        return { text: "", ownerControlTerminal: "uncertain", turnDelivery: "not-dispatched", failure: { kind: "refused", source: "marker", runtime: "antigravity",
        providerCode: "agy_mcp_configuration_drift", message: "Antigravity MCP scope changed before model execution." } }; }
    }
    req.signal?.throwIfAborted();
    const browserResidentScope = runReq.browserOnly
      ? antigravityBrowserResidentScope(runReq.mcpConfigPath)
      : null;
    let residentLease: AcpSessionLease<AntigravityResidentSession> | null = null;
    // A journal-backed turn keys its resident process by the journal, as codex, claude-code and the ACP runners do: the
    // conversations of one seat's agent share a journal and so one conversation in agy (session-scope.ts), and two resident
    // processes holding it would each keep a transcript the other's turns never reached. Everything else keys by its conversation.
    const residentSessionKey = commonContext && runReq.agentContext && !runReq.minimalObservation && !runReq.untrustedNoTools
      && !runReq.restrictedReadBoundary && !runReq.judgmentOnly
      ? agentContextSessionKey(runReq.agentContext) : undefined;
    const residentBaseOwner: AntigravityResidentOwner = {
      chatId: residentSessionKey ?? runReq.chatId ?? "",
      sessionOwnerId: runtimeSessionOwnerId ?? null,
      isolateOwner: isolateRuntimeSessionOwner,
      generation: executableGeneration,
      model: runReq.model?.trim() || null,
    };
    const residentArgs = buildAntigravitySpawnArgs(
      runReq.model,
      "",
      agyReadDirs,
      agyToolsAllowed ? runReq.permission : undefined,
      runReq.outputSchema?.schema,
      agyResumeId ?? undefined,
      browserProject ?? undefined,
      "stream-json",
      effortPlan.args,
    );
    const residencyEligible = Boolean(
      runReq.chatId
      && agyFingerprint
      && !runReq.untrustedNoTools
      && (!runReq.browserOnly || Boolean(browserResidentScope))
      && (!runReq.isolatedMcpConfig || Boolean(browserResidentScope))
      && !runReq.ephemeralToolGrant
      && !runReq.singleUse
      && !runReq.workforceRuntimeToolGrant
      // Attachment staging and a resident process have different workspace
      // authority. Let the existing one-shot path handle those turns.
      && agyAdditionalDirs.length === 0
    );
    if (residencyEligible && runReq.chatId && agyFingerprint) {
      const pool = antigravitySessionPool();
      const key = antigravityPoolKey({
        chatId: residentSessionKey ?? runReq.chatId,
        fingerprint: agyFingerprint,
        sessionOwnerId: runtimeSessionOwnerId ?? null,
        isolateOwner: isolateRuntimeSessionOwner,
        executableGeneration,
        cwd: agyWorkDir,
        bin,
        model: runReq.model?.trim() || null,
        ...(browserResidentScope
          ? { mcpConfigPath: `resident-browser:${browserResidentScope.key}` }
          : runReq.mcpConfigPath ? { mcpConfigPath: runReq.mcpConfigPath } : {}),
        ...(runReq.toolBrokerSettingsPath ? { toolBrokerSettingsPath: runReq.toolBrokerSettingsPath } : {}),
        args: residentArgs,
        env: runReq.env ?? process.env,
      });
      // The full key is part of the owner boundary.  A changed MCP/broker,
      // cwd, environment, or argv scope must retire the previous idle seat;
      // otherwise it can occupy the global 12h budget while never being
      // eligible for this turn again.
      const residentOwner: AntigravityResidentOwner = { ...residentBaseOwner, scopeKey: key };
      await retireSupersededAntigravitySessions(pool, residentOwner);
      if ((commonContext || freshReason) && !agyResumeId) {
        // A cold common-context turn, or a fresh one after a lost conversation, starts a new conversation; an idle
        // process of this key holds an earlier one in memory.
        const stale = pool.retireIdleMatching((session) => session.executableOwner.scopeKey === key);
        if (stale.busy) throw markRefusedBeforeDispatch(Object.assign(new Error("runtime_session_owner_busy"), { code: "runtime_session_owner_busy" }));
        await Promise.all(stale.retired.map((session) => waitForRetiredCliExit(session.child)));
      }
      try {
        residentLease = await pool.acquire(
          key,
          {
            agentId: runReq.agentId ?? null,
            nodeId: runReq.orchestrationAgentId ?? runReq.agentId ?? null,
            chatId: runReq.chatId ?? null,
            ...(residentSessionKey ? { sessionScopeKey: residentSessionKey } : {}),
            projectId: runReq.workProjectId ?? null,
            runtimeKind: ANTIGRAVITY_KIND,
            source: resolveAgentResidencySource(runReq.agentId),
            reaperExempt: isResidencyExemptAgent(runReq.agentId),
          },
          async () => {
            const residentEnv = agyGatedEnv({ ...(runReq.env ?? process.env), GEMINI_CLI_TRUST_WORKSPACE: "true" });
            ensureBrowserReadPolicy(residentEnv);
            return openAntigravityResidentSession({
            executableOwner: residentOwner,
            bin,
            args: residentArgs,
            cwd: agyWorkDir,
            env: residentEnv,
            onPersistentMcpScopeClose: (key, owner) => { revokeMcpProxyResidentKey(key, owner); },
            });
          },
        );
      } catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === WORK_PROJECT_RESIDENCY_BUSY_CODE) {
          throw error;
        }
        // An unavailable stream-input protocol is a capability downgrade, not
        // a reason to fail a valid one-shot run.
        events.onStatus("[residency] disabled kind=" + ANTIGRAVITY_KIND + " reason=spawn-failed");
        console.warn("[residency] antigravity degraded to one-shot:", error instanceof Error ? error.message : String(error));
        residentLease = null;
      }
    }
    try {
      if (!residentLease) {
        const failure = await prepareOneShotPrompt();
        if (failure) return { text: "", ownerControlTerminal: "uncertain", turnDelivery: "not-dispatched", failure };
      }
      req.signal?.throwIfAborted();
      const result = await runAgyProcess(residentLease);
      const conversationLost = Boolean(result[AGY_CONVERSATION_LOST]);
      let browserResidentPromoted = false;
      if (residentLease && browserResidentScope && !result.failure && !residentProtocolFallback) {
        try {
          for (const handle of browserResidentScope.handles) {
            const owner = promoteMcpProxyLaunch(handle);
            bindAntigravityPersistentMcpScope(residentLease.session, owner.key, owner.owner);
          }
          browserResidentPromoted = true;
        } catch (error) {
          // A browser scope that cannot be promoted must not leave a live AGY
          // process attached to a one-shot proxy. Discarding below is the safe
          // downgrade; the completed turn itself remains a valid result.
          console.warn("[residency] browser MCP promotion refused:", error instanceof Error ? error.message : String(error));
        }
      }
      if (residentLease) {
        // A completed provider result keeps a live resident reusable. Abort or
        // a dead process is discarded by the pool's alive check, so no broken
        // or per-run authority crosses the next turn. The close reason is the
        // typed lifecycle fact (acp-session-pool.ts discard): a Stop is a
        // shutdown, a healthy process whose browser scope stays one-shot is
        // turn-complete, and only a process bound to a conversation agy no
        // longer holds is an error.
        if (req.signal?.aborted) antigravitySessionPool().discard(residentLease, "shutdown");
        else if (conversationLost) antigravitySessionPool().discard(residentLease, "error");
        else if (browserResidentScope && !browserResidentPromoted) antigravitySessionPool().discard(residentLease, "turn-complete");
        else antigravitySessionPool().release(residentLease);
        residentLease = null;
      }
      if (residentProtocolFallback) {
        // The resident process died or rejected the write before emitting any
        // text/tool activity. Its effect scope is already closed above, so a
        // one-shot retry cannot duplicate an accepted provider action.
        residentProtocolFallback = false;
        const failure = await prepareOneShotPrompt();
        // "not-dispatched" only when the resident never accepted the turn's write; otherwise the delivery is unknown.
        if (failure) return { text: "", ownerControlTerminal: "uncertain", ...(dispatch.attempted ? {} : { turnDelivery: "not-dispatched" as const }), failure };
        req.signal?.throwIfAborted();
        return await runAgyProcess(null);
      }
      return result;
    } catch (error) {
      if (residentLease) {
        antigravitySessionPool().discard(residentLease, req.signal?.aborted ? "shutdown" : "error");
        residentLease = null;
      }
      throw error;
    }
  } finally {
    try { await mcpReconcile.cleanup(); } finally { agyShellGate?.close(); cleanupAgyPrompt(); }
  }

  function runAgyProcess(
    residentLease: AcpSessionLease<AntigravityResidentSession> | null = null,
  ): Promise<AntigravityAttemptResult> {
  const residentSession = residentLease?.session ?? null;
  req.signal?.throwIfAborted();
  /** Nothing of this run reached agy yet: a refusal here is RuntimeTurnDelivery "not-dispatched" (runner.ts). */
  const notDispatched = (): { turnDelivery?: "not-dispatched" } => (dispatch.attempted ? {} : { turnDelivery: "not-dispatched" });
  if (!residentSession) {
    const failure = oneShotWindowsBudgetFailure();
    if (failure) return Promise.resolve({ text: "", ownerControlTerminal: "uncertain", ...notDispatched(), failure });
  }
  // Antigravity는 빈 prompt를 거부하므로 긴 요청만 private 파일 bootstrap으로 우회한다.
  const env = oneShotSpawnEnv();
  // A resident already found its project when it started; a one-shot reads it now.
  if (!residentSession) ensureBrowserReadPolicy(env);
  /*
   * A process started with `--conversation <id>` for this turn (one-shot, or a resident opened for it) resumes the
   * stored conversation. A resident reused from an earlier turn of this key holds its conversation in memory instead.
   */
  const resumesStoredConversation = Boolean(agyResumeId) && (!residentSession || residentLease?.fresh === true);
  if (resumesStoredConversation && antigravityConversationGone(antigravityConversationHome(env), agyResumeId!)) {
    events.onStatus("[runtime-session] resume_failed kind=antigravity reason=session_not_found source=store");
    return Promise.resolve({ text: "", ownerControlTerminal: "uncertain", ...notDispatched(),
      failure: antigravityConversationLostFailure(runReq.locale), [AGY_CONVERSATION_LOST]: { dispatched: dispatch.attempted, replayable: true } });
  }
  const effectBindings = runReq.mcpConfigPath ? preparedMcpBindings(runReq.mcpConfigPath) : [];
  const effectRun = beginAdapterEffectRun({ adapterKind: "antigravity", chatId: runReq.chatId, agentId: runReq.agentId });
  const hostEffects = new Map<string, MainMcpEffectReceipt>(), claimedEffects = new Set<string>();
  const executionClaims: Array<{operationId: string; outputDigest: string | null; receipt: MainMcpEffectReceipt}> = [];
  let hostReceiptOverflow = false;
  const detachEffects = observeMainMcpEffects(effectBindings, receipt => {
    if (hostEffects.size >= 4096 && !hostEffects.has(receipt.id)) { hostReceiptOverflow = true; return; }
    hostEffects.set(receipt.id, receipt);
  });
  const effectCoverage = new AntigravityEffectCoverage(effectRun?.scopeId ?? randomUUID(), (server, tool, args, failed, operationId, outputDigest) => {
    const digest = mcpEffectArgumentsDigest(args);
    // Reconcile the complete closed multiset, not arrival-order/FIFO: concurrent
    // identical requests may finish in reverse order. Any unmatched/pending
    // host request still makes the whole scope incomplete below.
    const candidates = [...hostEffects.values()].filter(row => !claimedEffects.has(row.id) && row.server === server && row.tool === tool && row.argumentsDigest === digest && row.failed === failed);
    const exact = candidates.find(row => outputDigest && mainMcpExecutionCompletion(row, effectBindings)?.outputDigests.includes(outputDigest));
    const receipt = exact ?? candidates[0];
    if (receipt) claimedEffects.add(receipt.id);
    if (exact) executionClaims.push({operationId,outputDigest,receipt:exact});
    return receipt;
  }, () => hostEffects.size - claimedEffects.size + Number(hostReceiptOverflow), attestAntigravityMetadataSteps,
  { structuredAnswerChannel: Boolean(runReq.outputSchema) });
  let effectExitCode: number | null = null, effectStdoutEnded = false;
  return new Promise<AntigravityAttemptResult>((resolve, reject) => {
    const invocationStartedAtMs = Date.now();
    /** Whether an earlier attempt of this run (a dead resident) already reached agy. */
    const dispatchedBefore = dispatch.attempted;

    let child: ReturnType<typeof spawnCli>;
    if (residentSession) {
      child = residentSession.child;
    } else {
      try {
        req.signal?.throwIfAborted();
        const failure = oneShotWindowsBudgetFailure();
        if (failure) { resolve({ text: "", ownerControlTerminal: "uncertain", ...notDispatched(), failure }); return; }
        child = spawnCli(
          bin,
          oneShotSpawnArgs(),
          {
            stdio: ["ignore", "pipe", "pipe"],
            env,
            // 등록 폴더와 반드시 같은 값 — 위 agyWorkDir 주석 참고.
            cwd: agyWorkDir,
            ...detachedSpawnOpts(),
          },
        );
      } catch (error) {
        cleanupAgyPrompt();
        if (residentLease) antigravitySessionPool().discard(residentLease, "error");
        // spawn itself threw: no process exists, so nothing of this attempt reached agy.
        const thrown = error instanceof Error ? error : new Error(String(error));
        reject(dispatchedBefore || req.signal?.aborted ? thrown : preDispatchRefusal(thrown, "antigravity-spawn", "agy_spawn_failed"));
        return;
      }
      dispatch.attempted = true;
      trackRunChild(child);
    }
    // 취소 — Stop 누르면 자식 프로세스 트리 종료.
    const onAbort = () => killCliTree(child);
    if (req.signal) {
      if (req.signal.aborted) killCliTree(child);
      else req.signal.addEventListener("abort", onAbort, { once: true });
    }

    let stdout = "";
    let stderr = "";
    // F55: a resident process settles on the result frame, but agy writes its typed AGY_ERROR line to stderr, a separate pipe
    // that can arrive just after it. An errored turn that named no machine code waits (bounded) for that one line.
    let residentErrorGraceTimer: ReturnType<typeof setTimeout> | undefined;
    let lastEmit = 0;
    /** agy stream-json 누적 상태 — 본문은 text_delta만, 사용량은 DONE에서. */
    const agyState: {
      text: string;
      finalResponse?: string;
      inputTokens: number;
      outputTokens: number;
      cachedInputTokens?: number;
      contextInputTokens?: number;
      usageSteps?: Map<number, { input: number; output: number; cached: number | null; exact: boolean }>;
      usagePairObserved?: boolean;
      deniedTools?: AntigravityDenial[];
      conversationId?: string;
      firstUserInputStepIndex?: number;
      lastAgentResponseStepIndex?: number;
      resultStatus?: string;
      resultConversationId?: string;
      resultError?: string;
      resultErrorCode?: string;
      resultRetryAfterHint?: string;
      schemaBound?: boolean;
      structuredOutput?: string;
    } = { text: "", inputTokens: 0, outputTokens: 0, schemaBound: Boolean(runReq.outputSchema) };
    const announcedDenials = new Set<string>();
    const reportedAgyTools = new Set<string>();
    /** Calls of this run that completed without an error frame and are not pure reads (PURE_READ_TOOL_KINDS): they may have had an effect. */
    const effectfulAgyTools = new Set<string>();
    const stagedAgyGeneratedImageSources = new Set<string>();
    let agyLineBuf = "";
    let settled = false;
    let resultSeen = false;
    /** agy reported another conversation than the one this process was told to resume (the stored one is gone). */
    let conversationLost: { acted: boolean } | null = null;
    // Assigned before either child listener is attached. Resident turns call
    // this on the provider result event; one-shot turns call it on close.
    let settle: (code: number | null) => void = () => {};

    const stdoutDecoder = new StringDecoder("utf8");
    const stderrDecoder = new StringDecoder("utf8");
    const clearAgyHeartbeatOnly = startCliHeartbeat(child, events.onStatus, "agy");
    // ★호스트 소유 침묵 한도(runner.ts startCliSilenceGuard). 이 러너는 도구 시작/끝을 구분해 보고하지 않아 긴 도구를
    //   침묵으로 오인하지 않도록 한도를 도구 상한(90분)과 같게 둔다. 가드는 트리만 죽이고 settle 이 유일한 정산이다.
    const silenceLimitMs = cliToolSilenceWindowMs(req.env ?? process.env);
    const silence = startCliSilenceGuard(child, {
      label: "agy", onStatus: events.onStatus, windowMs: silenceLimitMs, toolWindowMs: silenceLimitMs, kill: () => killCliTree(child),
    });
    const clearAgyHeartbeat = (): void => { clearAgyHeartbeatOnly(); silence.stop(); };
    // ★죽은 자식이 close를 안 보내면 이 실행은 영영 안 끝난다 — runner.ts 주석 참고.
    if (!residentSession) {
      ensureChildCloseAfterExit(child, () => {
        events.onStatus("agy: process exited without closing its output — settling the run");
      });
    }
    const consumeAgyLine = (line: string): void => {
      // A resident process can emit a trailing/duplicate line after its
      // result. The result is the per-turn boundary; never route late data to
      // the next turn's sink.
      if (residentSession && resultSeen) return;
      // Output of a conversation that was stopped because it is not the stored one is never shown or used.
      if (conversationLost && !conversationLost.acted) return;
      const trimmedLine = line.trim();
      if (!trimmedLine) return;
      const normalizedLine = effectCoverage.normalizeLine(trimmedLine);
      effectCoverage.observe(normalizedLine);
      const actedBefore = reportedAgyTools.size > 0 || Boolean(agyState.text) || (agyState.deniedTools?.length ?? 0) > 0;
      // A well-formed JSON line of the wrong shape (e.g. a non-string tool_name) must not throw out of the stdout
      // data listener: that is an uncaughtException in Main. Treat it as noise; the terminal result still decides.
      let step: ReturnType<typeof reduceAgyLine>;
      try { step = reduceAgyLine(normalizedLine, agyState); }
      catch { events.onStatus("agy: ignored an event line with an unexpected shape"); step = {}; }
      /*
       * Two typed protocol facts tell a process told to resume conversation X that X's turns are not there (measured agy
       * 1.4.0): it reports another conversation id (its first `init` event: X was gone and agy opened a new one), or its
       * first `user_input` step is step 0 (X's id was kept but X held no steps, e.g. an emptied store file). Stop it at
       * once, before it answers or uses a tool from an empty context; the turn re-runs fresh with the conversation carried
       * (runPreparedAntigravityResumable). If the run already produced text or a tool step, it may have acted and is never replayed
       * (unattended-session-turns.ts rule 3); it still ends as the typed loss, not as an answer.
       */
      const lostSignal = !resumesStoredConversation || conversationLost ? null
        : agyState.conversationId && agyState.conversationId !== agyResumeId ? "conversation_id"
          : agyState.firstUserInputStepIndex === 0 ? "empty_conversation" : null;
      if (lostSignal) {
        const acted = actedBefore || Boolean(step.tool || step.delta || step.approvalDenied);
        conversationLost = { acted };
        events.onStatus(`[runtime-session] resume_failed kind=antigravity reason=session_not_found source=${lostSignal}${acted ? " acted=1" : ""}`);
        killCliTree(child);
        if (!acted) return;
      }
      // 도구 호출을 화면으로 올린다 — 같은 도구가 진행(ACTIVE)/완료(DONE)로 두 번 오면 같은
      // id 로 갱신된다(ACTIVE 1회 + DONE 1회만 올린다; 반복 ACTIVE는 무시).
      if (step.tool) {
        const key = `${step.tool.id}:${step.tool.done ? "done" : "active"}`;
        if (!reportedAgyTools.has(key)) {
          reportedAgyTools.add(key);
          if (step.tool.done && !step.tool.failed && !(step.tool.kind && PURE_READ_TOOL_KINDS.includes(step.tool.kind))) effectfulAgyTools.add(step.tool.id);
          const toolArtifactPaths = [...(step.tool.artifactPaths ?? [])];
          if (step.tool.done && !step.tool.failed && step.tool.name === "generate_image"
            && runReq.chatId) {
            let imageName: string | undefined;
            try {
              const parsed = JSON.parse(step.tool.args ?? "null") as { ImageName?: unknown } | null;
              if (typeof parsed?.ImageName === "string") imageName = parsed.ImageName;
            } catch {
              // Malformed provider arguments never gain filesystem authority.
            }
            const scope = createHash("sha256")
              .update(`${runReq.chatId}\0${invocationStartedAtMs}`)
              .digest("hex")
              .slice(0, 32);
            const staged = stageFreshAgyGeneratedImage({
              conversationId: agyState.conversationId,
              imageName,
              invocationStartedAtMs,
              destinationRoot: userDataPath("generated-assets", "antigravity", scope),
              home: env.HOME,
              excludedSources: stagedAgyGeneratedImageSources,
            });
            if (staged) {
              stagedAgyGeneratedImageSources.add(staged.sourcePath);
              toolArtifactPaths.push(staged.artifactPath);
              // The image lives outside the run folder; give later steps (uploads,
              // documents) a working-folder copy and say where it is.
              const workspaceCopy = copyGeneratedImageIntoWorkspace({ cwd: runReq.cwd, permission: runReq.permission,
                sourcePath: staged.artifactPath, label: "image" });
              if (workspaceCopy) events.onStatus(`[image] generated image copied to ${workspaceCopy}`);
            }
          }
          const artifactPaths = freshAgyArtifactPaths(toolArtifactPaths, invocationStartedAtMs);
          events.onTool?.(step.tool.name, step.tool.args, step.tool.result, effectCoverage.toolId(step.tool.id), step.tool.failed, artifactPaths,
            undefined, undefined, step.tool.kind);
        }
      }
      /*
       * ★막힌 도구는 **즉시** 말한다. 이 실행은 뒤에서 SUCCESS + 빈 응답으로 끝나기 때문에,
       * 여기서 알리지 않으면 사용자는 아무 일도 일어나지 않은 화면만 보게 된다.
       */
      // The structured `result.denied_actions` field is the source of truth (reduceAgyLine); when the vendor's step-level
      // error wording drifts and no step announced anything, announce from that field instead of staying silent.
      const denial = step.approvalDenied
        ?? (step.activity === "result" && announcedDenials.size === 0
          ? (agyState.deniedTools ?? []).find((d) => d.reason === "approval") : undefined);
      if (denial && !announcedDenials.has(denial.tool)) {
        announcedDenials.add(denial.tool);
        const tool = denial.tool;
        if (denial.reason === "boundary") {
          /*
           * ★승인 시트를 **열지 않는다**. 아무리 승인해도 열리지 않는 경계이기 때문이다.
           * 여기에 시트를 띄우면 사용자는 자기가 풀 수 있는 문제로 오해하고 누른다 —
           * 그리고 아무 일도 일어나지 않는다. 사실만 한 줄로 남기고 실행은 계속 간다.
           */
          const ko = `${tool} 호출이 Antigravity 자체의 보호 경계에 막혔습니다. 이 경계는 Antigravity 안에 고정되어 있어 권한을 올려도 열리지 않습니다. 실행은 계속됩니다.`;
          const en = `${tool} was blocked by Antigravity's own built-in protection boundary. That boundary is fixed inside Antigravity and raising the permission does not open it. The run continues.`;
          events.onNotice?.({
            level: "warning",
            code: "runtime-protected-path",
            message: runReq.locale === "ko" ? ko : en,
            i18n: { ko, en },
          });
        } else {
          // 시트로도 올린다 — onNotice 는 대화에 남는 사실이고, 이건 지금 결정할 자리다.
          const announceApproval = (): void => {
          announceToolDenied({
                ...(runReq.signal ? { signal: runReq.signal } : {}),
            runtime: "antigravity",
            sessionKey: `antigravity:${runReq.chatId ?? runReq.cwd ?? "default"}`,
            tool,
            detail: denial.detail,
            cwd: runReq.cwd,
            deniedBy: "runtime-headless",
          });
          const ko = `승인이 필요한 도구 호출이 자동 거부됐습니다: ${tool}. 이 실행에는 승인할 사람이 붙어 있지 않아 런타임이 스스로 거부한 것이며, 사용자가 거절한 것이 아닙니다. 권한을 올리면 이어서 진행됩니다.`;
          const en = `A tool call needing approval was auto-denied: ${tool}. This run has nobody to approve it, so the runtime denied it itself — you did not reject it. Raising the permission lets it continue.`;
          events.onNotice?.({
            level: "warning",
            code: "approval-required",
            message: runReq.locale === "ko" ? ko : en,
            i18n: { ko, en },
          });
          };
          // A tools-free answer (read permission, antigravityAnswerOnlyRequest) asked for no tool, so a denied call is not an approval
          // the owner could give: nothing is announced for it. Every run with tools allowed announces as before.
          if (agyToolsAllowed) announceApproval();
        }
      }
      const now = Date.now();
      if (step.delta && now - lastEmit > 80 && agyState.text) {
        events.onPartial(agyState.text);
        lastEmit = now;
      } else if (step.activity && now - lastEmit > 5000) {
        // 델타 없는 활동(도구 스텝·생각) — 워치독 시계용. 5초 한도로 소음 억제.
        events.onStatus(`agy: ${step.activity}`);
        lastEmit = now;
      }
      if (step.activity === "result") {
        resultSeen = true;
      }
      if (residentSession && step.activity === "result") {
        // Let the current line finish all reductions/emissions before closing
        // this sink. This also isolates duplicate result lines in the same
        // stdout chunk.
        if (agyState.resultError && !agyState.resultErrorCode && !completeAgyErrorLineSeen(stderr)) {
          residentErrorGraceTimer = setTimeout(() => settle(0), AGY_ERROR_STDERR_GRACE_MS);
        } else queueMicrotask(() => settle(0));
      }
    };
    const consumeAgyText = (text: string): void => {
      // stream-json 라인 파싱 — 델타가 생존 신호이자 본문이다.
      agyLineBuf += text;
      let nl = agyLineBuf.indexOf("\n");
      while (nl >= 0) {
        const line = agyLineBuf.slice(0, nl);
        agyLineBuf = agyLineBuf.slice(nl + 1);
        consumeAgyLine(line);
        nl = agyLineBuf.indexOf("\n");
      }
    };
    if (!residentSession) {
      child.stdout?.on("data", (chunk: Buffer) => { silence.touch(); consumeAgyText(stdoutDecoder.write(chunk)); });
      child.stderr?.on("data", (chunk: Buffer) => {
        silence.touch();
        stderr += stderrDecoder.write(chunk);
      });
    }

    settle = (code: number | null): void => {
      if (settled) return;
      settled = true;
      if (residentErrorGraceTimer) { clearTimeout(residentErrorGraceTimer); residentErrorGraceTimer = undefined; }
      effectExitCode = code;
      // A resident process intentionally keeps stdout open. For coverage,
      // the accepted provider `result` is the per-turn terminal boundary;
      // physical EOF is only the terminal proof for one-shot runs.
      effectStdoutEnded = residentSession
        ? code === 0 && resultSeen
        : child.stdout?.readableEnded === true;
      if (residentSession && !resultSeen && !req.signal?.aborted && !conversationLost
        && !agyState.text && reportedAgyTools.size === 0) {
        // Safe downgrade: no model text or tool frame was accepted, so the
        // failed resident transport has no effect to replay.
        residentProtocolFallback = true;
      }
      // A child may end on a UTF-8 code-point boundary or without a trailing
      // newline. Flush both decoder tails before deciding which result arrived.
      if (!residentSession) {
        consumeAgyText(stdoutDecoder.end());
        stderr += stderrDecoder.end();
        if (agyLineBuf.trim()) {
          consumeAgyLine(agyLineBuf);
          agyLineBuf = "";
        }
      }
      // 프로세스 종료 시 stdout/stderr data 리스너를 제거해 누수 방지(일관성+안전).
      clearAgyHeartbeat();
      if (!residentSession) {
        child.stdout?.removeAllListeners("data");
        child.stderr?.removeAllListeners("data");
      } else if (residentSession.active) {
        residentSession.active = null;
      }
      cleanupAgyPrompt();
      req.signal?.removeEventListener("abort", onAbort);
      if (resultSeen && agyState.usagePairObserved) {
        events.onTerminalObservedUsage?.(agyObservedUsage(agyState));
      }
      if (req.signal?.aborted) {
        reject(abortReasonError(req));
        return;
      }
      // A run stopped on another conversation id: never its text, its conversation id or a saved binding.
      if (conversationLost) {
        resolve({ text: "", ownerControlTerminal: "uncertain", failure: antigravityConversationLostFailure(runReq.locale),
          [AGY_CONVERSATION_LOST]: { dispatched: true, replayable: !conversationLost.acted },
          ...(resultSeen && agyState.usagePairObserved
            ? { observedUsage: agyObservedUsage(agyState) } : {}) });
        return;
      }
      // ★침묵 한도로 호스트가 끝낸 시도 — 이 settle 이 유일한 정산이다(취소는 위에서 처리했고, result 를 받은 턴은 해당 없다).
      if (silence.tripped && !resultSeen) {
        resolve({ text: "", ownerControlTerminal: "uncertain",
          failure: runtimeSilentTimeoutFailure("antigravity", silence.trippedWith?.limitMs ?? silenceLimitMs) });
        return;
      }
      /*
       * ★A turn that ended on a reported error names no machine code on any stream surface: result.error is one sentence,
       * the error_message steps carry no field and AGY_ERROR on stderr is UNKNOWN / gRPC 2 for a safety block and for every
       * other executor failure alike (measured agy 1.4.3, antigravity-conversation-metadata.ts). The typed reason is in the
       * conversation store agy persists: the stop reason of the turn's last answer attempt (11 = CONTENT_FILTER). It is read
       * from that attempt's own step_index, never by words; any miss leaves the failure exactly as it was.
       */
      // F55 (2026-10-21): a typed AGY_ERROR line on stderr (quota, sign-in, brief outage) is the machine value the result
      // frame lacks. Order: the result frame's own code, then this line, then the stop-reason store below.
      if (agyState.resultError) {
        if (!agyState.resultErrorCode) {
          const lineCode = readAntigravityErrorLine(stderr);
          if (lineCode) agyState.resultErrorCode = lineCode;
        }
        const errorStatus = antigravityErrorStatusLine(stderr);
        if (errorStatus) { try { events.onStatus(errorStatus); } catch { /* observer only */ } }
      }
      if (agyState.resultError && !agyState.resultErrorCode && agyState.conversationId
        && agyState.lastAgentResponseStepIndex !== undefined) {
        const stopCode = antigravityStopReasonCode(readAntigravityAnswerStopReason(
          agyState.conversationId, agyState.lastAgentResponseStepIndex, antigravityStoreHomes(env)));
        if (stopCode) agyState.resultErrorCode = stopCode;
      }
      if (code === 0) {
        /*
         * ★exit 0이어도 산출물이 산출물인지 본다 — 표식과 미지원 클라이언트 검사는
         * 예전엔 exit≠0 분기에만 있어서, 조용히 exit 0으로 끝나는 거절이 정상 답이 됐다.
         * (표식 우선, 휴리스틱은 runtime-refusal.ts 한 곳 — 출처를 heuristic으로 남긴다.)
         */
        // ★최종 result.response가 정본 — 델타 누적은 오염될 수 있는 표시용이다.
        // If the final event itself is malformed, prefer a clean accumulated
        // response. If every candidate contains U+FFFD, fail closed instead of
        // persisting a visibly corrupted answer.
        // A `--json-schema` run answers on its typed channel, result.structured_output (the accepted `finish` submission);
        // its result.response is every draft of the turn joined, never the answer. An agy that reports no typed answer
        // keeps the earlier reading.
        const structuredAnswer = runReq.outputSchema ? agyState.structuredOutput : undefined;
        const responseCandidates = (structuredAnswer !== undefined ? [structuredAnswer] : [agyState.finalResponse, agyState.text])
          .filter((value): value is string => typeof value === "string" && value.length > 0);
        const agyBody = responseCandidates.find((value) => !value.includes("\uFFFD"));
        if (responseCandidates.length > 0 && !agyBody) {
          reject(new Error("Antigravity returned malformed UTF-8 output"));
          return;
        }
        const body = agyBody ?? "";
        const trimmed = body.trim();
        // The drafts streamed as partials were not the answer; the last partial is (as Claude's StructuredOutput channel).
        if (structuredAnswer !== undefined && trimmed) events.onPartial(trimmed);
        /*
         * ★승인 거부로 답이 비었으면 성공이 아니다.
         *
         * 실측(agy 1.1.13): 도구가 승인 없이 auto-deny되면 그 스텝만 ERROR로 지나가고,
         * 최종 이벤트는 `status:"SUCCESS", response:""` 로 온다. 그대로 두면 이 실행은
         * "성공했는데 답이 없다"가 되어 화면에 아무것도 남지 않는다 — 사용자에게는
         * 그냥 멈춘 것처럼 보인다.
         *
         * 답이 없고 막힌 도구가 있으면 그 사실을 실패 표식으로 싣는다. 소비자는
         * `failure` 칸으로 판정하므로(runtime-failure 계약) 조용히 지나갈 수 없다.
         */
        const denied = agyState.deniedTools ?? [];
        /*
         * ★read 권한의 빈 실행은 사고가 아니라 **구조**다 — 그렇게 말해야 한다.
         *
         * read 는 agy 에 권한 플래그를 주지 않고(위 antigravityPermissionArgs 주석의 실측),
         * 헤드리스에는 승인할 사람이 없으므로 agy 가 *모든* 도구를 자동 거부한다.
         * `pwd` 조차 막힌다. "승인이 없어 거부됐다"는 문장은 맞지만, 사용자에게는
         * 우연한 사고처럼 들려서 같은 실행을 다시 시키게 만든다. 다시 시켜도 결과는 같다.
         * 이 런타임에서 읽기 권한으로 도구 작업을 시킬 방법은 없으므로, 그 사실과
         * 푸는 길(권한을 올리거나 다른 런타임을 고르기)을 한 문장으로 말한다.
         */
        // 판정 근거는 새로 만들지 않는다 — 도구를 열었는지는 이미 agyToolsAllowed 가 안다.
        const structural = !agyToolsAllowed;
        /*
         * ★런타임이 오류 필드를 보냈으면 실패다. 종류는 별도 machine code로만 고른다.
         *
         * 실측 2026-09-07 (agy 1.1.27, 할당량 소진):
         *   {"event":"result","status":"ERROR","response":"",
         *    "error":"Individual quota reached. … Resets in 25m37s."}
         * 그리고 프로세스는 exit 1 로 끝나고 stderr 는 **비어 있다.** 이 칸을 안 읽던
         * 동안 사용자가 본 것은 `Antigravity CLI exit 1` 한 줄뿐이었다 — 무엇이
         * 문제인지도, 25분 뒤면 풀린다는 것도 없이. 다시 눌러도 같은 줄만 나온다.
         * 오류 필드 자체는 marker다. code가 없으면 사유 문구를 추측하지 않고 refused로 남긴다.
         */
        const resultFailure = antigravityResultFailure(agyState);
        const runtimeSaidWhy = resultFailure
          ? {
            kind: resultFailure.kind,
            message: resultFailure.message,
            runtime: "antigravity" as const,
            source: "marker" as const,
            ...(agyState.resultErrorCode ? { providerCode: antigravityProviderCode(agyState.resultErrorCode) } : {}),
            ...(agyState.resultRetryAfterHint ? { retryAfterHint: agyState.resultRetryAfterHint } : {}),
            exitCode: 0,
          }
          : undefined;
        /*
         * ★막힌 도구가 실행 전체를 죽일지는 **거부의 종류**가 정한다 — 판정은 순수 함수로 꺼냈다.
         * 오너 신고 2026-09-14: agy 에서 grep_search 한 건이 agy 자신의 보호 경계에
         * 막혔을 뿐인데 "auto-denied for missing approval" 로 실행 전체가 refused 로 죽었다.
         * 계약(scripts/test-runtime-failure-contract.cjs)이 이 함수를 직접 부른다.
         */
        // agy's own SUCCESS result is a normal end, settled by the shared rule (R-065): a tool-only run completed with an
        // empty text; only one with neither text nor a reported tool is the empty failure below.
        const agyEnd = settleNormalEnd({ text: trimmed, toolCalls: new Set([...reportedAgyTools].map((key) => key.replace(/:(?:active|done)$/u, ""))).size });
        const deniedOutcome = antigravityEmptyRunOutcome({
          answered: Boolean(trimmed),
          toolsAllowed: !structural,
          denials: denied,
          effectfulToolCalls: effectfulAgyTools.size + (resumeConversation ? 1 : 0),
          locale: runReq.locale,
        });
        const failure = runtimeSaidWhy ?? (deniedOutcome
          ? {
            kind: deniedOutcome.kind,
            message: deniedOutcome.message,
            runtime: "antigravity" as const,
            ...(deniedOutcome.providerCode ? { providerCode: deniedOutcome.providerCode } : {}),
            // 경계 판정은 문구에서 나온다 — 출처를 marker 로 속이지 않는다(runtime-refusal.ts 규약).
            source: deniedOutcome.kind === "empty" && !deniedOutcome.providerCode ? ("heuristic" as const) : ("marker" as const),
          }
          : antigravityExitFailure(body, stderr)
          /*
           * ★답이 없는 성공은 성공이 아니다.
           *
           * agy 는 exit 0 + `status:"SUCCESS"` 로 끝나면서 응답이 비어 있을 수 있다(도구가
           * 조용히 막혔거나 모델이 아무것도 내지 않은 경우). 그동안 이 자리는 실패를 만들지
           * 않았고, 그래서 세 가지가 한꺼번에 일어났다: 화면에 아무 일도 일어나지 않고,
           * 사유가 어디에도 안 남고, **빈 대화가 세션으로 저장됐다.** 다음 턴은 그 세션을
           * 이어받아 히스토리 없이 새 한 줄만 보내므로, 사용자가 "d" 라고 치면 모델은 앞의
           * 2,000자를 본 적 없는 채로 "무엇을 할까요" 라고 되묻는다(실측 보고 2026-09-07).
           *
           * 빈 답은 `empty` 로 표식을 단다: 실패한 턴은 저장되지 않고, 연속 실행은 이 종류를
           * 일시적 실패로 보고 같은 턴을 다시 시도한다.
           */
          ?? (agyEnd.outcome === "empty"
            ? {
              kind: "empty" as const,
              message: runReq.locale === "ko"
                ? "Antigravity 가 아무 답도 내지 않고 실행을 끝냈습니다. 이 턴은 결과로 인정하지 않습니다."
                : "Antigravity ended the run without producing any answer. This turn is not counted as a result.",
              runtime: "antigravity" as const,
              // A tools-free answer (antigravityAnswerOnlyRequest) that produced no text and no tool step: the next runtime answers.
              ...(structural && effectfulAgyTools.size === 0 && !resumeConversation ? { providerCode: READ_ANSWER_ONLY_EMPTY_CODE } : {}),
              source: "exit" as const,
            }
            : undefined));
        /*
         * ★대화 ID 를 저장해야 재개가 다음 턴에 실제로 걸린다. 이 한 줄이 없으면
         * `--conversation` 배선은 영원히 죽은 코드다 — 저장 없이는 되돌릴 ID 가 없다.
         * 실패한 턴은 저장하지 않는다: 답이 없는 대화를 이어가면 다음 턴이 그 실패를
         * 문맥으로 물려받는다.
         */
        if (runReq.chatId && agyFingerprint && agyState.conversationId && !failure) {
          saveRuntimeSession(runReq.chatId, ANTIGRAVITY_KIND, agyState.conversationId, agyFingerprint, { agentId: runtimeSessionOwnerId, isolateOwner: isolateRuntimeSessionOwner });
        }
        const completed = Boolean(resultSeen && agyState.resultStatus === "SUCCESS" && !failure && agyEnd.outcome === "completed"
          && Boolean(agyState.conversationId?.trim())
          && (!agyResumeId || agyState.conversationId === agyResumeId)
          && (!agyState.resultConversationId || agyState.resultConversationId === agyState.conversationId));
        if (completed && stableContext?.delivery && agyState.conversationId) {
          acknowledgeStableTurnContext(stableContext.delivery, { sessionId: agyState.conversationId, acknowledgementId: randomUUID() });
        }
        resolve({
          text: trimmed,
          ownerControlTerminal: completed ? "completed" : "uncertain",
          ...(failure ? { failure } : {}),
          ...(failure && !resumeConversation && structural && !runtimeSaidWhy && deniedOutcome && !deniedOutcome.providerCode && effectfulAgyTools.size > 0
            && agyState.conversationId?.trim() ? { [AGY_ANSWER_ONLY_RESUME]: agyState.conversationId } : {}),
          ...(completed ? normalEndToolEvidence(agyEnd) : {}),
          // The conversation this turn ran on: the common journal acknowledges it as the binding's native handle (NH11).
          ...(!failure && agyState.conversationId?.trim() ? { sessionId: agyState.conversationId } : {}),
          ...(resultSeen && agyState.usagePairObserved
            ? {
              tokens: agyState.outputTokens,
              observedUsage: agyObservedUsage(agyState),
              // The last agent_response step's input: the context the next request starts from (the common 80% rule).
              ...(agyState.contextInputTokens ? { contextInputTokens: agyState.contextInputTokens } : {}),
            }
            : {}),
        });
      } else if (antigravityResultFailure(agyState)) {
        /*
         * ★exit != 0 이어도 런타임이 이유를 말했으면 그 이유가 결과다.
         *
         * 실측(할당량 소진): exit 1 · stderr 비어 있음 · result.error 에만 사유.
         * 예전에는 여기서 `Antigravity CLI exit 1` 로 던져 사유가 통째로 사라졌다.
         * 실패 표식으로 돌려주되, 재시도 종류는 별도 provider code가 있을 때만 구체화한다.
         */
        const resultFailure = antigravityResultFailure(agyState)!;
        const typedFailure: RunnerFailure = {
          kind: resultFailure.kind,
          message: resultFailure.message,
          runtime: "antigravity",
          source: "marker",
          ...(agyState.resultErrorCode ? { providerCode: antigravityProviderCode(agyState.resultErrorCode) } : {}),
          ...(agyState.resultRetryAfterHint ? { retryAfterHint: agyState.resultRetryAfterHint } : {}),
          ...(typeof code === "number" ? { exitCode: code } : {}),
        };
        // The allowance refused the run before agy did anything (no reported tool, no token either way: an empty
        // response and only result.error): the request may go to the person's next connected runtime (runner.ts markProviderUsageRefusalBeforeModel).
        if (reportedAgyTools.size === 0 && !agyState.text && !(agyState.deniedTools?.length) && !runReq.signal?.aborted
          && (!agyState.usagePairObserved || (agyState.inputTokens === 0 && agyState.outputTokens === 0))) markProviderUsageRefusalBeforeModel(typedFailure);
        resolve({
          text: "",
          ownerControlTerminal: "uncertain",
          failure: typedFailure,
          ...(resultSeen && agyState.usagePairObserved
            ? { observedUsage: agyObservedUsage(agyState) }
            : {}),
        });
      } else {
        // Desktop R part 2 (DD sibling of claude-code, codex and ACP): a child the computer's memory shortage ended (a machine fact, runtime/child-death.ts) is that turn's typed cause; any other ending keeps what it had.
        const memoryCause = memoryDeathCause(child, "antigravity");
        resolve({
          text: "",
          ownerControlTerminal: "uncertain",
          failure: memoryCause ?? {
            kind: "exit",
            message: `Antigravity exited without a structured provider failure.${childExitReason(code, stderr) ? ` ${childExitReason(code, stderr)}` : ""}`,
            runtime: "antigravity",
            source: "exit",
            ...(typeof code === "number" ? { exitCode: code } : {}),
          },
        });
      }
    };

    if (!residentSession) {
      child.once("close", (code) => settle(typeof code === "number" ? code : null));
    }
    if (!residentSession) {
      child.once("error", (err) => {
        if (settled) return;
        settled = true;
        clearAgyHeartbeat();
        child.stdout?.removeAllListeners("data");
        child.stderr?.removeAllListeners("data");
        cleanupAgyPrompt();
        req.signal?.removeEventListener("abort", onAbort);
        // A child with no pid never started (ENOENT, EACCES): nothing of this attempt reached agy.
        if (child.pid === undefined && !dispatchedBefore && !req.signal?.aborted) {
          dispatch.attempted = false;
          reject(preDispatchRefusal(err, "antigravity-spawn", "agy_spawn_failed"));
          return;
        }
        reject(err);
      });
    } else {
      residentSession.active = {
        onLine: (line) => { silence.touch(); consumeAgyLine(line); },
        onStderr: (chunk) => {
          silence.touch(); stderr += chunk;
          // The awaited AGY_ERROR line is complete: settle now instead of waiting out the grace.
          if (residentErrorGraceTimer && completeAgyErrorLineSeen(stderr)) {
            clearTimeout(residentErrorGraceTimer); residentErrorGraceTimer = undefined;
            queueMicrotask(() => settle(0));
          }
        },
        onDeath: (code) => settle(code),
      };
      if (!antigravityResidentSessionAlive(residentSession)
        || !writeAntigravityResidentTurn(
          residentSession,
          residentLease?.fresh && !agyResumeId
            ? spawnPrompt
            : resumeTurnInput,
        )) {
        residentSession.active = null;
        settle(null);
      } else {
        dispatch.attempted = true;
      }
    }
  }).then(result => {
    effectRun?.complete(effectCoverage.finish({ exitCode: effectExitCode, stdoutEnded: effectStdoutEnded, cancelled: req.signal?.aborted === true, failed: !!result.failure }));
    if (effectRun && !result.failure) recordMainExecutionProofs({scopeId:effectRun.scopeId,bindings:effectBindings,signal:req.signal,claims:executionClaims});
    // The effort level this process ran at (antigravity-effort.ts); null when this runner set none.
    return { ...result, appliedEffort: effortPlan.applied };
  }, error => {
    effectRun?.complete(effectCoverage.finish({ exitCode: effectExitCode, stdoutEnded: effectStdoutEnded, cancelled: req.signal?.aborted === true, failed: true }));
    throw error;
  }).finally(detachEffects);
  }
};

export const runAntigravity: Runner = async (
  req: RunnerRequest,
  events: RunnerEvents,
): Promise<RunnerResult> => withAgyDispatchAncestry(async () => {
  const dispatch: AntigravityDispatchState = { attempted: false };
  try {
  // Propagate root lifetime through preparation, final pre-spawn checks and
  // the child itself; an inherited detached callback cannot outlive its grant.
  const scheduledSignal = scheduledRootAgySignal(req.signal);
  if (scheduledSignal) req = { ...req, signal: scheduledSignal };
  req.signal?.throwIfAborted();
  // agy 1.1.26 exposes terminal sandboxing and slash-command suppression,
  // but neither removes built-in tools or inherited global MCP servers. A
  // read permission without auto-approval is not a verified no-tools envelope.
  // Refuse before discovery, attachment staging, MCP reconciliation or spawn;
  // trusted invocations retain their existing permission and session contracts.
  // The refusal is the declared limit selectors filter on (shared/runtime-capabilities.ts RUNTIME_REQUEST_LIMITS). A read-only
  // automation (restrictedReadBoundary) is not refused: it runs under its read permission, antigravityPermissionArgs(read).
  const declaredRefusal = runtimeRequestRefusal(ANTIGRAVITY_KIND, { untrustedNoTools: req.untrustedNoTools,
    judgmentOnly: req.judgmentOnly });
  if (req.untrustedNoTools && declaredRefusal === "untrusted_no_tools_unsupported") {
    throw new RuntimeJudgmentRefusal(
      "antigravity",
      req.locale === "ko"
        ? "현재 Antigravity CLI에서 기본 도구와 기존 MCP 서버를 모두 차단하는 격리가 검증되지 않아 비신뢰 실행을 시작할 수 없습니다. 격리 실행을 지원하는 런타임이 필요합니다."
        : "Antigravity CLI has no verified isolation that disables all built-in tools and inherited MCP servers. This untrusted run cannot start; use a runtime with verified isolation.",
    );
  }
  // A step at read permission gets no tool surface and the closing answer-only note with its first send: agy has no read-only tool
  // mode. Callers that can route a step to a runtime that reads with tools do so before dispatch (selection.ts
  // routeReadStepRuntime); every other read step answers in text here, so no read step ends refused.
  req = antigravityAnswerOnlyRequest(req);
  // A gate or script (no install identity) in the account's own HOME: no product mirror can exist (product-home-identity.ts),
  // so the person's CLI is not even probed.
  if (productHomeRefusedOnThisHost(agySpawnHome(req.env ?? process.env))) {
    return { text: "", ownerControlTerminal: "uncertain", turnDelivery: "not-dispatched", failure: { kind: "unavailable",
      runtime: "antigravity", source: "marker", providerCode: "agy_unconfigured_host_personal_home",
      message: "Antigravity would run in the person's own home from a host with no install identity; nothing was started." } };
  }
  const bin = await getBin({ source: req.runtimeSource });
  if (!bin) throw markRefusedBeforeDispatch(new Error(tStatus(req.locale, "errCliMissingAntigravity")));
  const executableIdentity = observeCliExecutableIdentity({
    bin,
    cwd: req.cwd ?? agentRunCwd(),
    env: req.env ?? process.env,
  });
  if (!executableIdentity) throw markRefusedBeforeDispatch(new Error(tStatus(req.locale, "errCliMissingAntigravity")));
  const stagedImages = await stageCliImageAttachments(req);
  const runReq = stagedImages.images.length > 0 ? { ...req, userPrompt: stagedImages.userPrompt } : req;
  if (stagedImages.images.length > 0) {
    events.onStatus(
      tStatus(runReq.locale, "cliImageReady", {
        backend: runReq.backendLabel,
        count: stagedImages.images.length,
      }),
    );
  }
  return await runPreparedAntigravityResumable(
    runReq,
    events,
    executableIdentity.executable,
    executableIdentity.fingerprint,
    executableIdentity.generation,
    stagedImages.directory ? [stagedImages.directory] : [],
    dispatch,
  );
  } catch (error) {
    // Every throw before an agy process started or a resident accepted the turn is a refusal before dispatch
    // (RuntimeTurnDelivery "not-dispatched", runner.ts preDispatchRefusal keeps its innermost machine code): the
    // untrusted/read-boundary refusals, attachment staging, an oversized browser prompt, a task browser scope without
    // its config, a busy resident owner. The graph and the owner's turn then fail with that cause instead of "may have
    // acted". A Stop keeps its abort; an already marked refusal is rethrown as it is.
    if (dispatch.attempted || req.signal?.aborted || runnerRefusedBeforeDispatch(error)) throw error;
    throw preDispatchRefusal(error, "antigravity-prepare", "agy_pre_dispatch_refused");
  }
});

// ---- Rust runtime group (crates/desktop-runtime). The TypeScript originals above keep the *Ts names. ----
export function normalizeAntigravityFailureCode(...args: Parameters<normalizeAntigravityFailureCodeTsSig>): ReturnType<normalizeAntigravityFailureCodeTsSig> {
  return rustRequired("runtime", "runtime.agy.code", (core) => runtimeRust(core, "agy.code", args));
}
/** The Rust date reader takes one local offset: it is exact only where the zone has no daylight-saving change (the TypeScript path answers elsewhere). */
function localOffsetIsFixed(): boolean {
  const year = new Date().getFullYear();
  return new Date(year, 0, 1).getTimezoneOffset() === new Date(year, 6, 1).getTimezoneOffset();
}
export function normalizeAntigravityRetryAfter(...args: Parameters<typeof normalizeAntigravityRetryAfterTs>): ReturnType<typeof normalizeAntigravityRetryAfterTs> {
  return rustCall("runtime", "runtime.agy.retry", () => normalizeAntigravityRetryAfterTs(...args), (core) => runtimeRust(core, "agy.retry", [args[0], -new Date().getTimezoneOffset()]), { eligible: localOffsetIsFixed() });
}
export function readAntigravityErrorLine(...args: Parameters<typeof readAntigravityErrorLineTs>): ReturnType<typeof readAntigravityErrorLineTs> {
  return rustCall("runtime", "runtime.agy.line_code", () => readAntigravityErrorLineTs(...args), (core) => runtimeRust(core, "agy.line_code", args));
}
export function antigravityErrorStatusLine(...args: Parameters<typeof antigravityErrorStatusLineTs>): ReturnType<typeof antigravityErrorStatusLineTs> {
  return rustCall("runtime", "runtime.agy.status_line", () => antigravityErrorStatusLineTs(...args), (core) => runtimeRust(core, "agy.status_line", args));
}
export function antigravityFailureKind(...args: Parameters<antigravityFailureKindTsSig>): ReturnType<antigravityFailureKindTsSig> {
  return rustRequired("runtime", "runtime.agy.kind", (core) => runtimeRust(core, "agy.kind", args));
}
export function antigravityProviderCode(...args: Parameters<antigravityProviderCodeTsSig>): ReturnType<antigravityProviderCodeTsSig> {
  return rustRequired("runtime", "runtime.agy.provider_code", (core) => runtimeRust(core, "agy.provider_code", args));
}
export function antigravityResultFailure(...args: Parameters<antigravityResultFailureTsSig>): ReturnType<antigravityResultFailureTsSig> {
  return settleOutcome(rustRequired("runtime", "runtime.agy.result_failure", (core) => runtimeOutcome(core, "agy.result_failure", args)));
}
export function antigravityExitFailure(...args: Parameters<typeof antigravityExitFailureTs>): ReturnType<typeof antigravityExitFailureTs> {
  return rustCall("runtime", "runtime.agy.exit_failure", () => antigravityExitFailureTs(...args), (core) => runtimeRust(core, "agy.exit_failure", [args[0], args[1]]), { eligible: args[2] === undefined });
}
