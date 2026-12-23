"use client";

import type { Automation, WorkflowNode } from "@/lib/types";
import { nextRunLine } from "@/lib/one-connected-work";
import styles from "./AutomationOverview.module.css";

/**
 * What the details panel shows while no step is chosen: when the automation runs, what it is for, and its steps. The panel used to be empty,
 * so opening an automation told nothing about it until a card on the canvas was pressed.
 */
export function AutomationOverview({ automation, when, steps, locale, onStep }: {
  automation: Automation;
  /** The schedule in the reader's language. */
  when: string;
  steps: ReadonlyArray<{ id: WorkflowNode["id"]; name: string }>;
  locale: "ko" | "en";
  onStep: (id: string) => void;
}) {
  const ko = locale === "ko";
  const purpose = (automation.goal ?? "").trim() || automation.promptTemplate.trim();
  const timed = (automation.triggerType ?? "schedule") === "schedule" && automation.scheduleSpec?.kind !== "manual" && Boolean(automation.scheduleHuman.trim()) && automation.scheduleHuman.trim() !== "manual";
  // A one-time schedule that is on says its moment once.
  const next = timed && !(automation.enabled && automation.scheduleSpec?.kind === "once") ? nextRunLine(automation, locale) : "";
  return (
    <section className={styles.overview} data-testid="automation-overview">
      <dl>
        <div><dt>{ko ? "언제" : "When"}</dt><dd>{when}{next ? <small>{next}</small> : null}</dd></div>
        {purpose ? <div><dt>{ko ? "하는 일" : "What it does"}</dt><dd className={styles.purpose} title={purpose}>{purpose}</dd></div> : null}
      </dl>
      <h3>{ko ? `단계 ${steps.length}개` : `${steps.length} ${steps.length === 1 ? "step" : "steps"}`}</h3>
      <ol>
        {steps.map((step) => <li key={step.id}><button type="button" onClick={() => onStep(step.id)}>{step.name}</button></li>)}
      </ol>
    </section>
  );
}
