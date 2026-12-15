/*
 * The strict reader of the server's pointer (Agentlas 2.0 B8 / F-8). Split out of home.ts. Plain module, no import of home.ts.
 * Contracts: one-home-pointer.md §2 (the shape of the answer). Read by: home.ts (every pointer the server sent: GET and the 409 / 200 of every write).
 */

export const KID_RE = /^[A-Za-z0-9_-]{22}$/;

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export interface PointerView {
  home: { kind: "server" } | { kind: "desktop"; hostId: string; label?: string };
  pub: string | null;
  epoch: number;
  homeTrust: "confirmed" | "unconfirmed";
  claims: Array<Record<string, unknown>>;
  pendingDevices: Array<Record<string, unknown>>;
  devices: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

// Audit 59 B8 / F-8: the pointer is the server's text and some of its values become file names (`moveId` -> a folder under the staging folder that is removed at the end; `kid`, `claimId`, `hostId` -> compared and shown).
// `readPointer` therefore copies ONLY the fields this client knows, each checked against its shape, and drops what does not hold. A computer / phone name is cleaned like the server's `cleanLabel`
// (letters, digits, space and `-_.'()` only: control and bidirectional characters go) and cut. Nothing unknown is passed on (no `...rest`).
/** The shape of the server's `newMoveId` (store.ts: `mv_` + 18 random bytes as base64url = 24 characters). */
export const MOVE_ID_RE = /^mv_[A-Za-z0-9_-]{24}$/;
export const HOST_ID_RE = /^[A-Za-z0-9_.:-]{1,96}$/;
export const SHA_HEX_RE = /^[a-f0-9]{64}$/;

const LABEL_MAX = 64;
/** The same rule as the web's `cleanLabel` (claims.ts): letters, digits, space and `-_.'()`; everything else (control, bidirectional, zero-width) becomes a space; collapsed, trimmed, cut. */
export function cleanLabelTs(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.slice(0, 512).replace(/[^\p{L}\p{N} \-_.'()]/gu, " ").replace(/\s+/g, " ").trim();
  return Array.from(text).slice(0, LABEL_MAX).join("").trim() || undefined;
}

/** A time: the server sends numbers or ISO strings; a value of another kind is dropped. */
const timeVal = (v: unknown): number | string | undefined => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.length <= 40 ? v : undefined);

/** Audit 62 / (web `9676c75c`, pointer §20): a claim or a key line that WAITS because the sign-in was not a strong one (Google / Apple within 15 minutes): `{ reason, signinMethods, matureAt }`. Codes and a time only. The value is read every time, never cached: the notice can pull `matureAt` from 7 days to 3. */
export function readWaitTs(v: unknown): { reason: string; signinMethods: string[]; matureAt?: number | string } | undefined {
  if (!isRecord(v) || typeof v.reason !== "string" || !/^[a-z0-9_]{1,48}$/.test(v.reason)) return undefined;
  const methods = Array.isArray(v.signinMethods) ? v.signinMethods.filter((x): x is string => typeof x === "string" && /^[a-z0-9_-]{1,24}$/.test(x)).slice(0, 6) : [];
  const matureAt = timeVal(v.matureAt);
  return { reason: v.reason, signinMethods: methods, ...(matureAt !== undefined ? { matureAt } : {}) };
}

/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type readLeftoverListItemsTsSig = (raw: unknown, maxBytes: number) => Array<Record<string, unknown>>;

/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type readPointerTsSig = (value: unknown) => PointerView | null;

// ---- Rust group `one` (AGENTLAS_RUST_ONE; agentlas-core crates/desktop-one). The TypeScript originals above keep the *Ts names. ----
import { rustCall, rustRequired } from "../rust-core/gate";
import { oneRust } from "../rust-core/one-call";
export function cleanLabel(...args: Parameters<typeof cleanLabelTs>): ReturnType<typeof cleanLabelTs> {
  return rustCall("one", "one.home-pointer-read.cleanLabel", () => cleanLabelTs(...args), (core) => oneRust<ReturnType<typeof cleanLabelTs>>(core, "ptr_clean_label", { value: args[0] }) ?? undefined);
}
export function readWait(...args: Parameters<typeof readWaitTs>): ReturnType<typeof readWaitTs> {
  return rustCall("one", "one.home-pointer-read.readWait", () => readWaitTs(...args), (core) => oneRust<ReturnType<typeof readWaitTs>>(core, "ptr_wait", { v: args[0] }) ?? undefined);
}
export function readLeftoverListItems(...args: Parameters<readLeftoverListItemsTsSig>): ReturnType<readLeftoverListItemsTsSig> {
  return rustRequired("one", "one.home-pointer-read.readLeftoverListItems", (core) => oneRust<ReturnType<readLeftoverListItemsTsSig>>(core, "ptr_leftover", { raw: args[0], maxBytes: args[1] }));
}
export function readPointer(...args: Parameters<readPointerTsSig>): ReturnType<readPointerTsSig> {
  return rustRequired("one", "one.home-pointer-read.readPointer", (core) => oneRust<ReturnType<readPointerTsSig>>(core, "ptr_read", { value: args[0] }));
}
