"use client";

import { useCallback, useMemo } from "react";
import { FirstRunAlreadyHere, useAlreadyHere } from "@/components/first-run/FirstRunAlreadyHere";
import { useT } from "@/lib/i18n";
import {
  FIRST_RUN_STEPS,
  recordCompleted,
  recordStep,
  writeFirstRunRecord,
  type FirstRunRecord,
  type FirstRunStep,
} from "@/lib/first-run-state";
import { readPaywallRecord, writePaywallRecord, type PaywallOutcome } from "@shared/billing-paywall";
import { CHAT_ONLY_STEPS, FIRST_RUN_STEP_TO_CHAT, PHASE_KEY, STEP_ORDER, STORAGE_KEY, type StepId } from "@/lib/onboarding-flow";
import { OnboardingChatCore } from "./OnboardingChat";

const EXTRAS_PREFIX = "agentlas.desktop.firstRun.chatExtras.v1";

/** import and tools have no receipt in the first-run record; the chat keeps its own, per account. */
function extrasKey(fingerprint: string | undefined): string {
  return `${EXTRAS_PREFIX}:${fingerprint && /^[A-Za-z0-9_-]{4,128}$/.test(fingerprint) ? fingerprint : "anonymous"}`;
}
function readExtras(fingerprint: string | undefined): Set<StepId> {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(extrasKey(fingerprint)) ?? "[]");
    return new Set((Array.isArray(parsed) ? parsed : []).filter((step): step is StepId => CHAT_ONLY_STEPS.includes(step)));
  } catch {
    return new Set();
  }
}
function writeExtra(fingerprint: string | undefined, step: StepId): void {
  try {
    const next = readExtras(fingerprint).add(step);
    window.localStorage.setItem(extrasKey(fingerprint), JSON.stringify([...next]));
  } catch { /* private mode */ }
}

const CHAT_TO_FIRST_RUN: Partial<Record<StepId, FirstRunStep>> = Object.fromEntries(
  Object.entries(FIRST_RUN_STEP_TO_CHAT).map(([receipt, chat]) => [chat, receipt]),
);

/**
 * The first-run flow as one chat (replaces the screens of FirstRunOnboarding). Same record rules as lib/first-run-state:
 * a step gets its receipt only when the person answered or skipped it, the chat resumes at the first step without one,
 * and completion is recorded only from the last chip.
 */
export function FirstRunChat({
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
  // Mounted once per open: later record updates must not change where this run started.
  const settled = useMemo(() => {
    const done = new Set<StepId>(readExtras(fingerprint));
    for (const receipt of FIRST_RUN_STEPS) if (record.steps[receipt]) done.add(FIRST_RUN_STEP_TO_CHAT[receipt]);
    // The plan step (the first-run paywall) is settled by its own once-per-account record: this is what makes a chat
    // closed mid-paywall resume at the plan step, and a chat after an answer never show it again.
    if (readPaywallRecord(window.localStorage, fingerprint) !== null) done.add("plan");
    if (Object.keys(record.steps).length > 0) done.add("greeting");
    return done;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fingerprint]);

  const latest = useMemo(() => ({ current: record }), []);
  latest.current = record;

  const persist = useCallback((next: FirstRunRecord) => {
    writeFirstRunRecord(window.localStorage, fingerprint, next);
    onRecord(next);
  }, [fingerprint, onRecord]);

  const onStepDone = useCallback((step: StepId, outcome: "done" | "skipped") => {
    if (step === "plan") return; // its record is the paywall record (onPaywallOutcome)
    const receipt = CHAT_TO_FIRST_RUN[step];
    if (receipt) persist(recordStep(latest.current, receipt, outcome));
    else writeExtra(fingerprint, step);
  }, [fingerprint, latest, persist]);

  const onPaywallOutcome = useCallback((outcome: PaywallOutcome) => {
    writePaywallRecord(window.localStorage, fingerprint, outcome);
  }, [fingerprint]);

  const onFinish = useCallback(() => {
    persist(recordCompleted(latest.current));
    // The Work "처음 사용 안내" pill is for people who have not been through this; they just did.
    try { window.localStorage.setItem(STORAGE_KEY, "1"); window.localStorage.removeItem(PHASE_KEY); } catch { /* ignore */ }
    onClose("/one?personal=1");
  }, [latest, onClose, persist]);

  // A personal agent that already lives on the server is offered first, once, before anything else of the flow.
  const alreadyHere = useAlreadyHere(Object.keys(record.steps).length === 0 && !record.completedAt);
  if (alreadyHere.show) {
    return <FirstRunAlreadyHere ko={ko} onNotNow={alreadyHere.notNow} onBrought={() => { persist(recordCompleted(latest.current)); onClose("/one?personal=1"); }} />;
  }
  return (
    <OnboardingChatCore
      plan={STEP_ORDER}
      settled={settled}
      onStepDone={onStepDone}
      onPaywallOutcome={onPaywallOutcome}
      onFinish={onFinish}
      onDismiss={() => onClose()}
    />
  );
}
