"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ipc } from "@/lib/ipc";
import { invalidateIpcCache } from "@/lib/ipc-cache";
import type { BillingPlanOffer } from "@/lib/types";
import { PLAN_CHANGED_EVENT, PRICING_PAGE_URL } from "@/lib/plan-picker";
import { classifyAccountPlan, pollForSubscription, readTrialField, type PaywallOutcome } from "@shared/billing-paywall";
import { useT } from "@/lib/i18n";
import { IconClose, IconSend } from "@/components/Icon";
import { openPricing } from "@/components/UpgradeCta";
import { CredentialImportDialog } from "@/components/connect/CredentialImportDialog";
import { agentMailOffer } from "@shared/agent-mail-offer";
import type { AgentMailStatus } from "@shared/agent-mail";
import { mailErrorText } from "@/components/one/mail/mailErrorText";
import { setOnePersonaName } from "@/lib/one-persona-name";
import { FIRST_RUN_PILLS, fieldLines, pillText, togglePillInField } from "@/lib/first-run-copy";
import { defaultPreferenceText, saveAgentName, savePreferences } from "@/lib/first-run-actions";
import {
  CLI_INFO,
  CONNECT_IDS,
  FOLDER_PAGE,
  IMPORTED_KEY,
  PHASE_KEY,
  STORAGE_KEY,
  WORK_PLAN,
  ROUTE_INFO,
  approvalChoices,
  buildConnectChoices,
  defaultFolderSelection,
  describeDetection,
  emptyOutcome,
  firstPendingStep,
  interpretNameReply,
  mailInfoLine,
  mailPlanFor,
  nameChoices,
  folderChoices,
  importResultLines,
  laterChoice,
  matchChoice,
  nextStep,
  onboardingCopy,
  parseCliChoice,
  parseRouteChoice,
  phaseForStep,
  relativeTime,
  stepFromPhase,
  summarizeDetection,
  summaryLine,
  totalsOf,
  typingDelayMs,
  type ChoiceDef,
  type CliId,
  type DetectionSummary,
  type FolderRow,
  type Locale,
  type ImportRow,
  type Outcome,
  type StepId,
} from "@/lib/onboarding-flow";
import { FIRST_RUN_RESUME_EVENT, readFirstRunRecord } from "@/lib/first-run-state";
import { runRepair, repairGiveUpLine, type InstallDiagnostics, type RepairStage } from "@shared/cli-repair";
import {
  CHECKOUT_PLANS,
  PLAN_IDS,
  buyLabel,
  catalogUsable,
  planCardChoices,
  planCopy,
  planIntroChoices,
  planUnavailableChoices,
  planView,
  planWaitChoices,
  priceSummary,
  type PaywallTrial,
} from "@/lib/onboarding-plan";
import { OnboardingPlanCard, openExternal } from "./OnboardingPlanCard";
import { OnboardingToolsCard, type ToolsCardResult } from "./OnboardingToolsCard";
import styles from "./OnboardingChat.module.css";

/*
 * First-run onboarding as a chat. A fixed script, not a model: every line is copy from
 * lib/onboarding-flow.ts and every action is an existing IPC, so it costs no credits by construction. Bot lines appear
 * one at a time; the person answers with chips phrased as their own reply (or types, matched by keyword); anything that
 * installs, signs in or imports waits for an approval card first.
 */

/** Agentlas serving runtime. detect.ts only lists it for signed-in people. */
const AGENTLAS_SELECTION = { kind: "agentlas", backend: "agentlas", source: "agentlas:serving", model: "agentlas-normal" } as const;
const SKIP = "__skip";
const LOGIN_POLL_MS = 90_000;

type Item =
  | { id: number; kind: "bot"; text: string }
  | { id: number; kind: "user"; text: string }
  | { id: number; kind: "chips"; choices: ChoiceDef[]; answered: string | null }
  | { id: number; kind: "approval"; title: string; body: string; steps?: string[]; details?: string[]; detailsLabel?: string; choices: ChoiceDef[]; answered: string | null }
  | { id: number; kind: "folders"; answered: string | null }
  | { id: number; kind: "prefs"; answered: string | null }
  | { id: number; kind: "plan"; plans: BillingPlanOffer[]; hasFree: boolean; trial: PaywallTrial | null; answered: string | null }
  | { id: number; kind: "tools"; answered: boolean }
  | { id: number; kind: "busy"; text: string; live: boolean };

interface Pending {
  id: number;
  kind: "chips" | "approval" | "folders" | "done" | "name" | "prefs" | "plan";
  choices: ChoiceDef[];
  resolve: (choiceId: string) => void;
}

interface FolderUi {
  rows: FolderRow[];
  totalFolders: number;
  shown: number;
  imported: ReadonlySet<string>;
}

class Cancelled extends Error {}

type ReadinessProbe = (input: { plan: string; cycle: "monthly" | "annual"; withAccountTrial?: boolean }) => Promise<{ ok: boolean; open?: boolean; code?: string | null; trial?: unknown } | null>;

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) { resolve(); return; }
    const timer = window.setTimeout(() => { signal.removeEventListener("abort", onAbort); resolve(); }, ms);
    const onAbort = () => { window.clearTimeout(timer); resolve(); };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function readImported(): Set<string> {
  try {
    const raw = window.localStorage.getItem(IMPORTED_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((key): key is string => typeof key === "string") : []);
  } catch {
    return new Set();
  }
}

function writeImported(keys: Set<string>): void {
  try { window.localStorage.setItem(IMPORTED_KEY, JSON.stringify([...keys].slice(-500))); } catch { /* private mode */ }
}

export interface OnboardingCoreProps {
  /** Steps this chat walks, in order (first launch: all of them; the Work pill after first run: import, tools, done). */
  plan: readonly StepId[];
  /** Steps that already have a receipt: skipped over, so the chat resumes at the first one that does not. */
  settled: ReadonlySet<StepId>;
  /** A step finished by the person (answered or skipped). Never called for a step cut short by closing the window. */
  onStepDone: (step: StepId, outcome: "done" | "skipped") => void;
  /** The last chip. */
  onFinish: () => void;
  /** × or Escape: close without finishing. */
  onDismiss: () => void;
  /**
   * The plan step ended with an answer the once-per-account record keeps (Free chosen, subscription confirmed, or the
   * account was already paid). Never called when the server could not be read: the next launch asks again.
   */
  onPaywallOutcome?: (outcome: PaywallOutcome) => void;
  /** Keep the chat's own resume note (Work pill only). */
  persistPhase?: boolean;
}

/** The onboarding chat itself. Always open; the caller decides when it is mounted. */
export function OnboardingChatCore({ plan, settled, onStepDone, onFinish, onDismiss, onPaywallOutcome, persistPhase = false }: OnboardingCoreProps) {
  const { locale } = useT();
  const router = useRouter();
  const ko = locale === "ko";
  const lang: Locale = ko ? "ko" : "en";
  const c = onboardingCopy(lang);

  const [items, setItems] = useState<Item[]>([]);
  const [typing, setTyping] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hasPending, setHasPending] = useState(false);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [folderUi, setFolderUi] = useState<FolderUi | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [prefs, setPrefs] = useState<{ tone: string; rule: string }>({ tone: "", rule: "" });
  const [planSel, setPlanSel] = useState("pro");
  const [importOpen, setImportOpen] = useState<null | { resolve: (message: string | null) => void }>(null);

  const runRef = useRef(0);
  const idRef = useRef(0);
  const pendingRef = useRef<Pending | null>(null);
  const selectedRef = useRef<Set<string>>(new Set());
  const planSelRef = useRef("pro");
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const toolsResolveRef = useRef<((result: ToolsCardResult | null) => void) | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const copyRef = useRef(c);
  copyRef.current = c;
  const langRef = useRef(lang);
  langRef.current = lang;
  const hooksRef = useRef({ plan, settled, onStepDone, onFinish, onDismiss, onPaywallOutcome, persistPhase });
  hooksRef.current = { plan, settled, onStepDone, onFinish, onDismiss, onPaywallOutcome, persistPhase };

  const savePhase = (step: StepId) => {
    const phase = phaseForStep(step);
    try { if (phase && hooksRef.current.persistPhase) window.localStorage.setItem(PHASE_KEY, phase); } catch { /* ignore */ }
  };

  /** "Later": close but do not finish, so the offer stays and the chat resumes at its step. */
  const dismiss = useCallback(() => {
    runRef.current += 1;
    pendingRef.current = null;
    toolsResolveRef.current = null;
    hooksRef.current.onDismiss();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.metaKey || event.ctrlKey || event.altKey) return;
      event.stopPropagation();
      dismiss();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [dismiss]);

  const reduced = () => typeof window !== "undefined" && (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end", behavior: reduced() ? "auto" : "smooth" });
  }, [items, typing]);

  useEffect(() => () => { runRef.current += 1; }, []);

  // ── script plumbing ──
  const nid = () => { idRef.current += 1; return idRef.current; };
  const push = (item: Item) => setItems((current) => [...current, item]);
  const patch = (id: number, change: Partial<Item>) =>
    setItems((current) => current.map((item) => (item.id === id ? ({ ...item, ...change } as Item) : item)));

  const startScript = () => {
    runRef.current += 1;
    const token = runRef.current;
    const alive = () => runRef.current === token;
    const check = () => { if (!alive()) throw new Cancelled(); };
    const sleep = async (ms: number) => {
      if (ms > 0) await new Promise<void>((resolve) => window.setTimeout(resolve, ms));
      check();
    };
    const text = () => copyRef.current;
    const lng = () => langRef.current;

    /** Bot lines, one at a time, each behind the typing dots. */
    const say = async (...lines: string[]) => {
      for (const line of lines) {
        check();
        setTyping(true);
        await sleep(typingDelayMs(line, reduced()));
        setTyping(false);
        push({ id: nid(), kind: "bot", text: line });
      }
    };

    const setPending = (next: Pending) => {
      pendingRef.current = next;
      setActiveId(next.id);
      setHasPending(true);
    };

    const ask = (kind: Pending["kind"], item: Item, choices: ChoiceDef[]) =>
      new Promise<string>((resolve) => {
        check();
        push(item);
        setPending({ id: item.id, kind, choices, resolve });
      });
    const askChips = (choices: ChoiceDef[]) => ask("chips", { id: nid(), kind: "chips", choices, answered: null }, choices);
    const askApproval = (card: { title: string; body: string; yes: string; no?: string; steps?: string[]; details?: string[]; detailsLabel?: string }) => {
      const choices = approvalChoices(lng(), card.yes, card.no);
      return ask("approval", { id: nid(), kind: "approval", title: card.title, body: card.body, steps: card.steps, details: card.details, detailsLabel: card.detailsLabel, choices, answered: null }, choices);
    };

    const busyLine = (label: string) => {
      const id = nid();
      push({ id, kind: "busy", text: label, live: true });
      setBusy(true);
      return () => { patch(id, { live: false }); setBusy(false); };
    };

    const later = (choiceId: string) => choiceId === CONNECT_IDS.later || choiceId === SKIP || choiceId === "no";

    // ── step: greeting ──
    const greetingStep = async () => { await say(...text().greeting); };

    // ── step: plan (the one-time first-run paywall, , as a chat step) ──
    const retire = (id: number) => {
      if (pendingRef.current?.id === id) { pendingRef.current = null; setHasPending(false); setActiveId(null); }
      patch(id, { answered: "__settled" } as Partial<Item>);
    };

    /** After the browser checkout opens: ask the server until it says paid; the chips stay live the whole time. */
    const waitForSubscription = async (): Promise<{ kind: "paid"; plan: string } | { kind: "free" } | { kind: "again" }> => {
      let controller: AbortController | null = null;
      let statusId = 0;
      let resolvePaid: (plan: string) => void = () => undefined;
      const paidPromise = new Promise<string>((resolve) => { resolvePaid = resolve; });
      const stop = () => { controller?.abort(); controller = null; window.removeEventListener("focus", run); };
      const closeStatus = () => { if (statusId) patch(statusId, { live: false } as Partial<Item>); };
      function run() {
        if (!alive()) { stop(); return; }
        controller?.abort();
        const mine = new AbortController();
        controller = mine;
        closeStatus();
        statusId = nid();
        push({ id: statusId, kind: "busy", text: planCopy(lng()).waitPolling, live: true });
        void pollForSubscription({
          read: async () => { invalidateIpcCache("billing"); return classifyAccountPlan(await ipc()?.billing.getCredits()); },
          wait: abortableSleep,
          now: () => Date.now(),
          signal: mine.signal,
        }).then((result) => {
          if (mine.signal.aborted) return;
          if (!alive()) { stop(); return; }
          if (result.kind === "paid") resolvePaid(result.plan);
          else if (result.kind === "timeout") {
            closeStatus();
            push({ id: nid(), kind: "bot", text: result.unreachable ? planCopy(lng()).waitUnreachable : planCopy(lng()).waitTimeout });
          }
        });
      }
      // Coming back from the browser: ask the server right away.
      window.addEventListener("focus", run);
      run();
      try {
        for (;;) {
          const choices = planWaitChoices(lng());
          const item: Item = { id: nid(), kind: "chips", choices, answered: null };
          const outcome = await Promise.race([
            ask("chips", item, choices).then((choiceId) => ({ choiceId })),
            paidPromise.then((plan) => ({ paid: plan })),
          ]);
          check();
          if ("paid" in outcome) { retire(item.id); return { kind: "paid", plan: outcome.paid }; }
          if (outcome.choiceId === PLAN_IDS.check) { run(); continue; }
          if (outcome.choiceId === PLAN_IDS.again) return { kind: "again" };
          return { kind: "free" };
        }
      } finally { stop(); closeStatus(); }
    };

    const planStep = async (outcome: Outcome): Promise<"done" | "skipped"> => {
      const record = (value: PaywallOutcome) => hooksRef.current.onPaywallOutcome?.(value);
      const bridge = ipc();
      if (!bridge?.billing) return "skipped";
      // 1–3: the account, the catalog, the trial offer. A failed read is not "Free": say so, offer a retry, record nothing.
      let plans: BillingPlanOffer[] = [];
      for (;;) {
        const end = busyLine(planCopy(lng()).loadingStatus);
        let account = classifyAccountPlan(null);
        let catalog: Awaited<ReturnType<NonNullable<typeof bridge.billing.getPlans>>> | null = null;
        try {
          invalidateIpcCache("billing");
          account = classifyAccountPlan(await bridge.billing.getCredits().catch(() => null));
          if (account.kind === "free") catalog = (await bridge.billing.getPlans?.().catch(() => null)) ?? null;
        } finally { end(); }
        check();
        if (account.kind === "signed-out") return "skipped";
        if (account.kind === "paid") { record("already-paid"); return "done"; }
        if (account.kind === "free" && catalog && catalog.ok && catalogUsable(catalog.plans)) { plans = catalog.plans; break; }
        await say(planCopy(lng()).unavailable);
        const pick = await askChips(planUnavailableChoices(lng()));
        if (pick !== PLAN_IDS.retry) return "skipped";
      }
      const view = planView(plans);
      planSelRef.current = view.selected;
      setPlanSel(view.selected);
      // The trial question never gates the step: a failure just means no trial wording.
      let trial: PaywallTrial | null = null;
      try {
        const probe = bridge.billing.checkoutReadiness as unknown as ReadinessProbe | undefined;
        const answer = probe ? await probe({ plan: "pro", cycle: "monthly", withAccountTrial: true }).catch(() => null) : null;
        trial = answer && answer.ok ? readTrialField(answer.trial) : null;
      } catch { trial = null; }
      check();
      const free = async (): Promise<"done"> => { await say(planCopy(lng()).freeOk); record("free"); return "done"; };
      await say(...planCopy(lng()).introLines(trial?.days ?? null));
      const first = await askChips(planIntroChoices(lng()));
      if (first !== PLAN_IDS.plans) return free();
      // The plans card, then the buy / free chips. Errors come back as a bot line and the card again.
      let lead = true;
      for (;;) {
        if (lead) await say(planCopy(lng()).cardLead);
        lead = false;
        const cardId = nid();
        const card: Item = { id: cardId, kind: "plan", plans: view.paid, hasFree: view.free !== null, trial, answered: null };
        const selectedNow = () => view.paid.find((candidate) => candidate.id === planSelRef.current) ?? view.paid[0];
        const reply = await ask("plan", card, planCardChoices(lng(), buyLabel(lng(), selectedNow(), trial)));
        if (reply !== PLAN_IDS.buy) return free();
        const chosen = selectedNow();
        // Nothing is charged here: the approval opens the web checkout, where the person confirms the payment.
        const approval = await askApproval(planCopy(lng()).openApproval(chosen.name, priceSummary(lng(), chosen, trial)));
        if (approval !== "yes") { await say(planCopy(lng()).declinedOpen); continue; }
        const end = busyLine(planCopy(lng()).ctaChecking);
        let readiness: Awaited<ReturnType<ReadinessProbe>> = null;
        try {
          const probe = ipc()?.billing.checkoutReadiness as unknown as ReadinessProbe | undefined;
          readiness = probe ? await probe({ plan: chosen.id, cycle: "monthly" }).catch(() => null) : null;
        } finally { end(); }
        check();
        if (!readiness || !readiness.ok) { await say(planCopy(lng()).errFailed); continue; }
        if (!readiness.open || !CHECKOUT_PLANS.has(chosen.id)) {
          await say(readiness.code === "plan_not_offered" ? planCopy(lng()).errNotOffered : planCopy(lng()).errClosed);
          continue;
        }
        openExternal(`${PRICING_PAGE_URL}?checkoutPlan=${encodeURIComponent(chosen.id)}&cycle=monthly`);
        await say(planCopy(lng()).waitLead);
        const waited = await waitForSubscription();
        if (waited.kind === "free") return free();
        if (waited.kind === "again") continue;
        // Only the server's "paid" answer shows a confirmed subscription.
        const confirmed = view.paid.find((candidate) => candidate.id === waited.plan)?.name ?? waited.plan.charAt(0).toUpperCase() + waited.plan.slice(1);
        window.dispatchEvent(new CustomEvent(PLAN_CHANGED_EVENT, { detail: { plan: waited.plan } }));
        outcome.plan = confirmed;
        record("subscribed");
        await say(planCopy(lng()).doneTitle, planCopy(lng()).doneLead(confirmed));
        return "done";
      }
    };

    // ── step: name ──
    const nameStep = async (outcome: Outcome): Promise<"done" | "skipped"> => {
      const profileApi = ipc()?.oneProfile;
      if (!profileApi) {
        await say(text().nameNoApi);
        await askChips([{ id: SKIP, label: text().cannotCheckSkip, keywords: ["건너", "skip", "나중", "later", "네", "yes"] }]);
        return "skipped";
      }
      let current = "";
      try { current = (await profileApi.get()).displayName; } catch { /* the save re-reads anyway */ }
      await say(text().nameAsk, text().nameHint);
      for (;;) {
        const choices = nameChoices(lng());
        const reply = await ask("name", { id: nid(), kind: "chips", choices, answered: null }, choices);
        if (later(reply)) { await say(text().nameSkipped); return "skipped"; }
        const meaning = interpretNameReply(reply, current);
        if (meaning.kind === "later") { await say(text().nameSkipped); return "skipped"; }
        if (meaning.kind === "empty") { await say(text().pickFromButtons); continue; }
        if (meaning.kind === "too-long") { await say(text().nameTooLong); continue; }
        try {
          const saved = await saveAgentName(profileApi, meaning.value);
          setOnePersonaName(saved.displayName);
          outcome.name = saved.displayName;
          await say(text().nameSaved(saved.displayName));
          return "done";
        } catch {
          check();
          await say(text().nameSaveFailed);
        }
      }
    };

    // ── step: Chrome ──
    const browserStep = async (outcome: Outcome): Promise<"done" | "skipped"> => {
      await say(text().browserAsk);
      const answer = await askApproval(text().browserApproval);
      if (answer !== "yes") { await say(text().browserSkipped); return "skipped"; }
      // The approval card is the consent: the import dialog starts with it given (no second checkbox), as the old step did.
      setBusy(true);
      const message = await new Promise<string | null>((resolve) => setImportOpen({ resolve }));
      setImportOpen(null);
      setBusy(false);
      check();
      if (message === null) { await say(text().browserSkipped); return "skipped"; }
      outcome.chrome = true;
      await say(text().browserDone(message));
      return "done";
    };

    // ── step: personality and tone ──
    const preferencesStep = async (): Promise<"done" | "skipped"> => {
      const profileApi = ipc()?.oneProfile;
      if (!profileApi) { await say(text().nameNoApi); return "skipped"; }
      let profile = null;
      try { profile = await profileApi.get(); } catch { profile = null; }
      const start = defaultPreferenceText(profile, lng() === "ko");
      prefsRef.current = start;
      setPrefs(start);
      await say(text().prefsAsk);
      for (;;) {
        const choices: ChoiceDef[] = [
          { id: "save", label: text().prefsSave, keywords: ["저장", "이대로", "save", "ok", "okay", "yes", "네", "좋아"] },
          laterChoice(lng()),
        ];
        const reply = await ask("prefs", { id: nid(), kind: "prefs", answered: null }, choices);
        if (later(reply)) { await say(text().prefsSkipped); return "skipped"; }
        try {
          const result = await savePreferences(profileApi, prefsRef.current.tone, prefsRef.current.rule);
          await say(result === "done" ? text().prefsSaved : text().prefsSkipped);
          return result;
        } catch {
          check();
          await say(text().prefsFailed);
        }
      }
    };

    // ── step: mailbox ──
    const mailboxStep = async (outcome: Outcome): Promise<"done" | "skipped"> => {
      await say(text().mailChecking);
      const api = ipc();
      const mailApi = api?.agentMail;
      const load = async (): Promise<AgentMailStatus> => {
        const next = await mailApi?.status().catch(() => null);
        return next ?? ({ ok: false, code: mailApi ? "network" : "unavailable", message: "", status: null } as unknown as AgentMailStatus);
      };
      let status = await load();
      check();
      let displayName = outcome.name ?? "";
      if (!displayName) { try { displayName = (await api?.oneProfile.get())?.displayName ?? ""; } catch { /* the server suggests from the name when it can */ } }
      for (let round = 0; round < 3; round += 1) {
        const offer = agentMailOffer(status);
        let suggestion: { localPart: string; address: string } | null = null;
        if (offer.kind === "choose-address" && mailApi?.suggestAddresses && mailApi.checkAddress) {
          try {
            const suggested = await mailApi.suggestAddresses(displayName);
            const first = suggested.ok ? suggested.suggestions[0] : undefined;
            if (first) {
              const checked = await mailApi.checkAddress(first.localPart);
              if (checked.ok && checked.available) suggestion = { localPart: first.localPart, address: first.address };
            }
          } catch { suggestion = null; }
          check();
        }
        const plan = mailPlanFor(offer, Boolean(suggestion));
        if (plan === "have" && offer.kind === "active") {
          outcome.mailbox = offer.mailbox.address;
          await say(text().mailHave(offer.mailbox.address));
          return "done";
        }
        if (plan === "offer" && suggestion && mailApi) {
          const answer = await askApproval(text().mailOfferApproval(suggestion.address));
          if (answer !== "yes") { await say(text().mailLater); return "skipped"; }
          const end = busyLine(text().mailChecking);
          let res: Awaited<ReturnType<typeof mailApi.issue>> | null = null;
          let failure: unknown = { code: "network" };
          try { res = await mailApi.issue({ displayName, localPart: suggestion.localPart }); } catch (error) { failure = error; } finally { end(); }
          check();
          if (res && res.ok) { outcome.mailbox = suggestion.address; await say(text().mailCreated(suggestion.address)); return "done"; }
          await say(mailErrorText(lng(), (res ?? failure) as never));
          return "skipped";
        }
        if (plan === "sign-in") {
          const answer = await askApproval(text().mailSignInApproval);
          if (answer !== "yes") { await say(text().mailLater); return "skipped"; }
          const end = busyLine(text().waitingLogin);
          let signedIn = false;
          try { signedIn = Boolean((await api?.auth.signInWithBrowser())?.signedIn); } catch { signedIn = false; } finally { end(); }
          check();
          if (!signedIn) { await say(text().agentlasCancelled); return "skipped"; }
          status = await load();
          check();
          continue;
        }
        if (plan === "pricing") {
          await say(text().mailPricingAsk);
          const pick = await askChips([
            { id: "pricing", label: text().mailPricingOpen, keywords: ["요금", "플랜", "plan", "price", "pricing", "yes", "네"] },
            laterChoice(lng()),
          ]);
          if (pick === "pricing") { openPricing("first-run"); await say(text().mailPricingAfter); } else await say(text().mailLater);
          return "skipped";
        }
        await say(mailInfoLine(lng(), offer.kind));
        return "skipped";
      }
      return "skipped";
    };

    // ── step: connect an AI ──
    const isCliSignedIn = async (api: NonNullable<ReturnType<typeof ipc>>, id: CliId): Promise<boolean> => {
      try {
        if (api.runtime.probeAuth) {
          const probe = await api.runtime.probeAuth(id, true);
          if (probe?.state === "signed-in") return true;
          if (probe?.state === "signed-out" || probe?.state === "not-installed") return false;
        }
      } catch { /* fall through to detect */ }
      const rows = await api.runtime.detect(true);
      const row = rows.find((candidate) => candidate.kind === id);
      return Boolean(row && !row.signInRequired);
    };

    const connectAgentlas = async (outcome: Outcome): Promise<"done" | "declined" | "failed"> => {
      const api = ipc();
      if (!api?.auth || !api.runtime) { await say(text().cannotCheck); return "failed"; }
      let signedIn = false;
      try { signedIn = Boolean((await api.auth.getSession())?.signedIn); } catch { /* treated as signed out */ }
      if (!signedIn) {
        const answer = await askApproval(text().agentlasApproval);
        if (answer !== "yes") { await say(text().declined); return "declined"; }
        await say(text().agentlasSigningIn);
        const end = busyLine(text().waitingLogin);
        try { signedIn = Boolean((await api.auth.signInWithBrowser())?.signedIn); } catch { signedIn = false; } finally { end(); }
        check();
        if (!signedIn) { await say(text().agentlasCancelled); return "failed"; }
      }
      let ready = false;
      try {
        const rows = await api.runtime.detect(true);
        if (rows.some((row) => row.kind === "agentlas")) { await api.runtime.setActive({ ...AGENTLAS_SELECTION }); ready = true; }
      } catch { ready = false; }
      check();
      if (!ready) { await say(text().agentlasNoRuntime); return "failed"; }
      outcome.ai = "agentlas";
      await say(text().agentlasReady, text().planAsk);
      const plan = await askChips([
        { id: "pricing", label: text().planPricing, keywords: ["요금", "플랜", "plan", "price", "pricing", "yes", "네"] },
        { id: "free", label: text().planFree, keywords: ["무료", "free", "no", "아니"], priority: 1 },
      ]);
      if (plan === "pricing") openPricing("first-run");
      return "done";
    };

    // ── repair: the install / sign-in did not work. Diagnose, show a plain-words card, fix after one yes, re-check. ──
    // Users are not developers: the card says what the app will do and why; command text exists only in the collapsed
    // "Details" for support. shared/cli-repair.ts owns the catalog, the round cap and the safety rules.
    let handoff: string | null = null;
    const repairCliStep = async (stage: RepairStage, id: CliId, failure: { message?: string; command?: string; reasonCode?: string } | undefined): Promise<"fixed" | "stop"> => {
      const api = ipc();
      const info = CLI_INFO[id];
      if (!api?.runtime) return "stop";
      let log: string[] = [];
      try { log = (await api.runtime.connectGet?.(id))?.log ?? []; } catch { log = []; }
      const platform = typeof navigator !== "undefined" ? navigator.userAgent : "";
      const diag: InstallDiagnostics = {
        stage, cli: info.name, log,
        os: /Windows/i.test(platform) ? "win32" : /Mac/i.test(platform) ? "darwin" : /Linux/i.test(platform) ? "linux" : "unknown",
        reasonCode: failure?.reasonCode ?? null, message: failure?.message ?? null, command: failure?.command ?? null,
      };
      await say(text().repairLooking(info.name, stage));
      const outcome = await runRepair(diag, lng(), {
        // The model-backed helper (Main: Agentlas Light's free allowance, then a signed-in CLI, read-only, no tools). Its reply
        // is only a plan of catalog ids; when it is unavailable the rule-based advisor in shared/cli-repair.ts answers.
        advisors: [async (_prompt, current, attempted) => {
          const answer = await api.runtime.adviseCliRepair?.({
            stage: current.stage, cli: current.cli, os: current.os, reasonCode: current.reasonCode ?? null,
            message: current.message ?? null, log: [...current.log], locale: lng(), attempted: [...attempted],
          });
          return answer && answer.ok ? answer.reply : null;
        }],
        approve: async ({ plan, steps, details }) => {
          const answer = await askApproval({
            title: text().repairCardTitle, body: plan.explain, steps, details, detailsLabel: text().repairDetails,
            yes: text().repairYes, no: text().repairNo,
          });
          return answer === "yes";
        },
        perform: async (action) => {
          const end = busyLine(text().repairRunning(info.name));
          try {
            if (action === "retry_login") {
              const res = await api.runtime.openCliLogin(id);
              return res?.ok ? { ok: true } : { ok: false, diag: { reasonCode: (res as { reasonCode?: string })?.reasonCode ?? null, message: res?.message ?? null } };
            }
            const res = await api.runtime.installCli(id as "claude-code" | "codex" | "kimi" | "grok");
            return res?.ok ? { ok: true } : { ok: false, diag: { reasonCode: (res as { reasonCode?: string })?.reasonCode ?? null, message: res?.message ?? null, command: res?.command ?? null } };
          } catch (error) {
            return { ok: false, diag: { message: error instanceof Error ? error.message : "" } };
          } finally { end(); check(); }
        },
      });
      check();
      if (outcome.status === "fixed") { await say(text().repairFixed(info.name)); return "fixed"; }
      if (outcome.status === "declined") { await say(text().repairDeclined); return "stop"; }
      await say(repairGiveUpLine(lng(), info.name, outcome));
      // One honest line, then a choice: no commands, nothing for the person to type.
      await say(text().repairHandoff);
      const rc = text().repairChoices;
      const pick = await askChips([
        { id: CONNECT_IDS.other, label: rc.other, keywords: ["다른", "other", "another", "else"] },
        { id: CONNECT_IDS.agentlas, label: rc.agentlas, keywords: ["agentlas", "에이전틀라스", "무료", "free"], primary: true },
        { id: CONNECT_IDS.later, label: rc.later, keywords: ["나중", "later", "skip", "건너"], priority: 2 },
      ]);
      handoff = pick;
      return "stop";
    };

    const connectCli = async (id: CliId, detection: DetectionSummary, outcome: Outcome): Promise<"done" | "declined" | "failed"> => {
      const api = ipc();
      const info = CLI_INFO[id];
      if (!api?.runtime) { await say(text().cannotCheck); return "failed"; }
      const found = detection.clis.find((cli) => cli.id === id);
      if (found?.signedIn) { outcome.ai = id; await say(text().alreadyConnected(info.name)); return "done"; }
      if (!found && info.installable) {
        const answer = await askApproval(text().installApproval(info.name));
        if (answer !== "yes") { await say(text().declined); return "declined"; }
        await say(text().installing(info.name));
        const end = busyLine(text().installing(info.name));
        let result: { ok: boolean; message: string } | undefined;
        try { result = await api.runtime.installCli(id as "claude-code" | "codex" | "kimi" | "grok"); } catch (error) { result = { ok: false, message: error instanceof Error ? error.message : "" }; } finally { end(); }
        check();
        if (!result?.ok) {
          const fixed = await repairCliStep("install", id, result);
          if (fixed !== "fixed") return "failed";
        }
      } else {
        const answer = await askApproval(text().loginApproval(info.name));
        if (answer !== "yes") { await say(text().declined); return "declined"; }
      }
      let opened: { ok: boolean; message: string } | undefined;
      try { opened = await api.runtime.openCliLogin(id); } catch (error) { opened = { ok: false, message: error instanceof Error ? error.message : "" }; }
      check();
      if (!opened?.ok) {
        const fixed = await repairCliStep("login", id, opened);
        if (fixed !== "fixed") return "failed";
      }
      await say(text().loginOpened);
      const end = busyLine(text().waitingLogin);
      let confirmed = false;
      try {
        const deadline = Date.now() + LOGIN_POLL_MS;
        while (Date.now() < deadline && alive()) {
          try { confirmed = await isCliSignedIn(api, id); } catch { confirmed = false; }
          if (confirmed) break;
          await sleep(2_000);
        }
      } finally { end(); }
      check();
      if (!confirmed) { await say(text().loginNotConfirmed); return "failed"; }
      if (found) found.signedIn = true; else detection.clis.push({ id, signedIn: true });
      outcome.ai = id;
      await say(text().connected(info.name));
      return "done";
    };

    const connectLoop = async (outcome: Outcome, detection: DetectionSummary): Promise<void> => {
      await say(describeDetection(lng(), detection));
      let others = false;
      let carried: string | null = null;
      for (;;) {
        let picked: string;
        if (carried) { picked = carried; carried = null; } else {
          await say(others ? text().connectAskOthers : text().connectAsk);
          picked = await askChips(buildConnectChoices(lng(), detection, others));
        }
        if (later(picked)) { await say(text().laterOk); return; }
        if (picked === CONNECT_IDS.other) { others = true; continue; }
        if (picked === CONNECT_IDS.agentlas) {
          if ((await connectAgentlas(outcome)) === "done") return;
          continue;
        }
        if (picked === CONNECT_IDS.local) { outcome.ai = "local"; await say(text().alreadyConnected(detection.local.join(", "))); return; }
        const cli = parseCliChoice(picked);
        if (cli) {
          if ((await connectCli(cli, detection, outcome)) === "done") return;
          // After a repair that ended without a fix the person already chose what to do next (another AI / Agentlas / later).
          if (handoff) { carried = handoff; handoff = null; }
          continue;
        }
        const route = parseRouteChoice(picked);
        if (route) {
          const name = lng() === "ko" ? ROUTE_INFO[route].koName : ROUTE_INFO[route].name;
          const answer = await askApproval(text().routeApproval(name));
          if (answer !== "yes") { await say(text().declined); continue; }
          await say(text().routeBye);
          // Not marked done: the offer stays and the chat resumes at this step when the person comes back.
          dismiss();
          router.push(ROUTE_INFO[route].href);
          throw new Cancelled();
        }
      }
    };

    const connectStep = async (outcome: Outcome): Promise<"done" | "skipped"> => {
      await say(text().connectChecking);
      const api = ipc();
      let detection: DetectionSummary | null = null;
      if (api?.runtime?.detect && api.auth?.getSession) {
        const end = busyLine(text().connectChecking);
        try {
          let [rows, probes] = await Promise.all([api.runtime.detect(true),
            Promise.resolve(api.runtime.probeAuth?.(null, true)).catch(() => null)]);
          // A model server that is slow to answer (a cold PC) is asked on in the background; its answer is there a few seconds later.
          if (rows.every((row) => row.kind === "agentlas")) { await sleep(4_000); rows = await api.runtime.detect(true); }
          let signedIn = false;
          try { signedIn = Boolean((await api.auth.getSession())?.signedIn); } catch { /* signed out */ }
          detection = summarizeDetection(rows, signedIn, Array.isArray(probes) ? probes : []);
        } catch { detection = null; } finally { end(); }
        check();
      }
      if (!detection) {
        await say(text().cannotCheck);
        await askChips([{ id: SKIP, label: text().cannotCheckSkip, keywords: ["건너", "skip", "나중", "later", "네", "yes"] }]);
        return "skipped";
      }
      await connectLoop(outcome, detection);
      // What was connected here becomes the first orchestrator and worker; Main leaves roles a person chose alone, and a
      // failed seed is read back before the chat says the roles are ready (same as the old AI step).
      const anyConnected = Boolean(outcome.ai) || detection.clis.some((cli) => cli.signedIn) || detection.agentlasSignedIn;
      if (!anyConnected) return "skipped";
      try {
        const result = await ipc()?.runtime.seedFirstRunRoles?.();
        if (!result || (!result.seeded && result.reason !== "owner-chosen")) throw new Error("first_run_roles_not_ready");
        return "done";
      } catch {
        check();
        await say(text().seedFailed);
        return "skipped";
      }
    };

    // ── step: bring existing work ──
    const importStep = async (outcome: Outcome): Promise<"done" | "skipped"> => {
      await say(text().importIntro, text().importScanning);
      const ext = ipc()?.externalCliSessions;
      if (!ext?.discoverFolders || !ext.importFolders) {
        await say(text().importCannotCheck);
        await askChips([{ id: SKIP, label: text().cannotCheckSkip, keywords: ["건너", "skip", "나중", "later", "네", "yes"] }]);
        return "skipped";
      }
      const end = busyLine(text().importScanning);
      let discovery: Awaited<ReturnType<typeof ext.discoverFolders>> | null = null;
      try { discovery = await ext.discoverFolders(); } catch { discovery = null; } finally { end(); }
      check();
      if (!discovery) {
        await say(text().importCannotCheck);
        await askChips([{ id: SKIP, label: text().cannotCheckSkip, keywords: ["건너", "skip", "나중", "later", "네", "yes"] }]);
        return "skipped";
      }
      if (discovery.folders.length === 0 || discovery.totalSessions === 0) { await say(text().importNone); return "skipped"; }
      const imported = readImported();
      const rows: FolderRow[] = discovery.folders.map((folder) => ({
        folderKey: folder.folderKey, label: folder.label, sessionCount: folder.sessionCount, lastUsedAt: folder.lastUsedAt, exists: folder.exists, alreadyProject: folder.alreadyProject,
      }));
      const initial = new Set(defaultFolderSelection(rows, imported));
      selectedRef.current = initial;
      setSelected(initial);
      setFolderUi({ rows, totalFolders: discovery.totalFolders, shown: FOLDER_PAGE, imported });
      await say(text().importFound(discovery.totalSessions, discovery.totalFolders, Math.min(FOLDER_PAGE, rows.length)));
      if (discovery.totalFolders > rows.length) await say(text().importCapNote(discovery.totalFolders));
      const answer = await ask("folders", { id: nid(), kind: "folders", answered: null }, folderChoices(lng()));
      if (later(answer)) { await say(text().importSkipped); return "skipped"; }
      const keys = [...selectedRef.current];
      const stop = busyLine(text().importWorking);
      let result: Awaited<ReturnType<typeof ext.importFolders>> | null = null;
      let failure = "";
      try { result = await ext.importFolders({ folderKeys: keys }); } catch (error) { failure = error instanceof Error ? error.message : ""; } finally { stop(); }
      check();
      if (!result) { await say(`${text().importFailedAll}${failure ? ` (${failure})` : ""}`); return "skipped"; }
      const labelOf = new Map(rows.map((row) => [row.folderKey, row.label]));
      const reportRows: ImportRow[] = result.folders.map((row) => ({
        label: row.label || labelOf.get(row.folderKey) || "?", createdProject: row.createdProject, projectId: row.projectId, imported: row.imported, skipped: row.skipped, failed: row.failed, reason: row.reason,
      }));
      const done = readImported();
      for (const row of result.folders) if (row.projectId && (row.imported > 0 || row.skipped > 0)) done.add(row.folderKey);
      writeImported(done);
      const totals = totalsOf(lng(), reportRows);
      outcome.projects += totals.projectsCreated + totals.projectsReused;
      outcome.sessions += totals.sessions;
      await say(...importResultLines(lng(), reportRows));
      return totals.sessions + totals.projectsCreated + totals.projectsReused > 0 ? "done" : "skipped";
    };

    // ── step: optional tools ──
    const toolsStep = async (outcome: Outcome): Promise<"done" | "skipped"> => {
      await say(text().toolsIntro, text().toolsAsk);
      const choice = await askChips([
        { id: "open", label: text().toolsOpen, keywords: ["도구", "고를", "tool", "pick", "yes", "네", "좋아"] },
        laterChoice(lng()),
      ]);
      if (later(choice)) { await say(text().toolsSkipped); return "skipped"; }
      const cardId = nid();
      const result = await new Promise<ToolsCardResult | null>((resolve) => {
        toolsResolveRef.current = resolve;
        push({ id: cardId, kind: "tools", answered: false });
        // Skip stays available while the card waits for the person.
        setPending({ id: cardId, kind: "chips", choices: [laterChoice(lng())], resolve: () => resolve(null) });
      });
      check();
      toolsResolveRef.current = null;
      pendingRef.current = null;
      setHasPending(false);
      patch(cardId, { answered: true });
      if (!result) { await say(text().toolsSkipped); return "skipped"; }
      outcome.tools += result.connected;
      if (result.connected > 0) await say(text().toolsDone(result.connected));
      if (result.notes.length > 0) await say(text().toolsNote(result.notes.slice(0, 4).join(" · ")));
      if (result.connected === 0 && result.notes.length === 0) await say(text().toolsSkipped);
      return result.connected > 0 ? "done" : "skipped";
    };

    // ── run ──
    const main = async () => {
      const { plan, settled } = hooksRef.current;
      let step: StepId = firstPendingStep(plan, settled);
      if (hooksRef.current.persistPhase) {
        let saved: string | null = null;
        try { saved = window.localStorage.getItem(PHASE_KEY); } catch { /* ignore */ }
        const resumed = stepFromPhase(saved);
        if (plan.includes(resumed) && !settled.has(resumed)) step = resumed;
      }
      const outcome = emptyOutcome();
      setItems([]);
      setFolderUi(null);
      if (plan[0] === "greeting" && step !== "greeting") await say(text().resumed);
      while (step !== "done") {
        savePhase(step);
        let result: "done" | "skipped" | void = undefined;
        if (step === "greeting") await greetingStep();
        else if (step === "plan") result = await planStep(outcome);
        else if (step === "name") result = await nameStep(outcome);
        else if (step === "browser") result = await browserStep(outcome);
        else if (step === "connect") result = await connectStep(outcome);
        else if (step === "preferences") result = await preferencesStep();
        else if (step === "import") result = await importStep(outcome);
        else if (step === "mailbox") result = await mailboxStep(outcome);
        else if (step === "tools") result = await toolsStep(outcome);
        check();
        if (result) hooksRef.current.onStepDone(step, result);
        step = nextStep(step, hooksRef.current.plan);
        while (step !== "done" && hooksRef.current.settled.has(step)) step = nextStep(step, hooksRef.current.plan);
      }
      await say(text().doneAsk, summaryLine(lng(), outcome));
      const startChoices: ChoiceDef[] = [{ id: "start", label: text().doneStart, keywords: ["시작", "start", "go", "네", "yes", "done", "끝"] }];
      await ask("done", { id: nid(), kind: "chips", choices: startChoices, answered: null }, startChoices);
      hooksRef.current.onFinish();
    };

    main().catch((error) => {
      if (error instanceof Cancelled) return;
      // A bug in the script must not leave a dead screen: say so and offer the exit.
      setTyping(false);
      setBusy(false);
      push({ id: nid(), kind: "bot", text: langRef.current === "ko" ? "문제가 생겼어요. 나중에 다시 시도해 주세요." : "Something went wrong. Please try again later." });
    });
  };

  // Start when the chat mounts; the caller unmounts it to close it.
  useEffect(() => {
    pendingRef.current = null;
    setHasPending(false);
    setBusy(false);
    setTyping(false);
    startScript();
    window.setTimeout(() => inputRef.current?.focus(), 50);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── answering ──
  const pushUser = (text: string) => setItems((current) => [...current, { id: nid(), kind: "user", text }]);

  /** The first answer wins: the pending slot is cleared synchronously, so a double click cannot answer twice. */
  const answer = (choiceId: string, echo?: string) => {
    const pending = pendingRef.current;
    if (!pending) return;
    if (pending.kind === "folders" && choiceId === "import" && selectedRef.current.size === 0) {
      pushUser(echo ?? (ko ? "가져올게요" : "Import them"));
      setItems((current) => [...current, { id: nid(), kind: "bot", text: c.importPickNote }]);
      return;
    }
    if (pending.kind === "folders" && choiceId === "pick") {
      pushUser(echo ?? (ko ? "고를게요" : "Let me choose"));
      selectedRef.current = new Set();
      setSelected(new Set());
      setItems((current) => [...current, { id: nid(), kind: "bot", text: c.importPickNote }]);
      return;
    }
    pendingRef.current = null;
    setHasPending(false);
    setActiveId(null);
    const choice = pending.choices.find((candidate) => candidate.id === choiceId);
    const label = echo ?? choice?.label ?? (choiceId === SKIP ? c.skip : choiceId);
    patch(pending.id, { answered: choiceId } as Partial<Item>);
    pushUser(label);
    if (toolsResolveRef.current && (choiceId === SKIP || choiceId === CONNECT_IDS.later)) toolsResolveRef.current(null);
    pending.resolve(choiceId);
  };

  const submitDraft = (event: FormEvent) => {
    event.preventDefault();
    const value = draft.trim();
    if (!value) return;
    const pending = pendingRef.current;
    if (!pending || busy) return;
    setDraft("");
    // The name question: what is typed IS the answer (only "later" words are read as a choice).
    if (pending.kind === "name") { answer(value, value); return; }
    const match = matchChoice(value, pending.choices);
    // The preferences card: anything that is not "save" or "later" is a line the person wants added to the tone field.
    if (!match && pending.kind === "prefs") {
      pushUser(value);
      const line = value.slice(0, 200);
      const next = { ...prefsRef.current, tone: [...fieldLines(prefsRef.current.tone), line].join("\n") };
      prefsRef.current = next;
      setPrefs(next);
      setItems((current) => [...current, { id: nid(), kind: "bot", text: c.prefsAdded(line) }]);
      return;
    }
    if (!match) {
      pushUser(value);
      setItems((current) => [...current, { id: nid(), kind: "bot", text: c.pickFromButtons }]);
      return;
    }
    answer(match.id, value);
  };

  const skip = () => {
    if (busy || !pendingRef.current) return;
    answer(SKIP);
  };

  const toggleFolder = (key: string) => {
    if (!pendingRef.current || pendingRef.current.kind !== "folders") return;
    const next = new Set(selectedRef.current);
    if (next.has(key)) next.delete(key); else next.add(key);
    selectedRef.current = next;
    setSelected(next);
  };

  const renderChips = (choices: ChoiceDef[], answered: string | null, id: number) => (
    <div className={styles.chips} role="group">
      {choices.map((choice) => (
        <button
          key={choice.id}
          type="button"
          className={choice.primary ? styles.chipPrimary : styles.chip}
          data-picked={answered === choice.id}
          disabled={answered !== null || activeId !== id || busy}
          onClick={() => answer(choice.id)}
        >
          {choice.label}
          {choice.primary && <em>{ko ? "추천" : "Recommended"}</em>}
        </button>
      ))}
    </div>
  );

  const renderPrefs = (item: Extract<Item, { kind: "prefs" }>) => {
    const active = item.answered === null && activeId === item.id && !busy;
    const toneLines = fieldLines(prefs.tone);
    const pillPhrases = new Set(FIRST_RUN_PILLS.map((pill) => pillText(pill, ko)));
    const custom = toneLines.filter((line) => !pillPhrases.has(line));
    const group = (field: "tone" | "rule", label: string) => (
      <div className={styles.prefGroup}>
        <span className={styles.prefLabel}>{label}</span>
        <div className={styles.chips} role="group" aria-label={label}>
          {FIRST_RUN_PILLS.filter((pill) => pill.field === field).map((pill) => {
            const phrase = pillText(pill, ko);
            const on = fieldLines(field === "tone" ? prefs.tone : prefs.rule).includes(phrase);
            return (
              <button key={pill.id} type="button" className={styles.chip} data-picked={on} aria-pressed={on} disabled={!active}
                onClick={() => setPrefs((current) => (field === "tone" ? { ...current, tone: togglePillInField(current.tone, phrase) } : { ...current, rule: togglePillInField(current.rule, phrase) }))}>
                {phrase}
              </button>
            );
          })}
          {field === "tone" && custom.map((line) => (
            <button key={line} type="button" className={styles.chip} data-picked="true" aria-pressed="true" disabled={!active}
              onClick={() => setPrefs((current) => ({ ...current, tone: togglePillInField(current.tone, line) }))}>{line}</button>
          ))}
        </div>
      </div>
    );
    return (
      <div className={styles.card} role="group" aria-label={c.prefsCardTitle}>
        <strong>{c.prefsCardTitle}</strong>
        <p className={styles.cardNote}>{c.prefsCardHint}</p>
        {group("tone", c.prefsToneLabel)}
        {group("rule", c.prefsRuleLabel)}
        <div className={styles.cardActions}>
          <button type="button" className={styles.chipPrimary} data-picked={item.answered === "save"} disabled={!active} onClick={() => answer("save")}>{c.prefsSave}</button>
          <button type="button" className={styles.chip} data-picked={item.answered === CONNECT_IDS.later} disabled={!active} onClick={() => answer(CONNECT_IDS.later)}>{ko ? "나중에 할게요" : "Maybe later"}</button>
        </div>
      </div>
    );
  };

  const renderFolders = (item: Extract<Item, { kind: "folders" }>) => {
    if (!folderUi) return null;
    const active = item.answered === null && activeId === item.id && !busy;
    const visible = folderUi.rows.slice(0, folderUi.shown);
    const left = folderUi.rows.length - visible.length;
    const choices = folderChoices(lang);
    return (
      <div className={styles.card} role="group" aria-label={c.importCardTitle(selected.size)}>
        <strong>{c.importCardTitle(selected.size)}</strong>
        <p className={styles.cardNote}>{c.importCardHint}</p>
        <ul className={styles.folderList}>
          {visible.map((folder) => {
            const done = folderUi.imported.has(folder.folderKey);
            const disabled = !active || !folder.exists || done;
            const status = !folder.exists ? c.importMissing : done ? c.importAlready : null;
            return (
              <li key={folder.folderKey}>
                <label data-disabled={disabled}>
                  <input type="checkbox" checked={selected.has(folder.folderKey)} disabled={disabled} onChange={() => toggleFolder(folder.folderKey)} />
                  <span className={styles.folderName}>{folder.label}</span>
                  <span className={styles.folderMeta}>{status ?? `${c.importSessions(folder.sessionCount)} · ${relativeTime(lang, folder.lastUsedAt)}`}</span>
                </label>
              </li>
            );
          })}
        </ul>
        {left > 0 && (
          <button type="button" className={styles.moreButton} disabled={!active} onClick={() => setFolderUi({ ...folderUi, shown: folderUi.shown + FOLDER_PAGE })}>
            {c.importMore(left)}
          </button>
        )}
        <div className={styles.cardActions}>
          {choices.map((choice) => (
            <button
              key={choice.id}
              type="button"
              className={choice.id === "import" ? styles.chipPrimary : styles.chip}
              data-picked={item.answered === choice.id}
              disabled={!active || (choice.id === "import" && selected.size === 0)}
              onClick={() => answer(choice.id)}
            >
              {choice.id === "import" && selected.size > 0 ? (ko ? `${selected.size}개 가져올게요` : `Import ${selected.size}`) : choice.label}
            </button>
          ))}
        </div>
      </div>
    );
  };

  const renderPlan = (item: Extract<Item, { kind: "plan" }>) => {
    const active = item.answered === null && activeId === item.id && !busy;
    const pc = planCopy(lang);
    const chosen = item.plans.find((candidate) => candidate.id === planSel) ?? item.plans[0];
    if (!chosen) return null;
    return (
      <div className={styles.card} role="group" aria-label={pc.titleChoose} data-onboarding-plan-card>
        <OnboardingPlanCard
          locale={lang}
          paid={item.plans}
          hasFree={item.hasFree}
          trial={item.trial}
          selected={chosen.id}
          active={active}
          onSelect={(planId) => { if (!active) return; planSelRef.current = planId; setPlanSel(planId); }}
        />
        <p className={styles.cardNote} data-paywall-summary>{priceSummary(lang, chosen, item.trial)}</p>
        <div className={styles.cardActions}>
          <button type="button" className={styles.chipPrimary} data-picked={item.answered === PLAN_IDS.buy} disabled={!active} data-paywall-action="buy"
            onClick={() => answer(PLAN_IDS.buy, buyLabel(lang, chosen, item.trial))}>{buyLabel(lang, chosen, item.trial)}</button>
          <button type="button" className={styles.chip} data-picked={item.answered === PLAN_IDS.free} disabled={!active} data-paywall-action="free"
            onClick={() => answer(PLAN_IDS.free)}>{pc.ctaFree}</button>
        </div>
      </div>
    );
  };

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label={c.title}>
      <section className={styles.panel}>
        <header className={styles.header}>
          <div className={styles.brand}><strong>Agentlas</strong><span>{c.title}</span></div>
          <button className={styles.close} type="button" onClick={dismiss} aria-label={c.later} title={c.later}><IconClose size={16} /></button>
        </header>
        <div className={styles.scroll}>
          <div className={styles.thread} role="log" aria-live="polite">
            {items.map((item) => {
              switch (item.kind) {
                case "bot": return <div key={item.id} className={styles.bot}>{item.text}</div>;
                case "user": return <div key={item.id} className={styles.user}>{item.text}</div>;
                case "chips": return <div key={item.id} className={styles.row}>{renderChips(item.choices, item.answered, item.id)}</div>;
                case "approval": return (
                  <div key={item.id} className={styles.card} role="group" aria-label={item.title}>
                    <strong>{item.title}</strong>
                    <p className={styles.cardNote}>{item.body}</p>
                    {item.steps && item.steps.length > 0 && <ul className={styles.cardSteps}>{item.steps.map((line) => <li key={line}>{line}</li>)}</ul>}
                    {item.details && item.details.length > 0 && (
                      <details className={styles.cardDetails}>
                        <summary>{item.detailsLabel}</summary>
                        <pre>{item.details.join("\n")}</pre>
                      </details>
                    )}
                    {renderChips(item.choices, item.answered, item.id)}
                  </div>
                );
                case "folders": return <div key={item.id} className={styles.row}>{renderFolders(item)}</div>;
                case "prefs": return <div key={item.id} className={styles.row}>{renderPrefs(item)}</div>;
                case "plan": return <div key={item.id} className={styles.row}>{renderPlan(item)}</div>;
                case "tools": return item.answered ? null : (
                  <div key={item.id} className={styles.row}>
                    <OnboardingToolsCard ko={ko} onBusy={setBusy} onResult={(result) => toolsResolveRef.current?.(result)} />
                  </div>
                );
                case "busy": return item.live ? (
                  <div key={item.id} className={styles.busy} role="status"><span className={styles.spinner} aria-hidden="true" />{item.text}</div>
                ) : null;
                default: return null;
              }
            })}
            {typing && <div className={styles.typing} aria-label="..."><i /><i /><i /></div>}
            <div ref={endRef} />
          </div>
        </div>
        <form className={styles.composer} onSubmit={submitDraft}>
          <input
            ref={inputRef}
            className={styles.input}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={c.inputPlaceholder}
            aria-label={c.inputPlaceholder}
            disabled={!hasPending || busy}
            autoComplete="off"
            spellCheck={false}
          />
          <button className={styles.send} type="submit" disabled={!hasPending || busy || !draft.trim()} aria-label={ko ? "보내기" : "Send"}><IconSend size={16} /></button>
          <button className={styles.skip} type="button" onClick={skip} disabled={!hasPending || busy}>{c.skip}</button>
        </form>
      </section>
      {importOpen && (
        <CredentialImportDialog
          ko={ko}
          consentGiven
          onClose={() => importOpen.resolve(null)}
          onDone={(message) => importOpen.resolve(message || (ko ? "가져오기를 마쳤어요." : "Import finished."))}
        />
      )}
    </div>
  );
}

const NO_RECEIPTS: ReadonlySet<StepId> = new Set();

/**
 * The Work "처음 사용 안내" pill. While first run is still unfinished it hands over to the first-run chat (same chat,
 * receipts kept). Once first run is finished it opens the same chat at the existing-work step: import, tools, done.
 */
export function OnboardingChat({ onVisibilityChange }: { onVisibilityChange?: (visible: boolean) => void }) {
  const { locale } = useT();
  const [open, setOpen] = useState(false);
  const [offerTour, setOfferTour] = useState(false);

  useEffect(() => {
    let seen = false;
    try { seen = window.localStorage.getItem(STORAGE_KEY) === "1"; } catch { /* private mode */ }
    if (!seen) setOfferTour(true);
  }, []);
  useEffect(() => onVisibilityChange?.(open), [onVisibilityChange, open]);

  const finish = useCallback(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, "1");
      window.localStorage.removeItem(PHASE_KEY);
    } catch { /* ignore */ }
    setOpen(false);
    setOfferTour(false);
  }, []);

  const start = async () => {
    let fingerprint: string | undefined;
    try { fingerprint = (await ipc()?.auth.getSession())?.accountFingerprint; } catch { /* anonymous scope */ }
    const record = readFirstRunRecord(window.localStorage, fingerprint);
    if (record && record.audience === "new" && !record.completedAt) {
      window.dispatchEvent(new Event(FIRST_RUN_RESUME_EVENT));
      return;
    }
    setOpen(true);
  };

  if (!open) {
    return offerTour ? (
      <button
        type="button"
        onClick={() => void start()}
        style={{ position: "fixed", top: 3, right: 20, zIndex: 30, height: 22, padding: "0 10px", border: "1px solid var(--paper-edge)", borderRadius: 11, background: "var(--paper)", color: "var(--ink-soft)", fontSize: 12, fontWeight: 400, cursor: "pointer", WebkitAppRegion: "no-drag" } as CSSProperties}
      >
        {onboardingCopy(locale === "ko" ? "ko" : "en").title}
      </button>
    ) : null;
  }
  return (
    <OnboardingChatCore
      plan={WORK_PLAN}
      settled={NO_RECEIPTS}
      persistPhase
      onStepDone={() => undefined}
      onFinish={finish}
      onDismiss={() => setOpen(false)}
    />
  );
}
