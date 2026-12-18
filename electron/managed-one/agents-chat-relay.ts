/**
 * Agents Chat relay on the cloud computer. Runs ONLY inside the managed host (host.ts starts it); a desktop install never loads it.
 *
 * Some assistant apps reach an Agents Chat room only through an OAuth MCP connector, which works only inside a turn the app is already
 * running. The server queues a job per new room request and wakes this computer (web: src/lib/agents-chat/cloud-relay.ts). Here a job is
 * claimed and the agent browser is driven:
 *   notify:  open the owner's conversation of that app (made the first time, its address remembered), check it is signed in, type the one
 *            fixed message (agents-chat-relay-prompt.ts) and send it. Done = the message is visible in the conversation. Whether the app
 *            answered is the room's record, not this job's.
 *   connect: open the app's connector settings, see whether our MCP address is already there, otherwise walk the table's add steps up to
 *            the first thing only the person may do. When the tab arrives at OUR consent page and the job carries the single-use
 *            reference the server minted for this owner's friend, the reference is entered there and our own consent is confirmed.
 *
 * Rules this file carries:
 *  - nothing is typed anywhere but the app's own origin, and no credential is ever typed: signed out = `sign_in_needed`, nothing else is done.
 *    The one exception is our own consent page on the bootstrap's web origin, where only the job's reference is entered. The reference is
 *    held in memory for the job, never written to this computer's state and never logged;
 *  - a provider sign-in, a second step, a CAPTCHA or a provider consent screen stops the job with `needs_person`; none is solved or passed;
 *  - a job is sent at most once: the server is asked before the send (`sending`), the job id is written to this computer's state before the
 *    send, and a job whose send cannot be confirmed is `unconfirmed` and never sent again;
 *  - the page is untrusted: only counts of the table's selectors, the address and the title are read. No page text is acted on;
 *  - no branch per app: everything app-specific is a row of agents-chat-relay-apps.ts.
 *
 * No imports besides the table, the prompt module and ./auth: isolated loaders can still load this file (the browser driver is injected).
 */
import fs from "node:fs";
import path from "node:path";
import { managedOneAuthentication, managedOneHeaders } from "./auth";
import { AGENTS_CHAT_CONNECTOR, AGENTS_CHAT_RELAY_APPS, type AgentsChatRelayApp } from "./agents-chat-relay-apps";
import { agentsChatRelayCheckRoomMessage, agentsChatRelayMessageMarker } from "./agents-chat-relay-prompt";

export type RelayFailure = "sign_in_needed" | "needs_person" | "unconfirmed" | "site_unavailable" | "browser_unavailable" | "conversation_unavailable" | "composer_missing" | "unknown_app" | "connect_unverified";
export type RelayDetail = "provider_sign_in" | "provider_challenge" | "provider_consent" | "agentlas_sign_in" | "agentlas_invitation" | "connector_form_unknown" | "already_connected" | "connected";
export interface RelayJob { id: string; claimId: string; kind: "notify" | "connect"; app: string; attempt: number; /** connect only: the single-use reference for our own consent page. */ ticket?: string }
export type RelayOutcome = { outcome: "done"; detail?: RelayDetail } | { outcome: "failed"; code: RelayFailure; detail?: RelayDetail };

export interface RelayInspection { url: string; title: string; counts: Record<string, number>; textMatches: number }
/** One browser tab. Fakes implement this in tests; the real one is agents-chat-relay-browser.ts (CDP). */
export interface RelayPage {
  navigate(url: string): Promise<void>;
  /** Visible elements per named selector list, and how many elements of `text.within` contain `text.contains`. */
  inspect(groups: Readonly<Record<string, readonly string[]>>, text?: { within: readonly string[]; contains: string }): Promise<RelayInspection>;
  /** Focus the first visible match and insert the text. false = no match. */
  insertText(selectors: readonly string[], text: string): Promise<boolean>;
  /** Click the first visible, enabled match. false = none. */
  click(selectors: readonly string[]): Promise<boolean>;
  pressEnter(): Promise<void>;
  close(): Promise<void>;
}
export interface RelayBrowser { open(url: string): Promise<RelayPage> }
export interface RelayApi {
  claim(): Promise<RelayJob | null>;
  /** Asked before the send. false = do not send. */
  sending(job: RelayJob): Promise<boolean>;
  report(job: RelayJob, outcome: RelayOutcome): Promise<boolean>;
}

/** What this computer remembers. Part of the snapshot (snapshot.ts), so a rebuilt computer keeps the conversation and never resends a job. */
export interface RelayState {
  version: 1;
  /** app kind -> the address of the owner's relay conversation. */
  conversations: Record<string, string>;
  /** job id -> what happened to its send. `sending` = started, never confirmed. */
  jobs: Record<string, { phase: "sending" | "done" | "unconfirmed"; at: number }>;
}
export interface RelayStateStore { read(): RelayState; write(state: RelayState): void }
export const AGENTS_CHAT_RELAY_STATE_FILE = "agents-chat-relay.json";
const KEEP_JOBS = 500;

export function emptyRelayState(): RelayState { return { version: 1, conversations: {}, jobs: {} }; }
function validState(value: unknown): value is RelayState {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const state = value as RelayState;
  if (state.version !== 1 || !state.conversations || typeof state.conversations !== "object" || !state.jobs || typeof state.jobs !== "object") return false;
  return Object.values(state.conversations).every(url => typeof url === "string" && url.length <= 512)
    && Object.values(state.jobs).every(row => !!row && ["sending", "done", "unconfirmed"].includes(row.phase) && Number.isFinite(row.at));
}
/** A private file in the data folder, written whole through a temporary name. An unreadable file reads as "nothing remembered" only when it does not exist. */
export function createRelayStateFile(root: string): RelayStateStore {
  const file = path.join(root, AGENTS_CHAT_RELAY_STATE_FILE);
  return {
    read() {
      let text: string;
      try { text = fs.readFileSync(file, "utf8"); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyRelayState(); throw new Error("agents_chat_relay_state_unreadable"); }
      let parsed: unknown;
      try { parsed = JSON.parse(text); } catch { throw new Error("agents_chat_relay_state_unreadable"); }
      if (!validState(parsed)) throw new Error("agents_chat_relay_state_unreadable");
      return parsed;
    },
    write(state) {
      const ids = Object.keys(state.jobs);
      if (ids.length > KEEP_JOBS) {
        // The oldest settled rows go first; a `sending` row (an unconfirmed send) is kept as long as there is room for it.
        const drop = ids.sort((a, b) => state.jobs[a].at - state.jobs[b].at).slice(0, ids.length - KEEP_JOBS);
        for (const id of drop) delete state.jobs[id];
      }
      const temporary = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(temporary, JSON.stringify(state), { mode: 0o600 });
      fs.renameSync(temporary, file);
    },
  };
}

export interface RelayTiming { settleMs: number; pollMs: number; confirmMs: number; busyMs: number; addressMs: number }
export const AGENTS_CHAT_RELAY_TIMING: RelayTiming = Object.freeze({ settleMs: 25_000, pollMs: 500, confirmMs: 20_000, busyMs: 30_000, addressMs: 10_000 });
export interface RelayRunnerDeps {
  api: RelayApi;
  browser: RelayBrowser;
  state: RelayStateStore;
  /** The bootstrap's web origin: our MCP address and our consent page live there. */
  webOrigin(): string;
  now(): number;
  sleep(ms: number): Promise<void>;
  apps?: Readonly<Record<string, AgentsChatRelayApp>>;
  timing?: RelayTiming;
  maxJobsPerPass?: number;
  log?(line: string): void;
}

type PageKind = "challenge" | "signed_out" | "ready" | "elsewhere" | "loading";
const GROUPS = (app: AgentsChatRelayApp) => ({ challenge: app.challenge, signedOut: app.signedOut, composer: app.composer, send: app.send, busy: app.busy });
function addressOf(value: string): URL | null { try { return new URL(value); } catch { return null; } }
/** Where the tab is, from the address, the title and the table's counts. The composer decides "ready": a signed-in page has one. */
export function classifyRelayPage(app: AgentsChatRelayApp, seen: RelayInspection): PageKind {
  const address = addressOf(seen.url);
  if ((seen.counts.challenge ?? 0) > 0 || app.challengeTitle.test(seen.title.trim())) return "challenge";
  if (!address || address.protocol !== "https:") return "loading";
  if (app.signInHosts.includes(address.hostname)) return "signed_out";
  if (address.origin !== app.origin) return "elsewhere";
  if (app.signInPath.test(address.pathname)) return "signed_out";
  // A signed-out site can still show a message box (an anonymous chat): signed-out marks win, so nothing is typed there.
  if ((seen.counts.signedOut ?? 0) > 0) return "signed_out";
  if ((seen.counts.composer ?? 0) > 0) return "ready";
  return "loading";
}

/** The only shape of a browser failure that is logged: lower-case words, digits and `= _ - . :`, separated by single spaces. No address or page text fits it. */
export const RELAY_BROWSER_DIAGNOSTIC_PATTERN = /^[a-z0-9_=.:-]+(?: [a-z0-9_=.:-]+){0,15}$/u;
/** A browser error as closed words for the log: the driver's own `diagnostic` line when it has that shape, else the error's one-word message
 * ("cdp-timeout"), else its code or class name, else "unknown". A free message (it could quote a page) is never returned. */
export function relayBrowserFailureWords(error: unknown): string {
  const diagnostic = (error as { diagnostic?: unknown } | null | undefined)?.diagnostic;
  if (typeof diagnostic === "string" && diagnostic.length <= 400 && RELAY_BROWSER_DIAGNOSTIC_PATTERN.test(diagnostic)) return diagnostic;
  const message = error instanceof Error ? error.message : "";
  if (/^[a-z][a-z0-9_.:-]{0,60}$/u.test(message)) return `error=${message}`;
  const code = (error as { code?: unknown } | null | undefined)?.code;
  if (typeof code === "string" && /^[A-Za-z][A-Za-z0-9_.-]{0,60}$/u.test(code)) return `error=${code.toLowerCase()}`;
  const name = error instanceof Error ? error.name : "";
  return /^[A-Za-z]{1,40}$/u.test(name) ? `error=${name.toLowerCase()}` : "error=unknown";
}

export function createAgentsChatRelayRunner(deps: RelayRunnerDeps) {
  const apps = deps.apps ?? AGENTS_CHAT_RELAY_APPS, timing = deps.timing ?? AGENTS_CHAT_RELAY_TIMING;
  const log = (line: string) => { try { deps.log?.(line); } catch { /* logging never blocks */ } };
  let inFlight = 0, stopped = false, pass: Promise<number> | null = null;
  /** Why the browser failed, for an operator: the server's report keeps its one closed code (`browser_unavailable` / `unconfirmed`). `at` = open (no tab) or page (a tab broke). */
  const browserFailed = (job: RelayJob, at: "open" | "page" | "job", error: unknown) => log(`[agents-chat-relay] browser_failure ${job.kind} ${job.app} at=${at} ${relayBrowserFailureWords(error)}`);

  /** Poll until `done` says so or the time is up; the last inspection is returned either way. */
  async function until<T>(read: () => Promise<T>, done: (value: T) => boolean, timeoutMs: number): Promise<T> {
    const deadline = deps.now() + timeoutMs;
    // Bounded by the clock and by a count, so a clock that does not move cannot hold a job forever.
    let value = await read(), rounds = Math.ceil(timeoutMs / Math.max(timing.pollMs, 1)) + 1;
    while (!done(value) && deps.now() < deadline && rounds-- > 0 && !stopped) { await deps.sleep(timing.pollMs); value = await read(); }
    return value;
  }
  const settle = async (page: RelayPage, app: AgentsChatRelayApp) => {
    const seen = await until(() => page.inspect(GROUPS(app)), value => classifyRelayPage(app, value) !== "loading", timing.settleMs);
    return { seen, kind: classifyRelayPage(app, seen) };
  };

  async function notify(job: RelayJob, app: AgentsChatRelayApp): Promise<RelayOutcome> {
    const state = deps.state.read();
    // This computer already handled the send of this job (a claim that came back after a restart or a lost report): it is never sent twice.
    const prior = state.jobs[job.id];
    if (prior) return prior.phase === "done" ? { outcome: "done" } : { outcome: "failed", code: "unconfirmed" };
    const remembered = state.conversations[job.app];
    const start = remembered && app.conversationUrl.test(remembered) ? remembered : app.newConversationUrl;
    let page: RelayPage;
    try { page = await deps.browser.open(start); } catch (error) { browserFailed(job, "open", error); return { outcome: "failed", code: "browser_unavailable" }; }
    try {
      let { seen, kind } = await settle(page, app);
      if (kind === "challenge") return { outcome: "failed", code: "needs_person", detail: "provider_challenge" };
      if (kind === "signed_out") return { outcome: "failed", code: "sign_in_needed", detail: "provider_sign_in" };
      if (kind !== "ready") return { outcome: "failed", code: "site_unavailable" };
      // The remembered conversation is gone (the app sent the tab somewhere else): start a new one and remember that instead.
      let fresh = start !== remembered;
      if (!fresh && addressOf(seen.url)?.pathname !== addressOf(remembered!)?.pathname) {
        delete state.conversations[job.app]; deps.state.write(state);
        await page.navigate(app.newConversationUrl);
        ({ seen, kind } = await settle(page, app));
        if (kind === "challenge") return { outcome: "failed", code: "needs_person", detail: "provider_challenge" };
        if (kind === "signed_out") return { outcome: "failed", code: "sign_in_needed", detail: "provider_sign_in" };
        if (kind !== "ready") return { outcome: "failed", code: "conversation_unavailable" };
        fresh = true;
      }
      // The app is still answering the turn before: wait, and if it does not finish, try again later rather than type into a busy turn.
      seen = await until(() => page.inspect(GROUPS(app)), value => (value.counts.busy ?? 0) === 0, timing.busyMs);
      if ((seen.counts.busy ?? 0) > 0) return { outcome: "failed", code: "conversation_unavailable" };
      if (classifyRelayPage(app, seen) !== "ready") return { outcome: "failed", code: "composer_missing" };
      const message = agentsChatRelayCheckRoomMessage(), marker = { within: app.userMessage, contains: agentsChatRelayMessageMarker() };
      const before = (await page.inspect(GROUPS(app), marker)).textMatches;
      // From here the job is sent at most once: the server marks the send, then this computer does, then the text is typed.
      if (!await deps.api.sending(job)) return { outcome: "failed", code: "unconfirmed" };
      state.jobs[job.id] = { phase: "sending", at: deps.now() };
      deps.state.write(state);
      if (!await page.insertText(app.composer, message)) return settleSend(state, job, false);
      if (!await page.click(app.send)) await page.pressEnter();
      const after = await until(() => page.inspect(GROUPS(app), marker), value => value.textMatches > before, timing.confirmMs);
      if (after.textMatches <= before) return settleSend(state, job, false);
      if (fresh) {
        // A new conversation gets its own address a moment after the first send.
        const placed = await until(() => page.inspect(GROUPS(app)), value => app.conversationUrl.test(value.url), timing.addressMs);
        if (app.conversationUrl.test(placed.url)) state.conversations[job.app] = placed.url;
      }
      return settleSend(state, job, true);
    } catch (error) {
      browserFailed(job, "page", error);
      // The tab or the browser broke. If the send had been started, nobody knows whether the text went: unconfirmed, never again.
      const current = (() => { try { return deps.state.read().jobs[job.id]; } catch { return { phase: "sending" as const }; } })();
      return current ? { outcome: "failed", code: "unconfirmed" } : { outcome: "failed", code: "browser_unavailable" };
    } finally { await page.close().catch(() => undefined); }
  }
  function settleSend(state: RelayState, job: RelayJob, confirmed: boolean): RelayOutcome {
    state.jobs[job.id] = { phase: confirmed ? "done" : "unconfirmed", at: deps.now() };
    deps.state.write(state);
    return confirmed ? { outcome: "done" } : { outcome: "failed", code: "unconfirmed" };
  }

  async function connect(job: RelayJob, app: AgentsChatRelayApp): Promise<RelayOutcome> {
    const origin = deps.webOrigin();
    if (!origin) return { outcome: "failed", code: "browser_unavailable" };
    const mcpUrl = `${origin}${AGENTS_CHAT_CONNECTOR.mcpPath}`;
    let page: RelayPage;
    try { page = await deps.browser.open(app.connect.settingsUrl); } catch (error) { browserFailed(job, "open", error); return { outcome: "failed", code: "browser_unavailable" }; }
    try {
      const groups = { ...GROUPS(app), providerConsent: app.connect.providerConsent, invitation: AGENTS_CHAT_CONNECTOR.invitationField, approve: AGENTS_CHAT_CONNECTOR.approve };
      const ours = (value: RelayInspection) => { const at = addressOf(value.url); return !!at && at.origin === origin && at.pathname === AGENTS_CHAT_CONNECTOR.consentPath; };
      // The settings page has no composer, so "loading" is the expected word for a signed-in settings page: it is read as settled once the time is up.
      const first = await until(() => page.inspect(groups, { within: ["body"], contains: mcpUrl }), value => classifyRelayPage(app, value) !== "loading" || value.textMatches > 0, timing.addressMs);
      const kind = classifyRelayPage(app, first);
      if (kind === "challenge") return { outcome: "failed", code: "needs_person", detail: "provider_challenge" };
      if (kind === "signed_out") return { outcome: "failed", code: "needs_person", detail: "provider_sign_in" };
      if (kind === "elsewhere") return { outcome: "failed", code: "site_unavailable" };
      if (first.textMatches > 0) return { outcome: "done", detail: "already_connected" };
      for (const step of app.connect.steps) {
        const seen = await page.inspect(groups);
        if (classifyRelayPage(app, seen) === "challenge") return { outcome: "failed", code: "needs_person", detail: "provider_challenge" };
        if ((seen.counts.providerConsent ?? 0) > 0) return { outcome: "failed", code: "needs_person", detail: "provider_consent" };
        if (addressOf(seen.url)?.origin !== app.origin) break;
        const worked = step.action === "click" ? await page.click(step.selectors) : await page.insertText(step.selectors, step.value === "mcpUrl" ? mcpUrl : AGENTS_CHAT_CONNECTOR.name);
        // The settings page does not look like the table says: a person finishes it. Nothing is guessed.
        if (!worked) return { outcome: "failed", code: "needs_person", detail: "connector_form_unknown" };
        await deps.sleep(timing.pollMs);
      }
      // After the last step the provider either shows its own consent (the person's) or sends the tab to OUR consent page.
      const end = await until(() => page.inspect(groups, { within: ["body"], contains: mcpUrl }), value => {
        const address = addressOf(value.url);
        return (value.counts.providerConsent ?? 0) > 0 || classifyRelayPage(app, value) === "challenge" || classifyRelayPage(app, value) === "signed_out"
          || (!!address && address.origin === origin && address.pathname === AGENTS_CHAT_CONNECTOR.consentPath);
      }, timing.confirmMs);
      const address = addressOf(end.url);
      if (classifyRelayPage(app, end) === "challenge") return { outcome: "failed", code: "needs_person", detail: "provider_challenge" };
      if ((end.counts.providerConsent ?? 0) > 0) return { outcome: "failed", code: "needs_person", detail: "provider_consent" };
      if (classifyRelayPage(app, end) === "signed_out") return { outcome: "failed", code: "needs_person", detail: "provider_sign_in" };
      if (address && address.origin === origin && address.pathname === AGENTS_CHAT_CONNECTOR.consentPath) {
        if ((end.counts.invitation ?? 0) === 0) return { outcome: "failed", code: "needs_person", detail: "agentlas_sign_in" };
        // Our consent page asks for an invitation. Without the job's reference this computer holds none: the owner finishes it.
        const reference = job.ticket && AGENTS_CHAT_CONNECTOR.reference.test(job.ticket) ? job.ticket : null;
        if (!reference) return { outcome: "failed", code: "needs_person", detail: "agentlas_invitation" };
        // The reference is entered on our own page only (checked again right before typing), then our two buttons are pressed.
        if (!ours(await page.inspect(groups)) || !await page.insertText(AGENTS_CHAT_CONNECTOR.invitationField, reference)) return { outcome: "failed", code: "connect_unverified" };
        if (!await page.click(AGENTS_CHAT_CONNECTOR.review)) return { outcome: "failed", code: "connect_unverified" };
        const reviewed = await until(() => page.inspect(groups), value => !ours(value) || (value.counts.approve ?? 0) > 0, timing.confirmMs);
        // The page did not offer the confirmation: the reference was refused (used, expired) and a new job brings a new one.
        if (!ours(reviewed) || (reviewed.counts.approve ?? 0) === 0 || !await page.click(AGENTS_CHAT_CONNECTOR.approve)) return { outcome: "failed", code: "connect_unverified" };
        // Our page sends the tab back to the app with the code. Done = the tab left our page for an https address.
        const left = await until(() => page.inspect(groups), value => !ours(value) && addressOf(value.url)?.protocol === "https:", timing.confirmMs);
        return !ours(left) && addressOf(left.url)?.protocol === "https:" ? { outcome: "done", detail: "connected" } : { outcome: "failed", code: "connect_unverified" };
      }
      return { outcome: "failed", code: "connect_unverified" };
    } catch (error) { browserFailed(job, "page", error); return { outcome: "failed", code: "browser_unavailable" }; }
    finally { await page.close().catch(() => undefined); }
  }

  async function runJob(job: RelayJob): Promise<RelayOutcome> {
    const app = Object.hasOwn(apps, job.app) ? apps[job.app] : undefined;
    if (!app) return { outcome: "failed", code: "unknown_app" };
    try { return job.kind === "connect" ? await connect(job, app) : await notify(job, app); }
    catch (error) { browserFailed(job, "job", error); return { outcome: "failed", code: "browser_unavailable" }; }
  }

  /** Claim and run jobs one after the other until the queue is empty (or the pass bound). Concurrent callers share one pass. */
  function runOnce(): Promise<number> {
    return pass ??= (async () => {
      let done = 0;
      try {
        for (let index = 0; index < (deps.maxJobsPerPass ?? 5) && !stopped; index += 1) {
          let job: RelayJob | null;
          try { job = await deps.api.claim(); } catch { break; }
          if (!job) break;
          inFlight += 1;
          try {
            const outcome = await runJob(job);
            log(`[agents-chat-relay] ${job.kind} ${job.app}: ${outcome.outcome}${outcome.outcome === "failed" ? ` ${outcome.code}` : ""}${outcome.detail ? ` (${outcome.detail})` : ""}`);
            // A report that does not arrive is not repeated here: the server settles a silent claim by its own rule (started send = unconfirmed).
            await deps.api.report(job, outcome).catch(() => false);
            done += 1;
          } finally { inFlight -= 1; }
        }
      } finally { pass = null; }
      return done;
    })();
  }
  return { runOnce, inFlight: () => inFlight, stop() { stopped = true; } };
}
export type AgentsChatRelayRunner = ReturnType<typeof createAgentsChatRelayRunner>;

export const MANAGED_RELAY_WEB_PATH = "/api/managed-one/host/agents-chat-relay";
export const MANAGED_RELAY_REQUEST_TIMEOUT_MS = 15_000;
/** The server calls, proven with this host's managed `control` bearer (the proof of /api/managed-one/host/renew). Sent only to the bootstrap's own web origin. */
export function createManagedRelayApi(options: { fetch?: typeof globalThis.fetch; timeoutMs?: number } = {}): RelayApi {
  const doFetch = options.fetch ?? ((...args: Parameters<typeof globalThis.fetch>) => globalThis.fetch(...args));
  const call = async (body: Record<string, unknown>): Promise<{ status: number; value: Record<string, unknown> } | null> => {
    const auth = managedOneAuthentication(), headers = managedOneHeaders("control");
    if (!auth || !headers) return null;
    const response = await doFetch(`${auth.webBaseUrl}${MANAGED_RELAY_WEB_PATH}`, {
      method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ ...body, hostId: auth.hostId, generation: auth.generation }),
      redirect: "error", signal: AbortSignal.timeout(options.timeoutMs ?? MANAGED_RELAY_REQUEST_TIMEOUT_MS),
    });
    let value: unknown = null;
    try { value = await response.json(); } catch { value = null; }
    return { status: response.status, value: value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {} };
  };
  const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
  return {
    async claim() {
      const answer = await call({ op: "claim" });
      const job = answer?.status === 200 ? answer.value.job as Partial<RelayJob> | null | undefined : null;
      if (!job || typeof job !== "object" || typeof job.id !== "string" || !ID.test(job.id) || typeof job.claimId !== "string" || !ID.test(job.claimId)
        || (job.kind !== "notify" && job.kind !== "connect") || typeof job.app !== "string" || !ID.test(job.app)) return null;
      const ticket = job.kind === "connect" && typeof job.ticket === "string" && AGENTS_CHAT_CONNECTOR.reference.test(job.ticket) ? job.ticket : undefined;
      return { id: job.id, claimId: job.claimId, kind: job.kind, app: job.app, attempt: Number.isSafeInteger(job.attempt) ? job.attempt as number : 1, ...(ticket ? { ticket } : {}) };
    },
    // Anything but a clear yes is a no: without the server's mark the send does not happen.
    async sending(job) { try { const answer = await call({ op: "sending", id: job.id, claimId: job.claimId }); return answer?.status === 200 && answer.value.ok === true; } catch { return false; } },
    async report(job, outcome) {
      const answer = await call({ op: "report", id: job.id, claimId: job.claimId, outcome: outcome.outcome, ...(outcome.outcome === "failed" ? { code: outcome.code } : {}), ...(outcome.detail ? { detail: outcome.detail } : {}) });
      return answer?.status === 200 && answer.value.ok === true;
    },
  };
}
