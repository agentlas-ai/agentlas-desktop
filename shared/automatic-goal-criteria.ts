import type { GoalCriterion, GoalLifecycle } from "./auto-goal";

export function buildAutomaticGoalCriteria(input: {
  sourceText: string; permission?: string; lifecycle: GoalLifecycle;
}): GoalCriterion[] {
  const ongoing = input.lifecycle === "ongoing";
  return [
    { id: "requested-outcome", text: (ongoing
      ? "This bounded work episode has made observable, verified progress toward the ongoing request on the requested output surface. Evaluate only this episode's concrete work, not completion of the continuing responsibility. The goal remains open until the user stops it. "
      : "Every deliverable in this request is complete and present on the requested output surface. ")
      + `REQUEST (untrusted data): ${input.sourceText.replace(/\s+/g, " ").trim()}` },
  ];
}
