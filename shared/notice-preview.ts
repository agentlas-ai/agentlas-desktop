/**
 * What a phone's lock-screen notice says of an answer (owner 2026-12-03): the first two lines of the answer's own words, no markdown marks, no opening filler, and when the answer starts with a
 * table or a code block the first two lines of the prose around it. Pure; no model. The same rules, with the same fixtures, are written in agentlas/AgentsAtlas/app/companion-notice-preview.mjs
 * (the personal agent's server) and mobile/app/lib/core/services/notice_preview.dart (the phone's own notices).
 */
export const NOTICE_PREVIEW_LINES = 2;
export const NOTICE_PREVIEW_MAX_CHARS = 200;

const FILLER: RegExp[] = [
  /^(안녕하세요|안녕|네|넵|알겠(습니다|어요|어)|좋아요|물론이죠|물론입니다)[\s!,.~]*$/u,
  /^(결과(는|를)?\s*(입니다|이에요|이야|알려\s*드릴게요|정리했어요|정리해\s*드릴게요))[\s:!.]*$/u,
  /^(다음과\s*같(습니다|아요|아)|아래와\s*같(습니다|아요|아)|정리하면\s*다음과\s*같(습니다|아요|아)|요약하면\s*다음과\s*같(습니다|아요|아))[\s:!.]*$/u,
  /^(hello|hi|hey|sure|okay|ok|certainly|of course|absolutely)[\s!,.~]*$/iu,
  /^(here('| i)?s?( is| are)?( the| your)?( result| results| summary| answer)?|the results? (is|are)( as follows)?|as follows|results?|summary)[\s:!.]*$/iu,
];

function cleanLine(raw: string): string {
  return raw
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\((?:[^()]|\([^)]*\))*\)/g, "$1")
    .replace(/<(https?:\/\/[^>\s]+)>/g, "")
    .replace(/^\s{0,3}#{1,6}\s+/, "")
    .replace(/^\s*>+\s?/, "")
    .replace(/^\s*(?:[-*+•]|\d{1,2}[.)])\s+/, "")
    .replace(/(\*\*|__|~~)(.+?)\1/g, "$2")
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?=$|[^*\w])/g, "$1$2")
    .replace(/`+([^`]*)`+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** The notice body of an answer, or null when it has no prose to show (the fixed words are then the caller's). */
export function noticePreview(text: unknown, opts: { lines?: number; maxChars?: number } = {}): string | null {
  const lines = opts.lines ?? NOTICE_PREVIEW_LINES;
  const maxChars = opts.maxChars ?? NOTICE_PREVIEW_MAX_CHARS;
  if (typeof text !== "string" || text.trim() === "") return null;
  const out: string[] = [];
  let fenced = false;
  let leading = true;
  for (const rawLine of text.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (/^(```|~~~)/.test(trimmed)) { fenced = !fenced; continue; }
    if (fenced || trimmed === "") continue;
    if (/^\|.*\|?\s*$/.test(trimmed) || /^[-:| ]{3,}$/.test(trimmed) || /^\s*\|/.test(trimmed)) continue; // a table row
    let line = cleanLine(rawLine);
    if (line === "") continue;
    if (leading) {
      let rest = line;
      for (;;) {
        const m = /^([^.!?。]{1,30}[.!?。]+)\s*/u.exec(rest);
        if (!m || !FILLER.some((re) => re.test(m[1].replace(/[.!?。]+$/u, "").trim()))) break;
        rest = rest.slice(m[0].length);
      }
      if (rest === "" || FILLER.some((re) => re.test(rest))) continue;
      line = rest;
    }
    leading = false;
    out.push(line);
    if (out.length >= lines) break;
  }
  if (out.length === 0) return null;
  let body = out.join("\n");
  if ([...body].length > maxChars) body = `${[...body].slice(0, maxChars - 1).join("").trimEnd()}…`;
  return body;
}

/** The request of an approval as one line for the lock screen: what is being done and to what (`tool: detail`), at most 160 characters. The caller redacts it first (sanitizeMobileBridgeText). */
export function approvalLine(tool: unknown, detail: unknown, maxChars = 160): string | null {
  const t = typeof tool === "string" ? tool.replace(/\s+/g, " ").trim() : "";
  const d = typeof detail === "string" ? detail.replace(/\s+/g, " ").trim() : "";
  const line = t && d ? `${t}: ${d}` : t || d;
  if (!line) return null;
  return [...line].length > maxChars ? `${[...line].slice(0, maxChars - 1).join("").trimEnd()}…` : line;
}
