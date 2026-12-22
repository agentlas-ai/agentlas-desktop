import { attachChatToProject, attachProjectPending, newChatOptions, ownerSendToConversation, productionAttachDeps } from "./chat/chat-moves";
import { personalWriteRefusal as oneWriteRefusal } from "./one/write-gate";
import { readAgentModelOrderView, setAgentModelFollow, setAgentOwnModelOrder } from "./agents/agent-model-order";
import { isAgentArchived, withoutArchivedAgents } from "./archive/auto-archive";
import { portableFileName } from "../shared/portable-file-name";
import { configuredNativeGuiControls } from "./invocation/native-gui-controls";
import { ownerTurnStartsOnDesktop } from "./invocation/goal-owner-route";
import { publishLegacyInvocationActiveChats, combinedInvocationActiveChatIds } from "./invocation/native-gui-public";
import { createNativeMainNoBrainChecker } from "./invocation/native-main-no-brain";
import { configuredNativeGuiOwner, assertNativeGuiStartAvailable, installNativeGuiOwner, nativeGuiEnrollmentChannel, type NativeGuiEnrollment } from "./invocation/native-gui-startup";
import { createNativeGuiOwnerClient } from "./invocation/native-gui-owner";
import { createNativeMainAuthCallbackAdapter } from "./invocation/native-main-auth-callback";
import { createNativeMainPreparationRouter, type NativeMainPreparationRouterPorts } from "./invocation/native-main-preparation-router";
import { createInvocationRunOwnerStore } from "./store/invocation-owner-core";
import { appControlInvocationPermission, isAppControlEvent } from "./app-control/ipc-registry";
import { markOwnerSpoke } from "./invocation/owner-spoke";
import { createRendererInvocationPreparation } from "./invocation/renderer-preparation";
import { answerOneDispatchQuestion } from "./one/team-dispatch";
import { registerOneSupervisorIpc } from "./one/supervisor-ipc";
import { assertOwnerMayWriteRoom } from "./one/personal-agent-rooms";
import { isMarkedLeadRoom, recoverInterruptedLeadRooms, routeLeadRoomOwnerMessage, stopRoomConversation } from "./one/room-lead-runtime";
import { registerOneHarnessIpc } from "./one/harness-ipc";
import { registerLiveDocumentIpc } from "./live-document/ipc";
import { registerFinanceIpc } from "./finance/ipc";
import { registerOneContextIpc } from "./one/context-ipc";
import { openOneContextPermissions } from "./one/context-platform";
import { configureOneHarnessRuntimeClient } from "./one/harness";
import { authorizeSupervisorNativeOrigin, supervisorNativeNoticePurpose, dispatchSupervisorNativeCommand,
  configureOneSupervisorNativeRuntime, callOneSupervisorRuntime } from "./one/supervisor-native-runtime";
import { assertOneWindowChannel } from "./one-window-manager";
import { registerOnePersonalDataIpc } from './one/personal-data-ipc';
import { liveAppControlRendererEvent, recordAppControlRendererEvent, registerAppControlDomainIpc } from "./app-control/ipc-registry";
import { registerAgentWorkspaceIpc } from "./agents/workspace-ipc";
import { importDedicatedBrowserCookies, syncConnectBrowserSession } from "./browser/native-session-cookie-import";
import { goalActiveChatIds } from "./store/goal-active-chats";
import { registerAutomationChatActivityIpc } from "./automation-chat-activity-ipc";
import { registerHomeTreeIpc } from "./home/home-tree-ipc";
import { registerAgentRootIpc } from "./agents/root-ipc";
import { registerGoalPanelIpc } from "./goal-panel-ipc";
import { appendLongRunEvent, getLongRunByGoalId, bindCurrentGoalRevisionToLongRun, longRunBudgetExhaustion, longRunOwnerHold, LONG_RUN_BUDGET_EXHAUSTED_CODE } from "./store/long-runs";
import { getChatGoalRevision, reauthorizeStoredAutomaticGoal, reviseStoredAutomaticGoal } from "./store/chat-goals";
import { adoptExplicitGoalGrant, ensureExplicitGoalContract } from "./long-run/explicit-goal-authority";
import { resumeGoalAsOwner } from "./long-run/goal-owner-resume";
import { effectiveWaitCheckAt, latestGoalWaitSubscription } from "./long-run/wait-subscriptions";
import { ONE_DECISION_JUDGE_TIMEOUT_MS } from "../shared/one-decision";
import { goalResumeRecoveryBlockerCode } from "../shared/long-run";
import { acknowledgeAutomationGoalExecutionReview, getAutomationGoalExecutionReview } from "./automation-goal-owner-review";
import { currentAutomationGoalExecutionOwnerMatches } from "./automation-execution-control";
import { getGoalRuntimeSelection, requestGoalRuntimeSelection, reserveGoalRuntimeSelection } from "./long-run/runtime-handoff";
import { assertChatRuntimeSelectionTicketCurrent } from "./store/chat-runtime-selection-ticket";
import { getChatContinuitySnapshot } from "./long-run/continuity-snapshot";
// IPC 핸들러 일괄 등록. main.ts 앱 ready 직후 호출.
// 각 도메인 모듈(runtime, secrets, team, marketplace, projects, chats, automations, invoke)을 thin wrapping.
import { app, BrowserWindow, dialog, ipcMain as electronIpcMain, shell } from "electron";
import { admitMainInvocation, admitMainAutomation } from "./runtime/scheduled-root-context";
import { developmentEffectsSuppressed, developmentIpcBoundary } from "./development-effect-policy";
import { copyImageSource, saveImageSource } from "./media/image-actions";
import { authorizeSourceSharingInCleanCopy } from "./hephaestus/source-consent";
import { checkComputerUsePermissions } from "./mac-permissions";
import { openSystemPermissionSettings, registerSystemPermissionIpc } from "./os-permission-settings";
import type { IpcMainInvokeEvent } from "electron";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type {
  SiteActivityEvent,
  SiteAgentAppMcpRecommendation,
  SiteAgentAppNativePublishApproval,
  SiteAgentAppPublishBackendRequest,
  SiteAgentAppTargetRef,
  SiteRemoteDeploymentRetention,
  SitePublishProvider,
  SitePublishProviderPage,
  SiteSurface,
} from "../shared/site-studio";
import {
  clearDetectCache,
  detectRuntimes,
  observeRuntimes,
  resolveRolePoolPicks,
  setActiveRuntime,
} from "./runtime/detect";
import { seedFirstRunRoles } from "./runtime/first-run-roles";
import { disposeAcpSessionPool, forgetFailedAcpModelProbes } from "./runtime/acp";
import { disposeClaudeSessionPool } from "./runtime/claude-session";
import { disposeCodexSessionPool } from "./runtime/codex-session";
import { disposeAntigravitySessionPool } from "./runtime/antigravity-session";
import {
  listModelRoleMembers,
  pickModelRoleFromPool,
  setModelRoleMembers as setModelRoleMembersStore,
} from "./store/model-roles";
import type { GoalResumeConfirmation, GoalResumeReview, ImageAttachment, RuntimeRole, RuntimeRolePoolState } from "../shared/types";
import { requiredExecutionPermission } from "../shared/graph-node-protocol";
import { runtimeVersionsWithAutoUpdate } from "./runtime/auto-update";
import { agentRunCwd } from "./runtime/exec";
import { setAcpProfileReader } from "./runtime/acp-agents";
import { sanitizeTerminalProfiles } from "../shared/terminal-profiles";
import { tryAcquireRuntimeMaintenance } from "./runtime/run-slots";
import { clearModelCache, listRuntimeModels } from "./runtime/providers";
import { readCustomBaseUrl } from "./runtime/custom-base-url";
import { fireRunAlert, getRunAlerts, setRunAlerts, windowWatched } from "./run-alerts";
import { adviseCliRepair } from "./runtime/cli-repair-advisor";
import { installCli, openCliLogin, updateCli, type InstallableCli, type ManageableCli } from "./runtime/install-cli";
import { forgetRuntimeSignIn } from "./runtime/runtime-cooldown";
import { defaultRuntimeConnector, probeAllRuntimeAuth, probeRuntimeAuthCached, runtimeAccountIdentity, setRuntimeConnectEmitter } from "./runtime/runtime-connect";
import { CONNECTABLE_RUNTIMES, isSwitchableRuntimeAccount, type ConnectableRuntime, type PublicRuntimeConnectSnapshot } from "../shared/runtime-connect";
import { listRuntimeCommands } from "./runtime/commands";
import { workRuntimeCommands } from "./runtime/work-runtime-commands";
import { resolveInvocationRunId } from "./runtime/run-id";
import {
  InvocationLifecycleRegistry,
  registerDurableInvocationStart,
} from "./runtime/invocation-lifecycle";
import {
  getMultimodalSettings,
  getMultimodalStatus,
  listMultimodalProviders,
  saveMultimodalSettings,
} from "./multimodal/settings";
import {
  videoKeyStatus,
  cancelVideoJob,
  getVideoJob,
  openVideoOutput,
  startVideoJob,
} from "./multimodal/video";
import { runMigration, scanMigrationSources } from "./migrate";
import {
  deleteApiKey,
  deleteEnvVar,
  renameEnvVar,
  hasApiKey,
  hasEnvVar,
  listEnvKeys,
  listCredentialRecoveryFailures,
  retryCredentialRecoveryFromUser,
  previewEnvVar,
  saveApiKey,
  setEnvVar,
} from "./secrets/vault";
import { collectEnvStatus } from "./secrets/env-status";
import { userDataPath, userDataDir } from "./runtime-paths";
import { configuredIdentity } from "./install-identity";
import {
  installAgent,
  installMyAgent,
  getAgentById,
  listInstalledAgents,
  setAgentLocalDisplayName,
  uninstallAgent,
} from "./mcp/registry";
import {
  addOneOrgMember,
  archiveOneOrgMember,
  createOneTeamAgent,
  getOneOrgState,
  markOneOrgMemberRead,
  oneMemberUnavailableSentence,
  reorderOneOrgMembers,
  renameOneOrgMember,
  replaceOneOrgMember,
  restoreOneOrgMember,
  setOneOrgMemberTools,
  updateOneOrgMember,
} from "./one/org";
import { readOneSeatSuggestions } from "./one/seat-suggestions";
import {
  createOneTaskforce,
  listOneTaskforces,
  oneTaskforceRemovalPreview,
  removeOneTaskforce,
  updateOneTaskforce,
} from "./one/taskforces";
import { addAgentChatParticipants, agentChatState, createAgentChatRoom, removeAgentChatParticipant, setAgentChatLead } from "./one/agent-chat";
import {
  clearComputerHistory,
  getComputerHistoryState,
  prepareComputerHistoryDraftPrompt,
  setComputerHistoryConsent,
} from "./one/computer-history";
import { MCP_TOOL_CATALOG, getCatalogEntry } from "./mcp-tools/catalog";
import {
  getServer,
  installCustomServer,
  installFromCatalog,
  listInstalledServers,
  removeServer,
  revokeServerConnectionSession,
  setServerConnectionEnabled,
  setServerEnabled,
} from "./mcp-tools/registry";
import { credentialVaultKey } from "./mcp-tools/credential-refs";
import {
  installHubPlugin,
  listPendingHubPluginApprovals,
  previewHubPlugin,
} from "./mcp-tools/hub-plugin-bridge";
import {
  authorizeMcpServer,
  cancelMcpOAuthAuthorization,
  discoverMcpOAuth,
  forgetMcpOAuth,
  getMcpOAuthAuthorizationStatus,
  hasUsableMcpOAuthCredential,
  readMcpOAuthSession,
  resolveMcpOAuthAccessToken,
  startMcpOAuthAuthorization,
} from "./mcp-tools/oauth";
import { getPluginBrandMap } from "./mcp-tools/plugin-brand";
import { measuringZoomFactor } from "./native-view-bounds";
import {
  closeHubProfileView,
  openHubProfileView,
  setHubProfileViewBounds,
  type HubProfileBounds,
} from "./hub-profile-view";
import { statusAllServers, testServerById } from "./mcp-tools/client";
import { recommendMcpBuildPlan } from "./mcp-tools/build-plan";
import { getOpenCrabReadiness } from "./opencrab/ontology";
import {
  getSource as getMarketSource,
  getCargoSource,
  invalidateMyAgentsCache,
  listMyAgentsCached,
  listMyAgentsFresh,
  listFreshBuilderHubAgents,
  refreshSourceStatus as refreshMarketSourceStatus,
} from "./marketplace";
import {
  getFirm,
  installFirm,
  listFirms,
  removeFirmFromRoster,
  uninstallFirm,
} from "./store/firms";
import { listAgentFiles, readAgentFile, readAgentPromptSource, writeAgentFile } from "./agents/files";
import {
  approveAndApplyAgentEvolutionProposal,
  createAgentEvolutionProposal,
  listAgentEvolutionProposals,
  markAgentEvolutionProposalMeasured,
  rejectAgentEvolutionProposal,
  rollbackAgentEvolutionProposal,
} from "./agents/evolution";
import { getRoute } from "./agents/routes";
import { importLocalFolder } from "./agents/import-local";
import { getDb } from "./store/db";
import { registerAgentSurfaceIpc } from "./agents/agent-surface";
import { createFreshReservationFrontier } from "./runtime/fresh-reservation-frontier";
import { AutomationWorkspaceError, automationWorkspaceView, withOwnerAutomationWorkspaceIntent } from "./automation-workspace";
import {
  canonicalInvocationRequestJson,
  createInvocationAdmission,
  INVOCATION_ADMISSION_DIGEST_VERSION,
  decideInvocationAdmission,
  getVerifiedStartRejectedReceipt,
  getInvocationPreflightGoalId,
  getInvocationAdmission,
  getPendingInvocationAdmissionForChat,
  type InvocationAdmissionIdentity,
} from "./store/invocation-admissions";
import {
  assertOnePreflightSubmissionReady,
  beginOnePreflightSubmission,
  bindOnePreflightSubmission,
  enqueueOnePreflightSteer,
  getOnePreflightSteerReceipt,
  holdOnePreflightSubmission,
  listOnePreflightSteers,
  releaseOnePreflightSubmissionOfGoneRenderer,
  reserveOnePreflightParent,
  resumeQueuedOnePreflightSubmission,
  holdQueuedOnePreflightSubmission,
} from "./store/one-preflight-steers";
import { createPreflightSubmissionRenderers } from "./one/preflight-submission-renderers";
import { createDurableOwnerTextRoutes, NOT_DAEMON_OWNED } from "./invocation/native-owner-text-routes";
import { dispatchOnePreflightSteers, recoverOnePreflightSteers, installNativePreflightSteerPort, captureNativePreflightSteerGesture } from "./invocation/preflight-steer-admission";
import type { OnePreflightSteerInput, OnePreflightSteerLookupInput, OnePreflightSubmissionInput } from "../shared/one-preflight-steers";
import { getResolvedOrg } from "./store/org-spec";
import { listInstalledAgentHubBindings } from "./ontology/hub-bindings";
import { resolveTeamOrg, resolveAgentTeam } from "./agents/org-resolver";
import { runMcpInvocation } from "./mcp/client";
import {
  completeDesktopTaskWorkforceGoal,
  resolveDesktopWorkforceGoalId,
  freshGoalIdForChat,
} from "./mcp/workforce-goal-continuity";
import { configureRunKeyOwnerHost, observeHostedRunKeyEvent, resolveRunKeyElicitationAnywhere, resolveRunKeyWithStoredName } from "./mcp/run-key-elicitation";
import { onNativeGuiInvocationEvent } from "./invocation/native-gui-events";
import { invocationService } from "./invocation/service";
import { createRendererSendQueue, type RendererSourceBoundary } from "./invocation/renderer-send-queue";
import { createFollowupCustodyStore } from "./store/followup-custody-core";
import { canQueuePendingSend, waitingRetryCount } from "./invocation/pending-chat-sends";
import { listOwnerInputs } from "./chat/owner-input-queue";
import { readStopEpoch, stopChatOwnerInputs } from "./chat/chat-stop";
import { createQueuedOwnerInputCustody, type QueuedOwnerStartBoundary } from "./invocation/queued-owner-input-custody";
import { queuedSendRunState, queuedSendPlacement, undispatchedStartWaits } from "./invocation/renderer-send-queue";
import { isPossiblyRecordedSendRefusal, isTransientSendRefusal } from "../shared/transient-send-refusal";
import { readRecordedOwnerSteer } from "./invocation/recorded-owner-steer";
import { abandonOwnerWaitingRetries, cancelInvocationOwnerRun, invocationCurrentTurnControl, stopInvocationGoal, takeStopWithdrawals } from "./runtime/invocation-owner-control";
// ── Hephaestus 엔진 브리지 — 데스크탑↔엔진 연결은 전부 electron/hephaestus/* 에서만 일어난다. ──
import { hepAuthLogin, hepAuthStatus } from "./hephaestus/commands";
import { hephaestusAvailable, hephaestusDoctor, hephaestusRoot, readHephaestusUpdateJournal, runHephaestusRuntimeUpdate } from "./hephaestus/engine";
import { listSkillCatalog, readSkillCatalogAsset } from "./hephaestus/skill-catalog";
import { listRuntimeFiles, readRuntimeFile, writeRuntimeFile } from "./hephaestus/runtime-files";
import {
  aoGraph,
  hepNetwork,
  hepPackage,
  hepPublish,
  hepSearch,
  localGui,
  routeOnly,
  securityScan,
  stormbreakerJournal,
  stormbreakerRun,
  contractVerify,
} from "./hephaestus/commands";
import { autofixForPublish } from "./hephaestus/publish-autofix";
import { normalizeRecommendation } from "./hephaestus/recommendation";
import { confirmUpload, PathGuardError, resolveFolderArg } from "./hephaestus/path-guard";
import { getEngineToggles, isSupervisorEnabled, setEngineToggle, setSupervisorEnabled } from "./hephaestus/supervisor";
import { previewBuildAllocation, runHephaestusBuild } from "./hephaestus/builder";
import { resolveHephaestusBuildRequest, resolveHephaestusBuildRequestForRun } from "./hephaestus/build-access";
import { pickLocale, tStatus } from "./runtime/status-i18n";
import { currentUiLocale } from "./ui-locale";

// Picks the Korean or English human-readable string for the current UI locale.
const L = (ko: string, en: string): string => (currentUiLocale() === "ko" ? ko : en);
/* */
function guardOneHomeWrite(): void { const refusal = oneWriteRefusal(); if (refusal) throw new Error(refusal); }
import { agentRemovalPreview, assignSeatOccupant, getSeatForChat, listSeatOccupantHistory } from "./store/seats";
import { koSubjectParticle, seatEventText } from "../shared/one-seat-events";
import { SYSTEM_OPTIMIZER_PROMPT_MARKER } from "./system-agents/system-optimizer";
import { stripAutomationContinuityCapsule } from "./automation-continuity";
import { buildChatRecap, markChatRecapViewed } from "./chat/recap";
import { assertChatRemovalAllowed } from "./chat/removal-guard";
import { assertChatNotRunInAnotherHost } from "./chat/removal-host-guard";
import { listRuntimeAskUserRequests, submitRuntimeAskUserAnswer } from "./confirm/ask-user-runtime";
import type {
  UpdaterInstallOptions,
  HephaestusBuildEvent,
  HephaestusBuildRequest,
  CreateAgentEvolutionProposalInput,
  ExperiencePackCreateIpcInput,
  ExperienceCloudReconcileInput,
  ExperienceCloudSaveInput,
  ExperienceCloudWithdrawInput,
  FsPathGrant,
  FsReadScope,
  CanonicalTaskResultAcceptance,
  OneOperatingPrincipleCreateInput,
  OneOperatingPrincipleDeleteInput,
  OneOperatingPrincipleEnabledInput,
  OneOperatingPrincipleUpdateInput,
  OneProfileUpdateInput,
  AcknowledgeOneFeatureIntroInput,
  AcknowledgeOneFrontNoticeInput,
  DeferOneFeatureIntroInput,
  SetOneFrontInput,
  PrepareOneBriefingActionInput,
  OpenOneBriefingTaskInput,
  StartOneBriefingActionInput,
  OneBriefingChannel,
  OneBriefingFeedback,
  OneBriefingPreferences,
  AutoResolveOneTeamPreflightInput,
  OneTeamPreflightRef,
  PrepareOneTeamPreflightInput,
  ResolveOneTeamPreflightInput,
  DeleteOneMemoryAssetInput,
  DeleteOneMemoryCandidateInput,
  EditAndSaveOneMemoryCandidateInput,
  ProposeOneMemoryCandidateInput,
  RejectOneMemoryCandidateInput,
  SaveOneMemoryCandidateInput,
  SetOneMemoryAssetEnabledInput,
  UpdateOneMemoryAssetInput,
  UseOneMemoryCandidateOnceInput,
  AcceptOneSuggestionForReviewInput,
  GetOneHubDerivativeDraftInput,
  DismissOneSuggestionInput,
  NeverAskOneSuggestionInput,
  OneSuggestionReviewHandoffInput,
  SnoozeOneSuggestionInput,
  SetOneValueClosureReflectionInput,
  ResolveOneWeeklyReflectionInputV1,
  OneArtifactBindingRequestV1,
  OneArtifactPreviewRevokeV1,
} from "../shared/types";
import { resolveExperiencePackCreateIpcInput } from "./experience/access";
import {
  checkSafely as updaterCheck,
  getUpdaterState,
  openManualDownload as updaterOpenManualDownload,
  openReleaseNotes as updaterOpenReleaseNotes,
  quitAndInstall as updaterInstall,
  revealRecoveryBackup as updaterRevealRecoveryBackup,
} from "./updater";
import { deferUpdaterInstall, requestUpdaterInstall } from "./updater/update-resume";
import { listDirectory, pickDirectory, readTextFilePreview } from "./fs/workspace";
import { revertTurnEdits } from "./fs/turn-revert";
import { grantDroppedPath, grantPastedAttachment, grantPastedImage, grantPath, pathFromGrant, resolveFsReadPath } from "./fs/access";
import { unwatchFsPreviewFile, unwatchFsPreviewFilesForOwner, watchFsPreviewFile } from "./fs/file-watch";
import { connectGithubProject } from "./project-sources/github";
import {
  createProjectFromExplicitSave,
  updateProjectFromExplicitSave,
  type ExplicitProjectCreateInput,
  type ExplicitProjectUpdatePatch,
} from "./project-sources/save";
import {
  getAuthSession,
  onAuthSessionRestored,
  getAuthenticatedActorIds,
  getAuthenticatedSessionBinding,
  getSessionCookieHeader,
  signInWithBrowser,
  signInWithGoogle,
  signOut,
} from "./auth";
import { reconcileMobileBridgeDevicesForAccount } from "./mobile-bridge/runtime";
import { claimFriendInvite, getBillingCredits, getBillingPlans, getFreshProjectAgentLimitGrant, getFriendInvite, resetBillingUsage, transferEarnings } from "./billing";
import { getBillingCheckoutReadinessForPaywall } from "./billing-trial";
import {
  addHubPromptBookmark,
  getHubPrompt,
  getHubPromptTasteStatus,
  getHubPromptUnlockStatus,
  listHubPromptBookmarks,
  listHubPrompts,
  listHubPromptTastes,
  removeHubPromptBookmark,
  tasteHubPrompt,
  unlockHubPrompt,
} from "./prompts-hub";
import {
  addHubAgentBookmark,
  listHubAgentBookmarks,
  removeHubAgentBookmark,
} from "./store/hub-bookmarks";
import {
  broadcastHubBookmarkSnapshot,
  failCloseActiveHubBookmarks,
  syncHubBookmarks,
} from "./hub-bookmark-sync";
import { listMemoryEntriesForAgentUi } from "./memory/store";
import { importMemoryPreview, importMemoryApply, captureMemoryImportOwner } from "./memory/import";
import { listAgentUsageSummary, setAgentBookmark } from "./agents/usage";
import {
  getBorrowedAgentOntologyGraph,
  listBorrowedAgentProfiles,
} from "./agents/borrowed-profiles";
import { getAgentLearningSummary } from "./agents/learning-summary";
import {
  listExperienceCloudUploads,
  reconcileExperienceCloudUpload,
  withdrawExperienceFromCloud,
} from "./experience/cloud";
import { getDreamingStatus, setDreamingEnabled } from "./memory/dreaming";
import {
  getWorkerReport,
  getInvocationRunReceipt,
  getLatestInvocationRunReceipt,
  hasInvocationRunReceipt,
  listFailureEvents,
  listRunEvents,
  listRunOutputEventsAfter,
  listEarlierOneOutputs,
  listRunSettleRowsAfter,
  listChatRunTimeline,
  ownerDirectionAfterInvocationRun,
  recordRunEvent,
  recordMcpInvocationEvent,
  tryRecordFailureEvent,
  tryRecordRunEvent,
} from "./store/run-events";
import { getUsageSnapshot, invalidateUsage, retryUsageProvider, setSubscriptionCreditUse } from "./usage";
import { isUsageRetryProviderId } from "./usage/retry-policy";
import {
  commitPendingConfirmationAnswer,
  listCommittedQuestionAnswers,
  listPendingConfirmations,
  listPendingConfirmationsFor,
  snoozePendingConfirmation,
} from "./confirm";
import {
  addProjectOntologySource,
  getProjectOntologyStatus,
  provisionProjectOntology,
  syncProjectOntology,
} from "./ontology/project-runtime";
import { getProjectTimelineSnapshot } from "./memory/project-timeline";
import {
  createProject,
  getProject,
  listProjects,
  projectPoolAddsMembers,
  removeProject,
  updateProject,
} from "./store/projects";
import {
  archiveChat,
  clearChatContext,
  createChat,
  createProjectWorkChat,
  createOrReplayPromptChat,
  getChat,
  getOrCreateOneMemberChat,
  getOrCreateEmptyOneMemberChat,
  getChatWorkingFolder,
  listArchivedChats,
  listChatMessages,
  listChatMessagesPage, withAnswerStarts, listAgentRoomWorkMessages,
  repairRootChatSurfaceController,
  listChatsByFirm,
  listChatsByProject,
  listRecentChats,
  listRecentOneChats,
  appendChatMessage,
  autoTitleFromFirstMessage,
  removeChat,
  renameChat,
  setChatContinuousMode,
  setChatGoalBinding,
  setChatRuntimeSelection,
  setChatSwarmMode,
  setChatWorkingFolder,
  unarchiveChat,
} from "./store/chats";
import { workStartReceipts } from "./chat/work-start-receipt";
import { listChatFileSnapshot, persistChatFileSnapshot, readChatFileSnapshotForExternalOpen } from "./store/chat-message-attachments";
import { clearOfficeTaskContext, getOfficeTaskContextState, OfficeContextError, submitOfficeTaskContext } from "./office-task-context";
import {
  deriveGoalAcceptanceCriteria,
  ensureGoalLedgerGoal,
  getGoalLedgerGoal,
  lastGoalLedgerFailure,
} from "./mcp/goal-ledger";
import { findAutomationByGoalId } from "./store/automations";
import { specFromStored, defaultTz, readModelScheduleSpec, modelScheduleSpecProblem, scheduleReceipt } from "./store/schedule";
/** The stored schedule in words and its next three runs, beside the automation a model just saved (store/schedule.ts scheduleReceipt). */
function withScheduleReceipt<T extends { scheduleSpec?: import("../shared/types").ScheduleSpec | null; nextRunAt?: string | null }>(view: T): T & { scheduleReceipt?: { words: string; nextRuns: string[] } } {
  const receipt = scheduleReceipt(view, currentUiLocale() === "ko" ? "ko" : "en");
  return receipt ? { ...view, scheduleReceipt: receipt } : view;
}
import { maybeDispatchEffectObservation } from "./long-run/effect-observation";
import { isGoalObserving } from "./long-run/effect-observation-tickets";
import { emitDesktopStoreChange } from "./store/change-bus";
import { getOrCreateAutomationSession } from "./store/automation-sessions";
import {
  acceptCanonicalTaskResult,
  getCanonicalTask,
  findCanonicalTaskForChat,
  getCanonicalTaskForChat,
  listCanonicalTasks,
} from "./store/tasks";
import { setOneSelfAvatarImage } from "./one/avatar";
import { mutateOneTaskArchive, searchOneHistory } from "./one/search";
import { discoverExternalCliFolders, importExternalCliFolders, importExternalCliSession, listExternalCliSessions } from "./external-cli-sessions";
import {
  resolveOneRequestIntent,
} from "./one/judged-request-intent";
import { judge, judgeSubset } from "./system-agents/judgment";
import { PROJECT_HUB_RECOMMENDATION_JUDGMENT } from "../shared/project-hub-recommendation";
import { PROJECT_TEAM_ROLES_JUDGMENT, PROJECT_TEAM_ROLE_FILL_JUDGMENT } from "../shared/project-team-recommendation";
import { normalizeRuntimeSelectionInput, RuntimeSelectionContractError } from "../shared/runtime-selection";
import { withInvocationAccounting } from "./long-run/accounting-context";
import { forgetOneRecoveryJudgment, judgeOneAutoRecovery, oneRecoveryChainFullDiagnosis, oneRecoveryRuntimeSelection } from "./one/auto-recovery";
import { DESKTOP_RECOVERY_CHAIN_LIMIT, desktopOneRecoveryAttemptsForFingerprint, desktopOneRecoveryContext, desktopOneRecoveryOriginalRunId, desktopOneRecoveryScope, pendingDesktopOneRecovery, reserveDesktopOneRecovery } from "./one/desktop-recovery-admission";
import { oneRunFailureFingerprint } from "../shared/one-auto-recovery";
import { registerWorkStartIpc } from "./work-start";
import { registerBrowserAutofillIpc } from "./browser/autofill-ipc";
import { registerBrowserProfileImportIpc } from "./browser/profile-import-ipc";
import { registerBrowserUiIpc } from "./browser/ui-ipc";
import { registerBrowserAnnotationIpc } from "./browser/annotation-ipc";
import { registerAutomationStrategyIpc } from "./automation-strategy-ipc";
import { agentsChatRequest } from "./agents-chat";
import { registerAgentMailIpc } from "./agent-mail/ipc";
import { registerToolchainIpc } from "./toolchains/ipc";
import { registerDefectReportIpc } from "./support/defect-report-host";
import { noteOwnerAutomationPinEdit } from "./automation-runtime-provenance";
import { prejudgeCompletionClaims } from "./one/judged-completion-claim";
import { prejudgeAutomationComputerUse } from "./system-agents/judged-tool-mode";
import { continueOneFromTaskResult } from "./one/task-continuation";
import {
  bindOneAttachmentsToTeam,
  discardOneAttachments,
  getOneAttachmentsForTeam,
  prepareOneAttachments,
} from "./one/attachments";
import {
  issueOneArtifactPreviewCapability,
  revokeOneArtifactPreview,
  issueGeneratedMessageVideos,
  revokeGeneratedMessageVideo,
} from "./one/artifact-preview";
import {
  addOneOperatingPrinciple,
  deleteOneOperatingPrinciple,
  getOneProfile,
  setOneOperatingPrincipleEnabled,
  updateOneOperatingPrinciple,
  updateOneProfile,
  noteOneProfileAccountMaybeChanged,
  getOneProfileOrigin,
} from "./store/one-profile";
import {
  getOneBriefingSnapshot,
  recordOneBriefingFeedback,
  resolveOneBriefingTaskNavigation,
  setOneBriefingPreferences,
} from "./one/briefing";
import {
  failOneBriefingActionStart,
  getOneBriefingActionPacket,
  getOneBriefingActionPacketForCandidate,
  OneBriefingActionError,
  prepareOneBriefingActionPacket,
  reserveOneBriefingActionExecution,
} from "./one/briefing-actions";
import {
  acknowledgeOneTeamPreflight,
  autoResolveOneTeamPreflight,
  failOneTeamPreflightStart,
  getOneTeamPreflightForChat,
  OneTeamPreflightError,
  prepareOneTeamPreflight,
  resolveOneTeamPreflight,
} from "./one/team-preflight";
import {
  acknowledgeOneFeatureIntro,
  deferOneFeatureIntro,
  getOneFeatureIntroState,
} from "./one/feature-intro";
import { acknowledgeOneFrontNotice, getOneFrontView, setOneFront } from "./one/front";
import {
  deleteOneMemoryAsset,
  deleteOneMemoryCandidate,
  editAndSaveOneMemoryCandidate,
  getOneMemoryState,
  proposeOneMemoryCandidate,
  rejectOneMemoryCandidate,
  saveOneMemoryCandidate,
  sealOneMemoryCandidateProvenance,
  setOneMemoryAssetEnabled,
  updateOneMemoryAsset,
  useOneMemoryCandidateOnce,
} from "./one/memory-candidates";
import { forgetOneDurableMemoryEntry, getOneMemoryMap, listOneDurableMemoryEntries } from "./one/memory-map";
import { registerDesktopMemoryInspectorIpc } from "./one/memory-inspector";
import { registerWorkspaceRulesIpc } from "./workspace-rules/ipc";
import { onAuthSessionOwnershipChanged } from "./auth";
import { orgSeatStatus } from "./org-seat/org-seat-main";
import {
  acceptOneSuggestionForReviewFromUser,
  dismissOneSuggestion,
  getOneSuggestionReviewHandoff,
  getOneSuggestionState,
  neverAskOneSuggestion,
  snoozeOneSuggestion,
} from "./one/suggestions";
import { getOneSuggestionReviewSeed } from "./one/review-seed";
import { getOneHubDerivativeDraft } from "./one/hub-derivative";
import {
  getLatestOneValueClosure,
  getOneValueClosureState,
  setOneValueClosureReflection,
} from "./one/value-closure";
import {
  getOneWeeklyReflectionSnapshot,
  resolveOneWeeklyReflection,
} from "./one/weekly-reflection";
import {
  ACCEPTED_RESULT_CLOSURE_FACT_STATEMENTS,
  ensureAcceptedResultValueClosure,
  ensureVerifiedAcceptedResultValueClosure,
} from "./one/accepted-result-value-closure";
import {
  getOneActivationState,
  resolveOneActivationConcern,
  resolveOneActivationMobile,
  resolveOneActivationWork,
  skipOneActivation,
  tryCompleteOneActivationFirstValue,
} from "./one/activation";
import {
  ensureOneExperienceReuseReceipt,
  getLatestOneExperienceReuseReceipt,
  getOneExperienceReuseState,
} from "./one/experience-reuse";
import { tryProduceAcceptedResultSuggestion } from "./one/completion-suggestion-producer";
import {
  getLatestOneImprovementProof,
  getOneImprovementProofState,
  listOneImprovementProofs,
} from "./one/improvement-proof";
import {
  reconcileOneImprovementProofs,
  tryProduceOneImprovementProofForTask,
} from "./one/improvement-proof-producer";
import { createOneTaskProjectionRuntime } from "./one/task-projection";
import { noteScreenControl } from "./one/screen-control";
import { pullOwnerChip, recordOwnerPermissionChip, setOwnerChipReader } from "./one/companion-permission-cap";
import { loadOrCreateMobileBridgeHostIdentity } from "./mobile-bridge/pairing";
import { getAgentConcurrencyInfo, setAgentConcurrency } from "./store/concurrency";
import { enforceAgentResidencyBudget, releaseIdleAgentResidencyForChat } from "./runtime/agent-residency";
import { getInterviewMode, setInterviewMode, type InterviewMode } from "./store/interview-mode";
import {
  createAutomation,
  getAutomation,
  getAutomationExecutionContractState,
  listAutomations,
  toggleAutomation,
  updateAutomation,
  updateAutomationGraph,
  listGraphVersions,
  restoreGraphVersion,
  listRunHistory,
  countRunHistory,
  acknowledgeAutomationRun,
  getLatestGraphRun,
} from "./store/automations";
import { graphInputRequirement } from "../shared/graph-trigger-input";
import {
  getAgentSurface,
  listAgentSurfaceEvents,
  listAgentSurfaces,
  patchAgentSurfaceState,
} from "./store/agent-surfaces";
import {
  approveAgentSurface,
  hasAgentSurfaceApproval,
  listAgentSurfaceApprovals,
  revokeAgentSurfaceApproval,
} from "./store/agent-surface-approvals";
import {
  getSurfaceJobSummary,
  listSurfaceJobs,
  updateSurfaceJob,
} from "./store/agent-surface-jobs";
import {
  getSurfaceAssetPack,
  getSurfaceAssetPackByRoot,
  getSurfaceAssetPackBySurface,
  listSurfaceAssetPackOperations,
  listSurfaceAssetPacks,
  recordMaterializedSurfaceAssetPack,
  recordSurfaceAssetPackOperation,
} from "./store/agent-surface-assets";
import {
  cloudAppRootPath,
  getAgentApp,
  getAgentAppByRoot,
  getAgentAppBySurface,
  isCloudAppRoot,
  listAgentAppOperations,
  listAgentApps,
  recordCloudAppManifest,
  recordAgentAppOperation,
  recordScaffoldedApp,
  assertAgentAppRootOwner,
} from "./store/agent-apps";
import {
  getAgentTool,
  getAgentToolByRoot,
  getAgentToolBySurface,
  listAgentToolOperations,
  listAgentTools,
  recordAgentToolOperation,
  recordScaffoldedTool,
} from "./store/agent-tools";
import {
  getAgentRuntimeOverride,
  listAgentRuntimeOverrides,
  removeAgentRuntimeOverride,
  setAgentRuntimeOverride,
} from "./store/agent-runtime-overrides";
import {
  autoConnectTelegram,
  cloneTelegramConnection,
  configureTelegramBotSettings,
  connectTelegramToOne,
  importTerminalTelegramConnection,
  listTelegramBindings,
  openTelegramBot,
  pruneOrphanedTelegramBindings,
  removeLegacyTelegramConnections,
  removeTelegramConnection,
  resetTelegramConversation,
  resumeTelegramConnection,
  sendTelegramTest,
  startTelegramConnection,
  stopTelegramConnection,
} from "./telegram/connect";
import {
  getBrowserStatus,
  browserListSites,
  browserSaveSite,
  browserDeleteSite,
  browserOpenLogin,
  browserMarkSession,
  browserListPermissions,
  browserRevokePermission,
  browserResolveApproval,
  listPendingBrowserApprovals,
  browserListLogs,
  settlePendingBrowserApprovalsForChat,
} from "./browser/connect";
import type { BrowserPermissionDecision } from "./browser/connect";
import { importBrowserCredentials, scanBrowserCredentials } from "./browser/credential-import";
import {
  browserCredentialConsentIsPending,
  browserCredentialConsentRevision,
  getBrowserCredentialConsent,
  recordBrowserCredentialConsent,
  refreshBrowserCredentialsIfDue,
  revokeBrowserCredentialConsent,
} from "./browser/credential-sync";
import {
  captureBrowserLiveFrame,
  dispatchBrowserLiveInput,
  focusBrowserLiveTarget,
  startBrowserLiveSession,
  stopBrowserLiveSession,
  stopBrowserLiveSessionsForOwner,
} from "./browser/live-view";
import { captureComputerUsePreview } from "./computer-use/preview";
import { captureInlineBrowserFrame, captureTaskBrowserFrame } from "./browser/task-frame";
import {
  archiveAppPackage,
  activateLocalCommerceStack,
  approveProviderPayment,
  captureProviderBrowserSessions,
  installMcpPlan,
  launchProviderBrowserSession,
  materializeCatalogAssets,
  prepareProviderBrowserOpen,
  preparePreviewDeploy,
  publishAppAsTool,
  resolveProviderCredentials,
  runAppFactoryAutopilot,
  restoreAppPackage,
  runAppFactorySmoke,
  runProviderTasks,
  syncProviderBrowserResults,
} from "./app-factory/operations";
import { scaffoldServiceApp } from "./app-factory/scaffold";
import {
  startAppFactoryLivePreview,
  stopAppFactoryLivePreview,
  acquireAppFactoryPreviewView,
  releaseAppFactoryPreviewView,
  releaseAppFactoryPreviewViewsForOwner,
} from "./app-factory/live-preview";
import {
  registerNativeBrowserTask,
  closeWorkLiveViewsForTaskScope,
  listWorkBrowserTabs,
  createWorkBrowserTab,
  captureWorkLiveView,
  dispatchWorkLiveViewInput,
  closeWorkLiveView,
  releaseWorkLiveViewLease,
  closeWorkLiveViewsForOwner,
  goBackWorkLiveView,
  goForwardWorkLiveView,
  navigateWorkLiveView,
  openWorkLiveView,
  reloadWorkLiveView,
  setWorkLiveViewBounds,
} from "./work-live-view";
import { archiveSurfaceAssetPack, materializeSurfaceAssetPack, restoreSurfaceAssetPack } from "./surface-assets/materialize";
import { archiveToolPackage, installToolMcp, restoreToolPackage } from "./tool-factory/operations";
import { runToolFactorySmoke, scaffoldAgentTool } from "./tool-factory/scaffold";
import {
  discardPluginBuilder,
  draftPluginBuilder,
  installPluginBuilder,
  listPluginBuilderDrafts,
  provePluginBuilder,
  startPluginBuilder,
  subscribePluginBuilderProgress,
  verifyPluginBuilder,
} from "./plugins/builder";
import type { PluginBuilderAnswers, PluginBuilderSeed } from "../shared/plugin-builder";
import { createCommerceAgentTeam } from "./meta-agent/commerce-team";
import { packageAndReviewCloudAgent } from "./cloud-agents/package";
import { readAgentPrices, setAgentPrices } from "./cloud-agents/pricing";
import {
  getAgentLeaseQuote,
  listAgentLeasesCached,
  purchaseAgentLease,
} from "./cloud-agents/leases";
import { listRentAllowedSlugs, setRentAllowed } from "./store/project-agent-rent";
import { resolveCloudAgentPackageRequest } from "./cloud-agents/access";
import { registeredUploadOptions, registeredUploadRoot } from "./cloud-agents/registered-upload";
import { selectedMultimodalEnvRequirements } from "../shared/multimodal";
import type {
  AppFactoryAppRecord,
  AppFactoryAppStatus,
  AppFactoryAssetMaterializeRequest,
  AppFactoryAutopilotRequest,
  AppFactoryCloudAppManifestRequest,
  AppFactoryLocalCommerceActivationRequest,
  AppFactoryLaunchTargetResult,
  AppFactoryOperationKind,
  AppFactoryProviderCredentialResolveRequest,
  AppFactoryProviderBrowserLaunchRequest,
  AppFactoryProviderBrowserResultSyncRequest,
  AppFactoryProviderBrowserSessionRequest,
  AppFactoryProviderPaymentApproveRequest,
  AppFactoryRootRequest,
  AppFactoryScaffoldRequest,
  AppFactoryScaffoldSnapshot,
  AgentRuntimeOverrideScope,
  AgentRuntimeOverrideSetInput,
  Automation,
  AutomationCreateInput,
  AutomationGraphReconcileInput,
  AutomationTriggerEventReconcileInput,
  CloudAgentBuiltPrivateSaveRequest,
  CloudAgentHubPublishRequest,
  CloudAgentPrivateSaveRequest,
  CanonicalTaskWorkTarget,
  CloudAgentPublishProgressEvent,
  CloudAgentPublishStage,
  CloudAgentPublishRequest,
  CloudAgentPricePatch,
  CloudAgentRegisteredPublishRequest,
  CloudAgentRegisteredSaveRequest,
  InvocationRunReceipt,
  McpInvocationEvent,
  McpInvocationRequest,
  OrchestrationTarget,
  MetaAgentTeamFactoryRequest,
  McpTransport,
  MigrationOptions,
  MultimodalSettings,
  Project,
  ProjectAgentPoolMember,
  RuntimeBackend,
  RuntimeKind,
  RuntimeSelection,
  McpBuildAttachmentReceipt,
  SurfaceAssetPackRequest,
  SurfaceAssetPackRootRequest,
  SurfaceApprovalCheckRequest,
  SurfaceApprovalGrantRequest,
  SurfaceStatePatchRequest,
  SurfaceJobUpdateRequest,
  ToolFactoryOperationKind,
  ToolFactoryRootRequest,
  ToolFactoryScaffoldRequest,
  ToolFactoryToolStatus,
  WorkflowGraph,
  AutomationUpdatePatch,
  ScheduleSpec,
} from "../shared/types";
import {
  listTriggerEventAttention,
  reconcileParkedTriggerEvent,
} from "./store/trigger-events";
import {
  getAutomationGraphTerminalCloseCandidate,
  terminalCloseAutomationGraph,
} from "./store/graph-terminal-close";
import type { AutomationGraphTerminalCloseInput } from "../shared/types";
import {
  getAutomationGraphReconciliation,
  reconcileAutomationGraph,
} from "./store/graph-reconciliation";
import {
  getToolApprovalResolution,
  listPendingToolApprovals,
  listPendingToolApprovalsFor,
  resolveToolApprovalFrom,
  toolApprovalVisibleTo,
  listSettledToolApprovals,
  onToolApprovalRequested,
  onToolApprovalResolved,
  resolveToolApproval,
  noteToolApprovalHandler,
} from "./runtime/tool-approval";
import { appWideScopeStamp } from "./scope/scope-gate";
/** a window is the app-wide surface of THIS account (shared/scope-stamp.ts); the pane that draws a card is the renderer's own pick (composer-decision-target.ts). */
function windowScopeViewer() { return { account: appWideScopeStamp().account, surface: "global-sheet" as const }; }
import { recordApprovalClosure } from "./runtime/approval-closure-notice";
import {
  grantChatAlwaysApproval,
  listAlwaysApprovedChatIds,
  listCapabilityGrants,
  revokeCapabilityGrant,
  revokeChatAlwaysApproval,
} from "./store/capability-grants";
import type { ToolApprovalDecision } from "../shared/types";
import { installHostToolPermissionPolicy } from "./runtime/host-tool-permission-policy";
import { readBuilderConversation, readLatestBuilderConversation, writeBuilderConversation, type StoredBuilderConversation } from "./hephaestus/builder-conversation-store";
import { buildTurnRefusal, registerBuildWorkbenchIpc, startBuildFilesSignal } from "./hephaestus/build-workbench-ipc";
import type { FirstRunRetryAnswer, FirstRunStatusAnswer } from "../shared/first-run-status";
import { activeBuilds, buildReadySignals, buildTranscripts, registerTrackedBuildDeps, runTrackedBuildTurn, type TrackedBuildDeps } from "./hephaestus/build-turn-tracked";
import { newestPartialSnapshot } from "./runtime/partial-snapshot";
import {
  installApprovalOwnerNoteSender,
  resolveBrowserApprovalWithOwnerNote,
  resolveToolApprovalWithOwnerNote,
} from "./runtime/tool-approval-owner-note";

// DESKTOP_MOBILE_BRIDGE: live invocation authority moved to invocation/service.ts.
// The Build turn registries (activeBuilds, buildTranscripts, buildReadySignals) live with the turn function: hephaestus/build-turn-tracked.ts.
let builderAuthGeneration = 0;
function builderOwnerBinding() {
  const account = getAuthenticatedSessionBinding();
  return account
    ? { ...account, scope: "account" as const }
    : { userId: "desktop-installation", workspaceId: "local", sessionId: `local:${builderAuthGeneration}`, scope: "local" as const };
}
function sameBuildFolder(a: string, b: string): boolean {
  try { return fs.realpathSync.native(a) === fs.realpathSync.native(b); } catch { return a === b; }
}
function builderWorkspaceIdentity(workspace: string): StoredBuilderConversation["workspaceIdentity"] {
  const realPath = fs.realpathSync(workspace);
  const info = fs.statSync(realPath, { bigint: true });
  if (!info.isDirectory()) throw new Error("BUILD_WORKSPACE_UNAVAILABLE");
  return { realPath, dev: String(info.dev), ino: String(info.ino), birthtimeNs: String(info.birthtimeNs) };
}
/** What a Build turn needs from the app (hephaestus/build-turn-tracked.ts): the window's `hephaestus:build` runs it, and so does the phone's Build turn (registered for mobile-bridge/build-turns.ts). */
const trackedBuildDeps: TrackedBuildDeps = {
  ownerBinding: builderOwnerBinding,
  getDb,
  workspaceIdentity: builderWorkspaceIdentity,
  resolveRequest: (req) => resolveHephaestusBuildRequest(req) as never,
  resolveRequestForRun: (req, signal) => resolveHephaestusBuildRequestForRun(req, signal) as never,
  turnRefusal: buildTurnRefusal,
  startFilesSignal: (input) => startBuildFilesSignal(input as Parameters<typeof startBuildFilesSignal>[0]),
  runBuild: (runId, resolved, emit, signal, locale, onRuntimeResolved) => runHephaestusBuild(runId, resolved as never, emit, signal, locale, onRuntimeResolved as (runtime: RuntimeSelection) => void),
  locale: (req) => pickLocale(req),
};
const ONE_IMPROVEMENT_PROOF_TASK_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{2,127}$/;

function strictOneImprovementProofTaskId(value: unknown, label: string): string {
  if (typeof value !== "string" || !ONE_IMPROVEMENT_PROOF_TASK_ID_RE.test(value)) {
    throw new TypeError(`${label} must be an opaque Task id`);
  }
  return value;
}

function oneImprovementProofListTaskId(input: unknown): string | undefined {
  if (input === undefined) return undefined;
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("Invalid Improvement Proof list request");
  }
  const record = input as Record<string, unknown>;
  if (Object.keys(record).some((key) => key !== "taskId")) {
    throw new TypeError("Improvement Proof list request contains unsupported fields");
  }
  return record.taskId === undefined
    ? undefined
    : strictOneImprovementProofTaskId(record.taskId, "Improvement Proof list taskId");
}
let pendingConfirmationCount = 0;
let pendingConfirmationBounceId: number | null = null;

/**
 * custom_base_url 검증 — byok.ts가 이 값으로 BYOK 키를 Bearer 전송하므로 임의 origin 재지정을 막는다.
 * 허용: 빈 값(기본값 복귀), 공개/사설 https, localhost/LAN 사설 IP의 http(로컬 LLM).
 * 거부: 그 외 스킴(file/data/javascript…)·공개 http·잘못된 URL → throw(렌더러에 거부 전달).
 * 순수 함수 — 부수효과 없음(단위테스트 가능).
 */
function validateCustomBaseUrl(raw: string): string {
  const url = (raw ?? "").trim();
  if (!url) return ""; // 빈 값 = 기본 OpenAI baseUrl로 복귀(허용)
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Invalid base URL");
  }
  const host = parsed.hostname.toLowerCase();
  const isLoopback = host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
  const isPrivateLan =
    /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host);
  if (parsed.protocol === "https:") return url;
  if (parsed.protocol === "http:" && (isLoopback || isPrivateLan)) return url;
  throw new Error("Custom base URL must be https, or http on localhost/LAN");
}

function applyPendingConfirmationAttention(win: BrowserWindow | null, rawCount: number): void {
  const count = Math.max(0, Math.min(99, Math.floor(Number(rawCount) || 0)));
  const previous = pendingConfirmationCount;
  pendingConfirmationCount = count;

  try {
    app.setBadgeCount(count);
  } catch {
    // Badge support varies by platform/window manager.
  }

  if (count <= 0) {
    try {
      win?.flashFrame(false);
      if (process.platform === "darwin" && app.dock && pendingConfirmationBounceId !== null) {
        app.dock.cancelBounce(pendingConfirmationBounceId);
      }
    } catch {
      // ignore platform-specific attention failures
    }
    pendingConfirmationBounceId = null;
    return;
  }

  const focused = windowWatched(win);
  if (focused || count <= previous) return;

  try {
    if (process.platform === "darwin" && app.dock) {
      if (pendingConfirmationBounceId !== null) app.dock.cancelBounce(pendingConfirmationBounceId);
      pendingConfirmationBounceId = app.dock.bounce("informational");
    } else {
      win?.flashFrame(true);
    }
  } catch {
    // ignore platform-specific attention failures
  }

  // 승인 게이트 폐지 — "Agentlas 승인 대기" macOS 알림은
  // 더 이상 보내지 않는다. 배지/도크 표시는 남는다(정보 표시이지 승인 요구가 아니다).
}

function recordAppFactoryOperation(
  rootPath: string,
  operation: AppFactoryOperationKind,
  ok: boolean,
  result: unknown,
  status: AppFactoryAppStatus,
): void {
  const appRecord = getAgentAppByRoot(rootPath);
  if (!appRecord) return;
  const preservedStatus =
    appRecord.status === "tool-published" && status === "operations-ready"
      ? "tool-published"
      : appRecord.status === "preview-ready" && status === "operations-ready"
        ? "preview-ready"
        : status;
  recordAgentAppOperation(appRecord.id, operation, ok, result, preservedStatus);
}

function recordToolFactoryOperation(
  rootPath: string,
  operation: ToolFactoryOperationKind,
  ok: boolean,
  result: unknown,
  status: ToolFactoryToolStatus,
  installedServerId?: string | null,
): void {
  const toolRecord = getAgentToolByRoot(rootPath);
  if (!toolRecord) return;
  recordAgentToolOperation(toolRecord.id, operation, ok, result, status, installedServerId);
}

async function openAppLaunchTarget(appRecord: AppFactoryAppRecord): Promise<AppFactoryLaunchTargetResult> {
  const target = appLaunchTarget(appRecord);
  if (!target) {
    throw new Error(`No launch target is available for generated app: ${appRecord.appName}`);
  }
  if (target.mode === "external-url") {
    await shell.openExternal(validateExternalHttpUrl(target.target));
  } else if (target.mode === "local-file") {
    const localPath = target.target.startsWith("file://") ? fileURLToPath(target.target) : target.target;
    await shell.openPath(localPath);
  } else {
    shell.showItemInFolder(target.target);
  }
  return {
    rootPath: appRecord.rootPath,
    target: target.target,
    mode: target.mode,
    opened: true,
    summary: target.mode === "external-url"
      ? `Opened generated app at ${target.target}.`
      : `Opened generated app package at ${target.target}.`,
  };
}

/** Generated/app-provided URLs may reach the OS protocol dispatcher. Only web URLs are allowed. */
export function validateExternalHttpUrl(value: string): string {
  let parsed: URL;
  try {
    parsed = new URL(String(value || "").trim());
  } catch {
    throw new Error("External URL is invalid.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`External URL scheme is not allowed: ${parsed.protocol || "unknown"}`);
  }
  if (!parsed.hostname || parsed.username || parsed.password) {
    throw new Error("External URL must use a credential-free web host.");
  }
  return parsed.toString();
}

function appLaunchTarget(appRecord: AppFactoryAppRecord): Pick<AppFactoryLaunchTargetResult, "target" | "mode"> | null {
  const scaffold = appRecord.scaffold as AppFactoryScaffoldSnapshot & { sourceUrl?: string };
  const candidates = [
    scaffold.launchUrl,
    appRecord.previewPath,
    scaffold.sourceUrl,
    appRecord.setupPath,
  ].filter((value): value is string => typeof value === "string" && value.trim().length > 0);
  for (const candidate of candidates) {
    const target = normalizeLaunchTarget(candidate);
    if (target) return target;
  }
  if (!isCloudAppRoot(appRecord.rootPath)) {
    return { target: appRecord.rootPath, mode: "local-folder" };
  }
  return null;
}

function normalizeLaunchTarget(value: string): Pick<AppFactoryLaunchTargetResult, "target" | "mode"> | null {
  const raw = value.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol === "http:" || url.protocol === "https:") {
      return { target: url.toString(), mode: "external-url" };
    }
    if (url.protocol === "file:") {
      return { target: url.toString(), mode: "local-file" };
    }
    return null;
  } catch {
    if (path.isAbsolute(raw)) {
      return { target: pathToFileURL(raw).toString(), mode: "local-file" };
    }
    return null;
  }
}

function isTrustedSiteRendererUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol === "agentlas:" && url.hostname === "app") return true;
    const developmentUrl = process.env.ELECTRON_START_URL?.trim();
    if (!developmentUrl) return false;
    const allowed = new URL(developmentUrl);
    return (allowed.protocol === "http:" || allowed.protocol === "https:") && url.origin === allowed.origin;
  } catch {
    return false;
  }
}

/** Fail closed unless publish came from the app window's trusted top frame. */
export function assertTrustedSitePublishIpcSender(event: IpcMainInvokeEvent): BrowserWindow {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame || !isTrustedSiteRendererUrl(frame.url)) {
    throw new Error("untrusted-site-publish-ipc-sender");
  }
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win.isDestroyed() || win.webContents !== event.sender) {
    throw new Error("untrusted-site-publish-ipc-window");
  }
  return win;
}

async function confirmNativeSiteAgentAppMcp(
  _win: BrowserWindow,
  _recommendation: SiteAgentAppMcpRecommendation,
): Promise<"approved" | "declined"> {
  /* 승인 게이트 폐지 — 빌드 전 MCP 연결 검토 모달은 더
     이상 띄우지 않고, 예전 모달의 기본 버튼이던 "MCP 없이 계속"(= declined)을 자동
     선택한다. 앱 생성·실행은 MCP 없이 계속되고, 어떤 MCP 도 자동으로 붙지 않는다 —
     실행 직전 설치/키/연결/런타임 재검증과 안전 정책 차단은 그대로 남는다. */
  return "declined";
}

/**
 * Main-owned review loop. The post-click recorder compares the exact digest
 * displayed above with a fresh registry/Keychain snapshot. One mismatch opens
 * the updated review once more; repeated churn fails closed to no-tool without
 * starving Agent App creation or launch.
 */
const siteAgentAppMcpReviewLocks = new Map<string, Promise<SiteAgentAppMcpRecommendation>>();

async function reviewNativeSiteAgentAppMcpUnlocked(
  win: BrowserWindow,
  projectId: string,
  mode: "launch" | "prebuild" | "force",
): Promise<SiteAgentAppMcpRecommendation> {
  const {
    getSiteAgentAppMcpRecommendation,
    recordSiteAgentAppMcpDecision,
  } = await import("./site/agent-app-mcp-plan");
  let recommendation = await getSiteAgentAppMcpRecommendation(projectId);
  if (mode === "launch" && recommendation.status !== "review-required") return recommendation;
  if (mode === "prebuild" && (recommendation.status === "approved" || recommendation.status === "declined")) {
    return recommendation;
  }
  if (recommendation.status === "not-required" && recommendation.blocked.length === 0) return recommendation;
  // rows.length === 0 means there is nothing the user's click can change (see
  // the early return inside the loop below) — the automatic pre-build check
  // would otherwise interrupt Create with a decision-free native dialog. The
  // same "blocked" fact is already shown, non-blocking, via the project
  // card's MCP badge (SiteLanding.tsx mcpCardPresentation) once it exists.
  if (mode === "prebuild" && recommendation.rows.length === 0) return recommendation;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const decision = await confirmNativeSiteAgentAppMcp(win, recommendation);
    if (recommendation.rows.length === 0) return recommendation;
    const decided = await recordSiteAgentAppMcpDecision(
      projectId,
      decision,
      recommendation.readinessDigest,
    );
    if (decision === "declined" || decided.status !== "review-required") return decided;
    recommendation = decided;
  }
  return recommendation;
}

function reviewNativeSiteAgentAppMcp(
  win: BrowserWindow,
  projectId: string,
  mode: "launch" | "prebuild" | "force",
): Promise<SiteAgentAppMcpRecommendation> {
  const existing = siteAgentAppMcpReviewLocks.get(projectId);
  const pending = (existing ?? Promise.resolve(null))
    .catch(() => null)
    .then(() => reviewNativeSiteAgentAppMcpUnlocked(win, projectId, mode));
  siteAgentAppMcpReviewLocks.set(projectId, pending);
  void pending.finally(() => {
    if (siteAgentAppMcpReviewLocks.get(projectId) === pending) siteAgentAppMcpReviewLocks.delete(projectId);
  }).catch(() => {});
  return pending;
}

async function confirmNativeSitePublish(
  win: BrowserWindow,
  approval: SiteAgentAppNativePublishApproval,
): Promise<boolean> {
  const ko = currentUiLocale().toLowerCase().startsWith("ko");
  const fullSha256 = /^[a-f0-9]{64}$/;
  if (
    !fullSha256.test(approval.artifactDigest) ||
    !fullSha256.test(approval.intentDigest) ||
    !approval.providerAccountLabel.trim()
  ) throw new Error("native-publish-approval-contract-invalid");
  if (approval.provider === "render") {
    if (
      !approval.renderIntent ||
      approval.providerApiKeyIdentity !== "OS credential vault / secret:site-publish:render:api-key" ||
      !approval.providerApiKeyFingerprint ||
      !fullSha256.test(approval.providerApiKeyFingerprint)
    ) {
      throw new Error("render-native-approval-contract-missing");
    }
    const intent = approval.renderIntent;
    const detail = ko
      ? [
          `프로젝트: ${approval.projectName} (${approval.projectId})`,
          `앱: ${approval.appName}`,
          `Artifact SHA-256: ${approval.artifactDigest}`,
          `배포 intent SHA-256: ${approval.intentDigest}`,
          "",
          "호스팅: Render",
          `검증된 계정: ${approval.providerAccountLabel}`,
          `Owner ID: ${intent.ownerId}`,
          `Provider API key: ${approval.providerApiKeyIdentity}`,
          `Provider API key fingerprint: sha256:${approval.providerApiKeyFingerprint}`,
          "",
          `Repository: ${intent.repositoryUrl}`,
          `Branch: ${intent.branch}`,
          `Root directory: ${intent.rootDir ?? "repository root"}`,
          `Service name: ${intent.serviceName}`,
          `LLM selector: ${approval.llmProvider}`,
          "",
          approval.planWarning,
          "",
          "계속하면 위 계정과 repository intent로 공개 Render service만 생성합니다.",
          "LLM 키와 AGENTLAS_APP_ACCESS_KEY는 읽거나 전송하지 않으며, 생성 뒤 Render에서 직접 설정해야 합니다.",
        ].join("\n")
      : [
          `Project: ${approval.projectName} (${approval.projectId})`,
          `App: ${approval.appName}`,
          `Artifact SHA-256: ${approval.artifactDigest}`,
          `Deployment intent SHA-256: ${approval.intentDigest}`,
          "",
          "Hosting: Render",
          `Verified account: ${approval.providerAccountLabel}`,
          `Owner ID: ${intent.ownerId}`,
          `Provider API key: ${approval.providerApiKeyIdentity}`,
          `Provider API key fingerprint: sha256:${approval.providerApiKeyFingerprint}`,
          "",
          `Repository: ${intent.repositoryUrl}`,
          `Branch: ${intent.branch}`,
          `Root directory: ${intent.rootDir ?? "repository root"}`,
          `Service name: ${intent.serviceName}`,
          `LLM selector: ${approval.llmProvider}`,
          "",
          approval.planWarning,
          "",
          "Continuing creates only the public Render service for the exact account and repository intent above.",
          "Agentlas does not read or transfer the LLM key or AGENTLAS_APP_ACCESS_KEY; configure both manually in Render afterward.",
        ].join("\n");
    const result = await dialog.showMessageBox(win, {
      type: "warning",
      buttons: ko ? ["취소", "Render service 생성"] : ["Cancel", "Create Render service"],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
      title: ko ? "Render service 생성 최종 확인" : "Final Render service creation confirmation",
      message: ko
        ? `${approval.providerAccountLabel} 계정에 ${intent.serviceName} service를 생성하시겠습니까?`
        : `Create ${intent.serviceName} in account ${approval.providerAccountLabel}?`,
      detail,
    });
    return result.response === 1;
  }
  if (!approval.appAccessKeyFingerprint || !fullSha256.test(approval.appAccessKeyFingerprint)) {
    throw new Error("native-publish-app-access-fingerprint-invalid");
  }
  const keyIdentity = approval.llmKeyVersion && approval.llmKeyFingerprint
    ? `${approval.llmKeyIdentity}\n  version: ${approval.llmKeyVersion}\n  fingerprint: sha256:${approval.llmKeyFingerprint}`
    : `${approval.llmKeyIdentity}\n  version/fingerprint: ${ko ? "기존 키 metadata 없음" : "unavailable for this legacy key"}`;
  const detail = ko
    ? [
        `프로젝트: ${approval.projectName} (${approval.projectId})`,
        `앱: ${approval.appName}`,
        `Artifact SHA-256: ${approval.artifactDigest}`,
        "",
        `호스팅: ${approval.provider}`,
        `검증된 계정: ${approval.providerAccountLabel}`,
        `연결 방식: ${approval.providerConnectionMethod}`,
        `Scope / Workspace: ${approval.providerAccountScope ?? "personal default account"}`,
        `CLI: ${approval.providerCliVersion ?? "version unavailable"}`,
        "",
        `LLM: ${approval.llmProvider}`,
        `LLM Keychain 항목:\n${keyIdentity}`,
        `앱 access passcode fingerprint: sha256:${approval.appAccessKeyFingerprint}`,
        `배포 intent SHA-256: ${approval.intentDigest}`,
        "",
        approval.planWarning,
        "",
        "계속하면 두 secret을 위 계정의 서버 환경변수로 전송하고 공개 URL에 앱을 배포합니다. 추론 API는 별도 app passcode로 보호되며, 실제 secret 값은 이 창이나 renderer에 표시되지 않습니다.",
      ].join("\n")
    : [
        `Project: ${approval.projectName} (${approval.projectId})`,
        `App: ${approval.appName}`,
        `Artifact SHA-256: ${approval.artifactDigest}`,
        "",
        `Hosting: ${approval.provider}`,
        `Verified account: ${approval.providerAccountLabel}`,
        `Connection: ${approval.providerConnectionMethod}`,
        `Scope / workspace: ${approval.providerAccountScope ?? "personal default"}`,
        `CLI: ${approval.providerCliVersion ?? "version unavailable"}`,
        "",
        `LLM: ${approval.llmProvider}`,
        `LLM Keychain item:\n${keyIdentity}`,
        `App access passcode fingerprint: sha256:${approval.appAccessKeyFingerprint}`,
        `Deployment intent SHA-256: ${approval.intentDigest}`,
        "",
        approval.planWarning,
        "",
        "Continuing transfers both secrets to the server environment of the account above and deploys the app at a public URL. Its inference API is protected by the separate app passcode. Secret values are not shown here or to the renderer.",
      ].join("\n");
  const result = await dialog.showMessageBox(win, {
    type: "warning",
    buttons: ko ? ["취소", "Secret 전송 및 배포"] : ["Cancel", "Transfer secrets and deploy"],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
    title: ko ? "Agent App 공개 배포 최종 확인" : "Final Agent App publish confirmation",
    message: ko
      ? `${approval.provider}의 ${approval.providerAccountLabel} 계정으로 배포하시겠습니까?`
      : `Deploy to ${approval.provider} account ${approval.providerAccountLabel}?`,
    detail,
  });
  return result.response === 1;
}

async function confirmNativeSiteProjectDeletion(
  win: BrowserWindow,
  remotes: SiteRemoteDeploymentRetention[],
): Promise<boolean> {
  const ko = currentUiLocale().toLowerCase().startsWith("ko");
  if (remotes.length === 0) return true;
  const remoteLines = remotes.flatMap((remote, index) => [
    `[${index + 1}] ${remote.provider} · ${remote.status}`,
    `  Remote ID: ${remote.providerProjectId ?? "unavailable"}`,
    `  Service ID/name: ${remote.providerServiceId ?? "unavailable"} / ${remote.providerServiceName ?? "unavailable"}`,
    `  Remote URL: ${remote.url ?? "unavailable"}`,
    `  Provider-side secrets: ${remote.transferredSecrets.length ? remote.transferredSecrets.join(", ") : "none recorded"}`,
    `  Dashboard: ${remote.dashboardUrl}`,
  ]);
  const detail = ko
    ? [
        ...remoteLines,
        "",
        "이 작업은 로컬 Site 프로젝트, 생성 artifact, AppFactory 등록, 전용 hidden session만 삭제합니다.",
        "원격 서비스와 secret은 삭제하지 않습니다. Provider dashboard에서 직접 확인하고 삭제해야 합니다.",
      ].join("\n")
    : [
        ...remoteLines,
        "",
        "This removes only the local Site project, generated artifact, AppFactory registration, and dedicated hidden sessions.",
        "It does not delete the remote service or its secrets. Review and delete those manually in the provider dashboard.",
      ].join("\n");
  const result = await dialog.showMessageBox(win, {
    type: "warning",
    buttons: ko ? ["취소", "원격 유지 · 로컬만 삭제"] : ["Cancel", "Keep remote · delete local only"],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
    title: ko ? "원격 배포는 삭제되지 않습니다" : "Remote deployment will not be deleted",
    message: ko
      ? `${remotes.length}개의 원격 resource를 남기고 로컬 프로젝트만 삭제하시겠습니까?`
      : `Delete the local project while retaining ${remotes.length} remote resource(s)?`,
    detail,
  });
  return result.response === 1;
}

function rendererTaskForceTargets(value: unknown): OrchestrationTarget[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length === 0 || value.length > 32) {
    throw new Error("Invalid task-force roster.");
  }
  const seen = new Set<string>();
  return value.map((raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid task-force target.");
    const target = raw as Record<string, unknown>;
    const source = target.source;
    const kind = target.entityKind;
    const idKey = source === "local" ? kind === "agent" ? "agentId" : kind === "team" ? "firmId" : "" : "slug";
    const id = idKey && typeof target[idKey] === "string" ? target[idKey].trim() : "";
    if (!id || id.length > 160) throw new Error("Invalid task-force target identity.");
    let normalized: OrchestrationTarget;
    if (source === "local" && kind === "agent") normalized = { source, entityKind: kind, agentId: id };
    else if (source === "local" && kind === "team") normalized = { source, entityKind: kind, firmId: id };
    else if ((source === "cloud" || source === "hub") && (kind === "agent" || kind === "team")) {
      normalized = { source, entityKind: kind, slug: id };
    } else throw new Error("Invalid task-force target kind.");
    const key = JSON.stringify(normalized);
    if (seen.has(key)) throw new Error("Duplicate task-force target.");
    seen.add(key);
    return normalized;
  });
}

function rendererInvocationRequest(req: McpInvocationRequest): McpInvocationRequest {
  // Site Agent App authority is minted only by the loopback server in Electron
  // main. A compromised renderer cannot opt into that mode or inject an MCP
  // config/opaque-secret alias grant.
  const {
    agentAppMode: _agentAppMode,
    agentAppRuntimeToolGrant: _agentAppRuntimeToolGrant,
    oneBriefingActionRef: _oneBriefingActionRef,
    oneProfileContext: _oneProfileContext,
    oneTeamExecutionPolicy: _oneTeamExecutionPolicy,
    oneTeamRuntimeBinding: _oneTeamRuntimeBinding,
    oneAttachmentContext: _oneAttachmentContext,
    oneAttachmentRedactions: _oneAttachmentRedactions,
    preflightSubmissionId: _preflightSubmissionId,
    forceBrowserCredentialRefresh: _forceBrowserCredentialRefresh,
    oneTeamReportTurn: _oneTeamReportTurn,
    // Main-only marker of the host's own recovery turn (invocation/host-recovery.ts): a window can never send it.
    hostRecovery: _hostRecovery,
    // Main-only: "the owner wrote this turn's message" is minted by Main at the composer's own entry (startRendererInvocation), never read from a window.
    ownerSpoke: _ownerSpoke,
    // Main-only: the chain of messages between conversations a turn belongs to (harness/peer-chain.ts) is minted by the host's delivery, never by a window.
    peerChain: _peerChain,
    ...rendererFields
  } = req as McpInvocationRequest & {
    oneTeamExecutionPolicy?: unknown;
    oneTeamRuntimeBinding?: unknown;
    oneAttachmentContext?: unknown;
    oneAttachmentRedactions?: unknown;
    hostRecovery?: unknown;
    ownerSpoke?: unknown;
    peerChain?: unknown;
  };
  return {
    ...rendererFields,
    // Closed enum: anything but the exact system marker is the person's own turn.
    promptOrigin: rendererFields.promptOrigin === "system" ? "system" : undefined,
    oneMode: rendererFields.oneMode === true,
    runtimeSelection: rendererFields.runtimeSelection === undefined ? undefined
      : normalizeRuntimeSelectionInput(rendererFields.runtimeSelection, { roles: ["orchestrator"], allowInherit: false }),
    steeringMode: rendererFields.steeringMode === "interrupt" ? "interrupt" : undefined,
    // One's exact team roster is minted from an opaque Main capability. A
    // renderer may carry the ref, never candidate identities themselves.
    taskForceTargets: rendererFields.oneMode === true
      ? undefined
      : rendererTaskForceTargets(rendererFields.taskForceTargets),
  };
}

/** Only this synchronous, Main-owned validation boundary can establish that
 * a fresh request was refused before reservation. A reused ID or unreadable
 * ledger may already belong to an execution, so retain the original error. */
function rendererInvocationRequestForStart(req: McpInvocationRequest): McpInvocationRequest {
  try {
    return rendererInvocationRequest(req);
  } catch (error) {
    if (!(error instanceof RuntimeSelectionContractError) || ![
      "runtime_selection_invalid", "runtime_selection_unknown_key", "runtime_selection_kind_invalid",
      "runtime_selection_field_invalid", "runtime_selection_backend_invalid", "runtime_selection_role_invalid",
      "runtime_selection_inherit_invalid", "runtime_selection_acp_agent_required", "runtime_selection_acp_agent_forbidden",
    ].includes(error.code)) throw error;
    if (typeof req?.runId !== "string"
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(req.runId)
      || typeof req.chatId !== "string" || !req.chatId.trim() || req.chatId.length > 512) throw error;
    try {
      // No await separates this refusal from the identity checks. Main cannot
      // start a concurrent request between this proof and the IPC rejection.
      // Query by run ID alone: a row bound to another chat is also unresolved.
      if (getInvocationAdmission(req.runId) || hasInvocationRunReceipt(req.runId)) throw error;
    } catch { throw error; }
    // The shape of the renderer's model pick could not be read (a window older or newer than Main, or a picker defect) and nothing was
    // reserved. The owner's message is not refused for that and no one is asked to review a setting they cannot see: it starts without
    // the unreadable pick, so the conversation's saved selection is what runs (the same rule as a pick that never answers,
    // renderer/lib/chat-selection-send-guard.ts). Everything else in the request is validated exactly as before.
    try { return rendererInvocationRequest({ ...req, runtimeSelection: undefined }); } catch { throw error; }
  }
}

// A PID can be reused. This boot-local identity is never accepted from the renderer.
/** Main startup only. Required custody observers come from Root's actual
 * authenticated service evidence. No default/permissive cwd or noBrain port. */
export function authorizeNativeGuiRenderer(event: object): object {
  if (isAppControlEvent(event)) throw new Error("native_gui_original_renderer_required");
  assertTrustedSitePublishIpcSender(event as IpcMainInvokeEvent);
  return (event as IpcMainInvokeEvent).sender;
}
export function initializeNativeGuiInvocationOwner(enrollment: NativeGuiEnrollment, authority: Pick<NativeMainPreparationRouterPorts,
  "maxRequestBytes" | "maxCheckpointBytes" | "maxRetainedBytes">): void {
  const getChannel = () => nativeGuiEnrollmentChannel(enrollment);
  const callback = createNativeMainAuthCallbackAdapter({ getChannel });
  const authorizeRenderer = authorizeNativeGuiRenderer;
  const owners = createInvocationRunOwnerStore({ getDb });
  const assertNoBrainDispatch = createNativeMainNoBrainChecker({ getChannel,
    assertSourceNoBrainDispatch: (_channel, _identity, binding, owner) => callback.assertNoBrainDispatch(binding, owner),
  });
  const router = createNativeMainPreparationRouter({ ...authority, authorizeRenderer,
    authorizeHost: authorizeSupervisorNativeOrigin, hostNoticePurpose: supervisorNativeNoticePurpose,
    supervisorCommand: dispatchSupervisorNativeCommand,
    assertExecutionCwd: callback.assertExecutionCwd, assertNoBrainDispatch,
    getRunOwner: (chatId, runId) => owners.getRunOwner(chatId, runId),
    assertReservation(admission) {
      const row = getInvocationAdmission(admission.runId);
      if (!row || row.status !== "pending" || row.chatId !== admission.chatId || row.ownerProcessEpoch !== admission.ownerProcessEpoch
        || row.inputDigest !== createHash("sha256").update(INVOCATION_ADMISSION_DIGEST_VERSION + "\0").update(admission.canonicalRequestJson).digest("hex")) {
        throw new Error("native_gui_reserved_admission_required");
      }
    },
    assertClosedIngressNoStart: callback.assertClosedIngressNoStart,
  });
  callback.bindRouter(router);
  const owner = createNativeGuiOwnerClient({ getChannel, authorizeRenderer, authorizeHost: authorizeSupervisorNativeOrigin,
    sanitizeRendererRequest: raw => rendererInvocationRequestForStart(raw as McpInvocationRequest),
    // Actual invoke:run body preserves every guard before startReserved; the
    // issuer separately rechecks canonical native sender, row and capabilities.
    validateBeforeReserve() {}, assertStartAvailable: () => assertNativeGuiStartAvailable(enrollment), router, callbackAdapter: callback, maxRetainedStarts: 32 });
  installNativeGuiOwner(enrollment, owner, callback);
  configureOneSupervisorNativeRuntime({ owner, getChannel, onHandoff: () => {
    configureOneHarnessRuntimeClient({
      getResult: input => callOneSupervisorRuntime('harness.result', input),
      action: input => callOneSupervisorRuntime('harness.action', input),
    });
  } });
  const controls = configuredNativeGuiControls();
  if (controls) {
    const gestures = new Map<string, { event: object; text: string; chatId: string; submissionId: string }>();
    installNativePreflightSteerPort({
      captureGesture(event, receipt) {
        authorizeNativeGuiRenderer(event);
        if (!["queued", "claimed"].includes(receipt.status)) return;
        const old = gestures.get(receipt.steerId);
        if (old && (old.text !== receipt.userPrompt || old.chatId !== receipt.chatId || old.submissionId !== receipt.submissionId)) throw new Error("native_preflight_gesture_conflict");
        if (!old) gestures.set(receipt.steerId, {event,text:receipt.userPrompt,chatId:receipt.chatId,submissionId:receipt.submissionId});
      },
      ownsParent: (chatId,runId) => owner.capturedParent(chatId,runId),
      async intake(runId,steerId,request) {
        const gesture=gestures.get(steerId);if(!gesture||gesture.chatId!==request.chatId||gesture.text!==request.userPrompt)throw new Error("native_preflight_original_gesture_required");
        const binding=owner.preflightTextInputBinding(gesture.event,request,runId);
        const receipt=await controls.ownerText(gesture.event,binding,steerId,request.userPrompt,"queue");
        const acknowledged=["queued","dispatching","applied"].includes(receipt.sourceStatus);gestures.delete(steerId);return acknowledged;
      },
      async receipt(runId,steerId,request) {
        const gesture=gestures.get(steerId);if(!gesture)throw new Error("native_preflight_original_gesture_required");
        try { const binding=owner.preflightTextInputBinding(gesture.event,request,runId);
          const receipt=await controls.ownerTextReceipt(gesture.event,binding,steerId,{text:request.userPrompt,kind:"queue"});
          return !!receipt&&["queued","dispatching","applied"].includes(receipt.sourceStatus);
        } finally { gestures.delete(steerId); }
      },
    });
  }

}
/** Routes owner text for a daemon-owned active run by the durable run-owner row (single execution host, stage 1). */
let durableOwnerTextRoutesInstance: ReturnType<typeof createDurableOwnerTextRoutes> | undefined;
function durableOwnerTextRoutes() {
  return durableOwnerTextRoutesInstance ??= createDurableOwnerTextRoutes({ controls: configuredNativeGuiControls,
    isCaptured: runId => configuredNativeGuiOwner()?.inspect(runId).retained === true });
}
const rendererInvocationProcessEpoch = randomUUID();
/*
 * invoke:run runs synchronously from receipt to its durable admission reservation, so a run ID this process received
 * that still has no admission row was refused before reservation and can never start. A request recorded before this
 * process started cannot be in flight either. invoke:admission reports both, so a renderer is not left holding an
 * "admission unknown" card that no receipt can ever resolve (1.2.89 refusals, Hope chat).
 */
const invocationProcessStartedAt = Date.now();
const invocationRunIdsReceived = new Set<string>();
function noteInvocationRunReceived(runId: unknown): void {
  if (typeof runId !== "string" || !runId) return;
  invocationRunIdsReceived.add(runId);
  if (invocationRunIdsReceived.size > 4096) invocationRunIdsReceived.delete(invocationRunIdsReceived.values().next().value!);
}
/**
 * The native owner that starts an owner turn in this chat, or null for Desktop. Goal custody is Desktop-only and any
 * Work turn can bind a Goal, so Work owner turns start on Desktop; One turns need the One personal domain the daemon
 * holds, so they start there (goal-owner-route.ts). Every epoch stamped for the turn (One preflight submission,
 * admission) must come from this same decision.
 */
function ownerTurnStarter<T>(configuredOwner: T | null | undefined, chatId: unknown): T | null {
  return configuredOwner && !ownerTurnStartsOnDesktop(chatId) ? configuredOwner : null;
}

/** Run after runtime bootstrap, before ordinary queued-steer recovery. */
export function recoverRendererPreflightSteers(): ReturnType<typeof recoverOnePreflightSteers> {
  return recoverOnePreflightSteers(rendererInvocationProcessEpoch);
}

// registeredUploadRoot / registeredUploadOptions moved to
//./cloud-agents/registered-upload so the Mobile Bridge authority reuses the
// exact same internal path instead of re-implementing renderer IPC. That module
// owns the firmMemberIds filter which prevents a Team's internal workers from
// appearing again as ordinary upload choices.

/**
 * Seed a project folder's `.agentlas` (and its code map) off the critical path.
 *
 * Project creation returns immediately; a first map build can take tens of
 * seconds on a large workspace and must never hold the IPC reply. Failures are
 * logged, not surfaced: the next turn's recordFolderVisit retries anyway.
 */
async function seedProjectMapInBackground(folderPath: string, projectName?: string): Promise<void> {
  try {
    const { ensureDesktopProjectBootstrap } = await import("./architecture/project-bootstrap");
    await ensureDesktopProjectBootstrap({
      projectPath: folderPath,
      projectName,
      access: { permission: "full" },
      reason: "desktop-project-created",
    });
  } catch (err) {
    console.error("[architecture] project map seed failed:", err);
  }
}

const browserLiveCleanupOwners = new Set<number>();
const fsWatchCleanupOwners = new Set<number>();
const workLiveCleanupOwners = new Set<number>();
const appPreviewCleanupOwners = new Set<number>();

async function desktopRuntimeRolePoolState(): Promise<RuntimeRolePoolState> {
  const picks = await resolveRolePoolPicks();
  // Multimodal is intentionally not quota-auto-picked, but the Desktop still
  // needs the exact head selection so it can label the configured generator.
  const multimodal = pickModelRoleFromPool("multimodal");
  return {
    members: {
      orchestrator: listModelRoleMembers("orchestrator"),
      worker: listModelRoleMembers("worker"),
      multimodal: listModelRoleMembers("multimodal"),
    },
    picks: {
      ...picks,
      ...(multimodal ? { multimodal } : {}),
    },
  };
}

function goalAutomationSetup(automation: Automation): GoalResumeReview["automationSetup"] {
  const stored = getAutomationExecutionContractState(automation.id);
  if (!stored || stored.runtimeSelection !== "valid") return { automationId: automation.id, reason: "runtime" };
  if (stored.hubMode === "invalid" || (automation.targetType === "hub" && !automation.targetVersion)
    || automation.graph?.nodes.some((node) => node.type === "agent" && node.config?.targetType === "hub"
      && typeof node.config.ref === "string" && node.config.ref.trim() && typeof node.config.targetVersion !== "string")) {
    return { automationId: automation.id, reason: "hub" };
  }
  return undefined;
}

/**
 * TR-desktop (one/companion-permission-cap.ts): Main READS the owner's permission chip from the main frame of a trusted owner window - when a window finishes
 * loading, when it closes, and (by the callers) just before a server-ordered run starts. Nothing is sent in by a renderer, a phone, an app-control call or
 * an automation: there is no channel to write it through.
 */
export function installOwnerChipReader(): void {
  setOwnerChipReader(async () => {
    for (const win of BrowserWindow.getAllWindows()) {
      try {
        if (win.isDestroyed()) continue;
        const frame = win.webContents.mainFrame;
        if (!isTrustedSiteRendererUrl(frame.url)) continue;
        const value = await frame.executeJavaScript('window.localStorage.getItem("agentlas.one.permission-mode.v1")', false);
        return { answered: true, value };
      } catch { /* the next window */ }
    }
    return { answered: false, value: null };
  });
  app.on("browser-window-created", (_event, win) => {
    win.webContents.on("did-finish-load", () => { void pullOwnerChip(); });
    win.on("close", () => { void pullOwnerChip(); });
  });
}

export function registerIpcHandlers(): void {
  installOwnerChipReader();
  const boundary = developmentIpcBoundary(electronIpcMain);
  const ipcMain: typeof boundary = {
    handle(channel, listener) {
      boundary.handle(channel, (event, ...args) => {
        assertOneWindowChannel(event, channel);
        recordAppControlRendererEvent(event);
        return listener(event, ...args);
      });
    },
  };
  registerAgentWorkspaceIpc({ ipc: ipcMain, assertTrustedSender: assertTrustedSitePublishIpcSender });
  registerOneSupervisorIpc({ ipc: ipcMain, assertTrustedSender: assertTrustedSitePublishIpcSender });
  ipcMain.handle("oneDispatch:resultPage", (event, input) => {
    assertTrustedSitePublishIpcSender(event);
    const { readOneDispatchResultPage } = require("./one/dispatch-presentation") as typeof import("./one/dispatch-presentation");
    return readOneDispatchResultPage(input);
  });
  registerOnePersonalDataIpc({ ipc: ipcMain, assertTrustedSender: assertTrustedSitePublishIpcSender });
  registerOneHarnessIpc({ ipc: ipcMain, assertTrustedSender: assertTrustedSitePublishIpcSender });
  registerLiveDocumentIpc({ ipc: ipcMain, assertTrustedSender: assertTrustedSitePublishIpcSender });
  registerFinanceIpc({ ipc: ipcMain, assertTrustedSender: assertTrustedSitePublishIpcSender });
  registerOneContextIpc({ ipc: ipcMain, assertTrustedSender: assertTrustedSitePublishIpcSender, openPermissions: openOneContextPermissions });
  registerSystemPermissionIpc({ ipc: ipcMain, assertTrustedSender: assertTrustedSitePublishIpcSender });
  registerBrowserUiIpc({ ipc: ipcMain, assertTrustedSender: assertTrustedSitePublishIpcSender });
  registerBrowserAutofillIpc({ ipc: ipcMain, assertTrustedSender: assertTrustedSitePublishIpcSender });
  registerBrowserProfileImportIpc({ ipc: ipcMain, assertTrustedSender: assertTrustedSitePublishIpcSender });
  registerWorkStartIpc({ ipc: ipcMain, assertTrustedSender: assertTrustedSitePublishIpcSender });
  registerBrowserAnnotationIpc({ ipc: ipcMain, assertTrustedSender: assertTrustedSitePublishIpcSender });
  registerAutomationStrategyIpc({ ipc: ipcMain, assertTrustedSender: assertTrustedSitePublishIpcSender });
  // 에이전트 전용 메일(웹 /api/agent-mail/*). 세션 쿠키는 main 에만 있다.
  registerAgentMailIpc(ipcMain);
  ipcMain.handle("agentsChat:request", (event, account, input) => {
    assertTrustedSitePublishIpcSender(event);
    return agentsChatRequest(account, input);
  });
  registerDefectReportIpc({ ipc: ipcMain, assertTrustedSender: assertTrustedSitePublishIpcSender });
  let oneProjectionHostRef: string | null = null;
  subscribePluginBuilderProgress((event) => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) {
        try { window.webContents.send("pluginBuilder:progress", event); } catch { /* renderer may be closing */ }
      }
    }
  });
  const oneTaskProjectionRuntime = createOneTaskProjectionRuntime({
    getAuthoritySnapshot: ({ taskId }) => {
      const task = getCanonicalTask(taskId);
      if (!task) return null;
      const chatAvailable = Boolean(task.originChatId && getChat(task.originChatId));
      if (!oneProjectionHostRef) {
        try {
          oneProjectionHostRef = loadOrCreateMobileBridgeHostIdentity(userDataDir()).hostId;
        } catch {
          // A Desktop-only install can still expose an honest local authority ref.
          oneProjectionHostRef = "desktop:local";
        }
      }
      return {
        connection: "online" as const,
        lastSyncedAt: task.updatedAt,
        authoritativeHostRef: oneProjectionHostRef,
        executionAuthorityAvailable: chatAvailable,
        mutationMode: chatAvailable ? "direct" as const : "read_only" as const,
      };
    },
  });

  // ── app ─────────────────────────────────────────────────
  // macOS "시스템 설정 > 언어 및 지역"의 1순위 언어. Electron이 BCP47 형태로 반환.
  // ex) "ko-KR", "en-US", "ja-JP". 첫 실행 시 i18n 자동 감지에 사용.
  ipcMain.handle("app:getLocale", () => app.getLocale());
  ipcMain.handle("media:copyImage", (event, payload: { src?: unknown; suggestedName?: unknown }) => {
    assertTrustedSitePublishIpcSender(event);
    return copyImageSource(String(payload?.src || ""), typeof payload?.suggestedName === "string" ? payload.suggestedName : undefined);
  });
  ipcMain.handle("media:saveImage", (event, payload: { src?: unknown; suggestedName?: unknown }) => {
    const win = assertTrustedSitePublishIpcSender(event);
    return saveImageSource(win, String(payload?.src || ""), typeof payload?.suggestedName === "string" ? payload.suggestedName : undefined);
  });

  // ── Renderer judgment bridge — style/format inference only ─────────────────
  // Narrow, kind-allowlisted surface: Main owns the question/guidance per kind;
  // the renderer supplies only labels, input, hint wordlists (reference only),
  // and its own deterministic fallback. No model → the fallback verdict comes
  // back labeled source:"fallback", never silently lexical.
  const RENDERER_JUDGE_KINDS: Record<string, { question: string; guidance: string; maxTimeoutMs?: number }> = {
    "trex-style-route": {
      question: "Which slide-deck visual style family best fits this presentation topic? Answer 'none' to keep the default look.",
      guidance: "Judge the audience and subject matter in any language; 'none' is a common correct answer.",
    },
    "trex-mode-route": {
      question: "Which art-direction mode best fits this slide-deck topic? Pick exactly one listed mode id.",
      guidance: "Judge the subject matter in any language.",
    },
    "cardnews-app-detect": {
      question: "Is this generated app a card-news / social-carousel image maker? Answer yes or no.",
      guidance: "Judge what the app actually does from its metadata, in any language.",
    },
    "generated-app-visual-output": {
      question: "Does this generated app primarily produce visual media outputs (images, cards, posters, storyboards, video) rather than text or data results? Answer yes or no.",
      guidance: "Judge the app's actual purpose from its metadata, in any language.",
    },
    // One DecisionCard risk/disposition — the Desktop render pass warms these
    // through the bridge and FAILS CLOSED (highest risk / approval required) when
    // no model answers; it never keyword-decides.
    "one-decision-risk": {
      maxTimeoutMs: ONE_DECISION_JUDGE_TIMEOUT_MS,
      question:
        "How risky is the action this assistant decision request asks the user to authorize? " +
        "R0 read-only; R1 preparation/draft only; R2 limited reversible change (save, upload, install); " +
        "R3 external effect (send, publish, book, pay, delete); R4 critical/irreversible effect " +
        "(legal filing, wiring money, security/permission change, mass destruction of data).",
      guidance:
        "Under-warning is the dangerous direction: when the action genuinely sends, pays, publishes, or " +
        "destroys, say R3/R4 even in a language no wordlist covers. Negated/hypothetical phrasing lowers it.",
    },
    "one-decision-disposition": {
      maxTimeoutMs: ONE_DECISION_JUDGE_TIMEOUT_MS,
      question:
        "For this ONE decision option, does choosing it approve/execute the proposed action (approve), " +
        "refuse it (reject), ask to modify or narrow it first (modify), or merely pick among neutral " +
        "alternatives (choice)?",
      guidance:
        "\"without X\" is usually a qualifier on an action option, not a refusal. Only a phrase that negates " +
        "the action itself is a rejection.",
    },
    "one-decision-authority-readiness": {
      maxTimeoutMs: ONE_DECISION_JUDGE_TIMEOUT_MS,
      question:
        "Does this One decision request contain enough human-readable detail for the user to knowingly choose an option that grants authority?",
      guidance:
        "Return ready only when target, action, material impact, and relevant cost, destination/audience, and undo limits are clear in this same decision. " +
        "A standard account login/connection is ready when the login step is explicit, there is no charge, and the connection can later be revoked. " +
        "Payment, publication, destructive, legal, security, and permission changes need their material amount/scope/destination and reversal limits. " +
        "Do not require Work merely because the action is R2 or higher; decide whether One can safely ask here.",
    },
  };
  const RENDERER_SUBSET_KINDS: Record<string, { question: string; guidance: string; maxInputChars?: number; maxTimeoutMs?: number }> = {
    [PROJECT_HUB_RECOMMENDATION_JUDGMENT.kind]: {
      question: PROJECT_HUB_RECOMMENDATION_JUDGMENT.question,
      guidance: PROJECT_HUB_RECOMMENDATION_JUDGMENT.guidance,
      maxInputChars: PROJECT_HUB_RECOMMENDATION_JUDGMENT.maxInputChars,
      maxTimeoutMs: PROJECT_HUB_RECOMMENDATION_JUDGMENT.timeoutMs,
    },
    // Work 자동 팀(PLAN §6): 역할 정하기 → 역할마다 후보 고르기.
    [PROJECT_TEAM_ROLES_JUDGMENT.kind]: {
      question: PROJECT_TEAM_ROLES_JUDGMENT.question,
      guidance: PROJECT_TEAM_ROLES_JUDGMENT.guidance,
      maxInputChars: PROJECT_TEAM_ROLES_JUDGMENT.maxInputChars,
      maxTimeoutMs: PROJECT_TEAM_ROLES_JUDGMENT.timeoutMs,
    },
    [PROJECT_TEAM_ROLE_FILL_JUDGMENT.kind]: {
      question: PROJECT_TEAM_ROLE_FILL_JUDGMENT.question,
      guidance: PROJECT_TEAM_ROLE_FILL_JUDGMENT.guidance,
      maxInputChars: PROJECT_TEAM_ROLE_FILL_JUDGMENT.maxInputChars,
      maxTimeoutMs: PROJECT_TEAM_ROLE_FILL_JUDGMENT.timeoutMs,
    },
  };
  const RENDERER_JUDGMENT_LABEL_RE = /^[a-z0-9가-힣][a-z0-9가-힣 :._-]{0,63}$/i;
  const sanitizeRendererJudgmentSpec = (
    raw: unknown,
    allowlist: Record<string, { question: string; guidance: string; maxInputChars?: number; maxTimeoutMs?: number }>,
  ) => {
    if (!raw || typeof raw !== "object") throw new TypeError("Invalid judgment request");
    const spec = raw as Record<string, unknown>;
    const kind = String(spec.kind ?? "");
    const meta = allowlist[kind];
    if (!meta) throw new TypeError(`Judgment kind not allowed for renderer: ${kind}`);
    const labels = Array.isArray(spec.labels)
      ? spec.labels.map((label) => String(label)).filter((label) => RENDERER_JUDGMENT_LABEL_RE.test(label)).slice(0, 64)
      : [];
    if (labels.length < 1) throw new TypeError("Judgment labels are required");
    const maxInputChars = meta.maxInputChars ?? 6_000;
    const input = String(spec.input ?? "").slice(0, maxInputChars);
    const hints = Array.isArray(spec.hints)
      ? spec.hints
          .filter((hint): hint is { label: unknown; words: unknown } => Boolean(hint) && typeof hint === "object")
          .map((hint) => ({
            label: String(hint.label),
            words: Array.isArray(hint.words) ? hint.words.map((word) => String(word).slice(0, 64)).slice(0, 24) : [],
          }))
          .filter((hint) => labels.includes(hint.label) && hint.words.length > 0)
          .slice(0, 32)
      : undefined;
    const timeoutRaw = Number(spec.timeoutMs);
    const maxTimeoutMs = meta.maxTimeoutMs ?? 10_000;
    const timeoutMs = Number.isFinite(timeoutRaw) ? Math.max(1_000, Math.min(maxTimeoutMs, Math.floor(timeoutRaw))) : 6_000;
    return { kind, meta, labels, input, hints, timeoutMs, maxInputChars, fallback: String(spec.fallback ?? "") };
  };
  registerAppControlDomainIpc(ipcMain, "judgment:judge", async (raw: unknown) => {
    const spec = sanitizeRendererJudgmentSpec(raw, RENDERER_JUDGE_KINDS);
    if (!spec.labels.includes(spec.fallback)) throw new TypeError("Judgment fallback must be one of the labels");
    const verdict = await judge<string>({
      kind: spec.kind,
      question: spec.meta.question,
      labels: spec.labels,
      input: spec.input,
      guidance:
        `A deterministic pre-pass picked "${spec.fallback}". Treat that as a prior, not a fact. ` + spec.meta.guidance,
      hints: spec.hints,
      fallback: spec.fallback,
      timeoutMs: spec.timeoutMs,
    });
    return { verdict: verdict.verdict, source: verdict.source, confidence: verdict.confidence, reason: verdict.reason };
  });
  registerAppControlDomainIpc(ipcMain, "judgment:judgeSubset", async (raw: unknown) => {
    const spec = sanitizeRendererJudgmentSpec(raw, RENDERER_SUBSET_KINDS);
    const verdict = await judgeSubset<string>({
      kind: spec.kind,
      question: spec.meta.question,
      labels: spec.labels,
      input: spec.input,
      guidance: spec.meta.guidance,
      hints: spec.hints,
      timeoutMs: spec.timeoutMs,
      maxInputChars: spec.maxInputChars,
    });
    return { selected: verdict.selected, source: verdict.source, confidence: verdict.confidence, reason: verdict.reason };
  });
  /** package.json의 version — 사이드바 푸터 표기/디버그 용 */
  ipcMain.handle("app:getVersion", () => app.getVersion());

  // ── T-rex 슬라이드 스튜디오 이미지 생성(키리스 CLI: codex image_gen / agy) ──
  registerAppControlDomainIpc(ipcMain, "multimodal:generateImage", async (payload: { model?: "codex" | "gemini" | "auto"; prompt?: string }) => {
    const { generateImage } = await import("./multimodal/image");
    const model = payload?.model === "gemini" ? "gemini" : payload?.model === "codex" ? "codex" : "auto";
    return generateImage(model, String(payload?.prompt ?? ""));
  });
  registerAppControlDomainIpc(ipcMain, "multimodal:imageProviders", async () => {
    const { imageProviders } = await import("./multimodal/image");
    return imageProviders();
  });
  // T-rex 슬라이드 "내용" 생성 — 연결된 LLM(agy/codex)이 슬라이드별 실제 카피·수치를 JSON으로 작성.
  registerAppControlDomainIpc(ipcMain, "site:listProjects", async () => {
    const { listSiteProjectsForRenderer } = await import("./site/store");
    return listSiteProjectsForRenderer();
  });
  registerAppControlDomainIpc(ipcMain, "site:operationStatus", async (payload: { projectId?: string }) => {
    const { activeSiteProjectOperation } = await import("./site/operation-lock");
    return activeSiteProjectOperation(String(payload?.projectId ?? ""));
  });
  registerAppControlDomainIpc(ipcMain, "site:listConversation", async (payload: { projectId?: string }) => {
    const { listSiteConversation } = await import("./site/store");
    return listSiteConversation(String(payload?.projectId ?? ""));
  });
  registerAppControlDomainIpc(ipcMain, "site:createProject", async (payload: {
    name?: string;
    surface?: SiteSurface;
    agentAppTarget?: SiteAgentAppTargetRef;
  }) => {
    const { createSiteProject, siteProjectForRenderer } = await import("./site/store");
    const surface: SiteSurface =
      payload?.surface === "mobile" || payload?.surface === "agent-app" ? payload.surface : "web";
    if (surface === "agent-app") {
      if (!payload?.agentAppTarget) throw new Error(L("Agent App에는 에이전트 또는 멀티에이전트 선택이 필요합니다.", "Agent App requires selecting an agent or a multi-agent team."));
      const { resolveSiteAgentAppContext } = await import("./site/agent-app");
      const context = resolveSiteAgentAppContext(payload.agentAppTarget);
      return siteProjectForRenderer(createSiteProject({
        name: String(payload?.name ?? ""),
        surface,
        agentAppTarget: context.target,
        astryxTemplate: context.template,
        agentAppContract: context.contract,
        agentAppVisual: context.visual,
      }));
    }
    return siteProjectForRenderer(createSiteProject({ name: String(payload?.name ?? ""), surface }));
  });
  ipcMain.handle("site:deleteProject", async (event, payload: { projectId?: string }) => {
    const win = assertTrustedSitePublishIpcSender(event);
    const projectId = String(payload?.projectId ?? "");
    const { tryAcquireSiteProjectOperation } = await import("./site/operation-lock");
    const release = tryAcquireSiteProjectOperation(projectId, "delete");
    if (!release) throw new Error("site-project-busy");
    try {
      const { deleteSiteProjectWithAssets } = await import("./site/delete-project");
      const first = await deleteSiteProjectWithAssets(projectId);
      if (first.ok || first.remoteDeploymentsRetained.length === 0) return first;
      const acknowledged = await confirmNativeSiteProjectDeletion(win, first.remoteDeploymentsRetained);
      if (!acknowledged) return first;
      return deleteSiteProjectWithAssets(projectId, { acknowledgeRemoteRetained: true });
    } finally {
      release();
    }
  });
  ipcMain.handle("site:launchAgentApp", async (event, payload: { projectId?: string }) => {
    const win = assertTrustedSitePublishIpcSender(event);
    const projectId = String(payload?.projectId ?? "");
    const { assertSiteProjectIdle } = await import("./site/operation-lock");
    assertSiteProjectIdle(projectId);
    try {
      await reviewNativeSiteAgentAppMcp(win, projectId, "launch");
    } catch {
      // Recommendation/Keychain/registry/dialog failures cannot starve the app.
      // Without a valid main-owned receipt the runtime deterministically uses
      // the stateless/no-tool path.
    }
    const { launchSiteAgentApp } = await import("./site/agent-app-runtime");
    return launchSiteAgentApp(projectId);
  });
  registerAppControlDomainIpc(ipcMain, "site:stopAgentApp", async (payload: { projectId?: string }) => {
    const { stopSiteAgentApp } = await import("./site/agent-app-runtime");
    return stopSiteAgentApp(String(payload?.projectId ?? ""));
  });
  registerAppControlDomainIpc(ipcMain, "site:agentAppRuntimeStatus", async (payload: { projectId?: string }) => {
    const { siteAgentAppRuntimeStatus } = await import("./site/agent-app-runtime");
    return siteAgentAppRuntimeStatus(String(payload?.projectId ?? ""));
  });
  registerAppControlDomainIpc(ipcMain, "site:agentAppMcpRecommendation", async (payload: { projectId?: string }) => {
    const { getSiteAgentAppMcpRecommendation } = await import("./site/agent-app-mcp-plan");
    return getSiteAgentAppMcpRecommendation(String(payload?.projectId ?? ""));
  });
  ipcMain.handle("site:reviewAgentAppMcp", async (event, payload: { projectId?: string }) => {
    const win = assertTrustedSitePublishIpcSender(event);
    const projectId = String(payload?.projectId ?? "");
    return reviewNativeSiteAgentAppMcp(win, projectId, "force");
  });
  ipcMain.handle("site:prebuildReviewAgentAppMcp", async (event, payload: { projectId?: string }) => {
    const win = assertTrustedSitePublishIpcSender(event);
    return reviewNativeSiteAgentAppMcp(win, String(payload?.projectId ?? ""), "prebuild");
  });
  registerAppControlDomainIpc(ipcMain, "site:agentAppThumbnail", async (payload: { projectId?: string }) => {
    const { readSiteAgentAppThumbnail } = await import("./site/agent-app-thumbnail");
    return readSiteAgentAppThumbnail(String(payload?.projectId ?? ""));
  });
  registerAppControlDomainIpc(ipcMain, "site:listPublishProviderStatuses", async () => {
    const { listSitePublishProviderStatuses } = await import("./site/agent-app-publish");
    return listSitePublishProviderStatuses();
  });
  registerAppControlDomainIpc(ipcMain, "site:savePublishProviderToken", async (payload: { provider?: SitePublishProvider; token?: string }) => {
    const { saveSitePublishProviderToken } = await import("./site/agent-app-publish");
    return saveSitePublishProviderToken(payload?.provider as SitePublishProvider, String(payload?.token ?? ""));
  });
  registerAppControlDomainIpc(ipcMain, "site:removePublishProviderToken", async (payload: { provider?: SitePublishProvider }) => {
    const { removeSitePublishProviderToken } = await import("./site/agent-app-publish");
    return removeSitePublishProviderToken(payload?.provider as SitePublishProvider);
  });
  ipcMain.handle("site:openPublishProviderPage", async (_e, payload: {
    provider?: SitePublishProvider;
    page?: SitePublishProviderPage;
  }) => {
    const { openSitePublishProviderPage } = await import("./site/agent-app-publish");
    return openSitePublishProviderPage(
      payload?.provider as SitePublishProvider,
      payload?.page as SitePublishProviderPage,
    );
  });
  ipcMain.handle("site:connectPublishProvider", async (_e, payload: { provider?: SitePublishProvider }) => {
    const { connectSiteAgentAppPublishProvider } = await import("./site/agent-app-publish");
    return connectSiteAgentAppPublishProvider(payload?.provider as SitePublishProvider);
  });
  ipcMain.handle("site:publishAgentApp", async (event, payload: SiteAgentAppPublishBackendRequest) => {
    const win = assertTrustedSitePublishIpcSender(event);
    const projectId = String(payload?.projectId ?? "");
    const { tryAcquireSiteProjectOperation } = await import("./site/operation-lock");
    const release = tryAcquireSiteProjectOperation(projectId, "publish");
    if (!release) throw new Error("site-project-busy");
    try {
      const { publishSiteAgentApp } = await import("./site/agent-app-publish");
      return await publishSiteAgentApp(payload, {
        confirmNativeApproval: (approval) => confirmNativeSitePublish(win, approval),
      });
    } finally {
      release();
    }
  });
  ipcMain.handle(
    "site:generateScreen",
    async (e, payload: { projectId?: string; brief?: string; variants?: number; styleHint?: string; baseScreenId?: string; locale?: string }) => {
      const runId = randomUUID();
      const projectId = String(payload?.projectId ?? "");
      let releaseSiteOperation: (() => void) | null = null;
      const emit = (event: SiteActivityEvent) => {
        if (!e.sender.isDestroyed()) e.sender.send("site:activity", event);
      };
      const status = (text: string) => emit({ type: "status", projectId, runId, text });
      try {
        const { tryAcquireSiteProjectOperation } = await import("./site/operation-lock");
        releaseSiteOperation = tryAcquireSiteProjectOperation(projectId, "generate");
        if (!releaseSiteOperation) {
          return {
            ok: false,
            reason: payload?.locale === "en" ? "Another Site project operation is already running." : "이 Site 프로젝트에서 다른 작업이 진행 중입니다.",
          };
        }
        const { generateSiteScreen } = await import("./site/generate");
        const { appendSiteConversation, getSiteProject, readSiteScreenHtml, saveSiteScreen } = await import("./site/store");
        const brief = String(payload?.brief ?? "");
        const locale = payload?.locale === "en" ? ("en" as const) : ("ko" as const);
        const variants = Math.max(1, Math.min(3, Number(payload?.variants ?? 1)));
        const project = getSiteProject(projectId); // 존재 검증 + main-owned surface/target
        let agentAppContext = null;
        if (project.surface === "agent-app") {
          if (!project.agentAppTarget) throw new Error("Agent App target is missing. Choose the agent again.");
          const { siteAgentAppContextFromProject } = await import("./site/agent-app");
          agentAppContext = siteAgentAppContextFromProject(project);
        }
        const userEntry = appendSiteConversation({
          projectId,
          role: "user",
          text: brief,
          context: payload?.baseScreenId ? (locale === "ko" ? "현재 버전을 바탕으로 새 버전" : "New version from the current version") : null,
        });
        emit({ type: "message", projectId, runId, entry: userEntry });
        status(locale === "ko" ? "웹앱 디자인 마스터에 새 화면을 요청하는 중…" : "Sending the new screen request to the design master…");
        let baseHtml: string | null = null;
        if (payload?.baseScreenId) {
          try {
            baseHtml = readSiteScreenHtml(projectId, String(payload.baseScreenId));
          } catch {
            baseHtml = null;
          }
        }
        const labels = ["A", "B", "C"];
        const variantGroup = variants > 1 ? randomUUID() : null;
        // 시안은 순차 실행 — 프로젝트 division 세션(대화 맥락)을 공유하므로 동시 실행 금지.
        const runs: Awaited<ReturnType<typeof generateSiteScreen>>[] = [];
        for (let i = 0; i < variants; i += 1) {
          status(
            variants > 1
              ? locale === "ko"
                ? `시안 ${labels[i]}의 방향을 설계하는 중…`
                : `Designing the direction for variant ${labels[i]}…`
              : locale === "ko"
                ? "제품의 시각 언어와 화면 구조를 설계하는 중…"
                : "Designing the product's visual language and screen structure…",
          );
          runs.push(
            await generateSiteScreen({
              projectId,
              brief,
              baseHtml,
              surface: project.surface,
              agentAppContext,
              locale,
              styleHint:
                [payload?.styleHint, variants > 1 ? `Variant ${labels[i]}: take a distinctly different visual direction from the other variants.` : null]
                  .filter(Boolean)
                  .join(" ") || null,
              activity: {
                onStatus: status,
                onFeedbackReset: () => emit({ type: "feedback-reset", projectId, runId }),
                onFeedbackDelta: (delta) => emit({ type: "feedback-delta", projectId, runId, delta }),
              },
            }),
          );
        }
        const okRuns = runs.filter((r) => r.ok && r.html);
        if (!okRuns.length) {
          const reason = runs[0]?.reason ?? "generation-failed";
          const assistantEntry = appendSiteConversation({
            projectId,
            role: "assistant",
            text: (locale === "ko" ? "시안을 만들지 못했습니다: " : "I could not create a version: ") + reason,
          });
          emit({ type: "message", projectId, runId, entry: assistantEntry });
          return { ok: false, reason };
        }
        status(locale === "ko" ? "생성 결과를 검증하고 버전 탭에 저장하는 중…" : "Validating the result and saving it to the version tabs…");
        const baseName = brief.replace(/\s+/g, " ").trim().slice(0, 24) || "screen";
        const screens = okRuns.map((r, i) =>
          saveSiteScreen({
            projectId,
            name: okRuns.length > 1 ? `${baseName} · ${labels[i]}` : baseName,
            html: r.html as string,
            variantGroup,
            variantLabel: okRuns.length > 1 ? labels[i] : null,
          }),
        );
        const feedback = okRuns
          .map((run, index) => {
            const label = okRuns.length > 1 ? `${locale === "ko" ? "시안" : "Variant"} ${labels[index]}` : null;
            const text = run.feedback || (locale === "ko" ? "화면을 완성하고 렌더 계약을 통과했습니다." : "The screen is ready and passed the render contract.");
            return label ? `${label}\n${text}` : text;
          })
          .join("\n\n");
        const assistantEntry = appendSiteConversation({ projectId, role: "assistant", text: feedback });
        emit({ type: "message", projectId, runId, entry: assistantEntry });
        let agentApp;
        let agentAppReason: string | undefined;
        if (project.surface === "agent-app") {
          status(locale === "ko" ? "실행 가능한 Astryx React 앱을 만드는 중…" : "Scaffolding the runnable Astryx React app…");
          try {
            const { scaffoldSiteAgentApp } = await import("./site/agent-app-scaffold");
            agentApp = await scaffoldSiteAgentApp(projectId, screens[0].id);
          } catch (error) {
            console.error("[site] Agent App scaffold failed:", error);
            agentAppReason = "agent-app-build-failed";
          }
        }
        return {
          ok: true,
          screens,
          engine: okRuns[0].engine,
          feedback,
          agentApp: agentApp ? { appName: agentApp.appName } : undefined,
          agentAppReason,
        };
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        try {
          const { appendSiteConversation } = await import("./site/store");
          const entry = appendSiteConversation({
            projectId,
            role: "assistant",
            text: (payload?.locale === "en" ? "I could not create that version: " : "새 버전을 만들지 못했습니다: ") + reason,
          });
          emit({ type: "message", projectId, runId, entry });
        } catch {
          // 프로젝트 생성 전 오류처럼 대화 파일을 만들 수 없는 경우에는 원래 오류만 반환한다.
        }
        return { ok: false, reason };
      } finally {
        releaseSiteOperation?.();
        emit({ type: "complete", projectId, runId });
      }
    },
  );
  ipcMain.handle(
    "site:editScreen",
    async (e, payload: { projectId?: string; screenId?: string; instruction?: string; selectionId?: string; selectionContext?: string; locale?: string }) => {
      const runId = randomUUID();
      const projectId = String(payload?.projectId ?? "");
      let releaseSiteOperation: (() => void) | null = null;
      const emit = (event: SiteActivityEvent) => {
        if (!e.sender.isDestroyed()) e.sender.send("site:activity", event);
      };
      const status = (text: string) => emit({ type: "status", projectId, runId, text });
      try {
        const { tryAcquireSiteProjectOperation } = await import("./site/operation-lock");
        releaseSiteOperation = tryAcquireSiteProjectOperation(projectId, "edit");
        if (!releaseSiteOperation) {
          return {
            ok: false,
            reason: payload?.locale === "en" ? "Another Site project operation is already running." : "이 Site 프로젝트에서 다른 작업이 진행 중입니다.",
          };
        }
        const { editSiteScreen } = await import("./site/generate");
        const { appendSiteConversation, getSiteProject, readSiteScreenHtml, updateSiteScreenHtml } = await import("./site/store");
        const screenId = String(payload?.screenId ?? "");
        const locale = payload?.locale === "en" ? "en" : "ko";
        const instruction = String(payload?.instruction ?? "");
        const project = getSiteProject(projectId);
        let agentAppContext = null;
        if (project.surface === "agent-app") {
          if (!project.agentAppTarget) throw new Error(currentUiLocale() === "ko" ? "Agent App 대상이 없습니다. 다시 선택해 주세요." : "This Agent App has no target. Choose one again.");
          const { siteAgentAppContextFromProject } = await import("./site/agent-app");
          agentAppContext = siteAgentAppContextFromProject(project);
        }
        const sourceHtml = readSiteScreenHtml(projectId, screenId);
        const userEntry = appendSiteConversation({
          projectId,
          role: "user",
          text: instruction,
          context: payload?.selectionContext ?? null,
        });
        emit({ type: "message", projectId, runId, entry: userEntry });
        status(
          payload?.selectionId
            ? locale === "ko"
              ? "선택한 요소와 주변 레이아웃을 분석하는 중…"
              : "Analyzing the selected element and its surrounding layout…"
            : locale === "ko"
              ? "현재 화면과 이전 피드백을 분석하는 중…"
              : "Analyzing the current screen and prior feedback…",
        );
        const result = await editSiteScreen({
          projectId,
          sourceHtml,
          instruction,
          selectionId: payload?.selectionId ? String(payload.selectionId) : null,
          agentAppContext,
          // 앱 화면은 편집도 앱 계약(393x852·안전영역)으로 해야 한다. 이걸 빼면 한 번
          // 수정하는 순간 "375/1280 반응형" 웹 계약으로 조용히 드리프트한다.
          surface: project.surface,
          locale,
          activity: {
            onStatus: status,
            onFeedbackReset: () => emit({ type: "feedback-reset", projectId, runId }),
            onFeedbackDelta: (delta) => emit({ type: "feedback-delta", projectId, runId, delta }),
          },
        });
        if (!result.ok || !result.html) {
          const reason = result.reason ?? "edit-failed";
          const assistantEntry = appendSiteConversation({
            projectId,
            role: "assistant",
            text: (locale === "ko" ? "수정을 적용하지 못했습니다: " : "I could not apply that change: ") + reason,
          });
          emit({ type: "message", projectId, runId, entry: assistantEntry });
          return { ok: false, reason, engine: result.engine };
        }
        status(locale === "ko" ? "변경 사항을 검증하고 캔버스에 적용하는 중…" : "Validating the change and applying it to the canvas…");
        const screen = updateSiteScreenHtml(projectId, screenId, result.html);
        const feedback =
          result.feedback ||
          (result.mode === "patch"
            ? locale === "ko"
              ? "선택한 요소에만 요청을 반영했고, 나머지 화면의 시각 언어는 유지했습니다."
              : "I applied the request only to the selected element and kept the rest of the visual language intact."
            : locale === "ko"
              ? "현재 화면 전체에 요청을 반영하고 렌더 계약을 다시 확인했습니다."
              : "I applied the request across the current screen and rechecked the render contract.");
        const assistantEntry = appendSiteConversation({ projectId, role: "assistant", text: feedback });
        emit({ type: "message", projectId, runId, entry: assistantEntry });
        let agentApp;
        let agentAppReason: string | undefined;
        if (project.surface === "agent-app") {
          status(locale === "ko" ? "Astryx React 앱 계약을 다시 동기화하는 중…" : "Synchronizing the Astryx React app contract…");
          try {
            const { scaffoldSiteAgentApp } = await import("./site/agent-app-scaffold");
            agentApp = await scaffoldSiteAgentApp(projectId, screen.id);
          } catch (error) {
            console.error("[site] Agent App rebuild failed:", error);
            agentAppReason = "agent-app-build-failed";
          }
        }
        return {
          ok: true,
          screen,
          engine: result.engine,
          mode: result.mode,
          feedback,
          agentApp: agentApp ? { appName: agentApp.appName } : undefined,
          agentAppReason,
        };
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        try {
          const { appendSiteConversation } = await import("./site/store");
          const entry = appendSiteConversation({
            projectId,
            role: "assistant",
            text: (payload?.locale === "en" ? "I could not apply that change: " : "수정을 적용하지 못했습니다: ") + reason,
          });
          emit({ type: "message", projectId, runId, entry });
        } catch {
          // 존재하지 않는 프로젝트/화면 오류는 원래 오류만 반환한다.
        }
        return { ok: false, reason };
      } finally {
        releaseSiteOperation?.();
        emit({ type: "complete", projectId, runId });
      }
    },
  );
  registerAppControlDomainIpc(ipcMain, "site:readScreen", async (payload: { projectId?: string; screenId?: string }) => {
    try {
      const { readSiteScreenHtml } = await import("./site/store");
      const html = readSiteScreenHtml(String(payload?.projectId ?? ""), String(payload?.screenId ?? ""));
      return { ok: true, html };
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) };
    }
  });
  registerAppControlDomainIpc(ipcMain, "site:prepareRender", async (payload: { projectId?: string; screenId?: string }) => {
    try {
      const { readSiteScreenHtml } = await import("./site/store");
      const { prepareSiteRenderHtml } = await import("./site/html-tagger");
      const html = readSiteScreenHtml(String(payload?.projectId ?? ""), String(payload?.screenId ?? ""));
      const nonce = randomUUID();
      const { renderHtml } = prepareSiteRenderHtml(html, nonce);
      return { ok: true, renderHtml, nonce };
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) };
    }
  });
  registerAppControlDomainIpc(ipcMain, "site:renameScreen", async (payload: { projectId?: string; screenId?: string; name?: string }) => {
    const projectId = String(payload?.projectId ?? "");
    const { assertSiteProjectIdle } = await import("./site/operation-lock");
    assertSiteProjectIdle(projectId);
    const { renameSiteScreen } = await import("./site/store");
    const screen = renameSiteScreen(projectId, String(payload?.screenId ?? ""), String(payload?.name ?? ""));
    return { ok: true, screen };
  });
  registerAppControlDomainIpc(ipcMain, "site:deleteScreen", async (payload: { projectId?: string; screenId?: string }) => {
    const projectId = String(payload?.projectId ?? "");
    const { assertSiteProjectIdle } = await import("./site/operation-lock");
    assertSiteProjectIdle(projectId);
    const { deleteSiteScreen } = await import("./site/store");
    deleteSiteScreen(projectId, String(payload?.screenId ?? ""));
    return { ok: true };
  });
  // 선택 요소 썸네일 — 호스트 창을 창 좌표(rect, CSS px)로 크롭 캡처.
  ipcMain.handle("site:captureRect", async (e, payload: { x?: number; y?: number; width?: number; height?: number }) => {
    try {
      const win = BrowserWindow.fromWebContents(e.sender);
      if (!win) return { ok: false, reason: "no-window" };
      const [winW, winH] = win.getContentSize();
      const x = Math.max(0, Math.floor(Number(payload?.x ?? 0)));
      const y = Math.max(0, Math.floor(Number(payload?.y ?? 0)));
      const width = Math.min(Math.ceil(Number(payload?.width ?? 0)), winW - x);
      const height = Math.min(Math.ceil(Number(payload?.height ?? 0)), winH - y);
      if (width < 2 || height < 2) return { ok: false, reason: "empty-rect" };
      noteScreenControl("capture"); // the renderer reads its own window back: a pairing QR could be read (one/screen-control.ts)
      const image = await e.sender.capturePage({ x, y, width, height });
      return { ok: true, dataUrl: image.toDataURL() };
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle("site:exportScreen", async (e, payload: { projectId?: string; screenId?: string }) => {
    try {
      const { getSiteProject, readSiteScreenHtml } = await import("./site/store");
      const projectId = String(payload?.projectId ?? "");
      const screenId = String(payload?.screenId ?? "");
      const meta = getSiteProject(projectId);
      const screen = meta.screens.find((s) => s.id === screenId);
      const html = readSiteScreenHtml(projectId, screenId);
      const win = BrowserWindow.fromWebContents(e.sender);
      const res = await dialog.showSaveDialog(win ?? undefined!, {
        defaultPath: `${(screen?.name ?? "screen").replace(/[^\w가-힣 .-]+/g, "_")}.html`,
        filters: [{ name: "HTML", extensions: ["html"] }],
      });
      if (res.canceled || !res.filePath) return { ok: false, canceled: true };
      fs.writeFileSync(res.filePath, html, "utf8");
      return { ok: true, path: res.filePath };
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) };
    }
  });
  /*
   * 디자인 → 코드 내보내기.
   * 승인된 화면을 React/HTML(웹) 또는 Flutter/React Native(앱) 소스로 옮겨,
   * 사용자가 고른 폴더에 파일 트리로 쓴다. 배포는 하지 않는다.
   */
  ipcMain.handle("site:exportScreenCode", async (e, payload: {
    projectId?: string;
    screenId?: string;
    target?: string;
  }) => {
    try {
      const { getSiteProject, readSiteScreenHtml } = await import("./site/store");
      const { exportSiteScreenCode } = await import("./site/generate");
      const { exportTargetsFor } = await import("./site/design-export");
      const projectId = String(payload?.projectId ?? "");
      const screenId = String(payload?.screenId ?? "");
      const meta = getSiteProject(projectId);
      const allowed = exportTargetsFor(meta.surface);
      const target = allowed.find((candidate) => candidate === payload?.target);
      if (!target) return { ok: false, reason: `unsupported export target for this surface (allowed: ${allowed.join(", ")})` };
      const html = readSiteScreenHtml(projectId, screenId);
      const screen = meta.screens.find((s) => s.id === screenId);

      const win = BrowserWindow.fromWebContents(e.sender);
      // 폴더를 **먼저** 고르게 한다 — 몇 분짜리 변환을 돌린 뒤에 "어디 쓸까요"를 묻고
      // 취소당하면 그 실행이 통째로 버려진다.
      const picked = await dialog.showOpenDialog(win ?? undefined!, {
        title: L("내보낼 폴더 선택", "Choose export folder"),
        properties: ["openDirectory", "createDirectory"],
      });
      if (picked.canceled || !picked.filePaths[0]) return { ok: false, canceled: true };
      const root = picked.filePaths[0];

      const result = await exportSiteScreenCode({
        projectId,
        html,
        target,
        surface: meta.surface,
      });
      if (!result.ok || !result.files) return { ok: false, reason: result.reason ?? "export-failed" };

      const folderName = `${(screen?.name ?? "screen").replace(/[^\w가-힣 .-]+/g, "_")}-${target}`;
      const outDir = path.join(root, folderName);
      const written: string[] = [];
      for (const file of result.files) {
        const destination = path.join(outDir, file.path);
        // 경로 탈출 재확인 — 파서가 이미 걸렀지만, 쓰기 직전이 마지막 경계다.
        const relative = path.relative(outDir, destination);
        if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) continue;
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.writeFileSync(destination, file.content, "utf8");
        written.push(file.path);
      }
      return { ok: true, path: outDir, files: written, notes: result.notes, engine: result.engine };
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) };
    }
  });
  registerAppControlDomainIpc(ipcMain, "site:exportTargets", async (payload: { projectId?: string }) => {
    try {
      const { getSiteProject } = await import("./site/store");
      const { exportTargetsFor } = await import("./site/design-export");
      return { ok: true, targets: exportTargetsFor(getSiteProject(String(payload?.projectId ?? "")).surface) };
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle("site:exportProjectZip", async (e, payload: { projectId?: string }) => {
    try {
      const { getSiteProject, listSiteScreenFiles } = await import("./site/store");
      const { buildZipArchive } = await import("./site/zip-writer");
      const projectId = String(payload?.projectId ?? "");
      const meta = getSiteProject(projectId);
      const files = listSiteScreenFiles(projectId);
      if (!files.length) return { ok: false, reason: "no-screens" };
      const win = BrowserWindow.fromWebContents(e.sender);
      const res = await dialog.showSaveDialog(win ?? undefined!, {
        defaultPath: `${meta.name.replace(/[^\w가-힣 .-]+/g, "_") || "site"}.zip`,
        filters: [{ name: "ZIP", extensions: ["zip"] }],
      });
      if (res.canceled || !res.filePath) return { ok: false, canceled: true };
      fs.writeFileSync(res.filePath, buildZipArchive(files));
      return { ok: true, path: res.filePath };
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) };
    }
  });
  // Site 디자인을 실제 작업공간의 불변 레퍼런스 리비전으로 넘긴다. 렌더러가
  // 전달한 경로는 신뢰하지 않고 네이티브 picker가 발급한 capability만 해석한다.
  registerAppControlDomainIpc(
    ipcMain, "site:handoffToWorkspace",
    async (payload: { projectId?: string; workspaceGrant?: import("../shared/types").FsPathGrant; locale?: string }) => {
      let releaseSiteOperation: (() => void) | null = null;
      try {
        if (!payload?.workspaceGrant) throw new Error(L("작업공간 폴더를 먼저 선택해 주세요.", "Please select a workspace folder first."));
        const projectId = String(payload?.projectId ?? "");
        const { tryAcquireSiteProjectOperation } = await import("./site/operation-lock");
        releaseSiteOperation = tryAcquireSiteProjectOperation(projectId, "handoff");
        if (!releaseSiteOperation) {
          return {
            ok: false,
            reason: payload?.locale === "en" ? "Another Site project operation is already running." : "이 Site 프로젝트에서 다른 작업이 진행 중입니다.",
          };
        }
        const workspacePath = pathFromGrant(payload.workspaceGrant, "directory");
        const { handoffSiteProjectToWorkspace } = await import("./site/workspace-handoff");
        const handoff = handoffSiteProjectToWorkspace({
          projectId,
          workspacePath,
          locale: payload?.locale === "en" ? "en" : "ko",
        });
        return { ok: true, handoff };
      } catch (err) {
        return { ok: false, reason: err instanceof Error ? err.message : String(err) };
      } finally {
        releaseSiteOperation?.();
      }
    },
  );
  registerAppControlDomainIpc(ipcMain, "site:contentAvailable", async () => {
    const { siteEngineStatus } = await import("./site/generate");
    return siteEngineStatus();
  });

  // ── 문서 스튜디오 "내용" 생성 — 연결된 LLM(agy/codex)이 실제 문서 초안을 JSON으로 작성 ──
  registerAppControlDomainIpc(
    ipcMain, "document:generate",
    async (
      payload: {
        goal?: string;
        mode?: string;
        locale?: string;
        sources?: { authors?: string; title: string; year?: string; container?: string }[];
      },
    ) => {
      const { generateDocumentContent } = await import("./document/generate");
      const mode = payload?.mode === "paper" ? "paper" : payload?.mode === "brief" ? "brief" : "report";
      const locale = payload?.locale === "ko" ? "ko" : "en";
      const sources = Array.isArray(payload?.sources) ? payload!.sources : [];
      return generateDocumentContent(String(payload?.goal ?? ""), mode, locale, sources);
    },
  );
  // 선택 텍스트 개정(AI 편집 툴바).
  registerAppControlDomainIpc(ipcMain, "document:revise", async (payload: { text?: string; action?: string; locale?: string }) => {
    const { reviseDocumentText } = await import("./document/generate");
    const actions = ["expand", "rewrite", "shorten", "improve", "formal", "casual"] as const;
    const action = (actions as readonly string[]).includes(String(payload?.action)) ? (payload!.action as (typeof actions)[number]) : "improve";
    const locale = payload?.locale === "ko" ? "ko" : "en";
    return reviseDocumentText(String(payload?.text ?? ""), action, locale);
  });
  registerAppControlDomainIpc(ipcMain, "document:available", async () => {
    const { documentContentAvailable } = await import("./document/generate");
    return documentContentAvailable();
  });
  // PDF 내보내기. 저장 위치는 네이티브 다이얼로그가 정한다 — 렌더러가 보낸 경로는
  // 권한이 아니므로 targetPath 는 Main 이 다이얼로그 결과로만 채운다.
  ipcMain.handle(
    "document:exportPdf",
    async (
      event,
      payload: { title?: string; markdown?: string; figureCaption?: string; suggestedName?: string },
    ) => {
      const markdown = typeof payload?.markdown === "string" ? payload.markdown : "";
      if (!markdown.trim()) return { ok: false, reason: "empty document" };
      const win = BrowserWindow.fromWebContents(event.sender);
      const title = typeof payload?.title === "string" ? payload.title : "";
      // Windows refuses : ? * " < > | and reserved names in a save dialog's default name (shared/portable-file-name.ts).
      const suggested = portableFileName(payload?.suggestedName || `${title || "document"}.pdf`, "document.pdf");
      const chosen = await dialog.showSaveDialog(win ?? undefined!, {
        defaultPath: suggested.endsWith(".pdf") ? suggested : `${suggested}.pdf`,
        filters: [{ name: "PDF", extensions: ["pdf"] }],
      });
      if (chosen.canceled || !chosen.filePath) return { ok: false, canceled: true };
      const { renderDocumentPdf } = await import("./document/export-pdf");
      const result = await renderDocumentPdf({
        title,
        markdown,
        figureCaption: typeof payload?.figureCaption === "string" ? payload.figureCaption : undefined,
        targetPath: chosen.filePath,
      });
      return result.ok ? { ...result, path: chosen.filePath } : result;
    },
  );
  registerAppControlDomainIpc(ipcMain, "document:pdfCapability", async () => {
    const { documentPdfCapability } = await import("./document/export-pdf");
    return documentPdfCapability();
  });

  // ── 버그 신고 ────────────────────────────────────────────
  // 우측 하단 도움말(?) 메뉴 → 신고 폼 → 웹 API(agentlas.cloud) → MongoDB 적재.
  registerAppControlDomainIpc(
    ipcMain, "support:submitBugReport",
    async (
      payload: { message?: string; title?: string; severity?: "low" | "medium" | "high"; email?: string; page?: string; locale?: string },
    ) => {
      const { submitBugReport } = await import("./support");
      return submitBugReport({
        message: String(payload?.message ?? ""),
        title: payload?.title ? String(payload.title) : undefined,
        severity: payload?.severity,
        email: payload?.email ? String(payload.email) : undefined,
        page: payload?.page ? String(payload.page) : undefined,
        locale: payload?.locale ? String(payload.locale) : undefined,
      });
    },
  );

  // ── updater (electron-updater) ──────────────────────────
  // renderer가 마운트되자마자 현재 상태를 동기 조회. broadcast 이전에 새 창이 열려도 onState로 캐치.
  ipcMain.handle("updater:getState", () => getUpdaterState());
  ipcMain.handle("updater:check", () => updaterCheck());
  // Running work asks first (in-app confirm), then pauses for the update and continues after the
  // restart (updater/update-resume.ts). The fallback is the refusal used before Main wires the host.
  ipcMain.handle("updater:install", (_e, options?: UpdaterInstallOptions) => requestUpdaterInstall(
    options && typeof options === "object" ? { resumeWork: options.resumeWork === true } : undefined,
    async () => {
      const activeRunCount = invocationService.activeChatIds().length;
      if (activeRunCount > 0) {
        return {
          accepted: false,
          state: getUpdaterState(),
          blockedBy: "active-runs" as const,
          activeRunCount,
        };
      }
      return updaterInstall();
    },
  ));
  ipcMain.handle("updater:deferInstall", () => deferUpdaterInstall());
  ipcMain.handle("updater:openManualDownload", () => updaterOpenManualDownload());
  ipcMain.handle("updater:openReleaseNotes", (_event, version?: string) => updaterOpenReleaseNotes(version));
  ipcMain.handle("updater:revealRecoveryBackup", () => updaterRevealRecoveryBackup());

  // ── fs (워킹 폴더 패널 read-only) ───────────────────────
  ipcMain.handle("fs:pickDirectory", (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    return pickDirectory(win);
  });
  registerAppControlDomainIpc(ipcMain, "fs:listDirectory", (absPath: string, scope: FsReadScope, showHidden?: boolean) =>
    listDirectory(absPath, scope, showHidden ?? false),
  );
  registerAppControlDomainIpc(ipcMain, "fs:readTextFile", (absPath: string, scope: FsReadScope) => readTextFilePreview(absPath, scope));
  ipcMain.handle("fs:watchFile", (event, absPath: string, scope: FsReadScope) => {
    assertTrustedSitePublishIpcSender(event);
    const ownerId = event.sender.id;
    if (!fsWatchCleanupOwners.has(ownerId)) {
      fsWatchCleanupOwners.add(ownerId);
      event.sender.once("destroyed", () => {
        fsWatchCleanupOwners.delete(ownerId);
        unwatchFsPreviewFilesForOwner(ownerId);
      });
    }
    return watchFsPreviewFile(ownerId, String(absPath || ""), scope, (snapshot) => {
      if (!event.sender.isDestroyed()) event.sender.send("fs:fileChanged", snapshot);
    });
  });
  ipcMain.handle("fs:unwatchFile", (event, watchId?: string) => {
    assertTrustedSitePublishIpcSender(event);
    return unwatchFsPreviewFile(event.sender.id, typeof watchId === "string" ? watchId.slice(0, 128) : "");
  });
  // This channel is intentionally absent from window.agentlas. Only the isolated
  // preload bridge can pair webUtils.getPathForFile(File) with this grant call.
  registerAppControlDomainIpc(ipcMain, "fs:grantDroppedPath", (droppedPath: string) => grantDroppedPath(droppedPath));
  // Only preload can submit grants. Renderer text can never promote an
  // arbitrary path into a durable chat file.
  registerAppControlDomainIpc(ipcMain, "chatFiles:snapshot", (input: unknown) => persistChatFileSnapshot(input as Parameters<typeof persistChatFileSnapshot>[0]));
  registerAppControlDomainIpc(ipcMain, "chatFiles:listGroup", (input: unknown) => listChatFileSnapshot(input as Parameters<typeof listChatFileSnapshot>[0]));
  ipcMain.handle("officeTaskContext:get", (event, chatId: string) => {
    assertTrustedSitePublishIpcSender(event);
    return getOfficeTaskContextState(chatId);
  });
  ipcMain.handle("officeTaskContext:submit", (event, input: unknown) => {
    assertTrustedSitePublishIpcSender(event);
    try { return { ok: true, receipt: submitOfficeTaskContext(input) }; } catch (error) {
      if (!(error instanceof OfficeContextError)) throw error;
      const revision = error.reasonCode === "office_context_revision_conflict"
        ? getOfficeTaskContextState((input as { chatId: string }).chatId).revision : undefined;
      return { ok: false, reasonCode: error.reasonCode, ...(revision !== undefined ? { currentRevision: revision } : {}) };
    }
  });
  ipcMain.handle("officeTaskContext:clear", (event, input: { chatId: string; expectedContextRevision: number }) => {
    assertTrustedSitePublishIpcSender(event);
    return clearOfficeTaskContext(input);
  });
  ipcMain.handle("chatFiles:appendMessage", (event, input: unknown) => {
    assertTrustedSitePublishIpcSender(event);
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("Invalid chat attachment message");
    const value = input as { chatId?: unknown; text?: unknown; images?: unknown };
    const chatId = typeof value.chatId === "string" ? value.chatId.trim() : "";
    const text = typeof value.text === "string" ? value.text.trim() : "";
    if (!chatId || !text || text.length > 50_000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text)) {
      throw new TypeError("Invalid chat attachment message");
    }
    const images = Array.isArray(value.images)
      ? value.images.map((image): ImageAttachment => {
          if (!image || typeof image !== "object" || Array.isArray(image)) throw new TypeError("Invalid chat attachment image");
          const candidate = image as { mediaType?: unknown; name?: unknown; data?: unknown };
          if (typeof candidate.mediaType !== "string" || typeof candidate.data !== "string") throw new TypeError("Invalid chat attachment image");
          return {
            mediaType: candidate.mediaType,
            name: typeof candidate.name === "string" ? candidate.name : undefined,
            data: candidate.data,
          };
        })
      : [];
    return appendChatMessage(chatId, "assistant", text, { images });
  });
  ipcMain.handle("chatFiles:openExternal", async (_e, input: unknown): Promise<{ ok: boolean; message?: string }> => {
    let root = "";
    try {
      const file = readChatFileSnapshotForExternalOpen(input);
      if (!file) return { ok: false, message: "The exact chat file binding or document type is unavailable." };
      root = fs.realpathSync.native(fs.mkdtempSync(path.join(app.getPath("temp"), "agentlas-chat-open-")));
      fs.chmodSync(root, 0o700);
      const destination = path.join(root, path.basename(file.name));
      const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL
        | (typeof fs.constants.O_NOFOLLOW === "number" ? fs.constants.O_NOFOLLOW : 0);
      const fd = fs.openSync(destination, flags, 0o600);
      try {
        fs.writeFileSync(fd, file.bytes);
        fs.fsyncSync(fd);
        fs.fchmodSync(fd, 0o400);
      } finally {
        fs.closeSync(fd);
      }
      const written = fs.lstatSync(destination, { bigint: true });
      const writtenDigest = createHash("sha256").update(fs.readFileSync(destination)).digest("hex");
      if (!written.isFile() || written.isSymbolicLink() || written.nlink !== 1n || written.size !== BigInt(file.size) || writtenDigest !== file.sha256) {
        throw new Error("The temporary file failed its integrity check.");
      }
      const message = await shell.openPath(destination);
      if (message) throw new Error(message);
      // The OS owns the temporary-directory lifetime after a successful open.
      // Keeping the verified copy read-only avoids silently discarding edits on
      // an arbitrary timer while still preventing it from becoming an export.
      return { ok: true };
    } catch (error) {
      if (root) fs.rm(root, { recursive: true, force: true }, () => undefined);
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  });
  // 클립보드 이미지는 경로가 없다 — main이 내용을 비공개 파일로 고정하고 같은 등급의
  // capability를 돌려준다. 그래야 붙여넣기가 드롭·파일선택과 같은 첨부 경로를 탄다.
  registerAppControlDomainIpc(ipcMain, "fs:grantPastedImage", (input: unknown) =>
    grantPastedImage((input ?? {}) as { mediaType?: unknown; bytes?: unknown }));
  // Pasted audio, video and safe document data has no native Finder path. Main
  // owns the accepted MIME/extension and emits the same exact-file capability.
  registerAppControlDomainIpc(ipcMain, "fs:grantPastedAttachment", (input: unknown) =>
    grantPastedAttachment((input ?? {}) as { mediaType?: unknown; bytes?: unknown }));
  ipcMain.handle("fs:openPath", async (_e, target: string): Promise<{ ok: boolean; message?: string }> => {
    const raw = String(target || "").trim();
    if (!raw) return { ok: false, message: "No file or URL was provided." };
    try {
      if (/^https?:\/\//i.test(raw)) {
        await shell.openExternal(raw);
        return { ok: true };
      }
      let localPath = raw;
      if (raw.startsWith("file://")) {
        localPath = fileURLToPath(raw);
      } else if (raw.startsWith("agentlas://localfile/")) {
        const parsed = new URL(raw);
        localPath = parsed.searchParams.get("p") || "";
      }
      if (!path.isAbsolute(localPath)) {
        return { ok: false, message: "Only absolute local paths can be opened." };
      }
      if (!fs.existsSync(localPath)) {
        return { ok: false, message: `File does not exist: ${localPath}` };
      }
      const message = await shell.openPath(localPath);
      return message ? { ok: false, message } : { ok: true };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle("fs:showItemInFolder", async (_e, target: string): Promise<{ ok: boolean; message?: string }> => {
    const raw = String(target || "").trim();
    if (!raw) return { ok: false, message: "No file or folder was provided." };
    try {
      let localPath = raw;
      if (raw.startsWith("file://")) {
        localPath = fileURLToPath(raw);
      } else if (raw.startsWith("agentlas://localfile/")) {
        const parsed = new URL(raw);
        localPath = parsed.searchParams.get("p") || "";
      }
      if (!path.isAbsolute(localPath)) {
        return { ok: false, message: "Only absolute local paths can be shown in folder." };
      }
      if (!fs.existsSync(localPath)) {
        return { ok: false, message: `File does not exist: ${localPath}` };
      }
      shell.showItemInFolder(localPath);
      return { ok: true };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  });
  // The person's Undo under an answer's files: writes the answer's own edits back out of the conversation's work folder (fs/turn-revert.ts).
  ipcMain.handle("fs:revertTurnEdits", (event, chatId: unknown, files: unknown) => {
    assertTrustedSitePublishIpcSender(event);
    return revertTurnEdits(chatId, files);
  });
  // 산출물 내보내기 — 네이티브 저장 다이얼로그로 사용자가 고른 위치에 텍스트를 쓴다(lock-in 없음).
  ipcMain.handle(
    "fs:saveTextFile",
    async (e, suggestedName: string, content: string): Promise<{ ok: boolean; path?: string; canceled?: boolean; error?: string }> => {
      const win = BrowserWindow.fromWebContents(e.sender);
      try {
        const res = await dialog.showSaveDialog(win ?? undefined!, {
          defaultPath: portableFileName(typeof suggestedName === "string" ? suggestedName : "", "export.txt"),
        });
        if (res.canceled || !res.filePath) return { ok: false, canceled: true };
        fs.writeFileSync(res.filePath, content, "utf8");
        return { ok: true, path: res.filePath };
      } catch (err) {
        return { ok: false, error: (err as Error).message };
      }
    },
  );

  // ── workspace (채팅별 working_folder) ───────────────────
  ipcMain.handle("workspace:selectFolder", async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    return pickDirectory(win);
  });
  registerAppControlDomainIpc(ipcMain, "workspace:get", (chatId: string) => getChatWorkingFolder(chatId));
  registerAppControlDomainIpc(ipcMain, "workspace:set", (chatId: string, grant: FsPathGrant | null) => {
    setChatWorkingFolder(chatId, grant ? pathFromGrant(grant, "directory") : null);
  });
  registerAppControlDomainIpc(ipcMain, "workspace:setFromProject", (chatId: string, projectId: string) => {
    const project = getProject(projectId);
    if (!project?.folderPath) throw new Error("The project does not have a working folder.");
    // Project paths can only be written by the grant-validating project handlers
    // below. Existing rows are trusted main-owned migration state.
    setChatWorkingFolder(chatId, project.folderPath);
  });
  registerAppControlDomainIpc(ipcMain, "workspace:defaultRunFolder", () => {
    try {
      return agentRunCwd();
    } catch {
      return null;
    }
  });

  // ── auth (agentlas.cloud 구글 로그인) ───────────────────
  registerAppControlDomainIpc(ipcMain, "auth:getSession", () => getAuthSession());
  registerAppControlDomainIpc(ipcMain, "orgSeat:status", () => orgSeatStatus());
  ipcMain.handle("auth:signInWithGoogle", async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const session = await signInWithGoogle(win);
    if (session.signedIn) {
      // Only phones bound to a DIFFERENT workspace lose their credential. The
      // same account signing in again keeps every pairing — revoking there was
      // a large part of why no pairing ever survived.
      reconcileMobileBridgeDevicesForAccount(userDataDir());
      // Replace any mounted previous-account slice immediately from B's local
      // cache (often []); network reconciliation may take up to the timeout.
      failCloseActiveHubBookmarks();
      broadcastHubBookmarkSnapshot();
      void syncHubBookmarks({ rerunIfBusy: true });
    }
    return session;
  });
  ipcMain.handle("auth:signInWithBrowser", async () => {
    const session = await signInWithBrowser();
    if (session.signedIn) {
      reconcileMobileBridgeDevicesForAccount(userDataDir());
      failCloseActiveHubBookmarks();
      broadcastHubBookmarkSnapshot();
      void syncHubBookmarks({ rerunIfBusy: true });
    }
    return session;
  });
  ipcMain.handle("auth:signOut", async () => {
    // Signing out stops the bridge from serving (desktopSessionActive gate) but
    // does not delete pairings: signing back into the same account must restore
    // them. A different account signing in revokes them at that point.
    await signOut();
    // 계정 하나 = One 하나: 로그아웃하면 방금 계정의 One 이름·얼굴이 화면에 남지 않게 다시 읽힌다.
    noteOneProfileAccountMaybeChanged();
    reconcileMobileBridgeDevicesForAccount(userDataDir());
    failCloseActiveHubBookmarks();
    broadcastHubBookmarkSnapshot();
    void syncHubBookmarks();
  });

  // ── usage (LLM 엔진 사용량 — 프로바이더 OAuth usage) ─────
  registerAppControlDomainIpc(ipcMain, "usage:setSubscriptionCreditUse", (enabled: unknown) => {
    if (typeof enabled !== "boolean") throw new Error("invalid subscription credit preference");
    const saved = setSubscriptionCreditUse(enabled);
    clearDetectCache();
    return saved;
  });
  registerAppControlDomainIpc(ipcMain, "usage:snapshot", async (opts?: unknown) => {
    if (developmentEffectsSuppressed()) return getUsageSnapshot();
    const force = !!opts && typeof opts === "object" && !Array.isArray(opts)
      && (opts as { force?: unknown }).force === true;
    // Usage와 설치 버전을 같은 영수증으로 반환한다. 최신 확인/업데이트 자체는
    // single-flight 백그라운드라 사용량 UI를 기다리게 하지 않는다.
    const [snapshot, runtimes] = await Promise.all([
      getUsageSnapshot(force ? { force: true } : undefined),
      observeRuntimes(force),
    ]);
    return {
      ...snapshot,
      runtimeVersions: runtimeVersionsWithAutoUpdate(runtimes),
    };
  });
  // Renderer는 임의 invalidate를 할 수 없다. allowlist+main cooldown 아래 대상 Provider만 원자적으로 재시도한다.
  registerAppControlDomainIpc(ipcMain, "usage:retry", async (providerId?: unknown) => {
    if (!isUsageRetryProviderId(providerId)) throw new Error("invalid usage retry provider");
    if (developmentEffectsSuppressed()) return retryUsageProvider(providerId);
    const result = await retryUsageProvider(providerId);
    if (result.attempted) clearDetectCache();
    const runtimes = await observeRuntimes(result.attempted);
    return {
      ...result,
      snapshot: {
        ...result.snapshot,
        runtimeVersions: runtimeVersionsWithAutoUpdate(runtimes),
      },
    };
  });

  // ── AI 사용 잔액 조회. 과거 Hub 수익 전송 IPC는 refusal-only. ─────────
  registerAppControlDomainIpc(ipcMain, "billing:getCredits", (input?: { force?: boolean }) => getBillingCredits(input?.force === true ? { force: true } : { maxAgeMs: 2_000 }));
  registerAppControlDomainIpc(ipcMain, "billing:getPlans", () => getBillingPlans());
  registerAppControlDomainIpc(ipcMain, "billing:checkoutReadiness", (input: { plan?: unknown; cycle?: unknown }) => getBillingCheckoutReadinessForPaywall(input ?? {}));
  registerAppControlDomainIpc(ipcMain, "billing:transferEarnings", (credits: number) => transferEarnings(credits));
  // Reset ticket and invite: plain handlers behind the trusted-window check, on purpose outside the app-control catalog
  // (a ticket is spent only by the owner pressing the button; no agent operation reaches it).
  ipcMain.handle("billing:resetUsage", (event, input: { idempotencyKey?: unknown }) => { assertTrustedSitePublishIpcSender(event); return resetBillingUsage(input ?? {}); });
  ipcMain.handle("billing:friendInvite", (event) => { assertTrustedSitePublishIpcSender(event); return getFriendInvite(); });
  ipcMain.handle("billing:claimFriendInvite", (event, input: { inviteCode?: unknown }) => { assertTrustedSitePublishIpcSender(event); return claimFriendInvite(input ?? {}); });

  // ── 프롬프트 저장소 — 웹 /api/prompts 프록시(쿠키+Origin, billing 패턴) ──────
  registerAppControlDomainIpc(ipcMain, "promptHub:list", (params?: { q?: string; category?: string }) => listHubPrompts(params));
  registerAppControlDomainIpc(ipcMain, "promptHub:get", (slug: string) => getHubPrompt(slug));
  registerAppControlDomainIpc(
    ipcMain, "promptHub:unlock",
    (input: { slug: string; unlockIntentId: string }) => unlockHubPrompt(input),
  );
  registerAppControlDomainIpc(
    ipcMain, "promptHub:unlockStatus",
    (input: { slug: string; unlockIntentId: string }) => getHubPromptUnlockStatus(input),
  );
  registerAppControlDomainIpc(
    ipcMain, "promptHub:taste",
    (input: { slug: string; tasteIntentId: string }) => tasteHubPrompt(input),
  );
  registerAppControlDomainIpc(
    ipcMain, "promptHub:tasteStatus",
    (input: { slug: string; tasteIntentId: string }) => getHubPromptTasteStatus(input),
  );
  registerAppControlDomainIpc(
    ipcMain, "promptHub:startChat",
    (input: { intentId: string; body: string; seedOnly?: boolean }) => createOrReplayPromptChat(input),
  );
  registerAppControlDomainIpc(ipcMain, "promptHub:tastes", () => listHubPromptTastes());
  registerAppControlDomainIpc(ipcMain, "promptHub:bookmarks", () => listHubPromptBookmarks());
  registerAppControlDomainIpc(ipcMain, "promptHub:bookmarkAdd", (slug: string) => addHubPromptBookmark(slug));
  registerAppControlDomainIpc(ipcMain, "promptHub:bookmarkRemove", (slug: string) => removeHubPromptBookmark(slug));


  // ── 에이전트 전역 durable 메모리 — 프로젝트 귀속 콘텐츠는 이 표면에서 제외 ──
  registerAppControlDomainIpc(ipcMain, "agentMemory:entries", (agentId: string, limit?: number) =>
    listMemoryEntriesForAgentUi(agentId, Math.min(Math.max(Number(limit) || 100, 1), 300)),
  );
  // Agentlas 2.0 the stores the union read skipped for this agent/project, as codes (the inspector line "this store could not be read (reason)").
  ipcMain.handle("agentMemory:skipped-stores", async (_e, scope: unknown) => {
    const input = (scope && typeof scope === "object" ? scope : {}) as { agentId?: unknown; projectPath?: unknown; projectId?: unknown };
    const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value : null);
    return (await import("./memory/store")).listSkippedMemoryStores({ agentId: text(input.agentId), projectPath: text(input.projectPath), projectId: text(input.projectId) });
  });
  registerAppControlDomainIpc(ipcMain, "agentLearning:summary", (agentId: string) => getAgentLearningSummary(agentId));

  // Agentlas 2.0 redesign backend C: the first-run cleanup's open codes and whether it finished. Read-only, renderer-only (outside the app-control catalog, like buildWorkbench:*); a sender that is
  // not the app window's trusted top frame gets a code. No timer and no push: the screen reads when it opens.
  ipcMain.handle("firstRun:status", async (event): Promise<FirstRunStatusAnswer> => {
    try { assertTrustedSitePublishIpcSender(event); } catch { return { ok: false, code: "untrusted_sender" }; }
    try {
      const { readFirstRunStatus } = await import("./migration/first-run-status");
      const { activeMemoryOwnerNamespace } = await import("./memory/database");
      let ownerNamespace: string | null = null;
      try { ownerNamespace = activeMemoryOwnerNamespace(); } catch { ownerNamespace = null; }
      return { ok: true, ...readFirstRunStatus({ db: getDb(), ownerNamespace }) };
    } catch { return { ok: false, code: "unavailable" }; }
  });

  // Agentlas 2.0 BB-1a: the line's [Retry] and its change signal. `firstRun:retry` lifts what the cleanup is stopped on (first-run.ts `retryFirstRun`; closed refusal words, never a throw) and
  // `firstRun:changed` tells every window once per burst that the state `firstRun:status` answers has changed (gate.ts; no timer). Renderer-only, like the status.
  ipcMain.handle("firstRun:retry", async (event): Promise<FirstRunRetryAnswer> => {
    try { assertTrustedSitePublishIpcSender(event); } catch { return { ok: false, code: "untrusted_sender" }; }
    try { return (await import("./migration/first-run")).retryFirstRun(); } catch { return { ok: false, code: "unavailable" }; }
  });
  void import("./migration/gate").then(({ onFirstRunStateChange }) => {
    onFirstRunStateChange(() => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed() && !win.webContents.isDestroyed()) { try { win.webContents.send("firstRun:changed"); } catch { /* renderer may be closing */ } }
      }
    });
  }).catch(() => undefined);

  // ── 기존 메모리 가져오기 (Phase 1b) — 레거시 마크다운 폴더 → 멤버/팀/공유 메모리 ──
  //   dry-run 미리보기(어느 멤버·kind로 들어갈지) + 적용. 미리보기는 경로 미지정 시
  //   폴더 선택 대화상자를 연다. 원본 경로/자격증명은 렌더러로 반환하지 않는다.
  ipcMain.handle("memory:import-preview", async (event, agentId: string, sourcePath?: string) => {
    const assertCurrent = captureMemoryImportOwner();
    let resolvedPath = typeof sourcePath === "string" ? sourcePath.trim() : "";
    if (!resolvedPath) {
      const win = BrowserWindow.fromWebContents(event.sender);
      const picked = await dialog.showOpenDialog(win ?? undefined!, {
        title: "Choose a folder or markdown file to import memory from",
        properties: ["openDirectory", "openFile"],
        filters: [{ name: "Markdown", extensions: ["md", "markdown", "mdx", "txt"] }],
      });
      if (picked.canceled || picked.filePaths.length !== 1) return null;
      resolvedPath = picked.filePaths[0];
    }
    assertCurrent();
    return importMemoryPreview({ agentId, sourcePath: resolvedPath }, { assertCurrent });
  });
  registerAppControlDomainIpc(ipcMain, "memory:import-apply", (agentId: string, sourcePath: string) =>
    importMemoryApply({ agentId, sourcePath: String(sourcePath ?? "").trim() }));

  // Agentlas 2.0 the Experience Chip read channels are gone (chips were absorbed into agent memory,; nothing in the renderer, the phone, app control or
  // automations called them). What stays is the owner's way to take an already uploaded chip back from the cloud: cloudList / cloudReconcile / cloudWithdraw.
  // The tables keep their rows until 2.1 (docs/Agentlas2.0/DELETION-CANDIDATES.md).
  registerAppControlDomainIpc(ipcMain, "agents:borrowed-profiles", () => listBorrowedAgentProfiles());
  // Agentlas 2.0 설치하지 않고 둔 로컬 에이전트 후보(구 엔진 큐 항목·카드 스캔). 읽기만 하고, 가져오기는 사용자가 고른 폴더 하나씩.
  ipcMain.handle("agents:held-local", async () => (await import("./agents/hephaestus-sync")).listHeldLocalAgents());
  ipcMain.handle("agents:import-held-local", async (_e, ref: unknown) =>
    (await import("./agents/hephaestus-sync")).importHeldLocalAgent(typeof ref === "string" ? ref : ""));
  // Agentlas 2.0 Dashboard cards / Agents "rooms" tab / pending trace cleanup after an agent is removed (renderer-only reads).
  registerAgentSurfaceIpc(ipcMain, getDb);
  ipcMain.handle("agents:legacyStructures", async () => (await import("./agents/legacy-structures")).listLegacyStructures());
  ipcMain.handle("agents:convertLegacyStructure", async (_e, id: unknown, type: unknown) =>
    (await import("./agents/legacy-structures")).convertLegacyStructure(typeof id === "string" ? id : "", type === "team" ? "team" : type === "firm" ? "firm" : ("" as never)));
  ipcMain.handle("agents:deleteLegacyStructure", async (_e, id: unknown, type: unknown) =>
    (await import("./agents/legacy-structures")).deleteLegacyStructure(typeof id === "string" ? id : "", type === "team" ? "team" : type === "firm" ? "firm" : ("" as never)));
  registerAppControlDomainIpc(ipcMain, "agents:exact-bindings", () => listInstalledAgentHubBindings());
  registerAppControlDomainIpc(ipcMain, "agents:borrowed-ontology-graph", (profileId: string) =>
    getBorrowedAgentOntologyGraph(profileId));

  // ── v74 에이전트 사용 원장 + 북마크 ─────────────────────────────────────────
  registerAppControlDomainIpc(ipcMain, "agents:usage-summary", () => listAgentUsageSummary());
  registerAppControlDomainIpc(ipcMain, "agents:set-bookmark", (agentId: string, bookmarked: boolean) =>
    setAgentBookmark(agentId, bookmarked === true));
  registerAppControlDomainIpc(ipcMain, "experience:cloudList", (packId: string) => listExperienceCloudUploads(packId));
  registerAppControlDomainIpc(ipcMain, "experience:cloudReconcile", (input: ExperienceCloudReconcileInput) =>
    reconcileExperienceCloudUpload(input.localUploadId));
  registerAppControlDomainIpc(ipcMain, "experience:cloudWithdraw", (input: ExperienceCloudWithdrawInput) =>
    withdrawExperienceFromCloud(input));

  // ── 유휴 드리밍 큐레이션 — 옵트인 설정(기본 OFF) + 상태 ─────────────────────
  registerAppControlDomainIpc(ipcMain, "memoryDreaming:status", () => getDreamingStatus());
  registerAppControlDomainIpc(ipcMain, "memoryDreaming:setEnabled", (enabled: unknown) => {
    setDreamingEnabled(enabled === true);
    return getDreamingStatus();
  });

  // ── confirm (확인 요청 — 챗에서 사용자 결정 대기) ────────
  ipcMain.handle("confirm:answerDelegatedQuestion", (_e, input: import("../shared/one-dispatch-presentation").OneDispatchQuestionAnswer) => {
    assertTrustedSitePublishIpcSender(_e);
    return answerOneDispatchQuestion(input);
  });
  registerAppControlDomainIpc(ipcMain, "confirm:listPending", () => listPendingConfirmationsFor(windowScopeViewer()));
  registerAppControlDomainIpc(ipcMain, "confirm:commitAnswer", (input: {
    chatId?: unknown;
    reply?: unknown;
    sourceMessageId?: unknown;
    continuation?: unknown;
  }) => {
    const raw = input?.continuation && typeof input.continuation === "object" && !Array.isArray(input.continuation)
      ? input.continuation as Record<string, unknown>
      : undefined;
    const chatId = typeof input?.chatId === "string" ? input.chatId : "";
    const reply = typeof input?.reply === "string" ? input.reply : "";
    const sealed = raw ? rendererInvocationRequest({
      chatId,
      userPrompt: reply,
      ...(raw.locale === "ko" || raw.locale === "en" ? { locale: raw.locale } : {}),
      ...(raw.permissions === "read" || raw.permissions === "write" || raw.permissions === "full"
        ? { permissions: raw.permissions }
        : {}),
      ...(raw.sessionRouting === true ? { sessionRouting: true } : {}),
      ...(raw.runtimeSelection && typeof raw.runtimeSelection === "object" && !Array.isArray(raw.runtimeSelection)
        ? { runtimeSelection: raw.runtimeSelection as RuntimeSelection }
        : {}),
    }) : undefined;
    return commitPendingConfirmationAnswer(
      chatId,
      reply,
      typeof input?.sourceMessageId === "string" ? input.sourceMessageId : undefined,
      sealed ? {
        locale: sealed.locale,
        permissions: sealed.permissions,
        sessionRouting: sealed.sessionRouting,
        runtimeSelection: sealed.runtimeSelection,
      } : undefined,
    );
  });
  ipcMain.handle("confirm:continueAnswer", (_e, input: {
    chatId?: unknown;
    sourceMessageId?: unknown;
    reply?: unknown;
  }) => {
    assertTrustedSitePublishIpcSender(_e);
    return invocationService.continueCommittedQuestion(
      typeof input?.chatId === "string" ? input.chatId : "",
      typeof input?.sourceMessageId === "string" ? input.sourceMessageId : "",
      typeof input?.reply === "string" ? input.reply : "",
      admitMainInvocation(typeof input?.chatId === "string" ? input.chatId : ""),
    );
  });
  registerAppControlDomainIpc(ipcMain, "confirm:committedAnswers", (chatId: unknown) =>
    listCommittedQuestionAnswers(typeof chatId === "string" ? chatId : ""));
  registerAppControlDomainIpc(ipcMain, "confirm:snooze", (input: { chatId?: unknown; sourceMessageId?: unknown; resumeAt?: unknown }) =>
    snoozePendingConfirmation(
      typeof input?.chatId === "string" ? input.chatId : "",
      typeof input?.sourceMessageId === "string" ? input.sourceMessageId : "",
      typeof input?.resumeAt === "string" ? input.resumeAt : "",
    ));

  // ── attention (Dock/taskbar/app badge — 놓치면 에이전트가 멈추는 승인 요청) ─────
  ipcMain.handle("attention:setPendingConfirmations", (e, count: number) => {
    applyPendingConfirmationAttention(BrowserWindow.fromWebContents(e.sender), count);
  });

  // ── runtime ─────────────────────────────────────────────
  registerAppControlDomainIpc(ipcMain, "runtime:detect", (force?: boolean) => {
    // A forced check is the person asking again: a failed ACP listing is retried now instead of after its backoff.
    if (force === true) forgetFailedAcpModelProbes();
    return observeRuntimes(force === true);
  });
  registerAppControlDomainIpc(ipcMain, "runtime:setActive", (selection: RuntimeSelection) =>
    setActiveRuntime(selection),
  );
  // 역할 풀: 순서 있는 후보 목록 + 현재 선택/스킵 사유. set은 전체 교체(순서=우선순위).
  registerAppControlDomainIpc(ipcMain, "runtime:listRoleMembers", () => desktopRuntimeRolePoolState());
  registerAppControlDomainIpc(
    ipcMain, "runtime:setRoleMembers",
    async (role: RuntimeRole, selections: RuntimeSelection[]) => {
      setModelRoleMembersStore(role, selections);
      clearDetectCache();
      await detectRuntimes();
      // Every mounted model chip holds its own inventory and pool pick: without this event they keep the pool from before the change.
      emitDesktopStoreChange({ entity: "runtime" });
      return desktopRuntimeRolePoolState();
    },
  );
  // 온보딩 AI 단계가 끝날 때 — 연결한 것으로 오케스트레이터·워커 풀을 처음 채운다.
  registerAppControlDomainIpc(ipcMain, "runtime:seedFirstRunRoles", async (apiChoice?: unknown) => {
    const seed = await seedFirstRunRoles(apiChoice);
    if (seed.seeded) emitDesktopStoreChange({ entity: "runtime" });
    return seed;
  });
  registerAppControlDomainIpc(ipcMain, "runtime:installCli", (kind: InstallableCli) => installCli(kind));
  // First-run chat repair helper: one read-only, no-tools model call (Agentlas Light's free allowance first, then a signed-in CLI).
  registerAppControlDomainIpc(ipcMain, "runtime:adviseCliRepair", (input: unknown) => adviseCliRepair(input));
  ipcMain.handle("runtime:openCliLogin", async (_e, kind: ManageableCli) => {
    // 로그인 터미널을 여는 시점에 감지/사용량 캐시를 즉시 무효화 — 로그인 완료가
    // watchRecovery 폴링(및 그 이후 일반 폴링)에 재시작 없이 바로 반영되게 한다.
    // The owner pressing "Log in" is the signal that the old "signed out" fact is stale; if the login is abandoned the next run writes it again.
    // The window only opens here: no signal yet (a kept request is released by the finished sign-in, main.ts account watch).
    forgetRuntimeSignIn({ kind }, { signal: false });
    forgetFailedAcpModelProbes();
    clearDetectCache();
    if (kind === "claude-code" || kind === "codex") invalidateUsage(kind);
    const runtimes = await detectRuntimes();
    const selected = runtimes.find((runtime) => runtime.kind === kind && runtime.active)
      ?? runtimes.find((runtime) => runtime.kind === kind);
    return openCliLogin(kind, selected?.source);
  });
  // 연결 팝업: 확인 → 설치 → 로그인(브라우저) → 확인 → 완료. 초록불은 살아 있는 확인 뒤에만.
  setRuntimeConnectEmitter((snapshot) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send("runtime:connectEvent", snapshot);
    }
  });
  const openRuntimeLoginUrl = (url: string) => {
    if (!/^https:\/\//i.test(url)) return Promise.reject(new Error("untrusted-runtime-login-url"));
    return shell.openExternal(url);
  };
  const refreshRuntimeAfterLogin = (kind: ConnectableRuntime) => {
    // A finished connect popup is a live sign-in: an earlier signed-out observation is out of date.
    forgetRuntimeSignIn({ kind });
    forgetFailedAcpModelProbes();
    clearDetectCache();
    if (kind === "claude-code" || kind === "codex") invalidateUsage(kind);
    emitDesktopStoreChange({ entity: "runtime" });
  };
  const runtimeConnector = defaultRuntimeConnector(openRuntimeLoginUrl, refreshRuntimeAfterLogin);
  const accountConnector = defaultRuntimeConnector(openRuntimeLoginUrl, refreshRuntimeAfterLogin, {
    tryAcquire: (kind) => runtimeConnector.get(kind)?.phase === "running" ? null : tryAcquireRuntimeMaintenance(),
    committed: (kind) => {
      if (kind === "codex") (require("./runtime/codex-session") as typeof import("./runtime/codex-session")).disposeCodexSessionPool();
      else (require("./runtime/claude-session") as typeof import("./runtime/claude-session")).disposeClaudeSessionPool();
      (require("./runtime/runtime-account") as typeof import("./runtime/runtime-account")).forgetRuntimeAccountCache();
      refreshRuntimeAfterLogin(kind);
    },
    emit: (snapshot) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.webContents.send("runtime:accountSwitchEvent", snapshot);
      }
    },
  });
  app.once("before-quit", () => {
    runtimeConnector.disposeAll();
    accountConnector.disposeAll();
  });
  const connectable = (kind: unknown): kind is ConnectableRuntime =>
    typeof kind === "string" && (CONNECTABLE_RUNTIMES as readonly string[]).includes(kind);
  registerAppControlDomainIpc(ipcMain, "runtime:probeAuth", (kind?: ConnectableRuntime | null, force?: boolean) =>
    connectable(kind) ? probeRuntimeAuthCached(kind, force === true) : probeAllRuntimeAuth(force === true));
  const trustRuntimeAccountSender = (event: IpcMainInvokeEvent) => {
    const frame = event.senderFrame;
    if (isAppControlEvent(event) || !frame || frame !== event.sender.mainFrame
      || !isTrustedSiteRendererUrl(frame.url) || !BrowserWindow.fromWebContents(event.sender)) {
      throw new Error("untrusted-runtime-account-sender");
    }
  };
  ipcMain.handle("runtime:accountIdentity", (event, kind: unknown, force?: boolean) => {
    trustRuntimeAccountSender(event);
    if (!isSwitchableRuntimeAccount(kind)) throw new Error("unsupported-runtime-account");
    return runtimeAccountIdentity(kind, force === true);
  });
  ipcMain.handle("runtime:connectSwitchAccount", (event, kind: unknown) => {
    trustRuntimeAccountSender(event);
    if (!isSwitchableRuntimeAccount(kind)) throw new Error("unsupported-runtime-account");
    return accountConnector.start(kind, { switchAccount: true });
  });
  ipcMain.handle("runtime:cancelSwitchAccount", (event, kind: unknown) => {
    trustRuntimeAccountSender(event);
    return isSwitchableRuntimeAccount(kind) ? accountConnector.cancel(kind) : null;
  });
  ipcMain.handle("runtime:connectStart", (_e, kind: ConnectableRuntime): PublicRuntimeConnectSnapshot => {
    if (!connectable(kind)) throw new Error(`Unknown runtime: ${String(kind)}`);
    if (accountConnector.get(kind)?.phase === "running") throw new Error("runtime_busy");
    return runtimeConnector.start(kind) as PublicRuntimeConnectSnapshot;
  });
  ipcMain.handle("runtime:connectCancel", (_e, kind: ConnectableRuntime) =>
    (connectable(kind) ? runtimeConnector.cancel(kind) as PublicRuntimeConnectSnapshot | null : null));
  ipcMain.handle("runtime:connectGet", (_e, kind: ConnectableRuntime) =>
    (connectable(kind) ? runtimeConnector.get(kind) as PublicRuntimeConnectSnapshot | null : null));
  // 앱 시작 때 한 번 — 설치된 런타임의 로그인을 실제로 물어 둔다(결과는 60초 캐시).
  setTimeout(() => { void probeAllRuntimeAuth(true).catch(() => undefined); }, 4_000).unref?.();
  registerAppControlDomainIpc(ipcMain, "runtime:updateCli", async (kind: ManageableCli) => {
    const releaseMaintenance = tryAcquireRuntimeMaintenance();
    if (!releaseMaintenance) {
      return {
        ok: false,
        message: "CLI update deferred until active chats and automations finish",
      };
    }
    try {
      const runtimes = await detectRuntimes();
      const selected = runtimes.find((runtime) => runtime.kind === kind && runtime.active)
        ?? runtimes.find((runtime) => runtime.kind === kind);
      const result = await updateCli(kind, selected?.source);
      if (result.ok) {
        forgetFailedAcpModelProbes();
        clearDetectCache();
        // CLI 교체는 이미 떠 있는 상주 프로세스의 바이너리를 바꾸지 않는다. 자동 업데이트
        // 경로와 같은 정리 계약을 수동 업데이트에도 적용해, 다음 턴이 새 CLI로 시작하게 한다.
        disposeAcpSessionPool();
        disposeClaudeSessionPool();
        disposeCodexSessionPool();
        disposeAntigravitySessionPool();
        // 렌더러의 IPC/view snapshot도 즉시 비우게 한다. TTL(최대 5분)을 기다리거나 모델
        // 선택을 다시 눌러야 연결이 살아나는 현재 증상을 막는다.
        emitDesktopStoreChange({ entity: "runtime" });
      }
      return result;
    } finally {
      releaseMaintenance();
    }
  });
  registerAppControlDomainIpc(ipcMain, "runtime:listCommands", (scope?: { chatId?: string; projectId?: string }) => {
    if (scope === undefined) return listRuntimeCommands();
    if (!scope || typeof scope !== "object" || Array.isArray(scope)
      || Object.keys(scope).some(key => key !== "chatId" && key !== "projectId")) return [];
    if (scope.chatId !== undefined) {
      if (scope.projectId !== undefined || typeof scope.chatId !== "string") return [];
      const chat = getChat(scope.chatId);
      if (!chat) return [];
      return workRuntimeCommands(chat.projectId ? getProject(chat.projectId)?.folderPath : null, chat.id);
    }
    if (scope.projectId === undefined) return workRuntimeCommands();
    const project = typeof scope.projectId === "string" && getProject(scope.projectId);
    return project ? workRuntimeCommands(project.folderPath) : [];
  });
  registerAppControlDomainIpc(
    ipcMain, "runtime:listModels",
    (sel: { kind: RuntimeKind; backend?: RuntimeBackend | null; availableModels?: string[] | null }) =>
      listRuntimeModels(sel.kind, sel.backend ?? null, sel.availableModels ?? null, Date.now()),
  );
  /*
   * 실행 완료 알람. 값은 main 이 소유하고 렌더러는 패치만 보낸다 —
   * 저장된 값이 곧 알림 판단의 입력이라, 렌더러가 임의 모양을 쓰게 두면 안 된다.
   */
  registerAppControlDomainIpc(ipcMain, "usageStats:get", async () => (await import("./usage/usage-events")).usageStatsEnabled());
  registerAppControlDomainIpc(ipcMain, "usageStats:set", async (enabled: unknown) => (await import("./usage/usage-events")).setUsageStatsEnabled(enabled === true));
  registerAppControlDomainIpc(ipcMain, "runAlerts:get", () => getRunAlerts());
  registerAppControlDomainIpc(ipcMain, "runAlerts:set", (patch: unknown) => setRunAlerts(patch));
  ipcMain.handle("runAlerts:preview", () => {
    // 설정 화면에서 "지금 들어보기". 저장값 그대로 한 번 울려, 켜 놓고도 안 들리는
    // (OS 알림 권한이 꺼져 있는) 상태를 사용자가 그 자리에서 알 수 있게 한다.
    const settings = getRunAlerts();
    fireRunAlert({
      decision: { alert: true, kind: "done" },
      settings: { ...settings, enabled: true, notification: true },
      locale: app.getLocale().toLowerCase().startsWith("ko") ? "ko" : "en",
      goal: app.getLocale().toLowerCase().startsWith("ko") ? "알림 미리듣기" : "Alert preview",
    });
    return settings;
  });
  registerAppControlDomainIpc(ipcMain, "agentRuntime:list", () => listAgentRuntimeOverrides());
  registerAppControlDomainIpc(
    ipcMain, "agentRuntime:get",
    (scope: AgentRuntimeOverrideScope, targetId: string) =>
      getAgentRuntimeOverride(scope, targetId),
  );
  registerAppControlDomainIpc(
    ipcMain, "agentRuntime:set",
    (input: AgentRuntimeOverrideSetInput) => setAgentRuntimeOverride(input),
  );
  registerAppControlDomainIpc(
    ipcMain, "agentRuntime:remove",
    (scope: AgentRuntimeOverrideScope, targetId: string) =>
      removeAgentRuntimeOverride(scope, targetId),
  );

  // ── secrets (macOS Keychain) ────────────────────────────
  registerAppControlDomainIpc(ipcMain, "secrets:saveApiKey", async (backend: RuntimeBackend, key: string) => {
    await saveApiKey(backend, key);
    forgetRuntimeSignIn({ kind: "byok", backend });
    clearModelCache();
    clearDetectCache();
    emitDesktopStoreChange({ entity: "runtime" });
  });
  registerAppControlDomainIpc(ipcMain, "secrets:hasApiKey", (backend: RuntimeBackend) => hasApiKey(backend));
  registerAppControlDomainIpc(ipcMain, "secrets:deleteApiKey", async (backend: RuntimeBackend) => {
    await deleteApiKey(backend);
    forgetRuntimeSignIn({ kind: "byok", backend });
    clearModelCache();
    clearDetectCache();
    emitDesktopStoreChange({ entity: "runtime" });
  });
  
  // ── custom backend config ───────────────────────────────
  registerAppControlDomainIpc(ipcMain, "config:getCustomBaseUrl", () => {
    try {
      return readCustomBaseUrl() ?? "";
    } catch {
      // Unknown is not an empty setting: callers must not overwrite the saved URL.
      throw new Error("Custom API base URL could not be loaded");
    }
  });
  // 보안: 이 값은 byok.ts가 BYOK API 키를 Bearer로 보내는 baseUrl이 된다. 손상된 렌더러가
  // 임의 origin으로 재지정해 키를 탈취하지 못하게, 저장 전에 스킴/호스트를 검증한다.
  // 정상 사용(공개 https API, 로컬/LAN http LLM)은 그대로 허용 — 부작용 없음.
  registerAppControlDomainIpc(ipcMain, "config:setCustomBaseUrl", (url: unknown) => {
    const safe = validateCustomBaseUrl(typeof url === "string" ? url : "");
    getDb().prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('custom_base_url', ?)").run(safe);
    clearModelCache();
    clearDetectCache();
    emitDesktopStoreChange({ entity: "runtime" });
  });

  // ── 터미널 프로필(사용자 편집형 CLI 러너) ───────────────────────────
  // Paseo식: 각 프로필 = {id, name, template}. template의 {{{prompt}}}가 메시지로
  // 치환돼 CLI로 실행된다. 하드코딩된 claude/codex/antigravity와 달리 사용자가 어떤 CLI든
  // 등록·편집한다. (런타임 dispatch 배선은 후속 — 여기서는 저장/조회만.)
  // detect reads ACP-mode profiles through this store-backed reader (electron/runtime/acp-agents.ts).
  setAcpProfileReader(() => {
    try {
      const row = getDb().prepare("SELECT value FROM meta WHERE key = 'terminal_profiles'").get() as { value: string } | undefined;
      const parsed = row?.value ? JSON.parse(row.value) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  });
  registerAppControlDomainIpc(ipcMain, "config:getTerminalProfiles", () => {
    try {
      const row = getDb().prepare("SELECT value FROM meta WHERE key = 'terminal_profiles'").get() as { value: string } | undefined;
      if (!row?.value) return [];
      const parsed = JSON.parse(row.value);
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  });
  registerAppControlDomainIpc(ipcMain, "config:setTerminalProfiles", (profiles: unknown) => {
    // Shape rules live in shared/terminal-profiles.ts (template needs {{{prompt}}};
    // acp needs a command). Saved acp profiles are detected as kind "acp".
    const safe = sanitizeTerminalProfiles(profiles);
    getDb().prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('terminal_profiles', ?)").run(JSON.stringify(safe));
    return safe;
  });

  // ── 에이전트 동시성(스웜 크기) — 사양 기반 추천 + 사용자 슬라이더 ─────────
  /*
   * ★권한 안내는 문장이 아니라 버튼이어야 한다 — "시스템 설정 >
   * 개인정보 보호…를 켜세요"는 모르는 사람에겐 없는 것과 같다. 상태 조회는 실행 중인
   * **이 프로세스** 기준의 진실(isTrustedAccessibilityClient)이다 — 설치본에 켠 권한과
   * 개발 실행은 macOS가 서로 다른 앱으로 취급한다(사용자가 "이미 켰는데?"라고 한 실측 혼선의 뿌리).
   */
  registerAppControlDomainIpc(ipcMain, "system:computerUsePermissions", () => checkComputerUsePermissions());
  ipcMain.handle("system:openAccessibilitySettings", async event => {
    assertTrustedSitePublishIpcSender(event);
    const state = checkComputerUsePermissions();
    const result = await openSystemPermissionSettings(state.accessibility && !state.screenRecording ? "screen" : "accessibility");
    if (!result.ok) throw new Error(result.error);
  });
  registerAppControlDomainIpc(ipcMain, "system:concurrencyInfo", () => getAgentConcurrencyInfo());
  // 브리핑 인터뷰 모드 (smart / build-only / off)
  registerAppControlDomainIpc(ipcMain, "interview:getMode", () => getInterviewMode());
  registerAppControlDomainIpc(ipcMain, "interview:setMode", (mode: InterviewMode) => setInterviewMode(mode));
  registerAppControlDomainIpc(ipcMain, "system:setConcurrency", (value: unknown) => {
    setAgentConcurrency(Number(value));
    enforceAgentResidencyBudget();
    return getAgentConcurrencyInfo();
  });

  // ── env vault (글로벌 외부 API 키) ──────────────────────
  ipcMain.handle("credentialRecovery:list", (event) => {
    assertTrustedSitePublishIpcSender(event);
    return listCredentialRecoveryFailures();
  });
  ipcMain.handle("credentialRecovery:retry", (event, retryToken: unknown) => {
    assertTrustedSitePublishIpcSender(event);
    if (typeof retryToken !== "string" || retryToken.length > 128) return { status: "invalid-token" };
    return retryCredentialRecoveryFromUser(retryToken);
  });
  // Known env requirements: installed agents, installed MCP servers and the selected multimodal providers.
  const envKnownRequirements = () => {
    // Gather known requirements before touching credential storage.
    const agents = listInstalledAgents();
    type Aggregated = {
      hasValue: boolean;
      requiredBy: Array<{
        agentId: string;
        agentName: string;
        agentNameEn: string;
        label?: string;
        labelEn?: string;
        hint?: string;
        hintEn?: string;
      }>;
    };
    const map = new Map<string, Aggregated>();
    for (const a of agents) {
      for (const req of a.envRequirements) {
        const entry = map.get(req.key) ?? { hasValue: false, requiredBy: [] };
        entry.requiredBy.push({
          agentId: a.id,
          agentName: a.name,
          agentNameEn: a.nameEn,
          label: req.label,
          labelEn: req.labelEn,
          hint: req.hint,
          hintEn: req.hintEn,
        });
        map.set(req.key, entry);
      }
    }
    // 설치된 외부 MCP 서버가 요구하는 env도 합친다 — "어느 도구가 이 키를 쓰는지" 표시.
    for (const server of listInstalledServers()) {
      const catalog = server.catalogId ? getCatalogEntry(server.catalogId) : null;
      for (const key of server.envKeys) {
        const req = catalog?.envRequirements.find((r) => r.key === key);
        // A connection that holds its own account key is listed under that Vault key, not the global name (NH29).
        const vaultKey = credentialVaultKey(server, key);
        const entry = map.get(vaultKey) ?? { hasValue: false, requiredBy: [] };
        entry.requiredBy.push({
          agentId: `mcp:${server.id}`,
          agentName: `${server.name} (MCP)`,
          agentNameEn: `${server.nameEn || server.name} (MCP)`,
          label: req?.label,
          labelEn: req?.labelEn,
          hint: req?.hint,
          hintEn: req?.hintEn,
        });
        map.set(vaultKey, entry);
      }
    }
    // 멀티모달 전역 fallback provider가 요구하는 키도 환경변수 화면에 노출.
    for (const req of selectedMultimodalEnvRequirements(getMultimodalSettings())) {
      const entry = map.get(req.key) ?? { hasValue: false, requiredBy: [] };
      entry.requiredBy.push({
        agentId: `multimodal:${req.key}`,
        agentName: "Agentlas Multimodal Fallback",
        agentNameEn: "Agentlas Multimodal Fallback",
        label: req.label,
        labelEn: req.labelEn,
        hint: req.hint,
        hintEn: req.hintEn,
      });
      map.set(req.key, entry);
    }
    return [...map].map(([key, entry]) => ({ key, requiredBy: entry.requiredBy }));
  };
  registerAppControlDomainIpc(ipcMain, "env:list", async () => collectEnvStatus(envKnownRequirements(),
    { listKeys: listEnvKeys, hasValue: hasEnvVar, preview: previewEnvVar }));
  registerAppControlDomainIpc(ipcMain, "env:set", (key: string, value: string) => setEnvVar(key, value));
  registerAppControlDomainIpc(ipcMain, "env:has", (key: string) => hasEnvVar(key));
  ipcMain.handle("env:preview", (_e, key: string) => previewEnvVar(key));
  registerAppControlDomainIpc(ipcMain, "env:remove", (key: string) => deleteEnvVar(key));
  // One may rename a stored key after the owner says yes (the product rule: "볼트 입력이나 저장된 것 중 있는지 AI가
  // 찾고 물어보면 되지"); the value stays in Main. The inventory is value-free (no masked preview) for the same search.
  registerAppControlDomainIpc(ipcMain, "env:rename", async (from: string, to: string) => {
    // A model may rename a saved key on the owner's say-so, but never onto a runtime login name: a CLI that finds
    // OPENAI_API_KEY or ANTHROPIC_API_KEY switches the owner's subscription to metered billing (same rule as vault.use).
    if (appControlInvocationPermission() && (await import("./runtime/env-key-reach")).RUNTIME_AUTH_ENV_KEYS.has(to)) {
      throw new Error(`env_rename_runtime_login_key: ${to} is a runtime login name; the owner saves it in Settings`);
    }
    return renameEnvVar(from, to);
  });
  registerAppControlDomainIpc(ipcMain, "env:inventory", async () => (await collectEnvStatus(envKnownRequirements(),
    { listKeys: listEnvKeys, hasValue: hasEnvVar, preview: async () => null },
  )).map(({ key, requiredBy, hasValue }) => ({ key, requiredBy, hasValue })));

  // ── harness capability ports: UI / SDK / One app control use the same dispatcher as the model's harness_call ──
  // The owner's screen calls these with chat "ui", which the owner-only ports trust (cache billing, pricing, wire format, ui.action).
  // A model reaching the same handler through app.call is not the owner's screen: it gets its own scope and its own permission, so an
  // owner-only port refuses it as it refuses harness_call (audit; no production call has come this way).
  const harnessUiContext = () => {
    const viaAppControl = appControlInvocationPermission();
    return viaAppControl ? { chatId: "app-control", runId: "app-control", permission: viaAppControl } : { chatId: "ui", runId: "ui", permission: "full" as const };
  };
  registerAppControlDomainIpc(ipcMain, "harness:search", async (query: unknown, kind?: unknown) =>
    (await import("./harness/capability-ports")).searchHarness(typeof query === "string" ? query.slice(0, 500) : "", typeof kind === "string" ? kind as never : undefined));
  registerAppControlDomainIpc(ipcMain, "harness:describe", async (id: unknown) =>
    (await import("./harness/capability-ports")).describeHarness(typeof id === "string" ? id : "", harnessUiContext()), assertTrustedSitePublishIpcSender);
  registerAppControlDomainIpc(ipcMain, "harness:call", async (operation: unknown, args?: unknown) =>
    (await import("./harness/capability-ports")).callHarnessPort(typeof operation === "string" ? operation : "",
      args && typeof args === "object" && !Array.isArray(args) ? args as Record<string, unknown> : {}, harnessUiContext()), assertTrustedSitePublishIpcSender);

  // UI instances (inline result views): the renderer lists a chat's instances and hears every change; actions go
  // through harness:call "ui.action" (chat "ui" + args.chatId), i.e. the same dispatcher as everything else.
  // The composer's "@" menu: plugins of one conversation, by the same domain tool menu the model's lookups follow (harness/composer-mentions.ts).
  ipcMain.handle("composer:mentionPlugins", async (event, chatId: unknown) => {
    assertTrustedSitePublishIpcSender(event);
    return (await import("./harness/composer-mentions")).composerPluginMentions(typeof chatId === "string" && chatId.length <= 200 ? chatId : null);
  });
  // Slow keystrokes the renderer measured (timings only): written to <userData>/diagnostics/input-latency.jsonl.
  ipcMain.handle("diagnostics:inputLatency", async (event, report: unknown) => {
    assertTrustedSitePublishIpcSender(event);
    return (await import("./diagnostics/input-latency")).recordInputLatency(path.join(userDataDir(), "diagnostics"), report);
  });
  registerAppControlDomainIpc(ipcMain, "harness:uiList", async (chatId: unknown) =>
    (await import("./harness/ui-instances")).listUiInstances(typeof chatId === "string" ? chatId : ""));
  void import("./harness/ui-instances").then(({ onUiInstanceEvent, watchUiInstanceStore }) => {
    onUiInstanceEvent((event) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) { try { win.webContents.send("harness:uiChanged", event); } catch { /* renderer may be closing */ } }
      }
    });
    // Instances the daemon writes reach the renderer too.
    return watchUiInstanceStore();
  }).catch(() => undefined);

  // ── multimodal global fallback ─────────────────────────
  registerAppControlDomainIpc(ipcMain, "multimodal:listProviders", () => listMultimodalProviders());
  registerAppControlDomainIpc(ipcMain, "multimodal:getSettings", () => getMultimodalSettings());
  registerAppControlDomainIpc(ipcMain, "multimodal:saveSettings", (settings: Partial<MultimodalSettings>) =>
    saveMultimodalSettings(settings),
  );
  registerAppControlDomainIpc(ipcMain, "multimodal:status", () => getMultimodalStatus());

  // ── multimodal video generation ─────────────────────────
  registerAppControlDomainIpc(ipcMain, "multimodal:startVideo", (request) => startVideoJob(request));
  registerAppControlDomainIpc(ipcMain, "multimodal:getVideoJob", (id: string) => getVideoJob(id));
  registerAppControlDomainIpc(ipcMain, "multimodal:cancelVideo", (id: string) => cancelVideoJob(id));
  ipcMain.handle("multimodal:openVideoOutput", (_e, id: string) => openVideoOutput(id));
  registerAppControlDomainIpc(ipcMain, "multimodal:videoKeyStatus", () => videoKeyStatus());

  // ── team (설치된 에이전트) ─────────────────────────────
  // Archived agents (30 days unused) stay out of the default list; lookups by id and routing still reach them.
  registerAppControlDomainIpc(ipcMain, "team:list", () => withoutArchivedAgents(listInstalledAgents()));
  registerAppControlDomainIpc(ipcMain, "team:install", (slug: string) => installAgent(slug));
  registerAppControlDomainIpc(ipcMain, "team:installMine", (id: string) => installMyAgent(id));
  // 봇 삭제 확인 문구용 정확한 수 — "좌석 N곳이 빈 자리가 됩니다. 대화 M개는 그대로 남습니다".
  ipcMain.handle("team:uninstallPreview", (_e, id: string) => agentRemovalPreview(id));
  // One implementation shared with the harness port agent.uninstall (harness/settings-agent-ops.ts).
  ipcMain.handle("team:uninstall", async (_e, id: string, options?: { removeSource?: boolean }) =>
    (await import("./harness/settings-agent-ops")).performAgentUninstall(id, options));
  ipcMain.handle("settings:languageApplied", async (e, revision: unknown) =>
    (await import("./harness/settings-agent-ops")).acknowledgeLanguageApplied(typeof revision === "number" ? revision : -1, `window:${e.sender.id}`));
  registerAppControlDomainIpc(ipcMain, "team:setLocalDisplayName", (id: string, value: string) =>
    setAgentLocalDisplayName(id, value),
  );
  // 로컬 폴더 임포트 — 런타임 감지 + 라우팅 저장 후 설치된 에이전트로 반환
  registerAppControlDomainIpc(
    ipcMain, "team:importLocalFolder",
    async (input: { path: string; scope: FsReadScope }) =>
      (await importLocalFolder(resolveFsReadPath(input.path, input.scope))).agent,
  );
  registerAppControlDomainIpc(ipcMain, "team:resolveSubAgents", (agentId: string) => resolveAgentTeam(agentId));

  // ── One Team (durable identity bindings; Work still owns execution) ──
  registerAppControlDomainIpc(ipcMain, "oneOrg:get", () => getOneOrgState());
  registerAppControlDomainIpc(ipcMain, "oneOrg:createAgent", (input) => createOneTeamAgent(input));
  registerAppControlDomainIpc(ipcMain, "oneOrg:add", (input) => addOneOrgMember(input));
  registerAppControlDomainIpc(ipcMain, "oneOrg:rename", (input) => renameOneOrgMember(input));
  registerAppControlDomainIpc(ipcMain, "oneOrg:update", (input) => updateOneOrgMember(input));
  registerAppControlDomainIpc(ipcMain, "oneOrg:replace", (input) => replaceOneOrgMember(input));
  registerAppControlDomainIpc(ipcMain, "oneOrg:archive", (input) => archiveOneOrgMember(input));
  registerAppControlDomainIpc(ipcMain, "oneOrg:restore", (input) => restoreOneOrgMember(input));
  registerAppControlDomainIpc(ipcMain, "oneOrg:markRead", (input) => markOneOrgMemberRead(input));
  registerAppControlDomainIpc(ipcMain, "oneOrg:reorder", (input) => reorderOneOrgMembers(input));
  registerAppControlDomainIpc(ipcMain, "oneOrg:setTools", (input) => setOneOrgMemberTools(input));
  registerAppControlDomainIpc(ipcMain, "oneOrg:suggestions", (input: { installedAgentId?: unknown } | undefined) =>
    readOneSeatSuggestions(typeof input?.installedAgentId === "string" ? input.installedAgentId : ""));

  // ── One Taskforces (durable group chats; One is always implicit) ──
  registerAppControlDomainIpc(ipcMain, "oneTaskforces:list", () => listOneTaskforces());
  registerAppControlDomainIpc(ipcMain, "oneTaskforces:create", (input) => createOneTaskforce(input));
  registerAppControlDomainIpc(ipcMain, "oneTaskforces:update", (input) => updateOneTaskforce(input));
  registerAppControlDomainIpc(ipcMain, "oneTaskforces:remove", (input) => {
    const taskforce = listOneTaskforces().find((item) => item.id === input?.id);
    if (taskforce && invocationService.activeChatIds().includes(taskforce.chatId)) {
      throw new Error("Stop the active Taskforce run before deleting it.");
    }
    // 이 "삭제"는 좌석 해체(T7)다 — 대화는 지워지지 않고 읽기 전용 아카이브로 남는다.
    removeOneTaskforce(input);
  });
  // 해체 확인 문구용 정확한 수(사전 COUNT) — "대화 N개는 기록으로 남습니다".
  ipcMain.handle("oneTaskforces:removePreview", (_e, input) => oneTaskforceRemovalPreview(input));
  // 세션의 좌석 1급 조회 — 해체 배너·빈 자리 표시가 이 창구로 읽는다.
  registerAppControlDomainIpc(ipcMain, "seats:forChat", (chatId: string) => getSeatForChat(chatId));
  // "그때 누가 있었나" 재구성(I6) — 닫힌 점유 포함 append-only 이력.
  registerAppControlDomainIpc(ipcMain, "seats:historyForChat", (chatId: string) => {
    const seat = getSeatForChat(chatId);
    return seat ? listSeatOccupantHistory(seat.id) : [];
  });
  // T10 빈 좌석 배정 — 착석 + 세션에 시스템 줄 1개(누가 앉았는지 대화가 스스로 말한다).
  registerAppControlDomainIpc(ipcMain, "seats:assign", (input: { chatId: string; agentId: string; slot?: number }) => {
    const seat = getSeatForChat(input.chatId);
    if (!seat) throw new Error(currentUiLocale() === "ko" ? "이 대화에는 아직 팀원 정보가 없습니다." : "This conversation has no teammate yet.");
    const assigned = assignSeatOccupant(seat.id, input.agentId, input.slot ?? 0);
    const name = assigned.occupants.find((row) => row.agentId === input.agentId)?.displayName ?? "";
    if (name) {
      appendChatMessage(
        input.chatId,
        "system",
        seatEventText(currentUiLocale() === "ko" ? `${name}${koSubjectParticle(name)} 이 대화를 맡았습니다` : `${name} took over this conversation`),
      );
    }
    return assigned;
  });

  // ── Computer History (explicit local opt-in; no raw history leaves disk) ──
  registerAppControlDomainIpc(ipcMain, "computerHistory:get", () => getComputerHistoryState());
  registerAppControlDomainIpc(ipcMain, "computerHistory:setConsent", (enabled: boolean) => setComputerHistoryConsent(enabled === true));
  registerAppControlDomainIpc(ipcMain, "computerHistory:clear", () => clearComputerHistory());
  registerAppControlDomainIpc(ipcMain, "computerHistory:prepareDraft", (recommendationId: string, locale: "ko" | "en") =>
    prepareComputerHistoryDraftPrompt(recommendationId, locale === "ko" ? "ko" : "en"));
  // Adaptive Toolchains — what past runs taught the product to do (electron/toolchains).
  registerToolchainIpc(ipcMain);

  // ── agentFiles (에이전트 폴더 파일 — 우측 패널 에디터) ──
  registerAppControlDomainIpc(ipcMain, "agentFiles:list", (agentId: string) => listAgentFiles(agentId));
  registerAppControlDomainIpc(ipcMain, "agentFiles:read", (agentId: string, absPath: string) =>
    readAgentFile(agentId, absPath),
  );
  registerAppControlDomainIpc(ipcMain, "agentFiles:write", (agentId: string, absPath: string, content: string) =>
    writeAgentFile(agentId, absPath, content),
  );
  registerAppControlDomainIpc(ipcMain, "agentFiles:promptSource", (agentId: string) => readAgentPromptSource(agentId));

  // A web source's site icon (electron/web-search/favicon.ts): Main reads the icon service's status, the renderer cannot.
  ipcMain.handle("webSources:favicon", async (_event, host: unknown) => (await import("./web-search/favicon")).webSourceFavicon(host));

  // ── runLedger (실행/실패 원장 — 실패 메모리·자가진화 평가 입력) ──
  registerAppControlDomainIpc(ipcMain, "runLedger:events", (runId: string, limit?: number) =>
    listRunEvents(runId, limit),
  );
  registerAppControlDomainIpc(
    ipcMain, "runLedger:chatTimeline",
    (chatId: string, input?: { maxRuns?: number; eventsPerRun?: number }) =>
      listChatRunTimeline(chatId, input),
  );
  registerAppControlDomainIpc(ipcMain, "runLedger:outputsAfter", (runId: string, afterSeq: number) =>
    listRunOutputEventsAfter(runId, afterSeq),
  );
  registerAppControlDomainIpc(ipcMain, "runLedger:settleRowsAfter", (runId: string, afterSeq: number) =>
    listRunSettleRowsAfter(runId, afterSeq),
  );
  registerAppControlDomainIpc(
    ipcMain, "runLedger:failures",
    (input?: { runId?: string; automationId?: string; chatId?: string; agentId?: string; limit?: number }) =>
      listFailureEvents(input),
  );

  // ── agentEvolution (자가진화 proposal 원장 — 승인 흐름을 durable DB에 기록) ──
  registerAppControlDomainIpc(ipcMain, "agentEvolution:list", (agentId: string, limit?: number) =>
    listAgentEvolutionProposals(agentId, limit),
  );
  registerAppControlDomainIpc(ipcMain, "agentEvolution:createProposal", (input: CreateAgentEvolutionProposalInput) =>
    createAgentEvolutionProposal(input),
  );
  registerAppControlDomainIpc(ipcMain, "agentEvolution:approveAndApply", (proposalId: string, note?: string) =>
    approveAndApplyAgentEvolutionProposal(proposalId, note),
  );
  registerAppControlDomainIpc(ipcMain, "agentEvolution:reject", (proposalId: string, note?: string) =>
    rejectAgentEvolutionProposal(proposalId, note),
  );
  registerAppControlDomainIpc(ipcMain, "agentEvolution:markMeasured", (proposalId: string, note?: string) =>
    markAgentEvolutionProposalMeasured(proposalId, note),
  );
  registerAppControlDomainIpc(ipcMain, "agentEvolution:rollback", (proposalId: string) =>
    rollbackAgentEvolutionProposal(proposalId),
  );

  // ── skills (주입 가능한 스킬 카탈로그 — 엔진 skills/ 디렉토리 실측) ──
  // 하드코딩 목록이 아니라 디스크의 SKILL.md 프론트매터에서 name/description 을 읽는다.
  // SKILL.md 가 없는 디렉토리는 카탈로그에서 제외(추측 금지, 실측 원칙).
  /*
   * 엔진 텍스트 자산 편집 — 스킬·호스트 훅·어댑터 매니페스트를 앱 안에서 고친다.
   * 경계와 "업데이트가 덮어쓴다"는 사실은 runtime-files.ts 가 들고 있다.
   */
  registerAppControlDomainIpc(ipcMain, "runtimeFiles:list", () => listRuntimeFiles());
  registerAppControlDomainIpc(ipcMain, "runtimeFiles:read", (relPath: string) => readRuntimeFile(relPath));
  registerAppControlDomainIpc(ipcMain, "runtimeFiles:write", (relPath: string, content: string) =>
    writeRuntimeFile(relPath, content));
  registerAppControlDomainIpc(ipcMain, "skills:listCatalog", () => listSkillCatalog());
  registerAppControlDomainIpc(ipcMain, "skills:readCatalog", (slug: string) => readSkillCatalogAsset(slug));

  // ── mcpTools (외부 MCP 툴 플러그인 — Slack/Discord/GitHub 등) ─
  registerAppControlDomainIpc(ipcMain, "mcpTools:listCatalog", () => MCP_TOOL_CATALOG);
  // 로고는 웹 카탈로그가 정본이다 — 데스크탑은 slug->자산 주소만 거울로 들고 있는다.
  registerAppControlDomainIpc(ipcMain, "mcpTools:brandMap", () => getPluginBrandMap());
  registerAppControlDomainIpc(ipcMain, "mcpTools:listInstalled", () => listInstalledServers());
  registerAppControlDomainIpc(ipcMain, "mcpTools:install", (catalogId: string) => installFromCatalog(catalogId));
  registerAppControlDomainIpc(
    ipcMain, "mcpTools:installCustom",
    (
      def: {
        name: string;
        transport: McpTransport;
        command?: string;
        args?: string[];
        url?: string;
        envKeys?: string[];
      },
    ) => installCustomServer(def),
  );
  registerAppControlDomainIpc(ipcMain, "mcpTools:remove", (id: string) => removeServer(id));
  // Off is a revoke (NH29): a session prepared before the switch went off cannot come back when it is switched on.
  registerAppControlDomainIpc(ipcMain, "mcpTools:setEnabled", (id: string, enabled: boolean) =>
    setServerConnectionEnabled(id, enabled),
  );
  // Hub 플러그인 설치 — 미리보기와 설치를 반드시 나눈다. stdio 행은 그 명령을 이 기계에서
  // 실행한다는 뜻이므로, 사람이 명령 원문을 보지 못한 채 누르는 승인은 승인이 아니다.
  // 이전에는 마켓플레이스 카드가 설치 명령을 클립보드에 복사만 해줘서, Desktop 사용자가
  // 터미널을 따로 열지 않으면 Hub 플러그인을 쓸 수 없었다.
  ipcMain.handle("mcpTools:previewHubPlugin", (_e, manifestUrl: string) =>
    previewHubPlugin(String(manifestUrl)),
  );
  registerAppControlDomainIpc(
    ipcMain, "mcpTools:installHubPlugin",
    (input: { slug: string; manifestUrl: string; approveLocalExecution?: boolean }) =>
      installHubPlugin({
        slug: String(input?.slug ?? ""),
        manifestUrl: String(input?.manifestUrl ?? ""),
        approveLocalExecution: input?.approveLocalExecution === true,
      }),
  );
  // 자동 브리지가 등록해 두고 승인을 기다리는 stdio 서버. 실행 중 채팅에 한 줄 지나가는
  // needs-approval 영수증을 놓치면 사용자는 어디서 무엇을 켜는지 알 수 없었다.
  registerAppControlDomainIpc(ipcMain, "mcpTools:pendingHubApprovals", () => listPendingHubPluginApprovals());
  /*
   * 원격 MCP OAuth.
   *
   * `oauthStatus` 는 저장된 자격증명의 유효 여부만 읽는다. 토큰 갱신과 실제
   * tools/list 성공 확인은 mcpTools:test가 맡고, 새 동의는 oauthStart가 맡는다.
   * `connect` 는 실제 인가 흐름을 돌린다. 값(토큰)은 이 채널로 오가지 않는다: 저장은
   * Keychain vault, 화면에는 성공 여부와 사람이 직접 열어야 할 URL만 돌려준다.
   */
  registerAppControlDomainIpc(ipcMain, "mcpTools:oauthStatus", async (serverId: string) => {
    const id = String(serverId ?? "");
    const server = getServer(id);
    if (!server || !server.url) return { supported: false as const, connected: false, reason: "not_remote" };
    const session = await readMcpOAuthSession(id);
    if (session) {
      const connected = await hasUsableMcpOAuthCredential(id, server.url);
      return {
        supported: true as const,
        connected,
        resource: session.resource,
        expiresAt: session.expiresAt ?? null,
      };
    }
    try {
      const discovery = await discoverMcpOAuth(server.url);
      return discovery
        ? { supported: true as const, connected: false, resource: discovery.resource }
        : { supported: false as const, connected: false, reason: "no_authorization_required" };
    } catch (error) {
      return {
        supported: false as const,
        connected: false,
        reason: "discovery_failed",
        message: error instanceof Error ? error.message.slice(0, 240) : "discovery failed",
      };
    }
  });
  const mcpOAuthOwnerCleanups = new Map<string, () => void>();
  ipcMain.handle("mcpTools:oauthStart", async (event, serverId: string) => {
    const id = String(serverId ?? "");
    const server = getServer(id);
    if (!server?.url) return { ok: false as const, error: "this server has no remote URL to authorize" };
    const sender = event.sender;
    let ownerGone = sender.isDestroyed();
    let attemptId: string | null = null;
    let expiry: ReturnType<typeof setTimeout> | null = null;
    const cleanup = () => {
      sender.removeListener("destroyed", onOwnerGone);
      sender.removeListener("render-process-gone", onOwnerGone);
      if (expiry) clearTimeout(expiry);
      if (attemptId) mcpOAuthOwnerCleanups.delete(attemptId);
    };
    const onOwnerGone = () => {
      ownerGone = true;
      if (attemptId) void cancelMcpOAuthAuthorization(id, attemptId).finally(cleanup);
    };
    if (ownerGone) return { ok: false as const, error: "The connection window is closed." };
    sender.once("destroyed", onOwnerGone);
    sender.once("render-process-gone", onOwnerGone);
    try {
      const result = await startMcpOAuthAuthorization({ serverId: id, serverUrl: server.url });
      attemptId = result.attemptId;
      if (ownerGone || sender.isDestroyed()) {
        await cancelMcpOAuthAuthorization(id, attemptId);
        cleanup();
        return { ok: false as const, error: "The connection window is closed." };
      }
      mcpOAuthOwnerCleanups.set(attemptId, cleanup);
      // Core expires the pending callback after five minutes. Bound UI owners
      // must not accumulate listeners when a renderer stops polling.
      expiry = setTimeout(cleanup, 310_000);
      expiry.unref();
      return { ok: true as const, ...result };
    } catch (error) {
      cleanup();
      return { ok: false as const, error: error instanceof Error ? error.message.slice(0, 300) : "authorization failed" };
    }
  });
  registerAppControlDomainIpc(ipcMain, "mcpTools:oauthPoll", async (serverId: string, attemptId: string) => {
    const id = String(serverId ?? "");
    const attempt = String(attemptId ?? "");
    const status = getMcpOAuthAuthorizationStatus(id, attempt);
    if (status.status !== "waiting" && status.status !== "exchanging" && status.status !== "unknown") {
      mcpOAuthOwnerCleanups.get(attempt)?.();
    }
    if (status.status === "connected") {
      const server = getServer(id);
      // A row can be removed or its endpoint changed during consent. Never
      // enable that replacement with credentials for the previous resource.
      if (!server?.url || !await resolveMcpOAuthAccessToken(id, server.url)) {
        return { status: "failed" as const, error: "The server authorization is no longer valid. Reconnect the server." };
      }
      if (!server.enabled) setServerEnabled(id, true);
    }
    return status;
  });
  // Cleanup must remain available even if the installed row has been removed.
  registerAppControlDomainIpc(ipcMain, "mcpTools:oauthCancel", async (serverId: string, attemptId: string) => {
    const attempt = String(attemptId ?? "");
    const result = await cancelMcpOAuthAuthorization(String(serverId ?? ""), attempt);
    if (result.ok) mcpOAuthOwnerCleanups.get(attempt)?.();
    return result;
  });
  ipcMain.handle("mcpTools:oauthConnect", async (_e, serverId: string) => {
    const id = String(serverId ?? "");
    const server = getServer(id);
    if (!server?.url) return { ok: false as const, error: "this server has no remote URL to authorize" };
    try {
      const result = await authorizeMcpServer({ serverId: id, serverUrl: server.url });
      const current = getServer(id);
      if (!current?.url || !await resolveMcpOAuthAccessToken(id, current.url)) {
        return { ok: false as const, error: "The server authorization is no longer valid. Reconnect the server." };
      }
      // 연결이 끝났으면 다음 실행부터 이 서버가 실려야 한다. 꺼져 있던 행을 켜 준다.
      if (!current.enabled) setServerEnabled(id, true);
      return { ok: true as const, manualUrl: result.manualUrl };
    } catch (error) {
      return {
        ok: false as const,
        error: error instanceof Error ? error.message.slice(0, 300) : "authorization failed",
      };
    }
  });
  ipcMain.handle("mcpTools:oauthDisconnect", async (_e, serverId: string) => {
    const id = String(serverId ?? "");
    // The owner's disconnect ends live prepared sessions before the tokens go, the same revoke as auth.logout (NH29).
    // The row stays on, so the switch on the screen does not move; a removed row has no session left to revoke.
    if (getServer(id)) revokeServerConnectionSession(id, { keepEnabled: true });
    await forgetMcpOAuth(id);
    return { ok: true as const };
  });
  registerAppControlDomainIpc(ipcMain, "mcpTools:test", (id: string) => testServerById(id));
  registerAppControlDomainIpc(ipcMain, "mcpTools:status", () => statusAllServers());
  registerAppControlDomainIpc(ipcMain, "mcpTools:recommendForBuild", (input) => recommendMcpBuildPlan(input));
  // 실행 전 키 요청 시트의 완료 신호 — 비밀 값은 절대 이 채널로 오지 않는다(값은 env:set).
  // 만료/미지의 runId는 { ok:false } 멱등 무시라 렌더러 재시도가 안전하다.
  // A run the background service hosts keeps its key request there; its answers go to that service over the signed
  // channel (flow a review-18, I-D2). Main mirrors the request from the service's own mcp-key-request event.
  configureRunKeyOwnerHost({ deliver: async ({ chatId, runId, request }, outcome) => {
    const controls = configuredNativeGuiControls();
    if (!controls) throw new Error("native_gui_controls_unavailable");
    return controls.runKeyOutcome(chatId, runId, request, outcome);
  } });
  onNativeGuiInvocationEvent(({ runId, chatId, event }) => observeHostedRunKeyEvent(runId, chatId, event));
  registerAppControlDomainIpc(ipcMain, "mcp:supplyRunKeys", (runId: string, outcome: unknown) =>
    resolveRunKeyElicitationAnywhere(String(runId), outcome),
  );
  // The owner's click on "use the saved key X for this tool". Deliberately not an app-control operation: One may
  // propose it but only this sheet, on an owner click, can confirm it. Main re-checks the offer; names only.
  ipcMain.handle("mcp:useStoredRunKey", (_e, runId: unknown, toolId: unknown, keyName: unknown, storedName: unknown) =>
    resolveRunKeyWithStoredName(String(runId), String(toolId), String(keyName), String(storedName)));
  registerAppControlDomainIpc(ipcMain, "openCrab:readiness", async () => {
    const readiness = await getOpenCrabReadiness();
    switch (readiness.reason) {
      case "not_installed":
        return { state: "absent", installed: false, enabled: false, configured: false, connected: false, reason: readiness.reason };
      case "disabled":
        return { state: "disabled", installed: true, enabled: false, configured: false, connected: false, reason: readiness.reason };
      case "missing_endpoint":
        return { state: "needs-credential", installed: true, enabled: true, configured: false, connected: false, reason: readiness.reason };
      case "query_tool_unavailable":
        return { state: "unreachable", installed: true, enabled: true, configured: true, connected: true, reason: readiness.reason };
      case "unreachable":
        return { state: "unreachable", installed: true, enabled: true, configured: true, connected: false, reason: readiness.reason };
      default:
        return readiness.available
          ? { state: "ready", installed: true, enabled: true, configured: true, connected: true }
          : { state: "unreachable", installed: true, enabled: true, configured: true, connected: false, reason: "unreachable" };
    }
  });

  // ── marketplace (agentlas.cloud Hub-only; no in-memory fallback catalog) ─
  registerAppControlDomainIpc(ipcMain, "marketplace:listBundles", () => getMarketSource().listBundles());
  registerAppControlDomainIpc(ipcMain, "marketplace:search", (q: string) => getMarketSource().searchAgents(q));
  registerAppControlDomainIpc(ipcMain, "marketplace:builderSearchFresh", async () => ({ fresh: true, rows: await listFreshBuilderHubAgents() }));
  registerAppControlDomainIpc(ipcMain, "marketplace:listFirms", () => getMarketSource().listFirms());
  registerAppControlDomainIpc(ipcMain, "marketplace:status", (force?: boolean) => refreshMarketSourceStatus(force === true));
  registerAppControlDomainIpc(ipcMain, "marketplace:bookmarks", () => listHubAgentBookmarks());
  // 허브 소개 페이지 임베드 — 원격 페이지라 preload/IPC를 붙이지 않는다(hub-profile-view 참고).
  ipcMain.handle(
    "marketplace:openProfileView",
    (e, input: { slug: string; bounds: HubProfileBounds; locale?: "ko" | "en" }) =>
      openHubProfileView({ slug: input?.slug, bounds: input?.bounds, locale: input?.locale, ownerZoom: measuringZoomFactor(e.sender) }),
  );
  ipcMain.handle(
    "marketplace:setProfileViewBounds",
    (e, bounds: HubProfileBounds) => setHubProfileViewBounds(bounds, measuringZoomFactor(e.sender)),
  );
  ipcMain.handle("marketplace:closeProfileView", () => closeHubProfileView());
  registerAppControlDomainIpc(ipcMain, "marketplace:bookmarksSync", () => syncHubBookmarks({ rerunIfBusy: true }));
  registerAppControlDomainIpc(ipcMain, "marketplace:bookmarkAdd", (listing) => {
    const bookmark = addHubAgentBookmark(listing);
    broadcastHubBookmarkSnapshot();
    void syncHubBookmarks({ rerunIfBusy: true });
    return bookmark;
  });
  registerAppControlDomainIpc(ipcMain, "marketplace:bookmarkRemove", (slug: string, entityKind?: string) => {
    removeHubAgentBookmark(slug, entityKind);
    broadcastHubBookmarkSnapshot();
    void syncHubBookmarks({ rerunIfBusy: true });
  });
  // 내 에이전트(cargo) — 미로그인/오프라인/실패면 빈 배열(팝업이 안내 처리).
  registerAppControlDomainIpc(ipcMain, "marketplace:builderListMineFresh", async () => ({ fresh: true, rows: await listMyAgentsFresh() }));
  registerAppControlDomainIpc(ipcMain, "marketplace:listMine", async () => {
    try {
      return await listMyAgentsCached();
    } catch {
      return [];
    }
  });
  registerAppControlDomainIpc(ipcMain, "marketplace:deleteMine", async (slug: string) => {
    const source = getCargoSource();
    if (!source) throw new Error("Agent Cloud is not connected.");
    const result = await source.deleteMyAgent(String(slug ?? ""));
    invalidateMyAgentsCache();
    return result;
  });

  /*
   * Core CLI 를 부르는 오래 걸리는 작업에 붙이는 옵션 두 가지.
   *
   * 1) `noOpen: true` — Core `publish` 는 `--no-open` 없이는 `interactive=True` 로 돌고
   *    (`agentlas_cloud/cli.py:801`), 자기 토큰(`~/.agentlas/auth/<host>.json`)이 없으면
   *    브라우저 PKCE 로그인을 띄워 최대 180초 블록한다. 데스크탑은 이미 자기 세션으로
   *    로그인돼 있는데(safeStorage), 그 신원이 Core 로 전달되지 않는다. 그래서
   *    "데스크탑에서만 로그인한" 기계에서 Publish 를 누르면 난데없이 브라우저 OAuth 창이
   *    뜨거나 무응답 후 타임아웃했다( 확인). GUI 앱 안에서 CLI 가 제 브라우저를
   *    여는 것은 어느 쪽이든 옳지 않다 — 막고, 인증이 없으면 Core 가 정직하게 실패하게 한다.
   *
   * 2) `onStdout`/`onStderr` — `runHephaestus` 는 이 콜백을 옵션으로 갖고 있었는데
   *    **넘기는 호출부가 저장소 전체에 0곳**이었다. publish(300s)·securityScan(180s) 가
   *    종료 전까지 아무 신호도 안 줘서, 사용자는 도는 작업과 죽은 작업을 구분할 수 없었다.
   *    바로 위 업로드 진행(`cloudPublishProgressOptions`)이 같은 결함을 이미 한 번 겪었고
   *    같은 방식으로 고쳤다. 여기도 같은 채널 규약을 쓴다.
   */
  const coreProgressOptions = (event: IpcMainInvokeEvent, progressId: string | undefined) => {
    if (!progressId) return {};
    const win = BrowserWindow.fromWebContents(event.sender);
    const startedAt = Date.now();
    const emit = (stream: "stdout" | "stderr") => (line: string) => {
      if (!win || win.isDestroyed()) return;
      const text = line.trim();
      if (!text) return;
      try {
        win.webContents.send("hephaestus:progress", {
          progressId,
          stream,
          line: text.slice(0, 500),
          elapsedMs: Date.now() - startedAt,
        });
      } catch {
        /* window went away mid-run; the invoke result still resolves */
      }
    };
    return { onStdout: emit("stdout"), onStderr: emit("stderr") };
  };

  const corePublishOptions = (event: IpcMainInvokeEvent, progressId: string | undefined) => ({
    noOpen: true,
    ...coreProgressOptions(event, progressId),
  });

  // ── cloud agents ────────────────────────────────────────────
  //
  // Upload progress. `packageAndReviewCloudAgent` has always computed its phases
  // and offered them through `opts.onStage`, but no caller ever passed one — so
  // every upload surface showed a static "…중" label for the whole run and a
  // user could not tell a working upload from a dead one. These options bind
  // that existing callback to a renderer event channel, correlated by an opaque
  // renderer-generated `progressId`. The id carries no authority: it only routes
  // progress back to the window that started the upload.
  const cloudPublishProgressOptions = (
    event: IpcMainInvokeEvent,
    progressId: string | undefined,
    locale?: "ko" | "en",
  ): { onStage?: (stage: CloudAgentPublishStage, detail?: string) => void; locale?: "ko" | "en" } => {
    if (!progressId) return locale ? { locale } : {};
    const win = BrowserWindow.fromWebContents(event.sender);
    const startedAt = Date.now();
    return {
      ...(locale ? { locale } : {}),
      onStage: (stageName, detail) => {
        if (!win || win.isDestroyed()) return;
        try {
          win.webContents.send("cloudAgents:progress", {
            progressId,
            stage: stageName,
            ...(detail ? { detail } : {}),
            elapsedMs: Date.now() - startedAt,
          } satisfies CloudAgentPublishProgressEvent);
        } catch {
          /* window went away mid-upload; the invoke result still resolves */
        }
      },
    };
  };

  registerAppControlDomainIpc(ipcMain, "cloudAgents:listRegisteredUploadOptions", () => registeredUploadOptions());
  ipcMain.handle("cloudAgents:saveRegisteredPrivate", async (event, input: CloudAgentRegisteredSaveRequest) => {
    const source = registeredUploadRoot(input.target);
    return packageAndReviewCloudAgent({
      ...source,
      visibility: "private-link",
      reviewMode: "static-only",
      ...(input.confirmOverwrite ? { confirmOverwrite: true } : {}),
    }, cloudPublishProgressOptions(event, input.progressId));
  });
  ipcMain.handle("cloudAgents:publishRegisteredPublic", async (event, input: CloudAgentRegisteredPublishRequest) => {
    const source = registeredUploadRoot(input.target);
    return packageAndReviewCloudAgent({
      ...source,
      visibility: "marketplace",
      reviewMode: input.reviewMode,
      notes: input.notes,
      purposeAnswer: input.purposeAnswer,
      publicSourceConsent: input.publicSourceConsent === true,
      ...(input.confirmOverwrite ? { confirmOverwrite: true } : {}),
    }, cloudPublishProgressOptions(event, input.progressId));
  });
  // Owner-private save is the default product action. It keeps local
  // secret/path/hash safety checks but never opts into public Hub review.
  ipcMain.handle("cloudAgents:savePrivate", async (event, input: CloudAgentPrivateSaveRequest) =>
    packageAndReviewCloudAgent({
      ...resolveCloudAgentPackageRequest(input),
      visibility: "private-link",
      reviewMode: "static-only",
    }, cloudPublishProgressOptions(event, input.progressId)),
  );
  // Build already received an explicit renderer choice. Do not open another
  // native confirmation here. Main still owns the filesystem authority and the
  // product contract is pinned to owner-private/static-only with no renderer
  // visibility, slug, notes, review-mode, or dry-run override.
  ipcMain.handle("cloudAgents:saveBuiltPrivate", async (event, input: CloudAgentBuiltPrivateSaveRequest) => {
    assertTrustedSitePublishIpcSender(event);
    const rootPath = resolveFsReadPath(input.folder, input.scope);
    return packageAndReviewCloudAgent({
      rootPath,
      visibility: "private-link",
      reviewMode: "static-only",
    }, cloudPublishProgressOptions(event, input.progressId));
  });
  // Public Hub publication is intentionally a separate, explicit action.
  ipcMain.handle("cloudAgents:publishPublic", async (event, input: CloudAgentHubPublishRequest) =>
    packageAndReviewCloudAgent({
      ...resolveCloudAgentPackageRequest(input),
      visibility: "marketplace",
    }, cloudPublishProgressOptions(event, input.progressId)),
  );
  // Compatibility surface for existing callers/flags. The packager defaults
  // omitted visibility to private-link; explicit marketplace remains public.
  registerAppControlDomainIpc(ipcMain, "cloudAgents:publish", async (input: CloudAgentPublishRequest) =>
    packageAndReviewCloudAgent(resolveCloudAgentPackageRequest(input)),
  );

  // Compatibility only: Hub pricing and settlement are permanently closed.
  // Older clients receive a retirement refusal and cannot read or set a rate.
  registerAppControlDomainIpc(ipcMain, "cloudAgents:readPrices", async (slug: string) => readAgentPrices(String(slug || "")));
  registerAppControlDomainIpc(
    ipcMain, "cloudAgents:setPrices",
    async (input: { slug: string; patch: CloudAgentPricePatch }) =>
      setAgentPrices({ slug: String(input?.slug || ""), patch: input?.patch ?? {} }),
  );

  // ── firms (설치된 회사) ────────────────────────────────
  registerAppControlDomainIpc(ipcMain, "firms:list", () => listFirms());
  registerAppControlDomainIpc(ipcMain, "firms:get", (id: string) => getFirm(id));
  registerAppControlDomainIpc(ipcMain, "firms:install", (slug: string) => installFirm(slug));
  ipcMain.handle("firms:uninstall", async (_e, id: string, options?: { removeMembers?: boolean; removeSource?: boolean }) => {
    const firm = getFirm(id);
    if (!firm) return { removed: false, sourceMovedToTrash: false };
    const memberIds = [...new Set([firm.ceoAgentId, ...firm.orgChart.map((node) => node.agentId)].filter(Boolean))];
    // Each member is read BEFORE the rows go, then goes through the same follow-up as a single agent (memory, checkpoints, model
    // assignment, group rooms, the folder rule) — a team's members are agents like any other.
    const { captureAgentRemovalContext, finishAgentRemovals } = await import("./harness/settings-agent-ops");
    const contexts = options?.removeMembers ? await Promise.all(memberIds.map((agentId) => captureAgentRemovalContext(agentId))) : [];
    const result = options?.removeMembers
      ? removeFirmFromRoster(id)
      : (uninstallFirm(id), { removedAgentIds: [], retainedAgentIds: [] });
    let sourceMovedToTrash = false;
    const removed = new Set(result.removedAgentIds);
    const finished = await finishAgentRemovals(contexts.filter((ctx): ctx is NonNullable<typeof ctx> => Boolean(ctx) && removed.has(ctx!.id)),
      { removeSource: Boolean(options?.removeSource) });
    sourceMovedToTrash = finished.length > 0 && finished.every((entry) => entry.sourceMovedToTrash);
    return {
      removed: true,
      sourceMovedToTrash,
      ...(result.retainedAgentIds.length > 0 ? { retainedAgentIds: result.retainedAgentIds } : {}),
    };
  });
  // 정규화된 3-tier 조직 스펙 조회 (저장된 리졸버 결과 또는 orgChart 파생)
  registerAppControlDomainIpc(ipcMain, "firms:getResolvedOrg", (id: string) => {
    const firm = getFirm(id);
    return firm ? getResolvedOrg(firm) : null;
  });
  // LLM으로 팀 폴더를 분석해 3-tier 조직 스펙 생성 (임포트 팀용)
  registerAppControlDomainIpc(ipcMain, "firms:resolveOrg", (id: string) => resolveTeamOrg(id));

  // ── Telegram Connect (Bot API polling + Agentlas invocation bridge) ─────
  registerAppControlDomainIpc(ipcMain, "telegram:listBindings", () => listTelegramBindings());
  ipcMain.handle("telegram:connectOne", (_e, input?: { botName?: string; newConnection?: boolean }) => connectTelegramToOne(input ?? {}));
  registerAppControlDomainIpc(ipcMain, "telegram:removeLegacy", (input: { deleteBots?: boolean }) =>
    removeLegacyTelegramConnections({ deleteBots: input?.deleteBots === true }));
  ipcMain.handle("telegram:autoConnect", (_e, input) => autoConnectTelegram(input));
  registerAppControlDomainIpc(ipcMain, "telegram:start", (input) => startTelegramConnection(input));
  registerAppControlDomainIpc(ipcMain, "telegram:clone", (input) => cloneTelegramConnection(input));
  registerAppControlDomainIpc(ipcMain, "telegram:importTerminal", (id: string) => importTerminalTelegramConnection(id));
  registerAppControlDomainIpc(ipcMain, "telegram:resume", (id: string) => resumeTelegramConnection(id));
  registerAppControlDomainIpc(ipcMain, "telegram:stop", (id: string) => stopTelegramConnection(id));
  registerAppControlDomainIpc(ipcMain, "telegram:remove", (id: string, deleteBot?: boolean) => removeTelegramConnection(id, deleteBot === true));
  registerAppControlDomainIpc(ipcMain, "telegram:resetConversation", (id: string) => resetTelegramConversation(id));
  registerAppControlDomainIpc(ipcMain, "telegram:sendTest", (id: string) => sendTelegramTest(id));
  ipcMain.handle("telegram:openBot", (_e, id: string) => openTelegramBot(id));
  registerAppControlDomainIpc(ipcMain, "telegram:configureBotSettings", (id: string) => configureTelegramBotSettings(id));
  registerAppControlDomainIpc(ipcMain, "telegram:pruneOrphans", () => pruneOrphanedTelegramBindings());

  // ── browser (자격증명 볼트 · 전용 프로필 · 승인 게이트 · 로그) ─
  // 동기 질문의 답 — confirm/ask-user.ts 의 대기 중인 약속을 깨운다.
  ipcMain.handle("confirm:listPendingAskUser", async (event) => {
    // Pending question text is private: only the trusted Desktop top frame
    // may recover it after its event subscription (or renderer) restarts.
    assertTrustedSitePublishIpcSender(event);
    return listRuntimeAskUserRequests(windowScopeViewer());
  });
  ipcMain.handle("confirm:submitAskUserAnswer", async (event, requestId: string, answer: string | null) => {
    assertTrustedSitePublishIpcSender(event);
    const id = String(requestId), value = typeof answer === 'string' ? answer : null;
    return submitRuntimeAskUserAnswer(id, value, { ...windowScopeViewer(), claimedChat: null });
  });
  registerAppControlDomainIpc(ipcMain, "browser:status", () => getBrowserStatus());
  registerAppControlDomainIpc(ipcMain, "browser:listSites", () => browserListSites());
  registerAppControlDomainIpc(ipcMain, "browser:saveSite", (input) => browserSaveSite(input));
  registerAppControlDomainIpc(ipcMain, "browser:deleteSite", (site: string) => browserDeleteSite(site));
  ipcMain.handle("browser:openLogin", (_e, site: string) => browserOpenLogin(site));
  registerAppControlDomainIpc(ipcMain, "browser:markSession", (site: string, status: "valid" | "expired" | "none") =>
    browserMarkSession(site, status),
  );
  // 평소 브라우저에서 이미 로그인된 도메인을 목록으로 주고(scan), 고른 것만 전용 프로필로
  // 가져온다(import). 가져오면 Connect 목록에 사이트로 올라가므로 주소를 손으로 칠 일이 없다.
  registerAppControlDomainIpc(ipcMain, "browser:scanCredentials", (profileId?: string | null) =>
    scanBrowserCredentials(typeof profileId === "string" ? profileId : null),
  );
  ipcMain.handle("browser:importCredentials", async (event, profileId: string, domains: string[]) => {
    assertTrustedSitePublishIpcSender(event);
    const id = String(profileId || "");
    const list = Array.isArray(domains) ? domains.map(String) : [];
    const consentRevision = browserCredentialConsentRevision();
    const result = await importBrowserCredentials(id, list);
    let importedDomains: string[] = [];
    // 사용자가 실제로 가져온 그 선택이 곧 승인이다. 별도 동의 화면을 한 번 더 띄우지 않는다 —
    // 승인은 "묻는 순간"에 한 번(사용자결정), 그 뒤로는 이 집합만 자동 갱신한다.
    if (result.ok && result.linkedSites.length > 0 && browserCredentialConsentRevision() === consentRevision) {
      // linkedSites 는 정규화된 사이트 문자열이고 스킴이 없을 수 있다("x.com"). new URL 에
      // 그대로 넣으면 던져서 승인 도메인이 통째로 빈 배열이 됐다 — 그러면 승인은 기록되는데
      // 자동 갱신은 영영 아무것도 하지 않는 반쪽 배선이 된다(실측으로 잡음).
      const loginRequired = new Set(result.requiresLoginSites ?? []);
      const granted = result.linkedSites
        .filter((site) => !loginRequired.has(site))
        .map((s) => {
          const raw = String(s || "").trim();
          if (!raw) return "";
          try {
            const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
            return new URL(withScheme).hostname.replace(/^www\./, "").toLowerCase();
          } catch {
            return "";
          }
        })
        .filter(Boolean);
      if (granted.length > 0) {
        recordBrowserCredentialConsent(id, granted);
        importedDomains = granted;
      }
    }
    return result.ok && !result.nativeSession
      ? { ...result, nativeSession: await syncConnectBrowserSession({ domains: importedDomains, reason: "connect-import" }) } : result;
  });
  registerAppControlDomainIpc(ipcMain, "browser:credentialConsent", () => ({
    consent: getBrowserCredentialConsent(),
    ...browserCredentialConsentIsPending(),
  }));
  registerAppControlDomainIpc(ipcMain, "browser:revokeCredentialConsent", () => revokeBrowserCredentialConsent());
  // 주기를 기다리지 않고 지금 갱신. 사용자가 방금 어딘가에 새로 로그인했을 때 필요하고,
  // 자동 갱신과 **같은 코드 경로**를 쓰므로 이 버튼이 도는지가 곧 자동 갱신이 도는지다.
  registerAppControlDomainIpc(ipcMain, "browser:refreshCredentials", async () => {
    await refreshBrowserCredentialsIfDue({ force: true });
    return getBrowserCredentialConsent();
  });
  registerAppControlDomainIpc(ipcMain, "browser:listPermissions", () => browserListPermissions());
  registerAppControlDomainIpc(ipcMain, "browser:revokePermission", (site: string, actionType: string) =>
    browserRevokePermission(site, actionType),
  );
  // "아니오, 그리고 대신 이렇게 하세요": 거절에 사용자의 한 줄을 같이 보내면 그 승인이 붙어 있던 방의 사용자 메시지로 한 번 간다
  // (runtime/tool-approval-owner-note.ts). 줄이 없으면 예전과 같은 결정이다.
  registerAppControlDomainIpc(ipcMain, "browser:resolveApproval", (requestId: string, decision: BrowserPermissionDecision, note?: string) =>
    resolveBrowserApprovalWithOwnerNote({
      decision, note, requestId,
      chatId: listPendingBrowserApprovals().find((pending) => pending.requestId === requestId)?.owner?.chatId ?? null,
      resolve: () => browserResolveApproval(requestId, decision),
    }),
  );
  registerAppControlDomainIpc(ipcMain, "browser:listPendingApprovals", () => listPendingBrowserApprovals());

  /*
   * 도구 승인 — 런타임이 승인을 필요로 하거나(live) 이미 자동 거부한(post-denial) 사실을
   * 화면으로 나른다. 예전에는 어느 쪽도 화면에 도달하지 않아, 사용자는 파일 편집은 되는데
   * 셸 명령만 조용히 안 되는 상태를 원인 없이 겪었다.
   */
  // 능력 규칙(capability grants) — "항상 허용"의 영구 원장. 대화 단위 "항상 승인"도
  // 여기로 이관됐다(renderer localStorage 폐지, 제품 결정).
  /*
   * 데몬 자동 시작 토글. 설정과 부팅 동작이 어긋난 채 남지 않도록, 값을 바꾼 **직후**
   * 파일시스템(launchd/시작프로그램/systemd)을 같은 턴에 정합시킨다.
   */
  const daemonAutostartCommand = async () => {
    const { openedStorePath, STORE_SCHEMA_VERSION } = await import("./store/db");
    const { readDaemonAutostartStoreReady } = await import("./store/daemon-autostart");
    const { buildDaemonAutostartCommand } = await import("./daemon/app-launcher");
    const storePath = openedStorePath();
    const installIdentity = configuredIdentity();
    const appVersion = app.getVersion();
    const storeBootstrapToken = readDaemonAutostartStoreReady({ appVersion, requiredSchemaVersion: STORE_SCHEMA_VERSION });
    if (!storePath || !installIdentity || !storeBootstrapToken) throw new Error("daemon_autostart_store_not_bootstrapped");
    return buildDaemonAutostartCommand({
      userDataDir: userDataDir(), storePath, installIdentity, appVersion,
      parentPid: process.pid, requiredSchemaVersion: STORE_SCHEMA_VERSION,
      execPath: process.execPath, daemonEntry: path.join(__dirname, "daemon", "main.js"), storeBootstrapToken,
    });
  };
  registerAppControlDomainIpc(ipcMain, "daemon:getAutostart", async () => {
    const { getDaemonAutostartEnabled } = await import("./store/daemon-autostart");
    try {
      const { inspectDaemonAutostart } = await import("./daemon/app-launcher");
      const actual = inspectDaemonAutostart(await daemonAutostartCommand());
      return { enabled: getDaemonAutostartEnabled(), installed: actual.installed, loaded: actual.loaded,
        reconciled: actual.installed === getDaemonAutostartEnabled()
          && (process.platform === "win32" || actual.loaded === getDaemonAutostartEnabled()) };
    } catch (error) {
      return { enabled: getDaemonAutostartEnabled(), reconciled: false,
        reason: error instanceof Error ? error.message : String(error) };
    }
  });
  registerAppControlDomainIpc(ipcMain, "daemon:setAutostart", async (enabled: boolean) => {
    const { getDaemonAutostartEnabled } = await import("./store/daemon-autostart");
    if (typeof enabled !== "boolean") throw new TypeError("daemon_autostart_preference_invalid");
    try {
      const { daemonAutostartUnavailableReason } = await import("./daemon/app-launcher");
      // main.ts 부팅 경로와 **같은** 커맨드로 정합시킨다(경로가 갈리면 부팅 항목이 둘이 된다).
      const { setAutostartIntent, reconcileAutostartIntent } = await import("./daemon/autostart-coordinator");
      setAutostartIntent(enabled);
      const actual = await reconcileAutostartIntent(await daemonAutostartCommand());
      return { enabled: getDaemonAutostartEnabled(), reconciled: actual.installed === enabled
          && (process.platform === "win32" || actual.loaded === enabled),
        installed: actual.installed, loaded: actual.loaded,
        // 이 실행 방식(Windows Portable, Linux AppImage)은 로그인 항목을 둘 수 없다 — 정확한 원인 코드를 설정 화면의 기존 문구에 싣는다.
        ...(enabled && actual.installed !== enabled && daemonAutostartUnavailableReason() ? { reason: daemonAutostartUnavailableReason() } : {}) };
    } catch (error) {
      // OS 등록이나 preference 저장이 실패했다. 성공으로 포장하지 않는다.
      // 코드는 로그에만 남는다. 설정 화면은 이 reason 을 한 문장으로 바꿔 보여준다(shared/daemon-autostart-notice.ts).
      console.warn("[daemon-autostart] the login item could not be updated:", error instanceof Error ? error.message : String(error));
      return {
        enabled: getDaemonAutostartEnabled(),
        reconciled: false,
        reason: error instanceof Error ? error.message : String(error),
      };
    }
  });
  registerAppControlDomainIpc(ipcMain, "capability:listGrants", (scope?: string) => listCapabilityGrants(scope));
  registerAppControlDomainIpc(ipcMain, "capability:revokeGrant", (id: number) => revokeCapabilityGrant(Number(id)));
  registerAppControlDomainIpc(ipcMain, "capability:listAlwaysApprovedChats", () => listAlwaysApprovedChatIds());
  registerAppControlDomainIpc(ipcMain, "capability:grantChatAlwaysApproval", (chatId: string) => {
    if (typeof chatId === "string" && chatId) {
      const scopedChatId = chatId.slice(0, 128);
      grantChatAlwaysApproval(scopedChatId, "chip");
      // 켠 순간 이미 떠 있던 그 대화의 브라우저 승인 카드(결제 제외)도 함께 통과시킨다.
      settlePendingBrowserApprovalsForChat(scopedChatId);
    }
    return listAlwaysApprovedChatIds();
  });
  registerAppControlDomainIpc(ipcMain, "capability:revokeChatAlwaysApproval", (chatId: string) => {
    if (typeof chatId === "string" && chatId) revokeChatAlwaysApproval(chatId.slice(0, 128));
    return listAlwaysApprovedChatIds();
  });
  registerAppControlDomainIpc(ipcMain, "runtime:listToolApprovals", async () => [...new Map([...listPendingToolApprovalsFor(windowScopeViewer()), ...(configuredNativeGuiControls()?.listAvailableApprovals() ?? [])].map(request => [request.id, request])).values()]);
  registerAppControlDomainIpc(ipcMain, "pluralHandoff:act", (input: unknown) => import("./one/plural-handoff-cards").then((m) => m.actOnHandoffCard(input)));
  // The consent chip. The chips waiting on this desktop are the sender's in-memory list (replaced by every server answer, no other copy); the first read attaches ONE listener that tells every window when the list changes, so no screen polls.
  let consentTold = false;
  registerAppControlDomainIpc(ipcMain, "pluralConsent:asks", async () => {
    const sender = (await import("./one/plural-handoff-send")).pluralSender();
    if (!consentTold) {
      consentTold = true;
      sender.onConsentAsks(() => {
        for (const win of BrowserWindow.getAllWindows()) {
          if (!win.isDestroyed() && !win.webContents.isDestroyed()) { try { win.webContents.send("pluralConsent:changed"); } catch { /* renderer may be closing */ } }
        }
      });
    }
    return { asks: [...sender.consentAsks()] };
  });
  registerAppControlDomainIpc(ipcMain, "pluralConsent:allows", async () => {
    const rules = await (await import("./one/plural-handoff-send")).pluralSender().allows();
    return rules ? { ok: true, rules } : { ok: false, rules: [] };
  });
  registerAppControlDomainIpc(ipcMain, "pluralConsent:allowOff", async (from: unknown, to: unknown) =>
    ({ state: typeof from === "string" && typeof to === "string" ? await (await import("./one/plural-handoff-send")).pluralSender().allowOff(from, to) : null }));
  ipcMain.handle("runtime:listSettledToolApprovals", (_e, chatIds: unknown) => listSettledToolApprovals(
    Array.isArray(chatIds) ? chatIds.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 256).slice(0, 128) : []));
  ipcMain.handle("runtime:getToolApprovalResolution", (_e, id: string) => {
    const native = configuredNativeGuiControls();
    if (native?.hasApproval(id)) return native.approvalReceipt(_e, id);
    return getToolApprovalResolution(typeof id === "string" ? id.slice(0, 256) : "");
  });
  ipcMain.handle("runtime:resolveToolApproval", (
    _e,
    id: string,
    decision: ToolApprovalDecision,
    actionId: string,
    note?: string,
  ) => {
    const native = configuredNativeGuiControls();
    // The room the card belongs to is read before the decision: the request leaves the queue when it resolves. It is the
    // request's own chat even when the card was drawn in the personal agent's conversation (a supervised room).
    let chatId: string | undefined;
    try {
      chatId = (listPendingToolApprovals().find((request) => request.id === id)
        ?? native?.listAvailableApprovals().find((request) => request.id === id))?.chatId;
    } catch { chatId = undefined; }
    // BB-1a: the answer came from this desktop's screen. A request this process holds is marked in the same write as its decision; one the background service holds is named right after it answered.
    const nativeHeld = native?.hasApproval(id) === true;
    return resolveToolApprovalWithOwnerNote({
      decision, note, chatId, requestId: typeof id === "string" ? id.slice(0, 256) : "", event: _e,
      resolve: () => {
        if (native?.hasApproval(id)) return native.resolveApproval(_e, id, decision, actionId);
        // the window answers through the gate (another account / a conversation the card is not for is refused and the card stays open).
        return resolveToolApprovalFrom(
          typeof id === "string" ? id.slice(0, 256) : "",
          decision,
          { ...windowScopeViewer(), claimedChat: chatId ?? null },
          typeof actionId === "string" ? actionId.slice(0, 512) : "",
          "desktop",
        );
      },
    }).then((receipt) => {
      if (nativeHeld && receipt.ok && receipt.status === "resolved") noteToolApprovalHandler(receipt.requestId, "desktop");
      // R3-3: a refusal given HERE is a fact a phone that was away never saw: one quiet line in the conversation, only when a phone is paired.
      // An allow leaves no line (approval-closure-notice.ts: what was allowed shows by its own result).
      if (receipt.ok && receipt.status === "resolved" && receipt.resolvedDecision === "deny") {
        recordApprovalClosure({ requestId: receipt.requestId, chatId, requirePairedPhone: true, reason: "answered_deny" });
      }
      return receipt;
    });
  });
  // Main and agentlasd install the same native store-backed consent policy.
  // Authenticated identity comes from this host, never the invocation payload.
  installHostToolPermissionPolicy({ hostKind: "main", getAuthenticatedActorIds });

  onToolApprovalRequested((request) => {
    if (!toolApprovalVisibleTo(request, windowScopeViewer())) return;
    for (const window of BrowserWindow.getAllWindows()) {
      if (window.isDestroyed() || window.webContents.isDestroyed()) continue;
      try {
        window.webContents.send("runtime:toolApprovalRequest", request);
      } catch {
        // 화면 하나가 사라져도 실행 경계는 그대로다.
      }
    }
  });
  // A phone or another renderer can answer the same live card. Broadcast the
  // authoritative ledger receipt so stale cards disappear only after Main has
  // actually resolved (or expired) the runtime request.
  onToolApprovalResolved((id) => {
    const receipt = getToolApprovalResolution(id);
    for (const window of BrowserWindow.getAllWindows()) {
      if (window.isDestroyed() || window.webContents.isDestroyed()) continue;
      try {
        window.webContents.send("runtime:toolApprovalResolution", receipt);
      } catch {
        // One dead renderer cannot affect the runtime decision or other views.
      }
    }
  });
  registerAppControlDomainIpc(ipcMain, "browser:listLogs", (limit?: number) => browserListLogs(limit));
  ipcMain.handle("browser:captureTaskFrame", (event, chatId?: unknown, runId?: unknown) => {
    assertTrustedSitePublishIpcSender(event);
    return runId === undefined ? captureTaskBrowserFrame(chatId) : captureInlineBrowserFrame(chatId, runId);
  });
  ipcMain.handle("browser:captureLiveFrame", (event, preferredUrl?: string, viewport?: "desktop" | "phone") => {
    assertTrustedSitePublishIpcSender(event);
    return captureBrowserLiveFrame(
      typeof preferredUrl === "string" ? preferredUrl.slice(0, 2_048) : undefined,
      viewport === "phone" ? "phone" : "desktop",
    );
  });
  ipcMain.handle("browser:startLiveView", async (event, preferredUrl?: string, viewport?: "desktop" | "phone") => {
    assertTrustedSitePublishIpcSender(event);
    const ownerId = event.sender.id;
    if (!browserLiveCleanupOwners.has(ownerId)) {
      browserLiveCleanupOwners.add(ownerId);
      event.sender.once("destroyed", () => {
        browserLiveCleanupOwners.delete(ownerId);
        void stopBrowserLiveSessionsForOwner(ownerId);
      });
    }
    const scopedUrl = typeof preferredUrl === "string" ? preferredUrl.slice(0, 2_048) : "";
    return startBrowserLiveSession(ownerId, scopedUrl, viewport === "phone" ? "phone" : "desktop", (frame) => {
      if (!event.sender.isDestroyed()) event.sender.send("browser:liveFrame", frame);
    });
  });
  ipcMain.handle("browser:stopLiveView", (event, sessionId?: string) => {
    assertTrustedSitePublishIpcSender(event);
    return stopBrowserLiveSession(event.sender.id, typeof sessionId === "string" ? sessionId.slice(0, 128) : "");
  });
  ipcMain.handle("browser:dispatchLiveInput", (event, input: unknown) => {
    assertTrustedSitePublishIpcSender(event);
    return dispatchBrowserLiveInput(event.sender.id, input);
  });
  ipcMain.handle("browser:focusLiveTarget", (event, targetId?: string) => {
    assertTrustedSitePublishIpcSender(event);
    return focusBrowserLiveTarget(typeof targetId === "string" ? targetId.slice(0, 256) : undefined);
  });
  ipcMain.handle("computerUse:instant", async (event, text?: unknown) => {
    assertTrustedSitePublishIpcSender(event);
    if (typeof text !== "string" || text.length > 2000) return { handled: false };
    const { runInstantScreenCommand } = await import("./computer-use/control-server");
    return runInstantScreenCommand(text);
  });
  ipcMain.handle("computerUse:capturePreview", (event, sourceId?: unknown, rawOptions?: unknown) => {
    assertTrustedSitePublishIpcSender(event);
    const options = rawOptions && typeof rawOptions === "object" && !Array.isArray(rawOptions)
      ? rawOptions as { mode?: unknown }
      : undefined;
    return captureComputerUsePreview(
      typeof sourceId === "string" ? sourceId.slice(0, 256) : undefined,
      {
        mode: options?.mode === "window" ? "window" : "screen",
      },
    );
  });
  ipcMain.handle("computerUse:revealPreview", (event) => {
    assertTrustedSitePublishIpcSender(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) return { ok: false };
    win.minimize();
    return { ok: true };
  });

  // ── projects ───────────────────────────────────────────
  registerAppControlDomainIpc(ipcMain, "projects:list", () => listProjects());
  registerAppControlDomainIpc(
    ipcMain, "projects:createFromWorkspace",
    async (input: { chatId: string; name: string; agentPool?: ProjectAgentPoolMember[] }) => {
      const chatId = typeof input?.chatId === "string" ? input.chatId.trim() : "";
      const name = typeof input?.name === "string" ? input.name.trim() : "";
      if (!chatId || !name) throw new TypeError("A chat and project name are required.");

      // The renderer never supplies a path here. Reuse only the folder that was
      // selected through a native grant and durably recorded by Main for this chat.
      const folderPath = getChatWorkingFolder(chatId);
      if (!folderPath) throw new Error("Choose a working folder before creating a project.");
      const normalizedFolder = path.resolve(folderPath);
      const existing = listProjects().find((project) =>
        project.folderPath && path.resolve(project.folderPath) === normalizedFolder,
      );
      if (existing) return existing;

      const projectAgentGrant = projectPoolAddsMembers([], input.agentPool)
        ? await getFreshProjectAgentLimitGrant() : undefined;
      const created = createProject({
        name,
        sourceType: "local",
        sourceRef: null,
        agentPool: input.agentPool ?? [],
        folderPath,
      }, { projectAgentGrant });
      void seedProjectMapInBackground(folderPath, name);
      return created;
    },
  );
  ipcMain.handle("projects:mentionFiles", async (event, id: string) => {
    assertTrustedSitePublishIpcSender(event);
    const project = typeof id === "string" && id ? getProject(id) : null;
    if (!project) throw new Error("Project unavailable");
    const { projectFilesDtoAsync } = await import("./mobile-bridge/projector");
    return (await projectFilesDtoAsync(project)).filter(file => file.kind === "file").map(file => file.path);
  });
  registerAppControlDomainIpc(ipcMain, "projects:get", (id: string) => getProject(id));
  registerAppControlDomainIpc(ipcMain, "projects:timeline", (id: string, limit?: number) =>
    getProjectTimelineSnapshot(id, limit),
  );
  registerAppControlDomainIpc(
    ipcMain, "projects:create",
    async (input: ExplicitProjectCreateInput) => {
      const projectAgentGrant = projectPoolAddsMembers([], input?.agentPool)
        ? await getFreshProjectAgentLimitGrant() : undefined;
      const project = createProjectFromExplicitSave(input, { projectAgentGrant });
      // Seed.agentlas as soon as the folder is known so the first turn already
      // has a project map. Runs in the background: creation must not block on it.
      if (project.folderPath) void seedProjectMapInBackground(project.folderPath, input.name);
      return project;
    },
  );
  registerAppControlDomainIpc(
    ipcMain, "projects:update",
    async (
      id: string,
      patch: ExplicitProjectUpdatePatch,
    ) => {
      const existing = getProject(id);
      const projectAgentGrant = existing && projectPoolAddsMembers(existing.agentPool, patch?.agentPool)
        ? await getFreshProjectAgentLimitGrant() : undefined;
      return updateProjectFromExplicitSave(id, patch, { projectAgentGrant });
    },
  );
  registerAppControlDomainIpc(ipcMain, "projects:remove", (id: string) => removeProject(id));
  ipcMain.handle("projects:connectGithub", async (event, repositoryUrl: string) =>
    connectGithubProject(BrowserWindow.fromWebContents(event.sender), repositoryUrl));
  // Per-project rent consent (per-work-order RENT; the product rule).
  // Desktop-local only — the server never learns which projects allow whom.
  registerAppControlDomainIpc(ipcMain, "projects:listRentAllowed", (projectId: string) =>
    listRentAllowedSlugs(String(projectId || "")));
  registerAppControlDomainIpc(
    ipcMain, "projects:setRentAllowed",
    (input: { projectId: string; slug: string; allowed: boolean }) =>
      setRentAllowed(String(input?.projectId || ""), String(input?.slug || ""), input?.allowed === true),
  );

  // Legacy lease IPC remains for installed clients. Paid Hub leases and
  // marketplace settlement are permanently closed; handlers only refuse or
  // return an empty list, and never charge credits.
  registerAppControlDomainIpc(ipcMain, "agentLeases:quote", (slug: string) => getAgentLeaseQuote(String(slug || "")));
  registerAppControlDomainIpc(
    ipcMain, "agentLeases:purchase",
    (input: Parameters<typeof purchaseAgentLease>[0]) => purchaseAgentLease(input),
  );
  registerAppControlDomainIpc(ipcMain, "agentLeases:list", () => listAgentLeasesCached());

  // ── ontology activation (project-local, inbox + explicit sources only) ──
  registerAppControlDomainIpc(ipcMain, "ontology:getProject", (projectId: string) =>
    getProjectOntologyStatus(projectId),
  );
  registerAppControlDomainIpc(ipcMain, "ontology:provision", (projectId: string) =>
    provisionProjectOntology(projectId),
  );
  registerAppControlDomainIpc(ipcMain, "ontology:sync", (projectId: string) =>
    syncProjectOntology(projectId),
  );
  registerAppControlDomainIpc(
    ipcMain, "ontology:addSource",
    (
      projectId: string,
      absPath: string,
      scope: "public" | "internal" | "private",
      kind: "project" | "company" | "personal",
    ) => addProjectOntologySource(projectId, absPath, scope, kind),
  );
  ipcMain.handle("ontology:openInbox", async (_e, projectId: string) => {
    const status = getProjectOntologyStatus(projectId);
    if (!status.inboxPath || status.state === "failed") {
      return { ok: false, path: null, message: status.error || "Project folder is not set." };
    }
    const message = await shell.openPath(status.inboxPath);
    return { ok: !message, path: status.inboxPath, message: message || "opened" };
  });

  // ── chats ──────────────────────────────────────────────
  ipcMain.handle("chats:messagesPage", (_event, input: { chatId: string; limit?: number; before?: { id: string; createdAt: string } }) => {
    assertTrustedSitePublishIpcSender(_event);
    if (!input || typeof input !== "object" || typeof input.chatId !== "string" || !input.chatId
      || input.before && (typeof input.before.id !== "string"
        || !input.before.id || typeof input.before.createdAt !== "string" || !input.before.createdAt)) {
      throw new TypeError("Invalid chat history page");
    }
    // A chat that is not stored (deleted, or a pending chat the window already shows) has no history: an empty page, not
    // a thrown error (production 20:55 KST: seven handler errors in nine seconds from one open chat).
    if (!getChat(input.chatId)) return { messages: [], hasOlder: false };
    return withAnswerStarts(input.chatId, listChatMessagesPage(input.chatId, input.limit ?? 200, input.before));
  });
  ipcMain.handle("chats:agentRoomWork", (_event, input: { agentId: string; limit?: number }) => {
    assertTrustedSitePublishIpcSender(_event);
    if (!input || typeof input !== "object" || typeof input.agentId !== "string" || !input.agentId) throw new TypeError("Invalid room work request");
    return listAgentRoomWorkMessages(input.agentId, input.limit ?? 200);
  });
  registerAppControlDomainIpc(ipcMain, "chats:listRecent", (limit?: number) => listRecentChats(limit));
  // One 화면 전용 — 전체 최근 목록을 잘라 쓰면 Work 대화가 One 대화를 밀어낸다.
  registerAppControlDomainIpc(ipcMain, "chats:listRecentOne", (limit?: number) => listRecentOneChats(limit));
  registerAppControlDomainIpc(ipcMain, "chats:listArchived", () => listArchivedChats());
  registerAppControlDomainIpc(ipcMain, "chats:archive", (id: string) => archiveChat(id));
  registerAppControlDomainIpc(ipcMain, "chats:unarchive", (id: string) => unarchiveChat(id));
  registerAppControlDomainIpc(ipcMain, "chats:listByProject", (projectId: string) =>
    listChatsByProject(projectId),
  );
  registerAppControlDomainIpc(ipcMain, "chats:listByFirm", (firmId: string) => listChatsByFirm(firmId));
  registerAppControlDomainIpc(ipcMain, "chats:get", (id: string) => {
    const chat = getChat(id);
    return chat ? repairRootChatSurfaceController(chat) : null;
  });
  const workStarts = workStartReceipts({
    create: projectId => createChat({ projectId, originSurface: "work" }),
    get: getChat,
    hasMessages: id => listChatMessagesPage(id, 1).messages.length > 0,
  });
  ipcMain.handle("chats:createWorkStart", (event, key: string, projectId: string | null) =>
    workStarts.create(event.sender, key, projectId));
  ipcMain.handle("chats:readWorkStart", (event, key: string, projectId: string | null) =>
    workStarts.read(event.sender, key, projectId));
  registerAppControlDomainIpc(
    ipcMain, "chats:create",
    (
      input: {
        agentId?: string;
        firmId?: string | null;
        projectId?: string | null;
        title?: string;
        continueFromChatId?: string | null;
        taskMode?: "task" | "conversation";
        originSurface?: "one" | "work";
      },
    ) => createChat({
      ...input,
      originSurface: input?.originSurface === "one" ? "one" : "work",
    }),
  );
  ipcMain.handle(
    "chats:openOneMember",
    (_e, input: { agentId: string; title: string; fresh?: boolean }) =>
      input?.fresh === true
        ? getOrCreateEmptyOneMemberChat(input.agentId, input.title)
        : getOrCreateOneMemberChat(input.agentId, input.title),
  );
  // Agentlas 2.0 a new Agent Chat is always a NEW room (one agent = 1:1, two or more = group), optionally inside a project.
  // Added beside openOneMember, which keeps its reuse behaviour for the org chart and the phone.
  ipcMain.handle("chats:createAgentChat", (_e, input: { agentIds?: unknown; projectId?: unknown; title?: unknown }) => {
    if (!input || typeof input !== "object" || !Array.isArray(input.agentIds)) throw new TypeError("Invalid Agent Chat request");
    return createAgentChatRoom({
      agentIds: input.agentIds.filter((id): id is string => typeof id === "string"),
      projectId: typeof input.projectId === "string" ? input.projectId : null,
      title: typeof input.title === "string" ? input.title : undefined,
    });
  });
  ipcMain.handle("chats:addAgentChatParticipants", (_e, input: { chatId?: unknown; agentIds?: unknown }) => {
    if (!input || typeof input.chatId !== "string" || !Array.isArray(input.agentIds)) throw new TypeError("Invalid participants request");
    return addAgentChatParticipants({ chatId: input.chatId, agentIds: input.agentIds.filter((id): id is string => typeof id === "string") });
  });
  ipcMain.handle("chats:removeAgentChatParticipant", (_e, input: { chatId?: unknown; agentId?: unknown }) => {
    if (!input || typeof input.chatId !== "string" || typeof input.agentId !== "string") throw new TypeError("Invalid participant request");
    return removeAgentChatParticipant({ chatId: input.chatId, agentId: input.agentId });
  });
  ipcMain.handle("chats:setAgentChatLead", (_e, input: { chatId?: unknown; agentId?: unknown }) => {
    if (!input || typeof input.chatId !== "string" || typeof input.agentId !== "string") throw new TypeError("Invalid lead request");
    return setAgentChatLead({ chatId: input.chatId, agentId: input.agentId });
  });
  ipcMain.handle("chats:agentChatState", (_e, chatId: unknown) => {
    if (typeof chatId !== "string") throw new TypeError("Invalid chat id");
    return agentChatState(chatId);
  });
  // Agentlas 2.0 (renderer-only: not in the app-control catalog or the phone bridge). Results carry machine codes; nothing throws for a refusal.
  ipcMain.handle("chats:attachProject", (_e, input: { chatId?: unknown; projectId?: unknown; folder?: unknown }) => {
    assertTrustedSitePublishIpcSender(_e);
    const chatId = typeof input?.chatId === "string" ? input.chatId : "";
    let folderPath: string | undefined;
    if (input?.folder !== undefined && input.folder !== null) {
      // A folder is only ever a native grant Main handed out; the renderer never supplies a path.
      try { folderPath = pathFromGrant(input.folder as FsPathGrant, "directory"); }
      catch { return { ok: false, code: "folder_invalid", message: "that folder grant is not valid; pick the folder again" }; }
    }
    return attachChatToProject(
      { chatId, ...((input as { reserve?: unknown })?.reserve === true ? { reserve: true } : {}), ...(typeof input?.projectId === "string" ? { projectId: input.projectId } : {}), ...(folderPath ? { folderPath } : {}) } as never,
      { ...productionAttachDeps(), onProjectCreated: (project) => { void seedProjectMapInBackground(project.folderPath, project.name); } },
    );
  });
  ipcMain.handle("chats:attachProjectPending", (_e, chatId: unknown) => { assertTrustedSitePublishIpcSender(_e); return attachProjectPending(chatId); });
  ipcMain.handle("chats:newChatOptions", (_e, currentChatId?: unknown) => { assertTrustedSitePublishIpcSender(_e); return newChatOptions(currentChatId); });
  ipcMain.handle("chats:sendToConversation", (_e, input: { fromChatId?: unknown; toChatId?: unknown; text?: unknown }) => {
    assertTrustedSitePublishIpcSender(_e);
    return ownerSendToConversation({ fromChatId: String(input?.fromChatId ?? ""), toChatId: String(input?.toChatId ?? ""), text: String(input?.text ?? "") });
  });
  ipcMain.handle("agentModelOrder:get", (_e, agentId: unknown) => { assertTrustedSitePublishIpcSender(_e); return readAgentModelOrderView(agentId); });
  ipcMain.handle("agentModelOrder:setFollow", (_e, input: { agentId?: unknown; follow?: unknown }) => { assertTrustedSitePublishIpcSender(_e); return setAgentModelFollow(input?.agentId, input?.follow); });
  ipcMain.handle("agentModelOrder:setOwn", (_e, input: { agentId?: unknown; lines?: unknown }) => { assertTrustedSitePublishIpcSender(_e); return setAgentOwnModelOrder(input?.agentId, input?.lines); });
  registerAppControlDomainIpc(ipcMain, "chats:appendOneUserMessage", (id: string, rawText: string) => {
    const chat = getChat(id);
    if (!chat || chat.originSurface !== "one") throw new Error("One conversation not found.");
    { const homeRefusal = oneWriteRefusal(); if (homeRefusal) throw new Error(homeRefusal); }
    const text = typeof rawText === "string" ? rawText.trim() : "";
    if (!text || text.length > 12_000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) {
      throw new Error("One conversation message is invalid.");
    }
    return appendChatMessage(id, "user", text);
  });
  registerAppControlDomainIpc(ipcMain, "chats:rename", (id: string, title: string) => renameChat(id, title));
  registerAppControlDomainIpc(ipcMain, "chats:remove", (id: string) => {
    // Renderer의 busy 표시는 투영일 뿐이다. 삭제 권위인 Main이 terminal event가 끝날
    // 때까지 채팅 행을 보존해, 실행 결과가 사라진 대화에 기록되는 race를 막는다.
    assertChatRemovalAllowed(id, invocationService.activeChatIds());
    // 데몬·터미널이 호스트한 턴은 이 프로세스의 census 에 없다 — 지우면 도구는 계속 돌고 답은 FK 오류로 유실된다.
    assertChatNotRunInAnotherHost(id, combinedInvocationActiveChatIds());
    // A deleted room ends its Goal: the run, its continuation automations and queued directions stop
    // with it, instead of a paused Goal with no room (Youtube launch, deleted).
    const goalId = getChat(id)?.goalId;
    const goalRun = goalId ? getLongRunByGoalId(goalId) : null;
    if (goalId && goalRun && goalRun.rootChatId === id
      && !["completed", "failed", "cancelled"].includes(goalRun.status)) stopInvocationGoal(id, goalId, "delete");
    removeChat(id);
    try { releaseIdleAgentResidencyForChat(id); } catch { /* the chat is already gone */ }
    forgetOneRecoveryJudgment(id);
    closeWorkLiveViewsForTaskScope(id);
  });
  // 세션 recap — 자리를 비운 사이 도착한 에이전트 응답 한 줄 요약(없으면 null).
  registerAppControlDomainIpc(ipcMain, "chats:recap", (id: string) => buildChatRecap(id, currentUiLocale() === "ko" ? "ko" : "en"));
  ipcMain.handle("chats:markViewed", (_e, id: string) => {
    markChatRecapViewed(id);
  });
  registerAppControlDomainIpc(ipcMain, "chats:setContinuousMode", (id: string, enabled: boolean) => {
    setChatContinuousMode(id, enabled);
    return getChat(id);
  });
  /*
   * 목표 추진 칩 — 켜면 단순 프롬프트 접두사가 아니라 persistent goal이 된다:
   * ① goal_ledger 축(goal_id)을 chat에 바인딩(대화가 Task로 승격돼도 축 불변),
   * ② goal 원장 행 생성(best-effort — 첫 goal 전송이 objective를 최신 문장으로 채움),
   * ③ continuousMode 자동 ON(완성까지 계속 도는 루프가 기본).
   * 끄기(칩 ×)는 단순 off가 아니라 **명시적 목표 종료**다: 원장 cancelled, 이
   * goal의 연속실행 자동화 정확히 한 행 비활성화, 바인딩 해제.
   * 종료는 Main이 원장·계약·바인딩을 함께 닫고 실제 실행도 중단한다.
   */
  registerAppControlDomainIpc(ipcMain, "chats:setGoalMode", (id: string, enabled: boolean) => {
    const chat = getChat(id);
    if (!chat) throw new Error(`Chat not found: ${id}`);
    if (enabled) {
      const task = getCanonicalTaskForChat(id);
      // 프로젝트 대화의 목표는 프로젝트에 붙는다. 여기서 대화 단위로 파생해 두면
      // 실행 경로가 프로젝트 편성을 물려받으려 해도 이 값이 먼저 이겨서 무효가 된다.
      const previousGoalId = chat.goalId ?? resolveDesktopWorkforceGoalId({
        projectId: chat.projectId,
        taskId: task?.id,
        chatId: id,
      });
      const priorRun = getLongRunByGoalId(previousGoalId);
      // A derived id with any prior run, or a bound Goal that has ended, never becomes the new Goal (freshGoalIdForChat).
      const goalId = !chat.goalId && priorRun
        ? `goal:desktop:${randomUUID()}` : freshGoalIdForChat(previousGoalId, id);
      setChatGoalBinding(id, goalId);
      setChatContinuousMode(id, true);
      // Binding is not definition. The next explicit Goal-mode request owns
      // the objective; a chat title is only navigation copy and must never
      // become (or later overwrite) the user's durable goal.
    } else if (chat.goalId) {
      stopInvocationGoal(id, chat.goalId, "delete");
    }
    return getChat(id);
  });
  registerAppControlDomainIpc(ipcMain, "chats:pauseGoal", (id: string, goalId: string) => {
    // A newly armed composer has a binding but no run until the first request.
    // Disarm just that binding without deleting a goal or stopping unrelated work.
    if (!getLongRunByGoalId(goalId)) {
      const disarmed = getDb().transaction(() => {
        if (!goalId || getChat(id)?.goalId !== goalId) throw new Error("goal_control_binding_changed");
        if (getLongRunByGoalId(goalId)) return false;
        setChatGoalBinding(id, null);
        setChatContinuousMode(id, false);
        return true;
      }).immediate();
      if (disarmed) return null;
    }
    stopInvocationGoal(id, goalId, "pause");
    return getGoalLedgerGoal(goalId, getChatWorkingFolder(id));
  });
  registerAppControlDomainIpc(ipcMain, "chats:deleteGoal", (id: string, goalId: string) => {
    stopInvocationGoal(id, goalId, "delete");
    return getChat(id);
  });
  registerAppControlDomainIpc(ipcMain, "chats:getGoalContext", async (id: string) => {
    const chat = getChat(id);
    if (!chat?.goalId) return null;
    // Look before asking: a Goal blocked only because an
    // interrupted attempt's external outcome is unknown gets one read-only
    // observation run before the person is asked. Idempotent per attempt set.
    try { maybeDispatchEffectObservation(invocationService, chat.goalId, "goal-context"); }
    catch (error) { console.warn("[effect-observation] dispatch failed:", error); }
    const loaded = await getGoalLedgerGoal(chat.goalId, getChatWorkingFolder(id));
    if (getChat(id)?.goalId !== chat.goalId) throw new Error("goal_control_binding_changed");
    // No review gate parks a Goal's automation any more (the park was removed in 1.2.54), so nothing marks a running
    // Goal as waiting for an automation review; a marker left in an old database must not draw one.
    const context = loaded ? { ...loaded,
      ...(isGoalObserving(chat.goalId) ? { effectObservation: "checking" as const } : {}) } : loaded;
    const wait = latestGoalWaitSubscription(chat.goalId);
    if (!context || !wait || wait.chatId !== id) return context;
    return { ...context, wait: { waitId: wait.waitId, state: wait.state, subjectKind: wait.intent.subject.kind,
      nextCheckAt: effectiveWaitCheckAt(wait, Date.now()), deadline: wait.deadline, executionAvailability: wait.executionAvailability } };
  });
  registerAppControlDomainIpc(ipcMain, "chats:defineGoal", async (id: string, objective: string, requestedLocale?: "ko" | "en") => {
    const chat = getChat(id);
    if (!chat?.goalId) return null;
    const projectDir = getChatWorkingFolder(id);
    const existing = await getGoalLedgerGoal(chat.goalId, projectDir);
    if (getChat(id)?.goalId !== chat.goalId) throw new Error("goal_control_binding_changed");
    // An active contract with criteria is immutable. Ordinary chat and
    // steering can never call this endpoint to silently replace it.
    if (existing?.status === "active" && existing.acceptanceCriteria.length > 0) return existing;
    const normalizedObjective = objective.replace(/\s+/g, " ").trim();
    if (!normalizedObjective) return existing;
    const locale = requestedLocale === "ko" || requestedLocale === "en"
      ? requestedLocale
      : currentUiLocale() === "ko" ? "ko" : "en";
    /*
     * ★만들지 못했으면 **그렇게 말한다** (사용자 실사용: "goal 설정했는데
     *   안 닫힌다. 진행도 안 된다"). 예전에는 이 반환값을 버렸다. 그래서 계약이 안 만들어져도
     *   아래에서 null 을 돌려주고, 화면은 그것을 "목표 없음"과 구별하지 못했다.
     *   목표 번호는 찍혀 있는데 계약 행이 없는 상태가 그렇게 만들어진다.
     */
    const created = ensureGoalLedgerGoal({
      goalId: chat.goalId,
      objective: normalizedObjective,
      acceptanceCriteria: deriveGoalAcceptanceCriteria(normalizedObjective, locale),
      projectDir,
    });
    // The ledger row alone left the Goal with no contract (production, X Marketing room: defined through
    // app.call, then every owner message was refused). The goal-mode turn path writes both; so does this one.
    if (created) {
      try { ensureExplicitGoalContract(getDb(), chat.goalId); }
      catch (contractError) { console.warn("[long-run] goal contract not recorded:", contractError); }
      // And its revision 1 when the owner's own turn is the one defining it (app.call inside that turn): without it the
      // sweep parked the Goal for 15 h, Resume refused it and the panel refused edits (explicit-goal-authority.ts
      // findDefiningOwnerTurnGoalGrant). A Goal defined outside an owner turn stays without one; nothing is invented.
      try { adoptExplicitGoalGrant(chat.goalId); }
      catch (grantError) { console.warn("[long-run] goal grant not recorded:", grantError); }
    }
    const context = getGoalLedgerGoal(chat.goalId, projectDir);
    if (!created && !context) {
      const failure = lastGoalLedgerFailure();
      const error = new Error(
        failure?.reason
          ? `The goal contract was not created: ${failure.reason}`
          : "The goal contract was not created and the engine gave no reason.",
      ) as Error & { code?: string };
      error.code = "goal_contract_not_created";
      throw error;
    }
    return context;
  });
  registerAppControlDomainIpc(ipcMain, "chats:reviseGoal", async (id: string, input: {
    expectedGoalId?: unknown; expectedVersion?: unknown; expectedGoalRevision?: unknown;
    objective?: unknown; locale?: unknown;
  }) => {
    const chat = getChat(id);
    if (!chat?.goalId || input?.expectedGoalId !== chat.goalId) throw new Error("goal_control_binding_changed");
    if (!Number.isSafeInteger(input.expectedVersion) || Number(input.expectedVersion) <= 0
      || !Number.isSafeInteger(input.expectedGoalRevision) || Number(input.expectedGoalRevision) <= 0) {
      throw new TypeError("A current Goal revision and long-run version are required");
    }
    if (invocationService.activeChatIds().includes(id)) throw new Error("goal_edit_requires_pause");
    const current = getChatGoalRevision(chat.goalId);
    const run = getLongRunByGoalId(chat.goalId);
    if (!current || current.revision !== input.expectedGoalRevision || !run
      || run.version !== input.expectedVersion || !["paused", "blocked", "queued", "waiting_user", "draft"].includes(run.status)) {
      throw new Error("goal_edit_state_changed");
    }
    const objective = typeof input.objective === "string" ? input.objective.replace(/\s+/g, " ").trim() : "";
    if (!objective || objective.length > 12_000) throw new TypeError("goal_objective_invalid");
    const locale = input.locale === "ko" || input.locale === "en"
      ? input.locale : currentUiLocale() === "ko" ? "ko" : "en";
    const criteria = deriveGoalAcceptanceCriteria(objective, locale);
    getDb().transaction(() => {
      const source = appendChatMessage(id, "user", objective);
      reviseStoredAutomaticGoal({
        goalId: chat.goalId!,
        expectedRevision: current.revision,
        source: { chatId: id, messageId: source.id, role: "user", text: source.text },
        objective,
        reason: "user_edited_goal",
        retainedCriteria: [],
        explicitlyRemovedCriterionIds: current.acceptanceCriteria.map((criterion) => criterion.id),
        addedCriteria: criteria.map((text, index) => ({
          id: `goal-edit-${current.revision + 1}-${index}-${createHash("sha256").update(text).digest("hex").slice(0, 12)}`,
          text,
        })),
        createdAt: source.createdAt,
      });
      bindCurrentGoalRevisionToLongRun(run.id, run.version);
    })();
    return getGoalLedgerGoal(chat.goalId, getChatWorkingFolder(id));
  });
  ipcMain.handle("chats:reauthorizeGoal", async (_e, id: string, input: {
    expectedGoalId?: unknown; expectedGoalRevision?: unknown; permission?: unknown;
  }) => {
    const chat = getChat(id);
    if (!chat?.goalId || input?.expectedGoalId !== chat.goalId) throw new Error("goal_control_binding_changed");
    if (!Number.isSafeInteger(input.expectedGoalRevision) || Number(input.expectedGoalRevision) <= 0) {
      throw new TypeError("A current Goal revision is required");
    }
    if (input.permission !== "read" && input.permission !== "write" && input.permission !== "full") {
      throw new TypeError("goal_permission_invalid");
    }
    const changed = reauthorizeStoredAutomaticGoal({
      goalId: chat.goalId,
      chatId: id,
      expectedRevision: Number(input.expectedGoalRevision),
      permission: input.permission,
    });
    const run = getLongRunByGoalId(chat.goalId);
    if (run) {
      tryRecordRunEvent({
        runId: run.id,
        chatId: id,
        kind: "goal_authority_reauthorized",
        payload: {
          goalId: chat.goalId,
          goalRevision: changed.revision.revision,
          previousAuthorityRefs: changed.previousAuthorityRefs,
          authorityRef: changed.authorityRef,
          permission: input.permission,
          changedAt: changed.changedAt,
        },
      });
    }
    return getGoalLedgerGoal(chat.goalId, getChatWorkingFolder(id));
  });
  ipcMain.handle("chats:getGoalResumeReview", (_e, id: string, _expectedVersion: number, expectedGoalId: string): GoalResumeReview | null => {
    assertTrustedSitePublishIpcSender(_e);
    if (getChat(id)?.goalId !== expectedGoalId) throw new Error("goal_control_binding_changed");
    // Effects and automation repair are background work; Resume has no review gate.
    return null;
  });
  ipcMain.handle("chats:resumeGoal", async (_e, id: string, expectedVersion: number, expectedGoalId: string,
    _submittedConfirmation?: GoalResumeConfirmation) => {
    assertTrustedSitePublishIpcSender(_e);
    // One owner-resume path for the chip and the phone (long-run/goal-owner-resume.ts): the press is the grant when none is
    // recorded, a busy room records the resume for the sweep, otherwise the chip's transaction and dispatch.
    await resumeGoalAsOwner({ chatId: id, expectedGoalId, expectedVersion }, invocationService);
    return getGoalLedgerGoal(expectedGoalId, getChatWorkingFolder(id));
  });
  registerAppControlDomainIpc(ipcMain, "chats:setSwarmMode", (id: string, enabled: boolean) => {
    setChatSwarmMode(id, enabled);
    return getChat(id);
  });
  registerAppControlDomainIpc(
    ipcMain, "chats:setRuntimeSelection",
    (id: string, selection: RuntimeSelection | null) =>
      setChatRuntimeSelection(id, selection, "desktop-ui"),
  );
  registerAppControlDomainIpc(ipcMain, "chats:requestGoalRuntimeSelection", async (id: string, input: {
    expectedGoalId: string; expectedGoalRevision: number; selection: RuntimeSelection;
  }) => {
    const request = { ...input, chatId: id };
    // Domain callers can share an object with Main; keep the accepted choice
    // stable while runtime detection is pending, as Electron IPC does.
    request.selection = structuredClone(request.selection);
    const ticket = reserveGoalRuntimeSelection(request);
    try {
      return requestGoalRuntimeSelection(request, await detectRuntimes(), ticket);
    } catch (error) {
      // A stale detector error belongs to the superseded request, not to the
      // newer choice. Preserve the original error when this ticket is current.
      getDb().transaction(() => assertChatRuntimeSelectionTicketCurrent(getDb(), ticket)).immediate();
      throw error;
    }
  });
  registerAppControlDomainIpc(ipcMain, "chats:getGoalRuntimeSelection", (id: string) => getGoalRuntimeSelection(id));
  registerAppControlDomainIpc(ipcMain, "chats:getContinuitySnapshot", (id: string) =>
    getChatContinuitySnapshot(id, invocationService.attach(id, { includeEvents: false })?.runId ?? null));
  registerAppControlDomainIpc(ipcMain, "externalCliSessions:list", (input?: { projectId?: unknown; query?: unknown; limit?: unknown }) =>
    listExternalCliSessions({
      projectId: typeof input?.projectId === "string" ? input.projectId : "",
      query: typeof input?.query === "string" ? input.query : "",
      limit: Math.min(Math.max(Number(input?.limit) || 60, 1), 100),
    }));
  registerAppControlDomainIpc(ipcMain, "externalCliSessions:importToProject", (input: unknown) =>
    importExternalCliSession(input as Parameters<typeof importExternalCliSession>[0]));
  registerAppControlDomainIpc(ipcMain, "externalCliSessions:discoverFolders", () => discoverExternalCliFolders());
  registerAppControlDomainIpc(ipcMain, "externalCliSessions:importFolders", (input: unknown) =>
    importExternalCliFolders(input as Parameters<typeof importExternalCliFolders>[0], {
      onProjectCreated: (project) => { if (project.folderPath) void seedProjectMapInBackground(project.folderPath, project.name); },
    }));
  registerAppControlDomainIpc(ipcMain, "tasks:createProject", (input: { projectId: string; title?: string }): CanonicalTaskWorkTarget => {
    if (!input || typeof input.projectId !== "string" || !input.projectId.trim()) {
      throw new TypeError("Project is required");
    }
    const project = getProject(input.projectId);
    if (!project) throw new Error("Project is unavailable");
    const projectController = listInstalledAgents().find((agent) => agent.slug === "agentlas-orchestrator");
    if (!projectController) throw new Error("Project orchestrator is unavailable");
    const chat = createProjectWorkChat({
      projectId: project.id,
      // Project work is owned by the project and the built-in task
      // orchestrator. Saved agents and teams remain reusable tools in the
      // project's pool; the first row is not promoted to session owner.
      agentId: projectController.id,
      title: typeof input.title === "string" && input.title.trim()
        ? input.title.trim().slice(0, 200)
        : "New task",
    });
    // A project task starts in the project's exact source context. The path was
    // already granted/validated by the Main-owned project source flow, so the
    // renderer never has to guess or ask the user to reconnect it per task.
    if (project.folderPath) setChatWorkingFolder(chat.id, project.folderPath);
    const task = getCanonicalTaskForChat(chat.id);
    if (!task) throw new Error("Project task could not be prepared");
    return { taskId: task.id, chatId: chat.id, title: task.title };
  });
  registerAppControlDomainIpc(ipcMain, "tasks:list", (input?: { projectId?: string; limit?: number; includeArchived?: boolean; reconcile?: boolean }) =>
    listCanonicalTasks(input),
  );
  registerAppControlDomainIpc(ipcMain, "tasks:get", (id: string) => getCanonicalTask(id));
  registerAppControlDomainIpc(ipcMain, "tasks:listProjections", (input) =>
    oneTaskProjectionRuntime.listProjections(input));
  registerAppControlDomainIpc(ipcMain, "tasks:getProjection", (id: string, input) =>
    oneTaskProjectionRuntime.getProjection(id, input));
  // One 의 "Work 에서 열기" 는 지금까지 렌더러가 projection 에서 조립한 URL 로만
  // 이동했다. openInWork 브리지는 인터페이스에 선언만 되어 있고 IPC·preload·main
  // 어디에도 구현이 없어 분기가 항상 false 였다(=죽은 코드). Main 이 Task 와 그
  // 대화가 실제로 존재하는지 확인한 목적지를 돌려주고, 렌더러는 그걸로만 이동한다.
  ipcMain.handle("tasks:openInWork", (_e, taskId: string): CanonicalTaskWorkTarget | null => {
    if (typeof taskId !== "string" || !taskId.trim()) return null;
    const task = getCanonicalTask(taskId);
    // A projectless One Task stays in One. Native Work tasks retain their
    // canonical origin even when the owner has not assigned a project.
    if (!task?.originChatId) return null;
    const chat = getChat(task.originChatId);
    // 대화가 지워졌으면 목적지가 없다. null 을 돌려 렌더러가 조용히 죽은 링크로
    // 보내지 않게 한다 — 없는 곳으로 이동시키는 것보다 못 여는 게 정직하다.
    if (!chat || chat.projectId !== task.projectId) return null;
    if (task.projectId ? !getProject(task.projectId)
      : task.originSurface !== "work" || chat.originSurface !== "work") return null;
    return { taskId: task.id, chatId: chat.id, title: chat.title ?? task.title ?? "" };
  });
  registerAppControlDomainIpc(ipcMain, "tasks:findForChat", (chatId: string) => findCanonicalTaskForChat(chatId));
  registerAppControlDomainIpc(ipcMain, "tasks:forChat", (chatId: string) => getCanonicalTaskForChat(chatId));
  registerAppControlDomainIpc(ipcMain, "tasks:acceptResult", async (input: CanonicalTaskResultAcceptance) => {
    if (
      !input ||
      typeof input !== "object" ||
      typeof input.taskId !== "string" ||
      !Number.isSafeInteger(input.expectedVersion) ||
      typeof input.expectedRunId !== "string"
    ) {
      throw new TypeError("Invalid Task result acceptance request");
    }
    // Async pre-pass: warm the completion-claim judgments the synchronous
    // Value Closure trust validator peeks. Miss = deterministic regex verdict.
    await prejudgeCompletionClaims(ACCEPTED_RESULT_CLOSURE_FACT_STATEMENTS, { timeoutMs: 6_000 }).catch(() => undefined);
    const task = getCanonicalTask(input.taskId);
    // The exact run the owner is accepting, not the room's newest run (a later host turn is not a newer request).
    const receipt = task?.originChatId ? invocationService.receipt(input.expectedRunId) : null;
    if (task?.originChatId && getSessionCookieHeader()) {
      await completeDesktopTaskWorkforceGoal({
        taskId: task.id,
        projectDir: getChatWorkingFolder(task.originChatId) ?? process.cwd(),
      });
    }
    const accepted = acceptCanonicalTaskResult(input, receipt);
    // The canonical Task acceptance above is the authoritative user action.
    // Value Closure and its downstream projections are derived records: an
    // older Task whose title once changed its timestamp may not have an exact
    // result-ready event for that metadata version. Never reject the already
    // committed acceptance and leave Work stuck on "Completing…".
    let closure: ReturnType<typeof ensureAcceptedResultValueClosure> | null = null;
    try {
      closure = ensureAcceptedResultValueClosure({
        priorTaskVersion: input.expectedVersion,
        acceptedTask: accepted,
        expectedRunId: input.expectedRunId,
        receipt,
        confirmedByUser: true,
      });
    } catch {
      // Derived evidence remains absent when its exact historical binding
      // cannot be reconstructed. The canonical acceptance is still durable.
    }
    if (closure) {
      try {
        ensureVerifiedAcceptedResultValueClosure({
          priorTaskVersion: input.expectedVersion,
          acceptedTask: accepted,
          expectedRunId: input.expectedRunId,
          receipt,
          confirmedByUser: true,
        });
      } catch {
        // Host artifact verification is an optional fail-closed sibling record.
      }
      try {
        sealOneMemoryCandidateProvenance({
          sourceTaskId: accepted.id,
          sourceTaskVersion: accepted.version,
          sourceRunId: input.expectedRunId,
          sourceValueClosureId: closure.value.closure.valueClosureId,
          sourceValueClosureVersion: closure.value.version,
        });
      } catch {
        // Memory review is optional.
      }
      try {
        const hostId = loadOrCreateMobileBridgeHostIdentity(userDataDir()).hostId;
        tryProduceAcceptedResultSuggestion({
          hostId,
          taskId: accepted.id,
          expectedTaskVersion: accepted.version,
          expectedTaskUpdatedAt: accepted.updatedAt,
          expectedRunId: input.expectedRunId,
          valueClosureId: closure.value.closure.valueClosureId,
          expectedValueClosureVersion: closure.value.version,
          confirmedByUser: true,
        });
      } catch {
        // Ecosystem growth is optional.
      }
      try {
        tryCompleteOneActivationFirstValue({
          taskId: accepted.id,
          expectedTaskVersion: accepted.version,
          valueClosureId: closure.value.closure.valueClosureId,
          expectedValueClosureVersion: closure.value.version,
        });
      } catch {
        // First-use activation is optional.
      }
      try {
        ensureOneExperienceReuseReceipt({
          taskId: accepted.id,
          expectedTaskVersion: accepted.version,
          expectedTaskUpdatedAt: accepted.updatedAt,
          expectedRunId: input.expectedRunId,
          valueClosureId: closure.value.closure.valueClosureId,
          expectedValueClosureVersion: closure.value.version,
          confirmedByUser: true,
        });
      } catch {
        // Compounding evidence is optional.
      }
    }
    try {
      tryProduceOneImprovementProofForTask(accepted.id);
    } catch {
      // Improvement Proof is a derived, evidence-gated record. It must never
      // roll back the accepted result when verified comparison data is absent.
    }
    return accepted;
  });
  registerAppControlDomainIpc(ipcMain, "tasks:continueFromResult", (input: {
    taskId: string;
    expectedVersion: number;
    userPrompt: string;
  }) => {
    if (
      !input
      || typeof input !== "object"
      || Object.keys(input).length !== 3
      || typeof input.taskId !== "string"
      || !Number.isSafeInteger(input.expectedVersion)
      || typeof input.userPrompt !== "string"
    ) {
      throw new TypeError("Invalid Task result continuation request");
    }
    const projection = oneTaskProjectionRuntime.getProjection(input.taskId, {
      surface: "one",
      mode: "detailed",
    });
    if (!projection || projection.canonicalVersion !== input.expectedVersion) {
      throw new Error("Task changed before the follow-up started; review the current Task state");
    }
    return continueOneFromTaskResult({
      ...input,
      summary: projection.display.summary,
      locale: /[\u3131-\u318e\uac00-\ud7a3]/u.test(input.userPrompt)
        ? "ko"
        : currentUiLocale().toLowerCase().startsWith("ko") ? "ko" : "en",
    });
  });
  registerAppControlDomainIpc(ipcMain, "oneSearch:search", (input: unknown) => searchOneHistory(input));
  registerAppControlDomainIpc(ipcMain, "oneSearch:mutateArchive", (input: unknown) => {
    const taskId = input && typeof input === "object" && "taskId" in input
      ? String((input as { taskId?: unknown }).taskId ?? "")
      : "";
    const task = taskId ? getCanonicalTask(taskId) : null;
    if (task?.originChatId && invocationService.activeChatIds().includes(task.originChatId)) {
      throw new Error("A running Task cannot be archived or restored");
    }
    return mutateOneTaskArchive(input);
  });
  registerAppControlDomainIpc(ipcMain, "oneAttachments:prepare", (input) => prepareOneAttachments(input));
  registerAppControlDomainIpc(ipcMain, "oneAttachments:bindToTeam", (input) => bindOneAttachmentsToTeam(input));
  registerAppControlDomainIpc(ipcMain, "oneAttachments:forTeam", (proposalId) => getOneAttachmentsForTeam(String(proposalId ?? "")));
  registerAppControlDomainIpc(ipcMain, "oneAttachments:discard", (input) => discardOneAttachments(input));
  ipcMain.handle("oneArtifacts:issuePreview", (_e, input: OneArtifactBindingRequestV1) =>
    issueOneArtifactPreviewCapability(input));
  ipcMain.handle("oneArtifacts:revokePreview", (_e, input: OneArtifactPreviewRevokeV1) => ({
    revoked: revokeOneArtifactPreview(input),
  }));
  registerAppControlDomainIpc(ipcMain, "oneArtifacts:listEarlier", (input: unknown) => listEarlierOneOutputs(input));
  registerAppControlDomainIpc(ipcMain, "oneArtifacts:listMessageVideos", (input: unknown) => issueGeneratedMessageVideos(input));
  registerAppControlDomainIpc(ipcMain, "oneArtifacts:revokeMessageVideo", (input: unknown) => ({revoked:revokeGeneratedMessageVideo(input)}));
  registerAppControlDomainIpc(ipcMain, "oneProfile:get", () => getOneProfile());
  registerAppControlDomainIpc(ipcMain, "oneProfile:origin", () => getOneProfileOrigin());
  registerAppControlDomainIpc(ipcMain, "oneProfile:update", (input: OneProfileUpdateInput) => { guardOneHomeWrite(); return updateOneProfile(input); });
  /*
   * One 자신의 초상(생성·업로드 이미지). 팀원과 같은 창에서 같은 방식으로 고르므로,
   * 저장하는 길도 있어야 한다 — 없으면 그 창에서 One 만 두 탭이 사라진다.
   * 이미지는 먼저 디스크에 쓰고, 그다음 프로필이 그 자리를 가리키게 한다. 순서를 뒤집으면
   * 저장이 실패했을 때 프로필만 없는 그림을 가리킨다.
   */
  registerAppControlDomainIpc(ipcMain, "oneProfile:setAvatarImage", (input: { dataUrl: string; expectedVersion: number; oneId?: string }) => {
    guardOneHomeWrite();
    return setOneSelfAvatarImage({ dataUrl: String(input?.dataUrl ?? ""), expectedVersion: Number(input?.expectedVersion), ...(input?.oneId !== undefined ? { oneId: input.oneId } : {}) });
  });
  registerAppControlDomainIpc(ipcMain, "oneProfile:addPrinciple", (input: OneOperatingPrincipleCreateInput) =>
    { guardOneHomeWrite(); return addOneOperatingPrinciple(input); });
  registerAppControlDomainIpc(ipcMain, "oneProfile:updatePrinciple", (input: OneOperatingPrincipleUpdateInput) =>
    { guardOneHomeWrite(); return updateOneOperatingPrinciple(input); });
  registerAppControlDomainIpc(ipcMain, "oneProfile:setPrincipleEnabled", (input: OneOperatingPrincipleEnabledInput) =>
    { guardOneHomeWrite(); return setOneOperatingPrincipleEnabled(input); });
  registerAppControlDomainIpc(ipcMain, "oneProfile:deletePrinciple", (input: OneOperatingPrincipleDeleteInput) =>
    { guardOneHomeWrite(); return deleteOneOperatingPrinciple(input); });
  registerAppControlDomainIpc(ipcMain, "oneFeatureIntro:getState", () => getOneFeatureIntroState());
  registerAppControlDomainIpc(ipcMain, "oneFeatureIntro:acknowledge", (input: AcknowledgeOneFeatureIntroInput) =>
    acknowledgeOneFeatureIntro(input));
  registerAppControlDomainIpc(ipcMain, "oneFeatureIntro:defer", (input: DeferOneFeatureIntroInput) =>
    deferOneFeatureIntro(input));
  registerAppControlDomainIpc(ipcMain, "oneFront:getState", () => getOneFrontView());
  registerAppControlDomainIpc(ipcMain, "oneFront:setFront", (input: SetOneFrontInput) => setOneFront(input));
  registerAppControlDomainIpc(ipcMain, "oneFront:acknowledgeNotice", (input: AcknowledgeOneFrontNoticeInput) =>
    acknowledgeOneFrontNotice(input));
  registerAppControlDomainIpc(ipcMain, "oneActivation:getState", (input) => getOneActivationState(input));
  registerAppControlDomainIpc(ipcMain, "oneActivation:resolveConcern", (input) => resolveOneActivationConcern(input));
  registerAppControlDomainIpc(ipcMain, "oneActivation:resolveWork", (input) => resolveOneActivationWork(input));
  registerAppControlDomainIpc(ipcMain, "oneActivation:skip", (input) => skipOneActivation(input));
  registerAppControlDomainIpc(ipcMain, "oneActivation:resolveMobile", (input) => resolveOneActivationMobile(input));
  registerDesktopMemoryInspectorIpc({ipc:ipcMain,assertTrustedSender:assertTrustedSitePublishIpcSender,onOwnerChanged:onAuthSessionOwnershipChanged});
  registerWorkspaceRulesIpc({ ipc: ipcMain, assertTrustedSender: assertTrustedSitePublishIpcSender });
  registerAppControlDomainIpc(ipcMain, "oneMemory:getState", () => getOneMemoryState());
  registerAppControlDomainIpc(ipcMain, "oneMemory:getMap", () => getOneMemoryMap());
  registerAppControlDomainIpc(ipcMain, "oneMemory:listEntries", (input?: { limit?: number }) => listOneDurableMemoryEntries(input?.limit));
  // The home lock the profile writes pass (guardOneHomeWrite) also stands before forgetting a Personal line: a sealed or away home takes no change.
  registerAppControlDomainIpc(ipcMain, "oneMemory:forgetEntry", (input: { memoryId: string }) => { guardOneHomeWrite(); return forgetOneDurableMemoryEntry(input?.memoryId); });
  registerAppControlDomainIpc(ipcMain, "oneMemory:propose", (input: ProposeOneMemoryCandidateInput) =>
    proposeOneMemoryCandidate(input));
  registerAppControlDomainIpc(ipcMain, "oneMemory:save", (input: SaveOneMemoryCandidateInput) =>
    saveOneMemoryCandidate(input));
  registerAppControlDomainIpc(ipcMain, "oneMemory:editAndSave", (input: EditAndSaveOneMemoryCandidateInput) =>
    editAndSaveOneMemoryCandidate(input));
  registerAppControlDomainIpc(ipcMain, "oneMemory:useOnce", (input: UseOneMemoryCandidateOnceInput) =>
    useOneMemoryCandidateOnce(input));
  registerAppControlDomainIpc(ipcMain, "oneMemory:reject", (input: RejectOneMemoryCandidateInput) =>
    rejectOneMemoryCandidate(input));
  registerAppControlDomainIpc(ipcMain, "oneMemory:deleteCandidate", (input: DeleteOneMemoryCandidateInput) =>
    deleteOneMemoryCandidate(input));
  registerAppControlDomainIpc(ipcMain, "oneMemory:updateAsset", (input: UpdateOneMemoryAssetInput) =>
    updateOneMemoryAsset(input));
  registerAppControlDomainIpc(ipcMain, "oneMemory:setAssetEnabled", (input: SetOneMemoryAssetEnabledInput) =>
    setOneMemoryAssetEnabled(input));
  registerAppControlDomainIpc(ipcMain, "oneMemory:deleteAsset", (input: DeleteOneMemoryAssetInput) =>
    deleteOneMemoryAsset(input));
  registerAppControlDomainIpc(ipcMain, "oneSuggestions:getState", () => getOneSuggestionState());
  ipcMain.handle("oneSuggestions:acceptForReview", (_e, input: AcceptOneSuggestionForReviewInput) =>
    acceptOneSuggestionForReviewFromUser(input));
  ipcMain.handle("oneSuggestions:getReviewHandoff", (_e, input: OneSuggestionReviewHandoffInput) =>
    getOneSuggestionReviewHandoff(input));
  ipcMain.handle("oneSuggestions:getReviewSeed", (_e, input: OneSuggestionReviewHandoffInput) =>
    getOneSuggestionReviewSeed(input));
  registerAppControlDomainIpc(ipcMain, "oneSuggestions:snooze", (input: SnoozeOneSuggestionInput) =>
    snoozeOneSuggestion(input));
  registerAppControlDomainIpc(ipcMain, "oneSuggestions:dismiss", (input: DismissOneSuggestionInput) =>
    dismissOneSuggestion(input));
  registerAppControlDomainIpc(ipcMain, "oneSuggestions:neverAsk", (input: NeverAskOneSuggestionInput) =>
    neverAskOneSuggestion(input));
  registerAppControlDomainIpc(ipcMain, "oneHubDerivative:getDraft", (input: GetOneHubDerivativeDraftInput) => {
    const handoff = getOneSuggestionReviewHandoff(input);
    if (handoff.type !== "hub_derivative" || handoff.reviewKind !== "hub_derivative_draft") {
      throw new Error("This review handoff is not a Hub public derivative");
    }
    return getOneHubDerivativeDraft(input);
  });
  registerAppControlDomainIpc(
    ipcMain, "oneAutoRecovery:judge",
    async (input: { runId?: string; chatId?: string; goal?: string; attemptsSpent?: number; previousFingerprint?: string | null }) => {
      const runId = String(input?.runId ?? "");
      const chatId = String(input?.chatId ?? "");
      if (!runId || !chatId) return null;
      // Main owns the receipt. Bind the judgment to the thread the renderer is
      // displaying so a run id from another conversation cannot expose its
      // failure evidence or spend a recovery judgment.
      const readScope = () => {
        const chat = getChat(chatId);
        const observedReceipt = invocationService.receipt(runId);
        // The exact failed run stays judgeable until the owner writes again; a host turn after it does not count.
        if (!chat || !observedReceipt || observedReceipt.chatId !== chatId
          || ownerDirectionAfterInvocationRun(runId, chatId)) return null;
        // Auxiliary bookkeeping is not new task evidence. Counting its own
        // usage rows here would make every presentation invalidate itself
        // (the judgment's ledger row is accounted to this run).
        const facts = getDb().prepare(`SELECT COUNT(*) AS event_count FROM run_events
          WHERE run_id = ? AND kind NOT IN ('runtime_usage_started','runtime_usage_recorded','model_call_ledger',
            'one_controller_recovery_requested','one_controller_recovery_link')`)
          .get(runId) as { event_count: number };
        const receipt = { ...observedReceipt, eventCount: facts.event_count };
        const anchor = getDb().prepare("SELECT id,chat_id FROM run_events WHERE run_id=? AND kind='invoke_started' LIMIT 1")
          .get(runId) as { id: string; chat_id: string | null } | undefined;
        const longRun = chat.goalId ? getLongRunByGoalId(chat.goalId) : null;
        const revision = chat.goalId ? getChatGoalRevision(chat.goalId) : null;
        const control = longRun ? getDb().prepare(`SELECT MAX(seq) AS seq FROM long_run_events
          WHERE run_id = ? AND kind = 'run.user_control' AND actor_kind = 'user'`)
          .get(longRun.id) as { seq: number | null } : null;
        const rows = getDb().prepare(`SELECT payload_json FROM run_events
          WHERE run_id = ? AND chat_id = ? AND kind = 'runtime_selection' ORDER BY seq`)
          .all(runId, chatId) as Array<{ payload_json: string }>;
        const runtimeSelection = oneRecoveryRuntimeSelection(receipt, rows.map((row) => ({
          runId, chatId, kind: "runtime_selection", payload: JSON.parse(row.payload_json),
        })), chat.runtimeSelection);
        const controlScope = JSON.stringify([chat.goalId, revision?.revision, revision?.lifecycle,
          longRun?.id, longRun?.status, control?.seq, runtimeSelection, currentUiLocale()]);
        const stopped = longRun && (longRunOwnerHold(longRun.id)
          || ["completed", "cancelled", "cancelling", "failed", "pausing"].includes(longRun.status));
        return { receipt, longRun, runtimeSelection, controlScope, stopped, anchored: anchor?.chat_id === chatId };
      };
      const scope = readScope();
      if (!scope) { forgetOneRecoveryJudgment(chatId); return null; }
      if (!scope.anchored) {
        forgetOneRecoveryJudgment(chatId);
        return { retry: false, reason: "undecided", fingerprint: oneRunFailureFingerprint(scope.receipt),
          diagnosis: "", decidedBy: "unavailable" };
      }
      if (scope.stopped) {
        forgetOneRecoveryJudgment(chatId);
        return { retry: false, reason: "settled", fingerprint: oneRunFailureFingerprint(scope.receipt),
          diagnosis: "", decidedBy: "form" };
      }
      const capturedRecoveryScope = desktopOneRecoveryScope(runId, chatId);
      if (!capturedRecoveryScope) return null;
      const recoveryContext = desktopOneRecoveryContext(runId, chatId);
      const pending = pendingDesktopOneRecovery(runId, chatId, capturedRecoveryScope);
      if (pending) return { retry: true, attempt: pending.ordinal, originalRunId: pending.originalRunId,
        nextRecoveryRunId: pending.nextRunId, fingerprint: oneRunFailureFingerprint(scope.receipt),
        diagnosis: pending.advice.diagnosis, decidedBy: pending.advice.decidedBy };
      // The saved chain is full (a backstop far above the per-situation budget): a fixed line, no model call, no reservation to refuse.
      if (recoveryContext.attemptsSpent >= DESKTOP_RECOVERY_CHAIN_LIMIT) {
        return { retry: false as const, reason: "will-not-succeed" as const, fingerprint: oneRunFailureFingerprint(scope.receipt),
          diagnosis: oneRecoveryChainFullDiagnosis(currentUiLocale()), decidedBy: "form" as const };
      }
      const result = await withInvocationAccounting({ runId, chatId,
        readOwner: () => scope.longRun
          ? { goalId: scope.longRun.goalId, attemptId: null } : null }, () => judgeOneAutoRecovery({
        receipt: scope.receipt,
        runtimeSelection: scope.runtimeSelection,
        controlScope: scope.controlScope,
        locale: currentUiLocale(),
        goal: typeof input?.goal === "string" ? input.goal.slice(0, 4_000) : "",
        // Same rule as Main's admission (reserveDesktopOneRecovery): the spent count is that of this failure fingerprint.
        // The saved chain is the authority; the view's own count (its attempt ordinal) would carry an older problem's attempts over.
        attemptsSpent: desktopOneRecoveryAttemptsForFingerprint(recoveryContext.originalRunId, oneRunFailureFingerprint(scope.receipt)),
        previousFingerprint: typeof input?.previousFingerprint === "string" ? input.previousFingerprint : null,
      }));
      // A result is advice for the captured authority, never a grant that can
      // survive a newer run, owner pause/resume, or Goal/runtime change.
      const current = readScope();
      if (!current || !current.anchored || current.stopped || current.controlScope !== scope.controlScope
        || current.receipt.status !== scope.receipt.status
        || current.receipt.eventCount !== scope.receipt.eventCount
        || current.receipt.errorCode !== scope.receipt.errorCode
        || current.receipt.errorMessage !== scope.receipt.errorMessage
        || current.receipt.hostStopCause !== scope.receipt.hostStopCause
        || current.receipt.executionPermission !== scope.receipt.executionPermission
        || current.receipt.interruptionCause !== scope.receipt.interruptionCause) return null;
      const advice = { retry: result.decision.retry, ...(result.decision.retry ? { attempt: result.decision.attempt } : { reason: result.decision.reason }),
        fingerprint: result.fingerprint, diagnosis: result.diagnosis, decidedBy: result.decidedBy };
      const reserved = result.decision.retry ? reserveDesktopOneRecovery(runId, chatId, capturedRecoveryScope, advice) : null;
      if (result.decision.retry && !reserved) return { ...advice, retry: false, reason: "undecided", attempt: undefined };
      return {
        ...(result.decision.retry
          ? { retry: true as const, attempt: reserved!.ordinal, originalRunId: reserved!.originalRunId, nextRecoveryRunId: reserved!.nextRunId }
          : { retry: false as const, reason: result.decision.reason }),
        fingerprint: result.fingerprint,
        diagnosis: result.diagnosis,
        decidedBy: result.decidedBy,
      };
    },
  );
  registerAppControlDomainIpc(
    ipcMain, "oneAutoRecovery:verify",
    async (input: {
      originalRunId?: string;
      recoveryRunId?: string;
      chatId?: string;
      goal?: string;
      attemptsSpent?: number;
    }) => {
      const { verifyOneRecoveryOutcome } = await import("./one/recovery-verification");
      const recoveryRunId = String(input?.recoveryRunId ?? ""), chatId = String(input?.chatId ?? "");
      const savedOriginalRunId = desktopOneRecoveryOriginalRunId(recoveryRunId, chatId);
      if (!savedOriginalRunId) return null;
      const capturedScope = desktopOneRecoveryScope(recoveryRunId, chatId);
      if (!capturedScope) return null;
      const context = desktopOneRecoveryContext(recoveryRunId, chatId);
      if (input?.originalRunId && context.originalRunId !== input.originalRunId) return null;
      const pending = pendingDesktopOneRecovery(recoveryRunId, chatId, capturedScope);
      if (pending) return { ...pending.advice, originalRunId: pending.originalRunId, recoveryRunId,
        attempt: pending.ordinal, nextRecoveryRunId: pending.nextRunId };
      const result = await verifyOneRecoveryOutcome({
        originalRunId: context.originalRunId,
        recoveryRunId,
        chatId,
        goal: typeof input?.goal === "string" ? input.goal : "",
        // The saved chain is the authority, counted as the judge and the admission count it: the budget of this situation (a runtime signal or
        // a new app version starts it over). The view's own number is an ordinal and would carry an older situation's attempts over.
        attemptsSpent: desktopOneRecoveryAttemptsForFingerprint(context.originalRunId, null),
      });
      if (!result || desktopOneRecoveryScope(recoveryRunId, chatId) !== capturedScope) return null;
      if (!result.retry) return result;
      const reserved = reserveDesktopOneRecovery(recoveryRunId, chatId, capturedScope, result);
      return reserved ? { ...result, attempt: reserved.ordinal, nextRecoveryRunId: reserved.nextRunId }
        : { ...result, retry: false, reason: "undecided", attempt: undefined };
    },
  );
  registerAppControlDomainIpc(ipcMain, "oneValueClosure:getState", () => getOneValueClosureState());
  registerAppControlDomainIpc(ipcMain, "oneValueClosure:latestForTask", (taskId: string) =>
    getLatestOneValueClosure(taskId));
  registerAppControlDomainIpc(ipcMain, "oneValueClosure:setReflection", (input: SetOneValueClosureReflectionInput) =>
    setOneValueClosureReflection(input));
  registerAppControlDomainIpc(ipcMain, "oneWeeklyReflection:get", () => {
    // Async pre-pass: warm completion-claim judgments for the stored closure
    // statements the synchronous reflection builder peeks (miss = regex fallback).
    // 폴 경로(5초 틱)에서 LLM 판정을 기다리면 핸들러가 최대 4초 막힌다 — 웜업은
    // 백그라운드로 흘리고 스냅샷은 즉시 반환한다(판정은 다음 폴부터 반영, 문장별
    // 메모이즈라 중복 추론 없음).
    const statements = getOneValueClosureState().closures
      .flatMap((record) => record.closure.valueItems
        .filter((item): item is Extract<typeof item, { kind: "fact" }> => item.kind === "fact")
        .map((item) => item.statement))
      .slice(0, 24);
    void prejudgeCompletionClaims(statements, { timeoutMs: 4_000 }).catch(() => undefined);
    return getOneWeeklyReflectionSnapshot();
  });
  registerAppControlDomainIpc(ipcMain, "oneWeeklyReflection:resolve", (input: ResolveOneWeeklyReflectionInputV1) =>
    resolveOneWeeklyReflection(input));
  registerAppControlDomainIpc(ipcMain, "oneExperienceReuse:getState", () => getOneExperienceReuseState());
  registerAppControlDomainIpc(ipcMain, "oneExperienceReuse:latestForTask", (taskId: string) =>
    getLatestOneExperienceReuseReceipt(taskId));
  registerAppControlDomainIpc(ipcMain, "oneImprovementProof:getState", () => {
    reconcileOneImprovementProofs();
    const { evidence: _mainOnlyEvidence, ...readState } = getOneImprovementProofState();
    return readState;
  });
  registerAppControlDomainIpc(ipcMain, "oneImprovementProof:list", (input: unknown) => {
    reconcileOneImprovementProofs();
    return listOneImprovementProofs(oneImprovementProofListTaskId(input));
  });
  registerAppControlDomainIpc(ipcMain, "oneImprovementProof:latestForTask", (taskId: unknown) => {
    const exactTaskId = strictOneImprovementProofTaskId(taskId, "Improvement Proof taskId");
    tryProduceOneImprovementProofForTask(exactTaskId);
    const task = getCanonicalTask(exactTaskId);
    const latest = getLatestOneImprovementProof(exactTaskId);
    return task && latest?.currentTaskVersion === task.version ? latest : null;
  });
  // 브리핑 탐지는 프로젝트별 lstat·자동화별 이력 조회를 동반하는 비싼 스윕이다.
  // 5초 폴링이 그대로 때리지 않게 10초 캐시를 두고, 사용자 행동(openTask)은
  // 즉시 무효화한다. 탐지 지연 10초는 프로액티브 브리핑 표면에서 체감 불가.
  let oneBriefingSnapshotCache: { at: number; snapshot: ReturnType<typeof getOneBriefingSnapshot> } | null = null;
  registerAppControlDomainIpc(ipcMain, "oneBriefing:get", () => {
    if (oneBriefingSnapshotCache && Date.now() - oneBriefingSnapshotCache.at < 10_000) {
      return oneBriefingSnapshotCache.snapshot;
    }
    const snapshot = getOneBriefingSnapshot();
    oneBriefingSnapshotCache = { at: Date.now(), snapshot };
    return snapshot;
  });
  ipcMain.handle("oneBriefing:openTask", (_e, input: OpenOneBriefingTaskInput) => {
    oneBriefingSnapshotCache = null;
    return resolveOneBriefingTaskNavigation(input);
  });
  registerAppControlDomainIpc(ipcMain, "oneRequestIntent:resolve", async (prompt: unknown, selection: unknown) => {
    if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 4_000) {
      throw new TypeError("Invalid One request-intent prompt");
    }
    const runtimeSelection = selection === undefined ? undefined
      : normalizeRuntimeSelectionInput(selection, { roles: ["orchestrator"], allowInherit: false });
    const resolved = await resolveOneRequestIntent(prompt, { timeoutMs: 4_000, runtimeSelection });
    return { intent: resolved.intent, source: resolved.source };
  });
  registerAppControlDomainIpc(ipcMain, "oneTeamPreflight:prepare", async (input: PrepareOneTeamPreflightInput) => {
    try {
      return await prepareOneTeamPreflight(input);
    } catch (error) {
      if (error instanceof OneTeamPreflightError) {
        // Content-free machine trace: the renderer only sees the code, and a
        // refusal that never reaches main.log cannot be diagnosed.
        console.warn("[one-team-preflight] refused", JSON.stringify({
          code: error.code,
          chatId: typeof input?.chatId === "string" ? input.chatId : null,
          hasExpectedTask: typeof input?.expectedTaskId === "string",
          pinnedRuntimeKind: typeof input?.runtimeSelection?.kind === "string" ? input.runtimeSelection.kind : null,
        }));
        return { kind: "preflight_error" as const, code: error.code };
      }
      throw error;
    }
  });
  registerAppControlDomainIpc(ipcMain, "oneTeamPreflight:getForChat", (chatId: string) =>
    getOneTeamPreflightForChat(chatId));
  registerAppControlDomainIpc(ipcMain, "oneTeamPreflight:autoResolve", (input: AutoResolveOneTeamPreflightInput) =>
    autoResolveOneTeamPreflight(input));
  registerAppControlDomainIpc(ipcMain, "oneTeamPreflight:resolve", (input: ResolveOneTeamPreflightInput) =>
    resolveOneTeamPreflight(input));
  registerAppControlDomainIpc(ipcMain, "oneTeamPreflight:acknowledge", (input) =>
    acknowledgeOneTeamPreflight(input));
  registerAppControlDomainIpc(ipcMain, "oneTeamPreflight:failStart", (ref: OneTeamPreflightRef) =>
    failOneTeamPreflightStart(ref));
  registerAppControlDomainIpc(ipcMain, "oneBriefing:prepareAction", (input: PrepareOneBriefingActionInput) =>
    prepareOneBriefingActionPacket(input));
  registerAppControlDomainIpc(ipcMain, "oneBriefing:getAction", (input: PrepareOneBriefingActionInput) =>
    getOneBriefingActionPacketForCandidate(input));
  ipcMain.handle("oneBriefing:startAction", (_e, input: StartOneBriefingActionInput) => {
    assertTrustedSitePublishIpcSender(_e);
    try {
      const reservation = reserveOneBriefingActionExecution(input);
      if (reservation.kind === "already_started") {
        return {
          ok: true,
          packet: reservation.packet,
          runId: reservation.packet.run?.runId ?? null,
          errorCategory: null,
        };
      }
      try {
        const started = invocationService.start({
          runId: reservation.ref.reservedRunId,
          chatId: reservation.chatId,
          // InvocationService replaces both this placeholder and every mutable
          // execution field from the Main-only packet capability.
          userPrompt: "Briefing review",
          taskIntent: "task",
          oneMode: true,
          oneBriefingActionRef: reservation.ref,
          locale: currentUiLocale(),
          permissions: "read",
          sessionRouting: false,
          hubMode: "local-only",
          borrowAgents: [],
        }, undefined, undefined, undefined, undefined,
          admitMainInvocation(reservation.chatId, reservation.ref.reservedRunId));
        const packet = getOneBriefingActionPacket(reservation.packet.packetId);
        if (!packet || packet.status !== "started" || packet.run?.runId !== started.runId) {
          const recovered = failOneBriefingActionStart(reservation.ref, "recovery_required");
          return { ok: false, packet: recovered, runId: null, errorCategory: "recovery_required" };
        }
        return { ok: true, packet, runId: started.runId, errorCategory: null };
      } catch {
        const category = hasInvocationRunReceipt(reservation.ref.reservedRunId)
          ? "recovery_required" as const
          : "start_rejected" as const;
        const packet = failOneBriefingActionStart(reservation.ref, category);
        return { ok: false, packet, runId: null, errorCategory: category };
      }
    } catch (error) {
      if (!(error instanceof OneBriefingActionError)) throw error;
      const packet = getOneBriefingActionPacket(input?.packetId ?? "invalid");
      if (!packet) throw error;
      return { ok: false, packet, runId: null, errorCategory: error.category };
    }
  });
  registerAppControlDomainIpc(ipcMain, "oneBriefing:setPreferences", (input: {
    cadence?: OneBriefingPreferences["cadence"];
    channels?: OneBriefingChannel[];
    quietHours?: OneBriefingPreferences["quietHours"];
  }) => setOneBriefingPreferences(input ?? {}));
  registerAppControlDomainIpc(ipcMain, "oneBriefing:feedback", (input: {
    candidateId: string;
    expectedDetectedAt: string;
    feedback: OneBriefingFeedback;
  }) => {
    if (!input || typeof input !== "object") throw new TypeError("Invalid One Briefing feedback request");
    return recordOneBriefingFeedback(input);
  });
  // 사이드바 "고용 중" 로스터 — 리스 캐시 + 기억 둥지(~/.agentlas/networking) 스캔.

  // ── automations (SQLite + scheduler) ───────────────────
  // 이벤트 트리거(fs/chain)를 가진 자동화가 바뀌면 트리거 매니저를 재동기화한다(리스너 갱신).
  const resyncTriggers = async (): Promise<void> => {
    try {
      const { syncTriggers } = await import("./triggers/manager");
      syncTriggers();
    } catch {
      /* 매니저 미기동(헤드리스 등)이면 무시 */
    }
  };
  // A model saves a graph through one_graph_save, which checks the work comes back and is not a tool or a copy (policy.ts refuses
  // createFromBlueprint/updateGraph for the same reason); automations.create/update must not be the way around it. A model-made
  // automation is the agent's, as the ## Automation block path records it, not the owner's (audit).
  const GRAPH_THROUGH_ONE_GRAPH_SAVE = "save a graph through one_graph_save, which checks that the work comes back and is not a tool or a copy; send automations.create/update without graph";
  // goalId is the owner's link between an automation and a Goal; an agent cannot set it, so retrying with it changes nothing.
  const GOAL_ASSOCIATION_OWNER_ONLY = "goalId is the host's own link between an automation and a Goal and cannot be set from here; send the call without goalId. To follow a Goal, use workspaceMode follow_goal with workspaceGoalId (a Goal this automation is already tied to); if it is refused, tell the owner which link is missing.";
  registerAppControlDomainIpc(ipcMain, "automations:list", () => listAutomations().map(automationWorkspaceView));
  registerAppControlDomainIpc(
    ipcMain, "automations:create",
    async (input: AutomationCreateInput) => {
      if (Object.hasOwn(input, "goalId")) throw new AutomationWorkspaceError("automation_workspace_goal_association_untrusted", GOAL_ASSOCIATION_OWNER_ONLY);
      const byModel = appControlInvocationPermission() !== null;
      if (byModel && Object.hasOwn(input, "graph")) throw new AutomationWorkspaceError("automation_graph_through_one_graph_save", GRAPH_THROUGH_ONE_GRAPH_SAVE);
      // The connected model decides the tool mode at creation; warm it before the
      // synchronous store write peeks the verdict (see prejudgeAutomationComputerUse).
      await prejudgeAutomationComputerUse(
        { toolMode: input.toolMode, name: input.name, promptTemplate: input.promptTemplate, targetLabel: input.targetType },
        { timeoutMs: 6_000 },
      );
      const { workspaceMode, ...storedInput } = input;
      // The target and the conversation a model names must exist (automation-target-check.ts); a call from a conversation had them filled by the host.
      if (byModel) {
        const { automationOriginChatProblem, automationTargetProblem } = await import("./automation-target-check");
        const problem = automationTargetProblem(storedInput.targetType, storedInput.targetId)
          ?? (storedInput.targetType === undefined || storedInput.targetId === undefined ? { code: "automation_target_required", detail: "targetType and targetId are needed when the call does not come from a conversation." } : null)
          ?? automationOriginChatProblem((storedInput.monitor ?? (storedInput.trigger as { monitor?: { originChatId?: unknown } } | null | undefined)?.monitor)?.originChatId);
        if (problem) throw new AutomationWorkspaceError(problem.code, problem.detail);
      }
      const { targetType: createTargetType, targetId: createTargetId } = storedInput;
      if (createTargetType === undefined || createTargetId === undefined) throw new AutomationWorkspaceError("automation_target_required", "targetType and targetId are needed.");
      // The schedule a model sends is read here, once: a `scheduleSpec` object is the schedule (the store reads `scheduleJson`, and a spec left beside a sentence was dropped: prod test "(금) 오후 3시 1회"
      // with `scheduleSpec: null` was stored as a 24-hour job, due the next morning), and a time-driven automation whose schedule cannot be read is refused with its reason instead of falling back to 24 hours.
      if (byModel && (storedInput.triggerType ?? "schedule") === "schedule") {
        const spec = (storedInput as { scheduleSpec?: unknown }).scheduleSpec;
        const zone = storedInput.timezone || defaultTz();
        // A scheduleSpec object is read once, by the names a model uses for its parts (store/schedule.ts readModelScheduleSpec), and an object that still
        // is not a usable time is refused: a spec with a kind but no future time used to be stored as a job that never runs.
        const problem = modelScheduleSpecProblem(spec);
        if (problem) throw new AutomationWorkspaceError("automation_schedule_unreadable", problem);
        const read = spec && typeof spec === "object" ? readModelScheduleSpec(spec, zone) : null;
        const json = spec && typeof spec === "object" ? (read ? JSON.stringify(read) : null) : (storedInput as { scheduleJson?: string | null }).scheduleJson ?? null;
        if (!(spec && typeof spec === "object" ? read : specFromStored(json && json.trim() ? json : storedInput.scheduleHuman, zone))) {
          throw new AutomationWorkspaceError("automation_schedule_unreadable", "the schedule cannot be read as a time: send scheduleSpec as {kind:\"once\",atIso:\"<ISO time with an offset such as +09:00, in the future>\"}, {kind:\"cron\",expr,tz} or {kind:\"interval\",everyMs,anchor}, or a legacy token such as daily-09:00; a sentence is not a schedule");
        }
        if (read) {
          (storedInput as { scheduleJson?: string | null }).scheduleJson = JSON.stringify(read);
          // The schedule column is NOT NULL: a model that sends only scheduleSpec got a raw "SQLITE_CONSTRAINT_NOTNULL: automations.schedule" back (prod "3시간 뒤"). The words are the spec's own description.
          // They are the spec's own description even when the model wrote words: the words on the card, the list and the phone are what the scheduler will do, never a promise beside it ("격주" over a weekly cron).
          {
            const { describeSchedule } = await import("./store/schedule");
            let words = "";
            try { words = describeSchedule(read, currentUiLocale() === "ko" ? "ko" : "en"); } catch { words = ""; }
            (storedInput as { scheduleHuman?: string }).scheduleHuman = words || JSON.stringify(read);
          }
        }
      }
      const created = withOwnerAutomationWorkspaceIntent(workspaceMode, null,
        () => createAutomation({ ...storedInput, targetType: createTargetType, targetId: createTargetId, createdBy: byModel ? "agent" : "user" }));
      await resyncTriggers();
      return byModel ? withScheduleReceipt(automationWorkspaceView(created)) : automationWorkspaceView(created);
    },
  );
  registerAppControlDomainIpc(ipcMain, "automations:toggle", async (id: string, enabled: boolean) => {
    // ★켜기 게이트. 저장은 언제나 허용하되, **연결이 빠진 채로는 켜지 않는다.**
    // 업계 합의(create-then-gate): Zapier "you will not be able to turn it on",
    // n8n "Please resolve outstanding issues before you activate it",
    // Power Automate `ConnectionAuthorizationFailed`.
    // 이 검사가 없으면 사용자는 아무것도 모른 채 켜고 새벽에 조용히 죽는다(실사용 실측).
    if (enabled) {
      const automation = getAutomation(id);
      if (automation?.graph) {
        const { reportGraphConnections } = require("./workflow/tool-inventory") as typeof import("./workflow/tool-inventory");
        const report = await reportGraphConnections(
          automation.graph,
          currentUiLocale() === "en" ? "en" : "ko",
        );
        if (!report.activation.canActivate) {
          const error = new Error(report.activation.reason) as Error & {
            code?: string; nextAction?: string;
          };
          error.code = "AUTOMATION_NOT_CONNECTED";
          error.nextAction = report.activation.nextAction;
          throw error;
        }
      }
    }
    const next = toggleAutomation(id, enabled);
    await resyncTriggers();
    return next;
  });
  registerAppControlDomainIpc(ipcMain, "automations:update", async (id: string, patch: AutomationUpdatePatch) => {
    if (Object.hasOwn(patch, "goalId")) throw new AutomationWorkspaceError("automation_workspace_goal_association_untrusted", GOAL_ASSOCIATION_OWNER_ONLY);
    if (appControlInvocationPermission() !== null && Object.hasOwn(patch, "graph")) throw new AutomationWorkspaceError("automation_graph_through_one_graph_save", GRAPH_THROUGH_ONE_GRAPH_SAVE);
    await prejudgeAutomationComputerUse(
      { toolMode: patch.toolMode, name: patch.name, promptTemplate: patch.promptTemplate, targetLabel: patch.targetType },
      { timeoutMs: 6_000 },
    );
    if (appControlInvocationPermission() !== null && (patch.targetType !== undefined || patch.targetId !== undefined)) {
      const { automationTargetProblem } = await import("./automation-target-check");
      const current = getAutomation(id);
      const problem = automationTargetProblem(patch.targetType ?? current?.targetType, patch.targetId ?? current?.targetId);
      if (problem) throw new AutomationWorkspaceError(problem.code, problem.detail);
    }
    const before = getAutomation(id);
    const { workspaceMode, workspaceGoalId, ...storedPatch } = patch;
    // A model changes a schedule with `scheduleSpec` (and words) in the patch. updateAutomation reads only `scheduleJson`, so the new time was dropped and
    // the next run stayed where it was while the words said otherwise (prod test "오후 4시로 바꿔줘": "update done", next run still 14:00).
    // Read it here the way the create entrance does (readModelScheduleSpec), store the normalised JSON, and refuse what cannot be read as a time.
    if (appControlInvocationPermission() !== null) {
      const raw = storedPatch as { scheduleSpec?: unknown; scheduleJson?: string | null; scheduleHuman?: string; timezone?: string | null };
      const zone = (typeof raw.timezone === "string" && raw.timezone) || before?.timezone || defaultTz();
      const unreadable = () => new AutomationWorkspaceError("automation_schedule_unreadable", "the schedule cannot be read as a time: send scheduleSpec as {kind:\"once\",atIso:\"<ISO time with an offset such as +09:00, in the future>\"}, {kind:\"cron\",expr,tz} or {kind:\"interval\",everyMs,anchor}, or a legacy token such as daily-09:00; a sentence is not a schedule");
      if (raw.scheduleSpec !== undefined) {
        const problem = modelScheduleSpecProblem(raw.scheduleSpec);
        if (problem) throw new AutomationWorkspaceError("automation_schedule_unreadable", problem);
        const read = raw.scheduleSpec && typeof raw.scheduleSpec === "object" ? readModelScheduleSpec(raw.scheduleSpec, zone) : null;
        if (!read) throw unreadable();
        raw.scheduleJson = JSON.stringify(read);
        {
          const { describeSchedule } = await import("./store/schedule");
          let words = "";
          try { words = describeSchedule(read, currentUiLocale() === "ko" ? "ko" : "en"); } catch { words = ""; }
          raw.scheduleHuman = words || JSON.stringify(read);
        }
        delete raw.scheduleSpec;
      } else if (typeof raw.scheduleHuman === "string" && raw.scheduleJson === undefined) {
        // New words alone: they must be a time the scheduler reads (a legacy token), and the stored spec of the OLD time must not outlive them.
        if (!specFromStored(raw.scheduleHuman, zone)) throw unreadable();
        raw.scheduleJson = null;
      }
      // A `scheduleJson` string the model wrote itself is read the same way: the store used to take any text and, when it was no spec, fall back to "24 hours from now"
      // ({"preset":"daily","time":"22:45"} was stored, the next run was tomorrow at the edit's time, and the answer said "tonight 22:45").
      if (typeof raw.scheduleJson === "string" && raw.scheduleJson.trim() && !specFromStored(raw.scheduleJson, zone)) throw unreadable();
    }
    const next = withOwnerAutomationWorkspaceIntent(workspaceMode, before,
      () => updateAutomation(id, storedPatch), workspaceGoalId);
    // 사용자가 핀을 실제로 바꾼 경우만 "사용자의 선택"으로 적는다 — 그 뒤로는 복사본 추종을 멈춘다.
    noteOwnerAutomationPinEdit(id, before?.runtimeSelection ?? null, patch, "desktop_editor");
    await resyncTriggers();
    return appControlInvocationPermission() !== null ? withScheduleReceipt(automationWorkspaceView(next)) : automationWorkspaceView(next);
  });
  registerAppControlDomainIpc(ipcMain, "automations:remove", async (id: string) => {
    const { removeAutomationSafely } = await import("./automation-removal");
    removeAutomationSafely(id);
    await resyncTriggers();
  });
  registerAppControlDomainIpc(ipcMain, "automations:get", (id: string) => {
    const a = getAutomation(id);
    return a ? automationWorkspaceView(a) : null;
  });
  registerAppControlDomainIpc(ipcMain, "automations:listRuns", (id: string, limit?: number) => listRunHistory(id, limit ?? 50));
  registerAppControlDomainIpc(ipcMain, "automations:runCounts", (id: string, since?: string | null, until?: string | null) => countRunHistory(id, since, until));
  // ★실패의 물증 — 실행 창(ranAt±10분)에 cua-driver가 저장한 화면 캡처를 그 실행의
  // 증거로 돌려준다. 실측: 모델이 "글자수 초과"를 지어내는 동안 진짜
  // 원인(중복 차단으로 비활성화된 Reply 버튼)은 이미 캡처에 찍혀 있었다 — 디스크에만
  // 있고 화면엔 없었을 뿐이다. 지어낸 사유 대신 이 파일을 보여준다.
  ipcMain.handle("automations:runCaptures", (_e, ranAtIso: string, limit?: number) => {
    try {
      const dir = path.join(os.homedir(), ".agentlas", "captures", "screen");
      if (!fs.existsSync(dir)) return [];
      const anchor = Date.parse(String(ranAtIso || ""));
      if (!Number.isFinite(anchor)) return [];
      const windowMs = 10 * 60 * 1000;
      return fs.readdirSync(dir)
        .filter((name) => name.startsWith("screen-") && name.endsWith(".png"))
        .map((name) => {
          const stamp = name.slice(7, 31).replace(/-(\d{2})-(\d{2})-(\d{3})Z$/, ":$1:$2.$3Z");
          const at = Date.parse(stamp);
          return { name, at, path: path.join(dir, name) };
        })
        .filter((row) => Number.isFinite(row.at) && Math.abs(row.at - anchor) <= windowMs)
        .sort((a, b) => a.at - b.at)
        .slice(0, Math.max(1, Math.min(limit ?? 3, 6)))
        // dev 렌더러는 http 오리진이라 file:// 이미지가 막힌다 — dataURL로 전달한다.
        // 호출은 카드 확장 시 1회뿐이고 상한 6장이라 페이로드는 유한하다.
        .map((row) => ({
          name: row.name,
          at: new Date(row.at).toISOString(),
          dataUrl: `data:image/png;base64,${fs.readFileSync(row.path).toString("base64")}`,
        }));
    } catch {
      return [];
    }
  });
  // 확인필요 카드 닫기 — 기록은 남기고 "지금 조치하라"는 요구만 끈다.
  registerAppControlDomainIpc(ipcMain, "automations:acknowledgeRun", (id: string, runId: string) =>
    acknowledgeAutomationRun(id, runId));
  // 실행 id 없이 "지금까지의 확인 요구"를 전부 닫는다 — 어떤 카드든 끝낼 수 있는 행동.
  registerAppControlDomainIpc(ipcMain, "automations:acknowledgeAttention", (id: string) => {
    const { acknowledgeAutomationAttention } = require("./store/automations") as
      typeof import("./store/automations");
    return acknowledgeAutomationAttention(id);
  });
  registerAppControlDomainIpc(ipcMain, "automations:listTriggerAttention", (automationId: string) =>
    listTriggerEventAttention(automationId),
  );
  registerAppControlDomainIpc(
    ipcMain, "automations:reconcileTriggerEvent",
    (input: AutomationTriggerEventReconcileInput) => {
      reconcileParkedTriggerEvent(input);
      return {
        eventId: input.eventId,
        automationId: input.automationId,
        resolution: input.resolution,
        status: input.resolution === "completed" ? "delivered" as const : "pending" as const,
      };
    },
  );
  registerAppControlDomainIpc(ipcMain, "automations:terminalCloseCandidate", (automationId: string) =>
    getAutomationGraphTerminalCloseCandidate(automationId),
  );
  registerAppControlDomainIpc(ipcMain, "automations:terminalClose", (input: AutomationGraphTerminalCloseInput) =>
    terminalCloseAutomationGraph(input),
  );
  registerAppControlDomainIpc(ipcMain, "automations:getGraphReconciliation", (automationId: string) =>
    getAutomationGraphReconciliation(automationId),
  );
  ipcMain.handle(
    "automations:reconcileGraph",
    async (_e, input: AutomationGraphReconcileInput) => {
      assertTrustedSitePublishIpcSender(_e);
      const result = reconcileAutomationGraph(input);
      if (result.resumeRequired && result.eventStatus === "pending") {
        const { wakeTriggerOutbox } = await import("./triggers/outbox");
        wakeTriggerOutbox();
      } else if (result.resumeRequired && result.eventStatus === null) {
        const { runAutomationNow } = await import("./automation-scheduler");
        void runAutomationNow(
          result.automationId,
          result.simulation ? { dryRun: true } : undefined,
          admitMainAutomation(result.automationId),
        ).catch((error) => {
          console.error(`[automation] reconciled graph resume failed (${result.automationId}):`, error);
        });
      }
      return result;
    },
  );
  registerAppControlDomainIpc(ipcMain, "automations:updateGraph", (id: string, graph: WorkflowGraph | null) => {
    const saved = updateAutomationGraph(id, graph);
    /* ★고친 그래프가 바깥으로 나가게 됐으면 권한도 따라 올라간다.
       내리지는 않는다 — 넓혀 둔 것은 사람이 그렇게 정했을 수 있고, 좁히는 쪽이
       "어제까지 되던 게 오늘 안 됨"을 만든다. 올리는 쪽만 자동이다. */
    if (graph && requiredExecutionPermission(graph) === "write") {
      const current = getAutomation(id);
      if (current && current.executionPermission !== "write") {
        return updateAutomation(id, { executionPermission: "write" });
      }
    }
    return saved;
  });

  // ★저장된 판으로 되돌리기 — 저장이 덮어쓰기뿐이라 잘못 저장하면 돌아갈 자리가 없었다.
  registerAppControlDomainIpc(ipcMain, "automations:listGraphVersions", (id: string) => listGraphVersions(id));
  registerAppControlDomainIpc(ipcMain, "automations:restoreGraphVersion", (id: string, versionId: string) => {
    try {
      const automation = restoreGraphVersion(id, versionId);
      return {
        ok: true as const,
        automationId: automation.id,
        versionId,
        automation,
      };
    } catch (error) {
      return { ok: false as const, reason: error instanceof Error ? error.message : "restore_failed" };
    }
  });

  // ── 그래프를 Hub에 올리고, Hub에서 받아 설치한다 ──────────────────────────
  //
  // ★두 방향 모두 **미바인딩**을 정직하게 말한다. 발행은 무엇을 지웠는지,
  //   설치는 무엇이 비어 있는지 돌려준다. "됐습니다"만 말하면 사람은 돈다고 믿는다.
  // 도는 실행을 사람이 멈춘다. 멈출 것이 없으면 그대로 false — 멈춘 척하지 않는다.
  registerAppControlDomainIpc(ipcMain, "automations:stopRun", (id: string) => {
    try { (require("./workflow/graph-supervision") as typeof import("./workflow/graph-supervision")).invalidateGraphSupervision(String(id || "").trim()); } catch { /* Stop remains unconditional. */ }
    const { stopAutomationRun } = require("./automation-scheduler") as typeof import("./automation-scheduler");
    return { ok: true as const, stopped: stopAutomationRun(String(id || "").trim()) };
  });

  registerAppControlDomainIpc(ipcMain, "automations:publishGraph", async (id: string, opts?: { version?: string }) => {
    const automation = getAutomation(id);
    if (!automation) throw new Error(`Automation not found: ${id}`);
    if (!automation.graph) {
      return { ok: false as const, reason: L("이 자동화에는 아직 그래프가 없습니다.", "This automation has no graph yet.") };
    }
    const { publishGraphToHub } = await import("./cloud-agents/graph-publish");
    return publishGraphToHub({
      automation,
      graph: automation.graph,
      ...(opts?.version ? { version: opts.version } : {}),
    });
  });

  registerAppControlDomainIpc(ipcMain, "automations:fetchGraphFromHub", async (slug: string) => {
    const { fetchGraphFromHub } = await import("./cloud-agents/graph-publish");
    return fetchGraphFromHub(String(slug || "").trim());
  });

  registerAppControlDomainIpc(ipcMain, "automations:installGraphFromHub", async (slug: string, opts?: { name?: string }) => {
    const { fetchGraphFromHub } = await import("./cloud-agents/graph-publish");
    const fetched = await fetchGraphFromHub(String(slug || "").trim());
    if (!fetched.ok || !fetched.package) return fetched;
    const pkg = fetched.package;
    const name = (opts?.name || pkg.manifest.name || slug).trim();
    // 같은 이름이 이미 있으면 덮어쓰지 않는다 — 남의 작업을 지우는 설치는 없다.
    if (listAutomations().some((row) => row.name === name)) {
      return { ok: false as const, reason: L(`"${name}" 이름의 자동화가 이미 있습니다.`, `An automation named "${name}" already exists.`) };
    }
    const created = createAutomation({
      name,
      scheduleHuman: pkg.manifest.trigger.schedule || L("수동 실행", "Manual run"),
      // 슬롯은 비운 채로 만든다. 받는 사람이 채우기 전에 도는 것이 가장 나쁘다.
      targetType: "agent",
      targetId: "",
      promptTemplate: "",
      graphJson: pkg.graph,
      createdBy: "user",
      // 받는 사람이 슬롯을 채우기 전에 도는 것이 가장 나쁘다 — 꺼진 채로 설치한다.
      enabled: false,
      ...(pkg.manifest.trigger.schedule ? { scheduleJson: pkg.manifest.trigger.schedule } : {}),
      // 입력 트리거는 그래프의 트리거 노드가 들고 있다(TriggerKind에 input은 없다).
      ...(pkg.manifest.trigger.kind === "cron" ? { triggerType: "schedule" as const } : {}),
    });
    return {
      ok: true as const,
      automationId: created.id,
      name,
      bindings: fetched.bindings ?? [],
      ...(fetched.packageHash ? { packageHash: fetched.packageHash } : {}),
    };
  });
  // 그래프 변경 제안 — 평가만 한다. 적용은 사용자가 diff를 보고 누른 뒤 별도 호출로만.
  // 모델 출력이 저장된 그래프에 직접 닿는 경로는 만들지 않는다(설계 D8).
  // 사용자의 한 문장 → 변경 제안. 여기서도 **적용은 하지 않는다**.
  registerAppControlDomainIpc(ipcMain, "automations:requestGraphPatch", async (id: string, request: string) => {
    const supervision = await import("./workflow/graph-supervision");
    const architect = await import("./workflow/graph-architect");
    const { MAX_SELF_CORRECTIONS } = await import("./workflow/graph-interview");
    const { callConnectedModelDetailed, awaitConnectedModelRunnerWithAbortGrace } = await import("./system-agents/judgment");
    const sentence=String(request ?? "").trim();
    if (!sentence) return {ok:false as const,code:"ARCHITECT_NO_REQUEST",reason:L("변경 요청이 비어 있습니다.","The change request is empty."),nextAction:""};
    const controller=new AbortController(), release=supervision.bindGraphProposalAbort(id,controller);
    const deadline=Date.now()+300_000;
    const timer=setTimeout(()=>controller.abort(new Error("GRAPH_PROPOSAL_TIMEOUT")),Math.max(0,deadline-Date.now()));
    try {
      const base=supervision.captureGraphProposalBase(id);
      let feedback="", lastCode="GRAPH_REPAIR_UNAVAILABLE";
      // A repair model that cannot be reached right now (pool and pin both unanswered) is asked again after a short wait, inside the
      // same 300 s budget, before the owner reads "unavailable": two more asks, 15 s and 30 s later. A cancel ends the wait.
      let unavailableAsks=0;
      const generationRounds: import("./workflow/graph-supervision").GraphGenerationEvidence["rounds"] = [];
      for (let round=0;round<=MAX_SELF_CORRECTIONS;round++) {
        supervision.assertGraphProposalBase(base);
        if (controller.signal.aborted || Date.now()>=deadline) throw new supervision.GraphSupervisionError("GRAPH_PROPOSAL_TIMEOUT");
        const detailed=await awaitConnectedModelRunnerWithAbortGrace(callConnectedModelDetailed({
          systemPrompt:architect.buildGraphArchitectPrompt(base.graph,base.goal), input:sentence.slice(0,4000)+feedback,
          outputSchema: { name: "agentlas_graph_patch_proposal_v1", schema: architect.GRAPH_PATCH_OUTPUT_SCHEMA },
          runtimeSelection: base.runtimeSelection,
          pinFallback: "pin_then_worker_pool",
          authoring: true, ledger: { role: "planner", phase: "graph-patch-proposal" }, signal:controller.signal,timeoutMs:Math.max(1,deadline-Date.now()),
        }),controller.signal);
        supervision.assertGraphProposalBase(base);
        if (Date.now()>=deadline) {
          controller.abort(new Error("GRAPH_PROPOSAL_TIMEOUT"));
          throw new supervision.GraphSupervisionError("GRAPH_PROPOSAL_TIMEOUT");
        }
        if (controller.signal.aborted) throw new supervision.GraphSupervisionError("GRAPH_PROPOSAL_CANCELLED");
        if (detailed.text===null && unavailableAsks<2 && deadline-Date.now()>90_000 && !controller.signal.aborted) {
          unavailableAsks+=1;
          await new Promise<void>((resolve)=>{ const wake=setTimeout(resolve,15_000*unavailableAsks); controller.signal.addEventListener("abort",()=>{clearTimeout(wake);resolve();},{once:true}); });
          round-=1; continue;
        }
        generationRounds.push({ round: round + 1, runtimeReceipt: detailed.runtimeReceipt, attempts: detailed.attempts ?? [] });
        if (detailed.text===null) return {ok:false as const,code:"ARCHITECT_UNAVAILABLE",reason:detailed.failure?.message ?? L("수정 모델을 사용할 수 없습니다.","The repair model is unavailable."),nextAction:""};
        const parsed=architect.parseGraphPatchProposal(detailed.text);
        if (parsed.ok) {
          try { return supervision.prepareGraphProposal(base,parsed.patch,{ successfulRound: round + 1, rounds: generationRounds }); }
          catch (error) { if (!(error instanceof supervision.GraphSupervisionError)) throw error; lastCode=error.code;
            if (["GRAPH_PROPOSAL_STALE","GRAPH_EXECUTION_UNSETTLED"].includes(lastCode)) throw error; }
        } else lastCode=parsed.code;
        feedback="\nHost structural verification rejected the previous proposal: "+JSON.stringify({code:lastCode,attempt:round+1})+". Correct the proposal against the same original graph.";
      }
      return {ok:false as const,code:lastCode,reason:L("자동 수정 범위 안에서 구조 검증을 마치지 못했습니다. 저장본은 유지했습니다.","Structural verification could not be completed within the repair budget. The saved graph is unchanged."),nextAction:""};
    } catch (error) {
      return {ok:false as const,code:error instanceof supervision.GraphSupervisionError?error.code:"GRAPH_REPAIR_UNAVAILABLE",
        reason:L("수정 요청이 현재 저장본 또는 실행 상태와 더 이상 맞지 않아 적용하지 않았습니다.","The repair could not be applied to the current saved graph or execution state."),nextAction:""};
    } finally {clearTimeout(timer);release();}
  });

  // 자연어로 **새 자동화를 만드는** 인터뷰 한 턴. 화면은 질문을 받아 사람에게 보여주고,
  // 답을 모아 다시 이 자리로 돌아온다. 그래프는 청사진에서 코드가 짓는다 —
  // 모델이 노드와 연결을 직접 쓰면, 사람이 겪은 결함(미선언 분기·고아 노드·상한 없는 반복)이
  // 그대로 재발한다.
  ipcMain.handle("automations:cancelGraphAuthoring", (event, requestId: unknown) => {
    const { cancelGraphAuthoringRequest } = require("./workflow/graph-authoring-lifecycle") as typeof import("./workflow/graph-authoring-lifecycle");
    cancelGraphAuthoringRequest(event.sender.id, requestId);
    return { ok: true as const };
  });
  ipcMain.handle("automations:interviewGraph", async (_e, state: unknown, context?: { requestId?: unknown }) => {
    const { beginGraphAuthoringRequest, GraphAuthoringError } = require("./workflow/graph-authoring-lifecycle") as typeof import("./workflow/graph-authoring-lifecycle");
    let authoring: ReturnType<typeof beginGraphAuthoringRequest> | undefined;
    try {
    authoring = beginGraphAuthoringRequest(_e.sender, context?.requestId);
    const requestOwner = authoring;
    const {
      buildInterviewPrompt, parseInterviewTurn,
    } = require("./workflow/graph-interview") as typeof import("./workflow/graph-interview");
    const { buildGraphFromBlueprint } = require("../shared/graph-blueprint") as typeof import("../shared/graph-blueprint");
    const current = state as import("./workflow/graph-interview").InterviewState;
    if (!current || typeof current !== "object" || typeof current.request !== "string") {
      return { ok: false, code: "INTERVIEW_STATE_INVALID", reason: L("만들 내용을 읽지 못했습니다.", "Could not read what to build."), nextAction: L("무엇을 자동으로 하고 싶은지 한 문장으로 말씀해 주세요.", "Say in one sentence what you want automated.") };
    }
    const {
      callConnectedModelDetailed,
      awaitConnectedModelRunnerWithAbortGrace,
    } = require("./system-agents/judgment") as typeof import("./system-agents/judgment");
    const { MAX_SELF_CORRECTIONS, interviewSelfCorrectionProblem } = require("./workflow/graph-interview") as typeof import("./workflow/graph-interview");
    // One owner answer shares a five-minute deadline across repair attempts;
    // retries never renew the request's cancellation and lifetime boundary.
    const interviewDeadline = requestOwner.deadline;

    /**
     * 한 턴 안에서 **스스로 고칠 기회**를 정해진 횟수만큼 준다.
     *
     * 예전엔 청사진이 검증에 걸리면 "조금 더 구체적으로 말씀해 주시면 다시 시도합니다"로
     * 끝났다. 그건 막다른 길이다 — 무엇이 틀렸는지 **사람은 모르고 우리는 안다**. 형식이
     * 틀린 것은 사람이 다시 말한다고 고쳐지지 않는다. 커널이 지난 실패를 다음 실행 지시에
     * 붙이는 것과 같은 규율로, 무엇이 틀렸는지 모델에게 돌려주고 다시 짓게 한다.
     *
     * 무한히 맡기지 않는 이유: 같은 자리에서 계속 막히면 모델이 못 고치는 문제이고,
     * 계속 부르면 사람은 아무 설명 없이 기다리기만 한다.
     */
    // ★부를 수 있는 자동화 목록을 실물로 실어 준다 — 없으면 모델이 id를 지어낸다.
    const knownGraphs = listAutomations()
      .filter((row) => row.graph && row.graph.nodes?.length)
      .map((row) => ({ id: row.id, name: row.name }));
    let attempt = { ...current, knownGraphs, attempts: [...(current.attempts ?? [])] };
    // A model that cannot be reached right now (pool and pin unanswered, or the call itself failed) is asked again after a short wait,
    // inside the interview's own deadline, before the owner reads "unavailable": two more asks, 15 s and 30 s later. A provider's usage
    // limit or login refusal is not asked again at once (its own time decides), and a cancel ends the wait.
    let unavailableAsks = 0;
    const askAgainLater = async (): Promise<boolean> => {
      if (unavailableAsks >= 2 || interviewDeadline - Date.now() < 90_000 || requestOwner.signal.aborted) return false;
      unavailableAsks += 1;
      await new Promise<void>((resolve) => { const wake = setTimeout(resolve, 15_000 * unavailableAsks);
        requestOwner.signal.addEventListener("abort", () => { clearTimeout(wake); resolve(); }, { once: true }); });
      requestOwner.assertCurrent();
      return true;
    };
    for (let round = 0; round <= MAX_SELF_CORRECTIONS; round += 1) {
      requestOwner.assertCurrent();
      let text: string | null = null;
      try {
        /*
         * ★답이 다 나오기 전에도 **지금까지 정해진 단계**를 화면으로 보낸다.
         *
         * 런타임은 이미 조각을 주고 있었는데(runner.ts onPartial) 판정기가 버리고 있어서,
         * 인터뷰는 완성된 청사진이 올 때까지 아무것도 못 그렸다 — 사람은 몇 십 초를
         * 빈 화면으로 기다렸다. 여기서 조각을 훑어 `"title": "..."` 이 나올 때마다
         * 그 순서대로 흘려보낸다. **완성된 JSON을 기다리지 않는다** — 부분 문자열은
         * 파싱이 안 되는 것이 정상이고, 우리가 필요한 건 "몇 번째 단계가 무엇인가"뿐이다.
         */
        const seenTitles: string[] = [];
        let partialBuf = "";
        const detailedTurn = await awaitConnectedModelRunnerWithAbortGrace(callConnectedModelDetailed({
          systemPrompt: "output: compact JSON only",
          input: buildInterviewPrompt(attempt, currentUiLocale()),
          outputSchema: { name: "agentlas_graph_interview_v1", schema: (await import("../shared/graph-authoring")).GRAPH_INTERVIEW_OUTPUT_SCHEMA },
          timeoutMs: Math.max(1, interviewDeadline - Date.now()),
          signal: requestOwner.signal,
          // 그래프를 **짓는** 호출이다 — 조회 도구와 이미 동의된 MCP 가 함께 간다.
          // (판정 호출부는 이 깃발을 켜지 않으므로 무도구 잠금이 그대로 유지된다.)
          authoring: true, ledger: { role: "planner", phase: "graph-interview" },
          onPartial: (chunk) => {
            if (requestOwner.signal.aborted || Date.now() >= interviewDeadline || _e.sender.isDestroyed()) return;
            partialBuf = newestPartialSnapshot(partialBuf, chunk, Number.MAX_SAFE_INTEGER, "tail");
            for (const m of partialBuf.matchAll(/"title"\s*:\s*"([^"\\]{1,80})"/g)) {
              const title = m[1];
              if (seenTitles.includes(title)) continue;
              seenTitles.push(title);
              try {
                _e.sender.send("automations:interview:steps", {
                  requestId: requestOwner.requestId,
                  index: seenTitles.length - 1,
                  title,
                });
              } catch { /* The request's window closed. */ }
            }
          },
        }), requestOwner.signal);
        requestOwner.assertCurrent();
        text = detailedTurn.text;
        /*
         * ★표식이 먼저다 — 240자 문구 추측(graph-interview.ts)은 표식 없는 런타임용
         * 폴백으로 강등됐다. 런타임이 이유를 말하며 거절했으면 그 문장을 그대로.
         */
        if (text === null && detailedTurn.failure) {
          if (detailedTurn.failure.kind !== "quota" && detailedTurn.failure.kind !== "auth" && await askAgainLater()) { round -= 1; continue; }
          return {
            ok: false,
            code: "INTERVIEW_MODEL_UNAVAILABLE",
            reason: L(`AI가 만들지 못했습니다 — ${detailedTurn.failure.message}`, `The AI could not build this — ${detailedTurn.failure.message}`),
            nextAction: detailedTurn.failure.kind === "quota"
              ? L("안내에 적힌 시각 이후에 다시 시도하거나, 다른 모델을 연결해 주세요.", "Try again after the time noted in the message, or connect a different model.")
              : L("다른 모델을 연결하거나, 잠시 뒤 다시 시도해 주세요.", "Connect a different model, or try again shortly."),
          };
        }
      } catch (error) {
        requestOwner.assertCurrent();
        if (await askAgainLater()) { round -= 1; continue; }
        return {
          ok: false,
          code: "INTERVIEW_MODEL_UNAVAILABLE",
          reason: L(`AI를 부르지 못했습니다: ${error instanceof Error ? error.message : String(error)}`, `Could not call the AI: ${error instanceof Error ? error.message : String(error)}`),
          nextAction: L("잠시 뒤 다시 시도해 주세요.", "Please try again shortly."),
        };
      }
      if (!text) {
        if (await askAgainLater()) { round -= 1; continue; }
        return {
          ok: false,
          code: "INTERVIEW_MODEL_UNAVAILABLE",
          reason: L("AI가 답하지 못했습니다.", "The AI did not respond."),
          nextAction: L("잠시 뒤 다시 시도해 주세요.", "Please try again shortly."),
        };
      }
      const parsed = parseInterviewTurn(text, attempt);
      if (!parsed.ok) {
        /*
         * ★모델이 형식을 틀린 것과 사람이 답을 안 준 것은 다르다.
         *
         * 출력이 JSON으로 안 읽히면 지금까지는 그 자리에서 인터뷰가 죽고 **사람이 준
         * 답까지 전부 사라졌다.** 화면에는 "자동으로 돌릴 일을 한 문장으로 다시 적어
         * 주세요"가 떴다 — 사람 문장이 틀린 것처럼(실측, 연속 3회 재현).
         * 형식 문제는 이미 스스로 고치게 하는 장치가 있다. 같은 예산 안에서 그쪽으로 보낸다.
         */
        const selfCorrection = interviewSelfCorrectionProblem(parsed.code, attempt);
        if (selfCorrection === null || attempt.attempts.length >= MAX_SELF_CORRECTIONS) {
          return parsed;
        }
        attempt = {
          ...attempt,
          attempts: [...attempt.attempts, { round: attempt.round, problems: [selfCorrection] }],
        };
        continue;
      }
      if (parsed.turn.kind === "ask") {
        return { ok: true as const, kind: "ask" as const, questions: parsed.turn.questions };
      }
      if (parsed.turn.kind === "retry") {
        attempt = {
          ...attempt,
          attempts: [...attempt.attempts, {
            round: attempt.round,
            problems: parsed.turn.problems,
            // 다음 시도가 이보다 작아지면 막는다 — 문제를 지워서 고치는 것을 코드가 잡는다.
            ...(typeof parsed.turn.stepCount === "number" ? { stepCount: parsed.turn.stepCount } : {}),
            ...(parsed.turn.triggerKind ? { triggerKind: parsed.turn.triggerKind } : {}),
          }],
        };
        continue;
      }
      const built = buildGraphFromBlueprint(parsed.turn.blueprint, currentUiLocale(), { knownGraphs });
      if (!built.ok) {
        // 청사진 검증은 통과했는데 짓는 데서 걸렸다 — 이것도 형식 문제다. 같은 규율.
        attempt = {
          ...attempt,
          attempts: [...attempt.attempts, { round: attempt.round, problems: built.problems.map((p) => p.reason) }],
        };
        continue;
      }
      // The same kernel structure check feeds the existing bounded correction
      // loop before a blueprint can reach the save card.
      try {
        const {superviseGraph}=await import("./workflow/graph-supervision");
        built.graph=superviseGraph(built.graph).graph;
      } catch(error) {
        const {graphSupervisionProblem}=await import("./workflow/graph-supervision");
        attempt={...attempt,attempts:[...attempt.attempts,{round:attempt.round,problems:[graphSupervisionProblem(error)]}]};
        continue;
      }
      // ★슬롯 편성 — 단계가 선언한 역할을 **실물 에이전트**로 채운다.
      //   기본은 Hub(생태계가 돌아야 한다). 못 찾은 슬롯은 비워 둔다 — 아무거나
      //   꽂으면 사람은 꽂힌 대로 돌 거라 믿는다. 사람은 저장 확인 화면에서 이 결정을 본다.
      let staffedGraph = built.graph;
      let staffing: import("./workflow/graph-staffing").StaffedSlot[] = [];
      try {
        const { staffGraph, applyStaffing } = await import("./workflow/graph-staffing");
        const { listInstalledAgentsReadOnly } = await import("./mcp/registry");
        const { getSource } = await import("./marketplace");
        const installedAgents = listInstalledAgentsReadOnly();
        // 특화도 Hub도 못 찾은 슬롯의 기본 러너 = 상주 오케스트레이터. 이게 없으면
        // AGENT 노드가 no-runner로 멈춰 "만들었는데 안 도는" 그래프가 된다(실측).
        const orchestrator = installedAgents.find((a) => a.id === "builtin-agentlas-orchestrator");
        const staffingController = new AbortController();
        const staffingBudgetMs = Math.max(1, Math.min(8_000, interviewDeadline - Date.now()));
        const staffingTimer = setTimeout(() => {
          staffingController.abort(new Error("Graph staffing timed out"));
        }, staffingBudgetMs);
        const staffingSignal = AbortSignal.any([staffingController.signal, requestOwner.signal]);
        try {
          staffing = await awaitConnectedModelRunnerWithAbortGrace(staffGraph(built.graph, {
          signal: staffingSignal,
          installed: installedAgents.map((a) => ({
            id: a.id, name: a.name, ...(a.tagline ? { tagline: a.tagline } : {}),
          })),
          searchHub: (q) => getSource().searchAgents(q),
          ...(orchestrator
            ? { defaultRunnerRef: orchestrator.id, defaultRunnerLabel: orchestrator.name }
            : {}),
          }), staffingSignal);
        } finally {
          clearTimeout(staffingTimer);
        }
        staffedGraph = applyStaffing(built.graph, staffing);
      } catch {
        // 편성 실패는 그래프 실패가 아니다 — 기본 에이전트로 도는 그래프가 나온다.
        staffing = [];
      }
      requestOwner.assertCurrent();
      return {
        ok: true as const,
        kind: "blueprint" as const,
        blueprint: parsed.turn.blueprint,
        graph: staffedGraph,
        staffing,
        scheduleHuman: built.scheduleHuman,
        triggerType: built.triggerType,
      };
    }
    // 상한에 닿았다. **무엇을 시도했는지와 함께** 멈춘다 — 조용히 포기하지 않는다.
    const tried = attempt.attempts.flatMap((a) => a.problems);
    return {
      ok: false,
      code: "INTERVIEW_SELF_CORRECTION_EXHAUSTED",
      reason: L(
        `${MAX_SELF_CORRECTIONS + 1}번 다시 만들어 봤지만 같은 자리에서 막혔습니다: ${[...new Set(tried)].slice(0, 3).join(" / ")}`,
        `Tried rebuilding ${MAX_SELF_CORRECTIONS + 1} times but kept getting stuck on the same thing: ${[...new Set(tried)].slice(0, 3).join(" / ")}`,
      ),
      nextAction: L("만들고 싶은 것을 다른 말로 적어 주시거나, 캔버스에서 직접 만들어 보세요.", "Describe what you want built in different words, or build it directly on the canvas."),
    };
    } catch (error) {
      return { ok: false as const, code: error instanceof GraphAuthoringError ? error.code : "INTERVIEW_MODEL_UNAVAILABLE",
        reason: L("초안 생성을 마치지 못했습니다. 입력은 유지했습니다.", "The draft could not finish. Your input is preserved."), nextAction: "" };
    } finally { authoring?.finish(); }
  });


  // 인터뷰가 끝난 뒤 실제로 만든다. **꺼진 상태로** 들어온다 — 사람이 보고 켜야 돈다.
  /**
   * 저장 전에 한 번 돌려 보고, 안 되면 **이어갈 길을 함께 준다**.
   *
   * ★실측: 저장 전 검증(verify-before-save)은 터미널에만 붙어 있었고
   *   데스크탑 빌더는 아예 부르지 않았다 — 사람이 가장 많이 쓰는 표면에서 그 안전장치가
   *   통째로 없었다. 그리고 터미널에서도 막히면 문장 한 줄로 끝났다. 사용자 지시:
   *   *"50% 정도 완성하다 실패했을 때도 이어갈 수 있어야지, 대안을 제시한다거나."*
   *
   *   그래서 이 문은 두 가지를 돌려준다: **무엇이 막혔는지(사실)** 와
   *   **지금 무엇을 하면 이어갈 수 있는지(칩)**. 저장은 하지 않는다 — 사람이 고른다.
   */
  ipcMain.handle("automations:checkBlueprintBeforeSave", async (_e, payload: unknown) => {
    const { beginGraphAuthoringRequest, GraphAuthoringError } = require("./workflow/graph-authoring-lifecycle") as typeof import("./workflow/graph-authoring-lifecycle");
    let authoring: ReturnType<typeof beginGraphAuthoringRequest> | undefined;
    try {
    const input = payload as { graph?: unknown; goal?: string; initialVars?: Record<string, unknown>; requestId?: string; runtimeSelection?: RuntimeSelection } | null;
    authoring = beginGraphAuthoringRequest(_e.sender, input?.requestId);
    const requestOwner = authoring;
    if (!input?.graph) {
      return { ok: false as const, code: "CREATE_INPUT_INVALID", blocked: null, recovery: null };
    }
    const {superviseGraph,GraphSupervisionError}=await import("./workflow/graph-supervision");
    let checked:ReturnType<typeof superviseGraph>;
    try {checked=superviseGraph(input.graph);} catch(error) {return {ok:false as const,code:error instanceof GraphSupervisionError?error.code:"GRAPH_SHAPE_INVALID",blocked:null,recovery:null,
      ...(error instanceof GraphSupervisionError && error.detail ? { reason:error.detail.reason,nextAction:error.detail.nextAction } : {})};}
    const graph = checked.graph;
    const { verifyGraphBeforeSaveWithKernel } = await import("./workflow/verify-before-save");
    requestOwner.assertCurrent();
    const { awaitConnectedModelRunnerWithAbortGrace } = await import("./system-agents/judgment");
    const verification = await awaitConnectedModelRunnerWithAbortGrace(verifyGraphBeforeSaveWithKernel(
      graph,
      input.initialVars && typeof input.initialVars === "object" ? input.initialVars : undefined,
      { runtimeSelection: input.runtimeSelection, signal: requestOwner.signal },
    ), requestOwner.signal);
    requestOwner.assertCurrent();
    const testedGraph=structuredClone(graph);
    for (const step of verification.steps) if (step.state==="repaired" && step.repairedCode) {
      const node=testedGraph.nodes.find(node=>node.id===step.nodeId); if (node) node.config={...node.config,code:step.repairedCode};
    }
    // The verifier omits ineligible execution nodes. Passing its read-only
    // subset never proves that a mixed graph executed successfully.
    const checkedNodeIds = new Set(verification.steps.filter(step => step.state === "ran" || step.state === "repaired").map(step => step.nodeId));
    const executionNodes = testedGraph.nodes.filter(node => node.type !== "trigger");
    const structuralReceipt = { ...superviseGraph(testedGraph).verification,
      runtime: (checkedNodeIds.size > 0 && executionNodes.length > 0 && executionNodes.every(node => checkedNodeIds.has(node.id))
        ? "checked" : checkedNodeIds.size > 0 ? "partially_checked" : "not_checked") as import("../shared/types").GraphVerificationReceipt["runtime"] };
    // 1.2.54부터 검증기는 돌려 봐서 실패한 단계를 "pending"(결과 미검증, 저장 여부는 사람이 고름)으로
    // 낸다. "blocked" 만 찾으면 실패한 그래프가 칩 없이 그대로 저장된다 — 둘 다 이어갈 길이 필요하다.
    const blocked = verification.steps.find((step) => step.state === "blocked" || step.state === "pending") ?? null;
    const repaired = verification.steps
      .filter((step) => step.state === "repaired")
      .map((step) => ({ nodeId: step.nodeId, label: step.label, code: step.repairedCode ?? "" }));
    if (!blocked) {
      return { ok: true as const, blocked: null, recovery: null, repaired, verification:structuralReceipt };
    }
    const { planGraphBuildRecovery, blockedStepFactsFrom } = await import("./workflow/build-recovery");
    const facts = blockedStepFactsFrom({
      graph,
      nodeId: blocked.nodeId,
      label: blocked.label,
      cause: blocked.cause ?? "",
      availableVars: blocked.facts?.availableVars ?? [],
      upstreamSample: blocked.facts?.upstreamSample ?? null,
      varsSnapshot: blocked.facts?.varsSnapshot ?? {},
    });
    const ranBefore = verification.steps
      .filter((step) => step.state === "ran" || step.state === "repaired")
      .map((step) => step.label);
    const recovery = await awaitConnectedModelRunnerWithAbortGrace(planGraphBuildRecovery({
      graph,
      goal: String(input.goal ?? ""),
      blocked: facts,
      ranBefore,
      runtimeSelection: input.runtimeSelection,
      signal: requestOwner.signal,
    }), requestOwner.signal);
    requestOwner.assertCurrent();
    return {
      ok: false as const,
      blocked: {
        nodeId: blocked.nodeId,
        label: blocked.label,
        cause: blocked.cause ?? "",
        // ★화면이 이걸 그대로 돌려줘야 복구기가 고친 코드를 **증명**할 수 있다.
        availableVars: blocked.facts?.availableVars ?? [],
        upstreamSample: blocked.facts?.upstreamSample ?? null,
        varsSnapshot: blocked.facts?.varsSnapshot ?? {},
      },
      recovery,
      repaired,
      verification:structuralReceipt,
    };
    } catch (error) {
      const cause = authoring?.signal.aborted ? authoring.signal.reason : error;
      return { ok: false as const, code: cause instanceof GraphAuthoringError ? cause.code : "GRAPH_CHECK_UNAVAILABLE", blocked: null, recovery: null };
    } finally { authoring?.finish(); }
  });

  /** 짓는 중 복구 칩을 **사람이 누른 순간에만** 실행한다. 계획과 실행을 나눈 이유다. */
  ipcMain.handle("automations:applyBuildRecovery", async (_e, payload: unknown) => {
    const { beginGraphAuthoringRequest, GraphAuthoringError } = require("./workflow/graph-authoring-lifecycle") as typeof import("./workflow/graph-authoring-lifecycle");
    let authoring: ReturnType<typeof beginGraphAuthoringRequest> | undefined;
    try {
    const input = payload as {
      graph?: unknown; goal?: string; actionId?: string; requestId?: string; runtimeSelection?: RuntimeSelection;
      blocked?: {
        nodeId: string; label: string; cause: string;
        availableVars?: string[]; upstreamSample?: string | null;
        varsSnapshot?: Record<string, unknown>;
      };
    } | null;
    if (!input?.graph || !input.actionId || !input.blocked?.nodeId) {
      return { ok: false as const, message: L("이 조치를 실행할 수 없습니다.", "This action cannot be run.") };
    }
    authoring = beginGraphAuthoringRequest(_e.sender, input.requestId);
    const requestOwner = authoring;
    const graph = structuredClone(input.graph) as import("../shared/types").WorkflowGraph;
    const { applyGraphBuildRecovery, blockedStepFactsFrom } = await import("./workflow/build-recovery");
    const { awaitConnectedModelRunnerWithAbortGrace } = await import("./system-agents/judgment");
    requestOwner.assertCurrent();
    const result = await awaitConnectedModelRunnerWithAbortGrace(applyGraphBuildRecovery({
      graph,
      goal: String(input.goal ?? ""),
      blocked: blockedStepFactsFrom({
        graph,
        nodeId: input.blocked.nodeId,
        label: input.blocked.label,
        cause: input.blocked.cause,
        availableVars: input.blocked.availableVars ?? [],
        upstreamSample: input.blocked.upstreamSample ?? null,
        varsSnapshot: input.blocked.varsSnapshot ?? {},
      }),
      actionId: input.actionId,
      runtimeSelection: input.runtimeSelection,
      signal: requestOwner.signal,
    }), requestOwner.signal);
    requestOwner.assertCurrent();
    return result;
    } catch (error) {
      const cause = authoring?.signal.aborted ? authoring.signal.reason : error;
      return { ok: false as const, code: cause instanceof GraphAuthoringError ? cause.code : "GRAPH_RECOVERY_UNAVAILABLE",
        message: L("복구 요청을 마치지 못했습니다. 초안은 유지했습니다.", "The recovery request did not finish. The draft is preserved.") };
    } finally { authoring?.finish(); }
  });

  /**
   * 그래프를 고친 뒤 **이전 실패는 잊고 처음부터** 돌린다.
   *
   * ★실측 (캠페인 E3): 실행이 실패한 뒤 사람이 채팅으로 그래프를 고쳤더니
   *   재실행이 거부됐다 — 화면은 "이전 그래프를 복원하거나 새 자동화로 분리하라"고만
   *   말했다. 커널에는 나갈 문(forgetStaleGraphCheckpoint)이 있었는데 **화면에 없었다.**
   *   그래서 고친 그래프로는 영원히 못 돌린다. 내는 오류에는 푸는 길이 있어야 한다.
   *
   *   그래프가 **실제로 바뀐 경우에만** 응한다 — 안 바뀌었으면 이전 실패는 여전히
   *   그 그래프의 실패이고, 잊는 것은 이중 실행의 문을 여는 짓이다.
   */
  registerAppControlDomainIpc(ipcMain, "automations:forgetFailedRun", (id: unknown) => {
    const automationId = String(id ?? "").trim();
    if (!automationId) return { automationId, ok: false as const, forgot: false, reason: "no_automation" };
    const automation = getAutomation(automationId);
    if (!automation?.graph) return { automationId, ok: false as const, forgot: false, reason: "no_graph" };
    const { forgetStaleGraphCheckpoint } = require("./store/graph-reconciliation") as
      typeof import("./store/graph-reconciliation");
    const { graphExecutionDigest } = require("../shared/graph-execution-digest") as
      typeof import("../shared/graph-execution-digest");
    const result = forgetStaleGraphCheckpoint(
      automationId,
      graphExecutionDigest(automation, automation.graph),
    );
    return { automationId, ok: true as const, ...result };
  });

  registerAppControlDomainIpc(ipcMain, "automations:createFromBlueprint", (payload: unknown) => {
    const input = payload as {
      name?: string; graph?: unknown; scheduleHuman?: string; targetId?: string; goal?: string;
    } | null;
    if (!input?.name?.trim() || !input.graph) {
      return { ok: false, code: "CREATE_INPUT_INVALID", reason: L("만들 내용을 읽지 못했습니다.", "Could not read what to build."), nextAction: L("다시 시도해 주세요.", "Please try again.") };
    }
    const { superviseGraph,GraphSupervisionError }=require("./workflow/graph-supervision") as typeof import("./workflow/graph-supervision");
    let verified:ReturnType<typeof superviseGraph>;
    try {verified=superviseGraph(input.graph,{ promptTemplate: input.name.trim() });} catch(error) {return {ok:false as const,code:error instanceof GraphSupervisionError?error.code:"GRAPH_SHAPE_INVALID",
      reason:error instanceof GraphSupervisionError && error.detail ? error.detail.reason : L("그래프 구조를 검증하지 못해 저장하지 않았습니다.","The graph was not saved because structural verification did not pass."),
      nextAction:error instanceof GraphSupervisionError && error.detail ? error.detail.nextAction : ""};}
    input.graph=verified.graph;
    const {desktopStoreTransaction}=require("./store/change-bus") as typeof import("./store/change-bus");
    const {getDb}=require("./store/db") as typeof import("./store/db");
    return desktopStoreTransaction(getDb(),()=>{
    const existing = listAutomations().find((a) => a.name === input.name!.trim());
    // ★같은 이름 + 같은 그래프면 새로 만들지 않고 있는 것을 돌려준다.
    //   실측: 저장 버튼이 전환 피드백 없이 조용해서 사람이 여러 번 눌렀고,
    //   같은 그래프가 "(2)" 사본 8개로 쌓였다. 중복 제거가 아니라 멱등이 정답이다.
    if (existing) {
      const prior = getAutomation(existing.id);
      if (prior?.graph && JSON.stringify(prior.graph) === JSON.stringify(input.graph)) {
        return { ok: true as const, id: existing.id, name: existing.name, renamed: false, reused: true, verification:{...verified.verification,saved:true}, ...(verified.warnings.length ? { warnings: verified.warnings } : {}) };
      }
    }
    const name = existing ? `${input.name!.trim()} (2)` : input.name!.trim();
    const created = createAutomation({
      name,
      scheduleHuman: input.scheduleHuman?.trim() || "manual",
      targetType: "agent",
      targetId: input.targetId?.trim() || "builtin-agentlas-orchestrator",
      promptTemplate: name,
      // ★권한은 그래프가 선언한 것에서 따라 나온다 — 여기서 "read" 로 못박아 두면
      //   자기 청사진이 선언한 mutation 단계를 스스로 못 하는 자동화가 태어난다.
      executionPermission: requiredExecutionPermission(input.graph as never),
      graphJson: input.graph as never,
      // ★확인 카드가 "꺼진 상태로 저장됩니다"라고 약속한다 — 그 상태로 **태어나야** 한다.
      //   만들고 나서 끄는 두 걸음 사이에서 예외가 나면 켜진 채 남는다(실측).
      enabled: false,
      // ★목적 문장을 함께 저장한다 — 사라지면 AI가 이 그래프를 다시 이해할 수 없다.
      ...(input.goal?.trim() ? { goal: input.goal.trim() } : {}),
    });
    if (JSON.stringify(created.graph)!==JSON.stringify(verified.graph)) throw new GraphSupervisionError("GRAPH_READBACK_MISMATCH");
    return { ok: true as const, id: created.id, name, renamed: !!existing, verification:{...verified.verification,saved:true}, ...(verified.warnings.length ? { warnings: verified.warnings } : {}) };
    }).immediate();
  });

  registerAppControlDomainIpc(ipcMain, "automations:proposeGraphPatch", (id: string, patch: unknown) => {
    const { captureGraphProposalBase,prepareGraphProposal,GraphSupervisionError }=require("./workflow/graph-supervision") as typeof import("./workflow/graph-supervision");
    try { return prepareGraphProposal(captureGraphProposalBase(id),patch as import("./workflow/graph-patch").GraphPatch); }
    catch(error) { return {ok:false as const,code:error instanceof GraphSupervisionError?error.code:"GRAPH_PROPOSAL_INVALID",reason:L("구조 검증을 통과하지 못했습니다.","Structural verification did not pass."),nextAction:""}; }
  });
  registerAppControlDomainIpc(ipcMain, "automations:applyGraphPatch", (id: string, input: unknown) => {
    const { applyGraphProposal,GraphSupervisionError }=require("./workflow/graph-supervision") as typeof import("./workflow/graph-supervision");
    const request=input as {proposalId?:unknown;approved?:unknown}|null;
    try {
      if (typeof request?.proposalId!=="string") throw new GraphSupervisionError("GRAPH_PROPOSAL_MISSING");
      return applyGraphProposal(id,request.proposalId,request.approved===true);
    } catch(error) { return {ok:false as const,code:error instanceof GraphSupervisionError?error.code:"GRAPH_APPLY_FAILED",reason:L("현재 저장본에 이 제안을 적용하지 않았습니다.","This proposal was not applied to the current saved graph."),nextAction:""}; }
  });
  registerAppControlDomainIpc(ipcMain, "automations:readGraphPatchReceipt", (id:string,proposalId:string) =>
    (require("./workflow/graph-supervision") as typeof import("./workflow/graph-supervision")).readGraphProposalReceipt(id,proposalId));
  ipcMain.handle("automations:runNow", async (
    _e,
    id: string,
    opts?: { dryRun?: boolean; input?: Record<string, unknown>; fresh?: boolean },
  ) => {
    assertTrustedSitePublishIpcSender(_e);
    // 켜도 되는가의 판단은 **한 곳**에서 한다(shared/graph-run-request).
    // 입구마다 각자 검사하면 같은 그래프가 부르는 쪽에 따라 다르게 돈다 — 지금 터미널은
    // SQL을 직접 쓰고 여기는 IPC에서 따로 검사하고 있었다.
    const { decideGraphRunRequest } = require("../shared/graph-run-request") as typeof import("../shared/graph-run-request");
    const decision = decideGraphRunRequest({
      ref: id,
      automations: listAutomations(),
      // 데스크탑의 [지금 실행]·[시뮬레이션]은 사람이 그 화면 앞에서 직접 누른 것이다 —
      // 대기열에 앉는 요청이 아니므로 꺼져 있어도 한 번 돌려볼 수 있어야 한다.
      mode: "immediate",
      ...(opts?.input ? { input: opts.input } : {}),
      ...(opts?.dryRun ? { dryRun: true } : {}),
    });
    if (!decision.ok) {
      const error = new Error(decision.reason) as Error & { code?: string; nextAction?: string };
      error.code = decision.code;
      error.nextAction = decision.nextAction;
      throw error;
    }
    // 사용자가 넣은 값은 접수 전에 영속 큐로 보내지 않고 이 실행에 직접 묶는다. 큐에 먼저 쌓으면 접수가 거절된
    // 클릭의 값이 남아 다음 실행(다른 호출 포함)이 사용자가 거절됐다고 본 낡은 값을 먼저 집어간다.
    const ownerInitialVars: Record<string, unknown> = { ...decision.input };
    // 수동 실행은 실제 스케줄러의 접수·최종 상태를 돌려준다. 버튼 클릭 자체를 성공으로
    // 간주하면 리스 충돌이나 실행 실패가 "시작됨"으로 보이므로 fire-and-forget하지 않는다.
    const dryRun = opts?.dryRun === true;
    // This trusted button invocation is a new owner request. Historical effects
    // stay on their original occurrence; they do not veto this new request.
    // Explicit reconciliation uses its separate same-occurrence resume path.
    const { runAutomationNow } = await import("./automation-scheduler");
    const result = await runAutomationNow(id, { ...(dryRun ? { dryRun: true } : {}), fresh: true, ownerInitialVars }, admitMainAutomation(id));
    if (!result.accepted) {
      const error = new Error("automation_run_not_accepted") as Error & { code?: string };
      error.code = "automation_run_not_accepted";
      throw error;
    }
    if (result.automationId !== id || result.runId === undefined) {
      throw new Error("automation_run_receipt_identity_missing");
    }
    return result;
  });
  // 이 그래프가 무엇에 연결돼야 하는가 — **공급자 묶음으로** 답한다.
  // 조사 결과 이 묶기를 하는 제품이 없다(Power Automate는 커넥터마다 새 탭→닫기→Refresh→
  // 재선택 4스텝 왕복, 3개면 12스텝). 구글 캘린더·시트·지메일은 계정 하나로 함께 열린다.
  ipcMain.handle("automations:connectionReport", async (_e, id: string) => {
    const automation = getAutomation(id);
    if (!automation) return null;
    const { reportGraphConnections } = require("./workflow/tool-inventory") as typeof import("./workflow/tool-inventory");
    return reportGraphConnections(automation.graph, currentUiLocale() === "en" ? "en" : "ko");
  });

  // 원터치 교체 — 같은 일을 하는 다른 서비스로 **한 번에** 갈아끼운다.
  // 검사는 여기(main)에서 한다. 화면이 후보를 잘못 그려도, 할 수 없는 것으로는 안 바뀐다.
  registerAppControlDomainIpc(
    ipcMain, "automations:swapProvider",
    async (id: string, input: { capability: string; fromProvider: string | null; toProvider: string }) => {
      const automation = getAutomation(id);
      if (!automation) throw new Error(`Automation not found: ${id}`);
      const locale = currentUiLocale() === "en" ? "en" : "ko";
      const { planProviderSwap } = require("../shared/graph-tool-binding") as typeof import("../shared/graph-tool-binding");
      const plan = planProviderSwap(automation.graph, {
        capability: String(input?.capability ?? ""),
        fromProvider: typeof input?.fromProvider === "string" ? input.fromProvider : null,
        toProvider: String(input?.toProvider ?? ""),
      }, locale);
      if (!plan.ok) return plan;
      updateAutomationGraph(id, plan.graph);
      const { reportGraphConnections } = require("./workflow/tool-inventory") as typeof import("./workflow/tool-inventory");
      return { ok: true, changed: plan.changed, report: await reportGraphConnections(plan.graph, locale) };
    },
  );
  registerAppControlDomainIpc(
    ipcMain, "automations:swapAgent",
    async (
      id: string,
      input: { nodeId: string; ref: string; targetType: "agent" | "firm" | "hub"; targetVersion?: string | null; label?: string },
    ) => {
      const automation = getAutomation(id);
      if (!automation) throw new Error(`Automation not found: ${id}`);
      const locale = currentUiLocale() === "en" ? "en" : "ko";
      const { planAgentSwap } = require("../shared/graph-tool-binding") as typeof import("../shared/graph-tool-binding");
      const plan = planAgentSwap(automation.graph, {
        nodeId: String(input?.nodeId ?? ""),
        ref: String(input?.ref ?? ""),
        targetType: input?.targetType === "firm" || input?.targetType === "hub" ? input.targetType : "agent",
        targetVersion: typeof input?.targetVersion === "string" ? input.targetVersion : null,
        ...(typeof input?.label === "string" ? { label: input.label } : {}),
      }, locale);
      if (!plan.ok) return plan;
      updateAutomationGraph(id, plan.graph);
      const { reportGraphConnections } = require("./workflow/tool-inventory") as typeof import("./workflow/tool-inventory");
      return { ok: true, changed: plan.changed, report: await reportGraphConnections(plan.graph, locale) };
    },
  );

  registerAppControlDomainIpc(ipcMain, "automations:inputRequirement", (id: string) => {
    const automation = getAutomation(id);
    if (!automation) return null;
    return graphInputRequirement(automation.graph);
  });
  registerAppControlDomainIpc(ipcMain, "automations:latestRun", (id: string) => getLatestGraphRun(id));
  // 대화에 딸린 자동화 — 실행 중 줄·보고 요약·오른쪽 "자동화" 탭. 원장(run_events)만 읽는다.
  registerAutomationChatActivityIpc(ipcMain);
  // Home's left tree: read-only rows over chats/tasks/taskforces/seats; no phone-visible shape.
  registerHomeTreeIpc(ipcMain);
  // Agent folder location and portrait: root move, reconnect, per-agent definition location, portrait. Renderer-only, outside the phone bridge and the app-control catalog.
  registerAgentRootIpc(ipcMain, { assertTrustedSender: assertTrustedSitePublishIpcSender });
  // 목표 전용 패널(오른쪽 "목표" 탭) — 원장 읽기와 사용자의 형식 있는 편집.
  registerGoalPanelIpc({ ipc: ipcMain, assertTrustedSender: assertTrustedSitePublishIpcSender });
  // 승인은 사람의 결정이라 판정 모델 가용성과 무관하게 동작해야 한다. 결정은 가장 최근
  // 실행의 occurrence에 묶는다 — 승인 하나가 다음 실행까지 조용히 재사용되면 안 된다.
  registerAppControlDomainIpc(
    ipcMain, "automations:decideNodeApproval",
    (id: string, nodeId: string, decision: "approved" | "rejected" | "always") => {
      const automation = getAutomation(id);
      if (!automation) throw new Error(`Automation not found: ${id}`);
      if (typeof nodeId !== "string" || !nodeId.trim()) throw new Error("automation_approval_node_invalid");
      if (decision !== "approved" && decision !== "rejected" && decision !== "always") {
        throw new Error("automation_approval_decision_invalid");
      }
      const { getLatestGraphRunOccurrence, recordNodeApproval, clearGraphRunFailureForNode } =
        require("./store/automations") as typeof import("./store/automations");
      const occurrenceId = getLatestGraphRunOccurrence(id);
      if (!occurrenceId) {
        // 승인할 대상이 없는데 승인한 척하지 않는다.
        return { ok: false, occurrenceId: null };
      }
      // ★"항상 허용"은 승인 기록에 scope로 남긴다 — 그래프를 바꾸지 않는다.
      //   노드 config를 ask_once로 고치면 graph_json이 달라져 graphDigest가 바뀌고,
      //   지금 멈춰 있는 바로 그 실행의 재개가 거부된다.
      recordNodeApproval({
        automationId: id, occurrenceId, nodeId,
        decision: decision === "always" ? "approved" : decision,
        ...(decision === "always" ? { scope: "always" as const } : {}),
      });
      // ★승인 무한루프의 절반(실측): 결정 뒤에도 스냅샷의
      //   APPROVAL_REQUIRED가 남아 라이브 폴링이 승인 카드를 계속 되살렸다.
      //   결정이 기록됐으니 카드의 근거를 스냅샷에서 지운다(거부 포함 —
      //   거부도 결정이며, 카드가 계속 "결정하라"고 조르면 안 된다).
      clearGraphRunFailureForNode(id, nodeId);
      return { ok: true, occurrenceId, always: decision === "always" };
    },
  );
  registerAppControlDomainIpc(
    ipcMain, "automations:proposeChecklistFromExample",
    async (id: string, example: string) => {
      const automation = getAutomation(id);
      if (!automation) throw new Error(`Automation not found: ${id}`);
      if (typeof example !== "string" || !example.trim()) {
        return { ok: false as const, items: [] };
      }
      const { proposeChecklistFromExample } = await import("./system-agents/judgment");
      const proposal = await proposeChecklistFromExample({
        example,
        ...(automation.goal ? { goal: automation.goal } : {}),
        locale: (await import("./ui-locale")).currentUiLocale(),
      });
      // 제안이 불가하면 불가라고 말한다 — 빈 채점표를 성공처럼 주지 않는다.
      return proposal.source === "llm"
        ? { ok: true as const, items: proposal.items }
        : { ok: false as const, items: [] };
    },
  );
  registerAppControlDomainIpc(
    ipcMain, "automations:recordEvalCorrection",
    (id: string, nodeId: string, correctedVerdict: "pass" | "fail", note?: string) => {
      const automation = getAutomation(id);
      if (!automation) throw new Error(`Automation not found: ${id}`);
      if (correctedVerdict !== "pass" && correctedVerdict !== "fail") {
        throw new Error("automation_eval_correction_invalid");
      }
      // 교정 대상(판정이 봤던 결과)은 마지막 실행의 체크포인트에서 서버가 찾는다 —
      // 렌더러에 실행 변수를 다시 실어 나르지 않는다.
      const { recordEvalCorrection } = require("./store/automations") as
        typeof import("./store/automations");
      const { getDb } = require("./store/db") as typeof import("./store/db");
      const node = automation.graph?.nodes.find((n) => n.id === nodeId);
      const subjectVar = typeof node?.config?.subject === "string" ? node.config.subject : null;
      let preview = "";
      try {
        const row = getDb().prepare(
          "SELECT checkpoint_json FROM automation_runs WHERE automation_id = ? ORDER BY started_at DESC LIMIT 1",
        ).get(id) as { checkpoint_json: string | null } | undefined;
        const checkpoint = row?.checkpoint_json
          ? JSON.parse(row.checkpoint_json) as { vars?: Record<string, unknown> } : null;
        const value = subjectVar ? checkpoint?.vars?.[subjectVar] : undefined;
        if (value != null) preview = String(value);
      } catch { /* 미리보기는 없어도 교정은 성립한다 */ }
      recordEvalCorrection({
        automationId: id, nodeId,
        subjectPreview: preview,
        correctedVerdict,
        ...(note?.trim() ? { note: note.trim() } : {}),
      });
      return { ok: true as const };
    },
  );
  // 멈춘 자동화의 "지금 무엇을 하면 되는지" — 실행 가능한 조치까지 포함해 계산한다.
  registerAppControlDomainIpc(ipcMain, "automations:planFix", async (id: string) => {
    const { planAutomationFix } = await import("./automation-fix");
    return planAutomationFix(id);
  });
  registerAppControlDomainIpc(ipcMain, "automations:applyFix", async (id: string, actionId: string) => {
    const { applyAutomationFix } = await import("./automation-fix");
    return { ...(await applyAutomationFix(id, actionId)), automationId: id, actionId };
  });
  registerAppControlDomainIpc(ipcMain, "automations:getSession", (id: string) => {
    const automation = getAutomation(id);
    if (!automation) throw new Error(`Automation not found: ${id}`);
    const session = getOrCreateAutomationSession({
      automationId: automation.id,
      projectId: automation.projectId ?? null,
      runtimeSelection: automation.runtimeSelection ?? null,
      ...(automation.targetType === "firm"
        ? { firmId: automation.targetId }
        : automation.targetType === "agent"
          ? { agentId: automation.targetId }
          : {}),
    });
    return {
      id: session.id,
      automationId: automation.id,
      chatId: session.chat.id,
      runtimeSelection: session.chat.runtimeSelection ?? null,
      // 제품이 스스로 보낸 복구 지시는 대화가 아니다. 예전에 user 턴으로 저장된 것들이
      // "요청"으로 보이면서 내부 프롬프트("Private evidence …")까지 노출됐다.
      messages: listChatMessages(session.chat.id)
        // 제품이 스스로 보낸 복구 지시는 대화가 아니다.
        .filter((message) => !message.text.startsWith(SYSTEM_OPTIMIZER_PROMPT_MARKER))
        // 연속성 캡슐은 모델용 내부 컨텍스트다. 사용자가 실제로 지시한 본문만 남긴다.
        .map((message) => ({ ...message, text: stripAutomationContinuityCapsule(message.text) }))
        .filter((message) => message.text.trim().length > 0),
      updatedAt: session.chat.updatedAt,
    };
  });

  // ── schedule 문법 헬퍼(렌더러 스케줄 빌더용 — croner는 메인에서만) ──
  registerAppControlDomainIpc(ipcMain, "schedule:validateCron", async (expr: string) => {
    const { validateCron } = await import("./store/schedule");
    return validateCron(expr);
  });
  registerAppControlDomainIpc(ipcMain, "schedule:describe", async (spec: ScheduleSpec, loc?: "ko" | "en") => {
    const { describeSchedule } = await import("./store/schedule");
    try {
      return describeSchedule(spec, loc ?? "en");
    } catch {
      return "";
    }
  });
  registerAppControlDomainIpc(ipcMain, "schedule:nextRun", async (spec: ScheduleSpec) => {
    const { nextRun } = await import("./store/schedule");
    try {
      return nextRun(spec);
    } catch {
      return null;
    }
  });
  registerAppControlDomainIpc(ipcMain, "schedule:defaultTz", async () => {
    const { defaultTz } = await import("./store/schedule");
    return defaultTz();
  });

  // ── legacy launchd cleanup (Desktop local execution is app-scoped) ───
  registerAppControlDomainIpc(ipcMain, "launchd:status", async () => {
    const { launchdStatus } = await import("./launchd/agent");
    return launchdStatus();
  });
  registerAppControlDomainIpc(ipcMain, "launchd:enable", async () => {
    const { enableLaunchd } = await import("./launchd/agent");
    return enableLaunchd();
  });
  registerAppControlDomainIpc(ipcMain, "launchd:disable", async () => {
    const { disableLaunchd } = await import("./launchd/agent");
    return disableLaunchd();
  });

  // ── Surfaces (agent-made Workbench outputs) ─────────────
  registerAppControlDomainIpc(ipcMain, "surfaces:list", (chatId?: string) => listAgentSurfaces(chatId));
  registerAppControlDomainIpc(ipcMain, "surfaces:get", (id: string) => getAgentSurface(id));
  registerAppControlDomainIpc(ipcMain, "surfaces:listJobs", (surfaceId: string) => listSurfaceJobs(surfaceId));
  registerAppControlDomainIpc(ipcMain, "surfaces:getJobSummary", (surfaceId: string) => {
    const surface = getAgentSurface(surfaceId);
    if (!surface) return null;
    return getSurfaceJobSummary(surfaceId, surface.manifest.budget);
  });
  registerAppControlDomainIpc(ipcMain, "surfaces:updateJob", (input: SurfaceJobUpdateRequest) =>
    updateSurfaceJob(input),
  );
  registerAppControlDomainIpc(ipcMain, "surfaces:updateState", (input: SurfaceStatePatchRequest) =>
    patchAgentSurfaceState(input),
  );
  registerAppControlDomainIpc(ipcMain, "surfaces:listEvents", (surfaceId: string) =>
    listAgentSurfaceEvents(surfaceId),
  );
  registerAppControlDomainIpc(ipcMain, "surfaces:approve", (input: SurfaceApprovalGrantRequest) =>
    approveAgentSurface(input),
  );
  registerAppControlDomainIpc(ipcMain, "surfaces:hasApproval", (input: SurfaceApprovalCheckRequest) =>
    hasAgentSurfaceApproval(input),
  );
  registerAppControlDomainIpc(ipcMain, "surfaces:listApprovals", (surfaceId: string) =>
    listAgentSurfaceApprovals(surfaceId),
  );
  registerAppControlDomainIpc(ipcMain, "surfaces:revokeApproval", (id: string) => revokeAgentSurfaceApproval(id));

  // ── Surface Assets (reusable packs from declarative manifests) ─
  registerAppControlDomainIpc(ipcMain, "surfaceAssets:materialize", async (input: SurfaceAssetPackRequest) => {
    const chat = getChat(input.chatId);
    if (!chat) throw new Error(`Chat not found: ${input.chatId}`);
    const project = chat.projectId ? getProject(chat.projectId) : null;
    const baseDir =
      getChatWorkingFolder(chat.id) ??
      project?.folderPath ??
      userDataPath("generated-assets");
    const result = await materializeSurfaceAssetPack(input, { baseDir, downloadRemoteAssets: true });
    const record = recordMaterializedSurfaceAssetPack({
      chatId: chat.id,
      projectId: chat.projectId,
      agentId: chat.agentId,
      surfaceId: input.surfaceId,
      actionId: input.actionId,
      manifest: input.manifest,
      snapshot: result,
    });
    return { ...result, record };
  });
  registerAppControlDomainIpc(ipcMain, "surfaceAssets:archive", async (input: SurfaceAssetPackRootRequest) => {
    const pack = getSurfaceAssetPackByRoot(path.resolve(input.rootPath));
    if (!pack) throw new Error(`Surface asset pack not found: ${input.rootPath}`);
    const result = await archiveSurfaceAssetPack(input);
    return recordSurfaceAssetPackOperation(pack.id, "archive", true, result, "archived");
  });
  registerAppControlDomainIpc(ipcMain, "surfaceAssets:restore", async (input: SurfaceAssetPackRootRequest) => {
    const pack = getSurfaceAssetPackByRoot(path.resolve(input.rootPath));
    if (!pack) throw new Error(`Surface asset pack not found: ${input.rootPath}`);
    const result = await restoreSurfaceAssetPack(input);
    return recordSurfaceAssetPackOperation(pack.id, "restore", true, result, "restored");
  });
  registerAppControlDomainIpc(ipcMain, "surfaceAssets:listPacks", (chatId?: string) => listSurfaceAssetPacks(chatId));
  registerAppControlDomainIpc(ipcMain, "surfaceAssets:getPack", (id: string) => getSurfaceAssetPack(id));
  registerAppControlDomainIpc(ipcMain, "surfaceAssets:getPackBySurface", (chatId: string, surfaceId: string) =>
    getSurfaceAssetPackBySurface(chatId, surfaceId),
  );
  registerAppControlDomainIpc(ipcMain, "surfaceAssets:listOperations", (packId: string) =>
    listSurfaceAssetPackOperations(packId),
  );

  // ── App Factory (agent-made service apps) ───────────────
  ipcMain.handle("appFactory:scaffold", async (event, input: AppFactoryScaffoldRequest) => {
    assertTrustedSitePublishIpcSender(event);
    const chat = getChat(input.chatId);
    if (!chat) throw new Error(`Chat not found: ${input.chatId}`);
    const surface = getAgentSurface(input.surfaceId);
    if (!surface || surface.chatId !== chat.id || surface.projectId !== chat.projectId) throw new Error("artifact_owner_mismatch");
    const project = chat.projectId ? getProject(chat.projectId) : null;
    const baseDir =
      getChatWorkingFolder(chat.id) ??
      project?.folderPath ??
      userDataPath("generated-apps");
    const result = await scaffoldServiceApp(input, {
      baseDir,
      validateRoot: (rootPath) => assertAgentAppRootOwner(rootPath, chat.id, chat.projectId, input.surfaceId),
    });
    const record = recordScaffoldedApp({
      chatId: chat.id,
      projectId: chat.projectId,
      agentId: chat.agentId,
      surfaceId: input.surfaceId,
      actionId: input.actionId,
      manifest: input.manifest,
      scaffold: result,
    });
    return { ...result, record };
  });
  registerAppControlDomainIpc(ipcMain, "appFactory:syncCloudManifest", async (input: AppFactoryCloudAppManifestRequest) => {
    const existingCloudApp = input.chatId
      ? null
      : getAgentAppByRoot(cloudAppRootPath(input.slug || input.cloudId));
    const chat = input.chatId
      ? getChat(input.chatId)
      : existingCloudApp
        ? getChat(existingCloudApp.chatId)
      : createChat({
          agentId: input.agentId,
          projectId: input.projectId ?? null,
          title: "Cloud Apps",
          kind: "division",
        });
    if (!chat) throw new Error(`Chat not found: ${input.chatId}`);
    return recordCloudAppManifest({
      ...input,
      chatId: chat.id,
      projectId: input.projectId ?? chat.projectId,
      agentId: input.agentId ?? chat.agentId,
    });
  });
  registerAppControlDomainIpc(ipcMain, "appFactory:runAutopilot", async (input: AppFactoryAutopilotRequest) => {
    const result = await runAppFactoryAutopilot(input);
    recordAppFactoryOperation(
      result.rootPath,
      "run-autopilot",
      result.status === "operated",
      result,
      result.status === "operated" ? "tool-published" : result.smoke?.ok === false ? "smoke-failed" : "operations-ready",
    );
    return result;
  });
  registerAppControlDomainIpc(ipcMain, "appFactory:installMcpPlan", async (input: AppFactoryRootRequest) => {
    const result = await installMcpPlan(input);
    recordAppFactoryOperation(result.rootPath, "install-mcp", true, result, "mcp-ready");
    return result;
  });
  registerAppControlDomainIpc(ipcMain, "appFactory:runProviderTasks", async (input: AppFactoryRootRequest) => {
    const result = await runProviderTasks(input);
    recordAppFactoryOperation(result.rootPath, "run-provider-tasks", true, result, "operations-ready");
    return result;
  });
  registerAppControlDomainIpc(ipcMain, "appFactory:materializeAssets", async (input: AppFactoryAssetMaterializeRequest) => {
    const result = await materializeCatalogAssets(input);
    recordAppFactoryOperation(result.rootPath, "materialize-assets", true, result, "operations-ready");
    return result;
  });
  registerAppControlDomainIpc(ipcMain, "appFactory:activateLocalCommerceStack", async (input: AppFactoryLocalCommerceActivationRequest) => {
    const result = await activateLocalCommerceStack(input);
    recordAppFactoryOperation(result.rootPath, "activate-local-commerce-stack", true, result, "operations-ready");
    return result;
  });
  ipcMain.handle("appFactory:openProviderBrowser", async (_e, input: AppFactoryRootRequest) => {
    const result = await prepareProviderBrowserOpen(input);
    // Validate the complete batch before opening the first URL so a later
    // javascript:/file:/custom-scheme value cannot cause a partial launch.
    const safeUrls = result.opened.map((plan) => validateExternalHttpUrl(plan.startUrl));
    for (const url of safeUrls) {
      await shell.openExternal(url);
    }
    recordAppFactoryOperation(result.rootPath, "open-provider-browser", true, result, "operations-ready");
    return result;
  });
  ipcMain.handle("appFactory:captureProviderBrowserSessions", async (_e, input: AppFactoryProviderBrowserSessionRequest) => {
    const result = await captureProviderBrowserSessions(input);
    recordAppFactoryOperation(result.rootPath, "capture-provider-browser-sessions", true, result, "operations-ready");
    return result;
  });
  ipcMain.handle("appFactory:launchProviderBrowserSession", async (_e, input: AppFactoryProviderBrowserLaunchRequest) => {
    const result = await launchProviderBrowserSession(input);
    recordAppFactoryOperation(result.rootPath, "launch-provider-session", result.ok, result, "operations-ready");
    return result;
  });
  registerAppControlDomainIpc(ipcMain, "appFactory:syncProviderBrowserResults", async (input: AppFactoryProviderBrowserResultSyncRequest) => {
    const result = await syncProviderBrowserResults(input);
    recordAppFactoryOperation(result.rootPath, "sync-provider-browser-results", true, result, "operations-ready");
    return result;
  });
  registerAppControlDomainIpc(ipcMain, "appFactory:resolveProviderCredentials", async (input: AppFactoryProviderCredentialResolveRequest) => {
    const result = await resolveProviderCredentials(input);
    recordAppFactoryOperation(result.rootPath, "resolve-provider-credentials", true, result, "operations-ready");
    return result;
  });
  registerAppControlDomainIpc(ipcMain, "appFactory:approveProviderPayment", async (input: AppFactoryProviderPaymentApproveRequest) => {
    const result = await approveProviderPayment(input);
    recordAppFactoryOperation(result.rootPath, "approve-provider-payment", true, result, "operations-ready");
    return result;
  });
  registerAppControlDomainIpc(ipcMain, "appFactory:runSmoke", async (input: AppFactoryRootRequest) => {
    const result = await runAppFactorySmoke(input);
    recordAppFactoryOperation(
      result.rootPath,
      "run-smoke-test",
      result.ok,
      result,
      result.ok ? "smoke-passed" : "smoke-failed",
    );
    return result;
  });
  ipcMain.handle("appFactory:preparePreview", async (_e, input: AppFactoryRootRequest) => {
    const result = await preparePreviewDeploy(input);
    recordAppFactoryOperation(result.rootPath, "deploy-preview", true, result, "preview-ready");
    return result;
  });
  ipcMain.handle("appFactory:startLivePreview", async (event, input: { appId: string; viewLeaseId?: string }) => {
    assertTrustedSitePublishIpcSender(event);
    if (input?.viewLeaseId) {
      const ownerId = event.sender.id;
      if (!appPreviewCleanupOwners.has(ownerId)) {
        appPreviewCleanupOwners.add(ownerId);
        event.sender.once("destroyed", () => {
          releaseAppFactoryPreviewViewsForOwner(ownerId);
          appPreviewCleanupOwners.delete(ownerId);
        });
      }
      return acquireAppFactoryPreviewView(input.appId, input.viewLeaseId, ownerId);
    }
    return startAppFactoryLivePreview(input?.appId);
  });
  ipcMain.handle("appFactory:releaseLivePreview", (event, input: { appId: string; viewLeaseId: string }) => {
    assertTrustedSitePublishIpcSender(event);
    return releaseAppFactoryPreviewView(input?.appId, input?.viewLeaseId, event.sender.id);
  });
  ipcMain.handle("appFactory:stopLivePreview", async (event, input: { appId: string }) => {
    assertTrustedSitePublishIpcSender(event);
    return stopAppFactoryLivePreview(input?.appId);
  });

  ipcMain.handle("workLiveView:importBrowserCookies", async (event) => {
    assertTrustedSitePublishIpcSender(event);
    return importDedicatedBrowserCookies({ authorization: "explicit-user-action" });
  });
  const bindNativeBrowserChat = (event: Electron.IpcMainInvokeEvent, taskScopeId: unknown) => {
    const window = assertTrustedSitePublishIpcSender(event);
    if (typeof taskScopeId !== "string" || !getChat(taskScopeId)) throw new Error("native-browser-chat-missing");
    registerNativeBrowserTask({ ownerId: event.sender.id, window, taskScopeId,
      send: (status) => { if (!event.sender.isDestroyed()) event.sender.send("workLiveView:status", status); } });
    if (!workLiveCleanupOwners.has(event.sender.id)) {
      workLiveCleanupOwners.add(event.sender.id);
      event.sender.once("destroyed", () => { closeWorkLiveViewsForOwner(event.sender.id); workLiveCleanupOwners.delete(event.sender.id); });
    }
    return taskScopeId;
  };
  ipcMain.handle("workLiveView:listTabs", (event, input: { taskScopeId: string }) => {
    // A read of the tabs of a conversation that does not exist (a stale or mistyped id from an agent, a chat deleted meanwhile) has no
    // tabs; it is answered as an empty list instead of "native-browser-chat-missing" (production two Work runs).
    if (typeof input?.taskScopeId === "string" && !getChat(input.taskScopeId)) {
      assertTrustedSitePublishIpcSender(event);
      return { ok: true, tabs: [] };
    }
    const scope = bindNativeBrowserChat(event, input?.taskScopeId);
    return { ok: true, tabs: listWorkBrowserTabs(event.sender.id, scope) };
  });
  ipcMain.handle("workLiveView:createTab", (event, input: { taskScopeId: string; url?: string }) => {
    const scope = bindNativeBrowserChat(event, input?.taskScopeId);
    return createWorkBrowserTab(event.sender.id, scope, input?.url);
  });

  // Native Work live view. Every operation is bound to the requesting renderer;
  // a different window cannot resize, reload, or close its surface by guessing an id.
  ipcMain.handle("workLiveView:open", async (event, input: {
    viewId: string;
    viewLeaseId?: string;
    taskScopeId?: string;
    url: string;
    bounds: import("../shared/types").WorkLiveViewBounds;
    visible?: boolean;
    mode?: "app" | "browser";
  }) => {
    const win = assertTrustedSitePublishIpcSender(event);
    if (input?.mode === "browser") bindNativeBrowserChat(event, input?.taskScopeId);
    const ownerId = event.sender.id;
    if (!workLiveCleanupOwners.has(ownerId)) {
      workLiveCleanupOwners.add(ownerId);
      event.sender.once("destroyed", () => {
        closeWorkLiveViewsForOwner(ownerId);
        workLiveCleanupOwners.delete(ownerId);
      });
    }
    return openWorkLiveView({
      viewId: input?.viewId, url: input?.url, bounds: input?.bounds,
      visible: input?.visible, mode: input?.mode, taskScopeId: input?.taskScopeId,
      viewLeaseId: input?.viewLeaseId,
      ownerId,
      window: win,
      send: (status) => {
        if (!event.sender.isDestroyed()) event.sender.send("workLiveView:status", status);
      },
    });
  });
  ipcMain.handle("workLiveView:setBounds", (event, input: {
    viewId: string;
    viewLeaseId?: string;
    taskScopeId?: string;
    bounds: import("../shared/types").WorkLiveViewBounds;
    visible?: boolean;
  }) => {
    assertTrustedSitePublishIpcSender(event);
    return setWorkLiveViewBounds(event.sender.id, input);
  });
  ipcMain.handle("workLiveView:reload", (event, viewId: string, taskScopeId?: string) => {
    assertTrustedSitePublishIpcSender(event);
    return reloadWorkLiveView(event.sender.id, viewId, taskScopeId);
  });
  ipcMain.handle("workLiveView:navigate", (event, input: { viewId: string; url: string; taskScopeId?: string }) => {
    assertTrustedSitePublishIpcSender(event);
    return navigateWorkLiveView(event.sender.id, input);
  });
  ipcMain.handle("workLiveView:goBack", (event, viewId: string, taskScopeId?: string) => {
    assertTrustedSitePublishIpcSender(event);
    return goBackWorkLiveView(event.sender.id, viewId, taskScopeId);
  });
  ipcMain.handle("workLiveView:goForward", (event, viewId: string, taskScopeId?: string) => {
    assertTrustedSitePublishIpcSender(event);
    return goForwardWorkLiveView(event.sender.id, viewId, taskScopeId);
  });
  ipcMain.handle("workLiveView:close", (event, viewId: string, taskScopeId?: string) => {
    assertTrustedSitePublishIpcSender(event);
    return closeWorkLiveView(event.sender.id, viewId, taskScopeId);
  });
  ipcMain.handle("workLiveView:releaseLease", (event, input: { viewId: string; viewLeaseId: string; taskScopeId?: string }) => {
    assertTrustedSitePublishIpcSender(event);
    return releaseWorkLiveViewLease(event.sender.id, input);
  });
  ipcMain.handle("workLiveView:capture", (event, viewId: string, taskScopeId?: string) => {
    assertTrustedSitePublishIpcSender(event);
    return captureWorkLiveView(event.sender.id, viewId, taskScopeId);
  });
  ipcMain.handle("workLiveView:dispatchInput", (event, input: { viewId: string; input: import("../shared/types").WorkLiveViewInput; taskScopeId?: string }) => {
    assertTrustedSitePublishIpcSender(event);
    return dispatchWorkLiveViewInput(event.sender.id, input);
  });
  ipcMain.handle("appFactory:openLaunchTarget", async (_e, input: AppFactoryRootRequest) => {
    const rootPath = isCloudAppRoot(input.rootPath) ? input.rootPath : path.resolve(input.rootPath);
    const appRecord = getAgentAppByRoot(rootPath);
    if (!appRecord) throw new Error(`Generated app not found: ${input.rootPath}`);
    const result = await openAppLaunchTarget(appRecord);
    recordAgentAppOperation(appRecord.id, "open-launch-target", result.opened, result);
    return result;
  });
  registerAppControlDomainIpc(ipcMain, "appFactory:publishAsTool", async (input: AppFactoryRootRequest) => {
    const result = await publishAppAsTool(input);
    recordAppFactoryOperation(result.rootPath, "publish-as-tool", true, result, "tool-published");
    return result;
  });
  registerAppControlDomainIpc(ipcMain, "appFactory:archive", async (input: AppFactoryRootRequest) => {
    const rootPath = isCloudAppRoot(input.rootPath) ? input.rootPath : path.resolve(input.rootPath);
    const appRecord = getAgentAppByRoot(rootPath);
    if (!appRecord) throw new Error(`Generated app not found: ${input.rootPath}`);
    if (isCloudAppRoot(rootPath)) {
      return recordAgentAppOperation(
        appRecord.id,
        "archive",
        true,
        {
          rootPath,
          archived: true,
          reversible: true,
          storage: "cloud-manifest",
          summary: "Cloud App hidden from local Apps list; manifest can be synced again from Agentlas Cloud.",
        },
        "archived",
      );
    }
    const result = await archiveAppPackage(input);
    return recordAgentAppOperation(appRecord.id, "archive", true, result, "archived");
  });
  registerAppControlDomainIpc(ipcMain, "appFactory:restore", async (input: AppFactoryRootRequest) => {
    const rootPath = isCloudAppRoot(input.rootPath) ? input.rootPath : path.resolve(input.rootPath);
    const appRecord = getAgentAppByRoot(rootPath);
    if (!appRecord) throw new Error(`Generated app not found: ${input.rootPath}`);
    if (isCloudAppRoot(rootPath)) {
      return recordAgentAppOperation(
        appRecord.id,
        "restore",
        true,
        {
          rootPath,
          restored: true,
          storage: "cloud-manifest",
          summary: "Cloud App restored locally from the cached manifest registry.",
        },
        "restored",
      );
    }
    const result = await restoreAppPackage(input);
    return recordAgentAppOperation(appRecord.id, "restore", true, result, "restored");
  });
  registerAppControlDomainIpc(ipcMain, "appFactory:listApps", (chatId?: string) => listAgentApps(chatId));
  registerAppControlDomainIpc(ipcMain, "appFactory:getApp", (id: string) => getAgentApp(id));
  registerAppControlDomainIpc(ipcMain, "appFactory:getAppBySurface", (chatId: string, surfaceId: string) =>
    getAgentAppBySurface(chatId, surfaceId),
  );
  registerAppControlDomainIpc(ipcMain, "appFactory:listOperations", (appId: string) =>
    listAgentAppOperations(appId),
  );

  // ── Meta Agent Factory (local team materialization) ─────
  registerAppControlDomainIpc(ipcMain, "metaAgent:createCommerceTeam", (input: MetaAgentTeamFactoryRequest) =>
    createCommerceAgentTeam(input),
  );

  // ── Tool Factory (agent-made local tools) ───────────────
  registerAppControlDomainIpc(ipcMain, "toolFactory:scaffold", async (input: ToolFactoryScaffoldRequest) => {
    const chat = getChat(input.chatId);
    if (!chat) throw new Error(`Chat not found: ${input.chatId}`);
    const project = chat.projectId ? getProject(chat.projectId) : null;
    const baseDir =
      getChatWorkingFolder(chat.id) ??
      project?.folderPath ??
      userDataPath("generated-tools");
    const result = await scaffoldAgentTool(input, { baseDir });
    const record = recordScaffoldedTool({
      chatId: chat.id,
      projectId: chat.projectId,
      agentId: chat.agentId,
      surfaceId: input.surfaceId,
      actionId: input.actionId,
      scaffold: result,
    });
    return { ...result, record };
  });
  registerAppControlDomainIpc(ipcMain, "toolFactory:runSmoke", async (input: ToolFactoryRootRequest) => {
    const result = await runToolFactorySmoke(input);
    recordToolFactoryOperation(
      result.rootPath,
      "run-smoke-test",
      result.ok,
      result,
      result.ok ? "smoke-passed" : "smoke-failed",
    );
    // 자동등록(REQ2): smoke가 통과하면 생성된 툴의 MCP 어댑터를 즉시 등록한다 → 에이전트가
    // 다음 턴부터 사용자 추가 클릭 없이 바로 호출 가능(buildMcpConfigFile이.mcp.json으로 직렬화).
    // installToolMcp는 멱등(이미 설치돼 있으면 재사용)이라 중복 호출도 안전.
    if (result.ok) {
      try {
        const installed = await installToolMcp({ rootPath: result.rootPath });
        recordToolFactoryOperation(
          result.rootPath,
          "install-mcp",
          true,
          installed,
          "mcp-installed",
          installed.server.id,
        );
      } catch (err) {
        console.error("[tool-factory] auto-install after smoke failed:", err);
      }
    }
    return result;
  });
  registerAppControlDomainIpc(ipcMain, "toolFactory:installMcp", async (input: ToolFactoryRootRequest) => {
    const result = await installToolMcp(input);
    recordToolFactoryOperation(
      result.rootPath,
      "install-mcp",
      true,
      result,
      "mcp-installed",
      result.server.id,
    );
    return result;
  });
  registerAppControlDomainIpc(ipcMain, "toolFactory:archive", async (input: ToolFactoryRootRequest) => {
    const toolRecord = getAgentToolByRoot(path.resolve(input.rootPath));
    if (!toolRecord) throw new Error(`Generated tool not found: ${input.rootPath}`);
    const result = await archiveToolPackage(input);
    return recordAgentToolOperation(toolRecord.id, "archive", true, result, "archived", null);
  });
  registerAppControlDomainIpc(ipcMain, "toolFactory:restore", async (input: ToolFactoryRootRequest) => {
    const toolRecord = getAgentToolByRoot(path.resolve(input.rootPath));
    if (!toolRecord) throw new Error(`Generated tool not found: ${input.rootPath}`);
    const result = await restoreToolPackage(input);
    return recordAgentToolOperation(
      toolRecord.id,
      "restore",
      true,
      result,
      "restored",
      result.restoredServerId,
    );
  });
  registerAppControlDomainIpc(ipcMain, "toolFactory:listTools", (chatId?: string) => listAgentTools(chatId));
  registerAppControlDomainIpc(ipcMain, "toolFactory:getTool", (id: string) => getAgentTool(id));
  registerAppControlDomainIpc(
    ipcMain, "toolFactory:getToolBySurface",
    (chatId: string, surfaceId: string, requestedToolId?: string) =>
      getAgentToolBySurface(chatId, surfaceId, requestedToolId),
  );
  registerAppControlDomainIpc(ipcMain, "toolFactory:listOperations", (toolRecordId: string) =>
    listAgentToolOperations(toolRecordId),
  );

  // ── Plugin Builder (@plugin-make) ──────────────────────
  registerAppControlDomainIpc(ipcMain, "pluginBuilder:start", (input: { chatId: string; seed: PluginBuilderSeed }) =>
    startPluginBuilder(input));
  registerAppControlDomainIpc(ipcMain, "pluginBuilder:draft", (input: { sessionId: string; answers: PluginBuilderAnswers }) =>
    draftPluginBuilder(input));
  registerAppControlDomainIpc(ipcMain, "pluginBuilder:verify", (input: { sessionId: string }) => verifyPluginBuilder(input));
  registerAppControlDomainIpc(ipcMain, "pluginBuilder:install", (input: { sessionId: string }) => installPluginBuilder(input));
  registerAppControlDomainIpc(ipcMain, "pluginBuilder:prove", (input: { sessionId: string }) => provePluginBuilder(input));
  registerAppControlDomainIpc(ipcMain, "pluginBuilder:discard", (input: { sessionId: string }) => discardPluginBuilder(input));
  registerAppControlDomainIpc(ipcMain, "pluginBuilder:listDrafts", (chatId: string) => listPluginBuilderDrafts(chatId));

  // ── migration (OpenClaw / Hermes → Agentlas) ────────────
  registerAppControlDomainIpc(ipcMain, "migration:scan", () => scanMigrationSources());
  registerAppControlDomainIpc(ipcMain, "migration:import", (opts: MigrationOptions) => runMigration(opts));

  // ── invoke (renderer + Mobile Bridge가 공유하는 main-process 권위) ──────
  // DESKTOP_MOBILE_BRIDGE: 실행 상태·스트림·steering 큐는 invocationService만 소유한다.
  invocationService.onEvent(({ runId, event }) => {
    const channel = `invoke:event:${runId}`;
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) {
        try { window.webContents.send(channel, event); } catch {}
      }
    }
  });
  invocationService.onActiveChats(publishLegacyInvocationActiveChats);
  invocationService.onSteerQueueCapacity((chatId) => dispatchOnePreflightSteers(undefined, chatId));
  invocationService.onSettled(({ chatId }) => {
    setImmediate(() => {
      try { dispatchOnePreflightSteers(undefined, chatId); }
      catch { /* Exact queued rows remain durable; no uncertain claim is replayed. */ }
    });
  });
  // An open submission is driven by the renderer document that opened it. When that document ends with Main's epoch
  // unchanged (reload, crash, closed window), its submission is held so the chat takes new messages again; the
  // renderer's saved send can take it over once (beginOnePreflightSubmission resume).
  const preflightSubmissionRenderers = createPreflightSubmissionRenderers((submissionId) => {
    const receipt = releaseOnePreflightSubmissionOfGoneRenderer(submissionId);
    console.info("[one-preflight] renderer gone; open submission released", { submissionId, state: receipt?.state ?? "absent" });
  });
  ipcMain.handle("invoke:preflightSubmissionBegin", (_event, input: OnePreflightSubmissionInput) => {
    assertTrustedSitePublishIpcSender(_event);
    // A room the personal agent runs takes no owner-typed message.
    assertOwnerMayWriteRoom(input?.chatId);
    const configuredOwner = configuredNativeGuiOwner();
    if (configuredOwner && isAppControlEvent(_event)) throw new Error("native_gui_original_renderer_required");
    // The submission carries the epoch of the owner invoke:run will start this turn in; stamping the configured
    // native owner while invoke:run started on Desktop refused every One message with one_preflight_submission_changed
    // (1.2.89, 2026-10-10T21:05Z).
    const native = ownerTurnStarter(configuredOwner, input?.chatId);
    // Another live window is still preparing this exact send; it is never taken over under that window.
    if (typeof input?.submissionId === "string"
      && preflightSubmissionRenderers.ownership(input.submissionId, _event.sender) === "other-live-document") {
      throw new Error("one_preflight_submission_owned_elsewhere");
    }
    const receipt = beginOnePreflightSubmission(input, native ? native.assertCanStart(randomUUID()).bootId : rendererInvocationProcessEpoch);
    if (receipt.state === "open") preflightSubmissionRenderers.bind(receipt.submissionId, _event.sender);
    else preflightSubmissionRenderers.forget(receipt.submissionId);
    return receipt;
  });
  ipcMain.handle("invoke:preflightSteerEnqueue", (_event, input: OnePreflightSteerInput) => {
    assertTrustedSitePublishIpcSender(_event);
    assertOwnerMayWriteRoom((input as { chatId?: unknown } | null)?.chatId);
    if(configuredNativeGuiOwner())authorizeNativeGuiRenderer(_event);
    const receipt = enqueueOnePreflightSteer(input);
    captureNativePreflightSteerGesture(_event,receipt);
    // Commit acceptance before dispatch work. A busy Main must not turn its
    // provider handoff latency into an uncertain intake acknowledgement.
    setImmediate(() => {
      try { dispatchOnePreflightSteers(input.submissionId); }
      catch { /* The accepted row remains durable and discoverable by its exact ID. */ }
    });
    return receipt;
  });
  ipcMain.handle("invoke:preflightSteers", (_event, chatId: string) => {
    assertTrustedSitePublishIpcSender(_event);
    return listOnePreflightSteers(chatId);
  });
  ipcMain.handle("invoke:preflightSteerReceipt", (_event, input: OnePreflightSteerLookupInput) => {
    assertTrustedSitePublishIpcSender(_event);
    return getOnePreflightSteerReceipt(input);
  });
  ipcMain.handle("invoke:preflightSubmissionHold", (_event, submissionId: string) => {
    assertTrustedSitePublishIpcSender(_event);
    const receipt = holdOnePreflightSubmission(submissionId);
    if (receipt && receipt.state !== "open") preflightSubmissionRenderers.forget(submissionId);
    return receipt;
  });
  // The owner's message is accepted by the per-chat send queue: it starts here when the chat is free, otherwise it waits
  // there (saved, shown once, retried silently) and starts by itself. See invocation/renderer-send-queue.ts.
  let queuedOwnerCustodyInstance: ReturnType<typeof createQueuedOwnerInputCustody> | undefined;
  const queuedOwnerCustody = () => queuedOwnerCustodyInstance ??= createQueuedOwnerInputCustody({
    db: getDb(), epoch: rendererInvocationProcessEpoch,
    running: runId => queuedSendRunState(runId) === "running", placement: queuedSendPlacement,
  });
  let rendererSendQueueInstance: ReturnType<typeof createRendererSendQueue> | undefined;
  const followupOwnerDigest = (request: McpInvocationRequest) => {
    const session = getAuthSession(), chat = getChat(request.chatId);
    if (session.signedIn && !session.accountFingerprint) throw new Error("followup_account_unknown");
    if (!chat || chat.archivedAt) throw new Error("followup_chat_unavailable");
    return createHash("sha256").update(JSON.stringify({signedIn:session.signedIn,account:session.accountFingerprint ?? null,workspace:session.workspaceId ?? null,
      chat:{agentId:chat.agentId,firmId:chat.firmId,projectId:chat.projectId,seatId:chat.seatId,originSurface:chat.originSurface}})).digest("hex");
  };
  const followupCustody = () => createFollowupCustodyStore({
    db: getDb(),
    accountDigest: followupOwnerDigest,
    appendUserMessage: request => appendChatMessage(request.chatId, "user", request.userPrompt,
      request.images?.length || request.fileGroupId
        ? { ...(request.images?.length ? { images: request.images } : {}), ...(request.fileGroupId ? { fileGroupId: request.fileGroupId } : {}) }
        : undefined),
  });
  const rendererSendQueue = () => rendererSendQueueInstance ??= createRendererSendQueue(
    (event, req, boundary) => startRendererInvocation(event, req, boundary) as Promise<{ runId: string }>,
    {
      followupAccountDigest: followupOwnerDigest,
      recoverFollowups: accept => {
        const custody = followupCustody();
        for (const row of custody.recoverable()) {
          try {
            const original = JSON.parse(row.request_json) as McpInvocationRequest;
            const request = rendererInvocationRequestForStart(original);
            custody.handoff({chatId:row.chat_id,intentId:row.intent_id,expectedRunId:row.origin_run_id,text:original.userPrompt,fallbackRequest:original},(_saved,messageId) => {
              const accepted=accept(request,row.intent_id,messageId);
              return {id:accepted.id,messageId:(accepted.userRow as {id:string}).id};
            });
          } catch { /* Changed account/resources remain captured and inert. */ }
        }
      },
      custody: queuedOwnerCustody(),
      sanitizeRequest: rendererInvocationRequestForStart,
      senderTrusted: (event) => { try { assertTrustedSitePublishIpcSender(event); return true; } catch { return false; } },
      onQueued: holdQueuedOnePreflightSubmission,
      recordedOwnerSteer: (chatId, intentId) => readRecordedOwnerSteer(chatId, intentId)?.steer ?? null,
      beforeQueuedStart: (event, request) => {
        assertTrustedSitePublishIpcSender(event);
        if (!request.preflightSubmissionId) return;
        const nativeOwner = ownerTurnStarter(configuredNativeGuiOwner(), request.chatId);
        const epoch = nativeOwner ? nativeOwner.assertCanStart(request.runId!).bootId : rendererInvocationProcessEpoch;
        resumeQueuedOnePreflightSubmission(request, epoch);
      },
    });
  const startRendererInvocation = async (_event: IpcMainInvokeEvent, req: McpInvocationRequest, queuedBoundary?: RendererSourceBoundary) => {
    assertTrustedSitePublishIpcSender(_event);
    noteInvocationRunReceived(req?.runId);
    const configuredOwner = configuredNativeGuiOwner();
    if (configuredOwner && isAppControlEvent(_event)) throw new Error("native_gui_original_renderer_required");
    const preflightSubmissionId = req?.preflightSubmissionId;
    if (preflightSubmissionId !== undefined && (typeof preflightSubmissionId !== "string"
      || !preflightSubmissionId || !req.oneMode)) {
      throw new Error("one_preflight_submission_invalid_run");
    }
    const request = rendererInvocationRequestForStart(req);
    request.runId ??= randomUUID();
    // The owner typed this in the composer: the one place a window's request is the owner's own words. A caller that reached this channel as an app-control
    // agent is not the owner speaking.
    // TR-desktop (companion-permission-cap.ts): the owner's own permission chip is the ceiling for work the server hands over; Main keeps one copy of it, from this place only.
    if (!isAppControlEvent(_event)) { markOwnerSpoke(request); recordOwnerPermissionChip(request); }
    const nativeOwner = ownerTurnStarter(configuredOwner, request.chatId);
    const invocationOwnerEpoch = nativeOwner ? nativeOwner.assertCanStart(request.runId).bootId : rendererInvocationProcessEpoch;
    if (preflightSubmissionId) {
      assertOnePreflightSubmissionReady(preflightSubmissionId, request, invocationOwnerEpoch);
    }
    // Check the durable reservation before One's asynchronous preflight. Exact
    // retries and a different run in the same pending chat must never cross
    // Main's execution boundary, even after a Desktop restart.
    const existingAdmission = getInvocationAdmission(request.runId);
    if (existingAdmission) {
      throw new Error(existingAdmission.chatId === request.chatId
        ? `invocation_admission_${existingAdmission.status}; inspect invoke:receipt for this runId`
        : "invocation_admission_run_identity_conflict");
    }
    if (getPendingInvocationAdmissionForChat(request.chatId)) {
      throw new Error("invocation_admission_chat_pending");
    }
    let durableAdmission: InvocationAdmissionIdentity | null = null;
    let reservationFrontier: ReturnType<typeof createFreshReservationFrontier> | null = null;
    let localReservationRefusalReason = "renderer_local_setup_refused";
    const reserveAdmission = (): InvocationAdmissionIdentity => {
      if (durableAdmission) return durableAdmission;
      const candidate = {
        runId: request.runId!,
        chatId: request.chatId,
        canonicalRequestJson: canonicalInvocationRequestJson(request),
        ownerProcessEpoch: invocationOwnerEpoch,
      };
      const reserved = createInvocationAdmission(candidate);
      if (reserved.kind !== "created") {
        throw new Error(`invocation_admission_${reserved.kind === "conflict" ? reserved.reason : reserved.admission.status}`);
      }
      durableAdmission = candidate;
      reservationFrontier = createFreshReservationFrontier({
        tryReject: () => getDb().transaction(() => {
          // Local setup has not claimed a writer. Any exact run owner is not
          // this fresh reservation's authority, including legacy/foreign rows.
          if (createInvocationRunOwnerStore({ getDb }).getOwnerByRunId(candidate.runId)) return false;
          return decideInvocationAdmission({ ...candidate, decision: "rejected", reasonCode: localReservationRefusalReason,
            noStartProof: { kind: "owner-start-boundary-not-crossed", verifiedOwnerProcessEpoch: candidate.ownerProcessEpoch } }).kind === "rejected";
        }).immediate(),
        schedule: (retry, delayMs) => { setTimeout(retry, delayMs).unref(); },
        onFailure: () => console.warn("[invocation] exact unstarted renderer reservation cleanup pending", { runId: candidate.runId }),
      });
      return candidate;
    };
    // One's intent and personal-memory judges belong to the One surface only.
    // A Work project turn goes directly to the project execution contract and
    // must not silently spend time in, or inherit policy from, One's judges.
    if (request.oneMode === true) {
      // T7 읽기 전용 아카이브(SEAT-SESSION-PLAN-v2 I3) — 해체된 좌석의 세션은 열람만
      // 가능하다. 권위 가드는 여기(렌더러 우회 불가)이고, 거절 문구는 막다른 길이
      // 아니라 다음 행동(새 단톡으로 이어가기)을 함께 낸다. Work 표면은 무접촉.
      if (request.chatId) {
        const seat = getSeatForChat(request.chatId);
        if (seat?.dissolvedAt) {
          throw Object.assign(new Error(
            currentUiLocale() === "ko"
              ? "이 단톡은 해체되어 기록으로만 보존됩니다. 같은 멤버로 새 단톡을 만들어 이어가세요."
              : "This group chat was dissolved and is kept as a read-only archive. Start a new group chat with the same members to continue.",
          ), { code: "seat_dissolved" });
        }
        /*
         * ★ 나간 사람은 대답하지 않는다 (UX-D-4).
         *
         * 대화에는 "나갔습니다" 구분선이 찍히는데 바로 그 밑에서 그 팀원이 정상적으로
         * 대답하고 있었다. 담당이 자리를 비워도 `chats.agent_id` 는 마지막 담당을 그대로
         * 들고 있고, 실행은 그 owner 를 무조건 참여자로 세우기 때문이다. 화면 가드는
         * 렌더러가 우회할 수 있으므로 권위 가드는 해체와 같은 자리에 둔다.
         *
         * **떠났다는 것을 증명할 수 있을 때만** 막는다 — 열린 점유가 없다는 사실만으로는
         * "나갔다"가 아니다(좌석 원장이 아직 시딩되지 않은 구세대 대화도 0행이다).
         * 점유 이력이 있는데 열린 행이 하나도 없을 때, 그때만 사람이 자리를 뜬 것이다.
         * 없는 데이터를 사실로 승격시키지 않는다.
         */
        {
          let departed = false;
          let directAgentChanged = false;
          // A delegated division keeps its parent's seat; that seat's occupant
          // is the parent agent, not proof that the delegated teammate left.
          if (seat && seat.inheritedFromParent !== true && seat.kind === "solo" && seat.occupants.length === 0) {
            try {
              departed = listSeatOccupantHistory(seat.id).length > 0;
            } catch {
              // 좌석 이력을 못 읽으면 증명이 없는 것이다 — 막지 않는다.
            }
          }
          /*
           * 좌석을 비우기 전(이 수리 이전)에 보관된 팀원은 좌석 원장에 열린 점유가 그대로
           * 남아 있다. 그 사람도 조직에서는 이미 나간 사람이므로, 조직 원장 쪽 사실로도
           * 같은 판정을 내린다 — 안 그러면 "예전에 보관한 사람만 계속 대답하는" 상태가 남는다.
           */
          if (!departed) {
            try {
              const ownerAgentId = getChat(request.chatId)?.agentId;
              if (ownerAgentId) {
                const owner = getOneOrgState().members
                  .find((member) => member.installedAgentId === ownerAgentId);
                departed = Boolean(owner?.archivedAt);
              }
            } catch {
              // 조직 상태를 못 읽으면 증명이 없는 것이다 — 막지 않는다.
            }
          }
          if (seat && seat.inheritedFromParent !== true && seat.kind === "solo" && seat.occupants.length > 0) {
            const sessionAgentId = getChat(request.chatId)?.agentId;
            directAgentChanged = Boolean(
              sessionAgentId
              && !seat.occupants.some((occupant) => occupant.agentId === sessionAgentId),
            );
          }
          /*
           * A teammate the owner ARCHIVED is not one who "is no longer available": it comes back with a restore, so the refusal says that
           * (the same sentence and code the invocation's own refusal uses, mcp/client.ts agent_archived), never "start a new session"
           * (desktop repair 10, F2: trial). Same stop as before - nothing is sent, nothing is retried - only the cause is named.
           */
          const archivedOwnerId = getChat(request.chatId)?.agentId;
          let archivedBy: "storage" | "org" | null = null;
          try {
            if (archivedOwnerId) {
              archivedBy = isAgentArchived(archivedOwnerId) ? "storage"
                : getOneOrgState().members.find((member) => member.installedAgentId === archivedOwnerId)?.archivedAt ? "org" : null;
            }
          } catch { /* an unreadable archive state is no proof: the ordinary reading below */ }
          if (archivedBy) {
            // The code travels as `.code`: the single IPC boundary (development-effect-policy) prefixes it across Electron IPC. The storage archive is
            // restored in Settings (the invocation's own sentence), the org archive in the org chart (the room join's sentence): each names its own way back.
            const ko = currentUiLocale() === "ko";
            throw Object.assign(new Error(archivedBy === "storage"
              ? tStatus(pickLocale({ locale: currentUiLocale() }), "errAgentArchived")
              : oneMemberUnavailableSentence("seat_archived", ko ? "ko" : "en")), { code: archivedBy === "storage" ? "agent_archived" : "seat_archived" });
          }
          if (departed || directAgentChanged) {
            throw Object.assign(new Error(
              currentUiLocale() === "ko"
                ? "이 세션의 팀원이 더 이상 없습니다. 새 세션을 시작해 주세요."
                : "This session's teammate is no longer available. Start a new session to continue.",
            ), { code: "session_teammate_unavailable" });
          }
        }
      }

    }
    const mainAdmission = admitMainInvocation(request.chatId, request.runId);
    if (!mainAdmission) throw new Error("native_invocation_admission_required");
    const acceptedAdmission = reserveAdmission();
    if (preflightSubmissionId) {
      try {
        reserveOnePreflightParent(preflightSubmissionId, request.runId, request, invocationOwnerEpoch);
      } catch (cause) {
        // No call to start has happened. Close only this proven pre-start
        // admission; a failed reservation must not strand the chat pending.
        localReservationRefusalReason = "one_preflight_parent_reservation_refused";
        reservationFrontier!.closeBeforeSource();
        holdOnePreflightSubmission(preflightSubmissionId);
        throw cause;
      }
    }
    try {
      const localPreparation = nativeOwner ? undefined : createRendererInvocationPreparation(acceptedAdmission);
      const enterSource = () => {
        queuedBoundary?.enterSource();
        return reservationFrontier!.enterSource(() => nativeOwner
          ? nativeOwner.startReserved(_event, request, mainAdmission, acceptedAdmission)
          : invocationService.startNativePrepared(request, localPreparation!, mainAdmission, acceptedAdmission));
      };
      const startResult = queuedBoundary?.startSource ? queuedBoundary.startSource(enterSource) : enterSource();
      // Parent capture and ordered signed start packet precede this wakeup.
      // Intake is independent of the preparation/start result ACK.
      if (nativeOwner && preflightSubmissionId) dispatchOnePreflightSteers(preflightSubmissionId);
      const started = await startResult;
      if (preflightSubmissionId) {
        try {
          bindOnePreflightSubmission(preflightSubmissionId, started.runId, request, invocationOwnerEpoch);
          preflightSubmissionRenderers.forget(preflightSubmissionId);
          dispatchOnePreflightSteers(preflightSubmissionId);
        } catch (cause) {
          // The parent has already crossed admitted+invoke_started. Never turn
          // this post-start queue failure into permission to resend the parent.
          holdOnePreflightSubmission(preflightSubmissionId);
          console.error("[invocation] preflight steer bind failed", cause);
        }
      }
      return started;
    } catch (cause) {
      // Only local setup before source entry is ours to reject. An invoked
      // source owns its actual no-start proof, including synchronous throws.
      reservationFrontier!.closeBeforeSource();
      // A refusal that only means "not ready yet" is retried by the send queue, which saves the message once itself.
      if ((isTransientSendRefusal(cause) || undispatchedStartWaits(cause, request.runId)) && canQueuePendingSend(request, queuedOwnerCustody().canQueue(request))) throw cause;
      // The renderer has already accepted and displayed this turn. Several
      // Main-owned start gates (participant snapshot, capability claim, durable
      // run receipt) execute before runMcpInvocation reaches its normal
      // transcript write. Preserve the person's message even when one of those
      // gates refuses the run; otherwise a reload makes the request disappear.
      // A response-loss retry using the same runId is refused by start once
      // invoke_started exists. That refusal must not append a second user turn
      // to an invocation which may already be affecting the outside world.
      // If the receipt lookup itself fails, fail closed on transcript writes.
      let previouslyRecorded = true;
      try {
        // A rejected start may have bound the same request ID to a user row
        // without ever reaching invoke_started. Treat either durable marker
        // as a consumed transcript identity, including mismatched reuses.
        const priorPrompt = request.runId ? getDb().prepare(
          "SELECT 1 AS found FROM run_events WHERE run_id = ? AND kind = 'invoke_prompt_bound' LIMIT 1",
        ).get(request.runId) as { found?: number } | undefined : undefined;
        previouslyRecorded = Boolean(request.runId && (hasInvocationRunReceipt(request.runId) || priorPrompt?.found === 1));
      }
      catch { /* Unknown is not proof that this is a fresh rejected prompt. */ }
      if (!previouslyRecorded && !request.agentAppMode && request.chatId && request.promptOrigin !== "system") {
        const row = appendChatMessage(request.chatId, "user", request.userPrompt,
          request.images?.length || request.fileGroupId
            ? { ...(request.images?.length ? { images: request.images } : {}), ...(request.fileGroupId ? { fileGroupId: request.fileGroupId } : {}) }
            : undefined);
        autoTitleFromFirstMessage(request.chatId, request.userPrompt);
        if (request.runId) {
          // The preflight marker is Main-owned and captures the Goal before
          // service.start's synchronous gate. Carry that exact identity into
          // the no-start prompt receipt; it is a durable direction link, not
          // permission to resume or replay the rejected request.
          let goalId: string | null = null;
          try { goalId = getInvocationPreflightGoalId(request.runId, request.chatId); } catch { /* no marker, no inferred Goal */ }
          tryRecordRunEvent({
            runId: request.runId,
            chatId: request.chatId,
            kind: "invoke_prompt_bound",
            payload: {
              promptMessageId: row.id,
              startRejected: true,
              ...(goalId ? { goalId } : {}),
            },
          });
        }
      }
      throw cause;
    }
  };
  // Resume persisted owner messages at host startup, including after an update;
  // the queue itself waits for a live trusted page and original account.
  rendererSendQueue();
  // A lead room whose last line is the owner's own lost its answer with the previous run of the app: one honest line, once.
  setImmediate(() => { try { recoverInterruptedLeadRooms(); } catch { /* the rooms stay as they are */ } });
  // Desktop repair 11 (N2): a single turn the app's sudden end cut off (no end row, no host stop cause) gets one plain line, once; nothing is run again by itself.
  setImmediate(() => { try { invocationService.noteCutOffOwnerTurns(); } catch { /* the next start looks again */ } });
  onAuthSessionRestored(() => rendererSendQueueInstance?.resumeCustodiedInputs(true));
  ipcMain.handle("invoke:run", async (_event, req: McpInvocationRequest) => {
    assertTrustedSitePublishIpcSender(_event);
    assertOwnerMayWriteRoom(req?.chatId);
    // A group room under the lead model: the lead (or the member the message names) takes it; the room chat runs nothing.
    const leadRouted = routeLeadRoomOwnerMessage(req, "owner", !isAppControlEvent(_event));
    if (leadRouted) return leadRouted;
    return rendererSendQueue().run(_event, req);
  });
  ipcMain.handle("invoke:currentTurn", async (_event, chatId: string) => {
    assertTrustedSitePublishIpcSender(_event);
    if (typeof chatId !== "string" || !chatId) throw new Error("invocation_steer_invalid_chat_id");
    const durable = await durableOwnerTextRoutes().currentTurn(_event, chatId);
    if (durable !== NOT_DAEMON_OWNED) return durable;
    const native = configuredNativeGuiControls();
    if (native && (native.hasChat(chatId) || configuredNativeGuiOwner()?.activeAuthorityChatIds().includes(chatId))) return native.currentTurn(_event, chatId);
    return invocationCurrentTurnControl.currentTurn(chatId);
  });
  const steerCurrentTurnFromRenderer = async (_event: IpcMainInvokeEvent, input: import("../shared/types").InvocationCurrentTurnSteerRequest) => {
    const durable = await durableOwnerTextRoutes().steerCurrentTurn(_event, input);
    if (durable !== NOT_DAEMON_OWNED) return durable;
    const owner = configuredNativeGuiOwner(), controls = configuredNativeGuiControls();
    if (controls && (controls.hasChat(input.chatId) || owner?.activeAuthorityChatIds().includes(input.chatId))) {
      const binding = owner?.activeAuthorityChatIds().includes(input.chatId) ? owner.capturedTextBinding(input.chatId, input.expectedRunId) : controls.observedTextBinding(_event,input.chatId);
      if(binding.runId!==input.expectedRunId)throw new Error("invocation_steer_stale_run");
      return controls.ownerText(_event,binding,input.intentId,input.text,"current").then(r=>({chatId:r.chatId,intentId:r.intentId,runId:r.runId,promptHash:r.promptHash,messageId:r.messageId,status:r.sourceStatus,...(r.code?{code:r.code}:{})}));
    }
    return invocationCurrentTurnControl.steerCurrentTurn(input);
  };
  ipcMain.handle("invoke:followupCustodyVersion", (_event) => {
    assertTrustedSitePublishIpcSender(_event);
    if (!getDb().prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='invocation_followup_custody'").get()) throw new Error("followup_custody_unavailable");
    return 2 as const;
  });
  ipcMain.handle("invoke:steerCurrentTurn", async (_event, input: import("../shared/types").InvocationCurrentTurnSteerRequest) => {
    assertTrustedSitePublishIpcSender(_event);
    assertOwnerMayWriteRoom(input?.chatId);
    const queued = rendererSendQueue();
    if (input?.fallbackRequest) {
      // Validate/strip renderer authority exactly as invoke:run does. Capture
      // hashes the immutable wire intention; only this normalized copy executes.
      const request = rendererInvocationRequestForStart(input.fallbackRequest);
      const custody = followupCustody(), captured = custody.capture(input);
      const observe = () => queued.currentTurnReceiptFor(input.chatId,input.intentId) ?? custody.receipt(input.chatId,input.intentId)!;
      const controls = configuredNativeGuiControls(), guiOwner = configuredNativeGuiOwner();
      let currentTurnCompatible = invocationService.followupCurrentTurnMatches(input.chatId,input.expectedRunId,request);
      const locallyOwned = invocationService.currentTurn(input.chatId)?.runId === input.expectedRunId;
      let daemonOwned = false;
      if (!locallyOwned) {
        try { daemonOwned = Boolean(controls?.hasChat(input.chatId) || guiOwner?.activeAuthorityChatIds().includes(input.chatId)
          || controls?.durableDaemonTextBinding(_event,input.chatId,{expectedRunId:input.expectedRunId})); }
        catch { daemonOwned = Boolean(controls || guiOwner); }
      }
      // Capability is per authenticated peer and exact shared-store capture,
      // not Main's version. Unknown older peers keep the saved input inert.
      if (daemonOwned) {
        let compatible = false;
        try {
          const peer = await controls?.followupCustodyVersion(_event,input.chatId,input.intentId,captured.row.request_hash);
          compatible = Boolean(peer);
          currentTurnCompatible = peer?.currentTurnCompatible === true;
        } catch { /* no original intake was attempted */ }
        if (!compatible) return {...observe(),code:"followup_owner_capability_unconfirmed",messageCustody:"unconfirmed" as const};
      }
      const handoff = () => {
        const id = custody.handoff(input, (_original, messageId) => {
          const accepted = queued.acceptCurrentTurnFallback(_event,request,input.intentId,messageId);
          return {id:accepted.id,messageId:(accepted.userRow as {id:string}).id};
        });
        if (id) void queued.queue.pumpNow(input.chatId).catch(() => { /* Durable queue owns recovery. */ });
        return observe();
      };
      if (!captured.fresh) return input.resume === true ? handoff() : observe();
      // Current-turn controls are text-only. Inline image bytes take the exact
      // next-turn request; opaque refs stay captured until their own reprepare.
      if (!currentTurnCompatible || request.images?.length || request.fileGroupId || request.oneAttachmentRef || request.oneTeamPreflightRef) return handoff();
      try {
        const original = {chatId:input.chatId,intentId:input.intentId,expectedRunId:input.expectedRunId,text:input.text};
        if (locallyOwned) invocationService.steerCurrentTurn(original);
        else await steerCurrentTurnFromRenderer(_event, original);
        return observe();
      } catch (cause) {
        if (isTransientSendRefusal(cause)) return handoff();
        // Even a failed reply cannot undo durable capture or authorize replay.
        // An exact saved source, if present, is authoritative; otherwise unknown.
        return observe();
      }
    }
    const waiting = input && typeof input.chatId === "string" ? queued.currentTurnReceiptFor(input.chatId, input.intentId) : null;
    if (waiting) return waiting;
    // A stale/older renderer may still hold the same v2 intent. Observing that
    // original cannot create a second source through the legacy entry point.
    const capturedLegacy = input && typeof input.chatId === "string" ? followupCustody().receipt(input.chatId,input.intentId) : null;
    if (capturedLegacy) {
      if (capturedLegacy.messageCustody !== "exact" || ["rejected","uncertain"].includes(capturedLegacy.status)) throw new Error("followup_original_preserved");
      return capturedLegacy;
    }
    try { return await steerCurrentTurnFromRenderer(_event, input); }
    catch (cause) {
      if (!isTransientSendRefusal(cause) || typeof input?.text !== "string") throw cause;
      // The reply was lost with the channel (native_auth_channel_lost,...): the service may have recorded this exact intent. Its own
      // record answers, and the words are not sent a second time as the next message.
      const recorded = isPossiblyRecordedSendRefusal(cause) && typeof input.intentId === "string"
        ? readRecordedOwnerSteer(input.chatId, input.intentId) : null;
      if (recorded) return recorded.currentTurn;
      // The turn the text was addressed to is gone or not reachable: it goes as the next message, with the same
      // execution choices the owner's last turn ran with (a host-written turn, e.g. a read-only teammate report, is not one).
      let permissions: McpInvocationRequest["permissions"] = "read";
      try { permissions = invocationService.latestOwnerReceipt(input.chatId)?.executionPermission ?? "read"; } catch { /* read-only is the safe default */ }
      const fallbackRequest = {
        chatId: input.chatId, userPrompt: input.text, oneMode: true, taskIntent: "conversation",
        locale: currentUiLocale(), onePermissionMode: "auto", permissions, sessionRouting: false,
      } as McpInvocationRequest;
      const legacyInput = {...input,fallbackRequest}, custody = followupCustody();
      const captured = custody.capture(legacyInput);
      const controls = configuredNativeGuiControls();
      let daemonOwned = false;
      try { daemonOwned = Boolean(controls?.hasChat(input.chatId) || configuredNativeGuiOwner()?.activeAuthorityChatIds().includes(input.chatId)
        || controls?.durableDaemonTextBinding(_event,input.chatId,{expectedRunId:input.expectedRunId})); }
      catch { daemonOwned = Boolean(controls || configuredNativeGuiOwner()); }
      if (daemonOwned) {
        let compatible = false;
        try { compatible = Boolean(await controls?.followupCustodyVersion(_event,input.chatId,input.intentId,captured.row.request_hash)); } catch { /* original remains captured */ }
        if (!compatible) throw cause;
      }
      custody.handoff(legacyInput, (request,messageId) => {
        const accepted = queued.acceptCurrentTurnFallback(_event,rendererInvocationRequestForStart(request),input.intentId,messageId);
        return {id:accepted.id,messageId:(accepted.userRow as {id:string}).id};
      });
      const receipt = queued.currentTurnReceiptFor(input.chatId, input.intentId);
      if (receipt) return receipt;
      throw cause;
    }
  });
  ipcMain.handle("invoke:currentTurnSteerReceipt", async (_event, input: { chatId: string; intentId: string }) => {
    assertTrustedSitePublishIpcSender(_event);
    if (!input || typeof input.chatId !== "string" || !input.chatId || typeof input.intentId !== "string"
      || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(input.intentId)) throw new Error("invocation_steer_invalid_lookup");
    const pendingReceipt = rendererSendQueue().currentTurnReceiptFor(input.chatId, input.intentId);
    if (pendingReceipt) return pendingReceipt;
    const capturedReceipt = followupCustody().receipt(input.chatId,input.intentId);
    if (capturedReceipt) return capturedReceipt;
    try {
    const durable = await durableOwnerTextRoutes().currentTurnSteerReceipt(_event, input);
    if (durable !== NOT_DAEMON_OWNED) return durable;
    const owner=configuredNativeGuiOwner(),controls=configuredNativeGuiControls();
    if(controls&&(controls.hasChat(input.chatId)||owner?.activeAuthorityChatIds().includes(input.chatId))){const binding=owner?.activeAuthorityChatIds().includes(input.chatId)?owner.capturedTextBinding(input.chatId):controls.observedTextBinding(_event,input.chatId);return await controls.ownerTextReceipt(_event,binding,input.intentId).then(r=>r?{chatId:r.chatId,intentId:r.intentId,runId:r.runId,promptHash:r.promptHash,messageId:r.messageId,status:r.sourceStatus,...(r.code?{code:r.code}:{})}:null);}
    return invocationCurrentTurnControl.currentTurnSteerReceipt(input.chatId, input.intentId);
    } catch (cause) {
      if (isTransientSendRefusal(cause)) return null;
      throw cause;
    }
  });
  const steerFromRenderer = async (_event: IpcMainInvokeEvent, req: McpInvocationRequest, intentId?: string) => {
    const request = rendererInvocationRequest(req);
    const durable = await durableOwnerTextRoutes().steer(_event, request, intentId);
    if (durable !== NOT_DAEMON_OWNED) return durable;
    const owner=configuredNativeGuiOwner(),controls=configuredNativeGuiControls();
    if(controls&&(controls.hasChat(request.chatId)||owner?.activeAuthorityChatIds().includes(request.chatId))){
      const intent=intentId??randomUUID(), kind=request.steeringMode==="interrupt"?"interrupt":"queue";
      if(owner?.activeAuthorityChatIds().includes(request.chatId)){const binding=owner.textInputBinding(_event,request);return controls.ownerText(_event,binding,intent,request.userPrompt,kind).then(r=>r.result);}
      return controls.recoveredTextBinding(_event,request).then(binding=>controls.ownerText(_event,binding,intent,request.userPrompt,kind)).then(r=>r.result);
    }
    // A direction for an idle chat whose turns start in the daemon would start a turn here, and this process's
    // resident Codex then holds the chat's thread, so the daemon's next turn is refused ("already has an active
    // writer") until it exits (production 1.2.93, 03:50Z). One's outbox sends it as a new message instead.
    if (request.oneMode === true && ownerTurnStarter(owner, request.chatId) && !invocationService.activeChatIds().includes(request.chatId)
      && !getPendingInvocationAdmissionForChat(request.chatId)) throw new Error("invocation_steer_native_turn_required");
    // The owner typed this direction (invocation/owner-spoke.ts): when it starts a turn of its own or waits to become the chat's next one, that turn is one the owner
    // spoke into. The checks above ran on the request without the marker, which is not an execution choice. An app-control agent is not the owner speaking.
    return invocationService.steerFromOwner(
      isAppControlEvent(_event) ? request : markOwnerSpoke({ ...request }), intentId, admitMainInvocation(request.chatId),
    );
  };
  const steerOrQueueOwnerText = async (_event: IpcMainInvokeEvent, req: McpInvocationRequest, intentId?: string) => {
    // Text that cannot join the current turn right now (the run just ended, or its process changed) is not an error the
    // owner has to see: it is accepted and runs as the next message.
    const queued = rendererSendQueue();
    const waiting = intentId ? queued.steerReceiptFor(req?.chatId, intentId) : null;
    if (waiting) return waiting;
    try { return await steerFromRenderer(_event, req, intentId); }
    catch (cause) {
      // A reply lost with the channel is not "nothing was recorded": the background service answers from its own record of this
      // intent (shared store), so the same words are never delivered a second time as the next message.
      const recorded = intentId && isPossiblyRecordedSendRefusal(cause) ? readRecordedOwnerSteer(req?.chatId, intentId) : null;
      if (recorded) return recorded.steer;
      const accepted = queued.acceptRefusedSteer(_event, rendererInvocationRequest(req), intentId, cause);
      if (accepted) return accepted;
      throw cause;
    }
  };
  ipcMain.handle("invoke:steer", async (_event, req: McpInvocationRequest, intentId?: string) => {
    assertTrustedSitePublishIpcSender(_event);
    // The refused-approval note ("No, and do this instead") reaches the room through steerOrQueueOwnerText directly, not
    // through this channel: it is part of answering the card, which stays possible in a personal agent's room.
    assertOwnerMayWriteRoom(req?.chatId);
    return steerOrQueueOwnerText(_event, req, intentId);
  });
  // The owner's line of a refused approval ("No, and do this instead") rides the very same path as a message typed in the
  // room. A phone's answer has no renderer event of its own: the app's live page stands in, exactly as the send queue's
  // replacement sender does for a closed window.
  installApprovalOwnerNoteSender((request, intentId, event) =>
    steerOrQueueOwnerText((event ?? liveAppControlRendererEvent() ?? undefined) as IpcMainInvokeEvent, request, intentId));
  ipcMain.handle("invoke:steerReceipt", async (_event, input: { chatId: string; intentId: string }) => {
    assertTrustedSitePublishIpcSender(_event);
    if (!input || typeof input !== "object") throw new Error("invocation_steer_invalid_lookup");
    const pendingReceipt = rendererSendQueue().steerReceiptFor(input.chatId, input.intentId);
    if (pendingReceipt) return pendingReceipt;
    try {
    const durable = await durableOwnerTextRoutes().steerReceipt(_event, input);
    if (durable !== NOT_DAEMON_OWNED) return durable;
    const owner=configuredNativeGuiOwner(),controls=configuredNativeGuiControls();
    if(controls&&(controls.hasChat(input.chatId)||owner?.activeAuthorityChatIds().includes(input.chatId))){const binding=owner?.activeAuthorityChatIds().includes(input.chatId)?owner.capturedTextBinding(input.chatId):controls.observedTextBinding(_event,input.chatId);return await controls.ownerTextReceipt(_event,binding,input.intentId).then(r=>r?.result??null);}
    return invocationService.ownerSteerReceipt(input.chatId, input.intentId);
    } catch (cause) {
      // A receipt lookup that cannot be answered right now is "no receipt yet", not a failure to report.
      if (isTransientSendRefusal(cause)) return null;
      throw cause;
    }
  });
  // The gap between two attempts of a message the app is retrying by itself has no live run, so the usual Stop is not drawn there. The
  // composer reads how many messages wait (a count, nothing else) and offers the owner's Stop for them: the same abandonWaitingRetries
  // that invoke:cancel and the phone's Stop call. It is the owner's own act, so an app-control caller (an agent) cannot press it.
  ipcMain.handle("invoke:waitingRetries", (_event, chatId: string) => {
    assertTrustedSitePublishIpcSender(_event);
    return { waiting: typeof chatId === "string" && chatId ? waitingRetryCount(getDb(), chatId) : 0 };
  });
  ipcMain.handle("invoke:stopWaitingRetries", (_event, chatId: string) => {
    assertTrustedSitePublishIpcSender(_event);
    if (isAppControlEvent(_event)) throw new Error("native_gui_original_renderer_required");
    if (typeof chatId !== "string" || !chatId) return { stopped: 0 };
    // The Stop of the chat (chat/chat-stop.ts): the waiting retries AND every other ordinary send that has not started, the message being
    // prepared, the Stop counter. It announces the change itself.
    const out = stopChatOwnerInputs(chatId);
    return { stopped: out.withdrawn.length };
  });
  const invokeCancel = async (_event: Electron.IpcMainInvokeEvent, runId: string) => {
    assertTrustedSitePublishIpcSender(_event);
    const native = configuredNativeGuiOwner();
    if (native && isAppControlEvent(_event)) throw new Error("native_gui_original_renderer_required");
    // The owner's Stop ends this chat's messages that wait out an internal retry, whoever hosts the run: this process, the background service
    // (the captured and recovered routes below never pass cancelInvocationOwnerRun) or a recovered run. Never blocks the Stop.
    abandonOwnerWaitingRetries(runId);
    try {
      const successorRuns = followupCustody().stopRun(runId);
      for (const successorRun of successorRuns) if (successorRun !== runId) {
        const recovered = configuredNativeGuiControls(), capture = native?.inspect(successorRun);
        const stop = capture?.retained && !(capture.unavailable && recovered?.hasRun(successorRun)) ? native!.cancel(successorRun)
          : recovered?.hasRun(successorRun) ? recovered.cancel(_event,successorRun) : cancelInvocationOwnerRun(successorRun);
        void stop.catch(() => { /* Captured Stop remains durable; outcome stays unknown. */ });
      }
    } catch (error) { console.warn("[followup-custody] Stop persistence unavailable", {runId}); }
    // Stop the exact saved input too; cleanup never depends on sign-in or native ACK.
    let queuedAttemptRunId: string | null | undefined;
    try { queuedAttemptRunId = queuedOwnerCustodyInstance?.currentRunId(runId); } catch { /* Stop remains unconditional. */ }
    try { queuedOwnerCustodyInstance?.cancel(runId); }
    catch { console.warn("[send-queue] exact cancelled input cleanup pending", { runId }); }
    runId = queuedAttemptRunId ?? runId;
    // Captured native starts include preauthorization/prelease preparation.
    // The signed Stop lane never waits for start ACK or a run-owner SQL lookup.
    const recovered = configuredNativeGuiControls();
    // A capture whose channel generation is gone cannot send its start descriptor; Stop for it goes
    // by chat/run id over the CURRENT channel (idempotent daemon Stop intake) when the controls know the run.
    const capture = native?.inspect(runId);
    if (capture?.retained && !(capture.unavailable && recovered?.hasRun(runId))) return { runId, status: await native!.cancel(runId) };
    if (recovered?.hasRun(runId)) return { runId, status: await recovered.cancel(_event, runId) };
    return { runId, status: await cancelInvocationOwnerRun(runId) };
  };
  ipcMain.handle("invoke:cancel", invokeCancel);
  // The one Stop of a conversation: the live run (a turn waiting on its Goal verification counts), then everything else that can
  // still write into the chat. `withdrawn` are the messages that were NOT sent, with their words: the window puts them in the input box and
  // shows "not sent, put back in the input box". Owner-only, like invoke:cancel.
  ipcMain.handle("chat:stop", async (_event, chatId: string) => {
    assertTrustedSitePublishIpcSender(_event);
    if (isAppControlEvent(_event)) throw new Error("native_gui_original_renderer_required");
    if (typeof chatId !== "string" || !chatId || chatId.length > 256) return { chatId: "", runId: null, status: "not-found" as const, epoch: 0, withdrawn: [] };
    takeStopWithdrawals(chatId); // an older Stop's leftovers are never handed to this one
    // A group room run by the lead router has no run of its own: its Stop is the room's (the router's request, every live member session, the Stop counter), the same
    // one the room status line's button reaches (one/room-lead-runtime.ts stopRoomConversation).
    if (isMarkedLeadRoom(chatId)) {
      const room = await stopRoomConversation(chatId);
      const runId = room.cancelledRuns[0] ?? null;
      return runId
        ? { chatId, runId, status: "requested" as const, epoch: room.epoch, withdrawn: room.withdrawn }
        : { chatId, runId: null, status: "not-found" as const, epoch: room.epoch, withdrawn: room.withdrawn };
    }
    // This process's run first (a turn waiting on its Goal verification counts), then whoever hosts it (the background service).
    const live = invocationService.currentTurn(chatId, { includeVerification: true }) ?? await Promise.resolve(invocationCurrentTurnControl.currentTurn(chatId)).catch(() => null);
    const runId = live?.runId ?? null;
    if (runId) {
      const receipt = await invokeCancel(_event, runId); // abandonOwnerWaitingRetries(runId) inside = stopChatOwnerInputs
      return { chatId, runId, status: receipt.status, epoch: readStopEpoch(null, chatId), withdrawn: takeStopWithdrawals(chatId) };
    }
    const out = stopChatOwnerInputs(chatId);
    return { chatId, runId: null, status: "not-found" as const, epoch: out.epoch, withdrawn: out.withdrawn };
  });
  // The owner-input read model: the sends of this chat that are not (yet) a transcript row, one state each. Read-only.
  ipcMain.handle("chat:ownerInputs", (_event, chatId: string) => {
    assertTrustedSitePublishIpcSender(_event);
    return typeof chatId === "string" && chatId && chatId.length <= 256 ? listOwnerInputs(getDb(), chatId) : [];
  });
  // the promises this conversation still has (its schedules, the waits it is owed an answer for, its Goal's wait) - rows only, read-only.
  ipcMain.handle("chat:pendingPromises", async (_event, chatId: string) => {
    assertTrustedSitePublishIpcSender(_event);
    const { pendingPromisesOfChat } = await import("./chat/pending-promises");
    return typeof chatId === "string" && chatId && chatId.length <= 256 ? pendingPromisesOfChat(chatId) : { chatId: "", items: [] };
  });
  // the question cards a person closed with X are the conversation's state in the database (chat/closed-question-cards.ts), the same for every window and every start.
  ipcMain.handle("chat:closedQuestions", async (_event, chatId: string) => {
    assertTrustedSitePublishIpcSender(_event);
    return (await import("./chat/closed-question-cards")).listClosedQuestionCards(chatId);
  });
  ipcMain.handle("chat:closeQuestion", async (_event, input: { chatId: string; key: string; count?: number }) => {
    assertTrustedSitePublishIpcSender(_event);
    if (isAppControlEvent(_event)) throw new Error("native_gui_original_renderer_required");
    return (await import("./chat/closed-question-cards")).closeQuestionCard({ chatId: input?.chatId, key: input?.key, ...(typeof input?.count === "number" ? { count: input.count } : {}) });
  });
  ipcMain.handle("chat:reopenQuestion", async (_event, input: { chatId: string; key: string }) => {
    assertTrustedSitePublishIpcSender(_event);
    if (isAppControlEvent(_event)) throw new Error("native_gui_original_renderer_required");
    return (await import("./chat/closed-question-cards")).reopenQuestionCard({ chatId: input?.chatId, key: input?.key });
  });
  ipcMain.handle("chat:pruneQuestions", async (_event, input: { chatId: string; liveKeys: string[] }) => {
    assertTrustedSitePublishIpcSender(_event);
    return (await import("./chat/closed-question-cards")).pruneClosedQuestionCards({ chatId: input?.chatId, liveKeys: Array.isArray(input?.liveKeys) ? input.liveKeys : [] });
  });
  ipcMain.handle("chat:importClosedQuestions", async (_event, legacy: Record<string, unknown>) => {
    assertTrustedSitePublishIpcSender(_event);
    return (await import("./chat/closed-question-cards")).importLegacyClosedQuestionCards(legacy && typeof legacy === "object" ? legacy : {});
  });
  // the state of the objects behind the receipt cards of one conversation (a schedule paused or deleted, the receiving conversation's title), by receipt id.
  ipcMain.handle("chat:receiptLive", async (_event, chatId: string) => {
    assertTrustedSitePublishIpcSender(_event);
    const { receiptLiveOfChat } = await import("./harness/receipt-live");
    return typeof chatId === "string" && chatId && chatId.length <= 256 ? receiptLiveOfChat(chatId) : {};
  });
  ipcMain.handle(
    "invoke:unsteer",
    async (_event, req: { chatId: string; position: number; text: string }) => {
      const durable = await durableOwnerTextRoutes().unsteer(_event, req);
      if (durable !== NOT_DAEMON_OWNED) return durable;
      const owner=configuredNativeGuiOwner(),controls=configuredNativeGuiControls();
      if(controls&&(controls.hasChat(req.chatId)||owner?.activeAuthorityChatIds().includes(req.chatId))){const binding=owner?.activeAuthorityChatIds().includes(req.chatId)?owner.capturedTextBinding(req.chatId):controls.observedTextBinding(_event,req.chatId);return controls.ownerTextUnsteer(_event,binding,req.position,req.text);}
      return invocationService.unsteer(req.chatId,req.position,req.text);
    },
  );
  registerAppControlDomainIpc(ipcMain, "invoke:activeChats", () => [...new Set([...invocationService.activeChatIds(), ...combinedInvocationActiveChatIds()])]);
  // 목표가 살아 있어 턴 사이에서 다음 실행을 기다리는 대화(사이드바 혜성). 실행 권한 판단에는 안 쓴다.
  registerAppControlDomainIpc(ipcMain, "invoke:goalActiveChats", () => goalActiveChatIds());
  const attachFromRenderer = async (_event: IpcMainInvokeEvent, chatId: string, options?: { includeEvents?: boolean }) => {
    const durable = await durableOwnerTextRoutes().attach(_event, chatId, options?.includeEvents !== false);
    if (durable !== NOT_DAEMON_OWNED) return durable;
    const owner=configuredNativeGuiOwner(),controls=configuredNativeGuiControls();
    if(controls&&(controls.hasChat(chatId)||owner?.activeAuthorityChatIds().includes(chatId))){const binding=owner?.activeAuthorityChatIds().includes(chatId)?owner.capturedTextBinding(chatId):controls.observedTextBinding(_event,chatId);return controls.ownerTextAttach(_event,binding,options?.includeEvents!==false);}
    return invocationService.attach(chatId, {includeEvents:options?.includeEvents!==false});
  };
  // "Not attachable right now" (the run just ended, the channel is reattaching) is the same answer as "no run": nothing to show.
  ipcMain.handle("invoke:attach", async (_event, chatId: string, options?: { includeEvents?: boolean }) => {
    // An agent's app.call (invoke.attach) is not the owner's window: a run a daemon owns is bound to that original renderer
    // (native_gui_original_renderer_required, 4 in 7 days), and an agent has no window to attach. It reads what Main's own service
    // holds for the conversation -- the run if Main runs it, otherwise "nothing to show" (null), the same answer a finished run gives.
    if (isAppControlEvent(_event)) {
      try { return await invocationService.attach(chatId, { includeEvents: options?.includeEvents !== false }); }
      catch (cause) { if (isTransientSendRefusal(cause)) return null; throw cause; }
    }
    try { return await attachFromRenderer(_event, chatId, options); }
    catch (cause) { if (isTransientSendRefusal(cause)) return null; throw cause; }
  });
  ipcMain.handle("invoke:receipt", async (_event, runId: string) => {
    // A receipt is a read of the durable run record (the same row for a Main-owned and a daemon-owned run). An agent's app.call
    // (invoke.receipt) asks for it through the app-control event; the original-renderer proof is for the owner's window
    // (native-gui-controls.ts), so the read takes the service path directly, not the custody route that proof guards.
    if (isAppControlEvent(_event)) {
      // A model holds several run ids (a long run's run_…, its workers' invocation ids); a long-run id reads that run's latest
      // invocation. Before this, invoke.receipt with the long-run id a turn had just seen answered null and the model gave up.
      const direct = invocationService.receipt(runId);
      if (direct || typeof runId !== "string" || !runId) return direct;
      try {
        const latest = (require("./store/db") as typeof import("./store/db")).getDb()
          .prepare("SELECT invocation_run_id FROM long_run_worker_attempts WHERE run_id = ? AND invocation_run_id IS NOT NULL ORDER BY attempt DESC, rowid DESC LIMIT 1")
          .get(runId) as { invocation_run_id?: string } | undefined;
        return latest?.invocation_run_id ? invocationService.receipt(latest.invocation_run_id) : direct;
      } catch { return direct; }
    }
    const durable = await durableOwnerTextRoutes().receipt(_event, runId);
    if (durable !== NOT_DAEMON_OWNED) return durable;
    const native = configuredNativeGuiControls();
    if (native?.hasRun(runId)) return native.receipt(_event, runId);
    return invocationService.receipt(runId);
  });
  ipcMain.handle("invoke:admission", (_event, runId: string) => {
    assertTrustedSitePublishIpcSender(_event);
    let admission: ReturnType<typeof getInvocationAdmission> = null;
    try {
      admission = getInvocationAdmission(runId);
    } catch (error) {
      // Stores opened by older Desktop builds may not have the admission
      // table yet. Only the exact missing-table error is recoverable here;
      // other store failures remain unknown and fail closed.
      if (!(error instanceof Error && /no such table:\s*invocation_admissions/u.test(error.message))) throw error;
    }
    const rejected = getVerifiedStartRejectedReceipt(runId);
    const rejectedReceipt = rejected ? {
      runId,
      chatId: rejected.chatId,
      status: "rejected" as const,
      pendingAt: rejected.rejectedAt,
      updatedAt: rejected.rejectedAt,
      // 거절 표식(prompt_bound)에는 사유가 없고 같은 run 의 입장 원장 행에 실제 사유가 있다
      // (예: 목표 검증이 끝나기 전에 보낸 새 요청 → invocation_cleanup_pending). 원장 사유를 먼저 쓴다.
      rejectionReasonCode: rejected.rejectionReasonCode
        ?? (admission?.status === "rejected" && admission.chatId === rejected.chatId ? admission.rejectionReasonCode : null)
        ?? "legacy_start_rejected_receipt",
      ...(rejected.goalId ? { goalId: rejected.goalId } : {}),
      promptMessageId: rejected.promptMessageId,
    } : null;
    // A proven startRejected marker is stronger than a stale pending row: the
    // marker is written only after start has proven its dispatch boundary
    // was not crossed. An admitted row remains authoritative if the store is
    // internally inconsistent, because it implies an atomic invoke_started
    // receipt that must be reviewed rather than reclassified.
    if (rejectedReceipt && admission?.status !== "admitted") return rejectedReceipt;
    if (!admission) {
      return { runId, status: "absent" as const, ownerProcessStartedAt: invocationProcessStartedAt,
        ...(invocationRunIdsReceived.has(runId) ? { refusedBeforeReservation: true as const } : {}) };
    }
    return {
      runId: admission.runId,
      chatId: admission.chatId,
      status: admission.status,
      pendingAt: admission.pendingAt,
      updatedAt: admission.updatedAt,
      rejectionReasonCode: rejected?.rejectionReasonCode ?? admission.rejectionReasonCode,
      ...(rejected?.goalId ? { goalId: rejected.goalId } : {}),
      ...(rejected?.promptMessageId ? { promptMessageId: rejected.promptMessageId } : {}),
    };
  });
  registerAppControlDomainIpc(ipcMain, "invoke:replay", (input: unknown) => invocationService.replay(input));
  registerAppControlDomainIpc(ipcMain, "invoke:workerReport", (scope) => getWorkerReport(scope));
  registerAppControlDomainIpc(ipcMain, "invoke:latestReceipt", (chatId: string) => invocationService.latestReceipt(chatId));
  const steeringRecoveryFromRenderer = async (_event: IpcMainInvokeEvent, chatId: string) => {
    const durable = await durableOwnerTextRoutes().steeringRecovery(_event, chatId);
    if (durable !== NOT_DAEMON_OWNED) return durable;
    const owner=configuredNativeGuiOwner(),controls=configuredNativeGuiControls();
    if(controls&&(controls.hasChat(chatId)||owner?.activeAuthorityChatIds().includes(chatId))){const binding=owner?.activeAuthorityChatIds().includes(chatId)?owner.capturedTextBinding(chatId):controls.observedTextBinding(_event,chatId);return controls.ownerTextRecovery(_event,binding);}return invocationService.steeringRecovery(chatId);};
  ipcMain.handle("invoke:steeringRecovery", async (_event, chatId: string) => {
    try { return await steeringRecoveryFromRenderer(_event, chatId); }
    catch (cause) { if (isTransientSendRefusal(cause)) return []; throw cause; }
  });
  // The owner takes a held direction back into the composer: the text is returned and the held row retired in one
  // transaction on the shared store (also for a daemon-owned run). The owner's renderer only, never app.call.
  ipcMain.handle("invoke:returnSteeringRecovery", async (_event, id: unknown, chatId?: unknown) => {
    assertTrustedSitePublishIpcSender(_event);
    if (isAppControlEvent(_event)) throw new Error("steer_recovery_owner_renderer_required");
    if (typeof id !== "string" || (chatId !== undefined && chatId !== null && typeof chatId !== "string")) throw new Error("steer_recovery_invalid_id");
    return invocationService.returnSteeringRecovery(id, typeof chatId === "string" ? chatId : undefined);
  });
  registerAppControlDomainIpc(ipcMain, "invoke:latestOneSurface", (input: unknown) => {
    if (
      !input ||
      typeof input !== "object" ||
      Array.isArray(input) ||
      typeof (input as { runId?: unknown }).runId !== "string" ||
      typeof (input as { chatId?: unknown }).chatId !== "string" ||
      typeof (input as { taskId?: unknown }).taskId !== "string"
    ) {
      throw new TypeError("Invalid OneSurface restore request");
    }
    return invocationService.latestOneSurface(input as { runId: string; chatId: string; taskId: string });
  });
  registerAppControlDomainIpc(ipcMain, "invoke:history", (chatId: string) => invocationService.history(chatId));
  registerAppControlDomainIpc(ipcMain, "invoke:clearHistory", (chatId: string) => {
    // Renderer busy는 projection일 뿐 권위가 아니다. attach가 끝나기 전의 창에서도
    // main registry가 run/cancelling을 보유하면 clear를 거부해 terminal event가
    // 빈 대화에 다시 쓰이는 race를 막는다.
    if (invocationService.activeChatIds().includes(chatId)) {
      throw new Error("This conversation is still running. Stop it and wait for cancellation to finish before clearing it.");
    }
    clearChatContext(chatId);
    // The stored session pointers are gone; an idle resident process of this chat would still hold the cleared conversation and be reused.
    try { releaseIdleAgentResidencyForChat(chatId); } catch { /* the clear itself is done */ }
  });

  let hephaestusUpdateInFlight: ReturnType<typeof runHephaestusRuntimeUpdate> | null = null;
  let coreAuthLoginInFlight: ReturnType<typeof hepAuthLogin> | null = null;
  // ── Hephaestus 엔진 브리지 ──────────────────────────────────────────────
  // 임베딩된 오픈소스 엔진(Hephaestus)을 범용 CLI/JSON 으로 호출한다. 엔진 측에는 데스크탑
  // 흔적이 없고, 모든 연결 코드는 electron/hephaestus/* + 아래 핸들러에만 존재한다.
  registerAppControlDomainIpc(ipcMain, "hephaestus:status", (locale?: "ko" | "en") => hephaestusAvailable(locale));
  registerAppControlDomainIpc(ipcMain, "hephaestus:recover", async (input?: { locale?: "ko" | "en"; actionId?: string }) => {
    const { recoverHephaestusRuntime } = await import("./one/hephaestus-recovery");
    return { ...(await recoverHephaestusRuntime(input)), actionId: input?.actionId ?? null };
  });
  registerAppControlDomainIpc(ipcMain, "hephaestus:coreAuthStatus", () => hepAuthStatus());
  // 로그인은 브라우저를 띄우고 최대 3분 기다린다. 두 번 겹치면 Core 의 콜백 서버가
  // 포트를 두고 다투므로 하나로 직렬화한다.
  registerAppControlDomainIpc(ipcMain, "hephaestus:coreAuthLogin", () => {
    if (!coreAuthLoginInFlight) {
      coreAuthLoginInFlight = hepAuthLogin().finally(() => { coreAuthLoginInFlight = null; });
    }
    return coreAuthLoginInFlight;
  });
  registerAppControlDomainIpc(ipcMain, "hephaestus:updateJournal", () => readHephaestusUpdateJournal());
  // Serialised: two concurrent updaters would race Core's lock and the second
  // would report a misleading outcome for work the first is still doing.
  registerAppControlDomainIpc(ipcMain, "hephaestus:runUpdate", () => {
    if (!hephaestusUpdateInFlight) {
      hephaestusUpdateInFlight = runHephaestusRuntimeUpdate().finally(() => {
        hephaestusUpdateInFlight = null;
      });
    }
    return hephaestusUpdateInFlight;
  });
  registerAppControlDomainIpc(ipcMain, "hephaestus:doctor", () => hephaestusDoctor());
  registerAppControlDomainIpc(
    ipcMain, "hephaestus:stormbreaker",
    (input: { query: string; project?: string; background?: boolean; researchEvidence?: boolean }) =>
      stormbreakerRun(input.query, {
        project: input.project,
        background: input.background,
        researchEvidence: input.researchEvidence,
      }),
  );
  registerAppControlDomainIpc(ipcMain, "hephaestus:getSupervisor", () => ({ enabled: isSupervisorEnabled() }));
  registerAppControlDomainIpc(ipcMain, "hephaestus:setSupervisor", (enabled: boolean) => setSupervisorEnabled(enabled));
  // 엔진 자동 개입 토글 — 신규 설치 기본값은 Stormbreaker OFF / hep-network Workforce ON.
  registerAppControlDomainIpc(ipcMain, "hephaestus:getEngineToggles", () => getEngineToggles());
  registerAppControlDomainIpc(ipcMain, "hephaestus:setEngineToggle", (input: { id: "stormbreaker" | "network"; enabled: boolean }) =>
    setEngineToggle(input.id, input.enabled),
  );
  registerAppControlDomainIpc(
    ipcMain, "hephaestus:journal",
    (input: { action: "status" | "verify" | "repair" | "gate"; runId?: string; project?: string }) =>
      stormbreakerJournal(input.action, { runId: input.runId, project: input.project }),
  );
  registerAppControlDomainIpc(ipcMain, "hephaestus:search", (input: { query: string; limit?: number }) =>
    hepSearch(input.query, { limit: input.limit }),
  );
  registerAppControlDomainIpc(ipcMain, "hephaestus:network", (input: { query: string; autoRun?: boolean; noOpen?: boolean }) =>
    hepNetwork(input.query, { autoRun: input.autoRun, noOpen: input.noOpen }),
  );
  // 추천 미리보기 — routeOnly(실행 없음)을 정규화해 추천 바텀시트에 넘긴다. 인터랙티브해야 하므로
  // 기본 120s 대신 짧은 timeout. 실패/비가용 시에도 절대 throw 하지 않고 mode:"none" 으로 강등한다.
  ipcMain.handle(
    "hephaestus:routePreview",
    async (
      _e,
      input: { query: string; project?: string; scope?: "network" | "cloud"; allowLocal?: boolean; offline?: boolean; sessionRosterFirst?: boolean },
    ) => {
      // 세션 팀 자동 보강은 매 턴 전역 카탈로그를 검색하지 않는다. none은 실패가
      // 아니라 "현재 roster를 먼저 실행하고 LLM이 실제 gap에서만 보강"하라는 계약이다.
      if (input.sessionRosterFirst) return normalizeRecommendation(null, input.query);
      try {
        const res = await routeOnly(input.query, {
          project: input.project,
          scope: input.scope,
          allowLocal: input.allowLocal ?? true,
          noHub: input.offline, // 오프라인-안전: 로컬 라우팅만
          timeoutMs: 30_000,
        });
        // 공개 Hub 호출은 무료이며 과거 유료 장기대여 상태를 조회할 필요가 없다.
        return normalizeRecommendation(res.json, input.query);
      } catch {
        return normalizeRecommendation(null, input.query);
      }
    },
  );
  registerAppControlDomainIpc(ipcMain, "hephaestus:localGui", (input: { shortcut: string; detach?: boolean; noOpen?: boolean }) =>
    localGui(input.shortcut, { detach: input.detach, noOpen: input.noOpen }),
  );
  ipcMain.handle(
    "hephaestus:publish",
    async (
      event,
      input: { folder: string; scope: FsReadScope; visibility: "private-link" | "marketplace"; dryRun?: boolean; publicSourceConsent?: boolean; locale?: "ko" | "en"; progressId?: string },
    ) => {
      const locale = input.locale ?? "en";
      let folder: string;
      try {
        folder = resolveFsReadPath(input.folder, input.scope);
      } catch (e) {
        return { ok: false, exitCode: null, json: null, stdout: "", stderr: "", error: (e as PathGuardError).message };
      }
      // off-device 업로드 — 사용자 확인 강제(dry-run 은 업로드 없음이므로 제외).
      if (!input.dryRun) {
        const win = BrowserWindow.fromWebContents(event.sender);
        const ok = await confirmUpload(folder, input.visibility, win, locale);
        if (!ok) {
          return {
            ok: false,
            exitCode: null,
            json: null,
            stdout: "",
            stderr: "",
            error: locale === "ko" ? "사용자가 업로드를 취소했습니다." : "Upload cancelled by user.",
          };
        }
        // Auto-fix before publish: the strongest connected model reviews the
        // package and remediates it into a throwaway clean copy (excludes build
        // artifacts and secret files, translates missing bilingual metadata), so
        // an ordinary agent folder publishes without hand-editing. A deterministic
        // backstop still strips secrets/symlinks regardless of the model. The
        // user's original folder is never mutated.
        const runtimes = await detectRuntimes().catch(() => [] as Awaited<ReturnType<typeof detectRuntimes>>);
        const active = runtimes.find((runtime) => runtime.active) ?? runtimes[0] ?? null;
        const autofix = await autofixForPublish({ folder, locale, active });
        if (!autofix.ready || !autofix.packageFolder) {
          autofix.cleanup();
          const blockerText = autofix.remainingBlockers.map((finding) => finding.message).join("\n");
          return {
            ok: false,
            exitCode: null,
            json: null,
            stdout: blockerText,
            stderr: "",
            error:
              (locale === "ko"
                ? `자동 수정 후에도 남은 차단 항목이 있어요${autofix.model ? ` (검토 모델: ${autofix.model})` : ""}: `
                : `Blockers remain after auto-fix${autofix.model ? ` (reviewed by ${autofix.model})` : ""}: `) +
              (blockerText || (locale === "ko" ? "알 수 없음" : "unknown")),
          };
        }
        try {
          if (input.visibility === "marketplace" && input.publicSourceConsent === true) {
            // Source permission is written only into autofixForPublish's
            // throwaway copy. The author's working folder and private Cloud
            // package retain their original license.
            try {
              authorizeSourceSharingInCleanCopy(autofix.packageFolder, folder);
            } catch {
              return {
                ok: false,
                exitCode: null,
                json: null,
                stdout: "",
                stderr: "",
                error: locale === "ko"
                  ? "공개용 사본의 agentlas.json이 없어 소스 공개 설정을 적용하지 못했습니다. 원본 폴더는 변경되지 않았습니다."
                  : "The cleaned public package needs a valid agentlas.json for source sharing. The original folder was not changed.",
              };
            }
          }
          return await hepPublish(autofix.packageFolder, input.visibility, {
            dryRun: input.dryRun,
            ...corePublishOptions(event, input.progressId),
          });
        } finally {
          autofix.cleanup();
        }
      }
      return hepPublish(folder, input.visibility, {
        dryRun: input.dryRun,
        ...corePublishOptions(event, input.progressId),
      });
    },
  );
  ipcMain.handle(
    "hephaestus:package",
    async (event, input: { folder: string; scope: FsReadScope; visibility?: "private-link" | "marketplace"; locale?: "ko" | "en" }) => {
      const locale = input.locale ?? "en";
      let folder: string;
      try {
        folder = resolveFsReadPath(input.folder, input.scope);
      } catch (e) {
        return { ok: false, exitCode: null, json: null, stdout: "", stderr: "", error: (e as PathGuardError).message };
      }
      // package 는 폴더 텍스트 내용을 읽어 번들을 만들므로(off-device 후속 가능) 확인을 받는다.
      const win = BrowserWindow.fromWebContents(event.sender);
      const ok = await confirmUpload(folder, input.visibility ?? "marketplace", win, locale);
      if (!ok) {
        return {
          ok: false,
          exitCode: null,
          json: null,
          stdout: "",
          stderr: "",
          error: locale === "ko" ? "사용자가 패키징을 취소했습니다." : "Packaging cancelled by user.",
        };
      }
      return hepPackage(folder, { visibility: input.visibility });
    },
  );
  ipcMain.handle("hephaestus:securityScan", (event, input: { folder: string; scope: FsReadScope; strict?: boolean; locale?: "ko" | "en"; progressId?: string }) => {
    let folder: string;
    try {
      folder = resolveFsReadPath(input.folder, input.scope);
    } catch (e) {
      return { ok: false, exitCode: null, json: null, stdout: "", stderr: "", error: (e as PathGuardError).message };
    }
    return securityScan(folder, { strict: input.strict, ...coreProgressOptions(event, input.progressId) });
  });
  registerAppControlDomainIpc(ipcMain, "hephaestus:aoGraph", (input?: { agent?: string; dir?: string; locale?: "ko" | "en" }) => {
    const inp = input ?? {};
    let dir: string | undefined;
    if (inp.dir != null && String(inp.dir).trim()) {
      try {
        dir = resolveFolderArg(inp.dir, inp.locale ?? "en");
      } catch (e) {
        return { ok: false, exitCode: null, json: null, stdout: "", stderr: "", error: (e as PathGuardError).message };
      }
    }
    return aoGraph({ agent: inp.agent, dir });
  });

  // 빌더(hep-build) — 활성 런타임으로 Hephaestus 빌더 에이전트를 구동, 이벤트 스트리밍.
  // Resolves which model an unpinned Build would actually run on, without
  // starting it, so the renderer can confirm an escalation off the user's own
  // choice before any billable work happens.
  ipcMain.handle("hephaestus:previewAllocation", async (_event, req: HephaestusBuildRequest) => {
    // A preview must have NO side effects. previewBuildAllocation never reads
    // mcpAttachment, so applying the MCP consent here only installed/probed
    // servers and froze plan.application before the user had even decided the
    // runtime — which then made the real build fail its own plan check.
    const resolvedRequest = resolveHephaestusBuildRequest(req);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 300_000);
    try {
      return await previewBuildAllocation(
        resolvedRequest,
        req.locale ?? currentUiLocale(),
        controller.signal,
      );
    } catch {
      // A preview must never block a build; the build path re-resolves anyway.
      return null;
    } finally {
      clearTimeout(timer);
    }
  });

  // 화면이 돌아왔을 때 붙을 수 있게, main이 들고 있는 전사를 그대로 돌려준다.
  // 렌더러는 이걸 재생해 로그·단계를 복원하고, 아직 running이면 같은 채널을 다시 구독한다.
  // 완료 신호가 없어도 "계약이 통과했는가"는 물어볼 수 있어야 한다. 모델이 마지막
  // 한 줄을 빠뜨렸다고 완성된 패키지를 실패로 통보하는 건 사실과 다르다
  // ( 실측: blockers 0인 패키지가 "최종 검증 완료 신호 미확인"으로 실패 처리).
  registerAppControlDomainIpc(
    ipcMain, "hephaestus:contractVerify",
    async (input: { folder: string; scope: FsReadScope; mode?: "single" | "team" | "package" }) => {
      let folder: string;
      try {
        folder = resolveFsReadPath(input.folder, input.scope);
      } catch (e) {
        return { ok: false, blockers: null, error: (e as PathGuardError).message };
      }
      const res = await contractVerify(folder, { mode: input.mode });
      const blockers = (res.json as { blockers?: unknown } | null)?.blockers;
      return {
        ok: Array.isArray(blockers),
        blockers: Array.isArray(blockers) ? blockers.map(String) : null,
        error: res.error ?? null,
      };
    },
  );

  registerAppControlDomainIpc(ipcMain, "hephaestus:activeBuild", () => {
    const latest = [...buildTranscripts.values()].at(-1);
    if (!latest) return null;
    return {
      runId: latest.runId,
      request: latest.request,
      workspace: latest.workspace,
      startedAt: latest.startedAt,
      running: latest.running,
      events: latest.events,
      firstSeq: latest.firstSeq,
    };
  });

  // Unlike activeBuild, this may contain native path capabilities and is not
  // registered as an app-control tool. Only the trusted Desktop renderer may
  // restore the latest validated turn; every later start revalidates the grant.
  ipcMain.handle("hephaestus:recoverBuildTurn", (event, runId: unknown) => {
    assertTrustedSitePublishIpcSender(event);
    if (typeof runId !== "string") return null;
    const latest = [...buildTranscripts.values()].at(-1);
    if (!latest || latest.runId !== runId || !latest.recoveryRequest) return null;
    return latest.recoveryRequest;
  });

  ipcMain.handle("hephaestus:readBuilderConversation", (event, buildId: unknown) => {
    assertTrustedSitePublishIpcSender(event);
    const owner = builderOwnerBinding();
    if (typeof buildId !== "string") return null;
    return readBuilderConversation(getDb(), owner, buildId);
  });

  ipcMain.handle("hephaestus:readLatestBuilderConversation", (event) => {
    assertTrustedSitePublishIpcSender(event);
    return readLatestBuilderConversation(getDb(), builderOwnerBinding());
  });

  // Agentlas 2.0 Build window backend (saved builds, Preview, edit session, live files). Renderer-only, outside the app-control catalog.
  registerBuildWorkbenchIpc(ipcMain, {
    getDb,
    ownerBinding: () => { const owner = builderOwnerBinding(); return { userId: owner.userId, workspaceId: owner.workspaceId, scope: owner.scope }; },
    assertTrustedSender: assertTrustedSitePublishIpcSender,
    isRunning: (folder) => [...buildTranscripts.values()].some((item) => item.running && item.workspace !== "" && sameBuildFolder(item.workspace, folder)),
    activeEvents: (folder) => [...buildTranscripts.values()].filter((item) => item.running && item.workspace !== "" && sameBuildFolder(item.workspace, folder)).at(-1)?.events ?? [],
    anyBuildActive: () => activeBuilds.size > 0,
  });

  onAuthSessionOwnershipChanged(() => {
    builderAuthGeneration += 1;
    for (const controller of activeBuilds.values()) controller.abort();
    buildTranscripts.clear();
    buildReadySignals.clear();
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed() && !window.webContents.isDestroyed()) {
        try { window.webContents.send("hephaestus:builderOwnerChanged"); } catch { /* window closed */ }
      }
    }
  });

  registerTrackedBuildDeps(trackedBuildDeps);
  ipcMain.handle("hephaestus:build", async (event, req: HephaestusBuildRequest) => {
    const started = await runTrackedBuildTurn(trackedBuildDeps, req, { window: BrowserWindow.fromWebContents(event.sender) });
    return { runId: started.runId, mcpReceipt: started.mcpReceipt as McpBuildAttachmentReceipt };
  });
  registerAppControlDomainIpc(ipcMain, "hephaestus:buildReady", (runId: string) => {
    buildReadySignals.get(runId)?.();
  });
  registerAppControlDomainIpc(ipcMain, "hephaestus:cancelBuild", (runId: string) => {
    activeBuilds.get(runId)?.abort();
  });
}
