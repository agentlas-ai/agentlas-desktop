// The real services behind the questions of the Rust authority port (authority-rust.ts). Kept apart so the driver and its test load without Electron.
import type { RustAuthorityInstance } from "./authority-rust";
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
import { listRecentOneArtifactsForMobile } from "../store/run-events";
import { projectOneProfileForDevice } from "../../shared/one-profile";
import { oneSupervisor as localOneSupervisor, supervisorRunsInDaemon } from "../one/supervisor";
import { oneSupervisorEndpoint } from "../one/supervisor-native-runtime";
import { agentUsability, usabilityEnforced } from "../agents/usability";
import { attachChatToProject } from "../chat/chat-moves";
import { captureInvocationWorkspaceBinding } from "../invocation/workspace-binding";
import { clearDetectCache, detectRuntimes, resolveRolePoolPicks, setActiveRuntime } from "../runtime/detect";
import { cliModels, runtimeUsesEngineModelSetting } from "../../shared/models";
import { createChat, getChat, getChatWorkingFolder, removeChat, setChatWorkingFolder } from "../store/chats";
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

export function realHostFunctions(inst: RustAuthorityInstance): Record<string, Fn> {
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
