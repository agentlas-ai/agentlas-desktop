import type { GoalResultPresentation } from "../../shared/goal-result";

/** The one line above an answer the host has not confirmed, in what the person can do with it; "" when there is nothing to say. */
export function goalResultLabel(result: GoalResultPresentation | undefined, locale: string): string {
  const showReport = Boolean(result && result.status !== "verified" && !(result.status === "pending" && !result.runId));
  if (!showReport || !result) return "";
  const ko = locale === "ko";
  if (result.verificationState === "not_requested") return ko ? "결과 · 확인 안 함" : "Result · not checked";
  // Only a measured failure says "did not pass"; the model's own judgment or an unfinished check never borrows it.
  if (result.verificationState === "inconclusive") return ko ? "결과를 확인할 수 없음" : "Could not verify result";
  if (result.status === "legacy") return ko ? "이전 결과 · 확인 여부 모름" : "Earlier result · unknown";
  if (result.status === "pending") return ko ? "결과 확인 중" : "Checking result";
  if (result.verificationState === "failed") return ko ? "완료 조건 미충족" : "Criteria not met";
  return ko ? "결과 · 확인 안 끝남" : "Result · check unfinished";
}
