/*
 * "This turn read what a group room said": those words must not become the personal agent's memory (decision: a group keeps
 * no operating memory of its own and the personal agent is a secretary, not a member; audit N-F12 / item 5).
 *
 * The host - never the model - records the text a room-reading tool returned (team-control-server.ts dispatchOneSupervisorTool, only
 * for tools whose result is room content: see roomContentToolCall). At the end of such a turn the memory step (mcp/client.ts) keeps
 * only the candidates that rest on what the OWNER said in that turn (ownerGroundedEvents below) and drops the rest. Comparing a
 * candidate with the room's text and dropping what "restates" it leaked whenever the model rephrased or translated the room's words
 * (5 of 8 rewrites passed; a memory's `content` is English by contract, so a Korean room mostly passed). Turned around, the
 * miss goes the safe way: a room fact cannot pass, and an owner fact the model worded far from the owner's own words is sometimes
 * not kept (/ direction). A status read without a task, a list of approvals, or `one_chat_send` (a message INTO a room)
 * returns no room content and changes nothing.
 *
 * In memory only: a record lives for the turn's run id, is dropped once the turn has used it, the table is capped (64 turns),
 * each record is capped (32 KB) and ages out (6 h).
 */
import { parseMemoryEvents, type RawMemoryEvent } from "../memory/events";

interface Mark { at: number; text: string }
const marks = new Map<string, Mark>();
const CAP = 64;
const TEXT_CAP = 32 * 1024;
const TTL_MS = 6 * 60 * 60_000;
/** A turn whose run id the binding did not carry is recorded under the chat alone (never silently dropped). */
const ANY_RUN = "*";

const keyOf = (chatId: string, runId: string): string => `${chatId}\u0000${runId}`;

function remember(chatId: string, runId: string, text: string, now: number): void {
  for (const [key, mark] of marks) if (now - mark.at > TTL_MS) marks.delete(key);
  const key = keyOf(chatId, runId);
  const prior = marks.get(key)?.text ?? "";
  marks.set(key, { at: now, text: `${prior}\n${text}`.slice(-TEXT_CAP) });
  while (marks.size > CAP) { const oldest = marks.keys().next().value; if (oldest === undefined) break; marks.delete(oldest); }
}

/** Records the room content a tool returned to this turn. `text` is the tool result as the model saw it. */
export function recordTurnRoomContent(chatId: string | null | undefined, runId: string | null | undefined, text: string, now = Date.now()): void {
  if (!chatId || !text.trim()) return;
  remember(chatId, runId || ANY_RUN, text, now);
}

export function forgetTurnMemoryExclusion(chatId: string | null | undefined, runId: string | null | undefined): void {
  if (!chatId) return;
  marks.delete(keyOf(chatId, runId || ANY_RUN));
  marks.delete(keyOf(chatId, ANY_RUN));
}




/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.37). */
type restatesRoomContentTsSig = (candidate: string, roomText: string) => boolean;

/** The room text recorded for this turn, or null when the turn read no room content. Consumes nothing. */
export function turnRoomContent(chatId: string | null | undefined, runId: string | null | undefined): string | null {
  if (!chatId) return null;
  const parts = [marks.get(keyOf(chatId, runId || ANY_RUN))?.text, marks.get(keyOf(chatId, ANY_RUN))?.text].filter((value): value is string => Boolean(value?.trim()));
  return parts.length ? parts.join("\n") : null;
}

/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type roomContentToolCallTsSig = (name: string, input: Record<string, unknown>) => boolean;


/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.37). */
type groundedInOwnerWordsTsSig = (event: Pick<RawMemoryEvent, "content" | "content_native" | "suggested_scope" | "memory_kind">, ownerText: string, roomText: string) => boolean;

/**
 * The memory step of a turn that read room content: of the model's own candidates (its reply envelope plus the notes it recorded),
 * only those that rest on the owner's words in this turn are kept. `ownerText` is what the owner wrote in this turn ("" when the
 * host wrote the turn's prompt: then nothing the turn learned came from the owner and nothing is kept). Returns the reply text
 * without its envelope and the candidates to keep, to be handed to the ordinary curation as carried events, plus how many were dropped.
 */
export function ownerGroundedEvents(
  replyText: string,
  carried: readonly RawMemoryEvent[],
  roomText: string,
  ownerText: string,
): { replyText: string; events: RawMemoryEvent[]; dropped: number } {
  const parsed = parseMemoryEvents(replyText);
  const all = [...carried, ...parsed.events];
  const events = all.filter((event) => groundedInOwnerWords(event, ownerText, roomText));
  return { replyText: parsed.cleanedText, events, dropped: all.length - events.length };
}

// ---- Rust group `one` (AGENTLAS_RUST_ONE; agentlas-core crates/desktop-one). The TypeScript originals above keep the *Ts names. ----
import { rustRequired } from "../rust-core/gate";
import { oneRust } from "../rust-core/one-call";
export function restatesRoomContent(...args: Parameters<restatesRoomContentTsSig>): ReturnType<restatesRoomContentTsSig> {
  return rustRequired("one", "one.turn-memory-exclusion.restatesRoomContent", (core) => oneRust<ReturnType<restatesRoomContentTsSig>>(core, "tme_restates", { candidate: args[0], roomText: args[1] }));
}
export function roomContentToolCall(...args: Parameters<roomContentToolCallTsSig>): ReturnType<roomContentToolCallTsSig> {
  return rustRequired("one", "one.turn-memory-exclusion.roomContentToolCall", (core) => oneRust<ReturnType<roomContentToolCallTsSig>>(core, "tme_tool", { name: args[0], input: args[1] }));
}
export function groundedInOwnerWords(...args: Parameters<groundedInOwnerWordsTsSig>): ReturnType<groundedInOwnerWordsTsSig> {
  return rustRequired("one", "one.turn-memory-exclusion.groundedInOwnerWords", (core) => oneRust<ReturnType<groundedInOwnerWordsTsSig>>(core, "tme_grounded", { event: args[0], ownerText: args[1], roomText: args[2] }));
}
