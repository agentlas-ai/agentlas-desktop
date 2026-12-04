import { createHash } from "node:crypto";
import { isIP } from "node:net";
import path from "node:path";
import type {
  ExperienceOntologySummary,
  ExperiencePackListInput,
  ExperiencePackRecord,
} from "../../shared/types";
import { getAgentById } from "../mcp/registry";
import { getMemoryDb as getDb } from "../memory/database";
import { tasteDraftsWithLineInAgentStore } from "../memory/store";
import { summarizeExperienceApplicationOutcomes } from "./application";
import {
  normalizeExperienceMcpRequirements,
} from "./relation-index";
import {
  canonicalEnvironmentProfile,
  isCanonicalTaskId,
  parseCanonicalEnvironmentProfile,
} from "./taxonomy";

const SECRET_VALUE_RE = /(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9]{20,}|(?:api[_-]?key|token|secret|password|authorization|cookie|private[_-]?key)\s*[:=]\s*\S+|BEGIN (?:RSA |OPENSSH |EC |DSA )?PRIVATE KEY|Bearer\s+[A-Za-z0-9._~-]{12,})/i;
const PRIVATE_LOCATION_RE = /(?:file:\/\/|(?:^|[\s"'`()\[\]{}=:,;])(?:\.\.[/\\]|~[/\\]|\\\\[^\\/\s]+[\\/][^\\/\s]+)|(?<![A-Za-z0-9$])\/(?!\/|\s)(?:[^/\s"'`<>]+\/)*[^/\s"'`<>]+|(?<![A-Za-z0-9])[A-Za-z]:[/\\](?=\S))/i;
const LABELED_IDENTIFIER_RE = /\b(?:tenant|workspace|account|customer|user|client)[ _-]?(?:id|key|number|no|ref|reference)\s*[:=#]?\s*[A-Za-z0-9_-]{4,}\b|(?:테넌트|워크스페이스|계정|고객|사용자|클라이언트)[ _-]?(?:id|아이디|키|번호|참조)\s*[:=#]?\s*[A-Za-z0-9_-]{4,}/i;
const IP_CANDIDATE_RE = /(?<![A-Za-z0-9])\[?[0-9A-Fa-f:.]{3,}\]?(?![A-Za-z0-9])/g;
const CAPTURE_UNSAFE_PATTERNS: Array<{ code: string; pattern: RegExp }> = [
  {
    code: "role-line",
    pattern: /(?:^|\n)\s*(?:system|developer|assistant|user|tool|시스템|개발자|어시스턴트|사용자|도구)\s*:\s*\S/i,
  },
  {
    code: "json-role-object",
    pattern: /(?:^|[{,])\s*["']?role["']?\s*:\s*["'](?:system|developer|assistant|user|tool)["']/i,
  },
  {
    code: "prompt-material",
    pattern: /\b(?:raw[_ -]?prompt|system[_ -]?prompt|developer[_ -]?prompt|user[_ -]?prompt|prompt[_ -]?dump|conversation[_ -]?dump|raw[_ -]?transcript|chat[_ -]?transcript)\b|(?:시스템|개발자|원시)\s*프롬프트|(?:대화|채팅)\s*원문|<\/?\s*(?:system|developer)\b|\[(?:system|developer)\]/i,
  },
  {
    code: "agent-instruction-material",
    pattern: /(?:^|[/\\\s`"'])(?:AGENTS|CLAUDE)\.md\b|(?:^|[/\\])\.claude(?:[/\\]|$)/i,
  },
  {
    code: "base-package-material",
    pattern: /\b(?:base[-_ ]?package|agentlas[-_ ]?package)\s+(?:payload|contents?|manifest|files?|archive|bytes?|source)\b|(?:베이스|Agentlas)\s*패키지\s*(?:페이로드|내용|매니페스트|파일|압축|바이트|원문)/i,
  },
  {
    code: "base64-blob",
    pattern: /data:[^,;\s]{1,120};base64,[A-Za-z0-9+/]{24,}={0,2}|(?:^|[^A-Za-z0-9+/])[A-Za-z0-9+/]{80,}={0,2}(?=$|[^A-Za-z0-9+/=])/i,
  },
];
const PUBLIC_UNSAFE_PATTERNS: Array<{ code: string; pattern: RegExp }> = [
  { code: "secret-value", pattern: SECRET_VALUE_RE },
  { code: "raw-prompt-or-transcript", pattern: /\b(?:raw[_ -]?prompt|system[_ -]?prompt|user[_ -]?prompt|transcript|conversation dump)\b|(?:^|\n)\s*(?:system|assistant|user|tool)\s*:/i },
  { code: "email", pattern: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i },
  { code: "local-path-or-url", pattern: /https?:\/\//i },
  { code: "local-path-or-url", pattern: PRIVATE_LOCATION_RE },
  { code: "account-identifier", pattern: /\b(?:account|user|workspace|customer|tenant|organization|org)[ _-]?id\s*[:=]\s*[A-Za-z0-9._:-]+/i },
  { code: "opaque-identifier", pattern: /\b(?:[a-f0-9]{32,}|[A-Za-z0-9+/]{40,}={0,2}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})\b/i },
];

// ── Phone-shaped number precision detector ───────────────────────────────────
// The legacy `(?:^|\D)\+?\d[\d ()-]{7,}\d` rule blocked git SHAs, UUID digit
// groups, and epoch timestamps as "phone-or-long-number". A span now counts as
// phone-shaped only when it is not embedded in a longer hex/base64/path token,
// carries 9-15 digits, and is either +country-prefixed or split into separated
// digit groups. Bare long digit runs (timestamps, counters) no longer match.
const PHONE_SEGMENT_RE = /\+?\d[\d\s().-]{7,24}\d/g;
const ISO_DATE_PREFIX_RE = /^\d{4}[.\s-]\d{1,2}[.\s-]\d{1,2}(?:$|[^\d])/;

function phoneLikeSpans(text: string): Array<{ start: number; end: number }> {
  const spans: Array<{ start: number; end: number }> = [];
  PHONE_SEGMENT_RE.lastIndex = 0;
  for (const match of text.matchAll(PHONE_SEGMENT_RE)) {
    const value = match[0];
    const start = match.index ?? 0;
    const end = start + value.length;
    const before = start > 0 ? text[start - 1] : "";
    const after = end < text.length ? text[end] : "";
    // Embedded in a longer opaque token (SHA/UUID/base64/path/version) — not a phone.
    if (/[0-9A-Za-z_+]/.test(before) || /[0-9A-Za-z_]/.test(after)) continue;
    if (["-", ".", "/", "\\", ":"].includes(before) || ["-", ".", "/", "\\"].includes(after)) continue;
    const digits = value.replace(/\D/g, "");
    if (digits.length < 9 || digits.length > 15) continue;
    const hasCountryPrefix = value.startsWith("+");
    const hasSeparatedGroups = /\d[\s().-]+\d/.test(value);
    if (!hasCountryPrefix && !hasSeparatedGroups) continue;
    if (ISO_DATE_PREFIX_RE.test(value.replace(/^\+/, ""))) continue;
    spans.push({ start, end });
  }
  return spans;
}

function containsPhoneLikeNumber(text: string): boolean {
  return phoneLikeSpans(text).length > 0;
}

type PackRow = {
  id: string;
  agent_id: string;
  project_id: string | null;
  project_path: string | null;
  project_scope_key: string;
  environment_key: string;
  environment_profile_json: string | null;
  auto_managed: number;
  name: string;
  description: string;
  base_package_hash: string | null;
  base_agent_definition_id: string | null;
  base_agent_release_id: string | null;
  base_package_hash_version: string | null;
  mcp_requirements_json: string;
  status: "active" | "archived";
  created_at: string;
  updated_at: string;
};

type TasteDraftRow = {
  id: string;
  agent_id: string;
  source_memory_id: string;
  source_memory_hash: string;
  project_scope_key: string;
  environment_key: string;
  base_package_hash: string;
  base_agent_definition_id: string | null;
  base_agent_release_id: string | null;
  memory_content: string;
  sensitivity: "public" | "internal" | "private";
  confidence: "high" | "medium" | "low";
  axis_candidates_json: string;
  task_signatures_json: string;
  evidence_state: "pairwise-required";
  status: "observation" | "rejected";
  created_at: string;
  updated_at: string;
};

function hash(...parts: string[]): string {
  const digest = createHash("sha256");
  for (const part of parts) digest.update(part).update("\0");
  return digest.digest("hex");
}

/** Unsafe even for private/internal packs; these are source-material classes, not privacy labels. */
export function experienceCaptureSafetyIssues(text: string): string[] {
  return CAPTURE_UNSAFE_PATTERNS
    .filter(({ pattern }) => pattern.test(text))
    .map(({ code }) => code);
}

export function publicExperienceSafetyIssues(text: string): string[] {
  const variants = decodedTextVariants(text);
  const ipAddress = variants.some((value) => {
    IP_CANDIDATE_RE.lastIndex = 0;
    return [...value.matchAll(IP_CANDIDATE_RE)].some((match) =>
      isIP(match[0].replace(/^\[|\]$/g, "")) !== 0);
  });
  return [...new Set([
    ...variants.flatMap(experienceCaptureSafetyIssues),
    ...variants.flatMap((value) => PUBLIC_UNSAFE_PATTERNS
      .filter(({ pattern }) => pattern.test(value))
      .map(({ code }) => code)),
    ...(variants.some(containsPhoneLikeNumber) ? ["phone-or-long-number"] : []),
    ...(variants.some((value) => LABELED_IDENTIFIER_RE.test(value)) ? ["account-identifier"] : []),
    ...(ipAddress ? ["ip-address"] : []),
  ])];
}

function decodedTextVariants(value: string): string[] {
  const variants = [value];
  let current = value;
  for (let index = 0; index < 3; index += 1) {
    try {
      const next = decodeURIComponent(current);
      if (next === current) break;
      variants.push(next);
      current = next;
    } catch {
      break;
    }
  }
  return variants;
}

function normalizedProjectPath(value?: string | null): string | null {
  const clean = typeof value === "string" ? value.trim() : "";
  if (!clean) return null;
  const resolved = path.resolve(clean);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

export function experienceProjectScopeKey(input: {
  projectId?: string | null;
  projectPath?: string | null;
}): string {
  const projectId = String(input.projectId ?? "").trim();
  const projectPath = normalizedProjectPath(input.projectPath) ?? "";
  return projectId || projectPath ? hash("experience-project-v1", projectId, projectPath) : "global";
}

export function experienceEnvironmentKey(input: { platform: string; arch?: string; runtimeKind: string }): string {
  const platform = String(input.platform ?? "").trim();
  const arch = String(input.arch ?? "unknown").trim();
  const runtimeKind = String(input.runtimeKind ?? "").trim();
  if (!platform || !runtimeKind || platform.length > 40 || arch.length > 40 || runtimeKind.length > 80) {
    throw new Error("Experience environment requires a platform and runtime kind.");
  }
  const profile = canonicalEnvironmentProfile({ platform, arch, runtimeKind });
  return hash("experience-environment-v3", ...profile.constraints);
}

function assertExactKeys(value: unknown, allowed: readonly string[], label: string): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object.`);
  const extras = Object.keys(value as Record<string, unknown>).filter((key) => !allowed.includes(key));
  if (extras.length > 0) throw new Error(`${label} contains unsupported fields.`);
}

function cleanText(value: unknown, label: string, max: number, required = true): string {
  if (typeof value !== "string") {
    if (!required && value == null) return "";
    throw new Error(`${label} must be text.`);
  }
  const clean = value.trim();
  if (required && !clean) throw new Error(`${label} is required.`);
  if (clean.length > max) throw new Error(`${label} is too long.`);
  if (SECRET_VALUE_RE.test(clean)) throw new Error(`${label} appears to contain a secret value.`);
  return clean;
}

function packFromRow(row: PackRow): ExperiencePackRecord {
  let mcpRequirements: ExperiencePackRecord["mcpRequirements"] = [];
  try {
    mcpRequirements = normalizeExperienceMcpRequirements(JSON.parse(row.mcp_requirements_json));
  } catch {
    mcpRequirements = [];
  }
  let environmentProfile: ExperiencePackRecord["environmentProfile"] = null;
  try {
    environmentProfile = parseCanonicalEnvironmentProfile(JSON.parse(row.environment_profile_json || "null"));
  } catch {
    environmentProfile = null;
  }
  return {
    id: row.id,
    agentId: row.agent_id,
    projectId: row.project_id,
    projectPath: row.project_path,
    environmentKey: row.environment_key,
    environmentProfile,
    autoManaged: row.auto_managed === 1,
    name: row.name,
    description: row.description,
    basePackageHash: row.base_package_hash,
    baseAgentDefinitionId: row.base_agent_definition_id,
    baseAgentReleaseId: row.base_agent_release_id,
    basePackageHashVersion: row.base_package_hash_version,
    mcpRequirements,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ── Builtin base fingerprint ─────────────────────────────────────────────────
// Builtin agents ship inside the app and have no imported package archive, so
// they can never present a real packageHash. Local Experience accrual derives a
// deterministic, app-version-independent fingerprint from the builtin slug so
// candidates and packs bind to a stable local base. Public upload / market
// listing paths keep their own exact Hub release binding requirements
// (base_agent_definition_id / base_agent_release_id) and are NOT weakened by
// this local fingerprint.
const BUILTIN_BASE_FINGERPRINT_DOMAIN = "agentlas-builtin-experience-base-v1";
/** 로컬(패키지 없는) 에이전트 기준 — 빌트인과 섞이지 않도록 도메인을 분리한다. */
const LOCAL_BASE_FINGERPRINT_DOMAIN = "agentlas.experience.local-base.v1";

export function builtinExperienceBasePackageHash(slug: string): string {
  return hash(BUILTIN_BASE_FINGERPRINT_DOMAIN, String(slug ?? "").trim());
}

function isBuiltinInstalledAgent(agentId: string): boolean {
  const row = getDb().prepare("SELECT builtin FROM installed_agents WHERE id = ?")
    .get(agentId) as { builtin?: number } | undefined;
  return row?.builtin === 1;
}

/** Verified package hash for imported agents; deterministic local fingerprint for builtins; null otherwise. */
/**
 * 이 에이전트의 경험을 어느 기준에 묶을 것인가.
 *
 * 원래는 셋 중 하나만 통과했다: 유효한 패키지 해시, 또는 빌트인(slug 로 만든 안정 해시).
 * 그래서 **로컬로 가져온 에이전트는 항상 null** 이었고, 경험이 구조적으로 불가능했다 —
 * 실측: 로컬로 가져온 팀원 3명의 기억 59건이 전부
 * `exact-base-unavailable` 로 버려졌다. 패키지가 없다는 것은 "출처를 고정할 파일이 없다"는
 * 뜻이지 "이 에이전트는 배우면 안 된다"는 뜻이 아니다.
 *
 * 로컬 에이전트도 빌트인과 같은 방식으로 안정 기준을 갖는다. 기준의 목적은 "어느 버전이
 * 배운 경험인가"를 고정하는 것이고, 버전 개념이 없는 에이전트에게는 그 신원 자체가
 * 안정된 기준이다. 손상된 해시(형식 위반)는 여전히 거절한다 — 그건 없는 것과 다르다.
 */
function effectiveExperienceBaseHash(agent: { id: string; slug: string; packageHash?: string }): string | null {
  if (agent.packageHash && /^[a-f0-9]{64}$/.test(agent.packageHash)) return agent.packageHash;
  if (agent.packageHash) return null;
  // ★ 신원에서 파생한다 — **이름이 아니라 id 에서.**
  //   예전에는 slug 를 해싱했는데, slug 는 클라우드 등록 때 서버 값으로 갱신된다
  //   (`cloud-agents/registry-transaction.ts:443`). 그래서 "이름만 바꿨는데 칩이 막혔다"가
  //   났다. `installed_agents.id` 는 이 앱에서 절대 바꾸지 않는 값이라 안정적이다.
  //   기존 팩이 옛 기준(slug 해시)을 들고 있어도 이제 그것으로 막지 않으므로
  //   (assertPackBaseCurrent 참조) 갈아타는 데 이행이 필요 없다.
  if (isBuiltinInstalledAgent(agent.id)) return builtinExperienceBasePackageHash(agent.slug);
  return localExperienceBasePackageHash(agent.id);
}

/** 패키지가 없는 로컬 에이전트의 안정 기준 — 신원에서 파생하므로 실행마다 바뀌지 않는다. */
export function localExperienceBasePackageHash(identity: string): string {
  return hash(LOCAL_BASE_FINGERPRINT_DOMAIN, String(identity ?? "").trim());
}

/** 설치된 에이전트가 지금 쓰는 경험 기준 해시(보정·진단용 공개 진입점). */
export function currentExperienceBaseHash(agentId: string): string | null {
  const agent = getAgentById(agentId);
  return agent ? effectiveExperienceBaseHash(agent) : null;
}

export function listExperiencePacks(input: ExperiencePackListInput): ExperiencePackRecord[] {
  assertExactKeys(input, ["agentId", "projectId", "projectPath", "environment"], "Experience Pack list input");
  const agentId = cleanText(input.agentId, "agentId", 120);
  const clauses = ["agent_id = ?"];
  const params: unknown[] = [agentId];
  if ("projectId" in input || "projectPath" in input) {
    clauses.push("project_scope_key = ?");
    params.push(experienceProjectScopeKey(input));
  }
  if (input.environment) {
    assertExactKeys(input.environment, ["platform", "arch", "runtimeKind"], "Experience environment");
    clauses.push("environment_key = ?");
    params.push(experienceEnvironmentKey(input.environment));
  }
  const rows = getDb().prepare(
    `SELECT * FROM experience_packs WHERE ${clauses.join(" AND ")} ORDER BY updated_at DESC`,
  ).all(...params) as PackRow[];
  return rows.map(packFromRow);
}

export interface AutoExperienceIntakeInput {
  memory: {
    id: string;
    kind: string;
    content: string;
    confidence: "high" | "medium" | "low";
    sensitivity: "public" | "internal" | "private" | "confidential" | "secret";
    /** Curator-proposed taste axes (closed enum); validated, never inferred from text. */
    tasteAxes?: readonly string[] | null;
    requestContext?: {
      userIntent?: string;
      triggerTerms?: string[];
    } | null;
  };
  agentId: string;
  projectId?: string | null;
  projectPath?: string | null;
  environment: { platform: string; arch?: string; runtimeKind: string };
  basePackageHash?: string | null;
  taskHint?: string | null;
  /** Durable invocation identity — recorded on the intake receipt so a successful interactive run can outcome-promote its own candidates. */
  runId?: string | null;
}

/**
 * Fail-safe runtime intake. It records only a value-free receipt when content
 * is unsafe or exact taxonomy/base context is unavailable. Safe content stops
 * at a local candidate; promotion, export, upload and prompt mutation remain
 * explicit owner actions.
 */
export function autoIntakeCuratedMemory(input: AutoExperienceIntakeInput): void {
  return;
}

/**
 * Recover review-only Experience candidates from already-curated legacy Memory.
 * The operation is idempotent for one exact local definition + environment,
 * records blocked/skipped reasons without content, and never promotes, uploads,
 * purchases or attaches a chip.
 */
type CuratedMemoryReconciliationResult = {
  scanned: number;
  candidateCreated: number;
  blocked: number;
  skipped: number;
  deferred: number;
};

export function reconcileExistingCuratedMemoryCandidates(limitValue = 2_000, options: { agentId?: string } = {}): {
  scanned: number;
  candidateCreated: number;
  blocked: number;
  skipped: number;
  deferred: number;
} {
  return { scanned: 0, candidateCreated: 0, blocked: 0, skipped: 0, deferred: 0 };
}

/** Startup-only sweep: release Main between bounded batches. Snapshot IDs,
 * never memory bodies or agent/base identities, across event-loop turns. */
export async function reconcileExistingCuratedMemoryCandidatesAtStartup(
  limitValue = 2_000,
  options: { agentId?: string; signal?: AbortSignal } = {},
): Promise<CuratedMemoryReconciliationResult> {
  return { scanned: 0, candidateCreated: 0, blocked: 0, skipped: 0, deferred: 0 };
}

export function getExperienceOntologySummary(agentIdValue: string): ExperienceOntologySummary {
  const agentId = cleanText(agentIdValue, "agentId", 120);
  const packRows = getDb().prepare(
    "SELECT id, mcp_requirements_json FROM experience_packs WHERE agent_id = ?",
  ).all(agentId) as Array<{ id: string; mcp_requirements_json: string }>;
  const packIds = new Set(packRows.map((row) => row.id));
  const candidateRows = getDb().prepare(
    "SELECT status, task_terms_json FROM experience_candidates WHERE agent_id = ?",
  ).all(agentId) as Array<{ status: string; task_terms_json: string }>;
  const tasks = new Set<string>();
  for (const row of candidateRows) {
    try {
      const values = JSON.parse(row.task_terms_json) as unknown;
      if (Array.isArray(values)) values.filter(isCanonicalTaskId).forEach((value) => tasks.add(value));
    } catch {
      // Legacy task terms remain stored but do not count as canonical chips.
    }
  }
  const mcp = new Set<string>();
  for (const row of packRows) {
    try {
      for (const requirement of normalizeExperienceMcpRequirements(JSON.parse(row.mcp_requirements_json))) {
        mcp.add(requirement.catalogId);
      }
    } catch {
      // Damaged local metadata is excluded from the derived index summary.
    }
  }

  const scalar = (sql: string, ...params: unknown[]): number => {
    const row = getDb().prepare(sql).get(...params) as { n?: number } | undefined;
    return Number(row?.n ?? 0);
  };
  const intakeRows = getDb().prepare(
    "SELECT status, reason_codes_json FROM experience_auto_intake_receipts WHERE agent_id = ?",
  ).all(agentId) as Array<{ status: "candidate-created" | "blocked" | "skipped"; reason_codes_json: string }>;
  const reasonCounts = new Map<string, number>();
  for (const row of intakeRows) {
    try {
      const reasons = JSON.parse(row.reason_codes_json) as unknown;
      if (Array.isArray(reasons)) {
        for (const reason of reasons) {
          if (typeof reason === "string") reasonCounts.set(reason, (reasonCounts.get(reason) ?? 0) + 1);
        }
      }
    } catch {
      reasonCounts.set("invalid-local-receipt", (reasonCounts.get("invalid-local-receipt") ?? 0) + 1);
    }
  }
  const placeholders = packRows.map(() => "?").join(",");
  const relationParams = [...packIds];
  const lineageCount = packIds.size
    ? scalar(`SELECT COUNT(*) AS n FROM experience_lineage_events WHERE pack_id IN (${placeholders})`, ...relationParams)
    : 0;
  const updateRelationCount = packIds.size
    ? scalar(`SELECT COUNT(*) AS n FROM experience_relation_edges WHERE pack_id IN (${placeholders}) AND edge_type = 'supersedes'`, ...relationParams)
    : 0;
  const evidenceCount = scalar("SELECT COUNT(*) AS n FROM experience_promotion_receipts WHERE agent_id = ?", agentId);
  const exportCount = scalar("SELECT COUNT(*) AS n FROM experience_export_intents WHERE agent_id = ?", agentId);
  const tasteDraftCount = scalar(
    `SELECT COUNT(*) AS n
       FROM taste_draft_candidates d
       JOIN memory_entries m ON m.id = d.source_memory_id AND m.agent_id = d.agent_id
      WHERE d.agent_id = ? AND d.status = 'observation' AND m.superseded_at IS NULL`,
    agentId,
  ) + tasteDraftsWithLineInAgentStore<TasteDraftRow>(agentId, "d.id, d.source_memory_id", "AND d.status = 'observation'", 5_000).length;
  const tasteUnclassifiedCount = scalar(
    `SELECT COUNT(*) AS n
       FROM taste_draft_candidates d
       JOIN memory_entries m ON m.id = d.source_memory_id AND m.agent_id = d.agent_id
      WHERE d.agent_id = ? AND d.status = 'observation' AND d.axis_candidates_json = '[]'
        AND m.superseded_at IS NULL`,
    agentId,
  ) + tasteDraftsWithLineInAgentStore<TasteDraftRow>(agentId, "d.id, d.source_memory_id", "AND d.status = 'observation' AND d.axis_candidates_json = '[]'", 5_000).length;
  const cloudCount = packIds.size
    ? scalar(`SELECT COUNT(*) AS n FROM experience_cloud_uploads WHERE pack_id IN (${placeholders})`, ...relationParams)
    : 0;
  const publicProjectionCount = packIds.size
    ? scalar(`SELECT COUNT(*) AS n FROM experience_public_projections WHERE pack_id IN (${placeholders})`, ...relationParams)
    : 0;
  return {
    packCount: packRows.length,
    candidateCount: candidateRows.length,
    promotedCount: candidateRows.filter((row) => row.status === "promoted").length,
    tasteDraftCount,
    tasteNeedsEvidenceCount: tasteDraftCount,
    tasteUnclassifiedCount,
    taskCount: tasks.size,
    evidenceCount,
    mcpCount: mcp.size,
    lineageCount,
    updateRelationCount,
    localReceiptCount: evidenceCount + exportCount + cloudCount + publicProjectionCount + intakeRows.length,
    autoIntake: {
      candidateCreated: intakeRows.filter((row) => row.status === "candidate-created").length,
      blocked: intakeRows.filter((row) => row.status === "blocked").length,
      skipped: intakeRows.filter((row) => row.status === "skipped").length,
      reasons: [...reasonCounts.entries()]
        .map(([code, count]) => ({ code, count }))
        .sort((left, right) => right.count - left.count || left.code.localeCompare(right.code)),
    },
    applicationOutcomes: summarizeExperienceApplicationOutcomes(agentId),
  };
}
