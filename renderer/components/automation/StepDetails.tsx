"use client";

import { useEffect, useMemo, useState } from "react";
import { IconClose } from "@/components/Icon";
import { pickLocalized } from "@/lib/i18n";
import { ipc } from "@/lib/ipc";
import type { WorkflowNode } from "@/lib/types";
import { describeStep, stepTypeWords, type StepResult } from "./step-words";
import styles from "./StepDetails.module.css";

/** One step, read only: what it does, with what, and for whom. Settings only the program reads are folded under "Technical details". */
export function StepDetails({ node, when, results, locale, onClose }: {
  node: WorkflowNode;
  /** The schedule in the reader's language. */
  when: string;
  results: readonly StepResult[];
  locale: "ko" | "en";
  onClose: () => void;
}) {
  const ko = locale === "ko";
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  const pointsElsewhere = Boolean(node.config?.ref || node.config?.graphRef);
  useEffect(() => {
    const api = ipc();
    if (!api || !pointsElsewhere) return;
    let live = true;
    void Promise.all([api.team.list().catch(() => []), api.firms.list().catch(() => []), api.automations.list().catch(() => [])]).then(([agents, firms, automations]) => {
      if (live) setNames(new Map([...agents.map((agent) => [agent.id, pickLocalized(agent, locale).name] as const), ...firms.map((firm) => [firm.id, pickLocalized(firm, locale).name] as const), ...automations.map((row) => [row.id, row.name] as const)]));
    });
    return () => { live = false; };
  }, [pointsElsewhere, locale]);
  const { rows, technical } = useMemo(() => describeStep(node, { locale, when, results, nameOf: (id) => names.get(id) }), [node, locale, when, results, names]);
  const kind = stepTypeWords(node.type, locale);
  return (
    <section className={styles.step} data-testid="automation-step-details">
      <div className={styles.head}>
        <div>{node.label ? <p>{kind}</p> : null}<h3>{node.label || kind}</h3></div>
        <button type="button" onClick={onClose} aria-label={ko ? "단계 닫기" : "Close step"}><IconClose size={14} /></button>
      </div>
      {rows.length ? <dl>{rows.map((row) => <div key={row.key}><dt>{row.label}</dt><dd>{row.text}</dd></div>)}</dl>
        : <p className={styles.empty}>{ko ? "따로 정한 설정이 없어요." : "Nothing is set for this step."}</p>}
      {technical.length ? <details key={node.id} className={styles.more}>
        <summary>{ko ? "기술 정보" : "Technical details"}</summary>
        <dl>{technical.map((row) => <div key={row.key}><dt>{row.label}</dt><dd><pre>{row.text}</pre></dd></div>)}</dl>
      </details> : null}
    </section>
  );
}
