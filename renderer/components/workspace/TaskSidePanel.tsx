"use client";
import { readAppUiPreference, writeAppUiPreference, subscribeAppUiPreference } from "@/lib/app-ui-preferences";
import type { AppOutputSection } from "@shared/app-ui-preferences";

import { BoundImageArtifacts } from "./BoundImageArtifacts";
import { boundArtifactKey, scopedBoundImages } from "@/lib/bound-image-artifacts";
import { filePreviewEmptyMessage } from "@/lib/file-preview-reason";
import type { OfficeEditIntent, OfficeTaskSelection } from "@shared/office-document";
import { useOfficeTaskContext } from "@/lib/use-office-task-context";

import { createPortal } from "react-dom";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { receiptAutoExpanded } from "@/lib/run-receipt-state";

/** 한 번에 그리는 활동 줄 수. 나머지는 "이전 N개 더 보기"로 이어 붙인다. */
const ACTIVITY_ROW_WINDOW = 120;
import {
  IconArrowLeft,
  IconBrain,
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconClock,
  IconClose,
  IconCode,
  IconFileUp,
  IconFileText,
  IconLayers,
  IconExpand,
  IconMoreHorizontal,
  IconNetwork,
  IconPanelRight,
  IconPlus,
  IconRefresh,
  IconShield,
  IconSparkles,
  IconTarget,
} from "@/components/Icon";
import { TaskBrowser } from "@/components/browser/TaskBrowser";
import panelMenu from "@/components/PanelPopover.module.css";
import { RailAgentScreen } from "@/components/browser/RailAgentScreen";
import { agentScreenModeForTool } from "@/lib/agent-screen-mode";
import { LoadingEstimate } from "@/components/LoadingEstimate";
import { Markdown } from "@/components/Markdown";
import { LiveOutputViewer, type LiveOutputKind } from "@/components/LiveOutputViewer";
import { CodeIdeViewer, isCodeArtifactName } from "@/components/CodeIdeViewer";
import { ipc } from "@/lib/ipc";
import {
  isWideOutputKind,
  outputPresentationKindForName,
  outputPresentationKindForViewerKind,
  type OutputPresentationKind,
} from "@/lib/output-presentation";
import { designOutputSurfaceProps, designSurfaceKindForOutput } from "@/lib/design-output-tokens";
import { isOneArtifactOpenRequest, ONE_ARTIFACT_OPEN_EVENT, requestOneArtifactOpen, type OneArtifactOpenRequest } from "@/lib/one-artifact-open";
import { isOneArtifactPreviewCapabilityV1, type OneArtifactPreviewCapabilityV1 } from "@shared/one-artifacts";
import type { ComputerHistoryEntry, ComputerHistoryState } from "@shared/computer-history";
import type {
  OneActivityCode,
  OneActivityArtifact,
  OneActivityItem,
  OneActivitySource,
  OneActivityState,
} from "@/lib/one-activity";
import { isLiveProviderRetry } from "@/lib/one-activity";
import { providerRetryDoneText, providerRetryText, type ProviderRetry } from "@shared/provider-retry";
import { buildToolCallDisplay, normalizeToolCall } from "@shared/tool-call-detail";
import { parseMcpResult } from "@shared/mcp-result-rendering";
import { isCommandTool, isComputerUseTool } from "@shared/tool-taxonomy";
import { toolFailureCopy } from "@shared/tool-failure";
import type { OnePermissionMode } from "../one/OneComposerControls";
import { OneComputerHistory } from "../one/OneComputerHistory";
import { McpResultPreview } from "../McpResultPreview";
import { ChatFileTabs, nextFileTabSelection } from "../ChatFileExperience";
import { CHAT_FILE_OPEN_EVENT, chatFilesBridge, formatChatFileSize, isChatFileItem, requestChatFileOpen, type ChatFileItem } from "@/lib/chat-files";
import { linkedLocalFileItem, type LinkedLocalCandidate } from "@/lib/linked-local-file";
import { announceChatFiles } from "@/lib/visual-artifacts";
import { OneWorkerPanel } from "../one/OneWorkerPanel";
import { ContinuityStatus } from "../ContinuityStatus";
import type { OneWorkerPanelRun, OneWorkerPanelSelection } from "@/lib/one-worker-panel";
import styles from "./TaskSidePanel.module.css";
import { AUTOMATION_TAB_OPEN_EVENT, AutomationRailPanel, AutomationTabLiveDot, automationTabRunning, useAutomationChatActivity } from "../automation/AutomationChatActivity";
import { GOAL_PANEL_OPEN_EVENT, GoalRailPanel, useGoalPanel } from "../goal/GoalPanel";
import { ArtifactsRailPanel, artifactsRailCount, useArtifactsRail } from "./ArtifactsRailPanel";
import { EarlierOutputsSection } from "./EarlierOutputsSection";
import { PanelOverview, type OverviewOutput, type OverviewRow } from "./PanelOverview";
import { unboundTurnFiles, type TurnFile } from "@/lib/turn-files";
import type { OneEarlierOutputsView } from "@/lib/one-earlier-outputs";
import { LiveDocumentRailPanel, useLiveDocuments } from "../live-document/LiveDocumentRailPanel";
import { WorkbookView } from "./WorkbookView";

type OutputSectionKey = AppOutputSection;
/** A rail view that cannot draw what it was given asks for the Browser view with this window event. */
export const RAIL_OPEN_BROWSER_EVENT = "agentlas:rail-open-browser";

type OutputRailView = "worker" | "result" | "activity" | "terminal" | "browser" | "screen" | "automation" | "goal" | "artifacts" | "document";

const RAIL_DISMISSALS_KEY = "agentlas.output.dismissed-tabs.v1";
const RAIL_VIEWS: readonly OutputRailView[] = ["worker", "result", "activity", "terminal", "browser", "screen", "automation", "goal", "artifacts", "document"];

/** Retain explicit dismissals across task switches without an unbounded room registry. */
function readRailDismissals(): Array<[string, OutputRailView[]]> {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(RAIL_DISMISSALS_KEY) ?? "[]");
    if (!Array.isArray(stored)) return [];
    return stored.filter((entry): entry is [string, OutputRailView[]] => Array.isArray(entry)
      && typeof entry[0] === "string" && entry[0].length <= 1024 && Array.isArray(entry[1]))
      .slice(-64).map(([scope, views]) => [scope, [...new Set(views.filter((view) => RAIL_VIEWS.includes(view)))]]);
  } catch { return []; }
}

function writeRailDismissals(scope: string, views: Set<OutputRailView>): void {
  try {
    const retained = readRailDismissals().filter(([key]) => key !== scope);
    if (views.size) retained.push([scope, [...views]]);
    window.localStorage.setItem(RAIL_DISMISSALS_KEY, JSON.stringify(retained.slice(-64)));
  } catch { /* In-memory dismissals still apply when storage is unavailable. */ }
}

/** 탭마다 제 아이콘 — 글자만 있으면 어느 탭인지 눈으로 못 고른다. */
function RailTabIcon({ view }: { view: OutputRailView }) {
  if (view === "browser") return <IconNetwork size={12} />;
  if (view === "screen") return <IconPanelRight size={12} />;
  if (view === "terminal") return <IconCode size={12} />;
  if (view === "result") return <IconCheck size={12} />;
  if (view === "automation") return <IconClock size={12} />;
  if (view === "goal") return <IconTarget size={12} />;
  if (view === "artifacts") return <IconFileUp size={12} />;
  if (view === "document") return <IconFileText size={12} />;
  if (view === "activity") return <IconLayers size={12} />;
  return <IconSparkles size={12} />;
}

function railTabLabel(view: OutputRailView, locale: "ko" | "en"): string {
  if (view === "worker") return locale === "ko" ? "서브에이전트" : "Subagent";
  if (view === "result") return locale === "ko" ? "결과" : "Result";
  if (view === "activity") return locale === "ko" ? "개요" : "Overview";
  if (view === "terminal") return locale === "ko" ? "터미널" : "Terminal";
  if (view === "screen") return locale === "ko" ? "화면" : "Screen";
  if (view === "automation") return locale === "ko" ? "자동화" : "Automations";
  if (view === "goal") return locale === "ko" ? "목표" : "Goal";
  if (view === "artifacts") return locale === "ko" ? "산출물" : "Artifacts";
  if (view === "document") return locale === "ko" ? "문서" : "Document";
  return locale === "ko" ? "브라우저" : "Browser";
}
function readCollapsedOutputSections(): Set<OutputSectionKey> {
  return new Set(readAppUiPreference("outputCollapsedSections"));
}

function elapsedLabel(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1_000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

function useElapsed(startedAt: number | null, active: boolean): string {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active || startedAt == null) return;
    // The component stays mounted against an older assistant message while a
    // new One turn begins. Resetting only on the busy edge retained the prior
    // run's `now`, making a fresh optimistic start appear minutes old until
    // the next timer tick.
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [active, startedAt]);
  return startedAt == null ? "" : elapsedLabel(Math.max(0, now - startedAt));
}

function phaseLabel(phase: OneActivityItem["phase"], locale: "ko" | "en"): string {
  if (phase === "plan") return locale === "ko" ? "계획" : "Planning";
  if (phase === "delegate") return locale === "ko" ? "위임" : "Delegating";
  if (phase === "synthesize") return locale === "ko" ? "종합" : "Synthesizing";
  return locale === "ko" ? "작업" : "Working";
}

function agentStateLabel(item: OneActivityItem, locale: "ko" | "en"): string {
  if (item.status === "waiting_input") return locale === "ko" ? "로그인 대기" : "Waiting for sign-in";
  if (item.status === "completed") return locale === "ko" ? "완료" : "Completed";
  if (item.status === "cancelled") return locale === "ko" ? "취소됨" : "Cancelled";
  if (item.status === "failed") return locale === "ko" ? "중단" : "Stopped";
  return phaseLabel(item.phase, locale);
}

function activityCodeLabel(code: OneActivityCode | undefined, locale: "ko" | "en", retry?: ProviderRetry): string {
  if (code === "runtime_wait") return locale === "ko" ? "실행 결과를 기다리는 중…" : "Waiting for runtime output…";
  if (code === "provider_retry") return providerRetryText(retry, locale);
  if (code === "queue_wait") return locale === "ko" ? "차례를 기다리는 중…" : "Waiting in queue…";
  if (code === "recovery_retry") return locale === "ko" ? "중단된 단계를 다시 시도하는 중…" : "Retrying a blocked step…";
  if (code === "goal_pass_retry") return locale === "ko" ? "실패한 턴을 잠시 뒤 다시 시도하는 중…" : "Retrying the failed pass shortly…";
  if (code === "session_resume") return locale === "ko" ? "이전 실행을 이어가는 중…" : "Resuming the previous run…";
  return "";
}

const HANGUL_PATTERN = /[\u3131-\u318e\uac00-\ud7a3]/;

/**
 * Runtime identities can come from old local installs whose English column was
 * populated with a mixed Korean label. English chrome must never echo that
 * stale localization. For names only, retain a real Latin prefix (for example
 * `Agentlas One 오케스트레이터` -> `Agentlas One`); roles and status prose fall
 * back to the typed English label owned by this component.
 */
function localeSafeRuntimeText(
  value: string | undefined,
  locale: "ko" | "en",
  keepLatinPrefix = false,
): string {
  const clean = value?.trim() ?? "";
  if (!clean || locale === "ko" || !HANGUL_PATTERN.test(clean)) return clean;
  if (!keepLatinPrefix) return "";
  const firstHangul = clean.search(HANGUL_PATTERN);
  return clean.slice(0, firstHangul).replace(/[\s·:()\-–—/]+$/g, "").trim();
}

function itemIcon(item: OneActivityItem) {
  if (item.status === "waiting_input") return <IconClock size={13} />;
  if (item.status === "completed") return <IconCheck size={13} />;
  if (item.kind === "tool") return <IconCode size={13} />;
  if (item.kind === "notice") return <IconShield size={13} />;
  return <IconSparkles size={13} />;
}

function toolPresentation(item: OneActivityItem, locale: "ko" | "en", workspacePath: string | null) {
  const tool = item.tool;
  if (!tool) return null;
  const detail = normalizeToolCall({
    name: tool.name,
    args: tool.args,
    result: tool.result,
    cwd: workspacePath ?? undefined,
  });
  return buildToolCallDisplay({
    name: tool.name,
    detail,
    status: item.status === "info" || item.status === "waiting_input"
      ? undefined
      : item.status === "cancelled"
        ? "canceled"
        : item.status === "cancelling"
          ? "running"
          : item.status,
    errorText: tool.isError ? tool.result : undefined,
    locale,
  });
}

/**
 * Codex-style activity keeps the row scannable: a terminal command is evidence
 * available on expand, not the primary status itself. Raw shell strings often
 * include a whole heredoc, private cache paths, and chained commands, which
 * previously made a single Activity row overflow the conversation column.
 */
function conciseShellSummary(command: string, locale: "ko" | "en"): string {
  const value = command.toLowerCase();
  if (/\b(?:npm|pnpm|yarn|bun)\s+(?:run|test|exec)\b|\b(?:validate|verify|test)[:\s-]/.test(value)) {
    return locale === "ko" ? "프로젝트 검사 실행" : "Run project checks";
  }
  if (/\b(?:sed|cat|head|tail|rg|grep|find|ls)\b/.test(value)) {
    return locale === "ko" ? "로컬 파일 확인" : "Inspect local files";
  }
  if (/\b(?:apply_patch|mkdir|touch|cp|mv)\b/.test(value)) {
    return locale === "ko" ? "로컬 파일 업데이트" : "Update local files";
  }
  if (/\b(?:hephaestus|stormbreaker)\b/.test(value)) {
    return locale === "ko" ? "Stormbreaker 준비" : "Prepare Stormbreaker";
  }
  return locale === "ko" ? "로컬 명령 실행" : "Run local command";
}

function activityToolSummary(
  item: OneActivityItem,
  presentation: ReturnType<typeof toolPresentation>,
  locale: "ko" | "en",
): string {
  if (!presentation) return "";
  const normalizedName = item.tool?.name.trim().toLowerCase() ?? "";
  if (/^(?:bash|shell|run_command|exec|execute|run_terminal_cmd|local_shell|terminal)$/.test(normalizedName)) {
    // `normalizeToolCall` has already extracted the command from runner-specific
    // JSON arguments. Prefer it over an often-empty wrapper argument object.
    return conciseShellSummary(presentation.summary || item.tool?.args || "", locale);
  }
  return presentation.summary ?? "";
}

function activityToolPrimary(
  item: OneActivityItem,
  presentation: ReturnType<typeof toolPresentation>,
  locale: "ko" | "en",
): string | null {
  const normalizedName = item.tool?.name.trim().toLowerCase() ?? "";
  // Some Codex hosts expose only `mcp_tool_call` as the provider envelope and
  // deliberately omit the private tool arguments from the durable ledger.
  // Showing the internal envelope verbatim is neither an action a person can
  // understand nor a useful Activity status. Keep the evidence row, but use a
  // truthful product label that does not pretend we know which private tool
  // was called.
  if (/^(?:mcp[_. -]*tool[_. -]*call|custom_tool_call)$/.test(normalizedName)) {
    return locale === "ko" ? "연결된 도구 사용" : "Use connected tool";
  }
  return presentation?.displayName ?? null;
}

function ActivityRow({
  item,
  locale,
  workspacePath,
}: {
  item: OneActivityItem;
  locale: "ko" | "en";
  workspacePath: string | null;
}) {
  const tool = toolPresentation(item, locale, workspacePath);
  const safeAgentName = localeSafeRuntimeText(item.agentName, locale, true);
  const safeRole = localeSafeRuntimeText(item.role, locale);
  const safeMessage = localeSafeRuntimeText(item.noticeI18n?.[locale] ?? item.message, locale);
  const typedActivityMessage = item.activityCode === "provider_retry" && !isLiveProviderRetry(item)
    ? providerRetryDoneText(item.retry, locale) : activityCodeLabel(item.activityCode, locale, item.retry);
  const primary = activityToolPrimary(item, tool, locale)
    || (item.kind === "run"
      ? item.status === "waiting_input"
        ? (locale === "ko" ? "로그인 대기" : "Waiting for sign-in")
        : item.status === "running"
        ? item.activityCode === "queue_wait"
          ? (locale === "ko" ? "차례를 기다리는 중" : "Waiting in queue")
          : (locale === "ko" ? "작업 중" : "Working")
        : item.status === "cancelling"
          ? (locale === "ko" ? "중지하는 중" : "Stopping")
        : item.status === "cancelled"
          ? (locale === "ko" ? "작업 취소됨" : "Run cancelled")
        : item.status === "failed"
          ? (locale === "ko" ? "작업 중단" : "Run stopped")
          : (locale === "ko" ? "작업 완료" : "Completed")
      : item.kind === "reasoning"
      ? item.status === "running"
        ? (locale === "ko" ? "생각 중" : "Thinking")
        : (locale === "ko" ? "생각" : "Thought")
      : item.kind === "agent"
        ? (safeAgentName || (locale === "ko" ? "에이전트" : "Agent"))
        : item.kind === "result"
          ? item.status === "running"
            ? (locale === "ko" ? "답변 작성 중" : "Writing answer")
            : item.answerChars != null
              ? item.status === "completed"
                ? (locale === "ko" ? "답변 작성됨" : "Answer written")
                : (locale === "ko" ? "답변 중단" : "Answer stopped")
              : (locale === "ko" ? "결과 준비됨" : "Result ready")
          : item.kind === "terminal"
            ? item.status === "cancelled"
              ? (locale === "ko" ? "실행 취소됨" : "Run cancelled")
              : item.status === "failed"
              ? (locale === "ko" ? "실행 중단" : "Run stopped")
              : (locale === "ko" ? "실행 완료" : "Run completed")
            : typedActivityMessage || safeMessage || (locale === "ko" ? "알림" : "Notice"));
  const toolSummary = activityToolSummary(item, tool, locale);
  const toolOwner = item.kind === "tool"
    ? [safeAgentName, safeRole].filter(Boolean).join(" · ")
    : "";
  const toolFailure = item.kind === "tool" ? toolFailureCopy(item.tool?.failureCode, locale) : null;
  const secondary = [toolFailure ?? toolFailureCopy(item.failureCode, locale) ?? toolSummary, toolOwner].filter(Boolean).join(" · ")
    || (item.kind === "agent" ? [safeRole, agentStateLabel(item, locale)].filter(Boolean).join(" · ") : "")
    || (item.kind === "reasoning" && item.durationMs != null ? elapsedLabel(item.durationMs) : "")
    || (item.kind === "run" && item.durationMs != null ? elapsedLabel(item.durationMs) : "")
    || (item.kind === "result" && item.answerChars != null
      ? (locale === "ko" ? `${item.answerChars.toLocaleString()}자` : `${item.answerChars.toLocaleString()} chars`)
      : "")
    || (item.kind === "terminal" ? safeMessage : "");
  const facts = tool?.facts;
  const detail = item.detail || tool?.errorText || (item.tool
    ? [item.tool.args, item.tool.result].filter(Boolean).join("\n")
    : "");

  const content = (
    <>
      <span className={styles.rowIcon} data-status={item.status}>{itemIcon(item)}</span>
      <span className={styles.rowCopy}>
        <strong>{primary}</strong>
        {secondary && <span title={item.kind === "tool" && tool?.displayName === (locale === "ko" ? "실행" : "Shell") ? undefined : secondary}>{secondary}</span>}
      </span>
      {facts && <small>{facts}</small>}
      {item.status === "running" && <span className={styles.liveDot} aria-hidden="true" />}
    </>
  );

  if (!detail) {
    return <div className={styles.row} data-kind={item.kind} data-status={item.status} data-failure-code={item.tool?.failureCode}>{content}</div>;
  }
  return (
    <details className={styles.rowDetails} data-kind={item.kind} data-status={item.status} data-failure-code={item.tool?.failureCode}>
      <summary className={styles.row}>{content}<IconChevronDown size={12} /></summary>
      <pre>{detail}</pre>
    </details>
  );
}

const NO_MARKDOWN_BASE: string[] = [];
/** The folder of an absolute file path (POSIX or Windows), as the base its markdown's relative links resolve against. */
function markdownFolderOf(path: string | undefined): string[] {
  if (!path || !(path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path))) return NO_MARKDOWN_BASE;
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return cut > 0 ? [path.slice(0, cut)] : NO_MARKDOWN_BASE;
}

function basename(path: string): string {
  return path.replace(/[\\/]+$/, "").split(/[\\/]/).filter(Boolean).at(-1) || path;
}

export function OneActivityTimeline({
  state,
  busy,
  preparing = false,
  startedAt,
  permission,
  workspacePath,
  locale,
}: {
  state: OneActivityState;
  busy: boolean;
  /**
   * A request can be in Main's real preflight before an invocation/run id
   * exists. Keep that phase visibly distinct from a runtime run: it has no
   * emitted events, no inferred progress and must never borrow the previous
   * run's Activity or elapsed clock.
   */
  preparing?: boolean;
  startedAt: number | null;
  permission: OnePermissionMode;
  workspacePath: string | null;
  locale: "ko" | "en";
}) {
  const active = busy || preparing;
  const [expanded, setExpanded] = useState(active);
  const manualDisclosureRef = useRef(false);
  /*
   *
   *
   *
   * 이 목록은 상한이 없다 — 예전에 12개에서 조용히 잘라 긴 실행을 감사할 수 없게 만든
   * 적이 있어 일부러 뺐다. 그 판단은 옳았다. 문제는 **조용히 버린 것**이었지 상한 자체가
   * 아니었다.
   *
   * 그래서 버리지 않고 **최근 것부터 창 단위로** 그린다. 나머지는 사라진 게 아니라 한 번
   * 더 누르면 나오고, 몇 개가 더 있는지 그 단추가 말한다. DOM 은 작고 증거는 그대로다.
   */
  const [shownRows, setShownRows] = useState(ACTIVITY_ROW_WINDOW);
  const liveElapsed = useElapsed(startedAt, active);
  const settledDurationMs = useMemo(
    () => state.items.find((item) => item.kind === "run" && item.durationMs != null)?.durationMs,
    [state.items],
  );
  // A settled run must display the immutable runtime duration. Reusing
  // Date.now() after a remount made completed Activity headers keep aging.
  const elapsed = busy
    ? liveElapsed
    : settledDurationMs != null
      ? elapsedLabel(settledDurationMs)
      : liveElapsed;
  // Keep the complete typed run history inspectable. A previous presentation
  // cap silently discarded early tool and reasoning rows after item 12, which
  // made long runs impossible to audit. The rows container owns bounded
  // scrolling instead of deleting evidence from the UI.
  const visible = useMemo(() => {
    if (busy) {
      // The lifecycle row's live label is the generic "Working". While a
      // specific row (tool, thought, answer) is already running, that generic
      // line is a second spinner saying nothing — drop it until it settles
      // and can report the run duration.
      const specificRunning = state.items.some((item) => item.kind !== "run" && item.status === "running");
      return specificRunning
        ? state.items.filter((item) => !(item.kind === "run" && item.status === "running"))
        : state.items;
    }
    // The lifecycle row starts first but completes last. Keeping it at array
    // position zero made settled Activity read "Completed" before "Thought",
    // reversing the visible causal order. Terminal run summary belongs last.
    return [
      ...state.items.filter((item) => item.kind !== "run"),
      ...state.items.filter((item) => item.kind === "run"),
    ];
  }, [busy, state.items]);
  // Lifecycle defaults apply until this Activity component receives a manual
  // toggle. Later failures and tool events must preserve that disclosure choice.
  useEffect(() => {
    if (manualDisclosureRef.current) return;
    const next = receiptAutoExpanded(active, active ? "running" : state.terminalStatus);
    if (next !== null) setExpanded(next);
  }, [active, state.terminalStatus]);
  if (!active && visible.length === 0) return null;
  const liveStatus = preparing
    ? (locale === "ko" ? "실행 준비 중" : "Preparing execution")
    : busy
    ? (locale === "ko" ? "작업 진행 중" : "Run in progress")
    : state.items.some(item => item.kind === "run" && item.status === "waiting_input")
      ? (locale === "ko" ? "로그인 대기" : "Waiting for sign-in")
    : state.terminalStatus === "cancelled"
      ? (locale === "ko" ? "작업 취소됨" : "Run cancelled")
      : state.terminalStatus === "failed"
        ? (locale === "ko" ? "작업 중단" : "Run stopped")
        : (locale === "ko" ? "작업 완료" : "Run completed");
  const heading = locale === "ko" ? "활동" : "Activity";
  // This is an execution summary, not a second composer. Permission, token
  // usage, and workspace identity stay at their point of control so an old
  // Activity row cannot look like it is changing the next prompt's settings.
  const summary = elapsed
    ? `${liveStatus} · ${locale === "ko" ? "이번 실행" : "This run"} ${elapsed}`
    : liveStatus;

  return (
    <section
      {...designOutputSurfaceProps("report", styles.activity)}
      data-one-activity="true"
      data-state={preparing ? "preparing" : busy ? "running" : state.items.some(item => item.kind === "run" && item.status === "waiting_input") ? "waiting_input" : "settled"}
      data-permission={state.selectedPermissionMode ?? permission}
      aria-busy={active}
    >
      <span className={styles.srOnly} role="status" aria-live="polite">{liveStatus}</span>
      <button
        type="button"
        className={styles.header}
        onClick={() => { manualDisclosureRef.current = true; setExpanded((current) => !current); }}
        aria-expanded={expanded}
      >
        <span className={styles.pulse} data-active={active ? "true" : "false"} aria-hidden="true" />
        <strong>{heading}</strong>
        <span className={styles.meta}>{summary}</span>
        <span className={styles.count}>{!preparing && visible.length > 0 ? (locale === "ko" ? `${visible.length}개 이벤트` : `${visible.length} events`) : ""}</span>
        <span className={styles.chevron} aria-hidden="true"><IconChevronDown size={13} /></span>
      </button>
      {active && <div className={styles.activityEta}><LoadingEstimate locale={locale} operationKey={preparing ? "one-run-prepare" : "one-run-execution"} startedAt={startedAt} expectedSeconds={preparing ? [2, 45] : [30, 600]} /></div>}
      {expanded && visible.length > 0 && (
        <div className={styles.rows}>
          {visible.length > shownRows && (
            <button
              type="button"
              className={styles.moreRows}
              onClick={() => setShownRows((current) => current + ACTIVITY_ROW_WINDOW * 2)}
            >
              {locale === "ko"
                ? `이전 ${visible.length - shownRows}개 더 보기`
                : `Show ${visible.length - shownRows} earlier`}
            </button>
          )}
          {visible.slice(-shownRows).map((item) => (
            <ActivityRow key={item.id} item={item} locale={locale} workspacePath={workspacePath} />
          ))}
        </div>
      )}
    </section>
  );
}

function openArtifact(item: OneActivityArtifact): void {
  requestOneArtifactOpen({ binding: item.binding, label: item.label });
}

function liveKindForCapability(capability: OneArtifactPreviewCapabilityV1): LiveOutputKind {
  if (capability.kind === "document") {
    if (capability.mimeType === "application/pdf") return "pdf";
    if (/presentation|powerpoint/i.test(capability.mimeType)) return "presentation";
    return "document";
  }
  return capability.kind;
}

function ArtifactPreviewCard({ item, locale, wide = false }: { item: OneActivityArtifact; locale: "ko" | "en"; wide?: boolean }) {
  const [preview, setPreview] = useState<OneArtifactPreviewCapabilityV1 | null>(null);
  const [settled, setSettled] = useState(false);
  const bindingKey = boundArtifactKey(item);
  useEffect(() => {
    const bridge = ipc();
    if (!bridge?.oneArtifacts?.issuePreview) {
      setSettled(true);
      return;
    }
    let disposed = false;
    let issued: OneArtifactPreviewCapabilityV1 | null = null;
    setPreview(null);
    setSettled(false);
    void bridge.oneArtifacts.issuePreview(item.binding)
      .then((value) => {
        // Main answers a refusal with its code (shared/one-artifacts.ts); only a capability is drawn.
        const capability = isOneArtifactPreviewCapabilityV1(value) ? value : null;
        if (disposed) {
          if (capability) void bridge.oneArtifacts.revokePreview({ ...item.binding, capabilityUrl: capability.capabilityUrl }).catch(() => ({ revoked: false }));
          return;
        }
        issued = capability;
        setPreview(capability);
        setSettled(true);
      })
      .catch(() => setSettled(true));
    return () => {
      disposed = true;
      if (issued) void bridge.oneArtifacts.revokePreview({ ...item.binding, capabilityUrl: issued.capabilityUrl }).catch(() => ({ revoked: false }));
    };
  // The binding's fields, not its object identity: every re-projection of the activity rows builds new binding objects,
  // and keying on identity minted and revoked a capability per card on each one.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bindingKey, item.id]);

  return <article className={styles.artifactPreviewCard} data-preview-kind={preview?.kind ?? "file"}>
    {preview && <div className={`${styles.artifactVisual} ${preview.kind === "audio" ? styles.artifactAudio : ""}`}>
      {preview.kind === "data" && isCodeArtifactName(item.label)
        ? <CodeIdeViewer source={preview.capabilityUrl} name={item.label} locale={locale} compact={!wide} />
        : <LiveOutputViewer source={preview.capabilityUrl} name={item.label} kind={liveKindForCapability(preview)} mimeType={preview.mimeType} size={preview.sizeBytes} locale={locale} compact={!wide} placement="sidebar" />}
    </div>}
    {!preview && <div className={styles.artifactFileFallback} data-loading={!settled ? "true" : "false"}><IconFileUp size={18} /></div>}
    <div className={styles.artifactPreviewCopy}>
      <strong>{item.label}</strong>
      <button
        type="button"
        onClick={() => void openArtifact(item)}
        aria-label={locale === "ko" ? `${item.label} 열기` : `Open ${item.label}`}
        title={locale === "ko" ? "열기" : "Open"}
      ><IconExpand size={14} /></button>
    </div>
  </article>;
}

function ArtifactOpenViewer({ target, locale, wide, onOfficeSelection, onOfficeEditIntent }: {
  target: OneArtifactOpenRequest; locale: "ko" | "en"; wide: boolean;
  onOfficeSelection?: (selection: OfficeTaskSelection) => Promise<void>;
  onOfficeEditIntent?: (intent: OfficeEditIntent) => Promise<void>;
}) {
  const [capability, setCapability] = useState<OneArtifactPreviewCapabilityV1 | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const binding = target.binding;
  const issue = useCallback(() => {
    const bridge = ipc();
    if (!bridge?.oneArtifacts?.issuePreview) {
      setCapability(null);
      setLoading(false);
      setFailed(true);
      return;
    }
    setLoading(true);
    setFailed(false);
    void bridge.oneArtifacts.issuePreview(binding)
      .then((value) => {
        const next = isOneArtifactPreviewCapabilityV1(value) ? value : null;
        setCapability(next);
        setLoading(false);
        setFailed(!next);
      })
      .catch(() => {
        setCapability(null);
        setLoading(false);
        setFailed(true);
      });
  }, [binding]);
  useEffect(() => {
    let issued: OneArtifactPreviewCapabilityV1 | null = null;
    const bridge = ipc();
    if (bridge?.oneArtifacts?.issuePreview) {
      setLoading(true);
      setFailed(false);
      void bridge.oneArtifacts.issuePreview(binding)
        .then((value) => {
          const next = isOneArtifactPreviewCapabilityV1(value) ? value : null;
          issued = next;
          setCapability(next);
          setLoading(false);
          setFailed(!next);
        })
        .catch(() => {
          setCapability(null);
          setLoading(false);
          setFailed(true);
        });
    } else {
      setCapability(null);
      setLoading(false);
      setFailed(true);
    }
    return () => {
      // The capability is intentionally short-lived and Main revalidates every
      // read. There is no path or OS-open escape from this viewer.
      if (issued) void bridge?.oneArtifacts?.revokePreview({ ...binding, capabilityUrl: issued.capabilityUrl }).catch(() => ({ revoked: false }));
    };
  // Binding fields, not object identity, define the exact capability scope.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [binding.taskId, binding.taskVersion, binding.chatId, binding.runId, binding.manifestId, binding.artifactRef]);

  if (loading) return <div className={styles.artifactFileFallback} data-loading="true" role="status">{locale === "ko" ? "파일을 여는 중…" : "Opening artifact…"}</div>;
  if (failed || !capability) return <div className={styles.artifactFileFallback} role="alert"><span>{locale === "ko" ? "아티팩트를 인앱에서 열지 못했습니다." : "This artifact could not be opened in the app."}</span><button type="button" onClick={issue}>{locale === "ko" ? "다시 시도" : "Retry"}</button></div>;
  return capability.kind === "data" && isCodeArtifactName(target.label)
    ? <CodeIdeViewer source={capability.capabilityUrl} name={target.label} locale={locale} fill={wide} />
    : <LiveOutputViewer source={capability.capabilityUrl} name={target.label} kind={liveKindForCapability(capability)} mimeType={capability.mimeType} size={capability.sizeBytes} locale={locale} fill placement="sidebar"
        fileInfo={capability.sha256 ? { sha256: capability.sha256, binding: `one-artifact:${JSON.stringify(binding)}`, tabId: `one-artifact:${binding.taskId}:${binding.runId}:${binding.artifactRef}` } : undefined}
        onOfficeSelection={onOfficeSelection} onOfficeEditIntent={onOfficeEditIntent} />;
}

function ChatFileOpenViewer({ file, locale, chatId = null, onClose, onExpand, onOfficeSelection, onOfficeEditIntent }: {
  file: ChatFileItem; locale: "ko" | "en"; chatId?: string | null; onClose?: () => void; onExpand?: () => void;
  onOfficeSelection?: (selection: OfficeTaskSelection) => Promise<void>;
  onOfficeEditIntent?: (intent: OfficeEditIntent) => Promise<void>;
}) {
  const preview = file.viewer;
  // A rendered markdown file resolves its own relative links and images (`](WORK.md)`, `![](shots/a.png)`) against its folder; without
  // a base they were dead text (production a Work report's README/WORK.md opened from One).
  const markdownBasePaths = useMemo(() => markdownFolderOf(preview.path), [preview.path]);
  const liveKinds = new Set<LiveOutputKind>(["image", "video", "audio", "pdf", "document", "spreadsheet", "presentation", "archive"]);
  const liveKind = liveKinds.has(preview.viewerKind as LiveOutputKind) ? preview.viewerKind as LiveOutputKind : null;
  const kindLabel = file.kind === "directory"
    ? (locale === "ko" ? "폴더" : "Folder")
    : (file.name.trim().match(/\.([a-z0-9]+)$/iu)?.[1]?.toUpperCase() ?? preview.viewerKind.toUpperCase());
  const viewer = <div data-chat-file-viewer="true" data-chat-file-tab-id={file.tabId} style={{ display: "flex", flexDirection: "column", minHeight: 0, height: "100%" }}>
    {!liveKind && <div data-chat-file-header="true" style={{ display: "grid", gap: 2, padding: "8px 10px", borderBottom: "1px solid var(--paper-edge)", fontSize: 10.5, color: "var(--muted-deep)" }}>
      <strong style={{ color: "var(--ink)", overflowWrap: "anywhere" }}>{file.name}</strong>
      <span>{file.kind === "directory" ? kindLabel : `${formatChatFileSize(file.size)} · ${kindLabel}`}</span>

    </div>}
    <div style={{ minHeight: 0, flex: 1, overflow: liveKind ? "hidden" : "auto" }}>
      {preview.available === false ? (
        <p role="alert" style={{ padding: 16, fontSize: 12, lineHeight: 1.6 }}>
          {locale === "ko" ? "파일을 읽을 수 없습니다. 원래 작업의 파일과 접근 권한을 확인해 주세요." : "This file could not be read. Check the file and access in its originating work."}
        </p>
      ) : preview.viewerKind === "markdown" && preview.content ? (
        <div style={{ padding: 16, lineHeight: 1.65, overflowWrap: "anywhere" }}>
          <Markdown text={preview.content} chatId={file.chatId} messageId={`file-preview:${file.tabId}`} mediaBasePaths={markdownBasePaths} />
        </div>
      ) : file.kind === "directory" || ["markdown", "json", "text"].includes(preview.viewerKind) ? (
        <pre style={{ margin: 0, padding: 12, fontFamily: "var(--font-mono)", fontSize: 11.5, lineHeight: 1.55, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{preview.content || filePreviewEmptyMessage(preview.reason, locale, preview.name, preview.path)}</pre>
      ) : liveKind && file.fileUrl ? (
        <LiveOutputViewer
          source={file.fileUrl}
          name={file.name}
          kind={liveKind}
          mimeType={file.mediaType}
          size={file.size}
          locale={locale}
          fill
          placement="sidebar"
          onExpand={onExpand}
          onOpenExternal={file.kind === "file" ? async () => {
            const bridge = chatFilesBridge();
            if (!bridge?.openExternal) throw new Error("chat-file-open-unavailable");
            const result = await bridge.openExternal({ chatId: file.chatId, groupId: file.groupId, id: file.id, sha256: file.sha256 });
            if (!result.ok) throw new Error(result.message || "chat-file-open-failed");
          } : undefined}
          openExternalHint={locale === "ko" ? "검증된 읽기 전용 임시 사본 열기" : "Open a verified, temporary read-only copy"}
          fileInfo={{ sha256: file.sha256, binding: `${file.chatId}/${file.groupId}/${file.id}`, tabId: file.tabId }}
          onOfficeSelection={onOfficeSelection}
          onOfficeEditIntent={onOfficeEditIntent}
        />
      ) : (
        <div role="alert" style={{ padding: 16, fontSize: 12, color: "var(--red-deep)" }}>
          {locale === "ko" ? "미리보기를 지원하지 않는 파일입니다." : "Preview is unavailable for this file."}
        </div>
      )}
    </div>
  </div>;
  // xlsx 는 Claude 급 통합문서 뷰어(Data·Charts·표 도구) — Data 는 위의 격자 뷰어 그대로.
  if (file.kind === "file" && file.fileUrl && preview.viewerKind === "spreadsheet" && /\.(xlsx|xlsm)$/iu.test(file.name)) {
    return <WorkbookView name={file.name} fileUrl={file.fileUrl} chatId={chatId} locale={locale} data={viewer} onClose={onClose} />;
  }
  if (!onClose) return viewer;
  return <div style={{ display: "flex", flexDirection: "column", minHeight: 0, height: "100%" }}>
    <div data-chat-file-bar="true" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "4px 10px 4px 14px", borderBottom: "1px solid var(--paper-edge)", fontSize: 12.5, color: "var(--ink-soft)" }}>
      <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        <strong style={{ color: "var(--ink)", fontWeight: 500 }}>{file.name.replace(/\.[a-z0-9]+$/iu, "")}</strong> · {kindLabel}
      </span>
      <button type="button" onClick={onClose} aria-label={locale === "ko" ? "파일 닫기" : "Close file"} data-chat-file-close="true"
        style={{ appearance: "none", display: "grid", placeItems: "center", width: 28, height: 28, border: 0, borderRadius: 7, background: "transparent", color: "var(--ink-soft)", cursor: "pointer" }}>
        <IconClose size={15} />
      </button>
    </div>
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>{viewer}</div>
  </div>;
}

/**
 * A browser navigation can legitimately end at a deep app route, but a tool
 * may also navigate to an implementation asset while inspecting a page. The
 * latter must not become the Browser rail's app URL: loading `/src/main.js`
 * as a document produces a misleading blank/offline preview.
 */
export function isBrowserDocumentUrl(value: string): value is string {
  try {
    const parsed = new URL(value);
    if (!/^https?:$/u.test(parsed.protocol) || parsed.username || parsed.password) return false;
    const pathname = decodeURIComponent(parsed.pathname);
    return !/\.(?:m?js|cjs|css|map|json|wasm|png|jpe?g|gif|webp|svg|ico|avif|woff2?|ttf|otf|mp[34]|webm|zip)$/iu.test(pathname);
  } catch {
    return false;
  }
}

export function taskBrowserUrl(items: OneActivityItem[]): string | undefined {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item.kind !== "tool" || !item.tool?.args || item.tool.isError) continue;
    const toolName = item.tool.name ?? "";
    const isExactNavigation = /browser.*navigate/iu.test(toolName);
    // Runs written before exact MCP attribution was repaired contain only the
    // Codex envelope name. Recover those durable Taskforce events narrowly:
    // the completed result must itself prove a browser navigation. An
    // arbitrary MCP call that happens to accept a URL must never claim the
    // Browser rail.
    const isLegacyProvenNavigation = toolName === "mcp_tool_call"
      && typeof item.tool.result === "string"
      && /(?:\bpage\.goto\b|\bpage url\s*:|\bnavigat(?:e|ed|ing)\b[^\n]{0,160}https?:\/\/)/iu.test(item.tool.result);
    if (!isExactNavigation && !isLegacyProvenNavigation) continue;
    try {
      const value = JSON.parse(item.tool.args) as { url?: unknown };
      if (typeof value.url !== "string") continue;
      if (isBrowserDocumentUrl(value.url)) return new URL(value.url).toString();
    } catch {
      // Tool arguments are untrusted runtime text. Invalid JSON/URLs are not a browser source.
    }
  }
  return undefined;
}

/**
 * A generated web app is a first-class One output, not an artifact link.
 * Work and One share the same main-owned loopback preview runtime; this
 * descriptor only carries the verified app identity and URL to the rail.
 */
export interface OneLiveAppPreview {
  appId: string;
  title: string;
  url: string;
  runtime?: string;
}

function OutputDisclosure({
  section,
  label,
  count,
  expanded,
  onToggle,
  children,
}: {
  section: OutputSectionKey;
  label: string;
  count?: number;
  expanded: boolean;
  onToggle: (section: OutputSectionKey) => void;
  children?: React.ReactNode;
}) {
  return (
    <section className={styles.artifactSection} data-output-section={section}>
      <button
        type="button"
        className={styles.artifactSectionToggle}
        aria-expanded={expanded}
        onClick={() => onToggle(section)}
      >
        <span>{label}</span>
        {typeof count === "number" && <strong>{count}</strong>}
        <span className={styles.artifactSectionChevron} aria-hidden="true"><IconChevronDown size={13} /></span>
      </button>
      {expanded && children && <div className={styles.artifactSectionBody}>{children}</div>}
    </section>
  );
}

export type TaskSidePanelProps = {
  onBrowserAnnotation?: (receipt: import("@shared/browser-annotation").BrowserAnnotationReceipt) => boolean | Promise<boolean>;
  workerSelection?: OneWorkerPanelSelection | null;
  workerRun?: OneWorkerPanelRun | null;
  onCloseWorker?: () => void;
  items: OneActivityArtifact[];
  /**
   * The outputs earlier runs of this conversation saved, drawn as a collapsed "Earlier outputs" section under `items` (the
   * newest run's own list, which it never changes). Absent for a screen that has none to offer.
   */
  earlierOutputs?: OneEarlierOutputsView | null;
  activity?: OneActivityState;
  locale: "ko" | "en";
  visible?: boolean;
  onAdd?: () => void;
  onClose?: () => void;
  /** Current rail width in px; the shell owns and persists it. */
  width?: number;
  /** Drag/keyboard resize — the shell clamps and persists. Absent = fixed width. */
  onResize?: (width: number) => void;
  /** Temporary readability correction; unlike a drag resize this is not persisted. */
  onRequestReadableWidth?: (width: number) => void;
  /** Restore the person's saved width after a temporary file view is closed. */
  onRestorePreferredWidth?: () => void;
  /** Reports an open panel that has nothing to show (no view, file or worker), so the page frees its column. */
  onEmptyChange?: (empty: boolean) => void;
  /** Bumped when the person opens the panel on purpose: an empty panel then shows its activity view instead of nothing. */
  openRequest?: number;
  minWidth?: number;
  maxWidth?: number;
  defaultWidth?: number;
  computerHistory?: ComputerHistoryState | null;
  onHistoryConsent?: (enabled: boolean) => Promise<void>;
  onHistoryClear?: () => void;
  onHistoryAsk?: () => void;
  onHistoryReviewRecommendation?: (entry: ComputerHistoryEntry) => void;
  /** Exact current chat used to keep captured agent screens task-scoped. */
  onRequestOpen?: () => void;
  screenChatId: string | null;
  /** One puts the conversation's schedule controls here. */
  showScheduleControls?: boolean;
  /** Stable Taskforce/thread identity used to retain only its own browser URL across turns. */
  browserScopeKey?: string;
  /** Invalidate pending presentation reads before a route's chat has loaded. */
  navigationKey?: string;
  /** Latest proven Browser navigation from this thread's durable run history. */
  browserHistoryUrl?: string;
  /** Browser URL carried by the current result preview; live URLs belong in Browser. */
  browserPreviewUrl?: string;
  /** Observe scoped Browser metadata; navigation alone must not reveal the rail. */
  onBrowserObserved?: (url: string) => void;
  /** The structured/live result retained in both chat and this in-app rail. */
  result?: ReactNode;
  /** Stable identity used to retain newly arrived result metadata. */
  resultKey?: string | null;
  /** Result kind drives the same comfortable in-app width for map/media/docs/code. */
  resultKind?: OutputPresentationKind;
  /** A generated web app that is already reachable on its verified preview URL. */
  appPreview?: OneLiveAppPreview | null;
  /** The Overview's Environment section: the project's name and its folder, when the screen knows them (absent = the section is not drawn). */
  environment?: { name: string | null; folder: string | null } | null;
  /**
   * The files this conversation's answers made or changed (the chip lines' own ledger, lib/chat-turn-files.ts). The Overview's Outputs list names them
   * beside the artifacts Main bound, so a file a chip shows is never listed as "nothing yet". Absent = the list shows the bound artifacts alone.
   */
  files?: readonly TurnFile[];
  /** Opens one of `files` the way a chip does (the caller's open-linked-file). Without it those rows are not drawn: they could not be opened. */
  onOpenFile?: (file: TurnFile) => void;
  /** Bumped when the person opens a file: the panel shows the Result view, where that file is. */
  resultOpenRequest?: number;
};

/** Task-local view state belongs to this exact thread and chat pair. */
export function TaskSidePanel(props: TaskSidePanelProps) {
  useEffect(() => {
    if (!props.screenChatId) return;
    // Register the exact task owner even while its browser tab is folded.
    void ipc()?.workLiveView?.listTabs({ taskScopeId: props.screenChatId }).catch(() => undefined);
  }, [props.screenChatId]);
  return <TaskSidePanelContent key={JSON.stringify([props.browserScopeKey ?? null, props.screenChatId])} {...props} />;
}

/**
 * One Outputs row per file. A file edited in several turns is several artifacts (each run, even each task, binds its own), and the Overview listed
 * "notes.md" once per edit. The row keeps the place where the file first appeared and opens
 * its latest version (items are in event order, oldest first). Same kind and same name (trimmed, any case) is the same file here: the list names files
 * by their name only, so two rows with one name could not be told apart anyway.
 */
export function distinctOutputFiles<T extends { id: string; kind: string; label: string }>(items: readonly T[]): T[] {
  const key = (item: T): string => `${item.kind}\0${item.label.trim().toLocaleLowerCase()}`;
  const latest = new Map<string, T>();
  for (const item of items) latest.set(key(item), item);
  const seen = new Set<string>();
  const rows: T[] = [];
  for (const item of items) {
    const k = key(item);
    if (seen.has(k)) continue;
    seen.add(k);
    rows.push(latest.get(k) as T);
  }
  return rows;
}

function TaskSidePanelContent({
  items,
  earlierOutputs,
  activity,
  locale,
  visible = items.length > 0,
  onAdd,
  onClose,
  width,
  onResize,
  onRequestReadableWidth,
  onRestorePreferredWidth,
  onEmptyChange,
  openRequest,
  minWidth = 200,
  maxWidth = 720,
  defaultWidth = 324,
  computerHistory,
  onHistoryConsent,
  onHistoryClear,
  onHistoryAsk,
  onHistoryReviewRecommendation,
  screenChatId,
  showScheduleControls = false,
  onRequestOpen,
  browserScopeKey,
  navigationKey,
  browserHistoryUrl,
  browserPreviewUrl,
  onBrowserObserved,
  onBrowserAnnotation,
  result,
  resultKey,
  resultKind = "standard",
  appPreview,
  environment,
  files,
  onOpenFile,
  resultOpenRequest,
  workerSelection,
  workerRun,
  onCloseWorker,
}: TaskSidePanelProps) {
  const officeContextPopup = useRef<HTMLDetailsElement>(null);
  const historyPopup = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      for (const popup of [officeContextPopup.current, historyPopup.current]) {
        if (popup?.open && !popup.contains(event.target as Node)) popup.open = false;
      }
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  const { context: officeContext, error: officeContextError, send: sendOfficeContext, clear: clearOfficeContext } = useOfficeTaskContext(screenChatId);
  const [collapsedSections, setCollapsedSections] = useState<Set<OutputSectionKey>>(readCollapsedOutputSections);
  useEffect(() => subscribeAppUiPreference("outputCollapsedSections", (sections) => setCollapsedSections(new Set(sections))), []);
  // Background output may offer a tab, but only the person can reopen a
  // dismissed view. Scope this choice to the exact task/chat pair.
  const dismissalScope = JSON.stringify([browserScopeKey ?? null, screenChatId]);
  const [dismissedTabs] = useState(() => new Set(readRailDismissals().find(([scope]) => scope === dismissalScope)?.[1] ?? []));
  const dismissedTabsRef = useRef(dismissedTabs);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const panelGenerationRef = useRef(0);
  useLayoutEffect(() => {
    panelGenerationRef.current += 1;
    return () => { panelGenerationRef.current += 1; };
  }, [browserScopeKey, screenChatId, navigationKey]);
  const [openTabs, setOpenTabs] = useState<OutputRailView[]>([]);
  // The Overview is the panel's first tab whenever the panel has any tab (F-D7): it is put in front of the first view that appears, never closed by hand.
  const withOverview = useCallback((tabs: OutputRailView[], view: OutputRailView): OutputRailView[] => tabs.includes(view) ? tabs
    : view === "activity" || tabs.includes("activity") || view === "worker" ? [...tabs, view] : ["activity", ...tabs, view], []);
  const observeRailTab = useCallback((view: OutputRailView) => {
    if (dismissedTabsRef.current.has(view)) return;
    setOpenTabs((tabs) => withOverview(tabs, view));
  }, [withOverview]);
  const reopenRailTab = useCallback((view: OutputRailView) => {
    if (dismissedTabsRef.current.delete(view)) writeRailDismissals(dismissalScope, dismissedTabsRef.current);
    setOpenTabs((tabs) => withOverview(tabs, view));
  }, [dismissalScope, withOverview]);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const addMenuButtonRef = useRef<HTMLButtonElement>(null);
  const addMenuRef = useRef<HTMLDivElement>(null);
  const [addMenuPosition, setAddMenuPosition] = useState({ left: 12, top: 12 });
  useLayoutEffect(() => {
    if (!addMenuOpen || !visible) return;
    const position = () => {
      const anchor = addMenuButtonRef.current?.getBoundingClientRect();
      const menu = addMenuRef.current?.getBoundingClientRect();
      if (!anchor || !menu) return;
      const left = Math.max(12, Math.min(anchor.left, window.innerWidth - menu.width - 12));
      const top = Math.max(12, Math.min(anchor.bottom + 6, window.innerHeight - menu.height - 12));
      setAddMenuPosition({ left, top });
    };
    position();
    addMenuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!addMenuRef.current?.contains(target) && !addMenuButtonRef.current?.contains(target)) setAddMenuOpen(false);
    };
    window.addEventListener('resize', position);
    document.addEventListener('scroll', position, true);
    document.addEventListener('pointerdown', outside, true);
    return () => {
      window.removeEventListener('resize', position);
      document.removeEventListener('scroll', position, true);
      document.removeEventListener('pointerdown', outside, true);
    };
  }, [addMenuOpen, visible]);
  useEffect(() => { if (!visible) setAddMenuOpen(false); }, [visible]);
  const [browserHeaderHost, setBrowserHeaderHost] = useState<HTMLDivElement | null>(null);
  const [browserNewTabRequest, setBrowserNewTabRequest] = useState(0);
  const [browserNewTabUrl, setBrowserNewTabUrl] = useState<string>();
  const browserNewTabConsumedRef = useRef(0);
  const [railView, setRailView] = useState<OutputRailView | null>(null);
  useEffect(() => {
    if (visible) setRailView((current) => current ?? (openTabs.includes("activity") ? "activity" : openTabs[0]) ?? null);
  }, [visible, openTabs]);
  /*
   * 브라우저와 앱은 좁은 칸에서 아무것도 못 읽는다(실측 324px 에서 페이지가
   * 찌그러졌다). 그 탭을 실제로 보기 시작할 때만 읽을 수 있는 폭을 확보한다 —
   * 결과가 생길 때마다 저 혼자 벌어지던 예전 동작과는 다르다.
   */
  const selectRailView = useCallback((view: OutputRailView) => {
    setRailView(view);
    if (view !== "browser" && view !== "goal") return;
    // 목표 패널도 좁은 칸에서는 한 줄 목적이 몇 글자로 잘린다 — 읽을 만한 폭(360px)만 확보한다.
    const readable = Math.min(maxWidth, view === "goal" ? (window.innerWidth < 1100 ? 320 : 360) : 560);
    (onRequestReadableWidth ?? onResize)?.(Math.max(width ?? defaultWidth, readable));
  }, [defaultWidth, maxWidth, onRequestReadableWidth, onResize, width]);
  const openRailTab = useCallback((view: OutputRailView) => {
    reopenRailTab(view);
    selectRailView(view);
    onRequestOpen?.();
  }, [reopenRailTab, selectRailView, onRequestOpen]);
  const requestOpenRef = useRef(onRequestOpen);
  requestOpenRef.current = onRequestOpen;
  const nativeBrowserObservedRef = useRef(onBrowserObserved);
  nativeBrowserObservedRef.current = onBrowserObserved;
  // Returning from another rail view should resume the chosen tab. This component
  // is keyed by chat and workspace. A new presentation supersedes the old choice.
  const [browserChoice, setBrowserChoice] = useState<{ viewId: string; presentationId?: string }>();
  const [presentedBrowser, setPresentedBrowser] = useState<{ viewId: string; id: string }>();
  const rememberBrowserTab = useCallback((viewId: string) => {
    setBrowserChoice({ viewId, presentationId: presentedBrowser?.id });
  }, [presentedBrowser?.id]);
  useEffect(() => {
    if (!screenChatId) return;
    let disposed = false;
    let latestPresentation: string | null = null;
    const api = ipc();
    const off = api?.workLiveView?.onStatus((status) => {
      const presentation = status.presentation;
      const presentationKey = JSON.stringify([presentation?.id, status.viewId, status.url]);
      if (status.taskScopeId !== screenChatId || !presentation?.id || !presentation.runId
        || !status.url || status.state === "closed" || latestPresentation === presentationKey) return;
      latestPresentation = presentationKey;
      // Main's live invocation is authoritative, including nested worker actions.
      // Never reopen another run's historical tab or a completed/cancelled run.
      void api.invoke.attach(screenChatId, { includeEvents: false }).then((attached) => {
        if (disposed || latestPresentation !== presentationKey || attached?.runId !== presentation.runId || !status.url) return;
        setPresentedBrowser((current) => current?.viewId === status.viewId && current.id === presentation.id
          ? current : { viewId: status.viewId, id: presentation.id });
        const scope = browserScopeKey ?? "unscoped";
        setBrowserUrlsByScope((current) => current[scope] === status.url ? current : { ...current, [scope]: status.url! });
        observeRailTab("browser");
        nativeBrowserObservedRef.current?.(status.url);
        // The owner pressed a card's Open browser: that press is the explicit reveal, so a closed panel opens on it.
        if (presentation.by === "owner") {
          selectRailView("browser");
          requestOpenRef.current?.();
        }
      }).catch(() => undefined);
    });
    return () => { disposed = true; off?.(); };
  }, [screenChatId, browserScopeKey, observeRailTab, selectRailView]);
  const automationSnapshot = useAutomationChatActivity({ chatId: screenChatId ?? null });
  const hasAutomations = Boolean(showScheduleControls && screenChatId) || (automationSnapshot?.automations.length ?? 0) > 0;
  const automationRunning = automationTabRunning(automationSnapshot);
  useEffect(() => {
    if (hasAutomations) observeRailTab("automation");
    else {
      setOpenTabs((tabs) => tabs.includes("automation") ? tabs.filter((tab) => tab !== "automation") : tabs);
      setRailView((current) => current === "automation" ? null : current);
    }
  }, [hasAutomations, observeRailTab]);
  useEffect(() => {
    const open = (event: Event) => {
      const chatId = (event as CustomEvent<{ chatId?: string }>).detail?.chatId;
      if (!screenChatId || chatId !== screenChatId) return;
      openRailTab("automation");
    };
    window.addEventListener(AUTOMATION_TAB_OPEN_EVENT, open);
    return () => window.removeEventListener(AUTOMATION_TAB_OPEN_EVENT, open);
  }, [screenChatId, openRailTab]);
  const goalPanel = useGoalPanel(screenChatId ?? null);
  const hasGoal = goalPanel.view !== null;
  useEffect(() => {
    if (hasGoal) observeRailTab("goal");
    else {
      setOpenTabs((tabs) => tabs.includes("goal") ? tabs.filter((tab) => tab !== "goal") : tabs);
      setRailView((current) => current === "goal" ? null : current);
    }
  }, [hasGoal, observeRailTab]);
  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<{ chatId?: string; handled?: boolean }>).detail;
      if (!screenChatId || !detail || detail.chatId !== screenChatId) return;
      detail.handled = true;
      openRailTab("goal");
      goalPanel.refresh();
    };
    window.addEventListener(GOAL_PANEL_OPEN_EVENT, open);
    return () => window.removeEventListener(GOAL_PANEL_OPEN_EVENT, open);
  }, [screenChatId, openRailTab, goalPanel.refresh]);
  // 이 대화의 산출물(차트·시각물·파일 칩·실행 결과) — 하나라도 있으면 "산출물" 탭이 선다(선택은 빼앗지 않는다).
  const artifactsRail = useArtifactsRail(screenChatId ?? null);
  const hasArtifacts = artifactsRailCount({ items, files: artifactsRail.files, visuals: artifactsRail.visuals }) > 0
    || (earlierOutputs?.count ?? 0) > 0;
  useEffect(() => {
    // The Outputs list of the Overview shows these; the gallery tab is added by the "+" menu or a chart's "open in panel", not by itself (F-D7).
    if (hasArtifacts) observeRailTab("activity");
    else {
      setOpenTabs((tabs) => tabs.includes("artifacts") ? tabs.filter((tab) => tab !== "artifacts") : tabs);
      setRailView((current) => current === "artifacts" ? null : current);
    }
  }, [hasArtifacts, observeRailTab]);
  useEffect(() => {
    if (artifactsRail.openRequest === 0) return;
    reopenRailTab("artifacts");
    setRailView("artifacts");
    (onRequestReadableWidth ?? onResize)?.(Math.min(maxWidth, 560));
    onRequestOpen?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artifactsRail.openRequest]);
  // 실시간 문서(AI가 커서로 편집하는 xlsx·docx·pptx·hwpx·hwp) — 세션이 있으면 "문서" 탭이 서고, 새 세션이 열리면 탭을 연다.
  const liveDocuments = useLiveDocuments(screenChatId ?? null);
  const liveDocumentSeen = useRef<Set<string> | null>(null);
  const [liveDocumentFocus, setLiveDocumentFocus] = useState<string | null>(null);
  useEffect(() => { liveDocumentSeen.current = null; }, [screenChatId]);
  useEffect(() => {
    const ids = liveDocuments.sessions.map((session) => session.sessionId);
    if (liveDocumentSeen.current === null) {
      liveDocumentSeen.current = new Set(ids);
      if (ids.length) observeRailTab("document");
      return;
    }
    const fresh = ids.filter((id) => !liveDocumentSeen.current!.has(id));
    for (const id of ids) liveDocumentSeen.current.add(id);
    if (fresh.length) {
      setLiveDocumentFocus(fresh[fresh.length - 1]);
      reopenRailTab("document");
      selectRailView("document");
      (onRequestReadableWidth ?? onResize)?.(Math.min(maxWidth, 640));
      onRequestOpen?.();
    } else if (ids.length) observeRailTab("document");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveDocuments.sessions]);
  const closeRailTab = useCallback((view: OutputRailView, manual = true) => {
    if (view === "browser") setBrowserChoice(undefined);
    if (manual) {
      dismissedTabsRef.current.add(view);
      writeRailDismissals(dismissalScope, dismissedTabsRef.current);
    }
    setOpenTabs((tabs) => {
      const next = tabs.filter((tab) => tab !== view);
      setRailView((current) => (current === view ? next[next.length - 1] ?? null : current));
      return next;
    });
  }, [dismissalScope]);
  const workerKey = workerSelection?.chatId === screenChatId
    ? JSON.stringify([workerSelection.chatId, workerSelection.runId, workerSelection.agentId]) : null;
  const presentedWorkerRef = useRef<string | null>(null);
  const workerReturnViewRef = useRef<OutputRailView | null>(null);
  const railViewRef = useRef(railView);
  railViewRef.current = railView;
  useEffect(() => {
    if (workerKey) {
      if (railViewRef.current !== "worker") workerReturnViewRef.current = railViewRef.current;
      reopenRailTab("worker");
      setRailView("worker");
    } else if (!workerKey && presentedWorkerRef.current) {
      closeRailTab("worker", false);
    }
    presentedWorkerRef.current = workerKey;
  }, [workerKey, closeRailTab, reopenRailTab]);
  const closeWorkerTab = () => {
    dismissedTabsRef.current.add("worker");
    writeRailDismissals(dismissalScope, dismissedTabsRef.current);
    const next = openTabs.filter((tab) => tab !== "worker");
    setOpenTabs(next);
    const previous = workerReturnViewRef.current;
    setRailView(previous && previous !== "worker" && next.includes(previous)
      ? previous : next.at(-1) ?? null);
    onCloseWorker?.();
  };
  const resizeRef = useRef<{ pointerId: number; startX: number; startWidth: number; rawWidth: number } | null>(null);
  const [resizing, setResizing] = useState(false);
  const [collapseReady, setCollapseReady] = useState(false);
  const [browserUrlsByScope, setBrowserUrlsByScope] = useState<Record<string, string>>({});
  const [openedArtifact, setOpenedArtifact] = useState<OneArtifactOpenRequest | null>(null);
  const [chatFileTabs, setChatFileTabs] = useState<ChatFileItem[]>([]);
  const [activeChatFileTabId, setActiveChatFileTabId] = useState<string | null>(null);
  const presentedBrowserTargetRef = useRef<string | null>(null);
  const presentedResultKeyRef = useRef<string | null>(null);
  const presentedArtifactIdRef = useRef<string | null>(null);
  /** 파일을 열기 직전에 보던 레일 보기 — 마지막 파일을 닫으면 그리로 돌아간다. */
  const fileReturnViewRef = useRef<OutputRailView | null>(null);
  const presentedMcpResultIdRef = useRef<string | null>(null);
  const presentedToolIdRef = useRef<string | null>(null);
  const clampWidth = (value: number) => Math.min(maxWidth, Math.max(minWidth, Math.round(value)));
  const collapseThreshold = Math.max(120, Math.min(220, minWidth - 48));
  const agents = useMemo(() => {
    if (!visible) return [];
    const candidates = activity?.items.filter((item) => item.kind === "agent" || (item.kind === "tool" && item.agentName)) ?? [];
    const unique = new Map<string, OneActivityItem>();
    for (const item of candidates) {
      const key = localeSafeRuntimeText(item.agentName, locale, true) || item.id;
      if (!unique.has(key)) unique.set(key, item);
    }
    return [...unique.values()];
  }, [activity?.items, locale, visible]);
  const mcpResults = useMemo(() => {
    // Keep background receipts and explicit-open listeners alive, while only
    // interpreting output payloads when the person can see the panel.
    if (!visible) return [];
    const results: OneActivityItem[] = [];
    const activityItems = activity?.items ?? [];
    for (let index = activityItems.length - 1; index >= 0 && results.length < 8; index -= 1) {
      const item = activityItems[index];
      if (item.kind === "tool"
        && typeof item.tool?.result === "string"
        && parseMcpResult(item.tool.result, item.tool.name, item.tool.isError).blocks.length > 0) results.push(item);
    }
    return results.reverse();
  }, [activity?.items, visible]);
  /*
   * 분류는 도구 이름의 단어가 아니라 그 도구가 한 일로 한다 — shared/tool-taxonomy.ts.
   * 단어 매칭은 claude 의 `Bash` 하나만 잡고 codex `bash`(소문자 통과), grok `write`,
   * agy `write_to_file`, ACP 의 kind 는 전부 놓쳤다. 그래서 이 두 칸은 대부분의
   * 런타임에서 늘 0 이었다.
   */
  const processes = useMemo(() => visible
    ? activity?.items.filter((item) => item.kind === "tool" && isCommandTool(item.tool?.name)) ?? []
    : [], [activity?.items, visible]);
  const computerUse = useMemo(() => visible
    ? activity?.items.filter((item) => item.kind === "tool" && isComputerUseTool(item.tool?.name)) ?? []
    : [], [activity?.items, visible]);
  const currentBrowserUrl = useMemo(() => taskBrowserUrl(activity?.items ?? []), [activity?.items]);
  useEffect(() => {
    if (!browserScopeKey || !currentBrowserUrl) return;
    setBrowserUrlsByScope((current) => current[browserScopeKey] === currentBrowserUrl
      ? current
      : { ...current, [browserScopeKey]: currentBrowserUrl });
  }, [browserScopeKey, currentBrowserUrl]);
  const latestTool = useMemo(() => {
    const activityItems = activity?.items ?? [];
    for (let index = activityItems.length - 1; index >= 0; index -= 1) {
      const item = activityItems[index];
      if (item.kind === "tool" && item.tool) return item;
    }
    return null;
  }, [activity?.items]);
  const [screenMode, setScreenMode] = useState<"browser" | "computer">("computer");

  const boundImages = useMemo(() => visible ? scopedBoundImages(items, screenChatId) : [], [items, screenChatId, visible]);
  const fileArtifacts = useMemo(() => visible ? items.filter((item) => item.kind !== "image") : [], [items, visible]);
  const latestArtifactId = items.at(-1)?.id ?? null;
  const activeChatFile = chatFileTabs.find((file) => file.tabId === activeChatFileTabId) ?? null;
  const openedArtifactKind = openedArtifact ? outputPresentationKindForName(openedArtifact.label) : "standard";
  const latestArtifactKind = outputPresentationKindForName(items.at(-1)?.label);
  const appPreviewBrowserUrl = appPreview?.url && isBrowserDocumentUrl(appPreview.url)
    ? new URL(appPreview.url).toString()
    : undefined;
  const resultBrowserUrl = browserPreviewUrl && isBrowserDocumentUrl(browserPreviewUrl)
    ? new URL(browserPreviewUrl).toString()
    : undefined;
  // Live app URLs are browser output. Keep the most recent task navigation as
  // a fallback for ordinary browser work, while a verified app preview wins so
  // it cannot be rendered again inside Result.
  const preferredBrowserUrl = appPreviewBrowserUrl
    ?? resultBrowserUrl
    ?? currentBrowserUrl
    ?? browserHistoryUrl
    ?? (browserScopeKey ? browserUrlsByScope[browserScopeKey] : undefined);
  const activeOutputKind: OutputPresentationKind = appPreview
    ? "web"
    : openedArtifactKind !== "standard"
      ? openedArtifactKind
      : resultKind !== "standard"
        ? resultKind
        : preferredBrowserUrl
          ? "web"
            : activeChatFile
              ? outputPresentationKindForViewerKind(activeChatFile.viewer.viewerKind)
              : openedArtifact
            ? "document"
            : latestArtifactKind;
  const outputIdentity = activeChatFile
    ? `chat-file:${activeChatFile.tabId}`
    : openedArtifact
    ? `artifact:${openedArtifact.binding.runId}:${openedArtifact.binding.artifactRef}`
    : preferredBrowserUrl
      ? `browser:${preferredBrowserUrl}`
      : resultKey
        ? `result:${resultKey}`
        : `kind:${activeOutputKind}`;
  useEffect(() => {
    if (!latestTool || activity?.terminalStatus || presentedToolIdRef.current === latestTool.id) return;
    presentedToolIdRef.current = latestTool.id;
    const screen = agentScreenModeForTool(latestTool.tool?.name);
    if (screen === "computer") {
      setScreenMode("computer");
      observeRailTab("screen");
      return;
    }

    // Keep the tool receipt available. Native Browser status independently
    // retains its scoped presentation without changing the person's view.
    const nextView: OutputRailView = isCommandTool(latestTool.tool?.name) ? "terminal" : "activity";
    observeRailTab(nextView);
  }, [activity?.terminalStatus, latestTool, observeRailTab]);

  useEffect(() => {
    const handleOpen = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      if (!isOneArtifactOpenRequest(detail) || !screenChatId || detail.binding.chatId !== screenChatId) return;
      (onRequestReadableWidth ?? onResize)?.(Math.min(maxWidth, 560));
      onRequestOpen?.();
      reopenRailTab("result");
      setOpenedArtifact(detail);
      setActiveChatFileTabId(null);
      setRailView("result");
    };
    window.addEventListener(ONE_ARTIFACT_OPEN_EVENT, handleOpen);
    return () => window.removeEventListener(ONE_ARTIFACT_OPEN_EVENT, handleOpen);
  }, [screenChatId, maxWidth, onRequestReadableWidth, onResize, onRequestOpen, reopenRailTab]);
  useEffect(() => {
    setChatFileTabs([]);
    setActiveChatFileTabId(null);
    if (visibleRef.current) onRestorePreferredWidth?.();
  }, [browserScopeKey, onRestorePreferredWidth]);
  useEffect(() => {
    const handleChatFile = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      if (!isChatFileItem(detail) || !screenChatId || detail.chatId !== screenChatId) return;
      // 표는 넓게 — Claude 의 xlsx 뷰어는 화면 절반쯤을 쓴다(레퍼런스 f014). 나머지 파일은 읽을 만한 폭.
      const wide = detail.viewer.viewerKind === "spreadsheet" || detail.viewer.viewerKind === "presentation";
      (onRequestReadableWidth ?? onResize)?.(Math.min(maxWidth, wide ? 760 : 560));
      onRequestOpen?.();
      setChatFileTabs((current) => current.some((file) => file.tabId === detail.tabId)
        ? current.map((file) => file.tabId === detail.tabId ? detail : file)
        : [...current, detail]);
      setActiveChatFileTabId(detail.tabId);
      setOpenedArtifact(null);
      // 파일은 그 파일 탭 하나로 선다 — "결과" 탭을 덤으로 세우지 않는다(탭 두 개가 같은 것을 가리키던 겹침).
      // 닫으면 보던 곳(산출물 목록 등)으로 돌아간다.
      setRailView((current) => {
        if (current && current !== "result") fileReturnViewRef.current = current;
        return "result";
      });
    };
    window.addEventListener(CHAT_FILE_OPEN_EVENT, handleChatFile);
    return () => window.removeEventListener(CHAT_FILE_OPEN_EVENT, handleChatFile);
  }, [screenChatId, maxWidth, onRequestReadableWidth, onResize, onRequestOpen]);
  const selectChatFileTab = useCallback((id: string) => {
    if (!chatFileTabs.some((file) => file.tabId === id)) return;
    (onRequestReadableWidth ?? onResize)?.(Math.min(maxWidth, 560));
    setActiveChatFileTabId(id);
    setOpenedArtifact(null);
    setRailView("result");
  }, [chatFileTabs, maxWidth, onRequestReadableWidth, onResize]);
  const closeChatFileTab = useCallback((id: string) => {
    const tabs = chatFileTabs.map((file) => ({ id: file.tabId, name: file.name, provenance: file.provenance }));
    const nextId = nextFileTabSelection(tabs, id, activeChatFileTabId);
    setChatFileTabs((current) => current.filter((file) => file.tabId !== id));
    setActiveChatFileTabId(nextId);
    if (!nextId) {
      onRestorePreferredWidth?.();
      // 마지막 파일을 닫으면 빈 "결과" 가 아니라 파일을 열기 전에 보던 곳으로(레퍼런스: 닫기 → 산출물 레일).
      setRailView((current) => {
        if (current !== "result") return current;
        const back = fileReturnViewRef.current;
        return back && openTabs.includes(back) ? back : openTabs.includes("result") ? "result" : openTabs[0] ?? null;
      });
    }
  }, [activeChatFileTabId, chatFileTabs, onRestorePreferredWidth, openTabs]);
  useEffect(() => {
    const handleInAppLink = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      if (!detail || typeof detail !== "object") return;
      const candidate = detail as { href?: unknown; fileUrl?: unknown; chatId?: unknown };
      if (!screenChatId || candidate.chatId !== screenChatId) return;
      const url = typeof candidate.href === "string" && /^https?:\/\//iu.test(candidate.href)
        ? candidate.href
        : typeof candidate.fileUrl === "string" && /^https?:\/\//iu.test(candidate.fileUrl)
          ? candidate.fileUrl
          : null;
      if (!url) {
        // 결속 안 된 로컬 파일 링크(One 막다른 길, 2026-09-29) — 절대 경로면 Main 이 이미 지키는 읽기 길
        // (agentlas://localfile: Main 이 정한 루트 + 미디어 종류 + 최종 realpath, 심볼릭 탈출 거절)로 이 패널의
        // 파일 탭에 연다. 글자 파일은 같은 Main 확인을 거치는 fs.readTextFile(chat-assets). 렌더러가 경로를 믿지 않는다.
        const linked = linkedLocalFileItem(candidate as LinkedLocalCandidate, screenChatId);
        if (!linked) return;
        (onRequestReadableWidth ?? onResize)?.(Math.min(maxWidth, 560));
        onRequestOpen?.();
        announceChatFiles([linked.item]);
        if (linked.textPath) {
          const panelGeneration = panelGenerationRef.current;
          void ipc()?.fs.readTextFile(linked.textPath, { kind: "chat-assets", chatId: screenChatId })
            .then((preview) => {
              if (panelGenerationRef.current !== panelGeneration) return;
              requestChatFileOpen(preview && !preview.reason
                ? { ...linked.item, size: preview.size, viewer: { ...linked.item.viewer, content: preview.content, truncated: preview.truncated, size: preview.size, available: true, reason: undefined } }
                : { ...linked.item, viewer: { ...linked.item.viewer, available: false, reason: preview?.reason ?? linked.item.viewer.reason } });
            })
            .catch(() => {
              if (panelGenerationRef.current !== panelGeneration) return;
              requestChatFileOpen({ ...linked.item, viewer: { ...linked.item.viewer, available: false } });
            });
        } else requestChatFileOpen(linked.item);
        return;
      }
      const scope = browserScopeKey ?? "unscoped";
      setBrowserUrlsByScope((current) => current[scope] === url ? current : { ...current, [scope]: url });
      setBrowserNewTabUrl(url);
      setBrowserNewTabRequest((value) => value + 1);
      openRailTab("browser");
    };
    window.addEventListener("agentlas:in-app-linked-file", handleInAppLink);
    return () => window.removeEventListener("agentlas:in-app-linked-file", handleInAppLink);
  }, [browserScopeKey, screenChatId, maxWidth, onRequestOpen, onRequestReadableWidth, onResize, openRailTab]);
  useEffect(() => {
    if (!latestArtifactId || presentedArtifactIdRef.current === latestArtifactId) return;
    presentedArtifactIdRef.current = latestArtifactId;
    observeRailTab("activity");
  }, [latestArtifactId, observeRailTab]);
  useEffect(() => {
    const latest = mcpResults.at(-1)?.id ?? null;
    if (!latest || presentedMcpResultIdRef.current === latest) return;
    presentedMcpResultIdRef.current = latest;
    observeRailTab("activity");
  }, [mcpResults, observeRailTab]);
  useEffect(() => {
    if (!preferredBrowserUrl) return;
    const targetKey = `${browserScopeKey ?? "unscoped"}\u0000${preferredBrowserUrl}`;
    if (presentedBrowserTargetRef.current === targetKey) return;
    presentedBrowserTargetRef.current = targetKey;
    observeRailTab("browser");
  }, [browserScopeKey, preferredBrowserUrl, observeRailTab]);
  useEffect(() => {
    if (!result || !resultKey || presentedResultKeyRef.current === resultKey) return;
    presentedResultKeyRef.current = resultKey;
    observeRailTab("result");
  }, [result, resultKey, observeRailTab]);
  /*
   *
   * 켜져도 지금의 반만"). 넓은 산출물이 뜰 때마다 화면의 43% 로 벌어지고
   * 그 값이 저장까지 돼서, 기본 폭을 아무리 줄여도 다음 실행이 다시
   * 579px 로 되돌려 놓았다(실측). 폭은 이제 사람이 끌 때만 바뀐다.
   */
  useEffect(() => {
    if (!onResize) return;
    let resizeFrame = 0;
    let pendingWidth: number | null = null;
    let pendingDrag: typeof resizeRef.current = null;
    const flushWidth = () => {
      if (resizeFrame) cancelAnimationFrame(resizeFrame);
      resizeFrame = 0;
      if (pendingWidth !== null && pendingDrag === resizeRef.current) onResize(pendingWidth);
      pendingWidth = null;
      pendingDrag = null;
    };
    const move = (event: PointerEvent) => {
      const drag = resizeRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      // Window-level tracking keeps the drag alive when the pointer leaves the
      // narrow panel edge or Electron drops element pointer capture.
      const rawWidth = drag.startWidth + (drag.startX - event.clientX);
      drag.rawWidth = rawWidth;
      const ready = rawWidth <= collapseThreshold;
      setCollapseReady((current) => current === ready ? current : ready);
      // Once the grip reaches the minimum, keep tracking the pointer beyond the
      // panel. Releasing near the window edge collapses instead of leaving an
      // awkward sliver that cannot be resized reliably.
      pendingWidth = ready ? minWidth : Math.min(maxWidth, Math.max(minWidth, Math.round(rawWidth)));
      pendingDrag = drag;
      if (!resizeFrame) resizeFrame = requestAnimationFrame(flushWidth);
      event.preventDefault();
    };
    const finish = (event: PointerEvent) => {
      const drag = resizeRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const shouldCollapse = event.type === "pointerup" && drag.rawWidth <= collapseThreshold;
      if (event.type === "pointerup" && !shouldCollapse) flushWidth();
      else {
        cancelAnimationFrame(resizeFrame);
        resizeFrame = 0;
        pendingWidth = null;
        pendingDrag = null;
      }
      resizeRef.current = null;
      setResizing(false);
      setCollapseReady(false);
      if (shouldCollapse) {
        // Collapsing is a visibility action, not a request to permanently
        // reopen at the minimum. Preserve the last comfortable width (or the
        // product default when the drag began from a narrow rail).
        onResize(Math.max(defaultWidth, Math.min(maxWidth, Math.round(drag.startWidth))));
        onClose?.();
      }
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    return () => {
      cancelAnimationFrame(resizeFrame);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
    };
  }, [collapseThreshold, defaultWidth, maxWidth, minWidth, onClose, onResize]);
  useEffect(() => {
    if (!resizing) return;
    const root = document.documentElement;
    const body = document.body;
    const prior = root.getAttribute("data-one-output-resizing");
    const priorRootCursor = root.style.cursor;
    const priorRootUserSelect = root.style.userSelect;
    const priorBodyCursor = body.style.cursor;
    const priorBodyUserSelect = body.style.userSelect;
    root.setAttribute("data-one-output-resizing", "true");
    // 끄는 동안에는 모션을 끈다. 이 표식 하나가 One 의 모션 토큰을 통째로 0ms 로
    // 눌러, 폭이 손가락을 그대로 따라온다(모션이 남으면 고무줄처럼 늘어져 더 나쁘다).
    // 놓는 순간 표식이 사라지므로, 접힘 복원 같은 되돌림은 다시 흐른다.
    root.setAttribute("data-one-resizing", "true");
    root.style.cursor = "col-resize";
    root.style.userSelect = "none";
    body.style.cursor = "col-resize";
    body.style.userSelect = "none";
    return () => {
      root.removeAttribute("data-one-resizing");
      if (prior == null) root.removeAttribute("data-one-output-resizing");
      else root.setAttribute("data-one-output-resizing", prior);
      root.style.cursor = priorRootCursor;
      root.style.userSelect = priorRootUserSelect;
      body.style.cursor = priorBodyCursor;
      body.style.userSelect = priorBodyUserSelect;
    };
  }, [resizing]);
  const sources = useMemo(() => {
    if (!visible) return [];
    const current = activity?.sources ?? [];
    if (!preferredBrowserUrl || current.some((source) => source.url === preferredBrowserUrl)) return current;
    return [...current, {
      id: `source:${preferredBrowserUrl}`,
      url: preferredBrowserUrl,
      label: (() => {
        try {
          const parsed = new URL(preferredBrowserUrl);
          return `${parsed.host}${parsed.pathname === "/" ? "" : parsed.pathname}`;
        } catch { return preferredBrowserUrl; }
      })(),
      toolName: "browser_navigate",
      status: "completed" as const,
    }];
  }, [activity?.sources, preferredBrowserUrl, visible]);
  const toggleSection = (section: OutputSectionKey) => {
    setCollapsedSections((current) => {
      const next = new Set(current);
      if (next.has(section)) next.delete(section);
      else next.add(section);
      try {
        writeAppUiPreference("outputCollapsedSections", [...next]);
      } catch {
        // Section disclosure remains usable even when persistence is unavailable.
      }
      return next;
    });
  };
  const sectionExpanded = (section: OutputSectionKey) => !collapsedSections.has(section);
  // The Overview's rows: the activity the panel already reads, in the picture's words (a command is its first line; a subagent is its name).
  const overviewSubagents = useMemo<OverviewRow[]>(() => agents.map((item) => ({
    id: item.id,
    label: item.agentName || (locale === "ko" ? "에이전트" : "Agent"),
    state: item.status === "completed" ? "done" : item.status === "failed" || item.status === "cancelled" ? "failed" : item.status === "waiting_input" ? "waiting" : "running",
    meta: item.status === "completed" ? (locale === "ko" ? "완료" : "done") : item.durationMs ? elapsedLabel(item.durationMs) : undefined,
  })), [agents, locale]);
  const overviewCommands = useMemo<OverviewRow[]>(() => processes.map((item) => {
    const presentation = toolPresentation(item, locale, null);
    const first = (presentation?.summary || item.tool?.args || item.tool?.name || "").split("\n")[0].trim().slice(0, 120);
    return {
      id: item.id, label: first || (locale === "ko" ? "명령" : "Command"), mono: true,
      state: item.status === "completed" ? "done" : item.status === "failed" || item.status === "cancelled" ? "failed" : "running",
      meta: item.durationMs ? elapsedLabel(item.durationMs) : undefined,
    } satisfies OverviewRow;
  }), [processes, locale]);
  /*
   * The Outputs list: the artifacts Main bound (they open through its verified binding and win a name clash), then the files the conversation's own answers
   * made or changed, the same ledger the chips under the answers read. Listing only the bound ones left a conversation that had written recipes.md
   * under "Files or sites you create appear here" while its chip said "recipes.md New".
   */
  const overviewOutputs = useMemo<OverviewOutput[]>(() => {
    const bound = distinctOutputFiles(visible ? items : []);
    const rows: OverviewOutput[] = bound.map((item) => ({ id: item.id, name: item.label, kind: item.kind, onOpen: () => openArtifact(item) }));
    if (!visible || !files?.length || !onOpenFile) return rows;
    for (const file of unboundTurnFiles(files, bound)) {
      rows.push({ id: `file:${file.path}`, name: file.name, kind: file.kind === "image" ? "image" : "file", title: file.path, onOpen: () => onOpenFile(file) });
    }
    return rows;
  }, [visible, items, files, onOpenFile]);
  // The person opened a file (a chip, an Outputs row, a link in an answer): show the Result view, not the view the panel was on, and let a file or
  // artifact opened earlier give way to this one. An open that only observes a new output never comes here.
  const handledResultOpenRef = useRef(resultOpenRequest ?? 0);
  useEffect(() => {
    const request = resultOpenRequest ?? 0;
    if (request === handledResultOpenRef.current) return;
    handledResultOpenRef.current = request;
    setActiveChatFileTabId(null);
    setOpenedArtifact(null);
    // A web address (a local preview such as http://127.0.0.1:3101) opens in the Browser view. Result never draws an http
    // page, so it stayed blank.
    const view = resultBrowserUrl ? "browser" : "result";
    reopenRailTab(view);
    setRailView(view);
  }, [resultOpenRequest, reopenRailTab, resultBrowserUrl]);
  // A view that cannot draw a web page (Result) asks for the Browser view instead of staying blank.
  useEffect(() => {
    const open = () => { reopenRailTab("browser"); setRailView("browser"); };
    window.addEventListener(RAIL_OPEN_BROWSER_EVENT, open);
    return () => window.removeEventListener(RAIL_OPEN_BROWSER_EVENT, open);
  }, [reopenRailTab]);
  // chat. With nothing to show it takes no space; it reappears as soon as a view, file or worker opens.
  const empty = openTabs.length === 0 && chatFileTabs.length === 0 && !workerSelection && !result;
  useEffect(() => { onEmptyChange?.(Boolean(visible) && empty); }, [visible, empty, onEmptyChange]);
  // a view lives inside the panel. A deliberate open shows the activity view; a restored or automatic open of an empty
  // panel still takes no space (the 2026-10-13 rule above).
  const handledOpenRequestRef = useRef(openRequest ?? 0);
  useEffect(() => {
    const request = openRequest ?? 0;
    if (request === handledOpenRequestRef.current) return;
    handledOpenRequestRef.current = request;
    if (visible && empty) openRailTab("activity");
  }, [openRequest, visible, empty, openRailTab]);
  const browserActive = railView === "browser" && !!screenChatId;
  const priorBrowserWidth = useRef<number | null>(null);
  const expanded = width != null && width >= maxWidth;
  const toggleBrowserWidth = () => {
    if (expanded) {
      if (priorBrowserWidth.current != null && onRestorePreferredWidth) onRestorePreferredWidth();
      else onResize?.(clampWidth(priorBrowserWidth.current ?? Math.min(defaultWidth, maxWidth - 80)));
      priorBrowserWidth.current = null;
    } else {
      priorBrowserWidth.current = width ?? defaultWidth;
      (onRequestReadableWidth ?? onResize)?.(maxWidth);
    }
  };
  if (!visible || empty) return null;
  return (
    <aside
      onKeyDownCapture={(event) => {
        if (event.key !== "Escape" || !addMenuOpen) return;
        event.preventDefault();
        event.stopPropagation();
        setAddMenuOpen(false);
        addMenuButtonRef.current?.focus();
      }}
      {...designOutputSurfaceProps(designSurfaceKindForOutput(activeOutputKind), styles.artifactRail)}
      aria-label={locale === "ko" ? "작업 산출물" : "Work outputs"}
      data-one-runtime-artifacts="true"
      data-rail-view={railView}
      data-output-kind={activeOutputKind}
      data-output-wide={isWideOutputKind(activeOutputKind) ? "true" : "false"}
      data-output-auto-width={isWideOutputKind(activeOutputKind) ? "true" : "false"}
      data-resizing={resizing ? "true" : "false"}
      data-collapse-ready={collapseReady ? "true" : "false"}
      style={width ? { width } : undefined}
    >
      {onResize && (
        // Drag the left edge to resize (owner request 2026-08-16). Keyboard:
        // ←/→ move 16px, Home widens, End collapses, double-click resets.
        <div
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-valuemin={minWidth}
          aria-valuemax={maxWidth}
          aria-valuenow={Math.round(width ?? defaultWidth)}
          className={styles.artifactResizeHandle}
          aria-label={locale === "ko" ? "출력 패널 너비 조절" : "Resize output panel"}
          title={locale === "ko" ? "드래그하거나 화살표 키로 너비 조절" : "Drag or use arrow keys to resize"}
          data-one-rail-resize="true"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.currentTarget.focus({ preventScroll: true });
            // 끌기는 **보이는** 폭에서 시작한다. 좁은 창에서는 요청 폭(예: 표 뷰어 760px)이 화면이 허락하는 폭
            // (예: 416px)보다 커서, 손잡이를 한참 끌어도 아무것도 안 변하는 죽은 구간이 생겼다(실측 2026-09-29, 960px).
            const shown = Math.round(event.currentTarget.closest("aside")?.getBoundingClientRect().width ?? 0);
            const startWidth = shown > 0 ? Math.min(width ?? defaultWidth, shown) : width ?? defaultWidth;
            resizeRef.current = { pointerId: event.pointerId, startX: event.clientX, startWidth, rawWidth: startWidth };
            try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Window tracking remains available. */ }
            setResizing(true);
            setCollapseReady(false);
            event.preventDefault();
            event.stopPropagation();
          }}
          onLostPointerCapture={() => {
            resizeRef.current = null;
            setResizing(false);
            setCollapseReady(false);
          }}
          onDoubleClick={() => onResize(defaultWidth)}
          onKeyDown={(event) => {
            const current = width ?? defaultWidth;
            if (event.key === "ArrowLeft") onResize(clampWidth(current + 16));
            else if (event.key === "ArrowRight") onResize(clampWidth(current - 16));
            else if (event.key === "Home") onResize(maxWidth);
            else if (event.key === "End" && onClose) onClose();
            else if (event.key === "End") onResize(minWidth);
            else return;
            event.preventDefault();
          }}
        />
      )}
      <nav className={styles.artifactTabs} data-browser={browserActive} aria-label={locale === "ko" ? "출력 보기" : "Output views"} role="tablist">
        <div className={styles.artifactTabList}>
          <div className={styles.railTabStrip}>
            {openTabs.filter((view) => !browserActive || (view !== "browser" && view !== "activity")).map((view) => (
              <span key={view} className={styles.artifactTab} data-active={railView === view ? "true" : "false"}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={railView === view}
                  onClick={() => selectRailView(view)}
                >
                  <RailTabIcon view={view} />
                  {railTabLabel(view, locale)}
                  {view === "automation" && automationRunning && <AutomationTabLiveDot locale={locale} />}
                </button>
                {view !== "activity" && <button
                  type="button"
                  className={styles.artifactTabClose}
                  aria-label={locale === "ko" ? `${railTabLabel(view, locale)} 닫기` : `Close ${railTabLabel(view, locale)}`}
                  onClick={() => view === "worker" ? closeWorkerTab() : closeRailTab(view)}
                >
                  <IconClose size={11} />
                </button>}
              </span>
            ))}
            {chatFileTabs.length > 0 && <ChatFileTabs
              inline
              tabs={chatFileTabs.map((file) => ({ id: file.tabId, name: file.name, provenance: file.provenance }))}
              activeId={railView === "result" ? activeChatFileTabId : null}
              locale={locale}
              onSelect={selectChatFileTab}
              onClose={closeChatFileTab}
            />}
            <div ref={setBrowserHeaderHost} className={styles.browserTabHost} />
          </div>
          <span className={styles.artifactAddWrap}>
            <button
              type="button"
              ref={addMenuButtonRef}
              title={browserActive ? (locale === "ko" ? "개요 및 보기 추가" : "Overview and more views") : undefined}
              aria-label={locale === "ko" ? "보기 추가" : "Add view"}
              aria-haspopup="menu"
              aria-expanded={addMenuOpen}
              onClick={() => setAddMenuOpen((value) => !value)}
            >{browserActive ? (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" aria-hidden="true">
                <path d="M20.5 11V6a2.5 2.5 0 0 0-2.5-2.5H5A2.5 2.5 0 0 0 2.5 6v10A2.5 2.5 0 0 0 5 18.5h6" />
                <rect x="14" y="14" width="8" height="6.5" rx="1.6" />
              </svg>
            ) : <IconPlus size={15} />}</button>
            {addMenuOpen && createPortal(
              <div ref={addMenuRef} className={`${panelMenu.panelPopover} ${styles.artifactAddMenu}`} role="menu"
                aria-label={locale === "ko" ? "보기 추가" : "Add view"}
                style={addMenuPosition}
                onKeyDown={(event) => {
                  const buttons = [...(addMenuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
                  const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
                  const next = event.key === 'ArrowDown' ? (index + 1) % buttons.length
                    : event.key === 'ArrowUp' ? (index - 1 + buttons.length) % buttons.length
                    : event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : null;
                  if (next !== null) { event.preventDefault(); buttons[next]?.focus(); }
                }}>
                {([...(hasGoal ? ["goal"] as const : []), ...(hasAutomations ? ["automation"] as const : []), ...(hasArtifacts ? ["artifacts"] as const : []), ...(result || items.length ? ["result"] as const : []), "document", "activity", "terminal", "browser", "screen"] as const).map((view) => (
                  <button
                    key={view}
                    type="button"
                    role="menuitem"
                    className={panelMenu.panelMenuRow}
                    disabled={view !== "browser" && !(browserActive && view === "activity") && openTabs.includes(view)}
                    onClick={() => { setAddMenuOpen(false); if (view === "browser" && (openTabs.includes("browser") || (!preferredBrowserUrl && !presentedBrowser))) { setBrowserNewTabUrl(undefined); setBrowserNewTabRequest((value) => value + 1); } openRailTab(view); }}
                  >
                    <span className={panelMenu.panelMenuIcon} aria-hidden="true">{view === "terminal" ? <IconCode size={16} /> : view === "browser" ? <IconNetwork size={16} /> : view === "goal" ? <IconTarget size={16} /> : view === "automation" ? <IconRefresh size={16} /> : view === "artifacts" || view === "result" ? <IconFileUp size={16} /> : view === "document" ? <IconFileText size={16} /> : view === "screen" ? <IconExpand size={16} /> : <IconClock size={16} />}</span>
                    {railTabLabel(view, locale)}
                  </button>
                ))}
                {onAdd && (
                  <button type="button" role="menuitem" className={panelMenu.panelMenuRow} onClick={() => { setAddMenuOpen(false); onAdd(); }}>
                    <IconPlus size={16} />
                    {locale === "ko" ? "파일 추가" : "Add file"}
                  </button>
                )}
              </div>, document.body
            )}
          </span>
        </div>
        <div className={styles.artifactHeaderActions}>
          {(railView === "activity" || railView === "terminal") && <details
            ref={historyPopup}
            className={styles.artifactHistoryDetails}
            onKeyDown={(event) => {
              if (event.key !== "Escape") return;
              event.currentTarget.open = false;
              event.currentTarget.querySelector("summary")?.focus();
            }}
          >
            <summary
              title={locale === "ko" ? "기록과 추천" : "History and recommendations"}
              aria-label={locale === "ko" ? "기록과 추천" : "History and recommendations"}
            ><IconBrain size={15} /></summary>
            <div className={styles.artifactHistoryPopup} role="dialog" aria-label={locale === "ko" ? "기록과 추천" : "History and recommendations"}>
              <OneComputerHistory
                compact
                state={computerHistory ?? null}
                locale={locale}
                onConsent={onHistoryConsent ?? (async () => {})}
                onClear={onHistoryClear ?? (() => {})}
                onAsk={onHistoryAsk ?? (() => {})}
                onReviewRecommendation={onHistoryReviewRecommendation}
              />
            </div>
          </details>}
          {officeContext && <details ref={officeContextPopup} data-office-task-context style={{ position: "relative" }} onKeyDown={event => { if (event.key === "Escape") { event.currentTarget.open = false; event.currentTarget.querySelector("summary")?.focus(); } }}>
            <summary title={locale === "ko" ? "작업에 전달할 문서 선택" : "Document context for this chat"} aria-label={locale === "ko" ? "작업에 전달할 문서 선택" : "Document context for this chat"} style={{ display: "grid", placeItems: "center", width: 28, height: 28, cursor: "pointer", listStyle: "none", color: "var(--accent)" }}><IconFileUp size={15} /></summary>
            <div role="dialog" aria-label={locale === "ko" ? "문서 선택" : "Document selection"} className={panelMenu.panelPopover} style={{ position: "absolute", right: 0, top: "calc(100% + 5px)", zIndex: 25, lineHeight: 1.6, overflowWrap: "anywhere" }}>
              <p className={panelMenu.panelMenuLabel}>{locale === "ko" ? `${officeContext.fileName} · ${officeContext.edit ? "편집 요청" : "선택 전달"}` : `${officeContext.fileName} · ${officeContext.edit ? "Edit request" : "Shared selection"}`}</p>
              <button type="button" className={panelMenu.panelMenuRow} onClick={() => void clearOfficeContext()}><IconClose size={16} />{locale === "ko" ? "전달 해제" : "Remove from context"}</button>
              {officeContextError && <p role="alert">{locale === "ko" ? "해제하지 못했습니다. 다시 시도하세요." : "Could not remove it. Try again."}</p>}
            </div>
          </details>}

          {browserActive && onResize && width != null && maxWidth > minWidth && (
            <button type="button" onClick={toggleBrowserWidth}
              aria-label={expanded ? (locale === "ko" ? "브라우저 너비 복원" : "Restore browser width") : (locale === "ko" ? "브라우저 펼치기" : "Expand browser")}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={expanded ? "M20 4l-6 6m0-5v5h5M4 20l6-6m-5 0h5v5" : "M4 15v5h5m-5 0 6-6m4-4 6-6m-5 0h5v5"} />
              </svg>
            </button>
          )}
          {onClose && <button type="button" onClick={onClose} aria-label={locale === "ko" ? "출력 패널 접기" : "Collapse output panel"}>
            {browserActive ? (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                <rect x="2.5" y="3.5" width="19" height="17" rx="3" />
                <path d="M16.5 9v6" />
              </svg>
            ) : <IconClose size={15} />}
          </button>}
        </div>
      </nav>
      {openTabs.length === 0 && chatFileTabs.length === 0 && (
        <div className={styles.artifactEmptyStage}>
          <p className={styles.artifactEmptyTitle}>{locale === "ko" ? "여기에 결과가 쌓입니다" : "Outputs appear here"}</p>
          <p className={styles.artifactEmptyNote}>
            {locale === "ko"
              ? "보기 추가로 작업이나 결과를 열 수 있습니다. 닫은 보기는 직접 다시 열 때까지 유지됩니다."
              : "Use Add view to open activity or results. Closed views stay closed until you reopen them."}
          </p>
          <div className={styles.artifactEmptyList}>
            {(["activity", "terminal", "browser", "screen"] as const).map((view) => (
              <button key={view} type="button" onClick={() => { if (view === "browser" && !preferredBrowserUrl && !presentedBrowser) { setBrowserNewTabUrl(undefined); setBrowserNewTabRequest((value) => value + 1); } openRailTab(view); }}>{railTabLabel(view, locale)}</button>
            ))}
          </div>
        </div>
      )}
      <div className={styles.artifactContentStack}>
      <div
        className={styles.artifactList}
        data-empty-label={locale === "ko" ? "아직 이 칸에 보여 줄 것이 없습니다. 작업이 결과를 만들면 여기에 나타납니다." : "Nothing to show here yet. Results appear here as the work produces them."}
      >
        {railView === "worker" && workerKey && workerSelection && <OneWorkerPanel
          key={workerKey} selection={workerSelection} run={workerRun ?? null} locale={locale} onBack={closeWorkerTab}
        />}
        {railView === "result" && (activeChatFile || openedArtifact || result || boundImages.length > 0) && <div className={styles.resultView} data-empty-label={locale === "ko" ? "아직 보여 줄 결과가 없습니다. 작업이 파일이나 화면을 만들면 여기에 나타납니다." : "No result to show yet. Files and screens the work makes appear here."}>
          {activeChatFile && <ChatFileOpenViewer
            file={activeChatFile}
            locale={locale}
            chatId={screenChatId ?? null}
            onClose={() => closeChatFileTab(activeChatFile.tabId)}
            onOfficeSelection={activeChatFile.chatId === screenChatId ? selection => sendOfficeContext(selection) : undefined}
            onOfficeEditIntent={activeChatFile.chatId === screenChatId ? intent => sendOfficeContext(intent.selection, intent) : undefined}
            onExpand={onResize || onRequestReadableWidth ? () => (onRequestReadableWidth ?? onResize)?.(maxWidth) : undefined}
          />}
          {!activeChatFile && openedArtifact && <>
            <button type="button" className={styles.artifactBackButton} onClick={() => { setOpenedArtifact(null); onRestorePreferredWidth?.(); }} aria-label={locale === "ko" ? "결과로 돌아가기" : "Back to result"} title={locale === "ko" ? "결과로 돌아가기" : "Back to result"}>
              <IconArrowLeft size={14} />
            </button>
            <ArtifactOpenViewer key={JSON.stringify(openedArtifact.binding)} target={openedArtifact} locale={locale} wide={isWideOutputKind(activeOutputKind) || (width ?? defaultWidth) >= 560}
              onOfficeSelection={openedArtifact.binding.chatId === screenChatId ? selection => sendOfficeContext(selection) : undefined}
              onOfficeEditIntent={openedArtifact.binding.chatId === screenChatId ? intent => sendOfficeContext(intent.selection, intent) : undefined} />
          </>}
          {!activeChatFile && !openedArtifact && <><BoundImageArtifacts items={boundImages} chatId={screenChatId} locale={locale} />{result}</>}
        </div>}
        {railView === "activity" && <PanelOverview
          locale={locale}
          environment={environment}
          goal={goalPanel.view && goalPanel.view.root ? { title: goalPanel.view.root.intent, done: goalPanel.view.root.progress?.done ?? 0, total: goalPanel.view.root.progress?.total ?? 0 } : null}
          onOpenGoal={() => openRailTab("goal")}
          subagents={overviewSubagents}
          commands={overviewCommands}
          onOpenTerminal={() => openRailTab("terminal")}
          outputs={overviewOutputs}
          earlier={earlierOutputs ? <EarlierOutputsSection view={earlierOutputs} locale={locale} /> : undefined}
        >
          <ContinuityStatus chatId={screenChatId} locale={locale} detail />
          {mcpResults.length > 0 && <OutputDisclosure section="mcp" label={locale === "ko" ? "MCP 결과" : "MCP results"} count={mcpResults.length} expanded={sectionExpanded("mcp")} onToggle={toggleSection}>
            {mcpResults.map((item) => (
              <McpResultPreview
                key={`mcp-rail-preview:${item.id}`}
                result={item.tool?.result}
                toolName={item.tool?.name}
                isError={item.tool?.isError}
                locale={locale}
                compact
                placement="sidebar"
              />
            ))}
          </OutputDisclosure>}
          {sources.length > 0 && <OutputDisclosure section="sources" label={locale === "ko" ? "출처" : "Sources"} count={sources.length} expanded={sectionExpanded("sources")} onToggle={toggleSection}>
            {sources.slice(-5).map((source) => <SourceRow key={source.id} source={source} />)}
          </OutputDisclosure>}
        </PanelOverview>}
        {railView === "terminal" && <>
          {/* A completed shell tool is evidence of a command, not proof that a
              persistent background process exists. */}
          <OutputDisclosure section="processes" label={locale === "ko" ? "명령" : "Commands"} count={processes.length} expanded={sectionExpanded("processes")} onToggle={toggleSection}>
            {processes.length === 0
              ? <p className={styles.artifactEmpty}>{locale === "ko" ? "실행된 명령 없음" : "No commands run"}</p>
              : processes.slice(-3).map((item) => <div key={item.id} className={styles.artifactRuntimeRow}><IconCode size={13} /><span>{item.tool?.name || (locale === "ko" ? "명령" : "Command")}</span><small>{item.status === "completed" ? <IconCheck size={12} /> : null}</small></div>)}
          </OutputDisclosure>
          <OutputDisclosure section="computer" label={locale === "ko" ? "컴퓨터 사용" : "Computer use"} count={computerUse.length} expanded={sectionExpanded("computer")} onToggle={toggleSection}>
            {computerUse.length === 0
              ? <p className={styles.artifactEmpty}>{locale === "ko" ? "사용 기록 없음" : "No computer activity"}</p>
              : computerUse.slice(-3).map((item) => <div key={item.id} className={styles.artifactRuntimeRow}><IconPanelRight size={13} /><span>{item.tool?.name || (locale === "ko" ? "데스크탑 작업" : "Computer task")}</span><small>{item.status === "completed" ? <IconCheck size={12} /> : null}</small></div>)}
          </OutputDisclosure>
        </>}
        {railView === "automation" && <AutomationRailPanel snapshot={automationSnapshot} locale={locale} showScheduleControls={showScheduleControls} />}
        {railView === "goal" && <GoalRailPanel view={goalPanel.view} locale={locale} onView={goalPanel.replace} />}
        {railView === "document" && <LiveDocumentRailPanel chatId={screenChatId ?? null} locale={locale} focusSessionId={liveDocumentFocus} />}
        {railView === "artifacts" && <ArtifactsRailPanel chatId={screenChatId ?? null} locale={locale} items={items} earlier={earlierOutputs} files={artifactsRail.files} visuals={artifactsRail.visuals}
          opened={artifactsRail.opened} onOpenVisual={artifactsRail.setOpened} onBack={() => artifactsRail.setOpened(null)} />}
        {railView === "screen" && (
          <RailAgentScreen
            mode={screenMode}
            active={railView === "screen"}
            onModeChange={setScreenMode}
            ko={locale === "ko"}
            chatId={screenChatId}
          />
        )}
        {openTabs.includes("browser") && railView === "browser" && <div className={styles.browserPane}>
          {screenChatId ? <TaskBrowser onAnnotation={onBrowserAnnotation} key={screenChatId} active={railView === "browser"} locale={locale} preferredUrl={preferredBrowserUrl} taskScopeId={screenChatId}
            initialTabId={browserChoice?.presentationId === presentedBrowser?.id ? browserChoice?.viewId : undefined}
            onTabSelected={rememberBrowserTab}
            presentation={presentedBrowser} headerHost={browserHeaderHost} onActivate={() => selectRailView("browser")} onDismiss={() => closeRailTab("browser")}
            newTabRequest={browserNewTabRequest > browserNewTabConsumedRef.current ? browserNewTabRequest : 0}
            newTabUrl={browserNewTabUrl}
            onNewTabRequestConsumed={(request) => { browserNewTabConsumedRef.current = request; }} />
            : <p className={styles.artifactEmpty}>{locale === "ko" ? "작업이 연결되면 브라우저를 열 수 있습니다." : "The browser becomes available when this conversation is bound to a task."}</p>}
        </div>}
      </div>
      </div>
    </aside>
  );
}

function SourceRow({ source }: { source: OneActivitySource }) {
  return <a className={styles.artifactRuntimeRow} href={source.url} target="_blank" rel="noreferrer" title={source.url}>
    <IconFileUp size={13} /><span>{source.title ?? source.label}</span><small>{source.status === "completed" ? <IconCheck size={12} /> : null}</small>
  </a>;
}
