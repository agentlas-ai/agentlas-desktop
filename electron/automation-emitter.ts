// 채팅에서 에이전트가 자동화를 거는 emitter — memory(## Memory Events) / delegate(## Delegate)와 동일 패턴.
// 사용자가 반복/스케줄 작업을 요청하면, 에이전트가 reply 끝에 "## Automation" 블록을 넣는다.
// client.ts가 이 블록을 파싱해 현재 chat의 타깃(firm/agent)으로 자동화를 등록하고 블록은 사용자에게서 가린다.
//
// v33: 모델이 (a) 구조화 스케줄({preset,time,tz} 또는 {cron,tz})과 (b) 선택적 ordered steps[]를
// 방출할 수 있다. steps가 있으면 stepsToGraph로 WorkflowGraph를 합성하고, 없으면 graph=null(오늘의
// 단일 프롬프트). 모델 생성 cron은 schedule.ts로 검증하고 파싱 실패는 표면화한다(조용히 드롭 X).
import { validateCron, compilePreset, specFromStored, readCronFilters, cronHasFilters, describeSchedule, EVERY_WEEKS_MAX, SKIP_DATES_MAX, type SchedulePreset } from "./store/schedule";
import { currentUiLocale } from "./ui-locale";
import type { ScheduleSpec, WorkflowGraph, WorkflowNode, WorkflowEdge, WorkflowNodeType, PollSource, TriggerCondition } from "../shared/types";

export const AUTOMATION_HEADING = "## Automation";

/** 모델이 방출하는 구조화 스케줄. preset+time, raw cron, 또는 한 번만 실행하는 once(현지 시각) 중 하나. */
export interface EmittedSchedule {
  preset?: SchedulePreset;
  time?: string; // "HH:MM"
  tz?: string; // IANA
  cron?: string;
  /** One run at a local date-time of `tz` (""); never repeats. A cron with a fixed month and day repeats every year. */
  once?: string;
  dow?: number | string;
  day?: number;
  /** Only every Nth week of a repeating schedule, counted from the week of `from` (YYYY-MM-DD, the first run's date). */
  everyWeeks?: { every: number; from: string };
  /** Local dates (YYYY-MM-DD) of `tz` on which a repeating schedule does not run. */
  skipDates?: string[];
  /** The last local date (YYYY-MM-DD) of `tz` a repeating schedule runs on; after it the job ends. */
  until?: string;
}

/** 모델이 방출하는 ordered step. 앱이 좌→우 레이아웃 + 변수 배선을 소유한다. */
export interface EmittedStep {
  kind: WorkflowNodeType | "trigger";
  /** 이 스텝의 안정적 id. deps가 참조. 없으면 인덱스 기반 `n{i}`. */
  id?: string;
  /** 이 스텝이 시작되려면 끝나야 하는 다른 스텝 id들 → 병렬/팬인 DAG를 만든다.
   *  여러 스텝이 같은 상류에 deps를 걸면 팬아웃(병렬), 한 스텝이 여러 deps면 팬인. */
  deps?: string[];
  /** agent 노드: 에이전트 slug/id. */
  ref?: string;
  /** tool 노드: MCP catalog id(예 "slack"). */
  catalog?: string;
  prompt?: string;
  /** 이 노드 출력을 담을 변수명. 하류 consumes가 참조. */
  produces?: string;
  /** 상류 produces 변수명(들). {{var}} 치환 + 데이터 엣지 유추. 팬인은 배열. */
  consumes?: string | string[];
  params?: Record<string, unknown>;
  /** trigger 노드: 레거시 토큰 또는 구조화 스케줄. */
  schedule?: string;
  action?: string;
  label?: string;
}

export interface EmittedMonitor {
  notificationPolicy: "meaningful_changes" | "every_run";
  deadline: string | null;
  source?: PollSource;
  condition?: TriggerCondition;
  minIntervalMs: number;
  maxIntervalMs: number;
}
function parseMonitor(raw: unknown): EmittedMonitor | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (o.notificationPolicy !== undefined && o.notificationPolicy !== "meaningful_changes" && o.notificationPolicy !== "every_run") return null;
  if (o.deadline !== undefined && o.deadline !== null && (typeof o.deadline !== "string" || !Number.isFinite(Date.parse(o.deadline)))) return null;
  const min = o.minIntervalMs ?? 60_000; const max = o.maxIntervalMs ?? 900_000;
  if (typeof min !== "number" || typeof max !== "number" || !Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min < 30_000 || max < min || max > 86_400_000) return null;
  let source: PollSource | undefined;
  if (o.source !== undefined) {
    if (!o.source || typeof o.source !== "object" || Array.isArray(o.source)) return null;
    const s = o.source as Record<string, unknown>;
    const text = (key: string) => typeof s[key] === "string" && (s[key] as string).trim().length > 0 && (s[key] as string).length <= 512;
    switch (s.kind) {
      case "invocation": if (!text("runId") || !text("chatId")) return null; source = {kind:s.kind,runId:s.runId as string,chatId:s.chatId as string}; break;
      case "artifact": if (!text("artifactId") || !text("chatId")) return null; source = {kind:s.kind,artifactId:s.artifactId as string,chatId:s.chatId as string}; break;
      case "stock": if (!text("symbol") || (s.metric !== undefined && !text("metric")) || (s.gateMarket !== undefined && typeof s.gateMarket !== "boolean")) return null; source = {kind:s.kind,symbol:s.symbol as string,...(s.metric ? {metric:s.metric as string}:{}),...(typeof s.gateMarket === "boolean" ? {gateMarket:s.gateMarket}:{})}; break;
      case "github": if (!text("repo") || !/^[^/\s]+\/[^/\s]+$/.test(s.repo as string) || (s.resource !== undefined && s.resource !== "issues" && s.resource !== "pulls")) return null; source = {kind:s.kind,repo:s.repo as string,...(s.resource ? {resource:s.resource as "issues"|"pulls"}:{})}; break;
      case "slack": if (!text("channel")) return null; source = {kind:s.kind,channel:s.channel as string}; break;
      case "notion": if (!text("databaseId")) return null; source = {kind:s.kind,databaseId:s.databaseId as string}; break;
      default: return null;
    }
  }
  let condition: TriggerCondition | undefined;
  if (o.condition !== undefined) {
    if (!source || !o.condition || typeof o.condition !== "object") return null;
    const c = o.condition as Record<string, unknown>;
    if (c.left !== "{{value}}" || !["eq","ne","contains","gt","lt","gte","lte","exists","changed"].includes(String(c.op)) || (c.right !== undefined && typeof c.right !== "string")) return null;
    if (!["exists","changed"].includes(String(c.op)) && typeof c.right !== "string") return null;
    condition = {left:"{{value}}",op:c.op as TriggerCondition["op"],...(typeof c.right === "string" ? {right:c.right}:{})};
  }
  return { notificationPolicy: o.notificationPolicy === "every_run" ? "every_run" : "meaningful_changes",
    deadline: typeof o.deadline === "string" ? new Date(o.deadline).toISOString() : null,
    minIntervalMs:min,maxIntervalMs:max,...(source ? {source}:{}),...(condition ? {condition}:{}) };
}
export interface ParsedAutomation {
  action?: "pause" | "resume";
  expectedDefinitionDigest?: string;
  automationId?: string;
  monitor?: EmittedMonitor;
  name: string;
  /** daily-HH:MM | weekday-HH:MM | weekly-<mon..sun>-HH:MM | monthly-<day>-HH:MM (레거시 미러) */
  schedule: string;
  /** 방출 JSON 에 schedule 칸이 실제로 있었는가 — false 면 schedule 은 폴백값이라 기존 저장값을 덮으면 안 된다. */
  scheduleEmitted?: boolean;
  prompt: string;
  /** 이 자동화를 실행할 에이전트(id/slug/표시명). 미지정이면 현재 챗 타깃.
   *  오케스트레이터 챗에서 만든 자동화가 항상 오케스트레이터에 묶여 매 실행
   *  라우팅 홉을 타던 문제의 해결(해석은 client.ts). */
  agent?: string;
  /** Agentlas Hub 에이전트 slug. 있으면 로컬 agent 해석 대신 Hub borrow 대상으로 실행. */
  hubAgent?: string;
  /** 구조화 스케줄 spec(있으면 schedule_json으로 저장, 레거시 토큰보다 우선). */
  scheduleSpec?: ScheduleSpec | null;
  /** IANA 타임존. */
  tz?: string;
  /** 방출된 ordered steps → 그래프 합성 소스. 없으면 단일 프롬프트. */
  steps?: EmittedStep[];
  /** steps로부터 합성한 그래프(없으면 null). */
  graph?: WorkflowGraph | null;
}

export interface ParseAutomationsResult {
  automations: ParsedAutomation[];
  cleanedText: string;
  /** 검증 실패 등 — 조용히 드롭하지 않고 표면화(설계 §2.5). */
  errors: string[];
}

/** Native One needs stable tool guidance, not the entire text-emission grammar.
 * The detailed fallback can be fetched on demand for typed monitor sources. */
export const ONE_GRAPH_PROTOCOL =
  "Save a graph only for recurring work in which AIs act on what its steps return, or that runs on a schedule. A one-off job is done directly, but a reminder for later (any delay) is registered with a one-time schedule, never waited for in the reply; a recurring graph takes the date or item as an input, never in its name. Fixed code or tool steps on an input (checks, conversions, operating an app or page) are a tool, not a graph: use a tc_ tool when one fits, otherwise toolchain_search, and toolchain_create when it keeps coming back. A queued or pending request is not a completed result.";

/** A Work task that may use saved Toolchains but owns no graphs (electron/toolchains/consumer.ts). */
export const TOOLCHAIN_CONSUMER_PROTOCOL =
  "Use a tc_ Toolchain tool when one fits; otherwise call toolchain_search before operating an app or page by hand. An empty result means do the work normally.";

/**
 * The automation guidance for one turn, by the tools it really holds. One's own conversation authors graphs with the One Team
 * tools; a Work task holding only the Toolchain consumer tools is told what those are for and keeps
 * the registration fallback; every other run gets the fallback alone. One Team attached is not enough: a Work task holds it for
 * delegation alone, and was told to save graphs and call toolchain_search, which it then looked for instead of registering or working.
 */
export function automationProtocolFor(graphTools: boolean, toolchainConsumer: boolean): string {
  if (graphTools && !toolchainConsumer) return ONE_GRAPH_PROTOCOL;
  return toolchainConsumer ? `${TOOLCHAIN_CONSUMER_PROTOCOL}\n${AUTOMATION_PROTOCOL_POINTER}` : AUTOMATION_PROTOCOL_POINTER;
}

/** A read-permission turn cannot register a schedule (creating one grants unattended later work, which read does not allow: client.ts
 * `automation.permission-required`). Without this line the turn had no automation text at all, so a "remind me in 3 minutes" became a
 * wait inside the reply that dies with the app. It says what is true instead of promising a notification. */
export const AUTOMATION_READ_ONLY_NOTE =
  "read-only conversation: no reminder or schedule can be created here. If asked for one, say plainly that this conversation is read-only so none is set and write permission is needed; never promise to notify, and never wait inside the reply.";

/** The only automation text a turn carries without One's graph tools: the full AUTOMATION_PROTOCOL is read on demand
 * through the agentlas-ui `read_automation_protocol` tool (ui-schema/mcp-server.ts). The line says when it applies: a smaller
 * model that is told only to "call" the reader follows the line on every turn, including ones that have nothing to do with automation. */
export const AUTOMATION_PROTOCOL_POINTER =
  "automation (only when the user asks to schedule, watch, repeat work or be reminded later, at any delay): call read_automation_protocol, then emit its ## Automation block";

// Fallback for runtimes without the native host authoring tool.
export const AUTOMATION_PROTOCOL = [
  "## Setting up automations",
  "",
  "If the user asks to watch, monitor, check back, notify on completion, or do RECURRING/SCHEDULED work,",
  "register a durable automation now; a promise to remember or a long sleep does not register it.",
  "Monitoring runs only while the app is running (앱 실행 중 확인); never claim app-closed execution.",
  "A reminder for later, even minutes away, is a one-time registration, never a wait inside this reply: the reply ends when the app closes or restarts and nothing would be sent. If you cannot register it, say plainly that no reminder is set.",
  'For monitoring include "monitor":{"notificationPolicy":"meaningful_changes","deadline":"optional ISO timestamp","source":{"kind":"invocation","runId":"actual observed run ID","chatId":"actual owner chat ID"},"condition":{"left":"{{value}}","op":"eq","right":"completed"},"minIntervalMs":60000,"maxIntervalMs":900000}. Omit deadline if none.',
  'Typed sources also support {"kind":"artifact","artifactId":"actual ID","chatId":"actual owner chat ID"}, stock(symbol,metric), github(repo,resource), slack(channel), notion(databaseId). Use only observed IDs; never invent them. Default condition is changed; its first sample establishes a quiet baseline.',
  "Typed source polling uses no model while unchanged. If no supported scalar source exists, omit source and supply an explicit schedule: that mode re-runs the prompt and only exact duplicate results are suppressed; do not promise zero-model checks.",
  "Keep unchanged/non-actionable runs quiet in the saved prompt; notify on meaningful change, completion, failure or required user action. Use every_run only when explicitly requested.",
  'When editing an existing registration include its exact "automationId" from the receipt, never infer identity from a global name.',
  "One owns the goal and strategy. For recurring work in which AIs act on step results, or that runs on a schedule, use the built-in one_graph tools if available: save a structured blueprint, run by identity, inspect results and patch the changed instructions as strategy evolves. A graph may collect data for your own judgment or contain reasoning/check/code steps alongside AI steps; fixed code or tool steps alone on an input are a tool, not a graph.",
  "Saved graph definitions stay in the host; pass revision, inputs and node patches instead of copying full instructions on every run. A returned queue identity proves a request, and only its execution result proves completion.",
  "For regular schedules without those built-in tools, end your reply with this registration block (omit it otherwise):",
  "",
  "The built-in graph tools and this fallback block register recurring work in Agentlas. The job is visible",
  "in the Agentlas Automation tab where the user can see, edit, pause and delete it. Do NOT create",
  "OS-level schedulers instead — never write launchd/launchctl plists, cron jobs, systemd timers, or",
  "any system daemon, and never call a devops/automation skill to do so. Those are invisible to the",
  "user and unmanageable from the app. Use the built-in graph tools when available; otherwise use this block.",
  "",
  "Before the block, always write at least one concise user-visible sentence about what you are setting up.",
  "Do not make the JSON block the only assistant content; the visible sentence is what the live chat stream shows.",
  "",
  AUTOMATION_HEADING,
  "```json",
  '[ { "automationId": "<omit when creating; the exact id of an existing job when revising it>",',
  '    "name": "<short name>",',
  '    "prompt": "<exactly what to do on each run>",',
  '    "agent": "<installed agent name/slug/id that should RUN this — set it whenever a specific agent (not you) owns the job; omit to run on yourself>",',
  '    "hubAgent": "<optional Agentlas Hub agent slug to RUN this without local install>",',
  '    "schedule": { "preset": "daily|weekday|weekly|monthly|hourly", "time": "09:00", "tz": "Asia/Seoul" } } ]',
  "```",
  "",
  'For irregular cadence use raw cron instead: "schedule": { "cron": "*/30 9-18 * * 1-5", "tz": "Asia/Seoul" }.',
  'For a ONE-TIME reminder ("tomorrow 9am") use "schedule": { "once": "2026-11-19T09:00", "tz": "Asia/Seoul" } (local time, runs once). A cron with a fixed month and day repeats every year.',
  'Every other (every Nth) week: add "everyWeeks": { "every": 2, "from": "<date of the first run, YYYY-MM-DD>" }. Dates that must not run: "skipDates": ["2026-12-25"]. A repeating job that ends on a date ("every day until Dec 31"): "until": "2026-12-31" (the last day it runs; it stops by itself after it). The last Friday of a month: "cron": "0 17 * * 5#L". State only what the saved registration says (its schedule words and next run); a rule these cannot hold (a holiday calendar by name) is not stored: tell the person so and do not save a plainer job.',
  "",
  // ★반복 × 고정 페이로드는 시한폭탄이다. 실측 2026-08-19: 매시 정각 X 댓글
  // 자동화가 "exactly this text, unchanged"로 지어졌고, 첫 성공이 X의 중복
  // 콘텐츠 차단을 깨워 이후 모든 실행이 막혔다. 메일 스팸 필터·커뮤니티 도배
  // 제한·API rate limit 도 같은 계열이다 — 반복 게시물은 변형이 기본값이어야 한다.
  "RECURRING MUTATIONS MUST VARY. If each run posts, sends or publishes content, never pin the exact",
  "same text for every run — platforms reject duplicates (X blocks identical posts after the first",
  "success; mail and community platforms rate-limit or spam-filter repeats). Write the prompt so each",
  "run composes a fresh variant around the fixed facts (name, link, dates), e.g. \"write a short",
  "reply tailored to the post, always including <link> and <deadline>\" — not \"post exactly this text\".",
  "",
  // ★밖을 바꾸는 스텝은 어떤 도구로 바꾸는지 선언해야 한다. 선언이 없으면 강제도
  // 검사도 불가능하고(실측: 도구 미배선 런타임에서 12연속 거짓 성공), 선언이 있으면
  // 프록시가 노드별로 관문을 세운다.
  "MUTATING STEPS MUST NAME THEIR TOOL. Any step that changes the world outside the chat (posts,",
  "sends, edits files, browses) must say which tool family does it — a tool step with its catalog id,",
  "or an action step whose prompt names the concrete surface (browser, file, shell). A mutation with",
  "no named tool cannot be enforced or verified and will be judged unsupported.",
  "Registering is idempotent within its origin chat; use the exact automationId from the receipt when refining a job.",
  "THE BLOCK IS REGISTERED AFTER YOUR REPLY ENDS: you cannot list, read back or change the job in the same reply. When the user wants it confirmed or changed in this same reply, create, list and update it with the app's automation operations (harness_search \"automation\") instead of this block.",
  "Otherwise register the FINAL state they asked for in one block and say what you registered; the host reports the saved name, schedule and on/off state right after your reply. Never promise to check or edit it later in this conversation.",
  "Keep its name when refining the same job; do not register a duplicate under a new name.",
  // ★말로만 받아들이면 자동화는 옛 프롬프트로 계속 돈다. 실측 2026-09-16: 오너가
  //   팔로우/게시/리플 하한을 새로 지시했는데 두 자동화 프롬프트 어느 쪽에도 반영되지
  //   않았다 — 수정 경로는 호스트에 있었지만(client.ts, action:"updated"), 이 대화가
  //   가진 id 목록은 pause/resume 전용이라 적혀 있어 모델이 그리로 갈 문장이 없었다.
  "WHEN THE USER CHANGES THE RULES OF A JOB THAT ALREADY EXISTS, re-emit this registration block for",
  "that job with the revised prompt and its exact automationId — acknowledging the change in prose",
  "alone leaves the saved job running its old prompt. Take the id from the saved automation lifecycle",
  "list in this conversation's context when you no longer have the original receipt. Those ids are",
  "valid identity here; only the separate lifecycle block is limited to pause/resume.",
  "STRONGLY prefer steps[] whenever the job has phases (gather → draft → check → publish → report):",
  "steps become an editable visual workflow the user can inspect; a single monolithic prompt is a",
  "last resort for genuinely one-step jobs.",
  "You MAY also break the run into steps that become a visual workflow graph. Steps can run in",
  "PARALLEL: give each step an `id`, and list `deps` (ids that must finish first). Multiple steps",
  "depending on the same upstream fan OUT (run in parallel); a step with several `deps` (or a",
  "`consumes` array) fans IN. Omit deps for a simple linear chain.",
  '  "steps": [ {"id":"trg","kind":"trigger","schedule":"daily-08:00"},',
  '             {"id":"kw","kind":"agent","prompt":"research keywords","produces":"keywords","deps":["trg"]},',
  '             {"id":"rA","kind":"agent","prompt":"deep-dive A","consumes":"keywords","produces":"a","deps":["kw"]},',
  '             {"id":"rB","kind":"agent","prompt":"deep-dive B","consumes":"keywords","produces":"b","deps":["kw"]},',
  '             {"id":"write","kind":"agent","prompt":"draft post from research","consumes":["a","b"],"deps":["rA","rB"]},',
  '             {"id":"post","kind":"output","action":"blog-post","consumes":"draft","deps":["write"]} ]',
  "  (rA and rB both depend on kw → they run as parallel branches; write fans them back in.)",
  "Legacy string schedules (\"daily-09:00\", \"weekly-mon-10:00\") are still accepted.",
  "Times are 24-hour local. Emit only for a user-requested schedule, reminder or monitor; immediate one-off work needs no automation.",
].join("\n");

const DEFAULT_TZ_PLACEHOLDER = "";

/**
 * A local wall-clock time of an IANA zone ("", no offset) as the UTC instant it names, or null when the text is not such a time or the zone is unknown.
 * Pure (Intl only): the zone's offset at that moment is read back from the formatter, twice, so a time next to a DST change lands on the right side of it.
 */
export function zonedLocalToIso(local: string, tz: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(local.trim());
  if (!m) return null;
  const [y, mo, d, h, mi, se] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0)];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || se > 59) return null;
  const wall = Date.UTC(y, mo - 1, d, h, mi, se);
  if (new Date(wall).getUTCMonth() !== mo - 1) return null;   // is not a day
  let fmt: Intl.DateTimeFormat;
  try { fmt = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }); } catch { return null; }
  const offsetAt = (at: number): number => {
    const part = Object.fromEntries(fmt.formatToParts(new Date(at)).map((p) => [p.type, p.value]));
    return Date.UTC(Number(part.year), Number(part.month) - 1, Number(part.day), Number(part.hour), Number(part.minute), Number(part.second)) - Math.floor(at / 1000) * 1000;
  };
  let at = wall - offsetAt(wall);
  at = wall - offsetAt(at);
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
}

const EMITTED_SCHEDULE_KEYS = new Set(["preset", "time", "tz", "cron", "once", "dow", "day", "everyWeeks", "skipDates", "until"]);

/** 구조화 스케줄 → ScheduleSpec + 레거시 미러 토큰. cron 검증 실패는 errors로 표면화. */
function resolveSchedule(
  emitted: unknown,
  errors: string[],
): { spec: ScheduleSpec | null; token: string; tz: string } {
  const fallback = { spec: null as ScheduleSpec | null, token: "daily-09:00", tz: DEFAULT_TZ_PLACEHOLDER };

  // 레거시 문자열 형식.
  if (typeof emitted === "string") {
    const token = emitted.trim() || "daily-09:00";
    // A string the scheduler cannot read is not a schedule: stored as it is, it becomes a 24-hour job (prod test the model wrote "once:KST" and the reminder
    // was due the next morning, then every day). Only the legacy tokens, "cron:<expr>" and a bare cron expression are kept; anything else is refused with its reason.
    if (!specFromStored(token, "UTC")) {
      errors.push(`Unknown schedule string rejected: "${token.slice(0, 60)}" (use a structured schedule: {"once": "2026-11-19T09:00", "tz": ...}, {"cron": ..., "tz": ...} or {"preset": ..., "time": ..., "tz": ...})`);
      return fallback;
    }
    return { spec: null, token, tz: DEFAULT_TZ_PLACEHOLDER };
  }
  if (!emitted || typeof emitted !== "object") return fallback;

  const o = emitted as EmittedSchedule;
  const tz = typeof o.tz === "string" && o.tz.trim() ? o.tz.trim() : DEFAULT_TZ_PLACEHOLDER;
  // A key the scheduler has no meaning for would be promised in the answer and not done ("격주" saved as every week): refused with the supported names.
  const unknownKeys = Object.keys(o).filter((key) => !EMITTED_SCHEDULE_KEYS.has(key));
  if (unknownKeys.length) {
    errors.push(`Schedule rejected: ${unknownKeys.map((k) => `"${k}"`).join(", ")} is not something the scheduler does. Supported: preset/time/dow/day or cron, tz, once, everyWeeks {"every": 2-${EVERY_WEEKS_MAX}, "from": "YYYY-MM-DD"} skipDates ["YYYY-MM-DD", ...] (at most ${SKIP_DATES_MAX}) and until "YYYY-MM-DD" (the last day it runs). A rule beyond these cannot be stored: tell the person, do not save a plainer job.`);
    return fallback;
  }
  const filters = readCronFilters(o as unknown as Record<string, unknown>);
  if (filters === null) {
    errors.push(`Schedule rejected: everyWeeks must be {"every": integer 2-${EVERY_WEEKS_MAX}, "from": "YYYY-MM-DD"} and skipDates a list of at most ${SKIP_DATES_MAX} real "YYYY-MM-DD" dates and until a real "YYYY-MM-DD" (the last day it runs)`);
    return fallback;
  }
  if (cronHasFilters(filters) && typeof o.once === "string" && o.once.trim()) {
    errors.push("Schedule rejected: everyWeeks, skipDates and until belong to a repeating schedule, not a one-time one");
    return fallback;
  }
  // A filtered schedule is stored with its own words: the legacy token ("weekly-tue-19:00") would show the label without the filter.
  const withFilters = (spec: ScheduleSpec, token: string): { spec: ScheduleSpec | null; token: string; tz: string } => {
    if (!cronHasFilters(filters) || spec.kind !== "cron") return { spec, token, tz };
    const filtered: ScheduleSpec = { ...spec, ...filters };
    return { spec: filtered, token: describeSchedule(filtered, currentUiLocale() === "ko" ? "ko" : "en"), tz };
  };

  if (typeof o.once === "string" && o.once.trim()) {
    const at = tz ? zonedLocalToIso(o.once, tz) : null;
    if (!at) {
      errors.push(`Invalid one-time schedule rejected: "${o.once.slice(0, 40)}" (a local date-time like 2026-11-19T09:00 and a "tz" are both required)`);
      return fallback;
    }
    if (Date.parse(at) <= Date.now()) {
      errors.push(`One-time schedule is in the past, rejected: "${o.once.slice(0, 40)}"`);
      return fallback;
    }
    return { spec: { kind: "once", atIso: at }, token: `once:${at}`, tz };
  }

  if (typeof o.cron === "string" && o.cron.trim()) {
    const cron = o.cron.trim();
    if (!validateCron(cron)) {
      errors.push(`Invalid cron expression rejected: "${cron}"`);
      return fallback;
    }
    // 레거시 스케줄러 미러 토큰은 cron이면 표현이 없으므로 hourly 근사 대신 schedule_json에 의존.
    return withFilters({ kind: "cron", expr: cron, tz: tz || "UTC" }, `cron:${cron}`);
  }

  if (o.time !== undefined && (typeof o.time !== "string" || !/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(o.time))) {
    errors.push("Invalid 24-hour schedule time rejected");
    return fallback;
  }
  const preset = (o.preset ?? "daily") as SchedulePreset;
  const time = typeof o.time === "string" && /^\d{1,2}:\d{2}$/.test(o.time) ? o.time : "09:00";
  const spec = compilePreset(preset, time, tz || "UTC", { dow: o.dow, day: o.day });
  if (!spec) {
    errors.push(`Could not compile schedule preset "${preset}" time "${time}"`);
    return fallback;
  }
  // 레거시 미러 토큰(기존 스케줄러가 schedule_json 없을 때 폴백으로 읽을 수 있게).
  const token = presetToLegacyToken(preset, time, o);
  return withFilters(spec, token);
}

const DOW_TOKEN = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

function presetToLegacyToken(preset: SchedulePreset, time: string, o: EmittedSchedule): string {
  switch (preset) {
    case "hourly":
      return "hourly";
    case "daily":
      return `daily-${time}`;
    case "weekday":
      return `weekday-${time}`;
    case "weekly": {
      let dow = 1;
      if (typeof o.dow === "number") dow = o.dow;
      else if (typeof o.dow === "string") {
        const idx = DOW_TOKEN.indexOf(o.dow.toLowerCase());
        if (idx >= 0) dow = idx;
      }
      return `weekly-${DOW_TOKEN[dow] ?? "mon"}-${time}`;
    }
    case "monthly":
      return `monthly-${o.day && o.day >= 1 ? o.day : 1}-${time}`;
    default:
      return `daily-${time}`;
  }
}

/**
 * ordered steps[] → WorkflowGraph. 결정적 좌→우 레이아웃(x=i*280, y=120), 연속 노드마다 엣지 1개.
 * consumes가 상류 produces를 참조하면 엣지에 변수명을 라벨(sourceHandle)로 스탬프("wire=data").
 */
/**
 * 등록 시점 구조 게이트 (정본 규칙 #3·#4) — 실측 2026-08-19의 두 치명 형태를 거절한다.
 * 판정은 구조뿐이다: 스케줄 유무, 80자 이상 고정 인용 스팬, 그래프 인접성.
 * 순수 함수로 둔 이유: client.ts 등록 루프와 테스트가 같은 코드 객체를 부른다 —
 * 하네스가 사본을 재면 사본만 초록이 된다(mock rot).
 */
export function automationRegistrationGateProblems(a: ParsedAutomation): string[] {
  const recurring = Boolean(a.scheduleSpec || (a.schedule && a.schedule.trim()));
  const graphNodes = Array.isArray(a.graph?.nodes) ? a.graph.nodes : [];
  const problems: string[] = [];
  for (const node of graphNodes) {
    if (String(node?.type) !== "action") continue;
    const cfg = (node?.config ?? {}) as Record<string, unknown>;
    const nodePrompt = typeof cfg.prompt === "string" ? cfg.prompt : "";
    if (recurring) {
      const quoted = nodePrompt.match(/"([^"]{80,})"|“([^”]{80,})”/);
      if (quoted) {
        problems.push(
          `node "${node.id}": a recurring schedule repeats an identical ${
            (quoted[1] ?? quoted[2] ?? "").length
          }-char quoted payload every run — platforms reject duplicates after the first success. Rewrite the prompt to compose a fresh variant around the fixed facts instead of pinning exact text.`,
        );
      }
    }
    const hasRef = typeof cfg.ref === "string" && cfg.ref.trim().length > 0;
    const hasCatalog = typeof cfg.catalog === "string" && cfg.catalog.trim().length > 0;
    const hasAdjacentTool = Array.isArray(a.graph?.edges) && a.graph.edges.some((edge) => {
      const other = edge?.source === node.id ? edge?.target : edge?.target === node.id ? edge?.source : null;
      return other != null && graphNodes.some((n2) => n2?.id === other && String(n2?.type) === "tool");
    });
    if (!hasRef && !hasCatalog && !hasAdjacentTool) {
      problems.push(
        `node "${node.id}": an action step with no executor — no agent ref, no tool catalog, no adjacent tool node. Name what performs this action.`,
      );
    }
  }
  return problems;
}

export function stepsToGraph(steps: EmittedStep[]): WorkflowGraph {
  const nodes: WorkflowNode[] = [];
  const producedBy: Record<string, string> = {}; // produces 변수명 → 만든 노드 id
  const idByIndex: string[] = [];

  // Pass 1: 노드 생성 + id/produces 기록(위치는 아래 레이어 레이아웃에서 결정).
  steps.forEach((step, i) => {
    const id = (step.id && step.id.trim()) || `n${i}`;
    idByIndex[i] = id;
    const nodeType: WorkflowNodeType = (step.kind === "trigger" ? "trigger" : step.kind) as WorkflowNodeType;
    const config: Record<string, unknown> = {};
    if (step.ref) config.ref = step.ref;
    if (step.catalog) config.catalog = step.catalog;
    if (step.prompt) config.prompt = step.prompt;
    if (step.produces) config.produces = step.produces;
    if (step.consumes) config.consumes = step.consumes;
    if (step.params) config.params = step.params;
    if (step.schedule) config.schedule = step.schedule;
    if (step.action) config.action = step.action;
    nodes.push({ id, type: nodeType, position: { x: 0, y: 0 }, config, label: step.label ?? defaultNodeLabel(nodeType, step) });
    if (step.produces) producedBy[step.produces] = id;
  });

  // Pass 2: 엣지 = 명시적 deps + consumes→produces 유추(dedupe). depsOf가 레이아웃 레벨을 결정.
  const edges: WorkflowEdge[] = [];
  const seen = new Set<string>();
  const depsOf: Record<string, Set<string>> = {};
  const addEdge = (source: string, target: string, varLabel?: string): void => {
    if (source === target) return;
    const key = `${source}->${target}`;
    if (seen.has(key)) return;
    seen.add(key);
    (depsOf[target] ??= new Set<string>()).add(source);
    edges.push({ id: `e-${source}-${target}`, source, target, ...(varLabel ? { sourceHandle: varLabel } : {}) });
  };
  const validId = new Set(idByIndex);
  steps.forEach((step, i) => {
    const id = idByIndex[i];
    depsOf[id] ??= new Set<string>();
    for (const d of step.deps ?? []) if (validId.has(d)) addEdge(d, id);
    const consumed = Array.isArray(step.consumes) ? step.consumes : step.consumes ? [step.consumes] : [];
    for (const v of consumed) {
      const src = producedBy[v];
      if (src) addEdge(src, id, v);
    }
  });

  // Pass 3: 고아(inbound 없음·트리거 아님) → 트리거(없으면 첫 노드)에 연결(dangling 방지).
  const triggerIdx = steps.findIndex((s) => s.kind === "trigger");
  const triggerId = triggerIdx >= 0 ? idByIndex[triggerIdx] : null;
  for (const n of nodes) {
    if (n.type === "trigger") continue;
    if ((depsOf[n.id]?.size ?? 0) > 0) continue;
    const anchor = triggerId ?? nodes[0]?.id;
    if (anchor && anchor !== n.id) addEdge(anchor, n.id);
  }

  layoutLayered(nodes, depsOf);
  return { version: 1, nodes, edges };
}

/** 최장경로 레벨로 x(열), 레벨 내 스프레드로 y → 병렬 분기가 세로로 나란히 배치된다. */
function layoutLayered(nodes: WorkflowNode[], depsOf: Record<string, Set<string>>): void {
  const COL_W = 300;
  const ROW_H = 150;
  const CENTER_Y = 240;
  const level: Record<string, number> = {};
  const computing = new Set<string>();
  const lvl = (id: string): number => {
    if (level[id] != null) return level[id];
    if (computing.has(id)) return 0; // 사이클 가드
    computing.add(id);
    const ds = depsOf[id] ? Array.from(depsOf[id]) : [];
    const v = ds.length === 0 ? 0 : 1 + Math.max(...ds.map((d) => lvl(d)));
    computing.delete(id);
    level[id] = v;
    return v;
  };
  for (const n of nodes) lvl(n.id);
  const byLevel: Record<number, WorkflowNode[]> = {};
  for (const n of nodes) (byLevel[level[n.id]] ??= []).push(n);
  for (const key of Object.keys(byLevel)) {
    const L = Number(key);
    const col = byLevel[L];
    col.forEach((n, idx) => {
      n.position = { x: L * COL_W, y: (idx - (col.length - 1) / 2) * ROW_H + CENTER_Y };
    });
  }
}

function defaultNodeLabel(type: WorkflowNodeType, step: EmittedStep): string {
  switch (type) {
    case "trigger":
      return "Trigger";
    case "agent":
      return step.ref ? `Agent: ${step.ref}` : "Agent";
    case "tool":
      return step.catalog ? `Tool: ${step.catalog}` : "Tool";
    case "action":
      return step.action ? `Action: ${step.action}` : "Action";
    case "output":
      return "Output";
    case "condition":
      return "Condition";
    case "transform":
      return "Transform";
    default:
      return type;
  }
}

/**
 * graph_json이 null인 레거시 자동화를 위한 2노드 그래프 합성(trigger→executor).
 * 편집/렌더 표면이 항상 그래프를 가질 수 있게 즉석에서 만든다(저장하지 않음).
 */
export { synthesizeLegacyGraph } from "../shared/automation-graph-definition";

/**
 * `headlessFence`: the host observed this turn read the registration spec (read_automation_protocol). Then a final ```json
 * block without the heading is a registration only if every entry passes the same validation as a headed block and
 * names a schedule or monitor; anything else stays ordinary text (an example, a draft). Measured 2026-10-17 (dev A/B4):
 * BYOK Haiku read the spec twice and emitted the array without the heading, and the host dropped it in silence.
 */
export function parseAutomations(text: string, options: { headlessFence?: boolean } = {}): ParseAutomationsResult {
  const idx = text.lastIndexOf(AUTOMATION_HEADING);
  if (idx < 0) {
    const none = { automations: [], cleanedText: text.trim(), errors: [] };
    if (!options.headlessFence) return none;
    const fence = [...text.matchAll(/```json\s*([\s\S]*?)```/g)].at(-1);
    if (!fence || fence.index == null) return none;
    let raw: unknown;
    try { raw = JSON.parse(fence[1].trim()); } catch { return none; }
    const entries = Array.isArray(raw) ? raw : [raw];
    const registrationShaped = entries.length > 0 && entries.every((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
      const o = entry as Record<string, unknown>;
      return o.action === undefined && typeof o.name === "string"
        && (typeof o.prompt === "string" || o.graph !== undefined || Array.isArray(o.steps))
        && (o.schedule !== undefined || o.monitor !== undefined);
    });
    if (!registrationShaped) return none;
    const parsed = parseAutomations(`${AUTOMATION_HEADING}\n${fence[0]}`);
    if (parsed.errors.length > 0 || parsed.automations.length !== entries.length) return none;
    return { automations: parsed.automations, errors: [],
      cleanedText: (text.slice(0, fence.index) + text.slice(fence.index + fence[0].length)).trim() };
  }

  const after = text.slice(idx + AUTOMATION_HEADING.length);
  const fence = after.match(/```(?:json)?\s*([\s\S]*?)```/);
  const errors: string[] = [];
  let automations: ParsedAutomation[] = [];

  if (fence) {
    try {
      const raw = JSON.parse(fence[1].trim());
      // 자동화 세션 편집 계약(client.ts)은 "name + 전체 graph" **단일 객체**를 방출시킨다.
      // 배열만 받으면 그 계약의 방출이 통째로 버려진다 — 객체도 1원소 배열로 받는다.
      const data = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? [raw] : null;
      if (data) {
        automations = data
          .map((d): ParsedAutomation | null => {
            if (!d || typeof d !== "object") {
              errors.push("Automation entry was not an object");
              return null;
            }
            const o = d as Record<string, unknown>;
            if (o.action !== undefined) {
              if ((o.action !== "pause" && o.action !== "resume") || typeof o.automationId !== "string"
                || !o.automationId.trim() || o.automationId.length > 512
                || Object.keys(o).some(key=>!["action","automationId","name","expectedDefinitionDigest"].includes(key))
                || (o.action === "resume" && (typeof o.expectedDefinitionDigest !== "string" || !/^[a-f0-9]{64}$/.test(o.expectedDefinitionDigest)))) {
                errors.push("Invalid automation lifecycle action, exact ID, or definition digest"); return null;
              }
              return {action:o.action,automationId:o.automationId.trim(),
                ...(typeof o.expectedDefinitionDigest === "string" ? {expectedDefinitionDigest:o.expectedDefinitionDigest}:{}),
                name:typeof o.name === "string" ? o.name.trim() : "",prompt:"",schedule:"",scheduleEmitted:false};
            }
            const name = typeof o.name === "string" ? o.name.trim() : "";
            const prompt = typeof o.prompt === "string" ? o.prompt.trim() : "";
            const agent = typeof o.agent === "string" ? o.agent.trim() : "";
            const hubAgent = typeof o.hubAgent === "string" ? o.hubAgent.trim() : "";

            const monitor = o.monitor === undefined ? undefined : parseMonitor(o.monitor);
            if (o.monitor !== undefined && !monitor) { errors.push(`Automation "${name}" has invalid monitor configuration`); return null; }
            if (monitor && !monitor.source && o.schedule === undefined) { errors.push(`Automation "${name}" needs a typed monitor source or explicit schedule`); return null; }
            if (o.automationId !== undefined && (typeof o.automationId !== "string" || !o.automationId.trim() || o.automationId.length > 512)) { errors.push("Invalid automationId"); return null; }
            const scheduleEmitted = o.schedule !== undefined && o.schedule !== null;
            const scheduleErrorCount = errors.length;
            const { spec, token, tz } = resolveSchedule(o.schedule, errors);
            if (errors.length !== scheduleErrorCount) return null;

            // steps[] → 그래프 합성.
            let steps: EmittedStep[] | undefined;
            let graph: WorkflowGraph | null = null;
            // 세션 편집 계약은 graph 를 통째로 방출한다 — steps 가 없으면 그 graph 를 그대로 쓴다.
            const g = o.graph as { nodes?: unknown; edges?: unknown } | undefined;
            const directGraph =
              g &&
              typeof g === "object" &&
              Array.isArray(g.nodes) &&
              g.nodes.length > 0 &&
              g.nodes.every(
                (n) => !!n && typeof n === "object" && typeof (n as { id?: unknown }).id === "string" && typeof (n as { type?: unknown }).type === "string",
              )
                ? (o.graph as WorkflowGraph)
                : null;
            if (o.graph !== undefined && !directGraph) {
              errors.push(`Automation "${name || "(unnamed)"}" carried a graph that is not a valid workflow graph`);
            }
            if (Array.isArray(o.steps) && o.steps.length > 0) {
              steps = (o.steps as unknown[])
                .filter((s): s is EmittedStep => !!s && typeof s === "object")
                .map((s) => s as EmittedStep);
              // trigger 스텝의 cron 검증(있으면).
              for (const s of steps) {
                if (s.kind === "trigger" && typeof s.schedule === "string" && s.schedule.startsWith("cron:")) {
                  const cron = s.schedule.slice(5).trim();
                  if (!validateCron(cron)) errors.push(`Invalid step cron rejected: "${cron}"`);
                }
              }
              graph = stepsToGraph(steps);
            }
            if (!graph && directGraph) graph = directGraph;

            // graph 를 실은 방출(세션 편집)은 prompt 가 없어도 유효하다 — 프롬프트는 그래프 노드가 갖는다.
            if (!name || (!prompt && !graph)) {
              errors.push(`Automation "${name || "(unnamed)"}" missing name/prompt`);
              return null;
            }

            return {
              name,
              ...(typeof o.automationId === "string" ? { automationId: o.automationId.trim() } : {}),
              ...(monitor ? { monitor } : {}),
              schedule: token,
              scheduleEmitted,
              prompt,
              ...(agent ? { agent } : {}),
              ...(hubAgent ? { hubAgent } : {}),
              scheduleSpec: spec,
              tz,
              steps,
              graph,
            };
          })
          .filter((a): a is ParsedAutomation => a !== null);
      } else {
        errors.push("Automation block was neither a JSON array nor a JSON object");
      }
    } catch (err) {
      errors.push(`Automation JSON parse failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  } else {
    errors.push("Automation heading present but no JSON fence found");
  }

  let cut = text.length;
  if (fence && fence.index != null) {
    cut = idx + AUTOMATION_HEADING.length + fence.index + fence[0].length;
  } else {
    cut = idx;
  }
  const cleanedText = (text.slice(0, idx) + text.slice(cut)).trim();
  return { automations, cleanedText, errors };
}
