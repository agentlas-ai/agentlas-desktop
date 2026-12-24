// The Rust twin of `AgentlasDesktopMobileBridgeAuthority.request()` (agentlas-core crates/desktop-bridge `authority_wire.rs`), wired at frame level:
// ONE Rust run per request. Rust asks the host one question at a time ("getChat", "hubMarket.search" ...); this module answers each with the real service
// and calls again with the answers held so far (the replay pattern of rust-core/hosted-call.ts), so the real services see each question once, in the
// order of the TypeScript original (agentlas-core bench/desktop-bridge/authreq_* compares that order and the answer byte for byte).
//
// Scope: `WIRED` lists the methods that take this path. A method that asks a callback service (transaction, settlesWithin, withInvocationPreflightAccounting,
// claimPendingConfirmationAnswer, answerMobileCanonicalQuestion) is never wired (getDb/db.get is a plain read: one row, a Uint8Array column crossing as {"$u8": base64}); every other method stays TypeScript.
// Gate: rustCallExclusive("bridge", "authorityRequest"): Rust OR TypeScript per request, never both (the questions have effects, so there is no shadow
// run against the real services). off / shadow = TypeScript; on = Rust. A failure before the first question was answered falls back to TypeScript;
// after it, the request fails with the error (running the TypeScript path then would repeat the effects).
import { rustCallExclusive } from "../rust-core/gate";
import type { RustCore } from "../rust-core/loader";
import { MobileBridgeRefusal } from "../../shared/mobile-bridge-refusal";
import { withMobileRequestTiming } from "./request-timing";
/**
 * The methods answered by the Rust port (a subset of what it ports: the ones whose host questions are all plain service calls).
 *
 * `runtime.detect` and `runtime.setActive` are ported but answered by TypeScript: the port projects the runtime list itself
 * (snapshot.rs project_runtimes) and does not know `modelEfforts` (since 5539a4aa0) or `modelOptions`, while `snapshot.get` asks the
 * TypeScript projector. The phone calls `runtime.detect` every time a model sheet opens, so the levels the snapshot had brought were
 * gone the moment the sheet refreshed. They come back here once the port projects the same fields.
 *
 * `one.invoke.start` and `runtime.setRoleMembers` are ported too, and answered by TypeScript for the levels alone: the port
 * (authority_runtime.rs resolve_with_candidates) reads a model's own levels for Codex only, so it took a level that an exact Claude
 * version, a Grok model or an API model does not have. They come back once it follows `mobileSupportedEfforts` (authority.ts).
 */
export const WIRED: ReadonlySet<string> = new Set([
  "one.org.get", "one.org.add", "one.org.openMember", "one.org.markRead", "one.front.get", "one.front.set", "one.avatar.get", "one.avatar.set", "one.artifacts.recent", "one.profile.get", "one.profile.update", "one.supervisor.receipt", "one.supervisor.control", "one.supervisor.stopReply", "one.supervisor.appearance", "one.phoneTool.pending", "one.phoneTool.answer", "one.decision.clarify", "one.decision.clarifyAnswer", "one.decision.retryReview", "one.suggestions.act", "one.dispatch.answerQuestion", "one.dispatch.resultPage",
  "invoke.historyPage", "one.supervisor.historyPage", "one.supervisor.snapshot", "one.supervisor.send",
  "device.revokeSelf", "notifications.register", "notifications.unregister", "snapshot.get", "runtime.submitUserInput", "chat.question.close", "browser.resolveApproval", "runtime.resolveToolApproval",
  "build.active", "build.status", "build.cancel", "chat.file.open", "chat.file.prepare", "chat.file.chunk", "chat.file.close", "legacy.video.list", "legacy.video.releaseList", "legacy.video.open", "legacy.video.prepare", "legacy.video.chunk", "legacy.video.close",
  "one.artifact.imagePreview", "chat.attachments.begin", "chat.attachments.chunk", "chat.attachments.finish", "chat.attachment.imagePreview", "harness.read", "harness.command",
  "billing.credits", "hephaestus.engineToggles",
  "hub.borrowable.list", "hub.search", "hub.detail", "hub.install", "hub.invoke",
  "workspace.setProject", "workspace.clear", "composer.context",
  "connectors.list", "connectors.setEnabled", "connectors.install", "connectors.test",
  "runtime.listRoleMembers",
  "mail.status", "mail.identity", "mail.threads", "mail.thread", "mail.contacts", "mail.contact", "mail.contact.save", "mail.contact.delete",
  "mail.directory.search", "mail.draft.get", "mail.draft.save", "mail.draft.delete", "mail.create", "mail.send", "mail.delegate",
  "mail.archive", "mail.markRead", "mail.delete", "mail.updateSettings",
  "agents.cloudFiles", "agents.cloudUploadPreview", "agents.cloudUploadSave", "agents.cloudPublishHub", "agents.cloudDelete",
  "tasks.latestResult", "projects.get", "projects.filePreview", "projects.setAgentPool", "tasks.createProject",
  "workspace2.read", "workspace2.command",
  "build2.list", "build2.open", "build2.files", "build2.file.read", "build2.forRun", "build2.preview.send", "build2.preview.restart", "build2.preview.read",
]);

/** What the authority hands over: the instance members the questions and the configuration read (the class keeps them private). */
/** `req` is the request being answered: a few services of the original take callbacks built from its params and context (a claimed chat, a device), which cannot cross the wire. */
export interface RustRequestFacts { params: unknown; context: unknown }
export type HostFunctions = (inst: RustAuthorityInstance, req: RustRequestFacts) => Record<string, (...args: unknown[]) => unknown>;
export interface RustAuthorityInstance {
  hostId: string;
  disposed: boolean;
  options: { mailAccountGuard?: (deviceId: string) => unknown; cancelInvocationRun?: unknown; oneSecure?: unknown; intentJudgeAckBoundMs?: number;
    domainAccountAdmission?: (deviceId: string) => unknown; companionAccountBinding?: (deviceId: string) => unknown;
    revokeDevice?: (deviceId: string, cause?: never) => unknown; mobilePush?: { register(params: unknown, context: unknown): unknown; unregister(params: unknown, context: unknown): unknown };
    nativeToolApprovals?: { has(id: string): boolean; list(): unknown; resolve(context: unknown, id: string, decision: string): unknown } };
  hasGoalControl: boolean;
  agentMail: Record<string, (...args: unknown[]) => unknown>;
  hubMarket: Record<string, (...args: unknown[]) => unknown>;
  cloudAgentActions: Record<string, unknown>;
  workspaceV2: () => Record<string, unknown>;
  buildV2: Record<string, unknown>;
  projectFilePreviews: Record<string, unknown>;
  phoneTools: Record<string, unknown>;
  attachmentUploads?: Record<string, unknown>;
  /** The authority's one legacy transfers object (built on first call) and whether it is built already. */
  legacyVideoTransfers?: () => unknown;
  hasLegacyVideoTransfers?: boolean;
  /** build.active / build.status / build.cancel: the authority's run table, reached through three methods. */
  buildRunHost?: { buildActiveRunId(deviceId: string): unknown; buildRunView(runId: string, deviceId: string): unknown; cancelBuildRun(runId: string, deviceId: string): unknown };
  projectSnapshot(full: boolean): Promise<unknown>;
  deviceConnectionIds: Map<string, Set<string>>;
  emit(event: unknown): void;
  scheduleSnapshotUpdated(id?: string): void;
  verdicts: Map<string, unknown>;
}

type Fn = (...args: unknown[]) => unknown;

/** The real function behind a question: the table above, or a method of the mail / hub-market services (class instances: methods live on the prototype). */
/** What one request holds between its questions: the diagnostics bracket of a timed read and the admission object a proof opened. */
interface RequestState { deviceId?: unknown; stage?: (name: string) => void; admission?: { assertCurrent?: () => unknown } | null; settle?: { ok: (v: unknown) => void; err: (e: unknown) => void }; bracket?: Promise<unknown> }

function resolveQuestion(fns: Record<string, Fn>, inst: RustAuthorityInstance, question: string, state: RequestState): Fn | null {
  // the authority's own members (never in the services table)
  if (question === "withMobileRequestTiming") {
    // the real diagnostics bracket (request-timing.ts) stays open until the request settles; the work it wraps is the rest of this request
    return (method) => {
      const gate = new Promise<unknown>((resolve, reject) => { state.settle = { ok: resolve, err: reject }; });
      state.bracket = withMobileRequestTiming(String(method), async (stage) => { state.stage = stage; return gate; });
      state.bracket.catch(() => {});
    };
  }
  if (question === "mobileRequestStage") return (name) => { state.stage?.(String(name)); };
  // `await this.options.domainAccountAdmission?.(deviceId)` answers an object with a method: the object stays here, the answer says whether there is one
  if (question === "options.domainAccountAdmission") return async (deviceId) => { const a = await inst.options.domainAccountAdmission?.(deviceId as string); state.admission = a as RequestState["admission"]; return a ? true : a; };
  if (question === "admission.assertCurrent") return () => state.admission?.assertCurrent?.();
  if (question === "options.companionAccountBinding") return (deviceId) => inst.options.companionAccountBinding?.(deviceId as string);
  if (question === "options.revokeDevice") return (id, reason) => (inst.options.revokeDevice as ((id: string, cause: unknown) => unknown) | undefined)?.(id as string, reason);
  if (question === "options.mobilePush.register") return (p, c) => inst.options.mobilePush?.register(p, c);
  if (question === "options.mobilePush.unregister") return (p, c) => inst.options.mobilePush?.unregister(p, c);
  if (question === "options.nativeToolApprovals.has") return (id) => inst.options.nativeToolApprovals?.has(id as string);
  if (question === "options.nativeToolApprovals.list") return () => inst.options.nativeToolApprovals?.list();
  // `this.phoneTools.revoke((binding) => binding.deviceId === context.deviceId)`: the predicate is built here from the request's own device
  if (question === "phoneTools.revoke") return () => (inst.phoneTools as { revoke(match: (binding: { deviceId?: unknown }) => boolean): unknown }).revoke((binding) => binding.deviceId === state.deviceId);
  if (question === "projectSnapshot") return (full) => inst.projectSnapshot(full as boolean);
  if (question === "emit") return (event) => inst.emit(event);
  if (question === "scheduleSnapshotUpdated") return (...a) => inst.scheduleSnapshotUpdated(a[0] as string | undefined);
  if (question === "mailAccountGuard") return (deviceId) => inst.options.mailAccountGuard?.(deviceId as string);
  if ((question === "buildActiveRunId" || question === "buildRunView" || question === "cancelBuildRun") && inst.buildRunHost) { const host = inst.buildRunHost; return (...a) => (host[question] as Fn)(...a); }
  // chat.file.* / legacy.video.*: the authority's own transfers object (`new` is its build-once, then each method is a call on it)
  if (question === "LegacyChatVideoTransfers new") return () => { inst.legacyVideoTransfers?.(); return null; };
  if (question.startsWith("LegacyChatVideoTransfers#.") && inst.legacyVideoTransfers) {
    const member = question.slice("LegacyChatVideoTransfers#.".length);
    return (...a) => { const target = inst.legacyVideoTransfers!() as Record<string, unknown>; const method = target[member]; if (typeof method !== "function") throw new RustAuthorityUnknownQuestion(question); return (method as Fn).apply(target, a); };
  }
  const own = Object.prototype.hasOwnProperty.call(fns, question) ? fns[question] : undefined;
  if (own) return own;
  if (question === "workspaceV2.read" || question === "workspaceV2.command") { const op = question.slice("workspaceV2.".length); return (...a) => (inst.workspaceV2() as Record<string, Fn>)[op](...a); }
  for (const [prefix, target] of [["agentMail.", inst.agentMail], ["hubMarket.", inst.hubMarket], ["cloudAgentActions.", inst.cloudAgentActions], ["buildV2.", inst.buildV2], ["projectFilePreviews.", inst.projectFilePreviews], ["phoneTools.", inst.phoneTools], ["attachmentUploads.", inst.attachmentUploads ?? {}]] as const) {
    if (!question.startsWith(prefix)) continue;
    const member = question.slice(prefix.length);
    const method = (target as Record<string, unknown>)[member];
    if (typeof method === "function") return (...a) => (method as Fn).apply(target, a);
  }
  return null;
}

/** Exposed for tests: a question the table lacks fails the request (never a silent undefined). */
export class RustAuthorityUnknownQuestion extends Error { constructor(question: string) { super(`authority question not wired: ${question}`); this.name = "RustAuthorityUnknownQuestion"; } }
/** A failure after at least one real service ran: the request must not run again through TypeScript. */
export class RustAuthorityAfterEffects extends Error { constructor(cause: string) { super(cause); this.name = "RustAuthorityAfterEffects"; } }

const FALLBACK = Symbol("authority-ts-path");

function encodeThrown(error: unknown): { t: string } {
  const e = error as { name?: unknown; message?: unknown; code?: unknown; detail?: unknown; refusal?: unknown } | null;
  const name = typeof e?.name === "string" ? e.name : "Error";
  let text = `${name}: ${typeof e?.message === "string" ? e.message : String(error)}`;
  const code = typeof e?.code === "string" ? e.code : undefined;
  if (code !== undefined || name === "OwnerCloudActionError") text += `\0${code ?? ""}`;
  if (name === "OwnerCloudActionError") text += `\0${JSON.stringify({ detail: e?.detail, refusal: e?.refusal })}`;
  return { t: text };
}

const ANSWERED_ALREADY: ReadonlySet<string> = new Set(["Browser approval is no longer pending", "Decision is no longer pending", "Decision is stale, snoozed, or no longer pending"]);
async function rebuildError(err: { name: string; message: string; code?: unknown; refusal?: boolean; owner?: { detail?: string; refusal?: object } }): Promise<Error> {
  // The core says these three as plain sentences; the phone would only hear "Desktop rejected the request" for a question or approval
  // that was answered on the computer a moment earlier.
  if (ANSWERED_ALREADY.has(err.message)) return new MobileBridgeRefusal("approval_no_longer_pending", "This question or approval was already answered or has ended.");
  if (err.refusal) return new MobileBridgeRefusal(err.code as ConstructorParameters<typeof MobileBridgeRefusal>[0], err.message);
  let e: Error;
  if (err.name === "OwnerCloudActionError") e = new (await import("../marketplace/mcp-source")).OwnerCloudActionError(String(err.code ?? ""), err.owner?.detail, err.owner?.refusal as Record<string, unknown>);
  else if (err.name === "TypeError") e = new TypeError(err.message);
  else { e = new Error(err.message); if (err.name !== "Error") e.name = err.name; }
  if (err.code !== undefined && err.name !== "OwnerCloudActionError") (e as { code?: unknown }).code = err.code;
  return e;
}

/** `deviceConnectionIds.get(context.deviceId)?.has(context.connectionId)`: the phone connection the request came in on is still live. */
function connectionLive(inst: RustAuthorityInstance, context: unknown): boolean {
  const c = context as { deviceId?: string; connectionId?: string } | null;
  return !!c && typeof c === "object" && inst.deviceConnectionIds.get(c.deviceId as string)?.has(c.connectionId as string) === true;
}

const toArg = (a: unknown): unknown => (a === null ? undefined : a);

async function run(core: RustCore, inst: RustAuthorityInstance, request: unknown, context: unknown, hostFns: HostFunctions | undefined): Promise<unknown> {
  const state: RequestState = { deviceId: (context as { deviceId?: unknown } | null)?.deviceId };
  try {
    const value = await loop(core, inst, request, context, hostFns, state);
    state.settle?.ok(value);
    return value;
  } catch (error) {
    state.settle?.err(error);
    throw error;
  } finally {
    await state.bracket?.catch(() => {});
  }
}

async function loop(core: RustCore, inst: RustAuthorityInstance, request: unknown, context: unknown, hostFns: HostFunctions | undefined, state: RequestState): Promise<unknown> {
  const req: RustRequestFacts = { params: (request as { params?: unknown } | null)?.params, context };
  const fns = hostFns ? hostFns(inst, req) : (await import("./authority-rust-host")).realHostFunctions(inst, req);
  const answers: unknown[] = [];
  const cfg = {
    hostId: inst.hostId, disposed: inst.disposed, hasMailGuard: !!inst.options.mailAccountGuard, hasCancel: !!inst.options.cancelInvocationRun,
    hasOneSecure: !!inst.options.oneSecure, hasAdmission: !!inst.options.domainAccountAdmission, hasRevokeDevice: !!inst.options.revokeDevice, hasMobilePush: !!inst.options.mobilePush, hasNativeApprovals: !!inst.options.nativeToolApprovals, hasCompanion: !!inst.options.companionAccountBinding, hasGoalControl: inst.hasGoalControl, hasLegacyTransfers: inst.hasLegacyVideoTransfers === true, hasCloudRead: typeof inst.cloudAgentActions.readMyFiles === "function", connectionLive: connectionLive(inst, context), nodeEnv: process.env.NODE_ENV,
    devBootstrapEnv: process.env.AGENTLAS_MOBILE_BRIDGE_DEV_BOOTSTRAP, ackBound: inst.options.intentJudgeAckBoundMs ?? 8000,
  };
  const verdicts = [...inst.verdicts.entries()];
  const platform = process.platform === "darwin" ? "macos" : process.platform === "win32" ? "windows" : "linux";
  for (;;) {
    let reply: { e?: string; need?: [string, unknown[]]; done?: { ok?: string; err?: { name: string; message: string; code?: unknown; refusal?: boolean; owner?: { detail?: string; refusal?: object } } }; verdicts?: [string, unknown][] };
    try {
      reply = JSON.parse(core.bridgeAuthority(JSON.stringify({ cfg, verdicts, request, context, platform, nowMs: Date.now(), answers })));
    } catch (error) {
      if (answers.length === 0) return FALLBACK;
      throw new RustAuthorityAfterEffects(`authority Rust call failed after ${answers.length} host answers: ${(error as Error)?.message ?? error}`);
    }
    if (typeof reply.e === "string") {
      if (answers.length === 0) return FALLBACK;
      throw new RustAuthorityAfterEffects(reply.e);
    }
    if (reply.need) {
      const [question, args] = reply.need;
      const fn = resolveQuestion(fns, inst, question, state);
      if (!fn) {
        if (answers.length === 0) return FALLBACK;
        throw new RustAuthorityUnknownQuestion(question);
      }
      try {
        const value = await fn(...args.map(toArg));
        answers.push(value === undefined ? { u: 1 } : { v: value });
      } catch (error) { answers.push(encodeThrown(error)); }
      continue;
    }
    const done = reply.done ?? {};
    inst.verdicts.clear();
    for (const [k, v] of reply.verdicts ?? []) inst.verdicts.set(k, v);
    if (done.err) throw await rebuildError(done.err);
    return JSON.parse(done.ok ?? "null");
  }
}

/** `{ handled: true, value }` (or a thrown error) when Rust answered; `{ handled: false }` = run the TypeScript path. */
export async function rustAuthorityRequest(inst: RustAuthorityInstance, request: { method?: unknown }, context: unknown, hostFns?: HostFunctions): Promise<{ handled: boolean; value?: unknown }> {
  if (typeof request?.method !== "string" || !WIRED.has(request.method)) return { handled: false };
  const out = await rustCallExclusive<Promise<unknown> | typeof FALLBACK>("bridge", "authorityRequest",
    () => FALLBACK, (core) => run(core, inst, request, context, hostFns));
  const value = await out;
  return value === FALLBACK ? { handled: false } : { handled: true, value };
}
