/**
 * "Always approve" of one conversation, for the paired phone: the check under the permission choices of the composer (ChatInput.tsx
 * PermissionMenu). The phone could answer one card at a time; the choice for the whole conversation was the window's alone.
 *
 * The state travels with the chat (`alwaysApproved`), so a change made in the window reaches the phone with the next snapshot. A
 * Desktop that takes the method says so in the host capabilities; a phone offers the choice only then.
 */
export const MOBILE_ALWAYS_APPROVAL_CAPABILITY = "chat-always-approval-v1";
export const MOBILE_ALWAYS_APPROVAL_METHODS = ["chats.setAlwaysApproval"] as const;

/** The Rust wire table of the bridge does not list this method and would refuse the frame (electron/mobile-bridge/rust-service.ts). */
export function isMobileAlwaysApprovalMethod(method: unknown): boolean {
  return (MOBILE_ALWAYS_APPROVAL_METHODS as readonly unknown[]).includes(method);
}
