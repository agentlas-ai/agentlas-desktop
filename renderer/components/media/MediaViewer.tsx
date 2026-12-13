"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IconChevronLeft, IconChevronRight, IconClose } from "../Icon";
import type { MediaStripItem } from "./MediaStrip";
import styles from "./MediaStrip.module.css";

type View = { scale: number; x: number; y: number };
const fit: View = { scale: 1, x: 0, y: 0 };

function contained(img: HTMLImageElement, scale: number, x: number, y: number): View {
  const stage = img.parentElement!;
  const clamp = (value: number, extent: number, viewport: number) => {
    const limit = Math.max(0, (extent * scale - viewport) / 2);
    return Math.max(-limit, Math.min(limit, value));
  };
  return { scale, x: clamp(x, img.offsetWidth, stage.clientWidth), y: clamp(y, img.offsetHeight, stage.clientHeight) };
}

/**
 *
 * trackpad swipe move between the items, Esc or × closes, focus returns to the tile that opened it.
 */
export function MediaViewer({ items, start, locale, onClose }: {
  items: readonly MediaStripItem[];
  start: number;
  locale: "ko" | "en";
  onClose: () => void;
}) {
  const [index, setIndex] = useState(() => Math.max(0, Math.min(items.length - 1, start)));
  const closeRef = useRef<HTMLButtonElement>(null);
  const swipe = useRef<{ x: number; y: number; id: number } | null>(null);
  const wheel = useRef({ dx: 0, at: 0 });
  const item = items[index];
  const image = useRef<HTMLImageElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const [view, setView] = useState(fit);
  const zoomed = view.scale > 1;

  useLayoutEffect(() => {
    const reset = () => {
      drag.current = swipe.current = null;
      wheel.current.dx = 0;
      setView(fit);
    };
    reset();
    window.addEventListener("resize", reset);
    return () => window.removeEventListener("resize", reset);
  }, [index, item?.key, item?.src]);

  function toggleZoom(point?: { clientX: number; clientY: number }) {
    drag.current = swipe.current = null;
    wheel.current.dx = 0;
    const img = image.current;
    if (zoomed) { setView(fit); return; }
    if (!img?.naturalWidth) return;
    const rect = img.getBoundingClientRect();
    if (!rect.width) return;
    const actual = img.naturalWidth / rect.width;
    const scale = actual > 1.5 ? actual : 2.5;
    const dx = point ? rect.left + rect.width / 2 - point.clientX : 0;
    const dy = point ? rect.top + rect.height / 2 - point.clientY : 0;
    setView(contained(img, scale, dx * (scale - 1), dy * (scale - 1)));
  }

  const go = useCallback((delta: number) => {
    setIndex((current) => Math.max(0, Math.min(items.length - 1, current + delta)));
  }, [items.length]);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); return; }
      if (event.key === "ArrowLeft") { event.preventDefault(); event.stopPropagation(); go(-1); return; }
      if (event.key === "ArrowRight") { event.preventDefault(); event.stopPropagation(); go(1); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => { window.removeEventListener("keydown", onKey, true); opener?.focus?.({ preventScroll: true }); };
  }, [go, onClose]);

  useEffect(() => { if (index >= items.length) setIndex(Math.max(0, items.length - 1)); }, [index, items.length]);

  if (!item) return null;
  const ko = locale === "ko";
  const zoomLabel = zoomed ? (ko ? "화면에 맞추기" : "Fit to screen") : (ko ? "확대" : "Zoom in");
  return createPortal(
    <div
      className={styles.viewer}
      role="dialog"
      aria-modal="true"
      aria-label={item.name}
      data-media-viewer="true"
      data-media-viewer-index={index}
      onPointerCancel={() => { swipe.current = drag.current = null; }}
      onPointerDown={(event) => { if (!zoomed) swipe.current = { x: event.clientX, y: event.clientY, id: event.pointerId }; }}
      onPointerUp={(event) => {
        const begun = swipe.current;
        swipe.current = null;
        if (!begun || begun.id !== event.pointerId) return;
        const dx = event.clientX - begun.x, dy = event.clientY - begun.y;
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4) go(dx < 0 ? 1 : -1);
      }}
      onWheel={(event) => {
        if (zoomed || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
        const now = Date.now();
        if (now - wheel.current.at > 400) wheel.current.dx = 0;
        wheel.current.at = now;
        wheel.current.dx += event.deltaX;
        if (Math.abs(wheel.current.dx) > 90) { go(wheel.current.dx > 0 ? 1 : -1); wheel.current.dx = 0; wheel.current.at = now + 350; }
      }}
    >
      <div className={styles.viewerBar}>
        <span className={styles.viewerTitle}>{item.name}</span>
        <span className={styles.viewerCount}>{index + 1} / {items.length}</span>
        {item.kind === "image" && item.src && (
          <button type="button" className={styles.viewerClose} aria-label={zoomLabel} title={zoomLabel} onClick={() => toggleZoom()}>
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="10" cy="10" r="7" />
              <path d="M15 15l6 6M7 10h6" />
              {!zoomed && <path d="M10 7v6" />}
            </svg>
          </button>
        )}
        <button ref={closeRef} type="button" className={styles.viewerClose} aria-label={ko ? "닫기" : "Close"} onClick={onClose}>
          <IconClose size={20} />
        </button>
      </div>
      <div className={styles.viewerStage} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
        {item.kind === "video" && item.src ? (
          // eslint-disable-next-line jsx-a11y/media-has-caption
          <video key={item.key} className={styles.viewerVideo} src={item.src} poster={item.thumbSrc} controls autoPlay playsInline preload="metadata" />
        ) : item.kind === "image" && item.src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={item.key} ref={image} className={styles.viewerImage} src={item.src} alt={item.name} draggable={false}
            data-zoomed={zoomed}
            style={zoomed ? { transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` } : undefined}
            onDoubleClick={toggleZoom}
            onPointerDown={(event) => {
              if (!zoomed || event.button !== 0 || drag.current) return;
              if (event.isTrusted) event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = { id: event.pointerId, x: event.clientX - view.x, y: event.clientY - view.y };
            }}
            onPointerMove={(event) => {
              const start = drag.current;
              if (start?.id !== event.pointerId) return;
              setView(contained(event.currentTarget, view.scale, event.clientX - start.x, event.clientY - start.y));
            }}
            onPointerUp={(event) => { if (drag.current?.id === event.pointerId) drag.current = null; }}
            onLostPointerCapture={(event) => { if (drag.current?.id === event.pointerId) drag.current = null; }}
          />
        ) : (
          <div className={styles.viewerFile}>
            <span>{item.name}</span>
            {item.meta && <span style={{ opacity: .7 }}>{item.meta}</span>}
            {item.onOpenFile && <button type="button" onClick={item.onOpenFile}>{ko ? "열기" : "Open"}</button>}
          </div>
        )}
        <button type="button" className={styles.viewerNav} data-dir="prev" aria-label={ko ? "이전" : "Previous"} disabled={index === 0} onClick={() => go(-1)}>
          <IconChevronLeft size={22} />
        </button>
        <button type="button" className={styles.viewerNav} data-dir="next" aria-label={ko ? "다음" : "Next"} disabled={index >= items.length - 1} onClick={() => go(1)}>
          <IconChevronRight size={22} />
        </button>
      </div>
      <div className={styles.viewerDots} aria-hidden="true">
        {items.length <= 30 && items.map((entry, position) => <span key={entry.key} className={styles.viewerDot} data-active={position === index ? "true" : "false"} />)}
      </div>
    </div>,
    document.body,
  );
}
