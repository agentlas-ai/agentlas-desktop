"use client";

import type { GoalPlanView } from "../../../shared/goal-shape";
import { useRef } from "react";
import { IconArrowUp, IconCheck, IconChevronRight, IconClock } from "../Icon";
import styles from "./GoalPlanSummary.module.css";

const SHAPE_LABEL: Record<GoalPlanView["shape"], { ko: string; en: string }> = {
  single_tactic: { ko: "하위목표 1개", en: "Single sub-goal" },
  tactic_list: { ko: "하위목표 목록", en: "Sub-goal list" },
  mission_tree: { ko: "최종목표·전략목표·하위목표", en: "Final goal · strategic goals · sub-goals" },
};

/** Main 이 목표 문맥에 실어 보내는 계획 읽기 모델을 꺼낸다(없으면 null). */
export function goalPlanOf(context: unknown): GoalPlanView | null {
  const plan = context && typeof context === "object" ? (context as { plan?: unknown }).plan : null;
  return plan && typeof plan === "object" && typeof (plan as GoalPlanView).shape === "string" ? plan as GoalPlanView : null;
}

const STATUS_MARK: Record<string, string> = { done: "✓", retired: "–", active: "•", proposed: "○" };

/** Agent Strategy KPI 상태 한 단어. 쿨다운·확인 횟수 같은 내부 상태는 화면에 내지 않는다. */
const KPI_STATE_WORD: Record<string, { ko: string; en: string }> = {
  no_data: { ko: "측정 전", en: "no data" },
  ahead: { ko: "앞서는 중", en: "ahead" },
  on_pace: { ko: "순조", en: "on pace" },
  behind: { ko: "뒤처짐", en: "behind" },
  stalled: { ko: "정체", en: "stalled" },
  breakout: { ko: "급상승", en: "breakout" },
  declining: { ko: "하락", en: "declining" },
};

/**
 * 골 구조 판단 결과 — 모양과 지금 하위목표를 한 줄로, 트리면 접힌 작은 트리.
 * 화면 용어는 최종목표·전략목표·하위목표(오너 2026-09-25) — 대계·전략·전술은 쓰지 않는다.
 * Main 읽기 모델(GoalPlanView)만 그린다. 좁은 폭: 모든 글은 줄바꿈되고 가로로 넘치지 않는다.
 */
export function GoalPlanSummary({ plan, locale, variant = "inline" }: {
  plan: GoalPlanView | null | undefined;
  locale: "ko" | "en";
  /** "composer-tab": continues the Work composer goal tab (same border/background, attached to the composer). */
  variant?: "inline" | "composer-tab";
}) {
  const activeStep = useRef<HTMLLIElement>(null);
  if (!plan) return null;
  const ko = locale === "ko";
  const shape = SHAPE_LABEL[plan.shape][ko ? "ko" : "en"];
  const branches = new Map(plan.readiness?.branches.map(branch => [branch.nodeId, branch]));
  const currentReadiness = plan.currentTactic && branches.get(plan.currentTactic.id);
  const readinessLabel = (id: string): string => {
    const branch = branches.get(id);
    if (!branch) return "";
    const reasons = branch.reasonCodes;
    if (reasons.includes("node_done") || reasons.includes("node_retired")) return "";
    if (branch.ownerHeld) return ko ? "사용자가 일시정지함" : "Paused by owner";
    if (reasons.includes("deadline_reached")) return ko ? "기한이 지났어요" : "Deadline reached";
    if (reasons.includes("strategy_inactive")) return ko ? "상위 작업 대기 중" : "Waiting for the parent task";
    if (reasons.includes("effect_observation_required")) return ko ? "이전 실행 결과 확인 필요" : "Previous result needs checking";
    if (reasons.includes("boundary_hold")) return ko ? "진행 범위 확인 필요" : "Scope needs review";
    if (reasons.includes("deferred_invalid")) return ko ? "재시도 시각을 확인할 수 없어요" : "Retry time unavailable";
    if (reasons.includes("deferred")) return ko ? "예약 시각까지 대기 중" : "Waiting for the scheduled time";
    if (reasons.includes("prerequisite_evidence_unverified")) return ko ? "선행 조건의 근거 확인 필요" : "Prerequisite evidence needs checking";
    if (reasons.includes("dependency_unmet")) return ko ? "선행 작업 대기 중" : "Waiting for an earlier step";
    if (branch.prerequisiteState === "unmet") return ko ? "선행 조건 미충족" : "Prerequisite unmet";
    if (branch.prerequisiteState === "unknown") return ko ? "선행 조건 확인 필요" : "Prerequisites need checking";
    return ko ? "선행 조건 충족" : "Prerequisites met";
  };
  if (variant === "composer-tab" && plan.shape === "tactic_list" && plan.tactics.length) {
    // Collapse only an uninterrupted, finished prefix directly before the current step.
    const firstOpen = plan.tactics.findIndex(step => step.status !== "done");
    const folded = firstOpen >= 4 && plan.tactics[firstOpen].id === plan.currentTactic?.id ? firstOpen : 0;
    const showJump = !folded && !!plan.currentTactic &&
      plan.tactics.findIndex(step => step.id === plan.currentTactic?.id && step.status !== "done") >= 4;
    const renderStep = (step: GoalPlanView["tactics"][number], index: number) => {
      const done = step.status === "done";
      const selected = !done && step.id === plan.currentTactic?.id;
      const state = done ? (ko ? "완료" : "Done") : selected ? (ko ? "현재 단계" : "Current step") : undefined;
      const detail = !done && readinessLabel(step.id);
      return <li key={step.id} data-status={step.status} ref={selected ? activeStep : undefined}
        tabIndex={selected && showJump ? -1 : undefined} aria-current={selected ? "step" : undefined}>
        <span aria-label={state} role={state ? "img" : undefined}>
          {done ? <IconCheck size={14} strokeWidth={2.4}/> : selected ? <IconClock size={14}/> : index + 1}
        </span>
        <div>{step.description}{detail && <small>{detail}</small>}</div>
      </li>;
    };
    return <div className={styles.steps} data-goal-plan={plan.shape} data-goal-plan-fallback={plan.fallback ? "true" : "false"}>
      {plan.fallback && <span>{ko ? "임시 계획" : "Provisional plan"}</span>}
      {showJump && <button type="button" className={styles.jump} data-jump-current="" onClick={() => {
        const row = activeStep.current;
        row?.focus({ preventScroll: true });
        row?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
      }}>
        <IconArrowUp size={14}/>{ko ? "현재 단계로 이동" : "Go to current step"}
      </button>}
      {folded > 0 && <details className={styles.completed}>
        <summary><IconChevronRight size={14}/>{ko ? `완료한 단계 ${folded}개` : `${folded} completed steps`}</summary>
        <ol>{plan.tactics.slice(0, folded).map(renderStep)}</ol>
      </details>}
      <ol aria-label={ko ? "작업 단계" : "Plan steps"} start={folded + 1}>
        {plan.tactics.slice(folded).map((step, index) => renderStep(step, folded + index))}
      </ol>
    </div>;
  }
  const currentDetail = plan.currentTactic && readinessLabel(plan.currentTactic.id);
  const current = plan.currentTactic
    ? plan.currentTactic.description
    : !plan.tactics.length ? (ko ? "계획된 단계 없음" : "No planned steps")
    : plan.tactics.some((tactic) => tactic.status === "active" || tactic.status === "proposed")
      ? (ko ? "남은 하위목표 대기 중" : "Remaining sub-goals waiting")
      : (ko ? "계획된 하위목표 완료 · 기준 확인 중" : "All planned sub-goals done · checking criteria");
  return <div className={variant === "composer-tab" ? `${styles.root} ${styles.composerTab}` : styles.root} data-goal-plan={plan.shape} data-goal-plan-fallback={plan.fallback ? "true" : "false"}>
    <p className={styles.line}>
      <span className={styles.shape}>{ko ? "구조" : "Plan"}: {shape}{plan.fallback ? (ko ? " (임시)" : " (provisional)") : ""}</span>
      <span className={styles.sep} aria-hidden="true"> · </span>
      <span className={styles.current}>{currentReadiness && !currentReadiness.workClasses.includes("external_effect")
        ? (ko ? "확인할 하위목표" : "Sub-goal to inspect") : (ko ? "지금" : "Now")}: {current}
        {currentDetail && ` · ${currentDetail}`}</span>
    </p>
    {plan.shape === "mission_tree" && plan.mission?.keyResults.some((kr) => kr.current != null) && <p className={styles.line} data-goal-kpi-line="true">
      {plan.mission.keyResults.filter((kr) => kr.current != null).map((kr) => {
        const word = kr.state && KPI_STATE_WORD[kr.state] ? KPI_STATE_WORD[kr.state]![ko ? "ko" : "en"] : "";
        return `${kr.metric} ${kr.current!.toLocaleString(ko ? "ko-KR" : "en-US")} / ${kr.target.toLocaleString(ko ? "ko-KR" : "en-US")}${word ? ` · ${word}` : ""}`;
      }).join("  ·  ")}
    </p>}
    {plan.shape === "mission_tree" && <details className={styles.tree}>
      <summary>{ko ? "트리 보기" : "Show tree"}</summary>
      {plan.mission && <p className={styles.mission}>{ko ? "최종목표" : "Final goal"}: {plan.mission.objective}</p>}
      {plan.mission?.keyResults.length ? <ul className={styles.krs}>
        {plan.mission.keyResults.map((kr) => <li key={kr.metric}>
          {kr.metric} → {kr.current != null ? `${kr.current.toLocaleString(ko ? "ko-KR" : "en-US")} / ` : ""}{kr.target.toLocaleString(ko ? "ko-KR" : "en-US")}{kr.unit ? ` ${kr.unit}` : ""}
          {kr.state && KPI_STATE_WORD[kr.state] ? ` · ${KPI_STATE_WORD[kr.state]![ko ? "ko" : "en"]}` : ""}
          {kr.requiredPerDay !== null ? ` · ${ko ? "필요" : "need"} ${kr.requiredPerDay}/${ko ? "일" : "day"}` : ""}
          {kr.sensor === "no_sensor" && kr.current == null && !kr.state ? ` · ${ko ? "측정 없음" : "no sensor"}` : ""}
        </li>)}
      </ul> : null}
      <ul className={styles.strategies}>
        {plan.strategies.map((strategy) => <li key={strategy.id} data-status={strategy.status}>
          <span>{STATUS_MARK[strategy.status] ?? "•"} {strategy.hypothesis}</span>
          {strategy.tactics.length ? <ul className={styles.tactics}>
            {strategy.tactics.map((tactic) => {
              const detail = readinessLabel(tactic.id);
              return <li key={tactic.id} data-status={tactic.status}>
                {STATUS_MARK[tactic.status] ?? "•"} {tactic.description}{detail && ` · ${detail}`}
              </li>;
            })}
          </ul> : null}
        </li>)}
      </ul>
    </details>}
  </div>;
}
