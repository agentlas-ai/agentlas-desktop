import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { electronAppVersion, userDataPath } from "../runtime-paths";
import type { RunnerRequest } from "./runner";

/**
 * A person starts to write: the CLIs for the two short questions before the message (claude-waiting-judge.ts) are started now, so that they
 * wait when the message is sent. After an answer the next ones are started anyway, but they end after ten minutes, and after a start of the app
 * there are none; the first message then started its own (0.4-0.7 s of its wait).
 *
 * What is remembered is how the questions were asked - instructions, model, effort - never a message, an answer or an environment. A CLI is
 * started by the ordinary code from today's program, account and environment (`prepareOnly`), asks nobody anything and costs no tokens.
 */
const FILE = "composing-prewarm.json";
const SCHEMA = "agentlas.composing-prewarm.v1";
const MAX_BYTES = 512 * 1024;
/** One per question. */
const MAX_ASKS = 2;
/** So often may they be started for nothing (a draft nobody sends, a conversation that asks no such question) before a real one is asked again. */
const MAX_UNUSED = 3;
const FIELDS = ["systemPrompt", "model", "longContext", "effort", "permission", "locale", "backendLabel", "surfaceGate", "outputSchema", "runtimeSource"] as const;
type Ask = Pick<RunnerRequest, (typeof FIELDS)[number]>;

let asks: Ask[] = [];
let read = false;
let unused = 0;
let written = "";
let writing: Promise<void> = Promise.resolve();
const same = (a: Ask, b: Ask): boolean => JSON.stringify(a) === JSON.stringify(b);

function load(): void {
  if (read) return;
  read = true;
  try {
    const file = path.join(userDataPath(), FILE), stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > MAX_BYTES) return;
    const text = fs.readFileSync(file, "utf8"), kept = JSON.parse(text) as { schemaVersion?: unknown; appVersion?: unknown; asks?: unknown };
    if (kept.schemaVersion !== SCHEMA || kept.appVersion !== electronAppVersion() || !Array.isArray(kept.asks)) return;
    written = text;
    if (!asks.length) asks = kept.asks.filter((ask): ask is Ask => Boolean(ask) && typeof ask.systemPrompt === "string").slice(-MAX_ASKS);
  } catch { /* never written, or not readable: the next message starts its own */ }
}

/** Called when one of the questions was asked; the last of each kind is kept, also for the next start of the app. */
export function rememberAskedJudge(request: RunnerRequest): void {
  load();
  unused = 0;
  const ask = Object.fromEntries(FIELDS.filter((field) => request[field] !== undefined).map((field) => [field, request[field]])) as unknown as Ask;
  asks = [...asks.filter((kept) => !same(kept, ask)), ask].slice(-MAX_ASKS);
  // Which was asked last does not matter: the same two in another order are not written again.
  const text = JSON.stringify({ schemaVersion: SCHEMA, appVersion: electronAppVersion(), asks: [...asks].sort((a, b) => (a.systemPrompt < b.systemPrompt ? -1 : 1)) });
  if (text === written || Buffer.byteLength(text) > MAX_BYTES) return;
  written = text;
  const file = path.join(userDataPath(), FILE), part = `${file}.${process.pid}.${randomUUID()}.tmp`;
  // One after another: the two questions are answered at nearly the same time, and the file with only the first must not be the last to arrive.
  writing = writing.then(async () => {
    if (text !== written) return;
    await fs.promises.writeFile(part, text, { encoding: "utf8", mode: 0o600, flag: "wx" });
    await fs.promises.rename(part, file);
  }).catch(() => { void fs.promises.rm(part, { force: true }).catch(() => undefined); });
}

/** Starts what is not waiting yet. `prepare` is the runner; it says whether it started one. Never throws. */
export async function prepareJudgesForComposing(prepare: (request: RunnerRequest) => Promise<boolean>): Promise<number> {
  load();
  if (!asks.length || unused >= MAX_UNUSED) return 0;
  const started = await Promise.all(asks.map((ask) => prepare({ ...ask, history: [], userPrompt: "", untrustedNoTools: true, judgmentOnly: true,
    askedEveryMessage: true, prepareOnly: true } as RunnerRequest).catch(() => false)));
  const count = started.filter(Boolean).length;
  if (count) unused += 1;
  return count;
}

export function forgetComposingPrewarmForTest(): void { asks = []; read = false; unused = 0; written = ""; }
