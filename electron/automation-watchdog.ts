/**
 * Upper bound accepted by the scheduler for a silent but known-active tool.
 * Durable run recovery reuses this exact ceiling so a second Desktop/headless
 * process never mistakes a valid long-running tool for an abandoned run.
 */
export const MAX_AUTOMATION_ACTIVE_TOOL_STALL_MS = 4 * 60 * 60 * 1000;

function abortReason(signal: AbortSignal): Error {
  if (signal.reason instanceof Error) return signal.reason;
  if (typeof signal.reason === "string" && signal.reason.trim()) return new Error(signal.reason);
  return new Error("Automation runner aborted");
}

/**
 * Wait for a runner until it settles, or until a short cleanup grace expires after abort.
 *
 * Well-behaved runtimes settle after receiving the signal and retain their existing child-process
 * cleanup path. After the grace, this extra race is the scheduler's lifecycle boundary for a
 * broken runtime that ignores cancellation: leases, run history, and failure reporting can still
 * finish instead of remaining stuck forever. Promise.race observes a late runner rejection, so
 * detaching it does not create an unhandled rejection.
 */
export function awaitAutomationRunnerWithAbortGrace<T>(
  runner: PromiseLike<T>,
  signal: AbortSignal,
  settleGraceMs = 10_000,
): Promise<T> {
  const observedRunner = Promise.resolve(runner);
  let removeAbortListener = () => {};
  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  const abortBoundary = new Promise<never>((_resolve, reject) => {
    const onAbort = () => {
      // Preserve the normal runtime's child cleanup semantics first. Only detach after a finite
      // grace when a broken runtime never settles despite having received the AbortSignal.
      const graceMs = Number.isFinite(settleGraceMs)
        ? Math.max(0, Math.floor(settleGraceMs))
        : 10_000;
      settleTimer = setTimeout(() => reject(abortReason(signal)), graceMs);
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });
    removeAbortListener = () => signal.removeEventListener("abort", onAbort);
  });
  return Promise.race([observedRunner, abortBoundary]).finally(() => {
    removeAbortListener();
    if (settleTimer) clearTimeout(settleTimer);
  });
}
