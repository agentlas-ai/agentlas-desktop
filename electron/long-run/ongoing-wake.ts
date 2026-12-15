import type { LongRunTaskCheckpoint } from "../../shared/long-run-checkpoint";
import type { RuntimePlanSnapshot } from "../../shared/runtime-plan";
import type { InvocationEffectBoundary } from "../invocation/effect-boundary-reader";

const DEFAULT_CYCLE_MS = 30 * 60_000;
const MIN_CYCLE_MS = 60_000;
const MAX_CYCLE_MS = 24 * 60 * 60_000;

/** A plan's time is descriptive until the same episode's checkpoint and live
 * Main effect receipt bind it to the current Goal. Invalid/stale data retains
 * the existing bounded observation cadence, never an earlier action grant. */
export function ongoingCycleWakeAtTs(input: {
  now: number; runId: string; goalRevision: number; invocationRunId: string;
  plan: RuntimePlanSnapshot | null; checkpoint: LongRunTaskCheckpoint | null;
  effectBoundary: Pick<InvocationEffectBoundary, "invocationRunId" | "effects" | "snapshotDigest" | "receiptEventId"> | null;
  /** Main compared canonical verified content, never model text or event ids. */
  usefulProgress?: boolean;
}): string {
  const fallback = new Date(input.now + DEFAULT_CYCLE_MS).toISOString();
  const { plan, checkpoint, effectBoundary: boundary } = input;
  const strategy = plan?.episodeStrategy;
  const wake = strategy?.nextWakeAt;
  const wakeMs = typeof wake === "string" ? Date.parse(wake) : NaN;
  if (!plan || plan.schemaVersion !== "agentlas.runtime-plan.v1" || plan.runId !== input.runId
    || plan.goalRevision !== input.goalRevision || !Number.isSafeInteger(plan.revision) || plan.revision < 1
    || !strategy || strategy.schemaVersion !== "agentlas.ongoing-episode-strategy.v1"
    || strategy.goalRevision !== input.goalRevision || strategy.invocationRunId !== input.invocationRunId
    || strategy.state === "unknown"
    || !checkpoint || checkpoint.schemaVersion !== "agentlas.task-checkpoint.v2"
    || checkpoint.capsule.runId !== input.runId || checkpoint.capsule.plan?.revision !== plan.revision
    || checkpoint.goalRevision !== input.goalRevision || checkpoint.invocationRunId !== input.invocationRunId
    || checkpoint.sideEffects.state !== "settled"
    || checkpoint.sideEffects.boundary?.invocationRunId !== input.invocationRunId
    || !boundary || boundary.invocationRunId !== input.invocationRunId || boundary.effects !== "settled"
    || !boundary.snapshotDigest || !boundary.receiptEventId
    || strategy.effectBoundaryDigest !== boundary.snapshotDigest
    || strategy.effectReceiptEventId !== boundary.receiptEventId
    || checkpoint.sideEffects.boundary.snapshotDigest !== boundary.snapshotDigest
    || checkpoint.sideEffects.boundary.receiptEventId !== boundary.receiptEventId) return fallback;
  // A new verified observation can justify the next useful repair/evidence
  // step. Same observations and unknown states retain the quiet cadence.
  // Explicit waits are not refined here: registration rejects existing waits.
  if (input.usefulProgress === true && checkpoint.disposition === "retry_required"
    && ["repair_verified_failure", "gather_missing_evidence"].includes(strategy.nextAction)
    && strategy.nextWakeAt === null) return new Date(input.now + MIN_CYCLE_MS).toISOString();
  if (strategy.nextAction !== "wait_observe" || checkpoint.disposition !== "cycle_completed"
    || !Number.isFinite(wakeMs) || wakeMs < input.now + MIN_CYCLE_MS
    || wakeMs > input.now + MAX_CYCLE_MS || wake !== new Date(wakeMs).toISOString()) return fallback;
  return wake;
}

// ---- Rust group `one` (AGENTLAS_RUST_ONE; agentlas-core crates/desktop-longrun). The TypeScript originals above keep the *Ts names. ----
import { rustCall } from "../rust-core/gate";
import { longrunRust, localZoneIsFixed, localOffsetMinutesAt } from "../rust-core/one-call";
export function ongoingCycleWakeAt(...args: Parameters<typeof ongoingCycleWakeAtTs>): ReturnType<typeof ongoingCycleWakeAtTs> {
  return rustCall("one", "longrun.ongoing-wake.ongoingCycleWakeAt", () => ongoingCycleWakeAtTs(...args), (core) => longrunRust<ReturnType<typeof ongoingCycleWakeAtTs>>(core, "ongoing_wake", { ...args[0], $tz: localOffsetMinutesAt(Date.now()) }), { eligible: localZoneIsFixed() });
}
