/** Host-supplied integer deltas only. No prompt interpretation or executable expressions.
 * A checkpoint contains proposals, not a completion flag. Every resume verifies it against
 * the current plan, including all rows outside the next slice.
 */
export type TotalTask = { id: string; terms: readonly number[] };
export type TotalRow = { id: string; value: string };
type TotalProgress = {
  phase: "plan" | "checkpoint" | "complete";
  verified: number;
  total: number;
  repairs: number;
  missing: number;
};

function valid(task: TotalTask, value: string): boolean {
  if (typeof value !== "string" || value.length > 32 || !/^(?:0|-?[1-9][0-9]*)$/.test(value)) return false;
  // Check conservation using exact subtraction, never floating-point equality.
  return task.terms.reduceRight((balance, term) => balance - BigInt(term), BigInt(value)) === 0n;
}

export function checkedTotals(plan: readonly TotalTask[], proposals: readonly TotalRow[], options: {
  maxUpdates: number;
  signal?: AbortSignal;
  progress?: (state: TotalProgress) => void;
}): { complete: boolean; rows: TotalRow[]; updated: string[] } {
  const { maxUpdates, signal, progress } = options;
  signal?.throwIfAborted();
  if (!plan.length || !Number.isSafeInteger(maxUpdates) || maxUpdates < 1) throw new Error("invalid_total_plan");
  const tasks = plan.map(({ id, terms }) => {
    if (typeof id !== "string" || !id.trim() || !Array.isArray(terms) || !terms.length ||
        ![...terms].every(Number.isSafeInteger)) throw new Error("invalid_total_task");
    return { id, terms: [...terms] };
  });
  const ids = new Set(tasks.map(t => t.id));
  if (ids.size !== tasks.length) throw new Error("duplicate_total_task");
  const proposed = new Map<string, string>();
  for (const row of proposals) {
    if (!ids.has(row.id) || proposed.has(row.id)) throw new Error("invalid_total_checkpoint");
    proposed.set(row.id, row.value);
  }
  const verified = new Map<string, string>();
  const repair: TotalTask[] = [], missing: TotalTask[] = [];
  for (const task of tasks) {
    const value = proposed.get(task.id);
    if (!proposed.has(task.id)) missing.push(task);
    else if (value !== undefined && valid(task, value)) verified.set(task.id, value);
    else repair.push(task);
  }
  progress?.({ phase: "plan", verified: verified.size, total: tasks.length, repairs: repair.length, missing: missing.length });
  const updated: string[] = [];
  for (const task of [...repair, ...missing]) {
    if (updated.length === maxUpdates) break;
    signal?.throwIfAborted();
    const total = task.terms.reduce((sum, term) => sum + BigInt(term), 0n).toString();
    if (!valid(task, total)) throw new Error("total_unverified");
    verified.set(task.id, total);
    updated.push(task.id);
  }
  const rows: TotalRow[] = [];
  for (const task of tasks) {
    const value = verified.get(task.id);
    if (value === undefined) continue;
    if (!valid(task, value)) throw new Error("total_unverified");
    rows.push({ id: task.id, value });
  }
  const complete = rows.length === tasks.length;
  // Failed proposals are discarded. Only verified rows may cross the checkpoint boundary.
  signal?.throwIfAborted();
  progress?.({ phase: complete ? "complete" : "checkpoint", verified: rows.length, total: tasks.length,
    repairs: 0, missing: tasks.length - rows.length });
  signal?.throwIfAborted();
  return { complete, rows, updated };
}
