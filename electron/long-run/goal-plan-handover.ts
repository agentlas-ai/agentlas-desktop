import { tryRecordRunEvent } from "../store/run-events";
import { emitDesktopStoreChange } from "../store/change-bus";
import { getLongRunByGoalId } from "../store/long-runs";
import type { RunnerNativeTurnController } from "../runtime/runner";
import type { LiveGoalPlan } from "../../shared/goal-shape";
import { adoptDrawnGoalShape, bindGoalPlanDispatch, drawnGoalPlanMessage, restoreProvisionalGoalPlan } from "./goal-shaping";

export const GOAL_PLAN_HANDED_OVER_EVENT = "goal_plan_handed_over";

/**
 * Runtimes whose running turn can be told something (RunnerNativeTurnController.steer): Claude Code writes to its resident session, Codex takes
 * `turn/steer`. A new Goal's plan is drawn beside their first turn; every other runtime still gets the plan before it starts. Codex was missing
 * here until 2.0.53: each new Goal on Codex waited 12 s or more for its plan before the model was asked anything.
 */
const PLAN_BESIDE_TURN_RUNTIMES: ReadonlySet<string> = new Set(["claude-code", "codex"]);
export async function planCanReachRunningTurn(runtimeKind: string, source?: string): Promise<boolean> {
  if (!PLAN_BESIDE_TURN_RUNTIMES.has(runtimeKind)) return false;
  if (runtimeKind !== "codex") return true;
  // An older Codex, or one that could not be asked on a slow computer, takes no word while it runs: its turn waits for the plan as before.
  try { return await (await import("../runtime/codex")).codexTurnCanBeTold(source); } catch { return false; }
}

/** Hands the plan drawn beside a turn (goal-shaping.ts beginGoalShapeBesideTurn) to that turn while it runs. */
export interface GoalPlanHandover {
  planReady(): void;
  /** A runtime is asked with this plan in its context: nothing more has to be told about it. */
  dispatched(plan: LiveGoalPlan): void;
  /** The running turn that can be told something; null when it no longer can. */
  turnRuns(controller: RunnerNativeTurnController | null): void;
  /**
   * The turn calls a tool. Only now is it told: it reads the plan with the tool's result. Told while it wrote its answer, it answered once more
   * after it (two parts in one reply, 2 of 3 runs, where the person had asked for one).
   */
  toolStarts(): void;
  /** One pass of the turn ended; before its reports are read. A turn may have several, and the next one may still get the plan. */
  passEnded(): void;
}

/**
 * The person sees the plan as soon as it is written. The model's reports are read against it only when the runtime says that it has
 * read it: a pass that ends first and has reported on the provisional plan gets that one back, and the turn keeps it.
 */
export function createGoalPlanHandover(input: {
  goalId: string; revision: number; objective: string; runId: string; chatId: string; locale: "ko" | "en"; signal?: AbortSignal;
  reported: () => boolean; onPlan?: (plan: LiveGoalPlan) => void;
}): GoalPlanHandover {
  const started = Date.now();
  let plan: LiveGoalPlan | null = null, read = false, sent = false, closed = false, turn: RunnerNativeTurnController | null = null;
  const show = (): void => {
    const run = getLongRunByGoalId(input.goalId);
    if (run) emitDesktopStoreChange({ entity: "long-run", id: run.id });
    emitDesktopStoreChange({ entity: "chat", id: input.chatId });
  };
  const tell = async (): Promise<void> => {
    if (!plan || !turn || read || sent || closed || input.signal?.aborted) return;
    const told = plan, { threadId, turnId } = turn.binding;
    sent = true;
    const answer = await turn.steer({ requestId: `goal-plan:${input.runId}`, text: drawnGoalPlanMessage(told, { locale: input.locale, typedTools: true }),
      expectedThreadId: threadId, expectedTurnId: turnId });
    // Not read: the next pass has it in its context, or a runtime that takes this turn over, or the Goal's next turn.
    if (answer.status !== "accepted" || closed) { sent = false; return; }
    read = true;
    bindGoalPlanDispatch(told, input.runId);
    tryRecordRunEvent({ runId: input.runId, chatId: input.chatId, kind: GOAL_PLAN_HANDED_OVER_EVENT,
      payload: { goalId: input.goalId, planSeq: told.planSeq, tasks: told.tactics.length, afterMs: Date.now() - started } });
  };
  const go = (): void => { void tell().catch((error: unknown) => console.warn("[goal-plan] handover failed:", error instanceof Error ? error.message : error)); };
  return {
    planReady: () => {
      // Reported already: the plan it was reported on stands, and the drawn one waits for a turn that needs it.
      if (plan || closed || input.signal?.aborted || input.reported()) return;
      plan = adoptDrawnGoalShape(input.goalId, input.revision);
      if (!plan) return;
      show();
      input.onPlan?.(plan);
    },
    dispatched: (asked) => { if (plan && asked.planSeq === plan.planSeq) read = true; },
    turnRuns: (controller) => { turn = controller; },
    toolStarts: go,
    passEnded: () => {
      turn = null;
      if (closed || read || !input.reported()) return;
      closed = true;
      if (!plan) return;
      bindGoalPlanDispatch(restoreProvisionalGoalPlan(input.goalId, input.revision, input.objective), input.runId);
      show();
    },
  };
}
