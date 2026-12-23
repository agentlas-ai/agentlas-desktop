/**
 * Making an automation from words, and changing the steps of one by a sentence, from the paired phone: the desktop's own interview (renderer
 * DescribeAutomation) and its change request (automation/flow). The built steps stay on this computer - they carry code, places and accounts -
 * and the phone is told what they do. Asked again after a lost answer every method says how the draft stands; nothing is done twice:
 * `key` names one start, and `step` names the question or plan the person answered.
 */
export const MOBILE_AUTOMATION_DESCRIBE_CAPABILITY = "automation-describe-v1";
export const MOBILE_AUTOMATION_DESCRIBE_WRITE_METHODS = [
  "automations.describe.start", "automations.describe.answer", "automations.describe.revise",
  "automations.describe.save", "automations.describe.recover", "automations.describe.close",
] as const;
export const MOBILE_AUTOMATION_DESCRIBE_METHODS = ["automations.describe.get", ...MOBILE_AUTOMATION_DESCRIBE_WRITE_METHODS] as const;

/** The Rust wire table of the bridge does not list these methods and would refuse the frame (electron/mobile-bridge/rust-service.ts). */
export function isMobileAutomationDescribeMethod(method: unknown): boolean {
  return (MOBILE_AUTOMATION_DESCRIBE_METHODS as readonly unknown[]).includes(method);
}

export const MOBILE_DESCRIBE_TEXT_CHARS = 4_000;
export const MOBILE_DESCRIBE_ROUNDS = 6;

export interface MobileAutomationDraftStep {
  title: string;
  /** It changes something outside, and nobody is asked when it does. */
  outside: boolean;
  /** Who does it, by name; null when no one in particular. */
  who: string | null;
  /** The kind of worker it still needs. */
  whoMissing: string | null;
  checks: Array<{ text: string; mustNot: boolean }>;
}
export type MobileAutomationDraftPhase =
  /** The model works: on the questions, the plan or the change. */
  | "thinking"
  | "asking"
  /** A plan, or a proposed change, waits for the person. */
  | "ready"
  /** It is tried once before it is saved. */
  | "checking"
  /** That try met a step that does not work yet. */
  | "blocked"
  /** There is nothing to go on from; `problem` says why. */
  | "failed"
  | "saved";
export interface MobileAutomationDraft {
  draftId: string;
  step: number;
  /** null for a new automation. */
  automationId: string | null;
  request: string;
  phase: MobileAutomationDraftPhase;
  /** The steps decided so far, while it works. */
  liveSteps: string[];
  round: number;
  maxRounds: number;
  questions: Array<{ id: string; question: string; why: string; choices: string[] }>;
  plan: { name: string; goal: string; whenKo: string; whenEn: string; byClock: boolean; steps: MobileAutomationDraftStep[] } | null;
  change: { rationale: string; added: string[]; removed: string[]; changed: string[]; risks: string[] } | null;
  blocked: {
    summary: string; question: string;
    options: Array<{ actionId: string; kind: string; label: string }>;
    /** What only the person at the computer can do (a sign-in window, a system permission). */
    atComputer: string[];
  } | null;
  problem: { reason: string; nextAction: string } | null;
  saved: { automationId: string; name: string } | null;
}
/** `changed`: the draft went on meanwhile, as `draft` says. */
export type MobileAutomationDescribeRefusal = "not_found" | "automation_not_found" | "no_steps" | "changed";
export type MobileAutomationDescribeReply =
  | { ok: true; draft: MobileAutomationDraft | null }
  | { ok: false; code: MobileAutomationDescribeRefusal; draft?: MobileAutomationDraft };

const only = (value: Record<string, unknown>, keys: readonly string[]): boolean => Object.keys(value).every((key) => keys.includes(key));
const name = (value: unknown): boolean => typeof value === "string" && /^[A-Za-z0-9_.:-]{1,256}$/.test(value);
const words = (value: unknown): boolean => typeof value === "string" && value.trim().length > 0 && value.length <= MOBILE_DESCRIBE_TEXT_CHARS && !/[\u0000\u000b\u000c\u000e-\u001f]/.test(value);

export function validateMobileAutomationDescribeParams(method: string, params: Record<string, unknown>): string | null {
  const at = (...more: string[]): string | null => !only(params, ["draftId", "step", ...more]) ? `${method} has unknown fields`
    : !name(params.draftId) ? "draftId must be an id" : !Number.isInteger(params.step) || (params.step as number) < 0 ? "step must be a count" : null;
  switch (method) {
    case "automations.describe.start":
      return !only(params, ["key", "automationId", "request"]) ? `${method} accepts only key, automationId and request`
        : !name(params.key) ? "key must be an id" : params.automationId !== null && !name(params.automationId) ? "automationId must be an id or null"
          : words(params.request) ? null : `request must be text of at most ${MOBILE_DESCRIBE_TEXT_CHARS} characters`;
    case "automations.describe.get":
      return !only(params, ["draftId"]) ? `${method} accepts only draftId` : params.draftId === null || name(params.draftId) ? null : "draftId must be an id or null";
    case "automations.describe.answer": {
      const rows = params.answers;
      return at("answers") ?? (Array.isArray(rows) && rows.length >= 1 && rows.length <= 12 && rows.every((row) => row && typeof row === "object" && !Array.isArray(row)
        && only(row as Record<string, unknown>, ["id", "answer"]) && typeof (row as { id?: unknown }).id === "string" && (row as { id: string }).id.length <= 256
        && words((row as { answer?: unknown }).answer)) ? null : "answers must name each question and its answer");
    }
    case "automations.describe.revise":
      return at("note") ?? (words(params.note) ? null : `note must be text of at most ${MOBILE_DESCRIBE_TEXT_CHARS} characters`);
    case "automations.describe.save":
      return at("asIs") ?? (typeof params.asIs === "boolean" ? null : "asIs must be true or false");
    case "automations.describe.recover":
      return at("actionId") ?? (typeof params.actionId === "string" && params.actionId.length >= 1 && params.actionId.length <= 256 ? null : "actionId must be an id");
    case "automations.describe.close":
      return !only(params, ["draftId"]) ? `${method} accepts only draftId` : name(params.draftId) ? null : "draftId must be an id";
    default:
      return null;
  }
}
