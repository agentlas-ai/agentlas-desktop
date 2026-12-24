// Credential/secret detection, shared by every write boundary that must never persist or
// transmit a live key. Historically each boundary carried its own inline regex (13+ copies),
// so a key format was caught in one place and stored in plain text in another — the Memory
// Curator, for instance, missed github_pat_/AIza/glpat/JWT while ontology export caught them.
// One list, one behaviour: extend HERE, not at a call site.
//
// Scope rule: match *credential shapes*, not the words around them. Ordinary prose that
// mentions "token" or a hyphenated phrase must not trip this — a false positive silently
// drops a user's memory or blocks a legitimate note, which is its own kind of data loss.

/** Live-credential shapes across the providers this product actually touches. */
const SECRET_SHAPES: RegExp[] = [
  // Company-only Native device credentials.
  /agcni_v1_[A-Za-z0-9_-]{43}/,
  // GitHub: classic PAT (ghp_), OAuth/user/server tokens (gho_/ghu_/ghs_/ghr_), fine-grained PAT.
  /gh[pousr]_[A-Za-z0-9]{20,}/,
  /github_pat_[A-Za-z0-9_]{20,}/,
  // Slack bot/user/app tokens.
  /xox[baprs]-[A-Za-z0-9-]{20,}/,
  // AWS access key ids (long-lived and STS).
  /(?:AKIA|ASIA)[0-9A-Z]{16}/,
  // Google / Firebase API keys.
  /AIza[0-9A-Za-z_-]{30,}/,
  // Stripe and similar: secret/restricted/publishable, live or test.
  /(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{16,}/,
  // OpenAI / Anthropic, including the newer provider-segmented forms (sk-proj-, sk-ant-).
  // Keys only ever start a token: without the left boundary the "sk-" inside an
  // ordinary kebab-case code was taken for a key — "task-force-failed" reached
  // the owner as "ta[redacted]" (2026-09-28), "decision-task-..." likewise.
  /(?<![A-Za-z0-9_-])sk-(?:proj-|ant-)?[A-Za-z0-9_-]{12,}/,
  // HuggingFace, GitLab, npm.
  /hf_[A-Za-z0-9]{20,}/,
  /glpat-[A-Za-z0-9_-]{20,}/,
  /npm_[A-Za-z0-9]{20,}/,
  // JWTs (three base64url segments) — bearer tokens frequently land in pasted logs.
  /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/,
  // Telegram bot tokens.
  /\b[0-9]{8,}:[A-Za-z0-9_-]{25,}\b/,
  // Private key blocks.
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];

/*
 * Credential assignments (`password: hunter22`, `token=…`): ONE rule for every boundary (review 2026-10-16 H4). Before,
 * this list and the mobile bridge sanitizer each had their own: the sanitizer also caught bare token/session/cookie, so
 * `token=<value>` passed the suggestion validator while the phone redacted it, and the phone (which copies the bridge
 * sanitizer verbatim) disagreed with every Desktop write boundary. Measured on the owner's store before choosing the
 * value shape: a plain union of the two key lists newly flagged 3 of 4,571 memory entries, all prose ("session: <word>",
 * "token: <Korean word>") — each of those boundaries drops or rewrites the whole item. So:
 *   - a key that only ever names a credential (password, passwd, secret, api key, access/auth token) counts with any
 *     value of 4+ characters;
 *   - a key that is also an everyday word (token, session, cookie, pwd, bearer, authorization) counts in config syntax
 *     (`token=value`, no space before the value, 4+ characters), or with any separator when the value is
 *     credential-shaped: 6+ characters holding a digit, or a 16+ character run of key characters. Prose such as
 *     "session: Tuesday" stays. An `Authorization: Bearer …` header is still caught by the Bearer shape at the
 *     boundaries that have it.
 * The front boundary is a plain `\b`. Audit 48 widened it to "not a letter or digit" to see `DB_PASSWORD=…`; found that this made this single admission rule drop ordinary lines (`max_token=4096`, `has_password=true`),
 * so the widened form is `MIGRATION_ASSIGNMENT_SOURCE` below, read only by the first-run gate that decides what is sent to a model.
 * Exported as a source string so the mobile bridge sanitizer builds its pattern from it; the phone ports it verbatim.
 */
const ASSIGNMENT_VALUE_CHAR = String.raw`[^,\s"'}\`\]]`;
const ASSIGNMENT_BODY = String.raw`(?:(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)\b\s*[:=]\s*["']?${ASSIGNMENT_VALUE_CHAR}{4,}|(?:token|session|cookie|pwd|bearer|authorization)\b(?:=["']?${ASSIGNMENT_VALUE_CHAR}{4,}|\s*[:=]\s*["']?(?:(?=${ASSIGNMENT_VALUE_CHAR}*[0-9])${ASSIGNMENT_VALUE_CHAR}{6,}|[A-Za-z0-9._~+=-]{16,})))`;
export const SECRET_ASSIGNMENT_SOURCE = String.raw`\b${ASSIGNMENT_BODY}`;
/** The same assignment shape with the widened front boundary of defect 8 (not a letter or digit, so `DB_PASSWORD=…` is seen). MIGRATION-ONLY: only the first-run gate that decides what a model may be sent reads it (`electron/migration/first-run-labels.ts`); the shared rule above keeps the plain word boundary (defect A: `max_token=4096` and `has_password=true` are ordinary lines). */
export const MIGRATION_ASSIGNMENT_SOURCE = String.raw`(?<![A-Za-z0-9])${ASSIGNMENT_BODY}`;
const SECRET_ASSIGNMENT_RE = new RegExp(SECRET_ASSIGNMENT_SOURCE, "i");

/** Single source of truth. Case-insensitive: providers are inconsistent about casing. */
export const SECRET_PATTERNS: RegExp[] = [
  ...SECRET_SHAPES.map((re) => new RegExp(re.source, "i")),
  SECRET_ASSIGNMENT_RE,
];

/**
 * Does any of these rules match? One scan with all of them joined, made from the rules themselves, so a rule added to a list is in it.
 * A text no rule matches is left as it is by each of them in turn, so a boundary may return it at once: that is nearly every text.
 * Rules are joined by their flags; `g` only says "replace every match", `m` and `i` change what matches and are kept.
 */
export function anyRuleMatches(rules: readonly RegExp[]): (text: string) => boolean {
  const byFlags = new Map<string, string[]>();
  for (const rule of rules) {
    const flags = rule.flags.replace(/[gy]/g, "");
    byFlags.set(flags, [...(byFlags.get(flags) ?? []), `(?:${rule.source})`]);
  }
  const joined = [...byFlags].map(([flags, sources]) => new RegExp(sources.join("|"), flags));
  return (text) => joined.some((rule) => rule.test(text));
}

/** The same rules, replacing every match. Built once: this runs on every string of every event read or written, and building the rules
 * anew for each was most of what opening a long conversation cost (`replace` starts a global rule at the beginning each time). */
const SECRET_PATTERNS_EVERYWHERE: RegExp[] = SECRET_PATTERNS.map((re) => new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`));

/** True when the text contains something that looks like a live credential. */
export function looksSecret(content: string): boolean {
  return SECRET_PATTERNS.some((re) => re.test(content));
}

/*
 * Private-key blocks: ONE rule for every masking boundary (owner decision 2026-10-16, option B, "비밀키 안가려도됨":
 * do not over-mask the text around a key; this is not "stop masking keys").
 *   - A complete block (BEGIN header … END line) is masked whole, END line included. It never spans into another
 *     block's BEGIN, so prose between an unterminated header and a later block stays.
 *   - An unterminated header is masked with the body that follows it, and the mask stops at the first token that is
 *     not body. Body tokens: base64 runs of 16+ characters holding a digit, "+" or "/" (a wrapped PEM line), shorter
 *     "="-padded runs (a last line), and the RFC 1421 Proc-Type / DEK-Info lines of a legacy encrypted key. Tokens are
 *     separated by whitespace, CRLF or LF, or the escaped \n / \r of a JSON string. Prose words carry no digit, so a
 *     sentence after a truncated key stays readable.
 *   - Accepted by that decision: a truncated key may expose a short trailing fragment (an unpadded last line under 16
 *     characters, or one with no digit, "+" or "/").
 */
const PRIVATE_KEY_HEADER = "-----BEGIN [A-Z ]*PRIVATE KEY-----";
const PRIVATE_KEY_COMPLETE_RE = new RegExp(`${PRIVATE_KEY_HEADER}(?:(?!-----BEGIN )[\\s\\S])*?-----END [A-Z ]*PRIVATE KEY-----`, "gi");
const PRIVATE_KEY_BODY_SEPARATOR = String.raw`(?:[ \t\r\n]|\\[rn])+`;
const PRIVATE_KEY_BODY_TOKEN = String.raw`(?:(?=[A-Za-z0-9+/]*[0-9+/])[A-Za-z0-9+/]{16,}={0,2}|[A-Za-z0-9+/]{2,}={1,2}|(?:Proc-Type|DEK-Info):[ \t]*[A-Za-z0-9,-]+)(?![A-Za-z0-9+/=._:@-])`;
const PRIVATE_KEY_UNTERMINATED_RE = new RegExp(`${PRIVATE_KEY_HEADER}(?:${PRIVATE_KEY_BODY_SEPARATOR}${PRIVATE_KEY_BODY_TOKEN})*`, "gi");

const PRIVATE_KEY_HEADER_RE = new RegExp(PRIVATE_KEY_HEADER, "i");
/** What `redactSecrets` changes, for a boundary that has rules of its own to join to it (`anyRuleMatches`). */
export const REDACTED_SECRET_RULES: readonly RegExp[] = [PRIVATE_KEY_HEADER_RE, ...SECRET_PATTERNS];
const holdsSecret = anyRuleMatches(REDACTED_SECRET_RULES);

/** Mask private-key blocks by the one bounded rule above, keeping every character around them. */
export function maskPrivateKeyBlocks(content: string, marker = "[redacted-secret]"): string {
  if (!PRIVATE_KEY_HEADER_RE.test(content)) return content;
  return content.replace(PRIVATE_KEY_COMPLETE_RE, marker).replace(PRIVATE_KEY_UNTERMINATED_RE, marker);
}

/** Replace credential-shaped substrings with a marker, preserving the surrounding text.
 *  Use where dropping the whole payload would lose more than it protects. */
export function redactSecrets(content: string, marker = "[redacted-secret]"): string {
  if (!holdsSecret(content)) return content;
  // A whole key block, or a truncated one with its body; never the header alone, never the text after it.
  let out = maskPrivateKeyBlocks(content, marker);
  for (const re of SECRET_PATTERNS_EVERYWHERE) out = out.replace(re, marker);
  return out;
}
