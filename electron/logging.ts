import { app } from "electron";
import fs from "node:fs";
import path from "node:path";
import { redactOperationalSecrets } from "./invocation/event-secret-redaction";
import { recordUsage } from "./usage/usage-events";

/**
 * Durable main-process log file.
 *
 * Console output from a packaged Electron app goes nowhere the user can reach:
 * launching Agentlas.app from Finder discards stdout entirely. That made every
 * `[updater]` / `[mobile-bridge-relay]` diagnostic invisible in exactly the
 * situations they exist for — a silent auto-update failure or a remote relay
 * that never connects. Mirroring console output to a file under the platform's
 * standard log directory is what turns those messages into something a user can
 * actually send us.
 *
 * The existing console call sites are already written to be secret-free (tokens,
 * cookies, pairing codes and relay secrets are never passed to console). This
 * only changes WHERE those same lines land, so it must not become a reason to
 * start logging sensitive values.
 */

const MAX_LOG_BYTES = 5 * 1024 * 1024;
const LOG_FILE = "main.log";
const PREVIOUS_LOG_FILE = "main.previous.log";
const LOG_GENERATIONS = 4;
const LAUNCH_TRACE_FILE = "launches.log";
const PREVIOUS_LAUNCH_TRACE_FILE = "launches.previous.log";
const MAX_LAUNCH_TRACE_BYTES = 512 * 1024;

type ConsoleMethod = "log" | "info" | "warn" | "error";

/**
 * A packaged app can inherit stdout/stderr from a short-lived launcher. Once
 * that launcher closes its pipe, writing to it fails with EPIPE. Console
 * mirroring is diagnostic-only, so a dead parent pipe must never escape into
 * Electron's main-process control flow.
 *
 * ★try/catch 만으로는 못 막는다 (실측 2026-09-07, 오너 기기 크래시 보고).
 *
 *   Uncaught Exception: Error: write EPIPE
 *     at afterWriteDispatched (node:internal/stream_base_commons:159:15)
 *     ...
 *     at console.error (node:internal/console/constructor:444:26)
 *     at writeOriginalConsoleSafely (dist/electron/logging.js:39:9)
 *
 *   39번 줄은 **이 try 블록 안의 `original(...args)`** 다. 동기 throw 였다면 아래
 *   catch 가 삼켰을 것이다. 삼키지 못했다는 것은 EPIPE 가 동기로 던져지지 않았다는
 *   뜻이다 — 소켓 쓰기 실패는 `process.nextTick` 으로 미뤄져 스트림의 `error`
 *   이벤트로 나오고, 듣는 사람이 없으면 그대로 uncaughtException 이 된다.
 *   스택에 이 함수가 보이는 것은 **오류 객체가 만들어진 자리**일 뿐 던져진 자리가 아니다.
 *   (원래 주석이 "throws EPIPE synchronously" 라고 적어 둔 것이 오진이었다.)
 *
 *   그래서 진짜 방어는 여기가 아니라 스트림에 있다 — installStdioErrorGuard().
 */
export function writeOriginalConsoleSafely(
  original: (...args: unknown[]) => void,
  args: unknown[],
): void {
  try {
    original(...args);
  } catch {
    // The durable file sink below remains authoritative when stdio is gone.
  }
}

/**
 * 죽은 stdout/stderr 파이프가 앱을 죽이지 못하게 한다.
 *
 * 진단용 출력 하나가 프로세스를 내리는 것은 어떤 경우에도 옳지 않다. 특히 이 앱에서는
 * 로그가 멈추면 업데이트까지 멈춘 전례가 있다 — 로그는 항상 종속 관계의 **끝**이어야지
 * 앱의 생사를 쥐면 안 된다. EPIPE/ERR_STREAM_DESTROYED 는 조용히 버리고, 그 외 오류는
 * 파일 싱크에만 남긴다(다시 console 로 쓰면 같은 죽은 파이프로 되돌아가 무한 재귀다).
 */
let stdioGuardInstalled = false;
export function installStdioErrorGuard(): void {
  if (stdioGuardInstalled) return;
  stdioGuardInstalled = true;
  for (const stream of [process.stdout, process.stderr]) {
    try {
      // 리스너가 하나라도 있으면 Node 는 'error' 를 uncaughtException 으로 올리지 않는다.
      stream?.on?.("error", () => {
        // 의도적으로 아무것도 하지 않는다. 여기서 console 을 부르면 같은 죽은
        // 파이프로 되돌아가 재귀한다.
      });
    } catch {
      // 스트림이 아예 없는 호스트(윈도 GUI 서브시스템 등)는 지킬 것도 없다.
    }
  }
}

/**
 * An uncaught error in Main is logged, never shown as a modal.
 *
 * Without a listener, Electron's own handler calls dialog.showErrorBox, which on macOS runs NSAlert
 * runModal on the Main thread: every timer, IPC reply and run — and the quit's own 30 s cleanup
 * deadline — stops until a person clicks OK. Production 2026-10-05 15:13 UTC: the updater quit closed
 * the store, a timer threw, and the app sat in that box (sampled: uv__run_timers → microtask →
 * NSAlert runModal) with the downloaded 1.2.61 uninstalled until it was killed; nobody was at the Mac.
 * Electron skips its handler once another listener exists, and the app keeps running as it did after
 * the box was dismissed. Unhandled rejections would otherwise escalate to the same handler.
 */
let mainErrorSinkInstalled = false;
export function installMainProcessErrorSink(): void {
  if (mainErrorSinkInstalled) return;
  mainErrorSinkInstalled = true;
  const report = (label: string, error: unknown) => {
    try {
      console.error(label, error instanceof Error ? error.stack ?? `${error.name}: ${error.message}` : error);
    } catch {
      // A broken log sink must not turn one error into a loop.
    }
  };
  process.on("uncaughtException", (error) => { report("[main] uncaught exception", error); recordUsage("error", { code: "uncaught_exception" }); });
  process.on("unhandledRejection", (reason) => { report("[main] unhandled rejection", reason); recordUsage("error", { code: "unhandled_rejection" }); });
}

let logStream: fs.WriteStream | null = null;
let activeLogPath: string | null = null;
/*
 * ★로그가 조용히 죽던 자리 둘 (실측 2026-08-27).
 *
 * 오너 기기에서 앱이 **네 시간 동안 한 줄도 남기지 않았다.** 프로세스는 살아 있는데
 * 로그도 업데이트도 멈춰 있었고, 로그가 없으니 무엇이 멈춘 건지 볼 수가 없었다 —
 * 로그가 존재하는 이유가 바로 그런 상황인데 그때 없어진다.
 *
 * ① 회전이 시작할 때 한 번만 돌았다. 오래 켜 두는 앱에서는 그 한 번이 지난 뒤로
 *    5MB 상한이 아무 의미가 없고 파일이 끝없이 자란다. 그래서 쓰면서도 잰다.
 * ② 스트림이 한 번 오류를 내면 `logStream = null` 로 **영구히** 꺼졌다. 다시 여는
 *    코드가 없어서 그 세션은 끝까지 침묵한다. 일시적인 오류 하나가 영구 실명이 된다.
 *    이제 다시 열어 본다 — 다만 무한히는 아니고, 정말 못 쓰는 디스크면 포기한다.
 */
let bytesSinceOpen = 0;
let reopenAttempts = 0;
let rotateFailures = 0;
let bytesSinceExistenceCheck = 0;
const MAX_REOPEN_ATTEMPTS = 5;
const MAX_ROTATE_FAILURES = 3;
/*
 * ★밖에서 로그를 치워도 앱은 모른다.
 *
 * 파일을 지워도 열린 손잡이는 살아 있어서 쓰기가 **성공한다** — 사라진 내용물에.
 * 오류가 안 나니 다시 열 계기도 없고, 그 뒤로 남는 줄이 하나도 없다. 오너 기기에서
 * 관찰된 침묵이 정확히 이 모양이었다. 그래서 가끔 "그 자리에 아직 파일이 있는가"를
 * 직접 확인한다. 줄마다 확인하면 비싸므로 일정량마다 한 번만 본다.
 */
const EXISTENCE_CHECK_BYTES = 256 * 1024;

function formatArgument(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Error) return value.stack ?? `${value.name}: ${value.message}`;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function safeDiagnosticText(value: string): string {
  return redactOperationalSecrets(value)
    // Windows profiles (C:\Users\<name>, c:/Users/<name>, JSON-doubled backslashes) carry the user name too. Before
    // the POSIX rule, which would otherwise turn c:/Users/<name> into c:~.
    .replace(/[A-Za-z]:[\\/]+(?:Users|Documents and Settings)[\\/]+[^\\/\s"']+/gi, "~")
    .replace(/\/(?:Users|home)\/[^/\s"']+/g, "~");
}

function safeLaunchArgs(): string[] {
  const sensitiveFlags = new Set([
    "--prompt", "-p", "--message", "--system-prompt", "--api-key", "--token", "--cookie",
    "-e", "--eval",
  ]);
  const result: string[] = [];
  let redactNext = false;
  for (const raw of process.argv.slice(1).slice(0, 24)) {
    const value = String(raw);
    if (redactNext) {
      result.push("<redacted>");
      redactNext = false;
      continue;
    }
    if (value === "-e" || value === "--eval") {
      result.push(value);
      redactNext = true;
      continue;
    }
    if (sensitiveFlags.has(value)) {
      result.push(value);
      redactNext = true;
      continue;
    }
    const inlineFlag = [...sensitiveFlags].find((flag) => value.startsWith(`${flag}=`));
    if (inlineFlag) { result.push(`${inlineFlag}=<redacted>`); continue; }
    if (value.startsWith("agentlas://")) {
      result.push("agentlas://<redacted>");
      continue;
    }
    const display = value.length > 160 ? `${value.slice(0, 157)}...` : value;
    // Paths identify the entry point without persisting a user's workspace path.
    result.push(display.includes(path.sep) ? path.basename(display) : display);
  }
  return result;
}

function launchTraceSnapshot(): Record<string, unknown> {
  const envKeys = Object.keys(process.env);
  const processWithType = process as NodeJS.Process & { type?: string };
  return {
    pid: process.pid,
    ppid: process.ppid,
    exec: path.basename(process.execPath),
    processType: processWithType.type ?? "node",
    packaged: Boolean(app.isPackaged),
    defaultApp: Boolean(process.defaultApp),
    electronRunAsNode: process.env.ELECTRON_RUN_AS_NODE === "1"
      ? "1"
      : (process.env.ELECTRON_RUN_AS_NODE ? "other" : "unset"),
    spawnMarker: envKeys.some((key) => key.startsWith("AGENTLAS_SPAWN_MARKER")),
    headless: process.argv.includes("--graph-surface"),
    args: safeLaunchArgs(),
  };
}

/**
 * A startup record is kept separately from the regular console mirror. It is
 * written synchronously so a short-lived accidental GUI child still leaves
 * its pid/parent/argv and Node-mode evidence even if stdout disappears.
 */
function writeLaunchTrace(directory: string): string | null {
  const file = path.join(directory, LAUNCH_TRACE_FILE);
  try {
    fs.mkdirSync(directory, { recursive: true });
    if (fs.existsSync(file) && fs.statSync(file).size >= MAX_LAUNCH_TRACE_BYTES) {
      const previous = path.join(directory, PREVIOUS_LAUNCH_TRACE_FILE);
      fs.rmSync(previous, { force: true });
      fs.renameSync(file, previous);
    }
    fs.appendFileSync(
      file,
      `${new Date().toISOString()} [launch] ${safeDiagnosticText(JSON.stringify(launchTraceSnapshot()))}\n`,
      { encoding: "utf8", mode: 0o600 },
    );
    return file;
  } catch {
    return null;
  }
}

/** Bounded diagnostic history: active + four 5MB generations. */
function rotateLogGenerations(file: string, previous: string): void {
  for (let generation = LOG_GENERATIONS; generation >= 2; generation -= 1) {
    const older = `${previous}.${generation}`;
    const newer = generation === 2 ? previous : `${previous}.${generation - 1}`;
    fs.rmSync(older, { force: true });
    if (fs.existsSync(newer)) fs.renameSync(newer, older);
  }
  fs.renameSync(file, previous);
}

function rotateIfOversized(file: string, previous: string): void {
  try {
    if (fs.statSync(file).size < MAX_LOG_BYTES) return;
    rotateLogGenerations(file, previous);
  } catch {
    // A missing or unreadable log is not a startup failure.
  }
}

/** Opens the log stream and arms the error handler. Returns false when it could not. */
function openLogStream(file: string): boolean {
  let descriptor: number | null = null;
  try {
    // Bind the descriptor before a burst can rotate the pathname. An async
    // open may otherwise attach an older stream to the newly recreated log,
    // mixing generations and exceeding the byte counter's bound.
    descriptor = fs.openSync(file, "a", 0o600);
    const stream = fs.createWriteStream(file, { fd: descriptor, autoClose: true });
    descriptor = null;
    stream.on("error", () => {
      // 스트림을 버리되 **영구히 끄지는 않는다.** 다음 줄이 다시 열어 본다.
      if (logStream === stream) logStream = null;
    });
    logStream = stream;
    bytesSinceOpen = (() => {
      try { return fs.statSync(file).size; } catch { return 0; }
    })();
    return true;
  } catch {
    if (descriptor !== null) { try { fs.closeSync(descriptor); } catch { /* best effort */ } }
    logStream = null;
    return false;
  }
}

/**
 * 이 줄을 쓸 수 있는 스트림을 돌려준다 — 필요하면 회전하고, 끊겼으면 다시 연다.
 *
 * 조용히 실패해도 되지만 **조용히 영원히** 실패해서는 안 된다. 그 차이가 이 함수다.
 */
function streamForWrite(byteLength: number): fs.WriteStream | null {
  const file = activeLogPath;
  if (!file) return null;
  if (bytesSinceOpen + byteLength >= MAX_LOG_BYTES && logStream) {
    /*
     * 쓰면서 상한에 닿았다 — 시작할 때 한 번 재는 것으로는 오래 켜 둔 앱을 못 지킨다.
     *
     * ★순서가 중요하다: **이름부터 바꾸고 그 다음에 닫는다.**
     *   처음엔 닫고 나서 파일 크기를 다시 재 회전 여부를 정했는데, 스트림 버퍼가 아직
     *   디스크에 안 내려간 상태라 크기가 작게 보여 회전이 거부됐다 — 게이트가 8.2MB 로
     *   자란 파일을 잡아냈다. 이미 얼마를 썼는지는 세고 있으니 다시 잴 이유가 없다.
     *   POSIX 에서 이름을 바꿔도 열린 손잡이는 같은 내용을 따라가므로, 그 뒤 닫으면
     *   버퍼가 옮겨진 파일로 흘러들어 한 줄도 잃지 않는다.
     */
    const previous = path.join(path.dirname(file), PREVIOUS_LOG_FILE);
    const closing = logStream;
    logStream = null;
    try {
      rotateLogGenerations(file, previous);
      rotateFailures = 0;
      try { closing.end(); } catch { /* 닫기 실패는 회전을 막지 않는다 */ }
    } catch {
      /*
       * 아직 옮길 파일이 없거나(스트림이 파일을 만들기 전) 이름을 못 바꾸는 플랫폼이다.
       * 카운터를 0으로 되돌리면 다음 회전까지 또 상한만큼 자라므로 **그대로 두고 다시
       * 시도한다.** 다만 무한히는 아니다 — 연속으로 실패하면 회전을 포기하고 계속 쓴다.
       * 커지는 파일이 침묵보다 낫다.
       */
      logStream = closing;
      rotateFailures += 1;
      if (rotateFailures >= MAX_ROTATE_FAILURES) {
        rotateFailures = 0;
        bytesSinceOpen = 0;
      }
      return logStream;
    }
  }
  bytesSinceExistenceCheck += byteLength;
  if (logStream && bytesSinceExistenceCheck >= EXISTENCE_CHECK_BYTES) {
    bytesSinceExistenceCheck = 0;
    if (!fs.existsSync(file)) {
      // 우리가 쓰던 파일이 사라졌다. 손잡이는 멀쩡해 보이지만 아무 데도 안 남는다.
      try { logStream.end(); } catch { /* 닫기 실패는 재개를 막지 않는다 */ }
      logStream = null;
      bytesSinceOpen = 0;
    }
  }
  if (!logStream) {
    if (reopenAttempts >= MAX_REOPEN_ATTEMPTS) return null;
    reopenAttempts += 1;
    if (!openLogStream(file)) return null;
    // 성공했으면 시도 횟수를 되돌린다 — 상한은 "연속 실패"에만 걸려야 한다.
    reopenAttempts = 0;
  }
  return logStream;
}

/**
 * Mirrors console output into the platform log directory
 * (macOS: ~/Library/Logs/Agentlas, Windows: %APPDATA%/Agentlas/logs).
 * Returns the active log path, or null when logging could not be started —
 * logging must never prevent the app from booting.
 */
export function initFileLogging(): string | null {
  // 파일 싱크를 못 열더라도 죽은 파이프 방어는 반드시 걸린다 — 아래 early return 보다 먼저.
  installStdioErrorGuard();
  if (activeLogPath) return activeLogPath;
  try {
    const directory = app.getPath("logs");
    fs.mkdirSync(directory, { recursive: true });
    const file = path.join(directory, LOG_FILE);
    rotateIfOversized(file, path.join(directory, PREVIOUS_LOG_FILE));
    activeLogPath = file;
    if (!openLogStream(file)) return null;

    for (const method of ["log", "info", "warn", "error"] as ConsoleMethod[]) {
      const original = console[method].bind(console);
      console[method] = (...args: unknown[]) => {
        writeOriginalConsoleSafely(original, args);
        try {
          const safeText = safeDiagnosticText(args.map(formatArgument).join(" "));
          const line = `${new Date().toISOString()} [${method}] ${safeText}\n`;
          const bytes = Buffer.byteLength(line);
          const stream = streamForWrite(bytes);
          if (!stream) return;
          stream.write(line);
          bytesSinceOpen += bytes;
        } catch {
          // Never let logging throw into a caller's control flow.
        }
      };
    }
    const launchTrace = writeLaunchTrace(directory);
    console.info(`[logging] main process log: ${file}`);
    console.info("[launch] startup", JSON.stringify(launchTraceSnapshot()), launchTrace ? `trace=${launchTrace}` : "trace=unavailable");
    return file;
  } catch {
    return null;
  }
}

/**
 * Appends one synchronous line to launches.log beside main.log. main.log is shared by every instance of an
 * install identity and its lines carry no pid, so lifecycle records that must be attributable to one
 * process (why it quit, its exit code) go here with the pid, next to that process's startup record.
 */
export function appendLaunchTrace(kind: string, payload: Record<string, unknown>): boolean {
  if (!activeLogPath) return false;
  try {
    fs.appendFileSync(
      path.join(path.dirname(activeLogPath), LAUNCH_TRACE_FILE),
      `${new Date().toISOString()} [${kind}] ${safeDiagnosticText(JSON.stringify({ pid: process.pid, ...payload }))}\n`,
      { encoding: "utf8", mode: 0o600 },
    );
    return true;
  } catch {
    return false;
  }
}

/** Absolute path of the active log file, or null when file logging is off. */
export function mainLogFilePath(): string | null {
  return activeLogPath;
}
