/**
 * "The work ended with a final result and nothing follows": the one time a result rings (owner 2026-12-03). A final that is only a step of a request that goes on (a follow-up the owner already queued, a steer
 * waiting to be taken, a Goal still running) does not ring; the run that comes after it will. Read from machine state only, never from the words of the answer. On any doubt the result rings.
 */
export interface ContinuingState {
  /** The owner has a message for this conversation waiting to be sent after the running work (store pending-chat-sends). */
  queuedOwnerSend: boolean;
  /** A steer waits to be taken into the next run (store invocation-steers). */
  queuedOwnerSteer: boolean;
}
export function resultIsLast(state: ContinuingState): boolean {
  return !state.queuedOwnerSend && !state.queuedOwnerSteer;
}
