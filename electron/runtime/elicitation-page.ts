import type { AskUserOutcome, AskUserRequest } from "../confirm/ask-user";
import { developmentEffectsSuppressed } from "../development-effect-policy";
import { registerNativeApprovalChildSignal } from "./native-approval-provenance";
import { openRendererLink } from "../renderer-link-open";

/**
 * A tool server asks the person to do something on a web page (MCP elicitation, mode "url"): sign in, agree, pay. It was cancelled without a word
 * (defect 110). Now a card shows the whole address, and the page opens in the computer's own browser only after the person chose that.
 *
 * Such a question comes in two kinds that look the same here. A server that asks in the middle of its work waits for the page by itself. One that
 * refused the call until the person signed in (error -32042) does not: the CLI calls it again the moment we accept, three times at most, long
 * before anybody can have signed in. So the first "accept" is given when the page opens, and a question about the same page that comes back is
 * held: the next one is given when the server reports the page finished, or when the person says so.
 */
export type PageAnswer = { action: "accept" | "decline" | "cancel"; reason: "answered" | "declined" | "timeout" | "no-surface" | "cancelled" | "invalid-request" };
type Ask = (request: AskUserRequest, opts: { signal?: AbortSignal }) => Promise<AskUserOutcome>;

const WORDS = {
  en: { open: "Open the page", opens: (host: string) => `${host} · opens in the browser of your computer`, decline: "Decline",
    waiting: "Continue here when you are done on the page that was opened.", done: "I am done", again: "Open the page again", stop: "Stop waiting",
    failed: "The page could not be opened. Open the address yourself, then continue here." },
  ko: { open: "페이지 열기", opens: (host: string) => `${host} · 컴퓨터의 브라우저에서 열려요`, decline: "거절",
    waiting: "열린 페이지에서 마치면 여기서 이어 가세요.", done: "마쳤어요", again: "페이지 다시 열기", stop: "그만두기",
    failed: "페이지를 열지 못했어요. 주소를 직접 연 뒤 여기서 이어 가세요." },
} as const;

/** The address as the browser will read it (a look-alike host shows as xn--), or null when it may not be opened. */
export function elicitationPage(value: unknown): URL | null {
  if (typeof value !== "string" || value.length > 4_096) return null;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && url.hostname && !url.username && !url.password ? url : null;
  } catch { return null; }
}

const loopback = (host: string): boolean => /^(?:localhost|.+\.localhost|127(?:\.\d+){3}|0\.0\.0\.0|\[::1\])$/i.test(host);
/** False when the page, or the address it sends the browser back to, is this computer itself: on a phone that leads nowhere. */
export function pageOpensAnywhere(link: string): boolean {
  const url = elicitationPage(link);
  return url !== null && !loopback(url.hostname) && ![...url.searchParams.values()].some((value) => { const back = elicitationPage(value); return back !== null && loopback(back.hostname); });
}

/** False when nothing was opened: a host without a browser, or a run that may not touch the person's desktop. */
export async function openElicitationPage(url: string): Promise<boolean> {
  try {
    if (developmentEffectsSuppressed()) return false;
    const { shell } = await import("electron");
    let opened: Promise<void> | undefined;
    if (!openRendererLink(url, (target) => { opened = shell.openExternal(target); })) return false;
    await opened;
    return true;
  } catch { return false; }
}

interface Opened { ids: Set<string>; finished: boolean; waiting: AbortController | null; link: string }

/** The pages one turn was asked to open. */
export class ElicitationPages {
  private readonly opened = new Map<string, Opened>();
  constructor(private readonly open: (url: string) => Promise<boolean> = openElicitationPage) {}

  /** The server says the page with this id is finished: a card that waits for it goes, and the tool goes on. */
  finished(serverName: string, id: string): void {
    for (const [key, page] of this.opened) {
      if (!key.startsWith(`${serverName}\0`) || !page.ids.has(id)) continue;
      page.finished = true;
      page.waiting?.abort();
    }
  }

  async answer(input: { serverName: string; message: string; url: URL; id: string | null; chatId: string; locale: "ko" | "en"; signal?: AbortSignal }, ask: Ask): Promise<PageAnswer> {
    const { serverName, message, url, signal } = input, words = WORDS[input.locale];
    // The rest of the address (a one-time code) may be new at every call.
    const key = `${serverName}\0${url.origin}${url.pathname}`, link = url.toString();
    const card = (text: string, options: AskUserRequest["options"], extra: Partial<AskUserRequest> = {}): AskUserRequest =>
      ({ question: text, options, allowFreeText: false, askedBy: serverName, chatId: input.chatId, link, ...extra });
    let page = this.opened.get(key), failed = false;
    if (!page) {
      const outcome = await ask(card(message, [{ label: words.open, description: words.opens(url.host) }, { label: words.decline }], { opens: { url: link, option: words.open } }), { signal });
      if (outcome.status !== "answered") return { action: outcome.status === "declined" ? "decline" : "cancel", reason: outcome.status };
      if (outcome.answer !== words.open) return { action: "decline", reason: "declined" };
      if (signal?.aborted) return { action: "cancel", reason: "cancelled" };
      page = { ids: new Set(input.id ? [input.id] : []), finished: false, waiting: null, link };
      this.opened.set(key, page);
      if (outcome.opened || await this.open(link)) return { action: "accept", reason: "answered" };
      failed = true;
    }
    if (input.id) page.ids.add(input.id);
    for (;;) {
      if (page.finished) break;
      const waiting = page.waiting = new AbortController(), stop = () => waiting.abort();
      registerNativeApprovalChildSignal(signal, waiting.signal);
      if (signal?.aborted) stop(); else signal?.addEventListener("abort", stop, { once: true });
      let outcome: AskUserOutcome;
      try {
        outcome = await ask(card(`${message}\n\n${failed ? words.failed : words.waiting}`, [{ label: words.done }, { label: words.again, description: url.host }, { label: words.stop }],
          // The address was read before it was opened; it is needed again by somebody who has to open it themselves, and when it is another one.
          { opens: { url: link, option: words.again }, ...(failed ? {} : { quiet: true, ...(page.link === link ? { link: undefined } : {}) }) }), { signal: waiting.signal });
      } finally { signal?.removeEventListener("abort", stop); page.waiting = null; }
      if (signal?.aborted) return { action: "cancel", reason: "cancelled" };
      if (page.finished) break;
      if (outcome.status === "answered" && outcome.answer === words.again) { page.link = link; failed = !(outcome.opened || await this.open(link)); continue; }
      if (outcome.status === "answered" && outcome.answer === words.done) return { action: "accept", reason: "answered" };
      this.opened.delete(key);
      return outcome.status === "answered" || outcome.status === "declined" ? { action: "decline", reason: "declined" } : { action: "cancel", reason: outcome.status };
    }
    // Finished. If the server asks for this page again after all, it is a new question.
    this.opened.delete(key);
    return { action: "accept", reason: "answered" };
  }
}
