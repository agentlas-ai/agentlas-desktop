"use client";

/*
 * Desktop first-run onboarding, screens 02–08 (2026-09-25 redesign).
 * Plan: docs/2026-09-25-onboarding-redesign/PLAN.md.
 *
 *   02 name → 03 Chrome → 04 AI (+05 login guide popup, +06 Free·Pro popup) →
 *   07 personality/tone → 08 mailbox → One home.
 *
 * Each step writes to an existing store and re-reads it before it counts as done:
 *   name/prefs → One profile (displayName, profileContext, operatingPrinciples)
 *   Chrome     → CredentialImportDialog (consent ≠ import ≠ sign-in kept); the screen states what connecting does,
 *                the dialog starts with that consent given (no separate checkbox on the screen, F-D13)
 *   AI         → chip grid (components/connect/RuntimeConnect): green only after a live
 *                auth probe; small "연결" → step popup (확인·설치·로그인·확인·완료);
 *                Agentlas → "Upgrade" (plan picker); the black button is always "다음으로".
 *   Pro        → the app-wide plan picker (PlanPickerHost); checkout is asked only after Upgrade
 *   mailbox    → agentMail.status() → shared/agent-mail-offer.ts: sign-in / not open yet /
 *                plan picker / choose address / preparing / active (address + allowance) /
 *                error + retry. The address is shown only after status() returns it.
 *
 * Research (owner rule: look before building):
 *   - Apple HIG, Onboarding: keep it fast and optional; ask for access in context,
 *     when its benefit can be shown — so Chrome/AI are skippable and explained.
 *   - Linear's first run: one idea per screen, a visible skip on each.
 *   - Raycast: skipped setup stays reachable later ("Show Onboarding") — here via
 *     Settings → "Run first-time setup again".
 */
import { useDismissibleLayer } from "@/lib/use-dismissible-layer";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ipc } from "@/lib/ipc";
import { IconUser, IconMonitor, IconCpu, IconSettings, IconAtSign } from "@/components/Icon";
import { FirstRunAlreadyHere, useAlreadyHere } from "@/components/first-run/FirstRunAlreadyHere";
import { useT } from "@/lib/i18n";
import type { AuthSession, HubCreditBalance, OneProfile, RuntimeStatus } from "@/lib/types";
import type { AgentMailStatus } from "@shared/agent-mail";
import { openPricing } from "@/components/UpgradeCta";
import { PLAN_CHANGED_EVENT } from "@/lib/plan-picker";
import { agentMailOffer } from "@shared/agent-mail-offer";
import { agentlasServingReady, firstRunLocalModelReady } from "@shared/runtime-connect";
import { CredentialImportDialog } from "@/components/connect/CredentialImportDialog";
import { ChipGrid, ConnectChip, RUNTIME_CHIPS, RuntimeChip, RuntimeConnectPopup, connectCopy, useRuntimeAuth, type RuntimeChipSpec } from "@/components/connect/RuntimeConnect";
import {
  FIRST_RUN_OPEN_EVENT,
  FIRST_RUN_RESUME_EVENT,
  FIRST_RUN_STEPS,
  classifyAudience,
  newFirstRunRecord,
  readFirstRunRecord,
  recordCompleted,
  recordStep,
  resumeStep,
  shouldAutoOpen,
  writeFirstRunRecord,
  type FirstRunOutcome,
  type FirstRunRecord,
  type FirstRunStep,
} from "@/lib/first-run-state";
import { setOnePersonaName } from "@/lib/one-persona-name";
import { nameSaveAllowed, nextNameInput } from "@shared/one-agent-name";
import { AgentMailOfferCard } from "@/components/one/mail/AgentMailOfferCard";
import { mailErrorText } from "@/components/one/mail/mailErrorText";
import { FIRST_RUN_NAME_SUGGESTIONS, FIRST_RUN_PILLS, fieldLines, joinNames, objectParticle, pillText, togglePillInField, withIyo } from "@/lib/first-run-copy";
import styles from "./FirstRun.module.css";
import { FirstRunChat } from "@/components/onboarding/FirstRunChat";
import { Select } from "@/components/Select";

const LEGACY_WORK_TOUR_KEY = "agentlas.work.firstRunOnboarding.v3";
// Allow the native store's 15-second busy timeout to finish before offering a retry.
const FIRST_RUN_CHECK_TIMEOUT_MS = 20_000;
/** Same bounds as shared/one-profile.ts validation (profileContext ≤4000, principle ≤500, ≤128 principles). */
const PROFILE_CONTEXT_MAX = 4_000;
const PRINCIPLE_MAX = 500;
const PRINCIPLES_MAX = 128;

/** Decide whether this account sees the flow, and keep that decision. */
async function loadOrClassify(accountFingerprint: string | undefined): Promise<{ record: FirstRunRecord; created: boolean }> {
  const existing = readFirstRunRecord(window.localStorage, accountFingerprint);
  if (existing) return { record: existing, created: false };
  const api = ipc();
  let legacyWorkTourSeen = false;
  try { legacyWorkTourSeen = window.localStorage.getItem(LEGACY_WORK_TOUR_KEY) === "1"; } catch { /* storage optional */ }
  const [profile, origin, chats, projects] = await Promise.all([
    api?.oneProfile?.get().catch(() => null) ?? null,
    api?.oneProfile?.origin?.().catch(() => null) ?? null,
    api?.chats?.listRecent(1).catch(() => null) ?? null,
    api?.projects?.list().catch(() => null) ?? null,
  ]);
  const created = profile ? Date.parse(profile.createdAt) : NaN;
  const audience = classifyAudience({
    legacyWorkTourSeen,
    profileCustomized: Boolean(profile && (profile.displayName !== "One" || profile.profileContext || profile.operatingPrinciples.length > 0)),
    profileAgeMs: Number.isFinite(created) ? Date.now() - created : null,
    chatCount: chats ? chats.length : null,
    projectCount: projects ? projects.length : null,
  });
  // 계정 하나 = One 하나: 이 기계에서 처음 One 을 갖는 계정은 다른 계정의 대화·프로젝트가
  // 있어도 첫 설정을 본다(자기 One 을 아직 꾸민 적이 없을 때만).
  const profileCustomized = Boolean(profile && (profile.displayName !== "One" || profile.profileContext || profile.operatingPrinciples.length > 0));
  const record = newFirstRunRecord(origin === "fresh" && !profileCustomized ? "new" : audience);
  return { record, created: true };
}

/**
 * Sits between AuthGate and the app. While the flow is open the app is not
 * mounted behind it, so focus cannot wander into a hidden page.
 */
export function FirstRunGate({ session, children }: { session: AuthSession; children: React.ReactNode }) {
  const fingerprint = session.accountFingerprint;
  const [record, setRecord] = useState<FirstRunRecord | null>(null);
  const [open, setOpen] = useState(false);
  const [checked, setChecked] = useState(false);
  const [checkedFingerprint, setCheckedFingerprint] = useState<string | undefined>();
  const [checkTimedOut, setCheckTimedOut] = useState(false);
  const [checkAttempt, setCheckAttempt] = useState(0);
  const checkEpoch = useRef(0);
  const currentFingerprint = useRef(fingerprint);
  currentFingerprint.current = fingerprint;
  const { locale } = useT();
  // Finishing navigates to the personal agent (/one?personal=1) first and unmounts the flow only once the route is
  // there. Closing first would mount "/" whose redirect sent people elsewhere
  // (real run 2026-09-25 landed on /dashboard).
  const [leavingTo, setLeavingTo] = useState<string | null>(null);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!leavingTo) return;
    // usePathname() has no query string, so compare the path part of a target such as "/one?personal=1".
    if (pathname?.startsWith(leavingTo.split("?")[0])) { setOpen(false); setLeavingTo(null); return; }
    router.replace(leavingTo);
  }, [leavingTo, pathname, router]);

  useEffect(() => {
    let alive = true;
    const epoch = ++checkEpoch.current;
    const ownsCheck = () => alive && checkEpoch.current === epoch && currentFingerprint.current === fingerprint;
    // Account switch: never show the previous account's record/step while the new one loads.
    setChecked(false);
    setCheckTimedOut(false);
    setRecord(null);
    setOpen(false);
    const timeout = window.setTimeout(() => {
      if (ownsCheck()) setCheckTimedOut(true);
    }, FIRST_RUN_CHECK_TIMEOUT_MS);
    void loadOrClassify(fingerprint)
      .then(({ record, created }) => {
        if (!ownsCheck()) return;
        // An abandoned attempt must not persist a classification for a prior account.
        // Another window or an explicit Settings action may have saved progress meanwhile.
        const next = created ? readFirstRunRecord(window.localStorage, fingerprint) ?? record : record;
        if (created && next === record) writeFirstRunRecord(window.localStorage, fingerprint, next);
        setRecord(next);
        setOpen(shouldAutoOpen(next));
        setCheckedFingerprint(fingerprint);
        setChecked(true);
      })
      .catch(() => { if (ownsCheck()) setCheckTimedOut(true); })
      .finally(() => {
        window.clearTimeout(timeout);
      });
    return () => { alive = false; window.clearTimeout(timeout); };
  }, [fingerprint, checkAttempt]);

  // Settings → "Run first-time setup again": open from the first step, keep old receipts.
  useEffect(() => {
    const onOpen = () => {
      const current = readFirstRunRecord(window.localStorage, fingerprint) ?? newFirstRunRecord("existing");
      const reopened: FirstRunRecord = { ...current, steps: {}, completedAt: null };
      writeFirstRunRecord(window.localStorage, fingerprint, reopened);
      setRecord(reopened);
      setOpen(true);
    };
    // The Work "처음 사용 안내" pill while first run is unfinished: reopen where it stopped, receipts kept.
    const onResume = () => {
      const current = readFirstRunRecord(window.localStorage, fingerprint);
      if (current && !current.completedAt) { setRecord(current); setOpen(true); }
    };
    window.addEventListener(FIRST_RUN_OPEN_EVENT, onOpen);
    window.addEventListener(FIRST_RUN_RESUME_EVENT, onResume);
    return () => { window.removeEventListener(FIRST_RUN_OPEN_EVENT, onOpen); window.removeEventListener(FIRST_RUN_RESUME_EVENT, onResume); };
  }, [fingerprint]);

  if (!checked || checkedFingerprint !== fingerprint) {
    const ko = locale === "ko";
    return (
      <div role="status" aria-live="polite" style={{
        position: "fixed", inset: 0, background: "var(--black)", color: "var(--white-soft)",
        display: "grid", placeItems: "center", textAlign: "center", padding: 24,
      }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 8 }}>
            {checkTimedOut
              ? (ko ? "첫 설정을 확인하지 못했어요." : "Your setup could not be checked.")
              : (ko ? "첫 설정을 준비하고 있어요." : "Preparing your setup.")}
          </div>
          <div style={{ fontSize: 13, color: "rgba(238,245,242,0.72)", lineHeight: 1.5 }}>
            {checkTimedOut
              ? (ko ? "다시 시도하거나 설정을 건너뛰고 앱을 열 수 있어요." : "Try again or open the app without setup.")
              : (ko ? "잠시만 기다려 주세요." : "Please wait a moment.")}
          </div>
          {checkTimedOut && <div style={{ display: "flex", justifyContent: "center", flexWrap: "wrap", gap: 8 }}><button type="button" onClick={() => {
            // Invalidate synchronously so a late response cannot win the next attempt.
            checkEpoch.current += 1;
            setCheckTimedOut(false);
            setCheckAttempt((value) => value + 1);
          }} style={{
            minHeight: 44, marginTop: 16, padding: "8px 16px",
            border: "1px solid currentColor", borderRadius: 8,
            background: "transparent", color: "inherit", cursor: "pointer",
          }}>{ko ? "다시 시도" : "Try again"}</button><button type="button" onClick={() => {
            // This session only: do not store an unverified audience or completion.
            checkEpoch.current += 1;
            setRecord(null);
            setOpen(false);
            setCheckedFingerprint(fingerprint);
            setChecked(true);
          }} style={{
            minHeight: 44, marginTop: 16, padding: "8px 16px",
            border: "1px solid currentColor", borderRadius: 8,
            background: "transparent", color: "inherit", cursor: "pointer",
          }}>{ko ? "설정 건너뛰고 앱 열기" : "Open app without setup"}</button></div>}
        </div>
      </div>
    );
  }
  return open && record ? (
    <FirstRunChat
      key={fingerprint ?? "anonymous"}
      fingerprint={fingerprint}
      record={record}
      onRecord={setRecord}
      onClose={(target) => { if (target) setLeavingTo(target); else setOpen(false); }}
    />
  ) : <>{children}</>;
}

type Copy = ReturnType<typeof makeCopy>;

function makeCopy(ko: boolean, name: string) {
  return ko ? {
    back: "이전", next: "다음", skip: "건너뛰기", saving: "저장하는 중…", checking: "확인하는 중…",
    nameTitle: "에이전트 이름을 정해 주세요.", nameSub: "이 이름으로 불리게 됩니다.",
    nameLabel: "에이전트 이름", nameLimit: "최대 12자", namePlaceholder: "예: 루나", namePreview: (n: string) => `안녕하세요, ${withIyo(n)}.`, namePreviewEmpty: "이름을 적으면 여기에서 첫인사를 미리 볼 수 있어요.",
    browserTitle: "Chrome을 연결할까요?", browserSub: "에이전트가 로그인된 서비스를 쓰며 일하기 쉬워져요.",
    chromeName: "Google Chrome", chromeSub: "Chrome 프로필에서 가져올 사이트 선택",
    browserNote: "연결하면 고른 Chrome 프로필의 로그인 상태를 에이전트 전용 브라우저로 가져옵니다.",
    connectChrome: "Chrome 연결",
    chipNone: "연결 전", chipImported: "가져옴",
    aiTitle: "어떤 AI를 쓰세요?", aiSub: "로그인된 AI는 연결됨으로 표시돼요.",
    aiFound: (names: string) => `이 데스크탑에서 ${names}${objectParticle(names)} 찾아 연결했어요.`,
    aiCaption: "로그인 상태를 확인한 뒤에만 연결됨으로 표시돼요.",
    aiNeedOne: "작업을 맡기려면 AI가 하나 이상 필요해요.",
    localName: "로컬 모델", localSub: "이 기기에서 실행", localNone: "찾은 모델 없음", localHint: "로컬 모델 화면에서 받을 수 있어요.",
    agentlasName: "Agentlas", agentlasSub: "매주 무료로 시작, 이후 크레딧", agentlasFree: "로그인 필요",
    prefTitle: "에이전트가 지켜야 할 원칙이 있나요?", prefSub: "성격과 말투를 적어 주세요. 선택 사항이에요.",
    prefLabel: "성격과 말투 · 선택", prefPlaceholder: "예: 짧고 차분하게, 근거를 먼저 보여줘.",
    principleLabel: "꼭 지켜야 할 원칙 · 한 줄에 하나", principlePlaceholder: "예: 외부로 보내기 전에 꼭 물어봐.",
    mailTitle: "에이전트에게 메일함을 줄까요?", mailSub: "에이전트만 쓰는 고유한 메일 주소예요.",
    mailName: "에이전트 전용 메일", mailChecking: "확인 중…", mailAvailable: "쓸 수 있음", mailSkip: "메일함 없이 가기",
    mailCreate: `메일함 만들고 ${name}에게 가기`,
    finish: `${name}에게 가기`, stepsLabel: "진행 단계",
    saveFailed: "저장하지 못했어요. 다시 시도해 주세요.",
  } : {
    back: "Back", next: "Next", skip: "Skip", saving: "Saving…", checking: "Checking…",
    nameTitle: "Name your agent.", nameSub: "Your agent goes by this name.",
    nameLabel: "Agent name", nameLimit: "Up to 12 characters", namePlaceholder: "e.g. Luna", namePreview: (n: string) => `Hi, I'm ${n}.`, namePreviewEmpty: "Type a name to preview its greeting here.",
    browserTitle: "Connect Chrome?", browserSub: "Your agent can work in the services you're already signed in to.",
    chromeName: "Google Chrome", chromeSub: "Pick the sites to bring over from a Chrome profile on this computer.",
    browserNote: "Connecting copies the sign-in sessions of the Chrome profile you pick into the agent's own browser.",
    connectChrome: "Connect Chrome",
    chipNone: "Not connected", chipImported: "Imported",
    aiTitle: "Which AI do you use?", aiSub: "AI you're already signed in to shows as Connected. Connect the ones you need, one at a time.",
    aiFound: (names: string) => `${names} ${names.includes(" and ") || names.includes(",") ? "were" : "was"} found on this computer and connected. Tap any other to add it.`,
    aiCaption: "Connected appears only after we actually ask the AI whether you're signed in.",
    aiNeedOne: "You need at least one AI to run work. You can skip now and connect anytime in Settings.",
    localName: "Local models", localSub: "Runs on this computer", localNone: "No models found", localHint: "Get local models from the Local models screen in the app.",
    agentlasName: "Agentlas", agentlasSub: "Free every week, then credits", agentlasFree: "Sign in",
    prefTitle: "Anything your agent should keep in mind?", prefSub: "Describe the personality and tone you like. You can leave it blank.",
    prefLabel: "Personality and tone · optional", prefPlaceholder: "e.g. Short and calm. Show the evidence first.",
    principleLabel: "Must-keep principles · one per line", principlePlaceholder: "e.g. Always ask before sending anything out.",
    mailTitle: "Give your agent a mailbox?", mailSub: "A unique email address only your agent uses.",
    mailName: "Agent mailbox", mailChecking: "Checking…", mailAvailable: "Available", mailSkip: "Go without a mailbox",
    mailCreate: `Create it and go to ${name}`,
    finish: `Go to ${name}`, stepsLabel: "Progress",
    saveFailed: "Could not save. Please try again.",
  };
}

export function FirstRunOnboarding({
  fingerprint,
  record,
  onRecord,
  onClose,
}: {
  fingerprint: string | undefined;
  record: FirstRunRecord;
  onRecord: (record: FirstRunRecord) => void;
  onClose: (navigateTo?: string) => void;
}) {
  const { locale } = useT();
  const ko = locale === "ko";
  const api = ipc();

  const [step, setStep] = useState<FirstRunStep>(() => resumeStep(record) ?? "mailbox");
  const [profile, setProfile] = useState<OneProfile | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Chrome
  const [importOpen, setImportOpen] = useState(false);
  const [importSummary, setImportSummary] = useState<string | null>(null);

  // AI — 칩 하나 = 연결할 것 하나. 초록은 살아 있는 확인(runtime.probeAuth) 뒤에만.
  const [runtimes, setRuntimes] = useState<RuntimeStatus[] | null>(null);
  const [credits, setCredits] = useState<HubCreditBalance | null | undefined>(undefined);
  const [connectFor, setConnectFor] = useState<RuntimeChipSpec | null>(null);
  const [localNote, setLocalNote] = useState<string | null>(null);
  const [localBusy, setLocalBusy] = useState(false);
  const auth = useRuntimeAuth();

  const rootRef = useRef<HTMLDivElement>(null);
  useDismissibleLayer({ open: !importOpen && connectFor === null, roots: [rootRef], onDismiss: () => onClose() });
  // Reopened from Settings, the page it covered gets its keyboard back where the person left it; a first run has no such place and leaves the focus alone.
  // (Read while rendering: by the first effect the wizard's own first field may already hold the focus.)
  const [opener] = useState<HTMLElement | null>(() => typeof document !== "undefined" && document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null);
  useEffect(() => () => { if (opener) window.requestAnimationFrame(() => { if (opener.isConnected) opener.focus(); }); }, [opener]);

  // Preferences
  const [prefText, setPrefText] = useState("");
  const [principleText, setPrincipleText] = useState("");

  const displayName = (profile?.displayName ?? "").trim() || "One";
  // A profile still on the built-in default name is not shown as a name: the buttons then say "your agent" instead of a fixed word.
  const shownName = displayName === "One" ? (ko ? "개인 에이전트" : "your agent") : displayName;
  const copy: Copy = useMemo(() => makeCopy(ko, shownName), [ko, shownName]);

  const persist = useCallback((next: FirstRunRecord) => {
    writeFirstRunRecord(window.localStorage, fingerprint, next);
    onRecord(next);
  }, [fingerprint, onRecord]);

  const recordRef = useRef(record);
  recordRef.current = record;

  const complete = useCallback((which: FirstRunStep, outcome: FirstRunOutcome) => {
    const next = recordStep(recordRef.current, which, outcome);
    persist(next);
    const index = FIRST_RUN_STEPS.indexOf(which);
    const following = FIRST_RUN_STEPS[index + 1];
    setError(null);
    if (following) setStep(following);
  }, [persist]);

  // Profile (name + prefs share one versioned record).
  const reloadProfile = useCallback(async () => {
    const next = await api?.oneProfile.get();
    if (next) {
      setProfile(next);
      setOnePersonaName(next.displayName);
    }
    return next ?? null;
  }, [api]);

  useEffect(() => {
    void reloadProfile().then((p) => {
      if (!p) return;
      // Fill what can be known (F-D13): a first suggestion for the name; for a profile with nothing saved yet, the two
      // preselected pills' phrases. A profile that already has text keeps exactly that text.
      setName(p.displayName === "One" ? FIRST_RUN_NAME_SUGGESTIONS[0] : p.displayName);
      if (p.profileContext) {
        setPrefText(p.profileContext);
      } else {
        const known = new Set(p.operatingPrinciples.map((x) => x.content.trim()));
        const pick = (field: "tone" | "rule") => FIRST_RUN_PILLS.filter((pill) => pill.field === field && pill.preselected && !known.has(pillText(pill, ko))).map((pill) => pillText(pill, ko)).join("\n");
        setPrefText(pick("tone"));
        setPrincipleText(pick("rule"));
      }
    }).catch(() => undefined);
  }, [reloadProfile]);

  /* ── 02 name ───────────────────────────── */
  const saveName = async () => {
    const clean = name.trim();
    if (!clean || !api) return;
    setBusy(true); setError(null);
    try {
      const current = await api.oneProfile.get();
      if (current.displayName !== clean) {
        await api.oneProfile.update({ expectedVersion: current.version, patch: { displayName: clean } });
      }
      const reread = await reloadProfile();
      if (reread?.displayName !== clean) throw new Error("not saved");
      complete("name", "done");
    } catch {
      setError(copy.saveFailed);
    } finally {
      setBusy(false);
    }
  };

  /* ── 04 AI ───────────────────────────── */
  const refreshAi = useCallback(async (force: boolean) => {
    if (!api) return;
    const [nextRuntimes, nextCredits] = await Promise.all([
      api.runtime.detect(force).catch(() => null),
      api.billing?.getCredits().catch(() => null) ?? null,
    ]);
    if (nextRuntimes) setRuntimes(nextRuntimes);
    setCredits(nextCredits ?? null);
  }, [api]);

  useEffect(() => { if (step === "ai") void refreshAi(false); }, [step, refreshAi]);
  useEffect(() => {
    const onPlan = () => { if (step === "ai") void refreshAi(false); };
    window.addEventListener(PLAN_CHANGED_EVENT, onPlan);
    return () => window.removeEventListener(PLAN_CHANGED_EVENT, onPlan);
  }, [step, refreshAi]);

  const localRuntimes = (runtimes ?? []).filter(firstRunLocalModelReady);
  const apiRuntimes = (runtimes ?? []).filter((r) => r.kind === "byok"
    && r.credentialAccess?.status === "available" && Boolean(r.model?.trim()));
  const plan = credits?.authenticated && credits.plan && credits.plan.toLowerCase() !== "free" ? credits.plan : null;
  const agentlasReady = agentlasServingReady(credits);

  const checkLocal = async () => {
    if (!api) return;
    setLocalBusy(true); setLocalNote(null);
    const detected = await api.runtime.detect(true).catch(() => null);
    if (detected) setRuntimes(detected);
    const found = (detected ?? []).some(firstRunLocalModelReady);
    if (!found) setLocalNote(copy.localHint);
    setLocalBusy(false);
  };

  /* ── 06 plans ───────────────────────────── */
  // The one app-wide paywall ("플랜 선택", PlanPickerHost) — owner 2026-09-29: every
  // "see plans" opens the same modal; checkout availability is asked only after Upgrade.
  const openPlans = () => openPricing("first-run");

  /* ── 07 preferences ───────────────────────────── */
  const savePreferences = async () => {
    if (!api) return;
    const context = prefText.trim().slice(0, PROFILE_CONTEXT_MAX).trim();
    // One normal form for compare, save and re-read: a line over the 500-char cap (or
    // one whose 500th char is a space) used to never match its saved copy, so every
    // retry added a duplicate and still reported "save failed" (pre-mortem 2026-09-26).
    const principles = [...new Set(principleText.split("\n").map((line) => line.trim().slice(0, PRINCIPLE_MAX).trim()).filter(Boolean))];
    let current = await api.oneProfile.get().catch(() => null);
    if (!current) { setError(copy.saveFailed); return; }
    if (!context && principles.length === 0 && !current.profileContext) {
      complete("preferences", "skipped");
      return;
    }
    // Refuse before writing anything, so a list over the cap never saves half of itself.
    const existing = new Set(current.operatingPrinciples.map((p) => p.content.trim()));
    const toAdd = principles.filter((content) => !existing.has(content));
    if (toAdd.length > Math.max(0, PRINCIPLES_MAX - current.operatingPrinciples.length)) { setError(copy.saveFailed); return; }
    setBusy(true); setError(null);
    try {
      if (current.profileContext !== context) {
        current = await api.oneProfile.update({ expectedVersion: current.version, patch: { profileContext: context } });
      }
      for (const content of toAdd) {
        current = await api.oneProfile.addPrinciple({
          expectedVersion: current.version,
          content,
          scope: "personal",
          scopeRef: null,
          // The person typed this into the field labelled "must-keep principles".
          approvedByUser: true,
        });
        existing.add(content);
      }
      const reread = await reloadProfile();
      const contents = new Set(reread?.operatingPrinciples.map((p) => p.content.trim()));
      if (!reread || reread.profileContext !== context || !principles.every((p) => contents.has(p))) {
        throw new Error("not saved");
      }
      setPrincipleText("");
      complete("preferences", context || principles.length > 0 ? "done" : "skipped");
    } catch {
      setError(copy.saveFailed);
    } finally {
      setBusy(false);
    }
  };

  /* ── 08 mailbox ───────────────────────────── */
  // The server owns entitlement and address (agentMail.status). Every machine state gets its
  // own label and next action (AgentMailOfferCard / shared/agent-mail-offer.ts) — the old
  // single "확인 필요" chip covered sign-out, server-not-open, failed read and no IPC alike.
  const [mail, setMail] = useState<AgentMailStatus | null>(null);
  const loadMail = useCallback(async () => {
    const next = await api?.agentMail?.status().catch(() => null);
    setMail(next ?? { ok: false, code: api?.agentMail ? "network" : "unavailable", message: "", status: null });
    return next ?? null;
  }, [api]);
  useEffect(() => { if (step === "mailbox") void loadMail(); }, [step, loadMail]);
  useEffect(() => {
    const onPlan = () => { if (step === "mailbox") void loadMail(); };
    window.addEventListener(PLAN_CHANGED_EVENT, onPlan);
    return () => window.removeEventListener(PLAN_CHANGED_EVENT, onPlan);
  }, [step, loadMail]);
  const mailOffer = agentMailOffer(mail);
  const mailActive = mailOffer.kind === "active";

  // The address the server suggests from the agent's name, checked for availability (F-D13: pre-filled, one press to create).
  // undefined = not read yet, null = no free suggestion (the card's own address picker takes over).
  const [mailSuggest, setMailSuggest] = useState<{ localPart: string; address: string } | null | undefined>(undefined);
  const suggestFor = mailOffer.kind === "choose-address" ? displayName : null;
  useEffect(() => {
    const mailApi = api?.agentMail;
    if (step !== "mailbox" || suggestFor === null || !mailApi?.suggestAddresses || !mailApi.checkAddress) { setMailSuggest(undefined); return; }
    let alive = true;
    void (async () => {
      try {
        const suggested = await mailApi.suggestAddresses(suggestFor);
        const first = suggested.ok ? suggested.suggestions[0] : undefined;
        if (!first) { if (alive) setMailSuggest(null); return; }
        const checked = await mailApi.checkAddress(first.localPart);
        if (alive) setMailSuggest(checked.ok && checked.available ? { localPart: first.localPart, address: first.address } : null);
      } catch { if (alive) setMailSuggest(null); }
    })();
    return () => { alive = false; };
  }, [api, step, suggestFor]);

  const finish = (withMailbox: boolean = mailActive) => {
    const withMail = recordStep(recordRef.current, "mailbox", withMailbox ? "done" : "skipped");
    persist(recordCompleted(withMail));
    onClose("/one?personal=1");
  };
  const createMailboxAndFinish = async () => {
    const mailApi = api?.agentMail;
    if (!mailApi || !mailSuggest || busy) return;
    setBusy(true); setError(null);
    try {
      const res = await mailApi.issue({ displayName, localPart: mailSuggest.localPart });
      if (!res.ok) { setError(mailErrorText(ko ? "ko" : "en", res)); return; }
      finish(true);
    } catch { setError(mailErrorText(ko ? "ko" : "en", { code: "network" })); }
    finally { setBusy(false); }
  };
  const quietSkip: { label: string; onClick: () => void } | null = (() => {
    switch (step) {
      case "browser": return importSummary ? null : { label: copy.skip, onClick: () => complete("browser", "skipped") };
      case "preferences": return { label: copy.skip, onClick: () => complete("preferences", "skipped") };
      case "mailbox": return mailOffer.kind === "choose-address" ? { label: copy.mailSkip, onClick: () => finish(false) } : null;
      default: return null;
    }
  })();

  const goBack = () => {
    const index = FIRST_RUN_STEPS.indexOf(step);
    if (index > 0) { setError(null); setStep(FIRST_RUN_STEPS[index - 1]); }
  };

  // A CLI login popup or a local-model check still running: finishing the AI step now would seed roles from a
  // half-known connection, so Next and Skip wait for it (the step no longer saves API keys itself).
  const apiBusy = Boolean(connectFor) || localBusy;
  const anyAiConnected = RUNTIME_CHIPS.some((spec) => auth.probes[spec.kind]?.state === "signed-in") || localRuntimes.length > 0 || apiRuntimes.length > 0 || agentlasReady;
  // What was connected here becomes the first orchestrator and worker (owner 2026-10-06). The main
  // process reads the same facts itself and leaves roles a person already chose alone; a failed
  // seed must be read back before setup reports that the two roles are ready.
  const finishAi = async () => {
    if (busy || apiBusy) return;
    if (!anyAiConnected) { complete("ai", "skipped"); return; }
    setBusy(true); setError(null);
    try {
      const result = await api?.runtime.seedFirstRunRoles?.();
      if (!result || (!result.seeded && result.reason !== "owner-chosen")) throw new Error("first_run_roles_not_ready");
      complete("ai", "done");
    } catch { setError(ko ? "실행 모델을 배정하지 못했어요. 연결과 모델을 확인하거나 건너뛰어 주세요." : "Could not assign the execution models. Check the connection and model, or skip this step."); }
    finally { setBusy(false); }
  };
  // "Connected" (not "Installed"): a chip is green only after the live sign-in probe, and that is what the person sees as connected.
  const cc = useMemo(() => ({ ...connectCopy(ko), installed: ko ? "연결됨" : "Connected" }), [ko]);

  const primary: { label: string; onClick: () => void; disabled?: boolean } = (() => {
    switch (step) {
      case "name": return { label: busy ? copy.saving : copy.next, onClick: () => void saveName(), disabled: busy || !name.trim() || !nameSaveAllowed(name.trim(), profile?.displayName ?? "") };
      // The dark button is the setup action itself (F-D13): it opens the Chrome import; Skip is the quiet word beside it.
      case "browser": return importSummary
        ? { label: copy.next, onClick: () => complete("browser", "done") }
        : { label: copy.connectChrome, onClick: () => setImportOpen(true) };
      // 오너 2026-09-29: 큰 검정 버튼은 "다음으로" — 연결을 시작하지 않고, 몇 개를 연결했든(0개여도) 넘어간다.
      case "ai": return { label: busy ? copy.saving : copy.next, onClick: () => void finishAi(), disabled: busy || apiBusy };
      case "preferences": return {
        label: busy ? copy.saving : copy.next,
        onClick: () => void savePreferences(),
        disabled: busy,
      };
      case "mailbox": return mailOffer.kind === "choose-address" && mailSuggest !== null
        ? { label: busy ? copy.saving : copy.mailCreate, onClick: () => void createMailboxAndFinish(), disabled: busy || !mailSuggest }
        : { label: copy.finish, onClick: () => finish() };
    }
  })();

  // CLIs the live probe found signed in: they show "Connected" without a press, and the line under the title names them.
  const connectedClis = RUNTIME_CHIPS.filter((spec) => auth.probes[spec.kind]?.state === "signed-in").map((spec) => spec.name);
  const heading = {
    name: [copy.nameTitle, copy.nameSub],
    browser: [copy.browserTitle, copy.browserSub],
    ai: [copy.aiTitle, connectedClis.length > 0 ? copy.aiFound(joinNames(connectedClis, ko)) : copy.aiSub],
    preferences: [copy.prefTitle, copy.prefSub],
    mailbox: [copy.mailTitle, copy.mailSub],
  }[step];

  const stepIndex = FIRST_RUN_STEPS.indexOf(step);
  const popupOpen = importOpen || Boolean(connectFor);
  // A personal agent that already lives on the server is offered first, once (nothing else of the flow has been done yet).
  const alreadyHere = useAlreadyHere(step === "name" && Object.keys(record.steps).length === 0 && !record.completedAt);
  if (alreadyHere.show) return <FirstRunAlreadyHere ko={ko} onNotNow={alreadyHere.notNow} onBrought={() => { persist(recordCompleted(recordRef.current)); onClose("/one?personal=1"); }} />;

  return (
    <div ref={rootRef} className={styles.root} role={popupOpen ? undefined : "dialog"} aria-modal={popupOpen ? undefined : true} aria-labelledby={popupOpen ? undefined : "first-run-title"}>
      <div className={styles.drag}>
        <span className={styles.brand}><img src="/brand/agentlas-one-mark.png" alt="" />Agentlas</span>
      </div>
      <div className={styles.stage} aria-hidden={popupOpen || undefined} inert={popupOpen || undefined}>
        {/* One fixed-height frame per flow, optically centred in .stage: the title stays put
            from step to step instead of each step re-centring at its own height (owner 2026-09-27). */}
        <div className={styles.frame}>
          <header className={styles.head}><span className={styles.stepMark} aria-hidden="true">{step === "name" ? <IconUser size={24}/> : step === "browser" ? <IconMonitor size={24}/> : step === "ai" ? <IconCpu size={24}/> : step === "preferences" ? <IconSettings size={24}/> : <IconAtSign size={24}/>}</span>
            <h1 id="first-run-title">{heading[0]}</h1>
            <p>{heading[1]}</p>
          </header>

          <section className={styles.body}>
            {step === "name" && (
              <>
                <div className={styles.field}>
                  <label htmlFor="first-run-name">{copy.nameLabel}</label>
                  <input
                    id="first-run-name"
                    className={styles.input}
                    value={name}
                    maxLength={64}
                    autoFocus
                    placeholder={copy.namePlaceholder}
                    onChange={(event) => setName((previous) => nextNameInput(previous, event.target.value))}
                    onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing && event.keyCode !== 229 && name.trim() && nameSaveAllowed(name.trim(), profile?.displayName ?? "")) void saveName(); }}
                  />
                  <small data-first-run-name-limit style={{ display: "block", marginTop: 6, color: "var(--muted-deep)", fontSize: 12 }}>{copy.nameLimit}</small>
                </div>
                {/* The placeholder "루나" is an example, not a value: with no name typed the
                    preview used it as if the agent were already called that (QA 2026-09-27). */}
                <div className={styles.preview} aria-live="polite" data-empty={name.trim() ? undefined : "true"}>{name.trim() ? copy.namePreview(name.trim()) : copy.namePreviewEmpty}</div>
                <div className={styles.pills}>
                  {FIRST_RUN_NAME_SUGGESTIONS.map((suggestion) => (
                    <button key={suggestion} type="button" className={styles.pill} data-on={name.trim() === suggestion ? "true" : undefined} aria-pressed={name.trim() === suggestion} onClick={() => setName(suggestion)}>{suggestion}</button>
                  ))}
                </div>
              </>
            )}

            {step === "browser" && (
              <>
                <div className={styles.setupCard}>
                  <img src="/brand/browser/chrome.png" alt="" />
                  <div className={styles.setupCopy}>
                    <strong>{copy.chromeName}</strong>
                    <small>{copy.chromeSub}</small>
                  </div>
                  <span className={styles.chip} data-tone={importSummary ? "ok" : undefined}>
                    {importSummary ? copy.chipImported : copy.chipNone}
                  </span>
                </div>
                <p className={styles.note}>{copy.browserNote}</p>
                {importSummary && <p className={styles.hint} role="status">{importSummary}</p>}
              </>
            )}

            {step === "ai" && (
              <>
                <ChipGrid label={copy.aiTitle} size="tall">
                  {RUNTIME_CHIPS.map((spec) => (
                    <RuntimeChip key={spec.kind} spec={spec} probe={auth.probes[spec.kind]} loaded={auth.loaded} copy={cc} onConnect={setConnectFor} />
                  ))}
                  <ConnectChip
                    logo="/brand/llm/ollama.svg"
                    name={copy.localName}
                    sub={copy.localSub}
                    ready={localRuntimes.length > 0}
                    badge={runtimes === null ? cc.checking : localRuntimes.length > 0 ? cc.installed : copy.localNone}
                    badgeTone={localRuntimes.length > 0 ? "ok" : undefined}
                    facts={localRuntimes.length > 0 ? [localRuntimes.map((r) => r.label ?? r.kind).join(" · ")] : []}
                    busy={localBusy}
                    action={localRuntimes.length > 0 ? undefined : { label: localBusy ? cc.checking : cc.connect, onClick: () => void checkLocal() }}
                  />
                  <ConnectChip
                    logo="/brand/agentlas-one-mark.png"
                    name={copy.agentlasName}
                    sub={copy.agentlasSub}
                    ready={agentlasReady}
                    badge={credits === undefined ? cc.checking : agentlasReady ? cc.available : copy.agentlasFree}
                    badgeTone={agentlasReady ? "ok" : undefined}
                    facts={agentlasReady && plan ? [plan] : []}
                    action={agentlasReady ? undefined : { label: cc.upgrade, onClick: openPlans, variant: "upgrade" }}
                  />
                </ChipGrid>
                {localNote && <p className={styles.hint} role="status">{localNote}</p>}
                <p className={styles.caption}>{anyAiConnected ? copy.aiCaption : copy.aiNeedOne}</p>
              </>
            )}

            {step === "preferences" && (
              <>
                <div className={styles.pills} role="group" aria-label={copy.prefLabel}>
                  {FIRST_RUN_PILLS.map((pill) => {
                    const phrase = pillText(pill, ko);
                    const on = fieldLines(pill.field === "tone" ? prefText : principleText).includes(phrase);
                    return (
                      <button key={pill.id} type="button" className={styles.pill} data-on={on ? "true" : undefined} aria-pressed={on}
                        onClick={() => (pill.field === "tone" ? setPrefText((text) => togglePillInField(text, phrase)) : setPrincipleText((text) => togglePillInField(text, phrase)))}>{phrase}</button>
                    );
                  })}
                </div>
                <div className={styles.field}>
                  <label htmlFor="first-run-pref">{copy.prefLabel}</label>
                  <textarea id="first-run-pref" className={styles.textarea} rows={4} maxLength={4000} value={prefText} placeholder={copy.prefPlaceholder} onChange={(event) => setPrefText(event.target.value)} />
                </div>
                <div className={styles.field}>
                  <label htmlFor="first-run-principles">{copy.principleLabel}</label>
                  <textarea id="first-run-principles" className={styles.textarea} rows={2} value={principleText} placeholder={copy.principlePlaceholder} onChange={(event) => setPrincipleText(event.target.value)} />
                </div>
              </>
            )}

            {step === "mailbox" && (
              <>
                {mailOffer.kind === "choose-address" && mailSuggest !== null ? (
                  <div className={styles.setupCard} data-first-run-mailbox="suggested">
                    <div className={styles.setupCopy}>
                      <strong>{copy.mailName}</strong>
                      <small>{mailSuggest ? mailSuggest.address : copy.mailChecking}</small>
                    </div>
                    <span className={styles.chip} data-tone={mailSuggest ? "ok" : undefined}>{mailSuggest ? copy.mailAvailable : copy.mailChecking}</span>
                  </div>
                ) : (
                  <AgentMailOfferCard locale={ko ? "ko" : "en"} oneName={displayName} status={mail} reload={async () => { await loadMail(); }} />
                )}
              </>
            )}

            {error && <p className={styles.error} role="alert">{error}</p>}
          </section>
        </div>
      </div>

      <footer className={styles.foot} aria-hidden={popupOpen || undefined} inert={popupOpen || undefined}>
        <button type="button" className={styles.secondary} onClick={goBack} disabled={stepIndex === 0 || busy} style={{ visibility: stepIndex === 0 ? "hidden" : undefined }}>{copy.back}</button>
        <ol className={styles.dots} aria-label={`${copy.stepsLabel} ${stepIndex + 1}/${FIRST_RUN_STEPS.length}`}>
          {FIRST_RUN_STEPS.map((item, index) => <li key={item} data-current={item === step} data-done={index < stepIndex} />)}
        </ol>
        <div className={styles.footActions}>
          {step === "ai" && error && <button type="button" className={styles.secondary}
            onClick={() => complete("ai", "skipped")} disabled={busy || apiBusy}>
            {ko ? "나중에 연결" : "Connect later"}
          </button>}
          {quietSkip && <button type="button" className={styles.quiet} onClick={quietSkip.onClick} disabled={busy}>{quietSkip.label}</button>}
          <button type="button" className={styles.primary} onClick={primary.onClick} disabled={primary.disabled}>{primary.label}</button>
        </div>
      </footer>

      {importOpen && (
        <CredentialImportDialog
          ko={ko}
          consentGiven
          onClose={() => setImportOpen(false)}
          onDone={(message) => {
            setImportOpen(false);
            setImportSummary(message || (ko ? "가져오기를 마쳤어요." : "Import finished."));
          }}
        />
      )}

      {connectFor && (
        <RuntimeConnectPopup
          spec={connectFor}
          copy={cc}
          onClose={() => { setConnectFor(null); void auth.refresh(connectFor.kind); }}
          onDone={() => { setConnectFor(null); void auth.refresh(connectFor.kind); }}
        />
      )}

    </div>
  );
}
