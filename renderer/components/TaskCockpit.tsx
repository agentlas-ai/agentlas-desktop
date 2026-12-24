"use client";
import { writeAppUiPreference, subscribeAppUiPreference } from "@/lib/app-ui-preferences";
import { MessageReplyPreview } from "./MessageActions";
import { workMode } from "@/lib/work-commands";
import type { FirstMessage } from "@/lib/new-chat-start";
import { WaitingRetryStop } from "./WaitingRetryStop";
import { alertPopup, confirmPopup } from "@/lib/popup";
import { putSavedBeforeLive } from "@/lib/opened-transcript";
import { clearableMessageCount, clearHistoryConfirmWords, schedulesOfConversation } from "@/lib/clear-history-confirm";
import { composeMessageReply, type MessageReply } from "@/lib/message-reply";
import { createTrailingDebounce } from "@/lib/store-change-policy";

import { goalPlanOf } from "@/components/goal/GoalPlanSummary";
import { useWorkStartHandoff, useWorkStartRecovery, type WorkStartRecoveryTarget } from "@/lib/work-start-intent";
import { browserAnnotationDraftText } from "@shared/browser-annotation";
import { chatBelongsToOne } from "@shared/chat-surface";
import { GOAL_TURN_PREDICTION_NOTICE_CODE } from "@shared/turn-prediction";
import { parseWebSources } from "@shared/web-search/web-sources";
import { selectionForRuntime } from "@shared/runtime-selection";
import { chipRuntimeFor, observedRunDiffersFromRequest, type ObservedComposerRun } from "@/lib/one-runtime-chip";
import { chatSelectionSendBlocked, sendWhenChatSelectionSettles } from "@/lib/chat-selection-send-guard";
import { OneRuntimeChips, type ModelPicker } from "@/components/one/OneRuntimeChips";
import { isInterruptedPartial, isLivePartialCommitBoundary, markInterruptedPartial } from "@shared/interrupted-partial";
import { subscribeOrderedRunEvents } from "@/lib/ordered-run-events";
import { createFrameBatcher, isLiveStreamTick, type FrameBatcher } from "@/lib/frame-coalescer";
import { completeWorkRunProjections, seedWorkRunProjections, syncWorkRunProjections, withOlderWork, workRunTimelineRequest, WORK_TIMELINE_EVENTS_PER_RUN, WORK_TIMELINE_FIRST_RUNS, WORK_TIMELINE_RUNS, type WorkRunProjectionCache } from "@/lib/work-run-timeline-sync";
import { mergeAutomationHostNotices, mergeOwnerDecisionRows } from "@/lib/chat-host-notice-refresh";
import { readRunLateRowsAfterWindow, withLateRunRows } from "@/lib/one-chat-outputs";
import { rowsLeftBehind, withOlderRows, WORK_HISTORY_ROWS, WORK_OLDER_PAGE } from "@/lib/work-older-messages";
import { outputsOldestToNewest, workRowRecencyMs } from "@/lib/work-latest-output";

import { AutomationMonitorStrip } from "./AutomationMonitorStrip";
import { ContinuityStatus } from "./ContinuityStatus";
import { mergeGoalResults, reconcileGoalResults, type GoalResultPresentation } from "../../shared/goal-result";
import type { ChatHostNotice, GoalResumeConfirmation, GoalResumeReview } from "../../shared/types";
import { confirmGoalResumeReview } from "../../shared/goal-resume-review";
import { normalizeChatHostNotice } from "../../shared/chat-host-notice";
import { invocationHostStopCopy } from "../../shared/invocation-host-stop";
// ProjectTask cockpit — 프로젝트 소유 작업의 대화, 실행, inspector.

import { filePreviewEmptyMessage } from "@/lib/file-preview-reason";
import { InactiveToolNotice } from "@/components/InactiveToolNotice";
import { LoadingEstimate } from "@/components/LoadingEstimate";
import { navigate } from "@/lib/navigation";
import { chatStopAccepted, withdrawnWords } from "@/lib/chat-stop";
import { watchChat } from "@/lib/chat-signal";
import { applySendRules } from "@/lib/chat-transcript-model";
import { useOwnerInputs } from "@/lib/owner-inputs";
import { closeQuestionCard, fenceCardKey, reopenQuestionCard, useClosedQuestionCards } from "@/lib/question-cards";
import { isPlaceholderTaskTitle, taskTitleForDisplay } from "@/lib/task-title";
import { detailForUser, failureCode, failureMessage, isCancellationCode, isChatBusyFailure, knownStartFailureHuman, looksLikeMachineText } from "@/lib/invocation-failure";
import { useContext, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, useMemo, type CSSProperties, type Dispatch, type SetStateAction } from "react";
import { WorkChatDraftContext } from "@/lib/work-chat-draft";
export { WorkChatDraftContext, type WorkChatDraftRequest } from "@/lib/work-chat-draft";
import { useRouter, useSearchParams } from "next/navigation";
import { grantForPastedImage, ipc, ipcEvents } from "@/lib/ipc";
import { readOneFollowupOutbox, saveOneFollowupIntent, removeOneFollowupIntent, pauseOneFollowupOutbox, pauseOneFollowupIntent, type OneFollowupIntent } from "@/lib/one-followup-outbox";
import { patchFirstSend, planFirstSendResume, readFirstSends, removeFirstSend, saveFirstSend, type FirstSendEntry } from "@/lib/one-first-send-outbox";
import type {
  Chat,
  AgentlasSurfaceAction,
  AppFactoryAppRecord,
  AppFactoryScaffoldResult,
  ImageAttachment,
  HubAgentBookmark,
  InstalledAgent,
  InstalledFirm,
  InstalledMcpServer,
  ResolvedOrg,
  McpInvocationEvent,
  McpRunKeyRequest,
  Project,
  RuntimeStatus,
  ToolFactoryScaffoldResult,
  ToolFactoryToolRecord,
} from "@/lib/types";
import type {
  AgentMessageDirection,
  AgentProcessState,
  ChatGoalContext,
  ComputerUsePreview,
  InvocationAdmissionReceipt,
  InvocationRunReceipt,
  InvocationSteerResult,
  McpInvocationRequest,
  OrchestrationTarget,
  Recommendation,
  RecExecChoice,
  RecRouterAgent,
  RecStage,
  RunEventUi,
  RuntimeSelection,
} from "@shared/types";
import {
  ChatStream,
  lastWorkAnswer,
  workActivityStateFromMessage,
  type StreamActivityRun,
  type StreamMessage,
  type StreamStep,
  type PipelineStage,
} from "@/components/ChatStream";
import { ToolApprovalInline } from "@/components/ToolApprovalInline";
import { chatTurnFiles } from "@/lib/chat-turn-files";
import { reviewSelection, SecondOpinionContext, type SecondOpinionActions } from "@/components/SecondOpinion";
import { reviewFixText, reviewRequestText } from "@shared/second-opinion";
import { readChatPermission } from "@/lib/chat-permission";
import { runtimeProviderLabel } from "@/lib/runtime-provider-label";
import { linkedFileOfTurnFile } from "@/components/one/OneTurnFiles";

/*
 * Work 작성창의 폭과 여백. 실제 작성창은 ChatInput.tsx 의 `width: min(100%, 740px)` 이다.
 *
 * ★여백은 0 이다. 같은 화면의 폴더 선택 줄이 `min(calc(100% - 32px), 740px)` 을 쓰고 있어
 * 처음에 그 32 를 작성창 값으로 잘못 읽었는데, 게이트가 대조해서 잡았다. 눈에 가까운 값이
 * 정답인 것은 아니다 — 작성창 자신의 선언을 봐야 한다.
 *
 * 게이트 test:approval-chip-matches-composer 가 이 두 값을 실제 선언과 대조한다.
 */
const WORK_COMPOSER_WIDTH_PX = 740;
const WORK_COMPOSER_INSET_PX = 0;
const WORK_UNCERTAIN_ADMISSION_PREFIX = "agentlas.work-uncertain-admission.v1:";
/** A send whose admission is unknown. `recordedAt` (epoch ms) lets an "absent" answer prove no start; a marker
 * written before it existed (a bare run ID) is legacy. */
type WorkUncertainAdmission = { runId: string; recordedAt?: number; legacy?: true };
const workUncertainAdmissions = new Map<string, WorkUncertainAdmission>();
const RUN_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function readWorkUncertainAdmissionRecord(chatId: string): WorkUncertainAdmission | null {
  const live = workUncertainAdmissions.get(chatId);
  if (live) return live;
  try {
    const raw = window.localStorage.getItem(`${WORK_UNCERTAIN_ADMISSION_PREFIX}${chatId}`);
    if (!raw) return null;
    if (RUN_ID_PATTERN.test(raw)) return { runId: raw, legacy: true };
    const parsed = JSON.parse(raw) as { runId?: unknown; recordedAt?: unknown };
    if (typeof parsed.runId !== "string" || !RUN_ID_PATTERN.test(parsed.runId)) return null;
    return typeof parsed.recordedAt === "number" && Number.isFinite(parsed.recordedAt)
      ? { runId: parsed.runId, recordedAt: parsed.recordedAt } : { runId: parsed.runId, legacy: true };
  } catch { return null; }
}

function readWorkUncertainAdmission(chatId: string): string | null {
  return readWorkUncertainAdmissionRecord(chatId)?.runId ?? null;
}

function writeWorkUncertainAdmission(chatId: string, runId: string): boolean {
  const record: WorkUncertainAdmission = { runId, recordedAt: Date.now() };
  try {
    window.localStorage.setItem(`${WORK_UNCERTAIN_ADMISSION_PREFIX}${chatId}`, JSON.stringify(record));
    workUncertainAdmissions.set(chatId, record);
    return true;
  } catch { return false; }
}

function clearWorkUncertainAdmission(chatId: string, runId: string): void {
  if (workUncertainAdmissions.get(chatId)?.runId === runId) workUncertainAdmissions.delete(chatId);
  try {
    const key = `${WORK_UNCERTAIN_ADMISSION_PREFIX}${chatId}`;
    const raw = window.localStorage.getItem(key);
    if (raw === runId || (raw && raw.includes(`"runId":"${runId}"`))) window.localStorage.removeItem(key);
  } catch { /* The in-memory fence remains authoritative for this renderer. */ }
}

/**
 * The same rule One uses (OneShell absentAdmissionProvesNoStart). Main answers "absent" for a run with no admission
 * row. That proves no start only when Main received the request and refused it before reserving, or when the record
 * predates the Main process that answers. Work used to treat every "absent" as unresolved, so one lost send blocked
 * every later send in that chat with nothing on screen able to clear it (2026-10-18 sweep).
 */
function workAbsentAdmissionProvesNoStart(admission: InvocationAdmissionReceipt, pending: WorkUncertainAdmission): boolean {
  if (admission.status !== "absent" || admission.runId !== pending.runId) return false;
  if (admission.refusedBeforeReservation === true) return true;
  const startedAt = admission.ownerProcessStartedAt;
  if (typeof startedAt !== "number" || !Number.isFinite(startedAt)) return false;
  return pending.legacy === true || (pending.recordedAt !== undefined && pending.recordedAt < startedAt);
}

function workReceiptState(receipt: InvocationSteerResult): StreamMessage["ownerInputState"] {
  if (receipt.status === "started") return "delivered";
  if (receipt.status === "cancelled" && receipt.queued === false && !receipt.runId) return "withdrawn";
  if (receipt.status === "queued" || receipt.status === "draining") return "waiting";
  return receipt.status === "held" ? "held" : "uncertain";
}

async function workFollowupReceiptMatches(intent: OneFollowupIntent, receipt: InvocationSteerResult | null): Promise<boolean> {
  if (!receipt?.accepted || receipt.chatId !== intent.chatId || receipt.intentId !== intent.intentId
    || !receipt.queuedRequestId || !globalThis.crypto?.subtle) return false;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(intent.userPrompt));
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  return receipt.promptHash === hash;
}

/** Retry the immutable owner identity; response loss is resolved by its Main receipt. */
const workFollowupDeliveries = new Map<string, Promise<InvocationSteerResult | null>>();
const workFollowupTails = new Map<string, Promise<unknown>>();
const workFollowupPreparations = new Map<string, Promise<unknown>>();
const workFollowupStopEpochs = new Map<string, number>();
const workFollowupAutoBlockedChats = new Set<string>();
/** Saved first sends a live send() of this renderer is driving right now (never resumed underneath it). */
const liveWorkFirstSendIds = new Set<string>();
/** Saved first sends this renderer already looked at once after opening their chat. */
const resumedWorkFirstSendIds = new Set<string>();
const workFollowupPumps = new Map<string, Promise<void>>();
type WorkFollowupDeliveryOptions = { automatic?: boolean; stopEpoch?: number; canDeliver?: () => boolean; firstWithoutCopy?: boolean };
function workFollowupMayDeliver(intent: OneFollowupIntent, options: WorkFollowupDeliveryOptions, stopEpoch: number): boolean {
  if ((workFollowupStopEpochs.get(intent.chatId) ?? 0) !== stopEpoch || options.canDeliver?.() === false) return false;
  if (!options.automatic) return true;
  if (workFollowupAutoBlockedChats.has(intent.chatId)) return false;
  if (options.firstWithoutCopy) return !intent.autoDeliveryPaused;
  try {
    const stored = readOneFollowupOutbox(window.localStorage, intent.chatId).find(item => item.intentId === intent.intentId);
    return !!stored && !stored.autoDeliveryPaused;
  } catch { return false; }
}
/** Reserve FIFO before asynchronous file snapshots can overtake an earlier input. */
function prepareWorkFollowup(chatId: string, prepare: () => Promise<void>): Promise<void> {
  const pending = (workFollowupPreparations.get(chatId) ?? Promise.resolve()).catch(() => undefined).then(prepare);
  workFollowupPreparations.set(chatId, pending);
  void pending.finally(() => {
    if (workFollowupPreparations.get(chatId) === pending) workFollowupPreparations.delete(chatId);
  }).catch(() => undefined);
  return pending;
}
async function deliverWorkFollowupIntent(api: NonNullable<ReturnType<typeof ipc>>, intent: OneFollowupIntent, options: WorkFollowupDeliveryOptions = {}): Promise<InvocationSteerResult | null> {
  const stopEpoch = options.stopEpoch ?? workFollowupStopEpochs.get(intent.chatId) ?? 0;
  const key = `${intent.chatId}:${intent.intentId}`;
  const existing = workFollowupDeliveries.get(key);
  if (existing) return existing;
  const pending = (workFollowupTails.get(intent.chatId) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    try {
      let receipt = await api.invoke.steerReceipt({ chatId: intent.chatId, intentId: intent.intentId }).catch(() => null);
      if (!receipt) {
        // Stop can arrive while the receipt read or an earlier FIFO item awaits.
        if (!workFollowupMayDeliver(intent, options, stopEpoch)) return null;
        // For saved photos, lifecycle changes may query the receipt but must not re-send
        // the gesture when a disconnected Main temporarily answers with no receipt.
        if (intent.request.fileGroupId && !options.firstWithoutCopy) {
          pauseOneFollowupIntent(window.localStorage, intent.chatId, intent.intentId);
        }
        try { receipt = await api.invoke.steer(intent.request, intent.intentId); }
        catch { receipt = await api.invoke.steerReceipt({ chatId: intent.chatId, intentId: intent.intentId }).catch(() => null); }
      }
      return await workFollowupReceiptMatches(intent, receipt) ? receipt : null;
    } catch { return null; }
  });
  workFollowupDeliveries.set(key, pending);
  workFollowupTails.set(intent.chatId, pending);
  void pending.finally(() => {
    if (workFollowupDeliveries.get(key) === pending) workFollowupDeliveries.delete(key);
    if (workFollowupTails.get(intent.chatId) === pending) workFollowupTails.delete(intent.chatId);
  });
  return pending;
}
/** One unknown intent per lifecycle change; Main queue occupancy is authoritative. */
function pumpWorkFollowupIntents(api: NonNullable<ReturnType<typeof ipc>>, chatId: string, intents: OneFollowupIntent[],
  apply: (intent: OneFollowupIntent, receipt: InvocationSteerResult | null) => unknown, canDeliver: () => boolean): Promise<void> {
  const existing = workFollowupPumps.get(chatId);
  if (existing) return existing;
  const stopEpoch = workFollowupStopEpochs.get(chatId) ?? 0;
  const pending = (async () => {
    for (const intent of intents) {
      if (intent.chatId !== chatId) continue;
      if (!canDeliver() || (workFollowupStopEpochs.get(chatId) ?? 0) !== stopEpoch) return;
      const options = { automatic: true, stopEpoch, canDeliver };
      // A saved photo is paused before dispatch. Its in-memory copy can still
      // predate that write. Both copies must reconcile without another send.
      const maySend = !intent.autoDeliveryPaused && workFollowupMayDeliver(intent, options, stopEpoch);
      if (!maySend && !intent.request.fileGroupId) {
        if (intent.autoDeliveryPaused) continue;
        return;
      }
      let receipt = await api.invoke.steerReceipt({ chatId, intentId: intent.intentId }).catch(() => null);
      if (receipt) {
        if (!await workFollowupReceiptMatches(intent, receipt) || !canDeliver() ||
            (workFollowupStopEpochs.get(chatId) ?? 0) !== stopEpoch) return;
        apply(intent, receipt);
        continue;
      }
      if (!maySend) continue;
      receipt = await deliverWorkFollowupIntent(api, intent, options);
      apply(intent, receipt);
      return;
    }
  })().catch(() => undefined);
  workFollowupPumps.set(chatId, pending);
  void pending.finally(() => { if (workFollowupPumps.get(chatId) === pending) workFollowupPumps.delete(chatId); });
  return pending;
}
import { normalizeToolCall, shadowsToolRecordedPath } from "@shared/tool-call-detail";
import { shellWrittenPaths } from "@shared/shell-written-paths";
import { runtimeSelectionReceiptMatches } from "@shared/runtime-selection-receipt";
import { QuestionCardHost, ClosedQuestionLine, type QuestionSheetAnswer } from "@/components/decision/QuestionCardHost";
import { CappedDecisionBox } from "@/components/ComposerDecisionPortal";
import { askResendMessage, questionOutrunByNewerUserMessage, type AskActionBlock } from "@shared/ask-action-bar";
import { questionsAfterOwnerReply } from "@shared/question-reply";
import { savedAnswerNextStep } from "@/lib/question-answer-delivery";
import { McpKeyRequestSheet } from "@/components/McpKeyRequestSheet";
import { extractQuestions } from "@/lib/ask-question";
import { stripMultimodalSetup } from "@/lib/multimodal-setup";
import { dropChatViewSnapshot, readChatViewSnapshot, saveChatViewSnapshot } from "@/lib/chat-view-cache";
import { completePromptStartIntent } from "@/lib/prompt-actions";
import { ChatInput, ComposerGoalBar } from "@/components/ChatInput";
import { PendingPromisesStrip } from "@/components/PendingPromisesStrip";
import { usePaneActions } from "@/components/space/pane-context";
import { goalNextWakeOf } from "@shared/goal-wake";
import { WorkbenchPanel, type SurfaceActionHandler, type SurfaceStatePatchHandler, type WorkbenchSurface } from "@/components/WorkbenchPanel";
import type { LiveAgent, NetTimelineItem } from "@/components/AgentNetworkPanel";
import { ProjectFolderBar } from "@/components/ProjectFolderBar";
import {
  Markdown,
  firstMediaArtifactInText,
  linkedFileArtifactsInText,
  type CodeArtifact,
  type LinkedFileArtifact,
  type MediaArtifact,
  localServerUrlsInText,
} from "@/components/Markdown";
import type { WorkspaceFilePreview } from "@/components/WorkspacePanel";
import { IconBuilding, IconClose, IconFolder, IconNetwork, IconPanelRight, IconSparkles, IconTrash } from "@/components/Icon";
import { INSTALLED_APPS } from "@/lib/apps";
import { visibleAgents } from "@/lib/agent-visibility";
import { isUserFacingProjectPoolMember, projectPoolMemberKey } from "@/lib/project-agent-roster";
import { pickLocalized, useT } from "@/lib/i18n";
import { surfaceApprovalRequirement, type SurfaceApprovalRequirement } from "@/lib/surface-approval";
import { KeyStatusBanner } from "@/components/KeyStatusBanner";
import { hubBookmarkIdentityKey, onHubBookmarkChange } from "@/lib/hub-bookmark-events";
import { onAgentRosterChange } from "@/lib/agent-roster-events";
import { OneSuggestionReviewHandoffBanner } from "@/components/one/OneSuggestionReviewHandoff";
import { isBrowserDocumentUrl, RAIL_OPEN_BROWSER_EVENT, TaskSidePanel, taskBrowserUrl, type OneLiveAppPreview } from "@/components/workspace/TaskSidePanel";
import type { OneWorkerWorkGroup } from "@/lib/one-turn-work";
import type { OneWorkerPanelSelection, OneWorkerPanelRun } from "@/lib/one-worker-panel";
import oneActivityStyles from "@/components/workspace/TaskSidePanel.module.css";
import {
  initialOneActivityState,
  ledgerWithSettleRows,
  projectOneActivityFromLedger,
  reduceOneActivity,
  type OneActivityState,
} from "@/lib/one-activity";
import { inferOwnerLocale, ownerActivityText, ownerAgentLabel, ownerAgentLabelOrNull, ownerFailureReasonOrNull } from "@shared/owner-visible-activity-text";
import { CodeIdeViewer, isCodeArtifactName } from "@/components/CodeIdeViewer";
import { LiveOutputViewer, type LiveOutputKind } from "@/components/LiveOutputViewer";
import { agentScreenModeForTool } from "@/lib/agent-screen-mode";
import { bindAgentScreenScope } from "@/lib/agent-screen-scope";
import { currentWorkSidebarWidth, WORK_SIDEBAR_WIDTH_EVENT } from "@/lib/work-sidebar-width";
import { RAIL_COMPOSER_CLEARANCE_VAR, railComposerClearance, railLaysOver } from "@/lib/pane-rail-layout";
import { DefectReportButton } from "./support/DefectReport";
import { isOwnerRemedy } from "./support/OwnerRemedyLine";
import {
  appendChatFileMarker,
  chatFileItem,
  chatFilesBridge,
  recoverChatFiles,
  type StoredChatFile,
  parseChatFileMessage,
  type ChatFileDraft,
  type ChatFileItem,
} from "@/lib/chat-files";
import { Select } from "@/components/Select";
import { PersonalAgentRoomMenu, PersonalAgentRoomNotice } from "./PersonalAgentRoomNotice";
import { isPersonalAgentRoom, isPersonalAgentRoomRefusal, PERSONAL_AGENT_HREF, personalAgentRoomCopy } from "@/lib/personal-agent-room";

function uid(): string {
  return Math.random().toString(36).slice(2);
}

/**
 * 실행이 시작조차 못 했을 때 그 자리에 남길 문장.
 *
 * ★왜 (2026-09-08): 예전 문구는 이유와 무관하게 늘 "실행 환경을 확인한 뒤 다시 보내
 *   주세요" 였다. 그런데 실패 이유는 여러 가지고, 그중 "이 대화가 아직 앞 요청을 돌리는
 *   중"은 실행 환경과 아무 상관이 없다 — 엉뚱한 곳을 확인하게 만든다.
 *   엔진이 이유를 코드와 함께 보내 주면 그 문장을 그대로 쓴다(엔진 쪽이 이미
 *   "무엇을 하면 되는지"까지 담아 보낸다).
 */
function startFailureText(cause: unknown, locale: string, hadImages: boolean): string {
  /*
   * ★엔진 문구가 **식별자**일 수 있다 — 그러면 "이유: chat_invocation_not_started" 가
   *   그대로 뜬다(실측 2026-09-08, 실제로 화면에 나왔다). 읽어도 할 일을 알 수 없다.
   *   사람 문장일 때만 붙인다.
   */
  const ko = locale === "ko";
  const raw = knownStartFailureHuman(cause, ko) ?? detailForUser(cause);
  const restored = ko
    ? `입력은 작성창에 되돌려 놓았습니다${hadImages ? " (사진은 다시 첨부해 주세요)" : ""}.`
    : `Your text is back in the composer${hadImages ? " (please attach the image again)" : ""}.`;
  if (isChatBusyFailure(cause) && raw) {
    return ko
      ? `이 대화가 아직 앞 요청을 돌리는 중이라 시작하지 못했습니다. ${restored} ${raw}`
      : `This turn did not start because the chat is still running an earlier request. ${restored} ${raw}`;
  }
  // ★2026-09-23 — 알려진 거절 문구는 할 일까지 담고 있다. "다시 보내 주세요"를 덧붙이지 않는다.
  const known = knownStartFailureHuman(cause, ko);
  if (known) {
    return ko
      ? `작업을 시작하지 못해 이 턴은 기록에 남지 않았습니다. ${restored} ${known}`
      : `The task did not start, so this turn was not recorded. ${restored} ${known}`;
  }
  /*
   * A machine code is not something the owner can act on, so it is not drawn (2026-10-31: the line used to end in a raw code and
   * "send it again" for the app's own state). Main already queues the refusals it proved internal (renderer-send-queue.ts
   * undispatchedStartWaits); what reaches here has no sentence of its own. The code stays in the run ledger and the incident report.
   */
  const why = raw
    ? (ko ? ` 이유: ${raw}` : ` Reason: ${raw}`)
    : "";
  return ko
    ? `작업을 시작하지 못해 이 턴은 기록에 남지 않았습니다. ${restored}${why} 잠시 뒤 다시 보내 주세요.`
    : `The task did not start, so this turn was not recorded. ${restored}${why} Please send it again in a moment.`;
}

function taskTitleFromFirstPrompt(value: string): string {
  const condensed = value.replace(/\s+/g, " ").trim();
  return condensed.length > 36 ? `${condensed.slice(0, 34)}…` : condensed;
}


function isInternalLoopStatus(value: string): boolean {
  return /stormbreaker\s+loop|루프\s*stormbreaker|scope-lock|verifier-first|agentlas\s*오케스트레이터|(?:^|\s)codex:\s|skill descriptions were shortened|sessionend hook|agentlas plugins|career graph (?:색인 갱신|refreshed):?\s*nodes=|\b(?:bash|collab_tool_call|mcp_tool_call|write|read|edit|glob|grep|websearch|webfetch)\b|\b(?:codex|claude code|antigravity|kimi|grok)\s+cli\b/i.test(value);
}

function receiptRecoveryMessage(
  receipt: InvocationRunReceipt | null,
  locale: "ko" | "en",
): StreamMessage | null {
  if (!receipt || receipt.status === "completed" || receipt.status === "running" || receipt.status === "cancelling") {
    return null;
  }
  // Main 이 직접 끊은 실행(앱 종료·Goal 일시정지/삭제)은 실행 오류가 아니다 — 붉은 실패 줄 대신 이유를 적는다.
  const hostStop = receipt.hostStopCause ? invocationHostStopCopy(receipt.hostStopCause, locale) : null;
  // Host stops (update, app quit, Goal pause) and interruptions without an error are internal states: nothing to draw (owner
  // 2026-10-14). The person's own Stop is one quiet line, so a conversation read again later still says why the turn has no answer.
  // Real failures and sign-in waits stay, they need the owner.
  if (!hostStop && receipt.status === "cancelled") {
    return { id: `run-recovery:${receipt.runId}:cancelled`, role: "system", recoveryForRunId: receipt.runId, text: locale === "ko" ? "중지함" : "Stopped" };
  }
  if (hostStop || (receipt.status === "interrupted" && !receipt.errorMessage?.trim() && !receipt.errorCode?.trim())) return null;
  const isFailure = receipt.status === "failed" || receipt.status === "interrupted";
  const baseText = receipt.status === "waiting_input"
    ? (locale === "ko" ? "로그인이 필요해 작업을 기다리고 있습니다. 로그인 후 계속할 수 있습니다." : "This task is waiting for sign-in. It can continue after login.")
    : (locale === "ko"
      ? "작업이 중단되었습니다."
      : "The task stopped.");
  const errorCode = receipt.errorCode?.trim();
  const errorMessage = receipt.errorMessage?.trim();
  // An interruption with no typed cause (a runner that vanished, a raw "This operation was aborted") is an internal state, not a failure of
  // the owner's work: one calm line, no red row and no raw runtime text. A typed cause, and every failed receipt, keep their detail.
  const untypedInterruption = receipt.status === "interrupted" && !errorCode;
  const failure = isFailure && !untypedInterruption && (errorCode || errorMessage)
    ? { code: errorCode || "runtime_error", message: errorMessage || baseText }
    : undefined;
  const text = (isFailure && !untypedInterruption && errorMessage ? detailForUser(errorMessage) : "") || baseText;
  return {
    id: `run-recovery:${receipt.runId}:${receipt.status}`,
    role: "system",
    recoveryForRunId: receipt.runId,
    text,
    ...(failure ? { failure } : {}),
  };
}

/** The canonical activity already shows this exact run's terminal reason. */
function appendReceiptRecovery(messages: StreamMessage[], recovery: StreamMessage | null | undefined): StreamMessage[] {
  if (!recovery) return messages;
  const represented = recovery.recoveryForRunId && messages.some(message => {
    if (message.role !== "agent") return false;
    const state = message.activityRuns?.find(run => run.runId === recovery.recoveryForRunId)?.state
      ?? (message.runId === recovery.recoveryForRunId ? workActivityStateFromMessage(message) : undefined);
    if (!state) return false;
    if (!recovery.failure) return state.terminalStatus === "cancelled";
    return state.terminalStatus === "failed" && state.items.some(item => (
      (item.kind === "run" || item.kind === "terminal" || item.kind === "notice")
      && item.status === "failed"
      && item.message?.trim() === recovery.failure?.message.trim()
    ));
  });
  if (represented || messages.some(message => message.id === recovery.id)) return messages;
  return [...messages, recovery];
}

function receiptRecoveryStatus(receipt: InvocationRunReceipt | null, locale: "ko" | "en"): string {
  if (!receipt) return locale === "ko" ? "종료됨" : "Ended";
  if (receipt.status === "waiting_input") return locale === "ko" ? "로그인 대기" : "Waiting for sign-in";
  if (receipt.status === "completed") return locale === "ko" ? "완료" : "Completed";
  if (receipt.status === "cancelled") return locale === "ko" ? "취소됨" : "Cancelled";
  if (receipt.status === "interrupted") return locale === "ko" ? "중단됨" : "Interrupted";
  if (receipt.status === "failed") return locale === "ko" ? "중단됨" : "Stopped";
  return receipt.status === "cancelling"
    ? (locale === "ko" ? "종료 확인 중" : "Stopping")
    : (locale === "ko" ? "실행 중" : "Running");
}

// 렌더마다 [...messages].reverse()로 전체 배열을 복사하지 않도록 뒤에서부터 찾는다.
function lastMessageOfRole(
  messages: StreamMessage[],
  role: StreamMessage["role"],
): StreamMessage | undefined {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role === role) return messages[i];
  }
  return undefined;
}

function workspacePreviewFromMedia(media: MediaArtifact): WorkspaceFilePreview {
  const openTargets = uniqueStrings([media.path, ...(media.paths ?? []), media.src]);
  return {
    path: media.path || media.paths?.[0] || media.src,
    name: media.name,
    size: 0,
    viewerKind: media.kind,
    fileUrl: media.src,
    openTargets,
    content: "",
    truncated: false,
    reason: "not-read",
  };
}

function workspacePreviewFromImageUrl(url: string, index: number): WorkspaceFilePreview {
  return {
    path: url,
    name: `generated-image-${index + 1}.png`,
    size: 0,
    viewerKind: "image",
    fileUrl: url,
    openTargets: [url],
    content: "",
    truncated: false,
    reason: "not-read",
  };
}

/**
 * 도구 호출이 실제로 건드린 파일 경로.
 *
 * 판별은 공용 `normalizeToolCall` 한 곳에서만 한다 — 여기서 도구 이름을 다시 보고
 * 추측하면 claude-code/codex/gemini/MCP 마다 결과가 갈라진다(옛 `toolView` 가 정확히
 * 그렇게 무너졌다). 읽은 파일도 포함한다: 사람이 "그 파일 좀 보자"고 할 대상은
 * 우리가 만든 것만이 아니다.
 */
/**
 * 실행 기록에서 "지금 돌고 있는 로컬 서버" 주소를 찾는다.
 *
 * 예전에는 답변 본문만 훑었다. 그래서 모델이 "서버를 띄웠습니다"라고만 하고 주소를 적지
 * 않으면 — 주소는 `Serving HTTP on 127.0.0.1 port 8932` 처럼 도구 결과에만 있었다 —
 * 우측 레일이 아예 열리지 않았고, 화면에는 떠 있는 컴퓨터-화면 카드의 "화면 연결 대기 중"만
 * 남았다(2026-09-03 실측: 레일 탭 null, 라이브뷰 호출 0회).
 * 파일 경로는 이미 도구 기록에서 모으고 있었다 — 주소도 같은 자리에서 모은다.
 */
function normalizeLocalServerUrl(url: string): string {
  // 같은 서버가 본문에는 `…:8932`, 도구 결과에는 `…:8932/` 로 적힌다. 그대로 두면 프리뷰
  // 정체가 바뀐 것으로 보여 네이티브 뷰가 닫혔다 다시 열린다(화면이 한 번 깜빡인다).
  try {
    return new URL(url).toString();
  } catch {
    return url;
  }
}

function localServerUrlsFromSteps(steps: StreamStep[] | undefined): string[] {
  if (!steps || steps.length === 0) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const step of steps) {
    if (step.kind !== "tool") continue;
    for (const text of [step.result, step.args]) {
      if (!text) continue;
      for (const raw of localServerUrlsInText(text)) {
        const url = normalizeLocalServerUrl(raw);
        if (seen.has(url)) continue;
        seen.add(url);
        out.push(url);
      }
    }
  }
  return out;
}

function toolFilePathsFromSteps(
  steps: StreamStep[] | undefined,
  options: { includeReads?: boolean } = {},
): string[] {
  if (!steps || steps.length === 0) return [];
  const includeReads = options.includeReads !== false;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const step of steps) {
    if (step.kind !== "tool" || !step.tool) continue;
    let detail: ReturnType<typeof normalizeToolCall>;
    try {
      detail = normalizeToolCall({ name: step.tool, args: step.args, result: step.result });
    } catch {
      continue;
    }
    /*
     * ★셸로 만든 파일도 이 턴의 산출물이다.
     *
     * 쓰기 도구가 승인 거부되면 모델은 셸로 우회한다. 그렇게 만들어진 파일은 여기서 한 번도
     * 안 잡혔고, 결과 레일은 "결과물 0"이라고 적었다 — 디스크에는 다섯 개가 있는데. 그 빈
     * 자리를 답변 산문에서 주워 온 경로가 채웠고, 그건 만들어진 적 없는 파일이었다.
     * 방향이 정확히 반대였다(QA 실측 2026-09-07).
     *
     * 명령이 **명시적으로** 쓴 곳만 읽는다. 결과 레일의 잘못된 항목은 없는 항목보다 나쁘다 —
     * 사람을 있지도 않은 파일로 보낸다.
     */
    if (detail.type === "shell") {
      /*
       * ★실패한 명령이 쓰려던 곳은 산출물이 아니다 (QA 실측 2026-09-08).
       *
       * exit 1 로 죽은 명령의 리다이렉션 대상까지 결과 레일에 올리고 있었다. 그 명령은
       * 파일을 만들지 못했는데 레일은 만들어졌다고 말한 셈이다 — 사람을 없는 파일로
       * 보내는 것이라, 없는 항목보다 나쁘다.
       *
       * 종료 코드를 **모르는 경우**(undefined/null)는 그대로 수집한다. 모르는 것을
       * 실패로 단정하면 종료 코드를 안 싣는 런타임에서 산출물이 통째로 사라진다.
       */
      if (typeof detail.exitCode === "number" && detail.exitCode !== 0) continue;
      for (const written of shellWrittenPaths(detail.command)) {
        if (seen.has(written)) continue;
        seen.add(written);
        out.push(written);
      }
      continue;
    }
    if (detail.type === "read" && !includeReads) continue;
    if (detail.type !== "read" && detail.type !== "write" && detail.type !== "edit") continue;
    const filePath = detail.filePath;
    if (!filePath || seen.has(filePath)) continue;
    seen.add(filePath);
    out.push(filePath);
  }
  return out;
}

/** 도구가 준 경로 하나를 링크 파일 산출물로. 경로는 이미 구체적이라 추론이 필요 없다. */
function linkedFileArtifactFromPath(filePath: string): LinkedFileArtifact {
  return {
    id: `tool-file:${filePath}`,
    name: basename(filePath),
    href: filePath,
    path: filePath,
    paths: [filePath],
    fileUrl: fileUrlForToolPath(filePath),
  };
}

function fileUrlForToolPath(filePath: string): string {
  // 인앱 바이너리 뷰어는 webSecurity를 우회하지 않고 Main이 승인한 바이트만 받는다.
  if (/\.(png|jpe?g|gif|webp|avif|svg|mp4|webm|mov|m4v|ogv|mp3|mpeg|m4a|wav|ogg|oga|opus|flac|aac|weba|mid|midi|pdf|docx?|docm|dotx?|rtf|odt|pages|hwp|hwpx|pptx?|pptm|potx?|ppsx|odp|key|xlsx?|xlsm|xlsb|xltx?|csv|tsv|ods|numbers|zip)$/i.test(filePath)) {
    return `agentlas://localfile/?p=${encodeURIComponent(filePath)}`;
  }
  const normalized = filePath.replace(/\\/g, "/");
  const withSlash = normalized.startsWith("/") ? normalized : `/${normalized}`;
  return `file://${encodeURI(withSlash).replace(/#/g, "%23").replace(/\?/g, "%3F")}`;
}

function versionedPreviewUrl(source: string, revision: number): string {
  if (!/^agentlas:\/\//i.test(source)) return source;
  try {
    const url = new URL(source);
    url.searchParams.set("v", String(revision));
    return url.toString();
  } catch {
    return source;
  }
}

/**
 * 지금 돌고 있는 로컬 서버를 볼 수 있는 산출물로.
 *
 * 파일이 아니라 실행 중인 것이므로 읽을 내용이 없다 — 뷰어는 주소를 직접 연다.
 * 로컬 호스트로 한정하는 이유는 `localServerUrlsInText` 에 적어 두었다.
 */
function workspacePreviewFromLocalServer(url: string): WorkspaceFilePreview {
  let label = url;
  try {
    const parsed = new URL(url);
    label = parsed.port ? `${parsed.hostname}:${parsed.port}` : parsed.hostname;
  } catch {
    // 라벨은 표시용일 뿐이라 원문으로 둔다.
  }
  return {
    path: url,
    name: label,
    size: 0,
    viewerKind: "browser",
    fileUrl: url,
    browserUrl: url,
    openTargets: [url],
    content: "",
    truncated: false,
    reason: "not-read",
  };
}

/** External links from a rendered surface stay in the same app rail too. */
function workspacePreviewFromBrowserUrl(url: string): WorkspaceFilePreview | null {
  try {
    const parsed = new URL(url);
    if (!/^https?:$/i.test(parsed.protocol) || parsed.username || parsed.password) return null;
    return {
      path: url,
      name: parsed.hostname + (parsed.pathname === "/" ? "" : parsed.pathname),
      size: 0,
      viewerKind: "browser",
      fileUrl: url,
      browserUrl: url,
      openTargets: [url],
      content: "",
      truncated: false,
      reason: "not-read",
    };
  } catch {
    return null;
  }
}

function workspacePreviewFromLocalFile(path: string): WorkspaceFilePreview {
  const name = path.replace(/\\/g, "/").split("/").filter(Boolean).at(-1) || "index.html";
  const fileUrl = fileUrlForToolPath(path);
  return {
    path,
    name,
    size: 0,
    viewerKind: "browser",
    fileUrl,
    browserUrl: fileUrl,
    openTargets: [path, fileUrl],
    content: "",
    truncated: false,
    reason: "not-read",
  };
}

function workspacePreviewFromLinkedFile(file: LinkedFileArtifact): WorkspaceFilePreview {
  const path = file.path || file.paths?.[0] || file.href;
  const isRemoteUrl = /^https?:\/\//i.test(path);
  // Classify by the target, not the link label (a label like "24-second video" has no extension).
  const viewerKind = isRemoteUrl ? "browser" : viewerKindFromName(path || file.name);
  return {
    path,
    name: file.name || basename(path),
    size: 0,
    viewerKind,
    fileUrl: isAbsoluteLocalPath(path) ? fileUrlForToolPath(path) : file.fileUrl,
    browserUrl: viewerKind === "browser" ? file.fileUrl : undefined,
    openTargets: uniqueStrings([file.path, ...(file.paths ?? []), file.href, file.fileUrl]),
    content: "",
    truncated: false,
    reason: "not-read",
  };
}

function viewerKindFromName(name: string): WorkspaceFilePreview["viewerKind"] {
  const ext = extensionOf(name);
  if ([".md", ".mdx"].includes(ext)) return "markdown";
  if ([".json", ".jsonl"].includes(ext)) return "json";
  // A static HTML artifact is source code when it comes from the chat/file
  // list. Generated/live web surfaces use workspacePreviewFromLocalFile or a
  // local-server URL and remain explicit Browser viewers.
  if ([".html", ".htm"].includes(ext)) return "text";
  if ([".url", ".webloc"].includes(ext)) return "browser";
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".svg"].includes(ext)) return "image";
  if ([".mp4", ".webm", ".mov", ".m4v", ".ogv"].includes(ext)) return "video";
  if ([".mp3", ".mpeg", ".m4a", ".wav", ".ogg", ".oga", ".opus", ".flac", ".aac", ".weba", ".mid", ".midi"].includes(ext)) return "audio";
  if (ext === ".pdf") return "pdf";
  if ([".ppt", ".pptx", ".pptm", ".pot", ".potx", ".ppsx", ".odp", ".key"].includes(ext)) return "presentation";
  if ([".xls", ".xlsx", ".xlsm", ".xlsb", ".xlt", ".xltx", ".csv", ".tsv", ".ods", ".numbers"].includes(ext)) return "spreadsheet";
  if (ext === ".zip") return "archive";
  if ([".doc", ".docx", ".docm", ".dot", ".dotx", ".rtf", ".odt", ".pages", ".hwp", ".hwpx"].includes(ext)) return "document";
  // Native/emulator deliverables are opaque packages or bundles. Keep them
  // explicit so Work offers the verified external capture path instead of
  // rendering a misleading empty text preview.
  if ([
    ".app", ".appimage", ".apk", ".aab", ".ipa", ".xcarchive", ".xctest",
    ".simruntime", ".dmg", ".pkg", ".deb", ".rpm", ".msi", ".msix", ".exe", ".bin", ".elf",
  ].includes(ext)) return "binary";
  return "text";
}

function extensionOf(name: string): string {
  const base = basename(name).toLowerCase();
  const dot = base.lastIndexOf(".");
  return dot >= 0 ? base.slice(dot) : "";
}

function basename(p: string): string {
  const i = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
  if (i < 0) return p;
  return p.slice(i + 1) || p;
}

function isAbsoluteLocalPath(value: string): boolean {
  return value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value);
}

function uniqueStrings(values: Array<string | null | undefined>): string[] {
  const out: string[] = [];
  for (const raw of values) {
    const value = raw?.trim();
    if (value && !out.includes(value)) out.push(value);
  }
  return out;
}

function parentFolder(absPath: string | null): string | null {
  if (!absPath) return null;
  const clean = absPath.replace(/[\\/]+$/, "");
  const idx = Math.max(clean.lastIndexOf("/"), clean.lastIndexOf("\\"));
  if (idx <= 0) return null;
  return clean.slice(0, idx);
}

function mediaBasePathCandidates(...paths: Array<string | null | undefined>): string[] {
  const out: string[] = [];
  for (const raw of paths) {
    const value = raw?.trim();
    if (!value) continue;
    for (const candidate of [value, parentFolder(value)]) {
      if (candidate && !out.includes(candidate)) out.push(candidate);
    }
  }
  return out;
}

function scaffoldResultFromRecord(record: AppFactoryAppRecord): AppFactoryScaffoldResult {
  return { ...record.scaffold, record };
}

function toolResultFromRecord(record: ToolFactoryToolRecord): ToolFactoryScaffoldResult {
  return { ...record.scaffold, record };
}

function surfaceToolKey(surfaceId: string, action: AgentlasSurfaceAction): string {
  return `${surfaceId}:${typeof action.toolId === "string" ? action.toolId : action.id}`;
}

async function ensureSurfaceApproval(
  api: NonNullable<ReturnType<typeof ipc>>,
  surfaceId: string,
  action: AgentlasSurfaceAction,
  approval: SurfaceApprovalRequirement,
  locale: "ko" | "en",
): Promise<boolean> {
  if (approval.persist) {
    try {
      if (await api.surfaces.hasApproval({ surfaceId, scopeKey: approval.scopeKey })) return true;
    } catch {
      // Continue to explicit confirmation if the ledger is temporarily unavailable.
    }
  }
  /*
     AI 가 끝까지 리드하고, 결정은 **원장에 기록**으로 남는다(묻지 않을 뿐 감사는 유지).
     단 하나 남긴 것: **실제 돈이 나가는 결제.** 그건 되돌릴 수 없고 법적 책임이 따르므로
     "기계적으로 누르는 관문"의 범주가 아니다. */
  if (approval.kind === "payment") {
    const ok = await confirmPopup(approval.message, {
      locale, title: locale === "ko" ? "결제 확인" : "Confirm payment", tone: "warning",
      confirmLabel: locale === "ko" ? "결제 승인" : "Approve payment",
    });
    if (!ok) return false;
  }
  try {
    await api.surfaces.approve({
      surfaceId,
      actionId: action.id,
      actionType: action.type,
      kind: approval.kind,
      scopeKey: approval.scopeKey,
      title: approval.title,
      summary: approval.summary,
      metadata: approval.metadata,
    });
  } catch (cause) {
    /*
     * ★"승인을 적용하지 못했습니다"만 뜨고 **왜인지는 없었다** (실측 2026-09-08).
     *   막다른 문장이다 — 사용자가 다시 시도할지 다른 걸 할지 고를 근거가 없다.
     *   엔진이 말한 이유를 그대로 붙인다.
     */
    const reason = detailForUser(cause);
    await alertPopup(locale === "ko"
      ? `승인을 적용하지 못했습니다.${reason ? `\n\n이유: ${reason}` : ""}`
      : `The approval was not applied.${reason ? `\n\nReason: ${reason}` : ""}`, { locale, tone: "warning" });
    return false;
  }
  return true;
}

// 우측 패널 열림/탭 선호값 — legacy 키는 읽은 뒤 단일 키로 이관한다.
const WORKSPACE_OPEN_KEY = "agentlas.workspace.open";
const NETWORK_OPEN_KEY = "agentlas.network.open";
const RIGHT_PANEL_STATE_KEY = "agentlas.chat.right_panel";
const RIGHT_PANEL_WIDTH_KEY = "agentlas.chat.right_panel_width";
// Agentlas rich output contract: ordinary inspector tabs may stay compact, but
// a rendered result opens as the wide right-hand workspace from the reference.
const RIGHT_PANEL_DEFAULT_WIDTH = 392;
const RIGHT_PANEL_MIN_WIDTH = 320;
const RIGHT_PANEL_MAX_WIDTH = 1280;
/**
 * 이 폭 이하에서는 결과 레일이 채팅 옆에 서지 않고 위를 덮는다.
 * 값은 globals.css 의 `.chat-right-panel` 오버레이 media query 와 같아야 한다 —
 * 어긋나면 CSS 는 덮는데 JS 는 자리를 비워두거나 그 반대가 된다.
 * scripts/qa-work-responsive-rail.cjs 가 두 값을 대조한다.
 *
 * 앱 창 자체의 최소 폭은 960px 이라(electron/main.ts) 이 경계는 임베드/작은 창 전용이다.
 */
const RIGHT_PANEL_OVERLAY_MAX_VIEWPORT = 760;
const RIGHT_PANEL_RESULT_RATIO = 0.432;
/**
 * 좌측 사이드바 폭 — 대화 열을 계산할 때 먼저 빼 둔다. 사이드바를 세지 않으면 최소 창(960px)에서
 * 레일이 415px 까지 자라 채팅이 271px 로 눌렸다(2026-09-03 실측: 작성창 215px, 한 문장이 3줄).
 *
 */
const chatSidebarWidth = () => currentWorkSidebarWidth();
/** 한국어 본문이 한 줄에 충분히 들어가는 최소 대화 열 폭(실측 기준). */
const MIN_READABLE_CHAT_COLUMN = 520;
// 세로 높이는 폭과 달리 기본이 '전체'다 — null 이면 키를 지워 창 크기를 그대로 따라간다.

/** picker 모델 옵션 — runtime.listModels가 실시간 조회해 채워준다. */
type ModelOption = { id: string; label: string; tag?: string };
type PermissionLevel = "read" | "write" | "full";
type ChatRightPanelTab = "agent" | "file" | "panel" | "memory";

const DEFAULT_PERMISSION: PermissionLevel = "full";

type WorkRailPreview = WorkspaceFilePreview | null;

type ExternalCaptureSource = {
  id: string;
  name: string;
  width: number;
  height: number;
};

type ExternalCaptureState =
  | { phase: "idle" }
  | { phase: "capturing"; target: string; sourceId?: string }
  | {
      phase: "selecting";
      target: string;
      sources: ExternalCaptureSource[];
      selectedSourceId: string | null;
      reason: "identity-unavailable" | "source-stale";
    }
  | { phase: "failed"; code: string; detail: string }
  | {
      phase: "captured";
      target: string;
      bytes: number;
      sha256: string;
      capturedAt: string;
      sourceId: string | null;
    };

interface CapturedImageBytes {
  dataUrl: string;
  mediaType: "image/png" | "image/jpeg";
  bytes: Uint8Array;
}

function decodeCapturedImage(dataUrl: string | null | undefined): CapturedImageBytes | null {
  if (typeof dataUrl !== "string") return null;
  const match = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=]+)$/u.exec(dataUrl);
  if (!match) return null;
  try {
    const raw = atob(match[2]);
    const bytes = Uint8Array.from(raw, (character) => character.charCodeAt(0));
    const isPng = match[1] === "image/png"
      && bytes.length >= 8
      && bytes.slice(0, 8).every((value, index) => value === [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a][index]);
    const isJpeg = match[1] === "image/jpeg"
      && bytes.length >= 3
      && bytes[0] === 0xff
      && bytes[1] === 0xd8
      && bytes[2] === 0xff;
    if (bytes.length < 128 || (!isPng && !isJpeg)) return null;
    return { dataUrl, mediaType: match[1] as "image/png" | "image/jpeg", bytes };
  } catch {
    return null;
  }
}

async function capturedImageSha256(bytes: Uint8Array): Promise<string | null> {
  try {
    // DOM lib versions differ on whether Uint8Array.buffer is ArrayBuffer or
    // ArrayBufferLike. Copy into an owned ArrayBuffer so Electron/Next builds
    // and the WebCrypto overload agree on the exact bytes being hashed.
    const owned = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(owned).set(bytes);
    const digest = await crypto.subtle.digest("SHA-256", owned);
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}

function openableTargetFromPreview(preview: WorkRailPreview): string | null {
  if (!preview) return null;
  return [preview.browserUrl, ...(preview.openTargets ?? []), preview.path]
    .find((candidate) => typeof candidate === "string" && (isAbsoluteLocalPath(candidate) || /^https?:\/\//iu.test(candidate))) ?? null;
}

function externalCaptureSources(preview: ComputerUsePreview): ExternalCaptureSource[] {
  return preview.sources
    .filter((source) => source.kind === "window")
    .map((source) => ({ id: source.id, name: source.name, width: source.width, height: source.height }));
}

function waitForExternalCapture(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function workLiveOutputKind(value: WorkspaceFilePreview["viewerKind"]): LiveOutputKind | null {
  return ["image", "video", "audio", "pdf", "document", "spreadsheet", "presentation", "archive"].includes(value)
    ? value as LiveOutputKind
    : null;
}

/**
 * Work supplies the data, while One owns the result surface. Unsupported or
 * native outputs stay explicit and offer only a verified external action; a
 * dead iframe or fabricated screenshot is never used as a substitute.
 */
function WorkRailResult({
  artifact,
  surface,
  preview,
  locale,
  onSurfaceAction,
  onSurfaceStatePatch,
  onClose,
  onOpenExternal,
  onCaptureExternal,
  onSelectExternalWindow,
  externalCaptureState = { phase: "idle" },
}: {
  artifact: CodeArtifact | null;
  surface: WorkbenchSurface | null;
  preview: WorkRailPreview;
  locale: "ko" | "en";
  onSurfaceAction?: SurfaceActionHandler;
  onSurfaceStatePatch?: SurfaceStatePatchHandler;
  onClose: () => void;
  onOpenExternal?: () => void;
  onCaptureExternal?: (sourceId?: string) => void;
  onSelectExternalWindow?: (sourceId: string) => void;
  externalCaptureState?: ExternalCaptureState;
}) {
  const liveSurfaceUrl = surface?.manifest.app?.deployment?.previewUrl;
  const hasLiveSurface = Boolean(
    surface?.liveAppId
      || (typeof liveSurfaceUrl === "string" && liveSurfaceUrl.trim()),
  );
  if (hasLiveSurface) {
    // A generated app is a Browser target. Keep a co-produced static artifact
    // in Result, but never mount the localhost app there.
    if (artifact) {
      return (
        <WorkbenchPanel
          embedded
          artifact={artifact}
          surface={null}
          onSurfaceAction={onSurfaceAction}
          onSurfaceStatePatch={onSurfaceStatePatch}
          onClose={onClose}
        />
      );
    }
  } else if (artifact || surface) {
    return (
      <WorkbenchPanel
        embedded
        artifact={artifact}
        surface={surface}
        onSurfaceAction={onSurfaceAction}
        onSurfaceStatePatch={onSurfaceStatePatch}
        onClose={onClose}
      />
    );
  }
  if (!preview) return null;
  const liveKind = workLiveOutputKind(preview.viewerKind);
  if (liveKind) {
    return (
      <LiveOutputViewer
        source={preview.fileUrl}
        name={preview.name}
        kind={liveKind}
        mimeType={preview.mimeType}
        size={preview.size}
        locale={locale}
        fill
        placement="sidebar"
        imageActions={liveKind === "image"}
        onOpenExternal={onOpenExternal}
        openExternalHint={locale === "ko" ? "검증된 외부 대상 열기" : "Open the verified external target"}
      />
    );
  }
  if (preview.viewerKind === "browser") {
    // HTTP(S) pages belong in the shared Browser tab. A local file is still a
    // file result and falls through to the explicit unsupported-file surface.
    const target = preview.browserUrl || preview.fileUrl;
    if (isBrowserDocumentUrl(target)) {
      // Result cannot draw a web page (a local preview sends X-Frame-Options: DENY too); say where it is and open it there.
      return (
        <div role="status" data-result-web-page="true" style={{ display: "grid", gap: 10, placeItems: "start", padding: 18, color: "var(--muted-deep)", fontSize: 12.5, lineHeight: 1.6 }}>
          <span>{locale === "ko" ? `${target} 은(는) 브라우저 탭에서 열립니다.` : `${target} opens in the Browser tab.`}</span>
          <button type="button" className="btn" onClick={() => window.dispatchEvent(new CustomEvent(RAIL_OPEN_BROWSER_EVENT))}>
            {locale === "ko" ? "브라우저 탭에서 열기" : "Open in the Browser tab"}
          </button>
        </div>
      );
    }
  }
  if (isCodeArtifactName(preview.name) && preview.content) {
    return <CodeIdeViewer path={preview.path} name={preview.name} locale={locale} initialContent={preview.content} fill />;
  }
  const emptyNote = () => <p role="status" style={{ margin: 0, padding: 16, color: "var(--muted-deep)", fontSize: 12.5, lineHeight: 1.6 }}>{filePreviewEmptyMessage(preview.reason, locale, preview.name, preview.path)}</p>;
  if (preview.viewerKind === "markdown") {
    // A file that could not be read (or is empty) says so; a blank pane read as "the file has nothing in it" (human test L1 D1-11-b).
    // The placeholder that opens before the read has finished (reason "not-read", `available` unset) stays quiet: the content is on its way.
    if (preview.content) return <Markdown text={preview.content} messageId={`work-rail:${preview.path || preview.fileUrl}`} />;
    return preview.available === false || preview.reason !== "not-read" ? emptyNote() : null;
  }
  if (preview.viewerKind === "json" || preview.viewerKind === "text") {
    return <pre style={{ margin: 0, padding: 16, whiteSpace: "pre-wrap", overflow: "auto", fontFamily: "var(--font-mono)", fontSize: 12, lineHeight: 1.55 }}>{preview.content || filePreviewEmptyMessage(preview.reason, locale, preview.name, preview.path)}</pre>;
  }
  return (
    <div
      role="status"
      data-external-capture-state={externalCaptureState.phase}
      style={{ display: "grid", gap: 10, placeItems: "start", padding: 18, color: "var(--muted-deep)", fontSize: 12, lineHeight: 1.5 }}
    >
      <strong>{locale === "ko" ? "이 형식은 인앱 렌더링을 지원하지 않습니다." : "This format has no in-app renderer."}</strong>
      <span>{locale === "ko" ? "외부 도구로 연 정확한 창을 선택해 실제 캡처를 이 대화에 첨부할 수 있습니다." : "Choose the exact window opened by the external tool before attaching its capture to this chat."}</span>
      {externalCaptureState.phase === "capturing" && (
        <span role="status">{locale === "ko" ? "외부 화면을 열고 실제 캡처 바이트를 확인하는 중…" : "Opening the external surface and verifying captured bytes…"}</span>
      )}
      {externalCaptureState.phase === "selecting" && (
        <div
          data-external-window-selection="required"
          style={{ display: "grid", gap: 8, width: "min(100%, 420px)", padding: 10, border: "1px solid var(--paper-edge)", borderRadius: 8, background: "var(--paper-2)" }}
        >
          <span
            role="alert"
            data-external-capture-error={externalCaptureState.reason === "source-stale" ? "external_capture_source_stale" : "external_capture_window_identity_required"}
          >
            {externalCaptureState.reason === "source-stale"
              ? (locale === "ko" ? "선택한 외부 창이 사라졌습니다. 현재 목록에서 다시 선택해 주세요." : "The selected external window is no longer available. Choose a current window again.")
              : (locale === "ko" ? "정확한 외부 창을 선택한 뒤 캡처하세요." : "Choose the exact external window before capturing.")}
          </span>
          <label htmlFor="external-window-capture-select">
            {locale === "ko" ? "캡처할 외부 창" : "External window to capture"}
          </label>
          <Select
            id="external-window-capture-select"
            value={externalCaptureState.selectedSourceId ?? ""}
            onChange={(event) => onSelectExternalWindow?.(event.target.value)}
            data-external-capture-window-select="true"
          >
            <option value="">{locale === "ko" ? "창을 선택하세요" : "Select a window"}</option>
            {externalCaptureState.sources.map((source) => (
              <option key={source.id} value={source.id}>
                {source.name} · {source.width}×{source.height}
              </option>
            ))}
          </Select>
          <button
            type="button"
            onClick={() => onCaptureExternal?.(externalCaptureState.selectedSourceId ?? undefined)}
            disabled={!externalCaptureState.selectedSourceId}
            data-external-capture-action="capture-selected-window"
          >
            {locale === "ko" ? "선택한 창 캡처" : "Capture selected window"}
          </button>
        </div>
      )}
      {externalCaptureState.phase === "failed" && (
        <span role="alert" data-external-capture-error={externalCaptureState.code}>
          {locale === "ko" ? `캡처하지 못했습니다: ${externalCaptureState.detail}` : `Capture failed: ${externalCaptureState.detail}`}
        </span>
      )}
      {externalCaptureState.phase === "captured" && (
        <span role="status">{locale === "ko" ? "외부 창을 캡처해 대화에 첨부했습니다." : "The external window was captured and attached to this chat."}</span>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {onCaptureExternal && (
          <button
            type="button"
            onClick={() => onCaptureExternal()}
            disabled={externalCaptureState.phase === "capturing" || externalCaptureState.phase === "selecting"}
            data-external-capture-action={externalCaptureState.phase === "selecting" ? "refresh-windows" : "capture"}
          >
            {externalCaptureState.phase === "capturing"
              ? (locale === "ko" ? "캡처 중…" : "Capturing…")
              : externalCaptureState.phase === "selecting"
                ? (locale === "ko" ? "창 목록 새로고침" : "Refresh window list")
              : externalCaptureState.phase === "failed"
                ? (locale === "ko" ? "다시 시도" : "Retry capture")
                : (locale === "ko" ? "외부 도구 열고 캡처" : "Open externally and capture")}
          </button>
        )}
        {onOpenExternal && (
          <button type="button" onClick={onOpenExternal} data-external-capture-action="open">
            {locale === "ko" ? "외부 도구로 열기" : "Open externally"}
          </button>
        )}
      </div>
    </div>
  );
}

type RightPanelPreference = { open: boolean; tab: ChatRightPanelTab };

function isRightPanelTab(raw: unknown): raw is ChatRightPanelTab {
  return raw === "file" || raw === "agent" || raw === "panel" || raw === "memory";
}

function readRightPanelPreference(): RightPanelPreference | null {
  try {
    const raw = window.localStorage.getItem(RIGHT_PANEL_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { open?: unknown; tab?: unknown };
      if (typeof parsed.open === "boolean" && isRightPanelTab(parsed.tab)) {
        return { open: parsed.open, tab: parsed.tab };
      }
    }
  } catch {
    // ignore malformed or unavailable storage
  }
  try {
    const workspace = window.localStorage.getItem(WORKSPACE_OPEN_KEY);
    const network = window.localStorage.getItem(NETWORK_OPEN_KEY);
    if (network === "1") return { open: true, tab: "agent" };
    if (workspace === "1") return { open: true, tab: "file" };
    if (workspace !== null || network !== null) return { open: false, tab: "agent" };
  } catch {
    // ignore
  }
  return null;
}

function writeRightPanelPreference(open: boolean, tab: ChatRightPanelTab) {
  try {
    writeAppUiPreference("chatRightPanel", { open, tab });
    window.localStorage.removeItem(WORKSPACE_OPEN_KEY);
    window.localStorage.removeItem(NETWORK_OPEN_KEY);
  } catch {
    // sandbox/private mode — 영속화 생략
  }
}

function clampRightPanelWidth(width: number): number {
  const viewportMax = typeof window === "undefined"
    ? RIGHT_PANEL_MAX_WIDTH
    : window.innerWidth <= RIGHT_PANEL_OVERLAY_MAX_VIEWPORT
      ? Math.max(RIGHT_PANEL_MIN_WIDTH, window.innerWidth - 40)
      /*
       * ★남는 자리는 대화 몫부터 뗀다(2026-09-04 실측).
       *
       * 예전 식(innerWidth - 274 - 레일최소)은 **레일이 최소 320 을 받도록** 남겨 두고
       * 나머지를 대화에 줬다. 그래서 1024px 창에서 레일 430 · 작성창 288 이 됐다 —
       * 같은 폭에서 One 은 작성창 720 을 지킨다(레일이 224 로 줄어든다).
       * 이제 대화가 읽을 수 있는 폭을 먼저 떼고, 그러고도 레일이 자기 최소보다 작아지면
       * 레일 최소가 이긴다(둘 다는 못 지키는 폭에서의 마지막 방어선).
       */
      : Math.max(RIGHT_PANEL_MIN_WIDTH, window.innerWidth - chatSidebarWidth() - MIN_READABLE_CHAT_COLUMN);
  return Math.min(RIGHT_PANEL_MAX_WIDTH, viewportMax, Math.max(RIGHT_PANEL_MIN_WIDTH, Math.round(width)));
}

function preferredRichResultWidth(): number {
  if (typeof window === "undefined") return 720;
  // 좁은 폭 분기는 clampRightPanelWidth 와 같은 경계를 써야 한다 — 예전에는 760 이 세 군데
  // 흩어져 있어 한 곳만 고치면 반쪽만 착지했다.
  const requested = window.innerWidth <= RIGHT_PANEL_OVERLAY_MAX_VIEWPORT
    ? Math.round(window.innerWidth * 0.86)
    /*
     * ★결과가 커도 대화가 읽을 수 있어야 한다(2026-09-04 실측).
     *
     * 비율(0.432)만 보고 넓히면 1240px 창에서 레일 536 · 작성창 398 이 됐다. 한국어 본문이
     * 한 줄에 서른 자쯤에서 꺾이는 폭이다(같은 창에서 One 은 720). 그래서 비율은 그대로 두되
     * **대화 열의 최소 폭을 먼저 떼어 놓고** 남는 만큼만 결과에 준다. 큰 화면에서는 예전처럼
     * 비율이 이기고, 좁은 화면에서만 이 상한이 걸린다.
     */
    : Math.min(
        Math.round(window.innerWidth * RIGHT_PANEL_RESULT_RATIO),
        window.innerWidth - chatSidebarWidth() - MIN_READABLE_CHAT_COLUMN,
      );
  return clampRightPanelWidth(requested);
}

function readRightPanelWidth(): number {
  try {
    const raw = Number(window.localStorage.getItem(RIGHT_PANEL_WIDTH_KEY));
    if (Number.isFinite(raw) && raw > 0) return clampRightPanelWidth(raw);
  } catch {
    // ignore
  }
  // 기본값도 창에 맞춘다. 예전에는 저장된 값만 clamp 해서, 한 번도 크기를 바꾸지 않은
  // 사용자는 좁은 창에서도 392px 레일을 그대로 받았다.
  return clampRightPanelWidth(RIGHT_PANEL_DEFAULT_WIDTH);
}

function writeRightPanelWidth(width: number) {
  try {
    writeAppUiPreference("chatRightPanelWidth", width);
  } catch {
    // ignore
  }
}

function parsePermission(raw: string | null): PermissionLevel | undefined {
  return raw === "read" || raw === "write" || raw === "full" ? raw : undefined;
}

async function confirmFullPermissionFromUrl(locale: string): Promise<boolean> {
  const ko = locale === "ko";
  return confirmPopup(ko
    ? "파일 변경 · 셸 명령 · 외부 도구 호출을 허용합니다."
    : "Allows file changes, shell commands, and external tool calls.", {
    locale: ko ? "ko" : "en", tone: "warning",
    title: ko ? "링크 요청: 전체 권한" : "Linked request: full access",
    confirmLabel: ko ? "전체 권한으로 실행" : "Run with full access",
  });
}

function appendTimeline(
  setNetTimeline: Dispatch<SetStateAction<NetTimelineItem[]>>,
  item: NetTimelineItem,
) {
  setNetTimeline((tl) => [...tl, item].slice(-80));
}

const DURABLE_WORKFLOW_EVENT_RE =
  /^(?:task_force_model_call_(?:started|completed|failed)|workload_allocation|workforce_planner_(?:schema_attempt|blocked)|workflow_node_state|invoke_(?:result|completed|failed|cancelled|interrupted))$/;

/** Owner-visible status text (shared One/Work layer): "" when the line is plumbing, so callers skip it. */
function ownerStatus(raw: string | undefined, locale: "ko" | "en", agentName?: string): string {
  return ownerActivityText(raw, { locale: inferOwnerLocale(raw, locale), ...(agentName ? { agentName } : {}) }) ?? "";
}

/** The event as the owner may read it: plumbing status removed, machine agent names/roles replaced. */
function ownerVisibleEvent(ev: McpInvocationEvent, locale: "ko" | "en"): McpInvocationEvent {
  if (ev.status === undefined && !ev.agentName && !ev.role) return ev;
  const out: McpInvocationEvent = { ...ev };
  if (typeof ev.status === "string") {
    const plain = ownerStatus(ev.status, locale, ev.agentName);
    if (plain) out.status = plain;
    else delete out.status;
  }
  if (ev.agentName) out.agentName = ownerAgentLabel(ev.agentName, { locale });
  if (ev.role) {
    const role = ownerAgentLabelOrNull(ev.role, { locale });
    if (role) out.role = role;
    else delete out.role;
  }
  return out;
}

function durableWorkflowLabel(event: RunEventUi, locale: "ko" | "en"): string {
  const ko = locale === "ko";
  const agentName = typeof event.payload.agentName === "string" ? event.payload.agentName : undefined;
  // CLI process state is plumbing, never a line the owner reads (run_events keeps it).
  if (typeof event.payload.agentProcessState === "string" && !event.payload.status) return "";
  const status = typeof event.payload.status === "string" ? event.payload.status.trim() : "";
  const state = typeof event.payload.state === "string" ? event.payload.state.trim() : "";
  if (status) return ownerStatus(status, locale, agentName);
  if (state) return ownerStatus(state, locale, agentName);
  const labels: Record<string, [string, string]> = {
    task_force_model_call_started: ["모델 호출 시작", "Model call started"],
    task_force_model_call_completed: ["모델 호출 완료", "Model call completed"],
    task_force_model_call_failed: ["모델 호출 실패", "Model call failed"],
    workload_allocation: ["작업 배분 기록", "Workload allocation recorded"],
    workforce_planner_schema_attempt: ["워크포스 계획 검증", "Workforce plan validation"],
    workforce_planner_blocked: ["워크포스 계획 차단", "Workforce planning blocked"],
    workflow_node_state: ["워크플로 노드 상태 기록", "Workflow node state recorded"],
    invoke_result: ["실행 결과 기록", "Run result recorded"],
    invoke_completed: ["실행 완료", "Run completed"],
    invoke_failed: ["실행 실패", "Run failed"],
    invoke_cancelled: ["실행 취소", "Run cancelled"],
    invoke_interrupted: ["실행 중단", "Run interrupted"],
  };
  const label = labels[event.kind];
  return label ? label[ko ? 0 : 1] : event.kind;
}

function workflowSnapshotFromLedger(
  events: RunEventUi[],
  locale: "ko" | "en",
): { liveAgents: Record<string, LiveAgent>; timeline: NetTimelineItem[] } {
  const liveAgents: Record<string, LiveAgent> = {};
  const timeline: NetTimelineItem[] = [];
  for (const event of events) {
    const processState = typeof event.payload.agentProcessState === "string"
      ? event.payload.agentProcessState as AgentProcessState
      : undefined;
    const messageText = typeof event.payload.agentMessageText === "string"
      ? event.payload.agentMessageText.trim()
      : "";
    const isDurableMcpAgentEvent = event.kind.startsWith("mcp_") && Boolean(
      event.agentId || event.nodeId || processState || messageText,
    );
    if (!DURABLE_WORKFLOW_EVENT_RE.test(event.kind) && !isDurableMcpAgentEvent) continue;
    const agentId = event.nodeId || event.agentId || (typeof event.payload.agentMessageFrom === "string" ? event.payload.agentMessageFrom : "");
    if (!agentId) continue;
    const rawRole =
      typeof event.payload.role === "string"
        ? event.payload.role
        : typeof event.payload.phase === "string"
        ? event.payload.phase
        : typeof event.payload.modelRole === "string"
          ? event.payload.modelRole
          : "";
    const role = ownerAgentLabelOrNull(rawRole, { locale }) ?? "";
    const model = typeof event.payload.model === "string" ? event.payload.model : undefined;
    const tokensValue = Number(event.payload.tokens);
    const tokens = Number.isFinite(tokensValue) && tokensValue > 0 ? tokensValue : undefined;
    const direction = event.payload.agentMessageDirection === "orchestrator-to-worker" || event.payload.agentMessageDirection === "worker-to-orchestrator"
      ? event.payload.agentMessageDirection as AgentMessageDirection
      : undefined;
    const text = messageText || durableWorkflowLabel(event, locale);
    // Plumbing (CLI process state, transport, diagnostics) is not a row; the ledger keeps it.
    if (!text) continue;
    const displayName = ownerAgentLabel(
      typeof event.payload.agentName === "string" ? event.payload.agentName : event.agentId || event.nodeId || agentId,
      { locale },
    );
    liveAgents[agentId] = {
      ...(liveAgents[agentId] ?? {}),
      name: displayName,
      role,
      active: processState === "running",
      status: text,
      model,
      ...(processState ? { processState } : {}),
      ...(typeof event.payload.agentProcessRuntime === "string" ? { processRuntime: event.payload.agentProcessRuntime } : {}),
    };
    timeline.push({
      key: `ledger:${event.id}`,
      agentId,
      name: displayName,
      role,
      kind: messageText
        ? "message"
        : event.kind === "workload_allocation" ? "tool" : "status",
      text,
      tokens,
      ...(direction ? { messageDirection: direction } : {}),
      ...(typeof event.payload.agentMessageFrom === "string" ? { messageFrom: event.payload.agentMessageFrom } : {}),
      ...(typeof event.payload.agentMessageTo === "string" ? { messageTo: event.payload.agentMessageTo } : {}),
    });
  }
  return { liveAgents, timeline: timeline.slice(-80) };
}

type ToolEvent = NonNullable<McpInvocationEvent["tool"]>;

/*
 * ★판정은 공용 한 곳에 있다(renderer/lib/agent-screen-mode.ts).
 *   이 규칙이 Work 안에만 있어서 **One 에는 아예 없었다** — 같은 순간에 한쪽만
 *   화면을 알아보는 상태였다. 사본을 두면 반드시 갈라진다.
 */
const computerUseModeForTool = agentScreenModeForTool;

function announceComputerUseActivity(mode: "browser" | "computer" | null, phase: "active" | "finished"): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("agentlas:computer-use-activity", {
    detail: mode ? { mode, phase } : { phase },
  }));
}

function toolStepFromEvent(tool: ToolEvent, meta?: Partial<StreamStep>): StreamStep {
  return {
    id: uid(),
    kind: "tool",
    text: tool.name,
    tool: tool.name,
    args: tool.args,
    toolUseId: tool.id,
    result: tool.result,
    resultIsError: tool.isError,
    ...(tool.sources?.length ? { sources: tool.sources } : {}),
    activity: "tool",
    createdAt: Date.now(),
    ...meta,
  };
}

function mergeToolStep(steps: StreamStep[], tool: ToolEvent, meta?: Partial<StreamStep>): StreamStep[] {
  const result = tool.result;
  const hasResult = result != null;
  if (!hasResult) return [...steps, toolStepFromEvent(tool, meta)];

  let match = -1;
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const s = steps[i];
    if (!s.tool) continue;
    if (tool.id && s.toolUseId === tool.id) {
      match = i;
      break;
    }
    if (!tool.id && s.tool === tool.name && s.result == null) {
      match = i;
      break;
    }
  }
  if (match < 0) return [...steps, toolStepFromEvent(tool, meta)];

  return steps.map((s, i) =>
    i === match
      ? {
          ...s,
          ...meta,
          args: s.args ?? tool.args,
          toolUseId: s.toolUseId ?? tool.id,
          result,
          resultIsError: tool.isError,
          ...(tool.sources?.length ? { sources: tool.sources } : {}),
          activity: meta?.activity ?? s.activity ?? "tool",
          // 인터리브 분할 앵커는 호출 시점 값이 진실 — 결과 병합이 뒤늦은 앵커로 덮지 않는다.
          anchorTextLen: s.anchorTextLen ?? meta?.anchorTextLen,
          createdAt: Date.now(),
        }
      : s,
  );
}

function toolWorkflowText(tool: ToolEvent, locale: "ko" | "en"): string {
  if (tool.result != null) {
    if (tool.isError) return locale === "ko" ? `오류 · ${tool.name}` : `Error · ${tool.name}`;
    return locale === "ko" ? `결과 · ${tool.name}` : `Result · ${tool.name}`;
  }
  return tool.name;
}

function activityForEvent(ev: McpInvocationEvent): StreamStep["activity"] {
  if (ev.delegateTo && ev.delegateTo.length > 0) return "handoff";
  if (ev.phase === "delegate") return "start";
  if (ev.phase === "synthesize") return "complete";
  if (ev.kind === "tool-use") return "tool";
  return "status";
}

// 라이브 이벤트의 에이전트를 파이프라인 단계에 best-effort 로 매칭해 단계 상태를 monotonic 하게 전진.
// 매칭 안 되면 그대로 둔다(가짜 진행 금지) — 매칭될 때만 단계가 켜진다.
function advancePipeline(stages: PipelineStage[] | undefined, ev: McpInvocationEvent): PipelineStage[] | undefined {
  if (!stages || !stages.length) return stages;
  const key = (ev.agentName ?? ev.agentId ?? "").toLowerCase().trim();
  if (!key) return stages;
  const idx = stages.findIndex((s) => {
    const a = (s.agentName ?? "").toLowerCase();
    const b = (s.agentId ?? "").toLowerCase();
    return (a && (key.includes(a) || a.includes(key))) || (b && (key.includes(b) || b.includes(key)));
  });
  if (idx < 0) return stages;
  // 이미 진행된 최대 단계 — 역행 금지(단계는 순서대로 실행).
  const progressed = stages.reduce(
    (mx, s, i) => (s.status === "running" || s.status === "done" ? Math.max(mx, i) : mx),
    -1,
  );
  const target = Math.max(idx, progressed);
  return stages.map((s, i) => (i < target ? { ...s, status: "done" } : i === target ? { ...s, status: "running" } : s));
}

function completePipeline(stages: PipelineStage[] | undefined): PipelineStage[] | undefined {
  if (!stages || !stages.length) return stages;
  return stages.map((s) => ({ ...s, status: "done" as const }));
}

/**
 * Interrupted answers (owner stop, host stop, update, restart) are internal states, not replies: the turn that follows
 *
 * 안보이게 해"). The stored row keeps its banner.
 */
function withoutInterruptedAnswers<T extends { role: string; text: string }>(history: T[]): T[] {
  return history.filter((entry) => !(entry.role === "assistant" && isInterruptedPartial(entry.text)));
}

function historyEntryToStreamMessage(entry: {
  goalResult?: GoalResultPresentation;
  hostNotice?: ChatHostNotice;
  id: string;
  role: string;
  text: string;
  createdAt?: string;
  durableMessageId?: string;
  clientIntentId?: string;
  imageDataUrls?: string[];
  answerStart?: number;
}): StreamMessage {
  const parsedFiles = parseChatFileMessage(entry.text);
  const role: StreamMessage["role"] =
    entry.role === "assistant" ? "agent" : entry.role === "user" ? "user" : "system";
  const durableIdentity = {
    ...(entry.goalResult ? { goalResult: entry.goalResult } : {}),
    hostNotice: normalizeChatHostNotice(entry.role, entry.hostNotice),
    ...(entry.createdAt ? { createdAt: entry.createdAt } : {}),
    ...(entry.durableMessageId ? { durableMessageId: entry.durableMessageId } : {}),
  };
  if (role !== "agent") {
    return {
      id: entry.id,
      role,
      ...(entry.clientIntentId ? { clientIntentId: entry.clientIntentId } : {}),
      text: normalizeChatHostNotice(entry.role, entry.hostNotice) ? entry.text : parsedFiles.visibleText,
      ...durableIdentity,
      imageDataUrls: entry.imageDataUrls,
      chatFileGroupIds: parsedFiles.groupIds,
    };
  }
  const parsed = extractQuestions(parsedFiles.visibleText, entry.id);
  const setup = stripMultimodalSetup(parsed.text);
  return {
    id: entry.id,
    role,
    text: setup.text,
    // Main's answer start (the text before it is progress between tool calls) is kept only when the text was not changed on the way: an edit shifts the offsets.
    ...(entry.answerStart && entry.answerStart > 0 && entry.answerStart < setup.text.length && setup.text === entry.text ? { answerStart: entry.answerStart } : {}),
    ...durableIdentity,
    // History's row id and the live final's durableMessageId identify the
    // same assistant answer, even if the two reads arrive in either order.
    durableMessageId: entry.durableMessageId ?? entry.id,
    imageDataUrls: entry.imageDataUrls,
    chatFileGroupIds: parsedFiles.groupIds,
    questions: parsed.questions.length > 0 ? parsed.questions : undefined,
    questionSourceMessageId: parsed.questions.length > 0 ? entry.id : undefined,
    needsMultimodalSetup: setup.needsSetup || undefined,
  };
}

function streamMessageIdentity(message: StreamMessage): string | null {
  if (message.role !== "agent") return null;
  const durableMessageId = message.durableMessageId?.trim();
  if (durableMessageId) return `durable:${durableMessageId}`;
  const runId = message.runId?.trim();
  if (runId) return `run:${runId}`;
  return null;
}

function mergeStreamMessageDuplicate(existing: StreamMessage, candidate: StreamMessage): StreamMessage {
  const existingRichness = Number(Boolean(existing.text.trim()))
    + Number(Boolean(existing.activityState && hasOneActivityEvidence(existing.activityState))) * 2
    + (existing.activityRuns?.length ?? 0)
    + (existing.steps?.length ?? 0) / 100;
  const candidateRichness = Number(Boolean(candidate.text.trim()))
    + Number(Boolean(candidate.activityState && hasOneActivityEvidence(candidate.activityState))) * 2
    + (candidate.activityRuns?.length ?? 0)
    + (candidate.steps?.length ?? 0) / 100;
  const preferred = candidateRichness >= existingRichness ? candidate : existing;
  const runs = new Map<string, StreamActivityRun>();
  for (const run of [...(existing.activityRuns ?? []), ...(candidate.activityRuns ?? [])]) {
    const previous = runs.get(run.runId);
    if (!previous || run.state.lastSequence >= previous.state.lastSequence) runs.set(run.runId, run);
  }
  const steps = new Map<string, StreamStep>();
  for (const step of [...(existing.steps ?? []), ...(candidate.steps ?? [])]) steps.set(step.id, step);
  const notices = new Map<string, NonNullable<StreamMessage["notices"]>[number]>();
  for (const notice of [...(existing.notices ?? []), ...(candidate.notices ?? [])]) notices.set(notice.id, notice);
  return {
    ...existing,
    ...preferred,
    id: existing.id,
    intellectUiMessageId: existing.intellectUiMessageId ?? existing.id,
    text: preferred.text.trim() ? preferred.text : existing.text || candidate.text,
    goalResult: mergeGoalResults(existing.goalResult, candidate.goalResult),
    ...(preferred.durableMessageId || existing.durableMessageId || candidate.durableMessageId
      ? { durableMessageId: preferred.durableMessageId ?? existing.durableMessageId ?? candidate.durableMessageId }
      : {}),
    ...(preferred.runId || existing.runId || candidate.runId
      ? { runId: preferred.runId ?? existing.runId ?? candidate.runId }
      : {}),
    ...(runs.size > 0 ? { activityRuns: [...runs.values()] } : {}),
    ...(preferred.activityState || existing.activityState || candidate.activityState
      ? { activityState: preferred.activityState ?? existing.activityState ?? candidate.activityState }
      : {}),
    ...(steps.size > 0 ? { steps: [...steps.values()] } : {}),
    ...(notices.size > 0 ? { notices: [...notices.values()] } : {}),
    ...(existing.startedAt != null || candidate.startedAt != null
      ? { startedAt: Math.min(existing.startedAt ?? Infinity, candidate.startedAt ?? Infinity) }
      : {}),
    ...(existing.finishedAt != null || candidate.finishedAt != null
      ? { finishedAt: Math.max(existing.finishedAt ?? 0, candidate.finishedAt ?? 0) }
      : {}),
    unboundRun: existing.unboundRun === true && candidate.unboundRun === true ? true : undefined,
  };
}

/** Reattach a Main-owned live run to its existing ledger row. Keep the new
 * placeholder id because the stream subscription writes to it, and retain
 * ledger evidence that may be older than the bounded live replay buffer. */
function attachLiveWorkPlaceholder(current: StreamMessage[], live: StreamMessage): StreamMessage[] {
  if (!live.runId) return [...current, live];
  const matches = (message: StreamMessage) => message.role === "agent"
    && message.unboundRun === true && message.runId === live.runId;
  const first = current.findIndex(matches);
  if (first < 0) return [...current, live];
  let merged = live;
  for (const prior of current.filter(matches)) {
    merged = { ...mergeStreamMessageDuplicate(prior, merged), id: live.id,
      busy: live.busy, streaming: live.streaming, finishedAt: live.finishedAt, unboundRun: undefined };
  }
  const latestState = merged.activityRuns?.find((run) => run.runId === live.runId)?.state;
  if (latestState && latestState.lastSequence >= (merged.activityState?.lastSequence ?? -1)) {
    merged = { ...merged, activityState: latestState };
  }
  return current.flatMap((message, index) => index === first ? [merged] : matches(message) ? [] : [message]);
}

function dedupeStreamMessages(messages: StreamMessage[]): StreamMessage[] {
  const indexByIdentity = new Map<string, number>();
  const result: StreamMessage[] = [];
  for (const message of messages) {
    const identity = streamMessageIdentity(message);
    if (!identity) {
      result.push(message);
      continue;
    }
    const existingIndex = indexByIdentity.get(identity);
    if (existingIndex == null) {
      indexByIdentity.set(identity, result.length);
      result.push(message);
    } else {
      result[existingIndex] = mergeStreamMessageDuplicate(result[existingIndex], message);
    }
  }
  return result;
}

/**
 * A live final can be painted a few milliseconds before a follow-up history
 * read observes the same durable row. Replacing the whole transcript with that
 * older snapshot made the answer visibly appear and then disappear. Preserve
 * only freshly settled live messages that the durable snapshot does not yet
 * contain; the next reconciliation naturally deduplicates them by role+text.
 */
function settleTranscriptRun(
  current: StreamMessage[],
  receipt: InvocationRunReceipt | null,
  runId: string | null,
  chatId: string,
  ledger: Parameters<typeof projectOneActivityFromLedger>[0],
  /** The rows a run longer than the 500-event window still owes its projection: later outputs and settling rows (lib/one-chat-outputs). */
  lateRows?: Parameters<typeof projectOneActivityFromLedger>[2],
): StreamMessage[] {
  if (!runId || receipt?.runId !== runId || receipt.chatId !== chatId
    || !["completed", "failed", "cancelled", "interrupted"].includes(receipt.status)) return current;
  const activityState = projectOneActivityFromLedger(ledger, receipt, lateRows);
  const finishedAt = receipt.finishedAt ? Date.parse(receipt.finishedAt) : NaN;
  return current.map(message => message.role === "agent" && message.runId === runId
    ? { ...message, busy: false, streaming: false, activityState,
      ...(Number.isFinite(finishedAt) ? { finishedAt } : {}),
      ...(message.thinking ? { thinking: { ...message.thinking, active: false } } : {}),
      ...(message.activityRuns?.length ? { activityRuns: message.activityRuns.map(run =>
        run.runId === runId ? { ...run, state: activityState } : run) } : {}),
    } : message);
}

/**
 * Main says this chat is idle. A row still drawn as working that is not the run just settled lost its terminal event: a turn Main started from
 * the send queue while this view followed another run (one subscription at a time). It kept counting "답변 작성 중 1시간 54분" under a finished answer, and
 * because the reconcile below stands down while any row is working, the durable transcript never replaced it. Only the working flags are cleared;
 * the durable snapshot that follows gives the row its real text and duration.
 */
function settleOrphanedLiveRows(current: StreamMessage[], settledRunId: string | null): StreamMessage[] {
  if (!current.some(message => message.role === "agent" && (message.busy || message.streaming) && message.runId !== settledRunId)) return current;
  return current.map(message => message.role === "agent" && (message.busy || message.streaming) && message.runId !== settledRunId
    ? { ...message, busy: false, streaming: false, thinking: message.thinking ? { ...message.thinking, active: false } : message.thinking }
    : message);
}

function restoreWorkFollowupMessages(current: StreamMessage[], intents: readonly OneFollowupIntent[]): StreamMessage[] {
  const ids = new Set(current.map(message => message.id));
  const stored = new Set(current.filter(row => row.role === "user" && row.durableMessageId && row.clientIntentId)
    .map(row => row.clientIntentId));
  const matched = new Set<string>();
  const replaced = new Set<string>();
  const restored = intents.flatMap(intent => {
    const id = `steer:${intent.intentId}`;
    if (stored.has(intent.intentId)) {
      if (ids.has(id)) replaced.add(id);
      return [];
    }
    const message = historyEntryToStreamMessage({
      id, role: "user", clientIntentId: intent.intentId, text: intent.userPrompt, createdAt: intent.createdAt,
      imageDataUrls: intent.request.images?.map(image => `data:${image.mediaType};base64,${image.data}`),
    });
    // Main can keep a refused direction under a different message ID too.
    // Match copies one for one, including time and attachments; an older
    // identical command or a second deliberate send is still its own turn.
    const canonical = current.find(candidate => candidate.role === "user"
      && !candidate.clientIntentId && !candidate.id.startsWith("steer:")
      && !matched.has(candidate.id) && Date.parse(candidate.createdAt ?? "") >= Date.parse(intent.createdAt)
      && candidate.text === message.text
      && JSON.stringify(candidate.imageDataUrls ?? []) === JSON.stringify(message.imageDataUrls ?? [])
      && JSON.stringify(candidate.chatFileGroupIds ?? []) === JSON.stringify(message.chatFileGroupIds ?? []));
    if (canonical) {
      matched.add(canonical.id);
      if (ids.has(id)) replaced.add(id);
      return [];
    }
    if (ids.has(id)) return [];
    ids.add(id);
    return [message];
  });
  return restored.length || replaced.size ? [...current.filter(message => !replaced.has(message.id)), ...restored] : current;
}

function reconcileTranscriptSnapshot(
  current: StreamMessage[],
  durable: StreamMessage[],
  recovery?: StreamMessage | null,
  optimisticIds: ReadonlySet<string> = new Set<string>(),
): StreamMessage[] {
  if (current.some((message) => message.busy || message.streaming)) return current;
  const uiOwners = new Map(current.filter(message => message.role === "agent").flatMap(message =>
    [message.id, ...(message.durableMessageId ? [message.durableMessageId] : [])]
      .map(id => [id, message.intellectUiMessageId ?? message.id] as const)));
  const signature = (message: StreamMessage) => `${message.role}\u0000${message.text.trim()}`;
  // History rows intentionally store only the assistant text. Preserve the
  // rich tool steps and host notices that arrived live when a terminal
  // reconciliation races the history read; otherwise the MCP card or a
  // runtime-fallback disclosure flashes and disappears as soon as the run
  // finishes.
  const richBySignature = new Map<string, StreamMessage[]>();
  for (const message of current) {
    const hasRichSteps = message.steps?.some((step) => step.tool && step.result) === true;
    const hasNotices = (message.notices?.length ?? 0) > 0;
    const hasCanonicalActivity = Boolean(message.activityState && hasOneActivityEvidence(message.activityState))
      || (message.activityRuns?.length ?? 0) > 0;
    if (message.role !== "agent" || (!hasRichSteps && !hasNotices && !hasCanonicalActivity)) continue;
    const candidates = richBySignature.get(signature(message)) ?? [];
    candidates.push(message);
    richBySignature.set(signature(message), candidates);
  }
  const liveVisibleRunIds = new Set(
    current
      .filter((message) => message.role === "agent" && message.runId && message.text.trim())
      .map((message) => message.runId!),
  );
  const durableWithRichSteps = durable
    // During the live-to-history race the same exact run can be present as a
    // visible live answer and as the explicit unbound row produced by
    // hydration. Keep the live answer in that case; a reload with no live row
    // still restores the unbound canonical run below.
    .filter((message) => !(message.unboundRun && message.runId && liveVisibleRunIds.has(message.runId)))
    .map((message) => {
    const candidates = richBySignature.get(signature(message)) ?? [];
    // Tool rows/notices can retain the old best-effort text fallback only when
    // there is one unambiguous live candidate. Canonical One activity requires
    // an exact identity; a repeated answer string must never move a run's
    // artifacts, sources, handoffs, or runId onto another answer.
    const canonicalLive = candidates.find((candidate) => exactMessageIdentityMatches(candidate, message));
    const live = canonicalLive ?? (candidates.length === 1 ? candidates[0] : undefined);
    return live
      ? {
          ...message,
          ...(live.steps?.length ? { steps: live.steps } : {}),
          ...(live.notices?.length ? { notices: live.notices } : {}),
          ...(live.finishedAt != null ? { finishedAt: live.finishedAt } : {}),
          ...(live.tokens != null ? { tokens: live.tokens } : {}),
          ...(canonicalLive?.runId ? { runId: canonicalLive.runId } : {}),
          ...(canonicalLive?.activityState ? { activityState: canonicalLive.activityState } : {}),
          ...(canonicalLive?.activityRuns?.length ? { activityRuns: canonicalLive.activityRuns } : {}),
        }
      : message;
    }).map(message => {
      const uiIdentity = uiOwners.get(message.id) ?? (message.durableMessageId ? uiOwners.get(message.durableMessageId) : undefined);
      return message.role === "agent" && uiIdentity ? { ...message, intellectUiMessageId: uiIdentity } : message;
    });
  const durableIndexById = new Map(durableWithRichSteps.map((message, index) => [message.id, index]));
  // Anchor at the newest row both snapshots genuinely share. Comparing every
  // historical signature would suppress a new answer when it happens to have
  // the same text as an older answer in the session.
  let currentAnchor = -1;
  let durableAnchor = -1;
  current.forEach((message, index) => {
    const durableIndex = durableIndexById.get(message.id);
    if (durableIndex == null || durableIndex < durableAnchor) return;
    currentAnchor = index;
    durableAnchor = durableIndex;
  });
  const durableTailSignatures = new Set(durableWithRichSteps.slice(durableAnchor + 1).map(signature));
  const currentTail = current.slice(currentAnchor + 1);
  // A direction still tracked as pending is dropped once the saved transcript already holds the same words after the shared anchor: both were drawn
  // as two identical bubbles for one saved row (L3 D3-36 / D3-39, DX7-B B10). One saved row cancels one pending bubble, so two real sends of the same
  // words still show twice.
  const savedUserWords = new Map<string, number>();
  for (const message of durableWithRichSteps.slice(durableAnchor + 1)) {
    if (message.role !== "user") continue;
    const key = signature(message);
    savedUserWords.set(key, (savedUserWords.get(key) ?? 0) + 1);
  }
  const pendingDirections = currentTail.filter((message) => {
    if (!optimisticIds.has(message.id)) return false;
    if (message.role !== "user") return true;
    const key = signature(message);
    const saved = savedUserWords.get(key) ?? 0;
    if (saved === 0) return true;
    savedUserWords.set(key, saved - 1);
    return false;
  });
  const freshlySettled = currentTail.filter((message) => (
    message.finishedAt != null
    && !message.busy
    && !message.streaming
    && message.text.trim().length > 0
    && !durableTailSignatures.has(signature(message))
    && !durableWithRichSteps.some(durableMessage => exactMessageIdentityMatches(message, durableMessage))
  ));
  const tail = [...freshlySettled, ...pendingDirections].filter((message, index, rows) => (
    rows.findIndex((candidate) => candidate.id === message.id) === index
  ));
  const next = [...durableWithRichSteps, ...tail];
  return dedupeStreamMessages(appendReceiptRecovery(next, recovery));
}

/**
 * 초기 이력 재수화처럼 "durable snapshot"으로 통째로 교체해야 하는 경로에서도
 * 라이브 스트림이 이미 받은 도구 산출물은 보존한다. Main의 답변 본문은 DB에 먼저
 * 저장되지만 tool step은 별도 원장에 있어 두 읽기가 잠깐 어긋날 수 있다. 이때
 * 본문만 같은 완료 답변으로 바꾸면 파일/차트 링크가 사라져 사용자는 산출물을 잃은
 * 것처럼 보게 된다. ID는 재수화 때 달라질 수 있으므로 role+trimmed text 서명을 쓴다.
 */
function preserveRichStepsBySignature(
  current: StreamMessage[],
  durable: StreamMessage[],
): StreamMessage[] {
  if (!Array.isArray(current) || !Array.isArray(durable)) return durable;
  const signature = (message: StreamMessage) => `${message.role}\u0000${typeof message.text === "string" ? message.text.trim() : ""}`;
  const richBySignature = new Map<string, StreamMessage[]>();
  for (const message of current) {
    const steps = Array.isArray(message.steps) ? message.steps : [];
    const hasRichSteps = steps.some((step) => (step.tool && step.result) || step.reasoning === true);
    const hasNotices = (message.notices?.length ?? 0) > 0;
    const hasCanonicalActivity = Boolean(message.activityState && hasOneActivityEvidence(message.activityState))
      || (message.activityRuns?.length ?? 0) > 0;
    if (message.role !== "agent" || (!hasRichSteps && !hasNotices && !hasCanonicalActivity)) continue;
    const candidates = richBySignature.get(signature(message)) ?? [];
    candidates.push(message);
    richBySignature.set(signature(message), candidates);
  }
  const liveVisibleRunIds = new Set(
    current
      .filter((message) => message.role === "agent" && message.runId && message.text.trim())
      .map((message) => message.runId!),
  );
  return dedupeStreamMessages(durable
    // Initial hydration can finish after a live final. If its timeline also
    // lacks the durable assistant anchor, it contributes an explicit unbound
    // row; discard only that duplicate when the same run is already visible
    // as a non-empty live answer. A later reload with no live answer retains it.
    .filter((message) => !(message.unboundRun && message.runId && liveVisibleRunIds.has(message.runId)))
    .map((message) => {
    const candidates = richBySignature.get(signature(message)) ?? [];
    const canonicalLive = candidates.find((candidate) => exactMessageIdentityMatches(candidate, message));
    const live = canonicalLive ?? (candidates.length === 1 ? candidates[0] : undefined);
    return live
      ? {
          ...message,
          ...(live.steps?.length ? { steps: live.steps } : {}),
          ...(live.notices?.length ? { notices: live.notices } : {}),
          ...(live.finishedAt != null ? { finishedAt: live.finishedAt } : {}),
          ...(live.tokens != null ? { tokens: live.tokens } : {}),
          ...(canonicalLive?.runId ? { runId: canonicalLive.runId } : {}),
          ...(canonicalLive?.activityState ? { activityState: canonicalLive.activityState } : {}),
          ...(canonicalLive?.activityRuns?.length ? { activityRuns: canonicalLive.activityRuns } : {}),
      }
      : message;
    }));
}

/** Convert redacted durable tool-use rows back into chat steps after reload. */
/**
 * 상태줄에 붙일 단계는 최근 것만 있으면 되지만, 재진입 복원은 다르다 — 여기서 자른 만큼
 * 결과 탭의 산출물이 사라진다. 도구를 33번 넘게 쓴 실행을 다시 열면 앞쪽 산출물이
 * 통째로 없어졌다(2026-09-03 실측: 40개 중 32개만 남고 step-01~08 소실).
 */
function mcpStepsFromLedger(events: RunEventUi[], limit = 32): StreamStep[] {
  const steps: StreamStep[] = [];
  const byToolId = new Map<string, number>();
  for (const event of events) {
    if (event.kind === "mcp_reasoning" && event.payload?.reasoningPhase === "end") {
      const text = reasoningSummary(
        typeof event.payload.reasoningText === "string" ? event.payload.reasoningText : undefined,
      );
      if (text) {
        const createdAt = Date.parse(event.ts);
        steps.push({
          id: `ledger-reasoning:${event.id}`,
          kind: "thinking",
          text,
          reasoning: true,
          activity: "status",
          ...(Number.isFinite(createdAt) ? { createdAt } : {}),
        });
      }
      continue;
    }
    if (event.kind !== "mcp_tool-use") continue;
    const payload = event.payload ?? {};
    const toolName = typeof payload.toolName === "string" ? payload.toolName.trim() : "";
    if (!toolName) continue;
    const toolId = typeof payload.toolId === "string" ? payload.toolId : undefined;
    const result = typeof payload.toolResultPreview === "string" ? payload.toolResultPreview : undefined;
    const args = typeof payload.toolArgs === "string" ? payload.toolArgs : undefined;
    const existingIndex = toolId ? byToolId.get(toolId) : undefined;
    const createdAt = Date.parse(event.ts);
    const base: StreamStep = {
      id: `ledger-tool:${event.id}`,
      kind: "tool",
      text: toolName,
      tool: toolName,
      ...(args ? { args } : {}),
      ...(toolId ? { toolUseId: toolId } : {}),
      ...(result !== undefined ? { result } : {}),
      ...(payload.toolIsError === true ? { resultIsError: true } : {}),
      ...(parseWebSources(payload.toolSources).length ? { sources: parseWebSources(payload.toolSources) } : {}),
      ...(typeof payload.agentName === "string" ? { agentName: payload.agentName } : {}),
      ...(typeof payload.role === "string" ? { role: payload.role } : {}),
      activity: "tool",
      ...(Number.isFinite(createdAt) ? { createdAt } : {}),
    };
    if (existingIndex == null) {
      if (toolId) byToolId.set(toolId, steps.length);
      steps.push(base);
    } else {
      steps[existingIndex] = {
        ...steps[existingIndex],
        ...(args ? { args } : {}),
        ...(result !== undefined ? { result } : {}),
        ...(payload.toolIsError === true ? { resultIsError: true } : {}),
        ...(parseWebSources(payload.toolSources).length ? { sources: parseWebSources(payload.toolSources) } : {}),
        ...(Number.isFinite(createdAt) ? { createdAt } : {}),
      };
    }
  }
  return limit > 0 ? steps.slice(-limit) : steps;
}

/**
 * 재진입 복원 — 지난 실행의 도구 기록을 각자 제자리로 돌려놓는다.
 *
 * 대화 메시지에는 본문만 저장된다(도구 기록 칸이 없다). 그래서 다시 열 때 실행 원장에서
 * 되살리지 않으면, 파일 이름을 답변 글에 적지 않은 산출물은 결과 탭에서 통째로 사라진다.
 * 예전에는 "마지막 실행 하나"만 되살려 마지막 답변에 붙였다 — 두 번 실행한 대화를 다시
 * 열면 첫 실행에서 만든 파일이 없어졌다(2026-09-03 실측: 산출물 2개 중 1개만 남음).
 * One 은 이미 같은 원장(runLedger.chatTimeline)으로 지난 턴을 되살린다.
 */
/**
 * 추론 텍스트에서 상태줄에 실을 한 줄을 고른다.
 *
 * 모델의 사고는 문단으로 흐르므로 **마지막 완성 문장**이 지금 하는 일에 가장 가깝다.
 * 마크다운 장식과 제어 표식은 걷어내고, 너무 길면 자른다. 뽑을 것이 없으면 null 이라
 * 호출부가 예전 문구로 되돌아간다.
 */
function reasoningHeadline(text: string | undefined): string | null {
  if (!text) return null;
  const lines = text
    .split(/\n+/)
    .map((line) => line.replace(/^[#>*\-\s]+/, "").replace(/[*_`]/g, "").trim())
    .filter((line) => line.length >= 4 && !line.startsWith("{") && !line.startsWith("["));
  const last = lines[lines.length - 1];
  if (!last) return null;
  return last.length > 90 ? `${last.slice(0, 89)}…` : last;
}

/** Work 활동 타임라인에 남길 공개 reasoning summary. */
function reasoningSummary(text: string | undefined): string | null {
  const clean = text
    ?.replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .trim();
  if (!clean) return null;
  return clean.length > 2_000 ? `${clean.slice(0, 1_999)}…` : clean;
}

function hasOneActivityEvidence(state: OneActivityState): boolean {
  return state.items.length > 0
    || state.artifacts.length > 0
    || state.sources.length > 0
    || state.handoffs.length > 0;
}

function exactMessageIdentityMatches(a: StreamMessage, b: StreamMessage): boolean {
  return Boolean(
    (a.id && b.id && a.id === b.id)
    || (a.durableMessageId && b.durableMessageId && a.durableMessageId === b.durableMessageId)
    || (a.runId && b.runId && a.runId === b.runId),
  );
}

function durableAssistantMessageIdFromRun(events: readonly RunEventUi[]): string | undefined {
  // `recordMcpInvocationEvent` must persist this exact wire field. The
  // producer's `durableAssistantMessageIdForVerification` is Main-only and is
  // deliberately stripped before persistence; similarly named legacy or
  // worker-envelope fields are not answer identities and must not become
  // guessed anchors here.
  const keys = ["durableMessageId"] as const;
  for (let eventIndex = events.length - 1; eventIndex >= 0; eventIndex -= 1) {
    const event = events[eventIndex];
    // The assistant row is committed at the terminal final boundary. A
    // matching property on any other event would be an untrusted fixture or
    // a worker envelope and cannot establish run-to-answer ownership.
    if (event?.kind !== "mcp_final") continue;
    const payload = event.payload ?? {};
    for (const key of keys) {
      const value = payload[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
  }
  return undefined;
}

interface HydratedWorkActivity {
  runs: StreamActivityRun[];
  steps: StreamStep[];
}

interface UnboundHydratedWorkActivity {
  run: StreamActivityRun;
  steps: StreamStep[];
  startedAt: number;
  finishedAt?: number;
  busy: boolean;
  /** Main-owned exact chat prompt row that started this run, when available. */
  promptMessageId?: string;
}

interface HydratedWorkActivities {
  byMessage: Map<string, HydratedWorkActivity>;
  unbound: UnboundHydratedWorkActivity[];
}

interface OlderMessages { chatId: string | null; rows: StreamMessage[]; available: boolean; state: "idle" | "loading" | "failed" }
const NO_OLDER: OlderMessages = { chatId: null, rows: [], available: false, state: "idle" };

/**
 * One durable run projected once. A settle keeps it while the run's receipt is unchanged
 * (renderer/lib/work-run-timeline-sync.ts) instead of re-reading and re-projecting the whole window.
 */
interface ProjectedWorkRun {
  receipt: InvocationRunReceipt;
  state: OneActivityState;
  steps: StreamStep[];
  durableAssistantId?: string;
  promptMessageId?: string;
}

function projectWorkRun(run: { receipt: InvocationRunReceipt; events: RunEventUi[]; lateRows?: readonly RunEventUi[] }): ProjectedWorkRun {
  // 복원은 자르지 않는다. 창은 원장 조회(eventsPerRun)가 이미 정한다 —
  // 여기서 한 번 더 자르면 그만큼이 산출물에서 사라진다.
  // A run longer than that window still owes its projection the outputs it wrote past it and its ending (`lateRows`,
  // lib/one-chat-outputs withLateRunRows): the answer anchor is the `mcp_final` row, which lies past the window of a long run.
  const state = projectOneActivityFromLedger(run.events, run.receipt, run.lateRows);
  const steps = mcpStepsFromLedger(run.events, 0);
  const durableAssistantId = durableAssistantMessageIdFromRun(ledgerWithSettleRows(run.events, run.lateRows));
  // Main may provide the exact prompt row that started this run; it places a run without an answer anchor.
  const promptMessageIdValue = [...run.events]
    .reverse()
    .find((event) => event.kind === "invoke_prompt_bound" && typeof event.payload?.promptMessageId === "string")
    ?.payload?.promptMessageId
    ?? [...run.events]
      .reverse()
      .find((event) => event.kind === "invoke_started" && typeof event.payload?.promptMessageId === "string")
      ?.payload?.promptMessageId;
  const promptMessageId = typeof promptMessageIdValue === "string" && promptMessageIdValue.trim()
    ? promptMessageIdValue.trim()
    : undefined;
  return {
    receipt: run.receipt,
    state,
    steps,
    ...(durableAssistantId ? { durableAssistantId } : {}),
    ...(promptMessageId ? { promptMessageId } : {}),
  };
}

/** Project every durable run through One's reducer before attaching it to its answer row. */
function workActivitiesByMessageFromProjections(
  history: readonly { id: string; role: string; createdAt?: string; durableMessageId?: string }[],
  projected: readonly ProjectedWorkRun[],
  begins?: string,
  page = false,
): HydratedWorkActivities {
  const byMessage = new Map<string, HydratedWorkActivity>();
  const unbound: UnboundHydratedWorkActivity[] = [];
  const answers = history.filter((entry) => entry.role === "assistant");
  const runs = [...projected]
    .filter((entry) => entry.receipt?.runId && entry.receipt.startedAt)
    .sort((a, b) => (
      a.receipt.startedAt.localeCompare(b.receipt.startedAt)
      || a.receipt.runId.localeCompare(b.receipt.runId)
    ));
  for (const run of runs) {
    const { state, steps, durableAssistantId, promptMessageId } = run;
    if (!hasOneActivityEvidence(state) && steps.length === 0) continue;
    const target = durableAssistantId
      ? answers.find((entry) => entry.id === durableAssistantId || entry.durableMessageId === durableAssistantId)
      : undefined;
    const activityRun = { runId: run.receipt.runId, state };
    // Older than the first message here: its answer is not loaded, not unknown. It used to end up as a row without an answer at the very end.
    if (!target && begins && run.receipt.startedAt < begins && !history.some((entry) => entry.id === promptMessageId)) continue;
    // A page that ends between a question and its answer: the answer is on the next one, and its work with it.
    if (!target && page && durableAssistantId) continue;
    if (!target) {
      // There is no safe answer anchor in this ledger schema. Preserve the
      // canonical run as its own explicitly unbound Work row instead of
      // attributing it to an answer selected by time or matching text. Main
      // may still provide the exact prompt row that started this run.
      const startedAt = Date.parse(run.receipt.startedAt);
      const finishedAt = run.receipt.finishedAt ? Date.parse(run.receipt.finishedAt) : NaN;
      unbound.push({
        run: activityRun,
        // A kept projection is shared across settles: every row gets its own array.
        steps: [...steps],
        startedAt: Number.isFinite(startedAt) ? startedAt : Date.now(),
        ...(Number.isFinite(finishedAt) ? { finishedAt } : {}),
        busy: run.receipt.status === "running" || run.receipt.status === "cancelling",
        ...(promptMessageId ? { promptMessageId } : {}),
      });
      continue;
    }
    const current = byMessage.get(target.id) ?? { runs: [], steps: [] };
    current.runs.push(activityRun);
    current.steps.push(...steps);
    byMessage.set(target.id, current);
  }
  return { byMessage, unbound };
}

function attachHydratedWorkProjections(
  messages: StreamMessage[],
  history: readonly { id: string; role: string; createdAt?: string; durableMessageId?: string }[],
  projected: readonly ProjectedWorkRun[],
  /** These messages are a page of a conversation: others come before and after them. */
  page = false,
): StreamMessage[] {
  // When these messages begin, if there are older ones; a full history read is cut at its first message.
  const begins = page || history.length >= WORK_HISTORY_ROWS ? history[0]?.createdAt : undefined;
  const hydrated = workActivitiesByMessageFromProjections(history, projected, begins, page);
  if (hydrated.byMessage.size === 0 && hydrated.unbound.length === 0) return messages;
  const attached = messages.map((message) => {
    const activity = hydrated.byMessage.get(message.id);
    if (!activity || activity.runs.length === 0) return message;
    const latest = activity.runs.at(-1)!;
    return {
      ...message,
      runId: latest.runId,
      activityState: latest.state,
      activityRuns: activity.runs,
      ...(activity.steps.length > 0
        ? { steps: [...(message.steps ?? []), ...activity.steps] }
        : {}),
    };
  });
  // An unbound run is deliberately a separate, empty-answer Work row. The
  // label is rendered by ChatStream so users can tell that its activity is
  // durable while the assistant message identity was unavailable.
  const unboundEntries = hydrated.unbound.map(({ run, steps, startedAt, finishedAt, busy, promptMessageId }) => ({
    promptMessageId,
    message: {
      id: `work-run:${run.runId}`,
      role: "agent" as const,
      text: "",
      runId: run.runId,
      activityState: run.state,
      activityRuns: [run],
      startedAt,
      ...(finishedAt != null ? { finishedAt } : {}),
      ...(busy ? { busy: true } : {}),
      unboundRun: true,
      ...(steps.length > 0 ? { steps } : {}),
    } satisfies StreamMessage,
  }));
  const anchoredUnbound = new Map<string, StreamMessage[]>();
  const unanchoredUnbound: StreamMessage[] = [];
  const knownMessageIds = new Set(attached.map((message) => message.id));
  for (const entry of unboundEntries) {
    if (entry.promptMessageId && knownMessageIds.has(entry.promptMessageId)) {
      const rows = anchoredUnbound.get(entry.promptMessageId) ?? [];
      rows.push(entry.message);
      anchoredUnbound.set(entry.promptMessageId, rows);
    } else {
      // Legacy rows without a Main-owned prompt anchor remain visible, but
      // cannot be placed into a specific transcript turn safely.
      unanchoredUnbound.push(entry.message);
    }
  }
  const ordered = attached.flatMap((message) => [
    message,
    ...(anchoredUnbound.get(message.id) ?? []),
  ]);
  return dedupeStreamMessages([...ordered, ...unanchoredUnbound]);
}

function hasHydratedWorkActivities(messages: StreamMessage[]): boolean {
  return messages.some((message) => (
    (message.activityRuns?.length ?? 0) > 0
    || Boolean(message.activityState && hasOneActivityEvidence(message.activityState))
  ));
}

function attachMcpStepsToLatestAgent(messages: StreamMessage[], steps: StreamStep[]): StreamMessage[] {
  if (steps.length === 0) return messages;
  let agentIndex = -1;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role === "agent") {
      agentIndex = i;
      break;
    }
  }
  if (agentIndex < 0) return messages;
  return messages.map((message, index) => index === agentIndex ? { ...message, steps } : message);
}

// 재진입(히스토리 재로드) 시 이미 답한 질문이 다시 '미답변'으로 보여 사용자가 재선택→중복 전송하는
// 버그를 막는다. answer 상태는 DB에 저장되지 않으므로(본문만 저장), 대화 순서로 복원한다:
// 질문을 가진 에이전트 메시지 '뒤에' 다른 메시지가 있으면 = 이미 답하고 대화가 진행된 것 → answered 처리.
// 답 라벨은 바로 뒤의 user 메시지에서 복원(멀티select 불릿 분해). 마지막 메시지의 질문만 미답으로 남긴다.
/** 답변 확정 영수증 로드 — 실패는 빈 맵(영수증은 보강 정보, 히스토리 표시를 막지 않는다). */
async function fetchCommittedReplies(
  api: ReturnType<typeof ipc>,
  chatId: string,
): Promise<Map<string, { reply: string; continuationRunId?: string }>> {
  try {
    const rows = await api?.confirm?.committedAnswers?.(chatId);
    return new Map((rows ?? []).map((row) => [row.sourceMessageId, {
      reply: row.reply,
      continuationRunId: row.continuationRunId,
    }]));
  } catch {
    return new Map();
  }
}

function restoreAnsweredQuestions(
  messages: StreamMessage[],
  committedReplies?: Map<string, { reply: string; continuationRunId?: string }>,
): StreamMessage[] {
  return messages.map((msg, i) => {
    if (!msg.questions || msg.questions.length === 0) return msg;
    // Current assistant question + committed receipt means Main accepted the
    // choice but no continuation user turn became durable. Reopen with the
    // exact saved reply instead of losing it or inventing a second answer.
    const committed = committedReplies?.get(msg.id);
    const committedReply = committed?.reply.trim() ?? "";
    const superseded = messages.slice(i + 1).some((later) =>
      later.role === "user" || (later.role === "agent" && Boolean(later.questions?.length)),
    );
    if (!superseded) {
      return committedReply ? {
        ...msg,
        pendingCommittedReply: committedReply,
        pendingContinuationRunId: committed?.continuationRunId,
        pendingContinuationAutoResume: Boolean(committed?.continuationRunId),
      } : msg;
    }
    if (committedReply) {
      // Saved while a run was going, then a newer question came before the answer's turn started (no owner row after
      // it): the answer was never delivered. Keep it pending; delivery sends it (as a new message, since its question
      // was replaced) instead of closing it as answered.
      const ownerSpokeAfter = messages.slice(i + 1).some((later) => later.role === "user");
      if (!ownerSpokeAfter && committed?.continuationRunId) {
        return {
          ...msg,
          questions: msg.questions.map((q) => q.answer?.length ? q : { ...q, answer: ["✓"] }),
          pendingCommittedReply: committedReply,
          pendingContinuationRunId: committed.continuationRunId,
          pendingContinuationAutoResume: true,
        };
      }
      // An accepted receipt proves the batch was answered, not how arbitrary
      // free text should be split back into questions. Preserve that boundary.
      return {
        ...msg,
        questions: msg.questions.map((q) => q.answer?.length ? q : { ...q, answer: ["✓"] }),
      };
    }
    const nextUser = i >= messages.length - 1
      ? undefined
      : messages.slice(i + 1).find((m) => m.role === "user");
    /*
     * ★질문 뒤에 앱이 붙인 말풍선(아직 답을 기다린다 등)만 있고 사람 메시지가 없으면 질문은 살아 있다.
     *   예전에는 "마지막 메시지가 아니면" 무조건 ✓ 로 잠가, 호스트 말풍선 한 줄에 Work 질문 시트가
     *   사라졌다(격리 앱 실측 2026-09-27). Main 의 규칙(electron/confirm pendingQuestionMessage:
     *   뒤에 사용자 메시지가 없고 확정 답이 없으면 산다)과 같게 맞춘다.
     */
    if (!nextUser) return msg;
    // 질문 시트 배치 스캐폴드("질문: …\n선택: …\n답변: …" 청크의 \n\n join — composeQuestionReply와 짝)만 이 질문의 답이다.
    // 사람이 입력창에 따로 쓴 말은 새 메시지다: 질문은 답 없이 닫히고, 그 말이 답으로 그려지지 않는다.
    return { ...msg, questions: questionsAfterOwnerReply(msg.questions, nextUser.text ?? "") };
  });
}


/**
 * ★IPC 목록은 배열로 못박고 들어온다.
 *
 * 실측(2026-08-08, 실렌더 검증): `pendingHubApprovals()` 가 null 을 돌려주자
 * 렌더에서 `.filter` 가 던져 **ErrorBoundary 가 작업 화면을 통째로 대체**했다
 * (전역 오류 폴백). `.catch()` 는 거절만 막고 null **반환**은 못 막는다.
 * 목록 하나가 비었다고 채팅 전체가 사라지면 안 된다 — 그 부분만 비운다.
 */
function asList<T>(value: T[] | null | undefined): T[] {
  return Array.isArray(value) ? value : [];
}

export default function ChatPageWrapper() {
  // useSearchParams는 Suspense boundary를 요구함 (Next 15)
  return (
    <Suspense fallback={null}>
      <ChatPage />
    </Suspense>
  );
}

export interface WorkChatSurfaceProps {
  chatId: string;
  embedded?: boolean;
  onResumeChat?: (id: string) => void;
  onNewSession?: (title?: string) => void | Promise<void>;
  /**
   * Space shows several Work chats at once; the detached screen follows ONE of them (module singleton `bindAgentScreenScope`).
   * Only the focused pane passes true. Everything else (default true) is the single-chat screen it always was.
   */
  scopeActive?: boolean;
  /**
   * The first message of a Work session started from the New chat start screen (F-D6). Sent once, as a typed message would be, when the new chat has
   * loaded and has no messages; nothing is sent for a chat that already has any.
   */
  startPrompt?: FirstMessage | null;
}

/** The same Work harness, admission, history and composer with an explicit owning chat. */
export function WorkChatSurface({ chatId, embedded = false, onNewSession, onResumeChat, scopeActive = true, startPrompt = null }: WorkChatSurfaceProps) {
  return <Suspense fallback={null}><ChatPage key={chatId} externalChatId={chatId} embedded={embedded} onNewSession={onNewSession} onResumeChat={onResumeChat} scopeActive={scopeActive} startPrompt={startPrompt}/></Suspense>;
}

function ChatPage({ externalChatId, embedded = false, onNewSession, onResumeChat, scopeActive = true, startPrompt = null }: { externalChatId?: string; embedded?: boolean; onResumeChat?: (id: string) => void; onNewSession?: (title?: string) => void | Promise<void>; scopeActive?: boolean; startPrompt?: FirstMessage | null } = {}) {
  const routeSearchParams = useSearchParams();
  // An embedded surface owns its identity. Finance URL parameters cannot start or retarget a Work turn.
  const searchParams = useMemo(() => externalChatId === undefined ? routeSearchParams : new URLSearchParams(), [externalChatId, routeSearchParams]);
  const queryChatId = externalChatId ?? searchParams.get("id") ?? "";
  const requestedFocusMessageId = searchParams.get("focus")?.trim() || null;
  const requestedTaskId = searchParams.get("task") ?? "";
  const [validatedTaskTarget, setValidatedTaskTarget] = useState<{
    taskId: string;
    chatId: string;
  } | null>(null);
  // Bind the resolution to the exact requested Task. Navigating A→B must fail
  // closed immediately instead of rendering A for one frame while B resolves.
  const validatedTaskChatId = requestedTaskId
    ? validatedTaskTarget?.taskId === requestedTaskId
      ? validatedTaskTarget.chatId
      : null
    : "";
  const chatId = requestedTaskId ? (validatedTaskChatId ?? "") : queryChatId;
  useLayoutEffect(() => (scopeActive ? bindAgentScreenScope(chatId || null) : undefined), [chatId, scopeActive]);
  const surfaceParam = searchParams.get("surface") ?? "";
  // 홈 composer가 ?prompt=...로 첫 메시지를 실어서 보내면 자동 전송 (한 번만)
  const seedPrompt = searchParams.get("prompt") ?? "";
  const seedPermission = parsePermission(
    searchParams.get("permission") ?? searchParams.get("permissions"),
  );
  const router = useRouter();
  const { t, locale } = useT();
  const draftRequest = useContext(WorkChatDraftContext);
  const [chat, setChat] = useState<Chat | null>(null);
  const [embeddedLoadFailed, setEmbeddedLoadFailed] = useState(false);
  const [goalContext, setGoalContext] = useState<ChatGoalContext | null>(null);
  const [goalContextStale, setGoalContextStale] = useState(false);
  const [agent, setAgent] = useState<InstalledAgent | null>(null);
  const [allAgents, setAllAgents] = useState<InstalledAgent[]>([]);
  const [hubBookmarks, setHubBookmarks] = useState<HubAgentBookmark[]>([]);
  const [allFirms, setAllFirms] = useState<InstalledFirm[]>([]);
  const [allProjects, setAllProjects] = useState<Project[]>([]);
  const [allEnvKeys, setAllEnvKeys] = useState<string[]>([]);
  const [allGeneratedApps, setAllGeneratedApps] = useState<AppFactoryAppRecord[]>([]);
  const [installedPlugins, setInstalledPlugins] = useState<InstalledMcpServer[]>([]);
  const [pendingHubApprovals, setPendingHubApprovals] = useState<Array<{
    serverId: string;
    slug: string;
    serverName: string;
    command: string | null;
    args: string[];
    envKeys: string[];
  }>>([]);
  /** 이번 화면에서 "나중에"를 누른 항목 — 같은 카드가 계속 뜨면 내용을 안 읽고 닫는다. */
  const [dismissedHubApprovals, setDismissedHubApprovals] = useState<Set<string>>(new Set());
  const [firm, setFirm] = useState<InstalledFirm | null>(null);
  const [resolvedOrg, setResolvedOrg] = useState<ResolvedOrg | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [messages, setMessages] = useState<StreamMessage[]>([]);
  const messagesNowRef = useRef<StreamMessage[]>(messages);
  messagesNowRef.current = messages;
  // The messages before the newest 200 (lib/work-older-messages.ts). The cursor is the first stored message read so far.
  const [older, setOlder] = useState<OlderMessages>(NO_OLDER);
  const olderCursorRef = useRef<{ chatId: string; cursor: import("@shared/types").ChatMessagesCursor } | null>(null);
  // The work read when the conversation was opened. A settle attaches that of the newest 40 runs only: answers of runs before them, and
  // those that newer runs push out of the 40, keep theirs from here.
  const [earlierWork, setEarlierWork] = useState<{ chatId: string; rows: StreamMessage[] } | null>(null);
  const allMessages = useMemo(() => {
    const rows = older.chatId === chatId && older.rows.length ? withOlderRows(older.rows, messages) : messages;
    return earlierWork?.chatId === chatId ? withOlderWork(rows, earlierWork.rows) : rows;
  }, [chatId, messages, older, earlierWork]);
  const previousRowsRef = useRef<{ chatId: string; messages: StreamMessage[] }>({ chatId, messages });
  useLayoutEffect(() => {
    const previous = previousRowsRef.current;
    previousRowsRef.current = { chatId, messages };
    if (previous.chatId !== chatId || previous.messages === messages || olderCursorRef.current?.chatId !== chatId) return;
    const left = rowsLeftBehind(previous.messages, messages);
    if (left.length) setOlder((now) => ({ ...now, chatId, rows: now.rows.length ? withOlderRows(now.rows, left) : left }));
  }, [chatId, messages]);
  const hydratedChatFileGroupsRef = useRef(new Map<string, ChatFileItem[]>());
  useEffect(() => {
    hydratedChatFileGroupsRef.current.clear();
  }, [chatId]);
  useEffect(() => {
    if (!chatId) return;
    const bridge = chatFilesBridge();
    if (!bridge) return;
    const groupIds = [...new Set(allMessages.flatMap((message) => message.chatFileGroupIds ?? []))]
      .filter((groupId) => !hydratedChatFileGroupsRef.current.has(groupId));
    if (groupIds.length === 0) return;
    let cancelled = false;
    void Promise.all(groupIds.map(async (groupId) => {
      const stored = await bridge.listGroup({ chatId, groupId });
      const provenance = allMessages.some((message) => message.role === "agent" && message.chatFileGroupIds?.includes(groupId))
        ? "agent-output"
        : "user-attachment";
      return [groupId, stored.map((file) => chatFileItem(file, provenance))] as const;
    })).then((groups) => {
      if (cancelled) return;
      for (const [groupId, files] of groups) hydratedChatFileGroupsRef.current.set(groupId, files);
      transcriptRevisionRef.current += 1;
      const withFiles = (rows: StreamMessage[]) => rows.map((message) => {
        const files = (message.chatFileGroupIds ?? []).flatMap((groupId) => hydratedChatFileGroupsRef.current.get(groupId) ?? []);
        return files.length > 0 ? { ...message, chatFiles: files } : message;
      });
      setMessages(withFiles);
      setOlder((now) => (now.rows.some((row) => row.chatFileGroupIds?.length) ? { ...now, rows: withFiles(now.rows) } : now));
    }).catch(() => {
      if (!cancelled) setSessionNotice(locale === "ko" ? "첨부 파일 기록을 불러오지 못했습니다." : "Attachment records could not be loaded.");
    });
    return () => { cancelled = true; };
  }, [chatId, locale, allMessages]);
  // A chat transition renders once with the previous transcript while the new
  // history is loading. Rich-output auto-restore must wait for the current
  // chat's snapshot, or the previous chat's latest artifact can briefly appear
  // in the new chat.
  const [hydratedChatId, setHydratedChatId] = useState<string | null>(null);
  const currentChatIdRef = useRef(chatId);
  const chatGenerationRef = useRef(0);
  if (currentChatIdRef.current !== chatId) {
    currentChatIdRef.current = chatId;
    chatGenerationRef.current += 1;
  }
  const chatGeneration = chatGenerationRef.current;
  const chatMountedRef = useRef(true);
  useEffect(() => {
    chatMountedRef.current = true;
    return () => { chatMountedRef.current = false; };
  }, []);
  // A -> B -> A is a new view even though the chat id matches again. Pending
  // IPC may settle durably for the old view, but must not mutate the new one.
  const isCurrentChat = useCallback(() => chatMountedRef.current
    && currentChatIdRef.current === chatId
    && chatGenerationRef.current === chatGeneration, [chatId, chatGeneration]);
  const [busy, setBusy] = useState(false);
  const [cancelPending, setCancelPending] = useState(false);
  // Every renderer-owned transcript mutation advances this clock. Async
  // history reads capture it before requesting a snapshot and may replace the
  // screen only while it is unchanged. Without this monotonic guard, a stale
  // history Promise that started before `final` could resolve after `final`
  // and erase the answer the user had already seen.
  const transcriptRevisionRef = useRef(0);
  /** Goes up when the person clears the history: a read that began before must not put the cleared messages back. */
  const historyClearedRef = useRef(0);
  // Per-run Work projections of this chat, kept with the receipt each came from: a settle re-reads only changed runs.
  const workRunProjectionsRef = useRef<WorkRunProjectionCache<ProjectedWorkRun> | null>(null);
  const loadOlderMessages = useCallback(async () => {
    const api = ipc(), at = olderCursorRef.current;
    if (!api || !at || at.chatId !== chatId) return;
    const wanted = () => isCurrentChat() && olderCursorRef.current === at;
    setOlder((now) => ({ ...now, state: "loading" }));
    try {
      const page = await api.chats.messagesPage({ chatId, limit: WORK_OLDER_PAGE, before: at.cursor, conversation: true });
      const first = page.messages[0];
      // The work of these answers is read before they are shown: added later it would move what is being read.
      const work = first ? await completeWorkRunProjections({ chatId, cache: workRunProjectionsRef.current ?? { chatId, runs: new Map() }, project: projectWorkRun, wanted,
        window: async () => (page.runs ?? []).map((receipt) => ({ receipt, events: [] })),
        events: (runId) => api.runLedger.events(runId, WORK_TIMELINE_EVENTS_PER_RUN),
        lateRows: (entries) => withLateRunRows(api, entries, WORK_TIMELINE_EVENTS_PER_RUN) }).catch(() => null) : null;
      if (!wanted()) return;
      if (!first?.createdAt) { setOlder((now) => ({ ...now, available: false, state: "idle" })); return; }
      olderCursorRef.current = { chatId, cursor: { id: first.id, createdAt: first.createdAt } };
      setOlder((now) => {
        const next = now.rows[0] ?? messagesNowRef.current[0], rows = withoutInterruptedAnswers(page.messages).map(historyEntryToStreamMessage);
        // A question at the end of the page was answered, or left, by what follows it.
        const read = restoreAnsweredQuestions(next ? [...rows, next] : rows).slice(0, rows.length);
        const full = attachHydratedWorkProjections(read, page.messages, work?.projections ?? [], true);
        return { chatId, rows: now.rows.length ? withOlderRows(full, now.rows) : full, available: page.hasOlder, state: "idle" };
      });
    } catch {
      if (wanted()) setOlder((now) => ({ ...now, state: "failed" }));
    }
  }, [chatId, isCurrentChat]);
  const olderControl = useMemo(() => ({ available: older.chatId === chatId && older.available, state: older.state, load: () => void loadOlderMessages() }), [chatId, loadOlderMessages, older]);

  useEffect(() => {
    const api = ipc();
    const chatId = chat?.id;
    const goalId = chat?.goalId;
    setGoalContext(null);
    setGoalContextStale(false);
    if (!api || !chatId || !goalId || goalId === "pending") return;
    let cancelled = false;
    let readVersion = 0;
    let observedRunId: string | undefined;
    const refreshGoal = () => {
      const version = ++readVersion;
      void api.chats.getGoalContext(chatId)
      .then((context) => {
        if (cancelled || version !== readVersion) return;
        observedRunId = context?.runId;
        setGoalContext(context);
        setGoalContextStale(false);
      })
      .catch((cause) => {
        if (cancelled || version !== readVersion) return;
        /*
         * ★"목표가 없다" 와 "목표를 못 읽었다" 는 다르다 (실측 2026-09-08).
         *   예전에는 읽기가 실패해도 그냥 null 을 넣었다. 그러면 대화에 목표 번호가
         *
         *   "goal 설정했는데 안 걸린다" 가 이 모습이다.
         *   값은 그대로 비우되(모르는 것을 지어내지 않는다), 못 읽었다는 사실은 말한다.
         */
        setGoalContext(null);
        setGoalContextStale(true);
        const raw = detailForUser(cause);
        setSessionNotice(locale === "ko"
          ? `목표 상태를 읽지 못했습니다${raw ? `: ${raw}` : ""}. 목표는 그대로 있을 수 있습니다 — 잠시 뒤 다시 열어 확인해 주세요.`
          : `The goal state could not be read${raw ? `: ${raw}` : ""}. The goal may still be set. Reopen this chat in a moment to check.`);
      });
    };
    // Verification settles after the model's final message. The goal ID can
    // stay the same while its run becomes blocked or starts a successor.
    const unsubscribe = ipcEvents()?.onStoreChanged?.((change) => {
      if (change.entity === "long-run" && change.id === observedRunId) refreshGoal();
    });
    refreshGoal();
    return () => { cancelled = true; unsubscribe?.(); };
  }, [chat?.goalId, chat?.id, locale]);

  // A Task deep link is authoritative. Resolve it through Main before loading
  // Work so a stale or mismatched chat query can never open another Task.
  useEffect(() => {
    if (!requestedTaskId) {
      setValidatedTaskTarget(null);
      return;
    }
    let cancelled = false;
    const api = ipc();
    if (!api) return;
    void api.tasks.get(requestedTaskId).then((task) => {
      if (cancelled) return;
      if (!task?.projectId && task?.originSurface !== "work") {
        setValidatedTaskTarget({ taskId: requestedTaskId, chatId: "" });
        router.replace(`/one?task=${encodeURIComponent(requestedTaskId)}`);
        return;
      }
      const originChatId = task?.originChatId ?? "";
      setValidatedTaskTarget({ taskId: requestedTaskId, chatId: originChatId });
      if (originChatId && originChatId !== queryChatId) {
        router.replace(`/workspace/task?id=${encodeURIComponent(originChatId)}&task=${encodeURIComponent(requestedTaskId)}`);
      } else if (!originChatId) {
        router.replace("/one");
      }
    }).catch(() => {
      if (!cancelled) {
        setValidatedTaskTarget({ taskId: requestedTaskId, chatId: "" });
        router.replace("/one");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [queryChatId, requestedTaskId, router]);

  // 화면에 복원된 대화 기록의 논리적 분량만 표시한다. 실제 모델 물리창 점유율은
  // CLI/BYOK별 시스템 프롬프트·툴·출력 예약과 compaction 뒤에야 정해지므로 가짜
  // 100k 분모나 퍼센트를 만들지 않는다.
  // 스트리밍 델타마다 전 메시지를 다시 합산하지 않는다 — 마지막 메시지만 매번, 나머지는 개수가 바뀔 때만.
  const settledTokens = useMemo(() => {
    return messages.slice(0, -1).reduce((acc, msg) => acc + (msg.tokens ?? Math.floor((msg.text?.length || 0) / 4)), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.length, messages[messages.length - 2]?.id]);
  const lastMessage = messages[messages.length - 1];
  const currentTokens = settledTokens + (lastMessage ? (lastMessage.tokens ?? Math.floor((lastMessage.text?.length || 0) / 4)) : 0);
  // 멀티 에이전트 실시간 텔레메트리 — 속성(agentId) 이벤트로 채워지는 네트워크 패널 상태.
  const [liveAgents, setLiveAgents] = useState<Record<string, LiveAgent>>({});
  const [netTimeline, setNetTimeline] = useState<NetTimelineItem[]>([]);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const subRef = useRef<(() => void) | null>(null);
  const seededRef = useRef<string>("");
  // A bookmark event can land while the initial chat metadata snapshot is still in flight.
  // Only the newest bookmark read may replace optimistic state, and a transient read failure
  // must not masquerade as an empty bookmark list.
  const hubBookmarkGenerationRef = useRef(0);
  const agentRosterGenerationRef = useRef(0);
  const refreshHubBookmarks = useCallback(async () => {
    const api = ipc();
    if (!api) return;
    const generation = ++hubBookmarkGenerationRef.current;
    try {
      const bookmarks = await api.marketplace.bookmarks();
      if (hubBookmarkGenerationRef.current === generation) setHubBookmarks(asList(bookmarks));
    } catch {
      // Preserve the last known/optimistic state until a later durable read succeeds.
    }
  }, []);
  // 활성 런타임/모델 — 헤더 칩 표시 + BYOK 인라인 모델 변경. 진행 중 실행의 runId(취소용).
  const [activeRuntime, setActiveRuntime] = useState<RuntimeStatus | null>(null);
  // The AI that actually answered after a runtime fallback. Only the usage banner reads it (the saved pin is never touched):
  // it must not keep warning about the AI the run already moved off.
  const [fallbackRuntime, setFallbackRuntime] = useState<RuntimeStatus | null>(null);
  // The AI that ran the latest turn, as Main recorded it (OneRuntimeChips reads it once and reports it here). When it is not the AI the pin asks for, the usage
  // banner speaks of the AI that answered, not of the one the run already moved off (L3 S1 D4: "Codex limit" over an answer that ran on Claude Code).
  const [observedRun, setObservedRun] = useState<ObservedComposerRun | null>(null);
  const [selectionSendWaiting, setSelectionSendWaiting] = useState(false);
  const runIdRef = useRef<string | null>(null);
  // Whether this chat was in the last activeChats broadcast. Lets the view see
  // an active -> inactive transition for runs it did not start itself.
  const activeChatSeenRef = useRef(false);
  const lastRunIdRef = useRef<string | null>(null);
  const lastFinalRunIdRef = useRef<string | null>(null);
  // 프롬프트 저장소 seedOnly 프리필 — 자동 전송 없이 입력창에만 채울 텍스트.
  const [browserDraftRequest, setBrowserDraftRequest] = useState<{
    id: string; chatId: string; text: string; recovered?: { files: StoredChatFile[]; images?: ImageAttachment[] };
  } | null>(null);
  const [messageReply, setMessageReply] = useState<MessageReply | null>(null);
  useEffect(() => setMessageReply(null), [chatId]);
  const [composerPrefill, setComposerPrefill] = useState<string | null>(null);
  const [workStartRecoveryTarget, setWorkStartRecoveryTarget] = useState<WorkStartRecoveryTarget | null>(null);
  const consumedWorkDraftIds = useRef(new Set<string>());
  useEffect(() => {
    if (chat?.id !== chatId || !agent
      || !draftRequest?.text.trim() || consumedWorkDraftIds.current.has(draftRequest.id)) return;
    consumedWorkDraftIds.current.add(draftRequest.id);
    // Reuse ChatInput's append-only draft port: preserve typed text, never start a turn.
    setBrowserDraftRequest({ id: `work-draft:${draftRequest.id}`, chatId, text: draftRequest.text });
    // The screen's own gesture names the workflow this conversation's next turn carries: typed data recorded in Main, never words in the draft.
    if (draftRequest.capability) {
      const harness = (window as unknown as { agentlas?: { harness?: { call: (operation: string, args?: Record<string, unknown>) => Promise<unknown> } } }).agentlas?.harness;
      void harness?.call("turn.capability.request", { chatId, plugin: draftRequest.capability.plugin, workflow: draftRequest.capability.workflow }).catch(() => undefined);
    }
    draftRequest.onConsumed();
  }, [chatId, chat?.id, agent, draftRequest]);
  // 델타 partial 누적 버퍼 — main이 증분만 보내므로 여기서 전문을 재조립한다.
  // 리셋 지점: 채팅 전환 / 새 실행 시작 / final·error / 전문(text) 이벤트 수신.
  const partialTextRef = useRef("");
  // 표시 좌표계 본문 길이 — partial마다 extractQuestions+stripMultimodalSetup 적용 후 길이를
  // 기록해 도구 인터리브 앵커(anchorTextLen)가 렌더 텍스트와 같은 좌표계를 쓰게 한다.
  // (raw 버퍼 길이를 쓰면 ask fence/멀티모달 마커 제거만큼 앵커가 뒤로 밀린다)
  const processedTextLenRef = useRef(0);
  // Only a run that actually used Browser / Computer Use may auto-minimize the
  // floating screen. Ordinary chat completions must not close a view the user
  // opened manually.
  const computerUseActiveRef = useRef(false);
  // runId가 도착하기 전(invoke:run 왕복 중)에 Stop을 누른 경우를 기억 — 도착 즉시 취소한다.
  const cancelRequestedRef = useRef(false);
  const recapGenerationRef = useRef(0);
  // 실행 중 steering — busy일 때 엔터로 들어온 메시지를 큐에 쌓고, 현재 턴이 끝나면 순서대로 전송한다.
  const steerQueueRef = useRef<
    Array<{
      text: string;
      optimisticMessageId: string;
      intentId?: string;
      acknowledged?: boolean;
      opts?: {
        images?: ImageAttachment[];
        files?: ChatFileDraft[];
        recoveredFiles?: StoredChatFile[];
        permissions?: PermissionLevel;
        planMode?: boolean;
        goalMode?: boolean;
        appsGenerateMode?: boolean;
        /** Explicit @ calls apply only to this queued turn and never rebind the task. */
        taskForceTargets?: OrchestrationTarget[];
        sessionRouting?: boolean;
        stormbreakerMode?: boolean;
      };
    }>
  >([]);
  const cancelRollbackSteersRef = useRef<(typeof steerQueueRef)["current"] | null>(null);
  const [queuedSteers, setQueuedSteers] = useState<string[]>([]);
  const [followupStates, setFollowupStates] = useState(() => new Map<string, StreamMessage["ownerInputState"]>());
  const [workFollowupDrafts, setWorkFollowupDrafts] = useState<OneFollowupIntent[]>([]);
  const workFollowupDraftsRef = useRef<OneFollowupIntent[]>([]);
  const workFollowupReviewIdsRef = useRef(new Set<string>());
  const workFollowupNoticeRef = useRef<{ intentId: string; text: string } | null>(null);
  // The owner's message is its presentation, as in One. Delivery receipts and
  // retained local copies are internal custody, never a second send action.
  const workFollowupOptimisticIds = useCallback(() => new Set([
    ...steerQueueRef.current.map(item => item.optimisticMessageId),
    ...workFollowupDraftsRef.current.map(item => `steer:${item.intentId}`),
  ]), []);
  const refreshWorkFollowupDrafts = useCallback(() => {
    if (!chatId || !isCurrentChat()) return;
    try {
      const drafts = readOneFollowupOutbox(window.localStorage, chatId).filter(item => item.request.oneMode !== true);
      workFollowupDraftsRef.current = drafts;
      setWorkFollowupDrafts(current => JSON.stringify(current) === JSON.stringify(drafts) ? current : drafts);
    } catch {
      setSessionNotice(locale === "ko" ? "저장된 추가 지시를 읽지 못했습니다. 기존 저장 내용은 유지했습니다." : "Saved follow-ups could not be read. Their stored contents were retained.");
    }
  }, [chatId, isCurrentChat, locale]);
  const applyWorkFollowupReceipt = useCallback((intent: OneFollowupIntent, receipt: InvocationSteerResult | null) => {
    // A previous read may finish after the stop was reconciled. Don't resurrect its queue badge.
    if ((receipt?.status === "queued" || receipt?.status === "draining") && isCurrentChat()
        && intent.chatId === chatId && workFollowupReviewIdsRef.current.has(intent.intentId)) return false;
    const accepted = !!receipt && ["queued", "draining", "started"].includes(receipt.status ?? "");
    // Queued/draining may become restart-held before execution. Keep the original
    // locally until Main confirms started; acceptance alone must not delete its custody.
    if (receipt?.status === "started") {
      try { removeOneFollowupIntent(window.localStorage, intent.chatId, intent.intentId); }
      catch { /* Main accepted it; a local cleanup failure cannot undo that receipt. */ }
    }
    if (!isCurrentChat() || intent.chatId !== chatId) return accepted;
    // Both delivery and reconciliation have verified the chat, intent and prompt hash.
    if (receipt?.intentId === intent.intentId && receipt.queuedRequestId === "owner:" + intent.intentId) {
      const state = workReceiptState(receipt);
      setFollowupStates(previous => {
        const prior = previous.get(intent.intentId);
        if (prior === state || prior === "withdrawn" || prior === "delivered") return previous;
        return new Map(previous).set(intent.intentId, state);
      });
    }
    const ownedNotice = workFollowupNoticeRef.current;
    if (receipt && ownedNotice?.intentId === intent.intentId) {
      workFollowupNoticeRef.current = null;
      setSessionNotice(current => current === ownedNotice.text ? null : current);
    }
    if (["held", "failed", "cancelled"].includes(receipt?.status ?? "")) workFollowupReviewIdsRef.current.add(intent.intentId);
    const item = steerQueueRef.current.find(item => item.intentId === intent.intentId);
    if (item) item.acknowledged = accepted;
    if (receipt?.status === "started") steerQueueRef.current = steerQueueRef.current.filter(item => item.intentId !== intent.intentId);
    const queued = steerQueueRef.current.filter(item => item.acknowledged !== false).map(item => parseChatFileMessage(item.text).visibleText);
    setQueuedSteers(current => current.length === queued.length && current.every((text, index) => text === queued[index]) ? current : queued);
    if (receipt?.status === "started") refreshWorkFollowupDrafts();
    return accepted;
  }, [chatId, isCurrentChat, refreshWorkFollowupDrafts]);
  const dispatchWorkFollowup = useCallback(async (intent: OneFollowupIntent, options: WorkFollowupDeliveryOptions = {}) => {
    const api = ipc();
    const receipt = api ? await deliverWorkFollowupIntent(api, intent, options) : null;
    const accepted = applyWorkFollowupReceipt(intent, receipt);
    if (isCurrentChat() && intent.chatId === chatId) {
      if (!accepted && !receipt && intent.request.fileGroupId && !intent.autoDeliveryPaused) {
        const notice = locale === "ko" ? "첨부 전달 여부를 확인 중입니다. 다시 보내지 않았습니다." : "Checking delivery of the attachments. The message was not resent.";
        workFollowupNoticeRef.current = { intentId: intent.intentId, text: notice };
        setSessionNotice(notice);
      } else if (receipt && workReceiptState(receipt) !== "withdrawn" && ["held", "failed", "cancelled"].includes(receipt.status ?? "")) {
        // Three different facts, three sentences: the owner's own Stop is a stop, not a failure; a held direction was saved but its delivery
        // was not confirmed (so it is never sent twice); only a failed one "could not run".
        const notice = receipt.status === "cancelled"
          ? (locale === "ko"
            ? "추가 지시를 중지했습니다. 보낸 내용은 대화에 남아 있습니다."
            : "The follow-up was stopped. Your message remains in the conversation.")
          : receipt.status === "held"
            ? (locale === "ko"
              ? "추가 지시는 저장됐지만 전달됐는지 확인되지 않아 다시 보내지 않았습니다. 보낸 내용은 대화에 남아 있습니다."
              : "The follow-up is saved, but its delivery was not confirmed, so it was not sent again. Your message remains in the conversation.")
            : (locale === "ko"
              ? "추가 지시를 실행하지 못했습니다. 보낸 내용은 대화에 남아 있습니다."
              : "The follow-up could not run. Your message remains in the conversation.");
        workFollowupNoticeRef.current = { intentId: intent.intentId, text: notice };
        setSessionNotice(notice);
      }
    }
    return receipt;
  }, [applyWorkFollowupReceipt, chatId, isCurrentChat, locale]);
  const pumpWorkFollowups = useCallback(async () => {
    const api = ipc();
    if (!api || !chatId || !isCurrentChat()) return;
    await pumpWorkFollowupIntents(api, chatId,
      workFollowupDraftsRef.current.filter(item => !workFollowupReviewIdsRef.current.has(item.intentId)),
      applyWorkFollowupReceipt, isCurrentChat);
  }, [chatId, isCurrentChat, applyWorkFollowupReceipt]);
  useEffect(() => {
    if (!chatId || workFollowupDrafts.length === 0) return;
    const api = ipc(), events = ipcEvents();
    if (!api || !events) return;
    let disposed = false, checking = false, changedWhileChecking = false;
    let fingerprint: string | null = null;
    const onLifecycle = async () => {
      if (checking) { changedWhileChecking = true; return; }
      checking = true;
      try {
        do {
          changedWhileChecking = false;
          const attached = await api.invoke.attach(chatId, { includeEvents: false });
          if (disposed || !isCurrentChat()) return;
          const next = `${attached?.runId ?? "idle"}:${attached?.queuedSteers?.map(item => item.id).join(",") ?? ""}`;
          if (next !== fingerprint) { fingerprint = next; await pumpWorkFollowups(); }
        } while (changedWhileChecking && !disposed);
      } catch { /* Preserve originals when the lifecycle snapshot is unavailable. */ }
      finally { checking = false; }
    };
    const unsubscribe = events.onActiveChats(() => { void onLifecycle(); });
    void onLifecycle();
    return () => { disposed = true; unsubscribe(); };
  }, [chatId, workFollowupDrafts.length > 0, isCurrentChat, pumpWorkFollowups]);
  useEffect(() => { if (!busy) void pumpWorkFollowups(); }, [busy, pumpWorkFollowups]);
  const restoreWorkFollowupQueue = useCallback((attached: Awaited<ReturnType<NonNullable<ReturnType<typeof ipc>>["invoke"]["attach"]>>) => {
    if (!isCurrentChat() || !attached?.queuedSteers) return;
    const restored = attached.queuedSteers.map(item => {
      // Both hosts prefix the same composer intent. Keep embedded colons intact.
      const intentId = /^(?:native-)?owner:(.+)$/.exec(item.id)?.[1];
      return { text: item.text, optimisticMessageId: `steer:${intentId ?? item.id}`, intentId,
        acknowledged: item.recoveryState !== "held" };
    });
    const ids = new Set(restored.map(item => item.optimisticMessageId));
    steerQueueRef.current = [...restored, ...steerQueueRef.current.filter(item => item.acknowledged === false && !ids.has(item.optimisticMessageId))];
    setQueuedSteers(steerQueueRef.current.filter(item => item.acknowledged !== false).map(item => parseChatFileMessage(item.text).visibleText));
    if (restored.length) {
      transcriptRevisionRef.current += 1;
      setMessages(current => {
        const existing = new Set(current.map(message => message.id));
        const stored = new Set(current.filter(row => row.role === "user" && row.durableMessageId)
          .map(row => row.clientIntentId));
        return [...current, ...restored.filter(item => !existing.has(item.optimisticMessageId)
          && !(item.intentId && stored.has(item.intentId))).map(item => historyEntryToStreamMessage({
          id: item.optimisticMessageId, role: "user", clientIntentId: item.intentId, text: item.text,
        }))];
      });
    }
  }, [isCurrentChat]);
  useEffect(() => { refreshWorkFollowupDrafts(); }, [refreshWorkFollowupDrafts]);
  useEffect(() => {
    if (!chatId || workFollowupDrafts.length === 0) return;
    let disposed = false, checking = false, checkAgain = false;
    const check = async () => {
      const api = ipc();
      if (!api || disposed || document.hidden) return;
      if (checking) { checkAgain = true; return; }
      checking = true;
      try {
        for (const intent of workFollowupDraftsRef.current.filter(item => item.chatId === chatId && !workFollowupReviewIdsRef.current.has(item.intentId))) {
          const receipt = await api.invoke.steerReceipt({ chatId, intentId: intent.intentId }).catch(() => null);
          if (disposed) return;
          if (await workFollowupReceiptMatches(intent, receipt) && !disposed) applyWorkFollowupReceipt(intent, receipt);
        }
      } catch { /* Read failures retain the immutable local intent. */ }
      finally {
        checking = false;
        if (checkAgain && !disposed) { checkAgain = false; void check(); }
      }
    };
    void check();
    // The steer's receipt changes when Main settles it (a store signal of this conversation); one safety net, no 5 s loop (R3-I13).
    const off = watchChat(chatId, () => { void check(); });
    document.addEventListener("visibilitychange", check);
    return () => { disposed = true; off(); document.removeEventListener("visibilitychange", check); };
  }, [chatId, workFollowupDrafts, applyWorkFollowupReceipt]);
  useEffect(() => {
    if (hydratedChatId !== chatId || !isCurrentChat()) return;
    // A lost IPC reply can leave a local message before Main has a history
    // row. Restore its ordinary bubble and attachments after hydration too.
    setMessages(current => isCurrentChat()
      ? restoreWorkFollowupMessages(current, workFollowupDrafts.filter(intent => intent.chatId === chatId)) : current);
  }, [chatId, hydratedChatId, isCurrentChat, workFollowupDrafts]);
  const [artifact, setArtifact] = useState<CodeArtifact | null>(null);
  const [surface, setSurface] = useState<WorkbenchSurface | null>(null);
  const [surfaceConflict, setSurfaceConflict] = useState<{
    surfaceId: string; patch: Parameters<SurfaceStatePatchHandler>[1]; latest: WorkbenchSurface;
  } | null>(null);
  useEffect(() => {
    const api = ipc();
    const id = surface?.id;
    if (!api || !id || surfaceConflict) return;
    let disposed = false;
    const unsubscribe = ipcEvents()?.onStoreChanged?.((change) => {
      if (change.entity !== "surface" || change.id !== id) return;
      void api.surfaces.getSurface(id).then((record) => {
        if (disposed || !isCurrentChat() || !record || record.chatId !== chatId) return;
        setSurface((current) => current?.id === id && (current.stateRevision ?? -1) < (record.stateRevision ?? -1) ? record : current);
      }).catch(() => {});
    });
    return () => { disposed = true; unsubscribe?.(); };
  }, [surface?.id, surfaceConflict, chatId, isCurrentChat]);

  // 실행 전 API 키 요청 시트 — mcp-key-request 이벤트가 채우고, 응답/만료/런 종료가 비운다.
  const [keyRequestSheet, setKeyRequestSheet] = useState<McpRunKeyRequest | null>(null);
  const [mediaPreview, setMediaPreview] = useState<WorkspaceFilePreview | null>(null);
  const [externalCaptureState, setExternalCaptureState] = useState<ExternalCaptureState>({ phase: "idle" });
  const externalCaptureBusyRef = useRef(false);
  const watchedPreviewPath = useMemo(() => {
    if (!mediaPreview) return null;
    return [mediaPreview.path, ...(mediaPreview.openTargets ?? [])]
      .find((candidate) => typeof candidate === "string" && isAbsoluteLocalPath(candidate)) ?? null;
  }, [mediaPreview?.openTargets, mediaPreview?.path]);
  useEffect(() => {
    const bridge = ipc();
    // Optional file-watch APIs are unavailable in the static web shell and
    // may be older in an already-running Desktop preload. Check callable
    // shapes (not mere truthiness) so a compatibility stub returning a
    // Promise cannot later be invoked as an unsubscribe function.
    if (
      typeof bridge?.fs?.watchFile !== "function"
      || typeof bridge.fs.onFileChanged !== "function"
      || typeof bridge.fs.unwatchFile !== "function"
      || !watchedPreviewPath
      || !chatId
    ) return;
    let disposed = false;
    let watchId: string | null = null;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const refresh = async (snapshot: import("@shared/types").FsFileWatchSnapshot) => {
      if (disposed || snapshot.watchId !== watchId) return;
      if (!snapshot.exists) {
        setMediaPreview((current) => current && current.path === watchedPreviewPath
          ? { ...current, live: true, available: false, revision: snapshot.revision }
          : current);
        return;
      }
      const current = mediaPreview;
      let textPreview: Awaited<ReturnType<NonNullable<typeof bridge.fs.readTextFile>>> | null = null;
      if (current && ["markdown", "json", "text", "browser"].includes(current.viewerKind)) {
        textPreview = await bridge.fs.readTextFile(watchedPreviewPath, { kind: "chat-assets", chatId }).catch(() => null);
      }
      setMediaPreview((value) => {
        if (!value || value.path !== watchedPreviewPath) return value;
        return {
          ...value,
          size: snapshot.size ?? value.size,
          fileUrl: versionedPreviewUrl(value.fileUrl, snapshot.revision),
          live: true,
          available: true,
          revision: snapshot.revision,
          ...(textPreview ? {
            content: textPreview.content,
            truncated: textPreview.truncated,
            reason: textPreview.reason,
          } : {}),
        };
      });
    };
    const unsubscribe = bridge.fs.onFileChanged((snapshot) => {
      if (snapshot.watchId !== watchId) return;
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => { void refresh(snapshot); }, 80);
    });
    void bridge.fs.watchFile(watchedPreviewPath, { kind: "chat-assets", chatId }).then((initial) => {
      if (disposed) {
        void bridge.fs.unwatchFile(initial.watchId);
        return;
      }
      watchId = initial.watchId;
      setMediaPreview((current) => current && current.path === watchedPreviewPath
        ? { ...current, live: true, available: initial.exists, revision: initial.revision, size: initial.size ?? current.size }
        : current);
    }).catch(() => undefined);
    return () => {
      disposed = true;
      if (typeof unsubscribe === "function") unsubscribe();
      if (refreshTimer) clearTimeout(refreshTimer);
      if (watchId) void bridge.fs.unwatchFile(watchId);
    };
  // The watcher owns content/revision updates; remount only when the exact file or chat changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId, watchedPreviewPath]);
  const [scaffoldedApps, setScaffoldedApps] = useState<Record<string, AppFactoryScaffoldResult>>({});
  const [scaffoldedTools, setScaffoldedTools] = useState<Record<string, ToolFactoryScaffoldResult>>({});
  const liveWorkbenchSurface = useMemo<WorkbenchSurface | null>(() => {
    if (!surface) return null;
    const appRecord = scaffoldedApps[surface.id]?.record
      ?? allGeneratedApps.find((app) => app.surfaceId === surface.id && app.status !== "archived");
    return appRecord ? { ...surface, liveAppId: appRecord.id } : surface;
  }, [allGeneratedApps, scaffoldedApps, surface]);
  // 우측 패널 — file / agent / panel 탭을 하나의 rail 안에서 전환한다.
  const [rightPanelOpen, setRightPanelOpen] = useState(false);
  const [workerSelection, setWorkerSelection] = useState<OneWorkerPanelSelection | null>(null);
  const inspectWorkerPanel = useCallback((runId: string, group: OneWorkerWorkGroup) => {
    if (!chatId || hydratedChatId !== chatId || !isCurrentChat() || !runId || !group.agentId) return;
    setWorkerSelection({ chatId, runId, agentId: group.agentId, name: group.name });
    setRightPanelOpen(true);
  }, [chatId, hydratedChatId, isCurrentChat]);
  const workerRun = useMemo<OneWorkerPanelRun | null>(() => {
    if (!rightPanelOpen || hydratedChatId !== chatId || !workerSelection || workerSelection.chatId !== chatId) return null;
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];
      const exact = message.activityRuns?.find((run) => run.runId === workerSelection.runId);
      if (exact) return { chatId, runId: exact.runId, state: exact.state };
      if (!message.activityRuns?.length && message.runId === workerSelection.runId) return { chatId, runId: message.runId, state: workActivityStateFromMessage(message) };
    }
    return null;
  }, [chatId, hydratedChatId, messages, rightPanelOpen, workerSelection]);
  useEffect(() => { setWorkerSelection(null); }, [chatId]);
  const [rightPanelTab, setRightPanelTab] = useState<ChatRightPanelTab>("agent");
  const [rightPanelWidth, setRightPanelWidth] = useState(() => readRightPanelWidth());
  const rightPanelPreferredWidthRef = useRef(rightPanelWidth);
  // In a Space pane the rail belongs to that pane. The open state is one stored preference, and every mounted pane listened to it, so pressing the panel
  // pressed already set its own state before writing.
  const followsPanelPreferenceRef = useRef(true);
  followsPanelPreferenceRef.current = !embedded || scopeActive;
  // The pane's own width decides whether the rail has room beside the chat or lies over it (see TaskSidePanel.module.css, data-pane-narrow).
  const [shellElement, setShellElement] = useState<HTMLDivElement | null>(null);
  const [paneNarrow, setPaneNarrow] = useState(false);
  useEffect(() => {
    if (!embedded || !shellElement || typeof ResizeObserver === "undefined") { setPaneNarrow(false); return undefined; }
    const measure = () => setPaneNarrow(railLaysOver(shellElement.clientWidth, rightPanelWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(shellElement);
    return () => observer.disconnect();
  }, [embedded, shellElement, rightPanelWidth]);
  useEffect(() => {
    const unsubscribePanel = subscribeAppUiPreference("chatRightPanel", (panel) => {
      if (!followsPanelPreferenceRef.current) return;
      setRightPanelOpen(panel.open);
      setRightPanelTab(panel.tab);
      setWorkerSelection(null);
    });
    const unsubscribeWidth = subscribeAppUiPreference("chatRightPanelWidth", (width) => {
      rightPanelPreferredWidthRef.current = width;
      setRightPanelWidth(clampRightPanelWidth(width));
    });
    return () => { unsubscribePanel(); unsubscribeWidth(); };
  }, []);
  const requestReadableRightPanelWidth = useCallback((requested = preferredRichResultWidth()) => {
    setRightPanelWidth((current) => Math.max(current, clampRightPanelWidth(requested)));
  }, []);
  const restorePreferredRightPanelWidth = useCallback(() => {
    setRightPanelWidth(clampRightPanelWidth(rightPanelPreferredWidthRef.current));
  }, []);
  const readableRightPanelActive = rightPanelOpen && rightPanelTab === "panel" && Boolean(mediaPreview);
  /*
   * ★창이 좁아지면 레일도 같이 줄어든다(2026-09-04 실측).
   *
   * 폭은 열 때 한 번만 계산했고 창 크기 변화에는 반응하지 않았다. 그래서 1240px 에서
   * 결과를 연 뒤 1024px 로 줄이면 레일은 446 을 그대로 붙들고 작성창이 **272px** 로
   * 눌렸다 — 고치기 전(398)보다 나빴다. 저장은 하지 않는다: 창 크기에 맞춰 줄어든 값은
   * 사용자가 고른 폭이 아니라 지금 화면이 허용하는 폭이다.
   */
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => setRightPanelWidth((current) => {
      const clamped = clampRightPanelWidth(current);
      // A file/result rail may contract while the window is narrow, but that
      // contraction is not a new user preference. When room returns, restore
      // the same temporary readable width that opening the file requested.
      const next = readableRightPanelActive
        ? Math.max(clamped, preferredRichResultWidth())
        : clamped;
      return next === current ? current : next;
    });
    window.addEventListener("resize", onResize);
    window.addEventListener(WORK_SIDEBAR_WIDTH_EVENT, onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener(WORK_SIDEBAR_WIDTH_EVENT, onResize);
    };
  }, [readableRightPanelActive]);
  const workspaceOpen = rightPanelOpen && rightPanelTab === "file";
  const networkOpen = rightPanelOpen && rightPanelTab === "agent";
  // 슬래시 명령(/folder·/global)으로 워킹 폴더를 바꾸면 하단 폴더 바를 다시 읽게 하는 토큰
  const [folderReload, setFolderReload] = useState(0);
  // Main-owned working folder used by attachments and the file panel.
  // Its existence alone does not prove that an earlier session was restored.
  const [restoredFolder, setRestoredFolder] = useState<string | null>(null);
  // /clear 뒤에 메시지를 다시 적재하지 않고도 실제 컨텍스트 리셋이 끝났음을 알려준다.
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  // 이번 실행의 도구 기록에서 본 로컬 서버 주소. 모델이 답변 본문에 주소를 안 적어도
  // 우측 레일이 열려야 한다(2026-09-03 실측: 주소가 도구 결과에만 있으면 레일이 안 열렸다).
  const runServerUrlsRef = useRef<string[]>([]);
  /**
   * 에이전트가 보고 있는 화면(브라우저·컴퓨터). 도구가 도는 동안 우측 레일 안에 그린다 —
   * One 과 같은 자리다. 예전에는 떠 있는 카드만 이 사실을 들었고 레일은 열리지도 않았다
   * (2026-09-03 실측: 브라우저 도구 실행 중 레일 없음, 카드만 창 한가운데).
   */
  const [agentScreen, setAgentScreen] = useState<{ mode: "browser" | "computer" } | null>(null);
  const [questionCommitPending, setQuestionCommitPending] = useState(false);
  /** 누른 순간 닫힌 질문 묶음(확정 대기 중). 거절되면 null 로 풀려 시트가 되살아난다. */
  const [optimisticAnsweredQuestionId, setOptimisticAnsweredQuestionId] = useState<string | null>(null);
  const questionCommitPendingRef = useRef<string | null>(null);
  const continuationResumeAttemptsRef = useRef(new Set<string>());
  const continuationTransportRetryableRef = useRef(new Set<string>());
  /** Main's typed refusal of a saved answer's continuation, per continuation run id (question-answer-delivery.ts reads it). */
  const continuationRejectReasonRef = useRef(new Map<string, string>());
  const [continuationReconnectEpoch, setContinuationReconnectEpoch] = useState(0);
  useEffect(() => { continuationResumeAttemptsRef.current.clear(); }, [chatId]);
  useEffect(() => {
    const onOnline = () => {
      if (continuationTransportRetryableRef.current.size === 0) return;
      continuationResumeAttemptsRef.current.clear();
      setContinuationReconnectEpoch((value) => value + 1);
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);
  // 세션 recap — 자리를 비운 사이 도착한 에이전트 응답 한 줄 요약(있을 때만 배너).
  const [recap, setRecap] = useState<{ summary: string; count: number } | null>(null);
  const [defaultRunFolder, setDefaultRunFolder] = useState<string | null>(null);
  // A conversation in a project works in the project's folder (mcp/client.ts: its own working folder, else the project's), and the chat row keeps
  // its own empty; a relative path a tool wrote and a relative image link in an answer are read against that folder.
  const chatWorkFolder = restoredFolder ?? project?.folderPath ?? null;
  const mediaBasePaths = useMemo(
    () => mediaBasePathCandidates(chatWorkFolder, defaultRunFolder),
    [chatWorkFolder, defaultRunFolder],
  );
  // 파셜마다 대화 전체를 정규식으로 재스캔하면 비용이 대화 길이에 비례해 자란다
  // ("오래 쓰면 느려짐"의 렌더러 쪽 원인). 스트리밍 중 본문이 자라는 메시지는
  // 마지막 하나뿐이므로 메시지별로 스캔 결과를 캐시한다. 본문은 append-only라
  // 길이 변화가 곧 내용 변화다.
  const linkedFileScanCacheRef = useRef(
    new Map<string, {
      textLength: number;
      baseKey: string;
      stepsKey: string;
      previews: WorkspaceFilePreview[];
      outputPreviews: WorkspaceFilePreview[];
    }>(),
  );
  const { files: linkedFiles, outputs: linkedOutputFiles, latestOutputs: latestLinkedOutputs } = useMemo(() => {
    const baseKey = mediaBasePaths.join("\u0000");
    const cache = linkedFileScanCacheRef.current;
    const out: WorkspaceFilePreview[] = [];
    const outputOut: WorkspaceFilePreview[] = [];
    const seen = new Set<string>();
    const outputSeen = new Set<string>();
    const liveIds = new Set<string>();
    // The outputs of each agent row with when the row happened (lib/work-latest-output): the panel opens the newest one.
    const outputsByRow: Array<{ at: number; previews: WorkspaceFilePreview[] }> = [];
    for (const message of messages) {
      if (message.role !== "agent") continue;
      const text = message.text ?? "";
      /* ★파일 링크와 실제 산출물은 별도 집합이다.
         본문 스캔만 하면, 파일을 쓰고 그 이름을 산문에 적지 않은 답변은 산출물이
         하나도 없는 것처럼 보인다. 반대로 Read까지 산출물로 세면, 채팅을 다시 열 때
         마지막 입력 파일이 결과 탭으로 자동 복원된다. 공용 판별기로 읽기·쓰기·편집을
         모두 수집하되, 출력 집합에는 읽기만 제외한다. */
      const toolPaths = toolFilePathsFromSteps(message.steps);
      const outputToolPaths = toolFilePathsFromSteps(message.steps, { includeReads: false });
      const imageDataUrls = message.imageDataUrls ?? [];
      // 에이전트가 앱을 세웠으면, 사람이 다음에 할 일은 그걸 보는 것이다.
      // 본문에 적힌 주소 + 도구 기록에 남은 주소. 둘 다 "지금 돌고 있는 것"의 증거다.
      const serverUrls = [...new Set([
        ...localServerUrlsInText(text).map(normalizeLocalServerUrl),
        ...localServerUrlsFromSteps(message.steps),
      ])];
      const stepsKey = [...toolPaths, ...outputToolPaths, ...serverUrls, ...imageDataUrls].join("\u0000");
      liveIds.add(message.id);
      let entry = cache.get(message.id);
      if (
        !entry
        || entry.textLength !== text.length
        || entry.baseKey !== baseKey
        || entry.stepsKey !== stepsKey
      ) {
        /* 도구 기록이 같은 이름을 절대경로로 갖고 있으면 그 기록이 정본이다. 산문에서
           찍어 만든 경로는 실행 폴더를 잘못 고른 "만든 적 없는 파일"일 수 있다. */
        const recordedPaths = [...toolPaths, ...outputToolPaths];
        const textPreviews = linkedFileArtifactsInText(text, mediaBasePaths)
          .filter((file) => !shadowsToolRecordedPath(file.path, recordedPaths, file.href))
          .map((file) => workspacePreviewFromLinkedFile(file));
        const toolPreviews = toolPaths
          .map((filePath) => workspacePreviewFromLinkedFile(linkedFileArtifactFromPath(filePath)));
        const outputToolPreviews = outputToolPaths
          .map((filePath) => workspacePreviewFromLinkedFile(linkedFileArtifactFromPath(filePath)));
        const serverPreviews = serverUrls.map((url) => workspacePreviewFromLocalServer(url));
        const imagePreviews = imageDataUrls.map((url, index) => workspacePreviewFromImageUrl(url, index));
        entry = {
          textLength: text.length,
          baseKey,
          stepsKey,
          previews: [...textPreviews, ...toolPreviews, ...serverPreviews, ...imagePreviews],
          // A read is useful for inspection but is not evidence that the agent
          // produced that file. Keep that distinction through the whole rail:
          // it prevents a reopened chat from presenting the latest Read target
          // as if it were the latest deliverable.
          outputPreviews: [...textPreviews, ...outputToolPreviews, ...serverPreviews, ...imagePreviews],
        };
        cache.set(message.id, entry);
      }
      for (const preview of entry.previews) {
        const key = preview.path || preview.fileUrl;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(preview);
      }
      for (const preview of entry.outputPreviews) {
        const key = preview.path || preview.fileUrl;
        if (outputSeen.has(key)) continue;
        outputSeen.add(key);
        outputOut.push(preview);
      }
      outputsByRow.push({ at: workRowRecencyMs(message), previews: entry.outputPreviews });
    }
    // 채팅 전환·/clear로 사라진 메시지의 캐시는 함께 버린다.
    if (cache.size > liveIds.size) {
      for (const id of cache.keys()) if (!liveIds.has(id)) cache.delete(id);
    }
    return { files: out, outputs: outputOut, latestOutputs: outputsOldestToNewest(outputsByRow) };
  }, [messages, mediaBasePaths]);
  const hasViewablePanelContent = Boolean(
    artifact
    || surface
    || mediaPreview
    || agentScreen
    || linkedOutputFiles.length > 0
  );

  // 사용자가 직접 패널을 접고/펴면 선호값을 영속화 (자동 노출과 구분).
  const setWorkspaceOpenPersisted = useCallback((open: boolean) => {
    if (open) {
      setRightPanelTab("file");
      setRightPanelOpen(true);
      writeRightPanelPreference(true, "file");
    } else if (rightPanelTab === "file") {
      setRightPanelOpen(false);
      writeRightPanelPreference(false, "file");
    }
  }, [rightPanelTab]);
  const setNetworkOpenPersisted = useCallback((open: boolean) => {
    if (open) {
      setRightPanelTab("agent");
      setRightPanelOpen(true);
      writeRightPanelPreference(true, "agent");
    } else if (rightPanelTab === "agent") {
      setRightPanelOpen(false);
      writeRightPanelPreference(false, "agent");
    }
  }, [rightPanelTab]);
  // Bumped when the person opens a file (a chip, an Outputs row, a link): the panel then shows the Result view, not whatever view it was on.
  const [resultOpenRequest, setResultOpenRequest] = useState(0);
  const openPanelTab = useCallback((tab: ChatRightPanelTab) => {
    setRightPanelTab(tab);
    setRightPanelOpen(true);
    writeRightPanelPreference(true, tab);
    if (tab === "panel") {
      /*
       * ★자동으로 넓힌 폭은 사용자의 선택이 아니므로 저장하지 않는다(2026-09-03 실측).
       *
       * 예전에는 여기서 넓힌 값을 그대로 기록했고, 넓히기는 Math.max 라 줄어들지 않았다.
       * 그래서 결과를 한 번 연 것만으로 레일이 1240px 창에서 536px 을 영구 점유했고,
       * 이후 **모든 대화**가 작성창 398px 로 눌렸다(같은 창에서 One 은 레일 252 · 작성창 720).
       * 빈 레일이 대화보다 넓은 화면은 그렇게 만들어졌다. 수리 뒤 새 대화는 레일 392 ·
       * 작성창 542 로 돌아온다(실측). 손으로 끌어 정한 폭은 그대로 저장된다 — 그건 선택이다.
       */
      requestReadableRightPanelWidth();
    }
  }, [requestReadableRightPanelWidth]);
  const closeRightPanel = useCallback(() => {
    setRightPanelOpen(false);
    restorePreferredRightPanelWidth();
    writeRightPanelPreference(false, rightPanelTab);
  }, [restorePreferredRightPanelWidth, rightPanelTab]);
  // Shrinking the window below the width where the rail lies over the transcript (TaskSidePanel.module.css, 760px) used to leave an
  // open rail on top of the conversation, hiding half of every line (owner test 2026-12-12). The rail folds at that moment; the
  // stored preference is kept, and a rail the person opens while the window is narrow still lies over the chat as asked.
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return undefined;
    const narrow = window.matchMedia("(max-width: 760px)");
    const fold = (event: MediaQueryListEvent) => { if (event.matches) setRightPanelOpen(false); };
    narrow.addEventListener("change", fold);
    return () => narrow.removeEventListener("change", fold);
  }, []);
  const openWorkspaceFilePreview = useCallback(async (preview: WorkspaceFilePreview, presentation: "open" | "observe" = "open") => {
    if (!isCurrentChat()) return;
    const requestChatId = chatId;
    let next = preview;
    const api = ipc();
    /* ★읽을 경로는 `path` 하나가 아니라 후보 전체에서 고른다.
       채팅 본문에서 뽑아낸 파일 참조는 `1.docx` 같은 맨 이름일 때가 있고, 그때
       `path` 는 절대경로가 아니라 그 이름 그대로다. 예전엔 그 경우 읽기를 통째로
       건너뛰어 본문이 빈 뷰어가 떴다 — 작업 폴더 배너를 닫아 base path 가 하나
       줄면 멀쩡하던 파일도 그렇게 됐다. `openTargets` 에 절대경로가 하나라도
       있으면 그걸로 읽는다. */
    const readablePath = [preview.path, ...(preview.openTargets ?? [])]
      .find((candidate) => typeof candidate === "string" && isAbsoluteLocalPath(candidate));
    if (readablePath) {
      next = {
        ...next,
        path: readablePath,
        fileUrl: fileUrlForToolPath(readablePath),
      };
    }
    /*
     * ★자리를 **먼저** 연다. 내용은 읽히는 대로 채운다.
     *
     * 예전에는 파일을 다 읽은 뒤에야 패널을 열었다. 그래서 실행이 끝나는 순간 결과 레일이
     * 사라졌다가 읽기가 끝나야 돌아왔다 — 사람이 결과를 보려는 바로 그 순간 결과창이
     * 없어진다(2026-09-03 실측: 완료 직후 2.5초간 레일 소멸, 그 길이는 읽기 시간과 일치).
     * 먼저 열면 빈 프레임이 잠깐 보이지만, 사라졌다 돌아오는 것보다 낫다.
     */
    if (!isCurrentChat()) return;
    setSurface(null);
    setArtifact(null);
    setMediaPreview(next);
    if (presentation === "open") { openPanelTab("panel"); setResultOpenRequest((value) => value + 1); }
    const shouldReadText =
      api &&
      Boolean(requestChatId) &&
      Boolean(readablePath) &&
      ["markdown", "json", "text", "browser"].includes(preview.viewerKind);
    if (shouldReadText && readablePath) {
      const text = await api.fs.readTextFile(readablePath, { kind: "chat-assets", chatId: requestChatId }).catch(() => null);
      // The user may have moved to another chat while Main was reading. Do
      // not let that late response put the old file back into the new rail.
      if (!isCurrentChat() || currentChatIdRef.current !== requestChatId) return;
      if (text) {
        next = {
          ...next,
          path: readablePath,
          size: text.size || next.size,
          content: text.content,
          truncated: text.truncated,
          reason: text.reason,
        };
      } else {
        /*
         * A persisted transcript link can outlive the file it referenced.
         * Keep the tab and show an explicit unavailable state instead of an
         * empty viewer that looks like a successfully opened blank document.
         *
         * ★사유도 함께 바꿔야 한다 (QA 실측 2026-09-08). 여기서 available 만 내리고
         * reason 을 그대로 두면 자리표시 문장("아직 읽지 않았습니다. 외부 앱으로 열어
         * 보세요")이 남는다. 파일이 없는데 사람을 파인더로 보내 없는 파일을 찾게 만든다.
         * 읽기가 실패했다는 것은 최소한 "여기서 못 읽었다"이므로, 부재로 말한다.
         */
        // The reader answers a file that is not there with its own typed "missing" (fs/workspace.ts), so a failed read here is a refusal or an error:
        // the file may be right there. Say "not read here" (open it outside) rather than telling the person it is gone.
        next = { ...next, content: "", available: false, reason: "not-read" };
      }
    }
    // 읽은 내용으로 채운다. 자리는 위에서 이미 열었으므로 여기서 다시 열지 않는다.
    if (!isCurrentChat() || currentChatIdRef.current !== requestChatId) return;
    setMediaPreview(next);
  }, [chatId, isCurrentChat, openPanelTab]);

  // Restore the latest rich result when a conversation is reopened. The
  // transcript is durable, so this also covers route changes and app restarts
  // where the live completion event is no longer available. Observing a new
  // output never overrides the person's explicit rail visibility choice.
  const autoPresentedWorkspaceOutputRef = useRef<string | null>(null);
  useEffect(() => {
    if (!chatId || hydratedChatId !== chatId || busy || latestLinkedOutputs.length === 0) return;
    const candidate = [...latestLinkedOutputs].reverse().find((file) => (
      ["markdown", "json", "text", "browser", "image", "video", "audio", "pdf", "document", "spreadsheet", "presentation", "archive", "binary"]
        .includes(file.viewerKind)
    ));
    if (!candidate) return;
    const key = `${chatId}\u0000${candidate.viewerKind}\u0000${candidate.path || candidate.fileUrl}`;
    if (autoPresentedWorkspaceOutputRef.current === key) return;
    autoPresentedWorkspaceOutputRef.current = key;
    void openWorkspaceFilePreview(candidate, "observe");
  }, [busy, chatId, hydratedChatId, latestLinkedOutputs, openWorkspaceFilePreview]);
  const openLinkedFile = useCallback((file: LinkedFileArtifact) => {
    void openWorkspaceFilePreview(workspacePreviewFromLinkedFile(file));
  }, [openWorkspaceFilePreview]);
  const openChatFile = useCallback((file: ChatFileItem) => {
    void (async () => {
      let preview = file.viewer;
      if (file.kind === "file" && file.fileUrl && ["markdown", "json", "text", "browser"].includes(preview.viewerKind)) {
        try {
          const response = await fetch(file.fileUrl);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          preview = { ...preview, content: await response.text(), available: true };
        } catch {
          preview = { ...preview, available: false, content: "" };
        }
      }
      await openWorkspaceFilePreview(preview);
    })();
  }, [openWorkspaceFilePreview]);

  useEffect(() => {
    const api = ipc();
    if (!api) return;
    let cancelled = false;
    void api.workspace.defaultRunFolder().then((folder) => {
      if (!cancelled) setDefaultRunFolder(folder);
    }).catch(() => {
      if (!cancelled) setDefaultRunFolder(null);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const resizeRightPanel = useCallback((width: number) => {
    const next = clampRightPanelWidth(width);
    rightPanelPreferredWidthRef.current = next;
    setRightPanelWidth(next);
    writeRightPanelWidth(next);
  }, []);
  // 한 실행의 이벤트(라이브 스트림 OR 재접속 리플레이)를 메인 버블 + 네트워크 패널에 반영.
  // send()의 인라인 핸들러를 추출해 재접속 경로와 공유 — lastStatusRef는 중복 status 억제용(공유).
  // Streamed text, teammate text and thought deltas commit together once per frame (at most every 50 ms) instead of
  // re-rendering Work per chunk (perf H7; One: 9071760e). Anything that resets the live answer flushes them first.
  const streamTicksRef = useRef<FrameBatcher | null>(null);
  useEffect(() => () => { streamTicksRef.current?.cancel(); }, []);
  const applyEvent = useCallback(
    (
      rawEv: McpInvocationEvent,
      placeholderId: string,
      lastStatusRef: { text: string },
      sourceRunId?: string,
    ) => {
      // The typed One projection below reads the raw event; every owner-visible line reads this cleaned view.
      const ev = ownerVisibleEvent(rawEv, locale);
      if (!isCurrentChat()) return;
      // A subscription can outlive a steering/reconnect transition by one
      // queued event. Main's run id is the authority; a stale event must not
      // mutate the replacement bubble or its canonical One activity state.
      if (sourceRunId && runIdRef.current !== sourceRunId) return;
      // 실행 전 API 키 요청 — 만료 전 요청만 시트로 올린다(재접속 리플레이의 낡은
      // 요청은 무시). 값 입력/저장은 McpKeyRequestSheet가 env.set으로만 처리한다.
      if (ev.kind === "mcp-key-request") {
        if (ev.keyRequest && ev.keyRequest.expiresAt > Date.now()) {
          setKeyRequestSheet(ev.keyRequest);
        }
        return;
      }
      // Keep the exact typed One projection alongside the legacy Work step
      // rows. `reduceOneActivity` owns sequence/idempotency and terminal
      // immutability; the older branches below remain responsible for their
      // existing status copy and network panel.
      transcriptRevisionRef.current += 1;
      setMessages((current) => current.map((message) => {
        if (message.id !== placeholderId) return message;
        if (sourceRunId && message.runId && message.runId !== sourceRunId) return message;
        const previous = message.activityState ?? initialOneActivityState();
        const next = reduceOneActivity(previous, rawEv);
        if (next === previous && (!sourceRunId || message.runId === sourceRunId)) return message;
        return {
          ...message,
          ...(sourceRunId ? { runId: sourceRunId } : {}),
          activityState: next,
          // Hydration adds activityRuns, which ChatStream renders before the
          // compatibility activityState. Advance that same run on live events.
          ...(message.activityRuns?.length ? { activityRuns: message.activityRuns.map((run) =>
            run.runId === (sourceRunId ?? message.runId) ? { ...run, state: next } : run) } : {}),
        };
      }));
      // Main persists terminal answers before publishing `final`, but a
      // history request may already hold an older snapshot. Mark every live
      // run event before changing the visible transcript so that snapshot can
      // never rewind the UI after this point.
      transcriptRevisionRef.current += 1;
      if (ev.kind === "final" || ev.kind === "error") setKeyRequestSheet(null);
      const computerUseMode = ev.tool ? computerUseModeForTool(ev.tool.name) : null;
      if (computerUseMode) {
        computerUseActiveRef.current = true;
        announceComputerUseActivity(computerUseMode, "active");
      }
      if ((ev.kind === "final" || ev.kind === "error") && computerUseActiveRef.current) {
        computerUseActiveRef.current = false;
        announceComputerUseActivity(null, "finished");
      }
      const fallbackAgentId = agent?.id ?? "active-agent";
      const fallbackAgentName = agent ? pickLocalized(agent, locale).name : t("chat.assistant_fallback");
      const fallbackStepMeta: Partial<StreamStep> = {
        agentName: fallbackAgentName,
        activity: "status",
      };
      const markWorkflowActive = (status?: string) => {
        setLiveAgents((prev) => ({
          ...prev,
          [fallbackAgentId]: {
            name: fallbackAgentName,
            role: "",
            tier: 1,
            active: true,
            status: status ?? prev[fallbackAgentId]?.status,
          },
        }));
      };
      const pushWorkflow = (
        kind: NetTimelineItem["kind"],
        text: string,
        // 영수증 실측 — 도구명/토큰. 단일 에이전트(fallback) 경로에서도 영수증을 채운다.
        receipt?: { toolName?: string; tokens?: number },
      ) => {
        const trimmed = text.trim();
        if (!trimmed) return;
        markWorkflowActive(trimmed);
        appendTimeline(setNetTimeline, {
          key: uid(),
          agentId: fallbackAgentId,
          name: fallbackAgentName,
          role: "",
          tier: 1,
          kind,
          text: trimmed,
          toolName: receipt?.toolName,
          tokens: receipt?.tokens,
        });
      };

      // ── 속성(agentId) 이벤트 → 네트워크 패널 (메인 버블 안 건드림) ──
      if (ev.agentId || ev.agentMessage?.fromAgentId) {
        const aid = ev.agentId ?? ev.agentMessage!.fromAgentId;
        if (ev.agentMessage) {
          appendTimeline(setNetTimeline, {
            key: uid(),
            agentId: aid,
            name: ev.agentName ?? aid,
            role: ev.role ?? "",
            tier: ev.tier,
            kind: "message",
            text: ev.agentMessage.text,
            messageDirection: ev.agentMessage.direction,
            messageFrom: ev.agentMessage.fromAgentId,
            messageTo: ev.agentMessage.toAgentId,
            delegateTo: ev.delegateTo,
          });
        }
        if (ev.agentLifecycle) {
          // CLI process state is plumbing: only a status the owner layer kept is a row.
          const lifecycleText = ev.status?.trim() ?? "";
          if (lifecycleText) appendTimeline(setNetTimeline, {
            key: uid(),
            agentId: aid,
            name: ev.agentName ?? aid,
            role: ev.role ?? "",
            tier: ev.tier,
            kind: "status",
            text: lifecycleText,
            tokens: ev.tokens,
          });
        }
        // per-node 완료 신호 — 그 노드만 비활성(▶→✓)으로 정리하고 종료. (전체 active 리셋과 별개)
        if (ev.done) {
          setLiveAgents((prev) =>
            prev[aid]
              ? {
                  ...prev,
                  [aid]: {
                    ...prev[aid],
                    active: false,
                    ...(ev.agentLifecycle ? { processState: ev.agentLifecycle.state, processRuntime: ev.agentLifecycle.runtime } : {}),
                  },
                }
              : prev,
          );
          const doneText = ev.status?.trim() || (rawEv.status ? "" : locale === "ko" ? "완료" : "completed");
          if (doneText) appendTimeline(setNetTimeline, {
            key: uid(),
            agentId: aid,
            name: ev.agentName ?? aid,
            role: ev.role ?? "",
            tier: ev.tier,
            kind: "status",
            // 실패 경로 done은 status("… 실패/failed")를 동봉 → 완료로 위장하지 않고 실패를 표시.
            text: doneText,
            tokens: ev.tokens,
          });
          return;
        }
        setLiveAgents((prev) => ({
          ...prev,
          [aid]: {
            name: ev.agentName ?? prev[aid]?.name ?? aid,
            role: ev.role ?? prev[aid]?.role ?? "",
            tier: ev.tier ?? prev[aid]?.tier,
            active: ev.agentLifecycle
              ? ev.agentLifecycle.state === "running"
              : ev.agentMessage
                ? Boolean(prev[aid]?.active)
                : true,
            status: ev.status ?? prev[aid]?.status,
            delegateTo: ev.delegateTo ?? prev[aid]?.delegateTo,
            model: ev.model ?? prev[aid]?.model,
            ...(ev.agentLifecycle
              ? { processState: ev.agentLifecycle.state, processRuntime: ev.agentLifecycle.runtime }
              : prev[aid]?.processState
                ? { processState: prev[aid].processState, processRuntime: prev[aid].processRuntime }
                : {}),
          },
        }));
        if (!ev.agentMessage && !ev.agentLifecycle && ev.kind === "tool-use") {
          const label = ev.tool ? toolWorkflowText(ev.tool, locale) : ev.status?.trim() ?? "";
          if (label) {
            appendTimeline(setNetTimeline, {
                key: uid(),
                agentId: aid,
                name: ev.agentName ?? aid,
                role: ev.role ?? "",
                tier: ev.tier,
                kind: ev.delegateTo ? "handoff" : ev.tool ? "tool" : "status",
                text: ev.status?.trim() || label,
                // 영수증 실측 — 이벤트가 줄 때만(없으면 undefined → 카드에서 생략)
                toolName: ev.tool?.name,
                tokens: ev.tokens,
                delegateTo: ev.delegateTo,
            });
          }
        } else if (!ev.agentMessage && !ev.agentLifecycle && ev.kind === "thinking" && ev.status?.trim()) {
          appendTimeline(setNetTimeline, {
              key: uid(),
              agentId: aid,
              name: ev.agentName ?? aid,
              role: ev.role ?? "",
              tier: ev.tier,
              kind: ev.delegateTo ? "handoff" : "status",
              text: ev.status!.trim(),
              tokens: ev.tokens,
              delegateTo: ev.delegateTo,
          });
        }
        // 메인 버블에도 활동 반영 — OneTurnWork가 "돌아가는 중 + 도구 N개"를
        // 보여줘 긴 멀티에이전트 실행 중 불안을 줄인다 (per-agent 상세는 네트워크 패널).
        transcriptRevisionRef.current += 1;
        setMessages((m) =>
          m.map((msg) => {
            if (msg.id !== placeholderId) return msg;
            const steps = msg.steps ?? [];
            const meta: Partial<StreamStep> = {
              agentName: ev.agentName,
              role: ev.role,
              phase: ev.phase,
              delegateTo: ev.delegateTo,
              activity: activityForEvent(ev),
            };
            if (ev.agentMessage) {
              const directionLabel = ev.agentMessage.direction === "orchestrator-to-worker"
                ? (locale === "ko" ? "메시지 전송됨" : "Message sent")
                : (locale === "ko" ? "결과 전달됨" : "Result sent");
              return {
                ...msg,
                steps: [
                  ...steps,
                  {
                    id: uid(),
                    kind: "thinking",
                    text: `${directionLabel} · ${ev.agentMessage.text}`,
                    createdAt: Date.now(),
                    ...meta,
                    activity: "handoff",
                  },
                ],
              };
            }
            if (ev.kind === "tool-use" && ev.tool) {
              return {
                ...msg,
                steps: mergeToolStep(steps, ev.tool, meta),
              };
            }
            const st = ev.status?.trim();
            if (st && ev.kind !== "partial") {
              return {
                ...msg,
                steps: [
                  ...steps,
                  {
                    id: uid(),
                    kind: "thinking",
                    text: st,
                    createdAt: Date.now(),
                    ...meta,
                  },
                ],
              };
            }
            return msg;
          }),
        );
        // 파이프라인 단계 진행 — 이 에이전트가 어떤 단계인지 매칭되면 켠다(best-effort, 비차단).
        transcriptRevisionRef.current += 1;
        setMessages((m) =>
          m.map((msg) =>
            msg.id === placeholderId && msg.pipeline ? { ...msg, pipeline: advancePipeline(msg.pipeline, ev) } : msg,
          ),
        );
        return;
      }
      if (ev.kind === "usage") {
        // 라이브 누적 토큰 — 상태줄 "{N}s · {tokens} tokens" 실시간 갱신(단조 증가만 허용).
        if (ev.tokens != null && ev.tokens > 0) {
          const nextTokens = ev.tokens;
          transcriptRevisionRef.current += 1;
          setMessages((m) =>
            m.map((msg) =>
              msg.id === placeholderId && (msg.liveTokens ?? 0) < nextTokens
                ? { ...msg, liveTokens: nextTokens }
                : msg,
            ),
          );
        }
        return;
      }
      if (ev.kind === "reasoning" && ev.reasoning) {
        // thinking 구간 신호 — 상태줄 문구 회전("생각 중…")과 "N초 동안 생각함"의 근거.
        const phase = ev.reasoning.phase;
        const durationMs = ev.reasoning.durationMs;
        transcriptRevisionRef.current += 1;
        setMessages((m) =>
          m.map((msg) => {
            if (msg.id !== placeholderId) return msg;
            const th = msg.thinking ?? { active: false, cumMs: 0 };
            if (phase === "start") {
              return { ...msg, thinking: { active: true, startedAt: Date.now(), cumMs: th.cumMs } };
            }
            if (phase === "delta") {
              // ★모델이 쓴 추론의 첫 줄을 상태줄에 싣는다 — 예전에는 이 텍스트를 버리고
              //   시간만 기록해서 화면에 "생각 중…" 만 돌았다(One 은 이 줄을 보여준다).
              const line = reasoningHeadline(ev.reasoning?.text);
              return line ? { ...msg, thinking: { ...th, active: true, headline: line } } : msg;
            }
            const dur = durationMs ?? (th.startedAt != null ? Date.now() - th.startedAt : 0);
            const summary = reasoningSummary(ev.reasoning?.text);
            const steps = msg.steps ?? [];
            const nextSteps = summary && !steps.some((step) => step.reasoning === true && step.text === summary)
              ? [
                  ...steps,
                  {
                    id: uid(),
                    kind: "thinking" as const,
                    text: summary,
                    reasoning: true,
                    createdAt: Date.now(),
                    activity: "status" as const,
                  },
                ]
              : steps;
            return {
              ...msg,
              thinking: { active: false, cumMs: th.cumMs + dur, lastMs: dur },
              steps: nextSteps,
            };
          }),
        );
        return;
      }
      if (ev.kind === "tool-use" && ev.tool) {
        const screenMode = computerUseModeForTool(ev.tool.name);
        if (screenMode) {
          setAgentScreen({ mode: screenMode });
        }
        for (const text of [ev.tool.result, ev.tool.args]) {
          if (!text) continue;
          for (const raw of localServerUrlsInText(text)) {
            const url = normalizeLocalServerUrl(raw);
            if (!runServerUrlsRef.current.includes(url)) runServerUrlsRef.current.push(url);
          }
        }
        pushWorkflow("tool", ev.status?.trim() || toolWorkflowText(ev.tool, locale), {
          toolName: ev.tool.name,
          tokens: ev.tokens,
        });
        // anchorTextLen: 이 도구 이벤트 도착 시점의 '표시 좌표계' 본문 길이 — ChatStream이
        // 텍스트 사이에 도구 그룹을 영상처럼 끼워 넣는 분할 앵커로 쓴다.
        const anchorTextLen = processedTextLenRef.current;
        transcriptRevisionRef.current += 1;
        setMessages((m) =>
          m.map((msg) =>
            msg.id === placeholderId
              ? {
                  ...msg,
                  // 도구 활동 시작 — 직전 "N초 동안 생각함" 잔류 표시는 걷는다.
                  thinking:
                    msg.thinking && !msg.thinking.active && msg.thinking.lastMs != null
                      ? { ...msg.thinking, lastMs: undefined }
                      : msg.thinking,
                  steps: mergeToolStep(msg.steps ?? [], ev.tool!, {
                    ...fallbackStepMeta,
                    activity: "tool",
                    anchorTextLen,
                  }),
                }
              : msg,
          ),
        );
      } else if (ev.kind === "notice" && ev.notice) {
        // ★호스트 고지는 답변 본문에 섞지 않는다. 자기 행으로 붙는다.
        // Owner text layer: plumbing notices (runtime selection, diagnostics) are not rows.
        const { draft, ...shown } = ev.notice;
        const notice = { ...shown, message: ownerStatus(ev.notice.message, locale, ev.agentName) };
        // The prediction composer's offered next turn: an editable draft in this chat's composer (ChatInput fills it only while the box
        // is empty, so it never replaces what the owner is typing). The host never sends it.
        if (notice.code === GOAL_TURN_PREDICTION_NOTICE_CODE && typeof draft === "string" && draft.trim() && isCurrentChat()) setComposerPrefill(draft);
        if (notice.code === "runtime-fallback" && ev.runtimeSelection) {
          // A fallback is scoped to the running invocation. Work may attach to
          // or replay a One-origin run, but that event must not replace the
          // room's saved selection or the next send/steer will feed the
          // temporary fallback back into execution as a new user choice. The usage banner alone follows the AI that answered.
          const fellBackTo = ev.runtimeSelection;
          void ipc()?.runtime?.detect?.().then((list) => { if (isCurrentChat()) setFallbackRuntime(chipRuntimeFor(list, fellBackTo)); }).catch(() => undefined);
        }
        if (notice.message) {
        transcriptRevisionRef.current += 1;
        setMessages((prev) => {
          const lastAgent = [...prev].reverse().find((m) => m.role === "agent");
          if (!lastAgent) {
            return [
              ...prev,
              { id: uid(), role: "agent" as const, text: "", notices: [{ id: uid(), ...notice }] },
            ];
          }
          return prev.map((m) =>
            m.id === lastAgent.id
              ? { ...m, notices: [...(m.notices ?? []), { id: uid(), ...notice }] }
              : m,
          );
        });
        }
      } else if (ev.kind === "surface" && ev.surface) {
        pushWorkflow("tool", `Surface ready · ${ev.surface.title}`);
        const surfaceId = ev.surfaceId ?? uid();
        setArtifact(null);
        setMediaPreview(null);
        setSurface({ id: surfaceId, manifest: ev.surface });
        void ipc()?.surfaces.getSurface(surfaceId).then((record) => {
          if (!isCurrentChat() || !record || record.chatId !== chatId) return;
          setSurface((current) => current?.id === record.id ? record : current);
        }).catch(() => { /* Remains read-only until its revision handshake succeeds. */ });
        transcriptRevisionRef.current += 1;
        setMessages((m) =>
          m.map((msg) =>
            msg.id === placeholderId
              ? {
                  ...msg,
                  steps: [
                    ...(msg.steps ?? []),
                    {
                      id: uid(),
                      kind: "tool",
                      text: `Surface ready · ${ev.surface!.title}`,
                      tool: "agentlas_surface",
                      agentName: fallbackAgentName,
                      activity: "tool",
                      createdAt: Date.now(),
                      args: JSON.stringify({
                        id: surfaceId,
                        domain: ev.surface!.domain,
                        layout: ev.surface!.layout,
                      }),
                    },
                  ],
                }
              : msg,
          ),
        );
      } else if (ev.kind === "thinking" || ev.kind === "tool-use") {
        const status = ev.status?.trim();
        if (!status || status === lastStatusRef.text) return;
        lastStatusRef.text = status;
        // Stormbreaker supervisor receipts belong in the engine journal, not
        // in an ordinary user's chat transcript. Keep the run visibly active
        // without exposing scope-lock/route plumbing as assistant content.
        if (isInternalLoopStatus(status)) {
          const publicStatus = /session alive, waiting for output/i.test(status)
            ? (locale === "ko" ? "모델이 계속 작업 중" : "The model is still working")
            : (locale === "ko" ? "작업 경로를 준비하는 중" : "Preparing the work path");
          markWorkflowActive(publicStatus);
          // Heartbeats refresh one compact live line. They never append another
          // step/card, which is what previously turned a single long run into
          // dozens of duplicate-looking rows.
          transcriptRevisionRef.current += 1;
          setMessages((current) => current.map((message) =>
            message.id === placeholderId ? { ...message, status: publicStatus } : message
          ));
          return;
        }
        pushWorkflow("status", status);
        transcriptRevisionRef.current += 1;
        setMessages((m) =>
          m.map((msg) =>
            msg.id === placeholderId
              ? {
                  ...msg,
                  steps: [
                    ...(msg.steps ?? []),
                    {
                      id: uid(),
                      kind: ev.kind === "thinking" ? "thinking" : "tool",
                      text: status,
                      createdAt: Date.now(),
                      ...fallbackStepMeta,
                    },
                  ],
                }
              : msg,
          ),
        );
      } else if (ev.kind === "partial" && isLivePartialCommitBoundary(ev)) {
        // Main saved the finished turn as its own row and restarted its buffer at empty.
        // Seal what streamed under that row id and keep the live bubble for the next turn;
        // otherwise a cancel before the next turn's first token re-showed the saved text
        // as an "interrupted answer" (X Marketing 2026-09-27).
        partialTextRef.current = "";
        processedTextLenRef.current = 0;
        transcriptRevisionRef.current += 1;
        const committedId = ev.durableMessageId;
        setMessages((m) => m.flatMap((msg) => {
          if (msg.id !== placeholderId || !msg.text.trim()) return [msg];
          return [
            {
              id: `turn:${committedId}`,
              intellectUiMessageId: msg.intellectUiMessageId ?? msg.id,
              role: msg.role,
              text: msg.text,
              durableMessageId: committedId,
              createdAt: new Date().toISOString(),
              ...(msg.goalResult ? { goalResult: msg.goalResult } : {}),
            },
            { ...msg, text: "", questions: undefined, intellectUiMessageId: `ui:${uid()}` },
          ];
        }));
      } else if (ev.kind === "partial") {
        // 델타 스트림 재조립 — main은 증분(delta)+검증 길이(textLen)만 보낸다.
        // 전문(text) 이벤트는 리플레이/폴백 경로로, 누적 버퍼를 그대로 덮어쓴다.
        let raw: string;
        if (typeof ev.delta === "string") {
          const next = partialTextRef.current + ev.delta;
          if (ev.textLen != null && next.length !== ev.textLen) {
            // 어긋남(리플레이 경계 등 드묾) — 버퍼 스냅샷을 다시 받아 재동기화.
            const api = ipc();
            void api?.invoke.attach(chatId).then((att) => {
              const snap = [...(att?.events ?? [])]
                .reverse()
                .find((e) => e.kind === "partial" && !e.agentId && typeof e.text === "string");
              const snapText = snap?.text;
              if (typeof snapText !== "string") return;
              partialTextRef.current = snapText;
              const resync = extractQuestions(snapText, placeholderId);
              const resyncSetup = stripMultimodalSetup(resync.text);
              processedTextLenRef.current = resyncSetup.text.length;
              transcriptRevisionRef.current += 1;
              setMessages((m) =>
                m.map((msg) => {
                  if (msg.id !== placeholderId) return msg;
                  return {
                    ...msg,
                    text: resyncSetup.text,
                    ...(snap?.goalResult ? { goalResult: snap.goalResult } : {}),
                    streaming: true,
                    questions: resync.questions.length > 0 ? resync.questions : msg.questions,
                    needsMultimodalSetup: resyncSetup.needsSetup || msg.needsMultimodalSetup,
                  };
                }),
              );
            });
            return;
          }
          partialTextRef.current = next;
          raw = next;
        } else {
          raw = ev.text ?? "";
          partialTextRef.current = raw;
        }
        // 변환을 한 번만 수행 — 렌더 본문과 도구 앵커가 같은 좌표계를 공유한다.
        const { text: extractedText, questions } = extractQuestions(raw, placeholderId);
        const setup = stripMultimodalSetup(extractedText);
        processedTextLenRef.current = setup.text.length;
        transcriptRevisionRef.current += 1;
        setMessages((m) =>
          m.map((msg) => {
            if (msg.id !== placeholderId) return msg;
            return {
              ...msg,
              text: setup.text,
              ...(ev.goalResult ? { goalResult: ev.goalResult } : {}),
              streaming: true,
              // 새 텍스트 활동 — 직전 "N초 동안 생각함" 잔류 표시는 걷는다.
              thinking:
                msg.thinking && !msg.thinking.active && msg.thinking.lastMs != null
                  ? { ...msg.thinking, lastMs: undefined }
                  : msg.thinking,
              questions: questions.length > 0 ? questions : msg.questions,
              needsMultimodalSetup: setup.needsSetup || msg.needsMultimodalSetup,
            };
          }),
        );
      } else if (ev.kind === "final") {
        lastFinalRunIdRef.current = sourceRunId ?? runIdRef.current;
        pushWorkflow("status", ev.goalResult && ev.goalResult.status !== "verified"
          ? locale === "ko" ? "보고서 작성됨 · 검증 대기" : "Report ready · verification pending"
          : locale === "ko" ? "완료" : "Done", { tokens: ev.tokens });
        transcriptRevisionRef.current += 1;
        setMessages((m) =>
          dedupeStreamMessages(m.map((msg) => {
            if (msg.id !== placeholderId) return msg;
            const raw = ev.text ?? "";
            const parsed = extractQuestions(raw, msg.id);
            const projectedQuestions = ev.userDecisionRequest?.schemaVersion === "agentlas.user-decision-request.v1"
              ? ev.userDecisionRequest.questions.map((question, index) => ({
                  id: `${msg.id}-q${index}`,
                  ...question,
                }))
              : [];
            const questions = projectedQuestions.length > 0 ? projectedQuestions : parsed.questions;
            const setup = stripMultimodalSetup(parsed.text);
            return {
              ...msg,
              text: setup.text,
              ...(ev.goalResult ? { goalResult: ev.goalResult } : {}),
              ...(ev.durableMessageId ? { durableMessageId: ev.durableMessageId } : {}),
              ...(ev.answerStart && ev.answerStart > 0 && ev.answerStart < setup.text.length && setup.text === raw ? { answerStart: ev.answerStart } : {}),
              imageDataUrls: ev.imageDataUrls ?? msg.imageDataUrls,
              busy: false,
              streaming: false,
              finishedAt: Date.now(),
              thinking: msg.thinking ? { ...msg.thinking, active: false } : msg.thinking,
              needsMultimodalSetup: setup.needsSetup || msg.needsMultimodalSetup,
              tokens: ev.tokens ?? msg.tokens,
              pipeline: completePipeline(msg.pipeline),
              steps: [
                ...(msg.steps ?? []),
                {
                  id: uid(),
                  kind: "thinking",
                  text: locale === "ko" ? "에이전트 작업 완료" : "Agent work completed",
                  agentName: fallbackAgentName,
                  activity: "complete",
                  createdAt: Date.now(),
                },
              ],
              // The terminal event is authoritative. A completed partial fence
              // must not survive a divergent/malformed final or cancellation.
              questions: questions.length > 0 ? questions : undefined,
              questionSourceMessageId: questions.length > 0
                ? ev.userDecisionRequest?.sourceMessageId ?? msg.questionSourceMessageId
                : undefined,
              pendingCommittedReply: undefined,
              pendingContinuationRunId: undefined,
              pendingContinuationAutoResume: undefined,
            };
          })),
        );
        setBusy(false);
        setCancelPending(false);
        cancelRequestedRef.current = false;
        setLiveAgents((prev) =>
          Object.fromEntries(
            Object.entries(prev).map(([k, v]) => [
              k,
              { ...v, active: false, status: locale === "ko" ? "완료" : "Completed" },
            ]),
          ),
        );
        runIdRef.current = null;
        lastRunIdRef.current = null;
        partialTextRef.current = "";
        processedTextLenRef.current = 0;
        subRef.current?.();
        subRef.current = null;
        /* 산출물 자동 패널 오픈 — 답이 만들어 낸 것을 사람이 **클릭하기 전에** 띄운다.
           ★예전엔 이미지만 띄웠다. 그래서 문서·표·코드처럼 실제 작업 산출물 대부분은
           우측 패널이 끝내 비어 있었고("열린 산출물이 아직 없습니다"), 사람은 뭐가
           만들어졌는지 알 수 없었다. 이미지를 우선하되, 없으면 이 답이 언급한 첫 파일을
           **내용까지 읽어서** 올린다. */
        // 실행이 끝나면 화면 자리를 놓아준다 — 그 자리는 이제 산출물이 쓴다.
        setAgentScreen(null);
        const resultText = ev.text ?? "";
        const autoImage = ev.imageDataUrls?.[0]
          ? workspacePreviewFromImageUrl(ev.imageDataUrls[0], 0)
          : null;
        const autoMedia = firstMediaArtifactInText(resultText, mediaBasePaths);
        if (autoImage) {
          setSurface(null);
          setArtifact(null);
          setMediaPreview(autoImage);
        } else if (autoMedia) {
          setSurface(null);
          setArtifact(null);
          setMediaPreview(workspacePreviewFromMedia(autoMedia));
        } else {
          // A runnable local web result is the thing the user wants to inspect,
          // not merely its source file. Keep it in this BrowserWindow's right
          // rail through the native live-view host.
          // 본문에 주소가 없어도 이 실행이 서버를 띄웠다면 그것이 사람이 볼 것이다.
          const liveUrl = localServerUrlsInText(resultText).map(normalizeLocalServerUrl)[0]
            ?? runServerUrlsRef.current[0];
          if (liveUrl) {
            void openWorkspaceFilePreview(workspacePreviewFromLocalServer(liveUrl), "observe");
          } else {
            const produced = linkedFileArtifactsInText(resultText, mediaBasePaths)[0];
            if (produced) void openWorkspaceFilePreview(workspacePreviewFromLinkedFile(produced), "observe");
          }
        }
        // 첫 메시지였으면 main이 자동 제목 생성 → 갱신해서 사이드바도 반영
        const api = ipc();
        void api?.chats.get(chatId).then((c) => {
          if (c && isCurrentChat() && c.id === currentChatIdRef.current) setChat(c);
        });
      } else if (ev.kind === "error") {
        // 어느 경로든 이미 스트리밍된 텍스트는 지우지 않고 완료된 버블로 남긴다.
        // Interrupt steering intentionally cancels only the superseded provider turn.
        // The queued user instruction remains authoritative and Main immediately owns
        // the replacement run, so this internal cancellation must not become a red
        // user-facing failure card.
        const wasUserCancel = cancelRequestedRef.current;
        const failureCode = ev.error?.code?.trim() || "runtime_error";
        const wasSteeringCancel = !wasUserCancel
          && failureCode.toLowerCase() === "cancelled"
          && steerQueueRef.current.length > 0;
        // A stop this window did not press: Stop in another window or on the phone, or the owner ending the Goal. Main stamps
        // `cancelled` on that terminal and sends it to every window attached to the run. It is the owner's own act, like Stop
        // here, and the durable path already draws nothing for it (receiptRecoveryMessage), so it is no failure to show in red.
        const wasStoppedElsewhere = !wasUserCancel && !wasSteeringCancel && isCancellationCode(failureCode);
        const terminalStatus = wasUserCancel || wasStoppedElsewhere
          ? (locale === "ko" ? "취소됨" : "Cancelled")
          : (locale === "ko" ? "중단됨" : "Stopped");
        /*
         * ★사유가 식별자면 화면에 올리지 않는다. 대괄호 안의 코드도 마찬가지다 —
         *   사용자에게 `[runtime_error]` 는 아무 정보가 아니다(실측 2026-09-08).
         *   코드는 진단에 필요하니 title 로 남긴다.
         */
        const rawFailure = ev.error?.message?.trim() ?? "";
        const failureMessage = rawFailure && !looksLikeMachineText(rawFailure)
          ? rawFailure
          : (locale === "ko" ? "실행이 완료되지 않았습니다." : "The run did not complete.");
        const failureId = `run-error:${placeholderId}`;
        const failureText = locale === "ko"
          ? `⚠️ 작업이 완료되지 않았습니다.\n사유: ${failureMessage}`
          : `⚠️ The work did not complete.\nReason: ${failureMessage}`;
        // The person's own Stop leaves its mark: the turn stays in the conversation with its work line ("중지함"), even when nothing was
        // streamed yet. Dropping the empty placeholder left the person's message alone, as if the answer had vanished. The typed
        // `cancelled` code is the same one Main stamps and the activity projection reads (ChatStream workActivityStateFromMessage).
        const stoppedByPerson = wasUserCancel || wasStoppedElsewhere;
        const keepPlaceholder = (m: StreamMessage[]) =>
          m.flatMap((msg) => {
            if (msg.id !== placeholderId) return [msg];
            if (!msg.text || !msg.text.trim()) {
              return stoppedByPerson
                ? [{ ...msg, text: "", busy: false, streaming: false, finishedAt: Date.now(),
                  thinking: msg.thinking ? { ...msg.thinking, active: false } : msg.thinking, pipeline: completePipeline(msg.pipeline),
                  questions: undefined, questionSourceMessageId: undefined, pendingCommittedReply: undefined,
                  pendingContinuationRunId: undefined, pendingContinuationAutoResume: undefined,
                  failure: { code: "cancelled", message: terminalStatus } }]
                : [];
            }
            return [{
              ...msg,
              ...(stoppedByPerson ? { failure: { code: "cancelled", message: terminalStatus } } : {}),
              // Same banner Main stores with the partial (One shows it via history):
              // without it a cut-off stream reads as the finished answer.
              text: isInterruptedPartial(msg.text) ? msg.text : markInterruptedPartial(msg.text, locale),
              busy: false,
              streaming: false,
              finishedAt: Date.now(),
              thinking: msg.thinking ? { ...msg.thinking, active: false } : msg.thinking,
              pipeline: completePipeline(msg.pipeline),
              // A failed/cancelled run cannot leave a question extracted from
              // an earlier partial chunk eligible for confirmation or reload.
              questions: undefined,
              questionSourceMessageId: undefined,
              pendingCommittedReply: undefined,
              pendingContinuationRunId: undefined,
              pendingContinuationAutoResume: undefined,
            }];
          });
        transcriptRevisionRef.current += 1;
        setMessages((current) => {
          const settled = keepPlaceholder(current);
          if (wasUserCancel || wasSteeringCancel || wasStoppedElsewhere || settled.some((message) => message.id === failureId)) return settled;
          return [
            ...settled,
            {
              id: failureId,
              role: "system",
              text: failureText,
              failure: { code: failureCode, message: failureMessage },
            },
          ];
        });
        setBusy(false);
        setCancelPending(false);
        cancelRequestedRef.current = false;
        setLiveAgents((prev) =>
          Object.fromEntries(
            Object.entries(prev).map(([k, v]) => [
              k,
              {
                ...v,
                active: false,
                status: terminalStatus,
              },
            ]),
          ),
        );
        runIdRef.current = null;
        lastRunIdRef.current = null;
        partialTextRef.current = "";
        processedTextLenRef.current = 0;
        subRef.current?.();
        subRef.current = null;
      }
    },
    [agent, chat?.title, chatId, isCurrentChat, locale, mediaBasePaths, openPanelTab, openWorkspaceFilePreview, project?.name, t],
  );

  // consumeEvent를 ref로 미러 — subscribeRun/메타데이터 effect가 consumeEvent identity 변화(agent·
  // agentGroup 세팅 등)에 재구독/재실행되던 churn을 없앤다. 리스너는 항상 최신 consumeEvent를 호출한다.
  // Same events, same order: stream ticks wait for the frame; any other event lands after the queued ticks.
  const consumeEvent = useCallback((rawEv: McpInvocationEvent, placeholderId: string, lastStatusRef: { text: string }, sourceRunId?: string) => {
    const frame = streamTicksRef.current ??= createFrameBatcher({ minIntervalMs: 50 });
    if (isLiveStreamTick(rawEv)) { frame.enqueue(() => applyEvent(rawEv, placeholderId, lastStatusRef, sourceRunId)); return; }
    try { frame.flush(); } finally { applyEvent(rawEv, placeholderId, lastStatusRef, sourceRunId); }
  }, [applyEvent]);

  const consumeEventRef = useRef(consumeEvent);
  useEffect(() => {
    consumeEventRef.current = consumeEvent;
  }, [consumeEvent]);

  // runId 채널 구독 — send()와 재접속 경로 공용. lastStatusRef를 받으면(리플레이 후) 이어서 쓴다.
  // Stable within a chat generation; a queued event from an older view cannot
  // reach the new view's consumeEvent ref, even after A -> B -> A.
  const subscribeRun = useCallback(
    (runId: string, placeholderId: string, lastStatusRef: { text: string } = { text: "" }) => {
      const api = ipc();
      const events = ipcEvents();
      if (!api || !events || !isCurrentChat()) return;
      const channel = api.invoke.eventChannel(runId);
      subRef.current?.();
      const owns = () => isCurrentChat() && runIdRef.current === runId;
      if (typeof api.invoke.replay !== "function") {
        subRef.current = events.on(channel, ev => { if (owns()) consumeEventRef.current(ev, placeholderId, lastStatusRef, runId); });
        return;
      }
      subRef.current = subscribeOrderedRunEvents({ runId, chatId,
        listen: listener => events.on(channel, listener), replay: input => api.invoke.replay(input),
        consume: ev => { if (owns()) consumeEventRef.current(ev, placeholderId, lastStatusRef, runId); },
        recover: async (snapshot, checkpoint) => {
          if (!owns() || !checkpoint.isCurrent() || !snapshot.receipt) return false;
          const terminal = snapshot.receipt.status !== "running" && snapshot.receipt.status !== "cancelling";
          const [ledger, history] = await Promise.all([
            api.runLedger.events(runId, 500),
            terminal ? api.invoke.history(chatId) : Promise.resolve(null),
          ]);
          // A run longer than the 500-event window keeps its later outputs on the rail and reads settled (the rest of the run's
          // sealed outputs and the rows that settle it).
          const lateRows = await readRunLateRowsAfterWindow(api, runId, ledger);
          if (!owns() || !checkpoint.isCurrent()) return false;
          // The snapshot covers every event delivered so far: queued ticks must land before it, not on top of it.
          streamTicksRef.current?.flush();
          const state = { ...projectOneActivityFromLedger(ledger, snapshot.receipt, lateRows), lastSequence: checkpoint.throughOrdinal };
          if (terminal && history) {
            const next = attachMcpStepsToLatestAgent(withoutInterruptedAnswers(history).map(historyEntryToStreamMessage), mcpStepsFromLedger(ledger));
            lastFinalRunIdRef.current = runId;
            setMessages(current => isCurrentChat() && (!runIdRef.current || runIdRef.current === runId) && lastFinalRunIdRef.current === runId ? reconcileTranscriptSnapshot(current.map(message =>
              message.id === placeholderId && message.runId === runId ? { ...message, busy: false, streaming: false, activityState: state } : message), next, null,
              workFollowupOptimisticIds()) : current);
            runIdRef.current = null;
            subRef.current?.(); subRef.current = null;
            setBusy(false); setCancelPending(false); setKeyRequestSheet(null);
            return true;
          }
          const partial = snapshot.partialText === undefined ? undefined : stripMultimodalSetup(extractQuestions(snapshot.partialText, placeholderId).text).text;
          if (snapshot.partialText !== undefined) partialTextRef.current = snapshot.partialText;
          setMessages(current => owns() ? current.map(message => message.id === placeholderId ? { ...message,
            activityState: state, steps: mcpStepsFromLedger(ledger), ...(partial !== undefined ? { text: partial } : {}),
            ...(message.activityRuns?.length ? { activityRuns: message.activityRuns.map(run => run.runId === runId ? { ...run, state } : run) } : {}),
          } : message) : current);
          return true;
        },
      });
    },
    [isCurrentChat],
  );

  // Esc는 현재 보이는 우측 레일만 닫는다. 산출물 자체를 지우면 사용자가 작업을 잃은 것처럼 보인다.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      // 입력창의 Esc 핸들러(자동완성/메뉴 닫기, Cmd/Ctrl+Esc 실행 정지)가 이미 처리했으면 중복 동작 안 함.
      if (e.defaultPrevented) return;
      if (e.key !== "Escape" || !rightPanelOpen) return;
      // One Esc closes one panel: in Space only the pane that holds the focus answers (every pane registers this listener).
      if (embedded && !scopeActive) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) return;
      e.preventDefault();
      closeRightPanel();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closeRightPanel, rightPanelOpen, embedded, scopeActive]);

  // 뷰 상태 미러 — 채팅 전환 effect가 이전 채팅의 마지막 렌더 상태를 스냅샷할 수 있게
  // 매 렌더마다 갱신한다(전환 시점에 messages state는 아직 이전 채팅 것이다).
  // 반드시 아래 전환-리셋 effect보다 먼저 선언되어야 한다(같은 커밋에서 먼저 실행).
  const viewSnapshotRef = useRef<{ messages: StreamMessage[]; liveAgents: Record<string, LiveAgent>; netTimeline: NetTimelineItem[] }>({
    messages: [],
    liveAgents: {},
    netTimeline: [],
  });
  useEffect(() => {
    viewSnapshotRef.current = { messages, liveAgents, netTimeline };
  });
  const prevChatIdRef = useRef<string | null>(null);

  // 채팅 전환 시 이전 채팅의 진행 상태(busy/정지버튼/스트림)가 새 뷰로 새지 않게 리셋.
  // 메타데이터 effect는 번역/콜백 변화에도 다시 돌 수 있으므로, 전환 초기화는 chatId에만 묶는다.
  useEffect(() => {
    if (!chatId) return;
    setHydratedChatId(null);
    transcriptRevisionRef.current += 1;
    // 이전 채팅 뷰를 캐시에 저장 — 되돌아올 때 히스토리 로드를 기다리지 않고 즉시 복원.
    const prevChatId = prevChatIdRef.current;
    prevChatIdRef.current = chatId;
    if (prevChatId && prevChatId !== chatId) {
      saveChatViewSnapshot(prevChatId, viewSnapshotRef.current);
    }
    // 이전 채팅의 메시지/스트림 드래프트를 즉시 비운다 — 안 그러면 이전 채팅이 실행 중일 때
    // (busy 드래프트가 남아) 메타데이터 로드의 hasLiveDraft 가드가 새 채팅에도 옛 세션을 계속
    // 보여준다(다른 챗 눌러도 지금 세션이 뜨는 버그). 캐시 히트면 스냅샷을 즉시 그려 빈 화면
    // 플래시를 없애고, 히스토리 로드가 곧바로 이어서 최신본으로 교체한다(라이브 드래프트 없음).
    const restored = readChatViewSnapshot(chatId);
    transcriptRevisionRef.current += 1;
    olderCursorRef.current = null;
    setOlder(NO_OLDER);
    setEarlierWork(null);
    setMessages(restored?.messages ?? []);
    setBusy(false);
    questionCommitPendingRef.current = null;
    setQuestionCommitPending(false);
    continuationTransportRetryableRef.current.clear();
    setCancelPending(false);
    streamTicksRef.current?.flush();
    runIdRef.current = null;
    lastRunIdRef.current = null;
    lastFinalRunIdRef.current = null;
    partialTextRef.current = "";
    processedTextLenRef.current = 0;
    runServerUrlsRef.current = [];
    setAgentScreen(null);
    setComposerPrefill(null);
    setBrowserDraftRequest(current => current?.recovered ? null : current);
    cancelRequestedRef.current = false;
    steerQueueRef.current = [];
    setQueuedSteers([]);
    workFollowupReviewIdsRef.current.clear();
    setFollowupStates(new Map());
    setArtifact(null);
    setSurface(null);
    setMediaPreview(null);
    restorePreferredRightPanelWidth();
    setRightPanelOpen(false);
    setRightPanelTab("agent");
    setLiveAgents(restored?.liveAgents ?? {});
    setNetTimeline(restored?.netTimeline ?? []);
    setScaffoldedApps({});
    setScaffoldedTools({});
    setInstalledPlugins([]);
    setAllGeneratedApps([]);
    setRestoredFolder(null);
    setSessionNotice(null);
    return () => {
      subRef.current?.();
      subRef.current = null;
      // 라우트 이탈(언마운트)에도 저장한다. 기존에는 같은 마운트 안에서 채팅을
      // 전환할 때만 저장해서, 워크스페이스를 떠났다 돌아오면 캐시가 100% 미스라
      // 매번 빈 화면 + 전체 재로드였다. 채팅 전환 시에는 위 본문 저장과 같은
      // 내용을 한 번 더 쓰는 것뿐이라 무해(멱등)하다.
      saveChatViewSnapshot(chatId, viewSnapshotRef.current);
    };
  }, [chatId, restorePreferredRightPanelWidth]);

  // CLI auto-update가 현재 열려 있는 Work 대화에도 즉시 반영되게 한다. 대시보드는
  // runtime store 방송을 듣지만, 이 화면이 초기 detect 결과만 붙들면 모델/바이너리가
  // 바뀐 뒤 사용자가 모델을 한 번 더 눌러야 새 런타임이 보이는 것처럼 남는다.
  useEffect(() => {
    const api = ipc();
    const events = ipcEvents();
    if (!api || !events?.onStoreChanged || !chatId) return;
    let generation = 0;
    let historyGeneration = 0;
    let disposed = false;
    const refreshHistory = () => {
      if (hydratedChatId !== chatId) return;
      const requestGeneration = ++historyGeneration;
      void api.invoke.history(chatId).then((history) => {
        if (disposed || requestGeneration !== historyGeneration || !isCurrentChat()) return;
        const states = new Map(history.filter((entry) => entry.goalResult).map((entry) => [entry.durableMessageId ?? entry.id, entry.goalResult]));
        const rows = history.map(historyEntryToStreamMessage);
        const notices = rows.filter(message => message.hostNotice?.purpose === "automation-report");
        setMessages((current) => {
          if (disposed || requestGeneration !== historyGeneration || !isCurrentChat()) return current;
          const withReports = mergeAutomationHostNotices(current, notices);
          // A card Main posted while no turn of this chat runs arrives only by this store change (chat-host-notice-refresh.ts).
          const appended = !runIdRef.current && !current.some(message => message.busy || message.streaming)
            ? mergeOwnerDecisionRows(withReports, rows) : withReports;
          if (appended !== current) transcriptRevisionRef.current += 1;
          return reconcileGoalResults(appended, states);
        });
      }).catch(() => undefined);
    };
    const refresh = () => {
      const requestGeneration = ++generation;
      void api.runtime.detect().then((list) => {
        if (requestGeneration !== generation) return;
        if (disposed || !isCurrentChat()) return;
        setActiveRuntime(chipRuntimeFor(list, chat?.runtimeSelection ?? null));
      }).catch(() => undefined);
    };
    /*
     * Re-read the chat record itself, not only the message history. The Goal
     * chip and the "목표 추진" toggle render from `chat.goalId`, which Main owns;
     * refreshing messages alone left a closed Goal drawn as still running until
     * the user navigated away and back.
     * A burst of changes to the open chat (each read is up to 1.9 MB of history) collapses into one read 250 ms
     * after the last, at most 1 s after the first (perf review R-10).
     */
    const refreshOpenChat = createTrailingDebounce({ waitMs: 250, maxWaitMs: 1_000, run: () => {
      if (disposed) return;
      void api.chats.get(chatId).then((next) => {
        if (!disposed && next?.id === currentChatIdRef.current && isCurrentChat()) setChat(next);
      }).catch(() => undefined);
      refreshHistory();
    } });
    const unsubscribe = events.onStoreChanged((change) => {
      if (change.entity === "runtime") { refresh(); return; }
      /*
       * ★목표가 닫혀도 화면이 그 사실을 못 받던 자리 (QA 실측 2026-09-08).
       *
       * 목표가 완료되면 Main 은 계약을 닫고 대화의 목표 결속을 풀며 store 변경을
       * 알린다. 원장은 정확했다 — 계약 completed, 대화의 목표 번호 null. 그런데 이
       * 구독은 `entity === "runtime"` 만 보고 있어서 **chat 변경을 아무도 안 받았다.**
       * 그래서 끝난 목표의 칩과 "목표 추진" 토글이 화면에 계속 떠 있었고, 다른 대화에
       * 갔다 와야(=다시 읽어야) 그제야 사라졌다. 사용자에게는 "목표가 안 닫힌다"로 보인다.
       *
       * 이 대화가 바뀌었다고 알려 오면 대화를 다시 읽는다. 목표 결속·제목처럼 Main 이
       * 소유한 값은 이 경로로만 화면에 도착한다.
       */
      if (change.entity === "chat" && change.id === chatId) refreshOpenChat.call();
    });
    // Subscribe before catch-up so an append during initial hydration is read.
    refreshHistory();
    return () => { disposed = true; unsubscribe(); refreshOpenChat.cancel(); };
  }, [chat?.runtimeSelection, chatId, hydratedChatId, isCurrentChat]);

  /*
   * The runtime the usage banner above the composer reads is the one the model chip shows: this conversation's pin. It was read
   * when the conversation opened and when the runtimes changed, never when the pin changed, so after the person picked another
   * model (here, in another window or on the phone) the banner still spoke about the model they had just left ("Codex limit"
   * under a Haiku chip). One key per conversation and pin; the first key of a conversation is the load above.
   */
  const pinnedRuntimeKey = chat ? JSON.stringify([chat.id, chat.runtimeSelection ?? null]) : null;
  const pinnedRuntimeKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const previous = pinnedRuntimeKeyRef.current;
    pinnedRuntimeKeyRef.current = pinnedRuntimeKey;
    if (previous !== null && previous !== pinnedRuntimeKey) setFallbackRuntime(null);
    const api = ipc();
    if (!api?.runtime?.detect || !chat || pinnedRuntimeKey === null || previous === null || previous === pinnedRuntimeKey) return;
    if ((JSON.parse(previous) as [string])[0] !== chat.id) return;
    let disposed = false;
    const pin = chat.runtimeSelection ?? null;
    void api.runtime.detect().then((list) => {
      if (!disposed) setActiveRuntime(chipRuntimeFor(list, pin));
    }).catch(() => undefined);
    return () => { disposed = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinnedRuntimeKey]);

  // The transcript is durable, so the Agent work panel must be durable too.
  // Rebuild terminal run activity from Main's redacted run ledger after a
  // reload instead of showing "Idle / 0 steps" beside a completed team reply.
  useEffect(() => {
    const api = ipc();
    if (!api || !chatId) return;
    let cancelled = false;
    void api.invoke.latestReceipt(chatId)
      .then(async (receipt) => {
        if (
          !receipt ||
          receipt.status === "running" ||
          receipt.status === "cancelling"
        ) return null;
        const events = await api.runLedger.events(receipt.runId, 500);
        return workflowSnapshotFromLedger(events, locale);
      })
      .then((snapshot) => {
        if (cancelled || !snapshot || snapshot.timeline.length === 0) return;
        setLiveAgents((current) =>
          Object.keys(current).length > 0 ? current : snapshot.liveAgents,
        );
        setNetTimeline((current) => current.length > 0 ? current : snapshot.timeline);
      })
      .catch(() => {
        // A missing historical ledger must not block the transcript itself.
      });
    return () => {
      cancelled = true;
    };
  }, [chatId, locale]);

  // 메타데이터 로드
  useEffect(() => {
    const api = ipc();
    if (!api || !chatId) { if (embedded) setEmbeddedLoadFailed(true); return; }
    let cancelled = false;
    void (async () => {
      const bookmarkGeneration = ++hubBookmarkGenerationRef.current;
      const rosterGeneration = ++agentRosterGenerationRef.current;
      const c = await api.chats.get(chatId);
      if (cancelled || !c) {
        if (!c) { if (embedded) setEmbeddedLoadFailed(true); else router.replace("/"); }
        return;
      }
      if (chatBelongsToOne(c)) {
        const oneTask = await api.tasks.findForChat(c.id).catch(() => null);
        router.replace(oneTask
          ? `/one?task=${encodeURIComponent(oneTask.id)}`
          : `/one?chat=${encodeURIComponent(c.id)}`);
        return;
      }
      if (embedded) setEmbeddedLoadFailed(false);
      setChat(c);
      setTitleDraft(c.title);
      // The local agent roster is the only metadata that gates composing a
      // message. 허브, MCP, project, and generated-App reads are independent:
      // one slow optional domain must never leave a valid local chat disabled.
      const agents = await api.team.list();
      if (cancelled) return;
      if (agentRosterGenerationRef.current === rosterGeneration) {
        setAllAgents(agents);
      }
      setAgent(agents.find((a) => a.id === c.agentId) ?? null);

      void api.firms.list().then((firms) => {
        if (!cancelled && agentRosterGenerationRef.current === rosterGeneration) setAllFirms(asList(firms));
      }).catch(() => undefined);
      void api.projects.list().then((projects) => {
        if (!cancelled) setAllProjects(asList(projects));
      }).catch(() => undefined);
      void api.env.list().then((envVars) => {
        if (!cancelled) {
          // @ 멘션에는 실제 값이 있는 키만 노출한다.
          setAllEnvKeys(envVars.filter((entry) => entry.hasValue).map((entry) => entry.key));
        }
      }).catch(() => undefined);
      void api.mcpTools.listInstalled().then((plugins) => {
        if (!cancelled) setInstalledPlugins(asList(plugins));
      }).catch(() => undefined);
      // 자동 브리지가 붙여 두고 승인을 기다리는 도구. 실행 중에는 영수증 한 줄로만
      // 지나가서, 그 순간을 놓치면 어디서 무엇을 켜는지 알 수 없었다.
      void api.mcpTools.pendingHubApprovals().then((rows) => {
        if (!cancelled) setPendingHubApprovals(asList(rows));
      }).catch(() => undefined);
      void api.appFactory.listApps(chatId).then((generatedApps) => {
        if (!cancelled) setAllGeneratedApps(asList(generatedApps));
      }).catch(() => undefined);
      void api.marketplace.bookmarks().then((bookmarks) => {
        if (!cancelled && hubBookmarkGenerationRef.current === bookmarkGeneration) setHubBookmarks(bookmarks);
      }).catch(() => undefined);
      const hydrationRevision = transcriptRevisionRef.current;
      const clearedBefore = historyClearedRef.current;
      void Promise.all([
        api.invoke.history(chatId),
        fetchCommittedReplies(api, chatId),
        api.invoke.latestReceipt(chatId).catch(() => null),
        // The newest runs only: the words wait for this read. The older ones follow once the conversation is shown (below).
        typeof api.runLedger?.chatTimeline === "function"
          ? api.runLedger.chatTimeline(chatId, { maxRuns: WORK_TIMELINE_FIRST_RUNS, eventsPerRun: WORK_TIMELINE_EVENTS_PER_RUN }).catch(() => [])
          : Promise.resolve([]),
      ])
        .then(async ([history, committedReplies, receipt, timelineWindow]) => {
          if (cancelled || !isCurrentChat()) return;
          const ledgerEvents = receipt && receipt.status !== "running" && receipt.status !== "cancelling"
            ? await api.runLedger.events(receipt.runId, 500).catch(() => [])
            : [];
          // A run longer than the 400-event window lists the outputs it wrote past it too and reads settled: its answer anchor
          // is the `mcp_final` row past the window (the rest of its sealed outputs and the rows that settle it).
          const chatTimeline = await withLateRunRows(api, timelineWindow, WORK_TIMELINE_EVENTS_PER_RUN);
          if (cancelled || !isCurrentChat()) return;
          const mcpSteps = mcpStepsFromLedger(ledgerEvents);
          if (
            requestedFocusMessageId
            && !history.some((entry) => entry.id === requestedFocusMessageId)
          ) {
            setSessionNotice(
              locale === "ko"
                ? "이 작업 기록의 원문 메시지는 삭제되었습니다. 세션의 현재 위치를 열었습니다."
                : "The original message for this work record was deleted. The current session is open.",
            );
          }
          const historyMessages: StreamMessage[] = restoreAnsweredQuestions(
            withoutInterruptedAnswers(history).map(historyEntryToStreamMessage),
            committedReplies,
          );
          // The ledger is the canonical Work projection too: preserve each run's
          // identity and One reducer state on the assistant row it produced. Fall
          // back to the legacy step-only projection only when this older/partial
          // database has no projectable run events.
          const oldest = history[0];
          if (history.length >= WORK_HISTORY_ROWS && oldest?.createdAt && olderCursorRef.current?.chatId !== chatId) {
            const cursor = { id: oldest.id, createdAt: oldest.createdAt };
            olderCursorRef.current = { chatId, cursor };
            void api.chats.messagesPage?.({ chatId, limit: 1, before: cursor, conversation: true })
              .then((page) => { if (olderCursorRef.current?.cursor === cursor && page.messages.length) setOlder({ ...NO_OLDER, chatId, available: true }); }).catch(() => undefined);
          }
          const seeded = seedWorkRunProjections(chatId, chatTimeline, projectWorkRun);
          workRunProjectionsRef.current = seeded.cache;
          const hydratedHistory = attachHydratedWorkProjections(historyMessages, history, seeded.projections);
          const historyWithMcp = hasHydratedWorkActivities(hydratedHistory)
            ? hydratedHistory
            : attachMcpStepsToLatestAgent(historyMessages, mcpSteps);
          const recovery = receiptRecoveryMessage(receipt, locale);
          const restoredMessages = appendReceiptRecovery(historyWithMcp, recovery);
          setHydratedChatId(chatId);
          setMessages((current) => {
            if (cancelled || !isCurrentChat() || historyClearedRef.current !== clearedBefore) return current;
            const hasLiveDraft = current.some((msg) => msg.busy || msg.streaming);
            // History and the redacted run ledger are separate reads. If the
            // history read wins a race with a just-finished live stream, keep
            // that stream's tool-backed outputs while adopting the durable
            // message IDs/text. Otherwise a late hydration silently removes
            // files, charts, or previews from the right rail.
            // The run may have answered first: then the saved messages go before what stands there.
            if (hasLiveDraft || transcriptRevisionRef.current !== hydrationRevision) return putSavedBeforeLive(current, restoredMessages, attachLiveWorkPlaceholder);
            const restored = preserveRichStepsBySignature(current, restoredMessages);
            const ids = new Set(restored.map(message => message.id));
            const pendingIds = workFollowupOptimisticIds();
            return [...restored, ...current.filter(message => pendingIds.has(message.id) && !ids.has(message.id))];
          });
          if (timelineWindow.length < WORK_TIMELINE_FIRST_RUNS) return;
          // A settle that ran in between has read the whole window itself and put another cache in place.
          const older = await completeWorkRunProjections({ chatId, cache: seeded.cache, project: projectWorkRun,
            window: () => api.runLedger.chatTimeline(chatId, { maxRuns: WORK_TIMELINE_RUNS, eventsPerRun: 1 }),
            events: (runId) => api.runLedger.events(runId, WORK_TIMELINE_EVENTS_PER_RUN),
            lateRows: (entries) => withLateRunRows(api, entries, WORK_TIMELINE_EVENTS_PER_RUN),
            wanted: () => !cancelled && isCurrentChat() && workRunProjectionsRef.current === seeded.cache,
          }).catch(() => null); // the words and the newest work stand; the next settle reads the window again
          if (!older || historyClearedRef.current !== clearedBefore) return;
          workRunProjectionsRef.current = older.cache;
          const full = attachHydratedWorkProjections(historyMessages, history, older.projections);
          setMessages((current) => (cancelled || !isCurrentChat() ? current : withOlderWork(current, full)));
          const known = full.filter((row) => !row.unboundRun);
          setEarlierWork({ chatId, rows: known });
          // The answers whose runs came before that window.
          const windowStart = older.projections[0]?.receipt.startedAt, edge = windowStart ? history.findIndex((entry) => (entry.createdAt ?? "") > windowStart) : -1;
          if (edge < 2 || older.projections.length < WORK_TIMELINE_RUNS || typeof api.chats.messagesPage !== "function") return;
          const page = await api.chats.messagesPage({ chatId, limit: Math.min(edge, WORK_HISTORY_ROWS), before: { id: history[edge]!.id, createdAt: history[edge]!.createdAt! }, conversation: true }).catch(() => null);
          const wanted = () => !cancelled && isCurrentChat();
          const earlier = page && await completeWorkRunProjections({ chatId, cache: { chatId, runs: new Map() }, project: projectWorkRun, wanted,
            window: async () => (page.runs ?? []).map((run) => ({ receipt: run, events: [] })),
            events: (runId) => api.runLedger.events(runId, WORK_TIMELINE_EVENTS_PER_RUN),
            lateRows: (entries) => withLateRunRows(api, entries, WORK_TIMELINE_EVENTS_PER_RUN) }).catch(() => null);
          if (!earlier || !wanted()) return;
          const rows = attachHydratedWorkProjections(historyMessages.filter((row) => page.messages.some((entry) => entry.id === row.id)), page.messages, earlier.projections, true);
          const read = new Set(rows.map((row) => row.id));
          setEarlierWork({ chatId, rows: [...rows, ...known.filter((row) => !read.has(row.id))] });
        }).catch(() => {
          if (cancelled || !isCurrentChat()) return;
          setHydratedChatId(chatId);
          /*
           * ★대화를 못 읽었는데 화면이 **아무 말도 안 했다** (실측 2026-09-08).
           *   그러면 빈 대화와 구별되지 않아 사용자는 자기 기록이 사라진 줄 안다.
           *   읽기 실패는 사실이 아니다 — 사실인 척하지 않는다.
           */
          setSessionNotice(
            requestedFocusMessageId
              ? (locale === "ko"
                ? "이 작업 기록을 불러오지 못했습니다. 아래에 보이는 것이 전부가 아닐 수 있습니다. 다시 열어 보세요."
                : "This conversation could not be loaded. What you see may not be everything. Try opening it again.")
              : (locale === "ko"
                ? "이 대화를 불러오지 못했습니다. 지워진 것이 아니라 읽지 못한 것입니다 — 다시 열어 보세요."
                : "This conversation could not be loaded. It was not deleted. The read failed. Try opening it again."),
          );
        });
      // 역할 기본값 또는 이 채팅의 exact pin — 헤더 칩 표시용.
      void api.runtime.detect().then((list) => {
        if (cancelled) return;
        // Inventory reads never clear or rewrite a durable session choice. The
        // cross-provider picker can replace an unavailable pin explicitly.
        setActiveRuntime(chipRuntimeFor(list, c.runtimeSelection ?? null));
      });
      // 패널 노출 결정: 사용자가 명시적으로 접고/편 선호값이 있으면 그것을 우선,
      // 없으면 working_folder가 저장돼 있을 때만 자동 노출.
      void api.workspace.get(chatId).then((savedFolder) => {
        if (cancelled) return;
        const rightPanelPreference = readRightPanelPreference();
        if (rightPanelPreference?.open && rightPanelPreference.tab !== "panel") {
          // A pane the person is not working in stays closed: restoring the stored "open" in every pane at once is the same all-panes-open bug.
          // A narrow window does not restore it either: there the rail would lie over the conversation (see the fold effect above).
          const narrowWindow = typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 760px)").matches;
          if (followsPanelPreferenceRef.current && !narrowWindow) {
            setRightPanelTab(rightPanelPreference.tab);
            setRightPanelOpen(true);
          }
        } else if (!rightPanelPreference && savedFolder && !embedded) {
          // An embedded surface (the Finance chat) opens its rail only when the owner does: its answers carry their own result cards.
          setRightPanelTab("file");
          setRightPanelOpen(true);
        } else if (rightPanelPreference?.tab !== "panel") {
          setRightPanelOpen(false);
        }
        // Keep the actual folder binding without inferring a previous session.
        setRestoredFolder(savedFolder ?? null);
      }).catch(() => undefined);
      if (c.projectId) {
        void api.projects.get(c.projectId).then((projectRecord) => {
          if (!cancelled) setProject(projectRecord);
        }).catch(() => undefined);
      }
      if (c.firmId) {
        void api.firms.get(c.firmId).then((firmRecord) => {
          if (!cancelled) setFirm(firmRecord);
        }).catch(() => undefined);
        // 네트워크 패널 명단용 — 정규화된 3-tier 조직 (리졸버 결과 또는 orgChart 파생)
        void api.firms.getResolvedOrg(c.firmId).then((o) => {
          if (!cancelled) setResolvedOrg(o);
        });
      } else {
        setFirm(null);
        setResolvedOrg(null);
      }
      // 진행 중 실행 재접속 — 이 채팅이 백그라운드로 돌고 있으면(다른 채팅 갔다 옴) 스트림·정지버튼 복구.
      // 버퍼된 이벤트를 리플레이해 진행 중 버블을 재구성하고, runId 채널을 구독해 이후 스트림을 받는다.
      const attached = await api.invoke.attach(chatId);
      if (!cancelled) restoreWorkFollowupQueue(attached);
      if (!cancelled && attached && !runIdRef.current && attached.runId !== lastFinalRunIdRef.current) {
        const placeholderId = uid();
        // 원 실행 시작 시각을 우선 — 재진입 시 상태줄 경과가 0s부터 다시 세지 않게.
        const attachedStartedAt = attached.startedAt ? Date.parse(attached.startedAt) : NaN;
        const startedAt = Number.isFinite(attachedStartedAt) ? attachedStartedAt : Date.now();
        const reconnectAgent = agents.find((a) => a.id === c.agentId);
        const reconnectAgentName = reconnectAgent ? pickLocalized(reconnectAgent, locale).name : t("chat.assistant_fallback");
        transcriptRevisionRef.current += 1;
        setMessages((m) => attachLiveWorkPlaceholder(m, {
            id: placeholderId,
            role: "agent",
            text: "",
            runId: attached.runId,
            busy: true,
            startedAt,
            steps: [
              {
                id: uid(),
                kind: "thinking",
                text: t("chat.status.sending"),
                agentName: reconnectAgentName,
                activity: "start",
                createdAt: startedAt,
              },
            ],
          }));
        setBusy(true);
        setCancelPending(false);
        streamTicksRef.current?.flush();
        runIdRef.current = attached.runId;
        lastRunIdRef.current = attached.runId;
        const lastStatusRef = { text: "" };
        if (runIdRef.current === attached.runId) subscribeRun(attached.runId, placeholderId, lastStatusRef);
        if (typeof api.invoke.replay !== "function") for (const ev of attached.events) consumeEventRef.current(ev, placeholderId, lastStatusRef, attached.runId);
      }
    })().catch((error) => {
      if (cancelled) return;
      console.error("[chat] critical metadata load failed", error);
      if (embedded) setEmbeddedLoadFailed(true);
      setSessionNotice(
        locale === "ko"
          ? "로컬 에이전트 목록을 불러오지 못했습니다. 새로고침 후 다시 시도하세요."
          : "The local agent roster could not be loaded. Refresh and try again.",
      );
    });
    return () => {
      cancelled = true;
    };
    // consumeEvent를 deps에서 제외(ref로 접근) — agent/agentGroup 세팅이 이 effect를 재실행시켜
    // attach가 중복 placeholder를 만들고 구독을 갈아치우던 churn을 없앤다. subscribeRun은 이제 안정적.
  }, [chatId, locale, requestedFocusMessageId, router, subscribeRun, t, restoreWorkFollowupQueue]);

  useEffect(
    () =>
      onAgentRosterChange((change) => {
        const generation = ++agentRosterGenerationRef.current;
        setAllAgents((previous) => [
          change.agent,
          ...previous.filter((agent) => agent.id !== change.agent.id),
        ]);
        const api = ipc();
        if (!api) return;
        void Promise.all([api.team.list(), api.firms.list()])
          .then(([agents, firms]) => {
            if (agentRosterGenerationRef.current !== generation) return;
            setAllAgents(agents);
            setAllFirms(firms);
          })
          .catch(() => {
            // The imported agent remains available from the durable success
            // event even if a follow-up roster read is temporarily unavailable.
          });
      }),
    [],
  );

  // ── 세션 recap ──────────────────────────────────────────
  // 기준점(last_viewed_at)은 이 채팅을 "떠날 때"(hidden/언마운트) 갱신하고, "돌아왔을 때"(visible)
  // 그 이후 도착한 에이전트 응답을 평가한다. 이러면 내가 지켜본 메시지는 recap되지 않고,
  // 자리를 비운 사이 백그라운드로 쌓인 응답만 한 줄 요약으로 뜬다.
  useEffect(() => {
    const api = ipc();
    if (!api || !chatId) return;
    let cancelled = false;
    recapGenerationRef.current += 1;
    setRecap(null); // 채팅 전환 시 이전 recap 제거
    const evalRecap = async () => {
      if (typeof document !== "undefined" && document.hidden) return;
      const requestGeneration = ++recapGenerationRef.current;
      const r = await api.chats.recap(chatId).catch(() => null);
      if (!cancelled && requestGeneration === recapGenerationRef.current && r?.summary) {
        setRecap({ summary: r.summary, count: r.count });
      }
    };
    const markViewed = () => {
      void api.chats.markViewed(chatId).catch(() => undefined);
    };
    void evalRecap();
    const onVis = () => {
      if (document.hidden) markViewed();
      else void evalRecap();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVis);
      markViewed(); // 이 채팅을 떠날 때 기준점을 지금으로 옮긴다
    };
  }, [chatId]);

  // Library > Generated surfaces can deep-link back to the originating chat and
  // reopen the durable Workbench surface without requiring a live invocation.
  useEffect(() => {
    const api = ipc();
    if (!api || !chatId || !surfaceParam) return;
    let cancelled = false;
    void api.surfaces.getSurface(surfaceParam).then((record) => {
      if (cancelled || !record || record.chatId !== chatId) return;
      setArtifact(null);
      setMediaPreview(null);
      setSurface(record);
      openPanelTab("panel");
    });
    return () => {
      cancelled = true;
    };
  }, [chatId, openPanelTab, surfaceParam]);

  // 재접속 안전망 — 진행 중이라 여겼는데(runIdRef) main의 실행 목록에서 이 채팅이 빠졌으면
  // (attach 스냅샷↔구독 틈에 final 이벤트를 놓친 경우) 히스토리를 다시 읽어 최종 답변으로 화해.
  useEffect(() => {
    const api = ipc();
    const events = ipcEvents();
    if (!api || !events || !chatId) return;
    return events.onActiveChats((ids) => {
      const isActive = ids.includes(chatId);
      const wasActive = activeChatSeenRef.current;
      activeChatSeenRef.current = isActive;
      if (isActive) {
        // Main owns the steering queue and starts the next run with a new runId.
        // Attach as soon as that run becomes active; otherwise this renderer
        // stays subscribed to the cancelled run until the user leaves and
        // re-enters the chat.
        if (runIdRef.current) return;
        void api.invoke.attach(chatId).then((attached) => {
          // Goal verification keeps the completed run attachable. Replaying
          // its final into a new placeholder would display the answer twice.
          // A successor continuation has a different run id and still attaches.
          if (!attached || runIdRef.current || attached.runId === lastFinalRunIdRef.current) return;
          const placeholderId = uid();
          const attachedStartedAt = attached.startedAt ? Date.parse(attached.startedAt) : NaN;
          const startedAt = Number.isFinite(attachedStartedAt) ? attachedStartedAt : Date.now();
          const reconnectAgentName = agent ? pickLocalized(agent, locale).name : t("chat.assistant_fallback");
          transcriptRevisionRef.current += 1;
          setMessages((current) => attachLiveWorkPlaceholder(current, {
              id: placeholderId,
              role: "agent",
              text: "",
              runId: attached.runId,
              busy: true,
              startedAt,
              steps: [{
                id: uid(),
                kind: "thinking",
                text: locale === "ko" ? "새 방향을 반영하는 중" : "Applying the new direction",
                agentName: reconnectAgentName,
                activity: "start",
                createdAt: startedAt,
              }],
            }));
          restoreWorkFollowupQueue(attached);
          setBusy(true);
          setCancelPending(false);
          streamTicksRef.current?.flush();
          runIdRef.current = attached.runId;
          lastRunIdRef.current = attached.runId;
          partialTextRef.current = "";
          processedTextLenRef.current = 0;
          const lastStatusRef = { text: "" };
          if (runIdRef.current === attached.runId) subscribeRun(attached.runId, placeholderId, lastStatusRef);
          if (typeof api.invoke.replay !== "function") for (const event of attached.events) consumeEventRef.current(event, placeholderId, lastStatusRef, attached.runId);
        }).catch(() => undefined);
        return;
      }
      // Reconcile whenever THIS chat stops being active — not only when this
      // view owns the run. runIdRef is set only for runs this renderer itself
      // started, so a run begun by an automation, a schedule, the phone bridge,
      // another window, or one already in flight when the view opened left this
      // handler returning immediately: the answer sat in the database and the
      // screen kept showing the old state until the user navigated away and
      // back. Owner-reported 2026-08-03, across every session.
      if (!runIdRef.current && !wasActive) return;
      const endedRunId = runIdRef.current;
      streamTicksRef.current?.flush();
      runIdRef.current = null;
      subRef.current?.();
      subRef.current = null;
      setBusy(false);
      setCancelPending(false);
      setLiveAgents((prev) =>
        Object.fromEntries(Object.entries(prev).map(([k, v]) => [k, { ...v, active: false }])),
      );
      // A run this view did not start has no runId here, so there is no receipt
      // to fetch — the history refetch below is what actually surfaces its
      // answer, and that is the whole point of reconciling those runs too.
      const receiptPromise =
        endedRunId && typeof api.invoke.receipt === "function"
          ? api.invoke.receipt(endedRunId).catch(() => null)
          : Promise.resolve(null);
      const historyRevision = transcriptRevisionRef.current;
      // Only the runs whose receipt changed are re-read (normally the one that ended), never the whole window again.
      const projectionCache = workRunProjectionsRef.current?.chatId === chatId ? workRunProjectionsRef.current : null;
      void Promise.all([
        api.invoke.history(chatId),
        receiptPromise,
        fetchCommittedReplies(api, chatId),
        api.runLedger.chatTimeline(chatId, workRunTimelineRequest(projectionCache, chatId)).catch(() => []),
      ]).then(async ([h, receipt, committedReplies, chatTimeline]) => {
        const ledgerEvents = receipt && receipt.status !== "running" && receipt.status !== "cancelling"
          ? await api.runLedger.events(receipt.runId, 500).catch(() => [])
          : [];
        const synced = await syncWorkRunProjections({ chatId, cache: projectionCache, timeline: chatTimeline,
          events: (runId) => api.runLedger.events(runId, WORK_TIMELINE_EVENTS_PER_RUN),
          full: () => api.runLedger.chatTimeline(chatId, { maxRuns: WORK_TIMELINE_RUNS, eventsPerRun: WORK_TIMELINE_EVENTS_PER_RUN }),
          project: projectWorkRun,
          lateRows: (entries) => withLateRunRows(api, entries, WORK_TIMELINE_EVENTS_PER_RUN),
          settled: receipt && ledgerEvents.length > 0 ? { runId: receipt.runId, events: ledgerEvents } : null });
        const lateRows = await readRunLateRowsAfterWindow(api, receipt?.runId, ledgerEvents);
        if (!isCurrentChat() || (runIdRef.current && runIdRef.current !== endedRunId)) return;
        workRunProjectionsRef.current = synced.cache;
        const historyMessages = restoreAnsweredQuestions(withoutInterruptedAnswers(h).map(historyEntryToStreamMessage), committedReplies);
        const hydrated = attachHydratedWorkProjections(historyMessages, h, synced.projections);
        const next = hasHydratedWorkActivities(hydrated)
          ? hydrated
          : attachMcpStepsToLatestAgent(historyMessages, mcpStepsFromLedger(ledgerEvents));
        const recovery = receiptRecoveryMessage(receipt, locale);
        const status = receiptRecoveryStatus(receipt, locale);
        setLiveAgents((prev) =>
          Object.fromEntries(Object.entries(prev).map(([k, v]) => [k, { ...v, active: false, status }])),
        );
        setMessages((current) => {
          if (transcriptRevisionRef.current !== historyRevision) return current;
          const optimisticIds = workFollowupOptimisticIds();
          // Active-chat removal can beat the frame that consumes the terminal
          // event. Settle only its canonical run before the live-draft guard;
          // a newer run still keeps that guard and its subscription intact.
          return reconcileTranscriptSnapshot(settleOrphanedLiveRows(settleTranscriptRun(current, receipt, endedRunId, chatId, ledgerEvents, lateRows), endedRunId), next, recovery, optimisticIds);
        });
      });
    });
  }, [agent, chatId, locale, subscribeRun, t, restoreWorkFollowupQueue, workFollowupOptimisticIds]);

  // 안전망 보강 (무한 '진행중' 방지) — onActiveChats 브로드캐스트를 놓치는 레이스(빠른/조기 종료 실행이
  // runId 설정·구독 전에 끝나 final/activeChats를 모두 놓친 경우)에 대비한다. busy 동안 main의 활성 실행
  // 목록을 주기적으로 확인해, 이 채팅의 실행이 이미 끝났으면(=답변은 DB에 영속화됨) 히스토리로 화해한다.
  useEffect(() => {
    if (!busy || !chatId) return;
    const api = ipc();
    if (!api) return;
    let stopped = false;
    const reconcile = async () => {
      if (stopped) return;
      // 탭 숨김 시 이 tick만 skip(타이머·escalation 유지) — 백그라운드 폴링 폭주 방지.
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        const ids = await api.invoke.activeChats();
        if (stopped || !runIdRef.current || ids.includes(chatId)) return;
        // main은 이 실행을 끝냈는데 UI는 여전히 진행중 → final/activeChats를 놓친 것. 화해.
        const endedRunId = runIdRef.current;
        streamTicksRef.current?.flush();
        runIdRef.current = null;
        lastRunIdRef.current = null;
        subRef.current?.();
        subRef.current = null;
        setBusy(false);
        setCancelPending(false);
        setLiveAgents((prev) =>
          Object.fromEntries(Object.entries(prev).map(([k, v]) => [k, { ...v, active: false }])),
        );
        const historyRevision = transcriptRevisionRef.current;
        const [h, receipt, committedReplies] = await Promise.all([
          api.invoke.history(chatId),
          endedRunId && typeof api.invoke.receipt === "function"
            ? api.invoke.receipt(endedRunId).catch(() => null)
            : Promise.resolve(null),
          fetchCommittedReplies(api, chatId),
        ]);
        const projectionCache = workRunProjectionsRef.current?.chatId === chatId ? workRunProjectionsRef.current : null;
        const chatTimeline = await api.runLedger.chatTimeline(chatId, workRunTimelineRequest(projectionCache, chatId)).catch(() => []);
        const ledgerEvents = receipt && receipt.status !== "running" && receipt.status !== "cancelling"
          ? await api.runLedger.events(receipt.runId, 500).catch(() => [])
          : [];
        const synced = await syncWorkRunProjections({ chatId, cache: projectionCache, timeline: chatTimeline,
          events: (runId) => api.runLedger.events(runId, WORK_TIMELINE_EVENTS_PER_RUN),
          full: () => api.runLedger.chatTimeline(chatId, { maxRuns: WORK_TIMELINE_RUNS, eventsPerRun: WORK_TIMELINE_EVENTS_PER_RUN }),
          project: projectWorkRun,
          lateRows: (entries) => withLateRunRows(api, entries, WORK_TIMELINE_EVENTS_PER_RUN),
          settled: receipt && ledgerEvents.length > 0 ? { runId: receipt.runId, events: ledgerEvents } : null });
        const lateRows = await readRunLateRowsAfterWindow(api, receipt?.runId, ledgerEvents);
        if (!stopped && isCurrentChat() && (!runIdRef.current || runIdRef.current === endedRunId)) {
          workRunProjectionsRef.current = synced.cache;
          const historyMessages = restoreAnsweredQuestions(withoutInterruptedAnswers(h).map(historyEntryToStreamMessage), committedReplies);
          const hydrated = attachHydratedWorkProjections(historyMessages, h, synced.projections);
          const next = hasHydratedWorkActivities(hydrated)
            ? hydrated
            : attachMcpStepsToLatestAgent(historyMessages, mcpStepsFromLedger(ledgerEvents));
          const recovery = receiptRecoveryMessage(receipt, locale);
          const status = receiptRecoveryStatus(receipt, locale);
          setLiveAgents((prev) =>
            Object.fromEntries(Object.entries(prev).map(([k, v]) => [k, { ...v, active: false, status }])),
          );
          setMessages((current) => (
            transcriptRevisionRef.current === historyRevision
              ? reconcileTranscriptSnapshot(
                  settleOrphanedLiveRows(settleTranscriptRun(current, receipt, endedRunId, chatId, ledgerEvents, lateRows), endedRunId),
                  next,
                  recovery,
                  workFollowupOptimisticIds(),
                )
              : current
          ));
        }
      } catch {
        /* 무시 — 다음 틱에 재시도 */
      }
    };
    const first = setTimeout(reconcile, 700);
    // While a run is live the history and ledger are re-read on this conversation's store signal (a row written, a run settled) and one safety net, not every 5 s (R3-I13).
    const off = watchChat(chatId, () => { void reconcile(); });
    return () => {
      stopped = true;
      clearTimeout(first);
      off();
    };
  }, [busy, chatId, locale, workFollowupOptimisticIds]);

  /*
   * ★런타임이 바뀔 때마다 모델 목록을 실시간 조회해 **버리고 있었다** (실측 2026-09-08).
   *
   *   `modelOptions` 를 읽는 곳이 이 파일에 **한 곳도 없다**(선언 한 줄이 전부였다).
   *   그런데 이 효과는 활성 런타임이 바뀔 때마다 `runtime.listModels` 를 부른다 —
   *   BYOK 면 **제공자 API 를 네트워크로** 치고, ollama 면 로컬 서버를 친다.
   *   보여 줄 화면이 없는데 매번 값을 치르고 있었다(요금·요청 한도까지).
   *
   *   조회를 지운다. 헤더에서 모델을 바꾸는 화면이 다시 필요해지면 그때 **그 화면과 함께**
   *   되살리는 것이 맞다 — 반쪽만 살아 있는 배선은 비용만 내고 아무도 못 쓴다.
   *   (되살릴 때 필요한 호출 모양은 이 커밋의 이력에 그대로 남는다.)
   */

  const requestRunCancellation = useCallback((runId: string) => {
    const api = ipc();
    // The Stop is the conversation's (chat.stop), not one run id's: the run this screen knew is only the way in.
    const stopChatId = chat?.id ?? chatId;
    void runId;
    const restoreRejectedCancellation = () => {
      const rollback = cancelRollbackSteersRef.current ?? [];
      const knownIds = new Set(rollback.map((item) => item.optimisticMessageId));
      const restored = [
        ...rollback,
        ...steerQueueRef.current.filter((item) => !knownIds.has(item.optimisticMessageId)),
      ];
      steerQueueRef.current = restored;
      setQueuedSteers(restored.filter(item => item.acknowledged !== false).map(item => parseChatFileMessage(item.text).visibleText));
      cancelRollbackSteersRef.current = null;
      cancelRequestedRef.current = false;
      setCancelPending(false);
      setSessionNotice(locale === "ko"
        ? "작업 중단 요청이 거절되었습니다. 실행과 대기 중 지시는 그대로입니다. 다시 시도해 주세요."
        : "The stop request was rejected. The run and queued directions are unchanged; try again.");
    };
    if (!api) {
      restoreRejectedCancellation();
      return;
    }
    // The conversation's one Stop (R3): the live run AND every send that has not started. The words of the sends Main took back go into the input box.
    void api.chat.stop(stopChatId).then((receipt) => {
      if (!chatStopAccepted(receipt)) throw new Error("chat_stop_receipt_refused");
      // Accepted cancellation settles only on the terminal event; keep the
      // stop-pending UI until that event arrives.
      cancelRollbackSteersRef.current = null;
      const back = withdrawnWords(receipt);
      if (back.length) setComposerPrefill((current) => [current ?? "", ...back].filter((words) => words.trim()).join("\n"));
      if (!receipt.runId) { cancelRequestedRef.current = false; setCancelPending(false); }
    }).catch(restoreRejectedCancellation);
  }, [locale, chat?.id, chatId]);

  const send = useCallback(
    async (
      userPrompt: string,
      opts?: {
        images?: ImageAttachment[];
        files?: ChatFileDraft[];
        recoveredFiles?: StoredChatFile[];
        permissions?: PermissionLevel;
        planMode?: boolean;
        goalMode?: boolean;
        appsGenerateMode?: boolean;
        /** 추천 시트의 pipeline 픽이면 main에도 전달하고 에이전트 플레이스홀더 상단에 보여줄 단계 계획. */
        pipelineStages?: RecStage[];
        /** 추천 시트의 네트워크 픽이면 빌려올 허브 에이전트 슬러그 — 백엔드가 hep-call 로 borrow. */
        borrowAgents?: string[];
        /** Exact temporary TF roster. It never rebinds the project or session controller. */
        taskForceTargets?: OrchestrationTarget[];
        /** Router Agent 에스컬레이션 — main 런타임이 시스템 프롬프트 앞에 주입한다. */
        routerAgent?: RecRouterAgent;
        /** Current session roster first; 에이전트 허브/클라우드 only when the model identifies a capability gap. */
        sessionRouting?: boolean;
        stormbreakerMode?: boolean;
        /** Main-owned exact Decision continuation; never used by ordinary sends. */
        decisionContinuation?: { sourceMessageId: string; runId: string };
        /** Another AI checks one answer of this conversation, read-only, for this message alone (shared/second-opinion.ts). */
        review?: { messageId: string; runtimeSelection: RuntimeSelection };
        /** A saved send resumed after a reload keeps the run ID it was captured with (Main dedups by it). */
        resumeRunId?: string;
      },
      onFilesSaved?: () => void,
      confirmCommand?: () => Promise<boolean>,
    ) => {
      const api = ipc();
      const events = ipcEvents();
      if (
        !isCurrentChat() ||
        !api ||
        !events ||
        !chat ||
        chat.id !== chatId ||
        busy ||
        (requestedTaskId && validatedTaskChatId !== chat.id)
      ) return false;
      // A room the personal agent runs takes no owner-typed message (Main refuses it too); a saved question answer's
      // continuation still goes through.
      if (isPersonalAgentRoom(chat) && !opts?.decisionContinuation) {
        setSessionNotice(personalAgentRoomCopy(locale === "ko" ? "ko" : "en").refused);
        return false;
      }
      const followupStopEpoch = workFollowupStopEpochs.get(chat.id) ?? 0;
      // File drafts stay in ChatInput until snapshot success. A failed attempt must
      // not copy the generated attachment prompt into the owner's empty draft.
      const keepsFileDraft = Boolean((opts?.files?.length || opts?.recoveredFiles?.length) && onFilesSaved);
      const restoreDraft = () => {
        if (!keepsFileDraft) setComposerPrefill(userPrompt);
      };
      const unresolvedRecord = !opts?.decisionContinuation ? readWorkUncertainAdmissionRecord(chat.id) : null;
      const unresolvedRunId = unresolvedRecord?.runId ?? null;
      let unresolvedProvenNotStarted = false;
      if (unresolvedRecord && unresolvedRunId) {
        try {
          const admission = await api.invoke.admission(unresolvedRunId);
          if (workAbsentAdmissionProvesNoStart(admission, unresolvedRecord)
            && !(await api.invoke.receipt(unresolvedRunId).catch(() => null))) {
            // The earlier send never started: clear its fence and let this send go.
            clearWorkUncertainAdmission(chat.id, unresolvedRunId);
            unresolvedProvenNotStarted = true;
          }
        } catch { /* Unknown stays unknown: the reconciliation below keeps the fence. */ }
      }
      if (unresolvedRunId && !unresolvedProvenNotStarted) {
        restoreDraft();
        const textBack = keepsFileDraft
          ? (locale === "ko" ? " 첨부 파일은 입력창에 남아 있습니다." : " Your attachments are still in the composer.")
          : ((opts?.images?.length ?? 0) > 0 || (opts?.files?.length ?? 0) > 0 || !!opts?.recoveredFiles?.length)
          ? (locale === "ko" ? " 입력은 작성창에 되돌려 놓았습니다(첨부는 다시 붙여 주세요)." : " Your text is back in the composer (attach the files again).")
          : (locale === "ko" ? " 입력은 작성창에 되돌려 놓았습니다." : " Your text is back in the composer.");
        // A response-loss retry may have started external work. Reconcile the
        // original Main identity; never turn the same composer text into a new
        // run ID in this send call, including after an app restart.
        try {
          const admission = await api.invoke.admission(unresolvedRunId);
          if (admission.status === "rejected" && admission.chatId === chat.id) {
            clearWorkUncertainAdmission(chat.id, unresolvedRunId);
            setSessionNotice((locale === "ko"
              ? "이전 요청은 실행되지 않은 것으로 확인됐습니다. 내용을 확인하고 다시 보내세요."
              : "The previous request was confirmed not to have started. Review it before sending again.") + textBack);
            return false;
          }
          if (admission.status === "admitted" && admission.chatId === chat.id) {
            const receipt = await api.invoke.receipt(unresolvedRunId);
            if (receipt?.runId === unresolvedRunId && receipt.chatId === chat.id) {
              clearWorkUncertainAdmission(chat.id, unresolvedRunId);
              setSessionNotice((locale === "ko"
                ? "이전 요청의 실행 기록을 찾았습니다. 기록을 확인하세요. 이번 전송은 실행하지 않았습니다."
                : "The previous run was found. Review its record; this send was not executed.") + textBack);
              return false;
            }
          }
          setSessionNotice((locale === "ko"
            ? admission.status === "pending"
              ? "이전 요청이 접수 대기 중입니다. 중복 실행을 막기 위해 새 요청을 보내지 않았습니다."
              : "이전 요청의 실행 여부가 불확실합니다. 새 요청을 보내지 않았습니다."
            : admission.status === "pending"
              ? "The previous request is pending admission. No new request was sent."
              : "The previous run is unresolved. No new request was sent.") + textBack);
        } catch {
          setSessionNotice((locale === "ko"
            ? "이전 요청의 실행 여부를 확인할 수 없습니다. 새 요청을 보내지 않았습니다."
            : "The previous run could not be checked. No new request was sent.") + textBack);
        }
        return false;
      }
      setCancelPending(false);
      // Reserve the Main-owned run identity before painting the placeholder so
      // every live event and replacement snapshot has the same exact anchor.
      const runId = opts?.decisionContinuation?.runId ?? opts?.resumeRunId ?? crypto.randomUUID();
      /*
       * The composer may already be empty, and Main records the message only when
       *   invoke.run reaches it — after the goal contract, the file snapshot and the first-message rename below. A
       *   reload in that window lost the message. It is saved here first (one-first-send-outbox) and settled by
       *   Main's answer; a reopened chat resumes it once or hands the exact text back.
       */
      const sendChatId = chat.id;
      const firstSend: FirstSendEntry | null = opts?.decisionContinuation ? null : {
        intentId: runId, surface: "work", chatId: sendChatId, userPrompt, createdAt: new Date().toISOString(),
        ready: true, replayable: !opts?.images?.length && !opts?.files?.length && !opts?.recoveredFiles?.length,
        choices: { work: JSON.parse(JSON.stringify({ ...opts, images: undefined, files: undefined, resumeRunId: undefined })) as Record<string, unknown> },
      };
      if (firstSend) {
        try { saveFirstSend(window.localStorage, firstSend); }
        catch {
          restoreDraft();
          setSessionNotice(locale === "ko"
            ? "보낸 글을 이 기기에 보관하지 못해 보내지 않았습니다. 글을 작성창에 되돌려 두었습니다."
            : "The message could not be kept on this device, so it was not sent. It is back in the composer.");
          return false;
        }
        liveWorkFirstSendIds.add(runId);
      }
      const settleWorkFirstSend = () => {
        if (!firstSend) return;
        liveWorkFirstSendIds.delete(runId);
        try { removeFirstSend(window.localStorage, "work", sendChatId, runId); } catch { /* the next look retries */ }
      };
      if (opts?.goalMode && chat.goalId && !goalContext?.objective) {
        // Define exactly once, before the run. `defineGoal` returns the
        // existing active contract instead of overwriting it, so a later
        // steering turn can never become the goal by accident.
        /*
         *
         *   "goal 설정했는데 안 닫힌다. 진행도 안 된다").
         *
         *   예전에는 `.catch(() => null)` 이었다. 계약 생성이 실패해도 조용히 null 이 되고
         *   실행은 **목표 없이** 그대로 진행됐다. 화면에는 목표 칩이 떠 있으니 사람은
         *   목표가 걸린 줄 안다 — 그런데 닫을 대상이 없어 영원히 안 끝난다.
         *   엔진·IPC·화면 세 곳이 모두 삼켜서 앱 로그에 "goal" 이 0줄이었다.
         *
         *   실행 자체는 막지 않는다(목표 없이라도 답은 나와야 한다). 다만 **목표가 안 걸렸다는
         *   사실**은 반드시 보이게 한다.
         */
        let defined = null;
        try {
          defined = await api.chats.defineGoal(chat.id, userPrompt, locale);
        } catch (cause) {
          // 화면을 떠났어도 실행은 이어 간다(아래 detached 경로). 알림만 이 화면이 있을 때.
          const why = failureMessage(cause);
          if (isCurrentChat()) setSessionNotice(locale === "ko"
            ? `목표를 걸지 못했습니다${why ? `: ${why}` : ""}. 이번 실행은 목표 없이 진행됩니다 — 목표로 다시 걸려면 새 대화에서 시작해 주세요.`
            : `The goal could not be set${why ? `: ${why}` : ""}. This run continues without a goal. Start a new conversation to set one again.`);
        }
        if (isCurrentChat()) {
          if (defined) setGoalContext(defined);
          else if (!goalContext?.objective) {
            setSessionNotice(locale === "ko"
              ? "목표가 걸리지 않았습니다. 이번 실행은 목표 없이 진행됩니다."
              : "No goal was set. This run continues without one.");
          }
        }
      }
      let attachedChatFiles: ChatFileItem[] | undefined;
      let boundUserPrompt = userPrompt;
      let fileGroupId: string | undefined;
      if (opts?.files?.length || opts?.recoveredFiles?.length) {
        const bridge = chatFilesBridge();
        if (!bridge) {
          restoreDraft();
          settleWorkFirstSend();
          setSessionNotice(locale === "ko" ? "Desktop 파일 연결을 사용할 수 없어 첨부를 보내지 않았습니다." : "The attachment was not sent because the Desktop file bridge is unavailable.");
          return false;
        }
        try {
          const snapshot = opts.recoveredFiles?.length
              ? await recoverChatFiles(bridge, chat.id, opts.recoveredFiles[0]!.groupId, opts.recoveredFiles)
              : await bridge.snapshot({ chatId: chat.id, files: opts.files! });
          if (confirmCommand && !await confirmCommand()) {
            settleWorkFirstSend();
            return false;
          }
          fileGroupId = snapshot.groupId;
          attachedChatFiles = snapshot.files.map((file) => chatFileItem(file, "user-attachment"));
          hydratedChatFileGroupsRef.current.set(snapshot.groupId, attachedChatFiles);
          boundUserPrompt = appendChatFileMarker(userPrompt, snapshot.groupId);
        } catch (cause) {
          if (!isCurrentChat()) { liveWorkFirstSendIds.delete(runId); return false; }
          const detail = cause instanceof Error ? cause.message : String(cause);
          restoreDraft();
          settleWorkFirstSend();
          const reason = ownerFailureReasonOrNull(detail, locale === "ko" ? "ko" : "en");
          if (!reason) console.warn("[work-send] attachment not sent:", detail);
          setSessionNotice(locale === "ko" ? `첨부를 보내지 않았습니다${reason ? `: ${reason}` : "."}` : `The attachment was not sent${reason ? `: ${reason}` : "."}`);
          return false;
        }
      }
      // From this point a lost admission receipt must not re-enable a duplicate send.
      if (fileGroupId) onFilesSaved?.();
      const routeInput = boundUserPrompt;
      const invocationPrompt = routeInput;
      const visiblePrompt = userPrompt;
      if (isPlaceholderTaskTitle(chat.title)) {
        const nextTitle = taskTitleFromFirstPrompt(visiblePrompt);
        if (nextTitle) {
          try {
            const renamed = await api.chats.rename(chat.id, nextTitle);
            if (isCurrentChat()) {
              setChat(renamed);
              setTitleDraft(renamed.title);
            }
            window.dispatchEvent(new Event("agentlas:tasks-changed"));
          } catch {
            // Work can still start; main retries the same deterministic title
            // from the durable first user message.
          }
        }
      }
      const images = opts?.images;
      const placeholderId = uid();
      const imageDataUrls = images?.map(
        (img) => `data:${img.mediaType};base64,${img.data}`,
      );
      const startedAt = Date.now();
      const initialStatus = t("chat.status.sending");
      const activeAgentId = agent?.id ?? chat.agentId ?? "active-agent";
      const activeAgentName = agent ? pickLocalized(agent, locale).name : t("chat.assistant_fallback");
      // Saved project members are tools available to the orchestrator, not a forced
      // task force on every turn. Only an explicit one-turn @ override enters
      // taskForceTargets; the controller chooses actual WorkOrder slots.
      const effectiveTaskForceTargets: OrchestrationTarget[] = [];
      for (const target of opts?.taskForceTargets ?? []) {
        const duplicate = effectiveTaskForceTargets.some((candidate) => (
          candidate.source === target.source
          && candidate.entityKind === target.entityKind
          && (candidate.source === "local" && target.source === "local"
            ? candidate.entityKind === "agent" && target.entityKind === "agent"
              ? candidate.agentId === target.agentId
              : candidate.entityKind === "team" && target.entityKind === "team"
                ? candidate.firmId === target.firmId
                : false
            : candidate.source !== "local" && target.source !== "local"
              ? candidate.slug === target.slug
              : false)
        ));
        if (!duplicate) effectiveTaskForceTargets.push(target);
      }
      const effectiveBorrowAgents =
        effectiveTaskForceTargets.length > 0
          ? undefined
          : (opts?.borrowAgents?.length ?? 0) > 0
          ? opts?.borrowAgents
          : undefined;
      // locale을 동봉 — main이 emit하는 상태/오류 메시지가 사용자 언어로 나오도록.
      const runRequest = {
        runId,
        // The id of this send (R3-I1): Main stores it on the person's row, so the bubble is matched by id, never by its words.
        clientIntentId: runId,
        chatId: chat.id,
        userPrompt: invocationPrompt,
        fileGroupId,
        images,
        locale,
        permissions: opts?.review ? "read" : opts?.permissions ?? DEFAULT_PERMISSION,
        planMode: opts?.review ? true : opts?.planMode,
        reviewOfMessageId: opts?.review?.messageId,
        goalMode: opts?.goalMode,
        appsGenerateMode: opts?.appsGenerateMode,
        borrowAgents: effectiveBorrowAgents,
        taskForceTargets: effectiveTaskForceTargets.length > 0 ? effectiveTaskForceTargets : undefined,
        pipelineStages: opts?.pipelineStages,
        routerAgent: opts?.routerAgent,
        // Project Work is orchestrated by default: attached tools first,
        // Network recruitment only for a real capability/tool gap.
        sessionRouting: project ? true : opts?.sessionRouting,
        stormbreakerMode: opts?.stormbreakerMode,
        runtimeSelection: opts?.review?.runtimeSelection ?? chat.runtimeSelection ?? undefined,
      };
      /*
       *
       *   정상적으로 알아서 돌아가고 있어야 한다").
       *
       *   `if (!isCurrentChat()) return false` 로 invoke.run 을 **부르지도 않고** 끝났다 —
       *   누른 전송이 조용히 사라졌다. 이제 화면 갱신만 건너뛰고 실행은 메인에 그대로 넘긴다.
       *   돌아오면 대화는 attach/history 로 메인이 가진 실행을 다시 붙인다.
       */
      if (!isCurrentChat()) {
        if (opts?.decisionContinuation) {
          const continued = await api.confirm.continueAnswer({
            chatId: chat.id,
            sourceMessageId: opts.decisionContinuation.sourceMessageId,
            reply: invocationPrompt,
          }).catch(() => null);
          return Boolean(continued && continued.status !== "rejected");
        }
        if (!writeWorkUncertainAdmission(chat.id, runId)) { liveWorkFirstSendIds.delete(runId); return false; }
        if (firstSend) { try { patchFirstSend(window.localStorage, "work", sendChatId, runId, { runId, runIdAt: Date.now() }); } catch { /* the fence above still guards */ } }
        try {
          await api.invoke.run(runRequest);
          clearWorkUncertainAdmission(chat.id, runId);
          settleWorkFirstSend();
          return true;
        } catch {
          // The admission fence stays; the chat reconciles it on return (never a blind resend).
          liveWorkFirstSendIds.delete(runId);
          return false;
        }
      }
      transcriptRevisionRef.current += 1;
      const userMessageId = uid();
      setMessages((m) => [
        ...m,
        { id: userMessageId, role: "user" as const, text: visiblePrompt, imageDataUrls, chatFiles: attachedChatFiles, clientIntentId: runId },
        {
          id: placeholderId,
          role: "agent",
          text: "",
          runId,
          busy: true,
          startedAt,
          pipeline: opts?.pipelineStages?.map((stage) => ({
            order: stage.order,
            kind: stage.kind,
            agentId: stage.agentId,
            agentName: stage.agentName ?? stage.agentId,
            produces: stage.produces,
            consumes: stage.consumes,
            status: "pending" as const,
          })),
          steps: [
            {
              id: uid(),
              kind: "thinking",
              text: initialStatus,
              agentName: activeAgentName,
              activity: "start",
              createdAt: startedAt,
            },
          ],
        },
      ]);
      setBusy(true);
      setCancelPending(false);
      if ((effectiveBorrowAgents?.length ?? 0) > 0 || effectiveTaskForceTargets.length > 0 || (opts?.pipelineStages?.length ?? 0) > 1) {
        setNetworkOpenPersisted(true);
      }
      cancelRequestedRef.current = false;
      setLiveAgents({
        [activeAgentId]: {
          name: activeAgentName,
          role: "",
          tier: 1,
          active: true,
          status: initialStatus,
        },
      });
      setNetTimeline([
        {
          key: uid(),
          agentId: activeAgentId,
          name: activeAgentName,
          role: "",
          tier: 1,
          kind: "status",
          text: initialStatus,
        },
      ]);

      // runId를 렌더러가 먼저 생성하고 invoke 왕복 전에 구독한다(subscribe-before-trigger) —
      // 런타임이 즉시 emit하는 초기 이벤트도 절대 놓치지 않아 스트리밍/최종 답변이 라이브로 뜬다.
      streamTicksRef.current?.flush();
      runIdRef.current = runId;
      lastRunIdRef.current = runId;
      partialTextRef.current = "";
      processedTextLenRef.current = 0;
      // 지난 실행이 띄운 서버 주소가 이번 답에 딸려 열리지 않게 비운다.
      runServerUrlsRef.current = [];
      // 이벤트 처리는 consumeEvent로 추출됨 — 재접속(attach) 경로와 동일 로직 공유.
      subscribeRun(runId, placeholderId);
      let requestDispatched = false;
      try {
        if (opts?.decisionContinuation) {
          const continuationInput = {
            chatId: chat.id,
            sourceMessageId: opts.decisionContinuation.sourceMessageId,
            reply: invocationPrompt,
          };
          let continued;
          try {
            continued = await api.confirm.continueAnswer(continuationInput);
          } catch {
            if (!isCurrentChat()) return false;
            // One response-loss reconciliation only. Main owns the stable run
            // id/hash, so this cannot mint a second execution.
            continued = await api.confirm.continueAnswer(continuationInput).catch(() => null);
            if (!isCurrentChat()) return false;
            if (!continued) {
              continuationTransportRetryableRef.current.add(runId);
              throw new Error("decision_continuation_transport_unavailable");
            }
          }
          if (!isCurrentChat()) return false;
          if (!continued || continued.runId !== runId || continued.status === "rejected") {
            continuationTransportRetryableRef.current.delete(runId);
            continuationRejectReasonRef.current.set(runId, continued?.reasonCode ?? "decision_continuation_rejected");
            throw new Error(continued?.reasonCode ?? "decision_continuation_rejected");
          }
          continuationTransportRetryableRef.current.delete(runId);
          if (continued.status === "already-terminal") {
            subRef.current?.();
            subRef.current = null;
            transcriptRevisionRef.current += 1;
            setMessages((messages) => messages.filter((message) => (
              message.id !== userMessageId && message.id !== placeholderId
            )));
            setBusy(false);
            setCancelPending(false);
            streamTicksRef.current?.flush();
            runIdRef.current = null;
            lastRunIdRef.current = runId;
            setSessionNotice(locale === "ko"
              ? `답변은 이미 전달됐으며 후속 실행은 ${continued.runStatus ?? "종료"} 상태입니다. 자동으로 다시 실행하지 않았습니다.`
              : `The answer was already delivered and its follow-up is ${continued.runStatus ?? "settled"}. It was not run again automatically.`);
            return true;
          }
        } else {
          if (!writeWorkUncertainAdmission(chat.id, runId)) {
            throw new Error("work_admission_fence_unavailable");
          }
          // The saved send learns that its run request crosses IPC now: after a reload, Main's admission decides.
          if (firstSend) { try { patchFirstSend(window.localStorage, "work", sendChatId, runId, { runId, runIdAt: Date.now() }); } catch { /* the fence above still guards */ } }
          requestDispatched = true;
          await api.invoke.run(runRequest);
          clearWorkUncertainAdmission(chat.id, runId);
          settleWorkFirstSend();
        }
        if (!isCurrentChat()) return false;
        // runId 도착 전에 Stop을 눌렀다면(레이스) 구독을 건 직후 즉시 취소 — abort 종료 이벤트를 수신해 busy 해제.
        if (cancelRequestedRef.current) requestRunCancellation(runId);
        return true;
      } catch (cause) {
        if (!isCurrentChat()) { liveWorkFirstSendIds.delete(runId); return false; }
        let admissionStatus: "absent" | "pending" | "admitted" | "rejected" | null = null;
        if (!opts?.decisionContinuation && requestDispatched) {
          try {
            const admission = await api.invoke.admission(runId);
            admissionStatus = admission.status;
            if (admission.status === "admitted" && admission.chatId === chat.id) {
              const receipt = await api.invoke.receipt(runId);
              if (receipt?.runId === runId && receipt.chatId === chat.id) {
                clearWorkUncertainAdmission(chat.id, runId);
                settleWorkFirstSend();
                setSessionNotice(locale === "ko"
                  ? "이 요청은 이미 실행된 것을 확인했습니다. 다시 보내지 않았습니다."
                  : "This request had already run. It was not sent again.");
                return true;
              }
            }
            if (admission.status === "rejected" && admission.chatId === chat.id) {
              clearWorkUncertainAdmission(chat.id, runId);
            }
          } catch { /* Unavailable status is uncertainty, never no-start proof. */ }
        }
        // invoke 실패 — 미리 건 구독을 정리해 유령 리스너가 남지 않게 한다.
        subRef.current?.();
        subRef.current = null;
        if (isPersonalAgentRoomRefusal(cause)) {
          // Main knows this is a personal agent's room (this screen read the chat before it was marked): nothing ran.
          // Drop the optimistic rows and show the room as what it is: the composer gives way to the notice.
          clearWorkUncertainAdmission(chat.id, runId);
          liveWorkFirstSendIds.delete(runId);
          transcriptRevisionRef.current += 1;
          setMessages((messages) => messages.filter((message) => message.id !== userMessageId && message.id !== placeholderId));
          setBusy(false);
          setCancelPending(false);
          runIdRef.current = null;
          setSessionNotice(personalAgentRoomCopy(locale === "ko" ? "ko" : "en").refused);
          setChat((current) => current && current.id === chat.id ? { ...current, supervisedByPersonalAgent: true } : current);
          return false;
        }
        if (opts?.decisionContinuation) {
          // Main rejected the continuation or its transport was unavailable.
          // Keep the durable Decision card as the only retry surface; an
          // optimistic user row here would look like a second accepted answer.
          transcriptRevisionRef.current += 1;
          setMessages((messages) => messages.filter((message) => (
            message.id !== userMessageId && message.id !== placeholderId
          )));
          setBusy(false);
          setCancelPending(false);
          streamTicksRef.current?.flush();
          runIdRef.current = null;
          lastRunIdRef.current = runId;
          return false;
        }
        /*
         *
         *   "다시 보내세요"로 돌려보내지 않는다. 화면이 그 실행을 몰랐을 때(목표 스윕이
         *   방금 다시 돌린 경우 등) Main 은 chat busy 로 거절한다. 그 말은 같은 대화의
         *   기존 방향 전환(steer) 큐로 넘기고, 돌고 있는 실행에 다시 붙는다.
         *   Main 이 이 runId 를 받아들인 적이 없다는 것이 확인된 때만(거절·미발송) 한다.
         */
        if (isChatBusyFailure(cause) && (admissionStatus === "rejected" || !requestDispatched)) {
          const followupRequest: McpInvocationRequest = {
            chatId: chat.id,
            userPrompt: invocationPrompt,
            steeringMode: "queue",
            fileGroupId,
            images,
            locale,
            permissions: opts?.permissions ?? DEFAULT_PERMISSION,
            planMode: opts?.planMode,
            goalMode: opts?.goalMode,
            appsGenerateMode: opts?.appsGenerateMode,
            taskForceTargets: effectiveTaskForceTargets.length > 0 ? effectiveTaskForceTargets : undefined,
            sessionRouting: project ? true : opts?.sessionRouting,
            stormbreakerMode: opts?.stormbreakerMode,
            runtimeSelection: chat.runtimeSelection ?? undefined,
          };
          const intent: OneFollowupIntent = {
            intentId: `work:${runId}`, chatId: chat.id, userPrompt: invocationPrompt,
            createdAt: new Date().toISOString(), request: JSON.parse(JSON.stringify(followupRequest)),
            ...((workFollowupStopEpochs.get(chat.id) ?? 0) !== followupStopEpoch ? { autoDeliveryPaused: true } : {}),
          };
          const steered = await (async () => {
            try {
              saveOneFollowupIntent(window.localStorage, intent);
              refreshWorkFollowupDrafts();
              return await dispatchWorkFollowup(intent, { automatic: true, stopEpoch: followupStopEpoch });
            } catch { return null; }
          })();
          if (!isCurrentChat()) return false;
          if (steered?.accepted && steered.chatId === chat.id && ["queued", "draining", "started"].includes(steered.status ?? "")) {
            clearWorkUncertainAdmission(chat.id, runId);
            settleWorkFirstSend();
            const attached = await api.invoke.attach(chat.id).catch(() => null);
            if (!isCurrentChat()) return false;
            const liveRunId = attached?.runId ?? steered.activeRunId ?? steered.runId ?? null;
            // Ticks still queued for the steered run land before the placeholder moves to the live run.
            streamTicksRef.current?.flush();
            transcriptRevisionRef.current += 1;
            if (liveRunId) {
              // A message sent while the run works joins that same run. The answer block already on screen for it would then
              // be drawn twice: the old one frozen, the new one replaying the same run (owner 2.0.28, 2026-12-12: two
              // identical answers after two messages in a row). The run keeps one block: this placeholder, below the newest
              // message, which replays everything the run has said so far.
              setMessages((m) => m
                .filter((msg) => msg.id === placeholderId || msg.role !== "agent" || msg.runId !== liveRunId)
                .map((msg) => msg.id === placeholderId ? { ...msg, runId: liveRunId } : msg));
              runIdRef.current = liveRunId;
              lastRunIdRef.current = liveRunId;
              subscribeRun(liveRunId, placeholderId);
              if (attached && typeof api.invoke.replay !== "function") {
                const lastStatusRef = { text: "" };
                for (const ev of attached.events) consumeEventRef.current(ev, placeholderId, lastStatusRef, attached.runId);
              }
            } else {
              setMessages((m) => m.filter((msg) => msg.id !== placeholderId));
              setBusy(false);
              streamTicksRef.current?.flush();
              runIdRef.current = null;
            }
            return true;
          }
        }
        /*
         *
         * "내가 보낸 메세지가 자꾸 없어진다 사진도 없어지고").
         *
         * 여기까지 왔다는 것은 실행이 **시작되지 않았다**는 뜻이고, 그러면 Main 은 그 턴을
         * 저장한 적이 없다(저장은 mcp/client.ts 의 persistUserMessage 에서 일어난다).
         * 화면의 낙관적 사용자 줄은 메모리에만 있어서 다음 기록 새로고침에 사라진다.
         * 문구는 보존됐다고 말하는데 되돌리는 코드는 어디에도 없었다 —
         * setComposerPrefill 은 다른 자리에서만 쓰였다.
         *
         * 이제 실제로 되돌린다. 그리고 기록에 없는 줄은 화면에서도 지운다 — 남겨 두면
         * "보냈다"로 읽히고 새로고침 때 또 사라진다.
         */
        setComposerPrefill(userPrompt);
        // The exact text is back in the composer; Main's answer for the fenced run decides the rest.
        settleWorkFirstSend();
        const hadImages = (images?.length ?? 0) > 0;
        transcriptRevisionRef.current += 1;
        setMessages((m) => m
          .filter((msg) => msg.id !== userMessageId)
          .map((msg) =>
            msg.id === placeholderId
              ? {
                  id: msg.id,
                  role: "system",
                  text: admissionStatus === "rejected" || !requestDispatched
                    ? startFailureText(cause, locale, hadImages)
                    : locale === "ko"
                      ? "요청이 실행됐는지 아직 확인하지 못했습니다. 같은 작업이 두 번 실행되지 않도록 다시 보내지 않았습니다. 다음에 보내면 앱이 이 요청부터 확인합니다."
                      : "Could not confirm whether the request ran. It was not sent again, to avoid running it twice. Your next send checks this request first.",
                }
              : msg,
          ),
        );
        setBusy(false);
        setCancelPending(false);
        setLiveAgents((prev) =>
          Object.fromEntries(Object.entries(prev).map(([k, v]) => [k, { ...v, active: false }])),
        );
        streamTicksRef.current?.flush();
        runIdRef.current = null;
        lastRunIdRef.current = null;
        cancelRequestedRef.current = false;
        return false;
      }
    },
    [
      agent,
      allAgents,
      allGeneratedApps,
      chat,
      chatId,
      isCurrentChat,
      busy,
      goalContext?.objective,
      locale,
      project,
      requestedTaskId,
      router,
      setNetworkOpenPersisted,
      subscribeRun,
      t,
      validatedTaskChatId,
      requestRunCancellation,
      dispatchWorkFollowup,
      refreshWorkFollowupDrafts,
    ],
  );

  const workStartIntentId = searchParams.get("workStart");
  const visibleWorkStartRecovery = workStartRecoveryTarget?.intentId === workStartIntentId && workStartRecoveryTarget.chatId === chatId
    ? workStartRecoveryTarget : null;
  const workStartRecovery = useWorkStartRecovery(visibleWorkStartRecovery);
  useWorkStartHandoff({ intentId: workStartIntentId, chatId, ready: Boolean(chat?.id === chatId && agent), send, prefill: setComposerPrefill, notice: setSessionNotice, recover: setWorkStartRecoveryTarget });

  /*
   * A Work message saved at send time (one-first-send-outbox) that Main had not taken when the renderer went away.
   * Main's admission for its fenced run decides; a message whose run request never left is sent once with the run ID
   * it was captured with (Main dedups by it). Anything else hands the exact text back to the composer.
   */
  const workSendRef = useRef(send);
  workSendRef.current = send;
  useEffect(() => {
    const api = ipc();
    if (!api || !chat || chat.id !== chatId || !agent || busy || !isCurrentChat()) return;
    const head = readFirstSends(window.localStorage, "work", chat.id)[0];
    if (!head || liveWorkFirstSendIds.has(head.intentId) || resumedWorkFirstSendIds.has(head.intentId)) return;
    resumedWorkFirstSendIds.add(head.intentId);
    const sendChatId = chat.id;
    void (async () => {
      let admission: Awaited<ReturnType<typeof api.invoke.admission>> | null = null;
      if (head.runId) {
        try { admission = await api.invoke.admission(head.runId); }
        catch { resumedWorkFirstSendIds.delete(head.intentId); return; }
      }
      if (!isCurrentChat()) { resumedWorkFirstSendIds.delete(head.intentId); return; }
      const plan = planFirstSendResume(head, { now: Date.now(), admission });
      if (plan.kind === "wait") { resumedWorkFirstSendIds.delete(head.intentId); return; }
      if (plan.kind === "remove") {
        if (head.runId) clearWorkUncertainAdmission(sendChatId, head.runId);
        removeFirstSend(window.localStorage, "work", sendChatId, head.intentId);
        return;
      }
      if (head.runId && admission?.status !== "pending") clearWorkUncertainAdmission(sendChatId, head.runId);
      if (plan.kind === "resume") {
        const accepted = await workSendRef.current(head.userPrompt, {
          ...(head.choices.work as Parameters<typeof send>[1]), resumeRunId: head.intentId,
        });
        if (!accepted) resumedWorkFirstSendIds.delete(head.intentId);
        return;
      }
      setComposerPrefill(head.userPrompt);
      removeFirstSend(window.localStorage, "work", sendChatId, head.intentId);
      setSessionNotice(locale === "ko"
        ? "새로고침 전에 보내지 못한 메시지를 작성창에 되돌려 두었어요. 확인한 뒤 다시 보내 주세요."
        : "A message that was not sent before the reload is back in the composer. Review it and send it again.");
    })().catch(() => { resumedWorkFirstSendIds.delete(head.intentId); });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat?.id, chatId, agent?.id, busy]);

  // 진행 중 실행 취소 — 입력창의 정지 버튼(전송 버튼이 busy일 때 변신) / Cmd/Ctrl+Esc.
  const stop = useCallback(() => {
    if (chatId) {
      workFollowupStopEpochs.set(chatId, (workFollowupStopEpochs.get(chatId) ?? 0) + 1);
      try { pauseOneFollowupOutbox(window.localStorage, chatId); }
      catch { workFollowupAutoBlockedChats.add(chatId); }
      refreshWorkFollowupDrafts();
    }
    const api = ipc();
    if (cancelRequestedRef.current) return;
    if (!api) {
      setSessionNotice(locale === "ko"
        ? "Desktop에 연결되지 않아 작업을 멈추지 못했습니다. 실행은 계속되고 있습니다."
        : "The work could not be stopped because Desktop is unavailable. The run is still active.");
      return;
    }
    setCancelPending(true);
    cancelRequestedRef.current = true;
    // 정지 = 인플라이트 전부 취소. 대기 중이던 steering 메시지도 비워 busy→false 시 자동
    // 발사되지 않게 한다(정지했는데 큐가 알아서 날아가던 버그).
    cancelRollbackSteersRef.current = steerQueueRef.current.slice();
    steerQueueRef.current = [];
    setQueuedSteers([]);
    // runId가 아직 안 왔으면(invoke:run 왕복 중) 취소 의사만 기록 → 도착 즉시 취소된다.
    // The run this screen started, else the chat's current turn as Main names it (a run Main started by itself - an answered question's continuation, a
    // Goal pass - has no id here: lib/stop-run-target.ts, DX8 A3), else the last known one.
    // The conversation's one Stop (api.chat.stop) finds the live run itself - one this screen started, one Main started on its own (an answered question's continuation, a Goal
    // pass) or one waiting on its Goal verification - and takes back every send that has not started, so it is asked even when this screen knows no run id.
    requestRunCancellation(runIdRef.current ?? lastRunIdRef.current ?? "");
  }, [chatId, locale, requestRunCancellation, refreshWorkFollowupDrafts]);

  // 실행 중 steering — 사용자의 새 지시는 즉시 대화에 보이지만 현재 모델 턴을
  // 취소하지 않는다. Main이 현재 턴의 terminal settlement를 확인한 뒤 같은 세션의
  // 다음 run으로 순서대로 시작한다.
  const submitOrQueue = useCallback(
    (text: string, opts?: (typeof steerQueueRef)["current"][number]["opts"], onAccepted?: () => void,
      onPrepared?: (ready: boolean) => void, confirmCommand?: () => Promise<boolean>) => {
      if (busy) {
        if (!chat) { onPrepared?.(false); return; }
        const intentId = uid();
        const followupStopEpoch = workFollowupStopEpochs.get(chat.id) ?? 0;
        const frozenOpts = opts ? JSON.parse(JSON.stringify(opts)) as typeof opts : undefined;
        const runtimeSelection = chat.runtimeSelection ? JSON.parse(JSON.stringify(chat.runtimeSelection)) as RuntimeSelection : undefined;
        const optimisticMessageId = `steer:${intentId}`;
        const showPending = (chatFiles?: ChatFileItem[]) => {
          transcriptRevisionRef.current += 1;
          setMessages(current => [...current, {
            id: optimisticMessageId, role: "user", text, clientIntentId: intentId, chatFiles,
            createdAt: new Date().toISOString(), chatFileGroupIds: chatFiles?.[0] ? [chatFiles[0].groupId] : undefined,
            imageDataUrls: frozenOpts?.images?.map(image => `data:${image.mediaType};base64,${image.data}`),
          }]);
        };
        // Keep file drafts in the composer until the snapshot is usable.
        if (!frozenOpts?.files?.length && !frozenOpts?.recoveredFiles?.length) showPending();
        let prepared = false;
        void prepareWorkFollowup(chat.id, async () => {
          let boundText = text;
          let attachedChatFiles: ChatFileItem[] | undefined;
          let fileGroupId: string | undefined;
          if (frozenOpts?.files?.length || frozenOpts?.recoveredFiles?.length) {
            const bridge = chatFilesBridge();
            if (!bridge) throw new Error(locale === "ko" ? "Desktop 파일 연결을 사용할 수 없습니다." : "The Desktop file bridge is unavailable.");
            // Each successful snapshot creates a new group. A lost reply cannot safely be replayed.
            const snapshot = frozenOpts.recoveredFiles?.length
              ? await recoverChatFiles(bridge, chat.id, frozenOpts.recoveredFiles[0]!.groupId, frozenOpts.recoveredFiles)
              : await bridge.snapshot({ chatId: chat.id, files: frozenOpts.files! });
            if (confirmCommand && !await confirmCommand()) {
              onPrepared?.(false);
              return;
            }
            fileGroupId = snapshot.groupId;
            attachedChatFiles = snapshot.files.map((file) => chatFileItem(file, "user-attachment"));
            if (isCurrentChat()) hydratedChatFileGroupsRef.current.set(snapshot.groupId, attachedChatFiles);
            boundText = appendChatFileMarker(text, snapshot.groupId);
          }
          if (isCurrentChat()) steerQueueRef.current.push({ text: boundText, opts: frozenOpts, optimisticMessageId, intentId, acknowledged: false });
          if (attachedChatFiles && isCurrentChat()) showPending(attachedChatFiles);
          const request: McpInvocationRequest = {
            chatId: chat.id,
            userPrompt: boundText,
            steeringMode: "queue",
            fileGroupId,
            images: frozenOpts?.images,
            locale,
            permissions: frozenOpts?.permissions ?? DEFAULT_PERMISSION,
            planMode: frozenOpts?.planMode,
            goalMode: frozenOpts?.goalMode,
            appsGenerateMode: frozenOpts?.appsGenerateMode,
            taskForceTargets: frozenOpts?.taskForceTargets,
            sessionRouting: project ? true : frozenOpts?.sessionRouting,
            stormbreakerMode: frozenOpts?.stormbreakerMode,
            runtimeSelection,
          };
          const intent: OneFollowupIntent = {
            intentId, chatId: chat.id, userPrompt: boundText, createdAt: new Date().toISOString(),
            request: JSON.parse(JSON.stringify(request)),
            ...((workFollowupStopEpochs.get(chat.id) ?? 0) !== followupStopEpoch ? { autoDeliveryPaused: true } : {}),
          };
          // The renderer's own copy is a safety net for a lost IPC answer; Main's durable steer queue is the record. A browser store that is full
          // or refuses the write (quota, 64 undelivered follow-ups) no longer gives the owner's follow-up back as "could not be saved": it is sent.
          let firstWithoutCopy = false;
          try { saveOneFollowupIntent(window.localStorage, intent); }
          catch { firstWithoutCopy = true; }
          if (!firstWithoutCopy) refreshWorkFollowupDrafts();
          // Local preservation also preserves the reply selection's exact text.
          prepared = true;
          onPrepared?.(true);
          onAccepted?.();
          await dispatchWorkFollowup(intent, { automatic: true, stopEpoch: followupStopEpoch, firstWithoutCopy });
        }).catch(() => {
          if (!isCurrentChat()) return;
          if (prepared) {
            setSessionNotice(locale === "ko" ? "추가 지시가 전달됐는지 확인 중입니다. 다시 전송하지 않았습니다." : "Delivery is unconfirmed. The follow-up was not sent again.");
            return;
          }
          if (onPrepared) {
            onPrepared(false);
            setMessages(current => current.filter(message => message.id !== optimisticMessageId));
            setSessionNotice(locale === "ko" ? "첨부를 저장할 수 없어 전송하지 않았습니다. 작성창에 원문과 첨부를 남겨 두었습니다." : "Attachments could not be saved. Your draft and attachments are still in the composer.");
            return;
          }
          setComposerPrefill(text);
          setSessionNotice(locale === "ko"
            ? `추가 지시를 저장하지 못해 전달하지 않았습니다. 원문과 이미지는 대화에 유지했습니다. 저장 공간과 파일 연결을 확인해 주세요.${frozenOpts?.files?.length ? " 파일 첨부는 다시 선택해 주세요." : ""}`
            : `The follow-up could not be saved and was not delivered. Its text and images remain in this view. Check storage and the file connection.${frozenOpts?.files?.length ? " Select the file attachments again." : ""}`);
        });
        return;
      }
      let saved = false;
      void send(text, opts, () => {
        saved = true;
        onPrepared?.(true);
      }, confirmCommand).then(accepted => {
        if (accepted) onAccepted?.();
      }).finally(() => { if (!saved) onPrepared?.(false); });
    },
    [busy, chat, locale, project, send, dispatchWorkFollowup, refreshWorkFollowupDrafts, isCurrentChat],
  );

  // 이 채팅의 모델/작업량만 변경한다. 역할 기본값과 다른 채팅은 건드리지 않는다.
  // model === "" 은 해당 런타임이 모델 결정을 소유할 때만 엔진 설정을 사용한다.
  async function applySelection(patch: { model?: string; effort?: string }) {
    const api = ipc();
    if (!api || !activeRuntime || !chat) return;
    // source(=CLI 실행 파일의 절대경로)는 일부러 저장하지 않는다. detect()는 (kind, backend)
    // 조합마다 런타임을 최대 1개만 만들므로 source는 식별에 아무 것도 더해주지 않는 반면,
    // CLI를 업그레이드/재설치하면 경로가 바뀌어 exact pin이 영구히 안 맞게 된다.
    // ACP 좌석은 kind/backend 가 같아도 acpAgentId 로 갈린다 — 공용 조립기가 그 신원을 싣는다
    // (손으로 만든 선택이 acpAgentId 를 빠뜨려 ACP 채팅의 모델 변경이 늘 거절됐다, 2026-09-23).
    const selection: RuntimeSelection = selectionForRuntime(activeRuntime, {
      model: patch.model,
      effort: patch.effort,
      longContext: activeRuntime.kind === "byok" ? (activeRuntime.longContextEnabled ?? false) : undefined,
      role: "orchestrator",
      inherit: false,
      includeSource: false,
    });
    try {
      const updated = await api.chats.setRuntimeSelection(chat.id, selection);
      if (
        !updated
        || updated.id !== chat.id
        || !runtimeSelectionReceiptMatches(selection, updated.runtimeSelection)
      ) {
        throw new Error("Desktop did not acknowledge the exact task runtime selection");
      }
      setChat(updated);
      setActiveRuntime({
        ...activeRuntime,
        model: selection.model ?? null,
        effort: selection.effort ?? null,
        longContextEnabled: selection.longContext,
      });
      setSessionNotice(null);
    } catch (cause) {
      /*
       * ★"연결을 확인하라"는 **모르는 원인을 지어낸 것**이었다 (2026-09-08).
       *   저장이 거절되는 이유는 연결 말고도 여럿이고(권한·잠긴 대화·잘못된 값),
       *   엉뚱한 곳을 확인하게 만들면 사람은 고칠 수 없는 것을 고치러 간다.
       *   이유가 오면 그대로 전한다. 안 오면 "안 왔다"고 말한다.
       */
      const raw = failureMessage(cause);
      setSessionNotice(
        locale === "ko"
          ? `이 작업의 모델 선택을 저장하지 못했습니다. 기존 선택은 그대로입니다.${raw ? ` 이유: ${raw}` : " 이유가 오지 않았습니다."}`
          : `The model selection was not saved for this task, so the previous selection remains.${raw ? ` Reason: ${raw}` : " No reason came back."}`,
      );
    }
  }
  const switchModel = (model: string) => void applySelection({ model });
  const switchEffort = (effort: string) => void applySelection({ effort });

  /**
   * 에이전트가 emit한 질문(<<agentlas-ask>>) 묶음에 사용자가 답함 — 바텀 시트에서 전부 답하고
   * 한 번에 전송한다. (예전: 질문 하나 답할 때마다 그 라벨이 즉시 user 프롬프트로 전송돼
   * 질문이 꼬리를 물었다 — 그 per-question 자동 전송은 폐기.)
   * 시트에서 안 고른 질문도 잠금("—")해 시트가 다시 뜨지 않게 한다.
   */
  /** The question card of this message passes (answered elsewhere, replaced, moved to the composer): it is closed in the conversation's state like the X does, never written into the answers. */
  const foldedMessagesRef = useRef<StreamMessage[]>([]);
  foldedMessagesRef.current = messages;
  const dismissQuestionBatch = useCallback((messageId: string) => {
    const row = foldedMessagesRef.current.find((message) => message.id === messageId);
    if (row?.questions?.length) closeQuestionCard(chat?.id, fenceCardKey(row.questions), row.questions.length);
  }, [chat?.id]);
  /**
   * An answer Main would not save for its exact question (a newer question replaced it, the owner already wrote after it,
   * or no receipt can be found) is still the owner's message: it goes out as a new message naming the question, through
   * the composer's durable path (queued behind a running turn, else sent now). Never "not sent, try again".
   */
  const deliverAnswerAsNewTurn = useCallback((messageId: string, questionText: string, reply: string) => {
    dismissQuestionBatch(messageId);
    submitOrQueue(askResendMessage(locale === "ko" ? "ko" : "en", questionText, reply));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale, submitOrQueue]);

  const answerQuestionBatch = useCallback(
    async (messageId: string, sourceMessageId: string, reply: string, perQuestion: QuestionSheetAnswer[], questionText: string) => {
      // chat busy, the answer waited in component state and never reached Main). It is saved in Main now and its
      // continuation starts the moment the chat is idle (the auto-resume below), also after a reload or restart.
      if (!isCurrentChat() || questionCommitPendingRef.current === messageId) return; // the same card twice commits once
      if (questionCommitPendingRef.current) {
        // Another saved answer is crossing to Main right now: this one waits its turn, it is not dropped.
        window.setTimeout(() => { void answerQuestionBatchRef.current?.(messageId, sourceMessageId, reply, perQuestion, questionText); }, 400);
        return;
      }
      const api = ipc();
      if (!api?.confirm?.commitAnswer) {
        deliverAnswerAsNewTurn(messageId, questionText, reply);
        return;
      }
      questionCommitPendingRef.current = messageId;
      setQuestionCommitPending(true);
      setSessionNotice(null);
      /*
       *
       * 예전에는 확정 IPC 와 후속 실행 시작을 기다리는 동안 시트가 "실행이 정리되면 전송"으로 남아
       * 눌렀는지 알 수 없었다. 확정이 거절되면 아래에서 가림을 풀어 질문과 입력을 되살린다.
       * (확정 → 전송은 전송이 확정 영수증의 continuationRunId 를 써야 해서 동시에 보낼 수 없다.)
       */
      setOptimisticAnsweredQuestionId(messageId);
      // The answer's turn takes the same permission as any Work message. It used to be guessed from the answer's
      // words ("read"/"읽기만" → read, "write"/"편집" → write), so "이미 read 했어" ran the follow-up read-only
      // (2026-10-18). No question carries a typed permission choice, so nothing here may infer one from prose.
      const perms: PermissionLevel = DEFAULT_PERMISSION;
      try {
        let receipt: { chatId: string; sourceMessageId: string; continuationRunId: string } | null = null;
        try {
          // The exact current question must be durably accepted before either the
          // answered UI or the follow-up run changes. A stale/mismatched receipt
          // leaves the sheet and every typed answer intact.
          receipt = await api.confirm.commitAnswer({
            chatId,
            reply,
            sourceMessageId,
            continuation: {
              locale,
              permissions: perms,
              sessionRouting: project ? true : undefined,
              runtimeSelection: chat?.runtimeSelection ?? undefined,
            },
          });
          if (!receipt || receipt.chatId !== chatId || receipt.sourceMessageId !== sourceMessageId
            || typeof receipt.continuationRunId !== "string" || !receipt.continuationRunId.trim()) {
            throw new Error("question_commit_receipt_mismatch");
          }
        } catch (cause) {
          if (!isCurrentChat()) return;
          // A newer question replaced this one: Main refused the answer on purpose. The old sheet passes ("—") and
          // the notice says why; retrying would be refused again.
          if (failureCode(cause) === "question_superseded") {
            setOptimisticAnsweredQuestionId((current) => current === messageId ? null : current);
            dismissQuestionBatch(messageId);
            setSessionNotice(locale === "ko"
              ? "이 질문은 새 질문으로 바뀌었습니다. 고른 답은 버리지 않고 새 메시지로 보냈습니다."
              : "This question was replaced by a newer one. Your answer was not dropped; it went out as a new message.");
            deliverAnswerAsNewTurn(messageId, questionText, reply);
            return;
          }
          // IPC can lose its response after Main commits. Recover only the
          // exact same source+reply+Main run binding; never infer acceptance.
          let rows: Awaited<ReturnType<typeof api.confirm.committedAnswers>> = [];
          try {
            rows = await api.confirm.committedAnswers?.(chatId) ?? [];
          } catch { /* Missing or unavailable recovery keeps the editable draft. */ }
          if (!isCurrentChat()) return;
          const recovered = (Array.isArray(rows) ? rows : [])
            .find((item) => item && item.sourceMessageId === sourceMessageId
              // Main already scopes these rows by chat; its real shape has no
              // chatId. Reject only an explicitly contradictory bridge field.
              && (!("chatId" in item) || item.chatId === chatId)
              && item.reply === reply.trim()
              && typeof item.continuationRunId === "string" && Boolean(item.continuationRunId.trim()));
          if (recovered?.continuationRunId) {
            receipt = { chatId, sourceMessageId, continuationRunId: recovered.continuationRunId };
          } else {
            setOptimisticAnsweredQuestionId((current) => current === messageId ? null : current);
            setSessionNotice(locale === "ko"
              ? "이 질문은 더 이상 답을 기다리지 않아 고른 답을 새 메시지로 보냈습니다."
              : "This question was no longer waiting, so your answer went out as a new message.");
            deliverAnswerAsNewTurn(messageId, questionText, reply);
            return;
          }
        }
        window.dispatchEvent(new Event("agentlas:attention-refresh"));
        const markSaved = (autoResume: boolean) => {
          transcriptRevisionRef.current += 1;
          setMessages((messages) => messages.map((message) => message.id === messageId
            ? {
                ...message,
                pendingCommittedReply: reply,
                pendingContinuationRunId: receipt?.continuationRunId,
                pendingContinuationAutoResume: autoResume,
              }
            : message));
        };
        if (busy) {
          // Main holds the answer; the auto-resume starts its continuation the moment this turn settles.
          markSaved(true);
          setSessionNotice(locale === "ko"
            ? "답을 저장했습니다. 지금 실행이 끝나면 이 답으로 바로 이어갑니다."
            : "Your answer is saved. It continues as soon as the current run settles.");
          return;
        }
        const sent = await send(reply, {
          permissions: perms,
          decisionContinuation: {
            sourceMessageId,
            runId: receipt.continuationRunId,
          },
        }).catch(() => false);
        if (!isCurrentChat()) return;
        if (!sent) {
          const runId = receipt.continuationRunId;
          const next = savedAnswerNextStep({
            reasonCode: continuationRejectReasonRef.current.get(runId),
            transportRetryable: continuationTransportRetryableRef.current.has(runId),
            attempts: 0,
          });
          if (next === "deliver-as-new-turn") {
            setSessionNotice(locale === "ko"
              ? "이 질문을 낸 실행이 더 이상 답을 받을 수 없어 고른 답을 새 메시지로 보냈습니다."
              : "The run that asked can no longer take the answer, so it went out as a new message.");
            deliverAnswerAsNewTurn(messageId, questionText, reply);
            return;
          }
          if (next === "return-to-composer") {
            dismissQuestionBatch(messageId);
            setComposerPrefill(reply);
            setSessionNotice(locale === "ko"
              ? "답을 저장했지만 이 목표는 답한 뒤 멈춰 있어 저절로 다시 시작하지 않습니다. 답은 작성창에 있습니다. 보내면 이어갑니다."
              : "Your answer is saved, but this Goal was stopped after you answered, so it does not restart on its own. The answer is in the composer; send it to continue.");
            return;
          }
          markSaved(true);
          setSessionNotice(locale === "ko"
            ? "답을 저장했습니다. 대화가 비는 즉시 이 답으로 자동으로 이어갑니다."
            : "Your answer is saved. It continues automatically as soon as the chat is free.");
          return;
        }
        transcriptRevisionRef.current += 1;
        setMessages((m) =>
          m.map((msg) =>
            msg.id === messageId
              ? {
                  ...msg,
                  pendingCommittedReply: undefined,
                  pendingContinuationRunId: undefined,
                  pendingContinuationAutoResume: undefined,
                  questions: msg.questions?.map((q) => {
                    const hit = perQuestion.find((p) => p.questionId === q.id);
                    if (hit && hit.answers.length) return { ...q, answer: hit.answers };
                    return q.answer && q.answer.length ? q : { ...q, answer: ["—"] };
                  }),
                }
              : msg,
          ),
        );
      } finally {
        // 성공이면 위에서 질문이 답한 상태로 바뀌었고, 저장 뒤 실패면 재시도 카드가 떠야 한다 —
        // 어느 쪽이든 가림은 여기서 푼다.
        setOptimisticAnsweredQuestionId((current) => current === messageId ? null : current);
        if (isCurrentChat() && questionCommitPendingRef.current === messageId) {
          questionCommitPendingRef.current = null;
          setQuestionCommitPending(false);
        }
      }
    },
    // send는 동일 useCallback에 의존
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [busy, chat, chatId, isCurrentChat, locale, project, send, deliverAnswerAsNewTurn],
  );
  const answerQuestionBatchRef = useRef<typeof answerQuestionBatch | null>(null);
  answerQuestionBatchRef.current = answerQuestionBatch;

  /*
   * The X of the question card (R3 rule 5): the card is CLOSED in the conversation's state in the database (the same store every surface and every window reads,
   * electron/chat/closed-question-cards.ts) and leaves the one Reopen line. Nothing is written into the question's own answers (the old "—" mark was a local edit of the
   * message list that a re-read of the history lost), nothing is sent and no run stops.
   */
  const closedQuestionCards = useClosedQuestionCards(chat?.id);
  /*
   * The list the window draws is the transcript model's send rules over its own rows (R3 rule 1, lib/chat-transcript-model.ts): a send is one bubble under its intent id (the
   * optimistic copy goes the moment a stored row carries the id) and Main's state of a send that is not delivered yet rides on it as a line.
   */
  const ownerInputs = useOwnerInputs(chat?.id);
  const displayMessages = useMemo(() => applySendRules(allMessages, {
    optimisticIntentOf: (row) => (!row.durableMessageId && row.clientIntentId ? row.clientIntentId : /^(?:steer|followup):/.test(row.id) ? row.id.replace(/^[^:]+:/, "") : null),
    ownerInputs,
  }), [allMessages, ownerInputs]);
  const restoreFollowup = useCallback(async (intent: OneFollowupIntent) => {
    if (!isCurrentChat() || intent.chatId !== chatId) return;
    const parsed = parseChatFileMessage(intent.userPrompt);
    const groupId = intent.request.fileGroupId;
    try {
      const api = ipc();
      const receipt = await api?.invoke.steerReceipt({ chatId, intentId: intent.intentId });
      if (!receipt || !await workFollowupReceiptMatches(intent, receipt) || receipt.queuedRequestId !== "owner:" + intent.intentId
          || workReceiptState(receipt) !== "withdrawn" || parsed.groupIds.length !== (groupId ? 1 : 0)
          || parsed.groupIds[0] !== groupId) throw new Error("unconfirmed");
      const bridge = chatFilesBridge();
      if (groupId && !bridge) throw new Error("unavailable");
      const files = groupId ? (await recoverChatFiles(bridge!, chatId, groupId)).files : [];
      if (isCurrentChat()) setBrowserDraftRequest({
        id: crypto.randomUUID(), chatId, text: parsed.visibleText, recovered: { files, images: intent.request.images },
      });
    } catch {
      if (isCurrentChat()) setSessionNotice(locale === "ko" ? "전송 상태나 첨부를 확인하지 못해 복원하지 않았습니다." : "Could not verify delivery or attachments. The draft was not restored.");
    }
  }, [chatId, isCurrentChat, locale]);
  const visibleMessages = useMemo(() => {
    if (!followupStates.size) return displayMessages;
    const drafts = new Map(workFollowupDrafts.filter(item => item.chatId === chatId).map(item => [item.intentId, item]));
    return displayMessages.map(row => {
      if (row.role !== "user" || row.durableMessageId || !row.clientIntentId) return row;
      const state = followupStates.get(row.clientIntentId);
      const intent = drafts.get(row.clientIntentId);
      if (!state || !intent) return row;
      return { ...row, ownerInputState: state, restoreFollowup: state === "withdrawn" ? () => void restoreFollowup(intent) : undefined };
    });
  }, [displayMessages, followupStates, workFollowupDrafts, chatId, restoreFollowup]);
  const copyAnswer = useMemo(() => chat?.id === chatId
    ? lastWorkAnswer(displayMessages, locale) : undefined, [chat?.id, chatId, displayMessages, locale]);

  // 바텀 시트에 올릴 질문 묶음 — 가장 최근에 질문을 낸 어시스턴트 메시지 하나만 본다.
  // (더 오래된 미답 질문은 stale — 대화가 이미 지나갔으므로 다시 묻지 않는다.)
  const pendingQuestionSheet = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.role === "agent" && m.questions && m.questions.length > 0) {
        if (m.id === optimisticAnsweredQuestionId) return null;
        const unanswered = m.questions.filter((q) => !q.answer || q.answer.length === 0);
        /*
         * 이 질문 뒤에 사람이 이미 새 메시지를 보냈나 — 그렇다면 옛 질문의 답을 확정하면 안 된다
         * (Main 도 "Question is stale" 로 거절한다). 호스트 말풍선(agent/system)은 세지 않는다 —
         * 질문 뒤에 앱이 붙인 안내 한 줄로 답이 만료되던 2026-09-14 사고와 같은 규칙.
         */
        const outrun = unanswered.length > 0 && questionOutrunByNewerUserMessage(
          { sourceMessageId: m.questionSourceMessageId ?? m.id, createdAt: m.createdAt },
          messages.map((row) => ({
            id: row.id,
            durableMessageId: row.durableMessageId,
            role: row.role === "agent" ? "assistant" as const : row.role,
            createdAt: row.createdAt,
          })),
        );
        const cardKey = fenceCardKey(m.questions);
        const closedEntry = closedQuestionCards.find((item) => item.key === cardKey);
        return unanswered.length > 0
          ? {
              block: (outrun ? "newer_message" : "none") as AskActionBlock,
              cardKey,
              closed: Boolean(closedEntry),
              messageId: m.id,
              sourceMessageId: m.questionSourceMessageId ?? m.id,
              questions: unanswered,
              initialReply: m.pendingCommittedReply,
              continuationRunId: m.pendingContinuationRunId,
              autoResume: m.pendingContinuationAutoResume,
            }
          : null;
      }
    }
    return null;
  }, [messages, optimisticAnsweredQuestionId, closedQuestionCards]);

  /*
   * The newest answer Main saved whose continuation has not started — the sheet's own question, or an older one a newer
   * question replaced while a run was going (its sheet is gone, its answer is not). Delivery below takes it either way.
   */
  const savedAnswer = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.role !== "agent" || !m.pendingCommittedReply?.trim() || !m.pendingContinuationRunId?.trim()) continue;
      return {
        messageId: m.id,
        sourceMessageId: m.questionSourceMessageId ?? m.id,
        reply: m.pendingCommittedReply,
        continuationRunId: m.pendingContinuationRunId,
        autoResume: m.pendingContinuationAutoResume,
        questionText: (m.questions ?? []).map((q) => q.question).join(" / "),
      };
    }
    return null;
  }, [messages]);
  const savedAnswerAttemptsRef = useRef(new Map<string, number>());

  // Both automatic delivery and explicit Retry use the accepted bytes and the Main-owned run; neither commits or parses a
  // new answer. A transient refusal (a turn running, the app starting, the bridge down) tries again when the chat is free;
  // a turn that can no longer take the answer gets it as a new message (renderer/lib/question-answer-delivery.ts).
  const resumeCommittedQuestion = useCallback(async () => {
    const saved = savedAnswer;
    if (!isCurrentChat() || !saved || busy || questionCommitPendingRef.current) return;
    const { messageId, sourceMessageId, reply, continuationRunId, questionText } = saved;
    questionCommitPendingRef.current = messageId;
    setQuestionCommitPending(true);
    const key = `${chatId}\0${sourceMessageId}\0${continuationRunId}`;
    continuationResumeAttemptsRef.current.add(key);
    const attempts = (savedAnswerAttemptsRef.current.get(key) ?? 0) + 1;
    savedAnswerAttemptsRef.current.set(key, attempts);
    continuationRejectReasonRef.current.delete(continuationRunId);
    try {
      const resumed = await send(reply, {
        decisionContinuation: { sourceMessageId, runId: continuationRunId },
      }).catch(() => false);
      if (!isCurrentChat()) return;
      if (!resumed) {
        const next = savedAnswerNextStep({
          reasonCode: continuationRejectReasonRef.current.get(continuationRunId),
          transportRetryable: continuationTransportRetryableRef.current.has(continuationRunId),
          attempts,
        });
        transcriptRevisionRef.current += 1;
        if (next === "retry-when-idle") {
          setMessages((messages) => messages.map((message) => message.id === messageId
            ? { ...message, pendingContinuationAutoResume: true }
            : message));
          // Try again the next time the chat is free (or in a moment if it already looks free).
          window.setTimeout(() => {
            continuationResumeAttemptsRef.current.delete(key);
            setContinuationReconnectEpoch((value) => value + 1);
          }, 3_000);
          setSessionNotice(locale === "ko"
            ? "답은 저장돼 있습니다. 대화가 비는 즉시 이 답으로 자동으로 이어갑니다."
            : "Your answer is saved. It continues automatically as soon as the chat is free.");
          return;
        }
        setMessages((messages) => messages.map((message) => message.id === messageId
          ? { ...message, pendingCommittedReply: undefined, pendingContinuationRunId: undefined, pendingContinuationAutoResume: undefined }
          : message));
        if (next === "return-to-composer") {
          dismissQuestionBatch(messageId);
          setComposerPrefill(reply);
          setSessionNotice(locale === "ko"
            ? "이 목표는 답한 뒤 멈춰 있어 저장된 답으로 저절로 다시 시작하지 않습니다. 답은 작성창에 있습니다. 보내면 이어갑니다."
            : "This Goal was stopped after you answered, so the saved answer does not restart it on its own. The answer is in the composer; send it to continue.");
          return;
        }
        setSessionNotice(locale === "ko"
          ? "이 질문을 낸 실행이 더 이상 답을 받을 수 없어 저장된 답을 새 메시지로 보냈습니다."
          : "The run that asked can no longer take the answer, so the saved answer went out as a new message.");
        deliverAnswerAsNewTurn(messageId, questionText, reply);
        return;
      }
      transcriptRevisionRef.current += 1;
      setMessages((messages) => messages.map((message) => {
        if (message.id !== messageId) return message;
        return {
          ...message,
          pendingCommittedReply: undefined,
          pendingContinuationRunId: undefined,
          pendingContinuationAutoResume: undefined,
          questions: message.questions?.map((question) => question.answer?.length
            ? question : { ...question, answer: ["✓"] }),
        };
      }));
      setSessionNotice(null);
    } finally {
      if (isCurrentChat() && questionCommitPendingRef.current === messageId) {
        questionCommitPendingRef.current = null;
        setQuestionCommitPending(false);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, chatId, isCurrentChat, locale, savedAnswer, send, deliverAnswerAsNewTurn]);

  useEffect(() => {
    const saved = savedAnswer;
    if (!saved || saved.autoResume === false || busy || questionCommitPending) return;
    const key = `${chatId}\0${saved.sourceMessageId}\0${saved.continuationRunId}`;
    if (continuationResumeAttemptsRef.current.has(key)) return;
    void resumeCommittedQuestion();
  }, [busy, chatId, continuationReconnectEpoch, savedAnswer, questionCommitPending, resumeCommittedQuestion]);

  const handleSurfaceAction = useCallback(
    async (activeSurface: WorkbenchSurface, action: AgentlasSurfaceAction) => {
      const api = ipc();
      const manifest = activeSurface.manifest;
      if (action.type === "external-link" && action.url) {
        const preview = workspacePreviewFromBrowserUrl(action.url);
        if (preview) void openWorkspaceFilePreview(preview);
        return;
      }
      if (action.type === "copy") {
        /* ★눌러도 아무 말이 없고 실패해도 조용했다 (실측 2026-09-08). */
        void navigator.clipboard.writeText(action.prompt || JSON.stringify(manifest, null, 2))
          .then(() => setSessionNotice(locale === "ko" ? "클립보드에 복사했습니다." : "Copied to the clipboard."))
          .catch(() => setSessionNotice(locale === "ko" ? "클립보드에 복사하지 못했습니다." : "Could not copy to the clipboard."));
        return;
      }
      if (
        action.type === "scaffold-agent-team" ||
        action.type === "scaffold-app" ||
        action.type === "operate-app" ||
        action.type === "install-mcp" ||
        action.type === "run-smoke-test" ||
        action.type === "deploy-preview" ||
        action.type === "scaffold-tool" ||
        action.type === "run-tool-smoke" ||
        action.type === "install-tool-mcp" ||
        action.type === "materialize-asset-pack"
      ) {
        if (!api) return;
        const approval = surfaceApprovalRequirement(activeSurface, action, locale === "ko" ? "ko" : "en");
        if (approval && !(await ensureSurfaceApproval(api, activeSurface.id, action, approval, locale))) return;
        const pendingId = uid();
        const label = manifest.app?.name || manifest.title;
        transcriptRevisionRef.current += 1;
        setMessages((m) => [
          ...m,
          {
            id: pendingId,
            role: "system",
            text: `${action.label} started for ${label}...`,
          },
        ]);
        const update = (text: string) => {
          transcriptRevisionRef.current += 1;
          setMessages((m) =>
            m.map((msg) => (msg.id === pendingId ? { ...msg, text } : msg)),
          );
        };
        const ensureTool = async () => {
          const key = surfaceToolKey(activeSurface.id, action);
          const existing = scaffoldedTools[key];
          if (existing) return existing;
          if (!chatId) throw new Error("Chat id is required to scaffold an Agentlas tool.");
          const requestedToolId = typeof action.toolId === "string" ? action.toolId : undefined;
          const persisted = await api.toolFactory.getToolBySurface(
            chatId,
            activeSurface.id,
            requestedToolId,
          );
          if (persisted) {
            const restored = toolResultFromRecord(persisted);
            setScaffoldedTools((prev) => ({ ...prev, [key]: restored }));
            return restored;
          }
          const result = await api.toolFactory.scaffold({
            chatId,
            surfaceId: activeSurface.id,
            actionId: action.id,
            toolId: requestedToolId,
            manifest,
          });
          setScaffoldedTools((prev) => ({ ...prev, [key]: result }));
          return result;
        };
        const ensureScaffold = async () => {
          const existing = scaffoldedApps[activeSurface.id];
          if (existing) return existing;
          if (!chatId) throw new Error("Chat id is required to register an Agentlas app.");
          const persisted = await api.appFactory.getAppBySurface(chatId, activeSurface.id);
          if (persisted) {
            const restored = scaffoldResultFromRecord(persisted);
            setScaffoldedApps((prev) => ({ ...prev, [activeSurface.id]: restored }));
            setAllGeneratedApps((apps) => [persisted, ...apps.filter((app) => app.id !== persisted.id)]);
            return restored;
          }
          const result = await api.appFactory.scaffold({
            chatId,
            surfaceId: activeSurface.id,
            actionId: action.id,
            manifest,
          });
          setScaffoldedApps((prev) => ({ ...prev, [activeSurface.id]: result }));
          const record = result.record;
          if (record) {
            setAllGeneratedApps((apps) => [record, ...apps.filter((app) => app.id !== record.id)]);
          }
          return result;
        };
        try {
          if (action.type === "scaffold-agent-team") {
            if (!chatId) throw new Error("Chat id is required to create an Agentlas agent team.");
            const result = await api.metaAgent.createCommerceTeam({
              chatId,
              surfaceId: activeSurface.id,
              manifest,
            });
            update(
              [
                `Agent team ready: ${result.firm.name}`,
                "",
                `Root: ${result.rootPath}`,
                `Agent: ${result.agent.slug}`,
                `Firm: ${result.firm.slug}`,
                `Divisions: ${result.org.divisions.length}`,
                `Files: ${result.files.length}`,
              ].join("\n"),
            );
            setWorkspaceOpenPersisted(true);
            setFolderReload((n) => n + 1);
            return;
          }
          if (action.type === "materialize-asset-pack") {
            if (!chatId) throw new Error("Chat id is required to materialize an Agentlas asset pack.");
            const result = await api.surfaceAssets.materialize({
              chatId,
              surfaceId: activeSurface.id,
              actionId: action.id,
              manifest,
            });
            update(
              [
                `Asset pack ready: ${result.packName}`,
                "",
                `Root: ${result.rootPath}`,
                `Index: ${result.indexPath}`,
                `Manifest: ${result.manifestPath}`,
                `Assets: ${result.assetsPath}`,
                `Open: ${result.fileUrl}`,
                "",
                result.summary,
              ].join("\n"),
            );
            // The generated index is a real HTML output. Keep it in the same
            // BrowserWindow and hydrate it through the existing browser viewer
            // instead of handing it to Finder/Chrome.
            void openWorkspaceFilePreview(workspacePreviewFromLocalFile(result.indexPath), "observe");
            setFolderReload((n) => n + 1);
            return;
          }
          if (
            action.type === "scaffold-tool" ||
            action.type === "run-tool-smoke" ||
            action.type === "install-tool-mcp"
          ) {
            const tool = await ensureTool();
            if (action.type === "scaffold-tool") {
              update(
                [
                  `Tool scaffold ready: ${tool.toolName}`,
                  "",
                  `Root: ${tool.rootPath}`,
                  `Runtime: ${tool.toolPath}`,
                  `MCP: ${tool.mcpPath}`,
                  `Check script: ${tool.smokePath}`,
                  "",
                  tool.summary,
                ].join("\n"),
              );
            } else if (action.type === "run-tool-smoke") {
              const result = await api.toolFactory.runSmoke({ rootPath: tool.rootPath });
              update(
                [
                  result.ok ? `Tool check passed: ${tool.toolName}` : `Tool check failed without changing files: ${tool.toolName}`,
                  "",
                  `Command: ${result.command}`,
                  `Exit: ${result.exitCode ?? "unknown"}`,
                  result.stdout.trim() ? `Stdout:\n${result.stdout.trim()}` : "",
                  result.stderr.trim() ? `Stderr:\n${result.stderr.trim()}` : "",
                ]
                  .filter(Boolean)
                  .join("\n"),
              );
            } else {
              const result = await api.toolFactory.installMcp({ rootPath: tool.rootPath });
              update(
                [
                  `Tool MCP installed: ${tool.toolName}`,
                  "",
                  `Server: ${result.server.name}`,
                  `Command: ${result.command}`,
                  `Args: ${result.args.join(" ")}`,
                  `MCP: ${result.mcpPath}`,
                ].join("\n"),
              );
            }
            setWorkspaceOpenPersisted(true);
            setFolderReload((n) => n + 1);
            return;
          }
          const scaffold = await ensureScaffold();
          const launchUrl = scaffold.launchUrl || scaffold.previewPath;
          const devCommand = scaffold.devCommand || "node scripts/serve.mjs";
          if (action.type === "scaffold-app") {
            update(
              [
                `App scaffold ready: ${scaffold.appName}`,
                "",
                `Run: ${devCommand}`,
                `Open local app: ${launchUrl}`,
                `Setup: ${scaffold.setupPath}`,
                `Check script: ${scaffold.smokePath}`,
                "",
                scaffold.summary,
              ].join("\n"),
            );
          } else if (action.type === "operate-app") {
            const result = await api.appFactory.runAutopilot({
              rootPath: scaffold.rootPath,
              budgetApproved: true,
              approvedBy: "agentlas-chat-user",
              approvalReason: `Approved surface action: ${action.label}`,
              credentialSource: "agentlas-env-vault",
              captureProviderSessions: false,
              browserMode: "plan-only",
            });
            update(
              [
                `Agentlas OS operated: ${scaffold.appName}`,
                "",
                result.summary,
                `Status: ${result.status}`,
                `Steps: ${result.steps.filter((step) => step.status === "completed").length}/${result.steps.length}`,
                result.waitingOn.length ? `Waiting: ${result.waitingOn.join(", ")}` : "Waiting: none",
                `Open local app: ${launchUrl}`,
                result.appTool ? `Tool: ${result.appTool.toolName}` : "",
              ]
                .filter(Boolean)
                .join("\n"),
            );
          } else if (action.type === "install-mcp") {
            const result = await api.appFactory.installMcpPlan({ rootPath: scaffold.rootPath });
            update(
              [
                `MCP adapter plan ready: ${scaffold.appName}`,
                "",
                `Config: ${result.configPath}`,
                `Env: ${result.envPath}`,
                `Adapters: ${result.adapters.length}`,
                result.missingCredentials.length
                  ? `Missing credentials: ${result.missingCredentials.join(", ")}`
                  : "Missing credentials: none",
              ].join("\n"),
            );
          } else if (action.type === "run-smoke-test") {
            const result = await api.appFactory.runSmoke({ rootPath: scaffold.rootPath });
            update(
              [
                result.ok ? `App check passed: ${scaffold.appName}` : `App check failed without changing files: ${scaffold.appName}`,
                "",
                `Command: ${result.command}`,
                `Exit: ${result.exitCode ?? "unknown"}`,
                result.stdout.trim() ? `Stdout:\n${result.stdout.trim()}` : "",
                result.stderr.trim() ? `Stderr:\n${result.stderr.trim()}` : "",
              ]
                .filter(Boolean)
                .join("\n"),
            );
          } else if (action.type === "deploy-preview") {
            const result = await api.appFactory.preparePreview({ rootPath: scaffold.rootPath });
            update(
              [
                `Preview deploy package ready: ${scaffold.appName}`,
                "",
                `Dist: ${result.deployPath}`,
                `Preview: ${result.previewPath}`,
                `Manifest: ${result.manifestPath}`,
                `Open: ${result.fileUrl}`,
                `Serve: ${result.serveCommand}`,
              ].join("\n"),
            );
          }
          setWorkspaceOpenPersisted(true);
          setFolderReload((n) => n + 1);
        } catch (err: unknown) {
          update(locale === "ko" ? "이 작업을 완료하지 못했습니다." : "This action was not completed.");
          throw err;
        }
        return;
      }

      const launchPrompt =
        action.prompt ||
        [
          `Continue building the Agentlas app surface "${manifest.title}".`,
          `Action: ${action.label} (${action.type}).`,
          "Turn this into the next concrete product artifact: screens, connectors, files, tests, and launch proof.",
        ].join("\n");

      const approval = api ? surfaceApprovalRequirement(activeSurface, action, locale === "ko" ? "ko" : "en") : null;
      if (api && approval && !(await ensureSurfaceApproval(api, activeSurface.id, action, approval, locale))) return;

      const launched = await send(launchPrompt, {
        permissions: action.permission === "full" ? "full" : action.permission === "read" ? "read" : "write",
      });
      if (!launched) {
        transcriptRevisionRef.current += 1;
        setMessages((m) => [
          ...m,
          {
            id: uid(),
            role: "system",
            text:
              locale === "ko"
                ? `⚠️ ${action.label} 실행을 시작하지 못했습니다. 현재 다른 실행이 끝난 뒤 다시 눌러주세요.`
                : `⚠️ ${action.label} could not start. Try again after the current run finishes.`,
          },
        ]);
      }
    },
    [chatId, locale, scaffoldedApps, scaffoldedTools, send, setWorkspaceOpenPersisted],
  );

  const handleSurfaceStatePatch = useCallback<SurfaceStatePatchHandler>((activeSurface, patch) => {
    const api = ipc();
    if (!api || !chatId) return;
    void (async () => {
      try {
        if (activeSurface.stateRevision === undefined || activeSurface.artifactRevision === undefined || activeSurface.chatId !== chatId) {
          throw new Error("artifact_revision_required");
        }
        const record = await api.surfaces.updateState({
          ...patch, surfaceId: activeSurface.id, chatId,
          projectId: activeSurface.projectId ?? null,
          expectedStateRevision: activeSurface.stateRevision,
          expectedArtifactRevision: activeSurface.artifactRevision,
          actor: patch.actor || "user",
        });
        if (!isCurrentChat()) return;
        setSurface((current) => current?.id === record.id ? record : current);
        setSurfaceConflict(null);
      } catch {
        // Keep the attempted edit until the user chooses to reapply or reload.
        const latest = await api.surfaces.getSurface(activeSurface.id).catch(() => null);
        if (!isCurrentChat()) return;
        if (latest?.chatId === chatId) {
          setSurfaceConflict({ surfaceId: activeSurface.id, patch, latest });
        } else {
          setSessionNotice(locale === "ko" ? "이 화면의 저장 위치를 확인하지 못했습니다. 입력은 저장되지 않았습니다." : "The surface could not be resolved. Your edit was not saved.");
        }
      }
    })();
  }, [chatId, isCurrentChat, locale]);

  const [modelPicker, setModelPicker] = useState<ModelPicker | null>(null);
  const creatingSession = useRef<string | null>(null);
  const handleSessionAction = useCallback(
    (action: "new" | "clear", title?: string) => {
      const api = ipc();
      if (!chat || !isCurrentChat() || creatingSession.current === chat.id) return;
      if (!api) {
        setSessionNotice(locale === "ko"
          ? "Desktop에 연결되지 않아 세션 작업을 수행하지 못했습니다. 현재 대화는 그대로 유지됩니다."
          : "The session action could not run because Desktop is unavailable. This conversation is unchanged.");
        return;
      }
      if (action === "clear") {
        if (busy) {
          setSessionNotice(locale === "ko" ? "실행 중인 대화는 비울 수 없습니다. 먼저 실행을 멈춰 주세요." : "You cannot clear while this run is active. Stop it first.");
          return;
        }
        // 지우기는 되돌릴 수 없다(L4 D183): 앱의 확인 창(confirmPopup)이 무엇이 지워지는지 말하고, 취소는 아무것도 바꾸지 않는다.
        const clearChatId = chat.id;
        void (async () => {
          const rows = messagesNowRef.current;
          const schedules = await Promise.resolve(api.automations?.list?.()).then((list) => (Array.isArray(list) ? list : [])).catch(() => []);
          const words = clearHistoryConfirmWords({ locale: locale === "ko" ? "ko" : "en", messages: clearableMessageCount(rows), schedules: schedulesOfConversation(rows, schedules as Array<{ id: string; enabled?: boolean | number | null }>) });
          const ok = await confirmPopup(words.message, { locale: locale === "ko" ? "ko" : "en", title: words.title, tone: "danger", confirmLabel: words.confirmLabel, cancelLabel: words.cancelLabel });
          // Cancelled, or the person moved to another conversation / a run started meanwhile: nothing changed.
          if (!ok || !isCurrentChat() || chat.id !== clearChatId) return;
          // clear 요청이 main에서 판정되는 동안에도 stale steering/recap이 다시
          // 발사되지 않게 renderer projection을 먼저 무효화한다.
          steerQueueRef.current = [];
          setQueuedSteers([]);
          cancelRequestedRef.current = false;
          setCancelPending(false);
          recapGenerationRef.current += 1;
          setRecap(null);
          await api.invoke.clearHistory(clearChatId).then(() => {
          transcriptRevisionRef.current += 1;
          historyClearedRef.current += 1;
          olderCursorRef.current = null;
          setOlder(NO_OLDER);
          setEarlierWork(null);
          setMessages([]);
          setLiveAgents({});
          setNetTimeline([]);
          setArtifact(null);
          setSurface(null);
          setMediaPreview(null);
          dropChatViewSnapshot(chat.id);
          setSessionNotice(locale === "ko" ? "대화 기록과 연결된 런타임 세션을 비웠습니다." : "Conversation history and its linked runtime session were cleared.");
          }).catch(() => {
            setSessionNotice(locale === "ko" ? "세션 기록을 비우지 못했습니다." : "The session history was not cleared.");
          });
        })();
      } else {
        creatingSession.current = chat.id;
        void (async () => {
          try {
            if (externalChatId !== undefined) {
              if (!onNewSession) { setSessionNotice(locale === "ko" ? "새 대화를 여는 경로가 연결되지 않았습니다." : "The new conversation action is unavailable."); return; }
              await onNewSession(title);
              return;
            }
            const created = await api.chats.create({ agentId: chat.agentId, projectId: chat.projectId, firmId: chat.firmId, continueFromChatId: chat.id, ...(title ? { title } : {}) });
            if (!isCurrentChat()) return;
            if (
              !created?.id
              || created.id === chat.id
              || (title && created.title !== title)
              || created.agentId !== chat.agentId
              || (created.projectId ?? null) !== (chat.projectId ?? null)
              || (created.firmId ?? null) !== (chat.firmId ?? null)
            ) {
              throw new Error("chat_create_receipt_mismatch");
            }
            setSessionNotice(null);
            router.push(`/workspace/task?id=${created.id}`);
          } catch {
            if (isCurrentChat()) setSessionNotice(locale === "ko"
              ? "새 대화를 확인하지 못했습니다. 다시 시도하기 전에 대화 목록을 확인해 주세요."
              : "Could not confirm the new conversation. Check the conversation list before trying again.");
          } finally {
            if (creatingSession.current === chat.id) creatingSession.current = null;
          }
        })();
      }
    },
    [busy, chat, locale, router, externalChatId, onNewSession, isCurrentChat],
  );

  // In a Workspace pane the pane's head is the only head (F-D5): it asks this surface for New session / Clear history and for the panel buttons of the
  // old head. Outside a pane (Finance, the Work page) this registers nothing.
  usePaneActions({
    session: handleSessionAction,
    busy,
    // Always enabled: the rail is not only results (Overview, Terminal, Browser, Screen), its empty state says what to do, the pane menu's "Open side panel" opens it
    // with no result, and a room pane's button is enabled too - one entrance, one rule (it was greyed here until a result existed).
    viewer: { toggle: () => (rightPanelOpen && rightPanelTab === "panel" ? closeRightPanel() : openPanelTab("panel")), enabled: true, open: rightPanelOpen && rightPanelTab === "panel" },
  });

  // A linked prompt may prefill or start a task, but product actions never ride in chat text.
  useEffect(() => {
    const seedPrompt = searchParams.get("prompt") ?? "";
    const promptStartIntent = searchParams.get("promptStartIntent")?.trim() ?? "";
    const seedPermission = parsePermission(
      searchParams.get("permission") ?? searchParams.get("permissions"),
    );

    if (!seedPrompt || !chat || !agent) return;
    if (seededRef.current === chatId) return;
    if (messages.length > 0) {
      // A reload after the exact user message was persisted is terminal proof
      // that this prompt-start intent reached its destination chat.
      if (promptStartIntent) completePromptStartIntent(promptStartIntent);
      router.replace(`/workspace/task?id=${chatId}`);
      return;
    }
    seededRef.current = chatId;
    
    if (seedPrompt) {
      // seedOnly=1 — 자동 전송하지 않고 입력창에만 채운다(프롬프트 저장소의 입력물 필요
      // 프롬프트: 사용자가 사진/문서를 첨부한 뒤 직접 전송해야 결과가 정상).
      if (searchParams.get("seedOnly") === "1") {
        setComposerPrefill(seedPrompt);
        if (promptStartIntent) completePromptStartIntent(promptStartIntent);
        router.replace(`/workspace/task?id=${chatId}`);
        return;
      }
      void (async () => {
        const allowed = seedPermission !== "full" || await confirmFullPermissionFromUrl(locale);
        // An asynchronous choice must never start the previous chat after navigation.
        if (!isCurrentChat()) return;
        if (!allowed) {
          router.replace(`/workspace/task?id=${chatId}`);
          return;
        }
        void send(seedPrompt, { permissions: seedPermission ?? DEFAULT_PERMISSION }).then((accepted) => {
          if (accepted && promptStartIntent) completePromptStartIntent(promptStartIntent);
        });
        router.replace(`/workspace/task?id=${chatId}`);
      })();
    }
  }, [chat, agent, chatId, locale, messages.length, send, router, searchParams, isCurrentChat]);

  // F-D6: the first message of a Work session that the New chat start screen made. It goes through the same `send` a typed message goes through,
  // once, for a chat that has no messages yet; a reload of a chat that already has messages never sends it.
  const startPromptSentRef = useRef<string | null>(null);
  useEffect(() => {
    if (typeof startPrompt !== "string" || !startPrompt || !chat || !agent || startPromptSentRef.current === chatId) return;
    if (messages.length > 0) return;
    startPromptSentRef.current = chatId;
    void send(startPrompt, { permissions: "write", ...workMode(startPrompt) });
  }, [startPrompt, chat, agent, chatId, messages.length, send]);

  useEffect(
    () =>
      onHubBookmarkChange((change) => {
        // Invalidate any snapshot captured before this renderer-local mutation.
        hubBookmarkGenerationRef.current += 1;
        if (change.action === "synced") {
          setHubBookmarks(change.bookmarks);
          return;
        } else if (change.action === "added") {
          setHubBookmarks((previous) => [
            change.bookmark,
            ...previous.filter((bookmark) => hubBookmarkIdentityKey(bookmark) !== hubBookmarkIdentityKey(change.bookmark)),
          ]);
        } else {
          setHubBookmarks((previous) => previous.filter((bookmark) =>
            bookmark.slug !== change.slug ||
            (change.entityKind && bookmark.listing.entityKind !== change.entityKind)
          ));
        }
        void refreshHubBookmarks();
      }),
    [refreshHubBookmarks],
  );

  // Routing reads the latest transcript through a ref so ChatInput receives a
  // stable callback while partial output keeps changing the parent message list.
  const routingContextRef = useRef({ chat, messages, agent });
  routingContextRef.current = { chat, messages, agent };
  const buildRoutingQueryWithContext = useCallback((text: string): string => {
    const current = routingContextRef.current;
    const recent = current.messages
      .filter((message) => (message.role === "user" || message.role === "agent") && (message.text ?? "").trim())
      .slice(-6)
      .map((message) => `${message.role === "user" ? "User" : "Assistant"}: ${(message.text ?? "").replace(/\s+/g, " ").trim().slice(0, 240)}`);
    if (recent.length === 0) return text;
    const agentLine = current.agent?.name ? `Current agent in this chat: ${current.agent.name}\n` : "";
    return [
      `${agentLine}Recent conversation (for routing continuity):`,
      recent.join("\n"),
      "",
      `New request to route: ${text}`,
      "If this is a follow-up to the conversation above, prefer keeping the current agent/context over switching to an unrelated agent.",
    ].join("\n");
  }, []);

  // 세션 팀 자동 보강은 기존 routePreview 호스트 계약을 유지하되 sessionRosterFirst를
  // 명시한다. 현재 main은 이 요청에서 전역검색을 하지 않고 none을 반환하므로, 실제
  // gap 판단과 필요 시 허브/클라우드 보강은 현재 세션 LLM이 맡는다.
  const handleRecommendPreview = useCallback(async (text: string): Promise<Recommendation | null> => {
    const api = ipc();
    const currentChat = routingContextRef.current.chat;
    if (!api || !currentChat) return null;
    const folder = await api.workspace.get(currentChat.id).catch(() => null);
    try {
      return await api.hephaestus.routePreview({
        // 라우터가 후속 메시지를 맥락 없이 단독 해석하지 않도록 최근 대화를 함께 싣는다.
        // (예: 사진 편집 진행 중 "여기다 이미지 보여줘야지"가 맥락을 잃고 엉뚱한 허브
        //  에이전트로 라우팅되던 문제 방지.)
        query: buildRoutingQueryWithContext(text),
        project: folder ?? undefined,
        allowLocal: true, // 로컬 카드 + 허브 혼합 추천
        sessionRosterFirst: true,
      });
    } catch {
      return null;
    }
  }, [buildRoutingQueryWithContext]);

  // 추천 시트 선택은 해당 턴의 구조화된 실행 의도로만 전달한다.
  const handleRecommendExecute = useCallback((
    choice: RecExecChoice,
    text: string,
    opts: { images?: ImageAttachment[]; permissions?: PermissionLevel; planMode?: boolean; goalMode?: boolean; appsGenerateMode?: boolean },
  ) => {
    const submittedReply = messageReply;
    const dispatchReply = (prompt: string, options: Parameters<typeof send>[1]) => {
      void send(composeMessageReply(prompt, submittedReply), options).then(accepted => {
        if (accepted) setMessageReply(current => current === submittedReply ? null : current);
      });
    };
    const sendOpts = {
      images: opts?.images,
      permissions: opts?.permissions,
      planMode: opts?.planMode,
      goalMode: opts?.goalMode,
      appsGenerateMode: opts?.appsGenerateMode,
      // The recommendation carries structured execution intent. Prompt text
      // carries the user text and any explicitly selected quotation.
      routerAgent: choice.routerAgent,
    };
    switch (choice.kind) {
      case "agent":
        // Auto-routing creates a temporary TF target and never mutates the
        // chat's persistent agent/firm/group binding.
        dispatchReply(text, { ...sendOpts, taskForceTargets: [choice.target] });
        break;
      case "network":
        if (choice.targets && choice.targets.length > 0) {
          dispatchReply(text, { ...sendOpts, taskForceTargets: choice.targets });
        } else {
          dispatchReply(text, { ...sendOpts, sessionRouting: true });
        }
        break;
      case "pipeline": {
        // 단계 계획을 플레이스홀더 메시지 상단 스테퍼로 보여준다(PRD→배포 가시화).
        dispatchReply(text, {
          ...sendOpts,
          pipelineStages: choice.stages?.length ? choice.stages : undefined,
          stormbreakerMode: true,
        });
        break;
      }
      case "plain":
      default:
        dispatchReply(text, sendOpts);
        break;
    }
  }, [send, messageReply]);

  async function renameFromComposer(title: string) {
    const api = ipc();
    if (!api || !chat || chat.id !== chatId || !isCurrentChat() || editingTitle) return false;
    if (!title) {
      setTitleDraft(chat.title);
      setEditingTitle(true);
      return true;
    }
    const next = await api.chats.rename(chat.id, title);
    if (!isCurrentChat() || next.id !== chat.id || next.title !== title) return false;
    setChat(current => current?.id === next.id ? { ...current, title: next.title } : current);
    setTitleDraft(next.title);
    return true;
  }

  async function saveTitle() {
    const api = ipc();
    if (!api || !chat) return;
    const next = await api.chats.rename(chat.id, titleDraft);
    setChat(next);
    setEditingTitle(false);
  }

  const canArchive = scopeActive && chat?.kind === "user" && !chat.archivedAt &&
    !busy && !cancelPending && !messageReply && queuedSteers.length === 0;
  const canArchiveRef = useRef(canArchive);
  canArchiveRef.current = canArchive;

  async function archiveFromComposer() {
    const api = ipc();
    if (!api || !chat || chat.id !== chatId || !isCurrentChat() || !canArchiveRef.current) return null;
    const ko = locale === "ko";
    const confirmed = await confirmPopup(taskTitleForDisplay(chat.title, ko), {
      locale, title: ko ? "이 대화를 보관할까요?" : "Archive this conversation?",
      detail: ko ? "보관한 대화에서 다시 열 수 있습니다." : "You can reopen it from archived conversations.",
      confirmLabel: ko ? "보관" : "Archive",
    });
    if (!confirmed || !isCurrentChat() || !canArchiveRef.current) return null;
    const receipt = await api.chats.archive(chat.id);
    if (!receipt || receipt.id !== chat.id || !receipt.archivedAt) return false;
    dropChatViewSnapshot(chat.id);
    // Embedded Work tabs follow the store change and close only the archived tab.
    if (!isCurrentChat()) return null;
    if (!embedded && externalChatId === undefined) router.replace("/");
    return true;
  }

  async function removeChat() {
    const api = ipc();
    if (!api || !chat) return;
    if (busy) {
      setSessionNotice(locale === "ko"
        ? "실행 중인 작업은 삭제할 수 없습니다. 먼저 실행을 멈추고 종료될 때까지 기다려 주세요."
        : "You cannot delete a running task. Stop it and wait for the run to finish first.");
      return;
    }
    const removedId = chat.id;
    const confirmed = await confirmPopup(taskTitleForDisplay(chat.title, locale === "ko"), {
      locale, tone: "danger", title: locale === "ko" ? "작업 삭제" : "Delete task",
      confirmLabel: locale === "ko" ? "삭제" : "Delete",
    });
    if (!confirmed || !isCurrentChat() || currentChatIdRef.current !== removedId) return;
    try {
      // Main이 active-run registry를 다시 확인한다. 삭제가 실제로 끝난 뒤에만 화면의
      // 로컬 사본을 비워서 거절된 삭제가 빈 화면으로 보이지 않게 한다.
      await api.chats.remove(removedId);
      setChat(null);
      transcriptRevisionRef.current += 1;
      setMessages([]);
      dropChatViewSnapshot(removedId);
      router.replace("/");
    } catch (cause) {
      /*
       * ★이유를 **짐작해서** 말하고 있었다 (2026-09-08). "아직 실행 중이거나" 는 흔한
       *   원인 하나일 뿐인데, 다른 이유로 실패해도 같은 문장이 나갔다. 사람은 실행을
       *   멈추러 갔다가 여전히 안 되는 것을 보게 된다.
       *   엔진이 이유를 주면 그것을 그대로 전하고, 없을 때만 흔한 원인을 안내한다.
       */
      const raw = failureMessage(cause);
      setSessionNotice(locale === "ko"
        ? (raw
          ? `작업을 삭제하지 못했습니다: ${raw}`
          : "작업을 삭제하지 못했고 이유가 오지 않았습니다. 실행 중이면 멈춘 뒤 다시 시도해 주세요.")
        : (raw
          ? `The task was not deleted: ${raw}`
          : "The task was not deleted and no reason came back. If a run is active, stop it and try again."));
    }
  }

  // ── 스트리밍 파셜마다 ChatStream 이하 전체가 리렌더되던 원인 수리 ──
  // 아래 값들이 렌더마다 새 참조(인라인 화살표·객체 리터럴)로 내려가면 memo(Bubble)가
  // 무력화돼 파셜(초당 최대 ~16회)마다 모든 말풍선·ChatInput·우측 패널이 다시 그려진다.
  // 조건부 return보다 앞(훅 구역)에서 참조를 고정한다.
  const handleUiFollowup = useCallback((prompt: string) => {
    if (!chatId || busy || cancelPending || !agent) return false;
    setBrowserDraftRequest({ id: `ui:${crypto.randomUUID()}`, chatId, text: prompt });
    return true;
  }, [chatId, busy, cancelPending, agent]);
  // The reply focuses the composer of THIS conversation. With several Work panes in Space a document-wide query found the first
  // pane's composer, whichever pane the reply was pressed in.
  const inputWrapRef = useRef<HTMLDivElement | null>(null);
  // A rail that lies over the transcript (a narrow pane, or a narrow window) stops above the composer: the composer area's height is measured while the rail
  // is open (on its own size changes - typing a long message, a decision card - never on a clock) and handed to the CSS (TaskSidePanel.module.css).
  useEffect(() => {
    const wrap = inputWrapRef.current;
    if (!shellElement || !wrap || !rightPanelOpen || typeof ResizeObserver === "undefined") return undefined;
    const apply = () => shellElement.style.setProperty(RAIL_COMPOSER_CLEARANCE_VAR, `${railComposerClearance(wrap.offsetHeight)}px`);
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(wrap);
    return () => { observer.disconnect(); shellElement.style.removeProperty(RAIL_COMPOSER_CLEARANCE_VAR); };
  }, [shellElement, rightPanelOpen]);
  const handleMessageReply = useCallback((reply: MessageReply) => {
    setMessageReply(reply);
    inputWrapRef.current?.querySelector<HTMLTextAreaElement>("textarea")?.focus();
  }, []);
  const pickerAgents = useMemo(() => visibleAgents(allAgents, { includeTeams: true }), [allAgents]);
  const boundTeamMember = useMemo(
    () => (agent && agent.visibility === "background" && agent.parentTeamId ? agent : null),
    [agent],
  );
  const displayAgents = useMemo(
    () => (boundTeamMember
      ? [boundTeamMember, ...pickerAgents.filter((row) => row.id !== boundTeamMember.id)]
      : pickerAgents),
    [boundTeamMember, pickerAgents],
  );
  const userFacingProjectPool = useMemo(
    () => (project?.agentPool ?? []).filter((member) => isUserFacingProjectPoolMember(member, allAgents)),
    [project, allAgents],
  );
  const projectForDisplay = useMemo(
    () => (project ? { ...project, agentPool: userFacingProjectPool } : null),
    [project, userFacingProjectPool],
  );
  const chatEmptyDirectory = useMemo(() => ({
    agents: displayAgents,
    hubBookmarks,
    firms: allFirms,
    projects: allProjects,
    envKeys: allEnvKeys,
    plugins: installedPlugins,
    projectTeam: projectForDisplay?.agentPool.map((member) => {
      const installed = member.entityKind === "agent" && member.agentId
        ? allAgents.find((candidate) => candidate.id === member.agentId)
        : null;
      const firm = member.entityKind === "team" && member.firmId
        ? allFirms.find((candidate) => candidate.id === member.firmId)
        : null;
      const name = installed
        ? pickLocalized(installed, locale).name
        : firm
          ? pickLocalized(firm, locale).name
          : member.nameSnapshot || (member.entityKind === "team"
            ? (locale === "ko" ? "팀" : "Team")
            : (locale === "ko" ? "에이전트" : "Agent"));
      return {
        id: projectPoolMemberKey(member),
        token: name,
        label: member.entityKind === "team"
          ? (locale === "ko" ? "에이전트 팀 · 필요할 때 참여" : "Agent team · joins when needed")
          : (locale === "ko" ? "전문 에이전트 · 필요할 때 참여" : "Specialist agent · joins when needed"),
      };
    }),
  }), [displayAgents, hubBookmarks, allFirms, allProjects, allEnvKeys, installedPlugins, projectForDisplay, allAgents, locale]);
  const handleOpenArtifact = useCallback((a: CodeArtifact) => {
    setSurface(null);
    setMediaPreview(null);
    setArtifact(a);
    openPanelTab("panel");
  }, [openPanelTab]);
  const handleOpenMedia = useCallback((media: MediaArtifact) => {
    setSurface(null);
    setArtifact(null);
    setMediaPreview(workspacePreviewFromMedia(media));
    openPanelTab("panel");
  }, [openPanelTab]);
  const handleOpenWorkflow = useCallback(() => setNetworkOpenPersisted(true), [setNetworkOpenPersisted]);
  const handleOpenMultimodalSetup = useCallback(() => router.push("/settings#multimodal"), [router]);
  const chatInputContext = useMemo(() => ({
    agents: displayAgents,
    hubBookmarks,
    projects: allProjects,
    firms: allFirms,
    apps: INSTALLED_APPS,
    generatedApps: allGeneratedApps,
    envKeys: allEnvKeys,
  }), [allEnvKeys, allFirms, allGeneratedApps, allProjects, displayAgents, hubBookmarks]);
  const composerTokenBaselineRef = useRef(currentTokens);
  if (!busy) composerTokenBaselineRef.current = currentTokens;
  const composerTokenCount = busy ? composerTokenBaselineRef.current : currentTokens;
  const chatInputTokensUsage = useMemo(() => ({ current: composerTokenCount }), [composerTokenCount]);
  const handleChatInputSend = useCallback((
    text: string,
    opts?: {
      quotedClaudeCommand?: boolean;
      images?: ImageAttachment[];
      files?: ChatFileDraft[];
      recoveredFiles?: StoredChatFile[];
      permissions?: PermissionLevel;
      planMode?: boolean;
      goalMode?: boolean;
      appsGenerateMode?: boolean;
      taskForceTargets?: OrchestrationTarget[];
      sessionRouting?: boolean;
      stormbreakerMode?: boolean;
    },
    onPrepared?: (ready: boolean) => void,
    confirmCommand?: () => Promise<boolean>,
  ) => {
    const submittedReply = messageReply;
    submitOrQueue(composeMessageReply(text, submittedReply, opts?.quotedClaudeCommand), {
      images: opts?.images,
      files: opts?.files,
      recoveredFiles: opts?.recoveredFiles,
      permissions: opts?.permissions,
      planMode: opts?.planMode,
      goalMode: opts?.goalMode,
      appsGenerateMode: opts?.appsGenerateMode,
      taskForceTargets: opts?.taskForceTargets,
      sessionRouting: opts?.sessionRouting,
      stormbreakerMode: opts?.stormbreakerMode,
    }, () => setMessageReply(current => current === submittedReply ? null : current), onPrepared, confirmCommand);
  }, [submitOrQueue, messageReply]);
  const handleToggleGoal = useCallback(() => {
    if (!chat) return;
    // "pending" is the screen's placeholder while the goal is being created; ending it would ask Main to delete a goal that does not exist yet.
    if (chat.goalId === "pending") return;
    if (chat.goalId) {
      void ipc()?.chats.deleteGoal(chat.id, chat.goalId).then((updated) => {
        if (updated) setChat(updated);
        setGoalContext(null);
      }).catch((cause) => {
        void ipc()?.chats.getGoalContext(chat.id).then(setGoalContext);
        setSessionNotice(failureMessage(cause));
      });
      return;
    }
    const next = true;
    const previous = chat;
    setGoalContext(null);
    setChat({ ...chat, goalId: next ? "pending" : null, continuousMode: next ? true : chat.continuousMode });
    return ipc()?.chats
      .setGoalMode(chat.id, next)
      .then((updated: Chat | null) => {
        if (updated) setChat(updated);
        if (!updated?.goalId) setGoalContext(null);
      })
      .catch(() => setChat(previous));
  }, [chat]);
  const handlePauseGoal = useCallback(() => {
    if (!chat?.goalId) return;
    const expected = chat.goalId;
    return ipc()?.chats.pauseGoal(chat.id, expected)
      .then(async (context) => {
        if (!isCurrentChat() || routingContextRef.current.chat?.goalId !== expected) return;
        if (!context) {
          const updated = await ipc()?.chats.get(chat.id);
          if (isCurrentChat() && updated?.id === chat.id && !updated.goalId) {
            setChat(current => current?.id === chat.id && current.goalId === expected ? updated : current);
          }
          return;
        }
        if (context.goalId === expected) setGoalContext(context);
      })
      .catch((cause) => {
        void ipc()?.chats.getGoalContext(chat.id).then(setGoalContext);
        setSessionNotice(failureMessage(cause));
      });
  }, [chat]);
  /*
   * 재개 전 검토는 자동화 연결(automationOwnership·automationSetup)에만 쓴다. 멈춘 시도의 바깥 효과는
   *
   */
  const [goalResumeReview, setGoalResumeReview] = useState<GoalResumeReview | null>(null);
  // A review names one exact Goal version; a new version or another chat invalidates it.
  useEffect(() => { setGoalResumeReview(null); }, [chat?.id, goalContext?.version]);
  const handleResumeGoal = useCallback((confirmation?: GoalResumeConfirmation) => {
    if (!chat || !goalContext?.version) return;
    const expectedVersion = goalContext.version;
    const goalId = goalContext.goalId;
    const api = ipc();
    return (async () => {
      if (!confirmation) {
        const review = await api?.chats.getGoalResumeReview(chat.id, expectedVersion, goalId);
        if (review) { setGoalResumeReview(review); return null; }
      }
      setGoalResumeReview(null);
      return api?.chats.resumeGoal(chat.id, expectedVersion, goalId, confirmation) ?? null;
    })()
      .then((context) => {
        if (context && isCurrentChat() && routingContextRef.current.chat?.goalId === goalId) setGoalContext(context);
      })
      .catch((cause) => {
        // A stale version means another surface changed the run. Re-read the
        // main-owned snapshot instead of guessing whether resume succeeded.
        void ipc()?.chats.getGoalContext(chat.id).then((context) => setGoalContext(context));
        /*
         * ★이유를 통째로 버리고 있었다 (실측 2026-09-08).
         *   "이어가기" 를 눌러 실패하면 화면은 상태만 다시 읽고 **아무 말도 안 했다** —
         *
         *   엔진이 던지는 사유는 셋뿐이고 전부 기계 코드라, 뜻과 다음 할 일로 옮긴다.
         */
        const raw = failureMessage(cause);
        const ko = locale === "ko";
        const explained = /automation_goal_execution_setup_required/.test(raw)
          ? (ko ? "자동화 모델과 실행 대상 설정이 필요합니다. 다시 이어가기를 누르면 설정 화면을 열 수 있습니다."
            : "The automation's model or target needs configuration. Select Continue again to open its settings.")
          : /automation_goal_execution_review_(?:required|changed|unavailable)/.test(raw)
          ? (ko ? "자동화와 Goal의 연결을 다시 확인해야 합니다. 최신 목표를 확인한 뒤 이어가기를 눌러 주세요."
            : "The automation's connection to this Goal needs review. Refresh the Goal and select Continue again.")
          : /goal_legacy_lifecycle_confirmation_unavailable/.test(raw)
            ? (ko
              ? "저장된 요청의 지속 목표 여부를 현재 모델로 확인하지 못해 재개하지 않았습니다. 모델 연결 상태를 확인한 뒤 다시 시도해 주세요."
              : "The current model could not confirm whether the saved request is ongoing, so the goal was not resumed. Check the model connection and try again.")
          : /goal_legacy_lifecycle_not_ongoing/.test(raw)
            ? (ko
              ? "저장된 요청에서 ‘중단 지시 전까지 계속’이라는 명시적 권한을 확인하지 못했습니다. 계속하려면 대화에 지속 기간을 명시해 새 지시를 보내 주세요."
              : "The saved request does not explicitly authorize continuing until you stop it. Send a new instruction that states the intended duration.")
          : /auto_goal_resume_chat_busy/.test(raw)
          ? (ko
            ? "이 대화가 아직 앞 요청을 돌리는 중입니다. 그 실행이 끝난 뒤 다시 이어가 주세요."
            : "This chat is still running an earlier request. Resume again once it finishes.")
          : /long_run_resume_version_conflict/.test(raw)
            ? (ko
              ? "다른 곳에서 이 목표가 바뀌어 최신 상태를 다시 읽었습니다. 한 번 더 눌러 주세요."
              : "This goal changed elsewhere, so the latest state was reloaded. Press resume once more.")
            : /long_run_resume_dispatch_rejected/.test(raw)
              ? (ko
                ? "이어가기 요청이 전달되지 않았습니다. 잠시 뒤 다시 시도해 주세요."
                : "The resume request was not dispatched. Try again in a moment.")
              : raw
                ? (ko ? `이유: ${raw}` : `Reason: ${raw}`)
                : (ko ? "이유가 오지 않았습니다." : "No reason came back.");
        setSessionNotice(ko ? `목표를 이어가지 못했습니다. ${explained}` : `The goal was not resumed. ${explained}`);
      });
  }, [chat, goalContext?.version, locale]);
  const handleChatInputResumeGoal = useCallback(() => handleResumeGoal(), [handleResumeGoal]);
  const handleEditGoal = useCallback(async (objective: string): Promise<boolean> => {
    if (!chat || !goalContext?.version || !goalContext.goalRevision) return false;
    try {
      const context = await ipc()?.chats.reviseGoal(chat.id, {
        expectedGoalId: goalContext.goalId,
        expectedVersion: goalContext.version,
        expectedGoalRevision: goalContext.goalRevision,
        objective,
        locale: locale === "ko" ? "ko" : "en",
      });
      if (!context) return false;
      setGoalContext(context);
      return true;
    } catch (cause) {
      void ipc()?.chats.getGoalContext(chat.id).then(setGoalContext);
      setSessionNotice(failureMessage(cause));
      return false;
    }
  }, [chat, goalContext, locale]);
  const handleToggleContinuous = useCallback(() => {
    if (!chat) return;
    const next = !chat.continuousMode;
    const previous = chat;
    setChat({ ...chat, continuousMode: next, swarmMode: next ? false : chat.swarmMode });
    const api = ipc();
    if (next && chat.swarmMode) void api?.chats.setSwarmMode(chat.id, false);
    void api?.chats
      .setContinuousMode(chat.id, next)
      .then((updated: Chat | null) => {
        if (updated) setChat({ ...updated, swarmMode: next ? false : updated.swarmMode });
      })
      .catch(() => setChat(previous));
  }, [chat]);
  const handleToggleSwarm = useCallback(() => {
    if (!chat) return;
    const next = !chat.swarmMode;
    const previous = chat;
    setChat({ ...chat, swarmMode: next, continuousMode: next ? false : chat.continuousMode });
    const api = ipc();
    if (next && chat.continuousMode) void api?.chats.setContinuousMode(chat.id, false);
    void api?.chats
      .setSwarmMode(chat.id, next)
      .then((updated: Chat | null) => {
        if (updated) setChat({ ...updated, continuousMode: next ? false : updated.continuousMode });
      })
      .catch(() => setChat(previous));
  }, [chat]);

  // @ is an optional one-turn override. It uses the same user-facing roster as
  // every other picker and never exposes a team's private system-role cells.
  // (pickerAgents/displayAgents/projectForDisplay는 훅 구역에서 참조 고정.)
  const displayAgent =
    agent?.visibility === "background" && !boundTeamMember ? null : agent;
  const latestUserPrompt = lastMessageOfRole(messages, "user")?.text ?? "";
  const activeRunContext = (() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];
      if (message.role !== "agent" || !message.busy) continue;
      for (let promptIndex = index - 1; promptIndex >= 0; promptIndex -= 1) {
        const prompt = messages[promptIndex];
        if (prompt.role === "user") return { startedAt: message.startedAt, prompt: prompt.text };
      }
      return { startedAt: message.startedAt, prompt: "" };
    }
    return null;
  })();
  const latestWorkActivityMessage = [...messages].reverse().find((message) => (
    message.role === "agent"
    && Boolean(
      message.busy
      || message.steps?.length
      || message.notices?.length
      || message.failure
      || message.activityRuns?.length
      || (message.activityState && hasOneActivityEvidence(message.activityState))
    )
  )) ?? null;
  const workActivity = useMemo<OneActivityState>(
    () => {
      const states = messages.flatMap((message) => (
        message.role !== "agent"
          ? []
          : message.activityRuns?.length
            ? message.activityRuns.map((run) => run.state)
            : message.activityState && hasOneActivityEvidence(message.activityState)
              ? [message.activityState]
              : []
      ));
      if (states.length === 0) {
        return latestWorkActivityMessage
          ? workActivityStateFromMessage(latestWorkActivityMessage)
          : initialOneActivityState();
      }
      const latest = states.at(-1)!;
      const uniqueById = <T extends { id: string }>(rows: T[]): T[] => {
        const seen = new Set<string>();
        return rows.filter((row) => {
          if (seen.has(row.id)) return false;
          seen.add(row.id);
          return true;
        });
      };
      return {
        ...latest,
        items: uniqueById(states.flatMap((state) => state.items)),
        artifacts: uniqueById(states.flatMap((state) => state.artifacts)),
        sources: uniqueById(states.flatMap((state) => state.sources)),
        handoffs: uniqueById(states.flatMap((state) => state.handoffs)),
      };
    },
    [latestWorkActivityMessage, messages],
  );
  const workBrowserHistoryUrl = useMemo(() => taskBrowserUrl(workActivity.items), [workActivity.items]);
  // The conversation's files, once: the chip line under every answer and the panel Overview's Outputs list read this one ledger.
  const turnFileLedger = useMemo(() => chatTurnFiles(
    allMessages,
    (message) => message.activityRuns?.length ? message.activityRuns.map((run) => run.state) : [workActivityStateFromMessage(message)],
    locale === "ko" ? "ko" : "en",
    chatWorkFolder ?? defaultRunFolder,
  ), [allMessages, locale, chatWorkFolder, defaultRunFolder]);
  const authorKind = chat?.runtimeSelection?.kind ?? activeRuntime?.kind ?? null;
  const secondOpinion = useMemo<SecondOpinionActions>(() => ({
    author: authorKind,
    authorName: (authorKind && runtimeProviderLabel(authorKind, activeRuntime?.label)) || "AI",
    busy: busy || cancelPending,
    ask: (messageId, engine) => {
      const name = runtimeProviderLabel(engine.kind, engine.label) ?? engine.kind;
      void send(reviewRequestText(name, locale === "ko" ? "ko" : "en"), { review: { messageId, runtimeSelection: reviewSelection(engine) } });
    },
    // The same permission as a message typed in this conversation, never more: the other AI's findings are what this turn acts on.
    fix: () => { void send(reviewFixText(locale === "ko" ? "ko" : "en"), { permissions: readChatPermission(chat?.id) }); },
  }), [authorKind, activeRuntime?.label, busy, cancelPending, send, locale, chat?.id]);
  const workRailResultKey = artifact
    ? `artifact:${artifact.id}`
    : liveWorkbenchSurface
      ? `surface:${liveWorkbenchSurface.id}`
      : mediaPreview
        /*
         * ★키에 "읽었는가"가 들어가야 한다 (QA 실측 2026-09-08).
         *
         * 미리보기는 먼저 자리표시로 열리고(내용 없음, 사유 not-read) 그 다음 실제로 읽어
         * 내용·사유·경로를 채운다. 그런데 키가 경로와 판번호뿐이라 채워져도 값이 같았고,
         * 결과 레일은 **자리표시를 계속 그렸다.** 화면에는 "아직 읽지 않았습니다"가 남고,
         * 패널을 껐다 켜야 비로소 읽힌 내용이 보인다.
         *
         * 사유와 내용 유무를 키에 넣으면 채워진 순간 한 번 다시 그린다. 읽기는 파일당
         * 한 번이라 깜빡임이 늘지 않는다.
         */
        ? `preview:${mediaPreview.path || mediaPreview.fileUrl}:${mediaPreview.revision ?? ""}`
          + `:${mediaPreview.reason ?? ""}:${mediaPreview.content ? "read" : "empty"}`
        : null;
  const workAppPreview = useMemo<OneLiveAppPreview | null>(() => {
    const currentSurface = liveWorkbenchSurface;
    if (!currentSurface) return null;
    const url = currentSurface?.manifest.app?.deployment?.previewUrl;
    if (typeof url !== "string" || !url.trim()) return null;
    return {
      appId: currentSurface.liveAppId ?? currentSurface.id,
      title: currentSurface.manifest.title,
      url,
      runtime: "managed preview",
    };
  }, [liveWorkbenchSurface]);
  const openWorkRailExternal = useCallback(async () => {
    const target = openableTargetFromPreview(mediaPreview);
    if (!target) {
      setExternalCaptureState({
        phase: "failed",
        code: "external_target_missing",
        detail: locale === "ko" ? "검증할 외부 대상 경로가 없습니다." : "There is no verified external target to open.",
      });
      return;
    }
    const api = ipc();
    if (!api) {
      setExternalCaptureState({
        phase: "failed",
        code: "desktop_bridge_unavailable",
        detail: locale === "ko" ? "Desktop 연결이 없어 외부 도구를 열 수 없습니다." : "The Desktop bridge is unavailable, so the external tool could not be opened.",
      });
      return;
    }
    const opened = await api.fs.openPath(target).catch((error) => ({
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    }));
    if (!opened.ok) {
      setExternalCaptureState({
        phase: "failed",
        code: "external_open_failed",
        detail: opened.message || (locale === "ko" ? "외부 도구를 열지 못했습니다." : "The external tool could not be opened."),
      });
    }
  }, [locale, mediaPreview]);

  const selectExternalWindow = useCallback((sourceId: string) => {
    setExternalCaptureState((current) => current.phase === "selecting"
      ? { ...current, selectedSourceId: sourceId || null }
      : current);
  }, []);

  const captureWorkRailExternal = useCallback(async (requestedSourceId?: string) => {
    if (externalCaptureBusyRef.current) return;
    const target = openableTargetFromPreview(mediaPreview);
    if (!target) {
      setExternalCaptureState({
        phase: "failed",
        code: "external_target_missing",
        detail: locale === "ko" ? "검증할 외부 대상 경로가 없습니다." : "There is no verified external target to capture.",
      });
      return;
    }
    const api = ipc();
    const bridge = chatFilesBridge();
    if (!api || !bridge || typeof bridge.appendMessage !== "function" || typeof window.agentlasFiles?.grantForPastedImage !== "function") {
      setExternalCaptureState({
        phase: "failed",
        code: "capture_attachment_bridge_unavailable",
        detail: locale === "ko"
          ? "Desktop 캡처·첨부 연결을 사용할 수 없어 캡처를 대화에 첨부하지 못했습니다."
          : "The Desktop capture or attachment bridge is unavailable, so the capture was not attached to this chat.",
      });
      return;
    }
    if (!chatId || !isCurrentChat()) {
      setExternalCaptureState({
        phase: "failed",
        code: "chat_unavailable",
        detail: locale === "ko" ? "현재 대화가 없어 캡처를 첨부할 수 없습니다." : "There is no current chat to attach the capture to.",
      });
      return;
    }

    externalCaptureBusyRef.current = true;
    setExternalCaptureState({ phase: "capturing", target, ...(requestedSourceId ? { sourceId: requestedSourceId } : {}) });
    try {
      const opened = await api.fs.openPath(target).catch((error) => ({
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      }));
      if (!opened.ok) throw new Error(opened.message || "external_open_failed");

      let captured: CapturedImageBytes | null = null;
      let capturedAt = new Date().toISOString();
      let sourceId: string | null = requestedSourceId ?? null;
      let lastCaptureDetail = locale === "ko" ? "화면 기록 권한 또는 캡처 소스를 확인해 주세요." : "Check Screen Recording permission and available capture sources.";
      // shell.openPath/openExternal acknowledges the OS request before the
      // external app has necessarily painted. A short bounded retry window
      // avoids claiming a capture from the still-visible Agentlas window.
      for (let attempt = 0; attempt < 3; attempt += 1) {
        if (attempt > 0) await waitForExternalCapture(450);
        const preview = await api.computerUse.capturePreview(requestedSourceId, { mode: "window" }).catch(() => null);
        if (!preview) {
          lastCaptureDetail = locale === "ko" ? "화면 캡처 요청이 실패했습니다." : "The screen capture request failed.";
          continue;
        }
        if (preview.screenPermission === "denied" || preview.screenPermission === "restricted") {
          lastCaptureDetail = locale === "ko" ? "macOS 화면 기록 권한이 거부되었거나 제한되어 있습니다." : "macOS Screen Recording permission is denied or restricted.";
          continue;
        }
        if (preview.captureMode !== "window") {
          lastCaptureDetail = locale === "ko" ? "외부 창을 특정할 수 없는 화면 캡처는 사용할 수 없습니다." : "A desktop screen capture without an identified external window cannot be used.";
          continue;
        }
        if (preview.error === "source-stale") {
          const sources = externalCaptureSources(preview);
          if (sources.length > 0) {
            setExternalCaptureState({ phase: "selecting", target, sources, selectedSourceId: null, reason: "source-stale" });
            return;
          }
          lastCaptureDetail = locale === "ko" ? "선택한 외부 창이 더 이상 없습니다. 다시 창을 확인해 주세요." : "The selected external window is no longer available. Refresh the window list and try again.";
          continue;
        }
        if (preview.selectionRequired || preview.error === "window-selection-required") {
          const sources = externalCaptureSources(preview);
          if (sources.length > 0) {
            setExternalCaptureState({ phase: "selecting", target, sources, selectedSourceId: null, reason: "identity-unavailable" });
            return;
          }
          lastCaptureDetail = locale === "ko" ? "캡처할 외부 창을 찾지 못했습니다." : "No external window was available to capture.";
          continue;
        }
        if (!preview.observationAvailable || !preview.dataUrl) {
          lastCaptureDetail = preview.error === "screen-unavailable"
            ? (locale === "ko" ? "캡처할 화면 소스를 사용할 수 없습니다." : "No capturable screen source is available.")
            : preview.error === "window-not-found"
              ? (locale === "ko" ? "캡처할 외부 창을 찾지 못했습니다." : "No external window was available to capture.")
            : (locale === "ko" ? "외부 화면 캡처가 아직 준비되지 않았습니다." : "The external screen capture is not ready yet.");
          continue;
        }
        const decoded = decodeCapturedImage(preview.dataUrl);
        const source = preview.sources.find((candidate) => candidate.id === preview.selectedSourceId) ?? null;
        if (
          !decoded
          || !source
          || source.kind !== "window"
          || !preview.selectedSourceId
          || (requestedSourceId && preview.selectedSourceId !== requestedSourceId)
          || source.width < 1
          || source.height < 1
        ) {
          lastCaptureDetail = locale === "ko" ? "캡처 바이트 또는 화면 크기를 검증하지 못했습니다." : "The captured bytes or screen dimensions could not be verified.";
          continue;
        }
        captured = decoded;
        capturedAt = preview.capturedAt;
        sourceId = preview.selectedSourceId;
        break;
      }
      if (!captured) throw new Error(lastCaptureDetail);
      const sha256 = await capturedImageSha256(captured.bytes);
      if (!sha256) throw new Error(locale === "ko" ? "캡처 SHA-256을 계산하지 못했습니다." : "The capture SHA-256 could not be computed.");

      const extension = captured.mediaType === "image/png" ? "png" : "jpg";
      const name = "external-capture-" + new Date(capturedAt).toISOString().replace(/[:.]/gu, "-") + "." + extension;
      const fileBytes = new ArrayBuffer(captured.bytes.byteLength);
      new Uint8Array(fileBytes).set(captured.bytes);
      const file = new File([fileBytes], name, { type: captured.mediaType, lastModified: Date.now() });
      const grant = await grantForPastedImage(file);
      if (!grant) throw new Error(locale === "ko" ? "캡처 파일 권한을 발급하지 못했습니다." : "The capture file capability could not be issued.");
      const snapshot = await bridge.snapshot({
        chatId,
        files: [{ grant, name, mediaType: captured.mediaType, size: captured.bytes.byteLength, kind: "file" }],
      });
      const stored = snapshot.files[0];
      if (!stored || stored.sha256 !== sha256 || stored.size !== captured.bytes.byteLength) {
        throw new Error(locale === "ko" ? "첨부 저장 후 캡처 무결성을 확인하지 못했습니다." : "The capture integrity check failed after attachment storage.");
      }
      const chatFile = chatFileItem(stored, "agent-output");
      hydratedChatFileGroupsRef.current.set(snapshot.groupId, [chatFile]);
      if (!isCurrentChat()) return;
      const railPreview: WorkspaceFilePreview = {
        ...chatFile.viewer,
        mimeType: captured.mediaType,
        fileUrl: chatFile.fileUrl || captured.dataUrl,
        openTargets: uniqueStrings([target, ...(chatFile.viewer.openTargets ?? [])]),
        size: captured.bytes.byteLength,
        available: true,
      };
      const receiptText = locale === "ko"
        ? "외부 도구 창을 실제 캡처해 이 대화에 첨부했습니다."
        : "Captured the external tool window and attached it to this chat.";
      const encodedImage = captured.dataUrl.split(",", 2)[1] ?? "";
      if (!encodedImage) throw new Error(locale === "ko" ? "캡처 이미지 데이터를 저장하지 못했습니다." : "The captured image data could not be persisted.");
      const persistedMessage = await bridge.appendMessage({
        chatId,
        text: appendChatFileMarker(receiptText, snapshot.groupId),
        images: [{ name, mediaType: captured.mediaType, data: encodedImage }],
      });
      if (!persistedMessage?.id || !persistedMessage.imageDataUrls?.length) {
        throw new Error(locale === "ko" ? "캡처 대화 기록을 영구 저장하지 못했습니다." : "The capture message could not be persisted to this chat.");
      }
      if (!isCurrentChat()) return;
      const durableMessage = historyEntryToStreamMessage(persistedMessage);
      setExternalCaptureState({
        phase: "captured",
        target,
        bytes: captured.bytes.byteLength,
        sha256,
        capturedAt,
        sourceId,
      });
      setSurface(null);
      setArtifact(null);
      setMediaPreview(railPreview);
      openPanelTab("panel");
      transcriptRevisionRef.current += 1;
      setMessages((current) => [
        ...current,
        { ...durableMessage, imageDataUrls: [captured.dataUrl], chatFiles: [chatFile], chatFileGroupIds: [snapshot.groupId] },
      ]);
    } catch (error) {
      if (isCurrentChat()) {
        setExternalCaptureState({
          phase: "failed",
          code: "external_capture_failed",
          detail: error instanceof Error ? error.message : String(error),
        });
      }
    } finally {
      externalCaptureBusyRef.current = false;
    }
  }, [chatId, isCurrentChat, locale, mediaPreview, openPanelTab]);

  if (
    requestedTaskId &&
    (validatedTaskChatId === null || !validatedTaskChatId || chat?.id !== validatedTaskChatId)
  ) {
    return null;
  }
  // The URL owns the pane. During A -> B navigation, keep the loading surface
  // until B's metadata arrives instead of rendering A's title/composer beside
  // B's transcript and result state.
  if (!chat || (chatId && chat.id !== chatId)) {
    if (embeddedLoadFailed) return <div role="alert" style={{ padding: 24, color: "var(--ink-soft)" }}>{locale === "ko" ? "이 대화를 불러오지 못했습니다. 대화 목록에서 다시 선택해 주세요." : "Could not load this conversation. Select it again from the conversation list."}</div>;
    if (chatId) {
      /*
       * ★대화를 여는 동안 화면이 **완전히 비어 있었다** (느린 브리지 실측 2026-09-08:
       *   글자 0개). 저장소가 느린 기계에서는 그 하얀 화면이 몇 초씩 간다 — 사용자에게는
       *   "고장" 과 구별되지 않는다. 기다리는 중이라는 것을 말한다.
       */
      return (
        <div style={{ display: "flex", flex: 1, height: "100%", width: "100%", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <div role="status" style={{ textAlign: "center", maxWidth: 420, display: "grid", gap: 10, justifyItems: "center" }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: "var(--ink)" }}>
              {locale === "ko" ? "대화를 여는 중입니다" : "Opening this conversation"}
            </div>
            <LoadingEstimate locale={locale === "ko" ? "ko" : "en"} operationKey="desktop-chat-open" expectedSeconds={[1, 8]} />
          </div>
        </div>
      );
    }
    return (
      <div style={{ display: "flex", flex: 1, height: "100%", width: "100%", alignItems: "center", justifyContent: "center", padding: 24 }}>
        <div style={{ textAlign: "center", maxWidth: 440 }}>
          <div style={{ fontSize: 17, fontWeight: 700, color: "var(--ink)", marginBottom: 8 }}>{t("chat.empty.title")}</div>
          {/*
            * ★안내가 **없는 단추**를 가리키고 있었다 (빈 상태 실측 2026-09-08):
            *   "왼쪽 위 + 새 채팅 버튼" 이라고 했는데 이 상태의 화면에는 그 단추가 없다
            *   (있는 것은 '대시보드로 돌아가기'와 '새 프로젝트' 둘뿐). 없는 것을 누르라고
            *   하면 사용자는 자기가 못 찾는 줄 안다. 문구를 사실에 맞추고, 다음 걸음을
            *   여기서 바로 누를 수 있게 둔다.
            */}
          <div style={{ fontSize: 14, lineHeight: 1.6, color: "var(--ink-soft)" }}>{t("chat.empty.hint")}</div>
          <button
            type="button"
            onClick={() => navigate("/project/new")}
            style={{ marginTop: 14, padding: "9px 14px", borderRadius: 10, border: "1px solid var(--paper-edge)", background: "var(--paper)", color: "var(--ink)", fontSize: 13, fontWeight: 700 }}
          >
            {locale === "ko" ? "프로젝트 만들기" : "Create a project"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`task-cockpit-shell ${oneActivityStyles.taskCockpitShell}`}
      ref={setShellElement}
      data-work-embedded={embedded ? "true" : undefined}
      data-work-chat-id={chatId}
      data-output-flow={rightPanelOpen ? "true" : "false"}
      data-pane-narrow={paneNarrow ? "true" : undefined}
      style={{
        position: "relative",
        display: "flex",
        height: "100%",
        width: "100%",
        minWidth: 0,
        minHeight: 0,
        overflow: "hidden",
        "--task-cockpit-output-width": `${rightPanelWidth}px`,
      } as CSSProperties}
    >
      {/* ★대화 영역은 One 과 같이 흰 면 위에 놓는다(2026-09-04 실측).
          예전에는 이 열이 투명이라 페이지 배경(--paper-2)이 그대로 비쳤고, 작성창만 흰
          카드로 떠 보였다. One 은 workspace 전체가 흰 면이라 대화가 한 장의 면 위에 앉는다.
          같은 뜻의 토큰(--paper)을 쓴다 — 다크 테마에서도 함께 따라간다. */}
      <div
        className="task-cockpit-main"
        style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0, minHeight: 0, overflow: "hidden", boxSizing: "border-box", background: "var(--paper)",
          ["--chat-column-width" as string]: `${WORK_COMPOSER_WIDTH_PX}px` }}
      >
      <header
        className={`task-cockpit-header${embedded ? "" : " titlebar-drag"}`}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "0 12px",
          borderBottom: "var(--hairline)",
          background: "var(--paper)",
          minHeight: 47,
          height: 47,
        }}
      >
        <button
          type="button"
          className="project-detail-back titlebar-nodrag"
          data-work-dashboard-return="task-header"
          onClick={() => router.push("/workspace")}
          aria-label={locale === "ko" ? "홈으로 돌아가기" : "Back to Home"}
          // The label is hidden in this header (icon only, beside the Files panel's folder icon), so say on hover where it goes.
          title={locale === "ko" ? "홈으로 돌아가기" : "Back to Home"}
        >
          <IconFolder size={16} />
          <span>{project?.name || (locale === "ko" ? "대시보드" : "Dashboard")}</span>
        </button>
        <div className="task-cockpit-title" style={{ flex: 1, minWidth: 0 }}>
          {project && (
            <div
              className="task-cockpit-project-eyebrow"
              style={{
                fontSize: 10,
                color: "var(--muted-deep)",
                fontFamily: "var(--font-mono)",
                textTransform: "uppercase",
                letterSpacing: 0.6,
              }}
            >
              {/* */}
              <span style={{ color: "var(--accent)", fontWeight: 600 }}>{project.name}</span>
            </div>
          )}
          {editingTitle ? (
            <input
              autoFocus
              aria-label={locale === "ko" ? "작업 제목" : "Task title"}
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={() => void saveTitle()}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "Enter") void saveTitle();
                if (e.key === "Escape") {
                  setTitleDraft(chat.title);
                  setEditingTitle(false);
                }
              }}
              className="titlebar-nodrag"
              style={{
                width: "100%",
                fontSize: 13.5,
                fontWeight: 600,
                fontFamily: "var(--font-head)",
                border: "1px solid var(--paper-edge)",
                borderRadius: 6,
                padding: "2px 6px",
                background: "var(--paper-2)",
              }}
            />
          ) : (
            <div
              onDoubleClick={() => setEditingTitle(true)}
              className="titlebar-nodrag"
              style={{
                fontFamily: "var(--font-head)",
                fontSize: 13.5,
                fontWeight: 600,
                color: "var(--ink)",
                cursor: "text",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
              title={t("chat.rename_hint")}
            >
              {taskTitleForDisplay(chat.title, locale === "ko")}
            </div>
          )}
        </div>
        <div className="task-cockpit-header-actions titlebar-nodrag" role="group" aria-label={locale === "ko" ? "작업 보기" : "Task views"}>
        <button
          onClick={() => (networkOpen ? closeRightPanel() : setNetworkOpenPersisted(true))}
          className="task-cockpit-header-action"
          data-tour-id="workspace.workflow-toggle"
          aria-label={t("chat.network_panel")}
          title={t("chat.network_panel")}
          data-active={networkOpen ? "true" : "false"}
        >
          <IconNetwork size={16} />
        </button>
        <button
          onClick={() => (workspaceOpen ? closeRightPanel() : setWorkspaceOpenPersisted(true))}
          className="task-cockpit-header-action"
          data-right-panel-trigger="file"
          aria-label={t("chat.workspace_panel")}
          title={t("chat.workspace_panel")}
          data-active={workspaceOpen ? "true" : "false"}
        >
          <IconFolder size={16} />
        </button>
        <button
          onClick={() => (rightPanelOpen && rightPanelTab === "panel" ? closeRightPanel() : openPanelTab("panel"))}
          className="task-cockpit-header-action"
          data-right-panel-trigger="panel"
          aria-label={hasViewablePanelContent
            ? (locale === "ko" ? "뷰어 패널" : "Viewer panel")
            : (locale === "ko" ? "아직 열 결과가 없습니다" : "No result to view yet")}
          title={hasViewablePanelContent
            ? (locale === "ko" ? "뷰어 패널" : "Viewer panel")
            : (locale === "ko" ? "아직 열 결과가 없습니다" : "No result to view yet")}
          data-active={rightPanelOpen && rightPanelTab === "panel" ? "true" : "false"}
          data-has-content={hasViewablePanelContent ? "true" : "false"}
          disabled={!hasViewablePanelContent}
        >
          <IconPanelRight size={16} />
        </button>
        {isPersonalAgentRoom(chat) && <span data-pane-keep="true" style={{ display: "contents" }}><PersonalAgentRoomMenu chatId={chat.id} locale={locale === "ko" ? "ko" : "en"}
          className="task-cockpit-header-action"
          onReleased={() => {
            // The room is ordinary now: read Main's chat again so the composer comes back.
            const api = ipc();
            void api?.chats?.get(chat.id).then((next) => { if (next && next.id === chat.id) setChat(next); else setChat({ ...chat, supervisedByPersonalAgent: undefined }); })
              .catch(() => setChat({ ...chat, supervisedByPersonalAgent: undefined }));
          }} /></span>}
        <button
          onClick={() => void removeChat()}
          className="task-cockpit-header-action task-cockpit-header-danger"
          aria-label={locale === "ko" ? "작업 삭제" : "Delete task"}
          title={locale === "ko" ? "작업 삭제" : "Delete task"}
        >
          <IconTrash size={16} />
        </button>
        </div>
      </header>

      {/* ★상단 알림도 아래 배너와 같은 여백을 쓴다(2026-09-04 오너 제보).
          이 배너만 감싸는 것이 없어 창 양끝에 그대로 붙었고, 바로 아래 배너는
          margin 0 16px 라 두 줄이 서로 어긋나 보였다. */}
      <div style={{ margin: "0 16px" }}>
        <KeyStatusBanner mode="banner" compact relevantRuntime={
          observedRun && activeRuntime && observedRunDiffersFromRequest(observedRun, activeRuntime)
            ? { kind: observedRun.kind as RuntimeStatus["kind"], backend: (observedRun.backend ?? undefined) as RuntimeStatus["backend"] }
            : fallbackRuntime ?? activeRuntime} />
      </div>

      <div style={{ margin: "0 16px" }}>
        <OneSuggestionReviewHandoffBanner surface="work" locale={locale} />
      </div>

      {/* ContinuityReceipt(복원 배너) — 실제로 알 수 있는 사실만: 마지막 작업 폴더가 로컬에서
          복원됐다는 점. 기기 간 클라우드 동기화는 백엔드 미확인이라 단정하지 않는다.
          복원할 폴더가 없으면 렌더하지 않는다. */}
      {recap && (
        <div
          role="status"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            margin: "8px 16px 0",
            padding: "7px 11px",
            borderRadius: 8,
            border: "1px solid var(--accent-soft)",
            background: "var(--fill-1)",
            color: "var(--muted-deep)",
            fontSize: 11.5,
            lineHeight: 1.4,
            minWidth: 0,
          }}
        >
          <IconSparkles size={13} style={{ color: "var(--accent)", flexShrink: 0 }} />
          <span style={{ flexShrink: 0, color: "var(--ink-soft)", fontWeight: 700 }}>
            {t("chat.recap.label")}
          </span>
          <span
            style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--ink-soft)" }}
            title={recap.summary}
          >
            {recap.summary}
          </span>
          <button
            onClick={() => setRecap(null)}
            title={locale === "ko" ? "배너 닫기" : "Dismiss"}
            style={{
              marginLeft: "auto",
              flexShrink: 0,
              width: 24,
              height: 24,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              border: "none",
              background: "transparent",
              color: "var(--muted-deep)",
              borderRadius: 6,
              cursor: "pointer",
            }}
          >
            <IconClose size={12} />
          </button>
        </div>
      )}

      {pendingHubApprovals.filter((row) => !dismissedHubApprovals.has(row.serverId)).map((row) => (
        <InactiveToolNotice key={row.serverId} name={row.slug} locale={locale}
          command={[row.command, ...row.args].filter(Boolean).join(" ")} envKeys={row.envKeys}
          onEnable={() => {
            const approvalApi = ipc();
            if (!approvalApi) return;
            void approvalApi.mcpTools.setEnabled(row.serverId, true).then(() => {
              setPendingHubApprovals((rows) => rows.filter((r) => r.serverId !== row.serverId));
              void approvalApi.mcpTools.listInstalled().then(setInstalledPlugins).catch(() => undefined);
            }).catch(() => undefined);
          }}
          onDismiss={() => setDismissedHubApprovals((prev) => new Set(prev).add(row.serverId))}
        />
      ))}

      <div data-tour-id="workspace.chat" style={{ minHeight: 0, minWidth: 0, width: "100%", flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <SecondOpinionContext.Provider value={secondOpinion}>
        <ChatStream
          artifactChatId={chatId || undefined}
          onUiFollowup={handleUiFollowup}
          messages={visibleMessages}
          onReply={handleMessageReply}
          onInspectWorker={inspectWorkerPanel}
          agentName="Agentlas"
          agentId={displayAgent && displayAgent.id === chat.agentId ? displayAgent.id : undefined}
          agentTone={displayAgent?.tone ?? "blue"}
          emptyDirectory={chatEmptyDirectory}
          onOpenArtifact={handleOpenArtifact}
          onOpenMedia={handleOpenMedia}
          onOpenLinkedFile={openLinkedFile}
          onOpenChatFile={openChatFile}
          onOpenWorkflow={handleOpenWorkflow}
          onOpenMultimodalSetup={handleOpenMultimodalSetup}
          interactionBusy={busy}
          stopRequested={cancelPending}
          mediaBasePaths={mediaBasePaths}
          workspaceRoot={chatWorkFolder ?? defaultRunFolder ?? undefined}
          turnFilesByMessage={turnFileLedger.byMessage}
          focusMessageId={requestedFocusMessageId}
          older={olderControl}
        />
        </SecondOpinionContext.Provider>
      </div>
      {/* 실행 전 API 키 요청 바텀 시트 — 값은 vault(env.set)로만, IPC는 완료 신호만 */}
      {keyRequestSheet && (
        <McpKeyRequestSheet
          chatId={chat?.id ?? null}
          request={keyRequestSheet}
          onResolved={() => setKeyRequestSheet(null)}
        />
      )}
      {/* 에이전트 질문 바텀 시트 — 인라인 카드 대신 여기 모아 전부 답하고 1회 전송 */}
      {pendingQuestionSheet && !pendingQuestionSheet.closed && (
        <QuestionCardHost
          source="chat-fence"
          chatId={chat?.id ?? null}
          questions={pendingQuestionSheet.questions}
          initialReply={pendingQuestionSheet.initialReply}
          onRetryCommitted={pendingQuestionSheet.continuationRunId ? () => { void resumeCommittedQuestion(); } : undefined}
          busy={busy || questionCommitPending}
          autoDelivering={Boolean(pendingQuestionSheet.initialReply?.trim() && pendingQuestionSheet.autoResume !== false)}
          onConfirm={(reply, perQuestion) =>
            answerQuestionBatch(
              pendingQuestionSheet.messageId,
              pendingQuestionSheet.sourceMessageId,
              reply,
              perQuestion,
              pendingQuestionSheet.questions.map((item) => item.question).join(" / "),
            )
          }
          onDismiss={() => {
            closeQuestionCard(chat?.id, pendingQuestionSheet.cardKey, pendingQuestionSheet.questions.length);
            // Closing says what it was: no answer was sent and no run was stopped; the next message below continues the conversation.
            setSessionNotice(locale === "ko"
              ? "질문을 답하지 않고 닫았습니다. 에이전트에게 아무것도 보내지 않았고 실행도 멈추지 않았습니다. 아래 입력창에 메시지를 보내면 이어집니다."
              : "You closed the question without answering. Nothing was sent to the agent and no run was stopped. Send a message below to continue.");
          }}
          block={pendingQuestionSheet.block}
          onResend={(text) => {
            // 답을 새 메시지로 — 옛 질문은 접고, 작성창과 같은 전송 경로로 보낸다. 실행이 도는 중이면 그 경로가
            // Main 의 지시 대기열에 저장해 두고 실행이 정리되는 대로 보낸다(이 화면의 상태에 맡겨 두지 않는다:
            // 예전에는 화면을 떠나거나 다시 그리면 그 답이 사라졌다).
            closeQuestionCard(chat?.id, pendingQuestionSheet.cardKey, pendingQuestionSheet.questions.length);
            submitOrQueue(text);
          }}
        />
      )}
      {/* Codex식: 이 대화가 폴더(프로젝트)에서 작업하는지 / 전역 대화인지 선택 */}
      {!project && <div
        data-chat-folder-row="true"
        style={{
          width: "min(calc(100% - 32px), 740px)",
          margin: "0 auto",
          // a chip 18px right of the Goal bar). Below it, the same 6px gap the stacked boxes keep.
          padding: "6px 0",
          display: "flex",
          alignItems: "center",
          gap: 8,
          boxSizing: "border-box",
        }}
      >
        <ProjectFolderBar
          chatId={chatId || null}
          reloadToken={folderReload}
          onOpenPanel={() => setWorkspaceOpenPersisted(true)}
          onChanged={(f) => {
            if (f) setWorkspaceOpenPersisted(true);
          }}
        />
      </div>}
      {/* Everything stacked on the composer shares its width and side margins (owner 2026-10-04: "챗창과 그 위 박스들
          좌우 간격 동일하게") — the same box as the folder row above and the composer's own footer padding. */}
      <div data-work-composer-stack="true" style={{
        width: `min(calc(100% - 32px), ${WORK_COMPOSER_WIDTH_PX}px)`, margin: "0 auto", display: "flex",
        flexDirection: "column", alignItems: "stretch", ["--one-composer-width" as string]: `${WORK_COMPOSER_WIDTH_PX}px`,
      }}>
      {/* */}
      <CappedDecisionBox><ToolApprovalInline chatId={chat?.id ?? null} compact chip composerWidth={WORK_COMPOSER_WIDTH_PX} composerInset={WORK_COMPOSER_INSET_PX} /></CappedDecisionBox>
      <AutomationMonitorStrip key={chatId} chatId={chatId || null} locale={locale} />
      {/* One Goal surface (owner 2026-10-04 "골 하나만 해라"): with a Goal, the bar above the conversation holds the
          objective, its controls and next check, and folds the continuity detail; nothing is attached to the composer. */}
      {chat?.goalId
        ? <ComposerGoalBar key={JSON.stringify([chat.id, chat.goalId])} placement="top" label={goalContext?.objective} criteria={goalContext?.acceptanceCriteria}
            plan={goalPlanOf(goalContext)} runStatus={goalContext?.runStatus} pauseReason={goalContext?.pauseReason}
            blockedReason={goalContext?.blockedReason} goalStatusStale={goalContextStale || chat.goalId === "pending"}
            onResume={() => handleResumeGoal()} onPause={handlePauseGoal} onEdit={handleEditGoal} chatId={chat.id}
            onEndGoal={handleToggleGoal} nextWake={goalNextWakeOf(goalContext)}
            details={<ContinuityStatus chatId={chatId || null} locale={locale === "ko" ? "ko" : "en"} embedded />} />
        : <ContinuityStatus chatId={chatId || null} locale={locale === "ko" ? "ko" : "en"} />}
      {latestWorkActivityMessage?.failure && latestWorkActivityMessage.failure.code !== "cancelled" && !isOwnerRemedy(latestWorkActivityMessage.failure.code) && (
        <DefectReportButton key={latestWorkActivityMessage.runId ?? latestWorkActivityMessage.id}
          locale={locale === "ko" ? "ko" : "en"} draft={{
            chatId, runId: latestWorkActivityMessage.runId ?? latestWorkActivityMessage.recoveryForRunId ?? latestWorkActivityMessage.id,
            failureCode: latestWorkActivityMessage.failure.code, category: "other",
            title: `[Work] ${latestWorkActivityMessage.failure.code}`,
            summary: latestWorkActivityMessage.failure.message || "The Work run ended with a failure.",
            steps: ["Start a Work request", "The run returned the displayed failure"],
          }} />
      )}
      </div>
      {surfaceConflict && surfaceConflict.surfaceId === surface?.id && (
        <div role="alert" data-artifact-state-conflict="true" style={{ padding: "8px 12px", fontSize: 12, background: "var(--paper-2)", borderTop: "var(--hairline)" }}>
          <p>{locale === "ko" ? "화면이 바뀌어 입력을 저장하지 못했습니다. 내 입력을 다시 적용하거나 최신 저장 상태를 불러오세요." : "This surface changed. Reapply your edit or load the latest saved state."}</p>
          <button type="button" className="btn" onClick={() => handleSurfaceStatePatch(surfaceConflict.latest, surfaceConflict.patch)}>{locale === "ko" ? "내 입력 다시 적용" : "Reapply my edit"}</button>{" "}
          <button type="button" className="btn" onClick={() => { setSurface(surfaceConflict.latest); setSurfaceConflict(null); }}>{locale === "ko" ? "최신 상태 불러오기" : "Load latest state"}</button>
        </div>
      )}
      {sessionNotice && (
        <div
          role="status"
          data-chat-session-notice="true"
          style={{
            width: "min(calc(100% - 32px), 740px)", margin: "7px auto 0", padding: "7px 10px", borderRadius: 8,
            boxSizing: "border-box",
            border: "1px solid color-mix(in srgb, var(--green-deep) 24%, var(--paper-edge))",
            background: "color-mix(in srgb, var(--green-deep) 7%, var(--paper))",
            color: "var(--ink-soft)", fontSize: 11.5, lineHeight: 1.4,
          }}
        >
          {sessionNotice}
        </div>
      )}
      {pendingQuestionSheet?.closed && pendingQuestionSheet.block === "none" && (
        <div style={{ width: "min(calc(100% - 32px), 740px)", margin: "7px auto 0", padding: "7px 10px", borderRadius: 8, boxSizing: "border-box", border: "var(--hairline)", background: "var(--paper-2)", color: "var(--ink-soft)" }}>
          <ClosedQuestionLine count={closedQuestionCards.find((item) => item.key === pendingQuestionSheet.cardKey)?.count ?? pendingQuestionSheet.questions.length}
            onReopen={() => { reopenQuestionCard(chat?.id, pendingQuestionSheet.cardKey); setSessionNotice(null); }} />
        </div>
      )}
      {visibleWorkStartRecovery && (
        <details data-work-start-recovery="true" style={{ width: "min(calc(100% - 32px), 740px)", margin: "7px auto 0", padding: "8px 10px", borderRadius: 8, boxSizing: "border-box", border: "var(--hairline)", background: "var(--paper-2)", color: "var(--ink-soft)", fontSize: 12 }}>
          <summary>{locale === "ko" ? "시작 요청 원문 확인" : "Review original start request"}</summary>
          <p>{locale === "ko" ? "실행 여부를 대화에서 확인한 뒤 원문을 사용해 주세요." : "Check the conversation for the run outcome before using this text."}</p>
          {!workStartRecovery.state || workStartRecovery.state.phase === "loading" ? (
            <p role="status">{locale === "ko" ? "원문 확인 중…" : "Checking the original text…"}</p>
          ) : workStartRecovery.state.phase === "unavailable" ? (
            <p role="status">{locale === "ko" ? "원문을 확인하지 못했습니다." : "The original text could not be checked."}{" "}
              <button type="button" className="btn" onClick={workStartRecovery.retry}>{locale === "ko" ? "다시 확인" : "Check again"}</button>
            </p>
          ) : (
            <>
              <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: 200, overflowY: "auto", font: "inherit" }}>{workStartRecovery.state.prompt}</pre>
              {workStartRecovery.state.hasAttachments && <p>{locale === "ko" ? "첨부는 입력창에 자동 복원되지 않습니다." : "Attachments are not restored to the composer automatically."}</p>}
              <p>{locale === "ko" ? "다시 보낼 때 모델과 설정도 확인해 주세요." : "Check the model and settings if you send it again."}</p>
            </>
          )}
        </details>
      )}
      {goalContext?.automationOwnershipReviewRequired && goalContext.runStatus === "running" && !goalResumeReview && (
        <div style={{ width: "min(calc(100% - 32px), 740px)", margin: "7px auto 0" }}>
          <button type="button" className="btn" data-goal-automation-review-entry="true"
            disabled={busy || goalContextStale || !goalContext.version} onClick={() => handleResumeGoal()}>
            {locale === "ko" ? "자동화 연결 확인" : "Review automation connection"}
          </button>
        </div>
      )}
      {goalResumeReview && (
        <div
          role="region"
          data-goal-review={goalResumeReview.blocker ?? "ready"}
          aria-label={locale === "ko" ? "멈춘 작업 이어가기" : "Continue interrupted work"}
          style={{
            width: "min(calc(100% - 32px), 740px)", margin: "7px auto 0", padding: "8px 10px", borderRadius: 8,
            boxSizing: "border-box", border: "var(--hairline)", background: "var(--paper-2)",
            color: "var(--ink-soft)", fontSize: 12, lineHeight: 1.45, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap",
          }}
        >
          <span style={{ flex: "1 1 260px" }}>{goalResumeReview.blocker === "running"
            ? (locale === "ko" ? "아직 끝나지 않은 작업이 있어요. 끝나면 다시 눌러 주세요." : "A task is still finishing. Try again once it is done.")
            : goalResumeReview.blocker === "automation_setup"
              ? goalResumeReview.automationSetup?.reason === "runtime"
                ? (locale === "ko" ? "자동화가 사용할 모델을 선택해 저장한 뒤 다시 연결을 확인해 주세요." : "Choose and save the automation's model, then return to review its connection.")
                : (locale === "ko" ? "자동화가 실행할 허브 버전과 설정을 저장한 뒤 다시 연결을 확인해 주세요." : "Save the automation's 허브 version and settings, then return to review its connection.")
            : goalResumeReview.blocker
              ? (locale === "ko" ? "이 목표는 여기서 안전하게 이어갈 수 없어요. 목표는 멈춘 채로 둡니다." : "This goal cannot be continued safely here. The goal stays paused.")
              : (locale === "ko" ? "이 Goal과 함께 재개하고 멈출 자동화를 확인해 주세요." : "Confirm the automation that will resume and stop with this Goal.")}</span>
          {goalResumeReview.automationOwnership && <div style={{ flexBasis: "100%", minWidth: 0, overflowWrap: "anywhere" }} data-goal-automation-owner-review={goalResumeReview.automationOwnership.automationId}>
            <p>{locale === "ko" ? `‘${goalResumeReview.automationOwnership.title}’ 자동화를 이 Goal에 연결합니다. Goal을 멈추면 이 자동화의 실행도 멈춥니다.`
              : `Connect “${goalResumeReview.automationOwnership.title}” to this Goal. Stopping the Goal will also stop this automation's execution.`}</p>
            <small>{goalResumeReview.automationOwnership.automationId} · {new Date(goalResumeReview.automationOwnership.automationCreatedAt).toLocaleString(locale)}</small>
          </div>}
          <button type="button" className="btn" onClick={() => setGoalResumeReview(null)}>
            {goalResumeReview.blocker ? (locale === "ko" ? "닫기" : "Close") : (locale === "ko" ? "나중에" : "Not now")}
          </button>
          {goalResumeReview.blocker === "automation_setup" && goalResumeReview.automationSetup && (
            <button type="button" className="btn" data-goal-automation-setup="true"
              onClick={() => router.push(goalResumeReview.automationSetup!.reason === "runtime"
                ? `/automation/new?id=${encodeURIComponent(goalResumeReview.automationSetup!.automationId)}#execution-ai`
                : `/automation/flow?id=${encodeURIComponent(goalResumeReview.automationSetup!.automationId)}`)}>
              {locale === "ko" ? "자동화 설정 열기" : "Open automation settings"}
            </button>
          )}
          {!goalResumeReview.blocker && (
            <button type="button" className="btn btn-primary" data-goal-review-primary="true"
              onClick={() => handleResumeGoal(confirmGoalResumeReview(goalResumeReview))}>
              {goalResumeReview.automationOwnership ? (locale === "ko" ? "연결 확인 후 이어가기" : "Confirm connection and continue")
                : locale === "ko" ? "이어가기" : "Continue"}
            </button>
          )}
        </div>
      )}
      <div ref={inputWrapRef} data-tour-id="workspace.input" style={{ flexShrink: 0, minWidth: 0 }}>
        {isPersonalAgentRoom(chat) ? (
          <PersonalAgentRoomNotice locale={locale === "ko" ? "ko" : "en"} width={`min(calc(100% - 32px), ${WORK_COMPOSER_WIDTH_PX}px)`}
            onOpenPersonalAgent={() => router.push(PERSONAL_AGENT_HREF)} />
        ) : <>
        <MessageReplyPreview reply={messageReply} locale={locale} onDismiss={() => setMessageReply(null)} />
        {selectionSendWaiting && <p role="status" style={{ maxWidth: WORK_COMPOSER_WIDTH_PX, margin: "6px auto", color: "var(--ink-soft)", fontSize: 12 }}>
          {locale === "ko" ? "모델 선택을 확인하는 중이에요. 확인되면 바로 보냅니다."
            : "Checking the model selection. It sends as soon as that is confirmed."}
        </p>}
        <PendingPromisesStrip chatId={chat.id} />
        <WaitingRetryStop chatId={chat.id} locale={locale === "ko" ? "ko" : "en"} live={busy} maxWidth={WORK_COMPOSER_WIDTH_PX}
          onWithdrawn={(words) => setComposerPrefill((current) => [current ?? "", ...words].filter((text) => text.trim()).join("\n"))} />
        <ChatInput
          firstPhotoMessage={startPrompt && typeof startPrompt !== "string" && agent && chat.id === chatId && !messages.length ? startPrompt : null}
          commandRuntimeKind={chat.runtimeSelection?.kind}
          statusModel={chat.runtimeSelection?.model}
          onOpenModel={modelPicker?.open}
          runtimeControls={<OneRuntimeChips modelPickerRef={setModelPicker} key={chat.id} chatId={chat.id} locale={locale === "ko" ? "ko" : "en"} disabled={!agent || cancelPending} running={busy} onObservedRun={setObservedRun} onSelectionConfirmed={(updated) => {
            if (isCurrentChat() && updated.id === chatId) setChat(current => isCurrentChat() && updated.id === chatId ? updated : current);
          }} />}
          onSend={handleChatInputSend}
          canSubmit={() => {
            const current = routingContextRef.current.chat;
            return current?.id === chat.id && !chatSelectionSendBlocked(current.id, current.runtimeSelection ?? null);
          }}
          disabledReason={!agent && allAgents.length > 0 ? (locale === "ko"
            ? "이 대화의 에이전트가 더 이상 설치되어 있지 않아요. 에이전트를 다시 설치하거나 새 대화를 시작해 주세요."
            : "This conversation's agent is no longer installed. Reinstall it or start a new conversation.") : null}
          onHeldSubmit={(again) => {
            // A model pick still on its way to Main does not grey Send or refuse the press: the send waits for it (at most a few seconds) and goes.
            setSelectionSendWaiting(true);
            const stop = sendWhenChatSelectionSettles(chat.id, () => routingContextRef.current.chat?.runtimeSelection ?? null, () => { setSelectionSendWaiting(false); again(); });
            return () => { stop(); setSelectionSendWaiting(false); };
          }}
          queuedCount={queuedSteers.length}
          prefillText={composerPrefill} appendDraftRequest={browserDraftRequest}
          activeChatId={chat.id}
          copyAnswer={copyAnswer}
          onRename={renameFromComposer}
          onResumeChat={!canArchive ? undefined : externalChatId !== undefined ? onResumeChat
            : id => router.push(`/workspace/task?id=${encodeURIComponent(id)}`)}
          onArchive={canArchive ? archiveFromComposer : undefined}
          onSessionAction={handleSessionAction}
          onRecommendPreview={handleRecommendPreview}
          onRecommendExecute={handleRecommendExecute}
          onStop={stop}
          stopRequested={cancelPending}
          activeAgentId={agent?.id ?? chat.agentId ?? null}
          busy={busy}
          disabled={!agent}
          context={chatInputContext}
          placeholder={locale === "ko" ? "원하는 결과를 설명하세요" : "Describe the result you want"}
          projectOrchestration={Boolean(project)}
          activeProjectId={project?.id ?? chat.projectId ?? null}
          tokensUsage={chatInputTokensUsage}
          showModeToggles={chat.kind !== "division"}
          continuousMode={chat.continuousMode === true}
          swarmMode={chat.swarmMode === true}
          goalActive={Boolean(chat.goalId)}
          goalPending={chat.goalId === "pending"}
          onToggleGoal={handleToggleGoal}
          progressLabel={goalContext?.objective}
          goalCriteria={goalContext?.acceptanceCriteria}
          goalPlan={goalPlanOf(goalContext)}
          goalRunStatus={goalContext?.runStatus}
          goalPauseReason={goalContext?.pauseReason}
          goalBlockedReason={goalContext?.blockedReason}
          goalStatusStale={goalContextStale}
          onResumeGoal={handleChatInputResumeGoal}
          onPauseGoal={handlePauseGoal}
          onEditGoal={handleEditGoal}
          goalBarPlacement="none"
          onToggleContinuous={handleToggleContinuous}
          onToggleSwarm={handleToggleSwarm}
        />
        </>}
      </div>
      </div>
      <TaskSidePanel
        key={chatId || "new-task"}
        items={workActivity.artifacts}
        onRequestOpen={() => openPanelTab("panel")}
        activity={workActivity}
        locale={locale === "ko" ? "ko" : "en"}
        visible={rightPanelOpen}
        workerSelection={workerSelection}
        workerRun={workerRun}
        onCloseWorker={() => setWorkerSelection(null)}
        onClose={closeRightPanel}
        width={rightPanelWidth}
        onResize={resizeRightPanel}
        onRequestReadableWidth={requestReadableRightPanelWidth}
        onRestorePreferredWidth={restorePreferredRightPanelWidth}
        minWidth={RIGHT_PANEL_MIN_WIDTH}
        maxWidth={clampRightPanelWidth(RIGHT_PANEL_MAX_WIDTH)}
        defaultWidth={RIGHT_PANEL_DEFAULT_WIDTH}
        onBrowserAnnotation={receipt => {
                  if (receipt.selection.taskScopeId !== chat.id) return false;
                  setBrowserDraftRequest({ id: receipt.annotationId, chatId: chat.id, text: browserAnnotationDraftText(receipt, locale === "ko" ? "ko" : "en") });
                  return true;
                }}
                screenChatId={chat.id}
        browserScopeKey={chatId || undefined}
        environment={project ? { name: project.name, folder: project.folderPath ?? null } : null}
        files={turnFileLedger.chat}
        onOpenFile={(file) => openLinkedFile(linkedFileOfTurnFile(file))}
        resultOpenRequest={resultOpenRequest}
        browserHistoryUrl={workBrowserHistoryUrl}
        browserPreviewUrl={mediaPreview?.viewerKind === "browser" ? mediaPreview.browserUrl : undefined}
        result={(
          <WorkRailResult
            artifact={artifact}
            surface={liveWorkbenchSurface}
            preview={mediaPreview}
            locale={locale === "ko" ? "ko" : "en"}
            onSurfaceAction={handleSurfaceAction}
            onSurfaceStatePatch={handleSurfaceStatePatch}
            onClose={closeRightPanel}
            onOpenExternal={openWorkRailExternal}
            onCaptureExternal={captureWorkRailExternal}
            onSelectExternalWindow={selectExternalWindow}
            externalCaptureState={externalCaptureState}
          />
        )}
        resultKey={workRailResultKey}
        appPreview={workAppPreview}
      />
    </div>
  );
}
