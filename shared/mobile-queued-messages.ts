/**
 * The messages a person queued behind a running turn, for the paired phone: see them, take one back, and get the words back when
 * the turn is stopped. The Desktop window has had all three (the strip over the composer, `invoke:unsteer`, `chat:stop`); the phone
 * only knew how many were waiting, and its Stop threw the words away.
 *
 * A Desktop that answers these methods says so in the host capabilities. A phone never sends them to one that does not, and an older
 * phone keeps `invoke.cancel`, which is unchanged.
 */
export const MOBILE_QUEUED_MESSAGES_CAPABILITY = "queued-messages-v1";
/**
 * The messages this computer held back: it stopped while it was handing them to a turn, or it could not tell whether the running
 * turn read them. They are never sent by themselves (one that still waited its turn simply runs after a restart). The window puts them
 * back in its composer when the conversation is opened; the phone lists them and takes one back when the person asks. A capability of
 * its own: a Desktop that lists waiting messages does not yet list held ones.
 */
export const MOBILE_HELD_MESSAGES_CAPABILITY = "held-messages-v1";
export const MOBILE_QUEUED_MESSAGE_METHODS = ["invoke.queue", "invoke.unqueue", "invoke.stop", "invoke.held", "invoke.returnHeld"] as const;
export const MOBILE_QUEUED_MESSAGE_WRITE_METHODS = ["invoke.unqueue", "invoke.stop", "invoke.returnHeld"] as const;

/** The Rust wire table of the bridge does not list these methods and would refuse the frame (electron/mobile-bridge/rust-service.ts). */
export function isMobileQueuedMessageMethod(method: unknown): boolean {
  return (MOBILE_QUEUED_MESSAGE_METHODS as readonly unknown[]).includes(method);
}

/** One waiting message as the list shows it. `text` is what the person wrote, without the attachment marker. */
export interface MobileQueuedMessage {
  id: string;
  /** At most MOBILE_QUEUED_PREVIEW_CHARS; the row shows a line or two. */
  text: string;
  hasFiles: boolean;
  queuedAt: string;
}
export const MOBILE_QUEUED_PREVIEW_CHARS = 2_000;

/** A message that was taken back: the full words, for the phone's composer. Files stay on this computer and are chosen again. */
export interface MobileWithdrawnMessage {
  id: string;
  text: string;
  hasFiles: boolean;
  /** The words did not fit in one answer (MOBILE_WITHDRAWN_TEXT_BYTES); `text` is then empty. */
  omitted?: true;
}
/** The answer is kept for a resend (replay ledger, 256 KiB each), so all the words of one Stop stay under that. */
export const MOBILE_WITHDRAWN_TEXT_BYTES = 192 * 1024;

/** One held message as the list shows it. */
export interface MobileHeldMessage extends MobileQueuedMessage {
  /** A turn may have read it before the computer lost sight of it: sending it again could say it twice. */
  maybeRead: boolean;
}
/** "gone": it is not held any more (sent, or never this conversation's); "too-long": it stays held, to be taken back at the computer. */
export type MobileReturnHeldResult = { items: MobileHeldMessage[] } & (
  { status: "returned"; message: MobileWithdrawnMessage } | { status: "gone" | "too-long" });

export interface MobileUnqueueResult { removed: boolean; items: MobileQueuedMessage[] }
export interface MobileStopResult { status: "requested" | "already-requested" | "not-found"; withdrawn: MobileWithdrawnMessage[] }
