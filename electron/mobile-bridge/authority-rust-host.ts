// The real services behind the questions of the Rust authority port (authority-rust.ts). Kept apart so the driver and its test load without Electron.
import type { RustAuthorityInstance, RustRequestFacts } from "./authority-rust";
import { answerOneDispatchQuestion } from "../one/team-dispatch";
import { performOneMobileSuggestionAction } from "../one/mobile-suggestions";
import { retryPrejudgeOneDecision } from "../one/judged-decision";
import { listPendingConfirmations } from "../confirm";
import { captureMobileOneInvocationBinding } from "../invocation/workspace-binding";
import { getInvocationRunReceipt, getRunEventBySource, recordRunEvent } from "../store/run-events";
import { addOneOrgMember, getOneOrgState, markOneOrgMemberRead, openOneOrgMember } from "../one/org";
import { getOneFrontView, oneFrontRuntimeSelection, setOneFront } from "../one/front";
import { setOneSelfAvatarImage } from "../one/avatar";
import { personalWriteRefusal } from "../one/write-gate";
import { readMobileOneAvatar } from "./one-avatar-preview";
import { phoneOriginForRun } from "../one/personal-one-phone-origin";
import { getDb } from "../store/db";
import { addOneOperatingPrinciple, deleteOneOperatingPrinciple, getOneProfile, updateOneOperatingPrinciple, updateOneProfile } from "../store/one-profile";
import { latestOneArtifactBindingInRun, listRecentOneArtifactsForMobile } from "../store/run-events";
import { latestOneArtifactBindingOfPath, readOneArtifactImagePreview } from "../one/artifact-preview";
import { readBoundChatMessageAttachment } from "../store/chat-message-attachments";
import { chatAttachmentPreview } from "../media/attachment-preview";
import { projectOneProfileForDevice } from "../../shared/one-profile";
import { oneSupervisor as localOneSupervisor, supervisorRunsInDaemon } from "../one/supervisor";
import { oneSupervisorEndpoint } from "../one/supervisor-native-runtime";
import { agentUsability, usabilityEnforced } from "../agents/usability";
import { attachChatToProject } from "../chat/chat-moves";
import { captureInvocationWorkspaceBinding } from "../invocation/workspace-binding";
import { clearDetectCache, detectRuntimes, resolveRolePoolPicks, setActiveRuntime } from "../runtime/detect";
import { cliModels, runtimeUsesEngineModelSetting } from "../../shared/models";
import { appendChatMessage, createChat, getChat, getChatWorkingFolder, removeChat, setChatContinuousMode, setChatRuntimeSelection, setChatWorkingFolder } from "../store/chats";
import { chatFileDisplayImages, chatFilePrompt, validateChatAttachmentSelection } from "../store/chat-message-attachments";
import { markOwnerSpoke } from "../invocation/owner-spoke";
import { normalizeRemoteInvocationPermission } from "../invocation/workspace-binding";
import { autoResolveOneTeamPreflight, prepareOneTeamPreflight } from "../one/team-preflight";
import { randomUUID } from "node:crypto";
import { buildWorkbenchAvailable } from "../hephaestus/build-workbench-ipc";
import { getBillingCredits } from "../billing";
import { getEngineToggles } from "../hephaestus/supervisor";
import { getProject, projectPoolAddsMembers, updateProject } from "../store/projects";
import { projectAgentNamePairs } from "./agent-faces";
import { createProjectWorkChat, isPersonalSupervisorConversation } from "../store/chats";
import { findCanonicalTaskForChat, getCanonicalTaskForChat } from "../store/tasks";
import { getFirm } from "../store/firms";
import { getFreshProjectAgentLimitGrant } from "../billing";
import { isOneInvocationChat } from "../store/run-events";
import { oneDispatchRoomUpdatedAt, readOneDispatchResultPage } from "../one/dispatch-presentation";
import { getAuthenticatedActorIds, getAuthenticatedSessionBinding } from "../auth";
import { admitAnswer, appWideScopeStamp, scopeOfChat } from "../scope/scope-gate";
import { closeQuestionCard } from "../chat/closed-question-cards";
import { closeQuestionFromPhone } from "../chat/phone-question-close";
import { listPendingToolApprovals, noteToolApprovalHandler, resolveToolApprovalFrom } from "../runtime/tool-approval";
import { resolveBrowserApprovalWithOwnerNote, resolveToolApprovalWithOwnerNote } from "../runtime/tool-approval-owner-note";
import { listRuntimeAskUserRequests, submitRuntimeAskUserAnswer } from "../confirm/ask-user-runtime";
import { browserResolveApproval, listPendingBrowserApprovals, type BrowserPermissionDecision } from "../browser/connect";
import { listUiInstances } from "../harness/ui-instances";
import { mergeMobileInlineUiTranscript } from "./finance-ui-transcript";
import { projectMobileBridgeHistory } from "./projector";
import { readMobileBridgeHistoryPage } from "./history-page";
import { getProjectKnowledgeSourcesAsync, getProjectTimelineSnapshot } from "../memory/project-timeline";
import { readActivatedProjectMemoryJsonAsync } from "../memory/safe-project-read";
import { nativeGuiActiveChatIds, nativeGuiActiveRuntimeSelection } from "../invocation/native-gui-events";
import { canonicalTaskOwnsChat, getCanonicalTask, hasPassedTaskForceExecutionVerification } from "../store/tasks";
import { installMobileConnector, listMobileConnectors, setMobileConnectorEnabled, testMobileConnector } from "./connectors";
import { installPublicHubRelease, listInstalledAgents } from "../mcp/registry";
import { invocationService } from "../invocation/service";
import { listHubAgentBookmarks } from "../store/hub-bookmarks";
import { listInstalledServers } from "../mcp-tools/registry";
import { listModelRoleMembers, pickModelRoleFromPool, setModelRoleMembers } from "../store/model-roles";
import { listRuntimeCommands } from "../runtime/commands";
import { mobileDomainPorts } from "./finance-ui-transcript";
import { normalizeRecommendation } from "../hephaestus/recommendation";
import { routeOnly } from "../hephaestus/commands";
import { runtimeModelUnavailableByInventory } from "../runtime/credential-access";
import { workRuntimeCommands } from "../runtime/work-runtime-commands";


type Fn = (...args: unknown[]) => unknown;
/** Question -> real service (the name is the one the original calls; `this.<member>` questions come from the instance). */
// `oneSupervisor()` of authority.ts, one method of it
const oneSupervisorMethod = (name: string): ((...a: unknown[]) => unknown) =>
  (...a) => ((supervisorRunsInDaemon() ? localOneSupervisor() : oneSupervisorEndpoint()) as unknown as Record<string, (...x: unknown[]) => unknown>)[name](...a);

/** A picture row `{ mediaType, bytes: Buffer }` as the wire carries it: the buffer as `{"$u8": base64}`. */
function pictureOnWire(row: unknown): unknown {
  const r = row as { bytes?: unknown } | null;
  return r && typeof r === "object" && r.bytes instanceof Uint8Array ? { ...r, bytes: { $u8: Buffer.from(r.bytes).toString("base64") } } : row;
}

export function realHostFunctions(inst: RustAuthorityInstance, req?: RustRequestFacts): Record<string, Fn> {
  const f = (fn: unknown): Fn => fn as Fn;
  const fns: Record<string, Fn> = {
    agentUsability: f(agentUsability), usabilityEnforced: f(usabilityEnforced), attachChatToProject: f(attachChatToProject),
    captureInvocationWorkspaceBinding: f(captureInvocationWorkspaceBinding), clearDetectCache: f(clearDetectCache), cliModels: f(cliModels),
    createChat: f(createChat), detectRuntimes: f(detectRuntimes), getBillingCredits: f(getBillingCredits), getChat: f(getChat),
    getChatWorkingFolder: f(getChatWorkingFolder), getEngineToggles: f(getEngineToggles), getProject: f(getProject),
    installMobileConnector: f(installMobileConnector), installPublicHubRelease: f(installPublicHubRelease),
    "invocationService.start": (...a) => invocationService.start(...(a as Parameters<typeof invocationService.start>)),
    listHubAgentBookmarks: f(listHubAgentBookmarks), listInstalledAgents: f(listInstalledAgents), listInstalledServers: f(listInstalledServers),
    listMobileConnectors: f(listMobileConnectors), listModelRoleMembers: f(listModelRoleMembers), listRuntimeCommands: f(listRuntimeCommands),
    // projectAgentNamePairs answers a Map; the wire carries it as an object (the Rust side reads { id: { name, nameEn } })
    projectAgentNamePairs: (ids) => Object.fromEntries(projectAgentNamePairs(ids as string[])),
    projectPoolAddsMembers: f(projectPoolAddsMembers), updateProject: f(updateProject), createProjectWorkChat: f(createProjectWorkChat),
    isPersonalSupervisorConversation: f(isPersonalSupervisorConversation), findCanonicalTaskForChat: f(findCanonicalTaskForChat),
    getCanonicalTaskForChat: f(getCanonicalTaskForChat), getFirm: f(getFirm), getFreshProjectAgentLimitGrant: f(getFreshProjectAgentLimitGrant),
    isOneInvocationChat: f(isOneInvocationChat), oneDispatchRoomUpdatedAt: f(oneDispatchRoomUpdatedAt),
    getProjectKnowledgeSourcesAsync: f(getProjectKnowledgeSourcesAsync), getProjectTimelineSnapshot: f(getProjectTimelineSnapshot),
    readActivatedProjectMemoryJsonAsync: f(readActivatedProjectMemoryJsonAsync),
    nativeGuiActiveChatIds: f(nativeGuiActiveChatIds), nativeGuiActiveRuntimeSelection: f(nativeGuiActiveRuntimeSelection),
    "invocationService.activeChatIds": () => invocationService.activeChatIds(),
    "invocationService.activeRuntimeSelection": (...a) => invocationService.activeRuntimeSelection(...(a as Parameters<typeof invocationService.activeRuntimeSelection>)),
    "invocationService.latestReceipt": (...a) => invocationService.latestReceipt(...(a as Parameters<typeof invocationService.latestReceipt>)),
    "invocationService.latestOneSurface": (...a) => invocationService.latestOneSurface(...(a as Parameters<typeof invocationService.latestOneSurface>)),
    // one.*: the personal agent's stores. `oneSupervisor.<m>` is the original's `oneSupervisor()` (daemon or local) with the method named; `getDb` is a no-op
    // here because the Rust side only asks for it before `phoneOriginForRun`, whose real database comes from the same call in this file.
    getOneOrgState: f(getOneOrgState), addOneOrgMember: f(addOneOrgMember), openOneOrgMember: f(openOneOrgMember), markOneOrgMemberRead: f(markOneOrgMemberRead),
    getOneFrontView: f(getOneFrontView), setOneFront: f(setOneFront), setOneSelfAvatarImage: f(setOneSelfAvatarImage), personalWriteRefusal: f(personalWriteRefusal),
    readMobileOneAvatar: f(readMobileOneAvatar), getOneProfile: f(getOneProfile), updateOneProfile: f(updateOneProfile),
    addOneOperatingPrinciple: f(addOneOperatingPrinciple), updateOneOperatingPrinciple: f(updateOneOperatingPrinciple), deleteOneOperatingPrinciple: f(deleteOneOperatingPrinciple),
    projectOneProfileForDevice: f(projectOneProfileForDevice), listRecentOneArtifactsForMobile: f(listRecentOneArtifactsForMobile),
    // one.dispatch.resultPage: the page read and the one raw SQL row. A `Uint8Array` column crosses as `{"$u8": base64}` (the wire is JSON); `db.get` is the original's
    // `getDb().prepare(sql).get(...args)` on the real database.
    "one/dispatch-presentation.readOneDispatchResultPage": f(readOneDispatchResultPage),
    // invoke.historyPage / one.supervisor.historyPage: the page read and the signed-in actor (the personal-agent variant reads it twice)
    readMobileBridgeHistoryPage: f(readMobileBridgeHistoryPage), "auth.getAuthenticatedActorIds": f(getAuthenticatedActorIds),
    "db.get": (sql, ...args) => {
      const row = getDb().prepare(sql as string).get(...args) as Record<string, unknown> | undefined;
      if (!row || typeof row !== "object") return row;
      return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v instanceof Uint8Array ? { $u8: Buffer.from(v).toString("base64") } : v]));
    },
    getDb: () => null, phoneOriginForRun: (_db, oneId, runId) => phoneOriginForRun(getDb(), oneId as string, runId as string),
    "oneSupervisor.receipt": (...a) => oneSupervisorMethod("receipt")(...a),
    "oneSupervisor.control": (...a) => oneSupervisorMethod("control")(...a),
    "oneSupervisor.stopReply": (...a) => oneSupervisorMethod("stopReply")(...a),
    "oneSupervisor.appearance": (...a) => oneSupervisorMethod("appearance")(...a),
    // `chat.question.close`, `browser.resolveApproval`, `runtime.resolveToolApproval`: the original passes callbacks built from the request (the claimed chat,
    // the phone's device, whether the approval is held natively); they are built here from the same request facts.
    ...approvalHostFunctions(inst, req),
    // one.artifact.imagePreview, chat.attachment.imagePreview: a picture's bytes cross as `{"$u8": base64}` (the wire is JSON; the Rust side reads the text back)
    // one.invoke.start: a new One conversation with the phone's first turn (every call is a plain service of the original, in its order)
    appendChatMessage: f(appendChatMessage), setChatContinuousMode: f(setChatContinuousMode), setChatRuntimeSelection: f(setChatRuntimeSelection),
    chatFileDisplayImages: f(chatFileDisplayImages), chatFilePrompt: f(chatFilePrompt), validateChatAttachmentSelection: f(validateChatAttachmentSelection),
    markOwnerSpoke: f(markOwnerSpoke), normalizeRemoteInvocationPermission: f(normalizeRemoteInvocationPermission),
    prepareOneTeamPreflight: f(prepareOneTeamPreflight), autoResolveOneTeamPreflight: f(autoResolveOneTeamPreflight), randomUUID: () => randomUUID(),
    latestOneArtifactBindingInRun: f(latestOneArtifactBindingInRun), latestOneArtifactBindingOfPath: f(latestOneArtifactBindingOfPath), readOneArtifactImagePreview: f(readOneArtifactImagePreview),
    readBoundChatMessageAttachment: (...a) => pictureOnWire((readBoundChatMessageAttachment as Fn)(...a)),
    chatAttachmentPreview: async (...a) => pictureOnWire(await (chatAttachmentPreview as Fn)(...a)),
    // chat.attachments.*: `attachmentUploads.<m>` is the instance's own upload table (the prefix rule below)
    // harness.read / harness.command: the owner surface's capability port, and (for `thread.read`) the original's own answer-only cut of the saved text
    "harness/capability-ports.callHarnessPort": async (...a) => (await import("../harness/capability-ports")).callHarnessPort(...(a as Parameters<typeof import("../harness/capability-ports").callHarnessPort>)),
    answerOnlyThreadRead: async (result) => (await import("./authority")).answerOnlyThreadRead(result),
    "oneSupervisor.snapshot": (...a) => oneSupervisorMethod("snapshot")(...a),
    "oneSupervisor.send": (...a) => oneSupervisorMethod("send")(...a),
    // one.supervisor.snapshot / send: the inline-card merge answers its map as a list of pairs (the wire is JSON), the projection takes it back as a map
    listUiInstances: f(listUiInstances), oneFrontRuntimeSelection: f(oneFrontRuntimeSelection), pickModelRoleFromPool: f(pickModelRoleFromPool),
    mergeMobileInlineUiTranscript: async (...a) => { const r = await (mergeMobileInlineUiTranscript as (...x: unknown[]) => Promise<{ history: unknown; fallbackByMessageId: Map<string, string> }>)(...a); return { ...r, fallbackByMessageId: [...r.fallbackByMessageId] }; },
    projectMobileBridgeHistory: (history, limit, budget, chatId, fallback) => (projectMobileBridgeHistory as (...x: unknown[]) => unknown)(history, limit, budget, chatId, Array.isArray(fallback) ? new Map(fallback as [string, string][]) : fallback),
    "auth.getAuthenticatedSessionBinding": f(getAuthenticatedSessionBinding),
    // one.decision.* / one.suggestions.act / one.dispatch.answerQuestion; `now` is the original's `Date.now()` of the snooze test
    now: () => Date.now(), listPendingConfirmations: f(listPendingConfirmations), retryPrejudgeOneDecision: f(retryPrejudgeOneDecision),
    captureMobileOneInvocationBinding: f(captureMobileOneInvocationBinding), getRunEventBySource: f(getRunEventBySource),
    getInvocationRunReceipt: f(getInvocationRunReceipt), recordRunEvent: f(recordRunEvent),
    performOneMobileSuggestionAction: f(performOneMobileSuggestionAction), answerOneDispatchQuestion: f(answerOneDispatchQuestion),
    buildWorkbenchAvailable: f(buildWorkbenchAvailable), getCanonicalTask: f(getCanonicalTask), canonicalTaskOwnsChat: f(canonicalTaskOwnsChat),
    hasPassedTaskForceExecutionVerification: f(hasPassedTaskForceExecutionVerification),
    "mobileDomainPorts.handles": (...a) => mobileDomainPorts.handles(...(a as Parameters<typeof mobileDomainPorts.handles>)),
    "mobileDomainPorts.request": (...a) => mobileDomainPorts.request(...(a as Parameters<typeof mobileDomainPorts.request>)),
    normalizeRecommendation: f(normalizeRecommendation), removeChat: f(removeChat), resolveRolePoolPicks: f(resolveRolePoolPicks), routeOnly: f(routeOnly),
    runtimeModelUnavailableByInventory: f(runtimeModelUnavailableByInventory), runtimeUsesEngineModelSetting: f(runtimeUsesEngineModelSetting),
    setActiveRuntime: f(setActiveRuntime), setChatWorkingFolder: f(setChatWorkingFolder), setMobileConnectorEnabled: f(setMobileConnectorEnabled),
    setModelRoleMembers: f(setModelRoleMembers), testMobileConnector: f(testMobileConnector), workRuntimeCommands: f(workRuntimeCommands),
  };
  return fns;
}

const claimedChatOf = (params: unknown): string | null => {
  const p = (params && typeof params === "object" ? params : {}) as Record<string, unknown>;
  const direct = typeof p.chat === "string" ? p.chat : "";
  const scope = p.scope as Record<string, unknown> | null | undefined;
  const nested = scope && typeof scope === "object" && !Array.isArray(scope) && typeof scope.chat === "string" ? scope.chat : "";
  const claimed = direct || nested;
  return claimed.length > 0 && claimed.length <= 256 ? claimed : null;
};

function approvalHostFunctions(inst: RustAuthorityInstance, req: RustRequestFacts | undefined): Record<string, Fn> {
  const claimedChat = claimedChatOf(req?.params);
  return {
    listRuntimeAskUserRequests: (...a) => (listRuntimeAskUserRequests as unknown as Fn)(...a), submitRuntimeAskUserAnswer: (...a) => (submitRuntimeAskUserAnswer as unknown as Fn)(...a),
    appWideScopeStamp: (...a) => (appWideScopeStamp as unknown as Fn)(...a), listPendingBrowserApprovals: (...a) => (listPendingBrowserApprovals as unknown as Fn)(...a),
    listPendingToolApprovals: (...a) => (listPendingToolApprovals as unknown as Fn)(...a), noteToolApprovalHandler: (...a) => (noteToolApprovalHandler as unknown as Fn)(...a),
    closeQuestionFromPhone: (input) => closeQuestionFromPhone(input as Parameters<typeof closeQuestionFromPhone>[0], {
      chatArchived: (id) => { const chat = getChat(id); return chat ? Boolean(chat.archivedAt) : null; },
      messageOfChat: (id, messageId) => (getDb().prepare("SELECT role, text FROM chat_messages WHERE id = ? AND chat_id = ?").get(messageId, id) as { role: string; text: string } | undefined) ?? null,
      admit: (id) => admitAnswer(scopeOfChat(id), { account: appWideScopeStamp().account, surface: "phone", deviceTrusted: true, claimedChat }).ok,
      close: (item) => { closeQuestionCard(item); },
    }),
    resolveBrowserApprovalWithOwnerNote: (input) => {
      const i = input as { decision: BrowserPermissionDecision; requestId: string };
      return resolveBrowserApprovalWithOwnerNote({ ...(input as object), resolve: () => browserResolveApproval(i.requestId, i.decision) } as Parameters<typeof resolveBrowserApprovalWithOwnerNote>[0]);
    },
    resolveToolApprovalWithOwnerNote: (input) => {
      const i = input as { decision: "allow_once" | "allow_session" | "allow_always" | "deny"; requestId: string };
      const native = inst.options.nativeToolApprovals;
      const nativeOwned = native?.has(i.requestId) === true;
      return resolveToolApprovalWithOwnerNote({ ...(input as object), resolve: () => nativeOwned
        ? native!.resolve(req?.context, i.requestId, i.decision) as Awaited<ReturnType<typeof resolveToolApprovalFrom>>
        : resolveToolApprovalFrom(i.requestId, i.decision, { account: appWideScopeStamp().account, surface: "phone", deviceTrusted: true, claimedChat }, undefined, "phone") } as Parameters<typeof resolveToolApprovalWithOwnerNote>[0]);
    },
  };
}
