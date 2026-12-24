import { rustRequired } from "../rust-core/gate";
import { runtimeOutcome, settleOutcome } from "../rust-core/runtime-call";
import { ElicitationPages, elicitationPage } from "./elicitation-page";
import { askUser, type AskUserOutcome, type AskUserRequest } from "../confirm/ask-user";

export const CODEX_MCP_ELICITATION_METHOD = "mcpServer/elicitation/request" as const;

type ElicitationAction = "accept" | "decline" | "cancel";
type ElicitationReason =
  | "answered"
  | "policy-allowed"
  | "policy-denied"
  | "declined"
  | "timeout"
  | "no-surface"
  | "cancelled"
  | "invalid-request"
  | "invalid-answer"
  | "stale"
  | "unsupported";

export interface CodexMcpElicitationContext {
  chatId: string;
  threadId: string;
  turnId: string;
  unattended?: boolean;
  /** The language of the card's own words; what the tool server wrote stays as it is. */
  locale?: "ko" | "en";
  signal?: AbortSignal;
  /** The web pages this turn already opened; without it every page is asked about on its own. */
  pages?: ElicitationPages;
  /** Rechecked after the last answer, immediately before an accept response. */
  isCurrent: () => boolean;
  /**
   * Codex's own MCP tool-call approval (see codexMcpToolApprovalFrom). When present, that request is
   * answered by the same permission arbiter that answers Codex's bash/apply_patch approvals instead of
   * becoming an Accept/Decline question to the owner.
   */
  decideToolApproval?: CodexMcpToolApprovalDecider;
}

export type CodexMcpToolApprovalDecision = "allow_once" | "allow_session" | "deny";
export type CodexMcpToolApprovalDecider = (input: {
  serverName: string;
  toolName: string;
  /** The call's own arguments from the approval meta, when Codex sent them. */
  toolParams?: Record<string, unknown>;
}) => Promise<CodexMcpToolApprovalDecision>;

export interface CodexMcpElicitationResult {
  response: { action: ElicitationAction; content?: Record<string, unknown>; _meta?: Record<string, unknown> };
  receipt: {
    serverName: string;
    chatId: string;
    threadId: string;
    turnId: string;
    action: ElicitationAction;
    reason: ElicitationReason;
    fieldCount: number;
  };
}

export type CodexAskUser = (
  request: AskUserRequest,
  opts?: { unattended?: boolean; signal?: AbortSignal },
) => Promise<AskUserOutcome>;

type Choice = { value: string; label: string };
type Field = {
  key: string;
  title: string;
  description?: string;
  kind: "string" | "number" | "integer" | "boolean" | "single" | "multi";
  choices: Choice[];
  minLength?: number;
  maxLength?: number;
  format?: "email" | "uri" | "date" | "date-time";
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
};

const MAX_FIELDS = 8;
const MAX_CHOICES = 64;
const MAX_ANSWER_LENGTH = 4_000;
const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);

function record(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null ? value as Record<string, unknown> : null;
}

function boundedText(value: unknown, max = 500): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

function finiteBound(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function finiteCount(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function choicesFrom(schema: Record<string, unknown>): Choice[] | null {
  const rawEnum = Array.isArray(schema.enum) ? schema.enum : null;
  const rawOneOf = Array.isArray(schema.oneOf)
    ? schema.oneOf
    : record(schema.items) && Array.isArray(record(schema.items)?.anyOf)
      ? record(schema.items)!.anyOf as unknown[]
      : null;
  const itemEnum = record(schema.items) && Array.isArray(record(schema.items)?.enum)
    ? record(schema.items)!.enum as unknown[]
    : null;
  if (rawOneOf) {
    if (rawOneOf.length === 0 || rawOneOf.length > MAX_CHOICES) return null;
    const output: Choice[] = [];
    for (const item of rawOneOf) {
      const option = record(item);
      const value = boundedText(option?.const, 500);
      const label = boundedText(option?.title, 200);
      if (!value || !label || output.some((candidate) => candidate.value === value || candidate.label === label)) return null;
      output.push({ value, label });
    }
    return output;
  }
  const values = rawEnum ?? itemEnum;
  if (!values || values.length === 0 || values.length > MAX_CHOICES || values.some((value) => typeof value !== "string" || !value)) return null;
  const names = Array.isArray(schema.enumNames) ? schema.enumNames : [];
  return values.map((value, index) => ({ value: String(value), label: typeof names[index] === "string" && names[index] ? String(names[index]) : String(value) }));
}

function parseField(key: string, value: unknown): Field | null {
  if (!key || key.length > 200 || FORBIDDEN_KEYS.has(key)) return null;
  const schema = record(value);
  if (!schema) return null;
  const type = schema.type;
  const title = boundedText(schema.title, 200) ?? key;
  const description = boundedText(schema.description, 500) ?? undefined;
  const common = { key, title, ...(description ? { description } : {}) };
  if (type === "boolean") return { ...common, kind: "boolean", choices: [{ value: "true", label: "Yes" }, { value: "false", label: "No" }] };
  if (type === "number" || type === "integer") {
    if ((schema.minimum != null && finiteBound(schema.minimum) == null) || (schema.maximum != null && finiteBound(schema.maximum) == null)) return null;
    const minimum = finiteBound(schema.minimum);
    const maximum = finiteBound(schema.maximum);
    if (minimum != null && maximum != null && minimum > maximum) return null;
    return { ...common, kind: type, choices: [], minimum, maximum };
  }
  if (type === "array") {
    const choices = choicesFrom(schema);
    if (!choices) return null;
    if ((schema.minItems != null && finiteCount(schema.minItems) == null) || (schema.maxItems != null && finiteCount(schema.maxItems) == null)) return null;
    const minItems = finiteCount(schema.minItems);
    const maxItems = finiteCount(schema.maxItems);
    if (minItems != null && maxItems != null && minItems > maxItems) return null;
    return { ...common, kind: "multi", choices, minItems, maxItems };
  }
  if (type !== "string") return null;
  const choices = choicesFrom(schema);
  if (schema.enum !== undefined || schema.oneOf !== undefined) {
    if (!choices) return null;
    return { ...common, kind: "single", choices };
  }
  if ((schema.minLength != null && finiteCount(schema.minLength) == null) || (schema.maxLength != null && finiteCount(schema.maxLength) == null)) return null;
  const minLength = finiteCount(schema.minLength);
  const maxLength = finiteCount(schema.maxLength);
  const format = schema.format == null ? undefined : schema.format;
  if (format != null && !["email", "uri", "date", "date-time"].includes(String(format))) return null;
  if (minLength != null && maxLength != null && minLength > maxLength) return null;
  return {
    ...common,
    kind: "string",
    choices: [],
    minLength,
    maxLength,
    format: format as Field["format"],
  };
}

function parseForm(params: Record<string, unknown>): { message: string; serverName: string; fields: Field[] } | null {
  if (params.mode !== "form") return null;
  const message = boundedText(params.message, 1_200);
  const serverName = boundedText(params.serverName, 200);
  const schema = record(params.requestedSchema);
  const properties = record(schema?.properties);
  if (!message || !serverName || schema?.type !== "object" || !properties) return null;
  if (Object.keys(schema).some((key) => !["$schema", "type", "properties", "required", "additionalProperties"].includes(key))) return null;
  if (schema.additionalProperties != null && schema.additionalProperties !== false) return null;
  const required = schema.required == null ? [] : schema.required;
  if (!Array.isArray(required) || required.some((key) => typeof key !== "string" || FORBIDDEN_KEYS.has(key))) return null;
  const requiredKeys = [...new Set(required as string[])];
  if (requiredKeys.length > MAX_FIELDS || requiredKeys.some((key) => !Object.prototype.hasOwnProperty.call(properties, key))) return null;
  const fields: Field[] = [];
  for (const key of requiredKeys) {
    const field = parseField(key, properties[key]);
    if (!field) return null;
    fields.push(field);
  }
  // Validate every declared property even though optional values are omitted.
  // This prevents a malformed/prototype-bearing schema from hiding outside the
  // required subset and later being mistaken for accepted structured content.
  const propertyKeys = Object.keys(properties);
  if (propertyKeys.length > MAX_FIELDS || propertyKeys.some((key) => !parseField(key, properties[key]))) return null;
  // One field, not marked as required, is still what is being asked: "Which day?" with nothing but Accept and Decline cannot be answered.
  if (fields.length === 0 && propertyKeys.length === 1) fields.push(parseField(propertyKeys[0]!, properties[propertyKeys[0]!])!);
  return { message, serverName, fields };
}

function optionValue(field: Field, raw: string): string | null {
  const direct = field.choices.find((choice) => choice.label === raw || choice.value === raw);
  return direct?.value ?? null;
}

function parseAnswer(field: Field, answer: string): { ok: true; value: unknown } | { ok: false } {
  const raw = answer.trim();
  if (!raw || raw.length > MAX_ANSWER_LENGTH) return { ok: false };
  if (field.kind === "string") {
    if (field.minLength != null && raw.length < field.minLength) return { ok: false };
    if (field.maxLength != null && raw.length > field.maxLength) return { ok: false };
    if (field.format === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(raw)) return { ok: false };
    if (field.format === "uri") {
      try { if (!new URL(raw).protocol) return { ok: false }; } catch { return { ok: false }; }
    }
    if (field.format === "date") {
      const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(raw);
      const parsed = match ? new Date(`${raw}T00:00:00.000Z`) : null;
      if (!match || !parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== raw) return { ok: false };
    }
    if (field.format === "date-time" && (!/^\d{4}-\d{2}-\d{2}T/u.test(raw) || Number.isNaN(Date.parse(raw)))) return { ok: false };
    return { ok: true, value: raw };
  }
  if (field.kind === "number" || field.kind === "integer") {
    const value = Number(raw);
    if (!Number.isFinite(value) || (field.kind === "integer" && !Number.isInteger(value))) return { ok: false };
    if (field.minimum != null && value < field.minimum) return { ok: false };
    if (field.maximum != null && value > field.maximum) return { ok: false };
    return { ok: true, value };
  }
  if (field.kind === "boolean") {
    const value = optionValue(field, raw.toLowerCase() === "yes" ? "true" : raw.toLowerCase() === "no" ? "false" : raw.toLowerCase());
    if (value === "true") return { ok: true, value: true };
    if (value === "false") return { ok: true, value: false };
    return { ok: false };
  }
  if (field.kind === "single") {
    const value = optionValue(field, raw);
    return value == null ? { ok: false } : { ok: true, value };
  }
  const tokens = raw.split(/[\n,]/u).map((value) => value.trim()).filter(Boolean);
  const values = tokens.map((token) => optionValue(field, token));
  if (values.some((value) => value == null)) return { ok: false };
  const unique = [...new Set(values as string[])];
  if (field.minItems != null && unique.length < field.minItems) return { ok: false };
  if (field.maxItems != null && unique.length > field.maxItems) return { ok: false };
  return { ok: true, value: unique };
}

/** A card draws eight choices. */
const DRAWN_CHOICES = 8;
const WORDS = {
  en: { yes: "Yes", no: "No", accept: "Accept", decline: "Decline", multi: " Select multiple values by entering labels separated by commas.",
    choices: "Choices: ", retry: " The previous answer did not match the requested format; please try once more.",
    date: " (for example 2026-12-24)", dateTime: " (for example 2026-12-24T09:00:00+09:00)" },
  ko: { yes: "예", no: "아니요", accept: "동의", decline: "거절", multi: " 여러 개면 쉼표로 나눠 적어 주세요.",
    choices: "고를 수 있는 것: ", retry: " 방금 답은 요청한 형식에 맞지 않았어요. 한 번 더 적어 주세요.",
    date: " (예: 2026-12-24)", dateTime: " (예: 2026-12-24T09:00:00+09:00)" },
} as const;
type Words = (typeof WORDS)[keyof typeof WORDS];

function questionFor(message: string, field: Field, retry: boolean, words: Words): AskUserRequest {
  const hint = (field.kind === "multi" ? words.multi : "")
    + (field.format === "date" ? words.date : field.format === "date-time" ? words.dateTime : "")
    + (field.choices.length > DRAWN_CHOICES ? `\n${words.choices}${field.choices.map((choice) => choice.label).join(", ")}` : "");
  return {
    question: `${message}\n\n${field.title}${field.description ? ` — ${field.description}` : ""}${hint}${retry ? words.retry : ""}`,
    options: field.choices.slice(0, DRAWN_CHOICES).map((choice) => ({ label: choice.label })),
    // A choice from a fixed list takes nothing else, so the card offers no "other" that would only be turned down.
    allowFreeText: !(field.kind === "single" || field.kind === "boolean") || field.choices.length > DRAWN_CHOICES,
  };
}

/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.37). */
type codexMcpToolApprovalFromTsSig = (params: Record<string, unknown>) => { serverName: string; toolName: string; persistSession: boolean; toolParams?: Record<string, unknown> } | null;

function finish(
  context: CodexMcpElicitationContext,
  serverName: string,
  action: ElicitationAction,
  reason: ElicitationReason,
  fieldCount: number,
  content?: Record<string, unknown>,
): CodexMcpElicitationResult {
  return {
    response: { action, ...(action === "accept" && content ? { content } : {}) },
    receipt: { serverName, chatId: context.chatId, threadId: context.threadId, turnId: context.turnId, action, reason, fieldCount },
  };
}

/** "Decline" is a person saying no. Nobody there, or no answer in time, is not that: the tool server would report a refusal that never was. */
function unanswered(status: Exclude<AskUserOutcome["status"], "answered">): ElicitationAction {
  return status === "declined" ? "decline" : "cancel";
}

async function askSafely(ask: CodexAskUser, request: AskUserRequest, context: CodexMcpElicitationContext): Promise<AskUserOutcome> {
  try {
    return await ask(request, { unattended: context.unattended, signal: context.signal });
  } catch {
    // A renderer/IPC failure is never permission to invent a form answer.
    return { status: "cancelled" };
  }
}

export async function answerCodexMcpElicitation(
  rawParams: unknown,
  context: CodexMcpElicitationContext,
  ask: CodexAskUser = askUser,
): Promise<CodexMcpElicitationResult> {
  const params = record(rawParams);
  const serverName = boundedText(params?.serverName, 200) ?? "unknown";
  if (!params || params.threadId !== context.threadId || params.turnId !== context.turnId || !context.isCurrent()) {
    return finish(context, serverName, "cancel", "stale", 0);
  }
  if (params.mode === "url") {
    const url = elicitationPage(params.url), message = boundedText(params.message, 1_200);
    if (!url || !message || serverName === "unknown") return finish(context, serverName, "cancel", "invalid-request", 0);
    const id = params.elicitationId ?? params.elicitation_id;
    const answer = await (context.pages ?? new ElicitationPages()).answer({ serverName, message, url, id: boundedText(id, 200), chatId: context.chatId,
      locale: context.locale ?? "en", ...(context.signal ? { signal: context.signal } : {}) }, (request, card) => askSafely(ask, request, { ...context, signal: card.signal }));
    return context.isCurrent() ? finish(context, serverName, answer.action, answer.reason, 0) : finish(context, serverName, "cancel", "stale", 0);
  }
  if (params.mode === "openai/form" || params.mode === "openaiForm") {
    return finish(context, serverName, "cancel", "unsupported", 0);
  }
  const toolApproval = context.decideToolApproval ? codexMcpToolApprovalFrom(params) : null;
  if (toolApproval && context.decideToolApproval) {
    let decision: CodexMcpToolApprovalDecision;
    try {
      decision = await context.decideToolApproval({ serverName: toolApproval.serverName, toolName: toolApproval.toolName,
        ...(toolApproval.toolParams ? { toolParams: toolApproval.toolParams } : {}) });
    } catch {
      decision = "deny"; // an arbiter failure is never an approval
    }
    if (decision === "deny") return finish(context, toolApproval.serverName, "decline", "policy-denied", 0);
    if (!context.isCurrent() || context.signal?.aborted) return finish(context, toolApproval.serverName, "cancel", "stale", 0);
    const result = finish(context, toolApproval.serverName, "accept", "policy-allowed", 0, {});
    if (decision === "allow_session" && toolApproval.persistSession) result.response._meta = { persist: "session" };
    return result;
  }

  const form = parseForm(params);
  if (!form) return finish(context, serverName, "cancel", "invalid-request", 0);

  const words = WORDS[context.locale ?? "en"];
  for (const field of form.fields) if (field.kind === "boolean") field.choices = [{ value: "true", label: words.yes }, { value: "false", label: words.no }];
  const content: Record<string, unknown> = {};
  if (form.fields.length === 0) {
    const outcome = await askSafely(ask, {
      question: form.message,
      options: [{ label: words.accept }, { label: words.decline }],
      allowFreeText: false,
      askedBy: form.serverName,
      chatId: context.chatId,
    }, context);
    if (outcome.status !== "answered") {
      return finish(context, form.serverName, unanswered(outcome.status), outcome.status, 0);
    }
    if (outcome.answer !== words.accept) return finish(context, form.serverName, "decline", "declined", 0);
  }

  for (const field of form.fields) {
    let accepted = false;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const request = questionFor(form.message, field, attempt > 0, words);
      request.askedBy = form.serverName;
      request.chatId = context.chatId;
      const outcome = await askSafely(ask, request, context);
      if (outcome.status !== "answered") {
        return finish(context, form.serverName, unanswered(outcome.status), outcome.status, 0);
      }
      const parsed = parseAnswer(field, outcome.answer);
      if (!parsed.ok) continue;
      content[field.key] = parsed.value;
      accepted = true;
      break;
    }
    if (!accepted) return finish(context, form.serverName, "cancel", "invalid-answer", 0);
  }

  if (!context.isCurrent() || context.signal?.aborted) return finish(context, form.serverName, "cancel", "stale", 0);
  return finish(context, form.serverName, "accept", "answered", Object.keys(content).length, content);
}

// ---- Rust runtime group (crates/desktop-runtime elicit.rs). The TypeScript original above keeps the *Ts name. ----
export function codexMcpToolApprovalFrom(...args: Parameters<codexMcpToolApprovalFromTsSig>): ReturnType<codexMcpToolApprovalFromTsSig> {
  return settleOutcome(rustRequired("runtime", "runtime.elicit.mcp_tool", (core) => runtimeOutcome(core, "elicit.mcp_tool", args)));
}
