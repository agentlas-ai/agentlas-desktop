import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { IconAtSign, IconReply } from "@/components/Icon";
import { OneComposerInput, type OneComposerInputHandle, type OneComposerInputProps } from "@/components/one/OneComposerInput";
import type { ChatMember } from "@shared/agents-chat";
import one from "@/components/one/PersonalOneWorkspace.module.css";
import { Avatar, brandName, MemberName } from "./agent-avatar";
import { fold, before, mentionsIn } from "./mention-draft";
import { lastChecked } from "./work-status";
import s from "./room.module.css";

function atCaret(field: HTMLTextAreaElement, members: ChatMember[]) {
  const { value, selectionStart: end, selectionEnd } = field;
  if (end !== selectionEnd) return null;
  const start = Math.max(value.lastIndexOf("@", end - 1), value.lastIndexOf("＠", end - 1));
  if (start < 0 || end <= start) return null;
  if (start && !before.test(fold(value[start - 1]))) {
    const previous = mentionsIn(value.slice(0, start), members).at(-1);
    if (previous?.end !== start) return null;
  }
  const query = value.slice(start + 1, end);
  if (query.length > 35 || /[\r\n]/u.test(query) || /\s$/u.test(query)) return null;
  return { start, end, query: fold(query) };
}

export function mentionText(text: string, members: ChatMember[], editing = false): ReactNode {
  const parts: ReactNode[] = [];
  let offset = 0;
  for (const { at, end, member } of mentionsIn(text, members)) {
    const avatar = <Avatar provider={member.provider} name={member.name} />;
    parts.push(text.slice(offset, at), <span className={s.mention} key={at}>
      {editing ? <span className={s.mark}>{text[at]}{avatar}</span> : <>{avatar}{text[at]}</>}
      {text.slice(at + 1, end)}
    </span>);
    offset = end;
  }
  return offset ? [...parts, text.slice(offset)] : text;
}

type Props = OneComposerInputProps & {
  input: RefObject<OneComposerInputHandle>;
  joined: ChatMember[];
  connected: boolean;
  prediction?: { id: string; until: number; text: string };
  picked: (text: string, at: number, member: ChatMember) => void;
  ko: boolean;
  quoted: boolean;
  cancelQuote: () => void;
};

export function MentionInput({ input, joined, connected, prediction, picked, ko, quoted, cancelQuote, onValueChange, onSubmit, ...props }: Props) {
  const list = useId();
  const [draft, setDraft] = useState("");
  const [cursor, setCursor] = useState<ReturnType<typeof atCaret>>(null);
  const [highlight, setHighlight] = useState("");
  const [dismissed, setDismissed] = useState("");
  const [composing, setComposing] = useState(false);
  const [atEnd, setAtEnd] = useState(true);
  const mirror = useRef<HTMLDivElement>(null);
  const items = !cursor || quoted ? [] : joined.filter(m => fold(m.name).startsWith(cursor.query))
    .sort((a, b) => Number(fold(b.name) === cursor.query) - Number(fold(a.name) === cursor.query));
  const selected = highlight ? items.findIndex(item => item.id === highlight) : 0;
  const active = items[selected];
  const painted = quoted ? draft : mentionText(draft, joined, true);
  const showMirror = painted !== draft;
  const suggestion = !cursor && !quoted && !composing && atEnd && prediction &&
    dismissed !== prediction.id && draft.length < prediction.text.length && prediction.text.startsWith(draft)
    ? prediction : undefined;
  const postId = prediction?.id, until = prediction?.until;
  useEffect(() => {
    if (!postId || !until) return;
    const timer = setTimeout(() => setDismissed(postId), Math.max(0, until - Date.now()));
    return () => clearTimeout(timer);
  }, [postId, until]);
  const sync = () => {
    const el = input.current?.element;
    if (!el || !mirror.current) return;
    mirror.current.style.width = el.clientWidth + "px";
    mirror.current.scrollTop = el.scrollTop;
  };
  useLayoutEffect(() => {
    const el = input.current?.element;
    if (!el || !mirror.current) return;
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => observer.disconnect();
  }, [input, draft, quoted, showMirror]);
  useLayoutEffect(() => {
    if (!active) return;
    // Roster changes can reorder or remove the initially highlighted row.
    if (!highlight) setHighlight(active.id);
    document.getElementById(list + selected)?.scrollIntoView({ block: "nearest" });
  }, [active, list, selected, highlight]);

  function track(el: HTMLTextAreaElement) {
    setAtEnd(el.selectionStart === el.value.length && el.selectionEnd === el.value.length);
    if (quoted || el !== document.activeElement) return;
    const next = atCaret(el, joined);
    if (next?.start !== cursor?.start || next?.end !== cursor?.end || next?.query !== cursor?.query) {
      setCursor(next);
      setHighlight("");
    }
  }
  function replace(start: number, end: number, token: string) {
    const control = input.current;
    const el = control?.element;
    if (!control || !el) return;
    const value = el.value.slice(0, start) + token + el.value.slice(end);
    if (value.length > el.maxLength) return;
    control.focus();
    control.setValue(value);
    if (el.value !== value) return; // Never interrupt an active IME composition.
    el.setSelectionRange(start + token.length, start + token.length);
    setHighlight("");
    setCursor(atCaret(el, joined));
    return value;
  }
  function accept() {
    const el = input.current?.element;
    if (!suggestion || !el || el.value !== draft || el.selectionStart !== draft.length ||
        el.selectionEnd !== draft.length || Date.now() >= suggestion.until) return;
    if (replace(0, draft.length, suggestion.text)) setDismissed(suggestion.id);
  }
  function choose(member: ChatMember) {
    if (!cursor) return;
    const existing = mentionsIn(draft, joined).find(m => m.at === cursor.start);
    const end = Math.max(cursor.end, existing?.end ?? 0);
    const space = /^[\s\p{P}]/u.test(draft.slice(end)) ? "" : " ";
    const text = replace(cursor.start, end, "@" + member.name + space);
    if (text) picked(text, cursor.start, member);
    setCursor(null);
  }
  return <>
    {items.length > 0 && <div id={list} role="listbox" aria-label={ko ? "참여 에이전트" : "Joined agents"} className={s.mentions}>
      {items.map((m, i) => <button type="button" role="option" key={m.id} id={list + i}
        aria-selected={i === selected} tabIndex={-1} onMouseDown={e => e.preventDefault()}
        onMouseMove={() => setHighlight(m.id)} onClick={() => choose(m)}>
        <Avatar name={m.name} provider={m.provider} />
        <span className={s.mentionProfile}>
          <MemberName member={m} members={joined} />
          <small>{brandName(m.provider, ko)} · {lastChecked(m, connected, ko)}</small>
        </span>
      </button>)}
    </div>}
    <div className={one.plus}>
      {quoted ? <span className={one.iconButton}><IconReply size={16} /></span>
        : <button type="button" className={one.iconButton} aria-label={ko ? "에이전트 지목" : "Mention an agent"}
          disabled={!joined.length} onMouseDown={e => e.preventDefault()} onClick={() => {
            const el = input.current?.element;
            if (!el) return;
            if (items.length) { setCursor(null); return; }
            const current = atCaret(el, joined);
            if (current && joined.some(m => fold(m.name).startsWith(current.query))) {
              el.focus(); setCursor(current); setHighlight(""); return;
            }
            const start = el.selectionStart;
            replace(start, el.selectionEnd, start && !before.test(fold(el.value[start - 1])) ? " @" : "@");
          }}><IconAtSign size={16} /></button>}
    </div>
    {showMirror && <div ref={mirror} aria-hidden="true" className={s.mirror}>{painted}{"\u200b"}</div>}
    {suggestion && <div className={s.prediction}>
      <span aria-hidden="true">{draft}</span>{suggestion.text.slice(draft.length)}
      <button type="button" tabIndex={-1} onMouseDown={e => e.preventDefault()} onClick={accept}
        title={ko ? "Tab으로 입력 · Esc로 숨기기" : "Tab to insert · Esc to dismiss"}
        aria-label={(ko ? "제안 입력 " : "Insert suggestion ") + suggestion.text}>Tab</button>
    </div>}
    <OneComposerInput {...props} ref={input} aria-autocomplete={suggestion ? "inline" : "list"}
      placeholder={suggestion ? "" : props.placeholder}
      aria-description={suggestion && (ko ? "Tab으로 입력 · Esc로 숨기기 " : "Tab to insert · Esc to dismiss ") + suggestion.text}
      onCompositionStartCapture={() => setComposing(true)} onCompositionEndCapture={() => setComposing(false)}
      onInput={e => { if (!(e.nativeEvent as InputEvent).isComposing) setComposing(false); }}
      aria-controls={items.length ? list : undefined} aria-activedescendant={active ? list + selected : undefined}
      onValueChange={(text, scope) => {
        setDraft(text);
        const el = input.current?.element;
        if (el) track(el);
        if (!text) setCursor(null);
        onValueChange?.(text, scope);
      }}
      onSelect={e => track(e.currentTarget)} onClick={e => track(e.currentTarget)}
      onScroll={sync} onBlur={() => { setCursor(null); setComposing(false); }}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing || e.keyCode === 229 || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
        if (suggestion && (e.key === "Escape" || e.key === "Tab")) {
          e.preventDefault(); e.stopPropagation();
          if (e.key === "Escape") setDismissed(suggestion.id);
          else if (!e.repeat) accept();
        } else if (e.key === "Escape" && (items.length || quoted)) {
          e.preventDefault(); e.stopPropagation(); setCursor(null);
          if (quoted) cancelQuote();
        } else if (items.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
          e.preventDefault();
          const next = e.key === "ArrowDown" ? selected + 1 : (selected < 0 ? items.length : selected) - 1;
          setHighlight(items[(next + items.length) % items.length].id);
        } else if (items.length && !active && e.key === "Enter") {
          e.preventDefault(); // The highlighted member left while the picker was open.
        } else if (active && e.key === "Tab") {
          e.preventDefault(); choose(active);
        } else if (e.key === "Enter" && e.repeat) e.preventDefault();
      }}
      onSubmit={value => active ? choose(active) : onSubmit(value)} />
  </>;
}
