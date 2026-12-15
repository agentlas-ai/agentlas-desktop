/**
 * The site-blocked marker block (service switch COMPANION_SITE_BLOCKED_V1; companion-site-blocked.mjs reads the answer's first line). One fixed text, three carriers: a received work row and left words (plural-work-core.ts)
 * and the managed host's direct send of the phone's cloud face (supervisor-service.ts: the model's turn input gets it after the person's words; the stored visible message is untouched). Module desktop.plural-work.received
 * rev 4 (rows, left words) and desktop.supervisor.site-blocked-turn rev 1 (direct sends). Pure; no imports.
 */
export const PLURAL_SITE_MARK = "[사이트 차단";
/** Server-owned watch (service switch COMPANION_SERVER_WATCH_V1): the mark of the block that tells a watch's answer it is one check. */
export const PLURAL_WATCH_MARK = "[서버 감시";
/** The first answer line the service reads as the blocked signal (the same shape as companion-site-blocked.mjs). */
export const SITE_FIRST_LINE = /^[\s`*_>#-]*SITE\s*:\s*BLOCKED\s+\S{1,255}\s+(?:bot_check|datacenter_block|http_403|login_required)\b/i;
export const SITE_BLOCKED_LINE = `\n\n${PLURAL_SITE_MARK} — 사이트가 기계 접속을 막으면(캡차·사람 확인 화면, 클라우드·데이터센터 접속 차단, 403 접근 거부, 로그인 요구) 우회하거나 풀려고 하지 말고, 답의 첫 줄에 SITE:BLOCKED <사이트 호스트> <bot_check|datacenter_block|http_403|login_required> 한 줄만 쓴다(감시 확인이면 WATCH 줄 대신 이 줄). 둘째 줄부터 본 것을 한두 문장으로 쓴다.]`;
/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.37). */
type startsWithSiteBlockedTsSig = (text: string) => boolean;

/** The watch block of LEFT WORDS of a watch the service owns (the service asks again at each interval, so this answer sets the watch up and checks once). Turn context, never part of the stored message. */
export const SERVER_WATCH_MESSAGE_LINE = `\n\n${PLURAL_WATCH_MARK} — 이 요청은 서버가 정해진 간격으로 다시 확인한다. 지금은 대상과 조건을 정리하고 한 번만 확인한다. 반복·예약·자동화(스케줄, 타이머, 알림 예약)는 만들지 않는다.]`;
/**
 * The model's turn input of a supervisor reply: the person's stored words, then (turn context) the server-watch block and the site-blocked block when they apply. ONE function for the dispatch (supervisor-service.ts drain) and for the binding check
 * (supervisor-command-binding.ts): the binding stays an exact comparison, derived from what is stored (the payload text, the payload's serverWatch flag, the persisted dispatch frame's siteBlocked) - the stored/visible message never holds an instruction.
 * Modules: desktop.supervisor.site-blocked-turn rev 2 (turn-context). Pure.
 */
export function turnPromptOfTs(text: string, parts: { serverWatch?: boolean; siteBlocked?: boolean }): string {
  return text + (parts.serverWatch === true ? SERVER_WATCH_MESSAGE_LINE : "") + (parts.siteBlocked === true ? SITE_BLOCKED_LINE : "");
}

// ---- Rust group `one` (AGENTLAS_RUST_ONE; agentlas-core crates/desktop-one). The TypeScript originals above keep the *Ts names. ----
import { rustCall, rustRequired } from "../rust-core/gate";
import { oneRust } from "../rust-core/one-call";
export function startsWithSiteBlocked(...args: Parameters<startsWithSiteBlockedTsSig>): ReturnType<startsWithSiteBlockedTsSig> {
  // The original reads String(text ?? "") first; that conversion (and its throw for a Symbol) stays here, so Rust always gets the same text.
  const text = String(args[0] ?? "");
  return rustRequired("one", "one.site-blocked-block.startsWithSiteBlocked", (core) => oneRust<ReturnType<startsWithSiteBlockedTsSig>>(core, "pl_site_blocked", { text }));
}
export function turnPromptOf(...args: Parameters<typeof turnPromptOfTs>): ReturnType<typeof turnPromptOfTs> {
  return rustCall("one", "one.site-blocked-block.turnPromptOf", () => turnPromptOfTs(...args), (core) => oneRust<ReturnType<typeof turnPromptOfTs>>(core, "pl_turn_prompt", { text: args[0], serverWatch: args[1]?.serverWatch, siteBlocked: args[1]?.siteBlocked }));
}
