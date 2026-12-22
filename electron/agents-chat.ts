import { validDiscussionRequest } from "../shared/chat-discussion";
import { chatUploads } from "../shared/chat-content";
import { connectInviteFields, guideFirst, isContactId, validConnection, validDiagnosis, validRepair, type ChatContact } from "../shared/agents-chat";
import { CHAT_LIVE_WAIT_MS, batchIssue, canCheckStatus, statusReference, statusRequestId, chatSummary, chatScope, isRosterStamp, readFollowUp, type AgentsChatBridge, type ChatRequest, type ChatResult } from "../shared/agents-chat";
import { fetchWithHubSession, getAuthSession, getSessionCookieHeader, webBaseUrl } from "./auth";
import { chatHistory, wakeStats } from "./store/agents-chat";
import { isLocalBrandId, mergeLocalFriends } from "../shared/agents-chat-local";
import { invitationKey } from "./agents-chat-local/answerer";
import { loadFriendHost } from "./agents-chat-local/load";
import type { FriendHost } from "./agents-chat-local/host";

const actions = new Set(["local", "file", "artifact", "cancel_read", "list", "get", "create", "contacts", "local_model", "local_connect", "connect_invite", "disconnect", "repair", "summon", "revoke", "send", "send_batch", "discussion", "brief", "stop", "end", "close"]);
type Live = Exclude<ChatRequest, { action: "local" | "file" | "artifact" | "cancel_read" | "local_model" | "local_connect" }>;
// Per-read IDs stay local. Different windows can watch the same account and room.
const reads = new Map<string, AbortController>();
function readKey(account: string, roomId: string, readId: string) {
  return JSON.stringify([account, roomId, readId]);
}

// A missing or delayed snapshot must not unprotect a newer seat. Remember
// verified owner/id pairs only, bounded to one contacts page across accounts.
const maxContacts = 60;
const personalContacts = new Set<string>();
const contactKey = (account: string, id: string) => JSON.stringify([account, id]);

function hostedFriend(c: Record<string, unknown>): ChatContact["hosted"] {
  if (c.kind !== "model" || c.provider !== "agentlas") return;
  const kind = (c.hosted as { kind?: unknown } | undefined)?.kind;
  if (kind !== "served" && kind !== "personal") return;
  const error = (c.lastError as { code?: unknown } | undefined)?.code;
  // A hosted turn without credits closes quietly on the relay and phone.
  const failed = typeof error === "string" && error.length > 0 && error !== "credits" && error !== "insufficient_credits";
  return { kind, ...(failed && { replyFailed: true as const }) };
}

function modelFriend(value: unknown): Pick<ChatContact, "kind" | "model"> {
  const { providerLabel, model } = (value ?? {}) as Record<string, unknown>;
  return { kind: "model", ...(typeof providerLabel === "string" && typeof model === "string" &&
    { model: { label: providerLabel.slice(0, 40), model: model.slice(0, 120) } }) };
}

// Only fields the friends list shows. Nothing here is a credential.
function readContacts(value: unknown): ChatContact[] | undefined {
  if (!Array.isArray(value) || value.length > maxContacts) return;
  const out: ChatContact[] = [];
  for (const c of value as Record<string, unknown>[]) {
    if (!c || !isContactId(c.id) || typeof c.name !== "string" || typeof c.provider !== "string" ||
        (c.status !== "connected" && c.status !== "pending") || !Array.isArray(c.rooms)) return;
    const hosted = hostedFriend(c);
    out.push({
      id: c.id, name: c.name.slice(0, 80), provider: c.provider.slice(0, 40), status: c.status,
      lastSeenAt: typeof c.lastSeenAt === "string" && Number.isFinite(Date.parse(c.lastSeenAt)) ? c.lastSeenAt : null,
      ...(c.overdue === true && { overdue: true as const }),
      rooms: (c.rooms as Record<string, unknown>[]).filter(r => typeof r?.id === "string" && typeof r.title === "string")
        .slice(0, 40).map(r => ({ id: r.id as string, title: r.title as string })),
      wake: wakeStats(c.wake),
      ...(c.kind === "model" && modelFriend(c.model)),
      ...(hosted && { hosted }),
      ...(typeof (c.connector as { event?: unknown } | undefined)?.event === "boolean" && { answerAtOnce: (c.connector as { event: boolean }).event }),
    });
  }
  return out;
}

// Explicit wire projection: no persisted history, local metadata or invite
// credentials can hitch a ride on a refresh or a new room.
function payload(input: Live, guide = false) {
  switch (input.action) {
    case "list": return {};
    case "create": return { title: input.title, moderatorName: input.moderatorName, ...(input.connectionIds?.length && { connectionIds: input.connectionIds }) };
    case "contacts": return {};
    case "connect_invite": return connectInviteFields(guide);
    case "disconnect": case "repair": return { connectionId: input.connectionId };
    case "summon": return { roomId: input.roomId, connectionId: input.connectionId };
    case "get": return { roomId: input.roomId, revision: input.revision, waitMs: input.waitMs };
    case "send_batch": return { roomId: input.roomId, questions: input.questions, clientId: input.clientId };
    case "send": return {
      roomId: input.roomId, text: input.text, clientId: input.clientId, priority: input.priority,
      followUp: readFollowUp(input.followUp), attachments: input.attachments, expectedMentionIds: input.expectedMentionIds,
    };
    case "discussion": return {
      roomId: input.roomId, clientId: input.clientId, expectedVersion: input.expectedVersion, decision: input.decision,
      ...("goal" in input && input.goal !== undefined && { goal: input.goal }),
      ...("turnLimit" in input && input.turnLimit !== undefined && { turnLimit: input.turnLimit }),
      ...(input.decision === "start" && input.attachments && { attachments: input.attachments }),
    };
    case "brief": return {
      roomId: input.roomId, text: input.text, expectedVersion: input.expectedVersion,
      ...(input.text && input.expectedRoster && { expectedRoster: input.expectedRoster }),
    };
    case "revoke": return { roomId: input.roomId, memberId: input.memberId };
    default: return { roomId: input.roomId };
  }
}

// A 30 MiB batch becomes 40 MiB in base64, plus room text and metadata.
// Count the decoded HTTP body (including chunked/compressed responses) before
// parsing. Never acknowledge a revision if the snapshot was too large.
const responseLimit = 48 * 1024 * 1024;
async function readSnapshot(response: Response): Promise<(ChatResult & { relayVersion?: number }) | null> {
  if (!response.body) return null;
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > responseLimit) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, code: "response_too_large" };
      }
      parts.push(part.value);
    }
    return JSON.parse(Buffer.concat(parts, bytes).toString("utf8"));
  } catch {
    return null;
  } finally { reader.releaseLock(); }
}

async function relay(cookie: string, input: Live & { locale: "ko" | "en" }, cancel?: AbortSignal, guide = false) {
  const origin = webBaseUrl();
  const timeout = input.action === "get" || ("attachments" in input && input.attachments)
    ? 120_000 + (cancel ? CHAT_LIVE_WAIT_MS : 0) : input.action === "send" ? 45_000 : 12_000;
  return fetchWithHubSession(cookie, origin + "/api/agents-chat/live", {
    method: "POST", redirect: "error", cache: "no-store",
    headers: { Accept: "application/json", "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({ action: input.action === "end" ? "close" : input.action, locale: input.locale, relayVersion: 2, ...payload(input, guide) }),
  }, timeout, cancel);
}

// The friends that run on this computer (agents-chat-local/). They belong to the signed-in account and reach the relay through
// its guest address, the way any friend does. The host is loaded on first use (load.ts says why).
let friendHost: Promise<FriendHost> | undefined;
const friends = (): Promise<FriendHost> => friendHost ??= loadFriendHost()
  .then(({ createFriendHost }) => createFriendHost({ scope: () => chatScope(getAuthSession()), origin: webBaseUrl }))
  .catch(error => {
    // Let the next sync retry a failed startup instead of keeping a rejected promise for the life of the app.
    friendHost = undefined;
    throw error;
  });
let friendsTimer: ReturnType<typeof setInterval> | undefined;
/** Called once at startup: answer in the background from now on, and follow sign-in changes. */
export function startAgentFriends(): void {
  if (friendsTimer) return;
  const sync = () => { void friends().then(host => host.sync()).catch(() => undefined); };
  sync();
  friendsTimer = setInterval(sync, 30_000);
  friendsTimer.unref?.();
}

export const agentsChatRequest: AgentsChatBridge["request"] = async (account, input) => {
  if (!input || !actions.has(input.action)) return { ok: false, code: "invalid_request" };
  if (input.action === "local_model" || input.action === "local_connect") {
    if (!account || chatScope(getAuthSession()) !== account) return { ok: false, code: "sign_in_required" };
    if (!isLocalBrandId(input.brand)) return { ok: false, code: "invalid_request" };
    let host: FriendHost;
    try { host = await friends(); } catch { return { ok: false, code: "unavailable" }; }
    const list = (): Promise<ChatResult> => agentsChatRequest(account, { action: "contacts", locale: input.locale });
    if (input.action === "local_model") {
      if (typeof input.model !== "string" || !(await host.setModel(input.brand, input.model))) return { ok: false, code: "invalid_request" };
      return list();
    }
    // Make this brand a friend the relay knows: the owner's own invitation, used here and never shown.
    const before = await list();
    if (!before.ok) return before;
    const known = host.connectionOf(input.brand);
    if (known) {
      // A list can predate a concurrent join. Only the friend's authenticated poll can confirm revoked access.
      if (before.contacts?.some(contact => contact.id === known && contact.status === "connected")) return { ...before, connectionId: known };
      host.sync();
      return { ok: false, code: "unavailable" };
    }
    const invited = await relayRequest(account, { action: "connect_invite", locale: input.locale });
    const key = invited.ok ? invitationKey(invited.connection?.message) : undefined;
    if (!invited.ok || !invited.connection || !key) return { ok: false, code: invited.ok ? "invite_unavailable" : invited.code };
    const joined = await host.join(input.brand, key);
    if (!joined.ok) {
      // The invitation nobody used would stay in the friends list as a pending row.
      void relayRequest(account, { action: "disconnect", connectionId: invited.connection.connectionId, locale: input.locale }).catch(() => undefined);
      return joined;
    }
    const after = await list();
    return after.ok ? { ...after, connectionId: joined.connectionId } : after;
  }
  const result = await relayRequest(account, input);
  if (!result.ok || (!result.contacts && input.action !== "disconnect")) return result;
  // Without the local host the relay's own list still shows: every existing flow keeps working.
  try {
    const host = await friends();
    if (input.action === "disconnect") host.forget(input.connectionId);
    if (!result.contacts) return result;
    host.sync();
    return { ...result, contacts: mergeLocalFriends(result.contacts, await host.rows()) };
  } catch { return result; }
};

const relayRequest: AgentsChatBridge["request"] = async (account, input) => {
  if (!input || !actions.has(input.action) || input.action === "local_model" || input.action === "local_connect") return { ok: false, code: "invalid_request" };
  if (input.action === "brief" && (typeof input.text !== "string" || input.text.length > 1200 ||
      !Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 0 ||
      (input.expectedRoster !== undefined && !isRosterStamp(input.expectedRoster)))) {
    return { ok: false, code: "invalid_request" };
  }
  if (input.action === "cancel_read") {
    // Even a signed-out page can release its own pending read. Never hit the relay.
    if (typeof account !== "string" || typeof input.roomId !== "string" || typeof input.readId !== "string")
      return { ok: false, code: "invalid_request" };
    reads.get(readKey(account, input.roomId, input.readId))?.abort();
    return { ok: true };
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
  if (input.action === "file") {
    if (typeof input.roomId !== "string" || typeof input.postId !== "string" ||
        !Number.isInteger(input.index) || input.index < 0 || typeof input.save !== "boolean")
      return { ok: false, code: "invalid_request" };
    // Resolve the signed-in profile's local attachment. The renderer never
    // supplies a path, remote URL or bytes to write. No guest action opens a file.
    try {
      const db = chatHistory(account);
      const file = (() => {
        try { return db.file(input.roomId, input.postId, input.index); }
        finally { db.close(); }
      })();
      if (!file) return { ok: false, code: "file_missing" };
      if (!input.save) return { ok: true, bytes: Uint8Array.from(file.bytes) };
      const { dialog, shell } = await import("electron");
      const { writeFile } = await import("node:fs/promises");
      const name = file.name.replace(/[<>:"|?*\/]/g, "_").replace(/^[. ]+|[. ]+$/g, "") || "attachment";
      const chosen = await dialog.showSaveDialog({ defaultPath: name });
      if (chosen.canceled || !chosen.filePath) return { ok: false, code: "cancelled" };
      if (chatScope(getAuthSession()) !== account) return { ok: false, code: "session_changed" };
      await writeFile(chosen.filePath, file.bytes, { mode: 0o600 });
      shell.showItemInFolder(chosen.filePath);
      return { ok: true };
    } catch { return { ok: false, code: "local_storage" }; }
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
  if ((input.action === "disconnect" || input.action === "summon" || input.action === "repair") && !isContactId(input.connectionId))
    return { ok: false, code: "invalid_request" };
  if ((input.action === "disconnect" || input.action === "repair") &&
      personalContacts.has(contactKey(account, input.connectionId)))
    return { ok: false, code: "invalid_request" };
  if (input.action === "summon" && typeof input.roomId !== "string") return { ok: false, code: "invalid_request" };
  if (input.action === "create" && input.connectionIds !== undefined && (!Array.isArray(input.connectionIds) ||
      input.connectionIds.length > 12 || new Set(input.connectionIds).size !== input.connectionIds.length ||
      !input.connectionIds.every(isContactId))) return { ok: false, code: "invalid_request" };
  if (input.action === "send" && input.expectedMentionIds !== undefined) {
    const ids = input.expectedMentionIds;
    if (input.followUp || !Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length ||
        ids.some(id => typeof id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)))
      return { ok: false, code: "invalid_request" };
    const check = local(db => {
      const room = db.committed(input.roomId);
      return room?.mentionVersion === 1 && !room.archived &&
        ids.every(id => room.members.some(m => m.id === id && m.status === "joined"))
        ? { ok: true } : { ok: false, code: "mention_changed" };
    });
    if (!check.ok) return check;
  }
  if ((input.action === "send" || (input.action === "discussion" && input.decision === "start")) && input.attachments !== undefined) {
    const files = chatUploads(input.attachments);
    if (!files || (input.action === "send" && typeof input.text !== "string")) return { ok: false, code: "invalid_attachment" };
    const info = local(db => db.committed(input.roomId)?.attachmentsVersion === 1
      ? { ok: true } : { ok: false, code: "attachments_unavailable" });
    if (!info.ok) return info;
    input.attachments = files;
  }
  if (input.action === "discussion") {
    if (!validDiscussionRequest(input)) return { ok: false, code: "invalid_request" };
    const check = local(db => {
      const info = db.committed(input.roomId);
      if (!info || info.archived || info.discussionVersion !== 1) return { ok: false, code: "discussion_unavailable" };
      if (input.decision === "start" && input.attachments && info.goalTreeVersion !== 1)
        return { ok: false, code: "attachments_unavailable" };
      const current = info.discussion;
      const running = current?.status === "running", paused = current?.status === "paused";
      const allowed = input.decision === "start" ? !running && !paused : input.decision === "continue" ? paused
        : input.decision === "pause" ? running : running || paused;
      return allowed && (current?.version ?? 0) === input.expectedVersion
        ? { ok: true } : { ok: false, code: "conflict" };
    });
    if (!check.ok) return check;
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
    const statusId = statusRequestId(quote);
    if (!quote) return { ok: false, code: "invalid_request" };
    const check = local(db => {
      const info = db.committed(input.roomId);
      if (info?.archived || info?.followUpVersion !== 1) return { ok: false, code: "follow_up_unavailable" };
      if (statusId && (quote.text !== statusReference(statusId) || input.attachments !== undefined ||
          !canCheckStatus(info, db.post(input.roomId, statusId), quote.memberId, Date.now())))
        return { ok: false, code: "status_unavailable" };
      return info.members.some(m => m.status === "joined" && m.id === quote.memberId)
        ? { ok: true } : { ok: false, code: "recipient_unavailable" };
    });
    if (!check.ok) return check;
  }
  let watch: { key: string; controller: AbortController } | undefined;
  if (input.action === "get" && input.waitMs !== undefined) {
    if (!Number.isInteger(input.waitMs) || input.waitMs < 1 || input.waitMs > CHAT_LIVE_WAIT_MS ||
        input.summaryOnly || !Number.isSafeInteger(input.revision) || input.revision! < 0 ||
        typeof input.roomId !== "string" || typeof input.readId !== "string" || !input.readId || input.readId.length > 64)
      return { ok: false, code: "invalid_request" };
    const key = readKey(account, input.roomId, input.readId);
    if (reads.has(key)) return { ok: false, code: "conflict" };
    watch = { key, controller: new AbortController() };
  }
  if (input.action === "get" && input.revision !== undefined) {
    const check = local(db => {
      const saved = db.committed(input.roomId);
      if (watch && (saved?.liveVersion !== 1 || saved.archived)) return { ok: false, code: "invalid_request" };
      return saved && input.revision! <= saved.revision
        ? { ok: true }
        : { ok: false, code: "conflict" };
    });
    if (!check.ok) return check;
  }
  try {
    const cookie = getSessionCookieHeader();
    if (!cookie) return { ok: false, code: "sign_in_required" };
    if (watch) reads.set(watch.key, watch.controller);
    const send = async (guide: boolean) => {
      const response = await relay(cookie, input, watch?.controller.signal, guide);
      return { response, value: [401, 413, 429].includes(response.status) ? null : await readSnapshot(response) };
    };
    const { response, value } = input.action === "connect_invite" ? await guideFirst(send) : await send(false);
    if (response.status === 401) return { ok: false, code: "sign_in_required" };
    if (response.status === 413) return { ok: false, code: "invalid_attachment" };
    if (response.status === 429) return { ok: false, code: "rate_limited" };
    // If cancellation raced with body decoding, discard the frame before
    // touching the journal or marking a closed room as archived.
    if (watch?.controller.signal.aborted) return { ok: false, code: "cancelled" };
    const active = getAuthSession();
    if (cookie !== getSessionCookieHeader() || chatScope(active) !== account) {
      return { ok: false, code: "session_changed" };
    }
    // End the live room without erasing local history. Archive only after
    // confirmation, including a retry when the first response got lost.
    if (input.action === "end" && ((response.ok && value?.ok && value.relayVersion === 2 && Array.isArray(value.rooms)) ||
        (value?.ok === false && value.code === "room_not_found"))) {
      return local(db => {
        const room = db.archive(input.roomId);
        return room ? { ok: true, room } : { ok: false, code: "room_not_found" };
      });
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
      if (input.action === "contacts" || input.action === "connect_invite" || input.action === "disconnect" || input.action === "repair") {
        const contacts = readContacts((value as { contacts?: unknown }).contacts);
        if (!contacts) return { ok: false, code: "unavailable" };
        for (const contact of contacts) if (contact.hosted?.kind === "personal") {
          const key = contactKey(account, contact.id);
          personalContacts.delete(key);
          personalContacts.add(key);
          if (personalContacts.size > maxContacts) personalContacts.delete(personalContacts.values().next().value!);
        }
        if (input.action === "repair") {
          const message = (value as { message?: unknown }).message;
          const repair = validRepair(message);
          // A friend woken by another friend: the text belongs into that one's chat.
          const via = (value as { setup?: { viaConnectionId?: unknown } }).setup?.viaConnectionId;
          const repairInto = contacts.find(c => c.id === via)?.name;
          const diagnosis = validDiagnosis((value as { diagnosis?: unknown }).diagnosis);
          return message !== undefined && !repair ? { ok: false, code: "unavailable" } : { ok: true, contacts, ...(repair && { repair, ...(repairInto && { repairInto }) }), ...(diagnosis && { diagnosis }) };
        }
        if (input.action !== "connect_invite") return { ok: true, contacts };
        const connection = validConnection((value as { invitation?: unknown }).invitation);
        return connection ? { ok: true, contacts, connection } : { ok: false, code: "invite_unavailable" };
      } else if (input.action === "list") {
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
          if (input.action === "discussion" && (room.archived || room.discussionVersion !== 1 || !room.discussion))
            return { ok: false, code: "discussion_unavailable" };
          if (background) return { ok: true, summary: chatSummary(room) };
          // Bind the transient suggestion to this exact snapshot after persistence.
          if (room.revision === value.room!.revision && !room.archived &&
              room.messages.at(-1)?.id === value.room!.messages.at(-1)?.id)
            room.nextQuestion = value.room!.nextQuestion;
          return { ok: true, room };
        });
      }
    }
    return { ok: false, code: "unavailable" };
  } catch {
    return { ok: false, code: "network" };
  } finally {
    if (watch) reads.delete(watch.key);
  }
};
