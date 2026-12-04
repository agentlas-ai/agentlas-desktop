// Toolchain — shared pure rules (no Electron, no store).
//
// A Toolchain is an MCP-shaped deterministic tool for an app or web page the agents used to operate by hand
// (owner definition, 2026-10-20): Blender with no MCP gets its own tool; a page posted by looking at it every
// time gets a tool that follows the page's structure, and the tool is repaired when the page changes and
// calls start failing. A Graph is a different thing — recurring work that orchestrates AIs or runs on a
// schedule — and is never a Toolchain.
//
// What lives here: the runtime-independent tool vocabulary repeat detection reads, the fresh-session
// cold-start rule, the search acceptance rule, and the per-Toolchain report ledger shape.
// Nothing here writes anything. Callers own persistence and side effects.

import type { ToolchainAssetsApi } from "./toolchain-asset";

// ── Runtime-independent tool vocabulary ──────────────────────────────────────

// ── Shell reads ──────────────────────────────────────────────────────────────

// ── Fresh-session cold start ─────────────────────────────────────────────────

/** A fresh session, given only the task and the catalog, must find, choose and fill the Toolchain. */
export interface ToolchainColdStartResult {
  at: string;
  positives: number;
  /** Positives where search returned this Toolchain at all (search recall, before the model chooses). */
  positiveFound?: number;
  positiveSelected: number;
  positiveBound: number;
  negatives: number;
  negativeSelected: number;
  passed: boolean;
  model: string | null;
  /** Every probe, so a failure says where it failed: search, choice, or input binding. */
  cases?: Array<{ kind: "positive" | "negative"; task: string; found: boolean; selected: boolean; bound: boolean }>;
}

export const COLD_START_POLICY = { minSelectionAndBinding: 0.9, maxNegativeSelections: 0, maxCallable: 30, searchLimit: 5 } as const;

export function coldStartPassed(result: ToolchainColdStartResult): boolean {
  if (result.positives <= 0 || result.negatives <= 0) return false;
  return result.positiveSelected / result.positives >= COLD_START_POLICY.minSelectionAndBinding
    && result.positiveBound / result.positives >= COLD_START_POLICY.minSelectionAndBinding
    && result.negativeSelected <= COLD_START_POLICY.maxNegativeSelections;
}

// ── Search acceptance ────────────────────────────────────────────────────────
//
// Ranking itself is the product's one hybrid ranker (electron/memory/local-embedding
// rankHybridLocal: multilingual model2vec + lexical, thresholds already calibrated
// for Korean). This is only the acceptance rule on its measurements, so it can be
// tested without a model. Search is for recall — the caller (an agent, or the
// cold-start selector) reads when_not_to_use and decides. Below both floors nothing returns:
// the empty answer is the honest one (the design plugin was attached to 370 runs
// by a keyword fallback and used by 3).

export interface ToolchainSearchMeasurement {
  id: string;
  score: number;
  lexicalScore: number;
  /** The ranker's own semantic gate (model-specific floor and relative floor). */
  semanticEligible: boolean;
}

export interface ToolchainSearchHit {
  id: string;
  score: number;
}

export const SEARCH_POLICY = { lexicalFloor: 0.2 } as const;

export function acceptToolchainHits(measured: ToolchainSearchMeasurement[], limit: number = COLD_START_POLICY.searchLimit): ToolchainSearchHit[] {
  return measured
    // Exclusions are not scored here. A first version dropped a hit when the task
    // matched when_not_to_use "better" — comparing scores across two rankings, so an
    // English request overlapping boilerplate words ("the", "output") lost a correct
    // match (cold-start: 0/5 found). The contract carries when_not_to_use and the
    // caller decides; in real cold-start tests that caller made 0 wrong picks.
    .filter((entry) => entry.semanticEligible || entry.lexicalScore >= SEARCH_POLICY.lexicalFloor)
    .sort((left, right) => right.score - left.score || left.id.localeCompare(right.id))
    .slice(0, Math.max(1, Math.min(limit, COLD_START_POLICY.searchLimit)))
    .map(({ id, score }) => ({ id, score }));
}

// ── Per-Toolchain ledger (meta document) ─────────────────────────────────────

/** One small document per Toolchain (key `asset:<id>`): caller reports, repairs and search exposure. */
export interface ToolchainLedgerState {
  schemaVersion: "agentlas.toolchain-state.v1";
  /** The ledger key. The field name is kept so documents already stored keep parsing. */
  automationId: string;
  /** Compare-and-set counter; every write must present the revision it read. */
  revision: number;
  /** Problems callers reported (toolchain_report): the event that travels up to whoever made it. Newest last. */
  reports?: ToolchainReport[];
  /** Repairs its making conversation applied (repair budget). Newest last. */
  repairs?: Array<{ at: string; chatId: string }>;
}

/**
 * A caller's "this call was wrong for this input" (result → repair loop). A caller never
 * repairs a Toolchain it did not make; it reports, and the conversation that made it decides.
 */
export interface ToolchainReport {
  id: string;
  at: string;
  /** The conversation (Work task or One's) that ran it and reported. */
  reporterChatId: string;
  /** The exact call the report is about. */
  eventId: string;
  problem: string;
  expected: string | null;
  /** open until a repair changes the definition or the owner dismisses it. */
  state: "open" | "repaired" | "dismissed";
  settledAt?: string;
}

export const TOOLCHAIN_REPORT_POLICY = {
  /** Open reports kept per Toolchain; more are refused until the maker acts (no flood upward). */
  maxOpen: 5,
  /** Reports kept in total, newest last. */
  keep: 20,
  /** Repairs by its making conversation per 24 h without the owner speaking there. */
  repairBudget: 3,
} as const;

export function emptyToolchainLedger(key: string): ToolchainLedgerState {
  return { schemaVersion: "agentlas.toolchain-state.v1", automationId: key, revision: 0 };
}

export type ToolchainsApi = ToolchainAssetsApi;
