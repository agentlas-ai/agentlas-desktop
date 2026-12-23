/**
 * The phone's view of the messages waiting behind a running turn (shared/mobile-queued-messages.ts). The rows are read from the store,
 * not from this process's memory: a turn the background service holds queues its messages in the same table.
 */
import { invocationService } from "../invocation/service";
import { chatOfRun } from "../invocation/pending-chat-sends";
import { takeStopWithdrawals } from "../runtime/invocation-owner-control";
import { getDb } from "../store/db";
import { getDurableQueuedSteer, listRecoverableQueuedSteers, type DurableQueuedSteer } from "../store/invocation-steers";
import { MobileBridgeRefusal } from "../../shared/mobile-bridge-refusal";
import { MOBILE_QUEUED_PREVIEW_CHARS, MOBILE_WITHDRAWN_TEXT_BYTES, type MobileHeldMessage, type MobileQueuedMessage,
  type MobileReturnHeldResult, type MobileStopResult, type MobileUnqueueResult, type MobileWithdrawnMessage } from "../../shared/mobile-queued-messages";

const FILE_MARKER_RE = /<!--\s*agentlas-chat-files:v1:[0-9a-f-]{36}\s*-->/giu;

function visible(text: string): { text: string; marked: boolean } {
  const shown = text.replace(FILE_MARKER_RE, "");
  return { text: shown.trim(), marked: shown !== text };
}

/** What the person wrote and no turn has taken yet, oldest first; host-written turns (a teammate's report) are not theirs to see here. */
function waitingRows(chatId: string): DurableQueuedSteer[] {
  return listRecoverableQueuedSteers(chatId).filter((row) => row.status === "queued" && !row.drainedRunId
    && row.recoveryState !== "held" && row.request.promptOrigin !== "system" && row.request.oneTeamReportTurn !== true);
}

const preview = (text: string): string => [...text].slice(0, MOBILE_QUEUED_PREVIEW_CHARS).join("");
const hasFiles = (row: DurableQueuedSteer, marked: boolean): boolean => marked || (row.request.images?.length ?? 0) > 0;

export function queuedMessagesForPhone(chatId: string): MobileQueuedMessage[] {
  return waitingRows(chatId).map((row) => {
    const shown = visible(row.request.userPrompt);
    return { id: row.id, text: preview(shown.text), hasFiles: hasFiles(row, shown.marked), queuedAt: row.queuedAt };
  });
}

/** Takes one waiting message back. false: a turn took it first, or another process holds the queue; nothing was changed. */
function withdraw(chatId: string, id: string): boolean {
  const rows = waitingRows(chatId);
  const at = rows.findIndex((row) => row.id === id);
  if (at < 0) return false;
  // The queue in memory is the authority on the position, when this process runs the turn; the store's order is the same one otherwise.
  const listed = invocationService.attach(chatId, { includeEvents: false })?.queuedSteers.find((item) => item.id === id);
  return invocationService.unsteer(chatId, listed?.position ?? at + 1, rows[at]!.request.userPrompt)
    && getDurableQueuedSteer(id)?.status === "cancelled";
}

export function withdrawQueuedMessageFromPhone(chatId: string, messageId: string): MobileUnqueueResult {
  const removed = withdraw(chatId, messageId);
  return { removed, items: queuedMessagesForPhone(chatId) };
}

/** What is held for the person in this conversation, with the whole words. The same rows the window's composer takes back, less the host's own. */
function heldRows(chatId: string): MobileHeldMessage[] {
  return invocationService.steeringRecovery(chatId).flatMap((held) => {
    const row = getDurableQueuedSteer(held.id); // none for words given to a running turn: those have no queue row
    if (row && (row.request.promptOrigin === "system" || row.request.oneTeamReportTurn === true || row.request.agentAppMode === true)) return [];
    const shown = visible(held.promptText);
    const files = row ? hasFiles(row, shown.marked) : shown.marked;
    if (!shown.text && !files) return [];
    return [{ id: held.id, text: shown.text, hasFiles: files, queuedAt: held.queuedAt, maybeRead: !row || !!row.drainedRunId || held.reason.startsWith("drain") }];
  });
}

export function heldMessagesForPhone(chatId: string): MobileHeldMessage[] {
  return heldRows(chatId).map((item) => ({ ...item, text: preview(item.text) }));
}

/**
 * Hands one held message back to the phone's composer and retires it, so that no other screen offers it again. Nothing is sent. Asking
 * again gives the same words: a phone that lost the answer must not lose what the person wrote.
 */
export function returnHeldMessageToPhone(chatId: string, messageId: string): MobileReturnHeldResult {
  const fits = (text: string): boolean => Buffer.byteLength(JSON.stringify(text)) <= MOBILE_WITHDRAWN_TEXT_BYTES;
  const held = heldRows(chatId).find((item) => item.id === messageId);
  // Checked before it is retired: words this answer cannot carry stay where the computer still has them.
  if (held && !fits(held.text)) return { status: "too-long", items: heldMessagesForPhone(chatId) };
  const result = invocationService.returnSteeringRecovery(messageId, chatId);
  const items = heldMessagesForPhone(chatId);
  if (result.status === "refused") return { status: "gone", items };
  const shown = visible(result.promptText);
  if (!fits(shown.text)) return { status: "gone", items };
  const row = held ? null : getDurableQueuedSteer(messageId);
  const files = held?.hasFiles ?? (row ? hasFiles(row, shown.marked) : shown.marked);
  return { status: "returned", message: { id: messageId, text: shown.text, hasFiles: files }, items };
}

/**
 * The phone's Stop, answering with the words that were not sent. Read before the Stop, and handed back only for a message the Stop
 * really took back: one that a turn took in between is running, and returning it would send it twice.
 */
export async function stopFromPhoneReturningMessages(
  chatId: string,
  runId: string,
  stop: (runId: string) => MobileStopResult["status"] | Promise<MobileStopResult["status"]>,
): Promise<MobileStopResult> {
  const owner = chatOfRun(getDb(), runId);
  if (owner && owner !== chatId) throw new MobileBridgeRefusal("run_no_longer_active", "Invocation run is no longer active");
  const waiting = waitingRows(chatId);
  takeStopWithdrawals(chatId); // an older Stop's leftovers are never handed to this one
  const status = await stop(runId);
  const taken: Array<{ id: string; text: string; files: boolean }> = [];
  for (const row of waiting) {
    // The Stop withdraws the queue of the turn it ended. One still waiting behind a turn held elsewhere is taken back here; when there
    // was no such turn to stop (a late resend of an old Stop), what waits now waits for another turn and is left alone.
    if (getDurableQueuedSteer(row.id)?.status !== "cancelled" && (status === "not-found" || !withdraw(chatId, row.id))) continue;
    const shown = visible(row.request.userPrompt);
    taken.push({ id: row.id, text: shown.text, files: hasFiles(row, shown.marked) });
  }
  for (const item of takeStopWithdrawals(chatId)) {
    const shown = visible(item.text);
    if (!taken.some((other) => other.id === item.id)) taken.push({ id: item.id, text: shown.text, files: shown.marked });
  }
  let left = MOBILE_WITHDRAWN_TEXT_BYTES;
  const withdrawn = taken.map((item): MobileWithdrawnMessage => {
    // Measured as the answer carries it: a line break or a quote is two bytes in JSON.
    const size = Buffer.byteLength(JSON.stringify(item.text));
    if (size > left) return { id: item.id, text: "", hasFiles: item.files, omitted: true };
    left -= size;
    return { id: item.id, text: item.text, hasFiles: item.files };
  });
  return { status, withdrawn };
}
