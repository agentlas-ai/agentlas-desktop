// CLI 설치 + 웹 로그인 헬퍼 (요청 ⑤).
//
// CLI가 없는 사용자를 위해: 미리 저장된 고정 명령만 실행한다(사용자 입력 X → 인젝션 불가).
//   1) installCli(kind)   — `npm i -g <고정 패키지>` 실행 (헤드리스)
//   2) openCliLogin(kind) — 시스템 터미널을 열어 CLI 자체 로그인 실행 → 브라우저 OAuth
//      (사용자는 "웹 로그인"만 하면 됨)
//   3) 이후 detectRuntimes()가 자동 인식
import { isAbsolutePathEntry } from "./safe-executable";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import { spawnCli, killCliTree, cliPathValue, setCliPath, standardAntigravityBinDirs } from "./exec";
import { resolveManagedNodeRuntime, type ManagedNodeRuntime } from "./managed-node";
import { cliSelfUpdateEnv } from "./cli-update-prefix";
import { osLauncherEnv } from "../os-launch-env";
import { systemNetworkChildEnv, writeChildExtraCaBundle } from "../net/system-network-core";
import {
  npmTransportEnv,
  npmTransportFromEnv,
  npmTransportFromNpmrc,
  npmTransportNpmrcLines,
  npmTransportWithSystemProxy,
  type NpmTransportSettings,
} from "./npm-network-config";
import {
  installNativeCli,
  invalidateNativeCliExecutable,
  isNativeCliPath,
  nativeCliBinDirs,
  nativeCliExecutable,
  nativeCliSupported,
} from "./native-cli";

export type InstallableCli = "claude-code" | "codex" | "kimi" | "grok";
export type ManageableCli = InstallableCli | "antigravity";

/**
 * 고정 공급망 화이트리스트. Desktop 릴리스가 검증한 정확한 공식 패키지만 설치하고,
 * `@latest`나 Renderer 입력을 npm argv에 넣지 않는다.
 */
const CLI_PLAN: Record<InstallableCli, {
  pkg: string;
  version: string;
  loginArgs: string[];
  bin: string;
  /** 외부(사용자 소유) 설치본의 자체 업데이트 인자. 없으면 자체 업데이트 명령이 없는 CLI. */
  selfUpdateArgs?: string[];
}> = {
  "claude-code": { pkg: "@anthropic-ai/claude-code", version: "2.1.214", loginArgs: ["auth", "login"], bin: "claude", selfUpdateArgs: ["update"] },
  codex: { pkg: "@openai/codex", version: "0.144.6", loginArgs: ["login"], bin: "codex", selfUpdateArgs: ["update"] },
  // Official Moonshot Kimi Code CLI. `kimi login` opens the device-code OAuth
  // flow and does not require the user to create an API key. It has no stable
  // self-update command, so selfUpdateArgs stays absent.
  kimi: { pkg: "@moonshot-ai/kimi-code", version: "0.28.0", loginArgs: ["login"], bin: "kimi" },
  // Official xAI Grok Build CLI. Primary auth is browser OAuth; API key remains a headless fallback.
  grok: { pkg: "@xai-official/grok", version: "0.2.103", loginArgs: ["login"], bin: "grok", selfUpdateArgs: ["update"] },
};

const AGENTLAS_NPM_PREFIX = path.join(os.homedir(), ".agentlas", "npm");
const AGENTLAS_NPM_CACHE = path.join(os.homedir(), ".agentlas", "cache", "npm");
const AGENTLAS_NPM_CONFIG = path.join(os.homedir(), ".agentlas", "config", "managed-npmrc");
const AGENTLAS_NPM_GLOBAL_CONFIG = path.join(os.homedir(), ".agentlas", "config", "managed-global-npmrc");
const AGENTLAS_NPM_BOOTSTRAP_BIN = path.join(os.homedir(), ".agentlas", "runtime", "npm-bootstrap-bin");
const OFFICIAL_NPM_REGISTRY = "https://registry.npmjs.org/";

// GUI Electron은 Finder/dock에서 뜨면 로그인 셸 PATH(/opt/homebrew/bin 등)를 못 받는다 →
// bare `npm`/`claude` spawn이 ENOENT로 실패. CLI 탐지/설치 모두에서 PATH를 보강한다.
const EXTRA_BIN_DIRS = [
  // 기존 process.env.PATH는 searchDirs()/augmentedEnv()에서 항상 먼저 유지한다.
  // 그 PATH에 없는 보충 후보끼리는 최신 사용자 standalone/Agentlas 관리본을
  // 오래된 Homebrew/npm 전역 심보다 먼저 찾는다.
  path.join(os.homedir(), ".local", "bin"),
  path.join(AGENTLAS_NPM_PREFIX, "bin"),
  AGENTLAS_NPM_PREFIX, // Windows npm prefix는 bin 하위가 아니라 prefix 루트에 .cmd를 둔다.
  path.join(os.homedir(), ".npm-global", "bin"),
  path.join(os.homedir(), "node_modules", ".bin"),
  path.join(os.homedir(), ".claude", "local"),
  path.join(os.homedir(), ".codex", "bin"),
  path.join(os.homedir(), ".kimi-code", "bin"),
  path.join(os.homedir(), ".grok", "bin"),
  path.join(os.homedir(), ".bun", "bin"),
  // Cursor's official Windows installer (shared/runtime-manual-setup.ts) puts cursor-agent.cmd here.
  ...(process.platform === "win32" ? [path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "cursor-agent")] : []),
  "/opt/homebrew/bin",
  "/usr/local/bin",
  "/usr/bin",
  "/bin",
];

function searchDirs(): string[] {
  // Relative entries would make resolveBinary return a relative file that the child then finds in ITS working folder.
  const fromPath = cliPathValue(process.env).split(path.delimiter).filter((entry) => isAbsolutePathEntry(entry, process.platform));
  // Once Agentlas owns a verified install, always prefer it over stale user or
  // system shims. Otherwise installation can succeed and login immediately
  // reopen an older broken binary from PATH.
  // 네이티브 설치본이 맨 앞 — 같은 이름의 옛 npm 심이 남아 있어도 검증된 exe 를 먼저 쓴다.
  return Array.from(new Set([...nativeCliBinDirs(), managedBinDir(), ...fromPath, ...EXTRA_BIN_DIRS, ...standardAntigravityBinDirs()]));
}

/** 실행 가능한 바이너리의 절대경로를 보강된 PATH에서 찾는다(없으면 null). */
function resolveBinary(name: string): string | null {
  const exts = process.platform === "win32" ? [".cmd", ".exe", ""] : [""];
  for (const dir of searchDirs()) {
    for (const ext of exts) {
      const full = path.join(dir, name + ext);
      try {
        fs.accessSync(full, fs.constants.X_OK);
        return full;
      } catch {
        // next
      }
    }
  }
  return null;
}

/** 보강된 PATH를 가진 env (GUI spawn용). */
/**
 * 앱이 들고 다니는 Node 의 실행 디렉터리. 없으면 null.
 *
 * ★ 왜 PATH 에 넣어야 하나 (2026-08-24 실측):
 * 설치되는 CLI 중 codex·kimi·grok 은 `#!/usr/bin/env node` 로 시작하는 스크립트다. 즉
 * **실행 시점에 PATH 에서 node 를 찾는다.** 앱이 그것을 설치해 줘도 사용자 컴퓨터에 Node 가
 * 없으면 `env: node: No such file or directory` 로 죽는다(claude 만 자체 실행이라 살아난다).
 * 설치만 해 주고 실행이 안 되면 설치해 준 것이 아니다.
 */
function managedNodeBinDir(): string | null {
  const bundled = resolveManagedNodeRuntime();
  if (!bundled.ok) return null;
  return path.dirname(bundled.runtime.node);
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

/**
 * PowerShell 작은따옴표 문자열. PowerShell 은 ASCII `'` 뿐 아니라 스마트 따옴표
 * U+2018·U+2019·U+201A·U+201B 도 같은 따옴표로 읽는다 — `Mason’s` 같은 폴더·안내문이
 * 문자열을 일찍 닫고 뒤를 명령으로 해석했다. 넷 모두 두 배로 쓴다.
 */
export function powershellSingleQuote(value: string): string {
  return `'${value.replace(/['\u2018\u2019\u201A\u201B]/g, (quote) => quote + quote)}'`;
}

/**
 * Build the command entered into a POSIX terminal for provider authentication.
 *
 * A freshly installed Mac has no system Node. npm's provider launchers use
 * `#!/usr/bin/env node`, so opening the launcher by absolute path is not enough:
 * its shebang still searches the terminal's PATH. Keep the verified packaged
 * Node visible to that one login command, without modifying the user's shell
 * profile or installing anything system-wide.
 */
export function buildPosixCliLoginCommand(
  binary: string,
  args: readonly string[],
  pathDirs: readonly string[],
  guide: string,
): string {
  return `echo ${shellQuote(guide)}; ${buildPosixCliInvocation(binary, args, pathDirs)}`;
}

export function buildPosixCliInvocation(
  binary: string,
  args: readonly string[],
  pathDirs: readonly string[],
): string {
  const uniqueDirs = Array.from(new Set(pathDirs.filter(Boolean)));
  const pathPrefix = uniqueDirs.length > 0
    ? `export PATH=${uniqueDirs.map(shellQuote).join(":")}:$PATH; `
    : "";
  return `${pathPrefix}${[binary, ...args].map(shellQuote).join(" ")}`;
}

export function augmentedEnv(): NodeJS.ProcessEnv {
  // 번들 Node 는 기존 PATH **뒤**, 보충 경로 **앞** — 실행 경로(exec.ts withCliPath)와
  // 같은 순서다. 두 곳이 어긋나면 "검증은 통과했는데 실행은 죽는" 상태가 만들어진다.
  const bundledNode = managedNodeBinDir();
  const merged = Array.from(new Set([
    ...nativeCliBinDirs(),
    managedBinDir(),
    ...cliPathValue(process.env).split(path.delimiter),
    ...(bundledNode ? [bundledNode] : []),
    ...EXTRA_BIN_DIRS,
    ...standardAntigravityBinDirs(),
  ]))
    .filter(Boolean)
    .join(path.delimiter);
  return setCliPath(process.env, merged);
}

export interface CliActionResult {
  ok: boolean;
  message: string;
  /** 실패 시 사용자가 직접 칠 수 있는 명령 */
  command?: string;
  /** 기계가 읽는 실패 사유(연결 팝업이 문장을 파싱하지 않게). */
  reasonCode?: "install_network" | "install_failed" | "install_timeout" | "install_cancelled" | "install_verify_failed";
}

/**
 * 연결 팝업용 설치 옵션. onOutput 은 **가린** 줄만 받는다(홈 경로·URL 자격증명 제거) —
 * npm 원문에는 프록시 주소·로컬 경로가 섞일 수 있다. signal 이 끊기면 npm 자식을 죽인다.
 */
export interface InstallCliOptions {
  force?: boolean;
  onOutput?: (line: string) => void;
  signal?: AbortSignal;
}

const NETWORK_FAILURE = /\b(ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|ERR_SOCKET|network|proxy)\b/i;

export function redactInstallLine(line: string): string {
  const home = os.homedir();
  let out = line.replace(/\u001b\[[0-9;]*[A-Za-z]/g, "");
  out = out.replace(/(https?:\/\/)[^\s/@]+@/gi, "$1***@");
  out = out.replace(/(_authToken|token|password|auth)=\S+/gi, "$1=***");
  if (home && home.length > 1) out = out.split(home).join("~");
  return out.slice(0, 300);
}

interface NpmRunner {
  command: string;
  argvPrefix: string[];
  managedRuntime?: ManagedNodeRuntime;
}

/** 첫 설치를 한 번의 일시 장애로 잃지 않기 위한 상한 있는 재시도. */
const NPM_INSTALL_RETRIES = 2;
const NPM_INSTALL_RETRY_DELAY_MS = 1_500;

const installInFlight = new Map<string, Promise<CliActionResult>>();
let installTail: Promise<void> = Promise.resolve();

function packageSpec(kind: InstallableCli): string {
  const plan = CLI_PLAN[kind];
  return `${plan.pkg}@${plan.version}`;
}

export function manualInstallCommand(kind: InstallableCli): string | undefined {
  if (process.platform === "win32") return undefined;
  const spec = packageSpec(kind);
  ensureManagedNpmConfigFiles();
  const managed = resolveManagedNodeRuntime();
  if (managed.ok) {
    return buildPosixCliInvocation(managed.runtime.node, [
      managed.runtime.npmCli,
      "install",
      "--global",
      spec,
      "--prefix",
      AGENTLAS_NPM_PREFIX,
      "--registry",
      OFFICIAL_NPM_REGISTRY,
      "--userconfig",
      AGENTLAS_NPM_CONFIG,
      "--globalconfig",
      AGENTLAS_NPM_GLOBAL_CONFIG,
      "--no-audit",
      "--no-fund",
    ], [path.dirname(managed.runtime.node)]);
  }
  const npm = resolveBinary("npm");
  return npm
    ? buildPosixCliInvocation(npm, [
      "install",
      "--global",
      spec,
      "--prefix",
      AGENTLAS_NPM_PREFIX,
      "--registry",
      OFFICIAL_NPM_REGISTRY,
      "--userconfig",
      AGENTLAS_NPM_CONFIG,
      "--globalconfig",
      AGENTLAS_NPM_GLOBAL_CONFIG,
      "--no-audit",
      "--no-fund",
    ], [path.dirname(npm)])
    : undefined;
}

function safeManualInstallCommand(kind: InstallableCli): string | undefined {
  try {
    return manualInstallCommand(kind);
  } catch {
    return undefined;
  }
}

function managedBinDir(): string {
  return process.platform === "win32" ? AGENTLAS_NPM_PREFIX : path.join(AGENTLAS_NPM_PREFIX, "bin");
}

function prependPath(env: NodeJS.ProcessEnv, dir: string): NodeJS.ProcessEnv {
  const current = cliPathValue(env).split(path.delimiter).filter(Boolean);
  return setCliPath(env, [dir, ...current.filter((entry) => entry !== dir)].join(path.delimiter));
}

/**
 * .cmd 안에 쓸 경로 표기.
 *
 * ★ cmd.exe 는 배치 파일을 UTF-8 이 아니라 콘솔 OEM 코드페이지(한국어 윈도우 CP949)로 읽는다.
 *   절대경로를 UTF-8 로 그대로 쓰면 사용자 이름이 한글(C:\Users\홍길동)인 기계에서 경로가
 *   깨져 "지정된 경로를 찾을 수 없습니다"로 **매번** 죽는다 — npm postinstall 이 이 심을 거치므로
 *   설치 자체가 실패한다. 경로를 %USERPROFILE% 같은 환경변수 기준의 ASCII 로 쓰면 cmd 가
 *   실행 시점에 올바른 유니코드 경로로 펼친다. 그렇게 못 쓰는 경로만 UTF-8 코드페이지로 읽게 한다.
 */
export function windowsCmdPath(
  absolute: string,
  env: NodeJS.ProcessEnv = process.env,
): { literal: string; needsUtf8: boolean } {
  const escape = (value: string) => value.replace(/%/g, "%%");
  const ascii = (value: string) => /^[\x20-\x7e]*$/.test(value);
  if (ascii(absolute)) return { literal: `"${escape(absolute)}"`, needsUtf8: false };
  const bases: Array<[string, string | undefined]> = [
    ["USERPROFILE", env.USERPROFILE || os.homedir()],
    ["LOCALAPPDATA", env.LOCALAPPDATA],
    ["APPDATA", env.APPDATA],
  ];
  for (const [name, base] of bases) {
    if (!base) continue;
    const relative = path.win32.relative(base, absolute);
    if (relative && !relative.startsWith("..") && !path.win32.isAbsolute(relative) && ascii(relative)) {
      return { literal: `"%${name}%\\${escape(relative)}"`, needsUtf8: false };
    }
  }
  return { literal: `"${escape(absolute)}"`, needsUtf8: true };
}

/** NODE_OPTIONS 를 비우고 명령 한 줄을 실행하는 .cmd 본문. 비ASCII 경로가 남으면 UTF-8 로 읽게 한다. */
export function windowsCmdScript(invocation: string, needsUtf8: boolean): string {
  return `@echo off\r\n${needsUtf8 ? "chcp 65001 >nul\r\n" : ""}setlocal\r\nset "NODE_OPTIONS="\r\n${invocation}\r\n`;
}

/** A visible cmd fallback with cmd.exe's explicit /s outer-quote contract. */
export function buildWindowsCmdCliLogin(
  binary: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
): { args: string[]; env: NodeJS.ProcessEnv; windowsVerbatimArguments: true } {
  // Login arguments are release-owned words, never renderer or account input.
  if (args.some((arg) => !/^[A-Za-z0-9_-]+$/.test(arg))) {
    throw new Error("Unsupported Windows CLI login argument");
  }
  // Expand the path from an environment variable exactly once. Embedding an
  // absolute path in the cmd string would expand %NAME% in a user's directory.
  // Quotes contain spaces/&/parentheses; /v:off keeps ! in paths literal.
  const invocation = ['"%AGENTLAS_CLI_LOGIN_EXECUTABLE%"', ...args.map((arg) => `"${arg}"`)].join(" ");
  return {
    args: ["/d", "/s", "/v:off", "/k", `"${invocation}"`],
    env: { ...env, AGENTLAS_CLI_LOGIN_EXECUTABLE: binary },
    windowsVerbatimArguments: true,
  };
}

function writeNpmBootstrapNodeShim(runtime: ManagedNodeRuntime): void {
  const binDir = AGENTLAS_NPM_BOOTSTRAP_BIN;
  fs.mkdirSync(binDir, { recursive: true, mode: 0o700 });
  const shim = process.platform === "win32"
    ? path.join(binDir, "node.cmd")
    : path.join(binDir, "node");
  const nodePath = process.platform === "win32" ? windowsCmdPath(runtime.node) : null;
  const content = nodePath
    ? windowsCmdScript(`${nodePath.literal} %*`, nodePath.needsUtf8)
    : `#!/bin/sh\nunset NODE_OPTIONS\nexec '${runtime.node.replace(/'/g, "'\\''")}' "$@"\n`;
  let current = "";
  try {
    current = fs.readFileSync(shim, "utf8");
  } catch {
    // create below
  }
  if (current !== content) fs.writeFileSync(shim, content, { encoding: "utf8", mode: 0o700 });
  if (process.platform !== "win32") fs.chmodSync(shim, 0o700);
  // Remove the short-lived implementation used by older previews. Leaving a
  // `node.cmd` in the provider CLI prefix would override a project's own Node
  // whenever Agentlas launches an agent process.
  if (process.platform === "win32") {
    fs.rmSync(path.join(AGENTLAS_NPM_PREFIX, "node.cmd"), { force: true });
  }
}

/**
 * Proxy/CA keys from the user's own .npmrc (npm-network-config.ts). Only these
 * transport keys are read; tokens and the registry never leave that file.
 */
function userNpmrcTransport(env: NodeJS.ProcessEnv = process.env): NpmTransportSettings {
  const configured = Object.entries(env).find(([name]) => name.toLowerCase() === "npm_config_userconfig")?.[1]?.trim();
  const file = configured && path.resolve(configured) !== path.resolve(AGENTLAS_NPM_CONFIG)
    ? configured
    : path.join(os.homedir(), ".npmrc");
  try {
    return withExistingCafile(npmTransportFromNpmrc(fs.readFileSync(file, "utf8")));
  } catch {
    return {};
  }
}

/** A cafile that is not on disk would make every managed install fail; drop it instead. */
function withExistingCafile(settings: NpmTransportSettings): NpmTransportSettings {
  if (!settings.cafile) return settings;
  try {
    if (fs.statSync(settings.cafile).isFile()) return settings;
  } catch {
    // fall through
  }
  const { cafile: _missing, ...rest } = settings;
  return rest;
}

function ensureManagedNpmConfigFiles(): void {
  fs.mkdirSync(path.dirname(AGENTLAS_NPM_CONFIG), { recursive: true, mode: 0o700 });
  fs.mkdirSync(AGENTLAS_NPM_CACHE, { recursive: true, mode: 0o700 });
  // The user's npm proxy/CA keys ride along (a company network needs them);
  // registry, cache and prefix stay pinned.
  const npmrc = `registry=${OFFICIAL_NPM_REGISTRY}\naudit=false\nfund=false\nupdate-notifier=false\n${npmTransportNpmrcLines(userNpmrcTransport())}`;
  if (!fs.existsSync(AGENTLAS_NPM_CONFIG) || fs.readFileSync(AGENTLAS_NPM_CONFIG, "utf8") !== npmrc) {
    fs.writeFileSync(AGENTLAS_NPM_CONFIG, npmrc, { encoding: "utf8", mode: 0o600 });
  }
  if (!fs.existsSync(AGENTLAS_NPM_GLOBAL_CONFIG) || fs.readFileSync(AGENTLAS_NPM_GLOBAL_CONFIG, "utf8") !== npmrc) {
    fs.writeFileSync(AGENTLAS_NPM_GLOBAL_CONFIG, npmrc, { encoding: "utf8", mode: 0o600 });
  }
}

function managedNpmEnv(runtime?: ManagedNodeRuntime): NodeJS.ProcessEnv {
  let env = augmentedEnv();
  // Precedence for how npm reaches the network: npm_config_* env > the user's
  // .npmrc > the system proxy Desktop resolved. Everything else npm_config_*
  // is still dropped below.
  const transport = npmTransportWithSystemProxy(
    { ...userNpmrcTransport(env), ...withExistingCafile(npmTransportFromEnv(env)) },
    systemNetworkChildEnv(env),
  );
  let extraCa: string | null = null;
  try {
    extraCa = writeChildExtraCaBundle(path.join(path.dirname(AGENTLAS_NPM_CONFIG), "system-ca.pem"), env);
  } catch {
    extraCa = null;
  }
  for (const key of Object.keys(env)) {
    const lower = key.toLowerCase();
    if (lower === "node_options" || lower.startsWith("npm_config_")) delete env[key];
  }
  ensureManagedNpmConfigFiles();
  env = prependPath(env, managedBinDir());
  if (runtime) {
    writeNpmBootstrapNodeShim(runtime);
    // Only npm and its lifecycle children see the private Node shim. Normal
    // agent/tool processes never receive this bootstrap directory.
    env = prependPath(env, AGENTLAS_NPM_BOOTSTRAP_BIN);
  }
  return {
    ...env,
    NODE_OPTIONS: "",
    NPM_CONFIG_USERCONFIG: AGENTLAS_NPM_CONFIG,
    NPM_CONFIG_GLOBALCONFIG: AGENTLAS_NPM_GLOBAL_CONFIG,
    NPM_CONFIG_CACHE: AGENTLAS_NPM_CACHE,
    NPM_CONFIG_PREFIX: AGENTLAS_NPM_PREFIX,
    NPM_CONFIG_REGISTRY: OFFICIAL_NPM_REGISTRY,
    NPM_CONFIG_AUDIT: "false",
    NPM_CONFIG_FUND: "false",
    NPM_CONFIG_UPDATE_NOTIFIER: "false",
    ...npmTransportEnv(transport),
    // OS-store roots (a company TLS-inspection root) for npm's own Node.
    ...(extraCa ? { NODE_EXTRA_CA_CERTS: extraCa } : {}),
  };
}

function managedPackageRoot(plan: (typeof CLI_PLAN)[InstallableCli]): string {
  return path.join(AGENTLAS_NPM_PREFIX, "node_modules", ...plan.pkg.split("/"));
}

/**
 * Replace npm's PATH-dependent Windows shim with a launcher that calls either
 * the verified native binary or the persistent private Node by absolute path.
 * This keeps provider CLI selection deterministic without changing the Node
 * seen by projects, MCP servers, or tools spawned by that CLI.
 */
function writeManagedWindowsCliLauncher(
  kind: InstallableCli,
  runtime: ManagedNodeRuntime,
): { ok: true; launcher: string } | { ok: false; reason: string } {
  if (process.platform !== "win32") {
    const launcher = managedBinary(CLI_PLAN[kind].bin);
    return launcher ? { ok: true, launcher } : { ok: false, reason: "managed CLI launcher is missing" };
  }
  const plan = CLI_PLAN[kind];
  const packageRoot = managedPackageRoot(plan);
  const packageJsonPath = path.join(packageRoot, "package.json");
  try {
    const prefixReal = fs.realpathSync(AGENTLAS_NPM_PREFIX);
    const packageRootReal = fs.realpathSync(packageRoot);
    const packageStat = fs.lstatSync(packageRoot);
    const packageJsonStat = fs.lstatSync(packageJsonPath);
    if (
      !packageStat.isDirectory() || packageStat.isSymbolicLink() ||
      !packageJsonStat.isFile() || packageJsonStat.isSymbolicLink() ||
      !isPathWithin(packageRootReal, prefixReal)
    ) {
      return { ok: false, reason: "managed CLI package escapes its private prefix" };
    }
    const pkg = JSON.parse(fs.readFileSync(packageJsonPath, "utf8")) as {
      name?: unknown;
      version?: unknown;
      bin?: unknown;
    };
    if (pkg.name !== plan.pkg || pkg.version !== plan.version) {
      return { ok: false, reason: "managed CLI package identity does not match the release pin" };
    }
    const binRelative = typeof pkg.bin === "string"
      ? pkg.bin
      : pkg.bin && typeof pkg.bin === "object" && !Array.isArray(pkg.bin)
        ? (pkg.bin as Record<string, unknown>)[plan.bin]
        : null;
    if (typeof binRelative !== "string" || !binRelative || path.isAbsolute(binRelative)) {
      return { ok: false, reason: "managed CLI package has no valid launcher entry" };
    }
    const target = path.resolve(packageRoot, ...binRelative.replace(/\\/g, "/").split("/"));
    const targetStat = fs.lstatSync(target);
    const targetReal = fs.realpathSync(target);
    if (!targetStat.isFile() || targetStat.isSymbolicLink() || !isPathWithin(targetReal, packageRootReal)) {
      return { ok: false, reason: "managed CLI launcher entry escapes its package" };
    }
    const head = Buffer.alloc(256);
    const handle = fs.openSync(target, "r");
    let headLength = 0;
    try {
      headLength = fs.readSync(handle, head, 0, head.length, 0);
    } finally {
      fs.closeSync(handle);
    }
    const launcherHead = head.subarray(0, headLength);
    const nativeWindowsBinary = launcherHead.length >= 2 && launcherHead[0] === 0x4d && launcherHead[1] === 0x5a;
    if (!nativeWindowsBinary && !launcherHead.toString("utf8").startsWith("#!/usr/bin/env node")) {
      return { ok: false, reason: "managed CLI launcher is neither a Windows binary nor a Node entrypoint" };
    }
    const targetPath = windowsCmdPath(targetReal);
    const nodePath = windowsCmdPath(runtime.node);
    const invocation = nativeWindowsBinary
      ? `${targetPath.literal} %*`
      : `${nodePath.literal} ${targetPath.literal} %*`;
    const launcher = path.join(AGENTLAS_NPM_PREFIX, `${plan.bin}.cmd`);
    fs.writeFileSync(
      launcher,
      windowsCmdScript(invocation, targetPath.needsUtf8 || (!nativeWindowsBinary && nodePath.needsUtf8)),
      { encoding: "utf8", mode: 0o700 },
    );
    return { ok: true, launcher };
  } catch {
    return { ok: false, reason: "managed CLI launcher could not be verified and stabilized" };
  }
}

function resolveNpmRunner(): { ok: true; runner: NpmRunner } | { ok: false; reason: string } {
  /*
   * 앱이 들고 다니는 검증된 Node 를 먼저 쓴다 — 사용자 컴퓨터에 Node 가 있든 없든.
   *
   * ★ 2026-08-24 이전에는 이 우선순위가 **윈도우에만** 있었다. 그래서 Node 가 없는 맥에서는
   *   설치 버튼이 "npm 을 찾을 수 없습니다"로 끝났다 — 사용자가 할 수 있는 일이 없는
   *   막다른 길이었다(개발용 맥에는 Node 가 있어 보이지 않던 구멍이다).
   *   "설치 버튼을 누르면 알아서 받아야 한다"가 제품 요구다.
   *
   * 시스템 npm 폴백은 남긴다 — 어떤 이유로 번들이 빠진 빌드에서도 Node 가 있는 사람은
   * 계속 쓸 수 있어야 한다.
   */
  const bundled = resolveManagedNodeRuntime();
  if (bundled.ok) {
    return {
      ok: true,
      runner: {
        command: bundled.runtime.node,
        argvPrefix: [bundled.runtime.npmCli],
        managedRuntime: bundled.runtime,
      },
    };
  }
  const external = resolveBinary("npm");
  if (external) return { ok: true, runner: { command: external, argvPrefix: [] } };
  // ★ Do not tell the user to reinstall. The bundled runtime failing to verify
  //   is not fixed by reinstalling the app, and sending a beginner down that
  //   path is how a first-run install becomes an uninstall (2026-09-23 report:
  //   "연결을 눌러도 설치가 안 되고 다시 연결 버튼 화면으로 돌아온다").
  //   State what happened and that retrying is the next step; the caller shows
  //   a single retry affordance.
  return {
    ok: false,
    reason: `Agentlas could not start its bundled Node runtime (${bundled.reason}).`,
  };
}

function managedBinary(name: string): string | null {
  const candidates = process.platform === "win32"
    ? [path.join(AGENTLAS_NPM_PREFIX, `${name}.cmd`), path.join(AGENTLAS_NPM_PREFIX, `${name}.exe`)]
    : [path.join(AGENTLAS_NPM_PREFIX, "bin", name)];
  for (const candidate of candidates) {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // next
    }
  }
  return null;
}

function appendTail(current: string, text: string, limit = 65_536): string {
  const next = current + text;
  return next.length <= limit ? next : next.slice(-limit);
}

async function installCliUnlocked(
  kind: InstallableCli,
  opts?: InstallCliOptions,
): Promise<CliActionResult> {
  const emit = (text: string) => {
    if (!opts?.onOutput) return;
    for (const line of text.split(/\r?\n/)) {
      const clean = redactInstallLine(line).trim();
      if (clean) {
        try { opts.onOutput(clean); } catch { /* 표시 실패가 설치를 막지 않는다 */ }
      }
    }
  };
  if (opts?.signal?.aborted) return { ok: false, message: "cancelled", reasonCode: "install_cancelled" };
  const plan = CLI_PLAN[kind];
  const spec = packageSpec(kind);
  const existing = resolveBinary(plan.bin);
  if (existing && !opts?.force) {
    const verified = await runBinary(existing, ["--version"], 20_000, augmentedEnv(), opts?.signal);
    if (verified.ok) return { ok: true, message: `already installed: ${existing}` };
  }

  // ① 공식 네이티브 실행파일(macOS·윈도우) — npm·Node·.cmd·postinstall 이 전혀 끼지 않는 길.
  //    실패해도 끝이 아니다. 사유만 남기고 ② npm 경로로 넘어간다.
  const trail: string[] = [];
  if (nativeCliSupported(kind)) {
    emit(`official native package ${plan.version}`);
    const native = await installNativeCli(kind, plan.version, { ...opts, onOutput: emit });
    if (opts?.signal?.aborted || (!native.ok && native.reason === "install-cancelled")) {
      return { ok: false, message: "cancelled", reasonCode: "install_cancelled" };
    }
    trail.push(native.ok ? "native:installed" : `native:${native.reason}`, ...native.notes);
    emit(native.ok ? "native: downloaded and pinned integrity verified" : `native: ${native.reason}`);
    if (native.ok) {
      if (await verifyInstalledBinary(native.executable, opts?.signal, emit)) {
        retireManagedNpmShims(plan.bin);
        recordInstallTrail(kind, [...trail, "native:verified"]);
        return { ok: true, message: `installed and verified: ${native.executable}` };
      }
      if (opts?.signal?.aborted) return { ok: false, message: "cancelled", reasonCode: "install_cancelled" };
      trail.push("native:verify-failed");
      const retired = invalidateNativeCliExecutable(kind, native.executable);
      trail.push(retired ? "native:retired" : "native:marker-retirement-failed");
    } else {
      // A forced download can fail while a previous owned native installation
      // remains. Reuse it only if it still launches; otherwise it would shadow
      // the freshly installed npm fallback on the next detection pass.
      const retained = nativeCliExecutable(kind);
      if (retained) {
        if (await verifyInstalledBinary(retained, opts?.signal, emit)) {
          recordInstallTrail(kind, [...trail, "native:retained-verified"]);
          return { ok: true, message: `installed and verified: ${retained}` };
        }
        if (opts?.signal?.aborted) return { ok: false, message: "cancelled", reasonCode: "install_cancelled" };
        const retired = invalidateNativeCliExecutable(kind, retained);
        trail.push(retired ? "native:retired" : "native:marker-retirement-failed");
      }
    }
  }

  if (opts?.signal?.aborted) return { ok: false, message: "cancelled", reasonCode: "install_cancelled" };
  if (kind === "kimi" && !nativeCliSupported(kind)) {
    trail.push("native:platform-not-pinned");
    emit("no verified native artifact for this platform in this Desktop release; using the official managed npm package");
  }
  const fallbackCommand = safeManualInstallCommand(kind);
  const npm = resolveNpmRunner();
  if (!npm.ok) {
    recordInstallTrail(kind, [...trail, "npm:runner-unavailable"]);
    return { ok: false, message: npm.reason, command: fallbackCommand };
  }
  const env = managedNpmEnv(npm.runner.managedRuntime);
  fs.mkdirSync(AGENTLAS_NPM_PREFIX, { recursive: true, mode: 0o700 });
  const args = [
    ...npm.runner.argvPrefix,
    "install",
    "--global",
    spec,
    "--prefix",
    AGENTLAS_NPM_PREFIX,
    "--registry",
    OFFICIAL_NPM_REGISTRY,
    "--userconfig",
    AGENTLAS_NPM_CONFIG,
    "--globalconfig",
    AGENTLAS_NPM_GLOBAL_CONFIG,
    "--no-audit",
    "--no-fund",
  ];

  emit(`npm install ${spec} (official registry)`);
  const runNpmInstall = () => new Promise<CliActionResult>((resolve) => {
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    let outputTail = "";
    let onAbort: (() => void) | undefined;
    const done = (result: CliActionResult) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (onAbort) opts?.signal?.removeEventListener("abort", onAbort);
      resolve(result);
    };
    let child: ReturnType<typeof spawnCli>;
    try {
      child = spawnCli(npm.runner.command, args, {
        stdio: ["ignore", "pipe", "pipe"],
        env,
        windowsHide: true,
      });
    } catch (error) {
      done({ ok: false, message: error instanceof Error ? error.message : String(error), command: fallbackCommand });
      return;
    }
    timer = setTimeout(() => {
      try {
        if (process.platform === "win32" && child.pid) {
          spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore", windowsHide: true });
        } else {
          child.kill();
        }
      } catch {
        // Process already exited.
      }
      done({ ok: false, message: "CLI installation timed out after 5 minutes", command: fallbackCommand, reasonCode: "install_timeout" });
    }, 5 * 60 * 1_000);
    onAbort = () => {
      try {
        if (process.platform === "win32" && child.pid) {
          spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore", windowsHide: true });
        } else {
          child.kill();
        }
      } catch {
        // Process already exited.
      }
      done({ ok: false, message: "cancelled", command: fallbackCommand, reasonCode: "install_cancelled" });
    };
    opts?.signal?.addEventListener("abort", onAbort, { once: true });
    // One decoder per stream: a character split between two chunks must not become U+FFFD in the install log.
    const stdoutDecoder = new StringDecoder("utf8");
    const stderrDecoder = new StringDecoder("utf8");
    child.stdout?.on("data", (chunk: Buffer) => { const text = stdoutDecoder.write(chunk); outputTail = appendTail(outputTail, text); emit(text); });
    child.stderr?.on("data", (chunk: Buffer) => { const text = stderrDecoder.write(chunk); outputTail = appendTail(outputTail, text); emit(text); });
    child.on("error", (error) => done({ ok: false, message: `CLI installer failed to start: ${error.message}`, command: fallbackCommand }));
    child.on("close", (code) => {
      // Do not expose raw npm output: proxy URLs and local paths can contain secrets.
      done(code === 0
        ? { ok: true, message: "CLI package installed" }
        : {
          ok: false,
          message: `CLI package installation failed (exit ${code ?? "unknown"})`,
          command: fallbackCommand,
          reasonCode: NETWORK_FAILURE.test(outputTail) ? "install_network" : "install_failed",
        });
    });
  });

  // ★ 첫 설치는 한 번 막히면 사용자가 떠난다. npm 단계의 흔한 실패(레지스트리 순간 장애,
  //   DNS 흔들림, 백신이 방금 쓴 파일을 잠깐 잡는 것)는 대부분 다시 하면 된다 — 그런데
  //   지금까지는 단 한 번 시도하고 끝냈다. 사용자에게 "다시 눌러 보세요"를 시키는 대신
  //   앱이 스스로 두 번 더 해 본다. 상한이 있어 매달리지 않는다.
  let installed = await runNpmInstall();
  for (let attempt = 1; !installed.ok && installed.reasonCode !== "install_cancelled" && attempt <= NPM_INSTALL_RETRIES; attempt += 1) {
    emit(`retry ${attempt}/${NPM_INSTALL_RETRIES}: ${installed.message}`);
    await new Promise((resolve) => setTimeout(resolve, NPM_INSTALL_RETRY_DELAY_MS * attempt));
    if (opts?.signal?.aborted) return { ok: false, message: "cancelled", reasonCode: "install_cancelled" };
    installed = await runNpmInstall();
  }
  if (!installed.ok) {
    recordInstallTrail(kind, [...trail, `npm:${installed.message}`]);
    return installed;
  }

  let binary = managedBinary(plan.bin);
  if (process.platform === "win32" && npm.runner.managedRuntime) {
    const stabilized = writeManagedWindowsCliLauncher(kind, npm.runner.managedRuntime);
    if (!stabilized.ok) {
      recordInstallTrail(kind, [...trail, `npm:${stabilized.reason}`]);
      return { ok: false, message: stabilized.reason, command: fallbackCommand };
    }
    binary = stabilized.launcher;
  }
  if (!binary) {
    recordInstallTrail(kind, [...trail, "npm:launcher-missing"]);
    return { ok: false, message: "CLI installation finished but its launcher is missing", command: fallbackCommand };
  }
  const verified = await runBinary(binary, ["--version"], 20_000, env, opts?.signal);
  if (opts?.signal?.aborted) return { ok: false, message: "cancelled", reasonCode: "install_cancelled" };
  if (!verified.ok) {
    recordInstallTrail(kind, [...trail, "npm:verify-failed"]);
    return { ok: false, message: "CLI launcher failed post-install verification", command: fallbackCommand, reasonCode: "install_verify_failed" };
  }
  recordInstallTrail(kind, [...trail, "npm:verified"]);
  return { ok: true, message: `installed and verified: ${binary}` };
}

/**
 * 갓 받은 exe 의 첫 실행은 백신 검사로 수십 초 걸리기도 한다. 짧은 타임아웃으로 멀쩡한 설치를
 * 실패로 판정하지 않도록 넉넉히 기다리고, 한 번 더 해 본다.
 */
async function verifyInstalledBinary(binary: string, signal?: AbortSignal, emit?: (line: string) => void): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (signal?.aborted) return false;
    emit?.("native verify: running --version");
    const verified = await runBinary(binary, ["--version"], 90_000, augmentedEnv(), signal);
    if (verified.ok) return true;
    if (signal?.aborted) return false;
    if (attempt === 0) await new Promise<void>((resolve) => {
      const finish = () => { clearTimeout(timer); signal?.removeEventListener("abort", finish); resolve(); };
      const timer = setTimeout(finish, 3_000);
      signal?.addEventListener("abort", finish, { once: true });
    });
  }
  return false;
}

/**
 * 네이티브 설치가 검증되면, 우리 prefix 에 남은 같은 이름의 npm 심을 치운다.
 * 감지 후보는 `.cmd` 를 `.exe` 보다 먼저 보므로, 옛 심이 남아 있으면 검증된 exe 대신
 * 그 심(한글 경로에서 깨지던 바로 그것)이 다시 선택된다. 우리 prefix 안의 것만 지운다.
 */
function retireManagedNpmShims(bin: string): void {
  if (process.platform !== "win32") return;
  for (const name of [`${bin}.cmd`, `${bin}.ps1`, bin]) {
    try { fs.rmSync(path.join(AGENTLAS_NPM_PREFIX, name), { force: true }); } catch { /* 다음 설치 때 */ }
  }
}

/**
 * 설치가 어느 칸에서 무엇 때문에 넘어갔는지를 로컬에 남긴다(오류 코드·단계 이름만, 경로·출력 없음).
 * 사용자에게 에러 문구를 읽어 달라고 하지 않기 위해서다.
 */
function recordInstallTrail(kind: InstallableCli, trail: string[]): void {
  try {
    const file = path.join(os.homedir(), ".agentlas", "runtime", "cli-install-trail.json");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    let previous: Record<string, unknown> = {};
    try { previous = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>; } catch { /* 처음 */ }
    previous[kind] = {
      at: new Date().toISOString(),
      platform: `${process.platform}-${process.arch}`,
      trail: trail.slice(0, 64).map((step) => step.slice(0, 160)),
    };
    fs.writeFileSync(file, JSON.stringify(previous, null, 2));
  } catch {
    // 기록 실패가 설치를 막으면 안 된다.
  }
}

/** Single-flight, no-admin install into Agentlas's private user prefix. */
export function installCli(
  kind: InstallableCli,
  opts?: InstallCliOptions,
): Promise<CliActionResult> {
  const plan = CLI_PLAN[kind];
  if (!plan) return Promise.resolve({ ok: false, message: `Unknown CLI: ${kind}` });
  const key = `${kind}:${opts?.force ? "force" : "normal"}`;
  const running = installInFlight.get(key);
  if (running) return running;
  const task = installTail
    .then(() => installCliUnlocked(kind, opts))
    .catch((): CliActionResult => ({
      ok: false,
      message: "CLI installation failed before verification",
      command: safeManualInstallCommand(kind),
    }));
  installTail = task.then(() => undefined, () => undefined);
  installInFlight.set(key, task);
  void task.then(
    () => { if (installInFlight.get(key) === task) installInFlight.delete(key); },
    () => { if (installInFlight.get(key) === task) installInFlight.delete(key); },
  );
  return task;
}

/** 바이너리를 헤드리스로 실행하고 결과를 모은다 (self-updater 실행용). */
function runBinary(
  bin: string,
  args: string[],
  timeoutMs: number,
  env: NodeJS.ProcessEnv = augmentedEnv(),
  signal?: AbortSignal,
): Promise<CliActionResult> {
  if (signal?.aborted) return Promise.resolve({ ok: false, message: "cancelled", reasonCode: "install_cancelled" });
  const command = `${path.basename(bin)} ${args.join(" ")}`;
  return new Promise<CliActionResult>((resolve) => {
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    let onAbort: (() => void) | undefined;
    const done = (r: CliActionResult) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (onAbort) signal?.removeEventListener("abort", onAbort);
      resolve(r);
    };
    let out = "";
    let err = "";
    let child: ReturnType<typeof spawnCli>;
    try {
      child = spawnCli(bin, args, { stdio: ["ignore", "pipe", "pipe"], env });
    } catch (e) {
      done({ ok: false, message: e instanceof Error ? e.message : String(e), command });
      return;
    }
    onAbort = () => {
      try { killCliTree(child); } catch { /* already exited */ }
      done({ ok: false, message: "cancelled", reasonCode: "install_cancelled" });
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) { onAbort(); return; }
    timer = setTimeout(() => {
      try {
        killCliTree(child);
      } catch {
        // ignore
      }
      done({ ok: false, message: `timed out after ${Math.round(timeoutMs / 60000)} min`, command });
    }, timeoutMs);
    const outDecoder = new StringDecoder("utf8");
    const errDecoder = new StringDecoder("utf8");
    child.stdout?.on("data", (c: Buffer) => { out = appendTail(out, outDecoder.write(c)); });
    child.stderr?.on("data", (c: Buffer) => { err = appendTail(err, errDecoder.write(c)); });
    child.on("error", (e) => done({ ok: false, message: e.message, command }));
    child.on("close", (code) => {
      if (code === 0) done({ ok: true, message: out.slice(-400).trim() || "updated" });
      else done({ ok: false, message: (err || out).slice(-800).trim(), command });
    });
  });
}

function isPathWithin(candidate: string, root: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return (
    relative === "" ||
    (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative))
  );
}

/** 심의 위치와 실제 대상을 함께 확인해 Agentlas가 소유한 npm 설치만 자동 변경한다. */
function isAgentlasManagedNpmBinary(binary: string): boolean {
  if (isNativeCliPath(binary)) return true;
  if (isPathWithin(binary, AGENTLAS_NPM_PREFIX)) return true;
  try {
    return isPathWithin(fs.realpathSync(binary), AGENTLAS_NPM_PREFIX);
  } catch {
    return false;
  }
}

/**
 * CLI를 최신으로 — 재로그인/연결 시 버전 불일치를 자동 해소한다.
 *   · 미설치 → installCli(설치가 곧 최신)
 *   · 우리 npm prefix(~/.agentlas/npm) 관리본 → npm 재설치(force)
 *   · claude-code 네이티브 설치본 → 공식 self-updater `claude update`
 *   · Codex standalone/네이티브 설치본 → 공식 self-updater `codex update`
 *   · Antigravity(agy) → 자체 updater `agy update`
 *   · grok → 공식 self-updater `grok update`
 *   · 그 외(사용자 자체 관리본) → 건드리지 않는다
 */
export function resolveCliActionSource(
  kind: ManageableCli,
  requestedSource?: string | null,
  lookup: (name: string) => string | null = resolveBinary,
): string | null {
  const expectedBin = kind === "antigravity" ? "agy" : CLI_PLAN[kind]?.bin;
  if (!expectedBin) return null;
  if (!requestedSource) {
    return lookup(expectedBin);
  }
  const base = path.basename(requestedSource).replace(/\.(?:cmd|exe)$/i, "").toLowerCase();
  if (base !== expectedBin.toLowerCase()) return null;
  if (!path.isAbsolute(requestedSource)) return lookup(base);
  try {
    fs.accessSync(requestedSource, fs.constants.X_OK);
    return requestedSource;
  } catch {
    return null;
  }
}

export function updateCli(kind: ManageableCli, requestedSource?: string | null): Promise<CliActionResult> {
  if (kind === "antigravity") {
    const selected = resolveCliActionSource(kind, requestedSource);
    if (!selected) {
      return Promise.resolve({ ok: false, message: "Selected Antigravity CLI source is unavailable" });
    }
    // `agy update` is source-owned and intentionally keeps the CLI's own
    // updater semantics. It is safe to run headlessly: the current Antigravity
    // CLI reports the check/result over stdout and exits without a login shell.
    // Keep this separate from npm-managed CLIs so a retired Gemini package can
    // never be selected as the update target again.
    return runBinary(selected, ["update"], 5 * 60 * 1000);
  }
  const plan = CLI_PLAN[kind];
  if (!plan) return Promise.resolve({ ok: false, message: `Unknown CLI: ${kind}` });

  const selected = resolveCliActionSource(kind, requestedSource);
  if (requestedSource && !selected) {
    return Promise.resolve({ ok: false, message: `Selected CLI source is unavailable: ${requestedSource}` });
  }

  const existing = selected;
  if (!existing) return installCli(kind);
  if (isAgentlasManagedNpmBinary(existing)) {
    return installCli(kind, { force: true });
  }
  if (plan.selfUpdateArgs) {
    try {
      return runBinary(existing, plan.selfUpdateArgs, 2 * 60 * 1000, cliSelfUpdateEnv(existing, plan.pkg, augmentedEnv()));
    } catch (error) {
      return Promise.resolve({ ok: false, message: error instanceof Error ? error.message : "CLI update location could not be verified" });
    }
  }
  // No self-update command (kimi). Agentlas-owned installs were handled above;
  // external installs remain user-owned.
  return Promise.resolve({ ok: true, message: `self-managed install: ${existing} — update skipped` });
}

/**
 * 시스템 터미널에서 CLI 로그인 명령을 연다 — 사용자는 거기서 브라우저 로그인만 하면 된다.
 * loginArgs는 고정값이라 Renderer 입력이 셸로 들어가지 않는다.
 *
 * 함정 2개를 여기서 막는다:
 *  · CLI가 정말 없으면(설치 실패) 터미널을 열지 않는다 — "command not found" 경험 금지.
 *  · 앱이 설치한 CLI(~/.agentlas/npm/bin 등)는 사용자 셸 PATH에 없을 수 있다 →
 *    bare 이름 대신 절대경로로 실행한다.
 */
/**
 * 터미널을 실제로 띄웠는지 확인하고 나서 성공을 말한다.
 *
 * ── 왜 필요한가 (2026-08-24 오너 신고: "재로그인 아무리 눌러도 무반응") ──
 * 예전에는 `spawn` 을 부르고 곧바로 `ok: true` 를 돌려줬다. spawn 은 비동기라 **프로세스가
 * 실제로 떴는지와 무관하게 즉시 반환**하고, 실패는 나중에 `error` 이벤트로 온다. 그런데 그
 * 이벤트를 빈 함수로 삼키고 있었다.
 *
 * 그래서 창이 안 떠도 앱은 "열었다"고 답했다. 화면은 성공으로 알고 아무 안내도 띄우지 않고
 * 로그인 완료만 기다린다 — 사용자 눈에는 **버튼이 죽은 것**이다. 윈도우에서 특히 잦다
 * (PowerShell 정책·경로·관리형 런처 등 실패 요인이 더 많다).
 *
 * 짧게 기다리는 이유: 실행 실패(ENOENT·EACCES)는 즉시 온다. 그 뒤에도 죽을 수는 있지만
 * 그건 터미널이 뜬 뒤의 일이라 사용자가 화면에서 본다.
 */
export async function spawnTerminalVerified(
  command: string,
  args: string[],
  options: Parameters<typeof spawn>[2],
  verification?: { requireExit?: boolean; timeoutMs?: number },
): Promise<{ ok: true } | { ok: false; reason: string }> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    const done = (result: { ok: true } | { ok: false; reason: string }) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(result);
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command, args, options);
    } catch (error) {
      done({ ok: false, reason: error instanceof Error ? error.message : String(error) });
      return;
    }
    child.once("error", (error) => {
      done({ ok: false, reason: error instanceof Error ? error.message : String(error) });
    });
    child.once("exit", (code, signal) => {
      if (code === 0) {
        done({ ok: true });
        return;
      }
      done({
        ok: false,
        reason: `${path.basename(command)} exited before opening the login window (${code === null ? signal ?? "unknown" : `exit ${code}`})`,
      });
    });
    // 실행 자체가 안 된 경우 pid 가 없다.
    if (!child.pid) {
      done({ ok: false, reason: `${path.basename(command)} did not start` });
      return;
    }
    const requireExit = verification?.requireExit === true;
    const timeoutMs = verification?.timeoutMs ?? (requireExit ? 60_000 : 700);
    timer = setTimeout(() => {
      if (requireExit) {
        try {
          child.kill();
        } catch {
          // Process may have exited at the timeout boundary.
        }
        done({
          ok: false,
          reason: `${path.basename(command)} did not finish opening the login window within ${Math.round(timeoutMs / 1000)} seconds`,
        });
        return;
      }
      child.unref();
      done({ ok: true });
    }, timeoutMs);
    timer.unref?.();
  });
}

export async function openCliLogin(kind: ManageableCli, requestedSource?: string | null): Promise<CliActionResult> {
  const plan = kind === "antigravity"
    ? { loginArgs: [] as string[], bin: "agy" }
    : CLI_PLAN[kind];
  if (!plan) return { ok: false, message: `Unknown CLI: ${kind}` };
  const loginArgs = plan.loginArgs;
  let abs = resolveCliActionSource(kind, requestedSource);
  if (!abs) {
    // 설치가 안 된 상태로 터미널부터 여는 건 금지 — 렌더러가 이 메시지로 실패를 표면화한다.
    return {
      ok: false,
      message: `${plan.bin} is not installed`,
      command: kind === "antigravity" || process.platform === "win32"
        ? undefined
        : safeManualInstallCommand(kind),
    };
  }
  const selectedBase = path.basename(abs).replace(/\.(?:cmd|exe)$/i, "").toLowerCase();
  if (
    process.platform === "win32" &&
    kind !== "antigravity" &&
    !isNativeCliPath(abs) &&
    isAgentlasManagedNpmBinary(abs) &&
    selectedBase === plan.bin.toLowerCase()
  ) {
    const managedNode = resolveManagedNodeRuntime();
    if (!managedNode.ok) {
      return { ok: false, message: managedNode.reason };
    }
    const stabilized = writeManagedWindowsCliLauncher(kind, managedNode.runtime);
    if (!stabilized.ok) return { ok: false, message: stabilized.reason };
    abs = stabilized.launcher;
  }
  // 절대경로 실행 — 셸 PATH 무관. 경로 공백/특수문자는 플랫폼별로 인용.
  // 터미널만 덜렁 뜨면 사용자가 뭘 해야 하는지 모른다 — 안내 한 줄을 먼저 찍는다.
  const guide =
    "== Agentlas: complete the login below (a browser window may open). When it says you are logged in, close this window. / 아래에서 로그인을 완료하세요(브라우저 창이 뜰 수 있습니다). 완료되면 이 창을 닫으면 됩니다. ==";
  const packagedNodeDir = managedNodeBinDir();
  const loginPathDirs = [
    ...(isAgentlasManagedNpmBinary(abs) ? [managedBinDir()] : []),
    ...(packagedNodeDir ? [packagedNodeDir] : []),
  ];
  const posixCmd = buildPosixCliLoginCommand(abs, loginArgs, loginPathDirs, guide);
  const posixFallback = buildPosixCliInvocation(abs, loginArgs, loginPathDirs);
  try {
    if (process.platform === "darwin") {
      // Terminal.app에서 실행 + 활성화. 경로는 위에서 단일인용으로 고정.
      const started = await spawnTerminalVerified("osascript", [
        "-e",
        `tell application "Terminal" to do script "${posixCmd.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`,
        "-e",
        `tell application "Terminal" to activate`,
      ], { detached: true, stdio: "ignore", env: osLauncherEnv("darwin") }, { requireExit: true, timeoutMs: 60_000 });
      if (!started.ok) {
        return { ok: false, message: started.reason, command: posixFallback };
      }
    } else if (process.platform === "win32") {
      // PowerShell is built into supported Windows versions. Spawn it directly
      // (no shell:true/cmd string composition), keep the terminal visible, and
      // prepend only Agentlas's private launcher directory to this child PATH.
      const systemPowerShell = path.join(
        process.env.SystemRoot || "C:\\Windows",
        "System32",
        "WindowsPowerShell",
        "v1.0",
        "powershell.exe",
      );
      const powershell = resolveBinary("pwsh") ?? resolveBinary("powershell")
        ?? (fs.existsSync(systemPowerShell) ? systemPowerShell : null);
      const loginEnv = prependPath(augmentedEnv(), managedBinDir());
      const psQuote = powershellSingleQuote;
      const psCommand = [
        `Write-Host ${psQuote(guide)}`,
        `& ${psQuote(abs)} ${loginArgs.map(psQuote).join(" ")}`.trim(),
      ].join("; ");
      let started: Awaited<ReturnType<typeof spawnTerminalVerified>> = { ok: false, reason: "Windows PowerShell was not found" };
      if (powershell) {
        started = await spawnTerminalVerified(powershell, ["-NoLogo", "-NoProfile", "-NoExit", "-Command", psCommand], {
          detached: true,
          env: loginEnv,
          stdio: "ignore",
          windowsHide: false,
        });
      }
      if (!started.ok) {
        // PowerShell 이 없거나 회사 정책으로 막힌 기계. 막다른 길로 끝내지 않는다 — 콘솔 프로그램을
        // detached 로 띄우면 윈도우가 그 프로그램에 **자기 콘솔 창**을 붙여 준다. 네이티브 exe 는
        // 그대로, .cmd 는 cmd.exe 가 읽게 한다(인자 배열로 넘겨 셸 문자열을 조합하지 않는다).
        const direct: { command: string; args: string[]; env: NodeJS.ProcessEnv; windowsVerbatimArguments?: boolean } = /\.exe$/i.test(abs)
          ? { command: abs, args: [...loginArgs], env: loginEnv }
          : {
            command: path.join(process.env.SystemRoot || "C:\\Windows", "System32", "cmd.exe"),
            ...buildWindowsCmdCliLogin(abs, loginArgs, loginEnv),
          };
        started = await spawnTerminalVerified(direct.command, direct.args, {
          detached: true,
          env: direct.env,
          windowsVerbatimArguments: direct.windowsVerbatimArguments,
          stdio: "ignore",
          windowsHide: false,
        });
      }
      if (!started.ok) {
        return { ok: false, message: started.reason, command: `${plan.bin} ${loginArgs.join(" ")}`.trim() };
      }
    } else {
      // Never report success for a terminal that is not present. Pass the
      // already-resolved CLI as argv so spaces cannot turn into a shell parse.
      const terminal = [
        { path: resolveBinary("x-terminal-emulator"), args: ["-e", abs, ...loginArgs] },
        { path: resolveBinary("gnome-terminal"), args: ["--", abs, ...loginArgs] },
        { path: resolveBinary("konsole"), args: ["-e", abs, ...loginArgs] },
      ].find((candidate) => candidate.path);
      if (!terminal?.path) {
        return {
          ok: false,
          message: "No supported Linux terminal emulator was found",
          command: posixFallback,
        };
      }
      const started = await spawnTerminalVerified(terminal.path, terminal.args, {
        detached: true,
        env: augmentedEnv(),
        stdio: "ignore",
      });
      if (!started.ok) {
        return { ok: false, message: started.reason, command: posixFallback };
      }
    }
    return { ok: true, message: [abs, ...loginArgs].join(" ") };
  } catch (e) {
    return {
      ok: false,
      message: e instanceof Error ? e.message : String(e),
      command: process.platform === "win32"
        ? `${plan.bin} ${loginArgs.join(" ")}`.trim()
        : posixFallback,
    };
  }
}

/** 연결 팝업·인증 확인용 — install-cli 와 같은 보강 PATH 로 바이너리를 찾는다. */
export function resolveCliBinary(name: string): string | null {
  return resolveBinary(name);
}
