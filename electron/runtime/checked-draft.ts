import type { Runner, RunnerResult } from "./runner";

/** Main-owned, side-effect-free checks. A model can supply strings, never a validator or execution policy. */
export interface DraftPlan {
  fields: readonly string[];
  // Return the failing field names. A cross-field invariant may name several fields.
  check: (draft: Readonly<Record<string, string>>) => readonly string[];
  alternatives: (field: string, original: string) => readonly string[];
  /** Explicit opt-in. The host binds a separately authorized stateless runner and supplies
   * diagnostics for the remaining fields. No implicit replay of the primary request. */
  revision?: {
    runner: Runner;
    prompt: (draft: Readonly<Record<string, string>>, failed: readonly string[]) => string;
  };
  progress?: (event: { phase: "check" | "repair" | "revision" | "final"; failed: string[] }) => void;
}

/** One request by default, with at most one explicitly authorized revision. Admit only a fully checked draft, never a streamed or partially repaired answer. */
export function checkedDraftRunner(runner: Runner, plan: DraftPlan): Runner {
  const fields = [...new Set(plan.fields)];
  if (!fields.length || fields.length > 32 || fields.some(field => !field)) throw new Error("invalid_draft_plan");
  return async (req, events) => {
    const reject = (result?: RunnerResult): RunnerResult => ({
      ...result, text: "", failure: result?.failure ?? {
        kind: "refused", runtime: req.backendLabel, source: "marker", message: "Draft verification did not pass",
      },
    });
    if (req.permission !== "read" || !req.untrustedNoTools || !req.outputSchema || req.signal?.aborted) return reject();
    let tool = false;
    let result = await runner(req, { ...events, onPartial() {}, onTool(...args) {
      tool = true;
      events.onTool?.(...args);
    } });
    if (result.failure || result.ownerControlTerminal !== "completed" || result.turnActionItems ||
        tool || req.signal?.aborted || result.text.length > 65536) return reject(result);
    try {
      const parsed = JSON.parse(result.text);
      if (!parsed || Array.isArray(parsed) || typeof parsed !== "object" || Object.keys(parsed).length !== fields.length ||
          fields.some(field => !Object.hasOwn(parsed, field) || typeof parsed[field] !== "string")) return reject(result);
      let draft: Readonly<Record<string,string>> = Object.freeze(parsed);
      const check = (value: typeof draft, phase: "check" | "repair" | "revision" | "final") => {
        req.signal?.throwIfAborted();
        const failures = plan.check(value);
        if (!Array.isArray(failures) || failures.some(field => !fields.includes(field))) throw new Error("invalid_draft_verdict");
        const failed = new Set(failures);
        plan.progress?.({phase, failed: [...failed]});
        req.signal?.throwIfAborted();
        return failed;
      };
      let pending = check(draft, "check");
      // Bound the search. Only a strict improvement preserving every passed check can be committed.
      for (const field of fields) {
        if (!pending.has(field)) continue;
        const edits = plan.alternatives(field, draft[field]);
        for (const edit of new Set(edits.slice(0, 4))) {
          if (typeof edit !== "string" || edit === draft[field] || edit.length > 1024) continue;
          const candidate = Object.freeze({ ...draft, [field]: edit });
          const failed = check(candidate, "repair");
          if (!failed.has(field) && [...failed].every(key => pending.has(key))) {
            draft = candidate;
            pending = failed;
            break;
          }
        }
      }
      if (pending.size && plan.revision) {
        // Re-evaluate the committed draft. The last failed proposal is not the committed state.
        const remaining = check(draft, "check");
        if (remaining.size !== pending.size || [...remaining].some(key => !pending.has(key))) return reject(result);
        const required = fields.filter(key => remaining.has(key));
        const prompt = plan.revision.prompt(draft, Object.freeze([...required]));
        if (!prompt.trim() || prompt.length > 16384 || req.signal?.aborted) return reject(result);
        const properties = Object.fromEntries(required.map(key => [key, { type: "string" }]));
        const first = result;
        // A thrown dispatch has unknown cost and delivery. Never retry or report partial usage.
        result = { text: "", ownerControlTerminal: "uncertain" };
        const next = await plan.revision.runner({
          systemPrompt: req.systemPrompt, userPrompt: prompt, history: [], locale: req.locale,
          backendLabel: req.backendLabel, model: req.model, signal: req.signal,
          permission: "read", untrustedNoTools: true, surfaceGate: "exclude",
          maxOutputTokens: req.maxOutputTokens,
          outputSchema: { name: "revision", schema: {
            type: "object", properties, required: [...required], additionalProperties: false,
          } },
        }, { onPartial() {}, onStatus() {}, onTool(...args) { tool = true; events.onTool?.(...args); } });
        const a = first.observedUsage, b = next.observedUsage;
        result = { ...next, tokens: first.tokens != null && next.tokens != null ? first.tokens + next.tokens : undefined,
          observedUsage: a && b ? {
            inputTokens: a.inputTokens + b.inputTokens, outputTokens: a.outputTokens + b.outputTokens,
            ...(a.cachedInputTokens != null && b.cachedInputTokens != null &&
              { cachedInputTokens: a.cachedInputTokens + b.cachedInputTokens }),
          } : undefined };
        if (next.failure || next.ownerControlTerminal !== "completed" || next.turnActionItems ||
            tool || req.signal?.aborted || next.text.length > 65536) return reject(result);
        const patch = JSON.parse(next.text);
        if (!patch || typeof patch !== "object" || Array.isArray(patch) || Object.keys(patch).length !== required.length ||
            required.some(key => !Object.hasOwn(patch, key) || typeof patch[key] !== "string" || patch[key].length > 1024)) {
          return reject(result);
        }
        draft = Object.freeze({ ...draft, ...patch });
        pending = check(draft, "revision");
      }
      if (pending.size || check(draft, "final").size) return reject(result);
      if (JSON.stringify(draft).length > 65536) return reject(result);
      return draft === parsed ? result : { ...result, text: JSON.stringify(draft) };
    } catch {
      return reject(result);
    }
  };
}

/** Proposals only for simple integer divisions by a positive constant. Never execute generated code.
 * Try both boundary directions. A trusted checker must still establish that an edit meets the contract. */
export function divisionBoundaryEdits(expression: string): string[] {
  if (expression.length > 128) return [];
  const match = /^\s*([A-Za-z_]\w*)\s*\/\/\s*([1-9]\d{0,8})\s*$/.exec(expression);
  if (!match || match[2] === "1") return [];
  const [, variable, divisor] = match;
  return [`(${variable} + ${Number(divisor) - 1}) // ${divisor}`, `(${variable} - 1) // ${divisor}`];
}
