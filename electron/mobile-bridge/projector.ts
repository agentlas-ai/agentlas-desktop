import { projectMobileCanonicalQuestionDecisions } from "./canonical-question";
import { agentUsability, usabilityEnforced } from "../agents/usability";
import { isMobileBridgeOneDecisionDto } from "../../shared/mobile-question-decision";
import { decodeMemoryRoomCard, memoryRoomPlainLine } from "../../shared/memory-room-card";
import { currentUiLocale as memoryRoomLocale } from "../ui-locale";
import { Buffer } from "node:buffer";
import { HANDOFF_CARD_MARKER, closedHandoffCard, decodeHandoffCard, encodeHandoffCard, handoffPlainLine } from "../../shared/plural-handoff-card";
import { RECEIPT_CARD_CAPABILITY, RECEIPT_CARD_MARKER, decodeReceiptCard, receiptForPhone } from "../../shared/receipt-card";
import { receiptLiveOf } from "../harness/receipt-live";
import { seatEventText } from "../../shared/one-seat-events";
import { currentUiLocale } from "../ui-locale";
import { listUiInstances } from "../harness/ui-instances";
import { fitInlineUiTranscriptText } from "../../shared/inline-ui-transcript";
import { MOBILE_SNAPSHOT_VISUAL_BYTES, mergeMobileInlineUiTranscript } from "./finance-ui-transcript";
import { withoutArchivedAgents } from "../archive/auto-archive";
import { isHousekeepingHostNotice, normalizeChatHostNotice } from "../../shared/chat-host-notice";
import { listClosedQuestionCards } from "../chat/closed-question-cards";
import { chatBelongsToOne } from "../../shared/chat-surface";
import { oneDispatchRoomUpdatedAt } from "../one/dispatch-presentation";
import { projectOneDecisionOwnerAnswerV4 } from "./one-decision-owner-answer";
import path from "node:path";

import { listInstalledAgents } from "../mcp/registry";
import { readCloudAgentRestoreMarker } from "../cloud-agents/restore";
import { automationRunPresentation } from "../../shared/automation-run-presentation";
import { listMyAgentsCached } from "../marketplace";
import { isUserFacingProjectAgent } from "../../shared/project-agent-pool";
import { detectRuntimes } from "../runtime/detect";
import { modelDisplayName } from "../runtime/model-catalog";
import { cliModelChoices, cliModels, runtimeUsesEngineModelSetting } from "../../shared/models";
import {
  getAutomationLiveRunId,
  getAutomationLiveRunState,
  listAutomations,
  listRunHistory,
} from "../store/automations";
import {
  getChat,
  getChatWorkingFolder,
  listChatMessages,
  answerStartIn,
  storedAnswerStarts,
  isPersonalSupervisorConversation,
  listRecentChats,
  listRecentOneChats,
} from "../store/chats";
import { listRecentFinanceChats } from "../finance/work-project";
import { chatMessageFileCopyIds, listChatFileSnapshot } from "../store/chat-message-attachments";
import {
  ensureCanonicalTaskForChat,
  findCanonicalTaskForChat,
  getCanonicalTask,
  listPairingVerificationTasks,
} from "../store/tasks";
import { getFirm, listFirms } from "../store/firms";
import { listProjects } from "../store/projects";
import { invocationPromptRunIdsForMessages, isOneInvocationChat } from "../store/run-events";
import { listPendingConfirmations } from "../confirm";
import { listEnvKeys } from "../secrets/vault";
import { listInstalledAgentHubBindings } from "../ontology/hub-bindings";
import { getUsageSnapshot, lastUsageSnapshot } from "../usage";
import { getOneBriefingSnapshot } from "../one/briefing";
import { getOneMemoryMap } from "../one/memory-map";
import { getOneProfile } from "../store/one-profile";
import {
  getProjectKnowledgeSourcesAsync,
  getProjectTimelineSnapshot,
} from "../memory/project-timeline";
import {
  PROJECT_SITEMAP_MAX_BYTES,
  readActivatedProjectMemoryJson,
  readActivatedProjectMemoryJsonAsync,
} from "../memory/safe-project-read";
import { SITEMAP_FILE } from "../architecture/manifest";
import { createOneTaskProjectionRuntime } from "../one/task-projection";
import type {
  Automation,
  CanonicalTask,
  Chat,
  ChatHistoryEntry,
  PendingConfirmation,
  RuntimeStatus,
  RuntimeRolePoolState,
  RuntimeSelection,
  UsageSnapshot,
  RuntimeRole,
} from "../../shared/types";
import {
  ONE_BRIEFING_ACTION_SOURCE,
  ONE_BRIEFING_CADENCES,
  ONE_BRIEFING_CONTRACT_VERSION,
  ONE_BRIEFING_REASON_SOURCE,
  isOneProactiveBriefing,
  type OneBriefingSnapshot,
} from "../../shared/one-briefing";
import {
  projectOneProfileForDevice,
  type OneProfile,
} from "../../shared/one-profile";
import {
  ONE_DECISION_MULTI_SELECTION_CONTRACT_VERSION,
  ONE_DECISION_OTHER_ANSWER_CONTRACT_VERSION,
  isPendingConfirmationSnoozed,
  normalizeOneDecision,
  oneDecisionJudgmentTexts,
  oneDecisionMultiSelectableIndexes,
  oneDecisionOtherAnswerAllowed,
} from "../../shared/one-decision";
import {
  deferPrejudgeOneDecisions,
  oneDecisionJudgedReadersFor,
} from "../one/judged-decision";
import {
  isOneValueClosureState,
} from "../../shared/one-value-closure";
import {
  isOneImprovementProofState,
  type OneImprovementProofState,
} from "../../shared/one-improvement-proof";
import { isOneExperienceReuseState } from "../../shared/one-experience-reuse";
import { getOneValueClosureState } from "../one/value-closure";
import { getOneImprovementProofState } from "../one/improvement-proof";
import { reconcileOneImprovementProofs } from "../one/improvement-proof-producer";
import {
  describeCronExpression,
  describeSchedule,
  humanizeScheduleLabel,
} from "../../shared/schedule-describe";
import { getOneExperienceReuseState } from "../one/experience-reuse";
import { projectOneMobileEcosystemSuggestions } from "../one/mobile-suggestions";
import type { AgentlasOneTaskProjectionV1 } from "../../shared/one-task-projection";
import type { OneMobileEcosystemSuggestionV1 } from "../../shared/one-mobile-suggestion";

import type { MobileBridgeHostIdentity } from "./pairing";

import {
  MOBILE_BRIDGE_PROTOCOL_VERSION,
  type MobileBridgeAgentDto,
  type MobileBridgeAutomationDto,
  type MobileBridgeBrowserApprovalDto,
  type MobileBridgeToolApprovalDto,
  type MobileBridgeUserInputDto,
  type MobileBridgeChatDto,
  type MobileBridgeChatFileDto,
  type MobileBridgeChatImageDto,
  type MobileBridgeChatMessageDto,
  type MobileBridgeFirmDto,
  type MobileBridgeHostDto,
  type MobileBridgePendingConfirmationDto,
  type MobileBridgeOneBriefingDto,
  type MobileBridgeOneDecisionDto,
  type MobileBridgeOneDecisionMultiSelectionV2Dto,
  type MobileBridgeOneDecisionAnswerV3Dto,
  type MobileBridgeOneDecisionOwnerAnswerV4Dto,
  type MobileBridgeOneImprovementMetricDto,
  type MobileBridgeOneImprovementProofDto,
  type MobileBridgeOneExperienceReuseDto,
  type MobileBridgeOneValueClosureDto,
  type MobileBridgeOneProfileDto,
  type MobileBridgeProjectDto,
  type MobileBridgeModelOptionDto,
  type MobileBridgeRuntimeDto,
  type MobileBridgeRuntimeRoleMemberDto,
  type MobileBridgeRuntimeRolePoolDto,
  type MobileBridgeRuntimeRolePoolPickDto,
  type MobileBridgeRuntimeSelectionDto,
  type MobileBridgeSnapshot,
  type MobileBridgeUsageProviderDto,
  isMobileBridgeOneImprovementProofDto,
  isMobileBridgeOneExperienceReuseDto,
  isMobileBridgeOneValueClosureDto,
} from "../../shared/mobile-bridge";
import {
  MOBILE_BRIDGE_DISPLAY_TEXT_BYTES,
  MOBILE_BRIDGE_SAFE_PAYLOAD_BYTES,
  MOBILE_BRIDGE_TRANSCRIPT_TEXT_BYTES,
  mobileBridgeDecisionTextCurrent,
  mobileBridgeJsonBytes,
  sanitizeMobileBridgeText,
  stripMobileBridgeControlFences,
} from "./sanitize";
import { chatFileSourceText, cutChatFileText, rewriteChatFilePaths } from "./chat-file-links";
import { agentDisplayName } from "../../shared/agent-display-name";
import { phoneSignInOffered } from "../runtime/phone-sign-in";
import { MOBILE_HELD_MESSAGES_CAPABILITY, MOBILE_QUEUED_MESSAGES_CAPABILITY } from "../../shared/mobile-queued-messages";
import { MOBILE_PROJECT_EDIT_CAPABILITY } from "../../shared/mobile-project-edit";
import { MOBILE_AUTOMATION_DESCRIBE_CAPABILITY } from "../../shared/mobile-automation-describe";
import { MOBILE_AUTOMATION_EDIT_CAPABILITY } from "../../shared/mobile-automation-edit";
import { MOBILE_TURN_FILES_CAPABILITY } from "../../shared/mobile-turn-files";
import { MOBILE_TEAM_TARGETS_CAPABILITY } from "../../shared/mobile-team-targets";
import { MOBILE_COMPOSER_MENTIONS_CAPABILITY } from "../../shared/mobile-composer-mentions";
import { MOBILE_COMPOSING_CAPABILITY } from "../../shared/mobile-composing";
import { MOBILE_ALWAYS_APPROVAL_CAPABILITY } from "../../shared/mobile-always-approval";
import { isChatAlwaysApproved, listAlwaysApprovedChatIds } from "../store/capability-grants";
import { agentFace, agentFaceSeedName } from "../../shared/agent-face";
import { faceField, nameEnField, projectAgentFaces, projectAgentNamePairs, type NamePair } from "./agent-faces";

const INITIAL_PROJECTION_BUDGET_MS = 2_500;
/** With the last read at hand nothing new waits for the next one (a card did, up to 2.5 s): it follows as a late projection. */
const KNOWN_USAGE_BUDGET_MS = 100;
const CHAT_ATTACHMENT_ID_PATTERN = "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}";
const CHAT_ATTACHMENT_URL_RE = new RegExp(
  `^agentlas://chat-attachment/(${CHAT_ATTACHMENT_ID_PATTERN})$`,
  "iu",
);
const CHAT_ATTACHMENT_MARKDOWN_RE = new RegExp(
  `!\\[[^\\]\\n]*\\]\\(\\s*agentlas://chat-attachment/(${CHAT_ATTACHMENT_ID_PATTERN})(?:\\s+"[^"\\n]*")?\\s*\\)`,
  "giu",
);
const MOBILE_PROJECTED_CHAT_FILES_PER_MESSAGE = 512;
const CHAT_FILE_GROUP_MARKER_RE = /<!--\s*agentlas-chat-files:v1:([0-9a-f-]{36})\s*-->/giu;
const CHAT_FILE_SHA256_RE = /^[0-9a-f]{64}$/iu;
const CHAT_FILE_NAME_RE = /^(?!\.{1,2}$)[^/\\\u0000-\u001f\u007f]{1,180}$/u;
const CHAT_FILE_MEDIA_TYPE_RE = /^[^\u0000-\u001f\u007f]{1,160}$/u;

function mobileBridgeChatImages(urls: readonly string[] | undefined): MobileBridgeChatImageDto[] {
  if (!urls?.length) return [];
  const seen = new Set<string>();
  const images: MobileBridgeChatImageDto[] = [];
  for (const url of urls) {
    const attachmentId = CHAT_ATTACHMENT_URL_RE.exec(url.trim())?.[1]?.toLowerCase();
    if (!attachmentId || seen.has(attachmentId)) continue;
    seen.add(attachmentId);
    // Exactly { attachmentId }: phones up to Mobile 1.1.46 (build 109) drop an image DTO with any other key
    // (exact-key check, relaxed in mobile ada1d0f). Measured: that build's real decoder passes 11/12 against
    // Desktop HEAD and fails only an extra image key. Keep the shape until those builds are below the support floor.
    images.push({ attachmentId });
    if (images.length >= 8) break;
  }
  return images;
}

function stripProjectedChatAttachmentMarkdown(text: string, images: readonly MobileBridgeChatImageDto[]): string {
  if (!images.length || !text.includes("agentlas://chat-attachment/")) return text;
  const allowed = new Set(images.map((image) => image.attachmentId));
  return text.replace(CHAT_ATTACHMENT_MARKDOWN_RE, (whole, rawId: string) => (
    allowed.has(rawId.toLowerCase()) ? "" : whole
  )).replace(/\n{3,}/gu, "\n\n").trim();
}

function stripProjectedChatFileMarkers(text: string): string {
  if (!text.includes("agentlas-chat-files:v1:")) return text;
  return text.replace(CHAT_FILE_GROUP_MARKER_RE, "").replace(/\n{3,}/gu, "\n\n").trim();
}

function mobileBridgeChatFiles(
  chatId: string | undefined,
  role: ChatHistoryEntry["role"],
  text: string,
): MobileBridgeChatFileDto[] {
  if (!chatId || role !== "user") return [];
  const groupIds = new Set<string>();
  for (const match of text.matchAll(CHAT_FILE_GROUP_MARKER_RE)) {
    const groupId = match[1]?.toLowerCase();
    if (groupId) groupIds.add(groupId);
    if (groupIds.size >= 4) break;
  }
  if (groupIds.size === 0) return [];
  const files: MobileBridgeChatFileDto[] = [];
  for (const groupId of groupIds) {
    for (const file of listChatFileSnapshot({ chatId, groupId })) {
      if (
        !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(file.id)
        || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(file.groupId)
        || !CHAT_FILE_NAME_RE.test(file.name)
        || !CHAT_FILE_MEDIA_TYPE_RE.test(file.mediaType)
        || !Number.isSafeInteger(file.size)
        || file.size < 0
        || !CHAT_FILE_SHA256_RE.test(file.sha256)
        || (file.kind !== "file" && file.kind !== "directory")
      ) continue;
      const entryCount = file.kind === "directory" ? (file.manifest?.length ?? 0) : undefined;
      if (entryCount !== undefined && (!Number.isSafeInteger(entryCount) || entryCount < 0 || entryCount > 512)) continue;
      files.push({
        attachmentId: file.id,
        groupId: file.groupId,
        name: file.name,
        mediaType: file.mediaType,
        size: file.size,
        sha256: file.sha256,
        kind: file.kind,
        ...(entryCount !== undefined ? { entryCount } : {}),
      });
      // chat-attachments-v2: a message may carry any number of files. The bound keeps one message's projection small
      // (≈250 bytes a file); older phones read their first 8 themselves and skip a file over 96 MB on their own.
      if (files.length >= MOBILE_PROJECTED_CHAT_FILES_PER_MESSAGE) return files;
    }
  }
  return files;
}

/*
 * A source that missed the 2.5 s budget is projected with its empty fallback so bridge.ready is never held (a slow Mac, a swapping
 * disk, a slow account server). That left the phone on "no runtimes / no cloud agents" until some unrelated event rebuilt the
 * snapshot ("initial runtime projection deferred", then a phone that stayed half-connected). When the late source finally
 * answers, its result is already in the source's own cache, so one coalesced snapshot rebuild is all the phone needs: listeners
 * (the bridge authority) ask for it here. At most once per label per LATE_REPROJECTION_MIN_GAP_MS, so a source that is always
 * slow cannot turn this into a rebuild loop; nothing is stored, nothing waits.
 */
const LATE_REPROJECTION_MIN_GAP_MS = 15_000;
const lateProjectionListeners = new Set<(label: string) => void>();
const lateProjectionNotifiedAt = new Map<string, number>();

export function onInitialProjectionLateSettled(listener: (label: string) => void): () => void {
  lateProjectionListeners.add(listener);
  return () => { lateProjectionListeners.delete(listener); };
}

function notifyLateProjection(label: string): void {
  if (lateProjectionListeners.size === 0) return;
  const now = Date.now();
  const last = lateProjectionNotifiedAt.get(label);
  if (last !== undefined && now - last < LATE_REPROJECTION_MIN_GAP_MS) return;
  lateProjectionNotifiedAt.set(label, now);
  for (const listener of [...lateProjectionListeners]) {
    try { listener(label); } catch { /* an observer never changes the projection */ }
  }
}

/** Exported for the private gate scripts/test-mobile-bridge-late-projection.cjs only. */
export async function settleInitialProjectionWithin<T>(
  label: string,
  promise: Promise<T>,
  fallback: T,
  budgetMs = INITIAL_PROJECTION_BUDGET_MS,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  let timedOut = false;
  try {
    return await Promise.race([
      promise.catch(() => fallback),
      new Promise<T>((resolve) => {
        timer = setTimeout(() => {
          timedOut = true;
          resolve(fallback);
        }, budgetMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    if (timedOut) {
      console.warn(`[mobile-bridge] initial ${label} projection deferred`);
      // Only an answer counts: a source that failed has nothing new to show.
      void promise.then(() => notifyLateProjection(label), () => undefined);
    }
  }
}

export interface MobileBridgeProjectionOptions {
  /** DESKTOP_MOBILE_BRIDGE: Loaded from userData/mobile-bridge/identity.json. */
  hostIdentity: MobileBridgeHostIdentity;
  displayName: string;
  appVersion: string;
  activeChatIds?: readonly string[];
  /** loadMobileBridgeSlowFields, already waited for by a caller whose other fields say what is going on now. */
  slowFields?: Awaited<ReturnType<typeof loadMobileBridgeSlowFields>>;
  /** Live metadata only; durable chat pins remain unchanged. */
  activeRuntimeSelections?: Readonly<Record<string, RuntimeSelection | null>>;
  includeMessagesForChatIds?: readonly string[];
  maxMessagesPerChat?: number;
  pendingBrowserApprovals?: readonly MobileBridgeBrowserApprovalDto[];
  /** 실행 전에 사람을 기다리는 런타임 도구 승인(live 만). 없으면 빈 배열로 내려 낡은 카드를 지운다. */
  pendingToolApprovals?: readonly MobileBridgeToolApprovalDto[];
  /** Cards that closed unanswered in the last two minutes (tool-approval.ts listRecentlyExpiredToolApprovalIds); the key is left out when empty. */
  expiredToolApprovalIds?: readonly string[];
  /** Chat-bound synchronous runtime questions. */
  pendingUserInputs?: readonly MobileBridgeUserInputDto[];
  /** Explicit client refreshes bypass the shared usage cache, subject to the provider cooldown. */
  forceUsageRefresh?: boolean;
  now?: Date;
}

function displayText(value: string, maxBytes = MOBILE_BRIDGE_DISPLAY_TEXT_BYTES): string {
  return sanitizeMobileBridgeText(value, maxBytes);
}

function optionalDisplayText(
  value: string | null | undefined,
  maxBytes = MOBILE_BRIDGE_DISPLAY_TEXT_BYTES,
): string | null {
  return typeof value === "string" ? displayText(value, maxBytes) : null;
}

const MOBILE_BRIDGE_ONE_DECISION_LIMIT = 20;
const MOBILE_BRIDGE_ONE_DECISION_BYTES = 128 * 1024;
const MOBILE_BRIDGE_ONE_DECISION_MULTI_SELECTION_BYTES = 32 * 1024;
const MOBILE_BRIDGE_ONE_DECISION_ANSWER_V3_BYTES = 32 * 1024;
const MOBILE_BRIDGE_ONE_DECISION_OWNER_ANSWER_V4_BYTES = 32 * 1024;
const MOBILE_BRIDGE_ONE_VALUE_CLOSURE_LIMIT = 20;
const MOBILE_BRIDGE_ONE_VALUE_CLOSURE_BYTES = 128 * 1024;
const MOBILE_BRIDGE_ONE_IMPROVEMENT_PROOF_LIMIT = 20;
const MOBILE_BRIDGE_ONE_IMPROVEMENT_PROOF_BYTES = 128 * 1024;
const MOBILE_BRIDGE_ONE_EXPERIENCE_REUSE_LIMIT = 20;
const MOBILE_BRIDGE_ONE_EXPERIENCE_REUSE_BYTES = 64 * 1024;

/**
 * Validate the complete host/Task/View binding, not only the nested Decision.
 * This stays exported so the wire-contract test can prove that additive fields
 * do not silently become executable authority.
 */
export { isMobileBridgeOneDecisionDto } from "../../shared/mobile-question-decision";

function deviceSafeOneDecision(value: MobileBridgeOneDecisionDto): boolean {
  const stack: unknown[] = [value];
  while (stack.length > 0) {
    const current = stack.pop();
    if (typeof current === "string") {
      // Rewriting a field would no longer be the exact Main Decision. Omit the
      // entire row instead of sending a sanitized-but-semantically-different approval.
      if (!mobileBridgeDecisionTextCurrent(current)) return false;
      continue;
    }
    if (Array.isArray(current)) {
      stack.push(...current);
      continue;
    }
    if (current && typeof current === "object") stack.push(...Object.values(current));
  }
  return true;
}

/**
 * Project the explicit-user-approved subset only. A second sanitizer is kept
 * at the bridge boundary even though the profile projection already rejects
 * paths and secrets. Approved principle text that changes at this boundary is
 * omitted rather than rewritten into a different approved instruction.
 */
export function projectMobileBridgeOneProfile(profile: OneProfile): MobileBridgeOneProfileDto {
  const source = projectOneProfileForDevice(profile);
  let additionallyOmitted = 0;
  const operatingPrinciples = source.operatingPrinciples.flatMap((principle) => {
    const content = displayText(principle.content, 2 * 1024);
    if (content !== principle.content) {
      additionallyOmitted += 1;
      return [];
    }
    return [{
      id: principle.id,
      content,
      scope: principle.scope,
      approvalSource: principle.approvalSource,
      approvedAt: principle.approvedAt,
      updatedAt: principle.updatedAt,
    }];
  });
  return {
    contractVersion: source.contractVersion,
    oneId: source.oneId,
    version: source.version,
    displayName: displayText(source.displayName, 512),
    role: displayText(source.role, 512),
    ...(profile.avatarIcon && /^(?:character:[a-z0-9][a-z0-9-]{0,60}|one-avatar:self)$/.test(profile.avatarIcon)
      ? { avatarIcon: profile.avatarIcon } : {}),
    preferredLocale: source.preferredLocale,
    timeZone: source.timeZone === null ? null : displayText(source.timeZone, 512),
    updatedAt: source.updatedAt,
    operatingPrinciples,
    omittedOperatingPrincipleCount:
      source.omittedOperatingPrincipleCount + additionallyOmitted,
  };
}

/**
 * Mobile receives Main's already-selected candidate, not detector inputs. The
 * projection deliberately omits discovery prose, impact prose, raw evidence,
 * scheduler errors, and every channel except the implemented in-app surface.
 */
export function projectMobileBridgeOneBriefing(
  source: OneBriefingSnapshot,
): MobileBridgeOneBriefingDto {
  const candidate = source.candidate;
  if (
    source.contractVersion !== ONE_BRIEFING_CONTRACT_VERSION ||
    !Number.isFinite(Date.parse(source.evaluatedAt)) ||
    !Number.isFinite(Date.parse(source.preferences.updatedAt)) ||
    !ONE_BRIEFING_CADENCES.includes(source.preferences.cadence) ||
    typeof source.preferences.quietHours.enabled !== "boolean" ||
    !Number.isInteger(source.preferences.quietHours.startHour) ||
    !Number.isInteger(source.preferences.quietHours.endHour) ||
    source.preferences.quietHours.startHour < 0 ||
    source.preferences.quietHours.startHour > 23 ||
    source.preferences.quietHours.endHour < 0 ||
    source.preferences.quietHours.endHour > 23 ||
    (candidate !== null && (
      !isOneProactiveBriefing(candidate) ||
      candidate.source.refId !== candidate.preparedAction.targetId ||
      ONE_BRIEFING_ACTION_SOURCE[candidate.preparedAction.kind] !== candidate.source.kind ||
      ONE_BRIEFING_REASON_SOURCE[candidate.reasonCode] !== candidate.source.kind
    ))
  ) {
    throw new TypeError("Invalid One Briefing snapshot");
  }
  return {
    contractVersion: source.contractVersion,
    evaluatedAt: source.evaluatedAt,
    preferences: {
      cadence: source.preferences.cadence,
      channels: ["in_app"],
      quietHours: {
        enabled: source.preferences.quietHours.enabled,
        startHour: source.preferences.quietHours.startHour,
        endHour: source.preferences.quietHours.endHour,
      },
      updatedAt: source.preferences.updatedAt,
    },
    candidate: candidate === null ? null : {
      contractVersion: candidate.contractVersion,
      candidateId: candidate.candidateId,
      kind: candidate.kind,
      reasonCode: candidate.reasonCode,
      severity: candidate.severity,
      source: {
        kind: candidate.source.kind,
        refId: candidate.source.refId,
        label: displayText(candidate.source.label, 512),
      },
      detectedAt: candidate.detectedAt,
      expiresAt: candidate.expiresAt,
      confidence: candidate.confidence.level,
      preparedAction: {
        kind: candidate.preparedAction.kind,
        targetId: candidate.preparedAction.targetId,
        label: displayText(candidate.preparedAction.label, 512),
        executionStarted: false,
      },
    },
  };
}

function workingFolderName(chatId: string): string | null {
  const folder = getChatWorkingFolder(chatId);
  if (!folder) return null;
  const parts = folder.split(/[\\/]+/).filter(Boolean);
  const name = parts.at(-1);
  return name ? displayText(name, 512) : null;
}

function platform(): MobileBridgeHostDto["platform"] {
  if (process.platform === "darwin") return "macos";
  if (process.platform === "win32") return "windows";
  return "linux";
}

function hostDto(options: MobileBridgeProjectionOptions): MobileBridgeHostDto {
  return {
    id: options.hostIdentity.hostId,
    displayName: displayText(options.displayName, 512),
    platform: platform(),
    appVersion: options.appVersion,
    protocolVersion: MOBILE_BRIDGE_PROTOCOL_VERSION,
    online: true,
    capabilities: [
      "agents",
      "firms",
      "projects",
      "chats",
      "chat-stream",
      "steering",
      MOBILE_QUEUED_MESSAGES_CAPABILITY,
      MOBILE_HELD_MESSAGES_CAPABILITY,
      MOBILE_ALWAYS_APPROVAL_CAPABILITY,
      MOBILE_COMPOSER_MENTIONS_CAPABILITY,
      MOBILE_COMPOSING_CAPABILITY,
      MOBILE_TEAM_TARGETS_CAPABILITY,
      MOBILE_TURN_FILES_CAPABILITY,
      MOBILE_AUTOMATION_EDIT_CAPABILITY,
      MOBILE_AUTOMATION_DESCRIBE_CAPABILITY,
      MOBILE_PROJECT_EDIT_CAPABILITY,
      "composer-modes",
      "attachments",
      // media-carousel unlimited chunked attachments + file previews, phone files for remote Builds, Build mode.
      // The optional request keys these unlock are listed in shared/mobile-bridge-media.ts.
      "chat-attachments-v2",
      "remote-build-attachments-v1",
      "remote-build-options-v1",
      "chat-runtime-selection",
      "hub-borrow",
      "route-preview",
      "confirmations",
      "one-invocation-v1",
      "one-decisions-v1",
      "canonical-question-decisions-v1",
      "one-decision-multi-select-v2",
      "one-decision-answers-v3",
      "one-decision-owner-answers-v4",
      "one-decision-review-retry-v1",
      "one-decision-clarify-v1",
      "one-decision-clarify-answer-v1",
      "one-value-closures-v1",
      "one-experience-reuse-v1",
      "one-improvement-proofs-v1",
      "one-memory-map-v1",
      "one-ecosystem-suggestions-v1",
      "browser-approvals",
      "automations",
      "usage",
      // v1 cloud-actions extension: registered upload preview/save,
      // server-side cloud delete, and remote Hephaestus builds.
      "cloud-agent-actions",
      // v1 hub-publish extension: public Hub publish of the user's own
      // registered agents. The old price method is refusal-only for old clients.
      "hub-publish-v1",
      "remote-build",
      "remote-build-question-set-v2",
      "remote-build-cancel-v1",
      "remote-build-recovery-v1",
    ],
  };
}

/**
 * Agent Cloud 선반 신원. Hub 릴리스 신원과 **다른 칸**이며 서로 대체하지 않는다.
 * 세 값 모두 없으면 신원 자체를 보내지 않는다 — 빈 객체는 신원이 아니다.
 */
function cloudEntityDto(
  listing: import("../../shared/types").MarketplaceListing,
): { cloudId?: string; manifestId?: string; revision?: string } | null {
  const cloudId = typeof listing.cloudId === "string" ? displayText(listing.cloudId, 256) : "";
  const manifestId = typeof listing.manifestId === "string" ? displayText(listing.manifestId, 256) : "";
  const revision = typeof listing.revision === "string"
    ? displayText(listing.revision, 128)
    : typeof listing.revision === "number"
      ? String(listing.revision)
      : "";
  if (!cloudId && !manifestId && !revision) return null;
  return {
    ...(cloudId ? { cloudId } : {}),
    ...(manifestId ? { manifestId } : {}),
    ...(revision ? { revision } : {}),
  };
}

/**
 * 해시로 못 이은 설치본을 복원 마커의 cloudId 로 잇는다.
 *
 * cloudId 는 개정(revision)을 넘어 안정적이라, 사용자가 에이전트를 고쳐 다시 올려
 * package hash 가 움직여도 같은 클라우드 선반 행을 가리킨다.
 */
function cloudListingForInstalledAgent(
  agent: { localPath?: string | null },
  byCloudId: Map<string, import("../../shared/types").MarketplaceListing>,
): import("../../shared/types").MarketplaceListing | undefined {
  if (!agent.localPath || byCloudId.size === 0) return undefined;
  let marker: ReturnType<typeof readCloudAgentRestoreMarker> = null;
  try {
    marker = readCloudAgentRestoreMarker(agent.localPath);
  } catch {
    return undefined;
  }
  const registrations = marker?.registrations ?? {};
  for (const scope of ["owner-private", "hub-public"] as const) {
    const cloudId = registrations[scope]?.cloudId;
    if (typeof cloudId === "string" && cloudId.trim()) {
      const found = byCloudId.get(cloudId.trim());
      if (found) return found;
    }
  }
  return undefined;
}

/** Agentlas 2.0 D6: the `registered` column of a phone row, only while the 2.0 switch is on (off: no column, the phone behaves as it does today). */
function registeredField(isRegistered: () => boolean): { registered?: boolean } {
  return usabilityEnforced() ? { registered: isRegistered() } : {};
}

function agentsDto(
  presentEnvKeys: ReadonlySet<string>,
  cloudListings: readonly import("../../shared/types").MarketplaceListing[],
): MobileBridgeAgentDto[] {
  const bindingByAgentId = new Map(
    listInstalledAgentHubBindings(64).map((binding) => [binding.installedAgentId, binding] as const),
  );
  // 설치본과 그 클라우드 선반 행을 잇는 **정확한** 열쇠는 package hash 다 —
  // 검증된 불변 내용 해시이지 slug 추측이 아니다. 이 링크가 없으면 Agent Cloud
  // 에서 복원한 에이전트가 Cloud 탭에 두 번 뜬다: 설치본은 slug 로, 선반 행은
  // cloudId 로 각각 키를 잡아 같은 에이전트가 서로 다른 칸에 앉기 때문이다.
  // (소유자 클라우드 행에는 Hub definition/release 쌍이 아예 없어 기존
  // definitionId 기준 중복 제거가 한 번도 발화하지 못한다.)
  // ★ 그런데 package hash 는 **재발행하면 바뀐다.** 그 순간 이 링크가 끊겨 폰의 Cloud
  //   탭에 같은 에이전트가 두 번 뜬다 — 고쳐 올린 사람에게 그대로 보이는 증상이다.
  //   그래서 해시가 첫 열쇠이되 **유일한 열쇠는 아니다**: 복원 마커의 cloudId 는
  //   개정을 넘어 안정적이므로 두 번째 열쇠로 쓴다(소유자 클라우드 행에는 Hub
  //   definition/release 쌍이 없어 그쪽으로는 이을 수 없다).
  const cloudListingByPackageHash = new Map<string, import("../../shared/types").MarketplaceListing>();
  const cloudListingByCloudId = new Map<string, import("../../shared/types").MarketplaceListing>();
  for (const listing of cloudListings) {
    const hash = typeof listing.packageHash === "string" ? listing.packageHash.trim() : "";
    if (hash && !cloudListingByPackageHash.has(hash)) cloudListingByPackageHash.set(hash, listing);
    const cloudId = typeof listing.cloudId === "string" ? listing.cloudId.trim() : "";
    if (cloudId && !cloudListingByCloudId.has(cloudId)) cloudListingByCloudId.set(cloudId, listing);
  }
  // Archived agents (30 days unused) leave the phone list too, the same as the Desktop pickers.
  const installedRows = withoutArchivedAgents(listInstalledAgents());
  // The picture the Desktop draws (shared/agent-face.ts), the chosen faces of every row read together once.
  const faces = projectAgentFaces(installedRows);
  const installed = installedRows.map<MobileBridgeAgentDto>((agent) => {
    const binding = bindingByAgentId.get(agent.id);
    const cloudListing = (agent.packageHash
      ? cloudListingByPackageHash.get(agent.packageHash.trim())
      : undefined)
      ?? cloudListingForInstalledAgent(agent, cloudListingByCloudId);
    const installedCloudEntity = cloudListing ? cloudEntityDto(cloudListing) : null;
    return {
      id: agent.id,
      slug: agent.slug,
      name: displayText(agentDisplayName(agent, "ko"), 512),
      nameEn: displayText(agentDisplayName(agent, "en"), 512),
      tagline: displayText(agent.tagline, 2_048),
      taglineEn: displayText(agent.taglineEn, 2_048),
      trustGrade: agent.trustGrade,
      installedAt: agent.installedAt,
      tone: displayText(agent.tone, 256),
      ...faceField(faces.get(agent.id)),
      runtimeLabel: optionalDisplayText(agent.runtimeLabel, 512),
      assetSource: optionalDisplayText(agent.assetSource, 1_024),
      source: binding?.source === "hub-install" || agent.assetSource === "hub"
        ? "hub"
        : binding?.source === "agent-cloud-restore" || agent.assetSource === "agent-cloud"
          ? "agent-cloud"
          : "local",
      availability: "installed" as const,
      toolLabels: [...new Set(agent.mcpServers.map((item) => displayText(item, 120)).filter(Boolean))].slice(0, 16),
      kind: agent.kind === "team" ? "team" : "agent",
      visibility: agent.visibility ?? "visible",
      // Same predicate the Desktop roster and projects.setAgentPool use, so the
      // phone never offers a row Desktop authority would refuse.
      projectSelectable: isUserFacingProjectAgent(agent),
      // DESKTOP_MOBILE_BRIDGE: Only a boolean crosses the bridge. env key names,
      // hints, values, MCP config, prompts, package hashes, and local paths do not.
      requiresSetup: agent.envRequirements.some(
        (requirement) => requirement.required && !presentEnvKeys.has(requirement.key),
      ),
      // Agentlas 2.0 D6: registered here = usable by agents/usability.ts (character, row, folder). Sent only with the 2.0 switch on; an older phone ignores it.
      ...registeredField(() => agentUsability({ agentId: agent.id }).usable),
      ...(binding
        ? {
            agentDefinitionId: binding.agentDefinitionId,
            agentReleaseId: binding.agentReleaseId,
          }
        : {}),
      // Cloud shelf identity for an installed copy, so the phone groups it with
      // its own shelf row instead of listing the same agent twice.
      ...(installedCloudEntity ? { cloudEntity: installedCloudEntity } : {}),
    };
  });
  const installedExact = new Set(installed.flatMap((agent) =>
    agent.agentDefinitionId && agent.agentReleaseId
      ? [`${agent.agentDefinitionId}:${agent.agentReleaseId}`]
      : []));
  const cloudOnly = cloudListings.flatMap((listing): MobileBridgeAgentDto[] => {
    const definitionId = listing.agentDefinitionId?.trim();
    const releaseId = listing.agentReleaseId?.trim();
    if (definitionId && releaseId && installedExact.has(`${definitionId}:${releaseId}`)) return [];
    const slug = listing.slug.trim();
    if (!slug) return [];
    return [{
      id: `cloud:${definitionId ?? slug}:${releaseId ?? "unbound"}`,
      slug,
      name: displayText(listing.name || slug, 512),
      nameEn: displayText(listing.nameEn || listing.name || slug, 512),
      tagline: displayText(listing.tagline ?? "", 2_048),
      taglineEn: displayText(listing.taglineEn || listing.tagline || "", 2_048),
      trustGrade: listing.trustGrade,
      installedAt: listing.publishedAt ?? new Date(0).toISOString(),
      tone: "",
      // Not installed here: no chosen face exists, so the default face of its own name (the name the Cloud shelf holds, never the English one).
      ...faceField(agentFace(null, agentFaceSeedName({ name: listing.name, slug }))),
      runtimeLabel: null,
      assetSource: "agent-cloud",
      source: "agent-cloud",
      availability: "cloud",
      toolLabels: [],
      kind: listing.entityKind === "team" ? "team" : "agent",
      visibility: listing.visibility ?? "visible",
      requiresSetup: false,
      ...registeredField(() => false), // a Cloud shelf row that is not installed here is not registered
      projectSelectable: Boolean(definitionId && releaseId),
      ...(definitionId && releaseId
        ? { agentDefinitionId: definitionId, agentReleaseId: releaseId }
        : {}),
      // Cloud shelf identity, kept separate from the Hub binding. Without it
      // the phone had nothing to key a cloud-only row on and dropped all of
      // them.
      ...(cloudEntityDto(listing) ? { cloudEntity: cloudEntityDto(listing)! } : {}),
    }];
  });
  return [...installed, ...cloudOnly];
}

function firmsDto(): MobileBridgeFirmDto[] {
  return listFirms().map((firm) => ({
    id: firm.id,
    slug: firm.slug,
    name: displayText(firm.name, 512),
    nameEn: displayText(firm.nameEn, 512),
    tagline: displayText(firm.tagline, 2_048),
    taglineEn: displayText(firm.taglineEn, 2_048),
    ceoAgentId: firm.ceoAgentId,
    orgChart: firm.orgChart.map((node) => ({
      agentId: node.agentId,
      agentSlug: node.agentSlug,
      role: displayText(node.role, 512),
      reportsTo: node.reportsTo,
    })),
    installedAt: firm.installedAt,
  }));
}

function projectSourceLabel(project: ReturnType<typeof listProjects>[number]): string | null {
  if (project.sourceType === "local" || project.sourceType === "empty") {
    return project.folderPath ? displayText(path.basename(project.folderPath), 512) : null;
  }
  if (!project.sourceRef?.trim()) return null;
  if (project.sourceType === "sample") return displayText(project.sourceRef, 512);
  try {
    const repository = new URL(project.sourceRef);
    return displayText(`${repository.host}${repository.pathname}`.replace(/\/$/, ""), 1_024);
  } catch {
    return null;
  }
}

function projectFilesDto(project: ReturnType<typeof listProjects>[number]): MobileBridgeProjectDto["files"] {
  if (!project.folderPath) return [];
  const sitemap = readActivatedProjectMemoryJson<{ nodes?: unknown[] }>(
    project.folderPath,
    SITEMAP_FILE,
    PROJECT_SITEMAP_MAX_BYTES,
  );
  if (!Array.isArray(sitemap?.nodes)) return [];
  const files: MobileBridgeProjectDto["files"] = [];
  for (const candidate of sitemap.nodes) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) continue;
    const node = candidate as Record<string, unknown>;
    if (node.kind !== "file" && node.kind !== "directory") continue;
    if (typeof node.relative_path !== "string") continue;
    const relativePath = node.relative_path.trim().replaceAll("\\", "/");
    if (!relativePath || relativePath === ".agentlas" || relativePath.startsWith(".agentlas/")) continue;
    files.push({
      path: displayText(relativePath, 1_024),
      kind: node.kind,
      updatedAt: typeof node.last_modified === "string" && Number.isFinite(Date.parse(node.last_modified))
        ? node.last_modified
        : null,
    });
    if (files.length >= 160) break;
  }
  return files;
}

export async function projectFilesDtoAsync(
  project: ReturnType<typeof listProjects>[number],
): Promise<MobileBridgeProjectDto["files"]> {
  if (!project.folderPath) return [];
  const sitemap = await readActivatedProjectMemoryJsonAsync<{ nodes?: unknown[] }>(
    project.folderPath,
    SITEMAP_FILE,
    PROJECT_SITEMAP_MAX_BYTES,
  );
  if (!Array.isArray(sitemap?.nodes)) return [];
  const files: MobileBridgeProjectDto["files"] = [];
  for (const candidate of sitemap.nodes) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) continue;
    const node = candidate as Record<string, unknown>;
    if (node.kind !== "file" && node.kind !== "directory") continue;
    if (typeof node.relative_path !== "string") continue;
    const relativePath = node.relative_path.trim().replaceAll("\\", "/");
    if (!relativePath || relativePath === ".agentlas" || relativePath.startsWith(".agentlas/")) continue;
    files.push({
      path: displayText(relativePath, 1_024),
      kind: node.kind,
      updatedAt: typeof node.last_modified === "string" && Number.isFinite(Date.parse(node.last_modified))
        ? node.last_modified
        : null,
    });
    if (files.length >= 160) break;
  }
  return files;
}

export function projectMobileBridgeProject(
  project: ReturnType<typeof listProjects>[number],
  options: {
    includeDetails?: boolean;
    includeFiles?: boolean;
    includeKnowledge?: boolean;
  } = {},
): MobileBridgeProjectDto {
  const includeDetails = options.includeDetails === true;
  const timeline = includeDetails
    ? getProjectTimelineSnapshot(project.id, 24, { includeKnowledge: options.includeKnowledge })
    : null;
  const latest = timeline?.entries[0] ?? null;
  const pairs = projectAgentNamePairs(project.agentPool.map((member) => (member.entityKind === "agent" ? member.agentId : member.controllerAgentId) ?? ""));
  const firmNames = (firmId: string): NamePair | null => {
    try { const firm = getFirm(firmId); return firm ? { name: firm.name, nameEn: firm.nameEn?.trim() || firm.name } : null; } catch { return null; }
  };
  return {
    id: project.id,
    name: displayText(project.name, 512),
    description: optionalDisplayText(project.description, 2_048),
    sourceType: project.sourceType,
    sourceLabel: projectSourceLabel(project),
    systemPrompt: optionalDisplayText(project.systemPrompt, 12_000),
    agentPool: project.agentPool.map((member, order) => {
      // A member that is installed here is named by the Desktop's rule in both languages (the snapshot was made in whichever language was on screen when it was picked);
      // a Cloud / Hub member not installed here keeps its snapshot. `nameEn` rides only when it differs.
      const pair = pairs.get(member.entityKind === "agent" ? member.agentId ?? "" : member.controllerAgentId ?? "");
      const firmPair = member.entityKind === "team" && member.firmId ? firmNames(member.firmId) : null;
      const live = firmPair ?? pair ?? null;
      const name = displayText(live?.name ?? member.nameSnapshot, 512);
      return {
        entityKind: member.entityKind,
        targetId: member.targetId,
        agentId: member.agentId,
        firmId: member.firmId,
        controllerAgentId: member.controllerAgentId,
        name,
        ...nameEnField(name, live ? displayText(live.nameEn, 512) : null),
        source: member.source,
        releaseId: member.releaseId,
        order,
      };
    }),
    controllerAgentId: null,
    controllerName: null,
    agentCount: project.agentPool.length,
    hasWorkingFolder: Boolean(project.folderPath),
    files: includeDetails && options.includeFiles !== false ? projectFilesDto(project) : [],
    latestResult: latest
      ? {
          summary: displayText(latest.summary, 4_000),
          updatedAt: latest.occurredAt,
          taskId: latest.taskId,
        }
      : null,
    memory: {
      sources: timeline?.sources.map((source) => ({ kind: source.kind, status: source.status })) ?? [],
      entries: timeline?.entries.map((entry) => ({
        id: entry.id,
        summary: displayText(entry.summary, 4_000),
        occurredAt: entry.occurredAt,
        taskId: entry.taskId,
      })) ?? [],
      truncated: timeline?.truncated ?? false,
    },
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    // DESKTOP_MOBILE_BRIDGE: absolute folder paths and raw project-memory bytes never cross the bridge.
  };
}

export async function projectMobileBridgeProjectAsync(
  project: ReturnType<typeof listProjects>[number],
): Promise<MobileBridgeProjectDto> {
  const projected = projectMobileBridgeProject(project, {
    includeDetails: true,
    includeFiles: false,
    includeKnowledge: false,
  });
  const [files, sources] = await Promise.all([
    projectFilesDtoAsync(project),
    getProjectKnowledgeSourcesAsync(project.folderPath),
  ]);
  return {
    ...projected,
    files,
    memory: {
      ...projected.memory,
      sources,
    },
  };
}

function projectsDto(): MobileBridgeProjectDto[] {
  return listProjects().map((project) => projectMobileBridgeProject(project));
}

/**
 * Durable One ownership for Mobile, with the invocation receipt retained only
 * as a compatibility proof for chats created before origin_surface existed.
 */
export function isMobileBridgeOneChat(
  chat: Pick<Chat, "id" | "originSurface">,
): boolean {
  return chatBelongsToOne(chat, chat.originSurface !== "one" && isOneInvocationChat(chat.id));
}

/** DESKTOP_MOBILE_BRIDGE: One canonical secret-free chat DTO for snapshots and RPC replies. */
export function projectMobileBridgeChat(
  chat: Chat,
  active = false,
  activeRuntimeSelection: RuntimeSelection | null = null,
  alwaysApproved = isChatAlwaysApproved(chat.id),
): MobileBridgeChatDto {
  let task: CanonicalTask | null = null;
  try {
    task = findCanonicalTaskForChat(chat.id);
  } catch {
    // Keep the chat visible during an additive upgrade or transient store read.
  }
  const participantPairs = projectAgentNamePairs(Array.isArray(chat.participants) ? chat.participants.slice(0, 16).flatMap((participant) => participant.agentId ?? []) : []);
  return {
    id: chat.id,
    oneOrigin: isMobileBridgeOneChat(chat),
    // The phone keeps this row (its personal One reads approvals through it) but leaves it out of the One
    // session list, as Desktop's listRecentOneChats does (c210538f). Additive: older apps ignore it.
    ...(isPersonalSupervisorConversation(chat.id) ? { personalOneConversation: true as const } : {}),
    ...(chat.supervisedByPersonalAgent === true ? { supervisedByPersonalAgent: true as const } : {}),
    taskId: task?.id ?? chat.taskId ?? null,
    taskVersion: task?.version ?? null,
    taskStatus: task?.status ?? null,
    taskUpdatedAt: task?.updatedAt ?? null,
    projectId: chat.projectId,
    workingFolderName: workingFolderName(chat.id),
    firmId: chat.firmId,
    agentId: chat.agentId,
    title: displayText(chat.title, 1_024),
    ...(chat.lastMessagePreview?.trim()
      ? { lastMessagePreview: displayText(chat.lastMessagePreview.trim(), 160) }
      : {}),
    seatId: optionalDisplayText(chat.seatId, 256),
    seatLabel: optionalDisplayText(chat.seatLabel, 512),
    seatKind: chat.seatKind === "solo" || chat.seatKind === "group" ? chat.seatKind : null,
    participants: Array.isArray(chat.participants)
      ? chat.participants.slice(0, 16).map((participant) => ({
          slot: Math.max(0, Math.min(15, Math.floor(participant.slot))),
          agentId: optionalDisplayText(participant.agentId, 256),
          displayName: displayText(participant.displayName, 160),
          ...(((en) => (en ? { displayNameEn: en } : {}))(nameEnField(displayText(participant.displayName, 160), (participant.agentId ? participantPairs.get(participant.agentId)?.nameEn : null) ?? null, 160).nameEn)),
        }))
      : null,
    archivedAt: chat.archivedAt,
    createdAt: chat.createdAt,
    updatedAt: oneDispatchRoomUpdatedAt(chat.id, chat.updatedAt),
    continuousMode: chat.continuousMode,
    swarmMode: chat.swarmMode,
    ...(alwaysApproved ? { alwaysApproved: true as const } : {}),
    runtimeSelection: chat.runtimeSelection
      ? projectMobileBridgeRuntimeSelection(chat.runtimeSelection)
      : null,
    activeRuntimeSelection: active && activeRuntimeSelection
      ? projectMobileBridgeRuntimeSelection(activeRuntimeSelection) : null,
    active,
  };
}

/**
 *
 * kind, then the One and Finance conversations those 100 left out. A busy week of Work used to push every Finance room out of the phone's
 * list, and the room the person had open with it. Same rows and fields as before, so a phone of any version reads them as it always did.
 */
export function mobileBridgeChatWindow(): Chat[] {
  const chats = new Map<string, Chat>();
  for (const chat of [...listRecentChats(100), ...listRecentOneChats(50), ...listRecentFinanceChats(200)]) {
    if (!chats.has(chat.id)) chats.set(chat.id, chat);
  }
  return [...chats.values()];
}

function chatsDto(
  activeChatIds: ReadonlySet<string>,
  selections?: Readonly<Record<string, RuntimeSelection | null>>,
): MobileBridgeChatDto[] {
  const alwaysApproved = new Set(listAlwaysApprovedChatIds());
  return mobileBridgeChatWindow().map((chat) =>
    projectMobileBridgeChat(chat, activeChatIds.has(chat.id), selections?.[chat.id] ?? null, alwaysApproved.has(chat.id)),
  );
}

/** Rows a page walked through (newest first), visible or not: the cursor anchors on the oldest one. */
export interface MobileBridgeHistoryConsumption { consumed: number; oldest?: { id: string; createdAt: string } }

/** What a history page carries beyond the plain rows of a polled snapshot (history-page.ts sets all of them). */
export interface MobileBridgeHistoryOptions {
  /** System rows of a scheduled run's report carry their typed notice. */
  automationReportNotice?: boolean;
  /** The most a typed result row (a drawn card) may carry. A history page allows a whole card; a polled snapshot keeps the smaller default. */
  inlineUiTextBytes?: number;
  /** Local file paths of a stored assistant answer become `[name](agentlas-file:<n>)` links. */
  chatFileLinks?: boolean;
  /** A hand-off card row is sent as the closed card value; otherwise one plain line of it. */
  handoffCard?: boolean;
  /** A receipt row is sent as the marker + the closed value with the host's line inside; otherwise one plain `[Record] ...` line. */
  receiptCard?: boolean;
}

/**
 * The text a phone is given for a receipt row (R1, rule 1 and 5): the line is made HERE from the value and the object's state now (shared/receipt-card.ts
 * receiptPlainLine), so the phone, the desktop and the server say the same words. `closed`: the marker + the closed value with `line` beside it (the phone
 * draws the line as it is and the value's kind/outcome as its icon); otherwise one plain line. Null when the text is not a receipt row.
 */
/**-a: the zone this computer is in (the zone its schedules run in); a receipt time with no zone read as UTC (23:00 for 08:00 in Seoul). */
function deviceTimeZone(): string | undefined {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined; } catch { return undefined; }
}

function projectReceiptRow(text: string, closed: boolean): string | null {
  const value = decodeReceiptCard(text);
  if (!value) return null;
  const locale = currentUiLocale() === "ko" ? "ko" : "en";
  const live = receiptLiveOf(value);
  const shown = receiptForPhone(value, live, { capabilities: closed ? [RECEIPT_CARD_CAPABILITY] : [], locale, timeZone: deviceTimeZone() });
  if (shown.kind === "line") return sanitizeMobileBridgeText(shown.text, 1200);
  // the phone reads `line` as a string (the host's words for this value now); every word passes the same sanitizer as any transcript text
  return `${RECEIPT_CARD_MARKER}${JSON.stringify({ ...shown.value, line: sanitizeMobileBridgeText(shown.line, 1200) })}`;
}

/** The text a phone is given for a hand-off card row: the marker + closed value or the seat-style plain line; null when the text is not a card row. */
function projectHandoffCardRow(text: string, closed: boolean): string | null {
  const card = decodeHandoffCard(text);
  if (!card) return null;
  const ctx = { ko: currentUiLocale() === "ko", now: Date.now() };
  if (!closed) return seatEventText(handoffPlainLine(card, ctx));
  const value = closedHandoffCard(card);
  const clean = (v: string, max: number): string => sanitizeMobileBridgeText(v, max);
  // every word the phone may read passes the same sanitizer as any transcript text; the questions of a card stay on the desktop's own screen (the phone answers on the row)
  const { q: _q, log: _log, to: _to, here: _here, ...rest } = value;
  return encodeHandoffCard({ ...rest, agent: clean(value.agent, 80), brief: clean(value.brief, 600),
    ...(value.place ? { place: clean(value.place, 80) } : {}), ...(value.result ? { result: clean(value.result, 1200) } : {}) });
}
function sanitizeHandoffRowText(text: string, max: number): string {
  return Buffer.byteLength(text, "utf8") <= max ? text : text.startsWith(HANDOFF_CARD_MARKER) || text.startsWith(RECEIPT_CARD_MARKER) ? "" : sanitizeMobileBridgeText(text, max);
}

export function projectMobileBridgeHistory(
  history: readonly ChatHistoryEntry[],
  limit: number,
  budgetBytes = MOBILE_BRIDGE_SAFE_PAYLOAD_BYTES,
  chatId?: string,
  inlineUiFallbacks?: ReadonlyMap<string, string>,
  consumption?: MobileBridgeHistoryConsumption,
  options: MobileBridgeHistoryOptions = {},
): MobileBridgeChatMessageDto[] {
  const budget = Math.max(1_024, Math.min(MOBILE_BRIDGE_SAFE_PAYLOAD_BYTES, Math.floor(budgetBytes)));
  const out: MobileBridgeChatMessageDto[] = [];
  // 누적 배열을 매 행마다 다시 직렬화하면 O(n²)라 200행 페이지에서 눈에 띄게
  // 느렸다. JSON 배열 크기 = 괄호 2 + 원소 합 + 쉼표(n-1)이므로 합만 굴린다.
  let outBytes = 2;
  const selected = history.slice(-Math.max(1, Math.min(200, Math.floor(limit))));
  const promptRunIds = chatId
    ? invocationPromptRunIdsForMessages(
        chatId,
        selected.filter((message) => message.role === "user").map((message) => message.id),
      )
    : new Map<string, string>();
  // Where each saved answer starts (store/chats.ts recordAnswerStart): the sentences before the run's last tool call stay on the desktop
  // and the phone gets the answer, which it draws as one block of text. One read per page; a message with no record is sent whole.
  const answerStarts = chatId
    ? storedAnswerStarts(chatId, selected.filter((message) => message.role === "assistant").map((message) => message.id))
    : new Map<string, never>();
  // Newest messages are authoritative when a byte budget forces a shorter page.
  for (let index = selected.length - 1; index >= 0; index -= 1) {
    const message = selected[index];
    const images = mobileBridgeChatImages(message.imageDataUrls);
    const notice = normalizeChatHostNotice(message.role, message.hostNotice);
    // Housekeeping host rows (check, continue, wait, resume; native-harness notyet NH26) never reach the phone: older
    // builds drew them as assistant bubbles or "desktop event" lines. Walked past, so paging continues behind them.
    if (isHousekeepingHostNotice(notice)) {
      if (consumption) { consumption.consumed += 1; consumption.oldest = { id: message.id, createdAt: message.createdAt }; }
      continue;
    }
    const files = mobileBridgeChatFiles(chatId, message.role, message.text);
    // Preserve the old exact-key image DTO while giving both representations of
    // a host-recorded compatibility copy the same usable attachment ID.
    const fileIds = new Set(files.map(file => file.attachmentId));
    const copies = chatId && message.role === "user" && files.length && images.length
      ? chatMessageFileCopyIds(chatId, message.id) : new Map<string,string>();
    const projectedImages = images.map(image => {
      const fileId = copies.get(image.attachmentId);
      return fileId && fileIds.has(fileId) ? { attachmentId: fileId } : image;
    });
    const hostNotice = notice?.purpose === "one-dispatch-link" || notice?.purpose === "one-dispatch-result"
      ? { ...notice, memberName: sanitizeMobileBridgeText(notice.memberName, 256),
          ...(notice.dispatch ? { dispatch: { ...notice.dispatch,
            memberIcon: /^(character:|one-avatar:)/.test(notice.dispatch.memberIcon) ? notice.dispatch.memberIcon : "",
            ...(notice.dispatch.resultText ? { resultText: sanitizeMobileBridgeText(stripMobileBridgeControlFences(notice.dispatch.resultText), 12000) } : {}),
            ...(notice.dispatch.activity ? { activity: notice.dispatch.activity.map(item => ({ ...item, text: sanitizeMobileBridgeText(item.text, 1200) })) } : {}),
            ...(notice.dispatch.pendingQuestion ? { pendingQuestion: { sourceMessageId:notice.dispatch.pendingQuestion.sourceMessageId,
              ...(notice.dispatch.pendingQuestion.continuationRunId && notice.dispatch.pendingQuestion.committedReply !== undefined
                ? {continuationRunId:notice.dispatch.pendingQuestion.continuationRunId,committedReply:sanitizeMobileBridgeText(notice.dispatch.pendingQuestion.committedReply,12000)} : {}),
              ...(notice.dispatch.pendingQuestion.questionBank ? {questionBank:{
                ...notice.dispatch.pendingQuestion.questionBank,
                questions:notice.dispatch.pendingQuestion.questionBank.questions.map(q => ({ ...q, question:sanitizeMobileBridgeText(q.question,4000),
                  ...(q.header ? {header:sanitizeMobileBridgeText(q.header,200)} : {}),
                  options:q.options.map(o => ({label:sanitizeMobileBridgeText(o.label,200),...(o.description ? {description:sanitizeMobileBridgeText(o.description,1000)} : {})})),
                })),
              }} : {}),
              questions:notice.dispatch.pendingQuestion.questions.map(q => ({ ...q, question:sanitizeMobileBridgeText(q.question,4000),
                ...(q.header ? {header:sanitizeMobileBridgeText(q.header,200)} : {}),
                options:q.options.map(o => ({label:sanitizeMobileBridgeText(o.label,200),...(o.description ? {description:sanitizeMobileBridgeText(o.description,1000)} : {})})),
              })) } } : {}),
          } } : {}) }
      : undefined;
    // A scheduled run's report is a system row like the unmarked internal ones (which stay private). A history page marks it so the
    // phone draws it; a polled snapshot sends the row unmarked and the phone keeps hiding it.
    const reportNotice = options.automationReportNotice && notice?.purpose === "automation-report"
      ? { purpose: "automation-report" as const, runId: notice.runId, automationId: notice.automationId }
      : undefined;
    // A teammate's result carries its file links in `resultText` too (the phone draws that field in the result card
    // and the row text from it). The same source text and tokenizer as chat.file.open: chat-file-links.ts chatFileSourceText.
    const linkedResult = options.chatFileLinks && (message.role === "assistant" || message.role === "system") && notice && "dispatch" in notice && notice.dispatch?.resultText && hostNotice?.dispatch
      ? sanitizeMobileBridgeText(cutChatFileText(rewriteChatFilePaths(chatFileSourceText(message.text, notice), true).text, 12000), 12000 + 4096)
      : undefined;
    const outNotice = linkedResult !== undefined && hostNotice?.dispatch
      ? { ...hostNotice, dispatch: { ...hostNotice.dispatch, resultText: linkedResult } } : hostNotice;
    const shell: MobileBridgeChatMessageDto = {
      id: message.id,
      role: message.role,
      ...(message.role === "assistant" && message.speakerAgentId
        && message.speakerAgentId.length <= 256
        && !/[\u0000-\u001f\u007f]/u.test(message.speakerAgentId)
        ? { speakerAgentId: message.speakerAgentId }
        : {}),
      text: "",
      createdAt: message.createdAt,
      ...(outNotice ? { hostNotice: outNotice } : reportNotice ? { hostNotice: reportNotice } : {}),
      ...(message.role === "user" && promptRunIds.has(message.id)
        ? { runId: promptRunIds.get(message.id)! }
        : {}),
      ...(message.role === "user" && message.clientIntentId ? { clientIntentId: message.clientIntentId } : {}),
      ...(projectedImages.length ? { images: projectedImages } : {}),
      ...(files.length ? { files } : {}),
    };
    const remaining = budget - outBytes - mobileBridgeJsonBytes(shell) - 16;
    if (remaining <= 0) break;
    // A hand-off card (a 'view' row of the personal agent's conversation): the closed value on a history page, else one plain line as a quiet notice. Never the raw row.
    const handoff = message.role === "system" ? (projectReceiptRow(message.text, options.receiptCard === true) ?? projectHandoffCardRow(message.text, options.handoffCard === true)) : null;
    if (handoff !== null) {
      const cardText = sanitizeHandoffRowText(handoff, Math.min(MOBILE_BRIDGE_TRANSCRIPT_TEXT_BYTES, remaining));
      const cardCandidate: MobileBridgeChatMessageDto = { ...shell, text: cardText };
      const cardBytes = mobileBridgeJsonBytes(cardCandidate) + (out.length > 0 ? 1 : 0);
      if (outBytes + cardBytes > budget) break;
      out.unshift(cardCandidate);
      outBytes += cardBytes;
      if (consumption) { consumption.consumed += 1; consumption.oldest = { id: message.id, createdAt: message.createdAt }; }
      continue;
    }
    // Older Mobile builds ignore typed notices. Preserve their existing room row and expose only verified output.
    // The card "oldest memory deleted" of the desktop's conversation (shared/memory-room-card.ts, a 'view' row): every phone is given the one plain line of it, never the raw row.
    const memoryRoomCard = message.role === "system" ? decodeMemoryRoomCard(message.text) : null;
    const messageText = outNotice?.dispatch?.resultText
      ? `${outNotice.memberName} · ${outNotice.dispatch.status}\n\n${outNotice.dispatch.resultText}` : memoryRoomCard ? memoryRoomPlainLine(memoryRoomCard, memoryRoomLocale() === "ko") : message.text;
    const inlineFallback = inlineUiFallbacks?.get(message.id);
    // Typed views stay atomic. If boundary redaction would mutate their data,
    // use safe prose instead of sending corrupt JSON or sensitive HTML.
    const safeInlineFallback = inlineFallback === undefined ? undefined
      : sanitizeMobileBridgeText(stripMobileBridgeControlFences(inlineFallback), MOBILE_BRIDGE_TRANSCRIPT_TEXT_BYTES);
    const inlineMessageText = safeInlineFallback === undefined ? undefined
      : `${safeInlineFallback}\n\n${messageText.slice(inlineFallback!.length + 2)}`;
    const typedUnchanged = inlineMessageText !== undefined
      && sanitizeMobileBridgeText(inlineMessageText, Buffer.byteLength(inlineMessageText, "utf8") + 64) === inlineMessageText;
    const inlineText = inlineMessageText !== undefined
      ? fitInlineUiTranscriptText(
          typedUnchanged ? inlineMessageText : safeInlineFallback!,
          safeInlineFallback!,
          options.inlineUiTextBytes ?? MOBILE_BRIDGE_TRANSCRIPT_TEXT_BYTES,
          remaining,
        ) : undefined;
    // A card that does not fit what is left of this page waits for the next one whole: the older page reads it first, never as a bare label.
    if (typedUnchanged && inlineText !== inlineMessageText && out.length > 0) break;
    // Only a plain saved answer is cut: a typed card, a teammate's result and a user's words are never.
    const answerAt = message.role === "assistant" && inlineText === undefined && !outNotice?.dispatch?.resultText && messageText === message.text
      ? answerStartIn(message.text, answerStarts.get(message.id)) : 0;
    const answerOnly = answerAt > 0 ? messageText.slice(answerAt).replace(/^\s+/, "") : messageText;
    let progressOmitted = answerAt > 0 && !options.chatFileLinks;
    // chat.file.open numbers a path by its place among ALL the paths of the whole stored text, so the links are made on the whole text
    // and the progress part is taken off after; if that cannot be shown to line up, nothing is cut.
    let linkedAnswer: string | undefined;
    if (answerAt > 0 && options.chatFileLinks) {
      const whole = rewriteChatFilePaths(chatFileSourceText(message.text, notice), true).text;
      const head = rewriteChatFilePaths(chatFileSourceText(message.text.slice(0, answerAt), notice), true).text;
      if (whole.startsWith(head) && whole.slice(head.length).trim()) { linkedAnswer = whole.slice(head.length).replace(/^\s+/, ""); progressOmitted = true; }
    }
    // Keep runId exclusive to user rows. Older phones reject it on an answer.
    const answerRunId = progressOmitted ? answerStarts.get(message.id)?.answerRunId : undefined;
    const candidate: MobileBridgeChatMessageDto = {
      ...shell,
      ...(answerRunId && answerRunId.length <= 160 && answerRunId.trim() === answerRunId
          && !/[\u0000-\u001f\u007f]/u.test(answerRunId) ? { answerRunId } : {}),
      // 제어 블록 제거는 **모델의 답**에만 적용한다.
      //
      // 사용자가 쓴 말은 사용자의 말이다. 여기에 스트리퍼를 걸면 두 가지가 깨졌다:
      // ① `## Automation` 같은 제목으로 시작하는 평범한 메시지가 그 줄부터
      //    통째로 잘려 나갔고,
      // ② 폰이 자기 낙관적 에코를 되돌아온 텍스트와 대조하는데 원문과 잘린 본문이
      //    영영 일치하지 않아 "보내는 중…" 말풍선이 중복으로 남았다.
      text: inlineText ?? sanitizeMobileBridgeText(
        stripProjectedChatAttachmentMarkdown(
          stripProjectedChatFileMarkers(message.role === "user"
            ? messageText
            // A stored answer's paths become file links (chat-file-links.ts); a row whose text the host made keeps the mask.
            : options.chatFileLinks && message.role === "assistant" && linkedResult === undefined && messageText === message.text
              ? cutChatFileText(linkedAnswer ?? rewriteChatFilePaths(chatFileSourceText(message.text, notice), true).text, Math.min(MOBILE_BRIDGE_TRANSCRIPT_TEXT_BYTES, remaining))
              : stripMobileBridgeControlFences(answerOnly)),
          images,
        ),
        Math.min(MOBILE_BRIDGE_TRANSCRIPT_TEXT_BYTES, remaining),
      ),
      // The text above starts at the answer: the part before it (the model's lines before its tool calls) stays on the desktop.
      ...(progressOmitted ? { progressOmitted: true as const } : {}),
    };
    const candidateBytes = mobileBridgeJsonBytes(candidate) + (out.length > 0 ? 1 : 0);
    if (outBytes + candidateBytes > budget) break;
    out.unshift(candidate);
    outBytes += candidateBytes;
    if (consumption) { consumption.consumed += 1; consumption.oldest = { id: message.id, createdAt: message.createdAt }; }
  }
  return out;
}

async function messagesDto(
  chatIds: readonly string[],
  maxMessagesPerChat: number,
  budgetBytes: number,
): Promise<Record<string, MobileBridgeChatMessageDto[]>> {
  const messages = Object.create(null) as Record<string, MobileBridgeChatMessageDto[]>;
  const ids = [...new Set(chatIds.filter((id) => id && id.length <= 256).slice(0, 20))];
  const totalBudget = Math.max(0, Math.floor(budgetBytes));
  if (ids.length === 0 || totalBudget < 1_024) return messages;
  const perChatBudget = Math.max(1_024, Math.floor(totalBudget / ids.length) - 256);
  // 맵 전체를 채팅마다 다시 직렬화하면 O(n²) — JSON 객체 크기 = 중괄호 2 +
  // ("키":값) 합 + 쉼표(n-1)이므로 합만 굴린다.
  let usedBytes = 2;
  let entries = 0;
  for (const chatId of ids) {
    const inline = await mergeMobileInlineUiTranscript(chatId,
      listChatMessages(chatId, maxMessagesPerChat), await listUiInstances(chatId), { maxVisualBytes: MOBILE_SNAPSHOT_VISUAL_BYTES });
    const projected = projectMobileBridgeHistory(
      inline.history,
      maxMessagesPerChat,
      perChatBudget,
      chatId,
      inline.fallbackByMessageId,
    );
    const entryBytes =
      mobileBridgeJsonBytes(chatId) + 1 + mobileBridgeJsonBytes(projected) + (entries > 0 ? 1 : 0);
    if (usedBytes + entryBytes > totalBudget) break;
    messages[chatId] = projected;
    usedBytes += entryBytes;
    entries += 1;
  }
  return messages;
}

/** DESKTOP_MOBILE_BRIDGE: Chat questions expose display metadata, never the raw fence body. */
export function projectMobileBridgeConfirmations(
  confirmations: readonly PendingConfirmation[] = listPendingConfirmations(),
): MobileBridgePendingConfirmationDto[] {
  // A question the person closed with X (here or on a phone: chat.question.close) is the conversation's closed-card state on this computer; a phone that restarted
  // would otherwise be listed it again and open the sheet again. Listing is not answering: the question stays answerable from the conversation.
  const closedOf = new Map<string, ReadonlySet<string>>();
  const isClosed = (confirmation: PendingConfirmation): boolean => {
    try {
      let keys = closedOf.get(confirmation.chatId);
      if (!keys) { keys = new Set(listClosedQuestionCards(confirmation.chatId).map((item) => item.key)); closedOf.set(confirmation.chatId, keys); }
      return keys.has(`decision:${confirmation.sourceMessageId}`);
    } catch { return false; }
  };
  return confirmations.filter((confirmation) => !isClosed(confirmation)).map((confirmation) => {
    let taskId = `task_${confirmation.chatId}`;
    try {
      // Division chats resolve to their root Task here. The deterministic
      // fallback is the same canonical formula and only covers isolated
      // projector tests or an additive-upgrade window before store readiness.
      taskId = ensureCanonicalTaskForChat(confirmation.chatId)?.id ?? taskId;
    } catch {
      // Keep the pending Decision visible with its deterministic Task binding;
      // never drop an approval because an optional projection read failed.
    }
    return {
      taskId,
      decisionId: confirmation.sourceMessageId,
      chatId: confirmation.chatId,
      sourceMessageId: confirmation.sourceMessageId,
      chatTitle: displayText(confirmation.chatTitle, 1_024),
      question: displayText(confirmation.question, 4_096),
      header: optionalDisplayText(confirmation.header, 512),
      optionCount: confirmation.options.length,
      multiSelect: confirmation.multiSelect,
      options: confirmation.options.slice(0, 8).map((option) => ({
        label: displayText(option.label, 512),
        description: optionalDisplayText(option.description, 2_048),
      })),
      agentId: confirmation.agentId,
      firmId: confirmation.firmId,
      createdAt: confirmation.createdAt,
    };
  });
}

interface MobileBridgeOneDecisionProjectionOptions {
  now?: Date;
  /** Test-only budget override. Production uses the closed 128 KiB aggregate cap. */
  maxBytes?: number;
}

/**
 * Main-internal atomic-snapshot helper. `confirmations` must be the result of
 * the immediately preceding `listPendingConfirmations()` read; every durable
 * chat/Task binding is revalidated below before authority can cross the wire.
 */
export function projectMobileBridgeOneDecisionsFromCurrent(
  hostIdentity: MobileBridgeHostIdentity,
  confirmations: readonly PendingConfirmation[],
  options: MobileBridgeOneDecisionProjectionOptions = {},
): MobileBridgeOneDecisionDto[] {
  if (
    hostIdentity.version !== MOBILE_BRIDGE_PROTOCOL_VERSION
    || !/^host_[a-f0-9]{32}$/.test(hostIdentity.hostId)
    || !Number.isFinite(Date.parse(hostIdentity.createdAt))
  ) {
    throw new TypeError("Invalid Mobile Bridge Decision host identity");
  }
  const now = (options.now ?? new Date()).getTime();
  if (!Number.isFinite(now)) throw new TypeError("Invalid Mobile Bridge Decision projection time");
  const requestedBudget = options.maxBytes ?? MOBILE_BRIDGE_ONE_DECISION_BYTES;
  const budget = Number.isFinite(requestedBudget)
    ? Math.max(0, Math.min(MOBILE_BRIDGE_ONE_DECISION_BYTES, Math.floor(requestedBudget)))
    : 0;
  const out: MobileBridgeOneDecisionDto[] = [];
  const seen = new Set<string>();

  for (const confirmation of confirmations.slice(0, MOBILE_BRIDGE_ONE_DECISION_LIMIT)) {
    const identity = `${confirmation.chatId}\0${confirmation.sourceMessageId}`;
    if (seen.has(identity) || isPendingConfirmationSnoozed(confirmation, now)) continue;
    seen.add(identity);

    // listPendingConfirmations already proves this is the current last
    // assistant question. Re-read only durable bindings here: projection must
    // never create a Task or rescue a stale/wrong Task association.
    const task = findCanonicalTaskForChat(confirmation.chatId);
    if (
      !task
      || task.status !== "waiting-decision"
      || task.archivedAt !== null
      || !task.originChatId
    ) {
      continue;
    }
    const chat = getChat(confirmation.chatId);
    if (!chat || chat.archivedAt !== null) continue;
    const currentTask = getCanonicalTask(task.id);
    const originTask = findCanonicalTaskForChat(task.originChatId);
    if (
      !currentTask
      || currentTask.id !== task.id
      || currentTask.version !== task.version
      || currentTask.originChatId !== task.originChatId
      || currentTask.status !== "waiting-decision"
      || originTask?.id !== task.id
    ) {
      continue;
    }

    // Main-side projection reads the resident judge's verdicts (warmed on the
    // async snapshot path); a cache miss keeps the deterministic fallback.
    const view = normalizeOneDecision(
      confirmation,
      task.id,
      oneDecisionJudgedReadersFor(confirmation),
    );
    const row: MobileBridgeOneDecisionDto = {
      authoritativeHostRef: hostIdentity.hostId,
      canonicalTaskVersion: task.version,
      view,
    };
    if (
      !isMobileBridgeOneDecisionDto(row)
      || row.view.chatId !== confirmation.chatId
      || row.view.decisionId !== confirmation.sourceMessageId
      || row.view.createdAt !== confirmation.createdAt
      || !deviceSafeOneDecision(row)
    ) {
      continue;
    }
    const candidate = [...out, row];
    if (mobileBridgeJsonBytes(candidate) > budget) continue;
    out.push(row);
  }
  return out;
}

/**
 * An additive projection only for current multi-select questions already
 * present as a closed V1 Decision in this same snapshot. The V1 option rows
 * stay locked for older clients; V2 tells upgraded clients which exact indexes
 * the resident judgment permits as a set.
 */
export function projectMobileBridgeOneDecisionMultiSelectionsV2FromCurrent(
  decisions: readonly MobileBridgeOneDecisionDto[],
  confirmations: readonly PendingConfirmation[],
): MobileBridgeOneDecisionMultiSelectionV2Dto[] {
  const pendingByBinding = new Map(confirmations
    .filter((confirmation) => confirmation.multiSelect)
    .map((confirmation) => [
      `${confirmation.chatId}\0${confirmation.sourceMessageId}\0${confirmation.createdAt}`,
      confirmation,
    ]));
  const out: MobileBridgeOneDecisionMultiSelectionV2Dto[] = [];
  for (const decision of decisions) {
    const view = decision.view;
    const pending = pendingByBinding.get(`${view.chatId}\0${view.decisionId}\0${view.createdAt}`);
    if (!pending || !view.taskId) continue;
    const optionLabels = view.options.map((option) => option.label);
    if (
      optionLabels.length !== pending.options.length
      || new Set(optionLabels).size !== optionLabels.length
      || view.options.some((option, index) => option.index !== index || !option.label)
    ) continue;
    const selectableIndexes = oneDecisionMultiSelectableIndexes(view);
    if (selectableIndexes.length === 0) continue;
    const row: MobileBridgeOneDecisionMultiSelectionV2Dto = {
      contractVersion: ONE_DECISION_MULTI_SELECTION_CONTRACT_VERSION,
      authoritativeHostRef: decision.authoritativeHostRef,
      canonicalTaskVersion: decision.canonicalTaskVersion,
      taskId: view.taskId,
      chatId: view.chatId,
      decisionId: view.decisionId,
      createdAt: view.createdAt,
      optionLabels,
      selectableIndexes,
    };
    if (mobileBridgeJsonBytes([...out, row]) > MOBILE_BRIDGE_ONE_DECISION_MULTI_SELECTION_BYTES) continue;
    out.push(row);
  }
  return out;
}

/** Exact-bound typed answers for judged, non-authorizing questions only. */
export function projectMobileBridgeOneDecisionAnswersV3FromCurrent(
  decisions: readonly MobileBridgeOneDecisionDto[],
  confirmations: readonly PendingConfirmation[],
): MobileBridgeOneDecisionAnswerV3Dto[] {
  const pendingByBinding = new Map(confirmations.map((confirmation) => [
    `${confirmation.chatId}\0${confirmation.sourceMessageId}\0${confirmation.createdAt}`,
    confirmation,
  ]));
  const out: MobileBridgeOneDecisionAnswerV3Dto[] = [];
  for (const decision of decisions) {
    const view = decision.view;
    const pending = pendingByBinding.get(`${view.chatId}\0${view.decisionId}\0${view.createdAt}`);
    if (!pending || !view.taskId || pending.options.length !== view.options.length) continue;
    const optionLabels = view.options.map((option) => option.label);
    if (
      new Set(optionLabels).size !== optionLabels.length
      || view.options.some((option, index) => option.index !== index || !option.label)
    ) continue;
    const texts = oneDecisionJudgmentTexts(pending);
    const readiness = oneDecisionJudgedReadersFor(pending).authorityReadiness?.(texts.combined) ?? null;
    if (!oneDecisionOtherAnswerAllowed(view, readiness)) continue;
    const row: MobileBridgeOneDecisionAnswerV3Dto = {
      contractVersion: ONE_DECISION_OTHER_ANSWER_CONTRACT_VERSION,
      authoritativeHostRef: decision.authoritativeHostRef,
      canonicalTaskVersion: decision.canonicalTaskVersion,
      taskId: view.taskId,
      chatId: view.chatId,
      decisionId: view.decisionId,
      createdAt: view.createdAt,
      optionLabels,
      multiSelect: pending.multiSelect,
      selectableIndexes: pending.multiSelect ? oneDecisionMultiSelectableIndexes(view) : [],
      allowOther: true,
    };
    if (mobileBridgeJsonBytes([...out, row]) > MOBILE_BRIDGE_ONE_DECISION_ANSWER_V3_BYTES) continue;
    out.push(row);
  }
  return out;
}

/** A budget cannot strip the only owner-answer route from a visible Decision. */
export function projectMobileBridgeOneDecisionOwnerPairsFromCurrent(
  decisions: readonly MobileBridgeOneDecisionDto[],
  confirmations: readonly PendingConfirmation[],
  options: { maxBytes?: number } = {},
): {
  oneDecisions: MobileBridgeOneDecisionDto[];
  oneDecisionOwnerAnswersV4: MobileBridgeOneDecisionOwnerAnswerV4Dto[];
  omittedDecisions: MobileBridgeOneDecisionDto[];
} {
  const requestedBudget = options.maxBytes ?? MOBILE_BRIDGE_ONE_DECISION_OWNER_ANSWER_V4_BYTES;
  const budget = Number.isFinite(requestedBudget)
    ? Math.max(0, Math.min(MOBILE_BRIDGE_ONE_DECISION_OWNER_ANSWER_V4_BYTES, Math.floor(requestedBudget)))
    : 0;
  const oneDecisions: MobileBridgeOneDecisionDto[] = [];
  const oneDecisionOwnerAnswersV4: MobileBridgeOneDecisionOwnerAnswerV4Dto[] = [];
  const omittedDecisions: MobileBridgeOneDecisionDto[] = [];
  for (const decision of decisions) {
    const pending = confirmations.find((confirmation) =>
      confirmation.chatId === decision.view.chatId
      && confirmation.sourceMessageId === decision.view.decisionId);
    const row = pending ? projectOneDecisionOwnerAnswerV4(decision, pending) : null;
    if (row && mobileBridgeJsonBytes([...oneDecisionOwnerAnswersV4, row]) > budget) {
      omittedDecisions.push(decision);
      continue;
    }
    oneDecisions.push(decision);
    if (row) oneDecisionOwnerAnswersV4.push(row);
  }
  return { oneDecisions, oneDecisionOwnerAnswersV4, omittedDecisions };
}

/** Trim complete authority pairs, including their legacy read-only fallback. */
export function trimMobileBridgeDecisionMetadata(
  snapshot: MobileBridgeSnapshot,
  maxBytes = MOBILE_BRIDGE_SAFE_PAYLOAD_BYTES,
): number {
  let bytes = mobileBridgeJsonBytes(snapshot);
  while (bytes > maxBytes && snapshot.oneDecisionOwnerAnswersV4?.length) {
    const owner = snapshot.oneDecisionOwnerAnswersV4.pop()!;
    const sameBinding = (row: MobileBridgeOneDecisionDto | MobileBridgeOneDecisionMultiSelectionV2Dto | MobileBridgeOneDecisionAnswerV3Dto) => {
      const view = "view" in row ? row.view : row;
      return row.authoritativeHostRef === owner.authoritativeHostRef
        && row.canonicalTaskVersion === owner.canonicalTaskVersion
        && view.taskId === owner.taskId && view.chatId === owner.chatId
        && view.decisionId === owner.decisionId && view.createdAt === owner.createdAt;
    };
    snapshot.oneDecisions = snapshot.oneDecisions?.filter((row) => !sameBinding(row));
    snapshot.oneDecisionMultiSelectionsV2 = snapshot.oneDecisionMultiSelectionsV2?.filter((row) => !sameBinding(row));
    snapshot.oneDecisionAnswersV3 = snapshot.oneDecisionAnswersV3?.filter((row) => !sameBinding(row));
    snapshot.pendingConfirmations = snapshot.pendingConfirmations.filter((row) =>
      row.chatId !== owner.chatId || row.sourceMessageId !== owner.decisionId || row.createdAt !== owner.createdAt);
    bytes = mobileBridgeJsonBytes(snapshot);
  }
  while (bytes > maxBytes && snapshot.oneDecisionAnswersV3?.length) {
    snapshot.oneDecisionAnswersV3.pop();
    bytes = mobileBridgeJsonBytes(snapshot);
  }
  while (bytes > maxBytes && snapshot.oneDecisionMultiSelectionsV2?.length) {
    snapshot.oneDecisionMultiSelectionsV2.pop();
    bytes = mobileBridgeJsonBytes(snapshot);
  }
  return bytes;
}

interface MobileBridgeOneEvidenceProjectionOptions {
  /** Test-only aggregate budget override. Production uses the closed cap. */
  maxBytes?: number;
}

function assertOneEvidenceHostIdentity(hostIdentity: MobileBridgeHostIdentity): void {
  if (
    hostIdentity.version !== MOBILE_BRIDGE_PROTOCOL_VERSION
    || !/^host_[a-f0-9]{32}$/.test(hostIdentity.hostId)
    || !Number.isFinite(Date.parse(hostIdentity.createdAt))
  ) {
    throw new TypeError("Invalid Mobile Bridge One evidence host identity");
  }
}

function oneEvidenceBudget(requested: number | undefined, cap: number): number {
  const value = requested ?? cap;
  return Number.isFinite(value) ? Math.max(0, Math.min(cap, Math.floor(value))) : 0;
}

function exactCurrentProjectionTask(taskId: string, taskVersion: number): CanonicalTask | null {
  try {
    const task = getCanonicalTask(taskId);
    if (
      !task
      || task.id !== taskId
      || task.version !== taskVersion
      || task.status === "archived"
      || task.archivedAt !== null
    ) return null;
    return task;
  } catch {
    return null;
  }
}

function hasDuplicateBindings(values: readonly string[]): boolean {
  return new Set(values).size !== values.length;
}

/**
 * Pure Main projector used by the production state reader and contract tests.
 * An invalid state or ambiguous Task-version identity clears the aggregate.
 */
export function projectMobileBridgeOneValueClosuresFromState(
  hostIdentity: MobileBridgeHostIdentity,
  state: unknown,
  options: MobileBridgeOneEvidenceProjectionOptions = {},
): MobileBridgeOneValueClosureDto[] {
  assertOneEvidenceHostIdentity(hostIdentity);
  if (!isOneValueClosureState(state)) return [];
  if (hasDuplicateBindings(state.closures.map((record) =>
    `${record.closure.taskId}:${record.taskVersion}`,
  ))) return [];
  const budget = oneEvidenceBudget(options.maxBytes, MOBILE_BRIDGE_ONE_VALUE_CLOSURE_BYTES);
  const records = [...state.closures]
    .sort((left, right) => Date.parse(right.closure.generatedAt) - Date.parse(left.closure.generatedAt))
    .slice(0, MOBILE_BRIDGE_ONE_VALUE_CLOSURE_LIMIT);
  const out: MobileBridgeOneValueClosureDto[] = [];
  for (const record of records) {
    if (!exactCurrentProjectionTask(record.closure.taskId, record.taskVersion)) continue;
    const remaining = record.closure.remainingWork;
    const row: MobileBridgeOneValueClosureDto = {
      authoritativeHostRef: hostIdentity.hostId,
      taskId: record.closure.taskId,
      canonicalTaskVersion: record.taskVersion,
      valueClosureId: record.closure.valueClosureId,
      valueClosureVersion: record.version,
      generatedAt: record.closure.generatedAt,
      status: "ready",
      verification: {
        outcomeStatus: record.closure.outcomeStatus,
        phases: record.closure.lifecycleClaims.map((claim) => ({
          phase: claim.phase,
          status: claim.status,
          evidenceCount: claim.evidenceRefs.length,
        })),
        receiptCount: record.closure.receiptRefs.length,
        trustedEvidenceCount: record.trustedEvidenceRefs.length,
      },
      remainingWork: {
        total: remaining.length,
        pending: remaining.filter((item) => item.status === "pending").length,
        blocked: remaining.filter((item) => item.status === "blocked").length,
        notRequired: remaining.filter((item) => item.status === "not_required").length,
        userOwned: remaining.filter((item) => item.owner === "user").length,
        oneOwned: remaining.filter((item) => item.owner === "one").length,
        externalOwned: remaining.filter((item) => item.owner === "external").length,
      },
    };
    if (!isMobileBridgeOneValueClosureDto(row)) continue;
    const candidate = [...out, row];
    if (mobileBridgeJsonBytes(candidate) > budget) return [];
    out.push(row);
  }
  return out;
}

export function projectMobileBridgeOneValueClosures(
  hostIdentity: MobileBridgeHostIdentity,
  options: MobileBridgeOneEvidenceProjectionOptions = {},
): MobileBridgeOneValueClosureDto[] {
  try {
    return projectMobileBridgeOneValueClosuresFromState(
      hostIdentity,
      getOneValueClosureState(),
      options,
    );
  } catch {
    return [];
  }
}

export function projectMobileBridgeOneExperienceReuseFromState(
  hostIdentity: MobileBridgeHostIdentity,
  state: unknown,
  options: MobileBridgeOneEvidenceProjectionOptions = {},
): MobileBridgeOneExperienceReuseDto[] {
  assertOneEvidenceHostIdentity(hostIdentity);
  if (!isOneExperienceReuseState(state)) return [];
  if (hasDuplicateBindings(state.receipts.map((record) =>
    `${record.receipt.taskId}:${record.receipt.taskVersion}:${record.receipt.runId}`,
  ))) return [];
  const budget = oneEvidenceBudget(options.maxBytes, MOBILE_BRIDGE_ONE_EXPERIENCE_REUSE_BYTES);
  const records = [...state.receipts]
    .sort((left, right) => Date.parse(right.receipt.createdAt) - Date.parse(left.receipt.createdAt))
    .slice(0, MOBILE_BRIDGE_ONE_EXPERIENCE_REUSE_LIMIT);
  const out: MobileBridgeOneExperienceReuseDto[] = [];
  for (const record of records) {
    if (!exactCurrentProjectionTask(record.receipt.taskId, record.receipt.taskVersion)) continue;
    const row: MobileBridgeOneExperienceReuseDto = {
      authoritativeHostRef: hostIdentity.hostId,
      taskId: record.receipt.taskId,
      canonicalTaskVersion: record.receipt.taskVersion,
      reuseReceiptId: record.receipt.reuseReceiptId,
      reuseReceiptVersion: record.version,
      valueClosureId: record.receipt.valueClosureId,
      valueClosureVersion: record.receipt.valueClosureVersion,
      createdAt: record.receipt.createdAt,
      reuseStatus: "approved_experience_reused",
      comparisonStatus: "not_yet_measured",
      improvementClaimed: false,
      reusedAssetCount: record.receipt.assetBindings.length,
      sourceTaskCount: new Set(record.receipt.assetBindings.map((binding) => binding.sourceTaskId)).size,
      scopes: [...new Set(record.receipt.assetBindings.map((binding) => binding.scope))].sort(),
    };
    if (!isMobileBridgeOneExperienceReuseDto(row)) continue;
    const candidate = [...out, row];
    if (mobileBridgeJsonBytes(candidate) > budget) return [];
    out.push(row);
  }
  return out;
}

export function projectMobileBridgeOneExperienceReuse(
  hostIdentity: MobileBridgeHostIdentity,
  options: MobileBridgeOneEvidenceProjectionOptions = {},
): MobileBridgeOneExperienceReuseDto[] {
  try {
    return projectMobileBridgeOneExperienceReuseFromState(
      hostIdentity,
      getOneExperienceReuseState(),
      options,
    );
  } catch {
    return [];
  }
}

function improvementMetric(
  state: OneImprovementProofState,
  proofId: string,
  changeRef: string,
): MobileBridgeOneImprovementMetricDto | null {
  const record = state.proofs.find((item) => item.proof.improvementProofId === proofId);
  const change = record?.proof.changes.find((item) => item.changeRef === changeRef);
  if (!change) return null;
  if (change.evidenceType === "measured") {
    return {
      type: "measured",
      changeKind: change.kind,
      baseline: change.baseline,
      current: change.current,
      unit: change.unit,
      comparisonDirection: change.comparisonDirection,
    };
  }
  if (change.evidenceType === "estimate") {
    return {
      type: "estimate",
      changeKind: change.kind,
      value: change.estimate.value,
      unit: change.estimate.unit,
    };
  }
  return {
    type: "qualitative",
    changeKind: change.kind,
    baselineRefCount: change.baselineRefs.length,
    currentRefCount: change.currentRefs.length,
  };
}

function deviceSafeImprovementMetric(metric: MobileBridgeOneImprovementMetricDto): boolean {
  if (metric.type === "qualitative") return true;
  return sanitizeMobileBridgeText(metric.unit, Buffer.byteLength(metric.unit, "utf8") + 64) === metric.unit;
}

/**
 * Project verified proof records only. Current, baseline, and reused-asset
 * source Tasks must still match the exact persisted versions and be unarchived.
 */
export function projectMobileBridgeOneImprovementProofsFromState(
  hostIdentity: MobileBridgeHostIdentity,
  state: unknown,
  options: MobileBridgeOneEvidenceProjectionOptions = {},
): MobileBridgeOneImprovementProofDto[] {
  assertOneEvidenceHostIdentity(hostIdentity);
  if (!isOneImprovementProofState(state)) return [];
  if (hasDuplicateBindings(state.proofs.map((record) =>
    `${record.proof.taskId}:${record.currentTaskVersion}`,
  ))) return [];
  const budget = oneEvidenceBudget(options.maxBytes, MOBILE_BRIDGE_ONE_IMPROVEMENT_PROOF_BYTES);
  const records = [...state.proofs]
    .sort((left, right) => Date.parse(right.proof.generatedAt) - Date.parse(left.proof.generatedAt))
    .slice(0, MOBILE_BRIDGE_ONE_IMPROVEMENT_PROOF_LIMIT);
  const out: MobileBridgeOneImprovementProofDto[] = [];
  for (const record of records) {
    if (!exactCurrentProjectionTask(record.proof.taskId, record.currentTaskVersion)) continue;
    if (record.baselineTasks.some((item) => !exactCurrentProjectionTask(item.taskId, item.taskVersion))) continue;
    if (record.assetBindings.some((item) =>
      !exactCurrentProjectionTask(item.sourceTaskId, item.sourceTaskVersion)
      || item.currentTaskId !== record.proof.taskId
      || item.currentTaskVersion !== record.currentTaskVersion,
    )) continue;
    const comparisons: MobileBridgeOneImprovementProofDto["comparisons"] = [];
    let invalid = false;
    for (const comparison of record.comparisons) {
      const metric = improvementMetric(state, record.proof.improvementProofId, comparison.changeRef);
      if (
        !metric
        || !deviceSafeImprovementMetric(metric)
        || comparison.currentTaskId !== record.proof.taskId
        || comparison.currentTaskVersion !== record.currentTaskVersion
        || comparison.receiptRefs.length > 32
        || comparison.evidenceRefs.length > 32
      ) {
        invalid = true;
        break;
      }
      comparisons.push({
        comparisonRef: comparison.comparisonRef,
        baselineTaskId: comparison.baselineTaskId,
        baselineTaskVersion: comparison.baselineTaskVersion,
        currentTaskVersion: comparison.currentTaskVersion,
        evidenceType: comparison.evidenceType,
        result: comparison.result,
        receiptRefs: [...comparison.receiptRefs],
        evidenceCount: comparison.evidenceRefs.length,
        metric,
      });
    }
    if (invalid) continue;
    const row: MobileBridgeOneImprovementProofDto = {
      authoritativeHostRef: hostIdentity.hostId,
      taskId: record.proof.taskId,
      canonicalTaskVersion: record.currentTaskVersion,
      improvementProofId: record.proof.improvementProofId,
      improvementProofVersion: record.version,
      generatedAt: record.proof.generatedAt,
      status: "verified",
      compoundingStep: record.proof.compoundingStep,
      attributionStatus: record.proof.attributionStatus,
      reusedAssets: record.assetBindings.map((binding) => ({
        assetId: binding.assetId,
        assetVersion: binding.assetVersion,
        assetKind: binding.assetKind,
        sourceTaskId: binding.sourceTaskId,
        sourceTaskVersion: binding.sourceTaskVersion,
      })),
      comparisons,
    };
    if (!isMobileBridgeOneImprovementProofDto(row)) continue;
    const candidate = [...out, row];
    if (mobileBridgeJsonBytes(candidate) > budget) return [];
    out.push(row);
  }
  return out;
}

export function projectMobileBridgeOneImprovementProofs(
  hostIdentity: MobileBridgeHostIdentity,
  options: MobileBridgeOneEvidenceProjectionOptions = {},
): MobileBridgeOneImprovementProofDto[] {
  try {
    reconcileOneImprovementProofs();
    return projectMobileBridgeOneImprovementProofsFromState(
      hostIdentity,
      getOneImprovementProofState(),
      options,
    );
  } catch {
    return [];
  }
}

/** DESKTOP_MOBILE_BRIDGE: Automation prompts, graphs, triggers, and credentials stay on Desktop. */
/**
 * 표시용 스케줄 문장. 구조화 `scheduleSpec` 이 정본이고, 없을 때만 레거시
 * `scheduleHuman` 문자열을 해석한다.
 */
function scheduleSentence(automation: Automation, locale: "ko" | "en"): string {
  // 투영은 한 행 때문에 던지면 안 된다. 여기서 예외가 나면 스냅샷이 통째로
  // 만들어지지 않아 **폰이 아무것도 못 받는다** — 일정 한 줄보다 훨씬 큰 손해다.
  try {
    const spec = automation.scheduleSpec;
    if (spec) return describeSchedule(spec, locale);
    return humanizeScheduleLabel(automation.scheduleHuman, locale);
  } catch {
    return locale === "ko" ? "알 수 없음" : "Unknown";
  }
}

/** 이 자동화의 cron 원문(있을 때만). 부가 정보 칸에만 쓴다. */
function scheduleCronExpression(automation: Automation): string | null {
  const spec = automation.scheduleSpec;
  if (spec && spec.kind === "cron") {
    return typeof spec.expr === "string" && spec.expr.trim() ? spec.expr.trim() : null;
  }
  const legacy = typeof automation.scheduleHuman === "string"
    ? automation.scheduleHuman.trim()
    : "";
  // 레거시 라벨이 `cron:` 접두사를 달고 있는 경우도 실제로 저장돼 있다.
  const bare = legacy.startsWith("cron:") ? legacy.slice(5).trim() : legacy;
  return describeCronExpression(bare, "en") ? bare : null;
}

/** An automation's phone row said only the id of who does it, and the phone had nothing else to show in the place of the name. */
function automationTargetName(automation: Automation): { targetName?: string; targetNameEn?: string } {
  let pair: NamePair | null | undefined;
  if (automation.targetType === "hub") pair = { name: automation.targetId, nameEn: automation.targetId };
  else if (automation.targetType === "agent") pair = projectAgentNamePairs([automation.targetId]).get(automation.targetId);
  else try { const firm = getFirm(automation.targetId); pair = firm && { name: firm.name, nameEn: firm.nameEn?.trim() || firm.name }; } catch { pair = null; }
  if (!pair?.name) return {};
  const targetName = displayText(pair.name, 512), { nameEn } = nameEnField(targetName, displayText(pair.nameEn, 512));
  return { targetName, ...(nameEn ? { targetNameEn: nameEn } : {}) };
}

export function projectMobileBridgeAutomation(
  automation: Automation,
): MobileBridgeAutomationDto {
  const latestRun = listRunHistory(automation.id, 1)[0];
  const liveRunState = getAutomationLiveRunState(automation.id);
  const runId = getAutomationLiveRunId(automation.id);
  // Use the same presentation as Desktop. Completion, result quality and an
  // owner request remain separate; the raw historical verdict must reach Mobile.
  const latestPresentation = latestRun ? automationRunPresentation(latestRun) : null;
  const latestNeedsAttention = latestPresentation?.requiresAttention ?? false;
  return {
    id: automation.id,
    name: displayText(automation.name, 1_024),
    scheduleHuman: displayText(automation.scheduleHuman, 1_024),
    // 사람이 읽을 문구를 두 로케일 다 보낸다. 폰은 EN·KO 를 런타임에 바꾼다.
    //
    // **구조화 spec 이 있으면 그것이 정본이다.** scheduleHuman 은 레거시 미러라
    // `cron:*/20 * * * *`, `daily-09:00`, `every-10m` 같은 토큰이 그대로 들어
    // 있고, 그걸 사람 문장이라고 폰에 보내면 화면에 토큰이 뜬다 — 고치려던 바로
    // 그 증상이다. spec 이 없을 때만 레거시 문자열을 해석한다.
    scheduleHumanKo: displayText(scheduleSentence(automation, "ko"), 1_024),
    scheduleHumanEn: displayText(scheduleSentence(automation, "en"), 1_024),
    // cron 원문은 부가 정보로만. 이게 제목 자리에 있으면 일반 사용자는 못 읽는다.
    ...(scheduleCronExpression(automation)
      ? { scheduleCron: displayText(scheduleCronExpression(automation)!, 256) }
      : {}),
    targetType: automation.targetType,
    targetId: automation.targetId,
    ...automationTargetName(automation),
    enabled: automation.enabled,
    createdBy: automation.createdBy,
    createdAt: automation.createdAt,
    lastRunAt: automation.lastRunAt,
    nextRunAt: automation.nextRunAt,
    timezone: automation.timezone ?? null,
    triggerType: automation.triggerType ?? "schedule",
    toolMode: automation.toolMode ?? "auto",
    hubMode: automation.hubMode ?? "hub-allowed",
    runId,
    runState: liveRunState ?? (latestRun == null
      ? "unknown"
      : latestNeedsAttention
        ? "failed"
        : latestRun.status === "ok"
          ? "completed"
          : "idle"),
    lastError: liveRunState != null || !latestNeedsAttention
      ? null
      : latestRun?.status === "partial"
        ? "automation_partial"
        : latestRun?.status === "blocked"
          ? "automation_blocked"
          : latestRun?.status === "needs_input"
            ? "automation_needs_input"
            : "automation_failed",
    ...(latestRun && latestPresentation ? { latestRun: {
      runId: latestRun.id,
      status: latestRun.status,
      outcome: latestRun.outcome ?? null,
      ...latestPresentation,
    } } : {}),
    graph: automation.graph
      ? {
          nodes: automation.graph.nodes.slice(0, 160).map((node) => {
            // Graphs written before positions became required can still be
            // present in a retained Desktop profile. One malformed visual
            // coordinate must not abort the authenticated Mobile snapshot.
            const x = node.position?.x;
            const y = node.position?.y;
            return {
              id: displayText(node.id, 160),
              type: node.type,
              label: displayText(node.label || node.type, 160),
              x: typeof x === "number" && Number.isFinite(x) ? x : 0,
              y: typeof y === "number" && Number.isFinite(y) ? y : 0,
            };
          }),
          edges: automation.graph.edges.slice(0, 320).map((edge) => ({
            id: displayText(edge.id, 160),
            source: displayText(edge.source, 160),
            target: displayText(edge.target, 160),
            label: optionalDisplayText(edge.sourceHandle, 80),
          })),
        }
      : null,
    runtimeSelection: automation.runtimeSelection
      ? projectMobileBridgeRuntimeSelection(automation.runtimeSelection)
      : null,
    // DESKTOP_MOBILE_BRIDGE: promptTemplate, node config, webhook token, fs path,
    // and poll-source configuration remain on the Desktop.
  };
}

function automationsDto(): MobileBridgeAutomationDto[] {
  return listAutomations().map(projectMobileBridgeAutomation);
}

/** DESKTOP_MOBILE_BRIDGE: Runtime source paths and credential locators are intentionally omitted. */
function runtimeCredentialUnavailable(runtime: RuntimeStatus): boolean {
  // Keep this adapter buildable against an older shared/types snapshot while
  // the credential-access field rolls out additively.
  const access = (
    runtime as RuntimeStatus & { credentialAccess?: { status?: string } }
  ).credentialAccess;
  return access?.status === "unavailable";
}

/**
 * The model an engine runs when no model is picked, named the way this computer's own model chip names it
 * (renderer `runtimeEffectiveModelId` / `runtimeModelDisplayLabel`): the engine's settings-file model, else the
 * model its last run reported, looked up in the engine's model list for the label. Engines that always need an
 * explicit model, and ACP agents (their last-run record is per kind, not per agent), have no such default; an
 * engine with no recorded value yields nothing rather than a guess.
 */
function runtimeDefaultModelFields(runtime: RuntimeStatus): { defaultModel?: string; defaultModelLabel?: string } {
  if (runtime.kind === "acp" || !runtimeUsesEngineModelSetting(runtime.kind)) return {};
  const id = runtime.cliDefaultModel?.trim() || runtime.observedDefaultModel?.trim();
  if (!id) return {};
  const row = cliModels(runtime.kind).find((option) => option.id === id || option.resolvedId === id);
  return {
    defaultModel: displayText(id, 160),
    defaultModelLabel: displayText((row && row.label !== row.id ? row.label : null) ?? runtime.modelLabels?.[id] ?? modelDisplayName(runtime, id) ?? id, 256),
  };
}

/**
 * The listed models that have a name or a version link (`MobileBridgeRuntimeDto.modelOptions`). A model nobody names is left out: the
 * phone shows its id. Two ids under one name keep the id beside it, except an alias and its exact versions, which the phone tells apart.
 */
function runtimeModelOptions(runtime: RuntimeStatus): MobileBridgeModelOptionDto[] {
  const choices = new Map(cliModelChoices(runtime.kind).map((option) => [option.id, option] as const));
  const rows = (runtime.availableModels ?? []).filter((id): id is string => typeof id === "string").slice(0, 100).map((id) => {
    const option = choices.get(id);
    const name = option && option.label !== id ? option.label : modelDisplayName(runtime, id) ?? id;
    return { id, name, versionOf: option?.versionOf, resolvesTo: option?.versionOf ? undefined : option?.resolvedId };
  });
  const shared = new Set(rows.filter((row, at) => !row.versionOf && rows.findIndex((other) => !other.versionOf && other.name === row.name) !== at).map((row) => row.name));
  return rows.filter((row) => row.name !== row.id || row.versionOf || row.resolvesTo).map((row) => ({
    id: displayText(row.id, 512),
    label: displayText(!row.versionOf && row.name !== row.id && shared.has(row.name) ? `${row.name} (${row.id})` : row.name, 256),
    ...(row.versionOf ? { versionOf: displayText(row.versionOf, 160) } : {}),
    ...(row.resolvesTo ? { resolvesTo: displayText(row.resolvesTo, 512) } : {}),
  }));
}

/**
 * Effort levels by model, for every runtime that says them per model (Codex, Claude Code, Grok, the APIs), not Codex alone. A model
 * without an entry takes the runtime's own `efforts`; an empty list says it takes none.
 */
function runtimeModelEfforts(runtime: RuntimeStatus): Record<string, string[]> {
  return Object.fromEntries((runtime.availableModels ?? []).slice(0, 100).flatMap((model) => {
    const levels = runtime.allocationModelProfiles?.[model]?.efforts;
    return levels ? [[displayText(model, 512), levels.slice(0, 20).map((level) => displayText(level, 160))]] : [];
  }));
}

export function projectMobileBridgeRuntimes(
  runtimes: readonly RuntimeStatus[],
): MobileBridgeRuntimeDto[] {
  return runtimes.map((runtime) => {
    const modelOptions = runtimeModelOptions(runtime);
    const versions = new Set(modelOptions.filter((option) => option.versionOf).map((option) => option.id));
    return {
    kind: runtime.kind,
    backend: runtime.backend,
    acpAgentId: runtime.kind === "acp" ? runtime.acpAgentId ?? null : null,
    label: runtime.label ? displayText(runtime.label, 256) : null,
    version: runtime.version,
    active: runtime.active,
    ...(runtimeCredentialUnavailable(runtime)
      ? { credentialUnavailable: true }
      : {}),
    // The sign-in mark of the owner's own detect (detect.ts): a runtime that cannot run until the owner signs in again. A fact, no
    // message and no time (nothing the phone has to show beyond "needs sign-in").
    ...(runtime.signInRequired ? { signInRequired: true, ...(phoneSignInOffered(runtime.kind) ? { signInFromPhone: true } : {}) } : {}),
    ...runtimeDefaultModelFields(runtime),
    model: runtime.model ?? null,
    effort: runtime.effort ?? null,
    efforts: (runtime.efforts ?? []).slice(0, 20).map((effort) => ({
      id: displayText(effort.id, 160),
      label: displayText(effort.label, 256),
    })),
    ...(runtime.allocationModelProfiles ? { modelEfforts: runtimeModelEfforts(runtime) } : {}),
    availableModels: (runtime.availableModels ?? [])
      .filter((model): model is string => typeof model === "string" && !versions.has(model))
      .slice(0, 100)
      .map((model) => displayText(model, 512)),
    ...(modelOptions.length > 0 ? { modelOptions } : {}),
    longContextEnabled: runtime.longContextEnabled === true,
    // DESKTOP_MOBILE_BRIDGE: source may be an absolute CLI path or provider
    // locator and is intentionally omitted.
    };
  });
}

/** Runtime source paths are Desktop-only; Mobile receives only executable choices. */
export function projectMobileBridgeRuntimeSelection(
  selection: RuntimeSelection,
): MobileBridgeRuntimeSelectionDto {
  return {
    kind: selection.kind,
    backend: selection.backend ?? null,
    acpAgentId: selection.kind === "acp" ? selection.acpAgentId ?? null : null,
    label: selection.label ? displayText(selection.label, 256) : null,
    model: selection.model ?? null,
    effort: selection.effort ?? null,
    longContext: selection.longContext === true,
    role: selection.role === "worker" ? "worker" : "orchestrator",
    inherit: selection.inherit === true,
  };
}

export function projectMobileBridgeRuntimeRolePool(
  state: RuntimeRolePoolState,
): MobileBridgeRuntimeRolePoolDto {
  // 모바일 DTO 의 role 은 대화 역할 둘뿐이다(shared/runtime-roles.ts mobileEditable).
  // 멀티모달 행이 들어오면 그것은 계약 위반이므로 조용히 넘기지 않고 걸러 낸다.
  const conversationalRole = (role: RuntimeRole): "orchestrator" | "worker" | null =>
    role === "orchestrator" || role === "worker" ? role : null;
  const member = (item: RuntimeRolePoolState["members"]["orchestrator"][number]): MobileBridgeRuntimeRoleMemberDto | null => {
    const role = conversationalRole(item.role);
    if (!role) return null;
    return {
    role,
    position: item.position,
    selection: projectMobileBridgeRuntimeSelection(item.selection),
    updatedAt: item.updatedAt,
    };
  };
  const pick = (item: NonNullable<RuntimeRolePoolState["picks"]["orchestrator"]>): MobileBridgeRuntimeRolePoolPickDto | null => {
    const role = conversationalRole(item.role);
    if (!role) return null;
    return {
    role,
    selection: projectMobileBridgeRuntimeSelection(item.selection),
    position: item.position,
    inherited: item.inherited,
    skipped: item.skipped.map((entry) => ({
      position: entry.position,
      kind: entry.kind,
      model: entry.model,
      reason: entry.reason,
    })),
    };
  };
  const orchestratorPick = state.picks.orchestrator ? pick(state.picks.orchestrator) : null;
  const workerPick = state.picks.worker ? pick(state.picks.worker) : null;
  return {
    members: {
      orchestrator: state.members.orchestrator.map(member).filter((m): m is MobileBridgeRuntimeRoleMemberDto => m !== null),
      worker: state.members.worker.map(member).filter((m): m is MobileBridgeRuntimeRoleMemberDto => m !== null),
    },
    picks: {
      ...(orchestratorPick ? { orchestrator: orchestratorPick } : {}),
      ...(workerPick ? { worker: workerPick } : {}),
    },
  };
}

interface MobileBridgeOneEvidenceSnapshotRows {
  valueClosures: MobileBridgeOneValueClosureDto[];
  experienceReuseReceipts: MobileBridgeOneExperienceReuseDto[];
  improvementProofs: MobileBridgeOneImprovementProofDto[];
  ecosystemSuggestions: OneMobileEcosystemSuggestionV1[];
}

/**
 * Preserve the exact reference closure of the bounded Task projection already
 * selected for this snapshot. Evidence never pulls an older Task across the
 * bridge, and a Closure-dependent row is omitted when its Closure was omitted.
 */
export function bindOneEvidenceToSnapshotTasks(
  taskProjections: readonly AgentlasOneTaskProjectionV1[],
  rows: MobileBridgeOneEvidenceSnapshotRows,
): MobileBridgeOneEvidenceSnapshotRows {
  const taskBinding = (hostId: string, taskId: string, taskVersion: number): string =>
    `${hostId}\0${taskId}\0${taskVersion}`;
  const closureBinding = (
    hostId: string,
    taskId: string,
    taskVersion: number,
    closureId: string,
    closureVersion: number,
  ): string => `${taskBinding(hostId, taskId, taskVersion)}\0${closureId}\0${closureVersion}`;
  const emittedTasks = new Set(taskProjections.map((task) => taskBinding(
    task.sync.authoritativeHostRef,
    task.taskId,
    task.canonicalVersion,
  )));
  const valueClosures = rows.valueClosures.filter((row) => emittedTasks.has(taskBinding(
    row.authoritativeHostRef,
    row.taskId,
    row.canonicalTaskVersion,
  )));
  const emittedClosures = new Set(valueClosures.map((row) => closureBinding(
    row.authoritativeHostRef,
    row.taskId,
    row.canonicalTaskVersion,
    row.valueClosureId,
    row.valueClosureVersion,
  )));
  const hasTask = (row: {
    authoritativeHostRef: string;
    taskId: string;
    canonicalTaskVersion: number;
  }): boolean => emittedTasks.has(taskBinding(
    row.authoritativeHostRef,
    row.taskId,
    row.canonicalTaskVersion,
  ));

  return {
    valueClosures,
    experienceReuseReceipts: rows.experienceReuseReceipts.filter((row) =>
      hasTask(row) && emittedClosures.has(closureBinding(
        row.authoritativeHostRef,
        row.taskId,
        row.canonicalTaskVersion,
        row.valueClosureId,
        row.valueClosureVersion,
      )),
    ),
    improvementProofs: rows.improvementProofs.filter(hasTask),
    ecosystemSuggestions: rows.ecosystemSuggestions.filter((row) =>
      emittedTasks.has(taskBinding(
        row.authoritativeHostRef,
        row.originTask.taskId,
        row.originTask.taskVersion,
      )) && emittedClosures.has(closureBinding(
        row.authoritativeHostRef,
        row.originTask.taskId,
        row.originTask.taskVersion,
        row.originTask.valueClosureId,
        row.originTask.valueClosureVersion,
      )),
    ),
  };
}

/** DESKTOP_MOBILE_BRIDGE: Usage projection carries quota state, never provider credentials. */
export function projectMobileBridgeUsage(
  usage: UsageSnapshot,
): MobileBridgeUsageProviderDto[] {
  return usage.providers.map((provider) => ({
    provider: provider.provider,
    backend: provider.backend ?? null,
    label: provider.label,
    status: provider.status,
    fetchedAt: provider.fetchedAt,
    error:
      provider.error === "local_estimate"
        ? "local_estimate"
        : provider.status === "error"
          ? "unavailable"
          : null,
    accountFingerprint:
      typeof provider.accountFingerprint === "string" && /^[a-f0-9]{16}$/.test(provider.accountFingerprint)
        ? provider.accountFingerprint
        : null,
    windows: provider.windows.map((window) => ({
      id: window.id,
      label: window.label,
      kind: window.kind,
      usedPercent: Math.max(0, Math.min(100, window.usedPercent)),
      resetAt: window.resetAt ?? null,
      windowDurationMins: window.windowDurationMins ?? null,
      limitId: window.limitId ?? null,
      limitName: window.limitName ?? null,
      model: window.model ?? null,
      used: window.used ?? null,
      limit: window.limit ?? null,
      unit: window.unit ?? null,
    })),
  }));
}

/** Decision fields of one snapshot, projected from one read of pending confirmations. */
function projectSnapshotDecisionFields(
  hostIdentity: MobileBridgeHostIdentity,
  pendingConfirmations: readonly PendingConfirmation[],
  now: Date | undefined,
) {
  const projected = projectMobileBridgeOneDecisionsFromCurrent(hostIdentity, pendingConfirmations, { now });
  const { oneDecisions, oneDecisionOwnerAnswersV4, omittedDecisions } = projectMobileBridgeOneDecisionOwnerPairsFromCurrent(
    projected, pendingConfirmations,
  );
  return {
    oneDecisions,
    oneDecisionMultiSelectionsV2: projectMobileBridgeOneDecisionMultiSelectionsV2FromCurrent(oneDecisions, pendingConfirmations),
    oneDecisionAnswersV3: projectMobileBridgeOneDecisionAnswersV3FromCurrent(oneDecisions, pendingConfirmations),
    oneDecisionOwnerAnswersV4,
    pendingConfirmations: projectMobileBridgeConfirmations(pendingConfirmations.filter((pending) =>
      !omittedDecisions.some((decision) => decision.view.chatId === pending.chatId
        && decision.view.decisionId === pending.sourceMessageId && decision.view.createdAt === pending.createdAt))),
  };
}

/**
 * The parts of a snapshot that may take up to INITIAL_PROJECTION_BUDGET_MS. They are read before anything that says what is going on now:
 * the running chats and the open cards used to be read first and sent after this wait, so a turn that began meanwhile went out as idle
 * (the phone's running mark and Stop went away for up to 2 s) and a new card was missing.
 */
export function loadMobileBridgeSlowFields(forceUsageRefresh = false) {
  const usage = getUsageSnapshot(forceUsageRefresh ? { force: true } : undefined);
  const known = forceUsageRefresh ? null : lastUsageSnapshot();
  return Promise.all([
    settleInitialProjectionWithin("runtime", detectRuntimes(), []),
    settleInitialProjectionWithin("usage", usage, known ?? ({ providers: [], fetchedAt: Date.now() } satisfies UsageSnapshot),
      known ? KNOWN_USAGE_BUDGET_MS : undefined),
    settleInitialProjectionWithin("environment", listEnvKeys(), [] as string[]),
    settleInitialProjectionWithin("cloud shelf", listMyAgentsCached(), []),
  ]);
}

export async function projectMobileBridgeSnapshot(
  options: MobileBridgeProjectionOptions,
): Promise<MobileBridgeSnapshot> {
  if (
    options.hostIdentity.version !== MOBILE_BRIDGE_PROTOCOL_VERSION ||
    !/^host_[a-f0-9]{32}$/.test(options.hostIdentity.hostId) ||
    !Number.isFinite(Date.parse(options.hostIdentity.createdAt))
  ) {
    throw new Error("Invalid Mobile Bridge host identity");
  }
  if (!options.displayName.trim()) throw new Error("Mobile Bridge display name is required");
  const activeChatIds = [...new Set(options.activeChatIds ?? [])];
  const activeSet = new Set(activeChatIds);
  const maxMessages = Math.max(1, Math.min(200, Math.floor(options.maxMessagesPerChat ?? 200)));
  const [runtimes, usage, presentEnvKeys, cloudListings] = options.slowFields ?? await loadMobileBridgeSlowFields(options.forceUsageRefresh);
  const taskProjectionRuntime = createOneTaskProjectionRuntime({
    getAuthoritySnapshot: ({ taskId }) => {
      const task = getCanonicalTask(taskId);
      if (!task) return null;
      const executionAuthorityAvailable = Boolean(task.originChatId && getChat(task.originChatId));
      return {
        connection: "online" as const,
        lastSyncedAt: task.updatedAt,
        authoritativeHostRef: options.hostIdentity.hostId,
        executionAuthorityAvailable,
        mutationMode: executionAuthorityAvailable ? "direct" as const : "read_only" as const,
      };
    },
  });
  const projectedTasks = taskProjectionRuntime.listProjections({
    surface: "mobile",
    mode: "summary",
    limit: 20,
  });
  // 수락 목록을 후보마다 통째로 다시 직렬화하지 않도록 바이트 합만 굴린다.
  const taskProjectionBudget = Math.floor(MOBILE_BRIDGE_SAFE_PAYLOAD_BYTES / 2);
  const taskProjections: typeof projectedTasks = [];
  let taskProjectionBytes = 2;
  for (const projection of projectedTasks) {
    const itemBytes = mobileBridgeJsonBytes(projection) + (taskProjections.length > 0 ? 1 : 0);
    if (taskProjectionBytes + itemBytes > taskProjectionBudget) continue;
    taskProjections.push(projection);
    taskProjectionBytes += itemBytes;
  }
  // Read once so the legacy DTO and Main-normalized Decision projection cannot
  // describe different pending-message generations inside one snapshot.
  const pendingConfirmations = listPendingConfirmations();
  // A missing verdict projects immediately as the existing fail-closed locked
  // card. Resident judgment runs after this turn and publishes one ordinary
  // store-change event only when the complete decision verdict is ready.
  deferPrejudgeOneDecisions(
    pendingConfirmations.slice(0, MOBILE_BRIDGE_ONE_DECISION_LIMIT),
  );
  const decisions = projectSnapshotDecisionFields(options.hostIdentity, pendingConfirmations, options.now);
  const boundOneEvidence = bindOneEvidenceToSnapshotTasks(taskProjections, {
    valueClosures: projectMobileBridgeOneValueClosures(options.hostIdentity),
    experienceReuseReceipts: projectMobileBridgeOneExperienceReuse(options.hostIdentity),
    improvementProofs: projectMobileBridgeOneImprovementProofs(options.hostIdentity),
    ecosystemSuggestions: projectOneMobileEcosystemSuggestions(
      options.hostIdentity.hostId,
      options.now ?? new Date(),
    ),
  });
  const fullMemoryMap = (() => {
    try {
      return getOneMemoryMap();
    } catch {
      return null;
    }
  })();
  const memoryNodes = [...(fullMemoryMap?.nodes ?? [])]
    .sort((left, right) => right.density - left.density || left.id.localeCompare(right.id))
    .slice(0, 900);
  const memoryNodeIds = new Set(memoryNodes.map((node) => node.id));
  const memoryEdges = (fullMemoryMap?.edges ?? [])
    .filter((edge) => memoryNodeIds.has(edge.from) && memoryNodeIds.has(edge.to))
    .slice(0, 1_800);
  const snapshot: MobileBridgeSnapshot = {
    schemaVersion: MOBILE_BRIDGE_PROTOCOL_VERSION,
    generatedAt: (options.now ?? new Date()).toISOString(),
    host: hostDto(options),
    runtimes: projectMobileBridgeRuntimes(runtimes),
    agents: agentsDto(new Set(presentEnvKeys), cloudListings),
    firms: firmsDto(),
    projects: projectsDto(),
    chats: chatsDto(activeSet, options.activeRuntimeSelections),
    messages: {},
    pendingConfirmations: decisions.pendingConfirmations,
    pendingBrowserApprovals: [...(options.pendingBrowserApprovals ?? [])],
    pendingToolApprovals: [...(options.pendingToolApprovals ?? [])],
    ...(options.expiredToolApprovalIds?.length ? { expiredToolApprovals: options.expiredToolApprovalIds.map((id) => ({ id, outcome: "expired" as const })) } : {}),
    pendingUserInputs: [...(options.pendingUserInputs ?? [])],
    automations: automationsDto(),
    usage: projectMobileBridgeUsage(usage),
    activeChatIds,
    taskProjections,
    oneDecisions: decisions.oneDecisions,
    canonicalQuestionDecisionsV1: projectMobileCanonicalQuestionDecisions(options.hostIdentity.hostId,pendingConfirmations),
    oneDecisionMultiSelectionsV2: decisions.oneDecisionMultiSelectionsV2,
    oneDecisionAnswersV3: decisions.oneDecisionAnswersV3,
    oneDecisionOwnerAnswersV4: decisions.oneDecisionOwnerAnswersV4,
    oneValueClosures: boundOneEvidence.valueClosures,
    oneExperienceReuseReceipts: boundOneEvidence.experienceReuseReceipts,
    oneImprovementProofs: boundOneEvidence.improvementProofs,
    oneEcosystemSuggestions: boundOneEvidence.ecosystemSuggestions,
    oneProfile: projectMobileBridgeOneProfile(getOneProfile()),
    oneBriefing: projectMobileBridgeOneBriefing(getOneBriefingSnapshot({ now: options.now })),
    ...(fullMemoryMap ? { oneMemoryMap: {
      contractVersion: fullMemoryMap.contractVersion,
      generatedAt: fullMemoryMap.generatedAt,
      sourceRevision: fullMemoryMap.sourceRevision,
      clusterCount: fullMemoryMap.clusterCount,
      totalNodeCount: fullMemoryMap.nodes.length,
      totalEdgeCount: fullMemoryMap.edges.length,
      truncated: memoryNodes.length < fullMemoryMap.nodes.length || memoryEdges.length < fullMemoryMap.edges.length,
      nodes: memoryNodes.map((node) => ({
        id: node.id,
        kind: node.kind,
        scope: node.scope,
        projectSlug: node.projectSlug,
        x: node.x,
        y: node.y,
        density: node.density,
        // Counts only. Content, embeddings, and raw evidence never cross.
        relationCount: node.relationCount,
        evidenceCount: node.evidenceCount,
      })),
      edges: memoryEdges.map((edge) => ({ from: edge.from, to: edge.to, relation: edge.relation })),
    } } : {}),
    pairingVerificationTasks: listPairingVerificationTasks(options.hostIdentity.hostId).map((task) => ({
      hostId: options.hostIdentity.hostId,
      taskId: task.id,
      taskVersion: task.version,
      updatedAt: task.updatedAt,
    })),
  };
  const baseBytes = trimMobileBridgeDecisionMetadata(snapshot);
  if (baseBytes > MOBILE_BRIDGE_SAFE_PAYLOAD_BYTES) {
    throw new Error("Mobile Bridge snapshot metadata exceeds the safe wire budget");
  }
  snapshot.messages = await messagesDto(
    options.includeMessagesForChatIds ?? [],
    maxMessages,
    MOBILE_BRIDGE_SAFE_PAYLOAD_BYTES - baseBytes,
  );
  if (mobileBridgeJsonBytes(snapshot) > MOBILE_BRIDGE_SAFE_PAYLOAD_BYTES) {
    throw new Error("Mobile Bridge snapshot exceeds the safe wire budget");
  }
  return snapshot;
}
