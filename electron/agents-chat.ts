import { batchIssue, chatSummary, chatScope, isRosterStamp, readFollowUp, type AgentsChatBridge, type ChatRequest, type ChatResult } from "../shared/agents-chat";
import { fetchWithHubSession, getAuthSession, getSessionCookieHeader, webBaseUrl } from "./auth";
import { chatHistory } from "./store/agents-chat";

const actions = new Set(["local", "artifact", "list", "get", "create", "invite", "revoke", "send", "send_batch", "brief", "stop", "close"]);
type Live = Exclude<ChatRequest, { action: "local" | "artifact" }>;

// Explicit wire projection: no persisted history, local metadata or invite
// credentials can hitch a ride on a refresh or a new room.
function payload(input: Live) {
  switch (input.action) {
    case "list": return {};
    case "create": return { title: input.title, moderatorName: input.moderatorName };
    case "get": return { roomId: input.roomId, revision: input.revision };
    case "send_batch": return { roomId: input.roomId, questions: input.questions, clientId: input.clientId };
    case "send": return {
      roomId: input.roomId, text: input.text, clientId: input.clientId, priority: input.priority,
      followUp: readFollowUp(input.followUp),
    };
    case "brief": return {
      roomId: input.roomId, text: input.text, expectedVersion: input.expectedVersion,
      ...(input.text && input.expectedRoster && { expectedRoster: input.expectedRoster }),
    };
    case "revoke": return { roomId: input.roomId, memberId: input.memberId };
    default: return { roomId: input.roomId };
  }
}

async function relay(cookie: string, input: Live & { locale: "ko" | "en" }) {
  const origin = webBaseUrl();
  return fetchWithHubSession(cookie, origin + "/api/agents-chat/live", {
    method: "POST", redirect: "error", cache: "no-store",
    headers: { Accept: "application/json", "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({ action: input.action, locale: input.locale, relayVersion: 2, ...payload(input) }),
  }, 12_000);
}

export const agentsChatRequest: AgentsChatBridge["request"] = async (account, input) => {
  if (!input || !actions.has(input.action)) return { ok: false, code: "invalid_request" };
  if (input.action === "brief" && (typeof input.text !== "string" || input.text.length > 1200 ||
      !Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 0 ||
      (input.expectedRoster !== undefined && !isRosterStamp(input.expectedRoster)))) {
    return { ok: false, code: "invalid_request" };
  }
  const session = getAuthSession();
  if (!account || chatScope(session) !== account) {
    return { ok: false, code: "sign_in_required" };
  }
  const local = (fn: (db: ReturnType<typeof chatHistory>) => ChatResult): ChatResult => {
    try {
      const db = chatHistory(account);
      try { return fn(db); } finally { db.close(); }
    } catch { return { ok: false, code: "local_storage" }; }
  };
  if (input.action === "local") {
    return local(db => input.roomId ? { ok: true, room: db.read(input.roomId) } : { ok: true, rooms: db.list() });
  }
  if (input.action === "artifact") {
    if (typeof input.saved !== "boolean" || typeof input.roomId !== "string" || typeof input.postId !== "string")
      return { ok: false, code: "invalid_request" };
    return local(db => {
      const room = db.setArtifact(input.roomId, input.postId, input.saved);
      return room ? { ok: true, room } : { ok: false, code: "invalid_request" };
    });
  }
  if (input.action === "close") {
    // Remove local data first. The tombstone is also a durable close request:
    // a later list that still contains this ID retries the close, never a get.
    // Attempt both operations independently even if offline or out of space.
    const removed = local(db => { db.remove(input.roomId); return { ok: true, rooms: db.list() }; });
    try {
      const cookie = getSessionCookieHeader();
      if (cookie) void relay(cookie, input).then(res => res.body?.cancel()).catch(() => undefined);
    } catch { /* retried at next list */ }
    return removed;
  }
  if (input.action === "send_batch") {
    if (batchIssue(input.questions) || typeof input.clientId !== "string" || !input.clientId.trim() || input.clientId.length > 128 ||
        typeof input.roomId !== "string" || "priority" in input || "followUp" in input || "text" in input)
      return { ok: false, code: "invalid_request" };
    const check = local(db => {
      const info = db.committed(input.roomId);
      return info?.batchVersion === 1 && !info.archived ? { ok: true } : { ok: false, code: "batch_unavailable" };
    });
    if (!check.ok) return check;
  }
  if (input.action === "send" && input.followUp !== undefined) {
    // A malformed or stale targeted request must never turn into a room-wide send.
    const quote = readFollowUp(input.followUp);
    if (!quote) return { ok: false, code: "invalid_request" };
    const check = local(db => {
      const info = db.committed(input.roomId);
      if (info?.archived || info?.followUpVersion !== 1) return { ok: false, code: "follow_up_unavailable" };
      return info.members.some(m => m.status === "joined" && m.id === quote.memberId)
        ? { ok: true } : { ok: false, code: "recipient_unavailable" };
    });
    if (!check.ok) return check;
  }
  if (input.action === "get" && input.revision !== undefined) {
    const check = local(db => {
      const saved = db.committed(input.roomId);
      return saved && input.revision! <= saved.revision
        ? { ok: true }
        : { ok: false, code: "conflict" };
    });
    if (!check.ok) return check;
  }
  try {
    const cookie = getSessionCookieHeader();
    if (!cookie) return { ok: false, code: "sign_in_required" };
    const response = await relay(cookie, input);
    if (response.status === 401) return { ok: false, code: "sign_in_required" };
    if (response.status === 429) return { ok: false, code: "rate_limited" };
    const value = await response.json().catch(() => null) as (ChatResult & { relayVersion?: number }) | null;
    const active = getAuthSession();
    if (cookie !== getSessionCookieHeader() || chatScope(active) !== account) {
      return { ok: false, code: "session_changed" };
    }
    if (value?.ok === false && typeof value.code === "string") {
      if (value.code === "room_not_found" && input.action === "get") {
        return local(db => {
          const room = db.archive(input.roomId);
          return room ? { ok: true, room } : { ok: false, code: value.code };
        });
      }
      return { ok: false, code: value.code };
    }
    if (response.ok && value?.ok === true && value.relayVersion === 2) {
      if (input.action === "list") {
        if (Array.isArray(value.rooms)) return local(db => {
          const rooms = db.list(value.rooms);
          const visible = new Set(rooms.map(room => room.id));
          for (const { id } of value.rooms!.filter(room => !visible.has(room.id)).slice(0, 6)) {
            void relay(cookie, { action: "close", locale: input.locale, roomId: id }).then(res => res.body?.cancel()).catch(() => undefined);
          }
          return { ok: true, rooms };
        });
      } else if (input.action === "get" && input.revision !== undefined && value.unchanged) {
        return { ok: true, unchanged: true };
      } else if (value.room && (input.action === "create" || value.room.id === input.roomId)
        && Array.isArray(value.room.members) && Array.isArray(value.room.messages) && Array.isArray(value.room.waitingFor)) {
        if (value.room.brief?.roster !== undefined && !isRosterStamp(value.room.brief.roster))
          return { ok: false, code: "unavailable" };
        return local(db => {
          const background = input.action === "get" && input.summaryOnly;
          const room = db.merge(value.room!, background);
          if (!room) return { ok: false, code: "room_not_found" };
          if (background) return { ok: true, summary: chatSummary(room) };
          if (input.action !== "invite") return { ok: true, room };
          const ticket = value.invite;
          if (!ticket?.text || ticket.shared !== true || !ticket.id || !Number.isFinite(Date.parse(ticket.expiresAt)))
            return { ok: false, code: "unavailable" };
          if (room.activeInviteId !== ticket.id) return { ok: false, code: "conflict" };
          return { ok: true, room, invite: ticket };
        });
      }
    }
    return { ok: false, code: "unavailable" };
  } catch {
    return { ok: false, code: "network" };
  }
};
