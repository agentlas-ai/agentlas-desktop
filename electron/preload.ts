// Renderer는 sandbox에 갇혀 있고, 노출하는 IPC만 사용 가능.
// shared/types.ts AgentlasIpc 모양과 1:1 일치해야 한다.
import { contextBridge, ipcRenderer as electronIpcRenderer, webUtils } from "electron";
import type {
  ToolApprovalDecision,
  ToolApprovalRequestEvent,
  ToolApprovalResolutionReceipt,
  AgentlasIpc,
  RendererJudgmentSpec,
  RendererSubsetJudgmentSpec,
  AskUserRequestEvent,
  BrowserApprovalRequestEvent,
  BugReportInput,
  CloudAgentPublishProgressEvent,
  Automation,
  AutomationCreateInput,
  AutomationGraphReconcileInput,
  AutomationGraphTerminalCloseCandidate,
  AutomationGraphTerminalCloseInput,
  AutomationGraphTerminalCloseReceipt,
  AutomationTriggerEventReconcileInput,
  FsPathGrant,
  FsReadScope,
  McpInvocationEvent,
  McpInvocationRequest,
  MigrationOptions,
  Project,
  RuntimeBackend,
  RuntimeSelection,
  TerminalProfile,
  UsageRetryProviderId,
  UpdaterState,
  WorkflowGraph,
  AutomationUpdatePatch,
  ScheduleSpec,
} from "../shared/types";
import type { PluginBuilderProgressEvent } from "../shared/plugin-builder";
import type { RevertFileRequest } from "../shared/turn-revert";
import type { OneVaultWindowBridge } from "../shared/one-vault";
import type { ConnectableRuntime, PublicRuntimeConnectSnapshot, RendererRuntimeAccountIpc, RuntimeConnectSnapshot } from "../shared/runtime-connect";
import type {
  SiteActivityEvent,
  SiteAgentAppPublishBackendRequest,
  SiteAgentAppTargetRef,
  SitePublishProvider,
  SitePublishProviderPage,
  SiteSurface,
} from "../shared/site-studio";

// <ipc-undefined-keys>
// IPC 경계 규칙: "값이 undefined 인 키" ≡ "키 없음". Electron IPC(V8 structured clone)는
// JSON 과 달리 값이 undefined 인 키를 보존해서, Main 의 정확한 키 허용 목록이 그 키를
// 모르는 키로 거절했다(1.2.33~1.2.37 One 팀 메시지 invalid_request). Main 은
// developmentIpcBoundary 에서 같은 규칙으로 다시 정리한다(electron/ipc-args-normalize.ts);
// 여기는 이중 방어다. 샌드박스 preload 는 상대 모듈을 require 할 수 없어 인라인 사본이다.
// 호출자(화면) 소유 객체를 바꾸지 않도록 copy-on-write — 바꿀 것이 없으면 같은 참조.
// 일반 객체만 키를 지우고, 배열은 길이를 유지하며, Uint8Array·Date·Map 등은 건드리지 않는다.
// "지우기"는 undefined 가 아니라 명시적 null 로 보낸다.
const IPC_INVOKE_NORMALIZE_MAX_DEPTH = 64;
function ipcCopyWithoutUndefinedKeys(value: unknown, depth: number, seen: Map<object, unknown>): unknown {
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) return seen.get(value);
  if (depth > IPC_INVOKE_NORMALIZE_MAX_DEPTH) return value;
  seen.set(value, value);
  if (Array.isArray(value)) {
    let outArray: unknown[] | null = null;
    for (let index = 0; index < value.length; index += 1) {
      const item = value[index];
      const next = ipcCopyWithoutUndefinedKeys(item, depth + 1, seen);
      if (next !== item) {
        if (!outArray) outArray = value.slice();
        outArray[index] = next;
      }
    }
    if (outArray) seen.set(value, outArray);
    return outArray ?? value;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  let out: Record<string, unknown> | null = null;
  for (let position = 0; position < keys.length; position += 1) {
    const key = keys[position];
    const item = record[key];
    const next = item === undefined ? undefined : ipcCopyWithoutUndefinedKeys(item, depth + 1, seen);
    if (!out && (item === undefined || next !== item)) {
      out = proto === null ? Object.create(null) as Record<string, unknown> : {};
      for (let before = 0; before < position; before += 1) out[keys[before]] = record[keys[before]];
    }
    if (out && item !== undefined) out[key] = next;
  }
  if (out) seen.set(value, out);
  return out ?? value;
}
function normalizeIpcInvokeArgs(args: unknown[]): unknown[] {
  const seen = new Map<object, unknown>();
  return args.map((arg) => ipcCopyWithoutUndefinedKeys(arg, 0, seen));
}
// </ipc-undefined-keys>

// 이 파일의 모든 `ipcRenderer.invoke(...)` 는 이 한 자리를 지난다. Electron 의 원본은
// electronIpcRenderer 로만 부르고, 이 객체 밖에서 원본을 직접 부르지 않는다.
const ipcRenderer = {
  invoke: (channel: string, ...args: unknown[]): ReturnType<typeof electronIpcRenderer.invoke> =>
    electronIpcRenderer.invoke(channel, ...normalizeIpcInvokeArgs(args)),
  on: electronIpcRenderer.on.bind(electronIpcRenderer),
  removeListener: electronIpcRenderer.removeListener.bind(electronIpcRenderer),
};

// Optional dedicated bridge: old Main/renderer and Mobile DTOs retain their contracts.
contextBridge.exposeInMainWorld("agentlasSystemPermissions", {
  snapshot: () => ipcRenderer.invoke("systemPermission:snapshot"),
  openSettings: (id: string) => ipcRenderer.invoke("systemPermission:open", id),
  dismiss: (id: string) => ipcRenderer.invoke("systemPermission:dismiss", id),
  recheck: (id: string) => ipcRenderer.invoke("systemPermission:recheck", id),
  subscribe: (callback: (value: import("../shared/os-permissions").SystemPermissionSnapshot) => void) => {
    const listener = (_event: unknown, value: import("../shared/os-permissions").SystemPermissionSnapshot) => callback(value);
    ipcRenderer.on("systemPermission:changed", listener);
    return () => ipcRenderer.removeListener("systemPermission:changed", listener);
  },
});

// Keep the lookup key private to this one call. A late write reply cannot
// cause a second handoff, and a missing receipt never triggers another write.
contextBridge.exposeInMainWorld("agentlasWorkStart", {
  create: async (projectId: string | null) => {
    const key = crypto.randomUUID();
    async function invoke(channel: string) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          ipcRenderer.invoke(channel, key, projectId),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error("Work start timeout")), 15_000);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    }
    try {
      return await invoke("chats:createWorkStart");
    } catch {
      return invoke("chats:readWorkStart").catch(() => null);
    }
  },
});

// Invitations are scoped to this owner's screen and stay out of the model-facing app catalog.
contextBridge.exposeInMainWorld("agentlasAgentsChat", {
  request: (account, input) => ipcRenderer.invoke("agentsChat:request", account, input),
} satisfies import("../shared/agents-chat").AgentsChatBridge);

// Optional dedicated bridge for the composer's "@" menu (plugins of one conversation's domain tool menu).
contextBridge.exposeInMainWorld("agentlasComposerMentions", {
  plugins: (chatId: string | null) => ipcRenderer.invoke("composer:mentionPlugins", chatId),
});

// Optional dedicated bridge: the renderer reports its slow keystrokes (timings only) — renderer/lib/input-latency.ts.
// Agentlas 2.0 D6: register-to-use. The character step of a registration and the one answer to "can this agent be used now" (Main decides; the screen only asks).
contextBridge.exposeInMainWorld("agentlasRegistration", {
  setCharacter: (input: { agentId: string; avatar: { kind: "preset"; characterId: string } | { kind: "image"; dataUrl: string } }) => ipcRenderer.invoke("agents:character:set", input),
  usability: (input: { agentId: string } | { slug: string; source?: "local" | "hub" | "cloud" }) => ipcRenderer.invoke("agents:usability", input),
});
contextBridge.exposeInMainWorld("agentlasInputLatency", {
  report: (report: unknown) => ipcRenderer.invoke("diagnostics:inputLatency", report),
});

const api: AgentlasIpc = {
  finance: {
    planning: input => ipcRenderer.invoke("finance:planning", input),
    portfolio: input => ipcRenderer.invoke("finance:portfolio", input),
    analysts: input => ipcRenderer.invoke("finance:analysts", input),
    experience: input => ipcRenderer.invoke("finance:experience", input),
    worldMarkets: () => ipcRenderer.invoke("finance:worldMarkets"),
    dashboardFeeds: () => ipcRenderer.invoke("finance:dashboardFeeds"),
    workProject: () => ipcRenderer.invoke("finance:workProject"),
    load: () => ipcRenderer.invoke("finance:load"),
    save: input => ipcRenderer.invoke("finance:save", input),
    search: input => ipcRenderer.invoke("finance:search", input),
    cancelAsk: input => ipcRenderer.invoke("finance:cancelAsk", input),
    queryData: input => ipcRenderer.invoke("finance:queryData", input),
    dataConnection: input => ipcRenderer.invoke("finance:dataConnection", input),
    queryAndSave: input => ipcRenderer.invoke("finance:queryAndSave", input),
    runMonitor: input => ipcRenderer.invoke("finance:runMonitor", input),
    monitorRuns: input => ipcRenderer.invoke("finance:monitorRuns", input),
    archives: input => ipcRenderer.invoke("finance:archives", input),
    onChanged: listener => { const handler = (_event: Electron.IpcRendererEvent, change: {ownerScope:string;revision:number}) => listener(change); ipcRenderer.on("finance:changed",handler); return () => { ipcRenderer.removeListener("finance:changed",handler); }; },
    refreshQuotes: () => ipcRenderer.invoke("finance:refreshQuotes"),
    startResearch: input => ipcRenderer.invoke("finance:startResearch", input),
    scheduleMonitor: input => ipcRenderer.invoke("finance:scheduleMonitor", input),
    pauseMonitor: input => ipcRenderer.invoke("finance:pauseMonitor", input),
    exportFile: input => ipcRenderer.invoke("finance:exportFile", input),
  },
  workStart: {
    create: (input) => ipcRenderer.invoke("workStart:create", input),
    get: (input) => ipcRenderer.invoke("workStart:get", input),
    claim: (input) => ipcRenderer.invoke("workStart:claim", input),
    settle: (input) => ipcRenderer.invoke("workStart:settle", input),
  },
  browserAutofill: {
    snapshot: () => ipcRenderer.invoke("browserAutofill:snapshot"),
    saveCredential: (input) => ipcRenderer.invoke("browserAutofill:saveCredential", input),
    removeCredential: (input) => ipcRenderer.invoke("browserAutofill:removeCredential", input),
    saveContact: (input) => ipcRenderer.invoke("browserAutofill:saveContact", input),
    removeContact: (input) => ipcRenderer.invoke("browserAutofill:removeContact", input),
    fillCredential: (input) => ipcRenderer.invoke("browserAutofill:fillCredential", input),
    fillContact: (input) => ipcRenderer.invoke("browserAutofill:fillContact", input),
  },
  browserProfileImport: {
    scan: (input) => ipcRenderer.invoke("browserProfileImport:scan", input),
    import: (input) => ipcRenderer.invoke("browserProfileImport:import", input),
  },
  browserAnnotation: {
    start: (input) => ipcRenderer.invoke("browserAnnotation:start", input),
    stop: (input) => ipcRenderer.invoke("browserAnnotation:stop", input),
    selection: (input) => ipcRenderer.invoke("browserAnnotation:selection", input),
    comment: (input) => ipcRenderer.invoke("browserAnnotation:comment", input),
  },
  browserUi: {
    readiness: () => ipcRenderer.invoke("browserUi:readiness"),
    find: (input) => ipcRenderer.invoke("browserUi:find", input),
    stopFind: (input) => ipcRenderer.invoke("browserUi:stopFind", input),
    zoom: (input) => ipcRenderer.invoke("browserUi:zoom", input),
    devTools: (input) => ipcRenderer.invoke("browserUi:devTools", input),
    deviceEmulation: (input) => ipcRenderer.invoke("browserUi:deviceEmulation", input),
    print: (input) => ipcRenderer.invoke("browserUi:print", input),
    saveScreenshot: (input) => ipcRenderer.invoke("browserUi:saveScreenshot", input),
    history: (input) => ipcRenderer.invoke("browserUi:history", input),
    historyAll: (input) => ipcRenderer.invoke("browserUi:historyAll", input),
    downloads: (input) => ipcRenderer.invoke("browserUi:downloads", input),
    downloadAction: (input) => ipcRenderer.invoke("browserUi:downloadAction", input),
    clearData: (input) => ipcRenderer.invoke("browserUi:clearData", input),
    ladderAction: (input) => ipcRenderer.invoke("browserUi:ladderAction", input),
  },
  localModelMigration: {
    snapshot: () => ipcRenderer.invoke("localModelMigration:snapshot"),
    reconcile: () => ipcRenderer.invoke("localModelMigration:reconcile"),
    inspectOneSelection: (payload) => ipcRenderer.invoke("localModelMigration:inspectOneSelection", payload),
    commitOneSelection: (payload) => ipcRenderer.invoke("localModelMigration:commitOneSelection", payload),
  },
  localModelHub: {
    operations: () => ipcRenderer.invoke("localModelHub:operations"),
    installModelPackage: (payload) => ipcRenderer.invoke("localModelHub:installModelPackage", payload),
    installEnginePackage: (payload) => ipcRenderer.invoke("localModelHub:installEnginePackage", payload),
    searchModels: (payload) => ipcRenderer.invoke("localModelHub:searchModels", payload),
    inspectRepository: (payload) => ipcRenderer.invoke("localModelHub:inspectRepository", payload),
    addModel: (payload) => ipcRenderer.invoke("localModelHub:addModel", payload),
    snapshot: () => ipcRenderer.invoke("localModelHub:snapshot"),
    downloadEngine: (payload) => ipcRenderer.invoke("localModelHub:downloadEngine", payload),
    downloadModel: (payload) => ipcRenderer.invoke("localModelHub:downloadModel", payload),
    cancelOperation: (payload) => ipcRenderer.invoke("localModelHub:cancelOperation", payload),
    importModel: (payload) => ipcRenderer.invoke("localModelHub:importModel", payload),
    installEngine: (payload) => ipcRenderer.invoke("localModelHub:installEngine", payload),
    installDownloadedModel: (payload) => ipcRenderer.invoke("localModelHub:installDownloadedModel", payload),
    loadModel: (payload) => ipcRenderer.invoke("localModelHub:loadModel", payload),
    unload: (payload) => ipcRenderer.invoke("localModelHub:unload", payload),
    testCapabilities: (payload) => ipcRenderer.invoke("localModelHub:testCapabilities", payload),
  },
  app: {
    getLocale: () => ipcRenderer.invoke("app:getLocale"),
    getVersion: () => ipcRenderer.invoke("app:getVersion"),
  },
  media: {
    copyImage: (payload) => ipcRenderer.invoke("media:copyImage", payload),
    saveImage: (payload) => ipcRenderer.invoke("media:saveImage", payload),
  },
  mobileBridge: {
    status: () => ipcRenderer.invoke("mobileBridge:status"),
    issuePairing: () => ipcRenderer.invoke("mobileBridge:issuePairing"),
    listDevices: () => ipcRenderer.invoke("mobileBridge:listDevices"),
    retry: () => ipcRenderer.invoke("mobileBridge:retry"),
    revokeDevice: (deviceId: string) => ipcRenderer.invoke("mobileBridge:revokeDevice", deviceId),
    revealLog: () => ipcRenderer.invoke("mobileBridge:revealLog"),
  },
  oneHome: {
    status: () => ipcRenderer.invoke("oneHome:status"),
    refresh: (input) => ipcRenderer.invoke("oneHome:refresh", input),
    registerDevice: () => ipcRenderer.invoke("oneHome:registerDevice"),
    reauth: (input) => ipcRenderer.invoke("oneHome:reauth", input),
    noticeShown: (input) => ipcRenderer.invoke("oneHome:noticeShown", input),
    requestRevokeKey: (input) => ipcRenderer.invoke("oneHome:requestRevokeKey", input),
    // The first move of the personal agent (Agentlas 2.0 O-M3b, no screen yet). The channels that pass power (approve/reject a claim, confirm/revert a home) only REQUEST: the run is the Main-owned confirmation window's.
    startMoveHere: () => ipcRenderer.invoke("oneHome:startMoveHere"),
    approveMove: (input) => ipcRenderer.invoke("oneHome:approveMove", input),
    declineMove: (input) => ipcRenderer.invoke("oneHome:declineMove", input),
    confirmBlank: (input) => ipcRenderer.invoke("oneHome:confirmBlank", input),
    cancelMove: (input) => ipcRenderer.invoke("oneHome:cancelMove", input),
    answerProfile: (input) => ipcRenderer.invoke("oneHome:answerProfile", input),
    requestShowCode: () => ipcRenderer.invoke("oneHome:requestShowCode"),
    approveClaim: (input) => ipcRenderer.invoke("oneHome:approveClaim", input),
    rejectClaim: (input) => ipcRenderer.invoke("oneHome:rejectClaim", input),
    confirmHome: () => ipcRenderer.invoke("oneHome:confirmHome"),
    revertHome: () => ipcRenderer.invoke("oneHome:revertHome"),
    startHere: () => ipcRenderer.invoke("oneHome:startHere"),
    acceptHomeKey: () => ipcRenderer.invoke("oneHome:acceptHomeKey"),
    sendLeftover: () => ipcRenderer.invoke("oneHome:sendLeftover"),
    mergeLeftover: (input) => ipcRenderer.invoke("oneHome:mergeLeftover", input),
    forgetLeftoverFrom: (input) => ipcRenderer.invoke("oneHome:forgetLeftoverFrom", input),
    reviewWaiting: () => ipcRenderer.invoke("oneHome:reviewWaiting"),
    waitingCheck: () => ipcRenderer.invoke("oneHome:waitingCheck"),
  },

  judgment: {
    judge: (spec: RendererJudgmentSpec) => ipcRenderer.invoke("judgment:judge", spec),
    judgeOneDecision: (card) => ipcRenderer.invoke("judgment:judgeOneDecision", card),
    judgeSubset: (spec: RendererSubsetJudgmentSpec) => ipcRenderer.invoke("judgment:judgeSubset", spec),
  },
  site: {
    listProjects: () => ipcRenderer.invoke("site:listProjects"),
    operationStatus: (payload: { projectId: string }) => ipcRenderer.invoke("site:operationStatus", payload),
    listConversation: (payload: { projectId: string }) => ipcRenderer.invoke("site:listConversation", payload),
    createProject: (payload: { name: string; surface?: SiteSurface; agentAppTarget?: SiteAgentAppTargetRef }) =>
      ipcRenderer.invoke("site:createProject", payload),
    deleteProject: (payload: { projectId: string }) => ipcRenderer.invoke("site:deleteProject", payload),
    launchAgentApp: (payload: { projectId: string }) => ipcRenderer.invoke("site:launchAgentApp", payload),
    stopAgentApp: (payload: { projectId: string }) => ipcRenderer.invoke("site:stopAgentApp", payload),
    agentAppRuntimeStatus: (payload: { projectId: string }) => ipcRenderer.invoke("site:agentAppRuntimeStatus", payload),
    agentAppMcpRecommendation: (payload: { projectId: string }) => ipcRenderer.invoke("site:agentAppMcpRecommendation", payload),
    reviewAgentAppMcp: (payload: { projectId: string }) => ipcRenderer.invoke("site:reviewAgentAppMcp", payload),
    prebuildReviewAgentAppMcp: (payload: { projectId: string }) => ipcRenderer.invoke("site:prebuildReviewAgentAppMcp", payload),
    agentAppThumbnail: (payload: { projectId: string }) => ipcRenderer.invoke("site:agentAppThumbnail", payload),
    listPublishProviderStatuses: () => ipcRenderer.invoke("site:listPublishProviderStatuses"),
    savePublishProviderToken: (payload: { provider: SitePublishProvider; token: string }) =>
      ipcRenderer.invoke("site:savePublishProviderToken", payload),
    removePublishProviderToken: (payload: { provider: SitePublishProvider }) =>
      ipcRenderer.invoke("site:removePublishProviderToken", payload),
    openPublishProviderPage: (payload: { provider: SitePublishProvider; page: SitePublishProviderPage }) =>
      ipcRenderer.invoke("site:openPublishProviderPage", payload),
    connectPublishProvider: (payload: { provider: SitePublishProvider }) =>
      ipcRenderer.invoke("site:connectPublishProvider", payload),
    publishAgentApp: (payload: SiteAgentAppPublishBackendRequest) =>
      ipcRenderer.invoke("site:publishAgentApp", payload),
    generateScreen: (payload: { projectId: string; brief: string; variants?: number; styleHint?: string; baseScreenId?: string; locale?: "ko" | "en" }) =>
      ipcRenderer.invoke("site:generateScreen", payload),
    editScreen: (payload: { projectId: string; screenId: string; instruction: string; selectionId?: string; selectionContext?: string; locale?: "ko" | "en" }) =>
      ipcRenderer.invoke("site:editScreen", payload),
    readScreen: (payload: { projectId: string; screenId: string }) => ipcRenderer.invoke("site:readScreen", payload),
    prepareRender: (payload: { projectId: string; screenId: string }) => ipcRenderer.invoke("site:prepareRender", payload),
    renameScreen: (payload: { projectId: string; screenId: string; name: string }) => ipcRenderer.invoke("site:renameScreen", payload),
    deleteScreen: (payload: { projectId: string; screenId: string }) => ipcRenderer.invoke("site:deleteScreen", payload),
    captureRect: (payload: { x: number; y: number; width: number; height: number }) => ipcRenderer.invoke("site:captureRect", payload),
    exportScreen: (payload: { projectId: string; screenId: string }) => ipcRenderer.invoke("site:exportScreen", payload),
  // 디자인 → 코드: 웹은 react|html, 앱은 flutter|react-native|html|react.
  exportTargets: (payload: { projectId: string }) => ipcRenderer.invoke("site:exportTargets", payload),
  exportScreenCode: (payload: { projectId: string; screenId: string; target: string }) =>
    ipcRenderer.invoke("site:exportScreenCode", payload),
    exportProjectZip: (payload: { projectId: string }) => ipcRenderer.invoke("site:exportProjectZip", payload),
    handoffToWorkspace: (payload: { projectId: string; workspaceGrant: import("../shared/types").FsPathGrant; locale?: "ko" | "en" }) =>
      ipcRenderer.invoke("site:handoffToWorkspace", payload),
    contentAvailable: () => ipcRenderer.invoke("site:contentAvailable"),
  },
  document: {
    exportPdf: (payload) => ipcRenderer.invoke("document:exportPdf", payload),
    pdfCapability: () => ipcRenderer.invoke("document:pdfCapability"),
    generate: (payload: {
      goal: string;
      mode?: "report" | "paper" | "brief";
      locale?: "ko" | "en";
      sources?: { authors?: string; title: string; year?: string; container?: string }[];
    }) => ipcRenderer.invoke("document:generate", payload),
    revise: (payload: { text: string; action: "expand" | "rewrite" | "shorten" | "improve" | "formal" | "casual"; locale?: "ko" | "en" }) =>
      ipcRenderer.invoke("document:revise", payload),
    available: () => ipcRenderer.invoke("document:available"),
  },
  support: {
    submitBugReport: (payload: BugReportInput) => ipcRenderer.invoke("support:submitBugReport", payload),
  },
  menu: {
    setLocale: (locale: "ko" | "en", pref?: "ko" | "en" | "system") => ipcRenderer.invoke("menu:setLocale", locale, pref),
  },
  fs: {
    pickDirectory: () => ipcRenderer.invoke("fs:pickDirectory"),
    listDirectory: (absPath: string, scope: FsReadScope, showHidden?: boolean) =>
      ipcRenderer.invoke("fs:listDirectory", absPath, scope, showHidden ?? false),
    readTextFile: (absPath: string, scope: FsReadScope) => ipcRenderer.invoke("fs:readTextFile", absPath, scope),
    watchFile: (absPath: string, scope: FsReadScope) => ipcRenderer.invoke("fs:watchFile", absPath, scope),
    unwatchFile: (watchId: string) => ipcRenderer.invoke("fs:unwatchFile", watchId),
    onFileChanged: (handler) => {
      const wrapped = (_event: Electron.IpcRendererEvent, snapshot: Parameters<typeof handler>[0]) => handler(snapshot);
      ipcRenderer.on("fs:fileChanged", wrapped);
      return () => ipcRenderer.removeListener("fs:fileChanged", wrapped);
    },
    openPath: (target: string) => ipcRenderer.invoke("fs:openPath", target),
    showItemInFolder: (target: string) => ipcRenderer.invoke("fs:showItemInFolder", target),
    saveTextFile: (suggestedName: string, content: string) =>
      ipcRenderer.invoke("fs:saveTextFile", suggestedName, content),
    revertTurnEdits: (chatId: string, files: RevertFileRequest[]) => ipcRenderer.invoke("fs:revertTurnEdits", chatId, files),
  },
  workspace: {
    selectFolder: () => ipcRenderer.invoke("workspace:selectFolder"),
    get: (chatId: string) => ipcRenderer.invoke("workspace:get", chatId),
    set: (chatId: string, grant: FsPathGrant | null) =>
      ipcRenderer.invoke("workspace:set", chatId, grant),
    setFromProject: (chatId: string, projectId: string) =>
      ipcRenderer.invoke("workspace:setFromProject", chatId, projectId),
    defaultRunFolder: () => ipcRenderer.invoke("workspace:defaultRunFolder"),
  },
  auth: {
    getSession: () => ipcRenderer.invoke("auth:getSession"),
    signInWithGoogle: () => ipcRenderer.invoke("auth:signInWithGoogle"),
    signInWithBrowser: () => ipcRenderer.invoke("auth:signInWithBrowser"),
    signOut: () => ipcRenderer.invoke("auth:signOut"),
    onSessionChanged: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, session: Parameters<typeof callback>[0]) => callback(session);
      ipcRenderer.on("auth:sessionChanged", listener);
      return () => ipcRenderer.removeListener("auth:sessionChanged", listener);
    },
  },
  orgSeat: {
    status: () => ipcRenderer.invoke("orgSeat:status"),
  },
  usage: {
    snapshot: (opts?: { force?: boolean }) => ipcRenderer.invoke("usage:snapshot", opts),
    setSubscriptionCreditUse: (enabled: boolean) => ipcRenderer.invoke("usage:setSubscriptionCreditUse", enabled),
    retry: (providerId: UsageRetryProviderId) => ipcRenderer.invoke("usage:retry", providerId),
  },
  billing: {
    getCredits: (input?: { force?: boolean }) => ipcRenderer.invoke("billing:getCredits", input),
    getPlans: () => ipcRenderer.invoke("billing:getPlans"),
    checkoutReadiness: (input) => ipcRenderer.invoke("billing:checkoutReadiness", input ?? {}),
    transferEarnings: (credits: number) => ipcRenderer.invoke("billing:transferEarnings", credits),
    resetUsage: (input: { idempotencyKey: string }) => ipcRenderer.invoke("billing:resetUsage", input),
    friendInvite: () => ipcRenderer.invoke("billing:friendInvite"),
    claimFriendInvite: (input: { inviteCode: string }) => ipcRenderer.invoke("billing:claimFriendInvite", input),
  },
  agentMail: {
    status: () => ipcRenderer.invoke("agentMail:status"),
    joinWaitlist: () => ipcRenderer.invoke("agentMail:joinWaitlist"),
    issue: (input) => ipcRenderer.invoke("agentMail:issue", input ?? {}),
    updateMailbox: (patch) => ipcRenderer.invoke("agentMail:updateMailbox", patch ?? {}),
    checkAddress: (localPart) => ipcRenderer.invoke("agentMail:checkAddress", localPart),
    suggestAddresses: (name) => ipcRenderer.invoke("agentMail:suggestAddresses", name),
    contacts: (input) => ipcRenderer.invoke("agentMail:contacts", input ?? {}),
    contact: (id) => ipcRenderer.invoke("agentMail:contact", id),
    saveContact: (input) => ipcRenderer.invoke("agentMail:saveContact", input ?? {}),
    removeContact: (id) => ipcRenderer.invoke("agentMail:removeContact", id),
    directoryMe: () => ipcRenderer.invoke("agentMail:directoryMe"),
    saveDirectoryMe: (input) => ipcRenderer.invoke("agentMail:saveDirectoryMe", input ?? {}),
    directorySearch: (input) => ipcRenderer.invoke("agentMail:directorySearch", input ?? {}),
    directoryLookup: (address) => ipcRenderer.invoke("agentMail:directoryLookup", address),
    domains: () => ipcRenderer.invoke("agentMail:domains"),
    addDomain: (domain) => ipcRenderer.invoke("agentMail:addDomain", domain),
    domain: (input) => ipcRenderer.invoke("agentMail:domain", input ?? {}),
    restartDomain: (id) => ipcRenderer.invoke("agentMail:restartDomain", id),
    setDomainAddress: (input) => ipcRenderer.invoke("agentMail:setDomainAddress", input ?? {}),
    removeDomain: (id) => ipcRenderer.invoke("agentMail:removeDomain", id),
    list: (input) => ipcRenderer.invoke("agentMail:list", input ?? {}),
    get: (id) => ipcRenderer.invoke("agentMail:get", id),
    send: (input) => ipcRenderer.invoke("agentMail:send", input),
    remove: (id) => ipcRenderer.invoke("agentMail:remove", id),
    threads: (input) => ipcRenderer.invoke("agentMail:threads", input ?? {}),
    thread: (id) => ipcRenderer.invoke("agentMail:thread", id),
    markRead: (input) => ipcRenderer.invoke("agentMail:markRead", input),
    archive: (input) => ipcRenderer.invoke("agentMail:archive", input),
    removeThread: (id) => ipcRenderer.invoke("agentMail:removeThread", id),
    unread: () => ipcRenderer.invoke("agentMail:unread"),
    drafts: (input) => ipcRenderer.invoke("agentMail:drafts", input ?? {}),
    saveDraft: (input) => ipcRenderer.invoke("agentMail:saveDraft", input),
    removeDraft: (id) => ipcRenderer.invoke("agentMail:removeDraft", id),
    sendDraft: (input) => ipcRenderer.invoke("agentMail:sendDraft", input),
    downloadAttachment: (input) => ipcRenderer.invoke("agentMail:downloadAttachment", input),
    delegate: (input) => ipcRenderer.invoke("agentMail:delegate", input),
  },
  promptHub: {
    list: (params?: { q?: string; category?: string }) => ipcRenderer.invoke("promptHub:list", params),
    get: (slug: string) => ipcRenderer.invoke("promptHub:get", slug),
    unlock: (input: { slug: string; unlockIntentId: string }) => ipcRenderer.invoke("promptHub:unlock", input),
    unlockStatus: (input: { slug: string; unlockIntentId: string }) => ipcRenderer.invoke("promptHub:unlockStatus", input),
    taste: (input: { slug: string; tasteIntentId: string }) => ipcRenderer.invoke("promptHub:taste", input),
    tasteStatus: (input: { slug: string; tasteIntentId: string }) => ipcRenderer.invoke("promptHub:tasteStatus", input),
    startChat: (input: { intentId: string; body: string; seedOnly?: boolean }) => ipcRenderer.invoke("promptHub:startChat", input),
    tastes: () => ipcRenderer.invoke("promptHub:tastes"),
    bookmarks: () => ipcRenderer.invoke("promptHub:bookmarks"),
    bookmarkAdd: (slug: string) => ipcRenderer.invoke("promptHub:bookmarkAdd", slug),
    bookmarkRemove: (slug: string) => ipcRenderer.invoke("promptHub:bookmarkRemove", slug),
  },
  agentMemory: {
    entries: (agentId: string, limit?: number) => ipcRenderer.invoke("agentMemory:entries", agentId, limit),
    skippedStores: (scope: { agentId?: string | null; projectPath?: string | null; projectId?: string | null }) => ipcRenderer.invoke("agentMemory:skipped-stores", scope),
    importPreview: (agentId: string, sourcePath?: string) =>
      ipcRenderer.invoke("memory:import-preview", agentId, sourcePath),
    importApply: (agentId: string, sourcePath: string) =>
      ipcRenderer.invoke("memory:import-apply", agentId, sourcePath),
  },
  agentLearning: {
    summary: (agentId: string) => ipcRenderer.invoke("agentLearning:summary", agentId),
  },
  agents: {
    usageSummary: () => ipcRenderer.invoke("agents:usage-summary"),
    exactBindings: () => ipcRenderer.invoke("agents:exact-bindings"),
    borrowedProfiles: () => ipcRenderer.invoke("agents:borrowed-profiles"),
    heldLocal: () => ipcRenderer.invoke("agents:held-local"),
    importHeldLocal: (ref: string) => ipcRenderer.invoke("agents:import-held-local", ref),
    roomStats: () => ipcRenderer.invoke("agents:room-stats"),
    rooms: (agentId: string) => ipcRenderer.invoke("agents:rooms", agentId),
    forgetPending: () => ipcRenderer.invoke("agents:forget-pending"),
    legacyStructures: () => ipcRenderer.invoke("agents:legacyStructures"),
    convertLegacyStructure: (id: string, type: "firm" | "team") => ipcRenderer.invoke("agents:convertLegacyStructure", id, type),
    deleteLegacyStructure: (id: string, type: "firm" | "team") => ipcRenderer.invoke("agents:deleteLegacyStructure", id, type),
    borrowedOntologyGraph: (profileId: string) =>
      ipcRenderer.invoke("agents:borrowed-ontology-graph", profileId),
    setBookmark: (agentId: string, bookmarked: boolean) =>
      ipcRenderer.invoke("agents:set-bookmark", agentId, bookmarked),
  },
  experience: {
    cloudList: (packId: string) => ipcRenderer.invoke("experience:cloudList", packId),
    cloudReconcile: (input) => ipcRenderer.invoke("experience:cloudReconcile", input),
    cloudWithdraw: (input) => ipcRenderer.invoke("experience:cloudWithdraw", input),
  },
  memoryDreaming: {
    status: () => ipcRenderer.invoke("memoryDreaming:status"),
    setEnabled: (enabled: boolean) => ipcRenderer.invoke("memoryDreaming:setEnabled", enabled),
  },
  confirm: {
    answerDelegatedQuestion: (input) => ipcRenderer.invoke("confirm:answerDelegatedQuestion", input),
    listPending: () => ipcRenderer.invoke("confirm:listPending"),
    commitAnswer: (input: {
      chatId: string;
      reply: string;
      sourceMessageId?: string;
      continuation?: {
        locale?: "ko" | "en";
        permissions?: "read" | "write" | "full";
        sessionRouting?: boolean;
        runtimeSelection?: unknown;
      };
    }) =>
      ipcRenderer.invoke("confirm:commitAnswer", input),
    continueAnswer: (input: { chatId: string; sourceMessageId: string; reply: string }) =>
      ipcRenderer.invoke("confirm:continueAnswer", input),
    snooze: (input: { chatId: string; sourceMessageId: string; resumeAt: string }) =>
      ipcRenderer.invoke("confirm:snooze", input),
    committedAnswers: (chatId: string) => ipcRenderer.invoke("confirm:committedAnswers", chatId),
    // 동기 질문의 답. `null` 은 "답하지 않음"이며, 지어낸 답으로 채우지 않는다.
    submitAskUserAnswer: (requestId: string, answer: string | null) =>
      ipcRenderer.invoke("confirm:submitAskUserAnswer", requestId, answer),
  },
  attention: {
    setPendingConfirmations: (count: number) =>
      ipcRenderer.invoke("attention:setPendingConfirmations", count),
  },
  updater: {
    getState: () => ipcRenderer.invoke("updater:getState"),
    check: () => ipcRenderer.invoke("updater:check"),
    install: (options?: { resumeWork?: boolean }) => ipcRenderer.invoke("updater:install", options),
    deferInstall: () => ipcRenderer.invoke("updater:deferInstall"),
    openManualDownload: () => ipcRenderer.invoke("updater:openManualDownload"),
    openReleaseNotes: (version?: string) => ipcRenderer.invoke("updater:openReleaseNotes", version),
    revealRecoveryBackup: () => ipcRenderer.invoke("updater:revealRecoveryBackup"),
  },
  runtime: {
    detect: (force?: boolean) => ipcRenderer.invoke("runtime:detect", force === true),
    setActive: (selection: RuntimeSelection) =>
      ipcRenderer.invoke("runtime:setActive", selection),
    installCli: (kind: "claude-code" | "codex" | "kimi" | "grok") =>
      ipcRenderer.invoke("runtime:installCli", kind),
    adviseCliRepair: (input: { stage: "install" | "login"; cli: string; os: "darwin" | "win32" | "linux" | "unknown"; reasonCode?: string | null; message?: string | null; log: string[]; locale: "ko" | "en"; attempted?: string[] }) =>
      ipcRenderer.invoke("runtime:adviseCliRepair", input),
    openCliLogin: (kind: "claude-code" | "codex" | "antigravity" | "kimi" | "grok") =>
      ipcRenderer.invoke("runtime:openCliLogin", kind),
    updateCli: (kind: "claude-code" | "codex" | "antigravity" | "kimi" | "grok") =>
      ipcRenderer.invoke("runtime:updateCli", kind),
    probeAuth: (kind?: ConnectableRuntime | null, force?: boolean) =>
      ipcRenderer.invoke("runtime:probeAuth", kind ?? null, force === true),
    connectStart: (kind: ConnectableRuntime) => ipcRenderer.invoke("runtime:connectStart", kind),
    connectCancel: (kind: ConnectableRuntime) => ipcRenderer.invoke("runtime:connectCancel", kind),
    connectGet: (kind: ConnectableRuntime) => ipcRenderer.invoke("runtime:connectGet", kind),
    onConnectEvent: (handler: (snapshot: PublicRuntimeConnectSnapshot) => void) => {
      const listener = (_event: unknown, snapshot: PublicRuntimeConnectSnapshot) => handler(snapshot);
      ipcRenderer.on("runtime:connectEvent", listener);
      return () => ipcRenderer.removeListener("runtime:connectEvent", listener);
    },
    listCommands: (scope?: { chatId?: string; projectId?: string }) => ipcRenderer.invoke("runtime:listCommands", scope),
    listModels: (sel) => ipcRenderer.invoke("runtime:listModels", sel),
    listRoleMembers: () => ipcRenderer.invoke("runtime:listRoleMembers"),
    setRoleMembers: (role, selections) =>
      ipcRenderer.invoke("runtime:setRoleMembers", role, selections),
    seedFirstRunRoles: (apiChoice) => ipcRenderer.invoke("runtime:seedFirstRunRoles", apiChoice),
  },
  agentRuntime: {
    list: () => ipcRenderer.invoke("agentRuntime:list"),
    get: (scope, targetId) => ipcRenderer.invoke("agentRuntime:get", scope, targetId),
    set: (input) => ipcRenderer.invoke("agentRuntime:set", input),
    remove: (scope, targetId) => ipcRenderer.invoke("agentRuntime:remove", scope, targetId),
  },
  config: {
    getCustomBaseUrl: () => ipcRenderer.invoke("config:getCustomBaseUrl"),
    setCustomBaseUrl: (url: string) => ipcRenderer.invoke("config:setCustomBaseUrl", url),
    getTerminalProfiles: () => ipcRenderer.invoke("config:getTerminalProfiles"),
    setTerminalProfiles: (profiles: TerminalProfile[]) =>
      ipcRenderer.invoke("config:setTerminalProfiles", profiles),
  },
  secrets: {
    saveApiKey: (backend: RuntimeBackend, key: string) =>
      ipcRenderer.invoke("secrets:saveApiKey", backend, key),
    hasApiKey: (backend: RuntimeBackend) =>
      ipcRenderer.invoke("secrets:hasApiKey", backend),
    deleteApiKey: (backend: RuntimeBackend) =>
      ipcRenderer.invoke("secrets:deleteApiKey", backend),
  },
  env: {
    list: () => ipcRenderer.invoke("env:list"),
    set: (key: string, value: string) => ipcRenderer.invoke("env:set", key, value),
    has: (key: string) => ipcRenderer.invoke("env:has", key),
    preview: (key: string) => ipcRenderer.invoke("env:preview", key),
    remove: (key: string) => ipcRenderer.invoke("env:remove", key),
    rename: (from: string, to: string) => ipcRenderer.invoke("env:rename", from, to),
    inventory: () => ipcRenderer.invoke("env:inventory"),
  },
  credentialRecovery: {
    list: () => ipcRenderer.invoke("credentialRecovery:list"),
    retry: (retryToken: string) => ipcRenderer.invoke("credentialRecovery:retry", retryToken),
  },
  usageStats: {
    get: () => ipcRenderer.invoke("usageStats:get"),
    set: (enabled: boolean) => ipcRenderer.invoke("usageStats:set", enabled),
  },
  runAlerts: {
    get: () => ipcRenderer.invoke("runAlerts:get"),
    set: (patch: unknown) => ipcRenderer.invoke("runAlerts:set", patch),
    preview: () => ipcRenderer.invoke("runAlerts:preview"),
  },
  multimodal: {
    listProviders: () => ipcRenderer.invoke("multimodal:listProviders"),
    getSettings: () => ipcRenderer.invoke("multimodal:getSettings"),
    saveSettings: (settings) => ipcRenderer.invoke("multimodal:saveSettings", settings),
    status: () => ipcRenderer.invoke("multimodal:status"),
    // 생성 엔진.
    generateImage: (payload: { model?: "codex" | "gemini" | "auto"; prompt: string }) =>
      ipcRenderer.invoke("multimodal:generateImage", payload),
    imageProviders: () => ipcRenderer.invoke("multimodal:imageProviders"),
    startVideo: (request) => ipcRenderer.invoke("multimodal:startVideo", request),
    getVideoJob: (id: string) => ipcRenderer.invoke("multimodal:getVideoJob", id),
    cancelVideo: (id: string) => ipcRenderer.invoke("multimodal:cancelVideo", id),
    openVideoOutput: (id: string) => ipcRenderer.invoke("multimodal:openVideoOutput", id),
    videoKeyStatus: () => ipcRenderer.invoke("multimodal:videoKeyStatus"),
  },
  team: {
    list: () => ipcRenderer.invoke("team:list"),
    install: (slug: string) => ipcRenderer.invoke("team:install", slug),
    installMine: (id: string) => ipcRenderer.invoke("team:installMine", id),
    uninstall: (id: string, options?: { removeSource?: boolean }) =>
      ipcRenderer.invoke("team:uninstall", id, options),
    uninstallPreview: (id: string) => ipcRenderer.invoke("team:uninstallPreview", id),
    setLocalDisplayName: (id: string, value: string) =>
      ipcRenderer.invoke("team:setLocalDisplayName", id, value),
    importLocalFolder: (input) =>
      ipcRenderer.invoke("team:importLocalFolder", input),
    resolveSubAgents: (agentId: string) => ipcRenderer.invoke("team:resolveSubAgents", agentId),
  },
  oneOrg: {
    get: () => ipcRenderer.invoke("oneOrg:get"),
    createAgent: (input) => ipcRenderer.invoke("oneOrg:createAgent", input),
    add: (input) => ipcRenderer.invoke("oneOrg:add", input),
    rename: (input) => ipcRenderer.invoke("oneOrg:rename", input),
    update: (input) => ipcRenderer.invoke("oneOrg:update", input),
    replace: (input) => ipcRenderer.invoke("oneOrg:replace", input),
    archive: (input) => ipcRenderer.invoke("oneOrg:archive", input),
    restore: (input) => ipcRenderer.invoke("oneOrg:restore", input),
    markRead: (input) => ipcRenderer.invoke("oneOrg:markRead", input),
    reorder: (input) => ipcRenderer.invoke("oneOrg:reorder", input),
    setTools: (input) => ipcRenderer.invoke("oneOrg:setTools", input),
    suggestions: (input) => ipcRenderer.invoke("oneOrg:suggestions", input),
  },
  oneDiscussion: {
    state: (chatId: string) => ipcRenderer.invoke("oneDiscussion:state", chatId),
    post: (input) => ipcRenderer.invoke("oneDiscussion:post", input),
    stop: (chatId: string) => ipcRenderer.invoke("oneDiscussion:stop", chatId),
    setEnabled: (input) => ipcRenderer.invoke("oneDiscussion:setEnabled", input),
  },
  oneTaskforces: {
    list: () => ipcRenderer.invoke("oneTaskforces:list"),
    create: (input) => ipcRenderer.invoke("oneTaskforces:create", input),
    update: (input) => ipcRenderer.invoke("oneTaskforces:update", input),
    remove: (input) => ipcRenderer.invoke("oneTaskforces:remove", input),
    removePreview: (input) => ipcRenderer.invoke("oneTaskforces:removePreview", input),
  },
  seats: {
    forChat: (chatId: string) => ipcRenderer.invoke("seats:forChat", chatId),
    historyForChat: (chatId: string) => ipcRenderer.invoke("seats:historyForChat", chatId),
    assign: (input) => ipcRenderer.invoke("seats:assign", input),
  },
  computerHistory: {
    get: () => ipcRenderer.invoke("computerHistory:get"),
    setConsent: (enabled: boolean) => ipcRenderer.invoke("computerHistory:setConsent", enabled),
    clear: () => ipcRenderer.invoke("computerHistory:clear"),
    prepareDraft: (recommendationId: string, locale: "ko" | "en") =>
      ipcRenderer.invoke("computerHistory:prepareDraft", recommendationId, locale),
  },
  toolchains: {
    listAssets: () => ipcRenderer.invoke("toolchains:assets-list"),
    getAsset: (id: string) => ipcRenderer.invoke("toolchains:assets-get", id),
    createAsset: (input) => ipcRenderer.invoke("toolchains:assets-create", input),
    addVersion: (input) => ipcRenderer.invoke("toolchains:assets-add-version", input),
    publishVersion: (input) => ipcRenderer.invoke("toolchains:assets-publish", input),
    withdrawAsset: (id: string) => ipcRenderer.invoke("toolchains:assets-withdraw", id),
    runAsset: (input) => ipcRenderer.invoke("toolchains:assets-run", input),
    assetHistory: (id: string) => ipcRenderer.invoke("toolchains:assets-history", id),
    assetRuns: (id: string) => ipcRenderer.invoke("toolchains:assets-history", id),
    generateAsset: (input) => ipcRenderer.invoke("toolchains:assets-generate", input),
  },
  agentWorkspace: {
    getWorkspace: (agentId) => ipcRenderer.invoke("agentWorkspace:get", agentId),
    readAppearance: (agentId) => ipcRenderer.invoke("agentWorkspace:readAppearance", agentId),
    getAppearance: (agentId) => ipcRenderer.invoke("agentWorkspace:getAppearance", agentId),
    setAppearance: (input) => ipcRenderer.invoke("agentWorkspace:setAppearance", input),
    memoryCounts: (agentIds) => ipcRenderer.invoke("agentWorkspace:memoryCounts", agentIds),
    listFiles: (agentId, relativeDir) => ipcRenderer.invoke("agentWorkspace:listFiles", agentId, relativeDir),
    readFile: (agentId, relativePath) => ipcRenderer.invoke("agentWorkspace:readFile", agentId, relativePath),
    prepareFromMemory: (input) => ipcRenderer.invoke("agentWorkspace:prepareFromMemory", input),
    prepareFileChange: (input) => ipcRenderer.invoke("agentWorkspace:prepareFileChange", input),
    prepareRollback: (input) => ipcRenderer.invoke("agentWorkspace:prepareRollback", input),
    prepareFileOperation: (input) => ipcRenderer.invoke("agentWorkspace:prepareFileOperation", input),
    getRecoveryDiff: (agentId) => ipcRenderer.invoke("agentWorkspace:getRecoveryDiff", agentId),
    acknowledgeRecovery: (input) => ipcRenderer.invoke("agentWorkspace:acknowledgeRecovery", input),
    getDiff: (proposalId) => ipcRenderer.invoke("agentWorkspace:getDiff", proposalId),
    approveAndApply: (input) => ipcRenderer.invoke("agentWorkspace:approveAndApply", input),
    reject: (input) => ipcRenderer.invoke("agentWorkspace:reject", input),
    setAutoEvolution: (input) => ipcRenderer.invoke("agentWorkspace:setAutoEvolution", input),
    compare: (input) => ipcRenderer.invoke("agentWorkspace:compare", input),
    sync: (input) => ipcRenderer.invoke("agentWorkspace:sync", input),
  },
  agentFiles: {
    list: (agentId: string) => ipcRenderer.invoke("agentFiles:list", agentId),
    read: (agentId: string, absPath: string) =>
      ipcRenderer.invoke("agentFiles:read", agentId, absPath),
    write: (agentId: string, absPath: string, content: string) =>
      ipcRenderer.invoke("agentFiles:write", agentId, absPath, content),
    promptSource: (agentId: string) => ipcRenderer.invoke("agentFiles:promptSource", agentId),
  },
  webSources: {
    favicon: (host: string) => ipcRenderer.invoke("webSources:favicon", host),
  },
  runLedger: {
    events: (runId: string, limit?: number) => ipcRenderer.invoke("runLedger:events", runId, limit),
    chatTimeline: (chatId: string, input?: { maxRuns?: number; eventsPerRun?: number }) =>
      ipcRenderer.invoke("runLedger:chatTimeline", chatId, input),
    outputsAfter: (runId: string, afterSeq: number) => ipcRenderer.invoke("runLedger:outputsAfter", runId, afterSeq),
    settleRowsAfter: (runId: string, afterSeq: number) => ipcRenderer.invoke("runLedger:settleRowsAfter", runId, afterSeq),
    failures: (input?: { runId?: string; automationId?: string; chatId?: string; agentId?: string; limit?: number }) =>
      ipcRenderer.invoke("runLedger:failures", input),
  },
  agentEvolution: {
    list: (agentId: string, limit?: number) =>
      ipcRenderer.invoke("agentEvolution:list", agentId, limit),
    createProposal: (input) =>
      ipcRenderer.invoke("agentEvolution:createProposal", input),
    approveAndApply: (proposalId: string, note?: string) =>
      ipcRenderer.invoke("agentEvolution:approveAndApply", proposalId, note),
    reject: (proposalId: string, note?: string) =>
      ipcRenderer.invoke("agentEvolution:reject", proposalId, note),
    markMeasured: (proposalId: string, note?: string) =>
      ipcRenderer.invoke("agentEvolution:markMeasured", proposalId, note),
    rollback: (proposalId: string) =>
      ipcRenderer.invoke("agentEvolution:rollback", proposalId),
  },
  // 엔진 텍스트 자산(스킬·훅·어댑터 매니페스트) 직접 편집.
  runtimeFiles: {
    list: () => ipcRenderer.invoke("runtimeFiles:list"),
    read: (relPath: string) => ipcRenderer.invoke("runtimeFiles:read", relPath),
    write: (relPath: string, content: string) => ipcRenderer.invoke("runtimeFiles:write", relPath, content),
  },
  skills: {
    listCatalog: () => ipcRenderer.invoke("skills:listCatalog"),
    readCatalog: (slug: string) => ipcRenderer.invoke("skills:readCatalog", slug),
  },
  connectors: {
    routeView: () => ipcRenderer.invoke("connectors:routeView"),
  },
  mcpTools: {
    listCatalog: () => ipcRenderer.invoke("mcpTools:listCatalog"),
    brandMap: () => ipcRenderer.invoke("mcpTools:brandMap"),
    listInstalled: () => ipcRenderer.invoke("mcpTools:listInstalled"),
    install: (catalogId: string) => ipcRenderer.invoke("mcpTools:install", catalogId),
    installCustom: (def) => ipcRenderer.invoke("mcpTools:installCustom", def),
    remove: (id: string) => ipcRenderer.invoke("mcpTools:remove", id),
    setEnabled: (id: string, enabled: boolean) =>
      ipcRenderer.invoke("mcpTools:setEnabled", id, enabled),
    // Hub 플러그인 — 미리보기로 "무엇이 실행되는가"를 먼저 보여주고, 설치는 사람이
    // 그 화면에서 누른 승인(approveLocalExecution)이 있을 때만 로컬 실행을 켠다.
    previewHubPlugin: (manifestUrl: string) =>
      ipcRenderer.invoke("mcpTools:previewHubPlugin", manifestUrl),
    installHubPlugin: (input: { slug: string; manifestUrl: string; approveLocalExecution?: boolean }) =>
      ipcRenderer.invoke("mcpTools:installHubPlugin", input),
    pendingHubApprovals: () => ipcRenderer.invoke("mcpTools:pendingHubApprovals"),
    oauthStatus: (serverId: string) => ipcRenderer.invoke("mcpTools:oauthStatus", serverId),
    oauthStart: (serverId: string) => ipcRenderer.invoke("mcpTools:oauthStart", serverId),
    oauthPoll: (serverId: string, attemptId: string) => ipcRenderer.invoke("mcpTools:oauthPoll", serverId, attemptId),
    oauthCancel: (serverId: string, attemptId: string) => ipcRenderer.invoke("mcpTools:oauthCancel", serverId, attemptId),
    oauthConnect: (serverId: string) => ipcRenderer.invoke("mcpTools:oauthConnect", serverId),
    oauthDisconnect: (serverId: string) => ipcRenderer.invoke("mcpTools:oauthDisconnect", serverId),
    test: (id: string) => ipcRenderer.invoke("mcpTools:test", id),
    status: () => ipcRenderer.invoke("mcpTools:status"),
    recommendForBuild: (input) => ipcRenderer.invoke("mcpTools:recommendForBuild", input),
    // 실행 전 키 요청 시트 완료 신호 — outcome만 전달, 비밀 값은 env.set 경유(vault).
    supplyRunKeys: (runId: string, outcome: "provided" | "declined") =>
      ipcRenderer.invoke("mcp:supplyRunKeys", runId, outcome),
    useStoredRunKey: (runId: string, toolId: string, keyName: string, storedName: string) =>
      ipcRenderer.invoke("mcp:useStoredRunKey", runId, toolId, keyName, storedName),
  },
  openCrab: {
    readiness: () => ipcRenderer.invoke("openCrab:readiness"),
  },
  marketplace: {
    listBundles: () => ipcRenderer.invoke("marketplace:listBundles"),
    ...{ builderCatalogFresh: true as const, searchBuilderFresh: () => ipcRenderer.invoke("marketplace:builderSearchFresh"), listMineFresh: () => ipcRenderer.invoke("marketplace:builderListMineFresh") },
    search: (q: string) => ipcRenderer.invoke("marketplace:search", q),
    listFirms: () => ipcRenderer.invoke("marketplace:listFirms"),
    status: (force?: boolean) => ipcRenderer.invoke("marketplace:status", force === true),
    listMine: () => ipcRenderer.invoke("marketplace:listMine"),
    deleteMine: (slug: string) => ipcRenderer.invoke("marketplace:deleteMine", slug),
    bookmarks: () => ipcRenderer.invoke("marketplace:bookmarks"),
    // 허브 소개 페이지 임베드 — 렌더러는 "어디에 놓을지"만 정하고, 페이지 자체는 main이 띄운다.
    openProfileView: (input) => ipcRenderer.invoke("marketplace:openProfileView", input),
    setProfileViewBounds: (bounds) => ipcRenderer.invoke("marketplace:setProfileViewBounds", bounds),
    closeProfileView: () => ipcRenderer.invoke("marketplace:closeProfileView"),
    // 임베드 안에서 웹의 다른 화면으로 나가려 했다는 신호 — 데스크탑 허브로 되돌린다.
    onProfileViewExit: (handler) => {
      const wrapped = () => handler();
      ipcRenderer.on("marketplace:profileViewExit", wrapped);
      return () => ipcRenderer.removeListener("marketplace:profileViewExit", wrapped);
    },
    syncBookmarks: () => ipcRenderer.invoke("marketplace:bookmarksSync"),
    onBookmarksSnapshot: (handler) => {
      const wrapped = (_event: Electron.IpcRendererEvent, snapshot: Parameters<typeof handler>[0]) =>
        handler(snapshot);
      ipcRenderer.on("marketplace:bookmarksSnapshot", wrapped);
      return () => ipcRenderer.removeListener("marketplace:bookmarksSnapshot", wrapped);
    },
    bookmarkAdd: (listing) => ipcRenderer.invoke("marketplace:bookmarkAdd", listing),
    bookmarkRemove: (slug: string, entityKind?: string) =>
      ipcRenderer.invoke("marketplace:bookmarkRemove", slug, entityKind),
  },
  cloudAgents: {
    listRegisteredUploadOptions: () => ipcRenderer.invoke("cloudAgents:listRegisteredUploadOptions"),
    saveRegisteredPrivate: (input) => ipcRenderer.invoke("cloudAgents:saveRegisteredPrivate", input),
    publishRegisteredPublic: (input) => ipcRenderer.invoke("cloudAgents:publishRegisteredPublic", input),
    savePrivate: (input) => ipcRenderer.invoke("cloudAgents:savePrivate", input),
    saveBuiltPrivate: (input) => ipcRenderer.invoke("cloudAgents:saveBuiltPrivate", input),
    publishPublic: (input) => ipcRenderer.invoke("cloudAgents:publishPublic", input),
    publish: (input) => ipcRenderer.invoke("cloudAgents:publish", input),
    readPrices: (slug: string) => ipcRenderer.invoke("cloudAgents:readPrices", slug),
    setPrices: (input) => ipcRenderer.invoke("cloudAgents:setPrices", input),
    onProgress: (handler) => {
      const listener = (_event: unknown, payload: CloudAgentPublishProgressEvent) => handler(payload);
      ipcRenderer.on("cloudAgents:progress", listener);
      return () => ipcRenderer.removeListener("cloudAgents:progress", listener);
    },
  },
  firms: {
    list: () => ipcRenderer.invoke("firms:list"),
    get: (id: string) => ipcRenderer.invoke("firms:get", id),
    install: (slug: string) => ipcRenderer.invoke("firms:install", slug),
    uninstall: (id: string, options?: { removeMembers?: boolean; removeSource?: boolean }) =>
      ipcRenderer.invoke("firms:uninstall", id, options),
    getResolvedOrg: (id: string) => ipcRenderer.invoke("firms:getResolvedOrg", id),
    resolveOrg: (id: string) => ipcRenderer.invoke("firms:resolveOrg", id),
  },
  telegram: {
    listBindings: () => ipcRenderer.invoke("telegram:listBindings"),
    connectOne: (input) => ipcRenderer.invoke("telegram:connectOne", input),
    removeLegacy: (input) => ipcRenderer.invoke("telegram:removeLegacy", input),
    autoConnect: (input) => ipcRenderer.invoke("telegram:autoConnect", input),
    start: (input) => ipcRenderer.invoke("telegram:start", input),
    clone: (input) => ipcRenderer.invoke("telegram:clone", input),
    importTerminal: (id: string) => ipcRenderer.invoke("telegram:importTerminal", id),
    resume: (id: string) => ipcRenderer.invoke("telegram:resume", id),
    stop: (id: string) => ipcRenderer.invoke("telegram:stop", id),
    remove: (id: string, deleteBot?: boolean) => ipcRenderer.invoke("telegram:remove", id, deleteBot),
    resetConversation: (id: string) => ipcRenderer.invoke("telegram:resetConversation", id),
    sendTest: (id: string) => ipcRenderer.invoke("telegram:sendTest", id),
    openBot: (id: string) => ipcRenderer.invoke("telegram:openBot", id),
    configureBotSettings: (id: string) => ipcRenderer.invoke("telegram:configureBotSettings", id),
    pruneOrphans: () => ipcRenderer.invoke("telegram:pruneOrphans"),
  },
  // 도구 승인 결정 — live 요청은 이 호출이 대기 중인 실행을 풀고,
  // post-denial 은 다음 실행의 허용 범위에만 반영된다.
  resolveToolApproval: (id: string, decision: ToolApprovalDecision, actionId: string, note?: string) =>
    ipcRenderer.invoke("runtime:resolveToolApproval", id, decision, actionId, note),
  getToolApprovalResolution: (id: string) =>
    ipcRenderer.invoke("runtime:getToolApprovalResolution", id),
  listToolApprovals: () => ipcRenderer.invoke("runtime:listToolApprovals"),
  listSettledToolApprovals: (chatIds: string[]) => ipcRenderer.invoke("runtime:listSettledToolApprovals", chatIds),
  pluralHandoffAct: (input: unknown) => ipcRenderer.invoke("pluralHandoff:act", input),
  pluralConsentAsks: () => ipcRenderer.invoke("pluralConsent:asks"),
  pluralAllows: () => ipcRenderer.invoke("pluralConsent:allows"),
  pluralAllowOff: (from: string, to: string) => ipcRenderer.invoke("pluralConsent:allowOff", from, to),
  // 데몬 자동 시작(로그인 기동) — 기본 off. 값 변경 시 main 이 부팅 항목까지 정합시킨다.
  getDaemonAutostart: () => ipcRenderer.invoke("daemon:getAutostart"),
  setDaemonAutostart: (enabled: boolean) => ipcRenderer.invoke("daemon:setAutostart", enabled),
  // 능력 규칙(capability grants) — "항상 허용"의 영구 원장 + 대화 단위 "항상 승인" 이관처.
  listCapabilityGrants: (scope?: string) => ipcRenderer.invoke("capability:listGrants", scope),
  revokeCapabilityGrant: (id: number) => ipcRenderer.invoke("capability:revokeGrant", id),
  listAlwaysApprovedChats: () => ipcRenderer.invoke("capability:listAlwaysApprovedChats"),
  grantChatAlwaysApproval: (chatId: string) => ipcRenderer.invoke("capability:grantChatAlwaysApproval", chatId),
  revokeChatAlwaysApproval: (chatId: string) => ipcRenderer.invoke("capability:revokeChatAlwaysApproval", chatId),
  browser: {
    status: () => ipcRenderer.invoke("browser:status"),
    listSites: () => ipcRenderer.invoke("browser:listSites"),
    saveSite: (input) => ipcRenderer.invoke("browser:saveSite", input),
    deleteSite: (site: string) => ipcRenderer.invoke("browser:deleteSite", site),
    openLogin: (site: string) => ipcRenderer.invoke("browser:openLogin", site),
    probeSession: (site: string) => ipcRenderer.invoke("browser:probeSession", site),
    markSession: (site: string, status) => ipcRenderer.invoke("browser:markSession", site, status),
    scanCredentials: (profileId?: string | null) => ipcRenderer.invoke("browser:scanCredentials", profileId ?? null),
    importCredentials: (profileId: string, domains: string[]) =>
      ipcRenderer.invoke("browser:importCredentials", profileId, domains),
    credentialConsent: () => ipcRenderer.invoke("browser:credentialConsent"),
    revokeCredentialConsent: () => ipcRenderer.invoke("browser:revokeCredentialConsent"),
    refreshCredentials: () => ipcRenderer.invoke("browser:refreshCredentials"),
    listPermissions: () => ipcRenderer.invoke("browser:listPermissions"),
    revokePermission: (site: string, actionType: string) =>
      ipcRenderer.invoke("browser:revokePermission", site, actionType),
    resolveApproval: (requestId: string, decision, note?: string) =>
      ipcRenderer.invoke("browser:resolveApproval", requestId, decision, note),
    listPendingApprovals: () => ipcRenderer.invoke("browser:listPendingApprovals"),
    listLogs: (limit?: number) => ipcRenderer.invoke("browser:listLogs", limit),
    captureLiveFrame: (preferredUrl?: string, viewport?: "desktop" | "phone") =>
      ipcRenderer.invoke("browser:captureLiveFrame", preferredUrl, viewport),
    captureTaskFrame: (chatId: string, runId?: string) => ipcRenderer.invoke("browser:captureTaskFrame", chatId, runId),
    startLiveView: (preferredUrl: string, viewport?: "desktop" | "phone") =>
      ipcRenderer.invoke("browser:startLiveView", preferredUrl, viewport),
    stopLiveView: (sessionId: string) => ipcRenderer.invoke("browser:stopLiveView", sessionId),
    dispatchLiveInput: (input) => ipcRenderer.invoke("browser:dispatchLiveInput", input),
    onLiveFrame: (handler) => {
      const wrapped = (_event: Electron.IpcRendererEvent, frame: Parameters<typeof handler>[0]) => handler(frame);
      ipcRenderer.on("browser:liveFrame", wrapped);
      return () => ipcRenderer.removeListener("browser:liveFrame", wrapped);
    },
    focusLiveTarget: (targetId?: string) => ipcRenderer.invoke("browser:focusLiveTarget", targetId),
  },
  computerUse: {
    capturePreview: (sourceId?: string, options?: { mode?: "screen" | "window" }) =>
      ipcRenderer.invoke("computerUse:capturePreview", sourceId, options),
    revealPreview: () => ipcRenderer.invoke("computerUse:revealPreview"),
    instant: (text: string) => ipcRenderer.invoke("computerUse:instant", text),
  },
  projects: {
    list: () => ipcRenderer.invoke("projects:list"),
    createFromWorkspace: (input) => ipcRenderer.invoke("projects:createFromWorkspace", input),
    mentionFiles: (id: string) => ipcRenderer.invoke("projects:mentionFiles", id),
    get: (id: string) => ipcRenderer.invoke("projects:get", id),
    timeline: (id: string, limit?: number) => ipcRenderer.invoke("projects:timeline", id, limit),
    create: (input) => ipcRenderer.invoke("projects:create", input),
    update: (id: string, patch: Partial<Pick<Project, "name" | "systemPrompt" | "agentPool" | "sourceType" | "sourceRef">> & { folderGrant?: FsPathGrant | null }) =>
      ipcRenderer.invoke("projects:update", id, patch),
    remove: (id: string) => ipcRenderer.invoke("projects:remove", id),
    connectGithub: (repositoryUrl: string) => ipcRenderer.invoke("projects:connectGithub", repositoryUrl),
    listRentAllowed: (projectId: string) => ipcRenderer.invoke("projects:listRentAllowed", projectId),
    setRentAllowed: (input) => ipcRenderer.invoke("projects:setRentAllowed", input),
  },
  harness: {
    search: (query: string, kind?: "plugin" | "skill" | "connector" | "tool" | "operation" | "feature") => ipcRenderer.invoke("harness:search", query, kind),
    describe: (id: string) => ipcRenderer.invoke("harness:describe", id),
    call: (operation: string, args?: Record<string, unknown>) => ipcRenderer.invoke("harness:call", operation, args),
    uiList: (chatId: string) => ipcRenderer.invoke("harness:uiList", chatId),
    onUiChanged: (handler) => {
      const listener = (_event: Electron.IpcRendererEvent, payload: Parameters<typeof handler>[0]) => handler(payload);
      ipcRenderer.on("harness:uiChanged", listener);
      return () => ipcRenderer.removeListener("harness:uiChanged", listener);
    },
  },
  sdk: {
    settings: {
      getLanguage: () => ipcRenderer.invoke("harness:call", "settings.language.get", {}),
      setLanguage: (input) => ipcRenderer.invoke("harness:call", "settings.language.set", { ...input }),
      onLanguageChanged: (handler) => {
        const listener = (_event: Electron.IpcRendererEvent, payload: Parameters<typeof handler>[0]) => handler(payload);
        ipcRenderer.on("settings:languageChanged", listener);
        return () => ipcRenderer.removeListener("settings:languageChanged", listener);
      },
      ackLanguageApplied: (revision: number) => ipcRenderer.invoke("settings:languageApplied", revision),
    },
    agents: {
      uninstall: (input) => ipcRenderer.invoke("harness:call", "agent.uninstall", { ...input }),
    },
  },
  agentLeases: {
    quote: (slug: string) => ipcRenderer.invoke("agentLeases:quote", slug),
    purchase: (input) => ipcRenderer.invoke("agentLeases:purchase", input),
    list: () => ipcRenderer.invoke("agentLeases:list"),
  },
  ontology: {
    getProject: (projectId: string) => ipcRenderer.invoke("ontology:getProject", projectId),
    provision: (projectId: string) => ipcRenderer.invoke("ontology:provision", projectId),
    sync: (projectId: string) => ipcRenderer.invoke("ontology:sync", projectId),
    addSource: (projectId, absPath, scope, kind) =>
      ipcRenderer.invoke("ontology:addSource", projectId, absPath, scope, kind),
    openInbox: (projectId: string) => ipcRenderer.invoke("ontology:openInbox", projectId),
  },
  // the one Stop of a conversation and the read model of the sends that are not a transcript row yet.
  chat: {
    stop: (chatId: string) => ipcRenderer.invoke("chat:stop", chatId),
    ownerInputs: (chatId: string) => ipcRenderer.invoke("chat:ownerInputs", chatId),
    pendingPromises: (chatId: string) => ipcRenderer.invoke("chat:pendingPromises", chatId),
    receiptLive: (chatId: string) => ipcRenderer.invoke("chat:receiptLive", chatId),
    closedQuestions: (chatId: string) => ipcRenderer.invoke("chat:closedQuestions", chatId),
    closeQuestion: (input: { chatId: string; key: string; count?: number }) => ipcRenderer.invoke("chat:closeQuestion", input),
    reopenQuestion: (input: { chatId: string; key: string }) => ipcRenderer.invoke("chat:reopenQuestion", input),
    pruneQuestions: (input: { chatId: string; liveKeys: string[] }) => ipcRenderer.invoke("chat:pruneQuestions", input),
    importClosedQuestions: (legacy: Record<string, unknown>) => ipcRenderer.invoke("chat:importClosedQuestions", legacy),
  },
  chats: {
    messagesPage: (input) => ipcRenderer.invoke("chats:messagesPage", input),
    agentRoomWork: (input) => ipcRenderer.invoke("chats:agentRoomWork", input),
    listRecent: (limit?: number) => ipcRenderer.invoke("chats:listRecent", limit),
    /** One 홈 전용 목록 — Work 대화가 One 대화를 밀어내지 않게 DB 에서 거른다. */
    listRecentOne: (limit?: number) => ipcRenderer.invoke("chats:listRecentOne", limit),
    listArchived: () => ipcRenderer.invoke("chats:listArchived"),
    listByProject: (projectId: string) =>
      ipcRenderer.invoke("chats:listByProject", projectId),
    listByFirm: (firmId: string) => ipcRenderer.invoke("chats:listByFirm", firmId),
    get: (id: string) => ipcRenderer.invoke("chats:get", id),
    composing: (chatId: string | null) => ipcRenderer.invoke("chats:composing", chatId),
    create: (input) => ipcRenderer.invoke("chats:create", input),
    appendOneUserMessage: (id: string, text: string) =>
      ipcRenderer.invoke("chats:appendOneUserMessage", id, text),
    openOneMember: (input) => ipcRenderer.invoke("chats:openOneMember", input),
    rename: (id: string, title: string) => ipcRenderer.invoke("chats:rename", id, title),
    archive: (id: string) => ipcRenderer.invoke("chats:archive", id),
    unarchive: (id: string) => ipcRenderer.invoke("chats:unarchive", id),
    remove: (id: string) => ipcRenderer.invoke("chats:remove", id),
    setContinuousMode: (id: string, enabled: boolean) =>
      ipcRenderer.invoke("chats:setContinuousMode", id, enabled),
    setGoalMode: (id: string, enabled: boolean) =>
      ipcRenderer.invoke("chats:setGoalMode", id, enabled),
    getGoalContext: (id: string) => ipcRenderer.invoke("chats:getGoalContext", id),
    defineGoal: (id: string, objective: string, locale?: "ko" | "en") =>
      ipcRenderer.invoke("chats:defineGoal", id, objective, locale),
    reviseGoal: (id, input) => ipcRenderer.invoke("chats:reviseGoal", id, input),
    reauthorizeGoal: (id, input) => ipcRenderer.invoke("chats:reauthorizeGoal", id, input),
    pauseGoal: (id: string, goalId: string) => ipcRenderer.invoke("chats:pauseGoal", id, goalId),
    deleteGoal: (id: string, goalId: string) => ipcRenderer.invoke("chats:deleteGoal", id, goalId),
    resumeGoal: (id: string, expectedVersion: number, expectedGoalId: string, confirmation?: import("../shared/types").GoalResumeConfirmation) =>
      ipcRenderer.invoke("chats:resumeGoal", id, expectedVersion, expectedGoalId, confirmation),
    getGoalResumeReview: (id: string, expectedVersion: number, expectedGoalId: string) =>
      ipcRenderer.invoke("chats:getGoalResumeReview", id, expectedVersion, expectedGoalId),
    setSwarmMode: (id: string, enabled: boolean) =>
      ipcRenderer.invoke("chats:setSwarmMode", id, enabled),
    setRuntimeSelection: (id: string, selection: RuntimeSelection | null) =>
      ipcRenderer.invoke("chats:setRuntimeSelection", id, selection),
    requestGoalRuntimeSelection: (id, input) =>
      ipcRenderer.invoke("chats:requestGoalRuntimeSelection", id, input),
    getGoalRuntimeSelection: (id) => ipcRenderer.invoke("chats:getGoalRuntimeSelection", id),
    getContinuitySnapshot: (id) => ipcRenderer.invoke("chats:getContinuitySnapshot", id),
    recap: (id: string) => ipcRenderer.invoke("chats:recap", id),
    markViewed: (id: string) => ipcRenderer.invoke("chats:markViewed", id),
  },
  externalCliSessions: {
    list: (input) => ipcRenderer.invoke("externalCliSessions:list", input),
    importToProject: (input) => ipcRenderer.invoke("externalCliSessions:importToProject", input),
    discoverFolders: () => ipcRenderer.invoke("externalCliSessions:discoverFolders"),
    importFolders: (input) => ipcRenderer.invoke("externalCliSessions:importFolders", input),
  },
  tasks: {
    createProject: (input) => ipcRenderer.invoke("tasks:createProject", input),
    list: (input) => ipcRenderer.invoke("tasks:list", input),
    get: (id: string) => ipcRenderer.invoke("tasks:get", id),
    listProjections: (input) => ipcRenderer.invoke("tasks:listProjections", input),
    getProjection: (id: string, input) => ipcRenderer.invoke("tasks:getProjection", id, input),
    findForChat: (chatId: string) => ipcRenderer.invoke("tasks:findForChat", chatId),
    forChat: (chatId: string) => ipcRenderer.invoke("tasks:forChat", chatId),
    acceptResult: (input) => ipcRenderer.invoke("tasks:acceptResult", input),
    continueFromResult: (input) => ipcRenderer.invoke("tasks:continueFromResult", input),
    openInWork: (taskId: string) => ipcRenderer.invoke("tasks:openInWork", taskId),
  },
  oneSearch: {
    search: (input) => ipcRenderer.invoke("oneSearch:search", input),
    mutateArchive: (input) => ipcRenderer.invoke("oneSearch:mutateArchive", input),
  },
  oneAttachments: {
    prepare: (input) => ipcRenderer.invoke("oneAttachments:prepare", input),
    bindToTeam: (input) => ipcRenderer.invoke("oneAttachments:bindToTeam", input),
    forTeam: (proposalId) => ipcRenderer.invoke("oneAttachments:forTeam", proposalId),
    discard: (input) => ipcRenderer.invoke("oneAttachments:discard", input),
  },
  oneArtifacts: {
    listMessageVideos: (input) => ipcRenderer.invoke("oneArtifacts:listMessageVideos", input),
    revokeMessageVideo: (input) => ipcRenderer.invoke("oneArtifacts:revokeMessageVideo", input),
    issuePreview: (input) => ipcRenderer.invoke("oneArtifacts:issuePreview", input),
    revokePreview: (input) => ipcRenderer.invoke("oneArtifacts:revokePreview", input),
    listEarlier: (input) => ipcRenderer.invoke("oneArtifacts:listEarlier", input),
  },
  oneProfile: {
    get: () => ipcRenderer.invoke("oneProfile:get"),
    origin: () => ipcRenderer.invoke("oneProfile:origin"),
    update: (input) => ipcRenderer.invoke("oneProfile:update", input),
    setAvatarImage: (input) => ipcRenderer.invoke("oneProfile:setAvatarImage", input),
    addPrinciple: (input) => ipcRenderer.invoke("oneProfile:addPrinciple", input),
    updatePrinciple: (input) => ipcRenderer.invoke("oneProfile:updatePrinciple", input),
    setPrincipleEnabled: (input) => ipcRenderer.invoke("oneProfile:setPrincipleEnabled", input),
    deletePrinciple: (input) => ipcRenderer.invoke("oneProfile:deletePrinciple", input),
  },
  oneFeatureIntro: {
    getState: () => ipcRenderer.invoke("oneFeatureIntro:getState"),
    acknowledge: (input) => ipcRenderer.invoke("oneFeatureIntro:acknowledge", input),
    defer: (input) => ipcRenderer.invoke("oneFeatureIntro:defer", input),
  },
  oneFront: {
    getState: () => ipcRenderer.invoke("oneFront:getState"),
    setFront: (input) => ipcRenderer.invoke("oneFront:setFront", input),
    acknowledgeNotice: (input) => ipcRenderer.invoke("oneFront:acknowledgeNotice", input),
  },
  oneActivation: {
    getState: (input) => ipcRenderer.invoke("oneActivation:getState", input),
    resolveConcern: (input) => ipcRenderer.invoke("oneActivation:resolveConcern", input),
    resolveWork: (input) => ipcRenderer.invoke("oneActivation:resolveWork", input),
    skip: (input) => ipcRenderer.invoke("oneActivation:skip", input),
    resolveMobile: (input) => ipcRenderer.invoke("oneActivation:resolveMobile", input),
  },
  oneMemory: {
    inspector: {
      query: (input) => ipcRenderer.invoke("oneMemory:inspectQuery", input),
      detail: (input) => ipcRenderer.invoke("oneMemory:inspectDetail", input),
      edit: (input) => ipcRenderer.invoke("oneMemory:inspectEdit", input),
      forget: (input) => ipcRenderer.invoke("oneMemory:inspectForget", input),
      appSharing: (input) => ipcRenderer.invoke("oneMemory:inspectAppSharing", input),
      setAppSharing: (input) => ipcRenderer.invoke("oneMemory:setAppSharing", input),
    },
    getState: () => ipcRenderer.invoke("oneMemory:getState"),
    getMap: () => ipcRenderer.invoke("oneMemory:getMap"),
    listEntries: (input?: { limit?: number }) => ipcRenderer.invoke("oneMemory:listEntries", input),
    forgetEntry: (input: { memoryId: string }) => ipcRenderer.invoke("oneMemory:forgetEntry", input),
    propose: (input) => ipcRenderer.invoke("oneMemory:propose", input),
    save: (input) => ipcRenderer.invoke("oneMemory:save", input),
    editAndSave: (input) => ipcRenderer.invoke("oneMemory:editAndSave", input),
    useOnce: (input) => ipcRenderer.invoke("oneMemory:useOnce", input),
    reject: (input) => ipcRenderer.invoke("oneMemory:reject", input),
    deleteCandidate: (input) => ipcRenderer.invoke("oneMemory:deleteCandidate", input),
    updateAsset: (input) => ipcRenderer.invoke("oneMemory:updateAsset", input),
    setAssetEnabled: (input) => ipcRenderer.invoke("oneMemory:setAssetEnabled", input),
    deleteAsset: (input) => ipcRenderer.invoke("oneMemory:deleteAsset", input),
  },
  oneSuggestions: {
    getState: () => ipcRenderer.invoke("oneSuggestions:getState"),
    acceptForReview: (input) => ipcRenderer.invoke("oneSuggestions:acceptForReview", input),
    getReviewHandoff: (input) => ipcRenderer.invoke("oneSuggestions:getReviewHandoff", input),
    getReviewSeed: (input) => ipcRenderer.invoke("oneSuggestions:getReviewSeed", input),
    snooze: (input) => ipcRenderer.invoke("oneSuggestions:snooze", input),
    dismiss: (input) => ipcRenderer.invoke("oneSuggestions:dismiss", input),
    neverAsk: (input) => ipcRenderer.invoke("oneSuggestions:neverAsk", input),
  },
  oneHubDerivative: {
    getDraft: (input) => ipcRenderer.invoke("oneHubDerivative:getDraft", input),
  },
  oneAutoRecovery: {
    judge: (input) => ipcRenderer.invoke("oneAutoRecovery:judge", input),
    verify: (input) => ipcRenderer.invoke("oneAutoRecovery:verify", input),
  },
  oneValueClosure: {
    getState: () => ipcRenderer.invoke("oneValueClosure:getState"),
    latestForTask: (taskId) => ipcRenderer.invoke("oneValueClosure:latestForTask", taskId),
    setReflection: (input) => ipcRenderer.invoke("oneValueClosure:setReflection", input),
  },
  oneWeeklyReflection: {
    get: () => ipcRenderer.invoke("oneWeeklyReflection:get"),
    resolve: (input) => ipcRenderer.invoke("oneWeeklyReflection:resolve", input),
  },
  oneExperienceReuse: {
    getState: () => ipcRenderer.invoke("oneExperienceReuse:getState"),
    latestForTask: (taskId) => ipcRenderer.invoke("oneExperienceReuse:latestForTask", taskId),
  },
  oneImprovementProof: {
    getState: () => ipcRenderer.invoke("oneImprovementProof:getState"),
    list: (input) => ipcRenderer.invoke("oneImprovementProof:list", input),
    latestForTask: (taskId) => ipcRenderer.invoke("oneImprovementProof:latestForTask", taskId),
  },
  oneBriefing: {
    get: () => ipcRenderer.invoke("oneBriefing:get"),
    openTask: (input) => ipcRenderer.invoke("oneBriefing:openTask", input),
    prepareAction: (input) => ipcRenderer.invoke("oneBriefing:prepareAction", input),
    getAction: (input) => ipcRenderer.invoke("oneBriefing:getAction", input),
    startAction: (input) => ipcRenderer.invoke("oneBriefing:startAction", input),
    setPreferences: (input) => ipcRenderer.invoke("oneBriefing:setPreferences", input),
    feedback: (input) => ipcRenderer.invoke("oneBriefing:feedback", input),
  },
  oneRequestIntent: {
    resolve: (prompt, runtimeSelection) => ipcRenderer.invoke("oneRequestIntent:resolve", prompt, runtimeSelection),
  },
  oneSupervisor: {
    snapshot: () => ipcRenderer.invoke("oneSupervisor:snapshot"),
    budgets: (input) => ipcRenderer.invoke("oneSupervisor:budgets", input),
    budgetConfigure: (input) => ipcRenderer.invoke("oneSupervisor:budgetConfigure", input),
    send: (input) => ipcRenderer.invoke("oneSupervisor:send", input),
    startWork: (input) => ipcRenderer.invoke("oneSupervisor:startWork", input),
    control: (input) => ipcRenderer.invoke("oneSupervisor:control", input),
    stopReply: (input) => ipcRenderer.invoke("oneSupervisor:stopReply", input),
    appearance: (input) => ipcRenderer.invoke("oneSupervisor:appearance", input),
    journal: (input) => ipcRenderer.invoke("oneSupervisor:journal", input),
    receipt: (input) => ipcRenderer.invoke("oneSupervisor:receipt", input),
    stopTask: (input) => ipcRenderer.invoke("oneSupervisor:stopTask", input),
    checkin: (input) => ipcRenderer.invoke("oneSupervisor:checkin", input),
    supervisedRooms: (input) => ipcRenderer.invoke("oneSupervisor:supervisedRooms", input),
    releaseRoom: (input) => ipcRenderer.invoke("oneSupervisor:releaseRoom", input),
  },
  oneContext: {
    snapshot: (input) => ipcRenderer.invoke("oneContext:snapshot", input),
    targets: (input) => ipcRenderer.invoke("oneContext:targets", input),
    grant: (input) => ipcRenderer.invoke("oneContext:grant", input),
    revoke: (input) => ipcRenderer.invoke("oneContext:revoke", input),
    capture: (input) => ipcRenderer.invoke("oneContext:capture", input),
    openPermissions: (input) => ipcRenderer.invoke("oneContext:openPermissions", input),
  },
  archive: {
    state: () => ipcRenderer.invoke("archive:state"),
    setAuto: (enabled) => ipcRenderer.invoke("archive:setAuto", enabled),
    restore: (agentId) => ipcRenderer.invoke("archive:restore", agentId),
  },
  reach: {
    getExplore: () => ipcRenderer.invoke("reach:getExplore"),
    setExplore: (enabled, consent) => ipcRenderer.invoke("reach:setExplore", enabled, consent),
    status: () => ipcRenderer.invoke("reach:status"),
  },
  oneCapabilities: {
    list: (input) => ipcRenderer.invoke("oneCapabilities:list", input),
    detail: (input) => ipcRenderer.invoke("oneCapabilities:detail", input),
    setEnabled: (input) => ipcRenderer.invoke("oneCapabilities:setEnabled", input),
    setSourceEnabled: (input) => ipcRenderer.invoke("oneCapabilities:setSourceEnabled", input),
    setRole: (input) => ipcRenderer.invoke("oneCapabilities:setRole", input),
  },
  onePersonalData: {
    gmailSourceSettings: input => ipcRenderer.invoke('onePersonalData:gmailSourceSettings', input),
    gmailConfigureSource: input => ipcRenderer.invoke('onePersonalData:gmailConfigureSource', input),
    gmailTestSource: input => ipcRenderer.invoke('onePersonalData:gmailTestSource', input),
    gmailRevokeSource: input => ipcRenderer.invoke('onePersonalData:gmailRevokeSource', input),
    gmailCatalog: () => ipcRenderer.invoke('onePersonalData:gmailCatalog'),
    gmailPropose: (input) => ipcRenderer.invoke('onePersonalData:gmailPropose', input),
    gmailApprove: (input) => ipcRenderer.invoke('onePersonalData:gmailApprove', input),
    gmailRegister: (input) => ipcRenderer.invoke('onePersonalData:gmailRegister', input),
    gmailPause: (input) => ipcRenderer.invoke('onePersonalData:gmailPause', input),
    gmailRevoke: (input) => ipcRenderer.invoke('onePersonalData:gmailRevoke', input),
    gmailResume: (input) => ipcRenderer.invoke('onePersonalData:gmailResume', input),
    gmailIntake: (input) => ipcRenderer.invoke('onePersonalData:gmailIntake', input),
    historyWorkStatus: (input) => ipcRenderer.invoke('onePersonalData:historyWorkStatus',input),
    historyWorkRegister: (input) => ipcRenderer.invoke('onePersonalData:historyWorkRegister',input),
    historyWorkOracle: (input) => ipcRenderer.invoke('onePersonalData:historyWorkOracle',input),
    historyWorkStartApply: (input) => ipcRenderer.invoke('onePersonalData:historyWorkStartApply',input),
    historyWorkReceipt: (input) => ipcRenderer.invoke('onePersonalData:historyWorkReceipt',input),
    historyWorkRevoke: (input) => ipcRenderer.invoke('onePersonalData:historyWorkRevoke',input),
    historySnapshot: (input) => ipcRenderer.invoke('onePersonalData:historySnapshot', input),
    historyObserve: (input) => ipcRenderer.invoke('onePersonalData:historyObserve', input),
    historyDraft: (input) => ipcRenderer.invoke('onePersonalData:historyDraft', input),
    historyCollectDraft: (input) => ipcRenderer.invoke('onePersonalData:historyCollectDraft', input),
    historyEvaluate: (input) => ipcRenderer.invoke('onePersonalData:historyEvaluate', input),
    historyAccept: (input) => ipcRenderer.invoke('onePersonalData:historyAccept', input),
    historyRun: (input) => ipcRenderer.invoke('onePersonalData:historyRun', input),
    historyProposeFeedback: (input) => ipcRenderer.invoke('onePersonalData:historyProposeFeedback', input),
    historyAcceptFeedback: (input) => ipcRenderer.invoke('onePersonalData:historyAcceptFeedback', input),
    historyReconcileFeedback: (input) => ipcRenderer.invoke('onePersonalData:historyReconcileFeedback', input),
    historyControl: (input) => ipcRenderer.invoke('onePersonalData:historyControl', input),
    historyRestore: (input) => ipcRenderer.invoke('onePersonalData:historyRestore', input),
    bootstrap: (input) => ipcRenderer.invoke('onePersonalData:bootstrap', input),
    listTargets: () => ipcRenderer.invoke('onePersonalData:listTargets'),
    createTarget: (input) => ipcRenderer.invoke('onePersonalData:createTarget', input),
    selectTarget: (input) => ipcRenderer.invoke('onePersonalData:selectTarget', input),
    connectorCatalog: (input) => ipcRenderer.invoke('onePersonalData:connectorCatalog', input),
    registerSource: (input) => ipcRenderer.invoke('onePersonalData:registerSource', input),
    openSpaceLink: (input) => ipcRenderer.invoke('onePersonalData:openSpaceLink', input),
    snapshot: (input) => ipcRenderer.invoke('onePersonalData:snapshot', input),
    create: (input) => ipcRenderer.invoke('onePersonalData:create', input),
    edit: (input) => ipcRenderer.invoke('onePersonalData:edit', input),
    collect: (input) => ipcRenderer.invoke('onePersonalData:collect', input),
    sourceControl: (input) => ipcRenderer.invoke('onePersonalData:sourceControl', input),
    accept: (input) => ipcRenderer.invoke('onePersonalData:accept', input),
    cancelProposal: (input) => ipcRenderer.invoke('onePersonalData:cancelProposal', input),
    rebaseProposal: (input) => ipcRenderer.invoke('onePersonalData:rebaseProposal', input),
    cancelInference: (input) => ipcRenderer.invoke('onePersonalData:cancelInference', input),
    followUp: (input) => ipcRenderer.invoke('onePersonalData:followUp', input),
  },
  oneVault: {
    openRunKeyRequest:input=>ipcRenderer.invoke('oneVault:openRunKeyRequest',input),
    runKeyStatus:input=>ipcRenderer.invoke('oneVault:runKeyStatus',input),
    recoverableOperations:()=>ipcRenderer.invoke('oneVault:recoverableOperations'),
    openStoredOperation:input=>ipcRenderer.invoke('oneVault:openStoredOperation',input),
    reviewHostTrust:input=>ipcRenderer.invoke('oneVault:reviewHostTrust',input),
  },
  oneProvider: {
    bootstrap:input=>ipcRenderer.invoke('oneProvider:bootstrap',input),
    prepare:input=>ipcRenderer.invoke('oneProvider:prepare',input),
    execute:input=>ipcRenderer.invoke('oneProvider:execute',input),
    status:input=>ipcRenderer.invoke('oneProvider:status',input),
    openAudio:input=>ipcRenderer.invoke('oneProvider:openAudio',input),
  },
  oneWindow: {
    getState: () => ipcRenderer.invoke("oneWindow:getState"),
    setAlwaysOnTop: (input: { value: boolean }) => ipcRenderer.invoke("oneWindow:setAlwaysOnTop", input),
    showMain: (input?: { route?: string }) => ipcRenderer.invoke("oneWindow:showMain", input),
    open: (input?: { taskId?: string }) => ipcRenderer.invoke("oneWindow:open", input),
    hide: () => ipcRenderer.invoke("oneWindow:hide"),
  },
  oneHarness: {
    getResult: (input) => ipcRenderer.invoke("oneHarness:getResult", input),
    action: (input) => ipcRenderer.invoke("oneHarness:action", input),
    readiness: (input) => ipcRenderer.invoke("oneHarness:readiness", input),
  },
  oneTeamPreflight: {
    prepare: (input) => ipcRenderer.invoke("oneTeamPreflight:prepare", input),
    getForChat: (chatId) => ipcRenderer.invoke("oneTeamPreflight:getForChat", chatId),
    autoResolve: (input) => ipcRenderer.invoke("oneTeamPreflight:autoResolve", input),
    resolve: (input) => ipcRenderer.invoke("oneTeamPreflight:resolve", input),
    acknowledge: (input) => ipcRenderer.invoke("oneTeamPreflight:acknowledge", input),
    failStart: (ref) => ipcRenderer.invoke("oneTeamPreflight:failStart", ref),
  },
  system: {
    concurrencyInfo: () => ipcRenderer.invoke("system:concurrencyInfo"),
    setConcurrency: (value: number) => ipcRenderer.invoke("system:setConcurrency", value),
  },
  agi: {
    bugReportPreview: (input) => ipcRenderer.invoke("agi:bugReportPreview", input),
    bugReportSend: (input) => ipcRenderer.invoke("agi:bugReportSend", input),
    bugReportList: () => ipcRenderer.invoke("agi:bugReportList"),
  },
  goalPanel: {
    view: (chatId) => ipcRenderer.invoke("goalPanel:view", chatId),
    edit: (request) => ipcRenderer.invoke("goalPanel:edit", request),
    shape: (chatId, expectedGoalId) => ipcRenderer.invoke("goalPanel:shape", chatId, expectedGoalId),
  },
  automations: {
    list: () => ipcRenderer.invoke("automations:list"),
    get: (id: string) => ipcRenderer.invoke("automations:get", id),
    listStrategyProposals: (id: string, limit?: number) => ipcRenderer.invoke("automations:listStrategyProposals", id, limit),
    reviewStrategyProposal: (input: {
      automationId: string;
      proposalId: string;
      decision: "apply" | "reject";
      goalAmendment?: {
        text: string;
        objective: string;
        acceptanceCriteria: Array<{ id: string; text: string }>;
        expectedGoalRevision: number;
        expectedRunVersion: number;
      };
    }) =>
      ipcRenderer.invoke("automations:reviewStrategyProposal", input),
    create: (input: AutomationCreateInput) =>
      ipcRenderer.invoke("automations:create", input),
    toggle: (id: string, enabled: boolean) =>
      ipcRenderer.invoke("automations:toggle", id, enabled),
    remove: (id: string) => ipcRenderer.invoke("automations:remove", id),
    update: (id: string, patch: AutomationUpdatePatch) =>
      ipcRenderer.invoke("automations:update", id, patch),
    updateGraph: (id: string, graph: WorkflowGraph | null) =>
      ipcRenderer.invoke("automations:updateGraph", id, graph),
    /*
     * ★그래프를 Hub에 올리고 받는 길. 메인 프로세스에는 처음부터 있었는데 preload에
     * 실리지 않아 **앱에서는 손이 닿지 않았다** — 만든 기능에 문이 없던 자리다.
     */
    computerUsePermissions: () =>
      ipcRenderer.invoke("system:computerUsePermissions") as Promise<{ ok: boolean; missing: string[] }>,
    openAccessibilitySettings: () => ipcRenderer.invoke("system:openAccessibilitySettings") as Promise<void>,
    publishGraph: (id: string, opts?: { version?: string }) =>
      ipcRenderer.invoke("automations:publishGraph", id, opts) as Promise<
        { ok: true; slug: string; version: string; url?: string } | { ok: false; reason: string }
      >,
    installGraphFromHub: (slug: string, opts?: { name?: string }) =>
      ipcRenderer.invoke("automations:installGraphFromHub", slug, opts) as Promise<
        { ok: true; id: string; name: string } | { ok: false; reason: string }
      >,
    listGraphVersions: (id: string) =>
      ipcRenderer.invoke("automations:listGraphVersions", id) as Promise<
        Array<{ id: string; savedAt: string; note?: string; nodeCount: number }>
      >,
    restoreGraphVersion: (id: string, versionId: string) =>
      ipcRenderer.invoke("automations:restoreGraphVersion", id, versionId) as Promise<
        | { ok: true; automationId: string; versionId: string; automation: Automation }
        | { ok: false; reason: string }
      >,
    runNow: (id: string, opts?: { dryRun?: boolean; fresh?: boolean; input?: Record<string, unknown> }) =>
      ipcRenderer.invoke("automations:runNow", id, opts) as Promise<import("../shared/types").AutomationRunNowResult>,
    inputRequirement: (id: string) => ipcRenderer.invoke("automations:inputRequirement", id),
    connectionReport: (id: string) => ipcRenderer.invoke("automations:connectionReport", id),
    swapProvider: (id: string, input: { capability: string; fromProvider: string | null; toProvider: string }) =>
      ipcRenderer.invoke("automations:swapProvider", id, input),
    swapAgent: (
      id: string,
      input: { nodeId: string; ref: string; targetType: "agent" | "firm" | "hub"; targetVersion?: string | null; label?: string },
    ) => ipcRenderer.invoke("automations:swapAgent", id, input),
    interviewGraph: (state: unknown, context?: { requestId: string }) => ipcRenderer.invoke("automations:interviewGraph", state, context),
    cancelGraphAuthoring: (requestId: string) => ipcRenderer.invoke("automations:cancelGraphAuthoring", requestId),
    createFromBlueprint: (payload: unknown) => ipcRenderer.invoke("automations:createFromBlueprint", payload),
    /** 그래프를 고친 뒤 이전 실패를 잊고 처음부터 — 그래프가 실제로 바뀐 경우에만 응한다. */
    forgetFailedRun: (id: string) => ipcRenderer.invoke("automations:forgetFailedRun", id),
    /**
     * 저장 전에 한 번 돌려 보고, 막히면 **이어갈 길**을 함께 받는다.
     * 저장하지 않는다 — 무엇을 할지는 사람이 고른다.
     */
    checkBlueprintBeforeSave: (payload: unknown) =>
      ipcRenderer.invoke("automations:checkBlueprintBeforeSave", payload),
    /** 짓는 중 복구 칩을 실제로 실행한다. */
    applyBuildRecovery: (payload: unknown) =>
      ipcRenderer.invoke("automations:applyBuildRecovery", payload),
    stopRun: (id: string) => ipcRenderer.invoke("automations:stopRun", id),
    requestGraphPatch: (id: string, request: string) =>
      ipcRenderer.invoke("automations:requestGraphPatch", id, request),
    proposeGraphPatch: (id: string, patch: { ops: unknown[]; rationale?: string }) =>
      ipcRenderer.invoke("automations:proposeGraphPatch", id, patch),
    applyGraphPatch: (id: string, proposal: { proposalId: string; approved?: boolean }) =>
      ipcRenderer.invoke("automations:applyGraphPatch", id, proposal),
    readGraphPatchReceipt: (id: string, proposalId: string) => ipcRenderer.invoke("automations:readGraphPatchReceipt",id,proposalId),
    proposeChecklistFromExample: (id: string, example: string) =>
      ipcRenderer.invoke("automations:proposeChecklistFromExample", id, example),
    recordEvalCorrection: (id: string, nodeId: string, correctedVerdict: "pass" | "fail", note?: string) =>
      ipcRenderer.invoke("automations:recordEvalCorrection", id, nodeId, correctedVerdict, note),
    decideNodeApproval: (id: string, nodeId: string, decision: "approved" | "rejected" | "always") =>
      ipcRenderer.invoke("automations:decideNodeApproval", id, nodeId, decision),
    listRuns: (id: string, limit?: number) => ipcRenderer.invoke("automations:listRuns", id, limit),
    runCounts: (id: string, since?: string | null, until?: string | null) => ipcRenderer.invoke("automations:runCounts", id, since, until),
    runCaptures: (ranAtIso: string, limit?: number) =>
      ipcRenderer.invoke("automations:runCaptures", ranAtIso, limit) as Promise<
        { name: string; at: string; dataUrl: string }[]
      >,
    acknowledgeRun: (id: string, runId: string) =>
      ipcRenderer.invoke("automations:acknowledgeRun", id, runId) as Promise<boolean>,
    // 실행 id 없이 지금까지의 확인 요구를 전부 닫는다 — 어떤 카드든 끝낼 수 있는 행동.
    acknowledgeAttention: (id: string) =>
      ipcRenderer.invoke("automations:acknowledgeAttention", id) as Promise<number>,
    listTriggerAttention: (automationId: string) =>
      ipcRenderer.invoke("automations:listTriggerAttention", automationId),
    reconcileTriggerEvent: (input: AutomationTriggerEventReconcileInput) =>
      ipcRenderer.invoke("automations:reconcileTriggerEvent", input),
    terminalCloseCandidate: (automationId: string) =>
      ipcRenderer.invoke("automations:terminalCloseCandidate", automationId) as Promise<AutomationGraphTerminalCloseCandidate | null>,
    terminalClose: (input: AutomationGraphTerminalCloseInput) =>
      ipcRenderer.invoke("automations:terminalClose", input) as Promise<AutomationGraphTerminalCloseReceipt>,
    getGraphReconciliation: (automationId: string) =>
      ipcRenderer.invoke("automations:getGraphReconciliation", automationId),
    reconcileGraph: (input: AutomationGraphReconcileInput) =>
      ipcRenderer.invoke("automations:reconcileGraph", input),
    liveRunChannel: (automationId: string) => `automations:liveRun:${automationId}`,
    latestRun: (automationId: string) => ipcRenderer.invoke("automations:latestRun", automationId),
    chatActivity: (scope: { chatId?: string | null; projectId?: string | null; includeProject?: boolean }) =>
      ipcRenderer.invoke("automations:chatActivity", scope),
    keptRequests: () => ipcRenderer.invoke("automations:keptRequests"),
    cancelKeptRequest: (id: string) => ipcRenderer.invoke("automations:cancelKeptRequest", id),
    runDigest: (runId: string) => ipcRenderer.invoke("automations:runDigest", runId),
    runPage: (automationId: string, options?: { before?: string | null; limit?: number }) =>
      ipcRenderer.invoke("automations:runPage", automationId, options),
    siteIcon: (host: string) => ipcRenderer.invoke("automations:siteIcon", host),
    getSession: (automationId: string) => ipcRenderer.invoke("automations:getSession", automationId),
    planFix: (automationId: string) => ipcRenderer.invoke("automations:planFix", automationId),
    applyFix: (automationId: string, actionId: string) =>
      ipcRenderer.invoke("automations:applyFix", automationId, actionId),
  },
  launchd: {
    status: () => ipcRenderer.invoke("launchd:status"),
    enable: () => ipcRenderer.invoke("launchd:enable"),
    disable: () => ipcRenderer.invoke("launchd:disable"),
  },
  schedule: {
    validateCron: (expr: string) => ipcRenderer.invoke("schedule:validateCron", expr),
    describe: (spec: ScheduleSpec, locale?: "ko" | "en") =>
      ipcRenderer.invoke("schedule:describe", spec, locale),
    nextRun: (spec: ScheduleSpec) => ipcRenderer.invoke("schedule:nextRun", spec),
    defaultTz: () => ipcRenderer.invoke("schedule:defaultTz"),
  },
  surfaces: {
    listSurfaces: (chatId) => ipcRenderer.invoke("surfaces:list", chatId),
    getSurface: (id) => ipcRenderer.invoke("surfaces:get", id),
    listJobs: (surfaceId) => ipcRenderer.invoke("surfaces:listJobs", surfaceId),
    getJobSummary: (surfaceId) => ipcRenderer.invoke("surfaces:getJobSummary", surfaceId),
    updateJob: (input) => ipcRenderer.invoke("surfaces:updateJob", input),
    updateState: (input) => ipcRenderer.invoke("surfaces:updateState", input),
    listEvents: (surfaceId) => ipcRenderer.invoke("surfaces:listEvents", surfaceId),
    approve: (input) => ipcRenderer.invoke("surfaces:approve", input),
    hasApproval: (input) => ipcRenderer.invoke("surfaces:hasApproval", input),
    listApprovals: (surfaceId) => ipcRenderer.invoke("surfaces:listApprovals", surfaceId),
    revokeApproval: (id) => ipcRenderer.invoke("surfaces:revokeApproval", id),
  },
  surfaceAssets: {
    materialize: (input) => ipcRenderer.invoke("surfaceAssets:materialize", input),
    archive: (input) => ipcRenderer.invoke("surfaceAssets:archive", input),
    restore: (input) => ipcRenderer.invoke("surfaceAssets:restore", input),
    listPacks: (chatId) => ipcRenderer.invoke("surfaceAssets:listPacks", chatId),
    getPack: (id) => ipcRenderer.invoke("surfaceAssets:getPack", id),
    getPackBySurface: (chatId, surfaceId) =>
      ipcRenderer.invoke("surfaceAssets:getPackBySurface", chatId, surfaceId),
    listOperations: (packId) => ipcRenderer.invoke("surfaceAssets:listOperations", packId),
  },
  appFactory: {
    scaffold: (input) => ipcRenderer.invoke("appFactory:scaffold", input),
    syncCloudManifest: (input) => ipcRenderer.invoke("appFactory:syncCloudManifest", input),
    runAutopilot: (input) => ipcRenderer.invoke("appFactory:runAutopilot", input),
    installMcpPlan: (input) => ipcRenderer.invoke("appFactory:installMcpPlan", input),
    runProviderTasks: (input) => ipcRenderer.invoke("appFactory:runProviderTasks", input),
    materializeAssets: (input) => ipcRenderer.invoke("appFactory:materializeAssets", input),
    activateLocalCommerceStack: (input) => ipcRenderer.invoke("appFactory:activateLocalCommerceStack", input),
    openProviderBrowser: (input) => ipcRenderer.invoke("appFactory:openProviderBrowser", input),
    captureProviderBrowserSessions: (input) => ipcRenderer.invoke("appFactory:captureProviderBrowserSessions", input),
    launchProviderBrowserSession: (input) => ipcRenderer.invoke("appFactory:launchProviderBrowserSession", input),
    syncProviderBrowserResults: (input) => ipcRenderer.invoke("appFactory:syncProviderBrowserResults", input),
    resolveProviderCredentials: (input) => ipcRenderer.invoke("appFactory:resolveProviderCredentials", input),
    approveProviderPayment: (input) => ipcRenderer.invoke("appFactory:approveProviderPayment", input),
    runSmoke: (input) => ipcRenderer.invoke("appFactory:runSmoke", input),
    preparePreview: (input) => ipcRenderer.invoke("appFactory:preparePreview", input),
    startLivePreview: (input) => ipcRenderer.invoke("appFactory:startLivePreview", input),
    releaseLivePreview: (input) => ipcRenderer.invoke("appFactory:releaseLivePreview", input),
    stopLivePreview: (input) => ipcRenderer.invoke("appFactory:stopLivePreview", input),
    openLaunchTarget: (input) => ipcRenderer.invoke("appFactory:openLaunchTarget", input),
    publishAsTool: (input) => ipcRenderer.invoke("appFactory:publishAsTool", input),
    archive: (input) => ipcRenderer.invoke("appFactory:archive", input),
    restore: (input) => ipcRenderer.invoke("appFactory:restore", input),
    listApps: (chatId) => ipcRenderer.invoke("appFactory:listApps", chatId),
    getApp: (id) => ipcRenderer.invoke("appFactory:getApp", id),
    getAppBySurface: (chatId, surfaceId) =>
      ipcRenderer.invoke("appFactory:getAppBySurface", chatId, surfaceId),
    listOperations: (appId) => ipcRenderer.invoke("appFactory:listOperations", appId),
  },
  workLiveView: {
    importBrowserCookies: () => ipcRenderer.invoke("workLiveView:importBrowserCookies"),
    listTabs: (input) => ipcRenderer.invoke("workLiveView:listTabs", input),
    createTab: (input) => ipcRenderer.invoke("workLiveView:createTab", input),
    open: (input) => ipcRenderer.invoke("workLiveView:open", input),
    setBounds: (input) => ipcRenderer.invoke("workLiveView:setBounds", input),
    reload: (viewId, taskScopeId) => ipcRenderer.invoke("workLiveView:reload", viewId, taskScopeId),
    navigate: (input) => ipcRenderer.invoke("workLiveView:navigate", input),
    goBack: (viewId, taskScopeId) => ipcRenderer.invoke("workLiveView:goBack", viewId, taskScopeId),
    goForward: (viewId, taskScopeId) => ipcRenderer.invoke("workLiveView:goForward", viewId, taskScopeId),
    close: (viewId, taskScopeId) => ipcRenderer.invoke("workLiveView:close", viewId, taskScopeId),
    releaseLease: (input) => ipcRenderer.invoke("workLiveView:releaseLease", input),
    capture: (viewId, taskScopeId) => ipcRenderer.invoke("workLiveView:capture", viewId, taskScopeId),
    dispatchInput: (input) => ipcRenderer.invoke("workLiveView:dispatchInput", input),
    onStatus: (handler) => {
      const wrapped = (_event: Electron.IpcRendererEvent, status: Parameters<typeof handler>[0]) => handler(status);
      ipcRenderer.on("workLiveView:status", wrapped);
      return () => ipcRenderer.removeListener("workLiveView:status", wrapped);
    },
  },
  metaAgent: {
    createCommerceTeam: (input) => ipcRenderer.invoke("metaAgent:createCommerceTeam", input),
  },
  toolFactory: {
    scaffold: (input) => ipcRenderer.invoke("toolFactory:scaffold", input),
    runSmoke: (input) => ipcRenderer.invoke("toolFactory:runSmoke", input),
    installMcp: (input) => ipcRenderer.invoke("toolFactory:installMcp", input),
    archive: (input) => ipcRenderer.invoke("toolFactory:archive", input),
    restore: (input) => ipcRenderer.invoke("toolFactory:restore", input),
    listTools: (chatId) => ipcRenderer.invoke("toolFactory:listTools", chatId),
    getTool: (id) => ipcRenderer.invoke("toolFactory:getTool", id),
    getToolBySurface: (chatId, surfaceId, requestedToolId) =>
      ipcRenderer.invoke("toolFactory:getToolBySurface", chatId, surfaceId, requestedToolId),
    listOperations: (toolRecordId) =>
      ipcRenderer.invoke("toolFactory:listOperations", toolRecordId),
  },
  pluginBuilder: {
    start: (input) => ipcRenderer.invoke("pluginBuilder:start", input),
    draft: (input) => ipcRenderer.invoke("pluginBuilder:draft", input),
    verify: (input) => ipcRenderer.invoke("pluginBuilder:verify", input),
    install: (input) => ipcRenderer.invoke("pluginBuilder:install", input),
    prove: (input) => ipcRenderer.invoke("pluginBuilder:prove", input),
    discard: (input) => ipcRenderer.invoke("pluginBuilder:discard", input),
    listDrafts: (chatId) => ipcRenderer.invoke("pluginBuilder:listDrafts", chatId),
    onProgress: (listener: (event: PluginBuilderProgressEvent) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, event: PluginBuilderProgressEvent) => listener(event);
      ipcRenderer.on("pluginBuilder:progress", handler);
      return () => ipcRenderer.removeListener("pluginBuilder:progress", handler);
    },
  },
  migration: {
    scan: () => ipcRenderer.invoke("migration:scan"),
    import: (opts: MigrationOptions) => ipcRenderer.invoke("migration:import", opts),
  },
  interview: {
    getMode: () => ipcRenderer.invoke("interview:getMode"),
    setMode: (mode: "smart" | "build-only" | "off") => ipcRenderer.invoke("interview:setMode", mode),
  },
  liveDocument: {
    list: (chatId: string) => ipcRenderer.invoke("liveDocument:list", chatId),
    pickAndOpen: (chatId: string) => ipcRenderer.invoke("liveDocument:pickAndOpen", chatId),
    snapshot: (sessionId: string) => ipcRenderer.invoke("liveDocument:snapshot", sessionId),
    entries: (sessionId: string, sinceRevision: number) => ipcRenderer.invoke("liveDocument:entries", sessionId, sinceRevision),
    apply: (input) => ipcRenderer.invoke("liveDocument:apply", input),
    save: (sessionId: string) => ipcRenderer.invoke("liveDocument:save", sessionId),
    close: (sessionId: string) => ipcRenderer.invoke("liveDocument:close", sessionId),
    reveal: (sessionId: string) => ipcRenderer.invoke("liveDocument:reveal", sessionId),
    render: (sessionId: string, from?: number, count?: number) => ipcRenderer.invoke("liveDocument:render", sessionId, from, count),
    onChanged: (callback) => {
      const listener = (_event: unknown, value: { sessionId: string; chatId: string }) => callback(value);
      ipcRenderer.on("liveDocument:changed", listener);
      return () => ipcRenderer.removeListener("liveDocument:changed", listener);
    },
  },
  officeTaskContext: {
    get: (chatId: string) => ipcRenderer.invoke("officeTaskContext:get", chatId),
    submit: (input) => ipcRenderer.invoke("officeTaskContext:submit", input),
    clear: (input) => ipcRenderer.invoke("officeTaskContext:clear", input),
  },
  invoke: {
    steerCurrentTurn: (input) => ipcRenderer.invoke("invoke:steerCurrentTurn", input),
    followupCustodyVersion: () => ipcRenderer.invoke("invoke:followupCustodyVersion"),
    currentTurnSteerReceipt: (input) => ipcRenderer.invoke("invoke:currentTurnSteerReceipt", input),
    currentTurn: (chatId) => ipcRenderer.invoke("invoke:currentTurn", chatId),
    run: (req: McpInvocationRequest) => ipcRenderer.invoke("invoke:run", req),
    steer: (req: McpInvocationRequest, intentId?: string) => ipcRenderer.invoke("invoke:steer", req, intentId),
    steerReceipt: (input) => ipcRenderer.invoke("invoke:steerReceipt", input),
    preflightSubmissionBegin: (input) => ipcRenderer.invoke("invoke:preflightSubmissionBegin", input),
    preflightSteerEnqueue: (input) => ipcRenderer.invoke("invoke:preflightSteerEnqueue", input),
    preflightSteers: (chatId: string) => ipcRenderer.invoke("invoke:preflightSteers", chatId),
    preflightSteerReceipt: (input) => ipcRenderer.invoke("invoke:preflightSteerReceipt", input),
    preflightSubmissionHold: (submissionId: string) => ipcRenderer.invoke("invoke:preflightSubmissionHold", submissionId),
    eventChannel: (runId: string) => `invoke:event:${runId}`,
    replay: (input) => ipcRenderer.invoke("invoke:replay", input),
    cancel: (runId: string) => ipcRenderer.invoke("invoke:cancel", runId),
    waitingRetries: (chatId: string) => ipcRenderer.invoke("invoke:waitingRetries", chatId),
    stopWaitingRetries: (chatId: string) => ipcRenderer.invoke("invoke:stopWaitingRetries", chatId),
    unsteer: (req: { chatId: string; position: number; text: string }) => ipcRenderer.invoke("invoke:unsteer", req),
    history: (chatId: string) => ipcRenderer.invoke("invoke:history", chatId),
    clearHistory: (chatId: string) =>
      ipcRenderer.invoke("invoke:clearHistory", chatId),
    activeChats: () => ipcRenderer.invoke("invoke:activeChats"),
    goalActiveChats: () => ipcRenderer.invoke("invoke:goalActiveChats"),
    attach: (chatId: string, options?: { includeEvents?: boolean }) => ipcRenderer.invoke("invoke:attach", chatId, options),
    receipt: (runId: string) => ipcRenderer.invoke("invoke:receipt", runId),
    admission: (runId: string) => ipcRenderer.invoke("invoke:admission", runId),
    workerReport: (scope) => ipcRenderer.invoke("invoke:workerReport", scope),
    latestReceipt: (chatId: string) => ipcRenderer.invoke("invoke:latestReceipt", chatId),
    steeringRecovery: (chatId: string) => ipcRenderer.invoke("invoke:steeringRecovery", chatId),
    returnSteeringRecovery: (id: string, chatId?: string) => ipcRenderer.invoke("invoke:returnSteeringRecovery", id, chatId),
    latestOneSurface: (input) => ipcRenderer.invoke("invoke:latestOneSurface", input),
  },
  hephaestus: {
    status: (locale) => ipcRenderer.invoke("hephaestus:status", locale),
    recover: (input) => ipcRenderer.invoke("hephaestus:recover", input),
    updateJournal: () => ipcRenderer.invoke("hephaestus:updateJournal"),
    runUpdate: () => ipcRenderer.invoke("hephaestus:runUpdate"),
    doctor: () => ipcRenderer.invoke("hephaestus:doctor"),
    coreAuthStatus: () => ipcRenderer.invoke("hephaestus:coreAuthStatus"),
    coreAuthLogin: () => ipcRenderer.invoke("hephaestus:coreAuthLogin"),
    /**
     * Core CLI 진행 스트림. publish·securityScan 처럼 수 분이 걸리는 호출이 끝날 때까지
     * 침묵하던 문제(호출부 0곳)를 메운다. `progressId` 는 권한이 아니라 라우팅 키다 —
     * 그 실행을 시작한 창으로 줄을 되돌려 보내는 용도뿐이다.
     */
    onProgress: (listener: (event: { progressId: string; stream: "stdout" | "stderr"; line: string; elapsedMs: number }) => void) => {
      const handler = (_e: unknown, payload: { progressId: string; stream: "stdout" | "stderr"; line: string; elapsedMs: number }) => listener(payload);
      ipcRenderer.on("hephaestus:progress", handler);
      return () => ipcRenderer.removeListener("hephaestus:progress", handler);
    },
    stormbreaker: (input) => ipcRenderer.invoke("hephaestus:stormbreaker", input),
    getSupervisor: () => ipcRenderer.invoke("hephaestus:getSupervisor"),
    setSupervisor: (enabled: boolean) => ipcRenderer.invoke("hephaestus:setSupervisor", enabled),
    getEngineToggles: () => ipcRenderer.invoke("hephaestus:getEngineToggles"),
    setEngineToggle: (input) => ipcRenderer.invoke("hephaestus:setEngineToggle", input),
    journal: (input) => ipcRenderer.invoke("hephaestus:journal", input),
    search: (input) => ipcRenderer.invoke("hephaestus:search", input),
    network: (input) => ipcRenderer.invoke("hephaestus:network", input),
    routePreview: (input) => ipcRenderer.invoke("hephaestus:routePreview", input),
    localGui: (input) => ipcRenderer.invoke("hephaestus:localGui", input),
    publish: (input) => ipcRenderer.invoke("hephaestus:publish", input),
    package: (input) => ipcRenderer.invoke("hephaestus:package", input),
    securityScan: (input) => ipcRenderer.invoke("hephaestus:securityScan", input),
    aoGraph: (input) => ipcRenderer.invoke("hephaestus:aoGraph", input),
    previewAllocation: (input) => ipcRenderer.invoke("hephaestus:previewAllocation", input),
    build: (input) => ipcRenderer.invoke("hephaestus:build", input),
    buildEventChannel: (runId: string) => `hephaestus:build:${runId}`,
    buildReady: (runId: string) => ipcRenderer.invoke("hephaestus:buildReady", runId),
    contractVerify: (input) => ipcRenderer.invoke("hephaestus:contractVerify", input),
    activeBuild: () => ipcRenderer.invoke("hephaestus:activeBuild"),
    readBuilderConversation: (buildId: string) => ipcRenderer.invoke("hephaestus:readBuilderConversation", buildId),
    readLatestBuilderConversation: () => ipcRenderer.invoke("hephaestus:readLatestBuilderConversation"),
    onBuilderOwnerChanged: (callback: () => void) => {
      const listener = () => callback();
      ipcRenderer.on("hephaestus:builderOwnerChanged", listener);
      return () => ipcRenderer.removeListener("hephaestus:builderOwnerChanged", listener);
    },
    cancelBuild: (runId: string) => ipcRenderer.invoke("hephaestus:cancelBuild", runId),
  },
};

// Renderer-only recovery carries previously approved path capabilities. Keep
// it out of the app-control catalog; Main independently checks the sender.
Object.assign(api.hephaestus, {
  recoverBuildTurn: (runId: string) => ipcRenderer.invoke("hephaestus:recoverBuildTurn", runId),
});
// Agentlas 2.0 Build window backend: saved builds, edit session, Preview, live files. Renderer-only, outside the app-control catalog (like
// agents:root:*); Main checks the sender on every call and answers with result objects carrying machine codes.
Object.assign(api, {
  buildWorkbench: {
    list: (input?: unknown) => ipcRenderer.invoke("buildWorkbench:list", input),
    open: (buildKey: string) => ipcRenderer.invoke("buildWorkbench:open", buildKey),
    openForAgent: (agentId: string) => ipcRenderer.invoke("buildWorkbench:openForAgent", agentId),
    draft: (input?: unknown) => ipcRenderer.invoke("buildWorkbench:draft", input),
    remove: (buildKey: string) => ipcRenderer.invoke("buildWorkbench:remove", buildKey),
    closeSession: (buildKey: string) => ipcRenderer.invoke("buildWorkbench:closeSession", buildKey),
    setName: (input: { buildKey: string; name: string }) => ipcRenderer.invoke("buildWorkbench:setName", input),
    setAvatar: (input: { buildKey: string; dataUrl: string }) => ipcRenderer.invoke("buildWorkbench:setAvatar", input),
    clearAvatar: (buildKey: string) => ipcRenderer.invoke("buildWorkbench:clearAvatar", buildKey),
    changes: (buildKey: string) => ipcRenderer.invoke("buildWorkbench:changes", buildKey),
    undo: (input: { buildKey: string; path: string }) => ipcRenderer.invoke("buildWorkbench:undo", input),
    files: (buildKey: string) => ipcRenderer.invoke("buildWorkbench:files", buildKey),
    readFile: (input: { buildKey: string; path: string; sinceLine?: number }) => ipcRenderer.invoke("buildWorkbench:readFile", input),
    checkScope: (buildKey: string) => ipcRenderer.invoke("buildWorkbench:checkScope", buildKey),
    previewSend: (input: { buildKey: string; text: string; runtime?: unknown }) => ipcRenderer.invoke("buildWorkbench:previewSend", input),
    previewRestart: (buildKey: string) => ipcRenderer.invoke("buildWorkbench:previewRestart", buildKey),
    previewClose: (buildKey: string) => ipcRenderer.invoke("buildWorkbench:previewClose", buildKey),
    previewMessages: (buildKey: string) => ipcRenderer.invoke("buildWorkbench:previewMessages", buildKey),
    onFiles: (runId: string, callback: (event: unknown) => void) => {
      const channel = `buildWorkbench:files:${runId}`;
      const listener = (_event: unknown, payload: unknown) => callback(payload);
      ipcRenderer.on(channel, listener);
      return () => ipcRenderer.removeListener(channel, listener);
    },
  },
});
// Agentlas 2.0 redesign backend C: the first-run cleanup's state, read once when a screen opens. Renderer-only, outside the app-control catalog (like buildWorkbench); Main checks the sender.
Object.assign(api, {
  firstRun: {
    status: () => ipcRenderer.invoke("firstRun:status"),
    // BB-1a: "ask again now" for what the cleanup is stopped on (closed answer words), and the one signal that its state changed (no payload: the screen reads `status` again).
    retry: () => ipcRenderer.invoke("firstRun:retry"),
    // The channel is renderer-private (outside the app-control event catalog, like buildWorkbench:files:<id>): held in a const, not a literal the catalog scan reads.
    onChanged: (callback: () => void) => {
      const channel = "firstRun:changed";
      const listener = () => callback();
      ipcRenderer.on(channel, listener);
      return () => ipcRenderer.removeListener(channel, listener);
    },
  },
});
Object.assign(api.oneOrg, {
  readDispatchResult: (input: unknown) => ipcRenderer.invoke("oneDispatch:resultPage", input),
});
// Agentlas 2.0 new Agent Chat rooms. Renderer-only, outside the app-control catalog (like openOneMember) and the phone bridge.
Object.assign(api.chats, {
  createAgentChat: (input: unknown) => ipcRenderer.invoke("chats:createAgentChat", input),
  addAgentChatParticipants: (input: unknown) => ipcRenderer.invoke("chats:addAgentChatParticipants", input),
  removeAgentChatParticipant: (input: unknown) => ipcRenderer.invoke("chats:removeAgentChatParticipant", input),
  setAgentChatLead: (input: unknown) => ipcRenderer.invoke("chats:setAgentChatLead", input),
  agentChatState: (chatId: unknown) => ipcRenderer.invoke("chats:agentChatState", chatId),
});
// Agentlas 2.0 Workspace New chat / add environment / send to another conversation, and an agent's model order. Renderer-only, outside the
// app-control catalog and the phone bridge (the phone's responses are unchanged).
Object.assign(api.chats, {
  attachProject: (input: unknown) => ipcRenderer.invoke("chats:attachProject", input),
  // Desktop repair 6 (B-5): is a join kept for this conversation until its turn ends (attachProject with reserve: true)?
  attachProjectPending: (chatId: string) => ipcRenderer.invoke("chats:attachProjectPending", chatId),
  newChatOptions: (currentChatId?: unknown) => ipcRenderer.invoke("chats:newChatOptions", currentChatId),
  sendToConversation: (input: unknown) => ipcRenderer.invoke("chats:sendToConversation", input),
});
Object.assign(api, {
  agentModelOrder: {
    get: (agentId: string) => ipcRenderer.invoke("agentModelOrder:get", agentId),
    setFollow: (input: unknown) => ipcRenderer.invoke("agentModelOrder:setFollow", input),
    setOwn: (input: unknown) => ipcRenderer.invoke("agentModelOrder:setOwn", input),
  },
});
// Home's left tree: read-only, renderer-only, deliberately outside the app-control catalog and the phone bridge.
Object.assign(api, {
  home: {
    tree: () => ipcRenderer.invoke("home:tree"),
    rowsByIds: (ids: string[]) => ipcRenderer.invoke("home:rowsByIds", ids),
    participants: (chatId: string) => ipcRenderer.invoke("home:participants", chatId),
    search: (text: string) => ipcRenderer.invoke("home:search", text),
    archived: () => ipcRenderer.invoke("home:archived"),
    roomWaiting: (chatId: string) => ipcRenderer.invoke("home:roomWaiting", chatId),
    stopRoom: (chatId: string) => ipcRenderer.invoke("home:stopRoom", chatId),
    lines: (ids: string[]) => ipcRenderer.invoke("home:lines", ids),
    openMember: (input: { roomChatId: string; agentId: string }) => ipcRenderer.invoke("home:openMember", input),
  },
});
// "My rules" (Agentlas 2.0 P4): the owner's rules file on this computer. Renderer-only, outside the app-control catalog and the phone bridge. Results carry machine codes.
Object.assign(api, {
  workspaceRules: {
    get: () => ipcRenderer.invoke("workspaceRules:get"),
    save: (input: { text: string; baseFingerprint: string }) => ipcRenderer.invoke("workspaceRules:save", input),
    clear: (input: { baseFingerprint: string }) => ipcRenderer.invoke("workspaceRules:clear", input),
    candidates: () => ipcRenderer.invoke("workspaceRules:candidates"),
    addPicked: (input: { ids: string[]; baseFingerprint: string }) => ipcRenderer.invoke("workspaceRules:addPicked", input),
    pickNotice: (input: { state: "offered" | "dismissed" }) => ipcRenderer.invoke("workspaceRules:pickNotice", input),
    // Desktop repair 6: Main opens the rules file in the computer's own editor (no argument; the answer carries no path).
    openFile: () => ipcRenderer.invoke("workspaceRules:openFile"),
  },
});
// Agent folder location and portrait: renderer-only, outside the app-control catalog and the phone bridge. Results carry machine codes.
Object.assign(api, {
  agentRoot: {
    status: () => ipcRenderer.invoke("agents:root:status"),
    preview: (target: string) => ipcRenderer.invoke("agents:root:preview", target),
    move: (target: string) => ipcRenderer.invoke("agents:root:move", target),
    cancel: () => ipcRenderer.invoke("agents:root:cancel"),
    retire: () => ipcRenderer.invoke("agents:root:retire"),
    // Desktop repair 6: the owner's two ways out of an interrupted move (a choice word only; neither deletes a folder).
    settle: (choice: "keep_old" | "keep_new") => ipcRenderer.invoke("agents:root:settle", choice),
    setAsideJournal: () => ipcRenderer.invoke("agents:root:set-aside-journal"),
    reconnect: (target: string) => ipcRenderer.invoke("agents:root:reconnect", target),
    folderStatus: (agentId: string) => ipcRenderer.invoke("agents:folder:status", agentId),
    setLocation: (input: { agentId: string; folder: string }) => ipcRenderer.invoke("agents:folder:set-location", input),
    avatarSet: (input: { agentId: string; dataUrl: string }) => ipcRenderer.invoke("agents:avatar:set", input),
    avatarClear: (agentId: string) => ipcRenderer.invoke("agents:avatar:clear", agentId),
  },
});

// Provider login is an owner-window interaction. Keep it outside the App Control catalogue.
const providerAccountRenderer: RendererRuntimeAccountIpc = {
  accountIdentity: (kind, force) => ipcRenderer.invoke("runtime:accountIdentity", kind, force),
  connectStart: (kind: ConnectableRuntime, options?: { switchAccount?: boolean }) => ipcRenderer.invoke(
    options?.switchAccount ? "runtime:connectSwitchAccount" : "runtime:connectStart", kind,
  ),
  connectCancel: (kind: ConnectableRuntime, options?: { switchAccount?: boolean }) => ipcRenderer.invoke(
    options?.switchAccount ? "runtime:cancelSwitchAccount" : "runtime:connectCancel", kind,
  ),
  onConnectEvent: (
    handler: ((snapshot: PublicRuntimeConnectSnapshot) => void) | ((snapshot: RuntimeConnectSnapshot) => void),
    options?: { switchAccount?: boolean },
  ) => {
    const channel = options?.switchAccount ? "runtime:accountSwitchEvent" : "runtime:connectEvent";
    const listener = (_event: unknown, snapshot: RuntimeConnectSnapshot) => {
      if (options?.switchAccount) (handler as (value: RuntimeConnectSnapshot) => void)(snapshot);
      else handler(snapshot as PublicRuntimeConnectSnapshot);
    };
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
};
Object.assign(api.runtime, providerAccountRenderer);

// The sandbox cannot import a relative preload module. Keep this role projection
// inline and retain the original full API for the existing Desktop renderer.
const oneWindowRole = process.argv.includes("--agentlas-window-role=one");
const oneGroups = new Set(["oneWindow", "oneHarness", "auth", "app", "config", "runtime", "usage", "media", "menu", "fs", "chats", "tasks", "projects", "invoke",
  "confirm", "attention", "browserUi", "browser", "browserAutofill", "browserAnnotation", "computerUse", "mcpTools", "secrets", "automations", "schedule",
  "agents", "agentRuntime", "skills", "workStart", "goalPanel", "workLiveView", "localModelHub", "env"]);
const exposedApi = oneWindowRole ? Object.fromEntries(Object.entries(api).filter(([group]) => group.startsWith("one") || oneGroups.has(group))) : api;
if(process.argv.includes('--one-vault-window')) {
  // This origin receives only ciphertext and signed, value-free request/status data.
  // It has no general env, files, invoke, diagnostics, browser or capture bridge.
  const vault:OneVaultWindowBridge={
    bootstrap:()=>ipcRenderer.invoke('oneVault:bootstrap'),
    registerSender:input=>ipcRenderer.invoke('oneVault:registerSender',input),
    submit:(id,envelope)=>ipcRenderer.invoke('oneVault:submit',id,envelope),
    reconcile:(id,query)=>ipcRenderer.invoke('oneVault:reconcile',id,query),
    cancel:(id,reason)=>ipcRenderer.invoke('oneVault:cancel',id,reason),
    onChanged:listener=>{const wrapped=()=>listener();ipcRenderer.on('oneVault:changed',wrapped);return()=>ipcRenderer.removeListener('oneVault:changed',wrapped);},
  };
  contextBridge.exposeInMainWorld('oneVault',vault);
} else {
contextBridge.exposeInMainWorld("agentlas", exposedApi);

// 드래그&드롭으로 들어온 File/폴더의 실제 경로는 preload 안에서만 얻는다.
// renderer에는 raw-path grant API 대신 main이 발급한 제한된 capability만 돌려준다.
contextBridge.exposeInMainWorld("agentlasFiles", {
  chatFiles: {
    snapshot: (input: unknown) => ipcRenderer.invoke("chatFiles:snapshot", input),
    listGroup: (input: unknown) => ipcRenderer.invoke("chatFiles:listGroup", input),
    openExternal: (input: unknown) => ipcRenderer.invoke("chatFiles:openExternal", input),
    appendMessage: (input: unknown) => ipcRenderer.invoke("chatFiles:appendMessage", input),
  },
  grantForFile: async (file: File): Promise<FsPathGrant | null> => {
    try {
      const droppedPath = webUtils.getPathForFile(file);
      if (!droppedPath) return null;
      return await ipcRenderer.invoke("fs:grantDroppedPath", droppedPath);
    } catch {
      return null;
    }
  },
  grantForPastedAttachment: async (file: File): Promise<FsPathGrant | null> => {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      return await ipcRenderer.invoke("fs:grantPastedAttachment", { mediaType: file.type, bytes });
    } catch {
      return null;
    }
  },
  // 붙여넣기·스크린샷 이미지는 디스크에 없다. 경로 대신 내용을 넘기고, main이 비공개
  // 파일로 고정한 뒤 드롭과 같은 등급의 capability를 발급한다.
  grantForPastedImage: async (file: File): Promise<FsPathGrant | null> => {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      return await ipcRenderer.invoke("fs:grantPastedImage", { mediaType: file.type, bytes });
    } catch {
      return null;
    }
  },
});
contextBridge.exposeInMainWorld("agentlasGoogleConnections", {
  read: () => ipcRenderer.invoke("googleConnections:read"),
  start: (id, options) => ipcRenderer.invoke("googleConnections:start", id, options),
  cancel: () => ipcRenderer.invoke("googleConnections:cancel"),
  onChanged: (handler: () => void) => {
    const wrapped = () => handler();
    ipcRenderer.on("googleConnections:changed", wrapped);
    return () => ipcRenderer.removeListener("googleConnections:changed", wrapped);
  },
} satisfies import("../shared/desktop-google-connections").DesktopGoogleConnectionsBridge);
contextBridge.exposeInMainWorld("agentlasEvents", {
  on: (channel: string, handler: (event: McpInvocationEvent) => void) => {
    const wrapped = (_evt: Electron.IpcRendererEvent, payload: McpInvocationEvent) =>
      handler(payload);
    // 화이트리스트: 호출 이벤트(invoke:event:*)와 Hephaestus 빌드 진행 채널(hephaestus:build:<runId>).
    // 빌드 채널이 빠져 있어 빌드 로그/단계 이벤트가 렌더러에 전혀 도달하지 못하던 버그를 수정.
    // 화이트리스트에 자동화 그래프 라이브 실행 채널(automations:liveRun:<id>) 추가 — 플로우
    // 캔버스가 per-node 상태를 실시간 구독한다(설계 §5 P2).
    if (
      !channel.startsWith("invoke:event:") &&
      !channel.startsWith("hephaestus:build:") &&
      !channel.startsWith("automations:liveRun:") &&
      // 그래프 인터뷰가 답을 써 내려가는 동안 부분 청사진을 흘려보내는 채널.
      // 없으면 사람은 몇 십 초를 빈 화면으로 기다린다(런타임은 이미 조각을 준다).
      !channel.startsWith("automations:interview:")
    )
      return () => {};
    ipcRenderer.on(channel, wrapped);
    return () => ipcRenderer.removeListener(channel, wrapped);
  },
  // 실행 중 chatId 목록 방송 — 사이드바 "실행 중" 인디케이터용.
  onActiveChats: (handler: (chatIds: string[]) => void) => {
    const wrapped = (_evt: Electron.IpcRendererEvent, chatIds: string[]) => handler(chatIds);
    ipcRenderer.on("invoke:activeChats", wrapped);
    return () => ipcRenderer.removeListener("invoke:activeChats", wrapped);
  },
  // The chips waiting on this desktop changed (a signal with no data; the screen re-reads pluralConsentAsks).
  onPluralConsentChanged: (handler: () => void) => {
    const wrapped = () => handler();
    ipcRenderer.on("pluralConsent:changed", wrapped);
    return () => ipcRenderer.removeListener("pluralConsent:changed", wrapped);
  },
  // Agent mail: ids and counts only; the mailbox screen re-reads what it shows.
  onAgentMailChanged: (handler: (event: import("../shared/agent-mail").AgentMailChangedEvent) => void) => {
    const wrapped = (_evt: Electron.IpcRendererEvent, event: import("../shared/agent-mail").AgentMailChangedEvent) => handler(event);
    ipcRenderer.on("agentMail:changed", wrapped);
    return () => ipcRenderer.removeListener("agentMail:changed", wrapped);
  },
  // New-mail notification click: open that thread in One's mailbox.
  onAgentMailOpen: (handler: (event: { threadId: string | null }) => void) => {
    const wrapped = (_evt: Electron.IpcRendererEvent, event: { threadId: string | null }) => handler(event);
    ipcRenderer.on("agentMail:open", wrapped);
    return () => ipcRenderer.removeListener("agentMail:open", wrapped);
  },
  // Mobile pairing lifecycle carries only a reason enum; QR nonces/tokens stay in main.
  onMobileBridgeChanged: (handler: (event: { reason: string }) => void) => {
    const wrapped = (_evt: Electron.IpcRendererEvent, event: { reason: string }) => handler(event);
    ipcRenderer.on("mobileBridge:changed", wrapped);
    return () => ipcRenderer.removeListener("mobileBridge:changed", wrapped);
  },

  // 도구 승인 — 런타임이 승인을 기다리거나(live) 이미 자동 거부한(post-denial) 사실.
  onToolApproval: (handler: (req: ToolApprovalRequestEvent) => void) => {
    const wrapped = (_evt: Electron.IpcRendererEvent, req: ToolApprovalRequestEvent) => handler(req);
    ipcRenderer.on("runtime:toolApprovalRequest", wrapped);
    return () => ipcRenderer.removeListener("runtime:toolApprovalRequest", wrapped);
  },
  onToolApprovalResolution: (handler: (receipt: ToolApprovalResolutionReceipt) => void) => {
    const wrapped = (_evt: Electron.IpcRendererEvent, receipt: ToolApprovalResolutionReceipt) => handler(receipt);
    ipcRenderer.on("runtime:toolApprovalResolution", wrapped);
    return () => ipcRenderer.removeListener("runtime:toolApprovalResolution", wrapped);
  },
  // Browser 승인 요청 — 되돌릴 수 없는 브라우저 행동 전 경량 바텀시트를 띄운다.
  onBrowserApproval: (handler: (req: BrowserApprovalRequestEvent) => void) => {
    const wrapped = (_evt: Electron.IpcRendererEvent, req: BrowserApprovalRequestEvent) =>
      handler(req);
    ipcRenderer.on("browser:approvalRequest", wrapped);
    return () => ipcRenderer.removeListener("browser:approvalRequest", wrapped);
  },
  /*
   * 에이전트의 **동기 질문** — 도구가 답을 기다리는 질문이다(confirm/ask-user.ts).
   * 기존 `<<agentlas-ask>>` 펜스는 비동기라 도구로 쓸 수 없었다: 답이 다음 채팅
   * 메시지로 오므로 도구는 결과를 못 받는다. 이 채널은 답이 올 때까지 실행이 기다린다.
   */
  onAskUser: (handler: (req: AskUserRequestEvent) => void) => {
    let active = true;
    let snapshotPending = true;
    const observed = new Set<string>();
    const wrapped = (_evt: Electron.IpcRendererEvent, req: AskUserRequestEvent) => {
      if (!active) return;
      // Both active events and expiry tombstones supersede an older snapshot.
      if (snapshotPending) observed.add(req.requestId);
      handler(req);
    };
    ipcRenderer.on("agentlas:ask-user", wrapped);
    // Subscribe first: a reply arriving during this read must not resurrect a
    // finished card. Replay through the same event contract, not a new answer.
    void ipcRenderer.invoke("confirm:listPendingAskUser").then((rows: AskUserRequestEvent[]) => {
      if (!active) return;
      for (const req of rows) {
        if (!active) break;
        if (observed.has(req.requestId) || req.expiresAt <= Date.now()) continue;
        observed.add(req.requestId);
        handler(req);
      }
    }).catch(() => {
      // Older/unavailable Main: keep the live subscription usable.
    }).finally(() => {
      snapshotPending = false;
      observed.clear();
    });
    return () => {
      active = false;
      ipcRenderer.removeListener("agentlas:ask-user", wrapped);
    };
  },
  // Site Copilot의 사용자용 상태/피드백 스트림. 내부 모델 추론이나 원문 HTML은 보내지 않는다.
  onSiteActivity: (handler: (event: SiteActivityEvent) => void) => {
    const wrapped = (_evt: Electron.IpcRendererEvent, event: SiteActivityEvent) => handler(event);
    ipcRenderer.on("site:activity", wrapped);
    return () => ipcRenderer.removeListener("site:activity", wrapped);
  },
  // 스토어 변경 방송 — {entity, id}뿐, 행 내용은 절대 싣지 않는다(change-bus 계약).
  // 렌더러 읽기 캐시 무효화용: 폴링 TTL보다 빠르게, 정확한 시점에 비운다.
  onStoreChanged: (handler: (change: { entity: string; id?: string }) => void) => {
    const wrapped = (_evt: Electron.IpcRendererEvent, change: { entity: string; id?: string }) =>
      handler(change);
    ipcRenderer.on("store:changed", wrapped);
    return () => ipcRenderer.removeListener("store:changed", wrapped);
  },
});

// 자동 업데이트 상태 broadcast — updater.ts의 broadcast에서 webContents.send("updater:state", state)
contextBridge.exposeInMainWorld("agentlasUpdater", {
  onState: (handler: (state: UpdaterState) => void) => {
    const wrapped = (_e: Electron.IpcRendererEvent, state: UpdaterState) => handler(state);
    ipcRenderer.on("updater:state", wrapped);
    return () => ipcRenderer.removeListener("updater:state", wrapped);
  },
});

// 메뉴 → renderer 라우팅. 단순한 string payload만 화이트리스트.
contextBridge.exposeInMainWorld("agentlasMenu", {
  onNavigate: (handler: (route: string) => void) => {
    const wrapped = (_e: Electron.IpcRendererEvent, route: string) => handler(route);
    ipcRenderer.on("menu:navigate", wrapped);
    return () => ipcRenderer.removeListener("menu:navigate", wrapped);
  },
});
}
