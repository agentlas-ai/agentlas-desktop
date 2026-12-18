/**
 * The real browser tab behind the cloud sign-in view (cloud-sign-in.ts SignInViewPage): one tab of the agent browser (the relay's profile at
 * <userDataDir>/browser/chrome-cdp-profile), driven over its loopback CDP port. Loaded by the managed host only.
 *
 * What it does: sizes the page, refuses top-level loads the view does not allow BEFORE they start (Fetch interception of documents of the
 * main frame; frames inside a page, such as a site's own human check, are let through), streams pictures (Page.startScreencast), and
 * forwards mouse and key events. It returns no page text; the address, the title and element counts only (the relay's own page script).
 * NOT VERIFIED against a running browser or against chatgpt.com / claude.ai: the view is tested with a fake of the interface,
 * and this class with a fake CDP socket (scripts/cloud-sign-in-test.ts). open() shares its first steps (lease, browser start, new tab) with
 * the relay driver, which was run for real inside the managed image; a failure there throws the same closed-word cause (browser-open-diagnostic.ts).
 */
import http from "node:http";
import { acquireBrowserCdpLease, browserCdpPort, ensureBrowserCdpHost, releaseBrowserCdpLease, type BrowserCdpLease } from "../mcp-tools/browser-cdp-launcher";
import { __relayPageScripts, RELAY_TRANSIENT_READ_LIMIT } from "./agents-chat-relay-browser";
import { managedBrowserOpenError } from "./browser-open-diagnostic";
import type { RelayInspection } from "./agents-chat-relay";
import type { SignInViewBrowser, SignInViewPage } from "./cloud-sign-in";
import type { CloudSignInKey } from "../../shared/cloud-sign-in";

const CALL_TIMEOUT_MS = 10_000;
const NAVIGATE_TIMEOUT_MS = 30_000;
/** Pictures are twice the page's CSS size, so text stays readable on a phone screen. */
export const CLOUD_SIGN_IN_PICTURE_SCALE = 2;
/** The browser is asked for its next picture no sooner than this after the one before (see Page.screencastFrame below). */
export const CLOUD_SIGN_IN_FRAME_ACK_GAP_MS = 350;
const KEYS: Readonly<Record<CloudSignInKey, { code: string; windowsVirtualKeyCode: number; text?: string }>> = Object.freeze({
  Enter: { code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
  Backspace: { code: "Backspace", windowsVirtualKeyCode: 8 },
  Tab: { code: "Tab", windowsVirtualKeyCode: 9 },
  Escape: { code: "Escape", windowsVirtualKeyCode: 27 },
});

/** The part of a WebSocket this class uses (the test supplies a fake). */
export interface CdpSocketLike {
  readyState: number;
  send(data: string): void;
  close(): void;
  addEventListener(type: "message" | "close" | "error" | "open", listener: (event: { data?: unknown }) => void, options?: { once?: boolean }): void;
}
const OPEN = 1;

export class CdpSignInViewPage implements SignInViewPage {
  private sequence = 0;
  private closed = false;
  private refusedReads = 0;
  private ackDueAt = 0;
  private mainFrame: string | null = null;
  private allow: ((url: string) => boolean) | null = null;
  private onFrame: ((image: string) => void) | null = null;
  private readonly closedListeners: Array<() => void> = [];
  private readonly pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>();
  constructor(private readonly socket: CdpSocketLike, private readonly release: () => Promise<void>) {
    socket.addEventListener("message", event => {
      let message: { id?: number; result?: unknown; error?: unknown; method?: string; params?: Record<string, unknown> };
      try { message = JSON.parse(String(event.data)); } catch { return; }
      if (typeof message.method === "string") { this.event(message.method, message.params ?? {}); return; }
      const waiter = typeof message.id === "number" ? this.pending.get(message.id) : undefined;
      if (!waiter) return;
      this.pending.delete(message.id!); clearTimeout(waiter.timer);
      if (message.error) waiter.reject(new Error("cdp-error")); else waiter.resolve(message.result);
    });
    const fail = () => {
      for (const waiter of this.pending.values()) { clearTimeout(waiter.timer); waiter.reject(new Error("cdp-socket-closed")); }
      this.pending.clear();
      if (!this.closed) for (const listener of this.closedListeners) { try { listener(); } catch { /* a listener never breaks the socket */ } }
    };
    socket.addEventListener("close", fail); socket.addEventListener("error", fail);
  }
  private call(method: string, params: Record<string, unknown> = {}, timeoutMs = CALL_TIMEOUT_MS): Promise<unknown> {
    if (this.closed || this.socket.readyState !== OPEN) return Promise.reject(new Error("cdp-socket-closed"));
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error("cdp-timeout")); }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
  private event(method: string, params: Record<string, unknown>): void {
    if (method === "Page.screencastFrame") {
      // The picture goes to the view's one in-memory slot and nowhere else. The browser sends its next picture only after this one is
      // acknowledged, so the acknowledgement is what paces it: sent at once, an animated page (a spinner) made the browser encode a full
      // picture for every frame it drew (measured 50 a second), on a computer that also has to run the page. The view hands out at most one
      // picture per 700 ms (cloud-sign-in.ts frameGapMs), so nothing the phone sees is lost.
      if (typeof params.data === "string") this.onFrame?.(params.data);
      // The browser keeps more than one picture unacknowledged, so each acknowledgement takes the next free slot, one gap after the one before.
      const now = Date.now(), due = Math.max(now, this.ackDueAt + CLOUD_SIGN_IN_FRAME_ACK_GAP_MS), wait = due - now;
      this.ackDueAt = due;
      const ack = () => { void this.call("Page.screencastFrameAck", { sessionId: params.sessionId }).catch(() => undefined); };
      if (wait === 0) ack(); else { const timer = setTimeout(ack, wait); timer.unref?.(); }
      return;
    }
    if (method === "Fetch.requestPaused") {
      const requestId = params.requestId, url = (params.request as { url?: unknown } | undefined)?.url;
      // Only the page's own top document is judged. Anything else that was paused is let go at once.
      const top = params.resourceType === "Document" && (this.mainFrame === null || params.frameId === this.mainFrame);
      const refused = top && (typeof url !== "string" || !this.allow || !this.allow(url));
      void this.call(refused ? "Fetch.failRequest" : "Fetch.continueRequest", refused ? { requestId, errorReason: "BlockedByClient" } : { requestId }).catch(() => undefined);
    }
  }
  async setViewport(width: number, height: number): Promise<void> {
    await this.call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: CLOUD_SIGN_IN_PICTURE_SCALE, mobile: false });
    this.size = { width, height };
  }
  private size = { width: 390, height: 720 };
  async guardNavigation(allow: (url: string) => boolean): Promise<void> {
    this.allow = allow;
    await this.call("Page.enable");
    const tree = await this.call("Page.getFrameTree") as { frameTree?: { frame?: { id?: unknown } } };
    this.mainFrame = typeof tree.frameTree?.frame?.id === "string" ? tree.frameTree.frame.id : null;
    await this.call("Fetch.enable", { patterns: [{ urlPattern: "*", resourceType: "Document", requestStage: "Request" }] });
  }
  async startScreencast(onFrame: (jpegBase64: string) => void): Promise<void> {
    this.onFrame = onFrame;
    await this.call("Page.startScreencast", { format: "jpeg", quality: 60, maxWidth: this.size.width * CLOUD_SIGN_IN_PICTURE_SCALE, maxHeight: this.size.height * CLOUD_SIGN_IN_PICTURE_SCALE, everyNthFrame: 1 });
  }
  async navigate(url: string): Promise<void> {
    if (!this.allow || !this.allow(url)) throw new Error("cloud_sign_in_navigation_refused");
    await this.call("Page.navigate", { url }, NAVIGATE_TIMEOUT_MS);
  }
  async inspect(groups: Readonly<Record<string, readonly string[]>>): Promise<RelayInspection> {
    let answer: { result?: { value?: RelayInspection }; exceptionDetails?: unknown };
    try { answer = await this.call("Runtime.evaluate", { expression: `${__relayPageScripts.inspect}(${JSON.stringify({ groups })})`, returnByValue: true, awaitPromise: false }) as typeof answer; this.refusedReads = 0; }
    catch (error) {
      // A read that lands while the tab swaps documents (every step of a sign-in is one) is refused once: still loading, not a closed browser.
      if (!(error instanceof Error) || error.message !== "cdp-error" || ++this.refusedReads > RELAY_TRANSIENT_READ_LIMIT) throw error;
      return { url: "", title: "", counts: {}, textMatches: 0 };
    }
    const seen = answer.exceptionDetails ? undefined : answer.result?.value;
    if (!seen || typeof seen.url !== "string" || !seen.counts) return { url: "", title: "", counts: {}, textMatches: 0 };
    return { url: seen.url, title: typeof seen.title === "string" ? seen.title : "", counts: seen.counts, textMatches: 0 };
  }
  async tap(x: number, y: number): Promise<void> {
    await this.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    for (const type of ["mousePressed", "mouseReleased"]) await this.call("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  }
  async scroll(x: number, y: number, dx: number, dy: number): Promise<void> {
    await this.call("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: dx, deltaY: dy });
  }
  async char(character: string): Promise<void> { await this.call("Input.dispatchKeyEvent", { type: "char", text: character }); }
  async key(key: CloudSignInKey): Promise<void> {
    const { text, ...rest } = KEYS[key], base = { key, ...rest, nativeVirtualKeyCode: rest.windowsVirtualKeyCode };
    await this.call("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", ...base, ...(text ? { text } : {}) });
    await this.call("Input.dispatchKeyEvent", { type: "keyUp", ...base });
  }
  async back(allow: (url: string) => boolean): Promise<void> {
    const history = await this.call("Page.getNavigationHistory") as { currentIndex?: number; entries?: Array<{ id?: number; url?: string }> };
    const entry = typeof history.currentIndex === "number" && history.currentIndex > 0 ? history.entries?.[history.currentIndex - 1] : undefined;
    // The first entry is the empty tab the view started from: there is nothing behind the app's start page.
    if (!entry || typeof entry.id !== "number" || typeof entry.url !== "string" || entry.url === "about:blank" || !allow(entry.url)) return;
    await this.call("Page.navigateToHistoryEntry", { entryId: entry.id });
  }
  onClosed(listener: () => void): void { this.closedListeners.push(listener); }
  async close(): Promise<void> {
    if (this.closed) return;
    await this.call("Page.stopScreencast").catch(() => undefined);
    this.closed = true; this.onFrame = null;
    try { this.socket.close(); } catch { /* already closed */ }
    await this.release();
  }
}

function cdpHttp(port: number, method: "GET" | "PUT", pathname: string): Promise<unknown | null> {
  return new Promise(resolve => {
    const request = http.request({ host: "127.0.0.1", port, method, path: pathname, timeout: 5_000 }, response => {
      if (response.statusCode !== 200) { response.resume(); resolve(null); return; }
      let body = ""; response.setEncoding("utf8");
      response.on("data", (chunk: string) => { if (body.length < 1024 * 1024) body += chunk; });
      response.on("end", () => { try { resolve(JSON.parse(body)); } catch { resolve(body ? {} : null); } });
    });
    request.once("error", () => resolve(null));
    request.once("timeout", () => { request.destroy(); resolve(null); });
    request.end();
  });
}

/** One empty tab of the agent browser per view. The lease keeps the idle reaper away while the tab is open; closing the tab gives it back. */
export function createCdpSignInViewBrowser(): SignInViewBrowser {
  return {
    async open(): Promise<SignInViewPage> {
      const startedAt = Date.now();
      let lease: BrowserCdpLease;
      try { lease = await acquireBrowserCdpLease("cloud-sign-in"); } catch (error) { throw await managedBrowserOpenError(error, startedAt); }
      try {
        await ensureBrowserCdpHost();
        const port = browserCdpPort();
        const target = await cdpHttp(port, "PUT", `/json/new?${encodeURIComponent("about:blank")}`) as { id?: unknown; type?: unknown; webSocketDebuggerUrl?: unknown } | null;
        if (!target || target.type !== "page" || typeof target.id !== "string" || typeof target.webSocketDebuggerUrl !== "string") throw new Error("cloud_sign_in_tab_unavailable");
        const address = new URL(target.webSocketDebuggerUrl), targetId = target.id;
        // Only this install's own loopback CDP port is ever spoken to.
        if (address.protocol !== "ws:" || !["127.0.0.1", "localhost", "[::1]"].includes(address.hostname) || Number(address.port) !== port) throw new Error("cloud_sign_in_tab_unavailable");
        const socket = new WebSocket(target.webSocketDebuggerUrl);
        const closeTab = async () => { await cdpHttp(port, "GET", `/json/close/${encodeURIComponent(targetId)}`); releaseBrowserCdpLease(lease); };
        try {
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error("cdp-timeout")), CALL_TIMEOUT_MS);
            socket.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
            socket.addEventListener("error", () => { clearTimeout(timer); reject(new Error("cdp-socket-error")); }, { once: true });
          });
        } catch (error) {
          try { socket.close(); } catch { /* never opened */ }
          await cdpHttp(port, "GET", `/json/close/${encodeURIComponent(targetId)}`);
          throw error;
        }
        return new CdpSignInViewPage(socket as unknown as CdpSocketLike, closeTab);
      } catch (error) { releaseBrowserCdpLease(lease); throw await managedBrowserOpenError(error, startedAt); }
    },
  };
}
