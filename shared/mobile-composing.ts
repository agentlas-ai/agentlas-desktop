/**
 * The person began to write a message on the paired phone. The computer starts what every message waits for first
 * (electron/runtime/composing-prewarm.ts), as it does for its own message box. Says that someone is writing and in which conversation, never
 * what. Nothing is stored and nothing is asked of a model, so it is not a write and needs no receipt.
 */
export const MOBILE_COMPOSING_CAPABILITY = "composing-v1";
export const MOBILE_COMPOSING_METHODS = ["chats.composing"] as const;

/** The Rust wire table of the bridge does not list this method and would refuse the frame (electron/mobile-bridge/rust-service.ts). */
export function isMobileComposingMethod(method: unknown): boolean {
  return (MOBILE_COMPOSING_METHODS as readonly unknown[]).includes(method);
}
