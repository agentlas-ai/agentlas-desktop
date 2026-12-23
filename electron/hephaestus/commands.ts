// Hephaestus 고수준 명령 래퍼.
//
// 데스크탑 기능 ↔ 엔진 서브커맨드 매핑을 한 곳에 모은다. bin/hephaestus(bash)의 디스패치를
// 그대로 따른다(프로그래matic JSON 명령만 사용; hep-build 같은 LLM-라우팅 텍스트 surface 는
// 데스크탑 런타임 + 빌더 에이전트 프롬프트로 별도 구동한다 — builder.ts 참조).
import { runHephaestus, type HephaestusResult, type HephaestusRunOptions } from "./engine";
import { currentUiLocale } from "../ui-locale";
import { hephaestusRootDetail, readHephaestusVersion } from "./root";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type UploadVisibility = "private-link" | "marketplace";

type PositionalKind = "query" | "folder" | "shortcut" | "slug" | "agent" | "context" | "directory" | "version";

const POSITIONAL_LABEL: Record<PositionalKind, { ko: string; en: string }> = {
  query: { ko: "쿼리", en: "query" },
  folder: { ko: "폴더", en: "folder" },
  shortcut: { ko: "숏컷", en: "shortcut" },
  slug: { ko: "슬러그", en: "slug" },
  agent: { ko: "에이전트", en: "agent" },
  context: { ko: "컨텍스트", en: "context" },
  directory: { ko: "디렉터리", en: "directory" },
  version: { ko: "버전", en: "version" },
};

export interface CoreStormbreakerHarness {
  schema_version: "agentlas.stormbreaker.goal-ultracode-harness.v1";
  harness_id: "agentlas-core/stormbreaker-goal-ultracode";
  owner: string;
  mode: "stormbreaker-goal-ultracode";
  system_prompt: string;
  prompt_sha256: string;
  host_rule: string;
  inventory_rule: string;
  completion_rule: string;
}

function validateCoreStormbreakerHarness(value: unknown): CoreStormbreakerHarness {
  const harness = value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
  if (
    !harness ||
    harness.schema_version !== "agentlas.stormbreaker.goal-ultracode-harness.v1" ||
    harness.harness_id !== "agentlas-core/stormbreaker-goal-ultracode" ||
    harness.mode !== "stormbreaker-goal-ultracode" ||
    typeof harness.system_prompt !== "string" ||
    !harness.system_prompt.trim() ||
    typeof harness.prompt_sha256 !== "string"
  ) {
    throw new Error("Installed Agentlas Core returned an invalid Stormbreaker harness contract.");
  }
  const digest = createHash("sha256").update(harness.system_prompt, "utf8").digest("hex");
  if (digest !== harness.prompt_sha256) {
    throw new Error("Installed Agentlas Core Stormbreaker harness failed its SHA-256 integrity check.");
  }
  if (
    harness.system_prompt.split("GOAL MODE:").length - 1 !== 1 ||
    harness.system_prompt.split("ULTRACODE MODE:").length - 1 !== 1
  ) {
    throw new Error("Installed Agentlas Core harness must contain exactly one Goal mode and one UltraCode mode.");
  }
  return harness as unknown as CoreStormbreakerHarness;
}

/*
 * The contract is a constant of the installed engine, yet every Goal turn started Python (0.67 s) to read it. It is read
 * again when the engine that answers, its version or either of the two files the text is made from changes. Only a
 * validated answer is kept, and an engine whose files cannot be seen is always asked.
 */
let keptHarness: { engine: string; harness: CoreStormbreakerHarness } | null = null;

function harnessEngine(): string | null {
  try {
    const detail = hephaestusRootDetail();
    if (!detail) return null;
    const files = ["networking/stormbreaker_harness.py", "prompt_order.py"].map((name) => {
      const stat = fs.statSync(path.join(detail.root, "agentlas_cloud", name));
      return [stat.ino, stat.size, stat.mtimeMs];
    });
    return JSON.stringify([fs.realpathSync.native(detail.root), readHephaestusVersion(detail.root), files]);
  } catch {
    return null;
  }
}

/** Load the one canonical Goal + UltraCode prompt from the installed Agentlas Core. */
export async function stormbreakerHarness(
  opts: HephaestusRunOptions = {},
): Promise<CoreStormbreakerHarness> {
  const engine = harnessEngine();
  if (engine && keptHarness?.engine === engine) return { ...keptHarness.harness };
  const result = await runHephaestus("agentlas_cloud", ["stormbreaker", "harness"], {
    timeoutMs: 30_000,
    ...opts,
  });
  if (!result.ok || !result.json) {
    throw new Error(
      result.error || result.stderr.trim() || "Installed Agentlas Core Stormbreaker harness is unavailable.",
    );
  }
  const harness = validateCoreStormbreakerHarness(result.json);
  // An engine that was replaced while it answered is not remembered under either name.
  if (engine && harnessEngine() === engine) keptHarness = { engine, harness };
  return { ...harness };
}

/** 엔진 argparse 가 '-' 로 시작하는 위치 인자를 플래그로 오해석하는 것을 막는다(인자 인젝션 방어).
 *  cross-spawn 은 shell 을 안 쓰므로 OS 메타문자 인젝션은 불가하나, 엔진 CLI 플래그 변조는 가능하다. */
function assertPositional(value: string, kind: PositionalKind, index?: number): string {
  const v = String(value ?? "");
  if (v.startsWith("-")) {
    const ko = currentUiLocale() === "ko";
    const label = POSITIONAL_LABEL[kind][ko ? "ko" : "en"] + (index != null ? `[${index}]` : "");
    throw new Error(
      ko ? `잘못된 ${label}: '-' 로 시작할 수 없습니다.` : `Invalid ${label}: cannot start with '-'.`,
    );
  }
  return v;
}

/**
 * Stormbreaker 실행: 쿼리를 라우팅하고 가능한 pipeline execution_fabric 을 견고-실행한다.
 * bin/hephaestus 의 `route <q> --auto-run` 경로(= run_stormbreaker_query)와 동일.
 */
export function stormbreakerRun(
  query: string,
  opts: {
    project?: string;
    runtime?: string;
    background?: boolean;
    researchEvidence?: boolean;
    allowLocal?: boolean;
  } & HephaestusRunOptions = {},
): Promise<HephaestusResult> {
  const args = ["route", assertPositional(query, "query"), "--project", opts.project ?? ".", "--runtime", opts.runtime ?? "terminal", "--auto-run"];
  if (opts.background) args.push("--background");
  if (opts.researchEvidence) args.push("--research-evidence");
  if (opts.allowLocal) args.push("--allow-local-routing");
  return runHephaestus("agentlas_cloud", args, opts);
}

/**
 * 순수 라우팅(실행 없음) — 어떤 에이전트/파이프라인이 선택되는지만 확인.
 * Stormbreaker 슈퍼바이저가 invoke 전 "scope/route" 미리보기를 띄울 때 사용.
 */
export function routeOnly(
  query: string,
  opts: {
    project?: string;
    runtime?: string;
    hubOnly?: boolean;
    noHub?: boolean;
    scope?: "network" | "cloud";
    allowLocal?: boolean;
  } & HephaestusRunOptions = {},
): Promise<HephaestusResult> {
  const args = ["route", assertPositional(query, "query"), "--project", opts.project ?? ".", "--runtime", opts.runtime ?? "terminal"];
  if (opts.hubOnly) args.push("--hub-only");
  if (opts.noHub) args.push("--no-hub"); // 오프라인-안전: Hub 네트워크 호출 생략(로컬 라우팅만)
  if (opts.scope) args.push("--scope", opts.scope);
  if (opts.allowLocal) args.push("--allow-local-routing");
  return runHephaestus("agentlas_cloud", args, { timeoutMs: 120_000, ...opts });
}

/** Stormbreaker 런 저널 검사: status|verify|repair|gate. 재개/감사에 사용. */
export function stormbreakerJournal(
  action: "status" | "verify" | "repair" | "gate",
  opts: { runId?: string; project?: string } & HephaestusRunOptions = {},
): Promise<HephaestusResult> {
  const args = ["stormbreaker", "journal", action, "--project", opts.project ?? "."];
  if (opts.runId) args.push("--run-id", opts.runId);
  return runHephaestus("agentlas_cloud", args, { timeoutMs: 60_000, ...opts });
}

/** hep-search: Cloud + Hub 후보를 보여줌(실행 없음). 마켓플레이스/허브 검색에 사용. */
export function hepSearch(
  query: string,
  opts: { limit?: number; project?: string; runtime?: string } & HephaestusRunOptions = {},
): Promise<HephaestusResult> {
  const args = ["search", assertPositional(query, "query"), "--project", opts.project ?? ".", "--runtime", opts.runtime ?? "terminal"];
  if (opts.limit) args.push("--limit", String(opts.limit));
  return runHephaestus("agentlas_cloud", args, { timeoutMs: 120_000, ...opts });
}

/** hep-call: 명시적으로 지정된 Hub/cloud 에이전트를 준비.
 *
 *  `version`은 packageHash 핀이다. 미지정이면 엔진 기본값 "latest" — 즉 작성자가 재게시하면
 *  같은 자동화가 예고 없이 다른 지시문으로 돈다. CLI(`--version`)와 서버는 원래부터 핀을
 *  지원했는데 이 함수만 인자를 안 넘겨서, 데스크탑 경로 전체가 latest에 묶여 있었다.
 *  주의: 핀은 exact-match-or-fail이다(서버가 version_mismatch로 거절). 옛 버전을 서빙하는
 *  게 아니라 "내가 아는 그 버전이 맞나"를 단언하는 것 — 재게시 시 조용한 drift 대신 명시적 실패. */
/**
 * `hepCall` 의 인자 조립. 순수 함수로 분리해 **실제로 검사할 수 있게** 한다.
 *
 * 이 계열의 결함(하이픈으로 시작하는 프롬프트가 호출을 죽임)은 소스 문자열 검사로는
 * 안 잡힌다 — 코드가 존재하는지가 아니라 **어떤 argv 가 나오는지**가 계약이기 때문이다.
 */
export function buildHepCallArgs(
  agents: string,
  context: string[],
  opts: { project?: string; runtime?: string; version?: string } = {},
): string[] {
  /*
   * 사용자 프롬프트는 위치 인자로 넘기지 않는다.
   *
   * `assertPositional` 이 `-` 로 시작하는 값을 거부하는 것 자체는 옳다 — argparse 가
   * 그걸 플래그로 읽고 exit 2 로 죽기 때문이다. 문제는 **거부 대상이 사용자가 친
   * 문장**이었다는 것이다. 채팅에 `- 이거 요약해줘` 라고 쓰면 Hub/Cloud 에이전트
   * 호출이 통째로 예외를 던졌다( 확인). 목록 항목을 하이픈으로 시작하는 것은
   * 흔한 글쓰기이지 잘못된 입력이 아니다.
   *
   * Core 는 이 목적의 경로를 이미 갖고 있다 — `call --context <text>`
   * (`agentlas_cloud/cli.py:496`, "alternative to positional context"). 플래그 값이라
   * argparse 가 내용을 해석하지 않는다. 여러 조각은 Core 가 위치 인자들을 합치던 것과
   * 같게 줄바꿈으로 잇는다.
   */
  const contextText = context.join("\n");
  const args = [
    "call",
    assertPositional(agents, "agent"),
    "--project",
    opts.project ?? ".",
    "--runtime",
    opts.runtime ?? "terminal",
  ];
  if (contextText) args.push("--context", contextText);
  if (opts.version) args.push("--version", assertPositional(opts.version, "version"));
  return args;
}

export function hepCall(
  agents: string,
  context: string[],
  opts: { project?: string; runtime?: string; version?: string } & HephaestusRunOptions = {},
): Promise<HephaestusResult> {
  // Agentlas 2.0 D6-2: the desktop's door judged this call; the engine's own registered-door stays off for it (agents/usability.ts engineHostGateEnv; switch off: no change).
  const gate = (require("../agents/usability") as typeof import("../agents/usability")).engineHostGateEnv(); // eslint-disable-line @typescript-eslint/no-require-imports
  // The paid cloud computer has no engine sign-in and must never open a sign-in window: its Hub calls go through the managed relay (managed-one/hub-link.ts,
  // the engine's hub_url), which signs them with the host's own bearer. A refusal there is final, not a prompt.
  const managed = (require("../managed-one/auth") as typeof import("../managed-one/auth")).wasManagedOneConfigured() ? { HEPHAESTUS_AUTO_AUTH: "0" } : {}; // eslint-disable-line @typescript-eslint/no-require-imports
  const env = { ...managed, ...gate, ...opts.env };
  return runHephaestus("agentlas_cloud", buildHepCallArgs(agents, context, opts), {
    timeoutMs: 180_000,
    ...opts,
    ...(Object.keys(env).length ? { env } : {}),
  });
}

/**
 * hep-network: Hub GUI 숏컷(studio 등) 시도 → 실패 시 Hub 라우팅 자동실행.
 * bin/hephaestus 의 hep-network 분기를 그대로 재현한다.
 */
export async function hepNetwork(
  query: string,
  opts: { project?: string; autoRun?: boolean; detach?: boolean; noOpen?: boolean } & HephaestusRunOptions = {},
): Promise<HephaestusResult> {
  // 1) GUI 숏컷 먼저 시도(패키지된 GUI 숏컷)
  const gui = await localGui(query, { detach: opts.detach ?? true, noOpen: opts.noOpen, ...opts });
  // exit 4 == 숏컷 없음 → 라우팅 폴백. 그 외 성공/실패는 그대로 반환.
  if (gui.exitCode !== 4 && (gui.ok || gui.exitCode !== null)) {
    if (gui.ok || gui.json) return gui;
  }
  const args = ["route", assertPositional(query, "query"), "--project", opts.project ?? ".", "--hub-only", "--scope", "network"];
  if (opts.autoRun ?? true) args.push("--auto-run", "--background");
  return runHephaestus("agentlas_cloud", args, { timeoutMs: 180_000, ...opts });
}

/** local-gui: 패키지된 GUI 숏컷(스튜디오 등) 복원/실행. studio 메뉴 연결에 사용. */
export function localGui(
  shortcut: string,
  opts: { detach?: boolean; noOpen?: boolean } & HephaestusRunOptions = {},
): Promise<HephaestusResult> {
  const args = ["local-gui", assertPositional(shortcut, "shortcut")];
  if (opts.detach) args.push("--detach");
  if (opts.noOpen) args.push("--no-open");
  return runHephaestus("agentlas_cloud", args, { timeoutMs: 120_000, ...opts });
}

/** publish: 검토된 에이전트 폴더를 Cloud(private-link) 또는 Hub(marketplace)에 등록. */
/*
 * 엔진 계정 상태 / 엔진 로그인.
 *
 * 데스크탑과 엔진은 **서로 다른 자격증명**을 쓴다. 데스크탑은 `agentlas_session` 쿠키를
 * OS 키체인으로 감싸 보관하고(`electron/auth.ts`), 엔진은 OAuth **access token** 을
 * `~/.agentlas/auth/<host>.json` 에 둔다(`agentlas_cloud/auth.py`). 엔진은 쿠키를 받지
 * 않고 `Authorization: Bearer` 만 쓴다 — 그래서 데스크탑 세션을 그대로 넘겨줄 수 없다.
 *
 * 엔진은 수정 대상이 아니므로, 합칠 수 있는 지점은 **사용자 경험**이다. 예전에는 Publish
 * 도중 엔진이 제멋대로 브라우저를 띄웠다(오늘 `--no-open` 으로 차단). 대신 데스크탑이
 * 엔진 로그인 상태를 알고, 필요할 때 사용자가 **한 번 의도적으로** 끝내게 한다.
 *
 * 로그인은 브라우저 PKCE 라 시간이 걸린다. 이미 브라우저에 로그인돼 있으면 한 번 눌러
 * 끝난다. 토큰은 엔진이 자기 파일에 쓰고, 데스크탑은 값을 보지도 저장하지도 않는다.
 */
export function hepAuthStatus(opts: HephaestusRunOptions = {}): Promise<HephaestusResult> {
  return runHephaestus("agentlas_cloud", ["auth", "status"], { timeoutMs: 20_000, ...opts });
}

export function hepAuthLogin(opts: HephaestusRunOptions = {}): Promise<HephaestusResult> {
  // 200초: Core 기본 대기 180초 + 여유. 사용자가 브라우저에서 승인할 시간이다.
  return runHephaestus("agentlas_cloud", ["auth", "login", "--timeout", "180"], {
    timeoutMs: 200_000,
    ...opts,
  });
}

export function hepPublish(
  folder: string,
  visibility: UploadVisibility,
  opts: { dryRun?: boolean; noOpen?: boolean; slug?: string; baseUrl?: string } & HephaestusRunOptions = {},
): Promise<HephaestusResult> {
  const args = ["publish", assertPositional(folder, "folder"), "--visibility", visibility];
  if (opts.dryRun) args.push("--dry-run");
  if (opts.noOpen) args.push("--no-open");
  if (opts.slug) args.push("--slug", assertPositional(opts.slug, "slug"));
  if (opts.baseUrl) args.push("--base-url", opts.baseUrl);
  return runHephaestus("agentlas_cloud", args, { timeoutMs: 300_000, ...opts });
}

/** package: 업로드 전 패키징 + 정적 검토(리뷰 리포트 JSON). */
export function hepPackage(
  folder: string,
  opts: { visibility?: UploadVisibility } & HephaestusRunOptions = {},
): Promise<HephaestusResult> {
  const args = ["package", assertPositional(folder, "folder")];
  if (opts.visibility) args.push("--visibility", opts.visibility);
  return runHephaestus("agentlas_cloud", args, { timeoutMs: 180_000, ...opts });
}

/** contract scaffold: 패키지 계약 템플릿을 워크스페이스에 복사(기존 파일은 절대 덮지 않음). */
export function contractScaffold(
  folder: string,
  opts: {
    mode?: "single" | "team" | "package";
    id?: string;
    name?: string;
    /** Interview result. The engine refuses to scaffold without it (or an explicit opt-out). */
    workBrief?: string;
    minimalPrivateReason?: string;
  } & HephaestusRunOptions = {},
): Promise<HephaestusResult> {
  const args = ["contract", "scaffold", assertPositional(folder, "folder")];
  if (opts.mode) args.push("--mode", opts.mode);
  if (opts.id) args.push("--id", opts.id);
  if (opts.name) args.push("--name", opts.name);
  if (opts.workBrief) args.push("--work-brief", opts.workBrief);
  if (opts.minimalPrivateReason) args.push("--minimal-private-reason", opts.minimalPrivateReason);
  return runHephaestus("agentlas_cloud", args, { timeoutMs: 60_000, ...opts });
}

/**
 * contract complete: 패키지가 이미 선언한 사실만으로 채울 수 있는 산출물을 엔진이 채운다.
 *
 * 정본 `/hep-build` 5단계가 scaffold 직후 verify **전에** 반드시 돌리는 명령이다.
 * agent.md,.agentlas/work-brief.json,.agentlas/sitemap.json,
 *.agentlas/routing-benchmarks.jsonl,.agentlas/capability-eval-plan.json,
 * docs/builder-interview.md, docs/research-sources.md, contracts/output.example.json
 * 여덟 개를 라우팅 카드·로스터·스키마에서 파생시킨다. 사람이 쓴 본문은 덮지 않고
 * 없는 사실을 지어내지도 않는다.
 *
 * 데스크탑에는 이 단계가 없어서( 실측) 모델이 여덟 개를 손으로 다 쓰지
 * 못하면 verify가 막았다 — 화면에 "패키지 무결성 검증을 통과하지 못해 설치와 등록을
 * 중지했습니다"로 나오던 그 상태다. 정본 주석의 측정값과 같은 증상:
 * "the published corpus was missing these eight artifacts almost universally,
 *  and every one of them was derivable."
 */
export function contractComplete(
  folder: string,
  opts: { mode?: "single" | "team" | "package" } & HephaestusRunOptions = {},
): Promise<HephaestusResult> {
  const args = ["contract", "complete", assertPositional(folder, "folder")];
  if (opts.mode) args.push("--mode", opts.mode);
  return runHephaestus("agentlas_cloud", args, { timeoutMs: 120_000, ...opts });
}

/** cards migrate: 생성된 패키지를 로컬 탐색에 등록(정본 9단계). 반드시 절대 패키지 경로로. */
export function cardsMigrate(
  packageRoot: string,
  opts: { tier?: "local" | "cloud" | "hub"; overwrite?: boolean } & HephaestusRunOptions = {},
): Promise<HephaestusResult> {
  const args = ["cards", "migrate", assertPositional(packageRoot, "folder")];
  if (opts.tier) args.push("--tier", opts.tier);
  if (opts.overwrite) args.push("--overwrite");
  return runHephaestus("agentlas_cloud", args, { timeoutMs: 120_000, ...opts });
}

/** contract verify: 패키지 계약 완결성 게이트 — blockers JSON은 모델 자가수리 워크리스트. */
export function contractVerify(
  folder: string,
  opts: { mode?: "single" | "team" | "package" } & HephaestusRunOptions = {},
): Promise<HephaestusResult> {
  const args = ["contract", "verify", assertPositional(folder, "folder")];
  if (opts.mode) args.push("--mode", opts.mode);
  return runHephaestus("agentlas_cloud", args, { timeoutMs: 60_000, ...opts });
}

/** security scan: 정적 보안 규칙(+ 선택적 LLM 판단). 업로드/빌드 게이트. */
export function securityScan(
  folder: string,
  opts: { strict?: boolean; llmJudgmentPath?: string; acknowledgeWarn?: boolean } & HephaestusRunOptions = {},
): Promise<HephaestusResult> {
  const args = ["security", "scan", assertPositional(folder, "folder")];
  if (opts.strict) args.push("--strict");
  if (opts.llmJudgmentPath) args.push("--llm-judgment", assertPositional(opts.llmJudgmentPath, "directory"));
  if (opts.acknowledgeWarn) args.push("--acknowledge-warn");
  return runHephaestus("agentlas_cloud", args, { timeoutMs: 180_000, ...opts });
}

/** AO 그래프 요약(정보 흐름 맵의 upstream/downstream 백킹 데이터). */
export function aoGraph(opts: { agent?: string; dir?: string } & HephaestusRunOptions = {}): Promise<HephaestusResult> {
  const args = ["ao", "graph"];
  if (opts.agent) args.push("--agent", opts.agent);
  if (opts.dir) args.push(assertPositional(opts.dir, "directory"));
  return runHephaestus("agentlas_cloud", args, { timeoutMs: 60_000, ...opts });
}

/** Career Graph: rebuildable source-routing index over project memory, sitemap, code map, and ledgers. */
export function careerGraph(
  args: string[],
  opts: { project?: string } & HephaestusRunOptions = {},
): Promise<HephaestusResult> {
  const finalArgs = [...args];
  if (opts.project) finalArgs.push("--project", assertPositional(opts.project, "directory"));
  return runHephaestus("career_graph", finalArgs, { timeoutMs: 60_000, cwd: opts.project ?? opts.cwd, ...opts });
}

export function careerGraphIngest(project: string, opts: HephaestusRunOptions = {}): Promise<HephaestusResult> {
  return careerGraph(["ingest"], { project, timeoutMs: 20_000, ...opts });
}

/** 네트워크 상태(카드 수, 벤치 상태, 자동라우팅 게이트). */
export function networkStatus(opts: HephaestusRunOptions = {}): Promise<HephaestusResult> {
  return runHephaestus("agentlas_cloud", ["network", "status"], { timeoutMs: 60_000, ...opts });
}
