import { getDb } from "../store/db";
import { emitDesktopStoreChange } from "../store/change-bus";
import { getChat } from "../store/chats";
import { closeGoal } from "../store/goal-close";
import { getChatGoalRevision } from "../store/chat-goals";
import { addLongRunTask, appendLongRunEvent, getLongRun, holdGoalForOwnerAnswer, getLongRunByGoalId, listLongRunTasks, resumeLongRunByUser, setLongRunTaskState, transitionLongRun, type LongRunRecord, type LongRunTaskRecord } from "../store/long-runs";
import { insertGoalPlanNode, readGoalPlan, saveGoalPlan, updateGoalPlanNode, goalPlanTacticPayload } from "../store/goal-plans";
import { GOAL_SHAPE_SCHEMA, type GoalShapePlan } from "../../shared/goal-shape";
import { resolveGoalLifecycle, type GoalIntakeDecision } from "../../shared/auto-goal";
import { LONG_RUN_TERMINAL_STATUSES } from "../../shared/long-run";
import { isGoalAdmittingDecision, prepareInvocationAutomaticGoal } from "../invocation/automatic-goal";
import { leadRequestHolderAlive, processHolder } from "../runtime/session-scope";
import { ROOM_GOAL_META_PREFIX } from "../long-run/room-driven-runs";
import { leadOf, type GoalHold, type GoalStepSpec, type LeadMember, type LeadPermission, type TurnResult } from "./room-lead-router";

/*
 * The Goal of a group room (owner goal: "make a game good enough for Steam, collaborate and finish it" must run as a long job with a plan tree, the members
 * talking in the room while they work, until it is done or the person stops it - across app restarts).
 *
 * The room chat itself never runs a turn (one/room-lead-router.ts), so the one-to-one chat's Goal controller (a turn of the goal's own chat) cannot drive it. This module
 * is the room's own driver over the SAME records a one-to-one Goal uses, so every screen that reads them shows the room's Goal too:
 *   chat_goal_contracts + chats.goal_id   the contract (objective, criteria, authority) the goal chip and panel read           (admitJudgedAutomaticGoal)
 *   long_runs                             the run: running / paused / blocked / completed; the owner's pause, resume, delete act on it
 *   long_run_tasks                        the tasks, `assigned_worker_id` = the member's agent id; their state is the progress
 *   goal_plan_nodes (tactic_list)         the plan tree the goal panel draws, one tactic per task, same ids
 * plus one meta row `room-goal:<room chat id>` (driver state: phase, counters, the process that drives it). A restart finds the row and goes on.
 *
 * One round = the ready tasks (all their dependencies done), at most one per member, run together as ordinary room turns: each member sees the room, its task and the plan,
 * posts progress lines while it works (message_send, router postFromMember), hands work to teammates, and ends with its result. When no task is left the lead checks the
 * work against the criteria: done (the Goal completes) or new tasks (the next rounds). Bounds, so nothing runs away: a round that completes no task three times in a row
 * pauses the Goal as blocked; a task is tried three times; the completion check may add tasks a limited number of times. The owner's Stop pauses it; Resume continues it.
 */

const META_PREFIX = ROOM_GOAL_META_PREFIX;

/* Basis (values audit an earlier rule): 정한 값 — 근거 없음. None of these was measured; each is the smallest number that still lets ordinary trouble pass and turns a loop into a stop the owner sees. */
/** A round that completes no task this many times in a row ends in "blocked" (the owner reads why and resumes). */
export const ROOM_GOAL_NO_PROGRESS_ROUNDS = 3;
/** One task is tried this many times (a failed turn, a lost run) before it is marked failed and the lead replans around it. */
export const ROOM_GOAL_TASK_ATTEMPTS = 3;
/** The completion check may add tasks this many times for one Goal; after that the Goal is "blocked" for the owner to look at (Resume continues it). */
export const ROOM_GOAL_MAX_CHECKS = 24;
/** The most tasks one plan or one check may bring. */
export const ROOM_GOAL_MAX_BATCH = 16;
/** The room waits this long for the intake judgment before answering the line the ordinary way (a judge that is down must not hold every message). */
export const ROOM_GOAL_INTAKE_WAIT_MS = 12_000;
/** After the intake judgment was unavailable or too slow, rooms skip it this long (every line of every room would otherwise wait for a judge that is down). */
const JUDGE_DOWN_SKIP_MS = 60_000;
/** The shortest line the intake judgment is asked about ("ok", "thanks" are not jobs). */
const MIN_JOB_CHARS = 12;

// ── state (one meta row) ────────────────────────────────────────────────────────────────────────

export type RoomGoalPhase = "planning" | "working" | "checking" | "done" | "stopped";
export interface RoomGoalState {
  goalId: string; runId: string; ownerMessageId: string; permission: LeadPermission;
  phase: RoomGoalPhase; checks: number; noProgress: number; unreadableChecks: number;
  /** The closed word of why the Goal rests for the owner (room_goal_no_progress, room_goal_review_limit,...); absent while it runs. */
  stoppedFor?: string;
  /** The process that drives it now; another live process is not taken over. */
  holder: { pid: number; pstart: number };
  startedAt: number;
}
const key = (chatId: string): string => META_PREFIX + chatId;
export function readRoomGoalState(chatId: string): RoomGoalState | null {
  try {
    const row = getDb().prepare("SELECT value FROM meta WHERE key = ?").get(key(chatId)) as { value: string } | undefined;
    if (!row) return null;
    const parsed = JSON.parse(row.value) as Partial<RoomGoalState>;
    return typeof parsed.goalId === "string" && typeof parsed.runId === "string" ? parsed as RoomGoalState : null;
  } catch { return null; }
}
function writeRoomGoalState(chatId: string, state: RoomGoalState): void {
  getDb().prepare("INSERT OR REPLACE INTO meta(key,value) VALUES (?,?)").run(key(chatId), JSON.stringify(state));
}
function patchState(chatId: string, patch: Partial<RoomGoalState>): RoomGoalState | null {
  const current = readRoomGoalState(chatId);
  if (!current) return null;
  const next = { ...current, ...patch };
  writeRoomGoalState(chatId, next);
  return next;
}
export const isRoomDrivenGoalChat = (chatId: string | null | undefined): boolean => Boolean(chatId) && readRoomGoalState(chatId!) !== null;

// ── plan and check blocks (pure) ────────────────────────────────────────────────────────────────

export interface PlannedTask { id: string; title: string; assignee: LeadMember; doneWhen: string; dependsOn: string[] }
const norm = (value: string): string => value.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
const FENCE = /```[ \t]*([A-Za-z0-9_-]*)[ \t]*\n([\s\S]*?)```/g;

function jsonBlocks(text: string, label: string): unknown[] {
  const found: unknown[] = [];
  for (const match of text.matchAll(FENCE)) {
    const tag = (match[1] ?? "").toLowerCase();
    if (tag !== label && tag !== "json" && tag !== "") continue;
    try { found.push(JSON.parse(match[2]!)); } catch { /* not this block */ }
  }
  return found;
}
/** The text with the machine blocks taken out: the human part of an answer. */
export function withoutBlocks(text: string): string {
  return text.replace(FENCE, (all, tag: string) => (/^(goal-plan|goal-check|json)?$/i.test(tag ?? "") ? "" : all)).replace(/\n{3,}/g, "\n\n").trim();
}
type DraftTask = Omit<PlannedTask, "id"> & { id?: string };
function readTasks(raw: unknown, members: readonly LeadMember[], fallbackAssignee: LeadMember): DraftTask[] {
  if (!Array.isArray(raw)) return [];
  const out: DraftTask[] = [];
  for (const item of raw.slice(0, ROOM_GOAL_MAX_BATCH)) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const title = typeof record.title === "string" ? record.title.replace(/\s+/g, " ").trim().slice(0, 160) : "";
    if (!title) continue;
    const wanted = typeof record.assignee === "string" ? norm(record.assignee.replace(/^[@＠]/, "")) : "";
    const assignee = members.find((member) => [member.name, ...member.aliases].some((name) => norm(name) === wanted)) ?? fallbackAssignee;
    out.push({
      ...(typeof record.id === "string" && record.id.trim() ? { id: record.id.trim().slice(0, 40) } : {}), title, assignee,
      doneWhen: (typeof record.done_when === "string" && record.done_when.trim() ? record.done_when : title).replace(/\s+/g, " ").trim().slice(0, 400),
      dependsOn: Array.isArray(record.depends_on) ? record.depends_on.filter((id): id is string => typeof id === "string").map((id) => id.trim()).slice(0, 12) : [],
    });
  }
  return out;
}
/** The plan the lead wrote: the first block with a `tasks` list. Null when there is none (the caller asks again, then plans one task for the lead). */
export function parsePlanBlock(text: string, members: readonly LeadMember[]): DraftTask[] | null {
  const lead = leadOf(members);
  if (!lead) return null;
  for (const block of jsonBlocks(text, "goal-plan")) {
    const tasks = readTasks((block as { tasks?: unknown })?.tasks, members, lead);
    if (tasks.length > 0) return tasks;
  }
  return null;
}
export interface CheckVerdict { done: boolean; summary: string; reason: string; tasks: DraftTask[] }
/** The lead's completion check: `{"done":true,...}` or `{"done":false,"new_tasks":[...]}`. Null when no block says either. */
export function parseCheckBlock(text: string, members: readonly LeadMember[]): CheckVerdict | null {
  const lead = leadOf(members);
  if (!lead) return null;
  for (const block of jsonBlocks(text, "goal-check")) {
    const record = block as { done?: unknown; summary?: unknown; reason?: unknown; new_tasks?: unknown };
    if (typeof record?.done !== "boolean") continue;
    return { done: record.done, summary: typeof record.summary === "string" ? record.summary.trim().slice(0, 600) : "",
      reason: typeof record.reason === "string" ? record.reason.trim().slice(0, 600) : "", tasks: record.done ? [] : readTasks(record.new_tasks, members, lead) };
  }
  return null;
}
/** The task's own end: a last line `TASK_BLOCKED: reason` says the member could not finish; anything else a completed turn wrote is its result. */
export function taskBlockedReason(text: string): string | null {
  const lines = text.trim().split("\n").map((line) => line.trim()).filter(Boolean);
  const last = lines.at(-1) ?? "";
  const match = /^(?:\*\*)?TASK_BLOCKED(?:\*\*)?\s*[:：]\s*(.{1,300})$/i.exec(last);
  return match ? match[1]!.trim() : null;
}

// ── the Goal's prompt texts (registered module room-lead.goal-turn; hidden instructions are English) ────────

export interface TreeLine { id: string; title: string; assignee: string; state: string }
const treeText = (lines: readonly TreeLine[]): string => lines.map((line) => `- ${line.id} [${line.state}] ${line.assignee}: ${line.title}`).join("\n");
const goalHead = (objective: string, criteria: readonly string[]): string => [`Goal: ${objective.replace(/\s+/g, " ").trim().slice(0, 1200)}`, ...(criteria.length ? [`Acceptance: ${criteria.map((criterion) => criterion.replace(/\s+/g, " ").trim().slice(0, 300)).slice(0, 8).join(" | ")}`] : [])].join("\n");

export function buildPlanPrompt(input: { objective: string; criteria: readonly string[]; memberNames: readonly string[]; selfName: string }): string {
  return [
    "GOAL PLAN. The owner gave a big job. Do NOT start the work now: plan it. Answer with one short note to the room, then one fenced block labelled goal-plan:",
    "```goal-plan\n{\"tasks\":[{\"id\":\"t1\",\"title\":\"...\",\"assignee\":\"<member name>\",\"done_when\":\"observable result\",\"depends_on\":[]}]}\n```",
    `Assign every task to one of: ${input.memberNames.join(", ")} (you are ${input.selfName}). Split the job so members can work at the same time; depends_on only where a task needs another's output; first pass up to ${ROOM_GOAL_MAX_BATCH} tasks, the last one integrates and verifies the whole.`,
    goalHead(input.objective, input.criteria),
  ].join("\n");
}
export function buildTaskPrompt(input: { objective: string; criteria: readonly string[]; task: { id: string; title: string; objective: string }; tree: readonly TreeLine[]; attempt: number }): string {
  return [
    `GOAL TASK ${input.task.id}${input.attempt > 1 ? ` (try ${input.attempt})` : ""}: ${input.task.title}. This task is yours; do the work, in the project folder.`,
    `Done when: ${input.task.objective}`,
    "While you work, post a short progress line to the room at each milestone with message_send(to: \"room\", text); when you need a teammate's part, hand it over with message_send(to: <their name>, text) and keep working meanwhile. End with your result; if you cannot finish, end your answer with a last line `TASK_BLOCKED: <reason>`.",
    goalHead(input.objective, input.criteria),
    `Plan:\n${treeText(input.tree)}`,
  ].join("\n");
}
export function buildCheckPrompt(input: { objective: string; criteria: readonly string[]; tree: readonly TreeLine[]; stalled: readonly string[] }): string {
  return [
    `GOAL CHECK. ${input.stalled.length ? `No task can run now (${input.stalled.join("; ")}).` : "Every planned task is done."} Compare the real work in the project folder with the goal and its acceptance. Answer with one short note to the room, then one fenced block labelled goal-check:`,
    "```goal-check\n{\"done\":true,\"summary\":\"...\"}\n```  or  ```goal-check\n{\"done\":false,\"reason\":\"...\",\"new_tasks\":[{\"title\":\"...\",\"assignee\":\"<member name>\",\"done_when\":\"...\",\"depends_on\":[]}]}\n```",
    `Say done only when the acceptance is met by what exists now. new_tasks: at most ${ROOM_GOAL_MAX_BATCH}, each for one member; depends_on may name earlier task ids.`,
    goalHead(input.objective, input.criteria),
    `Plan:\n${treeText(input.tree)}`,
  ].join("\n");
}

// ── the service ─────────────────────────────────────────────────────────────────────────────────

export interface RoomGoalDeps {
  roster(chatId: string): { title: string; members: LeadMember[] } | null;
  /** The router's held request for a Goal no owner line started (a restart continuing it). */
  openHold(chatId: string): GoalHold;
  systemLine(chatId: string, text: string): void;
  /** A post of a member of the room (the lead's plan, the lead's completion note). */
  memberPost(chatId: string, member: LeadMember, text: string): void;
  locale(): "ko" | "en";
  /** The intake judgment (a gate injects its own; the product's own is the one a one-to-one chat uses). */
  resolveIntent?: Parameters<typeof prepareInvocationAutomaticGoal>[0]["resolveIntent"];
  /** This app's run-owner id (long_runs.app_instance_id): what the shutdown pause and the startup recovery key on. */
  appInstanceId?(): string | undefined;
  intakeWaitMs?: number;
  /** Resolves after `ms` (a gate shortens it). */
  sleep?(ms: number): Promise<void>;
}

/** The Goal's own tasks (t1, t2,...). The run also carries the one-to-one controller's bookkeeping tasks (task:bootstrap, task:goal-revision:N); the driver never reads or writes those. */
const isRoomTask = (task: { id: string }): boolean => /^t\d+$/.test(task.id);
const roomTasks = (runId: string): LongRunTaskRecord[] => listLongRunTasks(runId).filter(isRoomTask);
const emit = (chatId: string, runId: string): void => { try { emitDesktopStoreChange({ entity: "long-run", id: runId }); emitDesktopStoreChange({ entity: "chat", id: chatId }); } catch { /* display only */ } };

export function createRoomGoalService(deps: RoomGoalDeps) {
  const ko = (): boolean => deps.locale() === "ko";
  /** Drivers alive in THIS process, by room. */
  const active = new Map<string, { hold: GoalHold }>();
  const nap = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => { const timer = setTimeout(resolve, ms); (timer as { unref?: () => void }).unref?.(); }));
  const instance = (): string | undefined => { try { return deps.appInstanceId?.(); } catch { return undefined; } };
  let judgeDownUntil = 0;

  const taskMembers = (chatId: string): LeadMember[] => deps.roster(chatId)?.members ?? [];
  const memberById = (chatId: string, agentId: string | null): LeadMember | undefined => taskMembers(chatId).find((member) => member.agentId === agentId);
  const treeOf = (chatId: string, runId: string): TreeLine[] => roomTasks(runId).map((task) => ({
    id: task.id, title: task.title, assignee: memberById(chatId, task.assignedWorkerId)?.name ?? "-",
    state: task.state === "completed" ? "done" : task.state === "doing" ? "working" : task.state }));
  const criteriaOf = (run: LongRunRecord): string[] => run.acceptanceCriteria;

  function syncPlanNode(goalId: string, taskId: string, patch: { status?: "active" | "done" | "retired"; payload?: Record<string, unknown> }): void {
    try {
      const plan = readGoalPlan(goalId);
      if (plan && plan.tactics.some((tactic) => tactic.id === taskId)) updateGoalPlanNode(plan, taskId, patch);
    } catch { /* the plan tree is a display of the tasks; the tasks are the record */ }
  }
  const attemptsOf = (runId: string, taskId: string): number => Number((getDb().prepare("SELECT attempt_count AS n FROM long_run_tasks WHERE run_id = ? AND id = ?").get(runId, taskId) as { n: number } | undefined)?.n ?? 0);
  const bumpAttempt = (runId: string, taskId: string, by: number): void => { getDb().prepare("UPDATE long_run_tasks SET attempt_count = MAX(0, attempt_count + ?) WHERE run_id = ? AND id = ?").run(by, runId, taskId); };

  /** Saves the first plan: the tasks, and the tree the goal panel draws (one tactic per task, same ids). */
  function savePlan(chatId: string, run: LongRunRecord, tasks: DraftTask[], note: string): PlannedTask[] {
    const planned = numberTasks(tasks, new Set());
    const revision = getChatGoalRevision(run.goalId)?.revision ?? 1;
    const plan: GoalShapePlan = {
      schemaVersion: GOAL_SHAPE_SCHEMA, shape: "tactic_list", problem_nature: "complicated", rationale: note.slice(0, 600) || "Planned by the lead of the room", mission: null, strategies: [],
      tactics: planned.map((task) => ({ id: task.id, strategy_id: null, depends_on: task.dependsOn, description: `${task.assignee.name}: ${task.title}`, done_when: task.doneWhen, kind: "one_off" as const })),
      review_every_hours: null,
    };
    const receipt = { source: "room-lead", members: planned.map((task) => ({ task: task.id, agentId: task.assignee.agentId })) };
    try { saveGoalPlan({ goalId: run.goalId, revision, plan, fallback: false, receipt }); }
    catch (error) {
      // The plan tree refused the tasks' waits (an unreadable requirement): the same tasks go in without waits - the order of the list still orders the rounds only through the
      // tasks' own dependency lists, so the tasks keep theirs and only the tree is flat. A Goal is never stuck for want of a tree.
      console.warn("[room-goal] the plan tree refused the dependencies; saved flat:", error instanceof Error ? error.message : String(error));
      saveGoalPlan({ goalId: run.goalId, revision, plan: { ...plan, tactics: plan.tactics.map((tactic) => ({ ...tactic, depends_on: [] })) }, fallback: false, receipt });
    }
    planned.forEach((task, index) => addPlannedTask(run, task, index));
    for (const task of planned) syncPlanNode(run.goalId, task.id, { payload: { owner: { agentId: task.assignee.agentId, name: task.assignee.name } } });
    return planned;
  }
  function addPlannedTask(run: LongRunRecord, task: PlannedTask, order: number): void {
    addLongRunTask({ runId: run.id, id: task.id, title: `${task.assignee.name}: ${task.title}`, objective: task.doneWhen || task.title, acceptanceCriteria: [task.doneWhen || task.title],
      dependencyIds: task.dependsOn, attemptLimit: ROOM_GOAL_TASK_ATTEMPTS, sortOrder: order });
    setLongRunTaskState({ runId: run.id, taskId: task.id, state: "todo", assignedWorkerId: task.assignee.agentId, actorKind: "host" });
  }
  /**
   * Own ids t1, t2,... : the model's ids only say which tasks of the same batch (or earlier ones) a task waits for. A task waits only for tasks BEFORE it (a forward or circular
   * wait could never start, and the plan tree refuses a cycle): such a dependency is dropped, the order of the list is the order of the work.
   */
  function numberTasks(tasks: DraftTask[], existing: ReadonlySet<string>): PlannedTask[] {
    const taken = new Set(existing);
    let next = 1;
    const fresh = (): string => { while (taken.has(`t${next}`)) next += 1; const id = `t${next}`; taken.add(id); return id; };
    const idMap = new Map<string, string>();
    const order = new Map<string, number>();
    const planned = tasks.map((task, index) => { const id = fresh(); order.set(id, index); if (task.id) idMap.set(task.id, id); return { ...task, id } as PlannedTask; });
    return planned.map((task, index) => ({ ...task, dependsOn: [...new Set(task.dependsOn.map((dep) => idMap.get(dep) ?? (existing.has(dep) ? dep : ""))
      .filter((dep) => dep && dep !== task.id && (existing.has(dep) || (order.get(dep) ?? Infinity) < index)))] }));
  }

  /** Adds the tasks the completion check brought, to the tasks, the plan tree and the room's view. */
  function addTasks(chatId: string, run: LongRunRecord, tasks: DraftTask[]): PlannedTask[] {
    const existing = new Set(roomTasks(run.id).map((task) => task.id));
    const planned = numberTasks(tasks, existing);
    const plan = readGoalPlan(run.goalId);
    planned.forEach((task, index) => {
      addPlannedTask(run, task, existing.size + index);
      try {
        if (plan) insertGoalPlanNode(plan, { nodeId: task.id, kind: "tactic", parentId: null, status: "active", ord: plan.tactics.length + index,
          payload: { ...goalPlanTacticPayload({ id: task.id, strategy_id: null, depends_on: task.dependsOn, description: `${task.assignee.name}: ${task.title}`, done_when: task.doneWhen, kind: "one_off" }), owner: { agentId: task.assignee.agentId, name: task.assignee.name } } });
      } catch { /* the tree is a display */ }
    });
    return planned;
  }

  const finish = (chatId: string, runId: string, state: Partial<RoomGoalState>): void => { patchState(chatId, state); emit(chatId, runId); };

  /** The run must be `running` for the driver to go on; anything else (the owner paused or deleted the Goal, it ended) ends the driver. */
  const runIsLive = (runId: string): boolean => { const run = getLongRun(runId); return Boolean(run && run.status === "running"); };
  const pauseRun = (runId: string, reason: "user" | "agent_paused"): void => {
    try {
      let run = getLongRun(runId);
      if (!run || run.status !== "running") return;
      run = transitionLongRun({ runId, to: "pausing", actorKind: "user", reason: "user" });
      transitionLongRun({ runId: run.id, to: "paused", actorKind: "host", reason });
    } catch { /* another path already moved it */ }
  };
  /**
   * The Goal rests for the owner (the host never writes "blocked": shared/long-run.ts resolveNonBlockingGoalStatus): the same hold a one-to-one Goal takes when it needs
   * the owner's answer (waiting_tool + goal_owner_answer_required, store/long-runs.ts holdGoalForOwnerAnswer). Nothing wakes it; the owner's Resume (or a new direction)
   * does. `reason` is the closed word of why, kept on the run's ledger and the room's own row; `line` is what the room says.
   */
  const holdRun = (chatId: string, runId: string, reason: string, line: string): void => {
    try {
      holdGoalForOwnerAnswer({ runId, ...(instance() ? { appInstanceId: instance() } : {}) });
      appendLongRunEvent({ runId, kind: "run.room_goal_hold", actorKind: "host", payload: { reason } });
    } catch (error) { console.warn("[room-goal] the hold could not be taken:", error instanceof Error ? error.message : String(error)); }
    patchState(chatId, { stoppedFor: reason });
    deps.systemLine(chatId, line);
    emit(chatId, runId);
  };

  // ── the driver ─────────────────────────────────────────────────────────────────────────────

  async function drive(chatId: string, runId: string, hold: GoalHold): Promise<void> {
    active.set(chatId, { hold });
    // The owner's pause or delete of the Goal (the chip, the phone) ends the running turns the way a Stop does: the status is read while a round runs.
    const watcher = setInterval(() => { if (!hold.stopped() && !runIsLive(runId)) hold.abort(); }, 1000);
    (watcher as { unref?: () => void }).unref?.();
    try {
      const stateNow = readRoomGoalState(chatId);
      if (!stateNow) return;
      patchState(chatId, { holder: { pid: process.pid, pstart: processHolder().startedAt } });
      const run = (): LongRunRecord | null => getLongRun(runId);
      // Tasks a cut-off round left "doing" are to be done again (their turn is gone).
      for (const task of roomTasks(runId)) if (task.state === "doing") { setLongRunTaskState({ runId, taskId: task.id, state: "todo", actorKind: "host" }); bumpAttempt(runId, task.id, -1); }
      if (roomTasks(runId).length === 0 && !(await planStep(chatId, runId, hold))) return;
      for (;;) {
        if (hold.stopped()) { pauseRun(runId, "user"); finish(chatId, runId, { phase: "stopped" }); return; }
        const current = run();
        if (!current || LONG_RUN_TERMINAL_STATUSES.has(current.status)) { finish(chatId, runId, { phase: "done" }); return; }
        if (current.status !== "running") { finish(chatId, runId, { phase: "stopped" }); return; }
        const tasks = roomTasks(runId);
        const done = new Set(tasks.filter((task) => task.state === "completed").map((task) => task.id));
        const ready = tasks.filter((task) => task.state === "todo" && task.dependencyIds.every((id) => done.has(id)) && attemptsOf(runId, task.id) < ROOM_GOAL_TASK_ATTEMPTS);
        const batch: LongRunTaskRecord[] = [];
        for (const task of ready) if (!batch.some((other) => other.assignedWorkerId === task.assignedWorkerId)) batch.push(task);
        if (batch.length === 0) {
          const verdict = await checkStep(chatId, runId, hold);
          if (verdict === "ended") return;
          continue;
        }
        patchState(chatId, { phase: "working" });
        const before = done.size;
        await roundStep(chatId, runId, batch, hold);
        if (hold.stopped()) continue;
        const after = roomTasks(runId).filter((task) => task.state === "completed").length;
        const state = readRoomGoalState(chatId);
        const noProgress = after > before ? 0 : (state?.noProgress ?? 0) + 1;
        patchState(chatId, { noProgress });
        if (noProgress >= ROOM_GOAL_NO_PROGRESS_ROUNDS) {
          holdRun(chatId, runId, "room_goal_no_progress", ko()
            ? `목표가 ${ROOM_GOAL_NO_PROGRESS_ROUNDS}번 연달아 진전이 없어 멈췄어요. 목표 칩에서 이어가거나, 방에 새 지시를 써 주세요.`
            : `The goal made no progress in ${ROOM_GOAL_NO_PROGRESS_ROUNDS} rounds in a row, so it stopped. Resume it from the goal chip, or write a new direction in the room.`);
          finish(chatId, runId, { phase: "stopped" });
          return;
        }
      }
    } catch (error) {
      console.warn("[room-goal] the driver ended with an error:", error instanceof Error ? error.message : String(error));
      try { holdRun(chatId, runId, "room_goal_driver_error", ko() ? "목표를 진행하다 문제가 생겨 멈췄어요. 목표 칩에서 이어갈 수 있어요." : "The goal hit a problem and stopped. You can resume it from the goal chip."); } catch { /* nothing more to say */ }
    } finally {
      clearInterval(watcher);
      active.delete(chatId);
      try { hold.release(); } catch { /* released */ }
      emit(chatId, runId);
    }
  }

  async function planStep(chatId: string, runId: string, hold: GoalHold): Promise<boolean> {
    patchState(chatId, { phase: "planning" });
    const roster = deps.roster(chatId);
    const run = getLongRun(runId);
    const lead = roster ? leadOf(roster.members) : undefined;
    const state = readRoomGoalState(chatId);
    if (!roster || !run || !lead || !state) { holdRun(chatId, runId, "room_goal_no_members", ko() ? "이 방에는 목표를 맡을 팀원이 없어요." : "This room has nobody to take the goal."); return false; }
    const objective = getChatGoalRevision(run.goalId)?.objective ?? run.objective;
    let parsed: ReturnType<typeof parsePlanBlock> = null;
    let note = "";
    for (let attempt = 0; attempt < 2 && !parsed; attempt += 1) {
      let result: TurnResult | null = null;
      const prompt = buildPlanPrompt({ objective, criteria: criteriaOf(run), memberNames: roster.members.map((member) => member.name), selfName: lead.name });
      await hold.round([{ member: lead, goal: { prompt, silent: true, onSettled: (outcome) => { result = outcome; } } }], state.permission);
      if (hold.stopped()) { pauseRun(runId, "user"); finish(chatId, runId, { phase: "stopped" }); return false; }
      const text = (result as TurnResult | null)?.text ?? "";
      if (text) { parsed = parsePlanBlock(text, roster.members); note = withoutBlocks(text); }
    }
    // No readable plan from the lead: one task for the lead - the completion check then plans what is still missing. A Goal is never stuck for want of a plan.
    const planned = savePlan(chatId, run, parsed ?? [{ title: ko() ? "요청한 일을 시작해 첫 결과를 만들기" : "Start the job and produce a first result", assignee: lead, doneWhen: criteriaOf(run)[0] ?? objective.slice(0, 200), dependsOn: [] }], note);
    const lines = planned.map((task) => `${task.id} · ${task.assignee.name} — ${task.title}${task.dependsOn.length ? ` (after ${task.dependsOn.join(", ")})` : ""}`);
    deps.memberPost(chatId, lead, `${note ? `${note}\n\n` : ""}${ko() ? "계획" : "Plan"}:\n${lines.map((line) => `- ${line}`).join("\n")}`);
    emit(chatId, runId);
    return true;
  }

  async function roundStep(chatId: string, runId: string, batch: LongRunTaskRecord[], hold: GoalHold): Promise<void> {
    const run = getLongRun(runId);
    const state = readRoomGoalState(chatId);
    if (!run || !state) return;
    const objective = getChatGoalRevision(run.goalId)?.objective ?? run.objective;
    const steps: Array<{ member: LeadMember; goal: GoalStepSpec }> = [];
    for (const task of batch) {
      const member = memberById(chatId, task.assignedWorkerId);
      if (!member) { setLongRunTaskState({ runId, taskId: task.id, state: "failed", blockedReason: "member_left", actorKind: "host" }); syncPlanNode(run.goalId, task.id, { status: "retired" }); continue; }
      bumpAttempt(runId, task.id, 1);
      setLongRunTaskState({ runId, taskId: task.id, state: "doing", assignedWorkerId: member.agentId, actorKind: "host" });
      const attempt = attemptsOf(runId, task.id);
      steps.push({ member, goal: { prompt: buildTaskPrompt({ objective, criteria: criteriaOf(run), task: { id: task.id, title: task.title, objective: task.objective }, tree: treeOf(chatId, runId), attempt }),
        onSettled: (result) => settleTask(chatId, run, task, member, result, hold) } });
    }
    emit(chatId, runId);
    if (steps.length > 0) await hold.round(steps, state.permission);
    // A task whose turn never reported (the round ended under it) goes back to the list; it is tried again, within its attempts.
    for (const task of batch) {
      const now = roomTasks(runId).find((item) => item.id === task.id);
      if (now?.state === "doing") { setLongRunTaskState({ runId, taskId: task.id, state: "todo", actorKind: "host" }); bumpAttempt(runId, task.id, -1); }
    }
    emit(chatId, runId);
  }

  function settleTask(chatId: string, run: LongRunRecord, task: LongRunTaskRecord, member: LeadMember, result: TurnResult, hold: GoalHold): void {
    const runId = run.id;
    if (hold.stopped() || result.status === "cancelled") { setLongRunTaskState({ runId, taskId: task.id, state: "todo", actorKind: "host" }); bumpAttempt(runId, task.id, -1); return; }
    const text = result.text?.trim() ?? "";
    if (result.status === "completed" && text) {
      const blocked = taskBlockedReason(text);
      if (blocked) {
        setLongRunTaskState({ runId, taskId: task.id, state: "blocked", blockedReason: blocked, evidenceRef: text.slice(-300), actorKind: "worker", actorId: member.agentId });
        syncPlanNode(run.goalId, task.id, { payload: { evidence: `blocked: ${blocked}`.slice(0, 300) } });
        return;
      }
      setLongRunTaskState({ runId, taskId: task.id, state: "completed", evidenceRef: text.slice(0, 300), actorKind: "worker", actorId: member.agentId });
      syncPlanNode(run.goalId, task.id, { status: "done", payload: { evidence: text.slice(0, 300) } });
      return;
    }
    const attempts = attemptsOf(runId, task.id);
    if (attempts >= ROOM_GOAL_TASK_ATTEMPTS) {
      setLongRunTaskState({ runId, taskId: task.id, state: "failed", blockedReason: result.failure?.code ?? result.failure?.kind ?? "turn_failed", actorKind: "host" });
      syncPlanNode(run.goalId, task.id, { payload: { failures: attempts } });
      deps.systemLine(chatId, ko() ? `${member.name}: '${task.title}' 작업을 ${attempts}번 시도했지만 끝내지 못해 실패로 두었어요.` : `${member.name} could not finish "${task.title}" in ${attempts} tries; it is marked failed.`);
    } else {
      setLongRunTaskState({ runId, taskId: task.id, state: "todo", actorKind: "host" });
    }
  }

  /** No task can run: the lead checks the work. "ended" when the Goal is over (done, or blocked at a bound); "again" to go on with new tasks. */
  async function checkStep(chatId: string, runId: string, hold: GoalHold): Promise<"again" | "ended"> {
    patchState(chatId, { phase: "checking" });
    const run = getLongRun(runId);
    const roster = deps.roster(chatId);
    const state = readRoomGoalState(chatId);
    const lead = roster ? leadOf(roster.members) : undefined;
    if (!run || !roster || !state || !lead) { holdRun(chatId, runId, "room_goal_no_members", ko() ? "이 방에는 목표를 맡을 팀원이 없어요." : "This room has nobody to take the goal."); finish(chatId, runId, { phase: "stopped" }); return "ended"; }
    if (state.checks >= ROOM_GOAL_MAX_CHECKS) {
      holdRun(chatId, runId, "room_goal_review_limit", ko() ? `완료 점검을 ${ROOM_GOAL_MAX_CHECKS}번 했는데도 목표가 끝나지 않아 멈췄어요. 상황을 보고 목표 칩에서 이어가 주세요.` : `The goal was checked ${ROOM_GOAL_MAX_CHECKS} times and is still not done, so it stopped. Look at where it stands and resume it from the goal chip.`);
      finish(chatId, runId, { phase: "stopped", checks: 0 });
      return "ended";
    }
    const tasks = roomTasks(runId);
    const stalled = tasks.filter((task) => task.state === "failed" || task.state === "blocked" || (task.state === "todo" && attemptsOf(runId, task.id) >= ROOM_GOAL_TASK_ATTEMPTS)).map((task) => `${task.id} ${task.state}${task.blockedReason ? `: ${task.blockedReason}` : ""}`);
    const objective = getChatGoalRevision(run.goalId)?.objective ?? run.objective;
    let result: TurnResult | null = null;
    await hold.round([{ member: lead, goal: { prompt: buildCheckPrompt({ objective, criteria: criteriaOf(run), tree: treeOf(chatId, runId), stalled }), silent: true, onSettled: (outcome) => { result = outcome; } } }], state.permission);
    if (hold.stopped()) return "again"; // the loop head pauses the Goal
    const text = (result as TurnResult | null)?.text ?? "";
    const verdict = text ? parseCheckBlock(text, roster.members) : null;
    if (!verdict) {
      const unreadable = state.unreadableChecks + 1;
      patchState(chatId, { unreadableChecks: unreadable });
      if (unreadable >= 2) { holdRun(chatId, runId, "room_goal_check_unreadable", ko() ? "목표가 끝났는지 확인하지 못해 멈췄어요. 목표 칩에서 이어가 주세요." : "The goal's completion could not be checked, so it stopped. Resume it from the goal chip."); finish(chatId, runId, { phase: "stopped", unreadableChecks: 0 }); return "ended"; }
      return "again";
    }
    patchState(chatId, { unreadableChecks: 0, checks: state.checks + 1 });
    const note = withoutBlocks(text);
    if (verdict.done) {
      deps.memberPost(chatId, lead, note || verdict.summary || (ko() ? "목표를 마쳤어요." : "The goal is done."));
      try { closeGoal(run.goalId, "completed", "model-judgment", { reason: "room-goal-verified" }); }
      catch (error) { holdRun(chatId, runId, "room_goal_close_refused", ko() ? "목표를 닫지 못했어요. 목표 칩에서 확인해 주세요." : "The goal could not be closed. Check it from the goal chip."); console.warn("[room-goal] close refused:", error instanceof Error ? error.message : String(error)); finish(chatId, runId, { phase: "stopped" }); return "ended"; }
      deps.systemLine(chatId, ko() ? "목표를 마쳤어요." : "The goal is complete.");
      finish(chatId, runId, { phase: "done" });
      try { getDb().prepare("DELETE FROM meta WHERE key = ?").run(key(chatId)); } catch { /* the finished row is harmless */ }
      emit(chatId, runId);
      return "ended";
    }
    if (verdict.tasks.length === 0) {
      // "Not done" with nothing to do about it: counted as no progress, so a lead that only says "not yet" ends in a stop and not in a loop.
      const noProgress = (readRoomGoalState(chatId)?.noProgress ?? 0) + 1;
      patchState(chatId, { noProgress });
      if (noProgress >= ROOM_GOAL_NO_PROGRESS_ROUNDS) { holdRun(chatId, runId, "room_goal_no_progress", ko() ? "목표가 끝나지 않았지만 더 할 일을 찾지 못해 멈췄어요. 새 지시를 써 주세요." : "The goal is not done but nobody found more to do, so it stopped. Write a new direction."); finish(chatId, runId, { phase: "stopped" }); return "ended"; }
      return "again";
    }
    const added = addTasks(chatId, run, verdict.tasks);
    deps.memberPost(chatId, lead, `${note ? `${note}\n\n` : ""}${ko() ? "다음 작업" : "Next"}:\n${added.map((task) => `- ${task.id} · ${task.assignee.name} — ${task.title}`).join("\n")}`);
    patchState(chatId, { noProgress: 0, phase: "working" });
    emit(chatId, runId);
    return "again";
  }

  // ── intake, resume, recovery ───────────────────────────────────────────────────────────────

  /** The owner's line is a big job: admit it as a Goal (the same intake and admission a one-to-one chat uses) and hand the router the driver. Null: an ordinary request. */
  async function intake(input: { roomChatId: string; ownerMessageId: string; text: string; permission: LeadPermission; runId: string; signal: AbortSignal }): Promise<{ drive(hold: GoalHold): Promise<void> } | null> {
    try {
      if (process.env.AGENTLAS_ROOM_GOALS === "off") return null;
      if (input.text.trim().length < MIN_JOB_CHARS || Date.now() < judgeDownUntil) return null;
      const roster = deps.roster(input.roomChatId);
      if (!roster || roster.members.length === 0) return null;
      const chat = getChat(input.roomChatId);
      if (!chat) return null;
      // A room that already holds a live Goal answers its lines as ordinary requests (the Goal goes on beside them).
      if (chat.goalId) { const existing = getLongRunByGoalId(chat.goalId); if (existing && !LONG_RUN_TERMINAL_STATUSES.has(existing.status)) return null; }
      // Rooms take a finite multi-step job. A single reply, a question, an ongoing mandate or a timed series is answered the ordinary way.
      const judge: NonNullable<RoomGoalDeps["resolveIntent"]> = async (source, options) => {
        const decision = await (deps.resolveIntent ?? (await import("../long-run/judged-auto-goal-intent")).resolveAutomaticGoalIntent as NonNullable<RoomGoalDeps["resolveIntent"]>)(source, options);
        if ("classification" in decision && decision.classification === "unavailable") return decision;
        const plain = decision as GoalIntakeDecision;
        const wanted = isGoalAdmittingDecision(plain) && resolveGoalLifecycle(plain.lifecycle) === "finite" && !plain.cadence;
        return wanted ? plain : { messageId: plain.messageId, intent: "unknown", commitment: "uncertain" } satisfies GoalIntakeDecision;
      };
      const waitMs = deps.intakeWaitMs ?? ROOM_GOAL_INTAKE_WAIT_MS;
      const abort = new AbortController();
      input.signal.addEventListener("abort", () => abort.abort(), { once: true });
      const timer = setTimeout(() => abort.abort(), waitMs);
      (timer as { unref?: () => void }).unref?.();
      let prepared: Awaited<ReturnType<typeof prepareInvocationAutomaticGoal>>;
      try {
        prepared = await prepareInvocationAutomaticGoal({ runId: input.runId, chatId: input.roomChatId, sourceMessageId: input.ownerMessageId, userPrompt: input.text, permission: input.permission, signal: abort.signal, resolveIntent: judge });
      } finally { clearTimeout(timer); }
      if (prepared.kind === "unavailable" || abort.signal.aborted && !input.signal.aborted) judgeDownUntil = Date.now() + JUDGE_DOWN_SKIP_MS;
      if (prepared.kind === "unavailable") console.warn(`[room-goal] the intake judgment was unavailable (${prepared.reason}${prepared.stage ? `, ${prepared.stage}` : ""}${prepared.causeCode ? `, ${prepared.causeCode}` : ""}); the line is answered the ordinary way`);
      if (prepared.kind !== "admitted" || input.signal.aborted) return null;
      const run = prepared.run;
      writeRoomGoalState(input.roomChatId, { goalId: run.goalId, runId: run.id, ownerMessageId: input.ownerMessageId, permission: input.permission, phase: "planning", checks: 0, noProgress: 0, unreadableChecks: 0,
        holder: { pid: process.pid, pstart: processHolder().startedAt }, startedAt: Date.now() });
      try { transitionLongRun({ runId: run.id, to: "running", actorKind: "host", reason: "room-goal-dispatch", ...(instance() ? { appInstanceId: instance() } : {}) }); }
      catch (error) { getDb().prepare("DELETE FROM meta WHERE key = ?").run(key(input.roomChatId)); throw error; }
      deps.systemLine(input.roomChatId, ko() ? "큰 일이라 목표로 맡았어요. 팀장이 계획을 세우고 팀원들이 나눠서 이어가요. 멈추려면 중단을 누르세요." : "This is a big job, so it became a goal. The lead plans it and the members take it from there. Press Stop to stop it.");
      emit(input.roomChatId, run.id);
      return { drive: (hold) => drive(input.roomChatId, run.id, hold) };
    } catch (error) {
      console.warn("[room-goal] intake failed; the line is answered the ordinary way:", error instanceof Error ? error.message : String(error));
      return null;
    }
  }

  /** Takes a paused / blocked / interrupted Goal of this room back into `running` and starts its driver (this process). Returns what happened. */
  function resume(chatId: string, by: "owner" | "host"): "started" | "already_running" | "not_stopped" | "no_goal" {
    const state = readRoomGoalState(chatId);
    if (!state) return "no_goal";
    if (active.has(chatId)) return "already_running";
    let run = getLongRun(state.runId);
    if (!run || LONG_RUN_TERMINAL_STATUSES.has(run.status)) { try { getDb().prepare("DELETE FROM meta WHERE key = ?").run(key(chatId)); } catch { /* gone */ } return "no_goal"; }
    if (by === "host" && state.holder.pid !== process.pid && leadRequestHolderAlive({ pid: state.holder.pid, pstart: state.holder.pstart })) return "already_running"; // another live process drives it
    try {
      if (run.status === "paused" || run.status === "blocked" || run.status === "waiting_user" || run.status === "waiting_tool" || run.status === "verifying") {
        run = by === "owner" ? resumeLongRunByUser(run.id, instance() ?? run.appInstanceId ?? "room-goal", run.version) : transitionLongRun({ runId: run.id, to: "queued", actorKind: "host", reason: "room-goal-resume", ...(instance() ? { appInstanceId: instance() } : {}) });
      }
      if (run.status === "queued") run = transitionLongRun({ runId: run.id, to: "running", actorKind: by === "owner" ? "user" : "host", reason: "room-goal-resume", ...(instance() ? { appInstanceId: instance() } : {}) });
    } catch (error) { console.warn("[room-goal] resume refused:", error instanceof Error ? error.message : String(error)); return "not_stopped"; }
    if (run.status !== "running") return "not_stopped";
    if (by === "owner") patchState(chatId, { noProgress: 0, unreadableChecks: 0, checks: 0, stoppedFor: undefined });
    patchState(chatId, { holder: { pid: process.pid, pstart: processHolder().startedAt }, phase: "working" });
    const hold = deps.openHold(chatId);
    void drive(chatId, state.runId, hold);
    emit(chatId, state.runId);
    return "started";
  }

  /** App start: every Goal of a room that the closing of the app (or a crash) cut off goes on where it was (the host's own pause only; the owner's pause and a blocked Goal stay). Returns the rooms continued. */
  function recover(): string[] {
    const continued: string[] = [];
    let rows: Array<{ id: string }> = [];
    try { rows = getDb().prepare("SELECT substr(key, ?) AS id FROM meta WHERE key LIKE ?").all(META_PREFIX.length + 1, `${META_PREFIX}%`) as Array<{ id: string }>; } catch { return continued; }
    for (const { id } of rows) {
      try {
        const state = readRoomGoalState(id);
        if (!state || active.has(id)) continue;
        const run = getLongRun(state.runId);
        if (!run || LONG_RUN_TERMINAL_STATUSES.has(run.status) || !getChat(id)) { getDb().prepare("DELETE FROM meta WHERE key = ?").run(key(id)); continue; }
        const hostPause = run.status === "paused" && (run.pauseReason === "app_closed" || run.pauseReason === "crash_recovery");
        if (!(hostPause || run.status === "running" || run.status === "queued")) continue;
        if (resume(id, "host") === "started") continued.push(id);
      } catch (error) { console.warn("[room-goal] a room's Goal could not be continued:", error instanceof Error ? error.message : String(error)); }
    }
    return continued;
  }

  /** What the room's working row shows from the records alone (a restart, a reload, another process): is a Goal going, how far, who works on what. */
  function view(chatId: string): { active: boolean; runId: string; goalId: string; status: string; phase: RoomGoalPhase; tasks: { total: number; done: number; doing: number; failed: number }; working: string[] } | null {
    const state = readRoomGoalState(chatId);
    if (!state) return null;
    const run = getLongRun(state.runId);
    if (!run) return null;
    const tasks = roomTasks(state.runId);
    const holderAlive = state.holder.pid === process.pid ? active.has(chatId) : leadRequestHolderAlive({ pid: state.holder.pid, pstart: state.holder.pstart });
    return { active: run.status === "running" && (holderAlive || active.has(chatId)), runId: run.id, goalId: run.goalId, status: run.status, phase: state.phase,
      tasks: { total: tasks.length, done: tasks.filter((task) => task.state === "completed").length, doing: tasks.filter((task) => task.state === "doing").length, failed: tasks.filter((task) => task.state === "failed").length },
      working: tasks.filter((task) => task.state === "doing" && task.assignedWorkerId).map((task) => task.assignedWorkerId!) };
  }

  return { intake, resume, recover, view, isDriving: (chatId: string) => active.has(chatId), roomGoalStatesOpen: () => active.size };
}
export type RoomGoalService = ReturnType<typeof createRoomGoalService>;
