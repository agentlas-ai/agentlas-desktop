import { useEffect, useState } from "react";
import { effortLabel } from "./effort-label";
import { ipc, ipcEvents } from "./ipc";
import { createTrailingDebounce } from "./store-change-policy";
import { runtimeMatchesSelection } from "@shared/runtime-selection";
import type { ChatContinuitySnapshot, RuntimeSelection, RuntimeStatus } from "@shared/types";

/** What a Main observation says the chat's latest turn ran on. Display-only: it cannot reconstruct an exact runtime pin. */
export interface ObservedComposerRun { state: "running" | "ran"; kind: string; backend: string | null; model: string | null }

/** The chat's latest turn as Main recorded it (runtime_selection event: the runtime after any fallback), running or finished. */
export function observedComposerRun(snapshot: ChatContinuitySnapshot | null, chatId: string): ObservedComposerRun | null {
  const invocation = snapshot?.chatId === chatId ? snapshot.invocation : null;
  const model = invocation?.model;
  if (!snapshot || !invocation || !model?.kind) return null;
  const state = invocation.state === "active" && snapshot.hostActiveChat ? "running" : invocation.state === "terminal" ? "ran" : null;
  return state ? { state, kind: model.kind, backend: model.backend, model: model.model?.trim() || null } : null;
}

export function runningComposerModel(snapshot: ChatContinuitySnapshot | null, chatId: string): string | null {
  const run = observedComposerRun(snapshot, chatId);
  return run?.state === "running" ? run.model : null;
}

/** True when the turn ran on another runtime/model than the chip's request (a fallback, or a pin that yielded to a Library assignment). */
export function observedRunDiffersFromRequest(run: ObservedComposerRun, request: { kind: string; backend?: string | null; model?: string | null }): boolean {
  return run.kind !== request.kind || (run.backend ?? "") !== (request.backend ?? "")
    || Boolean(run.model && request.model && run.model !== request.model);
}

/** Bounded Main observations; stale responses never paint another session or claim a model is still running. */
export function useObservedComposerRun(chatId: string | null): ObservedComposerRun | null {
  const [observation, setObservation] = useState<{ chatId: string; run: ObservedComposerRun | null } | null>(null);
  useEffect(() => {
    const api = ipc();
    if (!chatId || !api?.chats?.getContinuitySnapshot) { setObservation(null); return; }
    let disposed = false, reading = false, pending = false, generation = 0;
    const refresh = async () => {
      const request = ++generation;
      if (reading) { pending = true; return; }
      reading = true;
      try {
        const snapshot = await api.chats.getContinuitySnapshot(chatId);
        if (!disposed && request === generation) setObservation({ chatId, run: observedComposerRun(snapshot, chatId) });
      } catch { if (!disposed && request === generation) setObservation(null); }
      finally { reading = false; if (!disposed && pending) { pending = false; void refresh(); } }
    };
    const update = createTrailingDebounce({ waitMs: 100, maxWaitMs: 500, run: () => { void refresh(); } });
    const off = ipcEvents()?.onStoreChanged?.((change) => {
      if (change.entity === "runtime" || change.entity === "run-event" || change.entity === "long-run"
        || change.entity === "chat" && change.id === chatId) { generation += 1; setObservation(null); update.call(); }
    });
    const visible = () => { if (!document.hidden) void refresh(); };
    document.addEventListener("visibilitychange", visible);
    const timer = setInterval(visible, 10_000);
    void refresh();
    return () => { disposed = true; off?.(); update.cancel(); clearInterval(timer); document.removeEventListener("visibilitychange", visible); };
  }, [chatId]);
  return observation?.chatId === chatId ? observation.run : null;
}

export function useRunningComposerModel(chatId: string | null): string | null {
  const run = useObservedComposerRun(chatId);
  return run?.state === "running" ? run.model : null;
}

/** The level's name in the screen's language: the one table every effort control reads (effort-label.ts). */
export function oneEffortLabel(id: string): string {
  return effortLabel(id);
}

/**
 * The level a model starts at when the person picked none. An engine that applies its own default per model (`effortDefault: "provider"`:
 * Claude Code, Grok, the APIs) keeps the runtime's own level, or none; it used to fall to the first of the list, so picking Sonnet
 * by its name alone sent `--effort low`.
 */
export function defaultEffortFor(runtime: RuntimeStatus, model: string | null): string | null {
  const profile = model ? runtime.allocationModelProfiles?.[model] : undefined;
  if (!profile?.efforts) return runtime.effort ?? null;
  if (profile.defaultEffort) return profile.defaultEffort;
  if (profile.effortDefault === "provider") return runtime.effort && profile.efforts.includes(runtime.effort) ? runtime.effort : null;
  return profile.efforts[0] ?? null;
}

/** The per-model effort contract of every composer (One and Work): the levels are the model's own, else the runtime's. */
export function withOneRuntimeSelection(
  runtime: RuntimeStatus,
  model: string | null,
  requestedEffort: string | null | undefined,
): RuntimeStatus {
  const profile = model ? runtime.allocationModelProfiles?.[model] : undefined;
  const supported = profile?.efforts;
  // Null is the owner's explicit Default choice; undefined keeps existing default behavior.
  const effort = requestedEffort === null ? null : supported === undefined
    ? requestedEffort ?? runtime.effort ?? null
    : requestedEffort && supported.includes(requestedEffort)
      ? requestedEffort
      : defaultEffortFor(runtime, model);
  return {
    ...runtime,
    model,
    effort,
    efforts: supported === undefined
      ? runtime.efforts
      : supported.map((id) => ({ id, label: oneEffortLabel(id) })),
  };
}

/** What Main resolves for a conversation with no pin: the orchestrator pool's pick (the answer a run takes). Null when unknown. */
export async function readOrchestratorPoolPick(api: { runtime?: { listRoleMembers?: () => Promise<{ picks?: { orchestrator?: { selection?: RuntimeSelection } } }> } } | null | undefined): Promise<RuntimeSelection | null> {
  try { return (await api?.runtime?.listRoleMembers?.())?.picks?.orchestrator?.selection ?? null; } catch { return null; }
}

/** What the chip shows: the conversation's pin, or the default orchestrator runtime when it has none (as in a room). */
export function chipRuntimeFor(runtimes: readonly RuntimeStatus[], pin: RuntimeSelection | null): RuntimeStatus | null {
  const matched = pin
    ? runtimes.find((runtime) => runtimeMatchesSelection(runtime, pin))
    : runtimes.find((runtime) => runtime.active);
  if (!matched) return null;
  // A detected engine can remember another role's last model. The exact role
  // selection, rather than inventory order or that remembered model, owns a new composer.
  const selection = pin ?? matched.roleSelections?.orchestrator;
  return withOneRuntimeSelection(
    { ...matched, active: true, longContextEnabled: selection?.longContext ?? matched.longContextEnabled },
    selection ? selection.model ?? null : matched.model ?? null,
    pin ? pin.effort ?? null : selection?.effort ?? (selection?.model ? undefined : matched.effort),
  );
}

/** Explicit effort is an exact user choice, never a request for a fallback. */
export function assertOneExplicitEffort(runtime: RuntimeStatus, model: string | null, effort: string | null): void {
  if (!effort) return;
  const supported = (model ? runtime.allocationModelProfiles?.[model]?.efforts : undefined)
    ?? runtime.efforts?.map(item => item.id);
  if (!supported?.includes(effort)) {
    throw Object.assign(new Error("runtime_selection_effort_unsupported"), { code: "runtime_selection_effort_unsupported" });
  }
}
