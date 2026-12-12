"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { RuntimeCommand } from "@shared/types";
import { ipc } from "@/lib/ipc";
import { slashQuery, workCommands } from "@/lib/work-commands";
import styles from "./SlashPicker.module.css";

export function useSlashPicker(input: RefObject<HTMLTextAreaElement | null>, value: string, set: (text: string) => void,
  ko: boolean, kind: string | undefined, enabled: boolean, apps: boolean, local: string[] = []) {
  const id = useId();
  const [focused, focus] = useState(false);
  const [dismissed, dismiss] = useState<string | null>(null);
  const [highlight, select] = useState({ query: "", name: "" });
  const [extra, populate] = useState<RuntimeCommand[]>([]);
  const [box, position] = useState<React.CSSProperties>();
  const list = useRef<HTMLDivElement>(null);
  const query = enabled && focused && dismissed !== value ? slashQuery(value) : null;
  const active = query !== null;
  useEffect(() => {
    if (dismissed !== null && value !== dismissed) dismiss(null);
  }, [dismissed, value]);
  useEffect(() => {
    populate([]);
    select({ query: "", name: "" });
    const api = active && ipc();
    if (!api) return;
    let live = true;
    async function load(runtime: NonNullable<ReturnType<typeof ipc>>["runtime"]) {
      const source = kind ?? (await runtime.listRoleMembers()).picks?.orchestrator?.selection?.kind;
      if (!live || !source) return;
      const commands = await runtime.listCommands();
      if (live) populate(commands.filter(row => row.source === source));
    }
    void load(api.runtime).catch(() => { /* Built-ins remain usable offline. */ });
    return () => { live = false; };
  }, [active, kind]);
  const rows = query === null ? [] : workCommands(query, ko, apps, extra, local);
  const index = Math.max(0, rows.findIndex(row => highlight.query === query && row.name === highlight.name));
  const open = rows.length > 0;
  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const anchor = input.current?.closest("[data-new-chat-composer], .chat-input-shell") ?? input.current;
      const rect = anchor?.getBoundingClientRect();
      if (!rect) return;
      const below = innerHeight - rect.bottom;
      const up = rect.top >= 210 || rect.top > below;
      const width = Math.min(innerWidth - 24, Math.max(260, Math.min(480, rect.width)));
      // Seven single-line rows at most. Leave both edges and the gap to the composer visible.
      const available = (up ? rect.top : below) - 24;
      const rowCount = Math.max(1, Math.min(7, Math.floor((available - 12) / 39)));
      position({ width, left: Math.max(12, Math.min(rect.left, innerWidth - width - 12)),
        maxHeight: rowCount * 39 + 12,
        ...(up ? { bottom: innerHeight - rect.top + 12 } : { top: rect.bottom + 12 }) });
    }
    place();
    window.addEventListener("resize", place);
    document.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      document.removeEventListener("scroll", place, true);
    };
  }, [open, input]);
  useLayoutEffect(() => {
    list.current?.children[index]?.scrollIntoView({ block: "nearest" });
  }, [index, open]);
  function pick(name: string) {
    set(name + " ");
    input.current?.focus();
  }
  function handleKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (!open || event.nativeEvent.isComposing || event.keyCode === 229 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false;
    if (!["ArrowDown", "ArrowUp", "Tab", "Enter", "Escape"].includes(event.key)) return false;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") dismiss(value);
    else if (event.key === "Enter" || event.key === "Tab") pick(rows[index].name);
    else select({ query: query!, name: rows[(index + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length].name });
    return true;
  }
  return {
    handleKey,
    bindings: {
      onFocus: () => { focus(true); dismiss(null); },
      onBlur: () => focus(false),
      "aria-autocomplete": "list" as const,
      "aria-controls": open ? id : undefined,
      "aria-activedescendant": open ? id + "-" + index : undefined,
    },
    menu: open && box ? createPortal(
      <div className={styles.menu} ref={list} role="listbox" id={id} aria-label={ko ? "명령어" : "Commands"} style={box}
        onMouseDown={event => event.preventDefault()}>
        {rows.map((row, i) => <div key={row.name} role="option" id={id + "-" + i} aria-selected={i === index}
          onPointerMove={() => { if (index !== i) select({ query: query!, name: row.name }); }}
          onClick={() => pick(row.name)}>
          <strong>{row.name}</strong><span>{row.description}</span>
        </div>)}
      </div>, document.body) : null,
  };
}
