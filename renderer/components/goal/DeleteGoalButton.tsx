"use client";

import { useId, useRef, useState, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { IconTrash } from "../Icon";
import styles from "./DeleteGoalButton.module.css";

/** The parent keys this control by the chat and goal. A new binding discards an open confirmation. */
export function DeleteGoalButton({ ko, objective, disabled, onDelete }: {
  ko: boolean; objective?: string; disabled: boolean; onDelete: () => void;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [asking, setAsking] = useState(false);
  useLayoutEffect(() => {
    if (disabled) { setAsking(false); return; }
    if (asking) dialog.current?.showModal();
  }, [asking, disabled]);
  const label = ko ? "목표 삭제" : "Delete goal";
  return <>
    <button type="button" aria-label={label} title={label} aria-haspopup="dialog" data-hover="own"
      disabled={disabled} onClick={() => setAsking(true)}>
      <IconTrash size={16} />
    </button>
    {asking && !disabled && createPortal(
      <dialog data-work-dialog="delete" ref={dialog} className={styles.dialog} aria-labelledby={titleId} aria-describedby={titleId + "-effect"}
        onClose={() => setAsking(false)} onKeyDown={event => event.stopPropagation()}>
        <h2 id={titleId}>{ko ? "이 목표를 삭제할까요?" : "Delete this goal?"}</h2>
        {objective && <p className={styles.objective}>{objective}</p>}
        <p id={titleId + "-effect"}>{ko ? "목표 실행이 중단됩니다. 대화와 작업 파일은 그대로 남습니다."
          : "Work on this goal will stop. The conversation and files will remain."}</p>
        <div>
          <button type="button" onClick={() => dialog.current?.close()}>{ko ? "취소" : "Cancel"}</button>
          <button type="button" className={styles.remove} onClick={() => {
            if (!dialog.current?.open || disabled) return;
            dialog.current.close();
            onDelete();
          }}>{label}</button>
        </div>
      </dialog>, document.body)}
  </>;
}
