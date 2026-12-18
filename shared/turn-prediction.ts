/**
 * The prediction composer, TypeScript twin of agentlas-core `crates/desktop-longrun/src/turn_prediction.rs` (`compose`, `canonical`,
 * `fingerprint`, `safe_suggestion`). At the end of a turn the host predicts the next turn and acts on it:
 * `run` sends `text` now, `wait` wakes at `at_ms` (or waits on the person / the
 * owner), `offer` puts `text` in the composer as an editable draft, `end` stops, `none` predicts nothing.
 *
 * Pure: JSON in, JSON out, the clock is `facts.now_ms`. Numbers and words live in `turn-prediction-policy.json`, a byte-identical copy
 * of the core policy (sha256 pinned by the vector test). It must give the Rust output for every shared vector, whole output deep-equal,
 * so the parity details below are deliberate:
 * - `trim` is Rust's `str::trim` (Unicode White_Space), not `String.prototype.trim` (which also strips U+FEFF and keeps U+0085);
 * - lengths and orderings are UTF-16 code units (`str::encode_utf16`), domain scanning walks code points (`str::chars`);
 * - canonical JSON sorts keys by UTF-16 code units, writes whole numbers below 2^53 without a fraction and others in Rust's plain
 *   decimal form (never an exponent);
 * - sha256 is a small synchronous implementation here (the renderer has no node:crypto and Web Crypto is async).
 * The Electron host calls it through `electron/long-run/turn-prediction.ts` (`rustCall`, this file is the fallback); the Agents Chat
 * composer suggestion calls it directly.
 */
import policyData from "./turn-prediction-policy.json";

export const TURN_PREDICTION_SCHEMA = "agentlas.turn-prediction.v1";
export const TURN_FACTS_SCHEMA = "agentlas.turn-facts.v1";

export type TurnDecision = "run" | "wait" | "offer" | "end" | "none";
/** Closed machine markers (never prose). */
export type TurnPredictionReason =
  | "owner_active" | "goal_done" | "goal_failed" | "goal_stopped" | "final_report" | "owner_hold" | "last_turn_failed"
  | "retries_spent" | "person_needed" | "retry_backoff" | "precondition_open" | "next_step" | "verify_step" | "observe_sent"
  | "no_progress" | "budget_spent" | "nothing_open" | "suggested" | "plain_default";

export interface TurnPredictionStep {
  need: unknown;
  label: string;
  phase: "work" | "verify" | "observe";
  attempts: number;
  max_attempts: number | null;
}

/** `agentlas.turn-prediction.v1`. */
export interface TurnPrediction {
  schema: typeof TURN_PREDICTION_SCHEMA;
  decision: TurnDecision;
  reason: TurnPredictionReason;
  at_ms: number | null;
  text: string | null;
  notice: string | null;
  modules: string[];
  step: TurnPredictionStep | null;
  fingerprint: string;
  streak: number;
  auto_turns: number;
  retries: number;
}

/** `agentlas.turn-facts.v1` (the composer reads every field defensively, so a partial object is valid input). */
export interface TurnFacts {
  schema?: typeof TURN_FACTS_SCHEMA;
  now_ms?: number;
  locale?: string | null;
  auto?: boolean;
  goal?: { text?: string | null; done_when?: string | null; verdict?: "open" | "done" | "failed" | "stopped"; final_reported?: boolean } | null;
  owner?: { unanswered?: boolean; hold?: boolean };
  last_turn?: { delivered?: boolean; failed?: boolean };
  step?: {
    action?: "run" | "observe" | "wait" | "end"; why?: string | null; at_ms?: number | null; need?: unknown; label?: string | null;
    verb?: string | null; service?: string | null; object?: string | null; attempts?: number; max_attempts?: number | null;
  } | null;
  progress?: { items?: Array<{ id: string; state: "closed" | "open" | "held"; cursor: unknown }>; open_labels?: string[] };
  history?: Partial<TurnPrediction> | Record<string, unknown> | null;
  budget?: { auto_turns_max?: number };
  suggested?: string | null;
  plain_offer?: boolean;
}

/** The policy data (the parsed byte-identical copy of the core policy). */
export function turnPredictionPolicy(): unknown {
  return policyData as unknown;
}

// ── JSON access with serde_json's semantics ─────────────────────────────────

const hasOwn = Object.prototype.hasOwnProperty;
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
/** `Value::get(key)`: own keys of an object only (a missing key, or any non-object, is absent). */
function get(v: unknown, key: string): unknown {
  return isObject(v) && hasOwn.call(v, key) ? v[key] : undefined;
}
const isIndex = (key: string): boolean => key.length > 0 && [...key].every((c) => c >= "0" && c <= "9") && (key === "0" || key[0] !== "0");
/** `Value::pointer(path)` for the "/a/b" paths this file uses. */
function pointer(v: unknown, path: string): unknown {
  if (path === "") return v;
  let cur: unknown = v;
  for (const raw of path.slice(1).split("/")) {
    const key = raw.split("~1").join("/").split("~0").join("~");
    if (Array.isArray(cur)) cur = isIndex(key) && Number(key) < cur.length ? cur[Number(key)] : undefined;
    else cur = get(cur, key);
    if (cur === undefined) return undefined;
  }
  return cur;
}
/** `Value::as_u64` (a JSON integer at or above zero). */
const asU64 = (v: unknown): number | undefined => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v + 0 : undefined);

/** Rust `char::is_whitespace` (the Unicode White_Space property); every such character is in the BMP. */
function rustWhitespace(code: number): boolean {
  return (code >= 0x09 && code <= 0x0d) || code === 0x20 || code === 0x85 || code === 0xa0 || code === 0x1680
    || (code >= 0x2000 && code <= 0x200a) || code === 0x2028 || code === 0x2029 || code === 0x202f || code === 0x205f || code === 0x3000;
}
/** Rust `str::trim`. */
function rustTrim(s: string): string {
  let start = 0;
  let end = s.length;
  while (start < end && rustWhitespace(s.charCodeAt(start))) start += 1;
  while (end > start && rustWhitespace(s.charCodeAt(end - 1))) end -= 1;
  return s.slice(start, end);
}
/** `st`: a trimmed, non-empty string field. */
function str(v: unknown, key: string): string | null {
  const x = get(v, key);
  if (typeof x !== "string") return null;
  const t = rustTrim(x);
  return t === "" ? null : t;
}
/** `b`: the field is exactly `true`. */
const flag = (v: unknown, key: string): boolean => get(v, key) === true;
/** `whole`: a count (an integer at or above zero, or a finite non-negative number floored); anything else is 0. */
function whole(v: unknown, key: string): number {
  const x = get(v, key);
  return typeof x === "number" && Number.isFinite(x) && x >= 0 ? Math.floor(x) + 0 : 0;
}
const utf16Compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// ── canonical JSON and the progress fingerprint ─────────────────────────────

/** Rust's `Display` for f64: the shortest round-trip digits written in plain decimal (no exponent). */
function rustFloat(f: number): string {
  const s = String(f);
  const e = s.indexOf("e");
  if (e < 0) return s;
  const exponent = Number(s.slice(e + 1));
  let mantissa = s.slice(0, e);
  const negative = mantissa.startsWith("-");
  if (negative) mantissa = mantissa.slice(1);
  const dot = mantissa.indexOf(".");
  const digits = dot < 0 ? mantissa : mantissa.slice(0, dot) + mantissa.slice(dot + 1);
  const point = (dot < 0 ? mantissa.length : dot) + exponent;
  const plain = point <= 0 ? `0.${"0".repeat(-point)}${digits}`
    : point >= digits.length ? digits + "0".repeat(point - digits.length)
    : `${digits.slice(0, point)}.${digits.slice(point)}`;
  return (negative ? "-" : "") + plain;
}

/**
 * JSON with object keys sorted by UTF-16 code units and no spaces: the bytes `turn_prediction::canonical` writes. Whole numbers below
 * 2^53 are written without a fraction.
 */
export function canonical(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") {
    const f = Number.isFinite(v) ? v : 0;
    return Number.isInteger(f) && Math.abs(f) < 9_007_199_254_740_992 ? String(f + 0) : rustFloat(f);
  }
  if (typeof v === "string") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (typeof v === "object") {
    const record = v as Record<string, unknown>;
    const keys = Object.keys(record).sort(utf16Compare);
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`).join(",")}}`;
  }
  return "null";
}

/** The progress fingerprint: sha256 of the items `[id, state, cursor]` sorted by id, one canonical line each; the first `hex_chars`. */
export function fingerprint(p: unknown, items: readonly unknown[]): string {
  const rows = items.map((it): [string, string] => {
    const raw = get(it, "id");
    const id = typeof raw === "string" ? raw : "";
    const state = get(it, "state");
    const cursor = get(it, "cursor");
    return [id, canonical([id, state === undefined ? null : state, cursor === undefined ? null : cursor])];
  });
  rows.sort((x, y) => utf16Compare(x[0], y[0]) || utf16Compare(x[1], y[1]));
  const hex = sha256Hex(new TextEncoder().encode(rows.map((r) => r[1]).join("\n")));
  const n = asU64(pointer(p, "/fingerprint/hex_chars")) ?? 16;
  return hex.slice(0, Math.min(n, hex.length));
}

// ── the agent-proposed question rule ────────────────────────────────────────

/** A control character (Rust `char::is_control`) or a format / bidi / zero-width character. */
function formatCharacter(u: number): boolean {
  return u <= 0x1f || (u >= 0x7f && u <= 0x9f) || u === 0x061c || (u >= 0x200b && u <= 0x200f) || (u >= 0x2028 && u <= 0x202e)
    || (u >= 0x2060 && u <= 0x206f) || u === 0xfeff;
}
const asciiLower = (u: number): boolean => u >= 0x61 && u <= 0x7a;
const wordCharacter = (u: number): boolean => asciiLower(u) || (u >= 0x41 && u <= 0x5a) || (u >= 0x30 && u <= 0x39) || u === 0x5f;
/** Address forms an agent-proposed question may not carry (the core rule, `safe_suggestion`). */
const ADDRESS_MARKS = ["://", "www.", "http:", "https:", "mailto:", "tel:", "data:", "javascript:"];

/**
 * An agent-proposed question may cross into the composer only when it is short and single-line, with no mention, address or control /
 * format character. Returns the trimmed question, or null.
 */
export function safeSuggestion(p: unknown, text: string): string | null {
  const t = rustTrim(text);
  const max = asU64(pointer(p, "/suggested/max_utf16")) ?? 160;
  if (t === "" || text.length > max) return null;
  for (const c of t) {
    const u = c.codePointAt(0)!;
    if (c === "@" || c === "＠" || formatCharacter(u)) return null;
  }
  const lower = t.toLowerCase();
  if (ADDRESS_MARKS.some((mark) => lower.includes(mark))) return null;
  // a domain-like token: word characters or '-' then '.' then two or more ASCII letters ending at a non-word character or the end
  const cs = Array.from(lower, (c) => c.codePointAt(0)!);
  for (let i = 1; i < cs.length; i += 1) {
    if (cs[i] !== 0x2e || !(wordCharacter(cs[i - 1]) || cs[i - 1] === 0x2d)) continue;
    let j = i + 1;
    while (j < cs.length && asciiLower(cs[j])) j += 1;
    if (j - (i + 1) >= 2 && (j === cs.length || !wordCharacter(cs[j]))) return null;
  }
  return t;
}

// ── templates ───────────────────────────────────────────────────────────────

/** `{key}` replaced in order, every occurrence (Rust `str::replace`; split/join keeps `$` literal). */
function fill(template: string, vars: ReadonlyArray<readonly [string, string]>): string {
  let out = template;
  for (const [key, value] of vars) out = out.split(`{${key}}`).join(value);
  return out;
}

/** The person's language: the part before '-' or '_', else the policy's `default_locale`. */
function templatesFor(p: unknown, locale: string | null): unknown {
  const lowered = locale === null ? "" : rustTrim(locale).toLowerCase();
  let cut = lowered.length;
  for (let i = 0; i < lowered.length; i += 1) {
    if (lowered[i] === "-" || lowered[i] === "_") { cut = i; break; }
  }
  const lang = lowered.slice(0, cut);
  const all = get(p, "templates");
  if (lang !== "" && get(all, lang) !== undefined) return get(all, lang);
  const fallback = get(p, "default_locale");
  const own = get(all, typeof fallback === "string" ? fallback : "en");
  return own === undefined ? null : own;
}

function tpl(t: unknown, path: string): string {
  const v = pointer(t, path);
  return typeof v === "string" ? v : "";
}

// ── compose ─────────────────────────────────────────────────────────────────

interface Step {
  action: string;
  why: string | null;
  atMs: number | null;
  need: unknown;
  label: string;
  attempts: number;
  maxAttempts: number | null;
}

/** Fact keys a step may name itself with when it carries no `label`. */
const STEP_LABEL_KEYS = ["verb", "service", "object"];

function stepOf(v: unknown): Step | null {
  if (!isObject(v)) return null;
  const at = get(v, "at_ms");
  const need = get(v, "need");
  return {
    action: str(v, "action") ?? "",
    why: str(v, "why"),
    atMs: typeof at === "number" && Number.isFinite(at) ? at : null,
    need: need === undefined ? null : need,
    label: str(v, "label") ?? STEP_LABEL_KEYS.map((k) => str(v, k)).filter((x): x is string => x !== null).join(" · "),
    attempts: whole(v, "attempts"),
    maxAttempts: asU64(get(v, "max_attempts")) ?? null,
  };
}

const phaseOf = (s: Step): TurnPredictionStep["phase"] => (s.action === "observe" ? "observe" : s.attempts > 0 ? "verify" : "work");
const runReason = (phase: TurnPredictionStep["phase"]): TurnPredictionReason =>
  phase === "observe" ? "observe_sent" : phase === "verify" ? "verify_step" : "next_step";

/** The composed lines and their module ids, in the policy's stability order (rule, goal, progress, step, reason). */
class Composed {
  readonly lines: string[] = [];
  readonly modules: string[] = [];
  push(module: string, line: string): void {
    if (rustTrim(line) === "") return;
    if (this.modules[this.modules.length - 1] !== module) this.modules.push(module);
    this.lines.push(line);
  }
}

function base(p: unknown, t: unknown, goal: unknown, items: readonly unknown[], openLabels: readonly string[]): Composed {
  const c = new Composed();
  c.push("prediction.rule", tpl(t, "/rule"));
  const g = str(goal, "text");
  if (g !== null) c.push("prediction.goal", fill(tpl(t, "/goal"), [["goal", g]]));
  const d = str(goal, "done_when");
  if (d !== null) c.push("prediction.goal", fill(tpl(t, "/done_when"), [["done_when", d]]));
  if (items.length) {
    const closed = items.filter((x) => get(x, "state") === "closed").length;
    c.push("prediction.progress", fill(tpl(t, "/progress"), [["closed", String(closed)], ["total", String(items.length)]]));
  }
  if (openLabels.length) {
    const max = asU64(pointer(p, "/open_listed/max")) ?? 5;
    let shown = openLabels.slice(0, max).join(", ");
    if (openLabels.length > max) shown = `${shown} ${fill(tpl(t, "/open_more"), [["more", String(openLabels.length - max)]])}`;
    c.push("prediction.progress", fill(tpl(t, "/open"), [["open", shown]]));
  }
  return c;
}

function stepLine(t: unknown, s: Step): string {
  const phase = phaseOf(s);
  return fill(tpl(t, "/step"), [["label", s.label], ["phase", tpl(t, `/phase/${phase}`)], ["attempt", String(s.attempts + 1)]]);
}

/** `compose(policy, facts)` → `agentlas.turn-prediction.v1`. */
export function compose(p: unknown, facts: unknown): TurnPrediction {
  const nowRaw = get(facts, "now_ms");
  const now = typeof nowRaw === "number" ? nowRaw : 0;
  const localeRaw = get(facts, "locale");
  const t = templatesFor(p, typeof localeRaw === "string" ? localeRaw : null);
  const empty = {};
  const ownerRaw = get(facts, "owner");
  const owner = ownerRaw === undefined ? empty : ownerRaw;
  const lastRaw = get(facts, "last_turn");
  const last = lastRaw === undefined ? empty : lastRaw;
  const historyRaw = get(facts, "history");
  const prev = isObject(historyRaw) ? historyRaw : empty;
  const progressRaw = get(facts, "progress");
  const progress = progressRaw === undefined ? empty : progressRaw;
  const itemsRaw = get(progress, "items");
  const items: unknown[] = Array.isArray(itemsRaw) ? itemsRaw : [];
  const labelsRaw = get(progress, "open_labels");
  const openLabels: string[] = Array.isArray(labelsRaw)
    ? labelsRaw.filter((x): x is string => typeof x === "string").map(rustTrim).filter((x) => x !== "") : [];
  const auto = flag(facts, "auto");
  const goalRaw = get(facts, "goal");
  const goal = isObject(goalRaw) ? goalRaw : null;

  const fp = fingerprint(p, items);
  const streak = get(prev, "decision") === "run" && get(prev, "fingerprint") === fp ? whole(prev, "streak") + 1 : 0;
  let autoTurns = whole(prev, "auto_turns");
  const retries = flag(last, "failed") ? whole(prev, "retries") + 1 : 0;
  const maxStreak = asU64(pointer(p, "/no_progress/max_streak")) ?? 2;
  const turnsMax = asU64(pointer(facts, "/budget/auto_turns_max")) ?? asU64(pointer(p, "/auto_turns/max")) ?? 40;
  const ladderRaw = pointer(p, "/retry/ladder_ms");
  const ladder: number[] = Array.isArray(ladderRaw) ? ladderRaw.filter((x): x is number => typeof x === "number") : [];

  const step = stepOf(get(facts, "step"));
  let decision: TurnDecision = "none";
  let reason: TurnPredictionReason = "nothing_open";
  let atMs: number | null = null;
  let composed: Composed | null = null;
  let rawText: string | null = null;
  let notice: string | null = null;
  const noticeOf = (key: string): string =>
    fill(tpl(t, `/notice/${key}`), [["streak", String(streak)], ["auto_turns", String(turnsMax)], ["retries", String(retries)]]);

  if (flag(owner, "unanswered")) {
    reason = "owner_active";
  } else if (goal) {
    const verdict = str(goal, "verdict") ?? "open";
    if (verdict === "done") {
      if (flag(goal, "final_reported")) {
        decision = "end";
        reason = "goal_done";
      } else {
        const c = base(p, t, goal, items, openLabels);
        c.push("prediction.reason", tpl(t, "/reason/final_report"));
        composed = c;
        decision = auto ? "run" : "offer";
        reason = "final_report";
      }
    } else if (verdict === "failed" || verdict === "stopped") {
      decision = "end";
      reason = verdict === "failed" ? "goal_failed" : "goal_stopped";
    } else if (flag(owner, "hold")) {
      decision = "wait";
      reason = "owner_hold";
      notice = noticeOf("owner_hold");
    } else if (retries > 0 && retries <= ladder.length) {
      decision = "wait";
      reason = "last_turn_failed";
      atMs = now + ladder[retries - 1]!;
      notice = noticeOf("last_turn_failed");
    } else if (retries > 0) {
      const c = base(p, t, goal, items, openLabels);
      if (step && (step.action === "run" || step.action === "observe")) c.push("prediction.step", stepLine(t, step));
      c.push("prediction.reason", fill(tpl(t, "/reason/retries_spent"), [["retries", String(retries)]]));
      composed = c;
      decision = "offer";
      reason = "retries_spent";
      notice = noticeOf("retries_spent");
    } else if (step && step.action === "wait") {
      decision = "wait";
      if (step.why === "person") {
        reason = "person_needed";
        notice = noticeOf("person_needed");
      } else if (step.atMs !== null) {
        reason = "retry_backoff";
        atMs = step.atMs;
      } else {
        reason = "precondition_open";
      }
    } else if (step && (step.action === "run" || step.action === "observe")) {
      const c = base(p, t, goal, items, openLabels);
      c.push("prediction.step", stepLine(t, step));
      const phase = phaseOf(step);
      if (!auto) {
        decision = "offer";
        reason = runReason(phase);
      } else if (streak >= maxStreak) {
        c.push("prediction.reason", fill(tpl(t, "/reason/no_progress"), [["streak", String(streak)]]));
        decision = "offer";
        reason = "no_progress";
        notice = noticeOf("no_progress");
      } else if (autoTurns >= turnsMax) {
        decision = "offer";
        reason = "budget_spent";
        notice = noticeOf("budget_spent");
      } else {
        decision = "run";
        reason = runReason(phase);
      }
      composed = c;
    } else {
      const c = base(p, t, goal, items, openLabels);
      c.push("prediction.reason", tpl(t, "/reason/nothing_open"));
      composed = c;
      decision = "offer";
      reason = "nothing_open";
    }
  } else {
    const suggestedRaw = get(facts, "suggested");
    const suggested = typeof suggestedRaw === "string" ? safeSuggestion(p, suggestedRaw) : null;
    if (suggested !== null) {
      decision = "offer";
      reason = "suggested";
      rawText = suggested;
    } else if (flag(facts, "plain_offer")) {
      decision = "offer";
      reason = "plain_default";
      const plain = tpl(t, "/plain_default");
      rawText = plain === "" ? null : plain;
    }
  }

  if (decision === "run") autoTurns += 1;
  const text = composed ? composed.lines.join("\n") : rawText;
  const modules = composed ? [...composed.modules] : [];
  const stepOut: TurnPredictionStep | null = step && goal
    ? { need: step.need, label: step.label, phase: phaseOf(step), attempts: step.attempts, max_attempts: step.maxAttempts }
    : null;
  return {
    schema: TURN_PREDICTION_SCHEMA,
    decision,
    reason,
    at_ms: atMs,
    text,
    notice,
    modules,
    step: stepOut,
    fingerprint: fp,
    streak,
    auto_turns: autoTurns,
    retries,
  };
}

/** `compose` with this build's policy copy. */
export function composeWithPolicy(facts: unknown): TurnPrediction {
  return compose(turnPredictionPolicy(), facts);
}

/** The notice code of a host notice that carries a prediction (and, for `offer`, the composer draft). */
export const GOAL_TURN_PREDICTION_NOTICE_CODE = "goal-turn-prediction";

// ── sha256 (FIPS 180-4), synchronous so the renderer can use it ─────────────

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n));

/** Lower-case hex sha256 of the bytes. */
export function sha256Hex(bytes: Uint8Array): string {
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const total = (((bytes.length + 9 + 63) / 64) | 0) * 64;
  const m = new Uint8Array(total);
  m.set(bytes);
  m[bytes.length] = 0x80;
  const view = new DataView(m.buffer);
  const bits = bytes.length * 8;
  view.setUint32(total - 8, Math.floor(bits / 0x1_0000_0000));
  view.setUint32(total - 4, bits >>> 0);
  const w = new Uint32Array(64);
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i += 1) {
      const a = w[i - 15]!, b = w[i - 2]!;
      w[i] = (w[i - 16]! + (rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3)) + w[i - 7]! + (rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10))) | 0;
    }
    let a = h[0]!, b = h[1]!, c = h[2]!, d = h[3]!, e = h[4]!, f = h[5]!, g = h[6]!, hh = h[7]!;
    for (let i = 0; i < 64; i += 1) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i]! + w[i]!) | 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h[0] = h[0]! + a; h[1] = h[1]! + b; h[2] = h[2]! + c; h[3] = h[3]! + d;
    h[4] = h[4]! + e; h[5] = h[5]! + f; h[6] = h[6]! + g; h[7] = h[7]! + hh;
  }
  let hex = "";
  for (const word of h) hex += word.toString(16).padStart(8, "0");
  return hex;
}
