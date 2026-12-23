/**
 * Making an automation from words, and changing its steps by a sentence: the work behind the window's screens (ipc.ts automations:interviewGraph,
 * checkBlueprintBeforeSave, applyBuildRecovery, createFromBlueprint, requestGraphPatch) and the paired phone's (mobile-bridge/automation-describe.ts).
 */
import { requiredExecutionPermission } from "../../shared/graph-node-protocol";
import type { RuntimeSelection } from "../../shared/types";
import { newestPartialSnapshot } from "../runtime/partial-snapshot";
import { createAutomation, getAutomation, listAutomations } from "../store/automations";
import { currentUiLocale } from "../ui-locale";
import type { AuthoringSender } from "./graph-authoring-lifecycle";

const L = (ko: string, en: string): string => (currentUiLocale() === "ko" ? ko : en);

/** Who asked: a window, or a phone's draft. Its end ends the request; the names of the steps are sent to it as they are decided. */
export interface GraphAuthoringSender extends AuthoringSender { send(channel: string, payload: unknown): void }

/** One sentence of the person to a proposed change of the saved steps. Nothing is applied here. */
export async function requestAutomationGraphPatch(id: string, request: string, cancel?: AbortSignal) {
  const supervision = await import("./graph-supervision");
  const architect = await import("./graph-architect");
  const { MAX_SELF_CORRECTIONS } = await import("./graph-interview");
  const { callConnectedModelDetailed, awaitConnectedModelRunnerWithAbortGrace } = require("../system-agents/judgment") as typeof import("../system-agents/judgment");
  const sentence=String(request ?? "").trim();
  if (!sentence) return {ok:false as const,code:"ARCHITECT_NO_REQUEST",reason:L("변경 요청이 비어 있습니다.","The change request is empty."),nextAction:""};
  const controller=new AbortController(), release=supervision.bindGraphProposalAbort(id,controller);
  const cancelled=()=>controller.abort(new supervision.GraphSupervisionError("GRAPH_PROPOSAL_CANCELLED"));
  if (cancel?.aborted) cancelled(); else cancel?.addEventListener("abort",cancelled,{once:true});
  const deadline=Date.now()+300_000;
  const timer=setTimeout(()=>controller.abort(new Error("GRAPH_PROPOSAL_TIMEOUT")),Math.max(0,deadline-Date.now()));
  try {
    const base=supervision.captureGraphProposalBase(id);
    let feedback="", lastCode="GRAPH_REPAIR_UNAVAILABLE";
    // A repair model that cannot be reached right now (pool and pin both unanswered) is asked again after a short wait, inside the
    // same 300 s budget, before the owner reads "unavailable": two more asks, 15 s and 30 s later. A cancel ends the wait.
    let unavailableAsks=0;
    const generationRounds: import("./graph-supervision").GraphGenerationEvidence["rounds"] = [];
    for (let round=0;round<=MAX_SELF_CORRECTIONS;round++) {
      supervision.assertGraphProposalBase(base);
      if (controller.signal.aborted || Date.now()>=deadline) throw new supervision.GraphSupervisionError("GRAPH_PROPOSAL_TIMEOUT");
      const detailed=await awaitConnectedModelRunnerWithAbortGrace(callConnectedModelDetailed({
        systemPrompt:architect.buildGraphArchitectPrompt(base.graph,base.goal), input:sentence.slice(0,4000)+feedback,
        outputSchema: { name: "agentlas_graph_patch_proposal_v1", schema: architect.GRAPH_PATCH_OUTPUT_SCHEMA },
        runtimeSelection: base.runtimeSelection,
        pinFallback: "pin_then_worker_pool",
        authoring: true, ledger: { role: "planner", phase: "graph-patch-proposal" }, signal:controller.signal,timeoutMs:Math.max(1,deadline-Date.now()),
      }),controller.signal);
      supervision.assertGraphProposalBase(base);
      if (Date.now()>=deadline) {
        controller.abort(new Error("GRAPH_PROPOSAL_TIMEOUT"));
        throw new supervision.GraphSupervisionError("GRAPH_PROPOSAL_TIMEOUT");
      }
      if (controller.signal.aborted) throw new supervision.GraphSupervisionError("GRAPH_PROPOSAL_CANCELLED");
      if (detailed.text===null && unavailableAsks<2 && deadline-Date.now()>90_000 && !controller.signal.aborted) {
        unavailableAsks+=1;
        await new Promise<void>((resolve)=>{ const wake=setTimeout(resolve,15_000*unavailableAsks); controller.signal.addEventListener("abort",()=>{clearTimeout(wake);resolve();},{once:true}); });
        round-=1; continue;
      }
      generationRounds.push({ round: round + 1, runtimeReceipt: detailed.runtimeReceipt, attempts: detailed.attempts ?? [] });
      if (detailed.text===null) return {ok:false as const,code:"ARCHITECT_UNAVAILABLE",reason:detailed.failure?.message ?? L("수정 모델을 사용할 수 없습니다.","The repair model is unavailable."),nextAction:""};
      const parsed=architect.parseGraphPatchProposal(detailed.text);
      if (parsed.ok) {
        try { return supervision.prepareGraphProposal(base,parsed.patch,{ successfulRound: round + 1, rounds: generationRounds }); }
        catch (error) { if (!(error instanceof supervision.GraphSupervisionError)) throw error; lastCode=error.code;
          if (["GRAPH_PROPOSAL_STALE","GRAPH_EXECUTION_UNSETTLED"].includes(lastCode)) throw error; }
      } else lastCode=parsed.code;
      feedback="\nHost structural verification rejected the previous proposal: "+JSON.stringify({code:lastCode,attempt:round+1})+". Correct the proposal against the same original graph.";
    }
    return {ok:false as const,code:lastCode,reason:L("자동 수정 범위 안에서 구조 검증을 마치지 못했습니다. 저장본은 유지했습니다.","Structural verification could not be completed within the repair budget. The saved graph is unchanged."),nextAction:""};
  } catch (error) {
    return {ok:false as const,code:error instanceof supervision.GraphSupervisionError?error.code:"GRAPH_REPAIR_UNAVAILABLE",
      reason:L("수정 요청이 현재 저장본 또는 실행 상태와 더 이상 맞지 않아 적용하지 않았습니다.","The repair could not be applied to the current saved graph or execution state."),nextAction:""};
  } finally {clearTimeout(timer);release();cancel?.removeEventListener("abort",cancelled);}
}

/** One turn of the interview that makes a new automation from words: it asks, or it answers with a built graph. */
export async function interviewAutomationGraph(sender: GraphAuthoringSender, state: unknown, context?: { requestId?: unknown }) {
  const { beginGraphAuthoringRequest, GraphAuthoringError } = require("./graph-authoring-lifecycle") as typeof import("./graph-authoring-lifecycle");
  let authoring: ReturnType<typeof beginGraphAuthoringRequest> | undefined;
  try {
  authoring = beginGraphAuthoringRequest(sender, context?.requestId);
  const requestOwner = authoring;
  const {
    buildInterviewPrompt, parseInterviewTurn,
  } = require("./graph-interview") as typeof import("./graph-interview");
  const { buildGraphFromBlueprint } = require("../../shared/graph-blueprint") as typeof import("../../shared/graph-blueprint");
  const current = state as import("./graph-interview").InterviewState;
  if (!current || typeof current !== "object" || typeof current.request !== "string") {
    return { ok: false, code: "INTERVIEW_STATE_INVALID", reason: L("만들 내용을 읽지 못했습니다.", "Could not read what to build."), nextAction: L("무엇을 자동으로 하고 싶은지 한 문장으로 말씀해 주세요.", "Say in one sentence what you want automated.") };
  }
  const {
    callConnectedModelDetailed,
    awaitConnectedModelRunnerWithAbortGrace,
  } = require("../system-agents/judgment") as typeof import("../system-agents/judgment");
  const { MAX_SELF_CORRECTIONS, interviewSelfCorrectionProblem } = require("./graph-interview") as typeof import("./graph-interview");
  // One owner answer shares a five-minute deadline across repair attempts;
  // retries never renew the request's cancellation and lifetime boundary.
  const interviewDeadline = requestOwner.deadline;

  /**
   * 한 턴 안에서 **스스로 고칠 기회**를 정해진 횟수만큼 준다.
   *
   * 예전엔 청사진이 검증에 걸리면 "조금 더 구체적으로 말씀해 주시면 다시 시도합니다"로
   * 끝났다. 그건 막다른 길이다 — 무엇이 틀렸는지 **사람은 모르고 우리는 안다**. 형식이
   * 틀린 것은 사람이 다시 말한다고 고쳐지지 않는다. 커널이 지난 실패를 다음 실행 지시에
   * 붙이는 것과 같은 규율로, 무엇이 틀렸는지 모델에게 돌려주고 다시 짓게 한다.
   *
   * 무한히 맡기지 않는 이유: 같은 자리에서 계속 막히면 모델이 못 고치는 문제이고,
   * 계속 부르면 사람은 아무 설명 없이 기다리기만 한다.
   */
  // ★부를 수 있는 자동화 목록을 실물로 실어 준다 — 없으면 모델이 id를 지어낸다.
  const knownGraphs = listAutomations()
    .filter((row) => row.graph && row.graph.nodes?.length)
    .map((row) => ({ id: row.id, name: row.name }));
  let attempt = { ...current, knownGraphs, attempts: [...(current.attempts ?? [])] };
  // A model that cannot be reached right now (pool and pin unanswered, or the call itself failed) is asked again after a short wait,
  // inside the interview's own deadline, before the owner reads "unavailable": two more asks, 15 s and 30 s later. A provider's usage
  // limit or login refusal is not asked again at once (its own time decides), and a cancel ends the wait.
  let unavailableAsks = 0;
  const askAgainLater = async (): Promise<boolean> => {
    if (unavailableAsks >= 2 || interviewDeadline - Date.now() < 90_000 || requestOwner.signal.aborted) return false;
    unavailableAsks += 1;
    await new Promise<void>((resolve) => { const wake = setTimeout(resolve, 15_000 * unavailableAsks);
      requestOwner.signal.addEventListener("abort", () => { clearTimeout(wake); resolve(); }, { once: true }); });
    requestOwner.assertCurrent();
    return true;
  };
  for (let round = 0; round <= MAX_SELF_CORRECTIONS; round += 1) {
    requestOwner.assertCurrent();
    let text: string | null = null;
    try {
      /*
       * ★답이 다 나오기 전에도 **지금까지 정해진 단계**를 화면으로 보낸다.
       *
       * 런타임은 이미 조각을 주고 있었는데(runner.ts onPartial) 판정기가 버리고 있어서,
       * 인터뷰는 완성된 청사진이 올 때까지 아무것도 못 그렸다 — 사람은 몇 십 초를
       * 빈 화면으로 기다렸다. 여기서 조각을 훑어 `"title": "..."` 이 나올 때마다
       * 그 순서대로 흘려보낸다. **완성된 JSON을 기다리지 않는다** — 부분 문자열은
       * 파싱이 안 되는 것이 정상이고, 우리가 필요한 건 "몇 번째 단계가 무엇인가"뿐이다.
       */
      const seenTitles: string[] = [];
      let partialBuf = "";
      const detailedTurn = await awaitConnectedModelRunnerWithAbortGrace(callConnectedModelDetailed({
        systemPrompt: "output: compact JSON only",
        input: buildInterviewPrompt(attempt, currentUiLocale()),
        outputSchema: { name: "agentlas_graph_interview_v1", schema: (await import("../../shared/graph-authoring")).GRAPH_INTERVIEW_OUTPUT_SCHEMA },
        timeoutMs: Math.max(1, interviewDeadline - Date.now()),
        signal: requestOwner.signal,
        // 그래프를 **짓는** 호출이다 — 조회 도구와 이미 동의된 MCP 가 함께 간다.
        // (판정 호출부는 이 깃발을 켜지 않으므로 무도구 잠금이 그대로 유지된다.)
        authoring: true, ledger: { role: "planner", phase: "graph-interview" },
        onPartial: (chunk) => {
          if (requestOwner.signal.aborted || Date.now() >= interviewDeadline || sender.isDestroyed()) return;
          partialBuf = newestPartialSnapshot(partialBuf, chunk, Number.MAX_SAFE_INTEGER, "tail");
          for (const m of partialBuf.matchAll(/"title"\s*:\s*"([^"\\]{1,80})"/g)) {
            const title = m[1];
            if (seenTitles.includes(title)) continue;
            seenTitles.push(title);
            try {
              sender.send("automations:interview:steps", {
                requestId: requestOwner.requestId,
                index: seenTitles.length - 1,
                title,
              });
            } catch { /* The request's window closed. */ }
          }
        },
      }), requestOwner.signal);
      requestOwner.assertCurrent();
      text = detailedTurn.text;
      /*
       * ★표식이 먼저다 — 240자 문구 추측(graph-interview.ts)은 표식 없는 런타임용
       * 폴백으로 강등됐다. 런타임이 이유를 말하며 거절했으면 그 문장을 그대로.
       */
      if (text === null && detailedTurn.failure) {
        if (detailedTurn.failure.kind !== "quota" && detailedTurn.failure.kind !== "auth" && await askAgainLater()) { round -= 1; continue; }
        return {
          ok: false,
          code: "INTERVIEW_MODEL_UNAVAILABLE",
          reason: L(`AI가 만들지 못했습니다 — ${detailedTurn.failure.message}`, `The AI could not build this — ${detailedTurn.failure.message}`),
          nextAction: detailedTurn.failure.kind === "quota"
            ? L("안내에 적힌 시각 이후에 다시 시도하거나, 다른 모델을 연결해 주세요.", "Try again after the time noted in the message, or connect a different model.")
            : L("다른 모델을 연결하거나, 잠시 뒤 다시 시도해 주세요.", "Connect a different model, or try again shortly."),
        };
      }
    } catch (error) {
      requestOwner.assertCurrent();
      if (await askAgainLater()) { round -= 1; continue; }
      return {
        ok: false,
        code: "INTERVIEW_MODEL_UNAVAILABLE",
        reason: L(`AI를 부르지 못했습니다: ${error instanceof Error ? error.message : String(error)}`, `Could not call the AI: ${error instanceof Error ? error.message : String(error)}`),
        nextAction: L("잠시 뒤 다시 시도해 주세요.", "Please try again shortly."),
      };
    }
    if (!text) {
      if (await askAgainLater()) { round -= 1; continue; }
      return {
        ok: false,
        code: "INTERVIEW_MODEL_UNAVAILABLE",
        reason: L("AI가 답하지 못했습니다.", "The AI did not respond."),
        nextAction: L("잠시 뒤 다시 시도해 주세요.", "Please try again shortly."),
      };
    }
    const parsed = parseInterviewTurn(text, attempt);
    if (!parsed.ok) {
      /*
       * ★모델이 형식을 틀린 것과 사람이 답을 안 준 것은 다르다.
       *
       * 출력이 JSON으로 안 읽히면 지금까지는 그 자리에서 인터뷰가 죽고 **사람이 준
       * 답까지 전부 사라졌다.** 화면에는 "자동으로 돌릴 일을 한 문장으로 다시 적어
       * 주세요"가 떴다 — 사람 문장이 틀린 것처럼(실측, 연속 3회 재현).
       * 형식 문제는 이미 스스로 고치게 하는 장치가 있다. 같은 예산 안에서 그쪽으로 보낸다.
       */
      const selfCorrection = interviewSelfCorrectionProblem(parsed.code, attempt);
      if (selfCorrection === null || attempt.attempts.length >= MAX_SELF_CORRECTIONS) {
        return parsed;
      }
      attempt = {
        ...attempt,
        attempts: [...attempt.attempts, { round: attempt.round, problems: [selfCorrection] }],
      };
      continue;
    }
    if (parsed.turn.kind === "ask") {
      return { ok: true as const, kind: "ask" as const, questions: parsed.turn.questions };
    }
    if (parsed.turn.kind === "retry") {
      attempt = {
        ...attempt,
        attempts: [...attempt.attempts, {
          round: attempt.round,
          problems: parsed.turn.problems,
          // 다음 시도가 이보다 작아지면 막는다 — 문제를 지워서 고치는 것을 코드가 잡는다.
          ...(typeof parsed.turn.stepCount === "number" ? { stepCount: parsed.turn.stepCount } : {}),
          ...(parsed.turn.triggerKind ? { triggerKind: parsed.turn.triggerKind } : {}),
        }],
      };
      continue;
    }
    const built = buildGraphFromBlueprint(parsed.turn.blueprint, currentUiLocale(), { knownGraphs });
    if (!built.ok) {
      // 청사진 검증은 통과했는데 짓는 데서 걸렸다 — 이것도 형식 문제다. 같은 규율.
      attempt = {
        ...attempt,
        attempts: [...attempt.attempts, { round: attempt.round, problems: built.problems.map((p) => p.reason) }],
      };
      continue;
    }
    // The same kernel structure check feeds the existing bounded correction
    // loop before a blueprint can reach the save card.
    try {
      const {superviseGraph}=await import("./graph-supervision");
      built.graph=superviseGraph(built.graph).graph;
    } catch(error) {
      const {graphSupervisionProblem}=await import("./graph-supervision");
      attempt={...attempt,attempts:[...attempt.attempts,{round:attempt.round,problems:[graphSupervisionProblem(error)]}]};
      continue;
    }
    // ★슬롯 편성 — 단계가 선언한 역할을 **실물 에이전트**로 채운다.
    //   기본은 Hub(생태계가 돌아야 한다). 못 찾은 슬롯은 비워 둔다 — 아무거나
    //   꽂으면 사람은 꽂힌 대로 돌 거라 믿는다. 사람은 저장 확인 화면에서 이 결정을 본다.
    let staffedGraph = built.graph;
    let staffing: import("./graph-staffing").StaffedSlot[] = [];
    try {
      const { staffGraph, applyStaffing } = await import("./graph-staffing");
      const { listInstalledAgentsReadOnly } = await import("../mcp/registry");
      const { getSource } = require("../marketplace") as typeof import("../marketplace");
      const installedAgents = listInstalledAgentsReadOnly();
      // 특화도 Hub도 못 찾은 슬롯의 기본 러너 = 상주 오케스트레이터. 이게 없으면
      // AGENT 노드가 no-runner로 멈춰 "만들었는데 안 도는" 그래프가 된다(실측).
      const orchestrator = installedAgents.find((a) => a.id === "builtin-agentlas-orchestrator");
      const staffingController = new AbortController();
      const staffingBudgetMs = Math.max(1, Math.min(8_000, interviewDeadline - Date.now()));
      const staffingTimer = setTimeout(() => {
        staffingController.abort(new Error("Graph staffing timed out"));
      }, staffingBudgetMs);
      const staffingSignal = AbortSignal.any([staffingController.signal, requestOwner.signal]);
      try {
        staffing = await awaitConnectedModelRunnerWithAbortGrace(staffGraph(built.graph, {
        signal: staffingSignal,
        installed: installedAgents.map((a) => ({
          id: a.id, name: a.name, ...(a.tagline ? { tagline: a.tagline } : {}),
        })),
        searchHub: (q) => getSource().searchAgents(q),
        ...(orchestrator
          ? { defaultRunnerRef: orchestrator.id, defaultRunnerLabel: orchestrator.name }
          : {}),
        }), staffingSignal);
      } finally {
        clearTimeout(staffingTimer);
      }
      staffedGraph = applyStaffing(built.graph, staffing);
    } catch {
      // 편성 실패는 그래프 실패가 아니다 — 기본 에이전트로 도는 그래프가 나온다.
      staffing = [];
    }
    requestOwner.assertCurrent();
    return {
      ok: true as const,
      kind: "blueprint" as const,
      blueprint: parsed.turn.blueprint,
      graph: staffedGraph,
      staffing,
      scheduleHuman: built.scheduleHuman,
      triggerType: built.triggerType,
    };
  }
  // 상한에 닿았다. **무엇을 시도했는지와 함께** 멈춘다 — 조용히 포기하지 않는다.
  const tried = attempt.attempts.flatMap((a) => a.problems);
  return {
    ok: false,
    code: "INTERVIEW_SELF_CORRECTION_EXHAUSTED",
    reason: L(
      `${MAX_SELF_CORRECTIONS + 1}번 다시 만들어 봤지만 같은 자리에서 막혔습니다: ${[...new Set(tried)].slice(0, 3).join(" / ")}`,
      `Tried rebuilding ${MAX_SELF_CORRECTIONS + 1} times but kept getting stuck on the same thing: ${[...new Set(tried)].slice(0, 3).join(" / ")}`,
    ),
    nextAction: L("만들고 싶은 것을 다른 말로 적어 주시거나, 캔버스에서 직접 만들어 보세요.", "Describe what you want built in different words, or build it directly on the canvas."),
  };
  } catch (error) {
    return { ok: false as const, code: error instanceof GraphAuthoringError ? error.code : "INTERVIEW_MODEL_UNAVAILABLE",
      reason: L("초안 생성을 마치지 못했습니다. 입력은 유지했습니다.", "The draft could not finish. Your input is preserved."), nextAction: "" };
  } finally { authoring?.finish(); }
}

/** Tries the draft once before it is saved; what stopped it comes back with the ways to go on. Nothing is saved here. */
export async function checkAutomationBlueprint(sender: GraphAuthoringSender, payload: unknown) {
  const { beginGraphAuthoringRequest, GraphAuthoringError } = require("./graph-authoring-lifecycle") as typeof import("./graph-authoring-lifecycle");
  let authoring: ReturnType<typeof beginGraphAuthoringRequest> | undefined;
  try {
  const input = payload as { graph?: unknown; goal?: string; initialVars?: Record<string, unknown>; requestId?: string; runtimeSelection?: RuntimeSelection } | null;
  authoring = beginGraphAuthoringRequest(sender, input?.requestId);
  const requestOwner = authoring;
  if (!input?.graph) {
    return { ok: false as const, code: "CREATE_INPUT_INVALID", blocked: null, recovery: null };
  }
  const {superviseGraph,GraphSupervisionError}=await import("./graph-supervision");
  let checked:ReturnType<typeof superviseGraph>;
  try {checked=superviseGraph(input.graph);} catch(error) {return {ok:false as const,code:error instanceof GraphSupervisionError?error.code:"GRAPH_SHAPE_INVALID",blocked:null,recovery:null,
    ...(error instanceof GraphSupervisionError && error.detail ? { reason:error.detail.reason,nextAction:error.detail.nextAction } : {})};}
  const graph = checked.graph;
  const { verifyGraphBeforeSaveWithKernel } = await import("./verify-before-save");
  requestOwner.assertCurrent();
  const { awaitConnectedModelRunnerWithAbortGrace } = require("../system-agents/judgment") as typeof import("../system-agents/judgment");
  const verification = await awaitConnectedModelRunnerWithAbortGrace(verifyGraphBeforeSaveWithKernel(
    graph,
    input.initialVars && typeof input.initialVars === "object" ? input.initialVars : undefined,
    { runtimeSelection: input.runtimeSelection, signal: requestOwner.signal },
  ), requestOwner.signal);
  requestOwner.assertCurrent();
  const testedGraph=structuredClone(graph);
  for (const step of verification.steps) if (step.state==="repaired" && step.repairedCode) {
    const node=testedGraph.nodes.find(node=>node.id===step.nodeId); if (node) node.config={...node.config,code:step.repairedCode};
  }
  // The verifier omits ineligible execution nodes. Passing its read-only
  // subset never proves that a mixed graph executed successfully.
  const checkedNodeIds = new Set(verification.steps.filter(step => step.state === "ran" || step.state === "repaired").map(step => step.nodeId));
  const executionNodes = testedGraph.nodes.filter(node => node.type !== "trigger");
  const structuralReceipt = { ...superviseGraph(testedGraph).verification,
    runtime: (checkedNodeIds.size > 0 && executionNodes.length > 0 && executionNodes.every(node => checkedNodeIds.has(node.id))
      ? "checked" : checkedNodeIds.size > 0 ? "partially_checked" : "not_checked") as import("../../shared/types").GraphVerificationReceipt["runtime"] };
  // 1.2.54부터 검증기는 돌려 봐서 실패한 단계를 "pending"(결과 미검증, 저장 여부는 사람이 고름)으로
  // 낸다. "blocked" 만 찾으면 실패한 그래프가 칩 없이 그대로 저장된다 — 둘 다 이어갈 길이 필요하다.
  const blocked = verification.steps.find((step) => step.state === "blocked" || step.state === "pending") ?? null;
  const repaired = verification.steps
    .filter((step) => step.state === "repaired")
    .map((step) => ({ nodeId: step.nodeId, label: step.label, code: step.repairedCode ?? "" }));
  if (!blocked) {
    return { ok: true as const, blocked: null, recovery: null, repaired, verification:structuralReceipt };
  }
  const { planGraphBuildRecovery, blockedStepFactsFrom } = await import("./build-recovery");
  const facts = blockedStepFactsFrom({
    graph,
    nodeId: blocked.nodeId,
    label: blocked.label,
    cause: blocked.cause ?? "",
    availableVars: blocked.facts?.availableVars ?? [],
    upstreamSample: blocked.facts?.upstreamSample ?? null,
    varsSnapshot: blocked.facts?.varsSnapshot ?? {},
  });
  const ranBefore = verification.steps
    .filter((step) => step.state === "ran" || step.state === "repaired")
    .map((step) => step.label);
  const recovery = await awaitConnectedModelRunnerWithAbortGrace(planGraphBuildRecovery({
    graph,
    goal: String(input.goal ?? ""),
    blocked: facts,
    ranBefore,
    runtimeSelection: input.runtimeSelection,
    signal: requestOwner.signal,
  }), requestOwner.signal);
  requestOwner.assertCurrent();
  return {
    ok: false as const,
    blocked: {
      nodeId: blocked.nodeId,
      label: blocked.label,
      cause: blocked.cause ?? "",
      // ★화면이 이걸 그대로 돌려줘야 복구기가 고친 코드를 **증명**할 수 있다.
      availableVars: blocked.facts?.availableVars ?? [],
      upstreamSample: blocked.facts?.upstreamSample ?? null,
      varsSnapshot: blocked.facts?.varsSnapshot ?? {},
    },
    recovery,
    repaired,
    verification:structuralReceipt,
  };
  } catch (error) {
    const cause = authoring?.signal.aborted ? authoring.signal.reason : error;
    return { ok: false as const, code: cause instanceof GraphAuthoringError ? cause.code : "GRAPH_CHECK_UNAVAILABLE", blocked: null, recovery: null };
  } finally { authoring?.finish(); }
}

/** Runs one of those ways, only when the person chose it. */
export async function applyAutomationBuildRecovery(sender: GraphAuthoringSender, payload: unknown) {
  const { beginGraphAuthoringRequest, GraphAuthoringError } = require("./graph-authoring-lifecycle") as typeof import("./graph-authoring-lifecycle");
  let authoring: ReturnType<typeof beginGraphAuthoringRequest> | undefined;
  try {
  const input = payload as {
    graph?: unknown; goal?: string; actionId?: string; requestId?: string; runtimeSelection?: RuntimeSelection;
    blocked?: {
      nodeId: string; label: string; cause: string;
      availableVars?: string[]; upstreamSample?: string | null;
      varsSnapshot?: Record<string, unknown>;
    };
  } | null;
  if (!input?.graph || !input.actionId || !input.blocked?.nodeId) {
    return { ok: false as const, message: L("이 조치를 실행할 수 없습니다.", "This action cannot be run.") };
  }
  authoring = beginGraphAuthoringRequest(sender, input.requestId);
  const requestOwner = authoring;
  const graph = structuredClone(input.graph) as import("../../shared/types").WorkflowGraph;
  const { applyGraphBuildRecovery, blockedStepFactsFrom } = await import("./build-recovery");
  const { awaitConnectedModelRunnerWithAbortGrace } = require("../system-agents/judgment") as typeof import("../system-agents/judgment");
  requestOwner.assertCurrent();
  const result = await awaitConnectedModelRunnerWithAbortGrace(applyGraphBuildRecovery({
    graph,
    goal: String(input.goal ?? ""),
    blocked: blockedStepFactsFrom({
      graph,
      nodeId: input.blocked.nodeId,
      label: input.blocked.label,
      cause: input.blocked.cause,
      availableVars: input.blocked.availableVars ?? [],
      upstreamSample: input.blocked.upstreamSample ?? null,
      varsSnapshot: input.blocked.varsSnapshot ?? {},
    }),
    actionId: input.actionId,
    runtimeSelection: input.runtimeSelection,
    signal: requestOwner.signal,
  }), requestOwner.signal);
  requestOwner.assertCurrent();
  return result;
  } catch (error) {
    const cause = authoring?.signal.aborted ? authoring.signal.reason : error;
    return { ok: false as const, code: cause instanceof GraphAuthoringError ? cause.code : "GRAPH_RECOVERY_UNAVAILABLE",
      message: L("복구 요청을 마치지 못했습니다. 초안은 유지했습니다.", "The recovery request did not finish. The draft is preserved.") };
  } finally { authoring?.finish(); }
}

/** Saves the draft, switched off. */
export function createAutomationFromBlueprint(payload: unknown) {
  const input = payload as {
    name?: string; graph?: unknown; scheduleHuman?: string; targetId?: string; goal?: string;
  } | null;
  if (!input?.name?.trim() || !input.graph) {
    return { ok: false, code: "CREATE_INPUT_INVALID", reason: L("만들 내용을 읽지 못했습니다.", "Could not read what to build."), nextAction: L("다시 시도해 주세요.", "Please try again.") };
  }
  const { superviseGraph,GraphSupervisionError }=require("./graph-supervision") as typeof import("./graph-supervision");
  let verified:ReturnType<typeof superviseGraph>;
  try {verified=superviseGraph(input.graph,{ promptTemplate: input.name.trim() });} catch(error) {return {ok:false as const,code:error instanceof GraphSupervisionError?error.code:"GRAPH_SHAPE_INVALID",
    reason:error instanceof GraphSupervisionError && error.detail ? error.detail.reason : L("그래프 구조를 검증하지 못해 저장하지 않았습니다.","The graph was not saved because structural verification did not pass."),
    nextAction:error instanceof GraphSupervisionError && error.detail ? error.detail.nextAction : ""};}
  input.graph=verified.graph;
  const {desktopStoreTransaction}=require("../store/change-bus") as typeof import("../store/change-bus");
  const {getDb}=require("../store/db") as typeof import("../store/db");
  return desktopStoreTransaction(getDb(),()=>{
  const existing = listAutomations().find((a) => a.name === input.name!.trim());
  // ★같은 이름 + 같은 그래프면 새로 만들지 않고 있는 것을 돌려준다.
  //   실측: 저장 버튼이 전환 피드백 없이 조용해서 사람이 여러 번 눌렀고,
  //   같은 그래프가 "(2)" 사본 8개로 쌓였다. 중복 제거가 아니라 멱등이 정답이다.
  if (existing) {
    const prior = getAutomation(existing.id);
    if (prior?.graph && JSON.stringify(prior.graph) === JSON.stringify(input.graph)) {
      return { ok: true as const, id: existing.id, name: existing.name, renamed: false, reused: true, verification:{...verified.verification,saved:true}, ...(verified.warnings.length ? { warnings: verified.warnings } : {}) };
    }
  }
  const name = existing ? `${input.name!.trim()} (2)` : input.name!.trim();
  const created = createAutomation({
    name,
    scheduleHuman: input.scheduleHuman?.trim() || "manual",
    targetType: "agent",
    targetId: input.targetId?.trim() || "builtin-agentlas-orchestrator",
    promptTemplate: name,
    // ★권한은 그래프가 선언한 것에서 따라 나온다 — 여기서 "read" 로 못박아 두면
    //   자기 청사진이 선언한 mutation 단계를 스스로 못 하는 자동화가 태어난다.
    executionPermission: requiredExecutionPermission(input.graph as never),
    graphJson: input.graph as never,
    // ★확인 카드가 "꺼진 상태로 저장됩니다"라고 약속한다 — 그 상태로 **태어나야** 한다.
    //   만들고 나서 끄는 두 걸음 사이에서 예외가 나면 켜진 채 남는다(실측).
    enabled: false,
    // ★목적 문장을 함께 저장한다 — 사라지면 AI가 이 그래프를 다시 이해할 수 없다.
    ...(input.goal?.trim() ? { goal: input.goal.trim() } : {}),
  });
  if (JSON.stringify(created.graph)!==JSON.stringify(verified.graph)) throw new GraphSupervisionError("GRAPH_READBACK_MISMATCH");
  return { ok: true as const, id: created.id, name, renamed: !!existing, verification:{...verified.verification,saved:true}, ...(verified.warnings.length ? { warnings: verified.warnings } : {}) };
  }).immediate();
}
