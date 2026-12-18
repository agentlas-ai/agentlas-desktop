/**
 * Cloud sign-in view on the cloud computer. Runs ONLY inside the managed host (host.ts creates it); a desktop install never loads it.
 *
 * The Agents Chat relay (agents-chat-relay.ts) can nudge the owner's assistant conversation only when the owner is signed in to that site in
 * this computer's browser profile. This module lets the owner do that sign-in from the phone: ONE tab of the relay's browser profile, opened
 * at a site of the relay's own table, shown to the phone as pictures, with the phone's taps and keys forwarded to it.
 *
 * Rules this file carries:
 *  - the phone names an app id of agents-chat-relay-apps.ts, never an address. No request field is ever used as a navigation target;
 *  - the tab may load, as its top document, only the app's own host and the provider sign-in hosts the table lists for it
 *    (cloudSignInNavigationAllowed). The browser refuses any other top-level load before it starts (SignInViewPage.guardNavigation), and a
 *    tab found elsewhere anyway is sent back to the app's start page;
 *  - this computer types nothing of its own and passes no check: every tap and key is the person's. A CAPTCHA or a second step is just
 *    another page the person sees and answers;
 *  - pictures and input are never written, logged or handed to a model. The newest picture is one string in memory, replaced by the next
 *    and dropped when the view ends. Typed text is forwarded one character at a time as key events and is not kept. The only log lines are
 *    "start <app>", "end <app> <reason>" and, when the browser could not be opened or set up or was lost, "browser_failure <app> at=<open|page|read|socket|input> <closed words>",
 *    and "browser_slow <app> at=<read|input> <closed words>" once when the open tab stops answering in time
 *    (relayBrowserFailureWords: the launcher's stage and code, never an address or page text);
 *  - a tab that is slow is not a tab that is gone: only the tab's closed socket ends the view as "browser_closed". A page read or an input
 *    that is not answered in time is skipped (the person sees the newest picture and may close the view);
 *  - the view ends itself: no input for `idleMs`, older than `maxMs`, nobody asked for a picture for `abandonMs`, or the site shows the
 *    signed-in page the relay checks for. On signed in the server is told (`onSignedIn`), which clears the relay's "sign_in_needed" block.
 *
 * No store, no event bus, no prompt module: imports are the wire contract, the relay's table and classifier, node:crypto and ./auth.
 */
import { randomBytes } from "node:crypto";
import { managedOneAuthentication, managedOneHeaders } from "./auth";
import { AGENTS_CHAT_RELAY_APPS, type AgentsChatRelayApp } from "./agents-chat-relay-apps";
import { classifyRelayPage, MANAGED_RELAY_REQUEST_TIMEOUT_MS, MANAGED_RELAY_WEB_PATH, relayBrowserFailureWords, type RelayInspection } from "./agents-chat-relay";
import { CLOUD_SIGN_IN_LIMITS, type CloudSignInEndReason, type CloudSignInEvent, type CloudSignInKey, type CloudSignInPort, type CloudSignInReply, type MobileCloudSignInMethod } from "../../shared/cloud-sign-in";

/** One browser tab as this view needs it. Fakes implement this in tests; the real one is cloud-sign-in-browser.ts (CDP). */
export interface SignInViewPage {
  setViewport(width: number, height: number): Promise<void>;
  /** From now on a top-level load `allow` refuses is not started. */
  guardNavigation(allow: (url: string) => boolean): Promise<void>;
  /** Pictures of the page as it changes (JPEG, base64). */
  startScreencast(onFrame: (jpegBase64: string) => void): Promise<void>;
  navigate(url: string): Promise<void>;
  /** Counts of visible elements per selector list, the address and the title. No page text. */
  inspect(groups: Readonly<Record<string, readonly string[]>>): Promise<RelayInspection>;
  tap(x: number, y: number): Promise<void>;
  scroll(x: number, y: number, dx: number, dy: number): Promise<void>;
  /** One character, as a key event. */
  char(character: string): Promise<void>;
  key(key: CloudSignInKey): Promise<void>;
  back(allow: (url: string) => boolean): Promise<void>;
  onClosed(listener: () => void): void;
  close(): Promise<void>;
}
export interface SignInViewBrowser { /** A new empty tab of the agent browser's profile. */ open(): Promise<SignInViewPage> }

export interface CloudSignInTiming { idleMs: number; maxMs: number; abandonMs: number; watchMs: number; holdMs: number; frameGapMs: number; keepEndedMs: number }
export const CLOUD_SIGN_IN_TIMING: CloudSignInTiming = Object.freeze({
  /** No tap or key for this long ends the view. */
  idleMs: 3 * 60_000,
  /** A view never lives longer than this. */
  maxMs: 15 * 60_000,
  /** The phone stopped asking for pictures (closed, lost): the tab is not left open. */
  abandonMs: 45_000,
  watchMs: 1_500,
  /** A picture request with nothing new waits at most this long (under the bridge's 5 s "slow" mark). */
  holdMs: 3_500,
  /** At most one picture per this long: the bridge allows 300 requests a minute per phone, and input needs its share. */
  frameGapMs: 700,
  keepEndedMs: 2 * 60_000,
});

export interface CloudSignInDeps {
  browser: SignInViewBrowser;
  now(): number;
  sleep(ms: number): Promise<void>;
  /** Told once when the site shows its signed-in page. Never throws into the view. */
  onSignedIn(app: string): Promise<void>;
  apps?: Readonly<Record<string, AgentsChatRelayApp>>;
  timing?: CloudSignInTiming;
  /** false = the watch is driven by the caller (tests call `tick`). */
  autoWatch?: boolean;
  log?(line: string): void;
}

/** The only top-level addresses the view's tab may load: https on the app's own host or on a sign-in host the table lists for it. */
export function cloudSignInNavigationAllowed(app: AgentsChatRelayApp, raw: string): boolean {
  if (raw === "about:blank") return true;
  let url: URL;
  try { url = new URL(raw); } catch { return false; }
  if (url.protocol !== "https:" || url.username || url.password) return false;
  return url.hostname === new URL(app.origin).hostname || app.signInHosts.includes(url.hostname);
}

/** The tab itself is gone (its socket closed), as the page class says it (cloud-sign-in-browser.ts `call`). A timeout or a refused call is not that. */
export function signInViewBrowserGone(error: unknown): boolean { return error instanceof Error && error.message === "cdp-socket-closed"; }

const GROUPS = (app: AgentsChatRelayApp) => ({ challenge: app.challenge, signedOut: app.signedOut, composer: app.composer });
/** Signed in = the relay's own "ready" (the app's origin with a composer) and none of the table's signed-out marks. */
export function cloudSignInSignedIn(app: AgentsChatRelayApp, seen: RelayInspection): boolean {
  return classifyRelayPage(app, seen) === "ready" && (seen.counts.signedOut ?? 0) === 0;
}

interface View {
  id: string; appId: string; app: AgentsChatRelayApp; device: string; page: SignInViewPage;
  width: number; height: number;
  seq: number; image: string | null; deliveredAt: number;
  inputSeq: number; inputAt: number; pollAt: number; startedAt: number;
  ended: CloudSignInEndReason | null; endedAt: number;
  signedInStreak: number;
  waiters: Set<() => void>;
  /** Which of "read" and "input" is failing right now (a line is logged when one starts to). */
  slow: Set<string>;
  queue: Promise<void>;
  watching: boolean;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(value)));

export function createCloudSignInViews(deps: CloudSignInDeps) {
  const apps = deps.apps ?? AGENTS_CHAT_RELAY_APPS, timing = deps.timing ?? CLOUD_SIGN_IN_TIMING;
  const log = (line: string) => { try { deps.log?.(line); } catch { /* logging never blocks */ } };
  const views = new Map<string, View>();
  let watch: ReturnType<typeof setInterval> | undefined, stopped = false;

  const live = () => [...views.values()].filter(view => !view.ended);
  const wake = (view: View) => { for (const waiter of [...view.waiters]) waiter(); view.waiters.clear(); };

  /** "browser_closed" has three causes (a refused or unanswered read of the page, the tab's socket gone, an input the tab did not take): the log says which, in closed words. */
  function lost(view: View, at: "read" | "socket" | "input", error?: unknown): void {
    if (!view.ended) log(`[cloud-sign-in] browser_failure ${view.appId} at=${at} ${error === undefined ? "error=closed" : relayBrowserFailureWords(error)}`);
  }
  /** A read or an input that failed while the tab is still there: logged once per stretch (until one works again), never per try. */
  function slow(view: View, at: "read" | "input", error: unknown): void {
    if (view.ended || view.slow.has(at)) return;
    view.slow.add(at);
    log(`[cloud-sign-in] browser_slow ${view.appId} at=${at} ${relayBrowserFailureWords(error)}`);
  }
  async function end(view: View, reason: CloudSignInEndReason): Promise<void> {
    if (view.ended) return;
    view.ended = reason; view.endedAt = deps.now();
    // The last picture goes with the view.
    view.image = null;
    wake(view);
    log(`[cloud-sign-in] end ${view.appId} ${reason}`);
    await view.page.close().catch(() => undefined);
    if (!live().length && watch) { clearInterval(watch); watch = undefined; }
  }

  async function watchView(view: View): Promise<void> {
    if (view.ended || view.watching) return;
    view.watching = true;
    try {
      const now = deps.now();
      if (now - view.startedAt >= timing.maxMs) return await end(view, "expired");
      if (now - view.inputAt >= timing.idleMs) return await end(view, "idle");
      if (now - view.pollAt >= timing.abandonMs) return await end(view, "abandoned");
      let seen: RelayInspection;
      try { seen = await view.page.inspect(GROUPS(view.app)); view.slow.delete("read"); }
      catch (error) {
        // Measured on the cloud computer : on a site's human-check page a read was not answered within its 10 s, and the view was ended
        // under the person as "browser_closed" while the tab was still open. A read that is slow or refused says nothing about sign-in yet.
        view.signedInStreak = 0;
        if (!signInViewBrowserGone(error)) { slow(view, "read", error); return; }
        lost(view, "read", error); return await end(view, "browser_closed");
      }
      if (view.ended) return;
      // Defence behind the browser's own refusal: a tab that is somewhere the table does not allow goes back to the app's start page.
      if (seen.url && !cloudSignInNavigationAllowed(view.app, seen.url)) {
        view.signedInStreak = 0;
        await view.page.navigate(view.app.newConversationUrl).catch(() => undefined);
        return;
      }
      // Seen twice in a row, so a page that flashes its composer while it redirects is not taken for signed in.
      view.signedInStreak = cloudSignInSignedIn(view.app, seen) ? view.signedInStreak + 1 : 0;
      if (view.signedInStreak >= 2) {
        await end(view, "signed_in");
        await deps.onSignedIn(view.appId).catch(() => undefined);
      }
    } finally { view.watching = false; }
  }
  /** One pass of the watch over every open view; ended views are forgotten after a while. */
  async function tick(): Promise<void> {
    const now = deps.now();
    for (const [id, view] of views) if (view.ended && now - view.endedAt >= timing.keepEndedMs) views.delete(id);
    await Promise.all(live().map(view => watchView(view).catch(() => undefined)));
  }

  async function start(device: string, appId: string, width: number, height: number): Promise<CloudSignInReply> {
    if (stopped) return { ok: false, code: "cloud_sign_in_unavailable" };
    const app = Object.hasOwn(apps, appId) ? apps[appId] : undefined;
    if (!app) return { ok: false, code: "unknown_app" };
    // One view on this computer: a new one replaces the one before.
    for (const view of live()) await end(view, "replaced");
    const L = CLOUD_SIGN_IN_LIMITS;
    const size = { width: clamp(width, L.minWidth, L.maxWidth), height: clamp(height, L.minHeight, L.maxHeight) };
    let page: SignInViewPage;
    try { page = await deps.browser.open(); } catch (error) { log(`[cloud-sign-in] browser_failure ${appId} at=open ${relayBrowserFailureWords(error)}`); return { ok: false, code: "browser_unavailable" }; }
    const now = deps.now();
    const view: View = {
      id: `csv_${randomBytes(18).toString("base64url")}`, appId, app, device, page, ...size,
      seq: 0, image: null, deliveredAt: 0, inputSeq: 0, inputAt: now, pollAt: now, startedAt: now,
      ended: null, endedAt: 0, signedInStreak: 0, waiters: new Set(), slow: new Set(), queue: Promise.resolve(), watching: false,
    };
    try {
      await page.setViewport(size.width, size.height);
      // The guard is in place before the first address is loaded, so the first load and every redirect after it pass through it.
      await page.guardNavigation(url => cloudSignInNavigationAllowed(app, url));
      await page.startScreencast(image => {
        if (view.ended || typeof image !== "string" || !image) return;
        view.image = image; view.seq += 1;
        wake(view);
      });
      page.onClosed(() => { lost(view, "socket"); void end(view, "browser_closed"); });
      await page.navigate(app.newConversationUrl);
    } catch (error) {
      log(`[cloud-sign-in] browser_failure ${appId} at=page ${relayBrowserFailureWords(error)}`);
      await page.close().catch(() => undefined);
      return { ok: false, code: "browser_unavailable" };
    }
    views.set(view.id, view);
    log(`[cloud-sign-in] start ${appId}`);
    if (deps.autoWatch !== false && !watch) { watch = setInterval(() => { void tick().catch(() => undefined); }, timing.watchMs); watch.unref?.(); }
    return { ok: true, viewId: view.id, width: view.width, height: view.height };
  }

  const owned = (device: string, viewId: string): View | null => { const view = views.get(viewId); return view && view.device === device ? view : null; };

  async function frame(device: string, viewId: string, after: number): Promise<CloudSignInReply> {
    const view = owned(device, viewId);
    if (!view) return { ok: false, code: "view_not_found" };
    view.pollAt = deps.now();
    if (!view.ended) {
      // Pace: the next picture is not handed out sooner than the gap after the last one.
      const early = view.deliveredAt + timing.frameGapMs - deps.now();
      if (early > 0) await deps.sleep(early);
      if (!view.ended && view.seq <= after) {
        await Promise.race([new Promise<void>(resolve => { view.waiters.add(resolve); }), deps.sleep(timing.holdMs)]);
      }
    }
    view.pollAt = deps.now();
    if (view.ended) return { ok: true, state: "ended", reason: view.ended, seq: view.seq, width: view.width, height: view.height };
    const fresh = view.seq > after && view.image !== null;
    if (fresh) view.deliveredAt = deps.now();
    return { ok: true, state: "live", seq: view.seq, ...(fresh ? { image: view.image! } : {}), width: view.width, height: view.height };
  }

  async function apply(view: View, event: CloudSignInEvent): Promise<void> {
    const allow = (url: string) => cloudSignInNavigationAllowed(view.app, url);
    switch (event.kind) {
      case "tap": return view.page.tap(clamp(event.x, 0, view.width - 1), clamp(event.y, 0, view.height - 1));
      case "scroll": return view.page.scroll(clamp(event.x, 0, view.width - 1), clamp(event.y, 0, view.height - 1), event.dx, event.dy);
      // One key event per character; the text itself is not kept anywhere after this loop.
      case "text": for (const character of event.text) await view.page.char(character); return;
      case "key": for (let index = 0; index < (event.count ?? 1); index += 1) await view.page.key(event.key); return;
      case "back": return view.page.back(allow);
    }
  }
  async function input(device: string, viewId: string, seq: number, events: readonly CloudSignInEvent[]): Promise<CloudSignInReply> {
    const view = owned(device, viewId);
    if (!view) return { ok: false, code: "view_not_found" };
    if (view.ended) return { ok: true, state: "ended" };
    // A resent request (a lost answer) is not applied twice.
    if (seq <= view.inputSeq) return { ok: true, state: "live" };
    view.inputSeq = seq; view.inputAt = deps.now(); view.signedInStreak = 0;
    const run = view.queue.then(async () => { for (const event of events) { if (view.ended) return; await apply(view, event); } });
    view.queue = run.catch(() => undefined);
    try { await run; view.slow.delete("input"); }
    catch (error) {
      // A tap or key the tab did not take in time is dropped, like a touch on a page that is busy; only a tab that is gone ends the view.
      if (!signInViewBrowserGone(error)) slow(view, "input", error);
      else { lost(view, "input", error); await end(view, "browser_closed"); }
    }
    return { ok: true, state: view.ended ? "ended" : "live" };
  }

  async function stop(device: string, viewId: string): Promise<CloudSignInReply> {
    const view = owned(device, viewId);
    if (view) await end(view, "closed");
    return { ok: true };
  }

  /** The bridge's door (shared/cloud-sign-in.ts CloudSignInPort). Params were validated by the wire parser; they are read again here by shape. */
  const port: CloudSignInPort = {
    async request(method: MobileCloudSignInMethod, params: Record<string, unknown>, deviceId: string): Promise<CloudSignInReply> {
      try {
        if (method === "cloudSignIn.start") return await start(deviceId, String(params.app), Number(params.width), Number(params.height));
        if (method === "cloudSignIn.frame") return await frame(deviceId, String(params.viewId), Number(params.after));
        if (method === "cloudSignIn.input") return await input(deviceId, String(params.viewId), Number(params.seq), params.events as CloudSignInEvent[]);
        return await stop(deviceId, String(params.viewId));
      } catch { return { ok: false, code: "browser_unavailable" }; }
    },
  };

  return {
    port, tick,
    /** Open views: live work of this computer (it must not pause under a person who is signing in). */
    active: () => live().length,
    async stopAll(reason: CloudSignInEndReason = "host_stopping"): Promise<void> { stopped = true; await Promise.all(live().map(view => end(view, reason))); },
  };
}
export type CloudSignInViews = ReturnType<typeof createCloudSignInViews>;

/**
 * Tells the server the owner is signed in to `app` on this computer, so the relay's "sign_in_needed" block for it is cleared (web:
 * src/lib/agents-chat/cloud-relay.ts op `signed_in`). The proof is this host's managed `control` bearer, sent only to the bootstrap's own web origin.
 */
export function createManagedSignedInReporter(options: { fetch?: typeof globalThis.fetch; sleep?(ms: number): Promise<void>; attempts?: number } = {}) {
  const doFetch = options.fetch ?? ((...args: Parameters<typeof globalThis.fetch>) => globalThis.fetch(...args));
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms).unref?.(); }));
  return async (app: string): Promise<void> => {
    for (let attempt = 0; attempt < (options.attempts ?? 3); attempt += 1) {
      const auth = managedOneAuthentication(), headers = managedOneHeaders("control");
      if (!auth || !headers) return;
      try {
        const response = await doFetch(`${auth.webBaseUrl}${MANAGED_RELAY_WEB_PATH}`, {
          method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ op: "signed_in", app, hostId: auth.hostId, generation: auth.generation }),
          redirect: "error", signal: AbortSignal.timeout(MANAGED_RELAY_REQUEST_TIMEOUT_MS),
        });
        // A refusal (an older server, a lost entitlement) is not repeated; only a failure that may pass is.
        if (response.status < 500) return;
      } catch { /* tried again */ }
      await sleep(2_000);
    }
  };
}
