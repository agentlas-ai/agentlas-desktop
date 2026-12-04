// The common work-recovery policy (agentlas.work-recovery.v1). Copied unchanged from agentlas-science src/work-recovery.ts at
// ed18ee1 (the commit the desktop pinned) when Science left this app; the desktop now owns this copy.
/** Provider-neutral recovery contract. Hosts own persistence, reads and dispatch. */
export const WORK_RECOVERY_POLICY_VERSION = "agentlas.work-recovery.v1" as const;
export const MAX_SAME_METHOD_STARTS = 2;
export const MAX_USER_REQUESTS = 3;
export const USER_REQUEST_SPACING_MS = 5 * 60_000;
export function sameMethodAttemptLimit(effect: "read" | "mutation", idempotent: boolean, retries?: number): number {
  if (effect === "mutation" && !idempotent) return 1;
  const requested = retries === undefined ? MAX_SAME_METHOD_STARTS : Math.floor(retries) + 1;
  return Number.isFinite(requested) && requested >= 1 ? Math.min(MAX_SAME_METHOD_STARTS, requested) : 1;
}

/** Shared controller instruction; factual guards below still own dispatch permission. */
export const WORK_RECOVERY_PROTOCOL = [
  "Common recovery policy agentlas.work-recovery.v1:",
  "Keep the existing task, subtask, tool and attempt identities and record progress as work proceeds.",
  "For a started step without an end, infer the outcome its inputs would produce and check it using available read tools before repeating it.",
  "Reuse an exact matching outcome. Continue only missing parts. A failed read, missing access, partial result, delayed visibility or live worker is not proof of absence.",
  "Repeat the same method at most once after its first attempt, then choose a permitted different approach. Preserve the logical effect identity and any supported idempotency key.",
  "Handle recoverable interruptions quietly in the background and continue independent work. Ask only for real required user input or consent, at most three spaced requests for the same need.",
  "Silence is never consent. Respect explicit refusal and Stop. Never duplicate an uncertain external effect or race a live worker.",
].join("\n");

export type WorkUnitState = "ready" | "started" | "succeeded" | "failed" | "cancelled" | "waiting_user" | "held";
export interface WorkUnitIdentity {
  runId: string;
  taskId: string;
  unitId: string;
  parentUnitId: string | null;
  revision: string;
  inputDigest: string;
}
export interface WorkUnit extends WorkUnitIdentity {
  state: WorkUnitState;
  methodId: string;
  generation: number;
  ownerEpoch: string;
  attemptId: string;
  methodStarts: number;
  resultRef?: string;
  dependencyIds: readonly string[];
}
export interface ExpectedWorkOutcome {
  unitId: string;
  revision: string;
  inputDigest: string;
  description: string;
  targetRef: string;
}
export interface WorkOutcomeObservation {
  unitId: string;
  revision: string;
  inputDigest: string;
  targetRef: string;
  status: "matched" | "absent" | "partial" | "pending" | "unreadable" | "ambiguous";
  evidenceRef: string;
  resultRef?: string;
  /** A negative search is absence only when the authoritative read is complete and current. */
  querySucceeded?: boolean;
  complete?: boolean;
  fresh?: boolean;
  propagationSettled?: boolean;
  remoteExecutionEnded?: boolean;
  completedUnitIds?: readonly string[];
}
export interface WorkRecoveryFacts {
  policyVersion: string;
  scopeCurrent: boolean;
  authorized: boolean;
  budgetAvailable: boolean;
  userStopped: boolean;
  methodRefused: boolean;
  worker: "live" | "terminated" | "unknown";
  alternateAvailable: boolean;
  requiresUser: boolean;
  questionCount: number;
  lastAskedAt: number | null;
  now: number;
}
export interface WorkRecoveryDecision {
  action: "check" | "complete" | "retry" | "alternate" | "wait" | "hold" | "ask" | "cancel";
  reason: string;
  attention: "none" | "input" | "final";
}
const decision = (action: WorkRecoveryDecision["action"], reason: string,
  attention: WorkRecoveryDecision["attention"] = "none"): WorkRecoveryDecision => ({ action, reason, attention });

export function sameWorkIdentity(a: WorkUnitIdentity, b: Pick<WorkUnitIdentity, "unitId" | "revision" | "inputDigest">): boolean {
  return Boolean(a.unitId && a.revision && a.inputDigest) && a.unitId === b.unitId
    && a.revision === b.revision && a.inputDigest === b.inputDigest;
}

/** Meaning is inferred/read by the existing controller; no prose grants execution authority. */
export function decideWorkRecovery(unit: WorkUnit, facts: WorkRecoveryFacts,
  expected?: ExpectedWorkOutcome | null, observed?: WorkOutcomeObservation | null): WorkRecoveryDecision {
  if (facts.userStopped || unit.state === "cancelled") return decision("cancel", "user_stopped");
  if (facts.policyVersion !== WORK_RECOVERY_POLICY_VERSION) return decision("hold", "policy_version_mismatch");
  if (!facts.scopeCurrent) return decision("hold", "scope_changed");
  if (unit.state === "succeeded" && unit.resultRef) return decision("complete", "already_completed");
  if (facts.worker === "live") return decision("wait", "worker_live");
  if (facts.worker === "unknown") return decision("wait", "worker_liveness_unknown");
  if (!expected || !sameWorkIdentity(unit, expected)) return decision("check", "infer_expected_outcome");
  if (!observed || !sameWorkIdentity(unit, observed) || !observed.evidenceRef || observed.targetRef !== expected.targetRef) {
    return decision("check", "read_expected_outcome");
  }
  if (observed.status === "matched" && observed.resultRef) {
    if (observed.querySucceeded !== true || observed.complete !== true || observed.fresh !== true) {
      return decision("check", "outcome_match_unconfirmed");
    }
    return decision("complete", "outcome_matched");
  }
  if (!facts.budgetAvailable) return decision("hold", "budget_unavailable", "final");
  if (observed.status === "partial") return decision("check", "recover_missing_parts");
  if (observed.status === "pending") return decision("wait", "outcome_pending");
  const absent = observed.status === "absent" && observed.querySucceeded === true && observed.complete === true
    && observed.fresh === true && observed.propagationSettled === true && observed.remoteExecutionEnded === true;
  if (!absent) return decision("check", "outcome_unconfirmed");
  if (facts.requiresUser) {
    if (!Number.isSafeInteger(facts.questionCount) || facts.questionCount < 0
      || !Number.isFinite(facts.now) || (facts.lastAskedAt !== null && !Number.isFinite(facts.lastAskedAt))) {
      return decision("hold", "question_counter_invalid");
    }
    if (facts.methodRefused) return facts.alternateAvailable ? decision("alternate", "user_refused") : decision("hold", "user_refused");
    if (facts.lastAskedAt !== null && facts.now - facts.lastAskedAt < USER_REQUEST_SPACING_MS) return decision("wait", "user_response_pending");
    if (facts.questionCount >= MAX_USER_REQUESTS) return facts.alternateAvailable
      ? decision("alternate", "user_request_limit") : decision("hold", "user_request_limit", "final");
    return decision("ask", "user_input_required", "input");
  }
  if (!facts.authorized || facts.methodRefused) return facts.alternateAvailable
    ? decision("alternate", facts.methodRefused ? "method_refused" : "authorized_alternative")
    : decision("hold", facts.methodRefused ? "method_refused" : "permission_required");
  if (!Number.isSafeInteger(unit.methodStarts) || unit.methodStarts < 0) return decision("hold", "attempt_counter_invalid");
  if (unit.methodStarts < MAX_SAME_METHOD_STARTS) return decision("retry", "outcome_absent");
  return facts.alternateAvailable ? decision("alternate", "same_method_limit") : decision("hold", "same_method_limit", "final");
}

/** Return dependency-ready leaves; historical uncertainty counters are not input to this decision. */
export function readyWorkUnits(units: readonly WorkUnit[]): WorkUnit[] {
  const completed = new Set(units.filter(u => u.state === "succeeded" && u.resultRef).map(u => u.unitId));
  const parents = new Set(units.map(u => u.parentUnitId).filter(Boolean));
  return units.filter(u => !parents.has(u.unitId) && u.state !== "succeeded" && u.state !== "cancelled"
    && u.dependencyIds.every(id => completed.has(id)));
}

export interface WorkRecoveryJournal {
  /** CAS under the host's existing immediate transaction; failure must not dispatch. */
  transition(unit: WorkUnit, state: WorkUnitState, detail: {
    reason: string; resultRef?: string; evidenceRef?: string; question?: boolean; questionKey?: string;
  }): WorkUnit | null;
  observe(unit: WorkUnit, expected: ExpectedWorkOutcome, observed: WorkOutcomeObservation): boolean;
}
export interface WorkRecoveryPorts {
  journal: WorkRecoveryJournal;
  facts(unit: WorkUnit): WorkRecoveryFacts;
  infer(unit: WorkUnit): Promise<ExpectedWorkOutcome | null>;
  read(unit: WorkUnit, expected: ExpectedWorkOutcome): Promise<WorkOutcomeObservation>;
  dispatch(unit: WorkUnit): Promise<{ resultRef: string }>;
  alternate(unit: WorkUnit): Promise<void>;
  ask(unit: WorkUnit): Promise<void>;
  questionKey?(unit: WorkUnit): string;
}

/** The first attempt crosses the same durable boundary as a recovered attempt. */
export async function executeWorkUnit(unit: WorkUnit, ports: WorkRecoveryPorts): Promise<WorkRecoveryDecision> {
  if (unit.state !== "ready") return recoverWorkUnit(unit, ports);
  const facts = ports.facts(unit);
  if (facts.userStopped) return decision("cancel", "user_stopped");
  if (!Number.isSafeInteger(unit.methodStarts) || unit.methodStarts < 0 || unit.methodStarts >= MAX_SAME_METHOD_STARTS) {
    return facts.alternateAvailable ? decision("alternate", "same_method_limit") : decision("hold", "same_method_limit");
  }
  if (facts.policyVersion !== WORK_RECOVERY_POLICY_VERSION || !facts.scopeCurrent || !facts.authorized
    || !facts.budgetAvailable || facts.methodRefused || facts.worker !== "terminated") return decision("hold", "dispatch_not_admitted");
  const started = ports.journal.transition(unit, "started", { reason: "initial_dispatch" });
  if (!started) return decision("wait", "recovery_claim_lost");
  const current = ports.facts(started);
  if (current.userStopped || !current.scopeCurrent || !current.authorized || !current.budgetAvailable || current.methodRefused) {
    ports.journal.transition(started, current.userStopped ? "cancelled" : "held", { reason: "dispatch_authority_changed" });
    return decision(current.userStopped ? "cancel" : "hold", "dispatch_authority_changed");
  }
  try {
    const result = await ports.dispatch(started);
    if (!result.resultRef) throw new Error("work_recovery_result_missing");
    if (!ports.journal.transition(started, "succeeded", { reason: "completed", resultRef: result.resultRef })) {
      return decision("wait", "completion_owner_changed");
    }
    return decision("complete", "completed");
  } catch {
    ports.journal.transition(started, "failed", { reason: "dispatch_failed" });
    return decision("check", "dispatch_failed");
  }
}

/** One common missing-terminal flow. Adapters supply existing generic reads, never mandatory per-tool verifiers. */
export async function recoverWorkUnit(unit: WorkUnit, ports: WorkRecoveryPorts): Promise<WorkRecoveryDecision> {
  let facts = ports.facts(unit);
  let next = decideWorkRecovery(unit, facts);
  if (next.action !== "check") return next;
  let expected: ExpectedWorkOutcome | null;
  try { expected = await ports.infer(unit); }
  catch { return decision("wait", "expected_outcome_unavailable"); }
  if (!expected) return decision("wait", "expected_outcome_unavailable");
  let observed: WorkOutcomeObservation;
  try { observed = await ports.read(unit, expected); }
  catch { return decision("wait", "outcome_read_unavailable"); }
  if (!ports.journal.observe(unit, expected, observed)) return decision("wait", "outcome_record_not_durable");
  // Awaited inference/reads may race with Stop, a new owner or a resumed worker.
  facts = ports.facts(unit);
  next = decideWorkRecovery(unit, facts, expected, observed);
  if (next.action === "complete") {
    if (!ports.journal.transition(unit, "succeeded", { reason: next.reason, resultRef: observed.resultRef, evidenceRef: observed.evidenceRef })) {
      return decision("wait", "recovery_claim_lost");
    }
  } else if (next.action === "retry") {
    const started = ports.journal.transition(unit, "started", { reason: next.reason, evidenceRef: observed.evidenceRef });
    if (!started) return decision("wait", "recovery_claim_lost");
    const finalFacts = ports.facts(started);
    if (finalFacts.userStopped || !finalFacts.scopeCurrent || !finalFacts.authorized || !finalFacts.budgetAvailable || finalFacts.methodRefused) {
      ports.journal.transition(started, finalFacts.userStopped ? "cancelled" : "held", { reason: "dispatch_authority_changed" });
      return decision(finalFacts.userStopped ? "cancel" : "hold", "dispatch_authority_changed");
    }
    try {
      const result = await ports.dispatch(started);
      if (!result.resultRef) throw new Error("work_recovery_result_missing");
      if (!ports.journal.transition(started, "succeeded", { reason: "retry_completed", resultRef: result.resultRef })) {
        return decision("wait", "completion_owner_changed");
      }
      return decision("complete", "retry_completed");
    } catch {
      ports.journal.transition(started, "failed", { reason: "retry_failed" });
      return decision("check", "retry_failed");
    }
  } else if (next.action === "ask") {
    const waiting = ports.journal.transition(unit, "waiting_user", { reason: next.reason, question: true,
      questionKey: ports.questionKey?.(unit) ?? unit.unitId });
    if (!waiting) return decision("wait", "recovery_claim_lost");
    const current = ports.facts(waiting);
    if (current.userStopped || !current.scopeCurrent || current.methodRefused) return decision("cancel", "user_request_withdrawn");
    await ports.ask(waiting);
  } else if (next.action === "alternate") {
    const held = ports.journal.transition(unit, "held", { reason: next.reason });
    if (!held) return decision("wait", "recovery_claim_lost");
    const current = ports.facts(held);
    if (current.userStopped || !current.scopeCurrent || current.worker !== "terminated") return decision("wait", "alternative_not_admitted");
    await ports.alternate(held);
  }
  return next;
}
