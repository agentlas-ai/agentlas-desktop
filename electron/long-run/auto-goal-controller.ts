import type { GoalExecutionObligations } from "../../shared/goal-execution-obligations";
import { managedOneConfigured } from "../managed-one/auth";
/** Main-owned bridge from a judged user request to the existing durable ledger.
 * This module does not dispatch a provider, schedule work or grant permissions.
 */
import type { GoalIntakeDecision, GoalCriterion, GoalSourceMessage } from "../../shared/auto-goal";
import { admitsAutomaticGoal } from "../../shared/auto-goal";
import { LONG_RUN_TERMINAL_STATUSES, isKnownLongRunSurface, type LongRunBudget } from "../../shared/long-run";
import { getDb } from "../store/db";
import { createStoredAutomaticGoal } from "../store/chat-goals";
import { closeGoal } from "../store/goal-close";
import { setChatGoalBinding } from "../store/chats";
import {
  bindCurrentGoalRevisionToLongRun,
  createLongRun,
  getLongRunByGoalId,
  type LongRunRecord,
} from "../store/long-runs";

function userSource(chatId: string, messageId: string): GoalSourceMessage {
  const row = getDb().prepare("SELECT chat_id, role, text FROM chat_messages WHERE id = ?").get(messageId) as
    { chat_id: string; role: string; text: string } | undefined;
  if (!row || row.chat_id !== chatId || row.role !== "user") throw new Error("auto_goal_user_source_required");
  return { chatId, messageId, role: "user", text: row.text };
}

/*
 * ★오너 지시 2026-09-08: 주기·시간 무제한.
 *
 * 예전에는 주기와 마감을 **필수**로 요구해서, 무제한(null)을 주면 곧바로 거절했다. 이제
 * null 은 "제한 없음"이라는 뜻으로 받는다. 값이 들어오면 그 값이 말이 되는지는 그대로 본다 —
 * 무제한을 허용하는 것과 잘못된 값을 허용하는 것은 다르다.
 */
function finiteBudget(budget: LongRunBudget): void {
  const badCycles = budget.maxCycles != null
    && (!Number.isSafeInteger(budget.maxCycles) || budget.maxCycles < 1);
  const badCost = budget.maxCostUsd !== null
    && (!Number.isFinite(budget.maxCostUsd) || budget.maxCostUsd < 0);
  const badWorkers = !Number.isSafeInteger(budget.maxWorkers) || budget.maxWorkers! < 1;
  const badDeadline = budget.wallclockDeadline != null
    && (!Number.isFinite(Date.parse(budget.wallclockDeadline))
      || Date.parse(budget.wallclockDeadline) <= Date.now());
  if (badCycles || badCost || badWorkers || badDeadline) throw new Error("auto_goal_finite_budget_required");
}

export function admitJudgedAutomaticGoal(input: {
  goalId: string;
  chatId: string;
  sourceMessageId: string;
  decision: GoalIntakeDecision;
  acceptanceCriteria: readonly GoalCriterion[];
  /** Must come from the host's existing authority context, never a model grant. */
  authorityRefs: readonly string[];
  executionObligations?: GoalExecutionObligations;
  budget: LongRunBudget;
}): LongRunRecord | null {
  if (managedOneConfigured()) throw new Error("managed_one_goal_unavailable");
  const source = userSource(input.chatId, input.sourceMessageId);
  if (!admitsAutomaticGoal(source, input.decision)) return null;
  finiteBudget(input.budget);
  return getDb().transaction(() => {
    const chat = getDb().prepare("SELECT goal_id, origin_surface, project_id FROM chats WHERE id = ?").get(input.chatId) as
      { goal_id: string | null; origin_surface: string | null; project_id: string | null } | undefined;
    // A chat whose surface this app does not know (an earlier build's or another product's) gets no Goal of its own.
    if (!chat || (chat.origin_surface !== null && !isKnownLongRunSurface(chat.origin_surface))) throw new Error("auto_goal_surface_not_supported");
    if (chat.goal_id && chat.goal_id !== input.goalId) {
      const priorRun = getLongRunByGoalId(chat.goal_id);
      // Older releases could leave a chat bound to a campaign that had already
      // terminated. Repair that stale binding inside the same admission
      // transaction so the next user request does not lose automatic Goal
      // tracking. A live prior campaign remains authoritative.
      if (!priorRun || !LONG_RUN_TERMINAL_STATUSES.has(priorRun.status)) {
        throw new Error("auto_goal_chat_already_bound");
      }
      // The one close (store/goal-close.ts) ends the stale contract, clears the link and emits the store-change signal.
      closeGoal(priorRun.goalId, priorRun.status === "completed" ? "completed" : "cancelled", "cleanup", { reason: "stale_binding_to_ended_goal" });
      chat.goal_id = null;
    }
    const revision = createStoredAutomaticGoal({ goalId: input.goalId, source, decision: input.decision,
      acceptanceCriteria: input.acceptanceCriteria, authorityRefs: input.authorityRefs, executionObligations: input.executionObligations, createdAt: new Date().toISOString() });
    if (!revision) return null;
    const run = createLongRun({ goalId: input.goalId, rootChatId: input.chatId, projectId: chat.project_id,
      surface: chat.origin_surface === "one" ? "one" : "work", objective: revision.objective,
      acceptanceCriteria: revision.acceptanceCriteria.map((criterion) => criterion.text),
      runtimeFallbackPolicy: "locked", status: "queued", budget: input.budget });
    // A replay must never re-arm a cancelled/completed campaign.
    if (LONG_RUN_TERMINAL_STATUSES.has(run.status)) return run;
    const bound = bindCurrentGoalRevisionToLongRun(run.id, run.version);
    setChatGoalBinding(input.chatId, input.goalId);
    return bound;
  }).immediate();
}
