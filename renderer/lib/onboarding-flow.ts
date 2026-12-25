/*
 * First-run onboarding chat: the deterministic script (no model, no credits).
 *
 * "Onboarding agent" = this file: steps, transitions, the exact copy per step in ko and en, free-text -> choice
 * matching, resume mapping, and the pure formatters the chat UI prints. Nothing here calls a model or an IPC; the UI
 * (components/onboarding/OnboardingChat.tsx) owns the side effects. It imports nothing so node can run it directly
 * (scripts/onboarding-flow-test.ts).
 */

import { FIRST_RUN_NAME_SUGGESTIONS } from "./first-run-copy";
import { ONE_NAME_SERVER_MAX, nameFitsServer, nameSaveAllowed, serverNameOf } from "../../shared/one-agent-name";
import type { AgentMailOffer } from "../../shared/agent-mail-offer";
import type { ModelDiscoverySummary } from "../../shared/model-discovery";
import { engineConnection } from "../../shared/runtime-connection";
import type { RuntimeAuthState } from "../../shared/runtime-connect";

export type Locale = "ko" | "en";

// ── Steps and persistence ─────────────────────────────────────────────────────────────────────────────────────────────

export type StepId = "greeting" | "plan" | "name" | "browser" | "connect" | "preferences" | "import" | "mailbox" | "tools" | "done";
/** First launch: one chat from hello to the One home. "plan" is the one-time first-run paywall, right after hello as it was before the chat. */
export const STEP_ORDER: readonly StepId[] = ["greeting", "plan", "name", "browser", "connect", "preferences", "import", "mailbox", "tools", "done"];
/** The Work "처음 사용 안내" pill once first-run is finished: only the parts that stay useful. */
export const WORK_PLAN: readonly StepId[] = ["import", "tools", "done"];

/** lib/first-run-state.ts receipts (FirstRunStep) -> the chat step that settles them. */
export const FIRST_RUN_STEP_TO_CHAT = { name: "name", browser: "browser", ai: "connect", preferences: "preferences", mailbox: "mailbox" } as const;
/** "plan" is settled by its own once-per-account record (shared/billing-paywall), not by this list or a first-run receipt. */
/** Chat steps that have no receipt in the first-run record; the chat keeps its own small note for them. */
export const CHAT_ONLY_STEPS: readonly StepId[] = ["import", "tools"];

/** Same keys as the old Work tour: anyone who finished it is never shown this again. */
export const STORAGE_KEY = "agentlas.work.firstRunOnboarding.v3";
export const PHASE_KEY = "agentlas.work.firstRunOnboarding.v3.phase";
/** Folder keys already imported, so a second run does not copy the same sessions twice. */
export const IMPORTED_KEY = "agentlas.work.firstRunOnboarding.v3.imported";

export function nextStep(step: StepId, plan: readonly StepId[] = STEP_ORDER): StepId {
  const index = plan.indexOf(step);
  if (index < 0) return "done";
  return plan[Math.min(plan.length - 1, index + 1)];
}

/** Resume rule (same as first-run-state resumeStep): the first step of the plan with no receipt. "done" when all are settled. */
export function firstPendingStep(plan: readonly StepId[], settled: ReadonlySet<StepId>): StepId {
  for (const step of plan) {
    if (step === "done") return "done";
    if (!settled.has(step)) return step;
  }
  return "done";
}

/** Where a saved phase resumes. The old tour's "credentials" / "plugins" both meant "optional tools". */
export function stepFromPhase(phase: string | null | undefined): StepId {
  switch (phase) {
    case "chat:plan": return "plan";
    case "chat:connect": return "connect";
    case "chat:import": return "import";
    case "chat:tools":
    case "plugins":
    case "credentials": return "tools";
    default: return "greeting";
  }
}

/** What to save when a step starts. `plugins` for tools keeps the old component able to resume there too. */
export function phaseForStep(step: StepId): string | null {
  switch (step) {
    case "plan": return "chat:plan";
    case "connect": return "chat:connect";
    case "import": return "chat:import";
    case "tools": return "plugins";
    default: return null;
  }
}

// ── Choices and free-text matching ────────────────────────────────────────────────────────────────────────────────────

export interface ChoiceDef {
  id: string;
  label: string;
  /** Words (either language) that select this choice when typed. */
  keywords: readonly string[];
  /** Shown first and marked recommended. */
  primary?: boolean;
  /** Higher wins over a longer keyword: "나중에" must beat "가져올게요" in "나중에 가져올게요". */
  priority?: number;
}

const LATER_WORDS = ["나중", "건너", "스킵", "다음에", "패스", "later", "skip", "notnow", "maybelater", "pass"];
const NO_WORDS = ["안할", "안해", "안설치", "아니", "싫", "취소", "no", "nope", "cancel", "dont", "stop"];
const YES_WORDS = ["할게", "해줘", "해주세요", "좋아", "네", "예", "응", "그래", "설치", "로그인", "가져", "이동", "ok", "okay", "yes", "yep", "sure", "install", "signin", "login", "import", "connect", "go"];

function normalize(text: string): string {
  return text.toLowerCase().replace(/[\s.,!?~…·'"`()[\]{}:;/\\-]+/g, "");
}

function tokens(text: string): Set<string> {
  return new Set(text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
}

/**
 * Pick the choice a typed reply means, or null. Priority first, then the longest matching keyword, then order.
 * Short ASCII keywords (no, ok, go) must be a whole word so "know" or "notion" never answer a question.
 */
export function matchChoice(text: string, choices: readonly ChoiceDef[]): ChoiceDef | null {
  const flat = normalize(text);
  if (!flat) return null;
  const words = tokens(text);
  let best: { choice: ChoiceDef; priority: number; length: number } | null = null;
  for (const choice of choices) {
    const candidates = [choice.label, ...choice.keywords];
    for (const raw of candidates) {
      const keyword = normalize(raw);
      if (!keyword) continue;
      const shortAscii = /^[a-z0-9]{1,3}$/.test(keyword);
      const hit = shortAscii ? words.has(keyword) : flat === keyword || flat.includes(keyword);
      if (!hit) continue;
      const priority = choice.priority ?? 0;
      if (!best || priority > best.priority || (priority === best.priority && keyword.length > best.length)) {
        best = { choice, priority, length: keyword.length };
      }
    }
  }
  return best?.choice ?? null;
}

// ── AI connection ─────────────────────────────────────────────────────────────────────────────────────────────────────

export type CliId = "claude-code" | "codex" | "antigravity" | "grok" | "kimi";
export type RouteId = "cursor" | "copilot" | "local" | "api-key";

interface CliInfo {
  name: string;
  /** The app can install it for the person (runtime.installCli). */
  installable: boolean;
  /** "...로 할게요" with the right particle for the Korean reading. */
  koLabel: string;
  keywords: readonly string[];
}

export const CLI_ORDER: readonly CliId[] = ["claude-code", "codex", "antigravity", "grok", "kimi"];
export const CLI_INFO: Record<CliId, CliInfo> = {
  "claude-code": { name: "Claude Code", installable: true, koLabel: "Claude Code로", keywords: ["claude", "클로드", "claudecode"] },
  codex: { name: "Codex", installable: true, koLabel: "Codex로", keywords: ["codex", "코덱스", "chatgpt", "gpt", "챗지피티", "openai"] },
  antigravity: { name: "Antigravity", installable: false, koLabel: "Antigravity로", keywords: ["antigravity", "gemini", "제미나이", "안티그래비티", "구글"] },
  grok: { name: "Grok", installable: true, koLabel: "Grok으로", keywords: ["grok", "그록", "xai"] },
  kimi: { name: "Kimi", installable: true, koLabel: "Kimi로", keywords: ["kimi", "키미"] },
};

export const ROUTE_ORDER: readonly RouteId[] = ["cursor", "copilot", "local", "api-key"];
export const ROUTE_INFO: Record<RouteId, { name: string; koName: string; koLabel: string; href: string; keywords: readonly string[] }> = {
  cursor: { name: "Cursor", koName: "Cursor", koLabel: "Cursor로", href: "/dashboard", keywords: ["cursor", "커서"] },
  copilot: { name: "GitHub Copilot", koName: "GitHub Copilot", koLabel: "GitHub Copilot으로", href: "/dashboard", keywords: ["copilot", "코파일럿", "github"] },
  local: { name: "a local model", koName: "로컬 모델", koLabel: "로컬 모델로", href: "/local-models", keywords: ["local", "로컬", "ollama", "올라마", "lmstudio", "mlx"] },
  "api-key": { name: "my own API key", koName: "내 API 키", koLabel: "내 API 키로", href: "/dashboard", keywords: ["apikey", "api키", "키", "byok", "deepseek", "glm"] },
};

export interface DetectionSummary {
  /** The person is signed in to Agentlas. */
  agentlasSignedIn: boolean;
  /** Subscription CLIs found on this computer. signedIn=false means the CLI exists but needs a login; `unverified` = the sign-in could not be read. */
  clis: Array<{ id: CliId; signedIn: boolean; unverified?: true }>;
  /** Apps on this computer that already have a model to talk to (Ollama, LM Studio, MLX), by the name the person knows. */
  local: string[];
}

const LOCAL_MODEL_APPS: Readonly<Record<string, string>> = { ollama: "Ollama", lmstudio: "LM Studio", mlx: "MLX" };

/**
 * Fold runtime.detect rows + the CLIs' own sign-in answers + auth session into what the chat says and offers. A row only says the program is
 * installed, so "signed in" needs the program's answer (the rule every screen uses, shared/runtime-connection.ts). Read from the row alone, a new
 * computer with a signed-out Claude heard "signed in", and skipping here left that Claude in charge of the first message.
 */
export function summarizeDetection(
  statuses: ReadonlyArray<{ kind: string; signInRequired?: unknown; modelDiscovery?: ModelDiscoverySummary; model?: string | null; availableModels?: readonly string[] }>,
  sessionSignedIn: boolean,
  probes: ReadonlyArray<{ kind: string; state: RuntimeAuthState }> = [],
): DetectionSummary {
  const clis: DetectionSummary["clis"] = [];
  for (const id of CLI_ORDER) {
    const row = statuses.find((status) => status.kind === id);
    if (!row) continue;
    const state = engineConnection({ runtime: row, hasProbe: true, probe: probes.find((probe) => probe.kind === id)?.state });
    clis.push({ id, signedIn: state === "connected", ...(state === "unverified" ? { unverified: true as const } : {}) });
  }
  const local = statuses.filter((status) => LOCAL_MODEL_APPS[status.kind] && (status.model || (status.availableModels?.length ?? 0) > 0))
    .map((status) => LOCAL_MODEL_APPS[status.kind]);
  return { agentlasSignedIn: sessionSignedIn || statuses.some((status) => status.kind === "agentlas"), clis, local };
}

export const CONNECT_IDS = {
  agentlas: "agentlas",
  other: "other",
  local: "local",
  later: "later",
  cli: (id: CliId) => `cli:${id}`,
  route: (id: RouteId) => `route:${id}`,
} as const;

export function parseCliChoice(id: string): CliId | null {
  if (!id.startsWith("cli:")) return null;
  const cli = id.slice(4) as CliId;
  return CLI_ORDER.includes(cli) ? cli : null;
}

export function parseRouteChoice(id: string): RouteId | null {
  if (!id.startsWith("route:")) return null;
  const route = id.slice(6) as RouteId;
  return ROUTE_ORDER.includes(route) ? route : null;
}

export function laterChoice(locale: Locale): ChoiceDef {
  return { id: CONNECT_IDS.later, label: locale === "ko" ? "나중에 할게요" : "Maybe later", keywords: LATER_WORDS, priority: 2 };
}

/**
 * Chips for "which AI". First view: Agentlas (recommended, top), one per CLI found here, "something else", "later".
 * `showOthers` is the second view: the CLIs not found here, the settings-screen routes, "later".
 */
export function buildConnectChoices(locale: Locale, detection: DetectionSummary, showOthers: boolean): ChoiceDef[] {
  const ko = locale === "ko";
  const found = new Set(detection.clis.map((cli) => cli.id));
  const cliChoice = (id: CliId): ChoiceDef => ({
    id: CONNECT_IDS.cli(id),
    label: ko ? `${CLI_INFO[id].koLabel} 할게요` : `Use ${CLI_INFO[id].name}`,
    keywords: CLI_INFO[id].keywords,
  });
  if (!showOthers) {
    return [
      { id: CONNECT_IDS.agentlas, label: ko ? "Agentlas로 할게요" : "Use Agentlas", keywords: ["agentlas", "에이전틀라스", "에이전틀러스", "에이젠틀라스", "무료", "free", "추천"], primary: true },
      ...detection.clis.map((cli) => cliChoice(cli.id)),
      ...(detection.local.length > 0 ? [{ id: CONNECT_IDS.local, label: ko ? "이 컴퓨터의 모델로 할게요" : "Use the model on this computer",
        keywords: ["로컬", "컴퓨터", "local", "computer", ...detection.local.map((name) => name.toLowerCase())] }] : []),
      { id: CONNECT_IDS.other, label: ko ? "다른 걸로 할게요" : "Something else", keywords: ["다른", "else", "other", "more", "더"] },
      laterChoice(locale),
    ];
  }
  return [
    ...CLI_ORDER.filter((id) => !found.has(id)).map(cliChoice),
    ...ROUTE_ORDER.map((id): ChoiceDef => ({
      id: CONNECT_IDS.route(id),
      label: ko ? `${ROUTE_INFO[id].koLabel} 할게요` : `Use ${ROUTE_INFO[id].name}`,
      keywords: ROUTE_INFO[id].keywords,
    })),
    laterChoice(locale),
  ];
}

/** yes/no for an approval card. `yes` label differs per action ("설치할게요", "로그인할게요"). */
export function approvalChoices(locale: Locale, yesLabel: string, noLabel?: string): ChoiceDef[] {
  const ko = locale === "ko";
  return [
    { id: "yes", label: yesLabel, keywords: YES_WORDS },
    { id: "no", label: noLabel ?? (ko ? "안 할게요" : "No thanks"), keywords: [...NO_WORDS, ...LATER_WORDS], priority: 2 },
  ];
}

export function simpleChoices(locale: Locale, items: Array<{ id: string; ko: string; en: string; keywords?: readonly string[] }>, withLater = true): ChoiceDef[] {
  const rows: ChoiceDef[] = items.map((item) => ({ id: item.id, label: locale === "ko" ? item.ko : item.en, keywords: item.keywords ?? [] }));
  return withLater ? [...rows, laterChoice(locale)] : rows;
}

// ── Existing work (folders) ───────────────────────────────────────────────────────────────────────────────────────────

export interface FolderRow {
  folderKey: string;
  label: string;
  sessionCount: number;
  lastUsedAt: string;
  exists: boolean;
  alreadyProject: boolean;
}

export const FOLDER_PAGE = 8;
export const DEFAULT_FOLDER_PICKS = 5;

/** The 5 most recent folders that exist and were not imported before (input is already most-recent-first). */
export function defaultFolderSelection(folders: readonly FolderRow[], imported: ReadonlySet<string>, count = DEFAULT_FOLDER_PICKS): string[] {
  return folders.filter((folder) => folder.exists && !imported.has(folder.folderKey)).slice(0, count).map((folder) => folder.folderKey);
}

export function folderChoices(locale: Locale): ChoiceDef[] {
  const ko = locale === "ko";
  return [
    { id: "import", label: ko ? "가져올게요" : "Import them", keywords: ["가져와", "가져오", "import", "yes", "네", "좋아", "그래", "해줘"] },
    { id: "pick", label: ko ? "고를게요" : "Let me choose", keywords: ["고를", "선택", "pick", "choose", "select"] },
    laterChoice(locale),
  ];
}

export function relativeTime(locale: Locale, iso: string, now: number = Date.now()): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return "";
  const minutes = Math.max(0, Math.round((now - then) / 60_000));
  const ko = locale === "ko";
  if (minutes < 60) return ko ? "방금 전" : "just now";
  const hours = Math.round(minutes / 60);
  if (hours < 24) return ko ? `${hours}시간 전` : `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return ko ? `${days}일 전` : `${days}d ago`;
  const months = Math.round(days / 30);
  if (months < 12) return ko ? `${months}개월 전` : `${months}mo ago`;
  const years = Math.round(months / 12);
  return ko ? `${years}년 전` : `${years}y ago`;
}

export interface ImportRow {
  label: string;
  createdProject: boolean;
  projectId: string | null;
  imported: number;
  /** Already imported earlier; optional so older callers need not pass it. */
  skipped?: number;
  failed: number;
  reason: string | null;
}

export interface ImportTotals {
  projectsCreated: number;
  projectsReused: number;
  sessions: number;
  skippedSessions: number;
  failedSessions: number;
  failures: Array<{ label: string; reason: string }>;
}

export function reasonText(locale: Locale, reason: string | null): string {
  const ko = locale === "ko";
  switch (reason) {
    case "missing_folder": return ko ? "폴더가 더 이상 없어요" : "the folder no longer exists";
    case "not_directory": return ko ? "폴더가 아니에요" : "it is not a folder";
    case "too_broad": return ko ? "홈 폴더 전체는 프로젝트로 만들지 않아요" : "a whole home folder is not turned into a project";
    case "unknown_folder": return ko ? "대화 기록에서 더 이상 찾을 수 없어요" : "it is no longer in the session history";
    case "no_sessions": return ko ? "가져올 대화가 없어요" : "there are no sessions to import";
    case "project_failed": return ko ? "프로젝트를 만들지 못했어요" : "the project could not be created";
    case "some_sessions_failed": return ko ? "일부 대화를 읽지 못했어요" : "some sessions could not be read";
    default: return ko ? "알 수 없는 이유" : "unknown reason";
  }
}

export function totalsOf(locale: Locale, rows: readonly ImportRow[]): ImportTotals {
  const totals: ImportTotals = { projectsCreated: 0, projectsReused: 0, sessions: 0, skippedSessions: 0, failedSessions: 0, failures: [] };
  for (const row of rows) {
    if (row.projectId) {
      if (row.createdProject) totals.projectsCreated += 1;
      else totals.projectsReused += 1;
    }
    totals.sessions += row.imported;
    totals.skippedSessions += row.skipped ?? 0;
    totals.failedSessions += row.failed;
    if (row.reason) totals.failures.push({ label: row.label, reason: reasonText(locale, row.reason) });
  }
  return totals;
}

/** The honest result lines: what was made, how many sessions came in, what failed and why. */
export function importResultLines(locale: Locale, rows: readonly ImportRow[]): string[] {
  const ko = locale === "ko";
  const t = totalsOf(locale, rows);
  const projects = t.projectsCreated + t.projectsReused;
  const lines: string[] = [];
  if (projects === 0 && t.sessions === 0) {
    lines.push(ko ? "가져오지 못했어요." : "Nothing could be imported.");
  } else if (ko) {
    const made = t.projectsReused > 0 ? `프로젝트 ${t.projectsCreated}개를 만들고 ${t.projectsReused}개는 있던 것을 썼어요` : `프로젝트 ${t.projectsCreated}개를 만들었어요`;
    lines.push(`${made}. 대화 ${t.sessions}개를 가져왔어요.`);
  } else {
    const made = t.projectsReused > 0 ? `Made ${t.projectsCreated} projects and reused ${t.projectsReused}` : `Made ${t.projectsCreated} projects`;
    lines.push(`${made}. Imported ${t.sessions} sessions.`);
  }
  if (t.skippedSessions > 0) {
    lines.push(ko ? `이미 가져온 대화 ${t.skippedSessions}개는 다시 넣지 않았어요.` : `${t.skippedSessions} sessions were already imported and were not added again.`);
  }
  if (t.failedSessions > 0) {
    lines.push(ko ? `대화 ${t.failedSessions}개는 읽지 못해 건너뛰었어요.` : `${t.failedSessions} sessions could not be read and were skipped.`);
  }
  const shown = t.failures.filter((row) => row.reason).slice(0, 5);
  if (shown.length > 0) {
    const detail = shown.map((row) => `${row.label}: ${row.reason}`).join(ko ? " / " : "; ");
    lines.push(ko ? `안 된 곳: ${detail}` : `Not imported: ${detail}`);
  }
  return lines;
}

// ── Final summary ─────────────────────────────────────────────────────────────────────────────────────────────────────

export interface Outcome {
  /** The agent name saved in this chat, or null when skipped. */
  name: string | null;
  chrome: boolean;
  /** Kind that finished connecting, or null when skipped / not verified. */
  ai: "agentlas" | "local" | CliId | null;
  projects: number;
  sessions: number;
  /** The mailbox address that exists after this chat, or null. */
  mailbox: string | null;
  tools: number;
  /** The plan the server confirmed after a checkout started in this chat. */
  plan?: string | null;
}

export function emptyOutcome(): Outcome {
  return { name: null, chrome: false, ai: null, projects: 0, sessions: 0, mailbox: null, tools: 0 };
}

export function summaryLine(locale: Locale, outcome: Outcome): string {
  const ko = locale === "ko";
  const parts: string[] = [];
  if (outcome.name) parts.push(ko ? `이름: ${outcome.name}` : `Name: ${outcome.name}`);
  if (outcome.chrome) parts.push(ko ? "Chrome: 연결" : "Chrome: connected");
  const aiName = outcome.ai === "agentlas" ? "Agentlas" : outcome.ai === "local" ? (locale === "ko" ? "이 컴퓨터의 모델" : "the model on this computer") : outcome.ai ? CLI_INFO[outcome.ai].name : null;
  if (aiName) parts.push(ko ? `AI 연결: ${aiName}` : `AI: ${aiName}`);
  if (outcome.plan) parts.push(ko ? `플랜: ${outcome.plan}` : `Plan: ${outcome.plan}`);
  if (outcome.sessions > 0 || outcome.projects > 0) {
    parts.push(ko ? `가져온 작업: 프로젝트 ${outcome.projects}개, 대화 ${outcome.sessions}개` : `Imported: ${outcome.projects} projects, ${outcome.sessions} sessions`);
  }
  if (outcome.mailbox) parts.push(ko ? `메일함: ${outcome.mailbox}` : `Mailbox: ${outcome.mailbox}`);
  if (outcome.tools > 0) parts.push(ko ? `도구: ${outcome.tools}개` : `Tools: ${outcome.tools}`);
  if (parts.length === 0) return ko ? "아직 연결한 건 없어요. 설정에서 언제든 할 수 있어요." : "Nothing is connected yet. You can do any of it later in Settings.";
  return `${ko ? "이렇게 준비했어요." : "Here's what we set up."} ${parts.join(" · ")}`;
}

// ── Typing pace ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** How long the typing dots show before a bot line. 0 when the person prefers reduced motion. */
export function typingDelayMs(text: string, reducedMotion: boolean): number {
  if (reducedMotion) return 0;
  return Math.min(1_000, Math.max(350, 300 + text.length * 8));
}

// ── Korean particles ──────────────────────────────────────────────────────────────────────────────────────────────────

/** Does the Korean reading of this name end in a consonant? Hangul: look at the last syllable. Latin: by last letter. */
export function hasBatchim(name: string): boolean {
  const last = name.trim().slice(-1);
  if (!last) return false;
  const code = last.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 !== 0;
  return /[kptbmnl]/i.test(last);
}
export const eulReul = (name: string): string => `${name}${hasBatchim(name) ? "을" : "를"}`;
export const eunNeun = (name: string): string => `${name}${hasBatchim(name) ? "은" : "는"}`;

// ── Name step ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** "로"/"으로": a final ㄹ (and Latin l) takes plain 로, other final consonants take 으로. */
export function roParticle(name: string): string {
  const last = name.trim().slice(-1);
  if (!last) return "로";
  const code = last.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) {
    const final = (code - 0xac00) % 28;
    return final === 0 || final === 8 ? "로" : "으로";
  }
  if (/[l]/i.test(last)) return "로";
  return hasBatchim(name) ? "으로" : "로";
}

/** Chips for "what is my agent called": the registered suggestions, then "later". Typed text is the name itself. */
export function nameChoices(locale: Locale): ChoiceDef[] {
  const ko = locale === "ko";
  return [
    ...FIRST_RUN_NAME_SUGGESTIONS.map((name): ChoiceDef => ({
      id: `name:${name}`,
      label: ko ? `${name}${roParticle(name)} 할게요` : `Call me ${name}`,
      keywords: [],
    })),
    { id: "later", label: ko ? "나중에 정할게요" : "I'll decide later", keywords: LATER_WORDS, priority: 2 },
  ];
}

export type NameReply =
  | { kind: "later" }
  | { kind: "name"; value: string }
  | { kind: "too-long" }
  | { kind: "empty" };

/** What a typed or tapped answer means at the name question. `current` is the saved name (an old long one may stay). */
export function interpretNameReply(raw: string, current: string): NameReply {
  const tapped = raw.startsWith("name:") ? raw.slice(5) : null;
  if (tapped !== null) return { kind: "name", value: tapped };
  const typed = raw.trim();
  if (!typed) return { kind: "empty" };
  const flat = normalize(typed);
  if (flat && LATER_WORDS.some((word) => flat === normalize(word) || flat.startsWith(normalize(word)))) return { kind: "later" };
  const clean = serverNameOf(typed);
  if (!clean) return { kind: "empty" };
  if (!nameSaveAllowed(clean, current)) return { kind: "too-long" };
  return { kind: "name", value: clean };
}

export { ONE_NAME_SERVER_MAX, nameFitsServer };

// ── Mailbox step ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** How the chat treats each answer of agentMail.status() (shared/agent-mail-offer.ts). Chosen by machine kind, never prose. */
export type MailPlan = "have" | "offer" | "sign-in" | "pricing" | "info";
export function mailPlanFor(offer: Pick<AgentMailOffer, "kind">, hasSuggestion: boolean): MailPlan {
  switch (offer.kind) {
    case "active": return "have";
    case "choose-address": return hasSuggestion ? "offer" : "info";
    case "sign-in": return "sign-in";
    case "plan-required": return "pricing";
    default: return "info";
  }
}

/** The one line that explains an "info" state (nothing to press, the next step is in Settings). */
export function mailInfoLine(locale: Locale, kind: AgentMailOffer["kind"]): string {
  const ko = locale === "ko";
  switch (kind) {
    case "not-open": return ko ? "아직 이 계정에서는 에이전트 메일이 열리지 않았어요. 열리면 설정에서 만들 수 있어요." : "Agent mail isn't open for this account yet. Once it is, you can set it up in Settings.";
    case "provisioning": return ko ? "메일함을 준비하고 있어요. 조금 뒤에 설정에서 확인해 주세요." : "Your mailbox is being prepared. Check Settings in a little while.";
    case "provisioning-failed": return ko ? "메일함 준비에 실패했어요. 설정에서 다시 시도할 수 있어요." : "Preparing the mailbox failed. You can retry in Settings.";
    case "choose-address": return ko ? "추천할 메일 주소를 찾지 못했어요. 설정에서 직접 골라 만들 수 있어요." : "I couldn't find an address to suggest. You can pick one in Settings.";
    case "error": return ko ? "메일함 상태를 읽지 못했어요. 나중에 설정에서 다시 확인해 주세요." : "I couldn't read the mailbox status. Please check Settings later.";
    default: return ko ? "메일함은 지금 확인할 수 없어요. 나중에 설정에서 확인해 주세요." : "I can't check the mailbox right now. Please check Settings later.";
  }
}

// ── Copy ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface OnboardingCopy {
  title: string;
  later: string;
  skip: string;
  inputPlaceholder: string;
  pickFromButtons: string;
  resumed: string;
  greeting: [string, string];
  connectChecking: string;
  cannotCheck: string;
  cannotCheckSkip: string;
  detectNone: string;
  detectFound: (parts: string[]) => string;
  cliSignedIn: (name: string) => string;
  localFound: (names: string) => string;
  cliNeedsLogin: (name: string) => string;
  cliUnverified: (name: string) => string;
  agentlasSignedIn: string;
  connectAsk: string;
  connectAskOthers: string;
  laterOk: string;
  alreadyConnected: (name: string) => string;
  installApproval: (name: string) => { title: string; body: string; yes: string };
  loginApproval: (name: string) => { title: string; body: string; yes: string };
  agentlasApproval: { title: string; body: string; yes: string };
  routeApproval: (name: string) => { title: string; body: string; yes: string };
  declined: string;
  repairLooking: (name: string, stage: "install" | "login") => string;
  repairCardTitle: string;
  repairYes: string;
  repairNo: string;
  repairDetails: string;
  repairRunning: (name: string) => string;
  repairFixed: (name: string) => string;
  repairDeclined: string;
  repairHandoff: string;
  repairChoices: { other: string; agentlas: string; later: string };
  installing: (name: string) => string;
  installFailed: (name: string) => string;
  loginOpened: string;
  waitingLogin: string;
  loginFailed: () => string;
  loginNotConfirmed: string;
  connected: (name: string) => string;
  retryChoices: { retry: string; later: string };
  agentlasSigningIn: string;
  agentlasCancelled: string;
  agentlasNoRuntime: string;
  agentlasReady: string;
  planAsk: string;
  planPricing: string;
  planFree: string;
  routeBye: string;
  importIntro: string;
  importScanning: string;
  importCannotCheck: string;
  importNone: string;
  importFound: (sessions: number, folders: number, shown: number) => string;
  importCardTitle: (selected: number) => string;
  importCardHint: string;
  importMore: (left: number) => string;
  importCapNote: (total: number) => string;
  importAlready: string;
  importMissing: string;
  importSessions: (n: number) => string;
  importPickNote: string;
  importWorking: string;
  importFailedAll: string;
  toolsIntro: string;
  toolsAsk: string;
  toolsOpen: string;
  toolsConfirm: (n: number) => { title: string; yes: string; no: string };
  toolsSkipped: string;
  toolsDone: (n: number) => string;
  toolsNote: (note: string) => string;
  doneStart: string;
  doneAsk: string;
  userDeclined: string;
  nameAsk: string;
  nameHint: string;
  nameSaved: (name: string) => string;
  nameTooLong: string;
  nameSaveFailed: string;
  nameSkipped: string;
  nameNoApi: string;
  browserAsk: string;
  browserApproval: { title: string; body: string; yes: string };
  browserDone: (message: string) => string;
  browserSkipped: string;
  prefsAsk: string;
  prefsCardTitle: string;
  prefsCardHint: string;
  prefsToneLabel: string;
  prefsRuleLabel: string;
  prefsSave: string;
  prefsSaved: string;
  prefsAdded: (text: string) => string;
  prefsSkipped: string;
  /** The Claude Code / Codex work import was skipped: it is offered again from the first-run guide in Settings. */
  importSkipped: string;
  prefsFailed: string;
  seedFailed: string;
  mailChecking: string;
  mailHave: (address: string) => string;
  mailOfferApproval: (address: string) => { title: string; body: string; yes: string };
  mailCreated: (address: string) => string;
  mailSignInApproval: { title: string; body: string; yes: string };
  mailPricingAsk: string;
  mailPricingOpen: string;
  mailPricingAfter: string;
  mailLater: string;
  mailChecksFailed: string;
}

const KO: OnboardingCopy = {
  title: "처음 사용 안내",
  later: "나중에 보기",
  skip: "건너뛰기",
  inputPlaceholder: "버튼을 누르거나 직접 답해 주세요",
  pickFromButtons: "아래 버튼 중에서 골라 주세요.",
  resumed: "다시 오셨네요. 하던 곳에서 이어서 할게요.",
  greeting: [
    "안녕하세요, Agentlas예요. 여러 AI와 에이전트를 한곳에서 쓰는 작업 공간이에요.",
    "지금부터 에이전트 이름을 정하고, AI를 연결하고, 이미 쓰던 Claude Code·Codex 작업을 가져올 거예요. 이 대화는 크레딧이 들지 않아요.",
  ],
  connectChecking: "먼저 이 컴퓨터에서 쓸 수 있는 AI를 확인할게요.",
  cannotCheck: "여기서는 이 컴퓨터를 확인할 수 없어요. 앱을 최신으로 업데이트하면 확인할 수 있어요.",
  cannotCheckSkip: "건너뛸게요",
  detectNone: "설치된 AI 도구는 아직 못 찾았어요. Agentlas는 설치 없이 바로 쓸 수 있어요.",
  detectFound: (parts) => `찾았어요. ${parts.join(", ")}.`,
  cliSignedIn: (name) => `${name}(로그인됨)`,
  localFound: (names) => `이 컴퓨터의 모델(${names})`,
  cliNeedsLogin: (name) => `${name}(로그인 필요)`,
  cliUnverified: (name) => `${name}(로그인은 확인하지 못함)`,
  agentlasSignedIn: "Agentlas 계정에는 이미 로그인돼 있어요.",
  connectAsk: "어떤 AI로 일할까요?",
  connectAskOthers: "그럼 이 중에서 골라 주세요.",
  laterOk: "알겠어요. AI 연결은 설정에서 언제든 할 수 있어요.",
  alreadyConnected: (name) => `${eunNeun(name)} 이미 연결돼 있어요.`,
  installApproval: (name) => ({ title: `${eulReul(name)} 이 컴퓨터에 설치할까요?`, body: "처음 한 번만 1~2분 걸려요. 설치가 끝나면 공식 로그인 창이 열려요.", yes: "설치할게요" }),
  loginApproval: (name) => ({ title: `${name}에 로그인할까요?`, body: "공식 로그인 창이 열려요. 비밀번호는 Agentlas에 저장되지 않아요.", yes: "로그인할게요" }),
  agentlasApproval: { title: "Agentlas 계정으로 로그인할까요?", body: "브라우저가 열려요. 매달 무료 AI 사용량이 포함돼 있어요.", yes: "로그인할게요" },
  routeApproval: (name) => ({ title: `${eunNeun(name)} 다른 화면에서 연결해요. 지금 이동할까요?`, body: "온보딩은 닫히지만 나중에 다시 이어서 할 수 있어요.", yes: "이동할게요" }),
  declined: "알겠어요, 하지 않을게요.",
  repairLooking: (name, stage) => (stage === "install" ? `${eulReul(name)} 설치하다 막혔어요. 이유를 살펴볼게요.` : `${name} 로그인 창을 여는 데서 막혔어요. 이유를 살펴볼게요.`),
  repairCardTitle: "이렇게 고쳐 볼게요",
  repairYes: "고쳐 주세요",
  repairNo: "나중에 할게요",
  repairDetails: "자세히",
  repairRunning: (name) => `${name} 문제를 고치는 중이에요`,
  repairFixed: (name) => `${name} 문제를 고쳤어요.`,
  repairDeclined: "알겠어요. 고치지 않고 넘어갈게요.",
  repairHandoff: "어떻게 할까요?",
  repairChoices: { other: "다른 AI로 할게요", agentlas: "Agentlas로 할게요", later: "나중에 할게요" },
  installing: (name) => `${eulReul(name)} 설치하는 중이에요. 잠시만요.`,
  installFailed: (name) => `${eulReul(name)} 설치하지 못했어요.`,
  loginOpened: "잠시 후 브라우저가 열리면 로그인만 해 주세요. 끝나면 제가 확인할게요.",
  waitingLogin: "로그인이 끝나길 기다리는 중이에요",
  loginFailed: () => "로그인 창을 열지 못했어요.",
  loginNotConfirmed: "로그인은 아직 확인되지 않았어요. 창을 닫으셨거나 시간이 지났을 수 있어요.",
  connected: (name) => `${name} 연결됐어요.`,
  retryChoices: { retry: "다시 해볼게요", later: "나중에 할게요" },
  agentlasSigningIn: "브라우저에서 로그인해 주세요. 끝나면 제가 확인할게요.",
  agentlasCancelled: "로그인이 끝나지 않았어요. 창을 닫으셨다면 괜찮아요.",
  agentlasNoRuntime: "로그인은 됐는데 Agentlas 모델을 아직 확인하지 못했어요. 설정에서 다시 확인할 수 있어요.",
  agentlasReady: "Agentlas 모델을 기본으로 설정했어요.",
  planAsk: "무료로 시작할 수 있고, AI 사용량이 더 필요하면 요금제를 올리면 돼요. 요금제를 볼까요?",
  planPricing: "요금제 볼게요",
  planFree: "무료로 할게요",
  routeBye: "설정 화면으로 이동할게요.",
  importIntro: "이제 이미 하던 작업을 가져올게요.",
  importScanning: "이 컴퓨터의 Claude Code·Codex 대화를 폴더별로 찾아볼게요.",
  importCannotCheck: "여기서는 기존 대화를 확인할 수 없어요. 앱을 최신으로 업데이트하면 가져올 수 있어요.",
  importNone: "가져올 Claude Code·Codex 대화는 찾지 못했어요.",
  importFound: (sessions, folders, shown) => `대화 ${sessions}개를 폴더 ${folders}개에서 찾았어요. 최근에 쓴 ${shown}곳을 보여드릴게요.`,
  importCardTitle: (selected) => `이 폴더 ${selected}개를 프로젝트로 가져올까요?`,
  importCardHint: "폴더마다 프로젝트가 만들어지고, 그 폴더의 대화가 함께 들어와요. 폴더 안의 파일은 건드리지 않아요.",
  importMore: (left) => `더 보기 (${left})`,
  importCapNote: (total) => `폴더가 ${total}개라 가장 최근 것만 보여드려요.`,
  importAlready: "이미 가져왔어요",
  importMissing: "폴더가 없어요",
  importSessions: (n) => `대화 ${n}개`,
  importPickNote: "가져올 폴더를 직접 골라 주세요.",
  importWorking: "가져오는 중이에요. 대화가 많으면 시간이 걸려요",
  importFailedAll: "가져오지 못했어요. 프로젝트 화면에서 폴더를 직접 추가해도 돼요.",
  toolsIntro: "도구도 연결할 수 있어요. 매일 쓰는 서비스예요.",
  toolsAsk: "지금 도구를 연결할까요?",
  toolsOpen: "도구 고를게요",
  toolsConfirm: (n) => ({ title: `도구 ${n}개를 연결할까요?`, yes: "연결할게요", no: "다시 고를게요" }),
  toolsSkipped: "알겠어요. 도구는 설정에서 언제든 추가할 수 있어요.",
  toolsDone: (n) => `도구 ${n}개를 연결했어요.`,
  toolsNote: (note) => `일부는 더 필요해요. ${note}`,
  doneStart: "시작할게요",
  doneAsk: "준비됐어요.",
  userDeclined: "안 할게요",
  nameAsk: "먼저 에이전트 이름을 정해 주세요. 앞으로 이 이름으로 불려요.",
  nameHint: "이름은 12자까지 쓸 수 있어요. 아래에서 고르거나 직접 적어 주세요.",
  nameSaved: (name) => `좋아요. 이름을 ${name}${roParticle(name)} 저장했어요.`,
  nameTooLong: "이름은 12자까지만 쓸 수 있어요. 더 짧게 적어 주세요.",
  nameSaveFailed: "이름을 저장하지 못했어요. 다시 적어 주세요.",
  nameSkipped: "알겠어요. 이름은 설정에서 언제든 바꿀 수 있어요.",
  nameNoApi: "여기서는 이름을 저장할 수 없어요. 앱을 최신으로 업데이트하면 할 수 있어요.",
  browserAsk: "다음은 Chrome이에요. 연결하면 에이전트가 이미 로그인한 서비스를 쓰며 일하기 쉬워져요.",
  browserApproval: { title: "Chrome 로그인 상태를 가져올까요?", body: "고른 Chrome 프로필의 로그인 상태를 에이전트 전용 브라우저로 가져와요. 어떤 사이트를 가져올지는 다음 창에서 직접 골라요.", yes: "연결할게요" },
  browserDone: (message) => message,
  browserSkipped: "가져오지 않고 넘어갈게요. 설정에서 언제든 연결할 수 있어요.",
  prefsAsk: "에이전트가 지켜야 할 성격이나 원칙이 있나요? 골라도 되고, 직접 적어도 돼요.",
  prefsCardTitle: "성격과 말투, 원칙",
  prefsCardHint: "고른 것은 에이전트 프로필에 저장돼요. 선택 사항이에요.",
  prefsToneLabel: "성격과 말투",
  prefsRuleLabel: "꼭 지켜야 할 원칙",
  prefsSave: "이대로 할게요",
  prefsSaved: "저장했어요.",
  prefsAdded: (text) => `"${text}"를 성격과 말투에 더했어요.`,
  prefsSkipped: "알겠어요. 설정에서 언제든 적을 수 있어요.",
  importSkipped: "알겠어요. 예전 작업은 설정의 처음 사용 안내를 다시 열면 언제든 가져올 수 있어요.",
  prefsFailed: "저장하지 못했어요. 다시 시도해 주세요.",
  seedFailed: "실행 모델을 배정하지 못했어요. 연결과 모델을 확인하거나 나중에 설정에서 해 주세요.",
  mailChecking: "마지막으로 에이전트 메일함을 확인할게요.",
  mailHave: (address) => `에이전트 메일함이 이미 있어요. 주소는 ${address}예요.`,
  mailOfferApproval: (address) => ({ title: `${address} 주소로 메일함을 만들까요?`, body: "에이전트만 쓰는 고유한 메일 주소예요.", yes: "만들게요" }),
  mailCreated: (address) => `메일함을 만들었어요. 주소는 ${address}예요.`,
  mailSignInApproval: { title: "Agentlas 계정으로 로그인할까요?", body: "메일함을 만들려면 로그인이 필요해요. 브라우저가 열려요.", yes: "로그인할게요" },
  mailPricingAsk: "에이전트 메일함은 유료 플랜에 포함돼요. 요금제를 볼까요?",
  mailPricingOpen: "요금제 볼게요",
  mailPricingAfter: "요금제를 고르고 나면 설정에서 메일함을 만들 수 있어요.",
  mailLater: "알겠어요. 메일함은 설정에서 언제든 만들 수 있어요.",
  mailChecksFailed: "메일함을 만들지 못했어요.",
};

const EN: OnboardingCopy = {
  title: "Getting started",
  later: "Later",
  skip: "Skip",
  inputPlaceholder: "Tap a button or type your answer",
  pickFromButtons: "Please pick one of the buttons below.",
  resumed: "Welcome back. Let's pick up where you left off.",
  greeting: [
    "Hi, I'm Agentlas. It's one workspace for many AIs and agents.",
    "Next we'll name your agent, connect an AI and bring in your existing Claude Code and Codex work. This chat costs no credits.",
  ],
  connectChecking: "First I'll check which AI you can use on this computer.",
  cannotCheck: "I can't check this computer from here. Updating the app will fix that.",
  cannotCheckSkip: "Skip this",
  detectNone: "I didn't find an AI tool installed yet. Agentlas works without installing anything.",
  detectFound: (parts) => `Found ${parts.join(", ")}.`,
  cliSignedIn: (name) => `${name} (signed in)`,
  localFound: (names) => `models on this computer (${names})`,
  cliNeedsLogin: (name) => `${name} (needs sign-in)`,
  cliUnverified: (name) => `${name} (sign-in not confirmed)`,
  agentlasSignedIn: "You're already signed in to Agentlas.",
  connectAsk: "Which AI should we use?",
  connectAskOthers: "Then pick one of these.",
  laterOk: "No problem. You can connect an AI in Settings any time.",
  alreadyConnected: (name) => `${name} is already connected.`,
  installApproval: (name) => ({ title: `Install ${name} on this computer?`, body: "This takes 1 to 2 minutes, once. The official sign-in window opens afterwards.", yes: "Install it" }),
  loginApproval: (name) => ({ title: `Sign in to ${name}?`, body: "The official sign-in window opens. Agentlas never stores your password.", yes: "Sign in" }),
  agentlasApproval: { title: "Sign in with your Agentlas account?", body: "Your browser opens. Free monthly AI usage is included.", yes: "Sign in" },
  routeApproval: (name) => ({ title: `You connect ${name} on another screen. Go there now?`, body: "This closes the onboarding, and you can pick it up again later.", yes: "Go there" }),
  declined: "Okay, I won't.",
  repairLooking: (name, stage) => (stage === "install" ? `Installing ${name} got stuck. Let me look at why.` : `Opening the ${name} sign-in window got stuck. Let me look at why.`),
  repairCardTitle: "I'll try this fix",
  repairYes: "Please fix it",
  repairNo: "Maybe later",
  repairDetails: "Details",
  repairRunning: (name) => `Fixing the ${name} problem`,
  repairFixed: (name) => `Fixed the ${name} problem.`,
  repairDeclined: "Okay, I'll leave it and move on.",
  repairHandoff: "What would you like to do?",
  repairChoices: { other: "Use another AI", agentlas: "Use Agentlas", later: "Maybe later" },
  installing: (name) => `Installing ${name}. One moment.`,
  installFailed: (name) => `I couldn't install ${name}.`,
  loginOpened: "In a moment your browser will open. Just sign in there, and I'll check when you're done.",
  waitingLogin: "Waiting for the sign-in to finish",
  loginFailed: () => "I couldn't open the sign-in window.",
  loginNotConfirmed: "I haven't seen the sign-in finish. You may have closed the window, or it took too long.",
  connected: (name) => `${name} is connected.`,
  retryChoices: { retry: "Try again", later: "Maybe later" },
  agentlasSigningIn: "Please sign in in your browser. I'll check when you're done.",
  agentlasCancelled: "The sign-in didn't finish. That's fine if you closed the window.",
  agentlasNoRuntime: "You're signed in, but I couldn't confirm the Agentlas model yet. You can check again in Settings.",
  agentlasReady: "Agentlas is now your default model.",
  planAsk: "You can start free and move up when you need more AI usage. Want to see the plans?",
  planPricing: "Show me the plans",
  planFree: "Stay on free",
  routeBye: "Taking you to Settings.",
  importIntro: "Now let's bring in the work you already have.",
  importScanning: "I'll look for your Claude Code and Codex sessions on this computer, grouped by folder.",
  importCannotCheck: "I can't read existing sessions from here. Updating the app will fix that.",
  importNone: "I didn't find any Claude Code or Codex sessions to import.",
  importFound: (sessions, folders, shown) => `Found ${sessions} sessions across ${folders} folders. Here are the ${shown} you used most recently.`,
  importCardTitle: (selected) => `Import these ${selected} folders as projects?`,
  importCardHint: "Each folder becomes a project and its sessions come along. Files in the folder are not touched.",
  importMore: (left) => `Show more (${left})`,
  importCapNote: (total) => `There are ${total} folders, so I'm showing the most recent ones.`,
  importAlready: "Already imported",
  importMissing: "Folder is gone",
  importSessions: (n) => `${n} sessions`,
  importPickNote: "Pick the folders you want.",
  importWorking: "Importing. This takes a while with many sessions",
  importFailedAll: "Nothing was imported. You can also add a folder from the Projects screen.",
  toolsIntro: "You can also connect the tools you use every day.",
  toolsAsk: "Connect some tools now?",
  toolsOpen: "Pick tools",
  toolsConfirm: (n) => ({ title: `Connect these ${n} tools?`, yes: "Connect them", no: "Pick again" }),
  toolsSkipped: "Okay. You can add tools in Settings any time.",
  toolsDone: (n) => `Connected ${n} tools.`,
  toolsNote: (note) => `Some need more from you. ${note}`,
  doneStart: "Let's start",
  doneAsk: "You're ready.",
  userDeclined: "No thanks",
  nameAsk: "First, let's name your agent. It will go by this name.",
  nameHint: "Up to 12 characters. Pick one below or type your own.",
  nameSaved: (name) => `Nice. Saved the name ${name}.`,
  nameTooLong: "A name can be up to 12 characters. Please make it shorter.",
  nameSaveFailed: "I couldn't save that name. Please type it again.",
  nameSkipped: "Okay. You can rename your agent in Settings any time.",
  nameNoApi: "I can't save a name from here. Updating the app will fix that.",
  browserAsk: "Next is Chrome. Connecting it lets your agent work in the services you're already signed in to.",
  browserApproval: { title: "Bring in your Chrome sign-ins?", body: "This copies the sign-in sessions of the Chrome profile you pick into the agent's own browser. You choose the sites in the next window.", yes: "Connect it" },
  browserDone: (message) => message,
  browserSkipped: "Okay, I'll skip it. You can connect Chrome in Settings any time.",
  prefsAsk: "Is there a personality or principle your agent should keep in mind? Pick some, or type your own.",
  prefsCardTitle: "Personality, tone and principles",
  prefsCardHint: "What you pick is saved to your agent's profile. This is optional.",
  prefsToneLabel: "Personality and tone",
  prefsRuleLabel: "Must-keep principles",
  prefsSave: "Save these",
  prefsSaved: "Saved.",
  prefsAdded: (text) => `Added "${text}" to personality and tone.`,
  prefsSkipped: "Okay. You can write these in Settings any time.",
  importSkipped: "Okay. You can bring your earlier work in any time by opening the first-run guide again in Settings.",
  prefsFailed: "Could not save. Please try again.",
  seedFailed: "I couldn't assign the execution models. Check the connection and model, or do it later in Settings.",
  mailChecking: "Last, I'll check your agent's mailbox.",
  mailHave: (address) => `Your agent already has a mailbox: ${address}.`,
  mailOfferApproval: (address) => ({ title: `Create the mailbox ${address}?`, body: "A unique email address only your agent uses.", yes: "Create it" }),
  mailCreated: (address) => `Mailbox created: ${address}.`,
  mailSignInApproval: { title: "Sign in with your Agentlas account?", body: "A mailbox needs you to be signed in. Your browser opens.", yes: "Sign in" },
  mailPricingAsk: "An agent mailbox comes with a paid plan. Want to see the plans?",
  mailPricingOpen: "Show me the plans",
  mailPricingAfter: "Once you pick a plan you can create the mailbox in Settings.",
  mailLater: "Okay. You can create the mailbox in Settings any time.",
  mailChecksFailed: "I couldn't create the mailbox.",
};

export function onboardingCopy(locale: Locale): OnboardingCopy {
  return locale === "ko" ? KO : EN;
}

export function describeDetection(locale: Locale, detection: DetectionSummary): string {
  const c = onboardingCopy(locale);
  if (detection.clis.length === 0 && detection.local.length === 0) return c.detectNone;
  const parts = detection.clis.map((cli) => (cli.signedIn ? c.cliSignedIn : cli.unverified ? c.cliUnverified : c.cliNeedsLogin)(CLI_INFO[cli.id].name));
  if (detection.local.length > 0) parts.push(c.localFound(detection.local.join(", ")));
  return c.detectFound(parts);
}
