/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type durableEvidenceUnavailableSentenceTsSig = (reason: string) => string;

// ---- Rust group `one` (AGENTLAS_RUST_ONE; agentlas-core crates/desktop-longrun). The TypeScript originals above keep the *Ts names. ----
import { rustRequired } from "../rust-core/gate";
import { longrunRust } from "../rust-core/one-call";
export function durableEvidenceUnavailableSentence(...args: Parameters<durableEvidenceUnavailableSentenceTsSig>): ReturnType<durableEvidenceUnavailableSentenceTsSig> {
  return rustRequired("one", "longrun.verification-wording.durableEvidenceUnavailableSentence", (core) => longrunRust<ReturnType<durableEvidenceUnavailableSentenceTsSig>>(core, "evidence_sentence", { reason: args[0] }));
}
