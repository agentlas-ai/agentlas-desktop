"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { cliModelTagLabel } from "@shared/models";
import { sameRuntimeIdentity } from "@shared/runtime-selection";
import type { RuntimeStatus } from "@shared/types";
import { platformOfNavigator, unconfinedWriteWarning } from "@shared/runtime-confinement";
import { llmLogoSrc } from "@/lib/llm-logo";
import { effortOptions } from "@/lib/effort-label";
import { oneEffortLabel, withOneRuntimeSelection } from "@/lib/one-runtime-chip";
import { IconCheck, IconChevronLeft, IconChevronRight, IconRefresh, IconSearch, IconSparkles } from "../Icon";
import type { OneComposerModelOption } from "./OneComposerControls";
import css from "./ComposerModelMenu.module.css";

export function ModelMark({ src }: { src?: string | null }) {
  return src ? <img width={14} height={14} alt="" src={src} className={css.mark} /> : <IconSparkles size={14} />;
}

export function effortText(runtime: RuntimeStatus | null) {
  const id = runtime?.effort;
  if (!id || (runtime?.efforts && !runtime.efforts.some(item => item.id === id))) return "";
  const own = runtime?.efforts?.find(item => item.id === id);
  return own ? effortOptions([own])[0]!.label : oneEffortLabel(id);
}

export function ModelCaption({ runtime, label, pending }: { runtime: RuntimeStatus | null; label: string; pending?: boolean }) {
  const effort = effortText(runtime);
  return <>
    <ModelMark src={runtime && llmLogoSrc(runtime)} />
    <span data-fit-label>{label}{effort && <small className={css.effort}> {effort}</small>}{pending && " …"}</span>
  </>;
}

type Row = OneComposerModelOption & { key: string };
type Props = {
  ko: boolean;
  rows: Row[];
  runtime: RuntimeStatus | null;
  selectedId?: string | null;
  write: boolean;
  query: string;
  search: (text: string) => void;
  select: (runtime: RuntimeStatus, model: string, effort?: string) => void;
  usage: () => void;
  reset?: () => void;
};

export function ComposerModelMenu({ ko, rows, runtime, selectedId, write, query, search, select, usage, reset }: Props) {
  const [detail, setDetail] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const last = useRef<string | null>(null);
  const focused = rows.find(row => row.key === detail);
  const isPicked = (row: Row) => sameRuntimeIdentity(runtime, row.runtime) && selectedId === row.id;
  // Exact versions sit under their alias (its arrow opens them), so the list stays one row per model. A search shows every match.
  const aliasOf = (row: Row) => row.versionOf ? rows.find(other => other.id === row.versionOf && sameRuntimeIdentity(other.runtime, row.runtime)) : undefined;
  const versionsOf = (row: Row) => rows.filter(other => other.versionOf === row.id && sameRuntimeIdentity(other.runtime, row.runtime));
  const listed = query.trim() ? rows : rows.filter(row => !aliasOf(row) || isPicked(row));
  const versions = focused ? versionsOf(focused) : [];
  // Re-resolve by full provider identity after every catalog update. Never
  // write a model just because the owner opened its effort choices.
  const target = (row: Row) => withOneRuntimeSelection(row.runtime, row.id,
    isPicked(row) ? runtime?.effort ?? null : undefined);
  const destination = focused && target(focused);
  const warningFor = (row: Row) => unconfinedWriteWarning(row.runtime, write ? "write" : undefined,
    platformOfNavigator(navigator.platform), ko ? "ko" : "en");
  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    if (detail && !focused) { setDetail(null); return; }
    const back = !detail && last.current
      ? Array.from(node.querySelectorAll<HTMLButtonElement>("[data-effort-key]")).find(b => b.dataset.effortKey === last.current)
      : null;
    const initial = back ?? node.querySelector<HTMLElement>("input, button[aria-pressed=true]:enabled")
      ?? node.querySelector<HTMLElement>("button[data-choice]:enabled");
    initial?.focus({ preventScroll: true });
    initial?.scrollIntoView({ block: "nearest" });
    last.current = detail;
  }, [detail, Boolean(focused), searching, rows.length > 0]);
  return <div ref={root} className={css.menu} onKeyDown={event => {
    if (event.key === "ArrowLeft" && detail) { event.preventDefault(); setDetail(null); return; }
    if (event.key === "ArrowRight" && !detail && event.target instanceof HTMLButtonElement) {
      const arrow = event.target.parentElement?.querySelector<HTMLButtonElement>("[data-effort-key]");
      if (arrow) { event.preventDefault(); arrow.click(); }
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const choices = Array.from(root.current!.querySelectorAll<HTMLButtonElement>("button[data-choice]:enabled"));
      if (!choices.length) return;
      event.preventDefault();
      const index = choices.indexOf(event.target as HTMLButtonElement);
      // From outside the list (the search field) ArrowDown enters at the first choice and ArrowUp at the last one.
      const next = index < 0 ? (event.key === "ArrowDown" ? 0 : choices.length - 1)
        : (index + (event.key === "ArrowDown" ? 1 : -1) + choices.length) % choices.length;
      choices[next].focus();
    }
  }}>
    {focused && destination ? <>
      <button className={css.back} type="button" onClick={() => setDetail(null)}>
        <IconChevronLeft size={14} />{focused.label}
      </button>
      {warningFor(focused) && <div className={css.meta}>{warningFor(focused)}</div>}
      {/* The level first: it is changed far more often than the version, and a long list of versions would push it away. */}
      {Boolean(destination.efforts?.length) && <div className={css.heading}>{ko ? "추론 강도" : "Reasoning effort"}</div>}
      {destination.efforts?.length ? [{ id: "", label: ko ? "기본" : "Default" }, ...destination.efforts].map(level =>
        <button type="button" key={level.id} className={css.pick} data-choice
          disabled={Boolean(focused.runtime.signInRequired)}
          aria-pressed={isPicked(focused) && (destination.effort ?? "") === level.id}
          onClick={() => select(focused.runtime, focused.id, level.id)}>
          {level.label}{isPicked(focused) && (destination.effort ?? "") === level.id && <IconCheck size={13} />}
        </button>) : null}
      {versions.length > 0 && <>
        <div className={css.heading}>{ko ? "버전" : "Version"}</div>
        {[focused, ...versions].map(row => <button type="button" key={row.key} className={css.pick} data-choice data-model-version={row.id}
          disabled={Boolean(row.runtime.signInRequired)} aria-pressed={isPicked(row)}
          onClick={() => select(row.runtime, row.id, runtime?.effort && target(row).efforts?.some(item => item.id === runtime.effort)
            && (isPicked(focused) || versions.some(isPicked)) ? runtime.effort : undefined)}>
          <span className={css.name}>{row === focused ? cliModelTagLabel("newest", ko ? "ko" : "en") : row.label}
            {row === focused && <small className={css.effort}> {row.label}</small>}</span>
          {isPicked(row) && <IconCheck size={13} />}
        </button>)}
      </>}
    </> : <>
      <div className={css.heading}>
        {searching ? <input type="search" value={query} aria-label={ko ? "모델 검색" : "Search models"}
          placeholder={ko ? "모델 검색" : "Search models"} onChange={event => search(event.target.value)} />
          : ko ? "모델" : "Model"}
        <button type="button" aria-label={ko ? "모델 검색" : "Search models"} aria-pressed={searching}
          onClick={() => { search(""); setSearching(!searching); }}><IconSearch size={13} /></button>
      </div>
      <div data-one-composer-scroll="model" className={css.rows}>
        {!listed.length && <p role="status">{query ? ko ? "검색 결과 없음" : "No matches" : ko ? "사용 가능한 모델 없음" : "No models available"}</p>}
        {listed.map(row => {
          const active = isPicked(row);
          const model = target(row);
          const label = effortText(model);
          const supports = Boolean(model.efforts?.length) || versionsOf(row).length > 0;
          const warning = warningFor(row);
          // "Always the newest" tells an alias from the pinned version of the same name; alone in the list it says nothing new.
          const tag = row.tag === "newest" && !listed.some(other => other !== row && other.label === row.label) ? "" : cliModelTagLabel(row.tag, ko ? "ko" : "en");
          const meta = [tag && (listed.some(other => other !== row && other.label === row.label)
            || !["Codex", "Claude", "Antigravity", "Kimi", "Grok", row.runtime.label].includes(tag)) ? tag : "",
            row.runtime.signInRequired ? ko ? "로그인 필요" : "Sign-in needed" : "", warning].filter(Boolean).join(" · ");
          return <div key={row.key} className={css.line}>
            <button type="button" className={css.pick} data-choice disabled={Boolean(row.runtime.signInRequired)}
              title={[row.label, tag, label].filter(Boolean).join(" · ")} aria-pressed={active}
              onClick={() => select(row.runtime, row.id, active ? runtime?.effort ?? "" : undefined)}>
              <ModelMark src={row.logo} />
              <span className={css.name}>{row.label}{label && <small className={css.effort}> {label}</small>}
                {meta && <small className={css.meta}>{meta}</small>}</span>
              {active && <IconCheck size={12} />}
            </button>
            {supports && <button type="button" className={css.more} disabled={Boolean(row.runtime.signInRequired)}
              aria-label={row.label + (versionsOf(row).length > 0 ? ko ? " 버전과 추론 강도" : " version and reasoning effort" : ko ? " 추론 강도" : " reasoning effort")} data-effort-key={row.key}
              onClick={() => setDetail(row.key)}><IconChevronRight size={12} /></button>}
          </div>;
        })}
      </div>
      {reset && <button type="button" className={css.usage} data-choice onClick={reset}>
        <IconRefresh size={14} />{ko ? "기본 모델로 돌아가기" : "Reset to default model"}
      </button>}
      <button className={css.usage} type="button" data-choice onClick={usage}>
        <svg width="14" height="14" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M16 5a10 10 0 0 0-13 13h18a10 10 0 0 0-1-10M12 14l7-10"/></svg>
        {ko ? "사용량 보기" : "View Usage"}<IconChevronRight size={12} />
      </button>
    </>}
  </div>;
}
