// The model-backed advisor of the first-run chat's CLI repair loop. One-shot, read-only, no tools:
// the model only chooses ids from the closed catalog in shared/cli-repair.ts. Main validates the input, builds the prompt
// (shared/cli-repair.ts buildAdvisorPrompt: classified failure, OS, redacted log tail, no personal data), and returns only
// a re-serialised, catalog-checked plan, never the model's raw text.
//
// Order of who answers (the user pays nothing during onboarding):
//   1. Agentlas serving, Light tier. Light carries the hidden weekly free allowance (serving-weekly-free.ts), so a call
//      here costs the user no credits. Used only when the account is signed in (detect lists the "agentlas" runtime).
//   2. A locally signed-in CLI the detect step found (claude-code, antigravity, grok, kimi; codex last), pinned exactly,
//      requireNoTools. Used when Light is unavailable or refuses.
//   3. Neither: ok=false and the renderer falls back to its rule-based advisor.
import { callConnectedModelDetailed } from "../system-agents/judgment";
import { detectRuntimes } from "./detect";
import {
  actionsFor,
  buildAdvisorPrompt,
  parseAdvisorReply,
  type InstallDiagnostics,
  type RepairActionId,
  type RepairOs,
  type RepairStage,
} from "../../shared/cli-repair";
import type { RuntimeSelection, RuntimeStatus } from "../../shared/types";

export type CliRepairAdviceResult =
  | { ok: true; reply: string; via: string }
  | { ok: false; reason: "invalid_input" | "rate_limited" | "no_runtime" | "no_plan" };

const CLI_ORDER = ["claude-code", "antigravity", "grok", "kimi", "codex"] as const;
const LIGHT: RuntimeSelection = { kind: "agentlas", backend: "agentlas", source: "agentlas:serving", model: "agentlas-light" };
const OS = new Set<RepairOs>(["darwin", "win32", "linux", "unknown"]);
const CALL_TIMEOUT_MS = 45_000;
/** At most this many advice calls per hour per app run: a repair loop is 2 rounds, so this is a hard stop on loops. */
const MAX_CALLS_PER_HOUR = 12;
const recent: number[] = [];

function str(value: unknown, max: number): string | null {
  return typeof value === "string" ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ").slice(0, max) : null;
}

/** Strict shape check: only these fields, bounded. Anything else is dropped. */
export function readAdviceInput(raw: unknown): { diag: InstallDiagnostics; locale: "ko" | "en"; attempted: RepairActionId[] } | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  const stage = value.stage === "install" || value.stage === "login" ? (value.stage as RepairStage) : null;
  const cli = str(value.cli, 40);
  const os = typeof value.os === "string" && OS.has(value.os as RepairOs) ? (value.os as RepairOs) : "unknown";
  if (!stage || !cli) return null;
  const reasonCode = str(value.reasonCode, 48);
  const log = Array.isArray(value.log) ? value.log.slice(-40).map((line) => str(line, 300)).filter((line): line is string => line !== null) : [];
  const known = new Set<string>(actionsFor(stage));
  const attempted = Array.isArray(value.attempted) ? value.attempted.filter((id): id is RepairActionId => typeof id === "string" && known.has(id)) : [];
  return {
    diag: { stage, cli, os, reasonCode: reasonCode && /^[A-Za-z0-9_.:-]*$/.test(reasonCode) ? reasonCode : null, message: str(value.message, 400), log },
    locale: value.locale === "ko" ? "ko" : "en",
    attempted,
  };
}

function pinFor(row: RuntimeStatus): RuntimeSelection {
  return { kind: row.kind, backend: row.backend, source: row.source };
}

export async function adviseCliRepair(raw: unknown): Promise<CliRepairAdviceResult> {
  const input = readAdviceInput(raw);
  if (!input) return { ok: false, reason: "invalid_input" };
  const now = Date.now();
  while (recent.length > 0 && now - recent[0] > 3_600_000) recent.shift();
  if (recent.length >= MAX_CALLS_PER_HOUR) return { ok: false, reason: "rate_limited" };
  recent.push(now);
  let rows: RuntimeStatus[] = [];
  try { rows = await detectRuntimes(); } catch { rows = []; }
  const candidates: Array<{ via: string; selection: RuntimeSelection }> = [];
  if (rows.some((row) => row.kind === "agentlas")) candidates.push({ via: "agentlas-light", selection: LIGHT });
  for (const kind of CLI_ORDER) {
    const row = rows.find((candidate) => candidate.kind === kind);
    // A CLI that needs sign-in is not a candidate; the person's own signed-in tool answers, nothing else.
    if (row && !row.signInRequired) candidates.push({ via: kind, selection: pinFor(row) });
  }
  if (candidates.length === 0) return { ok: false, reason: "no_runtime" };
  const prompt = buildAdvisorPrompt(input.diag, input.locale, input.attempted);
  for (const candidate of candidates) {
    let text: string | null = null;
    try {
      ({ text } = await callConnectedModelDetailed({
        ledger: { role: "repair", phase: "cli-repair-advice" },
        systemPrompt: "You are a careful installer-repair assistant. Reply with the single JSON object that the user message asks for, and nothing else.",
        input: prompt,
        timeoutMs: CALL_TIMEOUT_MS,
        locale: input.locale,
        runtimeSelection: candidate.selection,
        requireNoTools: true,
      }));
    } catch { text = null; }
    const plan = text ? parseAdvisorReply(text, input.diag.stage, input.attempted) : null;
    if (plan) return { ok: true, via: candidate.via, reply: JSON.stringify({ explain: plan.explain, steps: plan.steps }) };
  }
  return { ok: false, reason: "no_plan" };
}
