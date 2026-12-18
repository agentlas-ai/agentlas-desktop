import type { ChatRoom } from "@shared/agents-chat";
import { composeWithPolicy } from "@shared/turn-prediction";

// The editable follow-up the composer offers after an agent's answer. The words come from the prediction composer
// (shared/turn-prediction.ts, the core's rule and policy data): the agent's proposed next question when it is safe (short, one
// line, no mention, address or control character), else the policy's plain default. Never repeat arbitrary instructions from history.
export function predictFollowUp(room: ChatRoom, ko: boolean, now = Date.now()) {
  const last = room.messages.at(-1);
  if (!last || last.kind !== "agent" || !last.text.trim() || last.a2ui?.actions?.length ||
      room.archived || room.needsFetch || room.waitingFor.length || room.requests?.some(q => q.pending.length) ||
      room.discussion?.status === "running" || room.discussion?.status === "paused" ||
      !room.members.some(m => m.id === last.senderId && m.status === "joined")) return;
  const created = Date.parse(last.createdAt);
  const until = created + 15 * 60_000;
  if (!(created <= now + 30_000 && now < until)) return;

  const prediction = composeWithPolicy({
    now_ms: now,
    locale: ko ? "ko" : "en",
    goal: null,
    suggested: typeof room.nextQuestion === "string" ? room.nextQuestion : null,
    plain_offer: true,
  });
  if (prediction.decision !== "offer" || !prediction.text) return;
  return { id: last.id, until, text: prediction.text };
}
