"use client";

/**
 * Two AIs on one change (shared/second-opinion.ts): under an answer that changed files, "Codex로 검토" shows it to another connected AI,
 * read-only and in this conversation; under that review, one press sends what it found back to the AI that made the change.
 */
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { ipc } from "@/lib/ipc";
import { runtimeProviderLabel } from "@/lib/runtime-provider-label";
import { selectionForRuntime } from "@shared/runtime-selection";
import { reviewEngines, reviewVerdict, withEngineKo } from "@shared/second-opinion";
import type { RuntimeKind, RuntimeSelection, RuntimeStatus } from "@shared/types";
import s from "./SecondOpinion.module.css";

export interface SecondOpinionActions {
  /** The engine that made the change; another maker's is offered. */
  author: RuntimeKind | null;
  /** The AI this conversation runs on: the one the findings go back to. */
  authorName: string;
  busy: boolean;
  ask: (messageId: string, engine: RuntimeStatus) => void;
  fix: () => void;
}
export const SecondOpinionContext = createContext<SecondOpinionActions | null>(null);

/** The connected engines other than the author's. Read once per conversation engine; the sign-in answer comes from the program itself (60 s cache in Main). */
function useReviewEngines(author: RuntimeKind | null, wanted: boolean): readonly RuntimeStatus[] {
  const [engines, setEngines] = useState<readonly RuntimeStatus[]>([]);
  useEffect(() => {
    const api = ipc();
    if (!wanted || !author || !api?.runtime?.detect) { setEngines([]); return undefined; }
    let live = true;
    void (async () => {
      const found = reviewEngines(await api.runtime.detect(), author);
      const signedOut = new Set<string>();
      for (const row of await (api.runtime.probeAuth?.() ?? Promise.resolve([])).catch(() => [])) if (row.state === "signed-out") signedOut.add(row.kind);
      if (live) setEngines(reviewEngines(found, author, signedOut));
    })().catch(() => { if (live) setEngines([]); });
    return () => { live = false; };
  }, [author, wanted]);
  return engines;
}

/** The engine alone, with its own default model: the conversation's pick is not changed by a review. */
export function reviewSelection(engine: RuntimeStatus): RuntimeSelection {
  return { ...selectionForRuntime(engine, { model: null, effort: null }), inherit: false };
}

const EyeIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="2.6" />
  </svg>
);

/** Drawn by the stream under the latest answer only: one that changed the project, or a review of one. */
export function SecondOpinionRow({ messageId, text, isReview, locale }: {
  messageId: string; text: string; isReview: boolean; locale: "ko" | "en";
}) {
  const actions = useContext(SecondOpinionContext);
  const verdict = useMemo(() => (isReview ? reviewVerdict(text) : null), [isReview, text]);
  const engines = useReviewEngines(actions?.author ?? null, !isReview && actions?.busy === false);
  if (!actions) return null;
  const ko = locale === "ko";
  if (isReview) {
    if (!verdict?.problems) return null;
    return (
      <div className={s.row} data-second-opinion="fix">
        <button type="button" className={s.button} disabled={actions.busy} onClick={actions.fix}
          title={ko ? "지적을 하나씩 확인하고 맞는 것만 고칩니다" : "Checks each point and fixes only the right ones"}>
          {ko ? `${withEngineKo(actions.authorName)} 고치기` : `Fix with ${actions.authorName}`}
        </button>
      </div>
    );
  }
  if (!engines.length) return null;
  return (
    <div className={s.row} data-second-opinion="ask">
      {engines.slice(0, 2).map((engine) => {
        const name = runtimeProviderLabel(engine.kind, engine.label) ?? engine.kind;
        return (
          <button key={engine.kind} type="button" className={s.button} disabled={actions.busy} onClick={() => actions.ask(messageId, engine)}
            title={ko ? `다른 AI(${name})가 이 변경을 읽고 문제를 찾습니다. 파일은 바꾸지 않습니다.` : `${name} reads this change and looks for problems. It does not change files.`}>
            <span className={s.icon}><EyeIcon /></span>{ko ? `${withEngineKo(name)} 검토` : `Review with ${name}`}
          </button>
        );
      })}
    </div>
  );
}
