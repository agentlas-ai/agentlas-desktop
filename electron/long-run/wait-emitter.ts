import { composeDeclaredPrompt, type PromptOrderingMetadata } from "../runtime/prompt-order";
/** Model output requests a wait; only the host can accept/persist it. No
 * permission, execution, completion or notification authority is encoded here. */
export type GoalWaitSubject =
  | { kind: "invocation"; invocationRunId: string; chatId: string }
  | { kind: "artifact"; artifactId: string }
  | { kind: "timer"; notBefore: string }
  /** A saved graph that reads a value on its own schedule; the Goal wakes when its output changes. */
  | { kind: "automation"; automationId: string };
export interface GoalWaitIntent {
  schemaVersion: "agentlas.goal-wait-intent.v1";
  subject: GoalWaitSubject;
  condition: "terminal" | "changed" | "due";
  nextAction: string;
  deadline: string | null;
}
export type ParsedGoalWait = { status: "requested"; intent: GoalWaitIntent } | { status: "invalid"; reason: string };
const marker = /```agentlas-goal-wait\s*\n([\s\S]*?)```/g;
const identifier = (value: unknown): value is string => typeof value === "string" && value.trim() === value && value.length > 0 && value.length <= 512;
export function stripGoalWaitDisplayTextTs(text: string): string {
  const start = text.indexOf("```agentlas-goal-wait");
  return start < 0 ? text : text.slice(0, start).trimEnd();
}
export function parseGoalWaitIntentTs(text: string): { text: string; request: ParsedGoalWait | null } {
  const matches = [...text.matchAll(marker)];
  if (!matches.length) return { text: stripGoalWaitDisplayTextTs(text), request: text.includes("```agentlas-goal-wait") ? { status: "invalid", reason: "goal_wait_request_malformed" } : null };
  const cleaned = text.replace(marker, "").trim();
  const invalid = (reason: string) => ({ text: cleaned, request: { status: "invalid" as const, reason } });
  if (matches.length !== 1 || cleaned.includes("```agentlas-goal-wait") || matches[0][1].length > 8192) return invalid("goal_wait_request_ambiguous");
  try {
    const value: unknown = JSON.parse(matches[0][1]);
    if (!value || typeof value !== "object" || Array.isArray(value)) return invalid("goal_wait_request_invalid");
    const item = value as Record<string, unknown>, subject = item.subject as Record<string, unknown> | undefined;
    if (item.schemaVersion !== "agentlas.goal-wait-intent.v1" || !subject || typeof subject !== "object" || Array.isArray(subject)
      || typeof item.nextAction !== "string" || !item.nextAction.trim() || item.nextAction.length > 2000
      || (item.deadline !== null && (typeof item.deadline !== "string" || !Number.isFinite(Date.parse(item.deadline))))) return invalid("goal_wait_request_invalid");
    if (Object.keys(item).some(key => !["schemaVersion", "subject", "condition", "nextAction", "deadline"].includes(key))) return invalid("goal_wait_request_unknown_field");
    let bound: GoalWaitSubject;
    if (subject.kind === "invocation" && identifier(subject.invocationRunId) && identifier(subject.chatId) && item.condition === "terminal"
      && Object.keys(subject).every(key => ["kind", "invocationRunId", "chatId"].includes(key))) {
      bound = { kind: "invocation", invocationRunId: subject.invocationRunId, chatId: subject.chatId };
    } else if (subject.kind === "artifact" && identifier(subject.artifactId) && item.condition === "changed"
      && Object.keys(subject).every(key => ["kind", "artifactId"].includes(key))) {
      bound = { kind: "artifact", artifactId: subject.artifactId };
    } else if (subject.kind === "automation" && identifier(subject.automationId) && item.condition === "changed"
      && Object.keys(subject).every(key => ["kind", "automationId"].includes(key))) {
      bound = { kind: "automation", automationId: subject.automationId };
    } else if (subject.kind === "timer" && typeof subject.notBefore === "string" && Number.isFinite(Date.parse(subject.notBefore))
      && item.condition === "due" && Object.keys(subject).every(key => ["kind", "notBefore"].includes(key))) {
      bound = { kind: "timer", notBefore: new Date(subject.notBefore).toISOString() };
    } else return invalid("goal_wait_subject_unsupported");
    return { text: cleaned, request: { status: "requested", intent: { schemaVersion: "agentlas.goal-wait-intent.v1",
      subject: bound, condition: item.condition, nextAction: item.nextAction.trim(), deadline: item.deadline as string | null } } };
  } catch { return invalid("goal_wait_request_malformed"); }
}








/** A settled model proposal is data, never Goal or execution authority. */
export function parseGoalWaitProposalTs(value: unknown): ParsedGoalWait | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  if (item.status === "invalid") return Object.keys(item).every(key => key === "status" || key === "reason")
    && typeof item.reason === "string" && /^goal_wait_[a-z_]{1,96}$/.test(item.reason)
    ? { status: "invalid", reason: item.reason } : null;
  if (item.status !== "requested" || Object.keys(item).some(key => key !== "status" && key !== "intent")) return null;
  try {
    const encoded = JSON.stringify(item.intent);
    if (!encoded || encoded.length > 8192) return null;
    const parsed = parseGoalWaitIntentTs("```agentlas-goal-wait\n" + encoded + "\n```").request;
    return parsed?.status === "requested" ? parsed : null;
  } catch { return null; }
}

export const GOAL_WAIT_PROTOCOL_MODULE = { id: "goal.wait.protocol", revision: 2, stability: "configuration",
  changeTriggers: ["release", "goal-revision"] } as const satisfies PromptOrderingMetadata;

export function goalWaitProtocol(_lifecycle?: "finite" | "ongoing" | null): string {
  return composeDeclaredPrompt([{ ...GOAL_WAIT_PROTOCOL_MODULE, text: `Goal wait: request a later observation or work cycle through the host block below. The host returns a registration receipt.
One block max:
\`\`\`agentlas-goal-wait
{"schemaVersion":"agentlas.goal-wait-intent.v1","subject":{"kind":"invocation","invocationRunId":"observed ID","chatId":"observed chat ID"},"condition":"terminal","nextAction":"what to inspect after","deadline":null}
\`\`\`
subjects: {"kind":"artifact","artifactId":"ID"} + "changed" | {"kind":"automation","automationId":"saved graph ID"} + "changed" (graph reads a value on its own schedule with no agent step; host wakes this Goal when its output changes) | {"kind":"timer","notBefore":"future ISO"} + "due" (later observation or next work cycle)
deadline: ISO or null. An explicit user Stop cancels the wait.` }]);
}

/**
 * Recorded planning metadata; it does not impose a second timer cutoff or request renewed approval.
 */
export function goalDeadlineWaitClauseTs(deadlineAt: string): string {
  return `plan.recordedDeadline: ${deadlineAt}; next observation or work cycle: {"kind":"timer","notBefore":"future ISO"} + "due"; use the requested notBefore`;
}

// ---- Rust group `one` (AGENTLAS_RUST_ONE; agentlas-core crates/desktop-longrun). The TypeScript originals above keep the *Ts names. ----
import { rustCall } from "../rust-core/gate";
import { longrunRust, localZoneIsFixed, localOffsetMinutesAt } from "../rust-core/one-call";
export function stripGoalWaitDisplayText(...args: Parameters<typeof stripGoalWaitDisplayTextTs>): ReturnType<typeof stripGoalWaitDisplayTextTs> {
  return rustCall("one", "longrun.wait-emitter.stripGoalWaitDisplayText", () => stripGoalWaitDisplayTextTs(...args), (core) => longrunRust<ReturnType<typeof stripGoalWaitDisplayTextTs>>(core, "wait_strip", { text: args[0] }));
}
export function parseGoalWaitIntent(...args: Parameters<typeof parseGoalWaitIntentTs>): ReturnType<typeof parseGoalWaitIntentTs> {
  return rustCall("one", "longrun.wait-emitter.parseGoalWaitIntent", () => parseGoalWaitIntentTs(...args), (core) => longrunRust<ReturnType<typeof parseGoalWaitIntentTs>>(core, "wait_parse", { text: args[0], $tz: localOffsetMinutesAt(Date.now()) }), { eligible: localZoneIsFixed() });
}
export function parseGoalWaitProposal(...args: Parameters<typeof parseGoalWaitProposalTs>): ReturnType<typeof parseGoalWaitProposalTs> {
  return rustCall("one", "longrun.wait-emitter.parseGoalWaitProposal", () => parseGoalWaitProposalTs(...args), (core) => longrunRust<ReturnType<typeof parseGoalWaitProposalTs>>(core, "wait_proposal", { value: args[0], $tz: localOffsetMinutesAt(Date.now()) }), { eligible: localZoneIsFixed() });
}
export function goalDeadlineWaitClause(...args: Parameters<typeof goalDeadlineWaitClauseTs>): ReturnType<typeof goalDeadlineWaitClauseTs> {
  return rustCall("one", "longrun.wait-emitter.goalDeadlineWaitClause", () => goalDeadlineWaitClauseTs(...args), (core) => longrunRust<ReturnType<typeof goalDeadlineWaitClauseTs>>(core, "wait_deadline_clause", { deadlineAt: args[0] }));
}
