import { goalContinuationRowSql } from "../store/goal-continuation-rows";

/** Activity signal the Cloud host sends with each renewal (`activity: { lastActivityAt, busy }`).
 *
 * The web server extends the sandbox timeout only while `busy` is true or `lastActivityAt` is recent. Without
 * that, a sandbox is kept alive by the renewal itself and never idles to a pause.
 *
 *  - busy: a model run or tool child is live, or a One review/check-in is queued or about to fire.
 *  - lastActivityAt: the latest of the phone's last state-changing request (message, approval, control) and the last
 *    time the host was busy; 0 when neither has happened. Starting the host is NOT activity: a computer that nobody
 *    uses idles out by the server's rule instead of being counted as used for the first minutes.
 *
 * An error while reading an input counts as busy: a broken probe keeps the computer up (the behaviour before this
 * signal existed) rather than pausing it in the middle of an answer. */
export interface ManagedOneActivity {
  lastActivityAt: number; busy: boolean;
  /** ISO time of the earliest work this computer should be woken for while it is paused (see managedOneNextWakeAt). Left out when nothing is scheduled. */
  nextWakeAt?: string;
}
export interface ManagedOneActivityInputs {
  now(): number;
  /** Epoch ms of the phone's last state-changing request, or 0. Polling reads and keepalives do not count. */
  phoneActivityAt(): number;
  /** Live model runs plus live tool child processes. */
  liveWork(): number;
  /** True while a One check-in is due within `lookaheadMs` or its review is queued or running. */
  scheduledWork(lookaheadMs: number): boolean;
  /** Epoch ms of the earliest scheduled work (automation, check-in), or null. Optional: a host that cannot read it reports none. */
  nextWakeAt?(): number | null;
  /** True while the server refused to extend the computer (session limit) and a run is still live: wake it again right away. */
  workRemainsOverLimit?(): boolean;
}
export const MANAGED_ONE_SCHEDULE_LOOKAHEAD_MS = 2 * 60_000;

export function createManagedOneActivityMonitor(inputs: ManagedOneActivityInputs): { sample(): ManagedOneActivity } {
  let lastBusyAt = 0;
  return {
    sample(): ManagedOneActivity {
      const now = inputs.now();
      let busy: boolean;
      try { busy = inputs.liveWork() > 0 || inputs.scheduledWork(MANAGED_ONE_SCHEDULE_LOOKAHEAD_MS); }
      catch { busy = true; }
      if (busy) lastBusyAt = now;
      let phone = 0;
      try { phone = inputs.phoneActivityAt(); } catch { phone = now; }
      const lastActivityAt = Math.min(now, Math.max(lastBusyAt, Number.isFinite(phone) ? phone : 0));
      // A broken probe never invents a wake time: the computer just is not woken by it (the failure above already keeps it up).
      let wake: number | null = null;
      try { wake = inputs.nextWakeAt?.() ?? null; } catch { wake = null; }
      try { if (inputs.workRemainsOverLimit?.()) wake = now; } catch { /* keep the scheduled time */ }
      const nextWakeAt = typeof wake === "number" && Number.isFinite(wake) && wake >= 0 && wake < 8.64e15 ? new Date(Math.max(wake, 0)).toISOString() : undefined;
      return { lastActivityAt, busy, ...(nextWakeAt ? { nextWakeAt } : {}) };
    },
  };
}

/** A check-in or review older than this no longer counts: a held or stuck row must not keep a computer awake forever. */
export const MANAGED_ONE_SCHEDULE_STALE_MS = 15 * 60_000;
/** `scheduledWork` against the One supervisor tables: a check-in due within the lookahead (or overdue by less than the
 * stale window), or a notice created within the stale window whose review is pending or claimed. */
export function oneScheduledWork(db: { prepare(sql: string): { get(...args: unknown[]): unknown } }, now: number, lookaheadMs: number): boolean {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='one_supervisor_checkins'").get()) return false;
  if (db.prepare("SELECT 1 FROM one_supervisor_checkins WHERE active=1 AND next_at<=? AND next_at>? LIMIT 1").get(now + lookaheadMs, now - MANAGED_ONE_SCHEDULE_STALE_MS)) return true;
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='one_supervisor_notices'").get()) return false;
  return !!db.prepare("SELECT 1 FROM one_supervisor_notices WHERE review_state IN ('pending','claimed') AND created_at>=? LIMIT 1").get(new Date(now - MANAGED_ONE_SCHEDULE_STALE_MS).toISOString());
}

/** `scheduledWork` for the automations table: a schedule-triggered automation due within the lookahead, or overdue by less than the stale
 * window (the scheduler is about to run it or is catching it up). Goal continuation rows are not schedules and are left out, as in dueAutomations. */
export function automationScheduledWork(db: { prepare(sql: string): { get(...args: unknown[]): unknown } }, now: number, lookaheadMs: number): boolean {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='automations'").get()) return false;
  return !!db.prepare(`SELECT 1 FROM automations WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at <= ? AND next_run_at > ?
    AND COALESCE(NULLIF(trigger_type, ''), 'schedule') = 'schedule' AND NOT ${goalContinuationRowSql()} LIMIT 1`)
    .get(new Date(now + lookaheadMs).toISOString(), new Date(now - MANAGED_ONE_SCHEDULE_STALE_MS).toISOString());
}
/** What keeps the computer up for the schedule: a One check-in or review, or an automation, due soon. */
export function managedScheduledWork(db: { prepare(sql: string): { get(...args: unknown[]): unknown } }, now: number, lookaheadMs: number): boolean {
  return oneScheduledWork(db, now, lookaheadMs) || automationScheduledWork(db, now, lookaheadMs);
}

/**
 * The earliest time something this headless host will itself run is due, as epoch ms: the minimum of an enabled schedule-triggered
 * automation's next_run_at and an active One check-in's next_at. An item overdue by more than the stale window is ignored (a held or
 * stuck row must not wake the computer again and again); one overdue by less reports its own past time, which the server reads as "now".
 * Goal retry times (harness_due) are NOT included: the headless host does not run the Goal timer (goal-signals is installed by the
 * window host only), so a wake for them would cost minutes and do nothing.
 */
export function managedOneNextWakeAt(db: { prepare(sql: string): { get(...args: unknown[]): unknown } }, now: number): number | null {
  const cutoffMs = now - MANAGED_ONE_SCHEDULE_STALE_MS;
  const candidates: number[] = [];
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='automations'").get()) {
    const row = db.prepare(`SELECT MIN(next_run_at) AS at FROM automations WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at > ?
      AND COALESCE(NULLIF(trigger_type, ''), 'schedule') = 'schedule' AND NOT ${goalContinuationRowSql()}`).get(new Date(cutoffMs).toISOString()) as { at: string | null } | undefined;
    const at = row?.at ? Date.parse(row.at) : NaN;
    if (Number.isFinite(at)) candidates.push(at);
  }
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='one_supervisor_checkins'").get()) {
    const row = db.prepare("SELECT MIN(next_at) AS at FROM one_supervisor_checkins WHERE active=1 AND next_at > ?").get(cutoffMs) as { at: number | null } | undefined;
    if (typeof row?.at === "number" && Number.isFinite(row.at)) candidates.push(row.at);
  }
  return candidates.length ? Math.min(...candidates) : null;
}

/** The server extends the sandbox timeout while the computer was used in the last 5 minutes (same window as its idle pause). */
export const MANAGED_ONE_ACTIVITY_WINDOW_MS = 5 * 60_000;
export const MANAGED_ONE_ACTIVITY_PUSH_MS = 60_000;
export const MANAGED_ONE_TOKEN_RENEW_MARGIN_MS = 2 * 60_000;
/** Whether the 30 second host tick should call the server now: always when the token is near expiry, otherwise only while
 * the computer is in use and at most once per push interval. An idle computer stays silent, so its sandbox timeout runs out. */
export function shouldPushManagedOneRenewal(input: { now: number; expiresAt: number; lastRenewalAt: number; activity: ManagedOneActivity }): boolean {
  if (input.expiresAt - input.now <= MANAGED_ONE_TOKEN_RENEW_MARGIN_MS) return true;
  const inUse = input.activity.busy || input.now - input.activity.lastActivityAt < MANAGED_ONE_ACTIVITY_WINDOW_MS;
  return inUse && input.now - input.lastRenewalAt >= MANAGED_ONE_ACTIVITY_PUSH_MS;
}
/** More than the renewal margin of token left: the call reports activity only and the server keeps our credentials (credentials: null). */
export function isManagedOneActivityOnlyRenewal(now: number, expiresAt: number): boolean {
  return expiresAt - now > MANAGED_ONE_TOKEN_RENEW_MARGIN_MS;
}
