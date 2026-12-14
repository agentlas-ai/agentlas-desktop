"use client";

import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { IconCheck, IconChevronLeft, IconChevronRight } from "@/components/Icon";
import featured from "@/components/plugins/ToolsUi.module.css";
import styles from "./ConnectorCarousel.module.css";

const PAGE_SIZE = 4;

export interface ConnectorCarouselItem {
  id: string;
  content: ReactNode;
}

export interface ConnectorCarouselProps {
  title: string;
  locale: "ko" | "en";
  items: readonly ConnectorCarouselItem[];
  action?: ReactNode;
  footer?: ReactNode;
  layout?: "row" | "grid";
}

export function ConnectorCarousel({ title, locale, items, action, footer, layout = "row" }: ConnectorCarouselProps) {
  const headingId = useId();
  const viewportId = useId();
  const viewportRef = useRef<HTMLDivElement>(null);
  const [selectedPage, setSelectedPage] = useState(0);
  const pageCount = Math.ceil(items.length / PAGE_SIZE);
  const page = Math.min(selectedPage, Math.max(0, pageCount - 1));
  const ko = locale === "ko";

  useEffect(() => {
    if (selectedPage !== page) setSelectedPage(page);
  }, [page, selectedPage]);

  function moveTo(next: number) {
    const view = viewportRef.current;
    if (!view || next < 0 || next >= pageCount) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    view.scrollTo({ left: next * view.clientWidth, behavior: reduceMotion ? "auto" : "smooth" });
  }

  function handleViewportKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey) return;
    const destinations: Record<string, number> = {
      ArrowLeft: page - 1,
      ArrowRight: page + 1,
      Home: 0,
      End: pageCount - 1,
    };
    const next = destinations[event.key];
    if (typeof next !== "number") return;
    event.preventDefault();
    moveTo(next);
  }

  if (!items.length) return null;

  return (
    <section className={styles.section} aria-labelledby={headingId}>
      <header className={styles.header}>
        <h2 className={styles.heading} id={headingId}>{title}</h2>
        <div className={styles.controls}>
          {pageCount > 1 && (
            <div className={styles.pager} aria-label={ko ? "페이지 이동" : "Change page"}>
              <button type="button" className={styles.arrow} aria-controls={viewportId} aria-disabled={page === 0}
                aria-label={ko ? "이전 페이지" : "Previous page"} onClick={() => moveTo(page - 1)}>
                <IconChevronLeft size={16} />
              </button>
              <span className={styles.count} role="status" aria-label={ko ? `${pageCount}개 중 ${page + 1}페이지` : `Page ${page + 1} of ${pageCount}`}>
                {page + 1} / {pageCount}
              </span>
              <button type="button" className={styles.arrow} aria-controls={viewportId} aria-disabled={page === pageCount - 1}
                aria-label={ko ? "다음 페이지" : "Next page"} onClick={() => moveTo(page + 1)}>
                <IconChevronRight size={16} />
              </button>
            </div>
          )}
          {action && <div className={styles.sectionAction}>{action}</div>}
        </div>
      </header>
      <div className={styles.viewport} data-layout={layout} id={viewportId} ref={viewportRef}
        role="group" aria-labelledby={headingId} tabIndex={pageCount > 1 ? 0 : undefined}
        onKeyDown={handleViewportKey} onScroll={(event) => {
          const { clientWidth, scrollLeft } = event.currentTarget;
          if (!clientWidth) return;
          setSelectedPage(Math.max(0, Math.min(pageCount - 1, Math.round(scrollLeft / clientWidth))));
        }}>
        {Array.from({ length: pageCount }, (_, index) => {
          const entries = items.slice(index * PAGE_SIZE, (index + 1) * PAGE_SIZE);
          return (
            <ul className={styles.page} key={entries[0].id} aria-hidden={index !== page || undefined}
              ref={(panel) => { if (panel) panel.inert = index !== page; }}>
              {entries.map(({ id, content }) => <li className={styles.item} key={id}>{content}</li>)}
            </ul>
          );
        })}
      </div>
      {footer && <div className={styles.footer}>{footer}</div>}
    </section>
  );
}

export interface ConnectorCarouselCardProps {
  name: string;
  logo: ReactNode;
  maker: string;
  state?: { label: string; tone: "neutral" | "positive" | "pending" | "muted" };
  detail: string;
  metadata?: ReactNode;
  action?: ReactNode;
}

export function ConnectorCarouselCard({ name, logo, maker, state, detail, metadata, action }: ConnectorCarouselCardProps) {
  const connected = state?.tone === "positive";
  return (
    <article className={`${featured.featuredCard} ${styles.connectorCard}`}>
      <div className={featured.featuredHeading}>
        <span className={styles.cardLogo} aria-hidden="true">{logo}</span>
        <div className={featured.featuredTitle}>
          <h3 className={featured.featuredName} title={name}>{name}</h3>
          <span className={`${featured.featuredMaker} ${styles.cardMaker}`} title={maker}>{maker}</span>
        </div>
      </div>
      <p className={featured.featuredDescription} title={detail}>{detail}</p>
      <div className={featured.featuredFooter}>
        <div className={`${featured.featuredMetadata} ${styles.cardMetadata}`}>
          {state && !connected && <span>{state.label}</span>}
          {metadata}
        </div>
        <div className={styles.cardAction}>
          {connected ? <span className={featured.featuredStatus}><IconCheck size={13} />{state.label}</span> : action}
        </div>
      </div>
    </article>
  );
}
