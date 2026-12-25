// 새 자동화 / 기존 자동화 편집(설계 §2.5 스케줄 빌더, §3.5 트리거, P1 한계 #7·#8).
// - 4-프리셋 <Select>를 전체 문법 스케줄 빌더로 교체.
// - 트리거 종류 선택(시간/파일 변경/체인) — 이벤트 트리거는 스케줄 대신 트리거 상세를 노출.
// - "빈 캔버스에서 만들기" 진입점(빈 자동화 생성 후 flow 편집기로 이동).
// - ?id= 가 있으면 기존 자동화를 로드해 in-place 수정(삭제-재생성 회피).
"use client";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { effortsForModel } from "@/lib/effort-label";
import { useRouter, useSearchParams } from "next/navigation";
import { ipc } from "@/lib/ipc";
import { visibleAgents, withCurrentTarget } from "@/lib/agent-visibility";
import { pickLocalized, useT } from "@/lib/i18n";
import { navigate } from "@/lib/navigation";
import type {
  Automation,
  AutomationHubMode,
  AutomationToolMode,
  AutomationWorkspaceMode,
  InstalledAgent,
  InstalledFirm,
  MarketplaceListing,
  OneSuggestionReviewSeed,
  Project,
  RuntimeSelection,
  RuntimeStatus,
  ScheduleSpec,
  Trigger,
  TriggerKind,
} from "@/lib/types";
import { ScheduleBuilder, scheduleProblemText, type ScheduleBuilderValue } from "@/components/automation/ScheduleBuilder";
import type { ScheduleProblem } from "@shared/schedule-form";
import {
  clearNewAutomationDraft,
  fsPathProblem,
  readNewAutomationDraft,
  saveBlocker,
  writeNewAutomationDraft,
  type NewAutomationDraft,
  type SaveBlocker,
} from "@/lib/automation-form-guard";
import { automationEditPatch } from "@/lib/automation-edit-patch";
import { IconBuilding, IconSparkles } from "@/components/Icon";
import {
  RuntimeBrandIdentity,
  RuntimeModelPicker,
  runtimeBackendForSelection,
  runtimeEffectiveModelId,
  runtimeModelFallbackLabel,
  type RuntimeModelPickerOption,
} from "@/components/dashboard/RuntimeModelPicker";
import { runtimeUsesEngineModelSetting } from "@shared/models";
import { runtimeIdentityKey, runtimeMatchesSelection, selectionForRuntime } from "@shared/runtime-selection";
import { OneSuggestionReviewHandoffBanner, type OneReviewSeedApplyResult } from "@/components/one/OneSuggestionReviewHandoff";
import { Select } from "@/components/Select";

type TargetType = "agent" | "firm" | "hub";

// ★키에 ACP 좌석(acpAgentId)이 없으면 ACP 엔진 둘이 같은 칸이 되고, 저장되는 핀에서 좌석이
//   빠져 매 실행 pinned_runtime_contract_invalid 로 죽었다. 공용 신원 키를 쓴다.
function automationRuntimeKey(runtime: Pick<RuntimeStatus, "kind" | "backend" | "source" | "acpAgentId">): string {
  return runtimeIdentityKey(runtime);
}

function automationRuntimeKeyForSelection(selection: RuntimeSelection): string {
  return runtimeIdentityKey({ ...selection, backend: runtimeBackendForSelection(selection) });
}

function automationRuntimeForSelection(runtimes: RuntimeStatus[], selection: RuntimeSelection): RuntimeStatus | undefined {
  return runtimes.find((runtime) => runtimeMatchesSelection(runtime, {
    ...selection,
    backend: runtimeBackendForSelection(selection),
  }));
}

function automationModelOptionKey(runtime: RuntimeStatus, model: string | undefined): string {
  return `${automationRuntimeKey(runtime)}\u0000${model ?? ""}`;
}

function automationSelectionKey(selection: RuntimeSelection): string {
  return [
    selection.kind,
    selection.backend ?? "",
    selection.source ?? "",
    selection.acpAgentId ?? "",
    selection.model ?? "",
  ].join("\u0000");
}

function automationEffortsFor(
  runtime: RuntimeStatus | null | undefined,
  modelId: string | undefined,
): Array<{ id: string; label: string }> {
  return effortsForModel(runtime, modelId);
}

export default function NewAutomationWrapper() {
  // "지우고 새로 시작": 쓰던 내용을 비우고 폼을 처음 상태로 다시 세운다(key 가 바뀌면 상태가 새로 시작된다).
  const [fresh, setFresh] = useState(0);
  return (
    <Suspense fallback={null}>
      <NewAutomationPage
        key={fresh}
        onStartOver={() => {
          clearNewAutomationDraft();
          setFresh((n) => n + 1);
        }}
      />
    </Suspense>
  );
}

function blockerMessage(t: ReturnType<typeof useT>["t"], blocker: SaveBlocker): string {
  if (blocker.startsWith("schedule:")) return scheduleProblemText(t, blocker.slice("schedule:".length) as ScheduleProblem);
  return t(`auto.new.blocker.${blocker as Exclude<SaveBlocker, `schedule:${string}`>}`);
}

function NewAutomationPage({ onStartOver }: { onStartOver: () => void }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get("id") ?? "";
  const { t, locale } = useT();

  const [name, setName] = useState("");
  const [sched, setSched] = useState<ScheduleBuilderValue | null>(null);
  const [initialSpec, setInitialSpec] = useState<ScheduleSpec | null>(null);
  const [prompt, setPrompt] = useState("");
  const [targetType, setTargetType] = useState<TargetType>("firm");
  const [targetId, setTargetId] = useState<string>("");
  const [projectContextChoice, setProjectContextChoice] = useState<string>("");
  const [projectContextTouched, setProjectContextTouched] = useState(false);
  const [canFollowGoalWorkspace, setCanFollowGoalWorkspace] = useState(false);
  const [workspaceGoalCandidate, setWorkspaceGoalCandidate] = useState<{ goalId: string; label: string } | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [agents, setAgents] = useState<InstalledAgent[]>([]);
  const [firms, setFirms] = useState<InstalledFirm[]>([]);
  const [hubAgents, setHubAgents] = useState<MarketplaceListing[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [triggerType, setTriggerType] = useState<TriggerKind>("schedule");
  const [toolMode, setToolMode] = useState<AutomationToolMode>("auto");
  // 빈 문자열 = "활성 런타임 따라가기"(runtimeSelection null). 그 외에는 kind:backend:source 키.
  const [runtimeKey, setRuntimeKey] = useState("");
  const [runtimeSelectionDraft, setRuntimeSelectionDraft] = useState<RuntimeSelection | null>(null);
  const [runtimeTouched, setRuntimeTouched] = useState(false);
  const [runtimeOptions, setRuntimeOptions] = useState<RuntimeStatus[]>([]);
  const [runtimeModels, setRuntimeModels] = useState<Record<string, Array<{ id: string; label: string; tag?: string }>>>({});
  const [toolModeTouched, setToolModeTouched] = useState(false);
  const [hubMode, setHubMode] = useState<AutomationHubMode>("hub-allowed");
  const [fsPath, setFsPath] = useState("");
  const [fsOn, setFsOn] = useState<"create" | "modify" | "delete">("create");
  const [chainAfter, setChainAfter] = useState("");
  const [allAutomations, setAllAutomations] = useState<Automation[]>([]);
  const [loaded, setLoaded] = useState(!editId);
  // The row as stored when the form opened. An edit sends only what differs from it (lib/automation-edit-patch).
  const [storedRow, setStoredRow] = useState<Automation | null>(null);
  /* ★읽기 실패를 "고를 것이 없음" 으로 그리지 않기 위한 표식 (실측). */
  const [loadFailed, setLoadFailed] = useState(false);
  const reviewUntouchedRef = useRef(true);
  const executionAiRef = useRef<HTMLDivElement>(null);
  // 쓰던 폼 보관(새로 만들 때만): 나갔다 돌아오면 이름·지시문·고른 것이 남아 있다. 만들었거나 취소했으면 더는 쓰지 않는다.
  const [draftReady, setDraftReady] = useState(Boolean(editId));
  const [draftRestored, setDraftRestored] = useState(false);
  const draftDoneRef = useRef(false);
  const pendingDraftRef = useRef<NewAutomationDraft | null>(null);

  const applyOneReviewSeed = useCallback((seed: OneSuggestionReviewSeed): OneReviewSeedApplyResult => {
    if (seed.kind !== "automation" || seed.targetSurface !== "automation") return "blocked";
    if (!loaded || !draftReady) return "defer";
    if (
      editId
      || !reviewUntouchedRef.current
      || name !== ""
      || prompt !== ""
      || initialSpec !== null
      || fsPath !== ""
      || chainAfter !== ""
      || toolModeTouched
    ) return "blocked";
    // Intentionally materialize only the safe label. triggerPreview and
    // permission remain read-only in the verified banner; schedule, prompt,
    // target, enablement, and execution are never inferred here.
    setName(seed.name);
    return "applied";
  }, [chainAfter, draftReady, editId, fsPath, initialSpec, loaded, name, prompt, toolModeTouched]);

  // 쓰던 폼 되살리기. One 제안 검토로 열린 폼(oneReview)은 그쪽이 채우므로 묵은 초안이 대신하지 않는다.
  useEffect(() => {
    if (editId) {
      setDraftReady(true);
      return;
    }
    const handoff = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("oneReview") !== null;
    const draft = handoff ? null : readNewAutomationDraft();
    if (draft) {
      setName(draft.name);
      setPrompt(draft.prompt);
      setTriggerType(draft.triggerType);
      setFsPath(draft.fsPath);
      setFsOn(draft.fsOn);
      setChainAfter(draft.chainAfter);
      setToolMode(draft.toolMode);
      setHubMode(draft.hubMode);
      if (draft.schedule) {
        // 빌더는 처음 받은 일정을 부모에 다시 알리지 않는다 — 부모가 같은 값을 들고 있어야 저장 때 빠지지 않는다.
        setInitialSpec(draft.schedule.spec);
        setSched({ spec: draft.schedule.spec, legacyToken: draft.schedule.legacyToken, problem: null });
      }
      // 대상·프로젝트는 지금도 있는지 목록을 읽은 뒤에 되돌린다.
      pendingDraftRef.current = draft;
      setDraftRestored(true);
    }
    setDraftReady(true);
  }, [editId]);

  useEffect(() => {
    if (editId || !draftReady || draftDoneRef.current) return;
    writeNewAutomationDraft({
      version: 1,
      name,
      prompt,
      triggerType,
      fsPath,
      fsOn,
      chainAfter,
      targetType,
      targetId,
      projectContextChoice,
      toolMode,
      hubMode,
      schedule: sched && !sched.problem ? { spec: sched.spec, legacyToken: sched.legacyToken } : null,
    });
  }, [editId, draftReady, name, prompt, triggerType, fsPath, fsOn, chainAfter, targetType, targetId, projectContextChoice, toolMode, hubMode, sched]);

  useEffect(() => {
    const api = ipc();
    if (!api?.runtime?.detect) return;
    void api.runtime.detect(false).then((list) => setRuntimeOptions(list ?? [])).catch(() => setRuntimeOptions([]));
  }, []);

  useEffect(() => {
    const api = ipc();
    // 브릿지가 없으면 로드할 것도 없다 — loaded를 열어 두지 않으면 편집 진입 시
    // 스케줄 필드가 영영 렌더되지 않는다.
    if (!api) {
      setLoaded(true);
      return;
    }
    void (async () => {
      /*
       * ★못 읽으면 대상·회사·프로젝트 고르는 목록이 전부 비고 화면은 "선택하세요" 만
       *   남았다 (읽기 실패 실측). 고를 것이 없는 것과 못 읽은 것은 다르다 —
       *   앞의 경우 사용자는 만들 수 없다고 결론 내리고 떠난다.
       */
      let rows;
      try {
        rows = await Promise.all([
          api.team.list(),
          api.firms.list(),
          api.automations.list(),
          api.marketplace.search("").catch(() => []),
          api.projects.list(),
        ]);
      } catch {
        setLoadFailed(true);
        setLoaded(true);
        return;
      }
      setLoadFailed(false);
      const [ag, fm, autos, hub, projectRows] = rows;
      const visible = visibleAgents(ag);
      // ★이 자동화가 이미 쓰고 있는 대상은 자기 편집기에서 빼지 않는다 — 빼면
      //   "유효한 대상이 없다"로 자기 자신을 저장 불가로 만든다(agent-visibility 주석 참조).
      const editingRow = editId ? autos.find((a) => a.id === editId) : null;
      setAgents(withCurrentTarget(visible, ag, editingRow?.targetType, editingRow?.targetId));
      setFirms(fm);
      setAllAutomations(autos);
      setHubAgents(hub);
      setProjects(projectRows);

      if (editId) {
        const existing = autos.find((a) => a.id === editId);
        if (existing) {
          setStoredRow(existing);
          setName(existing.name);
          setPrompt(existing.promptTemplate);
          setTargetType(existing.targetType);
          setTargetId(existing.targetId);
          setProjectContextChoice(existing.workspaceNeedsReview ? "" : existing.workspaceMode === "follow_goal" ? "__goal__" : existing.projectId ?? "__none__");
          setCanFollowGoalWorkspace(existing.workspaceCanFollowGoal === true);
          setWorkspaceGoalCandidate(existing.workspaceGoalCandidate ?? null);
          setProjectContextTouched(false);
          setTriggerType(existing.triggerType ?? "schedule");
          setToolMode(existing.toolMode ?? "auto");
          const sel = existing.runtimeSelection;
          setRuntimeKey(sel ? automationRuntimeKeyForSelection(sel) : "");
          setRuntimeSelectionDraft(sel ?? null);
          setToolModeTouched(true);
          setHubMode(existing.hubMode ?? "hub-allowed");
          setInitialSpec(existing.scheduleSpec ?? null);
          if (existing.trigger?.kind === "fs") {
            setFsPath(existing.trigger.path);
            setFsOn(existing.trigger.on);
          } else if (existing.trigger?.kind === "chain") {
            setChainAfter(existing.trigger.afterAutomationId);
          }
        }
        setLoaded(true);
        return;
      }
      // 새로 만들기: 보관해 둔 대상·프로젝트가 지금도 있고 그 사이 아무것도 건드리지 않았을 때만 되돌린다.
      const pending = pendingDraftRef.current;
      pendingDraftRef.current = null;
      // "Who should do it?" opens on a tab that has something to pick, not on an empty one.
      if (fm.length === 0) setTargetType((current) => (current !== "firm" ? current : visible.length > 0 ? "agent" : hub.length > 0 ? "hub" : current));
      if (pending && reviewUntouchedRef.current) {
        const targetStillThere = pending.targetId !== "" && (
          pending.targetType === "firm"
            ? fm.some((f) => f.id === pending.targetId)
            : pending.targetType === "hub"
              ? hub.some((a) => a.slug === pending.targetId)
              : visible.some((a) => a.id === pending.targetId)
        );
        if (targetStillThere) {
          setTargetType(pending.targetType);
          setTargetId(pending.targetId);
        }
        if (pending.projectContextChoice === "__none__" || projectRows.some((project) => project.id === pending.projectContextChoice)) {
          setProjectContextChoice(pending.projectContextChoice);
          setProjectContextTouched(true);
        }
      }
    })();
  }, [editId]);

  useEffect(() => {
    if (!loaded || typeof window === "undefined" || window.location.hash !== "#execution-ai") return;
    const frame = window.requestAnimationFrame(() => {
      executionAiRef.current?.scrollIntoView({ behavior: "auto", block: "center" });
      executionAiRef.current
        ?.querySelector<HTMLElement>("[data-testid='runtime-model-picker'], [data-automation-role-default]")
        ?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [loaded]);

  useEffect(() => {
    const api = ipc();
    if (!api?.runtime || runtimeOptions.length === 0) return;
    let alive = true;
    void Promise.all(runtimeOptions.map(async (runtime) => {
      const fallback = (runtime.availableModels ?? []).map((id) => ({ id, label: id }));
      const rows = await api.runtime.listModels({
        kind: runtime.kind,
        backend: runtime.backend,
        availableModels: runtime.availableModels,
      }).catch(() => []);
      return [automationRuntimeKey(runtime), rows.length > 0 ? rows : fallback] as const;
    })).then((entries) => {
      if (alive) setRuntimeModels(Object.fromEntries(entries));
    });
    return () => { alive = false; };
  }, [runtimeOptions]);

  // NOTE: this form no longer flips the tool mode while the user types. It used to run a
  // keyword test over the name/prompt and silently switch to Computer Use — which fired on
  // unrelated jobs in English/Korean and never fired at all in any other language. The mode
  // the user picks stays put; "auto" is resolved at run time by the resident judge.

  function chooseTargetType(type: TargetType) {
    setTargetType(type);
    setTargetId("");
    setError("");
  }

  function buildTrigger(): Trigger | null {
    if (triggerType === "fs") {
      return { kind: "fs", path: fsPath.trim(), on: fsOn };
    }
    if (triggerType === "chain") {
      return { kind: "chain", afterAutomationId: chainAfter };
    }
    return { kind: "schedule" };
  }

  const scheduleJson = useMemo(() => (sched ? JSON.stringify(sched.spec) : null), [sched]);
  // Create defaults only. An edit never reads these: it sends a schedule only when the builder reported one (sched !== null).
  const scheduleHuman = sched?.legacyToken ?? "daily-09:00";

  async function submit(blankCanvas = false) {
    const api = ipc();
    if (!api || !name.trim() || busy) return;
    // An edit that leaves the target alone does not re-check it against today's catalog or re-pin it.
    const targetDirty = !editId || !storedRow || storedRow.targetType !== targetType || storedRow.targetId !== targetId;
    if (editId && !storedRow) {
      setError(locale === "ko" ? "저장된 자동화를 읽지 못해 저장하지 않았습니다. 다시 열어 주세요." : "The stored automation could not be read, so nothing was saved. Reopen it.");
      return;
    }
    const validTarget = !targetDirty || (
      targetType === "firm"
        ? firms.some((f) => f.id === targetId)
        : targetType === "hub"
          ? hubAgents.some((a) => a.slug === targetId && a.callable === true && Boolean(a.packageHash))
          : agents.some((a) => a.id === targetId));
    if (!validTarget) {
      setError(locale === "ko" ? "선택한 대상이 없습니다. 다른 대상 탭을 선택하세요." : "No valid target is selected. Choose another target tab.");
      return;
    }
    const selectedHubVersion = targetType === "hub"
      ? hubAgents.find((agent) => agent.slug === targetId && agent.callable === true)?.packageHash
      : undefined;
    if (targetDirty && targetType === "hub" && !selectedHubVersion) {
      setError(locale === "ko"
        ? "정확한 허브 패키지 버전을 확인할 수 없어 자동화를 저장하지 않았습니다. 허브 목록을 새로고침한 뒤 다시 선택하세요."
        : "The exact Hub package version is unavailable. Refresh Hub and select the agent again.");
      return;
    }
    if (triggerType === "fs" && !fsPath.trim()) {
      setError(locale === "ko" ? "감시할 경로를 입력하세요." : "Enter a path to watch.");
      return;
    }
    if (triggerType === "chain" && !chainAfter) {
      setError(locale === "ko" ? "선행 자동화를 선택하세요." : "Choose an automation to run after.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const promptFallback = locale === "ko" ? "오늘 할 일 요약해줘" : "Summarize today's tasks";
      // Workspace choice travels only when the owner opened it (create always carries one).
      const workspacePatch = !editId || projectContextTouched ? {
        projectId: projectContextChoice === "__none__" || projectContextChoice === "__goal__" ? null : projectContextChoice,
        ...(projectContextChoice === "__goal__" && workspaceGoalCandidate ? { workspaceGoalId: workspaceGoalCandidate.goalId } : {}),
        workspaceMode: (projectContextChoice === "__goal__" ? "follow_goal"
          : projectContextChoice === "__none__" ? "standalone" : "project") as AutomationWorkspaceMode,
      } : {};
      // Create: the full spec.
      const createSpec = {
        name: name.trim(),
        scheduleHuman,
        targetType,
        targetId,
        targetVersion: targetType === "hub" ? selectedHubVersion : "",
        ...workspacePatch,
        promptTemplate: prompt.trim() || promptFallback,
        toolMode,
        hubMode,
        scheduleJson: triggerType === "schedule" ? scheduleJson : null,
        triggerType,
        trigger: buildTrigger(),
      };
      // 사용자가 실행 AI를 건드렸을 때만 보낸다. 만들기는 null 을 받지 않으므로(활성 런타임을
      // 따라가는 것이 기본) 값이 있을 때만 싣고, 편집은 null 로 "따라가기"로 되돌릴 수 있다.
      const pickedRuntime = runtimeKey
        ? runtimeOptions.find((r) => automationRuntimeKey(r) === runtimeKey)
          ?? (runtimeSelectionDraft ? automationRuntimeForSelection(runtimeOptions, runtimeSelectionDraft) : undefined)
        : undefined;
      const pickedSelection = runtimeSelectionDraft;
      // 저장 전 검사는 Main(store/automations encodeAutomationRuntimeSelection)이 한다 — 여기선
      // 공용 조립기로 좌석 신원까지 실어 보낸다. 모델/작업량 미선택은 "엔진 기본값"(키 없음).
      const runtimeSelection = runtimeKey
        ? pickedRuntime
          ? selectionForRuntime(pickedRuntime, {
              model: pickedSelection?.model ?? null,
              effort: pickedSelection?.effort ?? null,
            })
          : pickedSelection
        : null;
      if (editId && storedRow) {
        // Edit: only the fields that differ from the stored row (lib/automation-edit-patch).
        await api.automations.update(editId, {
          ...automationEditPatch(storedRow, {
            name,
            promptTemplate: prompt.trim(),
            promptFallback,
            targetType,
            targetId,
            ...(selectedHubVersion ? { hubVersion: selectedHubVersion } : {}),
            toolMode,
            hubMode,
            triggerType,
            fsPath,
            fsOn,
            chainAfter,
            schedule: sched ? { human: sched.legacyToken, json: JSON.stringify(sched.spec) } : null,
          }),
          ...workspacePatch,
          ...(runtimeTouched
            ? {
                runtimeSelection,
              }
            : {}),
        });
        navigate(`/automation/flow?id=${encodeURIComponent(editId)}`, "replace");
        return;
      }
      const created = await api.automations.create({
        ...createSpec,
        ...(runtimeTouched && runtimeSelection
          ? {
              runtimeSelection,
            }
          : {}),
      });
      draftDoneRef.current = true;
      clearNewAutomationDraft();
      if (blankCanvas) {
        navigate(`/automation/flow?id=${encodeURIComponent(created.id)}`, "replace");
      } else {
        navigate("/automation", "replace");
      }
    } catch {
      setError(locale === "en" ? "Automation was not created." : "자동화를 만들지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  const selectedSelection = runtimeSelectionDraft;
  const selectedRuntime = runtimeKey
    ? runtimeOptions.find((runtime) => automationRuntimeKey(runtime) === runtimeKey)
      ?? (selectedSelection ? automationRuntimeForSelection(runtimeOptions, selectedSelection) : undefined)
    : undefined;
  const modelOptions = useMemo<RuntimeModelPickerOption[]>(() => {
    const options: RuntimeModelPickerOption[] = [];
    for (const runtime of runtimeOptions) {
      if (runtime.kind === "ollama") continue;
      const key = automationRuntimeKey(runtime);
      const models = runtimeModels[key] ?? (runtime.availableModels ?? []).map((id) => ({ id, label: id }));
      if (runtimeUsesEngineModelSetting(runtime.kind)) {
        options.push({
          key: automationModelOptionKey(runtime, undefined),
          label: "",
          runtime,
          isDefault: true,
          ...((): { resolvesTo?: string } => {
            const id = runtimeEffectiveModelId({ ...runtime, model: undefined }, models);
            return id ? { resolvesTo: id } : {};
          })(),
        });
      }
      for (const model of models) {
        options.push({
          key: automationModelOptionKey(runtime, model.id),
          model: model.id,
          label: model.label,
          tag: model.tag,
          runtime,
        });
      }
      if (models.length === 0 && runtime.model) {
        options.push({
          key: automationModelOptionKey(runtime, runtime.model),
          model: runtime.model,
          label: runtime.model,
          runtime,
        });
      }
    }

    if (selectedSelection) {
      const currentRuntime = automationRuntimeForSelection(runtimeOptions, selectedSelection);
      const currentKey = currentRuntime
        ? automationModelOptionKey(currentRuntime, selectedSelection.model)
        : `unavailable\u0000${automationSelectionKey(selectedSelection)}`;
      if (!options.some((option) => option.key === currentKey)) {
        options.unshift({
          key: currentKey,
          model: selectedSelection.model,
          label: selectedSelection.model ?? runtimeModelFallbackLabel(selectedSelection.kind, locale),
          runtime: currentRuntime ?? {
            kind: selectedSelection.kind,
            backend: runtimeBackendForSelection(selectedSelection),
            source: selectedSelection.source ?? "unavailable",
            ...(selectedSelection.acpAgentId ? { acpAgentId: selectedSelection.acpAgentId } : {}),
            ...(selectedSelection.label ? { label: selectedSelection.label } : {}),
            version: null,
            active: false,
          },
          unavailable: true,
        });
      }
    }
    return options;
  }, [locale, runtimeModels, runtimeOptions, selectedSelection]);
  const selectedModelValue = selectedSelection && selectedRuntime
    ? automationModelOptionKey(selectedRuntime, selectedSelection.model)
    : selectedSelection
      ? `unavailable\u0000${automationSelectionKey(selectedSelection)}`
      : "";
  const selectedEfforts = automationEffortsFor(selectedRuntime, selectedSelection?.model);
  const selectedEffort = selectedSelection?.effort && (
    selectedEfforts.length === 0 || selectedEfforts.some((effort) => effort.id === selectedSelection.effort)
  )
    ? selectedSelection.effort
    : "";

  function selectAutomationModel(option: RuntimeModelPickerOption) {
    setRuntimeTouched(true);
    const currentEffort = runtimeSelectionDraft?.effort;
    const nextEfforts = automationEffortsFor(option.runtime, option.model);
    const nextEffort = option.model && currentEffort && nextEfforts.some((effort) => effort.id === currentEffort)
      ? currentEffort
      : undefined;
    setRuntimeKey(automationRuntimeKey(option.runtime));
    setRuntimeSelectionDraft(selectionForRuntime(option.runtime, {
      model: option.model ?? null,
      effort: nextEffort ?? null,
    }));
  }

  function useAutomationRoleDefault() {
    setRuntimeTouched(true);
    setRuntimeKey("");
    setRuntimeSelectionDraft(null);
  }

  function changeAutomationEffort(effort: string) {
    setRuntimeTouched(true);
    setRuntimeSelectionDraft((current) => current
      ? { ...current, ...(effort ? { effort } : { effort: undefined }) }
      : current);
  }

  // 저장 단추가 꺼진 이유는 단추 곁에 말한다 — 이유 없이 꺼진 단추는 막다른 길이다.
  const blocker = saveBlocker({
    name,
    triggerType,
    fsPath,
    chainAfter,
    scheduleProblem: sched?.problem,
    projectContextChoice,
    targetId,
    hasAnyTarget: firms.length + agents.length + hubAgents.length > 0,
    loadFailed,
  });
  const canSubmit = blocker === null && !busy;
  const watchPathProblem = triggerType === "fs" ? fsPathProblem(fsPath) : null;

  return (
    <div style={{ flex: 1, overflowY: "auto", background: "var(--paper-2)" }}>
      <header
        className="titlebar-drag"
        style={{ padding: "16px 32px", minHeight: 56, borderBottom: "var(--hairline)", background: "var(--paper)" }}
      >
        <h1 style={{ margin: 0, fontFamily: "var(--font-head)", fontSize: 17, fontWeight: 700 }}>
          {editId ? t("auto.edit.title") : t("auto.new")}
        </h1>
      </header>

      <section
        className="titlebar-nodrag"
        data-tour-id="automation.form"
        style={{ maxWidth: 640, margin: "32px auto", padding: "0 24px" }}
        onChangeCapture={() => { reviewUntouchedRef.current = false; }}
        onClickCapture={() => { reviewUntouchedRef.current = false; }}
      >
        {loadFailed && (
          <p role="alert" style={{ margin: "0 0 12px", padding: "9px 11px", borderRadius: 9, background: "var(--fill-1)", color: "var(--ink)", fontSize: 12, lineHeight: 1.6 }}>
            {locale === "ko"
              ? "에이전트·회사·프로젝트 목록을 불러오지 못했습니다. 없는 것이 아니라 읽지 못한 것입니다 — 잠시 뒤 다시 열어 보세요."
              : "The agent, company, and project lists could not be loaded. They are not missing. The read failed. Try again in a moment."}
          </p>
        )}

        <OneSuggestionReviewHandoffBanner surface="automation" locale={locale} onReviewSeed={applyOneReviewSeed} />

        {draftRestored && (
          <p role="status" style={{ margin: "0 0 12px", padding: "9px 11px", borderRadius: 9, background: "var(--fill-1)", color: "var(--ink)", fontSize: 12, lineHeight: 1.6 }}>
            {t("auto.new.draft.restored")}{" "}
            <button type="button" onClick={onStartOver} style={{ color: "var(--accent)", fontSize: 12, fontWeight: 600, textDecoration: "underline", cursor: "pointer" }}>
              {t("auto.new.draft.clear")}
            </button>
          </p>
        )}

        <Field label={t("auto.field.name")}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("auto.field.name.placeholder")} autoFocus style={inputStyle} />
        </Field>

        {/* 트리거 종류 */}
        <Field label={t("auto.trigger.type")}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {(["schedule", "fs", "chain"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setTriggerType(k)}
                style={{
                  padding: "7px 12px",
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 600,
                  background: triggerType === k ? "var(--fill-1)" : "var(--paper-2)",
                  color: triggerType === k ? "var(--accent)" : "var(--ink-soft)",
                  border: triggerType === k ? "1px solid var(--accent-soft)" : "1px solid var(--paper-edge)",
                  cursor: "pointer",
                }}
              >
                {t(`auto.trigger.${k}`)}
              </button>
            ))}
          </div>
        </Field>

        {triggerType === "schedule" && (
          <Field label={t("auto.field.schedule")}>
            {/* 로드가 끝나기 전에는 마운트하지 않는다. ScheduleBuilder의 하이드레이트는
                마운트 시 1회뿐이라(ScheduleBuilder.tsx의 최초 1회 useEffect), initialSpec이
                아직 null인 첫 렌더에 마운트되면 저장된 스케줄을 영영 못 읽고 기본값
                (daily 09:00)을 그대로 emit → 이름만 고쳐 저장해도 실행 시각이 조용히 바뀐다. */}
            {loaded && draftReady && <ScheduleBuilder value={initialSpec} onChange={setSched} />}
          </Field>
        )}

        {triggerType === "fs" && (
          <>
            <Field label={t("auto.trigger.fs.path")}>
              <input
                value={fsPath}
                onChange={(e) => setFsPath(e.target.value)}
                placeholder="/Users/you/Downloads"
                aria-invalid={watchPathProblem === "relative" ? true : undefined}
                style={{ ...inputStyle, fontFamily: "var(--font-mono)" }}
              />
              <p role="status" style={{ margin: "6px 2px 0", fontSize: 11, lineHeight: 1.5, color: watchPathProblem === "relative" ? "var(--red-deep, var(--danger))" : "var(--muted-deep)" }}>
                {watchPathProblem === "relative" ? t("auto.new.blocker.fs_relative") : t("auto.trigger.fs.hint")}
              </p>
            </Field>
            <Field label={t("auto.trigger.fs.on")}>
              <div style={{ display: "flex", gap: 6 }}>
                {(["create", "modify", "delete"] as const).map((o) => (
                  <button
                    key={o}
                    type="button"
                    onClick={() => setFsOn(o)}
                    style={{
                      padding: "7px 12px",
                      borderRadius: 999,
                      fontSize: 12,
                      fontWeight: 600,
                      background: fsOn === o ? "var(--fill-1)" : "var(--paper-2)",
                      color: fsOn === o ? "var(--accent)" : "var(--ink-soft)",
                      border: fsOn === o ? "1px solid var(--accent-soft)" : "1px solid var(--paper-edge)",
                      cursor: "pointer",
                    }}
                  >
                    {t(`auto.trigger.fs.on.${o}`)}
                  </button>
                ))}
              </div>
            </Field>
          </>
        )}

        {triggerType === "chain" && (
          <Field label={t("auto.trigger.chain.after")}>
            <Select value={chainAfter} onChange={(e) => setChainAfter(e.target.value)} style={inputStyle}>
              <option value="">—</option>
              {allAutomations.filter((a) => a.id !== editId).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </Field>
        )}

        <Field label={locale === "ko" ? "작업 컨텍스트" : "Work context"}>
          <Select value={projectContextChoice} onChange={(event) => {
            setProjectContextChoice(event.target.value);
            setProjectContextTouched(true);
          }} style={inputStyle}>
            <option value="" disabled>{locale === "ko" ? "작업 범위를 확인하고 선택하세요" : "Review and choose this automation’s workspace"}</option>
            {(canFollowGoalWorkspace || projectContextChoice === "__goal__") && <option value="__goal__" disabled={!canFollowGoalWorkspace}>
              {workspaceGoalCandidate ? `Goal: ${workspaceGoalCandidate.label}` : locale === "ko" ? "Goal 작업 범위 확인 필요" : "Goal workspace needs review"}
            </option>}
            <option value="__none__">{locale === "ko" ? "프로젝트 없음 · 독립 작업" : "No project · standalone work"}</option>
            {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
          </Select>
          <p style={{ margin: "7px 0 0", color: "var(--muted-deep)", fontSize: 11, lineHeight: 1.5 }}>
            {locale === "ko" ? "프로젝트를 선택하면 그 소스·지시·기억을 실행 컨텍스트로 사용합니다." : "A selected project supplies its source, instructions, and memory to every run."}
          </p>
        </Field>

        <Field label={t("auto.field.target")}>
          <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
            <TabBtn active={targetType === "firm"} onClick={() => chooseTargetType("firm")} icon={<IconBuilding size={13} />} label={`${t("auto.target.firm")} (${firms.length})`} disabled={firms.length === 0} />
            <TabBtn active={targetType === "agent"} onClick={() => chooseTargetType("agent")} icon={<IconSparkles size={13} />} label={`${t("auto.target.agent")} (${agents.length})`} disabled={agents.length === 0} />
            <TabBtn active={targetType === "hub"} onClick={() => chooseTargetType("hub")} icon={<IconSparkles size={13} />} label={`Hub (${hubAgents.length})`} disabled={hubAgents.length === 0} />
          </div>
          {targetType === "firm" && (
            firms.length === 0 ? (
              <Empty>{t("auto.empty_firms")}</Empty>
            ) : (
              <Select value={targetId} onChange={(e) => setTargetId(e.target.value)} style={inputStyle}>
                <option value="" disabled>{locale === "ko" ? "회사를 선택하세요" : "Choose a firm"}</option>
                {firms.map((f) => (
                  <option key={f.id} value={f.id}>
                    {pickLocalized(f, locale).name} — CEO
                  </option>
                ))}
              </Select>
            )
          )}
          {targetType === "agent" && (
            agents.length === 0 ? (
              <Empty>{editId && storedRow?.targetType === "agent" && storedRow.targetId
                ? (locale === "ko" ? "지금 맡고 있는 에이전트가 그대로 실행해요. 바꾸려면 Hub에서 고르세요." : "The agent that already runs this keeps running it. Pick one from Hub only to change it.")
                : t("auto.empty_agents")}</Empty>
            ) : (
              <Select value={targetId} onChange={(e) => setTargetId(e.target.value)} style={inputStyle}>
                <option value="" disabled>{locale === "ko" ? "에이전트를 선택하세요" : "Choose an agent"}</option>
                {agents.map((a) => {
                  const loc = pickLocalized(a, locale);
                  return (
                    <option key={a.id} value={a.id}>
                      {loc.name} — {loc.tagline}
                    </option>
                  );
                })}
              </Select>
            )
          )}
          {targetType === "hub" && (
            hubAgents.length === 0 ? (
              <Empty>{locale === "ko" ? "허브 에이전트를 불러오지 못했습니다." : "No Hub agents are available."}</Empty>
            ) : (
              <Select value={targetId} onChange={(e) => setTargetId(e.target.value)} style={inputStyle}>
                <option value="" disabled>{locale === "ko" ? "허브 에이전트를 선택하세요" : "Choose a Hub agent"}</option>
                {hubAgents.map((a) => (
                  <option key={a.slug} value={a.slug}>
                    {pickLocalized(a, locale).name} — Hub
                  </option>
                ))}
              </Select>
            )
          )}
        </Field>

        {/* 자동화의 exact pin은 역할 풀과 별개로 실행된다. 모델 picker만 런타임을
            결정하고, provider/engine은 같은 선택의 읽기 전용 identity로 보여 준다. */}
        <div ref={executionAiRef} id="execution-ai" data-testid="execution-ai-field" style={{ scrollMarginBlock: 24 }}>
          <Field label={locale === "ko" ? "실행 AI" : "Run with"}>
            <div
              data-testid="automation-runtime-mode"
              role="group"
              aria-label={locale === "ko" ? "자동화 실행 AI 선택 방식" : "Automation execution AI mode"}
              style={{ display: "grid", gap: 8 }}
            >
              <ChoiceBtn
                active={!runtimeKey}
                onClick={useAutomationRoleDefault}
                label={locale === "ko" ? "역할 기본값 사용" : "Use role default"}
                detail={locale === "ko" ? "워커 풀 우선순위와 fallback을 따릅니다." : "Follows Worker pool priority and fallback."}
              />
              {runtimeKey && (
                <div
                  data-testid="automation-runtime-identity"
                  style={{
                    display: "grid",
                    gap: 5,
                    padding: "10px 12px",
                    border: "1px solid var(--accent-soft)",
                    borderRadius: "var(--radius-md)",
                    background: "var(--fill-1)",
                  }}
                >
                  <span style={{ fontSize: 11, color: "var(--muted-deep)" }}>{locale === "ko" ? "자동화별 고정 · 역할 기본보다 우선" : "Automation pin · overrides the role default"}</span>
                  {selectedSelection && <RuntimeBrandIdentity runtime={selectedRuntime ?? null} selection={selectedSelection} locale={locale} />}
                  <button
                    type="button"
                    onClick={useAutomationRoleDefault}
                    style={{ ...secondaryBtn, justifySelf: "start", padding: "6px 10px", fontSize: 11 }}
                  >
                    {locale === "ko" ? "역할 기본값으로 돌아가기" : "Use role default instead"}
                  </button>
                </div>
              )}
            </div>
            <label style={{ display: "grid", gap: 6, marginTop: 10 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: "var(--ink-soft)" }}>{locale === "ko" ? "모델" : "Model"}</span>
              <div data-automation-model-picker>
                <RuntimeModelPicker
                  ariaLabel={locale === "ko" ? "자동화 모델" : "Automation model"}
                  placeholder={locale === "ko" ? "모델을 선택해 자동화별로 고정" : "Choose a model to pin this automation"}
                  value={selectedModelValue}
                  options={modelOptions}
                  locale={locale}
                  onSelect={selectAutomationModel}
                />
              </div>
            </label>
            {runtimeKey && selectedSelection && (
              <label style={{ display: "grid", gap: 6, marginTop: 10 }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: "var(--ink-soft)" }}>{locale === "ko" ? "작업량" : "Effort"}</span>
                {selectedEfforts.length > 0 || selectedSelection.effort ? (
                  <Select
                    data-automation-effort-select
                    aria-label={locale === "ko" ? "자동화 작업량" : "Automation effort"}
                    value={selectedEffort}
                    aria-invalid={selectedSelection.effort && selectedEffort === "" ? "true" : undefined}
                    onChange={(event) => changeAutomationEffort(event.target.value)}
                    style={inputStyle}
                  >
                    <option value="">{locale === "ko" ? "기본" : "Default"}</option>
                    {selectedEfforts.map((effort) => <option key={effort.id} value={effort.id}>{effort.label}</option>)}
                  </Select>
                ) : (
                  <span data-testid="automation-effort-default" style={{ ...inputStyle, color: "var(--muted-deep)" }}>
                    {locale === "ko" ? "기본" : "Default"}
                  </span>
                )}
              </label>
            )}
            {!runtimeKey && (
              <p data-testid="automation-runtime-default-semantics" style={{ margin: "7px 0 0", color: "var(--muted-deep)", fontSize: 11, lineHeight: 1.5 }}>
                {locale === "ko"
                  ? "역할 기본값 사용: 워커 풀의 우선순위와 fallback을 따릅니다. 모델을 고르면 자동화별 고정으로 전환됩니다."
                  : "Role default follows the Worker pool priority and fallback. Choosing a model switches this automation to an exact pin."}
              </p>
            )}
            <p data-testid="automation-runtime-semantics" style={{ margin: "7px 0 0", color: "var(--muted-deep)", fontSize: 11, lineHeight: 1.5 }}>
              {runtimeKey
                ? (locale === "ko"
                  ? "자동화별 고정 · 역할 기본보다 우선합니다. 사용할 수 없으면 실행을 중단하며 다른 공급자로 바꾸지 않습니다."
                  : "Automation pin · overrides the role default. If unavailable, the run stops; it does not switch providers.")
                : null}
            </p>
          </Field>
        </div>

        <Field label={locale === "ko" ? "실행 도구" : "Run tool"}>
          <div style={choiceGridStyle}>
            <ChoiceBtn
              active={toolMode === "auto"}
              onClick={() => {
                setToolModeTouched(true);
                setToolMode("auto");
              }}
              label={locale === "ko" ? "자동 선택" : "Auto"}
              detail={locale === "ko" ? "Agentlas가 작업에 맞춰 고름" : "Agentlas picks per task"}
            />
            <ChoiceBtn
              active={toolMode === "browser"}
              onClick={() => {
                setToolModeTouched(true);
                setToolMode("browser");
              }}
              label={locale === "ko" ? "브라우저" : "Browser"}
              detail={locale === "ko" ? "웹 로그인·게시·검색" : "Web login, post, search"}
            />
            <ChoiceBtn
              active={toolMode === "computer-use"}
              onClick={() => {
                setToolModeTouched(true);
                setToolMode("computer-use");
              }}
              label={locale === "ko" ? "컴퓨터 유즈" : "Computer Use"}
              detail={locale === "ko" ? "이 컴퓨터의 화면·앱 조작" : "Screen and apps on this computer"}
            />
          </div>
        </Field>

        <Field label={locale === "ko" ? "허브 사용" : "Hub usage"}>
          <div style={choiceGridStyle}>
            <ChoiceBtn
              active={hubMode === "hub-allowed"}
              onClick={() => setHubMode("hub-allowed")}
              label={locale === "ko" ? "로컬 우선" : "Local first"}
              detail={locale === "ko" ? "부족하면 허브 후보 연결" : "Use Hub when local falls short"}
            />
            <ChoiceBtn
              active={hubMode === "hub-first"}
              onClick={() => setHubMode("hub-first")}
              label={locale === "ko" ? "허브 우선" : "Hub first"}
              detail={locale === "ko" ? "허브 전문가부터 찾음" : "Resolve Hub specialists first"}
            />
            <ChoiceBtn
              active={hubMode === "local-only"}
              onClick={() => setHubMode("local-only")}
              label={locale === "ko" ? "로컬만" : "Local only"}
              detail={locale === "ko" ? "설치된 도구만 사용" : "Use installed tools only"}
            />
          </div>
        </Field>

        <Field label={t("auto.field.prompt")} hint={t("auto.field.prompt.hint")}>
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={4}
            style={{ ...inputStyle, fontFamily: "var(--font-body)", resize: "vertical" }}
            placeholder={targetType === "firm" ? t("auto.placeholder.firm") : t("auto.placeholder.agent")}
          />
        </Field>

        {error && (
          <div role="alert" style={errorStyle}>
            {error}
          </div>
        )}

        {blocker && !busy && (
          <p id="automation-save-blocker" role="status" style={{ margin: "20px 0 0", fontSize: 12, lineHeight: 1.5, color: "var(--muted-deep)" }}>
            {blockerMessage(t, blocker)}
          </p>
        )}

        <div style={{ display: "flex", gap: 10, marginTop: blocker && !busy ? 10 : 24, flexWrap: "wrap" }}>
          <button onClick={() => void submit(false)} disabled={!canSubmit} aria-describedby={blocker ? "automation-save-blocker" : undefined} style={primaryBtn(canSubmit)}>
            {editId ? t("auto.edit.save") : t("project.btn.create")}
          </button>
          {!editId && (
            <button onClick={() => void submit(true)} disabled={!canSubmit} title={t("auto.new.blank.hint")} style={secondaryBtn}>
              {t("auto.new.blank")}
            </button>
          )}
          <button
            onClick={() => {
              // 취소는 버리겠다는 뜻이다 — 보관해 둔 초안도 함께 버린다(그냥 나가는 것과 다르다).
              if (!editId) {
                draftDoneRef.current = true;
                clearNewAutomationDraft();
              }
              router.back();
            }}
            style={secondaryBtn}
          >
            {t("common.cancel")}
          </button>
        </div>
      </section>
    </div>
  );
}

function ChoiceBtn({ active, onClick, label, detail }: { active: boolean; onClick: () => void; label: string; detail: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        minHeight: 64,
        padding: "10px 12px",
        borderRadius: "var(--radius-md)",
        background: active ? "var(--fill-1)" : "var(--paper)",
        color: active ? "var(--accent)" : "var(--ink-soft)",
        border: active ? "1px solid var(--accent-soft)" : "1px solid var(--paper-edge)",
        cursor: "pointer",
        textAlign: "left",
      }}
    >
      <span style={{ display: "block", fontSize: 13, fontWeight: 700, marginBottom: 4 }}>{label}</span>
      <span style={{ display: "block", fontSize: 11, lineHeight: 1.35, color: active ? "var(--accent)" : "var(--muted-deep)" }}>{detail}</span>
    </button>
  );
}

function TabBtn({ active, onClick, icon, label, disabled }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        flex: 1,
        padding: "10px 14px",
        borderRadius: "var(--radius-md)",
        background: active ? "var(--fill-1)" : disabled ? "var(--paper-2)" : "var(--paper)",
        color: active ? "var(--accent)" : disabled ? "var(--muted)" : "var(--ink-soft)",
        border: active ? "1px solid var(--accent-soft)" : "1px solid var(--paper-edge)",
        fontWeight: 600,
        fontSize: 13,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.62 : 1,
      }}
    >
      {icon}
      {label}
    </button>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ padding: 12, background: "var(--paper)", border: "1px dashed var(--paper-edge)", borderRadius: "var(--radius-md)", fontSize: 12, color: "var(--muted-deep)", textAlign: "center" }}>
      {children}
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--ink-soft)", marginBottom: 6 }}>{label}</label>
      {children}
      {hint && <p style={{ fontSize: 11, color: "var(--muted-deep)", margin: "6px 2px 0", lineHeight: 1.5 }}>{hint}</p>}
    </div>
  );
}

function primaryBtn(enabled: boolean): React.CSSProperties {
  return {
    padding: "10px 18px",
    borderRadius: "var(--radius-md)",
    background: enabled ? "var(--paper)" : "var(--paper-2)",
    color: enabled ? "var(--ink)" : "var(--muted-deep)",
    fontWeight: 600,
    fontSize: 13,
    border: "1px solid var(--paper-edge)",
    boxShadow: enabled ? "var(--neu-raised)" : "none",
    cursor: enabled ? "pointer" : "default",
  };
}

const secondaryBtn: React.CSSProperties = {
  padding: "10px 18px",
  borderRadius: "var(--radius-md)",
  background: "var(--paper)",
  border: "1px solid var(--paper-edge)",
  fontSize: 13,
  color: "var(--ink-soft)",
  cursor: "pointer",
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "10px 12px",
  border: "1px solid var(--paper-edge)",
  borderRadius: "var(--radius-md)",
  background: "var(--paper)",
  fontSize: 13,
  outline: "none",
};

const choiceGridStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
  gap: 8,
};

const errorStyle: React.CSSProperties = {
  marginTop: 8,
  border: "1px solid color-mix(in srgb, var(--red-deep, var(--danger)) 28%, var(--paper-edge))",
  borderRadius: "var(--radius-md)",
  background: "color-mix(in srgb, var(--red-deep, var(--danger)) 8%, var(--paper))",
  color: "var(--red-deep, var(--danger))",
  padding: "9px 11px",
  fontSize: 12,
  lineHeight: 1.45,
};
