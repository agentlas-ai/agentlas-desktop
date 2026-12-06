/** Process-level policy: this process keeps NO durable memory.
 *
 * The managed cloud computer is a tool. The phone is the memory home; the server keeps the working copy.
 * The computer only runs the work it is handed (any context it needs arrives inside the task), so nothing a turn learns is stored here.
 * Only managed-one/host.ts sets it. Unset (desktop Main, terminal daemon) every function below is a no-op and behaviour is unchanged.
 * A skipped write is a machine marker (`durable_memory_skipped`), never an error: the turn and its result are unaffected. */
export const DURABLE_MEMORY_SKIPPED = "durable_memory_skipped" as const;

let policy: Readonly<{ reason: string }> | null = null;

export function configureDurableMemoryPolicy(next: Readonly<{ reason: string }> | null): void {
  policy = next ? Object.freeze({ reason: String(next.reason) }) : null;
}

/** The skip reason while this process keeps no durable memory, else null. */
export function durableMemorySkipReason(): string | null { return policy ? policy.reason : null; }
