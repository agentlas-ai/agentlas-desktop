/**
 * The card "continue with full access?" of one conversation. It is asked after the turn has ended, so nothing stands still while it is open, and in
 * a Goal the next turn starts on its own. In the owner's record (December 2026) 25 of 26 such cards that ended unanswered belonged to a Goal, and an
 * approval given after 58 seconds met that next turn and was thrown away (permission_escalation_chat_busy): the owner had said yes and the Goal went on
 * with the access that was not enough.
 *
 * Kept here, in memory only: which turn asked last (a later one joins the open card, and only its continuation may start), and which conversation has
 * an approval waiting for the Goal turn that is running now (that turn hands over at its next step boundary and asks nothing again).
 */
import { getDb } from "../store/db";
import { closePendingToolApprovalsOf, listPendingToolApprovals } from "../runtime/tool-approval";
import { PERMISSION_ESCALATION_TOOL } from "../../shared/permission-escalation";

/** The Goal's next turn after a new card. Every recorded answer of a person came within 58 seconds; the usual follow-up starts after 30. */
export const ESCALATION_ANSWER_WINDOW_MS = 90_000;
const LOOK_MS = 5_000;

const newest = new Map<string, symbol>();
const approved = new Set<string>();

export function escalationCardOpen(chatId: string): boolean {
  return listPendingToolApprovals().some((request) => request.chatId === chatId && request.tool === PERMISSION_ESCALATION_TOOL);
}

function ownerSpokeAfter(chatId: string, sinceIso: string): boolean {
  return Boolean(getDb().prepare("SELECT 1 FROM chat_messages WHERE chat_id = ? AND role = 'user' AND created_at > ? LIMIT 1").get(chatId, sinceIso));
}

/**
 * The turn that asks now. `newest()` is false once a later turn of the conversation has asked too. `watch(gone)` closes the open card once it no longer
 * asks anything: the owner wrote in the conversation since, or `gone` says so. A read that fails leaves the card as it is; a superseded offer leaves it
 * to the later one.
 */
export function beginEscalationOffer(chatId: string): { newest(): boolean; watch(gone: () => boolean): () => void } {
  const id = Symbol(chatId), since = new Date().toISOString();
  newest.set(chatId, id);
  const isNewest = (): boolean => newest.get(chatId) === id;
  return {
    newest: isNewest,
    watch: (gone) => {
      const timer = setInterval(() => {
        try { if (isNewest() && (gone() || ownerSpokeAfter(chatId, since))) closePendingToolApprovalsOf({ chatId, tool: PERMISSION_ESCALATION_TOOL }); }
        catch { /* looked at again */ }
      }, LOOK_MS);
      timer.unref?.();
      return () => clearInterval(timer);
    },
  };
}

/** The owner approved while the Goal's next turn was already running: that turn stops at its next step boundary (mcp/client.ts). */
export function escalationApprovalWaits(chatId: string): boolean { return approved.has(chatId); }
export function holdEscalationApproval(chatId: string): () => void { approved.add(chatId); return () => { approved.delete(chatId); }; }
