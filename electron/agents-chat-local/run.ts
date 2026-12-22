// Which runtime a friend answers with, and the one way every runtime is asked.
//
// A brand is the set of runtimes detection reports for it (shared/agents-chat-local.ts). There is no branch per runtime kind
// here: the runner comes from the product's one picker (runtime/selection.ts pickRunner, the gate every model call passes),
// and the request shape comes from the declared limits table (shared/runtime-capabilities.ts runtimeRequestRefusal).
//
// The room is other people's text, so the answer is a tool-free call with no personal context, no session and no project
// folder: `untrustedNoTools` + `judgmentOnly` (the context policy "host-judgment": the bare system prompt, nothing of the
// owner's). A runtime whose declared limits refuse that envelope answers under the restricted read boundary instead, in an
// empty folder made for this purpose, so its read tools have nothing to read.
//
// The real detection, picker and model list are handed in (host.ts); the tests hand in fakes. No Electron import.
import { runtimeRequestRefusal } from "../../shared/runtime-capabilities";
import { localBrandById, localBrandOf, localModelKey, readLocalModelKey, type LocalFriendRow, type LocalModel } from "../../shared/agents-chat-local";
import type { RuntimeStatus } from "../../shared/types";
import type { Runner, RunnerEvents, RunnerRequest, RunnerResult } from "../runtime/runner";
import type { FriendRunResult, FriendRuntime } from "./answerer";
import type { FriendLink } from "./store";

export interface FriendRuntimeDeps {
  detect(): Promise<RuntimeStatus[]>;
  models(runtime: RuntimeStatus): Promise<{ id: string; label: string }[]>;
  pick(runtime: RuntimeStatus): { runner: Runner; label: string } | null;
  /** How the picked runner is called (the host names the call for the model-call ledger). Left out: called directly. */
  call?(runner: Runner, request: RunnerRequest, events: RunnerEvents, runtime: RuntimeStatus): Promise<RunnerResult>;
  /** True while the product holds this runtime out of every start (sign-in failure, quota, rate limit). Left out: never. */
  resting?(runtime: RuntimeStatus): boolean;
  /** An empty folder that belongs to these runs. */
  scratch(): string;
}

/** The tool-free envelope, and what a runtime that refuses it gets instead. One rule for every kind. */
export function friendRequestShape(kind: string): Pick<RunnerRequest, "permission" | "untrustedNoTools" | "judgmentOnly" | "restrictedReadBoundary"> {
  const toolless = { permission: "read", untrustedNoTools: true, judgmentOnly: true } as const;
  return runtimeRequestRefusal(kind, toolless) ? { permission: "read", restrictedReadBoundary: true } : toolless;
}

const signedIn = (runtime: RuntimeStatus) => !runtime.signInRequired && runtime.credentialAccess?.status !== "unavailable";
/** Ready to answer now: signed in, not held out by the product after a failed run, and the one picker has a runner for it. */
const ready = (deps: FriendRuntimeDeps, runtime: RuntimeStatus) => signedIn(runtime) && !deps.resting?.(runtime) && !!deps.pick(runtime);
const refOf = (runtime: RuntimeStatus, model: string) => ({ kind: runtime.kind, backend: runtime.backend ?? "", acpAgentId: runtime.acpAgentId ?? "", model });
const sameRuntime = (runtime: RuntimeStatus, ref: { kind: string; backend: string; acpAgentId: string }) =>
  runtime.kind === ref.kind && (runtime.backend ?? "") === ref.backend && (runtime.acpAgentId ?? "") === ref.acpAgentId;
const code = (value: unknown) => typeof value === "string" && /^[a-z0-9_.:-]{1,64}$/i.test(value) ? value : undefined;
const MAX_MODELS = 60;

/** Failure codes that mean "this account cannot use the runtime": RunnerFailureKind "auth" and this file's own sign-in code. */
const SIGN_IN_CODES = new Set(["auth", "sign_in_required"]);
/** How long a sign-in failure keeps a brand away before it is offered again (a chosen value: the product's own sign-in start gate is 10 minutes). */
export const FRIEND_SIGN_IN_REST_MS = 10 * 60_000;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * The models of one runtime and the one that answers while the person has not picked. The row shows `initial` and the run
 * uses `initial`: one function decides both, so the name on screen is always the model that answers. The default is what the
 * product already knows: the model selected for this runtime, else the CLI's own configured default, else the model the
 * last default run was observed to use. With none of those known, the first listed model is named and run.
 */
export async function friendModels(deps: Pick<FriendRuntimeDeps, "models">, runtime: RuntimeStatus, fallbackLabel: string): Promise<{ options: { id: string; label: string }[]; initial: string }> {
  let listed: { id: string; label: string }[] = [];
  try { listed = (await deps.models(runtime)).filter(model => model.id); } catch { /* the default model still answers */ }
  const known = (runtime.model || runtime.cliDefaultModel || runtime.observedDefaultModel || "").trim();
  const hit = known ? listed.find(model => same(model.id, known) || same(model.label || "", known)) : undefined;
  if (hit) return { options: listed, initial: hit.id };
  if (known) return { options: [{ id: known, label: known }, ...listed], initial: known };
  if (listed.length) return { options: listed, initial: listed[0].id };
  return { options: [{ id: "", label: fallbackLabel }], initial: "" };
}

/**
 * The friends this computer can run right now, one per brand, plus any brand that is already a relay friend (listed as away
 * while its runtime is gone). A brand that is neither is not a row: nothing is listed that could not answer.
 */
export async function localFriendRows(deps: FriendRuntimeDeps, links: readonly FriendLink[], now: () => number = Date.now): Promise<LocalFriendRow[]> {
  const rows = new Map<string, LocalFriendRow>();
  const initial = new Map<string, string>();
  const selected = new Map<string, LocalModel>();
  for (const runtime of await deps.detect()) {
    const brand = localBrandOf(runtime);
    if (!brand || !ready(deps, runtime)) continue;
    const row = rows.get(brand.id) ?? rows.set(brand.id, { brand: brand.id, name: brand.name, logo: brand.logo, available: true, models: [], model: "" }).get(brand.id)!;
    const { options, initial: first } = await friendModels(deps, runtime, brand.name);
    // A saved option can be beyond the display limit or share a label with a sibling.
    const saved = links.find(link => link.brand === brand.id);
    const picked = readLocalModelKey(saved?.model);
    if (saved && picked && sameRuntime(runtime, picked) && !selected.has(brand.id)) {
      const label = options.find(option => option.id === picked.model)?.label || picked.model || brand.name;
      selected.set(brand.id, { key: saved.model, label });
    }
    // The brand's first runnable runtime answers while nothing is picked (resolve below takes the same one).
    if (!initial.has(brand.id)) initial.set(brand.id, localModelKey(refOf(runtime, first)));
    for (const model of options) {
      const option: LocalModel = { key: localModelKey(refOf(runtime, model.id)), label: model.label || model.id };
      if (row.models.length < MAX_MODELS && !row.models.some(known => known.label === option.label)) row.models.push(option);
    }
  }
  for (const [brand, row] of rows) {
    const key = initial.get(brand)!;
    row.model = key;
    // The answering model is always one of the options, even past the list limit.
    if (!row.models.some(model => model.key === key)) row.models.unshift({ key, label: readLocalModelKey(key)?.model || row.name });
  }
  for (const link of links) {
    let row = rows.get(link.brand);
    if (!row) {
      const brand = link.connectionId ? localBrandById(link.brand) : null;
      if (!brand) continue;
      row = rows.set(link.brand, { brand: brand.id, name: brand.name, logo: brand.logo, available: false, models: [], model: "" }).get(link.brand)!;
    }
    if (link.connectionId) row.connectionId = link.connectionId;
    const picked = selected.get(link.brand);
    // Match resolve: a ready sibling (e.g. hosted Agentlas) cannot answer
    // for a saved local runtime. Keep the choice until it returns or is changed.
    if (picked) {
      row.model = picked.key;
      if (!row.models.some(model => model.key === picked.key)) row.models = [picked, ...row.models.filter(model => model.label !== picked.label)];
    } else if (readLocalModelKey(link.model)) {
      row.available = false;
      row.model = "";
    }
    if (link.lastError) row.lastError = link.lastError;
    // The last answer failed on sign-in or authorization: the brand is away, not offered as ready. A real answer clears
    // the code (answerer.ts); without one the brand is tried again after FRIEND_SIGN_IN_REST_MS.
    if (link.lastError && SIGN_IN_CODES.has(link.lastError.code) && now() - Date.parse(link.lastError.at) < FRIEND_SIGN_IN_REST_MS) row.available = false;
  }
  return [...rows.values()].filter(row => row.available || row.connectionId || (!row.model && row.models.length));
}

export function friendRuntime(deps: FriendRuntimeDeps): FriendRuntime {
  return {
    async resolve(brandId, modelKey) {
      let detected: RuntimeStatus[];
      try { detected = await deps.detect(); } catch { return { ok: false, code: "runtime_unavailable" }; }
      const mine = detected.filter(runtime => localBrandOf(runtime)?.id === brandId);
      const able = mine.filter(candidate => ready(deps, candidate));
      const picked = readLocalModelKey(modelKey);
      // The picked model's own runtime, or the brand's first runnable one. Never a runtime of another brand, and never a
      // different model than the person picked.
      const runtime = picked ? able.find(candidate => sameRuntime(candidate, picked)) : able[0];
      if (!runtime) return { ok: false, code: picked && able.length ? "model_unavailable" : mine.some(candidate => candidate.signInRequired) ? "sign_in_required" : "runtime_unavailable" };
      const brand = localBrandOf(runtime);
      if (brand?.id !== brandId) return { ok: false, code: "brand_mismatch" };
      // Nothing picked: the model the row names (friendModels), sent by name so the answer is that model's.
      const choice = await friendModels(deps, runtime, brand.name);
      const model = picked ? picked.model : choice.initial;
      const selected: RuntimeStatus = { ...runtime, model: model || runtime.model };
      const runner = deps.pick(selected);
      if (!runner) return { ok: false, code: "runtime_unavailable" };
      const shape = friendRequestShape(runtime.kind);
      return { ok: true, target: {
        name: brand.name,
        // The name the row shows for the model that runs. Unknown (a runtime with one unnamed model): left out, never a placeholder.
        ...(model && { model: choice.options.find(option => option.id === model)?.label || model }),
        async run(prompt, signal): Promise<FriendRunResult> {
          let tools = 0;
          const request: RunnerRequest = {
            systemPrompt: prompt.system, userPrompt: prompt.user, history: [], backendLabel: runner.label,
            ...(model && { model }), locale: "en", cwd: deps.scratch(), ...shape,
            singleUse: true, surfaceGate: "exclude", unattended: true, unattendedNoAsk: true, runPriority: "background",
            maxOutputTokens: 4096, signal,
          };
          const events: RunnerEvents = { onPartial: () => {}, onStatus: () => {}, onTool: () => { tools += 1; } };
          let result: RunnerResult;
          try { result = await (deps.call ? deps.call(runner.runner, request, events, selected) : runner.runner(request, events)); }
          catch (error) {
            const thrown = error as { code?: unknown; failure?: { providerCode?: unknown; kind?: unknown } } | null;
            return { ok: false, code: code(thrown?.failure?.providerCode) ?? code(thrown?.failure?.kind) ?? code(thrown?.code) ?? "run_failed" };
          }
          // `failure` alone decides: with it set, the text is a notice, not an answer (RunnerResult contract).
          if (result.failure) return { ok: false, code: code(result.failure.providerCode) ?? result.failure.kind };
          // A tool call inside the tool-free envelope means the envelope did not hold: the text is not trusted.
          if (tools && shape.untrustedNoTools) return { ok: false, code: "tool_observed" };
          return { ok: true, text: result.text };
        },
      } };
    },
  };
}
