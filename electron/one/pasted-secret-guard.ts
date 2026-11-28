/*
 * A secret the person pasted in a chat is never given to a tool. The model copies it into the free text of the One tools that
 * carry words out of the turn (the brief of a hand-off or of a Work session, a message into another conversation, a stored check-in, a saved
 * automation). team-control-server.ts passed `brief` on as written, and event-secret-redaction.ts cleans only the display trace
 * AFTER the send.
 *
 * This is the host-side guard, in the shared handler path (team-control-server.ts: dispatchOneSupervisorTool and handleOneTeamControlRequest, and the
 * harness `app.call` port), so every runtime reaches it the same way (all of them call these tools through the one-team MCP child -> loopback control
 * server). It mirrors the personal-agent service's guard with two rules:
 *   1. KNOWN SHAPES: the desktop's own list (shared/secret-patterns.ts, read here, never edited) asked for POSITIONS, plus two filters the plain `test` form does not have:
 *      a shape that starts in the middle of a word is not a key, and an assignment's value must be 8+ characters and hold a digit (or be 20+).
 *   2. PROVENANCE: a value that stands VERBATIM in the person's own messages of this conversation (chat_messages role 'user' of the calling chat) and is
 *      credential-shaped in the generic sense (see `personSecretValues`). A value that did not come from the person is never in that set.
 * REDACT: the words of a task that goes on without the value are sent with the one fixed placeholder. REFUSE: a tool whose input IS the value that
 * would go out (an app operation's arguments, a saved automation, a Toolchain call, the person's notes) is not run, with the existing closed word `secret_in_request`.
 * No new text for the model. A call with no secret passes the SAME object on.
 *
 * Daemon rule: this module imports nothing from electron and nothing at top level but shared/secret-patterns; the store is read lazily and only
 * when a chat id is given (the background service loads this file through team-control-server).
 */
import { SECRET_ASSIGNMENT_SOURCE, SECRET_PATTERNS } from "../../shared/secret-patterns";

/** What a removed value is replaced with: one fixed word, not a sentence and not an instruction. */
export const PASTED_SECRET_PLACEHOLDER = "[removed]";
/** The closed word a refused call ends with (electron/one/server-apps.ts SERVER_APP_WORDS already carries it). */
export const SECRET_IN_REQUEST = "secret_in_request";

// ── rule 1: known shapes ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const ASSIGNMENT_RE_SOURCE = new RegExp(SECRET_ASSIGNMENT_SOURCE, "i").source;
const SHAPES: readonly RegExp[] = SECRET_PATTERNS.filter((re) => re.source !== ASSIGNMENT_RE_SOURCE);
const INVISIBLE = /[​-‍⁠﻿]/gu;
const HAS_INVISIBLE = /[​-‍⁠﻿]/u;
const VALUE_START = /[:=]\s*["']?/u;

/** The [start, end) ranges of `text` that hold a credential shape or an assignment's value, sorted and not overlapping. */
export function pastedSecretSpans(text: string): Array<[number, number]> {
  if (typeof text !== "string" || text === "") return [];
  const spans: Array<[number, number]> = [];
  for (const shape of SHAPES) {
    for (const m of text.matchAll(new RegExp(shape.source, "gi"))) {
      const at = m.index ?? 0;
      if (at > 0 && /[A-Za-z0-9]/.test(text[at - 1]!)) continue; // starts mid-word: "task-management-system" is not a key
      spans.push([at, at + m[0].length]);
    }
  }
  for (const m of text.matchAll(new RegExp(SECRET_ASSIGNMENT_SOURCE, "gi"))) {
    const sep = VALUE_START.exec(m[0]);
    if (!sep) continue;
    const from = sep.index + sep[0].length;
    const value = m[0].slice(from).replace(/["'.,;)\]}]+$/, "");
    if (value.length >= 8 && (value.length >= 20 || /\d/.test(value)) && !value.startsWith(PASTED_SECRET_PLACEHOLDER)) {
      const start = (m.index ?? 0) + from;
      spans.push([start, start + value.length]);
    }
  }
  spans.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: Array<[number, number]> = [];
  for (const span of spans) {
    const last = merged[merged.length - 1];
    if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1]);
    else merged.push([span[0], span[1]]);
  }
  return merged;
}

/** True when `text` holds a key shape or an assignment's value, also when it was split by invisible characters. */
export function holdsPastedSecret(text: unknown): boolean {
  return typeof text === "string" && (pastedSecretSpans(text).length > 0 || (HAS_INVISIBLE.test(text) && pastedSecretSpans(text.replace(INVISIBLE, "")).length > 0));
}

/** `text` with every known-shape secret replaced by the placeholder; the same string when it holds none. */
export function redactPastedSecrets(text: string): string {
  if (typeof text !== "string") return text;
  const clean = HAS_INVISIBLE.test(text) ? text.replace(INVISIBLE, "") : text;
  const spans = pastedSecretSpans(clean);
  if (spans.length === 0) return text;
  let out = "";
  let at = 0;
  for (const [start, end] of spans) { out += clean.slice(at, start) + PASTED_SECRET_PLACEHOLDER; at = end; }
  return out + clean.slice(at);
}

// ── rule 2: provenance (the person's own secret, found by where it came from) ─────────────────────────────────────────────────────
// A value in a tool's free text is a pasted secret when (a) it stands verbatim in the person's own messages of this conversation and (b) it is credential-shaped in
// the generic sense: an OPAQUE run of 16+ characters of [A-Za-z0-9_\-.~+/=] that mixes letters and digits and has a part of 8+ characters (between - _ .) that mixes
// them too, and is a provider-style token (2-8 letters, `_` or `-`, an opaque tail of 12+), the value after `Bearer`, or the value of a closed name (token, key, api key,
// secret, password, passwd, 비밀번호, 토큰, 키, 열쇠). Never: a UUID, pure hex, digits only, anything inside a URL, an e-mail address, a file name with an extension,
// a slug or an id (every part a word or a number), Korean text.
const RUN_CHARS = String.raw`[A-Za-z0-9_\-.~+/=]`;
const URL_IN_TEXT = /[A-Za-z][A-Za-z0-9+.-]*:\/\/\S*/gu;
const UUID_RUN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const PROVIDER_STYLE = new RegExp(String.raw`(?<![A-Za-z0-9_\-.~+/=])[A-Za-z]{2,8}[_-]${RUN_CHARS}{12,}`, "gu");
const OPEN_QUOTE = "[\"'`(<\\[]";
const AFTER_BEARER = new RegExp(String.raw`(?<![A-Za-z])bearer\s+${OPEN_QUOTE}?(${RUN_CHARS}{16,})`, "giu");
const NAME_WORDS = String.raw`(?:api[ _-]?key|token|secret|password|passwd|key|비밀번호|토큰|키|열쇠)`;
const AFTER_NAME = new RegExp(String.raw`(?<![A-Za-z0-9])${NAME_WORDS}(?:\s*[:=]\s*|\s*(?:은|는|이|가)\s*|\s+(?:is\s+)?)${OPEN_QUOTE}?(${RUN_CHARS}{16,})`, "giu");

const mixesLettersAndDigits = (text: string): boolean => /[A-Za-z]/u.test(text) && /\d/u.test(text);
function opaqueSecretRun(run: string, text: string, at: number): boolean {
  if (run.length < 16 || !mixesLettersAndDigits(run)) return false;
  if (UUID_RUN.test(run) || /^[0-9a-f]+$/iu.test(run)) return false;
  if (text[at - 1] === "@" || text[at + run.length] === "@") return false; // an e-mail address
  if (/\.[A-Za-z]{2,5}$/u.test(run)) return false; // a file name with an extension
  return run.split(/[-_.]/u).some((part) => part.length >= 8 && mixesLettersAndDigits(part));
}

/** The credential-shaped values in the texts of the person's own messages. A Set of strings; empty for texts with none. */
export function personSecretValues(texts: readonly unknown[]): Set<string> {
  const found = new Set<string>();
  for (const raw of Array.isArray(texts) ? texts : []) {
    if (typeof raw !== "string" || raw === "") continue;
    const text = raw.replace(INVISIBLE, "").replace(URL_IN_TEXT, (url) => " ".repeat(url.length));
    const take = (value: string, at: number): void => { const run = value.replace(/[.,;:]+$/u, ""); if (opaqueSecretRun(run, text, at)) found.add(run); };
    for (const m of text.matchAll(PROVIDER_STYLE)) if (!/=[^=]/u.test(m[0])) take(m[0], m.index ?? 0); // `name=value` in one run is an assignment: its value is taken below
    for (const re of [AFTER_BEARER, AFTER_NAME]) for (const m of text.matchAll(re)) take(m[1]!, (m.index ?? 0) + m[0].length - m[1]!.length);
  }
  return found;
}

export function holdsPersonSecret(text: unknown, values: ReadonlySet<string> | null | undefined): boolean {
  if (typeof text !== "string" || !values || values.size === 0) return false;
  const clean = HAS_INVISIBLE.test(text) ? text.replace(INVISIBLE, "") : text;
  for (const value of values) if (clean.includes(value)) return true;
  return false;
}

export function redactPersonSecrets(text: string, values: ReadonlySet<string> | null | undefined): string {
  if (!values || !holdsPersonSecret(text, values)) return text;
  let out = HAS_INVISIBLE.test(text) ? text.replace(INVISIBLE, "") : text;
  for (const value of [...values].sort((a, b) => b.length - a.length)) out = out.split(value).join(PASTED_SECRET_PLACEHOLDER);
  return out;
}

// ── where the person's own messages come from ────────────────────────────────────────────────────────────────────────────────────
export type OwnerTextReader = (chatId: string) => { fingerprint: string; texts: string[] } | null;

/** The person's own messages of a chat: chat_messages rows of role 'user'. Read lazily (the store is not a top-level import of this module). */
function readOwnerTextsFromStore(chatId: string): { fingerprint: string; texts: string[] } | null {
  try {
    const { getDb } = require("../store/db") as typeof import("../store/db"); // eslint-disable-line @typescript-eslint/no-require-imports
    const db = getDb();
    const head = db.prepare("SELECT COUNT(*) AS n, MAX(created_at) AS last FROM chat_messages WHERE chat_id=? AND role='user'").get(chatId) as { n: number; last: string | null };
    const rows = db.prepare("SELECT text FROM chat_messages WHERE chat_id=? AND role='user' AND length(text)>=16").all(chatId) as Array<{ text: string }>;
    return { fingerprint: `${head.n}|${head.last ?? ""}`, texts: rows.map((row) => row.text) };
  } catch { return null; }
}

const ownCache = new Map<string, { fingerprint: string; values: Set<string> }>();
const OWN_CACHE_MAX = 32;
/** The set of credential-shaped values the person wrote in this chat; empty when the chat or the store is not available (then only the known-shape rule applies). */
export function ownerSecretValues(chatId: string | null | undefined, read: OwnerTextReader = readOwnerTextsFromStore): ReadonlySet<string> {
  if (!chatId) return new Set();
  const got = read(chatId);
  if (!got) return new Set();
  const hit = ownCache.get(chatId);
  if (hit && hit.fingerprint === got.fingerprint) return hit.values;
  const values = personSecretValues(got.texts);
  ownCache.delete(chatId);
  ownCache.set(chatId, { fingerprint: got.fingerprint, values });
  while (ownCache.size > OWN_CACHE_MAX) ownCache.delete(ownCache.keys().next().value as string);
  return values;
}

// ── the guard ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * REDACT: the fields whose words go on without the value (a brief, a message into another conversation, a stored instruction). Field values are a string or a list of strings.
 * Tool names are the MCP names of the one-team server (shared/one-supervisor-tools.ts, team-mcp-server.ts, shared/work-session-tools.ts); `message_send` and `room_say` are the
 * control server's `message` and `room` operations, which have the same words.
 */
export const REDACT_FIELDS: ReadonlyMap<string, readonly string[]> = new Map([
  ["one_supervisor_start_work", ["brief", "done_when"]],
  ["one_supervisor_start_science", ["brief"]],
  ["one_chat_send", ["message"]],
  ["one_supervisor_follow_up", ["message"]],
  ["one_supervisor_checkin", ["instruction"]],
  ["one_supervisor_control", ["message"]],
  ["hand_off", ["brief", "done_when"]],
  ["one_team_start_session", ["brief"]],
  ["one_team_steer", ["message"]],
  ["one_team_create_member", ["role", "personality"]],
  ["one_team_new_chat", ["title"]],
  ["message_send", ["text"]],
  ["room_say", ["text"]],
  ["work_session_delegate", ["brief"]],
  ["work_session_steer", ["message"]],
]);
/** REFUSE: a tool whose input IS the value that would go out or be kept (any string anywhere in the input). A placeholder would be written into a saved automation, a call or a page as if it were the value. */
export const REFUSE_TOOLS: ReadonlySet<string> = new Set([
  "one_app_call", "app.call",
  "one_graph_save", "one_graph_patch", "one_graph_run",
  "toolchain_create", "toolchain_publish", "toolchain_run", "toolchain_report", "toolchain_tool",
  "one_personal_page_edit",
]);

export type GuardAction = "none" | "redacted" | "refused";
export interface GuardResult { input: unknown; action: GuardAction }

/**
 * The REFUSE tools take a large document the model wrote (a blueprint, a Toolchain, a page, an app operation's arguments): a blocked save is worse than the leak there, so the rule is STRICT.
 * It refuses only (1) a value the person typed in this chat (provenance, already credential-shaped) or (2) a strong provider shape of the shared list (provider-prefixed keys, JWTs, private-key
 * blocks) that begins at a word boundary (not after a letter, digit, `_`, `-` or `.`) and is 20+ characters. The bare assignment rule (`token: x`, `key: x`, `password: x`) never refuses here.
 */
function holdsStrongShape(text: string): boolean {
  const clean = HAS_INVISIBLE.test(text) ? text.replace(INVISIBLE, "") : text;
  for (const shape of SHAPES) {
    for (const m of clean.matchAll(new RegExp(shape.source, "gi"))) {
      const at = m.index ?? 0;
      if (at > 0 && /[A-Za-z0-9_.-]/.test(clean[at - 1]!)) continue;
      if (m[0].length >= 20) return true;
    }
  }
  return false;
}
function anyStringHolds(node: unknown, own: ReadonlySet<string> | null, depth = 0): boolean {
  if (typeof node === "string") return holdsStrongShape(node) || holdsPersonSecret(node, own);
  if (depth > 20 || node === null || typeof node !== "object") return false;
  return (Array.isArray(node) ? node : Object.values(node as Record<string, unknown>)).some((item) => anyStringHolds(item, own, depth + 1));
}
const cut = (text: string, own: ReadonlySet<string> | null): string => redactPersonSecrets(redactPastedSecrets(text), own);
const holds = (text: string, own: ReadonlySet<string> | null): boolean => holdsPastedSecret(text) || holdsPersonSecret(text, own);

/**
 * `{ input, action }`: `none` (the input is returned as it is, the same object), `redacted` (a copy with the placeholder in the fields named by REDACT_FIELDS) or `refused`.
 * `own` is the person's own credential-shaped values of the calling chat (`ownerSecretValues`); null when they are not available (known shapes only).
 */
export function guardPastedSecret(tool: string, input: unknown, own: ReadonlySet<string> | null = null): GuardResult {
  const none: GuardResult = { input, action: "none" };
  if (input === null || typeof input !== "object" || Array.isArray(input)) return none;
  const record = input as Record<string, unknown>;
  const fields = REDACT_FIELDS.get(tool);
  if (fields !== undefined) {
    let copy: Record<string, unknown> | null = null;
    for (const field of fields) {
      const value = record[field];
      if (typeof value === "string" && holds(value, own)) { copy ??= { ...record }; copy[field] = cut(value, own); }
      else if (Array.isArray(value) && value.some((item) => typeof item === "string" && holds(item, own))) {
        copy ??= { ...record }; copy[field] = value.map((item) => (typeof item === "string" ? cut(item, own) : item));
      }
    }
    return copy === null ? none : { input: copy, action: "redacted" };
  }
  if (REFUSE_TOOLS.has(tool) || tool.startsWith("tc_")) return anyStringHolds(record, own) ? { input, action: "refused" } : none;
  return none;
}

/** The same guard for a call made in `chatId`: the person's own messages of that chat are read once per change of the chat. */
export function guardPastedSecretInChat(tool: string, input: unknown, chatId: string | null | undefined, read?: OwnerTextReader): GuardResult {
  if (!REDACT_FIELDS.has(tool) && !REFUSE_TOOLS.has(tool) && !tool.startsWith("tc_")) return { input, action: "none" };
  return guardPastedSecret(tool, input, ownerSecretValues(chatId, read));
}

/** operation -> tool name for the operations whose words sit at the top level of the request. */
const TEAM_CONTROL_WORD_TOOLS: Readonly<Record<string, string>> = { start: "one_team_start_session", steer: "one_team_steer", create: "one_team_create_member", new_chat: "one_team_new_chat", message: "message_send", room: "room_say" };
/** The request with a pasted secret cut out of its words, the same object when it holds none, or "refused". */
export function guardTeamControlRequest(chatId: string | null | undefined, request: Record<string, unknown>, read?: OwnerTextReader): Record<string, unknown> | "refused" {
  const operation = String(request.operation ?? "");
  const direct = TEAM_CONTROL_WORD_TOOLS[operation];
  if (direct) {
    const guarded = guardPastedSecretInChat(direct, request, chatId, read);
    return guarded.action === "refused" ? "refused" : guarded.input as Record<string, unknown>;
  }
  // The operations that carry a named tool and its input (work-session tools, graph and Toolchain tools, the personal page edit, a callable Toolchain `tc_*`).
  const nested = operation === "toolchain_tool" ? "toolchain_tool" : ["work", "graph", "personal"].includes(operation) ? String(request.name ?? "") : "";
  if (!nested || !request.input || typeof request.input !== "object" || Array.isArray(request.input)) return request;
  const guarded = guardPastedSecretInChat(nested, request.input, chatId, read);
  if (guarded.action === "refused") return "refused";
  return guarded.action === "none" ? request : { ...request, input: guarded.input };
}

/** The refusal a guarded call ends with: the existing closed word, no sentence. It reaches the model as an MCP tool error with this code (team-control-server.ts oneTeamResultFailureCode). */
export const secretInRequestRefusal = (): { ok: false; code: typeof SECRET_IN_REQUEST } => ({ ok: false, code: SECRET_IN_REQUEST });
