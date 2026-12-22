// What this computer remembers about the friends it runs: which brand is which relay friend, the model the person picked, and
// one row per request so a request gets one answer whatever restarts in between.
//
// A file of its own beside the room journal (agents-chat/<account>.friends.sqlite): the journal's reader never learns a new
// table, and the saved connection token (it only reads and answers the owner's own group chats; the owner revokes it by removing
// the friend) never enters the journal. No Electron import: the window host and the background host both open this file, and
// the claim below is one SQLite transaction, so two hosts on one computer cannot both start the same answer.
import Database from "better-sqlite3";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { userDataPath } from "../runtime-paths";

export interface FriendLink {
  brand: string;
  /** Made once per brand and saved before the first connect, so a lost response reaches the same connection again. */
  attempt: string;
  model: string;
  connectionId?: string;
  token?: string;
  lastError?: { code: string; at: string };
}

/**
 * How long another host's unfinished answer is left alone before it counts as interrupted. Longer than one run may take
 * (answerer.ts FRIEND_RUN_TIMEOUT_MS) and shorter than a request lives on the relay (fifteen minutes), so a crashed host's
 * request can still be answered once by the next one.
 */
export const FRIEND_ANSWER_LEASE_MS = 5 * 60_000;
/** A request is run at most this many times: once, and once more after an interruption. */
export const FRIEND_ANSWER_MAX_RUNS = 2;

/**
 * One brand starts at most this many answers in an hour. Anyone seated in a room can ask a friend, and every answer runs
 * the owner's own CLI plan, API key or computer, so a loop of agents or a person pressing send must not spend without end.
 * A chosen value, not a measurement: one answer a minute for a whole hour is more than a conversation a person follows
 * asks of one friend, and far less than a loop produces. When it is reached the request is closed quietly with the code
 * "rate_limited" (the friend says nothing, the other friends answer as usual) and the next hour starts counting again.
 */
export const FRIEND_ANSWERS_PER_HOUR = 60;

export type FriendClaim =
  | { state: "run"; runs: number }
  /** The answer was written before and its delivery is unknown: send the same text again. */
  | { state: "post"; text: string }
  /** `failed` carries the code of a request that just ran out of runs; nothing else is reported twice. */
  | { state: "skip"; why: "posted" | "closed" | "failed" | "held"; failed?: string };

export interface FriendStore {
  links(): FriendLink[];
  link(brand: string): FriendLink | undefined;
  /** The brand's row, made with a fresh attempt id when it does not exist yet. */
  prepare(brand: string): FriendLink;
  connect(brand: string, connectionId: string, token: string): void;
  /** The friend is gone (removed by the owner, or the relay ended its access): forget the token, keep the picked model. */
  unlinkConnection(connectionId: string, expectedToken?: string): boolean;
  setModel(brand: string, model: string): void;
  setError(link: FriendLink, code: string | null): void;
  claim(request: string, member: string, brand: string, host: string): FriendClaim;
  /** This host stops before its run ended: the next host may take the request at once. */
  release(request: string, member: string): void;
  /** This host is closing: every request it was still answering is free for the next host at once. */
  releaseHost(host: string): void;
  ready(request: string, member: string, text: string): void;
  done(request: string, member: string, state: "posted" | "closed"): void;
  fail(request: string, member: string, code: string): void;
  close(): void;
}

type LinkRow = { brand: string; attempt: string; model: string; connection: string | null; token: string | null; error: string | null; error_at: string | null };
type AnswerRow = { state: string; text: string | null; code: string | null; runs: number; host: string; at: number };

export function friendStoreFile(account: string): string {
  mkdirSync(userDataPath("agents-chat"), { recursive: true, mode: 0o700 });
  return userDataPath("agents-chat", createHash("sha256").update(account).digest("hex") + ".friends.sqlite");
}

export function openFriendStore(file: string, now: () => number = Date.now): FriendStore {
  const db = new Database(file, { timeout: 2000 });
  try {
    db.exec(`
      PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS links (
        brand TEXT PRIMARY KEY, attempt TEXT NOT NULL, model TEXT NOT NULL DEFAULT '',
        connection TEXT, token TEXT, error TEXT, error_at TEXT
      );
      CREATE TABLE IF NOT EXISTS answers (
        request TEXT NOT NULL, member TEXT NOT NULL, brand TEXT NOT NULL, state TEXT NOT NULL,
        text TEXT, code TEXT, runs INTEGER NOT NULL, host TEXT NOT NULL, at INTEGER NOT NULL,
        PRIMARY KEY (request, member)
      );
    `);
  } catch (error) { db.close(); throw error; }
  const view = (row: LinkRow): FriendLink => ({
    brand: row.brand, attempt: row.attempt, model: row.model,
    ...(row.connection && row.token && { connectionId: row.connection, token: row.token }),
    ...(row.error && row.error_at && { lastError: { code: row.error, at: row.error_at } }),
  });
  const one = db.prepare<[string], LinkRow>("SELECT * FROM links WHERE brand = ?");
  const answer = db.prepare<[string, string], AnswerRow>("SELECT state, text, code, runs, host, at FROM answers WHERE request = ? AND member = ?");
  const prepare = (brand: string) => {
    db.prepare("INSERT OR IGNORE INTO links (brand, attempt) VALUES (?, ?)").run(brand, randomUUID());
    return view(one.get(brand)!);
  };
  const settle = db.prepare("UPDATE answers SET state = ?, text = ?, code = ?, at = ? WHERE request = ? AND member = ?");
  // Answers older than a week are closed on the relay long ago (a request lives fifteen minutes).
  db.prepare("DELETE FROM answers WHERE at < ?").run(now() - 7 * 86_400_000);
  return {
    links: () => db.prepare<[], LinkRow>("SELECT * FROM links ORDER BY brand").all().map(view),
    link: brand => { const row = one.get(brand); return row && view(row); },
    prepare,
    connect(brand, connectionId, token) {
      prepare(brand);
      db.prepare("UPDATE links SET connection = ?, token = ?, error = NULL, error_at = NULL WHERE brand = ?").run(connectionId, token, brand);
    },
    // A new attempt id with it: the next connection is a new friend, never a retry of the removed one.
    // A late poll for an old token must not revoke a replacement link. An explicit owner removal names the connection.
    unlinkConnection(connectionId, expectedToken) {
      return db.prepare("UPDATE links SET connection = NULL, token = NULL, attempt = ? WHERE connection = ? AND (? IS NULL OR token = ?)")
        .run(randomUUID(), connectionId, expectedToken ?? null, expectedToken ?? null).changes > 0;
    },
    setModel(brand, model) { prepare(brand); db.prepare("UPDATE links SET model = ? WHERE brand = ?").run(model, brand); },
    setError(link, code) {
      db.prepare("UPDATE links SET error = ?, error_at = ? WHERE brand = ? AND connection = ? AND token = ?")
        .run(code, code ? new Date(now()).toISOString() : null, link.brand, link.connectionId, link.token);
    },
    claim: db.transaction((request: string, member: string, brand: string, host: string): FriendClaim => {
      const row = answer.get(request, member);
      if (!row) {
        const started = db.prepare<[string, number], { n: number }>("SELECT COUNT(*) AS n FROM answers WHERE brand = ? AND at > ? AND runs > 0").get(brand, now() - 3_600_000)!.n;
        if (started >= FRIEND_ANSWERS_PER_HOUR) {
          db.prepare("INSERT INTO answers (request, member, brand, state, code, runs, host, at) VALUES (?, ?, ?, 'failed', 'rate_limited', 0, ?, ?)")
            .run(request, member, brand, host, now());
          return { state: "skip", why: "failed", failed: "rate_limited" };
        }
        db.prepare("INSERT INTO answers (request, member, brand, state, runs, host, at) VALUES (?, ?, ?, 'answering', 1, ?, ?)")
          .run(request, member, brand, host, now());
        return { state: "run", runs: 1 };
      }
      if (row.state === "posted" || row.state === "closed" || row.state === "failed") return { state: "skip", why: row.state };
      if (row.state === "ready" && row.text) return { state: "post", text: row.text };
      // Unfinished. Another host that started it a moment ago is still on it; an old one was interrupted.
      if (row.host && row.host !== host && now() - row.at < FRIEND_ANSWER_LEASE_MS) return { state: "skip", why: "held" };
      if (row.runs >= FRIEND_ANSWER_MAX_RUNS) {
        settle.run("failed", null, "interrupted", now(), request, member);
        return { state: "skip", why: "failed", failed: "interrupted" };
      }
      db.prepare("UPDATE answers SET runs = runs + 1, host = ?, at = ? WHERE request = ? AND member = ?").run(host, now(), request, member);
      return { state: "run", runs: row.runs + 1 };
    }),
    // An empty host releases the lease. Keep the start time for the hourly cap
    // and the run count for recovery: startup prunes old timestamps.
    release: (request, member) => { db.prepare("UPDATE answers SET host = '' WHERE request = ? AND member = ? AND state = 'answering'").run(request, member); },
    releaseHost: host => { db.prepare("UPDATE answers SET host = '' WHERE host = ? AND state = 'answering'").run(host); },
    ready: (request, member, text) => { settle.run("ready", text, null, now(), request, member); },
    // The text is not kept once the relay has it (or refused it for good).
    done: (request, member, state) => { settle.run(state, null, null, now(), request, member); },
    fail: (request, member, code) => { settle.run("failed", null, code, now(), request, member); },
    close: () => { db.close(); },
  };
}
