/**
 * 골 구조 판단(Goal shape) — 일을 시작하기 전에 "이 목표에 어떤 모양의 계획이 맞는가"를 먼저 정한다.
 * (2026-09-24 오너 최우선: "AI가 골을 대계-전략-전술로 짜고 진행할건지, 전술 목표만 짜고 갈건지,
 *  전략-전술 다중으로 짤건지 먼저 판단하고 그 다음에 이어져야 함." — 도메인 무관, Threads 전용 아님.)
 *
 * 설계 근거: docs/2026-09-24-PLAN-persistent-autonomy-foundation.md "골 구조 판단" 절(S-1 규칙 R1~R9).
 *  - R1 Cynefin: clear→single_tactic, complicated→tactic_list, complex→mission_tree, chaotic→single_tactic(안정화 한 수).
 *  - R2 ADaPT/"가장 단순한 해법": 기본은 단순한 모양, 실패한 전술만 쪼갠다(replace_tactic), 단일 전술 2회 실패면 재판단.
 *  - R3 OKR: KR 목표값은 오너 문장의 숫자와 결정적으로 일치해야 한다(모델이 수치를 지어내지 않는다).
 *  - R4 Rumelt: 트리에는 진단(가장 큰 장애물)이 필수. 전략=지도 방침, 전술=전략을 인용하는 일관된 행동.
 *  - R5 임무형 지휘: 경계는 오너 인용이거나 명시적 플랫폼 규정(숫자 없음)뿐. 지어낸 상한은 경계가 아니다.
 *  - R7 HTN/GOAP·McKee: 모든 전술은 관찰 가능한 완료 조건(done_when)을 가진다.
 *  - R9 Task-Decoupled Planning: 턴에는 활성 전술의 문맥만 준다.
 *
 * 순수 모듈 — DB·시계·런타임·난수 없음. 호스트(Main)가 모델 답을 이 검증에 통과시킨 것만 저장한다.
 */

import { MIN_RETRY_DELAY_MS } from "./persistence-policy";

export const GOAL_SHAPE_SCHEMA = "agentlas.goal-shape.v1" as const;

export const GOAL_SHAPE_KINDS = ["single_tactic", "tactic_list", "mission_tree"] as const;
export type GoalShapeKind = (typeof GOAL_SHAPE_KINDS)[number];
export const PROBLEM_NATURES = ["clear", "complicated", "complex", "chaotic"] as const;
export type ProblemNature = (typeof PROBLEM_NATURES)[number];

/** R1: 문제의 성질에 맞는 모양. 어긋나면 받되 기록한다(판단은 모델 몫, 기록은 호스트 몫). */
export const NATURE_SHAPE: Readonly<Record<ProblemNature, GoalShapeKind>> = {
  clear: "single_tactic",
  complicated: "tactic_list",
  complex: "mission_tree",
  chaotic: "single_tactic",
};

export const GOAL_SHAPE_LIMITS = {
  strategies: 6,
  tactics: 12,
  keyResults: 6,
  boundaries: 10,
  text: 600,
  shortText: 200,
  minReviewHours: 1,
  maxReviewHours: 168,
  defaultReviewHours: 24,
  defaultTimeboxHours: 72,
} as const;

/** Model draft wire contract. Host validation still binds owner numbers, quotes and the dependency DAG.
 *
 * No text or list carries a cap (shared/provider-output-schema.ts): a strict decoder cuts a capped text mid-sentence
 * and keeps a model with one more tactic writing inside the last open string. GOAL_SHAPE_LIMITS stay in the host
 * normalizer, which keeps the first N items with a typed note (tactics_capped, ...) and trims text to the limit.
 * The id pattern keeps its width: it is the host identifier format (idOf), its character class admits no whitespace, so
 * no prose can enter the string. */
export const GOAL_SHAPE_OUTPUT_SCHEMA: Record<string, unknown> = (() => {
  const text = { type: "string", minLength: 1 };
  const id = { type: "string", pattern: "^[A-Za-z][A-Za-z0-9_.-]{0,39}$" };
  const nullable = (schema: Record<string, unknown>) => ({ anyOf: [schema, { type: "null" }] });
  const object = (properties: Record<string, unknown>, required = Object.keys(properties)) =>
    ({ type: "object", properties, required, additionalProperties: false });
  const array = (items: Record<string, unknown>, minItems?: number) =>
    ({ type: "array", items, ...(minItems === undefined ? {} : { minItems }) });
  const hours = { type: "number", minimum: GOAL_SHAPE_LIMITS.minReviewHours, maximum: GOAL_SHAPE_LIMITS.maxReviewHours * 4 };
  const prerequisite = object({ id, state: { enum: ["met", "unmet", "unknown"] }, evidence_refs: array(text),
    blocks: array({ enum: ["prepare", "local_write", "external_effect"] }) });
  const tactic = object({ id, strategy_id: nullable(id), description: text, done_when: text,
    kind: { enum: ["one_off", "recurring"] }, depends_on: array(id), prerequisites: array(prerequisite) },
    ["id", "strategy_id", "description", "done_when", "kind"]);
  const deadline = { ...text, description: "Owner-stated deadline only; ISO 8601 date/timestamp or duration (e.g. P30D for within 30 days); null when none." };
  const kr = object({ metric: text, target: { type: "number" }, unit: text,
    deadline: nullable(deadline), baseline: nullable({ type: "number" }) });
  const boundary = { anyOf: [object({ text, source: { const: "owner" }, quote: text }),
    object({ text, source: { const: "platform_rule" }, rule_ref: text })] };
  const mission = object({ objective: text, diagnosis: text, key_results: array(kr), boundaries: array(boundary) });
  const strategy = object({ id, hypothesis: text, serves_krs: array(text), kpi: text,
    budget: object({ actions_per_day: nullable({ type: "number", minimum: 0 }) }),
    timebox_hours: hours, observation_window_hours: hours });
  return object({ shape: { enum: GOAL_SHAPE_KINDS }, problem_nature: { enum: PROBLEM_NATURES }, rationale: text,
    mission: nullable(mission), strategies: array(strategy),
    tactics: array(tactic, 1),
    review_every_hours: nullable({ type: "number", minimum: GOAL_SHAPE_LIMITS.minReviewHours, maximum: GOAL_SHAPE_LIMITS.maxReviewHours }),
    deadline: nullable(deadline) });
})();

export interface GoalKeyResult {
  id: string;
  metric: string;
  target: number;
  unit: string;
  /** 오너 문장에서 호스트가 찾은 원문 조각(R3). */
  target_text: string;
  deadline: string | null;
  /** 호스트가 계산한 절대 마감(ISO). 못 계산하면 null. */
  deadline_at: string | null;
  baseline: number | null;
}

export interface GoalBoundary {
  text: string;
  source: "owner" | "platform_rule";
  quote?: string;
  rule_ref?: string;
}

export interface GoalMission {
  objective: string;
  diagnosis: string;
  key_results: GoalKeyResult[];
  boundaries: GoalBoundary[];
}

export interface GoalStrategy {
  id: string;
  hypothesis: string;
  serves_krs: string[];
  kpi: string;
  /** Planner cadence target, not a tool/turn admission cap; owner limits live in mission.boundaries. */
  actions_per_day: number | null;
  timebox_hours: number;
  observation_window_hours: number;
  priority: number;
}

export type PlanWorkClass = "observe" | "prepare" | "local_write" | "external_effect";
export interface GoalPrerequisite {
  id: string;
  state: "met" | "unmet" | "unknown";
  evidence_refs: string[];
  /** Only these work classes wait for this predicate. Observation is always possible. */
  blocks: Array<Exclude<PlanWorkClass, "observe">>;
}
export interface GoalTactic {
  id: string;
  strategy_id: string | null;
  /** Absent = historical prerequisite information unknown; [] = explicitly independent. */
  depends_on?: string[];
  prerequisites?: GoalPrerequisite[];
  description: string;
  done_when: string;
  kind: "one_off" | "recurring";
}

export interface GoalShapePlan {
  schemaVersion: typeof GOAL_SHAPE_SCHEMA;
  shape: GoalShapeKind;
  problem_nature: ProblemNature;
  rationale: string;
  mission: GoalMission | null;
  strategies: GoalStrategy[];
  tactics: GoalTactic[];
  review_every_hours: number | null;
  /**
   * The owner's explicit time limit for the whole goal as the planner read it (ISO 8601 duration from the goal's
   * start, or a date), and the host-resolved absolute time. Absent when the owner gave none. A finite goal with a
   * deadline may wait for its next work cycle up to — never past — this time (goal-deadline.ts).
   */
  deadline?: string | null;
  deadline_at?: string | null;
}

export type GoalShapeValidation =
  | { ok: true; plan: GoalShapePlan; notes: string[] }
  | { ok: false; reason: string };

// ── 오너 숫자(R3) ─────────────────────────────────────────────────────────────

export interface OwnerNumber { value: number; text: string }

const KO_UNITS: Record<string, number> = { "십": 10, "백": 100, "천": 1_000, "만": 10_000, "십만": 100_000, "백만": 1_000_000, "천만": 10_000_000, "억": 100_000_000, "조": 1_000_000_000_000 };
const EN_UNITS: Record<string, number> = { k: 1_000, thousand: 1_000, m: 1_000_000, mm: 1_000_000, million: 1_000_000, b: 1_000_000_000, bn: 1_000_000_000, billion: 1_000_000_000 };

/**
 * 오너 문장에 있는 수량을 모두 뽑는다: "1만"→10000, "10,000"→10000, "100만"/"백만"→1000000, "$10k"→10000, "1.5억"→150000000.
 * 모델 KR 목표값의 대조 집합이다. 문장을 해석하지 않고 숫자 모양만 본다.
 */
export function extractOwnerNumbers(text: string): OwnerNumber[] {
  const source = String(text ?? "");
  const out: OwnerNumber[] = [];
  const push = (value: number, raw: string) => {
    if (Number.isFinite(value) && value >= 0) out.push({ value, text: raw.trim() });
  };
  const numeric = /(\d+(?:[.,]\d+)*)\s*(십만|백만|천만|십|백|천|만|억|조|thousand|million|billion|bn|mm|k|m|b)?(?![a-z])/giu;
  for (const match of source.matchAll(numeric)) {
    const rawNumber = match[1]!;
    const unit = (match[2] ?? "").toLowerCase();
    const normalized = /,\d{3}(?:$|[.,])/.test(rawNumber) ? rawNumber.replace(/,/g, "") : rawNumber.replace(/,/g, ".");
    const base = Number(normalized);
    if (!Number.isFinite(base)) continue;
    const multiplier = KO_UNITS[unit] ?? EN_UNITS[unit] ?? 1;
    push(base * multiplier, match[0]);
    if (multiplier !== 1) push(base, rawNumber);
  }
  // 숫자 없이 쓴 한자어 단위: "백만", "천만", "일억" 등.
  const words = /(?<![\d가-힣])(일|이|삼|사|오|육|칠|팔|구|십)?(십만|백만|천만|억|조)(?![가-힣]*\d)/gu;
  const digit: Record<string, number> = { "일": 1, "이": 2, "삼": 3, "사": 4, "오": 5, "육": 6, "칠": 7, "팔": 8, "구": 9, "십": 10 };
  for (const match of source.matchAll(words)) {
    push((match[1] ? digit[match[1]]! : 1) * KO_UNITS[match[2]!]!, match[0]);
  }
  return out;
}

function ownerNumberFor(target: number, owner: readonly OwnerNumber[]): OwnerNumber | null {
  return owner.find((candidate) => Math.abs(candidate.value - target) <= Math.max(1e-9, Math.abs(target) * 1e-9)) ?? null;
}

/** ISO 기간(P30D, P1M, P2W, PT12H) 또는 날짜를 절대 시각으로. 못 읽으면 null. */
export function resolveGoalDeadline(deadline: string | null | undefined, startAtIso: string): string | null {
  if (!deadline || typeof deadline !== "string") return null;
  const start = Date.parse(startAtIso);
  if (!Number.isFinite(start)) return null;
  const trimmed = deadline.trim();
  const duration = /^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?)?$/i.exec(trimmed);
  if (duration && trimmed.length > 1 && trimmed.toUpperCase() !== "PT") {
    const [, y, mo, w, d, h] = duration;
    const at = new Date(start);
    if (y) at.setUTCFullYear(at.getUTCFullYear() + Number(y));
    if (mo) at.setUTCMonth(at.getUTCMonth() + Number(mo));
    const extraMs = (Number(w ?? 0) * 7 + Number(d ?? 0)) * 86_400_000 + Number(h ?? 0) * 3_600_000;
    const result = at.getTime() + extraMs;
    return result > start ? new Date(result).toISOString() : null;
  }
  const absolute = Date.parse(trimmed);
  return Number.isFinite(absolute) && absolute > start ? new Date(absolute).toISOString() : null;
}

// ── 파싱·검증 ────────────────────────────────────────────────────────────────

/** 모델 답에서 JSON 객체 하나를 꺼낸다(코드펜스 허용). 산문 해석은 하지 않는다. */
export function parseGoalShapeDraft(text: string | null | undefined): unknown {
  if (!text) return null;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const body = fenced ? fenced[1]! : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(body.slice(start, end + 1)); } catch { return null; }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
const str = (value: unknown, max: number = GOAL_SHAPE_LIMITS.text): string =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
const idOf = (value: unknown): string => {
  // Clipping a reference can redirect a report or edit to a different live node.
  const raw = typeof value === "string" ? value.trim() : "";
  return /^[A-Za-z][A-Za-z0-9_.-]{0,39}$/.test(raw) ? raw : "";
};
const finiteOrNull = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : typeof value === "string" && value.trim() && Number.isFinite(Number(value)) ? Number(value) : null;
const clampHours = (value: unknown, fallback: number): number => {
  const n = finiteOrNull(value);
  return n === null ? fallback : Math.min(GOAL_SHAPE_LIMITS.maxReviewHours * 4, Math.max(GOAL_SHAPE_LIMITS.minReviewHours, Math.round(n)));
};
const slug = (value: string): string =>
  value.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "kr";

// Check the bounded text without removing joiners inside real words or emoji.
function hasTacticText(text: string): boolean {
  return typeof text === "string" && /[^\s\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}\p{Cs}\u2800]/u.test(text);
}

// A legacy row without visible instructions can be replaced. Treating it
// as a corrupt dependency instead would also prevent that repair.
function hasTacticFields(t: GoalTactic): boolean {
  return hasTacticText(t.description) && hasTacticText(t.done_when);
}

function tacticsFrom(raw: unknown, notes: string[]): GoalTactic[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const tactics: GoalTactic[] = [];
  for (const item of raw) {
    if (!isRecord(item)) { notes.push("tactic_not_object"); continue; }
    const id = idOf(item.id);
    const description = str(item.description);
    const doneWhen = str(item.done_when);
    if (!id || seen.has(id)) {
      notes.push("tactic_id_invalid_or_duplicate");
      continue;
    }
    // R7: 완료 조건이 없는 것은 전술이 아니다.
    if (!description || !doneWhen) { notes.push("tactic_text_missing"); continue; }
    // Do not silently drop a seemingly supplied obligation from a new plan.
    if (!hasTacticText(description) || !hasTacticText(doneWhen)) { notes.push("tactic_text_invalid"); continue; }
    seen.add(id);
    tactics.push({ id, strategy_id: idOf(item.strategy_id) || null, description, done_when: doneWhen,
      kind: item.kind === "recurring" ? "recurring" : "one_off",
      ...parseTacticRequirements(repairTacticRequirements(item), notes, id, "initial") });
  }
  if (tactics.length > GOAL_SHAPE_LIMITS.tactics) notes.push("tactics_capped");
  return tactics.slice(0, GOAL_SHAPE_LIMITS.tactics);
}

const PREREQUISITE_BLOCKS: ReadonlyArray<GoalPrerequisite["blocks"][number]> = ["prepare", "local_write", "external_effect"];

/**
 * A model-written tactic draft carries optional prerequisite fields whose exact shape the host stores. A slip in one (an id one or two
 * characters over the 40 the pattern allows, a reference longer than 600 characters, a "met" with no reference, no `blocks`, a duplicate
 * label) used to reject the whole plan change or plan: the owner's DB shows three `goal_plan_op_invalid` refusals (10-16, 10-21, 10-25),
 * all three a prerequisite id of 41-42 characters, with a hint that never said which field. What the prerequisite means is kept:
 * a label is a label (cleaned, shortened, made unique); a "met" without a reference is "unknown" — which is what the readiness projection
 * already makes of every model-written "met" (projectGoalPlanReadiness: "a model-written reference is not a resolved host evidence
 * receipt"); no `blocks` blocks every work class that waits (the conservative reading). The repaired object is then read by the strict
 * readTacticRequirements, so what is stored is always the shape the store validates.
 */
export function repairTacticRequirements(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...raw };
  if (raw.depends_on !== undefined) {
    // Only normalize spelling and shorthand. The reader must see every
    // entry before deduplication or a malformed dependency can unlock work.
    const listed = Array.isArray(raw.depends_on) ? raw.depends_on : [raw.depends_on];
    out.depends_on = Array.from(listed, dep => typeof dep === "string" ? dep.trim() : dep);
  }
  // Leave malformed or overlong lists intact for rejection by the reader.
  if (Array.isArray(raw.prerequisites) && raw.prerequisites.length <= GOAL_SHAPE_LIMITS.tactics) {
    const taken = new Set<string>();
    const repaired: GoalPrerequisite[] = [];
    for (const item of raw.prerequisites) {
      if (!isRecord(item)) return out;
      const cleaned = (typeof item.id === "string" ? item.id : "").trim().replace(/[^A-Za-z0-9_.-]+/g, "_").replace(/^[^A-Za-z]+/, "").slice(0, 40);
      let id = cleaned || `prerequisite_${repaired.length + 1}`;
      for (let n = 2; taken.has(id); n += 1) id = `${(cleaned || "prerequisite").slice(0, 40 - String(n).length - 1)}_${n}`;
      taken.add(id);
      const refs = [...new Set((Array.isArray(item.evidence_refs) ? item.evidence_refs : []).filter((ref): ref is string => typeof ref === "string" && ref.trim().length > 0)
        .map((ref) => ref.trim().slice(0, 600)))].slice(0, GOAL_SHAPE_LIMITS.tactics);
      const stated = item.state === "met" || item.state === "unmet" ? item.state : "unknown";
      const blocks = [...new Set((Array.isArray(item.blocks) ? item.blocks : []).filter((kind): kind is GoalPrerequisite["blocks"][number] => PREREQUISITE_BLOCKS.includes(kind as never)))];
      repaired.push({ id, state: stated === "met" && !refs.length ? "unknown" : stated, evidence_refs: refs, blocks: blocks.length ? blocks : [...PREREQUISITE_BLOCKS] });
    }
    out.prerequisites = repaired;
  }
  return out;
}

/** Typed fields only. Invalid persisted fields remain explicitly unknown in the live projection. */
export function readTacticRequirements(raw: Record<string, unknown>, notes: string[], id: string): Pick<GoalTactic, "depends_on" | "prerequisites"> {
  return parseTacticRequirements(raw, notes, id, "strict");
}

function parseTacticRequirements(raw: Record<string, unknown>, notes: string[], id: string, stage: "initial" | "strict"): Pick<GoalTactic, "depends_on" | "prerequisites"> {
  const out: Pick<GoalTactic, "depends_on" | "prerequisites"> = {};
  if (raw.depends_on !== undefined) {
    if (!Array.isArray(raw.depends_on) || (stage === "strict" && raw.depends_on.length > GOAL_SHAPE_LIMITS.tactics)
        || raw.depends_on.some(dep => typeof dep !== "string" || !idOf(dep) || idOf(dep) !== dep)) notes.push(`prerequisites_invalid:${id}`);
    else out.depends_on = [...new Set(raw.depends_on as string[])];
  }
  if (raw.prerequisites !== undefined) {
    if (!Array.isArray(raw.prerequisites) || raw.prerequisites.length > GOAL_SHAPE_LIMITS.tactics) notes.push(`prerequisites_invalid:${id}`);
    else {
      out.prerequisites = [];
      const seen = new Set<string>();
      for (const value of raw.prerequisites) {
        if (!isRecord(value) || !idOf(value.id) || idOf(value.id) !== value.id || seen.has(String(value.id)) || typeof value.state !== "string" || !["met", "unmet", "unknown"].includes(value.state)
          || !Array.isArray(value.evidence_refs) || value.evidence_refs.length > GOAL_SHAPE_LIMITS.tactics || value.evidence_refs.some(ref => typeof ref !== "string" || !ref.trim() || ref.length > 600)
          || (value.state === "met" && !value.evidence_refs.length)
          || !Array.isArray(value.blocks) || !value.blocks.length || value.blocks.length > 3 || value.blocks.some(kind => typeof kind !== "string" || !["prepare", "local_write", "external_effect"].includes(kind))) {
          notes.push(`prerequisites_invalid:${id}`); continue;
        }
        seen.add(String(value.id));
        out.prerequisites.push({ id: String(value.id), state: value.state as GoalPrerequisite["state"], evidence_refs: [...new Set(value.evidence_refs as string[])], blocks: [...new Set(value.blocks as GoalPrerequisite["blocks"])] });
      }
    }
  }
  return out;
}

// Match the live edit path: exact spelling wins, otherwise require a unique
// spelling. Index declarations before filtering so a discarded node cannot
// silently redirect its dependents to a similarly named sibling.
function draftReferences(raw: unknown) {
  const exact = new Set<string>();
  const folded = new Map<string, string | null>();
  for (const item of Array.isArray(raw) ? raw : []) {
    const id = isRecord(item) && idOf(item.id);
    if (!id || exact.has(id)) continue;
    exact.add(id);
    const key = id.toLowerCase();
    folded.set(key, folded.has(key) ? null : id);
  }
  return (ref: string) => exact.has(ref) ? ref : folded.get(ref.toLowerCase());
}

/**
 * "Do this after that" between the plan's own tactics. An edge to a tactic the plan does not have can never be met (the readiness
 * projection reads a missing dependency as unknown, which holds the tactic's writes for ever), and an edge that closes a cycle can never
 * be met either; both used to reject the whole plan. Dropping the edge keeps the plan and the rest of its order; a tactic left with
 * no readable edge says nothing about order (absent) instead of claiming independence.
 */
export function repairTacticDependencies(tactics: GoalTactic[], notes: string[]): void {
  const byId = new Map(tactics.map((tactic) => [tactic.id, tactic]));
  for (const tactic of tactics) {
    if (!tactic.depends_on) continue;
    const kept = tactic.depends_on.filter((dep) => dep !== tactic.id && byId.has(dep));
    if (kept.length === tactic.depends_on.length) continue;
    notes.push(`tactic_dependency_dropped:${tactic.id}`);
    if (kept.length || tactic.depends_on.length === 0) tactic.depends_on = kept; else delete tactic.depends_on;
  }
  const state = new Map<string, 1 | 2>();
  const visit = (id: string): void => {
    state.set(id, 1);
    const node = byId.get(id)!;
    if (node.depends_on) {
      const kept = node.depends_on.filter((dep) => {
        const seen = state.get(dep);
        if (seen === 1) { notes.push(`tactic_dependency_cycle_broken:${id}->${dep}`); return false; }
        if (seen === undefined) visit(dep);
        return true;
      });
      if (kept.length !== node.depends_on.length) { if (kept.length) node.depends_on = kept; else delete node.depends_on; }
    }
    state.set(id, 2);
  };
  for (const tactic of tactics) if (!state.has(tactic.id)) visit(tactic.id);
}

export function validateTacticDependencies(tactics: readonly GoalTactic[]): string | null {
  const byId = new Map(tactics.map(t => [t.id, t]));
  const visiting = new Set<string>(); const visited = new Set<string>();
  const walk = (id: string): string | null => {
    if (visiting.has(id)) return "tactic_dependency_cycle";
    if (visited.has(id)) return null;
    visiting.add(id);
    for (const dep of byId.get(id)?.depends_on ?? []) {
      if (!byId.has(dep)) return "tactic_dependency_missing";
      const error = walk(dep); if (error) return error;
    }
    visiting.delete(id); visited.add(id); return null;
  };
  for (const tactic of tactics) { const error = walk(tactic.id); if (error) return error; }
  return null;
}

/**
 * 모델 답을 검증한다. 고치지 않고 **받거나 줄이거나 강등**한다. 줄이거나 강등한 이유는 notes 에 남는다.
 * ownerText 는 오너가 쓴 원문(목표 원 요청 + 개정 문장). createdAtIso 는 기한 계산 기준.
 */
export function validateGoalShape(raw: unknown, ownerText: string, createdAtIso: string): GoalShapeValidation {
  if (!isRecord(raw)) return { ok: false, reason: "shape_not_object" };
  const notes: string[] = [];
  const declared = raw.shape;
  if (!GOAL_SHAPE_KINDS.includes(declared as GoalShapeKind)) return { ok: false, reason: "shape_invalid" };
  const nature = PROBLEM_NATURES.includes(raw.problem_nature as ProblemNature) ? raw.problem_nature as ProblemNature : null;
  if (!nature) return { ok: false, reason: "problem_nature_invalid" };
  const rationale = str(raw.rationale);
  if (!rationale) return { ok: false, reason: "rationale_required" };
  let shape = declared as GoalShapeKind;
  const tactics = tacticsFrom(raw.tactics, notes);
  if (notes.some(note => note.startsWith("prerequisites_invalid:"))) return { ok: false, reason: "prerequisites_invalid" };
  if (notes.includes("tactic_text_invalid")) return { ok: false, reason: "tactic_text_invalid" };
  if (!tactics.length) return { ok: false, reason: "tactics_required" };
  // Dropping a declaration would let dependency repair remove a required step.
  if (notes.includes("tactic_not_object")) return { ok: false, reason: "tactic_not_object" };
  if (notes.includes("tactic_id_invalid_or_duplicate")) return { ok: false, reason: "tactic_id_invalid_or_duplicate" };

  let mission: GoalMission | null = null;
  let strategies: GoalStrategy[] = [];
  let reviewEveryHours: number | null = null;

  if (shape === "mission_tree") {
    const m = isRecord(raw.mission) ? raw.mission : null;
    const objective = str(m?.objective);
    const diagnosis = str(m?.diagnosis);
    // R4: 진단 없는 트리는 소망 목록이다.
    if (!m || !objective || !diagnosis) {
      notes.push("tree_downgraded_missing_diagnosis_or_objective");
      shape = "tactic_list";
    } else {
      const owner = extractOwnerNumbers(ownerText);
      const krs: GoalKeyResult[] = [];
      const krIds = new Set<string>();
      for (const item of Array.isArray(m.key_results) ? m.key_results : []) {
        if (!isRecord(item)) continue;
        const metric = str(item.metric, GOAL_SHAPE_LIMITS.shortText);
        const target = finiteOrNull(item.target);
        if (!metric || target === null) { notes.push("kr_incomplete_dropped"); continue; }
        const matched = ownerNumberFor(target, owner);
        // R3: 오너가 준 숫자가 아니면 KR 이 아니다.
        if (!matched) { notes.push(`kr_number_not_in_owner_text:${metric}`); continue; }
        let id = slug(metric);
        while (krIds.has(id)) id = `${id}_2`;
        krIds.add(id);
        const deadline = str(item.deadline, 40) || null;
        if (deadline && !resolveGoalDeadline(deadline, createdAtIso)) return { ok: false, reason: "kr_deadline_unreadable" };
        const baseline = finiteOrNull(item.baseline);
        krs.push({ id, metric, target, unit: str(item.unit, 40), target_text: matched.text, deadline,
          deadline_at: resolveGoalDeadline(deadline, createdAtIso), baseline });
      }
      const boundaries: GoalBoundary[] = [];
      const ownerFlat = ownerText.replace(/\s+/g, " ");
      for (const item of Array.isArray(m.boundaries) ? m.boundaries : []) {
        if (!isRecord(item)) continue;
        const text = str(item.text, GOAL_SHAPE_LIMITS.shortText);
        if (!text) continue;
        if (item.source === "owner") {
          const quote = str(item.quote, GOAL_SHAPE_LIMITS.shortText);
          // R5: 오너 경계는 원문 인용이어야 한다.
          if (quote && ownerFlat.includes(quote)) boundaries.push({ text, source: "owner", quote });
          else notes.push("boundary_owner_quote_not_found");
        } else if (item.source === "platform_rule") {
          const ruleRef = str(item.rule_ref, GOAL_SHAPE_LIMITS.shortText);
          // R5: 플랫폼 규정은 출처가 있어야 하고, 숫자 상한은 오너만 줄 수 있다.
          if (!ruleRef) notes.push("boundary_platform_rule_ref_missing");
          else if (/\d/.test(text)) notes.push("boundary_platform_rule_numeric_limit_dropped");
          else boundaries.push({ text, source: "platform_rule", rule_ref: ruleRef });
        } else {
          notes.push("boundary_source_invalid");
        }
      }
      const krMetricToId = new Map(krs.map((kr) => [kr.metric.toLowerCase(), kr.id]));
      const seen = new Set<string>();
      for (const item of Array.isArray(raw.strategies) ? raw.strategies : []) {
        if (!isRecord(item)) continue;
        const id = idOf(item.id);
        const hypothesis = str(item.hypothesis);
        if (!id || seen.has(id) || !hypothesis) { notes.push("strategy_invalid_dropped"); continue; }
        seen.add(id);
        const serves = (Array.isArray(item.serves_krs) ? item.serves_krs : [])
          .map((ref) => str(ref, GOAL_SHAPE_LIMITS.shortText))
          .map((ref) => krIds.has(ref) ? ref : krMetricToId.get(ref.toLowerCase()) ?? (krIds.has(slug(ref)) ? slug(ref) : ""))
          .filter((ref): ref is string => Boolean(ref) && krIds.has(ref));
        const budget = isRecord(item.budget) ? item.budget : {};
        const perDay = finiteOrNull(budget.actions_per_day ?? item.actions_per_day);
        strategies.push({ id, hypothesis, serves_krs: [...new Set(serves)], kpi: str(item.kpi, GOAL_SHAPE_LIMITS.shortText),
          actions_per_day: perDay !== null && perDay > 0 ? Math.min(1_000, Math.round(perDay)) : null,
          timebox_hours: clampHours(item.timebox_hours, GOAL_SHAPE_LIMITS.defaultTimeboxHours),
          observation_window_hours: clampHours(item.observation_window_hours, GOAL_SHAPE_LIMITS.defaultTimeboxHours),
          priority: strategies.length });
      }
      if (strategies.length > GOAL_SHAPE_LIMITS.strategies) notes.push("strategies_capped");
      strategies = strategies.slice(0, GOAL_SHAPE_LIMITS.strategies);
      const strategyIds = new Set(strategies.map((strategy) => strategy.id));
      let strategyRef: ReturnType<typeof draftReferences> | undefined;
      for (const tactic of tactics) {
        if (!tactic.strategy_id || strategyIds.has(tactic.strategy_id)) continue;
        strategyRef ??= draftReferences(raw.strategies);
        const match = strategyRef(tactic.strategy_id);
        if (match === null) return { ok: false, reason: "strategy_reference_ambiguous" };
        if (match && strategyIds.has(match)) {
          tactic.strategy_id = match;
          notes.push(`strategy_reference_normalized:${tactic.id}`);
        }
      }
      // R4: With no links, retain all work as a list. With partial links,
      // replan instead of losing a task or guessing which strategy pays for it.
      const linked = tactics.filter((t) => t.strategy_id && strategyIds.has(t.strategy_id)).length;
      if (!linked) {
        notes.push(!strategies.length ? "tree_downgraded_no_strategy" : "tree_downgraded_no_tactic_cites_a_strategy");
        shape = "tactic_list";
        strategies = [];
      } else {
        if (linked !== tactics.length) return { ok: false, reason: "strategy_reference_missing" };
        const cited = new Set(tactics.map((tactic) => tactic.strategy_id));
        const empty = strategies.filter((strategy) => !cited.has(strategy.id));
        if (empty.length) notes.push(`strategy_without_tactic_dropped:${empty.map((s) => s.id).join(",")}`);
        strategies = strategies.filter((strategy) => cited.has(strategy.id)).map((strategy, index) => ({ ...strategy, priority: index }));
        // The draft schema carries no count cap; the host keeps the first N and says so.
        if (krs.length > GOAL_SHAPE_LIMITS.keyResults) notes.push("key_results_capped");
        if (boundaries.length > GOAL_SHAPE_LIMITS.boundaries) notes.push("boundaries_capped");
        mission = { objective, diagnosis, key_results: krs.slice(0, GOAL_SHAPE_LIMITS.keyResults),
          boundaries: boundaries.slice(0, GOAL_SHAPE_LIMITS.boundaries) };
        const review = finiteOrNull(raw.review_every_hours);
        reviewEveryHours = review === null ? GOAL_SHAPE_LIMITS.defaultReviewHours
          : Math.min(GOAL_SHAPE_LIMITS.maxReviewHours, Math.max(GOAL_SHAPE_LIMITS.minReviewHours, Math.round(review)));
      }
    }
  }
  if (shape !== "mission_tree") {
    if (raw.mission || (Array.isArray(raw.strategies) && raw.strategies.length && declared !== "mission_tree")) notes.push("non_tree_mission_or_strategies_ignored");
    for (const tactic of tactics) tactic.strategy_id = null;
    if (shape === "single_tactic" && tactics.length > 1) { notes.push("single_with_many_tactics_recorded_as_list"); shape = "tactic_list"; }
    if (shape === "tactic_list" && tactics.length === 1) { notes.push("list_with_one_tactic_recorded_as_single"); shape = "single_tactic"; }
  }
  let tacticRef: ReturnType<typeof draftReferences> | undefined;
  const retained = new Set(tactics.map((tactic) => tactic.id));
  // Keep the legacy repair for unknown, self and cyclic edges. Insert new
  // matches afterwards so a new cycle cannot delete an exact prerequisite.
  const resolved = new Map<GoalTactic, { order: Set<string>; exact: Set<string> }>();
  for (const tactic of tactics) {
    if (!tactic.depends_on?.some((ref) => !retained.has(ref))) continue;
    tacticRef ??= draftReferences(raw.tactics);
    const deps = new Set<string>();
    let changed = false;
    for (const ref of tactic.depends_on) {
      const match = tacticRef(ref);
      if (match === null) return { ok: false, reason: "tactic_dependency_ambiguous" };
      if (!match || match === tactic.id) continue;
      if (!retained.has(match)) return { ok: false, reason: "tactic_dependency_missing" };
      deps.add(match);
      if (match !== ref) changed = true;
    }
    if (changed) {
      tactic.depends_on = tactic.depends_on.filter((ref) => retained.has(ref));
      resolved.set(tactic, { order: deps, exact: new Set(tactic.depends_on) });
      notes.push(`tactic_dependency_normalized:${tactic.id}`);
    }
  }
  repairTacticDependencies(tactics, notes);
  for (const [tactic, { order, exact }] of resolved) {
    // Do not resurrect an exact edge removed by cycle repair.
    const kept = [...order].filter((id) => !exact.has(id) || tactic.depends_on?.includes(id));
    if (kept.length) tactic.depends_on = kept; else delete tactic.depends_on;
  }
  if (tactics.some(t => (t.depends_on?.length ?? 0) > GOAL_SHAPE_LIMITS.tactics)) return { ok: false, reason: "prerequisites_invalid" };
  const dependencyError = validateTacticDependencies(tactics);
  if (dependencyError) return { ok: false, reason: dependencyError };
  // Preserve specific dependency errors above, but never accept a partial plan
  // when an omitted step has no dependents to expose the missing obligation.
  if (notes.includes("tactic_text_missing")) return { ok: false, reason: "tactic_text_invalid" };
  if (NATURE_SHAPE[nature] !== shape) notes.push(`nature_shape_mismatch:${nature}->${shape}`);
  // The planner reads the owner's time limit; the host only resolves and bounds it (never a keyword guess).
  const goalDeadline = str(raw.deadline, 40) || null;
  // The owner's deadline is kept however far away it is (owner 2026-10-12: no arbitrary caps on user intent; a
  // deadline over 400 days used to be dropped as goal_deadline_out_of_range).
  const goalDeadlineAt = resolveGoalDeadline(goalDeadline, createdAtIso);
  if (goalDeadline && !goalDeadlineAt) return { ok: false, reason: "goal_deadline_unreadable" };
  return { ok: true, notes, plan: {
    schemaVersion: GOAL_SHAPE_SCHEMA, shape, problem_nature: nature, rationale,
    mission, strategies, tactics, review_every_hours: shape === "mission_tree" ? reviewEveryHours : null,
    ...(goalDeadlineAt ? { deadline: goalDeadline, deadline_at: goalDeadlineAt } : {}),
  } };
}

/** 판단 실패 시의 결정적 폴백: 목표 전체를 하나의 전술로. 다음 턴 시작에 다시 판단한다(목표를 막지 않는다). */
export function fallbackGoalShape(objective: string): GoalShapePlan {
  return {
    schemaVersion: GOAL_SHAPE_SCHEMA,
    shape: "single_tactic",
    problem_nature: "clear",
    rationale: "Host fallback: the shape judgment was unavailable, so the whole goal is one tactic until it is re-judged.",
    mission: null,
    strategies: [],
    tactics: [{ id: "t1", strategy_id: null, description: str(objective) || "Complete the goal.",
      done_when: "Every acceptance criterion of the goal is met with evidence.", kind: "one_off" }],
    review_every_hours: null,
  };
}

// ── 살아 있는 계획(저장소 읽기 모델) ─────────────────────────────────────────

export type PlanNodeStatus = "proposed" | "active" | "done" | "retired";

export interface LiveTactic extends GoalTactic {
  requirementsInvalid?: boolean;
  status: PlanNodeStatus;
  ord: number;
  runs: number;
  /** Plan-local sequence of the last evidenced recurring pass. Older plans only have runs. */
  lastPassOrder?: number;
  /** Scheduled time of the last resource wait cleared by an evidenced recurring pass. */
  resolvedRetryAtMs?: number;
  failures: number;
  evidence: string | null;
  /** 지속 정책이 고른 다음 수의 안내(없으면 null). */
  guidance: { move: string; cause: string; at: string | null; boundary: string | null;
    /** This pass has already retried the same busy resource. */
    repeatedBusy?: boolean;
    /** switch_tool chosen by the AGI unblocker: the installed alternative path the next turn must use. */
    path?: string | null } | null;
  /** retry_backoff 로 미룬 시각. 이 전에는 다른 전술이 있으면 고르지 않는다. */
  deferredUntil: string | null;
  /**
   * The owner paused this branch in the goal panel (explicit; never inferred from time or a wait). A paused tactic
   * is not dispatched and stays an open leaf of the roll-up, so the goal is not achieved around it.
   */
  ownerPaused?: boolean;
}

export interface LiveStrategy extends GoalStrategy {
  status: PlanNodeStatus;
  activatedAt: string;
  /** The owner paused this strategy and every sub-goal under it (goal panel). */
  ownerPaused?: boolean;
}

export interface LiveGoalPlan {
  goalId: string;
  revision: number;
  planSeq: number;
  /** Exact host content identity; never a wake digest. */
  mutationIdentity?: string;
  /** Durable observed ledger record; bookkeeping may advance without meaningful world change. */
  observationCursor?: string;
  /** Advisory choice from the most recent accepted completion on this exact plan. */
  predictedTacticId?: string;
  // A tie-breaker among due retries only. Never an assignment or a wake time.
  retryPreferenceId?: string;
  shape: GoalShapeKind;
  problem_nature: ProblemNature;
  rationale: string;
  fallback: boolean;
  mission: GoalMission | null;
  strategies: LiveStrategy[];
  tactics: LiveTactic[];
  review_every_hours: number | null;
  createdAt: string;
  /** Goal deadline: the plan's own deadline, else the earliest key-result deadline. Null when none. */
  deadline_at: string | null;
}

export interface GoalPlanDecisionRowInput { kind: string; plan_seq: number; payload_json: string; created_at: string }
export interface GoalPlanNodeRowInput { node_id: string; kind: string; parent_id: string | null; status: PlanNodeStatus; ord: number; payload_json: string }

function safeRecord(value: string): Record<string, unknown> {
  try { const parsed = JSON.parse(value); return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}; }
  catch { return {}; }
}

/** The plan's own goal deadline, else the earliest key-result deadline (both host-resolved at shaping time). */
function goalPlanDeadlineAt(plan: GoalShapePlan, mission: LiveGoalPlan["mission"]): string | null {
  const own = typeof plan.deadline_at === "string" && Number.isFinite(Date.parse(plan.deadline_at)) ? plan.deadline_at : null;
  if (own) return own;
  const krs = (mission?.key_results ?? []).map((kr) => kr.deadline_at).filter((at): at is string => typeof at === "string" && Number.isFinite(Date.parse(at)));
  return krs.length ? krs.sort((a, b) => Date.parse(a) - Date.parse(b))[0] : null;
}

/**
 * The live plan from its ledger rows (the latest shape decision of a revision and that plan_seq's nodes). Pure: the
 * store (electron/store/goal-plans.ts readGoalPlan) and read-only replays of a real store share this one mapping.
 */
export function liveGoalPlanFromRows(goalId: string, revision: number, decision: GoalPlanDecisionRowInput, nodes: readonly GoalPlanNodeRowInput[]): LiveGoalPlan | null {
  const plan = safeRecord(decision.payload_json).plan as GoalShapePlan | undefined;
  if (!plan) return null;
  const ordered = [...nodes].sort((a, b) => a.ord - b.ord);
  const missionRow = ordered.find((node) => node.kind === "mission");
  const mission = missionRow ? safeRecord(missionRow.payload_json) as unknown as LiveGoalPlan["mission"] : null;
  const strategies: LiveStrategy[] = ordered.filter((node) => node.kind === "strategy").map((node) => {
    const p = safeRecord(node.payload_json) as unknown as LiveStrategy;
    return { ...p, id: node.node_id, status: node.status, priority: node.ord, activatedAt: String(p.activatedAt ?? decision.created_at),
      ownerPaused: (p as { ownerPaused?: unknown }).ownerPaused === true };
  });
  const tactics: LiveTactic[] = ordered.filter((node) => node.kind === "tactic").map((node) => {
    const p = safeRecord(node.payload_json);
    const notes: string[] = [];
    const requirements = readTacticRequirements(p, notes, node.node_id);
    try { if (!isRecord(JSON.parse(node.payload_json))) notes.push("payload_invalid"); } catch { notes.push("payload_invalid"); }
    return { ...requirements, requirementsInvalid: notes.length > 0, id: node.node_id, strategy_id: node.parent_id, description: String(p.description ?? ""), done_when: String(p.done_when ?? ""),
      kind: p.kind === "recurring" ? "recurring" : "one_off", status: node.status, ord: node.ord,
      ...(typeof p.lastPassOrder === "number" && Number.isSafeInteger(p.lastPassOrder) && p.lastPassOrder > 0
        && { lastPassOrder: p.lastPassOrder }),
      ...(p.kind === "recurring" && typeof p.resolvedRetryAtMs === "number" &&
        Number.isSafeInteger(p.resolvedRetryAtMs) && p.resolvedRetryAtMs > 0 &&
        { resolvedRetryAtMs: p.resolvedRetryAtMs }),
      runs: Number(p.runs ?? 0) || 0, failures: Number(p.failures ?? 0) || 0, evidence: hasEvidenceText(p.evidence) ? p.evidence : null,
      guidance: (p.guidance && typeof p.guidance === "object" ? p.guidance : null) as LiveTactic["guidance"],
      deferredUntil: typeof p.deferredUntil === "string" ? p.deferredUntil : null,
      ownerPaused: p.ownerPaused === true };
  });
  // Owner completion covers the children present at that edit. A later addition
  // needs a live parent for selection and splitting, including in saved plans.
  // Derive this on read so earlier receipts and independent owner pauses survive.
  for (const strategy of strategies) {
    if (strategy.status === "done" && tactics.some(t => t.strategy_id === strategy.id && t.status === "active")) {
      strategy.status = "active";
    }
  }
  return {
    goalId, revision, planSeq: decision.plan_seq, shape: plan.shape, problem_nature: plan.problem_nature, rationale: plan.rationale,
    fallback: decision.kind === "shape_fallback",
    mission, strategies, tactics, review_every_hours: plan.review_every_hours, createdAt: decision.created_at,
    deadline_at: goalPlanDeadlineAt(plan, mission),
  };
}

/**
 * 트리에서 처음 활성으로 두는 전략 — 계획자가 낸 전략 전부(오너 2026-09-25: 개수 하드코딩 금지).
 * 예전엔 앞의 3개만 active 였다. 몇 개의 가설을 동시에 돌릴지는 계획자의 판단이고, 상한은
 * GOAL_SHAPE_LIMITS.strategies(정책) 가 이미 건다. 리뷰가 retire 로 줄인다.
 */
export const INITIAL_ACTIVE_STRATEGIES = GOAL_SHAPE_LIMITS.strategies;

/** A resource wait expires by clock, without a plan mutation. Other holds
 * (including a repeated owner boundary on backoff) still need resolution. */
export function resourceRetryDue(tactic: LiveTactic, nowMs: number): boolean {
  const g = tactic.guidance;
  return g?.move === "retry_backoff" && g.cause === "resource_busy" && g.boundary === null
    && !!tactic.deferredUntil && g.at === tactic.deferredUntil && Date.parse(g.at) <= nowMs;
}

export function canPredictTactic(tactic: LiveTactic, branch: PlanBranchReadiness | undefined, nowMs: number): boolean {
  // A missing tool, a refusal or a self-hold can leave a finite task ready for a new plan.
  // After a refusal the ladder's "replan" asks for a different way (the refused call stays refused, its guidance says so); leaving the
  // task out instead meant a routine repeat was named every round and the task never came back.
  // Never infer readiness from an uncertain outcome or conflicting wait.
  const g = tactic.guidance;
  const replan = tactic.kind === "one_off" && tactic.failures > 0 && g?.move === "replan"
    && (g.cause === "tool_missing" || g.cause === "tool_refused" || g.cause === "self_hold")
    && g.at === null && g.boundary === null && tactic.deferredUntil === null;
  return tactic.status === "active" && (!g || replan || resourceRetryDue(tactic, nowMs)) && (startsWithPrerequisiteCheck(tactic, branch)
    || branch?.workClasses.length === 4 && (branch.prerequisiteState === "met" || branch.prerequisiteSource === "legacy_unknown"));
}

/**
 * A task whose only open point is a prerequisite nobody has looked at yet (a phone to test with, access to another product).
 * No other step looks at it, so looking is this task's own first move: it is startable, and only the work the prerequisite blocks stays
 * held. Without this such a task lost to every routine repeat for good (a goal ran 34 repeats while its benchmark and its test
 * phase had 0 runs). A prerequisite that blocks preparation or local work, an unmet one, or any other reason keeps the task waiting.
 */
export function startsWithPrerequisiteCheck(tactic: LiveTactic, branch: PlanBranchReadiness | undefined): boolean {
  return !!branch?.inspectable && branch.prerequisiteSource === "declared"
    && branch.reasonCodes.length > 0
    && branch.reasonCodes.every(code => code === "prerequisite_unknown" || code === "prerequisite_evidence_unverified")
    && (["observe", "prepare", "local_write"] as const).every(kind => branch.workClasses.includes(kind));
}

// Recheck an existing result without dispatching the original action again.
// Standard dependency, deadline, strategy and owner holds still apply.
export function canRestoreEvidence(t: LiveTactic, branch: PlanBranchReadiness | undefined): boolean {
  return t.status === "done" && !t.evidence?.trim() && !t.guidance && !t.deferredUntil
    && !!branch && branch.reasonCodes.every(code => code === "node_done" || code === "prerequisites_legacy_unknown");
}

/**
 * A recurring task in a mission tree never becomes "done", so a step planned after it would wait for good (a release step that followed four
 * "fix and repeat" steps could never open). One pass with evidence opens it; the later step still proves its own done_when.
 * A repeat that is blocked or waiting right now holds it again.
 */
export function releasesAfterPass(plan: Pick<LiveGoalPlan, "shape">, tactic: LiveTactic): boolean {
  return plan.shape === "mission_tree" && tactic.status === "active" && recurringPassOrder(tactic) > 0 && !tactic.guidance && !tactic.deferredUntil;
}

/**
 * Every step of a mission tree has run and left evidence: one-off steps are done, repeats have passed at least once and none is blocked, waiting
 * or paused. Then the acceptance criteria decide, not another round of repeats. Without this such a goal could only go round (a release
 * step would run again and again) and never reached its final check. A plan that works toward numbers (key results, actions per day)
 * repeats on purpose until they are met, so it is never covered here. Nor is one whose repeats run up to a date the owner named ("answer the
 * comments every day for two weeks"): one round of them is not the two weeks.
 */
export function missionCovered(plan: LiveGoalPlan, pending: ReadonlyMap<string, LiveTactic | undefined>): boolean {
  if (plan.shape !== "mission_tree" || (plan.mission?.key_results ?? []).length) return false;
  const live = plan.tactics.filter(t => t.status !== "retired");
  const strategies = plan.strategies.filter(s => s.status !== "retired");
  if (!live.length || strategies.some(s => s.ownerPaused || s.actions_per_day)) return false;
  if (plan.deadline_at && live.some(t => t.kind === "recurring")) return false;
  return live.every(t => !t.ownerPaused && !pending.has(t.id) && (t.status === "done" ? !!t.evidence?.trim() : releasesAfterPass(plan, t)));
}

/**
 * The steps that count as confirmed, one number for every place that shows it (the goal panel, the goal line over the message box, the phone):
 * done with evidence, or a repeat that has passed at least once and is not blocked or paused; in both cases not waiting for the result of another
 * step. A repeat never becomes "done", so counting that word alone left a goal with repeats short of its end for good.
 */
export function confirmedTacticIds(plan: LiveGoalPlan, pending: ReadonlyMap<string, LiveTactic | undefined>): Set<string> {
  const paused = new Set(plan.strategies.filter(s => s.ownerPaused).map(s => s.id));
  const waiting = pausedDependents(plan);
  return new Set(plan.tactics.filter(t => t.status !== "retired" && !pending.has(t.id) && (t.status === "done" ? !!t.evidence?.trim()
    : !t.ownerPaused && !waiting.has(t.id) && !(t.strategy_id && paused.has(t.strategy_id)) && releasesAfterPass(plan, t))).map(t => t.id));
}

/** Preserve legacy ordering until each branch has reported once under the new policy. */
export function recurringPassOrder(tactic: LiveTactic): number {
  if (tactic.kind !== "recurring" || !tactic.evidence?.trim() || tactic.runs <= 0) return 0;
  return tactic.lastPassOrder ?? tactic.runs;
}

/** First paused input on each live dependency path. This is derived, never
 * persisted as another owner pause, so resuming the input releases its consumers. */
export function pausedDependents(plan: LiveGoalPlan): Map<string, LiveTactic> {
  if (!plan.tactics.some(t => t.ownerPaused) && !plan.strategies.some(s => s.ownerPaused)) return new Map();
  const strategies = new Set(plan.strategies.filter(s => s.ownerPaused && s.status !== "retired").map(s => s.id));
  const queue = plan.tactics.filter(t => (t.status === "active" || t.status === "proposed") &&
    (t.ownerPaused || (t.strategy_id !== null && strategies.has(t.strategy_id))));
  return dependentsOf(plan, queue);
}

/** Only a matching future reservation can delay consumers. This grants no
 * execution authority when it expires (see resourceRetryDue). */
export function pendingRetryAt(t: LiveTactic, nowMs: number): number | null {
  if (t.status !== "active" || t.guidance?.move !== "retry_backoff" ||
      !t.deferredUntil || t.guidance.at !== t.deferredUntil || t.guidance.boundary !== null) return null;
  const at = Date.parse(t.deferredUntil);
  return at > nowMs ? at : null;
}

export function retryDependents(plan: LiveGoalPlan, nowMs: number, includeRoot?: (t: LiveTactic) => boolean): Map<string, LiveTactic> {
  return dependentsOf(plan, plan.tactics.filter(t => pendingRetryAt(t, nowMs) !== null && (!includeRoot || includeRoot(t))));
}

function dependentsOf(plan: LiveGoalPlan, queue: LiveTactic[]): Map<string, LiveTactic> {
  const waiting = new Map<string, LiveTactic>();
  if (!queue.length) return waiting;
  const consumers = new Map<string, LiveTactic[]>();
  for (const t of plan.tactics) {
    if (t.status === "retired") continue;
    for (const id of t.depends_on ?? []) {
      if (!consumers.has(id)) consumers.set(id, []);
      consumers.get(id)!.push(t);
    }
  }
  const seen = new Set(queue.map(t => t.id));
  for (const input of queue) {
    for (const child of consumers.get(input.id) ?? []) {
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      waiting.set(child.id, waiting.get(input.id) ?? input);
      queue.push(child);
    }
  }
  return waiting;
}

/**
 * 다음에 실행할 전술을 고른다.
 * 단일=그 전술, 목록=순서상 첫 미완, 트리=활성 전략마다 첫 미완(우선순위 순). 계획의 일일 활동량은 실행 턴 수가 아니다.
 * 미룬(deferred) 전술은 다른 후보가 있으면 뒤로 간다. 경계 대기 전술도 마찬가지.
 */
export function selectActiveTactics(plan: LiveGoalPlan, input: { nowMs: number; limit?: number }): LiveTactic[] {
  return projectTacticSelection(plan, input).tactics;
}

/** Use one dependency walk for dispatch, prediction and explanations. Never
 * reuse this projection across edits or timer boundaries. */
export function projectTacticSelection(plan: LiveGoalPlan, input: { nowMs: number; limit?: number }) {
  const limit = Math.max(1, input.limit ?? 2);
  const { readiness, pending, nodes } = evaluateGoalPlan(plan, input);
  const byId = new Map(readiness.branches.map(branch => [branch.nodeId, branch]));
  const ordered = plan.tactics.filter(tactic => byId.get(tactic.id)?.inspectable)
    .sort((a, b) => a.ord - b.ord);
  // For independent mission branches only. A model may rank existing work,
  // never create an instruction, advance a dependency or override a hold.
  // Without a prediction prefer the branch unblocking more immediate work.
  const priority = new Map<string, number>();
  if (plan.shape === "mission_tree") {
    const done = new Set(plan.tactics.filter(t => t.status === "done" && t.evidence?.trim() || releasesAfterPass(plan, t)).map(t => t.id));
    for (const child of ordered) {
      const branch = byId.get(child.id)!;
      if (branch.reasonCodes.some(reason => reason !== "dependency_unmet")) continue;
      const pending = child.depends_on?.filter(id => !done.has(id));
      if (pending?.length !== 1) continue;
      const id = pending[0]!;
      priority.set(id, (priority.get(id) ?? 0) + 1);
    }
  }
  // Only an eligible hint can request an immediate repeat. A repeat
  // cannot earn an unblock bonus.
  // Count dependents for the unblock bonus above, but never dispatch them
  // beside their input in a different strategy. Keep transitive checks too.
  const available = ordered.filter(t => !pending.has(t.id));
  const ranks = new Map(available.map(t => {
    const branch = byId.get(t.id)!;
    const eligible = plan.shape === "mission_tree" && canPredictTactic(t, branch, input.nowMs);
    const lastPass = eligible ? recurringPassOrder(t) : 0;
    // A due resource retry still needs a new receipt, even if the previous
    // pass succeeded. Keep it behind new work but ahead of routine polling.
    // When several reservations expire together, give a first retry a chance
    // for one interval. A repeated check can still run immediately on its own.
    const dueAt = lastPass && t.deferredUntil && resourceRetryDue(t, input.nowMs)
      ? Date.parse(t.deferredUntil) : null;
    const repeatOrder = dueAt !== null ? 3 : 4;
    return [t.id, {
      // A task that opens with its own prerequisite check is as startable as a ready one (`met` still puts the ready one first).
      width: eligible && startsWithPrerequisiteCheck(t, branch) ? 4 : branch.workClasses.length,
      retryAt: pendingRetryAt(t, input.nowMs) ?? 0,
      // Honor eligible hints, then fresh work, finite replanning and finally repeat checks.
      order: !eligible ? 5 : t.id === plan.predictedTacticId ? 0 : lastPass ? repeatOrder : t.guidance?.move === "replan" ? 2 : 1,
      met: Number(branch.prerequisiteState === "met"),
      unlocks: eligible && t.kind !== "recurring" ? priority.get(t.id) ?? 0 : 0,
      preferredRetry: Number(dueAt !== null && t.id === plan.retryPreferenceId &&
        t.depends_on?.length === 0 && input.nowMs - dueAt < MIN_RETRY_DELAY_MS),
      recentRepeat: Number(dueAt !== null && t.guidance?.repeatedBusy === true
        && input.nowMs - dueAt < MIN_RETRY_DELAY_MS),
      dueAt: dueAt ?? 0,
      lastPass,
    }] as const;
  }));
  const reserved = (t: LiveTactic) => t.guidance?.cause === "resource_busy" && (ranks.get(t.id)?.retryAt ?? 0) > 0;
  const timersOnly = available.length > 0 && available.every(reserved);
  // A wake schedules a fresh readiness check, not an execution grant.
  // Do not sleep past a legacy reader just because a later one declares [].
  const byWake = timersOnly && available.every(t => byId.get(t.id)!.reasonCodes.every(
    code => code === "deferred" || code === "prerequisites_legacy_unknown"));
  const rank = (candidates: LiveTactic[]) => [...candidates].sort((a, b) => {
    const x = ranks.get(a.id)!, y = ranks.get(b.id)!;
    if (byWake && x.retryAt !== y.retryAt) return x.retryAt - y.retryAt;
    // A late addition need not catch up with every historical pass of its peers.
    return y.width - x.width || x.order - y.order || y.preferredRetry - x.preferredRetry || x.recentRepeat - y.recentRepeat
      || x.dueAt - y.dueAt || x.lastPass - y.lastPass
      || y.met - x.met || y.unlocks - x.unlocks || x.retryAt - y.retryAt || a.ord - b.ord;
  });
  let tactics: LiveTactic[];
  let predicted: LiveTactic | null = null;
  if (plan.shape === "mission_tree") {
    const picks: LiveTactic[] = [];
    const strategies = plan.strategies.filter((s) => s.status === "active" && !s.ownerPaused).sort((a, b) => a.priority - b.priority);
    for (const strategy of strategies) {
      // A context assignment does not prove a business action occurred. Counting it against
      // planned daily volume strands observation, preparation and failed attempts.
      const first = rank(available.filter((tactic) => tactic.strategy_id === strategy.id))[0];
      if (first) picks.push(first);
    }
    tactics = rank(picks).slice(0, limit);
    if (plan.mutationIdentity) {
      predicted = tactics.find(t => canPredictTactic(t, byId.get(t.id), input.nowMs)) ?? null;
    }
  } else {
    // Keep the first list item as the fallback. If every candidate is
    // waiting on a resource, check independent saved results before sleeping.
    tactics = rank(available).slice(0, 1);
  }
  // Before repeating routine work, inspect a missing result that is holding
  // up a consumer. A closed node never enters the executable candidates.
  let recheck: LiveTactic | null = null;
  const routineRepeat = predicted && recurringPassOrder(predicted) > 0 && predicted.id !== plan.predictedTacticId;
  // A finite plan can have only waiting consumers left. Their inputs
  // still need observation even when there is no recurring fallback.
  // An independent resource timer is not executable work. Keep its retry
  // reservation intact while inspecting saved results on unrelated branches.
  if (plan.shape !== "mission_tree" && available.length && !timersOnly) {
    return { tactics, readiness, pending, predicted };
  }
  const waitingOnly = plan.mutationIdentity && ordered.length > 0 && (!available.length || timersOnly);
  const delayed = timersOnly && pending.size ? retryDependents(plan, input.nowMs) : null;
  if ((routineRepeat || waitingOnly) && pending.size) {
    // The panel's pending map names only the first direct input. A completed
    // intermediate can itself depend on an unverified result. Visit each
    // completed input once, keeping nearer results and plan order first.
    const queue = ordered.filter(t => {
      if (!pending.has(t.id) || delayed?.has(t.id)) return false;
      if (routineRepeat) return true;
      // Do not wake a held or invalid plan just because its inputs are missing.
      return !t.guidance && !t.deferredUntil && byId.get(t.id)!.reasonCodes.every(
        code => code === "dependency_unknown" || code === "dependency_unmet");
    });
    const seen = new Set<string>();
    search: for (const consumer of queue) {
      for (const id of consumer.depends_on ?? []) {
        if (seen.has(id)) continue;
        seen.add(id);
        const node = nodes.get(id);
        const branch = byId.get(id);
        if (!node || node.status !== "done" || !branch) continue;
        if (canRestoreEvidence(node, branch)) {
          recheck = node;
          break search;
        }
        // Never follow an invalid edge, owner hold or deferred branch.
        if (pending.has(id) && !node.guidance && !node.deferredUntil &&
            branch.reasonCodes.every(code => code === "node_done" ||
              code === "dependency_unknown" || code === "dependency_unmet")) {
          queue.push(node);
        }
      }
    }
  }
  // A final result has no open consumer to request its proof. If only
  // reserved retries and their consumers remain, use the wait to check
  // unrelated results. A second blocker (including an unverified input)
  // keeps the consumer out of this exception.
  if (!recheck && plan.mutationIdentity && (routineRepeat || !ordered.length || timersOnly)) {
    const missing = plan.tactics.find(t => t.kind === "one_off" && canRestoreEvidence(t, byId.get(t.id)));
    if (missing) {
      // A routine repeat makes timersOnly false even while every finite
      // branch is reserved. Keep the repeat as fallback, without changing
      // retry order or delaying a fresh task or an explicitly requested pass.
      const waiting = delayed ?? (routineRepeat && pending.size && available.some(reserved)
        ? retryDependents(plan, input.nowMs) : null);
      const waitingForRetry = (t: LiveTactic): boolean => {
        if (!waiting?.has(t.id) || t.status !== "active" || t.guidance || t.deferredUntil) return false;
        const branch = byId.get(t.id);
        return !!branch?.inspectable && branch.reasonCodes.length === 1 && branch.reasonCodes[0] === "dependency_unmet";
      };
      if (plan.tactics.every(t => t.status === "done" || t.status === "retired"
          || (routineRepeat && t.kind === "recurring") || reserved(t) || waitingForRetry(t))) {
        recheck = missing;
      }
    }
  }
  // A waiting retry must not appear as fallback work in the dispatch prompt.
  return { tactics: recheck && timersOnly ? [] : tactics, readiness, pending, predicted, recheck };
}

export interface PlanBranchReadiness {
  nodeId: string;
  inspectable: boolean;
  workClasses: PlanWorkClass[];
  prerequisiteState: "met" | "unmet" | "unknown";
  prerequisiteSource: "declared" | "legacy_unknown" | "invalid";
  ownerHeld: boolean;
  reasonCodes: string[];
  evidenceRefs: string[];
  earliestUsefulAt: string | null;
}
export interface PlanReadiness {
  goalId: string; revision: number; planSeq: number;
  mutationIdentity: string | null;
  observationCursor: string | null;
  /** Canonical semantic value, deliberately independent of cursors and exact mutation identity. */
  materialDigest: string;
  branches: PlanBranchReadiness[];
}

/** Readiness narrows work classes; it grants no authority and never establishes Goal completion. */
export function projectGoalPlanReadiness(plan: LiveGoalPlan, input: { nowMs: number; observationCursor?: string | null }): PlanReadiness {
  return evaluateGoalPlan(plan, input).readiness;
}

function evaluateGoalPlan(plan: LiveGoalPlan, input: { nowMs: number; observationCursor?: string | null }) {
  const byId = new Map(plan.tactics.map(t => [t.id, t]));
  // The key also covers missing IDs, which have no input to display.
  const pending = new Map<string, LiveTactic | undefined>();
  // Memoized graph walks visit each node/edge once; dense historical DAGs must not enumerate paths on Main.
  const graphMemo = new Map<string, boolean>();
  const visiting = new Set<string>();
  const graphInvalid = (id: string): boolean => {
    if (graphMemo.has(id)) return graphMemo.get(id)!;
    const node = byId.get(id);
    if (!node || node.requirementsInvalid || visiting.has(id)) return true;
    visiting.add(id);
    const invalid = (node.depends_on ?? []).some(graphInvalid);
    visiting.delete(id); graphMemo.set(id, invalid); return invalid;
  };
  type Dependency = { state: "met" | "unmet" | "unknown"; refs: string[] };
  const dependencyMemo = new Map<string, Dependency>();
  const dependency = (id: string): Dependency => {
    const cached = dependencyMemo.get(id); if (cached) return cached;
    const node = byId.get(id);
    let result: Dependency;
    if (!node || !hasTacticFields(node) || graphInvalid(id) || node.status === "retired") result = { state: "unknown", refs: [] };
    else if (node.status !== "done" && !releasesAfterPass(plan, node)) result = { state: "unmet", refs: [] };
    else if (!node.evidence?.trim()) result = { state: "unknown", refs: [] };
    else {
      const parents = (node.depends_on ?? []).map(dependency);
      result = { state: parents.some(p => p.state === "unknown") ? "unknown" : parents.some(p => p.state === "unmet") ? "unmet" : "met",
        refs: [...new Set([`tactic:${id}`, node.evidence, ...parents.flatMap(p => p.refs)])] };
    }
    dependencyMemo.set(id, result); return result;
  };
  const branches = [...plan.tactics].sort((a, b) => a.id.localeCompare(b.id)).map((t): PlanBranchReadiness => {
    const strategy = plan.strategies.find(s => s.id === t.strategy_id);
    const ownerHeld = t.ownerPaused === true || strategy?.ownerPaused === true;
    const open = t.status === "active" || t.status === "proposed";
    const activeStrategy = !t.strategy_id || strategy?.status === "active";
    const inspectable = open && !ownerHeld && activeStrategy;
    const reasons: string[] = [];
    let work: PlanWorkClass[] = inspectable ? ["observe", "prepare", "local_write", "external_effect"] : [];
    const narrow = (blocked: readonly PlanWorkClass[]) => { work = work.filter(kind => !blocked.includes(kind)); };
    if (!open) reasons.push(`node_${t.status}`);
    if (ownerHeld) reasons.push("owner_paused");
    // Closing a strategy also closes its finite results. Keep those results
    // out of execution, but let the evidence check follow their dependency
    // chain without reopening the strategy or replaying the original work.
    const closedResult = strategy?.status === "done" && t.status === "done" && t.kind === "one_off";
    if (!activeStrategy && !closedResult) reasons.push(strategy ? "strategy_inactive" : "strategy_missing");
    const declared = t.depends_on !== undefined || t.prerequisites !== undefined;
    let state: PlanBranchReadiness["prerequisiteState"] = declared ? "met" : "unknown";
    const refs: string[] = [];
    if (!declared) reasons.push("prerequisites_legacy_unknown");
    const invalid = t.requirementsInvalid || graphInvalid(t.id);
    for (const dep of t.depends_on ?? []) {
      const { state: result, refs: inputs } = dependency(dep);
      refs.push(...inputs);
      if (result !== "met") {
        if (!pending.has(t.id)) pending.set(t.id, byId.get(dep));
        state = result === "unknown" || state === "unknown" ? "unknown" : "unmet";
        reasons.push(`dependency_${result}`);
        narrow(["local_write", "external_effect"]);
      }
    }
    for (const prerequisite of t.prerequisites ?? []) {
      refs.push(...prerequisite.evidence_refs);
      // A model-written reference is not a resolved host evidence receipt. Keep asserted met
      // predicates unknown until a host evidence resolver is supplied by a later disposition slice.
      const observedState = prerequisite.state === "met" ? "unknown" : prerequisite.state;
      state = observedState === "unknown" || state === "unknown" ? "unknown" : "unmet";
      reasons.push(prerequisite.state === "met" ? "prerequisite_evidence_unverified" : `prerequisite_${observedState}`);
      narrow(prerequisite.blocks);
    }
    if (!hasTacticFields(t)) { state = "unknown"; reasons.push("tactic_text_invalid"); narrow(["local_write", "external_effect"]); }
    if (invalid) { state = "unknown"; reasons.push("prerequisites_invalid"); narrow(["local_write", "external_effect"]); }
    const deferred = t.deferredUntil ? Date.parse(t.deferredUntil) : NaN;
    const earliestUsefulAt = Number.isFinite(deferred) && deferred > input.nowMs ? new Date(deferred).toISOString() : null;
    if (earliestUsefulAt) { reasons.push("deferred"); narrow(["local_write", "external_effect"]); }
    if (t.deferredUntil && !Number.isFinite(deferred)) { reasons.push("deferred_invalid"); narrow(["local_write", "external_effect"]); }
    if (t.guidance?.move === "escalate_boundary") { reasons.push("boundary_hold"); narrow(["local_write", "external_effect"]); }
    if (t.guidance?.move === "observe" || t.guidance?.cause === "effect_uncertain") { reasons.push("effect_observation_required"); narrow(["external_effect"]); }
    if (plan.deadline_at && Date.parse(plan.deadline_at) <= input.nowMs) { reasons.push("deadline_reached"); narrow(["prepare", "local_write", "external_effect"]); }
    return { nodeId: t.id, inspectable, workClasses: work, prerequisiteState: state,
      prerequisiteSource: invalid ? "invalid" : declared ? "declared" : "legacy_unknown", ownerHeld,
      reasonCodes: [...new Set(reasons)].sort(), evidenceRefs: [...new Set(refs)].sort(), earliestUsefulAt };
  });
  const readiness: PlanReadiness = { goalId: plan.goalId, revision: plan.revision, planSeq: plan.planSeq, mutationIdentity: plan.mutationIdentity ?? null,
    observationCursor: input.observationCursor ?? plan.observationCursor ?? null, branches,
    materialDigest: JSON.stringify({ schema: "agentlas.plan-readiness.v1", goalId: plan.goalId, revision: plan.revision, planSeq: plan.planSeq, branches }) };
  return { readiness, pending, nodes: byId };
}

// ── 표식(산문 파싱 아님) ─────────────────────────────────────────────────────

export const TACTIC_MARKER = "<<agentlas-tactic>>";
export const PLAN_OP_MARKER = "<<agentlas-plan-op>>";

export const TACTIC_BLOCK_CAUSES = ["tool_missing", "tool_refused", "resource_busy", "effect_uncertain", "self_hold", "unknown", "boundary"] as const;
export type TacticBlockCause = (typeof TACTIC_BLOCK_CAUSES)[number];

export interface TacticMarker { id: string; nextTacticId?: string; status: "done" | "blocked"; evidence: string; cause: TacticBlockCause; boundary: string | null }
export type PlanOp =
  | { op: "replace_tactic"; id: string; with: Array<Pick<GoalTactic, "description" | "done_when" | "kind" | "depends_on" | "prerequisites">> }
  | { op: "add_tactic"; strategy_id: string | null; description: string; done_when: string; kind: GoalTactic["kind"]; depends_on?: string[]; prerequisites?: GoalPrerequisite[] }
  | { op: "retire_strategy"; id: string; evidence: string }
  | { op: "add_strategy"; hypothesis: string; serves_krs: string[]; kpi: string; timebox_hours: number; observation_window_hours: number;
      actions_per_day: number | null; tactics: Array<Pick<GoalTactic, "description" | "done_when" | "kind" | "depends_on" | "prerequisites">> };

const TACTIC_DONE_WORDS = new Set(["done", "complete", "completed", "finished", "success", "succeeded"]);
const TACTIC_BLOCKED_WORDS = new Set(["blocked", "block", "failed", "failure", "stuck", "error"]);
/** The report's status as the model writes it: "completed" is done, "failed" is blocked. Anything else is no report. */
function tacticStatusOf(value: unknown): "done" | "blocked" | null {
  const word = typeof value === "string" ? value.trim().toLowerCase() : "";
  return TACTIC_DONE_WORDS.has(word) ? "done" : TACTIC_BLOCKED_WORDS.has(word) ? "blocked" : null;
}
// Old rows may contain only formatting controls and the separators we added
// between list items. Test for content without stripping joiners from real text.
function hasEvidenceText(value: unknown): value is string {
  return typeof value === "string" && /[^\s;\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}\p{Cs}]/u.test(value);
}

function evidenceOf(value: unknown): string {
  // Check the bounded text that actually survives in the ledger.
  const text = str(Array.isArray(value) ? value.filter(hasEvidenceText).join("; ") : value);
  return hasEvidenceText(text) ? text : "";
}

function parseMarkerJson(line: string): Record<string, unknown> | null {
  try { const value = JSON.parse(line); return isRecord(value) ? value : null; } catch { return null; }
}

function tacticDraft(value: unknown): Pick<GoalTactic, "description" | "done_when" | "kind" | "depends_on" | "prerequisites"> | null {
  if (!isRecord(value)) return null;
  const description = str(value.description);
  const doneWhen = str(value.done_when);
  const notes: string[] = [];
  // Avoid copying oversized live edits. Initial drafts resolve aliases
  // before applying this bound, while live edits use the strict reader.
  if (Array.isArray(value.depends_on) && value.depends_on.length > GOAL_SHAPE_LIMITS.tactics) return null;
  const requirements = readTacticRequirements(repairTacticRequirements(value), notes, "draft");
  return hasTacticText(description) && hasTacticText(doneWhen) && !notes.length ? { description, done_when: doneWhen, kind: value.kind === "recurring" ? "recurring" : "one_off", ...requirements } : null;
}

function planOpOf(raw: Record<string, unknown>): PlanOp | null {
  switch (raw.op) {
    case "replace_tactic": {
      // A partial split would retire the original obligation and silently lose part of it.
      if (!idOf(raw.id) || !Array.isArray(raw.with) || !raw.with.length || raw.with.length > 6) return null;
      // Do not normalize away a malformed edge or a hold on a replacement.
      const invalid: string[] = [];
      for (const item of raw.with) {
        if (!isRecord(item)) return null;
        readTacticRequirements(item, invalid, "part");
      }
      if (invalid.length) return null;
      const drafts = raw.with.map(tacticDraft);
      return drafts.every((d): d is NonNullable<typeof d> => d !== null)
        ? { op: "replace_tactic", id: idOf(raw.id), with: drafts } : null;
    }
    case "add_tactic": {
      const strategyId = idOf(raw.strategy_id);
      if (raw.strategy_id != null && !strategyId) return null;
      const draft = tacticDraft(raw);
      return draft ? { op: "add_tactic", strategy_id: strategyId || null, ...draft } : null;
    }
    case "retire_strategy":
      return idOf(raw.id) ? { op: "retire_strategy", id: idOf(raw.id), evidence: str(raw.evidence) } : null;
    case "add_strategy": {
      if (!Array.isArray(raw.tactics) || !raw.tactics.length || raw.tactics.length > 6) return null;
      const drafts = raw.tactics.map(tacticDraft);
      if (!drafts.every((d): d is NonNullable<typeof d> => d !== null)) return null;
      const hypothesis = str(raw.hypothesis);
      const perDay = finiteOrNull(raw.actions_per_day);
      return hypothesis ? { op: "add_strategy", hypothesis, kpi: str(raw.kpi, GOAL_SHAPE_LIMITS.shortText),
        serves_krs: (Array.isArray(raw.serves_krs) ? raw.serves_krs : []).map((v) => str(v, 60)).filter(Boolean),
        timebox_hours: clampHours(raw.timebox_hours, GOAL_SHAPE_LIMITS.defaultTimeboxHours),
        observation_window_hours: clampHours(raw.observation_window_hours, GOAL_SHAPE_LIMITS.defaultTimeboxHours),
        actions_per_day: perDay !== null && perDay > 0 ? Math.round(perDay) : null, tactics: drafts } : null;
    }
    default: return null;
  }
}

export type GoalPlanMarker = { kind: "tactic"; value: TacticMarker } | { kind: "plan_op"; value: PlanOp };

/** Keep the dispatch order. Moving a report ahead of a split can close the
 * original task before the replacement obligations have been recorded. */
export function extractGoalPlanSequence(text: string): { text: string; items: GoalPlanMarker[]; malformed: number } {
  const items: GoalPlanMarker[] = [];
  let malformed = 0;
  const kept: string[] = [];
  for (const line of String(text ?? "").split("\n")) {
    const tacticAt = line.indexOf(TACTIC_MARKER);
    const opAt = line.indexOf(PLAN_OP_MARKER);
    if (tacticAt < 0 && opAt < 0) { kept.push(line); continue; }
    const isTactic = tacticAt >= 0 && (opAt < 0 || tacticAt < opAt);
    const at = isTactic ? tacticAt : opAt;
    const before = line.slice(0, at).trimEnd();
    const json = line.slice(at + (isTactic ? TACTIC_MARKER : PLAN_OP_MARKER).length).trim();
    const raw = parseMarkerJson(json);
    if (before) kept.push(before);
    if (!raw) { malformed += 1; continue; }
    if (isTactic) {
      const id = idOf(raw.id);
      const status = tacticStatusOf(raw.status);
      if (!id || !status) { malformed += 1; continue; }
      const cause = TACTIC_BLOCK_CAUSES.includes(raw.cause as TacticBlockCause) ? raw.cause as TacticBlockCause : "unknown";
      const next = raw.next_tactic_id;
      const evidence = evidenceOf(raw.evidence);
      const maySuggest = status === "done" ||
        (status === "blocked" && cause === "resource_busy" && raw.boundary == null && !!evidence);
      const hint = maySuggest && typeof next === "string" && next && next !== id && idOf(next) === next;
      items.push({ kind: "tactic", value: { id, status, ...(hint && { nextTacticId: next }),
        evidence, cause, boundary: str(raw.boundary, 40) || null } });
    } else {
      const op = planOpOf(raw);
      if (op) items.push({ kind: "plan_op", value: op }); else malformed += 1;
    }
  }
  return { text: kept.join("\n").replace(/\n{3,}/g, "\n\n"), items, malformed };
}

/** Preserve the grouped validation API for individual tool requests. */
export function extractGoalPlanMarkers(text: string): { text: string; tactics: TacticMarker[]; ops: PlanOp[]; malformed: number } {
  const { text: kept, items, malformed } = extractGoalPlanSequence(text);
  const tactics: TacticMarker[] = [];
  const ops: PlanOp[] = [];
  for (const item of items) {
    if (item.kind === "tactic") tactics.push(item.value);
    else ops.push(item.value);
  }
  return { text: kept, tactics, ops, malformed };
}

/**
 * Why a goal_plan_op / goal_tactic call did not read, naming the field to fix. extractGoalPlanMarkers drops a malformed marker without a
 * word (a tactic missing done_when, an id with a space), and the tool answered "could not read this plan change; check the required
 * fields" (goal_plan_op_invalid x3, 10-21..25), so the model resent the same shape. Pure: it only describes; the parser still decides.
 */
export function explainMalformedGoalMarker(kind: "goal_plan_op" | "goal_tactic", raw: unknown): string | null {
  if (!isRecord(raw)) return "send one JSON object.";
  if (kind === "goal_tactic") {
    if (!idOf(raw.id)) return "id must be the exact tactic id from the plan (letters, digits, _ . -; at most 40, starting with a letter).";
    if (raw.status !== "done" && raw.status !== "blocked") return "status must be done or blocked.";
    return null;
  }
  const ops = ["replace_tactic", "add_tactic", "retire_strategy", "add_strategy"];
  if (!ops.includes(String(raw.op))) return `op must be one of ${ops.join(", ")}.`;
  const draft = (value: unknown, where: string): string | null => {
    if (!isRecord(value)) return `${where} must be an object with description and done_when.`;
    if (!hasTacticText(str(value.description))) return `${where}.description is required.`;
    if (!hasTacticText(str(value.done_when))) return `${where}.done_when is required (the evidence that proves the tactic done).`;
    const notes: string[] = [];
    readTacticRequirements(value, notes, "draft");
    if (notes.length) return `${where}.depends_on must list ids of tactics in the plan (letters, digits, _ . -), and each prerequisites entry needs id, state (met | unmet | unknown), evidence_refs and blocks.`;
    return null;
  };
  const drafts = (list: unknown, where: string): string | null => {
    if (!Array.isArray(list) || !list.length || list.length > 6) return `${where} must list 1-6 tactics.`;
    for (let i = 0; i < Math.min(list.length, 6); i += 1) { const problem = draft(list[i], `${where}[${i}]`); if (problem) return problem; }
    return null;
  };
  switch (raw.op) {
    case "replace_tactic": return idOf(raw.id) ? drafts(raw.with, "with") : "id must identify the open tactic being replaced (up to 40 characters).";
    case "add_tactic":
      if (raw.strategy_id != null && !idOf(raw.strategy_id)) return "strategy_id must be null or a valid strategy id from the plan (up to 40 characters).";
      return draft(raw, "the tactic");
    case "retire_strategy": return idOf(raw.id) ? null : "id must identify the strategy being retired (up to 40 characters).";
    default: return str(raw.hypothesis) ? drafts(raw.tactics, "tactics") : "hypothesis is required.";
  }
}

/** Retirement drops only open children. Completed evidence remains available to
 * other strategies, and an atomic pivot may drop both ends of an edge. */
export function wouldOrphanTactic(plan: LiveGoalPlan, retiring: ReadonlySet<string>): boolean {
  const removed = new Set<string>();
  for (const t of plan.tactics) {
    if (t.strategy_id !== null && retiring.has(t.strategy_id) && (t.status === "active" || t.status === "proposed")) {
      removed.add(t.id);
    }
  }
  return removed.size > 0 && plan.tactics.some(t =>
    t.status !== "retired" && !removed.has(t.id) && t.depends_on?.some(id => removed.has(id)));
}

/**
 * 계획 연산을 검증한다(적용은 저장소가 한다). 거절 사유는 유한 코드.
 * 트리의 전략 접기는 관찰 기간(timebox) 전에는 금지(뒤집기 방지), 근거 필수. 전략 추가는 KR 인용·상한 6.
 */
export function checkPlanOp(plan: LiveGoalPlan, op: PlanOp, nowMs: number): { ok: true } | { ok: false; reason: string } {
  const drafts = op.op === "replace_tactic" ? op.with : op.op === "add_tactic" ? [op] : op.op === "add_strategy" ? op.tactics : [];
  for (const draft of drafts) {
    if (!hasTacticText(str(draft.description)) || !hasTacticText(str(draft.done_when))) {
      return { ok: false, reason: "tactic_text_invalid" };
    }
    // Earlier splits can expand a valid input beyond the storage limit.
    if ((draft.depends_on?.length ?? 0) > GOAL_SHAPE_LIMITS.tactics) return { ok: false, reason: "prerequisites_invalid" };
    for (const dep of draft.depends_on ?? []) {
      const parent = plan.tactics.find(t => t.id === dep);
      if (!parent) return { ok: false, reason: "tactic_dependency_missing" };
      if (parent.status === "retired" || (op.op === "replace_tactic" && dep === op.id)) {
        return { ok: false, reason: "tactic_dependency_retired" };
      }
      if (plan.shape === "mission_tree" && parent.kind === "recurring" && parent.status !== "done") {
        return { ok: false, reason: "recurring_dependency" };
      }
    }
  }
  const openTactics = plan.tactics.filter((t) => t.status === "active" || t.status === "proposed");
  switch (op.op) {
    case "replace_tactic": {
      const target = plan.tactics.find((t) => t.id === op.id);
      if (!target) return { ok: false, reason: "tactic_not_found" };
      if (target.status === "done" || target.status === "retired") return { ok: false, reason: "tactic_not_open" };
      if (openTactics.length - 1 + op.with.length > GOAL_SHAPE_LIMITS.tactics) return { ok: false, reason: "tactic_cap" };
      return { ok: true };
    }
    case "add_tactic": {
      if (openTactics.length + 1 > GOAL_SHAPE_LIMITS.tactics) return { ok: false, reason: "tactic_cap" };
      if (plan.shape === "mission_tree") {
        const strategy = plan.strategies.find((s) => s.id === op.strategy_id);
        if (!strategy || strategy.status === "retired") return { ok: false, reason: "tactic_must_cite_live_strategy" };
      }
      return { ok: true };
    }
    case "retire_strategy": {
      if (plan.shape !== "mission_tree") return { ok: false, reason: "not_a_tree" };
      const strategy = plan.strategies.find((s) => s.id === op.id);
      if (!strategy || strategy.status === "retired") return { ok: false, reason: "strategy_not_found" };
      if (!hasEvidenceText(op.evidence)) return { ok: false, reason: "evidence_required" };
      if (Date.parse(strategy.activatedAt) + strategy.timebox_hours * 3_600_000 > nowMs) return { ok: false, reason: "timebox_not_elapsed" };
      if (plan.strategies.filter((s) => s.status === "active" && s.id !== op.id).length === 0) return { ok: false, reason: "last_active_strategy" };
      if (wouldOrphanTactic(plan, new Set([op.id]))) return { ok: false, reason: "strategy_dependency_required" };
      return { ok: true };
    }
    case "add_strategy": {
      if (plan.shape !== "mission_tree") return { ok: false, reason: "not_a_tree" };
      if (plan.strategies.filter((s) => s.status !== "retired").length + 1 > GOAL_SHAPE_LIMITS.strategies) return { ok: false, reason: "strategy_cap" };
      const krIds = new Set((plan.mission?.key_results ?? []).map((kr) => kr.id));
      if (krIds.size && !op.serves_krs.some((ref) => krIds.has(ref))) return { ok: false, reason: "strategy_must_cite_kr" };
      if (openTactics.length + op.tactics.length > GOAL_SHAPE_LIMITS.tactics) return { ok: false, reason: "tactic_cap" };
      return { ok: true };
    }
  }
}

/** 화면용 요약(IPC 로 나가는 읽기 모델 — 산문 요약 없음). */
export interface GoalPlanView {
  shape: LiveGoalPlan["shape"];
  problemNature: LiveGoalPlan["problem_nature"];
  fallback: boolean;
  revision: number;
  planSeq: number;
  readiness?: PlanReadiness;
  currentTactic: { id: string; description: string; strategyId: string | null } | null;
  mission: { objective: string; keyResults: Array<{ metric: string; target: number; unit: string; requiredPerDay: number | null; daysLeft: number | null; sensor: string;
    /** Agent Strategy: latest host-stored KPI value and its one-word state (null until the first measurement). */
    current?: number | null; state?: string | null }> } | null;
  strategies: Array<{ id: string; hypothesis: string; status: string; tactics: Array<{ id: string; description: string; status: string }> }>;
  tactics: Array<{ id: string; description: string; status: string }>;
  /** How many of the tactics count as confirmed (confirmedTacticIds). Absent in a view an older host made. */
  confirmed?: number;
}
