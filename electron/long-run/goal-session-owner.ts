
/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type goalContinuationSessionIdentityTsSig = (input: {
  chatId: string;
  goalId: string;
  goalRevision: number;
  workspacePath: string;
  runtime: { kind: string; backend: string; source: string; acpAgentId?: string | null;
    model?: string | null };
  permission: "read" | "write" | "full" | null;
  baseSeed: string;
  invocationRunId: string;
}) => { ownerId: string; fingerprintSeed: string; reusable: boolean };

// ---- Rust group `one` (AGENTLAS_RUST_ONE; agentlas-core crates/desktop-longrun). The TypeScript originals above keep the *Ts names. ----
import { rustRequired } from "../rust-core/gate";
import { longrunRust } from "../rust-core/one-call";
export function goalContinuationSessionIdentity(...args: Parameters<goalContinuationSessionIdentityTsSig>): ReturnType<goalContinuationSessionIdentityTsSig> {
  return rustRequired("one", "longrun.goal-session-owner.goalContinuationSessionIdentity", (core) => longrunRust<ReturnType<goalContinuationSessionIdentityTsSig>>(core, "session_identity", { ...args[0] }));
}
