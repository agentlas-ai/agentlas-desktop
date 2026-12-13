/**
 * The phone's live browser card (an "agent" card like ChatGPT's): while a run's browser tool works, the phone shows the run's current step, "using the browser" and a small picture of the page being looked at; it becomes the answer when the run ends.
 *
 *   event     invoke.event { runId, chatId, event: { kind: "browser.frame", browserFrame: LiveCardFrame } }
 *   snapshot  the last frame of a RUNNING run is `turns[].liveFrame` of the One supervisor snapshot (same fields); cleared when the run ends.
 *
 * This module is the pure logic (no Electron, no CDP): cadence, change detection, the size cap and the sensitive-page rule. The capture itself and the emit are injected (mobile-bridge/authority.ts wires them; tests inject fakes).
 *   - Cadence: at most one frame per MIN_INTERVAL_MS per run, plus one right after each navigation; no frame when the page did not change (same url + title + picture).
 *   - Picture: JPEG data URL, ~640 px wide, at most MAX_IMAGE_BYTES decoded (quality, then width, are lowered until it fits; if nothing fits, the frame carries no picture, never a bigger one).
 *   - Privacy: a sign-in, password, payment / checkout or 2FA page is never captured for the phone: the event goes out with image null and reason "sensitive_page" (and no page title, the url cut to its origin).
 *   - Cost: nothing runs unless a phone is attached (`following()`), a run's capture starts only after one of ITS browser tool calls finished, and a run stops polling 15 s after its last browser activity.
 */
import { canonicalAgentlasBrowserToolName } from "../../shared/graph-browser-observation";
import { createHash } from "node:crypto";

export const LIVE_CARD_MIN_INTERVAL_MS = 2_000;
export const LIVE_CARD_ACTIVE_WINDOW_MS = 15_000;
export const LIVE_CARD_MAX_IMAGE_BYTES = 100 * 1024;
/** Picture ladders tried in order until one fits the byte cap: ~640 px at falling quality, then narrower. */
export const LIVE_CARD_PICTURE_STEPS: ReadonlyArray<{ width: number; quality: number }> = [
  { width: 640, quality: 60 }, { width: 640, quality: 40 }, { width: 640, quality: 25 }, { width: 480, quality: 30 }, { width: 320, quality: 30 },
];
const TITLE_MAX = 200, STEP_MAX = 200, URL_MAX = 2_000;

export interface LiveCardFrame {
  runId: string;
  sequence: number;
  /** The run's current step in plain words when known, else "". */
  title: string;
  pageTitle: string;
  /** Sanitized as live-view does (credentials and credential-shaped values removed). */
  url: string;
  /** JPEG data URL, or null (a sensitive page, or nothing fits the cap). */
  image: string | null;
  /** Why there is no picture: "sensitive_page" | "too_large"; absent with a picture. */
  /** Why there is no picture: "sensitive_page" (a sign-in / payment / 2FA page), "human_check" (a site's human check is up), "loading" (a navigation has started, no page yet), "too_large". Absent with a picture. */
  reason?: "sensitive_page" | "human_check" | "loading" | "too_large";
  at: string;
}

export interface LiveCardCapture { available: boolean; dataUrl: string | null; title: string | null; url: string | null }

/** In-memory last frame of each RUNNING run (read by the supervisor snapshot in the same process). */
const liveFrames = new Map<string, LiveCardFrame>();
export const liveFrameOfRun = (runId: string | null | undefined): LiveCardFrame | undefined => (typeof runId === "string" ? liveFrames.get(runId) : undefined);
export function setLiveFrameOfRun(runId: string, frame: LiveCardFrame | null): void {
  if (frame === null) liveFrames.delete(runId);
  else { liveFrames.set(runId, frame); while (liveFrames.size > 64) liveFrames.delete(liveFrames.keys().next().value as string); }
}

// ---- the sensitive-page rule ---------------------------------------------------------------------------------------------------------
const SENSITIVE_PATH = /(?:^|[/_.-])(?:log-?in|sign-?in|sign-?on|sso|auth(?:enticate|orize)?|oauth2?|password|passwd|forgot|reset-?password|2fa|mfa|otp|two-?factor|verify|verification|checkout|payments?|pay|billing|cards?|wallet|secure-?code|captcha)(?:$|[/_.?#-])/iu;
const SENSITIVE_HOST = /^(?:accounts?|login|signin|sso|auth|id|secure|pay|payments?|checkout|billing|wallet)[.-]/iu;
const SENSITIVE_TITLE = /(?:sign[ -]?in|log[ -]?in|password|passcode|verification code|two[- ]?factor|2-?step|one-time|checkout|payment|credit card|card number|billing|로그인|로그 인|비밀번호|결제|인증|본인확인|카드\s?번호|간편\s?결제)/iu;

/** True for a page that must never be shown on the phone's card. url / title as the browser reports them; `ladderBlocked` = the browser ladder's own latest word for this chat is a sign-in wall or a human check. */
export function isSensitiveBrowserPage(input: { url?: string | null; title?: string | null; ladderBlocked?: boolean }): boolean {
  if (input.ladderBlocked === true) return true;
  const title = typeof input.title === "string" ? input.title : "";
  if (title && SENSITIVE_TITLE.test(title)) return true;
  if (/(?:api[ _-]?keys?|access[ _-]?tokens?|credentials?|secret[ _-]?keys?|비밀\s?키|액세스\s?토큰|API\s?키)/iu.test(title + " " + (input.url ?? ""))) return true;
  const raw = typeof input.url === "string" ? input.url : "";
  if (!raw) return false;
  try {
    const url = new URL(raw);
    if (SENSITIVE_HOST.test(url.hostname)) return true;
    if (SENSITIVE_PATH.test(url.pathname) || SENSITIVE_PATH.test(url.hash.slice(1))) return true;
    for (const key of url.searchParams.keys()) if (/^(?:password|passwd|otp|code|token|key|secret|access_token|login|signin)$/iu.test(key)) return true;
  } catch { return true; } // a url that cannot be read is not shown
  return false;
}

/** The origin of a url, or "" (what a sensitive page keeps of its address). */
export function originOf(raw: string | null | undefined): string {
  try { const u = new URL(String(raw ?? "")); return /^https?:$/u.test(u.protocol) ? u.origin : ""; } catch { return ""; }
}

/** Decoded size of a JPEG data URL, or Infinity when it is not one. */
export function dataUrlBytes(dataUrl: string): number {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/u.exec(dataUrl);
  return m ? Math.floor((m[1]!.length * 3) / 4) - (m[1]!.endsWith("==") ? 2 : m[1]!.endsWith("=") ? 1 : 0) : Infinity;
}

/** The card's title on a sensitive page: generic, never the step or the action. */
export const SENSITIVE_STEP = { ko: "로그인 화면", en: "Sign-in page" } as const;
/** The card's title while a site's human check is up. */
export const HUMAN_CHECK_STEP = { ko: "사람 확인 화면", en: "Human check" } as const;
/** An open navigation (a human check can hold the call for minutes) is looked at this often, for at most CALL_OPEN_WINDOW_MS. */
export const LIVE_CARD_OPEN_POLL_MS = 2_000;
export const LIVE_CARD_CALL_OPEN_WINDOW_MS = 5 * 60_000;

/** A browser tool call (as the run recorded it: name + args JSON) reduced to the agentlas-browser tool and its parsed args; the call_mcp_tool envelope is opened. null = not a browser call. */
export function normalizeBrowserCall(name: unknown, argsJson: unknown): { tool: string; args: Record<string, unknown> } | null {
  let tool = typeof name === "string" ? canonicalAgentlasBrowserToolName(name) : "";
  let args: Record<string, unknown> = {};
  try { const parsed = typeof argsJson === "string" && argsJson ? JSON.parse(argsJson) : {}; if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) args = parsed as Record<string, unknown>; } catch { args = {}; }
  if (tool === "call_mcp_tool") {
    if (args.ServerName !== "agentlas-browser" || typeof args.ToolName !== "string") return null;
    tool = args.ToolName;
    const nested = args.Arguments;
    args = nested && typeof nested === "object" && !Array.isArray(nested) ? nested as Record<string, unknown> : {};
  }
  const m = /(?:^|__)(browser_[a-z_]+)$/u.exec(tool);
  return m ? { tool: m[1]!, args } : null;
}

const PAIR = (ko: string, en: string) => ({ ko, en });
const TYPING = new Set(["browser_type", "browser_fill_form", "browser_press_key"]);
const READING = new Set(["browser_snapshot", "browser_find", "browser_evaluate", "browser_take_screenshot", "browser_wait_for", "browser_console_messages", "browser_network_requests", "browser_network_request"]);
/**
 * The last browser action in plain words, in the host's locale. From the tool NAME and at most the HOST of a navigation (never the path, query or fragment) - never any typed or filled text, so a password cannot reach the card.
 * ko "naver.com 여는 중", "입력 중", "페이지 읽는 중"; en "Opening naver.com", "Typing", "Reading the page".
 */
export function browserActionTitle(tool: string, args: Record<string, unknown>, locale: "ko" | "en"): string {
  const pick = (p: { ko: string; en: string }) => p[locale];
  if (tool === "browser_navigate") {
    let host = "";
    try { const u = new URL(String(args.url ?? "")); if (/^https?:$/u.test(u.protocol)) host = u.hostname.replace(/^www\./u, "").slice(0, 80); } catch { host = ""; }
    return host ? (locale === "ko" ? `${host} 여는 중` : `Opening ${host}`) : pick(PAIR("페이지 여는 중", "Opening a page"));
  }
  if (tool === "browser_navigate_back") return pick(PAIR("이전 페이지로 돌아가는 중", "Going back"));
  if (TYPING.has(tool)) return pick(PAIR("입력 중", "Typing"));
  if (tool === "browser_click" || tool === "browser_hover" || tool === "browser_drag") return pick(PAIR("누르는 중", "Clicking"));
  if (tool === "browser_select_option") return pick(PAIR("항목 고르는 중", "Choosing an option"));
  if (READING.has(tool)) return pick(PAIR("페이지 읽는 중", "Reading the page"));
  return pick(PAIR("브라우저 작업 중", "Working in the browser"));
}

export interface LiveCardDeps {
  /** One capture of the run's current browser page at the given size/quality (task-frame.ts captureTaskBrowserFrame). */
  capture(chatId: string, picture: { width: number; quality: number }, runId: string): Promise<LiveCardCapture>;
  emit(frame: LiveCardFrame, chatId: string): void;
  /** True while a phone is attached and could show the card; false = nothing is captured. */
  following(): boolean;
  /** The browser ladder's latest word for the chat is a sign-in wall / human check. */
  ladderBlocked?(chatId: string): boolean;
  /** The browser ladder says a human check is up for this chat now (ladder-signal.ts browserHumanCheckActive). */
  humanCheck?(chatId: string): boolean;
  /** The host's locale for the generic words (default en). */
  locale?(): "ko" | "en";
  now?(): number;
  setTimer?(fn: () => void, ms: number): { cancel(): void };
}

interface RunCard { chatId: string; step: string; action: string; callOpen: boolean; openUntil: number; openUrl: string; openTimer: { cancel(): void } | null; sequence: number; lastAt: number; lastKey: string | null; busy: boolean; activeUntil: number; timer: { cancel(): void } | null; ended: boolean; wantNow: boolean }

export function createLiveCard(deps: LiveCardDeps) {
  const now = deps.now ?? Date.now;
  const setTimer = deps.setTimer ?? ((fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return { cancel: () => clearTimeout(t) }; });
  const runs = new Map<string, RunCard>();
  const stateOf = (runId: string, chatId: string): RunCard => {
    let r = runs.get(runId);
    if (!r) { r = { chatId, step: "", action: "", callOpen: false, openUntil: 0, openUrl: "", openTimer: null, sequence: 0, lastAt: -Infinity, lastKey: null, busy: false, activeUntil: 0, timer: null, ended: false, wantNow: false }; runs.set(runId, r); while (runs.size > 64) { const first = runs.keys().next().value as string; clearRun(first); } }
    return r;
  };
  function clearRun(runId: string): void { const r = runs.get(runId); r?.timer?.cancel(); r?.openTimer?.cancel(); runs.delete(runId); setLiveFrameOfRun(runId, null); }

  async function capturePicture(chatId: string, runId: string): Promise<{ cap: LiveCardCapture; image: string | null; tooLarge: boolean } | null> {
    let last: LiveCardCapture | null = null;
    for (const step of LIVE_CARD_PICTURE_STEPS) {
      const cap = await deps.capture(chatId, step, runId);
      if (isSensitiveBrowserPage(cap)) return { cap, image: null, tooLarge: false };
      if (!cap.available || !cap.dataUrl) return last ? { cap: last, image: null, tooLarge: true } : null;
      last = cap;
      if (dataUrlBytes(cap.dataUrl) <= LIVE_CARD_MAX_IMAGE_BYTES) return { cap, image: cap.dataUrl, tooLarge: false };
    }
    return last ? { cap: last, image: null, tooLarge: true } : null;
  }

  /** A frame with no picture (a human check, an open navigation): same dedupe and numbering as any frame. */
  function emitStatic(runId: string, r: RunCard, reason: "human_check" | "loading", url: string): void {
    const locale = deps.locale?.() === "ko" ? "ko" : "en";
    const title = reason === "human_check" ? HUMAN_CHECK_STEP[locale] : (r.step || r.action).slice(0, STEP_MAX);
    const frame: LiveCardFrame = { runId, sequence: 0, title, pageTitle: "", url: originOf(url), image: null, reason, at: new Date(now()).toISOString() };
    const key = createHash("sha256").update(JSON.stringify([frame.url, "", null, reason])).digest("hex");
    r.lastAt = now();
    if (key === r.lastKey) return;
    r.lastKey = key; r.sequence += 1; frame.sequence = r.sequence;
    setLiveFrameOfRun(runId, frame);
    deps.emit(frame, r.chatId);
  }
  function pollOpenCall(runId: string): void {
    const r = runs.get(runId);
    if (!r || r.ended || !r.callOpen || now() >= r.openUntil || !deps.following()) { if (r) r.openTimer = null; return; }
    if (deps.humanCheck?.(r.chatId) === true) emitStatic(runId, r, "human_check", r.openUrl);
    r.openTimer = setTimer(() => pollOpenCall(runId), LIVE_CARD_OPEN_POLL_MS);
  }

  async function tick(runId: string): Promise<void> {
    const r = runs.get(runId);
    if (!r || r.ended || r.busy || !deps.following()) return;
    r.busy = true; r.timer = null; r.wantNow = false;
    try {
      // A human check is up: never capture it (its picture is the check); say so.
      if (deps.humanCheck?.(r.chatId) === true) { emitStatic(runId, r, "human_check", r.openUrl); return; }
      const probe = await capturePicture(r.chatId, runId);
      if (r.ended || r.callOpen || !deps.following()) return;
      if (deps.humanCheck?.(r.chatId) === true) { emitStatic(runId, r, "human_check", r.openUrl); return; }
      if (!probe) {
        if (r.lastKey !== null) emitStatic(runId, r, "loading", "");
        return;
      }
      const { cap, image, tooLarge } = probe;
      const sensitive = isSensitiveBrowserPage({ url: cap.url, title: cap.title, ladderBlocked: deps.ladderBlocked?.(r.chatId) === true });
      const frame: LiveCardFrame = sensitive
        ? { runId, sequence: 0, title: SENSITIVE_STEP[deps.locale?.() === "ko" ? "ko" : "en"], pageTitle: "", url: originOf(cap.url), image: null, reason: "sensitive_page", at: new Date(now()).toISOString() }
        : { runId, sequence: 0, title: (r.step || r.action).slice(0, STEP_MAX), pageTitle: String(cap.title ?? "").slice(0, TITLE_MAX), url: String(cap.url ?? "").slice(0, URL_MAX), image: image, ...(image === null && tooLarge ? { reason: "too_large" as const } : {}), at: new Date(now()).toISOString() };
      // no frame when the page did not change (same address, title and picture; the step alone does not make a frame)
      const key = createHash("sha256").update(JSON.stringify([frame.url, frame.pageTitle, frame.image, frame.reason ?? null])).digest("hex");
      r.lastAt = now();
      if (key === r.lastKey) return;
      r.lastKey = key;
      r.sequence += 1; frame.sequence = r.sequence;
      setLiveFrameOfRun(runId, frame);
      deps.emit(frame, r.chatId);
    } catch { /* a capture that fails is no frame */ }
    finally {
      r.busy = false;
      // Offline or unlinked pages must not schedule a zero-delay loop.
      r.lastAt = now();
      if (!r.ended && !r.callOpen) schedule(runId);
    }
  }

  function schedule(runId: string): void {
    const r = runs.get(runId);
    if (!r || r.ended || r.timer) return;
    const t = now();
    if (t >= r.activeUntil && !r.wantNow) return; // no browser activity lately: stop polling
    const wait = r.wantNow ? Math.max(0, r.lastAt + LIVE_CARD_MIN_INTERVAL_MS - t) : Math.max(0, r.lastAt + LIVE_CARD_MIN_INTERVAL_MS - t);
    r.timer = setTimer(() => { r.timer = null; void tick(runId); }, wait);
  }

  return {
    /** A browser tool call of this run finished. `navigated`: it was a navigation - a frame follows at once (still at most one capture in flight, and never closer than the interval to the last). */
    noteBrowserActivity(runId: string, chatId: string, navigated: boolean): void {
      if (!deps.following()) return;
      const r = stateOf(runId, chatId);
      if (r.ended) return;
      r.activeUntil = now() + LIVE_CARD_ACTIVE_WINDOW_MS;
      r.callOpen = false; r.openTimer?.cancel(); r.openTimer = null;
      if (navigated) {
        r.wantNow = true;
        // right after a navigation: the one frame the interval does not hold back (when the last one is older than a moment)
        if (!r.busy) { r.timer?.cancel(); r.timer = null; void tick(runId); }
        return;
      }
      schedule(runId);
    },
    /** The last browser action in plain words (browserActionTitle); shown when the run has no plan step. */
    setAction(runId: string, chatId: string, action: string): void { stateOf(runId, chatId).action = action.replace(/\s+/gu, " ").trim().slice(0, STEP_MAX); },
    /** A navigation STARTED (its call is still open: a slow page or a human check can hold it for minutes): a frame goes out now (the step and the address, no picture), and the open call is looked at every 2 s so a human check is shown while it waits. */
    noteBrowserCallStart(runId: string, chatId: string, info: { action: string; url?: string | null }): void {
      if (!deps.following()) return;
      const r = stateOf(runId, chatId);
      if (r.ended) return;
      r.action = info.action.replace(/\s+/gu, " ").trim().slice(0, STEP_MAX);
      r.timer?.cancel(); r.timer = null;
      r.callOpen = true; r.openUntil = now() + LIVE_CARD_CALL_OPEN_WINDOW_MS; r.openUrl = info.url ?? "";
      r.activeUntil = r.openUntil;
      emitStatic(runId, r, deps.humanCheck?.(chatId) === true ? "human_check" : "loading", r.openUrl);
      r.openTimer?.cancel();
      r.openTimer = setTimer(() => pollOpenCall(runId), LIVE_CARD_OPEN_POLL_MS);
    },
    setStep(runId: string, chatId: string, step: string): void { stateOf(runId, chatId).step = step.replace(/\s+/gu, " ").trim().slice(0, STEP_MAX); },
    /** The run ended (answer, error, stop): the card is dropped everywhere (the snapshot's liveFrame goes). */
    end(runId: string): void { const r = runs.get(runId); if (r) r.ended = true; clearRun(runId); },
    __runs: runs,
  };
}
export type LiveCard = ReturnType<typeof createLiveCard>;
