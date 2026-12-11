"use client";
import { writeAppUiPreference, subscribeAppUiPreference } from "@/lib/app-ui-preferences";
import { MessageActions, MessageReplyPreview } from "../MessageActions";
import { WaitingRetryStop } from "../WaitingRetryStop";
import { composeMessageReply, displayMessageReply, type MessageReply } from "@/lib/message-reply";

import { hasInlineVisualBlock } from "@/lib/visual-html";
import { LinkedLocalFiles } from "@/components/LinkedLocalFiles";
import { browserAnnotationDraftText } from "@shared/browser-annotation";
import { runtimeMatchesSelection, sameRuntimeIdentity, selectionForRuntime } from "@shared/runtime-selection";
import { createOneScrollFollow, oneRunReceiptIsTerminalForThread } from "@/lib/one-scroll-follow";
import { subscribeOrderedRunEvents } from "@/lib/ordered-run-events";
import { createFrameBatcher, isLiveStreamTick, type FrameBatcher } from "@/lib/frame-coalescer";
import { createKeyedThrottle, stableTurnIds } from "@/lib/store-change-policy";
import { needsProjectionRefresh, PROJECTION_DIRTY_ENTITIES } from "@/lib/one-projection-refresh";
import { mergeAutomationHostNotices, mergeOwnerDecisionRows, mergeRoomWorkRows } from "@/lib/chat-host-notice-refresh";
import { readOneChatHistory, readOneChatHistoryPage, mergeOneChatHistory, oneChatHistoryCursor } from "@/lib/one-chat-history";
import { OneComposerInput, type OneComposerInputHandle } from "./OneComposerInput";
import { oneHistoryWindowStart, revealOneHistoryPage } from "@/lib/one-history-window";
import { createCoalescedRefresh } from "@/lib/one-refresh-coordinator";
import { ChatContinuationProjector } from "@/lib/chat-continuations";
import { readOneFollowupOutbox, saveOneFollowupIntent, removeOneFollowupIntent, pauseOneFollowupOutbox, pauseOneFollowupIntent, resumeOneFollowupIntent, waitForOneFollowupDelivery, bindOneFollowupCapture, releaseOneFollowupCapture, followupReceiptCanRetire, observeOneFollowupIntent, type OneFollowupIntent } from "@/lib/one-followup-outbox";
import { followupRequestJson } from "@shared/followup-custody";
import { oneRecoveryStopWaitsForChange } from "@shared/one-auto-recovery";
import { ONE_PREFLIGHT_STEER_REQUEST_KEYS, normalizeOnePreflightSteerRequest } from "@shared/one-preflight-steers";
import { firstSendEchoed, firstSendRowId, firstSendsToDraw, firstSendWaitLine, firstSendWentLive, moveFirstSendToChat, patchFirstSend, readFirstSends, removeFirstSend, resumeFirstSends, saveFirstSend, takeBackWaitingFirstSend, type FirstSendEntry, type FirstSendHold } from "@/lib/one-first-send-outbox";

import { AutomationMonitorStrip } from "../AutomationMonitorStrip";
import { ContinuityStatus } from "../ContinuityStatus";
import { ComposerDecisionSlot } from "../ComposerDecisionPortal";
import { mergeGoalResults, type GoalResultPresentation } from "../../../shared/goal-result";
import { GoalResultReport } from "../GoalResultReport";
import type { ChatHostNotice, InvocationAdmissionReceipt, InvocationSteerRecovery, McpInvocationRequest } from "../../../shared/types";
import { agiActionNoticeLine, isHousekeepingHostNotice, normalizeChatHostNotice } from "../../../shared/chat-host-notice";
import { endsWithQuietMarker, stripAgentControlMarkers } from "../../../shared/agent-control-markers";
import { HostContinuationNotice } from "../HostContinuationNotice";
import { AutomationLiveRows, AutomationReportSummary } from "../automation/AutomationChatActivity";
import { OneGoalControls, type OneGoalRetryBinding } from "./OneGoalControls";

import { useRouter, useSearchParams } from "next/navigation";
import { admissionRefusalDisplayCode, failureCode, failureMessage, goalAdmissionControlFailure, goalAdmissionControlFailureForCode, ipcErrorCode, isChatBusyFailure } from "@/lib/invocation-failure";
import {
  type CSSProperties,
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { flushSync } from "react-dom";
import { bindAgentScreenScope } from "@/lib/agent-screen-scope";
import { Markdown, StreamingMarkdown, type LinkedFileArtifact } from "@/components/Markdown";
import { hasIntellectUiFence, IntellectUiActions } from "@/lib/intellect-ui-actions";
import { InlineUiInstances, useInlineUiInstances, inlineUiForReply } from "@/components/UiInstances";
import { AnswerCardsForTurns } from "@/components/AnswerCards";
import { mapInlineVisualProse } from "@shared/inline-visual";
import { ClosedQuestionLine, QuestionCardHost } from "@/components/decision/QuestionCardHost";
import { useQuestionCards } from "@/components/decision/useQuestionCards";
import { closeQuestionCard, reopenQuestionCard } from "@/lib/question-cards";
import { DecisionApprovalCard } from "@/components/decision/DecisionApprovalCard";
import {
  ASK_ACTION_COPY,
  askActionBarState,
  askResendMessage,
  askSkipReply,
  composeAskAnswer,
  questionOutrunByNewerUserMessage,
  type AskActionBlock,
} from "@shared/ask-action-bar";
import { OneDocumentCard } from "@/components/one/OneDocumentCard";
import { runtimeModelDisplayLabel } from "@/components/dashboard/RuntimeModelPicker";
import { assertOneExplicitEffort, chipRuntimeFor, composerModelLabel, readOrchestratorPoolPick, useRunningComposerModel } from "@/lib/one-runtime-chip";
import { chatSelectionSendBlocked, sendWhenChatSelectionSettles } from "@/lib/chat-selection-send-guard";
import { beginChatSelection, useChatSelectionIntent, readChatSelectionIntent, invalidateChatSelectionIntent, reconcileChatSelectionIntent } from "@/lib/chat-selection-intent";
import { goalReceiptIsQueued, goalRuntimeRefusalNotice, isOvertakenSelectionCode } from "@/lib/goal-runtime-refusal";
import { readChatForRuntime } from "@/lib/chat-runtime-read";
import { useToolbarFit } from "@/lib/use-toolbar-fit";
import { readOneDocumentMark } from "@/lib/one-document-mark";
import { RoomPane } from "@/components/room/RoomPane";
import { LoadingEstimate } from "@/components/LoadingEstimate";
import { BrowserActionApprovalSheet } from "@/components/BrowserActionApprovalSheet";
import { AutomationStrategyApprovalSheet } from "@/components/automation/AutomationStrategyApprovalSheet";
import { UpdateBanner } from "@/components/UpdateBanner";
import { McpKeyRequestSheet } from "@/components/McpKeyRequestSheet";
import {
  IconArrowUp,
  IconAlertTriangle,
  IconBolt,
  IconLayers,
  IconChevronDown,
  IconCheck,
  IconClose,
  IconFileUp,
  IconFolder,
  IconCpu,
  IconPuzzle,
  IconMoreHorizontal,
  IconPanelRight,
  IconPlus,
  IconRoute,
  IconSearch,
  IconSettings,
  IconSidebar,
  IconShield,
  IconSparkles,
  IconUsers,
  IconChat,
  IconTrash,
} from "@/components/Icon";
import { confirmPopup, alertPopup } from "@/lib/popup";
import { grantForDroppedFile, grantForPastedAttachment, grantForPastedImage, ipc, ipcEvents } from "@/lib/ipc";
import { AnswerWebSources } from "../AnswerWebSources";
import { invalidateIpcCache } from "@/lib/ipc-cache";
import { fitImageUnder } from "@/lib/attachment-image-fit";
import { currentLocale, tFor, useT } from "@/lib/i18n";
import { visibleAgents } from "@/lib/agent-visibility";
import { loadViewData, readViewData, writeViewData } from "@/lib/view-data-cache";
import { onHubBookmarkChange } from "@/lib/hub-bookmark-events";
import { pickLocalized } from "@/lib/i18n";
import { extractQuestions } from "@/lib/ask-question";
import {
  detectOneTextLocale,
  type OneConversationLocale,
} from "@/lib/one-conversation-locale";
import { useDismissibleLayer } from "@/lib/use-dismissible-layer";
import { spentOrgSheetRequest } from "@/lib/one-org-sheet-request";
import type {
  Chat,
  ChatHistoryEntry,
  CommittedQuestionAnswer,
  FailureEventUi,
  InvocationRunReceipt,
  InstalledAgent,
  InstalledMcpServer,
  McpServerStatus,
  McpToolCatalogEntry,
  McpInvocationEvent,
  McpRunKeyRequest,
  MobileBridgeRuntimeStatus,
  OneBriefingSnapshot,
  OneMemoryMapSnapshot,
  OneMemoryState,
  OneMemoryUseOnceReceipt,
  OneMemoryUseOnceTarget,
  OneExperienceReuseState,
  OneImprovementProofReadState,
  OneImprovementReusedAssetV1,
  OneProfile,
  OneBriefingActionPacket,
  OneProactiveBriefing,
  OneSearchHitV1,
  OneSuggestionState,
  OneTeamMemberUnavailableReason,
  OneTeamPreflightProposal,
  OneTeamPreflightRef,
  OneValueClosureState,
  OneWeeklyReflectionSnapshotV1,
  PendingConfirmation,
  UpdaterState,
} from "@/lib/types";
import { isCallOnlyHubAgent } from "@shared/call-only-agent";
import type { OneOrgCollaborationStyle, OneOrgMember, OneOrgState, OneSeatSuggestion } from "@shared/one-org";
import { isOneTaskforceChat, type OneTaskforce } from "@shared/one-taskforces";
import type { ComputerHistoryState } from "@shared/computer-history";
import {
  type OneFeatureIntroBlockingStateCategory,
  type OneFeatureIntroResolution,
  type OneFeatureIntroState,
} from "@shared/one-feature-intro";
import type {
  OneActivationState,
} from "@shared/one-activation";
import { ONE_MEMORY_MAP_CONTRACT_VERSION } from "@shared/one-memory-map";
import type {
  OneSurfaceManifestV1,
  OneSurfaceSemanticAction,
} from "@shared/one-surface";
import { withoutRuntimeEnvelopes } from "@shared/one-customer-safe";
import { stripAgentControlBlocks, stripAgentIdentityBadges, stripAgentRoutingBanners } from "@shared/agent-control-blocks";
import { isInterruptedPartial, isLivePartialCommitBoundary } from "@shared/interrupted-partial";
import { classifyOneRequestIntent } from "@shared/one-request-intent";
import { narrowerOnePermission, ownerAnswerOnePermission } from "@shared/invocation-permission";
import {
  oneTeamPreflightAutoStartStep,
  oneTeamPreflightFailureCode,
  restoreOwnerDraft,
} from "@/lib/one-team-preflight-auto-start";
import { runtimeSelectionReceiptMatches } from "@shared/runtime-selection-receipt";
import { requestOneOperationalRecovery } from "@/lib/one-operational-recovery";
import { OneSubmitPreflightError, oneSubmitPreflightNotice, prepareOneTeamPreflightForSubmit, type OneSubmitTaskBinding } from "@/lib/one-submit-binding";
import { toolFailureCopy } from "@shared/tool-failure";
import { ownerFailureTitle } from "@shared/owner-failure-title";
import { useJudgedOneDecision } from "@/lib/one-decision-judged";
import { visibleDecisionReceipt } from "@/lib/one-decision-receipt";
import { mergeDurableChatCatchup } from "./durable-chat-catchup";
import { alwaysApprovedChatIds, grantAlwaysApproval, readChatAlwaysApproval, subscribeAlwaysApproved } from "@/lib/always-approved-chats";
import { useChatAlwaysApproval } from "@/lib/use-chat-always-approval";
import type { OneRecurrenceSelectionV1 } from "@shared/one-recurrence";
import { seatEventLine } from "@shared/one-seat-events";
import { parsePeerArrivals, peerArrivalLine } from "@shared/peer-envelope-marker";
import { readComposerDraft, removeComposerDraft, writeComposerDraft } from "@/lib/composer-draft-storage";
import { isMentionOpen, pickAgent, pickAgentIntoComposer, trailingMention } from "@/lib/composer-agent-pick";
import { chatStopAccepted, withdrawnWords } from "@/lib/chat-stop";
import { registerComposerControls } from "@/lib/composer-control-bus";
import { CHAT_SIGNAL_SAFETY_MS, watchChat } from "@/lib/chat-signal";
import { applySendRules } from "@/lib/chat-transcript-model";
import { useOwnerInputs } from "@/lib/owner-inputs";
import { decodeHandoffCard, handoffPlainLine } from "@shared/plural-handoff-card";
import { isReceiptRowId } from "@shared/receipt-card";
import { receiptRowLine } from "@/lib/receipt-card-model";
import { ReceiptRowCard } from "@/components/ReceiptCard";
import { PendingPromisesStrip } from "@/components/PendingPromisesStrip";
import { HandoffCard } from "@/components/PluralHandoffCards";
import { decodeMemoryRoomCard, memoryRoomPlainLine } from "@shared/memory-room-card";
import { MemoryRoomCard } from "@/components/MemoryRoomCard";
import { currentLocale as memoryRoomLocale } from "@/lib/i18n";
import { shouldPresentOneWeeklyReflection } from "@shared/one-weekly-reflection";
import {
  isOneTeamPreflightExpired,
  isOneTeamPreflightPendingStatus,
  isOneTeamPreflightTerminalStatus,
} from "@shared/one-team-preflight";
import {
  ONE_ATTACHMENT_LIMITS,
  type OneAttachmentPrepareItem,
  type OneAttachmentSafeItem,
  type PreparedOneAttachments,
} from "@shared/one-attachments";
import type { FsPathGrant, HubAgentBookmark, MarketplaceListing, OneSeatView, OrchestrationTarget, RuntimeSelection, RuntimeStatus } from "@shared/types";
import { ONE_BRIEFING_CONTRACT_VERSION, isOneProactiveBriefing } from "@shared/one-briefing";
import {
  isOneDecisionProductSafeRejectReply,
  isPendingConfirmationSnoozed,
  normalizeOneDecision,
  oneDecisionOwnerSelectableIndexes,
  oneDecisionQuestionCardIndexes,
  type OneDecisionField,
  type OneDecisionViewV1,
} from "@shared/one-decision";
import {
  chooseOneBriefing,
  formatTimestamp,
  getOneTaskProjection,
  listOneTaskProjections,
  ONE_INTRO_ACK_KEY,
  type OneTaskProjection,
} from "@/lib/one-task-adapter";
import { ProductModeMenu } from "./ProductModeMenu";
import { useChatConfirmations } from "@/lib/attention";
import { useLeadRoomMark } from "@/lib/lead-room-mark";
import { OneBottomSheet } from "./OneBottomSheet";
import { DescribeAutomation } from "@/components/automation/DescribeAutomation";
import { OneAdaptiveResult, type OneAgentDraftSeed } from "./OneAdaptiveResult";
import { OneFeatureIntro } from "./OneFeatureIntro";
import { OneWhatsNew } from "./OneWhatsNew";
import { openPricing } from "@/components/UpgradeCta";
import { OneMemorySheet } from "./OneMemorySheet";
import { OneCapabilitiesModal } from "./OneCapabilitiesModal";
import { OneMemoryMap } from "./OneMemoryMap";
import { OneMemoryCandidateCard } from "./OneMemoryCandidateCard";
import { OneProfileSheet } from "./OneProfileSheet";
import { OneSuggestionCard } from "./OneSuggestionCard";
import { OneFirstRequestCards, OneNewSessionButton, OneSeatAttachLink, oneFirstRequestCardsEntry, oneFirstRequestSuggestionCards, type OneSuggestionCard as OneFirstRequestSuggestion } from "./OneFirstRequestCards";
import { TaskSidePanel, taskBrowserUrl, type OneLiveAppPreview } from "../workspace/TaskSidePanel";
import { OneOrgChart, type OneOrgSearchItem } from "./OneOrgChart";
import { OneAgentPortrait } from "./OneAgentPortrait";
import { WaitingDot } from "./OneWaitingLine";
import { OneMailRail } from "./mail/OneMailRail";
import { OneMailWorkspace } from "./mail/OneMailWorkspace";
import { useOneMail } from "./mail/useOneMail";
import { llmLogoSrc } from "@/lib/llm-logo";
import { OneCreateAgentDialog, type OneCreateAgentSeed, type OneEditMemberTarget, type OneEditSelfTarget } from "./OneCreateAgentDialog";
import { OneTaskforceDialog, OneTaskforceRail } from "./OneTaskforces";
import { OneSessionTree } from "./OneSessionTree";
import { useOneRunSignals } from "./OneRunComet";
import { ConversationListButton, briefingSourceName } from "./ConversationListButton";
import { OneComputerHistory } from "./OneComputerHistory";
import { OneToolchains, toolchainStackClassName } from "./OneToolchains";
import { OneSettingsRail, OneSettingsSheet, type OneSettingsKey } from "./OneSettings";
import type { OneWorkerWorkGroup } from "@/lib/one-turn-work";
import type { OneWorkerPanelSelection, OneWorkerPanelRun } from "@/lib/one-worker-panel";
import { OneTurnWork, OneTurnWorkDividers } from "./OneTurnWork";
import { ApprovalRecordLines } from "./OneApprovalRecords";
import { OneTurnFiles, linkedFileOfTurnFile } from "./OneTurnFiles";
import { distinctTurnFiles, settleTurnFileOps, turnFilesOfActivity, type TurnFile } from "@/lib/turn-files";
import { approvalClosedRowIds, placeApprovalRecords } from "@/lib/approval-record-lines";
import { useSettledApprovals } from "@/lib/use-settled-approvals";
import { childOfRoom, useRoomChildren } from "@/lib/room-children";
import { homeBridge } from "@/lib/home-tree";
import { OneTaskforceConversation } from "./OneTaskforceConversation";
import {
  memberForAgent, OneDiscussionReplyContext, OneDiscussionThread, useOneDiscussion,
  type ThreadComment,
} from "./OneDiscussion";
import { isNestedComment, mergeDiscussionRows, missingDiscussionIds } from "@/lib/one-discussion";
import { buildOneWorkPresentation } from "@/lib/one-turn-work";
import { isDocumentLikeText } from "@/lib/one-doc-like";
import { requestOneArtifactOpen } from "@/lib/one-artifact-open";
import {
  outputPresentationKindForManifest,
  outputPresentationKindForName,
  type OutputPresentationKind,
} from "@/lib/output-presentation";
import { planOneThreadWork, projectThreadRuns, reconcileOpenThreadRuns, replaceThreadRunBlocks, settledRunMayPaintScreen, unattachedOpenThreadRuns, type OneThreadRunBlock } from "@/lib/one-thread-work";
import { mergeSettledThreadRun, THREAD_RUN_EVENTS_PER_RUN, THREAD_RUN_WINDOW } from "@/lib/one-thread-run-merge";
import { seatDisplayName, turnAgentsDifferFromRoster } from "@/lib/one-seat-label";
import { memberUnavailable, speakableCountIncludingOne } from "@/lib/one-team-availability";
import { ToolApprovalInline } from "@/components/ToolApprovalInline";

/*
 * One 작성창의 폭. **OneShell.module.css 의 `.composer { width: min(720px, 100%) }` 와
 * 같은 값이어야 한다** — 승인 칩이 이 값을 받아 작성창과 나란히 선다.
 *
 * ★왜 상수로 두고 게이트를 거는가: 예전에는 이 자리에 920 이 손으로 박혀 있었는데,
 * CSS 의 작성창 폭은 나중 규칙에서 720 으로 바뀌었고 숫자만 옛 값에 멈췄다. 화면에는
 * 칩이 작성창보다 넓게(그리고 다른 자리에서는 좁게) 떴다. 상수는 반드시 드리프트한다 —
 * 게이트 test:approval-chip-matches-composer 가 이 값과 CSS 를 대조한다.
 */
const ONE_COMPOSER_WIDTH_PX = 720;
/** One 의 작성창은 양옆 여백을 빼지 않는다(Work 는 32px 를 뺀다). */
const ONE_COMPOSER_INSET_PX = 0;
import { ChatFileCards } from "@/components/ChatFileExperience";
import { MessageAttachments } from "@/components/media/MessageAttachments";
import { MediaStrip, mediaKindOf, type MediaStripItem } from "@/components/media/MediaStrip";
import {
  appendChatFileMarker,
  chatFileItem,
  chatFilesBridge,
  parseChatFileMessage,
  requestChatFileOpen,
  type ChatFileItem,
} from "@/lib/chat-files";
import { isPromptOnScreen, promptBubbleContent } from "@/lib/one-prompt-bubble";
import { createConfirmationAnswerFence } from "@/lib/confirmation-answer-fence";
import {
  OneComposerControls,
  type OneComposerMenuKey,
  type OneComposerModelOption,
  type OneComposerPluginOption,
  type OnePermissionMode,
} from "./OneComposerControls";
import { OneVoiceInputHelp } from "./OneVoiceInputHelp";
import { OneWeeklyReflectionCard } from "./OneWeeklyReflectionCard";
import { loadSkillPluginMentions, appendSkillPluginMention, type SkillPluginMention } from "@/lib/skill-plugin-mentions";
import { PluginPickerDialog } from "@/components/plugins/PluginPickerDialog";
import { keySaveInterruptionText, keySaveSessionIdentity, type KeySavePhase } from "@/components/plugins/PluginPickerCore";
import {
  beginOneActivityState,
  initialOneActivityState,
  projectOneActivityFromLedger,
  reduceOneActivity,
  type OneActivityState,
} from "@/lib/one-activity";
import { readRunLateRowsAfterWindow, withLateRunRows } from "@/lib/one-chat-outputs";
import { useEarlierOutputs } from "@/lib/one-earlier-outputs";
import styles from "./OneShell.module.css";
import { RoomLeadStatus } from "../room/RoomLeadStatus";
import roomWorkStyles from "./SeatRoomWork.module.css";
import { PersonalOneWorkspace } from "./PersonalOneWorkspace";
import panelMenu from "@/components/PanelPopover.module.css";
import { ownerFailureReasonOrNull } from "@shared/owner-visible-activity-text";
import { PersonalAgentRoomNotice } from "@/components/PersonalAgentRoomNotice";
import { isPersonalAgentRoom, PERSONAL_AGENT_HREF, usePersonalAgentRoom } from "@/lib/personal-agent-room";
import { agentChatReadOnlyCopy, useAgentChatReadOnly } from "@/lib/agent-chat-state";
import { sendRefusalLine } from "@/lib/send-refusal-line";
import { claimFirstMessageSend } from "@/lib/new-chat-start";
import { NewAgentChatDialog } from "@/components/NewAgentChatDialog";

// IPC 결과는 호출마다 새 객체다. 내용이 같으면 이전 상태 참조를 돌려줘 React가
// 리렌더를 생략하게 한다(모든 IPC 페이로드는 구조상 JSON 직렬화 가능).
function keepPrevIfDeepEqual<T>(next: T): (prev: T | null | undefined) => T {
  return (prev) => {
    if ((prev as unknown) === next) return next;
    try {
      // JSON이 같으면 구조도 같으므로 이전 참조를 그대로 돌려줘도 안전하다.
      return JSON.stringify(prev) === JSON.stringify(next) ? (prev as T) : next;
    } catch {
      return next;
    }
  };
}

/*
 * ★ — 예전엔 cause.code 만 봤다. Electron IPC 는 커스텀 속성을 버리므로 이 값은
 *   늘 undefined 였고, 무해한 경합(already_resolved·stale_binding)도 운영 복구로 번졌다.
 *   이제 IPC 경계가 싣는 코드 접두어까지 ipcErrorCode 하나로 읽는다.
 */
function oneTeamPreflightErrorCode(cause: unknown): string | undefined {
  return ipcErrorCode(cause);
}

const ONE_PERMISSION_STORAGE_KEY = "agentlas.one.permission-mode.v1";
const ONE_LEFT_RAIL_COLLAPSED_STORAGE_KEY = "agentlas.one.left-rail-collapsed.v1";
/*
 * v2 : 예전 키에는 "열림" 이 저장돼 있어서, 보여줄 산출물이 하나도
 * 없는 대화에서도 오른쪽 패널이 탭만 띄운 채 화면 절반을 먹고 있었다.
 * 이제 닫힌 채로 시작하고, 그 대화가 실제로 무언가를 만들면 한 번 열린다.
 */
const ONE_CONTEXT_RAIL_OPEN_STORAGE_KEY = "agentlas.one.context-rail-open.v2";
/** 홈 화면 기록 열의 펼침 상태. 기본 닫힘 — 제품 결정 "다 접힌 상태". */
const ONE_HOME_HISTORY_OPEN_STORAGE_KEY = "agentlas.one.home-history-open.v1";
/** The right rail is resizable; the width persists like its open state. */
/*
 * v2 로 올린 이유:
 * 예전 키에는 화면 절반을 넘는 폭이 이미 저장돼 있어서, 기본값만 줄여도
 * 실제로 뜨는 폭은 그대로였다(실측 648px = 상한까지 벌어진 값).
 * 키를 올려 모두가 새 기본 폭에서 시작하고, 그 뒤 직접 끈 폭은 그대로 남는다.
 */
const ONE_CONTEXT_RAIL_WIDTH_STORAGE_KEY = "agentlas.one.context-rail-width.v2";
/* 처음 열릴 때 오른쪽 패널이 화면을 너무 많이 먹었다 — 기본을 절반으로 줄인다
   (오너 결정 2026-08-24). 사용자가 넓히면 그 값이 기억되므로 기본만 낮춘다. */
/* 실제로 뜨던 폭(실측 648px)의 절반 — 제품 결정. */
const ONE_CONTEXT_RAIL_WIDTH_DEFAULT = 324;
/*
 * 하한은 기본값보다 커서는 안 된다. 340 이던 동안 기본값 210 은 clamp 에
 * 걸려 한 번도 화면에 나온 적이 없다 — 저장된 값이 사람의 선택이려면
 * 사람이 고를 수 있는 값이어야 한다.
 */
const ONE_CONTEXT_RAIL_WIDTH_MIN = 200;
const ONE_CONTEXT_RAIL_WIDTH_MAX = 1280;
/** A file viewer needs enough room for document chrome and readable body text. */
const ONE_CONTEXT_RAIL_FILE_READABLE_WIDTH = 560;
/* 사용자 지시: "켜져도 지금의 반만". 0.432 -> 0.216. */
const ONE_CONTEXT_RAIL_RESULT_RATIO = 0.216;

type OnePaneCommitWaiter = Readonly<{
  wait: (chatId: string) => Promise<void>;
  observe: (routeChatId: string | null, paneChatId: string | null) => void;
  reject: (chatId: string, cause: unknown) => void;
  dispose: () => void;
}>;

function createOnePaneCommitWaiter(timeoutMs = 5_000): OnePaneCommitWaiter {
  type Pending = {
    promise: Promise<void>;
    resolve: () => void;
    reject: (cause: unknown) => void;
    timer: ReturnType<typeof setTimeout>;
  };
  const pending = new Map<string, Pending>();
  const reject = (chatId: string, cause: unknown) => {
    const request = pending.get(chatId);
    if (!request) return;
    clearTimeout(request.timer);
    pending.delete(chatId);
    request.reject(cause);
  };
  return {
    wait(chatId) {
      const existing = pending.get(chatId);
      if (existing) return existing.promise;
      let resolve!: () => void;
      let rejectPromise!: (cause: unknown) => void;
      const promise = new Promise<void>((resolveCommit, rejectCommit) => {
        resolve = resolveCommit;
        rejectPromise = rejectCommit;
      });
      const timer = setTimeout(() => reject(chatId, new Error(`One conversation pane did not commit: ${chatId}`)), timeoutMs);
      pending.set(chatId, { promise, resolve, reject: rejectPromise, timer });
      return promise;
    },
    observe(routeChatId, paneChatId) {
      if (!routeChatId || routeChatId !== paneChatId) return;
      const request = pending.get(routeChatId);
      if (!request) return;
      clearTimeout(request.timer);
      pending.delete(routeChatId);
      request.resolve();
    },
    reject,
    dispose() {
      for (const chatId of [...pending.keys()]) reject(chatId, new Error("One conversation pane waiter disposed"));
    },
  };
}

function oneOrgBrowserPreviewState(): OneOrgState {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    revision: 1,
    generatedAt: now,
    members: [{
      id: "preview:chief-of-staff",
      agentSlug: "chief-of-staff",
      installedAgentId: "preview:chief-of-staff",
      displayName: "Chief of Staff",
      nameEn: "Chief of Staff",
      icon: "one-puppy",
      source: "local",
      sortOrder: 0,
      leaseExpiresAt: null,
      addedAt: now,
      updatedAt: now,
      archivedAt: null,
      statusKind: "quiet",
      statusLine: "제품 업데이트 정리 완료",
      statusLineEn: "Product update summary ready",
      lastActivityAt: now,
      pendingCount: 0,
      pendingKind: "review",
      unreadCount: 1,
      unreadGeneration: 1,
      creditState: "ok",
      completionSummary: { produced: [], pending: [] },
      autoSelectTools: true,
      collaborationStyle: "default",
      title: "Chief of Staff",
      description: "",
      identityEditable: false,
      runtimeSelection: null,
      revision: 1,
    }],
    slots: { used: 2, includesOne: true },
  };
}

function contextRailViewportMax(): number {
  if (typeof window === "undefined") return ONE_CONTEXT_RAIL_WIDTH_MAX;
  return window.innerWidth <= 1080
    ? Math.max(ONE_CONTEXT_RAIL_WIDTH_MIN, window.innerWidth - 56)
    : Math.max(ONE_CONTEXT_RAIL_WIDTH_MIN, window.innerWidth - 252 - 440);
}

function clampContextRailWidth(value: number): number {
  if (!Number.isFinite(value)) return ONE_CONTEXT_RAIL_WIDTH_DEFAULT;
  return Math.min(ONE_CONTEXT_RAIL_WIDTH_MAX, contextRailViewportMax(), Math.max(ONE_CONTEXT_RAIL_WIDTH_MIN, Math.round(value)));
}

function preferredContextResultWidth(): number {
  if (typeof window === "undefined") return 720;
  const requested = window.innerWidth <= 1080
    ? Math.round(window.innerWidth * 0.43)
    : Math.round(window.innerWidth * ONE_CONTEXT_RAIL_RESULT_RATIO);
  return clampContextRailWidth(requested);
}

function readableContextFileWidth(): number {
  return clampContextRailWidth(ONE_CONTEXT_RAIL_FILE_READABLE_WIDTH);
}

function readStoredContextRailWidth(): number {
  if (typeof window === "undefined") return ONE_CONTEXT_RAIL_WIDTH_DEFAULT;
  const raw = Number(window.localStorage.getItem(ONE_CONTEXT_RAIL_WIDTH_STORAGE_KEY));
  return raw > 0 ? clampContextRailWidth(raw) : ONE_CONTEXT_RAIL_WIDTH_DEFAULT;
}
const oneActivitySessionCache = new Map<string, OneActivityState>();
const EMPTY_ONE_MEMORY_MAP: OneMemoryMapSnapshot = Object.freeze({
  contractVersion: ONE_MEMORY_MAP_CONTRACT_VERSION,
  generatedAt: "",
  sourceRevision: "renderer-empty",
  nodes: [],
  edges: [],
  clusterCount: 0,
});

/**
 * The permission chip names what the running turn may actually do. A host-written turn (a teammate report, a room
 * follow-up, an observation episode) can run narrower than the chip; the chip used to keep saying "Full access" while
 * that turn ran read-only and told the owner it was read-only (Yotube). The owner's setting stays in the title.
 */
function onePermissionChipText(input: {
  selection: OnePermissionMode;
  alwaysApprove: boolean;
  running: "read" | "write" | "full" | null;
  locale: "ko" | "en";
}): { label: string; title: string; running: "read" | "write" | "full" | null } {
  const ko = input.locale === "ko";
  const name = (mode: OnePermissionMode) => mode === "auto" ? (ko ? "자동 모드" : "Auto mode")
    : mode === "read" ? (ko ? "읽기 전용" : "Read only")
      : mode === "write" ? (ko ? "파일 편집" : "Accept file edits")
        : (ko ? "전체 액세스" : "Full access");
  const setting = `${name(input.selection)}${input.alwaysApprove ? (ko ? " · 항상 승인" : " · Always approve") : ""}`;
  // Auto never grants more than write, so a write turn under Auto is not narrower than the setting.
  const rank = { read: 0, write: 1, full: 2 } as const;
  const ceiling = input.selection === "auto" ? "write" : input.selection;
  const narrower = input.running && rank[input.running] < rank[ceiling] ? input.running : null;
  if (!narrower) return { label: setting, title: setting, running: null };
  return {
    label: `${name(narrower)} · ${ko ? "이번 실행" : "this run"}`,
    title: ko ? `이번 실행: ${name(narrower)} · 설정: ${setting}` : `This run: ${name(narrower)} · Setting: ${setting}`,
    running: narrower,
  };
}

function readStoredOnePermission(): OnePermissionMode {
  if (typeof window === "undefined") return "full";
  const value = window.localStorage.getItem(ONE_PERMISSION_STORAGE_KEY);
  return value === "auto" || value === "read" || value === "write" || value === "full" ? value : "full";
}

function isOnePermissionMode(value: unknown): value is OnePermissionMode {
  return value === "auto" || value === "read" || value === "write" || value === "full";
}

function readStoredBoolean(key: string, fallback: boolean): boolean {
  if (typeof window === "undefined") return fallback;
  const value = window.localStorage.getItem(key);
  return value === "true" ? true : value === "false" ? false : fallback;
}

function writeStoredOneRuntimeSelection(selection: RuntimeSelection): void {
  try { writeAppUiPreference("oneRuntimeSelection", selection); }
  catch { /* A storage failure must not make the model picker unusable for this turn. */ }
}

function oneEffortLabel(id: string): string {
  const known: Record<string, string> = {
    none: "None", minimal: "Minimal", low: "Low", medium: "Medium",
    high: "High", xhigh: "XHigh", max: "Max", ultra: "Ultra",
  };
  return known[id] ?? id.charAt(0).toUpperCase() + id.slice(1);
}

/** Keep One's compact model picker on the same per-model effort contract as
 * the full Runtime settings surface. */
function withOneRuntimeSelection(
  runtime: RuntimeStatus,
  model: string | null,
  requestedEffort: string | null | undefined,
): RuntimeStatus {
  const profile = model ? runtime.allocationModelProfiles?.[model] : undefined;
  const supported = profile?.efforts;
  // Null is the owner's explicit Default choice; undefined keeps existing default behavior.
  const effort = requestedEffort === null ? null : supported === undefined
    ? requestedEffort ?? runtime.effort ?? null
    : requestedEffort && supported.includes(requestedEffort)
      ? requestedEffort
      : profile?.defaultEffort ?? supported[0] ?? null;
  return {
    ...runtime,
    model,
    effort,
    efforts: supported === undefined
      ? runtime.efforts
      : supported.map((id) => ({ id, label: oneEffortLabel(id) })),
  };
}

function cacheOneActivity(chatId: string, state: OneActivityState): void {
  oneActivitySessionCache.delete(chatId);
  oneActivitySessionCache.set(chatId, state);
  while (oneActivitySessionCache.size > 24) {
    const oldest = oneActivitySessionCache.keys().next().value;
    if (!oldest) break;
    oneActivitySessionCache.delete(oldest);
  }
}

const DECISION_REJECT_FALLBACK = {
  ko: "거절과 나중에 결정은 승인이나 외부 실행을 시작하지 않습니다.",
  en: "Rejecting or deciding later does not approve or start an external action.",
} as const;

/**
 * 자동 승인이 보낼 답. 시트가 보여 주던 첫 승인 선택지를 그대로 쓴다 —
 * 사람이 눌렀을 때와 같은 문자열이어야 기록이 갈라지지 않는다.
 */
/** A yes/no permission to proceed: no choice between options, not multi-select. */
function isPermissionOnlyConfirmation(confirmation: PendingConfirmation): boolean {
  if (confirmation.multiSelect) return false;
  return (confirmation.options ?? []).filter((item) => Boolean(item?.label)).length <= 1;
}

function firstApprovalLabel(confirmation: PendingConfirmation): string | null {
  const option = confirmation.options?.find((item) => Boolean(item?.label));
  return option?.label ?? null;
}

/** Main's typed refusal for an answer to a replaced question (electron/confirm QUESTION_SUPERSEDED_CODE). */
const QUESTION_SUPERSEDED_CODE = "question_superseded";

/**
 * An answer to a question a newer one replaced is never dropped: it goes
 * out as a new owner message that names the question, exactly like the Work card (lib/question-answer-delivery.ts).
 */
function questionReplacedNotice(locale: "ko" | "en"): string {
  return locale === "ko"
    ? "이 질문은 새 질문으로 바뀌어, 고른 답을 그 질문을 밝힌 새 메시지로 보냈어요."
    : "This question was replaced by a newer one, so your answer went out as a new message naming that question.";
}

/**
 * 질문을 낸 실행의 영수증 — 답은 이 실행의 권한을 잇는다. 대화의 최신 실행을 읽으면 그 사이에 돈
 * 읽기 전용 팀 보고 턴의 권한으로 사용자의 답이 실행됐다(운영 01:49Z: "Bash가 비활성화").
 * 질문의 실행을 모르거나 다른 대화의 영수증이면 null — 호출자가 읽기로 닫는다.
 */
async function questionSourceReceipt(confirmation: PendingConfirmation): Promise<InvocationRunReceipt | null> {
  return sourceRunReceipt(confirmation.chatId, confirmation.sourceRunId);
}

/**
 * The receipt of the exact run a continuation descends from, or null when it is unknown or belongs to another
 * conversation (the caller then closes to read). Never the conversation's newest run: a teammate's report turn there
 * would lend its permission to a recovery of a different run (flow audit ID-7, sibling of the answer path above).
 */
async function sourceRunReceipt(chatId: string, runId: string | null | undefined): Promise<InvocationRunReceipt | null> {
  const api = ipc();
  if (!api || !runId) return null;
  const receipt = await api.invoke.receipt(runId).catch(() => null);
  if (!receipt || receipt.runId !== runId) return null;
  if (receipt.chatId === chatId) return receipt;
  // A question a room member asked came from the member's own session in this room: that run is this room's too, so the person's answer
  // keeps the permission the room had (it fell to read-only before - "읽기 전용 · 이번 실행" after answering a member's card).
  const parent = childOfRoom.get(receipt.chatId)?.parent ?? (await api.chats.get(receipt.chatId).catch(() => null))?.parentChatId ?? null;
  return parent === chatId ? receipt : null;
}

function decisionRejectCopy(locale: "ko" | "en"): string {
  const key = "one.shell.decision.reject_hint" as const;
  const value = tFor(locale, key);
  return value === key ? DECISION_REJECT_FALLBACK[locale] : value;
}

type UiMessage = {
  /** Room that owns a locally created (optimistic/live) row. Durable rows are
   * owned by the screen's thread ref; a local row tagged for another room is
   * never shown, whatever async step appended it. */
  chatId?: string;
  goalResult?: GoalResultPresentation;
  hostNotice?: ChatHostNotice;
  id: string;
  /** Local UI identity survives live-to-durable row renames. */
  intellectUiMessageId?: string;
  /** Exact Main-issued transcript identity for a settled assistant row. */
  durableMessageId?: string;
  /** The id the composer made for this person's send (Main stores it on the row): one send is one bubble under it. */
  clientIntentId?: string;
  /** Main's state of a send that is not (yet) delivered: the line under the bubble. */
  ownerInputState?: "accepted" | "waiting" | "starting" | "delivered" | "held" | "uncertain" | "withdrawn";
  /** Installed agent that wrote this assistant row (group-room discussion speakers). */
  speakerAgentId?: string;
  role: "user" | "assistant" | "system";
  text: string;
  streaming?: boolean;
  /** Display segments never replace the canonical text used by decisions and artifacts. */
  continuationText?: string;
  continuationMarkdownText?: string;
  continuationFirst?: boolean;
  continuationSourceId?: string;
  continuationUiMessageId?: string;
  continuationRunId?: string;
  continuationTail?: boolean;
  /*
   * ★첨부는 대화의 일부다 — 보내고 나면 사라지던 것을 남긴다.
   *
   * 이 모델에는 첨부가 들어갈 자리 자체가 없었다. 그래서 사진을 붙여 보내면 작성 중
   * 미리보기만 잠깐 보이고, 보내는 순간 화면에서 사라졌다(Work 쪽 ChatStream 은
   * 예전부터 그렸다). 텍스트 없이 사진만 보낸 턴은 아예 렌더 조건에 걸려 통째로
   * 없어졌다.
   */
  images?: string[];
  files?: Array<{ name: string; kind: "image" | "file" | "directory" }>;
  chatFiles?: ChatFileItem[];
  chatFileGroupIds?: string[];
  /** Durable rows only (ISO). Optimistic rows have none and sort after every durable row. */
  createdAt?: string;
};

type DisplayBriefing = ReturnType<typeof chooseOneBriefing> & {
  proactive?: OneProactiveBriefing;
};

type ArmedOneMemoryUseOnce = {
  receipt: OneMemoryUseOnceReceipt;
  targetKey: string;
};

/** Main codes that mean the proposal's exact binding no longer exists; the same proposal can never be confirmed. */
const ONE_TEAM_PREFLIGHT_BINDING_GONE_CODES = new Set(["stale_binding", "candidate_changed", "expired", "recovery_required", "already_resolved", "invalid_request"]);

type OneRunStartOutcome = {
  status: "started" | "queued" | "reconciled" | "rejected" | "uncertain" | "no-dispatch";
  runId?: string;
};

type PendingTeamPrompt = {
  proposalId: string;
  preflightSubmissionId?: string;
  text: string;
  attachments: PreparedOneAttachments | null;
  recurrence: OneRecurrenceSelectionV1 | null;
  overrides: OneTurnOverrides;
  taskForceTargets: OrchestrationTarget[];
  runtimeSelection?: RuntimeSelection;
};

type OneTurnOverrides = {
  goalMode?: true;
  /** Renderer intent fence; never passed to Main as authority. */
  goalControlEpoch?: number;
  planMode?: true;
  sessionRouting?: true;
  fastMode?: true;
};

function currentOneGoalOverride(overrides: OneTurnOverrides, epoch: number): OneTurnOverrides {
  if (overrides.goalControlEpoch === epoch) return overrides;
  const { goalMode: _goal, goalControlEpoch: _epoch, ...remaining } = overrides;
  return remaining;
}

/** Main's typed refusal of a second open submission in one chat (store/one-preflight-steers.ts). A state, not a fault. */
function isPreviousOneSendPending(cause: unknown): boolean {
  return /\bone_preflight_chat_pending\b/.test(String((cause as { message?: unknown } | null)?.message ?? cause));
}

/** Another live window is preparing this exact saved send. */
function isOneSendOwnedElsewhere(cause: unknown): boolean {
  return /\bone_preflight_submission_owned_elsewhere\b/.test(String((cause as { message?: unknown } | null)?.message ?? cause));
}

/** One plain line per local not-sent state (no codes, no process names). */
function firstSendHoldLine(reason: FirstSendHold, ko: boolean): string {
  switch (reason) {
    case "previous_pending": return ko ? "보내지 않음 · 이전 메시지를 준비하는 중이었어요" : "Not sent · an earlier message was still being prepared";
    case "attachments": return ko ? "보내지 않음 · 첨부는 다시 붙여 주세요" : "Not sent · attach the files again";
    case "stale": return ko ? "보내지 않음 · 시간이 지나 자동으로 이어 보내지 않았어요" : "Not sent · too old to continue automatically";
    case "setup": return ko ? "보내지 않음 · 새 대화 준비가 끝나기 전에 끊겼어요" : "Not sent · interrupted before the new conversation was ready";
    default: return ko ? "보내지 않음" : "Not sent";
  }
}

/** The turn switches a saved send was made with (only the ones that were on). */
function oneTurnOverridesFromFirstSend(choices: FirstSendEntry["choices"]): OneTurnOverrides {
  const flags = choices.overrides ?? {};
  return {
    ...(flags.goalMode ? { goalMode: true as const } : {}),
    ...(flags.planMode ? { planMode: true as const } : {}),
    ...(flags.fastMode ? { fastMode: true as const } : {}),
    ...(flags.sessionRouting ? { sessionRouting: true as const } : {}),
  };
}

type OneAttachmentDraft = {
  id: string;
  grant: FsPathGrant;
  name: string;
  mediaType: string;
  size: number;
  kind: "image" | "file" | "directory";
  previewUrl: string | null;
};

const UPDATE_BLOCKING_STATES = new Set<UpdaterState["status"]>([
  "available",
  "downloading",
  "downloaded",
  "installing",
  "manual-required",
  "incompatible",
]);
const BRIEFING_DISMISS_KEY = "agentlas.one.briefingDismissals.v1";
const BRIEFING_DISMISS_MS = 24 * 60 * 60 * 1_000;
const ONE_SEARCH_CONTRACT_VERSION = "1.0.0" as const;
const ONE_COMPOSER_DRAFT_STORAGE_PREFIX = "agentlas.one-composer-draft.v1:";
const ONE_UNCERTAIN_ADMISSION_PREFIX = "agentlas.one-uncertain-admission.v1:";
const ONE_UNCERTAIN_PREFLIGHT_STEER_PREFIX = "agentlas.one-uncertain-preflight-steer.v1:";

type OneUncertainPreflightSteer = { chatId: string; submissionId: string; steerId: string; textDigest: string };
type OnePreflightFenceStatus = {
  chatId: string;
  reason: "checking" | "absent" | "unavailable" | "claimed" | "mismatch";
};
async function onePreflightTextDigest(text: string): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error("one_preflight_digest_unavailable");
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
function readOneUncertainPreflightSteer(chatId: string): OneUncertainPreflightSteer | null {
  try {
    const raw = window.localStorage.getItem(`${ONE_UNCERTAIN_PREFLIGHT_STEER_PREFIX}${chatId}`);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<OneUncertainPreflightSteer>;
    return value.chatId === chatId && typeof value.submissionId === "string"
      && typeof value.steerId === "string" && typeof value.textDigest === "string"
      ? value as OneUncertainPreflightSteer : null;
  } catch { return null; }
}
function writeOneUncertainPreflightSteer(value: OneUncertainPreflightSteer): boolean {
  try {
    window.localStorage.setItem(`${ONE_UNCERTAIN_PREFLIGHT_STEER_PREFIX}${value.chatId}`, JSON.stringify(value));
    return true;
  } catch { return false; }
}
function clearOneUncertainPreflightSteer(value: OneUncertainPreflightSteer): void {
  try {
    if (readOneUncertainPreflightSteer(value.chatId)?.steerId === value.steerId) {
      window.localStorage.removeItem(`${ONE_UNCERTAIN_PREFLIGHT_STEER_PREFIX}${value.chatId}`);
    }
  } catch { /* Main receipt remains authoritative. */ }
}

type OneUncertainAdmission = { chatId: string; runId: string; submissionId?: string; recordedAt?: number; legacy?: true };

function readOneUncertainAdmission(chatId: string): OneUncertainAdmission | null {
  try {
    const raw = window.localStorage.getItem(`${ONE_UNCERTAIN_ADMISSION_PREFIX}${chatId}`)
      ?? window.sessionStorage.getItem(`${ONE_UNCERTAIN_ADMISSION_PREFIX}${chatId}`);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<OneUncertainAdmission>;
    const recordedAt = typeof value.recordedAt === "number" && Number.isFinite(value.recordedAt) ? value.recordedAt : undefined;
    return value.chatId === chatId && typeof value.runId === "string"
      && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.runId)
      ? { chatId, runId: value.runId, ...(typeof value.submissionId === "string" ? { submissionId: value.submissionId } : {}),
        // Every record this build writes carries recordedAt; one without it was written by an earlier build, so the
        // update restart that installed this build has happened since.
        ...(recordedAt !== undefined ? { recordedAt } : { legacy: true as const }) }
      : null;
  } catch { return null; }
}

/**
 * Main answers "absent" for a run with no admission row. That proves no start only when Main received the request
 * (it reserves synchronously, so a received request without a row was refused before reservation) or when the record
 * predates the Main process that answers. Callers also require that no run receipt exists. Anything else stays unknown.
 */
function absentAdmissionProvesNoStart(admission: InvocationAdmissionReceipt, pending: OneUncertainAdmission): boolean {
  if (admission.status !== "absent" || admission.runId !== pending.runId) return false;
  if (admission.refusedBeforeReservation === true) return true;
  const startedAt = admission.ownerProcessStartedAt;
  if (typeof startedAt !== "number" || !Number.isFinite(startedAt)) return false;
  return pending.legacy === true || (pending.recordedAt !== undefined && pending.recordedAt < startedAt);
}

function writeOneUncertainAdmission(value: OneUncertainAdmission): boolean {
  try {
    window.localStorage.setItem(`${ONE_UNCERTAIN_ADMISSION_PREFIX}${value.chatId}`, JSON.stringify(value));
    return true;
  } catch { return false; }
}

function clearOneUncertainAdmission(chatId: string, runId: string): void {
  try {
    if (readOneUncertainAdmission(chatId)?.runId === runId) {
      window.localStorage.removeItem(`${ONE_UNCERTAIN_ADMISSION_PREFIX}${chatId}`);
      window.sessionStorage.removeItem(`${ONE_UNCERTAIN_ADMISSION_PREFIX}${chatId}`);
    }
  } catch { /* No storage mutation is needed if it is unavailable. */ }
}

type OneComposerDraftCache = {
  composer: string;
  stagedSteer: string | null;
};

const oneComposerDraftCache = new Map<string, OneComposerDraftCache>();

function readOneComposerDraft(key: string): OneComposerDraftCache {
  const cached = oneComposerDraftCache.get(key);
  if (cached) return cached;
  // Local storage, not session storage: a window closed to the tray and opened again must still hold the unsent words.
  const composer = readComposerDraft(`${ONE_COMPOSER_DRAFT_STORAGE_PREFIX}${key}`, "composer");
  const restored = { composer, stagedSteer: null };
  oneComposerDraftCache.set(key, restored);
  return restored;
}

function writeOneComposerDraft(key: string, patch: Partial<OneComposerDraftCache>) {
  const next = { ...readOneComposerDraft(key), ...patch };
  oneComposerDraftCache.set(key, next);
  writeComposerDraft(`${ONE_COMPOSER_DRAFT_STORAGE_PREFIX}${key}`, "composer", next.composer);
}

function readOneComposerInputDraft(key: string): string { return readOneComposerDraft(key).composer; }
function writeOneComposerInputDraft(key: string, value: string): void { writeOneComposerDraft(key, { composer: value }); }
/** Held follow-ups already returned to a composer. Main keeps listing an owner-written held direction until it is
 * decided, so each is returned once. */
const ONE_RETURNED_HELD_FOLLOWUPS_KEY = "agentlas.one.returned-held-followups.v1";
function takeUnreturnedHeldFollowups<T extends { id: string }>(items: T[]): T[] {
  if (typeof window === "undefined" || !items.length) return [];
  let seen: string[] = [];
  try {
    const raw = JSON.parse(window.localStorage.getItem(ONE_RETURNED_HELD_FOLLOWUPS_KEY) ?? "[]") as unknown;
    if (Array.isArray(raw)) seen = raw.filter((value): value is string => typeof value === "string");
  } catch {
    // Unreadable record: the composer's own includes-check still prevents a duplicate paste.
  }
  const fresh = items.filter((item) => !seen.includes(item.id));
  if (!fresh.length) return [];
  try {
    window.localStorage.setItem(ONE_RETURNED_HELD_FOLLOWUPS_KEY, JSON.stringify([...seen, ...fresh.map((item) => item.id)].slice(-200)));
  } catch {
    // Best effort, as above.
  }
  return fresh;
}

function uid(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);
}

function oneGraphRequest(value: string): string | null {
  const match = /^@graph(?:\s+|$)([\s\S]*)/i.exec(value.trim());
  return match ? match[1].trim() : null;
}

function attachmentKind(file: File): "image" | "file" {
  return file.type.startsWith("image/") || /\.(?:png|jpe?g|gif|webp)$/i.test(file.name) ? "image" : "file";
}

function isOneAttachmentPreparationFailure(cause: unknown): boolean {
  const message = cause instanceof Error ? cause.message : String(cause ?? "");
  return /oneAttachments:prepare|OneAttachmentError|attachment staging/i.test(message);
}

// macOS/Electron's custom extension filter can leave valid document rows
// disabled. Let the user choose any local file; Main derives the real type
// from the exact-file capability and rejects unsupported types before staging.
const ONE_ATTACHMENT_PICKER_ACCEPT = "*/*";

/**
 * 클립보드에서 붙여넣은 이미지에는 신뢰할 파일 이름이 없다(빈 문자열이거나 브라우저가
 * 붙인 "image.png"). 빈 이름을 그대로 칩과 오류 문구에 쓰면 사람이 무엇을 붙였는지
 * 알 수 없으므로, 이름이 없을 때만 읽을 수 있는 라벨로 대신한다.
 */
function attachmentDisplayName(file: File, locale: "ko" | "en"): string {
  const name = file.name.trim();
  if (name) return name;
  return tFor(locale, attachmentKind(file) === "image"
    ? "one.shell.attach.pasted_image"
    : "one.shell.attach.pasted_file");
}

function attachmentSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
  if (bytes >= 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function attachmentTypeLabel(mediaType: string, name: string): string {
  if (mediaType.trim()) return mediaType;
  const extension = name.match(/\.([A-Za-z0-9]{1,12})$/)?.[1];
  return extension ? extension.toUpperCase() : "file";
}

// 선택이 비어 있으면 실제로 돌 모델 이름을 보인다 — "기본값" 문구는 없다 (OneRuntimeChips modelLabel 과 같은 식).
function oneModelChipLabel(runtime: RuntimeStatus | null, models: readonly OneComposerModelOption[], locale: "ko" | "en"): string {
  return runtime
    ? runtimeModelDisplayLabel(runtime, locale, models.filter((model) => sameRuntimeIdentity(model.runtime, runtime)))
    : locale === "ko" ? "모델 확인 필요" : "Model unconfirmed";
}

function toUiMessages(history: ChatHistoryEntry[]): UiMessage[] {
  const visible: UiMessage[] = [];
  let suppressRecoveryReply = false;
  let userTurnAwaitingAnswer = false;
  for (const entry of history) {
    if (entry.role === "system" && /^Private operational evidence\./.test(entry.text.trim())) {
      // This prompt and the reply it elicits are an internal recovery attempt,
      // not a user-authored turn or a trustworthy final result.
      /*
       * ★ 단, 사람의 질문이 아직 답을 못 받은 상태라면 다음 assistant 줄은 이 복구의 답이
       * 아니라 **그 질문의 답**이다. 복구 실행(OneRecoveryPlane)은 사용자가 쓰고 있는 바로
       * 그 방에서 동시에 돌 수 있어서, 저장 순서가 질문 → 복구프롬프트 → 진짜 답 으로
       * 섞인다. 그때 "복구 프롬프트 다음 assistant 줄"이라는 자리만 보고 지우면, 사람이
       * 기다리던 답을 화면에서 영구히 지운다(저장은 돼 있는데 다시 열어도 안 보인다).
       * 지우는 쪽이 틀렸을 때의 대가가 훨씬 크므로, 애매하면 남긴다.
       */
      suppressRecoveryReply = !userTurnAwaitingAnswer;
      continue;
    }
    if (entry.role === "assistant" && suppressRecoveryReply) {
      suppressRecoveryReply = false;
      continue;
    }
    // An interrupted answer is an internal state, not a reply: the
    // turn that follows answers instead. Drawing it ("중단됨 · …") only read as a fault (the product rule: "이거 다 UI에
    // 안보이게 해"). The record keeps it with its banner, so history never mistakes it for a finished answer.
    if (entry.role === "assistant" && isInterruptedPartial(entry.text)) continue;
    if (entry.role === "user") {
      suppressRecoveryReply = false;
      userTurnAwaitingAnswer = true;
    }
    const answersOwnerTurn = entry.role === "assistant" && userTurnAwaitingAnswer;
    if (entry.role === "assistant") userTurnAwaitingAnswer = false;
    // A completed turn that worked only through its tools has no text (R-065): its work block is the record, never a
    // blank bubble.
    if (entry.role === "assistant" && !entry.text.trim() && !entry.imageDataUrls?.length && !entry.goalResult && !entry.hostNotice) continue;
    // Replies saved before the host read markers after a preamble (1.3.105 and earlier): a quiet host-started review
    // was never meant to be shown, and a marker is never part of what the owner reads (shared/agent-control-markers.ts).
    if (entry.role === "assistant" && !entry.hostNotice && !entry.goalResult && !entry.imageDataUrls?.length
      && endsWithQuietMarker(entry.text) && !answersOwnerTurn) continue;
    const parsedFiles = parseChatFileMessage(entry.role === "assistant" && !entry.hostNotice ? stripAgentControlMarkers(entry.text) : entry.text);
    visible.push({
      hostNotice: normalizeChatHostNotice(entry.role, entry.hostNotice),
      id: entry.id,
      durableMessageId: entry.durableMessageId ?? entry.id,
      ...(entry.role === "user" && entry.clientIntentId ? { clientIntentId: entry.clientIntentId } : {}),
      ...(entry.role === "assistant" && entry.speakerAgentId ? { speakerAgentId: entry.speakerAgentId } : {}),
      ...(entry.goalResult ? { goalResult: entry.goalResult } : {}),
      role: entry.role === "assistant" ? "assistant" : entry.role,
      text: normalizeChatHostNotice(entry.role, entry.hostNotice) ? entry.text : parsedFiles.visibleText,
      // Main's answer start (the text before it is progress between tool calls), only when the text was not changed on the way (an edit shifts the offsets).
      ...(entry.answerStart && entry.answerStart > 0 && entry.answerStart < parsedFiles.visibleText.length && parsedFiles.visibleText === entry.text ? { answerStart: entry.answerStart } : {}),
      images: entry.imageDataUrls?.length ? entry.imageDataUrls : undefined,
      chatFileGroupIds: parsedFiles.groupIds,
      createdAt: entry.createdAt,
    });
  }
  return visible;
}

/**
 * Durable history rows only carry attachment group ids. Rejoin any files that
 * are already in the renderer cache before deciding whether Main needs to be
 * queried. This matters at run settlement: the optimistic row is replaced by
 * its durable twin while the cache is still warm.
 */
function hydrateCachedChatFiles(messages: UiMessage[], groups: ReadonlyMap<string, ChatFileItem[]>): UiMessage[] {
  let changed = false;
  const hydrated = messages.map((message) => {
    const chatFiles = (message.chatFileGroupIds ?? []).flatMap((groupId) => groups.get(groupId) ?? []);
    if (chatFiles.length === 0) return message;
    const currentIds = message.chatFiles?.map((file) => file.id) ?? [];
    if (currentIds.length === chatFiles.length && currentIds.every((id, index) => id === chatFiles[index]?.id)) {
      return message;
    }
    changed = true;
    return { ...message, chatFiles };
  });
  return changed ? hydrated : messages;
}

function chatFileGroupsIncludingMessages(
  groups: ReadonlyMap<string, ChatFileItem[]>,
  messages: UiMessage[],
): Map<string, ChatFileItem[]> {
  const merged = new Map(groups);
  for (const message of messages) {
    for (const file of message.chatFiles ?? []) {
      const current = merged.get(file.groupId) ?? [];
      if (!current.some((item) => item.id === file.id)) merged.set(file.groupId, [...current, file]);
    }
  }
  return merged;
}

function isResultContinuationMessage(message: UiMessage): boolean {
  return message.role === "system" && /^(?:완료한|검토 중인) 이전 일에서 이어갑니다|^Continuing from the (?:completed|result-ready) work/.test(message.text);
}

function stripGenericResultReadyCopy(value: string): string {
  return value.replace(
    /\s*(?:Your result and files are ready\. You can review them below\.|요청한 결과와 파일을 준비했어요\. 아래에서 바로 확인할 수 있어요\.)\s*$/,
    "",
  ).trim();
}

/**
 * Prompts One sends on the user's behalf. They are real turns the model must
 * see, so they stay durable — but replaying the conversation must never show
 * our wording as something the person typed. The prompt text and its readable
 * label share one i18n source, so rewording a prompt can never orphan its label.
 */
const ONE_SYSTEM_PROMPTS = ["retry_unfinished", "runtime_recovered", "auto_recover"] as const;

/**
 * An answer cut off before it finished is kept with its "interrupted" banner (shared/interrupted-partial.ts), but on
 * screen it reads like a step of the work, not an error: one quiet line with its first sentence (the product rule:
 * "중단된 답변입니다 이런거 너무 많아서 오류같음 … 추론과정처럼 한줄로").
 */
function interruptedPartialLine(text: string, locale: string): string {
  const body = text.split("\n").filter((line) => !line.startsWith(">")).map((line) => line.trim()).find(Boolean) ?? "";
  const first = body.replace(/\s+/g, " ");
  const clipped = first.length > 140 ? `${first.slice(0, 139)}…` : first;
  const label = locale === "ko" ? "중단됨" : "Interrupted";
  return clipped ? `${label} · ${clipped}` : label;
}

/** The paths an answer's turn-file chips already draw: a text-derived card would repeat them. */
function turnFilePathSet(files: readonly { path: string }[] | undefined): ReadonlySet<string> | undefined {
  return files && files.length > 0 ? new Set(files.map((file) => file.path)) : undefined;
}

function oneSystemPromptLabel(message: UiMessage): string | null {
  if (message.role !== "system") return null;
  const text = message.text.trim();
  for (const locale of ["ko", "en"] as const) {
    for (const name of ONE_SYSTEM_PROMPTS) {
      if (text === tFor(locale, `one.shell.system_prompt.${name}`).trim()) {
        return tFor(locale, `one.shell.system_prompt.label.${name}`);
      }
    }
  }
  return null;
}

function readableJsonLabel(value: string): string {
  const spaced = value
    .replace(/[_-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .trim();
  return spaced ? spaced[0].toUpperCase() + spaced.slice(1) : value;
}

function readableJsonScalar(value: unknown): string {
  if (value === null) return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

function readableJsonValue(value: unknown, depth = 0): string[] {
  if (depth > 4) return [];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => {
      if (item === null || typeof item !== "object") return [`- ${readableJsonScalar(item)}`];
      const object = item as Record<string, unknown>;
      const title = ["title", "name", "place", "label", "claim"]
        .map((key) => object[key])
        .find((candidate) => typeof candidate === "string" && candidate.trim());
      return [
        `### ${typeof title === "string" ? title : `Item ${index + 1}`}`,
        ...readableJsonValue(object, depth + 1),
      ];
    });
  }
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).flatMap(([key, item]) => {
      const label = readableJsonLabel(key);
      if (item === null || typeof item !== "object") return [`- **${label}:** ${readableJsonScalar(item)}`];
      const nested = readableJsonValue(item, depth + 1);
      return nested.length > 0 ? [`## ${label}`, ...nested] : [];
    });
  }
  return [readableJsonScalar(value)];
}

/**
 * A model can return a useful result as a raw JSON envelope when Surface
 * projection is unavailable. One keeps the information but translates the
 * machine envelope into ordinary headings and bullets.
 */
function readableOneJson(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed || (!trimmed.startsWith("{") && !trimmed.startsWith("["))) return null;
  try {
    const value: unknown = JSON.parse(trimmed);
    if (!value || typeof value !== "object") return null;
    const lines = readableJsonValue(value);
    return lines.length > 0 ? lines.join("\n") : null;
  } catch {
    return null;
  }
}

/**
 * One owns its decision/question UI. Model-authored ask fences are an internal
 * transport protocol and must never be rendered beside the resulting card.
 * During streaming, hide an unfinished fence from its opening marker onward;
 * once closed, reuse the canonical parser so malformed JSON is still removed.
 */
// 메시지 객체가 같으면 답도 같다 — 토큰마다 대화 전체를 다시 파싱하지 않는다( 실측: 스트리밍 델타마다 전 메시지 재계산).
const visibleOneMessageTextCache = new WeakMap<UiMessage, string>();
function visibleOneMessageText(message: UiMessage): string {
  const cached = visibleOneMessageTextCache.get(message);
  if (cached !== undefined) return cached;
  const value = computeVisibleOneMessageText(message);
  visibleOneMessageTextCache.set(message, value);
  return value;
}
function computeVisibleOneMessageText(message: UiMessage): string {
  return message.role === "assistant"
    ? mapInlineVisualProse(message.text, text => projectVisibleOneMessageText({ ...message, text }))
    : projectVisibleOneMessageText(message);
}

function projectVisibleOneMessageText(message: UiMessage): string {
  if (normalizeChatHostNotice(message.role, message.hostNotice)) return message.text;
  if (isResultContinuationMessage(message)) {
    return "";
  }
  if (message.role === "assistant" && /^(?:Your result and files are ready\. You can review them below\.|요청한 결과와 파일을 준비했어요\. 아래에서 바로 확인할 수 있어요\.)$/.test(message.text.trim())) {
    return "";
  }
  // "One continued the remaining steps" and its siblings are the host continuing on its own: not conversation
  //. They stay in the record, not on screen.
  if (oneSystemPromptLabel(message)) return "";
  // 좌석 사건 줄(자리 담당이 바뀌었다·누가 맡았다)은 내부 프롬프트가 아니라 **대화에
  // 남는 사실**이다. 표식이 붙은 줄만 열어 준다 — 표식 없는 system 줄은 아래에서 그대로
  // 비공개다(좌석 기획 §4-5; 표식 계약은 shared/one-seat-events.ts).
  if (message.role === "system") {
    const seatLine = seatEventLine(message.text);
    if (seatLine) return seatLine;
    // A host receipt: drawn as the one receipt card; the line is only what lets it pass the visible-row checks.
    const receiptLine = receiptRowLine(message, currentLocale() === "ko" ? "ko" : "en");
    if (receiptLine) return receiptLine;
    // A message another conversation of the project sent here: the row is the model's input, but the person must see that it arrived.
    const peerArrivals = parsePeerArrivals(message.text);
    if (peerArrivals) return peerArrivalLine(peerArrivals, currentLocale() === "ko");
    // A hand-off card (shared/plural-handoff-card.ts): the row is drawn as the card; the line is only what lets it pass the visible-row checks.
    const handoff = decodeHandoffCard(message.text);
    if (handoff) return handoffPlainLine(handoff, { ko: currentLocale() === "ko", now: Date.now() });
    // The card "oldest memory deleted" (shared/memory-room-card.ts): drawn as the card; the line only lets it pass the visible-row checks.
    const memoryRoom = decodeMemoryRoomCard(message.text);
    if (memoryRoom) return memoryRoomPlainLine(memoryRoom, memoryRoomLocale() === "ko");
  }
  // Recovery/preflight prompts are durable model context, not conversation
  // authored by the person. Only the explicitly translated labels above may
  // appear in One; every other system turn stays private.
  if (message.role === "system") return "";
  // A user row can still hold the raw attachment marker (live prompt, optimistic
  // bubble); the marker is transport and must never be drawn as words.
  if (message.role !== "assistant") return message.role === "user" ? parseChatFileMessage(message.text).visibleText : message.text;
  const extracted = extractQuestions(message.text, message.id).text;
  const unfinishedFence = extracted.indexOf("<<agentlas-ask>>");
  const withoutFence = unfinishedFence >= 0 ? extracted.slice(0, unfinishedFence) : extracted;
  // Host/router worker banners are useful in operator logs, not in a personal
  // chief-of-staff conversation. Strip every standalone banner line because a
  // resumed provider turn can insert one after an introductory sentence.
  const banded = stripAgentRoutingBanners(stripAgentIdentityBadges(stripAgentControlBlocks(withoutFence, { streaming: message.streaming })))
    .trim();
  const completion = /\b\d+\s*\/\s*\d+\s+is\s+complete\b/i.exec(banded);
  const customerAnswer = stripGenericResultReadyCopy(completion && /^I(?:’|'| a)m using (?:the )?.*\bskill\b/i.test(banded)
    ? banded.slice(completion.index)
    : banded);
  const readableJson = readableOneJson(customerAnswer);
  if (readableJson) {
    return withoutRuntimeEnvelopes(readableJson, detectOneTextLocale(readableJson) === "ko" ? "ko" : "en");
  }
  if (message.streaming && /^[{[]/.test(customerAnswer)) return "";
  // Final customer-safe pass: a leaked result-schema line ("structured result",
  // "safe One Surface", a CLI/session token) must never reach the reader even
  // when it arrives through a model or legacy synthesis path.
  return withoutRuntimeEnvelopes(customerAnswer, detectOneTextLocale(customerAnswer) === "ko" ? "ko" : "en");
}

/** Drops local rows that belong to a different room than the one on screen. */
function dropForeignChatMessages(messages: UiMessage[], chatId: string | null): UiMessage[] {
  if (!chatId || !messages.some((message) => message.chatId && message.chatId !== chatId)) return messages;
  return messages.filter((message) => !message.chatId || message.chatId === chatId);
}

function upsertLiveMessage(messages: UiMessage[], text: string, streaming: boolean, runId?: string): UiMessage[] {
  const index = messages.findIndex((item) => item.id === "one-live-response");
  const message: UiMessage = { id: "one-live-response", role: "assistant", text, streaming,
    intellectUiMessageId: messages[index]?.intellectUiMessageId ?? `one-ui:${uid()}`,
    continuationRunId: runId ?? messages[index]?.continuationRunId };
  if (index < 0) return [...messages, message];
  return messages.map((item, itemIndex) => itemIndex === index ? message : item);
}

function statusLabel(
  status: OneTaskProjection["status"]["value"],
  locale: "ko" | "en",
  canonicalStatus?: OneTaskProjection["canonicalStatus"],
  canonicalInterruption?: OneTaskProjection["canonicalInterruption"],
): string {
  if (canonicalStatus === "partial") return tFor(locale, "one.shell.status.partial");
  if (status === "failed" && canonicalStatus === "failed" && canonicalInterruption === "app_closed") return tFor(locale, "one.shell.status.interrupted");
  const labelKeys = {
    waiting: "one.shell.status.waiting",
    working: "one.shell.status.working",
    decision_required: "one.shell.status.decision_required",
    completed: "one.shell.status.completed",
    failed: "one.shell.status.failed",
    stopped: "one.shell.status.stopped",
  } as const;
  return tFor(locale, labelKeys[status]);
}

function briefingSignature(briefing: DisplayBriefing): string {
  return [
    briefing.kind,
    briefing.taskId ?? "none",
    briefing.proactive?.candidateId ?? "no-proactive-candidate",
    briefing.evidence.join("|"),
  ].join(":");
}

function oneMemoryUseOnceTargetKey(target: OneMemoryUseOnceTarget): string {
  return [target.chatId, target.expectedTaskId ?? "conversation", target.expectedTaskVersion ?? "none"].join(":");
}

function safeBriefingSnapshot(value: OneBriefingSnapshot | null): OneBriefingSnapshot | null {
  if (!value || value.contractVersion !== ONE_BRIEFING_CONTRACT_VERSION) return null;
  if (!Number.isFinite(Date.parse(value.evaluatedAt))) return null;
  if (value.candidate && !isOneProactiveBriefing(value.candidate)) return null;
  return value;
}

function readBriefingDismissal(signature: string): number | null {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(BRIEFING_DISMISS_KEY) ?? "{}") as Record<string, unknown>;
    const expiresAt = parsed[signature];
    return typeof expiresAt === "number" && expiresAt > Date.now() ? expiresAt : null;
  } catch {
    return null;
  }
}

function writeBriefingDismissal(signature: string): number {
  const expiresAt = Date.now() + BRIEFING_DISMISS_MS;
  try {
    const raw = JSON.parse(window.localStorage.getItem(BRIEFING_DISMISS_KEY) ?? "{}") as Record<string, unknown>;
    const active = Object.fromEntries(Object.entries(raw).filter(([, value]) => typeof value === "number" && value > Date.now()));
    window.localStorage.setItem(BRIEFING_DISMISS_KEY, JSON.stringify({ ...active, [signature]: expiresAt }));
  } catch {
    // The in-memory dismissal below still prevents immediate reappearance.
  }
  return expiresAt;
}

/**
 * 마지막으로 열어 본 One 대화. 앱을 껐다 켜거나 다른 화면에 다녀와도 그 대화로 돌아온다.
 * "새 대화"를 누르면 지워져 홈에서 시작한다 — 사용자가 명시적으로 바꾼 것이기 때문이다.
 *
 * ★ 왜 필요한가: One 은 열 때마다 항상 홈(빈 대화)에서 시작했고,
 *   돌아갈 대화를 고르는 길도 없어서 "켤 때마다 기존 대화가 날아간다" 로 보였다.
 */
const LAST_ONE_CONVERSATION_KEY = "agentlas.one.lastConversationId";

type OneRailMode = "organisation" | "sessions" | "settings" | "mail";

/** 세션 목록의 한 줄. 대화가 주인이고, 작업은 그 줄에 붙는 상태다. */
interface OneSessionRow {
  kind: "chat" | "task";
  key: string;
  chat: Chat | null;
  task: OneTaskProjection | null;
  sortAt: string;
}

/** 마지막으로 본 레일 탭. 조직도와 세션 목록 사이를 오갈 때 매번 되돌아가지 않게 한다. */
const LAST_ONE_RAIL_MODE_KEY = "agentlas.one.railMode";

function readLastRailMode(): OneRailMode {
  try {
    const value = window.localStorage.getItem(LAST_ONE_RAIL_MODE_KEY);
    // "mail" is honoured only while the mailbox exists (OneShell leaves the tab otherwise).
    return value === "sessions" || value === "mail" ? value : "organisation";
  } catch {
    return "organisation";
  }
}

function rememberRailMode(mode: OneRailMode): void {
  // 설정은 잠시 들르는 곳이지 머무는 탭이 아니다 — 기억하지 않는다.
  if (mode === "settings") return;
  try { writeAppUiPreference("oneRailMode", mode); } catch { /* 저장소를 못 써도 화면은 돈다 */ }
}

/*
 * 대화 줄에 붙는 이름 — **누구와 한 대화인지**다.
 * 상태 문구("결과 확인")가 아니라 이름을 쓴다: 단톡방이면 방 이름, 한 명이면 그 자리에
 * 앉은 에이전트의 **표시 이름**(고유 식별자가 아니라 사용자가 바꿀 수 있는 이름),
 * 그 밖에는 One.
 *
 * 자리가 비었거나 에이전트가 나갔어도 이름을 만든다 — 이름을 못 만든다고 세션을 못 열게
 * 하면 안 된다. 보관된 자리도 이름은 남는다.
 */
/** 한 칸이 사라질 만큼 끌지는 못하게 한다. */
function clampSplitRatio(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.min(80, Math.max(20, Math.round(value)));
}

function seatLabelForChat(
  chat: Chat,
  taskforces: OneTaskforce[],
  org: OneOrgState | null,
  locale: "ko" | "en",
  oneName = "One",
): string {
  const taskforce = taskforces.find((item) => item.chatId === chat.id);
  if (taskforce) return taskforce.title.trim() || (locale === "ko" ? "단톡방" : "Group");
  const member = org?.members.find((item) => item.installedAgentId === chat.agentId);
  if (member) {
    const name = (locale === "ko" ? member.displayName : member.nameEn || member.displayName).trim();
    if (name) return name;
  }
  // 좌석 표시 스냅샷(I2) — 방이 해체되거나 팀원이 삭제돼 위 파생이 전부 실패해도,
  // 세션이 쓰는 시점에 적어 둔 라벨만으로 스스로를 설명한다(좌석 테이블 조인 없음, I8).
  const snapshot = chat.seatLabel?.trim();
  if (snapshot) {
    return chat.seatKind === "group" && locale === "ko" ? `${snapshot} (해체됨)` : chat.seatKind === "group" ? `${snapshot} (dissolved)` : snapshot;
  }
  return oneName;
}

function directSessionAgentId(chat: Chat): string | null {
  const agentId = chat.agentId?.trim() || null;
  if (
    chat.seatKind !== "solo"
    || chat.seatId === "seat_one"
    || agentId === "one"
    || agentId === "builtin-agentlas-one"
  ) return null;
  return agentId;
}

/** 두 ISO 시각 중 늦은 쪽. 세션 목록 정렬 키에 로컬 보냄 표식을 겹칠 때 쓴다. */
function latestIso(base: string, bump: string | undefined): string {
  return bump && bump > base ? bump : base;
}

function isOneOwnedSession(chat: Chat, taskforces: OneTaskforce[]): boolean {
  if (chat.seatKind === "group" || taskforces.some((taskforce) => taskforce.chatId === chat.id)) return false;
  const agentId = chat.agentId?.trim() || "";
  return chat.seatId === "seat_one" || agentId === "one" || agentId === "builtin-agentlas-one";
}

function directSessionUnavailable(chat: Chat, org: OneOrgState | null): boolean {
  const agentId = directSessionAgentId(chat);
  if (!agentId || !org) return false;
  const member = org.members.find((item) => item.installedAgentId === agentId);
  return !member || Boolean(member.archivedAt);
}

function rememberLastOneConversation(chatId: string | null): void {
  try {
    if (chatId) window.localStorage.setItem(LAST_ONE_CONVERSATION_KEY, chatId);
    else window.localStorage.removeItem(LAST_ONE_CONVERSATION_KEY);
  } catch {
    /* 저장소를 못 쓰는 환경에서는 기억하지 않을 뿐, 화면은 그대로 돈다. */
  }
}

function readLastOneConversation(): string | null {
  try {
    const value = window.localStorage.getItem(LAST_ONE_CONVERSATION_KEY);
    return value && value.trim() ? value : null;
  } catch {
    return null;
  }
}

export function OneShell() {
  const params = useSearchParams();
  return params.get("personal") === "1" ? <PersonalOneWorkspace detached={params.get("companion") === "1"} /> : <OneSessionsShell />;
}

/**
 * Reads that every pane of a Space needs the same way (the organisation, the Taskforce list, the profile, the running chats):
 * panes that ask in the same moment share ONE read instead of one each.
 */
const sharedPaneReads = new Map<string, Promise<unknown>>();
function readSharedOnce<T>(key: string, read: () => Promise<T>): Promise<T> {
  const live = sharedPaneReads.get(key) as Promise<T> | undefined;
  if (live) return live;
  const next = read().finally(() => { sharedPaneReads.delete(key); });
  sharedPaneReads.set(key, next);
  return next;
}

/**
 * Where this conversation view reads "what is open" and how it moves (Agentlas 2.0 H1). On the One route it is the URL
 * (`/one?chat=`, `/one?task=`), exactly as before. The seam exists so the same view can later sit in a Space pane, where
 * "open" comes from the pane and moving changes that pane's tab.
 */
export interface OneNav {
  openChat(chatId: string): void;
  openTask(taskId: string): void;
  home(how: "replace" | "push"): void;
  /** True while this view's own route is the screen the person is on (read at call time, never cached). */
  hostRoute(): boolean;
}

function useOneRouteNav(router: ReturnType<typeof useRouter>): OneNav {
  return useMemo<OneNav>(() => ({
    openChat: (chatId) => router.replace(`/one?chat=${encodeURIComponent(chatId)}`),
    openTask: (taskId) => router.replace(`/one?task=${encodeURIComponent(taskId)}`),
    home: (how) => (how === "push" ? router.push("/one") : router.replace("/one")),
    hostRoute: () => window.location.pathname.startsWith("/one"),
  }), [router]);
}

/**
 * One conversation as a pane of Home's Space (Agentlas 2.0 H1, decision): the same view the One screen draws, without the rail,
 * the settings screens and the mail view. "Open" comes from the pane (`chatId`), a move goes back to the pane (`onOpenChat`: the tab
 * shows another chat; `onOpenTask`: the Work surface takes it; `onClose`: the pane has no "home" to go to). An embedded view reads
 * only its own chat plus the few shared reads it needs, runs no 5 s refresh and does not touch the One screen's own memory.
 */
export interface OneEmbed {
  chatId: string;
  /** The pane that has the keyboard; the others do not answer the document's key presses. */
  focused: boolean;
  onOpenChat(chatId: string): void;
  onOpenTask(taskId: string): void;
  onClose(): void;
  /** The first message a New chat start screen held for this chat: sent once when the room is ready (absent = nothing to send). */
  startPrompt?: string | null;
}

/** Drafts the One composer keeps per conversation (memory + session storage); Space calls this for chats that are gone. */
export function forgetOneComposerDrafts(chatIds: Iterable<string>): void {
  for (const id of chatIds) {
    oneComposerDraftCache.delete(`chat:${id}`);
    removeComposerDraft(`${ONE_COMPOSER_DRAFT_STORAGE_PREFIX}chat:${id}`);
  }
}

export function OneEmbeddedShell({ embed }: { embed: OneEmbed }) {
  return <OneSessionsShell embed={embed} />;
}

function OneSessionsShell({ embed }: { embed?: OneEmbed } = {}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const embedded = embed !== undefined;
  const embedRef = useRef(embed);
  embedRef.current = embed;
  const embedFocused = embed?.focused ?? true;
  const embedFocusedRef = useRef(embedFocused);
  embedFocusedRef.current = embedFocused;
  const routeNav = useOneRouteNav(router);
  const embedNav = useMemo<OneNav>(() => ({
    openChat: (chatId) => embedRef.current?.onOpenChat(chatId),
    openTask: (taskId) => embedRef.current?.onOpenTask(taskId),
    home: () => embedRef.current?.onClose(),
    // A pane has no "One route" to be pulled back to: the team-preflight finishers must not move a pane to a task.
    hostRoute: () => false,
  }), []);
  const nav = embedded ? embedNav : routeNav;
  // A pane of Space never writes the One screen's "last conversation".
  const rememberLast = embedded ? ((_chatId: string | null) => undefined) : rememberLastOneConversation;
  const selectedTaskId = embedded ? null : searchParams.get("task");
  const selectedConversationId = embedded ? embed.chatId : searchParams.get("chat");
  const { locale, setPref } = useT();
  const configuredOneLocale: OneConversationLocale = locale === "ko" ? "ko" : "en";
  const appLocale = configuredOneLocale;
  const composerDraftKey = selectedTaskId
    ? `task:${selectedTaskId}`
    : selectedConversationId
      ? `chat:${selectedConversationId}`
      : "new";
  const initialComposerDraftRef = useRef<OneComposerDraftCache | null>(null);
  if (initialComposerDraftRef.current === null) initialComposerDraftRef.current = readOneComposerDraft(composerDraftKey);
  const composerDraftKeyRef = useRef(composerDraftKey);
  const [loaded, setLoaded] = useState(false);
  const [projections, setProjections] = useState<OneTaskProjection[]>([]);
  const [conversations, setConversations] = useState<Chat[]>([]);
  // 세션 목록 순서: 보낸 순간 그 프레임에 올리는 로컬 표식과,
  // 목록 위에 포인터가 있는 동안 잡아 두는 순서. 메신저처럼 누르려는 줄이 손 밑에서 도망가지 않는다.
  const [sessionActivityBumps, setSessionActivityBumps] = useState<Record<string, string>>({});
  const [sessionOrderHold, setSessionOrderHold] = useState<string[] | null>(null);
  const taskforcesForListRef = useRef<OneTaskforce[]>([]);
  const [selected, setSelected] = useState<OneTaskProjection | null>(null);
  const [conversation, setConversation] = useState<Chat | null>(null);
  const [activeThreadChat, setActiveThreadChat] = useState<Chat | null>(null);
  const [activeChatIds, setActiveChatIds] = useState<string[]>([]);
  const [confirmations, setConfirmations] = useState<PendingConfirmation[]>([]);
  // A list read that started before an answer must not bring that answered card back (lib/confirmation-answer-fence).
  const answeredConfirmationsRef = useRef(createConfirmationAnswerFence());
  // 사이드바 실행 신호(실시간 방송, 사용자 대기 제외): 작은 점 = 지금 실행, 혜성 = 실행 + 살아 있는 목표.
  const { running: liveRunningChatIds, spinning: spinningChatIds } = useOneRunSignals(activeChatIds, confirmations);
  const [keyRequestSheet, setKeyRequestSheet] = useState<McpRunKeyRequest | null>(null);
  const [committedAnswers, setCommittedAnswers] = useState<CommittedQuestionAnswer[]>([]);
  /**
   * "항상 승인"을 받은 대화들. 저장소는 승인 채널 셋이 공유한다 — 결정 시트에서 준
   * 허락이 런타임 도구 승인 카드에도 그대로 적용돼야 "항상"이 말 그대로가 된다.
   */
  const [alwaysApprovedChats, setAlwaysApprovedChats] = useState<readonly string[]>(alwaysApprovedChatIds);
  const manualAlwaysApprovalRef = useRef(new Set<string>());
  useEffect(() => subscribeAlwaysApproved(setAlwaysApprovedChats), []);
  const [updaterState, setUpdaterState] = useState<UpdaterState | null>(null);
  const [mobileStatus, setMobileStatus] = useState<MobileBridgeRuntimeStatus | null>(null);
  const [oneProfile, setOneProfile] = useState<OneProfile | null>(null);
  const [oneOrgState, setOneOrgState] = useState<OneOrgState | null>(null);
  const [taskforces, setTaskforces] = useState<OneTaskforce[]>([]);
  taskforcesForListRef.current = taskforces;
  const [taskforceDialogOpen, setTaskforceDialogOpen] = useState(false);
  const [taskforceEditingId, setTaskforceEditingId] = useState<string | null>(null);
  const [taskforceBusy, setTaskforceBusy] = useState(false);
  const [createAgentOpen, setCreateAgentOpen] = useState(false);
  const [createAgentSeed, setCreateAgentSeed] = useState<OneCreateAgentSeed | null>(null);
  const [editMemberTarget, setEditMemberTarget] = useState<OneEditMemberTarget | null>(null);
  /*
   * 통합 편집 창이 조직도에 열어 달라고 요청하는 부속 화면(도구 설정·담당 교체).
   * 창을 하나로 합치면서 이 두 화면의 진입점이 사라졌기 때문에, 요청을 여기로 올려 보낸다.
   */
  const [orgSheetRequest, setOrgSheetRequest] = useState<{ token: number; kind: "tools" | "replace"; memberId: string } | null>(null);
  // Org chart requests (staff sheet, add picker) take tokens from this counter. It never restarts, even after a request
  // is spent and cleared — a mounted chart compares against its last token.
  const orgSheetSerial = useRef(0);
  /** One 자신을 고치는 창. 팀원 편집과 같은 창을 쓴다. */
  const [editOneTarget, setEditOneTarget] = useState<OneEditSelfTarget | null>(null);
  const [oneEditorOpen, setOneEditorOpen] = useState(false);
  const oneEditorNavigating = useRef(false);
  const createAgentSeedTokenRef = useRef(0);
  const [agentPickerRequest, setAgentPickerRequest] = useState<{
    token: number;
    source: "my" | "cloud" | "hub";
  }>();
  const [failureFocus, setFailureFocus] = useState<FailureEventUi | null>(null);
  const [computerHistory, setComputerHistory] = useState<ComputerHistoryState | null>(null);
  const [historyClearConfirmOpen, setHistoryClearConfirmOpen] = useState(false);
  const [historyClearBusy, setHistoryClearBusy] = useState(false);
  const [oneMemory, setOneMemory] = useState<OneMemoryState | null>(null);
  const [oneMemoryMap, setOneMemoryMap] = useState<OneMemoryMapSnapshot | null>(null);
  const [homeMemoryMapOpen, setHomeMemoryMapOpen] = useState(false);
  const [armedOneMemoryUseOnce, setArmedOneMemoryUseOnce] = useState<ArmedOneMemoryUseOnce | null>(null);
  const [oneSuggestions, setOneSuggestions] = useState<OneSuggestionState | null>(null);
  const [oneValueClosures, setOneValueClosures] = useState<OneValueClosureState | null>(null);
  const [oneWeeklyReflection, setOneWeeklyReflection] = useState<OneWeeklyReflectionSnapshotV1 | null>(null);
  const [oneExperienceReuse, setOneExperienceReuse] = useState<OneExperienceReuseState | null>(null);
  const [oneImprovementProofs, setOneImprovementProofs] = useState<OneImprovementProofReadState | null>(null);
  const [oneIntroState, setOneIntroState] = useState<OneFeatureIntroState | null>(null);
  const [oneActivationState, setOneActivationState] = useState<OneActivationState | null>(null);
  const [briefingSnapshot, setBriefingSnapshot] = useState<OneBriefingSnapshot | null>(null);
  const [briefingActionBusy, setBriefingActionBusy] = useState(false);
  const [teamPreflight, setTeamPreflight] = useState<OneTeamPreflightProposal | null>(null);
  // PRD §4.14 — 제안 만료는 시각으로 결정되므로, 화면도 시간이 지나는 것을 알아야 한다.
  // 제안이 떠 있는 동안에만 도는 가벼운 틱이다(없으면 만료된 카드가 계속 눌린다).
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [teamPreflightBusy, setTeamPreflightBusy] = useState(false);
  const [pendingTeamPrompt, setPendingTeamPrompt] = useState<PendingTeamPrompt | null>(null);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const historyPageRef = useRef<{ chatId: string | null; generation: number; initialized: boolean;
    hasOlder: boolean; cursor: import("@shared/types").ChatMessagesCursor | null; loadedOlder: boolean; pending: boolean;
    error: boolean }>({ chatId: null, generation: 0, initialized: false, hasOlder: false, cursor: null,
      loadedOlder: false, pending: false, error: false });
  const [historyPageEpoch, setHistoryPageEpoch] = useState(0);
  async function readOneShellHistory(api: NonNullable<ReturnType<typeof ipc>>, chatId: string) {
    if (typeof api.chats.messagesPage !== "function") return readOneChatHistory(api, chatId);
    const owner = historyPageRef.current;
    const generation = owner.generation;
    const page = await readOneChatHistoryPage(api, chatId);
    if (activeThreadChatIdRef.current === chatId) {
      const meta = historyPageRef.current;
      if (meta === owner && meta.generation === generation && meta.chatId === chatId
        && (!meta.initialized || !meta.cursor || page.messages.length === 0)) {
        meta.initialized = true;
        meta.hasOlder = page.hasOlder;
        meta.cursor = oneChatHistoryCursor(page.messages);
        if (!page.messages.length) meta.loadedOlder = false;
        setHistoryPageEpoch(current => current + 1);
      }
    }
    return page.messages;
  }
  function mergeOneShellHistory(current: readonly UiMessage[], durable: readonly UiMessage[]): UiMessage[] {
    const base = mergeDurableChatCatchup(current, durable);
    const meta = historyPageRef.current;
    if (!meta.loadedOlder || !durable.length) return base;
    const all = mergeOneChatHistory(current.filter(message => message.durableMessageId), durable, "newest");
    const boundary = all.findIndex(message => message.id === durable[0].id);
    return mergeOneChatHistory(boundary > 0 ? all.slice(0, boundary) : [], base, "newest");
  }
  const [rejectedGoalDirection, setRejectedGoalDirection] = useState<{
    chatId: string; goalId: string; messageId: string; runId: string;
  } | null>(null);
  const oneChatFileGroupsRef = useRef(new Map<string, ChatFileItem[]>());
  const [surface, setSurface] = useState<OneSurfaceManifestV1 | null>(null);
  // One and Work share the same main-owned generated-app preview. One keeps
  // only the verified descriptor here; the native WebContentsView belongs to
  // the Outputs rail so chat remains the primary conversation surface.
  const [oneLiveAppPreview, setOneLiveAppPreview] = useState<OneLiveAppPreview | null>(null);
  const [receipt, setReceipt] = useState<InvocationRunReceipt | null>(null);
  const [busy, setBusy] = useState(false);
  const [activity, setActivity] = useState<OneActivityState>(() => initialOneActivityState());
  const [liveRunPrompt, setLiveRunPrompt] = useState<{ runId: string; text: string } | null>(null);
  // Main must classify/prepare a turn before it can issue a runtime run id.
  // This is a real, observable phase, but it is not "Run in progress" and it
  // has no execution events yet. Keeping it separate prevents the previous
  // answer's Activity from being falsely re-labelled as the new run.
  const [preflightPrompt, setPreflightPrompt] = useState<{ id: string; text: string; startedAt: number } | null>(null);
  // Projection refreshes are intentionally allowed while a run is active. Keep
  // the dispatch prompt in a separate state lane so an older receipt refresh
  // cannot briefly replace a just-submitted turn with the prior run's Activity.
  const [dispatchRunPrompt, setDispatchRunPrompt] = useState<{ runId: string; text: string } | null>(null);
  // State, unlike a ref, participates in rendering. It lets the view reject
  // a late receipt from run N while run N+1 is live even if that receipt lands
  // between React state batches.
  const [activityStateRunId, setActivityStateRunId] = useState<string | null>(null);
  /**
   * Every settled run of this conversation, projected from the ledger — one
   * "Worked for Ns" block per turn. The live run is *not* here; it lives in
   * `activity` until it settles and the ledger is re-read.
   */
  const [threadRuns, setThreadRuns] = useState<OneThreadRunBlock[]>([]);
  const threadRunsRef = useRef(threadRuns);
  threadRunsRef.current = threadRuns;
  const threadRunsChatIdRef = useRef<string | null>(null);
  // The output props and their owner must commit together. Selection changes
  // render before the thread effect clears the previous room's activity.
  const [outputThreadChatId, setOutputThreadChatId] = useState<string | null>(null);
  // React can paint the busy shell before its dispatch state batch is visible.
  // These refs make that first paint belong to the new run, rather than briefly
  // borrowing the prior answer's Activity and elapsed clock.
  const dispatchRunPromptRef = useRef<{ runId: string; text: string } | null>(null);
  /** Recovery run ids already started once; a recovery id is never started twice (see the auto-recovery effect). */
  const attemptedRecoveryRunIdsRef = useRef(new Set<string>());
  const activeRunStartedAtRef = useRef<number | null>(null);
  const activityChatIdRef = useRef<string | null>(null);
  // Durable receipts may arrive after a newer turn has already begun. Keep the
  // run which owns the visible Activity separate from the event subscription:
  // a completed receipt is useful after its run ends, but must never overwrite
  // the next turn's fresh Activity or elapsed timer.
  const activityRunIdRef = useRef<string | null>(null);
  // Every runtime invocation starts its event sequence at one. Preserve the
  // event owner's run ID so a late durable receipt cannot make fresh events
  // look like duplicates of the previous run.
  const activityEventRunIdRef = useRef<string | null>(null);
  // Each entry belongs to exactly one conversation (Main queues steers per chat). The strip and
  // the "it started" hand-off read only the visible conversation's entries; a chat-less list let
  // one room's "다음 지시" show in every room and be inserted as a user bubble wherever the next
  // run attached (production X/Threads/YouTube rooms,).
  const [queuedSteers, setQueuedSteers] = useState<Array<{ id: string; text: string; chatId: string }>>([]);
  // Read by the active-chat listener, which must not re-subscribe on every queue change.
  const queuedSteersRef = useRef(queuedSteers);
  queuedSteersRef.current = queuedSteers;
  // Runs whose terminal this screen already settled: Main can still list one as
  // active for a moment (cancelling), and attaching to it hides the next run.
  const settledRunIdsRef = useRef<Set<string>>(new Set());
  /** 확정된 답의 이어가기를 이 화면에서 이미 시도한 (대화:질문) — 같은 열기의 중복 호출을 접는다. */
  const oneCommittedContinuationAttemptRef = useRef<Set<string>>(new Set());
  // Runs whose invoke.run call has not answered yet (Main is still admitting them).
  const admittingRunIdsRef = useRef<Set<string>>(new Set());
  // Set by the active-chat listener below; settleRun asks it to follow a next turn.
  const followActiveRunRef = useRef<(chatId: string) => void>(() => undefined);
  // The "saved, continues after the current run" notice describes the queue; it
  // is withdrawn once the queued direction's run is on screen.
  const steerQueuedNoticeRef = useRef<string | null>(null);
  const [preflightSteerReceipts, setPreflightSteerReceipts] = useState<import("@shared/one-preflight-steers").OnePreflightSteerReceipt[]>([]);
  const [preflightFenceStatus, setPreflightFenceStatus] = useState<OnePreflightFenceStatus | null>(null);
  const preflightSubmissionRef = useRef<{ submissionId: string; chatId: string; ready?: Promise<void> } | null>(null);
  const preflightSubmissionGenerationRef = useRef(0);
  // cancelActiveRun is declared before showFirstSends: it reads it through this ref.
  const showFirstSendsRef = useRef<(chatId: string | null) => void>(() => undefined);
  const [localFollowupIntents, setLocalFollowupIntents] = useState<OneFollowupIntent[]>([]);
  const unconfirmedFollowupCapturesRef = useRef(new Map<string, OneFollowupIntent>());
  function readLocalFollowupIntents(chatId: string): OneFollowupIntent[] {
    const saved = readOneFollowupOutbox(window.localStorage, chatId);
    // A release write may succeed while its readback fails. Keep this view's
    // unconfirmed capture visible until an explicit recovery confirms it.
    return [...saved.map(item => unconfirmedFollowupCapturesRef.current.has(item.intentId)
      ? { ...item, capturePending: true, autoDeliveryPaused: true } : item),
      ...[...unconfirmedFollowupCapturesRef.current.values()]
        .filter(item => item.chatId === chatId && !saved.some(row => row.intentId === item.intentId))];
  }
  // Sends Main has not taken yet (one-first-send-outbox): drawn in the transcript and resumed after a reload.
  const [firstSends, setFirstSends] = useState<FirstSendEntry[]>([]);
  // Driven by a submit of this renderer right now; never resumed underneath it.
  const liveFirstSendIdsRef = useRef(new Set<string>());
  // Created or resumed by this renderer session: settled by their own outcome, never auto-resumed a second time.
  const sessionFirstSendIdsRef = useRef(new Set<string>());
  const [delayedFollowupIds, setDelayedFollowupIds] = useState<ReadonlySet<string>>(() => new Set());
  const [currentTurnFollowups, setCurrentTurnFollowups] = useState<Array<{ intent: OneFollowupIntent; receipt: import("@shared/types").InvocationCurrentTurnSteerReceipt }>>([]);
  const [heldFollowupRecovery, setHeldFollowupRecovery] = useState<InvocationSteerRecovery[]>([]);
  const locallyStoppedFollowupIdsRef = useRef(new Set<string>());
  const terminalFollowupIdsRef = useRef(new Set<string>());
  const followupDeliveryNoticeRef = useRef<{ chatId: string; text: string } | null>(null);
  const followupRefreshesRef = useRef(new Map<string, ReturnType<typeof createCoalescedRefresh<undefined>>>());
  const currentTurnDeliveriesRef = useRef(new Map<string, Promise<void>>());
  const currentTurnBackoffRef = useRef(new Map<string, { failures: number; nextAt: number }>());
  const followupBridgesRef = useRef(new Map<string, ReturnType<typeof ipc>>());
  // Instructions typed while the run is still being prepared (no runId yet).
  // They join the queue strip at once and reach Main as steers the moment the
  // run exists — Codex queues a message typed during the model's first
  // processing the same way; dropping it (measured) is not parity.
  const pendingSteersRef = useRef<Array<{ id: string; text: string }>>([]);
  // A running One turn accepts the next instruction directly; never revive an
  // obsolete two-step steering draft from an earlier app version.
  const [stagedSteer, setStagedSteerState] = useState<string | null>(null);
  const [autoRecovery, setAutoRecovery] = useState<
    | { phase: "recovering"; attempt: number; diagnosis: string }
    | { phase: "stopped"; reason: string; diagnosis: string }
    | null
  >(null);
  // Per-conversation recovery budget. `judgedRunIds` makes the decision
  // idempotent so re-renders can never spend an attempt twice.
  const autoRecoveryRef = useRef<{
    chatId: string | null;
    goal: string;
    originalRunId: string | null;
    recoveryRunId: string | null;
    attemptsSpent: number;
    previousFingerprint: string | null;
    judgedRunIds: Set<string>;
  }>({
    chatId: null,
    goal: "",
    originalRunId: null,
    recoveryRunId: null,
    attemptsSpent: 0,
    previousFingerprint: null,
    judgedRunIds: new Set(),
  });
  // A stop that waits for the situation to change (shared/one-auto-recovery.ts oneRecoveryStopWaitsForChange): chat -> the failed run.
  // Main tells the screen with store change `one-recovery` when a sign-in, a detected runtime or a restored connection came after the
  // stop; the run is then judged again (Main counts only the attempts of the new situation). The tick re-runs the recovery effect.
  const recoveryWaitRunsRef = useRef(new Map<string, string>());
  const [recoveryWakeTick, setRecoveryWakeTick] = useState(0);
  // An admission refusal is not a failed model run. Projection refresh may
  // resurrect an older receipt: never recover it on behalf of the refused turn.
  // An accepted user turn or a verified newer run (including manual Goal resume)
  // releases the fence. It never blocks an explicit user action.
  const admissionRecoveryFenceRef = useRef(new Map<string, { runId: string; accepted: boolean; notice: string; rejectedAt: number }>());
  // An IPC rejection is not proof that Main rejected admission. Keep the
  // original identity until its exact receipt is observed; a fresh send must
  // never silently turn the same instruction into a second provider run.
  const uncertainAdmissionRef = useRef(new Map<string, string>());
  const [runStartedAt, setRunStartedAt] = useState<number | null>(null);
  const [messageReply, setMessageReply] = useState<MessageReply | null>(null);
  const composerHandleRef = useRef<OneComposerInputHandle>(null);
  const composerValueRef = useRef(initialComposerDraftRef.current.composer);
  const [composerHasText, setComposerHasText] = useState(Boolean(initialComposerDraftRef.current.composer.trim()));
  const composer = composerValueRef.current;
  const onComposerValueChange = useCallback((next: string, key: string) => {
    composerValueRef.current = next;
    composerDraftKeyRef.current = key;
    setComposerHasText(Boolean(next.trim()));
    // The "@" list opens from the person's typing only: a draft put back when a chat is reopened (the box has no focus) does not pop it open.
    const mention = document.activeElement === composerInputRef.current ? trailingMention(next) : null;
    setAgentPickerOpen(isMentionOpen(next) && mention !== null);
    setMentionQuery((current) => (mention ? (current === mention.query ? current : mention.query) : (current === null ? current : null)));
  }, []);
  function setComposer(next: string | ((current: string) => string)) {
    if (composerHandleRef.current) {
      composerHandleRef.current.setValue(next);
      return;
    }
    const resolved = typeof next === "string" ? next : next(composerValueRef.current);
    writeOneComposerDraft(composerDraftKeyRef.current, { composer: resolved });
    onComposerValueChange(resolved, composerDraftKeyRef.current);
  }
  function setStagedSteer(next: string | null) {
    writeOneComposerDraft(composerDraftKeyRef.current, { stagedSteer: next });
    setStagedSteerState(next);
  }
  const [availableAgents, setAvailableAgents] = useState<InstalledAgent[]>([]);
  const [inventoryLoading, setInventoryLoading] = useState(true);
  const [cloudListings, setCloudListings] = useState<MarketplaceListing[]>(() => readViewData<MarketplaceListing[]>("dashboard.cloud-listings")?.value ?? []);
  const [hubBookmarks, setHubBookmarks] = useState<HubAgentBookmark[]>(() => readViewData<HubAgentBookmark[]>("dashboard.hub-bookmarks")?.value ?? []);
  /* 미로그인과 "빈 계정"은 다른 상태다(D-10). Cloud/Hub 빈 목록을 로그인
     안내로 구분하기 위한 세션 신호 — 조회 실패는 사실로 승격하지 않고
     "모름(null)"으로 남겨 기존 빈 상태 문구를 유지한다. */
  const [accountSignedIn, setAccountSignedIn] = useState<boolean | null>(null);
  const reconcileLegacyPreflightSteer = useCallback(async (
    chatId: string, bridge = ipc(),
  ): Promise<void> => {
    const fence = readOneUncertainPreflightSteer(chatId);
    if (!fence) {
      if (activeThreadChatIdRef.current === chatId) setPreflightFenceStatus(null);
      return;
    }
    if (activeThreadChatIdRef.current === chatId) setPreflightFenceStatus({ chatId, reason: "checking" });
    if (!bridge) {
      if (activeThreadChatIdRef.current === chatId) setPreflightFenceStatus({ chatId, reason: "unavailable" });
      return;
    }
    try {
      const receipt = await waitForOneFollowupDelivery(bridge.invoke.preflightSteerReceipt({
        steerId: fence.steerId, submissionId: fence.submissionId, chatId,
      }));
      if (activeThreadChatIdRef.current !== chatId
        || readOneUncertainPreflightSteer(chatId)?.steerId !== fence.steerId) return;
      if (!receipt) {
        // Null cannot exclude a delayed acceptance from an earlier IPC.
        setPreflightFenceStatus({ chatId, reason: "absent" });
        return;
      }
      if (receipt.steerId !== fence.steerId || receipt.submissionId !== fence.submissionId
        || receipt.chatId !== chatId
        || await waitForOneFollowupDelivery(onePreflightTextDigest(receipt.userPrompt)) !== fence.textDigest) {
        setPreflightFenceStatus({ chatId, reason: "mismatch" });
        return;
      }
      setPreflightSteerReceipts((current) => [
        ...current.filter((item) => item.steerId !== receipt.steerId), receipt,
      ]);
      if (receipt.status === "queued" || receipt.status === "attached") {
        clearOneUncertainPreflightSteer(fence);
        setComposer((current) => current === receipt.userPrompt ? "" : current);
        setPreflightFenceStatus(null);
      } else if (receipt.status === "held" || receipt.status === "cancelled") {
        // The row is terminal and cannot auto-dispatch. The person keeps the
        // draft and may explicitly decide on a fresh instruction.
        clearOneUncertainPreflightSteer(fence);
        setPreflightFenceStatus(null);
        setActionNotice(receipt.status === "held"
          ? (appLocale === "ko" ? "추가 지시를 전달하지 못했습니다. 작성한 글은 그대로이니 필요하면 다시 보내 주세요."
            : "The follow-up was not delivered. Your draft is unchanged; send it again if you still need it.")
          : (appLocale === "ko" ? "추가 지시가 취소되었습니다. 작성한 글은 그대로입니다."
            : "The follow-up was cancelled. Your draft remains."));
      } else {
        setPreflightFenceStatus({ chatId, reason: "claimed" });
      }
    } catch {
      if (activeThreadChatIdRef.current === chatId) setPreflightFenceStatus({ chatId, reason: "unavailable" });
    }
  }, [appLocale]);

  const deliverCustodiedCurrentTurnFollowup = useCallback((intent: OneFollowupIntent, bridge: ReturnType<typeof ipc>, explicitResume = false) => {
    if (intent.followupCustodyVersion !== 2 || !bridge || !intent.currentTurnRunId || currentTurnDeliveriesRef.current.has(intent.intentId)) return;
    if ((locallyStoppedFollowupIdsRef.current.has(intent.intentId) || intent.autoDeliveryPaused || intent.capturePending || intent.requiresReprepare)
      && !(explicitResume && intent.deliveryObserved)) return;
    // The room's 3 s outbox tick re-entered here for every failure. After an app restart the
    // run stays owned by the previous process, so Main refused each attempt
    // (`invocation_owner_unavailable`) — 1,260 refusals in one day in Youtube launch,.
    // Back off per intent and stop automatic delivery once the refusal is definitive.
    const backoff = currentTurnBackoffRef.current.get(intent.intentId);
    if (backoff && Date.now() < backoff.nextAt) return;
    const task = (async () => {
      try {
        // Issue each captured gesture immediately. Main's durable identity makes
        // a repeated IPC read the same receipt; it never repeats native dispatch.
        if (!intent.deliveryObserved) {
          if (typeof bridge.invoke.followupCustodyVersion !== "function"
            || await waitForOneFollowupDelivery(bridge.invoke.followupCustodyVersion()) !== 2) {
            throw new Error("one_followup_custody_unavailable");
          }
          // Stop may have arrived during capability negotiation. Never send a
          // stale captured callback after its original has been paused.
          const saved = readOneFollowupOutbox(window.localStorage, intent.chatId).find(item => item.intentId === intent.intentId);
          if (!saved || saved.autoDeliveryPaused || saved.capturePending
            || locallyStoppedFollowupIdsRef.current.has(intent.intentId)) return;
        }
        const nativeReceipt = intent.deliveryObserved
          ? await waitForOneFollowupDelivery(bridge.invoke.currentTurnSteerReceipt({ chatId: intent.chatId, intentId: intent.intentId }))
          : await waitForOneFollowupDelivery(bridge.invoke.steerCurrentTurn({ chatId: intent.chatId,
            intentId: intent.intentId, expectedRunId: intent.currentTurnRunId!, text: intent.userPrompt, fallbackRequest: intent.request, ...(explicitResume ? { resume: true } : {}) }));
        if (!nativeReceipt) throw new Error("one_followup_receipt_unavailable");
        const legacyUnconfirmed = nativeReceipt.receiptVersion !== 2 || nativeReceipt.origin?.kind === "legacy-unconfirmed";
        if (nativeReceipt.chatId !== intent.chatId || nativeReceipt.intentId !== intent.intentId
          || nativeReceipt.promptHash !== await onePreflightTextDigest(intent.userPrompt)
          || !legacyUnconfirmed && (nativeReceipt.runId !== intent.currentTurnRunId
          || nativeReceipt.receiptVersion === 2 && (nativeReceipt.origin?.kind !== "current-turn"
            || nativeReceipt.origin.runId !== intent.currentTurnRunId
            || nativeReceipt.requestHash !== await onePreflightTextDigest(followupRequestJson(intent.request))))) {
          throw new Error("one_followup_receipt_mismatch");
        }
        if (activeThreadChatIdRef.current === intent.chatId) {
          if (!legacyUnconfirmed && nativeReceipt.messageCustody === "exact" && (!["rejected", "uncertain"].includes(nativeReceipt.status) || followupReceiptCanRetire(nativeReceipt))) setMessages(current => current.map(message => message.id === `followup:${intent.intentId}`
            ? { ...message, id: nativeReceipt.messageId, durableMessageId: nativeReceipt.messageId } : message));
          setCurrentTurnFollowups(current => [...current.filter(item => item.intent.intentId !== intent.intentId),
            { intent, receipt: nativeReceipt }].slice(-64));
        }
        currentTurnBackoffRef.current.delete(intent.intentId);
        // Receipt polling owns queued/dispatching progress; do not keep dispatching on outbox ticks.
        terminalFollowupIdsRef.current.add(intent.intentId);
        if (legacyUnconfirmed) {
          observeOneFollowupIntent(window.localStorage, intent.chatId, intent.intentId);
        } else if (followupReceiptCanRetire(nativeReceipt)) {
          // Applied, started, or carried whole into the next turn: delivered, nothing left to continue. The carried case was
          // paused here as "rejected" and left a "Saved follow-up / Continue" card for a message that had already run.
          removeOneFollowupIntent(window.localStorage, intent.chatId, intent.intentId);
        } else if (nativeReceipt.status === "rejected" || nativeReceipt.status === "uncertain") {
          pauseOneFollowupIntent(window.localStorage, intent.chatId, intent.intentId);
        } else if (nativeReceipt.status === "applied") {
          observeOneFollowupIntent(window.localStorage, intent.chatId, intent.intentId);
        }
        if (activeThreadChatIdRef.current === intent.chatId) setLocalFollowupIntents(readLocalFollowupIntents(intent.chatId));
      } catch (cause) {
        const failures = (currentTurnBackoffRef.current.get(intent.intentId)?.failures ?? 0) + 1;
        const failureCode = (cause as Error | undefined)?.message;
        const definitive = failureCode === "invocation_owner_unavailable" || failureCode === "one_followup_custody_unavailable";
        currentTurnBackoffRef.current.set(intent.intentId, { failures, nextAt: Date.now() + Math.min(120_000, 3_000 * 2 ** failures) });
        if (definitive || failures >= 6) {
          terminalFollowupIdsRef.current.add(intent.intentId);
          // The text is kept; only the automatic retry stops. The owner resends or discards it.
          try { pauseOneFollowupIntent(window.localStorage, intent.chatId, intent.intentId); } catch { /* retried on the next read */ }
        }
        if (activeThreadChatIdRef.current !== intent.chatId) return;
        if (failureCode === "one_followup_custody_unavailable") setActionNotice(appLocale === "ko"
          ? "연결된 앱이 추가 지시 보관을 지원하지 않습니다. 원문을 보관했습니다. 앱 연결을 갱신한 뒤 같은 지시를 이어서 전달하세요."
          : "The connected app does not support saved follow-ups. The original is retained. Reconnect an updated app, then continue this same input.");
        setDelayedFollowupIds(current => current.has(intent.intentId) ? current : new Set([...current, intent.intentId]));
        try { setLocalFollowupIntents(readLocalFollowupIntents(intent.chatId)); } catch { /* Keep the visible original while storage is unavailable. */ }
      }
    })().finally(() => { currentTurnDeliveriesRef.current.delete(intent.intentId); });
    currentTurnDeliveriesRef.current.set(intent.intentId, task);
  }, [appLocale]);

  const deliverCurrentTurnFollowup = useCallback((intent: OneFollowupIntent, bridge: ReturnType<typeof ipc>) => {
    if (intent.followupCustodyVersion === 2) { deliverCustodiedCurrentTurnFollowup(intent, bridge); return; }
    if (!bridge || !intent.currentTurnRunId || currentTurnDeliveriesRef.current.has(intent.intentId)) return;
    if (locallyStoppedFollowupIdsRef.current.has(intent.intentId) || intent.autoDeliveryPaused || intent.requiresReprepare) return;
    // The room's 3 s outbox tick re-entered here for every failure. After an app restart the
    // run stays owned by the previous process, so Main refused each attempt
    // (`invocation_owner_unavailable`) — 1,260 refusals in one day in Youtube launch,.
    // Back off per intent and stop automatic delivery once the refusal is definitive.
    const backoff = currentTurnBackoffRef.current.get(intent.intentId);
    if (backoff && Date.now() < backoff.nextAt) return;
    const task = (async () => {
      try {
        // Issue each captured gesture immediately. Main's durable identity makes
        // a repeated IPC read the same receipt; it never repeats native dispatch.
        const nativeReceipt = await waitForOneFollowupDelivery(bridge.invoke.steerCurrentTurn({ chatId: intent.chatId,
          intentId: intent.intentId, expectedRunId: intent.currentTurnRunId!, text: intent.userPrompt }));
        if (nativeReceipt.chatId !== intent.chatId || nativeReceipt.intentId !== intent.intentId
          || nativeReceipt.runId !== intent.currentTurnRunId || nativeReceipt.promptHash !== await onePreflightTextDigest(intent.userPrompt)) {
          throw new Error("one_followup_receipt_mismatch");
        }
        if (activeThreadChatIdRef.current === intent.chatId) {
          setMessages(current => current.map(message => message.id === `followup:${intent.intentId}`
            ? { ...message, id: nativeReceipt.messageId, durableMessageId: nativeReceipt.messageId } : message));
          setCurrentTurnFollowups(current => [...current.filter(item => item.intent.intentId !== intent.intentId),
            { intent, receipt: nativeReceipt }].slice(-64));
        }
        currentTurnBackoffRef.current.delete(intent.intentId);
        removeOneFollowupIntent(window.localStorage, intent.chatId, intent.intentId);
        if (activeThreadChatIdRef.current === intent.chatId) setLocalFollowupIntents(readOneFollowupOutbox(window.localStorage, intent.chatId));
      } catch (cause) {
        const failures = (currentTurnBackoffRef.current.get(intent.intentId)?.failures ?? 0) + 1;
        const definitive = String((cause as Error | undefined)?.message ?? cause).includes("invocation_owner_unavailable");
        currentTurnBackoffRef.current.set(intent.intentId, { failures, nextAt: Date.now() + Math.min(120_000, 3_000 * 2 ** failures) });
        if (definitive || failures >= 6) {
          // The text is kept; only the automatic retry stops. The owner resends or discards it.
          try { pauseOneFollowupIntent(window.localStorage, intent.chatId, intent.intentId); } catch { /* retried on the next read */ }
        }
        if (activeThreadChatIdRef.current !== intent.chatId) return;
        setDelayedFollowupIds(current => current.has(intent.intentId) ? current : new Set([...current, intent.intentId]));
        setLocalFollowupIntents(readOneFollowupOutbox(window.localStorage, intent.chatId));
      }
    })().finally(() => { currentTurnDeliveriesRef.current.delete(intent.intentId); });
    currentTurnDeliveriesRef.current.set(intent.intentId, task);
  }, [deliverCustodiedCurrentTurnFollowup]);

  const reconcileUncertainPreflightSteer = useCallback(async (chatId: string, bridge = ipc()): Promise<void> => {
    followupBridgesRef.current.set(chatId, bridge);
    let coordinator = followupRefreshesRef.current.get(chatId);
    if (!coordinator) {
      coordinator = createCoalescedRefresh(async (_input: undefined) => {
        const bridge = followupBridgesRef.current.get(chatId);
        const showLocal = () => {
          if (activeThreadChatIdRef.current !== chatId) return;
          const remaining = readLocalFollowupIntents(chatId);
          setLocalFollowupIntents(current => JSON.stringify(current) === JSON.stringify(remaining) ? current : remaining);
          const ownedNotice = followupDeliveryNoticeRef.current;
          if (!remaining.length && ownedNotice?.chatId === chatId) {
            followupDeliveryNoticeRef.current = null;
            setActionNotice(current => current === ownedNotice.text ? null : current);
          }
        };
        // A follow-up that Main has not confirmed yet is not something to report: the message is already in the
        // transcript and Main delivers it. No notice, no card.
        const showDeliveryNotice = () => undefined;
        const deliveryPaused = (intent: OneFollowupIntent) => locallyStoppedFollowupIdsRef.current.has(intent.intentId)
          || readOneFollowupOutbox(window.localStorage, chatId).find(item => item.intentId === intent.intentId)?.autoDeliveryPaused === true;
        try {
          showLocal();
          if (!bridge) return;
          for (const intent of readOneFollowupOutbox(window.localStorage, chatId)) {
            try {
              if (deliveryPaused(intent) || (intent.followupCustodyVersion === 2 && intent.capturePending)
                || terminalFollowupIdsRef.current.has(intent.intentId)) continue;
              if (intent.requiresReprepare) {
                showDeliveryNotice();
                break;
              }
              if (intent.submissionId) {
                const parent = preflightSubmissionRef.current;
                if (parent?.submissionId === intent.submissionId && parent.ready) await waitForOneFollowupDelivery(parent.ready);
                const request = normalizeOnePreflightSteerRequest(Object.fromEntries(ONE_PREFLIGHT_STEER_REQUEST_KEYS
                  .flatMap(key => intent.request[key] === undefined ? [] : [[key, intent.request[key]]])));
                const input = { steerId: intent.intentId, submissionId: intent.submissionId, chatId, userPrompt: intent.userPrompt, request };
                let receipt = await waitForOneFollowupDelivery(bridge.invoke.preflightSteerReceipt({ steerId: intent.intentId, submissionId: intent.submissionId, chatId }));
                if (!receipt) {
                  if (deliveryPaused(intent)) continue;
                  receipt = await waitForOneFollowupDelivery(bridge.invoke.preflightSteerEnqueue(input)).catch((error: unknown) => {
                    // Main refuses for good once the submission takes no more directions (held, settled, cancelled).
                    // Kept first in the FIFO it blocked every later message of the chat: production 1.3.9, Hope 1:1,
                    // behind a follow-up bound to a submission held since.
                    if (String(error).includes("one_preflight_submission_not_receiving")) return null;
                    throw error;
                  });
                  if (!receipt) {
                    removeOneFollowupIntent(window.localStorage, chatId, intent.intentId);
                    terminalFollowupIdsRef.current.add(intent.intentId);
                    // The saved "uncertain parent" pointed every later send at that same closed submission; it is no
                    // longer a parent that takes follow-ups, so the next send starts normally (Main still guards the start).
                    const uncertain = readOneUncertainAdmission(chatId);
                    if (uncertain?.submissionId === intent.submissionId) clearOneUncertainAdmission(chatId, uncertain.runId);
                    showLocal();
                    // A direction written moments ago goes as a new message; an old one is not replayed into a new turn.
                    const fresh = Date.now() - Date.parse(intent.createdAt) < 10 * 60_000;
                    if (fresh && activeThreadChatIdRef.current === chatId && submitTextRef.current
                      && !(composerHandleRef.current?.getValue() ?? "").trim() && !attachmentDraftsRef.current.length) {
                      await submitTextRef.current(intent.userPrompt);
                      break;
                    }
                    continue;
                  }
                }
                if (receipt.steerId !== intent.intentId || receipt.submissionId !== intent.submissionId
                  || receipt.chatId !== chatId || receipt.userPrompt !== intent.userPrompt
                  || JSON.stringify(normalizeOnePreflightSteerRequest(receipt.request ?? {})) !== JSON.stringify(request)) throw new Error("one_followup_receipt_mismatch");
                if (deliveryPaused(intent)) continue;
                if (receipt.status === "held" || receipt.status === "cancelled") terminalFollowupIdsRef.current.add(intent.intentId);
                if (activeThreadChatIdRef.current === chatId) setPreflightSteerReceipts(current => [
                  ...current.filter(item => item.steerId !== receipt.steerId), receipt,
                ]);
                removeOneFollowupIntent(window.localStorage, chatId, intent.intentId);
              } else {
                // Legacy admission has no submission binding. Preserve the intent
                // locally until the exact parent is observed; never start over an unknown parent.
                if (intent.waitingParentRunId) {
                  const admission = await waitForOneFollowupDelivery(bridge.invoke.admission(intent.waitingParentRunId));
                  if (admission.status !== "admitted" || admission.chatId !== chatId) break;
                  const receipt = await waitForOneFollowupDelivery(bridge.invoke.receipt(intent.waitingParentRunId));
                  if (!receipt || receipt.chatId !== chatId || receipt.runId !== intent.waitingParentRunId) break;
                }
                if (intent.currentTurnRunId) {
                  deliverCurrentTurnFollowup(intent, bridge);
                  continue;
                }
                let receipt = await waitForOneFollowupDelivery(bridge.invoke.steerReceipt({ chatId, intentId: intent.intentId }));
                if (!receipt) {
                  if (deliveryPaused(intent)) continue;
                  const sent = await waitForOneFollowupDelivery(bridge.invoke.steer(intent.request, intent.intentId)).catch((error: unknown) => {
                    if (String(error).includes("invocation_steer_native_turn_required")) return null;
                    throw error;
                  });
                  if (!sent) {
                    // The chat is idle and its turns start in the background service: the saved text goes as a new
                    // message (Main refuses to start it as a Desktop turn, production 1.2.93,).
                    if (activeThreadChatIdRef.current !== chatId || !submitTextRef.current
                      || (composerHandleRef.current?.getValue() ?? "").trim() || attachmentDraftsRef.current.length) {
                      showDeliveryNotice();
                      break;
                    }
                    removeOneFollowupIntent(window.localStorage, chatId, intent.intentId);
                    showLocal();
                    await submitTextRef.current(intent.userPrompt);
                    break;
                  }
                  receipt = sent;
                }
                if (!receipt.accepted || receipt.chatId !== chatId || receipt.intentId !== intent.intentId
                  || receipt.promptHash !== await waitForOneFollowupDelivery(onePreflightTextDigest(intent.userPrompt))) throw new Error("one_followup_receipt_mismatch");
                if (deliveryPaused(intent)) continue;
                if (receipt.status === "cancelled" || receipt.status === "failed" || receipt.status === "held") {
                  terminalFollowupIdsRef.current.add(intent.intentId);
                  showDeliveryNotice();
                  continue;
                }
                if (activeThreadChatIdRef.current === chatId && receipt.queued) {
                  const queuedRequestId = receipt.queuedRequestId ?? intent.intentId;
                  setQueuedSteers(current => {
                    const withoutLegacyId = current.filter(item => item.chatId !== chatId || item.id !== intent.intentId || item.id === queuedRequestId);
                    return withoutLegacyId.some(item => item.chatId === chatId && item.id === queuedRequestId)
                      ? withoutLegacyId : [...withoutLegacyId, { id: queuedRequestId, chatId, text: intent.userPrompt }];
                  });
                }
                removeOneFollowupIntent(window.localStorage, chatId, intent.intentId);
              }
            } catch {
              setDelayedFollowupIds(current => new Set([...current, intent.intentId]));
              // Keep local intake available, but never overtake an unresolved
              // earlier intent when handing the room's FIFO queue to Main.
              showDeliveryNotice();
              showLocal();
              break;
            }
            showLocal();
          }
        } catch {
          if (activeThreadChatIdRef.current === chatId) setActionNotice(appLocale === "ko"
            ? "보관한 추가 지시를 읽지 못했습니다. 작성한 글은 그대로 유지합니다."
            : "Saved follow-ups could not be read. Your draft is preserved.");
        }
      }, () => undefined);
      followupRefreshesRef.current.set(chatId, coordinator);
    }
    await coordinator.request(undefined);
    await reconcileLegacyPreflightSteer(chatId, bridge);
  }, [appLocale, reconcileLegacyPreflightSteer]);

  useEffect(() => {
    const api = ipc();
    const chatId = selected?.chatId ?? conversation?.id ?? null;
    if (!api || !chatId || typeof api.invoke.currentTurnSteerReceipt !== "function"
      || !currentTurnFollowups.some(item => item.intent.chatId === chatId
        && (item.receipt.status === "queued" || item.receipt.status === "dispatching"))) return;
    let disposed = false;
    let running = false;
    // A read that keeps failing backs off instead of asking Main every second (442 refusals in 4 minutes after a
    // paused Goal, room "Youtube launch",).
    let failures = 0;
    let quietUntil = 0;
    const refresh = async () => {
      if (disposed || running || Date.now() < quietUntil) return;
      running = true;
      try {
        const receipts = await Promise.all(currentTurnFollowups.filter(item => item.intent.chatId === chatId
          && (item.receipt.status === "queued" || item.receipt.status === "dispatching"))
          .map(async ({ intent }) => {
            const found = await waitForOneFollowupDelivery(api.invoke.currentTurnSteerReceipt({ chatId, intentId: intent.intentId })).catch(() => null);
            // Existing pending entries retain their original receipt behavior.
            if (intent.followupCustodyVersion !== 2) return found;
            if (!found || found.chatId !== chatId || found.intentId !== intent.intentId
              || found.runId !== intent.currentTurnRunId || found.promptHash !== await onePreflightTextDigest(intent.userPrompt)
              || found.receiptVersion !== 2 || found.origin?.kind !== "current-turn" || found.origin.runId !== intent.currentTurnRunId
              || found.requestHash !== await onePreflightTextDigest(followupRequestJson(intent.request))) return null;
            if (followupReceiptCanRetire(found)) {
              if (!disposed && activeThreadChatIdRef.current === chatId) setMessages(current => current.map(message => message.id === `followup:${intent.intentId}`
                ? { ...message, id: found.messageId, durableMessageId: found.messageId } : message));
              try { removeOneFollowupIntent(window.localStorage, chatId, intent.intentId); } catch { /* Preserve cleanup evidence. */ }
            } else if (found.status === "rejected" || found.status === "uncertain") {
              try { pauseOneFollowupIntent(window.localStorage, chatId, intent.intentId); } catch { /* Original remains. */ }
            } else if (found.status === "applied") {
              try { observeOneFollowupIntent(window.localStorage, chatId, intent.intentId); } catch { /* Original remains. */ }
            }
            if (!disposed && activeThreadChatIdRef.current === chatId) setLocalFollowupIntents(readLocalFollowupIntents(chatId));
            return found;
          }));
        if (receipts.length && receipts.every(item => item === null)) {
          failures += 1;
          quietUntil = Date.now() + Math.min(60_000, 1_000 * 2 ** failures);
          // Three unanswered reads in a row: stop asking. Main owns delivery of the message; the next change to the
          // conversation re-arms this effect. (No poll every few seconds after a refusal.)
          if (failures >= 3) { disposed = true; timer(); }
        } else failures = 0;
        if (disposed || activeThreadChatIdRef.current !== chatId) return;
        const changed = new Map(receipts.filter((item): item is NonNullable<typeof item> => Boolean(item))
          .map(item => [item.intentId, item]));
        setCurrentTurnFollowups(current => {
          let dirty = false;
          const next = current.map(item => {
            const receipt = changed.get(item.intent.intentId);
            if (!receipt || receipt.status === item.receipt.status && receipt.code === item.receipt.code) return item;
            dirty = true;
            return { ...item, receipt };
          });
          return dirty ? next : current;
        });
      } finally { running = false; }
    };
    // A send that waits to be delivered is re-read when this conversation's state changes (a store signal) and on one safety net, not every second.
    const timer: () => void = watchChat(chatId, () => { void refresh(); });
    void refresh();
    return () => { disposed = true; timer(); };
  }, [currentTurnFollowups, selected?.chatId, conversation?.id]);

  useEffect(() => {
    const chatId = selected?.chatId ?? conversation?.id ?? null;
    const retryHead = localFollowupIntents.find(intent => intent.chatId === chatId && !intent.autoDeliveryPaused && !(intent.followupCustodyVersion === 2 && intent.capturePending)
      && !locallyStoppedFollowupIdsRef.current.has(intent.intentId) && !terminalFollowupIdsRef.current.has(intent.intentId));
    if (!chatId || !retryHead || retryHead.requiresReprepare) return;
    // The same head still waiting means Main could not take it yet: wait 3 s, 6 s, 12 s... up to 60 s between tries
    // instead of every 3 s (native channel lost, production 1.2.92, 01:57Z).
    let lastHead = "", skip = 0, span = 1, tries = 0;
    const timer = window.setInterval(() => {
      if (activeThreadChatIdRef.current !== chatId) return;
      if (skip > 0) { skip -= 1; return; }
      try {
        const next = readOneFollowupOutbox(window.localStorage, chatId).find(intent => !intent.autoDeliveryPaused && !(intent.followupCustodyVersion === 2 && intent.capturePending)
          && !locallyStoppedFollowupIdsRef.current.has(intent.intentId) && !terminalFollowupIdsRef.current.has(intent.intentId));
        if (!next || next.requiresReprepare) { window.clearInterval(timer); return; }
        span = next.intentId === lastHead ? Math.min(span * 2, 20) : 1;
        skip = span - 1; lastHead = next.intentId;
        // Main accepts and queues the message on the first try; a saved text that still is not taken after a few tries
        // stops being polled (no poll every few seconds after a refusal). A new change re-arms this effect.
        if ((tries += 1) > 5) { window.clearInterval(timer); return; }
        void reconcileUncertainPreflightSteer(chatId);
      } catch { /* The preserved text is retained until local storage can be read again. */ }
    }, 3_000);
    return () => window.clearInterval(timer);
  }, [selected?.chatId, conversation?.id, localFollowupIntents, reconcileUncertainPreflightSteer]);

  const identityGeneration = useRef(0);
  const settingsOwnerGeneration = identityGeneration.current;
  const identityRefresh = useRef<(() => void) | null>(null);
  const [identityDisplayGeneration, setIdentityDisplayGeneration] = useState(0);
  useEffect(() => {
    const api = ipc();
    if (!api?.auth) return;
    let cancelled = false;
    let eventCount = 0;
    let identity: string | null | undefined;
    const sessionIdentity = (session: { signedIn: boolean; accountFingerprint?: string; workspaceId?: string }) =>
      session.signedIn ? session.accountFingerprint && session.workspaceId ? JSON.stringify([session.accountFingerprint, session.workspaceId]) : null : "signed-out";
    void window.agentlas.auth.getSession()
      .then((session) => { if (!cancelled && eventCount === 0) { identity = sessionIdentity(session); setAccountSignedIn(session?.signedIn === true); } })
      .catch(() => undefined);
    const unsubscribe = api.auth.onSessionChanged?.((session) => {
      if (cancelled) return;
      eventCount += 1;
      const next = sessionIdentity(session);
      const changed = identity === undefined || next === null || identity !== next;
      identity = next;
      setAccountSignedIn(session?.signedIn === true);
      if (!changed) return;
      identityGeneration.current += 1;
      setEditOneTarget(null);
      setOneEditorOpen(false);
      oneEditorNavigating.current = false;
      invalidateIpcCache("oneMemory");
      setOneProfile(null);
      setOneMemory(null);
      setOneMemoryMap(null);
      setOneValueClosures(null);
      setOneWeeklyReflection(null);
      setOneExperienceReuse(null);
      setOneImprovementProofs(null);
      setIdentityDisplayGeneration(value => value + 1);
      identityRefresh.current?.();
    });
    return () => { cancelled = true; unsubscribe?.(); };
  }, []);
  const [installedPlugins, setInstalledPlugins] = useState<InstalledMcpServer[]>([]);
  const [pluginCatalog, setPluginCatalog] = useState<McpToolCatalogEntry[]>([]);
  const [pluginStatuses, setPluginStatuses] = useState<McpServerStatus[]>([]);
  const [composerMenu, setComposerMenu] = useState<OneComposerMenuKey | null>(null);
  const agentPickerOpen = composerMenu === "agents";
  function setAgentPickerOpen(next: boolean | ((open: boolean) => boolean)) {
    setComposerMenu((current) => {
      const open = current === "agents";
      const shouldOpen = typeof next === "function" ? next(open) : next;
      return shouldOpen ? "agents" : open ? null : current;
    });
  }
  const [turnAgentIds, setTurnAgentIds] = useState<string[]>([]);
  /*
   * The `@partial` the person is typing (null = the agents list was not opened by typing). While it is set the list filters by it, has no search box and never
   * takes the keyboard focus; the "+" menu's Agents entry keeps its own search box (one implementation in lib/composer-agent-pick.ts).
   */
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionActiveId, setMentionActiveId] = useState<string | null>(null);
  const composerAgentOptions = () => availableAgents.map((candidate) => {
    const localized = pickLocalized(candidate, appLocale);
    return {
      id: candidate.id,
      name: seatDisplayName(candidate.id, oneOrgState?.members, localized.name),
      tagline: localized.tagline,
      selected: turnAgentIds.includes(candidate.id),
    };
  });
  const mentionRows = () => {
    if (composerMenu !== "agents" || mentionQuery === null) return [];
    const wanted = mentionQuery.trim().toLocaleLowerCase();
    return composerAgentOptions().filter((item) => !wanted || item.name.toLocaleLowerCase().includes(wanted));
  };
  /** Picking from the list: the full name goes into the words (the room reads who a line is for from it) and the agent into the turn's list; the person keeps typing in the box. */
  const pickMentionedAgent = (agent: { id: string; name: string }) => {
    const text = composerValueRef.current;
    const at = trailingMention(text);
    if (!at) {
      // The "+" menu's list with no `@` being typed: a toggle of the turn's list, the words stay as they are.
      const next = pickAgentIntoComposer(text, turnAgentIds, agent);
      setTurnAgentIds(next.picked);
      if (next.text !== text) setComposer(next.text);
      return;
    }
    // A `@` being typed only ever adds: a roster member already in the list (the room's default) is not taken out again, and the words are never cut away.
    const result = pickAgent(text, turnAgentIds, agent, { at, mode: "add" });
    setTurnAgentIds(result.picked);
    setMentionQuery(null);
    setMentionActiveId(null);
    setComposerMenu(null);
    if (result.text !== text) setComposer(result.text);
    requestAnimationFrame(() => {
      const input = composerInputRef.current;
      if (!input) return;
      input.focus();
      input.setSelectionRange(result.caret, result.caret);
    });
  };
  /** First in the box's onKeyDown: while the typed-`@` list shows rows, Enter/Tab pick, arrows move, Escape closes; nothing sends under an open list. */
  const handleMentionKey = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (composerMenu !== "agents" || mentionQuery === null) return;
    const rows = mentionRows();
    if (event.key === "Escape") { event.preventDefault(); setComposerMenu(null); setMentionQuery(null); return; }
    if (!rows.length) return;
    const index = Math.max(0, rows.findIndex((row) => row.id === mentionActiveId));
    // An Enter that commits a Hangul syllable is not a pick and not a send: the pick is the plain Enter after it (or the next press).
    if (event.nativeEvent.isComposing) { if (event.key === "Enter") event.preventDefault(); return; }
    if (event.key === "ArrowDown") { event.preventDefault(); setMentionActiveId(rows[(index + 1) % rows.length]!.id); return; }
    if (event.key === "ArrowUp") { event.preventDefault(); setMentionActiveId(rows[(index + rows.length - 1) % rows.length]!.id); return; }
    if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") { event.preventDefault(); pickMentionedAgent(rows[index]!); }
  };
  const [turnOverrides, setTurnOverrides] = useState<OneTurnOverrides>({});
  const goalControlEpochRef = useRef(0);
  const [confirmedOneRuntime, setOneRuntime] = useState<RuntimeStatus | null>(null);
  const selectionDraftEpochRef = useRef(0);
  const [restoredRuntimeDraft, setRestoredRuntimeDraft] = useState<{ chatId: string; intentId: string; selection: RuntimeSelection | null } | null>(null);
  const restoredRuntimeSubmissionsRef = useRef(new Map<string, { chatId: string; intentId: string }>());
  const selectionChoice = useChatSelectionIntent(selected?.chatId ?? conversation?.id ?? null);
  const [oneRuntimePinned, setOneRuntimePinned] = useState(false);
  // Room whose pin the chip currently shows (null = no room open yet).
  const oneRuntimeOwnerChatIdRef = useRef<string | null>(null);
  const oneRuntimeReadGenerationRef = useRef(0);
  const [oneModelOptions, setOneModelOptions] = useState<OneComposerModelOption[]>([]);
  const [oneRuntimeInventory, setOneRuntimeInventory] = useState<RuntimeStatus[]>([]);
  const shownRestoredRuntimeDraft = restoredRuntimeDraft?.chatId === (selected?.chatId ?? conversation?.id ?? null) ? restoredRuntimeDraft : null;
  const oneRuntime = selectionChoice ? chipRuntimeFor(oneRuntimeInventory, selectionChoice.selection) ?? confirmedOneRuntime
    : shownRestoredRuntimeDraft ? chipRuntimeFor(oneRuntimeInventory, shownRestoredRuntimeDraft.selection) : confirmedOneRuntime;
  const oneRuntimeInventoryRef = useRef(oneRuntimeInventory);
  oneRuntimeInventoryRef.current = oneRuntimeInventory;
  const [oneRuntimePreferenceRevision, setOneRuntimePreferenceRevision] = useState(0);
  // One is the owner's personal agent. Full access is the explicit product
  // default; the chip remains the per-turn authority control for narrowing it.
  const [onePermission, setOnePermissionState] = useState<OnePermissionMode>(readStoredOnePermission);
  const permissionChangeEpochRef = useRef(0);
  const setOnePermission = useCallback((permission: OnePermissionMode) => {
    const previous = onePermission;
    window.localStorage.setItem(ONE_PERMISSION_STORAGE_KEY, permission);
    setOnePermissionState(permission);
    if (permission === previous) return;
    const targetChat = activeThreadChat;
    const api = ipc();
    if (!api || !targetChat?.id) return;
    const epoch = ++permissionChangeEpochRef.current;
    const effectivePermission = permission === "auto" ? "write" : permission;
    void (async () => {
      // The chat row is loaded independently from the composer. Read it again
      // so a just-promoted Goal cannot keep the old write grant merely because
      // this render still has the pre-promotion row.
      const currentChat = await api.chats.get(targetChat.id);
      if (!currentChat?.goalId) return;
      const context = await api.chats.getGoalContext(currentChat.id);
      if (!context || context.goalId !== currentChat.goalId || !context.goalRevision) {
        throw new Error("goal_authority_context_missing");
      }
      await api.chats.reauthorizeGoal(targetChat.id, {
        expectedGoalId: currentChat.goalId,
        expectedGoalRevision: context.goalRevision,
        permission: effectivePermission,
      });
    })().catch((cause: unknown) => {
      if (permissionChangeEpochRef.current !== epoch) return;
      // Do not leave the composer saying Full access when Main rejected the
      // compare-and-swap or the durable authority write.
      window.localStorage.setItem(ONE_PERMISSION_STORAGE_KEY, previous);
      setOnePermissionState(previous);
      console.warn("[one] goal permission reauthorization failed", cause);
    });
  }, [activeThreadChat, onePermission]);
  const [workspaceGrant, setWorkspaceGrant] = useState<FsPathGrant | null>(null);
  const [workspacePath, setWorkspacePath] = useState<string | null>(null);
  const [attachmentDrafts, setAttachmentDrafts] = useState<OneAttachmentDraft[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  // 확인 영수증(예: 목표 모델 변경 예약)은 오류가 아니다 — 같은 알림 줄을 쓰되 빨간 오류 색으로
  // 그리지 않는다. 문장이 바뀌면(다른 알림이 덮으면) 자동으로 원래 색으로 돌아간다.
  const infoActionNoticeRef = useRef<string | null>(null);
  // Bumped when Main acknowledges a Goal model handoff; the Goal bar re-reads
  // the durable handoff and shows a pending chip instead of a boxed notice.
  const [goalHandoffRequestKey, setGoalHandoffRequestKey] = useState(0);
  const [attachmentDragActive, setAttachmentDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchHits, setSearchHits] = useState<OneSearchHitV1[]>([]);
  const [searchNextCursor, setSearchNextCursor] = useState<string | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchLoadingMore, setSearchLoadingMore] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const [searchIncludeArchived, setSearchIncludeArchived] = useState(true);
  const [archiveMutationTaskId, setArchiveMutationTaskId] = useState<string | null>(null);
  const [railOpen, setRailOpen] = useState(false);
  const [railCollapsed, setRailCollapsedState] = useState(() => readStoredBoolean(ONE_LEFT_RAIL_COLLAPSED_STORAGE_KEY, false));
  const [railMode, setRailModeState] = useState<OneRailMode>(() => embedded ? "sessions" : readLastRailMode());
  const activeRailMode = useRef<OneRailMode>(railMode);
  const settingsReturnMode = useRef<Exclude<OneRailMode, "settings">>(railMode === "settings" ? "organisation" : railMode);
  const setRailMode = useCallback((mode: OneRailMode) => {
    if (mode === "settings" && activeRailMode.current !== "settings") settingsReturnMode.current = activeRailMode.current;
    activeRailMode.current = mode;
    if (!embedRef.current) rememberRailMode(mode);
    setRailModeState(mode);
  }, []);
  const [settingsSheet, setSettingsSheet] = useState<OneSettingsKey | "profile" | "memory" | "language">("mcp");
  const [capabilitiesOpen, setCapabilitiesOpen] = useState(false);
  const [capabilitiesVisited, setCapabilitiesVisited] = useState(false);
  const lastSettingsSection = useRef<OneSettingsKey>("mcp");
  if (settingsSheet !== "profile" && settingsSheet !== "memory" && settingsSheet !== "language") lastSettingsSection.current = settingsSheet;
  const [settingsProfileVisited, setSettingsProfileVisited] = useState(false);
  const [settingsMemoryVisited, setSettingsMemoryVisited] = useState(false);
  const settingsScreenRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (railMode !== "settings") return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    settingsScreenRef.current?.focus();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, [railMode]);
  const [pluginPickerOpen, setPluginPickerOpen] = useState(false);
  const capabilityPickerReturn = useRef<{open:boolean;generation:number}|null>(null);
  const openCapabilities = () => { if (!capabilitiesOpen) capabilityPickerReturn.current = {open:pluginPickerOpen,generation:settingsPickerGeneration.current}; setOneEditorOpen(false); setPluginPickerOpen(false); setCapabilitiesVisited(true); setCapabilitiesOpen(true); setRailMode("settings"); };
  const closeCapabilities = () => { setCapabilitiesOpen(false); const previous=capabilityPickerReturn.current; capabilityPickerReturn.current=null; if(previous?.open && previous.generation===settingsPickerGeneration.current)setPluginPickerOpen(true); };
  const openOneSettings = useCallback((setting: OneSettingsKey | "profile" | "memory") => {
    setOneEditorOpen(false);
    setComposerMenu(null);
    setPluginPickerOpen(false);
    setCapabilitiesOpen(false);
    if (setting === "profile") setSettingsProfileVisited(true);
    if (setting === "memory") setSettingsMemoryVisited(true);
    setSettingsSheet(setting);
    setRailMode("settings");
  }, [setRailMode]);
  const closeOneSettings = () => { setPluginPickerOpen(false); setCapabilitiesOpen(false); setRailMode(settingsReturnMode.current); };
  const [settingsPickerVisited, setSettingsPickerVisited] = useState(false);
  const [settingsPickerTarget, setSettingsPickerTarget] = useState<string | null>(null);
  const openOnePluginPicker = useCallback((targetName?: string) => {
    setOneEditorOpen(false);
    setComposerMenu(null);
    setCapabilitiesOpen(false);
    setSettingsSheet("plugins");
    setSettingsPickerTarget(targetName || null);
    setSettingsPickerVisited(true);
    setPluginPickerOpen(true);
    setRailMode("settings");
  }, [setRailMode]);
  const settingsPickerGeneration = useRef(0);
  const settingsPickerOwner = settingsPickerGeneration.current;
  const settingsPickerSavePhase = useRef<KeySavePhase | null>(null);
  const [settingsPickerInterruption, setSettingsPickerInterruption] = useState<KeySavePhase | null>(null);
  const rememberSettingsPickerInterruption = (phase: KeySavePhase) =>
    setSettingsPickerInterruption(current => current === "write-started" ? current : phase);
  useEffect(() => {
    let alive = true;
    let identity: string | null | undefined;
    let events = 0;
    void window.agentlas?.auth?.getSession?.().then(session => { if (alive && events === 0) identity = keySaveSessionIdentity(session); }).catch(() => undefined);
    const unsubscribe = ipc()?.auth?.onSessionChanged?.((session) => {
      if (!alive) return;
      events += 1;
      const next = keySaveSessionIdentity(session);
      const changed = identity === undefined || next === null || identity !== next;
      identity = next;
      if (!changed) return;
      if (settingsPickerSavePhase.current) rememberSettingsPickerInterruption(settingsPickerSavePhase.current);
      settingsPickerSavePhase.current = null;
      settingsPickerGeneration.current += 1;
      setPluginPickerOpen(false);
      setSettingsPickerVisited(false);
      setSettingsPickerTarget(null);
    });
    return () => { alive = false; settingsPickerGeneration.current += 1; unsubscribe?.(); };
  }, []);
  // A pane of Space owns its rail: the stored "open" is one value, and every pane that read or listened to it opened its rail when any one was pressed
  //. A pane the person is not working in starts closed and ignores another pane's write.
  const [contextRailOpen, setContextRailOpenState] = useState(() => (embedded && !embedFocused ? false : readStoredBoolean(ONE_CONTEXT_RAIL_OPEN_STORAGE_KEY, false)));
  /*
   * 홈 화면 기록 열도 접힌 채로 시작한다.
   * 첫 화면에서 오른쪽을 차지하던 패널은 둘이었다 — 결과 패널(위 v2)과 이 기록 열.
   * 접되 **출구를 남긴다**: 접힘 폭은 0이 아니라 펴기 버튼 하나가 들어가는 띠이고,
   * 사용자가 편 상태는 기존 계약대로 기억한다.
   */
  const [homeHistoryOpen, setHomeHistoryOpenState] = useState(() => readStoredBoolean(ONE_HOME_HISTORY_OPEN_STORAGE_KEY, false));
  const setHomeHistoryOpen = useCallback((next: boolean) => {
    setHomeHistoryOpenState(next);
    try { writeAppUiPreference("oneHomeHistoryOpen", next); } catch { /* persistence is best effort */ }
  }, []);
  const [contextRailWidth, setContextRailWidthState] = useState<number>(readStoredContextRailWidth);
  const contextRailPreferredWidthRef = useRef(contextRailWidth);
  const setContextRailWidth = useCallback((next: number | ((current: number) => number)) => {
    setContextRailWidthState((current) => {
      const clamped = clampContextRailWidth(typeof next === "function" ? next(current) : next);
      contextRailPreferredWidthRef.current = clamped;
      try {
        writeAppUiPreference("oneContextRailWidth", clamped);
      } catch {
        // The rail stays resizable even when persistence is unavailable.
      }
      return clamped;
    });
  }, []);
  useEffect(() => {
    const unsubscribe = [
      subscribeAppUiPreference("oneLeftRailCollapsed", setRailCollapsedState),
      subscribeAppUiPreference("oneRailMode", setRailModeState),
      subscribeAppUiPreference("oneContextRailOpen", (open) => { if (!embedRef.current || embedFocusedRef.current) setContextRailOpenState(open); }),
      subscribeAppUiPreference("oneHomeHistoryOpen", setHomeHistoryOpenState),
      subscribeAppUiPreference("oneContextRailWidth", (width) => {
        contextRailPreferredWidthRef.current = width;
        setContextRailWidthState(clampContextRailWidth(width));
      }),
    ];
    return () => unsubscribe.forEach((stop) => stop());
  }, []);
  const requestReadableContextRailWidth = useCallback((requested = readableContextFileWidth()) => {
    setContextRailWidthState((current) => Math.max(current, clampContextRailWidth(requested)));
  }, []);
  const restorePreferredContextRailWidth = useCallback(() => {
    setContextRailWidthState(clampContextRailWidth(contextRailPreferredWidthRef.current));
  }, []);
  const [taskMenuOpen, setTaskMenuOpen] = useState(false);
  const [sessionSheetOpen, setSessionSheetOpen] = useState(false);
  /**
   * 세션 시트의 실행 모델 표기 (표시=실행, C-D-1): 각 세션의 마지막 실행
   * receipt에 원장이 남긴 실제 실행 모델을 시트가 열릴 때 한 번 읽어 단다.
   * 설정의 "현재 기본값"은 과거 실행의 증빙이 아니므로 쓰지 않는다.
   */
  const [sessionModels, setSessionModels] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!sessionSheetOpen) return;
    const api = ipc();
    if (!api?.invoke?.latestReceipt) return;
    let cancelled = false;
    void (async () => {
      const ids = conversations.map((chat) => chat.id).slice(0, 60);
      const entries = await Promise.all(ids.map(async (id) => {
        const receipt = await api.invoke.latestReceipt(id).catch(() => null);
        return [id, receipt?.model ?? ""] as const;
      }));
      if (cancelled) return;
      setSessionModels(Object.fromEntries(entries.filter(([, model]) => model)));
    })();
    return () => { cancelled = true; };
    // conversations 목록 자체는 시트가 열린 동안 안정적이다 — 열림 시점 1회 조회.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionSheetOpen]);
  /** 이 대화에서 켠 생성 앱 미리보기 서버들. 대화를 떠날 때 끈다. */
  /**
   * 분할 보기 — 지금 보고 있는 대화 옆에 붙는 칸들. 화면 전체로는 최대 4칸이므로
   * 옆칸은 3개까지다. 입력창은 언제나 왼쪽 첫 칸(지금 대화)에만 있다.
   */
  const [splitChatIds, setSplitChatIds] = useState<string[]>([]);
  const [splitRatio, setSplitRatio] = useState({ col: 50, row: 50 });
  const splitStageRef = useRef<HTMLDivElement | null>(null);
  const beginSplitResize = useCallback((event: React.PointerEvent<HTMLButtonElement>) => {
    const stage = splitStageRef.current;
    if (!stage) return;
    event.preventDefault();
    const pointerId = event.pointerId;
    // 끄는 동안에는 모션을 끈다 — 이 표식이 One 의 모션 토큰을 0ms 로 눌러 분할선이
    // 손가락을 그대로 따라온다. 놓으면 지워지므로 키보드 이동(화살표)은 다시 흐른다.
    document.documentElement.setAttribute("data-one-resizing", "true");
    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      const box = stage.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0) return;
      setSplitRatio({
        col: clampSplitRatio(((moveEvent.clientX - box.left) / box.width) * 100),
        row: clampSplitRatio(((moveEvent.clientY - box.top) / box.height) * 100),
      });
    };
    const end = (endEvent: PointerEvent) => {
      if (endEvent.pointerId !== pointerId) return;
      document.documentElement.removeAttribute("data-one-resizing");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    // 창 단위로 따라가야 손잡이(22px) 밖으로 포인터가 나가도 드래그가 산다.
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }, []);
  const setRailCollapsed = useCallback((collapsed: boolean) => {
    writeAppUiPreference("oneLeftRailCollapsed", collapsed);
    setRailCollapsedState(collapsed);
  }, []);
  const setContextRailOpen = useCallback((next: boolean | ((current: boolean) => boolean)) => {
    setContextRailOpenState((current) => {
      const value = typeof next === "function" ? next(current) : next;
      try {
        writeAppUiPreference("oneContextRailOpen", value);
      } catch {
        // The output rail remains operable even when persistence is unavailable.
      }
      return value;
    });
  }, []);
  useEffect(() => {
    if (!contextRailOpen) restorePreferredContextRailWidth();
  }, [contextRailOpen, restorePreferredContextRailWidth]);
  useEffect(() => {
    if (!taskMenuOpen) return;
    document.querySelector<HTMLButtonElement>('[data-one-task-menu] [role="menuitem"]:not(:disabled)')?.focus();
    const closeFromPointer = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest("[data-one-task-menu]")) return;
      setTaskMenuOpen(false);
    };
    const closeFromKeyboard = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setTaskMenuOpen(false);
        document.querySelector<HTMLButtonElement>('[data-one-task-menu] > button')?.focus();
      }
    };
    document.addEventListener("pointerdown", closeFromPointer);
    document.addEventListener("keydown", closeFromKeyboard);
    return () => {
      document.removeEventListener("pointerdown", closeFromPointer);
      document.removeEventListener("keydown", closeFromKeyboard);
    };
  }, [taskMenuOpen]);
  const [dismissedBriefing, setDismissedBriefing] = useState<{ signature: string; expiresAt: number } | null>(null);
  const [introReplayToken, setIntroReplayToken] = useState(0);
  const [whatsNewReplayToken, setWhatsNewReplayToken] = useState(0);

  // The visible app language is the one language control a person can see and
  // change in this surface. A stale profile preference must not make an
  // English One screen submit Korean runtime/surface copy (or the reverse).
  // The profile preference remains device-sync metadata; it is not a hidden
  // per-turn override of the active One UI language.
  const normalizedLocale = appLocale;
  useEffect(() => {
    const api = ipc();
    if (!api) {
      setInventoryLoading(false);
      return;
    }
    let cancelled = false;
    void Promise.all([
      api.team.list().catch(() => []),
      api.mcpTools.listInstalled().catch(() => []),
      api.mcpTools.listCatalog().catch(() => []),
      api.mcpTools.status().catch(() => []),
      loadViewData("dashboard.cloud-listings", () => api.marketplace.listMine(), { maxAgeMs: 60_000 }).catch(() => readViewData<MarketplaceListing[]>("dashboard.cloud-listings")?.value ?? []),
      loadViewData("dashboard.hub-bookmarks", () => api.marketplace.bookmarks(), { maxAgeMs: 15_000 }).catch(() => readViewData<HubAgentBookmark[]>("dashboard.hub-bookmarks")?.value ?? []),
    ]).then(([agents, plugins, catalog, statuses, cloud, bookmarks]) => {
      if (cancelled) return;
      setAvailableAgents(visibleAgents(agents, { includeTeams: true }));
      setInstalledPlugins(plugins);
      setPluginCatalog(catalog);
      setPluginStatuses(statuses);
      setCloudListings(cloud);
      setHubBookmarks(bookmarks);
    }).finally(() => {
      if (!cancelled) setInventoryLoading(false);
    });
    const reconcileBookmarks = () => {
      void loadViewData("dashboard.hub-bookmarks", () => api.marketplace.bookmarks(), { maxAgeMs: 0, force: true })
        .then((bookmarks) => { if (!cancelled) setHubBookmarks(bookmarks); })
        .catch(() => undefined);
    };
    const unsubscribeLocal = onHubBookmarkChange(reconcileBookmarks);
    const unsubscribeMain = api.marketplace.onBookmarksSnapshot((event) => {
      writeViewData("dashboard.hub-bookmarks", event.bookmarks);
      if (!cancelled) setHubBookmarks(event.bookmarks);
    });
    return () => { cancelled = true; unsubscribeLocal(); unsubscribeMain(); };
  }, []);
  const [skillPluginMentions,setSkillPluginMentions]=useState<SkillPluginMention[]>([]);
  useEffect(()=>{if(composerMenu!=="plus")return;let current=true;const api=ipc();setSkillPluginMentions([]);if(api)void loadSkillPluginMentions(api.harness).then(rows=>{if(current)setSkillPluginMentions(rows);}).catch(()=>{if(current)setSkillPluginMentions([]);});return()=>{current=false;};},[composerMenu,selected?.chatId,conversation?.id]);
  const onePluginOptions = useMemo<OneComposerPluginOption[]>(() => {
    const catalogById = new Map(pluginCatalog.map((item) => [item.id, item]));
    return [...skillPluginMentions.map(plugin=>({id:`skill:${plugin.slug}`,name:plugin.name,description:plugin.mention,mention:plugin.mention,enabled:true,ready:true})),...installedPlugins
      .map((plugin) => {
        const catalog = plugin.catalogId ? catalogById.get(plugin.catalogId) : undefined;
        const name = appLocale === "ko"
          ? plugin.name || plugin.nameEn
          : plugin.nameEn || plugin.name;
        const fallbackDescription = plugin.transport === "stdio"
          ? (appLocale === "ko" ? "로컬 MCP 도구" : "Local MCP tools")
          : (appLocale === "ko" ? "연결된 MCP 도구" : "Connected MCP tools");
        return {
          id: plugin.id,
          name,
          description: (appLocale === "ko" ? catalog?.description : catalog?.descriptionEn) || fallbackDescription,
          enabled: plugin.enabled,
          ready: plugin.configurationValid !== false,
          // 로고 조회 재료 — 저장된 이름(`<slug>:<서버>` 형태일 수 있음)이 필요하다.
          // `name`은 이미 지역화·정제된 표시용이라 slug 추출에 쓸 수 없다.
          catalogId: plugin.catalogId,
          serverName: plugin.name,
          brandColor: catalog?.brandColor,
          mark: catalog?.mark,
        };
      })
      .sort((left, right) => Number(right.enabled && right.ready) - Number(left.enabled && left.ready) || left.name.localeCompare(right.name))];
  }, [appLocale, installedPlugins, pluginCatalog,skillPluginMentions]);
  const activeRunPrompt = busy
    ? (dispatchRunPrompt ?? liveRunPrompt ?? dispatchRunPromptRef.current)
    : liveRunPrompt;
  const workBusy = busy || teamPreflightBusy;
  // A renderer reload can reattach to an already-running invocation before a
  // fresh prompt exists in this component. In that path `activeRunPrompt` is
  // intentionally null, but the first typed event has already established the
  // run id in `activityStateRunId`. Treat that attached run as the owner of the
  // visible Activity instead of blanking it back to an optimistic empty state.
  const activeActivityRunId = activeRunPrompt?.runId ?? activityStateRunId;
  const activeRunOwnsActivity = Boolean(
    busy
    && activeActivityRunId
    && activityStateRunId === activeActivityRunId,
  );
  const renderedActivity = busy && !activeRunOwnsActivity
    ? initialOneActivityState()
    : activity;
  const renderedActivityStartedAt = busy && !activeRunOwnsActivity
    ? activeRunStartedAtRef.current
    : runStartedAt;
  const [workerSelection, setWorkerSelection] = useState<OneWorkerPanelSelection | null>(null);
  const workerChatId = selected?.chatId ?? conversation?.id ?? null;
  if (historyPageRef.current.chatId !== workerChatId) {
    historyPageRef.current = { chatId: workerChatId, generation: historyPageRef.current.generation + 1,
      initialized: false, hasOlder: false, cursor: null, loadedOlder: false, pending: false, error: false };
  }
  const inspectWorkerPanel = useCallback((runId: string, group: OneWorkerWorkGroup) => {
    if (!workerChatId || !runId || !group.agentId) return;
    setWorkerSelection({ chatId: workerChatId, runId, agentId: group.agentId, name: group.name });
    setContextRailOpen(true);
  }, [workerChatId, setContextRailOpen]);
  const workerRun = useMemo<OneWorkerPanelRun | null>(() => {
    if (!contextRailOpen || !workerSelection || !workerChatId || workerSelection.chatId !== workerChatId) return null;
    if (activityChatIdRef.current === workerChatId && activityStateRunId === workerSelection.runId) return { chatId: workerChatId, runId: workerSelection.runId, state: activity };
    const exact = threadRunsChatIdRef.current === workerChatId
      ? threadRuns.find((run) => run.runId === workerSelection.runId) : undefined;
    return exact ? { chatId: workerChatId, runId: exact.runId, state: exact.state } : null;
  }, [activity, activityStateRunId, contextRailOpen, threadRuns, workerChatId, workerSelection]);
  useEffect(() => { setWorkerSelection(null); }, [workerChatId]);
  const continuationProjectorRef = useRef(new ChatContinuationProjector());
  // Saved sends Main has not taken yet are part of the conversation the owner sees (after a reload too). A row with
  // the same words already on screen at or after the send (the optimistic or durable row) is that send.
  const transcriptMessages = useMemo<UiMessage[]>(() => {
    const rows = firstSendsToDraw(firstSends, messages, workerChatId);
    if (!rows.length) return messages;
    return [...messages, ...rows.map((entry): UiMessage => ({
      id: firstSendRowId(entry.intentId), intellectUiMessageId: firstSendRowId(entry.intentId), role: "user",
      text: entry.userPrompt, ...(entry.chatId ? { chatId: entry.chatId } : {}), createdAt: entry.createdAt,
    }))];
  }, [firstSends, messages, workerChatId]);
  const displayMessages = useMemo(() => continuationProjectorRef.current.project(workerChatId ?? "one-home", transcriptMessages, {
    key: (message) => message.intellectUiMessageId ?? (message.id === "one-live-response"
      ? `one-live:${activeActivityRunId ?? "pending"}` : message.durableMessageId ?? message.id),
    role: (message) => message.role,
    text: visibleOneMessageText,
    active: (message) => message.id === "one-live-response" && Boolean(message.streaming),
    run: (message) => message.continuationRunId,
    createdAt: (message) => message.createdAt ?? (message.id === "one-live-response" && renderedActivityStartedAt != null
      ? new Date(renderedActivityStartedAt).toISOString() : undefined),
  }).map((row): UiMessage => {
    const message = row.message;
    if (!row.continuation && !row.frozen) return message;
    return {
      ...message,
      id: row.id,
      intellectUiMessageId: row.continuation ? row.id : message.intellectUiMessageId ?? row.id,
      continuationSourceId: row.sourceId,
      continuationUiMessageId: message.intellectUiMessageId ?? message.id,
      continuationText: row.text,
      continuationMarkdownText: row.markdownText,
      continuationFirst: !row.continuation,
      continuationTail: row.tail,
      createdAt: row.createdAt,
      streaming: !row.frozen && row.tail && message.streaming,
      ...(!row.tail ? { goalResult: undefined, images: undefined, files: undefined, chatFiles: undefined, chatFileGroupIds: undefined } : {}),
    };
  }), [activeActivityRunId, transcriptMessages, renderedActivityStartedAt, workerChatId]);
  const transcriptIds = useMemo(() => displayMessages.map(message => message.id), [displayMessages]);
  const [historyWindow, setHistoryWindow] = useState<{ chatId: string | null; oldestId: string | null } | null>(null);
  const historyAnchor = historyWindow?.chatId === workerChatId ? historyWindow.oldestId : null;
  const historyStart = oneHistoryWindowStart(transcriptIds, historyAnchor, 24);
  const visibleMessages = useMemo(() => historyStart ? displayMessages.slice(historyStart) : displayMessages, [displayMessages, historyStart]);
  const historyWindowRef = useRef({ chatId: workerChatId, ids: transcriptIds, start: historyStart });
  historyWindowRef.current = { chatId: workerChatId, ids: transcriptIds, start: historyStart };
  const olderHistoryAvailable = historyPageRef.current.chatId === workerChatId && historyPageRef.current.hasOlder;
  const olderHistoryPending = historyPageRef.current.chatId === workerChatId && historyPageRef.current.pending;
  const olderHistoryError = historyPageRef.current.chatId === workerChatId && historyPageRef.current.error;
  void historyPageEpoch;
  const historyViewportRef = useRef<{ chatId: string | null; anchor: Element | null; top: number; scrollTop: number; scrollHeight: number } | null>(null);
  const preserveHistoryViewport = useCallback(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const top = scroller.getBoundingClientRect().top;
    const anchor = [...scroller.querySelectorAll("[data-one-message-id]")]
      .find(element => element.getBoundingClientRect().bottom > top) ?? null;
    historyViewportRef.current = { chatId: workerChatId, anchor, top: anchor?.getBoundingClientRect().top ?? 0,
      scrollTop: scroller.scrollTop, scrollHeight: scroller.scrollHeight };
  }, [workerChatId]);
  const revealEarlierHistory = async () => {
    const api = ipc();
    const meta = historyPageRef.current;
    if (!workerChatId || meta.chatId !== workerChatId || meta.pending || meta.error) return;
    if (historyStart > 0) {
      preserveHistoryViewport();
      setHistoryWindow({ chatId: workerChatId, oldestId: revealOneHistoryPage(transcriptIds, historyStart, 24) });
      return;
    }
    if (!api || !meta.hasOlder || !meta.cursor) return;
    const generation = meta.generation;
    meta.pending = true;
    setHistoryPageEpoch(current => current + 1);
    try {
      const page = await readOneChatHistoryPage(api, workerChatId, meta.cursor);
      if (historyPageRef.current !== meta || meta.generation !== generation || activeThreadChatIdRef.current !== workerChatId) return;
      const older = toUiMessages(page.messages);
      preserveHistoryViewport();
      meta.cursor = oneChatHistoryCursor(page.messages) ?? meta.cursor;
      meta.hasOlder = page.hasOlder;
      meta.loadedOlder = true;
      setHistoryWindow({ chatId: workerChatId, oldestId: older[Math.max(0, older.length - 24)]?.id ?? transcriptIds[0] ?? null });
      setMessages(current => {
        if (historyPageRef.current !== meta || meta.generation !== generation) return current;
        return mergeOneChatHistory(current, older, "older");
      });
    } catch {
      if (historyPageRef.current === meta && meta.generation === generation) meta.error = true;
    } finally {
      if (historyPageRef.current === meta) { meta.pending = false; setHistoryPageEpoch(current => current + 1); }
    }
  };
  // Typing and live events do not change historical timestamps. Reuse one
  // formatter and compute labels only when the transcript or locale changes.
  const messageTimeFormatter = useMemo(() => new Intl.DateTimeFormat(appLocale === "ko" ? "ko-KR" : "en-US", {
    hour: "2-digit", minute: "2-digit",
  }), [appLocale]);
  const messageTimeLabels = useMemo(() => new Map(visibleMessages.map(message => {
    const date = new Date(message.createdAt ?? "");
    return [message.id, Number.isFinite(date.getTime()) ? messageTimeFormatter.format(date) : ""] as const;
  })), [visibleMessages, messageTimeFormatter]);
  const liveResponseMessage = visibleMessages.find((message) => (message.continuationSourceId ?? message.id) === "one-live-response"
    && message.continuationTail !== false);
  const liveResponseMounted = Boolean(liveResponseMessage);
  const livePromptMounted = Boolean(activeRunPrompt && isPromptOnScreen(visibleMessages, activeRunPrompt.text));
  // Ongoing work belongs to the current reply below the latest follow-up,
  // including the textless working row before its first new words arrive.
  const liveWorkAnchorMessageId = workBusy && liveResponseMounted ? liveResponseMessage!.id : null;
  const liveWorkBlock = workBusy
    ? (
      <OneTurnWork
        key={`work:live:${activeActivityRunId ?? "pending"}`}
        onInspectWorker={activeActivityRunId ? (group) => inspectWorkerPanel(activeActivityRunId, group) : undefined}
        state={renderedActivity}
        artifactScope={(selected?.chatId ?? conversation?.id) && activeActivityRunId ? { chatId: (selected?.chatId ?? conversation?.id)!, runId: activeActivityRunId } : undefined}
        busy
        startedAt={renderedActivityStartedAt}
        locale={appLocale}
        workspacePath={workspacePath}
      />
    )
    : null;
  // Settled blocks for every past run of this conversation. Between a run's
  // terminal event and the ledger re-read, the just-settled run is still only
  // in live `activity`; it is drawn from there so the block never blinks out.
  const threadWorkPlan = useMemo(() => {
    const runs: OneThreadRunBlock[] = [...threadRuns];
    const settledLiveRunId = !workBusy ? (activityStateRunId ?? activityEventRunIdRef.current) : null;
    if (
      settledLiveRunId
      && activity.items.length > 0
      && !runs.some((run) => run.runId === settledLiveRunId)
    ) {
      runs.push({
        runId: settledLiveRunId,
        startedAt: runStartedAt != null ? new Date(runStartedAt).toISOString() : (activity.items[0]?.observedAt ?? new Date().toISOString()),
        status: activity.terminalStatus ?? "completed",
        state: activity,
      });
    }
    return planOneThreadWork({
      // Plan against the loaded transcript, then mount only the visible page.
      // Planning against its tail would turn every older run into a leading block.
      messages: messages.map((message) => ({ id: message.id, role: message.role, createdAt: message.createdAt })),
      runs,
      excludeRunId: workBusy ? activeActivityRunId : null,
    });
  }, [activeActivityRunId, activity, activityStateRunId, messages, runStartedAt, threadRuns, workBusy]);
  const leadingRunIds = useMemo(() => threadWorkPlan.leading.map(block => block.runId), [threadWorkPlan.leading]);
  const [leadingHistoryWindow, setLeadingHistoryWindow] = useState<{ chatId: string | null; oldestId: string | null } | null>(null);
  const leadingHistoryAnchor = leadingHistoryWindow?.chatId === workerChatId ? leadingHistoryWindow.oldestId : null;
  const leadingHistoryStart = oneHistoryWindowStart(leadingRunIds, leadingHistoryAnchor, 3);
  const visibleLeadingWork = historyStart ? [] : threadWorkPlan.leading.slice(leadingHistoryStart);
  useLayoutEffect(() => {
    const previous = historyViewportRef.current;
    historyViewportRef.current = null;
    const scroller = scrollRef.current;
    if (!previous || previous.chatId !== workerChatId || !scroller) return;
    scroller.scrollTop += previous.anchor?.isConnected
      ? previous.anchor.getBoundingClientRect().top - previous.top
      : scroller.scrollHeight - previous.scrollHeight;
  }, [workerChatId, historyStart, leadingHistoryStart]);
  // Housekeeping host rows (effect check, wait, cycle, resume, One reviewing handed-off work; native-harness notyet NH26)
  // are drawn nowhere: not folded into a work block, not a quiet line. Matched by the durable typed marker, never by wording.
  const housekeepingMessageIds = useMemo(() => new Set(visibleMessages
    .filter((message) => isHousekeepingHostNotice(normalizeChatHostNotice(message.role, message.hostNotice)))
    .map((message) => message.id)), [visibleMessages]);
  /*
   * One failure surface per run (a run drew a red failure block AND a Hope bubble "the run
   * failed …", both still up after a later run took the request over). By the durable marker (runId + status), never by
   * wording, and without a fold or a quiet line in One (NH26): a failure line about a run whose request a later run took
   * over (block supersededByRunId) is history; an app-side failure line ("app-failed") about a run this thread draws is
   * already said by that run's block. Neither is drawn as a bubble. Main's history read marks the first one "recovered"
   * too; this covers rows already on screen when the takeover happened.
   */
  const settledFailureLineIds = useMemo(() => {
    const drawn = new Set(threadRuns.map((run) => run.runId));
    const superseded = new Set(threadRuns.filter((run) => run.supersededByRunId).map((run) => run.runId));
    const ids = new Set<string>();
    for (const message of visibleMessages) {
      const notice = normalizeChatHostNotice(message.role, message.hostNotice);
      if (notice?.purpose !== "host-status" || (notice.status !== "needs-owner" && notice.status !== "app-failed")) continue;
      if (superseded.has(notice.runId) || (notice.status === "app-failed" && drawn.has(notice.runId))) ids.add(message.continuationSourceId ?? message.id);
    }
    return ids;
  }, [threadRuns, visibleMessages]);
  /*
   * ★ A run Main executes that this screen never attached to must read as live and finish only when Main settles it
   * (production Yotube: Goal turn bb73a150, resumed by the 1.3.64 update restart's sweep, worked for 12+ minutes
   * while the room drew it as a finished "명령 22개 실행함" block with no time and a still dot). The chat timeline is a
   * ledger read and calls such a run "interrupted"; Main's receipt (invoke:receipt) is the authority. Ask Main about those
   * blocks, follow a live one like any run this screen did not start, keep its rows fresh while it stays unattached, and
   * re-read it once its receipt settles.
   */
  const openRunCheckedRef = useRef<Set<string>>(new Set());
  const unattachedOpenRunKey = useMemo(() => unattachedOpenThreadRuns(threadRuns, workBusy ? activeActivityRunId : null, openRunCheckedRef.current)
    .map((run) => `${run.runId}:${run.status}`).join("|"), [activeActivityRunId, threadRuns, workBusy]);
  useEffect(() => {
    if (!unattachedOpenRunKey) return;
    const api = ipc();
    const chatId = threadRunsChatIdRef.current;
    if (!api || !chatId) return;
    let cancelled = false;
    let inFlight = false;
    const check = async () => {
      if (cancelled || inFlight || (typeof document !== "undefined" && document.hidden)) return;
      const blocks = unattachedOpenThreadRuns(threadRunsRef.current, runIdRef.current, openRunCheckedRef.current);
      if (!blocks.length || threadRunsChatIdRef.current !== chatId) return;
      inFlight = true;
      try {
        const receipts = await Promise.all(blocks.map((block) => api.invoke.receipt(block.runId).catch(() => null)));
        if (cancelled || threadRunsChatIdRef.current !== chatId) return;
        const plan = reconcileOpenThreadRuns(blocks, receipts);
        if (openRunCheckedRef.current.size > 512) openRunCheckedRef.current.clear();
        for (const key of plan.confirmed) openRunCheckedRef.current.add(key);
        if (plan.live.length && !runIdRef.current && runChatIdRef.current === chatId) followActiveRunRef.current(chatId);
        const reread = [...plan.live, ...plan.settled];
        if (!reread.length) return;
        const fresh = (await Promise.all(reread.map(async (receipt) => {
          const events = await api.runLedger.events(receipt.runId, THREAD_RUN_EVENTS_PER_RUN).catch(() => null);
          // A run longer than the block's event window lists the outputs it wrote past it too and reads settled.
          return events ? projectThreadRuns(await withLateRunRows(api, [{ receipt, events }], THREAD_RUN_EVENTS_PER_RUN))[0] ?? null : null;
        }))).filter((block): block is OneThreadRunBlock => Boolean(block));
        if (cancelled || threadRunsChatIdRef.current !== chatId || !fresh.length) return;
        setThreadRuns((current) => threadRunsChatIdRef.current === chatId ? replaceThreadRunBlocks(current, fresh) : current);
      } finally {
        inFlight = false;
      }
    };
    void check();
    // A run this window is not attached to is re-read when the conversation changes (a store signal) and on one safety net, not every 5 s.
    const off = watchChat(chatId, () => { void check(); });
    return () => {
      cancelled = true;
      off();
    };
  }, [unattachedOpenRunKey]);
  const durableThreadBrowserUrl = useMemo(() => {
    for (let index = threadRuns.length - 1; index >= 0; index -= 1) {
      const url = taskBrowserUrl(threadRuns[index].state.items);
      if (url) return url;
    }
    return undefined;
  }, [threadRuns]);
  /*
   * 브라우저를 쓴 적 있는 대화라는 이유로 오른쪽 패널을 저 혼자 열던 자리
   * (제거, 사용자 지시 "우측사이드바 디폴트로 접히고"). 열림 상태가
   * 저장까지 돼서, 한 번 열린 뒤로는 무엇을 지워도 다시 열린 채로 시작했다.
   */
  const searchTriggerRef = useRef<HTMLButtonElement>(null);
  const searchSheetRef = useRef<HTMLElement>(null);
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const composerInputRef = useRef<HTMLTextAreaElement>(null);
  const railRevealButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!railOpen || railMode === "settings") return;
    const closeDrawer = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest('[role="dialog"],[role="alertdialog"],[role="menu"]')) return;
      event.preventDefault();
      setRailOpen(false);
      window.requestAnimationFrame(() => railRevealButtonRef.current?.focus());
    };
    document.addEventListener("keydown", closeDrawer);
    return () => document.removeEventListener("keydown", closeDrawer);
  }, [railOpen, railMode]);
  const scrollRef = useRef<HTMLDivElement>(null);
  // State, not a ref: the dock mounts after the first render, and an effect keyed
  // on a ref never re-ran, so the dock height was never observed.
  const [composerDockEl, setComposerDockEl] = useState<HTMLDivElement | null>(null);
  /*
   * 작성창 하단 툴바는 늘 한 줄이고 입력 줄 아래에 있다 — 넘치면 칩 글자를 접는다(OneShell.module.css [data-fit]).
   * the product rule (방 "Yotube", 목표 실행 중): 툴바가 두 줄로 꺾이자 고정 높이 툴바 행에서 위로 넘쳐 입력 줄을 덮었다.
   * 작성창은 대화가 열린 뒤에야 그려질 수 있어 ref 객체 대신 요소 상태로 받는다 — 요소가 생기면 훅이 다시 붙는다.
   */
  const [composerToolsEl, setComposerToolsEl] = useState<HTMLDivElement | null>(null);
  const composerToolsRef = useMemo(() => ({ current: composerToolsEl }), [composerToolsEl]);
  useToolbarFit(composerToolsRef);
  const [showScrollToLatest, setShowScrollToLatest] = useState(false);
  const resultTopRef = useRef<HTMLDivElement>(null);
  const attachmentDragDepthRef = useRef(0);
  const attachmentDraftsRef = useRef<OneAttachmentDraft[]>([]);
  // A submitted image keeps using its local blob URL until Main returns the
  // durable attachment URL. Revoking it with the composer draft made the image
  // disappear between optimistic send and history reload.
  const submittedAttachmentPreviewUrlsRef = useRef(new Set<string>());
  const attachmentThreadRef = useRef<string | null>(null);
  const autoResolvingProposalRef = useRef<string | null>(null);
  // A refused automatic start re-publishes the proposal, which re-runs the start effect. Bound the attempts per proposal.
  const autoResolveFailuresRef = useRef(new Map<string, number>());
  const attemptedTeamRunIdsRef = useRef(new Set<string>());
  const settledRejectedTeamRunIdsRef = useRef(new Set<string>());
  const automationRunPendingRef = useRef(new Set<string>());
  const pluginMutationPendingRef = useRef(new Set<string>());
  const runIdRef = useRef<string | null>(null);
  const runTaskIdRef = useRef<string | null>(null);
  const runChatIdRef = useRef<string | null>(null);
  // Only the stop notice for this exact run may be cleared by terminal
  // reconciliation; unrelated action notices must survive.
  const cancelNoticeRunIdRef = useRef<string | null>(null);
  const cancelNoticeTextRef = useRef<string | null>(null);
  /*
   * Stop drops the work queued behind a run, never what the owner wrote: Main discards the chat's queued
   * directions on stop/pause (InvocationService.cancel, stopGoal), so the strip's texts go back into that chat's
   * composer to send again or edit, as Codex restores queued messages on interrupt. Production to
   *: 6 of 34 owner directions were discarded by a stop or Goal pause and reached no one.
   */
  const returnQueuedSteersToComposer = useCallback((chatId: string) => {
    const returned = queuedSteersRef.current.filter((item) => item.chatId === chatId).map((item) => item.text);
    setQueuedSteers((current) => current.filter((item) => item.chatId !== chatId));
    if (!returned.length) return;
    const merge = (current: string) => [current, ...returned].filter(Boolean).join("\n");
    if (activeThreadChatIdRef.current === chatId) setComposer(merge);
    else writeOneComposerDraft(`chat:${chatId}`, { composer: merge(readOneComposerDraft(`chat:${chatId}`).composer) });
  }, []);
  /** One handoff has no separate cancel authority; interrupt uses the same
   * Main-owned invocation cancel path as the composer Stop action. */
  const pauseLocalFollowups = useCallback((chatId: string): boolean => {
    try {
      for (const item of readOneFollowupOutbox(window.localStorage, chatId)) locallyStoppedFollowupIdsRef.current.add(item.intentId);
      pauseOneFollowupOutbox(window.localStorage, chatId);
      if (activeThreadChatIdRef.current === chatId) setLocalFollowupIntents(readOneFollowupOutbox(window.localStorage, chatId));
      return true;
    } catch {
      setActionNotice(appLocale === "ko" ? "로컬 추가 지시의 정지 저장을 확인하지 못했습니다. 이 화면에서는 자동 전달을 중단했지만 다시 열기 전에 글을 확인해 주세요." : "Local follow-up pause could not confirm storage. Delivery is paused in this view; review the saved text before reopening it.");
      return false;
    }
  }, [appLocale]);
  const cancelActiveRun = useCallback((reason: string) => {
    const chatId = runChatIdRef.current ?? activeThreadChatIdRef.current;
    const localPauseFailed = chatId ? !pauseLocalFollowups(chatId) : false;
    const api = ipc();
    const localRunId = runIdRef.current;
    if (!localRunId) {
      // Stop pressed while the message is still being prepared (no run yet): its open preflight row is the room's only open row and refuses every later
      // send until it is released. Hold it now (the same call a model change makes) and drop the local handle, so a waiting send goes at the next look (A10).
      const preparing = preflightSubmissionRef.current;
      if (api && preparing && (!chatId || preparing.chatId === chatId)) {
        preflightSubmissionGenerationRef.current += 1;
        void api.invoke.preflightSubmissionHold(preparing.submissionId).catch(() => null).then(() => {
          if (preflightSubmissionRef.current?.submissionId === preparing.submissionId) preflightSubmissionRef.current = null;
          showFirstSendsRef.current(preparing.chatId);
        });
      }
      // A run Main started by itself (an answered question's continuation, a Goal pass) has no id on this screen: Main names the chat's current turn
      // and that turn is stopped like any other (lib/stop-run-target.ts).
      // The conversation's one Stop finds that turn itself and takes back every send that has not started (api.chat.stop).
      if (api && chatId) requestRunStop(`chat-stop:${chatId}`);
      return;
    }
    requestRunStop(localRunId);
    function requestRunStop(runId: string) {
    if (!api) {
      requestOneOperationalRecovery(reason, new Error("Desktop bridge unavailable"));
      setActionNotice(appLocale === "ko"
        ? "Desktop에 연결되지 않아 작업을 멈추지 못했습니다. 실행은 계속되고 있습니다."
        : "The work could not be stopped because Desktop is unavailable. The run is still active.");
      return;
    }
    const stopNotice = (appLocale === "ko" ? "중단 요청을 전달했습니다. 종료 결과를 기다리는 중입니다…" : "Stop requested. Waiting for the terminal result…")
      + (localPauseFailed ? (appLocale === "ko" ? " 로컬 지시의 정지 저장은 확인하지 못했습니다. 다시 열기 전에 확인해 주세요." : " Local pause storage is unconfirmed; review before reopening.") : "");
    // Claim the notice before crossing IPC. Main may publish a terminal event
    // synchronously while cancel is still waiting for its acknowledgement.
    cancelNoticeRunIdRef.current = runId;
    cancelNoticeTextRef.current = stopNotice;
    setActionNotice(stopNotice);
    // The conversation's one Stop: the live run and every send that has not started. The words of the sends Main took back go into the input box.
    const stopChatId = chatId ?? runChatIdRef.current ?? activeThreadChatIdRef.current;
    void (stopChatId ? api.chat.stop(stopChatId) : Promise.reject(new Error("chat_stop_no_chat"))).then((receipt) => {
      if (!chatStopAccepted(receipt)) throw new Error("chat_stop_receipt_refused");
      const back = withdrawnWords(receipt);
      if (back.length) {
        if (activeThreadChatIdRef.current === stopChatId) setComposer((current) => [current, ...back].filter(Boolean).join("\n"));
        else writeOneComposerDraft(`chat:${stopChatId}`, { composer: [readOneComposerDraft(`chat:${stopChatId}`).composer, ...back].filter(Boolean).join("\n") });
      }
      // Nothing was running: no terminal event will come, so the pending notice ends here.
      if (!receipt.runId) {
        if (cancelNoticeRunIdRef.current === runId) { const notice = cancelNoticeTextRef.current; cancelNoticeRunIdRef.current = null; cancelNoticeTextRef.current = null; setActionNotice((current) => (current === notice ? null : current)); }
        return;
      }
      // Main accepted the terminal action. The run remains visibly busy until
      // its terminal event arrives, but directions Main just discarded leave
      // the queue now and go back to the composer.
      if ((runIdRef.current && runIdRef.current !== runId) || cancelNoticeRunIdRef.current !== runId) return;
      pendingSteersRef.current = [];
      if (runChatIdRef.current) returnQueuedSteersToComposer(runChatIdRef.current);
      else setQueuedSteers([]);
    }).catch(() => {
      // Rejection means nothing was cancelled; preserve the active run and its
      // queued directions instead of leaving a false stopped/pending screen.
      if (cancelNoticeRunIdRef.current !== runId) return;
      const notice = cancelNoticeTextRef.current;
      cancelNoticeRunIdRef.current = null;
      cancelNoticeTextRef.current = null;
      const rejection = appLocale === "ko"
        ? "작업 중단 요청이 거절되었습니다. 실행과 대기 중 지시는 그대로입니다. 다시 시도해 주세요."
        : "The stop request was rejected. The run and queued directions are unchanged; try again.";
      setActionNotice((current) => current === notice ? rejection : current);
    });
    }
  }, [appLocale, pauseLocalFollowups, returnQueuedSteersToComposer]);
  /*
   * ★화면에 지금 떠 있는 메시지가 **어느 대화의 것인가**.
   *
   * 스레드 로딩은 "이 대화에 실행이 붙어 있는가"(attachment)로 히스토리 로드를 건너뛰고
   * 있었다. 그런데 그 질문은 화면 내용과 무관하다. 진행 중인 B 를 보다가 A 로 갔다
   * 돌아오면 B 에는 여전히 실행이 붙어 있으므로 로드를 건너뛰고, 화면에는 조금 전
   * A 의 메시지가 그대로 남는다 — 사용자에게는 두 세션이 하나로 합쳐진 것처럼 보인다.
   * 건너뛰어도 되는 경우는 오직 "화면이 이미 이 대화를 그리고 있을 때"뿐이다.
   */
  const shownThreadChatIdRef = useRef<string | null>(null);
  /** 기록 읽기가 마지막으로 화면에 도착한 대화 — 도착 전 빈 화면을 "빈 대화"로 오보하지 않게. */
  const [hydratedThreadChatId, setHydratedThreadChatId] = useState<string | null>(null);
  /**
   * 화면에 보이는 대화가 몇 번 바뀌었는가 — 늦게 온 옛 읽기가 새 것을 덮지 못하게 하는 번호표.
   *
   * Work 는 이 규칙을 갖고 있고 One 은 없었다. 그래서 같은 대화에 대한 기록 읽기 두 개가
   * 순서가 뒤바뀌어 도착하면 **오래된 쪽이 이겨** 방금 친 말풍선이 사라졌다가 다시 나타났다.
   * 화면을 바꾸는 모든 자리에서 이 번호를 올리고, 비동기 읽기는 시작할 때 번호를 적어 두었다가
   * 값을 넣기 직전에 같은 번호인지 확인한다.
   */
  const oneTranscriptRevisionRef = useRef(0);
  const streamTextRef = useRef("");
  // Streamed text, teammate text and thought deltas commit together once per frame (at most every 50 ms) instead of
  // re-rendering the shell per chunk. Anything that resets the live answer or ownership flushes it first.
  const streamFrameRef = useRef<FrameBatcher | null>(null);
  useEffect(() => () => { streamFrameRef.current?.cancel(); }, []);
  const unsubscribeRunRef = useRef<(() => void) | null>(null);
  const selectedTaskIdRef = useRef(selectedTaskId);
  const selectedConversationIdRef = useRef(selectedConversationId);
  const onePaneCommitWaiterRef = useRef(createOnePaneCommitWaiter());
  const navigationEpochRef = useRef(0);
  const homeTransitionPendingRef = useRef(false);
  // A first send is rendered optimistically before Main has returned the new
  // chat row. The still-mounted home-thread effect must not interpret that
  // short interval as a real navigation back to an empty home and erase the
  // person's text/photo. Ownership transfers when the new chat becomes the
  // active thread below.
  const freshChatSubmissionPendingRef = useRef(false);
  const pendingNewChatDraftCarryRef = useRef<{ chatId: string; navigationEpoch: number } | null>(null);
  const introDeferralInFlightRef = useRef<string | null>(null);
  const searchRequestRef = useRef(0);
  attachmentDraftsRef.current = attachmentDrafts;

  // Keep route identity in refs only after the URL has actually committed.
  // Assigning these during render reintroduced the previous chat between the
  // "New conversation" click and Next's search-param update, so a fast submit
  // could append the turn to the old conversation even though the home screen
  // was already visible.
  useEffect(() => {
    if (homeTransitionPendingRef.current) {
      // Ignore a late search-param commit from the thread we just left. Once
      // the empty /one route lands, normal route synchronization resumes.
      if (selectedTaskId || selectedConversationId) return;
      homeTransitionPendingRef.current = false;
    }
    selectedTaskIdRef.current = selectedTaskId;
    selectedConversationIdRef.current = selectedConversationId;
    // 어떤 길로 들어왔든(목록 클릭·주소 복원·앱 재시작) 지금 보고 있는 대화를 기억한다.
    // 목록 클릭에만 걸어 두면 주소로 들어온 경우를 놓쳐 다음 실행에서 홈으로 떨어진다.
    if (selectedConversationId) rememberLast(selectedConversationId);
  }, [selectedConversationId, selectedTaskId]);

  useEffect(() => () => {
    for (const item of attachmentDraftsRef.current) {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    }
    for (const previewUrl of submittedAttachmentPreviewUrlsRef.current) {
      URL.revokeObjectURL(previewUrl);
    }
    submittedAttachmentPreviewUrlsRef.current.clear();
  }, []);

  const clearAttachmentDrafts = useCallback((options?: { preserveSubmittedPreviews?: boolean }) => {
    const current = attachmentDraftsRef.current;
    attachmentDraftsRef.current = [];
    for (const item of current) {
      if (!item.previewUrl) continue;
      if (options?.preserveSubmittedPreviews) {
        submittedAttachmentPreviewUrlsRef.current.add(item.previewUrl);
      } else {
        URL.revokeObjectURL(item.previewUrl);
      }
    }
    setAttachmentDrafts([]);
    setAttachmentError(null);
    setAttachmentDragActive(false);
    attachmentDragDepthRef.current = 0;
    if (attachmentInputRef.current) attachmentInputRef.current.value = "";
  }, []);

  useEffect(() => {
    const visibleImageUrls = new Set(messages.flatMap((message) => message.images ?? []));
    for (const previewUrl of submittedAttachmentPreviewUrlsRef.current) {
      if (visibleImageUrls.has(previewUrl)) continue;
      URL.revokeObjectURL(previewUrl);
      submittedAttachmentPreviewUrlsRef.current.delete(previewUrl);
    }
  }, [messages]);

  const scrollFollow = useMemo(() => createOneScrollFollow(
    (callback) => window.requestAnimationFrame(callback), (id) => window.cancelAnimationFrame(id),
  ), []);
  useEffect(() => () => scrollFollow.cancel(), [scrollFollow]);

  const scrollToLatest = useCallback((behavior: ScrollBehavior = "smooth") => {
    readerLeftLatestRef.current = false;
    const owner = activeThreadChatIdRef.current;
    const target = scrollRef.current;
    scrollFollow.schedule(() => scrollRef.current === target && activeThreadChatIdRef.current === owner, () => {
      const scroller = scrollRef.current;
      if (!scroller) return;
      scroller.scrollTo({ top: scroller.scrollHeight, behavior });
      setShowScrollToLatest(false);
    });
  }, [scrollFollow]);

  /*
   * ★위로 올린 사람은 흐름이 다시 끌어내리지 않는다 (실측, X Marketing).
   *   따라가기가 "맨 아래 160px 안" 만 봐서, 답이 흐르는 중에 휠 한 칸(100px)씩 올리면 다음 조각이
   *   곧바로 맨 아래로 되돌렸다 — 800px 올려도 맨 아래에서 21px 에 머물렀다. 위로 움직인 것은 사람의 뜻이다.
   *   맨 아래에 다시 닿으면 따라가기가 돌아온다(내용이 줄어 브라우저가 올린 것도 거기서 풀린다).
   */
  const readerLeftLatestRef = useRef(false);
  const lastScrollTopRef = useRef(0);
  const syncScrollToLatestButton = useCallback(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const distanceFromBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
    if (scroller.scrollTop < lastScrollTopRef.current - 1) readerLeftLatestRef.current = true;
    if (distanceFromBottom <= 4) readerLeftLatestRef.current = false;
    lastScrollTopRef.current = scroller.scrollTop;
    const hasOverflow = scroller.scrollHeight - scroller.clientHeight > 96;
    setShowScrollToLatest(hasOverflow && distanceFromBottom >= 96);
  }, []);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const leaveLatest = () => {
      readerLeftLatestRef.current = true;
      scrollFollow.cancel();
      // Freeze the visible boundary while someone reads. New messages must
      // neither evict the row they are reading nor unfold earlier history.
      const current = historyWindowRef.current;
      if (current.start > 0) setHistoryWindow(previous => previous?.chatId === current.chatId && previous.oldestId
        ? previous : { chatId: current.chatId, oldestId: current.ids[current.start] ?? null });
    };
    const wheel = (event: WheelEvent) => { if (event.deltaY < 0) leaveLatest(); };
    const key = (event: KeyboardEvent) => {
      if (["ArrowUp", "PageUp", "Home"].includes(event.key)) leaveLatest();
    };
    scroller.addEventListener("wheel", wheel, { passive: true });
    scroller.addEventListener("touchstart", leaveLatest, { passive: true });
    scroller.addEventListener("keydown", key);
    return () => {
      scrollFollow.cancel();
      scroller.removeEventListener("wheel", wheel);
      scroller.removeEventListener("touchstart", leaveLatest);
      scroller.removeEventListener("keydown", key);
    };
  }, [conversation?.id, selected?.chatId, scrollFollow]);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const sync = () => syncScrollToLatestButton();
    sync();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
    observer?.observe(scroller);
    if (scroller.firstElementChild) observer?.observe(scroller.firstElementChild);
    return () => observer?.disconnect();
  }, [conversation?.id, messages.length, receipt?.runId, selected?.taskId, syncScrollToLatestButton, threadRuns.length]);

  useEffect(() => {
    const dock = composerDockEl;
    if (!dock) return;
    let previousHeight = Math.ceil(dock.getBoundingClientRect().height);
    const update = () => {
      const height = Math.ceil(dock.getBoundingClientRect().height);
      dock.parentElement?.style.setProperty("--one-composer-dock-height", `${height}px`);
      // The dock is a flex sibling of the conversation, so growing it (a Goal
      // prompt, queued instruction) shrinks the scroller from the bottom. If the
      // reader was at the latest message, keep it in view instead of pushing it
      // under the fold.
      const grew = height - previousHeight;
      previousHeight = height;
      const scroller = scrollRef.current;
      if (grew > 0 && !readerLeftLatestRef.current && scroller && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= grew + 24) {
        scroller.scrollTop = scroller.scrollHeight;
      }
    };
    update();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    observer?.observe(dock);
    return () => {
      observer?.disconnect();
      dock.parentElement?.style.removeProperty("--one-composer-dock-height");
    };
  }, [composerDockEl]);

  /**
   * 대화를 처음 그릴 때 맨 아래에 **붙여 둔다**.
   *
   * ★한 번만 내리면 안 된다 (실측): 60개짜리 대화를 열면 1180px 창에서는
   *   내려갔는데 1440px 창에서는 그대로 맨 위였다. 첫 프레임 뒤에도 폰트·이미지·코드
   *   블록이 자리를 잡으며 전체 높이가 계속 늘기 때문이다. 몇 번 더 따라 내려간다.
   *   ★사람이 손을 대면 즉시 멈춘다 — 읽던 자리를 뺏는 건 안 내려가는 것보다 나쁘다.
   */
  const pinToLatest = useCallback(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const owner = activeThreadChatIdRef.current;
    let stopped = false;
    readerLeftLatestRef.current = false;
    const stop = () => { stopped = true; cleanup(); };
    const cleanup = () => {
      for (const id of timers) window.clearTimeout(id);
      scroller.removeEventListener("wheel", stop);
      scroller.removeEventListener("touchstart", stop);
      window.removeEventListener("keydown", stop);
    };
    const go = () => {
      if (stopped || readerLeftLatestRef.current || activeThreadChatIdRef.current !== owner) return;
      const node = scrollRef.current;
      if (!node || node !== scroller) return;
      node.scrollTo({ top: node.scrollHeight, behavior: "auto" });
    };
    const timers = [0, 80, 250, 600].map((delay) => window.setTimeout(go, delay));
    scroller.addEventListener("wheel", stop, { passive: true });
    scroller.addEventListener("touchstart", stop, { passive: true });
    window.addEventListener("keydown", stop);
    const cleanupTimer = window.setTimeout(cleanup, 900);
    return () => { stop(); window.clearTimeout(cleanupTimer); };
  }, []);

  /**
   * 흘러나오는 답을 따라 내려간다 — **맨 아래를 보고 있을 때만.**
   *
   * 사람이 위로 올려 읽는 중이면 아무것도 하지 않는다. 읽던 자리를 뺏으면
   * 안 따라가는 것보다 나쁘다.
   */
  const followStreamToLatest = useCallback(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const distanceFromBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
    if (readerLeftLatestRef.current || distanceFromBottom > 160) return;
    const owner = activeThreadChatIdRef.current;
    scrollFollow.schedule(() => !readerLeftLatestRef.current
      && scrollRef.current === scroller && activeThreadChatIdRef.current === owner, () => {
      scroller.scrollTo({ top: scroller.scrollHeight, behavior: "auto" });
    });
  }, [scrollFollow]);

  // Terminal receipts update content in place. Stream following already owns
  // the latest edge; only the explicit result action changes the reader's anchor.

  const closeSearch = useCallback(() => setSearchOpen(false), []);
  useDismissibleLayer({
    open: searchOpen,
    roots: [searchSheetRef],
    onDismiss: closeSearch,
    restoreFocusRef: searchTriggerRef,
  });

  const trapSearchFocus = useCallback((event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== "Tab") return;
    const root = searchSheetRef.current;
    if (!root) return;
    const focusable = [...root.querySelectorAll<HTMLElement>(
      "button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href]",
    )].filter((item) => item.getAttribute("aria-hidden") !== "true");
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (document.activeElement === root) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    } else if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }, []);

  const requestOneSearch = useCallback(async (input: {
    query: string;
    includeArchived: boolean;
    cursor?: string | null;
    append?: boolean;
  }) => {
    const api = ipc();
    const value = input.query.replace(/\s+/g, " ").trim();
    if (!value) return;
    if (!api?.oneSearch) {
      requestOneOperationalRecovery("one-search", new Error("Desktop bridge unavailable"));
      return;
    }
    const requestId = ++searchRequestRef.current;
    if (input.append) setSearchLoadingMore(true);
    else setSearchLoading(true);
    setSearchFailed(false);
    try {
      const page = await api.oneSearch.search({
        contractVersion: ONE_SEARCH_CONTRACT_VERSION,
        query: value,
        limit: 20,
        cursor: input.cursor ?? null,
        includeArchived: input.includeArchived,
      });
      if (requestId !== searchRequestRef.current) return;
      setSearchHits((current) => input.append ? [...current, ...page.hits] : page.hits);
      setSearchNextCursor(page.nextCursor);
    } catch (cause) {
      if (requestId !== searchRequestRef.current) return;
      if (!input.append) {
        setSearchHits([]);
        setSearchNextCursor(null);
      }
      requestOneOperationalRecovery("one-search", cause);
      setSearchFailed(true);
    } finally {
      if (requestId === searchRequestRef.current) {
        setSearchLoading(false);
        setSearchLoadingMore(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!searchOpen) {
      searchRequestRef.current += 1;
      setSearchLoading(false);
      setSearchLoadingMore(false);
      return;
    }
    const value = query.replace(/\s+/g, " ").trim();
    if (!value) {
      searchRequestRef.current += 1;
      setSearchHits([]);
      setSearchNextCursor(null);
      setSearchFailed(false);
      setSearchLoading(false);
      setSearchLoadingMore(false);
      return;
    }
    setSearchLoading(true);
    const timer = window.setTimeout(() => {
      void requestOneSearch({ query: value, includeArchived: searchIncludeArchived });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [query, requestOneSearch, searchIncludeArchived, searchOpen]);

  // The 5 s poll reuses the last task projections unless something that feeds them moved (perf review R-05).
  const projectionReadRef = useRef<{ dirty: boolean; at: number | null; items: OneTaskProjection[]; active: string; pending: string; context: string }>(
    { dirty: true, at: null, items: [], active: "", pending: "", context: "" });
  // A pane of Home's Space reads its own chat and the few shared things it draws with - never the conversation list, the task
  // projections, the memory and the other rail data (2.0 H1; a pane of four would read all of them four times).
  const refreshEmbeddedRead = useCallback(async (options: { includeOrg?: boolean } = {}) => {
    const api = ipc();
    const chatId = selectedConversationIdRef.current;
    if (!api || !chatId) { setLoaded(true); return; }
    const readIdentityGeneration = identityGeneration.current;
    try {
      const [active, profile, org, taskforceRows, chat] = await Promise.all([
        readSharedOnce("active-chats", () => api.invoke.activeChats()).catch(() => [] as string[]),
        readSharedOnce("one-profile", () => api.oneProfile.get()).catch(() => null),
        options.includeOrg !== false ? readSharedOnce("one-org", () => api.oneOrg.get()).catch(() => null) : Promise.resolve(null),
        readSharedOnce("one-taskforces", () => api.oneTaskforces.list()).catch(() => []),
        api.chats.get(chatId).catch(() => null),
      ]);
      if (selectedConversationIdRef.current !== chatId) return;
      setActiveChatIds(keepPrevIfDeepEqual(active));
      if (readIdentityGeneration === identityGeneration.current && profile) setOneProfile(keepPrevIfDeepEqual(profile));
      if (org) setOneOrgState(keepPrevIfDeepEqual(org));
      setTaskforces(keepPrevIfDeepEqual(taskforceRows));
      const taskforceChatIds = new Set(taskforceRows.map((taskforce) => taskforce.chatId));
      const mine = chat && chat.originSurface === "one" ? (taskforceChatIds.has(chat.id) ? { ...chat, isTaskforce: true } : chat) : null;
      setConversations(keepPrevIfDeepEqual(mine ? [mine] : []));
      setSelected(null);
      setConversation(keepPrevIfDeepEqual(mine));
      setReceipt(null);
      setError(null);
    } catch (cause) {
      requestOneOperationalRecovery("one-load", cause);
      setError(null);
    } finally {
      setLoaded(true);
    }
  }, []);
  const refreshAllRead = useCallback(async (options: { includeOrg?: boolean; poll?: boolean } = {}) => {
    if (embedRef.current) return refreshEmbeddedRead(options);
    const readIdentityGeneration = identityGeneration.current;
    const includeOrg = options.includeOrg !== false;
    const api = ipc();
    if (!api) {
      requestOneOperationalRecovery("one-refresh", new Error("Desktop bridge unavailable"));
      setLoaded(true);
      setProjections([]);
      setConversations([]);
      setTaskforces([]);
      setActiveChatIds([]);
      setConfirmations([]);
      setOneProfile(null);
      // Keep interactive browser-preview state stable while the Electron bridge is absent.
      // Initial null still renders the fixtures; user edits should not be erased by refresh polling.
      setFailureFocus(null);
      setOneMemory(null);
      setOneMemoryMap(null);
      setOneSuggestions(null);
      setOneValueClosures(null);
      setOneWeeklyReflection(null);
      setOneExperienceReuse(null);
      setOneImprovementProofs(null);
      setOneIntroState(null);
      setOneActivationState(null);
      setBriefingSnapshot(null);
      return;
    }
    try {
      const [active, pendingRead, update, mobile, recentChats, profile, org, taskforceRows, history, memory, memoryMap, suggestions, valueClosures, weeklyReflection, experienceReuse, improvementProofs, proactiveBriefing, intro, activation] = await Promise.all([
        api.invoke.activeChats().catch(() => []),
        api.confirm.listPending().catch(() => []),
        api.updater.getState().catch(() => null),
        api.mobileBridge.status().catch(() => null),
        // ★ One 것만 데이터베이스에서 골라 받는다.
        // 예전에는 `listRecent(40)` 로 **전체** 최근 40개를 받아 아래에서 One 것만 걸렀다.
        // Work 를 많이 쓰면 그 40칸이 Work 대화로 차서, 멀쩡히 살아 있는 One 대화가
        // 화면에서 사라진다 — 지워진 것처럼 보이지만 행은 그대로다. 실측: One 대화 20개 중
        // 10개만 그 창에 들어왔다. 거르는 일을 DB 에 시키면 창이 One 것만으로 채워진다.
        api.chats.listRecentOne(40).catch(() => []),
        // PRD §4.27 — 홈 새로고침 19개 중 이것 하나만 안전망이 없었다. 프로필 조회가 한 번
        // 실패하면 Promise.all 전체가 거절돼 **모든 화면 갱신이 통째로 건너뛰어졌고**,
        // 바깥 catch 는 복구를 부르며 오류를 지워서 화면이 5초마다 빈 채로 남았다.
        // 프로필이 없으면 이전 값을 유지한다(없음을 성공으로 위장하지 않는다 — 아래에서 그대로 둔다).
        api.oneProfile.get().catch(() => null),
        includeOrg ? api.oneOrg.get().catch(() => null) : Promise.resolve(null),
        api.oneTaskforces.list().catch(() => []),
        api.computerHistory.get().catch(() => null),
        api.oneMemory.getState().catch(() => null),
        typeof api.oneMemory.getMap === "function" ? api.oneMemory.getMap().catch(() => null) : Promise.resolve(null),
        api.oneSuggestions.getState().catch(() => null),
        api.oneValueClosure.getState().catch(() => null),
        api.oneWeeklyReflection.get().catch(() => null),
        api.oneExperienceReuse.getState().catch(() => null),
        api.oneImprovementProof.getState().catch(() => null),
        api.oneBriefing.get().catch(() => null),
        api.oneFeatureIntro.getState().catch(() => null),
        api.oneActivation.getState({ platform: "desktop", locale: appLocale }).catch(() => null),
      ]);
      // Read at the start of this tick: an answer sent while the reads ran must not come back from it.
      const pending = answeredConfirmationsRef.current.apply(pendingRead);
      let resolvedIntro = intro;
      if (resolvedIntro && resolvedIntro.acknowledgedIntroVersion < resolvedIntro.currentIntroVersion) {
        let legacyVersion = 0;
        try {
          legacyVersion = Number(window.localStorage.getItem(ONE_INTRO_ACK_KEY) ?? "0");
        } catch {
          // Main state remains authoritative.
        }
        if (Number.isSafeInteger(legacyVersion) && legacyVersion >= resolvedIntro.currentIntroVersion) {
          resolvedIntro = await api.oneFeatureIntro.acknowledge({
            expectedStoreVersion: resolvedIntro.version,
            introVersion: resolvedIntro.currentIntroVersion,
            resolution: "legacy_migrated",
            confirmedByUser: true,
          }).catch(async () => api.oneFeatureIntro.getState().catch(() => resolvedIntro));
        }
      }
      if (resolvedIntro) {
        try {
          window.localStorage.removeItem(ONE_INTRO_ACK_KEY);
        } catch {
          // Renderer storage is legacy-only and never gates presentation.
        }
      }
      const projectionRead = projectionReadRef.current;
      const activeKey = JSON.stringify(active), pendingKey = JSON.stringify(pending), contextKey = JSON.stringify([profile, appLocale]);
      const rereadProjections = options.poll !== true || needsProjectionRefresh({
        dirty: projectionRead.dirty, lastAt: projectionRead.at, now: Date.now(),
        activeChanged: activeKey !== projectionRead.active, pendingChanged: pendingKey !== projectionRead.pending,
        contextChanged: contextKey !== projectionRead.context,
      });
      const readProjections = async () => {
        // Cleared before the read, so a change that lands while it runs marks the next tick again.
        projectionRead.dirty = false;
        const items = await listOneTaskProjections(api, active, pending, profile, appLocale);
        Object.assign(projectionRead, { at: Date.now(), items, active: activeKey, pending: pendingKey, context: contextKey });
        return items;
      };
      const items = rereadProjections ? await readProjections() : projectionRead.items;
      // 5초 리프레시가 IPC마다 새 객체를 돌려주므로, 내용이 같으면 이전 참조를
      // 유지한다 — 그래야 무변경 틱에 이 셸 전체가 리렌더되지 않는다.
      setActiveChatIds(keepPrevIfDeepEqual(active));
      setConfirmations(keepPrevIfDeepEqual(pending));
      setUpdaterState(keepPrevIfDeepEqual(update));
      setMobileStatus(keepPrevIfDeepEqual(mobile));
      if (readIdentityGeneration === identityGeneration.current && profile) setOneProfile(keepPrevIfDeepEqual(profile));
      if (org) setOneOrgState(keepPrevIfDeepEqual(org));
      setTaskforces(keepPrevIfDeepEqual(taskforceRows));
      setComputerHistory(keepPrevIfDeepEqual(history));
      if (readIdentityGeneration === identityGeneration.current) setOneMemory(keepPrevIfDeepEqual(memory));
      if (readIdentityGeneration === identityGeneration.current && memoryMap) {
        setOneMemoryMap((current) => current?.sourceRevision === memoryMap.sourceRevision ? current : memoryMap);
      }
      setOneSuggestions(keepPrevIfDeepEqual(suggestions));
      if (readIdentityGeneration === identityGeneration.current) setOneValueClosures(keepPrevIfDeepEqual(valueClosures));
      if (readIdentityGeneration === identityGeneration.current) setOneWeeklyReflection(keepPrevIfDeepEqual(weeklyReflection));
      if (readIdentityGeneration === identityGeneration.current) setOneExperienceReuse(keepPrevIfDeepEqual(experienceReuse));
      if (readIdentityGeneration === identityGeneration.current) setOneImprovementProofs(keepPrevIfDeepEqual(improvementProofs));
      setOneIntroState(keepPrevIfDeepEqual(resolvedIntro));
      setOneActivationState(keepPrevIfDeepEqual(activation));
      setBriefingSnapshot(keepPrevIfDeepEqual(safeBriefingSnapshot(proactiveBriefing)));
      setProjections(keepPrevIfDeepEqual(items));
      // 목록은 이미 One 것만 온다(위 listRecentOne). 여기서는 Task/태스크포스로 따로
      // 그려지는 것만 뺀다 — origin 검사는 남겨 둔다. 계약이 깨지면 조용히 넘어가는 대신
      // 여기서 걸러지는 편이 낫다.
      /*
       * ★: 팀 대화를 이 목록에서
       *   빼 두었는데, 팀 목록을 그리는 화면은 **끝내 만들어지지 않았다**(taskforces 상태를
       *   렌더하는 곳이 저장소에 하나도 없다). 그래서 팀과 나눈 대화는 어디에도 나타나지
       *   않아 돌아갈 길이 없었다 — 지워진 것이 아니라 닿을 수 없었던 것이다.
       *   목록에 함께 싣는다. 어느 것이 팀인지는 아래에서 표시한다.
       */
      const taskforceChatIds = new Set(taskforceRows.map((taskforce) => taskforce.chatId));
      /*
       * ★ `!chat.taskId` 를 뺐다.
       *   작업이 붙은 대화는 이 목록에서 빠지고 아래 작업 목록으로만 떴다. 그래서 같은
       *   일이 두 군데로 갈렸고, 작업 줄에는 이름 대신 "결과 확인" 같은 상태 문구가 붙었다.
       *   목록은 하나이고 작업은 그 대화의 상태일 뿐이므로 전부 대화 줄로 세운다.
       *   (이 줄을 되돌리면 대화 20개 중 19개가 목록에서 사라진다 — 실측.)
       */
      setConversations(keepPrevIfDeepEqual(
        recentChats
          .filter((chat) => chat.originSurface === "one")
          .map((chat) => (taskforceChatIds.has(chat.id) ? { ...chat, isTaskforce: true } : chat)),
      ));
      const wanted = selectedTaskIdRef.current;
      if (wanted) {
        const detail = items.find((item) => item.taskId === wanted)
          ?? await getOneTaskProjection(api, wanted, active, pending, profile, appLocale);
        // Navigation can change while the projection lookup is in flight. An
        // old Task refresh must never repaint its result over the group chat
        // the person has just opened.
        const taskRouteStillOwnsScreen = () => (
          selectedTaskIdRef.current === wanted
          && selectedConversationIdRef.current === null
        );
        if (detail && taskRouteStillOwnsScreen()) {
          setSelected(keepPrevIfDeepEqual(detail));
          setConversation(null);
          setReceipt(keepPrevIfDeepEqual(detail.latestReceipt ?? null));
        } else if (!detail && taskRouteStillOwnsScreen()) {
          // A projection is a moving view of the Task. Never turn a transient
          // version mismatch into an empty home that clears the chat history.
          const canonical = await api.tasks.get(wanted).catch(() => null);
          const origin = canonical?.originChatId
            ? await api.chats.get(canonical.originChatId).catch(() => null)
            : null;
          if (origin?.originSurface === "one" && taskRouteStillOwnsScreen()) {
            selectedTaskIdRef.current = null;
            selectedConversationIdRef.current = origin.id;
            setSelected(null);
            setConversation(origin);
            setReceipt(null);
            nav.openChat(origin.id);
          }
        }
      } else if (selectedConversationIdRef.current) {
        const chatId = selectedConversationIdRef.current;
        const conversationRouteStillOwnsScreen = () => (
          selectedConversationIdRef.current === chatId
          && selectedTaskIdRef.current === null
        );
        const stableTaskforceRoute = isOneTaskforceChat(chatId, taskforceRows);
        const [chat, promotedTask] = await Promise.all([
          api.chats.get(chatId).catch(() => null),
          stableTaskforceRoute
            ? Promise.resolve(null)
            : api.tasks.findForChat(chatId).catch(() => null),
        ]);
        if (!conversationRouteStillOwnsScreen()) {
          // A newer navigation owns the pane. Keep the freshly loaded list
          // state, but discard this route-specific result.
        } else if (promotedTask) {
          const detail = items.find((item) => item.taskId === promotedTask.id)
            ?? await getOneTaskProjection(api, promotedTask.id, active, pending, profile, appLocale);
          if (detail?.chatId === chatId && conversationRouteStillOwnsScreen()) {
            selectedTaskIdRef.current = promotedTask.id;
            selectedConversationIdRef.current = null;
            setSelected(keepPrevIfDeepEqual(detail));
            setConversation(null);
            setReceipt(keepPrevIfDeepEqual(detail.latestReceipt ?? null));
            nav.openTask(promotedTask.id);
          } else if (conversationRouteStillOwnsScreen()) {
            // Keep the stable chat owner visible until the Task projection is
            // coherent. The next store refresh retries the promotion.
            setSelected(null);
            setConversation(keepPrevIfDeepEqual(chat));
            setReceipt(null);
          }
        } else if (chat && chat.originSurface !== "one" && conversationRouteStillOwnsScreen()) {
          // One never ejects the person into Work. Reject stale/non-One deep
          // links in place and return to One's own conversation home instead.
          selectedConversationIdRef.current = null;
          setSelected(null);
          setConversation(null);
          setReceipt(null);
          nav.home("replace");
        } else if (conversationRouteStillOwnsScreen()) {
          setSelected(null);
          setConversation(keepPrevIfDeepEqual(chat));
          setReceipt(null);
        }
      } else {
        setSelected(null);
        setConversation(null);
      }
      setError(null);
    } catch (cause) {
      requestOneOperationalRecovery("one-load", cause);
      setError(null);
    } finally {
      setLoaded(true);
    }
  }, [appLocale, router, nav, refreshEmbeddedRead]);

  // A pane of Space gets the questions this chat waits on from the app's shared attention store (already kept fresh once for the
  // whole window), not from a read of its own.
  const embeddedConfirmations = useChatConfirmations(embed?.chatId ?? null);
  useEffect(() => {
    if (!embedded) return;
    setConfirmations(keepPrevIfDeepEqual(answeredConfirmationsRef.current.apply([...embeddedConfirmations])));
  }, [embedded, embeddedConfirmations]);

  const refreshAllReadRef = useRef(refreshAllRead);
  refreshAllReadRef.current = refreshAllRead;
  const refreshAllMountedRef = useRef(true);
  useEffect(() => {
    refreshAllMountedRef.current = true;
    return () => { refreshAllMountedRef.current = false; };
  }, []);
  const refreshAllCoordinatorRef = useRef<ReturnType<typeof createCoalescedRefresh<{ includeOrg?: boolean; poll?: boolean }>> | null>(null);
  if (!refreshAllCoordinatorRef.current) {
    refreshAllCoordinatorRef.current = createCoalescedRefresh(
      (options) => refreshAllMountedRef.current ? refreshAllReadRef.current(options) : Promise.resolve(),
      // A merged read is a poll only when every request in it was one; any other caller re-reads projections.
      (previous, incoming) => ({ includeOrg: previous.includeOrg !== false || incoming.includeOrg !== false,
        poll: previous.poll === true && incoming.poll === true }),
    );
  }
  const refreshAll = useCallback((options: { includeOrg?: boolean; poll?: boolean } = {}) => (
    refreshAllCoordinatorRef.current!.request(options)
  ), [appLocale]);
  identityRefresh.current = () => { void refreshAll({ includeOrg: false }); };

  const mutateOneOrg = useCallback(async (operation: () => Promise<OneOrgState>, propagateFailure = false) => {
    try {
      const next = await operation();
      setOneOrgState(next);
    } catch (cause) {
      requestOneOperationalRecovery("one-org", cause);
      if (propagateFailure) throw cause;
    }
  }, []);
  const addOneOrg = useCallback((installedAgentId: string, displayName?: string, leaseExpiresAt?: string | null, characterId?: string) => mutateOneOrg(() => {
    const api = ipc();
    if (!api) return Promise.reject(new Error("Desktop bridge unavailable"));
    return api.oneOrg.add({
      installedAgentId,
      ...(displayName ? { displayName } : {}),
      ...(leaseExpiresAt !== undefined ? { leaseExpiresAt } : {}),
      // 고른 캐릭터가 없으면 패키지가 들고 온 얼굴을 그대로 쓴다.
      ...(characterId ? { avatar: { kind: "preset" as const, characterId } } : {}),
    });
  }, true), [mutateOneOrg]);
  const renameOneOrg = useCallback((member: OneOrgMember, displayName: string) => mutateOneOrg(() => {
    const api = ipc();
    if (!api) return Promise.reject(new Error("Desktop bridge unavailable"));
    return api.oneOrg.rename({ id: member.id, displayName, expectedRevision: member.revision });
  }), [mutateOneOrg]);
  const updateOneOrg = useCallback(async (member: OneOrgMember, displayName: string, collaborationStyle: OneOrgCollaborationStyle) => {
    const api = ipc();
    if (!api) {
      setOneOrgState((current) => {
        const base = current ?? oneOrgBrowserPreviewState();
        return {
          ...base,
          revision: base.revision + 1,
          members: base.members.map((item) => item.id === member.id
          ? { ...item, displayName, collaborationStyle, revision: item.revision + 1, updatedAt: new Date().toISOString() }
          : item),
        };
      });
      return;
    }
    await mutateOneOrg(() => api.oneOrg.update({ id: member.id, displayName, collaborationStyle, expectedRevision: member.revision }));
  }, [mutateOneOrg]);
  const replaceOneOrg = useCallback((member: OneOrgMember, installedAgentId: string, handoverNote?: string) => mutateOneOrg(() => {
    const api = ipc();
    if (!api) return Promise.reject(new Error("Desktop bridge unavailable"));
    return api.oneOrg.replace({ id: member.id, installedAgentId, handoverNote: handoverNote ?? null, expectedRevision: member.revision });
  }, true), [mutateOneOrg]);
  const archiveOneOrg = useCallback((member: OneOrgMember) => mutateOneOrg(() => {
    const api = ipc();
    if (!api) return Promise.reject(new Error("Desktop bridge unavailable"));
    return api.oneOrg.archive({ id: member.id, expectedRevision: member.revision });
  }), [mutateOneOrg]);
  const restoreOneOrg = useCallback((member: OneOrgMember) => mutateOneOrg(() => {
    const api = ipc();
    if (!api) return Promise.reject(new Error("Desktop bridge unavailable"));
    return api.oneOrg.restore({ id: member.id, expectedRevision: member.revision });
  }), [mutateOneOrg]);
  const reorderOneOrg = useCallback((orderedIds: string[], expectedRevision: number) => mutateOneOrg(() => {
    const api = ipc();
    if (!api) return Promise.reject(new Error("Desktop bridge unavailable"));
    return api.oneOrg.reorder({ orderedIds, expectedRevision });
  }), [mutateOneOrg]);
  const setOneOrgAutoSelect = useCallback((member: OneOrgMember, enabled: boolean) => mutateOneOrg(() => {
    const api = ipc();
    if (!api) return Promise.reject(new Error("Desktop bridge unavailable"));
    return api.oneOrg.setTools({ id: member.id, autoSelectTools: enabled, expectedRevision: member.revision });
  }), [mutateOneOrg]);
  const enableComputerHistory = useCallback(async (enabled: boolean) => {
    const api = ipc();
    if (!api) {
      setComputerHistory((current) => ({
        schemaVersion: 1,
        consent: enabled ? "on" : "off",
        generatedAt: new Date().toISOString(),
        entries: enabled ? (current?.entries ?? []) : [],
      }));
      return;
    }
    const next = await api.computerHistory.setConsent(enabled).catch(() => null);
    if (next) setComputerHistory(next);
  }, []);
  const toggleOnePlugin = useCallback(async (pluginId: string, nextEnabled: boolean) => {
    const target = installedPlugins.find((plugin) => plugin.id === pluginId);
    if (!target) return;
    if (target.configurationValid === false && nextEnabled) {
      openOnePluginPicker(appLocale === "ko" ? target.name || target.nameEn : target.nameEn || target.name);
      return;
    }
    setInstalledPlugins((current) => current.map((plugin) => plugin.id === pluginId ? { ...plugin, enabled: nextEnabled } : plugin));
    const api = ipc();
    if (!api) return;
    try {
      await api.mcpTools.setEnabled(pluginId, nextEnabled);
      setInstalledPlugins(await api.mcpTools.listInstalled());
      setPluginStatuses(await api.mcpTools.status().catch(() => pluginStatuses));
    } catch {
      setInstalledPlugins((current) => current.map((plugin) => plugin.id === pluginId ? { ...plugin, enabled: target.enabled } : plugin));
    }
  }, [appLocale, installedPlugins, openOnePluginPicker, pluginStatuses]);
  const clearComputerHistoryView = useCallback(async () => {
    const api = ipc();
    if (!api) return;
    setHistoryClearBusy(true);
    try {
      const next = await api.computerHistory.clear();
      setComputerHistory(next);
      setHistoryClearConfirmOpen(false);
    } catch (cause) {
      requestOneOperationalRecovery("one-computer-history-clear", cause);
    } finally {
      setHistoryClearBusy(false);
    }
  }, []);
  useEffect(() => {
    void refreshAll();
    // A pane of Space follows the store's signals only: no clock, no refresh on every window focus.
    if (embedded) return;
    const onVisibility = () => {
      if (document.visibilityState === "visible") void refreshAll();
    };
    const timer = window.setInterval(() => {
      // One Team is event-driven. The general shell refresh remains for
      // conversations/receipts, but it must not poll the org ledger.
      // The store's signals below already re-read the conversation list and the open conversation; this is the one safety net, not a 5 s loop.
      if (document.visibilityState === "visible") void refreshAll({ includeOrg: false, poll: true });
    }, CHAT_SIGNAL_SAFETY_MS);
    window.addEventListener("focus", onVisibility);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onVisibility);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refreshAll, embedded]);

  useEffect(() => {
    const events = ipcEvents();
    if (!events?.onStoreChanged) return;
    let sessionListRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = events.onStoreChanged((change) => {
      if (PROJECTION_DIRTY_ENTITIES.has(change.entity)) projectionReadRef.current.dirty = true;
      if (change.entity === "runtime") {
        oneRuntimeReadGenerationRef.current += 1;
        setOneRuntimePreferenceRevision((revision) => revision + 1);
      }
      const api = ipc();
      if (!api) return;
      if (change.entity === "one-org") {
        void Promise.all([
          api.oneOrg.get(),
          api.team.list().catch(() => null),
        ]).then(([next, agents]) => {
          setOneOrgState(keepPrevIfDeepEqual(next));
          if (agents) setAvailableAgents(keepPrevIfDeepEqual(agents));
        }).catch(() => undefined);
      } else if (change.entity === "one-taskforce") {
        void refreshAll({ includeOrg: false });
      } else if (change.entity === "chat") {
        if (change.id === activeThreadChatIdRef.current) {
          // A choice a newer one overtook is dropped; read the saved selection back into the chip.
          void reconcileChatSelectionIntent(api, change.id).then((dropped) => {
            if (!dropped || change.id !== activeThreadChatIdRef.current) return;
            oneRuntimeReadGenerationRef.current += 1;
            setOneRuntimePreferenceRevision((revision) => revision + 1);
          });
        }
        // A pane of Space has no list to keep in order; it re-reads only its own chat when that chat changed.
        if (embedded) {
          // The room this pane shows is its own chat: a row written into it (a receipt, a teammate's line) while the run goes on must redraw it even when no conversation is "selected" in the list.
          if (change.id === selectedConversationIdRef.current || change.id === embedRef.current?.chatId) void refreshAll({ includeOrg: false });
          return;
        }
        // 다른 방에 답·자동화 보고가 떨어지면 5초 폴링을 기다리지 않고 목록만 다시 읽는다.
        // 정렬 키(lastActivityAt)는 Main 이 보이는 줄로만 계산하므로 조용한 변경은 순서를 안 바꾼다.
        if (sessionListRefreshTimer) return;
        sessionListRefreshTimer = setTimeout(() => {
          sessionListRefreshTimer = null;
          void api.chats.listRecentOne(40).then((recentChats) => {
            const taskforceChatIds = new Set(taskforcesForListRef.current.map((taskforce) => taskforce.chatId));
            setConversations(keepPrevIfDeepEqual(
              recentChats
                .filter((chat) => chat.originSurface === "one")
                .map((chat) => (taskforceChatIds.has(chat.id) ? { ...chat, isTaskforce: true } : chat)),
            ));
          }).catch(() => undefined);
        }, 80);
      }
    });
    return () => {
      unsubscribe();
      if (sessionListRefreshTimer) clearTimeout(sessionListRefreshTimer);
    };
  }, [refreshAll]);

  const reconcileConversationTask = useCallback(async (chatId: string) => {
    const api = ipc();
    if (!api) {
      requestOneOperationalRecovery("one-task-reconcile", new Error("Desktop bridge unavailable"));
      return null;
    }
    // A Taskforce card is a group-chat navigation target. Runs in that room
    // may create Tasks, but those Tasks are activity within the conversation,
    // not a replacement route for the conversation itself.
    if (isOneTaskforceChat(chatId, taskforces)) return null;
    // A pane of Space keeps its conversation: it never swaps itself for the Task the conversation started.
    if (embedRef.current) return null;
    const task = await api.tasks.findForChat(chatId).catch(() => null);
    if (!task) return null;
    runTaskIdRef.current = task.id;
    selectedTaskIdRef.current = task.id;
    selectedConversationIdRef.current = null;
    nav.openTask(task.id);
    await refreshAll();
    return task;
  }, [refreshAll, router, nav, taskforces]);
  // Teammate and tool events arrive by the hundred per run (avg 125, max 2,162); each looked the task up over IPC.
  // At most one lookup per chat per 3 s, the last one trailing, and only while this run's chat is still unbound.
  const reconcileConversationTaskRef = useRef(reconcileConversationTask);
  reconcileConversationTaskRef.current = reconcileConversationTask;
  const taskReconcileThrottleRef = useRef<ReturnType<typeof createKeyedThrottle> | null>(null);
  useEffect(() => () => { taskReconcileThrottleRef.current?.dispose(); }, []);
  const requestConversationTaskReconcile = useCallback((chatId: string) => {
    const throttle = taskReconcileThrottleRef.current ??= createKeyedThrottle({ windowMs: 3_000, run: (key) => {
      if (runTaskIdRef.current || runChatIdRef.current !== key) return;
      void reconcileConversationTaskRef.current(key);
    } });
    throttle.request(chatId);
  }, []);

  const settleRun = useCallback(async (chatId: string, taskId: string | null, settledRunId: string | null) => {
    if (settledRunId) {
      const settled = settledRunIdsRef.current;
      settled.add(settledRunId);
      if (settled.size > 64) settled.delete(settled.values().next().value as string);
    }
    const api = ipc();
    if (!api) {
      requestOneOperationalRecovery("one-run-settle", new Error("Desktop bridge unavailable"));
      return;
    }
    // A terminal event can start asynchronous task reconciliation just as the
    // person sends the next turn. Never let that older completion refresh the
    // newer run's activity/timer back to the older receipt.
    const supersededByNewerRun = () => Boolean(
      settledRunId
      && ((runIdRef.current && runIdRef.current !== settledRunId)
        || (activityRunIdRef.current && activityRunIdRef.current !== settledRunId)),
    );
    if (supersededByNewerRun()) return;
    const promotedTask = isOneTaskforceChat(chatId, taskforces)
      ? null
      : taskId
        ? await api.tasks.get(taskId).catch(() => null)
        : await reconcileConversationTask(chatId);
    if (supersededByNewerRun()) return;
    const pending = await api.confirm.listPending().catch(() => []);
    if (supersededByNewerRun()) return;
    setConfirmations(answeredConfirmationsRef.current.apply(pending));
    if (supersededByNewerRun()) return;
    await refreshAll();
    if (supersededByNewerRun()) return;
    /*
     * ★ 답 말풍선을 durable 기록에서 되살린다.
     *
     * 실행이 끝났다는 사실은 두 길로 온다: 라이브 이벤트(정상)와, 그것을 놓쳤을 때 도는
     * activeChats 폴링 안전망(아래 useEffect). 그런데 이 settleRun 은 threadRuns 와
     * Activity 만 복원하고 **대화 메시지는 다시 읽지 않았다.** 답은 messages 에 사는데
     * 그것을 안 채우니, 라이브 이벤트를 놓친 실행은 서버가 답을 냈고 기록에도 남았는데
     * 화면에는 내 말풍선만 남는다 — 새로고침해야 보인다.
     *
     * 웹 이식본에서 먼저 실측됐다(, 이벤트 스트림 미개설). 데스크탑은 IPC 라
     * 놓칠 일이 드물지만 안전망이 존재한다는 것 자체가 "놓칠 수 있다"는 뜻이고, 나머지를
     * 다 복원하면서 정작 답만 빼놓는 안전망은 반쪽이다. 새로고침이 하는 일을 그대로 한다.
     *
     * 지금 그 대화를 보고 있고 새 실행이 시작되지 않았을 때만. 서버 스냅샷이 비어 있으면
     * 화면의 낙관 행을 지우지 않는다 — 없는 것을 사실로 만들지 않기 위해서다.
     */
    if (shownThreadChatIdRef.current === chatId && runChatIdRef.current === chatId && !runIdRef.current) {
      const history = await readOneShellHistory(api, chatId).catch(() => null);
      if (!supersededByNewerRun() && history && shownThreadChatIdRef.current === chatId) {
        const next = toUiMessages(history);
        setMessages((current) => {
          // A navigation or a newer run can begin after the history promise
          // resolves but before React applies this updater. Re-check the
          // current owners here so an older terminal receipt cannot overwrite
          // a different chat or its live response.
          if (
            shownThreadChatIdRef.current !== chatId
            || runChatIdRef.current !== chatId
            || runIdRef.current
          ) return current;
          if (next.length === 0 && current.length > 0) return current;
          return hydrateCachedChatFiles(
            mergeOneShellHistory(current, next),
            chatFileGroupsIncludingMessages(oneChatFileGroupsRef.current, current),
          );
        });
      }
    }
    if (supersededByNewerRun()) return;
    /*
     * ★ Main may already be running this chat's next turn: an interrupting or queued
     * direction starts as soon as this run settles, with no idle broadcast in
     * between. Measured: the direction's answer reached the transcript
     * 14s later and never appeared (and no progress was shown) until the chat was
     * reopened. Follow whatever Main runs now.
     */
    if (runChatIdRef.current === chatId && !runIdRef.current) followActiveRunRef.current(chatId);
    // A canonical Task projection can intentionally omit a receipt that has
    // not yet been bound into its immutable reference list. That must not
    // erase the Activity for the run that just settled: the chat-owned durable
    // receipt is authoritative for this exact One thread. Rehydrate only when
    // it is still the settled run, so a later turn cannot be replaced by an
    // older timeline during the async refresh.
    const latestReceipt = await api.invoke.latestReceipt(chatId).catch(() => null);
    if (supersededByNewerRun() || !latestReceipt || (settledRunId && latestReceipt.runId !== settledRunId)) return;
    // Only the settled run changed: read the window's receipts (one event each) and that run's events, and merge it
    // when that is exactly what the full 40 x 400 re-read gives; otherwise re-read as before (perf review R-02).
    const [ledgerEvents, timelineHead] = await Promise.all([
      api.runLedger.events(latestReceipt.runId, 500).catch(() => []),
      api.runLedger.chatTimeline(chatId, { maxRuns: THREAD_RUN_WINDOW, eventsPerRun: 1 }).catch(() => []),
    ]);
    if (supersededByNewerRun()) return;
    if (threadRunsChatIdRef.current === chatId && timelineHead.length > 0) {
      // The block draws the run's first THREAD_RUN_EVENTS_PER_RUN events; a longer run lists the outputs it wrote past them too
      // and reads settled.
      const blockLateRows = await readRunLateRowsAfterWindow(api, latestReceipt.runId, ledgerEvents.slice(0, THREAD_RUN_EVENTS_PER_RUN), THREAD_RUN_EVENTS_PER_RUN);
      if (supersededByNewerRun()) return;
      const merged = mergeSettledThreadRun(threadRunsRef.current, timelineHead, latestReceipt.runId, ledgerEvents, projectThreadRuns, blockLateRows);
      if (merged) setThreadRuns(merged);
      else {
        const chatTimeline = await api.runLedger.chatTimeline(chatId, { maxRuns: THREAD_RUN_WINDOW, eventsPerRun: THREAD_RUN_EVENTS_PER_RUN }).catch(() => []);
        const windowedTimeline = await withLateRunRows(api, chatTimeline, THREAD_RUN_EVENTS_PER_RUN);
        if (supersededByNewerRun()) return;
        if (threadRunsChatIdRef.current === chatId && windowedTimeline.length > 0) setThreadRuns(projectThreadRuns(windowedTimeline));
      }
    }
    if (ledgerEvents.length === 0) return;
    // A run longer than the 500-event window keeps its later outputs on the rail and reads settled (the rest of the run's sealed
    // outputs and the rows that settle it).
    const lateRows = await readRunLateRowsAfterWindow(api, latestReceipt.runId, ledgerEvents);
    if (supersededByNewerRun()) return;
    const restoredActivity = projectOneActivityFromLedger(ledgerEvents, latestReceipt, lateRows);
    cacheOneActivity(chatId, restoredActivity);
    // The person may have opened another conversation while this settle awaited
    // Main. The screen's Activity is drawn as *that* conversation's last block, so
    // painting it here put X Marketing's run into Thread Marketing.
    if (!settledRunMayPaintScreen({ settleChatId: chatId, screenRunChatId: runChatIdRef.current })) return;
    activityEventRunIdRef.current = latestReceipt.runId;
    setActivityStateRunId(latestReceipt.runId);
    setActivity(restoredActivity);
    setRunStartedAt(latestReceipt.startedAt ? Date.parse(latestReceipt.startedAt) : null);
  }, [reconcileConversationTask, refreshAll, taskforces]);

  const applyRunEvent = useCallback((event: McpInvocationEvent, sourceRunId?: string) => {
    const chatId = runChatIdRef.current;
    const taskId = runTaskIdRef.current;
    // IPC delivery can lag after unsubscribe. A terminal event from run N must
    // never clear the optimistic prompt, timer, or Activity for run N+1.
    // The subscription channel owns this ID; do not infer ownership from the
    // mutable current-run ref.
    if (sourceRunId && sourceRunId !== runIdRef.current) return;
    const eventRunId = sourceRunId ?? runIdRef.current;
    if (!chatId || !eventRunId) return;
    // React may apply these updaters after navigation or the next run starts.
    // Settlement clears runId synchronously; the activity owner retains this
    // exact run until a new invocation or a conversation switch takes over.
    const ownsQueuedUpdate = () => runChatIdRef.current === chatId
      && shownThreadChatIdRef.current === chatId
      && (runIdRef.current === eventRunId
        || (!runIdRef.current && activityRunIdRef.current === eventRunId));
    setActivityStateRunId((current) => ownsQueuedUpdate() ? eventRunId : current);
    setActivity((current) => {
      if (!ownsQueuedUpdate()) return current;
      const base = activityEventRunIdRef.current === eventRunId ? current : initialOneActivityState();
      const next = reduceOneActivity(base, event);
      activityEventRunIdRef.current = eventRunId;
      cacheOneActivity(chatId, next);
      return next;
    });
    if (event.kind === "notice" && event.notice?.code === "runtime-fallback" && event.runtimeSelection) {
      /*
       * ★폴백은 **이번 실행의 우회로**다. 사용자의 모델 선택을 바꾸는 신호가 아니다.
       *
       * 실사용 실측. 여기서 셋을 했었다:
       *   writeStoredOneRuntimeSelection(selection)  ← One 의 **전역** 핀(localStorage)
       *   api.chats.setRuntimeSelection(chatId,...) ← 대화 핀을 DB 에 영구 저장
       *   setOneRuntime(...)                          ← 작성창 칩을 폴백 모델로 교체
       * 제미나이가 한도(25분이면 풀린다)로 한 번 실패하면 그 순간 One 이 통째로 grok 으로
       * 굳었다. 대화 하나가 아니라 **전역 핀**이라 새 대화도 grok 으로 시작했다.
       * 사용자가 겪은 것이 정확히 그것이다 — "제미나이로 했는데", "One이 지혼자 막 모델이
       * 바뀜", "자꾸 걍 그록만 호출된다".
       *
       * 이제 Main 도 저장하지 않는다(mcp/client.ts emitControllerRuntimeFallback).
       * 양쪽 끝을 같이 바꿔야 한다 — 한쪽만 고치면 다른 쪽이 계속 덮어쓴다.
       * 알림 자체는 활동 리듀서가 이미 그렸고, 거기에 무엇으로 이어갔는지 적혀 있다.
       */
    }
    if (event.kind === "mcp-key-request") {
      if (event.keyRequest && event.keyRequest.expiresAt > Date.now()) {
        setKeyRequestSheet(event.keyRequest);
      }
      return;
    }
    if (event.agentId && event.phase !== "synthesize") {
      if (!taskId) requestConversationTaskReconcile(chatId);
      return;
    }
    if (event.kind === "thinking" || event.kind === "tool-use") {
      if (!taskId && event.kind === "tool-use") requestConversationTaskReconcile(chatId);
      return;
    }
    if (event.kind === "partial" && isLivePartialCommitBoundary(event)) {
      // Main saved the streamed turn as its own row. Settle the live bubble under that
      // row id and start the next turn empty (X Marketing: without this the
      // same text came back after the reply as an "interrupted answer").
      streamTextRef.current = "";
      oneTranscriptRevisionRef.current += 1;
      setMessages((current) => ownsQueuedUpdate() ? current.flatMap((message) => {
        if (message.id !== "one-live-response") return [message];
        if (!message.text.trim()) return [];
        return [{ ...message, id: `one-answer:${event.durableMessageId}`, streaming: false, durableMessageId: event.durableMessageId, createdAt: message.createdAt ?? new Date().toISOString() }];
      }) : current);
      return;
    }
    if (event.kind === "partial") {
      if (typeof event.delta === "string") streamTextRef.current += event.delta;
      else streamTextRef.current = event.text ?? streamTextRef.current;
      oneTranscriptRevisionRef.current += 1;
      const partialText = streamTextRef.current;
      setMessages((current) => ownsQueuedUpdate()
        ? upsertLiveMessage(current, partialText, true, eventRunId).map((message) => message.id === "one-live-response" && event.goalResult ? { ...message, goalResult: event.goalResult } : message)
        : current);
      /*
       * ★ 답이 흘러나오는 동안에도 화면이 따라 내려간다.
       *
       * 예전에는 **다 끝났을 때만** 내려갔다. 긴 답은 아래로 계속 자라는데 화면은 그대로라,
       * 답이 오고 있는데도 사용자는 빈 화면을 본다 — "답이 안 온다"로 읽힌다.
       *
       * 단, **사람이 위로 올려 읽고 있으면 끌어내리지 않는다.** 읽던 자리를 뺏는 것이
       * 안 따라가는 것보다 나쁘다. 맨 아래 근처에 있을 때만 따라간다.
       */
      followStreamToLatest();
      return;
    }
    if (event.kind === "surface") {
      if (event.oneSurface) setSurface(event.oneSurface);
      // 위로 올려 읽는 중이면 자리를 뺏지 않는다(아래 final 과 같은 규칙).
      followStreamToLatest();
      if (!taskId) void reconcileConversationTask(chatId);
      return;
    }
    if (event.kind === "final") {
      const settledRunId = eventRunId;
      if (uncertainAdmissionRef.current.get(chatId) === settledRunId) uncertainAdmissionRef.current.delete(chatId);
      if (settledRunId) clearOneUncertainAdmission(chatId, settledRunId);
      if (cancelNoticeRunIdRef.current === settledRunId) {
        const notice = cancelNoticeTextRef.current;
        cancelNoticeRunIdRef.current = null;
        cancelNoticeTextRef.current = null;
        setActionNotice((current) => current === notice ? null : current);
      }
      setKeyRequestSheet(null);
      const text = event.text ?? streamTextRef.current;
      // Commit the streamed answer under its own id. Leaving it as the shared
      // "one-live-response" row meant the next turn's live row *replaced* it
      // (measured: the previous answer vanished while a queued
      // instruction ran, until the history reload brought it back).
      oneTranscriptRevisionRef.current += 1;
      // A tool-only turn completes with no text (R-065): its work block shows what it did; no blank answer bubble.
      if (!text.trim() && !event.goalResult) {
        setMessages((current) => ownsQueuedUpdate() ? current.filter((message) => message.id !== "one-live-response") : current);
      } else setMessages((current) => ownsQueuedUpdate() ? upsertLiveMessage(current, text, false, eventRunId).map((message) => (
        message.id === "one-live-response"
          ? { ...message, ...(event.goalResult ? { goalResult: event.goalResult } : {}), id: `one-answer:${settledRunId ?? uid()}`, createdAt: message.createdAt ?? new Date().toISOString(), ...(event.durableMessageId ? { durableMessageId: event.durableMessageId } : {}), ...(event.answerStart && event.answerStart > 0 && event.answerStart < message.text.length && message.text === text ? { answerStart: event.answerStart } : {}) }
          : message
      )) : current);
      setBusy(false);
      setLiveRunPrompt((current) => current?.runId === settledRunId ? null : current);
      setDispatchRunPrompt((current) => current?.runId === settledRunId ? null : current);
      if (dispatchRunPromptRef.current?.runId === settledRunId) dispatchRunPromptRef.current = null;
      activeRunStartedAtRef.current = null;
      runIdRef.current = null;
      streamTextRef.current = "";
      unsubscribeRunRef.current?.();
      unsubscribeRunRef.current = null;
      /*
       * ★실행이 끝났다고 읽던 자리를 뺏지 않는다 (실측, X Marketing).
       *   목표 대화는 몇 분마다 실행이 끝나는데, 끝날 때마다 무조건 맨 아래로 부드럽게 끌어내려
       *   위로 올려 읽던 사람이 4,000px → 21,617px 로 튕겼다. 맨 아래를 보고 있을 때만 따라간다.
       */
      followStreamToLatest();
      void settleRun(chatId, taskId, settledRunId);
      return;
    }
    if (event.kind === "error") {
      const settledRunId = eventRunId;
      if (uncertainAdmissionRef.current.get(chatId) === settledRunId) uncertainAdmissionRef.current.delete(chatId);
      if (settledRunId) clearOneUncertainAdmission(chatId, settledRunId);
      if (cancelNoticeRunIdRef.current === settledRunId) {
        const notice = cancelNoticeTextRef.current;
        cancelNoticeRunIdRef.current = null;
        cancelNoticeTextRef.current = null;
        setActionNotice((current) => current === notice ? null : current);
      }
      setKeyRequestSheet(null);
      // Failure evidence is persisted by Main and consumed by One's recovery
      // judgment. It never becomes transcript copy in the renderer.
      // Whatever streamed before the failure stays as this run's answer row
      // (Main persists the same partial); an empty live row is dropped so it
      // cannot be mistaken for "the place where it ended".
      setMessages((current) => ownsQueuedUpdate() ? current.flatMap((message) => {
        if (message.id !== "one-live-response") return [message];
        if (!message.text.trim()) return [];
        return [{ ...message, id: `one-answer:${settledRunId ?? uid()}`, streaming: false, createdAt: message.createdAt ?? new Date().toISOString(), ...(event.durableMessageId ? { durableMessageId: event.durableMessageId } : {}) }];
      }) : current);
      setBusy(false);
      setLiveRunPrompt((current) => current?.runId === settledRunId ? null : current);
      setDispatchRunPrompt((current) => current?.runId === settledRunId ? null : current);
      if (dispatchRunPromptRef.current?.runId === settledRunId) dispatchRunPromptRef.current = null;
      activeRunStartedAtRef.current = null;
      setError(null);
      runIdRef.current = null;
      streamTextRef.current = "";
      unsubscribeRunRef.current?.();
      unsubscribeRunRef.current = null;
      void settleRun(chatId, taskId, settledRunId);
    }
  }, [reconcileConversationTask, requestConversationTaskReconcile, scrollToLatest, settleRun, followStreamToLatest]);
  // Same events, same order: stream ticks wait for the frame; any other event lands after the queued ticks.
  const consumeRunEvent = useCallback((event: McpInvocationEvent, sourceRunId?: string) => {
    const frame = streamFrameRef.current ??= createFrameBatcher({ minIntervalMs: 50 });
    if (isLiveStreamTick(event)) { frame.enqueue(() => applyRunEvent(event, sourceRunId)); return; }
    try { frame.flush(); } finally { applyRunEvent(event, sourceRunId); }
  }, [applyRunEvent]);

  const consumeRunEventRef = useRef(consumeRunEvent);
  const settleOrderedRunRef = useRef(settleRun);
  settleOrderedRunRef.current = settleRun;
  useEffect(() => {
    consumeRunEventRef.current = consumeRunEvent;
  }, [consumeRunEvent]);

  const subscribeRun = useCallback((runId: string) => {
    const api = ipc();
    const events = ipcEvents();
    if (!api || !events) return;
    unsubscribeRunRef.current?.();
    const chatId = runChatIdRef.current;
    if (!chatId || typeof api.invoke.replay !== "function") {
      // Same ownership rule as the ordered path: after a seat switch this run's
      // late events must not paint into the conversation now on screen.
      unsubscribeRunRef.current = events.on(api.invoke.eventChannel(runId), event => {
        if (runIdRef.current !== runId || runChatIdRef.current !== chatId) return;
        consumeRunEventRef.current(event, runId);
      });
      return;
    }
    const owns = () => runIdRef.current === runId && runChatIdRef.current === chatId;
    unsubscribeRunRef.current = subscribeOrderedRunEvents({ runId, chatId,
      listen: listener => events.on(api.invoke.eventChannel(runId), listener),
      replay: input => api.invoke.replay(input),
      consume: event => { if (owns()) consumeRunEventRef.current(event, runId); },
      recover: async (snapshot, checkpoint) => {
        if (!owns() || !checkpoint.isCurrent() || !snapshot.receipt) return false;
        if (snapshot.receipt.status !== "running" && snapshot.receipt.status !== "cancelling") {
          if (uncertainAdmissionRef.current.get(chatId) === runId) uncertainAdmissionRef.current.delete(chatId);
          clearOneUncertainAdmission(chatId, runId);
          streamFrameRef.current?.flush();
          runIdRef.current = null; streamTextRef.current = "";
          unsubscribeRunRef.current?.(); unsubscribeRunRef.current = null;
          setBusy(false); setKeyRequestSheet(null);
          await settleOrderedRunRef.current(chatId, runTaskIdRef.current, runId);
          return true;
        }
        const ledger = await api.runLedger.events(runId, 500);
        const lateRows = await readRunLateRowsAfterWindow(api, runId, ledger);
        if (!owns() || !checkpoint.isCurrent()) return false;
        const state = { ...projectOneActivityFromLedger(ledger, snapshot.receipt, lateRows), lastSequence: checkpoint.throughOrdinal };
        streamFrameRef.current?.flush();
        activityEventRunIdRef.current = runId;
        setActivityStateRunId(current => owns() ? runId : current); setActivity(current => owns() ? state : current); cacheOneActivity(chatId, state);
        if (snapshot.partialText !== undefined) {
          streamTextRef.current = snapshot.partialText;
          setMessages(current => owns() ? upsertLiveMessage(current, snapshot.partialText!, true, runId) : current);
        }
        return true;
      },
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    let releaseInitialPin: (() => void) | undefined;
    const activeThreadChatId = selected?.chatId ?? conversation?.id ?? null;
    const openingThread = activeThreadChatId !== shownThreadChatIdRef.current;
    // Conversation -> Task promotion briefly clears both projections while the
    // route already points at the new task. Preserve the just-finished run
    // through that handoff; resetting here made Activity disappear exactly at
    // completion. A genuinely empty One home still clears it.
    const promotionHandoff = activeThreadChatId == null
      && Boolean(selectedTaskId)
      && activityChatIdRef.current != null;
    const sameActivityThread = promotionHandoff || activityChatIdRef.current === activeThreadChatId;
    /*
     * ★ 아직 어느 대화인지 모르는 순간에는 구독을 끊지 않는다.
     *
     * 이 효과는 화면 상태가 바뀔 때마다 다시 돈다. 대화가 작업으로 승격되는 짧은 순간에는
     * 화면이 어느 대화를 보고 있는지 잠깐 비는데, 그때 아래에서 **도는 실행의 실시간
     * 구독을 통째로 끊어** 버렸다. 구독이 끊기면 답이 만들어지고 크레딧까지 나가도
     * 화면에는 아무것도 안 온다 — 프로덕션에서 그 증상이 반복해서 났다.
     *
     * "모른다"는 "다른 대화로 옮겼다"가 아니다. 정말로 다른 대화로 옮겼을 때만 끊는다.
     */
    const activeThreadUnknown = activeThreadChatId == null;
    const liveRunOwnsActiveThread = Boolean(
      runIdRef.current
      && runChatIdRef.current
      && (runChatIdRef.current === activeThreadChatId || promotionHandoff || activeThreadUnknown),
    );
    if (!promotionHandoff) activityChatIdRef.current = activeThreadChatId;

    // Task projections are refreshed throughout an active run. Those refreshes
    // update latestReceipt/status and re-enter this effect, but they must not
    // tear down the only live event subscription. Preserve the run and merely
    // advance its Task association through a Conversation -> Task promotion.
    if (liveRunOwnsActiveThread) {
      runTaskIdRef.current = selected?.taskId ?? runTaskIdRef.current;
      setReceipt(selected?.latestReceipt ?? null);
      setOutputThreadChatId(activeThreadChatId ?? runChatIdRef.current);
      return () => { cancelled = true; };
    }

    /*
     * 진단용 한 줄 — 동작은 바꾸지 않는다.
     *
     * 이 자리는 "사용자가 다른 대화로 옮겼다"고 보고 **도는 실행의 실시간 구독을 끊는**
     * 곳이다. 웹 이식본에서 전송 직후 이 teardown 이 돌아, 방금 건 구독이 열리기도 전에
     * 닫히는 것이 관측됐다. 판정이 왜 "옮겼다"로 나왔는지는 두 값을 나란히
     * 봐야 알 수 있는데, 그 순간을 사람이 재현해 잡기 어렵다.
     *
     * `window.__ipcTrace` 가 정의돼 있을 때만 적는다 — 없으면 아무 일도 하지 않으므로
     * 제품 동작·성능에 영향이 없다. 원인이 확정되면 지운다.
     */
    try {
      const trace = (globalThis as { __ipcTrace?: unknown[] }).__ipcTrace;
      if (Array.isArray(trace)) {
        trace.push({
          at: "one-shell/teardown",
          activeThreadChatId,
          runChatId: runChatIdRef.current,
          runId: runIdRef.current,
          promotionHandoff,
          activeThreadUnknown,
        });
      }
    } catch {
      // 진단이 제품을 멈추게 하지 않는다.
    }
    unsubscribeRunRef.current?.();
    unsubscribeRunRef.current = null;
    const detachedRunId = runIdRef.current;
    if (detachedRunId && cancelNoticeRunIdRef.current === detachedRunId) {
      const notice = cancelNoticeTextRef.current;
      cancelNoticeRunIdRef.current = null;
      cancelNoticeTextRef.current = null;
      setActionNotice((current) => current === notice ? null : current);
    }
    streamFrameRef.current?.flush();
    runIdRef.current = null;
    activityRunIdRef.current = null;
    activityEventRunIdRef.current = null;
    dispatchRunPromptRef.current = null;
    activeRunStartedAtRef.current = null;
    setActivityStateRunId(null);
    streamTextRef.current = "";
    setBusy(false);
    setKeyRequestSheet(null);
    if (!sameActivityThread && activeThreadChatId) {
      setActionNotice(null);
      activityEventRunIdRef.current = null;
      setActivity(oneActivitySessionCache.get(activeThreadChatId) ?? initialOneActivityState());
      setRunStartedAt(null);
    }
    setSurface(null);
    setReceipt(selected?.latestReceipt ?? null);
    setOutputThreadChatId(activeThreadChatId);
    if (!activeThreadChatId) {
      if (freshChatSubmissionPendingRef.current) return;
      if (!selectedTaskId) {
        activityEventRunIdRef.current = null;
        setActivity(initialOneActivityState());
        setRunStartedAt(null);
      }
      oneTranscriptRevisionRef.current += 1;
      setMessages([]);
      shownThreadChatIdRef.current = null;
      setCommittedAnswers([]);
      setThreadRuns([]);
      threadRunsChatIdRef.current = null;
      return;
    }
    freshChatSubmissionPendingRef.current = false;
    const api = ipc();
    // Fence recovery must not depend on the unrelated history/list read.
    // In particular, a failed history request must still expose an exact
    // receipt lookup failure and a way to check again.
    void reconcileUncertainPreflightSteer(activeThreadChatId, api);
    if (!api) {
      requestOneOperationalRecovery("one-thread-load", new Error("Desktop bridge unavailable"));
      return;
    }
    const chatId = activeThreadChatId;
    /*
     * ★좌석을 옮기면 **앞 좌석의 대화를 먼저 치운다**.
     *   레일에서 Marketing → Bitvoin → Vibe coder 로 옮겨도 머리말만 바뀌고 본문은
     *   Marketing 의 "Task Progress" 가 그대로 남았다. 새 대화의 기록이 비어 있으면
     *   아래 "빈 스냅샷은 지금 화면을 지우지 않는다" 규칙이 **남의 대화**를 지켜 줬기
     *   때문이다(격리 앱 실측: 빈 좌석 3초 동안 113/113 표본이 앞 좌석 본문).
     *   그 규칙은 같은 대화의 낙관적 첫 턴을 위한 것이다 — 다른 대화로 옮긴 순간에는
     *   화면 소유를 풀고 비운 뒤, 새 대화의 기록이 도착하면 그것으로 채운다.
     */
    if (shownThreadChatIdRef.current !== null && shownThreadChatIdRef.current !== chatId) {
      oneTranscriptRevisionRef.current += 1;
      shownThreadChatIdRef.current = null;
      setMessages([]);
      setCommittedAnswers([]);
    }
    // Another conversation's settled blocks must never sit under this one's
    // messages while the ledger loads.
    if (threadRunsChatIdRef.current !== chatId) {
      setThreadRuns([]);
      threadRunsChatIdRef.current = chatId;
    }
    const taskId = selected?.taskId ?? null;
    /*
     * ★"이 실행이 이 대화의 것인가"는 **바꾸기 전** 값으로 판정해야 한다.
     *
     * 아래에서 runChatIdRef 를 지금 여는 대화로 덮어쓴 다음, 그 값을 다시 읽어
     * 소유를 판정하고 있었다. 그러면 비교는 언제나 참이 되고, 다른 대화로 옮겨도
     * "지금 실행이 이 스레드를 쓰고 있다"고 잘못 판단해 히스토리를 불러오지 않는다.
     * 화면에는 방금 떠난 대화의 메시지가 그대로 남고 제목만 새 대화가 된다 —
     * 사용자에게는 여러 세션이 하나로 합쳐진 것처럼 보인다.
     */
    const runChatIdBeforeSwitch = runChatIdRef.current;
    const hydrationRevision = oneTranscriptRevisionRef.current;
    runChatIdRef.current = chatId;
    runTaskIdRef.current = taskId;
    const screenAlreadyOnThisThread = shownThreadChatIdRef.current === chatId;
    // Read and paint the conversation before asking Main for auxiliary ledgers.
    // A slow work block must not hold the person's messages behind a blank pane.
    void readOneShellHistory(api, chatId).then((history) => {
      if (cancelled || activeThreadChatIdRef.current !== chatId) return;
      // A newly created conversation can start its first run before this
      // initial history request resolves. Do not replace the optimistic user
      // turn and live response with the earlier empty snapshot.
      if (activeThreadChatIdRef.current !== chatId) return;
      // setState updaters may run immediately. Establish the durable history
      // owner before setMessages checks it; doing this on the following line
      // made a reopened Task reject its own non-empty history once, then stay
      // on the false "no conversation" state until another refresh occurred.
      shownThreadChatIdRef.current = chatId;
      const liveRunOwnsThread = screenAlreadyOnThisThread && Boolean(
        runIdRef.current && runChatIdBeforeSwitch === chatId,
      );
      if (!liveRunOwnsThread) {
        const next = toUiMessages(history);
        setMessages((current) => {
          // This request can resolve after a navigation or a new live run.
          // The callback, not only the request-time snapshot, decides which
          // chat currently owns the renderer.
          const screenStillOnThisThread = shownThreadChatIdRef.current === chatId;
          const liveRunNowOwnsThread = Boolean(
            runIdRef.current && runChatIdBeforeSwitch === chatId,
          );
          if (!screenStillOnThisThread || liveRunNowOwnsThread) return current;
          // 이 읽기가 출발한 뒤 화면이 이미 움직였다면, 옛 스냅샷은 답이 아니다.
          if (oneTranscriptRevisionRef.current !== hydrationRevision) return current;
          const hydratedNext = hydrateCachedChatFiles(
            next,
            chatFileGroupsIncludingMessages(oneChatFileGroupsRef.current, current),
          );
          // 같은 대화인데 서버 스냅샷이 아직 비었다면(첫 실행이 방금 시작됐다면)
          // 사람이 막 친 말과 라이브 응답을 빈 스냅샷으로 지우지 않는다.
          if (hydratedNext.length === 0 && current.length > 0) return dropForeignChatMessages(current, chatId);
          return mergeOneShellHistory(dropForeignChatMessages(current, chatId), hydratedNext);
        });
      }
      // 이 대화의 기록이 화면에 도착했다 — 그 전에는 "대화를 시작해 보세요"·추천을 띄우지 않는다.
      setHydratedThreadChatId(chatId);
      void api.chats.markViewed(chatId).catch(() => undefined);
      if (openingThread && shownThreadChatIdRef.current === chatId) releaseInitialPin = pinToLatest();
      return Promise.all([
        api.invoke.attach(chatId).catch(() => null),
        api.confirm.committedAnswers(chatId).catch(() => []),
        api.invoke.latestReceipt(chatId).catch(() => null),
        api.invoke.steeringRecovery(chatId).catch(() => []),
        api.runLedger.chatTimeline(chatId, { maxRuns: 40, eventsPerRun: 400 }).catch(() => []),
        api.invoke.preflightSteers(chatId).catch(() => []),
      ] as const);
    }).then(async (auxiliary) => {
      if (!auxiliary || cancelled || activeThreadChatIdRef.current !== chatId) return;
      const [attachment, answers, latestReceipt, steeringRecovery, chatTimeline, preflightSteers] = auxiliary;
      const liveRunOwnsThread = screenAlreadyOnThisThread && Boolean(
        attachment || (runIdRef.current && runChatIdBeforeSwitch === chatId),
      );
      if (activeThreadChatIdRef.current === chatId) {
        setPreflightSteerReceipts(preflightSteers);
        // Recovery is independent of a parent receipt; even an uncertain
        // start without a run receipt must keep each original held text visible.
        setHeldFollowupRecovery(steeringRecovery);
        // Directions waiting behind the live run are kept in Main's queue; this strip is local and is dropped on a
        // room switch, so coming back rebuilds it from Main (production: an owner direction to the Thread
        // room "disappeared" after visiting another room while it was still queued).
        const waiting = attachment?.queuedSteers ?? [];
        setQueuedSteers((current) => current.some((item) => item.chatId === chatId) || waiting.length
          ? [...current.filter((item) => item.chatId !== chatId), ...waiting.map((queued) => ({ id: queued.id, text: queued.text, chatId }))]
          : current);
      }
      const taskReceipt = taskId ? selected?.latestReceipt ?? null : null;
      const durableReceipt = latestReceipt ?? taskReceipt;
      const receiptWithSteeringRecovery = durableReceipt && steeringRecovery.length > 0
        ? { ...durableReceipt, steeringRecovery }
        : durableReceipt;
      const ledgerEvents = !attachment && durableReceipt
        ? await api.runLedger.events(durableReceipt.runId, 500).catch(() => [])
        : [];
      const lateRows = await readRunLateRowsAfterWindow(api, durableReceipt?.runId, ledgerEvents);
      // Each run's block draws its first 400 events; a longer run lists the outputs it wrote past them too and reads settled.
      const windowedTimeline = await withLateRunRows(api, chatTimeline, THREAD_RUN_EVENTS_PER_RUN);
      const durableSurface = taskId && taskReceipt?.runId
        ? await api.invoke.latestOneSurface({
            runId: taskReceipt.runId,
            chatId,
            taskId,
          }).catch(() => null)
        : null;
      if (cancelled || activeThreadChatIdRef.current !== chatId) return;
      const newerLiveRunOwnsThread = Boolean(runIdRef.current
        && runChatIdRef.current === chatId && runIdRef.current !== attachment?.runId);
      // Every settled run of this conversation becomes its own turn block. The
      // live run (attachment) is drawn from live state and excluded at render.
      if (threadRunsChatIdRef.current === chatId) {
        setThreadRuns(projectThreadRuns(windowedTimeline));
      }
      // This effect can finish after another turn has started. In that case its
      // receipt belongs to the prior run and may restore only transcript data,
      // never the current Activity/timer projection.
      const durableActivityStillOwnsScreen = !activityRunIdRef.current
        || activityRunIdRef.current === durableReceipt?.runId;
      if (!liveRunOwnsThread && !newerLiveRunOwnsThread && !attachment && durableActivityStillOwnsScreen && ledgerEvents.length > 0) {
        const restoredActivity = projectOneActivityFromLedger(ledgerEvents, durableReceipt, lateRows);
        activityEventRunIdRef.current = durableReceipt?.runId ?? null;
        setActivityStateRunId(durableReceipt?.runId ?? null);
        setActivity(restoredActivity);
        cacheOneActivity(chatId, restoredActivity);
        setRunStartedAt(durableReceipt?.startedAt ? Date.parse(durableReceipt.startedAt) : null);
      }
      setCommittedAnswers(answers);
      if (!liveRunOwnsThread && !newerLiveRunOwnsThread) {
        setReceipt(receiptWithSteeringRecovery);
        setSurface(durableSurface?.manifest ?? null);
      }
      const adoptAttachment = (live: NonNullable<typeof attachment>) => {
        runIdRef.current = live.runId;
        activityRunIdRef.current = live.runId;
        activityEventRunIdRef.current = null;
        dispatchRunPromptRef.current = null;
        activeRunStartedAtRef.current = live.startedAt ? Date.parse(live.startedAt) : Date.now();
        setActivityStateRunId(null);
        setBusy(true);
        setRunStartedAt(live.startedAt ? Date.parse(live.startedAt) : Date.now());
        subscribeRun(live.runId);
        if (typeof api.invoke.replay !== "function") for (const event of live.events) consumeRunEventRef.current(event, live.runId);
      };
      if (attachment && !newerLiveRunOwnsThread && !settledRunIdsRef.current.has(attachment.runId)) {
        adoptAttachment(attachment);
      }
      /*
       * 답은 확정됐는데 이어가기 실행이 시작되지 못한 대화(시작 거절·확정과 시작 사이 앱 종료)를 연다.
       * Work 의 pendingContinuationAutoResume 과 같은 길 — Main 이 봉인한 요청과 고정 runId 로 한 번만 시작한다
       * (confirm:continueAnswer). 이미 돌았거나 다른 턴이 생겨 더는 현재가 아니면 Main 이 거절하고, 가드가
       * 거절해도 오류 배너 없이 현재 상태로 남겨 다음 기회에 다시 시도한다. 살아 있는 실행이 있으면 건드리지 않는다.
       */
      const pendingContinuation = [...answers].reverse().find((answer) => answer.continuationRunId && answer.reply.trim());
      if (
        pendingContinuation
        && !attachment
        && !liveRunOwnsThread
        && !newerLiveRunOwnsThread
        && !runIdRef.current
        && !oneCommittedContinuationAttemptRef.current.has(`${chatId}:${pendingContinuation.sourceMessageId}`)
      ) {
        const attemptKey = `${chatId}:${pendingContinuation.sourceMessageId}`;
        oneCommittedContinuationAttemptRef.current.add(attemptKey);
        const continued = await api.confirm.continueAnswer({
          chatId,
          sourceMessageId: pendingContinuation.sourceMessageId,
          reply: pendingContinuation.reply,
        }).catch(() => null);
        if (!continued || continued.status === "rejected") {
          // 일시 거절(chat-busy·admission-closed·start-rejected)은 다음 열기에서 다시 본다.
          oneCommittedContinuationAttemptRef.current.delete(attemptKey);
        } else if (
          (continued.status === "started" || continued.status === "already-running")
          && !cancelled
          && activeThreadChatIdRef.current === chatId
          && !runIdRef.current
        ) {
          const resumed = await api.invoke.attach(chatId).catch(() => null);
          if (resumed && !settledRunIdsRef.current.has(resumed.runId) && !cancelled && activeThreadChatIdRef.current === chatId) {
            adoptAttachment(resumed);
          }
        }
      }
    }).catch((cause) => {
      if (!cancelled) {
        requestOneOperationalRecovery("one-refresh", cause);
        setError(null);
        /*
         * ★대화를 못 읽었는데 화면에는 "대화를 시작해 보세요" 빈 화면이 떴다
         *   (실측). 자기 대화가 지워진 것처럼 보인다.
         *   복구는 뒤에서 돌더라도, 지금 보고 있는 사람에게는 사실을 말해야 한다.
         */
        setActionNotice(appLocale === "ko"
          ? "이 대화를 불러오지 못했습니다. 지워진 것이 아니라 읽지 못한 것입니다 — 다시 열어 보세요."
          : "This conversation could not be loaded. It was not deleted. The read failed. Try opening it again.");
      }
    });
    return () => {
      cancelled = true;
      releaseInitialPin?.();
    };
  }, [
    pinToLatest,
    conversation?.id,
    appLocale,
    selected?.chatId,
    selected?.latestReceipt?.runId,
    selected?.latestReceipt?.status,
    selected?.taskId,
    reconcileUncertainPreflightSteer,
    subscribeRun,
  ]);

  // Dependency changes above represent projection refreshes, not component
  // disposal. Release the subscription only when OneShell actually unmounts;
  // terminal events and real thread switches still close it explicitly.
  useEffect(() => () => {
    unsubscribeRunRef.current?.();
    unsubscribeRunRef.current = null;
  }, []);

  useEffect(() => {
    if (!selectedTaskId) {
      setSelected(null);
      return;
    }
    const match = projections.find((item) => item.taskId === selectedTaskId);
    if (match) setSelected(match);
  }, [projections, selectedTaskId]);

  const activeThreadChatId = selected?.chatId ?? conversation?.id ?? null;
  // A receipt card's "Send through another AI" / "Raise the permission" open this composer's menus (lib/composer-control-bus.ts).
  useEffect(() => (activeThreadChatId ? registerComposerControls(activeThreadChatId, {
    openRuntimePicker: () => setComposerMenu("model"),
    openPermission: () => setComposerMenu("permission"),
  }) : undefined), [activeThreadChatId]);
  // A decision question the person closed with its X: the one closed state of every surface (lib/question-cards.ts); a Reopen line is drawn in the conversation.
  const decisionCards = useQuestionCards(activeThreadChatId, { fence: null, sources: { askUser: false }, prune: false });
  const decisionCardKey = (confirmation: PendingConfirmation): string => `decision:${confirmation.sourceMessageId}`;
  const closeDecision = (confirmation: PendingConfirmation): void => closeQuestionCard(activeThreadChatId, decisionCardKey(confirmation), 1);
  const runningComposerModel = useRunningComposerModel(activeThreadChatId);
  const inlineUi = useInlineUiInstances(activeThreadChatId ?? undefined);
  const uiRunForMessage = (message: UiMessage): string | undefined => {
    if (message.continuationRunId) return message.continuationRunId;
    const sourceId = message.continuationSourceId ?? message.durableMessageId ?? message.id;
    const matches = threadRuns.filter(run => run.answerMessageIds?.includes(sourceId));
    return matches.length === 1 ? matches[0].runId : undefined;
  };
  const renderUiOnlyBubble = (runId: string | null | undefined) => {
    if (!runId || messages.some(message => message.role === "assistant" && uiRunForMessage(message) === runId)) return null;
    const owned = inlineUiForReply(inlineUi, runId);
    if (!owned.length) return null;
    return <article key={`ui-reply:${runId}`} className={styles.message} data-role="assistant" data-ui-reply-run={runId}>
      <div className={styles.messageContent}><div className={styles.messageBody}>
        <IntellectUiActions.Provider value={{ prepareFollowup: prepareUiFollowup, disabled: busy || activeSeatDissolved || activeDirectSessionUnavailable }}>
          <InlineUiInstances chatId={activeThreadChatId ?? undefined} turnIds={[runId]} instances={owned} locale={appLocale === "ko" ? "ko" : "en"}/>
        </IntellectUiActions.Provider>
      </div></div>
    </article>;
  };
  useEffect(() => setMessageReply(null), [activeThreadChatId]);
  // Belt and braces: whichever async step appended it, a local row owned by
  // another room never survives a paint in this one.
  useLayoutEffect(() => {
    setMessages((current) => dropForeignChatMessages(current, activeThreadChatId));
  }, [activeThreadChatId, messages]);
  const composerAlwaysApproval = useChatAlwaysApproval(activeThreadChatId);
  const onePermissionChip = onePermissionChipText({
    selection: onePermission,
    alwaysApprove: composerAlwaysApproval.enabled,
    running: busy && !activity.terminalStatus ? activity.effectivePermission ?? null : null,
    locale: appLocale === "ko" ? "ko" : "en",
  });
  const onePermissionLabel = onePermissionChip.label;
  /*
   * ★머리말·담당·작성창 문구는 **지금 연 대화**로 판정한다 (좌석 전환 실측).
   *   activeThreadChat 은 런타임 탐지와 함께 늦게 도착해, 그 사이(격리 앱에서 1.5~2.4초)
   *   본문은 새 좌석인데 머리말·"…에게 메시지"·조직도 선택은 앞 좌석으로 남았다.
   *   조회가 오기 전에는 방금 연 대화 객체(conversation)를 쓰고, 앞 대화의 것은 쓰지 않는다.
   */
  const activeThreadChatNow = activeThreadChat?.id === activeThreadChatId
    ? activeThreadChat
    : (conversation?.id === activeThreadChatId ? conversation : null);
  const visibleUncertainAdmission = activeThreadChatId
    ? readOneUncertainAdmission(activeThreadChatId)
      ?? (uncertainAdmissionRef.current.get(activeThreadChatId)
        ? { chatId: activeThreadChatId, runId: uncertainAdmissionRef.current.get(activeThreadChatId)! }
        : null)
    : null;
  // Route identity changes before the selected chat finishes loading. Keep a
  // Goal-only render fence; the existing selection refs also own handoffs.
  const goalControlViewKey = `${selectedTaskId ?? ""}:${selectedConversationId ?? ""}:${activeThreadChatId ?? ""}`;
  const goalControlViewKeyRef = useRef(goalControlViewKey);
  goalControlViewKeyRef.current = goalControlViewKey;
  const goalRetryBindingRef = useRef<OneGoalRetryBinding | null>(null);
  const retryUnfinishedFlightRef = useRef<object | null>(null);
  const registerGoalRetry = useCallback((binding: OneGoalRetryBinding) => {
    goalRetryBindingRef.current = binding;
    return () => { if (goalRetryBindingRef.current === binding) goalRetryBindingRef.current = null; };
  }, []);
  useLayoutEffect(() => bindAgentScreenScope(activeThreadChatId), [activeThreadChatId]);
  useEffect(() => {
    oneChatFileGroupsRef.current.clear();
  }, [activeThreadChatId]);
  useEffect(() => {
    if (!activeThreadChatId) return;
    const bridge = chatFilesBridge();
    if (!bridge) return;
    // Settlement replaces the optimistic row with a marker-only durable row.
    // Reuse the already loaded group immediately instead of waiting for a
    // reload (or issuing another IPC request) to make its card visible again.
    setMessages((current) => hydrateCachedChatFiles(current, oneChatFileGroupsRef.current));
    const groupIds = [...new Set(messages.flatMap((message) => message.chatFileGroupIds ?? []))]
      .filter((groupId) => !oneChatFileGroupsRef.current.has(groupId));
    if (groupIds.length === 0) return;
    let cancelled = false;
    void Promise.all(groupIds.map(async (groupId) => {
      const stored = await bridge.listGroup({ chatId: activeThreadChatId, groupId });
      return [groupId, stored.map((file) => chatFileItem(file, "user-attachment"))] as const;
    })).then((groups) => {
      if (cancelled) return;
      for (const [groupId, files] of groups) oneChatFileGroupsRef.current.set(groupId, files);
      setMessages((current) => hydrateCachedChatFiles(current, oneChatFileGroupsRef.current));
    }).catch((cause) => {
      if (!cancelled) setAttachmentError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => { cancelled = true; };
  }, [activeThreadChatId, messages]);
  const activeThreadChatIdRef = useRef(activeThreadChatId);
  const taskforceRoomRef = useRef(false);
  // Keep the guard synchronous with render. An effect leaves one commit where
  // a picker started in chat A can settle after navigation and paint A's path
  // into chat B.
  activeThreadChatIdRef.current = activeThreadChatId;
  const showFirstSends = useCallback((chatId: string | null) => {
    if (activeThreadChatIdRef.current !== chatId) return;
    const next = readFirstSends(window.localStorage, "one", chatId);
    setFirstSends(current => JSON.stringify(current) === JSON.stringify(next) ? current : next);
  }, []);
  showFirstSendsRef.current = showFirstSends;
  /** Main took the send (or the exact text went back to the composer): the saved copy goes. */
  const settleFirstSend = useCallback((chatId: string | null, intentId: string) => {
    try { removeFirstSend(window.localStorage, "one", chatId, intentId); } catch { /* the next read retries */ }
    showFirstSends(chatId);
  }, [showFirstSends]);
  /** Not sent and not retried automatically: the text stays in the transcript with a one-tap resend. */
  const holdFirstSend = useCallback((chatId: string | null, intentId: string, reason: FirstSendHold) => {
    try { patchFirstSend(window.localStorage, "one", chatId, intentId, { notSent: reason, waiting: undefined }); } catch { /* kept as it was */ }
    showFirstSends(chatId);
  }, [showFirstSends]);
  /** The run start answered for a saved send. "uncertain" keeps it with its run ID: Main's admission decides later. */
  const settleFirstSendOutcome = useCallback((chatId: string, submissionId: string | undefined, text: string,
    outcome: { status: string } | null | undefined) => {
    if (!submissionId || !outcome) return;
    if (outcome.status === "started" || outcome.status === "queued" || outcome.status === "reconciled") {
      const restored = restoredRuntimeSubmissionsRef.current.get(submissionId);
      if (restored?.chatId === chatId) {
        setRestoredRuntimeDraft(current => current?.chatId === chatId && current.intentId === restored.intentId ? null : current);
        restoredRuntimeSubmissionsRef.current.delete(submissionId);
      }
      settleFirstSend(chatId, submissionId);
    } else if (outcome.status === "rejected") {
      holdFirstSend(chatId, submissionId, "refused");
    } else if (outcome.status === "no-dispatch") {
      const composerNow = (composerHandleRef.current?.getValue() ?? composerValueRef.current).trim();
      if (composerNow === text.trim()) settleFirstSend(chatId, submissionId);
      else if (!readFirstSends(window.localStorage, "one", chatId).find(item => item.intentId === submissionId)?.runId) {
        holdFirstSend(chatId, submissionId, "refused");
      }
    }
  }, [holdFirstSend, settleFirstSend]);
  /** Main kept this exact owner request in the chat's transcript (a durable user row written at or after the send). */
  const ownerRequestInTranscript = useCallback(async (chatId: string, text: string, sentAt: number): Promise<boolean> => {
    const api = ipc();
    if (!api) return false;
    try {
      const history = typeof api.chats.messagesPage === "function"
        ? (await readOneChatHistoryPage(api, chatId, undefined, 40)).messages
        : await readOneChatHistory(api, chatId);
      return firstSendEchoed({ userPrompt: text, createdAt: new Date(sentAt).toISOString() }, toUiMessages(history));
    } catch { return false; }
  }, []);
  const noticeChatReady = shownThreadChatIdRef.current === activeThreadChatId;
  useEffect(() => {
    const api = ipc();
    if (!api || !activeThreadChatId || !noticeChatReady) return;
    let disposed = false;
    let historyGeneration = 0;
    return (() => {
      const historyRefresh = createCoalescedRefresh(async (_input: undefined) => {
        if (disposed) return;
        const generation = historyGeneration;
        await readOneShellHistory(api, activeThreadChatId).then((history) => {
          if (disposed || generation !== historyGeneration || activeThreadChatIdRef.current !== activeThreadChatId) return;
          const states = new Map(history.filter((entry) => entry.goalResult).map((entry) => [entry.durableMessageId ?? entry.id, entry.goalResult]));
          const notices = toUiMessages(history).filter(message => message.hostNotice?.purpose === "automation-report");
          setMessages((current) => {
            // React may apply this updater after navigation or a newer read.
            if (disposed || generation !== historyGeneration || activeThreadChatIdRef.current !== activeThreadChatId
              || shownThreadChatIdRef.current !== activeThreadChatId) return current;
            // 단톡방에서는 팀원이 일하며 쓰는 줄(위임 링크·팀원 보고·팀원 메시지)도 방을 다시 열지 않고 붙인다.
            const withReports = mergeAutomationHostNotices(current, notices);
            const withRoomWork = taskforceRoomRef.current && !runIdRef.current ? mergeRoomWorkRows(withReports, toUiMessages(history)) : withReports;
            // A card Main posted while no turn of this room runs arrives only by this store change (chat-host-notice-refresh.ts).
            const appended = !runIdRef.current ? mergeOwnerDecisionRows(withRoomWork, toUiMessages(history)) : withRoomWork;
            // Fence an older in-flight hydration from erasing a new report.
            if (appended !== current) oneTranscriptRevisionRef.current += 1;
            return appended.map((message) => {
              const result = states.get(message.durableMessageId ?? message.id);
              return result ? { ...message, goalResult: mergeGoalResults(message.goalResult, result) } : message;
            });
          });
        }).catch(() => undefined);
      }, () => undefined);
      const refreshHistory = () => {
        historyGeneration += 1;
        void historyRefresh.request(undefined);
      };
      const unsubscribe = ipcEvents()?.onStoreChanged?.((change) => {
        if (change.entity === "chat" && change.id === activeThreadChatId) refreshHistory();
      });
      // Catch a report committed while the initial conversation was loading.
      refreshHistory();
      return () => { disposed = true; historyRefresh.dispose(); unsubscribe?.(); };
    })();
  }, [activeThreadChatId, noticeChatReady]);
  useEffect(() => {
    onePaneCommitWaiterRef.current.observe(selectedConversationId, activeThreadChatId);
  }, [activeThreadChatId, selectedConversationId]);
  useEffect(() => () => onePaneCommitWaiterRef.current.dispose(), []);
  /*
   * 세션 목록 — **하나의 목록**이다.
   *
   * 예전에는 시간으로 묶고 그 아래에 작업 목록을 따로 붙였다. 화면에서는 "지난 7일" 과
   * "최근" 이 갈려 보였고, 같은 날 대화가 서로 다른 덩어리에 흩어졌다. 사람이 찾는 것은
   * 날짜가 아니라 대화이므로, 최근 순으로 한 줄씩 세운다.
   *
   * 각 줄에 붙는 것은 상태 문구("결과 확인")가 아니라 **누구와 한 대화인지**다 — One,
   * 단톡방 이름, 또는 그 에이전트의 표시 이름. 상태는 점 하나로 족하다.
   *
   * 30일 넘게 손대지 않은 것만 접어 둔다 — 사용자가 직접 정리하게 만들지 않는다.
   */
  /**
   * 옆에 세워 둘 칸. 지금 보고 있는 대화는 왼쪽 첫 칸이므로 목록에서 뺀다 —
   * 빼지 않으면 같은 대화가 두 칸에 떠서 어느 쪽이 진짜인지 알 수 없다.
   * 사라진 대화 id 는 조용히 버린다(세션이 지워져도 화면이 깨지지 않아야 한다).
   */
  /**
   * 나간 팀원 표시.
   *
   * 자리를 뜬 팀원의 대화가 그냥 열리기만 하면, 사용자는 답이 왜 One 말투로
   * 바뀌었는지 알 길이 없다. 나간 사실을 대화 안에 회색 줄로 남긴다
   *. 나간 시각 뒤의 첫 메시지 앞에 놓아, 언제부터
   * One 이 대신 받고 있는지가 시간 순서로 드러나게 한다.
   */
  const departureNotices = useMemo(() => {
    const chatId = activeThreadChatId;
    if (!chatId) return [] as Array<{ id: string; at: number; label: string }>;
    const memberByAgent = new Map((oneOrgState?.members ?? []).map((member) => [member.installedAgentId, member]));
    const taskforce = taskforces.find((item) => item.chatId === chatId);
    const agentIds = taskforce
      ? taskforce.memberAgentIds
      : (activeThreadChatNow?.agentId ? [activeThreadChatNow.agentId] : []);
    const notices: Array<{ id: string; at: number; label: string }> = [];
    for (const agentId of agentIds) {
      const member = memberByAgent.get(agentId);
      /*
       * 조직에 없는 id 를 "나갔다"로 읽으면 안 된다. 조직이 아직 안 실려 왔을
       * 때도, 애초에 팀원 자리가 아닌 대화일 때도 같은 모양이라서 One 대화에
       * "나간 팀원 나갔습니다" 가 떴다(실측). 나간 시각이 실제로
       * 적혀 있고 이름을 아는 경우에만 줄을 남긴다.
       */
      if (!member || !member.archivedAt) continue;
      const name = (appLocale === "ko" ? member.displayName : member.nameEn || member.displayName).trim();
      if (!name) continue;
      const shown = name;
      const at = new Date(member.archivedAt).getTime();
      notices.push({
        id: `left:${agentId}`,
        at: Number.isNaN(at) ? 0 : at,
        label: appLocale === "ko" ? `${shown} 나갔습니다` : `${shown} left`,
      });
    }
    return notices.sort((left, right) => left.at - right.at);
  }, [activeThreadChatId, activeThreadChatNow, taskforces, oneOrgState, appLocale]);

  /** 나간 줄을 어느 메시지 앞에 놓을지. 남는 것은 대화 끝에 붙인다. */
  const departurePlan = useMemo(() => {
    const beforeMessage = new Map<string, Array<{ id: string; label: string }>>();
    const trailing: Array<{ id: string; label: string }> = [];
    const pending = [...departureNotices];
    for (const message of visibleMessages) {
      if (pending.length === 0) break;
      const at = message.createdAt ? new Date(message.createdAt).getTime() : Number.NaN;
      if (Number.isNaN(at)) continue;
      while (pending.length > 0 && pending[0].at > 0 && pending[0].at <= at) {
        const notice = pending.shift()!;
        const list = beforeMessage.get(message.id) ?? [];
        list.push({ id: notice.id, label: notice.label });
        beforeMessage.set(message.id, list);
      }
    }
    for (const notice of pending) trailing.push({ id: notice.id, label: notice.label });
    return { beforeMessage, trailing };
  }, [departureNotices, visibleMessages]);

  const splitPanes = useMemo(() => {
    const byId = new Map(conversations.map((chat) => [chat.id, chat]));
    const seen = new Set<string>();
    const panes: Chat[] = [];
    for (const id of splitChatIds) {
      if (id === selectedConversationId || seen.has(id)) continue;
      const chat = byId.get(id);
      if (!chat) continue;
      seen.add(id);
      panes.push(chat);
      if (panes.length >= 3) break;
    }
    return panes;
  }, [conversations, splitChatIds, selectedConversationId]);

  const sessionGroups = useMemo(() => {
    const taskByChat = new Map(projections.filter((item) => item.chatId).map((item) => [item.chatId as string, item]));
    const rows: OneSessionRow[] = conversations.map((chat) => ({
      kind: "chat" as const,
      key: chat.id,
      chat,
      task: taskByChat.get(chat.id) ?? null,
      sortAt: latestIso(chat.lastActivityAt ?? chat.updatedAt, sessionActivityBumps[chat.id]),
    }));
    /*
     * 작업은 **줄을 따로 세우지 않는다**.
     * 예전에는 대화 줄과 작업 줄이 각각 서서, 같은 일이 두 번 보이고 한쪽에는 이름 대신
     * "결과 확인" 같은 상태 문구가 붙었다. 작업은 그 대화의 상태일 뿐이므로 점으로만 쓴다.
     * 대화가 아직 없는 작업만(드물다) 한 줄을 얻는다.
     */
    for (const item of projections) {
      if (item.chatId) continue;
      rows.push({ kind: "task" as const, key: `task:${item.taskId}`, task: item, chat: null, sortAt: item.status.asOf });
    }
    rows.sort((a, b) => String(b.sortAt).localeCompare(String(a.sortAt)));
    if (sessionOrderHold) {
      // 포인터가 목록 위에 있는 동안은 잡아 둔 순서를 지킨다. 새로 생긴 줄만 맨 위에 선다.
      const heldIndex = new Map(sessionOrderHold.map((key, index) => [key, index]));
      const rank = (key: string) => heldIndex.get(key) ?? -1;
      rows.sort((a, b) => rank(a.key) - rank(b.key));
    }
    // Messenger grammar: one uninterrupted latest-first list. Date buckets
    // make a room move between visual sections over time, so they stay out.
    return { rows };
  }, [conversations, projections, sessionActivityBumps, sessionOrderHold]);
  const hasOtherSessionAttention = useMemo(() => {
    const pendingChatIds = new Set(
      confirmations
        .filter((item) => !isPendingConfirmationSnoozed(item))
        .map((item) => item.chatId),
    );
    const orgMembers = oneOrgState?.members ?? [];
    return sessionGroups.rows.some((row) => {
      if (row.chat?.id === activeThreadChatId || row.task?.taskId === selectedTaskId) return false;
      if (row.task && ["decision_required", "failed", "stopped"].includes(row.task.status.value)) return true;
      if (!row.chat) return false;
      if (pendingChatIds.has(row.chat.id) || directSessionUnavailable(row.chat, oneOrgState)) return true;
      if (orgMembers.some((member) => member.unreadCount > 0 && member.installedAgentId === row.chat?.agentId)) return true;
      const taskforce = taskforces.find((item) => item.chatId === row.chat?.id);
      return Boolean(taskforce?.memberAgentIds.some((agentId) => orgMembers.some((member) =>
        member.installedAgentId === agentId && (member.unreadCount > 0 || Boolean(member.archivedAt)))));
    });
  }, [activeThreadChatId, confirmations, oneOrgState, selectedTaskId, sessionGroups.rows, taskforces]);
  const activeTaskforce = useMemo(
    () => taskforces.find((taskforce) => taskforce.chatId === activeThreadChatId) ?? null,
    [activeThreadChatId, taskforces],
  );
  // A room run under the lead model has no personal agent in it: its face bundle is its members', not One's.
  const leadRoom = useLeadRoomMark(activeTaskforce?.chatId ?? null);
  // Room members whose seat can no longer work (agent uninstalled or its source folder gone). They must be
  // named with a plain reason and a way out, never left as a silent "planned participant".
  const unavailableRoomMembers = useMemo(() => {
    const ids = new Set(activeTaskforce?.memberAgentIds ?? []);
    return (oneOrgState?.members ?? []).filter((member) => !member.archivedAt && member.unavailable && ids.has(member.installedAgentId));
  }, [activeTaskforce, oneOrgState]);
  taskforceRoomRef.current = Boolean(activeTaskforce);
  // A room's own send hands its work to the room's router (and a big request to the room Goal driver): the run the composer subscribed to
  // may never send a terminal event, so the Stop button stayed after the Goal had finished. While a room shows "busy", ask Main's records
  // every 4 s; two reads in a row with no member working, no held turn and no active Goal end the composer's running state.
  const roomIdleStreakRef = useRef(0);
  useEffect(() => {
    const roomId = activeTaskforce?.chatId ?? null;
    roomIdleStreakRef.current = 0;
    if (!busy || !roomId) return;
    const bridge = homeBridge();
    if (!bridge?.roomWaiting) return;
    let cancelled = false;
    const tick = setInterval(() => {
      void bridge.roomWaiting!(roomId).then((state) => {
        if (cancelled) return;
        const idle = state && !state.busy && (state.held?.length ?? 0) === 0 && (state.working?.length ?? 0) === 0 && !(state.goal && state.goal.active);
        roomIdleStreakRef.current = idle ? roomIdleStreakRef.current + 1 : 0;
        if (roomIdleStreakRef.current >= 2 && activeThreadChatIdRef.current === roomId) {
          unsubscribeRunRef.current?.();
          unsubscribeRunRef.current = null;
          runIdRef.current = null;
          activityRunIdRef.current = null;
          activeRunStartedAtRef.current = null;
          setBusy(false);
          setActivity(initialOneActivityState());
        }
      }).catch(() => undefined);
    }, 4000);
    return () => { cancelled = true; clearInterval(tick); };
  }, [busy, activeTaskforce?.chatId]);
  const taskforceEditing = useMemo(
    () => taskforceEditingId ? taskforces.find((taskforce) => taskforce.id === taskforceEditingId) ?? null : null,
    [taskforceEditingId, taskforces],
  );
  // 단톡방 토론(A4/A5): 여러 팀원이 같은 시점의 방을 보고 동시에 말한다. 방이 아니면 아무것도 하지 않는다.
  const discussion = useOneDiscussion({ chatId: activeThreadChatId ?? null, enabled: Boolean(activeTaskforce) });
  /*
   * 단톡방 대화가 방에 쓴 글(팀원 답글, 내가 보낸 글)을 화면에 붙인다.
   *
   * 예전에는 이 글들이 방 기록(chat_messages)에는 들어갔는데 화면 목록(messages)에는 방을 다시 열 때까지
   * 들어오지 않았다 — 위 기록 새로고침은 자동화 보고만 합치고, 일반 실행 경로는 자기 실행의 답만 그린다.
   * 대화 기록(discussion.state.messages)이 화면에 없는 글을 가리키면 그 글만 읽어 제자리(시각순)에 끼운다.
   * 낙관적 줄이나 진행 중인 실행의 응답은 건드리지 않는다.
   */
  const discussionMessageMeta = discussion.state?.messages;
  const discussionMergeBusyRef = useRef(false);
  useEffect(() => {
    const api = ipc();
    const chatId = activeThreadChatId;
    if (!api || !chatId || !discussionMessageMeta || discussionMessageMeta.length === 0 || discussionMergeBusyRef.current) return;
    if (shownThreadChatIdRef.current !== chatId) return;
    const missing = missingDiscussionIds(messages, discussionMessageMeta);
    if (missing.length === 0) return;
    discussionMergeBusyRef.current = true;
    const wanted = new Set(missing);
    void readOneShellHistory(api, chatId).then((history) => {
      if (activeThreadChatIdRef.current !== chatId || shownThreadChatIdRef.current !== chatId) return;
      const rows = toUiMessages(history);
      setMessages((current) => {
        if (shownThreadChatIdRef.current !== chatId) return current;
        const merged = mergeDiscussionRows(current, rows, wanted);
        if (merged !== current) oneTranscriptRevisionRef.current += 1;
        return merged;
      });
    }).catch(() => undefined).finally(() => { discussionMergeBusyRef.current = false; });
  }, [activeThreadChatId, discussionMessageMeta, messages]);
  // 단톡방: 팀원 이름과 One 에 대한 @멘션을 강조한다. 방이 아니면 undefined 라 Markdown 이 그대로다.
  const roomMentionNames = useMemo(() => activeTaskforce
    ? ["One", ...(oneOrgState?.members ?? []).flatMap((member) => [member.displayName, member.nameEn].filter((name): name is string => Boolean(name)))]
    : undefined, [activeTaskforce, oneOrgState?.members]);
  const visibleMessageIds = useMemo(() => new Set(visibleMessages.flatMap((message) => [message.id, message.continuationSourceId ?? message.id])), [visibleMessages]);
  const visibleMessagesById = useMemo(() => new Map(visibleMessages.flatMap((message) => [
    [message.id, message] as const,
    [message.continuationSourceId ?? message.id, message] as const,
  ])), [visibleMessages]);
  // 활성 세션의 좌석 1급 조회(SEAT-SESSION-PLAN-v2) — 해체(T7) 여부가 읽기 전용
  // 아카이브 배너·전송 대체 CTA 를 결정한다. 좌석이 없거나 조회가 실패하면 평소대로.
  /*
   * ★좌석 조회 결과는 **어느 대화의 것인지와 함께** 들고 있는다.
   *   예전에는 좌석만 담아 두어, 다른 좌석으로 옮긴 직후 새 조회가 오기 전까지 **앞 대화의
   *   좌석**으로 새 대화를 판정했다. 새 대화의 담당(B)이 앞 좌석 점유자(A)에 없으니
   *   "이 세션의 에이전트가 사라졌습니다" 빨간 띠와 "메시지를 입력할 수 없습니다"가
   *   잠깐 떴다가 사라졌다(격리 앱 실측: 좌석 전환마다 띠 삽입 2회). 조회가 도착하기
   *   전에는 좌석을 "모른다"로 두고, 모르는 것으로는 막지 않는다.
   */
  const [activeSeatRead, setActiveSeatRead] = useState<{ chatId: string; seat: OneSeatView | null } | null>(null);
  useEffect(() => {
    const chatId = activeThreadChatId;
    const api = ipc();
    if (!chatId || !api?.seats?.forChat) { setActiveSeatRead(null); return; }
    let cancelled = false;
    void api.seats.forChat(chatId)
      .then((seat) => { if (!cancelled) setActiveSeatRead({ chatId, seat }); })
      .catch(() => { if (!cancelled) setActiveSeatRead({ chatId, seat: null }); });
    return () => { cancelled = true; };
  }, [activeThreadChatId, taskforces]);
  const activeSeat = activeSeatRead && activeSeatRead.chatId === activeThreadChatId ? activeSeatRead.seat : null;
  const activeSeatDissolved = Boolean(activeSeat?.dissolvedAt);
  /*
   * 빈 자리(§4-2·T10). 담당 봇이 삭제되면 좌석은 남고 점유만 닫힌다 — 그때 화면이
   * 헤더를 "One"으로 그리면 **누구와 하는 대화인지 거짓말을 한다**(라이브 실측으로 잡음:
   * 삭제된 팀원의 방에 보낸 말에 One 이 조용히 답했다). 빈 자리는 빈 자리로 말하고,
   * 앉힐 사람을 그 자리에서 고르게 한다. 전송 자체는 막지 않는다(기획 §4-3).
   */
  const activeSeatEmpty = Boolean(activeSeat && !activeSeat.dissolvedAt
    && activeSeat.inheritedFromParent !== true && activeSeat.occupants.length === 0);
  const activeChatRecord = useMemo(
    () => conversations.find((chat) => chat.id === activeThreadChatId) ?? conversation ?? null,
    [activeThreadChatId, conversation, conversations],
  );
  const activeDirectSessionUnavailable = useMemo(() => {
    const chat = activeChatRecord;
    const sessionAgentId = chat ? directSessionAgentId(chat) : null;
    if (!chat || !sessionAgentId) return false;
    if (directSessionUnavailable(chat, oneOrgState)) return true;
    return Boolean(
      activeSeat
      && activeSeat.kind === "solo"
      // A delegated child inherits its parent's seat; that seat's occupant is
      // not evidence that the child's own teammate has left or been replaced.
      && activeSeat.inheritedFromParent !== true
      && (
        activeSeat.occupants.length === 0
        || !activeSeat.occupants.some((occupant) => occupant.agentId === sessionAgentId)
      ),
    );
  }, [activeChatRecord, activeSeat, oneOrgState]);
  // A teammate session the personal agent opened: read here, spoken to through the personal agent.
  const activeRoomLive = usePersonalAgentRoom(activeThreadChatId);
  const activePersonalAgentRoom = activeRoomLive || isPersonalAgentRoom(activeChatRecord);
  // A one-to-one room whose agent was deleted: readable, nobody answers (item 1). Main refuses the send too.
  // A room that can take no owner message: its agent was deleted, or a group room has no live member left (Main: agent-chat-state.ts).
  const activeReadOnlyReason = useAgentChatReadOnly(activeThreadChatId);
  const activeAgentDeleted = activeReadOnlyReason === "agent_deleted" || activeReadOnlyReason === "no_members";
  const [continueAgentChatOpen, setContinueAgentChatOpen] = useState(false);
  /** 이전 담당 이름 — 좌석 스냅샷(참여자)에서. 없으면 그 줄을 그리지 않는다(I9). */
  const previousOccupantName = useMemo(() => {
    if (!activeSeatEmpty) return null;
    const fromSnapshot = (activeChatRecord?.participants ?? [])
      .map((participant) => participant.displayName?.trim())
      .find((name) => Boolean(name));
    return fromSnapshot ?? activeChatRecord?.seatLabel?.trim() ?? null;
  }, [activeChatRecord, activeSeatEmpty]);
  const activeTaskforceAgentIds = useMemo(() => {
    if (!activeTaskforce) return [];
    const members = oneOrgState?.members ?? [];
    /*
     * ★좌석을 **설치본 id 하나로만** 찾으면 빌려온 좌석이 사라진다.
     *
     * 웹 One 에는 "이 기계에 설치된 것"이라는 개념이 없어 Hub 대여 좌석의
     * `installedAgentId` 가 방 명단의 값과 맞지 않는다. 그래서 그 좌석은 방에 멀쩡히
     * 앉아 있고 목록도 정상으로 돌아오는데 **"이번 턴" 지목 후보에서만 통째로
     * 빠졌다** — 돈 내고 빌린 자리에 부분 지목을 쓸 수 없었다(웹 실측).
     *
     * 좌석의 정체는 하나가 아니다. 설치본 id · 좌석 id · 슬러그 중 무엇으로 불려도
     * 같은 좌석이다. 걸러 내려던 것(보관됨·잠김·실패)은 그대로 걸러진다.
     * 이 파일은 웹으로 그대로 복사되므로 수리는 여기(정본)에 둔다.
     */
    const byAnyId = new Map<string, typeof members[number]>();
    for (const member of members) {
      for (const key of [member.installedAgentId, member.id, member.agentSlug]) {
        if (typeof key === "string" && key && !byAnyId.has(key)) byAnyId.set(key, member);
      }
    }
    return activeTaskforce.memberAgentIds.filter((agentId) => {
      const member = byAnyId.get(agentId);
      return member && !member.archivedAt && member.statusKind !== "locked" && member.statusKind !== "failed";
    });
  }, [activeTaskforce, oneOrgState?.members]);
  const seededTaskforceChatRef = useRef<string | null>(null);
  useEffect(() => {
    if (seededTaskforceChatRef.current !== activeThreadChatId) {
      seededTaskforceChatRef.current = activeThreadChatId;
      setTurnAgentIds(activeTaskforceAgentIds);
      return;
    }
    if (activeTaskforce) setTurnAgentIds(activeTaskforceAgentIds);
  }, [activeTaskforce, activeTaskforceAgentIds, activeThreadChatId, settleRun]);
  const activeOneMember = useMemo(() => {
    if (!activeThreadChatNow || activeThreadChatNow.originSurface !== "one") return null;
    return oneOrgState?.members.find((member) => member.installedAgentId === activeThreadChatNow.agentId) ?? null;
  }, [activeThreadChatNow, oneOrgState?.members]);
  const activeOneSelected = Boolean(
    activeThreadChatNow
      && activeThreadChatNow.originSurface === "one"
      && isOneOwnedSession(activeThreadChatNow, taskforces),
  );
  // 좌석 에이전트가 패키지에 선언한 추천 작업(defaultPrompts). 어느 에이전트의 것인지와 함께 든다.
  const [seatSuggestionRead, setSeatSuggestionRead] = useState<{ agentId: string; items: OneSeatSuggestion[] } | null>(null);
  const activeSeatMemberAgentId = activeOneMember?.installedAgentId ?? null;
  // Owner: a teammate's 1:1 seat also shows what it did in group rooms, in time order, marked "@room".
  // Room work runs in division sessions under each room, so it is read separately and never mixed into this chat's pages.
  const seatRoomWorkAgentId = activeOneMember && activeThreadChatNow?.kind !== "division" && !activeTaskforce ? activeOneMember.installedAgentId : null;
  const [seatRoomWork, setSeatRoomWork] = useState<{ agentId: string; rows: Array<UiMessage & { room: { chatId: string; title: string; sessionChatId: string } }> } | null>(null);
  useEffect(() => {
    const agentId = seatRoomWorkAgentId;
    const api = ipc();
    if (!agentId || typeof api?.chats.agentRoomWork !== "function") return;
    let cancelled = false;
    void api.chats.agentRoomWork({ agentId, limit: 200 }).then((rows) => {
      if (cancelled) return;
      setSeatRoomWork({ agentId, rows: rows.map((row) => ({ id: `room:${row.id}`, durableMessageId: row.durableMessageId, role: row.role,
        text: row.text, createdAt: row.createdAt, speakerAgentId: row.speakerAgentId, hostNotice: row.hostNotice,
        images: row.imageDataUrls, room: row.room })) });
    }).catch(() => { /* the seat still shows its own conversation */ });
    return () => { cancelled = true; };
  }, [seatRoomWorkAgentId, messages.length]);
  const seatThreadMessagesBase = useMemo((): Array<UiMessage & { room?: { chatId: string; title: string; sessionChatId: string } }> => {
    const rows = seatRoomWorkAgentId && seatRoomWork?.agentId === seatRoomWorkAgentId ? seatRoomWork.rows : [];
    if (!rows.length) return visibleMessages;
    const firstOwn = visibleMessages.find((message) => message.createdAt)?.createdAt;
    // Older room work than the loaded window of this chat stays out until older pages are loaded.
    const roomRows = rows.filter((row) => !historyPageRef.current.hasOlder || !firstOwn || (row.createdAt ?? "") >= firstOwn)
      .map((message, index) => ({ message, index })).sort((a, b) => {
        const at = a.message.createdAt, bt = b.message.createdAt;
        if (at && bt && at !== bt) return at < bt ? -1 : 1;
        if (!at !== !bt) return at ? -1 : 1;
        return a.index - b.index;
      }).map(({ message }) => message);
    // Continuations already have an observed conversation order. Insert room
    // work by time without sorting a frozen answer past the user's follow-up.
    const merged: Array<UiMessage & { room?: { chatId: string; title: string; sessionChatId: string } }> = [];
    let roomIndex = 0;
    for (const message of visibleMessages) {
      while (roomIndex < roomRows.length && (!message.createdAt
        || (roomRows[roomIndex].createdAt && roomRows[roomIndex].createdAt! < message.createdAt))) {
        merged.push(roomRows[roomIndex++]);
      }
      merged.push(message);
    }
    return [...merged, ...roomRows.slice(roomIndex)];
  }, [seatRoomWorkAgentId, seatRoomWork, visibleMessages]);
  // AL: the answered or closed approval cards of this conversation (and of a group room's member sessions): one quiet line each where the card stood.
  const approvalRoomChildren = useRoomChildren(activeThreadChatId ?? "", Boolean(activeTaskforce && activeThreadChatId));
  const settledApprovals = useSettledApprovals(activeThreadChatId ? [activeThreadChatId, ...approvalRoomChildren] : []);
  // AK: the files each finished run made or changed, under that run's last answer (the run's own answer ids; typed write / edit calls only).
  const turnFileLedger = useMemo(() => {
    const byAnswer = new Map<string, TurnFile[]>();
    for (const run of threadRuns) {
      const last = run.answerMessageIds?.at(-1);
      if (!last || !["completed", "failed", "cancelled", "interrupted"].includes(run.status)) continue;
      const files = turnFilesOfActivity([run.state], appLocale === "ko" ? "ko" : "en", workspacePath);
      if (files.length) byAnswer.set(last, [...(byAnswer.get(last) ?? []), ...files]);
    }
    // A path an earlier answer wrote reads "Edited" in a later one (lib/turn-files.ts settleTurnFileOps); the panel's Outputs list names the same files.
    const entries = [...byAnswer.entries()];
    const settled = settleTurnFileOps(entries.map(([, files]) => files));
    const settledByAnswer = new Map<string, TurnFile[]>(entries.map(([id], index) => [id, settled[index]]));
    return { byAnswer: settledByAnswer, chat: distinctTurnFiles(settled) };
  }, [threadRuns, appLocale, workspacePath]);
  const turnFilesByAnswer = turnFileLedger.byAnswer;
  /*
   * The list this window draws: the transcript model's send rules over its rows (lib/chat-transcript-model.ts). One send is one bubble under its intent id
   * (the optimistic copy goes the moment a stored row carries the id) and Main's state of a send that is not delivered yet rides on it as a line under the bubble.
   */
  const threadOwnerInputs = useOwnerInputs(activeThreadChatId);
  const seatThreadMessages = useMemo(() => applySendRules(seatThreadMessagesBase, {
    optimisticIntentOf: (row) => (!row.durableMessageId && row.clientIntentId ? row.clientIntentId : /^(?:followup|first-send):/.test(row.id) ? row.id.replace(/^[^:]+:/, "") : null),
    ownerInputs: threadOwnerInputs,
  }), [seatThreadMessagesBase, threadOwnerInputs]);
  // The stored "request closed" notice says what the line says: the line replaces it here.
  const approvalClosedIds = useMemo(() => approvalClosedRowIds(settledApprovals), [settledApprovals]);
  // A line sits after a message the thread really draws (a folded housekeeping row or an empty one cannot hold it).
  const approvalSlots = useMemo(() => placeApprovalRecords(seatThreadMessages.filter((message) => {
    const sourceId = message.continuationSourceId ?? message.id;
    if (housekeepingMessageIds.has(sourceId) || settledFailureLineIds.has(sourceId) || approvalClosedIds.has(sourceId)) return false;
    return Boolean(visibleOneMessageText(message).trim()) || (message.images?.length ?? 0) > 0 || (message.files?.length ?? 0) > 0;
  }), settledApprovals), [seatThreadMessages, settledApprovals, approvalClosedIds, housekeepingMessageIds, settledFailureLineIds]);
  useEffect(() => {
    const agentId = activeSeatMemberAgentId;
    const api = ipc();
    if (!agentId || !api?.oneOrg?.suggestions) return;
    if (seatSuggestionRead?.agentId === agentId) return;
    let cancelled = false;
    void api.oneOrg.suggestions({ installedAgentId: agentId })
      .then((items) => { if (!cancelled) setSeatSuggestionRead({ agentId, items: Array.isArray(items) ? items : [] }); })
      .catch(() => { if (!cancelled) setSeatSuggestionRead({ agentId, items: [] }); });
    return () => { cancelled = true; };
  }, [activeSeatMemberAgentId, seatSuggestionRead?.agentId]);

  useEffect(() => {
    const api = ipc();
    if (!api || !activeThreadChatId) return;
    let cancelled = false;
    void api.workspace.get(activeThreadChatId).then((path) => {
      if (cancelled) return;
      setWorkspacePath(path);
      // A durable Main-owned path is sufficient for execution. A renderer grant
      // exists only for a newly picked folder and is never reconstructed from text.
      setWorkspaceGrant(null);
    }).catch(() => {
      if (!cancelled) setWorkspacePath(null);
    });
    return () => { cancelled = true; };
  }, [activeThreadChatId]);
  /*
   * Owner: a held follow-up showed as a card of jargon ("재시작 뒤 외부 효과가 불확실해 보류했습니다 … 새 지시로
   * 결정하세요") with no button to send or drop it. Main holds an owner-written direction whose delivery a restart made
   * uncertain and never replays it. The owner's own text goes back into the composer once, like Stop does, and the
   * owner sends or deletes it. No notice.
   */
  useEffect(() => {
    const chatId = activeThreadChatId;
    if (!chatId) return;
    const held = [...heldFollowupRecovery, ...(receipt?.steeringRecovery ?? [])].filter((item) => item.chatId === chatId);
    const fresh = takeUnreturnedHeldFollowups(Array.from(new Map(held.map((item) => [item.id, item])).values()));
    if (!fresh.length) return;
    // Main takes each held text back and closes its row in one step (invoke:returnSteeringRecovery), so it is not held
    // forever. A refusal means the row was already decided elsewhere; an older Main or a failed call keeps the text.
    const returnRoute = ipc()?.invoke?.returnSteeringRecovery;
    void Promise.all(fresh.map(async (item) => {
      if (!returnRoute) return item.promptText;
      try {
        const result = await returnRoute(item.id, item.chatId);
        return result.status === "refused" ? null : result.promptText;
      } catch {
        return item.promptText;
      }
    })).then((texts) => {
      const returned = texts.map((text) => text?.trim() ?? "").filter(Boolean);
      if (!returned.length) return;
      const merge = (current: string) => [current, ...returned.filter((text) => !current.includes(text))].filter(Boolean).join("\n");
      if (activeThreadChatIdRef.current === chatId) setComposer(merge);
      else writeOneComposerDraft(`chat:${chatId}`, { composer: merge(readOneComposerDraft(`chat:${chatId}`).composer) });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeThreadChatId, heldFollowupRecovery, receipt?.steeringRecovery]);
  const runtimeArtifacts = activity.artifacts;
  // The route can move before its projection arrives. Hide the old panel in
  // that first commit, including its native guest, without changing run ownership.
  const outputRailChatId = selectedTaskId
    ? (selected?.taskId === selectedTaskId ? selected.chatId : null)
    : selectedConversationId
      ? (conversation?.id === selectedConversationId ? conversation.id : null)
      : null;
  const outputStateIsCurrent = Boolean(outputRailChatId && outputThreadChatId === outputRailChatId);
  const outputRailVisible = outputStateIsCurrent && contextRailOpen;
  // The panel reports when it is open but has nothing to show; the layout then keeps the full chat width.
  const [outputRailEmpty, setOutputRailEmpty] = useState(false);
  // Counts deliberate opens from the toolbar toggle; an empty rail answers with its activity view (TaskSidePanel).
  const [outputRailOpenRequest, setOutputRailOpenRequest] = useState(0);
  const outputRailTakesSpace = outputRailVisible && !outputRailEmpty;
  // What earlier runs of this conversation saved, under the newest run's list (the run the Activity speaks for). Read only
  // while the rail is open; the split pane draws the same section through the same hook.
  const earlierOutputs = useEarlierOutputs({
    chatId: outputRailChatId,
    newestRunId: outputStateIsCurrent ? activityStateRunId : null,
    newestItems: runtimeArtifacts,
    enabled: outputRailVisible,
  });
  // The open bit is persisted for convenience, but it is not conversation
  // state. Reset it at each thread boundary so an empty mobile conversation
  // cannot inherit an open, full-screen output rail from the previous thread.
  const outputRailScopeRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    // A same-chat Conversation -> Task handoff may briefly have no projection.
    // Hide during that interval, but preserve the person's panel choice.
    if (!outputRailChatId && (selectedTaskId || selectedConversationId)) return;
    if (outputRailScopeRef.current === outputRailChatId) return;
    outputRailScopeRef.current = outputRailChatId;
    setContextRailOpen(false);
  }, [outputRailChatId, selectedTaskId, selectedConversationId, setContextRailOpen]);

  const latestRuntimeArtifact = runtimeArtifacts.at(-1) ?? null;
  useEffect(() => {
    const bridge = typeof window === "undefined" ? null : window.agentlas;
    const chatId = activeThreadChatId;
    const surfaceId = surface?.manifestId;
    if (!bridge?.appFactory || !chatId || !surfaceId || !outputRailVisible) {
      setOneLiveAppPreview(null);
      return;
    }

    let disposed = false;
    let refreshing = false;
    const startedPreviewAppIds = new Set<string>();
    const viewLeaseId = crypto.randomUUID();
    const refresh = async () => {
      if (disposed || refreshing) return;
      refreshing = true;
      try {
        // Read the raw Main bridge instead of ipc's 15-second cache. A newly
        // scaffolded app must appear in the One rail while the user is still
        // watching the same conversation.
        const apps = await bridge.appFactory.listApps(chatId);
        const app = apps.find((candidate) => (
          candidate.surfaceId === surfaceId && candidate.status !== "archived"
        ));
        if (!app) {
          if (!disposed) setOneLiveAppPreview(null);
          return;
        }
        if (disposed) return;
        startedPreviewAppIds.add(app.id);
        const preview = await bridge.appFactory.startLivePreview({ appId: app.id, viewLeaseId });
        if (disposed) {
          void bridge.appFactory.releaseLivePreview({ appId: app.id, viewLeaseId }).catch(() => undefined);
          return;
        }
        if (!preview.ok || !preview.url) {
          // Keep a currently reachable view during a transient registry or
          // filesystem read failure; clear only when the app identity changed.
          setOneLiveAppPreview((current) => current?.appId === app.id ? current : null);
          return;
        }
        const previewUrl = preview.url;
        setOneLiveAppPreview((current) => (
          current?.appId === app.id
            && current.url === previewUrl
            && current.title === app.appName
            && current.runtime === preview.runtime
            ? current
            : {
              appId: app.id,
              title: app.appName,
              url: previewUrl,
              runtime: preview.runtime,
            }
        ));
      } catch {
        // A polling tick is advisory. NativeLiveWebView owns the visible
        // failure state, so a temporary registry read must not blank the rail.
      } finally {
        refreshing = false;
      }
    };

    void refresh();
    // 창이 숨어 있으면 미리보기 목록을 갱신할 이유가 없다(다른 폴러와 같은 절전 규칙).
    const timer = window.setInterval(() => { if (document.visibilityState !== "hidden") void refresh(); }, busy ? 1_200 : 3_000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      for (const appId of startedPreviewAppIds) {
        void bridge.appFactory.releaseLivePreview({ appId, viewLeaseId }).catch(() => undefined);
      }
    };
  }, [activeThreadChatId, busy, outputRailVisible, surface?.manifestId]);

  // 산출물 목록은 실행 이벤트마다 자란다. 콜백이 그것에 매이면 모든 말풍선의 Markdown memo 가
  // 이벤트마다 깨진다( X Marketing 스크롤 끊김) — 누를 때 최신 값을 읽는다.
  const runtimeArtifactsRef = useRef(runtimeArtifacts);
  runtimeArtifactsRef.current = runtimeArtifacts;
  const openOneLinkedFile = useCallback((file: LinkedFileArtifact) => {
    if (!activeThreadChatId) return;
    requestReadableContextRailWidth();
    const normalized = (file.path || file.paths?.[0] || file.href || file.name).replace(/\\/g, "/").toLowerCase();
    const matched = runtimeArtifactsRef.current.find((artifact) => {
      const label = artifact.label.replace(/\\/g, "/").toLowerCase();
      return label === file.name.toLowerCase()
        || normalized.endsWith(`/${label}`)
        || normalized === label;
    });
    if (matched) {
      requestOneArtifactOpen({ binding: matched.binding, label: matched.label });
      return;
    }
    // Keep an unbound link in the renderer. A future owner can adopt it into
    // the same Outputs rail; no OS-level open fallback is permitted.
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("agentlas:in-app-linked-file", { detail: { ...file, chatId: activeThreadChatId } }));
    }
  }, [activeThreadChatId, requestReadableContextRailWidth]);
  const openOneChatFile = useCallback(async (file: ChatFileItem) => {
    setContextRailOpen(true);
    requestReadableContextRailWidth();
    const needsText = file.kind === "file"
      && ["markdown", "json", "text", "browser"].includes(file.viewer.viewerKind)
      && Boolean(file.fileUrl)
      && !file.viewer.content;
    if (!needsText) {
      requestChatFileOpen(file);
      return;
    }
    try {
      const response = await fetch(file.fileUrl!);
      if (!response.ok) throw new Error(`attachment read failed: ${response.status}`);
      requestChatFileOpen({
        ...file,
        viewer: { ...file.viewer, content: await response.text(), available: true, reason: undefined },
      });
    } catch {
      requestChatFileOpen({ ...file, viewer: { ...file.viewer, available: false } });
    }
  }, [requestReadableContextRailWidth, setContextRailOpen]);
  const oneOutputKind: OutputPresentationKind = useMemo(() => {
    if (oneLiveAppPreview) return "web";
    const surfaceKind = outputPresentationKindForManifest(surface);
    if (surfaceKind !== "standard") return surfaceKind;
    return outputPresentationKindForName(latestRuntimeArtifact?.label);
  }, [latestRuntimeArtifact?.label, oneLiveAppPreview, surface]);
  const terminalReceiptKey = receipt && receipt.status !== "running"
    ? `${receipt.runId}:${receipt.status}`
    : null;
  useEffect(() => {
    const api = ipc();
    if (!api) { setActiveThreadChat(conversation); return; }
    let cancelled = false;
    const readGeneration = ++oneRuntimeReadGenerationRef.current;
    const isCurrent = () => !cancelled && oneRuntimeReadGenerationRef.current === readGeneration
      && activeThreadChatIdRef.current === activeThreadChatId && goalControlViewKeyRef.current === goalControlViewKey;
    // The chip belongs to the open room. Opening another room must not keep
    // showing the previous room's model while this room's pin is being read.
    if (oneRuntimeOwnerChatIdRef.current !== activeThreadChatId) {
      oneRuntimeOwnerChatIdRef.current = activeThreadChatId;
      setOneRuntime(null);
      setOneRuntimePinned(false);
    }
    // 대화 조회는 런타임 탐지(느릴 수 있다)를 기다리지 않는다 — 머리말·담당 판정이 이 값을 쓴다.
    const chatRead = activeThreadChatId
      ? readChatForRuntime(api.chats, activeThreadChatId, isCurrent)
      : Promise.resolve(null);
    let detectionFailed = false;
    let chatObserved = false;
    void chatRead.then((chat) => {
      if (!isCurrent()) return;
      chatObserved = true;
      setActiveThreadChat(chat);
      if (activeThreadChatId && !chat) {
        setOneRuntime(null);
        setOneRuntimePinned(false);
      } else if (chat) {
        // A slow detector must not leave this room showing its previous pin.
        // Only an exact saved pin can be projected from the earlier inventory.
        const selection = chat.runtimeSelection ?? null;
        setOneRuntime(selection && !detectionFailed ? chipRuntimeFor(oneRuntimeInventoryRef.current, selection) : null);
        setOneRuntimePinned(Boolean(selection));
      }
    });
    void Promise.all([
      api.runtime.detect(),
      chatRead,
      readOrchestratorPoolPick(api),
    ]).then(([runtimes, chat, poolPick]) => {
      if (!isCurrent()) return;
      if (activeThreadChatId && !chat) {
        // The room's pin is unknown, not an explicit choice of the default.
        setOneRuntime(null);
        setOneRuntimePinned(false);
        setOneRuntimeInventory(runtimes);
        return;
      }
      // An open room shows its own durable pin; an unpinned room shows the
      // default orchestrator runtime, never another room's last choice. The
      // current role setting initializes a room that does not exist yet.
      const selection = chat?.runtimeSelection ?? null;
      setOneRuntime(chipRuntimeFor(runtimes, selection ?? poolPick));
      setOneRuntimePinned(Boolean(selection));
      setOneRuntimeInventory(runtimes);
    }).catch(() => {
      if (isCurrent()) {
        detectionFailed = true;
        // A failed inventory probe does not invalidate an independently read chat.
        if (!chatObserved) setActiveThreadChat(null);
        setOneRuntime(null);
        setOneRuntimePinned(false);
        setOneRuntimeInventory([]);
      }
    });
    return () => { cancelled = true; };
  }, [activeThreadChatId, conversation, goalControlViewKey, oneRuntimePreferenceRevision]);

  useEffect(() => {
    const api = ipc();
    if (!api || oneRuntimeInventory.length === 0) {
      setOneModelOptions([]);
      return;
    }
    let cancelled = false;
    void Promise.all(oneRuntimeInventory.map(async (runtime) => {
      const models = await api.runtime.listModels({
        kind: runtime.kind,
        backend: runtime.backend,
        availableModels: runtime.availableModels,
      });
      const provider = runtime.kind === "claude-code" ? "Claude"
        : runtime.kind === "codex" ? "Codex"
          : runtime.kind === "antigravity" ? "Antigravity"
            : runtime.kind === "grok" ? "Grok"
              : runtime.kind === "kimi" ? "Kimi"
                : runtime.label ?? (runtime.backend || runtime.kind);
      return models.map((model) => ({
        ...model,
        runtime,
        tag: model.tag ?? provider,
        // 벤더 로고. 모르는 벤더면 null 이고 화면이 기본 아이콘을 그린다.
        logo: llmLogoSrc({ model: model.id, backend: runtime.backend, kind: runtime.kind }),
      }));
    })).then((groups) => {
      if (!cancelled) setOneModelOptions(groups.flat());
    }).catch(() => {
      if (!cancelled) setOneModelOptions([]);
    });
    return () => { cancelled = true; };
  }, [oneRuntimeInventory]);

  useEffect(() => {
    if (!composerMenu) return;
    /*
     * ★닫으면 초점이 body 로 떨어졌다 (대화상자 실측: 모델·추론 강도·권한 3개).
     *   작성창 바로 위의 메뉴라 닫은 뒤엔 원래 있던 자리로 돌아가야 한다 —
     *   안 그러면 키보드로는 문서 맨 위부터 다시 Tab 해야 한다.
     */
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    let focusLeft = false;
    const dismiss = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("[data-one-composer-popover], [data-one-composer-trigger]")) return;
      setComposerMenu(null);
    };
    // Tab out of the menu closes it, and the focus stays where Tab put it.
    const leave = (event: FocusEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("[data-one-composer-popover], [data-one-composer-trigger]")) return;
      focusLeft = true;
      setComposerMenu(null);
    };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setComposerMenu(null);
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", leave, true);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", leave, true);
      document.removeEventListener("keydown", escape);
      if (!focusLeft && opener && opener.isConnected && !opener.contains(document.activeElement)) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [composerMenu]);
  useEffect(() => {
    // Switching threads drops the strip — unless this navigation is the fresh
    // submit landing on the chat it just created, whose steers are already
    // queued in Main behind the run that is starting.
    setQueuedSteers((current) => current.some((item) => item.chatId !== activeThreadChatId)
      ? current.filter((item) => item.chatId === activeThreadChatId)
      : current);
    setStagedSteerState(null);
  }, [activeThreadChatId, composerDraftKey]);
  const resolveComposerScopeValue = useCallback((nextKey: string, previousKey: string, inProgress: string) => {
    const restored = readOneComposerDraft(nextKey);
    // A fresh submit navigates from "new" to the chat it created while the
    // user may already be typing the next instruction into the same box.
    // Restoring that chat's (empty) draft erased what they typed (measured
    //: text sent during "준비하는 중" vanished without a trace).
    // Carry in-progress text over instead of replacing it with nothing.
    const pendingCarry = pendingNewChatDraftCarryRef.current;
    const freshSubmitLanding = previousKey === "new"
      && Boolean(pendingCarry)
      && nextKey === `chat:${pendingCarry?.chatId}`
      && pendingCarry?.navigationEpoch === navigationEpochRef.current;
    if (previousKey === "new") pendingNewChatDraftCarryRef.current = null;
    if (freshSubmitLanding && restored.composer.trim() === "" && inProgress.trim() !== "") {
      writeOneComposerDraft(nextKey, { composer: inProgress });
      // The in-progress text now belongs to the exact chat that was just
      // created. Leaving the same text under `new` makes the next explicit New
      // action resurrect it as an unrelated draft.
      writeOneComposerDraft("new", { composer: "", stagedSteer: null });
      return inProgress;
    }
    return restored.composer;
  }, []);
  // Main starts a queued steer only after the active model turn settles. Attach
  // to that replacement run immediately so the user never has to leave and
  // reopen One to see continued progress.
  useEffect(() => {
    const api = ipc();
    const events = ipcEvents();
    const chatId = activeThreadChatId;
    if (!api || !events || !chatId) return;
    let idleCheck: ReturnType<typeof setTimeout> | null = null;
    let handoffRetry: ReturnType<typeof setTimeout> | null = null;
    const withdrawQueuedNotice = () => {
      const queuedNotice = steerQueuedNoticeRef.current;
      if (!queuedNotice) return;
      steerQueuedNoticeRef.current = null;
      setActionNotice((current) => current === queuedNotice ? null : current);
    };
    let followRetry: ReturnType<typeof setTimeout> | null = null;
    const attachToActiveRun = (attempt = 0) => {
      void api.invoke.attach(chatId).then(async (attachment) => {
        if (!attachment || runIdRef.current || runChatIdRef.current !== chatId) return;
        if (settledRunIdsRef.current.has(attachment.runId)) {
          // Settlement has an exact terminal receipt/event. A delayed attach
          // cannot turn that same immutable invocation back into a live run.
          if (attempt < 25) {
            if (followRetry) clearTimeout(followRetry);
            followRetry = setTimeout(() => { followRetry = null; followActive(attempt + 1); }, 400);
          }
          return;
        }
        runIdRef.current = attachment.runId;
        activityRunIdRef.current = attachment.runId;
        activityEventRunIdRef.current = null;
        setActivityStateRunId(null);
        runTaskIdRef.current = selected?.taskId ?? null;
        setBusy(true);
        setActivity(initialOneActivityState());
        setRunStartedAt(attachment.startedAt ? Date.parse(attachment.startedAt) : Date.now());
        // The queued instruction is now the model's turn: it leaves the queue
        // strip and enters the conversation as the prompt of this run.
        setQueuedSteers((current) => {
          const index = current.findIndex((item) => item.chatId === chatId);
          if (index < 0) return current;
          const started = current[index];
          if (activeThreadChatIdRef.current === chatId) {
            setMessages((messages) => messages.some((message) => message.id === started.id)
              ? messages
              : [
                ...messages.filter((message) => message.id !== "one-live-response"),
                { id: started.id, role: "user" as const, text: started.text, createdAt: attachment.startedAt ?? new Date().toISOString() },
              ]);
          }
          return [...current.slice(0, index), ...current.slice(index + 1)];
        });
        withdrawQueuedNotice();
        subscribeRun(attachment.runId);
        if (typeof api.invoke.replay !== "function") for (const event of attachment.events) consumeRunEventRef.current(event, attachment.runId);
      }).catch(() => undefined);
    };
    const followActive = (attempt = 0) => {
      if (runIdRef.current || runChatIdRef.current !== chatId) return;
      void api.invoke.activeChats().then((active) => {
        if (runIdRef.current || runChatIdRef.current !== chatId) return;
        if (active.includes(chatId)) attachToActiveRun(attempt);
      }).catch(() => undefined);
    };
    followActiveRunRef.current = (settledChatId: string) => { if (settledChatId === chatId) followActive(0); };
    const unsubscribe = events.onActiveChats((chatIds) => {
      // An uncertain parent becoming active can now accept its saved follow-ups.
      // The per-chat coordinator coalesces these broadcasts with explicit retries.
      void reconcileUncertainPreflightSteer(chatId, api);
      if (idleCheck) { clearTimeout(idleCheck); idleCheck = null; }
      if (handoffRetry) { clearTimeout(handoffRetry); handoffRetry = null; }
      if (!chatIds.includes(chatId)) {
        /*
         * ★ 실시간이 안 왔는데 서버는 끝났다고 한다 ( 프로덕션 실측).
         *
         * 웹은 실행마다 새 실시간 연결을 연다. 그 연결이 안 열리면 답이 만들어지고
         * 크레딧까지 나갔는데도 **화면에는 아무것도 안 온다** — 새로고침해야만 보였다.
         * 데스크탑 앱은 항상 연결된 통로를 써서 이 일이 없다.
         *
         * 실시간을 고치는 것과 별개로, **답을 놓치는 길은 막아 둔다.** 서버가 그 대화에
         * 도는 실행이 없다고 하면, 우리가 기다리던 실행은 이미 끝난 것이다. 그때 평소
         * 완료 때와 같은 경로로 대화를 다시 받아 온다.
         *
         * 곧바로 하지 않고 잠깐 기다리는 이유: 진짜 완료 신호가 오는 중일 수 있다.
         * 그 사이에 도착하면 이 자리는 아무것도 하지 않는다.
         */
        if (runIdRef.current) {
          const missedRunId = runIdRef.current;
          const missedTaskId = runTaskIdRef.current;
          idleCheck = setTimeout(async () => {
            idleCheck = null;
            if (runIdRef.current !== missedRunId || runChatIdRef.current !== chatId) return;
            // Still being admitted: it has not started, let alone finished.
            if (admittingRunIdsRef.current.has(missedRunId)) return;
            const terminal = await api.invoke.receipt(missedRunId).catch(() => null);
            // A group room's run ends in a member's child session of it: its receipt names the child (oneRunReceiptIsTerminalForThread).
            const ended = await oneRunReceiptIsTerminalForThread(api, terminal, missedRunId, chatId);
            if (!ended
              || runIdRef.current !== missedRunId || runChatIdRef.current !== chatId
              || admittingRunIdsRef.current.has(missedRunId)) return;
            if (cancelNoticeRunIdRef.current === missedRunId) {
              const notice = cancelNoticeTextRef.current;
              cancelNoticeRunIdRef.current = null;
              cancelNoticeTextRef.current = null;
              setActionNotice((current) => current === notice ? null : current);
            }
            streamFrameRef.current?.flush();
            runIdRef.current = null;
            setBusy(false);
            unsubscribeRunRef.current?.();
            unsubscribeRunRef.current = null;
            void settleRun(chatId, missedTaskId, missedRunId);
          }, 2_000);
          return;
        }

        // The chat went idle. Main starts a queued direction a microtask after
        // settlement, so a queue that is still shown once the chat has been
        // idle for a moment has no run behind it (stop cleared it, or the
        // start failed) — drop it rather than show a "next" that never comes.
        if (!runIdRef.current) {
          idleCheck = setTimeout(() => {
            idleCheck = null;
            if (runIdRef.current || runChatIdRef.current !== chatId) return;
            void api.invoke.activeChats().then((active) => {
              if (active.includes(chatId) || runIdRef.current) return;
              // A queued direction whose run this screen never attached to (see
              // the hand-off retry below) may already have answered. Its answer
              // lives in the durable transcript: read it rather than leaving the
              // conversation ending on the instruction (QA).
              const unattachedQueue = queuedSteersRef.current.some((item) => item.chatId === chatId);
              setQueuedSteers((current) => current.filter((item) => item.chatId !== chatId));
              if (unattachedQueue) withdrawQueuedNotice();
              if (unattachedQueue && runChatIdRef.current === chatId) {
                void settleOrderedRunRef.current(chatId, runTaskIdRef.current, null).catch(() => undefined);
              }
            }).catch(() => undefined);
          }, 1_500);
        }
        return;
      }
      if (runIdRef.current) {
        /*
         * ★ An interrupting direction starts its run while the interrupted run
         * still owns this screen (QA: "새 지시를 저장했습니다" stayed up,
         * the answer landed in the transcript at +14s and never appeared). The
         * chat never goes idle between the two runs, so this broadcast is the
         * only one until the new run ends — returning here lost the hand-off.
         * Wait for the old run's projection to clear, then attach to whatever
         * Main is running now.
         */
        if (queuedSteersRef.current.length === 0) return;
        const waitingOn = runIdRef.current;
        let tries = 0;
        const retry = () => {
          handoffRetry = null;
          if (runChatIdRef.current !== chatId) return;
          if (runIdRef.current === waitingOn && tries < 75) {
            tries += 1;
            handoffRetry = setTimeout(retry, 400);
            return;
          }
          if (runIdRef.current) return;
          void api.invoke.activeChats().then((active) => {
            if (runIdRef.current || runChatIdRef.current !== chatId) return;
            if (active.includes(chatId)) attachToActiveRun();
            else if (queuedSteersRef.current.some((item) => item.chatId === chatId)) {
              setQueuedSteers((current) => current.filter((item) => item.chatId !== chatId));
              withdrawQueuedNotice();
              void settleOrderedRunRef.current(chatId, runTaskIdRef.current, null).catch(() => undefined);
            }
          }).catch(() => undefined);
        };
        handoffRetry = setTimeout(retry, 400);
        return;
      }
      attachToActiveRun();
    });
    return () => {
      if (idleCheck) clearTimeout(idleCheck);
      if (handoffRetry) clearTimeout(handoffRetry);
      if (followRetry) clearTimeout(followRetry);
      followActiveRunRef.current = () => undefined;
      unsubscribe();
    };
  }, [activeThreadChatId, appLocale, reconcileUncertainPreflightSteer, selected?.taskId, subscribeRun]);

  // The event channel is the fast path, but a renderer reload can miss both a
  // terminal event and the following active-chat broadcast. Main remains the
  // execution authority, so reconcile this projection while it says busy
  // rather than leaving an already-settled run looking alive forever.
  useEffect(() => {
    if (!busy) return;
    const api = ipc();
    const chatId = runChatIdRef.current;
    const expectedRunId = runIdRef.current;
    if (!api || !chatId || !expectedRunId) return;
    let cancelled = false;
    const reconcile = async () => {
      if (cancelled || (typeof document !== "undefined" && document.hidden)) return;
      try {
        if (admittingRunIdsRef.current.has(expectedRunId)) return;
        const activeChatIds = await api.invoke.activeChats();
        if (
          cancelled
          || runIdRef.current !== expectedRunId
          || activeChatIds.includes(chatId)
          || admittingRunIdsRef.current.has(expectedRunId)
        ) return;
        const terminal = await api.invoke.receipt(expectedRunId).catch(() => null);
        // A group room's run ends in a member's child session of it: its receipt names the child (oneRunReceiptIsTerminalForThread).
        const ended = await oneRunReceiptIsTerminalForThread(api, terminal, expectedRunId, chatId);
        if (cancelled || !ended
          || runIdRef.current !== expectedRunId || runChatIdRef.current !== chatId
          || admittingRunIdsRef.current.has(expectedRunId)) return;
        // Only an exact terminal receipt settles this renderer projection.
        // Missing or unreadable evidence retains custody and the subscription.
        streamFrameRef.current?.flush();
        runIdRef.current = null;
        streamTextRef.current = "";
        unsubscribeRunRef.current?.();
        unsubscribeRunRef.current = null;
        setBusy(false);
        setKeyRequestSheet(null);
        if (cancelNoticeRunIdRef.current === expectedRunId) {
          const notice = cancelNoticeTextRef.current;
          cancelNoticeRunIdRef.current = null;
          cancelNoticeTextRef.current = null;
          setActionNotice((current) => current === notice ? null : current);
        }
        void settleRun(chatId, runTaskIdRef.current, expectedRunId);
      } catch {
        // This is a recovery safety net. Preserve the visible run and retry on
        // the next tick when Main is temporarily unavailable.
      }
    };
    const first = window.setTimeout(reconcile, 700);
    // The run's end reaches this projection as a store signal of its conversation (the receipt row, the answer); one safety net, not every 5 s.
    const stopWatching = watchChat(chatId, () => { void reconcile(); });
    // The timers above skip a hidden window; the moment it shows again is the signal to read once, not the next tick.
    const onVisible = () => { if (!document.hidden) void reconcile(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearTimeout(first);
      stopWatching();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [busy, settleRun]);

  useEffect(() => {
    let cancelled = false;
    const api = ipc();
    if (!api || !activeThreadChatId) {
      setTeamPreflight(null);
      setPendingTeamPrompt(null);
      return;
    }
    void api.oneTeamPreflight.getForChat(activeThreadChatId)
      .then(async (proposal) => {
        if (cancelled) return;
        const teamAttachments = proposal
          ? await api.oneAttachments.forTeam(proposal.proposalId).catch(() => null)
          : null;
        if (cancelled) return;
        const history = proposal ? await readOneShellHistory(api, activeThreadChatId).catch(() => null) : null;
        let originalPrompt: string | null = null;
        if (proposal && history) for (const entry of [...history].reverse()) {
          if (entry.role === "user" && entry.text.trim()
            && `sha256:${await onePreflightTextDigest(entry.text)}` === proposal.binding.promptDigest) {
            originalPrompt = entry.text;
            break;
          }
        }
        if (cancelled || activeThreadChatIdRef.current !== activeThreadChatId) return;
        setTeamPreflight(proposal);
        setPendingTeamPrompt((current) => (
          proposal && current?.proposalId === proposal.proposalId
            ? current
            : proposal && originalPrompt
              ? {
                  proposalId: proposal.proposalId,
                  text: originalPrompt,
                  attachments: teamAttachments,
                  recurrence: null,
                  overrides: {},
                  taskForceTargets: [],
                }
              : null
        ));
        if (originalPrompt && history) {
          const durable = toUiMessages(history);
          setMessages(current => activeThreadChatIdRef.current === activeThreadChatId
            ? mergeOneShellHistory(current, durable) : current);
        }
      })
      .catch((cause) => {
        if (!cancelled) {
          setTeamPreflight(null);
          setPendingTeamPrompt(null);
          setError(null);
          requestOneOperationalRecovery("one-team-preflight-load", cause);
        }
      });
    return () => { cancelled = true; };
  }, [activeThreadChatId, hydratedThreadChatId]);

  const oneMemoryUseOnceTarget = useMemo<OneMemoryUseOnceTarget | null>(() => {
    if (selected?.chatId) {
      return {
        chatId: selected.chatId,
        expectedTaskId: selected.taskId,
        expectedTaskVersion: selected.canonicalVersion,
      };
    }
    if (conversation) {
      return {
        chatId: conversation.id,
        expectedTaskId: null,
        expectedTaskVersion: null,
      };
    }
    return null;
  }, [conversation, selected]);
  const oneMemoryUseOnceTargetKeyValue = oneMemoryUseOnceTarget
    ? oneMemoryUseOnceTargetKey(oneMemoryUseOnceTarget)
    : null;

  useEffect(() => {
    setArmedOneMemoryUseOnce((current) => (
      current && current.targetKey !== oneMemoryUseOnceTargetKeyValue ? null : current
    ));
  }, [oneMemoryUseOnceTargetKeyValue]);

  useEffect(() => {
    if (!armedOneMemoryUseOnce) return;
    const remaining = Date.parse(armedOneMemoryUseOnce.receipt.expiresAt) - Date.now();
    if (remaining <= 0) {
      setArmedOneMemoryUseOnce(null);
      return;
    }
    const timer = window.setTimeout(() => setArmedOneMemoryUseOnce((current) => (
      current?.receipt.receiptId === armedOneMemoryUseOnce.receipt.receiptId ? null : current
    )), remaining);
    return () => window.clearTimeout(timer);
  }, [armedOneMemoryUseOnce]);

  const oneRuntimeSelectionRef = useRef<RuntimeSelection | undefined>(undefined);
  const oneRuntimeSelection = useMemo<RuntimeSelection | undefined>(() => {
    if (shownRestoredRuntimeDraft) return shownRestoredRuntimeDraft.selection ?? undefined;
    if (!confirmedOneRuntime || !oneRuntimePinned) return undefined;
    return selectionForRuntime(confirmedOneRuntime, { role: "orchestrator", inherit: false, includeSource: false });
  }, [confirmedOneRuntime, oneRuntimePinned, shownRestoredRuntimeDraft]);
  oneRuntimeSelectionRef.current = oneRuntimeSelection;

  const applyOneRuntimeSelection = useCallback(async (patch: { model?: string; effort?: string }, runtimeOverride?: RuntimeStatus) => {
    const baseRuntime = runtimeOverride ?? oneRuntime;
    if (!baseRuntime) return;
    // A route can change before its next chat object finishes loading. Keep
    // both the route and the chat that owned this picker invocation.
    const selectionDraftEpoch = selectionDraftEpochRef.current;
    const selectionViewIsCurrent = () => selectionDraftEpochRef.current === selectionDraftEpoch
      && goalControlViewKeyRef.current === goalControlViewKey
      && activeThreadChatIdRef.current === activeThreadChatId;
    if (!selectionViewIsCurrent()) return;
    const nextModel = patch.model !== undefined ? patch.model || null : baseRuntime.model ?? null;
    const requestedEffort = patch.effort !== undefined
      ? patch.effort || null
      : patch.model !== undefined
        ? undefined
        : baseRuntime.effort;
    if (patch.effort !== undefined) {
      try { assertOneExplicitEffort(baseRuntime, nextModel, requestedEffort ?? null); }
      catch {
        setActionNotice(appLocale === "ko" ? "이 모델은 선택한 추론 강도를 지원하지 않습니다." : "This model does not support that effort.");
        return;
      }
    }
    const nextRuntime = withOneRuntimeSelection(baseRuntime, nextModel, requestedEffort);
    const selection: RuntimeSelection = selectionForRuntime(nextRuntime, { role: "orchestrator", inherit: false, includeSource: false });
    const api = ipc();
    let acknowledgedSelection = selection;
    let acknowledgedRuntimeValue = nextRuntime;
    if (activeThreadChatId) {
      if (!api) {
        const notice = appLocale === "ko"
          ? "Desktop에 연결되지 않아 모델 선택을 저장하지 못했습니다. 기존 선택을 유지합니다."
          : "The model selection was not saved because Desktop is unavailable. The previous selection is unchanged.";
        setActionNotice(current => selectionViewIsCurrent() ? notice : current);
        return;
      }
      const intent = beginChatSelection(activeThreadChatId, selection);
      setComposerMenu(null);
      let writeStarted = false;
      let writeAcknowledged = false;
      try {
        // One re-read: a Main busy for a moment is not a reason to refuse the person's choice.
        let goalContext: Awaited<ReturnType<typeof api.chats.getGoalContext>>;
        try { goalContext = await api.chats.getGoalContext(activeThreadChatId); }
        catch { if (!intent.isCurrent()) return; goalContext = await api.chats.getGoalContext(activeThreadChatId); }
        if (!intent.isCurrent()) return;
        // A Goal still being created has no revision yet: there is nothing to hand off to, so the choice is the chat's
        // pin. A Goal that moved on since this read is bound by Main at its current revision (or, if it ended, the pin).
        const goalRevision = goalContext?.lifecycle === "ongoing" ? goalContext.goalRevision : undefined;
        if (goalContext && goalRevision) intent.bindGoalReceiptScope(goalContext.goalId, goalRevision);
        writeStarted = true;
        const goalHandoff = goalContext && goalRevision
          ? await api.chats.requestGoalRuntimeSelection(activeThreadChatId, {
            expectedGoalId: goalContext.goalId,
            expectedGoalRevision: goalRevision,
            selection,
          })
          : null;
        const updated = goalHandoff?.chat ?? await api.chats.setRuntimeSelection(activeThreadChatId, selection);
        const receipt = updated?.runtimeSelection;
        if (
          !updated
          || updated.id !== activeThreadChatId
          || !runtimeSelectionReceiptMatches(selection, receipt)
          || (goalHandoff && goalHandoff.chat.id !== updated.id)
        ) {
          throw new Error("Desktop did not acknowledge the exact chat runtime selection");
        }
        writeAcknowledged = true;
        // "pending"/"claimed": queued for the Goal's next safe episode. "applied": no Goal needed it (it ended meanwhile).
        const queued = goalReceiptIsQueued(goalHandoff);
        if (goalHandoff && !intent.acceptGoalReceipt(goalHandoff)) return;
        if (!intent.isCurrent()) return;
        const confirmation = await intent.confirm(api);
        if (confirmation === "overtaken" && selectionViewIsCurrent()) {
          // A newer choice (the phone, another window) is the saved one now; the chip shows it, nothing is said.
          oneRuntimeReadGenerationRef.current += 1;
          setOneRuntimePreferenceRevision((revision) => revision + 1);
          setGoalHandoffRequestKey((key) => key + 1);
        }
        if (confirmation !== "confirmed") return;
        if (!intent.isCurrent() || !selectionViewIsCurrent()) return;
        const receiptRuntime = oneRuntimeInventory.find((runtime) => runtimeMatchesSelection(runtime, receipt))
          ?? (runtimeMatchesSelection(nextRuntime, receipt) ? nextRuntime : undefined);
        if (!receiptRuntime) throw new Error("Desktop acknowledged an unavailable runtime selection");
        acknowledgedSelection = receipt;
        if (queued && selectionViewIsCurrent()) {
          // A queued Goal change is a pending state, not an alert: the Goal bar
          // shows it as a chip (details on demand) until Main reports applied.
          infoActionNoticeRef.current = null;
          setActionNotice(current => selectionViewIsCurrent() ? null : current);
          setGoalHandoffRequestKey((key) => selectionViewIsCurrent() ? key + 1 : key);
        } else if (!queued && selectionViewIsCurrent()) {
          const selectionNotice = appLocale === "ko"
            ? "이 대화의 다음 새 메시지부터 새 모델을 씁니다. 이 대화에서 만든 자동화도 다음 실행부터 따라갑니다(직접 모델을 지정한 자동화는 그대로)."
            : "This conversation's next new message uses the new model. Automations created in this chat follow from their next run (automations with a model you set yourself stay unchanged).";
          infoActionNoticeRef.current = selectionNotice;
          setActionNotice(current => selectionViewIsCurrent() ? selectionNotice : current);
        }
        // Inventory values may still describe an earlier pick. Preserve the
        // acknowledged default/model/effort rather than rebuilding a new pin.
        acknowledgedRuntimeValue = {
          ...withOneRuntimeSelection(
            { ...receiptRuntime, active: true, longContextEnabled: receipt.kind === "byok"
              ? Boolean(receipt.longContext) : receipt.longContext ?? receiptRuntime.longContextEnabled },
            receipt.model ?? null,
            receipt.effort ?? null,
          ),
          effort: receipt.effort ?? null,
        };
        if (selectionViewIsCurrent()) {
          // A room read started before this acknowledged write is now stale.
          oneRuntimeReadGenerationRef.current += 1;
          setActiveThreadChat(current => selectionViewIsCurrent() ? updated : current);
        }
        const runtimeChanged = !queued
          && !runtimeSelectionReceiptMatches(acknowledgedSelection, oneRuntimeSelection);
        const preparing = preflightSubmissionRef.current;
        if (runtimeChanged && (selectionViewIsCurrent() || preparing?.chatId === activeThreadChatId)) {
          preflightSubmissionGenerationRef.current += 1;
        }
        if (runtimeChanged && preparing?.chatId === activeThreadChatId) {
          // The old submission may no longer attach a follow-up after this
          // model change. Main's runtime pin check also fails closed if this
          // best-effort UI reconciliation is interrupted.
          await api.invoke.preflightSubmissionHold(preparing.submissionId).catch(() => null);
          if (preflightSubmissionRef.current?.submissionId === preparing.submissionId) {
            preflightSubmissionRef.current = null;
          }
          const receipts = await api.invoke.preflightSteers(activeThreadChatId).catch(() => []);
          if (selectionViewIsCurrent()) setPreflightSteerReceipts(current => selectionViewIsCurrent() ? receipts : current);
        }
        if (!intent.isCurrent()) return;
      } catch (cause) {
        if (!intent.isCurrent()) return;
        const code = ipcErrorCode(cause);
        // A newer choice overtook this one (or the chat is gone): the saved selection is the latest, the chip shows it,
        // and nothing is said.
        if (isOvertakenSelectionCode(code)) {
          intent.yieldToSaved();
          if (selectionViewIsCurrent()) {
            oneRuntimeReadGenerationRef.current += 1;
            setOneRuntimePreferenceRevision((revision) => revision + 1);
            setGoalHandoffRequestKey((key) => key + 1);
          }
          return;
        }
        // The only refusals left are causes outside the app (signed out, not installed, credentials unreadable, model not
        // installed); Main raises them before it writes anything, so the saved choice is unchanged and the chip shows it.
        // A lost mutation ACK or a failed confirmation read does not establish a refusal.
        const refusal = !writeAcknowledged ? goalRuntimeRefusalNotice(code, selection, appLocale) : null;
        if (refusal) intent.yieldToSaved(); else intent.markUnknown(cause);
        if (!selectionViewIsCurrent()) return;
        const notice = refusal ?? (appLocale === "ko"
          ? !writeStarted
            ? "이 대화의 상태를 확인하지 못해 모델 변경 요청을 보내지 않았습니다. 연결과 목표 상태를 확인해 주세요. 작성한 글과 첨부는 보관됩니다."
            : "이 대화의 모델 변경 결과를 아직 확인하지 못했습니다. 작성한 글과 첨부는 그대로 보내실 수 있으며, 모델은 다시 선택할 수 있습니다."
          : !writeStarted
            ? "The model change was not requested because this conversation's state could not be checked. Check the connection and Goal state. Your text and attachments are kept."
            : "The result of this conversation's model change is not yet confirmed. You can still send your text and attachments, and you can choose a model again.");
        setActionNotice(current => selectionViewIsCurrent() ? notice : current);
        return;
      } finally {
        intent.finish();
      }
    }
    // The saved pin belongs to its original chat even if navigation happened
    // during IPC. Only its still-open view may update the global picker.
    if (!selectionViewIsCurrent()) return;
    setRestoredRuntimeDraft(current => current?.chatId === activeThreadChatId ? null : current);
    writeStoredOneRuntimeSelection(acknowledgedSelection);
    setComposerMenu(current => selectionViewIsCurrent() ? null : current);
    const acknowledgedRuntime = (current: RuntimeStatus | null) => selectionViewIsCurrent() ? acknowledgedRuntimeValue : current;
    if (activeThreadChatIdRef.current !== activeThreadChatId) return;
    setOneRuntime(acknowledgedRuntime);
    setOneRuntimePinned(current => selectionViewIsCurrent() ? true : current);
  }, [activeThreadChatId, appLocale, busy, goalControlViewKey, oneRuntime, oneRuntimeInventory, oneRuntimeSelection]);

  const restoreUnsentFollowup = useCallback(async (intent: OneFollowupIntent) => {
    // Only this explicit local state proves there has been no Main handoff.
    // Unknown receipt states must stay bound to their existing immutable ID.
    if ((!intent.requiresReprepare && !intent.waitingParentRunId) || intent.chatId !== activeThreadChatIdRef.current
      || busy || teamPreflightBusy || runIdRef.current || composer.trim()) return;
    const selection = intent.request.runtimeSelection;
    const matched = selection ? oneRuntimeInventory.find(runtime => runtimeMatchesSelection(runtime, selection)) : null;
    if (selection && !matched) {
      setActionNotice(appLocale === "ko" ? "보관한 모델을 사용할 수 없어 초안을 복원하지 못했습니다. 글은 로컬에 그대로 있습니다." : "The saved model is unavailable. The text remains saved locally.");
      return;
    }
    try {
      if (!intent.requiresReprepare) {
        const api = ipc();
        if (!api || !intent.waitingParentRunId) return;
        const admission = await api.invoke.admission(intent.waitingParentRunId);
        if (admission.status !== "rejected" || admission.chatId !== intent.chatId
          || admission.runId !== intent.waitingParentRunId
          || await api.invoke.steerReceipt({ chatId: intent.chatId, intentId: intent.intentId })) {
          setActionNotice(appLocale === "ko" ? "이 글은 이미 보내는 중이라 초안으로 가져오지 않았어요." : "This text is already being sent, so it was not moved back to the draft.");
          return;
        }
      }
      if (intent.chatId !== activeThreadChatIdRef.current || runIdRef.current
        || preflightSubmissionRef.current?.chatId === intent.chatId
        || (composerInputRef.current?.value ?? composer).trim()) return;
      // Read the exact local row again, so a stale card cannot delete another draft.
      const saved = readOneFollowupOutbox(window.localStorage, intent.chatId).find(item => item.intentId === intent.intentId);
      if (!saved || JSON.stringify(saved) !== JSON.stringify(intent)) return;
      selectionDraftEpochRef.current += 1;
      invalidateChatSelectionIntent(intent.chatId);
      setRestoredRuntimeDraft({ chatId: intent.chatId, intentId: intent.intentId, selection: selection ?? null });
      setComposer(intent.userPrompt);
      setMessageReply(null); // The frozen prompt already contains its quoted context.
      setTurnAgentIds(intent.agentIds ?? []);
      setTurnOverrides({
        goalControlEpoch: goalControlEpochRef.current,
        ...(intent.request.goalMode ? { goalMode: true } : {}),
        ...(intent.request.planMode ? { planMode: true } : {}),
        ...(intent.request.fastMode ? { fastMode: true } : {}),
        ...(intent.request.sessionRouting ? { sessionRouting: true } : {}),
      });
      if (intent.request.onePermissionMode) setOnePermission(intent.request.onePermissionMode);
      // A previously started room read must not replace the restored draft's model.
      oneRuntimeReadGenerationRef.current += 1;
      setOneRuntimePinned(Boolean(selection));
      if (matched && selection) setOneRuntime(withOneRuntimeSelection({ ...matched, active: true,
        longContextEnabled: selection.longContext ?? matched.longContextEnabled }, selection.model ?? matched.model ?? null,
      selection.effort ?? (selection.model ? undefined : matched.effort)));
      removeOneFollowupIntent(window.localStorage, intent.chatId, intent.intentId);
      setLocalFollowupIntents(readOneFollowupOutbox(window.localStorage, intent.chatId));
      setActionNotice(appLocale === "ko" ? "보관한 글과 팀·실행 선택을 복원했습니다. 확인 후 보내면 새 팀의 실행 준비를 확인합니다." : "Restored the text, team and execution choices. Review and send it to prepare the changed team.");
      void reconcileUncertainPreflightSteer(intent.chatId);
    } catch {
      setActionNotice(appLocale === "ko" ? "초안 복원 중 저장을 확인하지 못했습니다. 글을 유지하고 자동 전송하지 않습니다." : "Draft restoration could not confirm storage. The text is preserved and is not sent automatically.");
    }
  }, [appLocale, busy, composer, oneRuntimeInventory, reconcileUncertainPreflightSteer, setOnePermission, teamPreflightBusy]);

  const submitTextRef = useRef<((text: string, resume?: FirstSendEntry, selectionSettled?: boolean) => Promise<void>) | null>(null);
  // A send pressed while the model pick is still on its way to Main waits for it (a moment) and then sends by itself.
  const selectionSettleWaitRef = useRef<(() => void) | null>(null);
  useEffect(() => { selectionSettleWaitRef.current?.(); selectionSettleWaitRef.current = null; }, [activeThreadChatId]);
  useEffect(() => () => { selectionSettleWaitRef.current?.(); selectionSettleWaitRef.current = null; }, []);
  const resumePausedFollowup = useCallback(async (intent: OneFollowupIntent) => {
    if (intent.followupCustodyVersion === 2) {
      if (activeThreadChatIdRef.current !== intent.chatId) return;
      try {
        if (intent.deliveryObserved) {
          currentTurnBackoffRef.current.delete(intent.intentId);
          deliverCustodiedCurrentTurnFollowup(intent, ipc(), true);
          return;
        }
        if (intent.capturePending) saveOneFollowupIntent(window.localStorage, intent);
        resumeOneFollowupIntent(window.localStorage, intent.chatId, intent.intentId);
        unconfirmedFollowupCapturesRef.current.delete(intent.intentId);
        locallyStoppedFollowupIdsRef.current.delete(intent.intentId);
        terminalFollowupIdsRef.current.delete(intent.intentId);
        currentTurnBackoffRef.current.delete(intent.intentId);
        const resumed = readOneFollowupOutbox(window.localStorage, intent.chatId).find(item => item.intentId === intent.intentId);
        setLocalFollowupIntents(readLocalFollowupIntents(intent.chatId));
        if (resumed) deliverCustodiedCurrentTurnFollowup(resumed, ipc(), true);
      } catch {
        setActionNotice(appLocale === "ko" ? "추가 지시 저장을 확인하지 못했습니다. 같은 원문을 유지했습니다."
          : "The saved follow-up could not be confirmed. The same original is retained.");
      }
      return;
    }
    // "Send again" on a direction for a turn that has since ended cannot reach that turn any more; retrying it only
    // re-paused the card (room "Youtube launch",). The owner asked to send it, so it goes as a new message.
    if (intent.currentTurnRunId && activeThreadChatIdRef.current === intent.chatId) {
      const api = ipc();
      const current = await api?.invoke.currentTurn(intent.chatId).catch(() => undefined);
      if (current !== undefined && current?.runId !== intent.currentTurnRunId) {
        if ((composerHandleRef.current?.getValue() ?? "").trim() || attachmentDraftsRef.current.length || !submitTextRef.current) {
          setActionNotice(appLocale === "ko" ? "작성 중인 글이나 첨부가 있어 보내지 않았습니다. 비운 뒤 다시 보내기를 눌러 주세요." : "There is a draft or attachment in the composer, so nothing was sent. Clear it and press Send again.");
          return;
        }
        try { removeOneFollowupIntent(window.localStorage, intent.chatId, intent.intentId); } catch { return; }
        locallyStoppedFollowupIdsRef.current.delete(intent.intentId);
        setLocalFollowupIntents(readOneFollowupOutbox(window.localStorage, intent.chatId));
        await submitTextRef.current(intent.userPrompt);
        return;
      }
    }
    try {
      resumeOneFollowupIntent(window.localStorage, intent.chatId, intent.intentId);
      locallyStoppedFollowupIdsRef.current.delete(intent.intentId);
      if (activeThreadChatIdRef.current === intent.chatId) setLocalFollowupIntents(readOneFollowupOutbox(window.localStorage, intent.chatId));
      void reconcileUncertainPreflightSteer(intent.chatId);
    } catch {
      setActionNotice(appLocale === "ko" ? "추가 지시 전달 재개를 저장하지 못했습니다. 자동 전달은 계속 중단합니다." : "Delivery resume could not be saved. Automatic delivery remains paused.");
    }
  }, [appLocale, deliverCustodiedCurrentTurnFollowup, reconcileUncertainPreflightSteer]);

  // 실행 타깃 결정: 좌석(설치행)이 call-only Hub 자산이면 로컬 프롬프트 실행이 아니라
  // Hub borrow 경로로 보낸다({source:"hub", slug}) — 로컬 프롬프트가 없으므로 local 타깃은
  // 빈 지시문 실행이 되어 항상 오답이다. 그 외에는 기존과 동일하게 local 타깃.
  const orchestrationTargetForAgentId = useCallback((agentId: string): OrchestrationTarget => {
    const agent = availableAgents.find((item) => item.id === agentId);
    if (agent && isCallOnlyHubAgent(agent)) {
      return { source: "hub", entityKind: agent.kind === "team" ? "team" : "agent", slug: agent.slug };
    }
    return { source: "local", entityKind: "agent", agentId };
  }, [availableAgents]);

  const startRun = useCallback(async (
    chatId: string,
    taskId: string | null,
    taskVersion: number | null,
    text: string,
    taskIntent: "task" | "conversation",
    options?: {
      runId?: string;
      teamRef?: OneTeamPreflightRef;
      attachments?: PreparedOneAttachments | null;
      recurrence?: OneRecurrenceSelectionV1 | null;
      overrides?: OneTurnOverrides;
      taskForceTargets?: OrchestrationTarget[];
      userAlreadyShown?: boolean;
      displayUserMessage?: boolean;
      /** Marks a prompt One authored on the user's behalf. Main records it as a
       *  system turn so the conversation never quotes our wording as theirs. */
      promptOrigin?: "system";
      /** Only unattended recovery, never a user Retry or a decision answer. */
      automaticRecovery?: true;
      /** A continuation inherits the last run's durable effective authority.
       * This prevents an Auto conversation from widening to write merely
       * because answering its question materializes a Task. */
      permissionMode?: OnePermissionMode;
      /** The exact run a system continuation without permissionMode continues
       * (the run automatic recovery judged, the focused failure). Its durable
       * receipt caps the permission; without it the continuation runs read. */
      sourceRunId?: string;
      /** Exact chat pin receipt for a freshly-created conversation. */
      runtimeSelection?: RuntimeSelection;
      /** Main-owned queued directions belong to this immutable submit. */
      preflightSubmissionId?: string;
    },
  ): Promise<OneRunStartOutcome> => {
    const api = ipc();
    const events = ipcEvents();
    const runLocale = normalizedLocale;
    const effectiveRuntimeSelection = options?.runtimeSelection ?? oneRuntimeSelection;
    if (!api || !events) {
      if (uncertainAdmissionRef.current.has(chatId) || readOneUncertainAdmission(chatId)) {
        setActionNotice(runLocale === "ko"
          ? "연결이 돌아오면 이어서 보낼게요."
          : "This follows when the connection returns.");
        return { status: "uncertain" };
      }
      throw new Error(tFor(runLocale, "one.shell.run.desktop_unavailable"));
    }
    let observedAdmissionStatus: "absent" | "pending" | "admitted" | "rejected" | null = null;
    let optimisticUserMessageId: string | null = null;
    const settleRejectedTeamStart = async (candidateRunId: string) => {
      const ref = options?.teamRef;
      if (!ref || ref.reservedRunId !== candidateRunId) return;
      // Revoke only this sealed pending UI, even if its owner navigated away.
      setPendingTeamPrompt(current => current?.proposalId === ref.proposalId ? null : current);
      if (settledRejectedTeamRunIdsRef.current.has(candidateRunId)) return;
      settledRejectedTeamRunIdsRef.current.add(candidateRunId);
      const failed = await api.oneTeamPreflight.failStart(ref).catch(() => null);
      if (failed && activeThreadChatIdRef.current === chatId) setTeamPreflight(current =>
        !current || current.proposalId === ref.proposalId ? failed : current);
    };
    const reconcileAcceptedAdmission = async (candidateRunId: string, rejectionCause?: unknown): Promise<OneRunStartOutcome | null> => {
      let admission = await api.invoke.admission(candidateRunId);
      const observed = await api.invoke.receipt(candidateRunId);
      const exactReceipt = observed?.runId === candidateRunId && observed.chatId === chatId ? observed : null;
      const record = readOneUncertainAdmission(chatId);
      if (absentAdmissionProvesNoStart(admission, record?.runId === candidateRunId ? record : { chatId, runId: candidateRunId })
        && !exactReceipt) {
        // A proven no-start without an admission row takes the same path as a recorded rejection.
        admission = { runId: candidateRunId, chatId, status: "rejected", pendingAt: "", updatedAt: "", rejectionReasonCode: null };
      }
      observedAdmissionStatus = admission.status;
      if (admission.status !== "absent" && admission.chatId !== chatId) return null;
      if (admission.status === "pending" && !exactReceipt) return null;
      if (admission.status === "rejected" && !exactReceipt) {
        await settleRejectedTeamStart(candidateRunId);
        uncertainAdmissionRef.current.delete(chatId);
        clearOneUncertainAdmission(chatId, candidateRunId);
        if (runIdRef.current === candidateRunId) {
          runIdRef.current = null;
          unsubscribeRunRef.current?.();
          unsubscribeRunRef.current = null;
          setBusy(false);
          setLiveRunPrompt((current) => current?.runId === candidateRunId ? null : current);
          setDispatchRunPrompt((current) => current?.runId === candidateRunId ? null : current);
          if (dispatchRunPromptRef.current?.runId === candidateRunId) dispatchRunPromptRef.current = null;
          setMessages((current) => current.filter((message) => message.id !== optimisticUserMessageId && message.id !== "one-live-response"));
        }
        const goalDirection = Boolean(admission.goalId && admission.promptMessageId);
        // A proven no-start can still have a Main-persisted user direction.
        // Replace the optimistic bubble with that exact row, not a second
        // submission. Absence or an unreadable history is not permission to
        // manufacture a message or replay an external effect.
        let directionVisible = false;
        if (goalDirection && admission.promptMessageId) {
          try {
            const history = await readOneShellHistory(api, chatId);
            const durable = toUiMessages(history);
            const exactSavedDirection = durable.some((message) => message.id === admission.promptMessageId && message.role === "user");
            if (exactSavedDirection && activeThreadChatIdRef.current === chatId && !runIdRef.current) {
              directionVisible = true;
              oneTranscriptRevisionRef.current += 1;
              setMessages((current) => activeThreadChatIdRef.current === chatId && !runIdRef.current
                ? mergeOneShellHistory(current.filter((message) => message.id !== optimisticUserMessageId && message.id !== "one-live-response"), durable)
                : current);
              setRejectedGoalDirection({ chatId, goalId: admission.goalId!, messageId: admission.promptMessageId, runId: candidateRunId });
              // A preceding unresolved run is reconciled before this new
              // submit starts. In that case `text` is the *new* draft and
              // must never be cleared on the old run's receipt.
              if (optimisticUserMessageId && !options?.promptOrigin) {
                setComposer((current) => current === text ? "" : current);
              }
            }
          } catch { /* Keep the draft and report the missing read below. */ }
        }
        if (activeThreadChatIdRef.current !== chatId) return { status: "rejected", runId: candidateRunId };
        /*
         * ★ — 이 갈래는 goalAdmissionControlFailure 보다 먼저 돈다. 예전엔 Main 이 모든
         *   사전 거절을 고정 사유(main_start_pre_dispatch_refused)로 적었고 여기서는 일반 문구만
         *   냈다 — 구체 문구(예산 소진·정리 중·앱 종료 중…)가 원리적으로 닿지 않았다. 이제 원장에
         *   실제 코드가 남으니, 그 코드(없으면 방금 받은 오류의 코드)로 구체 문구를 먼저 고른다.
         */
        // A native start ledger row carries only a fixed no-start code (native_ingress_rejected_before_start from the
        // Main issuer, native_ingress_closed_before_prepared from the daemon's closed frontier, native_prepared_* from a
        // closed prepared entry); the thrown error still names the real reason (e.g. invocation_chat_busy). Prefer it
        // when it has specific copy.
        const causeCode = rejectionCause !== undefined ? failureCode(rejectionCause) ?? null : null;
        const recordedCode = admissionRefusalDisplayCode(admission.rejectionReasonCode, causeCode, runLocale === "ko");
        const specific = goalAdmissionControlFailureForCode(recordedCode, runLocale === "ko");
        if (specific) {
          admissionRecoveryFenceRef.current.set(chatId, { runId: candidateRunId, accepted: false, notice: specific.message, rejectedAt: Date.now() });
          setActionNotice(specific.message);
          return { status: "rejected", runId: candidateRunId };
        }
        const codeSuffix = "";
        setActionNotice((runLocale === "ko"
          ? goalDirection
            ? directionVisible
              ? "새 지시는 대화에 기록됐지만 실행되지 않았습니다. Goal 상태를 확인한 뒤 목표 수정 또는 재개를 직접 선택해 주세요. 자동으로 다시 보내지 않습니다."
              : "새 지시는 저장됐지만 대화 기록을 아직 확인하지 못했습니다. 작성창의 글을 다시 보내지 말고 Goal 상태와 기록을 확인해 주세요."
            : "이 메시지는 아직 실행되지 못했어요. 잠시 뒤 같은 내용을 다시 보내 주세요."
          : goalDirection
            ? directionVisible
              ? "Your direction is in the conversation, but did not run. Review the Goal, then choose whether to revise or resume it. Nothing was resent automatically."
              : "Your direction was saved, but its conversation row could not be checked yet. Do not resend the draft; review the Goal and history first."
            : "This message has not run yet. Send the same text again in a moment.") + codeSuffix);
        return { status: "rejected", runId: candidateRunId };
      }
      if (!exactReceipt) {
        if (admission.status !== "admitted") return null;
        if (options?.teamRef?.reservedRunId === candidateRunId) setPendingTeamPrompt(current =>
          current?.proposalId === options.teamRef!.proposalId ? null : current);
        return { status: "reconciled", runId: candidateRunId };
      }
      if (options?.teamRef?.reservedRunId === candidateRunId) setPendingTeamPrompt(current =>
        current?.proposalId === options.teamRef!.proposalId ? null : current);
      uncertainAdmissionRef.current.delete(chatId);
      clearOneUncertainAdmission(chatId, candidateRunId);
      if (activeThreadChatIdRef.current !== chatId) return { status: "reconciled", runId: candidateRunId };
      if (exactReceipt.status === "running" || exactReceipt.status === "cancelling") {
        runIdRef.current = candidateRunId;
        runChatIdRef.current = chatId;
        activityRunIdRef.current = candidateRunId;
        setBusy(true);
        subscribeRun(candidateRunId);
      } else {
        if (runIdRef.current === candidateRunId) runIdRef.current = null;
        setBusy(false);
        setLiveRunPrompt((current) => current?.runId === candidateRunId ? null : current);
        setDispatchRunPrompt((current) => current?.runId === candidateRunId ? null : current);
        if (dispatchRunPromptRef.current?.runId === candidateRunId) dispatchRunPromptRef.current = null;
        setMessages((current) => current.filter((message) => message.id !== "one-live-response" || message.text.trim()));
        void settleOrderedRunRef.current(chatId, taskId, candidateRunId).catch(() => {
          setActionNotice(runLocale === "ko"
            ? "원래 작업은 종료됐지만 기록 화면을 아직 복원하지 못했습니다. 새 요청을 보내지 말고 기록을 확인해 주세요."
            : "The original run ended, but its history could not be restored yet. Check the record before sending anything new.");
        });
      }
      setActionNotice(runLocale === "ko"
        ? "이 요청은 이미 실행된 것을 확인했습니다. 다시 보내지 않고 그 기록을 불러옵니다."
        : "This request had already run. Loading its record instead of sending it again.");
      return { status: "reconciled", runId: candidateRunId };
    };
    const unresolvedRunId = uncertainAdmissionRef.current.get(chatId) ?? readOneUncertainAdmission(chatId)?.runId;
    if (unresolvedRunId) {
      try { const outcome = await reconcileAcceptedAdmission(unresolvedRunId); if (outcome) return outcome; }
      catch { /* Unavailable receipt is not permission for a new run ID. */ }
      setActionNotice(runLocale === "ko"
        ? observedAdmissionStatus === "pending"
          ? "이전 메시지를 처리하는 중이에요. 곧 이어서 보낼게요."
          : "이전 메시지의 상태를 확인하는 중이에요. 연결이 돌아오면 이어서 보낼게요."
        : observedAdmissionStatus === "pending"
          ? "The previous message is still being handled. This one follows right after."
          : "Checking on the previous message. This one follows when the connection returns.");
      return { status: "uncertain", runId: unresolvedRunId };
    }
    if (options?.automaticRecovery && admissionRecoveryFenceRef.current.has(chatId)) return { status: "no-dispatch" };
    if (runIdRef.current && runChatIdRef.current === chatId) {
      if (!options?.promptOrigin) setComposer((current) => current.trim() ? current : text);
      setActionNotice(runLocale === "ko" ? "이 대화는 실행 중입니다. 현재 작업에 지시를 보내거나 중지할 수 있습니다." : "This conversation is running. You can steer or stop the current run.");
      return { status: "no-dispatch" };
    }
    if (options?.teamRef) {
      const sealedRunId = options.teamRef.reservedRunId;
      if (options.runId !== sealedRunId) return { status: "rejected", runId: sealedRunId };
      try {
        const outcome = await reconcileAcceptedAdmission(sealedRunId);
        if (outcome) return outcome;
        if (observedAdmissionStatus !== "absent") return { status: "uncertain", runId: sealedRunId };
      } catch { return { status: "uncertain", runId: sealedRunId }; }
      if (attemptedTeamRunIdsRef.current.has(sealedRunId)) return { status: "no-dispatch", runId: sealedRunId };
      // Burn synchronously before the first await/optimistic paint. A rejection
      // or lost response is observation work, never a second native dispatch.
      attemptedTeamRunIdsRef.current.add(sealedRunId);
    }
    // A Taskforce is the conversation's durable roster, not a one-turn
    // composer decoration. Decision answers, clarification turns, and recovery
    // continuations do not carry the composer's explicit target snapshot, so
    // rehydrate the current eligible roster from the exact Taskforce chat.
    // An explicitly supplied empty array still means "One only for this turn".
    const effectiveTaskForceTargets: OrchestrationTarget[] = options?.taskForceTargets !== undefined
      ? options.taskForceTargets
      : (() => {
          const taskforce = taskforces.find((item) => item.chatId === chatId);
          if (!taskforce) return [];
          const memberByAgentId = new Map((oneOrgState?.members ?? []).map((member) => [member.installedAgentId, member]));
          return taskforce.memberAgentIds
            .filter((agentId) => {
              const member = memberByAgentId.get(agentId);
              return member && !member.archivedAt && member.statusKind !== "locked" && member.statusKind !== "failed";
            })
            .map((agentId) => orchestrationTargetForAgentId(agentId));
        })();
    const runId = options?.runId ?? uid();
    streamFrameRef.current?.flush();
    runIdRef.current = runId;
    activityRunIdRef.current = runId;
    // Do not mark the optimistic row as an observed runtime event. Until this
    // run delivers its own lifecycle event, the view must keep rendering the
    // fresh dispatch rather than a late prior-run receipt.
    activityEventRunIdRef.current = null;
    runTaskIdRef.current = taskId;
    runChatIdRef.current = chatId;
    activityChatIdRef.current = chatId;
    dispatchRunPromptRef.current = { runId, text };
    streamTextRef.current = "";
    // A turn the person authored is a fresh goal: it restores the full recovery
    // budget. One's own continuation prompts keep spending the current one.
    if (!options?.promptOrigin) {
      const state = autoRecoveryRef.current;
      state.chatId = chatId;
      state.goal = text;
      state.originalRunId = runId;
      state.recoveryRunId = null;
      state.attemptsSpent = 0;
      state.previousFingerprint = null;
      setAutoRecovery(null);
    }
    let runPermissionMode = options?.permissionMode ?? onePermission;
    if (!options?.permissionMode && options?.promptOrigin === "system") {
      // Automatic retry, clarification, and recovery are continuations, not a
      // fresh user grant. Re-read Main's durable receipt of the exact source
      // run and fail closed if it is unavailable so Task promotion can never
      // widen read to write. The owner's chip as it is now stays the ceiling:
      // a chip lowered after the source run must bind the continuation too
      // (P17: write under read-only).
      const sourceReceipt = await sourceRunReceipt(chatId, options.sourceRunId);
      runPermissionMode = narrowerOnePermission(onePermission, sourceReceipt?.executionPermission ?? "read");
    }
    const executionPermission = runPermissionMode === "auto"
      ? taskIntent === "task" ? "write" : "read"
      : runPermissionMode;
    const optimisticStartedAt = Date.now();
    optimisticUserMessageId = uid();
    activeRunStartedAtRef.current = optimisticStartedAt;
    // 새 실행이 시작되면 활동 표시는 그 실행 하나만 말한다. 지난 실행의 결과 영수증과
    // 런타임 피드백(생성 파일·이미지 레일 포함)을 남겨 두면, One의 활동 화면이 "지금
    // 무슨 일이 일어나는 중인지"가 아니라 지난 실행의 잔해를 함께 보여 준다. 스레드
    // 전환(위 useEffect)은 이미 같은 리셋을 하고 있었고, 실행 경계에만 빠져 있었다.
    const freshActivity = beginOneActivityState({
      observedAt: new Date(optimisticStartedAt).toISOString(),
      selectedPermissionMode: runPermissionMode,
      effectivePermission: executionPermission,
    });
    cacheOneActivity(chatId, freshActivity);
    // A run often starts after async preflight. Commit its user turn and blank
    // Activity before crossing IPC, so the previous answer can never linger
    // with a falsely running Activity while Main accepts the new request.
    flushSync(() => {
      setPreflightPrompt(null);
      setActivityStateRunId(null);
      setLiveRunPrompt({ runId, text });
      setDispatchRunPrompt({ runId, text });
      if (options?.displayUserMessage !== false) {
        const sentAt = new Date(optimisticStartedAt).toISOString();
        setSessionActivityBumps((current) => ({ ...current, [chatId]: sentAt }));
      }
      setBusy(true);
      setRunStartedAt(optimisticStartedAt);
      setSurface(null);
      setReceipt(null);
      setActivity(freshActivity);
      setError(null);
      setMessages((current) => {
        // Preparation awaited Main; the person may be in another room now. This
        // run's rows belong to `chatId` and must not be painted into that room.
        const screenChatId = activeThreadChatIdRef.current;
        if (screenChatId != null && screenChatId !== chatId) return current;
        const withoutLive = current.filter((item) => item.id !== "one-live-response");
        const userAlreadyVisible = options?.userAlreadyShown
          && isPromptOnScreen(withoutLive, text);
        return [
          ...withoutLive,
          ...(userAlreadyVisible || options?.displayUserMessage === false
            ? []
            : [{
              id: optimisticUserMessageId!,
              chatId,
              clientIntentId: runId,
              role: "user" as const,
              ...promptBubbleContent(text),
              createdAt: new Date().toISOString(),
            }]),
          { id: "one-live-response", chatId, role: "assistant" as const, text: "", streaming: true },
        ];
      });
    });
    scrollToLatest();
    subscribeRun(runId);
    const targetKey = oneMemoryUseOnceTargetKey({
      chatId,
      expectedTaskId: taskId,
      expectedTaskVersion: taskVersion,
    });
    const attachedOneMemoryUseOnce = !options?.teamRef && armedOneMemoryUseOnce?.targetKey === targetKey
      ? armedOneMemoryUseOnce.receipt
      : null;
    // The saved send learns its run ID before the request crosses IPC: after a reload Main's admission for this exact
    // ID decides whether it was taken, never a guess.
    if (options?.preflightSubmissionId) {
      try { patchFirstSend(window.localStorage, "one", chatId, options.preflightSubmissionId, { runId, runIdAt: Date.now() }); }
      catch { /* The uncertain-admission record below still fences a second run ID. */ }
    }
    // Persist only the opaque ID and its chat binding, never text or
    // capabilities. A renderer reload while Main preflight is still awaiting
    // its judges must not silently allocate a second run ID for this chat.
    if (!writeOneUncertainAdmission({ chatId, runId, recordedAt: Date.now(), ...(options?.preflightSubmissionId ? { submissionId: options.preflightSubmissionId } : {}) })) {
      if (runIdRef.current === runId) runIdRef.current = null;
      unsubscribeRunRef.current?.();
      unsubscribeRunRef.current = null;
      setBusy(false);
      setLiveRunPrompt(null);
      setDispatchRunPrompt(null);
      dispatchRunPromptRef.current = null;
      setMessages((current) => current.filter((message) => message.id !== optimisticUserMessageId && message.id !== "one-live-response"));
      if (!options?.promptOrigin) setComposer((current) => current.trim() ? current : text);
      setActionNotice(runLocale === "ko"
        ? "요청 ID를 재시작 후에도 보존할 수 없어 실행을 보내지 않았습니다. 저장 공간을 확인해 주세요."
        : "The request ID could not be preserved across a restart, so the run was not sent. Check Desktop storage.");
      return { status: "no-dispatch", runId };
    }
    // Main may spend seconds admitting (preflight judges, runtime checks) before it
    // lists this chat as active. Until invoke.run answers, "not active" means "not
    // yet", never "already finished" (QA: settled 0.7s after sending,
    // the stream stayed blank and the answer appeared ~9s late).
    admittingRunIdsRef.current.add(runId);
    try {
      const startAnswer = await api.invoke.run({
        runId,
        // The id of this send: Main stores it on the person's row, so the bubble is matched by id, never by its words.
        clientIntentId: runId,
        chatId,
        userPrompt: text,
        ...(options?.preflightSubmissionId ? { preflightSubmissionId: options.preflightSubmissionId } : {}),
        ...(options?.promptOrigin ? { promptOrigin: options.promptOrigin } : {}),
        taskIntent,
        oneMode: true,
        ...(options?.teamRef ? { oneTeamPreflightRef: options.teamRef } : {}),
        ...(options?.attachments ? { oneAttachmentRef: options.attachments.ref } : {}),
        ...(options?.recurrence ? { oneRecurrenceSelection: options.recurrence } : {}),
        ...(effectiveTaskForceTargets.length ? { taskForceTargets: effectiveTaskForceTargets } : {}),
        ...(attachedOneMemoryUseOnce ? {
          oneMemoryUseOnceRef: {
            contractVersion: attachedOneMemoryUseOnce.contractVersion,
            receiptId: attachedOneMemoryUseOnce.receiptId,
          },
        } : {}),
        locale: runLocale,
        onePermissionMode: runPermissionMode,
        permissions: executionPermission,
        ...(effectiveRuntimeSelection ? { runtimeSelection: effectiveRuntimeSelection } : {}),
        ...(options?.overrides && currentOneGoalOverride(options.overrides, goalControlEpochRef.current).goalMode ? { goalMode: true } : {}),
        ...(options?.overrides?.planMode ? { planMode: true } : {}),
        ...(options?.overrides?.sessionRouting ? { sessionRouting: true } : { sessionRouting: false }),
        ...(options?.overrides?.fastMode ? { fastMode: true } : {}),
      });
      if (!startAnswer || startAnswer.runId !== runId) throw new Error("invoke_start_ack_identity_mismatch");
      admittingRunIdsRef.current.delete(runId);
      clearOneUncertainAdmission(chatId, runId);
      if (startAnswer?.queued) {
        // Accepted and saved; the chat was not free, so Main starts it by itself, in order. There is no run yet: leave
        // the live state without any notice. The saved message replaces the optimistic one.
        if (runIdRef.current === runId) runIdRef.current = null;
        unsubscribeRunRef.current?.();
        unsubscribeRunRef.current = null;
        if (activityRunIdRef.current === runId) activityRunIdRef.current = null;
        setLiveRunPrompt((current) => current?.runId === runId ? null : current);
        setDispatchRunPrompt((current) => current?.runId === runId ? null : current);
        if (dispatchRunPromptRef.current?.runId === runId) dispatchRunPromptRef.current = null;
        activeRunStartedAtRef.current = null;
        setBusy(false);
        setActivity(initialOneActivityState());
        setMessages((current) => current.filter((message) => message.id !== "one-live-response" || message.text.trim()));
        try {
          await refreshAll();
          const placed = optimisticUserMessageId;
          setMessages((current) => placed && current.some((message) => message.id !== placed && message.role === "user"
            && message.text === text && message.durableMessageId)
            ? current.filter((message) => message.id !== placed) : current);
        } catch { /* the saved message appears at the next refresh */ }
        if (options?.teamRef) setPendingTeamPrompt(current => current?.proposalId === options.teamRef!.proposalId ? null : current);
        return { status: "queued", runId };
      }
      if (options?.preflightSubmissionId && activeThreadChatIdRef.current === chatId) {
        setPreflightSteerReceipts(await api.invoke.preflightSteers(chatId).catch(() => []));
      }
      const admissionFence = admissionRecoveryFenceRef.current.get(chatId);
      if (!options?.automaticRecovery && admissionFence) {
        admissionRecoveryFenceRef.current.set(chatId, { ...admissionFence, runId, accepted: true });
        if (activeThreadChatIdRef.current === chatId) {
          setActionNotice((current) => current === admissionFence.notice ? null : current);
        }
      }
      if (options?.teamRef) {
        setPendingTeamPrompt(current => current?.proposalId === options.teamRef!.proposalId ? null : current);
        const currentProposal = await api.oneTeamPreflight.getForChat(chatId).catch(() => null);
        if (activeThreadChatIdRef.current === chatId) setTeamPreflight(current =>
          !current || current.proposalId === options.teamRef!.proposalId ? currentProposal : current);
      }
      // Instructions typed during preparation become steers of this run now.
      const pendingSteers = pendingSteersRef.current;
      pendingSteersRef.current = [];
      for (const pending of pendingSteers) {
        try {
          await api.invoke.steer({
            chatId,
            userPrompt: pending.text,
            taskIntent,
            oneMode: true,
            locale: runLocale,
            onePermissionMode: runPermissionMode,
            permissions: executionPermission,
            ...(effectiveRuntimeSelection ? { runtimeSelection: effectiveRuntimeSelection } : {}),
            sessionRouting: false,
          });
        } catch (cause) {
          setQueuedSteers((current) => current.filter((item) => item.id !== pending.id));
          setComposer((current) => current ? `${current}\n${pending.text}` : pending.text);
          requestOneOperationalRecovery("one-steer", cause);
        }
      }
      // Refresh is post-admission presentation work. Its failure cannot turn
      // an accepted provider run into a start failure or invite a new run ID.
      try { await refreshAll(); }
      catch {
        setActionNotice(runLocale === "ko"
          ? "작업을 시작했어요. 화면 갱신이 늦어도 다시 보낼 필요는 없어요."
          : "The run started. The view may refresh late; there is no need to send it again.");
      }
      return { status: "started", runId };
    } catch (cause) {
      admittingRunIdsRef.current.delete(runId);
      try { const outcome = await reconcileAcceptedAdmission(runId, cause); if (outcome) return outcome; }
      catch { /* An unavailable receipt remains ambiguous, never rejected. */ }
      const controlFailure = goalAdmissionControlFailure(cause, runLocale === "ko");
      const chatBusyFailure = isChatBusyFailure(cause);
      if (!controlFailure && !chatBusyFailure) {
        uncertainAdmissionRef.current.set(chatId, runId);
        if (runIdRef.current === runId) runIdRef.current = null;
        unsubscribeRunRef.current?.();
        unsubscribeRunRef.current = null;
        if (activityRunIdRef.current === runId) activityRunIdRef.current = null;
        setLiveRunPrompt((current) => current?.runId === runId ? null : current);
        setDispatchRunPrompt((current) => current?.runId === runId ? null : current);
        if (dispatchRunPromptRef.current?.runId === runId) dispatchRunPromptRef.current = null;
        setBusy(false);
        setActivity(initialOneActivityState());
        setMessages((current) => current.filter((message) => message.id !== "one-live-response" || message.text.trim()));
        setActionNotice(runLocale === "ko"
          ? "메시지를 보냈어요. 연결이 불안정해 진행 상황은 잠시 뒤 이 대화에서 확인할 수 있어요."
          : "Your message was sent. The connection is unsteady; progress will show in this conversation shortly.");
        return { status: "uncertain", runId };
      }
      clearOneUncertainAdmission(chatId, runId);
      if (controlFailure) {
        admissionRecoveryFenceRef.current.set(chatId, { runId, accepted: false, notice: controlFailure.message, rejectedAt: Date.now() });
      }
      if (activeThreadChatIdRef.current && activeThreadChatIdRef.current !== chatId) {
        if (!controlFailure && !isChatBusyFailure(cause)) requestOneOperationalRecovery("one-run-start", cause, { chatId });
        return { status: "no-dispatch", runId };
      }
      if (isChatBusyFailure(cause)) {
        const attachment = await api.invoke.attach(chatId).catch(() => null);
        if (attachment && runChatIdRef.current === chatId) {
          runIdRef.current = attachment.runId;
          activityRunIdRef.current = attachment.runId;
          activityEventRunIdRef.current = null;
          setActivityStateRunId(null);
          setDispatchRunPrompt(null);
          setLiveRunPrompt(null);
          dispatchRunPromptRef.current = null;
          setMessages((current) => current.filter((item) => item.id !== "one-live-response"));
          setBusy(true);
          setActivity(initialOneActivityState());
          setRunStartedAt(attachment.startedAt ? Date.parse(attachment.startedAt) : Date.now());
          subscribeRun(attachment.runId);
          if (typeof api.invoke.replay !== "function") for (const event of attachment.events) consumeRunEventRef.current(event, attachment.runId);
          /*
           * ★사용자 규칙 — 진행 중인 목표·실행이 있는 방에 보낸 말은 거절하거나
           *   "다시 보내세요"로 돌려보내지 않는다. 목표 스윕이 방금 다시 돌린 실행에
           *   화면이 아직 붙지 않았을 때(runIdRef 없음) 여기로 온다. 예전에는 다시 붙기만
           *   하고 글은 작성창으로 되돌렸다. 이제 같은 방의 기존 방향 전환(steer)으로
           *   넘겨 현재 실행이 정리되면 이어서 반영한다. 첨부·One 대리 문장은 steer 가
           *   받지 않으므로 예전처럼 작성창에 남긴다.
           */
          let steered = false;
          if (!options?.promptOrigin && !options?.attachments && !options?.teamRef) {
            try {
              const steerReceipt = await api.invoke.steer({
                chatId,
                userPrompt: text,
                steeringMode: "queue",
                taskIntent,
                oneMode: true,
                locale: runLocale,
                onePermissionMode: runPermissionMode,
                permissions: executionPermission,
                ...(effectiveRuntimeSelection ? { runtimeSelection: effectiveRuntimeSelection } : {}),
                sessionRouting: false,
              });
              steered = steerReceipt.accepted && steerReceipt.chatId === chatId;
            } catch { steered = false; }
          }
          if (!steered && !options?.promptOrigin) setComposer((current) => current.trim() ? current : text);
          setActionNotice(steered
            ? (runLocale === "ko"
              ? "진행 중인 실행에 다시 연결했고, 새 지시를 저장했습니다. 현재 실행이 정리되면 이어서 반영합니다."
              : "Reconnected to the run in progress and saved the new instruction. It continues as soon as the current execution settles.")
            : (runLocale === "ko" ? "이미 실행 중인 작업에 다시 연결했습니다." : "Reconnected to the run already in progress."));
          return { status: steered ? "queued" : "no-dispatch", runId };
        }
      }
      await settleRejectedTeamStart(runId);
      unsubscribeRunRef.current?.();
      unsubscribeRunRef.current = null;
      if (cancelNoticeRunIdRef.current === runId) {
        const notice = cancelNoticeTextRef.current;
        cancelNoticeRunIdRef.current = null;
        cancelNoticeTextRef.current = null;
        setActionNotice((current) => current === notice ? null : current);
      }
      runIdRef.current = null;
      setLiveRunPrompt((current) => current?.runId === runId ? null : current);
      setDispatchRunPrompt((current) => current?.runId === runId ? null : current);
      if (dispatchRunPromptRef.current?.runId === runId) dispatchRunPromptRef.current = null;
      activeRunStartedAtRef.current = null;
      if (activityRunIdRef.current === runId) activityRunIdRef.current = null;
      setBusy(false);
      if (controlFailure) {
        setMessages((current) => current.filter((item) => item.id !== "one-live-response"));
        setAutoRecovery(null);
      }
      setActivity((current) => {
        const failed = reduceOneActivity(current, {
          kind: "error",
          observedAt: new Date().toISOString(),
          error: { code: controlFailure?.code ?? "invoke_start_failed", message: controlFailure?.message ?? "Run did not start." },
        });
        cacheOneActivity(chatId, failed);
        return failed;
      });
      // A control refusal did not admit this turn. Keep its reason visible and
      // do not let refreshAll's older receipt authorize an automatic resend.
      setError(null);
      if (options?.attachments) {
        await api.oneAttachments.discard({ ref: options.attachments.ref }).catch(() => ({ discarded: false }));
      }
      /*
       * ★실행이 시작되지 않았는데 **쓴 글이 사라지고 아무 말도 없었다**
       *   (보내기 실패 실측). 화면은 처음 화면으로 돌아가 있어서
       *   사용자는 자기 글이 어디로 갔는지 알 방법이 없었다.
       *   Work 는 같은 상황에서 글을 작성창에 되돌리고 이유를 말한다. 맞춘다.
       */
      /*
       *  The text is no longer put back in the composer: the message is already in the transcript
       *   (Main saves it when it is accepted), and a refusal that needs the owner is one neutral line.
       * ★한 번만 되돌리면 지워진다: 실패 직후 화면이 방금 만든 대화(또는 홈)로
       *   옮겨가고, 그 순간 초안 복원 효과가 **빈 초안**을 덮어쓴다(실측:
       *   되돌려 놓아도 입력창이 계속 비어 있었다). 자리 이동이 끝난 뒤 한 번 더 본다 —
       *   그 사이 사용자가 새로 쓰기 시작했으면 건드리지 않는다.
       */
      setActionNotice(controlFailure?.message ?? (options?.promptOrigin
        ? (normalizedLocale === "ko" ? "이 대화의 자동 이어가기를 시작하지 못했습니다." : "Automatic continuation could not start in this conversation.")
        : normalizedLocale === "ko"
        ? "이 메시지는 아직 실행되지 못했어요. 잠시 뒤 같은 내용을 다시 보내 주세요."
        : "This message has not run yet. Send the same text again in a moment."));
      await refreshAll();
      // A recovery turn may only be about this request. The owner's own message qualifies only when Main kept it in
      // the transcript (a refusal after reservation saves it); otherwise the recovery could only read the room's
      // older request and answer that instead (production Yotube 8f3e09ee, run bc515c4b). The message itself stays
      // visible as a saved send shown as not sent.
      if (!options?.promptOrigin && !(await ownerRequestInTranscript(chatId, text, optimisticStartedAt))) return { status: "rejected", runId };
      if (!controlFailure && !isChatBusyFailure(cause)) requestOneOperationalRecovery("one-run-start", cause, { chatId });
      return { status: "rejected", runId };
    } finally {
      if (attachedOneMemoryUseOnce) {
        // One Main consumes on accepted start. A rejected start is also a
        // single attempt from this UI; it is never attached automatically again.
        setArmedOneMemoryUseOnce((current) => (
          current?.receipt.receiptId === attachedOneMemoryUseOnce.receiptId ? null : current
        ));
      }
    }
  }, [armedOneMemoryUseOnce, normalizedLocale, oneOrgState?.members, onePermission, oneRuntimeSelection, orchestrationTargetForAgentId, refreshAll, scrollToLatest, subscribeRun, taskforces]);

  const autoStartTeamPreflight = useCallback(async (
    proposal: OneTeamPreflightProposal,
    prompt: PendingTeamPrompt,
    userAlreadyShown: boolean,
  ) => {
    const api = ipc();
    if (autoResolvingProposalRef.current === proposal.proposalId || runIdRef.current) return;
    if ((autoResolveFailuresRef.current.get(proposal.proposalId) ?? 0) >= 3) return;
    if (!api) {
      requestOneOperationalRecovery("one-team-preflight-start", new Error("Desktop bridge unavailable"));
      return;
    }
    autoResolvingProposalRef.current = proposal.proposalId;
    setRunStartedAt(Date.now());
    setActivity(initialOneActivityState());
    setTeamPreflightBusy(true);
    setError(null);
    // startRun already showed why a reserved start was refused; that is not "the conversation changed".
    let startRejected = false;
    try {
      const result = await api.oneTeamPreflight.autoResolve({
        proposalId: proposal.proposalId,
        expectedProposalVersion: proposal.version,
        requestedRunId: uid(),
      });
      setTeamPreflight(result.proposal);
      if (result.proposal.taskforce) void refreshAll({ includeOrg: true });
      if (result.kind !== "reserved") {
        throw new Error("One could not reserve the work safely");
      }
      if (!embedRef.current) {
        selectedTaskIdRef.current = proposal.binding.taskId;
        selectedConversationIdRef.current = null;
      }
      // 사용자가 그 사이 다른 메뉴로 갔으면 끌고 돌아오지 않는다 — 실행은 그대로 시작한다.
      if (nav.hostRoute()) {
        nav.openTask(proposal.binding.taskId);
      }
      const outcome = await startRun(
        proposal.binding.chatId,
        proposal.binding.taskId,
        proposal.binding.taskVersion,
        prompt.text,
        "task",
        {
          runId: result.ref.reservedRunId,
          teamRef: result.ref,
          attachments: prompt.attachments,
          recurrence: prompt.recurrence,
          overrides: prompt.overrides,
          taskForceTargets: prompt.taskForceTargets,
          runtimeSelection: prompt.runtimeSelection,
          ...(prompt.preflightSubmissionId ? { preflightSubmissionId: prompt.preflightSubmissionId } : {}),
          userAlreadyShown,
          displayUserMessage: userAlreadyShown,
        },
      );
      settleFirstSendOutcome(proposal.binding.chatId, prompt.preflightSubmissionId, prompt.text, outcome);
      if (!["started", "queued", "reconciled"].includes(outcome.status)) {
        setPendingTeamPrompt(current => current?.proposalId === proposal.proposalId ? null : current);
        if (outcome.status === "rejected") {
          startRejected = true;
          throw new Error("[agentlas:code=recovery_required] Reserved run was rejected before start");
        }
        return;
      }
      const currentProposal = await api.oneTeamPreflight.getForChat(proposal.binding.chatId).catch(() => result.proposal);
      if (activeThreadChatIdRef.current === proposal.binding.chatId) setTeamPreflight(current =>
        !current || current.proposalId === proposal.proposalId ? currentProposal : current);
    } catch (cause) {
      const failures = (autoResolveFailuresRef.current.get(proposal.proposalId) ?? 0) + 1;
      autoResolveFailuresRef.current.set(proposal.proposalId, failures);
      // A proposal is bound to one exact Task version, roster and runtime. When Main says that binding is gone,
      // asking again can never succeed — only a fresh proposal can. Stop on this one and hand the text back.
      // Any run started in this room (a recovery turn too) moves that Task and ends the binding, so nothing may
      // ask One to recover while an attempt is still to come (P17 replay; production 1.3.47 Yotube).
      const step = oneTeamPreflightAutoStartStep({
        code: oneTeamPreflightFailureCode(cause),
        failures,
        startRejected,
        bindingGoneCodes: ONE_TEAM_PREFLIGHT_BINDING_GONE_CODES,
      });
      if (step.kind === "retry") {
        // A transient miss (runtime probe, store busy) may succeed shortly: wait before the state change re-runs the effect.
        await new Promise<void>((resolve) => { window.setTimeout(resolve, step.delayMs); });
        const current = await api.oneTeamPreflight.getForChat(proposal.binding.chatId).catch(() => null);
        // A fresh state object re-runs the effect that makes the next attempt. An unreadable proposal still
        // gets that attempt: Main then answers with a code (binding gone) instead of the start stalling silently.
        setTeamPreflight((existing) => current
          ?? (existing?.proposalId === proposal.proposalId ? { ...existing } : existing));
        setError(null);
        return;
      }
      setPendingTeamPrompt((currentPrompt) => currentPrompt?.proposalId === proposal.proposalId ? null : currentPrompt);
      const current = await api.oneTeamPreflight.getForChat(proposal.binding.chatId).catch(() => null);
      if (current) setTeamPreflight(current);
      setError(null);
      // startRun refused the reserved start and already reported it (and Main kept the message); nothing to add.
      if (step.outcome === "start_rejected") return;
      // The run that would have saved the owner's message never started: give back the exact text.
      if (activeThreadChatIdRef.current === proposal.binding.chatId) {
        setComposer((currentDraft) => restoreOwnerDraft(currentDraft, prompt.text));
      } else {
        const draftKey = `chat:${proposal.binding.chatId}`;
        writeOneComposerDraft(draftKey, { composer: restoreOwnerDraft(readOneComposerDraft(draftKey).composer, prompt.text) });
      }
      // The exact text is the composer draft again; the saved send would otherwise be shown (or resumed) twice.
      if (prompt.preflightSubmissionId) settleFirstSend(proposal.binding.chatId, prompt.preflightSubmissionId);
      const ko = normalizedLocale === "ko";
      setActionNotice(step.outcome === "binding_gone"
        ? (ko
          ? "대화가 바뀌어 팀 확정을 마치지 못했어요. 보낸 글은 작성창에 되돌려 두었어요. 다시 보내면 새로 준비해요."
          : "The conversation changed before the team could be confirmed. Your message is back in the composer; send it again to prepare it afresh.")
        : step.outcome === "refused" && step.code
          ? `${oneSubmitPreflightNotice(step.code, ko)} ${ko ? "보낸 글은 작성창에 되돌려 두었어요." : "Your message is back in the composer."}`
          : (ko
            ? "팀 확정을 마치지 못해 시작하지 않았어요. 보낸 글은 작성창에 되돌려 두었어요."
            : "The team could not be confirmed, so nothing started. Your message is back in the composer."));
      // No recovery turn: the owner's exact request is back in the composer, not in Main's transcript, so a recovery
      // turn could only answer the room's older request in its place (production Yotube 8f3e09ee, run bc515c4b).
    } finally {
      if (autoResolvingProposalRef.current === proposal.proposalId) autoResolvingProposalRef.current = null;
      setTeamPreflightBusy(false);
    }
  }, [normalizedLocale, refreshAll, router, nav, startRun]);

  /*
   * Bringing in outside help changes the team and the public agent used, so
   * One asks the user before proceeding. Everything behind it already
   * exists — Main runs `confirmed_external_workforce` end to end — but nothing
   * ever asked, so the automatic path quietly continued alone instead and an
   * explicit request dead-ended as `one-team-preflight-required`.
   *
   * Hold the automatic start here and let the user answer in plain language.
   * Every other case keeps its existing behavior.
   */
  const answerWorkforceConsent = useCallback(async (accepted: boolean) => {
    const api = ipc();
    const proposal = teamPreflight;
    /*
     * 예전에는 세 조건 중 하나만 없어도 조용히 돌아갔다. 카드는 서버가 들고
     * 있는 제안 상태로 뜨는데 누를 근거(pendingTeamPrompt)는 이 화면의 메모리에만
     * 있어서, 새로고침하거나 다른 대화를 다녀오면 "아무리 눌러도 무반응" 이
     * 됐다. 낼 수 있는 카드에는 누를 길이 있어야 한다.
     */
    if (!proposal) return;
    if (runIdRef.current) {
      setError(appLocale === "ko"
        ? "지금 실행 중이라 팀을 바꿀 수 없어요. 끝난 뒤에 다시 눌러 주세요."
        : "A run is in progress, so the team cannot change yet. Try again when it finishes.");
      return;
    }
    // 이 제안을 만든 말은 이 대화의 마지막 내 말이다. 화면 메모리가 비었어도
    // 거기서 되찾는다. 어긋나면 Main 이 promptDigest 로 거절하므로 조용히
    // 엉뚱한 말이 실행되지는 않는다.
    const recoveredText = pendingTeamPrompt?.text
      ?? [...visibleMessages].reverse().find((item) => item.role === "user" && (item.text ?? "").trim())?.text
      ?? null;
    if (!recoveredText) {
      setError(appLocale === "ko"
        ? "어떤 말에 대한 제안인지 찾지 못했어요. 하려던 말을 다시 보내 주세요."
        : "The message behind this proposal could not be found. Send it again.");
      return;
    }
    const prompt: PendingTeamPrompt = pendingTeamPrompt ?? {
      proposalId: proposal.proposalId,
      text: recoveredText,
      attachments: null,
      recurrence: null,
      overrides: {},
      taskForceTargets: [],
      runtimeSelection: oneRuntimeSelection,
    };
    if (!api) {
      requestOneOperationalRecovery("one-team-preflight-consent", new Error("Desktop bridge unavailable"));
      return;
    }
    setTeamPreflightBusy(true);
    setError(null);
    try {
      const runId = uid();
      const result = await api.oneTeamPreflight.resolve({
        proposalId: proposal.proposalId,
        expectedProposalVersion: proposal.version,
        resolution: accepted ? "confirm_workforce" : "continue_solo",
        requestedRunId: runId,
        confirmedByUser: true,
      });
      setTeamPreflight(result.proposal);
      if (result.proposal.taskforce) void refreshAll({ includeOrg: true });
      if (result.kind !== "reserved") throw new Error("One could not reserve the work safely");
      if (!embedRef.current) {
        selectedTaskIdRef.current = proposal.binding.taskId;
        selectedConversationIdRef.current = null;
      }
      if (nav.hostRoute()) {
        nav.openTask(proposal.binding.taskId);
      }
      const outcome = await startRun(
        proposal.binding.chatId,
        proposal.binding.taskId,
        proposal.binding.taskVersion,
        prompt.text,
        "task",
        {
          runId: result.ref.reservedRunId,
          teamRef: result.ref,
          attachments: prompt.attachments,
          recurrence: prompt.recurrence,
          overrides: prompt.overrides,
          taskForceTargets: prompt.taskForceTargets,
          runtimeSelection: prompt.runtimeSelection,
          ...(prompt.preflightSubmissionId ? { preflightSubmissionId: prompt.preflightSubmissionId } : {}),
          userAlreadyShown: true,
          displayUserMessage: true,
        },
      );
      settleFirstSendOutcome(proposal.binding.chatId, prompt.preflightSubmissionId, prompt.text, outcome);
      if (!["started", "queued", "reconciled"].includes(outcome.status)) {
        setPendingTeamPrompt(current => current?.proposalId === proposal.proposalId ? null : current);
        if (outcome.status === "rejected") throw new Error("[agentlas:code=recovery_required] Reserved run was rejected before start");
        return;
      }
      const currentProposal = await api.oneTeamPreflight.getForChat(proposal.binding.chatId).catch(() => result.proposal);
      if (activeThreadChatIdRef.current === proposal.binding.chatId) setTeamPreflight(current =>
        !current || current.proposalId === proposal.proposalId ? currentProposal : current);
    } catch {
      const current = await api.oneTeamPreflight.getForChat(proposal.binding.chatId).catch(() => null);
      if (current) setTeamPreflight(current);
      setError(null);
      // The request behind the card is still there (the card, or its saved send shown as not sent). A recovery turn
      // would answer the room's older request instead, so none starts.
      setActionNotice(appLocale === "ko"
        ? "팀 결정을 반영하지 못해 시작하지 않았어요. 보낸 글은 그대로 있어요 — 다시 눌러 주세요."
        : "The team decision could not be applied, so nothing started. Your message is still there; try again.");
    } finally {
      setTeamPreflightBusy(false);
    }
  }, [oneRuntimeSelection, pendingTeamPrompt, refreshAll, router, nav, startRun, teamPreflight]);

  const awaitingWorkforceConsent = Boolean(
    teamPreflight
    && pendingTeamPrompt
    && pendingTeamPrompt.proposalId === teamPreflight.proposalId
    && teamPreflight.canConfirmWorkforce
    && ["proposed", "blocked", "deferred"].includes(teamPreflight.status),
  );
  useEffect(() => {
    if (
      !teamPreflight
      || !pendingTeamPrompt
      || pendingTeamPrompt.proposalId !== teamPreflight.proposalId
      || !["proposed", "blocked", "deferred", "team_reserved", "workforce_reserved", "solo_reserved"].includes(teamPreflight.status)
      || busy
      || awaitingWorkforceConsent
    ) return;
    void autoStartTeamPreflight(teamPreflight, pendingTeamPrompt, true);
  }, [autoStartTeamPreflight, awaitingWorkforceConsent, busy, pendingTeamPrompt, teamPreflight]);

  useEffect(() => {
    if (!teamPreflight) return;
    setNowTick(Date.now());
    const timer = window.setInterval(() => setNowTick(Date.now()), 10_000);
    return () => window.clearInterval(timer);
  }, [teamPreflight]);

  const resolveActivationConcern = useCallback(async (chatId: string) => {
    const api = ipc();
    let current = oneActivationState;
    if (
      !api?.oneActivation
      || !current
      || current.status !== "active"
      || current.concern.status !== "pending"
    ) return;
    try {
      current = await api.oneActivation.resolveConcern({
        expectedStoreVersion: current.version,
        originChatId: chatId,
        confirmedByUser: true,
      });
    } catch (cause) {
      // A version race is retried once below. Ask One to recover only when that retry cannot happen or also
      // fails: a recovery turn started first lands in this chat just before the owner's own message.
      const latest = await api.oneActivation.getState({ platform: "desktop", locale: appLocale }).catch(() => null);
      if (!latest) {
        requestOneOperationalRecovery("one-activation-concern", cause);
        return;
      }
      current = latest;
      if (current.status === "active" && current.concern.status === "pending") {
        current = await api.oneActivation.resolveConcern({
          expectedStoreVersion: current.version,
          originChatId: chatId,
          confirmedByUser: true,
        }).catch((retryCause) => {
          requestOneOperationalRecovery("one-activation-concern", retryCause);
          return current;
        });
      }
    }
    setOneActivationState(current);
  }, [appLocale, oneActivationState]);

  const submit = useCallback(async (text: string, resume?: FirstSendEntry, selectionSettled?: boolean) => {
    // `resume` is this room's own saved send after a reload: it runs with the choices frozen when the owner pressed
    // send, never the composer's current state, and it never touches what the owner is typing now.
    if (!resume && !selectionSettled && chatSelectionSendBlocked(activeThreadChatIdRef.current, oneRuntimeSelection ?? null)) {
      // The pick is still on its way to Main (a moment). The send is not refused: it waits for the pick and then runs through
      // the LATEST submit, so it uses the model that was just chosen and the draft as it is by then.
      const waitingNotice = appLocale === "ko"
        ? "모델 선택을 확인하는 중이에요. 확인되면 바로 보냅니다."
        : "Checking the model selection. It sends as soon as that is confirmed.";
      const fromComposer = composerInputRef.current?.value === text;
      selectionSettleWaitRef.current?.();
      setActionNotice(waitingNotice);
      selectionSettleWaitRef.current = sendWhenChatSelectionSettles(activeThreadChatIdRef.current, () => oneRuntimeSelectionRef.current ?? null, () => {
        selectionSettleWaitRef.current = null;
        setActionNotice(current => current === waitingNotice ? null : current);
        void submitTextRef.current?.(fromComposer ? (composerInputRef.current?.value ?? text) : text, undefined, true);
      });
      return;
    }
    const restoredDraftAtSubmit = shownRestoredRuntimeDraft;
    const attachmentSnapshot = resume ? [] : attachmentDraftsRef.current.slice();
    // Repetition is configured in One's automation surface, not in the chat
    // composer. Keeping a third scheduling sheet here duplicated that product
    // boundary and made the composer feel like a form.
    const recurrenceSnapshot: OneRecurrenceSelectionV1 | null = null;
    const overrideSnapshot: OneTurnOverrides = resume
      ? { ...oneTurnOverridesFromFirstSend(resume.choices), goalControlEpoch: goalControlEpochRef.current }
      : { ...turnOverrides, goalControlEpoch: goalControlEpochRef.current };
    const taskForceTargetSnapshot: OrchestrationTarget[] = resume
      ? (resume.choices.taskForceTargets ?? [])
      : turnAgentIds.map((agentId) => orchestrationTargetForAgentId(agentId));
    const submittedReply = resume ? null : messageReply;
    const rawReply = text.trim();
    const explicitValue = composeMessageReply(rawReply, submittedReply);
    if (!rawReply && attachmentSnapshot.length === 0) return;
    /*
     * Main refuses a turn over its byte budget (store/one-preflight-steers: 200KB for a
     * request, 32KB for a follow-up queued before the first run starts). Measured
     * with a 243k-character paste: the screen showed the machine code
     * `one_preflight_invalid_prompt`, and the failure also raised an operational
     * recovery turn that answered the *previous* message a second time. Say the limit
     * here, keep the text, and start nothing.
     */
    const promptBytes = new TextEncoder().encode(explicitValue).length;
    const promptByteLimit = teamPreflightBusy ? 32_000 : 200_000;
    if (promptBytes > promptByteLimit) {
      const limitKb = Math.floor(promptByteLimit / 1000);
      const sizeKb = Math.ceil(promptBytes / 1000);
      setActionNotice(appLocale === "ko"
        ? `메시지가 너무 길어 보내지 않았습니다 (${sizeKb}KB · 최대 ${limitKb}KB). 긴 내용은 파일로 첨부해 주세요. 글은 작성창에 그대로 있습니다.`
        : `The message is too long to send (${sizeKb} KB, limit ${limitKb} KB). Attach long content as a file instead. Your text is still in the composer.`);
      return;
    }
    const currentSubmitChatId = selected?.chatId ?? conversation?.id;
    // A saved send resumes only in its own room, which the owner has open.
    if (resume && (!currentSubmitChatId || resume.chatId !== currentSubmitChatId)) return;
    const preserveFollowup = (chatId: string, binding: { submissionId?: string; waitingParentRunId?: string } = {},
      files?: { groupId: string; prompt: string }) => {
      if (binding.submissionId && promptBytes > 32_000) {
        setActionNotice(appLocale === "ko" ? "추가 지시는 최대 32KB까지 보낼 수 있습니다. 작성한 글은 그대로입니다." : "Follow-ups before the parent starts are limited to 32 KB. Your draft remains.");
        return;
      }
      const followupPrompt = files?.prompt ?? explicitValue;
      const request: McpInvocationRequest = {
        chatId, userPrompt: followupPrompt, steeringMode: "queue",
        ...(files ? { fileGroupId: files.groupId } : {}),
        taskIntent: selected ? "task" : "conversation", oneMode: true,
        locale: normalizedLocale, onePermissionMode: onePermission,
        permissions: onePermission === "auto" ? selected ? "write" : "read" : onePermission,
        ...(oneRuntimeSelection ? { runtimeSelection: oneRuntimeSelection } : {}),
        ...(taskForceTargetSnapshot.length ? { taskForceTargets: taskForceTargetSnapshot } : {}),
        ...(currentOneGoalOverride(overrideSnapshot, goalControlEpochRef.current).goalMode ? { goalMode: true } : {}),
        ...(overrideSnapshot.planMode ? { planMode: true } : {}),
        ...(overrideSnapshot.fastMode ? { fastMode: true } : {}),
        sessionRouting: overrideSnapshot.sessionRouting === true,
      };
      const captured: OneFollowupIntent = {
        intentId: uid(), chatId, userPrompt: followupPrompt,
        createdAt: new Date().toISOString(), request, ...binding,
        agentIds: turnAgentIds.slice(),
        ...(!files && !binding.submissionId && !binding.waitingParentRunId && runIdRef.current && runChatIdRef.current === chatId
          && typeof ipc()?.invoke.steerCurrentTurn === "function" ? { currentTurnRunId: runIdRef.current } : {}),
        ...(turnAgentIds.length !== activeTaskforceAgentIds.length
          || turnAgentIds.some(agentId => !activeTaskforceAgentIds.includes(agentId)) ? { requiresReprepare: true } : {}),
      };
      const intent = captured.currentTurnRunId && !captured.requiresReprepare
        ? bindOneFollowupCapture(window.localStorage, { ...captured, followupCustodyVersion: 2, composerText: text })
        : captured;
      try {
        saveOneFollowupIntent(window.localStorage, intent);
        if (activeThreadChatIdRef.current === chatId) {
          setLocalFollowupIntents(readOneFollowupOutbox(window.localStorage, chatId));
          setComposer(current => current === text || current === rawReply ? "" : current);
          if (intent.followupCustodyVersion === 2) {
            const remaining = composerHandleRef.current?.getValue() ?? composerValueRef.current;
            if (remaining && (remaining === text || remaining === rawReply)) throw new Error("one_followup_composer_not_released");
          }
          setMessageReply(current => current === submittedReply ? null : current);
          setMessages(current => current.some(message => message.id === `followup:${intent.intentId}`) ? current
            : [...current, { id: `followup:${intent.intentId}`, intellectUiMessageId: `followup:${intent.intentId}`, role: "user", text: intent.userPrompt, createdAt: intent.createdAt }]);
          followupDeliveryNoticeRef.current = null;
          setActionNotice(null);
        }
        const released = intent.followupCustodyVersion === 2 ? releaseOneFollowupCapture(window.localStorage, intent) : intent;
        if (restoredDraftAtSubmit?.chatId === chatId) {
          setRestoredRuntimeDraft(current => current?.intentId === restoredDraftAtSubmit.intentId && current.chatId === chatId ? null : current);
        }
        unconfirmedFollowupCapturesRef.current.delete(intent.intentId);
        if (released.currentTurnRunId && !released.requiresReprepare) deliverCurrentTurnFollowup(released, ipc());
        else void reconcileUncertainPreflightSteer(chatId);
        scrollToLatest();
      } catch {
        if (intent.followupCustodyVersion === 2) {
          unconfirmedFollowupCapturesRef.current.set(intent.intentId, intent);
          locallyStoppedFollowupIdsRef.current.add(intent.intentId);
          if (activeThreadChatIdRef.current === chatId) setLocalFollowupIntents(current =>
            [...current.filter(item => item.intentId !== intent.intentId), intent]);
          setActionNotice(appLocale === "ko"
            ? "추가 지시 저장 확인이 필요합니다. 자동 전달을 멈췄습니다. 보관한 원문에서 같은 지시를 이어서 전달하세요."
            : "The saved follow-up needs confirmation. Automatic delivery is paused. Continue the same input from its retained original.");
          return;
        }
        setActionNotice(appLocale === "ko"
          ? "추가 지시를 보관하지 못해 보내지 않았습니다. 작성한 글은 그대로입니다."
          : "The follow-up could not be saved or sent. Your draft remains.");
      }
    };
    const graphRequest = oneGraphRequest(explicitValue);
    if (graphRequest !== null && !graphRequest) {
      setComposer("@graph ");
      return;
    }
    if (graphRequest !== null && attachmentSnapshot.length > 0) {
      setAttachmentError(appLocale === "ko"
        ? "@graph 명령은 먼저 텍스트로 시작해 주세요. 파일은 다음 대화에서 붙일 수 있습니다."
        : "Start @graph with text first. You can attach files in the next message.");
      return;
    }
    // A Graph interview is a local chat surface backed by the Work Graph
    // engine. It must not become a steer for an unrelated running model turn.
    if (graphRequest !== null && (teamPreflightBusy || busy)) return;
    const uncertainRunId = currentSubmitChatId ? uncertainAdmissionRef.current.get(currentSubmitChatId) : undefined;
    const uncertainParent: OneUncertainAdmission | null = currentSubmitChatId ? readOneUncertainAdmission(currentSubmitChatId)
      ?? (uncertainRunId ? { chatId: currentSubmitChatId, runId: uncertainRunId } : null) : null;
    const preparingParent = preflightSubmissionRef.current;
    const pendingProposalSubmissionId = teamPreflight?.binding.chatId === currentSubmitChatId ? pendingTeamPrompt?.preflightSubmissionId : undefined;
    if (!resume && (teamPreflightBusy || uncertainParent || pendingProposalSubmissionId
      || (preparingParent && preparingParent.chatId === currentSubmitChatId))) {
      if (!explicitValue || attachmentSnapshot.length > 0) {
        setActionNotice(appLocale === "ko" ? "첨부 파일은 현재 요청이 시작된 뒤 보낼 수 있어요. 작성창에 그대로 있어요." : "Attachments can be sent once the current request starts. They stay in the composer.");
        return;
      }
      const chatId = currentSubmitChatId ?? preparingParent?.chatId;
      if (!chatId) {
        setActionNotice(appLocale === "ko" ? "대화 생성이 끝날 때까지 작성한 글을 보관합니다." : "Your draft is kept until the conversation is created.");
        return;
      }
      const submissionId = preparingParent?.chatId === chatId ? preparingParent.submissionId
        : uncertainParent?.submissionId ?? pendingProposalSubmissionId;
      preserveFollowup(chatId, submissionId ? { submissionId } : {
        waitingParentRunId: uncertainParent?.runId ?? uncertainAdmissionRef.current.get(chatId) ?? runIdRef.current ?? undefined,
      });
      return;
    }
    preflightSubmissionGenerationRef.current += 1;
    // A resumed send keeps its submission identity: Main hands the held row back to it exactly once.
    const preflightSubmissionId = resume?.intentId ?? uid();
    const submissionNavigationEpoch = navigationEpochRef.current;
    const setSubmissionBusy = (value: boolean) => {
      if (navigationEpochRef.current === submissionNavigationEpoch) {
        setTeamPreflightBusy(value);
      }
    };
    const value = explicitValue || tFor(appLocale, "one.shell.composer.attachment_prompt", { n: attachmentSnapshot.length, s: attachmentSnapshot.length === 1 ? "" : "s" });
    let submissionRuntimeSelection = resume ? resume.choices.runtimeSelection : oneRuntimeSelection;
    // The permission the owner pressed send with; a resumed send never inherits a chip changed since.
    const submissionPermission: OnePermissionMode = resume && isOnePermissionMode(resume.choices.permission)
      ? resume.choices.permission : onePermission;
    const api = ipc();
    if (!api) {
      setError(null);
      if (resume) return; // The saved send stays; it resumes when the bridge is back.
      requestOneOperationalRecovery("one-submit-connection", "Desktop bridge unavailable");
      return;
    }
    if (graphRequest !== null) {
      try {
        let targetChat = selected?.chatId ? await api.chats.get(selected.chatId) : conversation;
        if (!targetChat) {
          targetChat = await api.chats.create({
            title: `Graph · ${graphRequest.split(/\r?\n/)[0].slice(0, 62)}`,
            taskMode: "conversation",
            originSurface: "one",
          });
          homeTransitionPendingRef.current = false;
          setConversation(targetChat);
          selectedTaskIdRef.current = null;
          selectedConversationIdRef.current = targetChat.id;
          shownThreadChatIdRef.current = targetChat.id;
          nav.openChat(targetChat.id);
        }
        const entry = await api.chats.appendOneUserMessage(targetChat.id, explicitValue);
        setComposer("");
        setTurnOverrides({});
        setComposerMenu(null);
        setMessages((current) => current.some((message) => message.id === entry.id)
          ? current
          : [...current, {
              id: entry.id,
              role: "user",
              text: entry.text,
              createdAt: entry.createdAt,
            }]);
        scrollToLatest();
      } catch (cause) {
        setComposer(explicitValue);
        requestOneOperationalRecovery("one-graph-chat", cause);
      }
      return;
    }
    // 단톡방의 모든 사용자 글은 One 의 방 경로(오케스트레이터 → Goal·전략·전술·타깃 → 팀 디스패치)로 간다.
    // 방은 토론장이 아니라 One 이 진행하고 팀원이 일하는 곳이다. 토론 엔진으로 보내는 길은 닫았다 —
    // Yotube 브리프가 토론으로 흡수돼 Goal 이 만들어지지 않았다.
    // 화면은 한가해 보여도 Main 은 이 대화의 끝난 턴을 아직 정리·검증하는 중일 수 있다. 그때 새 실행을
    // 시작하면 Main 이 거절해 요청이 사라졌다( QA 0b03862a: invocation_cleanup_pending →
    // 20초 뒤 옛 목표만 재개). 그 경우 새 요청은 줄에 세우고 정리가 끝나면 바로 돌린다.
    let settlingChatId: string | null = null;
    if (!resume && !busy && attachmentSnapshot.length === 0 && activeThreadChatIdRef.current) {
      const threadChatId = activeThreadChatIdRef.current;
      try {
        if ((await api.invoke.activeChats()).includes(threadChatId)) settlingChatId = threadChatId;
      } catch { /* unknown → the normal start path keeps its own no-start proof */ }
    }
    // React state can lag a second send while the first active-chat read resolves.
    const latestPreparingParent = preflightSubmissionRef.current;
    if (!resume && currentSubmitChatId && latestPreparingParent?.chatId === currentSubmitChatId) {
      if (attachmentSnapshot.length === 0) preserveFollowup(currentSubmitChatId, { submissionId: latestPreparingParent.submissionId });
      else setActionNotice(appLocale === "ko" ? "첨부 파일은 첫 요청이 시작된 뒤 보낼 수 있어요. 작성창에 그대로 있어요." : "Attachments can be sent once the first request starts. They stay in the composer.");
      return;
    }
    if (!resume && (busy || settlingChatId || (runIdRef.current && runChatIdRef.current === currentSubmitChatId))) {
      const chatId = busy || runIdRef.current ? runChatIdRef.current : settlingChatId;
      if (!chatId) {
        setActionNotice(appLocale === "ko" ? "첨부 파일은 현재 실행이 끝난 뒤 보낼 수 있습니다. 작성창에 보관합니다." : "Attachments can be sent after the current run settles. They remain in the composer.");
        return;
      }
      if (!busy) runChatIdRef.current = chatId;
      if (attachmentSnapshot.length === 0) {
        preserveFollowup(chatId);
        return;
      }
      // Files ride as an immutable chat-file snapshot of this conversation. The queued direction starts as the next
      // turn, where Main validates the group and gives the model the file paths and images (service.ts fileGroupId).
      try {
        const fileBridge = chatFilesBridge();
        if (!fileBridge) throw new Error("chat file bridge unavailable");
        const snapshot = await fileBridge.snapshot({
          chatId,
          files: attachmentSnapshot.map((item) => ({ grant: item.grant, name: item.name, mediaType: item.mediaType,
            size: item.size, kind: item.kind === "image" ? "file" : item.kind })),
        });
        oneChatFileGroupsRef.current.set(snapshot.groupId, snapshot.files.map((file) => chatFileItem(file, "user-attachment")));
        const withFiles = explicitValue || tFor(appLocale, "one.shell.composer.attachment_prompt",
          { n: attachmentSnapshot.length, s: attachmentSnapshot.length === 1 ? "" : "s" });
        preserveFollowup(chatId, {}, { groupId: snapshot.groupId, prompt: appendChatFileMarker(withFiles, snapshot.groupId) });
        clearAttachmentDrafts({ preserveSubmittedPreviews: true });
      } catch {
        setAttachmentError(appLocale === "ko" ? "첨부를 저장하지 못했어요. 작성창에 그대로 있어요." : "The attachment could not be saved. It stays in the composer.");
      }
      return;
    }
    const canContinueInPlace = Boolean(
      selected?.chatId && ["partial", "completed", "failed"].includes(selected.canonicalStatus ?? ""),
    );
    if (selected && (!selected.chatId || (!selected.truth.mayStartExecution && !canContinueInPlace))) {
      setError(null);
      // A refused request is never a reason to start a recovery turn (it would answer the task's older request in
      // place of this one): a saved send is shown as not sent; a fresh one stays in the composer with one line.
      if (resume) { holdFirstSend(resume.chatId, resume.intentId, "refused"); return; }
      setActionNotice(appLocale === "ko"
        ? "이 작업은 지금 상태로는 이어서 실행할 수 없어 보내지 않았어요. 글은 작성창에 그대로 있어요."
        : "This task cannot continue in its current state, so nothing was sent. Your text is still in the composer.");
      return;
    }
    // PRD §4.14 — 제안 카드가 떠 있는 동안 사용자가 평상어로 답하면 **조용히 버려졌다.**
    // 버리지 않는다: 만료된 제안이면 그 사실을 말하고 이번 입력을 그대로 진행시키고,
    // 아직 살아 있는 제안이면 왜 지금 못 받는지 한 줄로 답한다.
    if (!resume && teamPreflight && isOneTeamPreflightPendingStatus(teamPreflight.status)) {
      const expired = isOneTeamPreflightExpired(teamPreflight);
      if (!expired) {
        setError(appLocale === "ko"
          ? "위 제안에 먼저 답해 주세요. 진행하거나 취소하면 이 메시지를 이어서 보낼 수 있어요."
          : "Answer the proposal above first. Once you continue or cancel it, this message will go through.");
        return;
      }
      // 만료된 카드는 더 이상 관문이 아니다. 화면에서 내리고 사용자의 문장을 살린다.
      setTeamPreflight(null);
      setError(appLocale === "ko"
        ? "이전 팀 제안은 시간이 지나 만료됐습니다. 방금 보낸 내용으로 계속합니다."
        : "The earlier team proposal expired. Continuing with what you just sent.");
    }
    let unsupportedInputMessage: string | null = null;
    let releaseParentReadiness!: () => void;
    const parentReadiness = new Promise<void>(resolve => { releaseParentReadiness = resolve; });
    if (currentSubmitChatId) preflightSubmissionRef.current = { submissionId: preflightSubmissionId, chatId: currentSubmitChatId, ready: parentReadiness };
    const prepareOrRun = async (
      chatId: string,
      taskId: string | null,
      taskVersion: number | null,
      taskIntent: "task" | "conversation",
    ) => {
      setSubmissionBusy(true);
      setError(null);
      preflightSubmissionRef.current = { submissionId: preflightSubmissionId, chatId, ready: parentReadiness };
      let preparedAttachments: PreparedOneAttachments | null = null;
      let runPrompt = value;
      let awaitingProposal = false;
      let runOutcome: OneRunStartOutcome | null = null;
      // Resolve new-chat intent in Main before team preflight. A cold model can
      // miss the fast judgment budget, in which case the explicitly labeled
      // undecided result keeps the safe conversational default.
      // A group room runs under the lead model: its message goes straight to the lead / the member it names. No intent
      // judgement and no team preflight stand in front of it (each was model calls the owner never asked for, and a refused judgement
      // sent the text back to the composer).
      const leadRoomChat = taskforces.some((item) => item.chatId === chatId);
      const requestIntentPromise = taskIntent === "conversation" && attachmentSnapshot.length === 0 && !leadRoomChat
        ? api.oneRequestIntent.resolve(runPrompt, submissionRuntimeSelection).catch(() => null)
        : Promise.resolve(null);
      try {
        if (attachmentSnapshot.length > 0) {
          const fileBridge = chatFilesBridge();
          if (!fileBridge) throw new Error(appLocale === "ko" ? "Desktop 파일 연결을 사용할 수 없습니다." : "The Desktop file bridge is unavailable.");
          const snapshot = await fileBridge.snapshot({
            chatId,
            files: attachmentSnapshot.map((item) => ({
              grant: item.grant,
              name: item.name,
              mediaType: item.mediaType,
              size: item.size,
              kind: item.kind === "image" ? "file" : item.kind,
            })),
          });
          const chatFiles = snapshot.files.map((file) => chatFileItem(file, "user-attachment"));
          oneChatFileGroupsRef.current.set(snapshot.groupId, chatFiles);
          runPrompt = appendChatFileMarker(value, snapshot.groupId);
          setMessages((current) => current.map((message) => message.id === preflightId
            ? { ...message, files: undefined, chatFiles, chatFileGroupIds: [snapshot.groupId] }
            : message));
          const attachments: OneAttachmentPrepareItem[] = attachmentSnapshot.map((item) => ({
            grant: item.grant,
            displayName: item.name,
            claimedMediaType: item.mediaType,
            claimedSize: item.size,
          }));
          preparedAttachments = await api.oneAttachments.prepare({ chatId, userPrompt: runPrompt, attachments });
        }
        const submissionReceipt = await api.invoke.preflightSubmissionBegin({
          submissionId: preflightSubmissionId, chatId, userPrompt: runPrompt,
          ...(submissionRuntimeSelection ? { runtimeSelection: submissionRuntimeSelection } : {}),
          ...(resume ? { resume: true as const } : {}),
        });
        if (resume && submissionReceipt.submissionId === preflightSubmissionId && submissionReceipt.chatId === chatId
          && submissionReceipt.state !== "open") {
          // Main's own state of this send decides: bound = it already started (the transcript has it); reserved = Main
          // is starting it now (looked at again later); held/cancelled without a start = not sent, text kept.
          if (submissionReceipt.state === "bound") settleFirstSend(chatId, preflightSubmissionId);
          else if (submissionReceipt.state !== "reserved") holdFirstSend(chatId, preflightSubmissionId, "refused");
          return;
        }
        if (submissionReceipt.submissionId !== preflightSubmissionId
          || submissionReceipt.chatId !== chatId || submissionReceipt.state !== "open") {
          throw new Error("one_preflight_submission_receipt_mismatch");
        }
        setMessageReply(current => current === submittedReply ? null : current);
        releaseParentReadiness();
        if (leadRoomChat) {
          runOutcome = await startRun(
            chatId, taskId, taskVersion, runPrompt, "conversation",
            {
              attachments: preparedAttachments,
              recurrence: recurrenceSnapshot,
              overrides: overrideSnapshot,
              taskForceTargets: taskForceTargetSnapshot,
              runtimeSelection: submissionRuntimeSelection,
              preflightSubmissionId,
              userAlreadyShown: true,
              ...(resume ? { permissionMode: submissionPermission } : {}),
            },
          );
          // The room's lead owns the run: no parent run is ever bound to this submission, and an open one refused every later send of the room
          // ("one_preflight_chat_pending", the waiting row) until it went stale or the app restarted. Taking it back here is Main's hold.
          if (runOutcome?.status === "started" || runOutcome?.status === "reconciled") {
            await api.invoke.preflightSubmissionHold(preflightSubmissionId).catch(() => null);
          }
          settleFirstSendOutcome(chatId, preflightSubmissionId, runPrompt, runOutcome);
          return;
        }
        const mainIntent = await requestIntentPromise;
        const resolvedIntent = preparedAttachments
          || taskIntent === "task"
          || recurrenceSnapshot
          || mainIntent?.intent === "task"
          || classifyOneRequestIntent(runPrompt) === "task"
          ? "task"
          : "conversation";
        /*
         * 단톡방은 그 자체가 "여럿이 있는 자리"다. 그런데 편성 조건에 방의
         * 존재가 없어서, 칩을 일일이 붙이지 않으면 3명짜리 방에서도 One 혼자
         * 답했다. 방에 살아 있는 팀원이
         * 있으면 그 방의 말은 팀의 일이다.
         */
        const taskforceForChat = taskforces.find((item) => item.chatId === chatId) ?? null;
        const taskforceMemberIds = taskforceForChat
          ? taskforceForChat.memberAgentIds.filter((agentId) => {
            const member = oneOrgState?.members.find((item) => item.installedAgentId === agentId);
            return Boolean(member) && !member?.archivedAt
              && member?.statusKind !== "locked" && member?.statusKind !== "failed";
          })
          : [];
        const explicitTeamRequest = taskForceTargetSnapshot.length > 0
          || overrideSnapshot.sessionRouting
          || taskforceMemberIds.length > 0;
        // Ordinary conversation must never pass through adaptive-team
        // preparation. That subsystem materializes a canonical Task as soon as
        // it finds a team need; running it speculatively made greetings and
        // quick answers appear under Work even when the authoritative intent
        // verdict was `conversation`.
        if (resolvedIntent === "conversation" && !explicitTeamRequest) {
          runOutcome = await startRun(
            chatId,
            taskId,
            taskVersion,
            runPrompt,
            "conversation",
            {
              attachments: preparedAttachments,
              recurrence: recurrenceSnapshot,
              overrides: overrideSnapshot,
              taskForceTargets: taskForceTargetSnapshot,
              runtimeSelection: submissionRuntimeSelection,
              preflightSubmissionId,
              userAlreadyShown: true,
              ...(resume ? { permissionMode: submissionPermission } : {}),
            },
          );
          settleFirstSendOutcome(chatId, preflightSubmissionId, runPrompt, runOutcome);
          return;
        }
        // Taskforce conversations intentionally keep /one?chat=... so the
        // room remains stable. Execution identity is separate: the shared
        // admission helper reads the canonical Task once immediately before
        // Main preflight and carries that exact id/version into the run. If a
        // second drift occurs, Main's strict CAS guard rejects it and the
        // outer recovery restores this exact draft and attachments.
        const admissionBinding: OneSubmitTaskBinding = { chatId, taskId, taskVersion, taskIntent: resolvedIntent };
        const { binding: preparedBinding, prepared } = await prepareOneTeamPreflightForSubmit(api, admissionBinding, {
          userPrompt: runPrompt,
          permission: submissionPermission === "read" ? "read" : "write",
          ...(preparedAttachments ? { attachmentRef: preparedAttachments.ref } : {}),
          ...(submissionRuntimeSelection ? { runtimeSelection: submissionRuntimeSelection } : {}),
          ...((() => {
            // 이번 턴에 지정한 팀원이 우선이고, 없으면 방의 팀원이 기본이다.
            // ★수리 — 예전에는 local 칩만 남기고 Hub 대여 좌석 칩을
            // 버렸다. 그래서 허브 좌석만 앉은 방은 "이번 턴 지정"이 통째로
            // 비고 One 혼자 실행됐다. 좌석의 설치행 id 로 되돌려 함께 보낸다.
            const chipIds = taskForceTargetSnapshot
              .map((target) => {
                if (target.source === "local" && target.entityKind === "agent") return target.agentId;
                if (target.source === "hub") {
                  return availableAgents.find((item) => item.slug === target.slug)?.id ?? "";
                }
                return "";
              })
              .filter(Boolean);
            const requestedAgentIds = chipIds.length > 0 ? chipIds : taskforceMemberIds;
            return requestedAgentIds.length > 0
              ? { requestedAgentIds, requestedAgentIdsSource: chipIds.length > 0 ? "turn" as const : "room" as const }
              : {};
          })()),
          ...(overrideSnapshot.sessionRouting ? { dynamicTeamRequested: true } : {}),
        });
        if (prepared.kind === "input_unsupported") {
          unsupportedInputMessage = appLocale === "ko"
            ? "현재 로컬 실행 환경에서는 이미지 입력을 처리할 수 없습니다."
            : "The current local runtime does not support image input.";
          throw Object.assign(new Error(unsupportedInputMessage), { code: prepared.code });
        }
        if (prepared.kind === "not_required") {
          runOutcome = await startRun(
            chatId,
            preparedBinding.taskId,
            preparedBinding.taskVersion,
            runPrompt,
            preparedBinding.taskIntent,
            {
              attachments: preparedAttachments,
              recurrence: recurrenceSnapshot,
              overrides: overrideSnapshot,
              taskForceTargets: taskForceTargetSnapshot,
              runtimeSelection: submissionRuntimeSelection,
              preflightSubmissionId,
              userAlreadyShown: true,
              ...(resume ? { permissionMode: submissionPermission } : {}),
            },
          );
          settleFirstSendOutcome(chatId, preflightSubmissionId, runPrompt, runOutcome);
          return;
        }
        if (preparedAttachments) {
          preparedAttachments = await api.oneAttachments.bindToTeam({
            ref: preparedAttachments.ref,
            proposalId: prepared.proposal.proposalId,
            chatId,
          });
        }
        setTeamPreflight(prepared.proposal);
        const pendingPrompt: PendingTeamPrompt = {
          proposalId: prepared.proposal.proposalId,
          preflightSubmissionId,
          text: runPrompt,
          attachments: preparedAttachments,
          recurrence: recurrenceSnapshot,
          overrides: overrideSnapshot,
          taskForceTargets: taskForceTargetSnapshot,
          runtimeSelection: submissionRuntimeSelection,
        };
        setPendingTeamPrompt(pendingPrompt);
        awaitingProposal = true;
        oneTranscriptRevisionRef.current += 1;
        setMessages((current) => [
          ...current.filter((item) => item.id !== "one-live-response"),
        ]);
        setPreflightPrompt(null);
        scrollToLatest();
        await autoStartTeamPreflight(prepared.proposal, pendingPrompt, true);
      } catch (cause) {
        if (preflightSubmissionRef.current?.submissionId === preflightSubmissionId) {
          await api.invoke.preflightSubmissionHold(preflightSubmissionId).catch(() => null);
        }
        if (preparedAttachments) {
          await api.oneAttachments.discard({ ref: preparedAttachments.ref }).catch(() => ({ discarded: false }));
        }
        throw cause;
      } finally {
        releaseParentReadiness();
        setSubmissionBusy(false);
        // A queued start belongs to Main's send queue, which starts it later under this open submission: holding it
        // here made that later start fail one_preflight_submission_changed.
        if (!awaitingProposal && !runIdRef.current && runOutcome?.status !== "queued") {
          await api.invoke.preflightSubmissionHold(preflightSubmissionId).catch(() => null);
        }
        if (preflightSubmissionRef.current?.submissionId === preflightSubmissionId) {
          preflightSubmissionRef.current = null;
        }
        // Preparation ended without a run (refused, failed, or waiting on a
        // team decision): instructions queued behind it go back to the composer
        // instead of lingering as a "next" that has nothing to follow.
        if (!runIdRef.current && pendingSteersRef.current.length > 0) {
          const orphaned = pendingSteersRef.current;
          pendingSteersRef.current = [];
          const orphanIds = new Set(orphaned.map((item) => item.id));
          setQueuedSteers((current) => current.filter((item) => !orphanIds.has(item.id)));
          setComposer((current) => [current, ...orphaned.map((item) => item.text)].filter(Boolean).join("\n"));
        }
      }
    };
    /*
     * ★The composer empties and the saved send appears in one synchronous step (one-first-send-outbox). Main records
     *   the message only when its run starts — seconds later in a room (intent judgment, team preflight, planner). A
     *   reload in that window deleted it without a trace (release peer, dev instance of af6ca162, twice: no admission,
     *   no pending send, no chat row). From here on the text survives reload, crash and relaunch, and Main's receipts
     *   decide whether it resumes once or is shown as not sent.
     */
    const firstSendChatId = selected?.chatId && !homeTransitionPendingRef.current && selectedTaskIdRef.current === selected.taskId
      ? selected.chatId
      : conversation && !homeTransitionPendingRef.current && selectedConversationIdRef.current === conversation.id
        ? conversation.id : null;
    if (resume && firstSendChatId !== resume.chatId) {
      // The room is not settled on screen as an existing conversation yet: never let a resume create a new chat.
      releaseParentReadiness();
      if (preflightSubmissionRef.current?.submissionId === preflightSubmissionId) preflightSubmissionRef.current = null;
      sessionFirstSendIdsRef.current.delete(resume.intentId);
      return;
    }
    const currentGoalSnapshot = currentOneGoalOverride(overrideSnapshot, goalControlEpochRef.current);
    const firstSend: FirstSendEntry = resume ?? {
      intentId: preflightSubmissionId, surface: "one", chatId: firstSendChatId,
      userPrompt: value, createdAt: new Date().toISOString(),
      // A fresh conversation is ready only once it exists with its workspace and model pin (see below).
      ready: firstSendChatId !== null, replayable: attachmentSnapshot.length === 0,
      choices: {
        ...(submissionRuntimeSelection ? { runtimeSelection: submissionRuntimeSelection } : {}),
        permission: submissionPermission,
        overrides: {
          ...(currentGoalSnapshot.goalMode ? { goalMode: true } : {}),
          ...(overrideSnapshot.planMode ? { planMode: true } : {}),
          ...(overrideSnapshot.fastMode ? { fastMode: true } : {}),
          ...(overrideSnapshot.sessionRouting ? { sessionRouting: true } : {}),
        },
        taskForceTargets: taskForceTargetSnapshot,
      },
    };
    if (!resume) {
      try {
        saveFirstSend(window.localStorage, firstSend);
      } catch {
        // Not durable means not sent: the draft stays exactly where it is.
        releaseParentReadiness();
        if (preflightSubmissionRef.current?.submissionId === preflightSubmissionId) preflightSubmissionRef.current = null;
        setActionNotice(appLocale === "ko"
          ? "보낸 글을 이 기기에 보관하지 못해 보내지 않았습니다. 글은 작성창에 그대로 있습니다. 저장 공간을 확인한 뒤 다시 보내 주세요."
          : "The message could not be kept on this device, so it was not sent. Your text is still in the composer; check storage and send it again.");
        return;
      }
      setComposer("");
      setTurnOverrides({});
      setTurnAgentIds(activeTaskforceAgentIds);
      setAgentPickerOpen(false);
      setComposerMenu(null);
      clearAttachmentDrafts({ preserveSubmittedPreviews: true });
    }
    if (restoredDraftAtSubmit?.chatId === firstSend.chatId) {
      for (const [id, prior] of restoredRuntimeSubmissionsRef.current) {
        if (prior.intentId === restoredDraftAtSubmit.intentId) restoredRuntimeSubmissionsRef.current.delete(id);
      }
      restoredRuntimeSubmissionsRef.current.set(preflightSubmissionId, { chatId: restoredDraftAtSubmit.chatId, intentId: restoredDraftAtSubmit.intentId });
    }
    liveFirstSendIdsRef.current.add(preflightSubmissionId);
    sessionFirstSendIdsRef.current.add(preflightSubmissionId);
    // The send is being sent now: it no longer waits, so its wait line and Stop go (a Stop that "takes the message back" while the send goes
    // through would be a false confirmation). If Main says an earlier message is still being prepared, the catch below sets the wait again.
    if (resume?.waiting) { try { firstSendWentLive(window.localStorage, "one", firstSend.chatId, preflightSubmissionId); } catch { /* the Stop re-checks when pressed */ } }
    showFirstSends(firstSend.chatId);
    freshChatSubmissionPendingRef.current = !(
      (selected?.chatId && !homeTransitionPendingRef.current && selectedTaskIdRef.current === selected.taskId)
      || (conversation && !homeTransitionPendingRef.current && selectedConversationIdRef.current === conversation.id)
    );
    // Commit the request before any attachment, intent, team, or runtime work
    // begins. The user now sees a truthful "Preparing execution" phase rather
    // than the prior answer's stale, falsely-live Activity.
    const preflightId = firstSendRowId(preflightSubmissionId);
    const preflightStartedAt = Date.now();
    const sentChatId = freshChatSubmissionPendingRef.current ? null : (conversation?.id ?? selected?.chatId ?? null);
    flushSync(() => {
      setPreflightPrompt({ id: preflightId, text: value, startedAt: preflightStartedAt });
      // 보낸 방은 내 말풍선과 같은 커밋에서 목록 맨 위로 간다(준비 단계가 몇 초 걸려도).
      if (sentChatId) setSessionActivityBumps((current) => ({ ...current, [sentChatId]: new Date(preflightStartedAt).toISOString() }));
      setActivityStateRunId(null);
      setActivity(initialOneActivityState());
      setRunStartedAt(null);
      setSurface(null);
      setReceipt(null);
      oneTranscriptRevisionRef.current += 1;
      setMessages((current) => current.some((item) => item.id === preflightId) ? current : [
        ...current.filter((item) => item.id !== "one-live-response"),
        {
          id: preflightId,
          role: "user",
          text: value,
          ...(sentChatId ? { chatId: sentChatId } : {}),
          // Optimistic rows carry the local send time so the run that follows
          // can be anchored after them before the durable row ever loads.
          createdAt: new Date().toISOString(),
          // 보낸 즉시 대화에 남는다 — 미리보기가 사라지고 텍스트만 남던 자리.
          images: attachmentSnapshot.filter((a) => a.kind === "image" && a.previewUrl).map((a) => a.previewUrl as string),
          files: attachmentSnapshot.map((a) => ({ name: a.name, kind: a.kind })),
        },
      ]);
      setSubmissionBusy(true);
    });
    scrollToLatest();
    let freshCreatedChatId: string | null = null;
    const recoverFreshCreatedChatDraft = (notice: string) => {
      if (!freshCreatedChatId || navigationEpochRef.current !== submissionNavigationEpoch) return;
      setSubmissionBusy(false);
      setPreflightPrompt(null);
      setMessages((current) => current.filter((item) => item.id !== preflightId));
      setComposer((current) => {
        if (!current.trim()) return value;
        if (current === value) return current;
        return `${value}\n${current}`;
      });
      setTurnOverrides(currentOneGoalOverride(overrideSnapshot, goalControlEpochRef.current));
      setTurnAgentIds(turnAgentIds);
      if (attachmentSnapshot.length > 0) {
        const restored = attachmentSnapshot.map((item) => ({ ...item, previewUrl: null }));
        attachmentDraftsRef.current = restored;
        setAttachmentDrafts(restored);
      }
      // The exact draft is back in the composer: the saved copy would show the same text a second time.
      settleFirstSend(firstSend.chatId, preflightSubmissionId);
      setActionNotice(notice);
    };
    try {
      if (selected?.chatId && !homeTransitionPendingRef.current && selectedTaskIdRef.current === selected.taskId) {
        // A result is one turn in this conversation, not a reason to fork a new
        // chat. Reusing the same chatId also reuses the provider CLI session.
        await prepareOrRun(selected.chatId, selected.taskId, selected.canonicalVersion, "task");
        return;
      }
      if (conversation && !homeTransitionPendingRef.current && selectedConversationIdRef.current === conversation.id) {
        await resolveActivationConcern(conversation.id);
        await prepareOrRun(conversation.id, null, null, "conversation");
        return;
      }
      let chat = await api.chats.create({
        title: value.split(/\r?\n/)[0].slice(0, 72),
        taskMode: "conversation",
        originSurface: "one",
      });
      if (!chat?.id || chat.originSurface !== "one") {
        throw new Error("fresh_chat_receipt_mismatch");
      }
      freshCreatedChatId = chat.id;
      // The saved send now belongs to this conversation (a reload lands here through the replaced URL below).
      try { moveFirstSendToChat(window.localStorage, "one", preflightSubmissionId, chat.id); firstSend.chatId = chat.id; }
      catch { /* It stays in the "new" slot and is handed back to the composer there. */ }
      preflightSubmissionRef.current = { submissionId: preflightSubmissionId, chatId: chat.id, ready: parentReadiness };
      // A later "New conversation" action owns navigation. An older async
      // submission may still finish preparing, but it must not pull the UI
      // back to its chat or restore that chat as the active composer target.
      if (navigationEpochRef.current === submissionNavigationEpoch) {
        homeTransitionPendingRef.current = false;
        pendingNewChatDraftCarryRef.current = { chatId: chat.id, navigationEpoch: submissionNavigationEpoch };
        setConversation(chat);
        selectedConversationIdRef.current = chat.id;
        // 화면에는 이미 이 대화의 첫 턴이 떠 있다(낙관적 렌더). 소유를 지금 넘겨 두지
        // 않으면 곧 도착할 빈 히스토리가 그 턴을 지운다.
        shownThreadChatIdRef.current = chat.id;
        // The exported Electron renderer cannot rely on App Router fetching an
        // RSC payload for a query-only transition. In that build
        // router.replace falls back to a full document reload, destroying
        // the optimistic text/photo before Main has persisted the turn. This
        // is the same /one document, so update its query in-place and notify
        // Next's history listener without replacing the renderer process.
        if (!embedded) {
          const nextLocation = `/one?chat=${encodeURIComponent(chat.id)}`;
          window.history.replaceState(window.history.state, "", nextLocation);
          window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
        }
      }
      if (workspaceGrant) {
        await api.workspace.set(chat.id, workspaceGrant);
        const persistedPath = await api.workspace.get(chat.id);
        if (persistedPath !== workspaceGrant.path) {
          throw new Error("fresh_chat_workspace_receipt_mismatch");
        }
      }
      if (submissionRuntimeSelection) {
        try {
          const pinned = await api.chats.setRuntimeSelection(chat.id, submissionRuntimeSelection);
          const receipt = pinned?.runtimeSelection;
          if (
            !pinned
            || pinned.id !== chat.id
            || !runtimeSelectionReceiptMatches(submissionRuntimeSelection, receipt)
          ) {
            throw new Error("Desktop did not acknowledge the fresh chat runtime selection");
          }
          const receiptRuntime = oneRuntimeInventory.find((runtime) => runtimeMatchesSelection(runtime, receipt))
            ?? (oneRuntime && runtimeMatchesSelection(oneRuntime, receipt) ? oneRuntime : undefined);
          if (!receiptRuntime) throw new Error("Desktop acknowledged an unavailable fresh chat runtime");
          submissionRuntimeSelection = receipt;
          chat = pinned;
          // The pin is saved for this chat even if the owner has since opened
          // another conversation or a new draft. Only the current view may
          // project that receipt into its composer and global preference.
          const freshPinViewIsCurrent = () => refreshAllMountedRef.current && navigationEpochRef.current === submissionNavigationEpoch
            && !homeTransitionPendingRef.current && selectedTaskIdRef.current === null
            && selectedConversationIdRef.current === pinned.id;
          if (freshPinViewIsCurrent()) {
            oneRuntimeReadGenerationRef.current += 1;
            setConversation((current) => freshPinViewIsCurrent() && current?.id === pinned.id ? pinned : current);
            setActiveThreadChat(current => freshPinViewIsCurrent() ? pinned : current);
            setOneRuntime(current => freshPinViewIsCurrent() ? {
              ...withOneRuntimeSelection(
                { ...receiptRuntime, active: true, longContextEnabled: receipt.kind === "byok"
                  ? Boolean(receipt.longContext) : receipt.longContext ?? receiptRuntime.longContextEnabled },
                receipt.model ?? null,
                receipt.effort ?? null,
              ),
              effort: receipt.effort ?? null,
            } : current);
            setOneRuntimePinned(current => freshPinViewIsCurrent() ? true : current);
            oneRuntimeOwnerChatIdRef.current = chat.id;
            writeStoredOneRuntimeSelection(receipt);
          }
        } catch {
          // The empty chat already exists and is now the visible recovery
          // target, but no invocation may start without the exact pin receipt.
          recoverFreshCreatedChatDraft(appLocale === "ko"
            ? "새 대화는 열렸지만 모델 선택을 저장하지 못해 실행하지 않았습니다. 이 대화에서 모델을 다시 고른 뒤 보내 주세요."
            : "The new conversation is open, but its model selection was not saved, so nothing ran. Choose the model again in this conversation and resend.");
          return;
        }
      }
      // Workspace and model pin are durable: a resume after a reload may now run exactly this conversation.
      try { patchFirstSend(window.localStorage, "one", chat.id, preflightSubmissionId, { ready: true }); } catch { /* resumes as not sent */ }
      await resolveActivationConcern(chat.id);
      await prepareOrRun(chat.id, null, null, "conversation");
    } catch (cause) {
      freshChatSubmissionPendingRef.current = false;
      setSubmissionBusy(false);
      setPreflightPrompt(null);
      if (resume) {
        // After a reload nothing is moved into the composer the owner may be typing in, and no recovery turn starts.
        if (runIdRef.current) return; // its run started; that run reports its own outcome
        setMessages((current) => current.filter((item) => item.id !== preflightId));
        if (isOneSendOwnedElsewhere(cause)) return; // the window that has it finishes it
        if (isPreviousOneSendPending(cause)) {
          // Another message of this room is still being prepared: this one waits (it shows the wait line) and is looked at again once it
          // settles. The look does not spend one of the resume tries: waiting is not a failed attempt.
          sessionFirstSendIdsRef.current.delete(resume.intentId);
          firstSendResumeTriesRef.current.set(resume.intentId, Math.max(0, (firstSendResumeTriesRef.current.get(resume.intentId) ?? 1) - 1));
          try { patchFirstSend(window.localStorage, "one", resume.chatId, resume.intentId, { waiting: true }); } catch { /* shown without the line */ }
          showFirstSends(resume.chatId);
          return;
        }
        holdFirstSend(resume.chatId, resume.intentId, "refused");
        setActionNotice(appLocale === "ko"
          ? "새로고침 전에 보낸 메시지를 이어서 보내지 못했어요. 글은 대화에 남아 있어요 — 다시 보내기를 눌러 주세요."
          : "The message sent before the reload could not be continued. Its text is still in the conversation; press Send again.");
        return;
      }
      if (isPreviousOneSendPending(cause) && !runIdRef.current) {
        // Main still prepares an earlier message of this room (another window, or one sent just before). That is a
        // state, not a fault: the text stays in the conversation as not sent, with a one-tap resend, and no
        // operational recovery turn starts (release peer: the refusal became recovery run 14815f00 and
        // the owner's resent text was never saved).
        setMessages((current) => current.filter((item) => item.id !== preflightId));
        if (attachmentSnapshot.length > 0) {
          // Files are not kept for a later send (they are not stored): the words and the files go back to the composer, said plainly.
          const restored = attachmentSnapshot.map((item) => ({ ...item, previewUrl: null }));
          attachmentDraftsRef.current = restored;
          setAttachmentDrafts(restored);
          setComposer(value);
          settleFirstSend(firstSend.chatId, preflightSubmissionId);
          setActionNotice(appLocale === "ko"
            ? "이전 메시지를 아직 준비하는 중이라, 이 메시지와 첨부를 작성창에 되돌려 두었어요."
            : "An earlier message is still being prepared, so this message and its files are back in the composer.");
          setError(null);
          return;
        }
        // The text waits for its turn and sends itself the moment the room is free: still saved (it survives a reload), one wait line,
        // and a Stop. Nothing for the owner to press (the resume loop below looks again every few seconds).
        try { patchFirstSend(window.localStorage, "one", firstSend.chatId, preflightSubmissionId, { waiting: true }); } catch { /* the saved send resumes as before */ }
        sessionFirstSendIdsRef.current.delete(preflightSubmissionId);
        showFirstSends(firstSend.chatId);
        setError(null);
        return;
      }
      if (freshCreatedChatId && !runIdRef.current) {
        recoverFreshCreatedChatDraft(unsupportedInputMessage ?? (appLocale === "ko"
          ? "새 대화는 열렸지만 실행 준비를 저장하고 확인하지 못해 아무 작업도 시작하지 않았습니다. 입력과 첨부는 이 대화에 복원했습니다. 다시 시도해 주세요."
          : "The new conversation is open, but its setup could not be saved and verified, so nothing ran. Your draft and attachments were restored here; try again."));
        return;
      }
      // Preparing an attachment failed before an invocation exists. Recovering
      // an unrelated prior run here silently changes the prompt, model, and
      // permission the user sees. Keep the exact draft retryable instead.
      if (attachmentSnapshot.length > 0 && isOneAttachmentPreparationFailure(cause)) {
        const restored = attachmentSnapshot.map((item) => ({ ...item, previewUrl: null }));
        attachmentDraftsRef.current = restored;
        setAttachmentDrafts(restored);
        setAttachmentError(appLocale === "ko"
          ? "첨부를 준비하지 못했습니다. 파일은 전송되지 않았습니다. 다시 시도해 주세요."
          : "The attachment was not sent. Prepare it again and retry.");
        setComposer(value);
        settleFirstSend(firstSend.chatId, preflightSubmissionId);
        return;
      }
      /*
       * ★여기까지 왔다는 것은 **실행이 시작되지 않았다**는 뜻이다. 그러면 사용자의
       * 글과 사진은 어디에도 없다 — Main 은 실행에 들어가야 그 턴을 저장하고(
       * mcp/client.ts persistUserMessage), 화면의 낙관적 줄은 메모리에만 있어서
       * 다음 기록 새로고침에 사라진다.
       *
       * 사용자 실사용: "내가 보낸 메세지가 자꾸 없어진다 사진도 없어지고".
       * 위 두 갈래(새 대화 실패·첨부 준비 실패)만 초안을 되돌려 주고, **그 외 전부**는
       * 아무것도 되돌리지 않았다. 실행 전에 던지는 길은 그 둘 말고도 많다 —
       * 팀 preflight, 워크스페이스 영수증, IPC, 그리고 Main 이 저장 전에 던지는 모든 것.
       *
       * 실패는 사용자가 쓴 것을 없앨 이유가 아니다. 되돌려 주고, 화면에서도 그 줄을
       * 지운다 — 기록에 없는 줄을 남겨 두면 "보냈다"고 읽히고 새로고침 때 또 사라진다.
       */
      if (!runIdRef.current) {
        setMessages((current) => current.filter((item) => item.id !== preflightId));
        setComposer((current) => {
          if (!current.trim()) return value;
          if (current === value) return current;
          return `${value}\n${current}`;
        });
        if (attachmentSnapshot.length > 0) {
          const restored = attachmentSnapshot.map((item) => ({ ...item, previewUrl: null }));
          attachmentDraftsRef.current = restored;
          setAttachmentDrafts(restored);
        }
        setTurnOverrides(currentOneGoalOverride(overrideSnapshot, goalControlEpochRef.current));
        setTurnAgentIds(turnAgentIds);
        settleFirstSend(firstSend.chatId, preflightSubmissionId);
      }
      /*
       * ★되돌려 주는 것만으로는 부족하다 — **왜 안 갔는지**도 말해야 한다.
       *
       *   위 두 갈래(새 대화 실패·첨부 준비 실패)만 문구를 냈고, **그 밖의 전부**는
       *   글만 조용히 작성창으로 돌아왔다. 사용자 입장에서는 보낸 글이 되돌아온 것과
       *   아무 일도 안 일어난 것이 구별되지 않는다.
       *   the product rule: "아무것도 안떠서 되는지 안 되는지 알 수 없잖아".
       *
       *   `setError` 는 이 화면에서 **한 번도 그려지지 않는 상태**였다(설정만 하고 읽는
       *   자리가 없다). 그래서 이미 화면에 그려지는 actionNotice 로 낸다.
       */
      const raw = failureMessage(cause);
      const refusalLine = sendRefusalLine(cause, appLocale === "ko" ? "ko" : "en");
      if (refusalLine) {
        // A refusal code with its own line (read-only room, no member left, empty message): the line names why, the text stays in the composer.
        setActionNotice(refusalLine);
        setError(null);
        return;
      }
      const controlFailure = goalAdmissionControlFailure(cause, appLocale === "ko");
      if (unsupportedInputMessage) {
        setActionNotice(unsupportedInputMessage);
        return;
      }
      if (cause instanceof OneSubmitPreflightError && cause.code === "stale_binding") {
        setActionNotice(appLocale === "ko"
          ? "작업 연결 정보를 갱신하지 못해 실행하지 않았습니다. 입력과 첨부는 작성창에 보존했습니다. 작업을 확인한 뒤 다시 보내 주세요."
          : "The task connection could not be refreshed, so nothing started. Your text and attachments are preserved in the composer. Check the task, then send again.");
        setError(null);
        return;
      }
      if (cause instanceof OneSubmitPreflightError) {
        // Every automatic path (Goal steer bypass, judge fallback, one rebind)
        // already ran in the shared helper. Name the exact cause and next step.
        setActionNotice(oneSubmitPreflightNotice(cause.code, appLocale === "ko"));
        setError(null);
        return;
      }
      setActionNotice(
        controlFailure?.message ?? (isChatBusyFailure(cause)
          // 엔진이 이미 "무엇을 하면 되는지"까지 담아 보낸 문장이다. 덮어쓰지 않는다.
          ? raw
          : (() => {
            // Owner text only (shared/owner-visible-activity-text.ts): a typed code never reaches the composer; it stays in
            // the log. W7 ca1724ea showed "보내지 못했습니다: native_gui_activation_prerequisites_missing" here.
            const reason = raw ? ownerFailureReasonOrNull(raw, appLocale === "ko" ? "ko" : "en") : null;
            if (raw && !reason) console.warn("[one-send] not sent:", raw);
            return appLocale === "ko"
              ? `보내지 못했습니다${reason ? `: ${reason}` : "."} 글과 첨부는 작성창에 그대로 있습니다 — 다시 보내 주세요.`
              : `The message was not sent${reason ? `: ${reason}` : "."} Your text and attachments are still in the composer; send it again.`;
          })()),
      );
      /*
       * ★No operational recovery turn for a request refused before it started (release peer; production
       *   Yotube 8f3e09ee 04:00Z, run bc515c4b). The refused request is not in Main's transcript — it is back in the
       *   composer — so a recovery turn could only read the room's older task and answered "the original work is
       *   done, nothing is left" in its place. The owner's exact request stays with the owner instead.
       */
      setError(null);
    } finally {
      releaseParentReadiness();
      if (preflightSubmissionRef.current?.submissionId === preflightSubmissionId) preflightSubmissionRef.current = null;
      liveFirstSendIdsRef.current.delete(preflightSubmissionId);
      showFirstSends(firstSend.chatId);
    }
  }, [shownRestoredRuntimeDraft, messageReply, activeTaskforce, discussion.refresh, oneProfile, activeTaskforceAgentIds, autoStartTeamPreflight, busy, clearAttachmentDrafts, conversation, appLocale, normalizedLocale, onePermission, oneRuntimeInventory, oneRuntimeSelection, orchestrationTargetForAgentId, reconcileUncertainPreflightSteer, resolveActivationConcern, router, scrollToLatest, selected, startRun, pendingTeamPrompt, teamPreflight, teamPreflightBusy, turnAgentIds, turnOverrides, workspaceGrant]);
  submitTextRef.current = submit;

  // The first message the New chat start screen held for this Agent Chat (F-D6): sent once, by the same send a typed message takes, when the room has loaded and is idle.
  const startPromptSentRef = useRef<string | null>(null);
  const startPrompt = embed?.startPrompt ?? null;
  useEffect(() => {
    if (!startPrompt || !embed || !loaded || !conversation || busy) return;
    if (activeThreadChatId !== embed.chatId || startPromptSentRef.current === embed.chatId) return;
    startPromptSentRef.current = embed.chatId;
    if (claimFirstMessageSend(embed.chatId)) void submitTextRef.current?.(startPrompt);
  }, [startPrompt, embed, loaded, conversation, busy, activeThreadChatId]);

  /*
   * ★A send Main never took survives a reload (one-first-send-outbox). When its room is open again, Main's receipts
   *   decide: taken -> the saved copy goes; never received -> it resumes exactly once, with the choices it was sent
   *   with; refused, interrupted mid-setup or older than the resume window -> it stays in the transcript as not sent,
   *   with a one-tap resend. Never a second run on an unknown answer, never a recovery turn.
   */
  const firstSendResumeTriesRef = useRef(new Map<string, number>());
  const firstSendResumeAtRef = useRef(new Map<string, number>());
  const firstSendResumeRunningRef = useRef(false);
  const resumeFirstSendsRef = useRef<(chatId: string) => Promise<void>>(async () => undefined);
  resumeFirstSendsRef.current = async (chatId: string) => {
    const api = ipc();
    if (!api || activeThreadChatIdRef.current !== chatId || firstSendResumeRunningRef.current) return;
    firstSendResumeRunningRef.current = true;
    showFirstSends(chatId);
    try {
      await resumeFirstSends({
        entries: () => readFirstSends(window.localStorage, "one", chatId),
        isLive: (intentId) => liveFirstSendIdsRef.current.has(intentId),
        isOwnSession: (intentId) => sessionFirstSendIdsRef.current.has(intentId),
        blocked: () => Boolean(runIdRef.current || preflightSubmissionRef.current || teamPreflightBusy),
        admission: (runId) => api.invoke.admission(runId),
        stillOpen: () => activeThreadChatIdRef.current === chatId,
        uncertainRunId: () => readOneUncertainAdmission(chatId)?.runId ?? null,
        clearUncertain: (runId) => clearOneUncertainAdmission(chatId, runId),
        chatActive: async () => (await api.invoke.activeChats()).includes(chatId),
        settle: (intentId) => settleFirstSend(chatId, intentId),
        hold: (intentId, reason) => holdFirstSend(chatId, intentId, reason),
        tries: (intentId) => firstSendResumeTriesRef.current.get(intentId) ?? 0,
        setTries: (intentId, tries) => { firstSendResumeTriesRef.current.set(intentId, tries); },
        lastTryAt: (intentId) => firstSendResumeAtRef.current.get(intentId) ?? 0,
        setLastTryAt: (intentId, at) => { firstSendResumeAtRef.current.set(intentId, at); if (firstSendResumeAtRef.current.size > 64) firstSendResumeAtRef.current.delete(firstSendResumeAtRef.current.keys().next().value as string); },
        resume: async (entry) => {
          // The look is over; the resumed submit owns the entry now (it is live until it settles).
          firstSendResumeRunningRef.current = false;
          await submitTextRef.current?.(entry.userPrompt, entry);
        },
        now: () => Date.now(),
      });
    } finally {
      firstSendResumeRunningRef.current = false;
    }
  };
  useEffect(() => {
    if (!activeThreadChatId) {
      setFirstSends([]);
      // A send captured before its fresh conversation existed never reached Main: its exact text goes back to the
      // home composer (unless the owner is already writing there).
      try {
        const orphan = readFirstSends(window.localStorage, "one", null)
          .find(entry => !liveFirstSendIdsRef.current.has(entry.intentId) && !sessionFirstSendIdsRef.current.has(entry.intentId));
        if (orphan && !(composerHandleRef.current?.getValue() ?? composerValueRef.current).trim()) {
          setComposer(orphan.userPrompt);
          removeFirstSend(window.localStorage, "one", null, orphan.intentId);
          setActionNotice(appLocale === "ko"
            ? "새 대화를 만들기 전에 끊겨 보내지 못한 메시지를 작성창에 되돌려 두었어요."
            : "A message interrupted before its new conversation existed is back in the composer.");
        }
      } catch { /* kept for the next look */ }
      return;
    }
    showFirstSends(activeThreadChatId);
    if (hydratedThreadChatId !== activeThreadChatId || busy || teamPreflightBusy) return;
    const chatId = activeThreadChatId;
    void resumeFirstSendsRef.current(chatId);
    // Main may still be admitting a recorded run; look again when this conversation changes (a store signal) and on one safety net, for as long as the send may still go out
    // (no 5 s loop). A send that waits for an earlier message keeps being looked at for the resume window (10 minutes), any other for 2.
    const lookedSince = Date.now();
    let timer: () => void = () => undefined;
    timer = watchChat(chatId, () => {
      const waitingWindowMs = readFirstSends(window.localStorage, "one", chatId).some(entry => entry.waiting && !entry.notSent) ? 10 * 60_000 : 2 * 60_000;
      if (Date.now() - lookedSince > waitingWindowMs || activeThreadChatIdRef.current !== chatId) { timer(); return; }
      const pending = readFirstSends(window.localStorage, "one", chatId)
        .some(entry => !entry.notSent && !liveFirstSendIdsRef.current.has(entry.intentId));
      if (!pending) { timer(); return; }
      void resumeFirstSendsRef.current(chatId);
    });
    const onStorage = (event: StorageEvent) => {
      if (event.key?.startsWith("agentlas.first-send-outbox.v1:one:")) {
        showFirstSends(chatId);
        void resumeFirstSendsRef.current(chatId);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => { timer(); window.removeEventListener("storage", onStorage); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeThreadChatId, hydratedThreadChatId, busy, teamPreflightBusy, showFirstSends]);
  // A durable user row with the same words, written at or after the send, is that send: the saved copy goes.
  useEffect(() => {
    const chatId = activeThreadChatId;
    if (!chatId || hydratedThreadChatId !== chatId) return;
    for (const entry of firstSends) {
      if (entry.chatId === chatId && !liveFirstSendIdsRef.current.has(entry.intentId) && firstSendEchoed(entry, messages, firstSends)) {
        settleFirstSend(chatId, entry.intentId);
      }
    }
  }, [activeThreadChatId, firstSends, hydratedThreadChatId, messages, settleFirstSend]);
  /** The owner's one tap on a send shown as not sent: a new send with the same words and the same frozen choices. */
  const resendFirstSend = useCallback(async (entry: FirstSendEntry) => {
    const chatId = entry.chatId;
    if (!chatId || activeThreadChatIdRef.current !== chatId) return;
    const roomBusy = busy || teamPreflightBusy || Boolean(runIdRef.current) || Boolean(preflightSubmissionRef.current);
    if (roomBusy && entry.notSent === "attachments") {
      setActionNotice(appLocale === "ko" ? "지금 진행 중인 작업이 끝나면 가져올 수 있어요." : "You can move it to the composer once the current work finishes.");
      return;
    }
    if (entry.notSent === "attachments") {
      // Files cannot be replayed: the words go back to the composer so the owner attaches them again.
      if ((composerHandleRef.current?.getValue() ?? composerValueRef.current).trim()) {
        setActionNotice(appLocale === "ko" ? "작성 중인 글이 있어 가져오지 않았어요. 비운 뒤 다시 눌러 주세요." : "There is a draft in the composer. Clear it and press again.");
        return;
      }
      setComposer(entry.userPrompt);
      settleFirstSend(chatId, entry.intentId);
      return;
    }
    if (entry.runId) {
      // Main may have taken it after all: never a second run over a taken message.
      const admission = await ipc()?.invoke.admission(entry.runId).catch(() => null);
      if (admission?.status === "admitted" || admission?.status === "pending") { settleFirstSend(chatId, entry.intentId); return; }
      clearOneUncertainAdmission(chatId, entry.runId);
    }
    const again: FirstSendEntry = { intentId: uid(), surface: "one", chatId, userPrompt: entry.userPrompt,
      createdAt: new Date().toISOString(), ready: true, replayable: true, ...(roomBusy ? { waiting: true as const } : {}), choices: entry.choices };
    try {
      saveFirstSend(window.localStorage, again);
      removeFirstSend(window.localStorage, "one", chatId, entry.intentId);
    } catch {
      setActionNotice(appLocale === "ko" ? "다시 보내기를 보관하지 못했어요. 글은 그대로 있어요." : "The resend could not be kept. The text is unchanged.");
      return;
    }
    showFirstSends(chatId);
    // The room is busy with other work: the resend is kept as a waiting send and goes by itself when the room is free (no "send it again later").
    if (roomBusy) return;
    firstSendResumeTriesRef.current.set(again.intentId, 1);
    await submitTextRef.current?.(again.userPrompt, again);
  }, [appLocale, busy, settleFirstSend, showFirstSends, teamPreflightBusy]);
  const discardFirstSend = useCallback((entry: FirstSendEntry) => {
    settleFirstSend(entry.chatId, entry.intentId);
  }, [settleFirstSend]);
  /** The owner's Stop on a send that waits for the room: it is taken back and will not be sent. */
  const stopWaitingFirstSend = useCallback((entry: FirstSendEntry) => {
    // Decided at the press, from what is saved and from whether a submit is sending it right now: "Stopped" is said only when the message
    // was not handed over. A look of the resume loop that already took it over, or a run ID that shows it may have reached Main, is
    // "too late", and nothing is removed or called stopped.
    const outcome = takeBackWaitingFirstSend(window.localStorage, "one", entry.chatId, entry.intentId,
      (intentId) => liveFirstSendIdsRef.current.has(intentId));
    showFirstSends(entry.chatId);
    if (outcome === "taken-back") {
      // The words come back to the input box (Stop returns unsent words), never lost with the removed waiting row.
      const back = entry.userPrompt;
      if (back.trim()) {
        if (activeThreadChatIdRef.current === entry.chatId) {
          setComposer((current) => (!current.trim() ? back : current === back || current.includes(back) ? current : `${back}\n${current}`));
        } else {
          const key = `chat:${entry.chatId}`;
          const draft = readOneComposerDraft(key).composer;
          if (!draft.includes(back)) writeOneComposerDraft(key, { composer: draft.trim() ? `${back}\n${draft}` : back });
        }
      }
      setActionNotice(appLocale === "ko" ? "멈췄어요. 이 메시지는 보내지 않아요. 글은 작성창에 있어요." : "Stopped. This message will not be sent. Your words are back in the box.");
    } else if (outcome === "too-late") {
      setActionNotice(appLocale === "ko"
        ? "이미 보내는 중이라 되돌리지 못했어요. 답이 시작되면 중지를 눌러 멈출 수 있어요."
        : "It is already being sent, so it could not be taken back. Press Stop once the answer starts.");
    } else if (outcome === "not-saved") {
      setActionNotice(appLocale === "ko"
        ? "멈추지 못했어요. 이 메시지는 아직 기다리는 중이라 곧 보내져요."
        : "The stop could not be saved. The message is still waiting and will be sent.");
    }
  }, [appLocale, showFirstSends]);

  const stopRun = useCallback(() => {
    // Stop is terminal for the visible work item: Main drops the directions
    // queued behind it (InvocationService.cancel), so the strip must not keep
    // showing them as "next"; their texts return to the composer instead.
    // Handoff interruption intentionally shares this exact authority rather
    // than inventing a second cancellation path.
    cancelActiveRun("one-run-stop");
  }, [cancelActiveRun]);

  // Pull a queued direction back before its run starts. Main removes it by
  // position + exact text; if it already started (or the queue was already
  // cleared), the strip entry is dropped anyway — the truth is the run list.
  const removeQueuedSteer = useCallback(async (id: string, position: number, text: string, ownerChatId: string) => {
    const api = ipc();
    const chatId = ownerChatId;
    setQueuedSteers((current) => current.filter((item) => item.id !== id));
    if (!api || !chatId) return;
    try {
      await api.invoke.unsteer({ chatId, position, text });
    } catch (cause) {
      requestOneOperationalRecovery("one-steer-remove", cause);
    }
  }, []);

  // "이어서 진행" 한 번의 클릭 — 끝까지 확인되지 않은 실행을 같은 대화에서
  // 조용히 이어간다. 사용자에게 오류 문구를 다시 입력하라고 요구하지 않는다.
  const retryUnfinished = useCallback(() => {
    if (busy || retryUnfinishedFlightRef.current) return;
    const chatId = selected?.chatId ?? conversation?.id;
    if (!chatId) return;
    const viewKey = goalControlViewKey;
    const fresh = () => !homeTransitionPendingRef.current && goalControlViewKeyRef.current === viewKey
      && activeThreadChatIdRef.current === chatId;
    if (!fresh()) return;
    const flight = {};
    retryUnfinishedFlightRef.current = flight;
    void (async () => {
      try {
        const api = ipc();
        if (!api) throw new Error("goal_control_unavailable");
        const chat = await api.chats.get(chatId);
        if (!fresh()) return;
        if (!chat || chat.id !== chatId) throw new Error("goal_control_binding_changed");
        if (chat.goalId) {
          const goalId = chat.goalId;
          const context = await api.chats.getGoalContext(chatId);
          if (!fresh()) return;
          if (!context || context.goalId !== goalId) throw new Error("goal_control_binding_changed");
          const binding = goalRetryBindingRef.current;
          if (!binding || binding.chatId !== chatId || binding.goalId !== goalId) throw new Error("goal_control_unavailable");
          // The mounted controls own fresh holds, review UI and version-fenced Resume.
          // Never turn this generated continuation into a new owner message.
          await binding.retry();
          return;
        }
        await startRun(
          chatId,
          selected?.taskId ?? null,
          selected?.canonicalVersion ?? null,
          tFor(appLocale, "one.shell.system_prompt.retry_unfinished"),
          selected ? "task" : "conversation",
          { displayUserMessage: false, promptOrigin: "system", permissionMode: onePermission },
        );
      } catch {
        if (fresh()) setActionNotice(appLocale === "ko"
          ? "목표 상태를 확인하지 못해 이어가지 않았어요. 이 대화의 목표 제어를 확인해 주세요."
          : "The goal state could not be confirmed, so continuation did not start. Check this conversation's goal controls.");
      } finally {
        if (retryUnfinishedFlightRef.current === flight) retryUnfinishedFlightRef.current = null;
      }
    })();
  }, [appLocale, busy, conversation?.id, goalControlViewKey, onePermission, selected, startRun]);

  /**
   * Automatic recovery. A run that stops short is One's problem to route around,
   * so the product retries on its own before it ever shows the person a failure.
   * Main judges whether that is allowed; this effect only carries out the answer.
   * Main preserves the original run and its recovery requests across reloads.
   * This view keeps presentation state; it does not allocate a recovery budget.
   */
  useEffect(() => {
    if (!receipt) return;
    const chatId = selected?.chatId ?? conversation?.id;
    if (!chatId || receipt.chatId !== chatId) return;
    const admissionFence = admissionRecoveryFenceRef.current.get(chatId);
    if (admissionFence) {
      const acceptedTurn = admissionFence.accepted && admissionFence.runId === receipt.runId;
      const newerRun = receipt.runId !== admissionFence.runId
        && Date.parse(receipt.startedAt) > admissionFence.rejectedAt;
      if (!acceptedTurn && !newerRun) return;
      admissionRecoveryFenceRef.current.delete(chatId);
      setActionNotice((current) => current === admissionFence.notice ? null : current);
    }
    if (busy) return;
    if (receipt.interruptionCause === "steering") {
      // A direction change is a user-authored continuation boundary, not a
      // failed run. Clear any stale recovery card/state before the replacement
      // turn is projected; do not ask the recovery judge to reinterpret it.
      const state = autoRecoveryRef.current;
      if (autoRecovery) setAutoRecovery(null);
      state.goal = "";
      state.originalRunId = null;
      state.recoveryRunId = null;
      state.attemptsSpent = 0;
      state.previousFingerprint = null;
      return;
    }
    if (receipt.status === "completed") {
      const state = autoRecoveryRef.current;
      if (receipt.runId !== state.recoveryRunId || !state.originalRunId) {
        // Presentation may have been remounted. Main's saved child link decides
        // whether this is an ordinary success or still needs recovery proof.
        if (autoRecovery) setAutoRecovery(null);
        state.attemptsSpent = 0;
        state.previousFingerprint = null;
        state.originalRunId = null;
        state.recoveryRunId = null;
      }
      // A completed process is not proof of the requested outcome. Main binds
      // the original failure, recovery receipt, and actual assistant result,
      // asks One to assess them, and writes a durable assessment receipt.
      if (state.judgedRunIds.has(receipt.runId)) return;
      const api = ipc();
      if (!api?.oneAutoRecovery) return;
      state.judgedRunIds.add(receipt.runId);
      let cancelled = false;
      let verificationSettled = false;
      void api.oneAutoRecovery.verify({
        originalRunId: state.originalRunId ?? undefined,
        recoveryRunId: receipt.runId,
        chatId,
        goal: state.goal || selected?.display.title || conversation?.title || "",
        attemptsSpent: state.attemptsSpent,
      }).then((verification) => {
        if (cancelled || admissionRecoveryFenceRef.current.has(chatId)) return;
        verificationSettled = true;
        if (!verification) return;
        const safeDiagnosis = withoutRuntimeEnvelopes(verification.diagnosis, appLocale);
        if (verification.verified) {
          setAutoRecovery(null);
          state.attemptsSpent = 0;
          state.previousFingerprint = null;
          state.originalRunId = null;
          state.recoveryRunId = null;
          return;
        }
        if (!verification.retry) {
          setAutoRecovery({
            phase: "stopped",
            reason: verification.reason ?? "undecided",
            diagnosis: safeDiagnosis,
          });
          return;
        }
        state.attemptsSpent = verification.attempt ?? state.attemptsSpent + 1;
        const nextRecoveryRunId = verification.nextRecoveryRunId;
        if (!nextRecoveryRunId) { setAutoRecovery({ phase: "stopped", reason: "undecided", diagnosis: safeDiagnosis }); return; }
        // One start per recovery id: a refused start (native_gui_original_start_replayed) asked again for the same id
        // and restarted it about five times a second, flashing the room between busy and idle (Yotube,).
        if (attemptedRecoveryRunIdsRef.current.has(nextRecoveryRunId)) { setAutoRecovery({ phase: "stopped", reason: "undecided", diagnosis: safeDiagnosis }); return; }
        attemptedRecoveryRunIdsRef.current.add(nextRecoveryRunId);
        state.originalRunId = verification.originalRunId;
        state.recoveryRunId = nextRecoveryRunId;
        setAutoRecovery({ phase: "recovering", attempt: state.attemptsSpent, diagnosis: safeDiagnosis });
        void startRun(
          chatId,
          selected?.taskId ?? null,
          selected?.canonicalVersion ?? null,
          tFor(appLocale, "one.shell.system_prompt.auto_recover", {
            reason: safeDiagnosis || tFor(appLocale, "one.res.fail.generic"),
          }),
          selected ? "task" : "conversation",
          { runId: nextRecoveryRunId, displayUserMessage: false, promptOrigin: "system", automaticRecovery: true, sourceRunId: receipt.runId },
        );
      }).catch((error: unknown) => {
        if (!cancelled) {
          verificationSettled = true;
          // The cause goes to the console log; the card states the fact (an empty diagnosis hides the card entirely).
          console.warn("[one-auto-recovery] recovery state could not be read:", error);
          setAutoRecovery({ phase: "stopped", reason: "undecided", diagnosis: appLocale === "ko"
            ? "자동 복구 상태를 읽지 못했습니다. 원인은 기록으로 남겼습니다."
            : "The automatic recovery state could not be read. The cause was logged." });
        }
      });
      return () => {
        cancelled = true;
        if (!verificationSettled) state.judgedRunIds.delete(receipt.runId);
      };
    }
    if (receipt.status !== "failed" && receipt.status !== "interrupted") return;
    // One decision per run id, no matter how often this effect re-evaluates.
    if (autoRecoveryRef.current.judgedRunIds.has(receipt.runId)) return;

    const api = ipc();
    if (!api?.oneAutoRecovery) {
      requestOneOperationalRecovery("one-auto-recovery", new Error("Desktop recovery controller unavailable"));
      return;
    }
    autoRecoveryRef.current.judgedRunIds.add(receipt.runId);
    const state = autoRecoveryRef.current;
    if (state.chatId !== chatId) {
      state.chatId = chatId;
      state.goal = selected?.display.title ?? conversation?.title ?? "";
      state.originalRunId = receipt.runId;
      state.recoveryRunId = null;
      state.attemptsSpent = 0;
      state.previousFingerprint = null;
    }
    if (!state.originalRunId) state.originalRunId = receipt.runId;
    const goal = state.goal || selected?.display.title || conversation?.title || "";
    let cancelled = false;
    let judgementSettled = false;
    void api.oneAutoRecovery
      .judge({
        runId: receipt.runId,
        chatId,
        goal,
        attemptsSpent: state.attemptsSpent,
        previousFingerprint: state.previousFingerprint,
      })
      .then((judgement) => {
        if (cancelled || !judgement || admissionRecoveryFenceRef.current.has(chatId)) return;
        judgementSettled = true;
        state.previousFingerprint = judgement.fingerprint;
        const safeDiagnosis = withoutRuntimeEnvelopes(judgement.diagnosis, appLocale);
        if (!judgement.retry && oneRecoveryStopWaitsForChange(judgement.reason)) recoveryWaitRunsRef.current.set(chatId, receipt.runId);
        else recoveryWaitRunsRef.current.delete(chatId);
        if (!judgement.retry) {
          setAutoRecovery({
            phase: "stopped",
            reason: judgement.reason ?? "needs-person",
            diagnosis: safeDiagnosis,
          });
          return;
        }
        state.attemptsSpent = judgement.attempt ?? state.attemptsSpent + 1;
        const recoveryRunId = judgement.nextRecoveryRunId;
        if (!recoveryRunId || !judgement.originalRunId) { setAutoRecovery({ phase: "stopped", reason: "undecided", diagnosis: safeDiagnosis }); return; }
        if (attemptedRecoveryRunIdsRef.current.has(recoveryRunId)) { setAutoRecovery({ phase: "stopped", reason: "undecided", diagnosis: safeDiagnosis }); return; }
        attemptedRecoveryRunIdsRef.current.add(recoveryRunId);
        state.originalRunId = judgement.originalRunId;
        state.recoveryRunId = recoveryRunId;
        setAutoRecovery({ phase: "recovering", attempt: state.attemptsSpent, diagnosis: safeDiagnosis });
        void startRun(
          chatId,
          selected?.taskId ?? null,
          selected?.canonicalVersion ?? null,
          tFor(appLocale, "one.shell.system_prompt.auto_recover", {
            reason: safeDiagnosis || tFor(appLocale, "one.res.fail.generic"),
          }),
          selected ? "task" : "conversation",
          { runId: recoveryRunId, displayUserMessage: false, promptOrigin: "system", automaticRecovery: true, sourceRunId: receipt.runId },
        );
      })
      .catch(() => {
        // Judgment is advisory. Failing to reach it must never hide the run:
        // the closure card stays as the honest outcome.
        if (!cancelled) {
          judgementSettled = true;
          setAutoRecovery(null);
        }
      });
    return () => {
      cancelled = true;
      if (!judgementSettled) {
        // Navigation, locale changes, or unmounting can cancel only the
        // renderer's wait — Main may still finish the read-only judgment.
        // Let the run be judged again when this conversation becomes active;
        // otherwise switching away once permanently disables its recovery.
        autoRecoveryRef.current.judgedRunIds.delete(receipt.runId);
      }
    };
    // `autoRecovery` is written here, never read as an input — including it
    // would re-run this effect on its own output.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appLocale, busy, conversation?.id, conversation?.title, receipt, recoveryWakeTick, selected, startRun]);

  // The situation of a waiting recovery changed (Main: store change `one-recovery`): that run is judged again, with the attempts of the
  // new situation. Only a run that was recorded as waiting is released; a verified or retried run is never re-judged by this.
  useEffect(() => {
    const events = ipcEvents();
    if (!events?.onStoreChanged) return;
    return events.onStoreChanged((change) => {
      if (change.entity !== "one-recovery" || !change.id) return;
      const runId = recoveryWaitRunsRef.current.get(change.id);
      if (!runId) return;
      recoveryWaitRunsRef.current.delete(change.id);
      const state = autoRecoveryRef.current;
      state.judgedRunIds.delete(runId);
      if (state.chatId === change.id) { state.previousFingerprint = null; state.attemptsSpent = 0; }
      setRecoveryWakeTick((tick) => tick + 1);
    });
  }, []);

  // A waiting chat Main pushed out (more waits than it keeps): this screen forgets that it judged the run, so the next time the chat is shown
  // the run is judged again (which waits again) and is not locked for the session. No tick: nothing is re-judged at once.
  useEffect(() => {
    const events = ipcEvents();
    if (!events?.onStoreChanged) return;
    return events.onStoreChanged((change) => {
      if (change.entity !== "one-recovery-dropped" || !change.id) return;
      const runId = recoveryWaitRunsRef.current.get(change.id);
      if (!runId) return;
      recoveryWaitRunsRef.current.delete(change.id);
      autoRecoveryRef.current.judgedRunIds.delete(runId);
    });
  }, []);

  // Read through a ref so answerConfirmation keeps its dependency list (notices only; nothing re-runs on a locale change).
  const answerNoticeLocaleRef = useRef(appLocale);
  answerNoticeLocaleRef.current = appLocale;

  const answerConfirmation = useCallback(async (
    confirmation: PendingConfirmation,
    label: string,
    shouldStart = true,
  ) => {
    const api = ipc();
    const projectedTask = projections.find((item) => item.chatId === confirmation.chatId);
    const isActiveOneConversation = conversation?.id === confirmation.chatId
      && conversation.originSurface === "one";
    /** Main refused the answer because a newer question replaced this one: deliver it as a new owner message. */
    const deliverReplacedAnswer = (cause: unknown): boolean => {
      if (ipcErrorCode(cause) !== QUESTION_SUPERSEDED_CODE) return false;
      if (activeThreadChatIdRef.current !== confirmation.chatId) {
        // Another conversation is on screen: the message box of that conversation gets it, with the question named.
        setActionNotice(answerNoticeLocaleRef.current === "ko"
          ? `이 질문은 새 질문으로 바뀌었어요. 그 대화에서 이 답을 보내 주세요: ${askResendMessage("ko", confirmation.question, label)}`
          : `This question was replaced. Send this answer in that conversation: ${askResendMessage("en", confirmation.question, label)}`);
        return true;
      }
      setActionNotice(questionReplacedNotice(answerNoticeLocaleRef.current));
      void submit(askResendMessage(answerNoticeLocaleRef.current === "ko" ? "ko" : "en", confirmation.question, label));
      return true;
    };
    // Main refused the answer: show its current questions. If Main still waits on this exact question the answer did
    // not land, so its card may come back (lib/confirmation-answer-fence).
    const showPendingAfterRefusal = (pending: PendingConfirmation[] | null): boolean => {
      if (!pending) return false;
      const stillPending = pending.some((item) => item.chatId === confirmation.chatId && item.sourceMessageId === confirmation.sourceMessageId);
      if (stillPending) answeredConfirmationsRef.current.release(confirmation);
      setConfirmations(answeredConfirmationsRef.current.apply(pending));
      return stillPending;
    };
    // While a run is going the answer goes to that run, like a typed message (steer or queue). A continuous Goal room is
    // always running, so "press again when it finishes" left its cards greyed out forever.
    if (api && busy) {
      if (!projectedTask && !isActiveOneConversation) return;
      // One answer per question: "항상 승인" answers through two handlers, and a second commit was refused as stale.
      if (!answeredConfirmationsRef.current.claim(confirmation)) return;
      setConfirmations((items) => items.filter((item) => item.sourceMessageId !== confirmation.sourceMessageId));
      try {
        await api.confirm.commitAnswer({ chatId: confirmation.chatId, sourceMessageId: confirmation.sourceMessageId, reply: label });
      } catch (cause) {
        // Replaced: the answer goes out as a new message naming its question (never dropped). Otherwise (already
        // answered, or Main still waits on it) show Main's current questions.
        const pending = await api.confirm.listPending().catch(() => null);
        if (!deliverReplacedAnswer(cause)) showPendingAfterRefusal(pending);
        else if (pending) setConfirmations(answeredConfirmationsRef.current.apply(pending));
        return;
      }
      window.dispatchEvent(new Event("agentlas:attention-refresh"));
      void api.confirm.committedAnswers(confirmation.chatId).then(setCommittedAnswers, () => undefined);
      void submit(label);
      return;
    }
    if (
      !api
      || busy
      || (!projectedTask && !isActiveOneConversation)
      || (shouldStart && projectedTask && !projectedTask.truth.mayStartExecution)
    ) return;
    /*
     * 카드는 누른 순간 닫는다.
     * 예전에는 영수증 조회 → 확정 IPC 두 번을 기다린 뒤에야 카드가 사라져 눌렀는지 알 수 없었다.
     * 확정이 거절되면 아래 catch 가 Main 의 대기 목록을 다시 읽어 카드를 되살린다.
     */
    if (!answeredConfirmationsRef.current.claim(confirmation)) return;
    setConfirmations((items) => items.filter((item) => item.sourceMessageId !== confirmation.sourceMessageId));
    /*
     * 답은 저장됐는데 그 답을 실은 턴이 시작되지 않으면 답을 조용히 버리지 않는다. 예전에는 아래 catch 가
     * 대기 목록을 다시 읽고(이미 답한 질문이라 없음) 아무 말 없이 끝나, 카드도 답도 사라졌다.
     * 답은 작성창으로 돌아가고(이미 쓰고 있던 글은 건드리지 않는다) 그렇다고 말한다.
     */
    let answerSaved = false;
    const keepSavedAnswer = () => {
      const here = activeThreadChatIdRef.current === confirmation.chatId;
      if (here) {
        // Saved, but its follow-up turn did not start and Main kept nothing: send it as the owner's message now (the
        // send queue waits for the chat when it is not ready), instead of leaving it in the box for a second tap.
        setActionNotice(answerNoticeLocaleRef.current === "ko"
          ? "답은 저장됐고, 이어서 실행이 바로 시작되지 않아 같은 답을 메시지로 보냈어요."
          : "Your answer was saved; its follow-up did not start at once, so the same answer went out as a message.");
        void submit(label);
        return;
      }
      setActionNotice(answerNoticeLocaleRef.current === "ko"
        ? `답은 저장됐지만 이어서 실행하지 못했어요. 그 대화에서 이 답을 다시 보내 주세요: ${label}`
        : `Your answer was saved, but the follow-up did not start. Send it again in that conversation: ${label}`);
    };
    try {
      // 두 호출은 서로 기다릴 이유가 없다 — 동시에 보낸다.
      const [sourceReceipt] = await Promise.all([
        questionSourceReceipt(confirmation),
        api.confirm.commitAnswer({
          chatId: confirmation.chatId,
          sourceMessageId: confirmation.sourceMessageId,
          reply: label,
        }),
      ]);
      // A missing receipt must fail closed. Falling back to the current Auto
      // chip would turn the newly materialized Task into write authority even
      // though the preceding conversation was read-only.
      // The answer continues the source run's authority, never more than the owner's chip now.
      // An owner's answer to a host-written turn's question (Main's receipt: ownerAuthored false) takes the chip, like a
      // typed message; an owner turn's question keeps that turn's authority under the chip (shared/invocation-permission).
      const continuationPermission: OnePermissionMode = ownerAnswerOnePermission(onePermission, sourceReceipt);
      answerSaved = true;
      window.dispatchEvent(new Event("agentlas:attention-refresh"));
      // 영수증 목록 갱신은 이어지는 실행을 막지 않는다.
      void api.confirm.committedAnswers(confirmation.chatId).then(setCommittedAnswers, () => undefined);
      setConfirmations((items) => items.filter((item) => item.sourceMessageId !== confirmation.sourceMessageId));
      if (shouldStart) {
        const continuationStartedAt = Date.now();
        let outcome: OneRunStartOutcome;
        if (projectedTask) {
          outcome = await startRun(
            confirmation.chatId,
            projectedTask.taskId,
            projectedTask.canonicalVersion,
            label,
            "task",
            { permissionMode: continuationPermission },
          );
        } else {
          const task = await api.tasks.findForChat(confirmation.chatId);
          outcome = await startRun(
            confirmation.chatId,
            task?.id ?? null,
            task?.version ?? null,
            label,
            task ? "task" : "conversation",
            { permissionMode: continuationPermission },
          );
        }
        // A refused start that Main did not keep in the transcript carried the answer nowhere.
        if (outcome.status === "rejected" && !(await ownerRequestInTranscript(confirmation.chatId, label, continuationStartedAt))) {
          keepSavedAnswer();
        }
      }
    } catch (cause) {
      if (answerSaved) {
        keepSavedAnswer();
        setError(null);
        return;
      }
      // Main refused an answer to a question a newer question replaced: it goes out as a new message naming the question.
      if (deliverReplacedAnswer(cause)) {
        const pending = await api.confirm.listPending().catch(() => null);
        if (pending) setConfirmations(answeredConfirmationsRef.current.apply(pending));
        setError(null);
        return;
      }
      // The question can be replaced between render and click. Re-read Main's
      // exact pending identities before treating the rejection as an outage:
      // starting an operational-recovery turn in that case would append a new
      // system turn to this chat and hide the replacement question itself.
      const pending = await api.confirm.listPending().catch(() => null);
      if (pending) {
        const exactQuestionStillPending = showPendingAfterRefusal(pending);
        if (!exactQuestionStillPending) {
          setError(null);
          return;
        }
      }
      requestOneOperationalRecovery("one-decision-answer", cause);
      setError(null);
    }
    // ownerRequestInTranscript is a stable callback ([] deps); the notice locale is read through answerNoticeLocaleRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, conversation?.id, conversation?.originSurface, onePermission, projections, startRun, submit]);

  /*
   * "항상 승인"은 그 대화 안에서만 산다.
   *
   * 승인 시트가 물어보는 것은 "이 대화에서 지금 하려는 일을 해도 되느냐"이므로, 한 번
   * 준 허락도 그 대화를 넘지 않는다. 전역으로 두면 사용자가 다른 맥락에서 기억하지 못하는
   * 허락이 남는다.
   *
   * 저장이 화면 상태가 아니라 localStorage 인 이유: 앱을 껐다 켜면 잊는 허락은 사용자
   * 입장에서 "눌렀는데 또 묻는다"가 되고, 그러면 아무도 두 번째부터 신뢰하지 않는다.
   */
  const markChatAlwaysApproved = useCallback(async (confirmation: PendingConfirmation) => {
    manualAlwaysApprovalRef.current.add(confirmation.sourceMessageId);
    try {
      await grantAlwaysApproval(confirmation.chatId);
      // A grant never picks between real alternatives for the owner; the auto-approval loop has the same rule.
      if (isPermissionOnlyConfirmation(confirmation)) {
        await answerConfirmation(
          confirmation,
          firstApprovalLabel(confirmation) ?? "Approve. Proceed with the proposed action.",
        );
      }
    } finally {
      manualAlwaysApprovalRef.current.delete(confirmation.sourceMessageId);
    }
  }, [answerConfirmation]);

  /*
   * 허락을 이미 준 대화에 새 결정 요청이 오면 사람을 다시 세우지 않는다.
   *
   * 이 자동 승인이 없으면 "항상 승인"은 버튼 이름만 그럴싸한 1회 승인이 된다 — 즉
   * 배선 없는 선언이다. 자동으로 처리한 요청도 committedAnswers 에 그대로 남으므로
   * 무엇이 언제 승인됐는지는 대화 기록에서 사라지지 않는다.
   */
  useEffect(() => {
    if (busy || confirmations.length === 0) return;
    let cancelled = false;
    void (async () => {
      for (const auto of confirmations) {
        if (cancelled) return;
        if (manualAlwaysApprovalRef.current.has(auto.sourceMessageId)) continue;
        const approved = await readChatAlwaysApproval(auto.chatId);
        // Cleanup invalidates a replaced question, busy transition, or unmount.
        // Main's commitAnswer still validates the exact pending source ID.
        if (cancelled) return;
        if (!approved || manualAlwaysApprovalRef.current.has(auto.sourceMessageId)) continue;
        // "Always approve" is a permission grant ("may I do this?"), like a CLI's bypass mode. A question with a real
        // choice is never answered for the owner: the first option was posted as the owner's own message and acted on
        // (X Marketing 21:21 KST, "조회 자동화 생성" created and enabled an automation).
        if (!isPermissionOnlyConfirmation(auto)) continue;
        const reply = firstApprovalLabel(auto) ?? "Approve. Proceed with the proposed action.";
        await answerConfirmation(auto, reply);
        return;
      }
    })().catch(() => undefined); // An unavailable policy read leaves the question for the owner.
    return () => { cancelled = true; };
  }, [alwaysApprovedChats, answerConfirmation, busy, confirmations]);

  const snoozeConfirmation = useCallback(async (confirmation: PendingConfirmation) => {
    const api = ipc();
    if (!api) {
      requestOneOperationalRecovery("one-decision-snooze", new Error("Desktop bridge unavailable"));
      return;
    }
    try {
      const receipt = await api.confirm.snooze({
        chatId: confirmation.chatId,
        sourceMessageId: confirmation.sourceMessageId,
        resumeAt: new Date(Date.now() + 24 * 60 * 60 * 1_000).toISOString(),
      });
      setConfirmations((items) => items.map((item) => item.sourceMessageId === receipt.sourceMessageId
        ? { ...item, snoozedUntil: receipt.snoozedUntil }
        : item));
      setError(null);
    } catch (cause) {
      requestOneOperationalRecovery("one-decision-snooze", cause);
      setError(null);
    }
  }, []);

  const clarifyConfirmation = useCallback(async (confirmation: PendingConfirmation) => {
    if (busy) return;
    const projectedTask = projections.find((item) => item.chatId === confirmation.chatId);
    const isActiveOneConversation = conversation?.id === confirmation.chatId
      && conversation.originSurface === "one";
    if (!projectedTask && !isActiveOneConversation) {
      requestOneOperationalRecovery("one-decision-clarify", new Error("Decision context unavailable"));
      return;
    }
    setConfirmations((items) => items.filter((item) => item.sourceMessageId !== confirmation.sourceMessageId));
    // Like an answer, a clarification continues the run that asked, not the chat's newest run.
    const sourceReceipt = await questionSourceReceipt(confirmation);
    await startRun(
      confirmation.chatId,
      projectedTask?.taskId ?? null,
      projectedTask?.canonicalVersion ?? null,
      tFor(appLocale, "one.shell.system_prompt.clarify_decision", {
        question: confirmation.question,
        options: confirmation.options.map((option) => option.label).join(" · "),
      }),
      "conversation",
      {
        displayUserMessage: false,
        promptOrigin: "system",
        permissionMode: narrowerOnePermission(onePermission, sourceReceipt?.executionPermission ?? "read"),
      },
    );
  }, [appLocale, busy, conversation?.id, conversation?.originSurface, onePermission, projections, startRun]);

  const startNewConversation = useCallback(() => {
    // Clear the renderer's active-thread identity synchronously, before the
    // router commits /one. The composer can now never borrow the previous
    // conversation during that navigation window.
    navigationEpochRef.current += 1;
    homeTransitionPendingRef.current = true;
    freshChatSubmissionPendingRef.current = false;
    pendingNewChatDraftCarryRef.current = null;
    composerHandleRef.current?.flushDraft();
    writeOneComposerDraft("new", { composer: "", stagedSteer: null });
    composerHandleRef.current?.switchScope("new", "");
    composerDraftKeyRef.current = "new";
    composerValueRef.current = "";
    setComposerHasText(false);
    setStagedSteerState(null);
    selectedTaskIdRef.current = null;
    selectedConversationIdRef.current = null;
    rememberLast(null);
    setSelected(null);
    setConversation(null);
    setFailureFocus(null);
    oneTranscriptRevisionRef.current += 1;
    setMessages([]);
    // 화면을 비웠으니 그 화면이 누구 것이었는지도 함께 지운다.
    shownThreadChatIdRef.current = null;
    setSurface(null);
    setReceipt(null);
    setCommittedAnswers([]);
    // Leaving an active thread detaches its renderer subscription; the Main
    // run keeps going and remains recoverable from history. Do not carry that
    // thread's stop/busy affordance onto the empty home composer.
    unsubscribeRunRef.current?.();
    unsubscribeRunRef.current = null;
    const leavingRunId = runIdRef.current;
    if (leavingRunId && cancelNoticeRunIdRef.current === leavingRunId) {
      const notice = cancelNoticeTextRef.current;
      cancelNoticeRunIdRef.current = null;
      cancelNoticeTextRef.current = null;
      setActionNotice((current) => current === notice ? null : current);
    }
    streamFrameRef.current?.flush();
    runIdRef.current = null;
    runChatIdRef.current = null;
    runTaskIdRef.current = null;
    streamTextRef.current = "";
    setBusy(false);
    setTeamPreflightBusy(false);
    setKeyRequestSheet(null);
    setTurnAgentIds([]);
    setTurnOverrides({});
    setRailOpen(false);
    setSearchOpen(false);
    clearAttachmentDrafts();
    nav.home("push");
  }, [clearAttachmentDrafts, router, nav]);

  const openOneFailure = useCallback(async (member: OneOrgMember) => {
    const api = ipc();
    const failure = await api?.runLedger.failures({ agentId: member.installedAgentId, limit: 1 }).then((items) => items[0] ?? null).catch(() => null);
    setFailureFocus(failure ?? null);
    if (failure?.chatId) {
      setRailOpen(false);
      setSearchOpen(false);
      nav.openChat(failure.chatId);
      return;
    }
    startNewConversation();
    setComposer(appLocale === "ko"
      ? `${member.displayName}의 실패를 원장과 함께 확인하고, 필요한 담당·도구를 바꿔 다시 완주해줘. 실패 표식: ${member.statusLine}`
      : `Review ${member.displayName}'s failure record, then change the owner or tool and retry to completion. Failure marker: ${member.statusLine}`);
  }, [appLocale, router, nav, startNewConversation]);

  const openOneMember = useCallback((member: OneOrgMember, options?: { fresh?: boolean }): Promise<void> => {
    const api = ipc();
    if (!api?.chats?.openOneMember) {
      requestOneOperationalRecovery("one-member-channel", new Error("Desktop bridge unavailable"));
      return Promise.resolve();
    }
    return (async () => {
      try {
        /*
         * 새 세션: 좌석을 누르면 늘 **마지막 대화**가 열려서, 좌석 에이전트와
         * 처음부터 다시 시작할 길이 없었다. fresh 는 같은 좌석으로 빈 대화를 새로 만든다 —
         * createChat 이 좌석을 붙이므로 담당·좌석 판정은 기존 대화와 같다.
         */
        // fresh reuses this teammate's still-empty chat (Main) so repeated clicks never stack empty chats.
        const chat = await api.chats.openOneMember({ agentId: member.installedAgentId, title: member.displayName, ...(options?.fresh ? { fresh: true } : {}) });
        const paneCommit = onePaneCommitWaiterRef.current.wait(chat.id);
        onePaneCommitWaiterRef.current.observe(selectedConversationId, activeThreadChatId);
        setRailOpen(false);
        setSearchOpen(false);
        selectedTaskIdRef.current = null;
        selectedConversationIdRef.current = chat.id;
        setSelected(null);
        setConversation(chat);
        setReceipt(null);
        // Same-route push navigation in a static export can promote Next's
        // `one.txt` RSC sidecar to the main document. Replace follows the same
        // proven path used when a newly started run receives its chat binding.
        try {
          nav.openChat(chat.id);
        } catch (cause) {
          onePaneCommitWaiterRef.current.reject(chat.id, cause);
          await paneCommit;
          throw cause;
        }
        await paneCommit;
        /*
         * 좌석이 실패로 표시됐는데 그 실패는 다른 대화(예: 방)의 실행에서 났다면, 1:1 창은 비어 있어
         * "실패"라는 말만 있고 이유가 없다. 마지막 실패의 사유를 이
         * 창에 카드로 보인다. chatId 를 떼서 다시 시도는 막고(다른 대화에서 몰래 돌지 않게), 'One에게
         * 맡기기'는 지금 이 창에서 돌게 한다.
         */
        if (member.statusKind === "failed" && !options?.fresh) {
          const failure = await api.runLedger.failures({ agentId: member.installedAgentId, limit: 1 }).then((items) => items[0] ?? null).catch(() => null);
          if (failure && failure.chatId !== chat.id) {
            const { chatId: _otherChatId, ...unbound } = failure;
            setFailureFocus(unbound);
          }
        }
        // Entering the exact result conversation is the acknowledgement. The
        // blue dot is only cleared after that chat exists and navigation has
        // committed; a separate "View result" button is no longer required.
        if (member.unreadCount > 0) {
          const state = await api.oneOrg.markRead({
            id: member.id,
            expectedUnreadGeneration: member.unreadGeneration,
          });
          setOneOrgState(state);
        }
        await refreshAll({ includeOrg: member.unreadCount <= 0 });
      } catch (cause) {
        requestOneOperationalRecovery("one-member-channel", cause);
      }
    })();
  }, [activeThreadChatId, refreshAll, router, nav, selectedConversationId]);

  const startReplacementSession = useCallback(() => {
    const occupantAgentId = activeSeat?.kind === "solo" ? activeSeat.occupants[0]?.agentId : null;
    const nextMember = occupantAgentId
      ? oneOrgState?.members.find((member) => member.installedAgentId === occupantAgentId && !member.archivedAt)
      : null;
    if (nextMember) {
      openOneMember(nextMember);
      return;
    }
    startNewConversation();
  }, [activeSeat, oneOrgState?.members, openOneMember, startNewConversation]);

  /*
   * 새 세션 — One 은 빈 홈(첫 요청 전 One 세션), 좌석 에이전트는 같은 좌석의 빈 대화.
   * 이미 그 담당의 빈 대화를 보고 있으면 또 만들지 않고 작성창에 초점만 준다.
   */
  const freshSessionPendingRef = useRef(false);
  const startFreshSession = useCallback((member: OneOrgMember | null) => {
    // messages.length is only trustworthy once the shown chat has been hydrated.
    const alreadyFresh = messages.length === 0 && !busy && hydratedThreadChatId === activeThreadChatId && (member
      ? activeOneMember?.installedAgentId === member.installedAgentId
      : !selected && !conversation);
    if (alreadyFresh) {
      window.requestAnimationFrame(() => composerInputRef.current?.focus());
      return;
    }
    if (!member) { startNewConversation(); return; }
    // Double-click guard: one "new session" at a time.
    if (freshSessionPendingRef.current) return;
    freshSessionPendingRef.current = true;
    void openOneMember(member, { fresh: true }).finally(() => { freshSessionPendingRef.current = false; });
  }, [activeOneMember?.installedAgentId, activeThreadChatId, busy, conversation, hydratedThreadChatId, messages.length, openOneMember, selected, startNewConversation]);

  const retryFocusedFailure = useCallback(() => {
    const focus = failureFocus;
    if (!focus?.chatId || busy) return;
    const prompt = appLocale === "ko"
      ? "직전 실패를 같은 대화에서 다시 시도해줘. 이미 바깥에 반영됐을 가능성이 있으면 중복 실행하지 말고 실행 기록을 먼저 확인해줘."
      : "Retry the previous failure in this conversation. If the outside effect may already have happened, inspect the execution record before repeating it.";
    void startRun(focus.chatId, null, null, prompt, "conversation", { displayUserMessage: true }).catch((cause) => requestOneOperationalRecovery("one-failure-retry", cause));
  }, [appLocale, busy, failureFocus, startRun]);

  /**
   * ★ 답을 받지 못한 턴을 다시 묻는다 (UX-D-1).
   *
   * 앱이 실행 도중 멈추면 그 실행은 원장에 `interrupted`로 남고 답은 저장되지 않는다.
   * 부분 본문은 죽은 프로세스의 메모리에 있었으므로 되살릴 수 없다 — 되살릴 수 없는 것을
   * 되살린 척하지 않고, 같은 질문을 다시 보내는 길만 정직하게 연다.
   */
  /**
   * ★ 재시도는 원 실행의 모델로 간다 (UX-2,).
   * 실패·미응답 턴의 "다시 시도"가 컴포저의 *지금* 선택으로 나가, 사용자가 그 턴에 고른
   * 모델이 재시도 한 번에 바뀌었다(실측: 원 실행 qwen3-32b → 재실행 qwen3-235b).
   * 원장 final 이 남긴 실행 모델이 현재 런타임의 선택지 안에 있을 때만 그 모델을 싣는다 —
   * 런타임이 바뀌어 그 모델을 고를 수 없으면 모르는 조합을 지어내지 않고 컴포저 선택을 쓴다.
   */
  const runtimeSelectionForRetry = useCallback((originalModel: string | null | undefined): RuntimeSelection | undefined => {
    const model = originalModel?.trim();
    if (!model || !oneRuntimeSelection || oneRuntimeSelection.model === model) return oneRuntimeSelection;
    const known = oneModelOptions.some((option) =>
      sameRuntimeIdentity(option.runtime, oneRuntime)
      && runtimeMatchesSelection(option.runtime, oneRuntimeSelection)
      && option.id === model);
    return known ? { ...oneRuntimeSelection, model } : oneRuntimeSelection;
  }, [oneModelOptions, oneRuntime, oneRuntimeSelection]);

  const retryUnansweredTurn = useCallback((promptText: string, originalModel?: string | null) => {
    const chatId = selected?.chatId ?? conversation?.id;
    const prompt = promptText.trim();
    if (!chatId || !prompt || busy) return;
    void startRun(chatId, null, null, prompt, "conversation", {
      displayUserMessage: true,
      runtimeSelection: runtimeSelectionForRetry(originalModel),
    }).catch((cause) => requestOneOperationalRecovery("one-unanswered-retry", cause));
  }, [busy, conversation?.id, runtimeSelectionForRetry, selected?.chatId, startRun]);

  const sendFocusedFailureToOne = useCallback(() => {
    if (!failureFocus || busy) return;
    const chatId = failureFocus.chatId ?? conversation?.id;
    if (!chatId) {
      setComposer(appLocale === "ko" ? "이 실패 원인을 찾아 고치고 다시 시도해줘." : "Find the cause of this failure, fix it, and retry.");
      return;
    }
    const prompt = appLocale === "ko"
      ? `실패 원장을 읽고 원인을 해결한 뒤 재시도해줘. runId=${failureFocus.runId ?? "없음"}, 오류=${failureFocus.failureCode ?? failureFocus.errorCode ?? "실행 오류"}`
      : `Read the failure receipt, fix the cause, and retry. runId=${failureFocus.runId ?? "none"}, error=${failureFocus.failureCode ?? failureFocus.errorCode ?? "runtime failure"}`;
    void startRun(chatId, null, null, prompt, "conversation", {
      displayUserMessage: false,
      promptOrigin: "system",
      ...(failureFocus.runId ? { sourceRunId: failureFocus.runId } : {}),
    }).catch((cause) => requestOneOperationalRecovery("one-failure-review", cause));
  }, [appLocale, busy, conversation?.id, failureFocus, startRun]);

  const openTask = useCallback((taskId: string) => {
    void (async () => {
      const api = ipc();
      if (!api) {
        requestOneOperationalRecovery("one-search-open-task", new Error("Desktop bridge unavailable"));
        return;
      }
      try {
        // Search hits are snapshots. Resolve the exact Task and its chat again
        // before navigation so an archived/deleted/stale hit cannot lead to an
        // empty same-route render.
        const projection = await getOneTaskProjection(
          api,
          taskId,
          activeChatIds,
          confirmations,
          oneProfile,
          appLocale,
        );
        if (!projection?.chatId || !projection.chat) {
          throw new Error("The selected Task or its conversation no longer exists");
        }

        setRailOpen(false);
        setSearchOpen(false);
        selectedTaskIdRef.current = projection.taskId;
        selectedConversationIdRef.current = null;
        setSelected(projection);
        setConversation(null);
        oneTranscriptRevisionRef.current += 1;
        setMessages([]);
        setReceipt(null);
        rememberLast(projection.chatId);
        nav.openTask(projection.taskId);
        await refreshAll({ includeOrg: false });
      } catch (cause) {
        requestOneOperationalRecovery("one-search-open-task", cause);
      }
    })();
  }, [activeChatIds, appLocale, confirmations, oneProfile, refreshAll, router, nav]);

  const openConversation = useCallback((chatId: string) => {
    setRailOpen(false);
    setSearchOpen(false);
    const sameConversationRoute = selectedTaskIdRef.current === null
      && selectedConversationIdRef.current === chatId;
    selectedTaskIdRef.current = null;
    selectedConversationIdRef.current = chatId;
    const nextConversation = conversations.find((chat) => chat.id === chatId) ?? null;
    if (nextConversation) {
      setSelected(null);
      setConversation(nextConversation);
      setActiveThreadChat(nextConversation);
      // Re-clicking this room keeps the same URL, so the hydration effect does
      // not run again. Clearing here used to cancel an in-flight read (or erase
      // an already loaded transcript) and leave only run/result cards behind.
      if (!sameConversationRoute) {
        oneTranscriptRevisionRef.current += 1;
        setMessages([]);
        setReceipt(null);
      }
    }
    rememberLast(chatId);
    nav.openChat(chatId);
    void refreshAll({ includeOrg: false });
  }, [conversations, refreshAll, router, nav]);

  // "세션 열기" on a One→teammate handoff line: open that exact session and,
  // like entering a teammate from the rail, acknowledge its unread result.
  const openDispatchedSession = useCallback((chatId: string) => {
    openConversation(chatId);
    const api = ipc();
    if (!api?.chats?.get || !api?.oneOrg?.markRead) return;
    void (async () => {
      try {
        const chat = await api.chats.get(chatId);
        const member = oneOrgState?.members.find((item) => item.installedAgentId === chat?.agentId && !item.archivedAt);
        if (!member || member.unreadCount <= 0) return;
        setOneOrgState(await api.oneOrg.markRead({ id: member.id, expectedUnreadGeneration: member.unreadGeneration }));
      } catch {
        // A newer result arrived meanwhile: keep the dot, the rail shows the latest.
      }
    })();
  }, [oneOrgState?.members, openConversation]);

  const openLatestOneSession = useCallback(() => {
    const latest = conversations
      .filter((chat) => isOneOwnedSession(chat, taskforces))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
    if (latest) {
      openConversation(latest.id);
      return;
    }
    startNewConversation();
  }, [conversations, openConversation, startNewConversation, taskforces]);


  /*
   * 마지막으로 보던 대화로 돌아간다 — 앱을 껐다 켜도, 다른 화면에 다녀와도.
   * 주소에 대화가 이미 지정돼 있거나, 방금 "새 대화"를 누른 참이면 건드리지 않는다.
   * 기억된 대화가 목록에 없으면(지워졌으면) 기억을 버리고 홈에 머문다.
   */
  const oneConversationRestoredRef = useRef(false);
  useEffect(() => {
    if (oneConversationRestoredRef.current) return;
    if (selectedConversationId || selectedTaskId) { oneConversationRestoredRef.current = true; return; }
    if (homeTransitionPendingRef.current) return;
    const remembered = readLastOneConversation();
    if (!remembered) { oneConversationRestoredRef.current = true; return; }
    oneConversationRestoredRef.current = true;
    // 목록이 채워지기를 기다리지 않는다 — 목록은 늦게 오거나 비어 있을 수 있고, 그러면
    // 사용자는 홈에 떨어진 채 남는다("켤 때마다 대화가 날아간다"). 기억한 대화를 바로 열고,
    // 그 대화가 이미 사라졌다면 아래에서 기억을 버린다.
    void (async () => {
      try {
        const api = ipc();
        const chat = api ? await api.chats.get(remembered).catch(() => null) : null;
        if (!chat || chat.archivedAt) { rememberLast(null); return; }
        openConversation(remembered);
      } catch {
        rememberLast(null);
      }
    })();
  }, [selectedConversationId, selectedTaskId, openConversation]);
  const openTaskforce = useCallback((taskforce: OneTaskforce) => {
    openConversation(taskforce.chatId);
  }, [openConversation]);

  const createTaskforce = useCallback(async (input: { title: string; description: string; memberAgentIds: string[] }) => {
    const api = ipc();
    if (!api?.oneTaskforces) throw new Error("Desktop bridge unavailable");
    setTaskforceBusy(true);
    try {
      const created = await api.oneTaskforces.create(input);
      setTaskforceDialogOpen(false);
      setTaskforceEditingId(null);
      selectedTaskIdRef.current = null;
      selectedConversationIdRef.current = created.chatId;
      nav.openChat(created.chatId);
      await refreshAll({ includeOrg: false });
    } finally {
      setTaskforceBusy(false);
    }
  }, [refreshAll, router, nav]);

  // "같은 멤버로 새 단톡 만들기" — 해체(T7) 세션의 참여자 스냅샷(I2)에서 재구성하되,
  // 지금 조직에 살아 있는 멤버만 앉힌다(만들기 계약이 활성 스태프만 허용).
  const continueDissolvedSeat = useCallback(async () => {
    const sourceChat = conversations.find((chat) => chat.id === activeThreadChatId) ?? null;
    const activeMembers = new Set(
      (oneOrgState?.members ?? [])
        .filter((member) => !member.archivedAt && member.statusKind !== "locked" && member.statusKind !== "failed")
        .map((member) => member.installedAgentId),
    );
    const memberAgentIds = (sourceChat?.participants ?? [])
      .map((participant) => participant.agentId)
      .filter((agentId): agentId is string => Boolean(agentId && activeMembers.has(agentId)));
    const baseTitle = (activeSeat?.title || sourceChat?.seatLabel || sourceChat?.title || "").trim()
      || (appLocale === "ko" ? "단톡방" : "Group");
    await createTaskforce({
      title: appLocale === "ko" ? `${baseTitle} (이어가기)` : `${baseTitle} (continued)`,
      description: "",
      memberAgentIds,
    });
  }, [activeSeat, activeThreadChatId, appLocale, conversations, createTaskforce, oneOrgState?.members]);

  const updateTaskforce = useCallback(async (input: { id: string; title: string; expectedTitle: string; description: string; memberAgentIds: string[]; expectedRevision: number; expectedMemberAgentIds: string[] }) => {
    const api = ipc();
    if (!api?.oneTaskforces) throw new Error("Desktop bridge unavailable");
    setTaskforceBusy(true);
    try {
      await api.oneTaskforces.update(input);
      await refreshAll({ includeOrg: false });
      setTaskforceDialogOpen(false);
      setTaskforceEditingId(null);
    } finally {
      setTaskforceBusy(false);
    }
  }, [refreshAll]);

  const removeTaskforce = useCallback(async (input: { id: string; expectedRevision: number }) => {
    const api = ipc();
    if (!api?.oneTaskforces) throw new Error("Desktop bridge unavailable");
    const target = taskforces.find((taskforce) => taskforce.id === input.id);
    setTaskforceBusy(true);
    try {
      await api.oneTaskforces.remove(input);
      setTaskforceDialogOpen(false);
      setTaskforceEditingId(null);
      if (target?.chatId === activeThreadChatId) {
        selectedConversationIdRef.current = null;
        setConversation(null);
        oneTranscriptRevisionRef.current += 1;
        setMessages([]);
        setSurface(null);
        setReceipt(null);
        nav.home("replace");
      }
      await refreshAll({ includeOrg: false });
    } finally {
      setTaskforceBusy(false);
    }
  }, [activeThreadChatId, refreshAll, router, nav, taskforces]);

  const removeConversation = useCallback(async (chatId: string) => {
    const api = ipc();
    if (!api?.chats?.remove) {
      requestOneOperationalRecovery("one-chat-remove", new Error("Desktop bridge unavailable"));
      return;
    }
    if (activeChatIds.includes(chatId)) {
      await alertPopup(appLocale === "ko" ? "실행 중인 대화는 먼저 중지한 뒤 삭제할 수 있어요." : "Stop the active run before deleting this conversation.", { locale: appLocale, tone: "warning" });
      return;
    }
    const target = conversations.find((item) => item.id === chatId);
    const title = target ? briefingSourceName(target.title, appLocale) : (appLocale === "ko" ? "이 대화" : "this conversation");
    if (!await confirmPopup(appLocale === "ko" ? `\"${title}\" 대화를 삭제할까요?` : `Delete \"${title}\"?`, { locale: appLocale, title: appLocale === "ko" ? "대화 삭제" : "Delete conversation", confirmLabel: appLocale === "ko" ? "삭제" : "Delete", tone: "danger" })) return;
    try {
      await api.chats.remove(chatId);
      if (selectedConversationIdRef.current === chatId) {
        selectedConversationIdRef.current = null;
        setConversation(null);
        oneTranscriptRevisionRef.current += 1;
        setMessages([]);
        setSurface(null);
        setReceipt(null);
        nav.home("replace");
      }
      await refreshAll();
    } catch (cause) {
      requestOneOperationalRecovery("one-chat-remove", cause);
    }
  }, [activeChatIds, appLocale, conversations, refreshAll, router, nav]);

  const mutateTaskArchive = useCallback(async (taskId: string, operation: "archive" | "restore") => {
    const api = ipc();
    if (archiveMutationTaskId) return;
    if (!api?.oneSearch) {
      requestOneOperationalRecovery("one-task-archive", new Error("Desktop bridge unavailable"));
      return;
    }
    setArchiveMutationTaskId(taskId);
    setSearchFailed(false);
    try {
      const initialTask = await api.tasks.get(taskId);
      if (!initialTask?.originChatId) throw new Error(tFor(appLocale, "one.shell.archive.original_conversation_unavailable"));
      const chat = await api.chats.get(initialTask.originChatId);
      const task = await api.tasks.get(taskId);
      if (!chat || !task || task.originChatId !== chat.id) {
        throw new Error(tFor(appLocale, "one.shell.archive.binding_changed"));
      }
      await api.oneSearch.mutateArchive({
        contractVersion: ONE_SEARCH_CONTRACT_VERSION,
        taskId: task.id,
        expectedTaskVersion: task.version,
        expectedOriginChatUpdatedAt: chat.updatedAt,
        operation,
        confirmedByUser: true,
      });
      if (operation === "archive" && selectedTaskIdRef.current === taskId) {
        setSelected(null);
        oneTranscriptRevisionRef.current += 1;
        setMessages([]);
        setSurface(null);
        setReceipt(null);
        nav.home("push");
      }
      await refreshAll();
      const value = query.replace(/\s+/g, " ").trim();
      if (searchOpen && value) {
        await requestOneSearch({ query: value, includeArchived: searchIncludeArchived });
      }
    } catch (cause) {
      requestOneOperationalRecovery("one-archive", cause);
      setSearchFailed(false);
      setError(null);
    } finally {
      setArchiveMutationTaskId(null);
    }
  }, [archiveMutationTaskId, appLocale, query, refreshAll, requestOneSearch, router, nav, searchIncludeArchived, searchOpen]);

  const loadMoreSearchResults = useCallback(() => {
    const value = query.replace(/\s+/g, " ").trim();
    if (!value || !searchNextCursor || searchLoading || searchLoadingMore) return;
    void requestOneSearch({
      query: value,
      includeArchived: searchIncludeArchived,
      cursor: searchNextCursor,
      append: true,
    });
  }, [query, requestOneSearch, searchIncludeArchived, searchLoading, searchLoadingMore, searchNextCursor]);

  const filtered = useMemo(() => {
    const value = query.trim().toLocaleLowerCase();
    if (!value) return projections;
    return projections.filter((item) => `${item.display.title} ${item.display.summary} ${item.taskId}`.toLocaleLowerCase().includes(value));
  }, [projections, query]);
  const filteredConversations = useMemo(() => {
    const value = query.trim().toLocaleLowerCase();
    if (!value) return conversations;
    return conversations.filter((item) => `${item.title} ${item.id}`.toLocaleLowerCase().includes(value));
  }, [conversations, query]);
  const oneOrgConversationResults = useMemo<OneOrgSearchItem[]>(() => conversations.slice(0, 24).map((item) => ({
    id: item.id,
    title: item.title || (appLocale === "ko" ? "제목 없는 대화" : "Untitled conversation"),
    detail: new Date(item.updatedAt).toLocaleString(appLocale === "ko" ? "ko-KR" : "en-US"),
  })), [appLocale, conversations]);
  const oneOrgHistoryResults = useMemo<OneOrgSearchItem[]>(() => (computerHistory?.entries || []).slice(0, 24).map((item) => ({
    id: item.id,
    title: item.title,
    detail: item.body,
  })), [computerHistory?.entries]);
  const actionableConfirmations = useMemo(
    () => confirmations.filter((item) => !isPendingConfirmationSnoozed(item)),
    [confirmations],
  );
  const reactiveBriefing = useMemo(() => chooseOneBriefing(projections, actionableConfirmations, appLocale), [actionableConfirmations, appLocale, projections]);
  // The empty composer does not recruit the user into a detector-generated
  // review. Keep actual outcomes, failures, and pending runtime decisions;
  // active work already has its own conversation and organisation row.
  const rawBriefing: DisplayBriefing = useMemo(() => (
    reactiveBriefing.kind === "working"
      ? chooseOneBriefing([], [], appLocale)
      : reactiveBriefing
  ), [appLocale, reactiveBriefing]);
  const rawBriefingSignature = useMemo(() => briefingSignature(rawBriefing), [rawBriefing]);
  useEffect(() => {
    const expiresAt = readBriefingDismissal(rawBriefingSignature);
    setDismissedBriefing(expiresAt ? { signature: rawBriefingSignature, expiresAt } : null);
    if (!expiresAt) return;
    const delay = Math.min(expiresAt - Date.now(), 2_147_000_000);
    const timer = window.setTimeout(() => setDismissedBriefing((current) => current?.signature === rawBriefingSignature ? null : current), Math.max(0, delay));
    return () => window.clearTimeout(timer);
  }, [rawBriefingSignature]);
  const briefing: DisplayBriefing = dismissedBriefing?.signature === rawBriefingSignature && dismissedBriefing.expiresAt > Date.now()
    ? chooseOneBriefing([], [], appLocale)
    : rawBriefing;
  const selectedPendingConfirmation = activeThreadChatId
    ? confirmations.find((item) => item.chatId === activeThreadChatId) ?? null
    : null;
  const selectedConfirmation = activeThreadChatId
    ? actionableConfirmations.find((item) => item.chatId === activeThreadChatId) ?? null
    : null;
  const visibleSelectedConfirmation = selectedConfirmation && decisionCards.closed.some((item) => item.card.key === decisionCardKey(selectedConfirmation))
    ? null
    : selectedConfirmation;
  // One 첫 요청 카드(PLAN §5) — 홈·새 One 세션·단톡방이 같은 판정 하나를 쓴다.
  const firstRequestEntry = oneFirstRequestCardsEntry({
    hasSelectedTask: Boolean(selected),
    hasConversation: Boolean(conversation),
    messageCount: messages.length,
    busy: workBusy,
    // 기록이 아직 안 온 대화는 "첫 요청 전"이 아니다 — 로딩 중 추천이 번쩍이지 않게.
    preparing: Boolean(teamPreflight || preflightPrompt) || (Boolean(activeThreadChatId) && hydratedThreadChatId !== activeThreadChatId),
    isGroupRoom: Boolean(activeTaskforce),
    isOneSession: activeOneSelected,
    isSeatSession: Boolean(activeOneMember) && !activeTaskforce && !activeOneSelected,
    sessionUnavailable: activeDirectSessionUnavailable || activeSeatDissolved || activeSeatEmpty,
  });
  // 새 세션 추천 — One 은 PLAN 의 세 장, 좌석은 그 에이전트 패키지가 선언한 것만(없으면 블록 없음).
  const firstRequestCards: OneFirstRequestSuggestion[] = firstRequestEntry === "seat"
    ? (seatSuggestionRead && seatSuggestionRead.agentId === activeOneMember?.installedAgentId ? seatSuggestionRead.items : [])
      .map((item) => ({
        id: item.id,
        title: item.title[appLocale === "ko" ? "ko" : "en"],
        description: item.description ? item.description[appLocale === "ko" ? "ko" : "en"] : null,
        prompt: item.prompt,
        icon: "wand" as const,
      }))
    : firstRequestEntry ? oneFirstRequestSuggestionCards(appLocale) : [];
  // 보내지 않는다 — 입력창에 채우고 초점만 옮긴다. 고쳐서 보내는 것은 사람이다.
  const insertFirstRequestPrompt = (card: OneFirstRequestSuggestion, mode: "replace" | "append" = "replace") => {
    // A draft is never overwritten without the owner choosing to (the card asks inline).
    setComposer(current => mode === "append" && current.trim() ? `${current.replace(/\s+$/, "")}\n\n${card.prompt}` : card.prompt);
    window.requestAnimationFrame(() => {
      const input = composerInputRef.current;
      if (!input) return;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
  };
  // 첫 화면에서 좌석 붙이기 — 조직도의 기존 추가 시트(로컬/Cloud/Hub → materialize → 좌석)를 그대로 연다.
  const openSeatAttachFromHome = () => {
    setRailMode("organisation");
    setAgentPickerRequest({ token: ++orgSheetSerial.current, source: "my" });
  };
  const selectedSuggestion = useMemo(() => {
    if (!selected || !oneSuggestions || selected.canonicalStatus !== "completed") return null;
    return oneSuggestions.suggestions.find((suggestion) =>
      suggestion.originTaskId === selected.taskId && (
        suggestion.status === "accepted_for_review" ||
        (suggestion.status === "open" && actionableConfirmations.length === 0 && !briefingSnapshot?.candidate)
      )) ?? null;
  }, [actionableConfirmations.length, briefingSnapshot?.candidate, oneSuggestions, selected]);
  const selectedMemoryCandidate = null as import("@/lib/types").OneMemoryCandidate | null; // Historical candidates are audit, never approval prompts.
  const selectedValueClosure = useMemo(() => {
    if (!selected || !oneValueClosures) return null;
    const declaredRef = surface?.taskId === selected.taskId
      ? surface.blocks.find((block) => block.type === "ValueClosure")?.valueClosureRef ?? null
      : null;
    const taskClosures = oneValueClosures.closures
      .filter((record) => record.closure.taskId === selected.taskId);
    if (declaredRef) {
      return taskClosures.find((record) => record.closure.valueClosureId === declaredRef) ?? null;
    }
    return taskClosures
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0] ?? null;
  }, [oneValueClosures, selected, surface]);
  const selectedImprovementProof = useMemo(() => {
    if (!selected || !oneImprovementProofs) return null;
    const declaredRef = surface?.taskId === selected.taskId
      ? surface.blocks.find((block) => block.type === "ImprovementProof")?.improvementProofRef ?? null
      : null;
    const taskProofs = oneImprovementProofs.proofs.filter((record) =>
      record.proof.taskId === selected.taskId
      && record.currentTaskVersion === selected.canonicalVersion);
    if (declaredRef) {
      return taskProofs.find((record) => record.proof.improvementProofId === declaredRef) ?? null;
    }
    return taskProofs
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0] ?? null;
  }, [oneImprovementProofs, selected, surface]);
  const selectedExperienceReuse = useMemo(() => {
    if (!selected || !selectedValueClosure || !oneExperienceReuse) return null;
    return oneExperienceReuse.receipts
      .filter((record) =>
        record.receipt.taskId === selected.taskId
        && record.receipt.taskVersion === selected.canonicalVersion
        && record.receipt.valueClosureId === selectedValueClosure.closure.valueClosureId
        && record.receipt.valueClosureVersion === selectedValueClosure.version)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0] ?? null;
  }, [oneExperienceReuse, selected, selectedValueClosure]);
  // 표시 규칙은 one-decision-receipt.ts가 단독으로 갖는다 — 지나간 선택이 대화 맨
  // 아래에 눌어붙던 회귀(제보)를 그 규칙의 케이스 게이트가 지킨다.
  const latestCommittedAnswer = useMemo(() => (
    selected?.chatId
      ? visibleDecisionReceipt(committedAnswers, messages, {
          hasPendingConfirmation: Boolean(selectedPendingConfirmation),
        })
      : null
  ), [committedAnswers, messages, selected?.chatId, selectedPendingConfirmation]);
  const executionAvailable = Boolean(ipc());
  const connectedMobileDeviceIds = mobileStatus?.connectedDeviceIds ?? [];
  const connectedMobile = Boolean(
    mobileStatus?.running
    && mobileStatus.devices.some((device) =>
      !device.revokedAt && connectedMobileDeviceIds.includes(device.deviceId)),
  );
  const connectionLabel = !executionAvailable
    ? tFor(appLocale, "one.shell.conn.disconnected")
    : connectedMobile
      ? tFor(appLocale, "one.shell.conn.mobile_connected")
      : tFor(appLocale, "one.shell.conn.desktop_ready");
  // One opens as a conversation, not an onboarding/upgrade card. Activation
  // state remains durable in Main for continuity, but it never owns the home
  // surface or suppresses One's greeting.
  const activationForeground = false;
  const activationBlocksIntro = false;
  const showWeeklyReflection = shouldPresentOneWeeklyReflection({
    onHome: !selected && !conversation,
    hasOpenReflection: oneWeeklyReflection?.reflection?.status === "open",
    activationForeground,
    busy,
    briefingKind: briefing.kind,
    hasProactiveBriefing: Boolean(briefing.proactive),
  });
  const oneIntroPending = Boolean(
    oneIntroState
    && oneIntroState.acknowledgedIntroVersion < oneIntroState.currentIntroVersion,
  );
  const introBlockingCategory: OneFeatureIntroBlockingStateCategory | null = !oneIntroPending
    ? null
    : !loaded
      ? "authority_unknown"
      : actionableConfirmations.length > 0
        ? "pending_approval"
        : activeChatIds.length > 0
          ? "active_task"
          : error
            ? "blocking_error"
            : UPDATE_BLOCKING_STATES.has(updaterState?.status ?? "idle")
              ? "app_update"
              : selected?.status.value === "failed"
                ? "failed_task"
                : activationBlocksIntro
                  ? "route_ineligible"
                : null;
  // Memory Map is the first and stable One surface. Product education remains
  // available explicitly from "About One" via replayToken, but it must never
  // interrupt a fresh launch or cover the map automatically.
  const introEligible = false;
  const presentRichOutputRail = useCallback(() => {
    setContextRailOpen(true);
    requestReadableContextRailWidth(preferredContextResultWidth());
  }, [requestReadableContextRailWidth, setContextRailOpen]);
  const focusOneOutput = useCallback(() => {
    presentRichOutputRail();
    window.requestAnimationFrame(() => {
      resultTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }, [presentRichOutputRail]);
  // TaskSidePanel observes scoped browser events while the person's explicit
  // panel choice remains authoritative.
  const presentBrowserOutput = useCallback((url: string) => {
    void url;
    // A runtime navigation updates the available view; only an explicit
    // person action may reveal a closed panel.
  }, []);
  /*
   * 산출물이나 터미널 기록이 하나라도 있으면 오른쪽 패널을 저 혼자 열던 자리
   * (제거, 사용자 지시 "우측사이드바 디폴트로 접히고"). 열림 상태가
   * 저장까지 돼서, 한 번 무언가를 만든 뒤로는 모든 대화가 패널을 편 채로
   * 시작했다(실측: 지운 직후에도 다시 true 로 저장됨). 결과는 이제 대화 안의
   * 결과 카드로 알리고, 패널은 사람이 열 때 열린다.
   */
  const openCreateAgentDialog = useCallback((seed?: OneAgentDraftSeed) => {
    if (seed) {
      createAgentSeedTokenRef.current += 1;
      setCreateAgentSeed({
        token: createAgentSeedTokenRef.current,
        name: seed.name,
        title: seed.title,
        description: seed.description,
      });
    } else {
      setCreateAgentSeed(null);
    }
    setCreateAgentOpen(true);
  }, []);
  const handleOneSemanticAction = useCallback((action: OneSurfaceSemanticAction) => {
    if (!action.enabled || busy) return;
    if (action.intent === "open_work") {
      focusOneOutput();
      return;
    }
    if (action.intent === "open_asset") {
      const kind = action.targetRef?.split(":", 1)[0];
      if (kind === "agent") router.push("/library/agents");
      else if (kind === "team") router.push("/library/agents");
      else if (kind === "automation") {
        const request = action.instruction || action.description || action.label;
        setComposer(`@graph ${request}`);
        window.requestAnimationFrame(() => composerInputRef.current?.focus());
      } else focusOneOutput();
      return;
    }
    if (action.intent === "run_automation" || action.intent === "open_automation") {
      // targetRef carries the registered automation id (optionally namespaced
      // "automation:<id>"). Work Graph stays the background engine; One keeps
      // the person in the conversation and renders the state here.
      const rawRef = action.targetRef ?? "";
      const automationId = rawRef.startsWith("automation:") ? rawRef.slice("automation:".length) : rawRef;
      if (action.intent === "run_automation" && automationId) {
        const api = ipc();
        if (!api) {
          setActionNotice(appLocale === "ko"
            ? "Desktop에 연결되지 않아 자동화를 실행하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요."
            : "The automation did not run because Desktop is unavailable. Check the connection and try again.");
          return;
        }
        if (automationRunPendingRef.current.has(automationId)) {
          setActionNotice(appLocale === "ko"
            ? "이 자동화의 실행 결과를 확인하는 중입니다."
            : "Waiting for this automation's run result.");
          return;
        }
        automationRunPendingRef.current.add(automationId);
        setActionNotice(appLocale === "ko" ? "자동화를 실행하고 최종 상태를 확인하는 중입니다…" : "Running the automation and checking its final status…");
        void api.automations.runNow(automationId).then((result) => {
          if (!result?.accepted || result.automationId !== automationId || !result.status) {
            throw new Error(result?.error || "automation_run_receipt_incomplete");
          }
          const safeOutput = withoutRuntimeEnvelopes(result.output, appLocale).slice(0, 1_200);
          const safeError = withoutRuntimeEnvelopes(result.error, appLocale).slice(0, 600);
          const actualResult = [safeOutput, safeError && safeError !== safeOutput ? safeError : ""]
            .filter(Boolean)
            .join(" · ");
          if (actualResult) {
            setActionNotice(appLocale === "ko"
              ? `자동화 실행 결과(${result.status}): ${actualResult}`
              : `Automation result (${result.status}): ${actualResult}`);
            return;
          }
          // A terminal receipt without a safe textual result still has a
          // durable graph/run history. Open that exact automation instead of
          // reducing a real action to a generic "completed" toast.
          router.push(`/automation/flow?id=${encodeURIComponent(automationId)}`);
        }).catch((cause: unknown) => {
          const raw = cause instanceof Error
            ? cause.message.replace(/^Error invoking remote method '[^']+':\s*Error:\s*/, "")
            : "";
          if (/reconciliation_pending|ambiguous_side_effect|reconciliation required/i.test(raw)) {
            setActionNotice(appLocale === "ko"
              ? "이전 실행의 실제 결과를 먼저 확정해 주세요. 중복 동작을 막기 위해 새 실행은 시작하지 않았습니다."
              : "Confirm the previous run's actual result first. A new run was not started to prevent duplicate actions.");
          } else {
            const detail = withoutRuntimeEnvelopes(raw, appLocale);
            setActionNotice(detail || (appLocale === "ko"
              ? "자동화를 실행하지 못했습니다. 실행 기록과 연결 상태를 확인한 뒤 다시 시도해 주세요."
              : "The automation did not run. Check its run history and connections, then try again."));
          }
        }).finally(() => {
          automationRunPendingRef.current.delete(automationId);
        });
      } else {
        const request = action.instruction || action.description || action.label;
        setComposer(`@graph ${request}`);
        window.requestAnimationFrame(() => composerInputRef.current?.focus());
      }
      return;
    }
    if (action.intent === "open_build") {
      openCreateAgentDialog({
        name: action.label || (appLocale === "ko" ? "새 에이전트" : "New agent"),
        title: action.description,
        description: action.instruction,
      });
      return;
    }
    if (action.intent === "toggle_mcp_server") {
      // The MCP card carries its own per-server toggle; the semantic action is
      // the fallback route to the library screen where keys/toggles live.
      router.push("/library/mcps");
      return;
    }
    if (!["try_result", "refine_result", "reuse_result", "prepare_share"].includes(action.intent)) {
      if (action.instruction) {
        setComposer(action.instruction);
        window.requestAnimationFrame(() => composerInputRef.current?.focus());
      } else focusOneOutput();
      return;
    }
    const chatId = selected?.chatId ?? conversation?.id;
    if (!chatId || !action.instruction) return;
    void startRun(
      chatId,
      selected?.taskId ?? null,
      selected?.canonicalVersion ?? null,
      action.instruction,
      selected ? "task" : "conversation",
      { displayUserMessage: false },
    );
  }, [appLocale, busy, conversation?.id, focusOneOutput, openCreateAgentDialog, router, nav, selected, startRun]);
  const acceptSelectedResult = useCallback(async () => {
    const api = ipc();
    if (
      !api
      || !selected
      || selected.canonicalStatus !== "partial"
      || !selected.chatId
      || !receipt
      || receipt.status !== "completed"
      || receipt.chatId !== selected.chatId
    ) throw new Error("Result acceptance is no longer available");
    await api.tasks.acceptResult({
      taskId: selected.taskId,
      expectedRunId: receipt.runId,
      expectedVersion: selected.canonicalVersion,
    });
    window.dispatchEvent(new CustomEvent("agentlas:tasks-changed"));
    await refreshAll();
  }, [receipt, refreshAll, selected]);
  const selectedCanContinueInPlace = Boolean(
    selected?.chatId && ["partial", "completed", "failed"].includes(selected.canonicalStatus ?? ""),
  );
  const selectedCanSteerActiveRun = Boolean(busy && selected?.chatId);
  const selectedReadOnly = Boolean(
    selected
    && !selectedCanSteerActiveRun
    && (!selected.chatId || (!selected.truth.mayStartExecution && !selectedCanContinueInPlace)),
  );
  /*
   * 이 질문에 지금 여기서 바로 답할 수 있나 — 못 한다면 왜인가(shared/ask-action-bar).
   * 새 메시지를 이미 보냈거나(접수 준비 중 포함) 실행이 돌고 있으면 옛 질문의 답을 확정하면
   * 안 된다. 실측(, 격리 앱): "Preparing" 중에 보기를 누르면 옛 질문 답이 확정돼
   * 두 번째 실행이 겹치고 "이전 요청 접수 불명"이 떴다. 그때는 답을 새 메시지로 보낸다.
   */
  const visibleConfirmationBlock: AskActionBlock = !visibleSelectedConfirmation
    ? "none"
    : selectedReadOnly ? "read_only"
    : teamPreflightBusy || questionOutrunByNewerUserMessage(visibleSelectedConfirmation, messages)
      ? "newer_message"
      // A run that is merely going (a Goal continuation keeps the room busy) does not block the answer any more
      // (no-dead-end sweep, measured live: a busy click only selected the option and nothing was sent).
      // The tap answers: answerConfirmation's busy branch saves the answer in Main and hands it to the running turn,
      // like the Work card (ba80e9748). An answer outrun by a newer owner message still goes out as a new message.
      : "none";
  // PRD §4.14 — 만료 판정이 **읽을 때만** 일어나서, 화면의 카드는 만료 뒤에도 눌렸다.
  // 화면도 시각으로 판단한다(제안 수명은 30분이다).
  const teamPreflightExpired = Boolean(teamPreflight && isOneTeamPreflightExpired(teamPreflight, nowTick));
  const teamDecisionPending = Boolean(
    teamPreflight
    && !teamPreflightExpired
    && isOneTeamPreflightPendingStatus(teamPreflight.status),
  );
  // A just-created home run briefly enters preflight before its chat binding
  // arrives. Keep next-turn settings interactive throughout that phase and an
  // attached live run. Only message submission waits for an unresolved staffing
  // decision; settled read-only history locks both surfaces.
  const composerSettingsBlocked = !busy && !teamPreflightBusy && (selectedReadOnly || activeDirectSessionUnavailable);
  const composerInteractionBlocked = composerSettingsBlocked || teamDecisionPending || activeDirectSessionUnavailable;
  // A running room is almost always busy: files picked while it runs go with the next direction (fileGroupId, queued),
  // the same path addAttachmentFiles already accepts. Disabling the + button while busy left supervisor and Goal rooms
  // with no way to attach at all.
  const composerAttachmentBlocked = teamPreflightBusy || selectedReadOnly || teamDecisionPending || activeDirectSessionUnavailable;
  const oneDisplayName = oneProfile?.displayName.trim() || "One";
  /*
   * One 의 얼굴. 프로필에서 고른 캐릭터가 있으면 그것이고, 없으면 지금까지의 기본이다.
   * 고를 수 있게 만들어 놓고 화면이 옛 얼굴을 계속 그리면 그 기능은 없는 것과 같다.
   */
  const oneAvatarTone = oneProfile?.avatarIcon?.trim() || "character:orange-dino";
  // One mailbox (rail third tab). Main owns every count and thread; this only mirrors it.
  const mail = useOneMail();
  // Shown whenever the plan offers agent mail; greyed until an address exists
  // (then the centre shows one "create address" card, never an empty inbox).
  const mailTabVisible = mail.signedIn && Boolean(mail.entitlement);
  useEffect(() => {
    const events = ipcEvents();
    if (!events?.onAgentMailOpen) return;
    return events.onAgentMailOpen(({ threadId }) => {
      setRailMode("mail");
      if (threadId) mail.select({ kind: "thread", id: threadId });
    });
  }, [mail.select, setRailMode]);
  useEffect(() => {
    // Signed out or the plan no longer offers mail: leave the Mail tab.
    if (railMode === "mail" && mail.loaded && !mailTabVisible) setRailMode("sessions");
  }, [railMode, mail.loaded, mailTabVisible, setRailMode]);
  // Arriving at a specific conversation (notification, Work, dashboard link) must show
  // it. The rail mode is remembered across visits, so a last-used Mail tab covered the
  // requested chat with the mailbox list (QA).
  const arrivedChatIdRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const previous = arrivedChatIdRef.current;
    arrivedChatIdRef.current = selectedConversationId;
    if (!selectedConversationId || previous === selectedConversationId) return;
    if (railMode === "mail") setRailMode("sessions");
  }, [selectedConversationId]); // eslint-disable-line react-hooks/exhaustive-deps
  // A direct room belongs to its seated agent; the general room and a taskforce
  // synthesis belong to One. Never borrow either identity for user messages.
  const assistantSpeaker = activeTaskforce
    // A line with no speaker in a group room is the room's own (a failure or a limit), never the personal agent talking.
    ? { label: appLocale === "ko" ? "방 알림" : "Room notice", tone: oneAvatarTone, status: "quiet" as const, roomNotice: true as const }
    : activeOneMember
      ? { label: activeOneMember.displayName, tone: activeOneMember.icon, status: activeOneMember.statusKind }
      : { label: oneDisplayName, tone: oneAvatarTone, status: "quiet" as const };
  const approvalCtx = {
    lang: (appLocale === "ko" ? "ko" : "en") as "ko" | "en", now: Date.now(),
    agentName: (id: string) => memberForAgent(oneOrgState?.members, id)?.displayName ?? (activeOneMember?.installedAgentId === id ? activeOneMember.displayName : undefined),
  };
  const removeAttachmentDraft = useCallback((id: string) => {
    const current = attachmentDraftsRef.current;
    const removed = current.find((item) => item.id === id);
    if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
    const next = current.filter((item) => item.id !== id);
    attachmentDraftsRef.current = next;
    setAttachmentDrafts(next);
    setAttachmentError(null);
  }, []);
  const addAttachmentFiles = useCallback(async (files: FileList | File[]) => {
    // A running Goal room is almost always busy: files picked now go with the next direction (fileGroupId), so only
    // a read-only view or an unresolved team proposal still refuses them.
    if (selectedReadOnly || teamDecisionPending || teamPreflightBusy) {
      setAttachmentError(tFor(appLocale, "one.shell.attach.busy_error"));
      return;
    }
    const incoming = Array.from(files);
    const current = attachmentDraftsRef.current;
    if (current.length + incoming.length > ONE_ATTACHMENT_LIMITS.maxCount) {
      setAttachmentError(tFor(appLocale, "one.shell.attach.max_count", { max: ONE_ATTACHMENT_LIMITS.maxCount }));
      return;
    }
    const next: OneAttachmentDraft[] = [];
    let totalBytes = current.reduce((sum, item) => sum + item.size, 0);
    const errors: string[] = [];
    for (const original of incoming) {
      // A large photo or screenshot is shrunk to fit the image limit instead of refused.
      const file = await fitImageUnder(original, ONE_ATTACHMENT_LIMITS.maxImageBytes);
      let kind: OneAttachmentDraft["kind"] = attachmentKind(file);
      const perFileLimit = kind === "image" ? ONE_ATTACHMENT_LIMITS.maxImageBytes : ONE_ATTACHMENT_LIMITS.maxFileBytes;
      if (file.size > perFileLimit) {
        errors.push(tFor(appLocale, "one.shell.attach.file_limit", { name: file.name, limit: kind === "image" ? tFor(appLocale, "one.shell.attach.limit_image") : tFor(appLocale, "one.shell.attach.limit_file") }));
        continue;
      }
      if (totalBytes + file.size > ONE_ATTACHMENT_LIMITS.maxTotalBytes) {
        errors.push(tFor(appLocale, "one.shell.attach.total_limit", { name: file.name }));
        continue;
      }
      // Finder에서 복사한 파일은 preload가 실제 경로 capability를 받는다. 스크린샷,
      // 오디오·비디오와 브라우저가 만든 파일은 경로가 없으므로 Main이 허용 형식의
      // 바이트만 private staging으로 고정해 동일한 exact-file capability를 발급한다.
      const grant = await grantForDroppedFile(file)
        ?? await grantForPastedAttachment(file)
        // 이전 preload와의 일시적 호환: 새 bridge가 아직 없더라도 이미지 붙여넣기는 유지.
        ?? (kind === "image" ? await grantForPastedImage(file) : null);
      if (!grant || grant.kind !== "file") {
        if (!grant || grant.kind !== "directory") {
          errors.push(tFor(appLocale, "one.shell.attach.not_regular_file", { name: attachmentDisplayName(file, appLocale) }));
          continue;
        }
        kind = "directory";
      }
      const previewUrl = kind === "image" || (kind === "file" && file.type.startsWith("video/")) ? URL.createObjectURL(file) : null;
      next.push({
        id: uid(),
        grant,
        name: attachmentDisplayName(file, appLocale),
        mediaType: kind === "directory" ? "application/vnd.agentlas.directory+json" : file.type,
        size: file.size,
        kind,
        previewUrl,
      });
      totalBytes += file.size;
    }
    if (next.length > 0) {
      const merged = [...attachmentDraftsRef.current, ...next];
      attachmentDraftsRef.current = merged;
      setAttachmentDrafts(merged);
    }
    setAttachmentError(errors.length ? errors.join(" ") : null);
    if (attachmentInputRef.current) attachmentInputRef.current.value = "";
  }, [busy, appLocale, selectedReadOnly, teamDecisionPending, teamPreflightBusy]);

  useEffect(() => {
    const nextThread = activeThreadChatId ?? "new";
    if (attachmentThreadRef.current && attachmentThreadRef.current !== nextThread) clearAttachmentDrafts();
    attachmentThreadRef.current = nextThread;
  }, [activeThreadChatId, clearAttachmentDrafts]);
  const handleProfileChange = useCallback((profile: OneProfile) => setOneProfile(profile), []);
  const handleMemoryChange = useCallback((memory: OneMemoryState) => setOneMemory(memory), []);
  const handleMemoryUseOnceReady = useCallback((
    receipt: OneMemoryUseOnceReceipt,
    target: OneMemoryUseOnceTarget,
  ) => {
    setArmedOneMemoryUseOnce({ receipt, targetKey: oneMemoryUseOnceTargetKey(target) });
  }, []);
  const handleSuggestionsChange = useCallback((suggestions: OneSuggestionState) => setOneSuggestions(suggestions), []);
  const handleValueClosuresChange = useCallback((valueClosures: OneValueClosureState) => {
    const generation = identityGeneration.current;
    setOneValueClosures(valueClosures);
    void ipc()?.oneWeeklyReflection.get().then(value => {
      if (identityGeneration.current === generation) setOneWeeklyReflection(value);
    }).catch(() => undefined);
  }, []);
  const acknowledgeOneIntro = useCallback(async (resolution: OneFeatureIntroResolution) => {
    const api = ipc();
    if (!api?.oneFeatureIntro || !oneIntroState) return;
    let current = oneIntroState;
    if (current.acknowledgedIntroVersion >= current.currentIntroVersion) return;
    try {
      const next = await api.oneFeatureIntro.acknowledge({
        expectedStoreVersion: current.version,
        introVersion: current.currentIntroVersion,
        resolution,
        confirmedByUser: true,
      });
      setOneIntroState(next);
    } catch (cause) {
      requestOneOperationalRecovery("one-feature-intro", cause);
      try {
        current = await api.oneFeatureIntro.getState();
        if (current.acknowledgedIntroVersion >= current.currentIntroVersion) {
          setOneIntroState(current);
          return;
        }
        const next = await api.oneFeatureIntro.acknowledge({
          expectedStoreVersion: current.version,
          introVersion: current.currentIntroVersion,
          resolution,
          confirmedByUser: true,
        });
        setOneIntroState(next);
      } catch (retryCause) {
        requestOneOperationalRecovery("one-feature-intro", retryCause);
      }
    }
  }, [oneIntroState]);
  const manageImprovementAsset = useCallback((asset: OneImprovementReusedAssetV1) => {
    if (asset.assetType === "memory") {
      openOneSettings("memory");
      return;
    }
    if (asset.assetType === "automation") {
      setComposer(`@graph ${appLocale === "ko" ? "이 자동화를 검토하고 필요한 변경을 제안해줘" : "Review this automation and propose any needed changes"}: ${asset.assetRef}`);
      window.requestAnimationFrame(() => composerInputRef.current?.focus());
      return;
    }
    if (asset.assetType === "team") {
      router.push(`/library/agents?agentId=${encodeURIComponent(asset.assetRef)}`);
      return;
    }
    if (asset.assetType === "agent") {
      router.push("/library/agents");
      return;
    }
    focusOneOutput();
  }, [appLocale, focusOneOutput, openOneSettings, router, nav]);
  /*
   * 브리핑이 찾아낸 것을 One 이 **실제로 살펴보게** 한다.
   *
   * main 쪽에는 준비·예약·클레임·실패 라이프사이클이 완성돼 있었는데
   * (`electron/one/briefing-actions.ts`), 그 파이프라인의 유일한 열쇠인
   * `oneBriefingActionRef` 를 만드는 `oneBriefing:startAction` 을 렌더러가 **한 번도
   * 부르지 않았다**( 실측: `startAction` 문자열이 렌더러에 0건). 그래서
   * 브리핑 버튼은 항상 화면 이동만 했고, 800줄짜리 실행 경로는 어떤 조작으로도
   * 도달할 수 없었다.
   *
   * 계약이 `confirmedByUser: true` 를 리터럴로 요구한다 — 준비된 것을 보여주고 사용자가
   * 승낙해야 시작한다는 뜻이다. 그래서 준비(prepare) 와 시작(start) 을 두 단계로 둔다.
   * 실행은 `permission: "read"` 로 고정돼 있어 살펴보기만 하고 아무것도 바꾸지 않는다.
   */
  const [pendingBriefingAction, setPendingBriefingAction] = useState<OneBriefingActionPacket | null>(null);
  const pendingBriefingActionVisible = Boolean(
    pendingBriefingAction
    && briefing.proactive
    && pendingBriefingAction.candidateId === briefing.proactive.candidateId,
  );
  useEffect(() => {
    if (pendingBriefingAction && pendingBriefingAction.candidateId !== briefing.proactive?.candidateId) {
      // A prepared packet belongs to one exact detector receipt. Never leave
      // its confirmation attached to a newer or different home briefing.
      setPendingBriefingAction(null);
    }
  }, [briefing.proactive?.candidateId, pendingBriefingAction]);
  const reviewPreparedFinding = useCallback(async (candidate: OneProactiveBriefing) => {
    const api = ipc();
    if (!api) {
      requestOneOperationalRecovery("one-prepared-finding", new Error("Desktop bridge unavailable"));
      return;
    }
    setBriefingActionBusy(true);
    setError(null);
    try {
      const packet = await api.oneBriefing.prepareAction({
        candidateId: candidate.candidateId,
        expectedDetectedAt: candidate.detectedAt,
      });
      setPendingBriefingAction(packet);
    } catch (cause) {
      requestOneOperationalRecovery("one-prepared-finding", cause);
      setError(null);
      await refreshAll();
    } finally {
      setBriefingActionBusy(false);
    }
  }, [refreshAll]);

  const confirmBriefingAction = useCallback(async () => {
    const api = ipc();
    const packet = pendingBriefingAction;
    if (!packet) return;
    if (!api) {
      requestOneOperationalRecovery("one-prepared-finding", new Error("Desktop bridge unavailable"));
      return;
    }
    setBriefingActionBusy(true);
    setError(null);
    try {
      const result = await api.oneBriefing.startAction({
        packetId: packet.packetId,
        expectedPacketVersion: packet.version,
        candidateId: packet.candidateId,
        expectedDetectedAt: packet.expectedDetectedAt,
        confirmedByUser: true,
      });
      setPendingBriefingAction(null);
      if (!result.ok) {
        setError(null);
        requestOneOperationalRecovery("one-prepared-finding-start", result);
      }
      await refreshAll();
    } catch (cause) {
      requestOneOperationalRecovery("one-prepared-finding", cause);
      setError(null);
      await refreshAll();
    } finally {
      setBriefingActionBusy(false);
    }
  }, [pendingBriefingAction, refreshAll, appLocale]);

  const openPreparedFinding = useCallback((candidate: OneProactiveBriefing) => {
    if (candidate.preparedAction.kind === "open_task") return;
    const target = candidate.preparedAction.targetId;
    setComposer(candidate.preparedAction.kind === "open_project"
      ? (appLocale === "ko" ? `이 프로젝트를 One 안에서 검토해줘: ${target}` : `Review this project here in One: ${target}`)
      : `@graph ${appLocale === "ko" ? "이 자동화를 One 안에서 검토해줘" : "Review this automation here in One"}: ${target}`);
    window.requestAnimationFrame(() => composerInputRef.current?.focus());
  }, [appLocale]);
  const openProactiveTask = useCallback(async (candidate: OneProactiveBriefing) => {
    const api = ipc();
    if (candidate.source.kind !== "canonical_task" || candidate.preparedAction.kind !== "open_task") return;
    if (!api) {
      requestOneOperationalRecovery("one-prepared-finding", new Error("Desktop bridge unavailable"));
      return;
    }
    setBriefingActionBusy(true);
    setError(null);
    try {
      const exact = await api.oneBriefing.openTask({
        candidateId: candidate.candidateId,
        expectedDetectedAt: candidate.detectedAt,
        expectedTaskId: candidate.source.refId,
        expectedTaskVersion: candidate.source.taskVersion,
      });
      openTask(exact.taskId);
    } catch (cause) {
      requestOneOperationalRecovery("one-prepared-finding", cause);
      setError(null);
      await refreshAll();
    } finally {
      setBriefingActionBusy(false);
    }
  }, [openTask, refreshAll]);
  const applyProactiveFeedback = useCallback(async (candidate: OneProactiveBriefing, feedback: "later" | "not_important" | "wrong") => {
    const api = ipc();
    if (!api) {
      requestOneOperationalRecovery("one-prepared-finding", new Error("Desktop bridge unavailable"));
      return;
    }
    setError(null);
    try {
      const next = await api.oneBriefing.feedback({
        candidateId: candidate.candidateId,
        expectedDetectedAt: candidate.detectedAt,
        feedback,
      });
      setBriefingSnapshot(safeBriefingSnapshot(next));
    } catch (cause) {
      requestOneOperationalRecovery("one-prepared-finding", cause);
      setError(null);
      await refreshAll();
    }
  }, [refreshAll]);

  useEffect(() => {
    const api = ipc();
    const state = oneIntroState;
    const category = introBlockingCategory;
    if (!api?.oneFeatureIntro || !state || !category || !oneIntroPending) return;
    if (state.deferrals.some((item) =>
      item.introVersion === state.currentIntroVersion
      && item.blockingStateCategory === category)) return;
    const requestKey = `${state.currentIntroVersion}:${category}`;
    if (introDeferralInFlightRef.current === requestKey) return;
    introDeferralInFlightRef.current = requestKey;
    void api.oneFeatureIntro.defer({
      expectedStoreVersion: state.version,
      introVersion: state.currentIntroVersion,
      blockingStateCategory: category,
    }).then(setOneIntroState).catch(async () => {
      const latest = await api.oneFeatureIntro.getState().catch(() => null);
      if (latest) setOneIntroState(latest);
    }).finally(() => {
      if (introDeferralInFlightRef.current === requestKey) {
        introDeferralInFlightRef.current = null;
      }
    });
  }, [introBlockingCategory, oneIntroPending, oneIntroState]);

  const prepareUiFollowup = useCallback((prompt: string) => {
    if (!activeThreadChatId || activeThreadChatIdRef.current !== activeThreadChatId || busy || activeSeatDissolved || activeDirectSessionUnavailable) return false;
    setComposer(current => current.trim() ? `${current}\n\n${prompt}` : prompt);
    composerInputRef.current?.focus();
    return true;
  }, [activeThreadChatId, busy, activeSeatDissolved, activeDirectSessionUnavailable]);
  // One value for the per-message inline-UI providers, so their consumers re-render only when these change (perf
  // review R-07). The rare UI-only reply bubble keeps its literal: scripts/test-ui-instances-mounted.cjs pins it.
  const oneUiActions = useMemo(() => ({
    prepareFollowup: prepareUiFollowup, disabled: busy || activeSeatDissolved || activeDirectSessionUnavailable,
  }), [prepareUiFollowup, busy, activeSeatDissolved, activeDirectSessionUnavailable]);

  if (embedded && (!loaded || !conversation)) {
    // A pane of Space: no rail skeleton, and never the One home (this pane always has a chat).
    return <div className={styles.shell} data-embed="true"><div className={styles.loadingShell} role="status" aria-live="polite" data-one-embed-state={loaded ? "unavailable" : "loading"}>
      <main className={styles.loadingWorkspace}>{loaded ? <strong>{appLocale === "ko" ? "이 대화를 열 수 없어요." : "This conversation could not be opened."}</strong>
        : <><span className={styles.loadingSpinner} aria-hidden="true" /><strong>{tFor(appLocale, "one.shell.loading")}</strong></>}</main>
    </div></div>;
  }
  if (!loaded) {
    return <div className={styles.shell}><div className={styles.loadingShell} role="status" aria-live="polite">
      <aside className={styles.loadingRail}><span className={styles.loadingBrand} /><span /><span /><span /><span /></aside>
      <main className={styles.loadingWorkspace}><span className={styles.loadingSpinner} aria-hidden="true" /><strong>{tFor(appLocale, "one.shell.loading")}</strong><small>{appLocale === "ko" ? "조직, 대화, 태스크포스와 기록을 안전하게 불러오고 있습니다." : "Loading your organisation, chats, Taskforces, and history."}</small><LoadingEstimate locale={appLocale} operationKey="one-shell-startup" expectedSeconds={[2, 30]} /><div><i /><i /><i /></div></main>
      <aside className={styles.loadingContext}><span /><span /><span /><span /></aside>
    </div></div>;
  }

  return (
    <div className={styles.shell} data-embed={embedded ? "true" : undefined}>
      <div
        className={styles.body}
        inert={railMode === "settings" ? true : undefined}
        aria-hidden={railMode === "settings" ? true : undefined}
        data-rail-collapsed={railCollapsed ? "true" : "false"}
        data-rail-open={railOpen ? "true" : "false"}
        data-context-rail={outputRailTakesSpace ? "true" : "false"}
        data-context-rail-kind={oneOutputKind}
        data-task-active={selected || conversation ? "true" : "false"}
        data-home={!selected && !conversation ? "true" : "false"}
        data-home-history={!selected && !conversation ? (homeHistoryOpen ? "open" : "closed") : undefined}
        data-rail-mode={railMode}
        style={{ "--one-rail-width": `${contextRailWidth}px` } as CSSProperties}
      >
        {!embedded && railOpen && <button type="button" className={styles.railScrim} aria-label={tFor(appLocale, "one.shell.rail.close_history_aria")} onClick={() => setRailOpen(false)} />}
        {!embedded && (
        <aside
          className={styles.rail}
          data-open={railOpen ? "true" : "false"}
          aria-label={tFor(appLocale, "one.shell.rail.aria")}
          aria-hidden={railCollapsed && !railOpen ? "true" : undefined}
          inert={railCollapsed && !railOpen ? true : undefined}
        >
          {/* macOS 신호등 옆 48px는 창을 잡는 손잡이다. 이 스트립이 없으면 One
              화면에서는 창을 옮길 곳이 한 군데도 없다(다른 화면은 SideNav가 같은
              역할을 한다). */}
          <div className={`${styles.railDrag} titlebar-drag`} aria-hidden="true" />
          <div className={`${styles.railProduct} titlebar-nodrag`}>
            <ProductModeMenu current="one" darkText locale={appLocale} />
            <button
              type="button"
              className={styles.railCollapseButton}
              aria-label={tFor(appLocale, "one.shell.rail.collapse_aria")}
              onClick={() => {
                setRailCollapsed(true);
                setRailOpen(false);
                window.requestAnimationFrame(() => railRevealButtonRef.current?.focus());
              }}
            ><IconSidebar size={16} /></button>
          </div>
          <button type="button" data-personal-one-entry="true" className={styles.railPrimaryButton} style={{display:"flex",alignItems:"center",gap:10,minHeight:52}} onClick={() => router.push("/one?personal=1")}><span style={{position:"relative",display:"inline-flex",flex:"none"}}><OneAgentPortrait status="quiet" label={oneDisplayName} tone={oneAvatarTone} size="small"/><WaitingDot /></span><span style={{display:"flex",flexDirection:"column",gap:2,minWidth:0,textAlign:"left",fontSize:12,color:"var(--ink)"}}><strong style={{fontWeight:600}}>{oneDisplayName}</strong><small style={{fontSize:11,color:"var(--muted-deep)"}}>{appLocale === "ko" ? "개인 에이전트" : "Personal agent"}</small></span></button>
          {railMode !== "settings" ? <>
            {/* 대화 목록은 하루에 수십 번 오가는 곳이라 화면 뒤로 숨기지 않는다. 레일이
                조직도로 차 있으므로 탭으로 나누되, 나가지 않고 한 화면 안에 남긴다. */}
            <div className={styles.railTabs} role="tablist" aria-label={appLocale === "ko" ? "레일 보기" : "Rail view"}>
              <button type="button" role="tab" aria-selected={railMode === "organisation"} data-active={railMode === "organisation" ? "true" : "false"} onClick={() => setRailMode("organisation")}>Agents</button>
              <button
                type="button"
                role="tab"
                aria-selected={railMode === "sessions"}
                aria-label={hasOtherSessionAttention ? "Session · another session needs attention" : undefined}
                data-active={railMode === "sessions" ? "true" : "false"}
                onClick={() => setRailMode("sessions")}
              ><span className={styles.railTabLabel}>Session{hasOtherSessionAttention && <span className={styles.railTabAlertDot} aria-hidden="true" />}</span></button>
              {mailTabVisible && <button
                type="button"
                role="tab"
                aria-selected={railMode === "mail"}
                aria-label={mail.available && mail.unread && mail.unread.inbox > 0 ? tFor(appLocale, "one.mail.tab_unread_aria", { count: mail.unread.inbox }) : undefined}
                data-active={railMode === "mail" ? "true" : "false"}
                data-one-mail-tab={mail.available ? "active" : "setup"}
                onClick={() => setRailMode("mail")}
              ><span className={styles.railTabLabel}>Mail{mail.unread && mail.unread.inbox > 0 && <span className={styles.railTabCount} aria-hidden="true">{mail.unread.inbox > 99 ? "99+" : mail.unread.inbox}</span>}</span></button>}
            </div>
            {railMode === "mail" ? (
              <OneMailRail mail={mail} locale={appLocale} />
            ) : railMode === "organisation" ? <>
            <OneTaskforceRail
              oneAvatarIcon={oneAvatarTone}
              taskforces={taskforces}
              org={oneOrgState}
              activeChatId={activeThreadChatId}
              spinningChatIds={spinningChatIds}
              locale={appLocale}
              onOpen={openTaskforce}
              onCreate={() => {
                setTaskforceEditingId(null);
                setTaskforceDialogOpen(true);
              }}
            />
            <OneOrgChart
              oneAvatarIcon={oneAvatarTone}
              state={oneOrgState ?? (!ipc() ? oneOrgBrowserPreviewState() : null)}
              installedAgents={availableAgents}
              inventoryLoading={inventoryLoading}
              locale={appLocale}
              addRequest={agentPickerRequest}
              onAddRequestTaken={(token) => setAgentPickerRequest((current) => current?.token === token ? undefined : current)}
              onAdd={addOneOrg}
              onAddExistingComplete={() => {
                setCreateAgentOpen(false);
                setCreateAgentSeed(null);
              }}
              onCreateAgent={() => openCreateAgentDialog()}
              onRename={renameOneOrg}
              onUpdate={updateOneOrg}
              onReplace={replaceOneOrg}
              onArchive={archiveOneOrg}
              onRestore={restoreOneOrg}
              onReorder={reorderOneOrg}
              onFailure={openOneFailure}
              onOpenMember={openOneMember}
              onOpenOne={openLatestOneSession}
              onNewSession={startFreshSession}
              onEditOne={() => {
                // Retain an unfinished edit when returning from another settings section.
                if (!editOneTarget) setEditOneTarget({
                  oneId: oneProfile?.oneId,
                  displayName: oneProfile?.displayName ?? "One",
                  role: oneProfile?.role ?? "Agentlas One",
                  profileContext: oneProfile?.profileContext ?? "",
                  avatarIcon: oneProfile?.avatarIcon ?? "",
                  expectedVersion: oneProfile?.version ?? 0,
                });
                setCapabilitiesOpen(false);
                setPluginPickerOpen(false);
                setOneEditorOpen(true);
                setRailMode("settings");
              }}
              onEditIdentity={(member) => {
                // 이름·캐릭터는 '에이전트 만들기'와 같은 창에서 고친다.
                setEditMemberTarget({
                  memberId: member.id,
                  displayName: member.displayName,
                  icon: member.icon,
                  collaborationStyle: member.collaborationStyle ?? "default",
                  title: member.title ?? "",
                  description: member.description ?? "",
                  identityEditable: Boolean(member.identityEditable),
                  runtimeSelection: member.runtimeSelection ?? null,
                  revision: member.revision,
                });
                setCreateAgentOpen(true);
              }}
              sheetRequest={orgSheetRequest ?? undefined}
              onSheetRequestTaken={(token) => setOrgSheetRequest((current) => spentOrgSheetRequest(current, token))}
              activeOne={activeOneSelected}
              activeMemberId={activeOneMember?.installedAgentId ?? null}
              activeTaskForceIds={turnAgentIds}
              installedPlugins={installedPlugins}
              pluginCatalog={pluginCatalog}
              pluginStatuses={pluginStatuses}
              onSetAutoSelect={setOneOrgAutoSelect}
              onConnectTool={() => openOneSettings("mcp")}
              onBrowseTools={() => openOneSettings("plugins")}
              onBrowseMoreAgents={() => router.push("/marketplace")}
              conversationResults={oneOrgConversationResults}
              historyResults={oneOrgHistoryResults}
              onOpenConversation={openConversation}
              onOpenHistory={(item) => {
                startNewConversation();
                setComposer(appLocale === "ko"
                  ? `이 컴퓨터 기록을 근거로 반복 작업을 분석해줘: ${item.title}`
                  : `Analyze this computer-history item for repeated work: ${item.title}`);
              }}
            />
            </> : <>
            <div className={styles.railPrimaryActions}>
              <button type="button" className={styles.railPrimaryButton} onClick={startNewConversation}><span aria-hidden="true"><IconPlus size={13} /></span>{tFor(appLocale, "one.shell.rail.new_conversation")}</button>
              <button ref={searchTriggerRef} type="button" className={styles.railPrimaryButton} onClick={() => setSearchOpen(true)}><span aria-hidden="true"><IconSearch size={13} /></span>{tFor(appLocale, "one.shell.rail.search_all")}</button>
            </div>
            {sessionGroups.rows.length === 0 && (
              <div className={styles.railEmpty}>{appLocale === "ko" ? "아직 대화가 없어요. 위에서 새 대화를 시작하세요." : "No conversations yet. Start one above."}</div>
            )}
            <div
              className={styles.railList}
              data-one-session-list="latest-first"
              onPointerEnter={() => setSessionOrderHold(sessionGroups.rows.map((row) => row.key))}
              onPointerLeave={() => setSessionOrderHold(null)}
            >
              <OneSessionTree
                rows={sessionGroups.rows}
                taskforces={taskforces}
                members={oneOrgState?.members}
                runningChatIds={liveRunningChatIds}
                activeChatId={activeThreadChatId}
                activeMemberAgentId={activeTaskforce ? null : activeOneMember?.installedAgentId ?? null}
                locale={appLocale}
                onOpenMember={(agentId) => {
                  const member = oneOrgState?.members.find((item) => item.installedAgentId === agentId && !item.archivedAt);
                  if (member) void openOneMember(member);
                }}
                renderRow={(row) => (row.chat ? (
                <ConversationListButton
                  key={row.key}
                  item={row.chat}
                  active={row.chat.id === selectedConversationId || (row.task ? row.task.taskId === selectedTaskId : false)}
                  locale={appLocale}
                  onOpen={openConversation}
                  onRemove={removeConversation}
                  seatLabel={seatLabelForChat(row.chat, taskforces, oneOrgState, appLocale, oneDisplayName)}
                  running={liveRunningChatIds.has(row.chat.id)}
                  spinning={spinningChatIds.has(row.chat.id)}
                  unavailable={directSessionUnavailable(row.chat, oneOrgState)}
                  member={oneOrgState?.members.find((member) => member.installedAgentId === row.chat!.agentId) ?? null}
                  groupMembers={(taskforces.find((taskforce) => taskforce.chatId === row.chat!.id)?.memberAgentIds ?? [])
                    .map((agentId) => oneOrgState?.members.find((member) => member.installedAgentId === agentId))
                    .filter((member): member is OneOrgMember => Boolean(member))}
                  oneAvatarTone={oneAvatarTone}
                  oneName={oneDisplayName}
                />
              ) : row.task ? (
                <TaskListButton key={row.key} item={row.task} active={row.task.taskId === selectedTaskId} locale={appLocale} onOpen={openTask} />
              ) : null)}
              />
            </div>
            </>}
            {selected && <nav className={`${styles.railUtilities} ${styles.railTaskActions}`} aria-label={tFor(appLocale, "one.shell.rail.manage_task_aria")}>
              <button type="button" disabled={archiveMutationTaskId === selected.taskId || Boolean(selected.chatId && activeChatIds.includes(selected.chatId))} onClick={() => void mutateTaskArchive(selected.taskId, selected.canonicalStatus === "archived" ? "restore" : "archive")}>{selected.canonicalStatus === "archived" ? tFor(appLocale, "one.shell.rail.restore_from_archive") : tFor(appLocale, "one.shell.rail.archive_this_work")}</button>
            </nav>}
            <div className={styles.railBottomMenu}>
              <UpdateBanner />
              <button type="button" data-one-capabilities-entry="true" onClick={openCapabilities}><span><IconPuzzle size={15} />{appLocale === "ko" ? "능력" : "Capabilities"}</span></button>
              <button type="button" onClick={() => router.push("/local-models")}><span><IconCpu size={15} />{appLocale === "ko" ? "로컬 모델" : "Local Models"}</span></button>
              <button type="button" onClick={() => setRailMode("settings")}><span><IconSettings size={15} />{appLocale === "ko" ? "설정" : "Settings"}</span><IconChevronDown size={12} /></button>
              <button type="button" onClick={() => openOneSettings("profile")}><span className={styles.railAccountMark}>{oneDisplayName.slice(0, 1).toLocaleUpperCase()}</span><span>{oneDisplayName}</span></button>
              <span className={styles.connection} data-offline={!executionAvailable ? "true" : "false"} role="status"><span className={styles.connectionDot} aria-hidden="true" /><span>{connectionLabel}</span></span>
            </div>
          </> : null}
        </aside>
        )}

        <main
          className={styles.workspace}
          data-context-rail={outputRailTakesSpace ? "true" : "false"}
          data-context-rail-kind={oneOutputKind}
          data-split-active={splitPanes.length > 0 ? "true" : "false"}
          data-mail-view={railMode === "mail" ? "true" : undefined}
          // 분할 폭 변수를 워크스페이스에도 실어야 툴바·컴포저 도크(무대 밖 형제)가
          // 메인 칸 폭을 알 수 있다 — 전체 폭 오버레이가 보조 칸을 덮으면 오른쪽
          // 칸이 조작 불능이 된다(D-5/D-6).
          style={splitPanes.length > 0 ? { ["--split-col" as string]: `${splitRatio.col}%` } : undefined}
        >
          {!embedded && (railMode === "mail" || mail.compose) && <OneMailWorkspace
            mail={mail}
            locale={appLocale}
            oneName={oneDisplayName}
            threadVisible={railMode === "mail"}
            onOpenConversation={(chatId) => {
              setRailMode("sessions");
              openConversation(chatId);
            }}
          />}
          <div className={embedded ? styles.windowBar : `${styles.windowBar} titlebar-drag`}>
            {selected || conversation ? (
              <div className={`${styles.taskToolbar} titlebar-nodrag`}>
                {!embedded && <>
                <button
                  ref={railRevealButtonRef}
                  type="button"
                  className={styles.taskSidebarRevealButton}
                  aria-label={railOpen
                    ? (appLocale === "ko" ? "사이드바 닫기" : "Close sidebar")
                    : tFor(appLocale, "one.shell.workspace.open_sidebar_aria")}
                  aria-expanded={railOpen}
                  onClick={() => {
                    if (railOpen) {
                      setRailOpen(false);
                      return;
                    }
                    if (window.matchMedia("(max-width: 760px)").matches) {
                      setRailOpen(true);
                      return;
                    }
                    setRailCollapsed(false);
                    setRailOpen(false);
                  }}
                ><IconSidebar size={16} /></button>
                <span className={styles.taskToolbarDivider} aria-hidden="true" />
                </>}
                <div className={styles.taskToolbarIdentity}>
                  {activeTaskforce ? <span className={styles.taskToolbarAgentTag} aria-label={appLocale === "ko" ? "에이전트 단톡" : "Agent group chat"}>[Agent]</span> : activeSeatEmpty ? (
                    // 빈 자리는 점선 자리로 그린다 — 담당이 없는 것을 One 의 얼굴로 덮지 않는다(§4-2).
                    <span
                      className={styles.emptySeatPortrait}
                      data-one-empty-seat-portrait="true"
                      role="img"
                      aria-label={appLocale === "ko" ? "팀원 없음" : "No teammate"}
                      title={previousOccupantName
                        ? (appLocale === "ko" ? `팀원 없음 · 이전 담당 ${previousOccupantName}` : `No teammate · previously ${previousOccupantName}`)
                        : (appLocale === "ko" ? "팀원 없음" : "No teammate")}
                    />
                  ) : <OneAgentPortrait
                    status={busy ? "working" : visibleSelectedConfirmation ? "waiting" : activeOneMember?.statusKind ?? "quiet"}
                    label={activeOneMember?.displayName ?? oneDisplayName}
                    tone={activeOneMember?.icon ?? oneAvatarTone}
                    size="medium"
                  />}
                  <span>
                    {/* 이름만 쓴다. "상주 동료 · 전용 터미널" 같은 설명 부제는 아무것도
                        알려주지 않으면서 이름 아래 자리를 차지했다(오너 결정 2026-08-24).
                        단톡방만 사람 수를 쓴다 — 그건 실제로 바뀌는 정보다. */}
                    <strong title={activeTaskforce?.title}>{activeTaskforce?.title
                      ?? ((activeSeatDissolved || activeSeatEmpty) && activeSeat?.title?.trim() ? activeSeat.title.trim() : null)
                      ?? activeOneMember?.displayName
                      ?? (activeSeatEmpty ? previousOccupantName : null)
                      ?? oneDisplayName}</strong>
                    {activeDirectSessionUnavailable && <small data-one-session-unavailable="true">{appLocale === "ko" ? "팀원 없음 · 기록만 열람 가능" : "Teammate unavailable · history only"}</small>}
                    {!activeDirectSessionUnavailable && activeSeatDissolved && <small data-one-dissolved-badge="true">{appLocale === "ko" ? "해체됨 · 기록 보존" : "Dissolved · records kept"}</small>}
                    {!activeDirectSessionUnavailable && !activeSeatDissolved && activeSeatEmpty && <small data-one-empty-seat-badge="true">{appLocale === "ko"
                      ? (previousOccupantName ? `팀원 없음 · 이전 담당 ${previousOccupantName}` : "팀원 없음")
                      : (previousOccupantName ? `No teammate · previously ${previousOccupantName}` : "No teammate")}</small>}
                    {/* 명단 길이가 아니라 지금 말할 수 있는 사람을 센다 — 나간 팀원은 아바타만
                        회색이 되고 머릿수는 그대로였다(UX-D-7). 아바타를 회색으로 칠하는
                        바로 그 판정으로 센다. */}
                    {/* The personal agent is not in a group room: the count is the members who can speak. */}
                    {activeTaskforce && <small data-one-taskforce-count="true">{appLocale === "ko"
                      ? `${speakableCountIncludingOne(activeTaskforce.memberAgentIds, oneOrgState) - 1}명`
                      : `${speakableCountIncludingOne(activeTaskforce.memberAgentIds, oneOrgState) - 1} ${speakableCountIncludingOne(activeTaskforce.memberAgentIds, oneOrgState) - 1 === 1 ? "member" : "members"}`}</small>}
                  </span>
                </div>
                {activeTaskforce && <button
                  type="button"
                  className={styles.taskforceMembersButton}
                  onClick={() => {
                    setTaskforceEditingId(activeTaskforce.id);
                    setTaskforceDialogOpen(true);
                  }}
                  aria-label={appLocale === "ko" ? "태스크포스 멤버 관리" : "Manage Taskforce members"}
                ><IconUsers size={15} /><span data-one-taskforce-badge="true">{speakableCountIncludingOne(activeTaskforce.memberAgentIds, oneOrgState) - 1}</span></button>}
                {!activeTaskforce && (activeOneSelected || activeOneMember) && (
                  <OneNewSessionButton locale={appLocale} onClick={() => startFreshSession(activeOneSelected ? null : activeOneMember)} />
                )}
                <button
                  type="button"
                  className={styles.taskToolbarOutputToggle}
                  data-one-output-toggle="true"
                  data-active={outputRailVisible ? "true" : "false"}
                  aria-label={outputRailVisible
                    ? (appLocale === "ko" ? "결과 패널 닫기" : "Close result panel")
                    : (appLocale === "ko" ? "결과 패널 열기" : "Open result panel")}
                  aria-expanded={outputRailVisible}
                  onClick={() => {
                    if (outputRailVisible) {
                      setContextRailOpen(false);
                      return;
                    }
                    presentRichOutputRail();
                    setOutputRailOpenRequest((request) => request + 1);
                  }}
                ><IconPanelRight size={16} /></button>
                <div className={styles.taskToolbarMenu} data-one-task-menu="true">
                  <button
                    type="button"
                    aria-label={appLocale === "ko" ? "작업 메뉴" : "Task menu"}
                    title={appLocale === "ko" ? "작업 메뉴" : "Task menu"}
                    aria-haspopup="menu"
                    aria-expanded={taskMenuOpen}
                    onClick={() => setTaskMenuOpen((value) => !value)}
                  ><IconMoreHorizontal size={17} /></button>
                  {taskMenuOpen && (
                    <div className={`${panelMenu.panelPopover} ${styles.taskToolbarMenuPopover}`} role="menu">
                      {selected && (
                        <button
                          type="button"
                          role="menuitem"
                          className={panelMenu.panelMenuRow}
                          disabled={archiveMutationTaskId === selected.taskId || Boolean(selected.chatId && activeChatIds.includes(selected.chatId))}
                          onClick={() => {
                            setTaskMenuOpen(false);
                            void mutateTaskArchive(selected.taskId, selected.canonicalStatus === "archived" ? "restore" : "archive");
                          }}
                        >
                          {selected.canonicalStatus === "archived"
                            ? tFor(appLocale, "one.shell.rail.restore_from_archive")
                            : tFor(appLocale, "one.shell.rail.archive_this_work")}
                        </button>
                      )}
                      <button type="button" role="menuitem" className={panelMenu.panelMenuRow} onClick={() => { setTaskMenuOpen(false); startNewConversation(); }}>
                        <IconPlus size={15} />{tFor(appLocale, "one.shell.rail.new_conversation")}
                      </button>
                      <button type="button" role="menuitem" className={panelMenu.panelMenuRow} onClick={() => { setTaskMenuOpen(false); setSessionSheetOpen(true); }}>
                        <IconUsers size={15} />{appLocale === "ko" ? "에이전트 세션" : "Agent sessions"}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <button
                ref={railRevealButtonRef}
                type="button"
                className={`${styles.sidebarRevealButton} titlebar-nodrag`}
                aria-label={railOpen
                  ? (appLocale === "ko" ? "사이드바 닫기" : "Close sidebar")
                  : tFor(appLocale, "one.shell.workspace.open_sidebar_aria")}
                aria-expanded={railOpen}
                onClick={() => {
                  if (railOpen) {
                    setRailCollapsed(true);
                    setRailOpen(false);
                    return;
                  }
                  setRailCollapsed(false);
                  setRailOpen(true);
                }}
              ><IconSidebar size={16} /></button>
            )}
          </div>
          <div
            ref={splitStageRef}
            className={styles.splitStage}
            data-split={splitPanes.length > 0 ? "true" : "false"}
            data-panes={splitPanes.length > 0 ? String(splitPanes.length + 1) : undefined}
            style={splitPanes.length > 0 ? { ["--split-col" as string]: `${splitRatio.col}%`, ["--split-row" as string]: `${splitRatio.row}%` } : undefined}
          >
          <div ref={scrollRef} className={styles.scroll} onScroll={syncScrollToLatestButton}>
            {!selected && !conversation ? (
              <div className={styles.homeContent}>
                <header className={styles.homeChatHeader}>
                  <div>
                    <span className={styles.homePresence} aria-hidden="true" />
                    <strong>{oneDisplayName}</strong>
                    <small>{appLocale === "ko" ? "CEO 오케스트레이터" : "CEO orchestrator"}</small>
                  </div>
                  <button type="button" style={{ marginLeft: "auto", marginRight: -12 }} data-one-whats-new-open onClick={() => setWhatsNewReplayToken((value) => value + 1)}>
                    <span>{appLocale === "ko" ? "새 기능" : "What's new"}</span>
                  </button>
                  <button type="button" data-active={homeMemoryMapOpen ? "true" : "false"} aria-pressed={homeMemoryMapOpen} onClick={() => setHomeMemoryMapOpen((value) => !value)}>
                    <IconSparkles size={14} />
                    <span>{appLocale === "ko" ? "기억 지도" : "Memory map"}</span>
                  </button>
                </header>
                <div className={styles.homeConversation}>
                  <time className={styles.homeDate}>{new Date().toLocaleDateString(appLocale === "ko" ? "ko-KR" : "en-US", { month: "short", day: "numeric" })}</time>
                  {/* A new conversation has no task owner. Prior-task decisions
                      remain in their own threads and the existing notification UI. */}
                  <section className={styles.homeAssistantMessage} aria-labelledby="one-home-message-title">
                    <span className={styles.homeMessageAuthor}>{oneDisplayName}</span>
                    <strong id="one-home-message-title">{appLocale === "ko" ? "무엇을 맡길까요?" : "What should I take care of?"}</strong>
                  </section>
                  {/* 추천 작업은 작성창 바로 위로 옮겼다. 좌석 붙이기만 여기 남는다. */}
                  {firstRequestEntry === "home" && <OneSeatAttachLink locale={appLocale} onAttachSeat={openSeatAttachFromHome} />}
                  {homeMemoryMapOpen && (
                    <section className={styles.homeMemoryMapPanel} aria-label={appLocale === "ko" ? "One 기억 지도" : "One memory map"}>
                      <OneMemoryMap snapshot={oneMemoryMap ?? EMPTY_ONE_MEMORY_MAP} locale={appLocale} />
                    </section>
                  )}
                </div>
              </div>
            ) : (
              <div className={styles.threadContent}>
                <section className={styles.messages} data-one-room={activeTaskforce ? "true" : undefined} aria-label={selected ? tFor(appLocale, "one.shell.thread.work_conversation_aria") : tFor(appLocale, "one.shell.thread.general_conversation_aria")} aria-live="polite">
                  {failureFocus && (!failureFocus.chatId || failureFocus.chatId === (selected?.chatId ?? conversation?.id)) && (
                    <section className={styles.failureCard} role="alert" aria-label={appLocale === "ko" ? "실패 복구" : "Failure recovery"}>
                      <button type="button" className={styles.failureCardClose} aria-label={appLocale === "ko" ? "닫기" : "Close"} onClick={() => setFailureFocus(null)}><IconClose size={14} /></button>
                      <div className={styles.failureCardHeader}><strong>{appLocale === "ko" ? "실패" : "Failed"}</strong><span>{ownerFailureTitle(failureFocus.failureCode ?? failureFocus.errorCode, appLocale === "ko" ? "ko" : "en")}</span></div>
                      <p>{toolFailureCopy(failureFocus.failureCode ?? failureFocus.errorCode, appLocale) ?? failureFocus.errorMessage}</p>
                      <div className={styles.failureCardActions}>
                        <button type="button" disabled={!failureFocus.chatId || busy} onClick={retryFocusedFailure}>{appLocale === "ko" ? "다시 시도" : "Retry"}</button>
                        <button type="button" className={styles.primaryButton} disabled={busy} onClick={sendFocusedFailureToOne}>{appLocale === "ko" ? "One에게 맡기기" : "Ask One"}</button>
                      </div>
                    </section>
                  )}
                  {(historyStart > 0 || historyAnchor || leadingHistoryAnchor || olderHistoryAvailable || olderHistoryError) && (
                    <div className={styles.historyDisclosure} data-one-main-history-window="true">
                      {(historyStart > 0 || olderHistoryAvailable) && <button type="button" data-one-main-history="earlier"
                        disabled={olderHistoryPending || olderHistoryError} onClick={() => { void revealEarlierHistory(); }}>
                        {olderHistoryPending ? (appLocale === "ko" ? "이전 대화 불러오는 중…" : "Loading earlier conversation…")
                          : historyStart > 0 ? (appLocale === "ko" ? `이전 대화 ${historyStart}개 펼치기` : `Show ${historyStart} earlier messages`)
                            : (appLocale === "ko" ? "더 이전 대화 펼치기" : "Show older conversation")}
                      </button>}
                      {olderHistoryError && <small>{appLocale === "ko" ? "이전 대화를 불러오지 못했습니다. 대화를 다시 열어 주세요." : "Earlier conversation could not be loaded. Reopen the conversation."}</small>}
                      {(historyAnchor || leadingHistoryAnchor) && <button type="button" data-one-main-history="collapse" onClick={() => {
                        historyViewportRef.current = null;
                        historyPageRef.current.generation += 1;
                        setHistoryWindow({ chatId: workerChatId, oldestId: null });
                        setLeadingHistoryWindow({ chatId: workerChatId, oldestId: null });
                        scrollToLatest("auto");
                      }}>{appLocale === "ko" ? "최근 대화만 보기" : "Show recent conversation"}</button>}
                    </div>
                  )}
                  {!historyStart && leadingHistoryStart > 0 && <div className={styles.historyDisclosure}>
                    <button type="button" data-one-main-work-history="earlier" onClick={() => {
                      preserveHistoryViewport();
                      setLeadingHistoryWindow({ chatId: workerChatId, oldestId: revealOneHistoryPage(leadingRunIds, leadingHistoryStart, 3) });
                    }}>{appLocale === "ko" ? `이전 작업 ${leadingHistoryStart}개 펼치기` : `Show ${leadingHistoryStart} earlier runs`}</button>
                  </div>}
                  {visibleLeadingWork.map((block) => (
                    <Fragment key={`work:${block.runId}`}>
                      {/* 단톡에도 1:1과 같은 도구 호출 로그 표면을 남긴다 (G-4).
                          워커 도구 이벤트는 agentName이 붙어 오므로 행에 발화자가 보인다. */}
                      <OneTurnWork
                        state={block.state}
                        artifactScope={activeThreadChatId ? { chatId: activeThreadChatId, runId: block.runId } : undefined}
                        onInspectWorker={(group) => inspectWorkerPanel(block.runId, group)}
                        busy={false}
                        runStatus={block.status}
                        interruptionCause={block.interruptionCause}
                        hostStopCause={block.hostStopCause}
                        supersededByRunId={block.supersededByRunId}
                        supersededByCompleted={block.supersededByRunId ? threadRuns.some((run) => run.runId === block.supersededByRunId && run.status === "completed") : false}
                        startedAt={Date.parse(block.startedAt)}
                        locale={appLocale}
                        workspacePath={workspacePath}
                      />
                      {activeTaskforce && <OneTaskforceConversation historyIdentity={`${workerChatId}:${block.runId}`} state={block.state} org={oneOrgState} locale={appLocale} />}
                      {renderUiOnlyBubble(block.runId)}
                    </Fragment>
                  ))}
                  {!historyStart && !leadingHistoryStart && <ApprovalRecordLines records={approvalSlots.before} ctx={approvalCtx} />}
                  {seatThreadMessages.map((message, messageIndex) => {
                    const sourceMessageId = message.continuationSourceId ?? message.id;
                    // The stored "request closed" notice is drawn as the approval line instead (AL).
                    if (approvalClosedIds.has(sourceMessageId)) return null;
                    const firstSourceSegment = !message.continuationSourceId
                      || seatThreadMessages.find(item => (item.continuationSourceId ?? item.id) === sourceMessageId)?.id === message.id;
                    const contentMessageId = message.continuationFirst && message.continuationUiMessageId
                      ? message.continuationUiMessageId : message.intellectUiMessageId ?? message.id;
                    // Narrative output remains the primary final response.
                    // Only a genuinely visual/interactive surface replaces its
                    // duplicate Markdown payload.
                    // Codex parity: the model's
                    // answer is the answer, drawn as Markdown in the thread.
                    // A structured result card below never replaces it, and a
                    // Surface's flattened narrative never stands in for it
                    // (measured: it dropped links/fences and rendered raw
                    // "[hello.txt]([local path]" and a stray ``` ).
                    const visibleText = message.continuationText ?? visibleOneMessageText(message);
                    const displayedText = message.role === "user" ? displayMessageReply(visibleText, appLocale) : visibleText;
                    const markdownText = message.continuationMarkdownText ?? displayedText;
                    const uiTurnId = message.role === "assistant" ? uiRunForMessage(message) : undefined;
                    const ownedUi = firstSourceSegment ? inlineUiForReply(inlineUi, uiTurnId, message.text) : [];
                    const hasVisibleContent = Boolean(markdownText) || ownedUi.length > 0;
                    // A housekeeping host row draws nothing here.
                    const foldedIntoWork = housekeepingMessageIds.has(sourceMessageId) || settledFailureLineIds.has(sourceMessageId);
                    const messageHostNotice = normalizeChatHostNotice(message.role, message.hostNotice);
                    // Host status lines that report a failure or need the owner stay ordinary bubbles.
                    // goal-incomplete carries what the owner must do next, so it is a normal Markdown bubble.
                    const drawsAsHostNotice = Boolean(messageHostNotice)
                      && messageHostNotice?.purpose !== "goal-incomplete"
                      && (messageHostNotice?.purpose !== "host-status" || isHousekeepingHostNotice(messageHostNotice));
                    // Codex draws the turn's work above the answer it produced:
                    // the live block sits right before the streaming reply,
                    // settled blocks right after the prompt that started them.
                    const liveBefore = liveWorkAnchorMessageId === message.id;
                    const blocksAfter = message.continuationTail === false ? [] : threadWorkPlan.afterMessage.get(sourceMessageId) ?? [];
                    // 첨부만 있는 턴도 대화다 — 텍스트가 없다고 버리면 사진을 보낸 사실 자체가 사라진다.
                    const hasAttachments = (message.images?.length ?? 0) > 0 || (message.files?.length ?? 0) > 0;
                    if ((foldedIntoWork || (!hasVisibleContent && !hasAttachments)) && !liveBefore && blocksAfter.length === 0) return null;
                    const memoryRoomCard = message.role === "system" ? decodeMemoryRoomCard(message.text) : null;
                    const handoffCard = message.role === "system" ? decodeHandoffCard(message.text) : null;
                    const systemLabel = message.role === "system"
                      ? null
                      : message.role === "assistant" && !message.streaming && isInterruptedPartial(message.text)
                        ? interruptedPartialLine(message.text, appLocale)
                      // A phone decision-card Reject is an action, not English the owner typed.
                      : message.role === "user" && isOneDecisionProductSafeRejectReply(message.text)
                        ? tFor(appLocale, "one.shell.decision.reject_receipt")
                        : null;
                    const graphRequest = message.role === "user" ? oneGraphRequest(message.text) : null;
                    // 토론 방: 댓글은 달린 글 아래 스레드로 그린다(달린 글이 화면에 있을 때만).
                    const discussionMeta = discussion.index.byId.get(sourceMessageId);
                    if (isNestedComment(discussionMeta, visibleMessageIds)) return null;
                    const discussionComments: ThreadComment[] = (message.continuationTail === false ? [] : discussion.index.comments.get(sourceMessageId) ?? []).flatMap((comment) => {
                      const found = visibleMessagesById.get(comment.messageId);
                      return found ? [{ messageId: comment.messageId, text: found.text, createdAt: found.createdAt, timeLabel: messageTimeLabels.get(found.id), speakerAgentId: comment.speakerAgentId }] : [];
                    });
                    const replyParentMeta = discussionMeta?.kind === "post" && discussionMeta.replyTo ? visibleMessagesById.get(discussionMeta.replyTo) : undefined;
                    // 같은 줄의 연속 assistant 라도 말한 팀원이 바뀌면 얼굴을 다시 그린다.
                    const messageSpeakerMember = message.role === "assistant" ? memberForAgent(oneOrgState?.members, message.speakerAgentId) : undefined;
                    const messageSpeaker = messageSpeakerMember
                      ? { label: messageSpeakerMember.displayName, tone: messageSpeakerMember.icon, status: messageSpeakerMember.statusKind,
                        // The member's own face (chosen > default of its name), the same rule as the sidebar: without it a member with no chosen icon wore the personal agent's character.
                        agent: { id: messageSpeakerMember.installedAgentId, seedName: messageSpeakerMember.displayName } }
                      // An earlier answer of an agent that is gone keeps a name of its own, not the personal agent's face and name.
                      : message.role === "assistant" && message.speakerAgentId
                        ? { label: appLocale === "ko" ? "삭제된 에이전트" : "Removed agent", tone: assistantSpeaker.tone, status: "locked" as const }
                        : assistantSpeaker;
                    const assistantGroupStart = message.role === "assistant"
                      && (seatThreadMessages[messageIndex - 1]?.role !== "assistant"
                        || seatThreadMessages[messageIndex - 1]?.speakerAgentId !== message.speakerAgentId
                        || Boolean(seatThreadMessages[messageIndex - 1]?.room) !== Boolean(message.room));
                    return (
                      <Fragment key={message.intellectUiMessageId ?? message.id}>
                        {(firstSourceSegment ? departurePlan.beforeMessage.get(sourceMessageId) ?? [] : []).map((notice) => (
                          <p key={notice.id} className={styles.departureNotice} data-one-departure="true">
                            <span aria-hidden="true">---------</span>
                            <span>{notice.label}</span>
                            <span aria-hidden="true">---------</span>
                          </p>
                        ))}
                        {liveBefore && !preflightPrompt && <>
                          {activeTaskforce && <OneTaskforceConversation historyIdentity={`${workerChatId}:${activeActivityRunId ?? "pending"}`} state={renderedActivity} org={oneOrgState} locale={appLocale} />}
                          {liveWorkBlock}
                          {renderUiOnlyBubble(activeActivityRunId)}
                        </>}
                        {(hasVisibleContent || hasAttachments) && !foldedIntoWork && (drawsAsHostNotice
                          ? (message.hostNotice?.purpose === "automation-report" && !agiActionNoticeLine(message.hostNotice, message.text)
                            // 자동화 보고 = 원장이 센 행동 요약 + 로고, 원문은 펼침 안에.
                            ? <AutomationReportSummary runId={message.hostNotice.runId} text={message.text} locale={appLocale === "ko" ? "ko" : "en"}
                                fallback={<HostContinuationNotice text={message.text} locale={appLocale === "ko" ? "ko" : "en"} notice={message.hostNotice} onOpenChat={openDispatchedSession} chatId={activeThreadChatId} />} />
                            : <HostContinuationNotice text={message.text} locale={appLocale === "ko" ? "ko" : "en"} notice={message.hostNotice} onOpenChat={openDispatchedSession} chatId={activeThreadChatId} />)
                          : memoryRoomCard
                          ? <MemoryRoomCard rowId={message.id} value={memoryRoomCard} locale={appLocale === "ko" ? "ko" : "en"} />
                          : message.role === "system" && isReceiptRowId(message.id)
                          ? <ReceiptRowCard row={message} chatId={activeThreadChatId} />
                          : handoffCard
                          ? <HandoffCard value={handoffCard} />
                          : systemLabel
                          ? (
                            // A prompt One sent on the person's behalf ("One
                            // continued the remaining steps") is a quiet system
                            // line, not an alert and not a bubble.
                            <p className={styles.systemTurn} data-role="system" data-one-system-turn="true">{systemLabel}</p>
                          )
                          : (
                          <MessageActions messageId={sourceMessageId} author={message.role === "user" ? (message.room ? "One" : appLocale === "ko" ? "나" : "You") : messageSpeaker.label} text={displayedText} locale={appLocale} onReply={reply => { setMessageReply(reply); composerInputRef.current?.focus(); }}>
                          <article
                            className={styles.message}
                            data-one-message-id={message.id}
                            data-one-message-source-id={sourceMessageId}
                            data-role={message.role}
                            data-kind={isResultContinuationMessage(message) ? "continuity" : undefined}
                            data-taskforce={activeTaskforce ? "true" : undefined}
                            data-one-message-speaker={message.role === "assistant" ? messageSpeaker.label : undefined}
                            data-one-avatar-group-start={assistantGroupStart ? "true" : undefined}
                            data-one-room-work={message.room ? "true" : undefined}
                          >
                            {message.role === "assistant" && (
                              <span
                                className={styles.messageAvatarSlot}
                                data-one-message-avatar={assistantGroupStart ? "true" : "spacer"}
                                aria-hidden={!assistantGroupStart || undefined}
                              >
                                {/* A room's own line (a failure, a limit) is not the personal agent talking: a plain room mark, no character face. */}
                                {assistantGroupStart && ("roomNotice" in messageSpeaker && messageSpeaker.roomNotice
                                  ? <span className={styles.roomNoticeMark}><IconUsers size={16} /></span>
                                  : <OneAgentPortrait
                                  status={busy && message.streaming ? "working" : messageSpeaker.status}
                                  label={messageSpeaker.label}
                                  tone={messageSpeaker.tone}
                                  agent={"agent" in messageSpeaker ? messageSpeaker.agent : undefined}
                                  size="small"
                                />)}
                              </span>
                            )}
                            <div className={message.room ? `${styles.messageContent} ${roomWorkStyles.roomBubble}` : styles.messageContent}>
                            {message.room && (
                              <button type="button" className={roomWorkStyles.roomTag} onClick={() => openDispatchedSession(message.room!.sessionChatId)}
                                title={appLocale === "ko" ? "이 대화의 작업 열기" : "Open this room work"}>
                                @{message.room.title || (appLocale === "ko" ? "대화" : "Room")}{message.role === "user" ? " · One" : ""}
                              </button>
                            )}
                            {activeTaskforce && message.role !== "system" && (
                              <div className={styles.taskforceMessageMeta}>
                                <span>
                                  <strong>{message.role === "user" ? (appLocale === "ko" ? "나" : "You") : messageSpeaker.label}</strong>
                                  {message.createdAt && <time dateTime={message.createdAt}>{messageTimeLabels.get(message.id)}</time>}
                                </span>
                              </div>
                            )}
                            {replyParentMeta && discussionMeta && (
                              <OneDiscussionReplyContext
                                locale={appLocale === "ko" ? "ko" : "en"}
                                parentLabel={replyParentMeta.role === "user"
                                  ? (appLocale === "ko" ? "나" : "You")
                                  : (memberForAgent(oneOrgState?.members, replyParentMeta.speakerAgentId)?.displayName ?? assistantSpeaker.label)}
                                snippet={replyParentMeta.text}
                                onJump={() => [...document.querySelectorAll<HTMLElement>("[data-one-message-id]")]
                                  .find(element => element.dataset.oneMessageSourceId === (replyParentMeta.continuationSourceId ?? replyParentMeta.id)
                                    || element.dataset.oneMessageId === replyParentMeta.id)?.scrollIntoView({ block: "center", behavior: "smooth" })}
                              />
                            )}
                            {message.role === "user" ? (
                              // media-carousel the owner's pictures and videos as one swipeable strip (components/media).
                              <div data-one-message-media={message.images?.length || message.chatFiles?.length ? "true" : undefined}>
                                <MessageAttachments files={message.chatFiles} imageUrls={message.images} locale={appLocale === "ko" ? "ko" : "en"} onOpenFile={openOneChatFile} />
                              </div>
                            ) : (<>
                            {message.images && message.images.length > 0 && (
                              <div className={styles.messageImages} data-one-message-media="true">
                                {message.images.map((src, i) => (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img key={`${message.id}-img-${i}`} src={src} alt="" className={styles.messageImage} />
                                ))}
                              </div>
                            )}
                            {message.chatFiles && message.chatFiles.length > 0 && (
                              <ChatFileCards files={message.chatFiles} locale={appLocale} onOpen={openOneChatFile} />
                            )}
                            </>)}
                            {(hasVisibleContent || (message.files?.some((file) => file.kind !== "image") ?? false)) && (
                            <div className={styles.messageBody} data-doc={message.role === "assistant" && !message.streaming && !hasIntellectUiFence(markdownText) && isDocumentLikeText(markdownText) ? "true" : undefined}
                              data-one-visual-answer={message.role === "assistant" && (hasInlineVisualBlock(markdownText) || hasIntellectUiFence(markdownText) || ownedUi.length > 0) ? "true" : undefined}>
                              {message.files && message.files.filter((f) => f.kind !== "image").length > 0 && (
                                <div className={styles.messageFiles}>
                                  {message.files.filter((f) => f.kind !== "image").map((f, i) => (
                                    <span key={`${message.id}-file-${i}`} className={styles.messageFileChip}>{f.name}</span>
                                  ))}
                                </div>
                              )}
                              {/*
                                * 에이전트가 앞머리에 보고서 표식을 남긴 글은 대화 거품이
                                * 아니라 읽는 문서로 그린다. 글의
                                * 모양으로 추측하지 않는다 — 표식이 있을 때만이다.
                                * 답이 자라는 중에는 평소대로 그린다: 표식만 있고 본문이
                                * 아직 한 줄인 글을 문서 카드로 세우면 빈 액자가 된다.
                                */}
                              <AnswerCardsForTurns chatId={activeThreadChatId ?? undefined} turnIds={stableTurnIds(uiTurnId)} disabled={message.role !== "assistant"}>
                              <GoalResultReport result={message.goalResult} locale={appLocale}>
                              {markdownText && ((message.streaming || hasIntellectUiFence(markdownText) || hasInlineVisualBlock(markdownText))
                                ? <StreamingMarkdown text={markdownText} messageId={contentMessageId} onOpenLinkedFile={openOneLinkedFile} chatId={activeThreadChatId} onUiFollowup={prepareUiFollowup} uiActionsDisabled={busy || activeSeatDissolved || activeDirectSessionUnavailable} growing={Boolean(message.streaming)} />
                                : (() => {
                                  const documentMark = message.continuationTail === false ? null : readOneDocumentMark(markdownText);
                                  return documentMark
                                    ? <OneDocumentCard doc={documentMark} locale={appLocale} messageId={sourceMessageId} />
                                    : <Markdown text={markdownText} messageId={contentMessageId} onOpenLinkedFile={openOneLinkedFile} chatId={activeThreadChatId} onUiFollowup={prepareUiFollowup} uiActionsDisabled={busy || activeSeatDissolved || activeDirectSessionUnavailable} mentionNames={message.role === "assistant" ? roomMentionNames : undefined} />;
                                })())}
                              {message.role === "assistant" && !message.streaming && message.continuationTail !== false && <LinkedLocalFiles text={message.text} chatId={activeThreadChatId} locale={appLocale} shownElsewhere={turnFilePathSet(turnFilesByAnswer.get(sourceMessageId))} />}
                              </GoalResultReport>
                              </AnswerCardsForTurns>
                              <IntellectUiActions.Provider value={oneUiActions}>
                                <InlineUiInstances chatId={activeThreadChatId ?? undefined} instances={ownedUi} turnIds={stableTurnIds(uiTurnId)} locale={appLocale === "ko" ? "ko" : "en"}/>
                              </IntellectUiActions.Provider>
                              {/* Sources under the answer's last part once it stopped streaming (web search, pages read): the same button as every chat. */}
                              {message.role === "assistant" && !message.streaming && message.continuationTail !== false && uiTurnId
                                && <AnswerWebSources runId={uiTurnId} done locale={appLocale === "ko" ? "ko" : "en"} />}
                            </div>
                            )}
                            {message.role === "user" && rejectedGoalDirection?.chatId === activeThreadChatId
                              && rejectedGoalDirection.messageId === message.id && (
                              <p className={styles.rejectedGoalDirection} role="status" data-one-goal-direction="held"
                                data-goal-id={rejectedGoalDirection.goalId} data-run-id={rejectedGoalDirection.runId}>
                                {appLocale === "ko"
                                  ? "Goal 관련 지시 · 대화에 저장됨 · 실행되지 않음 · 목표 수정/재개는 위 Goal 상태에서 직접 선택"
                                  : "Goal direction saved in chat · not run · choose revision or resume in the Goal controls above"}
                              </p>
                            )}
                            {/* Main's state of a send that is not delivered yet: one line under the bubble; a first send keeps its own line with its buttons below. */}
                            {message.role === "user" && !sourceMessageId.startsWith("first-send:") && (message.ownerInputState === "waiting" || message.ownerInputState === "starting" || message.ownerInputState === "held" || message.ownerInputState === "uncertain") && (
                              <p className={styles.firstSendStatus} role="status" data-owner-input-state={message.ownerInputState}>
                                <span>{tFor(appLocale === "ko" ? "ko" : "en", message.ownerInputState === "held" ? "room.send.held" : message.ownerInputState === "uncertain" ? "room.send.uncertain" : "room.send.waiting")}</span>
                              </p>
                            )}
                            {message.role === "user" && sourceMessageId.startsWith("first-send:") && (() => {
                              const entry = firstSends.find(item => firstSendRowId(item.intentId) === sourceMessageId);
                              if (entry?.waiting && !entry.notSent) {
                                return (
                                  <p className={styles.firstSendStatus} role="status" data-one-first-send="waiting">
                                    <span>{firstSendWaitLine(appLocale === "ko")}</span>
                                    <button type="button" data-one-first-send-action="stop" onClick={() => stopWaitingFirstSend(entry)}>
                                      {appLocale === "ko" ? "중지" : "Stop"}
                                    </button>
                                  </p>
                                );
                              }
                              if (!entry?.notSent) return null;
                              return (
                                <p className={styles.firstSendStatus} role="status" data-one-first-send="not-sent" data-one-first-send-reason={entry.notSent}>
                                  <span>{firstSendHoldLine(entry.notSent, appLocale === "ko")}</span>
                                  <button type="button" data-one-first-send-action="resend" onClick={() => { void resendFirstSend(entry); }}>
                                    {entry.notSent === "attachments"
                                      ? (appLocale === "ko" ? "작성창으로 가져오기" : "Move to composer")
                                      : (appLocale === "ko" ? "다시 보내기" : "Send again")}
                                  </button>
                                  <button type="button" data-one-first-send-action="discard" onClick={() => discardFirstSend(entry)}>
                                    {appLocale === "ko" ? "지우기" : "Discard"}
                                  </button>
                                </p>
                              );
                            })()}
                            </div>
                          </article>
                          </MessageActions>
                          ))}
                        {discussionComments.length > 0 && (
                          <OneDiscussionThread
                            comments={discussionComments}
                            members={oneOrgState?.members}
                            locale={appLocale === "ko" ? "ko" : "en"}
                          />
                        )}
                        {graphRequest && activeThreadChatId && (
                          <DescribeAutomation
                            key={`graph:${message.id}`}
                            locale={appLocale}
                            initialRequest={graphRequest}
                            autoStart
                            presentation="chat"
                            persistenceKey={`agentlas.one.graph-interview.v1:${activeThreadChatId}:${message.id}`}
                            openAfterCreate={false}
                            onCreated={() => undefined}
                          />
                        )}
                        {blocksAfter.map((block) => (
                          <Fragment key={`work:${block.runId}`}>
                            {/* 단톡에도 1:1과 같은 도구 호출 로그 표면 (G-4). */}
                            <OneTurnWork
                              state={block.state}
                        artifactScope={activeThreadChatId ? { chatId: activeThreadChatId, runId: block.runId } : undefined}
                              onInspectWorker={(group) => inspectWorkerPanel(block.runId, group)}
                              busy={false}
                              startedAt={Date.parse(block.startedAt)}
                              locale={appLocale}
                              workspacePath={workspacePath}
                              runStatus={block.status}
                              interruptionCause={block.interruptionCause}
                              hostStopCause={block.hostStopCause}
                              supersededByRunId={block.supersededByRunId}
                              supersededByCompleted={block.supersededByRunId ? threadRuns.some((run) => run.runId === block.supersededByRunId && run.status === "completed") : false}
                              {...(message.role === "user" && message.text.trim()
                                ? { onRetry: () => retryUnansweredTurn(message.text, block.state.model), retryDisabled: busy }
                                : {})}
                            />
                            {activeTaskforce && <OneTaskforceConversation historyIdentity={`${workerChatId}:${block.runId}`} state={block.state} org={oneOrgState} locale={appLocale} />}
                      {renderUiOnlyBubble(block.runId)}
                          </Fragment>
                        ))}
                        {message.role === "assistant" && !message.streaming && (turnFilesByAnswer.get(sourceMessageId)?.length ?? 0) > 0 && (
                          <OneTurnFiles files={turnFilesByAnswer.get(sourceMessageId)!} chatId={activeThreadChatId} locale={appLocale === "ko" ? "ko" : "en"} onPreview={openOneLinkedFile} inset={50} />
                        )}
                        <ApprovalRecordLines records={approvalSlots.after.get(message.id) ?? []} ctx={approvalCtx} />
                      </Fragment>
                    );
                  })}
                  {departurePlan.trailing.map((notice) => (
                    <p key={notice.id} className={styles.departureNotice} data-one-departure="true">
                      <span aria-hidden="true">---------</span>
                      <span>{notice.label}</span>
                      <span aria-hidden="true">---------</span>
                    </p>
                  ))}
                  {preflightPrompt && (
                    <OneTurnWork
                      state={initialOneActivityState()}
                      busy={false}
                      preparing
                      startedAt={preflightPrompt.startedAt}
                      locale={appLocale}
                      workspacePath={workspacePath}
                    />
                  )}
                  {messages.length === 0 && !busy && !teamPreflightBusy && !teamPreflight && !preflightPrompt && hydratedThreadChatId === activeThreadChatId && seatThreadMessages.length === 0 && <div className={styles.emptyThread}>{selected ? tFor(appLocale, "one.shell.thread.empty_work") : tFor(appLocale, "one.shell.thread.empty_conversation")}</div>}
                  {workBusy && !preflightPrompt && !liveWorkAnchorMessageId && (
                    <>
                      {busy && activeRunPrompt && !livePromptMounted && (
                        <MessageActions messageId={`one-live-prompt:${activeRunPrompt.runId}`} author={appLocale === "ko" ? "나" : "You"} text={displayMessageReply(promptBubbleContent(activeRunPrompt.text).text, appLocale)} locale={appLocale} onReply={reply => { setMessageReply(reply); composerInputRef.current?.focus(); }}>
                        <article className={styles.message} data-role="user">
                          <div className={styles.messageBody}><Markdown text={displayMessageReply(promptBubbleContent(activeRunPrompt.text).text, appLocale)} messageId={`one-live-prompt:${activeRunPrompt.runId}`} onOpenLinkedFile={openOneLinkedFile} /></div>
                        </article>
                        </MessageActions>
                      )}
                      {activeTaskforce && <OneTaskforceConversation historyIdentity={`${workerChatId}:${activeActivityRunId ?? "pending"}`} state={renderedActivity} org={oneOrgState} locale={appLocale} />}
                      {liveWorkBlock}
                          {renderUiOnlyBubble(activeActivityRunId)}
                    </>
                  )}
                  {/* 이 대화의 자동화가 숨은 세션에서 도는 동안의 실시간 줄 — 끝나면 보고 요약으로 바뀐다. */}
                  <AutomationLiveRows chatId={activeThreadChatId} locale={appLocale === "ko" ? "ko" : "en"} />
                </section>
                {awaitingWorkforceConsent && !teamPreflightBusy && !busy && (
                  <section className={styles.teamPreflightConsent} role="group" aria-live="polite">
                    <strong>{tFor(appLocale, "one.shell.team.outside_title")}</strong>
                    <p>{tFor(appLocale, "one.shell.team.outside_body")}</p>
                    <div className={styles.teamPreflightConsentActions}>
                      <button type="button" onClick={() => { void answerWorkforceConsent(true); }}>
                        {tFor(appLocale, "one.shell.team.outside_accept")}
                      </button>
                      <button type="button" onClick={() => { void answerWorkforceConsent(false); }}>
                        {tFor(appLocale, "one.shell.team.outside_decline")}
                      </button>
                    </div>
                  </section>
                )}
                {/*
                  ★"이 요청은 안전하게 이어갈 수 없어서 멈췄어요" 를 아무 때나 띄우지 않는다.
                  (오너 2026-09-07: "이딴거 나오면 뒤진다", "이거 왜나옴?")

                  이 줄은 팀을 꾸린 뒤 실행이 완료에 도달하지 못하면 떴다 — **이유와 무관하게.**
                  오늘처럼 런타임 한도로 실패한 날에는 계속 뜨는데, 정작 원장에는 진짜 사유가
                  적혀 있었다("Individual quota reached … Resets in 3m32s"). 사용자에게는
                  아무 정보도 없는 문장과 "다시 보내세요"만 갔고, 다시 보내면 같은 이유로
                  또 실패한다. 알 수 없는 말로 막다른 길을 만드는 자리였다.

                  이제 순서가 반대다: 런타임이 말한 사유가 있으면 **그것을 보여 준다.**
                  사유가 정말 없을 때만 일반 문구로 떨어진다.
                */}
                {/* 목표·자동화가 이 방에서 살아 있으면 실패한 턴은 턴의 실패일 뿐 — 방 전체를 멈춤처럼 말하지 않는다. */}
                {teamPreflight && ["workforce_reserved", "recovery_required"].includes(teamPreflight.status) && receipt?.status !== "completed" && receipt?.interruptionCause !== "steering" && !teamPreflightBusy && !busy && !awaitingWorkforceConsent && !(activeThreadChatId && spinningChatIds.has(activeThreadChatId)) && (
                  <p className={styles.teamPreflightRecovery} role="status">
                    {receipt?.errorMessage?.trim()
                      ? receipt.errorMessage.trim().slice(0, 300)
                      : receipt?.status === "cancelled" || receipt?.status === "interrupted"
                        ? (appLocale === "ko"
                            ? "이 실행은 끝나기 전에 멈췄습니다. 같은 내용을 다시 보내면 이어서 진행합니다."
                            : "This run stopped before it finished. Send the same request again to continue.")
                        : tFor(appLocale, "one.shell.thread.recovery")}
                  </p>
                )}
                {/*
                  ★수리 2026-08-25 — 부를 수 없던 팀원을 화면이 말한다.
                  원장에는 사유가 적혀 있었는데(좌석 2명 `call_only`) 화면은
                  한 글자도 말하지 않아, 사람에게는 "왜 One 만 답하지"로만
                  보였다(오너 지적). 사유는 닫힌 목록이므로 화면이 번역한다.
                */}
                {teamPreflight
                  && (teamPreflight.unavailableMembers?.length ?? 0) > 0
                  && !busy
                  && !teamPreflightBusy && (
                  <section className={styles.teamPreflightConsent} role="status" aria-live="polite">
                    <strong>
                      {appLocale === "ko"
                        ? "이번에 부르지 못한 팀원이 있습니다"
                        : "Some teammates could not join this run"}
                    </strong>
                    <ul>
                      {teamPreflight.unavailableMembers?.map((member) => (
                        <li key={member.agentId}>
                          {member.displayName}
                          {" — "}
                          {oneTeamMemberUnavailableText(member.reason, appLocale)}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {/*
                  PRD §4.14 — 만료·취소에는 카드도 버튼도 없어서 대화가 그냥 멈췄다.
                  모든 종결 상태에 문구와 다음 행동을 준다. 만료는 실패가 아니므로
                  "다시 보내면 이어집니다"가 실제로 할 수 있는 행동이다.
                */}
                {teamPreflight && (teamPreflightExpired || ["expired", "cancelled"].includes(teamPreflight.status)) && !busy && !teamPreflightBusy && (
                  <section className={styles.teamPreflightConsent} role="status" aria-live="polite">
                    <strong>
                      {teamPreflight.status === "cancelled"
                        ? (appLocale === "ko" ? "팀 제안을 취소했습니다" : "The team proposal was cancelled")
                        : (appLocale === "ko" ? "팀 제안이 만료됐습니다" : "The team proposal expired")}
                    </strong>
                    <p>
                      {appLocale === "ko"
                        ? "하려던 일을 다시 보내 주세요. 같은 요청으로 바로 이어서 진행합니다."
                        : "Send what you wanted again and One will continue from there."}
                    </p>
                    <div className={styles.teamPreflightConsentActions}>
                      <button type="button" onClick={() => {
                        const api = ipc();
                        const proposal = teamPreflight;
                        if (!api || !proposal) return;
                        setTeamPreflightBusy(true);
                        void (async () => {
                          try {
                            // The card can outlive a reservation/start transition. Re-read
                            // Main's state before acknowledging so a stale card cannot call
                            // acknowledge against a non-terminal proposal.
                            const latest = await api.oneTeamPreflight.getForChat(proposal.binding.chatId);
                            if (
                              !latest
                              || latest.proposalId !== proposal.proposalId
                              || latest.version !== proposal.version
                              || !isOneTeamPreflightTerminalStatus(latest.status)
                            ) {
                              setTeamPreflight(latest);
                              setPendingTeamPrompt((current) => (
                                latest
                                  && isOneTeamPreflightPendingStatus(latest.status)
                                  && current?.proposalId === latest.proposalId
                                  ? current
                                  : null
                              ));
                              return;
                            }
                            await api.oneTeamPreflight.acknowledge({
                              proposalId: latest.proposalId,
                              expectedProposalVersion: latest.version,
                              confirmedByUser: true,
                            });
                            // The message behind an expired or cancelled proposal never ran: it stays as not sent.
                            if (pendingTeamPrompt?.proposalId === latest.proposalId && pendingTeamPrompt.preflightSubmissionId) {
                              holdFirstSend(latest.binding.chatId, pendingTeamPrompt.preflightSubmissionId, "stale");
                            }
                            setTeamPreflight(null);
                            setPendingTeamPrompt(null);
                          } catch (cause) {
                            const code = oneTeamPreflightErrorCode(cause);
                            if (code === "already_resolved" || code === "stale_binding") {
                              const latest = await api.oneTeamPreflight.getForChat(proposal.binding.chatId).catch(() => null);
                              setTeamPreflight(latest);
                              setPendingTeamPrompt((current) => (
                                latest
                                  && isOneTeamPreflightPendingStatus(latest.status)
                                  && current?.proposalId === latest.proposalId
                                  ? current
                                  : null
                              ));
                              return;
                            }
                            requestOneOperationalRecovery("one-team-preflight-acknowledge", cause);
                          } finally {
                            setTeamPreflightBusy(false);
                          }
                        })();
                      }}>
                        {appLocale === "ko" ? "확인" : "Got it"}
                      </button>
                    </div>
                  </section>
                )}
                {selected && latestCommittedAnswer && (
                  <ResolvedDecisionReceipt receipt={latestCommittedAnswer} locale={appLocale} />
                )}
                {selected && (surface || (receipt && ["completed", "failed", "cancelled", "interrupted"].includes(receipt.status))) && (
                  <div ref={resultTopRef} className={styles.resultAnchor}>
                    <OneAdaptiveResult
                      manifest={surface}
                      projection={selected}
                      receipt={receipt}
                      locale={appLocale}
                      omitNarrative
                      onSemanticAction={handleOneSemanticAction}
                      onOpenAgentDraft={openCreateAgentDialog}
                      onRetryUnfinished={retryUnfinished}
                      onAcceptResult={acceptSelectedResult}
                      autoRecovery={autoRecovery}
                      valueClosure={selectedValueClosure}
                      experienceReuse={selectedExperienceReuse}
                      onManageExperience={() => openOneSettings("memory")}
                      valueClosureState={oneValueClosures}
                      onValueClosureStateChange={handleValueClosuresChange}
                      improvementProof={selectedImprovementProof}
                      onManageImprovementAsset={manageImprovementAsset}
                    />
                  </div>
                )}
                {selectedMemoryCandidate && oneMemory && (
                  <OneMemoryCandidateCard
                    candidate={selectedMemoryCandidate}
                    state={oneMemory}
                    locale={appLocale}
                    onStateChange={handleMemoryChange}
                    onReview={() => openOneSettings("memory")}
                  />
                )}
                {!selectedMemoryCandidate && selectedSuggestion && oneSuggestions && (
                  <OneSuggestionCard
                    suggestion={selectedSuggestion}
                    state={oneSuggestions}
                    locale={appLocale}
                    onStateChange={handleSuggestionsChange}
                  />
                )}
              </div>
            )}
          </div>
          {showScrollToLatest && (
            <button
              type="button"
              className={styles.scrollToLatestButton}
              aria-label={appLocale === "ko" ? "대화 맨 아래로 이동" : "Jump to latest message"}
              title={appLocale === "ko" ? "대화 맨 아래로 이동" : "Jump to latest message"}
              onClick={() => scrollToLatest()}
            >
              <IconChevronDown size={17} aria-hidden="true" />
            </button>
          )}
          {splitPanes.map((pane) => (
            <RoomPane
              key={pane.id}
              chatId={pane.id}
              title={pane.title || (appLocale === "ko" ? "새 대화" : "New conversation")}
              seatLabel={seatLabelForChat(pane, taskforces, oneOrgState, appLocale, oneDisplayName)}
              locale={appLocale}
              running={activeChatIds.includes(pane.id)}
              onActivate={() => {
                // 옆칸을 누르면 그 칸이 입력창을 가져간다. 지금 보던 대화는
                // 사라지지 않고 옆칸으로 자리를 바꾼다.
                const previous = selectedConversationId;
                setSplitChatIds((ids) => {
                  const without = ids.filter((id) => id !== pane.id);
                  if (previous && previous !== pane.id && !without.includes(previous)) without.unshift(previous);
                  return without.slice(0, 3);
                });
                openConversation(pane.id);
              }}
              onClose={() => setSplitChatIds((ids) => ids.filter((id) => id !== pane.id))}
              permissionMode={onePermission}
              appLocale={appLocale}
            />
          ))}
          {splitPanes.length > 0 && (
            <button
              type="button"
              className={styles.splitCorner}
              // 둘로 갈랐을 때는 위아래 경계가 없다 — 가로만 움직인다.
              data-axis={splitPanes.length === 1 ? "x" : "xy"}
              style={{ left: `${splitRatio.col}%`, top: splitPanes.length === 1 ? "50%" : `${splitRatio.row}%` }}
              aria-label={appLocale === "ko" ? "칸 크기 조절" : "Resize panes"}
              onPointerDown={beginSplitResize}
              onKeyDown={(event) => {
                const step = event.shiftKey ? 1 : 4;
                if (event.key === "ArrowLeft") { event.preventDefault(); setSplitRatio((r) => ({ ...r, col: clampSplitRatio(r.col - step) })); }
                if (event.key === "ArrowRight") { event.preventDefault(); setSplitRatio((r) => ({ ...r, col: clampSplitRatio(r.col + step) })); }
                if (event.key === "ArrowUp") { event.preventDefault(); setSplitRatio((r) => ({ ...r, row: clampSplitRatio(r.row - step) })); }
                if (event.key === "ArrowDown") { event.preventDefault(); setSplitRatio((r) => ({ ...r, row: clampSplitRatio(r.row + step) })); }
              }}
            />
          )}
          </div>

          <div
            ref={setComposerDockEl}
            className={styles.composerDock}
            data-drag-active={attachmentDragActive ? "true" : "false"}
            onDragEnter={(event) => {
              if (!Array.from(event.dataTransfer.types).includes("Files")) return;
              event.preventDefault();
              attachmentDragDepthRef.current += 1;
              setAttachmentDragActive(true);
            }}
            onDragOver={(event) => {
              if (!Array.from(event.dataTransfer.types).includes("Files")) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "copy";
              setAttachmentDragActive(true);
            }}
            onDragLeave={(event) => {
              event.preventDefault();
              attachmentDragDepthRef.current = Math.max(0, attachmentDragDepthRef.current - 1);
              if (attachmentDragDepthRef.current === 0) setAttachmentDragActive(false);
            }}
            onDrop={(event) => {
              event.preventDefault();
              attachmentDragDepthRef.current = 0;
              setAttachmentDragActive(false);
              if (event.dataTransfer.files.length > 0) void addAttachmentFiles(event.dataTransfer.files);
            }}
          >
            {attachmentDragActive && (
              <div className={styles.attachmentDropOverlay} role="status" aria-live="polite">
                {tFor(appLocale, "one.shell.composer.drop_files")}
              </div>
            )}
            {/* Keep live permissions close to the action they unblock. The
                durable request stays in the approval queue/diagnostics; One
                shows only compact choices immediately above the composer. */}
            {/* A pane of Space shows the team-lead state of a group room (who works, who waits, Stop) and its members' own cards. */}
            {embedded && activeTaskforce && activeThreadChatId && <RoomLeadStatus roomChatId={activeThreadChatId} locale={appLocale} permission={onePermission} />}
            {activeThreadChatId && visibleSelectedConfirmation && (
              <DecisionInline
                confirmation={visibleSelectedConfirmation}
                taskId={selected?.taskId ?? null}
                locale={appLocale}
                disabled={selectedReadOnly}
                block={visibleConfirmationBlock}
                keysActive={embedFocused}
                onAnswer={answerConfirmation}
                onResend={(confirmation, text) => {
                  // 답을 새 메시지로 — 작성창과 같은 길(submit)이라 실행 중이면 조향·대기열로 간다.
                  closeDecision(confirmation);
                  void submit(text);
                }}
                onAlwaysApprove={(confirmation) => { void markChatAlwaysApproved(confirmation); }}
                onClarify={clarifyConfirmation}
                onSnooze={snoozeConfirmation}
                onDismiss={() => closeDecision(visibleSelectedConfirmation)}
              />
            )}
            {activeThreadChatId && selectedConfirmation && !visibleSelectedConfirmation && (
              <ClosedQuestionLine count={1} onReopen={() => reopenQuestionCard(activeThreadChatId, decisionCardKey(selectedConfirmation))} />
            )}
            <ComposerDecisionSlot className={styles.composerDecisions} surface="one" chatId={activeThreadChatId} draft={!activeThreadChatId} />
            <ToolApprovalInline permission={onePermission} chatId={activeThreadChatId} compact chip composerWidth={ONE_COMPOSER_WIDTH_PX} composerInset={ONE_COMPOSER_INSET_PX} />
            {activeThreadChatId && (selectedTaskId
              ? selected?.taskId === selectedTaskId
              : selectedConversationId === activeThreadChatId) && <OneGoalControls
              key={`${selectedTaskId ?? selectedConversationId}:${activeThreadChatId}`}
              chatId={activeThreadChatId}
              locale={appLocale === "ko" ? "ko" : "en"}
              lastConfirmedModel={receipt?.chatId === activeThreadChatId ? receipt.model : null}
              handoffRequestKey={goalHandoffRequestKey}
              registerRetryUnfinished={registerGoalRetry}
              helpContent={<>
                <AutomationMonitorStrip key={activeThreadChatId} chatId={activeThreadChatId} locale={appLocale} />
                <ContinuityStatus chatId={activeThreadChatId} locale={appLocale} />
              </>}
              isCurrent={() => !homeTransitionPendingRef.current
                && goalControlViewKeyRef.current === goalControlViewKey
                && activeThreadChatIdRef.current === activeThreadChatId
                && selectedTaskIdRef.current === selectedTaskId
                && selectedConversationIdRef.current === selectedConversationId}
              onDeleted={() => {
                goalControlEpochRef.current += 1;
                setTurnOverrides((current) => currentOneGoalOverride(current, goalControlEpochRef.current));
              }}
              onStopped={() => returnQueuedSteersToComposer(activeThreadChatId)}
            />}
            {armedOneMemoryUseOnce && (
              <div className={styles.oneMemoryUseOnceChip} role="status">
                <span>{tFor(appLocale, "one.shell.composer.memory_once")}</span>
                <small>{tFor(appLocale, "one.shell.composer.memory_expires", { time: formatTimestamp(armedOneMemoryUseOnce.receipt.expiresAt, appLocale) })}</small>
                <button
                  type="button"
                  onClick={() => setArmedOneMemoryUseOnce(null)}
                  aria-label={tFor(appLocale, "one.shell.composer.memory_exclude_aria")}
                ><IconClose size={12} /></button>
              </div>
            )}
            {attachmentError && <p className={styles.attachmentError} role="alert">{attachmentError}</p>}
            {localFollowupIntents.filter(intent => intent.chatId === activeThreadChatId && intent.followupCustodyVersion === 2
              && (intent.capturePending || intent.autoDeliveryPaused || delayedFollowupIds.has(intent.intentId))).map(intent => (
              <details key={intent.intentId} className={styles.teamPreflightConsent} data-one-followup-recovery={intent.intentId} data-followup-state={intent.capturePending ? "capture-pending" : intent.deliveryObserved ? "observed" : "paused"}>
                <summary>{intent.capturePending
                  ? (appLocale === "ko" ? "추가 지시 저장 확인" : "Confirm saved follow-up")
                  : (appLocale === "ko" ? "보관한 추가 지시" : "Saved follow-up")}</summary>
                <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{parseChatFileMessage(intent.userPrompt).visibleText}</p>
                <p>{appLocale === "ko" ? "모델·첨부·원래 전달 대상을 유지합니다. 작성창의 글은 바꾸지 않습니다." : "The saved model, attachments and original target are retained. The current draft stays unchanged."}</p>
                <div className={styles.teamPreflightConsentActions}>
                  <button type="button" onClick={() => { void resumePausedFollowup(intent); }}>
                    {intent.deliveryObserved ? (appLocale === "ko" ? "전달 상태 확인" : "Check delivery")
                      : (appLocale === "ko" ? "같은 지시 이어서 전달" : "Continue this follow-up")}
                  </button>
                </div>
              </details>
            ))}
            {actionNotice && <p className={styles.attachmentError} role="status" aria-live="polite" data-one-action-notice="true" data-tone="info">{actionNotice}</p>}
            {/* 좁은 대화 열(결과 패널을 연 440px)에서 단추 두 개가 1fr 칸에 0px 로 눌려 글자가
                서로 겹쳐 그려졌다(오너 1.2.41). 문장 한 덩이 + 단추 묶음으로 두고, 자리가 모자라면
                단추 묶음이 다음 줄로 내려간다 — 단추끼리는 절대 겹치지 않는다. */}
            {/* No 'checking admission' card: a message is always accepted (Main queues it and starts it by itself). */}
            {unavailableRoomMembers.length > 0 && (
              <div className={styles.oneRoomMemberNotice} role="alert" data-one-room-unavailable-members="true">
                {unavailableRoomMembers.map((member) => <p key={member.id}>
                  {appLocale === "ko"
                    ? `"${member.displayName}"을(를) 이 방에 부를 수 없습니다. ${member.unavailable!.reason.ko}`
                    : `"${member.displayName}" can't join this room. ${member.unavailable!.reason.en}`}
                </p>)}
              </div>
            )}
            {/* The room's own members are not pending participants: they are in the room. A chip row only appears when this
                turn names someone other than the roster. */}
            {turnAgentIds.length > 0 && (!activeTaskforce || turnAgentsDifferFromRoster(turnAgentIds, activeTaskforceAgentIds)) && (
              <details className={styles.oneTurnAgentChips} aria-label={appLocale === "ko" ? "이번 턴 에이전트" : "Agents for this turn"}>
                <summary>{appLocale === "ko" ? `이번 턴 지정 ${turnAgentIds.length}명` : `${turnAgentIds.length} agents this turn`}</summary>
                <div className={styles.oneTurnAgentChoices}>
                {turnAgentIds.map((agentId) => {
                  const candidate = availableAgents.find((item) => item.id === agentId);
                  if (!candidate) return null;
                  const seatName = seatDisplayName(agentId, oneOrgState?.members, pickLocalized(candidate, appLocale).name);
                  return <button
                    key={agentId}
                    type="button"
                    onClick={() => setTurnAgentIds((current) => current.filter((id) => id !== agentId))}
                    aria-label={appLocale === "ko" ? `${seatName} 호출 취소` : `Remove ${seatName}`}
                  >@{seatName}<span aria-hidden><IconClose size={10} /></span></button>;
                })}
                </div>
              </details>
            )}
            {composerMenu && (
              <OneComposerControls
                activeMenu={composerMenu}
                locale={appLocale}
                contextChatId={activeThreadChatId}
                runtime={oneRuntime}
                models={oneModelOptions}
                agents={composerAgentOptions()}
                plugins={onePluginOptions}
                permission={onePermission}
                alwaysApproval={composerAlwaysApproval}
                turnOptions={turnOverrides}
                localFilesConnected={Boolean(workspacePath)}
                paneShape={embedded}
                onMenuChange={(menu) => { if (menu === "agents") setMentionQuery(null); setComposerMenu(menu); }}
                onAttach={() => {
                  setComposerMenu(null);
                  attachmentInputRef.current?.click();
                }}
                onAddFolder={() => {
                  const api = ipc();
                  setComposerMenu(null);
                  if (!api) {
                    setActionNotice(appLocale === "ko"
                      ? "Desktop에 연결되지 않아 폴더를 연결하지 못했습니다."
                      : "The folder was not connected because Desktop is unavailable.");
                    return;
                  }
                  void (async () => {
                    try {
                      const grant = await api.fs.pickDirectory();
                      if (!grant?.path) return;
                      const targetChatId = activeThreadChatId;
                      if (targetChatId) {
                        await api.workspace.set(targetChatId, grant);
                        const persistedPath = await api.workspace.get(targetChatId);
                        if (persistedPath !== grant.path) {
                          throw new Error("workspace_path_receipt_mismatch");
                        }
                        // A slow picker/save must never overwrite the workspace shown
                        // for a conversation the user opened in the meantime.
                        if (activeThreadChatIdRef.current !== targetChatId) return;
                      }
                      setWorkspaceGrant(grant);
                      setWorkspacePath(grant.path);
                      setActionNotice(null);
                      window.setTimeout(() => composerInputRef.current?.focus(), 0);
                    } catch {
                      setActionNotice(appLocale === "ko"
                        ? "폴더 연결 요청의 최종 상태를 확인하지 못했습니다. 화면은 바꾸지 않았습니다. 반복 적용하지 말고 이 대화를 다시 열어 확인해 주세요."
                        : "The final folder state could not be verified. This screen was not changed. Do not repeat the action; reopen this conversation to check it.");
                    }
                  })();
                }}
                onClearFolder={() => {
                  const api = ipc();
                  setComposerMenu(null);
                  const targetChatId = activeThreadChatId;
                  if (!targetChatId) {
                    setWorkspaceGrant(null);
                    setWorkspacePath(null);
                    setActionNotice(null);
                    return;
                  }
                  if (!api) {
                    setActionNotice(appLocale === "ko"
                      ? "Desktop에 연결되지 않아 폴더 연결을 해제하지 못했습니다. 기존 폴더를 유지합니다."
                      : "The folder was not disconnected because Desktop is unavailable. The current folder remains connected.");
                    return;
                  }
                  void (async () => {
                    try {
                      await api.workspace.set(targetChatId, null);
                      const persistedPath = await api.workspace.get(targetChatId);
                      if (persistedPath !== null) throw new Error("workspace_clear_receipt_mismatch");
                      if (activeThreadChatIdRef.current !== targetChatId) return;
                      setWorkspaceGrant(null);
                      setWorkspacePath(null);
                      setActionNotice(null);
                    } catch {
                      setActionNotice(appLocale === "ko"
                        ? "폴더 연결 해제 요청의 최종 상태를 확인하지 못했습니다. 화면은 바꾸지 않았습니다. 반복 적용하지 말고 이 대화를 다시 열어 확인해 주세요."
                        : "The final folder state after disconnecting could not be verified. This screen was not changed. Do not repeat the action; reopen this conversation to check it.");
                    }
                  })();
                }}
                onOpenPlugins={() => {
                  openOneSettings("plugins");
                }}
                onTogglePlugin={(pluginId) => {
                  const skill=skillPluginMentions.find(plugin=>`skill:${plugin.slug}`===pluginId);
                  if(skill){setComposer(current=>appendSkillPluginMention(current,skill.mention));setComposerMenu(null);window.requestAnimationFrame(()=>composerInputRef.current?.focus());return;}
                  const target = installedPlugins.find((plugin) => plugin.id === pluginId);
                  if (!target) return;
                  // 설정이 덜 끝난 플러그인은 여기서 켜 봐야 동작하지 않는다 —
                  // 스위치를 흉내 내는 대신 키를 넣을 수 있는 화면으로 보낸다.
                  if (target.configurationValid === false) {
                    openOnePluginPicker(appLocale === "ko" ? target.name || target.nameEn : target.nameEn || target.name);
                    return;
                  }
                  const api = ipc();
                  if (!api) {
                    setActionNotice(appLocale === "ko"
                      ? "Desktop에 연결되지 않아 플러그인 상태를 바꾸지 못했습니다."
                      : "The plugin setting did not change because Desktop is unavailable.");
                    return;
                  }
                  if (pluginMutationPendingRef.current.has(pluginId)) {
                    setActionNotice(appLocale === "ko"
                      ? "이 플러그인의 이전 변경을 확인하는 중입니다. 완료된 뒤 다시 눌러 주세요."
                      : "The previous change for this plugin is still being verified. Try again after it finishes.");
                    return;
                  }
                  const nextEnabled = !target.enabled;
                  pluginMutationPendingRef.current.add(pluginId);
                  // 낙관적 반영 — 왕복을 기다리면 스위치가 한 박자 늦게 움직인다.
                  setInstalledPlugins((current) => current.map((plugin) => (
                    plugin.id === pluginId ? { ...plugin, enabled: nextEnabled } : plugin
                  )));
                  void api.mcpTools.setEnabled(pluginId, nextEnabled)
                    .then((updated) => {
                      if (!updated || updated.id !== pluginId || updated.enabled !== nextEnabled) {
                        throw new Error("plugin_toggle_receipt_mismatch");
                      }
                      setInstalledPlugins((current) => current.map((plugin) => (
                        plugin.id === pluginId ? updated : plugin
                      )));
                      setActionNotice(null);
                    })
                    .catch((cause: unknown) => {
                      // 실패하면 되돌리고, 원인/다음 행동을 같은 화면에서 보인다.
                      setInstalledPlugins((current) => current.map((plugin) => (
                        plugin.id === pluginId ? { ...plugin, enabled: target.enabled } : plugin
                      )));
                      const raw = cause instanceof Error
                        ? cause.message.replace(/^Error invoking remote method '[^']+':\s*Error:\s*/, "")
                        : "";
                      const detail = withoutRuntimeEnvelopes(raw, appLocale);
                      setActionNotice(detail || (appLocale === "ko"
                        ? "플러그인 상태를 바꾸지 못했습니다. 연결 설정을 확인한 뒤 다시 시도해 주세요."
                        : "The plugin setting did not change. Check its connection settings and try again."));
                    })
                    .finally(() => {
                      pluginMutationPendingRef.current.delete(pluginId);
                    });
                }}
                onToggleAgent={(agentId, agentName) => {
                  // The picked name stays in the sent words (a group room reads who a sentence is for from the @name in it) - lib/composer-agent-pick.ts.
                  pickMentionedAgent({ id: agentId, name: agentName });
                }}
                mentionQuery={mentionQuery}
                activeAgentId={mentionQuery === null ? null : (mentionRows().find((row) => row.id === mentionActiveId) ?? mentionRows()[0])?.id ?? null}
                onSelectModel={(runtime, model) => { void applyOneRuntimeSelection({ model }, runtime); }}
                selectionIntentId={selectionChoice?.requestId}
                onSelectEffort={(effort, displayed, intentId) => {
                  if (!displayed || readChatSelectionIntent(activeThreadChatId)?.requestId !== intentId) return;
                  void applyOneRuntimeSelection({ effort }, displayed);
                }}
                onSelectPermission={(permission) => {
                  setOnePermission(permission);
                  setComposerMenu(null);
                }}
                onToggleTurnOption={(key) => setTurnOverrides((current) => {
                  const next = { ...current };
                  if (next[key]) delete next[key]; else next[key] = true;
                  return next;
                })}
              />
            )}
            {stagedSteer && (
              <div className={styles.steeringDraft} role="group" aria-label={appLocale === "ko" ? "보낼 작업 조정" : "Staged work adjustment"} data-one-steering-draft="true">
                <span className={styles.steeringDraftCopy} title={stagedSteer}>{stagedSteer}</span>
                <button
                  type="button"
                  className={styles.steeringDraftSend}
                  data-one-steering-send="true"
                  onClick={() => {
                    const value = stagedSteer;
                    setStagedSteer(null);
                    void submit(value);
                  }}
                  title={busy
                    ? (appLocale === "ko" ? "진행 중 작업에 지시 추가" : "Add instruction to the ongoing task")
                    : undefined}
                >
                  {busy ? (appLocale === "ko" ? "현재 작업 조정" : "Adjust current work") : (appLocale === "ko" ? "보내기" : "Send")}
                </button>
                <button
                  type="button"
                  className={styles.steeringDraftDiscard}
                  onClick={() => setStagedSteer(null)}
                  aria-label={appLocale === "ko" ? "작업 조정 지우기" : "Discard work adjustment"}
                >
                  <IconClose size={12} />
                </button>
              </div>
            )}
            {queuedSteers.filter((queued) => queued.chatId === activeThreadChatId).map((queued, index) => (
              // Codex keeps each queued message visible above the composer and
              // lets the user pull it back before the model receives it. Stop
              // clears the queue in Main, so the strip clears with it and its
              // texts return to the composer (see stopRun) — a strip that outlives its queue was the recording's
              // "steering cannot be cancelled" ( 21:25, frames 46–72).
              <div key={queued.id} className={styles.steeringQueue} role="status" aria-live="polite" data-one-steering-queue="true">
                <span>{appLocale === "ko" ? "다음 지시" : "Next instruction"}</span>
                {/* A direction queued with files carries the chat-file marker for Main; the strip shows the words only. */}
                <strong>{parseChatFileMessage(queued.text).visibleText || (appLocale === "ko" ? "첨부 파일" : "Attachments")}</strong>
                <small>{appLocale === "ko" ? "현재 실행을 유지하고 완료 후 새 지시를 이어서 실행합니다" : "Keeps the current execution running, then continues with the new instruction"}</small>
                <button
                  type="button"
                  className={styles.steeringQueueRemove}
                  data-one-steering-remove="true"
                  aria-label={appLocale === "ko" ? "다음 지시 취소" : "Remove queued instruction"}
                  title={appLocale === "ko" ? "다음 지시 취소" : "Remove queued instruction"}
                  onClick={() => void removeQueuedSteer(queued.id, index + 1, queued.text, queued.chatId)}
                >
                  <IconClose size={12} />
                </button>
              </div>
            ))}
            {/* Receipt cards: short plain copy, and every card can be closed. Internal states
                (Main acceptance, run ownership) stay out of the owner's view; the durable rows and
                the automatic-retry stop are unchanged by closing a card. */}
            {/* No receipt / 'waiting to send' / 'received' cards: the owner's message is shown once in the transcript and Main delivers it. */}
            {activeDirectSessionUnavailable && <div className={styles.sessionUnavailableBanner} role="status" data-one-session-unavailable-banner="true">
              <IconAlertTriangle size={17} strokeWidth={2} />
              <strong>{appLocale === "ko"
                ? "이 세션의 팀원이 더 이상 없습니다. 새 세션을 시작해 주세요."
                : "This session's teammate is no longer available. Start a new session to continue."}</strong>
              <button type="button" onClick={startReplacementSession}>{appLocale === "ko" ? "새 세션 시작" : "Start new session"}</button>
            </div>}
            {/* T7 읽기 전용 아카이브 — 해체된 단톡의 입력창은 "비활성"이 아니라 다음
                행동(같은 멤버로 새 단톡)으로 대체된다(막다른 길 금지, 기획 §4-6). */}
            {activeSeatDissolved && <div className={styles.steeringQueue} role="status" data-one-dissolved-banner="true">
              <span>{appLocale === "ko" ? "이 단톡은 해체되었습니다" : "This group chat was dissolved"}</span>
              <strong>{appLocale === "ko" ? "기록은 그대로 보존됩니다 — 열람은 계속할 수 있습니다." : "Its records are preserved: you can keep reading."}</strong>
              <button
                type="button"
                data-one-dissolved-continue="true"
                onClick={() => void continueDissolvedSeat()}
                disabled={taskforceBusy}
              >{appLocale === "ko" ? "같은 멤버로 새 단톡 만들기" : "Start a new group chat with the same members"}</button>
            </div>}
            {activeAgentDeleted && !activeDirectSessionUnavailable && <div className={styles.sessionUnavailableBanner} role="status" data-one-agent-deleted-banner="true">
              <IconAlertTriangle size={17} strokeWidth={2} />
              <span className={styles.sessionUnavailableCopy}>
                <strong>{agentChatReadOnlyCopy(appLocale === "ko" ? "ko" : "en", activeReadOnlyReason).title}</strong>
                <span>{agentChatReadOnlyCopy(appLocale === "ko" ? "ko" : "en", activeReadOnlyReason).body}</span>
              </span>
              <button type="button" data-one-agent-deleted-continue="true" onClick={() => setContinueAgentChatOpen(true)}>{agentChatReadOnlyCopy(appLocale === "ko" ? "ko" : "en", activeReadOnlyReason).action}</button>
            </div>}
            <NewAgentChatDialog open={continueAgentChatOpen} projectId={activeChatRecord?.projectId ?? null} projectName={null}
              locale={appLocale === "ko" ? "ko" : "en"} onClose={() => setContinueAgentChatOpen(false)} />
            {activePersonalAgentRoom && <PersonalAgentRoomNotice locale={appLocale === "ko" ? "ko" : "en"} width="100%"
              onOpenPersonalAgent={() => router.push(PERSONAL_AGENT_HREF)} />}
            {/* 새 세션 추천 작업 — 작성창 바로 위. */}
            {firstRequestEntry && !activeSeatDissolved && !activePersonalAgentRoom && (
              <OneFirstRequestCards locale={appLocale} entry={firstRequestEntry} cards={firstRequestCards} onInsert={insertFirstRequestPrompt} hasDraft={composerHasText} />
            )}
            <MessageReplyPreview reply={messageReply} locale={appLocale} onDismiss={() => setMessageReply(null)} />
            {!activeSeatDissolved && !activePersonalAgentRoom && <PendingPromisesStrip chatId={activeThreadChatId} />}
            {!activeSeatDissolved && !activePersonalAgentRoom && <WaitingRetryStop chatId={activeThreadChatId} locale={appLocale === "ko" ? "ko" : "en"} live={busy}
              onWithdrawn={(words) => setComposer((current) => [current, ...words].filter(Boolean).join("\n"))} />}
            <form className={styles.composer} data-one-composer="true" data-has-files={attachmentDrafts.length > 0 ? "true" : undefined} data-unavailable={activeDirectSessionUnavailable ? "true" : undefined} style={activeSeatDissolved || activePersonalAgentRoom || activeAgentDeleted ? { display: "none" } : undefined} onSubmit={(event) => {
              event.preventDefault();
              if (activeSeatDissolved || activeDirectSessionUnavailable || activePersonalAgentRoom || activeAgentDeleted) return;
              const submittedValue = composerInputRef.current?.value ?? composer;
              if (busy && !submittedValue.trim()) stopRun();
              else void submit(submittedValue);
            }}>
              <input
                ref={attachmentInputRef}
                className={styles.attachmentInput}
                type="file"
                multiple
                accept={ONE_ATTACHMENT_PICKER_ACCEPT}
                tabIndex={-1}
                aria-hidden="true"
                onChange={(event) => { if (event.target.files?.length) void addAttachmentFiles(event.target.files); }}
              />
              {attachmentDrafts.length > 0 && (
                <div className={styles.attachmentTray} aria-label={tFor(appLocale, "one.shell.composer.selected_attachments_aria")}>
                  {/* One horizontal strip of thumbnails and file tiles, each with × (media-carousel). */}
                  <MediaStrip
                    variant="composer"
                    locale={appLocale === "ko" ? "ko" : "en"}
                    items={attachmentDrafts.map((item): MediaStripItem => ({
                      key: item.id,
                      kind: item.kind === "directory" ? "folder" : item.previewUrl ? mediaKindOf(item.mediaType, item.name) : "file",
                      name: item.name,
                      src: item.previewUrl ?? undefined,
                      thumbSrc: item.kind === "image" ? item.previewUrl ?? undefined : undefined,
                      meta: `${attachmentTypeLabel(item.mediaType, item.name)} · ${attachmentSize(item.size)}`,
                      onRemove: () => removeAttachmentDraft(item.id),
                    }))}
                  />
                </div>
              )}
              <OneComposerInput
                ref={composerHandleRef}
                inputRef={composerInputRef}
                scopeKey={homeTransitionPendingRef.current && composerDraftKeyRef.current === "new" && composerDraftKey !== "new" ? "new" : composerDraftKey}
                readDraft={readOneComposerInputDraft}
                writeDraft={writeOneComposerInputDraft}
                resolveScopeValue={resolveComposerScopeValue}
                onValueChange={onComposerValueChange}
                onKeyDown={handleMentionKey}
                onSubmit={(submittedValue) => {
                  if (activeSeatDissolved || activeDirectSessionUnavailable) return;
                  // Enter never stops a run: an empty Enter (a second keydown after an IME commit, a cleared composer)
                  // paused the owner's Goal right after sending. Stop is the button only.
                  if (busy && !submittedValue.trim()) return;
                  void submit(submittedValue);
                }}
                data-focus-ring="wrapper"
                rows={1}
                onPaste={(event) => {
                  // 클립보드에는 스크린샷뿐 아니라 Finder 파일, 오디오·비디오, 생성된
                  // 문서도 File로 온다. 모든 File을 같은 안전 첨부 파이프로 보내고,
                  // 텍스트만 붙여넣을 때는 브라우저 기본 입력을 그대로 둔다.
                  const clipboard = event.clipboardData;
                  if (!clipboard) return;
                  const files: File[] = [];
                  /*
                   * ★같은 파일을 두 목록에서 받는다 — 중복은 신원이 아니라 내용으로 판단한다.
                   *
                   * clipboard.files 와 clipboard.items[].getAsFile 은 같은 스크린샷을
                   * 가리키지만, getAsFile 은 호출할 때마다 **새 File 객체**를 만든다.
                   * 그래서 객체 신원으로 거르면 한 번도 걸리지 않고, 붙여넣은 사진이 늘
                   * 두 장이 된다.
                   */
                  const seen = new Set<string>();
                  // lastModified 는 빼야 한다 — getAsFile 이 만든 새 File 은 lastModified 가
                  // 호출 시각이라 같은 스크린샷도 매번 다른 키가 되어 두 장이 붙었다( 사용자 실측).
                  const identityOf = (file: File) => `${file.name}|${file.size}|${file.type}`;
                  const add = (file: File | null) => {
                    if (!file) return;
                    const id = identityOf(file);
                    if (seen.has(id)) return;
                    seen.add(id);
                    files.push(file);
                  };
                  // clipboard.files 가 있으면 그것이 정본이다. items 는 files 가 비었을 때만 본다
                  // (일부 플랫폼은 files 를 채우지 않는다) — 같은 내용을 두 번 세지 않는다.
                  for (const file of Array.from(clipboard.files)) add(file);
                  if (files.length === 0) {
                    for (const item of Array.from(clipboard.items)) {
                      if (item.kind === "file") add(item.getAsFile());
                    }
                  }
                  if (files.length === 0) return;
                  // 파일을 첨부로 가져간 경우에만 기본 붙여넣기를 막는다.
                  event.preventDefault();
                  void addAttachmentFiles(files);
                }}
                placeholder={activeDirectSessionUnavailable
                  ? (appLocale === "ko" ? "메시지를 입력할 수 없습니다." : "Messaging is unavailable.")
                  : embedded
                  // A conversation in a Workspace pane has the pane's one placeholder, the same words as a work conversation's (F-D5).
                  ? tFor(appLocale, "chatinput.placeholder_pane")
                  : activeTaskforce
                  ? (appLocale === "ko" ? `${activeTaskforce.title}에 메시지` : `Message ${activeTaskforce.title}`)
                  : activeOneMember
                    ? (appLocale === "ko" ? `${activeOneMember.displayName}에게 메시지` : `Message ${activeOneMember.displayName}`)
                    : oneActivationState?.status === "active" && oneActivationState.concern.status === "pending"
                  ? tFor(appLocale, "one.shell.composer.placeholder_activation")
                  : selected
                  ? tFor(appLocale, "one.shell.composer.placeholder_selected")
                  : conversation
                    ? tFor(appLocale, "one.shell.composer.placeholder_conversation")
                    : tFor(appLocale, "one.shell.composer.placeholder_default")}
                aria-label={activeTaskforce
                  ? (appLocale === "ko" ? `${activeTaskforce.title}에 요청` : `Request for ${activeTaskforce.title}`)
                  : activeOneMember
                    ? (appLocale === "ko" ? `${activeOneMember.displayName}에게 요청` : `Request for ${activeOneMember.displayName}`)
                    : tFor(appLocale, "one.shell.composer.request_aria")}
                disabled={composerInteractionBlocked}
              />
              <div className={styles.composerBar}>
                <div className={styles.composerTools} ref={setComposerToolsEl} data-one-composer-tools="true">
                  <button
                    type="button"
                    className={styles.attachmentButton}
                    data-one-composer-trigger="plus"
                    disabled={composerAttachmentBlocked}
                    onClick={() => setComposerMenu((current) => current === "plus" ? null : "plus")}
                    aria-expanded={composerMenu === "plus"}
                    aria-haspopup="dialog"
                    aria-controls={composerMenu === "plus" ? "one-composer-popover" : undefined}
                    aria-label={appLocale === "ko" ? "첨부 및 작업 옵션" : "Attachments and work options"}
                  >
                    <IconPlus size={20} aria-hidden="true" />
                  </button>
                  {(oneRuntimeInventory.length > 0 || oneRuntime?.model) && (
                    <button
                      type="button"
                      className={styles.composerChip}
                      data-one-composer-trigger="model"
                      disabled={composerSettingsBlocked}
                      aria-expanded={composerMenu === "model"}
                      aria-haspopup="dialog"
                      aria-controls={composerMenu === "model" ? "one-composer-popover" : undefined}
                      aria-label={appLocale === "ko"
                        ? `모델: ${composerModelLabel(oneModelChipLabel(oneRuntime, oneModelOptions, "ko"), runningComposerModel, "ko")}`
                        : `Model: ${composerModelLabel(oneModelChipLabel(oneRuntime, oneModelOptions, "en"), runningComposerModel, "en")}`}
                      onClick={() => setComposerMenu((current) => current === "model" ? null : "model")}
                    >
                      <IconSparkles size={15} />
                      <span>{composerModelLabel(oneModelChipLabel(oneRuntime, oneModelOptions, appLocale), runningComposerModel, appLocale)}{selectionChoice?.status === "pending" || selectionChoice?.status === "unknown" ? appLocale === "ko" ? " · 확인 중" : " · Confirming" : ""}</span>
                      <IconChevronDown size={12} />
                    </button>
                  )}
                  {oneRuntime && (oneRuntime.efforts?.length ?? 0) > 0 && (
                    <button
                      type="button"
                      className={styles.composerChip}
                      data-one-composer-trigger="effort"
                      disabled={composerSettingsBlocked}
                      aria-expanded={composerMenu === "effort"}
                      aria-haspopup="dialog"
                      aria-controls={composerMenu === "effort" ? "one-composer-popover" : undefined}
                      aria-label={appLocale === "ko"
                        ? `추론 강도: ${oneRuntime.efforts?.find((effort) => effort.id === oneRuntime.effort)?.label ?? "기본"}`
                        : `Reasoning effort: ${oneRuntime.efforts?.find((effort) => effort.id === oneRuntime.effort)?.label ?? "Default"}`}
                      onClick={() => setComposerMenu((current) => current === "effort" ? null : "effort")}
                    >
                      <IconRoute size={15} />
                      <span>{oneRuntime.efforts?.find((effort) => effort.id === oneRuntime.effort)?.label ?? (appLocale === "ko" ? "기본" : "Default")}</span>
                      <IconChevronDown size={12} />
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.composerChip}
                    data-one-composer-trigger="permission"
                    data-one-permission={onePermission}
                    data-chat-always-approved={composerAlwaysApproval.enabled ? "true" : "false"}
                    disabled={composerSettingsBlocked}
                    aria-expanded={composerMenu === "permission"}
                    aria-haspopup="dialog"
                    aria-controls={composerMenu === "permission" ? "one-composer-popover" : undefined}
                    aria-label={appLocale === "ko"
                      ? `권한: ${onePermissionLabel}`
                      : `Permission: ${onePermissionLabel}`}
                    title={onePermissionChip.title}
                    data-one-permission-running={onePermissionChip.running ?? undefined}
                    onClick={() => setComposerMenu((current) => current === "permission" ? null : "permission")}
                  >
                    {composerAlwaysApproval.enabled ? <IconCheck size={15} /> : <IconShield size={15} />}
                    <span>{onePermissionLabel}</span>
                    <IconChevronDown size={12} />
                  </button>
                  <button
                    type="button"
                    className={styles.composerQuickMode}
                    data-active={turnOverrides.fastMode ? "true" : "false"}
                    disabled={composerSettingsBlocked}
                    onClick={() => setTurnOverrides((current) => {
                      const next = { ...current };
                      if (next.fastMode) delete next.fastMode;
                      else next.fastMode = true;
                      return next;
                    })}
                    aria-label={appLocale === "ko" ? "빠른 실행" : "Fast execution"}
                    title={appLocale === "ko" ? "Fast: 단일 패스와 최소 추론으로 빠르게 실행" : "Fast: run one direct pass with the lowest verified reasoning effort"}
                    aria-pressed={Boolean(turnOverrides.fastMode)}
                  ><IconBolt size={16} /></button>
                  <button
                    type="button"
                    className={styles.composerQuickMode}
                    data-one-composer-trigger="context"
                    data-active={composerMenu === "context" ? "true" : "false"}
                    aria-expanded={composerMenu === "context"}
                    aria-haspopup="dialog"
                    aria-controls={composerMenu === "context" ? "one-composer-popover" : undefined}
                    aria-label={appLocale === "ko" ? "컨텍스트" : "Context"}
                    title={appLocale === "ko" ? "컨텍스트" : "Context"}
                    onClick={() => setComposerMenu((current) => current === "context" ? null : "context")}
                  ><IconLayers size={16} /></button>
                </div>
                <div className={styles.composerActions}>
                  <OneVoiceInputHelp
                    locale={appLocale}
                    composerRef={composerInputRef}
                    disabled={composerSettingsBlocked}
                  />
                  {(busy || composerHasText || attachmentDrafts.length > 0) && (
                    <button
                      type="submit"
                      className={styles.sendButton}
                      data-one-steering-send={busy && composerHasText ? "true" : undefined}
                      disabled={!busy && ((!composerHasText && attachmentDrafts.length === 0) || composerInteractionBlocked)}
                      aria-label={busy
                        ? composerHasText
                          ? (appLocale === "ko" ? "진행 중 작업에 지시 추가" : "Add instruction to the ongoing task")
                          : tFor(appLocale, "one.shell.composer.stop_run_aria")
                        : tFor(appLocale, "one.shell.composer.send_aria")}
                      title={busy && composerHasText
                        ? (appLocale === "ko" ? "현재 실행을 유지하고 완료 후 다음 지시를 이어서 실행합니다" : "Keeps the current execution running, then continues with the next instruction")
                        : undefined}
                    >
                      {busy && !composerHasText ? <span className={styles.stopGlyph} aria-hidden="true" /> : <IconArrowUp size={20} strokeWidth={2} aria-hidden="true" />}
                    </button>
                  )}
                </div>
              </div>
            </form>
            {selectedReadOnly && !busy && (
              <p className={styles.composerNote}>{tFor(appLocale, "one.shell.composer.view_only")}</p>
            )}
          </div>

          {sessionSheetOpen && (
            <OneBottomSheet open={sessionSheetOpen} onClose={() => setSessionSheetOpen(false)} closeLabel={appLocale === "ko" ? "닫기" : "Close"} title={appLocale === "ko" ? "에이전트 세션" : "Agent sessions"} icon={<IconUsers size={20} />} size="compact">
              <div className={styles.sessionSplitMeter} aria-label={appLocale === "ko" ? `세션 분할 ${splitPanes.length + 1}/4` : `Split ${splitPanes.length + 1}/4`}><IconPanelRight size={17} /><span><span className={styles.srOnly}>{appLocale === "ko" ? "세션 분할" : "Split"}</span></span>{[0,1,2,3].map(index => <i key={index} data-filled={index <= splitPanes.length} aria-hidden="true" />)}<small>{splitPanes.length + 1}/4</small></div>
              <div className={styles.sessionSheetList}>
                {sessionGroups.rows.length === 0 && (
                  <p className={styles.sessionSheetEmpty}>{appLocale === "ko" ? "아직 세션이 없습니다." : "No sessions yet."}</p>
                )}
                {sessionGroups.rows.map((row) => {
                  const chat = row.chat;
                  if (!chat) return null;
                  const isOpen = chat.id === selectedConversationId;
                  const inSplit = splitPanes.some((pane) => pane.id === chat.id);
                  const splitFull = splitPanes.length >= 3;
                  return (
                    <div key={row.key} className={styles.sessionSheetRow} data-active={isOpen ? "true" : "false"}>
                      <button
                        type="button"
                        className={styles.sessionSheetOpen}
                        onClick={() => { setSessionSheetOpen(false); openConversation(chat.id); }}
                      >
                        <span className={styles.sessionSheetIcon} aria-hidden="true"><IconChat size={16} /></span>
                        {(() => {
                          const seat = seatLabelForChat(chat, taskforces, oneOrgState, appLocale, oneDisplayName);
                          const name = chat.title || (appLocale === "ko" ? "새 대화" : "New conversation");
                          /* 표시=실행 (C-D-1): 이 세션의 마지막 실행이 실제로 돈 모델은 글자 대신 툴팁으로 둔다. */
                          return <span className={styles.sessionSheetText} title={sessionModels[chat.id] || undefined} data-session-model={sessionModels[chat.id] ? "true" : undefined}>
                            <span className={styles.sessionSheetName}>{name}</span>
                            {seat && seat !== name && <span className={styles.sessionSheetSeat}>{seat}</span>}
                          </span>;
                        })()}
                        {liveRunningChatIds.has(chat.id) && <span className={styles.sessionRunningDot} aria-hidden="true" />}
                      </button>
                      <button
                        type="button"
                        className={styles.sessionSheetSplit}
                        data-on={inSplit ? "true" : "false"}
                        disabled={isOpen || (!inSplit && splitFull)}
                        title={isOpen
                          ? (appLocale === "ko" ? "지금 보고 있는 대화입니다" : "This one is already open")
                          : (!inSplit && splitFull ? (appLocale === "ko" ? "세션 분할은 4개까지입니다" : "Four at most") : (inSplit ? (appLocale === "ko" ? "분할 해제" : "Unsplit") : (appLocale === "ko" ? "세션 분할" : "Split")))}
                        onClick={() => setSplitChatIds((ids) => (
                          ids.includes(chat.id) ? ids.filter((id) => id !== chat.id) : [...ids, chat.id].slice(-3)
                        ))}
                      >
                        <IconPanelRight size={16} />
                        <span className={styles.srOnly}>{inSplit
                          ? (appLocale === "ko" ? "분할 해제" : "Unsplit")
                          : (appLocale === "ko" ? "세션 분할" : "Split")}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </OneBottomSheet>
          )}

          {searchOpen && (
            <section ref={searchSheetRef} className={styles.searchSheet} role="dialog" aria-modal="true" aria-label={tFor(appLocale, "one.shell.search.dialog_aria")} onKeyDown={trapSearchFocus}>
              <div className={styles.searchHeader}><IconSearch size={18} /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder={tFor(appLocale, "one.shell.search.placeholder")} /><button type="button" className={styles.iconButton} aria-label={tFor(appLocale, "one.shell.search.close_aria")} onClick={() => setSearchOpen(false)}><IconClose size={14} /></button></div>
              <div className={styles.searchScope}>
                <span>{tFor(appLocale, "one.shell.search.scope")}</span>
                <label><input type="checkbox" checked={searchIncludeArchived} onChange={(event) => setSearchIncludeArchived(event.target.checked)} />{tFor(appLocale, "one.shell.search.include_archived")}</label>
              </div>
              <div className={styles.searchResults} aria-live="polite" aria-busy={searchLoading || searchLoadingMore}>
                {!query.trim() && (
                  <>
                    {filteredConversations.map((item) => <ConversationListButton key={item.id} item={item} active={item.id === selectedConversationId} locale={appLocale} onOpen={openConversation} onRemove={removeConversation} />)}
                    {filtered.map((item) => <TaskListButton key={item.taskId} item={item} active={item.taskId === selectedTaskId} locale={appLocale} onOpen={openTask} />)}
                    {filtered.length === 0 && filteredConversations.length === 0 && <div className={styles.railEmpty}>{tFor(appLocale, "one.shell.search.no_history")}</div>}
                  </>
                )}
                {query.trim() && searchHits.map((hit) => (
                  <SearchHitRow
                    key={hit.hitId}
                    hit={hit}
                    active={hit.taskId ? hit.taskId === selectedTaskId : hit.chatId === selectedConversationId}
                    locale={appLocale}
                    mutationBusy={archiveMutationTaskId === hit.taskId}
                    onOpenTask={openTask}
                    onOpenConversation={openConversation}
                    onMutateArchive={mutateTaskArchive}
                  />
                ))}
                {query.trim() && searchLoading && searchHits.length === 0 && <div className={styles.searchState} role="status" style={{ display: "grid", gap: 4 }}><span>{tFor(appLocale, "one.shell.search.searching")}</span><LoadingEstimate locale={appLocale} operationKey="one-search" expectedSeconds={[1, 15]} /></div>}
                {query.trim() && !searchLoading && !searchFailed && searchHits.length === 0 && <div className={styles.searchState}>{tFor(appLocale, "one.shell.search.no_match")}</div>}
                {query.trim() && searchNextCursor && !searchFailed && (
                  <button type="button" className={styles.searchMore} disabled={searchLoadingMore} onClick={loadMoreSearchResults}>
                    {searchLoadingMore ? <span style={{ display: "inline-grid", gap: 2 }}>{tFor(appLocale, "one.shell.search.finding_more")}<LoadingEstimate locale={appLocale} operationKey="one-search-more" expectedSeconds={[1, 15]} compact /></span> : tFor(appLocale, "one.shell.search.show_older")}
                  </button>
                )}
              </div>
            </section>
          )}
        </main>
        {/*
          * 접힘이 기본이지만 **출구가 반드시 보인다** — 접힌 자리에 펴기 버튼 한 칸을 남긴다.
          * 폭 0으로 숨기면 다시 열 길이 없어진다.
          */}
        {!selected && !conversation && !homeHistoryOpen && (
          <aside
            className={styles.homeHistoryRailCollapsed}
            aria-label={appLocale === "ko" ? "기록과 추천" : "History and recommendations"}
          >
            <button
              type="button"
              className={styles.homeHistoryExpand}
              data-one-home-history-toggle="true"
              aria-expanded={false}
              aria-label={appLocale === "ko" ? "기록과 추천 펼치기" : "Expand history and recommendations"}
              title={appLocale === "ko" ? "기록과 추천 펼치기" : "Expand history and recommendations"}
              onClick={() => setHomeHistoryOpen(true)}
            >
              <IconPanelRight size={15} />
            </button>
          </aside>
        )}
        {!selected && !conversation && homeHistoryOpen && (
          <aside className={styles.homeHistoryRail} aria-label={appLocale === "ko" ? "기록과 추천" : "History and recommendations"}>
            <button
              type="button"
              className={styles.homeHistoryCollapse}
              data-one-home-history-toggle="true"
              aria-expanded
              aria-label={appLocale === "ko" ? "기록과 추천 접기" : "Collapse history and recommendations"}
              onClick={() => setHomeHistoryOpen(false)}
            >
              <IconClose size={14} />
            </button>
            <div className={toolchainStackClassName}>
            <OneToolchains api={ipc()?.toolchains} locale={appLocale} />
            <OneComputerHistory
              state={computerHistory}
              locale={appLocale}
              previewWhenUnavailable={!ipc()}
              onConsent={enableComputerHistory}
              onClear={() => setHistoryClearConfirmOpen(true)}
              onAsk={() => {
                startNewConversation();
                setComposer(appLocale === "ko"
                  ? "최근 컴퓨터 기록을 바탕으로 반복 작업과 에이전트 빌드 후보를 설명해줘."
                  : "Use my recent computer history to explain repeated work and agent-build candidates.");
              }}
              onReviewRecommendation={(entry) => {
                startNewConversation();
                const api = ipc();
                const recommendationId = entry.recommendation?.id;
            const draftNavigationEpoch = navigationEpochRef.current;
                if (!api || !recommendationId) {
                  requestOneOperationalRecovery("computer-history-draft", new Error("Computer History evidence unavailable"));
                  return;
                }
                void api.computerHistory.prepareDraft(recommendationId, appLocale)
                  .then((draft) => {
                    if (navigationEpochRef.current !== draftNavigationEpoch || composerDraftKeyRef.current !== "new") return;
                    setComposer(current => current === "" ? draft.prompt : current);
                  })
                  .catch((cause) => requestOneOperationalRecovery("computer-history-draft", cause));
              }}
            />
            </div>
          </aside>
        )}
        <TaskSidePanel
          items={outputStateIsCurrent ? runtimeArtifacts : []}
          files={turnFileLedger.chat}
          onOpenFile={(file) => openOneLinkedFile(linkedFileOfTurnFile(file))}
          earlierOutputs={earlierOutputs}
          onRequestOpen={presentRichOutputRail}
          activity={outputStateIsCurrent ? activity : undefined}
          locale={appLocale}
          visible={outputRailVisible}
          onEmptyChange={setOutputRailEmpty}
          openRequest={outputRailOpenRequest}
          workerSelection={outputStateIsCurrent ? workerSelection : null}
          workerRun={outputStateIsCurrent ? workerRun : null}
          onCloseWorker={() => setWorkerSelection(null)}
          onAdd={() => attachmentInputRef.current?.click()}
          onClose={() => setContextRailOpen(false)}
          width={contextRailWidth}
          onResize={setContextRailWidth}
          onRequestReadableWidth={requestReadableContextRailWidth}
          onRestorePreferredWidth={restorePreferredContextRailWidth}
          minWidth={ONE_CONTEXT_RAIL_WIDTH_MIN}
          maxWidth={contextRailViewportMax()}
          defaultWidth={ONE_CONTEXT_RAIL_WIDTH_DEFAULT}
          result={outputStateIsCurrent && selected && (surface || (receipt && ["completed", "failed", "cancelled", "interrupted"].includes(receipt.status))) ? (
            <OneAdaptiveResult
              manifest={surface}
              projection={selected}
              receipt={receipt}
              locale={appLocale}
              inOutputRail
              onSemanticAction={handleOneSemanticAction}
              onOpenAgentDraft={openCreateAgentDialog}
              onRetryUnfinished={retryUnfinished}
              onAcceptResult={acceptSelectedResult}
              autoRecovery={autoRecovery}
              valueClosure={selectedValueClosure}
              experienceReuse={selectedExperienceReuse}
              onManageExperience={() => openOneSettings("memory")}
              valueClosureState={oneValueClosures}
              onValueClosureStateChange={handleValueClosuresChange}
              improvementProof={selectedImprovementProof}
              onManageImprovementAsset={manageImprovementAsset}
            />
          ) : null}
          resultKey={!outputStateIsCurrent ? null : surface
            ? `surface:${surface.manifestId}`
            : receipt && selected
              ? `receipt:${selected.taskId}:${receipt.runId}:${receipt.status}`
              : null}
          resultKind={oneOutputKind}
          appPreview={outputStateIsCurrent ? oneLiveAppPreview : null}
          computerHistory={computerHistory}
          onHistoryConsent={enableComputerHistory}
          onHistoryClear={() => setHistoryClearConfirmOpen(true)}
          onHistoryAsk={() => {
            startNewConversation();
            setComposer(appLocale === "ko"
              ? "최근 컴퓨터 기록을 바탕으로 반복 작업과 에이전트 빌드 후보를 설명해줘."
              : "Use my recent computer history to explain repeated work and agent-build candidates.");
          }}
          onHistoryReviewRecommendation={(entry) => {
            startNewConversation();
            const api = ipc();
            const recommendationId = entry.recommendation?.id;
            const draftNavigationEpoch = navigationEpochRef.current;
            if (!api || !recommendationId) {
              requestOneOperationalRecovery("computer-history-draft", new Error("Computer History evidence unavailable"));
              return;
            }
            void api.computerHistory.prepareDraft(recommendationId, appLocale)
              .then((draft) => {
                if (navigationEpochRef.current !== draftNavigationEpoch || composerDraftKeyRef.current !== "new") return;
                setComposer(current => current === "" ? draft.prompt : current);
              })
              .catch((cause) => requestOneOperationalRecovery("computer-history-draft", cause));
              }}
          onBrowserAnnotation={receipt => {
            if (receipt.selection.taskScopeId !== activeThreadChatIdRef.current) return false;
            const text = browserAnnotationDraftText(receipt, appLocale === "ko" ? "ko" : "en");
            setComposer(current => current.trim() ? `${current}\n\n${text}` : text);
            requestAnimationFrame(() => composerInputRef.current?.focus());
            return true;
          }}
          screenChatId={activeThreadChatId}
          browserScopeKey={activeThreadChatId ?? selected?.taskId ?? conversation?.id}
          navigationKey={JSON.stringify([selectedTaskId, selectedConversationId])}
          browserHistoryUrl={outputStateIsCurrent ? durableThreadBrowserUrl : undefined}
          onBrowserObserved={presentBrowserOutput}
        />
      </div>

      {settingsPickerInterruption && <div role="status" style={{ position: "absolute", top: 12, right: 16, zIndex: 80, maxWidth: 440, padding: 12, background: "var(--paper)", color: "var(--ink)", border: "1px solid var(--paper-edge)", borderRadius: 8 }}>
        {keySaveInterruptionText(settingsPickerInterruption, appLocale === "ko")}{" "}<button type="button" onClick={() => setSettingsPickerInterruption(null)}>{appLocale === "ko" ? "닫기" : "Dismiss"}</button>
      </div>}
      {!embedded && (
      <div ref={settingsScreenRef} tabIndex={-1} hidden={railMode !== "settings"} className={styles.settingsScreen} data-one-settings-screen="true">
        <aside className={styles.settingsNavigation} style={{flexDirection:"column"}}>
          <OneSettingsRail locale={appLocale} profileName={oneDisplayName} pendingMemoryCount={0} selected={capabilitiesOpen || oneEditorOpen ? undefined : settingsSheet}
            onBack={closeOneSettings} onOpen={setting => { setOneEditorOpen(false); setCapabilitiesOpen(false); setPluginPickerOpen(false); setSettingsSheet(setting); }}
            onOpenProfile={() => { setOneEditorOpen(false); setCapabilitiesOpen(false); setPluginPickerOpen(false); setSettingsProfileVisited(true); setSettingsSheet("profile"); }} onOpenMemory={() => { setOneEditorOpen(false); setCapabilitiesOpen(false); setPluginPickerOpen(false); setSettingsMemoryVisited(true); setSettingsSheet("memory"); }}
            onToggleLocale={() => { setOneEditorOpen(false); setCapabilitiesOpen(false); setPluginPickerOpen(false); setSettingsSheet("language"); }} />
          {editOneTarget && <button type="button" aria-current={oneEditorOpen ? "page" : undefined} onClick={() => { setCapabilitiesOpen(false); setPluginPickerOpen(false); setOneEditorOpen(true); }} style={{width:"100%",textAlign:"left",padding:"10px 14px",border:0,borderRadius:8,background:oneEditorOpen?"var(--paper-2)":"transparent",color:"var(--ink)",cursor:"pointer"}}>{appLocale === "ko" ? "One 편집" : "Edit One"}</button>}
          <button type="button" aria-current={capabilitiesOpen ? "page" : undefined} onClick={openCapabilities} style={{width:"100%",textAlign:"left",padding:"10px 14px",border:0,borderRadius:8,background:capabilitiesOpen?"var(--paper-2)":"transparent",color:"var(--ink)",cursor:"pointer"}}>{appLocale === "ko" ? "능력" : "Capabilities"}</button>
        </aside>
        <main className={styles.settingsContent} aria-label={appLocale === "ko" ? "설정 내용" : "Settings content"}>
          {editOneTarget && <OneCreateAgentDialog key={identityDisplayGeneration} embedded open active={railMode === "settings" && oneEditorOpen} locale={appLocale} editOne={editOneTarget}
            isOwnerCurrent={() => identityGeneration.current === settingsOwnerGeneration}
            onClose={() => { if (identityGeneration.current !== settingsOwnerGeneration) return; if (oneEditorNavigating.current) { oneEditorNavigating.current = false; return; } setEditOneTarget(null); setOneEditorOpen(false); }}
            onCreated={() => {}} onAddExisting={() => {}}
            onOpenPrinciples={() => { if (identityGeneration.current === settingsOwnerGeneration) { oneEditorNavigating.current = true; setOneEditorOpen(false); openOneSettings("profile"); } }}
            onOpenMailbox={mail.available ? () => { if (identityGeneration.current === settingsOwnerGeneration) { oneEditorNavigating.current = true; setOneEditorOpen(false); setRailMode("mail"); } } : undefined}
            onSavedOne={async () => { if (identityGeneration.current === settingsOwnerGeneration) await refreshAll(); }} />}
          <div hidden={!capabilitiesOpen || oneEditorOpen}>{capabilitiesVisited && <OneCapabilitiesModal key={identityDisplayGeneration} embedded open active={railMode === "settings" && capabilitiesOpen && !pluginPickerOpen && !oneEditorOpen} locale={appLocale === "ko" ? "ko" : "en"} onClose={closeCapabilities} />}</div>
          <div hidden={oneEditorOpen || settingsSheet !== "profile" || pluginPickerOpen || capabilitiesOpen}>{settingsProfileVisited && <OneProfileSheet key={identityDisplayGeneration} embedded open profile={oneProfile} locale={appLocale}
            onClose={() => setSettingsSheet("mcp")} onProfileChange={handleProfileChange}
            onOpenMailbox={mail.available ? () => setRailMode("mail") : undefined} />}</div>
          <div hidden={oneEditorOpen || settingsSheet !== "memory" || pluginPickerOpen || capabilitiesOpen}>{settingsMemoryVisited && <OneMemorySheet key={identityDisplayGeneration} embedded open active={railMode === "settings" && !oneEditorOpen && settingsSheet === "memory" && !pluginPickerOpen && !capabilitiesOpen} state={oneMemory} locale={appLocale}
            useOnceTarget={oneMemoryUseOnceTarget} onClose={() => setSettingsSheet("mcp")}
            onStateChange={handleMemoryChange} onUseOnceReady={handleMemoryUseOnceReady}
            valueClosure={selectedValueClosure} experienceReuse={selectedExperienceReuse} improvementProof={selectedImprovementProof}
            valueClosureState={oneValueClosures} onValueClosureStateChange={state => { if (identityGeneration.current === settingsOwnerGeneration) handleValueClosuresChange(state); }} onManageImprovementAsset={manageImprovementAsset} />}</div>
          <div hidden={oneEditorOpen || !pluginPickerOpen || capabilitiesOpen}>{settingsPickerTarget && <p role="status" style={{ padding: "12px 24px 0", margin: 0 }}>
            {appLocale === "ko" ? `${settingsPickerTarget}: 저장된 연결 설정이 올바르지 않아 켤 수 없습니다. 이 화면에서 기존 설정을 복구할 수는 없으며, 아래 목록은 새 도구 추가용입니다. 이전 연결 단계가 보이면 완료하거나 '나중에'를 선택한 뒤 도구 추가를 다시 열어 주세요.` : `${settingsPickerTarget}: the saved connection configuration is invalid and cannot be enabled. This screen cannot repair it; the list below adds new tools. If an earlier connection step is open, complete it or choose to do it later, then open Add plugins again.`}
          </p>}{settingsPickerVisited && <PluginPickerDialog embedded active={railMode === "settings" && pluginPickerOpen} ko={appLocale === "ko"}
            onKeySavePhase={phase => { if (settingsPickerGeneration.current === settingsPickerOwner) settingsPickerSavePhase.current = phase; }}
            onKeySaveInterrupted={phase => { if (settingsPickerGeneration.current === settingsPickerOwner) rememberSettingsPickerInterruption(phase); }}
            isKeySaveOwnerCurrent={() => settingsPickerGeneration.current === settingsPickerOwner}
            onClose={() => { if (settingsPickerGeneration.current === settingsPickerOwner) setPluginPickerOpen(false); }} onCompleted={() => {
              if (settingsPickerGeneration.current !== settingsPickerOwner) return;
              const api = ipc();
              if (!api) return;
              void Promise.all([api.mcpTools.listInstalled(), api.mcpTools.listCatalog(), api.mcpTools.status().catch(() => [])])
                .then(([plugins, catalog, statuses]) => { if (settingsPickerGeneration.current !== settingsPickerOwner) return; setInstalledPlugins(plugins); setPluginCatalog(catalog); setPluginStatuses(statuses); });
            }} />}</div>
          {settingsSheet === "language" && !oneEditorOpen && !pluginPickerOpen && !capabilitiesOpen && <section className={styles.settingsLanguage} aria-labelledby="one-settings-language-title">
            <h1 id="one-settings-language-title">{appLocale === "ko" ? "언어" : "Language"}</h1>
            <p>{appLocale === "ko" ? "현재 언어: 한국어" : "Current language: English"}</p>
            <button type="button" onClick={() => setPref(appLocale === "ko" ? "en" : "ko")}>
              {appLocale === "ko" ? "Switch to English" : "한국어로 변경"}
            </button>
          </section>}
          <div hidden={oneEditorOpen || pluginPickerOpen || capabilitiesOpen || settingsSheet === "profile" || settingsSheet === "memory" || settingsSheet === "language"}>
            <OneSettingsSheet embedded open={lastSettingsSection.current} active={railMode === "settings" && !oneEditorOpen && !pluginPickerOpen && !capabilitiesOpen && settingsSheet !== "profile" && settingsSheet !== "memory" && settingsSheet !== "language"} locale={appLocale}
              installedPlugins={installedPlugins} pluginCatalog={pluginCatalog} pluginStatuses={pluginStatuses}
              permission={onePermission} runtime={oneRuntime} models={oneModelOptions} history={computerHistory}
              onClose={closeOneSettings} onTogglePlugin={toggleOnePlugin}
              onSelectPermission={setOnePermission} onSelectModel={(runtime, model) => applyOneRuntimeSelection({ model }, runtime)}
              onHistoryConsent={enableComputerHistory} onOpenMcpLibrary={() => openOnePluginPicker()} onToolTabChange={setSettingsSheet} />
          </div>
        </main>
      </div>
      )}

      {/* /one lives in the no-shell route group, so AppShell's global browser
          approval listener is not mounted here. Keep the native approval
          checkpoint in this route explicitly; otherwise browser actions can
          wait behind an invisible sheet. */}
      {/* A Space pane lives under AppShell, which already mounts both sheets once for the whole window. */}
      {!embedded && <BrowserActionApprovalSheet permission={onePermission} chatId={activeThreadChatId} />}
      {!embedded && <AutomationStrategyApprovalSheet chatId={activeThreadChatId} />}


      <OneBottomSheet
        open={historyClearConfirmOpen}
        onClose={() => { if (!historyClearBusy) setHistoryClearConfirmOpen(false); }}
        closeLabel={appLocale === "ko" ? "기록 지우기 확인 닫기" : "Close clear-history confirmation"}
        closeDisabled={historyClearBusy}
        closeOnBackdrop={!historyClearBusy}
        closeOnEscape={!historyClearBusy}
        dialogRole="alertdialog"
        size="compact"
        icon={<IconTrash size={20} />}
        title={appLocale === "ko" ? "컴퓨터 사용 기록을 지울까요?" : "Clear Computer History?"}
        titleId="one-computer-history-clear-title"
        ariaLabelledBy="one-computer-history-clear-title"
        description={appLocale === "ko" ? "One에 현재 표시된 기록을 모두 숨깁니다. 원본 앱의 기록이나 파일은 삭제하지 않습니다." : "This hides every history item currently shown in One. It does not delete files or history kept by the source apps."}
      >
        <div className={styles.historyClearConfirmation}>
          <div className={styles.historyClearNote}><IconShield size={18} /><span>{appLocale === "ko" ? "이 작업은 One의 현재 기록 보기에서 되돌릴 수 없습니다." : "This cannot be undone in One's current history view."}</span></div>
          <div className={styles.historyClearActions}>
            <button type="button" disabled={historyClearBusy} onClick={() => setHistoryClearConfirmOpen(false)}>{appLocale === "ko" ? "취소" : "Cancel"}</button>
            <button type="button" className={styles.historyClearDanger} disabled={historyClearBusy} onClick={() => void clearComputerHistoryView()}>{historyClearBusy ? (appLocale === "ko" ? "지우는 중…" : "Clearing…") : (appLocale === "ko" ? "기록 지우기" : "Clear history")}</button>
          </div>
        </div>
      </OneBottomSheet>

      {keyRequestSheet && (
        <McpKeyRequestSheet
          request={keyRequestSheet}
          chatId={activeThreadChatId}
          presentation="one"
          localeOverride={appLocale}
          onResolved={() => setKeyRequestSheet(null)}
        />
      )}

      <OneTaskforceDialog
        oneAvatarIcon={oneAvatarTone}
        open={taskforceDialogOpen}
        taskforce={taskforceEditing}
        org={oneOrgState}
        locale={appLocale}
        busy={taskforceBusy}
        onClose={() => {
          setTaskforceDialogOpen(false);
          setTaskforceEditingId(null);
        }}
        onCreate={createTaskforce}
        onUpdate={updateTaskforce}
        onRemove={removeTaskforce}
      />
      {!embedded && <>
      <OneCreateAgentDialog
        open={createAgentOpen}
        isOwnerCurrent={() => identityGeneration.current === settingsOwnerGeneration}
        locale={appLocale}
        seed={createAgentSeed}
        edit={editMemberTarget}
        onClose={() => {
          setCreateAgentOpen(false);
          setCreateAgentSeed(null);
          setEditMemberTarget(null);
        }}
        onOpenPrinciples={() => openOneSettings("profile")}
        onOpenMailbox={mail.available ? () => setRailMode("mail") : undefined}
        onSavedOne={async () => {
          await refreshAll();
        }}
        onUpdated={async () => {
          setEditMemberTarget(null);
          await refreshAll();
        }}
        onOpenTools={(memberId) => {
          setOrgSheetRequest({ token: ++orgSheetSerial.current, kind: "tools", memberId });
        }}
        onReplaceMember={(memberId) => {
          setOrgSheetRequest({ token: ++orgSheetSerial.current, kind: "replace", memberId });
        }}
        onArchiveMember={async (memberId) => {
          const member = oneOrgState?.members.find((row) => row.id === memberId);
          if (member) await archiveOneOrg(member);
          await refreshAll();
        }}
        onCreated={async (result) => {
          setCreateAgentOpen(false);
          setCreateAgentSeed(null);
          setOneOrgState(result.state);
          const api = ipc();
          if (api) {
            setAvailableAgents(await api.team.list().catch(() => availableAgents));
          }
          selectedTaskIdRef.current = null;
          selectedConversationIdRef.current = result.chatId;
          setRailOpen(false);
          setSearchOpen(false);
          nav.openChat(result.chatId);
          await refreshAll();
        }}
        onAddExisting={() => {
          // Keep New Agent mounted behind the picker. It owns the draft and
          // becomes inert while OneOrgChart's child sheet owns focus. Only a
          // successful explicit "Add this agent" confirmation closes it.
          setAgentPickerRequest({ token: ++orgSheetSerial.current, source: "my" });
        }}
      />
      <OneFeatureIntro
        eligible={introEligible}
        needsAcknowledgement={oneIntroPending}
        locale={appLocale}
        replayToken={activationForeground ? 0 : introReplayToken}
        onResolve={acknowledgeOneIntro}
        onOpenOne={startNewConversation}
        onKeepWork={() => undefined}
        briefingAvailable={Boolean(briefingSnapshot?.candidate)}
        onConnectMobile={() => router.push("/settings")}
      />
      <OneWhatsNew
        locale={appLocale}
        introState={oneIntroState}
        blocked={introBlockingCategory !== null}
        replayToken={whatsNewReplayToken}
        mailEntitled={Boolean(mail.signedIn && mail.entitlement && mail.entitlement.addressLimit > 0)}
        mailReady={mail.available}
        onAcknowledge={acknowledgeOneIntro}
        onAction={(action) => {
          if (action === "mail") {
            // Free plan (no address allowance) → plans; otherwise the Mail tab's create card.
            if (mail.signedIn && mail.entitlement && mail.entitlement.addressLimit > 0) setRailMode("mail");
            else openPricing("agent-mail");
          } else if (action === "newSession") startNewConversation();
          else if (action === "addTeammate") openCreateAgentDialog();
          else if (action === "work") router.push("/dashboard");
          else if (action === "mobile") router.push("/settings");
        }}
      />
      </>}
    </div>
  );
}

function TaskListButton({ item, active, locale, onOpen }: { item: OneTaskProjection; active: boolean; locale: "ko" | "en"; onOpen: (taskId: string) => void }) {
  return (
    <button type="button" className={styles.taskButton} data-active={active ? "true" : "false"} onClick={() => onOpen(item.taskId)} aria-current={active ? "page" : undefined}>
      <strong>{briefingSourceName(item.display.title, locale)}</strong>
      <small>{statusLabel(item.status.value, locale, item.canonicalStatus, item.canonicalInterruption)} · {formatTimestamp(item.status.asOf, locale)}</small>
      <span className={styles.statusDot} data-status={item.status.value} aria-hidden="true" />
    </button>
  );
}

function SearchHitRow({ hit, active, locale, mutationBusy, onOpenTask, onOpenConversation, onMutateArchive }: {
  hit: OneSearchHitV1;
  active: boolean;
  locale: "ko" | "en";
  mutationBusy: boolean;
  onOpenTask: (taskId: string) => void;
  onOpenConversation: (chatId: string) => void;
  onMutateArchive: (taskId: string, operation: "archive" | "restore") => Promise<void>;
}) {
  const kindKeys = {
    task: "one.shell.searchhit.kind.task",
    result: "one.shell.searchhit.kind.result",
    artifact: "one.shell.searchhit.kind.artifact",
    conversation: "one.shell.searchhit.kind.conversation",
    team: "one.shell.searchhit.kind.team",
  } as const;
  const matchKeys = {
    task_title: "one.shell.searchhit.match.task_title",
    conversation_title: "one.shell.searchhit.match.conversation_title",
    conversation_text: "one.shell.searchhit.match.conversation_text",
    result_content: "one.shell.searchhit.match.result_content",
    artifact_label: "one.shell.searchhit.match.artifact_label",
    team_participant: "one.shell.searchhit.match.team_participant",
  } as const;
  const statusKeys = {
    open: "one.shell.searchhit.status.open",
    running: "one.shell.searchhit.status.running",
    "waiting-decision": "one.shell.searchhit.status.waiting-decision",
    partial: "one.shell.searchhit.status.partial",
    completed: "one.shell.searchhit.status.completed",
    failed: "one.shell.searchhit.status.failed",
    cancelled: "one.shell.searchhit.status.cancelled",
    archived: "one.shell.searchhit.status.archived",
    conversation: "one.shell.searchhit.status.conversation",
  } as const;
  const open = () => hit.taskId ? onOpenTask(hit.taskId) : onOpenConversation(hit.chatId);
  return (
    <article className={styles.searchHit} data-active={active ? "true" : "false"} data-archived={hit.archived ? "true" : "false"}>
      <button type="button" className={styles.searchHitOpen} onClick={open}>
        <span className={styles.searchHitHeading}><span className={styles.searchKind}>{tFor(locale, kindKeys[hit.kind])}</span><strong>{hit.title}</strong></span>
        {hit.detail && <span className={styles.searchHitDetail}>{hit.detail}</span>}
        <small>{hit.archived ? tFor(locale, "one.shell.searchhit.status.archived") : tFor(locale, statusKeys[hit.status])} · {formatTimestamp(hit.updatedAt, locale)} · {hit.matchedBy.map((kind) => tFor(locale, matchKeys[kind])).join(" · ")}</small>
      </button>
      {hit.taskId && (
        <button
          type="button"
          className={styles.searchArchiveButton}
          disabled={mutationBusy}
          onClick={() => void onMutateArchive(hit.taskId!, hit.archived ? "restore" : "archive")}
        >
          {mutationBusy
            ? tFor(locale, "one.shell.common.checking")
            : hit.archived
              ? tFor(locale, "one.shell.searchhit.restore")
              : tFor(locale, "one.shell.searchhit.archive")}
        </button>
      )}
    </article>
  );
}

/**
 * 부를 수 없던 팀원의 사유를 사람 말로. 사유는 닫힌 목록이므로 화면이 번역한다
 * — Main 이 문장을 보내면 번역도 못 하고 문구도 못 고친다.
 */
function oneTeamMemberUnavailableText(
  reason: OneTeamMemberUnavailableReason,
  locale: "ko" | "en",
): string {
  if (locale === "ko") {
    switch (reason) {
      case "not_installed": return "이 기기에 설치되어 있지 않습니다.";
      case "source_missing": return "원본 폴더가 사라져 실행할 파일이 없습니다.";
      case "call_only": return "공개 허브 에이전트는 호출 전용이어서 이번 실행에 포함되지 않았습니다.";
      case "hidden": return "숨김 상태라 부를 수 없습니다.";
      default: return "이번 턴에는 부를 수 없었습니다.";
    }
  }
  switch (reason) {
    case "not_installed": return "It is not installed on this machine.";
    case "source_missing": return "Its source folder is gone, so there is nothing to run.";
    case "call_only": return "This public 허브 agent is call-only and was not carried into this run.";
    case "hidden": return "It is hidden, so it cannot be called.";
    default: return "It could not be called on this turn.";
  }
}

function decisionFieldValue(field: OneDecisionField, locale: "ko" | "en"): string {
  if (field.value === "irreversible") return tFor(locale, "one.shell.decision.irreversible");
  if (field.value === "reversible") return tFor(locale, "one.shell.decision.reversible");
  if (field.value) return field.status === "context_only"
    ? `${field.value} · ${tFor(locale, "one.shell.decision.context_only")}`
    : field.value;
  return field.status === "not_applicable"
    ? tFor(locale, "one.shell.decision.not_applicable")
    : tFor(locale, "one.shell.decision.not_stated");
}

function DecisionInline({ confirmation, taskId, locale, disabled, block, keysActive = true, onAnswer, onResend, onAlwaysApprove, onClarify, onSnooze, onDismiss }: {
  confirmation: PendingConfirmation;
  /** False in a Space pane that does not have the keyboard: the document's number/Enter/Esc keys answer only the focused pane's card. */
  keysActive?: boolean;
  taskId: string | null;
  locale: "ko" | "en";
  disabled: boolean;
  /** Why this question cannot take a direct answer right now (shared/ask-action-bar). */
  block: AskActionBlock;
  onResend: (confirmation: PendingConfirmation, text: string) => void;
  onAnswer: (confirmation: PendingConfirmation, label: string, shouldStart?: boolean) => void;
  onAlwaysApprove: (confirmation: PendingConfirmation) => void;
  onClarify: (confirmation: PendingConfirmation) => void;
  onSnooze: (confirmation: PendingConfirmation) => void;
  onDismiss: () => void;
}) {
  return (
    <div
      className={styles.decisionInline}
      role="group"
      aria-label={locale === "ko" ? "One 승인 요청" : "One approval request"}
      data-testid="one-decision-inline"
    >
      <DecisionCard
        confirmation={confirmation}
        taskId={taskId}
        locale={locale}
        disabled={disabled}
        block={block}
        keysActive={keysActive}
        compact
        onAnswer={onAnswer}
        onResend={onResend}
        onDismiss={onDismiss}
        onAlwaysApprove={onAlwaysApprove}
        onClarify={onClarify}
        onSnooze={onSnooze}
      />
      <button
        type="button"
        className={styles.decisionInlineClose}
        onClick={onDismiss}
        aria-label={tFor(locale, "one.shell.decision.close")}
      >
        <IconClose size={12} />
      </button>
    </div>
  );
}

function DecisionCard({ confirmation, taskId, locale, disabled, block = "none", compact = false, keysActive = true, onAnswer, onResend, onDismiss, onAlwaysApprove, onClarify, onSnooze }: {
  confirmation: PendingConfirmation;
  taskId: string | null;
  locale: "ko" | "en";
  disabled: boolean;
  keysActive?: boolean;
  block?: AskActionBlock;
  compact?: boolean;
  onAnswer: (confirmation: PendingConfirmation, label: string, shouldStart?: boolean) => void;
  onResend?: (confirmation: PendingConfirmation, text: string) => void;
  onDismiss?: () => void;
  onAlwaysApprove: (confirmation: PendingConfirmation) => void;
  onClarify: (confirmation: PendingConfirmation) => void;
  onSnooze: (confirmation: PendingConfirmation) => void;
}) {
  // The render pass has no synchronous model: warm the judge via the bridge and
  // pass its verdicts. Until/unless a model verdict lands, normalizeOneDecision
  // FAILS CLOSED (highest risk, approval required) — it never keyword-decides.
  const { readers: judgedReaders, modelUnavailable } = useJudgedOneDecision(confirmation);
  const decision: OneDecisionViewV1 = normalizeOneDecision(confirmation, taskId, judgedReaders);
  const riskRank = Number(decision.risk.level.slice(1));
  /*
   * ★여러 개 고르는 질문은 펜스의 구조(multiSelect)만으로 질문 카드다.
   *   예전(f9a1b7038,)에는 V2 의 판정 집합(oneDecisionMultiSelectableIndexes: blockedReason 없음)만
   *   보기로 썼다. 판정이 아직 안 왔거나 모델이 없으면 normalizeOneDecision 이 R4 로 닫혀 모든 보기가 잠기고,
   *   집합이 비어 아래 승인 카드로 떨어졌다 — 다중 선택이면 승인 답(approvalReply)도 null 이라 승인 단추는 죽어
   *   있었다. 보기는 V4 사용자 답(폰)과 같은 규칙으로 고른다: 성격이 거절·수정인 줄만 빼고 위험·잠금은 읽지 않는다.
   *   고른 보기는 그 이름 그대로 사용자의 답으로 갈 뿐 권한을 주지 않는다(commitAnswer reply).
   *   질문 카드냐 승인 카드냐는 shared/one-decision.ts oneDecisionQuestionCardIndexes 한 곳이 정한다
   *   (계약 scripts/test-one-multi-select-question-card.cjs).
   */
  const ownerSelectableIndexes = new Set(oneDecisionOwnerSelectableIndexes(decision));
  const directOptions = decision.options.filter((option) =>
    (confirmation.multiSelect ? ownerSelectableIndexes.has(option.index) : option.enabled)
    && option.disposition !== "reject" && option.disposition !== "modify");
  /*
   * 경고를 띄울 상황인가 — 승인을 막을 상황인가가 아니다.
   *
   * 계약이 더 이상 옵션을 잠그지 않으므로(shared/one-decision.ts) 여기서는 위험 자체를
   * 읽어 배너를 결정한다. 배너는 사용자가 무엇을 승인하는지 알려 주고, 승인 버튼은
   * 그대로 남는다.
   */
  const approvalBlocked = Number(decision.risk.level.slice(1)) >= 2
    && (decision.risk.certainty === "ambiguous" || modelUnavailable);
  const highRiskNotice = approvalBlocked;
  const [multiSelection, setMultiSelection] = useState<number[]>([]);
  const [chosenIndex, setChosenIndex] = useState<number | null>(null);
  useEffect(() => { setMultiSelection([]); setChosenIndex(null); }, [confirmation.sourceMessageId]);
  const selectedMultiLabels = directOptions
    .filter((option) => multiSelection.includes(option.index))
    .map((option) => option.label);

  /*
   * 승인 버튼이 실제로 무엇을 승인하는가.
   *
   * 계약이 옵션을 잠그지 않으므로 여기서는 성격만 보고 고른다(거절·수정 제외).
   */
  const selectableOptions = decision.options.filter((option) =>
    option.disposition !== "reject" && option.disposition !== "modify");
  const approvalReply = confirmation.multiSelect
    ? (selectedMultiLabels.length > 0 ? selectedMultiLabels.join(" · ") : null)
    : selectableOptions.length > 1
      ? (chosenIndex !== null
          ? selectableOptions.find((option) => option.index === chosenIndex)?.label ?? null
          : null)
      : selectableOptions[0]?.label
        ?? decision.action.value
        ?? tFor(locale, "one.shell.decision.approve");
  const approvalSummary = approvalReply ?? tFor(locale, "one.shell.decision.approve");
  const approvalDescription = selectableOptions[0]?.description ?? null;
  const rejectLabel = decision.controls.reject.source === "explicit_option"
    ? decision.controls.reject.reply
    : tFor(locale, "one.shell.decision.reject_default");
  const rejectReply = decision.controls.reject.source === "explicit_option"
    ? decision.controls.reject.reply
    : rejectLabel;
  const rejectOption = decision.options.find((option) => option.disposition === "reject");
  const hasModifyOption = decision.options.some((option) => option.disposition === "modify");
  const candidateSupportingFields: Array<[string, OneDecisionField]> = [
    [tFor(locale, "one.shell.decision.field.cost"), decision.cost],
    [tFor(locale, "one.shell.decision.field.reversibility"), decision.reversibility],
    [tFor(locale, "one.shell.decision.field.deadline"), decision.deadline],
  ];
  if (decision.target.source !== "header" && decision.target.status === "stated") {
    candidateSupportingFields.unshift([tFor(locale, "one.shell.decision.field.target"), decision.target]);
  }
  const supportingFields = candidateSupportingFields.filter(([, field]) => (
    field.status === "stated" && Boolean(field.value)
  ));
  const lightweightChoice = riskRank === 0 && !highRiskNotice && !confirmation.multiSelect;

  if (compact) {
    const compactTitle = confirmation.header?.trim()
      || (riskRank === 0
        ? (locale === "ko" ? "One이 선택을 기다리고 있어요" : "One is waiting for your choice")
        : (locale === "ko" ? "계속 진행할까요?" : "Continue with this action?"));
    const compactSummary = decision.action.value
      || decision.target.value
      || confirmation.question;
    /*
     * 사용자 지시: 묻는 자리는 앱 어디서나 한 모양이다.
     * 예전에는 제목·요약·선택지·승인·항상승인·거절이 한 줄에 가로로 늘어서서
     * 무엇을 고르는지 읽을 수 없었다("승인 칩도 누가 저딴식으로 만드냐").
     * 규격은 docs/DESIGN-ASK-CARD.md, 모양은 AskCard 하나가 정한다.
     */
    /*
     * 고르는 질문과 승인은 같은 주제가 아니다(사용자 지적
     * "넌 동작방식이랑 승인이 같은 주제냐?"). 한 카드에 "패널을 어떻게
     * 나눌까" 세 갈래와 "항상 승인 / 거절" 을 함께 담으면, 무엇을 답하는
     * 자리인지 알 수 없다. 고를 것이 있으면 고르는 것만 묻고, 승인·거절은
     * 고를 것이 없을 때의 답이다.
     */
    /*
     * ★고르는 질문은 아래 동작 줄이 있어야 끝난다.
     *   "추가 항목"처럼 여러 개 고르는 질문에서 보기를 누르면 강조만 토글됐고, 이 카드에는
     *   제출도 건너뛰기도 직접 입력도 없었다 — 답이 화면을 떠날 길이 0개였다. 그리고 새 메시지를
     *   보낸 뒤 "Preparing" 동안에도 카드는 그대로 눌려, 하나만 고르는 질문은 새 요청 옆에서
     *   옛 질문의 답을 확정해 "이전 요청 접수 불명"을 만들었다.
     *   판단은 shared/ask-action-bar.ts 한 곳이 하고(계약 test:one-question-action-bar), 여기는 그린다.
     */
    // A multi-select question is always a question card (fence structure, not a verdict): even one positive
    // choice gets a checkbox and Submit when the other option is rejection, and a question whose every row
    // was typed reject/modify still shows its rows instead of an approve card that can never approve.
    const questionIndexes = new Set(oneDecisionQuestionCardIndexes(decision, {
      multiSelect: Boolean(confirmation.multiSelect),
      lightweightChoice,
    }));
    const questionOptions = decision.options.filter((option) => questionIndexes.has(option.index));
    // A question with choices is THE question card (components/decision/QuestionCardHost.tsx): the same card, keys, answer text, X and Skip as every
    // surface. Main matches this reply to the decision's options by label, so the reply is plain (replyStyle).
    if (questionOptions.length > 0) {
      return (
        <QuestionCardHost
          source="decision"
          portal={false}
          chatId={confirmation.chatId}
          keysActive={keysActive}
          replyStyle="plain"
          block={block}
          questions={[{
            id: confirmation.sourceMessageId,
            question: confirmation.question?.trim() || compactTitle,
            header: compactTitle,
            multiSelect: Boolean(confirmation.multiSelect),
            options: questionOptions.map((option) => ({ label: option.label, ...(option.description ? { description: option.description } : {}) })),
          }]}
          onConfirm={(reply) => onAnswer(confirmation, reply)}
          onResend={(text) => onResend?.(confirmation, text)}
          onDismiss={() => onDismiss?.()}
        />
      );
    }

    // 고를 것이 없을 때만 승인·거절을 묻는다(위 질문 경로와 같은 주제가 아니다).
    return (
      <DecisionApprovalCard
        locale={locale}
        title={compactTitle || compactSummary}
        riskRank={riskRank}
        approveNote={approvalDescription ?? compactSummary}
        approvalReply={approvalReply}
        disabled={disabled}
        rejectLabel={rejectLabel}
        rejectReply={rejectReply}
        // "Always approve" answers this card too, so it is offered only for a yes/no permission. A question whose other option is a real alternative
        // ("편집 준비만 계속") is never answered by a grant (Yotube the grant chose "재인증 진행" for the owner). The chat-wide switch stays in the composer menu.
        alwaysAllowed={isPermissionOnlyConfirmation(confirmation)}
        onAnswer={(reply, shouldStart) => onAnswer(confirmation, reply, shouldStart)}
        onAlways={() => onAlwaysApprove(confirmation)}
        onClose={onDismiss}
      />
    );
  }

  if (lightweightChoice) {
    return (
      <section
        className={styles.decisionCard}
        aria-labelledby={`${confirmation.sourceMessageId}-decision-title`}
        data-risk={decision.risk.level}
        data-variant="choice"
      >
        <div className={styles.decisionHeading}>
          <div>
            <p className={styles.decisionKicker}>{tFor(locale, "one.shell.decision.kicker_choice")}</p>
            <p id={`${confirmation.sourceMessageId}-decision-title`} className={styles.decisionTitle}>
              {decision.action.value || decision.target.value || tFor(locale, "one.shell.decision.direction_q")}
            </p>
          </div>
        </div>
        <div className={styles.decisionOptions}>
          {directOptions.map((option) => (
            <button
              key={`${option.index}:${option.label}`}
              type="button"
              className={styles.decisionPrimaryButton}
              disabled={disabled}
              title={option.description ?? undefined}
              onClick={() => onAnswer(confirmation, option.label)}
            >
              {option.label}
            </button>
          ))}
          {/*
            * ★단추만 없는 완성된 기능이었다 (실측).
            *   `clarifyConfirmation` 은 One 에게 "무엇이 빠졌는지 물어보고 선택지를 다시
            *   정리해 달라"고 실제로 실행을 거는 완성된 경로이고, 라벨
            *   `one.shell.decision.change_scope` 도 두 언어로 이미 있었다. 부모는 그 핸들러를
            *   `onClarify` 로 내려보내고 있었다. **그런데 이 카드가 그 prop 을 한 번도 안
            *   썼다** — 부르는 단추가 없어서 사람은 "왜 이걸 묻는지" 되물을 길이 없었다.
            *   핸들러·라벨·배선이 다 살아 있는데 마지막 칸만 비어 있던 자리다.
            */}
          <button type="button" className={styles.decisionButton} disabled={disabled} onClick={() => onClarify(confirmation)}>
            {tFor(locale, "one.shell.decision.change_scope")}
          </button>
          <button type="button" className={styles.decisionButton} disabled={disabled} onClick={() => onSnooze(confirmation)}>
            {tFor(locale, "one.shell.decision.remind_24h")}
          </button>
        </div>
        <p className={styles.decisionHint}>{tFor(locale, "one.shell.decision.choice_hint")}</p>
      </section>
    );
  }
  return (
    <section className={styles.decisionCard} aria-labelledby={`${confirmation.sourceMessageId}-decision-title`} data-risk={decision.risk.level}>
      <div className={styles.decisionHeading}>
        <div>
          <p className={styles.decisionKicker}>{tFor(locale, "one.shell.decision.kicker_decision")}</p>
          <p id={`${confirmation.sourceMessageId}-decision-title`} className={styles.decisionTitle}>{decision.target.source === "header" && decision.target.value ? decision.target.value : tFor(locale, "one.shell.decision.review_next_action")}</p>
        </div>
      </div>

      {decision.action.value && (
        <section className={styles.decisionContext} aria-labelledby={`${confirmation.sourceMessageId}-decision-context`}>
          <p id={`${confirmation.sourceMessageId}-decision-context`} className={styles.decisionSectionLabel}>
            {tFor(locale, "one.shell.decision.current_situation")}
          </p>
          <p>{decision.action.value}</p>
        </section>
      )}

      {supportingFields.length > 0 && (
        <dl className={styles.decisionMetadata}>
          {supportingFields.map(([label, field]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{decisionFieldValue(field, locale)}</dd>
            </div>
          ))}
        </dl>
      )}

      {highRiskNotice && (
        <div className={styles.decisionGuard} role="status">
          <strong>{tFor(locale, modelUnavailable
            ? "one.shell.decision.model_review_pending"
            : "one.shell.decision.approval_unavailable")}</strong>
          <span>{tFor(locale, modelUnavailable
            ? "one.shell.decision.model_review_pending_body"
            : "one.shell.decision.approval_unavailable_body")}</span>
          {selectableOptions.length > 0 && <small>{tFor(locale, "one.shell.decision.choices_requiring_review")}: {selectableOptions.map((option) => option.label).join(" · ")}</small>}
        </div>
      )}

      {/*
        고를 것이 실제로 여럿일 때만 선택 칩을 둔다.
        아래 액션은 언제나 승인·항상 승인·거절 셋뿐이고, 칩은 "무엇을" 승인할지만 고른다.
      */}
      {selectableOptions.length > 1 && (
        <div className={styles.decisionMultiOptions} role="group" aria-label={tFor(locale, "one.shell.decision.multi_select")}>
          {selectableOptions.map((option) => {
            const selected = confirmation.multiSelect
              ? multiSelection.includes(option.index)
              : chosenIndex === option.index;
            return (
              <button
                key={`${option.index}:${option.label}`}
                type="button"
                className={styles.decisionMultiOption}
                aria-pressed={selected}
                disabled={disabled}
                title={option.description ?? undefined}
                onClick={() => {
                  if (confirmation.multiSelect) {
                    setMultiSelection((current) => selected
                      ? current.filter((index) => index !== option.index)
                      : [...current, option.index]);
                  } else {
                    setChosenIndex(option.index);
                  }
                }}
              >
                <span aria-hidden="true">{selected ? <IconCheck size={12} /> : null}</span>{option.label}
              </button>
            );
          })}
        </div>
      )}
      {confirmation.multiSelect && (
        <button type="button" className={styles.decisionButton} disabled={disabled} onClick={() => onSnooze(confirmation)}>
          {tFor(locale, "one.shell.decision.remind_24h")}
        </button>
      )}

      <div className={styles.decisionActionGroup}>
        <p className={styles.decisionSectionLabel}>{tFor(locale, "one.shell.decision.choose_action")}</p>
        {/*
          ★버튼은 셋뿐이다 — 승인 · 항상 승인 · 거절 (오너 지시 2026-08-19).

          이전에는 위험도가 높고 판정이 모호하면 승인 버튼이 통째로 사라지고 거절·되묻기·
          미루기만 남았다. 즉 사용자가 하려던 일을 **승인할 방법이 화면에 없었다**(실측:
          X 게시 승인 요청에서 Reject / Ask what is missing / Remind me in 24 hours 세 개만
          렌더됨). 위험을 알리는 방법은 승인 경로를 지우는 것이 아니라 무엇을 승인하는지
          똑똑히 보여주는 것이다 — 경고는 위 가드 배너가 계속 말한다.
        */}
        <div className={styles.decisionOptions}>
          <button
            type="button"
            className={styles.decisionPrimaryButton}
            disabled={disabled || approvalReply === null}
            onClick={() => approvalReply !== null && onAnswer(confirmation, approvalReply)}
          >
            <span>{confirmation.multiSelect
              ? tFor(locale, "one.shell.decision.confirm_selection_and_run")
              : riskRank >= 2
                ? tFor(locale, "one.shell.decision.approve_and_run", { action: approvalSummary })
                : tFor(locale, "one.shell.decision.approve")}</span>
            {selectableOptions.length <= 1 && approvalDescription && <small>{approvalDescription}</small>}
          </button>
        </div>
        <div className={styles.decisionSecondaryActions}>
          {!confirmation.multiSelect && (
            <button type="button" className={styles.decisionButton} disabled={disabled} onClick={() => onSnooze(confirmation)}>
              {tFor(locale, "one.shell.decision.remind_24h")}
            </button>
          )}
          {isPermissionOnlyConfirmation(confirmation) && (
          <button
            type="button"
            className={styles.decisionButton}
            disabled={disabled || approvalReply === null}
            title={tFor(locale, "one.shell.decision.always_approve_hint")}
            onClick={() => {
              if (approvalReply === null) return;
              onAlwaysApprove(confirmation);
              onAnswer(confirmation, approvalReply);
            }}
          >
            <span>{tFor(locale, "one.shell.decision.always_approve")}</span>
            <small>{tFor(locale, "one.shell.decision.always_approve_hint")}</small>
          </button>
          )}
          <button type="button" className={styles.decisionRejectButton} disabled={disabled} onClick={() => onAnswer(confirmation, rejectReply, false)}>
            <span>{rejectLabel}</span>
            {rejectOption?.description && <small>{rejectOption.description}</small>}
          </button>
        </div>
      </div>

      <details className={styles.decisionEvidence}>
        <summary>{tFor(locale, "one.shell.decision.evidence_summary")}</summary>
        <p>{tFor(locale, "one.shell.decision.evidence", { time: formatTimestamp(decision.createdAt, locale) })}</p>
      </details>
      <p className={styles.decisionHint}>{decisionRejectCopy(locale)}</p>
    </section>
  );
}

function ResolvedDecisionReceipt({ receipt, locale }: { receipt: CommittedQuestionAnswer; locale: "ko" | "en" }) {
  return (
    <details className={styles.resolvedDecision}>
      <summary>
        <span className={styles.resolvedDecisionSummary}>
          <span className={styles.resolvedDecisionCheck} aria-hidden="true"><IconCheck size={12} /></span>
          <span>
            <strong>{receipt.reply}</strong>
            <small>{tFor(locale, "one.shell.receipt.selected")}</small>
          </span>
        </span>
        <time dateTime={receipt.ts}>{formatTimestamp(receipt.ts, locale)}</time>
      </summary>
      <div>
        <p>{tFor(locale, "one.shell.receipt.change_mind")}</p>
        <small>{tFor(locale, "one.shell.receipt.selected_at", { time: formatTimestamp(receipt.ts, locale) })}</small>
      </div>
    </details>
  );
}

/**
 * 작성창의 Enter 처리 — **한글 조합 확정과 전송을 가르는 자리.**
 *
 * ★실사용 실측: One 에서 한글을 치고 Enter 를 누르면 전송이 아니라
 *   **줄바꿈이 들어갔다.** "다시" 를 치면 "다\n시" 가 된다. 사용자는 문장을 못 쓴다.
 *
 * 원인은 브라우저마다 다른 이벤트 순서다. 크로미움은 조합 확정 Enter 에서
 * `compositionend` 를 **keydown 보다 먼저** 쏜다 — 그래서 그 keydown 은
 * `isComposing === false` 로 온다. 그걸 잡으려고 `onCompositionEnd` 에서
 * `setTimeout(…, 0)` 으로 ref 를 잠깐 더 켜 두는데(위 composerComposingRef),
 * 옛 코드는 그 ref 가 켜져 있으면 **아무것도 안 하고 return** 했다.
 * 전송은 막혔지만 `preventDefault` 를 안 했으니 textarea 의 기본 동작
 * (줄바꿈 삽입)이 그대로 일어난다. 막은 것이 아니라 다른 일이 일어나게 둔 것이다.
 *
 * 규칙:
 *  - IME 가 아직 그 키를 쥐고 있으면(`isComposing`/229) 손대지 않는다. 그 Enter 는
 *    조합을 확정하는 데 쓰이고 브라우저가 줄바꿈을 넣지 않는다.
 *  - 조합이 방금 끝난 Enter(우리 ref 만 켜져 있는 상태)는 **전송도 줄바꿈도 아니다.**
 *    삼키되 반드시 기본 동작을 막는다 — 이 한 줄이 빠져 있었다.
 *  - 그 외 Enter 는 전송, Shift+Enter 는 평소대로 줄바꿈.
 */
function handleComposerKey(
  event: ReactKeyboardEvent<HTMLTextAreaElement>,
  action: () => void,
  composing = false,
) {
  // IME 가 아직 쥐고 있는 키는 건드리지 않는다(사파리/윈도우 경로).
  if (event.nativeEvent.isComposing || event.keyCode === 229) return;
  if (event.key !== "Enter" || event.shiftKey) return;
  if (composing) {
    // 크로미움 경로: 조합은 이미 끝났고 이 Enter 는 확정용이다.
    // 막지 않으면 줄바꿈이 들어간다.
    event.preventDefault();
    return;
  }
  event.preventDefault();
  action();
}
