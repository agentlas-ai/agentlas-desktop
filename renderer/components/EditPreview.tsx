"use client";

/** A change as red and green lines. Shared by every place that shows what an edit changed. */
import { useMemo, useState, type ReactNode } from "react";
import { EDIT_GAP } from "@/lib/edit-changes";
import styles from "./EditPreview.module.css";

export function EditPreview({ text, returned, ko, name, note, action }: {
  text: string;
  /** The tool's result reported this diff; otherwise it is what the call asked for. */
  returned: boolean;
  ko: boolean;
  /** The file, where the place itself does not name it. */
  name?: string;
  note?: string;
  action?: ReactNode;
}) {
  const label = returned ? (ko ? "도구가 보고한 변경 내역" : "Tool-reported changes")
    : (ko ? "요청한 변경 내용" : "Requested changes");
  // Split only after disclosure. A very large patch stays one text node.
  const lines = useMemo(() => text.length <= 64_000 ? text.split("\n") : null, [text]);
  const [full, setFull] = useState(false);
  const firstHunk = lines ? lines.findIndex((line) => line.startsWith("@@ ")) : -1;
  // "--- " and "+++ " name the file only right before the first hunk; anywhere else they are changed lines that begin with "--" or "++".
  const headed = firstHunk > 1 && Boolean(lines?.[firstHunk - 2].startsWith("--- ") && lines[firstHunk - 1].startsWith("+++ "));
  const compact = returned && headed && !full;
  const visible = compact ? lines?.slice(firstHunk) : lines;
  return <section className={styles.review} aria-label={name ? `${name} · ${label}` : label} data-edit-preview="true">
    <div className={styles.title}>
      <span className={styles.heading}>{name ? <><strong>{name}</strong><small>{label}</small></> : <strong>{label}</strong>}</span>
      <span className={styles.actions}>
        {returned && headed && <button type="button" aria-expanded={full} onClick={() => setFull((value) => !value)}>
          {ko ? (full ? "간략히" : "원문") : (full ? "Compact" : "Full diff")}
        </button>}
        {action}
      </span>
    </div>
    <pre tabIndex={0}>{full ? text : visible && visible.length <= 2000 ? visible.map((line, index) =>
      <span key={index} data-line={line.startsWith("@@ ") || line === "@@" ? "hunk"
        : headed && !compact && index < firstHunk ? "header"
        : line.startsWith("+") ? "added" : line.startsWith("-") ? "removed" : undefined}>
        {line === EDIT_GAP ? "⋯" : line}{index < visible.length - 1 ? "\n" : ""}
      </span>) : text}</pre>
    {note && <p className={styles.note}>{note}</p>}
  </section>;
}
