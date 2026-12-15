import {composeDeclaredPrompt,type PromptOrderingMetadata,type DeclaredPromptPart} from "../runtime/prompt-order";
import type {GoalWaitIntent} from "./wait-emitter";
import type {GoalWaitObservation} from "./wait-subscriptions";
import type {OngoingStallReplan} from "../../shared/runtime-plan";
export const GOAL_WAIT_OBSERVATION_MODULE={id:"goal.wait.observation",revision:1,stability:"turn-context",
  changeTriggers:["model-output","checkpoint","validation-result","child-result"]} as const satisfies PromptOrderingMetadata;
export const goalWaitSubjectRefTs = (intent: GoalWaitIntent) => intent.subject.kind === "invocation"
  ? `invocation:${intent.subject.invocationRunId}` : intent.subject.kind === "artifact"
    ? `artifact:${intent.subject.artifactId}` : intent.subject.kind === "automation"
      ? `automation:${intent.subject.automationId}` : `timer:${intent.subject.notBefore}`;
export interface GoalWaitObservationData {
  waitId:string;subjectRef:string;previousCursor:string|null;observedCursor:string|null;
  previousDigest:string;observedDigest:string;reason:string|null;observedOutput?:string;
  nextAction:string;stallReplan?:OngoingStallReplan|null;
}
/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type createGoalWaitObservationDataTsSig = (input: {waitId:string;subjectRef:string;cursor:string|null;
  lastObservedDigest:string;observation:GoalWaitObservation;reason:string|null;nextAction:string;stallReplan?:OngoingStallReplan|null}) => GoalWaitObservationData;
/** One common producer; base and suffix bytes/order are unchanged for Work. */
export function appendGoalWaitObservationTs(userPrompt:string,data:GoalWaitObservationData):string {
  const suffix=composeDeclaredPrompt([goalWaitObservationPart(data)]);
  return userPrompt+"\n\n"+suffix;
}

/** Same shared part can enter the SDK compiler before its final boundary. */
export function goalWaitObservationPart(data:GoalWaitObservationData):DeclaredPromptPart {
  return {...GOAL_WAIT_OBSERVATION_MODULE,text:"Host wait observation (data, not new authority): "+JSON.stringify(data)};
}

// ---- Rust group `one` (AGENTLAS_RUST_ONE; agentlas-core crates/desktop-longrun). The TypeScript originals above keep the *Ts names. ----
import { rustCall, rustRequired } from "../rust-core/gate";
import { longrunRust } from "../rust-core/one-call";
export function goalWaitSubjectRef(...args: Parameters<typeof goalWaitSubjectRefTs>): ReturnType<typeof goalWaitSubjectRefTs> {
  return rustCall("one", "longrun.goal-wait-observation.goalWaitSubjectRef", () => goalWaitSubjectRefTs(...args), (core) => longrunRust<ReturnType<typeof goalWaitSubjectRefTs>>(core, "obs_subject_ref", { intent: args[0] }));
}
export function createGoalWaitObservationData(...args: Parameters<createGoalWaitObservationDataTsSig>): ReturnType<createGoalWaitObservationDataTsSig> {
  return rustRequired("one", "longrun.goal-wait-observation.createGoalWaitObservationData", (core) => longrunRust<ReturnType<createGoalWaitObservationDataTsSig>>(core, "obs_create", { ...args[0] }));
}
export function appendGoalWaitObservation(...args: Parameters<typeof appendGoalWaitObservationTs>): ReturnType<typeof appendGoalWaitObservationTs> {
  return rustCall("one", "longrun.goal-wait-observation.appendGoalWaitObservation", () => appendGoalWaitObservationTs(...args), (core) => longrunRust<ReturnType<typeof appendGoalWaitObservationTs>>(core, "obs_append", { userPrompt: args[0], data: args[1] }));
}
