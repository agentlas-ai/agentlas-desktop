"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { tFor, useT } from "@/lib/i18n";
import { useDismissibleLayer } from "@/lib/use-dismissible-layer";
import { OneBrandMark } from "./OneBrand";
import { IconApps, IconChevronDown } from "@/components/Icon";
import { AttentionDot } from "@/components/AttentionDot";
import { attentionLabel, openAttentionEntry, useAttention, type AttentionChatEntry } from "@/lib/attention";
import styles from "./ProductModeMenu.module.css";

// Agentlas 2.0: "One" in this menu is the personal agent. Rooms and chats open from Home's tree, so this menu always goes to the
// personal agent's own screen (the remembered return address of older runs was a room or chat; it is no longer read).
const PERSONAL_ONE_ROUTE = "/one?personal=1";

export function ProductModeMenu({
  current,
  compact = false,
  darkText = false,
  locale: localeOverride,
}: {
  current: "one" | "work";
  compact?: boolean;
  darkText?: boolean;
  locale?: "ko" | "en";
}) {
  const { locale } = useT();
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const activeLocale = localeOverride ?? locale;
  /*
   * ★화면 밖에서 오너를 기다리는 것 — 시트·칩 대신 이 전환기에 파란 점 하나(오너 2026-09-29).
   * 트리거의 점을 누르면 첫 대기 대화로 간다. 펼친 목록에서는 제품별·대화별로 같은 점을 보인다.
   */
  const attention = useAttention(pathname);
  const firstEntry: AttentionChatEntry | null = attention.entries.find((entry) => entry.approvals > 0)
    ?? attention.entries[0] ?? null;
  const surfaceLabel = (name: string, counts: { approvals: number; results: number }) => {
    const extra = attentionLabel(counts, activeLocale);
    return extra ? `${name}, ${extra}` : name;
  };
  const entryTitle = (entry: AttentionChatEntry) => entry.label?.trim()
    || (entry.orphan
      ? (activeLocale === "ko" ? "대화 밖 요청" : "Request outside a chat")
      : entry.href === "/build"
        ? (activeLocale === "ko" ? "에이전트 빌드" : "Agent build")
        : (activeLocale === "ko" ? "제목 없는 대화" : "Untitled conversation"));
  const [open, setOpen] = useState(false);
  const oneHref = PERSONAL_ONE_ROUTE;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const keyboardOpenRef = useRef(false);
  useDismissibleLayer({
    open,
    roots: [triggerRef, menuRef],
    onDismiss: () => setOpen(false),
    restoreFocusRef: triggerRef,
    dismissOnFocusLeave: true,
  });
  useEffect(() => {
    if (!open || !keyboardOpenRef.current) return;
    keyboardOpenRef.current = false;
    requestAnimationFrame(() => {
      const items = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
      const activeItem = menuRef.current?.querySelector<HTMLButtonElement>('[aria-current="page"]');
      (activeItem ?? items?.[0])?.focus();
    });
  }, [open]);
  const productName = current === "one" ? "Agentlas One" : "Agentlas Work";

  const navigate = (href: string) => {
    setOpen(false);
    router.push(href);
  };

  const handleOptionKeyDown = (event: KeyboardEvent<HTMLButtonElement>, activate: () => void) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      activate();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
    const index = items.indexOf(event.currentTarget);
    const nextIndex = event.key === "Home"
      ? 0
      : event.key === "End"
        ? items.length - 1
        : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[nextIndex]?.focus();
  };

  const toggleMenu = (event: MouseEvent<HTMLButtonElement>) => {
    const nextOpen = !open;
    keyboardOpenRef.current = nextOpen && event.detail === 0;
    setOpen(nextOpen);
  };

  return (
    <div className={`${styles.root} ${compact ? styles.compact : ""} ${darkText ? styles.dark : ""}`} data-product-mode-menu={current}>
      <button
        ref={triggerRef}
        type="button"
        className={styles.trigger}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls="agentlas-product-mode-menu"
        aria-label={`${productName}, ${tFor(activeLocale, "one.mode.switch_title")}`}
        onClick={toggleMenu}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            keyboardOpenRef.current = true;
            setOpen(true);
          } else if ((event.key === "Enter" || event.key === " ") && !open) {
            keyboardOpenRef.current = true;
          }
        }}
        // The hint for this title is drawn by TooltipHost below the trigger, right over the first item of the open
        // list ("One" was hidden on Windows, 2026-10-24). TooltipHost takes it down when the trigger is pressed and
        // never shows it while aria-expanded is true. The open trigger also asks for no title. aria-label keeps the name.
        title={open ? undefined : tFor(activeLocale, "one.mode.switch_title")}
      >
        {compact && (current === "one" ? <OneBrandMark size="small" /> : <span className={styles.mark} aria-hidden="true"><IconApps size={15} /></span>)}
        <span className={styles.copy}>
          <strong>{productName}</strong>
        </span>
        <span className={styles.chevron} aria-hidden="true"><IconChevronDown size={13} /></span>
      </button>
      {firstEntry && (
        <AttentionDot
          counts={{ approvals: attention.approvals, results: attention.results }}
          locale={activeLocale}
          className={styles.triggerDot}
          testId="product-mode-attention-dot"
          onClick={() => { setOpen(false); void openAttentionEntry(firstEntry, (href) => router.push(href)); }}
        />
      )}
      {open && (
        <div id="agentlas-product-mode-menu" ref={menuRef} className={styles.menu} role="menu" aria-label={tFor(activeLocale, "one.mode.menu_aria")}>
          <button
            id="agentlas-product-mode-one"
            className={styles.option}
            type="button"
            role="menuitem"
            aria-label={surfaceLabel("One", attention.bySurface.one)}
            aria-describedby="agentlas-product-mode-one-help"
            aria-current={current === "one" ? "page" : undefined}
            onClick={() => navigate(oneHref)}
            onKeyDown={(event) => handleOptionKeyDown(event, () => navigate(oneHref))}
          >
            <span className={styles.optionIcon} aria-hidden="true"><OneBrandMark size="small" className={styles.optionOneMark} /></span>
            <span className={styles.optionCopy}><strong>One</strong><AttentionDot counts={attention.bySurface.one} locale={activeLocale} className={styles.optionDot} testId="product-mode-attention-one" /><small id="agentlas-product-mode-one-help">{tFor(activeLocale, "one.mode.one_sub")}</small></span>
            {current === "one" && <span className={styles.check} aria-hidden="true">✓</span>}
          </button>
          <button
            id="agentlas-product-mode-work"
            className={styles.option}
            type="button"
            role="menuitem"
            aria-label={surfaceLabel("Work", attention.bySurface.work)}
            aria-describedby="agentlas-product-mode-work-help"
            aria-current={current === "work" ? "page" : undefined}
            onClick={() => navigate("/workspace")}
            onKeyDown={(event) => handleOptionKeyDown(event, () => navigate("/workspace"))}
          >
            <span className={styles.optionIcon} aria-hidden="true"><IconApps size={18} /></span>
            <span className={styles.optionCopy}><strong>Work</strong><AttentionDot counts={attention.bySurface.work} locale={activeLocale} className={styles.optionDot} testId="product-mode-attention-work" /><small id="agentlas-product-mode-work-help">{tFor(activeLocale, "one.mode.work_sub")}</small></span>
            {current === "work" && <span className={styles.check} aria-hidden="true">✓</span>}
          </button>
          {attention.entries.length > 0 && (
            <>
              <div className={styles.attentionHead} role="presentation">{activeLocale === "ko" ? "확인이 필요한 곳" : "Needs you"}</div>
              {attention.entries.slice(0, 6).map((entry) => {
                const title = entryTitle(entry);
                const where = entry.surface === "one" ? "One" : entry.surface === "work" ? "Work" : "";
                return (
                  <button
                    key={`${entry.chatId ?? entry.href ?? "orphan"}:${title}`}
                    className={`${styles.option} ${styles.attentionOption}`}
                    type="button"
                    role="menuitem"
                    data-attention-entry={entry.chatId ?? entry.href ?? "orphan"}
                    aria-label={`${title}${where ? ` (${where})` : ""}, ${attentionLabel(entry, activeLocale)}`}
                    onClick={() => { setOpen(false); void openAttentionEntry(entry, (href) => router.push(href)); }}
                    onKeyDown={(event) => handleOptionKeyDown(event, () => { setOpen(false); void openAttentionEntry(entry, (href) => router.push(href)); })}
                  >
                    <span className={styles.attentionWhere} aria-hidden="true">{where}</span>
                    <span className={styles.attentionTitle}>{title}</span>
                    <AttentionDot counts={entry} locale={activeLocale} className={styles.attentionEntryDot} />
                  </button>
                );
              })}
            </>
          )}
        </div>
      )}
    </div>
  );
}
