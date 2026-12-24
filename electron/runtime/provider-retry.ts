import { AsyncLocalStorage } from "node:async_hooks";
import type { ProviderRetry } from "../../shared/provider-retry";
import type { RunnerEvents, RunnerRequest } from "./runner";

/*
 * The host's own helper calls (is this a Goal, which tools does it need) run before the answer and their status lines are dropped. While the
 * model service refuses them the turn waits, so their resends are told to the turn they belong to. Same carrier as the queue reporter
 * (run-priority.ts): the call context.
 */
const reporters = new AsyncLocalStorage<(retry: ProviderRetry) => void>();
export function withProviderRetryReporter<T>(report: (retry: ProviderRetry) => void, fn: () => T): T {
  return reporters.run(report, fn);
}

/** The events of a helper call with its resends told to its turn; every other call keeps its own events. Taken when the call STARTS. */
export function withHelperRetryReport(req: RunnerRequest, events: RunnerEvents): RunnerEvents {
  if (!req.judgmentOnly && !req.untrustedNoTools) return events;
  const report = reporters.getStore();
  if (!report) return events;
  return { ...events, onStatus: (status, activity) => {
    if (activity?.code === "provider_retry" && activity.retry) { try { report(activity.retry); } catch { /* the call itself goes on */ } }
    events.onStatus(status, activity);
  } };
}
