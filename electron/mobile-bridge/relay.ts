import type { Agent as HttpAgent } from "node:http";
import { webSocketAgentFor } from "../net/system-network-core";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { getSessionCookieHeader, webBaseUrl } from "../auth";
import type { MobilePushRelayPayload, MobilePushOutcome } from "./push";

const WS_CONNECTING = 0;
const WS_OPEN = 1;
const RELAY_FILE = "relay.json";
const SECRET_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const CHANNEL_PATTERN = /^[A-Za-z0-9_-]{24}$/;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43,256}$/;
const MAX_PENDING_BYTES = 8 * 1024 * 1024;
const CONTROL_HEARTBEAT_MS = 20_000;
/** After the computer wakes, the control channel has this long to answer one ping before a replacement is opened beside it. */
export const CONTROL_WAKE_PROBE_MS = 4_000;
const REPAIR_LATCH_MAX_TOKENS = 64;
const REPAIR_LATCH_TTL_MS = 10 * 60_000;

/*
 * 데스크탑 Main 스레드가 멈춘 동안의 중계 (2026-10-28, 오너 실사용 main.log 실측).
 *
 * ★ 무엇이 있었나
 *   Main 이 10~77초 멈췄다(같은 시각 `codex login status` 194초, 10분 자동화가 3분 늦게 시작, 12:40:15→12:40:26 로그 공백).
 *   중계는 폰이 연 통로에 데스크탑 터널이 12초 안에 안 붙으면 통로를 닫는다(mobile-relay.mjs channelTimeoutMs). 멈춘 사이 쌓인
 *   `relay.device` 5개를 데스크탑이 같은 밀리초에 처리해 터널 5개를 열었고, 통로는 이미 없어 전부 401 "invalid relay tunnel"
 *   이었다(12:40:29Z). 토큰·기기 인증 문제가 아니다 — 같은 쿠키로 4초 뒤 터널이 붙었다.
 *   또 멈춘 사이 도착한 pong 이 처리되기 전에 심박 타이머가 먼저 돌면, 멀쩡한 제어 채널을 스스로 끊었다(끊기면 중계가 이
 *   데스크탑의 폰 통로를 전부 닫는다).
 *
 * ★ 지금
 *   - 한 번에 몰려 온 터널 요청은 폰(기기 토큰)마다 가장 새 것 하나만 연다. 폰은 호스트당 소켓 하나라, 새 요청이 왔다는 건
 *     앞 요청의 소켓을 폰이 이미 버렸다는 뜻이다.
 *   - Main 멈춤을 재고(MainLoopStallMonitor), 멈춤 직후의 터널 401 은 "늦게 붙어 통로가 이미 닫힘"으로 적고 아무것도 하지
 *     않는다(폰은 스스로 다시 붙는다). 멈춤으로 설명되지 않는 401 이 2분 안에 두 번이면 세션을 의심해 제어 채널을 새로
 *     인증한다 — 새 채널이 열린 뒤 옛 채널을 닫아(make-before-break) 붙어 있는 폰 통로는 끊지 않는다.
 *   - 로그인 쿠키가 바뀌면(다시 로그인) 같은 방식으로 제어 채널을 새 자격으로 바꾼다.
 *   - 심박은 자기 자신이 늦게 돌았으면(멈춤) 이번 판정을 건너뛴다.
 */
/** 중계가 폰 통로에 데스크탑 터널을 기다리는 시간(mobile-relay.mjs channelTimeoutMs). */
export const RELAY_CHANNEL_WINDOW_MS = 12_000;
export const MAIN_LOOP_STALL_TICK_MS = 500;
/** 이만큼 넘게 늦은 틱만 멈춤으로 센다. */
export const MAIN_LOOP_STALL_RECORD_MS = 2_000;
/** 이만큼 넘는 멈춤은 로그 한 줄(분당 한 번). */
export const MAIN_LOOP_STALL_LOG_MS = 5_000;
/** 터널 401 직전 이 시간 안에 이만큼 이상 멈췄으면 "늦게 붙음"으로 본다. */
export const TUNNEL_LATE_STALL_MS = 3_000;
export const TUNNEL_LATE_LOOKBACK_MS = 30_000;
/** 멈춤으로 설명되지 않는 터널 인증 거절을 세는 창과 제어 채널 재인증 최소 간격. */
export const TUNNEL_AUTH_SUSPECT_WINDOW_MS = 120_000;
export const CONTROL_RENEW_MIN_INTERVAL_MS = 120_000;
/** 로컬 홉 핸드셰이크: 브리지 인증이 계정 확인(네트워크)을 기다릴 수 있다. 중계 통로는 이미 이어졌으므로 12초 제한이 없다. */
export const LOCAL_HOP_HANDSHAKE_MS = 20_000;

/** Main 이벤트 루프가 멈췄던 구간을 기록한다(타이머가 늦게 돈 만큼). 네트워크·파일을 쓰지 않는다. */
export class MainLoopStallMonitor {
  private timer: NodeJS.Timeout | null = null;
  private lastTickAt: number;
  private lastCpuMs: number;
  private readonly stalls: Array<{ endedAt: number; ms: number }> = [];

  /**
   * `cpuMs` reads this process's CPU time (user + system) in ms. A stall during which the process used almost none was not our code running:
   * the machine did not schedule it (a frozen disk, a sleeping or throttled system). A stall in which it used the whole span was our own
   * synchronous work. The two are told apart in the log line so the next occurrence names its cause.
   */
  constructor(
    private readonly now: () => number = Date.now,
    private readonly onStall?: (ms: number, facts: { cpuMs: number }) => void,
    private readonly cpuMs: () => number = () => { const usage = process.cpuUsage(); return (usage.user + usage.system) / 1000; },
  ) {
    this.lastTickAt = now();
    this.lastCpuMs = cpuMs();
  }

  start(): void {
    if (this.timer) return;
    this.lastTickAt = this.now();
    this.lastCpuMs = this.cpuMs();
    this.timer = setInterval(() => this.tick(), MAIN_LOOP_STALL_TICK_MS);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** 타이머 한 번. 테스트는 직접 부른다. */
  tick(at: number = this.now()): void {
    const gap = at - this.lastTickAt - MAIN_LOOP_STALL_TICK_MS;
    this.lastTickAt = at;
    const cpuNow = this.cpuMs();
    const cpuMs = Math.max(0, cpuNow - this.lastCpuMs);
    this.lastCpuMs = cpuNow;
    if (gap < MAIN_LOOP_STALL_RECORD_MS) return;
    this.stalls.push({ endedAt: at, ms: gap });
    if (this.stalls.length > 16) this.stalls.shift();
    this.onStall?.(gap, { cpuMs });
  }

  /** `withinMs` 안에 끝난(또는 지금 진행 중인) 가장 긴 멈춤. 없으면 0. */
  recentStallMs(withinMs: number, at: number = this.now()): number {
    let longest = this.timer ? Math.max(0, at - this.lastTickAt - MAIN_LOOP_STALL_TICK_MS) : 0;
    if (longest < MAIN_LOOP_STALL_RECORD_MS) longest = 0;
    for (const stall of this.stalls) if (at - stall.endedAt <= withinMs && stall.ms > longest) longest = stall.ms;
    return longest;
  }
}

/*
 * 제어 채널 재시도 정책 (2026-09-27, main.log 2026-09-25 실측).
 *
 * ★ 무엇이 있었나
 *   세션이 중계에서 401 로 거절되는 동안 8시간(03:34~11:32Z) 동안 1,222번 다시 붙었다 —
 *   23.4초마다 한 번, 시간당 ~153번 시도·~306줄 경고. 이유는 두 겹이었다.
 *   ① 401 은 "다시 로그인해야 풀리는" 거절인데 네트워크 끊김과 똑같이 1·2·4·8·15초로
 *      다시 두드렸다(상한 15초, 지터 없음).
 *   ② ws 는 `unexpected-response` 리스너가 있으면 요청을 스스로 끊지 않는다. 그래서 401 을
 *      받은 소켓이 8초 핸드셰이크 타임아웃까지 매달려 있다가 "Opening handshake has timed
 *      out" 을 한 줄 더 남겼다 — 로그의 타임아웃 1,223줄은 별개 장애가 아니라 같은 401 의 그림자.
 *      두 줄이 번갈아 나와 상태 중복 제거(logControl)도 한 번도 효과가 없었다.
 *
 * ★ 지금
 *   - 401/403/410 + 닫힌 사유 낱말(RELAY_TERMINAL_REFUSALS) = 끝난 거절: 같은 쿠키로는 네트워크에 다시 가지 않는다. 쿠키가
 *     바뀌면(다시 로그인) 즉시 붙고, 안 바뀌면 30분→60분→120분(상한) 에 한 번만 확인한다. 쿠키 비교는 메모리 안이라 공짜다.
 *     (2.0 S3: 낱말이 없거나 끝난 사유가 아닌 401/403/410 은 아래 일시 장애와 같이 짧게 스스로 다시 한다.)
 *   - 그 밖(타임아웃·503·429·끊김) = 일시 장애: 1초부터 두 배, 상한 2분, 반은 고정 반은 지터
 *     ("equal jitter") — 중계 재배포 때 모든 데스크탑이 같은 초에 몰리지 않게.
 *   - 연결에 성공하면 둘 다 처음으로 돌아간다.
 */
export const RELAY_TRANSIENT_BASE_MS = 1_000;
export const RELAY_TRANSIENT_CAP_MS = 120_000;
export const RELAY_AUTH_REFUSED_BASE_MS = 30 * 60_000;
export const RELAY_AUTH_REFUSED_CAP_MS = 120 * 60_000;
/** 인증 거절 동안 "쿠키가 바뀌었나"만 보는 로컬 확인 주기 — 네트워크를 쓰지 않는다. */
export const RELAY_AUTH_RECHECK_MS = 30_000;

/** 인증 계열 HTTP 상태(401/403/410). 이 상태만으로는 "끝난 사유"인지 알 수 없다 — 사유 낱말은 `isRelayTerminalRefusal`. */
export function isRelayAuthRefusal(status: number | null): boolean {
  return status === 401 || status === 403 || status === 410;
}

/*
 * 긴 쉼(30→120분)은 "같은 쿠키·같은 비밀로는 다시 해도 안 되는" 닫힌 사유일 때만 쓴다.
 * 전에는 401/403/410 한 번이면 사유와 무관하게 30분을 쉬었다: 중계 재배포 중의 403, 앞 데스크탑 등록이 아직 안 지워진 `relay_host_authority_changed`,
 * 관리형 호스트 토큰이 돌아가는 사이의 `managed_host_invalid`가 일시 장애여도 원격 접속이 30~120분 멈췄다.
 * 판정은 서버가 보낸 상태 코드와 `X-Agentlas-Refusal` 닫힌 낱말(mobile-relay.mjs REFUSAL_CODES)로만 한다 — 응답 글은 읽지 않는다.
 * 아래 일곱은 모두 "이 쿠키(또는 이 중계 비밀) 자체가 틀렸다"는 뜻이라 같은 값으로 다시 해도 같은 답이다.
 * 낱말이 없거나(옛 중계·앞단 프록시) 그 밖의 낱말이면 일시 장애와 같이 짧게 스스로 다시 한다(relayTransientDelayMs: 1초→2분 상한).
 * 근거: 낱말 목록은 서버 소스(mobile-relay.mjs:362-363)에서 옮김 ② / 짧은 재시도 값은 있는 값 재사용 — 새 숫자 없음.
 * 닿으면: 끝난 사유 = 쿠키가 바뀌면 30초 안에(로컬 확인), 아니면 30→60→120분에 한 번 확인(이전과 같음) / 그 밖 = 최악 2분 간격(8시간 약 320번).
 */
export const RELAY_TERMINAL_REFUSALS: ReadonlySet<string> = new Set([
  "session_missing", "session_malformed", "session_signature_invalid", "session_type_invalid",
  "session_expired", "session_revoked", "relay_credential_invalid",
]);

/** 같은 쿠키로 다시 해도 안 되는 끝난 사유인가: 인증 계열 상태 + 닫힌 낱말. */
export function isRelayTerminalRefusal(status: number | null, refusal: string | null): boolean {
  return isRelayAuthRefusal(status) && refusal !== null && RELAY_TERMINAL_REFUSALS.has(refusal);
}

/** 일시 장애 재시도 대기. attempt 는 0부터. random 은 [0,1). */
export function relayTransientDelayMs(attempt: number, random: number = Math.random()): number {
  const ceiling = Math.min(RELAY_TRANSIENT_CAP_MS, RELAY_TRANSIENT_BASE_MS * 2 ** Math.min(Math.max(attempt, 0), 20));
  return Math.round(ceiling / 2 + (ceiling / 2) * Math.min(Math.max(random, 0), 1));
}

/** 인증 거절 뒤 같은 쿠키로 다시 확인하기까지의 대기. refusals 는 1부터. */
export function relayAuthRefusedDelayMs(refusals: number): number {
  return Math.min(RELAY_AUTH_REFUSED_CAP_MS, RELAY_AUTH_REFUSED_BASE_MS * 2 ** Math.min(Math.max(refusals - 1, 0), 10));
}

interface RelaySocket {
  readyState: number;
  on(event: "open", listener: () => void): this;
  on(event: "message", listener: (data: unknown, isBinary: boolean) => void): this;
  on(event: "pong", listener: () => void): this;
  on(event: "close" | "error", listener: (...args: unknown[]) => void): this;
  on(event: "unexpected-response", listener: (request: unknown, response: unknown) => void): this;
  send(data: unknown, options?: { binary?: boolean }): void;
  ping(): void;
  close(code?: number, reason?: string): void;
  terminate(): void;
}

function upgradeStatusCode(response: unknown): number | null {
  if (!response || typeof response !== "object" || !("statusCode" in response)) return null;
  const code = (response as { statusCode?: unknown }).statusCode;
  return typeof code === "number" && Number.isInteger(code) ? code : null;
}

function upgradeStatus(response: unknown): string {
  return response && typeof response === "object" && "statusCode" in response
    ? String((response as { statusCode?: unknown }).statusCode ?? "unknown")
    : "unknown";
}

/**
 * 로컬 브리지가 거절 사유를 실어 보내는 헤더. 이걸 읽지 않으면 재페어링이 필요한
 * 상황과 일시적 장애를 구분할 수 없어 같은 실패를 영원히 반복한다
 * (실측 2026-08-08: 100초에 터널 13개, 전부 401).
 */
function upgradeRefusal(response: unknown): string | null {
  if (!response || typeof response !== "object" || !("headers" in response)) return null;
  const headers = (response as { headers?: unknown }).headers;
  if (!headers || typeof headers !== "object") return null;
  const raw = (headers as Record<string, unknown>)["x-agentlas-refusal"];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === "string" && value.length > 0 && value.length <= 64 ? value : null;
}

/**
 * Why this Desktop ended a phone's tunnel, sent as the tunnel's close reason with the unchanged code 1012. The relay repeats
 * only the words it knows (mobile-relay.mjs TUNNEL_CLOSE_WORDS, the same list); an older relay drops them.
 */
export const TUNNEL_CLOSE_WORDS: ReadonlySet<string> = new Set([
  "desktop_signed_out", "account_authority_unreachable", "account_inactive", "device_unknown_or_revoked", "device_repair_required",
  "local_bridge_refused", "local_bridge_closed", "local_bridge_down", "local_certificate_mismatch",
]);

/** The word for a local hop that failed before it opened, from the error's machine code. */
function localHopFailureWord(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && /CERT|VERIFY/.test(code) ? "local_certificate_mismatch" : "local_bridge_down";
}

/** 재페어링 말고는 회복 경로가 없는 사유 — 터널을 계속 열면 안 된다. */
const TERMINAL_REFUSALS = new Set(["device_unknown_or_revoked", "device_repair_required"]);

/*
 * 터널이 "relay side closed" 로 닫혔을 때, 닫은 쪽이 폰인지 중계인지 로그만으로 가리는 증거.
 *
 * ★ 왜 (2026-10-16)
 *   오너가 5G 에서 "계속 데탑이 끊긴다"고 했을 때 이 줄에는 코드도 사유도 없어서, 폰이 앱 전환·
 *   네트워크 전환으로 소켓을 놓은 건지 중계가 닫은 건지 가를 수 없었다. 중계(mobile-relay.mjs
 *   closeChannel)는 닫을 때 항상 코드와 사유를 싣는다:
 *     - 1000 "device closed"        폰 쪽 소켓이 닫혔다(앱이 내려가 심박 응답이 끊겨 중계가
 *                                   정리한 경우 포함 — 중계는 25초 심박 두 번 못 받으면 끊는다)
 *     - 1012 "relay restarting"     중계 재배포·재시작
 *     - 1012 "relay unavailable"    채널 시간 초과·반대편 오류
 *   코드는 서버가 정한 고정 어휘이고 사용자 데이터가 아니다.
 */
export type RelayCloseSide = "phone" | "relay-restart" | "relay-other" | "unknown";

export function relayCloseSide(code: unknown, reason: unknown): RelayCloseSide {
  const text = Buffer.isBuffer(reason) ? reason.toString("utf8") : typeof reason === "string" ? reason : "";
  if (code === 1000 && text === "device closed") return "phone";
  if (code === 1012 && text === "relay restarting") return "relay-restart";
  if (code === 1012 || code === 1013 || code === 1008 || code === 1009) return "relay-other";
  return "unknown";
}

export function relayCloseDetail(code: unknown, reason: unknown): string {
  const raw = Buffer.isBuffer(reason) ? reason.toString("utf8") : typeof reason === "string" ? reason : "";
  const text = raw.replace(/[^\x20-\x7e]/g, "?").slice(0, 64);
  return `code=${typeof code === "number" ? code : "none"}${text ? ` reason="${text}"` : ""} side=${relayCloseSide(code, reason)}`;
}

interface RelaySocketOptions {
  /** The proxying agent when the system proxy applies to this URL (system-network-core). */
  agent?: HttpAgent;
  headers?: Record<string, string>;
  handshakeTimeout?: number;
  perMessageDeflate?: boolean;
  ca?: string;
  rejectUnauthorized?: boolean;
  checkServerIdentity?: (host: string, presented: { raw?: Buffer }) => Error | undefined;
}

interface RelaySocketConstructor {
  new(url: string, options?: RelaySocketOptions): RelaySocket;
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const RelayWebSocket = require("ws") as RelaySocketConstructor;

interface RelayStateFile {
  version: 1;
  secret: string;
}

/** Host-supplied authority is exclusive: null means unavailable, never cookie fallback. */
export interface MobileBridgeRelayAuthentication {
  current(): Readonly<{ epoch: string; headers: Readonly<Record<string,string>> }> | null;
}
export interface MobileBridgeCloudRelayOptions {
  authentication?: MobileBridgeRelayAuthentication;
  relayEndpoint?: string;
  userDataPath: string;
  hostId: string;
  localEndpoint: string;
  certificateDer: string;
  onStatusChanged?: () => void;
  /**
   * 중계로 들어온 첫 페어링 요청 한 프레임 → 폰에 돌려줄 한 프레임. relay-pairing.ts 참고.
   * 없으면 중계 페어링 신호를 무시한다(폰은 제한 시간 뒤 실패로 끝난다).
   */
  onPairFrame?: (frameText: string) => Promise<string>;
  /**
   * the relay's `relay.wake` frame, with the id the desktop echoes on its ONE read (`GET /api/desktop/plural?wake=`). The frame is only a signal: nothing is stored here.
   * An old relay never sends it; a relay with the switch closed neither.
   */
  onWake?: (id: unknown) => void;
  /** The control channel said `relay.ready` (a connect, a reconnect or a renewal): the desktop reads its place once (`GET /api/desktop/plural?hostId=`). */
  onControlReady?: () => void;
}

function relayFilePath(userDataPath: string): string {
  return path.join(userDataPath, "mobile-bridge", RELAY_FILE);
}

function readOrCreateSecret(userDataPath: string): string {
  const target = relayFilePath(userDataPath);
  try {
    const parsed = JSON.parse(fs.readFileSync(target, "utf8")) as Partial<RelayStateFile>;
    if (parsed.version === 1 && typeof parsed.secret === "string" && SECRET_PATTERN.test(parsed.secret)) {
      if (process.platform !== "win32") fs.chmodSync(target, 0o600);
      return parsed.secret;
    }
    throw new Error("invalid Mobile Relay secret file");
  } catch (error) {
    // Only first-run absence may mint a credential. JSON corruption, invalid
    // schema, and permission/I/O failures must leave the durable value in place
    // and fail closed; silently replacing it disconnects every already-paired
    // phone from Cloud Relay with no recovery except re-pairing.
    if ((error as NodeJS.ErrnoException | null)?.code !== "ENOENT") throw error;
  }
  const directory = path.dirname(target);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (process.platform !== "win32") fs.chmodSync(directory, 0o700);
  const secret = randomBytes(32).toString("base64url");
  const temporary = `${target}.${process.pid}.${randomBytes(5).toString("hex")}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify({ version: 1, secret }, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
    flag: "wx",
  });
  fs.renameSync(temporary, target);
  if (process.platform !== "win32") fs.chmodSync(target, 0o600);
  return secret;
}

/*
 * 중계 주소는 웹 주소에서 파생하되, **따로 지정할 수 있게 열어 둔다** (2026-08-25).
 *
 * ★ 왜 지금 열어 두는가 — 순서 때문이다
 *   지금 중계는 웹 서버 프로세스 안에 있다. 그래서 ① 웹을 배포할 때마다 폰 연결이 끊기고
 *   ② 웹을 여러 대로 늘리면 데스크탑과 폰이 서로 다른 대에 붙어 못 만난다.
 *   답은 중계를 별도 서비스로 떼는 것이다(같은 구조를 쓰는 다른 제품들이 그렇게 한다).
 *
 *   그런데 **데스크탑이 먼저 준비돼야 한다.** 서버만 옮기면 이미 나가 있는 데스크탑들은
 *   여전히 웹 주소로 찾아오고, 새 릴리스가 사용자에게 도달하는 데는 시간이 걸린다.
 *   그래서 "옮길 수 있는 버전"을 먼저 퍼뜨리고, 그 다음에 서버를 옮긴다.
 *
 *   값을 안 주면 지금과 **완전히 같게** 동작한다 — 이 변경만으로는 아무것도 바뀌지 않는다.
 */
function relayEndpoint(override?: string): string {
  const explicit = override ?? process.env.AGENTLAS_RELAY_URL?.trim();
  if (explicit) {
    try {
      const url = new URL(explicit);
      if (url.protocol === "https:") url.protocol = "wss:";
      else if (url.protocol === "http:") url.protocol = "ws:";
      // 경로를 안 적었으면 기본 경로를 붙인다. 적었으면 그대로 존중한다.
      if (url.pathname === "/" || !url.pathname) url.pathname = "/v1/mobile/relay";
      url.search = "";
      url.hash = "";
      return url.toString();
    } catch {
      // 주소가 잘못돼 있으면 조용히 무시하고 예전 경로로 간다 — 오타 하나로 원격 접속이
      // 통째로 죽는 것보다, 예전처럼 도는 편이 낫다.
      if (override) throw new Error("mobile_relay_host_endpoint_invalid");
      console.warn("[mobile-bridge-relay] AGENTLAS_RELAY_URL is not a valid URL; falling back to the web address");
    }
  }
  const url = new URL(webBaseUrl());
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/v1/mobile/relay";
  url.search = "";
  url.hash = "";
  return url.toString();
}

/**
 * 서버에 "중계는 어디로 붙나"를 묻는다.
 *
 * ★ 왜 (2026-08-25)
 *   중계를 웹에서 떼어 별도 서비스로 옮겼다. 그런데 주소를 데스크탑이 **자기 안에서**
 *   정하고 있어서, 옮기려면 매번 데스크탑을 새로 배포해야 했다. 환경변수는 실사용자
 *   기계에서 아무도 켜지 않으므로 사실상 옮길 방법이 없었다.
 *   이제 서버가 알려준다 — 앞으로 주소 이전은 서버 설정 한 줄이고 재배포가 없다.
 *
 * ★ 실패는 전부 "예전 주소로 간다"로 끝나야 한다
 *   서버가 죽었든, 느리든, 이상한 값을 주든, 이 판이 아직 그 창구를 모르는 옛 서버에
 *   붙었든 — 어느 경우에도 원격 접속이 끊기면 안 된다. 그래서 모든 실패는 null 이고,
 *   부르는 쪽은 쓰던 주소를 그대로 쓴다.
 */
async function fetchRelayEndpoint(): Promise<string | null> {
  const controller = new AbortController();
  // 연결 시도 전에 붙는 지연이므로 짧게. 못 받으면 그냥 예전 주소로 간다.
  const timer = setTimeout(() => controller.abort(), 4_000);
  try {
    const response = await fetch(`${webBaseUrl()}/api/mobile-pair/v1/relay-endpoint`, {
      signal: controller.signal,
      headers: { accept: "application/json" },
    });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    const raw = body && typeof body === "object" ? (body as { url?: unknown }).url : null;
    if (typeof raw !== "string" || raw.length === 0 || raw.length > 512) return null;
    const url = new URL(raw);
    // 평문은 받지 않는다 — 이 소켓에는 로그인 쿠키가 실린다.
    if (url.protocol !== "wss:") return null;
    if (!url.hostname) return null;
    if (url.pathname === "/" || !url.pathname) url.pathname = "/v1/mobile/relay";
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function relayUrl(endpoint: string, params: Record<string, string>): string {
  const url = new URL(endpoint);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

function certificatePem(certificateDer: string): string {
  const lines = certificateDer.match(/.{1,64}/g)?.join("\n") ?? certificateDer;
  return `-----BEGIN CERTIFICATE-----\n${lines}\n-----END CERTIFICATE-----\n`;
}

/**
 * The local hop talks to this Desktop's own bridge, so it trusts exactly one certificate. That certificate's
 * names are frozen when it is created, while a DHCP lease can move the LAN address the bridge listens on
 * (measured 2026-10-20: certificate names 192.168.200.133, bridge on 192.168.200.140, every tunnel closed with
 * "IP is not in the cert's list"). Identity is the pinned certificate itself: the chain check still runs against
 * `ca`, and this replaces only the name check with an exact SHA-256 match of the presented certificate.
 */
function pinnedCertificateIdentity(certificateDer: string) {
  const expected = createHash("sha256").update(Buffer.from(certificateDer, "base64")).digest("hex");
  return (_host: string, presented: { raw?: Buffer }): Error | undefined => {
    const actual = presented?.raw ? createHash("sha256").update(presented.raw).digest("hex") : null;
    return actual === expected ? undefined
      : Object.assign(new Error("local hop certificate does not match the pinned Desktop certificate"), { code: "LOCAL_CERT_MISMATCH" });
  };
}

/** Epoch ms of the last state-changing request (message, approval, control) a phone sent through a relay tunnel in this
 * process; 0 = none. A Cloud computer reports it so the server can let an idle computer pause. Reads, polling and
 * keepalives do not count. */
let lastPhoneActivityAt = 0;
export function mobileBridgePhoneActivityAt(): number { return lastPhoneActivityAt; }
let writeMethods: ReadonlySet<string> | null | undefined;
function stateChangingMethods(): ReadonlySet<string> | null {
  if (writeMethods !== undefined) return writeMethods;
  // Loaded on first use so this transport module keeps no load-time dependency on the protocol tables. If the table is
  // unavailable every request counts, which keeps a computer awake rather than pausing it mid-answer.
  try { writeMethods = (require("../../shared/mobile-bridge") as typeof import("../../shared/mobile-bridge")).MOBILE_BRIDGE_WRITE_METHODS; }
  catch { writeMethods = null; }
  return writeMethods;
}
let trackedHost: boolean | undefined;
/** Only a Cloud computer reports phone activity. Desktop Main never reads it, so it skips the work. */
function reportsPhoneActivity(): boolean {
  if (trackedHost !== undefined) return trackedHost;
  try { trackedHost = (require("../managed-one/auth") as typeof import("../managed-one/auth")).wasManagedOneConfigured(); }
  catch { trackedHost = false; }
  return trackedHost;
}
function notePhoneFrame(data: unknown, binary: boolean, now: () => number = Date.now): void {
  if (binary || rawBytes(data) > 256 * 1024 || !reportsPhoneActivity()) return;
  try {
    const text = Buffer.isBuffer(data) ? data.toString("utf8") : typeof data === "string" ? data : null;
    if (!text || !text.includes('"request"')) return;
    const frame = JSON.parse(text) as { type?: unknown; method?: unknown };
    if (frame.type !== "request" || typeof frame.method !== "string") return;
    const methods = stateChangingMethods();
    if (!methods || methods.has(frame.method)) lastPhoneActivityAt = now();
  } catch { /* An unreadable frame is not activity; the local hop still judges it. */ }
}

function rawBytes(data: unknown): number {
  if (Buffer.isBuffer(data)) return data.byteLength;
  if (data instanceof ArrayBuffer) return data.byteLength;
  if (ArrayBuffer.isView(data)) return data.byteLength;
  if (typeof data === "string") return Buffer.byteLength(data);
  return MAX_PENDING_BYTES + 1;
}

export class MobileBridgeCloudRelay {
  // 서버가 알려주면 갱신된다. 못 받으면 여기 있는 값(환경변수 또는 웹 주소)을 계속 쓴다.
  private endpoint: string;
  // 환경변수로 못 박아 둔 경우에는 서버에 묻지 않는다 — 명시적 지정이 항상 이긴다.
  private readonly endpointIsPinned: boolean;
  private endpointCheckedAt = 0;
  private endpointLookupGeneration = 0;
  private pendingEndpoint: string | null = null;
  private readonly secret: string;
  private control: RelaySocket | null = null;
  private controlCookie: string | null = null;
  private pushPlatforms: Array<"ios" | "android"> = [];
  private readonly pushPending = new Map<string, { resolve: (outcome: MobilePushOutcome) => void; timer: NodeJS.Timeout }>();
  private retryTimer: NodeJS.Timeout | null = null;
  private controlHeartbeatTimer: NodeJS.Timeout | null = null;
  private stopped = true;
  private retryAttempt = 0;
  // 인증 거절(401/403/410)을 받은 그 쿠키. 같은 쿠키로는 authRetryAt 전에 네트워크에 가지 않는다.
  private authRefusedCookie: string | null = null;
  private authRefusals = 0;
  private authRetryAt = 0;
  // Deduplicates control-channel diagnostics so a 5s retry loop cannot spam the
  // log. Only transitions are logged, never the cookie or relay secret.
  private lastControlLog: "signed-out" | "connected" | "closed" | "error" | "rejected" | null = null;
  private readonly tunnels = new Set<RelaySocket>();
  // 새 자격으로 여는 중인 제어 채널(열리면 this.control 과 바뀐다). 옛 채널은 그때 닫는다.
  private renewing: RelaySocket | null = null;
  private lastRenewAt = -Infinity;
  private unexplainedTunnelRefusals: number[] = [];
  private lastStallLogAt = -Infinity;
  // The monitor's CPU reading has to reach the log line: dropping it made every stall read "app CPU 0%" (E28, observed in use).
  private readonly stallMonitor = new MainLoopStallMonitor(Date.now, (ms, facts) => this.noteStall(ms, facts));
  private lastSystemResumeAt = -Infinity;
  private controlPongs = 0;
  private wakeProbeTimer: NodeJS.Timeout | null = null;
  private powerWatch: (() => void) | null = null;
  // 한 번에 몰려 온 relay.device 를 기기 토큰별로 모은다(가장 새 것만 연다).
  private readonly pendingDevices = new Map<string, { channelId: string; deviceToken: string; superseded: number; control: RelaySocket; endpoint: string }>();
  private deviceFlush: NodeJS.Immediate | null = null;

  constructor(private readonly options: MobileBridgeCloudRelayOptions) {
    this.endpoint = relayEndpoint(options.relayEndpoint);
    this.endpointIsPinned = Boolean(options.relayEndpoint || process.env.AGENTLAS_RELAY_URL?.trim());
    this.secret = readOrCreateSecret(options.userDataPath);
  }

  private authentication(): Readonly<{epoch:string;headers:Readonly<Record<string,string>>}> | null {
    if (this.options.authentication) return this.options.authentication.current();
    const cookie = getSessionCookieHeader();
    return cookie ? { epoch:cookie, headers:{Cookie:cookie} } : null;
  }
  private authenticationEpoch(): string | null { return this.authentication()?.epoch ?? null; }
  ready(): boolean { return !this.stopped && this.control?.readyState === WS_OPEN && this.controlCookie === this.authenticationEpoch(); }

  /**
   * Host-only credential rotation (a Cloud computer renews its token about every 8 minutes). Pairing records and TLS pins
   * are unchanged. An open control channel is re-authenticated in place, the same make-before-break path a Desktop sign-in
   * change takes (renewControl), so phones that are connected stay connected. Only when there is no live control channel
   * does this reconnect, and then at once instead of after the retry timer.
   * Desktop Main never calls this: its credential is the sign-in cookie, and a changed cookie goes through renewControl
   * from the heartbeat.
   */
  refreshAuthentication(): void {
    if (this.stopped) return;
    this.clearAuthRefusal();
    if (this.control?.readyState === WS_OPEN) {
      this.renewControl("credential_changed");
      return;
    }
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
    this.scheduleConnect(0);
  }

  pairingInfo(): { endpoint: string; secret: string } {
    return { endpoint: this.endpoint, secret: this.secret };
  }

  supportsPush(platform: "ios" | "android"): boolean {
    return !this.stopped && this.control?.readyState === WS_OPEN &&
      this.controlCookie === this.authenticationEpoch() && this.pushPlatforms.includes(platform);
  }

  /** Control is authenticated independently of phone tunnels. No token/body is logged. */
  publishPush(payload: MobilePushRelayPayload): Promise<MobilePushOutcome> {
    const control = this.control;
    if (!this.supportsPush(payload.platform) || !control || control.readyState !== WS_OPEN ||
        this.controlCookie !== this.authenticationEpoch() || this.pushPending.size >= 32 ||
        payload.notification.hostId !== this.options.hostId) return Promise.resolve("unavailable");
    const requestId = randomUUID();
    return new Promise(resolve => {
      const timer = setTimeout(() => { this.pushPending.delete(requestId); resolve("unavailable"); }, 12_000);
      timer.unref?.();
      this.pushPending.set(requestId, { resolve, timer });
      try { control.send(JSON.stringify({ type: "relay.push", requestId, ...payload })); }
      catch { clearTimeout(timer); this.pushPending.delete(requestId); resolve("unavailable"); }
    });
  }

  /** A phone tunnel (or the pairing tunnel) opened: the stall measurement that explains late 401s runs; the last one closing stops it. */
  private trackTunnel(socket: RelaySocket): void {
    this.tunnels.add(socket);
    if (!this.stopped) this.stallMonitor.start();
  }

  private untrackTunnel(socket: RelaySocket): void {
    this.tunnels.delete(socket);
    if (this.tunnels.size === 0) this.stallMonitor.stop();
  }

  private settlePushes(): void {
    for (const pending of this.pushPending.values()) { clearTimeout(pending.timer); pending.resolve("unavailable"); }
    this.pushPending.clear();
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    // The 500 ms stall measurement runs while a phone (or a pairing) has a tunnel open: with none it has nothing to explain (P5-7).
    this.watchSystemResume();
    this.scheduleConnect(0);
  }

  /** On a system resume: records it, so a stall that spanned sleep says so, and checks the control channel. Electron's powerMonitor exists only after app ready in an Electron
   *  process; anywhere else (a plain-Node host, a gate) this is a no-op. */
  private watchSystemResume(): void {
    if (this.powerWatch) return;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const monitor = (require("electron") as { powerMonitor?: { on?: (e: string, f: () => void) => void; removeListener?: (e: string, f: () => void) => void } }).powerMonitor;
      if (!monitor?.on) return;
      const onResume = () => { this.lastSystemResumeAt = Date.now(); this.checkControlAfterWake(); };
      monitor.on("resume", onResume);
      this.powerWatch = () => { try { monitor.removeListener?.("resume", onResume); } catch { /* already gone */ } };
    } catch { /* powerMonitor is not available in this process */ }
  }

  /**
   * The computer woke. A channel that died during sleep says nothing until the heartbeat has missed a whole round (20 to 40 s),
   * and a pending retry can be up to 2 min away. Ask the channel once, or connect now. A refused sign-in keeps its long wait
   * (openControl checks it before it uses the network).
   */
  private checkControlAfterWake(): void {
    if (this.stopped || this.renewing) return;
    const control = this.control;
    if (!control) {
      if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
      this.retryAttempt = 0;
      this.scheduleConnect(0);
      return;
    }
    if (control.readyState !== WS_OPEN || this.wakeProbeTimer) return;
    const pongs = this.controlPongs;
    try { control.ping(); } catch { control.terminate(); return; }
    this.awaitWakePong(control, pongs);
  }

  /**
   * Silence can also mean that the network is not back yet, so the old channel is never cut here: the relay would drop every
   * attached phone. A replacement opens beside it, again after each silent wait, until the channel answers, is replaced, or is
   * ended by the heartbeat.
   */
  private awaitWakePong(control: RelaySocket, pongs: number): void {
    this.wakeProbeTimer = setTimeout(() => {
      // Judge after the poll phase: a pong that arrived while Main was busy waking up is read first.
      setImmediate(() => {
        this.wakeProbeTimer = null;
        if (this.stopped || this.control !== control || control.readyState !== WS_OPEN || this.controlPongs !== pongs) return;
        this.renewControl("silent_after_wake");
        this.awaitWakePong(control, pongs);
      });
    }, CONTROL_WAKE_PROBE_MS);
    this.wakeProbeTimer.unref?.();
  }

  private noteStall(ms: number, facts: { cpuMs: number } = { cpuMs: 0 }): void {
    if (ms < MAIN_LOOP_STALL_LOG_MS || Date.now() - this.lastStallLogAt < 60_000) return;
    this.lastStallLogAt = Date.now();
    // The process's own CPU use over the stall tells computing from waiting: near all of it = this app's synchronous work. Near none is a wait
    // that this line cannot name by itself: a lock on the shared store held by the other Agentlas process (busy_timeout 15 s), a synchronous
    // child process or disk, or the machine not running the app. A system resume inside the stall says the computer was asleep.
    const busyPercent = Math.min(100, Math.round((facts.cpuMs / Math.max(1, ms)) * 100));
    const asleep = this.lastSystemResumeAt >= Date.now() - ms - 2_000;
    const cause = busyPercent >= 60 ? "the app's own work"
      : asleep ? "the computer was asleep"
        : "the app was waiting, not computing: a store lock held by the other Agentlas process, a synchronous child process or disk, or the machine not running it";
    let load = "n/a";
    try { load = os.loadavg()[0].toFixed(1); } catch { /* not available */ }
    console.warn(
      `[mobile-bridge-relay] this Desktop's main thread was blocked ${Math.round(ms / 1000)}s; ` +
        "phone tunnel requests and pings waiting during it were answered late " +
        `(app CPU ${busyPercent}% of the stall, system load ${load}: ${cause})`,
    );
  }

  stop(): void {
    this.stopped = true;
    this.endpointLookupGeneration += 1;
    this.endpointCheckedAt = 0;
    this.pendingEndpoint = null;
    this.stallMonitor.stop();
    this.powerWatch?.();
    this.powerWatch = null;
    if (this.wakeProbeTimer) clearTimeout(this.wakeProbeTimer);
    this.wakeProbeTimer = null;
    if (this.deviceFlush) clearImmediate(this.deviceFlush);
    this.deviceFlush = null;
    this.pendingDevices.clear();
    const renewing = this.renewing;
    this.renewing = null;
    renewing?.terminate();
    this.unexplainedTunnelRefusals = [];
    this.settlePushes();
    this.controlCookie = null;
    this.pushPlatforms = [];
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (this.controlHeartbeatTimer) clearInterval(this.controlHeartbeatTimer);
    this.controlHeartbeatTimer = null;
    this.control?.close(1000, "desktop stopping");
    this.control = null;
    for (const tunnel of this.tunnels) tunnel.close(1000, "desktop stopping");
    this.tunnels.clear();
  }

  private scheduleConnect(delay?: number): void {
    if (this.stopped || this.retryTimer) return;
    const wait = delay ?? relayTransientDelayMs(this.retryAttempt++);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.connectControl();
    }, wait);
    this.retryTimer.unref?.();
  }

  private clearAuthRefusal(): void {
    this.authRefusedCookie = null;
    this.authRefusals = 0;
    this.authRetryAt = 0;
  }

  private logControl(state: typeof this.lastControlLog, message: string, warn = false): void {
    if (this.lastControlLog === state) return;
    this.lastControlLog = state;
    if (warn) console.warn(`[mobile-bridge-relay] ${message}`);
    else console.info(`[mobile-bridge-relay] ${message}`);
  }

  /**
   * 붙기 직전에 서버에 주소를 한 번 물어본다. 5분에 한 번만 묻고, 못 받으면 쓰던 주소를
   * 그대로 쓴다 — 이 확인이 실패해서 원격 접속이 끊기는 일은 없어야 한다.
   */
  private async refreshEndpoint(): Promise<void> {
    if (this.endpointIsPinned) return;
    const now = Date.now();
    if (now - this.endpointCheckedAt < 300_000) return;
    this.endpointCheckedAt = now;
    const generation = ++this.endpointLookupGeneration;
    const resolved = await fetchRelayEndpoint();
    if (this.stopped || generation !== this.endpointLookupGeneration || !resolved) return;
    if (resolved === this.endpoint) { this.pendingEndpoint = null; return; }
    // Do not move tunnels to a different relay while their control is alive.
    // Defer the move until the next control generation; existing tunnels live on.
    this.pendingEndpoint = resolved;
    if (this.control !== null) {
      this.tryMigrateEndpoint();
    } else if (this.applyPendingEndpoint()) {
      if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
      this.scheduleConnect(0);
    }
  }

  private tryMigrateEndpoint(): void {
    if (this.pendingEndpoint && this.control?.readyState === WS_OPEN && !this.renewing) {
      this.openControl(true, this.pendingEndpoint, true);
    }
  }

  private applyPendingEndpoint(): boolean {
    const endpoint = this.pendingEndpoint;
    if (!endpoint || endpoint === this.endpoint) { this.pendingEndpoint = null; return false; }
    this.pendingEndpoint = null;
    this.endpoint = endpoint;
    // A refusal from the old relay is not a verdict by the new relay.
    this.clearAuthRefusal();
    this.retryAttempt = 0;
    console.info(`[mobile-bridge-relay] relay endpoint moved to ${new URL(endpoint).host}`);
    return true;
  }

  private connectControl(): void {
    if (this.stopped || this.control) return;
    // Connect to the last known endpoint immediately. Discovery is independent;
    // a new endpoint is activated only between control generations.
    void this.refreshEndpoint();
    this.openControl();
  }

  /**
   * 지금 열린 제어 채널을 새 자격으로 바꾼다. 새 채널이 열린 뒤에 옛 채널을 닫는다 — 중계는 같은 hostId 의 새 데스크탑
   * 연결이 오면 옛 연결을 "replaced" 로 정리하고 폰 통로는 닫지 않는다. 그래서 붙어 있는 폰 터널은 그대로다.
   */
  private renewControl(reason: "tunnel_refused" | "credential_changed" | "silent_after_wake"): void {
    if (this.stopped || this.renewing || this.control?.readyState !== WS_OPEN) return;
    // 터널 거절로 시작한 재인증만 간격을 둔다(같은 거절이 반복돼도 2분에 한 번). 쿠키가 바뀐 경우는 바뀐 동안만 일어나므로
    // 심박마다(20초) 다시 시도해도 고리가 생기지 않는다.
    if (reason === "tunnel_refused" && Date.now() - this.lastRenewAt < CONTROL_RENEW_MIN_INTERVAL_MS) return;
    this.lastRenewAt = Date.now();
    console.info(`[mobile-bridge-relay] renewing the remote access control channel (${reason}); open phone tunnels stay up`);
    this.openControl(true);
  }

  private openControl(renew = false, requestedEndpoint = this.endpoint, migration = false): void {
    if (this.stopped || (renew ? this.renewing !== null : this.control !== null)) return;
    const authentication = this.authentication();
    const cookie = authentication?.epoch;
    if (!cookie && renew) return;
    if (!cookie) {
      // The single most common reason remote access silently never works: the
      // relay tunnel requires this Desktop to be signed in to Agentlas.
      this.logControl("signed-out", "remote access paused — this Desktop is not signed in to Agentlas", true);
      this.options.onStatusChanged?.();
      this.scheduleConnect(5_000);
      return;
    }
    if (!renew && this.authRefusedCookie !== null) {
      if (cookie !== this.authRefusedCookie) {
        // 다시 로그인했다 — 새 쿠키는 거절된 적이 없으니 지금 바로 붙는다.
        this.clearAuthRefusal();
      } else if (Date.now() < this.authRetryAt) {
        this.scheduleConnect(Math.min(RELAY_AUTH_RECHECK_MS, Math.max(1_000, this.authRetryAt - Date.now())));
        return;
      }
    }
    const controlEndpoint = requestedEndpoint;
    const controlUrl = relayUrl(controlEndpoint, {
      role: "desktop",
      hostId: this.options.hostId,
    });
    const socket = new RelayWebSocket(controlUrl, {
      agent: webSocketAgentFor(controlUrl),
      headers: { ...authentication!.headers, "x-agentlas-relay-secret": this.secret },
      handshakeTimeout: 8_000,
      perMessageDeflate: false,
    });
    if (renew) {
      this.renewing = socket;
    } else {
      this.control = socket;
      this.controlCookie = cookie;
      this.pushPlatforms = [];
    }
    let opened = false;
    let controlAlive = true;
    socket.on("open", () => {
      opened = true;
      if (cookie !== this.authenticationEpoch()) {
        socket.terminate();
        return;
      }
      if (renew) {
        if (this.renewing !== socket || this.stopped) { socket.terminate(); return; }
        const previous = this.control;
        this.renewing = null;
        this.control = socket;
        if (migration) {
          this.endpoint = controlEndpoint;
          if (this.pendingEndpoint === controlEndpoint) this.pendingEndpoint = null;
          console.info(`[mobile-bridge-relay] relay endpoint moved to ${new URL(controlEndpoint).host}`);
        }
        this.controlCookie = cookie;
        this.pushPlatforms = [];
        if (this.controlHeartbeatTimer) clearInterval(this.controlHeartbeatTimer);
        this.controlHeartbeatTimer = null;
        // previous 의 close 핸들러는 this.control !== previous 라 아무것도 하지 않는다.
        previous?.close(1000, "desktop control renewed");
        this.unexplainedTunnelRefusals = [];
        console.info("[mobile-bridge-relay] remote access control channel renewed");
      }
      this.retryAttempt = 0;
      this.clearAuthRefusal();
      this.logControl("connected", "remote access control channel connected");
      this.options.onStatusChanged?.();
      let lastBeatAt = Date.now();
      this.controlHeartbeatTimer = setInterval(() => {
        if (this.stopped || this.control !== socket) {
          if (this.controlHeartbeatTimer) clearInterval(this.controlHeartbeatTimer);
          this.controlHeartbeatTimer = null;
          return;
        }
        // 이 판이 늦게 돌았다면(Main 멈춤) 그 사이 온 pong 이 아직 처리되지 않았을 수 있다. 판정하지 않고 다시 잰다.
        const beatAt = Date.now();
        const late = beatAt - lastBeatAt > CONTROL_HEARTBEAT_MS * 1.5;
        lastBeatAt = beatAt;
        if (!controlAlive && !late) {
          socket.terminate();
          return;
        }
        // 다시 로그인해 쿠키가 바뀌었으면 새 자격으로 바꾼다(붙어 있는 폰 터널은 유지).
        const epoch = this.authenticationEpoch();
        if (epoch !== null && epoch !== this.controlCookie) this.renewControl("credential_changed");
        controlAlive = false;
        try {
          socket.ping();
        } catch {
          socket.terminate();
        }
      }, CONTROL_HEARTBEAT_MS);
      this.controlHeartbeatTimer.unref?.();
      if (!migration) this.tryMigrateEndpoint();
    });
    socket.on("pong", () => {
      controlAlive = true;
      if (this.control === socket) this.controlPongs += 1;
    });
    let refusedStatus: number | null = null;
    // 끝난 사유(같은 쿠키로 다시 해도 안 됨)인지. 아니면 거절도 일시 장애처럼 짧게 다시 한다.
    let refusedTerminal = false;
    let refusedWord: string | null = null;
    socket.on("unexpected-response", (_request, response) => {
      if (this.stopped || (renew ? this.renewing !== socket : this.control !== socket) || cookie !== this.authenticationEpoch()) {
        socket.terminate();
        return;
      }
      const status = upgradeStatusCode(response);
      refusedStatus = status ?? 0;
      const refusal = upgradeRefusal(response);
      refusedTerminal = isRelayTerminalRefusal(status, refusal);
      refusedWord = refusal;
      // Server-side reason, no secrets: 401 = bad relay credential/session,
      // 503 = relay endpoint unavailable, 429 = too many devices. The relay also
      // names the reason in X-Agentlas-Refusal (session_expired, …).
      if (refusedTerminal && !(migration && this.control)) {
        this.authRefusedCookie = cookie;
        this.authRefusals += 1;
        const wait = relayAuthRefusedDelayMs(this.authRefusals);
        this.authRetryAt = Date.now() + wait;
        this.logControl(
          "rejected",
          `remote access control channel rejected by server (HTTP ${status}${refusal ? `, refusal=${refusal}` : ""}); ` +
            `not retrying with this sign-in for ${Math.round(wait / 60_000)} min — sign in again to reconnect now`,
          true,
        );
      } else {
        this.logControl(
          "rejected",
          `remote access control channel rejected by server (HTTP ${status ?? "unknown"}${refusal ? `, refusal=${refusal}` : ""})` +
            (isRelayAuthRefusal(status) && !refusedTerminal ? "; the reason may pass, retrying shortly" : ""),
          true,
        );
      }
      // ws 는 이 리스너가 있으면 요청을 스스로 끊지 않는다 — 두면 8초 핸드셰이크 타임아웃까지
      // 매달렸다가 "Opening handshake has timed out" 을 한 줄 더 남긴다. 지금 끊는다.
      socket.terminate();
    });
    socket.on("message", (data) => { if (this.control === socket) this.handleControlMessage(data, socket, controlEndpoint); });
    const disconnected = (...args: unknown[]) => {
      if (renew && this.renewing === socket) {
        // 새 자격으로 못 열었다. 인증 거절이면 지금 채널의 세션도 중계가 받지 않는다는 뜻이므로 그 채널을 닫고
        // 기존 인증 거절 경로(쿠키가 바뀌면 즉시, 아니면 30분~)로 넘긴다. 일시 장애면 지금 채널을 그대로 쓴다.
        this.renewing = null;
        if (migration && this.control && this.pendingEndpoint === controlEndpoint) {
          // A failed candidate is not a verdict on the still-live relay.
          this.pendingEndpoint = null;
        }
        if (!this.control) {
          if (migration) {
            this.endpoint = controlEndpoint;
            if (this.pendingEndpoint === controlEndpoint) this.pendingEndpoint = null;
          } else if (this.applyPendingEndpoint()) {
            this.scheduleConnect(0);
            return;
          }
          if (refusedTerminal) {
            this.scheduleConnect(Math.min(RELAY_AUTH_RECHECK_MS, Math.max(1_000, this.authRetryAt - Date.now())));
          } else {
            this.scheduleConnect();
          }
        } else if (!migration && refusedTerminal) {
          console.warn("[mobile-bridge-relay] the relay refused this Desktop's sign-in while renewing; remote access waits for a new sign-in");
          this.control?.close(1000, "desktop sign-in refused");
        } else if (!migration && refusedWord === "relay_host_authority_changed" && !this.options.authentication) {
          // Signed in to another account: this Desktop's own channel still holds the host id for the previous account, so a
          // replacement can never open beside it. Close it, then connect anew.
          console.info("[mobile-bridge-relay] this Desktop's account changed; reconnecting the remote access control channel");
          this.control?.close(1000, "desktop account changed");
        } else {
          console.info("[mobile-bridge-relay] control channel renewal did not open; keeping the current channel");
          // Renew at once only for a credential that changed again while this attempt was out. The refused one is tried again
          // by the control heartbeat (20 s), never back to back.
          const currentEpoch = this.authenticationEpoch();
          if (currentEpoch !== null && currentEpoch !== cookie && currentEpoch !== this.controlCookie) this.renewControl("credential_changed");
        }
        return;
      }
      if (this.control !== socket) return;
      this.control = null;
      this.controlCookie = null;
      this.pushPlatforms = [];
      this.settlePushes();
      if (this.controlHeartbeatTimer) clearInterval(this.controlHeartbeatTimer);
      this.controlHeartbeatTimer = null;
      if (refusedStatus !== null) {
        // 거절은 unexpected-response 에서 이미 한 줄 남겼다. terminate() 가 내는 error 는 그 그림자다.
      } else if (!opened) {
        socket.terminate();
        const detail = args[0] instanceof Error ? `: ${args[0].message}` : "";
        this.logControl("error", `remote access control channel unavailable${detail}`, true);
      } else {
        this.logControl(
          "closed",
          `remote access control channel closed (${relayCloseDetail(args[0], args[1])}); retrying`,
        );
      }
      this.options.onStatusChanged?.();
      if (this.renewing && this.pendingEndpoint) {
        // Let the in-flight endpoint migration settle before starting another control.
      } else if (this.applyPendingEndpoint()) {
        this.scheduleConnect(0);
      } else if (refusedTerminal) {
        this.scheduleConnect(Math.min(RELAY_AUTH_RECHECK_MS, Math.max(1_000, this.authRetryAt - Date.now())));
      } else {
        this.scheduleConnect();
      }
    };
    socket.on("close", disconnected);
    socket.on("error", disconnected);
  }

  private handleControlMessage(data: unknown, control: RelaySocket, endpoint: string): void {
    let parsed: unknown;
    try { parsed = JSON.parse(Buffer.isBuffer(data) ? data.toString("utf8") : String(data)); } catch { return; }
    if (!parsed || typeof parsed !== "object") return;
    const message = parsed as Record<string, unknown>;
    if (message.type === "relay.ready") {
      const push = message.push as Record<string, unknown> | undefined;
      this.pushPlatforms = push?.provider === "fcm" && push.available === true && Array.isArray(push.platforms)
        ? push.platforms.filter((value): value is "ios" | "android" => value === "ios" || value === "android") : [];
      this.options.onStatusChanged?.();
      try { this.options.onControlReady?.(); } catch { /* a place read never changes the relay */ }
      return;
    }
    if (message.type === "relay.wake") {
      try { this.options.onWake?.(message.id); } catch { /* a place read never changes the relay */ }
      return;
    }
    if (message.type === "relay.push.result") {
      if (typeof message.requestId !== "string" || !["accepted", "unregistered", "unavailable", "refused"].includes(String(message.outcome))) return;
      const pending = this.pushPending.get(message.requestId);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.pushPending.delete(message.requestId);
      pending.resolve(message.outcome as MobilePushOutcome);
      return;
    }
    if (message.type === "relay.pair") {
      if (typeof message.channelId !== "string" || !CHANNEL_PATTERN.test(message.channelId)) return;
      this.openPairTunnel(message.channelId, endpoint);
      return;
    }
    if (message.type !== "relay.device") return;
    if (typeof message.channelId !== "string" || !CHANNEL_PATTERN.test(message.channelId)) return;
    if (typeof message.deviceToken !== "string" || !TOKEN_PATTERN.test(message.deviceToken)) return;
    this.queueDeviceTunnel(message.channelId, message.deviceToken, control, endpoint);
  }

  /**
   * 같은 틱에 몰려 온 relay.device 를 폰(기기 토큰)마다 모아 가장 새 것 하나만 연다. Main 이 멈췄다 풀리면 그 사이 쌓인
   * 요청이 한꺼번에 오는데, 폰은 호스트당 소켓 하나라 앞 요청들의 통로는 폰이 이미 버렸다(실측 401 ×5, 같은 밀리초).
   */
  private queueDeviceTunnel(channelId: string, deviceToken: string, control: RelaySocket, endpoint: string): void {
    const key = this.repairLatchKey(deviceToken);
    const previous = this.pendingDevices.get(key);
    this.pendingDevices.delete(key);
    this.pendingDevices.set(key, { channelId, deviceToken, superseded: previous && previous.control === control ? previous.superseded + 1 : 0, control, endpoint });
    if (this.deviceFlush) return;
    this.deviceFlush = setImmediate(() => {
      this.deviceFlush = null;
      const batch = [...this.pendingDevices.values()];
      this.pendingDevices.clear();
      if (this.stopped) return;
      for (const entry of batch) {
        if (entry.control !== this.control) continue;
        if (entry.superseded > 0) {
          const stall = this.stallMonitor.recentStallMs(TUNNEL_LATE_LOOKBACK_MS);
          console.info(
            `[mobile-bridge-relay] ${entry.superseded} older tunnel request(s) from the same phone not opened: ` +
              `a newer one arrived with them${stall ? ` (this Desktop's main thread was blocked ${Math.round(stall / 1000)}s)` : ""}`,
          );
        }
        this.openTunnel(entry.channelId, entry.deviceToken, entry.endpoint);
      }
    });
  }

  /** 멈춤으로 설명되지 않는 터널 인증 거절. 2분 안에 두 번이면(그 사이 성공한 터널 없이) 제어 채널을 새로 인증한다. */
  private noteUnexplainedTunnelRefusal(): void {
    const now = Date.now();
    this.unexplainedTunnelRefusals = this.unexplainedTunnelRefusals.filter((at) => now - at <= TUNNEL_AUTH_SUSPECT_WINDOW_MS);
    this.unexplainedTunnelRefusals.push(now);
    if (this.unexplainedTunnelRefusals.length >= 2) this.renewControl("tunnel_refused");
  }

  /**
   * 로컬 홉이 "재페어링만이 답"이라고 답한 **그 기기 토큰**에 걸리는 래치(토큰 sha256 앞 16자 → 사유). 걸린 토큰의
   * 터널은 열지 않는다 — 열어도 같은 401이고, 폰은 그 사실을 알 수 없어 계속 두드린다.
   *
   * ★ 기기별이다. 예전에는 릴레이 전체에 문자열 하나였다: 설정에서 지운 폰 A 가 계속 두드리면 정상 폰 B 의 터널까지
   *   열리지 않았고, 데스크탑 화면에는 아무 오류도 없었다. 사유도 토큰의 것이지 다른 기기의 것이 아니다.
   * ★ 64개 LRU, 10분 뒤 스스로 풀린다. 잘못 걸렸더라도(저장소 일시 오류 등) 새 페어링을 기다리며 갇히지 않고, 진짜로
   *   폐기된 폰은 10분에 한 번만 로컬 홉을 두드린다.
   */
  private readonly repairRequiredTokens = new Map<string, { refusal: string; at: number }>();

  private repairLatchKey(deviceToken: string): string {
    return createHash("sha256").update(deviceToken).digest("hex").slice(0, 16);
  }

  private repairRequiredFor(deviceToken: string): { refusal: string; key: string } | null {
    const key = this.repairLatchKey(deviceToken);
    const entry = this.repairRequiredTokens.get(key);
    if (!entry) return null;
    if (Date.now() - entry.at >= REPAIR_LATCH_TTL_MS) {
      this.repairRequiredTokens.delete(key);
      return null;
    }
    // 쓰인 항목을 뒤로 보내 가득 찼을 때 가장 오래 안 쓰인 것부터 밀려나게 한다.
    this.repairRequiredTokens.delete(key);
    this.repairRequiredTokens.set(key, entry);
    return { refusal: entry.refusal, key };
  }

  private latchRepairRequired(deviceToken: string, refusal: string): string {
    const key = this.repairLatchKey(deviceToken);
    this.repairRequiredTokens.delete(key);
    this.repairRequiredTokens.set(key, { refusal, at: Date.now() });
    while (this.repairRequiredTokens.size > REPAIR_LATCH_MAX_TOKENS) {
      const oldest = this.repairRequiredTokens.keys().next().value;
      if (oldest === undefined) break;
      this.repairRequiredTokens.delete(oldest);
    }
    return key;
  }

  /** 페어링 상태가 바뀌면 래치를 전부 푼다(새 기기가 붙을 수 있게 된다). */
  clearRepairRequiredLatch(): void {
    if (this.repairRequiredTokens.size === 0) return;
    this.repairRequiredTokens.clear();
    console.info("[mobile-bridge-relay] re-pairing latch cleared; tunnels may open again");
  }

  /**
   * 첫 페어링 한 번을 위한 터널. 폰의 요청 한 프레임을 받아 페어링 창구에 넘기고, 응답 한
   * 프레임을 돌려준 뒤 닫는다. 로컬 브리지로 이어 붙이지 않는다 — 아직 기기 토큰이 없다.
   */
  private openPairTunnel(channelId: string, endpoint: string): void {
    const onPairFrame = this.options.onPairFrame;
    const authentication = this.authentication();
    const cookie = authentication?.epoch;
    if (!onPairFrame || !cookie || this.stopped) return;
    const tunnelUrl = relayUrl(endpoint, {
      role: "tunnel",
      hostId: this.options.hostId,
      channelId,
    });
    const cloud = new RelayWebSocket(tunnelUrl, {
      agent: webSocketAgentFor(tunnelUrl),
      headers: { ...authentication!.headers, "x-agentlas-relay-secret": this.secret },
      handshakeTimeout: 8_000,
      perMessageDeflate: false,
    });
    this.trackTunnel(cloud);
    let handled = false;
    let finished = false;
    const finish = (why: string) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      this.untrackTunnel(cloud);
      console.info(`[mobile-bridge-relay] pairing tunnel ${channelId} closed: ${why}`);
      if (cloud.readyState === WS_OPEN) cloud.close(1000, "pairing done");
    };
    const timer = setTimeout(() => finish("no pairing request arrived in time"), 30_000);
    timer.unref?.();
    cloud.on("open", () => console.info(`[mobile-bridge-relay] pairing tunnel ${channelId} opened`));
    cloud.on("message", (data, isBinary) => {
      if (handled) return;
      handled = true;
      if (isBinary || rawBytes(data) > 64 * 1024) {
        finish("pairing request frame rejected");
        return;
      }
      const text = Buffer.isBuffer(data) ? data.toString("utf8") : String(data);
      void onPairFrame(text)
        .then((reply) => {
          if (cloud.readyState === WS_OPEN) cloud.send(reply);
          finish("pairing reply sent");
        })
        .catch((error) => finish(`pairing handler failed: ${error instanceof Error ? error.message : String(error)}`));
    });
    cloud.on("close", () => finish("relay side closed"));
    cloud.on("error", (error) => finish(`relay side failed: ${error instanceof Error ? error.message : String(error)}`));
    cloud.on("unexpected-response", (_request, response) => {
      finish(`relay refused the pairing tunnel (HTTP ${upgradeStatus(response)})`);
      cloud.terminate();
    });
  }

  private openTunnel(channelId: string, deviceToken: string, endpoint: string): void {
    const authentication = this.authentication();
    const cookie = authentication?.epoch;
    if (!cookie || this.stopped) return;
    const latched = this.repairRequiredFor(deviceToken);
    if (latched) {
      console.warn(
        `[mobile-bridge-relay] tunnel ${channelId} not opened: refusal=${latched.refusal} token=${latched.key.slice(0, 8)} — that phone must be paired again`,
      );
      return;
    }
    const tunnelUrl = relayUrl(endpoint, {
      role: "tunnel",
      hostId: this.options.hostId,
      channelId,
    });
    const cloud = new RelayWebSocket(tunnelUrl, {
      agent: webSocketAgentFor(tunnelUrl),
      headers: { ...authentication!.headers, "x-agentlas-relay-secret": this.secret },
      handshakeTimeout: 8_000,
      perMessageDeflate: false,
    });
    this.trackTunnel(cloud);
    let local: RelaySocket | null = null;
    let pending: Array<{ data: unknown; binary: boolean }> = [];
    let pendingBytes = 0;
    let closed = false;
    const openedAt = Date.now();
    // Every tunnel failure used to funnel into closeBoth() with no log on this
    // side and no log on the relay, while the phone was told only "relay
    // unavailable". A remote command that never arrived left no evidence
    // anywhere, on either machine.
    const closeBoth = (why: string, detail?: unknown, word = "tunnel closed") => {
      if (closed) return;
      closed = true;
      pending = [];
      this.untrackTunnel(cloud);
      const reachedLocal = local !== null;
      console.warn(
        `[mobile-bridge-relay] tunnel ${channelId} closed: ${why}` +
          ` (localHopStarted=${reachedLocal}, ageSec=${Math.round((Date.now() - openedAt) / 1000)})` +
          (detail ? ` — ${detail instanceof Error ? detail.message : String(detail)}` : ""),
      );
      if (cloud.readyState === WS_OPEN) cloud.close(1012, word);
      if (local?.readyState === WS_OPEN) local.close(1012, "tunnel closed");
      // A hop still in its TLS handshake has no close handshake to run. Left alone it finishes later, the bridge counts it
      // as the device's live (authenticated) connection, supersedes the phone's real one, and nobody reads it.
      else if (local?.readyState === WS_CONNECTING) local.terminate();
    };
    cloud.on("message", (data, isBinary) => {
      notePhoneFrame(data, isBinary);
      if (local?.readyState === WS_OPEN) {
        local.send(data, { binary: isBinary });
        return;
      }
      pendingBytes += rawBytes(data);
      if (pendingBytes > MAX_PENDING_BYTES) {
        closeBoth("local hop did not open before the buffer filled");
        return;
      }
      pending.push({ data, binary: isBinary });
    });
    cloud.on("open", () => {
      // 터널이 붙었다 = 중계가 지금 이 세션을 받는다. 설명 안 된 거절 횟수를 비운다.
      this.unexplainedTunnelRefusals = [];
      local = new RelayWebSocket(this.options.localEndpoint, {
        headers: { Authorization: `Bearer ${deviceToken}` },
        handshakeTimeout: LOCAL_HOP_HANDSHAKE_MS,
        perMessageDeflate: false,
        ca: certificatePem(this.options.certificateDer),
        rejectUnauthorized: true,
        checkServerIdentity: pinnedCertificateIdentity(this.options.certificateDer),
      });
      local.on("open", () => {
        if (closed) { local?.terminate(); return; }
        for (const frame of pending) local?.send(frame.data, { binary: frame.binary });
        pending = [];
        pendingBytes = 0;
      });
      local.on("message", (data, isBinary) => {
        if (cloud.readyState === WS_OPEN) cloud.send(data, { binary: isBinary });
      });
      local.on("close", (code) => closeBoth("local hop closed", `code=${typeof code === "number" ? code : "none"}`, "local_bridge_closed"));
      // The local hop pins this Desktop's own certificate. A LAN address change
      // after the certificate was generated fails exactly here, and used to be
      // completely silent on both ends.
      local.on("error", (error) => closeBoth("local hop failed", error, localHopFailureWord(error)));
      local.on("unexpected-response", (_request, response) => {
        const refusal = upgradeRefusal(response);
        if (refusal && TERMINAL_REFUSALS.has(refusal)) {
          // 사유가 회복 불가면 재시도가 의미 없다. 이 토큰에만 래치를 걸어 이 토큰의 다음 터널 요청을
          // 즉시 거절하고, 사람이 읽을 한 줄을 남긴다. 래치는 페어링이 바뀔 때(또는 10분 뒤) 풀린다.
          const key = this.latchRepairRequired(deviceToken, refusal);
          console.warn(
            `[mobile-bridge-relay] remote access needs re-pairing (refusal=${refusal} token=${key.slice(0, 8)}); ` +
              "not opening further tunnels for this phone's credential until it is paired again",
          );
        }
        closeBoth(
          `local hop refused the upgrade (HTTP ${upgradeStatus(response)}` +
            `${refusal ? `, refusal=${refusal}` : ", refusal=none"})`,
          undefined,
          refusal && TUNNEL_CLOSE_WORDS.has(refusal) ? refusal : "local_bridge_refused",
        );
        local?.terminate();
      });
    });
    cloud.on("close", (code, reason) => closeBoth("relay side closed", relayCloseDetail(code, reason)));
    cloud.on("error", (error) => closeBoth("relay side failed", error));
    cloud.on("unexpected-response", (_request, response) => {
      const status = upgradeStatusCode(response);
      const stall = isRelayAuthRefusal(status) ? this.stallMonitor.recentStallMs(TUNNEL_LATE_LOOKBACK_MS) : 0;
      const late = stall >= TUNNEL_LATE_STALL_MS;
      closeBoth(
        `relay refused the tunnel upgrade (HTTP ${upgradeStatus(response)})` +
          (late
            ? ` — late: this Desktop's main thread was blocked ${Math.round(stall / 1000)}s, so the relay had already ` +
              `closed this phone channel (${RELAY_CHANNEL_WINDOW_MS / 1000}s window); the phone reconnects on its own`
            : ""),
      );
      cloud.terminate();
      if (isRelayAuthRefusal(status) && !late) this.noteUnexplainedTunnelRefusal();
    });
  }
}
