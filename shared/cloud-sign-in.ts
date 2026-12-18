/**
 * Cloud sign-in view: the owner signs in to an assistant site inside the cloud computer's browser, from the phone.
 *
 * Four phone methods, answered ONLY by the managed cloud computer (electron/managed-one/cloud-sign-in.ts); every other host answers
 * `{ ok: false, code: "cloud_sign_in_unavailable" }`.
 *   cloudSignIn.start { app, width, height }      -> { ok: true, viewId, width, height } | { ok: false, code }
 *   cloudSignIn.frame { viewId, after }           -> { ok: true, state: "live" | "ended", reason?, seq, image?, width, height }
 *   cloudSignIn.input { viewId, seq, events[] }   -> { ok: true, state } | { ok: false, code }
 *   cloudSignIn.stop  { viewId }                  -> { ok: true }
 *
 * What the phone may say: an app id of the relay's own table (never an address), a view size, and input events. There is no field
 * that carries a navigation target.
 *
 * Privacy contract of these methods (asserted by scripts/cloud-sign-in-test.ts):
 *  - none of them is a WRITE method: a write's request is fingerprinted into the replay ledger, and a typed text must never be kept;
 *  - `image` (a JPEG of the page, base64) exists only in the answer of cloudSignIn.frame. It is never an event, never stored, never logged;
 *  - text is forwarded to the page as key events, one per character, and dropped.
 *
 * No Electron import: the wire parser (shared/mobile-bridge.ts), the authority and the tests load this file.
 */
export const MOBILE_CLOUD_SIGN_IN_METHODS = ["cloudSignIn.start", "cloudSignIn.frame", "cloudSignIn.input", "cloudSignIn.stop"] as const;
export type MobileCloudSignInMethod = (typeof MOBILE_CLOUD_SIGN_IN_METHODS)[number];
export function isMobileCloudSignInMethod(value: unknown): value is MobileCloudSignInMethod {
  return typeof value === "string" && (MOBILE_CLOUD_SIGN_IN_METHODS as readonly string[]).includes(value);
}

/** The keys a phone may press besides text. A closed list. */
export const CLOUD_SIGN_IN_KEYS = ["Enter", "Backspace", "Tab", "Escape"] as const;
export type CloudSignInKey = (typeof CLOUD_SIGN_IN_KEYS)[number];

export const CLOUD_SIGN_IN_LIMITS = Object.freeze({
  /** The remote page's size in CSS pixels: the phone asks for its own page area, the computer clamps it into this range. */
  minWidth: 280, maxWidth: 820, minHeight: 360, maxHeight: 1400,
  /** Events of one cloudSignIn.input, and characters of one text event. */
  maxEvents: 32, maxText: 256, maxKeyCount: 64,
  /** One scroll event moves the page at most this far. */
  maxScroll: 4000,
});

export type CloudSignInEvent =
  | { kind: "tap"; x: number; y: number }
  | { kind: "scroll"; x: number; y: number; dx: number; dy: number }
  | { kind: "text"; text: string }
  | { kind: "key"; key: CloudSignInKey; count?: number }
  | { kind: "back" };

export type CloudSignInEndReason = "signed_in" | "idle" | "expired" | "closed" | "abandoned" | "replaced" | "browser_closed" | "host_stopping";
export type CloudSignInRefusal = "cloud_sign_in_unavailable" | "not_owner" | "unknown_app" | "browser_unavailable" | "view_not_found";

export interface CloudSignInStartReply { ok: true; viewId: string; width: number; height: number }
export interface CloudSignInFrameReply {
  ok: true; state: "live" | "ended"; reason?: CloudSignInEndReason;
  /** The number of the newest picture. `image` is present only when it is newer than the `after` the phone sent. */
  seq: number; image?: string;
  /** The remote page's size in CSS pixels: tap coordinates are in this space. */
  width: number; height: number;
}
export type CloudSignInReply = CloudSignInStartReply | CloudSignInFrameReply | { ok: true; state?: "live" | "ended" } | { ok: false; code: CloudSignInRefusal };

const VIEW_ID = /^csv_[A-Za-z0-9_-]{16,64}$/u;
const APP_ID = /^[a-z0-9][a-z0-9_-]{0,31}$/u;
type Args = Record<string, unknown>;
const isRecord = (value: unknown): value is Args => !!value && typeof value === "object" && !Array.isArray(value);
const onlyKeys = (args: Args, keys: readonly string[]): boolean => Object.keys(args).every(key => keys.includes(key));
const int = (value: unknown, min: number, max: number): boolean => Number.isSafeInteger(value) && Number(value) >= min && Number(value) <= max;
const finite = (value: unknown, min: number, max: number): boolean => typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;

function eventError(event: unknown): string | null {
  if (!isRecord(event) || typeof event.kind !== "string") return "event must be an object with a kind";
  const L = CLOUD_SIGN_IN_LIMITS;
  switch (event.kind) {
    case "tap": return onlyKeys(event, ["kind", "x", "y"]) && finite(event.x, 0, L.maxWidth) && finite(event.y, 0, L.maxHeight) ? null : "tap needs x and y inside the page";
    case "scroll": return onlyKeys(event, ["kind", "x", "y", "dx", "dy"]) && finite(event.x, 0, L.maxWidth) && finite(event.y, 0, L.maxHeight)
      && finite(event.dx, -L.maxScroll, L.maxScroll) && finite(event.dy, -L.maxScroll, L.maxScroll) ? null : "scroll needs x, y, dx and dy";
    case "text": return onlyKeys(event, ["kind", "text"]) && typeof event.text === "string" && event.text.length >= 1 && event.text.length <= L.maxText ? null : "text needs 1 to 256 characters";
    case "key": return onlyKeys(event, ["kind", "key", "count"]) && (CLOUD_SIGN_IN_KEYS as readonly unknown[]).includes(event.key)
      && (event.count === undefined || int(event.count, 1, L.maxKeyCount)) ? null : "key must be one of the listed keys";
    case "back": return onlyKeys(event, ["kind"]) ? null : "back takes nothing";
    default: return "unknown event kind";
  }
}

/** The request validator of the four methods. Never throws; a message names the field, never a value. */
export function validateCloudSignInParams(method: MobileCloudSignInMethod, params: Args): string | null {
  const L = CLOUD_SIGN_IN_LIMITS;
  switch (method) {
    case "cloudSignIn.start":
      return onlyKeys(params, ["app", "width", "height"]) && typeof params.app === "string" && APP_ID.test(params.app)
        && int(params.width, 1, 10_000) && int(params.height, 1, 10_000) ? null : `${method} accepts only an app id, width and height`;
    case "cloudSignIn.frame":
      return onlyKeys(params, ["viewId", "after"]) && typeof params.viewId === "string" && VIEW_ID.test(params.viewId) && int(params.after, 0, Number.MAX_SAFE_INTEGER)
        ? null : `${method} accepts only viewId and after`;
    case "cloudSignIn.input": {
      if (!onlyKeys(params, ["viewId", "seq", "events"]) || typeof params.viewId !== "string" || !VIEW_ID.test(params.viewId) || !int(params.seq, 1, Number.MAX_SAFE_INTEGER)
        || !Array.isArray(params.events) || params.events.length < 1 || params.events.length > L.maxEvents) return `${method} accepts only viewId, seq and 1 to ${L.maxEvents} events`;
      for (const event of params.events) { const error = eventError(event); if (error) return `${method}: ${error}`; }
      return null;
    }
    case "cloudSignIn.stop":
      return onlyKeys(params, ["viewId"]) && typeof params.viewId === "string" && VIEW_ID.test(params.viewId) ? null : `${method} accepts only viewId`;
  }
}

/** The door the bridge authority calls. Only the managed cloud computer supplies one (electron/managed-one/host.ts); the phone can never construct it. */
export interface CloudSignInPort {
  request(method: MobileCloudSignInMethod, params: Record<string, unknown>, deviceId: string): Promise<CloudSignInReply>;
}
