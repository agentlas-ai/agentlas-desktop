import styles from "./ComposerGoalBar.module.css";

export type WorkTone = "running" | "verifying" | "paused" | "pausing" | "owner" | "blocked" | "idle";

export function WorkStatus({ tone, label }: { tone: WorkTone; label: string }) {
  return <span className={styles.status} data-tone={tone}><i aria-hidden />{label}</span>;
}

/** Only the plan advances here. Completion of a step says nothing about acceptance. */
export function WorkProgress({ done, total, ko }: { done: number; total: number; ko: boolean }) {
  if (total <= 0) return null;
  const label = ko ? `완료 단계 ${done}/${total}` : `${done}/${total} steps complete`;
  return <span className={styles.progress} title={label} role="progressbar"
    aria-label={ko ? "작업 단계" : "Plan steps"} aria-valuetext={label}
    aria-valuenow={done} aria-valuemin={0} aria-valuemax={total}>
    <span aria-hidden className={styles.track}>
      <span style={{width: (100 * done / total) + "%"}} />
    </span>
    <span>{done}/{total}</span>
  </span>;
}
