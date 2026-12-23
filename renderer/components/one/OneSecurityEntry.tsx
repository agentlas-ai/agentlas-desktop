"use client";
import styles from "./OneSecurityEntry.module.css";

/** One row of the "Security and connections" screen: what it is, what it is for, and one press to open it. */
export function OneSecurityEntry({ title, detail, onOpen }: { title: string; detail: string; onOpen(): void }) {
  return <button type="button" className={styles.entry} onClick={onOpen}>
    <strong>{title}</strong>
    <span>{detail}</span>
  </button>;
}
