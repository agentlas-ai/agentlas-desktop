"use client";

import { IconAlertTriangle, IconClose } from "@/components/Icon";
import type { AutomationFixOption } from "@/lib/types";
import styles from "./RunStopCard.module.css";

/**
 * A run that stopped: where, why, and what to press. It stands on its own above the details; it used to sit inside the closed run history,
 * so an automation that had failed said only "Stopped".
 */
export function RunStopCard({ ko, title, reason, next, when, keptSteps, busy, blocked, options, question, note, raw, onContinue, onAsk, onFresh, onFix, onShowStep, onDismiss, dismissing }: {
  ko: boolean;
  title: string;
  reason: string;
  /** What to do before continuing, when there is something. */
  next?: string;
  when: string;
  /** Finished steps that continuing does not repeat. */
  keptSteps: number;
  busy: "continue" | "fresh" | string | null;
  /** An outside action is unconfirmed: nothing may start until it is. */
  blocked: boolean;
  /** Repairs the app can really carry out (open a sign-in window, a system setting…). */
  options: AutomationFixOption[];
  question?: string | null;
  note?: string;
  raw?: string;
  onContinue: () => void;
  onAsk: () => void;
  onFresh: () => void;
  onFix: (option: AutomationFixOption) => void;
  onShowStep?: () => void;
  onDismiss: () => void;
  dismissing: boolean;
}) {
  const waiting = busy !== null;
  return (
    <section className={styles.card} role="status" data-testid="run-stop-card">
      <button type="button" className={styles.close} aria-label={ko ? "이 알림 닫기" : "Dismiss"} disabled={dismissing} onClick={onDismiss} data-testid="dismiss-automation-attention"><IconClose size={14} /></button>
      <h3><IconAlertTriangle size={14} /><span>{title}</span></h3>
      <p>{reason}</p>
      {next ? <p>{next}</p> : null}
      {question ? <p>{question}</p> : null}
      {options.length ? <div className={styles.actions}>
        {options.map((option) => <button key={option.actionId} type="button" data-confirm={option.requiresConfirmation ? "true" : "false"} disabled={waiting} onClick={() => onFix(option)}>{busy === option.actionId ? (ko ? "진행 중…" : "Working…") : option.label}</button>)}
      </div> : null}
      <div className={styles.actions}>
        <button type="button" className={styles.main} data-testid="continue-run" disabled={waiting || blocked} onClick={onContinue}>{busy === "continue" ? (ko ? "이어서 실행 중…" : "Continuing…") : ko ? "이어서 실행" : "Continue run"}</button>
        <button type="button" onClick={onAsk}>{ko ? "AI에게 물어보기" : "Ask the AI"}</button>
        <button type="button" data-testid="fresh-run" disabled={waiting || blocked} onClick={onFresh}>{busy === "fresh" ? (ko ? "새로 실행 중…" : "Starting over…") : ko ? "처음부터 실행" : "Start over"}</button>
      </div>
      {blocked ? <p className={styles.aside}>{ko ? "같은 일이 두 번 일어나지 않도록, 아래에서 실제로 됐는지 먼저 알려 주세요." : "To avoid doing the same thing twice, first say below whether it really happened."}</p>
        : keptSteps > 0 ? <p className={styles.aside}>{ko ? `이어서 실행하면 끝난 단계 ${keptSteps}개는 두고 멈춘 곳부터 해요. 흐름을 고쳤다면 처음부터 해요.` : `Continuing keeps the ${keptSteps} finished ${keptSteps === 1 ? "step" : "steps"} and goes on from where it stopped. If you changed the flow, it starts over.`}</p> : null}
      {note ? <p role="status">{note}</p> : null}
      {onShowStep ? <button type="button" className={styles.link} onClick={onShowStep}>{ko ? "멈춘 단계의 설정 보기" : "See the settings of that step"}</button> : null}
      <span className={styles.when}>{when}</span>
      {raw ? <details className={styles.raw}><summary>{ko ? "기술 정보" : "Technical details"}</summary><pre>{raw}</pre></details> : null}
    </section>
  );
}
