import type { CheckpointArtifactVersion, RuntimePlanSnapshot } from "./runtime-plan";
import type { InstructionSnapshot } from "./runtime-instructions";
import type { SegmentBudgetState } from "./segment-budget";
/**
 * Provider-neutral long-running work contracts.
 *
 * This file deliberately contains no Electron, Agentlas OS, provider SDK, or
 * database dependency. Desktop and hosted adapters may share the wire shape
 * while keeping their process and persistence policies separate.
 */

export const RUNTIME_ADAPTER_SCHEMA_VERSION = "agentlas.runtime-adapter.v1" as const;

/** A host-startup replay was not proven to be between settled turns. The
 * durable blocker is deliberately distinct from a claimed wait: a completed
 * controller row alone cannot prove that its external effects were sealed. */
export const GOAL_RESUME_EFFECT_BOUNDARY_UNCERTAIN = "goal_resume_effect_boundary_uncertain" as const;

/** Uncertainty remains an audit fact; it never vetoes continuation of independent work. */
export function goalResumeRecoveryBlockerCode(_reason: string | null | undefined): null {
  return null;
}

/**
 * A paused Goal the HOST stopped (the app closed, a crash, the runtime was unavailable, the Goal's own agent paused it): it comes back by
 * itself (startup checkpoints and the blocked-goal sweep resume it), so a request that is not the owner's own message does not have to wait for
 * the owner's "resume". The owner's pause (`user`, an unreleased owner hold), the cost cap (`budget`) and an approval wait (`approval_required`)
 * are not the host's to lift: a host request into those Goals is still refused (goal_explicit_resume_required).
 */
export const HOST_STOP_GOAL_PAUSES: ReadonlySet<string> = new Set(["app_closed", "crash_recovery", "runtime_unavailable", "agent_paused"]);

export function goalStoppedByHost(run: { status: string; pauseReason?: string | null }, ownerHold: boolean): boolean {
  return run.status === "paused" && !ownerHold && HOST_STOP_GOAL_PAUSES.has(run.pauseReason ?? "");
}

/** Internal failures and checks are advisory to the host-owned Goal lifecycle. */
export function resolveNonBlockingGoalStatus(from: LongRunStatus, requested: LongRunStatus,
  reason?: string | null, actorKind: string = "host"): LongRunStatus {
  if (["completed", "cancelled", "failed", "cancelling", "pausing"].includes(from)) {
    return ["blocked", "failed", "waiting_user"].includes(requested) ? from : requested;
  }
  const internalPause = actorKind !== "user" && (requested === "paused" || requested === "pausing")
    && !["user", "app_closed", "crash_recovery"].includes(reason ?? "");
  if (requested !== "blocked" && requested !== "failed" && requested !== "waiting_user" && !internalPause) return requested;
  return ["draft", "queued", "paused", "blocked"].includes(from) ? "queued" : "running";
}

export const LONG_RUN_SURFACES = ["one", "work"] as const;
export type LongRunSurface = (typeof LONG_RUN_SURFACES)[number];

/**
 * The one rule for a long_runs row whose surface is not one this app knows (a row an earlier build or another product wrote):
 * every reader skips it. It is not shown, not acted on, not rewritten and never deleted. The store's row reader applies it
 * (store/long-runs.ts rowToLongRun returns null), and a SQL reader of long_runs adds KNOWN_LONG_RUN_SURFACE_SQL.
 */
export function isKnownLongRunSurface(value: unknown): value is LongRunSurface {
  return typeof value === "string" && (LONG_RUN_SURFACES as readonly string[]).includes(value);
}
/** isKnownLongRunSurface for SQL over long_runs (prefix a table alias as `r.${KNOWN_LONG_RUN_SURFACE_SQL}`). */
export const KNOWN_LONG_RUN_SURFACE_SQL = `surface IN (${LONG_RUN_SURFACES.map((surface) => `'${surface}'`).join(",")})`;

export const LONG_RUN_EXECUTION_LOCATIONS = ["desktop-local", "web-hosted"] as const;
export type LongRunExecutionLocation = (typeof LONG_RUN_EXECUTION_LOCATIONS)[number];

/** Execution lifetime authority, distinct from the machine's execution location. */
export type LongRunHostOwnerKind = "desktop" | "daemon" | "hosted";

export const LONG_RUN_STATUSES = [
  "draft",
  "queued",
  "running",
  "waiting_worker",
  "waiting_tool",
  "waiting_user",
  "verifying",
  "pausing",
  "paused",
  "blocked",
  "completed",
  "failed",
  "cancelling",
  "cancelled",
] as const;
export type LongRunStatus = (typeof LONG_RUN_STATUSES)[number];

export const LONG_RUN_PAUSE_REASONS = [
  "user",
  "agent_paused",
  "app_closed",
  "budget",
  "runtime_unavailable",
  "approval_required",
  "crash_recovery",
] as const;
export type LongRunPauseReason = (typeof LONG_RUN_PAUSE_REASONS)[number];

export const LONG_RUN_TERMINAL_STATUSES: ReadonlySet<LongRunStatus> = new Set([
  "completed",
  "failed",
  "cancelled",
]);

export const LONG_RUN_ACTIVE_STATUSES: ReadonlySet<LongRunStatus> = new Set([
  "queued",
  "running",
  "waiting_worker",
  "waiting_tool",
  "waiting_user",
  "verifying",
  "pausing",
  "cancelling",
]);

const LONG_RUN_TRANSITIONS: Readonly<Record<LongRunStatus, ReadonlySet<LongRunStatus>>> = {
  draft: new Set(["queued", "paused", "cancelled"]),
  queued: new Set(["running", "paused", "failed", "cancelling"]),
  running: new Set([
    "waiting_worker",
    "waiting_tool",
    "waiting_user",
    "verifying",
    "pausing",
    "blocked",
    "failed",
    "cancelling",
  ]),
  waiting_worker: new Set(["running", "verifying", "pausing", "blocked", "failed", "cancelling"]),
  waiting_tool: new Set(["running", "verifying", "pausing", "blocked", "failed", "cancelling"]),
  waiting_user: new Set(["running", "pausing", "blocked", "failed", "cancelling"]),
  verifying: new Set(["running", "pausing", "blocked", "completed", "failed", "cancelling"]),
  pausing: new Set(["paused", "failed", "cancelling"]),
  paused: new Set(["queued", "cancelling", "cancelled"]),
  // blocked → paused: an owner pause of a stopped goal must be a state, not only a ledger note.
  blocked: new Set(["queued", "paused", "cancelling", "cancelled"]),
  completed: new Set(),
  failed: new Set(),
  cancelling: new Set(["cancelled", "failed"]),
  cancelled: new Set(),
};

export function isLongRunStatus(value: unknown): value is LongRunStatus {
  return typeof value === "string" && (LONG_RUN_STATUSES as readonly string[]).includes(value);
}

export function isLongRunPauseReason(value: unknown): value is LongRunPauseReason {
  return typeof value === "string" && (LONG_RUN_PAUSE_REASONS as readonly string[]).includes(value);
}

export function canTransitionLongRun(from: LongRunStatus, to: LongRunStatus): boolean {
  return from === to || LONG_RUN_TRANSITIONS[from].has(to);
}

export function assertLongRunTransition(from: LongRunStatus, to: LongRunStatus): void {
  if (!canTransitionLongRun(from, to)) {
    throw new Error(`long_run_transition_invalid:${from}->${to}`);
  }
}

export const LONG_RUN_TASK_STATES = [
  "todo",
  "doing",
  "waiting_worker",
  "waiting_tool",
  "waiting_user",
  "verifying",
  "blocked",
  "completed",
  "failed",
  "cancelled",
] as const;
export type LongRunTaskState = (typeof LONG_RUN_TASK_STATES)[number];

export const LONG_RUN_OPEN_TASK_STATES: ReadonlySet<LongRunTaskState> = new Set([
  "todo",
  "doing",
  "waiting_worker",
  "waiting_tool",
  "waiting_user",
  "verifying",
  "blocked",
]);

export const LONG_RUN_WORKER_ROLES = [
  "controller",
  "specialist",
  "verifier",
  "executor",
  "multimodal",
] as const;
export type LongRunWorkerRole = (typeof LONG_RUN_WORKER_ROLES)[number];

export const LONG_RUN_WORKER_STATES = [
  "provisioning",
  "idle",
  "running",
  "waiting",
  "blocked",
  "completed",
  "failed",
  "interrupted",
  "cancelled",
] as const;
export type LongRunWorkerState = (typeof LONG_RUN_WORKER_STATES)[number];

export const LONG_RUN_ATTEMPT_STATES = [
  "running",
  "completed",
  "failed",
  "interrupted",
  "cancelled",
  "uncertain",
] as const;
export type LongRunAttemptState = (typeof LONG_RUN_ATTEMPT_STATES)[number];

export const LONG_RUN_MESSAGE_KINDS = [
  "task",
  "result",
  "question",
  "steer",
  "cancel",
  "receipt",
] as const;
export type LongRunMessageKind = (typeof LONG_RUN_MESSAGE_KINDS)[number];

export const LONG_RUN_VERDICTS = ["passed", "failed", "inconclusive"] as const;
export type LongRunVerificationVerdict = (typeof LONG_RUN_VERDICTS)[number];

export const RUNTIME_FEATURES = [
  "session.resident",
  "session.native_resume",
  "stream.input",
  "stream.output",
  "turn.interrupt",
  "permission.relay",
  "context.compact",
  "snapshot.export",
  "tool.idempotency",
  "worker.child",
  "worker.message",
] as const;
export type RuntimeFeature = (typeof RUNTIME_FEATURES)[number];
export type RuntimeFeatureSupport = "supported" | "unsupported" | "unknown";

export interface RuntimeAdapterDescriptor {
  schemaVersion: typeof RUNTIME_ADAPTER_SCHEMA_VERSION;
  runtimeKind: string;
  executionLocation: LongRunExecutionLocation;
  features: Record<RuntimeFeature, RuntimeFeatureSupport>;
  limits: {
    maxConcurrentTurns?: number;
    maxContextTokens?: number;
  };
  detectedFrom: "live-probe" | "builtin-contract" | "server-registry";
}

export interface LongRunWorkspaceBinding {
  projectId: string | null;
  cwd: string | null;
  revision: string | null;
}

/**
 * Desktop-local selector identity captured from Main after runtime selection.
 * `LongRunRuntimeSelection.source` remains a topology scope; this separate
 * binding is the exact executable/provider selection that may be replayed.
 */
export interface DesktopExactRuntimeBinding {
  schemaVersion: "agentlas.desktop-exact-runtime-binding.v1";
  kind: string;
  backend: string | null;
  source: string;
  model: string | null;
  effort: string | null;
  longContext: boolean;
  acpAgentId: string | null;
}

export interface LongRunRuntimeSelection {
  kind: string;
  backend?: string | null;
  model?: string | null;
  effort?: string | null;
  source: "local" | "cloud" | "hub" | "builtin";
  capabilityDescriptorId?: string | null;
  desktopRuntimeBinding?: DesktopExactRuntimeBinding;
}

export interface LongRunWorkerBinding {
  workerId: string;
  runId: string;
  parentWorkerId: string | null;
  taskId: string | null;
  role: LongRunWorkerRole;
  agentDefinitionId: string | null;
  agentRelease: {
    version: string;
    packageHash: string;
    contentHash: string;
  } | null;
  runtimeSelection: LongRunRuntimeSelection;
  workspaceBinding: LongRunWorkspaceBinding;
  permissionProfile: string;
  attempt: number;
  state: LongRunWorkerState;
}

export interface LongRunBudget {
  maxCycles: number | null;
  maxCostUsd: number | null;
  wallclockDeadline: string | null;
  maxWorkers: number | null;
  /**
   * Segment allowance (shared/segment-budget.ts). Absent/null = the run has none, which is every run that did not opt in.
   * Present: the run parks `paused`/`budget` when a segment allowance is spent and the owner extends it.
   */
  segment?: SegmentBudgetState | null;
}

export interface ContinuityCapsule {
  schemaVersion: "agentlas.continuity-capsule.v1" | "agentlas.continuity-capsule.v2";
  runId: string;
  workerId: string;
  taskId: string | null;
  attempt: number;
  goalContractRef: string;
  compactedContextRef: string | null;
  openQuestions: string[];
  artifactRefs: string[];
  evidenceRefs: string[];
  toolInvocationRefs: string[];
  workspaceFingerprint: string;
  nativeCoordinate: { kind: string; id: string } | null;
  lastCommittedEventSeq: number;
  /** v1 absence is unknown; path identity is not a content observation. */
  pathHash?: string;
  observedContentSnapshot?: { scope: "loaded-instructions"; digest: string; files: Array<{ sourceRef: string; contentHash: string }> } | null;
  originalConstraintsRef?: string | null;
  originalConstraints?: string | null;
  plan?: RuntimePlanSnapshot | null;
  instructionSnapshot?: InstructionSnapshot | null;
  artifactVersions?: CheckpointArtifactVersion[];
  historyRangeRef?: { chatId: string; firstMessageId: string | null; lastMessageId: string | null; messageCount: number } | null;
}

export function defaultRuntimeFeatureMap(): Record<RuntimeFeature, RuntimeFeatureSupport> {
  return Object.fromEntries(RUNTIME_FEATURES.map((feature) => [feature, "unknown"])) as Record<
    RuntimeFeature,
    RuntimeFeatureSupport
  >;
}

export function normalizeLongRunCriteria(value: readonly string[]): string[] {
  return value
    .map((item) => item.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}
