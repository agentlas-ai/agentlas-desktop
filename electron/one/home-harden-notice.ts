/*
 * "7 days before an unconfirmed connection confirms itself, tell the owner once" (Agentlas 2.0 AO,; contracts/trust-root.md section 9).
 * No timer and no poll: home.ts asks `hardenVerdict` each time it has just taken a pointer into memory (the start-up read, every later read, every answer that carries a pointer), so a computer that was off on
 * the day tells at the next start while the 7 days are still running. The one fact kept is `hardenTold` in the home record (the `hardenAt` told about): read by that decision, erased when the connection is
 * confirmed, reverted, changed or its clock restarts (a different `hardenAt`). Pure functions here; the OS notification itself is installed by Main (`installOneHomeHardenNotice`) and is absent in the background service.
 */
/** AO: "7 days before the automatic confirmation" (the 30 days are the server's, this file never sees them). */
export const HARDEN_NOTICE_BEFORE_MS = 7 * 86_400_000;

export type HardenVerdict = "tell" | "clear" | "none";

/** A time as the pointer reader keeps it (ms or an ISO text) in ms, or null. */
export function hardenAtMsTs(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
  if (typeof value === "string") { const t = Date.parse(value); return Number.isFinite(t) && t > 0 ? t : null; }
  return null;
}

/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type hardenVerdictTsSig = (input: { unconfirmedHere: boolean; hardenAt: number | null; now: number; told: number | undefined }) => HardenVerdict;

/** Whole days left, at least 1. */
export const daysLeftTs = (hardenAt: number, now: number): number => Math.max(1, Math.ceil((hardenAt - now) / 86_400_000));

/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type hardenNoticeTextTsSig = (lang: "ko" | "en", hardenAt: number, now: number) => { title: string; body: string };

export interface HardenNoticeHost {
  locale(): "ko" | "en";
  /** The keep-alive every Main notification goes through (notification-target.ts `retainNotification`). */
  retain<T extends { on(event: "click" | "close" | "failed", listener: (...args: unknown[]) => void): unknown }>(notification: T): T;
  /** Opens the main window at a route (the settings page, section "personal"). */
  open(route: string): void | Promise<void>;
  /** False in a development candidate whose outside effects are suppressed. */
  allowed(): boolean;
}

/** The place a click on the notice takes the owner: Settings > Personal agent (settings/page.tsx reads the hash). */
export const HARDEN_NOTICE_ROUTE = "/settings#personal";

export interface HardenInfo { hardenAt: number; now: number }
let notifier: ((info: HardenInfo) => boolean) | null = null;
/** Main installs the OS notification here; the background service never does. */
export function setOneHomeHardenNotifier(fn: ((info: HardenInfo) => boolean) | null): void { notifier = fn; }
/** Whether a notice was handled. false = nobody can show one here (the background service) or the notice was not allowed: nothing is marked as told. */
export function tellHardenSoon(info: HardenInfo): boolean { try { return notifier ? notifier(info) === true : false; } catch { return false; } }

/** Main only: installs the notification (shown, or the platform cannot show one: nothing to retry). */
export function installOneHomeHardenNotice(host: HardenNoticeHost, electron: () => { Notification: { new (o: { title: string; body: string; silent?: boolean }): { show(): void; on(e: "click" | "close" | "failed", l: (...a: unknown[]) => void): unknown }; isSupported(): boolean } } = () => require("electron")): void {
  setOneHomeHardenNotifier(({ hardenAt, now }) => {
    if (!host.allowed()) return false;
    try {
      const { Notification } = electron();
      if (!Notification.isSupported()) return true;
      const text = hardenNoticeText(host.locale(), hardenAt, now);
      const notification = new Notification({ ...text, silent: true });
      notification.on("click", () => { void Promise.resolve(host.open(HARDEN_NOTICE_ROUTE)).catch(() => undefined); });
      host.retain(notification).show();
      return true;
    } catch { return false; }
  });
}

// ---- Rust group `one` (AGENTLAS_RUST_ONE; agentlas-core crates/desktop-one). The TypeScript originals above keep the *Ts names. ----
import { rustCall, rustRequired } from "../rust-core/gate";
import { oneRust, localZoneIsFixed, localOffsetMinutesAt } from "../rust-core/one-call";
export function hardenAtMs(...args: Parameters<typeof hardenAtMsTs>): ReturnType<typeof hardenAtMsTs> {
  return rustCall("one", "one.home-harden-notice.hardenAtMs", () => hardenAtMsTs(...args), (core) => oneRust<ReturnType<typeof hardenAtMsTs>>(core, "hn_at", { value: args[0], $tz: localOffsetMinutesAt(Date.now()) }), { eligible: localZoneIsFixed() });
}
export function hardenVerdict(...args: Parameters<hardenVerdictTsSig>): ReturnType<hardenVerdictTsSig> {
  return rustRequired("one", "one.home-harden-notice.hardenVerdict", (core) => oneRust<ReturnType<hardenVerdictTsSig>>(core, "hn_verdict", { unconfirmedHere: args[0].unconfirmedHere, hardenAt: args[0].hardenAt, now: args[0].now, told: args[0].told }));
}
export function daysLeft(...args: Parameters<typeof daysLeftTs>): ReturnType<typeof daysLeftTs> {
  return rustCall("one", "one.home-harden-notice.daysLeft", () => daysLeftTs(...args), (core) => oneRust<ReturnType<typeof daysLeftTs>>(core, "hn_days", { hardenAt: args[0], now: args[1] }));
}
export function hardenNoticeText(...args: Parameters<hardenNoticeTextTsSig>): ReturnType<hardenNoticeTextTsSig> {
  return rustRequired("one", "one.home-harden-notice.hardenNoticeText", (core) => oneRust<ReturnType<hardenNoticeTextTsSig>>(core, "hn_text", { lang: args[0], hardenAt: args[1], now: args[2] }));
}
