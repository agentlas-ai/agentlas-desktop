/**
 * The drafts of automations a paired phone describes (shared/mobile-automation-describe.ts). The work is the window's (workflow/graph-authoring-service.ts);
 * here is what the window's screen keeps for itself: the questions and answers so far, the built steps, and what waits for the person.
 * A draft lives in this process only, one per phone, and is let go two hours after the phone last asked about it. Whether this phone may ask is the
 * authority's decision, made before.
 */
import { randomUUID } from "node:crypto";
import { humanSchedule } from "../../shared/graph-blueprint";
import { MOBILE_DESCRIBE_ROUNDS, type MobileAutomationDescribeReply, type MobileAutomationDraft, type MobileAutomationDraftStep } from "../../shared/mobile-automation-describe";
import type { GraphBuildRecoveryPlan, WorkflowGraph } from "../../shared/types";
import type { GraphAuthoringSender } from "../workflow/graph-authoring-service";
import { sanitizeMobileBridgeText } from "./sanitize";

type Service = typeof import("../workflow/graph-authoring-service");
type Interview =
  | { ok: false; reason: string; nextAction: string }
  | { ok: true; kind: "ask"; questions: Array<{ id: string; question: string; why?: string; choices?: string[] }> }
  | { ok: true; kind: "blueprint"; blueprint: unknown; graph: WorkflowGraph; scheduleHuman: string; triggerType: string };
type Created = { ok: false; reason: string; nextAction: string } | { ok: true; id: string; name: string };
type Checked = Awaited<ReturnType<Service["checkAutomationBlueprint"]>>;
type Applied = Awaited<ReturnType<Service["applyAutomationBuildRecovery"]>>;
interface Answer { questionId: string; question: string; answer: string }
interface InterviewState { request: string; answers: Answer[]; asked: string[]; round: number }
type Blocked = NonNullable<Extract<Checked, { blocked: object }>["blocked"]>;

export interface DescribePorts {
  interview(sender: GraphAuthoringSender, state: unknown, context: { requestId: string }): Promise<Interview>;
  check(sender: GraphAuthoringSender, payload: unknown): Promise<Checked>;
  recover(sender: GraphAuthoringSender, payload: unknown): Promise<Applied>;
  create(payload: unknown): Created;
  propose(id: string, request: string, cancel: AbortSignal): ReturnType<Service["requestAutomationGraphPatch"]>;
  applyChange(id: string, proposalId: string): { ok: true } | { ok: false; reason: string };
  /** null: there is no such automation. */
  automation(id: string): { name: string; hasSteps: boolean } | null;
  agentName(ref: string): string | null;
  korean(): boolean;
  /** Something was saved: the triggers and the phone's picture of this computer are read again. */
  saved(id: string): void;
  now(): number;
}

const KEEP_MS = 2 * 60 * 60_000;
/** The recovery kinds that open a window or a system page here: of no use to a person who is not at the computer. */
const AT_COMPUTER = new Set(["browser_login", "open_browser_setup", "open_mac_permissions", "agentlas_sign_in"]);

interface Draft {
  id: string; key: string; deviceId: string; automationId: string | null; request: string;
  step: number; phase: MobileAutomationDraft["phase"]; touchedAt: number;
  state: InterviewState | null; questions: MobileAutomationDraft["questions"];
  ready: { name: string; goal: string; scheduleHuman: string; byClock: boolean; graph: WorkflowGraph } | null;
  /** What was asked for, sentence by sentence: a proposal is always made against the saved steps. */
  asks: string[]; proposal: { id: string; view: NonNullable<MobileAutomationDraft["change"]> } | null;
  recovery: { plan: GraphBuildRecoveryPlan; blocked: Blocked } | null;
  problem: MobileAutomationDraft["problem"]; saved: MobileAutomationDraft["saved"];
  live: string[]; stop: (() => void) | null; work: number;
}

const shown = (value: unknown, max = 1_024): string => (typeof value === "string" ? sanitizeMobileBridgeText(value, max) : "");
let senders = 0;

/** A draft as the asker of the window's functions: it ends when the draft does. Its ids never meet a window's. */
function asker(onStep: (title: string) => void): { sender: GraphAuthoringSender; end(): void } {
  let ended = false;
  const waiting = new Set<() => void>();
  return {
    sender: {
      id: -(++senders),
      isDestroyed: () => ended,
      once: (_event, listener) => waiting.add(listener),
      removeListener: (_event, listener) => waiting.delete(listener),
      send: (_channel, payload) => { const title = (payload as { title?: unknown } | null)?.title; if (!ended && typeof title === "string") onStep(title); },
    },
    end() { if (ended) return; ended = true; for (const listener of [...waiting]) listener(); waiting.clear(); },
  };
}

export function createAutomationDescribe(ports: DescribePorts) {
  const drafts = new Map<string, Draft>();
  const t = (ko: string, en: string): string => (ports.korean() ? ko : en);

  function drop(draft: Draft): void { drafts.delete(draft.id); draft.work += 1; draft.stop?.(); draft.stop = null; }
  function sweep(): void { for (const draft of drafts.values()) if (ports.now() - draft.touchedAt > KEEP_MS) drop(draft); }

  function stepsOf(graph: WorkflowGraph): MobileAutomationDraftStep[] {
    return graph.nodes.filter((node) => node.type !== "trigger").slice(0, 100).map((node) => {
      const config = (node.config ?? {}) as Record<string, unknown>;
      const ref = typeof config.ref === "string" && config.ref ? config.ref : null, role = typeof config.role === "string" ? config.role : "";
      return {
        title: shown(node.label, 200),
        outside: config.effect === "mutation",
        who: ref ? shown(ports.agentName(ref) ?? ref, 200) : null,
        whoMissing: !ref && role ? shown(role, 200) : null,
        checks: (Array.isArray(config.items) ? config.items as Array<{ text?: unknown; kind?: unknown }> : []).slice(0, 30)
          .map((item) => ({ text: shown(item?.text, 400), mustNot: item?.kind === "mustNot" })).filter((item) => item.text),
      };
    });
  }

  function view(draft: Draft): MobileAutomationDraft {
    const { ready, recovery, proposal, problem } = draft;
    const when = (locale: "ko" | "en"): string => ready ? shown(humanSchedule(ready.scheduleHuman, locale), 200) : "";
    return {
      draftId: draft.id, step: draft.step, automationId: draft.automationId, request: draft.request, phase: draft.phase,
      liveSteps: draft.live.map((title) => shown(title, 200)), round: (draft.state?.round ?? 0) + 1, maxRounds: MOBILE_DESCRIBE_ROUNDS,
      questions: draft.questions,
      plan: ready ? { name: shown(ready.name, 200), goal: shown(ready.goal), whenKo: when("ko"), whenEn: when("en"), byClock: ready.byClock, steps: stepsOf(ready.graph) } : null,
      change: proposal?.view ?? null,
      blocked: recovery ? {
        summary: shown(recovery.plan.summary), question: shown(recovery.plan.question ?? ""),
        // "Go on in the chat" is the sentence field of the phone's own page.
        options: recovery.plan.options.filter((row) => !AT_COMPUTER.has(row.kind) && row.kind !== "ask_in_session").map((row) => ({ actionId: row.actionId, kind: row.kind, label: shown(row.label, 200) })),
        atComputer: recovery.plan.options.filter((row) => AT_COMPUTER.has(row.kind)).map((row) => shown(row.label, 200)),
      } : null,
      problem: problem ? { reason: shown(problem.reason), nextAction: shown(problem.nextAction) } : null,
      saved: draft.saved ? { automationId: draft.saved.automationId, name: shown(draft.saved.name, 200) } : null,
    };
  }

  /** Runs one piece of work of the draft; what it finds is written only while the draft still waits for this very piece. */
  function begin(draft: Draft, phase: "thinking" | "checking", work: (sender: GraphAuthoringSender, cancel: AbortSignal) => Promise<() => void>): void {
    const mine = ++draft.work, resting = draft.phase;
    const { sender, end } = asker((title) => { if (draft.work === mine && !draft.live.includes(title) && draft.live.length < 60) draft.live.push(title); });
    const cancel = new AbortController();
    draft.stop = () => { cancel.abort(); end(); };
    Object.assign(draft, { phase, step: draft.step + 1, live: [], problem: null });
    const settle = (write: () => void): void => {
      if (draft.work !== mine) return;
      draft.step += 1; draft.stop = null;
      // Writing can fail too (the store is busy): without this the phone went on saying "checking" until the draft ran out.
      try { write(); } catch (error) { console.error("[mobile] automation draft could not be written:", error); broke(); }
      end();
    };
    const broke = (): void => fail(draft, resting, {
      reason: t("만들지 못했습니다.", "Could not build it."), nextAction: t("잠시 뒤 다시 시도해 주세요.", "Try again in a moment."),
    });
    work(sender, cancel.signal).then(settle, () => settle(broke));
  }

  /** Back to what the person had before; with nothing before, the draft ends here. */
  function fail(draft: Draft, resting: Draft["phase"], problem: { reason: string; nextAction: string }): void {
    draft.problem = problem;
    draft.phase = resting === "asking" ? "asking" : resting === "blocked" && draft.recovery ? "blocked" : draft.ready || draft.proposal ? "ready" : "failed";
  }

  function interview(draft: Draft, next: InterviewState): void {
    const resting = draft.phase;
    begin(draft, "thinking", async (sender) => {
      const answer = await ports.interview(sender, next, { requestId: randomUUID() });
      return () => {
        if (!answer.ok) { fail(draft, resting, { reason: answer.reason, nextAction: answer.nextAction }); return; }
        draft.state = next; draft.recovery = null;
        if (answer.kind === "ask") {
          draft.questions = answer.questions.map((q) => ({ id: q.id, question: shown(q.question), why: shown(q.why ?? ""), choices: (q.choices ?? []).slice(0, 12).map((choice) => shown(choice, 300)) }));
          draft.ready = null; draft.phase = "asking";
          return;
        }
        const blueprint = answer.blueprint as { name?: string; goal?: string };
        draft.questions = [];
        draft.ready = { name: blueprint.name || t("새 자동화", "New automation"), goal: blueprint.goal ?? "", scheduleHuman: answer.scheduleHuman, byClock: answer.triggerType === "schedule", graph: answer.graph };
        draft.phase = "ready";
      };
    });
  }

  function propose(draft: Draft, asks: string[]): void {
    const resting = draft.phase, id = draft.automationId!;
    begin(draft, "thinking", async (_sender, cancel) => {
      const answer = await ports.propose(id, asks.join("\n"), cancel);
      return () => {
        if (!answer.ok) { fail(draft, resting, { reason: answer.reason, nextAction: answer.nextAction }); return; }
        const names = (rows: readonly string[]): string[] => rows.slice(0, 60).map((row) => shown(row, 200));
        draft.asks = asks;
        draft.proposal = { id: answer.proposalId, view: { rationale: shown(answer.rationale ?? ""), added: names(answer.summary.added), removed: names(answer.summary.removed),
          changed: names(answer.summary.changed), risks: [...answer.risks] } };
        draft.phase = "ready";
      };
    });
  }

  function store(draft: Draft, graph: WorkflowGraph): void {
    const ready = draft.ready!;
    const made = ports.create({ name: ready.name, graph, scheduleHuman: ready.scheduleHuman, goal: ready.goal });
    if (!made.ok) { draft.problem = { reason: made.reason, nextAction: made.nextAction }; draft.phase = "ready"; return; }
    draft.saved = { automationId: made.id, name: made.name }; draft.recovery = null; draft.phase = "saved";
    ports.saved(made.id);
  }

  function tryAndStore(draft: Draft, graph: WorkflowGraph): void {
    begin(draft, "checking", async (sender) => {
      const checked = await ports.check(sender, { graph, goal: draft.ready!.goal, requestId: randomUUID() });
      return () => settleCheck(draft, graph, checked);
    });
  }

  function settleCheck(draft: Draft, tried: WorkflowGraph, checked: Checked): void {
    // What the try repaired by itself is what is kept: the broken original is never saved in its place.
    const fixes = new Map((("repaired" in checked ? checked.repaired : undefined) ?? []).map((row) => [row.nodeId, row.code]));
    const graph = fixes.size === 0 ? tried : { ...tried, nodes: tried.nodes.map((node) => fixes.has(node.id) ? { ...node, config: { ...(node.config ?? {}), code: fixes.get(node.id)! } } : node) };
    draft.ready = { ...draft.ready!, graph };
    if (checked.ok) { store(draft, graph); return; }
    if (checked.blocked && checked.recovery && !checked.recovery.unavailable) {
      draft.recovery = { plan: checked.recovery, blocked: checked.blocked }; draft.phase = "blocked";
      return;
    }
    draft.recovery = null; draft.phase = "ready";
    draft.problem = checked.blocked
      ? { reason: checked.blocked.cause || t("아직 안 되는 단계가 있습니다.", "A step does not work yet."), nextAction: t("고칠 점을 적거나, 꺼둔 채로 저장할 수 있습니다.", "Say what to change, or save it switched off as it is.") }
      : { reason: ("reason" in checked && checked.reason) || t("초안 확인을 마치지 못했습니다.", "The draft check did not finish."), nextAction: ("nextAction" in checked && checked.nextAction) || t("초안을 유지했습니다. 다시 저장해 주세요.", "The draft is kept. Save it again.") };
  }

  const answerOf = (draft: Draft): MobileAutomationDescribeReply => ({ ok: true, draft: view(draft) });
  const find = (id: string, deviceId: string): Draft | null => {
    sweep();
    const draft = drafts.get(id);
    if (!draft || draft.deviceId !== deviceId) return null;
    draft.touchedAt = ports.now();
    return draft;
  };
  /** The draft, when it still stands where the person saw it and `phases` lets this be done. */
  function at(deviceId: string, id: string, step: number, phases: readonly Draft["phase"][], act: (draft: Draft) => void): MobileAutomationDescribeReply {
    const draft = find(id, deviceId);
    if (!draft) return { ok: false, code: "not_found" };
    if (draft.step !== step || !phases.includes(draft.phase)) return { ok: false, code: "changed", draft: view(draft) };
    act(draft);
    return answerOf(draft);
  }

  return {
    start(deviceId: string, input: { key: string; automationId: string | null; request: string }): MobileAutomationDescribeReply {
      sweep();
      const mine = [...drafts.values()].filter((draft) => draft.deviceId === deviceId);
      const same = mine.find((draft) => draft.key === input.key);
      if (same) { same.touchedAt = ports.now(); return answerOf(same); }
      if (input.automationId !== null) {
        const automation = ports.automation(input.automationId);
        if (!automation) return { ok: false, code: "automation_not_found" };
        if (!automation.hasSteps) return { ok: false, code: "no_steps" };
      }
      mine.forEach(drop);
      const request = input.request.trim();
      const draft: Draft = { id: randomUUID(), key: input.key, deviceId, automationId: input.automationId, request, step: 0, phase: "failed", touchedAt: ports.now(), state: null, questions: [],
        ready: null, asks: [], proposal: null, recovery: null, problem: null, saved: null, live: [], stop: null, work: 0 };
      drafts.set(draft.id, draft);
      if (draft.automationId === null) interview(draft, { request, answers: [], asked: [], round: 0 });
      else propose(draft, [request]);
      return answerOf(draft);
    },
    get(deviceId: string, id: string | null): MobileAutomationDescribeReply {
      if (id === null) {
        sweep();
        const draft = [...drafts.values()].find((row) => row.deviceId === deviceId && row.phase !== "saved");
        return { ok: true, draft: draft ? view(draft) : null };
      }
      const draft = find(id, deviceId);
      return draft ? answerOf(draft) : { ok: false, code: "not_found" };
    },
    answer(deviceId: string, id: string, step: number, answers: ReadonlyArray<{ id: string; answer: string }>): MobileAutomationDescribeReply {
      const given = new Map(answers.map((row) => [row.id, row.answer.trim()]));
      const draft = find(id, deviceId);
      // Every question is answered, as in the window; "you decide" is an answer.
      if (draft && draft.step === step && draft.phase === "asking" && draft.questions.some((q) => !given.get(q.id))) return { ok: false, code: "changed", draft: view(draft) };
      return at(deviceId, id, step, ["asking"], (row) => {
        const state = row.state!, now = row.questions.map((q) => ({ questionId: q.id, question: q.question, answer: given.get(q.id)! }));
        interview(row, { request: state.request, answers: [...state.answers, ...now], asked: [...new Set([...state.asked, ...now.map((a) => a.questionId)])], round: state.round + 1 });
      });
    },
    revise(deviceId: string, id: string, step: number, note: string): MobileAutomationDescribeReply {
      return at(deviceId, id, step, ["ready", "blocked"], (draft) => {
        if (draft.automationId !== null) { propose(draft, [...draft.asks, note.trim()]); return; }
        const state = draft.state!;
        interview(draft, { ...state, round: state.round + 1, answers: [...state.answers, { questionId: `revise-${state.round}`, answer: note.trim(),
          question: t("확인 화면을 보고 사람이 고쳐 달라고 한 것", "Revision the person asked for after reviewing the plan") }] });
      });
    },
    /** `asIs`: without the try, switched off, as the person chose after it did not pass. */
    save(deviceId: string, id: string, step: number, asIs: boolean): MobileAutomationDescribeReply {
      const done = find(id, deviceId);
      if (done?.phase === "saved") return answerOf(done);
      return at(deviceId, id, step, ["ready", "blocked"], (draft) => {
        draft.problem = null;
        if (draft.automationId !== null) {
          const applied = ports.applyChange(draft.automationId, draft.proposal!.id);
          draft.step += 1;
          if (applied.ok) {
            draft.saved = { automationId: draft.automationId, name: ports.automation(draft.automationId)?.name ?? "" }; draft.phase = "saved";
            ports.saved(draft.automationId);
          } else draft.problem = { reason: applied.reason, nextAction: t("고칠 점을 다시 적어 주시면 지금 저장된 단계에 맞춰 새로 제안합니다.", "Say the change again and a new one is proposed for the steps as they are now.") };
          return;
        }
        if (asIs) { draft.step += 1; store(draft, draft.ready!.graph); return; }
        tryAndStore(draft, draft.ready!.graph);
      });
    },
    recover(deviceId: string, id: string, step: number, actionId: string): MobileAutomationDescribeReply {
      return at(deviceId, id, step, ["blocked"], (draft) => {
        const { plan, blocked } = draft.recovery!;
        const option = plan.options.find((row) => row.actionId === actionId);
        if (!option || AT_COMPUTER.has(option.kind)) return;
        const graph = draft.ready!.graph;
        begin(draft, "checking", async (sender) => {
          const done = await ports.recover(sender, { graph, goal: draft.ready!.goal, blocked, actionId, requestId: randomUUID() });
          const fixed = "graph" in done ? done.graph : undefined;
          if (fixed) { const checked = await ports.check(sender, { graph: fixed, goal: draft.ready!.goal, requestId: randomUUID() }); return () => settleCheck(draft, fixed, checked); }
          if ("saveNow" in done && done.saveNow) return () => store(draft, graph);
          // The way that did not work is taken away; the others stay.
          return () => {
            draft.recovery = { blocked, plan: { ...plan, options: plan.options.filter((row) => row.actionId !== actionId) } };
            draft.problem = { reason: done.message, nextAction: t("다른 방법을 골라 주세요.", "Pick another way to continue.") }; draft.phase = "blocked";
          };
        });
      });
    },
    close(deviceId: string, id: string): MobileAutomationDescribeReply {
      const draft = find(id, deviceId);
      if (draft) drop(draft);
      return { ok: true, draft: null };
    },
  };
}
export type AutomationDescribe = ReturnType<typeof createAutomationDescribe>;

/** The same drafts for every connection of this process: a phone that reconnects finds its draft where it was. */
let real: AutomationDescribe | null = null;
export async function automationDescribe(saved: (id: string) => void): Promise<AutomationDescribe> {
  onSaved = saved;
  if (real) return real;
  const service = await import("../workflow/graph-authoring-service");
  const { getAutomation } = await import("../store/automations");
  const { listInstalledAgentsReadOnly } = await import("../mcp/registry");
  const { agentDisplayName } = await import("../../shared/agent-display-name");
  const { applyGraphProposal } = await import("../workflow/graph-supervision");
  const { currentUiLocale } = await import("../ui-locale");
  const korean = (): boolean => currentUiLocale() === "ko";
  return real ??= createAutomationDescribe({
    interview: service.interviewAutomationGraph as DescribePorts["interview"], check: service.checkAutomationBlueprint, recover: service.applyAutomationBuildRecovery,
    create: service.createAutomationFromBlueprint as DescribePorts["create"], propose: service.requestAutomationGraphPatch,
    applyChange: (id, proposalId) => {
      // The person saw what changes and what it touches, and pressed Apply: the approval the window's own button gives.
      try { applyGraphProposal(id, proposalId, true); return { ok: true }; }
      catch { return { ok: false, reason: korean() ? "그사이 저장된 단계가 바뀌었거나 실행 중이라 적용하지 않았습니다." : "It was not applied: the saved steps changed meanwhile, or it is running." }; }
    },
    automation: (id) => { const row = getAutomation(id); return row ? { name: row.name, hasSteps: !!row.graph?.nodes?.length } : null; },
    agentName: (ref) => { const agent = listInstalledAgentsReadOnly().find((row) => row.id === ref); return agent ? agentDisplayName(agent, korean() ? "ko" : "en") : null; },
    korean, saved: (id) => onSaved(id), now: Date.now,
  });
}
let onSaved: (id: string) => void = () => undefined;
