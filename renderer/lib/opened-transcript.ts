/**
 * A conversation is opened while its run goes: the saved messages and "it runs" are two reads, and either answers first.
 *
 * When the run answered first, the saved messages were thrown away ("a row is working, leave the screen alone") and the whole earlier
 * conversation was missing until the run ended. What stands on the screen then is only what arrived since the opening, so the saved
 * messages go before it. A screen that already shows saved messages is left alone: the reads that follow keep it right.
 */
export interface OpenedRow {
  id: string;
  role: string;
  text: string;
  durableMessageId?: string;
  clientIntentId?: string;
  runId?: string;
  busy?: boolean;
  streaming?: boolean;
  unboundRun?: boolean;
  createdAt?: string;
  startedAt?: number;
}

const working = (row: OpenedRow): boolean => row.busy === true || row.streaming === true;

/** `attach` puts a working row in the place of the saved record of the same run, with what that record holds. */
export function putSavedBeforeLive<T extends OpenedRow>(current: T[], saved: T[], attach: (saved: T[], live: T) => T[]): T[] {
  if (current.length === 0) return saved;
  if (saved.length === 0) return current;
  const names = new Set(saved.flatMap((row) => [row.id, ...(row.durableMessageId ? [row.durableMessageId] : [])]));
  if (current.some((row) => names.has(row.id) || (row.durableMessageId !== undefined && names.has(row.durableMessageId)))) return current;

  let rows = [...saved];
  // Where the last row of the screen went: the ones after it stay behind it.
  let placed = -1;
  for (const row of current) {
    if (row.role === "agent" && row.runId && rows.some((old) => old.unboundRun && old.runId === row.runId)) {
      rows = attach(rows, row);
      placed = rows.findIndex((old) => old.role === "agent" && old.runId === row.runId);
      continue;
    }
    // Its own saved copy, written while the two reads were under way: never an older message that happens to say the same.
    const since = row.startedAt ?? Date.parse(row.createdAt ?? "");
    const copy = rows.findIndex((old) => old.role === row.role && !working(row) && (
      (row.clientIntentId !== undefined && old.clientIntentId === row.clientIntentId)
      || (row.text.trim() !== "" && old.text.trim() === row.text.trim() && Date.parse(old.createdAt ?? "") >= since)));
    if (copy < 0) { rows.push(row); placed = rows.length - 1; continue; }
    const one = { ...row, durableMessageId: rows[copy].durableMessageId ?? rows[copy].id };
    // In the place of that copy: the answer under it may already be there, and pushed to the end the question stood below its own answer.
    if (copy > placed) { rows[copy] = one; placed = copy; continue; }
    rows.splice(copy, 1);
    rows.splice(placed, 0, one); // right behind the last one, which moved up by one
  }
  return rows;
}
