"use client";

import { createPortal } from "react-dom";
import { useCallback, useEffect, useRef, useState } from "react";
import type { BrowserAnnotationReceipt, BrowserAnnotationSelection, BrowserAnnotationSession, BrowserAnnotationTarget } from "@shared/browser-annotation";
import menu from "@/components/PanelPopover.module.css";
import styles from "./BrowserAnnotation.module.css";

type Bounds = { x: number; y: number; width: number; height: number };
/** How long a picker outcome notice stays up. It sits under the toolbar button and never covers the page. */
const NOTICE_MS = 6_000;
export function BrowserAnnotation({ target, documentKey, ko, onPrepareOverlay, onOverlayClosed, onComment, getViewportBounds }: {
  target: BrowserAnnotationTarget | null;
  /** The page the owner sees (its URL). A new page retires any picker notice. */
  documentKey?: string;
  ko: boolean;
  onPrepareOverlay: () => Promise<void>;
  onOverlayClosed: () => void;
  onComment: (receipt: BrowserAnnotationReceipt) => boolean | Promise<boolean>;
  getViewportBounds?: () => Bounds | null;
}) {
  const [session, setSession] = useState<BrowserAnnotationSession | null>(null);
  const [selection, setSelection] = useState<BrowserAnnotationSelection | null>(null);
  const [comment, setComment] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [position, setPosition] = useState<{ left: number; top: number }>({ left: 24, top: 80 });
  const button = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const active = useRef<BrowserAnnotationSession | null>(null);
  const epoch = useRef(0);
  const opening = useRef(false);
  const commentRef = useRef(comment); commentRef.current = comment;
  const draftScope = useRef<string | null>(null);
  const drafts = useRef(new Map<string, string>());
  const callbacks = useRef({ onPrepareOverlay, onOverlayClosed, onComment, getViewportBounds });
  callbacks.current = { onPrepareOverlay, onOverlayClosed, onComment, getViewportBounds };
  const stop = useCallback(() => {
    const previous = active.current;
    epoch.current++; active.current = null; opening.current = false;
    setSession(null); setSelection(null); setOpen(false); setBusy(false);
    callbacks.current.onOverlayClosed();
    if (previous) void window.agentlas?.browserAnnotation.stop(previous).catch(() => {});
  }, []);
  useEffect(() => {
    const key = target ? `${target.taskScopeId}:${target.viewId}` : null;
    if (draftScope.current !== key) {
      if (draftScope.current) drafts.current.set(draftScope.current, commentRef.current);
      if (drafts.current.size > 32) drafts.current.delete(drafts.current.keys().next().value!);
      setComment(key ? drafts.current.get(key) ?? "" : "");
      draftScope.current = key;
    }
    stop();
  }, [target?.taskScopeId, target?.viewId, stop]);
  // ★A picker notice is an outcome, not a state: it used to stay up forever
  // ("페이지가 바뀌었거나 선택이 끝났습니다" floating over a blank-looking panel
  // long after the selection ended, owner report 2026-09-28).
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);
  useEffect(() => { if (!active.current) setNotice(null); }, [documentKey, target?.taskScopeId, target?.viewId]);
  useEffect(() => () => { const previous = active.current; epoch.current++; active.current = null; if (previous) void window.agentlas?.browserAnnotation.stop(previous).catch(() => {}); callbacks.current.onOverlayClosed(); }, []);
  useEffect(() => {
    if (!session) return;
    let disposed = false, pending = false;
    const poll = async () => {
      if (pending || opening.current) return;
      pending = true;
      try {
        const result = await window.agentlas.browserAnnotation.selection(session);
        if (disposed || active.current?.sessionId !== session.sessionId) return;
        // With the comment box open, element churn is handled on submit; only
        // an ended session (agent took over, page left) closes it.
        if (!result.ok && open && !["annotation_agent_active", "annotation_navigation_changed", "annotation_session_unavailable"].includes(result.reason ?? "")) return;
        if (!result.ok) {
          // An open comment keeps its text (drafts survive stop()); only the
          // frozen frame and the picker go, so the live page is back at once.
          stop();
          setNotice(result.reason === "annotation_agent_active"
            ? ko ? "에이전트가 이 페이지를 조작하기 시작해 요소 선택을 끝냈습니다." : "An agent started using this page, so element selection ended."
            : result.reason === "annotation_cross_frame_unsupported" || result.reason === "annotation_shadow_frame_unsupported"
            ? ko ? "이 프레임의 요소 선택은 아직 지원하지 않습니다." : "Element selection in this frame is not supported."
            : ko ? "페이지가 바뀌었거나 선택이 끝났습니다. 다시 선택해 주세요." : "The page or selection changed. Select an element again.");
          return;
        }
        // While the comment box is open only the session's survival matters.
        if (open || !result.selection) return;
        opening.current = true;
        const generation = epoch.current;
        const bounds = callbacks.current.getViewportBounds?.();
        const anchor = button.current?.getBoundingClientRect();
        const scale = result.selection.viewportScale ?? 1;
        const x = bounds ? bounds.x + result.selection.element.rect.x * scale : anchor?.left ?? 24;
        const y = bounds ? bounds.y + (result.selection.element.rect.y + result.selection.element.rect.height) * scale + 8 : (anchor?.bottom ?? 72) + 8;
        setPosition({ left: Math.max(12, Math.min(x, window.innerWidth - 286)), top: Math.max(12, Math.min(y, window.innerHeight - 188)) });
        await callbacks.current.onPrepareOverlay();
        if (disposed || epoch.current !== generation || active.current?.sessionId !== session.sessionId) { if (!active.current) callbacks.current.onOverlayClosed(); return; }
        setSelection(result.selection); setOpen(true);
      } catch { if (!disposed) { stop(); setNotice(ko ? "요소 선택에 연결하지 못했습니다." : "Could not connect element selection."); } }
      finally { pending = false; }
    };
    void poll(); const timer = window.setInterval(() => void poll(), open ? 400 : 160);
    return () => { disposed = true; window.clearInterval(timer); };
  }, [session, open, ko, stop]);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  useEffect(() => {
    if (!open) return;
    let waiting = false;
    const finish = () => { if (!waiting) return; waiting = false; stop(); button.current?.focus(); };
    const outside = (event: PointerEvent) => {
      if (popover.current?.contains(event.target as Node) || button.current?.contains(event.target as Node)) return;
      // Keep the native guest hidden until the pointer is released, so dismissal
      // cannot activate the page beneath the frozen screenshot.
      event.preventDefault(); event.stopPropagation(); waiting = true;
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("pointerup", finish, true);
    document.addEventListener("pointercancel", finish, true);
    return () => { document.removeEventListener("pointerdown", outside, true); document.removeEventListener("pointerup", finish, true); document.removeEventListener("pointercancel", finish, true); };
  }, [open, stop]);
  const start = async () => {
    if (active.current) { stop(); return; }
    if (!target || busy) return;
    const generation = ++epoch.current; setBusy(true); setNotice(null);
    try {
      const result = await window.agentlas.browserAnnotation.start(target);
      if (epoch.current !== generation) { if (result.ok) void window.agentlas.browserAnnotation.stop(result.session); return; }
      if (!result.ok) { setNotice(ko ? "페이지를 연 뒤 요소를 선택해 주세요." : "Open the page before selecting an element."); return; }
      active.current = result.session; setSession(result.session);
    } catch { setNotice(ko ? "요소 선택에 연결하지 못했습니다." : "Could not connect element selection."); }
    finally { if (epoch.current === generation) setBusy(false); }
  };
  const submit = async () => {
    if (!selection || !comment.trim() || busy) return;
    const generation = epoch.current; setBusy(true); setNotice(null);
    try {
      const result = await window.agentlas.browserAnnotation.comment({ ...selection, comment });
      if (generation !== epoch.current) return;
      if (!result.ok) { setNotice(ko ? "선택이 바뀌었습니다. 내용을 보관한 채 다시 선택해 주세요." : "The selection changed. Your comment is preserved; select again."); return; }
      const accepted = await callbacks.current.onComment(result.receipt);
      if (generation !== epoch.current) return;
      if (!accepted) { setNotice(ko ? "원래 대화의 입력창에 추가하지 못했습니다. 다시 시도해 주세요." : "Could not add this to the original conversation. Try again."); return; }
      setComment(""); stop(); button.current?.focus();
    } catch { if (generation === epoch.current) setNotice(ko ? "추가하지 못했습니다. 입력 내용은 보관했습니다." : "Could not add the comment. Your text is preserved."); }
    finally { if (generation === epoch.current) setBusy(false); }
  };
  return <span className={styles.root}>
    <button ref={button} type="button" className={styles.button} disabled={!target || busy} aria-pressed={!!session}
      aria-label={ko ? "페이지 요소에 주석 달기" : "Annotate a page element"} title={ko ? "페이지 요소에 주석 달기" : "Annotate a page element"} onClick={() => void start()}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M4 4.6a1.2 1.2 0 0 1 1.6-1.5l14.2 5.1a1.2 1.2 0 0 1 0 2.3l-6.6 2.1-2.2 6.8a1.2 1.2 0 0 1-2.3 0Z"/></svg>
    </button>
    {!open && notice && <span className={styles.notice} role="status">{notice}</span>}
    {open && selection && createPortal(<div ref={popover} role="dialog" aria-label={ko ? "선택한 요소에 주석 달기" : "Comment on selected element"}
      className={`${menu.panelPopover} ${styles.popover}`} style={position} onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); stop(); button.current?.focus(); }
        if (event.key === "Tab") {
          const fields = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("textarea,button:not(:disabled)"));
          const first = fields[0], last = fields.at(-1);
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }
      }}>
      <textarea ref={input} value={comment} onChange={event => setComment(event.target.value)} maxLength={4000}
        aria-label={ko ? "선택한 요소에 대한 요청" : "Comment about the selected element"} placeholder={ko ? "이 부분에 대해 무엇을 할까요?" : "What should we do with this element?"} />
      {notice && <p role="status" className={styles.message}>{notice}</p>}
      <div className={styles.actions}><button type="button" className={menu.panelMenuRow} onClick={() => { stop(); button.current?.focus(); }}>{ko ? "닫기" : "Close"}</button>
        <button type="button" className={menu.panelMenuRow} disabled={busy || !comment.trim()} onClick={() => void submit()}>{ko ? "입력창에 추가" : "Add to message"}</button></div>
    </div>, document.body)}
  </span>;
}
