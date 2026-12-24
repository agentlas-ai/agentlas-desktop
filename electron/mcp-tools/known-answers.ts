import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { userDataPath } from "../runtime-paths";

/**
 * What the network tool server said last - its greeting and its tool list - kept over a restart of the app (proxy-session.ts knownAnswers).
 * Without it the first message after every start waited about a second for that server to load, although nothing about it had changed.
 *
 * Only a head start: whatever is read here is compared with the server's own answer as soon as the server is there, exactly as an answer kept
 * in memory is. Another version of the app reads nothing. The file holds no key, no call, no result of a call and no permission.
 */
const FILE = "mcp-known-answers.json";
const SCHEMA = "agentlas.mcp-known-answers.v1";
const MAX_BYTES = 2 * 1024 * 1024;
/** One per runtime that connects; more would be left over from names no longer used. */
const MAX_ENTRIES = 8;
const SAVE_AFTER_MS = 1_000;

export interface KeptAnswers { greetings: Array<[string, unknown]>; answers: Array<[string, unknown]> }

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isEntry = (value: unknown, fits: (kept: Record<string, unknown>) => boolean): value is [string, unknown] =>
  Array.isArray(value) && value.length === 2 && typeof value[0] === "string" && isRecord(value[1]) && fits(value[1]);

let written: string | null = null;

export function readKeptAnswers(appVersion: string): KeptAnswers {
  const none: KeptAnswers = { greetings: [], answers: [] };
  try {
    const file = path.join(userDataPath(), FILE), stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > MAX_BYTES) return none;
    const text = fs.readFileSync(file, "utf8"), kept = JSON.parse(text) as Record<string, unknown>;
    if (kept.schemaVersion !== SCHEMA || kept.appVersion !== appVersion || !Array.isArray(kept.greetings) || !Array.isArray(kept.answers)) return none;
    written = text;
    return {
      greetings: kept.greetings.filter((entry) => isEntry(entry, (value) => isRecord(value.params))).slice(-MAX_ENTRIES),
      answers: kept.answers.filter((entry) => isEntry(entry, (value) => typeof value.target === "string" && isRecord(value.init)
        && typeof value.init.paramsKey === "string" && isRecord(value.init.result) && isRecord(value.tools) && Array.isArray(value.tools.tools))).slice(-MAX_ENTRIES),
    };
  } catch { return none; /* never written, or not readable: the server is waited for once */ }
}

let timer: NodeJS.Timeout | null = null;
/** Written a moment later and only when something changed: the same answers come back with every message. Failing to is no failure. */
export function keepAnswers(appVersion: string, current: () => KeptAnswers): void {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    const { greetings, answers } = current();
    const text = JSON.stringify({ schemaVersion: SCHEMA, appVersion, greetings: greetings.slice(-MAX_ENTRIES), answers: answers.slice(-MAX_ENTRIES) });
    if (text === written || Buffer.byteLength(text) > MAX_BYTES) return;
    const file = path.join(userDataPath(), FILE), part = `${file}.${process.pid}.${randomUUID()}.tmp`;
    void fs.promises.writeFile(part, text, { encoding: "utf8", mode: 0o600, flag: "wx" })
      .then(() => fs.promises.rename(part, file)).then(() => { written = text; })
      .catch(() => { void fs.promises.rm(part, { force: true }).catch(() => undefined); });
  }, SAVE_AFTER_MS);
  timer.unref?.();
}
