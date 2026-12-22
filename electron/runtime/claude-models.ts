// Which models the installed Claude Code can run, asked of the CLI itself.
//
// Claude Code has no `models` command, so the app only knew the vendor aliases (`opus`) and learned a version when a run ended
// (`result` names the model that answered). That record goes stale the moment the CLI is updated: the last
// product run (11:31) answered from Opus 5.5, the CLI was replaced at 11:34 and `opus` meant Opus 5.6 from then on, while every
// screen kept the older answer until somebody ran a turn.
//
// The stream-json protocol already answers the question. The `initialize` control request (what the Agent SDK's
// `supportedModels()` sends) returns every alias with the model it runs now and the effort levels it takes. No user message is
// sent, so no model is called and no session is written. Measured on 2.1.354: 0.1 s signed out, 0.1 to 1.6 s signed in.
//
// The same answer lists the exact versions this account may still run (`claude-opus-5-5` "Opus 5.5", down to `claude-opus-4-6`)
// once the CLI has read the account's own list; a home that never ran answers with the aliases alone, and then the
// host-maintained catalog (model-catalog.ts, models.dev) names the versions. No version is written in the app.
import { StringDecoder } from "node:string_decoder";
import { classifyDiscovery, unsupportedDiscovery, type DiscoveryOutcome } from "../../shared/model-discovery";
import type { CatalogModel } from "../../shared/model-catalog";
import { CLI_MODELS, claudeModelName, parseClaudeModelId, type CliModelOption } from "../../shared/models";
import { agentRunCwd, detachedSpawnOpts, killCliTree, spawnCli } from "./exec";
import { failedDiscoveryRetryWaitMs } from "./failed-discovery-retry";
import type { RunnerFailure } from "./runner";

/** One row of the CLI's list. `value` is what `--model` takes; `default` is the row that runs when none is given. */
export interface ClaudeListedModel {
  value: string;
  resolvedModel: string | null;
  displayName: string;
  /** [] = this model takes none. Null: this CLI says nothing about levels (an older one); those of its `--help` stand. */
  efforts: string[] | null;
}

export interface ClaudeModelListing {
  models: ClaudeListedModel[];
  outcome: DiscoveryOutcome;
}

const VALUE_RE = /^[A-Za-z0-9][A-Za-z0-9._:/@+[\]-]{0,127}$/;
const EFFORT_RE = /^[a-z][a-z0-9_-]{0,31}$/;
/** Catalog fallback only (the CLI named no version itself): how many versions of one family are offered, newest first. */
export const CATALOG_VERSIONS_PER_FAMILY = 3;

const word = (value: unknown, re: RegExp): string | null => (typeof value === "string" && re.test(value.trim()) ? value.trim() : null);

/** The `models` array of an `initialize` answer. A row without a usable `value` is dropped; an answer without the array is []. */
export function parseClaudeModelList(response: unknown): ClaudeListedModel[] {
  const rows = (response as { models?: unknown } | null)?.models;
  if (!Array.isArray(rows)) return [];
  const seen = new Set<string>();
  const listed = rows.slice(0, 100).flatMap((row): ClaudeListedModel[] => {
    if (!row || typeof row !== "object") return [];
    const raw = row as Record<string, unknown>;
    const value = word(raw.value, VALUE_RE);
    if (!value || seen.has(value)) return [];
    seen.add(value);
    const levels = Array.isArray(raw.supportedEffortLevels)
      ? raw.supportedEffortLevels.flatMap((level) => word(level, EFFORT_RE) ?? [])
      : raw.supportsEffort === false ? [] : null;
    return [{
      value,
      resolvedModel: word(raw.resolvedModel, VALUE_RE),
      displayName: typeof raw.displayName === "string" && raw.displayName.trim() ? raw.displayName.trim().slice(0, 80) : value,
      efforts: levels,
    }];
  });
  // The CLI names levels only on a model that has them: next to rows that do, a row without is a model that takes none.
  return listed.some((model) => model.efforts?.length) ? listed.map((model) => ({ ...model, efforts: model.efforts ?? [] })) : listed;
}

/**
 * Start the CLI only far enough to answer `initialize`, then end it. `--safe-mode` keeps hooks, plugins, MCP servers and
 * instruction files out of a question that needs none of them.
 */
export function listClaudeModels(bin: string, env: NodeJS.ProcessEnv, timeoutMs = 15_000): Promise<ClaudeModelListing> {
  return new Promise((resolve) => {
    let settled = false;
    let raw = "";
    let buffer = "";
    let child: ReturnType<typeof spawnCli> | null = null;
    const finish = (models: ClaudeListedModel[], extra: { exitCode?: number | null; timedOut?: boolean; answered?: boolean } = {}): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const { answered, ...end } = extra;
      // An older CLI answers the handshake without a model list: it has no list to give, which is not a failure.
      const outcome = answered && models.length === 0 ? unsupportedDiscovery("no-list-concept:cli-aliases") : classifyDiscovery({
        stdout: models.length ? models.map((model) => model.value).join("\n") : raw.slice(0, 4_000),
        models: models.map((model) => model.value), source: "cli", ...end });
      if (child) {
        child.stdout?.removeAllListeners("data");
        try { child.stdin?.end(); } catch { /* already closed */ }
        killCliTree(child, 1_000);
      }
      resolve({ models, outcome: { ...outcome, at: new Date().toISOString() } });
    };
    const timer = setTimeout(() => finish([], { timedOut: true }), timeoutMs);
    try {
      child = spawnCli(bin, ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
        "--safe-mode", "--no-session-persistence", "--tools", ""],
      { cwd: agentRunCwd(), env, stdio: ["pipe", "pipe", "ignore"], ...detachedSpawnOpts() });
    } catch {
      finish([], { exitCode: null });
      return;
    }
    const decoder = new StringDecoder("utf8");
    child.stdin?.on("error", () => { /* the close event settles it */ });
    child.stdout?.on("data", (chunk: Buffer) => {
      const text = decoder.write(chunk);
      if (raw.length < 4_000) raw += text;
      buffer += text;
      for (let end = buffer.indexOf("\n"); end >= 0 && !settled; end = buffer.indexOf("\n")) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        try {
          const event = JSON.parse(line) as { type?: unknown; response?: { response?: unknown } };
          if (event?.type === "control_response") finish(parseClaudeModelList(event.response?.response), { answered: true });
        } catch { /* a non-JSON line is not the answer */ }
      }
    });
    child.on("error", () => finish([], { exitCode: null }));
    child.on("close", (code) => finish([], { exitCode: code }));
    try {
      child.stdin?.write(`${JSON.stringify({ type: "control_request", request_id: "agentlas-models", request: { subtype: "initialize" } })}\n`);
    } catch { finish([], { exitCode: null }); }
  });
}

/*
 * Kept like `grok models` (grok.ts): ten minutes when it worked, the growing waits of failed-discovery-retry.ts when it did not,
 * asked again at once for another executable generation (a CLI update). An expired answer is returned and refreshed behind it, so
 * only the first detection waits.
 */
export const CLAUDE_MODEL_LIST_FRESH_MS = 10 * 60_000;
let cache: { generation: string; at: number; listing: ClaudeModelListing; failures: number } | null = null;
let flight: { generation: string; promise: Promise<ClaudeModelListing> } | null = null;

/** A sign-in, a CLI update or "check again": keep the value, ask again on the next detection. */
export function invalidateClaudeModelList(): void {
  if (cache) cache = { ...cache, at: 0, failures: 0 };
}

export function resetClaudeModelListForTests(): void { cache = null; flight = null; }

export function cachedClaudeModelList(generation: string, read: () => Promise<ClaudeModelListing>, now = Date.now()): Promise<ClaudeModelListing> {
  const refresh = (): Promise<ClaudeModelListing> => {
    if (flight?.generation === generation) return flight.promise;
    const promise = read().then((listing) => {
      const previous = cache?.generation === generation ? cache : null;
      const ok = listing.outcome.status === "ok";
      cache = { generation, at: Date.now(), failures: ok ? 0 : (previous?.failures ?? 0) + 1,
        // A failed question does not take back what this same executable already answered.
        listing: ok || !previous?.listing.models.length ? listing : { models: previous.listing.models,
          outcome: { ...listing.outcome, models: previous.listing.outcome.models, stale: true, ...(previous.listing.outcome.at ? { at: previous.listing.outcome.at } : {}) } } };
      return cache.listing;
    }).finally(() => { if (flight?.promise === promise) flight = null; });
    flight = { generation, promise };
    return promise;
  };
  const held = cache?.generation === generation ? cache : null;
  if (!held) return refresh();
  const wait = held.listing.outcome.status === "ok" ? CLAUDE_MODEL_LIST_FRESH_MS : failedDiscoveryRetryWaitMs(held.failures);
  if (now - held.at >= wait) void refresh().catch(() => undefined);
  return Promise.resolve(held.listing);
}

const newerFirst = (left: readonly number[], right: readonly number[]): number => {
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const step = (right[i] ?? 0) - (left[i] ?? 0);
    if (step !== 0) return step;
  }
  return 0;
};

/**
 * The exact versions to offer, newest first within a family, families in the aliases' order: the version each alias runs now
 * (`known`) and the ones the CLI lists for this account. Only when the CLI lists none does the catalog name them: the same
 * families, not being retired, at most CATALOG_VERSIONS_PER_FAMILY each. A dated id is another name of the same version and
 * gives way to the plain one.
 */
export function claudeExactVersions(input: {
  aliases: readonly Pick<CliModelOption, "id" | "workforceTier">[];
  models: readonly Pick<ClaudeListedModel, "value">[];
  known: readonly string[];
  catalog: Iterable<CatalogModel>;
}): CliModelOption[] {
  const offered = new Map<string, { id: string; family: string; version: number[]; dated: boolean }>();
  const add = (id: string): void => {
    const parsed = parseClaudeModelId(id);
    const name = claudeModelName(id);
    // A cloud or context-marked id is not what `--model` should be given for a plain version.
    if (!parsed || !name || !/^claude-[a-z0-9-]+$/.test(id)) return;
    const held = offered.get(name);
    if (!held || (held.dated && !parsed.dated)) offered.set(name, { id, ...parsed });
  };
  for (const model of input.models) add(model.value);
  const fromCli = offered.size > 0;
  for (const id of input.known) add(id);
  if (!fromCli) {
    const rows = [...input.catalog];
    const retired = new Set(rows.filter((row) => row.deprecated).map((row) => claudeModelName(row.id)));
    for (const row of rows) if (!retired.has(claudeModelName(row.id))) add(row.id);
  }
  return input.aliases.flatMap((alias) => [...offered.entries()]
    .filter(([, row]) => row.family === alias.id)
    .sort(([, left], [, right]) => newerFirst(left.version, right.version))
    .slice(0, fromCli ? undefined : CATALOG_VERSIONS_PER_FAMILY)
    .map(([name, row]) => ({ id: row.id, label: name, versionOf: alias.id,
      ...(alias.workforceTier ? { workforceTier: alias.workforceTier } : {}) })));
}

/** Aliases the CLI lists that the app has no row for yet (a new family): offered under the name the CLI gives them. */
export function claudeListedAliases(models: readonly ClaudeListedModel[]): CliModelOption[] {
  const base = CLI_MODELS["claude-code"] ?? [];
  return [...base, ...models
    .filter((model) => model.value !== "default" && /^[a-z]+$/.test(model.value) && !base.some((option) => option.id === model.value))
    .map((model) => ({ id: model.value, label: model.displayName }))];
}

/**
 * Effort levels by model id: the CLI's own answer for an alias, and for an exact version the catalog's levels kept to the ones this
 * CLI takes (or, when the version is the one an alias runs, that alias's). A version nobody describes is left out: the runtime's
 * own levels stand for it.
 */
export function claudeEffortsByModel(input: {
  models: readonly ClaudeListedModel[];
  versions: readonly Pick<CliModelOption, "id" | "label">[];
  cliLevels: readonly string[];
  catalogRow: (id: string) => Pick<CatalogModel, "reasoningEfforts" | "reasoning"> | undefined;
}): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const model of input.models) if (model.value !== "default" && !parseClaudeModelId(model.value) && model.efforts) out[model.value] = [...model.efforts];
  for (const version of input.versions) {
    const live = input.models.find((model) => model.value === version.id && model.efforts)
      ?? input.models.find((model) => model.efforts && claudeModelName(model.resolvedModel) === version.label);
    if (live?.efforts) { out[version.id] = [...live.efforts]; continue; }
    const row = input.catalogRow(version.id);
    if (row?.reasoningEfforts?.length) {
      out[version.id] = row.reasoningEfforts.filter((level) => input.cliLevels.length === 0 || input.cliLevels.includes(level));
    }
  }
  return out;
}

/**
 * The model this turn named cannot run. Two shapes, both measured on 2.1.354: an id nobody knows ends in the typed
 * `model_not_found`, and a retired version (`--model claude-opus-4-1`) is answered by the newest one without a word (system/init
 * already names it). Neither may reach the person as an answer from the version they picked, so both are this one refusal, with the
 * code the other runtimes already use for a model that is not there (selection.ts).
 */
export function claudeModelUnavailable(model: string, locale: string | undefined): RunnerFailure {
  const name = claudeModelName(model) ?? model;
  return {
    kind: "unsupported",
    runtime: "claude-code",
    source: "marker",
    providerCode: "runtime_model_unavailable",
    message: locale === "ko"
      ? `고른 Claude 모델(${name})을 지금 쓸 수 없습니다. 모델 선택에서 다른 버전이나 "항상 최신 버전"을 골라 주세요.`
      : `The Claude model you picked (${name}) is not available now. Choose another version, or "Always the newest", in the model picker.`,
  };
}

/** The version the CLI says it runs is not the exact one that was asked for. False for an alias and for anything unreadable. */
export function claudeVersionReplaced(requested: string | null | undefined, running: unknown): boolean {
  const asked = claudeModelName(requested);
  const actual = typeof running === "string" ? claudeModelName(running) : null;
  return asked !== null && actual !== null && asked !== actual;
}
