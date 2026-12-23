/**
 * Sign an AI program of this computer in again from the paired phone (Claude Code, Codex, Grok, Kimi). The computer runs the program's
 * own sign-in command; the person signs in on the provider's official page, in the phone's own browser. No password ever reaches
 * Agentlas: the phone gets the page's address and, where the provider uses one, the short code to type there. Claude Code works the
 * other way round: its page shows a code, and the phone hands that code to the waiting command.
 *
 * Privacy contract (scripts/mobile-runtime-sign-in-test.ts): none of these is a WRITE method, because a write's request and answer are
 * kept in the replay ledger. The address and the codes live in memory while the sign-in runs, are answered only to the phone that
 * started it, and are never logged, stored or emitted as an event.
 *
 * A runtime this works for says `signInFromPhone` (MobileBridgeRuntimeDto); a phone never asks for any other.
 */
export const MOBILE_RUNTIME_SIGN_IN_METHODS = ["runtime.signIn.start", "runtime.signIn.get", "runtime.signIn.code", "runtime.signIn.cancel"] as const;
export type MobileRuntimeSignInMethod = (typeof MOBILE_RUNTIME_SIGN_IN_METHODS)[number];
export function isMobileRuntimeSignInMethod(value: unknown): value is MobileRuntimeSignInMethod {
  return (MOBILE_RUNTIME_SIGN_IN_METHODS as readonly unknown[]).includes(value);
}

export type MobileRuntimeSignInFailure = "not_installed" | "start_failed" | "ended_early" | "code_refused" | "timed_out";
export interface MobileRuntimeSignInView {
  signInId: string;
  kind: string;
  state: "starting" | "waiting" | "done" | "failed" | "cancelled";
  /** The provider's official sign-in page. */
  url?: string;
  /** The short code to type on that page. */
  userCode?: string;
  /** The page shows a code that has to come back here (`runtime.signIn.code`). */
  needsCode?: true;
  /** The code that came back was handed on; the program is checking it. */
  codeSent?: true;
  /** The signed-in account, masked (co***@e***.com), when the program names it. */
  account?: string;
  reason?: MobileRuntimeSignInFailure;
}
export type MobileRuntimeSignInRefusal = "sign_in_unavailable" | "not_owner" | "sign_in_busy" | "sign_in_not_found";
export type MobileRuntimeSignInReply = { ok: true; signIn: MobileRuntimeSignInView } | { ok: false; code: MobileRuntimeSignInRefusal };

const SIGN_IN_ID = /^rsi_[a-f0-9]{32}$/u;
const KIND = /^[a-z][a-z0-9-]{0,31}$/u;
/** A one-time code as the page shows it (Claude Code: `code#state`). Printable, one line: it is typed into the program's prompt. */
const CODE = /^[\x21-\x7e]{6,2048}$/u;
const keysAre = (params: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(params).length === keys.length && keys.every((key) => typeof params[key] === "string");

/** Never throws; a message names the field, never a value. */
export function validateMobileRuntimeSignInParams(method: MobileRuntimeSignInMethod, params: Record<string, unknown>): string | null {
  switch (method) {
    case "runtime.signIn.start":
      return keysAre(params, ["kind"]) && KIND.test(params.kind as string) ? null : `${method} accepts only kind`;
    case "runtime.signIn.code":
      return keysAre(params, ["signInId", "code"]) && SIGN_IN_ID.test(params.signInId as string) && CODE.test(params.code as string)
        ? null : `${method} accepts only signInId and code`;
    case "runtime.signIn.get": case "runtime.signIn.cancel":
      return keysAre(params, ["signInId"]) && SIGN_IN_ID.test(params.signInId as string) ? null : `${method} accepts only signInId`;
  }
}
