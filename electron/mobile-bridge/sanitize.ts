import { Buffer } from "node:buffer";
import { currentUiLocale } from "../ui-locale";
import { rustCall } from "../rust-core/gate";

import { stripAgentControlBlocks } from "../../shared/agent-control-blocks";
import { flattenAskFences } from "../../shared/ask-fence-flatten";
import { MOBILE_BRIDGE_MAX_MESSAGE_BYTES } from "../../shared/mobile-bridge";
import { maskLocalPathsForRemote, REMOTE_POSIX_ROOT_SOURCE } from "../../shared/remote-projection";
import { maskPrivateKeyBlocks, SECRET_ASSIGNMENT_SOURCE } from "../../shared/secret-patterns";

// Private-key blocks go through the one shared rule (maskPrivateKeyBlocks): a truncated key is masked with its body too.
// Credential assignments (`password: …`, `token=…`) go through the one shared rule too (SECRET_ASSIGNMENT_SOURCE), so the
// phone, the suggestion validator and every Desktop write boundary agree on what a credential assignment is.
const SECRET_RE = new RegExp(String.raw`(?:\b(?:AKIA|ASIA)[0-9A-Z]{16}\b|\bAIza[0-9A-Za-z_-]{35}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b|\b(?:sk|rk|pk|xox[baprs]|gh[pousr])[-_][A-Za-z0-9_=-]{12,}\b|\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|${SECRET_ASSIGNMENT_SOURCE}|\bBearer\s+[A-Za-z0-9._~+\/-]{8,})`, "gi");
export const MOBILE_BRIDGE_POSIX_ROOT_SOURCE = REMOTE_POSIX_ROOT_SOURCE;
// The path masking itself lives in shared/remote-projection.ts (ROOT-R2 R2-I6: one function, one mask word, shared by the final, the notification preview, the history page and the surface manifest).
const DATA_URL_RE = /\bdata:[^,\s]{1,256},[^\s"'`<>]+/gi;
const TRUNCATION_SUFFIX = "…[truncated]";

/** Keep enough headroom for the response/event envelope and UTF-8 expansion. */
export const MOBILE_BRIDGE_SAFE_PAYLOAD_BYTES = MOBILE_BRIDGE_MAX_MESSAGE_BYTES - 64 * 1024;
export const MOBILE_BRIDGE_TRANSCRIPT_TEXT_BYTES = 64 * 1024;
/**
 * A drawn card or a native card goes out redacted like every other phone text: a path or key-like word in it is masked in place and the card is
 * never replaced by its bare label. Only text and quoted attribute values are masked, never markup: the credential rule accepts `<` and `>`
 * in a value, so run over the whole document it would eat the tags after `Password: x`. A native card is masked in its string values only.
 */
export function redactMobileInlineContent<T extends { kind: string }>(content: T): T {
  const mask = (value: string) => sanitizeMobileBridgeText(value, Buffer.byteLength(value, "utf8") + 64);
  const markup = (html: string) => html.replace(/(<[^>]*>)|([^<]+)/g, (_all, tag: string | undefined, text: string | undefined) => tag !== undefined
    ? tag.replace(/(=\s*)(?:"([^"]*)"|'([^']*)')/g, (_pair, eq: string, double: string | undefined, single: string | undefined) => double !== undefined ? `${eq}"${mask(double)}"` : `${eq}'${mask(single ?? "")}'`)
    : mask(text ?? ""));
  const walk = (value: unknown): unknown => typeof value === "string" ? mask(value) : Array.isArray(value) ? value.map(walk)
    : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, walk(item)])) : value;
  const item = content as unknown as { kind: string; html?: string; document?: unknown };
  return item.kind === "visual" && typeof item.html === "string" ? { ...content, html: markup(item.html) }
    : item.kind === "native" && item.document !== undefined ? { ...content, document: walk(item.document) } : content;
}

/** A typed result (a drawn card) is one atomic message: the cap that holds the whole card, below one history page (history-page.ts). */
export const MOBILE_BRIDGE_INLINE_UI_TEXT_BYTES = 192 * 1024;
export const MOBILE_BRIDGE_DISPLAY_TEXT_BYTES = 4 * 1024;

export function mobileBridgeJsonBytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}

export function truncateMobileBridgeUtf8(value: string, maxBytes: number): string {
  const budget = Math.max(0, Math.floor(maxBytes));
  if (Buffer.byteLength(value, "utf8") <= budget) return value;
  if (budget === 0) return "";
  const suffix = Buffer.byteLength(TRUNCATION_SUFFIX, "utf8") <= budget ? TRUNCATION_SUFFIX : "";
  const suffixBytes = Buffer.byteLength(suffix, "utf8");
  let low = 0;
  let high = value.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    const candidate = value.slice(0, middle);
    if (Buffer.byteLength(candidate, "utf8") + suffixBytes <= budget) low = middle;
    else high = middle - 1;
  }
  // Avoid returning a dangling high surrogate after slicing a UTF-16 string.
  let end = low;
  if (end > 0 && /[\uD800-\uDBFF]/.test(value[end - 1])) end -= 1;
  return `${value.slice(0, end)}${suffix}`;
}

/**
 * JSON permits escaped UTF-16 code units, while Flutter's paragraph builder
 * rejects isolated surrogates. Runtime streaming can briefly split an emoji
 * between two deltas, so repair malformed code units before serialization.
 */
export function repairMobileBridgeUtf16(value: string): string {
  let start = 0;
  let repaired = "";
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        index += 1;
        continue;
      }
    } else if (code < 0xdc00 || code > 0xdfff) {
      continue;
    }
    repaired += `${value.slice(start, index)}\ufffd`;
    start = index + 1;
  }
  return start === 0 ? value : repaired + value.slice(start);
}

/**
 * Desktop renders these protocol sentinels as controls. Mobile receives the
 * corresponding confirmation as structured data, so raw fence JSON must not
 * appear as assistant copy. A dangling opening fence is also hidden while a
 * streamed response is still being assembled.
 *
 * The ruleset lives in shared/agent-control-blocks.ts because Mobile ports the
 * exact same rules to Dart. Only ONE surface may own the rules; this function
 * stays as the bridge-facing name so existing call sites keep working.
 *
 * NOTE — this is never applied to a streamed `delta`. A delta is one chunk of a
 * client-accumulated string: a control fence can straddle two chunks, so
 * chunk-wise stripping both misses the block and corrupts the accumulation.
 * Stripping a delta would also force `textLen` to be dropped, which is the
 * client's only stream-desync detector. Mobile therefore strips the accumulated
 * text at render time instead.
 */
export function stripMobileBridgeControlFences(value: string, locale: "ko" | "en" = currentUiLocale()): string {
  // ★질문 펜스는 지우지 않고 **평문으로 렌더**한다(shared/ask-fence-flatten.ts).
  // 지우면 모바일 사용자는 질문받은 사실조차 모른 채 대화가 멎는다 — 텔레그램은
  // 평문화기를 갖고 있었는데 모바일만 통째 삭제였다(실측 2026-08-18). 나머지 제어
  // 블록(Memory Events 등)은 보여줄 값이 아니라 지울 값이므로 스트리퍼가 계속 맡는다.
  return stripAgentControlBlocks(flattenAskFences(value, locale));
}

/**
 * Sanitize every free-form string before it crosses the Desktop/Mobile trust
 * boundary. Ordinary transcript text stays readable; credential material,
 * local absolute paths, and in-memory attachment data URLs never cross.
 */
/** True when the sanitizer leaves Decision text unchanged (a Decision is sent only as the exact Main text). */
export function mobileBridgeDecisionTextCurrent(value: string): boolean {
  return sanitizeMobileBridgeText(value, Buffer.byteLength(value, "utf8") + 64) === value;
}

/** Longest text (UTF-16 units) handed to the Rust twin: its ECMAScript regex engine is a recursive matcher, so very long text stays on this path. Rust runs a text of up to
 *  384 units on the calling thread and a longer one on its big-stack worker (bridge.rs SYNC_UNITS). */
const RUST_SANITIZE_MAX_UNITS = 65_536;

/** Rust twin: agentlas-core desktop-bridge `sanitize::sanitize_text`, answering in the app (gate.ts: no switch; a test harness in shadow
 * compares the first 256 calls and then one in 16). Text crosses as UTF-16, so a lone surrogate arrives as the TypeScript path sees it. */
export function sanitizeMobileBridgeText(value: string, maxBytes: number): string {
  return rustCall("bridge", "sanitizeMobileBridgeText", () => sanitizeMobileBridgeTextTs(value, maxBytes), (core) => core.bridgeSanitizeText(value, maxBytes), {
    eligible: typeof value === "string" && value.length <= RUST_SANITIZE_MAX_UNITS && typeof maxBytes === "number",
    sample: { always: 256, every: 16 },
    equal: (a, b) => a === b,
    digest: (text) => text,
  });
}

function sanitizeMobileBridgeTextTs(value: string, maxBytes: number): string {
  const safe = maskLocalPathsForRemote(maskPrivateKeyBlocks(repairMobileBridgeUtf16(value)
    .replace(DATA_URL_RE, "[redacted-data-url]"), "[redacted-secret]")
    .replace(SECRET_RE, "[redacted-secret]"));
  return truncateMobileBridgeUtf8(safe, maxBytes);
}

// C0/C1 controls except tab/LF/CR, bidi embeddings/overrides/isolates
// (CVE-2021-42574 "Trojan Source"), zero-width space and BOM. ZWJ/ZWNJ stay:
// they are part of real scripts and emoji.
const MAIL_INVISIBLE_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

/**
 * Mail text is the owner's own mail, not a Desktop transcript: it must reach
 * the phone exactly as written. `sanitizeMobileBridgeText` rewrites paths and
 * token-looking words, and a draft read through it and saved back would
 * silently replace the owner's original with "[local-path]" (EDGE-CASES M4).
 * Here only invisible/direction-changing characters are removed and the byte
 * budget applied.
 */
export function sanitizeMailText(value: string, maxBytes: number): string {
  return truncateMobileBridgeUtf8(repairMobileBridgeUtf16(value).replace(MAIL_INVISIBLE_RE, ""), maxBytes);
}

/** One-line metadata (subject, sender name): newlines also flattened. */
export function sanitizeMailLine(value: string, maxBytes: number): string {
  return sanitizeMailText(value.replace(/[\r\n\t\u2028\u2029]+/g, " "), maxBytes);
}
