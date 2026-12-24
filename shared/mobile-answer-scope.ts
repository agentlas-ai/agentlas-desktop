/**
 * The place an answer from the paired phone says it is for. This computer stamps every approval and question card it sends
 * (`MobileBridgeScopeDto`), and the phone returns the stamp's account, chat and run with the answer, so an answer meant for another
 * conversation is refused (electron/mobile-bridge/authority.ts claimedChatOfAnswer).
 *
 * The check at the entrance did not know the returned stamp for three of these methods: every such answer came back "accepts only
 * id, decision and note", and the work that waited for it stood still until the card ran out.
 */
export const MOBILE_STAMPED_ANSWER_METHODS = [
  "browser.resolveApproval", "runtime.resolveToolApproval", "runtime.submitUserInput", "chat.question.close",
] as const;

const STAMP_KEYS = ["account", "project", "chat", "run"];

/** Null when `params` carries no stamp or a well-formed one, else what is wrong with it. */
export function mobileAnswerScopeError(params: Record<string, unknown>): string | null {
  if (params.scope === undefined) return null;
  const scope = params.scope;
  if (scope === null || typeof scope !== "object" || Array.isArray(scope)) return "scope must be an object";
  for (const [key, value] of Object.entries(scope)) {
    if (!STAMP_KEYS.includes(key)) return "scope accepts only account, project, chat and run";
    if (value !== null && (typeof value !== "string" || value.length < 1 || value.length > 256)) return `scope.${key} must be a bounded non-empty string or null`;
  }
  return null;
}

/** The Rust wire table of the bridge does not know the stamp and would refuse the frame (electron/mobile-bridge/rust-service.ts). */
export function isMobileStampedAnswerFrame(frame: unknown): boolean {
  const request = frame as { method?: unknown; params?: { scope?: unknown } | null } | null;
  return (MOBILE_STAMPED_ANSWER_METHODS as readonly unknown[]).includes(request?.method) && request?.params?.scope !== undefined;
}
