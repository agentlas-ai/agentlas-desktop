import type { InvocationRunReceipt, RunEventUi } from "@shared/types";

/**
 * Work's run window over runLedger.chatTimeline: the last 40 runs of a chat, each with its first 400 events
 * (listChatRunTimeline: invoke_started rows newest first, each run's events ORDER BY seq ASC LIMIT 400).
 */
export const WORK_TIMELINE_RUNS = 40;
export const WORK_TIMELINE_EVENTS_PER_RUN = 400;

/**
 * One run of the window. `lateRows` (optional) are the rows a run longer than its 400 events still owes its projection: the
 * rows naming the outputs it wrote past them and the rows that settle it (lib/one-chat-outputs withLateRunRows); the run's
 * projection adds the outputs to its output list and reads the answer anchor and the run's ending from the settling rows.
 */
export interface WorkRunTimelineEntry { receipt: InvocationRunReceipt; events: RunEventUi[]; lateRows?: readonly RunEventUi[] }

/** One chat's per-run projections, each kept with the exact receipt it was projected from. */
export interface WorkRunProjectionCache<P> {
  readonly chatId: string;
  readonly runs: ReadonlyMap<string, { readonly signature: string; readonly projection: P }>;
}

/**
 * A run's events change only together with its receipt: every append moves eventCount and updatedAt, a retention trim
 * moves eventCount, a terminal row moves status and finishedAt. An identical receipt means the run projects the same.
 */
function receiptSignature(receipt: InvocationRunReceipt): string {
  return JSON.stringify(receipt);
}

/**
 * What a settle asks runLedger.chatTimeline for. With projections of this chat already held: one event per run, which is
 * enough to learn the window's runs and their current receipts (a few KB per run). Without: the full window, the same
 * read thread open makes.
 */
export function workRunTimelineRequest<P>(cache: WorkRunProjectionCache<P> | null, chatId: string): { maxRuns: number; eventsPerRun: number } {
  return { maxRuns: WORK_TIMELINE_RUNS, eventsPerRun: cache?.chatId === chatId ? 1 : WORK_TIMELINE_EVENTS_PER_RUN };
}

/** Project every run of a full window read (thread open) and keep each projection with its receipt. */
export function seedWorkRunProjections<P>(
  chatId: string,
  timeline: readonly WorkRunTimelineEntry[],
  project: (entry: WorkRunTimelineEntry) => P,
): { projections: P[]; cache: WorkRunProjectionCache<P> } {
  const runs = new Map<string, { signature: string; projection: P }>();
  const projections: P[] = [];
  for (const entry of timeline) {
    // A row without a run id is never attached (the Work projection drops it too), so it is neither kept nor shown.
    if (!entry?.receipt?.runId) continue;
    const run = { signature: receiptSignature(entry.receipt), projection: project(entry) };
    runs.set(entry.receipt.runId, run);
    projections.push(run.projection);
  }
  return { projections, cache: { chatId, runs } };
}

/**
 * Settle: the same projections a full window read would give, reading events only for the runs whose receipt changed.
 *
 * `timeline` is the chatTimeline read made with workRunTimelineRequest(cache, chatId) for this same `cache`. Without
 * projections of this chat it is the full window and is projected whole. Otherwise it names the current window (run
 * set and order from Main, as the full read would) with current receipts; a run whose receipt equals the one its kept
 * projection came from keeps it, any other run is read alone (`events`) and projected. The run that just settled
 * reuses the events the caller already read for it (`settled`, ORDER BY seq ASC with at least the window's limit).
 * Measured before (perf R-02 / H4): each settle downloaded 40 runs x 400 events, 5.5-9.7 MB, although one run changed.
 *
 * `lateRows` (optional) adds to every run it reads or is handed here (the full window of a first read, a full re-read,
 * each changed run read alone) the rows that run still owes its projection past its 400 events (its later outputs and its
 * settling rows), so a long run's projection lists the outputs it wrote after the window and reads settled. A kept projection
 * already holds them: a run that wrote more or ended changed its receipt.
 */
export async function syncWorkRunProjections<P>(input: {
  chatId: string;
  cache: WorkRunProjectionCache<P> | null;
  timeline: readonly WorkRunTimelineEntry[];
  events: (runId: string) => Promise<RunEventUi[]>;
  full: () => Promise<WorkRunTimelineEntry[]>;
  project: (entry: WorkRunTimelineEntry) => P;
  settled?: { runId: string; events: readonly RunEventUi[] } | null;
  lateRows?: (entries: WorkRunTimelineEntry[]) => Promise<WorkRunTimelineEntry[]>;
}): Promise<{ projections: P[]; cache: WorkRunProjectionCache<P> }> {
  const { chatId, cache, project } = input;
  // A failed ask leaves the entries as the window gave them (the bridge helper never throws; this keeps that true here too).
  const withLate = async (entries: WorkRunTimelineEntry[]): Promise<WorkRunTimelineEntry[]> => {
    if (!input.lateRows) return entries;
    try { return await input.lateRows(entries); } catch { return entries; }
  };
  if (!cache || cache.chatId !== chatId) return seedWorkRunProjections(chatId, await withLate([...input.timeline]), project);
  const fullRead = async () => seedWorkRunProjections(chatId, await withLate(await input.full().catch(() => [])), project);
  const window = input.timeline.filter((entry) => entry?.receipt?.runId);
  const changed = [...new Set(window
    .filter((entry) => cache.runs.get(entry.receipt.runId)?.signature !== receiptSignature(entry.receipt))
    .map((entry) => entry.receipt.runId))];
  // Each changed run read alone moves up to 400 events; past half the window one full read moves no more.
  if (changed.length > WORK_TIMELINE_RUNS / 2) return fullRead();
  let reads: Map<string, WorkRunTimelineEntry>;
  try {
    const receipts = new Map(window.map((entry) => [entry.receipt.runId, entry.receipt] as const));
    const read = await Promise.all(changed.map(async (runId) => {
      const known = input.settled?.runId === runId && input.settled.events.length > 0
        ? input.settled.events.slice(0, WORK_TIMELINE_EVENTS_PER_RUN) : null;
      return { receipt: receipts.get(runId)!, events: known ?? await input.events(runId) };
    }));
    reads = new Map((await withLate(read)).map((entry) => [entry.receipt.runId, entry] as const));
  } catch {
    // A failed single-run read must not show a partial transcript: read the window whole, as before.
    return fullRead();
  }
  const runs = new Map<string, { signature: string; projection: P }>();
  const projections: P[] = [];
  for (const entry of window) {
    const runId = entry.receipt.runId;
    const signature = receiptSignature(entry.receipt);
    const kept = cache.runs.get(runId);
    const read = reads.get(runId);
    const run = kept && kept.signature === signature
      ? kept
      : runs.get(runId)?.signature === signature
        ? runs.get(runId)!
        : { signature, projection: project({ receipt: entry.receipt, events: read?.events ?? [], ...(read?.lateRows ? { lateRows: read.lateRows } : {}) }) };
    runs.set(runId, run);
    projections.push(run.projection);
  }
  return { projections, cache: { chatId, runs } };
}

/**
 * The runs read before a conversation is shown: those of the answers it draws at first (ChatStream draws the newest 24 messages, a
 * question and an answer per run). The other runs of the window are read after that (completeWorkRunProjections) and land in rows that
 * are not drawn yet, so nothing moves under a reader. Opening read the whole window first and the words waited for it: 15 MB in a real
 * conversation.
 */
export const WORK_TIMELINE_FIRST_RUNS = 12;

/**
 * Reads the rest of the window after the conversation is shown, newest first and one run at a time, so Main answers other questions in
 * between. Gives the same projections as a full window read. Null: `wanted` said that nobody waits for it any more.
 */
export async function completeWorkRunProjections<P>(input: {
  chatId: string;
  cache: WorkRunProjectionCache<P>;
  window: () => Promise<WorkRunTimelineEntry[]>;
  events: (runId: string) => Promise<RunEventUi[]>;
  project: (entry: WorkRunTimelineEntry) => P;
  lateRows: (entries: WorkRunTimelineEntry[]) => Promise<WorkRunTimelineEntry[]>;
  wanted: () => boolean;
}): Promise<{ projections: P[]; cache: WorkRunProjectionCache<P> } | null> {
  const window = (await input.window()).filter((entry) => entry?.receipt?.runId);
  const runs = new Map<string, { signature: string; projection: P }>();
  for (const { receipt } of [...window].reverse()) {
    if (!input.wanted()) return null;
    const signature = receiptSignature(receipt), kept = input.cache.runs.get(receipt.runId);
    if (kept?.signature === signature) { runs.set(receipt.runId, kept); continue; }
    if (runs.has(receipt.runId)) continue;
    const [entry] = await input.lateRows([{ receipt, events: await input.events(receipt.runId) }]);
    runs.set(receipt.runId, { signature, projection: input.project(entry!) });
  }
  if (!input.wanted()) return null;
  const ordered = new Map(window.map((entry) => [entry.receipt.runId, runs.get(entry.receipt.runId)!] as const));
  return { projections: [...ordered.values()].map((run) => run.projection), cache: { chatId: input.chatId, runs: ordered } };
}

interface WorkRow { id?: string; busy?: boolean; streaming?: boolean; unboundRun?: boolean; runId?: string; activityState?: unknown; activityRuns?: readonly { runId: string }[]; steps?: readonly unknown[] }

/**
 * The shown rows with the older work added. `full` is the same history with every run of the window attached. A row takes its work from
 * there unless it is being written or already shows a run `full` does not know (one that started since); work without an answer of its own
 * comes in after the row it stands behind in `full`. Every other row keeps its identity, so it is not drawn again.
 */
export function withOlderWork<M extends WorkRow>(shown: readonly M[], full: readonly M[]): M[] {
  const byId = new Map(full.filter((row) => row.id).map((row) => [row.id!, row] as const));
  const have = new Set(shown.map((row) => row.id));
  const behind = new Map<string | null, M[]>();
  let last: string | null = null;
  for (const row of full) {
    if (!row.id) continue;
    if (have.has(row.id)) last = row.id;
    else if (row.unboundRun) behind.set(last, [...(behind.get(last) ?? []), row]);
  }
  const out = [...(behind.get(null) ?? [])];
  for (const row of shown) {
    const rich = row.id ? byId.get(row.id) : undefined, known = new Set(rich?.activityRuns?.map((run) => run.runId));
    const older = rich && !row.busy && !row.streaming && known.size > (row.activityRuns?.length ?? 0) && (row.activityRuns ?? []).every((run) => known.has(run.runId));
    out.push(older ? { ...row, runId: rich.runId, activityState: rich.activityState, activityRuns: rich.activityRuns, ...(rich.steps ? { steps: rich.steps } : {}) } : row);
    if (row.id) out.push(...(behind.get(row.id) ?? []));
  }
  return out;
}
