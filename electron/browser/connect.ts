// Browser 기능 핸들러 (메인 프로세스).
//
// 범용 브라우저 조작(agentlas-browser CDP)을 위한: 사이트 목록, 전용 프로필 로그인,
// 세션 상태, 되돌릴 수 없는 행동 승인 게이트(경량 바텀시트), 날짜별 사용 로그.
//
// 보안: 사이트 비밀번호를 받거나 자동 입력하지 않는다. 로그인은 제공자 페이지에서 사용자가 직접 한다.
// 승인 게이트: 결제(payment)는 매번 확인. 그 외는 "한 번만 / 항상 승인 / 거부", always만 기억.
import { spawn } from "node:child_process";
import { createOwnedChildDrain } from "../runtime/owned-child-drain";
import { randomUUID } from "node:crypto";
import { probeBrowserSession } from "./session-probe";
import { signInUrlFor } from "./login-wall";
import { AUTOMATION_PROFILE_FLAGS } from "./automation-profile-flags";
import {
  acquireBrowserCdpLease,
  browserCdpProfilePath,
  browserCdpPort,
  browserCdpPortReady,
  ensureBrowserCdpProfilePrivate,
  reconcileBrowserCdpOwnerWithRetry,
  releaseBrowserCdpLease,
  resolveChromeExe,
  scheduleBrowserCdpGuardian,
  scheduleBrowserCdpIdleShutdown,
  withBrowserCdpMaintenance,
  type BrowserCdpLease,
  type BrowserCdpOwnership,
} from "../mcp-tools/browser-cdp-launcher";
import { onHostShutdown } from "../host-lifecycle";
import {
  listBrowserSites,
  upsertBrowserSite,
  deleteBrowserSite,
  setBrowserSession,
  getBrowserPermission,
  setBrowserPermission,
  revokeBrowserPermission,
  listBrowserPermissions,
  logBrowserAction,
  listBrowserActionLogs,
  normalizeSite,
  type BrowserSiteRow,
  type BrowserActionLogRow,
  type BrowserPermissionDecision,
} from "../store/browser-vault";
import { isChatAlwaysApproved, isChatAlwaysApprovedByOwner } from "../store/capability-grants";
import { currentUiLocale } from "../ui-locale";
import type { BrowserApprovalRequestEvent } from "../../shared/types";
import { waitingForPerson } from "../runtime/run-slot-lease";

export type {
  BrowserSiteRow,
  BrowserActionLogRow,
  BrowserPermissionDecision,
} from "../store/browser-vault";

const APPROVAL_CHANNEL = "browser:approvalRequest";
const DEFAULT_APPROVAL_TIMEOUT_MS = 120_000;
const LOGIN_ENTRY = new Map([
  ["drive.google.com", "https://drive.google.com/drive/my-drive"],
  ["mail.google.com", "https://mail.google.com/mail/"],
  ["github.com", signInUrlFor("github.com")],
]);

/**
 * How long a run stands still for an unanswered script card, and how long the card itself stays. A person who is there answers fast (420 answers
 * on the owner's machine: half within 4 s, 96 % within 20 s); the 103 that nobody answered each held the whole run for the full 120 s.
 */
const UNANSWERED_HOLD_MS = 20_000;
/** Another card of the same run is already left unanswered: nobody is there just now, and each new card only gets a moment. */
const NOBODY_THERE_HOLD_MS = 3_000;
const KEPT_CARD_MS = 10 * 60_000;

function configuredApprovalTimeoutMs(): number | null {
  const configured = Number(process.env.AGENTLAS_BROWSER_APPROVAL_TIMEOUT_MS);
  return Number.isFinite(configured) && configured >= 10 ? configured : null;
}
function approvalTimeoutMs(): number { return configuredApprovalTimeoutMs() ?? DEFAULT_APPROVAL_TIMEOUT_MS; }
/** A deadline somebody set bounds every wait here too. */
function shortened(ms: number): number { return Math.min(ms, configuredApprovalTimeoutMs() ?? ms); }

// ── 상태 ───────────────────────────────────────────────────────
export interface BrowserStatus {
  chromeFound: boolean;
  chromePath: string | null;
  profilePath: string;
  cdpPort: number;
}

export function getBrowserStatus(): BrowserStatus {
  const exe = resolveChromeExe();
  return {
    chromeFound: Boolean(exe),
    chromePath: exe,
    profilePath: browserCdpProfilePath(),
    cdpPort: browserCdpPort(),
  };
}

// ── 볼트 CRUD ──────────────────────────────────────────────────
export async function browserListSites(): Promise<BrowserSiteRow[]> {
  return listBrowserSites();
}

export async function browserSaveSite(input: {
  site: string;
  label?: string | null;
  username?: string | null;
}): Promise<BrowserSiteRow> {
  const row = await upsertBrowserSite(input);
  logBrowserAction({ site: row.site, action: "vault.save", result: "ok" });
  return row;
}

export async function browserDeleteSite(site: string): Promise<{ ok: true }> {
  await deleteBrowserSite(site);
  logBrowserAction({ site, action: "vault.delete", result: "ok" });
  return { ok: true };
}

// ── 전용 프로필 로그인 창 ───────────────────────────────────────
// 전용 CDP 프로필로 크롬 창을 headful 로 열어(MCP 없이) 사용자가 직접 로그인하게 한다.
// 세션 저장은 실제 인증 화면 확인 후 기록한다(쿠키는 전용 프로필에 영속).
const openLoginChildren = new Map<string, ReturnType<typeof spawn>>();
type BrowserOpenLoginResult = { ok: boolean; error?: string };
const openLoginFlights = new Map<string, Promise<BrowserOpenLoginResult>>();
const openLoginLeases = new Map<string, { lease: BrowserCdpLease; timer: NodeJS.Timeout }>();
let openLoginQueue: Promise<void> = Promise.resolve();

function releaseBrowserLoginLease(site: string): void {
  const active = openLoginLeases.get(site);
  if (!active) return;
  openLoginLeases.delete(site);
  clearTimeout(active.timer);
  releaseBrowserCdpLease(active.lease);
}

function holdBrowserLoginLease(site: string, lease: BrowserCdpLease): void {
  releaseBrowserLoginLease(site);
  const configured = Number(process.env.AGENTLAS_BROWSER_LOGIN_LEASE_MS);
  const timeoutMs = Number.isFinite(configured)
    ? Math.max(30_000, Math.min(30 * 60_000, Math.trunc(configured)))
    : 15 * 60_000;
  const timer = setTimeout(() => releaseBrowserLoginLease(site), timeoutMs);
  timer.unref();
  openLoginLeases.set(site, { lease, timer });
}

onHostShutdown(() => {
  for (const active of openLoginLeases.values()) {
    clearTimeout(active.timer);
    releaseBrowserCdpLease(active.lease, { scheduleShutdown: false });
  }
  openLoginLeases.clear();
  scheduleBrowserCdpIdleShutdown();
});

function ownershipReasonCode(reason: string): string {
  const known = new Set([
    "no-listener",
    "ambiguous-listeners",
    "listener-command-mismatch",
    "verified-dedicated-listener",
    "listener-and-marker-match",
    "not-inspected",
    "listener-not-ready",
  ]);
  if (known.has(reason)) return reason;
  if (reason.startsWith("adoption-race:")) {
    const nested = reason.slice("adoption-race:".length);
    return known.has(nested) ? `adoption-race:${nested}` : "adoption-race:inspection-error";
  }
  return "inspection-error";
}

async function stopUnverifiedLoginChild(drain: ReturnType<typeof createOwnedChildDrain>): Promise<void> {
  // Only the original spawn handle; never a listener-selected or foreign PID.
  await drain.stop({ forceAfterMs: 2_000 });
}

export function browserLoginArgs(profile: string, url: string): string[] {
  return [
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${browserCdpPort()}`,
    "--remote-debugging-address=127.0.0.1",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-session-crashed-bubble",
    ...AUTOMATION_PROFILE_FLAGS,
    // Same stability flags as the CDP launcher so a login window opened on the
    // shared dedicated profile does not later crash the automation's browser.
    "--disable-component-update",
    "--disable-background-networking",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
    "--disable-background-timer-throttling",
    "--new-window",
    url,
  ];
}

/**
 * Keep profile ownership inspection and Chrome hand-off serial. Repeated clicks
 * for the same site share one result; different sites wait a few milliseconds
 * instead of racing lsof/marker snapshots and spawning overlapping windows.
 */
export function browserOpenLogin(site: string): Promise<BrowserOpenLoginResult> {
  const norm = normalizeSite(site);
  if (!norm) {
    return Promise.resolve({ ok: false, error: "A valid HTTP(S) site address is required." });
  }
  const active = openLoginFlights.get(norm);
  if (active) return active;
  const flight = openLoginQueue.then(() => browserOpenLoginOnce(norm));
  openLoginQueue = flight.then(() => undefined, () => undefined);
  openLoginFlights.set(norm, flight);
  void flight.then(
    () => { if (openLoginFlights.get(norm) === flight) openLoginFlights.delete(norm); },
    () => { if (openLoginFlights.get(norm) === flight) openLoginFlights.delete(norm); },
  );
  return flight;
}

async function browserOpenLoginOnce(site: string): Promise<BrowserOpenLoginResult> {
  const norm = normalizeSite(site);
  const exe = resolveChromeExe();
  if (!exe) return { ok: false, error: currentUiLocale() === "ko" ? "Agentlas 전용 브라우저 런타임이 없습니다. Agentlas를 다시 설치해 주세요." : "The Agentlas browser runtime is missing. Reinstall Agentlas." };
  let browserLease: BrowserCdpLease | null = null;
  let leaseRetained = false;
  const url = LOGIN_ENTRY.get(norm) ?? `https://${norm}`;
  const profile = ensureBrowserCdpProfilePrivate();
  let observedOwnership: BrowserCdpOwnership | null = null;
  try {
    await withBrowserCdpMaintenance(async () => {
    const portInUse = await browserCdpPortReady();
    const existingOwnership = portInUse ? await reconcileBrowserCdpOwnerWithRetry() : null;
    observedOwnership = existingOwnership;
    if (existingOwnership && existingOwnership.state !== "owned") {
      logBrowserAction({
        site: norm,
        action: "session.login_window_blocked",
        target: url,
        result: "blocked",
        meta: {
          state: existingOwnership.state,
          reasonCode: ownershipReasonCode(existingOwnership.reason),
          pid: existingOwnership.pid,
          port: browserCdpPort(),
        },
      });
      throw new Error(existingOwnership.state === "foreign"
        ? `CDP port ${browserCdpPort()} is occupied by a browser outside the Agentlas dedicated profile (${existingOwnership.reason}).`
        : `Agentlas could not verify the dedicated browser on CDP port ${browserCdpPort()} yet (${existingOwnership.reason}). Please try again.`);
    }
    const child = spawn(
      exe,
      browserLoginArgs(profile, url),
      { detached: true, stdio: "ignore" },
    );
    const childDrain = createOwnedChildDrain(child);
    let spawnError: Error | null = null;
    openLoginChildren.set(norm, child);
    setBrowserSession(norm, "none");
    child.on("error", (error) => {
      spawnError = error;
      openLoginChildren.delete(norm);
      releaseBrowserLoginLease(norm);
    });
    child.on("exit", (code, signal) => {
      // Chrome can hand the URL to an already-running shared-profile process
      // and immediately exit. Process exit is therefore never login proof.
      // Only browserMarkSession(), triggered by the explicit UI button, may
      // mark the session valid.
      logBrowserAction({
        site: norm,
        action: "session.login_window_closed",
        result: code === 0 ? "closed" : `closed:${code ?? signal ?? "unknown"}`,
      });
      openLoginChildren.delete(norm);
    });
    child.unref();
    if (!portInUse) {
      let ready = false;
      let lastOwnershipReason = "listener-not-ready";
      for (let attempt = 0; attempt < 40 && !spawnError; attempt += 1) {
        if (await browserCdpPortReady()) {
          const ownership = await reconcileBrowserCdpOwnerWithRetry({ attempts: 2, delayMs: 50 });
          observedOwnership = ownership;
          lastOwnershipReason = ownership.reason;
          if (ownership.state === "owned") {
            ready = true;
            break;
          }
          if (ownership.state === "foreign") {
            await stopUnverifiedLoginChild(childDrain);
            throw new Error(`Chrome CDP listener ownership could not be verified (${ownership.reason}).`);
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      if (spawnError) { await stopUnverifiedLoginChild(childDrain); throw spawnError; }
      if (!ready) {
        await stopUnverifiedLoginChild(childDrain);
        throw new Error(`Chrome CDP listener ownership could not be verified (${lastOwnershipReason}).`);
      }
    }
    });
    const ownershipAfterOpen = observedOwnership as BrowserCdpOwnership | null;
    if (ownershipAfterOpen?.state === "owned" && ownershipAfterOpen.pid) {
      scheduleBrowserCdpGuardian(ownershipAfterOpen.pid);
    }
    browserLease = await acquireBrowserCdpLease("login").catch(() => null);
    if (!browserLease) {
      return { ok: false, error: "Agentlas could not reserve the dedicated browser." };
    }
    logBrowserAction({ site: norm, action: "session.login_window", target: url, result: "opened" });
    holdBrowserLoginLease(norm, browserLease);
    leaseRetained = true;
    return { ok: true };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    const ownershipForLog = observedOwnership as BrowserCdpOwnership | null;
    logBrowserAction({
      site: norm,
      action: "session.login_window_failed",
      target: url,
      result: "blocked",
      meta: {
        state: ownershipForLog?.state ?? "spawn-error",
        reasonCode: ownershipForLog
          ? ownershipReasonCode(ownershipForLog.reason)
          : "spawn-error",
        pid: ownershipForLog?.pid ?? null,
        port: browserCdpPort(),
      },
    });
    return { ok: false, error };
  } finally {
    if (!leaseRetained) releaseBrowserCdpLease(browserLease);
  }
}

/** Mark valid only after the dedicated browser shows authenticated account UI. */
export async function browserMarkSession(site: string, status: "valid" | "expired" | "none"): Promise<{ ok: boolean; error?: string }> {
  const norm = normalizeSite(site);
  if (status === "valid") {
    const probe = await probeBrowserSession(norm);
    if (probe.state !== "signed-in") {
      if (probe.state === "signed-out") setBrowserSession(norm, "none");
      logBrowserAction({ site: norm, action: "session.verify", result: probe.state, meta: { reasonCode: probe.reasonCode ?? "authentication-unconfirmed", evidence: probe.evidence } });
      return { ok: false, error: currentUiLocale() === "ko" ? "전용 브라우저에서 로그인을 확인하지 못했습니다. 열린 창에서 로그인한 뒤 다시 확인해 주세요." : "Could not confirm sign-in in the dedicated browser. Sign in in the open window, then check again." };
    }
  }
  setBrowserSession(norm, status);
  logBrowserAction({ site: norm, action: "session.mark", result: status });
  releaseBrowserLoginLease(norm);
  return { ok: true };
}

// ── 권한(승인 기억) ────────────────────────────────────────────
export function browserListPermissions() {
  return listBrowserPermissions();
}

export function browserRevokePermission(site: string, actionType: string): { ok: true } {
  revokeBrowserPermission(site, actionType);
  return { ok: true };
}

// ── 승인 게이트 ────────────────────────────────────────────────
export interface BrowserApprovalRequest {
  site: string;
  actionType: string; // "send" | "publish" | "delete" | "payment" | ...
  summary: string; // 사람이 읽을 한 줄(무엇을 하려는지)
  target?: string;
}
export interface BrowserApprovalOptions {
  signal?: AbortSignal;
  owner?: BrowserApprovalRequestEvent["owner"];
  permission?: "read" | "write" | "full";
  /** Main-authored run policy; never accepted from an approval request body. */
  unattended?: boolean;
  /**
   * The run may go on while this card stays (script cards only). `run` names the live run grant, `exact` the very call: page, tool and
   * arguments. A late yes counts once, for that call in that run; `signal` ends the card and the yes with the run.
   */
  keep?: { run: string; exact: string; signal: AbortSignal;
    /** Called when a card is opened with this grant; what it returns is called when that card ends (the grant is watched that long). */
    retain?: () => (() => void) };
}
/** "unanswered": the card is still there, the run goes on without the action. */
export type BrowserApprovalResult = "approved" | "denied" | "cancelled" | "expired" | "required" | "unanswered";

interface PendingApproval {
  resolve: (v: BrowserPermissionDecision | "timeout" | "cancelled") => void;
  timer: NodeJS.Timeout;
  request: BrowserApprovalLifecycleRequest;
}
const pendingApprovals = new Map<string, PendingApproval>();

export interface BrowserApprovalLifecycleRequest {
  requestId: string;
  owner: BrowserApprovalRequestEvent["owner"];
  site: string;
  actionType: string;
  summary: string;
  target: string | null;
  allowAlways: boolean;
  createdAt: number;
  expiresAt: number;
}

export type BrowserApprovalLifecycleEvent =
  | ({ status: "pending" } & BrowserApprovalLifecycleRequest)
  | {
      status: "resolved" | "expired" | "cancelled";
      requestId: string;
      decision?: BrowserPermissionDecision;
    };

const approvalLifecycleListeners = new Set<(event: BrowserApprovalLifecycleEvent) => void>();

/** DESKTOP_MOBILE_BRIDGE: renderer and authenticated phones observe one approval lifecycle. */
export function onBrowserApprovalLifecycle(
  listener: (event: BrowserApprovalLifecycleEvent) => void,
): () => void {
  approvalLifecycleListeners.add(listener);
  return () => approvalLifecycleListeners.delete(listener);
}

/**
 * Reconnect baseline for trusted projections. Returns copies so a consumer
 * cannot mutate the fail-closed approval queue or its timers.
 */
export function listPendingBrowserApprovals(now = Date.now()): BrowserApprovalLifecycleRequest[] {
  return [...pendingApprovals.values()]
    .map((pending) => pending.request)
    .filter((request) => request.expiresAt > now)
    .map((request) => ({ ...request }));
}

function emitApprovalLifecycle(event: BrowserApprovalLifecycleEvent): void {
  for (const listener of approvalLifecycleListeners) {
    try {
      listener(event);
    } catch {
      // Approval authority must remain fail-closed even if a projection drops.
    }
  }
}

function emitToRenderer(channel: string, payload: unknown): void {
  let windows: Array<{
    isDestroyed: () => boolean;
    webContents: { send: (channel: string, payload: unknown) => void };
  }>;
  try {
    // The packaged daemon projects browser approvals to trusted phones but has
    // no Electron renderer. Delay the optional desktop surface lookup so that
    // importing the shared approval registry remains headless-safe.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const electron = require("electron") as {
      BrowserWindow?: { getAllWindows?: () => typeof windows };
    };
    windows = electron.BrowserWindow?.getAllWindows?.() ?? [];
  } catch {
    return;
  }
  for (const w of windows) {
    if (!w.isDestroyed()) {
      try {
        w.webContents.send(channel, payload);
      } catch {
        /* noop */
      }
    }
  }
}

/**
 *
 * 시작할 때 굳지만 이 허락은 대화의 **지금** 사실이라, 승인 시점마다 DB 에서 다시 읽는다 —
 * 목표 루프처럼 오래 도는 실행 도중에 켠 허락도 바로 적용된다.
 */
function chatAlwaysApproved(owner: BrowserApprovalOptions["owner"], ownerAnswerOnly = false): boolean {
  const chatId = owner?.chatId;
  if (typeof chatId !== "string" || !chatId) return false;
  try {
    return ownerAnswerOnly ? isChatAlwaysApprovedByOwner(chatId) : isChatAlwaysApproved(chatId);
  } catch {
    return false; // 원장을 못 읽으면 허락이 없는 것으로 본다(묻는 쪽으로 닫힘).
  }
}

/**
 * 되돌릴 수 없는 브라우저 행동 전에 호출. 저장된 권한을 먼저 보고, 없으면 경량 바텀시트를
 * renderer 로 띄워 사용자 결정을 기다린다.
 *  - 결제(payment)/임의코드(unsafe-code): 사이트 단위 승인은 기억하지 않는다. 단 명시 "거부"는 기억.
 *
 *    "항상허용 전체권한인데도 계속 승인요청에 이번만 허용"). 결제는 그래도 매번 묻는다 — 유료 작업만
 *
 *  - always: 즉시 approved(스킵). deny: 즉시 denied.
 *  - once/신규: 바텀시트 → 결과. always/deny면 기억.
 */
export async function browserRequestApproval(
  req: BrowserApprovalRequest,
  options: BrowserApprovalOptions = {},
): Promise<BrowserApprovalResult> {
  const site = normalizeSite(req.site);
  if (!site) {
    logBrowserAction({
      action: req.actionType,
      target: req.target,
      result: "denied",
      approval: "invalid-site",
    });
    return "denied";
  }
  if (options.signal?.aborted) {
    logBrowserAction({
      site,
      action: req.actionType,
      target: req.target,
      result: "cancelled",
      approval: "caller-cancelled",
    });
    return "cancelled";
  }
  const stored = getBrowserPermission(site, req.actionType);
  if (stored === "always") {
    logBrowserAction({ site, action: req.actionType, target: req.target, result: "auto", approval: "always" });
    return "approved";
  }
  const askOverDeny = stored === "deny" && options.permission === "full";
  if (stored === "deny" && !askOverDeny) {
    logBrowserAction({ site, action: req.actionType, target: req.target, result: "blocked", approval: "deny" });
    return "denied";
  }
  // Full access skips the sheet too, except for a payment: a paid action always stops and asks
  // The one approval rule (runtime/approval-rule.ts): a browser delete / publish / send is asked the first time and remembered on
  // "always allow" in read and write runs; full access asks money only, and a run nobody can answer (an
  // automation) keeps its approval from creation.
  const cardFirst = (req.actionType === "send" || req.actionType === "publish" || req.actionType === "delete")
    && options.unattended !== true && options.permission !== "full";
  if (options.permission === "full" && !askOverDeny && req.actionType !== "payment" && !cardFirst) {
    logBrowserAction({ site, action: req.actionType, target: req.target, result: "auto", approval: "run-full-access" });
    return "approved";
  }
  if (!askOverDeny && req.actionType !== "payment" && chatAlwaysApproved(options.owner, cardFirst)) {
    logBrowserAction({ site, action: req.actionType, target: req.target, result: "auto", approval: "chat-always" });
    return "approved";
  }

  // The person is driving this desktop and asked for the action. Ordinary
  // browser control (navigate/click/type/read) auto-approves so automation never
  // dead-ends waiting on an approval sheet that may not even be on screen. Only
  // genuinely irreversible external actions — a payment, or browser-run unsafe
  // code — still ask for an explicit nod.
  if (!askOverDeny && req.actionType !== "payment" && req.actionType !== "unsafe-code" && !cardFirst) {
    logBrowserAction({ site, action: req.actionType, target: req.target, result: "auto", approval: "user-driven" });
    return "approved";
  }

  // A background run cannot answer a foreground approval sheet. Preserve all
  // existing authorization/denial paths above, but do not create a timer or UI
  // request when this action still needs an explicit owner decision.
  if (options.unattended === true) {
    logBrowserAction({ site, action: req.actionType, target: req.target, result: "blocked", approval: "unattended-approval-required" });
    return "required";
  }

  if (options.keep && req.actionType === "unsafe-code") return askAndKeep(site, req, options, options.keep);

  const requestId = randomUUID();
  const timeoutMs = approvalTimeoutMs();
  let abortListener: (() => void) | null = null;
  const decision = await waitingForPerson(new Promise<BrowserPermissionDecision | "timeout" | "cancelled">((resolve) => {
    const createdAt = Date.now();
    const request: BrowserApprovalLifecycleRequest = {
      requestId,
      owner: options.owner ?? null,
      site,
      actionType: req.actionType,
      summary: req.summary,
      target: req.target ?? null,
      createdAt,
      expiresAt: createdAt + timeoutMs,
      // 위 자동승인 가드를 통과해 여기 오는 건 payment/unsafe-code(와 삭제·게시·전송의 첫 확인)뿐이다. 그래서 예전의
      // `actionType !== "payment" && !== "unsafe-code"` 식은 항상 false인 죽은 조건이었다.
      // 이 둘은 승인을 기억해선 안 되므로(결제는 매번 확인) "항상 승인"을 제공하지 않는다 —
      // 시트에는 [한 번만]/[거부]만 뜬다. 거부는 store에 남아 다음부터 존중된다.
      // Browser code is remembered like any other action (addendum); only a payment is asked every time.
      allowAlways: req.actionType !== "payment",
    };
    const cancel = () => {
      const pending = pendingApprovals.get(requestId);
      if (!pending) return;
      clearTimeout(pending.timer);
      pendingApprovals.delete(requestId);
      // Reuse the existing renderer channel with an already-expired request so
      // the sheet removes the matching queue item without widening preload IPC.
      emitToRenderer(APPROVAL_CHANNEL, { ...request, expiresAt: 0 });
      emitApprovalLifecycle({ status: "cancelled", requestId });
      resolve("cancelled");
    };
    const timer = setTimeout(() => {
      pendingApprovals.delete(requestId);
      emitToRenderer(APPROVAL_CHANNEL, { ...request, expiresAt: 0 });
      emitApprovalLifecycle({ status: "expired", requestId });
      resolve("timeout"); // 이번 요청만 fail-closed; 영구 deny로 저장하지 않는다.
    }, timeoutMs);
    pendingApprovals.set(requestId, { resolve, timer, request });
    emitToRenderer(APPROVAL_CHANNEL, request);
    emitApprovalLifecycle({ status: "pending", ...request });
    abortListener = cancel;
    options.signal?.addEventListener("abort", cancel, { once: true });
    if (options.signal?.aborted) cancel();
  }), options.signal);
  if (abortListener) options.signal?.removeEventListener("abort", abortListener);

  if (decision === "timeout") {
    logBrowserAction({
      site,
      action: req.actionType,
      target: req.target,
      result: "denied",
      approval: "timeout",
    });
    return "expired";
  }
  if (decision === "cancelled") {
    logBrowserAction({
      site,
      action: req.actionType,
      target: req.target,
      result: "cancelled",
      approval: "caller-cancelled",
    });
    return "cancelled";
  }

  if (decision !== "deny" && options.signal?.aborted) {
    logBrowserAction({
      site,
      action: req.actionType,
      target: req.target,
      result: "cancelled",
      approval: "cancelled-after-decision",
    });
    return "cancelled";
  }

  // 명시적 결정만 기억(once는 저장 안 됨 — store에서 가드).
  // payment/unsafe-code는 "거부"만 영속된다: 승인 캐시는 금지지만, 사용자가 막은 사이트를
  // 매번 다시 묻지 않기 위해 deny는 남긴다. 취소는 browser:revokePermission.
  setBrowserPermission(site, req.actionType, decision);
  const approved = decision === "always" || decision === "once";
  logBrowserAction({
    site,
    action: req.actionType,
    target: req.target,
    result: approved ? "approved" : "denied",
    approval: decision,
  });
  return approved ? "approved" : "denied";
}

interface KeptCard {
  run: string;
  requestId: string;
  /** Calls of the run that stand still for this card right now. */
  waiting: Set<(answer: BrowserApprovalResult) => void>;
  /** At least one call went on without an answer. */
  left: boolean;
  /** A yes that came after the run went on; the same call uses it up. */
  allowedOnce: boolean;
  end: () => void;
}
const keptCards = new Map<string, KeptCard>();

/**
 * A script card the run does not stand still for. Everything before it (stored decisions, "always allow", full access, unattended runs) is
 * decided as for any other card. Only an answer of the person runs the script: silence never does, and neither does a yes for another call,
 * another page or another run.
 */
async function askAndKeep(
  site: string, req: BrowserApprovalRequest, options: BrowserApprovalOptions, keep: NonNullable<BrowserApprovalOptions["keep"]>,
): Promise<BrowserApprovalResult> {
  const log = (result: string, approval: string): void => logBrowserAction({ site, action: req.actionType, target: req.target, result, approval });
  if (keep.signal.aborted) { log("cancelled", "caller-cancelled"); return "cancelled"; }
  const key = JSON.stringify([keep.run, site, req.actionType, keep.exact]);
  let card = keptCards.get(key);
  if (card?.allowedOnce) { card.end(); log("approved", "once-late"); return "approved"; }
  // Asked again for the same card, the AI has done the rest: it stands still for the full time once more, so an answer that took longer still counts.
  const nobodyThere = !card?.left && [...keptCards.values()].some((other) => other.run === keep.run && other.left && !other.allowedOnce);
  card ??= openKeptCard(key, site, req, options, keep, log);
  const kept = card;
  return waitingForPerson(new Promise<BrowserApprovalResult>((resolve) => {
    const done = (answer: BrowserApprovalResult): void => {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", stopped);
      kept.waiting.delete(done);
      resolve(answer);
    };
    const timer = setTimeout(() => { kept.left = true; log("denied", "unanswered"); done("unanswered"); },
      shortened(nobodyThere ? NOBODY_THERE_HOLD_MS : UNANSWERED_HOLD_MS));
    // The call itself was stopped. A card no call has left behind goes with it, as before.
    const stopped = (): void => { log("cancelled", "caller-cancelled"); done("cancelled"); if (!kept.left && kept.waiting.size === 0) kept.end(); };
    kept.waiting.add(done);
    options.signal?.addEventListener("abort", stopped, { once: true });
    if (options.signal?.aborted) stopped();
  }), options.signal);
}

function openKeptCard(
  key: string, site: string, req: BrowserApprovalRequest, options: BrowserApprovalOptions, keep: NonNullable<BrowserApprovalOptions["keep"]>,
  log: (result: string, approval: string) => void,
): KeptCard {
  const requestId = randomUUID(), createdAt = Date.now(), lastsMs = shortened(KEPT_CARD_MS), release = keep.retain?.();
  const request: BrowserApprovalLifecycleRequest = {
    requestId, owner: options.owner ?? null, site, actionType: req.actionType, summary: req.summary, target: req.target ?? null,
    createdAt, expiresAt: createdAt + lastsMs, allowAlways: true,
  };
  const close = (status: "cancelled" | "expired"): void => {
    if (!pendingApprovals.delete(requestId)) return;
    emitToRenderer(APPROVAL_CHANNEL, { ...request, expiresAt: 0 });
    emitApprovalLifecycle({ status, requestId });
  };
  const answerAll = (answer: BrowserApprovalResult): void => { for (const done of [...card.waiting]) done(answer); };
  const card: KeptCard = { run: keep.run, requestId, waiting: new Set(), left: false, allowedOnce: false, end: () => {
    clearTimeout(timer);
    keep.signal.removeEventListener("abort", runEnded);
    if (keptCards.get(key) === card) keptCards.delete(key);
    close("cancelled");
    release?.();
  } };
  const runEnded = (): void => { answerAll("cancelled"); card.end(); };
  // The end of the card's time also ends an unused late yes.
  const timer = setTimeout(() => {
    if (pendingApprovals.has(requestId)) { log("denied", "timeout"); answerAll("expired"); close("expired"); }
    card.end();
  }, lastsMs);
  pendingApprovals.set(requestId, { timer, request, resolve: (decision) => {
    // browserResolveApproval and "always allow" have already taken the card off the screen.
    if (decision === "timeout" || decision === "cancelled") { answerAll(decision === "timeout" ? "expired" : "cancelled"); card.end(); return; }
    setBrowserPermission(site, req.actionType, decision);
    const approved = decision !== "deny";
    log(approved ? "approved" : "denied", decision);
    const someoneWaits = card.waiting.size > 0;
    answerAll(approved ? "approved" : "denied");
    if (approved && decision === "once" && !someoneWaits) {
      // browserResolveApproval stopped the shared clock: the late yes gets the rest of the card's time.
      card.allowedOnce = true;
      const rest = setTimeout(() => card.end(), Math.max(0, createdAt + lastsMs - Date.now()));
      rest.unref?.();
      return;
    }
    card.end();
  } });
  keptCards.set(key, card);
  keep.signal.addEventListener("abort", runEnded, { once: true });
  emitToRenderer(APPROVAL_CHANNEL, request);
  emitApprovalLifecycle({ status: "pending", ...request });
  return card;
}

/**
 *
 * 안 그러면 켠 직후에도 방금 뜬 "이번만 허용" 카드가 남아 같은 것을 또 누르게 된다.
 * 사이트 단위로 기억하지 않는다(once) — 허락의 근거는 대화 쪽 원장이다.
 */
export function settlePendingBrowserApprovalsForChat(chatId: string): number {
  let settled = 0;
  for (const [requestId, pending] of [...pendingApprovals]) {
    if (pending.request.owner?.chatId !== chatId || pending.request.actionType === "payment") continue;
    if (!chatAlwaysApproved(pending.request.owner)) continue;
    clearTimeout(pending.timer);
    pendingApprovals.delete(requestId);
    emitToRenderer(APPROVAL_CHANNEL, { ...pending.request, expiresAt: 0 });
    emitApprovalLifecycle({ status: "resolved", requestId, decision: "once" });
    pending.resolve("once");
    settled += 1;
  }
  return settled;
}

/** renderer 바텀시트가 사용자의 선택(once/always/deny)을 돌려준다. */
export function browserResolveApproval(
  requestId: string,
  decision: BrowserPermissionDecision,
): { ok: boolean } {
  const pending = pendingApprovals.get(requestId);
  if (!pending) return { ok: false };
  clearTimeout(pending.timer);
  pendingApprovals.delete(requestId);
  emitToRenderer(APPROVAL_CHANNEL, { ...pending.request, expiresAt: 0 });
  emitApprovalLifecycle({ status: "resolved", requestId, decision });
  pending.resolve(decision); // 원본 once/always/deny 그대로 → requestApproval이 기억/판정
  return { ok: true };
}

// ── 로그 ───────────────────────────────────────────────────────
export function browserListLogs(limit?: number): BrowserActionLogRow[] {
  return listBrowserActionLogs(limit ?? 500);
}
