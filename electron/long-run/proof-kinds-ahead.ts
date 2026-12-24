import { AsyncLocalStorage } from "node:async_hooks";
import { getLongRunByGoalId } from "../store/long-runs";
import { getChatGoalRevision } from "../store/chat-goals";
import { readGoalPlan } from "../store/goal-plans";
import { listModelRoleMembers } from "../store/model-roles";
import { decompositionLeaves } from "../../shared/goal-rollup";
import { withInvocationAccounting } from "./accounting-context";
import { ensureCriterionProofContracts, ensureNodeProofContracts } from "./criterion-proof";

/** One model at a time on the person's own machine: a question beside the work would slow the work itself. */
const ON_THIS_MACHINE: ReadonlySet<string> = new Set(["ollama", "lmstudio", "mlx", "agentlas-local"]);
export const runsOnThisMachine = (runtimeKind: string): boolean => ON_THIS_MACHINE.has(runtimeKind);

/** Outside every turn: what a turn cancels, drains and closes when it ends must not take a question with it that the check is about to need. */
const outsideTurns = AsyncLocalStorage.snapshot();

/**
 * Before the final check judges anything it asks what kind of proof each condition and each item of the plan needs. Those two questions
 * read the request and the plan, never the work, yet they were asked one after the other when the work was over, with the person waiting.
 * They are asked here while the Goal's turn works. Nothing rests on it: the check takes what is stored, waits for a question that is still
 * out, and asks itself when there is no answer or the plan has changed since.
 */
export function askProofKindsAhead(input: { goalId: string; invocationRunId: string; chatId: string; runtimeKind: string;
  /** The person stops the turn. Its ordinary end is not a stop. */
  signal?: AbortSignal }): Promise<void> {
  const signal = input.signal ?? new AbortController().signal;
  const quiet = (what: string) => (error: unknown): void => {
    if (!signal.aborted) console.warn(`[goal-proof] ${what} not asked ahead:`, error instanceof Error ? error.message : error);
  };
  try {
    const run = getLongRunByGoalId(input.goalId), revision = getChatGoalRevision(input.goalId)?.revision;
    if (signal.aborted || !run || revision === undefined) return Promise.resolve();
    if (runsOnThisMachine(listModelRoleMembers("orchestrator")[0]?.selection.kind ?? input.runtimeKind)) return Promise.resolve();
    const asker = { goalId: input.goalId, invocationRunId: input.invocationRunId, attemptId: null, signal, verificationSession: null };
    const plan = readGoalPlan(input.goalId, revision), leaves = plan && !plan.fallback ? decompositionLeaves(plan) : [];
    // Its cost is still the Goal's.
    const ask = <T>(questions: () => T): T => outsideTurns(() => withInvocationAccounting({ runId: input.invocationRunId, chatId: input.chatId,
      readOwner: () => ({ goalId: input.goalId, attemptId: null }) }, questions));
    return ask(() => Promise.all([
      ensureCriterionProofContracts(asker).then(() => {}, quiet("conditions")),
      leaves.length ? ensureNodeProofContracts({ ...asker, planRef: `goal-plan:${input.goalId}:${plan!.revision}:${plan!.planSeq}`,
        nodes: leaves.map((leaf) => ({ nodeId: leaf.nodeId, text: leaf.text })) }).then(() => {}, quiet("plan items")) : undefined,
    ]).then(() => {}));
  } catch (error) { quiet("questions")(error); return Promise.resolve(); }
}
