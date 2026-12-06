/**
 * The Agentlas serving runtime said, with its own structured provider code, that the credit balance is exhausted - whether the refusal came before dispatch or the turn then ended unsettled (the typed cause behind a
 * RuntimeTurnUnsettledError). Typed facts only (RunnerFailure.runtime / source / providerCode); the message is never read.
 */
import { unsettledTurnCauseFailure } from "./runner";
import { ObservedRunnerFailureError } from "./observed-runner";

export const INSUFFICIENT_CREDITS_CODE = "insufficient_credits";

export function servingCreditsExhausted(error: unknown): boolean {
  const failure = ObservedRunnerFailureError.providerFailure(error) ?? unsettledTurnCauseFailure(error);
  return !!failure && failure.runtime === "agentlas" && failure.source === "marker" && failure.providerCode === INSUFFICIENT_CREDITS_CODE;
}
