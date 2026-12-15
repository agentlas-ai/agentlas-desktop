/*
 * The words of the shared-memory road in ONE place: what the desktop sends and how it reads every answer. PURE: no store, no network, no Electron. The words are the contract's, one meaning each; this file
 * changes only when the contract's example file (`shared-memory-wire.examples.json`, made from the server's own output) says so.
 *
 *   desktop -> server   POST /api/desktop/shared-memory       { hostId, cursor, items: [ put{row, replaces?} | said{id} | forget{id, fp} ] }
 *   answer              { results: [ ok{sid,seq,evicted?} | same{sid} | out{why} | full | forgotten | refused{why} | retry ], forgotAllSeq }   (one per item, in order)
 *   server -> desktop   GET  /api/desktop/shared-memory/pull?hostId=..&cursor=<n|none>[&page=<next>]
 *                       { seq, events: [ in{card} | out{id,why} | forgotten{id} ] (by number), forgotAllSeq }
 *                     | { reset: { why: new|far_behind|era, set: [card], forgotten: [id], forgotAllSeq, next }, seq }   (the whole set, in pages)
 *                     | { lost: true }
 * Text from the server is untrusted data: a card is read by `cardOf` into closed fields and never reaches a prompt from here.
 */
export type SharedKind = "fact" | "identity" | "boundary";
export type Boundary = { type: "no_proactive" | "quiet_hours"; from?: string; to?: string };
export interface WireRow {
  id: string; kind: SharedKind; text: string; en?: string; quote?: string; boundary?: Boundary;
  claimType?: string; verification?: string; saidAt: string; grounded: boolean;
}
export type PushItem =
  | { op: "put"; row: WireRow; replaces?: string[] }
  | { op: "said"; id: string }
  | { op: "forget"; id: string; fp: string };

export const ID_RE = /^[A-Za-z0-9_.:-]{1,64}$/;
export const FP_RE = /^[a-f0-9]{32}$/;



export const WIRE_LIMITS = Object.freeze({
  /** a push is at most 100 items and 240,000 bytes (the server's limits, with room for the keys) */ pushItems: 100, pushBodyBytes: 240_000,
  /** a put names at most 8 replaced cards */ replaces: 8,
  /** the card's words: 200 characters (English 300); a card that arrives may be up to 4,000 */ rowText: 200, rowEn: 300, cardText: 4_000,
});

/** A server card, read into closed fields; null when it is not one (never cut, never guessed). */
export interface Card {
  sid: string; kind: SharedKind; text: string; en: string | null; boundary: Boundary | null;
  claimType: "user" | "observed" | "inferred"; verification: "self_reported" | "unverified"; saidAt: string | null; by: string | null; seq: number | null;
  /** the id the adding desktop gave the line (a card this desktop said comes back under it) */ homeId: string | null;
}
/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.37). */
type boundaryOfTsSig = (raw: unknown) => Boundary | null;
/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.37). */
type cardOfTsSig = (raw: unknown) => Card | null;

// ───────────────────────── a push answer ─────────────────────────
export type PutAnswer =
  | { word: "ok"; sid: string; seq: number | null; evicted: { count: number; text: string; saidAt: string | null } | null }
  | { word: "same"; sid: string }
  | { word: "out"; why: string } | { word: "full" } | { word: "forgotten" } | { word: "refused"; why: string } | { word: "retry" } | { word: "unknown" };
/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type wordOfTsSig = (raw: unknown) => string;
/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type answerOfTsSig = (raw: unknown) => PutAnswer;
/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type pushClosedTsSig = (body: Record<string, unknown>) => boolean;
/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type eraOfBodyTsSig = (body: Record<string, unknown>) => number | null;
/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.37). */
type forgotAllSeqOfTsSig = (body: Record<string, unknown> | null | undefined) => number;

// ───────────────────────── a pull answer ─────────────────────────
export type Event = { seq: number; type: "in"; card: Card } | { seq: number; type: "out"; id: string; why: string } | { seq: number; type: "forgotten"; id: string };
export type PullAnswer =
  | { kind: "lost"; era: number | null }
  | { kind: "events"; seq: number; events: Event[]; forgotAllSeq: number; more: boolean; era: number | null }
  | { kind: "closed" }
  | { kind: "reset"; why: string; seq: number | null; set: Card[]; forgotten: string[]; forgotAllSeq: number; next: string | null; era: number | null };
/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type pullAnswerOfTsSig = (body: Record<string, unknown> | null | undefined) => PullAnswer | null;

// ---- Rust group `one` (AGENTLAS_RUST_ONE; agentlas-core crates/desktop-one). The TypeScript originals above keep the *Ts names. ----
import { rustRequired } from "../rust-core/gate";
import { oneRust } from "../rust-core/one-call";
export function boundaryOf(...args: Parameters<boundaryOfTsSig>): ReturnType<boundaryOfTsSig> {
  return rustRequired("one", "one.shared-memory-wire.boundaryOf", (core) => oneRust<ReturnType<boundaryOfTsSig>>(core, "wire_boundary", { raw: args[0] }));
}
export function cardOf(...args: Parameters<cardOfTsSig>): ReturnType<cardOfTsSig> {
  return rustRequired("one", "one.shared-memory-wire.cardOf", (core) => oneRust<ReturnType<cardOfTsSig>>(core, "wire_card", { raw: args[0] }));
}
export function wordOf(...args: Parameters<wordOfTsSig>): ReturnType<wordOfTsSig> {
  return rustRequired("one", "one.shared-memory-wire.wordOf", (core) => oneRust<ReturnType<wordOfTsSig>>(core, "wire_word", { raw: args[0] }));
}
export function answerOf(...args: Parameters<answerOfTsSig>): ReturnType<answerOfTsSig> {
  return rustRequired("one", "one.shared-memory-wire.answerOf", (core) => oneRust<ReturnType<answerOfTsSig>>(core, "wire_answer", { raw: args[0] }));
}
export function pushClosed(...args: Parameters<pushClosedTsSig>): ReturnType<pushClosedTsSig> {
  return rustRequired("one", "one.shared-memory-wire.pushClosed", (core) => oneRust<ReturnType<pushClosedTsSig>>(core, "wire_push_closed", { body: args[0] }));
}
export function eraOfBody(...args: Parameters<eraOfBodyTsSig>): ReturnType<eraOfBodyTsSig> {
  return rustRequired("one", "one.shared-memory-wire.eraOfBody", (core) => oneRust<ReturnType<eraOfBodyTsSig>>(core, "wire_era", { body: args[0] }));
}
export function forgotAllSeqOf(...args: Parameters<forgotAllSeqOfTsSig>): ReturnType<forgotAllSeqOfTsSig> {
  return rustRequired("one", "one.shared-memory-wire.forgotAllSeqOf", (core) => oneRust<ReturnType<forgotAllSeqOfTsSig>>(core, "wire_forgot", { body: args[0] }));
}
export function pullAnswerOf(...args: Parameters<pullAnswerOfTsSig>): ReturnType<pullAnswerOfTsSig> {
  return rustRequired("one", "one.shared-memory-wire.pullAnswerOf", (core) => oneRust<ReturnType<pullAnswerOfTsSig>>(core, "wire_pull", { body: args[0] }));
}
