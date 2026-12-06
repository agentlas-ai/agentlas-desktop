/**
 * The machine marker of a server-owned watch check (service COMPANION_SERVER_WATCH_V1): a place's answer to one check starts with `WATCH:MET` or `WATCH:NOT_MET`; the SERVICE reads it from the finish report (plural-work-core.ts finishRow).
 * The person never sees it: the stored chat is shown without it (store/chats.ts projectChatMessageRows) and so is the received-work card (plural-work-real.ts). The raw stored text keeps it, because the finish report is read from there.
 * Same shape as the service's parseWatchResult (companion-watch-shared.mjs): the marker opens the FIRST non-empty line; text after it on that line stays. Pure; no imports.
 */
const MARKER = /^[\s`*_>#-]*WATCH\s*:\s*(?:NOT_MET|MET)\b[\s`*_.!:-]*(.*)$/i;
const SITE_MARKER = /^[\s`*_>#-]*SITE\s*:\s*BLOCKED\s+\S{1,255}\s+(?:bot_check|datacenter_block|http_403|login_required)\b[\s`*_.!:-]*(.*)$/i;
export function stripWatchMarker(text: string): string {
  if (typeof text !== "string" || !/WATCH|SITE/i.test(text)) return text;
  const lines = text.replace(/\r/g, "").split("\n");
  const at = lines.findIndex(l => l.trim() !== "");
  if (at < 0) return text;
  const m = MARKER.exec(lines[at]!) ?? SITE_MARKER.exec(lines[at]!);   // also the site-blocked marker line (companion-site-blocked.mjs): the service reads it, the person never sees it
  if (!m) return text;
  return [...(m[1] ? [m[1]] : []), ...lines.slice(at + 1)].join("\n").replace(/^\n+/, "");
}
