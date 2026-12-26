import { createHash } from "node:crypto";
import { fixedPurposePrompt, purposePrompt } from "../runtime/purpose-prompts";
/**
 * 골 구조 판단 → 계획 → 실행 연결(One·Work 공통).
 * docs/2026-09-24-PLAN-persistent-autonomy-foundation.md "골 구조 판단" S-4.
 *
 * 1) 목표가 만들어지거나 목적이 개정되면(= 그 개정에 모양 판단이 없으면) **그 턴을 시작하기 전에** 가장 강한 계획 모델이
 *    도구 없이 한 번 모양을 정한다(판정 풀, 풀 안 폴백). 호스트는 shared/goal-shape.ts 로 결정적으로 검증한다.
 *    판단이 실패하면 목표를 막지 않는다 — 단일 전술 폴백으로 저장하고 다음 턴 시작에 다시 판단한다.
 * 2) 턴 문맥에는 활성 전술만(R9) 넣고, 표식으로 전술 완료·막힘·계획 연산을 받는다(산문 파싱 없음).
 * 3) 막힘은 지속 정책(shared/persistence-policy.ts)이 다음 수를 고른다. 단일 전술이 두 번 막히면 모양을 다시 판단한다(ADaPT 승격).
 * 4) 트리는 review_every_hours 마다 전략 리뷰 절을 넣는다. 속도는 shared/mission-pace.ts, 센서는 Agent Strategy(KPI 표본 저장소,
 *    long-run/agent-strategy.ts) — 표본이 없으면 "no_sensor" = 인프라 상태. KPI 상태가 바뀌면 시간과 무관하게 재계획 블록이 들어간다.
 */
import {
  callConnectedModelDetailed,
  configuredOrchestratorJudgmentPolicy,
  type JudgmentRuntimeAttempt,
  type JudgmentRuntimeReceipt,
} from "../system-agents/judgment";
import {
  GOAL_SHAPE_LIMITS,
  GOAL_SHAPE_OUTPUT_SCHEMA,
  NATURE_SHAPE,
  checkPlanOp,
  extractGoalPlanSequence,
  type GoalPlanMarker,
  fallbackGoalShape,
  parseGoalShapeDraft,
  canPredictTactic,
  canRestoreEvidence,
  recurringPassOrder,
  resourceRetryDue,
  pausedDependents,
  pendingRetryAt,
  projectTacticSelection,
  missionCovered,
  releasesAfterPass,
  startsWithPrerequisiteCheck,
  projectGoalPlanReadiness,
  validateGoalShape,
  validateTacticDependencies,
  type GoalTactic,
  type GoalShapePlan,
  type LiveGoalPlan,
  type LiveTactic,
  type PlanBranchReadiness,
  type PlanOp,
  type TacticMarker,
  confirmedTacticIds,
  type GoalPlanView,
} from "../../shared/goal-shape";
import { missionPace, type MissionPace } from "../../shared/mission-pace";
import { extractAgentStrategyMarkers } from "../../shared/agent-strategy";
import {
  agentStrategyMode,
  applyKpiMarkers,
  applyStrategyShift,
  buildKpiShiftContext,
  evaluateGoalKpis,
  goalKpiSampleCount,
  kpiMeasurementLines,
  krMetricSamples,
  krStrategyView,
} from "./agent-strategy";
import type { RuntimeSelection } from "../../shared/types";
import { MIN_RETRY_DELAY_MS, decidePersistenceMove, isPersistenceBoundaryKind, type FailureCause, type PersistenceAttempt, type PersistenceBoundaryKind } from "../../shared/persistence-policy";
import { askOwnerOnce } from "../harness/owner-ask";
import { AGENT_ASK_OPEN } from "../../shared/agent-control-blocks";
import {
  goalPlanTacticPayload,
  withCurrentGoalPlan,
  goalPlanInvocationReceipts,
  goalPlanInterruptionsSince,
  goalPlanOwnerControlEpoch,
  insertGoalPlanNode,
  listGoalPlanDecisions,
  readGoalPlan,
  recordGoalPlanDecision,
  saveGoalPlan,
  updateGoalPlanNode,
} from "../store/goal-plans";
import { getChatGoalRevision } from "../store/chat-goals";
import { getLongRunByGoalId, longRunOwnerHold } from "../store/long-runs";
import { currentUiLocale } from "../ui-locale";
import { AGENTLAS_TURN_TOOLS } from "../turn-tools/mcp-server";
import { UNCERTAIN_EFFECT_POLICY } from "../../shared/uncertain-effect-policy";

export const GOAL_SHAPE_TIMEOUT_MS = 60_000;
/** 폴백 뒤 재판단 상한 — 넘으면 6시간에 한 번만 다시 묻는다(매 턴 60초 지연 방지). */
export const GOAL_SHAPE_FALLBACK_RETRIES = 3;
const FALLBACK_RETRY_COOLDOWN_MS = 6 * 60 * 60_000;
/** 단일 전술이 이만큼 막히면 모양을 다시 판단한다(ADaPT: 실패한 곳에서만 더 쪼갠다). */
export const SINGLE_TACTIC_PROMOTION_FAILURES = 2;

export type GoalShapeModelCall = (opts: Parameters<typeof callConnectedModelDetailed>[0]) =>
  Promise<{ text: string | null; runtimeReceipt?: JudgmentRuntimeReceipt; attempts?: JudgmentRuntimeAttempt[]; failure?: { kind?: string; message?: string } }>;

/**
 * The language of every owner-visible text field of the plan tree. Owner 2026-09-28: the goal panel showed
 * English strategic/sub-goal text, methods and done_when in Korean rooms because the planner always wrote
 * English. Ids, enum values and JSON keys stay English (machine), owner quotes stay verbatim.
 */
export function goalPlanTextLanguageRule(locale: "ko" | "en"): string {
  const fields = "rationale, mission.objective, mission.diagnosis, key_results metric/unit, strategies hypothesis/kpi, tactics description/done_when, boundaries text";
  return locale === "ko"
    ? `locale: text fields in Korean (한국어), whatever language the goal or evidence is in: ${fields}\nKeep ids (t1, s1), enum values (shape, problem_nature, kind, source), JSON keys, ISO durations in English; boundary quote = exact substring of owner text`
    : `locale: text fields in English: ${fields}\nKeep ids, enum values, JSON keys as specified; boundary quote = exact substring of owner text`;
}

export function goalShapeSystemPrompt(locale: "ko" | "en" = "en"): string {
  const policy = fixedPurposePrompt("purpose.goal.shape.policy", [
    "plan: simplest Cynefin shape; clear/chaotic=single tactic (stabilize chaos), complicated=ordered tactics, complex=mission strategies as experiments",
    "tactics: change state within one session; observable done_when; every tree tactic serves a strategy; all strategies serve owner intent",
    "targets/baseline/deadline: owner-stated only; deadlines use ISO dates/durations (P30D); no numeric KR => []; yes/no end state stays objective; cadence advisory, never a cap",
    "boundaries: exact owner quote or explicit platform/legal rule_ref; invent no limits; prerequisites met refs are assertions until host verifies, never completion proof",
    "output: supplied draft schema only; mission=null/strategies=[] outside mission_tree",
  ]);
  return purposePrompt([
    { id: "purpose.goal.shape.policy", revision: 2, stability: "fixed-policy", changeTriggers: ["release"], text: policy },
    { id: "purpose.goal.shape.locale", revision: 1, stability: "configuration", changeTriggers: ["locale"], text: goalPlanTextLanguageRule(locale) },
  ]);
}

export interface GoalShapeJudgment {
  ok: boolean;
  plan: GoalShapePlan | null;
  notes: string[];
  reason: string | null;
  rawText: string | null;
  runtimeReceipt: JudgmentRuntimeReceipt | null;
  attempts: JudgmentRuntimeAttempt[];
  elapsedMs: number;
}

/** 모양 판단 한 번(도구 없음, 판정 풀). 실패해도 throw 하지 않는다. */
export async function judgeGoalShape(input: {
  objective: string;
  ownerText: string;
  createdAt: string;
  priorFacts?: Record<string, unknown> | null;
  signal?: AbortSignal;
  timeoutMs?: number;
  callModel?: GoalShapeModelCall;
  /** 계약·실측용: 풀 정책을 주입(없으면 설정된 오케스트레이터 풀). */
  selectionPolicy?: ReturnType<typeof configuredOrchestratorJudgmentPolicy>;
  /**
   * The runtime this Goal's turn is about to use. With no configured orchestrator judgment pool the plan is
   * decided on it (no tools) instead of falling back to a single generic tactic: goal completion now rolls up
   * from this decomposition (shared/goal-rollup.ts), so an unshaped Goal would never get its own checklist.
   */
  runtimeSelection?: RuntimeSelection;
  /** The owner pressed "나누기" in the goal panel: decompose this goal into a structured plan. */
  ownerRequest?: boolean;
  /** The owner's app locale; the plan's text fields are written in it. Default: the app UI locale. */
  locale?: "ko" | "en";
}): Promise<GoalShapeJudgment> {
  const started = Date.now();
  const fail = (reason: string, extra: Partial<GoalShapeJudgment> = {}): GoalShapeJudgment => ({
    ok: false, plan: null, notes: [], reason, rawText: null, runtimeReceipt: null, attempts: [], elapsedMs: Date.now() - started, ...extra,
  });
  const policy = input.selectionPolicy === undefined ? configuredOrchestratorJudgmentPolicy() : input.selectionPolicy;
  if (!policy && !input.callModel && !input.runtimeSelection) return fail("goal_shape_judgment_pool_unconfigured");
  const payload = purposePrompt([
    ...(input.priorFacts ? [{
      id: "purpose.goal.shape.retry-guide", revision: 1, stability: "fixed-policy" as const,
      changeTriggers: ["release", "checkpoint"] as const,
      text: "previous shape failed; decompose further only where it failed; larger shape allowed",
    }] : []),
    ...(input.ownerRequest ? [{
      id: "purpose.goal.shape.owner-plan-guide", revision: 1, stability: "fixed-policy" as const,
      changeTriggers: ["release", "owner-input"] as const,
      text: "owner asked for a structured plan (sub-goals; strategic goals if complex); keep owner intent exactly",
    }] : []),
    {
      id: "purpose.goal.shape.input", revision: 2, stability: "turn-context",
      changeTriggers: ["task", "owner-input", "goal-revision", "checkpoint"],
      text: JSON.stringify({
        now: input.createdAt,
        goal_objective: input.objective,
        owner_text: input.ownerText,
        ...(input.priorFacts ? { previous_attempt: input.priorFacts } : {}),
      }),
    },
  ]);
  let detailed: Awaited<ReturnType<GoalShapeModelCall>>;
  try {
    detailed = await (input.callModel ?? callConnectedModelDetailed)({
      systemPrompt: goalShapeSystemPrompt(input.locale ?? (currentUiLocale() === "ko" ? "ko" : "en")),
      input: payload,
      timeoutMs: input.timeoutMs ?? GOAL_SHAPE_TIMEOUT_MS,
      signal: input.signal,
      ...(policy ? { selectionPolicy: policy } : input.runtimeSelection ? { runtimeSelection: input.runtimeSelection } : {}),
      requireNoTools: true,
      outputSchema: { name: "agentlas_goal_shape_draft_v1", schema: GOAL_SHAPE_OUTPUT_SCHEMA },
      accept: (text: string) => validateGoalShape(parseGoalShapeDraft(text), input.ownerText, input.createdAt).ok,
    });
  } catch {
    return fail("goal_shape_runtime_failed");
  }
  const attempts = detailed.attempts ?? [];
  const receipt = detailed.runtimeReceipt ?? null;
  if (!detailed.text) return fail(detailed.failure?.message ? `goal_shape_unavailable:${String(detailed.failure.message).slice(0, 80)}` : "goal_shape_unavailable",
    { attempts, runtimeReceipt: receipt });
  const validated = validateGoalShape(parseGoalShapeDraft(detailed.text), input.ownerText, input.createdAt);
  if (!validated.ok) return fail(`goal_shape_invalid:${validated.reason}`, { rawText: detailed.text.slice(0, 4000), attempts, runtimeReceipt: receipt });
  return { ok: true, plan: validated.plan, notes: validated.notes, reason: null, rawText: detailed.text.slice(0, 8000),
    runtimeReceipt: receipt, attempts, elapsedMs: Date.now() - started };
}

/** 목표 원문(오너가 쓴 것) — KR 숫자·경계 인용의 대조 대상. */
export function goalOwnerText(goalId: string, objective: string): { revision: number; ownerText: string } {
  const revision = getChatGoalRevision(goalId);
  if (!revision) return { revision: 1, ownerText: objective };
  const texts = [revision.originalRequest.text, revision.sourceMessage.text, revision.objective];
  return { revision: revision.revision, ownerText: [...new Set(texts.filter((t) => typeof t === "string" && t.trim()))].join("\n") };
}

function judgmentReceipt(judgment: GoalShapeJudgment, trigger: string): Record<string, unknown> {
  return {
    schemaVersion: "agentlas.goal-shape-decision.v1",
    trigger,
    ok: judgment.ok,
    reason: judgment.reason,
    notes: judgment.notes,
    elapsedMs: judgment.elapsedMs,
    natureShapeMatch: judgment.plan ? NATURE_SHAPE[judgment.plan.problem_nature] === judgment.plan.shape : null,
    runtime: judgment.runtimeReceipt ? { ...judgment.runtimeReceipt.selection, route: judgment.runtimeReceipt.route } : null,
    attempts: judgment.attempts.map((attempt) => ({ outcome: attempt.outcome, elapsedMs: attempt.elapsedMs,
      kind: attempt.runtimeReceipt.selection.kind, model: attempt.runtimeReceipt.selection.model ?? null })),
  };
}

function tacticFacts(plan: LiveGoalPlan): Record<string, unknown> {
  return { previous_shape: plan.shape, tactics: plan.tactics.map((t) => ({ id: t.id, description: t.description, status: t.status,
    failures: t.failures, last_cause: t.guidance?.cause ?? null })) };
}

/**
 * 이 턴을 시작하기 전에 모양을 보장한다. One·Work 목표만.
 * 반환: 지금 쓸 계획(판단 실패면 폴백 계획), 또는 대상이 아니면 null.
 */
export async function ensureGoalShapeBeforeTurn(input: {
  goalId: string;
  objective: string;
  signal?: AbortSignal;
  nowMs?: number;
  callModel?: GoalShapeModelCall;
  selectionPolicy?: ReturnType<typeof configuredOrchestratorJudgmentPolicy>;
  runtimeSelection?: RuntimeSelection;
  onJudging?: () => void;
  /**
   * The owner asked for a decomposition from the goal panel ("나누기"). An unshaped, provisional or single-tactic plan is
   * judged again now (no cooldown); a structured plan is left alone.
   */
  ownerRequested?: boolean;
  /** The owner's app locale for the plan's text fields (One turns pass the reply locale). */
  locale?: "ko" | "en";
}): Promise<LiveGoalPlan | null> {
  const run = getLongRunByGoalId(input.goalId);
  if (!run) return null;
  // One planner call per goal at a time. A turn start, the panel's "나누기" and the panel's own re-division after a goal
  // revision can all ask at once; a second caller waits and then reads what the first saved instead of judging again
  // (a second plan_seq would also leave the first caller's turn holding a plan that no longer exists).
  return withGoalShapeLock(input.goalId, input.signal, () => ensureGoalShapeLocked(input));
}

type EnsureGoalShapeInput = Parameters<typeof ensureGoalShapeBeforeTurn>[0];

/** The longest a caller waits for another caller's planner call: a few of its own timeouts. A call that never settles must not hold the goal's next turn. */
const SHAPE_LOCK_WAIT_MS = 4 * GOAL_SHAPE_TIMEOUT_MS;
const shapeLocks = new Map<string, Promise<void>>();
async function withGoalShapeLock<T>(goalId: string, signal: AbortSignal | undefined, work: () => Promise<T>): Promise<T> {
  const prior = shapeLocks.get(goalId) ?? Promise.resolve();
  let release!: () => void;
  const mine = new Promise<void>((resolve) => { release = resolve; });
  const tail = prior.then(() => mine);
  shapeLocks.set(goalId, tail);
  try {
    // Waiting is cancelled with the caller (an aborted turn must not sit behind someone else's planner call), and bounded.
    await new Promise<void>((resolve, reject) => {
      if (signal?.aborted) { reject(signal.reason ?? new Error("goal_shape_cancelled")); return; }
      const done = () => { clearTimeout(timer); signal?.removeEventListener("abort", onAbort); };
      const onAbort = () => { done(); reject(signal?.reason ?? new Error("goal_shape_cancelled")); };
      const timer = setTimeout(() => { done(); resolve(); }, SHAPE_LOCK_WAIT_MS);
      timer.unref?.();
      signal?.addEventListener("abort", onAbort, { once: true });
      void prior.then(() => { done(); resolve(); });
    });
    return await work();
  } finally {
    release();
    void tail.then(() => { if (shapeLocks.get(goalId) === tail) shapeLocks.delete(goalId); });
  }
}

async function ensureGoalShapeLocked(input: EnsureGoalShapeInput): Promise<LiveGoalPlan | null> {
  const nowMs = input.nowMs ?? Date.now();
  const createdAt = new Date(nowMs).toISOString();
  const { revision, ownerText } = goalOwnerText(input.goalId, input.objective);
  const existing = readGoalPlan(input.goalId, revision);
  let trigger: string | null = null;
  let priorFacts: Record<string, unknown> | null = null;
  if (!existing) {
    trigger = revision > 1 ? "goal_revised" : "goal_created";
  } else if (existing.fallback) {
    // The plan was drawn beside a turn that ended before it could be handed over: it is this turn's plan, not one more question.
    const drawn = adoptDrawnGoalShape(input.goalId, revision);
    if (drawn) return drawn;
    const failedRetries = listGoalPlanDecisions(input.goalId, { revision, planSeq: existing.planSeq, kind: "reshape_requested", limit: 50 })
      .filter((row) => row.payload.reason === "shape_retry_failed");
    const lastRetry = failedRetries[0] ? Date.parse(failedRetries[0].createdAt) : Date.parse(existing.createdAt);
    if (input.ownerRequested || failedRetries.length < GOAL_SHAPE_FALLBACK_RETRIES || nowMs - lastRetry >= FALLBACK_RETRY_COOLDOWN_MS) {
      trigger = input.ownerRequested ? "owner_requested" : "fallback_retry";
    }
  } else if (input.ownerRequested && existing.shape === "single_tactic") {
    trigger = "owner_requested";
    priorFacts = tacticFacts(existing);
  } else {
    const promotion = listGoalPlanDecisions(input.goalId, { revision, planSeq: existing.planSeq, kind: "reshape_requested", limit: 50 })
      .find((row) => row.payload.reason === "single_tactic_failed_twice");
    if (promotion) { trigger = "promotion_after_failures"; priorFacts = tacticFacts(existing); }
  }
  if (!trigger) return existing;
  input.onJudging?.();
  const judgment = await judgeGoalShape({ objective: input.objective, ownerText, createdAt, priorFacts, signal: input.signal,
    callModel: input.callModel, selectionPolicy: input.selectionPolicy, runtimeSelection: input.runtimeSelection,
    ...(input.locale ? { locale: input.locale } : {}),
    ...(input.ownerRequested ? { ownerRequest: true } : {}) });
  if (judgment.ok && judgment.plan) {
    return saveGoalPlan({ goalId: input.goalId, revision, plan: judgment.plan, fallback: false,
      receipt: { ...judgmentReceipt(judgment, trigger), ownerText: ownerText.slice(0, 2000), rawText: judgment.rawText }, createdAt });
  }
  if (!existing) {
    // 목표를 막지 않는다: 단일 전술로 시작하고 다음 턴에 다시 판단한다.
    return saveGoalPlan({ goalId: input.goalId, revision, plan: fallbackGoalShape(input.objective), fallback: true,
      receipt: judgmentReceipt(judgment, trigger), createdAt });
  }
  recordGoalPlanDecision({ goalId: input.goalId, revision, planSeq: existing.planSeq, kind: "reshape_requested", createdAt,
    payload: { reason: "shape_retry_failed", trigger, judgment: judgmentReceipt(judgment, trigger) } });
  return existing;
}

// ── The plan is drawn beside the first turn ──────────────────────────────────

/**
 * Writing the plan of a new Goal takes the planner 8-28 s, at any effort (measured on Opus, 8 plans: it is the length of the plan), and the
 * Goal's work waited for it. A turn that can be told something while it runs starts at once on a provisional plan of one task and gets the
 * real one when it is written (goal-plan-handover.ts). Work that was reported before its plan was ready stays reported.
 */
export const PROVISIONAL_TASK_ID = "whole";
interface DrawnGoalShape { revision: number; provisionalSeq: number; plan: GoalShapePlan; receipt: Record<string, unknown>; createdAt: string }
const drawnShapes = new Map<string, DrawnGoalShape>();
const MAX_DRAWN = 32;

/** `canBeTold` false (Antigravity): this turn never gets the drawn plan, so none is promised. A turn that was promised one ended without a report (2026-12-26). */
function provisionalGoalShape(objective: string, canBeTold = true): GoalShapePlan {
  const whole = fallbackGoalShape(objective);
  return { ...whole, rationale: canBeTold ? "The host is drawing up the plan beside this turn and sends it when it is ready. Start on the goal now."
    : "The whole goal is one task. Start on it now.",
    tactics: [{ ...whole.tactics[0]!, id: PROVISIONAL_TASK_ID, description: "The whole goal" }] };
}

/** Null when the Goal has a plan already (or no run): then ensureGoalShapeBeforeTurn decides, as before. `drawn` says whether there is one to hand over. */
export function beginGoalShapeBesideTurn(input: Omit<EnsureGoalShapeInput, "onJudging" | "ownerRequested"> & { canBeTold?: boolean }): { plan: LiveGoalPlan; drawn: Promise<boolean> } | null {
  if (!getLongRunByGoalId(input.goalId) || shapeLocks.has(input.goalId)) return null;
  const { revision, ownerText } = goalOwnerText(input.goalId, input.objective);
  if (readGoalPlan(input.goalId, revision)) return null;
  const createdAt = new Date(input.nowMs ?? Date.now()).toISOString(), trigger = revision > 1 ? "goal_revised" : "goal_created";
  const plan = saveGoalPlan({ goalId: input.goalId, revision, fallback: true, createdAt, plan: provisionalGoalShape(input.objective, input.canBeTold !== false),
    receipt: { schemaVersion: "agentlas.goal-shape-decision.v1", trigger, ok: null, reason: "drawn_beside_turn" } });
  const drawn = withGoalShapeLock(input.goalId, input.signal, async () => {
    const judgment = await judgeGoalShape({ objective: input.objective, ownerText, createdAt, signal: input.signal, callModel: input.callModel,
      selectionPolicy: input.selectionPolicy, runtimeSelection: input.runtimeSelection, ...(input.locale ? { locale: input.locale } : {}) });
    if (!judgment.ok || !judgment.plan) return false;
    drawnShapes.delete(input.goalId);
    drawnShapes.set(input.goalId, { revision, provisionalSeq: plan.planSeq, plan: judgment.plan, createdAt,
      receipt: { ...judgmentReceipt(judgment, trigger), besideTurn: true, ownerText: ownerText.slice(0, 2000), rawText: judgment.rawText } });
    if (drawnShapes.size > MAX_DRAWN) drawnShapes.delete(drawnShapes.keys().next().value!);
    return true;
  }).catch(() => false);
  return { plan, drawn };
}

/** Makes the drawn plan the Goal's plan. Null: there is none, or the Goal no longer stands on the provisional one untouched. */
export function adoptDrawnGoalShape(goalId: string, revision: number): LiveGoalPlan | null {
  const drawn = drawnShapes.get(goalId);
  if (!drawn) return null;
  drawnShapes.delete(goalId);
  const now = readGoalPlan(goalId, revision);
  if (drawn.revision !== revision || !now?.fallback || now.planSeq !== drawn.provisionalSeq || now.tactics.some((t) => t.status !== "active" || t.failures)) return null;
  return saveGoalPlan({ goalId, revision, plan: drawn.plan, fallback: false, receipt: drawn.receipt, createdAt: drawn.createdAt });
}

/** What the running turn is told when the plan is ready. */
export function drawnGoalPlanMessage(plan: LiveGoalPlan, input: { locale?: "ko" | "en"; typedTools?: boolean } = {}): string {
  return ["Host message, not from the owner: the plan of this goal is ready and replaces the provisional one. Keep what is done and go on without starting over.",
    `Report by its ids from now on; "${PROVISIONAL_TASK_ID}" no longer exists.`,
    buildGoalPlanTurnContext(plan, { ...input, record: false })].join("\n");
}

/** The turn ended without having read the plan and reported on the provisional one: that one is the Goal's plan again, so the report counts. */
export function restoreProvisionalGoalPlan(goalId: string, revision: number, objective: string): LiveGoalPlan {
  return saveGoalPlan({ goalId, revision, fallback: true, plan: provisionalGoalShape(objective), receipt: { schemaVersion: "agentlas.goal-shape-decision.v1", ok: null, reason: "turn_ended_before_plan_was_read" } });
}

// ── 턴 문맥 ──────────────────────────────────────────────────────────────────

/** Open sub-goals held only by the owner's explicit branch pause (goal panel). */
export function ownerPausedOpen(plan: LiveGoalPlan): LiveTactic[] {
  const paused = new Set(plan.strategies.filter((s) => s.ownerPaused && s.status !== "retired").map((s) => s.id));
  return plan.tactics.filter((t) => (t.status === "active" || t.status === "proposed") && (t.ownerPaused || (t.strategy_id !== null && paused.has(t.strategy_id))));
}

export function missionPaces(plan: LiveGoalPlan, nowMs: number): Array<{ krId: string; metric: string; target: number; unit: string; targetText: string; pace: MissionPace }> {
  return (plan.mission?.key_results ?? []).map((kr) => ({ krId: kr.id, metric: kr.metric, target: kr.target, unit: kr.unit, targetText: kr.target_text,
    // 센서 = Agent Strategy 가 검증·저장한 KPI 표본(없으면 빈 배열 → no_sensor, 추측하지 않는다).
    pace: missionPace({ target: kr.target, baseline: kr.baseline, startAt: plan.createdAt, deadlineAt: kr.deadline_at, nowMs,
      samples: krMetricSamples(plan.goalId, kr.id) }) }));
}

function reviewDue(plan: LiveGoalPlan, nowMs: number, reservedDecisionIds?: ReadonlySet<string>): boolean {
  if (plan.shape !== "mission_tree" || !plan.review_every_hours) return false;
  const last = listGoalPlanDecisions(plan.goalId, { revision: plan.revision, planSeq: plan.planSeq, kind: "strategy_review",
    limit: 1 + (reservedDecisionIds?.size ?? 0) }).find((row) => !reservedDecisionIds?.has(row.id));
  const since = Date.parse(last?.createdAt ?? plan.createdAt);
  return nowMs - since >= plan.review_every_hours * 3_600_000;
}

const REPLAN_INSTRUCTION = "Try a clearly different approach, or split it with a replace_tactic plan-op.";

// A future reservation is useful for scheduling, but is not an assignment.
function isReservedRetry(t: LiveTactic, nowMs: number): boolean {
  return t.guidance?.cause === "resource_busy" && pendingRetryAt(t, nowMs) !== null;
}

function independentRetry(t: LiveTactic, nowMs: number): boolean {
  return recurringPassOrder(t) > 0 && t.depends_on?.length === 0 && resourceRetryDue(t, nowMs);
}

// Consider only the next follow-up interval. A timer must be the sole
// obstacle, and the selection at wake still needs to check live readiness.
function upcomingRetry(t: LiveTactic, branch: PlanBranchReadiness | undefined, nowMs: number): number | null {
  const at = pendingRetryAt(t, nowMs);
  return at !== null && at - nowMs <= MIN_RETRY_DELAY_MS && t.guidance?.cause === "resource_busy" &&
    recurringPassOrder(t) > 0 && t.depends_on?.length === 0 &&
    branch?.reasonCodes.length === 1 && branch.reasonCodes[0] === "deferred" ? at : null;
}

function splitRetryWaits(candidates: LiveTactic[], nowMs: number) {
  const current: LiveTactic[] = [];
  const waiting: LiveTactic[] = [];
  for (const t of candidates) {
    if (isReservedRetry(t, nowMs)) waiting.push(t);
    else current.push(t);
  }
  const waitNote = waiting.length
    ? `Reserved retries: ${waiting.map(t => t.id + " at " + t.deferredUntil).join(", ")}. Do not retry early or claim completion. Recheck readiness at the scheduled time.`
    : null;
  return { current, waiting, waitNote };
}

function guidanceLine(tactic: LiveTactic): string | null {
  const g = tactic.guidance;
  if (!g) return null;
  switch (g.move) {
    case "replan": return `This tactic was blocked (${g.cause}). ${REPLAN_INSTRUCTION}`;
    // UNCERTAIN_EFFECT_POLICY stays here on purpose: this is a per-tactic block ("observe" = cause unknown, inspect first), with no
    // earlier invocation to read an effect boundary from, so the Goal-resume condition (previous controller turn settled/quiesced)
    // cannot be applied. The sentence is conditional guidance ("check ... if the result is there, use it"), not a claim about one turn.
    case "observe": return g.cause === "requirement_changed"
      ? "A requirement or dependency changed. Recheck the existing output against the current plan. Do not repeat an external action based on this edit."
      : `This tactic was blocked (${g.cause}). First inspect the current state. ${UNCERTAIN_EFFECT_POLICY}`;
    case "retry_backoff": return `This tactic was blocked (${g.cause}); retry${g.at ? ` after ${g.at}` : ""}; meanwhile work another open tactic.`;
    case "escalate_boundary": return `This tactic waits on the owner for a ${g.boundary ?? "boundary"} decision. Ask once; continue other tactics.`;
    case "switch_tool": return g.path
      ? `This tactic was blocked (${g.cause}); the installed alternative "${g.path}" was chosen. Use "${g.path}" now, not the failed path.`
      : `This tactic was blocked (${g.cause}); use an alternative installed tool with the same capability.`;
    default: return `This tactic was blocked (${g.cause}); the host chose ${g.move}.`;
  }
}

/** The AGI unblocker's choice for a tactic reached later in the same turn (switch_tool). */
function laterHint(tactic: LiveTactic): string {
  const g = tactic.guidance;
  return g?.move === "switch_tool" && g.path ? ` [host: use the installed alternative "${g.path}" for this tactic; the previous path failed]` : "";
}

/** How long a native-harness hand-off holds before the unblocker has to see the capability fail again. */
export const NATIVE_HARNESS_HOLD_MS = 24 * 60 * 60_000;

/**
 * The runtime's own tools (shell, direct API calls with saved keys, local programs) can write: a Goal the owner granted read-only only is never
 * pointed at them (the deleted unblocker's rule, #15). The permission is the one the Goal's newest recorded owner grant names; a Goal
 * with none recorded is treated as read-only.
 */
export function goalAllowsRuntimeOwnTools(goalId: string): boolean {
  const refs = getChatGoalRevision(goalId)?.authorityRefs ?? [];
  for (const ref of [...refs].reverse()) {
    const match = /^invocation:[^:]+:permission:(read|write|full)$/.exec(ref);
    if (match) return match[1] !== "read";
  }
  return false;
}

/**
 * The capabilities handed to the runtime's own tools for this Goal within the hold (newest per capability). Read across plan numbers and
 * revisions: a broken Agentlas tool is the app's fact, not one plan's, so a new plan carries the same line at once and the sweep does not
 * write the same fact again under every plan number (#13).
 */
export function activeNativeHarness(goalId: string, nowMs: number): Array<{ capability: string; defect: string; since: string }> {
  const out = new Map<string, { capability: string; defect: string; since: string }>();
  for (const row of listGoalPlanDecisions(goalId, { kind: "native_harness", limit: 20 })) {
    const capability = typeof row.payload?.capability === "string" ? row.payload.capability : null;
    if (!capability || out.has(capability) || nowMs - Date.parse(row.createdAt) > NATIVE_HARNESS_HOLD_MS) continue;
    out.set(capability, { capability, defect: typeof row.payload?.defect === "string" ? row.payload.defect : "our_defect", since: row.createdAt });
  }
  return [...out.values()];
}

/** The turn-context line for a capability handed to the runtime's own tools. */
export function nativeHarnessLine(entry: { capability: string; defect: string }): string {
  return `Agentlas ${entry.capability} path keeps failing here (${entry.defect}; app defect). `
    + `For steps needing ${entry.capability === "browser" ? "browser, web or app control" : "that tool"}: use runtime-own tools (shell, direct APIs with env keys, local programs, built-in web). `
    + "Write each result as a file in the task folder and name it in the answer. Do not retry the failing Agentlas tool. Owner needed (sign-in, payment, consent): ask once.";
}

/**
 * The part of a rendered plan that only a new plan changes: its reasons, diagnosis, boundaries and strategies, from the plan line up to the current
 * tasks. Null when the plan has no such part worth keeping apart (a list plan is its tasks). It is an exact piece of the text it is taken from.
 */
export function goalPlanStandingPart(rendered: string): string | null {
  const from = rendered.search(/^Plan mission_tree/m), to = rendered.search(/^(?:Current tactics:|Independent work if )/m);
  const part = from >= 0 && to > from ? rendered.slice(from, to).trim() : "";
  return part.length >= 400 ? part : null;
}

/**
 * 계획을 턴 문맥 한 절로(R9: 활성 전술만). 선택한 전술의 발송 영수증과, 트리면 리뷰 영수증을 남긴다.
 */
export function buildGoalPlanTurnContext(plan: LiveGoalPlan, input: {
  nowMs?: number; runId?: string | null; record?: boolean; locale?: "ko" | "en";
  /** Exact receipts already booked for the still-pending first pass, never a run-wide exclusion. */
  reservedDecisionIds?: ReadonlySet<string>;
  onDecisionRecorded?: (id: string) => void;
  /** goal_tactic / goal_plan_op / goal_kpi are attached and the runtime calls MCP tools directly: no marker grammar. */
  typedTools?: boolean;
} = {}): string {
  const nowMs = input.nowMs ?? Date.now();
  const reservedDecisionIds = input.record === false ? input.reservedDecisionIds : undefined;
  const { tactics: candidates, predicted, readiness, pending, recheck: priority } = projectTacticSelection(plan, { nowMs });
  const { current: tactics, waiting: reserved, waitNote } = splitRetryWaits(candidates, nowMs);
  const strategyOf = (id: string | null) => plan.strategies.find((s) => s.id === id) ?? null;
  // Two declared parts (docs/PROMPT-COMPOSITION-POLICY.md, ledger desktop.goal.plan.turn-context): `snapshot` is the plan
  // state (plan line, mission, tactics), changed by plan revisions and checkpoints; `lines` are the notices this pass
  // re-evaluates (native-harness hand-offs, KPI measurement, KPI shift, a due strategy review) and compose last.
  const snapshot: string[] = [];
  const lines: string[] = [];
  // Goal id / revision / planSeq / problem_nature are host state the model never has to echo (markers carry only tactic ids).
  snapshot.push(`Plan ${plan.shape}${plan.fallback ? " (provisional)" : ""}: ${plan.rationale}`);
  if (goalAllowsRuntimeOwnTools(plan.goalId)) for (const entry of activeNativeHarness(plan.goalId, nowMs)) lines.push(nativeHarnessLine(entry));
  // Agent Strategy: 이 패스의 KPI 상태를 먼저 갱신한다(멱등). 읽기 전용 재렌더(record:false)는 쓰지 않는다.
  if (plan.shape === "mission_tree" && input.record !== false) {
    try { evaluateGoalKpis(plan, nowMs); } catch (error) { console.warn("[agent-strategy] evaluation failed:", error instanceof Error ? error.message : error); }
  }
  // Strategies whose hypothesis is already printed on the "Active strategies" line (tactics then cite the id only).
  let activeStrategyIds = new Set<string>();
  const paces = missionPaces(plan, nowMs);
  const krView = plan.shape === "mission_tree" ? krStrategyView(plan.goalId) : new Map();
  if (plan.shape === "mission_tree" && plan.mission) {
    // The mission objective is the Goal objective, stated once in the Goal contract above.
    snapshot.push(`Diagnosis: ${plan.mission.diagnosis}`);
    for (const { krId, metric, target, unit, targetText, pace } of paces) {
      const view = krView.get(krId);
      snapshot.push(`- KR ${metric}: ${target}${unit ? ` ${unit}` : ""}${String(targetText).trim() === String(target) ? "" : ` (owner: "${targetText}")`}`
        + (view?.current != null ? ` · current ${view.current}` : "")
        + (pace.daysLeft !== null ? ` · ${pace.daysLeft} days left` : "")
        + (pace.requiredPerDay !== null ? ` · required ≈ ${pace.requiredPerDay}/day`
          : pace.requiredPerDayUpperBound !== null ? ` · required ≤ ${pace.requiredPerDayUpperBound}/day (baseline unknown — measure it first)` : "")
        + ` · sensor: ${pace.status === "no_sensor" ? (view?.current != null ? "one sample so far" : "none yet") : pace.status}`
        + (view?.state && view.state !== "no_data" ? ` · KPI state: ${view.state}` : ""));
    }
    if (plan.mission.boundaries.length) snapshot.push(`Boundaries: ${plan.mission.boundaries.map((b) => b.text).join("; ")}`);
    const active = plan.strategies.filter((s) => s.status === "active").map((s) => `${s.id}: ${s.hypothesis}`);
    if (active.length) snapshot.push(`Active strategies: ${active.join(" | ")}`);
    activeStrategyIds = new Set(plan.strategies.filter((s) => s.status === "active").map((s) => s.id));
    const cadence = plan.strategies.filter((s) => s.status === "active" && s.actions_per_day !== null)
      .map((s) => `${s.id}: ${s.actions_per_day}/day`);
    if (cadence.length) snapshot.push(`Cadence (advisory; assignments are not done work, check results before repeating an external action): ${cadence.join(" | ")}`);
  }
  const recheck = evidenceRecheckNote(plan, readiness.branches, pending);
  if (recheck) snapshot.push(recheck);
  if (waitNote && !tactics.length) snapshot.push(waitNote);
  else for (const t of reserved) snapshot.push(`${t.id}: ${guidanceLine(t)}`);
  if (tactics.length) {
    const covered = !priority && goalMissionCovered(plan, pending);
    if (covered) snapshot.push(COVERED_NOTE);
    snapshot.push(priority ? "Independent work if the stored result cannot be verified:" : "Current tactics:");
    for (const tactic of tactics) {
      const strategy = strategyOf(tactic.strategy_id);
      snapshot.push(`- ${tactic.id}${strategy ? (activeStrategyIds.has(strategy.id) ? ` [${strategy.id}; KPI: ${strategy.kpi || "—"}]` : ` [strategy ${strategy.id}: ${strategy.hypothesis}; KPI: ${strategy.kpi || "—"}]`) : ""}: ${tactic.description}`);
      snapshot.push(`  Done when: ${tactic.done_when}${tactic.kind === "recurring" ? ` (recurring; runs so far ${tactic.runs})` : ""}`);
      const branch = readiness.branches.find(branch => branch.nodeId === tactic.id)!;
      // Only a narrowing carries information: an unrestricted branch (incl. "legacy_unknown" prerequisites) is the default.
      const held = (["observe", "prepare", "local_write", "external_effect"] as const).filter((kind) => !branch.workClasses.includes(kind));
      if (held.length) snapshot.push(`  Held: ${held.join(", ")} — ${branch.reasonCodes.filter((code) => code !== "prerequisites_legacy_unknown").join(", ") || branch.prerequisiteState}.`);
      const unchecked = startsWithPrerequisiteCheck(tactic, branch) ? (tactic.prerequisites ?? []).filter((item) => item.state !== "unmet").map((item) => item.id) : [];
      if (unchecked.length) snapshot.push(`  First check: ${unchecked.join(", ")}. There: go on within the Goal's permissions. Not there: report blocked with what is missing, and do the part that needs none of it.`);
      if (tactic.depends_on?.length && branch.reasonCodes.some(code => code === "dependency_unmet" || code === "dependency_unknown")) {
        const waiting = tactic.depends_on.filter(id => !plan.tactics.some(node =>
          node.id === id && (node.status === "done" && node.evidence?.trim() || releasesAfterPass(plan, node))));
        if (waiting.length) snapshot.push(`  Awaiting completion evidence from: ${waiting.join(", ")}.`);
      }
      // Do not tell the model to work elsewhere once this retry is selectable.
      const guidance = tactic.guidance?.move === "retry_backoff" && canPredictTactic(tactic, branch, nowMs) ? null : guidanceLine(tactic);
      if (guidance) snapshot.push(`  Guidance: ${guidance}`);
    }
    if (!priority && predicted && independentRetry(predicted, nowMs) && !hasMissingEvidence(plan)) {
      // A strategy normally shows only its first task. Name a few eligible
      // alternatives without issuing another assignment or booking a pass.
      const peers: string[] = [], upcoming: string[] = [];
      for (const t of plan.tactics) {
        if (t.id === predicted.id || t.guidance?.cause !== "resource_busy") continue;
        const branch = readiness.branches.find(b => b.nodeId === t.id);
        const label = t.id + " (" + t.description.slice(0, 60) + ")";
        if (independentRetry(t, nowMs) && canPredictTactic(t, branch, nowMs)) peers.push(label);
        else if (upcoming.length < 3) {
          const at = upcomingRetry(t, branch, nowMs);
          if (at !== null) upcoming.push(label + " after " + Math.ceil((at - nowMs) / 1000) + "s");
        }
        if (peers.length === 3) break;
      }
      peers.push(...upcoming.slice(0, 3 - peers.length));
      if (peers.length) snapshot.push("If still resource_busy, suggest a check in next_tactic_id only with observed availability. Respect timers and recheck before acting. Options: " +
        peers.join(", "));
    }
    // 목록은 순서가 이미 정해진 계획이다 — 남은 전술의 id 를 보여 줘야 같은 턴에 이어서 끝낸 전술도 표식할 수 있다.
    // (실측 2026-09-24 E2E: 한 패스에 t1~t3 을 다 했는데 t1 만 알아서 t1 만 표식했다.) 트리는 활성 전술만(R9).
    if (plan.shape === "tactic_list") {
      const current = new Set(tactics.map((t) => t.id));
      const pausedStrategies = new Set(plan.strategies.filter((strategy) => strategy.ownerPaused).map((strategy) => strategy.id));
      const later = [...plan.tactics].filter((t) => (t.status === "active" || t.status === "proposed") && !current.has(t.id)
        && readiness.branches.find(branch => branch.nodeId === t.id)?.workClasses.includes("external_effect")).sort((a, b) => a.ord - b.ord);
      // A tool path the AGI unblocker chose applies whenever the tactic is reached in this turn, not only when current.
      if (later.length) snapshot.push(`Then, in order: ${later.map((t) => `${t.id}: ${t.description} (done when: ${t.done_when})${laterHint(t)}`).join(" | ")}`);
    }
  } else if (ownerPausedOpen(plan).length) {
    const paused = ownerPausedOpen(plan).map(t => t.id).join(", ");
    if (pausedDependents(plan).size) snapshot.push(`Awaiting completion evidence from: ${paused}.`);
    snapshot.push(`Sub-goals (${paused}) owner-paused: skip them and their dependents, goal not complete; report briefly, end turn.`);
  } else if (!recheck && !waitNote) {
    const open = plan.tactics.some(t => t.status === "active" || t.status === "proposed");
    snapshot.push(open ? "Open tactics remain, none eligible now: not complete; inspect strategy state first."
      : "All tactics done or retired: verify acceptance criteria; work remains: add_tactic plan-op.");
  }
  const review = reviewDue(plan, nowMs, reservedDecisionIds);
  const strategyLocale = input.locale ?? (currentUiLocale() === "ko" ? "ko" : "en");
  const kpiBlock = buildKpiShiftContext(plan, nowMs, strategyLocale);
  lines.push(...kpiMeasurementLines(plan, nowMs, input.typedTools === true));
  if (kpiBlock) lines.push(kpiBlock);
  if (review && !kpiBlock) {
    lines.push("Strategy review due: compare each active strategy with KR pace; retire if timebox elapsed (evidence) or add one citing a KR; no sensor data is not a reason to retire.");
  }
  const reportInstructions: string[] = [];
  // The typed tools carry the shapes in their schemas; only what a schema cannot say stays.
  if (input.typedTools) {
    reportInstructions.push("tactic done/blocked: goal_tactic (evidence proves done_when); the whole goal done and only one tactic open: goal_complete alone reports both; plan change: goal_plan_op; pending_host is queued, verify turn-end application");
  } else {
    // Exact tool schemas also teach the fallback markers when direct typed delivery is unavailable.
    reportInstructions.push("text fallback: each report line starts with its marker, then JSON (never bare JSON): <<agentlas-tactic>> {\"id\":\"<exact observed tactic id>\",\"status\":\"done\",\"evidence\":\"<proof of done_when>\"}; plan change: <<agentlas-plan-op>> <JSON op>; delivered goal_tactic/goal_plan_op schemas govern; host revalidates before apply");
    reportInstructions.push("Goal marker schemas (data): " + JSON.stringify(AGENTLAS_TURN_TOOLS
      .filter(tool => tool.name === "goal_tactic" || tool.name === "goal_plan_op")
      .map(tool => ({ name: tool.name, inputSchema: tool.inputSchema }))));
  }
  reportInstructions.push("limits: mission boundaries + Goal permissions only");
  // Host bookkeeping is not a reply topic: the owner reads outcomes and file paths, never ids, tool names, labels or the host's own re-check.
  reportInstructions.push("owner reply: plain outcomes and where they are; never tactic ids (t1), tool or marker names, Goal/criteria/verify labels, or that the host re-checks");
  if (input.record !== false) {
    if (priority || tactics.length) {
      const assigned = priority ? [priority] : tactics;
      const receipt = recordGoalPlanDecision({ goalId: plan.goalId, revision: plan.revision, planSeq: plan.planSeq, kind: "tactic_dispatch", createdAt: new Date(nowMs).toISOString(),
        payload: { mutationIdentity: plan.mutationIdentity ?? null, readinessDigest: readiness.materialDigest, runId: input.runId ?? null, tacticIds: assigned.map((t) => t.id),
          ...(priority && { observationOnly: true }),
          strategyIds: [...new Set(assigned.map((t) => t.strategy_id).filter((id): id is string => Boolean(id)))] } });
      input.onDecisionRecorded?.(receipt.id);
    }
    if (review) {
      const receipt = recordGoalPlanDecision({ goalId: plan.goalId, revision: plan.revision, planSeq: plan.planSeq, kind: "strategy_review", createdAt: new Date(nowMs).toISOString(),
        payload: { runId: input.runId ?? null, ...(goalKpiSampleCount(plan.goalId) > 0 && agentStrategyMode() !== "off"
          ? { sensor: "agent_observed", sensorState: "observed", kpiStates: [...krView.entries()].map(([kr, v]) => ({ kr, current: v.current, state: v.state })) }
          : { sensor: "none", sensorState: "infra_no_sensor" }),
          paces: paces.map(({ krId, pace }) => ({ krId, ...pace })),
          activeStrategies: plan.strategies.filter((s) => s.status === "active").map((s) => s.id) } });
      input.onDecisionRecorded?.(receipt.id);
    }
  }
  // The collector keeps this whole block as one exact stable block (client.ts keepLastTurnContext("goal.plan")); runners
  // match it as one substring (continuity.ts dedupeStableTurnContext, agent-context.ts omitAcknowledgedBlocks). The order
  // of the parts inside it therefore does not decide when it is resent; a change in any part resends the whole block.
  return purposePrompt([
    { id: "purpose.goal.plan.heading", revision: 1, stability: "fixed-policy", changeTriggers: ["release"], text: "## Goal plan (agentlas.goal-shape.v1)" },
    { id: "purpose.goal.plan.report-contract", revision: 5, stability: "configuration", changeTriggers: ["release", "tool-grant", "runtime"], text: reportInstructions.join("\n") },
    { id: "purpose.goal.plan.locale", revision: 1, stability: "configuration", changeTriggers: ["locale"], text: `locale: plan-op text = ${strategyLocale === "ko" ? "Korean" : "English"}` },
    { id: "purpose.goal.plan.snapshot", revision: 3, stability: "task-context", changeTriggers: ["plan-revision", "goal-revision", "checkpoint"], text: snapshot.join("\n") },
    { id: "purpose.goal.plan.live", revision: 1, stability: "turn-context", changeTriggers: ["checkpoint", "retrieval", "tool-grant"], text: lines.join("\n") },
  ]);
}

/**
 * A finite plan with nothing left for another pass: at least one tactic done, none active or proposed, none held by the
 * owner. The tactic reports are the model's own typed `goal_tactic` calls that the host already applied at a pass boundary
 * (applyGoalPlanMarkers), so this reads plan state, never words. It does not say the Goal is achieved — only the terminal
 * verification can — it says the model has no further step to take, which is when a pass that does nothing is not
 * "stuck" but "done and unclaimed". A mission tree (recurring work, KPIs) is never "finished". A provisional fallback plan
 * (the shape judgment was unavailable; fallbackGoalShape) is one tactic standing for the whole Goal and is finished exactly
 * when the model has reported that tactic done, like any single-tactic plan: excluding it left every Goal whose shape
 * judgment cannot run (antigravity, ACP, kimi, grok and cursor are not release-verified for no-tools judgments, so with
 * no other capable pool member or with its quota spent they always fall back) on the slow two-idle-pass stop, and the
 * Finance 1008 run f3-01 (HEAD 567b5e266, antigravity Claude, shape judgment refused by Claude quota) repeated its answer
 * through two idle passes after reporting its one tactic done.
 */
export function goalPlanFinished(goalId: string): boolean {
  return goalPlanIsFinished(readGoalPlan(goalId));
}

/** goalPlanFinished on a plan already read. */
export function goalPlanIsFinished(plan: LiveGoalPlan | null, pending?: ReadonlyMap<string, LiveTactic | undefined>): boolean {
  if (!plan || plan.shape === "mission_tree" || !plan.tactics.length) return false;
  if (ownerPausedOpen(plan).length) return false;
  // Match the turn facts: an empty receipt is still an open obligation.
  const required = plan.tactics.filter(t => t.status !== "retired");
  if (!required.length || !required.every(t => t.status === "done" && t.evidence?.trim())) return false;
  if (!required.some(t => t.depends_on?.length)) return true;
  const inputs = pending ?? projectTacticSelection(plan, { nowMs: Date.now() }).pending;
  return !required.some(t => inputs.has(t.id));
}

/**
 * A mission tree whose every step has run and left evidence (shared/goal-shape missionCovered): the next thing is the final check, not another
 * repeat. A mandate the owner keeps open ("ongoing") goes on repeating, and so does one with a rhythm of its own ("every hour, ten times").
 */
export function goalMissionCovered(plan: LiveGoalPlan, pending?: ReadonlyMap<string, LiveTactic | undefined>): boolean {
  if (plan.shape !== "mission_tree") return false;
  const revision = getChatGoalRevision(plan.goalId);
  return revision?.lifecycle !== "ongoing" && !revision?.cadence
    && missionCovered(plan, pending ?? projectTacticSelection(plan, { nowMs: Date.now() }).pending);
}

const COVERED_NOTE = "Goal plan: every step has run and left evidence. Check each acceptance criterion against current evidence. All met: claim completion. "
  + "Not met: do only the step that closes the gap you found; do not repeat a finished step (a release above all) for its own sake.";

function evidenceRechecks(plan: LiveGoalPlan, branches: PlanBranchReadiness[]): LiveTactic[] {
  const byId = new Map(branches.map(branch => [branch.nodeId, branch]));
  return plan.tactics.filter(t => canRestoreEvidence(t, byId.get(t.id)));
}

function hasMissingEvidence(plan: LiveGoalPlan): boolean {
  return plan.tactics.some(t => t.status === "done" && !t.evidence?.trim());
}

function evidenceRecheckNote(plan: LiveGoalPlan, branches: PlanBranchReadiness[], pending: ReadonlyMap<string, LiveTactic | undefined>): string | null {
  if (!hasMissingEvidence(plan)) {
    const unresolved = plan.tactics.filter(t => t.status === "done" && pending.has(t.id));
    return unresolved.length
      ? `Saved results with unverified inputs (${unresolved.map(t => t.id).join(", ")}). Check the dependencies without repeating the work. Do not claim completion.`
      : null;
  }
  const targets = evidenceRechecks(plan, branches);
  if (!targets.length) return "Completion evidence is missing. Respect holds and unmet prerequisites. Do not claim completion.";
  return recheckInstructions(targets);
}

function recheckInstructions(targets: LiveTactic[]): string {
  return targets.map(t => `Completion evidence missing for ${t.id} (${t.description}). Check the original result against: ${t.done_when}.`).join("\n")
    + "\nDo not repeat the action. Report each confirmed result separately with fresh evidence. Leave anything unconfirmed unresolved.";
}

/** 같은 턴 안의 다음 패스에 붙일 짧은 안내(방금 완료된 전술 뒤의 다음 전술). */
export function goalPlanContinuationNote(goalId: string, nowMs = Date.now(), typedTools = false): string | null {
  const plan = readGoalPlan(goalId);
  if (!plan) return null;
  const { tactics: candidates, readiness, pending, recheck: priority } = projectTacticSelection(plan, { nowMs });
  const { current: next, waitNote } = splitRetryWaits(candidates, nowMs);
  // With no executable alternative, preserve the full list of eligible
  // observations so a single pass can check independent results together.
  if (priority && next.length) return recheckInstructions([priority]);
  if (goalMissionCovered(plan, pending)) return COVERED_NOTE;
  if (!next.length) {
    const recheck = evidenceRecheckNote(plan, readiness.branches, pending);
    if (recheck) return recheck;
    if (waitNote) return waitNote;
    if (ownerPausedOpen(plan).length) return "Goal plan: remaining sub-goals paused by the owner; do not work them or claim completion.";
  }
  if (!next.length && plan.tactics.some((tactic) => tactic.status === "active" || tactic.status === "proposed")) {
    return "Goal plan: open tactics remain, none eligible under the strategy state; no completion claim; inspect the strategy state first.";
  }
  if (!next.length) return "Goal plan: every tactic done or retired; verify the acceptance criteria before claiming completion.";
  const first = next[0]!;
  const replan = plan.shape === "mission_tree" && first.guidance?.move === "replan"
    && canPredictTactic(first, readiness.branches.find(b => b.nodeId === first.id), nowMs);
  return nextTacticNote(replan ? [first] : next, typedTools, replan);
}

/**
 * A prediction is a choice among existing tasks. Use the same ranked candidates
 * as the dispatch context, including its readiness fallback when no hint was
 * emitted. A suggested ID, free text or an inspect-only branch is not a grant.
 */
export function predictedGoalPlanPrompt(plan: LiveGoalPlan, nowMs: number, typedTools: boolean): string | null {
  if (!plan.mutationIdentity || (plan.shape !== "mission_tree" && !hasMissingEvidence(plan))) return null;
  const { predicted: next, recheck, pending } = projectTacticSelection(plan, { nowMs });
  if (recheck) return recheckInstructions([recheck]);
  if (goalMissionCovered(plan, pending)) return COVERED_NOTE;
  return next ? nextTacticNote([next], typedTools, next.guidance?.move === "replan") : null;
}

/** The executable prediction only. Observing a saved result does not reopen it. */
export function predictedGoalPlanTactic(plan: LiveGoalPlan, nowMs: number): LiveTactic | null {
  if (plan.shape !== "mission_tree" || !plan.mutationIdentity) return null;
  return projectTacticSelection(plan, { nowMs }).predicted;
}

/** How many times a tactic was reported blocked under this plan (its persistence attempts, tactic_status receipts with a move). */
export function goalTacticAttempts(plan: LiveGoalPlan, tacticId: string): number {
  return tacticHistory(plan, tacticId).length;
}

function nextTacticNote(next: LiveTactic[], typedTools: boolean, replan: boolean): string {
  const steps = next.map(t => `${t.id}: ${t.description} (done when: ${t.done_when})`);
  return `Goal plan — next tactic: ${steps.join(" | ")}. ${replan ? REPLAN_INSTRUCTION + " " : ""}${typedTools ? "Report it with goal_tactic" : "Emit the tactic marker"} when it is done.`;
}

// ── 표식 적용 ────────────────────────────────────────────────────────────────

function causeOfMarker(marker: TacticMarker): FailureCause {
  if (marker.cause === "boundary") {
    return isPersistenceBoundaryKind(marker.boundary) ? { kind: "boundary", boundary: marker.boundary } : { kind: "unknown" };
  }
  return { kind: marker.cause };
}

function tacticHistory(plan: LiveGoalPlan, tacticId: string, scope: "plan" | "pass" = "plan"): PersistenceAttempt[] {
  const rows = listGoalPlanDecisions(plan.goalId, { revision: plan.revision, planSeq: plan.planSeq, kind: "tactic_status", limit: 200 });
  const attempts: PersistenceAttempt[] = [];
  // Newest first, including writes at the same timestamp. Only an evidenced
  // pass of this task ends its recovery sequence. Keep plan-wide counts intact.
  for (const { payload } of rows) {
    if (payload.tacticId !== tacticId) continue;
    if (scope === "pass" && payload.status === "ran" && typeof payload.evidence === "string" && payload.evidence.trim()) break;
    if (typeof payload.move !== "string") continue;
    attempts.push({ cause: payload.cause as PersistenceAttempt["cause"], move: payload.move as PersistenceAttempt["move"],
      boundary: (payload.moveBoundary ?? null) as PersistenceAttempt["boundary"] });
  }
  return attempts.reverse();
}

export interface GoalPlanMarkerOutcome {
  text: string;
  applied: Array<{ kind: "tactic" | "plan_op"; id: string; result: string }>;
}

/**
 * The plan's own spelling of a node id a report names: exact, else the one node whose id differs only in case ("T1" for "t1").
 * Two nodes that differ only in case cannot be told apart, so that stays unresolved.
 */
function planNodeId(plan: LiveGoalPlan, id: string | null, kind: "tactic" | "strategy"): string | null {
  if (!id) return id;
  const ids = (kind === "tactic" ? plan.tactics : plan.strategies).map((node) => node.id);
  if (ids.includes(id)) return id;
  const same = ids.filter((candidate) => candidate.toLowerCase() === id.toLowerCase());
  return same.length === 1 ? same[0]! : id;
}

function withPlanNodeIds(plan: LiveGoalPlan, item: GoalPlanMarker): GoalPlanMarker {
  if (item.kind === "tactic") return { kind: "tactic", value: {
    ...item.value, id: planNodeId(plan, item.value.id, "tactic")!,
    ...(item.value.nextTacticId && { nextTacticId: planNodeId(plan, item.value.nextTacticId, "tactic")! }),
  } };
  const op = item.value;
  if (op.op === "replace_tactic") return { kind: "plan_op", value: { ...op, id: planNodeId(plan, op.id, "tactic")! } };
  if (op.op === "retire_strategy") return { kind: "plan_op", value: { ...op, id: planNodeId(plan, op.id, "strategy")! } };
  if (op.op === "add_tactic") return { kind: "plan_op", value: { ...op, strategy_id: planNodeId(plan, op.strategy_id, "strategy") } };
  return item;
}

function applyTacticMarker(plan: LiveGoalPlan, marker: TacticMarker, runId: string | null, nowMs: number,
  asks: Array<{ tacticId: string; boundary: PersistenceBoundaryKind }>, recheckBranch: PlanBranchReadiness | undefined): string {
  const tactic = plan.tactics.find((t) => t.id === marker.id);
  if (!tactic) return "tactic_not_found";
  const at = new Date(nowMs).toISOString();
  if (tactic.status === "done" && marker.status === "done" && canRestoreEvidence(tactic, recheckBranch)) {
    const evidence = marker.evidence.trim().slice(0, 600);
    if (!evidence) return "evidence_required";
    // Preserve execution counts, including owner-completed recurring work.
    updateGoalPlanNode(plan, tactic.id, { payload: { evidence } });
    recordGoalPlanDecision({ goalId: plan.goalId, revision: plan.revision, planSeq: plan.planSeq, kind: "tactic_status", createdAt: at,
      payload: { tacticId: tactic.id, status: "done", evidence, evidenceRestored: true, runId } });
    return "done";
  }
  if (tactic.status === "done" || tactic.status === "retired") return "tactic_not_open";
  if (marker.status === "done") {
    if (!marker.evidence) return "evidence_required";
    const recurringInTree = tactic.kind === "recurring" && plan.shape === "mission_tree";
    // Keep this receipt through ordinary polls and subsequent busy reports.
    // Only a confirmed result can clear an outstanding resource reservation.
    const resolvedRetryAtMs = recurringInTree && tactic.deferredUntil &&
      (isReservedRetry(tactic, nowMs) || resourceRetryDue(tactic, nowMs)) ? Date.parse(tactic.deferredUntil) : null;
    updateGoalPlanNode(plan, tactic.id, { status: recurringInTree ? "active" : "done",
      payload: { runs: tactic.runs + 1, evidence: marker.evidence.slice(0, 600), guidance: null, deferredUntil: null,
        ...(resolvedRetryAtMs !== null && { resolvedRetryAtMs }),
        // Reports in one transaction may share a timestamp. Each sees the preceding write.
        ...(recurringInTree && { lastPassOrder: 1 + Math.max(0, ...plan.tactics.map(recurringPassOrder)) }) } });
    recordGoalPlanDecision({ goalId: plan.goalId, revision: plan.revision, planSeq: plan.planSeq, kind: "tactic_status", createdAt: at,
      payload: { tacticId: tactic.id, status: recurringInTree ? "ran" : "done", evidence: marker.evidence.slice(0, 600), runId } });
    return recurringInTree ? "recurring_ran" : "done";
  }
  // A repeated busy notice during a reserved wait is not another attempt.
  // Accept new evidence above, and count fresh contention from the due time.
  if (marker.cause === "resource_busy" && isReservedRetry(tactic, nowMs)) return "duplicate";
  const cause = causeOfMarker(marker);
  // 계획 층은 런타임·도구를 바꾸지 않는다(그건 목표 원장과 도구 선택의 몫, "재시도하는 층은 하나").
  const history = tacticHistory(plan, tactic.id, tactic.kind === "recurring" && plan.shape === "mission_tree" ? "pass" : "plan");
  const decision = decidePersistenceMove({ cause, history,
    goal: { status: "active", switchableRuntimes: 0, switchableTools: 0 }, nowMs });
  const move = decision.move;
  // Another failure cannot confirm an external effect or resolve an owner decision.
  // Even a repeated boundary can yield a timer. Keep the original task and its
  // dependencies until evidence arrives above or a new owner decision is needed.
  if (move.kind !== "escalate_boundary" && (tactic.guidance?.move === "escalate_boundary" ||
      tactic.guidance?.cause === "effect_uncertain")) return "rejected:tactic_held";
  // The tactic waits on the owner for a boundary: the card goes out once the plan change is committed (see applyGoalPlanMarkers).
  if (move.kind === "escalate_boundary") asks.push({ tacticId: tactic.id, boundary: move.boundary });
  const failures = tactic.failures + 1;
  updateGoalPlanNode(plan, tactic.id, { payload: { failures,
    guidance: { move: move.kind, cause: cause.kind === "boundary" ? `boundary:${cause.boundary}` : cause.kind,
      // Use the current pass's busy history, not the lifetime failure count.
      ...(plan.shape === "mission_tree" && tactic.kind === "recurring" && cause.kind === "resource_busy"
        && move.kind === "retry_backoff" && decision.sameMoveCount > 1 && { repeatedBusy: true }),
      at: move.kind === "retry_backoff" ? move.at : null, boundary: move.kind === "escalate_boundary" ? move.boundary : null },
    deferredUntil: move.kind === "retry_backoff" ? move.at : null } });
  recordGoalPlanDecision({ goalId: plan.goalId, revision: plan.revision, planSeq: plan.planSeq, kind: "tactic_status", createdAt: at,
    payload: { tacticId: tactic.id, status: "blocked", cause: cause.kind, causeBoundary: cause.kind === "boundary" ? cause.boundary : null,
      move: move.kind, moveBoundary: move.kind === "escalate_boundary" ? move.boundary : null, moveAt: move.kind === "retry_backoff" ? move.at : null,
      reasonCode: decision.reasonCode, evidence: marker.evidence.slice(0, 600), runId } });
  // One request per plan: the receipt is a fact ("this plan asked to be reshaped"), not a per-failure counter. Writing it on
  // every blocked report put 1,923 identical rows under one planSeq of one Goal (a real installation); `failures` is on the node.
  if (plan.shape === "single_tactic" && failures >= SINGLE_TACTIC_PROMOTION_FAILURES
    && !listGoalPlanDecisions(plan.goalId, { revision: plan.revision, planSeq: plan.planSeq, kind: "reshape_requested", limit: 50 })
      .some((row) => row.payload.reason === "single_tactic_failed_twice")) {
    recordGoalPlanDecision({ goalId: plan.goalId, revision: plan.revision, planSeq: plan.planSeq, kind: "reshape_requested", createdAt: at,
      payload: { reason: "single_tactic_failed_twice", tacticId: tactic.id, failures } });
  }
  return `blocked:${move.kind}`;
}

function nextId(plan: LiveGoalPlan, prefix: "t" | "s", taken: Set<string>): string {
  let n = (prefix === "t" ? plan.tactics.length : plan.strategies.length) + 1;
  while (taken.has(`${prefix}${n}`)) n += 1;
  const id = `${prefix}${n}`;
  taken.add(id);
  return id;
}

// Resolve unique spelling variants. Keep missing or ambiguous edges for
// checkPlanOp to reject atomically instead of silently weakening the plan.
function mapDraftDependencies(op: PlanOp, resolveId: (id: string) => string | string[]): PlanOp {
  const resolve = <T extends { depends_on?: string[] }>(draft: T): T => {
    if (!draft.depends_on?.length) return draft;
    const ids = draft.depends_on.flatMap(resolveId);
    return { ...draft, depends_on: [...new Set(ids)] };
  };
  if (op.op === "add_tactic") return resolve(op);
  if (op.op === "add_strategy") return { ...op, tactics: op.tactics.map(resolve) };
  if (op.op === "replace_tactic") return { ...op, with: op.with.map(resolve) };
  return op;
}

function resolveMarker(plan: LiveGoalPlan, item: GoalPlanMarker, dispatchPlan = plan): GoalPlanMarker {
  // An earlier edit can create an exact id (t4) that shadows an alias for
  // an existing node (T4). Bind edit targets to the dispatched spelling
  // first. Apply the same rule to the suggested next step only, never
  // to the completion itself, which must pass the live unseen-node guard.
  let bound = item;
  if (dispatchPlan !== plan) {
    if (item.kind === "plan_op") bound = withPlanNodeIds(dispatchPlan, item);
    else if (item.value.nextTacticId) {
      const nextTacticId = planNodeId(dispatchPlan, item.value.nextTacticId, "tactic")!;
      bound = { ...item, value: { ...item.value, nextTacticId } };
    }
  }
  const named = withPlanNodeIds(plan, bound);
  return named.kind === "plan_op" ? { ...named, value: mapDraftDependencies(named.value, dep => planNodeId(dispatchPlan, dep, "tactic")!) } : named;
}

// Dependencies are a set, but the order of a split or of a new strategy's tasks matters.
// Sort only for the receipt so the plan keeps its authored order and absent edges stay absent.
function markerKey(item: GoalPlanMarker): string {
  // Only the task and evidence identify a completion. Optional blocker fields
  // must not count another pass or clear a subsequent hold on redelivery.
  if (item.kind === "tactic" && item.value.status === "done") {
    const { id, status, evidence } = item.value;
    return JSON.stringify({ kind: "tactic", value: { id, status, evidence, cause: "unknown", boundary: null } });
  }
  return JSON.stringify(item, (field, value: unknown) => {
    if (field === "nextTacticId") return undefined;
    if (field === "depends_on" && Array.isArray(value)) return [...new Set(value)].sort();
    return value;
  });
}

// Older completion receipts could retain blocker details. Keep the common
// encoding unchanged and only decode exceptional receipts, without rewriting history.
function storedMarkerKey(key: string): string {
  if (typeof key !== "string" || !key.startsWith('{"kind":"tactic",') ||
      key.endsWith(',"cause":"unknown","boundary":null}}') || !key.includes('"status":"done"')) return key;
  try {
    const item = JSON.parse(key) as GoalPlanMarker;
    if (item.kind === "tactic" && item.value?.status === "done" &&
        typeof item.value.id === "string" && typeof item.value.evidence === "string") return markerKey(item);
  } catch { /* An unreadable receipt can only match its original bytes. */ }
  return key;
}

// A generated id can take the exact spelling of a previously resolved alias.
// Remember the original request as well as its resolved key, without storing a
// second copy of the drafts or evidence. Scope both keys to the same invocation.
function spellingKey(request: string): string {
  return "spelling:" + createHash("sha256").update(request).digest("hex");
}

// Keep exact replay protection for receipts written before normalization.
function matchesLegacyMarker(seen: ReadonlySet<string>, item: GoalPlanMarker, named: GoalPlanMarker): boolean {
  if (!seen.size) return false;
  if (item.kind === "plan_op") return seen.has(JSON.stringify(item));
  return named.kind === "tactic" && item.value.id !== named.value.id && seen.has(markerKey(item));
}

function linkSplit(links: Map<string, string[]>, target: string, ids: string[]): void {
  for (const [parent, parts] of links) {
    if (parts.includes(target)) links.set(parent, parts.flatMap(id => id === target ? ids : id));
  }
  links.set(target, ids);
}

// Intermediate and final reports commit separately. Follow only the unbroken
// chain of this invocation's plan mutations, even across refreshed projections.
// The receipt stores new links only. A truncated list must never waive a part.
function invocationSplits(receipts: ReturnType<typeof goalPlanInvocationReceipts>, plan: LiveGoalPlan,
  ownerEpoch: string, additions: string[], dispatch: { id: string; parents: Set<string> }): Map<string, string[]> {
  const links = new Map<string, string[]>();
  const batches: Array<[string, string[]][]> = [];
  let identity = plan.mutationIdentity;
  for (let i = receipts.length - 1; i >= 0 && identity; i--) {
    const { kind, payload } = receipts[i];
    if (payload.mutationIdentity !== identity) break;
    if (kind === "marker_context") {
      if (payload.ownerControlEpoch !== ownerEpoch) break;
      continue;
    }
    if (payload.splits !== undefined) {
      const splits = payload.splits;
      if (!Array.isArray(splits) || typeof payload.contextId !== "string" ||
          payload.splitDigest !== nodeMeaningDigest([payload.contextId, ownerEpoch, identity, JSON.stringify(splits)]) ||
          !splits.every(pair => Array.isArray(pair) && pair.length === 2 && typeof pair[0] === "string" &&
            Array.isArray(pair[1]) && pair[1].length && pair[1].every(id => typeof id === "string"))) break;
      // Draft dependencies span refreshed projections. A next-step hint can
      // refer back only to a split made under this exact dispatch.
      if (payload.contextId === dispatch.id) for (const [parent] of splits) dispatch.parents.add(parent);
      batches.push(splits);
    }
    if (payload.appliedToMovedPlan || typeof payload.sourceIdentity !== "string") break;
    // Only successful additions are candidates. Rejected drafts can have
    // replay keys too, including guesses at ids that did not yet exist.
    if (Array.isArray(payload.addedIndexes) && Array.isArray(payload.markerKeys)) {
      for (const index of payload.addedIndexes) {
        if (Number.isSafeInteger(index) && typeof payload.markerKeys[index] === "string") {
          additions.push(payload.markerKeys[index]);
        }
      }
    }
    identity = payload.sourceIdentity;
  }
  for (const batch of batches.reverse()) {
    for (const [parent, parts] of batch) linkSplit(links, parent, parts);
  }
  return links;
}

// Compare both drafts against today's leaves. An already accepted addition
// may predate the first split or any further subdivision of its parts.
function repeatsSplitAddition(item: GoalPlanMarker, additions: string[], links: Map<string, string[]>): boolean {
  if (!links.size || !additions.length || item.kind !== "plan_op" ||
      (item.value.op !== "add_tactic" && item.value.op !== "add_strategy")) return false;
  const expanded = (op: PlanOp) => markerKey({ kind: "plan_op",
    value: mapDraftDependencies(op, id => links.get(id) ?? id) });
  const key = expanded(item.value);
  for (const stored of additions) {
    try {
      const prior: GoalPlanMarker = JSON.parse(stored);
      if (prior.kind === "plan_op" && prior.value.op === item.value.op && expanded(prior.value) === key) return true;
    } catch { /* An unreadable key cannot establish equivalence. */ }
  }
  return false;
}

function applyPlanOp(plan: LiveGoalPlan, requested: PlanOp, runId: string | null, nowMs: number,
  replacements: Map<string, string[]>): string {
  // A later draft in this invocation has the same obligations as an existing dependent.
  // Expand only its edges, after replay detection and before validating the entire edit.
  const op = replacements.size ? mapDraftDependencies(requested, id => replacements.get(id) ?? id) : requested;
  const checked = checkPlanOp(plan, op, nowMs);
  const at = new Date(nowMs).toISOString();
  const receipt = (result: string, extra: Record<string, unknown> = {}) => recordGoalPlanDecision({ goalId: plan.goalId, revision: plan.revision,
    planSeq: plan.planSeq, kind: "plan_op", createdAt: at, payload: { op: op.op, result, runId, ...extra } });
  if (!checked.ok) { receipt("rejected", { reason: checked.reason }); return `rejected:${checked.reason}`; }
  const taken = new Set([...plan.tactics.map((t) => t.id), ...plan.strategies.map((s) => s.id)]);
  const maxOrd = Math.max(0, ...plan.tactics.map((t) => t.ord)) + 1;
  switch (op.op) {
    case "replace_tactic": {
      const target = plan.tactics.find((t) => t.id === op.id)!;
      const reject = (reason: string) => {
        receipt("rejected", { reason });
        return `rejected:${reason}`;
      };
      // Never clear a wait, an observation requirement or an owner hold by creating new ids.
      const branch = projectGoalPlanReadiness(plan, { nowMs }).branches.find(b => b.nodeId === target.id);
      // An owner edit permits a finite recheck split only if each part inherits the
      // original restriction. Uncertain effects still require observing the original task.
      const g = target.guidance;
      const recheck = g?.move === "observe" && g.cause === "requirement_changed" &&
        g.at === null && g.boundary === null && op.with.every(part => part.kind === "one_off");
      if (!branch?.inspectable || branch.reasonCodes.some(reason =>
        (reason === "effect_observation_required" && !recheck) ||
        ["deferred", "deferred_invalid", "boundary_hold", "prerequisites_invalid"].includes(reason))) {
        return reject("tactic_held");
      }
      const parts: GoalTactic[] = op.with.map(draft => ({
        ...draft, id: nextId(plan, "t", taken), strategy_id: target.strategy_id,
        ...(target.depends_on && { depends_on: [...new Set([...target.depends_on, ...(draft.depends_on ?? [])])] }),
        ...(target.prerequisites && { prerequisites: [...target.prerequisites, ...(draft.prerequisites ?? [])] }),
      }));
      const ids = parts.map(part => part.id);
      const rewired = new Map<string, string[]>();
      for (const t of plan.tactics) {
        if (t.status === "retired" || !t.depends_on?.includes(target.id)) continue;
        if (t.status === "done" || t.requirementsInvalid) return reject("dependent_not_open");
        rewired.set(t.id, [...new Set(t.depends_on.flatMap(dep => dep === target.id ? ids : [dep]))]);
      }
      // A recurring node stays active after each run and cannot release a finite dependency.
      if (rewired.size && plan.shape === "mission_tree" && parts.some(p => p.kind === "recurring")) {
        return reject("recurring_dependency");
      }
      const projected = [...plan.tactics.map(t => rewired.has(t.id) ? { ...t, depends_on: rewired.get(t.id) } : t), ...parts];
      for (const t of projected) {
        if ((t.depends_on?.length ?? 0) > GOAL_SHAPE_LIMITS.tactics ||
            (t.prerequisites?.length ?? 0) > GOAL_SHAPE_LIMITS.tactics ||
            new Set(t.prerequisites?.map(p => p.id)).size !== (t.prerequisites?.length ?? 0)) {
          return reject("prerequisites_invalid");
        }
      }
      const error = validateTacticDependencies(projected);
      if (error) return reject(error);
      // All writes, including the receipt, share withCurrentGoalPlan's immediate transaction.
      updateGoalPlanNode(plan, target.id, { status: "retired", payload: { retiredBy: "replace_tactic" } });
      parts.forEach((part, index) => insertGoalPlanNode(plan, { nodeId: part.id, kind: "tactic",
        parentId: target.strategy_id, status: "active", ord: target.ord + 1 + index,
        payload: goalPlanTacticPayload(part, recheck ? { guidance: g } : {}) }));
      for (const t of plan.tactics) {
        const deps = rewired.get(t.id);
        if (t.ord > target.ord || deps) updateGoalPlanNode(plan, t.id, {
          ...(t.ord > target.ord && { ord: t.ord + parts.length }),
          ...(deps && { payload: { depends_on: deps } }),
        });
      }
      receipt("applied", { replaced: target.id, added: ids, rewired: [...rewired.keys()] });
      linkSplit(replacements, target.id, ids);
      return `applied:${ids.join(",")}`;
    }
    case "add_tactic": {
      const id = nextId(plan, "t", taken);
      const strategyId = plan.shape === "mission_tree" ? op.strategy_id : null;
      insertGoalPlanNode(plan, { nodeId: id, kind: "tactic", parentId: strategyId, status: "active", ord: maxOrd,
        payload: goalPlanTacticPayload({ id, strategy_id: strategyId, description: op.description, done_when: op.done_when, kind: op.kind, depends_on: op.depends_on, prerequisites: op.prerequisites }) });
      receipt("applied", { added: [id] });
      return `applied:${id}`;
    }
    case "retire_strategy": {
      updateGoalPlanNode(plan, op.id, { status: "retired", payload: { retiredAt: at, retireEvidence: op.evidence.slice(0, 600) } });
      for (const tactic of plan.tactics.filter((t) => t.strategy_id === op.id && (t.status === "active" || t.status === "proposed"))) {
        updateGoalPlanNode(plan, tactic.id, { status: "retired", payload: { retiredBy: "retire_strategy" } });
      }
      const promoted = plan.strategies.filter((s) => s.status === "proposed").sort((a, b) => a.priority - b.priority)[0];
      if (promoted) updateGoalPlanNode(plan, promoted.id, { status: "active", payload: { activatedAt: at } });
      receipt("applied", { retired: op.id, evidence: op.evidence.slice(0, 600), promoted: promoted?.id ?? null });
      return `applied:${op.id}`;
    }
    case "add_strategy": {
      const id = nextId(plan, "s", taken);
      const krIds = new Set((plan.mission?.key_results ?? []).map((kr) => kr.id));
      insertGoalPlanNode(plan, { nodeId: id, kind: "strategy", parentId: plan.mission ? "mission" : null, status: "active",
        ord: plan.strategies.length, payload: { id, hypothesis: op.hypothesis, serves_krs: op.serves_krs.filter((ref) => krIds.has(ref)),
          kpi: op.kpi, actions_per_day: op.actions_per_day, timebox_hours: op.timebox_hours, observation_window_hours: op.observation_window_hours,
          priority: plan.strategies.length, activatedAt: at } });
      const tacticIds = op.tactics.map((draft, index) => {
        const tid = nextId(plan, "t", taken);
        insertGoalPlanNode(plan, { nodeId: tid, kind: "tactic", parentId: id, status: "active", ord: maxOrd + index,
          payload: goalPlanTacticPayload({ id: tid, strategy_id: id, ...draft }) });
        return tid;
      });
      receipt("applied", { added: id, tactics: tacticIds });
      return `applied:${id}`;
    }
  }
}

/**
 * What a node means to a report about it: the words the model read in its turn context, whether it is still open, and the
 * owner's pause. Check intervening owner controls and competing results separately in append order.
 * This lets a single invocation report recovery after a hold without trusting stale work from another invocation.
 */
function nodeMeaningDigest(parts: ReadonlyArray<string | number | boolean | null>): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 16);
}

function planNodeMeaning(plan: LiveGoalPlan): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of plan.strategies) out[s.id] = nodeMeaningDigest(["strategy", s.status, s.ownerPaused === true, s.hypothesis, s.kpi]);
  for (const t of plan.tactics) out[t.id] = nodeMeaningDigest(["tactic", t.strategy_id, t.status, t.ownerPaused === true, t.description, t.done_when,
    JSON.stringify([t.depends_on, t.prerequisites, t.requirementsInvalid])]);
  return out;
}

/** Bind the exact host projection immediately before the real runtime dispatch; no activity is counted. */
export function bindGoalPlanDispatch(plan: LiveGoalPlan, runId: string | null): void {
  if (!runId || !plan.mutationIdentity) return;
  withCurrentGoalPlan(plan.goalId, plan.mutationIdentity, current => {
    // A refused split may be retried only after the dispatch has seen a later successful pass.
    const passes = current.tactics.filter(t => t.kind === "recurring" && t.status === "active" && t.runs > 0);
    recordGoalPlanDecision({ goalId: current.goalId, revision: current.revision, planSeq: current.planSeq,
      kind: "marker_context", payload: { runId, mutationIdentity: current.mutationIdentity, ownerControlEpoch: goalPlanOwnerControlEpoch(current.goalId),
        // What the model was shown, per node: a report is applied to a plan that moved meanwhile only when the nodes it names still mean the same.
        fence: { revision: current.revision, planSeq: current.planSeq, nodes: planNodeMeaning(current),
          ...(passes.length && { passes: Object.fromEntries(passes.map(t => [t.id, t.runs])) }) } } });
  });
}

function planOpDrafts(op: PlanOp) {
  return op.op === "replace_tactic" ? op.with : op.op === "add_tactic" ? [op] : op.op === "add_strategy" ? op.tactics : [];
}

// Rejecting an edge to a recurring task need not consume the request forever.
// Only this invocation's own splits can resolve it. A fresh dispatch must
// have seen all the resulting tasks before normal plan validation resumes.
function observedFiniteSplit(op: PlanOp, plan: LiveGoalPlan, links: Map<string, string[]>,
  nodes?: Record<string, unknown>): boolean {
  if (!links.size || !nodes) return false;
  let expanded = false;
  for (const draft of planOpDrafts(op)) {
    for (const dep of draft.depends_on ?? []) {
      const parts = links.get(dep);
      if (parts) expanded = true;
      for (const id of parts ?? [dep]) {
        if (!Object.prototype.hasOwnProperty.call(nodes, id) ||
            !plan.tactics.some(t => t.id === id && t.status !== "retired" && t.kind === "one_off")) return false;
      }
    }
  }
  return expanded;
}

/** A draft also names the prerequisites it uses. An unrelated edit is
 * harmless, but a changed dependency must be read again before linking it. */
function reportedNodeIds(items: readonly GoalPlanMarker[]): string[] {
  const ids = new Set<string>();
  for (const item of items) {
    if (item.kind === "tactic") { ids.add(item.value.id); continue; }
    const op = item.value;
    if (op.op === "replace_tactic" || op.op === "retire_strategy") ids.add(op.id);
    else if (op.op === "add_tactic" && op.strategy_id) ids.add(op.strategy_id);
    for (const draft of planOpDrafts(op)) for (const dep of draft.depends_on ?? []) ids.add(dep);
  }
  return [...ids];
}

/** Include writes implied by the operation: splitting rewires dependents and retiring
 * a strategy closes its children. Pausing a strategy also interrupts its own tactics. */
function checkInterruptedBranches(plan: LiveGoalPlan, interrupted: Set<string>, items: readonly GoalPlanMarker[], retired: string[], dispatchPlan: LiveGoalPlan): void {
  if (!interrupted.size) return;
  const canonical = items.map(item => resolveMarker(plan, item, dispatchPlan));
  const affected = new Set(reportedNodeIds(canonical));
  // A completion also relies on its inputs. A later report from another run
  // can make the branch ready without making an earlier result valid.
  const proofs = new Set(canonical.flatMap(item =>
    item.kind === "tactic" && item.value.status === "done" ? [item.value.id] : []));
  if (proofs.size) {
    const byId = new Map(plan.tactics.map(t => [t.id, t]));
    // Set iteration visits newly added dependencies once, including indirect inputs.
    for (const id of proofs) {
      for (const dep of byId.get(id)?.depends_on ?? []) {
        proofs.add(dep);
        affected.add(dep);
      }
    }
  }
  const replacements = new Set<string>();
  const retiring = new Set(retired);
  for (const item of canonical) {
    if (item.kind !== "plan_op") continue;
    if (item.value.op === "replace_tactic") replacements.add(item.value.id);
    if (item.value.op === "retire_strategy") retiring.add(item.value.id);
  }
  for (const id of retiring) affected.add(id);
  for (const t of plan.tactics) {
    if (t.status === "retired") continue;
    if ((t.strategy_id && retiring.has(t.strategy_id)) || t.depends_on?.some(id => replacements.has(id))) affected.add(t.id);
    if (affected.has(t.id) && t.strategy_id) affected.add(t.strategy_id);
  }
  for (const id of interrupted) if (affected.has(id)) throw new Error("goal_plan_stale");
}

/**
 * The plan moved while the turn ran. True when it is still the plan the model reported on: same revision and plan_seq as at
 * dispatch, and every node a report names means what it meant when the model read it. A receipt written before this fence
 * existed carries no digests and keeps the exact-identity rule.
 */
function reportsStillValid(fence: unknown, current: LiveGoalPlan, items: readonly GoalPlanMarker[]): boolean {
  if (!fence || typeof fence !== "object") return false;
  const seen = fence as { revision?: unknown; planSeq?: unknown; nodes?: unknown };
  if (seen.revision !== current.revision || seen.planSeq !== current.planSeq || !seen.nodes || typeof seen.nodes !== "object") return false;
  const before = seen.nodes as Record<string, unknown>;
  const now = planNodeMeaning(current);
  // Compare exactly the targets used for writes, including strategy and prerequisite
  // references. A new exact match still needs its own digest from dispatch.
  const named = reportedNodeIds(items.map(item => resolveMarker(current, item)));
  return named.every((id) => typeof before[id] === "string" && before[id] === now[id]);
}

/**
 * 한 패스(또는 최종) 본문에서 표식을 떼어 원장에 반영한다. 계획이 없거나 표식이 없으면 본문을 그대로 돌려준다.
 * 실패는 삼키고 본문만 돌려준다 — 계획 원장 오류가 사람의 답을 막지 않는다.
 */
export function applyGoalPlanMarkers(input: { goalId: string | null; text: string; runId?: string | null; nowMs?: number; signal?: AbortSignal }): GoalPlanMarkerOutcome {
  // Agent Strategy 표식(KPI 표본·전략 변경)은 먼저 떼어 낸다. 표본은 계획 변경과 독립이라 바로 저장하고, 전략 변경은 아래 같은 트랜잭션에서 적용한다.
  const strategyMarkers = extractAgentStrategyMarkers(input.text);
  if (input.goalId && strategyMarkers.kpis.length) {
    applyKpiMarkers({ goalId: input.goalId, markers: strategyMarkers.kpis, runId: input.runId ?? null, nowMs: input.nowMs });
  }
  const shifts = agentStrategyMode() === "on" ? strategyMarkers.shifts : [];
  const extracted = extractGoalPlanSequence(strategyMarkers.text);
  if (!input.goalId || (!extracted.items.length && !shifts.length)) return { text: extracted.text, applied: [] };
  const applied: GoalPlanMarkerOutcome["applied"] = [];
  const asks: Array<{ tacticId: string; boundary: PersistenceBoundaryKind }> = [];
  const nowMs = input.nowMs ?? Date.now();
  try {
    if (input.signal?.aborted) throw new Error("goal_plan_dispatch_cancelled");
    if (!input.runId) throw new Error("goal_plan_context_missing");
    const receipts = goalPlanInvocationReceipts(input.goalId, input.runId);
    const context = [...receipts].reverse().find(row => row.kind === "marker_context");
    if (!context || typeof context.payload.mutationIdentity !== "string") throw new Error("goal_plan_context_missing");
    const rebase = [...receipts].reverse().find(row => row.kind === "marker_apply" && row.payload.contextId === context.id);
    const expected = typeof rebase?.payload.mutationIdentity === "string" ? rebase.payload.mutationIdentity : context.payload.mutationIdentity;
    const seen = new Set(receipts.filter(row => row.kind === "marker_apply").flatMap(row => Array.isArray(row.payload.markerKeys) ? row.payload.markerKeys as string[] : []));
    const heldSplits = new Map<string, number>();
    let hasSpellings = false;
    for (const entry of seen) {
      if (typeof entry !== "string") continue;
      const normalized = storedMarkerKey(entry);
      if (normalized !== entry) seen.add(normalized);
      if (entry.startsWith("spelling:")) hasSpellings = true;
      if (!entry.startsWith("held-pass:")) continue;
      const end = entry.indexOf(":", "held-pass:".length);
      if (end > 0) heldSplits.set(entry.slice(end + 1), Number(entry.slice("held-pass:".length, end)));
    }
    let healed = false;
    const result = withCurrentGoalPlan(input.goalId, expected, (sourcePlan) => {
      healed = sourcePlan.mutationIdentity !== expected;
      if (input.signal?.aborted) throw new Error("goal_plan_dispatch_cancelled");
      const ownerEpoch = goalPlanOwnerControlEpoch(input.goalId!);
      if (context.payload.ownerControlEpoch !== ownerEpoch) throw new Error("goal_plan_owner_control_changed");
      const run = getLongRunByGoalId(input.goalId!);
      if (run && (run.status === "pausing" || (run.status === "paused" && (run.pauseReason === "user" || run.pauseReason === "budget")) || longRunOwnerHold(run.id))) throw new Error("goal_plan_owner_held");
      if (run && ["completed", "failed", "cancelled", "cancelling"].includes(run.status)) throw new Error("goal_plan_terminal");
      if (sourcePlan.deadline_at && Date.parse(sourcePlan.deadline_at) <= nowMs) throw new Error("goal_plan_deadline_reached");
      const fence = context.payload.fence as { nodes?: Record<string, unknown>; passes?: Record<string, number> } | undefined;
      const editing = extracted.items.some(item => item.kind === "plan_op");
      const hasNext = extracted.items.some(item => item.kind === "tactic" && item.value.nextTacticId);
      // Recover original names across streamed edits and suggestions. All eligibility
      // and owner checks still use the latest state of those same nodes.
      const visible = (node: { id: string }) => Object.prototype.hasOwnProperty.call(fence?.nodes, node.id);
      const dispatchPlan = rebase && fence?.nodes && (editing || hasNext)
        ? { ...sourcePlan, tactics: sourcePlan.tactics.filter(visible), strategies: sourcePlan.strategies.filter(visible) }
        : sourcePlan;
      // A previous report for an unrelated branch may already have advanced expected.
      // Check owner controls and competing reports since the original dispatch, even after a rebase.
      if (sourcePlan.mutationIdentity !== context.payload.mutationIdentity) {
        checkInterruptedBranches(sourcePlan, goalPlanInterruptionsSince(sourcePlan, context.id, input.runId!),
          extracted.items, shifts.flatMap(shift => shift.retire.map(item => item.id)), dispatchPlan);
      }
      const outcome: GoalPlanMarkerOutcome["applied"] = [];
      const keys: string[] = [];
      const additions: string[] = [];
      const addedIndexes: number[] = [];
      const dispatch = { id: context.id, parents: new Set<string>() };
      const priorParent = rebase?.payload.nominatedParent;
      const followsSplit = typeof priorParent === "string" || (rebase && hasNext
        && sourcePlan.tactics.some(t => t.status === "retired"));
      const replacements = !healed && (editing || followsSplit)
        ? invocationSplits(receipts, sourcePlan, ownerEpoch, additions, dispatch) : new Map<string, string[]>();
      const previousSize = replacements.size;
      // Keep the requested scope separate from the currently runnable leaf.
      // Only this dispatch's unbroken split history may restore a waiting parent.
      const sameDispatch = !healed && sourcePlan.mutationIdentity !== context.payload.mutationIdentity
        && !rebase?.payload.forwardedPrediction && rebase?.payload.predictedTacticId === sourcePlan.predictedTacticId;
      // A second reader can reserve its own retry in the same batch or
      // a later chunk. Carry the choice only along that dispatch's receipts.
      const busyOnly = !shifts.length && extracted.items.every(item => item.kind === "tactic" &&
        item.value.status === "blocked" && item.value.cause === "resource_busy" && !item.value.boundary);
      const ownPreference = sameDispatch && rebase?.payload.retryPreferenceId === sourcePlan.retryPreferenceId;
      let retryPreferenceId = busyOnly && ownPreference ? sourcePlan.retryPreferenceId : undefined;
      let nominee = sameDispatch ? sourcePlan.predictedTacticId : undefined;
      if (sameDispatch && typeof priorParent === "string" && dispatch.parents.has(priorParent)
          && (!nominee || replacements.get(priorParent)?.includes(nominee))) {
        nominee = priorParent;
      }
      asks.length = 0;
      // Capture eligibility before the first write. Across streamed chunks only
      // carry unfilled slots from this dispatch's exact preceding transaction.
      // A competing write or a plan edit requires a fresh observation.
      let rechecks: Set<string> | undefined;
      // The immediate transaction keeps the snapshot stable across duplicates
      // and early refusals. Invalidate both views before any possible write.
      let currentPlan: LiveGoalPlan | undefined = sourcePlan;
      let branches: PlanBranchReadiness[] | undefined;
      if (!healed && hasMissingEvidence(sourcePlan)) {
        if (sourcePlan.mutationIdentity === context.payload.mutationIdentity) {
          branches = projectGoalPlanReadiness(sourcePlan, { nowMs }).branches;
          rechecks = new Set(evidenceRechecks(sourcePlan, branches).map(t => t.id));
        } else if (Array.isArray(rebase?.payload.remainingRechecks)) {
          rechecks = new Set(rebase.payload.remainingRechecks.filter((id): id is string => typeof id === "string"));
        }
      }
      for (const item of extracted.items) {
        currentPlan ??= readGoalPlan(input.goalId!)!;
        const plan: LiveGoalPlan = currentPlan;
        const named = resolveMarker(plan, item, dispatchPlan);
        const id = item.kind === "tactic" ? item.value.id : item.value.op;
        const key = markerKey(named);
        const request = markerKey(item);
        // A refused split is a duplicate only for the lifetime of this busy
        // reservation. At expiry, an explicit retry must pass all live checks.
        const splitId = named.kind === "plan_op" && named.value.op === "replace_tactic" ? named.value.id : null;
        const target = splitId && plan.tactics.find(t => t.id === splitId);
        const waitKey = target && isReservedRetry(target, nowMs) ? `wait:${target.deferredUntil}:${key}` : null;
        // A refused forward reference may be resubmitted once a dispatch
        // actually shows all its nodes. A split in this batch or a later
        // chunk of the same dispatch is not evidence of that observation.
        // A child may arrive before its strategy. Generated strategy ids are
        // lowercase. Match a premature alias to that future id without folding
        // the ids of existing, potentially case-distinct strategies.
        const parent = named.kind === "plan_op" && named.value.op === "add_tactic" ? named.value.strategy_id : null;
        const missingParent = parent && plan.shape === "mission_tree" && !plan.strategies.some(s => s.id === parent);
        const missingKey = named.kind !== "plan_op" ? null :
          missingParent && named.value.op === "add_tactic" && parent !== parent.toLowerCase()
            ? `missing:${markerKey({ kind: "plan_op", value: { ...named.value, strategy_id: parent.toLowerCase() } })}`
            : `missing:${key}`;
        const stillMissing = missingKey && seen.has(missingKey) && (!fence?.nodes ||
          reportedNodeIds([named]).some(id => !Object.prototype.hasOwnProperty.call(fence.nodes, id)));
        const recurringKey = named.kind === "plan_op" ? `recurring:${key}` : null;
        const stillRecurring = named.kind === "plan_op" && recurringKey && seen.has(recurringKey) &&
          !observedFiniteSplit(named.value, plan, replacements, fence?.nodes);
        // A later chunk can confirm the pass but cannot replay an old edit on
        // its own. A refreshed dispatch must still pass all live split checks.
        const heldAt = splitId ? heldSplits.get(key) : undefined;
        const stillHeld = heldAt !== undefined && !(target && target.kind === "recurring" &&
          target.runs > heldAt && fence?.passes?.[target.id] === target.runs && !target.guidance && !target.deferredUntil);
        if (seen.has(key) || stillHeld || stillMissing || stillRecurring || (waitKey && seen.has(waitKey)) ||
            (hasSpellings && seen.has(spellingKey(request))) || matchesLegacyMarker(seen, item, named) ||
            repeatsSplitAddition(named, additions, replacements)) {
          outcome.push({ kind: item.kind, id, result: "duplicate" });
          continue;
        }
        // A generated id in an earlier operation was not part of this
        // dispatch. Neither a guessed id nor replaying it can finish new work.
        // Leave it unconsumed so a fresh dispatch can supply the actual proof.
        if (named.kind === "tactic" && (!sourcePlan.tactics.some(t => t.id === named.value.id)
            || (fence?.nodes && !Object.prototype.hasOwnProperty.call(fence.nodes, named.value.id)))) {
          outcome.push({ kind: item.kind, id, result: "tactic_not_found" });
          continue;
        }
        const branchId = named.kind === "tactic" ? named.value.id : "id" in named.value ? named.value.id : null;
        branches ??= projectGoalPlanReadiness(plan, { nowMs }).branches;
        const branch = branches.find(branch => branch.nodeId === branchId);
        const strategyId = named.kind === "plan_op" && named.value.op === "add_tactic" ? named.value.strategy_id : branchId;
        const pausedStrategy = named.kind === "plan_op" && (named.value.op === "retire_strategy" || named.value.op === "add_tactic") && plan.strategies.find(s => s.id === strategyId)?.ownerPaused;
        if (branch?.ownerHeld || pausedStrategy) throw new Error("goal_plan_owner_held");
        if (named.kind === "tactic" && named.value.status === "done" &&
            branch?.reasonCodes.some(reason => ["dependency_unmet", "dependency_unknown", "prerequisites_invalid", "tactic_text_invalid"].includes(reason))) {
          // No replay key for a refused report. A later check can supply the missing evidence.
          outcome.push({ kind: item.kind, id, result: "rejected:dependency_not_verified" });
          continue;
        }
        // applyPlanOp replaces the split target in every ancestor's leaf list.
        // Check membership before that write, then select from the updated list.
        const withinNomination = splitId && nominee && (splitId === nominee || replacements.get(nominee)?.includes(splitId));
        // Revalidate live holds and dependencies even for an original slot.
        currentPlan = undefined;
        branches = undefined;
        const value = named.kind === "tactic" ? applyTacticMarker(plan, named.value, input.runId!, nowMs, asks,
          rechecks?.has(named.value.id) ? branch : undefined)
          : applyPlanOp(plan, named.value, input.runId!, nowMs, replacements);
        // An upstream repair can unlock a result that was ineligible at dispatch.
        // Keep the refusal, but don't consume its proof across later dispatches
        // in this run. The current dispatch still cannot add a recheck slot.
        if (value === "tactic_not_open" && named.kind === "tactic" && named.value.status === "done"
            && plan.tactics.some(t => t.id === named.value.id && t.status === "done" && !t.evidence?.trim())) {
          outcome.push({ kind: item.kind, id, result: value });
          continue;
        }
        if (named.kind === "tactic" && value === "done") rechecks?.delete(named.value.id);
        if (named.kind === "plan_op" && value.startsWith("applied")) rechecks = undefined;
        // A completion or retirement can free capacity later in this invocation.
        // Keep the rejection receipt, but let an explicit retry pass all checks again.
        if (named.kind === "plan_op" && (value === "rejected:tactic_cap" || value === "rejected:strategy_cap")) {
          outcome.push({ kind: item.kind, id, result: value });
          continue;
        }
        // A peer completion with no suggestion leaves the dispatch's choice
        // intact. Completing the target consumes it, even for recurring work.
        if (named.kind === "tactic" && (value === "done" || value === "recurring_ran")) {
          const next = named.value.nextTacticId;
          // Consume the completed choice independently of its replacement.
          // A stale or self-referential hint from a peer is no new choice.
          if (nominee === named.value.id) nominee = undefined;
          if (!healed && plan.shape === "mission_tree" && next && next !== named.value.id
              && (dispatch.parents.has(next) || plan.tactics.some(t => t.id === next && t.status === "active"))) {
            nominee = next;
          }
        } else if (splitId && value.startsWith("applied:")) {
          dispatch.parents.add(splitId);
          if (!withinNomination) nominee = undefined;
        } else if (value.startsWith("blocked:")) {
          // A peer reserving a retry does not change the requested next task.
          // Its timer and all dependency checks still apply at selection time.
          const waitingPeer = named.kind === "tactic" && named.value.status === "blocked"
            && named.value.id !== nominee && named.value.cause === "resource_busy" && value === "blocked:retry_backoff";
          if (!waitingPeer) nominee = undefined;
          if (!waitingPeer || (named.kind === "tactic" && named.value.id === retryPreferenceId)) retryPreferenceId = undefined;
          // A busy report can rank a due peer, never release its lock or count
          // as progress. Check the selection before the new backoff was written.
          if (!nominee && !healed && fence?.nodes && plan.shape === "mission_tree" &&
              named.kind === "tactic" && named.value.status === "blocked" && named.value.cause === "resource_busy" &&
              value === "blocked:retry_backoff" && named.value.nextTacticId && !hasMissingEvidence(plan)) {
            const marker = named.value;
            const { predicted: from, readiness, recheck } = projectTacticSelection(plan, { nowMs });
            const to = plan.tactics.find(t => t.id === marker.nextTacticId);
            if (!recheck && from && from.id === marker.id && to && to.id !== from.id && visible(to) &&
                independentRetry(from, nowMs) && canPredictTactic(from, readiness.branches.find(b => b.nodeId === from.id), nowMs)) {
              const branch = readiness.branches.find(b => b.nodeId === to.id);
              if (independentRetry(to, nowMs) && canPredictTactic(to, branch, nowMs)) nominee = to.id;
              else if (busyOnly && !retryPreferenceId && upcomingRetry(to, branch, nowMs) !== null)
                retryPreferenceId = to.id;
            }
          }
        } else if (value.startsWith("applied:")) {
          nominee = undefined;
        }
        if (request !== key && (value.startsWith("applied:") || value === "done" ||
            value === "recurring_ran" || value.startsWith("blocked:"))) {
          const spelling = spellingKey(request);
          keys.push(spelling);
          seen.add(spelling);
          hasSpellings = true;
        }
        let receiptKey = key;
        if (recurringKey && value === "rejected:recurring_dependency") receiptKey = recurringKey;
        if (value === "rejected:tactic_held") {
          if (waitKey) receiptKey = waitKey;
          // Scope the refusal to the same readiness reasons that blocked the split.
          // Observation can also follow an unknown failure or repeated self-holds.
          else if (target && target.kind === "recurring" && plan.shape === "mission_tree" &&
              branch?.reasonCodes.some(reason => reason === "boundary_hold" || reason === "effect_observation_required")) {
            heldSplits.set(key, target.runs);
            receiptKey = `held-pass:${target.runs}:${key}`;
          }
        }
        // A nested split can arrive before its parent creates the target.
        // Reuse the dispatch fence for missing references, including the target itself.
        if (missingKey && (value === "rejected:tactic_dependency_missing" ||
            (missingParent && value === "rejected:tactic_must_cite_live_strategy") ||
            (splitId && value === "rejected:tactic_not_found"))) receiptKey = missingKey;
        if (named.kind === "plan_op" && value.startsWith("applied:") &&
            (named.value.op === "add_tactic" || named.value.op === "add_strategy")) {
          addedIndexes.push(keys.length);
          additions.push(receiptKey);
        }
        outcome.push({ kind: item.kind, id, result: value }); keys.push(receiptKey); seen.add(receiptKey);
      }
      for (const shift of shifts) {
        const key = JSON.stringify({ kind: "strategy_shift", shift });
        if (seen.has(key)) { outcome.push({ kind: "plan_op", id: "strategy_shift", result: "duplicate" }); continue; }
        const plan: LiveGoalPlan = currentPlan ?? readGoalPlan(input.goalId!)!;
        currentPlan = undefined;
        const value = applyStrategyShift(plan, shift, input.runId!, nowMs);
        if (value.startsWith("applied:")) nominee = undefined;
        outcome.push({ kind: "plan_op", id: "strategy_shift", result: value }); keys.push(key); seen.add(key);
      }
      const after = currentPlan ?? readGoalPlan(input.goalId!)!;
      const nominatedParent = nominee && dispatch.parents.has(nominee) ? nominee : undefined;
      let predictedTacticId = nominee;
      const splits = replacements.size > previousSize ? [...replacements].slice(previousSize) : null;
      // A late duplicate can arrive after another run picked the next task.
      // Preserve the live choice if this batch changed nothing. Forwarding
      // another run's choice does not make it this dispatch's nomination.
      const unchanged = after.mutationIdentity && after.mutationIdentity === sourcePlan.mutationIdentity;
      if (unchanged) {
        predictedTacticId = sourcePlan.predictedTacticId;
        retryPreferenceId = sourcePlan.retryPreferenceId;
      } else if (nominatedParent) {
        // A later peer report may have supplied the last missing input. Resolve
        // once against the final state. Never expose a waiting parent as runnable.
        const readiness = projectGoalPlanReadiness(after, { nowMs });
        predictedTacticId = replacements.get(nominatedParent)?.find(id => {
          const part = after.tactics.find(t => t.id === id);
          const branch = readiness.branches.find(b => b.nodeId === id);
          return part && canPredictTactic(part, branch, nowMs);
        });
      }
      recordGoalPlanDecision({ goalId: after.goalId, revision: after.revision, planSeq: after.planSeq, kind: "marker_apply",
        createdAt: new Date(nowMs).toISOString(), payload: { runId: input.runId, contextId: context.id,
          ...(rechecks?.size && !shifts.length ? { remainingRechecks: [...rechecks] } : {}),
          ...(!predictedTacticId && retryPreferenceId && { retryPreferenceId, predictionEpoch: context.payload.ownerControlEpoch }),
          ...(predictedTacticId && { predictedTacticId, predictionEpoch: context.payload.ownerControlEpoch }),
          ...((predictedTacticId && !sameDispatch || retryPreferenceId && !ownPreference) && unchanged && { forwardedPrediction: true }),
          ...(nominatedParent && { nominatedParent }),
          ...(splits && { splits, splitDigest: nodeMeaningDigest([context.id, ownerEpoch, after.mutationIdentity!, JSON.stringify(splits)]) }),
          ...(addedIndexes.length && { addedIndexes }),
          sourceIdentity: expected, mutationIdentity: after.mutationIdentity, markerKeys: keys, ...(healed ? { appliedToMovedPlan: true } : {}) } });
      return outcome;
    }, (current) => reportsStillValid(context.payload.fence, current, extracted.items));
    applied.push(...result);
    // A tactic the model reported blocked on an owner-only boundary: one card that rings (once per goal, tactic and boundary), unless this
    // very answer already asks the owner itself.
    const chatId = asks.length && !input.text.includes(AGENT_ASK_OPEN) ? getLongRunByGoalId(input.goalId)?.rootChatId : null;
    if (chatId) for (const ask of asks) askOwnerOnce({ chatId, key: `owner-ask:${input.goalId}:${ask.tacticId}:${ask.boundary}`, kind: ask.boundary });
  } catch (error) {
    const known = new Set(["goal_plan_context_missing", "goal_plan_stale", "goal_revision_stale", "goal_plan_owner_held",
      "goal_plan_terminal", "goal_plan_deadline_reached", "goal_plan_dispatch_cancelled", "goal_plan_owner_control_changed"]);
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    const reason = error instanceof Error && known.has(error.message) ? error.message
      : code === "SQLITE_BUSY" || code === "SQLITE_LOCKED" ? "goal_plan_busy" : "goal_plan_apply_failed";
    applied.push({ kind: "plan_op", id: "batch", result: `rejected:${reason}` });
    console.warn("[goal-plan] marker application refused:", reason);
  }
  return { text: extracted.text, applied };
}

/**
 * 턴 실패(goalPassStop)는 목표 원장이 다음 수를 이미 골랐다(ownerLayer goal_ledger). 여기서는 두 번째 결정을 내리지 않고
 * 현재 전술에 실패 사실만 적는다 — 같은 실패를 두 층이 겹쳐 재시도하지 않게(§6-4).
 */
export function recordGoalPlanPassStop(goalId: string, cause: FailureCause, runId: string | null, nowMs = Date.now()): void {
  try {
    const plan = readGoalPlan(goalId);
    if (!plan) return;
    const { recheck, tactics } = projectTacticSelection(plan, { nowMs });
    const current = recheck ?? tactics.find(t => !isReservedRetry(t, nowMs));
    if (!current) return;
    recordGoalPlanDecision({ goalId, revision: plan.revision, planSeq: plan.planSeq, kind: "tactic_status", createdAt: new Date(nowMs).toISOString(),
      payload: { tacticId: current.id, status: "turn_failed", cause: cause.kind, ownerLayer: "goal_ledger", runId,
        ...(recheck && { observationOnly: true }) } });
  } catch (error) {
    console.warn("[goal-plan] pass-stop receipt failed:", error instanceof Error ? error.message : error);
  }
}

export function goalPlanView(goalId: string, nowMs = Date.now()): GoalPlanView | null {
  try {
    const plan = readGoalPlan(goalId);
    if (!plan) return null;
    const { recheck, tactics, readiness, pending } = projectTacticSelection(plan, { nowMs });
    const current = recheck ?? tactics.find(t => !isReservedRetry(t, nowMs)) ?? null;
    const krView = krStrategyView(goalId);
    const short = (t: LiveTactic) => ({ id: t.id, description: t.description.slice(0, GOAL_SHAPE_LIMITS.shortText), status: t.status });
    return {
      readiness,
      shape: plan.shape, problemNature: plan.problem_nature, fallback: plan.fallback, revision: plan.revision, planSeq: plan.planSeq,
      currentTactic: current ? { id: current.id, description: current.description.slice(0, GOAL_SHAPE_LIMITS.shortText), strategyId: current.strategy_id } : null,
      mission: plan.mission ? { objective: plan.mission.objective, keyResults: missionPaces(plan, nowMs).map(({ krId, metric, target, unit, pace }) => {
        const view = krView.get(krId);
        return { metric, target, unit, requiredPerDay: pace.requiredPerDay ?? pace.requiredPerDayUpperBound, daysLeft: pace.daysLeft, sensor: pace.status,
          current: view?.current ?? null, state: view?.state ?? null };
      }) } : null,
      strategies: plan.strategies.map((s) => ({ id: s.id, hypothesis: s.hypothesis.slice(0, GOAL_SHAPE_LIMITS.shortText), status: s.status,
        tactics: plan.tactics.filter((t) => t.strategy_id === s.id && t.status !== "retired").map(short) })),
      tactics: plan.tactics.filter((t) => t.status !== "retired").sort((a, b) => a.ord - b.ord).map(short),
      confirmed: confirmedTacticIds(plan, pending).size,
    };
  } catch {
    return null;
  }
}
