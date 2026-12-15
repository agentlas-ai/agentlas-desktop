/*
 * Codex turn failures as typed RunnerFailures (audit 31 A1 C8.1/C3.5, A5 idea 6; plan R-058 AS, R-007, R-070).
 *
 * The app-server names why a turn failed in `turn.error.codexErrorInfo` (and in the `error` notification). Until
 * 1.3.53 only six literals were read and folded into quota/auth/refused/exit with no providerCode, so rate limits,
 * overload, stream disconnects and context overflow were all "exit" and nothing downstream could key a recovery on them.
 * Every value of the 0.163.0 schema (`codex app-server generate-json-schema`: 15 enum values + 5 structured variants)
 * now maps to a kind and a stable lower-case providerCode (`codex_<snake_case>`), from a table the compiler checks for
 * exhaustiveness. A value a newer CLI adds keeps its own code (`codex_<snake_case>`, kind exit), never a guessed one.
 *
 * Two causes have no codexErrorInfo of their own and are read from the protocol's fixed rendering of a typed error,
 * exact template only (never a prose search):
 *   - ResponseIncompleteError: codex-rs protocol/src/error.rs `#[error("Incomplete response returned, reason: {reason}")]`;
 *     `to_codex_protocol_error` maps it to `other`, and `codex exec --json` carries no code at all. Reason
 *     `max_output_tokens` is the output-token cap (production 1.3.49 run 5d37e4cc: a teammate cut at 128,000 output
 *     tokens after 62 minutes).
 *   - ContextWindowExceeded on `codex exec --json` (no codexErrorInfo on exec): its Display prefix is the one Codex's own
 *     input-limit classifier matches (error.rs comment "The iOS input-limit classifier matches this message's ASCII prefix").
 */
import type { RunnerFailure, RunnerFailureKind } from "./runner";
import { rustCall, rustRequired } from "../rust-core/gate";
import { runtimeRust } from "../rust-core/runtime-call";

/** The output-token cap cut this reply. Matches team-step-settlement isOutputLimitCode (`…_output_limit_…`). */
export const CODEX_OUTPUT_LIMIT_CODE = "codex_output_limit_exceeded";
/** The model's context window ran out (codexErrorInfo contextWindowExceeded, or exec's typed rendering of it). */
export const CODEX_CONTEXT_WINDOW_CODE = "codex_context_window_exceeded";

/**
 * Request throttling (codexErrorInfo rateLimitExceeded, HTTP 429 variants): RunnerFailureKind "rate_limit" (docs 31 W1,
 * shared/turn-settlement.ts bounds its retries). Codex's turn error carries no Retry-After, so no retryAfterHint is set
 * (Codex already retried with the server's delay before it failed the turn).
 */
const RATE_LIMIT_KIND: RunnerFailureKind = "rate_limit";

/** The CodexErrorInfo names of codex-cli 0.163.0 (stable and --experimental schemas are identical here), plus two
 *  codex-rs main added after 0.163.0 (bioPolicy, invalidPrompt). */
export type CodexErrorInfoName =
  | "contextWindowExceeded" | "sessionBudgetExceeded" | "usageLimitExceeded" | "rateLimitExceeded" | "flexUnavailable"
  | "serverOverloaded" | "cyberPolicy" | "misalignmentPolicyViolation" | "tooManyDenials" | "internalServerError"
  | "unauthorized" | "badRequest" | "threadRollbackFailed" | "sandboxError" | "other"
  | "httpConnectionFailed" | "responseStreamConnectionFailed" | "responseStreamDisconnected"
  | "responseTooManyFailedAttempts" | "activeTurnNotSteerable"
  | "bioPolicy" | "invalidPrompt";

/** Kind per CodexErrorInfo. A `Record` over the union: a name added to the type without a row does not compile. */
export const CODEX_ERROR_INFO_KINDS: Readonly<Record<CodexErrorInfoName, RunnerFailureKind>> = Object.freeze({
  contextWindowExceeded: "refused",          // same kind as BYOK/serving model_context_capacity_exceeded
  sessionBudgetExceeded: "quota",
  usageLimitExceeded: "quota",
  rateLimitExceeded: RATE_LIMIT_KIND,
  flexUnavailable: "unavailable",
  serverOverloaded: "unavailable",           // "Selected model is at capacity": transient, Codex already retried it
  cyberPolicy: "refused",
  misalignmentPolicyViolation: "refused",
  tooManyDenials: "refused",                 // the turn stopped after repeated approval denials
  internalServerError: "unavailable",
  unauthorized: "auth",
  badRequest: "unsupported",                 // unsupported operation, thread not found, agent limit
  threadRollbackFailed: "exit",
  sandboxError: "exit",
  other: "exit",
  httpConnectionFailed: "unavailable",       // refined by httpStatusCode below
  responseStreamConnectionFailed: "unavailable",
  responseStreamDisconnected: "unavailable",
  responseTooManyFailedAttempts: "unavailable",
  activeTurnNotSteerable: "unavailable",     // another non-steerable turn (review, compact) holds the thread
  bioPolicy: "refused",
  invalidPrompt: "unsupported",
});

/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type codexErrorInfoCodeTsSig = (name: string) => string;

/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type readCodexErrorInfoTsSig = (info: unknown) => { name: string; httpStatus: number | null } | null;

/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type codexIncompleteResponseReasonTsSig = (message: unknown) => string | null;

/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type codexTurnErrorFailureTsSig = (error: { message?: unknown; additionalDetails?: unknown; codexErrorInfo?: unknown } | null | undefined) => RunnerFailure;

/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type codexExecTypedFailureTsSig = (message: unknown) => RunnerFailure | null;

/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type codexTurnStartRefusalFailureTsSig = (refusal: { code?: unknown; message?: unknown; data?: unknown }) => RunnerFailure;

/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type codexTurnStartRefusalIsBusyTsSig = (refusal: { data?: unknown }) => boolean;

export function isCodexOutputLimitFailure(failure: RunnerFailure | null | undefined): boolean {
  return failure?.providerCode === CODEX_OUTPUT_LIMIT_CODE;
}
export function isCodexContextOverflowFailure(failure: RunnerFailure | null | undefined): boolean {
  return failure?.providerCode === CODEX_CONTEXT_WINDOW_CODE;
}

/**
 * Why a Codex turn ran on `codex exec` although the app-server path was eligible (plan R-070). A typed receipt
 * (status line + model-call ledger `transportFallback`), so the downgrade (no live approvals, no steering) is never
 * silent and a refusal it follows stays visible.
 */
export type CodexExecFallbackReason =
  | "app_server_start_failed"        // spawn/initialize of the app-server failed before any thread
  | "app_server_pre_dispatch_failed" // thread start/resume/bind failed before turn/start was sent
  | "resume_refused";                // thread/resume refused (writer busy, lost rollout): a fresh exec session

export interface CodexExecFallback {
  reason: CodexExecFallbackReason;
  /** JSON-RPC error code of the refusal, when there was one. */
  rpcCode?: number;
  /** A typed sub-reason (the resume refusal class, the refusal's codexErrorInfo code). */
  detail?: string;
}

const DETAIL_RE = /^[a-z][a-z0-9_]{0,63}$/;

/** The receipt line. Machine values only. */
function codexExecFallbackStatusTs(fallback: CodexExecFallback): string {
  const detail = fallback.detail && DETAIL_RE.test(fallback.detail) ? ` detail=${fallback.detail}` : "";
  const rpc = Number.isInteger(fallback.rpcCode) ? ` rpc=${fallback.rpcCode}` : "";
  return `[runtime-fallback] kind=codex from=app-server to=exec reason=${fallback.reason}${rpc}${detail}`;
}

/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type codexExecFallbackLedgerValueTsSig = (fallback: CodexExecFallback) => string;

// ---- Rust runtime group (AGENTLAS_RUST_RUNTIME; crates/desktop-runtime). The TypeScript originals above keep the *Ts names. ----
export function codexErrorInfoCode(...args: Parameters<codexErrorInfoCodeTsSig>): ReturnType<codexErrorInfoCodeTsSig> {
  return rustRequired("runtime", "runtime.codex.error_code", (core) => runtimeRust(core, "codex.error_code", args));
}
export function readCodexErrorInfo(...args: Parameters<readCodexErrorInfoTsSig>): ReturnType<readCodexErrorInfoTsSig> {
  return rustRequired("runtime", "runtime.codex.error_info", (core) => runtimeRust(core, "codex.error_info", args));
}
export function codexIncompleteResponseReason(...args: Parameters<codexIncompleteResponseReasonTsSig>): ReturnType<codexIncompleteResponseReasonTsSig> {
  return rustRequired("runtime", "runtime.codex.incomplete", (core) => runtimeRust(core, "codex.incomplete", args));
}
export function codexTurnErrorFailure(...args: Parameters<codexTurnErrorFailureTsSig>): ReturnType<codexTurnErrorFailureTsSig> {
  return rustRequired("runtime", "runtime.codex.turn_error", (core) => runtimeRust(core, "codex.turn_error", args));
}
export function codexExecTypedFailure(...args: Parameters<codexExecTypedFailureTsSig>): ReturnType<codexExecTypedFailureTsSig> {
  return rustRequired("runtime", "runtime.codex.exec_typed", (core) => runtimeRust(core, "codex.exec_typed", args));
}
export function codexTurnStartRefusalFailure(...args: Parameters<codexTurnStartRefusalFailureTsSig>): ReturnType<codexTurnStartRefusalFailureTsSig> {
  return rustRequired("runtime", "runtime.codex.refusal", (core) => runtimeRust(core, "codex.refusal", args));
}
export function codexTurnStartRefusalIsBusy(...args: Parameters<codexTurnStartRefusalIsBusyTsSig>): ReturnType<codexTurnStartRefusalIsBusyTsSig> {
  return rustRequired("runtime", "runtime.codex.refusal_busy", (core) => runtimeRust(core, "codex.refusal_busy", args));
}
export function codexExecFallbackStatus(...args: Parameters<typeof codexExecFallbackStatusTs>): ReturnType<typeof codexExecFallbackStatusTs> {
  return rustCall("runtime", "runtime.codex.fb_status", () => codexExecFallbackStatusTs(...args), (core) => runtimeRust(core, "codex.fb_status", args));
}
export function codexExecFallbackLedgerValue(...args: Parameters<codexExecFallbackLedgerValueTsSig>): ReturnType<codexExecFallbackLedgerValueTsSig> {
  return rustRequired("runtime", "runtime.codex.fb_ledger", (core) => runtimeRust(core, "codex.fb_ledger", args));
}
