"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { COMMAND_SURFACE_RUNTIMES } from "@shared/runtime-capabilities";
import type { RuntimeCommand } from "@shared/types";
import { ipc } from "@/lib/ipc";
import type { FirstCommand } from "@/lib/new-chat-start";
import { slashEdit, slashQuery, workCommands, workCommandChoices } from "@/lib/work-commands";
import { ProjectFilePicker } from "./ProjectFilePicker";
import styles from "./SlashPicker.module.css";

class CatalogTimeout extends Error {}

// Read-only queries may outlive their transport. Never submit on a timeout.
async function catalogRead<T>(request: Promise<T>): Promise<T> {
  let timer: number | undefined;
  try {
    return await Promise.race([request, new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(new CatalogTimeout()), 15_000);
    })]);
  } finally {
    window.clearTimeout(timer);
  }
}

function isSessionTag(tag: unknown): tag is string {
  return typeof tag === "string" && /^[a-f0-9]{64}$/.test(tag);
}

// Ambiguous names cannot identify a single action. Apply the same rule to
// discovery and to the fresh catalog read just before a selected command runs.
function availableCommands(catalog: RuntimeCommand[], source: string) {
  const unique = new Map<string, RuntimeCommand | null>();
  // Never accept a prefix. A conflicting session entry can follow the limit.
  if (!Array.isArray(catalog) || catalog.length > 200) throw new Error("Invalid command catalog");
  for (const row of catalog) {
    if (row?.source !== source || typeof row.name !== "string") continue;
    const name = row.name.toLowerCase();
    const previous = unique.get(name);
    if (previous?.name === row.name && previous.sessionTag === undefined && row.sessionTag === undefined) continue;
    unique.set(name, previous === undefined ? row : null);
  }
  return [...unique.values()].filter((row): row is RuntimeCommand =>
    row !== null && typeof row.description === "string" &&
    (row.sessionTag === undefined || isSessionTag(row.sessionTag)));
}

export function useSlashPicker(input: RefObject<HTMLTextAreaElement | null>, value: string, set: (text: string) => void,
  ko: boolean, kind: string | undefined, enabled: boolean, apps: boolean, local: string[] = [],
  scope: { chatId?: string; projectId?: string; busy?: boolean; sendRevision?: symbol } = {}) {
  // Turn boundaries can change the advertised catalog without changing the
  // chat or provider. Refresh discovery independently of a picked draft.
  const { chatId, projectId, busy } = scope;
  const key = JSON.stringify([chatId, projectId, kind]);
  const [mention, setMention] = useState<{ key: string; draft: string } | null>(null);
  const canMention = enabled && projectId && local.includes("/mention");
  const choosing = canMention && mention?.key === key && mention.draft === value;
  useLayoutEffect(() => {
    if (mention && !choosing) setMention(null);
  }, [mention, choosing]);
  function openFiles() {
    if (canMention) {
      dismiss(value);
      setMention({ key, draft: value });
    }
  }
  const [picked, remember] = useState<{ key: string; name: string; source: string; sessionTag?: string; argumentHint?: string } | null>(null);
  const [notice, warn] = useState<"checking" | "timeout" | "unavailable" | { replacement: string } | null>(null);
  // A retry in a new send context must not wait on the previous catalog.
  // The ticket check below also keeps late replies from warning or unlocking it.
  const validation = useRef<symbol | null>(null);
  useLayoutEffect(() => {
    warn(null);
    return () => { validation.current = null; };
  }, [key, value, picked, scope.sendRevision]);
  const trimmed = value.trimStart();
  const token = trimmed.split(/\s/, 1)[0];
  const tokenEnd = value.length - trimmed.length + token.length;
  const changed = Boolean(picked && picked.name === token && picked.key !== key);
  useEffect(() => {
    if (picked && picked.name !== token) remember(null);
  }, [picked, token]);
  const id = useId();
  const [focused, focus] = useState(false);
  const [dismissed, dismiss] = useState<string | null>(null);
  const [highlight, select] = useState<{ query: string; id: string | null } | null>(null);
  const [extra, populate] = useState<RuntimeCommand[]>([]);
  const [catalog, setCatalog] = useState<"idle" | "pending" | "loading" | "error" | "ready">("idle");
  const [attempt, setAttempt] = useState(0);
  const [box, position] = useState<React.CSSProperties>();
  const list = useRef<HTMLDivElement>(null);
  const [cursor, move] = useState<{ text: string; at: number } | null>(null);
  const [composing, compose] = useState(false);
  const pendingCaret = useRef<{ text: string; caret: number } | null>(null);
  function readCursor() {
    const field = input.current;
    if (!field || !field.value.trimStart().startsWith("/")) return;
    const at = field.selectionStart === field.selectionEnd ? field.selectionStart : -1;
    const text = field.value;
    move(old => old?.text === text && old.at === at ? old : { text, at });
  }
  useLayoutEffect(() => {
    const field = input.current;
    const next = pendingCaret.current;
    pendingCaret.current = null;
    if (next && field && field.value === next.text && document.activeElement === field) {
      field.setSelectionRange(next.caret, next.caret);
    }
  }, [value, cursor]);
  // A restored draft can receive a native selection change without React's
  // synthetic onSelect (for example when the window regains focus).
  useLayoutEffect(() => {
    const field = input.current;
    if (!field || !focused) return;
    field.addEventListener("selectionchange", readCursor);
    return () => field.removeEventListener("selectionchange", readCursor);
  }, [input, focused]);
  const at = cursor?.text === value ? cursor.at : value.length;
  const query = enabled && focused && !composing && dismissed !== value
    ? slashEdit(value, at, at)?.query ?? null : null;
  const active = query !== null;
  useEffect(() => {
    if (dismissed !== null && value !== dismissed) dismiss(null);
  }, [dismissed, value]);
  useLayoutEffect(() => {
    // Clear before paint, including a chat/project change with the same runtime.
    populate([]);
    const api = active && ipc();
    if (!api) {
      setCatalog("idle");
      return;
    }
    let live = true;
    setCatalog("pending");
    const reveal = window.setTimeout(() => { if (live) setCatalog("loading"); }, 300);
    // The project can add or remove commands mid-turn. Recheck only while
    // this menu is open, with at most one discovery read in flight.
    let refresh: number | undefined;
    function schedule() {
      if (!busy || !chatId || !live) return;
      refresh = window.setTimeout(() => {
        if (document.hidden) schedule();
        else read();
      }, 5000);
    }
    async function load(runtime: NonNullable<ReturnType<typeof ipc>>["runtime"]) {
      const source = kind ?? (await catalogRead(runtime.listRoleMembers())).picks?.orchestrator?.selection?.kind;
      if (!live) return;
      if (!source || !COMMAND_SURFACE_RUNTIMES.some(runtimeKind => runtimeKind === source)) {
        setCatalog("ready");
        return;
      }
      const commands = await catalogRead(runtime.listCommands(chatId ? { chatId } : projectId ? { projectId } : {}));
      if (!live) return;
      populate(availableCommands(commands, source));
      setCatalog("ready");
      schedule();
    }
    const read = () => {
      void load(api.runtime).catch(() => {
        if (!live) return;
        populate([]);
        setCatalog("error");
      }).finally(() => window.clearTimeout(reveal));
    };
    read();
    return () => {
      live = false;
      window.clearTimeout(refresh);
      window.clearTimeout(reveal);
    };
  }, [active, kind, chatId, projectId, busy, attempt]);
  const { rows, disambiguate } = query === null ? { rows: [], disambiguate: false }
    : workCommandChoices(query, ko, apps, extra, local);
  // Remember even the initial suggestion. A refresh can reorder, replace or
  // remove it while Enter is in flight. Only a new search may default to row 0.
  const byName = new Map(extra.map(row => [row.name, row]));
  const identity = ({ name }: { name: string }) => {
    const entry = byName.get(name);
    return JSON.stringify([key, name, entry?.source, entry?.sessionTag, disambiguate]);
  };
  const current = highlight?.query === query ? highlight : null;
  const index = current ? rows.findIndex(row => identity(row) === current.id) : rows.length && !disambiguate ? 0 : -1;
  const awaitingChoice = disambiguate && index < 0 && !current?.id;
  const selectionLost = current !== null && index < 0 && !awaitingChoice;
  const activeId = index >= 0 ? identity(rows[index]) : null;
  useLayoutEffect(() => {
    if (query === null || (!current && activeId === null && !disambiguate)) {
      if (highlight) select(null);
    } else if (!current || current.id !== activeId) {
      select({ query, id: activeId });
    }
  }, [query, current, activeId, highlight, disambiguate]);
  // Local actions and nested paths keep their own submission rules.
  const search = picked?.name !== token ? slashQuery(token) : null;
  const needsChoice = Boolean(search && !workCommands(search, ko, apps, [], local)
    .some(row => row.name === token));
  const unmatched = needsChoice && active && rows.length === 0;
  const empty = active && catalog === "ready" && rows.length === 0;
  const status = awaitingChoice || selectionLost || empty || (active && (catalog === "error" || catalog === "loading"));
  const open = rows.length > 0 || status;
  function retry() {
    if (!active || catalog !== "error") return;
    setAttempt(previous => previous + 1);
    input.current?.focus();
  }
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
  }, [open, input, value]); // A command hint can recenter the composer while the menu stays open.
  useLayoutEffect(() => {
    if (index < 0 && list.current) list.current.scrollTop = 0;
    list.current?.querySelectorAll('[role="option"]')[index]?.scrollIntoView({ block: "nearest" });
  }, [index, open]);
  function pick(name: string, completeOnly = false) {
    const field = input.current;
    if (!field || field.disabled || field.readOnly || field.value !== value || composing) return;
    const edit = slashEdit(value, field.selectionStart, field.selectionEnd);
    if (!edit || edit.query !== query) return;
    const next = edit.choose(name);
    if (name === "/mention" && !completeOnly && next.text.trim() === name) {
      openFiles();
      return;
    }
    const entry = byName.get(name);
    remember(entry && !workCommands(query ?? "", ko, apps, [], local).some(row => row.name === name)
      ? { key, name, source: entry.source, sessionTag: entry.sessionTag, argumentHint: entry.argumentHint } : null);
    field.focus();
    pendingCaret.current = next;
    move({ text: next.text, at: next.caret });
    set(next.text);
  }
  // Re-read a selected command immediately before sending. A catalog is a
  // snapshot, and an inherited role may have changed without a renderer event.
  async function confirmSelection() {
    if (!picked || token !== picked.name) return true;
    if (changed || validation.current) return false;
    const ticket = Symbol();
    validation.current = ticket;
    const reveal = window.setTimeout(() => {
      if (validation.current === ticket) warn("checking");
    }, 300);
    let timedOut = false;
    let valid = false;
    let replacement: string | undefined;
    try {
      const runtime = ipc()?.runtime;
      if (runtime) {
        const source = kind ?? (await catalogRead(runtime.listRoleMembers())).picks?.orchestrator?.selection?.kind;
        if (validation.current === ticket && source === picked.source && COMMAND_SURFACE_RUNTIMES.some(runtimeKind => runtimeKind === source)) {
          const catalog = await catalogRead(runtime.listCommands(chatId ? { chatId } : projectId ? { projectId } : {}));
          const match = availableCommands(catalog, source).find(row => row.name === token);
          if (match) {
            valid = match.sessionTag === picked.sessionTag;
            if (!valid && chatId && picked.sessionTag && match.sessionTag) replacement = match.sessionTag;
          }
        }
      }
    } catch (error) {
      timedOut = error instanceof CatalogTimeout;
    } finally {
      window.clearTimeout(reveal);
    }
    if (validation.current !== ticket) return false;
    validation.current = null;
    warn(valid ? null : timedOut ? "timeout" : replacement ? { replacement } : "unavailable");
    return valid;
  }
  // Pasting a command and its arguments bypasses autocomplete. Reopen the
  // token so only an explicit choice can bind a source and session tag.
  function requestSelection() {
    if (!needsChoice) return false;
    if (active && index >= 0) {
      pick(rows[index].name, true);
      return true;
    }
    const field = input.current;
    if (field && !composing && field.value === value) {
      field.focus();
      field.setSelectionRange(tokenEnd, tokenEnd);
      dismiss(null);
      readCursor();
    }
    return true;
  }

  function handleKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((!open && !(active && catalog === "pending")) || event.nativeEvent.isComposing || event.keyCode === 229 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false;
    // Exact local commands run on Enter. Tab and partial matches still
    // complete the token, and arrow selection takes precedence.
    if (event.key === "Enter" && rows[index]?.name === value &&
        (value === "/plan" || value === "/goal" || (value === "/model" && local.includes(value)))) return false;
    if (rows.length === 0) {
      if (!selectionLost && !unmatched && empty && event.key !== "Escape") return false;
      // A partial search must not become a chat message during recovery.
      if (event.key !== "Enter" && event.key !== "Escape" && !(selectionLost && event.key === "Tab")) return false;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") dismiss(value);
      else retry();
      return true;
    }
    if (!["ArrowDown", "ArrowUp", "Tab", "Enter", "Escape"].includes(event.key)) return false;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") dismiss(value);
    else if (event.key === "Enter" || event.key === "Tab") {
      if (index >= 0) pick(rows[index].name, event.key === "Tab");
    } else {
      const down = event.key === "ArrowDown";
      const next = index < 0 ? (down ? 0 : rows.length - 1) : (index + (down ? 1 : -1) + rows.length) % rows.length;
      select({ query: query!, id: identity(rows[next]) });
    }
    return true;
  }
  return {
    handleKey,
    requestSelection,
    choiceLabel: needsChoice ? (ko ? "명령 선택" : "Choose command") : undefined,
    blocked: awaitingChoice || selectionLost || unmatched,
    changed,
    changeNotice: changed ? (
      <span className={styles.recovery}>
        {ko ? (chatId ? "대화나 실행 환경이 바뀌었습니다." : "프로젝트나 실행 환경이 바뀌었습니다.")
            : (chatId ? "Chat or runtime changed." : "Project or runtime changed.")}
        <button type="button" disabled={!enabled || composing} onClick={() => {
          const field = input.current;
          if (!field || field.disabled || field.readOnly || field.value !== value || validation.current) return;
          // Keep arguments. Only a new choice can bind the new project or runtime.
          remember(null);
          dismiss(null);
          field.focus();
          field.setSelectionRange(tokenEnd, tokenEnd);
          readCursor();
        }}>{ko ? "다시 선택" : "Choose again"}</button>
      </span>
    ) : null,
    selected: Boolean(picked && token === picked.name),
    firstCommand: picked && token === picked.name && !changed
      ? { name: picked.name, source: picked.source, sessionTag: picked.sessionTag } : undefined,
    restoreCommand: (command: FirstCommand) => remember({ ...command, key }),
    confirmSelection,
    warning: notice === "checking"
      ? (ko ? "명령 확인 중…" : "Checking command…")
      : notice === "timeout"
      ? (ko ? "명령 확인 시간이 초과됐습니다. 다시 보내세요." : "Command check timed out. Send again.")
      : notice === "unavailable"
      ? (ko ? "명령을 확인할 수 없습니다. 연결과 / 목록을 확인하세요." : "Command unavailable. Check the connection and / menu.")
      : notice && enabled && picked && !changed && token === picked.name ? (
        <span className={styles.recovery}>
          {ko ? "세션이 바뀌었습니다." : "Session changed."}
          <button type="button" onClick={() => {
            const field = input.current;
            if (!field || field.disabled || field.readOnly || field.value !== value || validation.current) return;
            // Only renew the selection. An explicit send will read the catalog again.
            remember({ ...picked, sessionTag: notice.replacement });
            field.focus();
          }}>{ko ? "다시 선택" : "Reselect"}</button>
        </span>
      ) : null,
    bindings: {
      onFocus: () => { focus(true); dismiss(null); readCursor(); },
      onBlur: () => { focus(false); compose(false); },
      onSelect: readCursor,
      onInput: () => {
        // Restored textareas can receive input before React sees focusin.
        // A draft update in another field must never open this picker.
        const field = input.current;
        if (field && field === document.activeElement && field.value.trimStart().startsWith("/")) focus(true);
        readCursor();
      },
      onCompositionStartCapture: () => compose(true),
      onCompositionEndCapture: () => { compose(false); readCursor(); },
      "aria-autocomplete": "list" as const,
      "aria-controls": rows.length ? id : undefined,
      "aria-activedescendant": index >= 0 ? id + "-" + index : undefined,
    },
    openFiles,
    menu: choosing && projectId ? createPortal(<ProjectFilePicker project={projectId} ko={ko} finish={path => {
      setMention(null);
      if (path && input.current?.value === value) set(path + " ");
      input.current?.focus();
    }}/>, document.body) : open && box ? createPortal(
      <div className={styles.menu} ref={list} style={box}
        onMouseDown={event => event.preventDefault()}>
        {status && <div className={styles.catalogStatus} role="status" aria-busy={catalog === "loading"}>
          {empty ? <span data-command-empty>{ko ? "일치하는 명령이 없어요." : "No matching commands."}</span>
            : awaitingChoice ? <span data-command-choice>{ko ? "같은 별칭을 쓰는 명령을 선택하세요." : "Choose a command for this alias."}</span>
            : catalog === "error" ? <>
            {ko ? "명령을 불러오지 못했어요." : "Couldn’t load commands."}
            <button type="button" data-command-retry onClick={retry}>{ko ? "다시 시도" : "Retry"}</button>
          </> : selectionLost && (catalog === "ready" || catalog === "idle")
            ? <span data-command-changed>{ko ? "목록이 바뀌었어요. 명령을 다시 선택하세요." : "Commands changed. Choose a command again."}</span>
            : (ko ? "명령을 불러오는 중…" : "Loading commands…")}
        </div>}
        {rows.length > 0 && <div role="listbox" id={id} aria-label={ko ? "명령어" : "Commands"}>
        {rows.map((row, i) => <div key={row.name} role="option" id={id + "-" + i} aria-selected={i === index}
          onPointerMove={() => { if (index !== i) select({ query: query!, id: identity(row) }); }}
          onClick={() => pick(row.name)}>
          <strong>{row.name}</strong>
          {row.argumentHint && <span className={styles.syntax}>{row.argumentHint}</span>}
          <span>{row.description}</span>
        </div>)}
        </div>}
      </div>, document.body) : enabled && !notice && !open && !changed &&
        picked?.argumentHint && typeof picked.argumentHint === "string" && trimmed.trimEnd() === picked.name ? (
        <div role="status" data-command-hint className={styles.argumentHint} title={picked.argumentHint}>
          {picked.argumentHint}
        </div>
      ) : null,
  };
}
