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
import { canPredictTactic, confirmedTacticIds, missionCovered, pausedDependents, pendingRetryAt, projectGoalPlanReadiness, projectTacticSelection, recurringPassOrder, resourceRetryDue, retryDependents, type LiveGoalPlan, type LiveTactic } from "../../shared/goal-shape";
import { rustCall } from "../rust-core/gate";
import { longrunRust } from "../rust-core/one-call";
import { listGoalPlanDecisions, readGoalPlan, recordGoalPlanDecision } from "../store/goal-plans";
import { getChatGoalRevision } from "../store/chat-goals";
import { stripStaffGuidance } from "../one/owner-prompt";
import { goalPlanIsFinished, goalTacticAttempts, ownerPausedOpen } from "./goal-shaping";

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
export function goalContinuationPredictionText(plan: LiveGoalPlan, nowMs = Date.now()): string | null {
  const last = latestGoalTurnPrediction(plan.goalId, plan.revision);
  if (!last || last.decision !== "run" || typeof last.text !== "string" || !last.text.trim()) return null;
  if (last.planSeq !== plan.planSeq || !plan.mutationIdentity || last.mutationIdentity !== plan.mutationIdentity) return null;
  if (!last.step || (plan.shape !== "mission_tree" && last.step.phase !== "observe")) return last.text;
  // Pause/resume can revoke a nomination without changing any plan node.
  // Timers and evidence checks can also change the next step between turns.
  // Use the same live selection as the panel and the fresh dispatch prompt.
  const { predicted, recheck } = projectTacticSelection(plan, { nowMs });
  const next = last.step.phase === "observe" ? recheck : recheck ? null : predicted;
  return next && next.id === last.step.need ? last.text : null;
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
  /** The owner keeps this Goal open, or gave it a rhythm ("every hour, ten times"): its repeats go on, one round of them is not the end. */
  ongoing?: boolean;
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
 * - progress items: every tactic not retired, `closed` when done with evidence and verified inputs or a repeat that has passed, `held` when the owner paused it, its strategy or a required input,
 *   else `open`; the cursor is its status, an evidence digest, and this turn's mark on the tactics it was dispatched with (attempt
 *   counts are not progress);
 * - step: the tactic predictedGoalPlanPrompt names (a mission tree), else the plan's next selectable tactic; a tactic deferred by its
 *   retry backoff is a `wait` at that time; attempts are its blocked reports under this plan;
 * - verdict: `done` when goalPlanFinished or every step of a mission tree has run (missionCovered; not for a Goal kept open), else `open`; the final report went out when the previous record ran it;
 * - owner.hold: the whole Goal paused, or all remaining work waits on an owner pause.
 */
export function goalTurnFacts(input: GoalTurnFactsInput): TurnFacts {
  const { plan, nowMs } = input;
  const pausedStrategies = new Set(plan.strategies.filter((s) => s.ownerPaused && s.status !== "retired").map((s) => s.id));
  const tactics = plan.tactics.filter((t) => t.status !== "retired").sort((a, b) => a.ord - b.ord);
  const waiting = pausedDependents(plan);
  const { pending, predicted, recheck, tactics: candidates } = projectTacticSelection(plan, { nowMs });
  const confirmed = confirmedTacticIds(plan, pending);
  const items = tactics.map((t) => {
    const evidence = (t.evidence ?? "").trim();
    const paused = waiting.has(t.id) || t.ownerPaused === true || (t.strategy_id !== null && pausedStrategies.has(t.strategy_id));
    // A repeat never becomes "done": one that passed and is not blocked is a confirmed step, or a goal with repeats could never count to its end.
    // One whose input is open again is not: its last pass was made with the old result.
    const closed = confirmed.has(t.id);
    const state: "closed" | "held" | "open" = closed ? "closed" : paused ? "held" : "open";
    const mark = input.turnMark && input.dispatchedTacticIds.has(t.id) ? `@${input.turnMark}` : "";
    // Two valid checks can report identical values. Count the cleared reservation
    // once, never the passage of time, a failed attempt or the next routine poll.
    const recovery = evidence && t.resolvedRetryAtMs ? `/r${t.resolvedRetryAtMs}` : "";
    return { id: t.id, state, cursor: `${t.status}${evidence ? `#${digest(evidence)}` : ""}${recovery}${mark}` };
  });
  // A consumer remains open but is not a suggestion until its inputs have proof.
  const openLabels = tactics.filter((t, i) => items[i]!.state === "open" && !pending.has(t.id)).map(tacticLabel);
  const pick = recheck ?? predicted ?? candidates[0] ?? null;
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
      verdict: goalPlanIsFinished(plan, pending) || (!input.ongoing && missionCovered(plan, pending)) ? "done" : "open",
      final_reported: history?.decision === "run" && history?.reason === "final_report",
    },
    owner: { unanswered: input.ownerUnanswered, hold: input.ownerHold || (!pick && ownerPausedOpen(plan).length > 0) },
    last_turn: { delivered: !input.failed, failed: input.failed },
    step: pick ? {
      action: recheck ? "observe" : deferred ? "wait" : "run",
      why: deferred ? "backoff" : null,
      at_ms: deferred ? deferredMs : null,
      need: pick.id,
      label: !recheck ? tacticLabel(pick) : input.locale === "ko"
        ? `${tacticLabel(pick)} — 재실행 없이 기존 결과 확인. 확인 조건은 ${pick.done_when}`
        : `${tacticLabel(pick)} — check the stored result without repeating the action. Verify ${pick.done_when}`,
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

// After one unchanged poll, let the existing wake carry the earliest reserved
// retry. A wait conveys no permission. Dispatch rechecks the plan at wake time.
function nextRetryAfterPoll(plan: LiveGoalPlan, previousId: unknown, pollId: unknown, nowMs: number): { task: LiveTactic; at: number } | null {
  if (plan.shape !== "mission_tree" || !plan.mutationIdentity || plan.predictedTacticId === pollId) return null;
  const poll = plan.tactics.find(t => t.id === pollId);
  const previous = plan.tactics.find(t => t.id === previousId);
  if (!poll || !previous || !recurringPassOrder(poll) || !recurringPassOrder(previous)) return null;
  // The writer assigns a new pass above every peer's effective order,
  // including legacy counts. Only the completed pass needs an explicit stamp.
  if (previous !== poll && !(previous.lastPassOrder &&
      previous.lastPassOrder > recurringPassOrder(poll))) return null;
  if (previous.status !== "active" || poll.status !== "active") return null;
  const { branches } = projectGoalPlanReadiness(plan, { nowMs });
  const byId = new Map(branches.map(branch => [branch.nodeId, branch]));
  let delayed: Map<string, LiveTactic> | undefined;
  let referenced: Set<string> | undefined;
  let first: { task: LiveTactic; at: number } | null = null;
  for (const t of plan.tactics) {
    if (t.status === "retired" || (t.status === "done" && t.evidence?.trim())) continue;
    const branch = byId.get(t.id);
    // A locally paused, independent monitor cannot change the next useful
    // wake. Keep its pause intact and never look through a dependency or hold.
    if (t.status === "active" && t.kind === "recurring" && t.ownerPaused &&
        !t.guidance && !t.deferredUntil && t.depends_on?.length === 0 &&
        branch?.reasonCodes.length === 1 && branch.reasonCodes[0] === "owner_paused") {
      referenced ??= new Set(plan.tactics.flatMap(node => node.status === "retired" ? [] : node.depends_on ?? []));
      if (!referenced.has(t.id)) continue;
    }
    if (t.status !== "active" || !branch?.inspectable) return null;
    const reasons = branch.reasonCodes;
    if (reasons.includes("dependency_unmet") && reasons.every(r => r === "dependency_unmet" || r === "deferred")) {
      const unscheduled = !t.guidance && !t.deferredUntil;
      if (unscheduled && t.kind === "one_off") continue;
      // A consumer's own timer (even when due) cannot release its input.
      // Trace from independent reservations only. The consumer keeps its
      // timer and must pass readiness again after the input reports.
      const resourceWait = t.guidance?.cause === "resource_busy" &&
        (pendingRetryAt(t, nowMs) !== null || resourceRetryDue(t, nowMs));
      if ((unscheduled && t.kind === "recurring") || resourceWait) {
        delayed ??= retryDependents(plan, nowMs, root => !byId.get(root.id)?.reasonCodes.includes("dependency_unmet"));
        if (delayed.has(t.id)) continue;
      }
    }
    if (t.kind === "recurring" && !t.guidance && !t.deferredUntil) {
      if (!recurringPassOrder(t) || !canPredictTactic(t, branch, nowMs)) return null;
      continue;
    }
    // A recurring check can itself be waiting for a resource, even on its first pass.
    if (t.kind !== "one_off" && t.kind !== "recurring") return null;
    const at = pendingRetryAt(t, nowMs);
    if (!at || t.guidance?.cause !== "resource_busy" ||
        reasons.some(r => r !== "deferred" && r !== "prerequisites_legacy_unknown")) return null;
    if (!first || at < first.at) first = { task: t, at };
  }
  if (first && plan.deadline_at && !(first.at < Date.parse(plan.deadline_at))) return null;
  return first;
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
      ongoing: revision.lifecycle === "ongoing" || !!revision.cadence,
      failed: input.failed,
      ownerUnanswered: input.ownerUnanswered,
      ownerHold: input.ownerHold,
      history: history as unknown as Record<string, unknown> | null,
      attemptsOf: (id) => goalTacticAttempts(plan, id),
      dispatchedTacticIds: dispatched,
      turnMark: input.progressed ? input.runId : null,
    });
    let prediction = composeTurnPrediction(facts);
    // Only replace an allowed repeat, never a stop, hold, observation or budget decision.
    if (prediction.decision === "run" && prediction.streak > 0 && !input.progressed &&
        history?.planSeq === plan.planSeq && history.step && facts.step?.action === "run") {
      const retry = nextRetryAfterPoll(plan, history.step.need, prediction.step?.need, input.nowMs);
      if (retry) {
        facts.step = { action: "wait", why: "backoff", at_ms: retry.at, need: retry.task.id,
          label: tacticLabel(retry.task), attempts: goalTacticAttempts(plan, retry.task.id), max_attempts: null };
        prediction = composeTurnPrediction(facts);
      }
    }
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
