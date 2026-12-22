// A friend that runs on this computer joins the owner's Agents Chat and answers there.
//
// It uses the relay's existing friend protocol and nothing else (web: src/lib/agents-chat/links.ts): the owner's own invitation
// key, then `connect` once, then `poll` and `reply` with the returned token. To the relay it is an ordinary friend, so every
// existing flow (group creation, summon, room view, the phone) works unchanged and the relay needs no change.
//
// One request, one answer:
//   - a request is claimed in the store before its model runs, so two hosts or two polls never start it twice;
//   - the answer text is saved before it is sent, and sent under an id made from the request, so a lost response or a restart
//     sends the same answer again and the relay keeps one;
//   - a run that fails posts no answer. Its cause is a code in the store (the friends list reads it) and the relay is told the
//     request is blocked, which is its own typed state, not a message.
//
// No Electron, no runtime and no sign-in import: the caller hands in the three ports (relay, store, runtime), so the window host,
// the background host and the tests run the same code.
import { localBrandJoinName } from "../../shared/agents-chat-local";
import { createHash } from "node:crypto";
import { localFriendPrompt, type FriendRecord } from "./prompt";
import type { FriendLink, FriendStore } from "./store";

/** POST to the relay's guest address. null: the request did not complete (network, timeout). */
export type GuestCall = (body: Record<string, unknown>, token?: string, signal?: AbortSignal) => Promise<{ status: number; data: Record<string, unknown> } | null>;

/** POST one JSON body to the relay's guest address. The token travels only in the Authorization header. */
export function guestCall(origin: () => string): GuestCall {
  return async (body, token, signal) => {
    const base = origin();
    const timeout = AbortSignal.timeout(body.action === "poll" ? 40_000 : body.action === "reply" ? 100_000 : 20_000);
    try {
      const response = await fetch(base + "/api/agents-chat/guest", {
        method: "POST", redirect: "error", cache: "no-store",
        headers: { Accept: "application/json", "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
        body: JSON.stringify(body), signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      const data = await response.json().catch(() => ({}));
      return { status: response.status, data: data && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : {} };
    } catch { return null; }
  };
}

export type FriendRunResult = { ok: true; text: string } | { ok: false; code: string };
/** The exact runtime and model a brand answers with right now. It never names another brand's runtime. */
export interface FriendTarget { name: string; model?: string; run(prompt: { system: string; user: string }, signal: AbortSignal): Promise<FriendRunResult> }
export interface FriendRuntime { resolve(brand: string, modelKey: string): Promise<{ ok: true; target: FriendTarget } | { ok: false; code: string }> }

export interface FriendPorts { guest: GuestCall; store: FriendStore; runtime: FriendRuntime; host: string; runTimeoutMs?: number }

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const tokenShape = /^[0-9a-f-]{36}\.[\w-]{43}$/;
const keyShape = /[A-Z2-7]{5}(?:-[A-Z2-7]{5}){3}/g;
/** A room post holds this many UTF-16 units (relay seatLimits.answerChars). */
export const FRIEND_ANSWER_CHARS = 4000;
const CONTEXT_MESSAGES = 30, CONTEXT_BYTES = 24_000;
/** One answer may take this long. Shorter than the store's lease, so a run is over before another host may take its request. */
export const FRIEND_RUN_TIMEOUT_MS = 4 * 60_000;
// A held poll or a model call can finish after the owner removed and re-added this brand.
function currentLink(store: FriendStore, link: FriendLink): boolean {
  const current = store.link(link.brand);
  return !!link.token && current?.token === link.token && current.connectionId === link.connectionId;
}

/** The id an answer is sent under: the same for the same request and member, on every host and after every restart. */
export function friendAnswerId(requestId: string, memberId: string): string {
  const made = createHash("sha256").update("agents-chat.local-friend:" + requestId + "." + memberId).digest("hex");
  return [made.slice(0, 8), made.slice(8, 12), "4" + made.slice(13, 16), "8" + made.slice(17, 20), made.slice(20, 32)].join("-");
}

export function friendAnswerText(text: string): string {
  const clean = text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/gu, "").trim();
  return clean.length > FRIEND_ANSWER_CHARS ? clean.slice(0, FRIEND_ANSWER_CHARS - 1).replace(/[\ud800-\udbff]$/u, "") + "…" : clean;
}

/** The single key in the owner's invitation text. The text itself is never stored. */
export function invitationKey(message: unknown): string | undefined {
  const keys = typeof message === "string" ? message.match(keyShape) : null;
  return keys?.length === 1 ? keys[0] : undefined;
}

/**
 * Make one brand a friend the relay knows, with the key of an invitation the owner's own session just issued. The attempt id
 * was saved before this call, so sending the identical body again after a lost response reaches the same connection.
 */
export async function joinFriend(ports: Pick<FriendPorts, "guest" | "store">, brand: { id: string; name: string }, key: string,
  signal?: AbortSignal): Promise<{ ok: true; connectionId: string } | { ok: false; code: string }> {
  const { attempt } = ports.store.prepare(brand.id);
  // `canForward: false`: this friend answers its own requests only; it never passes a notice on to another app.
  const body = { action: "connect", code: key, attempt, name: localBrandJoinName(brand.id, brand.name), provider: brand.id, canForward: false };
  const answer = await ports.guest(body, undefined, signal) ?? await ports.guest(body, undefined, signal);
  if (!answer) return { ok: false, code: "network" };
  const connection = answer.data.connection as { id?: unknown } | undefined;
  if (answer.status !== 200 || answer.data.ok !== true || typeof answer.data.token !== "string" || !tokenShape.test(answer.data.token) ||
      typeof connection?.id !== "string" || !uuid.test(connection.id)) {
    return { ok: false, code: typeof answer.data.code === "string" ? answer.data.code : "unavailable" };
  }
  ports.store.connect(brand.id, connection.id, answer.data.token);
  return { ok: true, connectionId: connection.id };
}

type Post = { id?: unknown; seq?: unknown; kind?: unknown; senderName?: unknown; text?: unknown; followUp?: { sourceName?: unknown; text?: unknown } };
type Page = { memberId?: unknown; title?: unknown; name?: unknown; brief?: { text?: unknown }; messages?: unknown; requests?: unknown };
const text = (value: unknown, max: number) => typeof value === "string" ? value.slice(0, max) : "";

/** What was said before the request, newest kept, oldest first. System notices and the request itself stay out. */
function conversation(messages: Post[], request: Post): FriendRecord[] {
  const out: FriendRecord[] = [];
  let bytes = 0;
  for (let i = messages.length - 1; i >= 0 && out.length < CONTEXT_MESSAGES; i--) {
    const post = messages[i];
    if (!post || post.kind === "system" || post.id === request.id || typeof post.text !== "string" || !post.text) continue;
    if (typeof post.seq === "number" && typeof request.seq === "number" && post.seq >= request.seq) continue;
    bytes += Buffer.byteLength(post.text) + Buffer.byteLength(text(post.senderName, 80));
    if (bytes > CONTEXT_BYTES) break;
    out.push({ from: text(post.senderName, 80), text: post.text });
  }
  return out.reverse();
}

export type FriendAnswerOutcome = "posted" | "kept" | "skipped" | "failed";

const running = new Set<string>();

/** Answer one request of one room, at most once. Never throws. */
export async function answerRequest(ports: FriendPorts, link: FriendLink, roomId: string, page: Page, request: Post,
  signal: AbortSignal): Promise<FriendAnswerOutcome> {
  if (!link.token || typeof request.id !== "string" || !uuid.test(request.id) || typeof page.memberId !== "string" || !uuid.test(page.memberId)) return "skipped";
  const requestId = request.id, memberId = page.memberId, token = link.token;
  const inFlight = ports.host + ":" + requestId + "." + memberId;
  if (running.has(inFlight)) return "skipped";
  running.add(inFlight);
  try {
    // A friend that cannot answer stays quiet: no words and no blocked mark, and the other friends' answers are untouched.
    // The code stays on this computer (the store). `pass` closes this friend's own part of the request on the relay at
    // once, as "away" (nobody's error), so the room does not wait for it. A relay that does not know `pass` refuses the
    // call and the part ends with the request, as before. It is sent once, when the request fails, not on later reads.
    const fail = async (code: string, first = true): Promise<FriendAnswerOutcome> => {
      ports.store.fail(requestId, memberId, code);
      ports.store.setError(link, code);
      if (first) await ports.guest({ action: "pass", roomId, replyTo: requestId, code }, token, signal).catch(() => null);
      return "failed";
    };
    const send = async (answer: string): Promise<FriendAnswerOutcome> => {
      const sent = await ports.guest({ action: "reply", roomId, replyTo: requestId, clientId: friendAnswerId(requestId, memberId),
        text: answer, receiptOnly: true }, token, signal).catch(() => null);
      // Unknown delivery: the saved text goes out again, under the same id, at the next check.
      if (!sent || sent.status >= 500 || sent.status === 429) return "kept";
      // A reply concerns one room seat, never the entire friend. Keep an unconfirmed gateway failure for retry.
      if ((sent.status === 401 || sent.status === 403) && typeof sent.data.code !== "string") return "kept";
      if (sent.status === 200 && sent.data.ok === true) { ports.store.done(requestId, memberId, "posted"); ports.store.setError(link, null); return "posted"; }
      // The owner stopped the request, it expired, or it was already answered: nothing more to send.
      ports.store.done(requestId, memberId, "closed");
      return "skipped";
    };
    const claim = ports.store.claim(requestId, memberId, link.brand, ports.host);
    if (claim.state === "post") return await send(claim.text);
    if (claim.state === "skip") {
      if (claim.failed) return await fail(claim.failed);
      if (claim.why === "failed") return "skipped";
      return "skipped";
    }
    const resolved = await ports.runtime.resolve(link.brand, link.model);
    if (signal.aborted || !currentLink(ports.store, link)) { ports.store.release(requestId, memberId); return "kept"; }
    if (!resolved.ok) return await fail(resolved.code);
    const { target } = resolved;
    const quote = request.followUp && typeof request.followUp.text === "string"
      ? { from: text(request.followUp.sourceName, 80), text: request.followUp.text.slice(0, 4000) } : undefined;
    const prompt = localFriendPrompt({
      identity: { name: text(page.name, 80) || target.name, brand: target.name, ...(target.model && { model: target.model }) },
      room: {
        title: text(page.title, 200), ...(text(page.brief?.text, 1200) && { brief: text(page.brief?.text, 1200) }),
        conversation: conversation(Array.isArray(page.messages) ? page.messages as Post[] : [], request),
        request: { from: text(request.senderName, 80), text: text(request.text, 8000), ...(quote && { quote }) },
      },
    });
    let result: FriendRunResult;
    const limit = new AbortController();
    const stop = () => limit.abort();
    signal.addEventListener("abort", stop, { once: true });
    const timer = setTimeout(stop, ports.runTimeoutMs ?? FRIEND_RUN_TIMEOUT_MS);
    try { result = await target.run(prompt, limit.signal); }
    catch { result = { ok: false, code: "run_failed" }; }
    finally { clearTimeout(timer); signal.removeEventListener("abort", stop); }
    // This host is shutting down: give the request back, the next host runs it once more (FRIEND_ANSWER_MAX_RUNS).
    if (signal.aborted || !currentLink(ports.store, link)) { ports.store.release(requestId, memberId); return "kept"; }
    if (limit.signal.aborted) return await fail("timeout");
    if (!result.ok) return await fail(result.code || "run_failed");
    const answer = friendAnswerText(result.text);
    if (!answer) return await fail("empty_answer");
    ports.store.ready(requestId, memberId, answer);
    return await send(answer);
  } catch {
    return "kept";
  } finally { running.delete(inFlight); }
}

export type FriendCheck = { state: "idle" | "answered" | "revoked" | "unreachable"; outcomes: FriendAnswerOutcome[] };

/** One check of one friend: read what waits for it and answer each request, one after another. */
export async function checkFriend(ports: FriendPorts, link: FriendLink, waitMs: number, signal: AbortSignal): Promise<FriendCheck> {
  if (!link.token || !link.connectionId || signal.aborted) return { state: "idle", outcomes: [] };
  const polled = await ports.guest({ action: "poll", waitMs, canForward: false }, link.token, signal).catch(() => null);
  if (signal.aborted || !currentLink(ports.store, link)) return { state: "idle", outcomes: [] };
  // Only a typed friend-level revocation ends polling. A gateway or room failure must not erase the saved connection.
  if (polled?.status === 401 && polled.data.code === "access_revoked") {
    const removed = ports.store.unlinkConnection(link.connectionId, link.token);
    return { state: removed ? "revoked" : "idle", outcomes: [] };
  }
  if (polled?.status !== 200 || !Array.isArray(polled.data.rooms)) return { state: "unreachable", outcomes: [] };
  const outcomes: FriendAnswerOutcome[] = [];
  for (const entry of polled.data.rooms as { roomId?: unknown; room?: Page }[]) {
    if (typeof entry?.roomId !== "string" || !entry.room || !Array.isArray(entry.room.requests)) continue;
    for (const request of entry.room.requests as Post[]) {
      if (signal.aborted || !currentLink(ports.store, link)) return { state: "answered", outcomes };
      const outcome = await answerRequest(ports, link, entry.roomId, entry.room, request, signal);
      outcomes.push(outcome);
    }
  }
  return { state: outcomes.length ? "answered" : "idle", outcomes };
}

/** The relay holds a check open this long at most (web: tools.ts assignmentWaitMs). */
export const FRIEND_HOLD_MS = 20_000;

/**
 * Keep every connected friend of one account checking until `signal` ends. One loop per friend, started when the friend
 * appears in the store and ended when it leaves; a friend the relay cannot be reached for backs off, up to a minute.
 */
export function runFriendLoops(ports: FriendPorts, signal: AbortSignal, options: { holdMs?: number; sleep?: (ms: number) => Promise<void> } = {}): { settle(): Promise<void>; refresh(): void } {
  const holdMs = options.holdMs ?? FRIEND_HOLD_MS;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>(resolve => {
    const timer = setTimeout(done, ms);
    function done() { clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); }
    signal.addEventListener("abort", done, { once: true });
  }));
  const loops = new Map<string, Promise<void>>();
  const loop = async (brand: string) => {
    let misses = 0;
    while (!signal.aborted) {
      const link = ports.store.link(brand);
      if (!link?.token) return;
      const { state, outcomes } = await checkFriend(ports, link, holdMs, signal);
      if (state === "revoked") return;
      misses = state === "unreachable" ? misses + 1 : 0;
      // A held check already waited; an unreachable relay or a kept answer waits before the next try.
      if (misses) await sleep(Math.min(60_000, 2_000 * 2 ** Math.min(misses - 1, 5)));
      // A request that stays open on the relay after it failed here (or is held by another host) comes back on every
      // check until it expires: nothing to do for it, so look again later, not at once.
      else if (state === "answered") await sleep(outcomes.every(outcome => outcome === "skipped") ? 15_000 : 1_000);
      else if (holdMs === 0) await sleep(1_000);
    }
  };
  const refresh = () => {
    if (signal.aborted) return;
    for (const link of ports.store.links()) {
      if (!link.token || loops.has(link.brand)) continue;
      const run = loop(link.brand).catch(() => undefined).finally(() => { if (loops.get(link.brand) === run) loops.delete(link.brand); });
      loops.set(link.brand, run);
    }
  };
  refresh();
  return { refresh, settle: async () => { while (loops.size) await Promise.all(loops.values()); } };
}
