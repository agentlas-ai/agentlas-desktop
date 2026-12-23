import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { getDb } from "../store/db";
import { homeTree } from "../home/home-tree";
import { answerStartIn, storedAnswerStarts } from "../store/chats";
import { listPendingConfirmations } from "../confirm";
import { listAutomations, listRunHistory } from "../store/automations";
import { getLatestInvocationRunReceipt } from "../store/run-events";
import { userDataDir } from "../runtime-paths";
import { automationRunNeedsAttention } from "../../shared/automation-attention";
import { isInterruptedPartial } from "../../shared/interrupted-partial";
import { noticePreview } from "../../shared/notice-preview";
import {
  MOBILE_WORKSPACE_V2_SCHEMA, WORKSPACE_MORNING_ENTITY_ID, WORKSPACE_MORNING_TIME_RE,
  type WorkspaceMorning, type WorkspaceMorningItem, type WorkspaceMorningReason,
} from "../../shared/mobile-workspace-v2";
import type { MobilePushNotice } from "./push";
import { sanitizeMobileBridgeText, stripMobileBridgeControlFences } from "./sanitize";

/*
 * The morning brief: once a day, at the time the owner chose on the phone, one push that says what waits, what stopped and what finished across every project,
 * and a page that lists them. OFF until the owner turns it on.
 *
 * It only reads (the Home list, the newest run of each conversation, pending questions and approvals, automations that need a look) and calls no model: every
 * word in it is a title, a count or the first words of an answer that is already saved. The page is built when it is opened, so a line that was answered after
 * the push is gone from it. The only thing written is its own small setting file (`one/workspace-morning.v1.json`): written by the phone's switch and by the
 * daily send, read by both and by the page.
 *
 * The timer belongs to the bridge runtime (one process holds the bridge), so the brief is made only while this computer is on. No Electron import.
 */

export interface WorkspaceMorningSetting { enabled: boolean; time: string }
interface State extends WorkspaceMorningSetting {
  version: 1;
  /** Local day (YYYY-MM-DD) that is done with: sent, or turned on after its time had passed. */
  doneDay: string | null;
  sentAt: string | null;
  /** Where the finished list of the last sent brief started. */
  sentSince: string | null;
}

const HOUR = 3_600_000, DAY = 24 * HOUR;
const FINISHED_MAX_BACK = 3 * DAY;
/** A stopped or unanswered conversation is worth a line for a week; after that it is history, not today's work. */
const OPEN_MAX_BACK = 7 * DAY;
/** A computer that was asleep or off at the chosen time still sends that morning's brief for this long. */
export const WORKSPACE_MORNING_CATCH_UP_MS = 6 * HOUR;
/** Rows whose newest run is read. The list is newest first; more conversations than this in one week are counted from the newest. */
const ROWS_READ = 80;
const LIST_MAX = 10;
/** A timer does not run while the computer sleeps, so it is never aimed further than this. */
const RECHECK_MS = 5 * 60_000;

function statePath(): string {
  const store = process.env.AGENTLAS_STORE_PATH?.trim();
  return path.join(store ? path.dirname(path.resolve(store)) : userDataDir(), "one", "workspace-morning.v1.json");
}
const textOrNull = (value: unknown): string | null => typeof value === "string" && value ? value : null;
function loadState(): State {
  const none: State = { version: 1, enabled: false, time: "08:00", doneDay: null, sentAt: null, sentSince: null };
  let raw: string;
  try { raw = fs.readFileSync(statePath(), "utf8"); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return none;
    throw error; // a file that is there and cannot be read is not "off"
  }
  try {
    const value = JSON.parse(raw) as Partial<State>;
    if (value.version !== 1 || typeof value.time !== "string" || !WORKSPACE_MORNING_TIME_RE.test(value.time)) return none;
    return { version: 1, enabled: value.enabled === true, time: value.time, doneDay: textOrNull(value.doneDay), sentAt: textOrNull(value.sentAt), sentSince: textOrNull(value.sentSince) };
  } catch { return none; }
}
function saveState(next: State): void {
  const file = statePath();
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, JSON.stringify(next), { mode: 0o600, flag: "wx" });
    fs.renameSync(temporary, file);
  } finally { try { fs.unlinkSync(temporary); } catch { /* renamed */ } }
}

const localDay = (at: number): string => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/** The chosen time on the local day of `at`, plus `days`. */
function timeOn(at: number, time: string, days = 0): number {
  const d = new Date(at);
  d.setDate(d.getDate() + days);
  d.setHours(Number(time.slice(0, 2)), Number(time.slice(3)), 0, 0);
  return d.getTime();
}

const settingListeners = new Set<() => void>();
export function readWorkspaceMorningSetting(): WorkspaceMorningSetting { const { enabled, time } = loadState(); return { enabled, time }; }
/** The owner's switch. Turned on (or moved) after today's time: the first one comes tomorrow, never at once. */
export function setWorkspaceMorning(input: WorkspaceMorningSetting, now = Date.now()): WorkspaceMorningSetting {
  if (!WORKSPACE_MORNING_TIME_RE.test(input.time)) throw new TypeError("time must be HH:MM");
  const state = loadState();
  const moved = input.enabled && (!state.enabled || state.time !== input.time);
  const day = localDay(now);
  const doneDay = moved ? (state.sentAt && localDay(Date.parse(state.sentAt)) === day) || now >= timeOn(now, input.time) ? day : null : state.doneDay;
  saveState({ ...state, enabled: input.enabled, time: input.time, doneDay });
  for (const listener of settingListeners) listener();
  return { enabled: input.enabled, time: input.time };
}

/** When the brief is due next: a moment in the past or now means "send now"; null while it is off. */
export function nextWorkspaceMorningAt(now = Date.now()): number | null {
  const state = loadState();
  if (!state.enabled) return null;
  const today = timeOn(now, state.time);
  if (state.doneDay === localDay(now) || now >= today + WORKSPACE_MORNING_CATCH_UP_MS) return timeOn(now, state.time, 1);
  return today;
}

function finishedSince(state: State, now: number): number {
  const sent = state.sentAt ? Date.parse(state.sentAt) : NaN;
  if (Number.isFinite(sent) && localDay(sent) === localDay(now) && state.sentSince) return Date.parse(state.sentSince);
  return Number.isFinite(sent) && sent <= now ? Math.max(sent, now - FINISHED_MAX_BACK) : now - DAY;
}

function line(value: string, max: number): string {
  const chars = Array.from(sanitizeMobileBridgeText(value, max * 4 + 16).replace(/\s+/g, " ").trim());
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : chars.join("");
}
/**
 * A few words of the newest saved answer. A finished one: its first words, from where the answer starts (not the sentences written between tool calls).
 * A run that was cut off left a stream, not an answer: its last paragraph says how far it got (the host's own "this was cut off" lines are not the agent's words).
 */
function lastAnswer(chatId: string, cutOff: boolean): string {
  try {
    const row = getDb().prepare("SELECT id, text FROM chat_messages WHERE chat_id = ? AND role = 'assistant' ORDER BY created_at DESC, rowid DESC LIMIT 1").get(chatId) as { id: string; text: string | null } | undefined;
    if (!row?.text) return "";
    const partial = isInterruptedPartial(row.text);
    if (cutOff || partial) {
      // A question card in it is left out here: its reading ("reply with a number") is an instruction, not how far the work got.
      const body = (partial ? row.text.replace(/^(?:>[^\n]*(?:\n|$))+/, "") : row.text).replace(/<<agentlas-ask>>[\s\S]*?(?:<<\/agentlas-ask>>|<\/agentlas-ask>>|$)/g, "");
      const paragraphs = stripMobileBridgeControlFences(body).split(/\n\s*\n/);
      for (let index = paragraphs.length - 1; index >= 0; index -= 1) { const words = noticePreview(paragraphs[index]); if (words) return line(words, 160); }
      return "";
    }
    const start = answerStartIn(row.text, storedAnswerStarts(chatId, [row.id]).get(row.id));
    return line(noticePreview(stripMobileBridgeControlFences(start > 0 ? row.text.slice(start) : row.text)) ?? "", 160);
  } catch { return ""; }
}

export interface WorkspaceMorningInput {
  hostId: string;
  /** Pending approvals and questions per conversation. */
  attention: ReadonlyMap<string, number>;
  /** Conversations with a run going on now. The ledger alone cannot tell a live run of this process from one that was cut off: neither has an end row. */
  active: Iterable<string>;
  now?: number;
}

export function buildWorkspaceMorning(input: WorkspaceMorningInput): WorkspaceMorning {
  const now = input.now ?? Date.now();
  const state = loadState();
  const since = finishedSince(state, now);
  const db = getDb();
  const names = new Map((db.prepare("SELECT id, name FROM projects").all() as Array<{ id: string; name: string }>).map((project) => [project.id, project.name]));
  // The same open questions the phone's inbox shows (an answered, put-off or withdrawn one is not among them).
  const questions = new Map(listPendingConfirmations().filter((item) => !item.snoozedUntil).map((item) => [item.chatId, item]));
  const waiting: WorkspaceMorningItem[] = [], stopped: WorkspaceMorningItem[] = [], finished: WorkspaceMorningItem[] = [];
  const active = new Set(input.active);
  let running = 0, read = 0;
  for (const row of homeTree(db, now).rows) {
    const asked = (input.attention.get(row.id) ?? 0) > 0;
    if (!asked && (read >= ROWS_READ || now - Date.parse(row.updatedAt) > OPEN_MAX_BACK)) continue;
    read += 1;
    const receipt = getLatestInvocationRunReceipt(row.id);
    const at = receipt?.finishedAt ?? receipt?.updatedAt ?? row.updatedAt;
    const question = questions.get(row.id);
    const add = (list: WorkspaceMorningItem[], reason: WorkspaceMorningReason, when = at, summary = ""): void => {
      list.push({ id: row.id, kind: row.kind, title: line(row.title || row.agentNames.filter(Boolean).join(", "), 120),
        projectName: row.projectId && names.has(row.projectId) ? line(names.get(row.projectId)!, 80) : null, reason, at: when, summary });
    };
    if (asked) { add(waiting, "approval"); continue; }
    if (active.has(row.id)) { running += 1; continue; }
    if (question) { add(waiting, "question", question.createdAt, line(question.question, 160)); continue; }
    if (!receipt) continue; // nothing ran here
    if (receipt.status === "running" || receipt.status === "cancelling") { running += 1; continue; }
    if (receipt.status === "waiting_input") { add(waiting, "question"); continue; }
    if (receipt.status === "completed") { if (Date.parse(at) >= since) add(finished, "finished"); continue; }
    if (now - Date.parse(at) <= OPEN_MAX_BACK) add(stopped, receipt.status);
  }
  for (const automation of listAutomations()) {
    if (!automation.enabled) continue;
    const run = listRunHistory(automation.id, 1)[0];
    if (!run || !automationRunNeedsAttention(run) || now - Date.parse(run.ranAt) > OPEN_MAX_BACK) continue;
    stopped.push({ id: automation.id, kind: "automation", title: line(automation.name, 120),
      projectName: automation.projectId && names.has(automation.projectId) ? line(names.get(automation.projectId)!, 80) : null, reason: "automation", at: run.ranAt, summary: "" });
  }
  const newest = (a: WorkspaceMorningItem, b: WorkspaceMorningItem): number => Date.parse(b.at) - Date.parse(a.at);
  // A conversation the owner stopped by hand is listed after the ones that stopped by themselves.
  const byHand = (item: WorkspaceMorningItem): number => item.reason === "cancelled" ? 1 : 0;
  waiting.sort(newest); stopped.sort((a, b) => byHand(a) - byHand(b) || newest(a, b)); finished.sort(newest);
  const counts = { waiting: waiting.length, stopped: stopped.length, finished: finished.length, running };
  const shown = { waiting: waiting.slice(0, LIST_MAX), stopped: stopped.slice(0, LIST_MAX), finished: finished.slice(0, LIST_MAX) };
  for (const item of [...shown.waiting, ...shown.stopped, ...shown.finished]) if (item.kind !== "automation" && !item.summary) item.summary = lastAnswer(item.id, shown.stopped.includes(item));
  // First: what cannot go on without the owner, then what broke, then a result to look at. What the owner stopped by hand is not pushed back at them.
  const first = [...shown.waiting, ...shown.stopped.filter((item) => item.reason !== "cancelled"), ...shown.finished].slice(0, 3).map((item) => item.id);
  return {
    schemaVersion: MOBILE_WORKSPACE_V2_SCHEMA, ok: true, hostId: input.hostId, enabled: state.enabled, time: state.time,
    since: new Date(since).toISOString(), madeAt: new Date(now).toISOString(),
    sentAt: state.sentAt && localDay(Date.parse(state.sentAt)) === localDay(now) ? state.sentAt : null,
    counts, first, ...shown,
  };
}

/** The push's two lines, or null when the brief has nothing in it (no push then: an empty one is noise). */
export function workspaceMorningBody(brief: WorkspaceMorning, locale: "ko" | "en"): string | null {
  const { waiting, stopped, finished } = brief.counts;
  if (waiting + stopped + finished === 0) return null;
  const counts = (locale === "ko"
    ? [waiting && `답을 기다리는 일 ${waiting}`, stopped && `멈춘 일 ${stopped}`, finished && `끝난 일 ${finished}`]
    : [waiting && `${waiting} waiting for you`, stopped && `${stopped} stopped`, finished && `${finished} finished`]).filter(Boolean).join(" · ");
  const lead = [...brief.waiting, ...brief.stopped, ...brief.finished].find((item) => item.id === brief.first[0]);
  return lead?.title ? `${counts}\n${locale === "ko" ? "먼저" : "First"}: ${line(lead.title, 60)}` : counts;
}

const dedupeKey = (hostId: string, day: string): string => `workspace-morning:${hostId}:${day}`;
export const isWorkspaceMorningNotice = (notice: Pick<MobilePushNotice, "destination" | "entityId">): boolean =>
  notice.destination === "automation" && notice.entityId === WORKSPACE_MORNING_ENTITY_ID;
/** A brief that could not be sent is sent later the same day, never on another one, and not after the owner turned it off. */
export function workspaceMorningNoticeCurrent(notice: Pick<MobilePushNotice, "hostId" | "dedupeKey">, now = Date.now()): boolean {
  return notice.dedupeKey === dedupeKey(notice.hostId, localDay(now)) && loadState().enabled;
}

export interface WorkspaceMorningPorts {
  hostId: string;
  attention(): Promise<ReadonlyMap<string, number>>;
  active(): Iterable<string>;
  locale(): "ko" | "en";
  /** Someone is signed in here; signed out, the day stays open and is looked at again. */
  signedIn(): boolean;
  send(notice: MobilePushNotice, stillCurrent: () => boolean): void;
  now?(): number;
  recheckMs?: number;
}

/** One look: sends today's brief when it is due. True when it was (or there was nothing to say), so the day is done. */
export async function sendWorkspaceMorningIfDue(ports: WorkspaceMorningPorts): Promise<boolean> {
  const now = ports.now?.() ?? Date.now();
  const due = nextWorkspaceMorningAt(now);
  if (due === null || due > now || !ports.signedIn()) return false;
  const brief = buildWorkspaceMorning({ hostId: ports.hostId, attention: await ports.attention(), active: ports.active(), now });
  const state = loadState();
  const day = localDay(now);
  if (!state.enabled || state.doneDay === day) return false; // changed while the pending list was read
  const locale = ports.locale();
  const body = workspaceMorningBody(brief, locale);
  // The day is closed before the push leaves: a crash in between loses one brief, never sends two.
  saveState({ ...state, doneDay: day, ...(body ? { sentAt: new Date(now).toISOString(), sentSince: brief.since } : {}) });
  if (!body) return true;
  const notice: MobilePushNotice = { category: "resultReady", destination: "automation", hostId: ports.hostId, entityId: WORKSPACE_MORNING_ENTITY_ID,
    dedupeKey: dedupeKey(ports.hostId, day), subject: "Agentlas", title: locale === "ko" ? "아침 정리" : "Morning brief", body, occurredAt: new Date(now).toISOString() };
  ports.send(notice, () => workspaceMorningNoticeCurrent(notice, ports.now?.() ?? Date.now()));
  return true;
}

export function startWorkspaceMorningScheduler(ports: WorkspaceMorningPorts): { stop(): void } {
  let stopped = false, busy = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const aim = (): void => {
    if (timer) { clearTimeout(timer); timer = null; }
    if (stopped) return;
    const now = ports.now?.() ?? Date.now();
    let at: number | null;
    try { at = nextWorkspaceMorningAt(now); } catch { at = now + RECHECK_MS; }
    if (at === null) return; // off: the switch aims it again
    const most = ports.recheckMs ?? RECHECK_MS;
    timer = setTimeout(() => { timer = null; void look(); }, at <= now ? most : Math.min(most, at - now));
    timer.unref?.();
  };
  const look = async (): Promise<void> => {
    if (stopped || busy) return;
    busy = true;
    try { await sendWorkspaceMorningIfDue(ports); } catch (error) { console.warn(`[workspace-morning] today's brief was not made: ${(error as Error)?.name ?? "error"}`); }
    finally { busy = false; aim(); }
  };
  settingListeners.add(aim);
  void look();
  return { stop: () => { stopped = true; settingListeners.delete(aim); if (timer) clearTimeout(timer); timer = null; } };
}
