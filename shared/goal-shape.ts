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
  const raw = str(value, 40);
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

function tacticsFrom(raw: unknown, notes: string[]): GoalTactic[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const tactics: GoalTactic[] = [];
  for (const item of raw) {
    if (!isRecord(item)) { notes.push("tactic_not_object"); continue; }
    const id = idOf(item.id);
    const description = str(item.description);
    const doneWhen = str(item.done_when);
    if (!id || seen.has(id)) { notes.push("tactic_id_invalid_or_duplicate"); continue; }
    // R7: 완료 조건이 없는 것은 전술이 아니다.
    if (!description || !doneWhen) { notes.push(`tactic_${id}_missing_done_when`); continue; }
    seen.add(id);
    tactics.push({ id, strategy_id: idOf(item.strategy_id) || null, description, done_when: doneWhen,
      kind: item.kind === "recurring" ? "recurring" : "one_off",
      ...readTacticRequirements(repairTacticRequirements(item), notes, id) });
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
    const listed = Array.isArray(raw.depends_on) ? raw.depends_on : typeof raw.depends_on === "string" ? [raw.depends_on] : [];
    const kept = [...new Set(listed.filter((dep): dep is string => typeof dep === "string").map((dep) => dep.trim()).filter((dep) => idOf(dep) === dep))]
      .slice(0, GOAL_SHAPE_LIMITS.tactics);
    // Every entry unreadable: say nothing about order (absent), do not claim independence ([]).
    if (kept.length || (Array.isArray(raw.depends_on) && raw.depends_on.length === 0)) out.depends_on = kept; else delete out.depends_on;
  }
  if (raw.prerequisites !== undefined) {
    if (!Array.isArray(raw.prerequisites)) delete out.prerequisites;
    else {
      const taken = new Set<string>();
      const repaired: GoalPrerequisite[] = [];
      for (const item of raw.prerequisites.slice(0, GOAL_SHAPE_LIMITS.tactics)) {
        if (!isRecord(item)) continue;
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
  }
  return out;
}

/** Typed fields only. Invalid persisted fields remain explicitly unknown in the live projection. */
export function readTacticRequirements(raw: Record<string, unknown>, notes: string[], id: string): Pick<GoalTactic, "depends_on" | "prerequisites"> {
  const out: Pick<GoalTactic, "depends_on" | "prerequisites"> = {};
  if (raw.depends_on !== undefined) {
    if (!Array.isArray(raw.depends_on) || raw.depends_on.some(dep => typeof dep !== "string" || !idOf(dep) || idOf(dep) !== dep) || raw.depends_on.length > GOAL_SHAPE_LIMITS.tactics) notes.push(`prerequisites_invalid:${id}`);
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
  if (!tactics.length) return { ok: false, reason: "tactics_required" };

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
      // R4: 트리 안의 전술은 존재하는 전략을 인용해야 한다. 인용 없는 전술은 트리에 들어오지 않는다(버림).
      // 인용한 전술이 하나도 없으면 트리가 아니다 — 목록으로 강등하고 전술은 보존한다.
      // 실측 2026-09-24(1만 달러): 전술 8개 중 교차 추적 전술 1개만 전략이 없었는데 트리 전체를 버렸다 — 과한 강등.
      const orphan = tactics.filter((tactic) => !tactic.strategy_id || !strategyIds.has(tactic.strategy_id));
      if (!strategies.length || orphan.length === tactics.length) {
        notes.push(!strategies.length ? "tree_downgraded_no_strategy" : "tree_downgraded_no_tactic_cites_a_strategy");
        shape = "tactic_list";
        strategies = [];
      } else {
        if (orphan.length) {
          notes.push(`tactic_without_strategy_dropped:${orphan.map((t) => t.id).join(",")}`);
          const drop = new Set(orphan.map((t) => t.id));
          tactics.splice(0, tactics.length, ...tactics.filter((t) => !drop.has(t.id)));
        }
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
  repairTacticDependencies(tactics, notes);
  const dependencyError = validateTacticDependencies(tactics);
  if (dependencyError) return { ok: false, reason: dependencyError };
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
  failures: number;
  evidence: string | null;
  /** 지속 정책이 고른 다음 수의 안내(없으면 null). */
  guidance: { move: string; cause: string; at: string | null; boundary: string | null;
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
      runs: Number(p.runs ?? 0) || 0, failures: Number(p.failures ?? 0) || 0, evidence: typeof p.evidence === "string" ? p.evidence : null,
      guidance: (p.guidance && typeof p.guidance === "object" ? p.guidance : null) as LiveTactic["guidance"],
      deferredUntil: typeof p.deferredUntil === "string" ? p.deferredUntil : null,
      ownerPaused: p.ownerPaused === true };
  });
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

/**
 * 다음에 실행할 전술을 고른다.
 * 단일=그 전술, 목록=순서상 첫 미완, 트리=활성 전략마다 첫 미완(우선순위 순). 계획의 일일 활동량은 실행 턴 수가 아니다.
 * 미룬(deferred) 전술은 다른 후보가 있으면 뒤로 간다. 경계 대기 전술도 마찬가지.
 */
export function selectActiveTactics(plan: LiveGoalPlan, input: { nowMs: number; limit?: number }): LiveTactic[] {
  const limit = Math.max(1, input.limit ?? 2);
  const readiness = projectGoalPlanReadiness(plan, input);
  const byId = new Map(readiness.branches.map(branch => [branch.nodeId, branch]));
  const ordered = [...plan.tactics].filter(tactic => byId.get(tactic.id)?.inspectable).sort((a, b) => a.ord - b.ord);
  // For independent mission branches only. A model may rank existing work,
  // never create an instruction, advance a dependency or override a hold.
  // Without a prediction prefer the branch unblocking more immediate work.
  const priority = new Map<string, number>();
  if (plan.shape === "mission_tree") {
    const done = new Set(plan.tactics.filter(t => t.status === "done" && t.evidence).map(t => t.id));
    for (const child of ordered) {
      const branch = byId.get(child.id)!;
      if (branch.reasonCodes.some(reason => reason !== "dependency_unmet")) continue;
      const pending = child.depends_on?.filter(id => !done.has(id));
      if (pending?.length !== 1) continue;
      const id = pending[0]!;
      priority.set(id, (priority.get(id) ?? 0) + 1);
    }
  }
  const forecast = (tactic: LiveTactic) => {
    const branch = byId.get(tactic.id)!;
    if (plan.shape !== "mission_tree" || tactic.guidance || branch.workClasses.length !== 4 ||
        (branch.prerequisiteState !== "met" && branch.prerequisiteSource !== "legacy_unknown")) return 0;
    return tactic.id === plan.predictedTacticId ? ordered.length + 1 : priority.get(tactic.id) ?? 0;
  };
  // Inspection is not permission for every work class. Prefer executable independent work.
  const rank = (candidates: LiveTactic[]) => [...candidates].sort((a, b) =>
    (byId.get(b.id)?.workClasses.length ?? 0) - (byId.get(a.id)?.workClasses.length ?? 0)
    || Number(byId.get(b.id)?.prerequisiteState === "met") - Number(byId.get(a.id)?.prerequisiteState === "met")
    || forecast(b) - forecast(a) || a.ord - b.ord);
  if (plan.shape === "single_tactic") return rank(ordered).slice(0, 1);
  if (plan.shape === "tactic_list") return rank(ordered).slice(0, 1);
  const picks: LiveTactic[] = [];
  const strategies = plan.strategies.filter((s) => s.status === "active" && !s.ownerPaused).sort((a, b) => a.priority - b.priority);
  for (const strategy of strategies) {
    // A context assignment does not prove a business action occurred. Counting it against
    // planned daily volume strands observation, preparation and failed attempts.
    const first = rank(ordered.filter((tactic) => tactic.strategy_id === strategy.id))[0];
    if (first) picks.push(first);
  }
  return rank(picks).slice(0, limit);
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
  const byId = new Map(plan.tactics.map(t => [t.id, t]));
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
    if (!node || graphInvalid(id) || node.status === "retired") result = { state: "unknown", refs: [] };
    else if (node.status !== "done") result = { state: "unmet", refs: [] };
    else if (!node.evidence) result = { state: "unknown", refs: [] };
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
    if (!activeStrategy) reasons.push(strategy ? "strategy_inactive" : "strategy_missing");
    const declared = t.depends_on !== undefined || t.prerequisites !== undefined;
    let state: PlanBranchReadiness["prerequisiteState"] = declared ? "met" : "unknown";
    const refs: string[] = [];
    if (!declared) reasons.push("prerequisites_legacy_unknown");
    const invalid = t.requirementsInvalid || graphInvalid(t.id);
    for (const dep of t.depends_on ?? []) {
      const result = dependency(dep).state;
      refs.push(...dependency(dep).refs);
      if (result !== "met") { state = result === "unknown" ? "unknown" : state === "unknown" ? "unknown" : "unmet";
        reasons.push(`dependency_${result}`); narrow(["local_write", "external_effect"]); }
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
  return { goalId: plan.goalId, revision: plan.revision, planSeq: plan.planSeq, mutationIdentity: plan.mutationIdentity ?? null,
    observationCursor: input.observationCursor ?? plan.observationCursor ?? null, branches,
    materialDigest: JSON.stringify({ schema: "agentlas.plan-readiness.v1", goalId: plan.goalId, revision: plan.revision, planSeq: plan.planSeq, branches }) };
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
/** Evidence written as a list of lines is those lines. */
function evidenceOf(value: unknown): string {
  return str(Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").join("; ") : value);
}

function parseMarkerJson(line: string): Record<string, unknown> | null {
  try { const value = JSON.parse(line); return isRecord(value) ? value : null; } catch { return null; }
}

function tacticDraft(value: unknown): Pick<GoalTactic, "description" | "done_when" | "kind" | "depends_on" | "prerequisites"> | null {
  if (!isRecord(value)) return null;
  const description = str(value.description);
  const doneWhen = str(value.done_when);
  const notes: string[] = [];
  const requirements = readTacticRequirements(repairTacticRequirements(value), notes, "draft");
  return description && doneWhen && !notes.length ? { description, done_when: doneWhen, kind: value.kind === "recurring" ? "recurring" : "one_off", ...requirements } : null;
}

function planOpOf(raw: Record<string, unknown>): PlanOp | null {
  switch (raw.op) {
    case "replace_tactic": {
      const drafts = (Array.isArray(raw.with) ? raw.with : []).map(tacticDraft).filter((d): d is NonNullable<typeof d> => Boolean(d));
      return idOf(raw.id) && drafts.length ? { op: "replace_tactic", id: idOf(raw.id), with: drafts.slice(0, 6) } : null;
    }
    case "add_tactic": {
      const draft = tacticDraft(raw);
      return draft ? { op: "add_tactic", strategy_id: idOf(raw.strategy_id) || null, ...draft } : null;
    }
    case "retire_strategy":
      return idOf(raw.id) ? { op: "retire_strategy", id: idOf(raw.id), evidence: str(raw.evidence) } : null;
    case "add_strategy": {
      const drafts = (Array.isArray(raw.tactics) ? raw.tactics : []).map(tacticDraft).filter((d): d is NonNullable<typeof d> => Boolean(d));
      const hypothesis = str(raw.hypothesis);
      const perDay = finiteOrNull(raw.actions_per_day);
      return hypothesis && drafts.length ? { op: "add_strategy", hypothesis, kpi: str(raw.kpi, GOAL_SHAPE_LIMITS.shortText),
        serves_krs: (Array.isArray(raw.serves_krs) ? raw.serves_krs : []).map((v) => str(v, 60)).filter(Boolean),
        timebox_hours: clampHours(raw.timebox_hours, GOAL_SHAPE_LIMITS.defaultTimeboxHours),
        observation_window_hours: clampHours(raw.observation_window_hours, GOAL_SHAPE_LIMITS.defaultTimeboxHours),
        actions_per_day: perDay !== null && perDay > 0 ? Math.round(perDay) : null, tactics: drafts.slice(0, 6) } : null;
    }
    default: return null;
  }
}

/** 본문에서 전술·계획 표식을 떼어 낸다. 표식은 한 줄에 JSON 하나. 모양이 틀린 표식도 본문에서는 지운다. */
export function extractGoalPlanMarkers(text: string): { text: string; tactics: TacticMarker[]; ops: PlanOp[]; malformed: number } {
  const tactics: TacticMarker[] = [];
  const ops: PlanOp[] = [];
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
      const hint = status === "done" && typeof next === "string" && next && next !== id && idOf(next) === next;
      tactics.push({ id, status, ...(hint && { nextTacticId: next }), evidence: evidenceOf(raw.evidence), cause, boundary: str(raw.boundary, 40) || null });
    } else {
      const op = planOpOf(raw);
      if (op) ops.push(op); else malformed += 1;
    }
  }
  return { text: kept.join("\n").replace(/\n{3,}/g, "\n\n"), tactics, ops, malformed };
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
    if (!str(value.description)) return `${where}.description is required.`;
    if (!str(value.done_when)) return `${where}.done_when is required (the evidence that proves the tactic done).`;
    const notes: string[] = [];
    readTacticRequirements(value, notes, "draft");
    if (notes.length) return `${where}.depends_on must list ids of tactics in the plan (letters, digits, _ . -), and each prerequisites entry needs id, state (met | unmet | unknown), evidence_refs and blocks.`;
    return null;
  };
  const drafts = (list: unknown, where: string): string | null => {
    if (!Array.isArray(list) || !list.length) return `${where} must list 1-6 tactics.`;
    for (let i = 0; i < Math.min(list.length, 6); i += 1) { const problem = draft(list[i], `${where}[${i}]`); if (problem) return problem; }
    return null;
  };
  switch (raw.op) {
    case "replace_tactic": return idOf(raw.id) ? drafts(raw.with, "with") : "id (the open tactic being replaced) is required.";
    case "add_tactic": return draft(raw, "the tactic");
    case "retire_strategy": return idOf(raw.id) ? null : "id (the strategy being retired) is required.";
    default: return str(raw.hypothesis) ? drafts(raw.tactics, "tactics") : "hypothesis is required.";
  }
}

/**
 * 계획 연산을 검증한다(적용은 저장소가 한다). 거절 사유는 유한 코드.
 * 트리의 전략 접기는 관찰 기간(timebox) 전에는 금지(뒤집기 방지), 근거 필수. 전략 추가는 KR 인용·상한 6.
 */
export function checkPlanOp(plan: LiveGoalPlan, op: PlanOp, nowMs: number): { ok: true } | { ok: false; reason: string } {
  const drafts = op.op === "replace_tactic" ? op.with : op.op === "add_tactic" ? [op] : op.op === "add_strategy" ? op.tactics : [];
  for (const draft of drafts) {
    if ((draft.depends_on ?? []).some(dep => !plan.tactics.some(t => t.id === dep))) return { ok: false, reason: "tactic_dependency_missing" };
    if (op.op === "replace_tactic" && (draft.depends_on ?? []).includes(op.id)) return { ok: false, reason: "tactic_dependency_retired" };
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
      if (!op.evidence) return { ok: false, reason: "evidence_required" };
      if (Date.parse(strategy.activatedAt) + strategy.timebox_hours * 3_600_000 > nowMs) return { ok: false, reason: "timebox_not_elapsed" };
      if (plan.strategies.filter((s) => s.status === "active" && s.id !== op.id).length === 0) return { ok: false, reason: "last_active_strategy" };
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
}
