/**
 * The real browser behind the Agents Chat relay (agents-chat-relay.ts RelayBrowser): one tab of the agent browser (the dedicated profile
 * at <userDataDir>/browser/chrome-cdp-profile), driven over its loopback CDP port. Loaded by the managed host only.
 *
 * What it does to a page: reads the address, the title and COUNTS of visible elements for selector lists it is given; focuses an element
 * and inserts a text; clicks an element; presses Enter. It returns no page text and takes no instruction from a page.
 * Run for real inside the managed image (arm64 build in Docker): open(), inspect and close work against
 * example.com and the chatgpt.com challenge page when the kernel lets the browser's sandbox start; where it does not, open() fails after
 * the launcher's 20 s with `stage=browser-call code=launcher-timeout ... userns=blocked` (browser-open-diagnostic.ts).
 * On a real cloud computer (x86_64 MicroVM, image 4.0): user namespaces are allowed (`userns=ok`) and the browser opens with its
 * sandbox on; the first start after the computer comes up was slower than the launcher's 20 s (three `launcher-timeout` lines, then the
 * chatgpt.com challenge page was read), so that image gives the launcher 120 s (Dockerfile.managed-one AGENTLAS_CDP_LAUNCH_WAIT_MS).
 * NOT VERIFIED against a signed-in chatgpt.com / claude.ai page; the two page scripts below
 * are also compiled and run against a small fake document (scripts/agents-chat-relay-runner-test.ts).
 */
import http from "node:http";
import { acquireBrowserCdpLease, browserCdpPort, ensureBrowserCdpHost, releaseBrowserCdpLease, type BrowserCdpLease } from "../mcp-tools/browser-cdp-launcher";
import type { RelayBrowser, RelayInspection, RelayPage } from "./agents-chat-relay";
import { managedBrowserOpenError } from "./browser-open-diagnostic";

const CALL_TIMEOUT_MS = 10_000;
const NAVIGATE_TIMEOUT_MS = 30_000;
/** A read that lands while the tab swaps documents is refused by the browser ("cdp-error"; measured: 1 in ~80,000 reads across 12 cross-site
 * loads). That is a page still loading, not a broken browser. A tab that keeps refusing (a crashed page) is broken: the third refusal in a row throws. */
export const RELAY_TRANSIENT_READ_LIMIT = 2;
const EMPTY_INSPECTION = (): RelayInspection => ({ url: "", title: "", counts: {}, textMatches: 0 });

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

/** Runs in the page. Counts only: nothing of the page's text leaves it. */
const INSPECT = `(input => {
  const visible = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
  const all = list => { const out = []; for (const sel of list) { try { for (const el of document.querySelectorAll(sel)) if (!out.includes(el) && (sel === "body" || visible(el))) out.push(el); } catch { } } return out; };
  const counts = {}; for (const key of Object.keys(input.groups)) counts[key] = all(input.groups[key]).length;
  let textMatches = 0; if (input.text) for (const el of all(input.text.within)) if ((el.textContent || "").includes(input.text.contains)) textMatches += 1;
  return { url: String(location.href).slice(0, 2048), title: String(document.title).slice(0, 200), counts, textMatches };
})`;
/** Runs in the page: the first visible, enabled match, scrolled into view; its centre (for a real click) or focus with the caret at the end (for typing). */
const LOCATE = `(input => {
  const visible = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
  for (const sel of input.selectors) {
    let found = []; try { found = [...document.querySelectorAll(sel)]; } catch { }
    for (const el of found) {
      if (!visible(el) || el.disabled || el.getAttribute("aria-disabled") === "true") continue;
      el.scrollIntoView({ block: "center", inline: "center" });
      if (input.focus) {
        el.focus();
        if (el.isContentEditable) { const range = document.createRange(); range.selectNodeContents(el); range.collapse(false); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); }
        else if (typeof el.value === "string" && typeof el.setSelectionRange === "function") { try { el.setSelectionRange(el.value.length, el.value.length); } catch { } }
        if (document.activeElement !== el && !el.contains(document.activeElement)) continue;
      }
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
  }
  return null;
})`;

/** For the test only: the page scripts as source. */
export const __relayPageScripts = Object.freeze({ inspect: INSPECT, locate: LOCATE });

/** Exported for the test only (a scripted socket stands in for the browser). */
export class CdpRelayPage implements RelayPage {
  private sequence = 0;
  private closed = false;
  private refusedReads = 0;
  private readonly pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>();
  constructor(private readonly socket: WebSocket, private readonly port: number, private readonly targetId: string, private readonly lease: BrowserCdpLease) {
    socket.addEventListener("message", event => {
      let message: { id?: number; result?: unknown; error?: unknown };
      try { message = JSON.parse(String(event.data)); } catch { return; }
      const waiter = typeof message.id === "number" ? this.pending.get(message.id) : undefined;
      if (!waiter) return;
      this.pending.delete(message.id!); clearTimeout(waiter.timer);
      if (message.error) waiter.reject(new Error("cdp-error")); else waiter.resolve(message.result);
    });
    const fail = () => { for (const waiter of this.pending.values()) { clearTimeout(waiter.timer); waiter.reject(new Error("cdp-socket-closed")); } this.pending.clear(); };
    socket.addEventListener("close", fail); socket.addEventListener("error", fail);
  }
  private call(method: string, params: Record<string, unknown> = {}, timeoutMs = CALL_TIMEOUT_MS): Promise<unknown> {
    if (this.closed || this.socket.readyState !== WebSocket.OPEN) return Promise.reject(new Error("cdp-socket-closed"));
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error("cdp-timeout")); }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
  private async evaluate<T>(source: string, input: unknown): Promise<T> {
    const answer = await this.call("Runtime.evaluate", { expression: `${source}(${JSON.stringify(input)})`, returnByValue: true, awaitPromise: false }) as { result?: { value?: T }; exceptionDetails?: unknown };
    if (answer.exceptionDetails) throw new Error("cdp-evaluate-failed");
    return answer.result?.value as T;
  }
  async navigate(url: string): Promise<void> { await this.call("Page.navigate", { url }, NAVIGATE_TIMEOUT_MS); }
  async inspect(groups: Readonly<Record<string, readonly string[]>>, text?: { within: readonly string[]; contains: string }): Promise<RelayInspection> {
    let seen: RelayInspection | undefined;
    try { seen = await this.evaluate<RelayInspection | undefined>(INSPECT, { groups, ...(text ? { text } : {}) }); this.refusedReads = 0; }
    catch (error) {
      if (!(error instanceof Error) || error.message !== "cdp-error" || ++this.refusedReads > RELAY_TRANSIENT_READ_LIMIT) throw error;
      return EMPTY_INSPECTION();
    }
    // A page between two documents answers nothing: read as an empty, still loading page.
    if (!seen || typeof seen.url !== "string" || !seen.counts) return EMPTY_INSPECTION();
    return { url: seen.url, title: typeof seen.title === "string" ? seen.title : "", counts: seen.counts, textMatches: Number(seen.textMatches) || 0 };
  }
  async insertText(selectors: readonly string[], text: string): Promise<boolean> {
    if (!await this.evaluate<{ x: number; y: number } | null>(LOCATE, { selectors, focus: true })) return false;
    await this.call("Input.insertText", { text });
    return true;
  }
  async click(selectors: readonly string[]): Promise<boolean> {
    const point = await this.evaluate<{ x: number; y: number } | null>(LOCATE, { selectors, focus: false });
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
    for (const type of ["mousePressed", "mouseReleased"]) await this.call("Input.dispatchMouseEvent", { type, x: point.x, y: point.y, button: "left", clickCount: 1 });
    return true;
  }
  async pressEnter(): Promise<void> {
    const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
    await this.call("Input.dispatchKeyEvent", { type: "keyDown", ...key, text: "\r" });
    await this.call("Input.dispatchKeyEvent", { type: "keyUp", ...key });
  }
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    try { this.socket.close(); } catch { /* already closed */ }
    await cdpHttp(this.port, "GET", `/json/close/${encodeURIComponent(this.targetId)}`);
    releaseBrowserCdpLease(this.lease);
  }
}

/** One tab per job on the agent browser. The lease keeps the idle reaper away while the tab is open; closing the tab gives it back. */
export function createCdpRelayBrowser(): RelayBrowser {
  return {
    async open(url: string): Promise<RelayPage> {
      const startedAt = Date.now();
      let lease: BrowserCdpLease;
      try { lease = await acquireBrowserCdpLease("agents-chat-relay"); } catch (error) { throw await managedBrowserOpenError(error, startedAt); }
      try {
        await ensureBrowserCdpHost();
        const port = browserCdpPort();
        const target = await cdpHttp(port, "PUT", `/json/new?${encodeURIComponent(url)}`) as { id?: unknown; type?: unknown; webSocketDebuggerUrl?: unknown } | null;
        if (!target || target.type !== "page" || typeof target.id !== "string" || typeof target.webSocketDebuggerUrl !== "string") throw new Error("agents_chat_relay_tab_unavailable");
        const address = new URL(target.webSocketDebuggerUrl);
        // Only this install's own loopback CDP port is ever spoken to.
        if (address.protocol !== "ws:" || !["127.0.0.1", "localhost", "[::1]"].includes(address.hostname) || Number(address.port) !== port) throw new Error("agents_chat_relay_tab_unavailable");
        const socket = new WebSocket(target.webSocketDebuggerUrl);
        try {
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error("cdp-timeout")), CALL_TIMEOUT_MS);
            socket.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
            socket.addEventListener("error", () => { clearTimeout(timer); reject(new Error("cdp-socket-error")); }, { once: true });
          });
        } catch (error) {
          // The tab was made but cannot be driven: it is closed, not left behind.
          try { socket.close(); } catch { /* never opened */ }
          await cdpHttp(port, "GET", `/json/close/${encodeURIComponent(target.id)}`);
          throw error;
        }
        return new CdpRelayPage(socket, port, target.id, lease);
      } catch (error) {
        releaseBrowserCdpLease(lease);
        // The cause as closed words for the runner's log (stage and code of the launcher, plus what this computer shows right now).
        throw await managedBrowserOpenError(error, startedAt);
      }
    },
  };
}
