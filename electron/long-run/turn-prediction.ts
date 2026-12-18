/**
 * The prediction composer on the desktop.
 *
 * At the end of a Goal turn that asked the host to go on, Main builds `agentlas.turn-facts.v1` from the live goal plan, asks the
 * composer (agentlas-core `turn_predict`; the TypeScript twin shared/turn-prediction.ts when the addon lacks it) for the next turn,
 * keeps the record as the next turn end's `history`, and acts through the paths that already exist:
 *   run    the existing goal-continuation wake; its resume prompt carries the composed `text` as the `goal.plan.prediction` module
 *   wait   the existing wake at `at_ms`, or no wake while the person / the owner is needed (the owner-answer hold), with `notice`
 *   offer  no further automatic turn: the Goal rests for the owner and `text` is offered as an editable composer draft
 *   end    no wake: the turn ends through the ordinary terminal verification
 *   none   the owner's own message is next: the existing path, unchanged
 * When the facts cannot be built (no plan, a plan behind the goal revision, a store error) nothing changes. The composer only chooses
 * among these existing moves and writes prompt text from registered modules: it never grants a tool, a permission or a new scheduler.
 */
import { createHash } from "node:crypto";
import { composeWithPolicy, TURN_FACTS_SCHEMA, type TurnFacts, type TurnPrediction } from "../../shared/turn-prediction";
import { selectActiveTactics, type LiveGoalPlan, type LiveTactic } from "../../shared/goal-shape";
import { rustCall } from "../rust-core/gate";
import { longrunRust } from "../rust-core/one-call";
import { listGoalPlanDecisions, readGoalPlan, recordGoalPlanDecision } from "../store/goal-plans";
import { getChatGoalRevision } from "../store/chat-goals";
import { stripStaffGuidance } from "../one/owner-prompt";
import { goalPlanIsFinished, goalTacticAttempts, ownerPausedOpen, predictedGoalPlanTactic } from "./goal-shaping";

/** `compose(policy, facts)`: the Rust core when the addon carries `turn_predict`, else the TypeScript twin (same shared vectors). */
export function composeTurnPrediction(facts: TurnFacts): TurnPrediction {
  return rustCall("one", "longrun.turn-prediction.compose", () => composeWithPolicy(facts),
    (core) => longrunRust<TurnPrediction>(core, "turn_predict", { facts: facts as Record<string, unknown> }));
}

/** turn_prediction rows live on plan_seq 0: no shape decision uses it, so a plan's observation cursor never moves with them. */
const PREDICTION_PLAN_SEQ = 0;

export interface StoredTurnPrediction extends TurnPrediction {
  planSeq: number;
  mutationIdentity: string | null;
  runId: string | null;
  hostStarted: boolean;
}

/** The newest prediction record of this goal revision, or null. */
export function latestGoalTurnPrediction(goalId: string, revision: number): StoredTurnPrediction | null {
  const row = listGoalPlanDecisions(goalId, { revision, planSeq: PREDICTION_PLAN_SEQ, kind: "turn_prediction", limit: 1 })[0];
  return row && row.payload.schema === "agentlas.turn-prediction.v1" ? row.payload as unknown as StoredTurnPrediction : null;
}

/**
 * The composed text a goal-continuation wake carries as `goal.plan.prediction`: the newest record said `run`, and the plan is the one
 * it was composed from (same plan_seq and content identity). Anything else answers null and the caller keeps its own plan note.
 */
export function goalContinuationPredictionText(plan: LiveGoalPlan): string | null {
  const last = latestGoalTurnPrediction(plan.goalId, plan.revision);
  if (!last || last.decision !== "run" || typeof last.text !== "string" || !last.text.trim()) return null;
  if (last.planSeq !== plan.planSeq || !plan.mutationIdentity || last.mutationIdentity !== plan.mutationIdentity) return null;
  return last.text;
}

const digest = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 12);
const tacticLabel = (tactic: LiveTactic): string => `${tactic.id}: ${tactic.description}`;

export interface GoalTurnFactsInput {
  plan: LiveGoalPlan;
  objective: string | null;
  criteria: readonly string[];
  nowMs: number;
  locale: string;
  /** The Goal runs on its own (desktop: every Goal turn in continuous mode). */
  auto: boolean;
  /** The turn ended in a typed failure. */
  failed: boolean;
  ownerUnanswered: boolean;
  /** The owner paused the whole Goal. */
  ownerHold: boolean;
  /** The previous prediction record of this goal revision (null: an owner-started turn starts the counters again). */
  history: Record<string, unknown> | null;
  attemptsOf: (tacticId: string) => number;
  /** The tactics this turn was dispatched with. */
  dispatchedTacticIds: ReadonlySet<string>;
  /** This turn's mark when it left a host receipt (an effect): progress on the dispatched tactics even before one closes. */
  turnMark: string | null;
}

/**
 * `agentlas.turn-facts.v1` from a live plan. Pure.
 * - progress items: every tactic not retired, `closed` when done with evidence, `held` when the owner paused it or its strategy,
 *   else `open`; the cursor is its status, an evidence digest, and this turn's mark on the tactics it was dispatched with (attempt
 *   counts are not progress);
 * - step: the tactic predictedGoalPlanPrompt names (a mission tree), else the plan's next selectable tactic; a tactic deferred by its
 *   retry backoff is a `wait` at that time; attempts are its blocked reports under this plan;
 * - verdict: `done` when goalPlanFinished, else `open`; the final report went out when the previous record ran it;
 * - owner.hold: the whole Goal paused, or every remaining step paused by the owner.
 */
export function goalTurnFacts(input: GoalTurnFactsInput): TurnFacts {
  const { plan, nowMs } = input;
  const pausedStrategies = new Set(plan.strategies.filter((s) => s.ownerPaused && s.status !== "retired").map((s) => s.id));
  const tactics = plan.tactics.filter((t) => t.status !== "retired").sort((a, b) => a.ord - b.ord);
  const items = tactics.map((t) => {
    const evidence = (t.evidence ?? "").trim();
    const paused = t.ownerPaused === true || (t.strategy_id !== null && pausedStrategies.has(t.strategy_id));
    const state: "closed" | "held" | "open" = t.status === "done" && evidence ? "closed" : t.status !== "done" && paused ? "held" : "open";
    const mark = input.turnMark && input.dispatchedTacticIds.has(t.id) ? `@${input.turnMark}` : "";
    return { id: t.id, state, cursor: `${t.status}${evidence ? `#${digest(evidence)}` : ""}${mark}` };
  });
  const openLabels = tactics.filter((_, i) => items[i]!.state === "open").map(tacticLabel);
  const pick = predictedGoalPlanTactic(plan, nowMs) ?? selectActiveTactics(plan, { nowMs, limit: 1 })[0] ?? null;
  const deferredMs = pick?.deferredUntil ? Date.parse(pick.deferredUntil) : Number.NaN;
  const deferred = pick?.guidance?.move === "retry_backoff" && Number.isFinite(deferredMs) && deferredMs > nowMs;
  const history = input.history;
  const criteria = input.criteria.map((c) => c.trim()).filter(Boolean);
  return {
    schema: TURN_FACTS_SCHEMA,
    now_ms: nowMs,
    locale: input.locale,
    auto: input.auto,
    goal: {
      text: input.objective,
      done_when: criteria.length ? criteria.join("; ") : null,
      verdict: goalPlanIsFinished(plan) ? "done" : "open",
      final_reported: history?.decision === "run" && history?.reason === "final_report",
    },
    owner: { unanswered: input.ownerUnanswered, hold: input.ownerHold || (!pick && ownerPausedOpen(plan).length > 0) },
    last_turn: { delivered: !input.failed, failed: input.failed },
    step: pick ? {
      action: deferred ? "wait" : "run",
      why: deferred ? "backoff" : null,
      at_ms: deferred ? deferredMs : null,
      need: pick.id,
      label: tacticLabel(pick),
      attempts: input.attemptsOf(pick.id),
      max_attempts: null,
    } : null,
    progress: { items, open_labels: openLabels },
    history: history ?? null,
    budget: {},
  };
}

/** What the host does with a prediction, among the moves it already has. */
export type GoalTurnAct =
  | { kind: "continue"; notBeforeMs: number | null }
  | { kind: "hold" }
  | { kind: "end" };

export function goalTurnActOf(prediction: Pick<TurnPrediction, "decision" | "reason" | "at_ms">): GoalTurnAct {
  switch (prediction.decision) {
    case "run": return { kind: "continue", notBeforeMs: null };
    case "wait":
      if (prediction.at_ms !== null) return { kind: "continue", notBeforeMs: prediction.at_ms };
      return prediction.reason === "person_needed" || prediction.reason === "owner_hold" ? { kind: "hold" } : { kind: "continue", notBeforeMs: null };
    case "offer": return { kind: "hold" };
    case "end": return { kind: "end" };
    default: return { kind: "continue", notBeforeMs: null };
  }
}

export interface GoalTurnEndInput {
  goalId: string;
  chatId: string;
  runId: string;
  nowMs: number;
  locale: "ko" | "en";
  auto: boolean;
  /** The turn left a host receipt (an effect). */
  progressed: boolean;
  /** A host-started goal-continuation turn: the counters carry on. An owner-started turn starts them again. */
  hostStarted: boolean;
  failed: boolean;
  ownerHold: boolean;
  ownerUnanswered: boolean;
}

export interface GoalTurnEndPrediction {
  prediction: TurnPrediction;
  act: GoalTurnAct;
  /** The notice in both product locales (the phone picks its own), when there is one. */
  noticeI18n: { ko: string; en: string } | null;
}

/**
 * Builds the facts of this Goal turn end, composes, and records the prediction as the next turn end's history. Null when the facts
 * cannot be built or recorded: the caller keeps its existing path.
 */
export function predictGoalTurnEnd(input: GoalTurnEndInput): GoalTurnEndPrediction | null {
  try {
    const revision = getChatGoalRevision(input.goalId);
    const plan = readGoalPlan(input.goalId);
    if (!revision || !plan || plan.revision !== revision.revision || revision.chatId !== input.chatId) return null;
    const history = input.hostStarted ? latestGoalTurnPrediction(input.goalId, plan.revision) : null;
    const dispatched = new Set<string>();
    for (const row of listGoalPlanDecisions(input.goalId, { revision: plan.revision, planSeq: plan.planSeq, kind: "tactic_dispatch", limit: 20 })) {
      if (row.payload.runId !== input.runId || !Array.isArray(row.payload.tacticIds)) continue;
      for (const id of row.payload.tacticIds) if (typeof id === "string") dispatched.add(id);
    }
    const facts = goalTurnFacts({
      plan,
      objective: stripStaffGuidance(revision.objective).trim() || null,
      criteria: revision.acceptanceCriteria.map((c) => stripStaffGuidance(c.text)),
      nowMs: input.nowMs,
      locale: input.locale,
      auto: input.auto,
      failed: input.failed,
      ownerUnanswered: input.ownerUnanswered,
      ownerHold: input.ownerHold,
      history: history as unknown as Record<string, unknown> | null,
      attemptsOf: (id) => goalTacticAttempts(plan, id),
      dispatchedTacticIds: dispatched,
      turnMark: input.progressed ? input.runId : null,
    });
    const prediction = composeTurnPrediction(facts);
    recordGoalPlanDecision({ goalId: input.goalId, revision: plan.revision, planSeq: PREDICTION_PLAN_SEQ, kind: "turn_prediction",
      createdAt: new Date(input.nowMs).toISOString(),
      payload: { ...prediction, planSeq: plan.planSeq, mutationIdentity: plan.mutationIdentity ?? null, runId: input.runId, hostStarted: input.hostStarted } });
    const ko = prediction.notice ? composeWithPolicy({ ...facts, locale: "ko" }).notice : null;
    const en = prediction.notice ? composeWithPolicy({ ...facts, locale: "en" }).notice : null;
    return { prediction, act: goalTurnActOf(prediction), noticeI18n: ko && en ? { ko, en } : null };
  } catch (error) {
    console.warn("[turn-prediction] goal turn facts unavailable; the existing continuation path is used:", error instanceof Error ? error.message : String(error));
    return null;
  }
}

/**
 * Host follow-ups that are not the turn end above: the verifier's retry (verification_retry_required), a turn that settled with no
 * completion chain (goal_turn_settled) and a checkpoint follow-up. Measured on 9 live Goals: every automatic turn came
 * from these and the blocked-goal sweep that runs what they schedule; the composer, called only where a turn asked the host to go on,
 * ran 0 times. Here the same composer chooses among the same moves before the follow-up is written: hold rests the Goal for the
 * owner, a `wait` time becomes the follow-up's requested time, run keeps the follow-up (the sweep's goal-continuation turn carries
 * the composed text). `end` keeps the follow-up too: the verifier just said the Goal is not done, and it stays the authority on done.
 */
export const COMPOSED_GOAL_FOLLOW_UP_REASONS: ReadonlySet<string> = new Set([
  "verification_retry_required", "goal_turn_settled", "checkpoint-follow-up",
]);

export interface GoalFollowUpDecision extends GoalTurnEndPrediction {
  /** The turn end of this invocation already composed (one record per turn): its act is applied again, nothing is recorded. */
  reused: boolean;
}

export interface GoalFollowUpDeps {
  revisionOf: (goalId: string) => { revision: number; lifecycle?: string | null } | null;
  latest: (goalId: string, revision: number) => StoredTurnPrediction | null;
  predict: (input: GoalTurnEndInput) => GoalTurnEndPrediction | null;
}

const followUpDeps: GoalFollowUpDeps = {
  revisionOf: (goalId) => getChatGoalRevision(goalId),
  latest: latestGoalTurnPrediction,
  predict: predictGoalTurnEnd,
};

/** The composer's choice for a host follow-up, or null (another reason, an ongoing Goal, no facts): the follow-up as before. */
export function composeGoalFollowUp(input: GoalTurnEndInput & { reason: string }, deps: GoalFollowUpDeps = followUpDeps): GoalFollowUpDecision | null {
  if (!COMPOSED_GOAL_FOLLOW_UP_REASONS.has(input.reason)) return null;
  try {
    const revision = deps.revisionOf(input.goalId);
    // An ongoing Goal keeps its own cycle cadence (the turn-end composer is not asked for it either).
    if (!revision || revision.lifecycle === "ongoing") return null;
    const last = deps.latest(input.goalId, revision.revision);
    if (last && last.runId === input.runId) return { prediction: last, act: goalTurnActOf(last), noticeI18n: null, reused: true };
    const made = deps.predict(input);
    return made ? { ...made, reused: false } : null;
  } catch (error) {
    console.warn("[turn-prediction] follow-up composition unavailable; the follow-up is written as before:", error instanceof Error ? error.message : String(error));
    return null;
  }
}
