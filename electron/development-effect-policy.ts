import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { LOCAL_CANDIDATE_BUILD_INSTALL_IDENTITY, type InstallIdentity } from "./install-identity";
import type { IpcMain, IpcMainInvokeEvent } from "electron";
import { recordAppControlHandler } from "./app-control/ipc-registry";
import { normalizeIpcArgsInPlace } from "./ipc-args-normalize";
import { encodeIpcErrorMessage, isIpcErrorCode } from "../shared/ipc-error-code";
import { HOST_EXCEPTION_IPC_CODE, HOST_EXCEPTION_OWNER_LINE, isHostExceptionClass } from "../shared/owner-failure-class";

// Capture only the launch request. The environment cannot grant admission:
// Main must supply the actual package state and validated install identity.
const requestedAtLaunch = process.env.AGENTLAS_DEV_NO_EXTERNAL_EFFECTS === "1";
// Test-only opt-in: so that the first upload of Agentlas Reach can be observed from a PACKAGED app. Only a launch request here;
// it grants nothing by itself (see reachQaAdmission).
const reachQaRequestedAtLaunch = process.env.AGENTLAS_REACH_QA_UPLOAD === "1";
const reachQaBundlesAtLaunch = (process.env.AGENTLAS_REACH_QA_APPS ?? "").split(",").map((item) => item.trim()).filter(Boolean);
let configured: Readonly<{ suppressed: boolean; channel: InstallIdentity["channel"]; packaged: boolean; requestedDir: string | null; userDataDir: string | null; reachQa: readonly string[] | null }> | null = null;

/** May only suppress pre-configuration diagnostics; it never grants admission. */
export function developmentEffectPolicyRequested(): boolean { return requestedAtLaunch; }

export class DevelopmentEffectPolicyError extends Error {
  constructor(
    readonly code: "development_effect_policy_unconfigured" | "development_effect_policy_disabled" | "development_effect_policy_refused",
    readonly operation: string,
  ) {
    super(`${code}: ${operation}`);
    this.name = "DevelopmentEffectPolicyError";
  }
}

/** A fresh direct child of the OS temp root, never an existing candidate profile. */
function validateCandidateUserDataDir(requested: string): string {
  const refuse = (reason: string): never => {
    throw new DevelopmentEffectPolicyError("development_effect_policy_refused", `candidate_user_data:${reason}`);
  };
  if (!path.isAbsolute(requested)) refuse("not_absolute");
  try {
    const root = fs.realpathSync(os.tmpdir());
    // TMPDIR is mutable. On macOS, where candidate bundles are built, it
    // cannot redefine a persistent directory as the OS temporary root.
    if (process.platform === "darwin" && root !== "/private/tmp"
      && !/^\/private\/var\/folders\/[^/]+\/[^/]+\/T$/.test(root)) refuse("invalid_temp_root");
    const resolved = path.resolve(requested);
    if (!path.basename(resolved).startsWith("agentlas-local-candidate-")) refuse("invalid_name");
    const stat = fs.lstatSync(resolved);
    if (!stat.isDirectory() || stat.isSymbolicLink()) refuse("not_directory");
    if ((stat.mode & 0o077) !== 0) refuse("not_private");
    if (typeof process.getuid === "function" && stat.uid !== process.getuid()) refuse("wrong_owner");
    const canonical = fs.realpathSync(resolved);
    if (path.dirname(canonical) !== root) refuse("outside_temp_root");
    if (fs.readdirSync(canonical).length !== 0) refuse("not_empty");
    return canonical;
  } catch (error) {
    if (error instanceof DevelopmentEffectPolicyError) throw error;
    return refuse("unavailable");
  }
}

/** Called once by Main before opening storage or starting application services.
 * Returns the validated candidate path; a boolean alone cannot grant admission. */
export function configureDevelopmentEffectPolicy(input: {
  packaged: boolean;
  identity: InstallIdentity;
  localCandidateUserDataDir?: string | null;
}): string | null {
  const suppressed = requestedAtLaunch;
  const requestedDir = input.localCandidateUserDataDir?.trim() || null;
  const marker = LOCAL_CANDIDATE_BUILD_INSTALL_IDENTITY;
  const packagedCandidate = input.packaged && input.identity.channel === marker.channel
    && input.identity.appName === marker.appName && input.identity.userDataNamespace === marker.userDataNamespace
    && input.identity.keychainService === marker.keychainService && !input.identity.updatesEnabled
    && input.identity.userDataOverride === null;
  if ((requestedDir && (!packagedCandidate || !suppressed))
    || (suppressed && !(packagedCandidate || (!input.packaged && ["dev", "qa"].includes(input.identity.channel))))) {
    throw new DevelopmentEffectPolicyError("development_effect_policy_refused", "startup");
  }
  if (configured) {
    if (configured.packaged !== input.packaged || configured.channel !== input.identity.channel || configured.requestedDir !== requestedDir) {
      throw new DevelopmentEffectPolicyError("development_effect_policy_refused", "reconfigure");
    }
    return configured.userDataDir;
  }
  let userDataDir: string | null = null;
  if (packagedCandidate && suppressed) {
    if (!requestedDir) throw new DevelopmentEffectPolicyError("development_effect_policy_refused", "candidate_user_data:required");
    // These overrides otherwise bypass userData and can reopen an owner's DB
    // or grants even when Electron itself uses the isolated profile.
    if (process.env.AGENTLAS_STORE_PATH?.trim() || process.env.AGENTLAS_FS_GRANT_STORE?.trim()) {
      throw new DevelopmentEffectPolicyError("development_effect_policy_refused", "candidate_user_data:storage_override");
    }
    userDataDir = validateCandidateUserDataDir(requestedDir);
  }
  // Agentlas Reach is never started in an isolated candidate (it maps the machine and sends to the server). The one exception is this opt-in, admitted only
  // for a packaged local candidate that runs in its validated disposable profile with external effects suppressed, and only for one to three named apps
  // (the only apps Reach will then look at or send about). Main supplies every one of those facts; the environment only asks.
  const bundlesOk = reachQaBundlesAtLaunch.length >= 1 && reachQaBundlesAtLaunch.length <= 3 && reachQaBundlesAtLaunch.every((id) => /^[A-Za-z0-9][A-Za-z0-9.-]{2,119}$/.test(id));
  const reachQa = reachQaRequestedAtLaunch && suppressed && packagedCandidate && userDataDir !== null && bundlesOk ? Object.freeze([...reachQaBundlesAtLaunch]) : null;
  configured = Object.freeze({ suppressed, packaged: input.packaged, channel: input.identity.channel, requestedDir, userDataDir, reachQa });
  return userDataDir;
}

/** The apps Reach may look at and send about in this disposable packaged candidate, or null (the normal answer: Reach does not start here). */
export function reachQaAdmission(): readonly string[] | null {
  return configured?.reachQa ?? null;
}

/** No native imports or probing. A requested but unconfigured process fails closed. */
export function developmentEffectsSuppressed(): boolean {
  if (configured) return configured.suppressed;
  if (requestedAtLaunch) {
    throw new DevelopmentEffectPolicyError("development_effect_policy_unconfigured", "admission");
  }
  return false;
}

export function assertDevelopmentEffectAllowed(operation: string): void {
  if (developmentEffectsSuppressed()) {
    throw new DevelopmentEffectPolicyError("development_effect_policy_disabled", operation);
  }
}

/** Local product assets and the exact loopback development renderer origin only. */
export function developmentRendererRequestAllowed(rawUrl: string, devStartUrl?: string): boolean {
  try {
    const url = new URL(rawUrl);
    if (url.protocol === "agentlas:") return ["app", "one-artifact", "one-avatar", "chat-attachment", "localfile"].includes(url.hostname);
    if (url.protocol === "file:") return url.hostname === "";
    if (["data:", "blob:"].includes(url.protocol)) return true;
    if (!devStartUrl || configured?.packaged) return false;
    const start = new URL(devStartUrl);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(start.hostname)
      || !["http:", "https:"].includes(start.protocol)
      || start.username || start.password || url.username || url.password) return false;
    const transport = url.protocol === "ws:" ? "http:" : url.protocol === "wss:" ? "https:" : url.protocol;
    return transport === start.protocol && url.hostname === start.hostname && url.port === start.port;
  } catch {
    return false;
  }
}

const DEVELOPMENT_LOCAL_IPC_CHANNELS = new Set([
  "auth:getSession", "orgSeat:status", "app:getLocale", "menu:setLocale", "confirm:listPendingAskUser",
  "surfaces:get", "workspace:get",
  "oneSupervisor:snapshot", "oneSupervisor:journal", "oneSupervisor:receipt", "oneSupervisor:supervisedRooms",
  "oneSupervisor:budgets", "oneContext:snapshot", "oneContext:revoke",
  "oneHarness:getResult", "oneProfile:get", "oneProfile:origin",
  "oneWindow:getState", "oneWindow:open", "oneWindow:hide", "oneWindow:setAlwaysOnTop", "oneWindow:showMain",
  "tasks:list", "tasks:get", "tasks:getProjection", "tasks:listProjections", "projects:list", "projects:get", "projects:mentionFiles",
  "invoke:activeChats", "confirm:listPending", "browser:listPendingApprovals", "oneOrg:get",
  "automations:chatActivity", "workLiveView:listTabs",
  "fs:listDirectory", "fs:readTextFile", "chatFiles:listGroup", "oneArtifacts:issuePreview",
  "localModelHub:snapshot", "localModelHub:cancelOperation", "localModelHub:unload",
  "workLiveView:releaseLease",
  "appFactory:releaseLivePreview",
  // These two handlers return explicit suppression before runtime detection.
  "usage:snapshot", "usage:retry",
  // Terminal actions retain their original ownership and argument validation.
  "fs:unwatchFile", "oneArtifacts:revokePreview", "site:stopAgentApp", "multimodal:cancelVideo",
  "marketplace:closeProfileView", "telegram:stop", "browser:stopLiveView", "automations:stopRun",
  "appFactory:stopLivePreview", "workLiveView:close", "invoke:cancel", "hephaestus:cancelBuild",
  "browserAnnotation:stop", "browserUi:stopFind",
  "oneSupervisor:stopTask", "oneSupervisor:stopReply",
  // Local store only: the owner takes a personal agent's room back.
  "oneSupervisor:releaseRoom",
]);

export function assertDevelopmentIpcAllowed(channel: string, args: readonly unknown[]): void {
  if (!developmentEffectsSuppressed()) return;
  if (DEVELOPMENT_LOCAL_IPC_CHANNELS.has(channel)) return;
  if (channel === "confirm:submitAskUserAnswer" && args[1] === null) return;
  throw new DevelopmentEffectPolicyError("development_effect_policy_disabled", `ipc:${channel}`);
}

/**
 * Local registration adapter; never replaces Electron's global IPC object.
 * Every Main `handle` registration goes through here, so this is also the one
 * place where "key present with value undefined" becomes "key absent" before
 * any handler or validator sees the arguments (see./ipc-args-normalize).
 */
/*
 * ★ — Electron 은 핸들러 오류의 message 만 화면으로 넘긴다. 코드 붙은 오류
 *   (OneTeamPreflightError·OneAttachmentError·MobileBridgePairingError·MemoryRevokedError…)의
 *   `.code` 가 전부 사라져 화면의 코드 분기가 영원히 안 탔다. 이 경계 한 자리에서
 *   문자열 code 를 message 접두어로 싣는다(shared/ipc-error-code). 화면은 ipcErrorCode 로 읽는다.
 *   로그에는 채널과 코드만 남긴다(사용자 내용 없음).
 */
const REASON_CARRYING_CODES: ReadonlySet<string> = new Set(["one_group_member_unavailable", "agent_chat_read_only"]);
const NON_ERROR_THROW_CODE = "ipc_handler_threw";
function safeText(value: unknown): string {
  try { return typeof value === "string" ? value : value == null ? "" : String(value); } catch { return ""; }
}
export function codedIpcError(channel: string, error: unknown): unknown {
  // A handler that throws something that is not an object (a string, a number, null, undefined) still reaches the window as one
  // typed Error: the window reads its code with ipcErrorCode, never a bare primitive Electron would stringify.
  if (!error || typeof error !== "object") {
    console.warn(`[ipc] non-error throw channel=${channel.slice(0, 96)} type=${error === null ? "null" : typeof error}`);
    const text = safeText(error).slice(0, 300);
    const plain = new Error(encodeIpcErrorMessage(NON_ERROR_THROW_CODE, text || HOST_EXCEPTION_OWNER_LINE));
    Object.defineProperty(plain, "code", { value: NON_ERROR_THROW_CODE, enumerable: true });
    return plain;
  }
  const code = (error as { code?: unknown }).code;
  if (!isIpcErrorCode(code)) {
    // The app's own exception (a TypeError, a ReferenceError...) never reaches a window as its text, its stack or a path
    //. The class and the channel stay in the log; the window gets one plain line and a stable code.
    if (isHostExceptionClass(error)) {
      console.warn(`[ipc] host exception channel=${channel.slice(0, 96)} class=${(error as Error).name} message=${String((error as Error).message).slice(0, 200)}`);
      const plain = new Error(encodeIpcErrorMessage(HOST_EXCEPTION_IPC_CODE, HOST_EXCEPTION_OWNER_LINE));
      Object.defineProperty(plain, "code", { value: HOST_EXCEPTION_IPC_CODE, enumerable: true });
      return plain;
    }
    if (!(error instanceof Error)) {
      const wrapped = new Error(encodeIpcErrorMessage(NON_ERROR_THROW_CODE, safeText((error as { message?: unknown }).message).slice(0, 300) || HOST_EXCEPTION_OWNER_LINE));
      Object.defineProperty(wrapped, "code", { value: NON_ERROR_THROW_CODE, enumerable: true });
      return wrapped;
    }
    return error;
  }
  const message = error instanceof Error ? safeText(error.message) : safeText((error as { message?: unknown }).message);
  // Only the refusals whose `.reason` the screen words carry it (a review desktop 3, Workspace §4.6 #5): the code alone said "cannot join" for six different causes.
  const reasonOf = (error as { reason?: unknown }).reason;
  const reason = REASON_CARRYING_CODES.has(code) && isIpcErrorCode(reasonOf) ? reasonOf : undefined;
  const encoded = encodeIpcErrorMessage(code, message, reason);
  const detail = (error as { detail?: unknown }).detail;
  const detailText = typeof detail === "string" && /^[A-Za-z0-9_=,.:-]{1,300}$/.test(detail) ? ` ${detail}` : "";
  console.warn(`[ipc] refused channel=${channel.slice(0, 96)} code=${code}${detailText}`);
  if (encoded === message) return error;
  const wrapped = new Error(encoded);
  wrapped.name = error instanceof Error ? error.name : "Error";
  Object.defineProperty(wrapped, "code", { value: code, enumerable: true });
  return wrapped;
}

export function developmentIpcBoundary(source: Pick<IpcMain, "handle">): Pick<IpcMain, "handle"> {
  return {
    handle(channel, listener) {
      const boundary = (event: IpcMainInvokeEvent, ...args: unknown[]) => {
        normalizeIpcArgsInPlace(args);
        assertDevelopmentIpcAllowed(channel, args);
        let result: unknown;
        try {
          result = listener(event, ...args);
        } catch (error) {
          throw codedIpcError(channel, error);
        }
        if (result && typeof (result as PromiseLike<unknown>).then === "function") {
          return Promise.resolve(result).catch((error: unknown) => { throw codedIpcError(channel, error); });
        }
        return result;
      };
      source.handle(channel, boundary);
      // One's app-control route calls the same boundary a click reaches (electron/app-control).
      recordAppControlHandler(channel, boundary);
    },
  };
}
