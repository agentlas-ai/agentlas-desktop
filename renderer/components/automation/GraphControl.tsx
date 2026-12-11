"use client";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import styles from "./GraphWorkspace.module.css";

/** Visible geometry, named controls: tooltips and keyboard names stay available. */
export function GraphControl({ label, icon, primary, showLabel, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string; icon: ReactNode; primary?: boolean; /** The words next to the icon (a toolbar whose icons alone do not say what they do). */ showLabel?: boolean;
}) {
  return <button {...props} type={props.type ?? "button"} aria-label={label} title={props.title ?? label}
    className={`titlebar-nodrag ${styles.control} ${showLabel ? styles.labeled : ""} ${primary ? styles.primary : ""} ${props.className ?? ""}`}>
    {icon}{showLabel ? <span>{label}</span> : null}
  </button>;
}
