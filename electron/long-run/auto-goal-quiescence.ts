import { isAutoMessageGoalId } from "../../shared/auto-goal";

/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type automaticGoalClosesWhenIdleTsSig = (input: {
  goalId: string | null | undefined;
  idleYield: boolean;
  lifecycle: string | null | undefined;
}) => boolean;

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
import { rustCall, rustRequired } from "../rust-core/gate";
import { longrunRust } from "../rust-core/one-call";
export function automaticGoalClosesWhenIdle(...args: Parameters<automaticGoalClosesWhenIdleTsSig>): ReturnType<automaticGoalClosesWhenIdleTsSig> {
  return rustRequired("one", "longrun.auto-goal-quiescence.automaticGoalClosesWhenIdle", (core) => longrunRust<ReturnType<automaticGoalClosesWhenIdleTsSig>>(core, "closes_idle", { goalId: args[0].goalId, idleYield: args[0].idleYield, lifecycle: args[0].lifecycle }));
}
export function automaticGoalClosesOnFirstQuestion(...args: Parameters<typeof automaticGoalClosesOnFirstQuestionTs>): ReturnType<typeof automaticGoalClosesOnFirstQuestionTs> {
  return rustCall("one", "longrun.auto-goal-quiescence.automaticGoalClosesOnFirstQuestion", () => automaticGoalClosesOnFirstQuestionTs(...args), (core) => longrunRust<ReturnType<typeof automaticGoalClosesOnFirstQuestionTs>>(core, "closes_first_question", { goalId: args[0].goalId, lifecycle: args[0].lifecycle, pendingQuestion: args[0].pendingQuestion, boundary: args[0].boundary }));
}
