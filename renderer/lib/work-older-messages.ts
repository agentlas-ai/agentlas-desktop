/**
 * The messages of a Work conversation before the ones its history read gives (the newest 200). They are read page by page when the person
 * asks for them, and stay apart from the conversation's live rows: every settle replaces those with a fresh history read.
 */
export const WORK_HISTORY_ROWS = 200;
export const WORK_OLDER_PAGE = 100;

interface Row { id?: string; durableMessageId?: string }
const keysOf = (row: Row): string[] => [row.id, row.durableMessageId].filter((key): key is string => Boolean(key));

/** The older rows before `rows`; a row both have is shown once, as `rows` has it. */
export function withOlderRows<M extends Row>(older: readonly M[], rows: readonly M[]): M[] {
  if (!older.length || !rows.length) return [...rows];
  const have = new Set(rows.flatMap(keysOf));
  return [...older.filter((row) => !keysOf(row).some((key) => have.has(key))), ...rows];
}

/** The rows that a fresh history read left out at its beginning, because newer ones took their place among its 200. */
export function rowsLeftBehind<M extends Row>(previous: readonly M[], current: readonly M[]): M[] {
  const first = current.find((row) => row.durableMessageId);
  if (!first) return [];
  const keys = new Set(keysOf(first)), at = previous.findIndex((row) => keysOf(row).some((key) => keys.has(key)));
  if (at <= 0) return [];
  const have = new Set(current.flatMap(keysOf));
  return previous.slice(0, at).filter((row) => row.durableMessageId && !keysOf(row).some((key) => have.has(key)));
}
