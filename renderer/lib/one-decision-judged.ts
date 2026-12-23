// Renderer-side judged risk/disposition for the One DecisionCard. The Desktop
// render pass has no synchronous model, so it warms the resident judge through
// the narrow judgment bridge and re-renders once the verdict lands. normalizeOneDecision
// FAILS CLOSED (highest risk, approval required) until/unless a model verdict
// arrives — it never keyword-decides. When the bridge/model is unavailable the
// readers stay empty (fail closed) and `modelUnavailable` drives the plain
// connect-a-model note.

import { useEffect, useState } from "react";
import { oneDecisionJudgmentTexts, type OneDecisionJudgedReaders, type OneDecisionVerdicts } from "@shared/one-decision";
import type { PendingConfirmation } from "@shared/types";
import { ipc } from "@/lib/ipc";

export interface JudgedOneDecisionState {
  /** Peek readers for normalizeOneDecision; empty until a model verdict lands. */
  readers: OneDecisionJudgedReaders;
  /** true once a warm attempt found NO connected model — surface connect-a-model. */
  modelUnavailable: boolean;
}

export function useJudgedOneDecision(
  confirmation: Pick<PendingConfirmation, "question" | "header" | "options">,
): JudgedOneDecisionState {
  const texts = oneDecisionJudgmentTexts(confirmation);
  const key = `${texts.combined}\u0000${texts.options.join("\u0000")}`;
  const [judged, setJudged] = useState<{ key: string; verdicts: OneDecisionVerdicts | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const verdicts = await ipc()?.judgment?.judgeOneDecision?.({
        question: confirmation.question, header: confirmation.header, options: confirmation.options,
      }).catch(() => null) ?? null;
      if (!cancelled) setJudged({ key, verdicts });
    })();
    return () => {
      cancelled = true;
    };
    // Re-judge whenever the decision text changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // A verdict counts only for the text it was made for.
  const current = judged?.key === key ? judged : null;
  const verdicts = current?.verdicts ?? null;
  return {
    readers: {
      risk: (combined) => combined === texts.combined ? verdicts?.risk ?? null : null,
      disposition: (optionText) => verdicts?.dispositions[texts.options.indexOf(optionText)] ?? null,
      authorityReadiness: (combined) => combined === texts.combined ? verdicts?.authorityReadiness ?? null : null,
    },
    modelUnavailable: current !== null && verdicts === null,
  };
}
