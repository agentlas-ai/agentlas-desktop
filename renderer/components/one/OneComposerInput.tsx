"use client";

import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef } from "react";
import type { Ref, TextareaHTMLAttributes } from "react";
import { decideComposerEnter, decideComposerWrite, isHangulComposition } from "../../lib/one-composer-ime";
import { noteComposing } from "../../lib/composing";

export type OneComposerValue = string | ((current: string) => string);

export interface OneComposerInputHandle {
  getValue(): string;
  setValue(value: OneComposerValue): void;
  /** Move the native editor before navigation commits or another insertion runs. */
  switchScope(scopeKey: string, explicitValue?: string): void;
  /** Clear only the accepted prompt when a receipt may arrive after further editing. */
  clear(expectedValue?: string): boolean;
  flushDraft(): void;
  focus(options?: FocusOptions): void;
  readonly element: HTMLTextAreaElement | null;
}

export interface OneComposerInputProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>,
  "value" | "defaultValue" | "onChange" | "onSubmit" | "onCompositionStart" | "onCompositionEnd"> {
  scopeKey: string;
  readDraft(scopeKey: string): string;
  writeDraft(scopeKey: string, value: string): void;
  /** Synchronous scoped restore; may carry the next draft into a newly created chat. */
  resolveScopeValue?(nextKey: string, previousKey: string, currentValue: string): string;
  /** Update refs here; parent state should change only for semantic boundaries. */
  onValueChange?(value: string, scopeKey: string): void;
  onSubmit(value: string): void;
  inputRef?: Ref<HTMLTextAreaElement>;
}

function assignInputRef(ref: Ref<HTMLTextAreaElement> | undefined, input: HTMLTextAreaElement | null) {
  if (typeof ref === "function") ref(input);
  else if (ref) (ref as { current: HTMLTextAreaElement | null }).current = input;
}

/** Native editing never schedules a React render of the surrounding conversation. */
export const OneComposerInput = memo(forwardRef<OneComposerInputHandle, OneComposerInputProps>(function OneComposerInput(props, ref) {
  const { scopeKey, readDraft, writeDraft, resolveScopeValue, onValueChange, onSubmit, inputRef,
    onKeyDown, onBlur, rows = 1, ...textareaProps } = props;
  const callbacks = useRef(props);
  // A concurrent render may be abandoned. Native edits must use the last
  // committed handlers, never a submit closure from that unfinished render.
  useLayoutEffect(() => { callbacks.current = props; });
  const initial = useRef<{ key: string; value: string } | null>(null);
  if (!initial.current) initial.current = { key: scopeKey, value: readDraft(scopeKey) };
  const scope = useRef(initial.current.key);
  const value = useRef(initial.current.value);
  const input = useRef<HTMLTextAreaElement | null>(null);
  const dirty = useRef(false);
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sizeFrame = useRef<number | null>(null);
  // True from compositionstart to compositionend. Only the browser's own events change it.
  const composing = useRef(false);
  const lastCompositionEndAt = useRef<number | null>(null);
  // Text of the composition in progress (or the one that just ended), to tell a Hangul commit from a conversion.
  const compositionText = useRef("");
  // An Enter pressed while a Hangul syllable was still composing: send as soon as the IME commits it.
  const sendAfterCommit = useRef<HTMLTextAreaElement | null>(null);
  // That commit's send is scheduled. Chromium on macOS follows the composing Enter with a second, plain Enter keydown;
  // sending on it too made one Enter two submits, and the second (the composer already cleared) read as "stop" while a
  // run was active: the owner's message was applied and the run and its Goal were paused 20 ms later (owner 2026-10-14,
  // room "X Marketing" 10:40:27Z: steer applied .089, turn-stop pause .094).
  const commitSendScheduled = useRef(false);
  // When the commit's send ran: a plain Enter echo arriving after it is swallowed (one-composer-ime.ts, Windows IME).
  const lastCommitSendAt = useRef<number | null>(null);

  const getValue = useCallback(() => input.current?.value ?? value.current, []);
  const flushDraft = useCallback(() => {
    if (draftTimer.current !== null) clearTimeout(draftTimer.current);
    draftTimer.current = null;
    if (!dirty.current) return;
    value.current = getValue();
    callbacks.current.writeDraft(scope.current, value.current);
    dirty.current = false;
  }, [getValue]);
  const resize = useCallback(() => {
    const element = input.current;
    if (!element) return;
    // Measure the real content height. Counting "\n" only ignored soft-wrapped lines, so a long sentence that wrapped
    // onto several visual lines never grew the box (owner 2026-10-12). Collapse first so scrollHeight can shrink too.
    element.style.height = "auto";
    const height = element.scrollHeight;
    element.style.height = `${Math.max(24, Math.min(height, 210))}px`;
    element.style.overflowY = height > 210 ? "auto" : "hidden";
  }, []);
  const scheduleResize = useCallback(() => {
    if (sizeFrame.current !== null) return;
    sizeFrame.current = requestAnimationFrame(() => { sizeFrame.current = null; resize(); });
  }, [resize]);
  const publish = useCallback((next: string, immediate: boolean) => {
    value.current = next;
    dirty.current = true;
    // Publish before notifying Shell: a receipt callback can synchronously inspect this value.
    if (immediate) flushDraft();
    else {
      if (draftTimer.current !== null) clearTimeout(draftTimer.current);
      draftTimer.current = setTimeout(flushDraft, 150);
    }
    callbacks.current.onValueChange?.(next, scope.current);
    scheduleResize();
  }, [flushDraft, scheduleResize]);
  const setValue = useCallback((update: OneComposerValue) => {
    const current = getValue();
    const next = typeof update === "function" ? update(current) : update;
    // A background update never overwrites what the owner is typing: same text is not rewritten, and nothing is
    // written in the middle of an IME composition (that ends the composition and drops the syllable being built).
    if (decideComposerWrite({ current, next, composing: composing.current }) === "skip") return;
    if (input.current) input.current.value = next;
    publish(next, true);
  }, [getValue, publish]);
  const switchScope = useCallback((nextKey: string, explicitValue?: string) => {
    const previousKey = scope.current;
    const previousValue = getValue();
    flushDraft();
    const next = explicitValue !== undefined ? explicitValue
      : callbacks.current.resolveScopeValue
        ? callbacks.current.resolveScopeValue(nextKey, previousKey, previousValue)
        : callbacks.current.readDraft(nextKey);
    scope.current = nextKey;
    if (input.current) input.current.value = next;
    composing.current = false;
    lastCompositionEndAt.current = null;
    publish(next, true);
  }, [getValue, flushDraft, publish]);
  useImperativeHandle(ref, () => ({
    getValue, setValue, switchScope, flushDraft,
    clear(expectedValue) {
      if (expectedValue !== undefined && getValue() !== expectedValue) return false;
      setValue("");
      return true;
    },
    focus(options) { input.current?.focus(options); },
    get element() { return input.current; },
  }), [getValue, setValue, switchScope, flushDraft]);

  const mountInput = useCallback((element: HTMLTextAreaElement | null) => {
    // Capture native edits before React detaches the node during unmount.
    if (!element && input.current) value.current = input.current.value;
    input.current = element;
    assignInputRef(callbacks.current.inputRef, element);
  }, []);
  useLayoutEffect(() => {
    if (scope.current !== scopeKey) {
      switchScope(scopeKey);
    } else {
      callbacks.current.onValueChange?.(getValue(), scope.current);
    }
    resize();
  }, [scopeKey, getValue, switchScope, resize]);
  // Soft-wrap points move when the box gets wider or narrower, so the height has to follow the width too.
  useEffect(() => {
    const element = input.current;
    if (!element || typeof ResizeObserver === "undefined") return undefined;
    let width = element.clientWidth;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth !== width) { width = element.clientWidth; scheduleResize(); }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [scheduleResize]);
  useEffect(() => {
    const onVisibility = () => { if (document.visibilityState === "hidden") flushDraft(); };
    window.addEventListener("pagehide", flushDraft);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      flushDraft();
      if (sizeFrame.current !== null) cancelAnimationFrame(sizeFrame.current);
      window.removeEventListener("pagehide", flushDraft);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [flushDraft]);

  return <textarea
    {...textareaProps}
    ref={mountInput}
    rows={rows}
    defaultValue={initial.current.value}
    onChange={event => {
      // An input event that is not part of a composition proves no composition is open, even if compositionend was
      // missed (the textarea was re-mounted or lost focus mid-composition). A stuck flag would swallow every Enter.
      if (!(event.nativeEvent as InputEvent).isComposing) composing.current = false;
      publish(event.currentTarget.value, false);
      if (event.currentTarget.value) noteComposing(null);
    }}
    onCompositionStart={() => { composing.current = true; }}
    onCompositionUpdate={event => { compositionText.current = event.data ?? ""; }}
    onCompositionEnd={() => {
      // Chromium sends compositionend before the Enter keydown that committed it; the keydown handler reads this time.
      composing.current = false;
      lastCompositionEndAt.current = performance.now();
      if (sendAfterCommit.current) {
        const target = sendAfterCommit.current;
        sendAfterCommit.current = null;
        commitSendScheduled.current = true;
        // The committed syllable reaches the textarea value after this event; send on the next task.
        window.setTimeout(() => {
          commitSendScheduled.current = false;
          lastCommitSendAt.current = performance.now();
          flushDraft();
          if (target.value.trim()) callbacks.current.onSubmit(target.value);
        }, 0);
      }
    }}
    onBlur={event => { composing.current = false; flushDraft(); callbacks.current.onBlur?.(event); }}
    onKeyDown={event => {
      callbacks.current.onKeyDown?.(event);
      if (event.defaultPrevented) return;
      const decision = decideComposerEnter({
        key: event.key,
        shiftKey: event.shiftKey,
        isComposing: event.nativeEvent.isComposing,
        keyCode: event.keyCode,
        msSinceCompositionEnd: lastCompositionEndAt.current === null ? null : performance.now() - lastCompositionEndAt.current,
        committedHangul: isHangulComposition(compositionText.current),
        msSinceCommitSend: lastCommitSendAt.current === null ? null : performance.now() - lastCommitSendAt.current,
      });
      // The IME still holds this Enter: let it commit the syllable, then send from compositionend.
      if (decision === "send-after-commit") { sendAfterCommit.current = event.currentTarget; return; }
      if (decision === "ignore") return;
      event.preventDefault();
      // The plain Enter that follows a composing Enter: the commit already scheduled this send.
      if (decision === "swallow" || commitSendScheduled.current) return;
      // A composing Enter whose compositionend never came must not send a later syllable on its own.
      sendAfterCommit.current = null;
      // This key was not composing, so no composition is open: a flag left over from a missed compositionend must not
      // make the clear that follows a send a no-op.
      composing.current = false;
      flushDraft();
      callbacks.current.onSubmit(event.currentTarget.value);
    }}
  />;
}));
