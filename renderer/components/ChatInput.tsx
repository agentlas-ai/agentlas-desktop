// 입력창 — Claude Desktop / Codex 스타일 풀 기능:
//   - 텍스트 + 이미지/파일 첨부
//   - + 메뉴 (파일 / 플러그인 / Plan 모드 / Goal 모드)
//   - / 슬래시 커맨드 (자동완성)
//   - @ 멘션 (에이전트 · 프로젝트 · 회사 · 환경변수)
//   - 하단 툴바: 에이전트 칩 · 권한 칩 · 모드 토글 · 보내기
//
// 모드 토글은 V0 UI만 (실제 동작은 V1): plan/goal/permission이 invocation payload로 전달.
"use client";
import { DeleteGoalButton } from "./goal/DeleteGoalButton";
import { GoalPlanSummary } from "@/components/goal/GoalPlanSummary";
import { goalNextWakeLabel, type GoalNextWake } from "@shared/goal-wake";
import { WorkStatus, WorkProgress } from "./WorkProgress";
import goalBarStyles from "./ComposerGoalBar.module.css";
import type { GoalPlanView } from "../../shared/goal-shape";
import { requestGoalPanelOpen } from "./goal/GoalPanel";
import { ComposerDecisionSlot } from "./ComposerDecisionPortal";
import { PopupSteps } from "./Popup";
import { OneVoiceInputHelp } from "./one/OneVoiceInputHelp";
import { runtimeProviderLabel } from "@/lib/runtime-provider-label";
import { ContextBreakdown } from "./ContextBreakdown";
import { memo, useId, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { positionComposerMenu } from "./composer/position-menu";
import { useSlashPicker } from "./composer/SlashPicker";
import { readChatPermission, writeChatPermission } from "@/lib/chat-permission";
import { WorkResumeDialog } from "@/components/composer/WorkResumeDialog";
import { WorkPluginsDialog } from "@/components/composer/WorkPluginsDialog";
import { WorkUsageDialog } from "@/components/composer/WorkUsageDialog";
import { goalArgumentHint, extraLocalArgument, resumeQuery, hasPermissionArgument, modelArgument, modelArgumentHint, renameArgument, namedSession, needsArguments, unavailableLocalCommand, workMode } from "@/lib/work-commands";
import type { FirstPhotoMessage } from "@/lib/new-chat-start";
import type {
  ImageAttachment,
  HubAgentBookmark,
  AppFactoryAppRecord,
  InstalledAgent,
  InstalledFirm,
  Project,
  RuntimeStatus,
} from "@/lib/types";
import { useRouter } from "next/navigation";
import { CONTEXT_MANAGED_BY } from "@shared/models";
import { goalObjectiveDisplay } from "@shared/auto-goal";
import { confinementChipText, platformOfNavigator, unconfinedWriteWarning } from "@shared/runtime-confinement";
import { goalDisplayState, GOAL_OWNER_REVIEW_REASONS } from "@shared/goal-display-state";
import { runtimeEffectiveModelId, runtimeModelDisplayLabel } from "./dashboard/RuntimeModelPicker";
import type { OrchestrationTarget, Recommendation, RecExecChoice, RecRouterAgent } from "@shared/types";
import { buildAppRoutePrompt, parseAppSlashRoute, type AgentlasAppDefinition } from "@/lib/apps";
import { callableHubBookmarks } from "@/lib/hub-bookmark-events";
import { installedAgentMentionTarget } from "@/lib/mention-orchestration-target";
import { mentionAtCaret, pickAgent } from "@/lib/composer-agent-pick";
import { registerComposerControls } from "@/lib/composer-control-bus";
import { pickLocalized, useT, type Locale } from "@/lib/i18n";
import { readComposerDraft, writeComposerDraft } from "@/lib/composer-draft-storage";
import { loadChatSkillPluginMentions, matchingSkillPluginMentions, type SkillPluginMention } from "@/lib/skill-plugin-mentions";
import { ipc, grantForDroppedFile, grantForPastedAttachment } from "@/lib/ipc";
import { noteComposing } from "@/lib/composing";
import { fitImageUnder } from "@/lib/attachment-image-fit";
import { useComposerMenuExtensions, type ComposerMenuExtension, type ComposerMenuItem } from "@/lib/composer-menu-extensions";
import { useChatAlwaysApproval, type ChatAlwaysApprovalControl } from "@/lib/use-chat-always-approval";
import { chatFilesBridge, recoverChatFiles, formatChatFileSize, type ChatFileDraft, type StoredChatFile } from "@/lib/chat-files";
import { MediaStrip, mediaKindOf, type MediaStripItem } from "./media/MediaStrip";
import { useComposerEnter } from "@/lib/use-composer-enter";
import { useToolbarFit } from "@/lib/use-toolbar-fit";
import { useWorkspacePane } from "./space/pane-context";

type ModelOption = { id: string; label: string; tag?: string };

function isOrchestrationTarget(value: unknown): value is OrchestrationTarget {
  if (!value || typeof value !== "object") return false;
  const target = value as Record<string, unknown>;
  const source = target.source;
  const entityKind = target.entityKind;
  if (source === "local") {
    if (entityKind === "agent") return typeof target.agentId === "string" && target.agentId.trim().length > 0;
    if (entityKind === "team") return typeof target.firmId === "string" && target.firmId.trim().length > 0;
    return false;
  }
  return (
    (source === "cloud" || source === "hub") &&
    (entityKind === "agent" || entityKind === "team") &&
    typeof target.slug === "string" &&
    target.slug.trim().length > 0
  );
}

const CLI_LABEL: Record<string, string> = {
  "claude-code": "Claude Code",
  codex: "Codex",
  antigravity: "Antigravity",
  grok: "Grok",
  agentlas: "Agentlas",
};

/** 로컬 OpenAI 호환 런타임 표시명(서버가 모델을 노출). */
const LOCAL_RUNTIME_LABEL: Record<string, string> = {
  ollama: "Ollama",
  lmstudio: "LM Studio",
  mlx: "MLX",
  "agentlas-local": "Agentlas Local · On-device",
};

/** 모델 칩에 보일 라벨 — 현재 모델 라벨(opts에서) 또는 런타임 기본명. */
function modelChipLabel(s: RuntimeStatus, opts: ModelOption[]): string {
  // 선택이 비어 있으면 그 런타임이 실제로 돌 모델 이름을 쓴다("기본값" 문구 없음). 모르면 엔진 이름만.
  const effective = runtimeEffectiveModelId(s, opts);
  const label = effective
    ? runtimeModelDisplayLabel(s, "en", opts)
    : null;
  const localName = LOCAL_RUNTIME_LABEL[s.kind];
  if (localName) return label ? `${localName} · ${label}` : localName;
  if (s.kind === "byok") return label ? `(API) ${label}` : "(API)";
  const base = CLI_LABEL[s.kind] ?? s.kind;
  return label ? `${base} · ${label}` : base;
}

function effortOptionsForModel(runtime: RuntimeStatus): Array<{ id: string; label: string }> {
  const perModel = runtime.model
    ? runtime.allocationModelProfiles?.[runtime.model]?.efforts
    : undefined;
  if (perModel && perModel.length > 0) {
    const labels: Record<string, string> = {
      none: "None", minimal: "Minimal", low: "Low", medium: "Medium",
      high: "High", xhigh: "Extra high", max: "Max", ultra: "Ultra",
    };
    return perModel.map((id) => ({
      id,
      label: labels[id] ?? id.charAt(0).toUpperCase() + id.slice(1),
    }));
  }
  return runtime.efforts ?? [];
}
import {
  IconAlertTriangle,
  IconApps,
  IconArrowUp,
  IconSearch,
  IconAtSign,
  IconBuilding,
  IconCheck,
  IconChat,
  IconChevronDown,
  IconChevronRight,
  IconClose,
  IconPause,
  IconEdit,
  IconTrash,
  IconFileUp,
  IconFolder,
  IconKey,
  IconLayers,
  IconMoreHorizontal,
  IconNetwork,
  IconPaperclip,
  IconPlus,
  IconRefresh,
  IconRoute,
  IconShield,
  IconSparkles,
  IconTarget,
  IconUsers,
} from "@/components/Icon";

type TFunction = ReturnType<typeof useT>["t"];

interface PreviewedImage extends ImageAttachment {
  dataUrl: string;
  name: string;
}

interface MentionContext {
  agents: InstalledAgent[];
  /** Saved public Hub routing references. They are borrowed, never presented as installed/owned. */
  hubBookmarks?: HubAgentBookmark[];
  projects: Project[];
  firms: InstalledFirm[];
  apps: AgentlasAppDefinition[];
  generatedApps?: AppFactoryAppRecord[];
  envKeys: string[]; // 등록된 env 키 (Library > Environment에서 add한)
}

interface SendOptions {
  quotedClaudeCommand?: boolean;
  images?: ImageAttachment[];
  files?: ChatFileDraft[];
  recoveredFiles?: StoredChatFile[];
  /** 사용자가 활성화한 모드 — 백엔드 invocation에 전달 (V1) */
  planMode?: boolean;
  goalMode?: boolean;
  permissions?: PermissionLevel;
  appsGenerateMode?: boolean;
  taskForceTargets?: OrchestrationTarget[];
  /** Keep the current chat roster first; recruit from Agent Hub/Cloud only on a real capability gap. */
  sessionRouting?: boolean;
  /** Explicit per-turn preference. Undefined leaves the decision to One/the task controller. */
  stormbreakerMode?: boolean;
}

interface StagedSteeringDraft {
  text: string;
  opts: SendOptions;
  previewDataUrl?: string;
  attachmentCount: number;
}

interface ChatComposerDraftCache {
  restoredGroup?: string;
  recoveredFiles?: StoredChatFile[];
  input: string;
  stagedSteering: StagedSteeringDraft | null;
}

// Route changes unmount TaskCockpit/ChatInput. Keep the full staged steering
// payload in renderer memory for same-window navigation, and mirror plain text
// to local storage (lib/composer-draft-storage.ts) so a renderer refresh or a closed window cannot silently eat an unfinished
// sentence. Attachments stay memory-only: serialising multi-megabyte images to
// Web Storage would block the renderer and recreate the typing jank this cache
// is meant to remove.
const CHAT_COMPOSER_DRAFT_STORAGE_PREFIX = "agentlas.chat-composer-draft.v1:";
const chatComposerDraftCache = new Map<string, ChatComposerDraftCache>();

function readChatComposerDraft(chatId: string | null): ChatComposerDraftCache {
  if (!chatId) return { input: "", stagedSteering: null };
  const cached = chatComposerDraftCache.get(chatId);
  if (cached) return cached;

  // Local storage, not session storage: a window closed to the tray and opened again must still hold the unsent words (DX7-B B4).
  const input = readComposerDraft(`${CHAT_COMPOSER_DRAFT_STORAGE_PREFIX}${chatId}`, "input");
  const restoredGroup = readComposerDraft(CHAT_COMPOSER_DRAFT_STORAGE_PREFIX + chatId, "restoredGroup") || undefined;
  const restored = { input, stagedSteering: null, restoredGroup };
  chatComposerDraftCache.set(chatId, restored);
  return restored;
}

function writeChatComposerDraft(chatId: string | null, patch: Partial<ChatComposerDraftCache>) {
  if (!chatId) return;
  const current = readChatComposerDraft(chatId);
  const next = { ...current, ...patch };
  chatComposerDraftCache.set(chatId, next);
  writeComposerDraft(`${CHAT_COMPOSER_DRAFT_STORAGE_PREFIX}${chatId}`, "input", next.input, Date.now(), next.restoredGroup);
}

/** popover에 그릴 한 행 + 평탄화 인덱스용 메타. group은 같은 헤더 아래로 그룹핑되지만 인덱스는 flat. */
interface AutocompleteOption {
  /** 안정적 key */
  key: string;
  /** 노출 그룹 헤더 — 같은 group끼리 헤더 한 번만 노출 */
  group?: string;
  title: string;
  subtitle?: string;
  /** 아이콘은 popover에서 일괄 매핑 (group으로 결정) */
  kind: "app" | "agent" | "hub" | "firm" | "project" | "env" | "plugin" | "extension";
  /** 선택 시 입력창에 치환할 토큰 */
  replacement: string;
  /** Explicit turn-only sub-agent target. It never changes the One/Task controller. */
  target?: OrchestrationTarget;
}

type PermissionLevel = "read" | "write" | "full";
type AppGenerateChoice = "dedicated" | "chat";
// Optional per-turn preferences. An untouched toggle is deliberately omitted:
// One/the task controller keeps its own judgment instead of receiving OFF.
type HepToggleId = "stormbreaker" | "recommend";
type ChatInputLayer = "plus" | "permission" | "model" | "context" | "status" | "agent-picker" | "apps-question" | "hep";

const HEP_TOGGLES: Array<{
  id: HepToggleId;
  labelKo: string;
  labelEn: string;
  titleKo: string;
  titleEn: string;
}> = [
  {
    id: "recommend",
    labelKo: "세션 팀 자동 보강",
    labelEn: "Dynamic session team",
    titleKo: "현재 세션 팀을 먼저 쓰고, 역량이 부족할 때만 에이전트 허브·클라우드에서 보강",
    titleEn: "Use the current session team first, then recruit from Agent Hub or Cloud only for a capability gap",
  },
  {
    id: "stormbreaker",
    labelKo: "Stormbreaker",
    labelEn: "Stormbreaker",
    titleKo: "Stormbreaker 견고-실행: 검증·복구 루프로 끝까지",
    titleEn: "Stormbreaker robust run: verify/repair loop to completion",
  },
];

// Stormbreaker 워닝 버블 — 처음 Stormbreaker 로 보낼 때 1회만(보내기는 막지 않는다). per-device 선호라 localStorage(설정 스토어 아님).
const STORM_WARNING_DISMISSED_KEY = "agentlas.stormbreaker.warning.dismissed";
function isStormWarningDismissed(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(STORM_WARNING_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}
function dismissStormWarning() {
  try {
    window.localStorage.setItem(STORM_WARNING_DISMISSED_KEY, "1");
  } catch {
    // ignore
  }
}

interface BottomQuestionOption {
  id: AppGenerateChoice;
  title: string;
  description: string;
  shortcut: string;
}

/** 자동 라우팅이 멈추는 경우: 적합 에이전트가 없어 빌드를 제안한다. */
interface AutoRouteGate {
  kind: "build";
  text: string;
  opts: SendOptions;
  routerAgent?: RecRouterAgent;
  /** 엔진이 준 사유. */
  reason?: string;
}

function ChatInputComponent({
  onSend,
  onSessionAction,
  copyAnswer,
  onRename,
  onArchive,
  onResumeChat,
  onRecommendPreview,
  onRecommendExecute,
  onStop,
  busy,
  disabled,
  canSubmit,
  onHeldSubmit,
  submitBlockedReason,
  disabledReason,
  context,
  runtime,
  modelOptions,
  onSelectModel,
  onSelectEffort,
  runtimeControls,
  onOpenModel,
  commandRuntimeKind,
  statusModel,
  tokensUsage,
  activeAgentId,
  activeProjectId,
  stopRequested = false,
  showModeToggles = false,
  continuousMode = false,
  swarmMode = false,
  goalActive,
  goalPending = false,
  onToggleGoal,
  progressLabel,
  goalCriteria,
  goalPlan,
  goalRunStatus,
  goalPauseReason,
  goalBlockedReason,
  goalStatusStale = false,
  onResumeGoal,
  onPauseGoal,
  onEditGoal,
  goalBarPlacement = "composer",
  onToggleContinuous,
  onToggleSwarm,
  queuedCount = 0,
  prefillText = null,
  firstPhotoMessage = null,
  appendDraftRequest = null,
  activeChatId = null,
  placeholder,
  projectOrchestration = false,
}: {
  onSend: (text: string, opts?: SendOptions, onPrepared?: (ready: boolean) => void, confirmCommand?: () => Promise<boolean>) => void;
  /** Button-only session actions. They are never represented as chat commands. */
  copyAnswer?: string;
  onResumeChat?: (id: string) => void;
  onArchive?: () => Promise<boolean | null>;
  onRename?: (title: string) => Promise<boolean>;
  onSessionAction?: (action: "new" | "clear", title?: string) => void;
  /** 추천 토글 ON 시 보내기 전에 라우터 미리보기를 요청 — 정규화된 추천을 반환(없으면 null). */
  onRecommendPreview?: (text: string) => Promise<Recommendation | null>;
  /** 추천 시트에서 고른 실행 경로를 디스패치(에이전트 전환/네트워크/파이프라인/그냥보내기). */
  onRecommendExecute?: (choice: RecExecChoice, text: string, opts: SendOptions) => void;
  /** 진행 중 실행 취소 — 제공되면 busy일 때 전송 버튼이 정지 버튼으로 변신(Esc도 정지). */
  onStop?: () => void;
  /** 상단/멘션에서 명시적으로 선택된 현재 에이전트. 바뀌면 자동추천 라우팅을 끈다. */
  activeAgentId?: string | null;
  /** 정지 요청이 이미 눌린 상태 — 중복 클릭과 불확실한 UI를 막는다. */
  stopRequested?: boolean;
  busy: boolean;
  disabled?: boolean;
  /** Check immediately before dispatch/clearing, including after async recommendations. */
  canSubmit?: () => boolean;
  /**
   * A send pressed while `canSubmit` says the conversation is not ready for a moment (a model pick still on its way to Main) is not refused
   * and does not grey the button: the parent waits and calls `again` when it has settled (or after its own limit), and the composer then sends
   * what it holds at that moment. The parent returns a function that drops the wait. Absent = the press is ignored, as before.
   */
  onHeldSubmit?: (again: () => void) => () => void;
  /** Submission-only hold: typing, attachments and Stop remain available. */
  submitBlockedReason?: string | null;
  /** Why `disabled` is on, when the parent knows (the conversation's agent is no longer installed); absent = the general sentence. */
  disabledReason?: string | null;
  context?: MentionContext;
  /** 활성 런타임 — 모델/작업량 picker용. */
  runtime?: RuntimeStatus | null;
  /** 실시간 조회된 모델 목록 (runtime.listModels). */
  modelOptions?: ModelOption[];
  /** 모델 선택 — "" 이면 런타임 자체 설정 사용(--model 미전달). */
  onSelectModel?: (id: string) => void;
  /** 작업량 선택 — "" 이면 기본. claude-code 전용. */
  onSelectEffort?: (id: string) => void;
  /** The chat-scoped cross-provider picker; supplied by the native Work surface. */
  runtimeControls?: ReactNode;
  onOpenModel?: (argument?: string) => boolean;
  commandRuntimeKind?: RuntimeStatus["kind"];
  statusModel?: string | null;
  /** 화면에 복원된 대화 기록의 논리 토큰 추정치. 물리 모델 창 점유율이 아니다. */
  tokensUsage?: { current: number };
  /** 실행 모드 토글 노출 여부(division 챗은 숨김). + 메뉴에 "계속 라이브로"·"스웜"을 넣는다. */
  showModeToggles?: boolean;
  /** 계속 라이브로(continuousMode) 현재 상태 + 토글. */
  continuousMode?: boolean;
  onToggleContinuous?: () => void;
  /** persistent goal(chats.goal_id) 현재 상태 + 토글 — 제공되면 goal 칩은 DB 영속
   *  상태를 따르는 controlled 모드가 되고(새로고침에도 유지), 칩 ×는 명시적 목표
   *  종료(onToggleGoal)를 부른다. 미제공 표면은 기존 per-turn 로컬 상태 그대로. */
  goalActive?: boolean;
  goalPending?: boolean;
  onToggleGoal?: () => void;
  /** Current work label/start time for the Codex-style feedback strip above the composer. */
  progressLabel?: string;
  /** Host-owned success contract. Steering never changes this list. */
  goalCriteria?: string[];
  /** Main-owned goal shape decision (single tactic / list / mission tree) and the current tactic. */
  goalPlan?: GoalPlanView | null;
  /** Durable Desktop long-run state. Paused runs require an explicit resume. */
  goalRunStatus?: string;
  goalPauseReason?: string | null;
  goalBlockedReason?: string | null;
  /** Main Goal observation failed; do not expose actions from the old snapshot. */
  goalStatusStale?: boolean;
  onResumeGoal?: () => void;
  onPauseGoal?: () => void;
  /** Replace the stopped Goal contract with a user-authored revision. */
  onEditGoal?: (objective: string) => Promise<boolean>;
  /** "none": the screen shows its one Goal surface elsewhere (Work puts it above the conversation; owner
   * 2026-10-04 "골 하나만 해라 아래 챗창에 붙은 골을 지워"). The goal toggle stays in the composer. */
  goalBarPlacement?: "composer" | "none";
  /** 스웜(swarmMode) 현재 상태 + 토글. */
  swarmMode?: boolean;
  onToggleSwarm?: () => void;
  /** 실행 중 steering 큐에 대기 중인 메시지 수 — 0보다 크면 "대기 중" 표시. */
  queuedCount?: number;
  /** 외부 프리필(프롬프트 저장소 seedOnly) — 입력창이 비었을 때 1회 주입, 전송은 사용자가. */
  prefillText?: string | null;
  firstPhotoMessage?: FirstPhotoMessage | null;
  appendDraftRequest?: {
    id: string; chatId: string; text: string; recovered?: { files: StoredChatFile[]; images?: ImageAttachment[] };
  } | null;
  /** 현재 채팅 id — 바뀌면 세션 전용 실행 상태(추천 시트·모드 토글)를 리셋해 세션 간 누수 방지. */
  activeChatId?: string | null;
  /** Product-surface specific result prompt. */
  placeholder?: string;
  /** Project Work owns staffing automatically; legacy execution modes are not composer choices here. */
  projectOrchestration?: boolean;
  /** Owning project, retained for callers that also use project orchestration. */
  activeProjectId?: string | null;
}) {
  const { t, locale } = useT();
  const router = useRouter();
  const alwaysApproval = useChatAlwaysApproval(activeChatId);
  const initialDraftRef = useRef<ChatComposerDraftCache | null>(null);
  if (initialDraftRef.current === null) initialDraftRef.current = readChatComposerDraft(activeChatId);
  const [input, setInputState] = useState(initialDraftRef.current.input);
  // Legacy staged adjustments are deliberately discarded: a busy composer now
  // sends its steering instruction directly, like Codex.
  const [stagedSteering, setStagedSteeringState] = useState<StagedSteeringDraft | null>(null);
  const activeChatIdRef = useRef<string | null>(activeChatId);
  const [localNotice, setLocalNotice] = useState("");
  function setInput(next: string | ((current: string) => string)) {
    setLocalNotice("");
    if (typeof next === "string") {
      writeChatComposerDraft(activeChatIdRef.current, { input: next });
      setInputState(next);
      return;
    }
    setInputState((current) => {
      const resolved = next(current);
      writeChatComposerDraft(activeChatIdRef.current, { input: resolved });
      return resolved;
    });
  }
  function setStagedSteering(next: StagedSteeringDraft | null) {
    writeChatComposerDraft(activeChatIdRef.current, { stagedSteering: next });
    setStagedSteeringState(next);
  }
  const [images, setImages] = useState<PreviewedImage[]>([]);
  // 비이미지 첨부 — 내용 업로드가 아니라 경로 참조(capability). 파일·폴더·영상 공통.
  const [recoveredFiles, setRecoveredFiles] = useState<StoredChatFile[]>(initialDraftRef.current.recoveredFiles ?? []);
  const [restoredGroup, setRestoredGroup] = useState(initialDraftRef.current.restoredGroup);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  function changeRecoveredFiles(files: StoredChatFile[]) {
    setRecoveredFiles(files);
    setRestoreFailed(false);
    setRestoredGroup(files[0]?.groupId);
    writeChatComposerDraft(activeChatIdRef.current, { recoveredFiles: files, restoredGroup: files[0]?.groupId });
  }
  // A reopened photo draft must never silently become a text-only send.
  useEffect(() => {
    if (!activeChatId || !restoredGroup || recoveredFiles.length ||
        readChatComposerDraft(activeChatId).restoredGroup !== restoredGroup) return;
    let disposed = false;
    const bridge = chatFilesBridge();
    if (!bridge) { setRestoreFailed(true); return; }
    void recoverChatFiles(bridge, activeChatId, restoredGroup).then(({ files }) => {
      if (!disposed && activeChatIdRef.current === activeChatId &&
          readChatComposerDraft(activeChatId).restoredGroup === restoredGroup) changeRecoveredFiles(files);
    }).catch(() => { if (!disposed) setRestoreFailed(true); });
    return () => { disposed = true; };
  }, [activeChatId, restoredGroup, recoveredFiles.length, restoreAttempt]);
  const [fileGrants, setFileGrants] = useState<ChatFileDraft[]>([]);
  const preparingFiles = useRef<symbol | null>(null);
  const [savingFiles, setSavingFiles] = useState(false);
  const fileReads = useRef<Promise<void> | null>(null);
  const [readingFiles, setReadingFiles] = useState(false);
  // Thumbnails of picked pictures/videos, keyed by grant token (never sent; the draft itself goes to Main as before).
  const [filePreviews, setFilePreviews] = useState<ReadonlyMap<string, string>>(() => new Map());
  useEffect(() => {
    const live = new Set(fileGrants.map((item) => item.grant.scope.token));
    const stale = [...filePreviews.entries()].filter(([token]) => !live.has(token));
    if (!stale.length) return;
    for (const [, url] of stale) URL.revokeObjectURL(url);
    setFilePreviews((current) => new Map([...current].filter(([token]) => live.has(token))));
  }, [fileGrants, filePreviews]);
  // 붙여넣은 긴 텍스트 — 입력창을 채우지 않고 에셋 칩으로 접어 동봉.
  const [pastedTexts, setPastedTexts] = useState<Array<{ name: string; text: string }>>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  // 메뉴는 한 번에 하나만 열린다. 서로 독립된 boolean을 두면 권한/모델/컨텍스트가
  // 동시에 겹치고, 바깥 클릭 처리도 "어느 메뉴 안인가"를 구분하지 못한다.
  const [activeLayer, setActiveLayer] = useState<ChatInputLayer | null>(null);
  function setLayerOpen(layer: ChatInputLayer, next: boolean | ((open: boolean) => boolean)) {
    setActiveLayer((current) => {
      const open = current === layer;
      const shouldOpen = typeof next === "function" ? next(open) : next;
      if (shouldOpen) return layer;
      return open ? null : current;
    });
  }
  // A receipt card's "Raise the permission" opens this conversation's permission menu (lib/composer-control-bus.ts); a disabled composer offers none.
  useEffect(() => (activeChatId && !disabled ? registerComposerControls(activeChatId, { openPermission: () => setLayerOpen("permission", true) }) : undefined), [activeChatId, disabled]); // eslint-disable-line react-hooks/exhaustive-deps
  const plusOpen = activeLayer === "plus";
  const agentPickerOpen = activeLayer === "agent-picker";
  const permOpen = activeLayer === "permission";
  const modelOpen = activeLayer === "model";
  const contextMenuOpen = activeLayer === "context";
  const statusOpen = activeLayer === "status";
  const contextTitle = statusOpen ? (locale === "ko" ? "대화 상태" : "Session status") : t("chatinput.context.menu_title");
  const appsGenerateQuestionOpen = activeLayer === "apps-question";
  const hepOpen = activeLayer === "hep";
  const setPlusOpen = (next: boolean | ((open: boolean) => boolean)) => setLayerOpen("plus", next);
  const setAgentPickerOpen = (next: boolean | ((open: boolean) => boolean)) => setLayerOpen("agent-picker", next);
  const setPermOpen = (next: boolean | ((open: boolean) => boolean)) => setLayerOpen("permission", next);
  const setModelOpen = (next: boolean | ((open: boolean) => boolean)) => setLayerOpen("model", next);
  const setContextMenuOpen = (next: boolean | ((open: boolean) => boolean)) => setLayerOpen("context", next);
  const setAppsGenerateQuestionOpen = (next: boolean | ((open: boolean) => boolean)) => setLayerOpen("apps-question", next);
  const setHepOpen = (next: boolean | ((open: boolean) => boolean)) => setLayerOpen("hep", next);

  // 외부 프리필 — 입력창이 비어있을 때만 채운다(입력 중 내용 덮어쓰기 금지).
  useEffect(() => {
    if (prefillText && prefillText.trim() && !input.trim()) {
      setInput(prefillText);
    }
    // input을 deps에 넣지 않는다 — 프리필 값이 바뀔 때만 1회 시도.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillText]);
  const [plusSubmenu, setPlusSubmenu] = useState<PlusSubmenu>(null);
  const menuExtensions = useComposerMenuExtensions();
  const [planMode, setPlanMode] = useState(false);
  const [goalMode, setGoalMode] = useState(false);
  // goal 칩의 유효 상태 — 부모가 DB 영속 상태(goalActive/onToggleGoal)를 주면 그것이
  // 진실이고(useState는 새로고침에 사라진다), 아니면 기존 per-turn 로컬 상태.
  const goalControlled = typeof onToggleGoal === "function";
  const effectiveGoalMode = goalControlled ? goalActive === true : goalMode;
  const [switchingGoal, setSwitchingGoal] = useState(false);
  const goalPaused = goalRunStatus === "paused";
  const goalBlocked = goalRunStatus === "blocked";
  const goalOn = effectiveGoalMode && !goalPaused && !goalBlocked &&
    !["pausing", "failed", "cancelled", "cancelling", "completed"].includes(goalRunStatus ?? "");
  const canResumeGoal = (goalPaused && !/^budget(?:_|$)/.test(goalPauseReason ?? "")) ||
    (goalBlocked && (goalBlockedReason === "goal_wait_ongoing_authority_required" ||
      GOAL_OWNER_REVIEW_REASONS.has(goalBlockedReason ?? "")));
  const goalUnavailable = activeProjectId === null && !effectiveGoalMode
    ? (locale === "ko" ? "목표는 프로젝트 안의 세션에서만 쓸 수 있어요" : "Goals work only in a session inside a project")
    : goalPending || switchingGoal || goalRunStatus === "pausing" || goalRunStatus === "cancelling"
    ? (locale === "ko" ? "목표 상태 변경 중" : "Updating goal")
    : goalStatusStale || (goalControlled && effectiveGoalMode &&
        (goalOn ? !onPauseGoal : !canResumeGoal || !onResumeGoal || busy))
    ? (locale === "ko" ? "목표 패널에서 현재 상태를 확인하세요" : "Check the goal panel for its current status")
    : undefined;
  const goalAction = goalUnavailable ?? (goalOn
    ? (goalControlled && goalRunStatus ? (locale === "ko" ? "목표 일시정지" : "Pause goal") : (locale === "ko" ? "목표 끄기" : "Turn off goal"))
    : (effectiveGoalMode ? (locale === "ko" ? "목표 이어가기" : "Resume goal") : (locale === "ko" ? "목표 켜기" : "Turn on goal")));
  // Keep explicit End separate from both switches. Turning off a saved goal only pauses it.
  const changeGoal = async (next: boolean) => {
    if (goalUnavailable || next === goalOn) return;
    if (!goalControlled) { setGoalMode(next); return; }
    setSwitchingGoal(true);
    try {
      if (!effectiveGoalMode) await onToggleGoal?.();
      else if (next) await onResumeGoal?.();
      else await onPauseGoal?.();
    } finally { setSwitchingGoal(false); }
  };
  const toggleGoalMode = (next: boolean) => {
    if (goalControlled) onToggleGoal?.();
    else setGoalMode(next);
  };
  // 다중선택·지속 모드 토글(에이전트 찾기/Stormbreaker). 전송해도 유지된다.
  // "▾ HEP로 실행" (WP-D10): a choice applies to the one message it sends and leaves nothing behind (no chip, no standing mode).
  const hepOnceRef = useRef<HepToggleId | null>(null);
  const heldHepRef = useRef<HepToggleId | null>(null);
  // Stormbreaker를 처음 켤 때 뜨는 비용/시간 경고 버블. dismiss하면 다시 안 뜸.
  const [showStormWarning, setShowStormWarning] = useState(false);
  // 자동 라우팅(알아서 에이전트 부르기) — 묻지 않고 바로 라우팅한다(codex hep-network 동작과 동일).
  const [autoRouting, setAutoRouting] = useState(false);
  // 게이트 바텀시트는 적합 에이전트가 없을 때 빌드 제안을 표시한다.
  const [gateSheet, setGateSheet] = useState<AutoRouteGate | null>(null);
  const [appsGenerateMode, setAppsGenerateMode] = useState(false);
  const [selectedAgentIds, setSelectedAgentIds] = useState<Set<string>>(new Set());
  const [turnCalls, setTurnCalls] = useState<Array<{ key: string; label: string; target: OrchestrationTarget }>>([]);
  const [appsGenerateChoice, setAppsGenerateChoice] = useState<AppGenerateChoice>("dedicated");
  // 기본값을 write로 — 바이브코딩 앱에서 read-only 기본은 첫 "만들어줘"가 파일을 못 써 조용히 실패한다.
  // write는 cwd 파일 편집만 허용(셸·외부 자동호출은 차단)이라 안전한 기본값.
  const [permissions, setPermissionLevel] = useState<PermissionLevel>(() => readChatPermission(activeChatId));
  const setPermissions = (level: PermissionLevel) => { setPermissionLevel(level); writeChatPermission(activeChatId, level); };
  const permissionLabel = `${t(`chatinput.perm.${permissions}` as `chatinput.perm.${PermissionLevel}`)}${alwaysApproval.enabled ? (locale === "ko" ? " · 항상 승인" : " · Always approve") : ""}`;
  // R2-I5: a write run on an AI nothing confines (kimi, cursor, antigravity on Windows) says so in the chip's title and aria-label; the visible label stays the permission.
  const unconfinedWriteLine = unconfinedWriteWarning(runtime, permissions, platformOfNavigator(typeof navigator === "undefined" ? "" : navigator.platform), locale === "ko" ? "ko" : "en");
  const permissionTitle = `${locale === "ko" ? "권한" : "Permissions"}: ${permissionLabel}${unconfinedWriteLine ? ` · ${unconfinedWriteLine}` : ""}`;
  // 컨텍스트는 진단 지표가 아니라 다음 행동(새 세션/비우기)으로 바로 이어져야 한다.
  // / 슬래시 + @ 멘션 인라인 자동완성
  const [trigger, setTrigger] = useState<null | {
    kind: "mention";
    query: string;
    /** textarea 내부 trigger 문자 위치 (caret index) */
    startIndex: number;
  }>(null);
  /** 키보드 ↑↓로 선택 가능한 평탄화 인덱스 — Enter 시 이걸로 onPick */
  const [activeIndex, setActiveIndex] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const footerRef = useRef<HTMLElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const [mentionLeft, setMentionLeft] = useState<number | null>(null);
  // 하단 툴바는 늘 한 줄이다 — 넘치면 칩 글자를 우선순위대로 접는다(globals.css [data-fit]).
  const toolbarRef = useRef<HTMLDivElement>(null);
  // Drawn in a Workspace pane (F-D5): the pane's one composer shape and its one placeholder. Outside a pane this is null and nothing below changes.
  const workspacePane = useWorkspacePane();
  // Claude's composer is one rounded row (+, the text, mic, send); the model / effort / permission line sits under it, outside the box,
  // right-aligned. The chips keep living in the toolbar's React tree (state, menus, fitting) and are only drawn into this dock.
  // A split-pane composer keeps its own compact layout.
  const [chipDock, setChipDock] = useState<HTMLElement | null>(null);
  const dockChips = !workspacePane;
  const dockRef = useMemo(() => ({ current: chipDock }), [chipDock]);
  useToolbarFit(dockChips ? dockRef : toolbarRef);
  const dock = (node: ReactNode) => (dockChips && chipDock ? createPortal(node, chipDock) : node);
  const modelTriggerRef = useRef<HTMLButtonElement>(null);
  const dragDepthRef = useRef(0);
  const lastActiveAgentIdRef = useRef<string | null | undefined>(undefined);
  const expectedAgentChangesRef = useRef<Map<string, number>>(new Map());
  const expectedAgentChangeTokenRef = useRef(0);
  const autocompleteSignatureRef = useRef<string>("");
  function expectAgentChangeWithoutReset(agentId: string) {
    const token = ++expectedAgentChangeTokenRef.current;
    expectedAgentChangesRef.current.set(agentId, token);
    window.setTimeout(() => {
      if (expectedAgentChangesRef.current.get(agentId) === token) {
        expectedAgentChangesRef.current.delete(agentId);
      }
    }, 10_000);
  }

  useEffect(() => {
    if (activeChatIdRef.current === activeChatId) return;
    activeChatIdRef.current = activeChatId;
    preparingFiles.current = null;
    setSavingFiles(false);
    fileReads.current = null;
    setReadingFiles(false);
    setFileGrants([]);
    setImages([]);
    setPastedTexts([]);
    heldSubmitCancelRef.current?.(); heldSubmitCancelRef.current = null;
    const restored = readChatComposerDraft(activeChatId);
    setRestoredGroup(restored.restoredGroup);
    setRestoreFailed(false);
    setRecoveredFiles(restored.recoveredFiles ?? []);
    setInputState(restored.input);
    setStagedSteeringState(null);
    setPermissionLevel(readChatPermission(activeChatId));
  }, [activeChatId]);

  const [firstBatch, setFirstBatch] = useState<{ message: FirstPhotoMessage; files: ChatFileDraft[] } | null>(null);
  // The start screen already received an explicit Send. Keep the draft editable
  // on a refused snapshot or command check. A remount cannot claim it again.
  useEffect(() => {
    if (!firstPhotoMessage || firstPhotoMessage.chatId !== activeChatId || disabled || busy || preparingFiles.current) return;
    const photos = firstPhotoMessage.takePhotos();
    const level = firstPhotoMessage.permissions ?? "write";
    if (!photos.length && !firstPhotoMessage.takeTextOnly?.()) return;
    setPermissions(level);
    if (firstPhotoMessage.planMode) setPlanMode(true);
    if (!photos.length && !firstPhotoMessage.command) {
      onSend(firstPhotoMessage.text, { permissions: level, planMode: firstPhotoMessage.planMode, ...workMode(firstPhotoMessage.text) });
      return;
    }
    const files = photos.map(photo => photo.draft);
    const text = firstPhotoMessage.text;
    setInput(text);
    setFileGrants(files);
    setFilePreviews(new Map(photos.map(({ file, draft }) => [draft.grant.scope.token, URL.createObjectURL(file)])));
    if (firstPhotoMessage.command) slash.restoreCommand(firstPhotoMessage.command);
    setFirstBatch({ message: firstPhotoMessage, files });
  }, [firstPhotoMessage, activeChatId, disabled, busy]);

  const appendedDraftIds = useRef(new Set<string>());
  useEffect(() => {
    if (!appendDraftRequest || appendDraftRequest.chatId !== activeChatId
      || appendedDraftIds.current.has(appendDraftRequest.id)) return;
    appendedDraftIds.current.add(appendDraftRequest.id);
    if (appendedDraftIds.current.size > 100) appendedDraftIds.current.delete(appendedDraftIds.current.values().next().value!);
    const recovered = appendDraftRequest.recovered;
    if (recovered) {
      if ((input && input !== appendDraftRequest.text) || images.length || fileGrants.length || recoveredFiles.length
          || pastedTexts.length || turnCalls.length || readingFiles || preparingFiles.current || disabled) {
        setLocalNotice(locale === "ko" ? "입력창이 비어 있을 때 복원할 수 있습니다." : "Empty the composer before restoring a draft.");
        return;
      }
      changeRecoveredFiles(recovered.files);
      setImages((recovered.images ?? []).map(image => ({
        ...image, name: image.name ?? "", dataUrl: "data:" + image.mediaType + ";base64," + image.data,
      })));
      setInput(appendDraftRequest.text);
    } else setInput(current => current.trim() ? `${current}\n\n${appendDraftRequest.text}` : appendDraftRequest.text);
    const frame = requestAnimationFrame(() => { const node = textareaRef.current; node?.focus(); node?.setSelectionRange(node.value.length, node.value.length); });
    return () => cancelAnimationFrame(frame);
  }, [appendDraftRequest, activeChatId]);

  // 세션 격리 — 채팅을 바꾸면 이전 세션의 실행 의도 상태(추천 시트·모드 토글·선택)를 버린다.
  // ChatInput은 채팅별로 remount되지 않아서, 이게 없으면 A에서 연 추천 바텀시트가 B로 넘어가
  // "쓰기"를 누르면 B(지금 세션)로 엉뚱하게 에이전트가 콜된다. (드래프트 텍스트는 유지.)
  const lastChatIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (lastChatIdRef.current === null) {
      lastChatIdRef.current = activeChatId;
      return;
    }
    if (lastChatIdRef.current === activeChatId) return;
    lastChatIdRef.current = activeChatId;
    setAutoRouting(false);
    setGateSheet(null);
    setPlanMode(false);
    setGoalMode(false);
    setAppsGenerateMode(false);
    setAppsGenerateQuestionOpen(false);
    setAgentPickerOpen(false);
    setSelectedAgentIds(new Set());
    setTrigger(null);
    setAttachmentError(null);
    setContextMenuOpen(false);
    setLayerOpen("status", false);
    expectedAgentChangesRef.current.clear();
    dragDepthRef.current = 0;
    setDragActive(false);
  }, [activeChatId]);

  // 입력 내용에 따라 textarea 높이를 늘린다(auto-grow) — 최대치까지 자라고 그 뒤엔 내부 스크롤.
  // 전송 후 비우기·자동완성 삽입 같은 프로그램적 변경도 input 값 변화로 함께 반영된다.
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el || CSS.supports("field-sizing", "content")) return;
    el.style.height = "auto";
    el.style.overflowY = "hidden";
    // Empty input keeps its one-row height; a wrapping placeholder is not content.
    if (!input) return;
    el.style.height = `${Math.min(el.scrollHeight, 150)}px`;
    el.style.overflowY = el.scrollHeight > 150 ? "auto" : "hidden";
  }, [input]);

  // busy는 제외 — 실행 중에도 Enter/전송 버튼으로 steering 메시지를 보낼 수 있다. 부모가
  // 큐에 쌓아 현재 턴 뒤에 전달한다. 중지 요청 뒤에만 새 지시를 잠시 막아 의도를 충돌시키지 않는다.
  const hasPayload = Boolean(images.length || fileGrants.length || recoveredFiles.length || pastedTexts.length || turnCalls.length);
  const [resumeSearch, setResumeSearch] = useState<string | null>(null);
  useEffect(() => setResumeSearch(null), [activeChatId, activeProjectId]);
  const [inventory, setInventory] = useState<"/plugins" | "/mcp" | null>(null);
  useEffect(() => setInventory(null), [activeChatId, activeProjectId, commandRuntimeKind, runtime?.kind]);
  const [usageOpen, setUsageOpen] = useState(false);
  useEffect(() => setUsageOpen(false), [activeChatId, activeProjectId, commandRuntimeKind, runtime?.kind]);
  const local = ["/permissions", "/usage", "/plugins", "/mcp", ...(activeProjectId ? ["/mention"] : []), ...(tokensUsage ? ["/context"] : []),
    ...(activeChatId && tokensUsage ? ["/status"] : []),
    ...(onOpenModel ? ["/model"] : []),
    ...(onResumeChat && !hasPayload && !busy ? ["/resume"] : []),
    ...(onArchive && activeChatId && !hasPayload && !busy ? ["/archive"] : []),
    ...(onRename && activeChatId && !hasPayload && !busy ? ["/rename"] : []),
    ...(copyAnswer && !hasPayload ? ["/copy"] : []),
    ...(onSessionAction && !hasPayload && !busy ? ["/new", "/clear"] : [])];
  const sendRevision = useMemo(() => Symbol(), [activeChatId, activeProjectId, commandRuntimeKind, runtime?.kind, input, busy, disabled, stopRequested, images, fileGrants, recoveredFiles, pastedTexts, turnCalls, readingFiles, submitBlockedReason]);
  const slash = useSlashPicker(textareaRef, input, setInput, locale === "ko", commandRuntimeKind ?? runtime?.kind, !disabled && !activeLayer, true, local, { chatId: activeChatId ?? undefined, projectId: activeProjectId ?? undefined, busy, sendRevision });
  const command = input.trim();
  const viewGoal = command === "/goal" && !!activeChatId && goalActive && goalControlled;
  const session = namedSession(command);
  const unavailable = unavailableLocalCommand(command, local);
  const pickerAction = slash.choiceLabel ?? (command === "/mention" && !unavailable
    ? (locale === "ko" ? "프로젝트 파일 선택" : "Choose a project file")
    : viewGoal
    ? (locale === "ko" ? "현재 목표 보기" : "View current goal")
    : command === "/plan"
    ? t("chatinput.plan_mode")
    : command === "/model" && !unavailable
    ? (locale === "ko" ? "모델 선택 열기" : "Open model picker")
    : command === "/permissions"
    ? (locale === "ko" ? "권한 설정 열기" : "Open permission settings")
    : command === "/mcp"
    ? (locale === "ko" ? "MCP 서버와 설정 상태 확인" : "Show configured MCP servers")
    : resumeQuery(command) !== null && !unavailable ? (locale === "ko" ? "이전 대화 이어가기" : "Resume a chat")
    : command === "/plugins"
    ? (locale === "ko" ? "연결된 플러그인 확인" : "Show connected plugins")
    : command === "/usage"
    ? (locale === "ko" ? "계정 사용량 열기" : "Open account usage")
    : command === "/status" && !unavailable
    ? (locale === "ko" ? "대화 상태 열기" : "Open session status")
    : undefined);
  const localRequest = useRef<symbol | null>(null);
  useEffect(() => {
    if (!localNotice) return;
    const timer = window.setTimeout(() => setLocalNotice(""), 3000);
    return () => window.clearTimeout(timer);
  }, [localNotice]);
  useLayoutEffect(() => {
    setLocalNotice("");
    return () => { localRequest.current = null; };
  }, [activeChatId]);
  const [invalidModel, setInvalidModel] = useState(false);
  useEffect(() => { setInvalidModel(false); }, [input, activeChatId]);
  const nothingToSend =
    (Boolean(restoredGroup) && !recoveredFiles.length) || savingFiles || slash.changed || slash.blocked || unavailable || (!viewGoal && command !== "/plan" && needsArguments(input)) || (!input.trim() && images.length === 0 && fileGrants.length === 0 && !recoveredFiles.length && pastedTexts.length === 0);
  const composerActionText = withAttachmentContext(input.trim());
  // Arguments of a picked provider command can contain app names and mentions.
  const composerAppRoute = slash.selected ? null : parseAppSlashRoute(composerActionText);
  const pluginMention = slash.selected ? null : /(^|\s)@plugin-make\b/i.exec(composerActionText);
  const navigationOnly = Boolean(pickerAction) || Boolean(composerAppRoute && !composerAppRoute.request)
    || Boolean(pluginMention);
  // A second direction is never blocked behind the first: each one is saved and queued on its own (TaskCockpit submitOrQueue). Only the owner's
  // own Stop blocks sending while the run settles.
  const submitDisabled = readingFiles || nothingToSend || disabled || (Boolean(submitBlockedReason) && !navigationOnly) || (busy && stopRequested);
  /*
   * ★보내기가 회색인데 **왜인지 알 길이 없었다** (마우스 실측 2026-09-08).
   *   "아무것도 안 썼다" 는 보면 알지만, 나머지 세 사유는 화면에 아무 말도 없다:
   *   작성창이 잠긴 상태, 중지 요청 중, 이미 보낼 지시가 대기 중.
   *   회색 단추는 그 자체로 막다른 길이라 사유를 붙인다.
   */
  const submitDisabledReason = readingFiles
    ? (locale === "ko" ? "첨부를 준비하고 있습니다." : "Preparing attachments.")
    : !submitDisabled || nothingToSend
    ? null
    : submitBlockedReason && !navigationOnly
      ? submitBlockedReason
      : disabled
      ? (disabledReason ?? (locale === "ko" ? "지금은 이 대화에 보낼 수 없습니다." : "This conversation cannot accept messages right now."))
      : (locale === "ko" ? "중지를 요청했습니다. 멈춘 뒤에 보낼 수 있습니다." : "Stop was requested. You can send once it has stopped.");
  const contextTokenLabel = tokensUsage
    ? tokensUsage.current >= 1_000_000
      ? `~${(tokensUsage.current / 1_000_000).toFixed(1)}M`
      : `~${Math.max(1, Math.round(tokensUsage.current / 1_000))}k`
    : "";

  // ── 파일 첨부 ──────────────────────────────────────────
  function addFiles(files: FileList | File[]) {
    // A paste can finish after the next paste or after Enter. Copy the live FileList now.
    const batch = Array.from(files);
    const chatId = activeChatIdRef.current;
    setReadingFiles(true);
    const pending = (fileReads.current ?? Promise.resolve()).then(async () => {
      if (activeChatIdRef.current === chatId) await readFiles(batch, chatId);
    }).catch(() => {
      if (activeChatIdRef.current === chatId) setAttachmentError(locale === "ko" ? "첨부를 읽지 못했습니다." : "Could not read the attachment.");
    }).finally(() => {
      if (fileReads.current === pending) {
        fileReads.current = null;
        setReadingFiles(false);
      }
    });
    fileReads.current = pending;
  }

  async function readFiles(files: File[], sourceChat: string | null) {
    // conversation (Main's exact-file grant); a model gets a fitted copy (electron/runtime/model-image-budget.ts).
    const accepted: PreviewedImage[] = [];
    const grantedFiles: ChatFileDraft[] = [];
    const previews: Array<[string, string]> = [];
    const rejected: string[] = [];
    const errors: string[] = [];
    for (const file of Array.from(files)) {
      // A file with no path on disk (dragged from a browser, mail or chat, or pasted) gets the exact-file grant Main pins from its bytes.
      const grant = await grantForDroppedFile(file) ?? await grantForPastedAttachment(file);
      if (grant?.path) {
        grantedFiles.push({
          grant,
          name: file.name || grant.path.split(/[\\/]/).filter(Boolean).at(-1) || (grant.kind === "directory" ? "folder" : "file"),
          mediaType: file.type || "application/octet-stream",
          size: file.size,
          kind: grant.kind,
        });
        if (grant.kind === "file" && (file.type.startsWith("image/") || file.type.startsWith("video/"))) previews.push([grant.scope.token, URL.createObjectURL(file)]);
        continue;
      }
      if (!file.type.startsWith("image/")) {
        rejected.push(file.name);
        continue;
      }
      // A picture Main could not pin (an unusual type) still goes, as the inline picture payload it always was.
      const fitted = await fitImageUnder(file, 5 * 1024 * 1024);
      try {
        const data = await fileToBase64(fitted);
        accepted.push({
          mediaType: fitted.type,
          data,
          dataUrl: `data:${fitted.type};base64,${data}`,
          name: fitted.name,
        });
      } catch {
        errors.push(t("chatinput.image_read_failed", { name: file.name }));
      }
    }
    if (sourceChat !== activeChatIdRef.current) {
      for (const [, url] of previews) URL.revokeObjectURL(url);
      return;
    }
    if (accepted.length > 0) setImages((arr) => [...arr, ...accepted]);
    if (grantedFiles.length > 0) setFileGrants((arr) => {
      // Main rejects an entire snapshot containing the same path twice.
      // Re-selecting a file refreshes its grant, even after a failed send.
      const selected = new Map(arr.map(item => [item.grant.path, item]));
      for (const item of grantedFiles) selected.set(item.grant.path, item);
      return [...selected.values()];
    });
    if (previews.length > 0) setFilePreviews((current) => new Map([...current, ...previews]));
    if (rejected.length > 0) {
      errors.push(`${rejected.join(", ")} — ${locale === "ko" ? "첨부하지 못했습니다" : "could not attach"}`);
    }
    setAttachmentError(errors.length > 0 ? errors.join(" ") : null);
  }

  function removeImage(i: number) {
    setImages((arr) => arr.filter((_, j) => j !== i));
  }

  // ── 입력 변경: turn-only @ sub-agent trigger ────────────
  function onInputChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const next = e.target.value;
    setInput(next);
    if (next) noteComposing(activeChatId);
    const caret = e.target.selectionStart ?? next.length;
    const token = mentionAtCaret(next, caret);
    setTrigger(token ? { kind: "mention", query: token.query, startIndex: token.start } : null);
  }

  // Where the "@" sits inside the composer shell; recomputed only when the trigger opens or moves.
  const mentionStart = trigger?.kind === "mention" ? trigger.startIndex : -1;
  useLayoutEffect(() => {
    const textarea = textareaRef.current, shell = shellRef.current;
    if (mentionStart < 0 || !textarea || !shell) { setMentionLeft(null); return; }
    setMentionLeft(mentionAnchorLeft(shell, textarea, mentionStart));
  }, [mentionStart]);
  const [skillPluginMentions,setSkillPluginMentions]=useState<SkillPluginMention[]>([]);
  // The plugins of THIS conversation's domain menu (each domain lists its own plugins), answered by Main with the rule the model's lookups use.
  useEffect(()=>{if(trigger?.kind!=="mention")return;let current=true;const api=ipc();setSkillPluginMentions([]);if(api)void loadChatSkillPluginMentions(activeChatId,api.harness).then(rows=>{if(current)setSkillPluginMentions(rows);}).catch(()=>{if(current)setSkillPluginMentions([]);});return()=>{current=false;};},[!!trigger,context,activeChatId]);
  // Items a surface registered for the composer are also offered by "@": same list, same inserted text as the + menu.
  const [extensionMentions,setExtensionMentions]=useState<Array<{extensionId:string;label:string;items:readonly ComposerMenuItem[]}>>([]);
  useEffect(()=>{
    if(trigger?.kind!=="mention"||menuExtensions.length===0){setExtensionMentions([]);return;}
    let current=true;
    void Promise.all(menuExtensions.map(async extension=>{try{return {extensionId:extension.id,label:extension.label,items:await extension.load()};}catch{return {extensionId:extension.id,label:extension.label,items:[] as readonly ComposerMenuItem[]};}}))
      .then(rows=>{if(current)setExtensionMentions(rows);});
    return()=>{current=false;};
  },[!!trigger,menuExtensions]);
  // ── 자동완성 옵션 평탄화 — 키보드 네비용 ────────────────
  const autocompleteOptions = useMemo<AutocompleteOption[]>(() => {
    if (!trigger) return [];
    const query = trigger.query.toLowerCase();
    const extensionOptions = extensionMentions.flatMap(group => group.items
      .filter(item => !query || [item.label, item.description ?? ""].some(value => value.toLowerCase().includes(query)))
      .slice(0, 8)
      .map((item): AutocompleteOption => ({ key: `ext:${group.extensionId}:${item.id}`, group: group.label, kind: "extension", title: item.label, subtitle: item.description, replacement: item.insert })));
    return [...extensionOptions,...matchingSkillPluginMentions(skillPluginMentions,trigger.query).map(plugin=>({key:plugin.id,group:locale==="ko"?"스킬 플러그인":"Skill plugins",kind:"plugin" as const,title:plugin.name,subtitle:plugin.mention,replacement:plugin.mention})),...(context?buildAutocompleteOptions(trigger, context, locale, t):[])];
  }, [trigger, context, locale, t,skillPluginMentions,extensionMentions]);

  const autocompleteOptionKey = useMemo(
    () => autocompleteOptions.map((opt) => opt.key).join("\u001f"),
    [autocompleteOptions],
  );
  const autocompleteSignature = `${trigger?.kind ?? "none"}\u001f${trigger?.startIndex ?? -1}\u001f${trigger?.query ?? ""}\u001f${autocompleteOptionKey}`;

  // trigger/query/결과 목록이 실제로 바뀔 때만 activeIndex를 보정한다.
  // context 객체는 부모 렌더마다 새로 만들어질 수 있으므로 배열 identity에 의존하면
  // 키보드/마우스 선택이 매 렌더 0번으로 튀어 오른다.
  useEffect(() => {
    const changed = autocompleteSignatureRef.current !== autocompleteSignature;
    autocompleteSignatureRef.current = autocompleteSignature;
    setActiveIndex((current) => {
      if (autocompleteOptions.length === 0) return -1;
      if (changed) return 0;
      if (current < 0 || current >= autocompleteOptions.length) return 0;
      return current;
    });
  }, [autocompleteSignature, autocompleteOptions.length]);

  useEffect(() => {
    const previous = lastActiveAgentIdRef.current;
    lastActiveAgentIdRef.current = activeAgentId;
    if (!previous || !activeAgentId || previous === activeAgentId) return;
    if (expectedAgentChangesRef.current.has(activeAgentId)) {
      expectedAgentChangesRef.current.delete(activeAgentId);
      return;
    }
    expectedAgentChangesRef.current.clear();
    setGateSheet(null);
  }, [activeAgentId]);

  // fillOnly=true(Tab): 실행/전환 없이 텍스트만 자동완성해 넣는다(절대 전송 안 함).
  // fillOnly=false(Enter): @agent/@firm은 이름을 글에 남기고 이번 턴 호출로도 추가하며, 그 외는 텍스트 삽입.
  function applyAutocomplete(opt: AutocompleteOption, fillOnly = false) {
    if (!trigger) return;
    const before = input.slice(0, trigger.startIndex);
    const caret = textareaRef.current?.selectionStart ?? input.length;
    const after = input.slice(caret);

    if (!fillOnly) {
      if (opt.target) {
        // The picked name stays in the words as well as in the turn's call list: a group room reads WHO a sentence is for from the name in it, and
        // with the name cut out ("는 12월 공지 초안…") the agent it named never got its task (Group L3 D3-36, DX7-B B10).
        // One rule for "what picking does to the words" (lib/composer-agent-pick.ts); this composer lists its picks as chips (turnCalls), so it only ever ADDS here.
        setInput(pickAgent(input, [], { id: opt.key, name: opt.replacement.replace(/^@/, "") }, { at: { start: trigger.startIndex, end: caret, query: trigger.query }, mode: "add" }).text.trimStart());
        setTrigger(null);
        setGateSheet(null);
        setTurnCalls((current) => current.some((call) => call.key === opt.key)
          ? current
          : [...current, { key: opt.key, label: opt.title, target: opt.target as OrchestrationTarget }]);
        setTimeout(() => textareaRef.current?.focus(), 0);
        return;
      }
    }
    // fillOnly는 트레일링 공백 없이 채워 계속 편집 가능.
    const tail = fillOnly ? "" : " ";
    const next = `${before}${opt.replacement}${tail}${after}`;
    setInput(next);
    setTrigger(null);
    setTimeout(() => {
      const pos = `${before}${opt.replacement}${tail}`.length;
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(pos, pos);
    }, 0);
  }

  function selectedAutocompleteOption(): AutocompleteOption | undefined {
    return autocompleteOptions[activeIndex] ?? autocompleteOptions[0];
  }

  /** 현재 첨부/모드 상태로 SendOptions 를 합성. */
  function currentSendOptions(): SendOptions {
    const attachments =
      images.length > 0 ? images.map(({ mediaType, data, name }) => ({ mediaType, data, name })) : undefined;
    return {
      ...(slash.selected && (commandRuntimeKind ?? runtime?.kind) === "claude-code"
        ? { quotedClaudeCommand: true } : {}),
      images: attachments,
      recoveredFiles: recoveredFiles.length ? recoveredFiles : undefined,
      files: fileGrants.length > 0 ? fileGrants.map((item) => ({ ...item, grant: { ...item.grant } })) : undefined,
      planMode: planMode || undefined,
      goalMode: goalOn || undefined,
      ...workMode(input),
      permissions,
      appsGenerateMode: appsGenerateMode || undefined,
      taskForceTargets: turnCalls.length ? turnCalls.map((call) => call.target) : undefined,
      sessionRouting: projectOrchestration || undefined,
      stormbreakerMode: hepOnceRef.current === "stormbreaker" || undefined,
    };
  }

  /** User-authored/pasted text stays visible; file execution context is minted by Main from the snapshot capability. */
  function withAttachmentContext(base: string): string {
    const parts: string[] = [];
    for (const p of pastedTexts) parts.push(`- ${locale === "ko" ? "붙여넣은 텍스트" : "pasted text"} "${p.name}":\n${p.text}`);
    if (parts.length === 0) return base;
    return `${base}${base ? "\n\n" : ""}[${locale === "ko" ? "첨부" : "attachments"}]\n${parts.join("\n")}`;
  }

  const composerEnter = useComposerEnter(() => submit());
  // A send that waited for the conversation to be ready runs once without asking again (the parent's wait has its own limit).
  const skipHoldRef = useRef(false);
  const heldSubmitCancelRef = useRef<(() => void) | null>(null);
  const submitRef = useRef<() => void>(() => undefined);
  function submissionIsHeld(): boolean {
    if (skipHoldRef.current) return false;
    return canSubmit ? canSubmit() === false : Boolean(submitBlockedReason);
  }
  function sendWithFiles(text: string, options: SendOptions, original: string, originals: ChatFileDraft[]) {
    const attempt = Symbol();
    preparingFiles.current = attempt;
    setSavingFiles(true);
    // A file snapshot can outlive its session. Only the exact draft may
    // pass the second catalog check, before any queued intent is created.
    const confirmCommand = slash.selected ? async () => {
      const current = () => preparingFiles.current === attempt && latestSend.current === sendRevision;
      return current() && await slash.confirmSelection() && current();
    } : undefined;
    // Work needs a nonempty prompt for durable admission. Keep the editable draft untouched.
    const prompt = text.trim() ? text : (locale === "ko" ? "첨부 파일을 확인해 주세요." : "Please review the attached files.");
    onSend(prompt, options, ready => {
      if (preparingFiles.current !== attempt) return;
      preparingFiles.current = null;
      setSavingFiles(false);
      if (!ready) return;
      setInput(current => current === original ? "" : current);
      if (options.recoveredFiles) changeRecoveredFiles([]);
      setFileGrants(current => current.filter(item => !originals.includes(item)));
      setImages(current => current.filter(item => !images.includes(item)));
      setPastedTexts(current => current.filter(item => !pastedTexts.includes(item)));
      setTurnCalls(current => current.filter(item => !turnCalls.includes(item)));
      setTrigger(null);
    }, confirmCommand);
  }
  const latestSend = useRef(sendRevision);
  useLayoutEffect(() => { latestSend.current = sendRevision; }, [sendRevision]);
  // Wait for the restored draft to render so the snapshot guard observes its
  // actual revision and resolves the command against the new conversation.
  useEffect(() => {
    if (!firstBatch) return;
    setFirstBatch(null);
    const { message, files } = firstBatch;
    if (message.chatId !== activeChatId || disabled || busy || preparingFiles.current ||
        input !== message.text || fileGrants !== files || (message.command && (!slash.selected || slash.changed))) return;
    // With no snapshot, the normal submit path checks the restored selection
    // against this chat and retains the draft if the check fails.
    if (!files.length) {
      submit();
      return;
    }
    sendWithFiles(input, { permissions: message.permissions ?? "write", planMode: message.planMode, ...workMode(input), files }, input, files);
  }, [firstBatch]);
  function submit() {
    if (recoveredFiles.length && fileGrants.length) {
      setLocalNotice(locale === "ko" ? "복원한 첨부와 새 파일은 따로 보내 주세요." : "Send restored attachments and new files separately.");
      return;
    }
    if (fileReads.current || readingFiles || preparingFiles.current || nothingToSend || disabled || (busy && stopRequested)) return;
    if (command === "/goal") {
      // Read the current chat only. A panel that cannot open must not consume the draft.
      if (viewGoal && requestGoalPanelOpen(activeChatId)) setInput("");
      else setLocalNotice(locale === "ko" ? "목표를 열 수 없습니다. 대화 위의 목표를 확인하세요." : "Could not open the goal. Check the goal above the conversation.");
      return;
    }
    if (command === "/mention") return slash.openFiles();
    if (command === "/plan") {
      setPlanMode(true);
      setInput("");
      textareaRef.current?.focus();
      return;
    }
    if (session) {
      if (!session.valid || !local.includes(session.command)) return;
      // Both commands keep the previous history. Never invoke the destructive clear action.
      onSessionAction?.("new", session.title);
      setInput("");
      return;
    }
    if (command === "/archive") {
      if (!onArchive || unavailable || localRequest.current) return;
      const request = Symbol();
      localRequest.current = request;
      void onArchive().catch(() => false).then(ok => {
        if (localRequest.current !== request) return;
        localRequest.current = null;
        if (latestSend.current !== sendRevision) return;
        if (ok) setInput("");
        else if (ok === false) setLocalNotice(locale === "ko"
          ? "보관 여부를 확인하지 못했습니다. 대화 목록을 확인하세요."
          : "Archive unconfirmed. Check the conversation list.");
      });
      return;
    }
    const title = renameArgument(command);
    if (title !== null) {
      if (!onRename || localRequest.current) return;
      if (title.length > 200 || /[\u0000-\u001f]/.test(title)) {
        setLocalNotice(locale === "ko" ? "이름은 한 줄로 200자 이내로 입력하세요." : "Use one line of up to 200 characters.");
        return;
      }
      const request = Symbol();
      localRequest.current = request;
      void onRename(title).catch(() => false).then(ok => {
        if (localRequest.current !== request) return;
        localRequest.current = null;
        if (latestSend.current !== sendRevision) return;
        if (ok) setInput("");
        else setLocalNotice(locale === "ko" ? "이름 변경을 확인하지 못했습니다. 대화 제목을 확인하세요." : "Rename unconfirmed. Check the conversation title.");
      });
      return;
    }
    if (command === "/copy") {
      if (!copyAnswer || localRequest.current) return;
      const request = Symbol();
      localRequest.current = request;
      const finish = (ok: boolean) => {
        if (localRequest.current !== request) return;
        localRequest.current = null;
        if (latestSend.current !== sendRevision) return;
        if (ok) setInput("");
        setLocalNotice(ok
          ? (locale === "ko" ? "마지막 답변을 복사했습니다." : "Last answer copied.")
          : (locale === "ko" ? "복사하지 못했습니다. 다시 시도하세요." : "Could not copy. Try again."));
      };
      try { void navigator.clipboard.writeText(copyAnswer).then(() => finish(true), () => finish(false)); }
      catch { finish(false); }
      return;
    }
    const argument = modelArgument(command);
    if (argument !== null) {
      if (onOpenModel?.(argument)) setInput("");
      else setInvalidModel(true);
      return;
    }
    const search = resumeQuery(command);
    if (search !== null) {
      if (!unavailable) { setInput(""); setResumeSearch(search); }
      return;
    }
    if (local.includes(command)) {
      setInput("");
      if (command === "/permissions") setPermOpen(true);
      else if (command === "/plugins" || command === "/mcp") setInventory(command);
      else if (command === "/usage") setUsageOpen(true);
      else if (command === "/context") setContextMenuOpen(true);
      else if (command === "/status") setLayerOpen("status", true);
      // Slash commands start a fresh context. Only the explicit history action may erase messages.
      else if (command === "/new" || command === "/clear") onSessionAction?.("new");
      return;
    }
    // A send that waits for the model pick keeps its one-shot HEP choice until the held send runs.
    if (!skipHoldRef.current) heldHepRef.current = hepOnceRef.current;
    else { hepOnceRef.current = heldHepRef.current; heldHepRef.current = null; }
    const text = composerActionText;
    /*
     * 앱 슬래시 명령(/site, /document-studio …).
     *
     * 명령 목록과 파서는 처음부터 다 있었는데 부르는 곳이 없어서, 치면 그냥
     * 평범한 문장으로 모델에 갔다(감사 2026-08-25: parseAppSlashRoute 호출부
     * 0건, ChatInput 이 넘겨받은 apps 를 한 번도 읽지 않음). 명령을 치면 그 앱을
     * 여는 요청으로 바꿔 보낸다.
     */
    const appRoute = composerAppRoute;
    if (appRoute) {
      if (appRoute.request && submissionIsHeld()) return;
      finishComposerAfterSend();
      if (appRoute.request) {
        // 할 말이 붙어 있으면 그 앱에 시키는 요청이다.
        onSend(buildAppRoutePrompt(appRoute, locale === "en" ? "en" : "ko"), currentSendOptions());
      } else {
        // 명령만 쳤으면 그 앱을 연다. 이 길이 없어서 창업 스튜디오 화면(511줄)은
        // 도달하는 문이 아예 없었다(감사 2026-08-25).
        router.push(appRoute.app.route);
      }
      return;
    }
    if (slash.requestSelection()) return;
    if (pluginMention) {
      const request = text.replace(pluginMention[0], " ").trim();
      const params = new URLSearchParams();
      if (activeChatId) params.set("chat", activeChatId);
      if (request) params.set("request", request);
      finishComposerAfterSend();
      router.push(`/build/plugin${params.toString() ? `?${params.toString()}` : ""}`);
      return;
    }
    if (submissionIsHeld()) {
      if (onHeldSubmit) {
        heldSubmitCancelRef.current?.();
        heldSubmitCancelRef.current = onHeldSubmit(() => {
          heldSubmitCancelRef.current = null;
          skipHoldRef.current = true;
          try { submitRef.current(); } finally { skipHoldRef.current = false; }
        });
      }
      return;
    }
    if (slash.selected) {
      const hep = hepOnceRef.current;
      void slash.confirmSelection().then(valid => {
        if (!valid || latestSend.current !== sendRevision || fileReads.current || preparingFiles.current) return;
        hepOnceRef.current = hep;
        try { dispatch(text); } finally { hepOnceRef.current = null; }
      });
      return;
    }
    dispatch(text);
  }

  function dispatch(text: string) {
    if (recoveredFiles.length) {
      sendWithFiles(text, currentSendOptions(), input, fileGrants);
      return;
    }
    if (!busy && !projectOrchestration && hepOnceRef.current === "recommend" && text) {
      void autoRouteAndSend(text); // reads the send options before its first await
      return;
    }
    if (fileGrants.length) {
      sendWithFiles(text, currentSendOptions(), input, fileGrants);
      return;
    }
    if (busy) {
      // Codex-shaped steering: the round send control immediately queues the
      // next instruction. Main preserves the active model turn.
      onSend(text, currentSendOptions());
      finishComposerAfterSend();
      return;
    }
    // 세션 팀 자동 보강은 매 턴 전역 검색을 하지 않는다. 현재 채팅에 붙은
    // 에이전트/팀을 먼저 실행하고, 런타임 LLM이 실제 역량 공백을 판단한 경우에만
    // Agent Hub·Cloud 보강 도구를 사용한다.
    onSend(text, currentSendOptions());
    setInput("");
    setImages([]);
    setFileGrants([]);
    setPastedTexts([]);
    setTurnCalls([]);
    setTrigger(null);
  }

  submitRef.current = submit;
  /** "▾ HEP로 실행": send this one message with the chosen mode, then leave nothing on. Stormbreaker explains its cost the first time. */
  function sendWithHep(id: HepToggleId) {
    setHepOpen(false);
    // The first Stormbreaker send still goes out: the cost note appears beside it (and is remembered), it never replaces the send.
    if (id === "stormbreaker" && !isStormWarningDismissed()) { dismissStormWarning(); setShowStormWarning(true); }
    hepOnceRef.current = id;
    try { submit(); } finally { hepOnceRef.current = null; }
  }
  useEffect(() => () => { heldSubmitCancelRef.current?.(); heldSubmitCancelRef.current = null; }, []);

  function sendStagedSteering() {
    if (!stagedSteering || submissionIsHeld()) return;
    const staged = stagedSteering;
    setStagedSteering(null);
    onSend(staged.text, staged.opts);
  }

  // ── 자동 라우팅 흐름 ─────────────────────────────────
  /** 전송 후 컴포저 정리 — 추천 토글은 유지한다(다음 메시지도 계속 알아서 라우팅). */
  function finishComposerAfterSend() {
    setInput("");
    setImages([]);
    setFileGrants([]);
    setPastedTexts([]);
    setTurnCalls([]);
    setTrigger(null);
    setTimeout(() => textareaRef.current?.focus(), 0);
  }

  /** 추천을 실행 경로로 자동 디스패치. 라우터 에스컬레이션(routerAgent)은 항상 실어 보낸다.
   *  해당 자동 개입 대시보드 토글이 꺼져 있으면 Hub 자동 고용/스톰 파이프라인 대신
   *  로컬 에이전트·plain 전송으로 강등한다 — 컴포저 칩/@멘션 같은 명시 실행은 이 함수와 무관. */
  function execAutoChoice(
    preview: Recommendation,
    text: string,
    opts: SendOptions,
    engine?: { stormbreakerAuto: boolean; networkAuto: boolean } | null,
  ) {
    if (submissionIsHeld()) return;
    const routerAgent = preview.routerAgent;
    if (preview.mode === "pipeline") {
      if (engine?.stormbreakerAuto === true) {
        onRecommendExecute?.({ kind: "pipeline", stages: preview.stages, routerAgent }, text, opts);
      } else {
        // Stormbreaker 자동 OFF → 루프 개입 없이 일반 전송(에스컬레이션만 동봉).
        onRecommendExecute?.({ kind: "plain", routerAgent }, text, opts);
      }
      finishComposerAfterSend();
      return;
    }
    const top = preview.agents[0];
    if (!top) {
      onRecommendExecute?.({ kind: "plain", routerAgent }, text, opts);
      finishComposerAfterSend();
      return;
    }
    const remoteTargets = engine?.networkAuto === true
      ? preview.agents.filter((agent) => agent.source !== "local").map((agent) => agent.target).filter(isOrchestrationTarget)
      : [];
    const localTargets = preview.agents
      .filter((agent) => agent.source === "local")
      .map((agent) => agent.target)
      .filter(isOrchestrationTarget);
    const targets = [...localTargets, ...remoteTargets];
    if (targets.length > 1 || targets.some((target) => target.entityKind !== "agent" || target.source !== "local")) {
      onRecommendExecute?.({ kind: "network", targets, routerAgent }, text, opts);
    } else if (targets.length === 1) {
      onRecommendExecute?.({ kind: "agent", target: targets[0], routerAgent }, text, opts);
    } else {
      // Hub 후보뿐인데 자동 빌림 OFF → 고용 없이 원문 전송(에스컬레이션만 동봉).
      onRecommendExecute?.({ kind: "plain", routerAgent }, text, opts);
    }
    finishComposerAfterSend();
  }

  /**
   * 자동 라우팅 — routeOnly 미리보기를 받아 묻지 않고 바로 실행한다(codex hep-network 동작).
   *  - 엔진이 저신뢰 에스컬레이션(routerAgent)을 붙인 허브 후보는 키워드 랭킹 노이즈일 수 있어
   *    선고용하지 않는다: routerAgent만 실어 보내 메인 LLM이 의도 기반으로 재랭킹·차용하게 한다.
   *  - 공개 Hub 호출은 무료다. 적합 에이전트가 정말 없을 때만 build 제안 시트를 띄운다.
   */
  async function autoRouteAndSend(text: string) {
    if (!onRecommendPreview) return;
    const opts = currentSendOptions();
    const chatIdAtStart = activeChatIdRef.current;
    setAutoRouting(true);
    // 엔진 자동 개입 토글 — Hub 자동 고용/스톰 파이프라인 디스패치를 게이트한다.
    const [preview, engineToggles] = await Promise.all([
      onRecommendPreview(text).catch(() => null),
      ipc()?.hephaestus.getEngineToggles().catch(() => null) ?? Promise.resolve(null),
    ]);
    setAutoRouting(false);
    // 그새 채팅이 바뀌었으면 이 세션에 콜하지 않는다(세션 격리).
    if (activeChatIdRef.current !== chatIdAtStart || submissionIsHeld()) return;

    // 1) 세션 우선 호스트의 정상 경로. routePreview는 전역검색 없이 none을
    // 반환하고, 현재 세션 roster와 LLM의 동적 gap 판단을 main에 명시한다.
    if (!preview || preview.mode === "none") {
      onSend(text, { ...opts, sessionRouting: true });
      finishComposerAfterSend();
      return;
    }
    // 2) 적합 에이전트 없음 → 빌드 제안 시트(여기서만 묻는다).
    if (preview.mode === "build") {
      setGateSheet({ kind: "build", text, opts, reason: preview.buildReason, routerAgent: preview.routerAgent });
      return;
    }
    // Hub agents are free to select and invoke; the retired project rent policy
    // must not silently remove a public agent from the routing preview.
    // 저신뢰 에스컬레이션 + 허브 후보/clarify → LLM 재랭킹 경로로 즉시 전송.
    const hubAgents = preview.agents.filter((a) => a.source !== "local");
    if (preview.routerAgent && (preview.mode === "clarify" || hubAgents.length > 0)) {
      onRecommendExecute?.({ kind: "plain", routerAgent: preview.routerAgent }, text, opts);
      finishComposerAfterSend();
      return;
    }
    // Hub invocation pricing was retired. Provider token usage and subscription
    // accounting remain separate from this free agent-selection path.
    execAutoChoice(preview, text, opts, engineToggles);
  }

  /** 게이트 시트에서 "그냥/에이전트 없이 보내기" — 고용 없이 원문 전송. */
  function gateSendPlain() {
    const gate = gateSheet;
    if (!gate || submissionIsHeld()) return;
    setGateSheet(null);
    onRecommendExecute?.({ kind: "plain", routerAgent: gate.routerAgent }, gate.text, gate.opts);
    finishComposerAfterSend();
  }

  function requestAppsGenerateMode(next: boolean) {
    if (!next) {
      setAppsGenerateQuestionOpen(false);
      setAppsGenerateMode(false);
      return;
    }
    setPlusOpen(false);
    setPlusSubmenu(null);
    setPermOpen(false);
    setModelOpen(false);
    setAppsGenerateChoice("dedicated");
    setAppsGenerateQuestionOpen(true);
  }

  function applyAppsGenerateQuestion() {
    setAppsGenerateMode(appsGenerateChoice === "dedicated");
    setAppsGenerateQuestionOpen(false);
    setTimeout(() => textareaRef.current?.focus(), 0);
  }

  // Query only this footer. Work can have several composers with identical triggers.
  const triggerKind = activeLayer === "status" ? "context" : activeLayer === "agent-picker" ? "plus" : activeLayer;
  useLayoutEffect(() => {
    if (!activeLayer || activeLayer === "apps-question") return;
    const footer = footerRef.current;
    const trigger = footer?.querySelector<HTMLElement>(`[data-popover-trigger="${triggerKind}"]`);
    const panel = footer?.querySelector<HTMLElement>(`[data-popover-kind="${activeLayer}"]`);
    if (trigger && panel) return positionComposerMenu(trigger, panel, triggerKind === "plus" ? "top-start" : "top");
  }, [activeLayer, triggerKind, plusSubmenu, chipDock]);

  // 모든 ChatInput 메뉴의 단일 dismiss 계약: 자기 trigger/panel 안은 유지,
  // 나머지 화면은 pointerdown에 닫고, Escape는 닫은 뒤 trigger로 포커스를 돌린다.
  useEffect(() => {
    if (!activeLayer) return;
    function dismiss() {
      setActiveLayer(null);
      setPlusSubmenu(null);
      if (activeLayer === "agent-picker") setSelectedAgentIds(new Set());
    }
    function dismissOutside(e: Event) {
      const target = e.target;
      if (!(target instanceof Element)) return;
      if (footerRef.current?.contains(target) && target.closest(
        `[data-popover-trigger="${activeLayer}"], [data-popover-kind="${activeLayer}"]`,
      )) return;
      dismiss();
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      e.stopPropagation();
      const trigger = footerRef.current?.querySelector<HTMLElement>(`[data-popover-trigger="${triggerKind}"]`);
      dismiss();
      window.requestAnimationFrame(() => (trigger ?? textareaRef.current)?.focus());
    }
    // Focus that leaves the menu and its button (Tab out of the last item) closes it too; a menu left open over the composer is the same stray layer as one left open by a click.
    document.addEventListener("pointerdown", dismissOutside, true);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("focusin", dismissOutside, true);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside, true);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("focusin", dismissOutside, true);
    };
  }, [activeLayer, triggerKind]);

  // 자동완성은 footer 전체가 아니라 목록 자체만 "내부"로 본다. 그래서 입력창이나
  // 채팅 본문을 누르면 닫히고, 목록 행을 누르는 동작은 그대로 onPick까지 전달된다.
  // pointerdown을 쓰면 마우스뿐 아니라 터치 입력에서도 같은 규칙으로 동작한다.
  useEffect(() => {
    if (!trigger) return;
    function onPointerDown(e: PointerEvent) {
      const target = e.target;
      if (!(target instanceof Element)) return;
      if (target.closest('[data-popover-kind="autocomplete"]')) return;
      setTrigger(null);
    }
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [trigger]);

  // ── 플러그인 목록 (설치된 에이전트의 MCP 서버 dedupe) ─────
  const plugins = useMemo(() => {
    const set = new Set<string>();
    for (const a of context?.agents ?? []) for (const m of a.mcpServers) set.add(m);
    return [...set];
  }, [context?.agents]);

  return (
    <footer
      ref={footerRef}
      className="titlebar-nodrag chat-input-footer"
      style={{
        borderTop: "none",
        padding: "8px var(--chat-column-inset) 10px",
        background: "transparent",
        position: "relative",
      }}
      onDragEnter={(e) => {
        if (!Array.from(e.dataTransfer.types).includes("Files")) return;
        e.preventDefault();
        dragDepthRef.current += 1;
        setDragActive(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        if (Array.from(e.dataTransfer.types).includes("Files")) setDragActive(true);
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setDragActive(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        dragDepthRef.current = 0;
        setDragActive(false);
        if (e.dataTransfer.files.length > 0) void addFiles(e.dataTransfer.files);
      }}
      onDragEnd={() => {
        dragDepthRef.current = 0;
        setDragActive(false);
      }}
    >
      {dragActive && (
        <div
          data-chat-drop-overlay="true"
          role="status"
          aria-live="polite"
          style={{
            position: "absolute",
            inset: "4px 12px",
            zIndex: 120,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 9,
            border: "2px dashed var(--accent)",
            borderRadius: 18,
            background: "color-mix(in srgb, var(--paper) 94%, transparent)",
            color: "var(--ink)",
            fontSize: 13,
            fontWeight: 700,
            pointerEvents: "none",
          }}
        >
          <IconFileUp size={17} style={{ color: "var(--accent)" }} />
          <span>{locale === "ko" ? "파일 또는 폴더를 놓아 첨부" : "Drop files or folders to attach"}</span>
        </div>
      )}

      {/* + 메뉴 popover */}
      {plusOpen && (
        <PlusMenu
          submenu={plusSubmenu}
          setSubmenu={setPlusSubmenu}
          plugins={plugins}
          extensions={menuExtensions}
          onInsertItem={(item) => {
            // An extension item is text the owner sees in the message and can edit before sending (a programmatic insert, like the @ row).
            const next = `${input}${input.endsWith(" ") || input === "" ? "" : " "}${item.insert} `;
            setInput(next);
            setPlusOpen(false);
            setPlusSubmenu(null);
            setTimeout(() => {
              textareaRef.current?.focus();
              textareaRef.current?.setSelectionRange(next.length, next.length);
            }, 0);
          }}
          onAddFile={() => {
            setPlusOpen(false);
            setPlusSubmenu(null);
            fileInputRef.current?.click();
          }}
          onAddFolder={async () => {
            setPlusOpen(false);
            setPlusSubmenu(null);
            const api = ipc();
            if (!api) return;
            try {
              const grant = await api.fs.pickDirectory();
              if (grant?.path) setFileGrants((a) => [...a, {
                grant,
                name: grant.path.split(/[\\/]/).filter(Boolean).at(-1) || "folder",
                mediaType: "application/vnd.agentlas.directory+json",
                size: 0,
                kind: grant.kind,
              }]);
            } catch {
              /* cancelled or denied */
            }
          }}
          planMode={planMode}
          setPlanMode={setPlanMode}
          goalMode={goalOn}
          setGoalMode={changeGoal}
          goalBlockedReason={goalUnavailable}
          appsGenerateMode={appsGenerateMode}
          onToggleAppsGenerate={requestAppsGenerateMode}
          locale={locale}
          projectOrchestration={projectOrchestration}
          showModeToggles={showModeToggles}
          continuousMode={continuousMode}
          swarmMode={swarmMode}
          onToggleContinuous={() => {
            onToggleContinuous?.();
            setTimeout(() => textareaRef.current?.focus(), 0);
          }}
          onToggleSwarm={() => {
            onToggleSwarm?.();
            setTimeout(() => textareaRef.current?.focus(), 0);
          }}
          paneShape={Boolean(workspacePane)}
          t={t}
        />
      )}

      {/* 에이전트 선택 팝업 */}
      {agentPickerOpen && context && (
        <AgentPickerPopup
          agents={context.agents}
          firms={context.firms}
          hubBookmarks={context.hubBookmarks ?? []}
          selected={selectedAgentIds}
          onToggle={(id) => {
            setSelectedAgentIds((prev) => {
              const next = new Set(prev);
              if (next.has(id)) next.delete(id);
              else next.add(id);
              return next;
            });
          }}
          onConfirm={() => {
            const nextCalls = [...selectedAgentIds].map((id) => {
              if (id.startsWith("hub:")) {
                const slug = id.slice("hub:".length);
                const bookmark = (context.hubBookmarks ?? []).find((item) => item.slug === slug);
                // 북마크가 팀이면 팀으로 부른다. 예전에는 여기서 "agent" 로 못박아
                // 팀과 에이전트가 같은 이름일 때 구분이 안 됐고, 그래서 호출 목록이
                // 아예 **양쪽 다 숨겼다**(callableHubBookmarks). 종류는 이미 알고 있다.
                const bookmarkKind = String(bookmark?.listing?.entityKind || "agent").toLowerCase() === "team" ? "team" : "agent";
                return { key: id, label: bookmark ? pickLocalized(bookmark.listing, locale).name : slug, target: { source: "hub", entityKind: bookmarkKind, slug } as OrchestrationTarget };
              }
              const selectedAgent = context.agents.find((item) => item.id === id);
              return { key: `a-${id}`, label: selectedAgent ? pickLocalized(selectedAgent, locale).name : id, target: { source: "local", entityKind: "agent", agentId: id } as OrchestrationTarget };
            });
            setTurnCalls((current) => [...current, ...nextCalls.filter((call) => !current.some((item) => item.key === call.key))]);
            setAgentPickerOpen(false);
            setSelectedAgentIds(new Set());
          }}
          onClose={() => {
            setAgentPickerOpen(false);
            setSelectedAgentIds(new Set());
          }}
          t={t}
          locale={locale}
        />
      )}

      {/* 권한 popover */}
      {permOpen && (
        <PermissionMenu
          value={permissions}
          setValue={(value) => {
            setPermissions(value);
            setPermOpen(false);
            setTimeout(() => textareaRef.current?.focus(), 0);
          }}
          t={t}
          locale={locale}
          alwaysApproval={alwaysApproval}
        />
      )}

      {/* HEP로 실행 popover — 이번 전송에만 적용 */}
      {hepOpen && (
        <Popover dataKind="hep" role="menu" compact ariaLabel={locale === "ko" ? "HEP로 실행" : "Run with HEP"}>
          {HEP_TOGGLES.filter((tg) => !projectOrchestration || tg.id !== "recommend").map((tg) => (
            <Row
              key={tg.id}
              onClick={() => sendWithHep(tg.id)}
              icon={tg.id === "recommend" ? <IconUsers size={14} aria-hidden /> : <IconShield size={14} aria-hidden />}
              title={locale === "ko" ? tg.labelKo : tg.labelEn}
              subtitle={locale === "ko" ? `이번 메시지만 · ${tg.titleKo}` : `This message only · ${tg.titleEn}`}
              compact
            />
          ))}
        </Popover>
      )}

      {/* 모델·작업량 popover */}
      {modelOpen && runtime && (
        <ModelMenu
          runtime={runtime}
          options={modelOptions ?? []}
          onSelectModel={(id) => {
            onSelectModel?.(id);
            setModelOpen(false);
            window.requestAnimationFrame(() => modelTriggerRef.current?.focus());
          }}
          onSelectEffort={(id) => {
            onSelectEffort?.(id);
            setModelOpen(false);
            window.requestAnimationFrame(() => modelTriggerRef.current?.focus());
          }}
          t={t}
        />
      )}

      {/* Stormbreaker 비용/시간 경고 버블 — 첫 활성화 시 1회 */}
      {showStormWarning && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: "absolute",
            left: 16,
            bottom: "calc(100% + 8px)",
            zIndex: 45,
            maxWidth: "min(360px, calc(100% - 32px))",
            display: "flex",
            flexDirection: "column",
            gap: 8,
            border: "1px solid var(--paper-edge)",
            borderRadius: "var(--popup-radius)",
            boxShadow: "var(--popup-shadow)",
            background: "var(--paper)",
            padding: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ flexShrink: 0, color: "var(--amber-deep)", display: "inline-flex" }} aria-hidden>
              <IconSparkles size={14} />
            </span>
            <strong style={{ fontSize: 12.5, fontWeight: 700 }}>{t("chatinput.storm_warning.title")}</strong>
          </div>
          <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: "var(--ink-soft)" }}>
            {t("chatinput.storm_warning.body")}
          </p>
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button
              type="button"
              data-popover-root
              onClick={() => {
                dismissStormWarning();
                setShowStormWarning(false);
                setTimeout(() => textareaRef.current?.focus(), 0);
              }}
              style={{
                fontSize: 12,
                fontWeight: 600,
                minHeight: 44,
                padding: "4px 12px",
                border: "1px solid var(--paper-edge)",
                background: "var(--fill-1)",
                color: "inherit",
                cursor: "pointer",
              }}
            >
              {t("chatinput.storm_warning.ok")}
            </button>
          </div>
        </div>
      )}

      {/* 자동 라우팅 진행 배지 — 시트 대신 컴팩트 상태만 보여준다(묻지 않음) */}
      {autoRouting && (
        <div
          data-autoroute-busy="true"
          style={{
            position: "absolute",
            left: 16,
            bottom: "calc(100% + 8px)",
            zIndex: 40,
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "4px 10px",
            borderRadius: 999,
            border: "1px solid var(--paper-edge)",
            background: "var(--paper)",
            color: "var(--muted-deep)",
            fontSize: 11.5,
            fontWeight: 600,
          }}
        >
          <span
            aria-hidden
            style={{
              width: 7,
              height: 7,
              borderRadius: "50%",
              background: "var(--accent)",
              display: "inline-block",
              flexShrink: 0,
            }}
          />
          {t("chatinput.autoroute.routing")}
        </div>
      )}
      {/* 게이트 시트 — 적합 에이전트가 없을 때 빌드 제안 */}
      {gateSheet && (
        <AutoRouteGateSheet
          gate={gateSheet}
          onPlain={gateSendPlain}
          onBuild={() => {
            setGateSheet(null);
            router.push("/build");
          }}
          onClose={() => setGateSheet(null)}
          t={t}
        />
      )}

      {appsGenerateQuestionOpen && (
        <BottomQuestionSheet
          progress={t("chatinput.apps_generate_sheet_progress")}
          title={t("chatinput.apps_generate_confirm")}
          options={[
            {
              id: "dedicated",
              title: t("chatinput.apps_generate_sheet_dedicated_title"),
              description: t("chatinput.apps_generate_sheet_dedicated_desc"),
              shortcut: "1",
            },
            {
              id: "chat",
              title: t("chatinput.apps_generate_sheet_chat_title"),
              description: t("chatinput.apps_generate_sheet_chat_desc"),
              shortcut: "2",
            },
          ]}
          value={appsGenerateChoice}
          onChange={setAppsGenerateChoice}
          onClose={() => setAppsGenerateQuestionOpen(false)}
          onSkip={() => {
            setAppsGenerateQuestionOpen(false);
            setAppsGenerateMode(false);
          }}
          onNext={applyAppsGenerateQuestion}
          t={t}
        />
      )}

      {stagedSteering && (
        <SteeringDraftBar
          draft={stagedSteering}
          busy={busy}
          locale={locale}
          onSend={sendStagedSteering}
          onDiscard={() => setStagedSteering(null)}
        />
      )}
      {!stagedSteering && queuedCount > 0 && (
        <SteeringQueueBar queuedCount={queuedCount} locale={locale} />
      )}
      {effectiveGoalMode && goalBarPlacement === "composer" && (
        <ComposerGoalBar
          label={progressLabel}
          criteria={goalCriteria}
          plan={goalPlan}
          runStatus={goalRunStatus}
          pauseReason={goalPauseReason}
          blockedReason={goalBlockedReason}
          goalStatusStale={goalStatusStale}
          onResume={onResumeGoal}
          onPause={onPauseGoal}
          onEdit={onEditGoal}
          chatId={activeChatId}
          onEndGoal={() => toggleGoalMode(false)}
        />
      )}

      <ComposerDecisionSlot className="composer-decision-stack" surface="work" chatId={activeChatId} draft={!activeChatId} />
      <div
        ref={shellRef}
        className="chat-input-shell"
        data-pane-composer={workspacePane ? "true" : undefined}
        data-has-progress={queuedCount > 0 || (effectiveGoalMode && goalBarPlacement === "composer") ? "true" : "false"}
        style={{
          position: "relative",
          width: "min(100%, var(--chat-column-width))",
          margin: "0 auto",
          borderRadius: 20,
          padding: 12,
          display: "flex",
          flexDirection: "column",
          gap: 8,
          background: "var(--paper)",
          backdropFilter: "none",
          WebkitBackdropFilter: "none",
        }}
      >
        {/* 멘션 자동완성: 입력창 바로 위, "@" 위치에 맞춰 열리고 작성창 폭 안에 머문다 */}
        {trigger && context && (
          <AutocompletePopover
            trigger={trigger}
            options={autocompleteOptions}
            activeIndex={activeIndex}
            onHover={setActiveIndex}
            t={t}
            onPick={applyAutocomplete}
            anchorLeft={mentionLeft}
          />
        )}

        {attachmentError && (
          <div
            role="alert"
            data-chat-attachment-error="true"
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 8,
              padding: "8px 10px",
              border: "1px solid color-mix(in srgb, var(--red-deep) 26%, var(--paper-edge))",
              borderRadius: 10,
              background: "color-mix(in srgb, var(--red-deep) 7%, var(--paper))",
              color: "var(--red-deep)",
              fontSize: 11.5,
              lineHeight: 1.45,
            }}
          >
            <span style={{ flex: 1, minWidth: 0 }}>{attachmentError}</span>
            <button
              type="button"
              onClick={() => setAttachmentError(null)}
              aria-label={t("common.close")}
              title={t("common.close")}
              style={{
                flexShrink: 0,
                width: 24,
                height: 24,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                border: 0,
                borderRadius: 6,
                background: "transparent",
                color: "currentColor",
                cursor: "pointer",
              }}
            >
              <IconClose size={12} />
            </button>
          </div>
        )}

        {restoredGroup && !recoveredFiles.length && (
          <div role="status" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 12, color: "var(--ink-soft)" }}>
            {restoreFailed ? (locale === "ko" ? "첨부를 불러오지 못했습니다." : "Attachments unavailable.")
              : (locale === "ko" ? "첨부 불러오는 중…" : "Loading attachments…")}
            {restoreFailed && <button type="button" onClick={() => { setRestoreFailed(false); setRestoreAttempt(n => n + 1); }}
              style={{ background: "transparent", border: 0, color: "var(--ink)", fontWeight: 550, cursor: "pointer" }}>
              {locale === "ko" ? "다시 불러오기" : "Retry"}
            </button>}
            <button type="button" onClick={() => changeRecoveredFiles([])}
              style={{ background: "transparent", border: 0, color: "var(--ink)", cursor: "pointer" }}>
              {locale === "ko" ? "첨부 제거" : "Remove attachments"}
            </button>
          </div>
        )}
        {recoveredFiles.length > 0 && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <MediaStrip variant="composer" locale={locale === "ko" ? "ko" : "en"}
              items={recoveredFiles.map((file): MediaStripItem => {
                const image = file.mediaType.startsWith("image/") && file.fileUrl;
                return { key: file.id, name: file.name, kind: image ? "image" : "file",
                  src: image || undefined, thumbSrc: image || undefined, meta: formatChatFileSize(file.size) };
              })} />
            <button type="button" disabled={savingFiles} onClick={() => changeRecoveredFiles([])}
              style={{ background: "transparent", border: 0, color: "var(--muted-deep)", fontSize: 12, cursor: "pointer" }}>
              {locale === "ko" ? "복원한 첨부 모두 제거" : "Remove restored attachments"}
            </button>
          </div>
        )}
        {/* 첨부: 사진·영상은 썸네일, 그 밖의 파일은 아이콘+이름 타일 — 한 줄 가로 띠, 각각 × (media-carousel 2026-11-03) */}
        {(images.length > 0 || fileGrants.length > 0) && (
          <MediaStrip
            variant="composer"
            locale={locale === "ko" ? "ko" : "en"}
            items={[
              ...images.map((img, i): MediaStripItem => ({
                key: `inline:${i}:${img.name ?? ""}`, kind: "image", name: img.name || (locale === "ko" ? "사진" : "Picture"),
                src: img.dataUrl, thumbSrc: img.dataUrl, onRemove: () => removeImage(i),
              })),
              ...fileGrants.map((g, i): MediaStripItem => {
                const preview = filePreviews.get(g.grant.scope.token);
                const kind = g.kind === "directory" ? "folder" : mediaKindOf(g.mediaType, g.name);
                return {
                  key: `file:${g.grant.scope.token}:${i}`, kind: preview ? kind : kind === "folder" ? "folder" : "file", name: g.name,
                  src: preview, thumbSrc: kind === "image" ? preview : undefined, meta: g.kind === "directory" ? undefined : formatChatFileSize(g.size),
                  onRemove: () => setFileGrants((a) => a.filter((_, j) => j !== i)),
                };
              }),
            ]}
          />
        )}

        {pastedTexts.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: 0 }}>
            {pastedTexts.map((p, i) => (
              <span key={`t${i}`} title={p.text.slice(0, 300)} style={{ display: "inline-flex", alignItems: "center", gap: 6, maxWidth: 240, padding: "4px 9px", borderRadius: 999, border: "1px solid var(--paper-edge, var(--paper-edge-strong))", background: "var(--paper-2, var(--paper-2))", fontSize: 12 }}>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</span>
                <button type="button" aria-label={locale === "ko" ? "텍스트 제거" : "Remove text"} onClick={() => setPastedTexts((a) => a.filter((_, j) => j !== i))} style={{ border: 0, background: "transparent", cursor: "pointer", padding: 0, lineHeight: 1, opacity: 0.6 }}>×</button>
              </span>
            ))}
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          multiple
          style={{ display: "none" }}
          onChange={(e) => {
            if (e.target.files) void addFiles(e.target.files);
            e.target.value = "";
          }}
        />

        {turnCalls.length > 0 ? <div className="chat-turn-calls" aria-label={locale === "ko" ? "이번 턴에 호출할 에이전트" : "Agents for this turn"}>
          {turnCalls.map((call) => <button type="button" key={call.key} onClick={() => setTurnCalls((current) => current.filter((item) => item.key !== call.key))}>@{call.label}<span>×</span></button>)}
        </div> : null}

        {/* 텍스트 영역 */}
        {command === "/archive" && unavailable && (
          <div role="status" style={{ color: "var(--ink-soft)", fontSize: 13 }}>
            {locale === "ko" ? "작업이 끝난 뒤 첨부나 답장 없이 보관하세요." : "Archive an idle conversation without attachments or a reply."}
          </div>
        )}
        {session && unavailable && (
          <div role="status" style={{ color: "var(--ink-soft)", fontSize: 13 }}>
            {!session.valid
              ? (locale === "ko" ? "대화 제목은 한 줄로 200자 이내로 입력하세요." : "Use a single line of up to 200 characters for the title.")
              : (locale === "ko" ? "작업이 끝나면 첨부 없이 새 대화를 시작하세요." : "Start a new chat without attachments when the current turn finishes.")}
          </div>
        )}
        {resumeSearch !== null && onResumeChat && !hasPayload && !busy && <WorkResumeDialog initialQuery={resumeSearch} ko={locale === "ko"}
          projectId={activeProjectId ?? null} current={activeChatId ?? undefined}
          onClose={() => setResumeSearch(null)} onResume={onResumeChat} />}
        {inventory && <WorkPluginsDialog key={inventory} mcp={inventory === "/mcp"} ko={locale === "ko"} onClose={() => setInventory(null)} />}
        {usageOpen && <WorkUsageDialog kind={commandRuntimeKind ?? runtime?.kind} ko={locale === "ko"} onClose={() => setUsageOpen(false)} />}
        {extraLocalArgument(command) && <div role="status" style={{ color: "var(--ink-soft)", fontSize: 13 }}>
          {locale === "ko" ? extraLocalArgument(command) + "만 입력하세요." : "Enter " + extraLocalArgument(command) + " on its own."}
        </div>}
        {hasPermissionArgument(command) && (
          <div role="status" style={{ color: "var(--ink-soft)", fontSize: 13 }}>
            {locale === "ko" ? "/permissions만 입력한 뒤 목록에서 권한을 선택하세요." : "Enter /permissions on its own, then choose a permission level."}
          </div>
        )}
        {command === "/goal" && !viewGoal && <div role="status" style={{ color: "var(--ink-soft)", fontSize: 13 }}>{goalArgumentHint(locale === "ko")}</div>}
        {localNotice && <div role="status" style={{ color: "var(--ink-soft)", fontSize: 13 }}>{localNotice}</div>}
        {invalidModel && <div role="status" style={{ color: "var(--ink-soft)", fontSize: 13 }}>{modelArgumentHint(locale === "ko")}</div>}
        {slash.changed && <div role="status" style={{ color: "var(--ink-soft)", fontSize: 13 }}>{slash.changeNotice}</div>}
        {slash.warning && <div role="status" style={{ color: "var(--ink-soft)", fontSize: 13 }}>{slash.warning}</div>}
        {slash.menu}
        <textarea
          ref={textareaRef}
          {...slash.bindings}
          data-chat-input="true"
          readOnly={savingFiles}
          aria-busy={readingFiles || savingFiles}
          aria-label={locale === "ko" ? "채팅 입력" : "Chat message"}
          value={input}
          onChange={onInputChange}
          onCompositionUpdate={composerEnter.onCompositionUpdate}
          onCompositionEnd={composerEnter.onCompositionEnd}
          onKeyDown={(e) => {
            if (slash.handleKey(e)) return;
            // 한글 등 IME 조합 중에는 어떤 단축키도 가로채지 않는다 — 조합 중 Enter는 글자 확정,
            // Esc는 조합 취소다. 가로채면 한글 입력 중 조기 전송 / 실행 정지가 오발동한다.
            // 단, 한글 음절을 확정하는 Enter 는 확정 직후 전송한다(자동완성이 떠 있지 않을 때).
            if (e.nativeEvent.isComposing || e.keyCode === 229) {
              if (!(trigger && autocompleteOptions.length > 0)) composerEnter.handleEnter(e);
              return;
            }
            // 자동완성 popover가 떠 있을 때 ↑↓/Enter/Tab/Esc 가로챔
            if (trigger && autocompleteOptions.length > 0) {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIndex((i) =>
                  i < 0 ? 0 : (i + 1) % autocompleteOptions.length,
                );
                return;
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIndex((i) =>
                  i <= 0 ? autocompleteOptions.length - 1 : i - 1,
                );
                return;
              }
              // Tab = 텍스트만 자동완성(실행/전송 안 함). Enter = 선택(앱 명령 실행 / 에이전트 콜 / 텍스트 삽입).
              if (e.key === "Tab") {
                e.preventDefault();
                const opt = selectedAutocompleteOption();
                if (opt) applyAutocomplete(opt, true);
                return;
              }
              if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) {
                // 여기까지 왔다는 것은 목록에 후보가 있다는 뜻이고(위 가드),
                // selectedAutocompleteOption() 은 아무것도 안 골랐어도 첫 후보로 떨어진다.
                // 그래서 Enter 는 늘 무언가를 고른다 — 삼켜지는 경우는 없다.
                e.preventDefault();
                const opt = selectedAutocompleteOption();
                if (opt) applyAutocomplete(opt);
                return;
              }
            }
            // 매칭 후보가 없으면 Enter는 사용자가 쓴 텍스트 그대로 전송한다. Tab만 포커스 이탈 방지.
            if (trigger && e.key === "Tab" && !e.metaKey && !e.ctrlKey) {
              e.preventDefault();
              return;
            }
            if (trigger && e.key === "Escape") {
              setTrigger(null);
              e.preventDefault();
              return;
            }
            // 실행 중 Cmd/Ctrl+Esc = 정지. 일반 Esc는 입력/IME 취소와 겹쳐 오발동하기 쉽다.
            if (busy && onStop && e.key === "Escape" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              onStop();
              return;
            }
            // Enter = 즉시 전송, Shift+Enter = 줄바꿈. (자동완성 열림 시는 위에서 선택 처리)
            composerEnter.handleEnter(e);
          }}
          onPaste={(e) => {
            const items = e.clipboardData?.items;
            if (!items) return;
            const files: File[] = [];
            for (const it of Array.from(items)) {
              if (it.type.startsWith("image/")) {
                const f = it.getAsFile();
                if (f) files.push(f);
              }
            }
            if (files.length > 0) {
              e.preventDefault();
              void addFiles(files);
              return;
            }
            // 긴 텍스트 붙여넣기 → 입력창을 채우지 않고 에셋 칩으로 접는다(ChatGPT/Claude 패턴).
            const pasted = e.clipboardData?.getData("text/plain") ?? "";
            if (pasted.length > 1200) {
              e.preventDefault();
              const firstLine = pasted.split("\n").find((l) => l.trim())?.trim().slice(0, 40) || "text";
              setPastedTexts((a) => [...a, { name: `${firstLine}… (${pasted.length}${locale === "ko" ? "자" : " chars"})`, text: pasted }]);
            }
          }}
          placeholder={
            disabled
              ? t("chatinput.placeholder_disabled")
              : busy
                ? t("chatinput.placeholder_steering")
              : workspacePane ? t("chatinput.placeholder_pane") : placeholder ?? t("chatinput.placeholder_rich")
          }
          rows={1}
          disabled={disabled}
          /* 초점 링은 감싼 작성창(.chat-input-shell:focus-within)이 그린다. */
          data-focus-ring="wrapper"
          style={{
            width: "100%",
            border: "none",
            outline: "none",
            fontSize: 14,
            lineHeight: 1.5,
            background: "transparent",
            color: "var(--ink)",
            resize: "none",
            padding: 0,
            fontFamily: "var(--font-body)",
            minHeight: 21,
            maxHeight: 150,
            overflowY: "auto",
            boxSizing: "border-box",
          }}
        />

        {unconfinedWriteLine && <div role="status" data-composer-confinement="none" title={confinementChipText("none", locale === "ko" ? "ko" : "en") ?? undefined} style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11.5, color: "var(--amber-deep)", padding: "0 2px 4px" }}><IconAlertTriangle size={12} aria-hidden="true" />{unconfinedWriteLine}</div>}
        {/* 하단 툴바 */}
        <div className="chat-input-toolbar" ref={toolbarRef}>
          <div className="chat-input-tools-left" data-fit-box>
            {dock(runtimeControls)}
            {/* + 메뉴 */}
            <button
              type="button"
              data-popover-trigger="plus"
              onClick={() => {
                setPlusOpen((v) => !v);
                setPlusSubmenu(null);
              }}
              data-chat-plus-button="true"
              aria-label={t("chatinput.plus")}
              aria-expanded={plusOpen}
              aria-haspopup="menu"
              title={t("chatinput.plus")}
              disabled={disabled}
              style={toolBtnStyle(plusOpen)}
            >
              <IconPlus size={15} />
            </button>

            {dock(<>
            {/* 활성 실행 모드는 하나의 상태 그룹으로 묶는다. 설정은 + 메뉴에서 찾고,
                이곳에서는 현재 켜진 모드를 확인하거나 바로 끌 수 있다. */}
            {(showModeToggles && !projectOrchestration && (continuousMode || swarmMode)) && (
              <div className="chat-input-hep-toggle-group" role="group" aria-label={locale === "ko" ? "활성 실행 모드" : "Active run modes"}>
                {showModeToggles && !projectOrchestration && continuousMode && <button
                  type="button"
                  className="chat-input-hep-chip active"
                  onClick={() => onToggleContinuous?.()}
                  disabled={disabled}
                  title={`${locale === "ko" ? "계속 라이브로" : "Keep going live"} — ${locale === "ko" ? "끄기" : "turn off"}`}
                  aria-pressed={true}
                >
                  <span className="chat-input-hep-dot" aria-hidden />
                  <span className="chat-input-hep-label">{locale === "ko" ? "계속 라이브로" : "Keep going live"}</span>
                </button>}
                {showModeToggles && !projectOrchestration && swarmMode && <button
                  type="button"
                  className="chat-input-hep-chip active"
                  onClick={() => onToggleSwarm?.()}
                  disabled={disabled}
                  title={`${locale === "ko" ? "스웜" : "Swarm"} — ${locale === "ko" ? "끄기" : "turn off"}`}
                  aria-pressed={true}
                >
                  <IconNetwork size={12} aria-hidden />
                  <span className="chat-input-hep-label">{locale === "ko" ? "스웜" : "Swarm"}</span>
                </button>}
              </div>
            )}

            {/* 권한 칩 */}
            <button
              className="chat-input-chip"
              data-fit-chip="permission"
              aria-label={permissionTitle}
              title={permissionTitle}
              data-chat-always-approved={alwaysApproval.enabled ? "true" : "false"}
              aria-expanded={permOpen}
              aria-haspopup="menu"
              data-popover-trigger="permission"
              onClick={() => setPermOpen((v) => !v)}
              disabled={disabled}
              style={{
                ...toolBtnStyle(permOpen),
                width: "auto",
                padding: "0 10px",
                gap: 6,
                fontSize: 11,
                fontWeight: 600,
                color:
                  permissions === "full"
                    ? "var(--red-deep)"
                    : permissions === "write"
                      ? "var(--amber-deep)"
                      : "var(--green-deep)",
              }}
            >
              {alwaysApproval.enabled ? <IconCheck size={13} /> : <IconShield size={13} />}
              <span className="chat-input-chip-label" data-fit-label>
                {permissionLabel}
              </span>
              <IconChevronDown size={11} style={{ opacity: 0.6, flexShrink: 0 }} />
            </button>

            {/* 모델·작업량은 권한 바로 뒤에 둔다. 둘 다 이 작업의 실행 범위를 정하는 설정이다. */}
            {runtime &&
              ((modelOptions?.length ?? 0) > 0 || effortOptionsForModel(runtime).length > 0
                || (runtime.kind === "byok" && Boolean(runtime.model?.trim()))) && (
                <button
                  ref={modelTriggerRef}
                  className="chat-input-chip chat-input-model-chip"
                  data-fit-chip="model"
                  data-popover-trigger="model"
                  onClick={() => setModelOpen((v) => !v)}
                  disabled={disabled}
                  title={`${t("chatinput.model")}: ${modelChipLabel(runtime, modelOptions ?? [])}`}
                  aria-label={`${t("chatinput.model")}: ${modelChipLabel(runtime, modelOptions ?? [])}`}
                  aria-expanded={modelOpen}
                  aria-haspopup="menu"
                  style={{
                    ...toolBtnStyle(modelOpen),
                    width: "auto",
                    padding: "0 10px",
                    gap: 6,
                    fontSize: 11,
                    fontWeight: 600,
                    color: "var(--ink-soft)",
                  }}
                >
                  <IconSparkles size={13} style={{ color: "var(--accent)", flexShrink: 0 }} />
                  <span className="chat-input-chip-label" data-fit-label>
                    {modelChipLabel(runtime, modelOptions ?? [])}
                  </span>
                  <IconChevronDown size={11} style={{ opacity: 0.6, flexShrink: 0 }} />
                </button>
              )}
            </>)}

          </div>

          <div className="chat-input-tools-right" data-fit-box style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {dock(<>
            {/* 컨텍스트 지표는 "Runtime" 상태표가 아니라 세션 전환/정리 진입점이다. */}
            {tokensUsage && (
              <div className="chat-input-context-control" style={{ flexShrink: 0 }}>
                <button
                  type="button"
                  data-popover-trigger="context"
                  data-fit-chip="context"
                  className="chat-input-context-pill"
                  title={`${t("chatinput.context.menu_title")} · ${contextTokenLabel}`}
                  aria-label={t("chatinput.context.menu_title")}
                  aria-expanded={contextMenuOpen}
                  onClick={() => setContextMenuOpen((open) => !open)}
                  style={{
                    display: "flex", alignItems: "center", gap: 6,
                    padding: "0 8px", height: 26, borderRadius: 13,
                    background: "var(--fill-1)", border: "1px solid var(--paper-edge)",
                    fontSize: 10, fontWeight: 650, color: "var(--muted-deep)",
                    minWidth: 0, cursor: "pointer",
                  }}
                >
                  <span className="chat-input-context-icon" aria-hidden><IconLayers size={13} /></span>
                  <span className="chat-input-context-label">{t("chatinput.context.label")}</span>
                  <span className="chat-input-context-percent" style={{ color: "var(--accent)" }}>{contextTokenLabel}</span>
                  <span className="chat-input-context-chevron" aria-hidden><IconChevronDown size={10} style={{ opacity: 0.65 }} /></span>
                </button>
                {(contextMenuOpen || statusOpen) && (
                  <section
                    role="dialog"
                    aria-label={contextTitle}
                    data-chat-context-menu="true"
                    data-popover-kind={statusOpen ? "status" : "context"}
                    style={{
                      position: "absolute", top: 0, left: 0, zIndex: 50, maxWidth: "var(--menu-space-x, 100vw)",
                      width: "min(286px, calc(100% - 32px))", padding: 10, display: "grid", gap: 8,
                      border: "1px solid var(--paper-edge)", borderRadius: "var(--popup-radius)",
                      background: "var(--popup-card-bg)", boxShadow: "var(--popup-shadow)",
                      maxHeight: "min(400px, var(--menu-space-y, 65dvh))", overflowY: "auto",
                    }}
                  >
                    <div style={{ display: "grid", gap: 6 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--ink)", fontSize: 12, fontWeight: 700 }}>
                        <IconLayers size={16} aria-hidden />
                        <span>{contextTitle}</span>
                      </div>
                      {statusOpen && (
                        <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 12px", margin: "6px 0", fontSize: 12, color: "var(--ink-muted)" }}>
                          <dt>{locale === "ko" ? "모델" : "Model"}</dt>
                          <dd style={{ margin: 0, color: "var(--ink)", overflowWrap: "anywhere", textAlign: "right" }}>
                            {[commandRuntimeKind && runtimeProviderLabel(commandRuntimeKind), statusModel?.trim()].filter(Boolean).join(" · ") || (locale === "ko" ? "기본 설정" : "Default")}
                          </dd>
                          <dt>{locale === "ko" ? "권한" : "Permissions"}</dt>
                          <dd style={{ margin: 0, color: "var(--ink)", textAlign: "right" }}>{permissionLabel}</dd>
                        </dl>
                      )}
                      <ContextBreakdown chatId={activeChatId} locale={locale}
                        fallbackLabel={statusOpen ? (tokensUsage.current ? `~${tokensUsage.current.toLocaleString()}` : "—") : contextTokenLabel} />
                    </div>
                    {!statusOpen && <>
                      <button
                        type="button"
                        onClick={() => { setContextMenuOpen(false); onSessionAction?.("new"); }}
                        disabled={!onSessionAction}
                        style={contextMenuActionStyle}
                      >
                        <IconPlus size={17} style={{gridRow: "1 / span 2", alignSelf: "center"}} />
                        <span style={{ color: "var(--ink)", fontSize: 11.5, fontWeight: 780 }}>{t("chatinput.context.new")}</span>
                        <span style={contextMenuActionDescStyle}>{t("chatinput.context.new_desc")}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => { setContextMenuOpen(false); onSessionAction?.("clear"); }}
                        disabled={!onSessionAction || busy}
                        title={busy ? t("chatinput.context.clear_busy") : undefined}
                        style={{ ...contextMenuActionStyle, opacity: busy ? 0.55 : 1, cursor: busy ? "not-allowed" : "pointer" }}
                      >
                        <IconTrash size={17} style={{gridRow: "1 / span 2", alignSelf: "center"}} />
                        <span style={{ color: "var(--ink)", fontSize: 11.5, fontWeight: 780 }}>{t("chatinput.context.clear")}</span>
                        <span style={contextMenuActionDescStyle}>{t("chatinput.context.clear_desc")}</span>
                      </button>
                      {busy && <p style={{ margin: 0, color: "var(--amber-deep)", fontSize: 10.5, lineHeight: 1.4 }}>{t("chatinput.context.clear_busy")}</p>}
                    </>}
                  </section>
                )}
              </div>
            )}
            
            {(planMode || effectiveGoalMode || (goalControlled && showModeToggles && activeProjectId)) && (
              <div className="chat-input-active-modes" style={{ display: "flex", gap: 4 }}>
                {planMode && (
                  <button
                    className="chat-input-chip"
                    data-fit-chip="mode"
                    data-work-plan="true"
                    onClick={() => { setPlanMode(false); textareaRef.current?.focus(); }}
                    title={t("chatinput.plan_mode")}
                    aria-label={locale === "ko" ? "계획 모드 해제" : "Exit plan mode"}
                    style={activeModeChipStyle}
                  >
                    <IconRoute size={12} />
                    <span className="chat-input-chip-label" data-fit-label>{t("chatinput.plan_mode")}</span><IconClose size={10} />
                  </button>
                )}
                {(effectiveGoalMode || (goalControlled && showModeToggles && activeProjectId)) && (
                  <span className="chat-input-chip" data-fit-chip="mode" data-goal-chip="true" style={{ ...activeModeChipStyle, padding: 0, gap: 0 }}>
                    <button type="button" data-goal-chip-open="true"
                      onClick={() => effectiveGoalMode && goalControlled ? requestGoalPanelOpen(activeChatId) : void changeGoal(!goalOn)}
                      disabled={!(effectiveGoalMode && goalControlled) && !!goalUnavailable}
                      title={effectiveGoalMode && goalControlled ? (locale === "ko" ? "목표 열기" : "Open goal") : goalAction}
                      aria-label={t("chatinput.goal_mode")}
                      style={{ display: "inline-flex", alignItems: "center", gap: 5, minWidth: 0, height: "100%", padding: "0 3px 0 8px", border: 0, background: "transparent", color: "inherit", font: "inherit", cursor: "pointer" }}>
                      <IconTarget size={12} />
                      <span className="chat-input-chip-label" data-fit-label>{t("chatinput.goal_mode")}</span>
                    </button>
                    <button type="button" role="switch" aria-checked={goalOn} aria-label={goalAction}
                      title={goalAction} disabled={!!goalUnavailable} onClick={() => void changeGoal(!goalOn)}>
                      <ModeTrack on={goalOn} compact />
                    </button>
                  </span>
                )}
              </div>
            )}

            </>)}

            {/* 실행 중에는 Stop을 하나만 유지하고, 원형 버튼은 추가 지시(steering) 전송에 쓴다. */}
            {(() => {
              const showStop = busy && !!onStop;
              const stopLabel = stopRequested
                ? locale === "ko"
                  ? "중지 요청됨"
                  : "Stopping"
                : effectiveGoalMode ? (locale === "ko" ? "현재 실행 중지" : "Stop current run") : t("chat.stop");
              return (
                <>
                  {showStop && (
                    <button
                      type="button"
                      className="chat-input-stop-button"
                      data-chat-stop-button="true"
                      onClick={() => {
                        if (!stopRequested) onStop?.();
                      }}
                      disabled={stopRequested}
                      aria-label={stopLabel}
                      title={stopLabel}
                      style={{
                        width: 38,
                        height: 38,
                        flexShrink: 0,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        borderRadius: 11,
                        border: "1px solid var(--paper-edge)",
                        background: "var(--paper)",
                        color: stopRequested ? "var(--muted-deep)" : "var(--ink)",
                        opacity: stopRequested ? 0.72 : 1,
                        cursor: stopRequested ? "default" : "pointer",
                      }}
                    >
                      <span
                        style={{
                          width: 10,
                          height: 10,
                          border: "1.8px solid currentColor",
                          borderRadius: 2.5,
                          display: "inline-block",
                          flexShrink: 0,
                        }}
                        aria-hidden
                      />
                    </button>
                  )}
                  <span className="chat-input-voice">
                    <OneVoiceInputHelp locale={locale === "ko" ? "ko" : "en"} composerRef={textareaRef} disabled={disabled} surface="work" />
                  </span>
                  <button
                    type="button"
                    className="chat-input-hep-caret"
                    data-popover-trigger="hep"
                    aria-haspopup="menu"
                    aria-expanded={hepOpen}
                    aria-label={locale === "ko" ? "HEP로 실행" : "Run with HEP"}
                    title={locale === "ko" ? "HEP로 실행 — 이번 메시지만" : "Run with HEP: this message only"}
                    disabled={submitDisabled || busy || Boolean(pickerAction)}
                    onClick={() => setHepOpen((v) => !v)}
                  >
                    <IconChevronDown size={13} aria-hidden />
                  </button>
                  <button
                    type="button"
                    className="chat-input-send-button"
                    data-chat-steering-send={busy && !pickerAction ? "true" : undefined}
                    onMouseDown={slash.choiceLabel ? e => e.preventDefault() : undefined}
                    onClick={submit}
                    disabled={submitDisabled}
                    /* 아무것도 안 썼을 때 회색인 것은 사유를 적을 필요가 없다(보면 안다). */
                    data-disabled-reason={submitDisabled && nothingToSend ? "empty-input" : undefined}
                    aria-label={pickerAction ?? (busy
                      ? (locale === "ko" ? "진행 중 작업에 지시 추가" : "Add instruction to the ongoing task")
                      : t("chatinput.send"))}
                    title={submitDisabledReason ?? pickerAction ?? (busy
                      ? (locale === "ko" ? "현재 실행을 유지하고 완료 후 다음 지시를 이어서 실행합니다" : "Keeps the current execution running, then continues with the next instruction")
                      : undefined)}
                    style={{
                      width: 38,
                      height: 38,
                      flexShrink: 0,
                      borderRadius: "50%",
                      background: !submitDisabled ? "var(--ink)" : "var(--paper-2)",
                      color: submitDisabled ? "var(--muted-deep)" : "var(--paper)",
                      border: `1px solid ${!submitDisabled ? "var(--ink)" : "var(--paper-edge)"}`,
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      boxShadow: !submitDisabled ? "0 4px 12px rgba(15, 18, 20, 0.16)" : "none",
                      cursor: submitDisabled ? "default" : "pointer",
                    }}
                  >
                    {slash.choiceLabel ? <IconSearch size={17} /> : command === "/permissions" ? <IconShield size={17} aria-hidden /> : pickerAction ? <IconLayers size={17} aria-hidden /> : <IconArrowUp size={15} />}
                  </button>
                </>
              );
            })()}
          </div>
        </div>
      </div>
      {dockChips && <div className="chat-input-chip-dock" ref={setChipDock} data-chat-chip-dock="true" />}
    </footer>
  );
}

export function ComposerGoalBar({
  label,
  criteria,
  plan,
  runStatus,
  pauseReason,
  blockedReason,
  goalStatusStale = false,
  onResume,
  onPause,
  onEdit,
  chatId,
  onEndGoal,
  placement = "composer",
  nextWake = null,
  details,
}: {
  label?: string;
  criteria?: string[];
  plan?: GoalPlanView | null;
  runStatus?: string;
  pauseReason?: string | null;
  /** 막힌 이유 — 저장소에는 있는데 화면까지 오지 않던 값이다. */
  blockedReason?: string | null;
  /** Main Goal observation failed; do not expose actions from the old snapshot. */
  goalStatusStale?: boolean;
  onResume?: () => void;
  onPause?: () => void;
  onEdit?: (objective: string) => Promise<boolean>;
  /** 편집 = 오른쪽 "목표" 탭(목표 전용 패널). 패널이 없으면 예전 편집기. */
  chatId?: string | null;
  onEndGoal: () => void;
  /** "top": the screen's single Goal surface above the conversation instead of a tab on the composer. */
  placement?: "composer" | "top";
  /** When the host next starts a turn for this Goal (wake-arbiter), shown as one line. */
  nextWake?: GoalNextWake | null;
  /** What the screen used to show as a second Goal bar (schedules, holds); renders nothing when there is nothing to say. */
  details?: ReactNode;
}) {
  const { locale } = useT();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  /*
   *
   *
   *
   *   그런데 이 막대는 `paused` 만 알고 `blocked` 는 몰라서, 아래 기본 문구로 떨어졌다:
   *   **"다음 요청으로 목표와 성공 기준을 확정합니다"** — 이미 굴러가다 막힌 목표에게
   *   아직 시작도 안 한 것처럼 말한 것이다. "안 닫힌다, 진행도 안 된다" 가 이 모습이다.
   *
   *   그리고 일시정지 사유도 둘(app_closed·crash_recovery)만 알아서, 실제로 걸려 있던
   *   `budget`(예산 소진)은 그냥 "일시정지됨" 으로만 나왔다 — 무엇을 하면 되는지가 없다.
   *
   *   Known reasons have concise product copy. Diagnostic codes stay in the
   *   tooltip instead of taking over the input bar.
   */
  const observed = !goalStatusStale;
  // runtime_unavailable, agent_paused) continues on its own and reads like running; only an explicit stop or an
  // owner-needed stop (approval, budget) shows the stopped copy.
  const displayState = goalDisplayState({ status: runStatus, pauseReason, blockedReason });
  const paused = observed && runStatus === "paused" && displayState !== "running";
  const pausing = observed && runStatus === "pausing";
  const blocked = observed && (runStatus === "blocked" || runStatus === "failed");
  const ownerReview = observed && runStatus === "blocked" && GOAL_OWNER_REVIEW_REASONS.has(blockedReason ?? "");
  const budgetPause = paused && Boolean(pauseReason && (pauseReason === "budget" || pauseReason.startsWith("budget_")));
  const knownReason = (reason: string | null | undefined): string | null => {
    if (!reason) return null;
    if (GOAL_OWNER_REVIEW_REASONS.has(reason)) return locale === "ko"
      ? "완료 근거 부족 · 목표 패널에서 조건 검토 후 근거를 보내거나 목표를 수정하고 재개해 주세요"
      : "Completion evidence needed · review criteria in the Goal panel, send evidence or edit the goal, then Resume";
    if (reason === "goal_owner_answer_required") return locale === "ko" ? "질문에 대한 답변 대기" : "Waiting for your answer to the question";
    if (reason === "app_closed") return locale === "ko" ? "앱이 종료되어 멈춤" : "Stopped when the app closed";
    if (reason === "crash_recovery") return locale === "ko" ? "이전 실행 중단을 감지해 멈춤" : "Stopped after recovering an interrupted run";
    if (reason === "budget" || reason.startsWith("budget_")) return locale === "ko" ? "정해 둔 예산·횟수를 다 써서 멈춤 — 새 목표로 이어가 주세요" : "Stopped after using the set budget. Continue as a new goal";
    // 원장이 실제로 적는 정지 사유(2026-09-14 실측: 셋 다 "작업이 멈췄습니다"로만 보였다).
    if (reason === "stall_window_exhausted") return locale === "ko" ? "같은 결과가 세 번 반복돼 멈춤 — 무엇이 막혔는지 알려 주면 이어갑니다" : "Stopped after the same result three times. Tell me what is blocking and I will continue";
    if (reason === "goal_wait_deadline") return locale === "ko" ? "기다리던 조건이 기한 안에 오지 않아 멈춤 — 다시 보내면 이어갑니다" : "Stopped because the awaited condition did not arrive in time. Send again to continue";
    if (reason === "goal_wait_ongoing_authority_required") return locale === "ko"
      ? "이 Goal의 다음 판단 주기는 확인 대기 중입니다 · 별도 예약 실행 상태는 자동화에서 확인하세요"
      : "This Goal's next decision cycle awaits confirmation · check Automations for separately scheduled runs";
    if (reason === "goal_wait_claimed_dispatch_uncertain") return locale === "ko"
      ? "이전 호출의 전달·실행 결과가 불확실합니다 — 자동 재실행을 막고 기록을 보존했습니다"
      : "The previous dispatch outcome is uncertain. Automatic replay stopped and history preserved";
    if (reason === "goal_wait_claimed_binding_changed") return locale === "ko"
      ? "Goal 연결이 바뀌었습니다 — 자동 재실행을 막고 기록을 보존했습니다"
      : "The Goal binding changed: automatic replay stopped and history preserved";
    if (reason === "goal_resume_effect_boundary_uncertain") return locale === "ko"
      ? "이전 호출의 효과 경계를 확인할 수 없습니다 — 자동 재실행을 막고 기록을 보존했습니다"
      : "The previous effect boundary could not be verified. Automatic replay stopped and history preserved";
    if (reason.startsWith("goal_wait_")) return locale === "ko" ? "기다리던 실행·파일을 더 지켜볼 수 없어 멈춤 — 다시 보내면 이어갑니다" : "Stopped because the awaited run or file could no longer be watched. Send again to continue";
    if (reason === "runtime_unavailable") return locale === "ko" ? "실행할 엔진이 없어 멈춤" : "Stopped because no runtime was available";
    if (reason === "approval_required") return locale === "ko" ? "승인이 필요해 멈춤" : "Stopped waiting for approval";
    if (reason === "user") return locale === "ko" ? "직접 멈춤" : "Stopped by you";
    if (reason === "verification_inconclusive") {
      return locale === "ko"
        ? "결과를 확인하지 못해 멈춤 — 완료로 볼 근거가 부족합니다"
        : "Stopped because the result could not be verified";
    }
    if (reason === "verification_failed") {
      return locale === "ko"
        ? "성공 기준을 충족하지 못해 멈춤 — 검증 결과를 확인해 주세요"
        : "Stopped because acceptance criteria were not met. Review the verification result";
    }
    const verificationReasons: Record<string, [string, string]> = {
      "verification_repair_stalled": ["수정 후에도 같은 기준을 통과하지 못해 멈춤", "Stopped after repeated repairs did not satisfy the same criteria"],
      "verification_prerequisite:authentication_required": ["연결된 계정의 인증이 필요해 멈춤", "Stopped because account authentication is required"],
      "verification_prerequisite:permission_required": ["추가 권한이 필요해 멈춤", "Stopped because additional permission is required"],
      "verification_prerequisite:approval_required": ["도구 승인 경로 확인이 필요해 멈춤", "Stopped because the required tool approval path needs attention"],
      "verification_prerequisite:entitlement_required": ["계정의 이용 권한이나 크레딧 확인이 필요해 멈춤", "Stopped because account access or credits need attention"],
      "verification_prerequisite:environment_unavailable": ["필요한 실행 환경을 사용할 수 없어 멈춤", "Stopped because a required environment is unavailable"],
      "verification_prerequisite:user_stopped": ["사용자 요청으로 멈춤", "Stopped at your request"],
    };
    const verificationReason = verificationReasons[reason];
    if (verificationReason) return verificationReason[locale === "ko" ? 0 : 1];
    return locale === "ko" ? "작업이 멈췄습니다" : "The task stopped";
  };
  const stoppedCopy = knownReason(blocked ? (blockedReason ?? pauseReason) : pauseReason)
    ?? (blocked
      ? (locale === "ko"
        ? "멈췄는데 이유가 기록되지 않았습니다. 같은 내용을 다시 보내면 이어서 진행합니다."
        : "It stopped and no reason was recorded. Send the same request again to continue.")
      : (locale === "ko" ? "일시정지됨" : "Paused"));
  const title = pausing ? (locale === "ko" ? "실행을 멈추는 중 · 목표는 보존됩니다" : "Stopping execution · goal preserved") : (paused || blocked)
    ? stoppedCopy
    : runStatus === "verifying"
      ? (locale === "ko" ? "결과를 성공 기준과 대조하는 중" : "Checking the result against acceptance criteria")
    : goalObjectiveDisplay(label ?? "") || (locale === "ko"
      ? "다음 요청으로 목표와 성공 기준을 확정합니다"
      : "Your next request will define the goal and its acceptance criteria");
  // These are plan steps, never a count of verified acceptance criteria.
  const steps = observed && !plan?.fallback ? plan?.tactics?.filter(step => step.status !== "retired") : null;
  const progress = steps && steps.length > 1 ? { done: plan?.confirmed ?? steps.filter(step => step.status === "done").length, total: steps.length } : null;
  const criteriaTitle = (criteria ?? []).join("\n");
  const editable = observed && Boolean(onEdit && label && ["paused", "blocked", "queued", "waiting_user", "draft"].includes(runStatus ?? ""));
  /*
   *
   * the composer. Like the plan/todo strip of Claude Code and Codex it is now one quiet row — objective, a status dot,
   * the criteria count — and opens for the criteria, plan, next check and automation links. Only a stop reason stays
   * visible while folded, because it asks the owner to act.
   */
  const objective = goalObjectiveDisplay(label ?? "");
  const tone = pausing ? "pausing" : blocked ? "blocked" : paused ? "paused" : runStatus === "verifying" ? "verifying"
    : displayState === "needs_owner" ? "owner" : displayState === "running" ? "running" : "idle";
  const toneLabel: Record<string, [string, string]> = {
    owner: ["응답 대기", "Needs input"], running: ["진행 중", "Running"], verifying: ["확인 중", "Checking"], paused: ["일시정지", "Paused"],
    pausing: ["멈추는 중", "Stopping"], blocked: ["멈춤", "Stopped"], idle: ["대기", "Waiting"],
  };
  const notice = (paused || blocked || pausing || (observed && runStatus === "verifying")) ? title : null;
  const hasMore = Boolean((criteria?.length ?? 0) > 0 || plan || nextWake || details || objective);
  const detailsId = useId();
  const disclosure = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  return (
    <div className={`chat-composer-goal-stack ${goalBarStyles.top}`}
      data-chat-goal-bar="true" data-goal-bar-placement={placement} data-goal-expanded={expanded ? "true" : "false"}>
    <div className={`chat-composer-progress chat-composer-goal ${goalBarStyles.card}`} role="status" aria-live="polite">
      <button ref={disclosure} type="button" className={goalBarStyles.summary}
        aria-controls={expanded && hasMore ? detailsId : undefined}
        onKeyDown={event => {
          if (expanded && event.key === "Escape") { event.stopPropagation(); setExpanded(false); }
        }} data-hover="own" disabled={!hasMore}
        aria-expanded={hasMore ? expanded : undefined} onClick={() => setExpanded((open) => !open)}
        title={hasMore ? (expanded ? (locale === "ko" ? "접기" : "Collapse") : (locale === "ko" ? "목표 자세히 보기" : "Show goal details")) : objective}>
        <span className={goalBarStyles.icon} aria-hidden><IconTarget size={16} /></span>
        {!expanded && <span className={goalBarStyles.kicker}>{locale === "ko" ? "목표" : "Goal"}</span>}
        <span className={`chat-composer-progress-label ${goalBarStyles.objective}`}>
          {expanded ? (locale === "ko" ? "목표 상세" : "Goal details") :
            objective || (locale === "ko" ? "다음 요청으로 목표와 성공 기준을 확정합니다" : "Your next request will define the goal and its acceptance criteria")}
        </span>
        {observed && objective && (
          <WorkStatus tone={tone} label={toneLabel[tone][locale === "ko" ? 0 : 1]} />
        )}
        {progress ? (
          <WorkProgress {...progress} ko={locale === "ko"} />
        ) : Boolean(criteria?.length) && (
          <span className={`chat-composer-goal-criteria ${goalBarStyles.criteria}`} title={criteriaTitle}>
            {locale === "ko" ? `완료 조건 ${criteria?.length}` : criteria?.length === 1 ? "1 criterion" : `${criteria?.length} criteria`}
          </span>
        )}
        {hasMore && <span aria-hidden className={goalBarStyles.chevron}><IconChevronDown size={14} /></span>}
      </button>
      <div className={goalBarStyles.actions}>
      {observed && onPause && runStatus && !["paused", "pausing", "blocked", "failed", "completed", "cancelled", "cancelling"].includes(runStatus) && (
        <button type="button" onClick={onPause} data-chat-goal-pause="true" data-hover="own"
          aria-label={locale === "ko" ? "목표 일시정지" : "Pause goal"}
          title={locale === "ko" ? "실행과 자동 이어가기를 멈추고 목표를 보존합니다" : "Stop execution and automatic continuation; keep the goal"}>
          <IconPause size={16} />
        </button>
      )}
      {/* A budget pause cannot be resumed (Main refuses long_run_budget_exhausted; before that the
          button re-paused the Goal within 1 ms). Its copy already names the way out: a new Goal. */}
      {observed && ((paused && !budgetPause) || (blocked && blockedReason === "goal_wait_ongoing_authority_required") || ownerReview) && onResume && (
        <button
          type="button"
          onClick={onResume}
          data-chat-goal-resume="true"
          data-hover="own"
          aria-label={blockedReason === "goal_wait_ongoing_authority_required"
            ? (locale === "ko" ? "지속 목표 확인" : "Confirm ongoing goal")
            : (locale === "ko" ? "목표 수동 재개" : "Resume goal manually")}
          title={blockedReason === "goal_wait_ongoing_authority_required"
            ? (locale === "ko" ? "저장된 목표 범위와 권한을 앱이 확인한 뒤 계속 실행을 요청합니다" : "Ask the app to verify the saved scope and permissions before it keeps running")
            : (locale === "ko" ? "이 앱에서 목표를 다시 실행합니다" : "Resume this goal in the app")}
        >
          {blockedReason === "goal_wait_ongoing_authority_required"
            ? (locale === "ko" ? "지속 목표 확인" : "Confirm ongoing goal")
            : (locale === "ko" ? "재개" : "Resume")}
        </button>
      )}
      {observed && onEdit && label && (
        <button type="button" data-goal-chip-edit="true" data-hover="own"
          onClick={() => { if (!requestGoalPanelOpen(chatId)) { setDraft(label); setEditing(true); } }}
          aria-label={locale === "ko" ? "목표 편집" : "Edit goal"}
          title={locale === "ko" ? "목표 패널에서 편집" : "Edit in the goal panel"}>
          <IconEdit size={16} />
        </button>
      )}
      <DeleteGoalButton key={chatId} ko={locale === "ko"} disabled={!observed}
        objective={objective} onDelete={onEndGoal} />
      </div>
    </div>
    {notice && <p className={goalBarStyles.notice} data-tone={tone}
      title={[title, blockedReason ?? pauseReason].filter(Boolean).join("\n")}>{notice}</p>}
    {expanded && hasMore && (
      <div id={detailsId} className={goalBarStyles.more} data-goal-details="true"
        onKeyDown={event => {
          if (event.key !== "Escape" || event.defaultPrevented || event.target !== event.currentTarget) return;
          event.stopPropagation();
          setExpanded(false);
          disclosure.current?.focus();
        }} tabIndex={0} role="region" aria-label={locale === "ko" ? "목표 상세" : "Goal details"}>
        {objective && <p className={goalBarStyles.fullObjective}>{objective}</p>}
        {plan && <GoalPlanSummary plan={plan} locale={locale === "ko" ? "ko" : "en"} variant="composer-tab" />}
        {(criteria?.length ?? 0) > 0 && <div>
          <div className={goalBarStyles.sectionTitle}>{locale === "ko" ? "완료 조건" : "Acceptance criteria"}</div>
          <ul className={goalBarStyles.criteriaList} aria-label={locale === "ko" ? "완료 조건" : "Acceptance criteria"}>
            {criteria!.map((item, index) => <li key={index}>{item}</li>)}
          </ul>
        </div>}
        {nextWake && <p className={goalBarStyles.nextWake} data-goal-next-wake={nextWake.requestedBy}>
          {goalNextWakeLabel(nextWake, locale === "ko" ? "ko" : "en")}</p>}
        {details && <div className={goalBarStyles.details}>{details}</div>}
      </div>
    )}
    {editing && <form className="chat-composer-goal-editor" onSubmit={(event) => {
      event.preventDefault();
      if (!editable || saving || !draft.trim() || !onEdit) return;
      setSaving(true);
      void onEdit(draft.trim()).then((saved) => { if (saved) setEditing(false); }).finally(() => setSaving(false));
    }}>
      <textarea value={draft} onChange={(event) => setDraft(event.target.value)} autoFocus maxLength={12000}
        aria-label={locale === "ko" ? "목표 내용" : "Goal objective"} />
      {!editable && <p>{locale === "ko" ? "목표를 일시정지한 뒤 저장할 수 있습니다." : "Pause the goal before saving."}</p>}
      <div><button type="button" onClick={() => setEditing(false)}>{locale === "ko" ? "취소" : "Cancel"}</button>
        <button type="submit" disabled={!editable || saving || !draft.trim()}>{saving ? (locale === "ko" ? "저장 중" : "Saving") : (locale === "ko" ? "저장" : "Save")}</button></div>
    </form>}
    </div>
  );
}

function SteeringQueueBar({ queuedCount, locale }: { queuedCount: number; locale: Locale }) {
  return (
    <div className="chat-composer-progress chat-composer-steering-queue" role="status" aria-live="polite" data-chat-steering-queued="true">
      <span className="chat-input-steering-pulse" aria-hidden />
      <strong>{locale === "ko" ? `다음 지시 ${queuedCount}개` : `${queuedCount} queued`}</strong>
      <span className="chat-composer-progress-label">
        {locale === "ko" ? "현재 실행을 유지하고 완료 후 새 지시를 이어서 실행합니다" : "Keeps the current execution running, then continues with the new instruction"}
      </span>
    </div>
  );
}

function SteeringDraftBar({
  draft,
  busy,
  locale,
  onSend,
  onDiscard,
}: {
  draft: StagedSteeringDraft;
  busy: boolean;
  locale: Locale;
  onSend: () => void;
  onDiscard: () => void;
}) {
  return (
    <div className="chat-steering-draft" role="group" aria-label={locale === "ko" ? "보낼 작업 조정" : "Staged work adjustment"} data-chat-steering-draft="true">
      {draft.previewDataUrl ? (
        <img src={draft.previewDataUrl} alt="" className="chat-steering-draft-preview" />
      ) : draft.attachmentCount > 0 ? (
        <span className="chat-steering-draft-attachment" aria-hidden><IconPaperclip size={13} /></span>
      ) : (
        <span className="chat-steering-draft-grip" aria-hidden><IconMoreHorizontal size={13} /></span>
      )}
      <span className="chat-steering-draft-copy" title={draft.text}>{draft.text}</span>
      <button
        type="button"
        className="chat-steering-draft-send"
        onClick={onSend}
        title={busy
          ? (locale === "ko" ? "진행 중 작업에 지시 추가" : "Add instruction to the ongoing task")
          : (locale === "ko" ? "새 작업으로 보내기" : "Send as a new turn")}
        data-chat-steering-send="true"
      >
        {busy ? (locale === "ko" ? "현재 작업 조정" : "Adjust current work") : (locale === "ko" ? "보내기" : "Send")}
      </button>
      <button
        type="button"
        className="chat-steering-draft-discard"
        onClick={onDiscard}
        aria-label={locale === "ko" ? "작업 조정 지우기" : "Discard work adjustment"}
      >
        <IconClose size={12} />
      </button>
    </div>
  );
}

// Streaming output lives in TaskCockpit, but the composer owns substantial
// local input/menu state. With stable props this boundary prevents every model
// partial from re-rendering the textarea while the user is typing.
export const ChatInput = memo(ChatInputComponent);
ChatInput.displayName = "ChatInput";

const contextMenuActionStyle = {
  display: "grid",
  gridTemplateColumns: "22px minmax(0, 1fr)",
  minHeight: 54,
  gap: 2,
  width: "100%",
  minWidth: 0,
  border: "1px solid var(--paper-edge)",
  borderRadius: 8,
  background: "var(--paper-2)",
  padding: "8px 9px",
  textAlign: "left" as const,
  cursor: "pointer",
};

const contextMenuActionDescStyle = {
  gridColumn: 2,
  color: "var(--muted-deep)",
  fontSize: 10.5,
  lineHeight: 1.35,
  overflowWrap: "anywhere" as const,
};

function BottomQuestionSheet({
  progress,
  title,
  options,
  value,
  onChange,
  onClose,
  onSkip,
  onNext,
  t,
}: {
  progress: string;
  title: string;
  options: BottomQuestionOption[];
  value: AppGenerateChoice;
  onChange: (value: AppGenerateChoice) => void;
  onClose: () => void;
  onSkip: () => void;
  onNext: () => void;
  t: TFunction;
}) {
  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-label={title}
      data-popover-root
      data-popover-kind="apps-question"
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: "calc(100% + 8px)",
        width: "calc(100% - 32px)",
        maxWidth: 980,
        margin: "0 auto",
        zIndex: 40,
        borderRadius: "var(--popup-radius)",
        border: "1px solid var(--paper-edge)",
        background: "var(--popup-card-bg)",
        boxShadow: "var(--popup-shadow)",
        maxHeight: "min(600px, 70dvh)",
        overflowY: "auto",
        padding: 12,
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        }
        if (e.key === "Enter") {
          e.preventDefault();
          onNext();
        }
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
        <IconChat size={20} />
        <span
          style={{
            flexShrink: 0,
            borderRadius: 999,
            background: "var(--fill-1)",
            color: "var(--amber-deep)",
            fontSize: 11,
            fontWeight: 700,
            padding: "2px 7px",
          }}
        >
          {progress}
        </span>
        <h2
          style={{
            margin: 0,
            minWidth: 0,
            flex: 1,
            fontSize: 14,
            lineHeight: 1.35,
            color: "var(--ink)",
            fontWeight: 750,
          }}
        >
          {title}
        </h2>
        <button
          onClick={onClose}
          aria-label={t("workspace.close_panel")}
          title={t("workspace.close_panel")}
          style={{
            width: 44,
            height: 44,
            borderRadius: 6,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            color: "var(--muted-deep)",
            background: "transparent",
            border: "none",
            flexShrink: 0,
          }}
        >
          <IconClose size={13} />
        </button>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {options.map((option, index) => {
          const picked = value === option.id;
          return (
            <button
              key={option.id}
              onClick={() => onChange(option.id)}
              style={{
                width: "100%",
                minHeight: 50,
                display: "flex",
                alignItems: "center",
                gap: 10,
                textAlign: "left",
                padding: "9px 10px",
                borderRadius: 8,
                background: picked ? "var(--fill-1)" : "var(--paper-2)",
                border: picked ? "1px solid color-mix(in srgb, var(--accent) 34%, var(--paper-edge))" : "1px solid transparent",
                color: "var(--ink)",
              }}
            >
              <span aria-hidden style={{display: "grid", placeItems: "center", flex: "0 0 30px", height: 30, borderRadius: 10, background: picked ? "var(--popup-control-bg)" : "var(--paper)"}}>{picked ? <IconCheck size={17} /> : index + 1}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <strong
                  style={{
                    display: "block",
                    fontSize: 12.5,
                    lineHeight: 1.25,
                    fontWeight: 750,
                    color: "var(--ink)",
                  }}
                >
                  {option.title}
                </strong>
                <span
                  style={{
                    display: "block",
                    marginTop: 2,
                    fontSize: 11.5,
                    lineHeight: 1.35,
                    color: "var(--muted-deep)",
                    overflowWrap: "anywhere",
                  }}
                >
                  {option.description}
                </span>
              </span>
              <span
                aria-hidden
                style={{
                  flexShrink: 0,
                  minWidth: 22,
                  height: 22,
                  borderRadius: 6,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 11,
                  fontWeight: 700,
                  color: picked ? "var(--accent)" : "var(--muted-deep)",
                  background: "var(--paper)",
                  border: "1px solid var(--paper-edge)",
                }}
              >
                {option.shortcut}
              </span>
            </button>
          );
        })}
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 10 }}>
        <button
          onClick={onSkip}
          style={{
            borderRadius: 8,
            border: "1px solid var(--paper-edge)",
            background: "var(--paper)",
            color: "var(--muted-deep)",
            padding: "6px 11px",
            fontSize: 12,
            fontWeight: 650,
          }}
        >
          {t("chatinput.question_skip")}
        </button>
        <button
          onClick={onNext}
          style={{
            borderRadius: 8,
            border: "1px solid color-mix(in srgb, var(--accent) 28%, var(--paper-edge))",
            background: "var(--fill-1)",
            color: "var(--accent)",
            padding: "6px 11px",
            fontSize: 12,
            fontWeight: 750,
          }}
        >
          {t("chatinput.question_next")}
        </button>
      </div>
    </section>
  );
}

// ── 자동 라우팅 게이트 시트 ─────────────────────────────
// 자동 라우팅은 원칙적으로 묻지 않는다. 유일한 예외 둘:
// 라우팅할 적합 에이전트가 정말 없을 때 에이전트 빌드를 제안한다.
function AutoRouteGateSheet({
  gate,
  onPlain,
  onBuild,
  onClose,
  t,
}: {
  gate: AutoRouteGate;
  onPlain: () => void;
  onBuild: () => void;
  onClose: () => void;
  t: TFunction;
}) {
  const { locale } = useT();
  const ko = locale === "ko";
  const title = t("chatinput.autoroute.build_title");
  const desc = gate.reason || t("chatinput.autoroute.build_desc");
  const buttonBase: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minHeight: 44,
    padding: "6px 12px",
    borderRadius: 8,
    fontSize: 12,
    fontWeight: 600,
    cursor: "pointer",
  };
  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-label={title}
      data-autoroute-gate={gate.kind}
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: "calc(100% + 8px)",
        width: "calc(100% - 32px)",
        maxWidth: 980,
        margin: "0 auto",
        zIndex: 40,
        border: "1px solid var(--paper-edge)",
        borderRadius: "var(--popup-radius)",
        background: "var(--popup-card-bg)",
        boxShadow: "var(--popup-shadow)",
        padding: 16,
        maxHeight: "min(440px, 70dvh)",
        overflowY: "auto",
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <div style={{display: "flex", alignItems: "center", gap: 10, marginBottom: 12}}>
        <IconUsers size={22} />
        <strong style={{ flex: 1, fontSize: 14, fontWeight: 700, color: "var(--ink)" }}>{title}</strong>
        <button type="button" onClick={onClose} aria-label={ko ? "닫기" : "Close"} style={{width: 44, height: 44, display: "grid", placeItems: "center", border: 0, borderRadius: 10, color: "var(--muted-deep)", background: "transparent"}}><IconClose size={16} /></button>
      </div>
      <PopupSteps steps={[
        { label: ko ? "필요한 능력" : "Capability", icon: <IconTarget size={20} /> },
        { label: ko ? "에이전트 만들기" : "Create agent", icon: <IconPlus size={20} />, active: true },
        { label: ko ? "작업에 사용" : "Use in task", icon: <IconRoute size={20} /> },
      ]} />
      <p style={{ margin: "10px 0 0", fontSize: 12, lineHeight: 1.5, color: "var(--muted-deep)", overflowWrap: "anywhere" }}>{desc}</p>
      <div style={{ marginTop: 10, display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button
          type="button"
          onClick={onPlain}
          style={{
            ...buttonBase,
            border: "1px solid var(--paper-edge)",
            background: "transparent",
            color: "var(--muted-deep)",
          }}
        >
          <IconChat size={16} />
          {t("chatinput.autoroute.build_skip")}
        </button>
        <button
          type="button"
          onClick={onBuild}
          style={{
            ...buttonBase,
            border: "1px solid var(--paper-edge)",
            background: "var(--popup-control-bg)",
            color: "var(--ink)",
            fontWeight: 700,
          }}
        >
          <IconPlus size={16} />
          {t("chatinput.autoroute.build_cta")}
        </button>
      </div>
    </section>
  );
}

// ── 평탄화된 자동완성 옵션 빌더 ──────────────────────────
// 키보드 ↑↓ 인덱스가 그룹 헤더를 건너뛰도록 옵션만 flat list로 모으고,
// 표시 시 group이 바뀔 때만 그룹 헤더를 그린다.
function buildAutocompleteOptions(
  trigger: { kind: "mention"; query: string; startIndex: number },
  context: MentionContext,
  locale: "ko" | "en",
  t: TFunction,
): AutocompleteOption[] {
  const q = trigger.query.toLowerCase();
  const out: AutocompleteOption[] = [];

  // mention — 그룹: generated apps → agents → firms → projects → env, 각 최대 5개
  const generatedApps = (context.generatedApps ?? [])
    .filter((app) => {
      const name = generatedAppMentionName(app).toLowerCase();
      return app.status !== "archived" && (!q || name.includes(q) || app.id.toLowerCase().includes(q));
    })
    .slice(0, 5);
  // @멘션 검색은 두 언어 표시명(및 로컬 별칭)을 모두 본다 (U-D-4): 등록
  // 표시명이 영문으로 굳은 'Researcher'를 한글 UI에서 '리서처'로 못 찾으면
  // 사용자는 방금 만든 팀원이 사라졌다고 본다. 표시는 로케일 규칙 그대로다.
  const nameMatches = (
    item: { name: string; nameEn?: string; localDisplayName?: string },
    slug: string,
  ) => !q
    || item.name.toLowerCase().includes(q)
    || (item.nameEn ?? "").toLowerCase().includes(q)
    || (item.localDisplayName ?? "").toLowerCase().includes(q)
    || slug.toLowerCase().includes(q);
  const agents = context.agents
    .filter((a) => nameMatches(a, a.slug))
    .slice(0, 5);
  const hubBookmarks = callableHubBookmarks(context.hubBookmarks ?? [], context.agents)
    .filter((bookmark) => nameMatches(bookmark.listing, bookmark.listing.slug))
    .slice(0, 5);
  const firms = context.firms
    .filter((f) => nameMatches(f, f.slug))
    .slice(0, 5);
  const projects = context.projects
    .filter((p) => !q || p.name.toLowerCase().includes(q))
    .slice(0, 5);
  const envs = context.envKeys
    .filter((k) => !q || k.toLowerCase().includes(q))
    .slice(0, 5);

  for (const app of generatedApps) {
    const name = generatedAppMentionName(app);
    out.push({
      key: `ga-${app.id}`,
      group: locale === "en" ? "Generated Apps" : "생성된 Apps",
      kind: "app",
      title: name,
      subtitle: locale === "en" ? "Edit or delete with a chat request" : "수정/삭제 요청으로 연결",
      replacement: `@${name}`,
    });
  }
  for (const a of agents) {
    const loc = pickLocalized(a, locale);
    out.push({
      key: `a-${a.id}`,
      group: t("sidebar.agents"),
      kind: "agent",
      title: loc.name,
      subtitle: loc.tagline,
      replacement: `@${loc.name}`,
      // An installed team package must staff its team, not itself as a single
      // agent — Main rejects that shape and the whole run dies before any worker.
      target: installedAgentMentionTarget(a, context.firms) ?? undefined,
    });
  }
  for (const bookmark of hubBookmarks) {
    const loc = pickLocalized(bookmark.listing, locale);
    out.push({
      key: `hub-${bookmark.slug}`,
      group: locale === "en" ? "Hub bookmarks" : "허브 북마크",
      kind: "hub",
      title: loc.name,
      subtitle: loc.tagline,
      replacement: `@${loc.name}`,
      target: {
        source: "hub",
        entityKind: String(bookmark.listing?.entityKind || "agent").toLowerCase() === "team" ? "team" : "agent",
        slug: bookmark.slug,
      },
    });
  }
  for (const f of firms) {
    const loc = pickLocalized(f, locale);
    out.push({
      key: `f-${f.id}`,
      group: t("sidebar.firms"),
      kind: "firm",
      title: loc.name,
      subtitle: loc.tagline,
      replacement: `@${loc.name}`,
      target: { source: "local", entityKind: "team", firmId: f.id },
    });
  }
  for (const p of projects) {
    out.push({
      key: `p-${p.id}`,
      group: t("sidebar.projects"),
      kind: "project",
      title: p.name,
      replacement: `@${p.name}`,
    });
  }
  for (const k of envs) {
    out.push({
      key: `e-${k}`,
      group: t("env.title"),
      kind: "env",
      title: k,
      replacement: `@${k}`,
    });
  }
  return out;
}

function generatedAppMentionName(app: AppFactoryAppRecord): string {
  return app.appName || app.manifest.app?.name || app.manifest.title || "Generated App";
}

// ── 자동완성 popover (/ 또는 @) ──────────────────────────
function AutocompletePopover({
  trigger,
  options,
  activeIndex,
  onHover,
  t,
  onPick,
  anchorLeft,
}: {
  anchorLeft: number | null;
  trigger: { kind: "mention"; query: string; startIndex: number };
  options: AutocompleteOption[];
  activeIndex: number;
  onHover: (i: number) => void;
  t: TFunction;
  onPick: (opt: AutocompleteOption) => void;
}) {
  const optionsRef = useRef<HTMLDivElement>(null);
  const title = t("chatinput.mention_title");

  // 키보드로 목록 끝까지 이동해도 현재 행이 popover의 보이는 영역 안에 남게 한다.
  // block/inline 모두 nearest라서 바깥 채팅 화면을 불필요하게 움직이지 않는다.
  useEffect(() => {
    const activeOption = optionsRef.current?.querySelector<HTMLElement>(
      `[data-autocomplete-index="${activeIndex}"]`,
    );
    activeOption?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeIndex, options.length]);

  if (options.length === 0) {
    return (
      <Popover title={title} dataKind="autocomplete" role="listbox" anchorLeft={anchorLeft ?? 12}>
        <EmptyHint>{t("chatinput.no_match")}</EmptyHint>
      </Popover>
    );
  }
  // 그룹 헤더는 같은 group이 처음 등장할 때만 그린다.
  const seenGroups = new Set<string>();
  return (
    <Popover title={title} dataKind="autocomplete" role="listbox" anchorLeft={anchorLeft ?? 12}>
      <div ref={optionsRef}>
        {options.map((opt, i) => {
          const showHeader = opt.group && !seenGroups.has(opt.group);
          if (opt.group) seenGroups.add(opt.group);
          return (
            <div key={opt.key} data-autocomplete-index={i}>
              {showHeader && <GroupLabel>{opt.group}</GroupLabel>}
              <Row
                onClick={() => onPick(opt)}
                onHover={() => onHover(i)}
                active={i === activeIndex}
                icon={kindIcon(opt.kind)}
                title={opt.title}
                subtitle={opt.subtitle}
                autocompleteOption
              />
            </div>
          );
        })}
      </div>
    </Popover>
  );
}

function kindIcon(kind: AutocompleteOption["kind"]) {
  switch (kind) {
    case "plugin":
      return <IconLayers size={13} style={{color:"var(--accent)"}}/>;
    case "extension":
      return <IconSparkles size={13} style={{ color: "var(--accent)" }} />;
    case "app":
      return <IconApps size={13} style={{ color: "var(--accent)" }} />;
    case "agent":
      return <IconSparkles size={13} style={{ color: "var(--accent)" }} />;
    case "hub":
      return <IconRoute size={13} style={{ color: "var(--accent)" }} />;
    case "firm":
      return <IconBuilding size={13} style={{ color: "var(--accent)" }} />;
    case "project":
      return <IconFolder size={13} style={{ color: "var(--muted-deep)" }} />;
    case "env":
      return <IconKey size={13} style={{ color: "var(--peach-ink)" }} />;
  }
}

// ── + 메뉴 ───────────────────────────────────────────────
function PlusMenu({
  submenu,
  setSubmenu,
  plugins,
  extensions,
  onInsertItem,
  onAddFile,
  onAddFolder,
  planMode,
  setPlanMode,
  goalMode,
  setGoalMode,
  goalBlockedReason,
  appsGenerateMode,
  onToggleAppsGenerate,
  locale,
  projectOrchestration,
  showModeToggles,
  continuousMode,
  swarmMode,
  onToggleContinuous,
  onToggleSwarm,
  paneShape,
  t,
}: {
  submenu: PlusSubmenu;
  setSubmenu: (s: PlusSubmenu) => void;
  plugins: string[];
  /** Submenus a surface registered for this composer (lib/composer-menu-extensions.tsx). */
  extensions: readonly ComposerMenuExtension[];
  onInsertItem: (item: ComposerMenuItem) => void;
  onAddFile: () => void;
  onAddFolder: () => void;
  planMode: boolean;
  setPlanMode: (v: boolean) => void;
  goalMode: boolean;
  setGoalMode: (v: boolean) => void;
  /** Set while a goal cannot be started here (a session with no project): the row is off and says why. */
  goalBlockedReason?: string;
  appsGenerateMode: boolean;
  onToggleAppsGenerate: (v: boolean) => void;
  locale: string;
  projectOrchestration: boolean;
  /** 실행 모드 토글(계속 라이브로·스웜) 노출 여부. */
  showModeToggles: boolean;
  continuousMode: boolean;
  swarmMode: boolean;
  onToggleContinuous: () => void;
  onToggleSwarm: () => void;
  /** Drawn in a Workspace pane (F-D5, O49): the "+" holds what is added (files, folder, plugins), Plan / Goal and the one-turn Agent; Apps, Keep-going-live and Swarm rows are not drawn. */
  paneShape?: boolean;
  t: TFunction;
}) {
  const extensionShape = extensions.length > 0;
  const extension = typeof submenu === "string" && submenu.startsWith("ext:") ? extensions.find((item) => `ext:${item.id}` === submenu) : undefined;
  if (extension) return <ExtensionSubmenu extension={extension} onBack={() => setSubmenu(null)} onPick={onInsertItem} locale={locale} />;
  if (submenu === "plugins") {
    return (
      <Popover dataKind="plus" role="menu" compact ariaLabel={locale === "ko" ? "플러그인" : "Plugins"}>
        <button
          type="button"
          role="menuitem"
          onClick={() => setSubmenu(null)}
          style={{
            display: "flex",
            width: "100%",
            alignItems: "center",
            gap: 6,
            padding: "6px 10px",
            fontSize: 11,
            color: "var(--muted-deep)",
            background: "transparent",
            border: "none",
          }}
        >
          <IconChevronRight size={11} style={{ transform: "rotate(180deg)" }} />
          {t("chatinput.plus.plugins")}
        </button>
        {plugins.length === 0 ? (
          <EmptyHint>{t("chatinput.no_plugins")}</EmptyHint>
        ) : (
          plugins.map((p) => (
            <Row
              key={p}
              icon={<IconLayers size={13} style={{ color: "var(--accent)" }} />}
              title={p}
              compact
            />
          ))
        )}
      </Popover>
    );
  }
  return (
    <Popover dataKind="plus" role="menu" compact ariaLabel={locale === "ko" ? "추가 옵션" : "More options"}>
      <Row
        onClick={onAddFile}
        icon={<IconFileUp size={14} />}
        title={t("chatinput.plus.attach")}
        compact
      />
      {!extensionShape && (
        <>
          <Row
            onClick={onAddFolder}
            icon={<IconFolder size={14} />}
            title={t("chatinput.plus.attach_folder")}
            compact
          />
          <Row
            onClick={() => setSubmenu("plugins")}
            icon={<IconLayers size={14} style={{ color: "var(--accent)" }} />}
            title={t("chatinput.plus.plugins")}
            right={<IconChevronRight size={11} style={{ color: "var(--muted)" }} />}
            compact
          />
        </>
      )}
      {extensions.map((item) => (
        <Row
          key={item.id}
          onClick={() => setSubmenu(`ext:${item.id}`)}
          icon={item.icon ?? <IconAtSign size={14} />}
          title={item.label}
          right={<IconChevronRight size={11} style={{ color: "var(--muted)" }} />}
          compact
        />
      ))}
      {!extensionShape && (<>
      <Divider />
      <ToggleRow
        icon={<IconRoute size={14} />}
        title={t("chatinput.plan_mode")}
        on={planMode}
        onChange={setPlanMode}
        compact
      />
      <ToggleRow
        icon={<IconTarget size={14} />}
        title={t("chatinput.goal_mode")}
        subtitle={goalBlockedReason}
        disabled={Boolean(goalBlockedReason)}
        on={goalMode}
        onChange={setGoalMode}
        compact
      />
      </>)}
      {!projectOrchestration && !paneShape && !extensionShape && <ToggleRow
          icon={<IconApps size={14} />}
          title={t("chatinput.apps_generate_mode")}
          on={appsGenerateMode}
          onChange={onToggleAppsGenerate}
          compact
        />}
      {!projectOrchestration && !paneShape && !extensionShape && showModeToggles && (
        <>
          <Divider />
          <ToggleRow
            icon={<IconRefresh size={14} aria-hidden />}
            title={locale === "ko" ? "계속 라이브로" : "Keep going live"}
            subtitle={
              locale === "ko"
                ? "멈추지 않고 라이브로 계속 작업 (끝나거나 멈출 때까지)"
                : "Keep working live without stopping until done or stopped"
            }
            on={continuousMode}
            onChange={onToggleContinuous}
            compact
          />
          <ToggleRow
            icon={<IconNetwork size={14} aria-hidden />}
            title={locale === "ko" ? "스웜" : "Swarm"}
            subtitle={
              locale === "ko"
                ? "목표를 쪼개 여러 에이전트가 동시에 협업"
                : "Split the goal across parallel agents"
            }
            on={swarmMode}
            onChange={onToggleSwarm}
            compact
          />
        </>
      )}
    </Popover>
  );
}

// ── 권한 메뉴 ─────────────────────────────────────────────
function PermissionMenu({
  value,
  setValue,
  t,
  locale,
  alwaysApproval,
}: {
  value: PermissionLevel;
  setValue: (v: PermissionLevel) => void;
  t: TFunction;
  locale: Locale;
  alwaysApproval: ChatAlwaysApprovalControl;
}) {
  const opts: Array<{ id: PermissionLevel; color: string }> = [
    { id: "read", color: "var(--green-deep)" },
    { id: "write", color: "var(--amber-deep)" },
    { id: "full", color: "var(--red-deep)" },
  ];
  return (
    <Popover title={t("chatinput.perm.title")} dataKind="permission" role="menu" compact>
      {opts.map((o) => (
        <Row
          key={o.id}
          onClick={() => setValue(o.id)}
          icon={<IconShield size={13} style={{ color: o.color }} />}
          title={t(`chatinput.perm.${o.id}` as `chatinput.perm.${PermissionLevel}`)}
          subtitle={t(`chatinput.perm.${o.id}.desc` as `chatinput.perm.${PermissionLevel}.desc`)}
          showNote
          selected={value === o.id}
          right={value === o.id ? <IconCheck size={14} style={{ color: "var(--accent)" }} /> : undefined}
          compact
        />
      ))}
      <Divider />
      <Row
        onClick={() => { void alwaysApproval.toggle(); }}
        disabled={!alwaysApproval.available || alwaysApproval.pending}
        icon={<IconShield size={13} aria-hidden />}
        title={locale === "ko" ? "항상 승인" : "Always approve"}
        subtitle={locale === "ko" ? "이 대화의 승인 요청을 자동으로 허용합니다" : "Automatically allow approval requests in this conversation"}
        showNote
        selected={alwaysApproval.enabled}
        checkbox
        compact
        right={alwaysApproval.pending
          ? <span>{locale === "ko" ? "저장 중" : "Saving"}</span>
          : alwaysApproval.enabled ? <IconCheck size={14} style={{ color: "var(--accent)" }} /> : undefined}
      />
      {alwaysApproval.failed && <div role="alert" style={{ padding: "6px 10px", fontSize: 11, color: "var(--red-deep)" }}>
        {locale === "ko" ? "승인 설정을 저장하지 못했습니다. 다시 시도해 주세요." : "Could not save the approval setting. Please try again."}
      </div>}
    </Popover>
  );
}

// ── 모델·작업량 메뉴 ──────────────────────────────────────
// Image #2의 Claude Code 모델 메뉴를 입력창 안에 재현: 모델 목록 + 작업량.
// 목록은 실시간(runtime.listModels / 모델별 effort 프로필)이라 CLI가 업데이트되면 자동 반영.
function ModelMenu({
  runtime,
  options,
  onSelectModel,
  onSelectEffort,
  t,
}: {
  runtime: RuntimeStatus;
  options: ModelOption[];
  onSelectModel: (id: string) => void;
  onSelectEffort: (id: string) => void;
  t: TFunction;
}) {
  const efforts = effortOptionsForModel(runtime);
  const currentEffort = efforts.some((effort) => effort.id === runtime.effort)
    ? runtime.effort
    : null;
  // 모델을 고르지 않았으면(엔진 설정을 따름) 실제로 돌 모델 행이 체크된다 — "기본값" 행은 없다.
  const effectiveModelId = runtimeEffectiveModelId(runtime, options);
  const managedByRuntime = CONTEXT_MANAGED_BY[runtime.kind] === "runtime";
  const check = <IconCheck size={14} style={{ color: "var(--accent)" }} />;
  const modelIcon = <IconSparkles size={13} style={{ color: "var(--accent)" }} />;
  const effortIcon = <IconRoute size={13} style={{ color: "var(--muted-deep)" }} />;

  return (
    <Popover title={t("chatinput.model")} dataKind="model">
      {options.map((o) => (
        <Row
          key={o.id}
          onClick={() => onSelectModel(o.id)}
          icon={modelIcon}
          title={o.label}
          subtitle={o.tag}
          selected={effectiveModelId === o.id}
          right={effectiveModelId === o.id ? check : undefined}
          compact
        />
      ))}
      {efforts.length > 0 && (
        <>
          <Divider />
          <GroupLabel>{t("chatinput.effort")}</GroupLabel>
          <Row
          onClick={() => onSelectEffort("")}
          icon={effortIcon}
          title={t("chat.effort.default")}
          selected={!currentEffort}
          right={!currentEffort ? check : undefined}
          compact
        />
          {efforts.map((e, index) => (
            <Row
              key={e.id}
              onClick={() => onSelectEffort(e.id)}
              icon={<svg width="22" height="20" viewBox="0 0 22 20" aria-hidden="true" style={{color: "var(--accent)"}}>
                {efforts.map((_, slot) => <rect key={slot} x={slot * 22 / efforts.length} y={16 - (slot + 1) * 12 / efforts.length}
                  width={Math.max(1, 22 / efforts.length - 1.2)} height={4 + (slot + 1) * 12 / efforts.length} rx=".8"
                  fill="currentColor" opacity={slot <= index ? 1 : .16} />)}
              </svg>}
              title={e.label}
              selected={currentEffort === e.id}
              right={currentEffort === e.id ? check : undefined}
              compact
            />
          ))}
        </>
      )}
      <Divider />
      <div className="sr-only">
        {managedByRuntime
          ? t("settings.runtime.managed_runtime")
          : t("settings.runtime.managed_agentlas")}
      </div>
    </Popover>
  );
}

// ── popover primitives ──────────────────────────────────
/**
 * x (px, inside the composer shell) where the "@" menu opens: under the "@" of the draft, kept inside the shell so a wide chat pane never
 * puts it at the pane's far left and a narrow one never pushes it out of the window.
 */
function mentionAnchorLeft(shell: HTMLElement, textarea: HTMLTextAreaElement, index: number): number {
  const margin = 12;
  const menuWidth = Math.min(320, Math.max(0, shell.clientWidth - margin * 2));
  let caretX = 0;
  try {
    const style = window.getComputedStyle(textarea);
    const mirror = document.createElement("div");
    for (const property of ["boxSizing", "fontFamily", "fontSize", "fontWeight", "fontStyle", "letterSpacing", "wordSpacing", "textTransform", "textIndent", "lineHeight", "paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth", "tabSize"] as const) {
      (mirror.style as unknown as Record<string, string>)[property] = style[property];
    }
    mirror.style.position = "absolute";
    mirror.style.visibility = "hidden";
    mirror.style.top = "0";
    mirror.style.left = "-9999px";
    mirror.style.whiteSpace = "pre-wrap";
    mirror.style.overflowWrap = "break-word";
    mirror.style.width = `${textarea.clientWidth + parseFloat(style.borderLeftWidth || "0") + parseFloat(style.borderRightWidth || "0")}px`;
    mirror.textContent = textarea.value.slice(0, index);
    const marker = document.createElement("span");
    marker.textContent = "@";
    mirror.appendChild(marker);
    document.body.appendChild(mirror);
    caretX = marker.offsetLeft;
    document.body.removeChild(mirror);
  } catch { caretX = 0; }
  const offset = textarea.getBoundingClientRect().left - shell.getBoundingClientRect().left - shell.clientLeft + caretX - textarea.scrollLeft;
  return Math.round(Math.min(Math.max(margin, offset), Math.max(margin, shell.clientWidth - menuWidth - margin)));
}

function Popover({
  title,
  children,
  dataKind,
  role,
  compact = false,
  ariaLabel,
  anchorLeft,
}: {
  title?: string;
  children: React.ReactNode;
  /** Opens directly above the composer shell at this x (px inside the shell) instead of at the footer's left edge. */
  anchorLeft?: number;
  dataKind?: string;
  role?: React.AriaRole;
  compact?: boolean;
  ariaLabel?: string;
}) {
  const compactMenu = compact || dataKind === "plus" || dataKind === "permission" || dataKind === "model";
  const effectiveRole = role ?? (dataKind === "permission" || dataKind === "model" ? "menu" : undefined);
  const rootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (effectiveRole !== "menu") return;
    const root = rootRef.current;
    const selected = root?.querySelector<HTMLElement>('[role^="menuitem"][aria-checked="true"]:not(:disabled)');
    const first = root?.querySelector<HTMLElement>('[role^="menuitem"]:not(:disabled)');
    (selected ?? first)?.focus({ preventScroll: true });
  }, [effectiveRole]);
  return (
    <div
      ref={rootRef}
      data-popover-root
      data-popover-kind={dataKind}
      data-compact-menu={compactMenu ? "true" : undefined}
      role={effectiveRole}
      aria-label={ariaLabel ?? title}
      className="glass-lift"
      onKeyDown={effectiveRole === "menu" ? (event) => {
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)'));
        if (items.length === 0) return;
        const current = items.indexOf(document.activeElement as HTMLElement);
        let next = -1;
        if (event.key === "ArrowDown") next = current < 0 ? 0 : (current + 1) % items.length;
        else if (event.key === "ArrowUp") next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = items.length - 1;
        if (next < 0) return;
        event.preventDefault();
        items[next]?.focus();
      } : undefined}
      style={{
        position: "absolute",
        ...(anchorLeft !== undefined ? { left: anchorLeft, bottom: "calc(100% + 6px)" } : { top: 0, left: 0 }),
        minWidth: compactMenu ? 0 : anchorLeft !== undefined ? "min(240px, calc(100% - 24px))" : 240,
        width: compactMenu ? "min(280px, calc(100vw - 32px))" : undefined,
        maxWidth: anchorLeft !== undefined ? "min(320px, calc(100% - 24px))" : "min(320px, var(--menu-space-x, 100vw))",
        maxHeight: "min(440px, var(--menu-space-y, 70dvh))",
        overflowY: "auto",
        borderRadius: "var(--popup-radius)",
        border: "1px solid var(--paper-edge)",
        background: "var(--popup-card-bg)",
        boxShadow: "var(--popup-shadow)",
        fontFamily: "var(--font-body)",
        padding: 6,
        zIndex: 100,
      }}
    >
      {title && (
        <div
          role={role === "menu" ? "presentation" : undefined}
          style={{
            padding: "6px 10px 4px",
            fontSize: 10,
            fontFamily: "var(--font-body)",
            textTransform: "uppercase",
            letterSpacing: 0.6,
            color: "var(--muted-deep)",
          }}
        >
          {title}
        </div>
      )}
      {dataKind === "plus" ? (
        // Keep the established QA/accessibility boundary as a nested alias.
        // The outer `plus` layer owns dismissal; the alias lets older hosts
        // locate the same real menu without changing click behavior.
        <div data-popover-kind="plus-menu">{children}</div>
      ) : children}
    </div>
  );
}

function GroupLabel({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        padding: "6px 10px 2px",
        fontSize: 10,
        fontFamily: "var(--font-body)",
        textTransform: "uppercase",
        letterSpacing: 0.6,
        color: "var(--muted-deep)",
      }}
    >
      {children}
    </div>
  );
}

type PlusSubmenu = "plugins" | `ext:${string}` | null;

/** One registered extension's items, loaded when its submenu opens. */
function ExtensionSubmenu({ extension, onBack, onPick, locale }: { extension: ComposerMenuExtension; onBack: () => void; onPick: (item: ComposerMenuItem) => void; locale: string }) {
  const [items, setItems] = useState<readonly ComposerMenuItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setItems(null); setFailed(false);
    extension.load().then((rows) => { if (alive) setItems(rows); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [extension]);
  const ko = locale === "ko";
  return (
    <Popover dataKind="plus" role="menu" compact ariaLabel={extension.label}>
      <button type="button" role="menuitem" onClick={onBack}
        style={{ display: "flex", width: "100%", alignItems: "center", gap: 6, padding: "6px 10px", fontSize: 11, color: "var(--muted-deep)", background: "transparent", border: "none" }}>
        <IconChevronRight size={11} style={{ transform: "rotate(180deg)" }} />
        {extension.label}
      </button>
      {failed ? <EmptyHint>{ko ? "목록을 불러오지 못했습니다." : "Could not load the list."}</EmptyHint>
        : items === null ? <EmptyHint>{ko ? "불러오는 중…" : "Loading…"}</EmptyHint>
        : items.length === 0 ? <EmptyHint>{extension.emptyLabel ?? (ko ? "항목이 없습니다." : "Nothing to add.")}</EmptyHint>
        : items.map((item) => <Row key={item.id} onClick={() => onPick(item)} icon={extension.icon ?? <IconAtSign size={13} />} title={item.label} subtitle={item.description} compact />)}
    </Popover>
  );
}

function Divider() {
  return (
    <div
      style={{
        height: 1,
        background: "var(--paper-edge)",
        margin: "4px 6px",
      }}
    />
  );
}

function EmptyHint({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ padding: "10px 12px", fontSize: 11, color: "var(--muted-deep)" }}>
      {children}
    </div>
  );
}

function Row({
  onClick,
  onHover,
  active,
  icon,
  title,
  subtitle,
  right,
  autocompleteOption = false,
  compact = false,
  selected,
  disabled = false,
  checkbox = false,
  showNote = false,
}: {
  onClick?: () => void;
  /** 마우스가 위로 올라오면 호출 — 키보드 activeIndex와 마우스 활성을 동기화 */
  onHover?: () => void;
  /** 키보드 ↑↓로 선택된 행이면 true */
  active?: boolean;
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  autocompleteOption?: boolean;
  compact?: boolean;
  selected?: boolean;
  disabled?: boolean;
  checkbox?: boolean;
  showNote?: boolean;
}) {
  // active일 때는 hover 색을 항상 표시 — inline 토글이라 ref로 보존하지 않음
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick || disabled}
      title={compact ? subtitle : undefined}
      aria-label={compact && subtitle ? `${title}. ${subtitle}` : undefined}
      aria-checked={compact ? selected : undefined}
      aria-pressed={!compact ? selected : undefined}
      data-autocomplete-option={autocompleteOption ? "true" : undefined}
      role={autocompleteOption ? "option" : compact ? (checkbox ? "menuitemcheckbox" : selected === undefined ? "menuitem" : "menuitemradio") : undefined}
      aria-selected={autocompleteOption ? (active ? "true" : "false") : undefined}
      style={{
        display: "flex",
        width: "100%",
        alignItems: "center",
        gap: 10,
        minHeight: compact ? 44 : 48,
        padding: compact ? "6px 8px" : "8px 10px",
        borderRadius: 8,
        background: active ? "var(--fill-1)" : "transparent",
        border: "none",
        textAlign: "left",
        cursor: onClick ? "pointer" : "default",
      }}
      onMouseEnter={(e) => {
        if (onClick) e.currentTarget.style.background = "var(--fill-1)";
        onHover?.();
      }}
      onMouseLeave={(e) => {
        // active면 hover 색을 유지
        e.currentTarget.style.background = active ? "var(--fill-1)" : "transparent";
      }}
    >
      <span style={{ flexShrink: 0, color: "var(--ink-soft)" }}>{icon}</span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span
          style={{
            display: "block",
            fontSize: compact ? 12 : 12.5,
            fontWeight: compact ? 500 : 600,
            color: "var(--ink)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {title}
        </span>
        {subtitle && (
          <span
            className={compact && !showNote ? "sr-only" : undefined}
            style={{
              display: "block",
              fontSize: 10.5,
              color: "var(--muted-deep)",
              whiteSpace: showNote ? "normal" : "nowrap",
              overflowWrap: "anywhere",
              lineHeight: 1.4,
              overflow: showNote ? undefined : "hidden",
              textOverflow: showNote ? undefined : "ellipsis",
            }}
          >
            {subtitle}
          </span>
        )}
      </span>
      {right}
    </button>
  );
}

function ModeTrack({ on, compact }: { on: boolean; compact: boolean }) {
  return <span aria-hidden="true" className="composer-mode-track" data-on={on} data-compact={compact} />;
}

function ToggleRow({
  icon,
  title,
  subtitle,
  on,
  onChange,
  compact = false,
  disabled = false,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  on: boolean;
  onChange: (v: boolean) => void;
  compact?: boolean;
  /** Off, with the subtitle shown as the reason (not hidden like a normal compact subtitle). */
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!on)}
      disabled={disabled}
      aria-disabled={disabled || undefined}
      data-compact-menu-row={compact ? "true" : undefined}
      title={compact ? subtitle : undefined}
      aria-label={compact && subtitle ? `${title}. ${subtitle}` : undefined}
      role={compact ? "menuitemcheckbox" : undefined}
      aria-checked={compact ? on : undefined}
      aria-pressed={!compact ? on : undefined}
      style={{
        display: "flex",
        width: "100%",
        alignItems: "center",
        gap: 10,
        minHeight: 44,
        padding: compact ? "6px 8px" : "8px 10px",
        borderRadius: 8,
        background: "transparent",
        border: "none",
        opacity: disabled ? 0.55 : 1,
        cursor: disabled ? "not-allowed" : undefined,
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.background = "var(--fill-1)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.background = "transparent";
      }}
    >
      <span style={{ flexShrink: 0, color: on ? "var(--accent)" : "var(--ink-soft)" }}>{icon}</span>
      <span style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
        <span style={{ display: "block", fontSize: compact ? 12 : 12.5, fontWeight: compact ? 500 : 600, color: "var(--ink)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {title}
        </span>
        {subtitle && (
          <span className={compact && !disabled ? "sr-only" : undefined} style={{ display: "block", marginTop: 2, fontSize: 11, lineHeight: 1.35, color: "var(--muted-deep)" }}>
            {subtitle}
          </span>
        )}
      </span>
      <ModeTrack on={on} compact={compact} />
    </button>
  );
}

// 도구 버튼 공통 스타일
/** An active mode (plan, goal) in the composer toolbar: a quiet outlined pill like the other toolbar chips. */
const activeModeChipStyle: React.CSSProperties = {
  ...toolBtnStyle(false),
  width: "auto",
  height: 26,
  padding: "0 7px 0 8px",
  gap: 5,
  border: "1px solid var(--paper-edge)",
  borderRadius: 999,
  color: "var(--ink-soft)",
  fontSize: 11,
  fontWeight: 600,
};

function toolBtnStyle(active: boolean): React.CSSProperties {
  return {
    width: 30,
    height: 30,
    flexShrink: 0,
    borderRadius: 8,
    background: active ? "var(--fill-1)" : "transparent",
    color: active ? "var(--accent)" : "var(--ink-soft)",
    border: "none",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    transition: "background 0.12s",
    cursor: "pointer",
  };
}

// ── 에이전트 선택 팝업 ─────────────────────────────────────
function AgentPickerPopup({
  agents,
  firms,
  hubBookmarks,
  selected,
  onToggle,
  onConfirm,
  onClose,
  t,
  locale,
}: {
  agents: InstalledAgent[];
  firms: InstalledFirm[];
  hubBookmarks: HubAgentBookmark[];
  selected: Set<string>;
  onToggle: (id: string) => void;
  onConfirm: () => void;
  onClose: () => void;
  t: TFunction;
  locale: "ko" | "en";
}) {
  const [search, setSearch] = useState("");
  const q = search.toLowerCase();

  // 검색은 두 언어 표시명을 모두 본다 (U-D-4): 등록 표시명이 영문으로 굳은
  // 에이전트('Researcher')를 한글('리서처') UI에서 못 찾거나, 그 반대가 되면
  // 사용자는 "만들었는데 없다"를 본다. 로컬 별칭(localDisplayName)도 포함.
  const matchesAllNames = (
    item: { name: string; nameEn?: string; localDisplayName?: string },
    slug: string,
  ) => !q
    || item.name.toLowerCase().includes(q)
    || (item.nameEn ?? "").toLowerCase().includes(q)
    || (item.localDisplayName ?? "").toLowerCase().includes(q)
    || slug.toLowerCase().includes(q);
  const filteredFirms = firms.filter((f) => matchesAllNames(f, f.slug));
  const filteredAgents = agents.filter((a) => matchesAllNames(a, a.slug));
  const filteredHubBookmarks = callableHubBookmarks(hubBookmarks, agents).filter(
    (bookmark) => matchesAllNames(bookmark.listing, bookmark.slug),
  );

  const selectedCount = selected.size;

  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-label={t("chatinput.agent_picker.title")}
      data-popover-root
      data-popover-kind="agent-picker"
      style={{
        position: "absolute",
        left: 0, top: 0,
        width: "calc(100% - 32px)",
        maxWidth: "min(480px, var(--menu-space-x, 100vw))",
        maxHeight: "var(--menu-space-y, 80dvh)",
        zIndex: 50,
        borderRadius: "var(--popup-radius)",
        border: "1px solid var(--paper-edge)",
        background: "var(--paper)",
        backdropFilter: "blur(24px)",
        boxShadow: "var(--popup-shadow)",
        padding: 0,
        overflowY: "auto",
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        }
        if (e.key === "Enter" && selectedCount > 0) {
          e.preventDefault();
          onConfirm();
        }
      }}
    >
      {/* 헤더 */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "14px 16px 10px",
          borderBottom: "1px solid var(--paper-edge)",
        }}
      >
        <IconUsers size={16} style={{ color: "var(--accent)", flexShrink: 0 }} />
        <h2
          style={{
            margin: 0,
            flex: 1,
            fontSize: 14,
            fontWeight: 750,
            color: "var(--ink)",
          }}
        >
          {t("chatinput.agent_picker.title")}
        </h2>
        {selectedCount > 0 && (
          <span
            style={{
              borderRadius: 999,
              background: "color-mix(in srgb, var(--accent) 14%, transparent)",
              color: "var(--accent)",
              fontSize: 11,
              fontWeight: 700,
              padding: "2px 8px",
            }}
          >
            {t("chatinput.agent_picker.selected", { count: selectedCount })}
          </span>
        )}
        <button
          onClick={onClose}
          aria-label={t("chatinput.agent_picker.cancel")}
          style={{
            width: 44,
            height: 44,
            borderRadius: 6,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            color: "var(--muted-deep)",
            background: "transparent",
            border: "none",
            flexShrink: 0,
            cursor: "pointer",
          }}
        >
          <IconClose size={13} />
        </button>
      </div>

      {/* 검색 */}
      <div style={{ padding: "10px 16px 6px" }}>
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("chatinput.agent_picker.search")}
          autoFocus
          style={{
            width: "100%",
            border: "1px solid var(--paper-edge)",
            borderRadius: 10,
            padding: "8px 12px",
            fontSize: 12.5,
            color: "var(--ink)",
            background: "var(--fill-1)",
            outline: "none",
            fontFamily: "var(--font-body)",
          }}
        />
      </div>

      {/* 리스트 */}
      <div
        style={{
          maxHeight: 320,
          overflowY: "auto",
          padding: "4px 8px",
        }}
      >
        {filteredFirms.length === 0 && filteredAgents.length === 0 && filteredHubBookmarks.length === 0 ? (
          <div
            style={{
              padding: "24px 12px",
              textAlign: "center",
              fontSize: 12,
              color: "var(--muted-deep)",
            }}
          >
            {t("chatinput.agent_picker.empty")}
          </div>
        ) : (
          <>
            {/* 팀(Firm) 섹션 */}
            {filteredFirms.length > 0 && (
              <>
                <div
                  style={{
                    padding: "8px 10px 4px",
                    fontSize: 10,
                    fontFamily: "var(--font-body)",
                    textTransform: "uppercase",
                    letterSpacing: 0.6,
                    color: "var(--muted-deep)",
                  }}
                >
                  {t("chatinput.agent_picker.teams")}
                </div>
                {filteredFirms.map((f) => {
                  const loc = pickLocalized(f, locale);
                  const checked = selected.has(f.ceoAgentId);
                  return (
                    <AgentPickerRow
                      key={f.id}
                      checked={checked}
                      onToggle={() => onToggle(f.ceoAgentId)}
                      icon={<IconBuilding size={14} style={{ color: "var(--accent)" }} />}
                      name={loc.name}
                      tagline={loc.tagline}
                    />
                  );
                })}
              </>
            )}
            {/* 에이전트 섹션 — 한 목록(첫 머리글만 보인다) */}
            {filteredAgents.length > 0 && (
              <>
                {filteredFirms.length === 0 && <div
                  style={{
                    padding: "8px 10px 4px",
                    fontSize: 10,
                    fontFamily: "var(--font-body)",
                    textTransform: "uppercase",
                    letterSpacing: 0.6,
                    color: "var(--muted-deep)",
                  }}
                >
                  {t("chatinput.agent_picker.singles")}
                </div>}
                {filteredAgents.map((a) => {
                  const loc = pickLocalized(a, locale);
                  const checked = selected.has(a.id);
                  return (
                    <AgentPickerRow
                      key={a.id}
                      checked={checked}
                      onToggle={() => onToggle(a.id)}
                      icon={<IconSparkles size={14} style={{ color: "var(--accent)" }} />}
                      name={loc.name}
                      tagline={loc.tagline}
                    />
                  );
                })}
              </>
            )}
            {/* Hub 북마크 — 설치/소유 에이전트가 아니라 이 채팅에서 빌려 부를 라우팅 참조. */}
            {filteredHubBookmarks.length > 0 && (
              <>
                <div
                  style={{
                    padding: "8px 10px 4px",
                    fontSize: 10,
                    fontFamily: "var(--font-body)",
                    textTransform: "uppercase",
                    letterSpacing: 0.6,
                    color: "var(--muted-deep)",
                  }}
                >
                  {locale === "en" ? "Hub bookmarks" : "허브 북마크"}
                </div>
                {filteredHubBookmarks.map((bookmark) => {
                  const loc = pickLocalized(bookmark.listing, locale);
                  const key = `hub:${bookmark.slug}`;
                  return (
                    <AgentPickerRow
                      key={key}
                      checked={selected.has(key)}
                      onToggle={() => onToggle(key)}
                      icon={<IconRoute size={14} style={{ color: "var(--accent)" }} />}
                      name={loc.name}
                      tagline={loc.tagline}
                      badge="Hub"
                    />
                  );
                })}
              </>
            )}
          </>
        )}
      </div>

      {/* 하단 버튼 */}
      <div
        style={{
          display: "flex",
          justifyContent: "flex-end",
          gap: 8,
          padding: "10px 16px 14px",
          borderTop: "1px solid var(--paper-edge)",
        }}
      >
        <button
          onClick={onClose}
          style={{
            borderRadius: 8,
            border: "1px solid var(--paper-edge)",
            background: "var(--paper)",
            color: "var(--muted-deep)",
            padding: "7px 14px",
            fontSize: 12,
            fontWeight: 650,
            cursor: "pointer",
          }}
        >
          {t("chatinput.agent_picker.cancel")}
        </button>
        <button
          onClick={onConfirm}
          disabled={selectedCount === 0}
          style={{
            borderRadius: 8,
            border: "1px solid color-mix(in srgb, var(--accent) 28%, var(--paper-edge))",
            background: selectedCount > 0
              ? "color-mix(in srgb, var(--accent) 12%, var(--paper))"
              : "var(--fill-1)",
            color: selectedCount > 0 ? "var(--accent)" : "var(--muted-deep)",
            padding: "7px 16px",
            fontSize: 12,
            fontWeight: 750,
            cursor: selectedCount > 0 ? "pointer" : "not-allowed",
            transition: "all 0.15s",
          }}
        >
          {t("chatinput.agent_picker.confirm")}
          {selectedCount > 0 && ` (${selectedCount})`}
        </button>
      </div>
    </section>
  );
}

function AgentPickerRow({
  checked,
  onToggle,
  icon,
  name,
  tagline,
  badge,
}: {
  checked: boolean;
  onToggle: () => void;
  icon: React.ReactNode;
  name: string;
  tagline?: string;
  badge?: string;
}) {
  return (
    <button
      onClick={onToggle}
      style={{
        display: "flex",
        width: "100%",
        alignItems: "center",
        gap: 10,
        padding: "9px 10px",
        borderRadius: 10,
        background: checked
          ? "color-mix(in srgb, var(--accent) 8%, transparent)"
          : "transparent",
        border: checked
          ? "1px solid color-mix(in srgb, var(--accent) 20%, var(--paper-edge))"
          : "1px solid transparent",
        textAlign: "left",
        cursor: "pointer",
        transition: "all 0.12s",
      }}
      onMouseEnter={(e) => {
        if (!checked)
          e.currentTarget.style.background = "var(--fill-1)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.background = checked
          ? "color-mix(in srgb, var(--accent) 8%, transparent)"
          : "transparent";
      }}
    >
      {/* 체크박스 */}
      <span
        style={{
          width: 18,
          height: 18,
          borderRadius: 5,
          border: checked
            ? "2px solid var(--accent)"
            : "2px solid var(--paper-edge)",
          background: checked ? "var(--accent)" : "var(--paper)",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
          transition: "all 0.12s",
        }}
      >
        {checked && (
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
            <path
              d="M2 5L4.2 7.5L8 2.5"
              stroke="white"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </span>
      {/* 아이콘 */}
      <span style={{ flexShrink: 0, color: "var(--ink-soft)" }}>{icon}</span>
      {/* 텍스트 */}
      <span style={{ flex: 1, minWidth: 0 }}>
        <span
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          <span
            style={{
              fontSize: 12.5,
              fontWeight: 650,
              color: "var(--ink)",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {name}
          </span>
          {badge && (
            <span
              style={{
                fontSize: 9,
                fontWeight: 700,
                color: "var(--accent)",
                background: "color-mix(in srgb, var(--accent) 12%, transparent)",
                padding: "1px 5px",
                borderRadius: 4,
                flexShrink: 0,
              }}
            >
              {badge}
            </span>
          )}
        </span>
        {tagline && (
          <span
            style={{
              display: "block",
              fontSize: 10.5,
              color: "var(--muted-deep)",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {tagline}
          </span>
        )}
      </span>
    </button>
  );
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
