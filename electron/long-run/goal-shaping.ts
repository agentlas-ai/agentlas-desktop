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
  extractGoalPlanMarkers,
  fallbackGoalShape,
  parseGoalShapeDraft,
  selectActiveTactics,
  projectGoalPlanReadiness,
  validateGoalShape,
  type GoalShapePlan,
  type LiveGoalPlan,
  type LiveTactic,
  type PlanOp,
  type TacticMarker,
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
import { decidePersistenceMove, isPersistenceBoundaryKind, type FailureCause, type PersistenceAttempt, type PersistenceBoundaryKind } from "../../shared/persistence-policy";
import { askOwnerOnce } from "../harness/owner-ask";
import { AGENT_ASK_OPEN } from "../../shared/agent-control-blocks";
import {
  goalPlanTacticPayload,
  withCurrentGoalPlan,
  goalPlanInvocationReceipts,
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

function guidanceLine(tactic: LiveTactic): string | null {
  const g = tactic.guidance;
  if (!g) return null;
  switch (g.move) {
    case "replan": return `This tactic was blocked (${g.cause}). Try a clearly different approach, or split it with a replace_tactic plan-op.`;
    // UNCERTAIN_EFFECT_POLICY stays here on purpose: this is a per-tactic block ("observe" = cause unknown, inspect first), with no
    // earlier invocation to read an effect boundary from, so the Goal-resume condition (previous controller turn settled/quiesced)
    // cannot be applied. The sentence is conditional guidance ("check ... if the result is there, use it"), not a claim about one turn.
    case "observe": return `This tactic was blocked (${g.cause}). First inspect the current state. ${UNCERTAIN_EFFECT_POLICY}`;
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
  const tactics = selectActiveTactics(plan, { nowMs });
  const readiness = projectGoalPlanReadiness(plan, { nowMs });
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
  if (tactics.length) {
    snapshot.push("Current tactics:");
    for (const tactic of tactics) {
      const strategy = strategyOf(tactic.strategy_id);
      snapshot.push(`- ${tactic.id}${strategy ? (activeStrategyIds.has(strategy.id) ? ` [${strategy.id}; KPI: ${strategy.kpi || "—"}]` : ` [strategy ${strategy.id}: ${strategy.hypothesis}; KPI: ${strategy.kpi || "—"}]`) : ""}: ${tactic.description}`);
      snapshot.push(`  Done when: ${tactic.done_when}${tactic.kind === "recurring" ? ` (recurring; runs so far ${tactic.runs})` : ""}`);
      const branch = readiness.branches.find(branch => branch.nodeId === tactic.id)!;
      // Only a narrowing carries information: an unrestricted branch (incl. "legacy_unknown" prerequisites) is the default.
      const held = (["observe", "prepare", "local_write", "external_effect"] as const).filter((kind) => !branch.workClasses.includes(kind));
      if (held.length) snapshot.push(`  Held: ${held.join(", ")} — ${branch.reasonCodes.filter((code) => code !== "prerequisites_legacy_unknown").join(", ") || branch.prerequisiteState}.`);
      const guidance = guidanceLine(tactic);
      if (guidance) snapshot.push(`  Guidance: ${guidance}`);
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
    // Only the owner's explicit branch pause holds these; they are open leaves, so the goal is not done.
    snapshot.push(`The remaining sub-goals (${ownerPausedOpen(plan).map((t) => t.id).join(", ")}) owner-paused: skip them, goal not complete; report briefly, end turn.`);
  } else if (plan.tactics.some((tactic) => tactic.status === "active" || tactic.status === "proposed")) {
    snapshot.push("Open tactics remain, none eligible now: not complete; inspect strategy state first.");
  } else {
    snapshot.push("All tactics done or retired: verify acceptance criteria; work remains: add_tactic plan-op.");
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
    reportInstructions.push("tactic done/blocked: goal_tactic (evidence proves done_when); plan change: goal_plan_op; pending_host is queued, verify turn-end application");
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
    if (tactics.length) {
      const receipt = recordGoalPlanDecision({ goalId: plan.goalId, revision: plan.revision, planSeq: plan.planSeq, kind: "tactic_dispatch", createdAt: new Date(nowMs).toISOString(),
        payload: { mutationIdentity: plan.mutationIdentity ?? null, readinessDigest: readiness.materialDigest, runId: input.runId ?? null, tacticIds: tactics.map((t) => t.id),
          strategyIds: [...new Set(tactics.map((t) => t.strategy_id).filter((id): id is string => Boolean(id)))] } });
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
    { id: "purpose.goal.plan.report-contract", revision: 4, stability: "configuration", changeTriggers: ["release", "tool-grant", "runtime"], text: reportInstructions.join("\n") },
    { id: "purpose.goal.plan.locale", revision: 1, stability: "configuration", changeTriggers: ["locale"], text: `locale: plan-op text = ${strategyLocale === "ko" ? "Korean" : "English"}` },
    { id: "purpose.goal.plan.snapshot", revision: 2, stability: "task-context", changeTriggers: ["plan-revision", "goal-revision", "checkpoint"], text: snapshot.join("\n") },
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
export function goalPlanIsFinished(plan: LiveGoalPlan | null): boolean {
  if (!plan || plan.shape === "mission_tree" || !plan.tactics.length) return false;
  if (ownerPausedOpen(plan).length) return false;
  if (plan.tactics.some((tactic) => tactic.status === "active" || tactic.status === "proposed")) return false;
  return plan.tactics.some((tactic) => tactic.status === "done");
}

/** 같은 턴 안의 다음 패스에 붙일 짧은 안내(방금 완료된 전술 뒤의 다음 전술). */
export function goalPlanContinuationNote(goalId: string, nowMs = Date.now(), typedTools = false): string | null {
  const plan = readGoalPlan(goalId);
  if (!plan) return null;
  const next = selectActiveTactics(plan, { nowMs });
  if (!next.length && ownerPausedOpen(plan).length) return "Goal plan: remaining sub-goals paused by the owner; do not work them or claim completion.";
  if (!next.length && plan.tactics.some((tactic) => tactic.status === "active" || tactic.status === "proposed")) {
    return "Goal plan: open tactics remain, none eligible under the strategy state; no completion claim; inspect the strategy state first.";
  }
  if (!next.length) return "Goal plan: every tactic done or retired; verify the acceptance criteria before claiming completion.";
  return nextTacticNote(next, typedTools);
}

/**
 * A prediction is a choice among existing tasks. Use the same ranked candidates
 * as the dispatch context, including its readiness fallback when no hint was
 * emitted. A suggested ID, free text or an inspect-only branch is not a grant.
 */
export function predictedGoalPlanPrompt(plan: LiveGoalPlan, nowMs: number, typedTools: boolean): string | null {
  const next = predictedGoalPlanTactic(plan, nowMs);
  return next ? nextTacticNote([next], typedTools) : null;
}

/** The tactic predictedGoalPlanPrompt names (a mission tree's ready, unblocked active tactic), or null. Also the prediction composer's step. */
export function predictedGoalPlanTactic(plan: LiveGoalPlan, nowMs: number): LiveTactic | null {
  if (plan.shape !== "mission_tree" || !plan.mutationIdentity) return null;
  const { branches } = projectGoalPlanReadiness(plan, { nowMs });
  return selectActiveTactics(plan, { nowMs }).find(tactic => {
    const ready = branches.find(branch => branch.nodeId === tactic.id);
    return tactic.status === "active" && !tactic.guidance && ready?.workClasses.length === 4
      && (ready.prerequisiteState === "met" || ready.prerequisiteSource === "legacy_unknown");
  }) ?? null;
}

/** How many times a tactic was reported blocked under this plan (its persistence attempts, tactic_status receipts with a move). */
export function goalTacticAttempts(plan: LiveGoalPlan, tacticId: string): number {
  return tacticHistory(plan, tacticId).length;
}

function nextTacticNote(next: LiveTactic[], typedTools: boolean): string {
  return `Goal plan — next tactic: ${next.map((t) => `${t.id}: ${t.description} (done when: ${t.done_when})`).join(" | ")}. ${typedTools ? "Report it with goal_tactic" : "Emit the tactic marker"} when it is done.`;
}

// ── 표식 적용 ────────────────────────────────────────────────────────────────

function causeOfMarker(marker: TacticMarker): FailureCause {
  if (marker.cause === "boundary") {
    return isPersistenceBoundaryKind(marker.boundary) ? { kind: "boundary", boundary: marker.boundary } : { kind: "unknown" };
  }
  return { kind: marker.cause };
}

function tacticHistory(plan: LiveGoalPlan, tacticId: string): PersistenceAttempt[] {
  return listGoalPlanDecisions(plan.goalId, { revision: plan.revision, planSeq: plan.planSeq, kind: "tactic_status", limit: 200 })
    .filter((row) => row.payload.tacticId === tacticId && typeof row.payload.move === "string")
    .reverse()
    .map((row) => ({ cause: row.payload.cause as PersistenceAttempt["cause"], move: row.payload.move as PersistenceAttempt["move"],
      boundary: (row.payload.moveBoundary ?? null) as PersistenceAttempt["boundary"] }));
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

function withPlanNodeIds(plan: LiveGoalPlan, item: { kind: "tactic"; value: TacticMarker } | { kind: "plan_op"; value: PlanOp }):
  { kind: "tactic"; value: TacticMarker } | { kind: "plan_op"; value: PlanOp } {
  if (item.kind === "tactic") return { kind: "tactic", value: { ...item.value, id: planNodeId(plan, item.value.id, "tactic")! } };
  const op = item.value;
  if (op.op === "replace_tactic") return { kind: "plan_op", value: { ...op, id: planNodeId(plan, op.id, "tactic")! } };
  if (op.op === "retire_strategy") return { kind: "plan_op", value: { ...op, id: planNodeId(plan, op.id, "strategy")! } };
  if (op.op === "add_tactic") return { kind: "plan_op", value: { ...op, strategy_id: planNodeId(plan, op.strategy_id, "strategy") } };
  return item;
}

function applyTacticMarker(plan: LiveGoalPlan, marker: TacticMarker, runId: string | null, nowMs: number, asks: Array<{ tacticId: string; boundary: PersistenceBoundaryKind }>): string {
  const tactic = plan.tactics.find((t) => t.id === marker.id);
  if (!tactic) return "tactic_not_found";
  if (tactic.status === "done" || tactic.status === "retired") return "tactic_not_open";
  const at = new Date(nowMs).toISOString();
  if (marker.status === "done") {
    if (!marker.evidence) return "evidence_required";
    const recurringInTree = tactic.kind === "recurring" && plan.shape === "mission_tree";
    updateGoalPlanNode(plan, tactic.id, { status: recurringInTree ? "active" : "done",
      payload: { runs: tactic.runs + 1, evidence: marker.evidence.slice(0, 600), guidance: null, deferredUntil: null } });
    recordGoalPlanDecision({ goalId: plan.goalId, revision: plan.revision, planSeq: plan.planSeq, kind: "tactic_status", createdAt: at,
      payload: { tacticId: tactic.id, status: recurringInTree ? "ran" : "done", evidence: marker.evidence.slice(0, 600), runId } });
    return recurringInTree ? "recurring_ran" : "done";
  }
  const cause = causeOfMarker(marker);
  // 계획 층은 런타임·도구를 바꾸지 않는다(그건 목표 원장과 도구 선택의 몫, "재시도하는 층은 하나").
  const decision = decidePersistenceMove({ cause, history: tacticHistory(plan, tactic.id),
    goal: { status: "active", switchableRuntimes: 0, switchableTools: 0 }, nowMs });
  const move = decision.move;
  // The tactic waits on the owner for a boundary: the card goes out once the plan change is committed (see applyGoalPlanMarkers).
  if (move.kind === "escalate_boundary") asks.push({ tacticId: tactic.id, boundary: move.boundary });
  const failures = tactic.failures + 1;
  updateGoalPlanNode(plan, tactic.id, { payload: { failures,
    guidance: { move: move.kind, cause: cause.kind === "boundary" ? `boundary:${cause.boundary}` : cause.kind,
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

/**
 * A tactic a plan change adds may be ordered after tactics the plan has. A dependency on one it does not have, or (replace_tactic) on the
 * tactic being replaced, can never be met, so it is left out instead of rejecting the change (checkPlanOp still refuses what is left that
 * is unreadable). A draft that names only such dependencies says nothing about order.
 */
function withReadableDependencies(plan: LiveGoalPlan, op: PlanOp): PlanOp {
  const known = new Set(plan.tactics.map((tactic) => tactic.id));
  const clean = <T extends { depends_on?: string[] }>(draft: T, retiring: string | null): T => {
    if (!draft.depends_on) return draft;
    const kept = draft.depends_on.filter((dep) => known.has(dep) && dep !== retiring);
    if (kept.length === draft.depends_on.length) return draft;
    const { depends_on: _dropped, ...rest } = draft;
    return (kept.length || draft.depends_on.length === 0 ? { ...rest, depends_on: kept } : rest) as T;
  };
  if (op.op === "replace_tactic") return { ...op, with: op.with.map((draft) => clean(draft, op.id)) };
  if (op.op === "add_tactic") return clean(op, null);
  if (op.op === "add_strategy") return { ...op, tactics: op.tactics.map((draft) => clean(draft, null)) };
  return op;
}

function applyPlanOp(plan: LiveGoalPlan, rawOp: PlanOp, runId: string | null, nowMs: number): string {
  const op = withReadableDependencies(plan, rawOp);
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
      updateGoalPlanNode(plan, target.id, { status: "retired", payload: { retiredBy: "replace_tactic" } });
      // 쪼갠 조각들은 원래 자리에 들어간다(뒤 전술보다 앞).
      for (const later of plan.tactics.filter((t) => t.ord > target.ord)) updateGoalPlanNode(plan, later.id, { ord: later.ord + op.with.length });
      const ids = op.with.map((draft, index) => {
        const id = nextId(plan, "t", taken);
        insertGoalPlanNode(plan, { nodeId: id, kind: "tactic", parentId: target.strategy_id, status: "active", ord: target.ord + 1 + index,
          payload: goalPlanTacticPayload({ id, strategy_id: target.strategy_id, ...draft }) });
        return id;
      });
      receipt("applied", { replaced: target.id, added: ids });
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
 * owner's pause. Position, run counters, evidence and AGI guidance are bookkeeping that moves while a turn runs and do not
 * change what a "done" or a plan change on that node says.
 */
function nodeMeaningDigest(parts: ReadonlyArray<string | number | boolean | null>): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 16);
}

function planNodeMeaning(plan: LiveGoalPlan): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of plan.strategies) out[s.id] = nodeMeaningDigest(["strategy", s.status, s.ownerPaused === true, s.hypothesis, s.kpi]);
  for (const t of plan.tactics) out[t.id] = nodeMeaningDigest(["tactic", t.strategy_id, t.status, t.ownerPaused === true, t.description, t.done_when]);
  return out;
}

/** Bind the exact host projection immediately before the real runtime dispatch; no activity is counted. */
export function bindGoalPlanDispatch(plan: LiveGoalPlan, runId: string | null): void {
  if (!runId || !plan.mutationIdentity) return;
  withCurrentGoalPlan(plan.goalId, plan.mutationIdentity, current => {
    recordGoalPlanDecision({ goalId: current.goalId, revision: current.revision, planSeq: current.planSeq,
      kind: "marker_context", payload: { runId, mutationIdentity: current.mutationIdentity, ownerControlEpoch: goalPlanOwnerControlEpoch(current.goalId),
        // What the model was shown, per node: a report is applied to a plan that moved meanwhile only when the nodes it names still mean the same.
        fence: { revision: current.revision, planSeq: current.planSeq, nodes: planNodeMeaning(current) } } });
  });
}

/** The nodes a turn's reports name (tactic reports, plan-op targets). A plan-wide op (add_strategy) names none and is checked against the current plan by checkPlanOp. */
function reportedNodeIds(tactics: readonly TacticMarker[], ops: readonly PlanOp[]): string[] {
  const ids = new Set<string>();
  for (const marker of tactics) ids.add(marker.id);
  for (const op of ops) {
    if (op.op === "replace_tactic" || op.op === "retire_strategy") ids.add(op.id);
    else if (op.op === "add_tactic" && op.strategy_id) ids.add(op.strategy_id);
  }
  return [...ids];
}

/**
 * The plan moved while the turn ran. True when it is still the plan the model reported on: same revision and plan_seq as at
 * dispatch, and every node a report names means what it meant when the model read it. A receipt written before this fence
 * existed carries no digests and keeps the exact-identity rule.
 */
function reportsStillValid(fence: unknown, current: LiveGoalPlan, named: readonly string[]): boolean {
  if (!fence || typeof fence !== "object") return false;
  const seen = fence as { revision?: unknown; planSeq?: unknown; nodes?: unknown };
  if (seen.revision !== current.revision || seen.planSeq !== current.planSeq || !seen.nodes || typeof seen.nodes !== "object") return false;
  const before = seen.nodes as Record<string, unknown>;
  const now = planNodeMeaning(current);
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
  const extracted = extractGoalPlanMarkers(strategyMarkers.text);
  if (!input.goalId || (!extracted.tactics.length && !extracted.ops.length && !shifts.length)) return { text: extracted.text, applied: [] };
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
    const named = reportedNodeIds(extracted.tactics, extracted.ops);
    let healed = false;
    const result = withCurrentGoalPlan(input.goalId, expected, (sourcePlan) => {
      healed = sourcePlan.mutationIdentity !== expected;
      if (input.signal?.aborted) throw new Error("goal_plan_dispatch_cancelled");
      if (context.payload.ownerControlEpoch !== goalPlanOwnerControlEpoch(input.goalId!)) throw new Error("goal_plan_owner_control_changed");
      const run = getLongRunByGoalId(input.goalId!);
      if (run && (run.status === "pausing" || (run.status === "paused" && (run.pauseReason === "user" || run.pauseReason === "budget")) || longRunOwnerHold(run.id))) throw new Error("goal_plan_owner_held");
      if (run && ["completed", "failed", "cancelled", "cancelling"].includes(run.status)) throw new Error("goal_plan_terminal");
      if (sourcePlan.deadline_at && Date.parse(sourcePlan.deadline_at) <= nowMs) throw new Error("goal_plan_deadline_reached");
      const outcome: GoalPlanMarkerOutcome["applied"] = [];
      const keys: string[] = [];
      let predictedTacticId: string | undefined;
      asks.length = 0;
      for (const item of [...extracted.tactics.map(marker => ({ kind: "tactic" as const, value: marker })),
        ...extracted.ops.map(op => ({ kind: "plan_op" as const, value: op }))]) {
        // A different recommendation cannot turn a replay into new work.
        const key = JSON.stringify(item, (field, value) => field === "nextTacticId" ? undefined : value);
        const id = item.kind === "tactic" ? item.value.id : item.value.op;
        if (seen.has(key)) { outcome.push({ kind: item.kind, id, result: "duplicate" }); continue; }
        const plan = readGoalPlan(input.goalId!)!;
        const named = withPlanNodeIds(plan, item);
        const branchId = named.kind === "tactic" ? named.value.id : "id" in named.value ? named.value.id : null;
        const branch = projectGoalPlanReadiness(plan, { nowMs }).branches.find(branch => branch.nodeId === branchId);
        const strategyId = named.kind === "plan_op" && named.value.op === "add_tactic" ? named.value.strategy_id : branchId;
        const pausedStrategy = named.kind === "plan_op" && (named.value.op === "retire_strategy" || named.value.op === "add_tactic") && plan.strategies.find(s => s.id === strategyId)?.ownerPaused;
        if (branch?.ownerHeld || pausedStrategy) throw new Error("goal_plan_owner_held");
        const value = named.kind === "tactic" ? applyTacticMarker(plan, named.value, input.runId!, nowMs, asks) : applyPlanOp(plan, named.value, input.runId!, nowMs);
        if (named.kind === "tactic" && value === "done") {
          const next = named.value.nextTacticId;
          predictedTacticId = !healed && plan.shape === "mission_tree" && next !== named.value.id &&
            plan.tactics.some(t => t.id === next && t.status === "active") ? next : undefined;
        }
        outcome.push({ kind: item.kind, id, result: value }); keys.push(key); seen.add(key);
      }
      for (const shift of shifts) {
        const key = JSON.stringify({ kind: "strategy_shift", shift });
        if (seen.has(key)) { outcome.push({ kind: "plan_op", id: "strategy_shift", result: "duplicate" }); continue; }
        const value = applyStrategyShift(readGoalPlan(input.goalId!)!, shift, input.runId!, nowMs);
        outcome.push({ kind: "plan_op", id: "strategy_shift", result: value }); keys.push(key); seen.add(key);
      }
      const after = readGoalPlan(input.goalId!)!;
      if (!keys.length && !healed) predictedTacticId = sourcePlan.predictedTacticId;
      recordGoalPlanDecision({ goalId: after.goalId, revision: after.revision, planSeq: after.planSeq, kind: "marker_apply",
        createdAt: new Date(nowMs).toISOString(), payload: { runId: input.runId, contextId: context.id,
          ...(predictedTacticId && { predictedTacticId, predictionEpoch: context.payload.ownerControlEpoch }),
          sourceIdentity: expected, mutationIdentity: after.mutationIdentity, markerKeys: keys, ...(healed ? { appliedToMovedPlan: true } : {}) } });
      return outcome;
    }, (current) => reportsStillValid(context.payload.fence, current, named));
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
    const current = selectActiveTactics(plan, { nowMs })[0];
    if (!current) return;
    recordGoalPlanDecision({ goalId, revision: plan.revision, planSeq: plan.planSeq, kind: "tactic_status", createdAt: new Date(nowMs).toISOString(),
      payload: { tacticId: current.id, status: "turn_failed", cause: cause.kind, ownerLayer: "goal_ledger", runId } });
  } catch (error) {
    console.warn("[goal-plan] pass-stop receipt failed:", error instanceof Error ? error.message : error);
  }
}

export function goalPlanView(goalId: string, nowMs = Date.now()): GoalPlanView | null {
  try {
    const plan = readGoalPlan(goalId);
    if (!plan) return null;
    const current = selectActiveTactics(plan, { nowMs })[0] ?? null;
    const krView = krStrategyView(goalId);
    const short = (t: LiveTactic) => ({ id: t.id, description: t.description.slice(0, GOAL_SHAPE_LIMITS.shortText), status: t.status });
    return {
      readiness: projectGoalPlanReadiness(plan, { nowMs }),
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
    };
  } catch {
    return null;
  }
}
