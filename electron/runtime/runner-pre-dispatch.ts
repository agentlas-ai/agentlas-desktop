import type { RunnerResult } from "./runner";

export const WORK_PROJECT_RESIDENCY_BUSY_CODE = "work_project_residency_busy";

/** A typed refusal raised before a runner dispatched any provider work. */
export function runnerRefusedBeforeDispatch(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  if ("code" in error && error.code === WORK_PROJECT_RESIDENCY_BUSY_CODE) return true;
  return (error as { turnDelivery?: unknown }).turnDelivery === "not-dispatched";
}

/** A returned failure proved to precede provider dispatch. */
export function runnerResultRefusedBeforeDispatch(result: Pick<RunnerResult, "failure" | "turnDelivery"> | null | undefined): boolean {
  return !!result?.failure && result.turnDelivery === "not-dispatched";
}

/** Marker the host puts on an abort reason when it stops a turn itself to wait for the user's sign-in (browser/login-prerequisite.ts). */
export const OWNER_LOGIN_HOST_PAUSE = "owner-login";

/**
 * The turn ended because the host paused it for the user, not because the provider failed. Such a turn spends no retry budget:
 * four railway.app sign-in waits each counted as a codex failure, closed the Goal's codex budget for two hours, and the
 * next turns were refused in 4 ms as "codex did not answer" while codex itself was fine.
 */
export function hostPausedForOwner(signal: AbortSignal | null | undefined): boolean {
  if (!signal?.aborted) return false;
  const reason = signal.reason as { hostPause?: unknown } | null | undefined;
  return !!reason && typeof reason === "object" && reason.hostPause === OWNER_LOGIN_HOST_PAUSE;
}
