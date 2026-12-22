// 크로스플랫폼 CLI 실행 헬퍼.
//
// Windows에서 npm 전역 CLI(claude/codex/kimi/grok)는 `claude.cmd` 같은 셸 심으로
// 설치된다. Node의 child_process.spawn/execFile은 `shell:true` 없이는 `.cmd`/`.bat`
// 를 실행하지 못해(ENOENT), 감지와 실행이 모두 실패했다. cross-spawn은 PATH+PATHEXT로
// 심을 찾아주고 인자를 cmd.exe에 안전하게 전달한다(수동 셸 인용 없이).
import crossSpawn from "cross-spawn";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { StringDecoder } from "node:string_decoder";
import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { userDataPath } from "../runtime-paths";
import { onHostShutdown } from "../host-lifecycle";
import { currentRunPriority, nicenessForPriority } from "./run-priority";
import {
  AGENTLAS_SPAWN_MARKER_ENV,
  recordSpawnedRunChild,
  rememberSpawnedRunChildCommand,
} from "./spawn-registry";
import { markChildHostKilled, observeChildDeath } from "./child-death";
import { resolveManagedNodeRuntime } from "./managed-node";
import { nativeCliBinDirs } from "./native-cli";
import { claimAttemptChild, type AttemptChildren } from "./attempt-children";
import { agentStartedDescendants, commandOfProcessSync, listeningProcesses, listeningProcessesSync, orphansLeftInFolder, readProcessTable, readProcessTableSync } from "./process-table";
import { memoryEnvForSpawn } from "./memory-env";
import { windowsCmdSpawnArgs } from "./windows-cmd-quote";
import { commandForSpawn, isAbsolutePathEntry, resolveBareCommand, withNoCurrentDirectoryExeSearch } from "./safe-executable";

/**
 * 패키지된 GUI 앱(Finder/Dock 실행)은 로그인 셸의 PATH를 상속받지 못해 PATH가
 * 최소(`/usr/bin:/bin:/usr/sbin:/sbin`)다. 그 결과 (1) bare 커맨드(claude/codex/agy)
 * 감지가 실패하고, (2) node 기반 CLI(codex.js 등)가 셰뱅의 `env node`로 node를
 * 못 찾아 죽는다. 흔한 CLI/런타임 bin 디렉터리를 보강해 둘 다 해결한다. Agentlas가 직접
 * 설치하고 검증한 prefix만 기존 PATH보다 먼저 두고, 그 밖의 사용자/시스템 후보는 원래
 * PATH 우선순위를 유지한다.
 */
/** Official AGY standalone location; keep it behind the inherited/managed PATH. */
export function standardAntigravityBinDirs(
  env: NodeJS.ProcessEnv = process.env,
  platform = process.platform,
): string[] {
  if (platform !== "win32") return [];
  const key = Object.keys(env).filter((name) => name.toLowerCase() === "localappdata").sort()[0];
  const local = key ? env[key]?.trim() : undefined;
  if (!local || !path.win32.isAbsolute(local) || /[\u0000\r\n]/u.test(local)) return [];
  return [path.win32.join(local, "agy", "bin")];
}

function cliSearchDirs(env: NodeJS.ProcessEnv = process.env): string[] {
  if (process.platform === "win32") {
    return [
      path.join(os.homedir(), ".local", "bin"),
      path.join(os.homedir(), ".agentlas", "npm"),
      path.join(process.env.APPDATA ?? "", "npm"),
      path.join(process.env.LOCALAPPDATA ?? "", "npm"),
      ...standardAntigravityBinDirs(env),
    ].filter(Boolean);
  }
  const home = os.homedir();
  return [
    path.join(home, ".local/bin"), // 네이티브 인스톨러: claude/codex/agy
    path.join(home, ".agentlas/npm/bin"), // Agentlas가 관리하는 최신 npm prefix
    path.join(home, ".codex/bin"),
    path.join(home, ".claude/local"),
    path.join(home, ".bun/bin"),
    path.join(home, ".volta/bin"),
    path.join(home, ".nvm/current/bin"),
    "/opt/homebrew/bin",
    "/opt/homebrew/sbin",
    "/usr/local/bin",
    "/usr/bin",
  ];
}

/**
 * 앱이 들고 다니는 Node 의 실행 디렉터리. 없으면 null.
 *
 * ★ 왜 실행 PATH 에 있어야 하나 (2026-08-24 실측):
 * 설치되는 CLI 중 codex·kimi·grok 은 `#!/usr/bin/env node` 로 시작한다 — **실행 시점에
 * PATH 에서 node 를 찾는다.** 위 cliSearchDirs() 는 그 사실을 알고 흔한 node 위치를
 * 나열하지만, 그것은 **이미 Node 가 있는 사람만 구제한다.** Node 가 없는 사용자에게는
 * 그 목록의 어느 칸에도 node 가 없어서, 앱이 CLI 를 설치해 줘도 첫 실행이
 * `env: node: No such file or directory` 로 죽는다.
 *
 * 기존 PATH 보다 **뒤**, 보충 경로보다 **앞**에 둔다: 사용자가 이미 쓰는 node 가 있으면
 * 그쪽을 존중하고(오폭 0), 없을 때만 앱이 들고 온 것으로 살린다.
 */
function bundledNodeBinDir(): string | null {
  try {
    const bundled = resolveManagedNodeRuntime();
    if (!bundled.ok) return null;
    return path.dirname(bundled.runtime.node);
  } catch {
    return null;
  }
}

function managedCliDir(): string {
  return process.platform === "win32"
    ? path.join(os.homedir(), ".agentlas", "npm")
    : path.join(os.homedir(), ".agentlas", "npm", "bin");
}

function preferredManagedCliDir(): string | null {
  const managed = managedCliDir();
  // Preview builds briefly stored a generic node.cmd beside provider shims.
  // Never put that directory before a project's PATH until Connect migrates it
  // to the isolated npm-bootstrap directory and direct provider launchers.
  if (process.platform === "win32" && fs.existsSync(path.join(managed, "node.cmd"))) return null;
  return managed;
}

/** Read the PATH entry Node will actually pass to a child. */
export function cliPathValue(env: NodeJS.ProcessEnv): string {
  if (process.platform !== "win32") return env.PATH ?? "";
  // Node selects the first lexicographic key when Windows receives duplicates.
  const key = Object.keys(env).filter((entry) => entry.toLowerCase() === "path").sort()[0];
  return key ? env[key] ?? "" : "";
}

export function setCliPath(env: NodeJS.ProcessEnv, value: string): NodeJS.ProcessEnv {
  const next = { ...env };
  if (process.platform === "win32") {
    for (const key of Object.keys(next)) if (key.toLowerCase() === "path") delete next[key];
  }
  next.PATH = value;
  return next;
}

/** Agentlas 관리 CLI를 우선하고 그 뒤에 기존 PATH와 보충 경로를 둔 새 env 반환. */
export function withCliPath(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const sep = path.delimiter;
  // Relative and empty entries resolve against the child's working folder (the user's project): never inherited.
  const existing = cliPathValue(base).split(sep).filter((entry) => isAbsolutePathEntry(entry, process.platform));
  const managed = preferredManagedCliDir();
  const bundledNode = bundledNodeBinDir();
  const supplementary = cliSearchDirs(base);
  // The documented intent above is "respect a node the user already has". A Finder/Dock launch inherits only
  // /usr/bin:/bin:/usr/sbin:/sbin, so the user's node lives in a supplementary dir (/opt/homebrew/bin, ~/.volta/bin, ...);
  // putting the bundled node before those shadowed it. Measured: `agentlas` (npm, native driver built for the
  // user's Node 25) failed inside Agentlas shells because `env node` resolved to the bundled Node 24 (ABI mismatch).
  const userNode = bundledNode
    ? [...existing, ...supplementary].some((dir) => dir !== bundledNode && hasNodeExecutable(dir))
    : false;
  const merged = Array.from(new Set([
    // 검증된 공식 네이티브 exe(윈도우)가 맨 앞 — install-cli searchDirs()와 같은 순서.
    ...nativeCliBinDirs(),
    ...(managed ? [managed] : []),
    ...existing.filter((entry) => entry !== managed),
    ...(bundledNode && !userNode ? [bundledNode] : []),
    ...supplementary,
    ...(bundledNode && userNode ? [bundledNode] : []),
  ].filter(Boolean)));
  return setCliPath(base, merged.join(sep));
}

/** A regular executable `node` (node.exe on Windows) directly in dir. */
export function hasNodeExecutable(dir: string, platform = process.platform): boolean {
  try {
    const file = path.join(dir, platform === "win32" ? "node.exe" : "node");
    const stat = fs.statSync(file);
    if (!stat.isFile()) return false;
    if (platform === "win32") return true;
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Electron's executable is also the bundled Node runtime.  Any child that
 * invokes that executable must opt into Node mode or macOS/Windows starts a
 * second Agentlas GUI window instead of running the requested script.
 *
 * Keep this check path-based (including symlinks) and only apply it to the
 * current Electron binary. Provider CLIs must retain their caller environment.
 */
export function isCurrentElectronExecutable(command: string): boolean {
  if (!process.versions.electron || !command) return false;
  try {
    const current = fs.realpathSync(process.execPath);
    const candidate = fs.realpathSync(path.isAbsolute(command) ? command : path.resolve(command));
    return process.platform === "win32"
      ? current.toLowerCase() === candidate.toLowerCase()
      : current === candidate;
  } catch {
    const current = path.resolve(process.execPath);
    const candidate = path.resolve(command);
    return process.platform === "win32"
      ? current.toLowerCase() === candidate.toLowerCase()
      : current === candidate;
  }
}

/** Environment for a CLI child, with a hard Node-mode guard for self-spawns. */
export function envForCli(command: string, base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env = withCliPath(base);
  // Bun-based CLIs (including Claude Code) compile NODE_ENV into a JSON define.
  // A trailing newline inherited from a GUI launcher makes even `claude --version`
  // fail while parsing defines.json. Canonicalize only known Node modes; leave
  // custom values alone so this boundary does not reinterpret caller settings.
  const nodeEnv = env.NODE_ENV;
  if (nodeEnv && /^(?:development|production|test)$/.test(nodeEnv.trim())) {
    env.NODE_ENV = nodeEnv.trim();
  }
  if (isCurrentElectronExecutable(command)) env.ELECTRON_RUN_AS_NODE = "1";
  return env;
}

interface WindowsCliLaunchPlan {
  command: string;
  args: string[];
  options: SpawnOptions;
  file?: string;
}

/** libuv's non-verbatim Windows argv quoting, measured in UTF-16 code units. */
function quoteWindowsCliArgument(value: string): string {
  if (!value.length) return '""';
  if (!/[ \t"]/u.test(value)) return value;
  let quoted = '"', backslashes = 0;
  for (const character of value) {
    if (character === "\\") { backslashes++; continue; }
    quoted += character === '"'
      ? "\\".repeat(backslashes * 2 + 1) + '"'
      : "\\".repeat(backslashes) + character;
    backslashes = 0;
  }
  return quoted + "\\".repeat(backslashes * 2) + '"';
}

export interface WindowsCliCommandBudget {
  transport: "cmd" | "native";
  nativeUtf16WithNull: number;
  cmdUtf16: number | null;
  fits: boolean;
}

/** Counts the actual parsed argv, including executable, flags and shell escaping. */
export function measureWindowsCliCommand(plan: WindowsCliLaunchPlan): WindowsCliCommandBudget {
  const verbatim = plan.options.windowsVerbatimArguments === true;
  const argv = [plan.options.argv0 ?? plan.command, ...plan.args];
  const serialized = argv.map((value) => verbatim ? value : quoteWindowsCliArgument(value)).join(" ");
  const cmd = verbatim && plan.args[0] === "/d" && plan.args[1] === "/s" && plan.args[2] === "/c";
  const nativeUtf16WithNull = serialized.length + 1;
  const cmdUtf16 = cmd ? serialized.length : null;
  return { transport: cmd ? "cmd" : "native", nativeUtf16WithNull, cmdUtf16,
    fits: nativeUtf16WithNull <= 32_767 && (cmdUtf16 === null || cmdUtf16 <= 8_191) };
}

/** Parse with the same launch plan, child env and cwd as spawnCli; never spawn. */
export function windowsCliCommandBudget(
  command: string,
  args: string[],
  options: SpawnOptions,
): WindowsCliCommandBudget | null {
  if (process.platform !== "win32") return null;
  const plan = planWindowsCliSpawn(command, args, {
    ...options, env: envForCli(command, options.env ?? process.env),
  }, { validate: false });
  // Preserve the original missing-executable path; null is not a proven budget.
  if (!plan.file) return null;
  return measureWindowsCliCommand(plan);
}

/*
 * ── How a CLI starts on Windows ──────────────────────────────────────────────────────────────────────────────────
 * cross-spawn runs every `.cmd` through `cmd.exe /d /s /c "<line>"` and escapes cmd's meta characters once. A batch
 * file that forwards `%*` (every npm cmd-shim: %APPDATA%\npm\codex.cmd, claude.cmd, npx.cmd, grok.cmd) makes cmd
 * parse the arguments a second time, and cross-spawn doubles the escaping only for shims under `node_modules\.bin`.
 * A global shim therefore split a JSON/TOML argument at `&` when a user or project path held one (`R&D`), dropped `^`,
 * and cut every argument at a newline (2026-10-24 Windows audit F5). cmd.exe also refuses a UNC current directory and
 * silently runs in C:\Windows (F10), and its leader is cmd.exe instead of the agent (F2).
 *
 * So, in this order:
 *  1. an npm cmd-shim is not run through cmd.exe at all: the program it names (a native `.exe`, or `node.exe` with the
 *     package's script, exactly as the shim would choose) starts directly with libuv's argv quoting;
 *  2. any other batch that re-parses its arguments gets cross-spawn's double escaping;
 *  3. what cmd.exe cannot carry is refused with a typed error rather than silently changed: a newline in an argument
 *     (`windows_cmd_argument_newline`) and a UNC working folder (`windows_unc_cwd_cmd_unsupported`).
 * macOS and Linux never reach this: spawnCli calls cross-spawn unchanged there.
 */
interface CrossSpawnParsed {
  command: string;
  args: string[];
  options: SpawnOptions;
  file?: string;
}
const crossSpawnInternals = crossSpawn as unknown as {
  _parse(command: string, args: string[], options: SpawnOptions): CrossSpawnParsed;
  _enoent: { hookChildProcess(child: ChildProcess, parsed: CrossSpawnParsed): void };
};
// cross-spawn's escape.js mis-escapes a run of two or more backslashes before a quote or at the end (a `\\"` ending
// swallowed the arguments after it), so the cmd line is built by windows-cmd-quote.ts, not by cross-spawn.
const CROSS_SPAWN_CMD_SHIM = /node_modules[\\/]\.bin[\\/][^\\/]+\.cmd$/i;

export const WINDOWS_CMD_ARGUMENT_NEWLINE = "windows_cmd_argument_newline";
export const WINDOWS_UNC_CWD_CMD_UNSUPPORTED = "windows_unc_cwd_cmd_unsupported";

function windowsLaunchError(code: string, message: string): Error {
  return Object.assign(new Error(`${code}: ${message}`), { code });
}

/** `\\server\share\…` or `\\?\UNC\server\share\…` (not a `\\?\C:\` or `\\.\` device path). */
export function isWindowsUncPath(value: string): boolean {
  return /^[\\/]{2}\?[\\/]UNC[\\/]/i.test(value) || /^[\\/]{2}(?![?.][\\/])[^\\/]+[\\/][^\\/]+/.test(value);
}

/**
 * The program an npm cmd-shim runs with `%*`. Modern cmd-shim: `"%_prog%"  "%dp0%\node_modules\…\cli.js" %*` (node,
 * `%dp0%\node.exe` when present) or `"%dp0%\node_modules\…\claude.exe"   %*`; older: `"%~dp0\node.exe" "%~dp0\…js" %*`.
 * A shim that passes its own flags before the script (a `#!/usr/bin/env node --flag` package) does not match and keeps
 * the cmd route.
 */
export function windowsNpmShimTarget(text: string): { kind: "node" | "exe"; relative: string } | null {
  const node = /(?:"%_prog%"|"%~dp0\\node\.exe"|(?:^|[\s(&])node)[ \t]+"%(?:dp0%|~dp0)\\([^"%\r\n]+\.(?:js|cjs|mjs))"[ \t]+%\*/im.exec(text);
  if (node) return { kind: "node", relative: node[1]! };
  const exe = /(?:^|[\s&])"%(?:dp0%|~dp0)\\([^"%\r\n]+\.exe)"[ \t]+%\*/im.exec(text);
  if (exe) return { kind: "exe", relative: exe[1]! };
  return null;
}

function regularFile(file: string): boolean {
  try { return fs.statSync(file).isFile(); } catch { return false; }
}

function readWindowsBatch(file: string): string | null {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > 16_384) return null;
    return fs.readFileSync(file, "latin1");
  } catch {
    return null;
  }
}

export interface WindowsCliSpawnPlan extends WindowsCliLaunchPlan {
  route: "native" | "npm-shim-direct" | "cmd";
  /** The cross-spawn parse for the cmd route; its ENOENT hook needs it. */
  parsed?: CrossSpawnParsed;
  /** The executable identity the spawn ledger records (what the OS will report for this PID). */
  identity: string;
}

/** Windows launch plan for spawnCli (pure apart from reading the batch file and checking files exist). */
export function planWindowsCliSpawn(
  command: string,
  args: string[],
  options: SpawnOptions,
  opts: { validate?: boolean } = {},
): WindowsCliSpawnPlan {
  // cross-spawn and libuv look in options.cwd before PATH on Windows; resolve a bare name from PATH first, so a
  // program of that name in the project folder is never the one that starts. Explicit paths are unchanged.
  const requested = command;
  command = commandForSpawn(command, options.env ?? process.env, "win32");
  const parsed = crossSpawnInternals._parse(command, args, options);
  const viaCmd = Boolean(parsed.file) && /\.(?:cmd|bat)$/i.test(parsed.file ?? "")
    && parsed.options.windowsVerbatimArguments === true;
  if (!viaCmd) {
    return { command, args: [...args], options, file: parsed.file, route: "native", identity: requested };
  }
  const batch = parsed.file!;
  const text = readWindowsBatch(batch);
  const target = text ? windowsNpmShimTarget(text) : null;
  if (target) {
    const dir = path.dirname(batch);
    const program = path.join(dir, ...target.relative.split(/[\\/]+/).filter(Boolean));
    if (regularFile(program)) {
      if (target.kind === "exe") {
        return { command: program, args: [...args], options, file: program, route: "npm-shim-direct", identity: program };
      }
      const local = path.join(dir, "node.exe");
      const found = resolveBareCommand("node", options.env ?? process.env, "win32");
      const node = regularFile(local) ? local : found.kind === "resolved" ? found.command : undefined;
      if (node && /\.exe$/i.test(node)) {
        return { command: node, args: [program, ...args], options, file: node, route: "npm-shim-direct", identity: node };
      }
    }
  }
  if (opts.validate !== false) {
    if (args.some((arg) => /[\r\n]/.test(arg))) {
      throw windowsLaunchError(WINDOWS_CMD_ARGUMENT_NEWLINE,
        `${path.basename(batch)} runs through cmd.exe, which ends a command at a line break; pass multi-line text on stdin or in a file`);
    }
    if (typeof options.cwd === "string" && isWindowsUncPath(options.cwd)) {
      throw windowsLaunchError(WINDOWS_UNC_CWD_CMD_UNSUPPORTED,
        `${path.basename(batch)} runs through cmd.exe, which cannot use a network (UNC) folder as its working folder`);
    }
  }
  // A batch that forwards its arguments re-parses them: escape for both passes (cross-spawn does this only under
  // node_modules\.bin). One that cannot be read is treated as an npm-style shim, the common case.
  const reparses = text === null || /%\*|%~?[0-9]/.test(text);
  parsed.args = windowsCmdSpawnArgs(path.normalize(command), args, reparses || CROSS_SPAWN_CMD_SHIM.test(batch));
  // cmd.exe itself searches the working folder for what the batch starts (`node` inside a shim) unless this is set.
  parsed.options = { ...parsed.options, env: withNoCurrentDirectoryExeSearch(parsed.options.env) };
  return { command: parsed.command, args: parsed.args, options: parsed.options, file: batch, route: "cmd", parsed, identity: requested };
}

/** child_process.spawn 대체 — Windows `.cmd`/`.bat` 심 해석 + GUI용 PATH 보강. */
let lastSelfSpawnDiagnosticAt: number | null = null;
let suppressedSelfSpawnDiagnostics = 0;

export function spawnCli(
  command: string,
  args: string[],
  options: SpawnOptions,
): ChildProcess {
  const env = envForCli(command, memoryEnvForSpawn(options.env ?? process.env));
  if (isCurrentElectronExecutable(command)) {
    const now = Date.now();
    if (lastSelfSpawnDiagnosticAt === null || now - lastSelfSpawnDiagnosticAt >= 60_000) {
      console.info("[runtime-spawn-self]", JSON.stringify({
        parentPid: process.pid,
        command: path.basename(command),
        electronRunAsNode: env.ELECTRON_RUN_AS_NODE === "1",
        argsCount: args.length,
        repeatedSpawns: suppressedSelfSpawnDiagnostics,
      }));
      lastSelfSpawnDiagnosticAt = now;
      suppressedSelfSpawnDiagnostics = 0;
    } else suppressedSelfSpawnDiagnostics += 1;
  }
  const spawnOptions: SpawnOptions = {
    // A GUI parent on Windows gives every console child (CLI .cmd shims via cmd.exe, node, python) its own
    // visible console window unless hidden. Callers that need a console must pass windowsHide: false.
    windowsHide: true,
    ...options,
    env: {
      ...env,
      // 우리가 띄운 트리라는 표식 — ps 로 사람이 식별하고, 고아 수거(spawn-registry)의
      // 부가 증거가 된다. 손자(MCP/빌드)에도 상속되므로 트리 전체가 표식을 가진다.
      [AGENTLAS_SPAWN_MARKER_ENV]: `agentlas:${process.pid}`,
    },
  };
  let child: ChildProcess;
  let identity = command;
  if (process.platform === "win32") {
    const plan = planWindowsCliSpawn(command, args, spawnOptions);
    identity = plan.identity;
    if (plan.parsed) {
      child = nodeSpawn(plan.command, plan.args, { windowsHide: true, ...plan.options });
      crossSpawnInternals._enoent.hookChildProcess(child, plan.parsed);
    } else {
      child = crossSpawn(plan.command, plan.args, { windowsHide: true, ...plan.options });
    }
  } else {
    // spawnOptions already defaults windowsHide (an explicit caller choice wins); repeated for the console census.
    child = crossSpawn(command, args, { windowsHide: true, ...spawnOptions });
  }
  // A CLI may exit normally while an MCP grandchild keeps running, possibly
  // holding stdout/stderr open so `close` never arrives. Reclaim its owned
  // group on `exit`, with the same TERM -> KILL escalation as cancellation.
  // Only a detached child owns its group; never signal a shared host group.
  if (options.detached && process.platform !== "win32" && child.pid) {
    child.once("exit", () => killCliTree(child));
  }
  // On Windows a .cmd shim runs through cmd.exe, so child.spawnfile alone loses
  // the provider executable identity. Remember the original command (never its
  // arguments) for the crash-recovery ledger; an npm shim started directly
  // records the executable that really runs, which is what the OS reports.
  rememberSpawnedRunChildCommand(child, identity);
  if (typeof options.cwd === "string" && options.cwd) spawnedIn.set(child, { cwd: options.cwd, at: Date.now() });
  return child;
}

/** Where a CLI was started and when: the folder its agent's left-behind processes are looked for in (sweepOrphansLeftByTurn). */
const spawnedIn = new WeakMap<ChildProcess, { cwd: string; at: number }>();
/** Servers a turn left running on purpose (pid -> command line): spared by every end of a turn or of a CLI, ended only when the app quits (endKeptServers). */
const keptServers = new Map<number, string>();
/** At most this many are remembered (kept servers); past it the ones that already ended are forgotten first. */
const KEPT_SERVERS_MAX = 32;
function rememberKeptServer(pid: number, command: string): void {
  if (keptServers.size >= KEPT_SERVERS_MAX) keptServerList();
  if (keptServers.size < KEPT_SERVERS_MAX) keptServers.set(pid, command);
}
/** True from the moment the host is quitting: only then is a server ended with the CLI whose agent started it. */
let hostQuitting = false;
function endKeptServers(): void {
  hostQuitting = true;
  const listed = [...keptServers].map(([pid, command]) => ({ pid, command }));
  keptServers.clear();
  endAgentStartedProcesses(listed, 500);
}
/** The servers still running that a turn kept (for a surface that lists them); forgets the ones that ended. */
export function keptServerList(): Array<{ pid: number; command: string }> {
  for (const [pid, command] of keptServers) if (commandOfProcessSync(pid) !== command) keptServers.delete(pid);
  return [...keptServers].map(([pid, command]) => ({ pid, command }));
}

/** A process younger than the turn by up to this many seconds more still counts as the turn's (the poll that dates the turn is 1.5 s late). */
const TURN_ORPHAN_MARGIN_S = 5;

/**
 * Ends what a turn started and left running: a server an agent started with `&` from a shell tool (`python -m http.server`) answers to PID 1 once its
 * shell ended with the command, so it is in no process group of the run and the lineage poll (a read every 1.5 s) may never have seen it. It stays up
 * after the turn, in the person's folder, until the CLI is closed (a resident CLI: hours) or never (.0.0.1:8765 and:8777 stayed
 * after "open it and show me"). The same three facts find it with no list of names: started during the turn, orphaned, and working in the run's folder
 * (process-table.ts orphansLeftInFolder). Called when a one-shot CLI exits and when a resident CLI finishes a turn. POSIX only (Windows: taskkill /T walks
 * the live chain when the CLI is ended; there is no orphan read there).
 */
async function sweepOrphansLeftByTurn(child: ChildProcess, sinceMs: number): Promise<void> {
  const where = spawnedIn.get(child);
  if (!where || process.platform === "win32") return;
  const ended = await orphansLeftInFolder(where.cwd, Math.max(1, Math.ceil((Date.now() - sinceMs) / 1000) + TURN_ORPHAN_MARGIN_S)).catch(() => []);
  if (ended.length === 0) return;
  // A process that listens on a port is a server, not a leftover: an agent started it to be used (the person may have asked for it to stay on),
  // and the answer names its address. It is kept (until the app quits) and never ended by this sweep.
  const servers = await listeningProcesses(ended.map((row) => row.pid)).catch(() => new Set<number>());
  for (const row of ended) if (servers.has(row.pid)) rememberKeptServer(row.pid, row.command);
  const leftovers = ended.filter((row) => !servers.has(row.pid));
  if (leftovers.length > 0) endAgentStartedProcesses(leftovers.map((row) => ({ pid: row.pid, command: row.command })), 1_000);
  console.info("[runtime-turn-orphans]", JSON.stringify({ ended: leftovers.length, kept: servers.size, cliPid: child.pid ?? null }));
}

/**
 * 큰 프롬프트를 커맨드라인 인자가 아니라 자식 stdin으로 전달한다.
 * Windows에서 CLI는 `.cmd` 심 → cmd.exe로 실행되는데, cmd.exe 커맨드라인은
 * ~8191자 한계 + 인자 내 개행 불가다. Agentlas 시스템 프롬프트만 ~24KB라
 * 큰 프롬프트를 argv로 넘기면 잘려서 CLI가 exit 1로 죽는다(= "Windows에서만 안 됨").
 * stdin은 이 한계를 받지 않는다(macOS/Linux도 동일하게 안전).
 * 자식이 stdin을 다 읽기 전에 종료하면 EPIPE가 나는데 무시한다.
 */
export function writeStdin(child: ChildProcess, payload: string): void {
  const stdin = child.stdin;
  if (!stdin) return;
  // try/catch alone cannot catch a later EPIPE event. Keep an error listener attached for the
  // whole stream lifetime, and avoid scheduling a write after the child already closed stdin.
  stdin.on("error", (error: NodeJS.ErrnoException) => {
    if (
      error.code !== "EPIPE" &&
      error.code !== "ERR_STREAM_DESTROYED" &&
      error.code !== "ERR_STREAM_WRITE_AFTER_END"
    ) {
      console.error("[runtime] child stdin failed:", error.message);
    }
  });
  if (stdin.destroyed || stdin.writableEnded || stdin.writableFinished || !stdin.writable) return;
  try {
    // One end(payload) call leaves a smaller write-vs-exit race than write(payload) followed by end().
    stdin.end(payload);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "EPIPE" && code !== "ERR_STREAM_DESTROYED" && code !== "ERR_STREAM_WRITE_AFTER_END") {
      console.error("[runtime] child stdin write failed:", error);
    }
  }
}

/**
 * CLI 러너가 실행될 안전한 작업 디렉터리.
 * 패키지된 앱은 cwd가 `/`(또는 앱 번들)이라 Claude는 권한 오류, Codex는
 * "not inside a trusted directory"로 실패한다. userData 아래 쓰기 가능한
 * 전용 폴더를 만들어 cwd로 사용한다.
 */
let _runCwd: string | null = null;
/**
 * ★AI가 짠 JS 코드 스텝을 돌릴 node 실행 파일. Electron 안에서는 `ELECTRON_RUN_AS_NODE`가
 * 붙은 자기 자신이 아니라 순수 node가 필요하다 — 아니면 사용자 코드가 Electron API에 닿는다.
 * (tool-factory의 nodeExecPath와 같은 규칙 — 코드 실행기가 공유한다.)
 */
export function nodeExecPathForCode(): string {
  const versions = process.versions as NodeJS.ProcessVersions & { electron?: string };
  return process.env.npm_node_execpath || process.env.NODE || (versions.electron ? "node" : process.execPath);
}

/**
 * The node to START now. A bare "node" (what nodeExecPathForCode returns under Electron) is a name Windows looks up in the
 * child's working folder before PATH, and these children run in a project, tool or app folder: resolve it from PATH to the
 * absolute file. Explicit paths and the other platforms are unchanged. (Do not store the result: it is machine-specific.)
 */
export function nodeCommandToStart(command: string): string {
  return process.platform === "win32" ? commandForSpawn(command, withCliPath(process.env), "win32") : command;
}

export function agentRunCwd(): string {
  if (_runCwd) return _runCwd;
  const dir = userDataPath("agent-cwd");
  try {
    fs.mkdirSync(dir, { recursive: true });
    _runCwd = dir;
  } catch {
    _runCwd = os.homedir();
  }
  return _runCwd;
}

/**
 * `<command> --version` 베스트에포트 실행. CLI가 PATH(또는 절대경로)에 있고
 * 실행 가능하면 버전 문자열을, 아니면 null을 반환한다. Windows 심도 해석된다.
 */
/**
 * 후보 경로 중 실제로 쓸 수 있는 첫 항목. 러너 다섯이 같은 함수를 손으로 들고
 * 있다가 kimi 사본만 몰래 달라졌던 것(진리값 판정이라 빈 버전 문자열을 거절)을
 * 여기 한 벌로 통합했다.
 * - bare 커맨드명: PATH(+Windows PATHEXT)로 probeCliVersion 해석(.cmd 심 포함).
 * - 절대경로: 기본은 존재 확인만. probeAbsolute는 절대경로에도 버전 프로브를
 *   요구한다(존재하지만 실행이 죽는 바이너리를 거르는 kimi의 강한 판정).
 */
export async function firstExistingCli(
  paths: string[],
  options?: { probeTimeoutMs?: number; probeAbsolute?: boolean },
): Promise<string | null> {
  const timeout = options?.probeTimeoutMs ?? 2000;
  for (const candidate of paths) {
    if (!path.isAbsolute(candidate)) {
      // bare 커맨드명 — PATH(+Windows PATHEXT)로 해석. .cmd 심 포함.
      const probe = await probeCliVersionOutcome(candidate, timeout);
      if (probe.version !== null) return candidate;
      // A probe that ran out of time is not absence. Under load (W7 2026-10-18, load average 47) the bare name's
      // `--version` took over 2 s, the next candidate (the absolute ~/.local/bin path) won, and the same executable got
      // a second spelling: the team binding's source digest no longer matched (one-team-runtime-changed) and the
      // judgment fingerprint changed. When the name is an executable on the CLI PATH, it is still this candidate.
      if (probe.timedOut && bareCliOnPath(candidate)) return candidate;
      continue;
    }
    try {
      await fs.promises.access(candidate);
    } catch {
      continue;
    }
    if (options?.probeAbsolute) {
      if ((await probeCliVersion(candidate, timeout)) !== null) return candidate;
      continue;
    }
    return candidate;
  }
  return null;
}

export function probeCliVersion(command: string, timeoutMs = 3000): Promise<string | null> {
  return probeCliVersionOutcome(command, timeoutMs).then((outcome) => outcome.version);
}

interface CliVersionProbeOutcome { version: string | null; timedOut: boolean }

function probeCliVersionOutcome(command: string, timeoutMs: number): Promise<CliVersionProbeOutcome> {
  const cacheMs = Number(process.env.AGENTLAS_RUNTIME_PROBE_CACHE_MS ?? 30_000);
  const key = `${command}\0${timeoutMs}`;
  const now = Date.now();
  const cached = versionProbeCache.get(key);
  if (cached) {
    // Inside the window nothing changed: an answer, or a probe still in flight, is shared as before.
    if (now - cached.at < cacheMs) return cached.promise;
    // Past the window the same executable file still answers the same version, so no process is started until the file
    // changes (an update or a reinstall is a new identity). Measured a real installation: an idle background
    // service started `kimi --version` (a 175 MB node process) and `agy --version` every 30 s, each time this window
    // ended, for as long as anything kept asking which runtimes exist. No identity (a Windows command shim, an unresolved
    // name) or no version read: asked again, as before.
    if (cached.version && cached.identity !== null && cached.identity === cliFileIdentity(command)) return cached.promise;
  }

  const promise = runProbeCliVersion(command, timeoutMs);
  const entry: VersionProbeEntry = { at: now, identity: cliFileIdentity(command), version: null, promise };
  versionProbeCache.set(key, entry);
  void promise.then((outcome) => {
    entry.version = outcome.version;
    // A timed-out probe answers this caller only: the next one probes again instead of reading "no version" for 30 s.
    if (outcome.timedOut && versionProbeCache.get(key) === entry) versionProbeCache.delete(key);
  });
  return promise;
}

interface VersionProbeEntry { at: number; identity: string | null; version: string | null; promise: Promise<CliVersionProbeOutcome> }
const versionProbeCache = new Map<string, VersionProbeEntry>();

/**
 * Which executable file a version answer was read from: the resolved real path with its size, times and inode. Null when
 * the file proves nothing about the version: it cannot be resolved, or it is a Windows command shim (.cmd/.bat/.ps1), which
 * stays the same file while the package behind it is updated. A hand-written wrapper script that starts another binary is
 * the one case this cannot see; the owner's full re-check (clearCliVersionProbeCache) and an app restart read it again.
 */
function cliFileIdentity(command: string): string | null {
  try {
    const resolved = path.isAbsolute(command) ? command : bareCliFileOnPath(command);
    if (!resolved) return null;
    const real = fs.realpathSync(resolved);
    if (process.platform === "win32" && /\.(cmd|bat|ps1)$/i.test(real)) return null;
    const stat = fs.statSync(real);
    if (!stat.isFile()) return null;
    return `${real}\0${stat.size}\0${stat.mtimeMs}\0${stat.ctimeMs}\0${stat.ino}`;
  } catch { return null; }
}

/** Whether a bare command name is an executable file on the PATH its CLI child receives (found without starting it). */
function bareCliOnPath(command: string): boolean {
  return bareCliFileOnPath(command) !== null;
}

/** The executable file a bare command name resolves to on the PATH its CLI child receives, or null. */
function bareCliFileOnPath(command: string): string | null {
  const dirs = cliPathValue(envForCli(command)).split(path.delimiter).filter(Boolean);
  const extensions = process.platform === "win32"
    ? ["", ...(process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean)]
    : [""];
  for (const dir of dirs) {
    for (const extension of extensions) {
      const file = path.join(dir, command + extension);
      try {
        fs.accessSync(file, process.platform === "win32" ? fs.constants.F_OK : fs.constants.X_OK);
        if (fs.statSync(file).isFile()) return file;
      } catch { /* not here */ }
    }
  }
  return null;
}

/** 사용자가 명시적으로 전체 재확인을 요청했을 때 CLI 버전 증거도 새로 읽는다. */
export function clearCliVersionProbeCache(): void {
  versionProbeCache.clear();
}

/**
 * CLI마다 `--version` 형식이 다르다. 예를 들어 Claude는
 * `2.1.30 (Claude Code)`를 출력하므로 마지막 공백 토큰을 버전으로 취급하면
 * 대시보드에 `vCode)`가 노출된다. 첫 SemVer 토큰만 정규화하고, 버전 없는
 * 성공 출력은 호출 가능성 보존을 위해 `unknown`으로 구분한다.
 */
export function parseCliVersionOutput(output: string): string | null {
  // Some CLIs colorize version output even when stdout is piped.
  const text = output.replace(/\u001B\[[0-?]*[ -/]*[@-~]/g, "").trim();
  if (!text) return null;
  const match = text.match(/(?:^|[^0-9A-Za-z])v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)(?=$|[^0-9A-Za-z])/);
  return match?.[1] ?? null;
}

function runProbeCliVersion(command: string, timeoutMs: number): Promise<CliVersionProbeOutcome> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    const finish = (v: string | null, timedOut = false) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve({ version: v, timedOut });
    };

    let child: ChildProcess;
    try {
      child = crossSpawn(command, ["--version"], {
        stdio: ["ignore", "pipe", "pipe"],
        env: envForCli(command),
        detached: process.platform !== "win32",
        windowsHide: true,
      });
    } catch {
      finish(null);
      return;
    }

    timer = setTimeout(() => {
      terminateProbeProcess(child);
      finish(null, true);
    }, timeoutMs);

    let out = "";
    let err = "";
    const appendBounded = (current: string, text: string): string => {
      if (current.length >= 16_384) return current;
      return (current + text).slice(0, 16_384);
    };
    const outDecoder = new StringDecoder("utf8");
    const errDecoder = new StringDecoder("utf8");
    child.stdout?.on("data", (chunk: Buffer) => {
      out = appendBounded(out, outDecoder.write(chunk));
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      err = appendBounded(err, errDecoder.write(chunk));
    });
    child.on("error", () => finish(null));
    child.on("close", (code) => {
      if (code === 0) {
        const combined = [out, err].filter((value) => value.trim()).join("\n");
        finish(parseCliVersionOutput(combined) ?? (combined.trim() ? "unknown" : null));
      } else {
        finish(null);
      }
    });
  });
}

/**
 * The shell that runs one command line written for a shell (a workspace preview, a daemon background task).
 * - Windows: cmd.exe /d /s /c with the command inside one outer quote pair, passed verbatim. /s strips that pair;
 *   Node's default quoting would escape inner quotes as \" , which cmd.exe does not read.
 * - macOS: zsh, then bash, then sh; Linux: $SHELL, then bash, then sh. Only an absolute, executable path is used,
 *   so a missing $SHELL (a service environment) or a missing /bin/zsh never fails every command. Login shell (-lc).
 * `preferred` (a caller's explicit shell) is tried first on macOS and Linux.
 * `cwd` (the folder the command will run in): cmd.exe cannot run in a UNC folder (`\\server\share`, `\\wsl$\…`); it
 * prints a warning and runs in C:\Windows instead, so a Windows UNC folder is refused with
 * `windows_unc_cwd_cmd_unsupported`. (`pushd` would map a drive letter that outlives a stopped or killed command.)
 */
export function commandLineShellSpawn(command: string, preferred?: string, cwd?: string): {
  file: string;
  args: string[];
  windowsVerbatimArguments: boolean;
} {
  if (process.platform === "win32") {
    if (cwd && isWindowsUncPath(cwd)) {
      throw windowsLaunchError(WINDOWS_UNC_CWD_CMD_UNSUPPORTED,
        "cmd.exe cannot use a network (UNC) folder as its working folder; open the project from a drive letter");
    }
    return { file: process.env.ComSpec?.trim() || "cmd.exe", args: ["/d", "/s", "/c", `"${command}"`], windowsVerbatimArguments: true };
  }
  const candidates = process.platform === "darwin"
    ? [preferred, "/bin/zsh", "/bin/bash", "/bin/sh"]
    : [preferred, process.env.SHELL, "/bin/bash", "/bin/sh"];
  const file = candidates.find((candidate) => {
    if (!candidate || !path.isAbsolute(candidate)) return false;
    try { fs.accessSync(candidate, fs.constants.X_OK); return true; } catch { return false; }
  }) ?? "/bin/sh";
  return { file, args: ["-lc", command], windowsVerbatimArguments: false };
}

/**
 * 런 자식 스폰 옵션. POSIX는 프로세스 그룹 킬이 가능하도록 detached. Windows는 detached 미지원이고,
 * 콘솔 프로그램(python·node·cmd 심)을 GUI 프로세스가 띄우면 빈 콘솔 창(Windows 11 은 Windows Terminal)이
 * 하나씩 뜬다(2026-10-24 첫 Windows 실측) — 런 자식은 모두 파이프로 말하므로 창을 숨긴다(windowsHide).
 */
export function detachedSpawnOpts(): { detached?: boolean; windowsHide?: boolean } {
  return process.platform !== "win32" ? { detached: true, windowsHide: true } : { windowsHide: true };
}

/**
 * LLM 실행 자식 트리 종료 — POSIX는 프로세스 그룹 SIGTERM → graceMs 후 SIGKILL 승격.
 * 단일 child.kill()은 CLI가 띄운 손자(MCP 서버·빌드 프로세스)를 고아로 남기던 문제를 막는다.
 * Windows는 리더가 살아 있는 동안 곧바로 taskkill /T /F 로 트리 전체를 끝낸다(창 없는 콘솔 트리는 /F 없이는
 * 끝나지 않는다 — forceKillWindowsTree 주석). 그룹킬/taskkill 실행 실패 시에만 단일 child.kill()로 폴백한다.
 * detachedSpawnOpts()와 짝으로 사용.
 */
// Keep shutdown aware of escalations scheduled before a leader's close event.
// A closed leader can still have an MCP grandchild in its owned process group.
const pendingCliTreeEscalations = new Set<symbol>();
const ownedCliProcessGroups = new WeakMap<ChildProcess, number>();
const cliTreeTerminationWaiters = new WeakMap<ChildProcess, Promise<void>>();

function rememberOwnedCliProcessGroup(child: ChildProcess): void {
  // Capture the group while the original ChildProcess still owns its leader.
  // Never discover a new group using a numeric PID after that leader exited.
  if (process.platform === "win32" || !child.pid || child.exitCode !== null || child.signalCode !== null) return;
  try { process.kill(-child.pid, 0); ownedCliProcessGroups.set(child, child.pid); }
  catch (error) {
    // ESRCH proves there is no group. A denied/unknown probe does not prove
    // that descendants are gone, so keep observing the original owned ID.
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") ownedCliProcessGroups.set(child, child.pid);
  }
}

/** Retirement revokes reuse immediately, but its hardware seat survives until
 * the owned process actually exits. POSIX descendants in the captured process
 * group also have to exit. Unknown/permission-denied probes never release it.
 * Windows observes the original ChildProcess handle; tree cleanup remains the
 * taskkill driver's responsibility rather than a probe of a recycled PID. */
export function waitForCliTreeTermination(child: ChildProcess): Promise<void> {
  const existing = cliTreeTerminationWaiters.get(child);
  if (existing) return existing;
  rememberOwnedCliProcessGroup(child);
  const groupId = ownedCliProcessGroups.get(child);
  const waiter = new Promise<void>((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let settled = false;
    let spawnFailed = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      child.removeListener("exit", inspect);
      child.removeListener("close", inspect);
      child.removeListener("error", failed);
      resolve();
    };
    const inspect = () => {
      if (settled) return;
      if (groupId !== undefined) {
        try { process.kill(-groupId, 0); }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ESRCH") { finish(); return; }
        }
      } else if (spawnFailed || child.exitCode !== null || child.signalCode !== null) {
        finish(); return;
      }
      if (timer) clearTimeout(timer);
      timer = setTimeout(inspect, 25);
      // A quarantined resource must not make host shutdown depend on a timer.
      // Live children and the host's explicit shutdown drain own that lifetime.
      timer.unref?.();
    };
    const failed = () => { if (!child.pid) spawnFailed = true; inspect(); };
    child.on("exit", inspect);
    child.on("close", inspect);
    child.on("error", failed);
    inspect();
  });
  cliTreeTerminationWaiters.set(child, waiter);
  return waiter;
}

function scheduleCliTreeEscalation(action: () => void, graceMs: number): () => void {
  const token = Symbol("cli-tree-escalation");
  pendingCliTreeEscalations.add(token);
  const timer = setTimeout(() => {
    try { action(); }
    finally { pendingCliTreeEscalations.delete(token); }
  }, Math.max(0, graceMs));
  timer.unref?.();
  return () => {
    clearTimeout(timer);
    pendingCliTreeEscalations.delete(token);
  };
}

/**
 * Windows tree kill: `taskkill /PID <pid> /T /F`, at once, while the leader handle still proves this PID is ours.
 *
 * Run children are window-less console processes (piped stdio + windowsHide = CREATE_NO_WINDOW), so a non-forced
 * taskkill has no window to send WM_CLOSE to and always answers "can only be terminated forcefully" (exit 1). The old
 * first pass did exactly that, its fallback `child.kill()` ended the leader only, and the leader's exit then cancelled
 * the /F pass: Stop left an npm-installed agent (node under cmd.exe) editing files and every shell/MCP grandchild
 * running (2026-10-24 Windows audit F2 / W-01). A graceful end on Windows goes through each runtime's own protocol
 * (Claude interrupt, ACP session/cancel, Codex turn/interrupt, stdin EOF) before this is called.
 * `child.kill()` remains only for a taskkill that cannot start, or one that fails while the leader is still alive.
 */
function forceKillWindowsTree(child: ChildProcess): void {
  const pid = child.pid;
  // Never target a numeric PID after Node has observed the owned leader exit: Windows can reuse it.
  if (!pid || child.exitCode !== null || child.signalCode !== null) return;
  const fallback = (): void => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    try { child.kill(); } catch { /* already exited */ }
  };
  let killer: ChildProcess;
  try {
    killer = crossSpawn("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  } catch {
    fallback();
    return;
  }
  killer.once("error", fallback);
  killer.once("close", (code) => { if (code !== 0) fallback(); });
  killer.unref?.();
}

/**
 * What an agent started under a CLI that the CLI's process group does not hold: a server started with `&` from the CLI's shell tool runs in the shell's own
 * group, and once that shell has exited it answers to PID 1, so nothing links it to the run any more (macOS `ps` shows no other process's environment).
 * The only link is the parent chain while it still exists. So while a CLI is working, the chain is read now and then (agentStartedLineage) and every
 * descendant seen is kept with its command line (the identity check for a late signal, never a recycled PID). Ending the CLI ends those too.
 * POSIX only: Windows `taskkill /T` walks the live parent chain itself.
 */
const AGENT_LINEAGE_POLL_MS = 1_500;
const agentStartedLineage = new WeakMap<ChildProcess, Map<number, string>>();

function startAgentLineage(child: ChildProcess): void {
  if (process.platform === "win32" || !child.pid) return;
  const seen = new Map<number, string>();
  agentStartedLineage.set(child, seen);
  let reading = false;
  // A resident CLI: when it was last seen waiting (a turn that starts is no older than the next read) and whether it has worked since.
  let lastIdleAt = Date.now();
  let workedSinceIdle = false;
  const timer = setInterval(() => {
    // A resident CLI that waits for its next turn starts nothing; one read per busy interval, never overlapping, and nothing when the CLI is gone.
    if (reading || child.exitCode !== null || child.signalCode !== null) return;
    if (idleResidentProbes.get(child)?.() === true) {
      // The turn ended: what its agent left running in the person's folder ends with it.
      if (workedSinceIdle) { workedSinceIdle = false; void sweepOrphansLeftByTurn(child, lastIdleAt); }
      lastIdleAt = Date.now();
      return;
    }
    if (idleResidentProbes.has(child)) workedSinceIdle = true;
    reading = true;
    void readProcessTable().then((table) => {
      if (!table || !child.pid) return;
      const live = new Map(table.map((row) => [row.pid, row.command]));
      for (const row of agentStartedDescendants(table, child.pid)) if (!seen.has(row.pid)) seen.set(row.pid, row.command);
      // What ended (or whose PID was reused by another program) is forgotten: the map holds only what this CLI's agent still has running.
      for (const [pid, command] of seen) if (live.get(pid) !== command) seen.delete(pid);
    }).catch(() => undefined).finally(() => { reading = false; });
  }, AGENT_LINEAGE_POLL_MS);
  timer.unref?.();
  child.once("close", () => {
    clearInterval(timer);
    // The CLI ended by itself: what its agent left running goes with it (the same end as Stop and app quit).
    endAgentStartedProcesses([...seen].map(([pid, command]) => ({ pid, command })), 1_000);
    agentStartedLineage.delete(child);
    // And what it started and no poll saw: for a one-shot CLI the turn is its whole life; a resident one ending mid-turn counts from its last idle moment.
    void sweepOrphansLeftByTurn(child, idleResidentProbes.has(child) ? lastIdleAt : spawnedIn.get(child)?.at ?? Date.now());
  });
  child.once("error", () => clearInterval(timer));
}

/** The processes to end with this CLI: those the lineage kept plus a fresh read while the leader is still alive. */
function snapshotAgentStartedProcesses(child: ChildProcess): Array<{ pid: number; command: string }> {
  if (process.platform === "win32" || !child.pid) return [];
  const merged = new Map<number, string>(agentStartedLineage.get(child) ?? []);
  if (child.exitCode === null && child.signalCode === null) {
    const table = readProcessTableSync();
    if (table) for (const row of agentStartedDescendants(table, child.pid)) merged.set(row.pid, row.command);
  }
  return [...merged].map(([pid, command]) => ({ pid, command }));
}

/** Ends what snapshotAgentStartedProcesses listed: TERM at once, KILL after the grace for any that still has the same command line. Never touches a recycled PID. */
function endAgentStartedProcesses(listed: ReadonlyArray<{ pid: number; command: string }>, graceMs: number): void {
  if (listed.length === 0) return;
  // Stop, a closing CLI and the turn-end sweep end what the agent left running, but not a server it is serving from (it listens on a port): that goes with the app.
  // A server still in the CLI's own process group goes with the group (killpg below); one started detached (`nohup`, `setsid`, `&` from a finished shell) stays.
  if (!hostQuitting) {
    const servers = listeningProcessesSync(listed.map((item) => item.pid));
    if (servers.size > 0) {
      for (const item of listed) if (servers.has(item.pid)) rememberKeptServer(item.pid, item.command);
      listed = listed.filter((item) => !servers.has(item.pid));
      if (listed.length === 0) return;
    }
  }
  for (const item of listed) {
    if (commandOfProcessSync(item.pid) !== item.command) continue;
    try { process.kill(item.pid, "SIGTERM"); } catch { /* already gone */ }
  }
  scheduleCliTreeEscalation(() => {
    for (const item of listed) {
      if (commandOfProcessSync(item.pid) !== item.command) continue;
      try { process.kill(item.pid, "SIGKILL"); } catch { /* already gone */ }
    }
  }, graceMs);
}

export function killCliTree(child: ChildProcess, graceMs = 4000): void {
  markChildHostKilled(child);   // this app ends it: the ending is never "the system killed it" (runtime/child-death.ts)
  if (process.platform === "win32" && child.pid) {
    forceKillWindowsTree(child);
    return;
  }
  const agentStarted = snapshotAgentStartedProcesses(child);
  if (process.platform !== "win32" && child.pid) {
    try {
      const processGroupId = child.pid;
      process.kill(-processGroupId, "SIGTERM");
      endAgentStartedProcesses(agentStarted, graceMs);
      const cancelEscalation = scheduleCliTreeEscalation(() => {
        try {
          process.kill(-processGroupId, "SIGKILL");
        } catch {
          // already exited
        }
      }, graceMs);
      // A CLI leader can exit on SIGTERM while a grandchild in the same group
      // ignores it. Only disarm the escalation when the *group* is gone; using
      // the leader's close event alone leaves that grandchild orphaned.
      const clearIfGroupGone = () => {
        try {
          process.kill(-processGroupId, 0);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ESRCH") cancelEscalation();
        }
      };
      child.once("close", clearIfGroupGone);
      child.once("error", clearIfGroupGone);
      return;
    } catch {
      // fall through to direct child kill
    }
  }
  endAgentStartedProcesses(agentStarted, graceMs);
  try {
    if (!child.kill()) return;
    scheduleCliTreeEscalation(() => {
      // Retain the original ChildProcess handle; never signal a reused bare PID.
      if (child.exitCode === null && child.signalCode === null) {
        try { child.kill("SIGKILL"); } catch { /* already exited */ }
      }
    }, graceMs);
  } catch {
    // already exited
  }
}

// 살아있는 LLM 실행 자식 추적 — 앱 종료 시 전부 트리킬해 고아 CLI/MCP 프로세스를 남기지 않는다.
const liveRunChildren = new Set<ChildProcess>();
let quitHookInstalled = false;

const idleResidentProbes = new WeakMap<ChildProcess, () => boolean>();
/**
 * A pooled resident (the Codex app-server kept between turns) that is waiting for its next turn is not work.
 * Counting it made the daemon report "run-children" forever, so an automatic update on quit was refused
 * (automatic_update_active_work) and the install button looked dead (production 1.2.95, 2026-10-11).
 * A resident mid-turn answers false and still counts.
 */
export function markRunChildResident(child: ChildProcess, isIdle: () => boolean): void {
  idleResidentProbes.set(child, isIdle);
}

/** Owned run children still alive in this host that are doing work. The daemon's idle exit and update gate read it. */
export function liveRunChildCount(): number {
  let count = 0;
  for (const child of liveRunChildren) {
    if (child.exitCode !== null || child.signalCode !== null) continue;
    if (idleResidentProbes.get(child)?.() === true) continue;
    count += 1;
  }
  return count;
}

/** Snapshot before shutdown hooks clear registrations, then drain only owned
 * children/groups. A referenced poll keeps TERM -> KILL timers alive, while the
 * deadline prevents an unresponsive child from permanently blocking shutdown. */
export async function drainRunChildrenForHostShutdown(
  additionalChildren: readonly ChildProcess[] = [],
  timeoutMs = 6_000,
): Promise<{ timedOut: boolean; remaining: number; pendingEscalations: number }> {
  endKeptServers();
  const children = [...new Set([...liveRunChildren, ...additionalChildren])].map((child) => {
    let groupId: number | null = null;
    if (process.platform !== "win32" && child.pid) {
      try { process.kill(-child.pid, 0); groupId = child.pid; } catch { /* no owned group */ }
    }
    return { child, groupId, settled: false };
  });
  for (const { child } of children) killCliTree(child, 500);
  const deadline = Date.now() + Math.max(1, timeoutMs);
  for (;;) {
    let remaining = 0;
    for (const target of children) {
      if (target.settled) continue;
      if (target.groupId !== null) {
        try { process.kill(-target.groupId, 0); }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ESRCH") target.settled = true;
        }
      } else {
        target.settled = target.child.exitCode !== null || target.child.signalCode !== null;
      }
      if (!target.settled) remaining += 1;
    }
    const pendingEscalations = pendingCliTreeEscalations.size;
    if (remaining === 0 && pendingEscalations === 0) return { timedOut: false, remaining, pendingEscalations };
    if (Date.now() >= deadline) return { timedOut: true, remaining, pendingEscalations };
    await new Promise<void>((resolve) => setTimeout(resolve, Math.min(25, Math.max(1, deadline - Date.now()))));
  }
}

/** Quiesce one invocation, never the host's global child set. Group liveness
 * matters: an exited CLI leader can leave a tool worker running. */
export async function drainAttemptChildren(scope: AttemptChildren, timeoutMs = 6_000): Promise<boolean> {
  scope.closing = true;
  const targets = new Map<ChildProcess, { groupId: number | null; settled: boolean }>();
  const deadline = Date.now() + Math.max(1, timeoutMs);
  for (;;) {
    for (const child of scope.children) {
      if (targets.has(child)) continue;
      let groupId: number | null = null;
      if (process.platform !== "win32" && child.pid) {
        try { process.kill(-child.pid, 0); groupId = child.pid; } catch { /* no live owned group */ }
      }
      targets.set(child, { groupId, settled: false });
      killCliTree(child, 500);
    }
    let remaining = 0;
    for (const [child, target] of targets) {
      if (target.settled) continue;
      if (target.groupId !== null) {
        try { process.kill(-target.groupId, 0); }
        catch (error) { if ((error as NodeJS.ErrnoException).code === "ESRCH") target.settled = true; }
      } else target.settled = child.exitCode !== null || child.signalCode !== null;
      if (!target.settled) remaining += 1;
    }
    // Windows taskkill's root exit is not a descendant-exit receipt. Keep the
    // wait actionable, but do not authorize automatic replay from that fact.
    if (!remaining) return !scope.unconfirmed && (process.platform !== "win32" || targets.size === 0);
    if (Date.now() >= deadline) return false;
    await new Promise<void>(resolve => setTimeout(resolve, 25));
  }
}

/**
 * LLM 실행 자식 등록: 종료 시 자동 해제 + 앱 will-quit 일괄 트리킬 + 차등 nice.
 * 우선순위는 손자(빌드/MCP)에도 상속돼 장시간 에이전트 작업 중에도 UI가 응답성을 유지한다.
 *
 * nice 차등(예전 일괄 5): interactive(사람이 기다리는 턴) 2, background(자동화·그래프·
 * 스웜) 10. 우선순위는 호출 문맥(run-priority.ts 의 withRunPriority)에서 읽는다 —
 * 자동화 스케줄러가 background 문맥을 깔면 그 안에서 스폰된 트리 전체가 물려받는다.
 *
 * 그리고 스폰 사실을 디스크 원장(spawn-registry)에 남긴다 — 호스트가 크래시로 죽으면
 * 이 함수의 close 훅도 host-lifecycle 도 못 돌므로, 데몬 스위퍼가 원장을 보고 고아를
 * 수거한다.
 */
export function trackRunChild(child: ChildProcess): void {
  rememberOwnedCliProcessGroup(child);
  claimAttemptChild(child);
  liveRunChildren.add(child);
  child.once("close", () => liveRunChildren.delete(child));
  child.once("error", () => liveRunChildren.delete(child));
  recordSpawnedRunChild(child);
  startAgentLineage(child);
  // Desktop R part 2: the child's ending (code, signal, whether this app sent it, the kernel's memory-kill count) is kept for the runner that reads it (runtime/child-death.ts).
  observeChildDeath(child);
  if (child.pid != null) {
    try {
      os.setPriority(child.pid, nicenessForPriority(currentRunPriority()));
    } catch {
      // 이미 종료됐거나 권한 문제 — 무시
    }
  }
  if (!quitHookInstalled) {
    quitHookInstalled = true;
    /*
     * ★"호스트가 곧 죽는다" 는 호스트가 알려 준다 — 여기서 Electron 을 부르지 않는다.
     *
     * 예전에는 `app.once("will-quit", …)` 였고, 그 한 줄이 이 러너를 Electron 전용으로
     * 만들었다. 데몬(agentlasd)에는 `app` 이 없으므로 그대로 두면 데몬이 죽어도 CLI
     * 자식들이 살아남아 사용자 머신에 좀비가 쌓인다. 이제 Electron 은 will-quit 에서,
     * 데몬은 SIGTERM/SIGINT 에서 같은 함수를 부른다(electron/host-lifecycle.ts).
     */
    onHostShutdown(() => {
      endKeptServers();
      for (const c of liveRunChildren) killCliTree(c, 500);
      liveRunChildren.clear();
    });
  }
}

function terminateProbeProcess(child: ChildProcess): void {
  // A `--version` probe through an npm .cmd is cmd.exe -> node: end the tree, not only cmd.exe.
  if (process.platform === "win32" && child.pid) {
    forceKillWindowsTree(child);
    return;
  }
  if (process.platform !== "win32" && child.pid) {
    try {
      process.kill(-child.pid, "SIGTERM");
      const sigkill = setTimeout(() => {
        try {
          process.kill(-child.pid!, "SIGKILL");
        } catch {
          // already exited
        }
      }, 750);
      sigkill.unref?.();
      return;
    } catch {
      // fall through to direct child kill
    }
  }
  try {
    child.kill();
  } catch {
    // already exited
  }
}
