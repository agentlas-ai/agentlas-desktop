import { isAutoMessageGoalId } from "../../shared/auto-goal";

/**
 * Whether a Goal the host admitted from a plain sentence is finished because its invocation ended on the idle yield (the host drove the
 * Goal again and the pass did nothing: client.ts goal_idle_pass_yield). Desktop trial "remember this" was admitted as a
 * multi-turn Goal; the model answered in one reply and never claimed completion, the terminal verification stayed inconclusive on a
 * request that leaves nothing to check, and the Goal then looped, rested on a 5-hour timer and drove 3 main answers into every later
 * ordinary question of that conversation.
 *
 * The close is the one a model-declared completion already gets (service.ts closeGoalOnModelJudgment): unless the verifier returns a
 * positive "failed" verdict, inconclusive or unavailable verification no longer holds the Goal open. Only a finite Goal the host made
 * from a message (auto-message id) qualifies: an explicit Goal the owner started, an ongoing mandate and a Goal that is still driven by
 * its own plan never close here. No model words are read.
 */
export function automaticGoalClosesWhenIdleTs(input: {
  goalId: string | null | undefined;
  idleYield: boolean;
  lifecycle: string | null | undefined;
}): boolean {
  return input.idleYield && input.lifecycle === "finite" && isAutoMessageGoalId(input.goalId);
}

/**
 * (a default that may be reverted): a Goal the host opened by itself from a plain
 * sentence whose FIRST turn ended on a question to the person with nothing done (no tool step, no artifact, no pending effect: the sealed effect boundary
 * says so) is closed quietly, so no Goal strip with delete buttons appears for a request the person never framed as a goal. The conversation goes on as
 * a conversation; if it later does real multi-step work the existing intake opens a Goal again. Typed facts only: the auto-message id, the finite
 * lifecycle, the host's own pending-question flag and the effect boundary. No wording is read.
 */
export function automaticGoalClosesOnFirstQuestionTs(input: {
  goalId: string | null | undefined;
  lifecycle: string | null | undefined;
  pendingQuestion: boolean;
  boundary: { effects: string; artifactRefs: readonly string[]; sourceRefs?: readonly string[]; pendingEffectRefs: readonly string[] } | null | undefined;
}): boolean {
  const b = input.boundary;
  return input.pendingQuestion
    && input.lifecycle === "finite"
    && isAutoMessageGoalId(input.goalId)
    && Boolean(b)
    && b!.effects === "settled"
    && b!.artifactRefs.length === 0
    && b!.pendingEffectRefs.length === 0;
}

// ---- Rust group `one` (AGENTLAS_RUST_ONE; agentlas-core crates/desktop-longrun). The TypeScript originals above keep the *Ts names. ----
import { rustCall } from "../rust-core/gate";
import { longrunRust } from "../rust-core/one-call";
export function automaticGoalClosesWhenIdle(...args: Parameters<typeof automaticGoalClosesWhenIdleTs>): ReturnType<typeof automaticGoalClosesWhenIdleTs> {
  return rustCall("one", "longrun.auto-goal-quiescence.automaticGoalClosesWhenIdle", () => automaticGoalClosesWhenIdleTs(...args), (core) => longrunRust<ReturnType<typeof automaticGoalClosesWhenIdleTs>>(core, "closes_idle", { goalId: args[0].goalId, idleYield: args[0].idleYield, lifecycle: args[0].lifecycle }));
}
export function automaticGoalClosesOnFirstQuestion(...args: Parameters<typeof automaticGoalClosesOnFirstQuestionTs>): ReturnType<typeof automaticGoalClosesOnFirstQuestionTs> {
  return rustCall("one", "longrun.auto-goal-quiescence.automaticGoalClosesOnFirstQuestion", () => automaticGoalClosesOnFirstQuestionTs(...args), (core) => longrunRust<ReturnType<typeof automaticGoalClosesOnFirstQuestionTs>>(core, "closes_first_question", { goalId: args[0].goalId, lifecycle: args[0].lifecycle, pendingQuestion: args[0].pendingQuestion, boundary: args[0].boundary }));
}
