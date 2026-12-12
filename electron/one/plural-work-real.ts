/*
 * The real wiring behind plural-work-core.ts: lazy requires only, so the core can be driven by a fake server and a scratch store.
 * Two halves, because the process that HEARS a hand-off row and the process that RUNS the Work are not always the same one:
 *   - intake (`startPluralWorkIntake`): in the process that holds the mobile bridge (Desktop Main, or the background service when the window is closed), next to the place link and the shared-memory sync.
 *     The Work goes to the supervisor wherever the personal domain lives (the same choice the phone bridge makes), so a Work heard in Main can run in the service and the other way round.
 *   - host (`startPluralWorkHost`): in the process that hosts the Work queue (supervisor.ts). It sends the end of a plural Work when the store says it ended, and gives the host gate its port to the row
 *     (`setPluralRowAsker`: ask / answer / close of a question by its request id). There is no five-minute cancel of the Work any more: a question of a row sits until the sender answers or the row ends.
 * What an ended Work answered, and whether a job still goes, is read from the supervisor's own tables (one_supervisor_work_jobs / _requests / _notices): this wiring owns no table and no timer.
 */
import path from "node:path";
import type Database from "better-sqlite3";
import { stripWatchMarker } from "./watch-marker";
import { startsWithSiteBlocked } from "./site-blocked-block";
import { createPluralWorkReceiver, isPluralCommand, PLURAL_CARRY_MARK, PLURAL_SITE_MARK, PLURAL_WATCH_MARK, type PluralWorkPorts, type PluralWorkReceiver, PLURAL_RUNNING_IDS_MAX } from "./plural-work-core";
import type { AskAnswer, FinishWhy, PluralEnd, RemoteAsk } from "./plural-handoff-wire";
import { realCall } from "./shared-memory-real";
import { toolApprovalActionId } from "../../shared/tool-approval-action";
import type { ToolApprovalResolutionReceipt } from "../../shared/types";
import type { PluralAnswer } from "../mobile-bridge/places-link";

/* eslint-disable @typescript-eslint/no-require-imports */
const req = <T>(id: string): T => require(id) as T;

/** A request of the web service with the login session's cookie (the same call every desktop route here uses). */
export interface PluralRequestDeps {
  origin(): string;
  request(url: string, init: { method: "GET" | "POST"; headers: Record<string, string>; body?: string }): Promise<{ status: number; headers?: { get(name: string): string | null }; text(): Promise<string> }> | null;
  log?(line: string): void;
}
/** Basis: the same bound the place link and the shared-memory push use for one request to the web service. At the limit: the request counts as a time-out and the ladder repeats it. */
export const PLURAL_REQUEST_TIMEOUT_MS = 20_000;

export function realPluralPort(hostId: () => string | null, deps: PluralRequestDeps): PluralWorkPorts["post"] {
  const call = realCall(deps);
  return async (body) => {
    const host = hostId();
    if (!host) return { ok: false, status: 0, unreachable: true, code: "no_host" };
    return call("POST", "/api/desktop/plural", { ...body, hostId: host });
  };
}

export function readHostId(): string | null {
  try {
    const fs = req<typeof import("node:fs")>("node:fs");
    const pairing = req<typeof import("../mobile-bridge/pairing")>("../mobile-bridge/pairing");
    const { userDataDir } = req<typeof import("../runtime-paths")>("../runtime-paths");
    const row: unknown = JSON.parse(fs.readFileSync(pairing.mobileBridgeHostIdentityPath(userDataDir()), "utf8"));
    const id = row && typeof row === "object" ? (row as { hostId?: unknown }).hostId : null;
    return typeof id === "string" && /^host_[a-f0-9]{32}$/.test(id) ? id : null;
  } catch { return null; }
}

const TERMINAL_PHASES = "'completed','failed','cancelled'";
const ENDED_PHASES: ReadonlySet<string> = new Set(["completed", "failed", "cancelled"]);
type JobRow = { command_id: string; one_id: string; task_id: string; chat_id: string; run_id: string; phase: string; reason: string | null; generation: number; owner_epoch: string | null };

/**
 * Reasons that say the Work never went into execution (the receipt's / the job's own word; the executor writes them before any native start): the row's `started` is false and its end may be tried again by hand.
 * Locked by a source assertion in scripts/test-e1-plural-work.cjs against supervisor-work-executor.ts / supervisor-service.ts / supervisor-work-queue.ts.
 */
export const NOT_STARTED_REASONS: ReadonlySet<string> = new Set(["cancelled_before_dispatch", "owner_stopped_before_start", "companion_start_unavailable", "supervisor_start_retry_exhausted", "work_owner_unconfirmed"]);
/** The Work was cut short without a known outcome: a quit, a crash, or a dispatch whose result nobody can tell (after the queue's own resends). */
export const INTERRUPTED_REASONS: ReadonlySet<string> = new Set(["interrupted_requires_review", "native_dispatch_outcome_unknown", "owner_stopped_outcome_unknown"]);

/** A run's typed error code to the closed word of the wire; a code this table does not know is `error`. */
export function failedWhyOf(code: string): FinishWhy {
  if (/quota|rate_limit|rate_limited|usage_limit|limit_reached|credit|overloaded/.test(code)) return "limit";
  if (/login_required|remote_ask_shell_gate_unavailable|runtime_unavailable|not_signed_in|no_runtime|sign_in|runtime_not_installed/.test(code)) return "no_runner";
  if (/version_mismatch|update_required|desktop_update/.test(code)) return "desktop_update";
  return "error";
}

/** The ended job's own end, from the supervisor's tables only (job phase, the request's receipt reason, a stop request that came from the row). No model word is read except the result text. */
export function storeEndOf(db: Database.Database): (commandId: string) => PluralEnd | null {
  return (commandId) => {
    try {
      const job = db.prepare("SELECT * FROM one_supervisor_work_jobs WHERE command_id=?").get(commandId) as JobRow | undefined;
      if (!job) return null;
      const row = db.prepare("SELECT receipt_json FROM one_supervisor_requests WHERE command_id=?").get(commandId) as { receipt_json: string } | undefined;
      let reason = job.reason ?? "";
      try { reason = (JSON.parse(row?.receipt_json ?? "{}") as { reason?: string }).reason ?? reason; } catch { /* the job's own reason */ }
      if (job.phase === "cancelled" || job.phase === "failed") {
        if (INTERRUPTED_REASONS.has(reason) || INTERRUPTED_REASONS.has(job.reason ?? "")) return { state: "stopped", why: "interrupted", started: true };
        if (job.phase === "cancelled") {
          // the stop came from the row (the sender's cancel, a release) when the stop request this wiring makes (`plural_stop_<id>`, see stopWork) exists; any other stop is the person's of this desktop
          const fromRow = Boolean(db.prepare("SELECT 1 FROM one_supervisor_requests WHERE command_id=?").get(stopCommandOf(commandId)));
          return { state: "stopped", why: fromRow ? "cancelled" : "stopped_here", started: !NOT_STARTED_REASONS.has(reason) && !NOT_STARTED_REASONS.has(job.reason ?? "") };
        }
        return { state: "failed", why: failedWhyOf(reason), started: !NOT_STARTED_REASONS.has(reason) };
      }
      if (job.phase !== "completed") return null;
      const notice = db.prepare(`SELECT run_id FROM one_supervisor_notices WHERE one_id=? AND task_id=? AND state='completed' ORDER BY rowid DESC LIMIT 1`).get(job.one_id, job.task_id) as { run_id: string } | undefined;
      const { supervisorExactResult } = req<typeof import("./supervisor-presentation")>("./supervisor-presentation");
      const text = supervisorExactResult(db, job.chat_id, notice?.run_id ?? job.run_id)?.text ?? supervisorExactResult(db, job.chat_id, job.run_id)?.text ?? "";
      // the files this Work wrote into its own output folder travel with its end (metadata only; the phone opens them from this host)
      let files: PluralEnd["files"];
      try {
        const { personalOneRoot } = req<typeof import("./personal-workspace")>("./personal-workspace");
        const { listWorkOutputFiles, withChatFileLinks } = req<typeof import("./plural-output-files")>("./plural-output-files");
        const outputDir = path.join(personalOneRoot(job.one_id), "output", job.chat_id);
        // files the run made where the person asked (their Desktop ...) and named in its answer join its own folder first
        try {
          const { adoptNamedNewFiles } = req<typeof import("./plural-output-files")>("./plural-output-files");
          const span = db.prepare("SELECT MIN(ts) AS a, MAX(ts) AS b FROM run_events WHERE run_id=?").get(notice?.run_id ?? job.run_id) as { a: string | null; b: string | null } | undefined;
          const from = Date.parse(span?.a ?? ""), to = Date.parse(span?.b ?? "");
          if (Number.isFinite(from) && Number.isFinite(to)) adoptNamedNewFiles(outputDir, text, { from, to });
        } catch { /* the Work's own folder still travels */ }
        const found = listWorkOutputFiles(outputDir, job.chat_id);
        // the host's own answer message that names a file by its path makes it openable by the phone (chat.file.v1): messageId + ordinal, else neither
        const answer = supervisorExactResult(db, job.chat_id, notice?.run_id ?? job.run_id) ?? supervisorExactResult(db, job.chat_id, job.run_id);
        if (found.length > 0) files = withChatFileLinks(found, outputDir, answer);
      } catch { /* a folder that cannot be read is no files, never a failed end */ }
      const moved = storeRuntimeMoveLine(db, job.run_id);
      return { state: "done", started: true, text: moved ? (text ? `${moved}\n\n${text}` : moved) : text, ...(files ? { files } : {}) };
    } catch { return null; }
  };
}
/**
 * A row's Work parked on a website sign-in in this desktop's browser (its chat's newest login-wait record is open). The parked run
 * resumes only after someone signs in on this desktop, which the sender on the phone cannot do, so the row is ended now with the
 * real cause in its text; a later resume reports as a late end. Before, the job stayed "held" and the phone's "1 running task"
 * never ended.
 * why "error" and not "no_runner": the phone words no_runner as "AI model sign-in needed", which this is not.
 */
/** The end of a Work that is not ended in the queue but parked where only this desktop can move it on (see signInHeldEnd); null = none. */
export function storeParkedEndOf(db: Database.Database): (commandId: string) => PluralEnd | null {
  return (commandId) => {
    try {
      const job = db.prepare("SELECT phase, chat_id FROM one_supervisor_work_jobs WHERE command_id=?").get(commandId) as { phase: string; chat_id: string } | undefined;
      return job?.phase === "held" ? signInHeldEnd(db, job.chat_id) : null;
    } catch { return null; }
  };
}
export function signInHeldEnd(db: Database.Database, chatId: string): PluralEnd | null {
  try {
    const wait = db.prepare(`SELECT run_id, json_extract(payload_json,'$.wait.state') AS state FROM run_events WHERE chat_id=? AND kind='invocation_browser_login_wait' ORDER BY rowid DESC LIMIT 1`)
      .get(chatId) as { run_id: string; state: string | null } | undefined;
    if (!wait || (wait.state !== "waiting" && wait.state !== "claimed")) return null;
    const siteRow = db.prepare(`SELECT json_extract(payload_json,'$.site') AS site FROM run_events WHERE run_id=? AND kind='browser_login_recovery' ORDER BY seq DESC LIMIT 1`)
      .get(wait.run_id) as { site?: unknown } | undefined;
    const site = typeof siteRow?.site === "string" && /^[a-z0-9.-]{1,253}$/i.test(siteRow.site) ? siteRow.site : null;
    const owner = db.prepare(`SELECT text FROM chat_messages WHERE chat_id=? AND role='user' ORDER BY rowid DESC LIMIT 1`).get(chatId) as { text?: string } | undefined;
    const ko = /[가-힣]/.test(String(owner?.text ?? ""));
    const text = ko
      ? `${site ? `데스크탑 브라우저에서 ${site} 로그인이 필요해` : "데스크탑 브라우저에서 로그인이 필요해"} 이 일을 멈췄어요. 데스크탑에서 로그인하면 그 자리에서 이어서 합니다.`
      : `${site ? `The desktop browser needs a sign-in to ${site}, so` : "The desktop browser needs a sign-in, so"} this task stopped. Sign in on the desktop and it continues from there.`;
    return { state: "failed", why: "error", started: true, text };
  } catch { return null; }
}

/**
 * The line that says this Work's run moved to another AI (the run's own "runtime-fallback-attempt" notice, written by mcp/client.ts
 * when the chosen runtime refused for its limit, a sign-in or no answer), in the run's own locale. null = the run never moved or the
 * notice cannot be read. Read from typed notice details, never from the notice's prose.
 */
export function storeRuntimeMoveLine(db: Database.Database, runId: string): string | null {
  try {
    // Both moves: the pool's (runtime-fallback-attempt) and a One run's controller (runtime-fallback, the code a hand-off Work emits).
    // A repeated notice is stored as a summary row without details (store/run-events.ts), so only a row that carries them is read.
    const row = db.prepare(`SELECT payload_json FROM run_events WHERE run_id=? AND kind='mcp_notice' AND json_extract(payload_json,'$.noticeCode') IN ('runtime-fallback','runtime-fallback-attempt') AND json_extract(payload_json,'$.noticeDetails') IS NOT NULL ORDER BY seq DESC LIMIT 1`).get(runId) as { payload_json: string } | undefined;
    if (!row) return null;
    const details = JSON.parse(String((JSON.parse(row.payload_json) as { noticeDetails?: unknown }).noticeDetails ?? "{}")) as { from?: { kind?: unknown }; to?: { kind?: unknown }; reason?: unknown; cooldown?: unknown; providerCode?: unknown };
    const from = typeof details.from?.kind === "string" ? details.from.kind : "", to = typeof details.to?.kind === "string" ? details.to.kind : "";
    if (!from || !to) return null;
    const started = db.prepare(`SELECT payload_json FROM run_events WHERE run_id=? AND kind='invoke_started' LIMIT 1`).get(runId) as { payload_json: string } | undefined;
    let locale: "ko" | "en" = "en";
    try { if ((JSON.parse(started?.payload_json ?? "{}") as { locale?: unknown }).locale === "ko") locale = "ko"; } catch { /* the default */ }
    const { runtimeDisplayName } = req<typeof import("../runtime/selection")>("../runtime/selection");
    const { runtimeHandoffResultLine } = req<typeof import("../../shared/runtime-fallback-notice")>("../../shared/runtime-fallback-notice");
    return runtimeHandoffResultLine({ from: runtimeDisplayName(from), to: runtimeDisplayName(to), locale,
      // A move chosen before the run (the runtime was already cooling down) names the cooldown's kind as its cause.
      cause: { kind: details.reason === "unavailable-before-run" && typeof details.cooldown === "string" ? details.cooldown : typeof details.reason === "string" ? details.reason : null,
        providerCode: typeof details.providerCode === "string" ? details.providerCode : null } });
  } catch { return null; }
}
/** The supervisor's reply to left words (a `reply` request of the message command): pending until it is completed, then its exact result text. null = no such request. */
export function storeReplyOf(db: Database.Database): NonNullable<PluralWorkPorts["replyOf"]> {
  return (commandId) => {
    try {
      const r = db.prepare("SELECT kind, state, run_id, origin_chat_id FROM one_supervisor_requests WHERE command_id=?").get(commandId) as { kind: string; state: string; run_id: string | null; origin_chat_id: string } | undefined;
      if (!r) return null;
      if (r.state === "failed" || r.state === "cancelled") return { state: "ended" };
      if (r.state !== "completed") return { state: "pending" };
      const { supervisorExactResult } = req<typeof import("./supervisor-presentation")>("./supervisor-presentation");
      return { state: "done", text: supervisorExactResult(db, r.origin_chat_id, r.run_id)?.text ?? "" };
    } catch { return null; }
  };
}
/** Direct sends (the phone's cloud face writes straight into the supervisor: not a left word, not a work row) answered in the last `sinceMs` whose reply opens with the SITE:BLOCKED marker. */
export function storeDirectBlockedOf(db: Database.Database): NonNullable<PluralWorkPorts["directBlockedOf"]> {
  return (sinceMs) => {
    try {
      const since = new Date(Date.now() - sinceMs).toISOString();
      const rows = db.prepare(`SELECT command_id, origin_chat_id, run_id, payload_json FROM one_supervisor_requests WHERE kind='reply' AND state='completed' AND user_message_id IS NOT NULL AND run_id IS NOT NULL
        AND command_id NOT LIKE 'pluralmsg\\_%' ESCAPE '\\' AND command_id NOT LIKE 'review:%' AND updated_at >= ? ORDER BY rowid DESC LIMIT 10`).all(since) as Array<{ command_id: string; origin_chat_id: string; run_id: string; payload_json: string }>;
      const { supervisorExactResult } = req<typeof import("./supervisor-presentation")>("./supervisor-presentation");
      const out: Array<{ commandId: string; words: string; text: string }> = [];
      for (const r of rows) {
        const text = supervisorExactResult(db, r.origin_chat_id, r.run_id)?.text ?? "";
        if (!startsWithSiteBlocked(text)) continue;
        let words = ""; try { words = String((JSON.parse(r.payload_json) as { text?: unknown }).text ?? ""); } catch { continue; }
        out.push({ commandId: r.command_id, words, text });
      }
      return out;
    } catch { return []; }
  };
}
/** Where a running plural Work stands: the latest assistant message of its own chat (words the run already wrote; no model call). null = none yet or unreadable. The caller redacts and bounds it (core safeProgressText). */
export function storeProgressOf(db: Database.Database): (commandId: string) => string | null {
  return (commandId) => {
    try {
      const job = db.prepare("SELECT chat_id, run_id FROM one_supervisor_work_jobs WHERE command_id=?").get(commandId) as { chat_id: string; run_id: string } | undefined;
      if (!job) return null;
      const m = db.prepare("SELECT text FROM chat_messages WHERE chat_id=? AND role='assistant' ORDER BY created_at DESC, rowid DESC LIMIT 1").get(job.chat_id) as { text: string } | undefined;
      // the move to another AI is said while the Work still goes, before that AI wrote anything
      const moved = storeRuntimeMoveLine(db, job.run_id);
      const words = m?.text ? (moved ? `${moved}\n\n${m.text}` : m.text) : moved;
      return words ? words.slice(0, 20_000) : null;
    } catch { return null; }
  };
}
/** How often the intake looks at running Works to report their progress (the core throttles each row to once per PLURAL_PROGRESS_MIN_MS). */
export const PLURAL_PROGRESS_TICK_MS = 30_000;
/** The command id of the stop request this wiring files for a Work (the same word in stopWork and in storeEndOf). */
export const stopCommandOf = (commandId: string): string => `plural_stop_${commandId.slice(7, 47)}`;

/** Row ids of the plural Works this desktop's store has going (not ended), oldest first, bounded: the GET's `running`. */
export function storeRunningRows(db: Database.Database): string[] {
  try {
    const rows = db.prepare(`SELECT command_id FROM one_supervisor_work_jobs WHERE phase NOT IN (${TERMINAL_PHASES}) AND command_id LIKE 'plural\\_%' ESCAPE '\\' ORDER BY rowid LIMIT ?`).all(PLURAL_RUNNING_IDS_MAX) as Array<{ command_id: string }>;
    return rows.map(r => r.command_id).filter(isPluralCommand).map(c => c.slice(7));
  } catch { return []; }
}

export function storeJobOf(db: Database.Database): PluralWorkPorts["jobOf"] {
  return (commandId) => {
    try {
      const job = db.prepare("SELECT phase FROM one_supervisor_work_jobs WHERE command_id=?").get(commandId) as { phase: string } | undefined;
      if (job) return { phase: job.phase as never };
      // admitted but not queued yet is still "going": the request row exists
      return db.prepare("SELECT 1 FROM one_supervisor_requests WHERE command_id=?").get(commandId) ? { phase: "queued" } : null;
    } catch { return null; }
  };
}

/** The supervisor where the personal domain lives: the service's own when it hosts it, else the endpoint that reaches Main's or the service's (the phone bridge's choice). */
function supervisorTarget(): { call: () => Record<string, (...args: unknown[]) => Promise<unknown>>; ready: () => boolean } {
  const sup = req<typeof import("./supervisor")>("./supervisor");
  const rt = req<typeof import("./supervisor-native-runtime")>("./supervisor-native-runtime");
  const pick = () => (sup.supervisorRunsInDaemon() ? sup.oneSupervisor() : rt.oneSupervisorEndpoint()) as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
  const ready = (): boolean => {
    try {
      if (sup.supervisorRunsInDaemon()) return true;
      // a process that is not the domain's own host and has no endpoint to it (the service before it adopted the domain) hands nothing over
      if (process.env.ELECTRON_RUN_AS_NODE === "1") return false;
      return rt.supervisorRuntimeMode() !== "handoff";
    } catch { return false; }
  };
  return { call: pick, ready };
}

export interface PluralIntakeDeps extends PluralRequestDeps {
  hostId(): string | null;
  /** One more GET of the place link. */
  readAgain(): void;
  db?(): Database.Database;
  /** Test seams: the supervisor the receiver places words with (default: the real one) and the look interval for waiting replies. */
  supervisor?: { call: () => Record<string, (...args: unknown[]) => Promise<unknown>>; ready: () => boolean };
  replyWatchMs?: number;
  /** Close the local card of a request with the row's answer. Default: realLocalApprovalAnswer (Main's queue, then the service's card through the native channel). */
  answerApproval?(qid: string, decision: "allow_once" | "deny"): Promise<boolean>;
  /** Told when this account signs out (auth.ts onExplicitSignOut); default: that hook. Tests pass their own. */
  onSignOut?(listener: () => void): () => void;
}

/**
 * The row's answer to a question of this desktop's run, applied to the local card of that request id - the same road the phone's answer and the personal agent's `one_approval_answer` take (supervised-approvals.ts defaultSources().resolveTool):
 * a card Main holds is resolved in this process; a card the background service holds is resolved through the native approval port (a context this module mints). Not found = already closed: true when the closed decision is the same.
 */
const nativeGrants = new WeakMap<object, { requestId: string; chatId: string }>();

/**
 * A row's question the background service holds that this process has no record of (a card asked on a wire that carries no run signal, or raised before this window attached): the service itself settles it.
 * Not the row's answer applied blindly - the question still asks the row first and the row's first answer is the answer (plural-remote-ask.ts), so this only tells the holder to look.
 * Runs in the process that holds the question (the daemon's `approval.remote` op); a question that is not a row's is left alone.
 */
export function answerHeldRemoteApproval(qid: string, decision: "allow_once" | "deny"): ToolApprovalResolutionReceipt {
  const approvals = req<typeof import("../runtime/tool-approval")>("../runtime/tool-approval");
  if (!approvals.isRemoteApprovalOpen(qid)) return approvals.getToolApprovalResolution(qid);
  return approvals.resolveToolApproval(qid, decision, toolApprovalActionId(qid, decision), "phone");
}
/** Asks the background service (when it hosts the Work queue) to settle a row's question this process cannot find. null = no service to ask or it did not answer. */
async function daemonRemoteApprovalAnswer(qid: string, decision: "allow_once" | "deny"): Promise<ToolApprovalResolutionReceipt | null> {
  try {
    const rt = req<typeof import("./supervisor-native-runtime")>("./supervisor-native-runtime");
    if (rt.supervisorRuntimeMode() !== "daemon") return null;
    const answer = await rt.callOneSupervisorRuntime("approval.remote", { requestId: qid, decision }) as ToolApprovalResolutionReceipt | null;
    return answer && typeof answer === "object" && typeof answer.status === "string" ? answer : null;
  } catch { return null; }
}
export async function realLocalApprovalAnswer(qid: string, decision: "allow_once" | "deny", daemonAnswer: typeof daemonRemoteApprovalAnswer = daemonRemoteApprovalAnswer): Promise<boolean> {
  const approvals = req<typeof import("../runtime/tool-approval")>("../runtime/tool-approval");
  const actionId = toolApprovalActionId(qid, decision);
  type Controls = { hasApproval(id: string): boolean; listAvailableApprovals(): Array<{ id: string; chatId?: string }>; mobileApprovalPort(authorize: (context: object, request: { id: string; chatId?: string }) => void): { select(id: string): { resolve(context: object, decision: "allow_once" | "deny", actionId: string): Promise<unknown> | unknown } | null } };
  const nativeControls = (): Controls | null => { try { return req<typeof import("../invocation/native-gui-controls")>("../invocation/native-gui-controls").configuredNativeGuiControls() as unknown as Controls | null; } catch { return null; } };
  const controls = nativeControls();
  type Receipt = { ok?: boolean; status?: string; resolvedDecision?: string };
  let receipt: Receipt;
  if (controls?.hasApproval(qid)) {
    const request = controls.listAvailableApprovals().find(r => r.id === qid);
    const selection = controls.mobileApprovalPort((context, r) => { const g = nativeGrants.get(context); if (!g || g.requestId !== r.id || g.chatId !== (r.chatId ?? "")) throw new Error("plural_approval_native_unauthorized"); }).select(qid);
    if (!selection) receipt = approvals.getToolApprovalResolution(qid) as Receipt;
    else { const context = Object.freeze({}); nativeGrants.set(context, { requestId: qid, chatId: request?.chatId ?? "" }); receipt = await selection.resolve(context, decision, actionId) as Receipt; }
  } else if (approvals.isRemoteApprovalOpen(qid)) {
    // the row already has this answer: settle the waiting call with it (the local click path would post it to the row once more)
    receipt = (approvals.resolveRemoteApprovalFromRow(qid, decision === "deny" ? "deny" : "allow") ?? approvals.getToolApprovalResolution(qid)) as Receipt;
  } else receipt = approvals.resolveToolApproval(qid, decision, actionId, "phone") as Receipt;
  // nothing here holds it: the background service may (the card was asked in its process and never reached this window)
  if (receipt.status === "not_found") receipt = (await daemonAnswer(qid, decision) ?? receipt) as Receipt;
  return (receipt.status === "resolved" || receipt.status === "replayed") && (receipt.resolvedDecision === undefined || receipt.resolvedDecision === decision);
}

/** BO: what a Work another agent handed to this desktop is, as a card row in the personal agent's conversation (plural-handoff-cards.ts). The brief is the words after the fixed first line (core: receivedWorkText). Never throws. */
function recordReceivedCardOf(remoteAsk: RemoteAsk, text: string, phase: "running" | "end", end?: PluralEnd): void {
  try {
    const cards = req<{ recordReceivedCard(input: { rowId: string; fromName: string; brief: string; chatId: string | null; phase: "running" | "end"; end?: PluralEnd }): unknown }>("./plural-handoff-cards");
    const at = text.indexOf("\n");
    const body = at >= 0 ? text.slice(at + 1) : text, cuts = [PLURAL_CARRY_MARK, PLURAL_WATCH_MARK, PLURAL_SITE_MARK].map(m => body.indexOf(`\n\n${m}`)).filter(n => n >= 0), cut = cuts.length ? Math.min(...cuts) : -1;   // the prior-progress block of a moved Work and the server-watch line are not the brief
    cards.recordReceivedCard({ rowId: remoteAsk.rowId, fromName: remoteAsk.fromName, brief: cut >= 0 ? body.slice(0, cut) : body, chatId: null, phase, ...(end ? { end: end.text ? { ...end, text: stripWatchMarker(end.text) } : end } : {}) });   // the card shows the result without the watch marker (the finish report keeps it)
  } catch { /* a card is a courtesy */ }
}
function recordReceivedEnd(db: Database.Database, commandId: string): void {
  try {
    const row = db.prepare("SELECT payload_json FROM one_supervisor_requests WHERE command_id=?").get(commandId) as { payload_json: string } | undefined;
    const payload = JSON.parse(row?.payload_json ?? "{}") as { text?: unknown; remoteAsk?: unknown };
    const remote = req<typeof import("./plural-remote-ask")>("./plural-remote-ask").parseRemoteAsk(payload.remoteAsk);
    const end = storeEndOf(db)(commandId);
    if (remote && end && typeof payload.text === "string") recordReceivedCardOf(remote, payload.text, "end", end);
  } catch { /* a card is a courtesy */ }
}

export function startPluralWorkIntake(deps: PluralIntakeDeps): { stop(): void; receiver: PluralWorkReceiver } {
  const db = (): Database.Database => deps.db ? deps.db() : req<typeof import("../store/db")>("../store/db").getDb();
  const target = deps.supervisor ?? supervisorTarget();
  const ports: PluralWorkPorts = {
    ...(deps.replyWatchMs !== undefined ? { replyWatchMs: deps.replyWatchMs } : {}),
    post: realPluralPort(deps.hostId, deps),
    sleep: (ms) => new Promise<void>((resolve) => { const timer = setTimeout(resolve, ms); timer.unref?.(); }),
    readAgain: deps.readAgain,
    ready: target.ready,
    jobOf: (id) => storeJobOf(db())(id),
    outcomeOf: (id) => storeEndOf(db())(id),
    parkedEndOf: (id) => storeParkedEndOf(db())(id),
    replyOf: (id) => storeReplyOf(db())(id),
    directBlockedOf: (sinceMs) => storeDirectBlockedOf(db())(sinceMs),
    progressOf: (id) => storeProgressOf(db())(id),
    runningRows: () => storeRunningRows(db()),
    answerLocal: async (qid, answer: AskAnswer) => (deps.answerApproval ?? realLocalApprovalAnswer)(qid, answer === "deny" ? "deny" : "allow_once"),   // "allow_task" is an allow of this one call; the row keeps what the task allows
    startWork: async ({ commandId, text, doneWhen, remoteAsk, agentId }) => {
      await target.call().startWork({ commandId, text, ...(remoteAsk ? { remoteAsk } : {}), ...(agentId ? { agentId } : {}), ...(doneWhen.length ? { doneWhen } : {}) });
      if (remoteAsk) recordReceivedCardOf(remoteAsk, text, "running");   // BO: the received-work card in the conversation (best effort, a card never changes the Work)
    },
    sendMessage: async ({ commandId, text, serverWatch }) => { await target.call().send({ commandId, text, ...(serverWatch ? { serverWatch: true } : {}) }, { surface: "mobile" }); },
    stopWork: async (commandId) => {
      const d = db();
      const job = d.prepare("SELECT * FROM one_supervisor_work_jobs WHERE command_id=?").get(commandId) as JobRow | undefined;
      if (!job) return "none";
      const queue = new (req<typeof import("./supervisor-work-queue")>("./supervisor-work-queue").OneSupervisorWorkQueue)(d, false);
      const lease = queue.get(commandId);
      if (!lease) return "none";
      const oneId = lease.one_id;
      await target.call().stopTask({ oneId, commandId: stopCommandOf(commandId), taskId: lease.task_id, runId: lease.run_id, expectedVersion: queue.version(lease) });
      const after = queue.get(commandId);
      return after && ["cancelled"].includes(after.phase) ? "removed" : "requested";
    },
    ...(deps.log ? { log: (line: string) => deps.log!(`[plural-work] ${line}`) } : {}),
  };
  const receiver = createPluralWorkReceiver(ports);
  const places = req<typeof import("../mobile-bridge/places-link")>("../mobile-bridge/places-link");
  const onAnswer = (a: PluralAnswer): void => { void receiver.handle(a).catch(() => undefined); };
  const off = places.onPluralAnswer(onAnswer);
  places.setPluralRunningProvider(() => storeRunningRows(db()));   // the GET names the Works this desktop has going: the server answers `cancel[]` for the ones it has ended
  // a sign-out tells the server once: it ends the rows of this place and frees it (the cookie is still there when auth.ts emits this; no wait, no error)
  let offSignOut: () => void = () => undefined;
  try { offSignOut = (deps.onSignOut ?? ((l) => req<typeof import("../auth")>("../auth").onExplicitSignOut(() => l())))(() => { void receiver.gone(); }); } catch { /* a process without the auth module has no sign-out of its own */ }
  const last = places.lastPluralAnswer();
  if (last) onAnswer(last);
  // where each running Work stands goes to the server now and then (the core throttles per row and sends only a change): the row that moves to the other place carries it
  const progressTimer = setInterval(() => { void receiver.reportProgress().catch(() => undefined); }, PLURAL_PROGRESS_TICK_MS);
  progressTimer.unref?.();
  return { receiver, stop: () => { clearInterval(progressTimer); receiver.stop(); off(); offSignOut(); places.setPluralRunningProvider(null); } };
}

export interface PluralHostDeps extends PluralRequestDeps {
  db: Database.Database;
  /** The store's "a request or a notice was written" signal (this process wrote it). */
  onActivity(listener: () => void): () => void;
  /** Settled runs of this process (the host's own signal). */
  onSettled(listener: () => void): () => void;
  /** Kept for the callers that still pass it: a Work is no longer cancelled by an unanswered question. */
  cancelRun?(runId: string): unknown;
  hostId?(): string | null;
  /** Kept for the callers that still spread `realApprovalHooks()`: nothing reads them (the five-minute cancel is gone). */
  onApprovalAsked?(listener: (id: string, chatId: string | undefined) => void): () => void;
  onApprovalExpired?(listener: (id: string) => void): () => void;
}

export function startPluralWorkHost(deps: PluralHostDeps): { stop(): void; receiver: PluralWorkReceiver } {
  const sent = new Set<string>();   // ends this process sent in its life: a bounded memory (the server ignores a repeat; this only saves the call)
  const startedAt = new Date().toISOString();
  const hostId = deps.hostId ?? readHostId;
  const receiver = createPluralWorkReceiver({
    post: realPluralPort(hostId, deps),
    sleep: (ms) => new Promise<void>((resolve) => { const timer = setTimeout(resolve, ms); timer.unref?.(); }),
    readAgain: () => undefined, ready: () => false,
    jobOf: (id) => storeJobOf(deps.db)(id), outcomeOf: (id) => storeEndOf(deps.db)(id), parkedEndOf: (id) => storeParkedEndOf(deps.db)(id), runningRows: () => storeRunningRows(deps.db), answerLocal: async () => false,
    startWork: async () => { throw new Error("host_half_does_not_start"); }, sendMessage: async () => { throw new Error("host_half_does_not_place"); }, stopWork: async () => "none",
    ...(deps.log ? { log: (line: string) => deps.log!(`[plural-work] ${line}`) } : {}),
  });
  // the host gate of this process asks the row through this port (B: plural-remote-ask.ts); a build without that module has no gate to serve
  let unregisterAsker: () => void = () => undefined;
  try { const ra = req<{ setPluralRowAsker?(asker: unknown): (() => void) | void }>("./plural-remote-ask"); const off = ra.setPluralRowAsker?.(receiver.asker); if (typeof off === "function") unregisterAsker = off; } catch { /* no gate in this build */ }
  let scanning = false, rescan = false;
  async function scan(): Promise<void> {
    if (scanning) { rescan = true; return; }
    scanning = true;
    try {
      do {
        rescan = false;
        void receiver.flushCloses();
        // ended Works of this process's life whose command is a plural one (the prefix is read with the exact-id check below)
        const rows = deps.db.prepare(`SELECT command_id FROM one_supervisor_work_jobs WHERE phase IN (${TERMINAL_PHASES}) AND updated_at>=? AND command_id LIKE 'plural\\_%' ESCAPE '\\' ORDER BY rowid LIMIT 200`)
          .all(Date.parse(startedAt)) as Array<{ command_id: string }>;
        for (const { command_id } of rows) {
          if (!isPluralCommand(command_id) || sent.has(command_id)) continue;
          const j = deps.db.prepare("SELECT phase, one_id, task_id FROM one_supervisor_work_jobs WHERE command_id=?").get(command_id) as { phase: string; one_id: string; task_id: string } | undefined;
          // a completed end reads its result through the notice of the run: wait until the notice is written
          if (j?.phase === "completed" && !deps.db.prepare("SELECT 1 FROM one_supervisor_notices WHERE one_id=? AND task_id=? AND state='completed' LIMIT 1").get(j.one_id, j.task_id)) continue;
          recordReceivedEnd(deps.db, command_id);
          await receiver.ended(command_id);
          if (!receiver.switchClosed) { sent.add(command_id); if (sent.size > 400) sent.delete(sent.values().next().value as string); }
        }
      } while (rescan);
    } catch { /* the next signal looks again; the server's `held` list carries what was missed */ }
    finally { scanning = false; }
  }
  const stops = [deps.onActivity(() => { void scan(); }), deps.onSettled(() => { const t = setTimeout(() => { void scan(); }, 300); t.unref?.(); })];
  return { receiver, stop: () => { receiver.stop(); unregisterAsker(); for (const stop of stops) { try { stop(); } catch { /* gone */ } } } };
}

/** The login session's request, read from the auth module when it is asked (a process that is signed out answers null: nothing is sent). */
export function realRequestDeps(log?: (line: string) => void): PluralRequestDeps {
  // The paid cloud computer has no login session: its managed bearer is the proof (managed-one/places.ts). A desktop was never a managed host process.
  if (req<typeof import("../managed-one/auth")>("../managed-one/auth").wasManagedOneConfigured()) {
    const managed = req<typeof import("../managed-one/places")>("../managed-one/places").createManagedPlacesRequestDeps();
    return { origin: managed.origin, request: managed.request, ...(log ? { log } : {}) };
  }
  const auth = (): typeof import("../auth") => req<typeof import("../auth")>("../auth");
  return {
    origin: () => auth().webBaseUrl(),
    request: (url, init) => { const cookie = auth().getSessionCookieHeader(); return cookie ? auth().fetchWithHubSession(cookie, url, init, PLURAL_REQUEST_TIMEOUT_MS) : null; },
    ...(log ? { log } : {}),
  };
}

/** Kept so the host's caller keeps compiling: a question of a row no longer ends a Work, so there is nothing to listen to (see startPluralWorkHost). */
export function realApprovalHooks(): Pick<PluralHostDeps, "onApprovalAsked" | "onApprovalExpired"> { return {}; }
