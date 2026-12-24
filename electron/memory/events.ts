// Parses the "## Memory Events" block an agent appends to its reply (see
// MEMORY_EMITTER_BLOCK). Returns normalized events + the reply with the block stripped,
// so the chat stays clean while the curator still receives the structured data.
import {
  MEMORY_EVENTS_HEADING,
  MEMORY_KINDS,
  MEMORY_SCOPES,
  type MemoryKind,
  type MemoryScope,
} from "../architecture/manifest";
import { didYouMean, invalidValueMessage } from "../../shared/did-you-mean";
import { widenOverEnclosingHtmlComment } from "../../shared/agent-control-blocks";
import { PERMISSION_ESCALATION_MARKER } from "../../shared/permission-escalation";
import type { RequestContext } from "./store";
import type { MemoryEmitterStatus } from "./tickets";
import { coerceOriginClass, type Certainty, type OriginClass } from "./origin-class";

export interface RawMemoryEvent {
  memory_kind: MemoryKind;
  content: string;
  suggested_scope: MemoryScope;
  confidence: "high" | "medium" | "low";
  sensitivity: "public" | "internal" | "private" | "confidential" | "secret";
  evidence_refs: string[];
  /** Original-language wording; `content` is English (plan §9-8). */
  content_native?: string;
  /** Exact recalled block key; the Curator resolves it under its final owner. */
  supersedes?: string;
  request_context?: RequestContext;
  /** an origin the model offered; the host only ever lowers its own value to it (origin-class.ts). Unknown words are ignored. */
  origin_class?: OriginClass;
  /** K2b' (host-only: `normalize` never copies these two, so a model cannot set them): the event is a memory_ticket rewrite or condense that names its line (`supersedes`), written without the similarity test. */
  explicit_replace?: boolean;
  /** K2b' (host-only): the kind a Personal ticket carried before the computer folded it into fact/preference (ruleset ticket.fold). */
  ticket_kind?: "identity" | "boundary";
  /** the structure of a `boundary` ticket line, validated by the ticket receiver. */
  boundary?: { type: "no_proactive" | "quiet_hours"; from?: string; to?: string };
  /** K2b' (host-only): the two columns the ticket receiver decided; written as they are. */
  ticket_origin?: { originClass: OriginClass; certainty: Certainty };
}

export interface ParsedMemory {
  events: RawMemoryEvent[];
  /** Number of raw candidate slots in the envelope, including invalid ones. */
  candidateCount: number;
  /** Compact model-authored turn observation; never a raw prompt/transcript. */
  turnSummary: string | null;
  emitterStatus: Exclude<MemoryEmitterStatus, "read_only">;
  /** Reply text with the Memory Events block removed (trimmed). */
  cleanedText: string;
}

function coerceKind(v: unknown): MemoryKind {
  return MEMORY_KINDS.includes(v as MemoryKind) ? (v as MemoryKind) : "fact";
}

function coerceScope(v: unknown): MemoryScope {
  if (v === "agent_team") return "team_memory";
  return MEMORY_SCOPES.includes(v as MemoryScope) ? (v as MemoryScope) : "session";
}

function coerceConfidence(v: unknown): RawMemoryEvent["confidence"] {
  return v === "high" || v === "low" ? v : "medium";
}

function coerceSensitivity(v: unknown): RawMemoryEvent["sensitivity"] {
  return v === "public" || v === "private" || v === "confidential" || v === "secret"
    ? v
    : "internal";
}

function coerceString(v: unknown, max: number): string | undefined {
  if (typeof v !== "string") return undefined;
  const trimmed = v.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
}

function coerceStringOrNull(v: unknown, max: number): string | null | undefined {
  if (v === null) return null;
  return coerceString(v, max);
}

function coerceRequestContext(v: unknown): RequestContext | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  const triggerTerms = Array.isArray(o.trigger_terms)
    ? o.trigger_terms
        .filter((x): x is string => typeof x === "string")
        .map((x) => x.trim().slice(0, 40))
        .filter(Boolean)
        .slice(0, 12)
    : undefined;
  const ctx: RequestContext = {};
  const userIntent = coerceString(o.user_intent, 240);
  const cwdAtRequest = coerceStringOrNull(o.cwd_at_request, 500);
  const targetProject = coerceStringOrNull(o.target_project, 120);
  const targetPath = coerceStringOrNull(o.target_path, 500);
  const outcome = coerceStringOrNull(o.outcome, 240);
  if (userIntent) ctx.userIntent = userIntent;
  if (triggerTerms && triggerTerms.length > 0) ctx.triggerTerms = triggerTerms;
  if (cwdAtRequest !== undefined) ctx.cwdAtRequest = cwdAtRequest;
  if (targetProject !== undefined) ctx.targetProject = targetProject;
  if (targetPath !== undefined) ctx.targetPath = targetPath;
  if (typeof o.cross_context === "boolean") ctx.crossContext = o.cross_context;
  if (outcome !== undefined) ctx.outcome = outcome;
  return Object.keys(ctx).length > 0 ? ctx : undefined;
}

function normalize(raw: unknown): RawMemoryEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const content = typeof o.content === "string" ? o.content.trim() : "";
  if (!content) return null;
  const evidence = [...new Set([o.evidence_refs, o.evidence].flatMap((values) =>
    Array.isArray(values) ? values.slice(0, 20).flatMap((value) => {
      const ref = coerceString(value, 500);
      // Audit 55 D2: `supersedes:<id>` is written by the host alone (an owner edit, dreaming); a citation a model hands in never names a line for a forget to follow.
      return ref && !ref.startsWith("supersedes:") ? [ref] : [];
    }) : []))].slice(0, 20);
  // A malformed explicit replacement cannot fall through to inferred replacement.
  const supersedes = o.supersedes === undefined ? undefined : coerceString(o.supersedes, 32);
  if (o.supersedes !== undefined && (!supersedes || !/^h:[0-9a-f]{16}$/.test(supersedes))) return null;
  const event: RawMemoryEvent = {
    memory_kind: coerceKind(o.memory_kind),
    content,
    suggested_scope: coerceScope(o.suggested_scope),
    confidence: coerceConfidence(o.confidence),
    sensitivity: coerceSensitivity(o.sensitivity),
    evidence_refs: evidence,
  };
  if (supersedes) event.supersedes = supersedes;
  const native = typeof o.content_native === "string" ? o.content_native.trim().slice(0, 4_000) : "";
  if (native && native !== content) event.content_native = native;
  const requestContext = coerceRequestContext(o.request_context);
  if (requestContext) event.request_context = requestContext;
  const claimed = coerceOriginClass(o.origin_class);
  if (claimed) event.origin_class = claimed;
  return event;
}

/**
 * Find the Memory Events heading, then the first JSON fence after it. Tolerant of
 * ```json or bare ``` fences and trailing prose.
 */
export function parseMemoryEvents(text: string): ParsedMemory {
  const headingIdx = text.lastIndexOf(MEMORY_EVENTS_HEADING);
  if (headingIdx < 0) {
    // Host models occasionally omit only the heading while still returning the
    // exact private memory-ticket envelope at the end of an otherwise normal
    // reply. Recognize that closed schema instead of leaking its JSON into the
    // user conversation. Ordinary visible JSON is untouched.
    // The fence's info string is not trusted either: serving (agentlas-light, parity QA
    // 2026-09-25) ended a Korean reply with "```Memory Events\n{…envelope…}" and never
    // closed the fence, so the whole ticket was shown to the user. Accept any info string
    // and a fence left open at the very end; the closed schema check below still decides.
    // A ticket hidden in an HTML comment ("<!--\n```json\n{…}\n```\n-->") goes with its comment.
    // Every fence that opens on "{" is tried: the first one may be the reply's own JSON, and the ticket the one after it.
    for (const opening of text.matchAll(/(?:^|\n)(?:[ \t]*<!--\s*)?```[^\n`]*\n\s*(?=\{)/g)) {
      const tailFence = text.slice(opening.index).match(/^\n?(?:[ \t]*<!--\s*)?```[^\n`]*\n\s*(\{[\s\S]*?\})\s*(?:```)?\s*(?:-->\s*)?$/);
      if (tailFence) {
        try {
          const data = JSON.parse(tailFence[1].trim()) as Record<string, unknown>;
          // Owner 2026-10-13: the per-turn receipt is just turn_summary, so an envelope without a candidates field is an empty one.
          const tailCandidates = Array.isArray(data?.candidates)
            ? data.candidates
            : data?.candidates === undefined && typeof data?.turn_summary === "string" ? [] : null;
          if (data?.schema_version === "agentlas.memory-ticket.v1" && tailCandidates) {
            const candidates = tailCandidates;
            const events = candidates.map(normalize).filter((event): event is RawMemoryEvent => event !== null);
            const turnSummary = coerceString(data.turn_summary, 360) ?? null;
            return {
              events,
              candidateCount: candidates.length,
              turnSummary,
              emitterStatus: candidates.length === 0 ? "empty" : events.length > 0 ? "valid" : "malformed",
              cleanedText: text.slice(0, opening.index).trim(),
            };
          }
        } catch {
          // Not the exact memory-ticket envelope. Preserve it as visible content.
        }
      }
    }
    return { events: [], candidateCount: 0, turnSummary: null, emitterStatus: "missing", cleanedText: text.trim() };
  }

  const after = text.slice(headingIdx + MEMORY_EVENTS_HEADING.length);
  const fence = after.match(/```(?:json)?\s*([\s\S]*?)```/);
  let events: RawMemoryEvent[] = [];
  let candidateCount = 0;
  let turnSummary: string | null = null;
  let emitterStatus: ParsedMemory["emitterStatus"] = "malformed";
  if (fence) {
    try {
      const data = JSON.parse(fence[1].trim());
      if (Array.isArray(data)) {
        candidateCount = data.length;
        events = data.map(normalize).filter((e): e is RawMemoryEvent => e !== null);
        emitterStatus = data.length === 0 ? "empty" : events.length > 0 ? "valid" : "malformed";
      } else if (data && typeof data === "object") {
        const envelope = data as Record<string, unknown>;
        const candidates = Array.isArray(envelope.candidates)
          ? envelope.candidates
          : envelope.candidates === undefined && typeof envelope.turn_summary === "string" ? [] : null;
        if (candidates) candidateCount = candidates.length;
        // Arrays and versionless envelopes are deliberate legacy contracts.
        // An explicitly versioned future contract must not become v1 memory.
        if (candidates && (envelope.schema_version === undefined || envelope.schema_version === "agentlas.memory-ticket.v1")) {
          candidateCount = candidates.length;
          events = candidates.map(normalize).filter((e): e is RawMemoryEvent => e !== null);
          const summary = coerceString(envelope.turn_summary, 360);
          turnSummary = summary ?? null;
          emitterStatus = candidates.length === 0
            ? "empty"
            : events.length > 0
              ? "valid"
              : "malformed";
        }
      }
    } catch {
      events = [];
      emitterStatus = "malformed";
    }
  }

  // Strip from the heading to the end of the fenced block (or end of string).
  let cut = text.length;
  if (fence && fence.index != null) {
    cut = headingIdx + MEMORY_EVENTS_HEADING.length + fence.index + fence[0].length;
  } else {
    cut = text.length; // no fence found — drop the dangling heading and tail too
  }
  const [start, end] = widenOverEnclosingHtmlComment(text, headingIdx, cut);
  const cleaned = (text.slice(0, start) + text.slice(end)).trim();
  return { events, candidateCount, turnSummary, emitterStatus, cleanedText: cleaned };
}

/**
 * Restricted-boundary sanitizer. Models can emit more than one control block;
 * remove every occurrence, including dangling headings, before text crosses a
 * pass, wire, or persistence boundary. The bounded fallback drops everything
 * after the first remaining heading instead of failing open on adversarial spam.
 */
export function stripAllMemoryEventBlocks(text: string): ParsedMemory {
  let cleanedText = text.trim();
  const events: RawMemoryEvent[] = [];
  let candidateCount = 0;
  let turnSummary: string | null = null;
  let emitterStatus: ParsedMemory["emitterStatus"] = "missing";
  // Once without a heading too: a ticket whose heading the model left out was shown in the finished answer of a read-only run.
  for (let index = 0; index < 32 && (index === 0 || cleanedText.includes(MEMORY_EVENTS_HEADING)); index += 1) {
    const previous = cleanedText;
    const parsed = parseMemoryEvents(previous);
    events.push(...parsed.events);
    candidateCount += parsed.candidateCount;
    if (parsed.turnSummary) turnSummary = parsed.turnSummary;
    if (parsed.emitterStatus === "malformed") emitterStatus = "malformed";
    else if (emitterStatus !== "malformed" && parsed.emitterStatus === "valid") emitterStatus = "valid";
    else if (emitterStatus === "missing") emitterStatus = parsed.emitterStatus;
    cleanedText = parsed.cleanedText;
    if (cleanedText === previous) break;
  }
  const remaining = cleanedText.indexOf(MEMORY_EVENTS_HEADING);
  if (remaining >= 0) cleanedText = cleanedText.slice(0, remaining).trim();
  return { events, candidateCount, turnSummary, emitterStatus, cleanedText };
}

/** How a private block can begin inside a reply: the heading, a code fence that may hold the ticket, a comment around either, the tag form. */
const PRIVATE_FROM_HERE = [MEMORY_EVENTS_HEADING, "<<agentlas-memory"] as const, MAY_HOLD_A_TICKET = ["```", "<!--"] as const;
/** The full-access marker is taken out once it is whole (shared/permission-escalation.ts); here only its half-arrived form is held. */
const HELD_TAILS = [...PRIVATE_FROM_HERE, ...MAY_HOLD_A_TICKET, PERMISSION_ESCALATION_MARKER] as const;
/** A closed fence with none of these is the reply's own code. */
const TICKET_WORDS = /memory-ticket|"(?:candidates|turn_summary|memory_kind|suggested_scope)"|Memory Events/i;

/**
 * The part of a reply that is still being written which may be shown and kept, in a run that must not record memory. A block that is private, or that
 * could still turn out to be, is held back from its first character on; so is a tail that is the beginning of one. What is returned only ever grows:
 * each result begins with the one before it. The finished reply goes through stripAllMemoryEventBlocks as before.
 */
export function safeLiveReplyText(reply: string): string {
  // Nothing after one of these is the reply's, wherever it stands (inside a code fence too).
  const cut = PRIVATE_FROM_HERE.map((opener) => reply.indexOf(opener)).filter((index) => index >= 0);
  let text = cut.length ? reply.slice(0, Math.min(...cut)) : reply;
  let held = 0;
  for (const opener of cut.length ? [] : HELD_TAILS) {
    if (text.endsWith(opener)) continue;
    for (let length = Math.min(opener.length - 1, text.length); length > held; length -= 1) {
      if (text.endsWith(opener.slice(0, length))) { held = length; break; }
    }
  }
  if (held && !text.endsWith("```")) text = text.slice(0, text.length - held);
  let from = 0;
  for (;;) {
    let at = -1, opener: string = "";
    for (const candidate of MAY_HOLD_A_TICKET) {
      const index = text.indexOf(candidate, from);
      if (index >= 0 && (at < 0 || index < at)) { at = index; opener = candidate; }
    }
    if (at < 0) break;
    const bodyAt = at + opener.length;
    if (opener === "<!--") {
      const end = text.indexOf("-->", bodyAt);
      if (end < 0 || TICKET_WORDS.test(text.slice(bodyAt, end))) return text.slice(0, at);
      from = end + 3;
      continue;
    }
    const lineEnd = text.indexOf("\n", bodyAt);
    if (lineEnd < 0) {
      // The info string is still arriving, unless the fence closes on its own line (```code```).
      const inline = text.indexOf("```", bodyAt);
      if (inline < 0) return text.slice(0, at);
      from = inline + 3;
      continue;
    }
    const inline = text.slice(bodyAt, lineEnd).indexOf("```");
    if (inline >= 0) { from = bodyAt + inline + 3; continue; }
    const body = text.slice(lineEnd + 1), first = body.trimStart()[0], close = body.indexOf("```");
    // Code that does not begin as JSON is no ticket: shown as it is written. The info string is the model's and is not trusted, but its name is.
    const named = TICKET_WORDS.test(text.slice(bodyAt, lineEnd));
    const couldBeTicket = named || first === undefined || first === "{" || first === "[";
    if (couldBeTicket && (close < 0 || named || TICKET_WORDS.test(body.slice(0, close)))) return text.slice(0, at);
    if (close < 0) break;
    from = lineEnd + 1 + close + 3;
  }
  return text;
}
