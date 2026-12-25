// Agentlas Browser (CDP) 플러그인 런처 소스.
//
// 범용 브라우저 MCP 플러그인 — 특정 사이트/계정과 무관하다. 사용자가 직접 로그인한 Agentlas
// 전용 Chrome 프로필을 원격 디버깅 포트로 띄우고, @playwright/mcp 를 그 인스턴스에 CDP 로 붙여
// 표준 브라우저 도구(navigate/click/type/snapshot/evaluate…)를 제공한다.
//
// 왜: Playwright 기본(신선/빈 프로필)은 많은 사이트의 봇/네트워크 보안에 하드 차단된다.
// 전용 프로필의 실제 Chrome 로그인 세션을 CDP로 재사용하면 신선한 임시 프로필보다 안정적이다.
//
// 개인정보는 플러그인 패키지에 절대 들어가지 않는다. 평소 쓰는 Chrome 프로필을 복사하지 않으며,
// 사용자가 전용 창에서 직접 로그인한 세션만 ~/.agentlas/chrome-cdp-profile 안에 남는다.
//
// 이 파일은 문자열 소스를 기본 ~/.agentlas/agentlas-browser-cdp.mjs 로 물질화(materialize)한다.
// 격리된 개발 실행은 AGENTLAS_CDP_LAUNCHER로 별도 절대 경로를 지정할 수 있다.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { createOwnedChildDrain, OWNED_CHILD_DRAIN_SOURCE } from "../runtime/owned-child-drain";
import { COMPUTER_USE_REQUEST_BUDGET_SOURCE } from "../computer-use/request-lifetime";
import { BROWSER_SITE_LEARNING_CORE_SOURCE, BROWSER_SITE_LEARNING_GLUE_SOURCE } from "./site-learning-core";
import { BROWSER_APPROVAL_FILE_ENV } from "../browser/approval-channel";
import { AUTOMATION_PROFILE_CACHE_BYTES, AUTOMATION_PROFILE_DISPOSABLE, AUTOMATION_PROFILE_FLAGS } from "../browser/automation-profile-flags";
import { assertDedicatedBrowserProfilePath } from "../browser/profile-path-boundary";
import { assertInstallBrowserPath, assertInstallBrowserTarget, installBrowserBoundary } from "../browser/install-browser-boundary";
import { userDataPath } from "../runtime-paths";
import {
  legacySystemBrowserExecutableCandidates,
  resolveAgentlasBrowserRuntime,
  resolveAgentlasBrowserRuntimeExecutable,
} from "../browser/runtime";
import type {
  BrowserCdpHostFailureCode,
  BrowserCdpHostFailureDiagnostic,
  BrowserCdpHostFailureStage,
} from "../../shared/types";

export const BROWSER_CDP_LAUNCHER_BASENAME = "agentlas-browser-cdp.mjs";
export const BROWSER_CDP_LAUNCHER_PATH_ENV = "AGENTLAS_CDP_LAUNCHER";
const BROWSER_CDP_SCOPED_LAUNCHER_DIRNAME = "browser-launchers";

/** Exact bundled Playwright MCP entrypoint; never resolve or download at run time. */
export function playwrightMcpCliPath(): string {
  return path.join(path.dirname(require.resolve("@playwright/mcp")), "cli.js");
}

/** 기본 런처 또는 명시한 격리 개발 런처의 절대 경로. */
export function browserCdpLauncherPath(): string {
  const isolated = installBrowserBoundary();
  if (isolated) return isolated.launcher;
  const configured = process.env[BROWSER_CDP_LAUNCHER_PATH_ENV]?.trim();
  if (configured) {
    if (!path.isAbsolute(configured)) throw new Error("Agentlas browser launcher override must be absolute.");
    return path.resolve(configured);
  }
  return path.join(os.homedir(), ".agentlas", BROWSER_CDP_LAUNCHER_BASENAME);
}

/**
 * Resolve a run-owned launcher without consulting the mutable shared launcher.
 * The digest keeps config keys (which may contain punctuation) out of the
 * pathname and prevents distinct run scopes from normalizing to one file.
 */
export function browserCdpLauncherPathForScope(scope: string): string {
  const normalized = scope.trim();
  if (!normalized) throw new Error("Agentlas browser launcher scope must not be empty.");
  const digest = createHash("sha256").update(normalized, "utf8").digest("hex").slice(0, 32);
  const target = userDataPath(
    "mcp",
    BROWSER_CDP_SCOPED_LAUNCHER_DIRNAME,
    `agentlas-browser-cdp-${digest}.mjs`,
  );
  assertInstallBrowserTarget(target);
  return target;
}

/** 전용 CDP 크롬 프로필 경로(MCP 런처와 로그인 창이 공유). */
export function browserCdpProfilePath(): string {
  const profile = installBrowserBoundary()?.profile || process.env.AGENTLAS_CDP_PROFILE || path.join(os.homedir(), ".agentlas", "chrome-cdp-profile");
  assertDedicatedBrowserProfilePath(profile, { platform: process.platform, home: os.homedir(), env: process.env, fs, path });
  return profile;
}

/** Recheck an exact state destination immediately before touching it. */
export function assertBrowserCdpProfileTarget(target: string, profile = browserCdpProfilePath()): void {
  assertInstallBrowserTarget(profile);
  assertInstallBrowserTarget(target);
  assertDedicatedBrowserProfilePath(profile, { platform: process.platform, home: os.homedir(), env: process.env, fs, path }, [target]);
}

/** Agentlas 전용 CDP Chrome 소유 표식. 임의의 기존 9222 프로세스에 붙지 않기 위한 로컬 증거. */
export function browserCdpOwnerPath(): string {
  return path.join(browserCdpProfilePath(), ".agentlas-cdp-owner.json");
}

export const BROWSER_CDP_LEASE_DIRNAME = ".agentlas-cdp-leases";
export const BROWSER_CDP_SHUTDOWN_LOCK_BASENAME = ".agentlas-cdp-shutdown-lock";
export const BROWSER_CDP_LAUNCH_LOCK_BASENAME = ".agentlas-cdp-launch-lock";
export const BROWSER_CDP_BACKOFF_BASENAME = ".agentlas-cdp-backoff.json";
/**
 * Linux only: the flags for a computer whose /dev/shm is small (a container or a cloud computer: 64 MB is common). The browser keeps
 * shared memory there and exits with a fatal "No space left on device" when it fills, taking every tab with it. Measured in the managed
 * image: chatgpt.com's human-check page ended the whole browser 2 s after it loaded; with --disable-dev-shm-usage (shared
 * memory in the temp folder instead) it was still running after 60 s. A desktop Linux has half its memory there and gets no flag.
 * Self-contained (no outer names): the materialized launcher embeds this function's source.
 */
export function browserCdpSmallShmFlags(platform: string, shmBytes: () => number): string[] {
  if (platform !== "linux") return [];
  let bytes: number;
  try { bytes = shmBytes(); } catch { return []; }
  return Number.isFinite(bytes) && bytes >= 0 && bytes < 1024 * 1024 * 1024 ? ["--disable-dev-shm-usage"] : [];
}

export const BROWSER_CDP_RESOURCE_LIMITS = Object.freeze({
  activeTasks: 8,
  pages: 24,
  renderers: 32,
  rssBytes: 4 * 1024 * 1024 * 1024,
  backoffMs: 30_000,
});

export interface BrowserCdpLease {
  file: string;
  kind: string;
  pid: number;
}

/** Cross-process leases keep a shared browser alive only while a real consumer needs it. */
export function browserCdpLeaseDirectory(): string {
  return path.join(browserCdpProfilePath(), BROWSER_CDP_LEASE_DIRNAME);
}

export function browserCdpShutdownLockPath(): string {
  return path.join(browserCdpProfilePath(), BROWSER_CDP_SHUTDOWN_LOCK_BASENAME);
}

export function browserCdpBackoffPath(): string {
  return path.join(browserCdpProfilePath(), BROWSER_CDP_BACKOFF_BASENAME);
}

export function ensureBrowserCdpProfilePrivate(): string {
  const profile = browserCdpProfilePath();
  fs.mkdirSync(profile, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(profile, 0o700); } catch { /* best-effort on non-POSIX filesystems */ }
  return profile;
}

export interface BrowserCdpOwnerRecord {
  pid: number;
  port: number;
  profile: string;
}

export interface BrowserCdpProcessSnapshot {
  pid: number;
  executable: string;
  commandLine: string;
  loopbackOnly: boolean;
}

export type BrowserCdpOwnershipState = "absent" | "owned" | "adoptable" | "foreign" | "unverifiable";

export interface BrowserCdpOwnership {
  state: BrowserCdpOwnershipState;
  pid: number | null;
  reason: string;
  adopted?: boolean;
}

export interface BrowserCdpOwnershipRetryOptions {
  attempts?: number;
  delayMs?: number;
  reconcile?: () => Promise<BrowserCdpOwnership>;
  sleep?: (delayMs: number) => Promise<void>;
}

function canonicalProfilePath(value: string, platform = process.platform): string {
  if (platform === "win32") {
    return path.win32.resolve(value).replace(/[\\/]+$/, "").toLowerCase();
  }
  return path.resolve(value).replace(/\/+$/, "");
}

/** Extract an equals-form browser switch without splitting profile paths that contain spaces. */
export function browserCdpCommandFlag(commandLine: string, flag: string): string | null {
  const marker = `--${flag}=`;
  const escapedFlag = flag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const switchMatches = [...commandLine.matchAll(new RegExp(`(?:^|\\s)--${escapedFlag}=`, "g"))];
  if (switchMatches.length !== 1) return null;
  const switchMatch = switchMatches[0];
  const markerOffset = switchMatch[0].lastIndexOf(marker);
  const valueStart = switchMatch.index + markerOffset + marker.length;
  const rest = commandLine.slice(valueStart);
  if (rest.startsWith('"')) {
    const end = rest.indexOf('"', 1);
    return end >= 0 ? rest.slice(1, end) : null;
  }
  if (rest.startsWith("'")) {
    const end = rest.indexOf("'", 1);
    return end >= 0 ? rest.slice(1, end) : null;
  }
  const nextSwitch = rest.search(/\s+--[a-z0-9][a-z0-9-]*(?:=|\s|$)/i);
  const value = (nextSwitch >= 0 ? rest.slice(0, nextSwitch) : rest.split(/\s+/u, 1)[0]).trim();
  return value || null;
}

/**
 * The shared launcher can intentionally remain bound to a healthy packaged
 * Desktop while a development Desktop is running. In that case the browser
 * process has the packaged launcher's executable path, while this process's
 * runtime resolver points at build-resources. Accept that exact binding only
 * from the installed Agentlas launcher itself; arbitrary launcher paths must
 * never widen ownership.
 */
function installedBrowserCdpRuntimeExecutable(): string | null {
  try {
    const source = fs.readFileSync(browserCdpLauncherPath(), "utf8");
    if (readLauncherWriter(source) !== "agentlas-desktop") return null;
    const contract = readLauncherContractVersion(source);
    if (contract === null || contract > BROWSER_CDP_LAUNCHER_CONTRACT) return null;
    const binding = readLauncherRuntimeBindings(source)?.browserRuntimeExe;
    return binding
      && path.isAbsolute(binding)
      && fs.statSync(binding, { throwIfNoEntry: false })?.isFile()
      ? binding
      : null;
  } catch {
    return null;
  }
}

function legacyBrowserCdpExecutableCandidates(
  platform = process.platform,
  home = os.homedir(),
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  return [
    ...legacySystemBrowserExecutableCandidates(platform, home, env),
    // Linux /usr/bin launchers may exec a different binary, so /proc/<pid>/exe
    // is not necessarily the launch path (nor its realpath). Identification
    // must include these exact legacy binaries without allowing arbitrary paths.
    ...(platform === "linux" ? [
      "/usr/lib/chromium/chromium",
      "/usr/lib/chromium-browser/chromium-browser",
      "/opt/microsoft/msedge/msedge",
      "/usr/lib/microsoft-edge/msedge",
    ] : []),
  ];
}

export function browserCdpExecutableCandidates(
  platform = process.platform,
  home = os.homedir(),
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const dedicated = platform === process.platform ? resolveAgentlasBrowserRuntimeExecutable() : null;
  const installed = platform === process.platform ? installedBrowserCdpRuntimeExecutable() : null;
  return [
    ...(dedicated ? [dedicated] : []),
    ...(installed && installed !== dedicated ? [installed] : []),
    // Legacy paths are identification-only so an old Agentlas process can be
    // migrated safely. resolveChromeExe() never chooses one for a new launch.
    ...legacyBrowserCdpExecutableCandidates(platform, home, env),
  ];
}

export function browserCdpExecutableAllowed(
  executable: string,
  platform = process.platform,
  home = os.homedir(),
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const actual = canonicalProfilePath(executable, platform);
  const allowed = new Set<string>();
  for (const candidate of browserCdpExecutableCandidates(platform, home, env)) {
    allowed.add(canonicalProfilePath(candidate, platform));
    try { allowed.add(canonicalProfilePath(fs.realpathSync(candidate), platform)); } catch { /* not installed here */ }
  }
  if (allowed.has(actual)) return true;
  return platform === "linux" && /^\/snap\/chromium\/(?:current|\d+)\/usr\/lib\/chromium(?:-browser)?\/(?:chrome|chromium)$/u.test(actual);
}

export function browserCdpProcessMatches(
  snapshot: BrowserCdpProcessSnapshot,
  profile = browserCdpProfilePath(),
  port = browserCdpPort(),
  platform = process.platform,
): boolean {
  if (!Number.isInteger(snapshot.pid) || snapshot.pid <= 0) return false;
  if (snapshot.loopbackOnly !== true) return false;
  if (!browserCdpExecutableAllowed(snapshot.executable, platform)) return false;
  const commandProfile = browserCdpCommandFlag(snapshot.commandLine, "user-data-dir");
  const commandPort = browserCdpCommandFlag(snapshot.commandLine, "remote-debugging-port");
  if (!commandProfile || !commandPort || !/^\d+$/u.test(commandPort)) return false;
  return (
    canonicalProfilePath(commandProfile, platform) === canonicalProfilePath(profile, platform) &&
    Number(commandPort) === port
  );
}

export function classifyBrowserCdpOwnership(input: {
  processes: BrowserCdpProcessSnapshot[];
  marker: BrowserCdpOwnerRecord | null;
  profile: string;
  port: number;
  platform?: NodeJS.Platform;
}): BrowserCdpOwnership {
  if (input.processes.length === 0) {
    return { state: "absent", pid: null, reason: "no-listener" };
  }
  if (input.processes.length !== 1) {
    return { state: "foreign", pid: null, reason: "ambiguous-listeners" };
  }
  const listener = input.processes[0];
  if (!browserCdpProcessMatches(listener, input.profile, input.port, input.platform ?? process.platform)) {
    return { state: "foreign", pid: listener.pid, reason: "listener-command-mismatch" };
  }
  const marker = input.marker;
  const markerMatches = Boolean(
    marker &&
      marker.pid === listener.pid &&
      marker.port === input.port &&
      canonicalProfilePath(marker.profile, input.platform ?? process.platform) ===
        canonicalProfilePath(input.profile, input.platform ?? process.platform),
  );
  return markerMatches
    ? { state: "owned", pid: listener.pid, reason: "listener-and-marker-match" }
    : { state: "adoptable", pid: listener.pid, reason: "verified-dedicated-listener" };
}

export function writeBrowserCdpOwner(pid: number): void {
  if (!Number.isInteger(pid) || pid <= 0) return;
  ensureBrowserCdpProfilePrivate();
  const file = browserCdpOwnerPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    fs.writeFileSync(
      temp,
      JSON.stringify({ pid, port: browserCdpPort(), profile: path.resolve(browserCdpProfilePath()) }),
      { encoding: "utf8", mode: 0o600 },
    );
    try { fs.chmodSync(temp, 0o600); } catch { /* best-effort */ }
    fs.renameSync(temp, file);
  } finally {
    try { fs.rmSync(temp, { force: true }); } catch { /* best-effort */ }
  }
}

export function clearBrowserCdpOwner(pid: number): void {
  const file = browserCdpOwnerPath();
  try {
    const owner = JSON.parse(fs.readFileSync(file, "utf8")) as { pid?: number };
    if (owner.pid === pid) fs.rmSync(file, { force: true });
  } catch {
    // A missing/corrupt marker is not ownership proof. Do not unlink here: an
    // atomic concurrent writer may have just replaced it after this read failed.
  }
}

function browserCdpProcessIsLive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function clearStaleBrowserCdpShutdownLock(): boolean {
  const lock = browserCdpShutdownLockPath();
  if (!fs.existsSync(lock)) return true;
  try {
    const record = JSON.parse(fs.readFileSync(path.join(lock, "owner.json"), "utf8")) as { pid?: number };
    if (browserCdpProcessIsLive(Number(record.pid))) return false;
  } catch {
    // mkdir and owner.json creation are two operations. Do not steal a lock
    // during that tiny initialization window; only an older unreadable lock is stale.
    try {
      if (Date.now() - fs.statSync(lock).mtimeMs < 5_000) return false;
    } catch { /* continue with stale cleanup */ }
  }
  try { fs.rmSync(path.join(lock, "owner.json"), { force: true }); } catch { /* best-effort */ }
  try { fs.rmdirSync(lock); } catch { return !fs.existsSync(lock); }
  return true;
}

async function waitForBrowserCdpShutdownLock(timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (fs.existsSync(browserCdpShutdownLockPath()) && Date.now() < deadline) {
    if (clearStaleBrowserCdpShutdownLock()) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 50));
  }
  if (fs.existsSync(browserCdpShutdownLockPath()) && !clearStaleBrowserCdpShutdownLock()) {
    throw new Error("Agentlas dedicated browser shutdown is still in progress.");
  }
}

async function acquireBrowserCdpShutdownLock(timeoutMs = 15_000): Promise<boolean> {
  ensureBrowserCdpProfilePrivate();
  const lock = browserCdpShutdownLockPath();
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      fs.mkdirSync(lock, { mode: 0o700 });
      try {
        fs.writeFileSync(
          path.join(lock, "owner.json"),
          JSON.stringify({ pid: process.pid, createdAt: Date.now() }),
          { encoding: "utf8", mode: 0o600 },
        );
      } catch (error) {
        try { fs.rmdirSync(lock); } catch { /* best-effort */ }
        throw error;
      }
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") return false;
      if (clearStaleBrowserCdpShutdownLock()) continue;
      await new Promise<void>((resolve) => setTimeout(resolve, 50));
    }
  }
  return false;
}

function releaseBrowserCdpShutdownLock(): void {
  const lock = browserCdpShutdownLockPath();
  try {
    const owner = JSON.parse(fs.readFileSync(path.join(lock, "owner.json"), "utf8")) as { pid?: number };
    if (Number(owner.pid) !== process.pid) return;
  } catch {
    return;
  }
  try { fs.rmSync(path.join(lock, "owner.json"), { force: true }); } catch { /* best-effort */ }
  try { fs.rmdirSync(lock); } catch { /* best-effort */ }
}

/** Remove dead/invalid lease rows and return the live consumer count. */
export function pruneBrowserCdpLeases(): number {
  const dir = browserCdpLeaseDirectory();
  let entries: string[] = [];
  try { entries = fs.readdirSync(dir); } catch { return 0; }
  let live = 0;
  for (const entry of entries) {
    if (!entry.endsWith(".json")) continue;
    const file = path.join(dir, entry);
    try {
      const record = JSON.parse(fs.readFileSync(file, "utf8")) as { pid?: number };
      if (browserCdpProcessIsLive(Number(record.pid))) {
        live += 1;
        continue;
      }
    } catch {
      // Invalid lease rows are stale by definition.
    }
    try { fs.rmSync(file, { force: true }); } catch { /* best-effort */ }
  }
  return live;
}

/** Acquire before touching CDP so an idle reaper cannot close the browser mid-start. */
export async function acquireBrowserCdpLease(kind: string): Promise<BrowserCdpLease> {
  ensureBrowserCdpProfilePrivate();
  const dir = browserCdpLeaseDirectory();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(dir, 0o700); } catch { /* best-effort */ }
  const safeKind = kind.replace(/[^a-z0-9._-]/giu, "-").slice(0, 48) || "consumer";
  let file = "";
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const token = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    file = path.join(dir, `${safeKind}-${token}.json`);
    try {
      fs.writeFileSync(file, JSON.stringify({ pid: process.pid, kind: safeKind, createdAt: Date.now() }), {
        encoding: "utf8",
        mode: 0o600,
        flag: "wx",
      });
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST" || attempt === 7) throw error;
    }
  }
  try {
    await waitForBrowserCdpShutdownLock();
  } catch (error) {
    try { fs.rmSync(file, { force: true }); } catch { /* best-effort */ }
    throw error;
  }
  return { file, kind: safeKind, pid: process.pid };
}

const browserCdpIdleShutdownFlights = new Map<number, ReturnType<typeof spawn>>();

export function scheduleBrowserCdpIdleShutdown(): boolean {
  if (process.env.AGENTLAS_CDP_DISABLE_REAPER === "1") return false;
  const owner = readBrowserCdpOwner();
  if (
    !owner ||
    owner.port !== browserCdpPort() ||
    canonicalProfilePath(owner.profile) !== canonicalProfilePath(browserCdpProfilePath()) ||
    !browserCdpProcessIsLive(owner.pid)
  ) return false;
  // live-view and connect both release their own leases during Main shutdown.
  // One active reaper for the same browser owner is sufficient; clear the
  // single-flight when it exits so a later real idle transition can schedule again.
  if (browserCdpIdleShutdownFlights.has(owner.pid)) return false;
  const launcher = browserCdpLauncherPath();
  if (!fs.existsSync(launcher)) return false;
  try {
    const child = spawn(process.execPath, [launcher, "--agentlas-cdp-reap"], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: { ...process.env, AGENTLAS_CDP_AUTO_STOP: "1", ELECTRON_RUN_AS_NODE: "1" },
    });
    browserCdpIdleShutdownFlights.set(owner.pid, child);
    const clearFlight = (): void => {
      if (browserCdpIdleShutdownFlights.get(owner.pid) === child) {
        browserCdpIdleShutdownFlights.delete(owner.pid);
      }
    };
    child.once("error", clearFlight);
    child.once("exit", clearFlight);
    child.unref();
    return true;
  } catch {
    return false;
  }
}

/** Detached watcher closes the exact-profile browser if its owning host is force-killed. */
export function scheduleBrowserCdpGuardian(browserPid: number, ownerPid = process.pid): boolean {
  if (!Number.isInteger(browserPid) || browserPid <= 0 || !Number.isInteger(ownerPid) || ownerPid <= 0) return false;
  const launcher = browserCdpLauncherPath();
  if (!fs.existsSync(launcher)) return false;
  try {
    const child = spawn(
      process.execPath,
      [launcher, "--agentlas-cdp-guard", String(browserPid), String(ownerPid)],
      {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      },
    );
    child.unref();
    return true;
  } catch {
    return false;
  }
}

/** Release is idempotent and only removes a lease inside the dedicated lease directory. */
export function releaseBrowserCdpLease(
  lease: BrowserCdpLease | null | undefined,
  options: { scheduleShutdown?: boolean } = {},
): void {
  if (!lease) return;
  const leaseDir = path.resolve(browserCdpLeaseDirectory());
  const file = path.resolve(lease.file);
  if (path.dirname(file) !== leaseDir || lease.pid !== process.pid) return;
  try {
    const record = JSON.parse(fs.readFileSync(file, "utf8")) as { pid?: number };
    if (Number(record.pid) === lease.pid) fs.rmSync(file, { force: true });
  } catch {
    // Already released or replaced; never remove a path without matching ownership.
  }
  if (options.scheduleShutdown !== false) scheduleBrowserCdpIdleShutdown();
}

function readBrowserCdpOwner(): BrowserCdpOwnerRecord | null {
  try {
    const owner = JSON.parse(fs.readFileSync(browserCdpOwnerPath(), "utf8")) as Partial<BrowserCdpOwnerRecord>;
    if (
      !Number.isInteger(owner.pid) ||
      Number(owner.pid) <= 0 ||
      !Number.isInteger(owner.port) ||
      typeof owner.profile !== "string"
    ) return null;
    return { pid: Number(owner.pid), port: Number(owner.port), profile: owner.profile };
  } catch {
    return null;
  }
}

/**
 * A cold Windows PowerShell start plus one WMI (Win32_Process) query took more than 3 s on every launch of
 * the first real Windows run (Win11 ARM64 VM, 2026-10-24): the 3 s budget killed it and "startup recovery
 * failed" was logged each time. ps/lsof keep the short budget; PowerShell gets one that fits its cold start.
 */
export const BROWSER_CDP_POWERSHELL_TIMEOUT_MS = 20_000;
export function browserCdpInspectionTimeoutMs(executable: string): number {
  return /(^|[\\/])powershell(\.exe)?$/iu.test(executable) ? BROWSER_CDP_POWERSHELL_TIMEOUT_MS : 3_000;
}

function execFileText(executable: string, args: string[], allowedExitCodes: number[] = []): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      executable,
      args,
      { encoding: "utf8", timeout: browserCdpInspectionTimeoutMs(executable), maxBuffer: 1024 * 1024, windowsHide: true },
      (error, stdout) => {
        if (error) {
          const code = (error as NodeJS.ErrnoException).code;
          if (code === "ENOENT" || (error as { killed?: boolean }).killed) return reject(error);
          if (!allowedExitCodes.includes(Number(code))) return reject(error);
        }
        resolve(stdout);
      },
    );
  });
}

function uniquePositivePids(values: number[]): number[] {
  return [...new Set(values.filter((pid) => Number.isInteger(pid) && pid > 0))];
}

function allowedBrowserExecutablePaths(platform = process.platform): Set<string> {
  const allowed = new Set<string>();
  for (const candidate of browserCdpExecutableCandidates()) {
    allowed.add(canonicalProfilePath(candidate, platform));
    try { allowed.add(canonicalProfilePath(fs.realpathSync(candidate), platform)); } catch { /* missing candidate */ }
  }
  return allowed;
}

/** WQL `Name = 'chrome.exe' OR Name = 'msedge.exe'` for the allowed browser executables (Windows image names). */
export function browserCdpWindowsImageNameFilter(executablePaths: readonly string[]): string {
  const names = [...new Set(executablePaths
    .map((candidate) => candidate.split(/[\\/]/u).pop()?.toLowerCase() ?? "")
    .filter((name) => /^[a-z0-9._ -]+\.exe$/u.test(name)))].sort();
  return names.length ? names.map((name) => `Name = '${name}'`).join(" OR ") : "Name = 'chrome.exe'";
}

/** Parse the bounded pid+executable inventory; command lines are queried only for these candidates. */
export function darwinBrowserCandidatePids(
  output: string,
  executableCandidates = browserCdpExecutableCandidates(),
): number[] {
  const allowed = new Set<string>();
  for (const candidate of executableCandidates) {
    allowed.add(canonicalProfilePath(candidate, "darwin"));
    try { allowed.add(canonicalProfilePath(fs.realpathSync(candidate), "darwin")); } catch { /* fixture or missing candidate */ }
  }
  const pids: number[] = [];
  for (const line of output.split(/\r?\n/u)) {
    const match = line.match(/^\s*(\d+)\s+(.+?)\s*$/u);
    if (match && allowed.has(canonicalProfilePath(match[2], "darwin"))) pids.push(Number(match[1]));
  }
  return uniquePositivePids(pids);
}

async function inspectDarwinPids(
  pids: number[],
  loopbackByPid?: Map<number, boolean>,
  strict = false,
): Promise<BrowserCdpProcessSnapshot[]> {
  const snapshots: BrowserCdpProcessSnapshot[] = [];
  for (const pid of uniquePositivePids(pids)) {
    try {
      const [commandLine, textFiles] = await Promise.all([
        execFileText("/bin/ps", ["-ww", "-p", String(pid), "-o", "command="]),
        execFileText("/usr/sbin/lsof", ["-a", "-p", String(pid), "-d", "txt", "-Fn"]),
      ]);
      const executable = textFiles.split(/\r?\n/u).find((line) => line.startsWith("n"))?.slice(1) ?? "";
      snapshots.push({ pid, executable, commandLine: commandLine.trim(), loopbackOnly: loopbackByPid?.get(pid) ?? true });
    } catch (error) {
      if (strict) throw error;
      // The candidate exited during the two targeted reads.
    }
  }
  return snapshots;
}

async function inspectDarwinCdpProcesses(port: number): Promise<BrowserCdpProcessSnapshot[]> {
  const listenerOutput = await execFileText("/usr/sbin/lsof", [
    "-nP", "-a", `-iTCP:${port}`, "-sTCP:LISTEN", "-Fpn",
  ], [1]);
  const addressesByPid = new Map<number, string[]>();
  let currentPid: number | null = null;
  for (const line of listenerOutput.split(/\r?\n/u)) {
    if (/^p\d+$/u.test(line)) {
      currentPid = Number(line.slice(1));
      if (!addressesByPid.has(currentPid)) addressesByPid.set(currentPid, []);
    } else if (currentPid && line.startsWith("n")) {
      addressesByPid.get(currentPid)?.push(line.slice(1));
    }
  }
  const pids = uniquePositivePids([...addressesByPid.keys()]);
  const loopbackByPid = new Map<number, boolean>();
  for (const pid of pids) {
    const addresses = addressesByPid.get(pid) ?? [];
    loopbackByPid.set(pid, addresses.length > 0 && addresses.every((address) =>
      address === `127.0.0.1:${port}` || address === `[::1]:${port}` || address === `::1:${port}`,
    ));
  }
  return inspectDarwinPids(pids, loopbackByPid, true);
}

function linuxListenerInodes(port: number): Map<string, boolean> {
  const wantedPort = port.toString(16).toUpperCase().padStart(4, "0");
  const inodes = new Map<string, boolean>();
  for (const table of ["/proc/net/tcp", "/proc/net/tcp6"]) {
    let source = "";
    try { source = fs.readFileSync(table, "utf8"); } catch { continue; }
    for (const line of source.split(/\r?\n/u).slice(1)) {
      const fields = line.trim().split(/\s+/u);
      if (fields.length < 10 || fields[3] !== "0A") continue;
      const localPort = fields[1]?.split(":").pop()?.toUpperCase();
      if (localPort === wantedPort && fields[9]) {
        const host = fields[1]?.split(":")[0]?.toUpperCase();
        const loopback = host === "0100007F" || host === "00000000000000000000000001000000";
        inodes.set(fields[9], loopback);
      }
    }
  }
  return inodes;
}

function linuxListenerPids(port: number): Array<{ pid: number; loopbackOnly: boolean }> {
  const inodes = linuxListenerInodes(port);
  if (inodes.size === 0) return [];
  const pids = new Map<number, boolean>();
  let entries: string[] = [];
  try { entries = fs.readdirSync("/proc"); } catch { return []; }
  for (const entry of entries) {
    if (!/^\d+$/u.test(entry)) continue;
    const pid = Number(entry);
    try {
      if (typeof process.getuid === "function" && fs.statSync(`/proc/${pid}`).uid !== process.getuid()) continue;
      for (const fd of fs.readdirSync(`/proc/${pid}/fd`)) {
        const target = fs.readlinkSync(`/proc/${pid}/fd/${fd}`);
        const inode = target.match(/^socket:\[(\d+)\]$/u)?.[1];
        if (inode && inodes.has(inode)) {
          pids.set(pid, (pids.get(pid) ?? true) && inodes.get(inode) === true);
        }
      }
    } catch {
      // Process exited or a protected fd disappeared while inspecting it.
    }
  }
  return uniquePositivePids([...pids.keys()]).map((pid) => ({ pid, loopbackOnly: pids.get(pid) === true }));
}

async function inspectLinuxCdpProcesses(port: number): Promise<BrowserCdpProcessSnapshot[]> {
  const snapshots: BrowserCdpProcessSnapshot[] = [];
  for (const { pid, loopbackOnly } of linuxListenerPids(port)) {
    try {
      const executable = fs.readlinkSync(`/proc/${pid}/exe`);
      const commandLine = fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").filter(Boolean).join(" ");
      snapshots.push({ pid, executable, commandLine, loopbackOnly });
    } catch {
      // Listener changed during inspection; the caller will retry/fail closed.
    }
  }
  return snapshots;
}

/** PowerShell 은 stdout 을 파이프로 돌리면 콘솔 OEM 코드페이지(한국어 Windows = CP949)로 쓴다. Node 는 UTF-8 로
 * 읽으므로 한국어 사용자 이름이 든 실행 경로·명령줄이 깨져 전용 프로필 소유 판정이 어긋났다. */
const POWERSHELL_UTF8_OUTPUT = "[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)";

async function inspectWindowsCdpProcesses(port: number): Promise<BrowserCdpProcessSnapshot[]> {
  const script = [
    POWERSHELL_UTF8_OUTPUT,
    `$connections = @(Get-NetTCPConnection -State Listen -LocalPort ${port} -ErrorAction Stop)`,
    "$rows = @($connections | Group-Object OwningProcess | ForEach-Object { $pidValue = [int]$_.Name; $p = Get-CimInstance Win32_Process -Filter \"ProcessId = $pidValue\"; $addresses = @($_.Group | Select-Object -ExpandProperty LocalAddress -Unique); $nonLoopback = @($addresses | Where-Object { $_ -ne '127.0.0.1' -and $_ -ne '::1' }); if ($p) { [pscustomobject]@{ pid = [int]$p.ProcessId; executable = [string]$p.ExecutablePath; commandLine = [string]$p.CommandLine; loopbackOnly = [bool]($addresses.Count -gt 0 -and $nonLoopback.Count -eq 0) } } })",
    "$rows | ConvertTo-Json -Compress",
  ].join("; ");
  const stdout = await execFileText("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script]);
  if (!stdout.trim()) return [];
  const parsed = JSON.parse(stdout) as BrowserCdpProcessSnapshot | BrowserCdpProcessSnapshot[];
  return (Array.isArray(parsed) ? parsed : [parsed]).filter((row) => Number.isInteger(row.pid));
}

export async function inspectBrowserCdpProcesses(port = browserCdpPort()): Promise<BrowserCdpProcessSnapshot[]> {
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error("Invalid CDP port.");
  if (process.platform === "darwin") return inspectDarwinCdpProcesses(port);
  if (process.platform === "win32") return inspectWindowsCdpProcesses(port);
  if (process.platform === "linux") return inspectLinuxCdpProcesses(port);
  throw new Error(`CDP listener ownership inspection is unsupported on ${process.platform}.`);
}

/**
 * Match a browser root by Agentlas' exact profile marker. Unlike listener
 * ownership this deliberately does not require a live CDP socket: crashed or
 * half-started browser roots can still hold SingletonLock and cookie SQLite.
 */
export function browserCdpProfileRootMatches(
  snapshot: Pick<BrowserCdpProcessSnapshot, "pid" | "executable" | "commandLine">,
  profile = browserCdpProfilePath(),
  port = browserCdpPort(),
  platform = process.platform,
): boolean {
  if (!Number.isInteger(snapshot.pid) || snapshot.pid <= 0) return false;
  if (!browserCdpExecutableAllowed(snapshot.executable, platform)) return false;
  const commandProfile = browserCdpCommandFlag(snapshot.commandLine, "user-data-dir");
  const commandPort = browserCdpCommandFlag(snapshot.commandLine, "remote-debugging-port");
  return Boolean(
    commandProfile
    && commandPort
    && /^\d+$/u.test(commandPort)
    && canonicalProfilePath(commandProfile, platform) === canonicalProfilePath(profile, platform)
    && Number(commandPort) === port,
  );
}

/** Inspect every browser root carrying the exact Agentlas profile+port marker. */
export async function inspectBrowserCdpProfileRoots(): Promise<BrowserCdpProcessSnapshot[]> {
  const rows: BrowserCdpProcessSnapshot[] = [];
  if (process.platform === "darwin") {
    const inventory = await execFileText("/bin/ps", ["-ww", "-axo", "pid=,comm="]);
    const candidates = await inspectDarwinPids(darwinBrowserCandidatePids(inventory));
    return candidates.filter((snapshot) => browserCdpProfileRootMatches(snapshot));
  }
  if (process.platform === "win32") {
    const allowedPaths = [...allowedBrowserExecutablePaths("win32")];
    const allowed = allowedPaths
      .map((candidate) => `'${candidate.replace(/'/gu, "''")}'`)
      .join(",");
    const script = [
      POWERSHELL_UTF8_OUTPUT,
      `$allowed = @(${allowed})`,
      // WMI filters by image name before PowerShell sees a row (enumerating every process was the slow part).
      // The exact full-path match below still decides; the name filter only narrows what WMI returns.
      `$filter = '${browserCdpWindowsImageNameFilter(allowedPaths).replace(/'/gu, "''")}'`,
      "$rows = @(Get-CimInstance Win32_Process -Filter $filter | Where-Object { $_.ExecutablePath -and $allowed -contains ([string]$_.ExecutablePath).ToLowerInvariant() } | ForEach-Object { [pscustomobject]@{ pid = [int]$_.ProcessId; executable = [string]$_.ExecutablePath; commandLine = [string]$_.CommandLine; loopbackOnly = $true } })",
      "$rows | ConvertTo-Json -Compress",
    ].join("; ");
    const output = await execFileText("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script]);
    if (!output.trim()) return [];
    const parsed = JSON.parse(output) as BrowserCdpProcessSnapshot | BrowserCdpProcessSnapshot[];
    return (Array.isArray(parsed) ? parsed : [parsed]).filter((row) => browserCdpProfileRootMatches(row));
  }
  if (process.platform === "linux") {
    let entries: string[] = [];
    try { entries = fs.readdirSync("/proc"); } catch { return []; }
    for (const entry of entries) {
      if (!/^\d+$/u.test(entry)) continue;
      try {
        const pid = Number(entry);
        if (typeof process.getuid === "function" && fs.statSync(`/proc/${pid}`).uid !== process.getuid()) continue;
        const executable = fs.readlinkSync(`/proc/${pid}/exe`);
        if (!browserCdpExecutableAllowed(executable, "linux")) continue;
        const snapshot = {
          pid,
          executable,
          commandLine: fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").filter(Boolean).join(" "),
          loopbackOnly: true,
        };
        if (browserCdpProfileRootMatches(snapshot)) rows.push(snapshot);
      } catch { /* process exited during inspection */ }
    }
    return rows;
  }
  return [];
}

export async function inspectBrowserCdpOwnership(): Promise<BrowserCdpOwnership> {
  try {
    return classifyBrowserCdpOwnership({
      processes: await inspectBrowserCdpProcesses(),
      marker: readBrowserCdpOwner(),
      profile: browserCdpProfilePath(),
      port: browserCdpPort(),
    });
  } catch (error) {
    return {
      state: "unverifiable",
      pid: null,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Safely adopt a pre-marker Agentlas Chrome only after the listener PID, browser executable,
 * canonical profile and exact CDP port all match. Any uncertainty remains fail-closed.
 */
export async function reconcileBrowserCdpOwner(): Promise<BrowserCdpOwnership> {
  const before = await inspectBrowserCdpOwnership();
  if (before.state !== "adoptable" || !before.pid) return before;
  writeBrowserCdpOwner(before.pid);
  const after = await inspectBrowserCdpOwnership();
  if (after.state === "owned" && after.pid === before.pid) return { ...after, adopted: true };
  return { ...after, reason: `adoption-race:${after.reason}` };
}

/**
 * OS listener inspection can briefly lose a process while Chrome is opening or
 * handing a URL to an existing profile process. Retry the attestation without
 * ever treating an uncertain/foreign result as owned. A persistent mismatch
 * still fails closed and is returned with its exact reason for diagnostics.
 */
let browserCdpOwnershipRetryFlight: Promise<BrowserCdpOwnership> | null = null;

async function runBrowserCdpOwnershipRetry(
  options: BrowserCdpOwnershipRetryOptions = {},
): Promise<BrowserCdpOwnership> {
  const attempts = Math.max(1, Math.min(8, Math.trunc(options.attempts ?? 4)));
  const delayMs = Math.max(0, Math.min(1_000, Math.trunc(options.delayMs ?? 90)));
  const reconcile = options.reconcile ?? reconcileBrowserCdpOwner;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let ownership: BrowserCdpOwnership = { state: "unverifiable", pid: null, reason: "not-inspected" };
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    ownership = await reconcile();
    if (ownership.state === "owned") return ownership;
    if (attempt + 1 < attempts) await sleep(delayMs);
  }
  return ownership;
}

export function reconcileBrowserCdpOwnerWithRetry(
  options: BrowserCdpOwnershipRetryOptions = {},
): Promise<BrowserCdpOwnership> {
  // Injected collaborators are only used by deterministic tests and must not
  // join the live process-wide single-flight.
  if (options.reconcile || options.sleep) return runBrowserCdpOwnershipRetry(options);
  if (browserCdpOwnershipRetryFlight) return browserCdpOwnershipRetryFlight;
  const flight = runBrowserCdpOwnershipRetry(options);
  browserCdpOwnershipRetryFlight = flight;
  void flight.then(
    () => { if (browserCdpOwnershipRetryFlight === flight) browserCdpOwnershipRetryFlight = null; },
    () => { if (browserCdpOwnershipRetryFlight === flight) browserCdpOwnershipRetryFlight = null; },
  );
  return flight;
}

export interface BrowserCdpIdleCloseResult {
  closed: boolean;
  reason: "closed" | "not-owned" | "active-leases" | "close-failed" | "cancelled" | "close-unknown";
  pid: number | null;
  /** Present on the guarded Main path; absence is not evidence of no effect. */
  effect?: "not-started" | "closed" | "unknown";
}

export interface BrowserCdpCloseControl { signal: AbortSignal; assertCurrent(): void }
function assertBrowserCdpCloseCurrent(control?: BrowserCdpCloseControl): void {
  if (!control) return;
  if (control.signal.aborted) throw control.signal.reason ?? new Error("agi.decision.control-changed");
  control.assertCurrent();
}

export interface BrowserCdpMaintenanceResult {
  rootsClosed: number;
  leasesCancelled: number;
  staleLocksRemoved: number;
  sessionArtifactsRemoved: number;
  preferencesUpdated: boolean;
}

export interface BrowserCdpOrphanSweepResult {
  action: "idle" | "protected" | "observing" | "cleaned";
  rootsFound: number;
  maintenance: BrowserCdpMaintenanceResult | null;
}

async function waitForBrowserCdpProcessExit(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (browserCdpProcessIsLive(pid) && Date.now() < deadline) {
    await new Promise<void>((resolve) => setTimeout(resolve, 100));
  }
  return !browserCdpProcessIsLive(pid);
}

async function browserCdpProfileRootStillAttested(pid: number): Promise<boolean> {
  const owner = readBrowserCdpOwner();
  if (
    !owner
    || owner.pid !== pid
    || owner.port !== browserCdpPort()
    || canonicalProfilePath(owner.profile) !== canonicalProfilePath(browserCdpProfilePath())
  ) return false;
  return browserCdpProfileRootPidMatches(pid);
}

/**
 * Browser.close can drop the CDP listener while leaving the macOS browser root
 * alive indefinitely. Once the exact PID has already been ownership-attested
 * and the shutdown lock excludes new consumers, reap that root explicitly.
 */
async function terminateAttestedBrowserCdpRoot(pid: number, control?: BrowserCdpCloseControl, onMutation?: () => void): Promise<boolean> {
  assertBrowserCdpCloseCurrent(control);
  if (!browserCdpProcessIsLive(pid)) return true;
  if (!(await browserCdpProfileRootStillAttested(pid))) return false;
  assertBrowserCdpCloseCurrent(control);
  if (!(await terminateBrowserCdpProfileRoot(pid, false, control, onMutation))) return false;
  if (await waitForBrowserCdpProcessExit(pid, 2_000)) return true;
  assertBrowserCdpCloseCurrent(control);
  if (!(await browserCdpProfileRootStillAttested(pid))) return false;
  assertBrowserCdpCloseCurrent(control);
  if (!(await terminateBrowserCdpProfileRoot(pid, true, control, onMutation))) return false;
  return waitForBrowserCdpProcessExit(pid, 2_000);
}

function readBrowserCdpWebSocketUrl(): Promise<string | null> {
  return new Promise((resolve) => {
    const req = http.get(
      { host: "127.0.0.1", port: browserCdpPort(), path: "/json/version", timeout: 1_200 },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          if (body.length < 1024 * 1024) body += String(chunk);
        });
        res.on("end", () => {
          try {
            const value = JSON.parse(body) as { webSocketDebuggerUrl?: unknown };
            const socketUrl = typeof value.webSocketDebuggerUrl === "string"
              ? new URL(value.webSocketDebuggerUrl)
              : null;
            const loopback = socketUrl?.hostname === "127.0.0.1"
              || socketUrl?.hostname === "localhost"
              || socketUrl?.hostname === "::1"
              || socketUrl?.hostname === "[::1]";
            resolve(
              socketUrl
              && socketUrl.protocol === "ws:"
              && loopback
              && Number(socketUrl.port) === browserCdpPort()
                ? socketUrl.toString()
                : null,
            );
          } catch {
            resolve(null);
          }
        });
      },
    );
    req.on("error", () => resolve(null));
    req.on("timeout", () => { req.destroy(); resolve(null); });
  });
}

function requestBrowserCdpClose(socketUrl: string, control?: BrowserCdpCloseControl, onMutation?: () => void): Promise<boolean> {
  assertBrowserCdpCloseCurrent(control);
  if (typeof WebSocket !== "function") return Promise.resolve(false);
  return new Promise((resolve) => {
    const socket = new WebSocket(socketUrl);
    let sent = false;
    let settled = false;
    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      control?.signal.removeEventListener("abort", onAbort);
      try { socket.close(); } catch { /* best-effort */ }
      resolve(value);
    };
    const timer = setTimeout(() => finish(false), 3_000);
    const onAbort = () => finish(false);
    control?.signal.addEventListener("abort", onAbort, { once: true });
    socket.addEventListener("open", () => {
      if (settled) return;
      try {
        // The socket opens asynchronously: the original owner must still be current here.
        assertBrowserCdpCloseCurrent(control);
        onMutation?.();
        sent = true; // send may throw after transport admission: its effect is then unknown.
        socket.send(JSON.stringify({ id: 1, method: "Browser.close", params: {} }));
      } catch {
        finish(false);
      }
    }, { once: true });
    socket.addEventListener("message", (event) => {
      try {
        const message = JSON.parse(String(event.data)) as { id?: number; error?: unknown };
        if (message.id === 1) finish(!message.error);
      } catch { /* wait for close/timeout */ }
    });
    // A transport close without an acknowledged result is not guarded success.
    socket.addEventListener("close", () => finish(control ? false : sent), { once: true });
    socket.addEventListener("error", () => finish(false), { once: true });
    if (control?.signal.aborted) onAbort();
  });
}

async function waitForBrowserCdpPortClosed(timeoutMs = 4_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!(await browserCdpPortReady())) return true;
    await new Promise<void>((resolve) => setTimeout(resolve, 100));
  }
  return !(await browserCdpPortReady());
}

function cancelAllBrowserCdpLeases(): number {
  let cancelled = 0;
  let entries: string[] = [];
  try { entries = fs.readdirSync(browserCdpLeaseDirectory()); } catch { return 0; }
  for (const entry of entries) {
    if (!entry.endsWith(".json")) continue;
    try {
      fs.rmSync(path.join(browserCdpLeaseDirectory(), entry), { force: true });
      cancelled += 1;
    } catch { /* best-effort; browser termination still invalidates the task */ }
  }
  return cancelled;
}

async function browserCdpProfileRootPidMatches(pid: number): Promise<boolean> {
  try {
    return (await inspectBrowserCdpProfileRoots()).some(
      (root) => root.pid === pid && browserCdpProfileRootMatches(root),
    );
  } catch {
    return false;
  }
}

async function terminateBrowserCdpProfileRoot(pid: number, force = false, control?: BrowserCdpCloseControl, onMutation?: () => void): Promise<boolean> {
  assertBrowserCdpCloseCurrent(control);
  if (!browserCdpProcessIsLive(pid)) return true;
  if (!(await browserCdpProfileRootPidMatches(pid))) return false;
  assertBrowserCdpCloseCurrent(control);
  try {
    if (process.platform === "win32") {
      await new Promise<void>((resolve) => {
        assertBrowserCdpCloseCurrent(control);
        onMutation?.();
        execFile(
          "taskkill.exe",
          ["/PID", String(pid), "/T", ...(force ? ["/F"] : [])],
          { windowsHide: true, timeout: 5_000 },
          () => resolve(),
        );
      });
    } else {
      assertBrowserCdpCloseCurrent(control);
      onMutation?.();
      process.kill(pid, force ? "SIGKILL" : "SIGTERM");
    }
  } catch (error) { if (control) throw error; /* legacy: process already exited */ }
  return true;
}

async function waitForBrowserCdpProfileRootsClosed(timeoutMs: number): Promise<BrowserCdpProcessSnapshot[]> {
  const deadline = Date.now() + timeoutMs;
  let roots = await inspectBrowserCdpProfileRoots();
  while (roots.length > 0 && Date.now() < deadline) {
    await new Promise<void>((resolve) => setTimeout(resolve, 100));
    roots = await inspectBrowserCdpProfileRoots();
  }
  return roots;
}

function clearBrowserCdpSingletonArtifacts(): number {
  let removed = 0;
  for (const name of [
    "SingletonCookie",
    "SingletonLock",
    "SingletonSocket",
    "DevToolsActivePort",
    BROWSER_CDP_LAUNCH_LOCK_BASENAME,
  ]) {
    try {
      if (!fs.existsSync(path.join(browserCdpProfilePath(), name))) continue;
      fs.rmSync(path.join(browserCdpProfilePath(), name), { force: true, recursive: true });
      removed += 1;
    } catch { /* a later launch can retry */ }
  }
  return removed;
}

/**
 * Chrome's session switches are presence-only, so `--restore-last-session=false`
 * still enables restoration. Remove only tab/window session state while the
 * exact Agentlas profile is closed; cookies, local storage and logins remain.
 */
export function resetBrowserCdpSessionRestoreArtifacts(
  profile = browserCdpProfilePath(),
): { sessionArtifactsRemoved: number; preferencesUpdated: boolean } {
  assertInstallBrowserTarget(profile);
  assertDedicatedBrowserProfilePath(profile, { platform: process.platform, home: os.homedir(), env: process.env, fs, path });
  let sessionArtifactsRemoved = 0;
  const defaultProfile = path.join(profile, "Default");
  for (const relative of [
    path.join("Default", "Sessions"),
    path.join("Default", "Current Session"),
    path.join("Default", "Current Tabs"),
    path.join("Default", "Last Session"),
    path.join("Default", "Last Tabs"),
  ]) {
    const candidate = path.join(profile, relative);
    assertBrowserCdpProfileTarget(candidate, profile);
    try {
      if (!fs.existsSync(candidate)) continue;
      fs.rmSync(candidate, { recursive: true, force: true });
      sessionArtifactsRemoved += 1;
    } catch { /* a later maintenance sweep can retry */ }
  }

  let preferencesUpdated = false;
  const preferencesPath = path.join(defaultProfile, "Preferences");
  assertBrowserCdpProfileTarget(preferencesPath, profile);
  try {
    if (fs.existsSync(preferencesPath)) {
      const parsed = JSON.parse(fs.readFileSync(preferencesPath, "utf8")) as Record<string, unknown>;
      const profilePreferences = parsed.profile && typeof parsed.profile === "object"
        ? parsed.profile as Record<string, unknown>
        : {};
      const sessionPreferences = parsed.session && typeof parsed.session === "object"
        ? parsed.session as Record<string, unknown>
        : {};
      profilePreferences.exit_type = "Normal";
      profilePreferences.exited_cleanly = true;
      sessionPreferences.restore_on_startup = 5;
      sessionPreferences.startup_urls = [];
      parsed.profile = profilePreferences;
      parsed.session = sessionPreferences;
      assertBrowserCdpProfileTarget(preferencesPath, profile);
      fs.writeFileSync(preferencesPath, JSON.stringify(parsed), { encoding: "utf8", mode: 0o600 });
      try { fs.chmodSync(preferencesPath, 0o600); } catch { /* best-effort */ }
      preferencesUpdated = true;
    }
  } catch { /* never replace an unreadable Preferences file */ }
  return { sessionArtifactsRemoved, preferencesUpdated };
}

/**
 * Enter an exclusive maintenance window for credential import/login transition.
 * Every dedicated browser is automation-owned by product policy: active leases
 * are cancelled, exact-profile roots are closed, and profile locks are repaired
 * without ever touching an ordinary Chrome process.
 */
export async function withBrowserCdpMaintenance<T>(
  work: (result: BrowserCdpMaintenanceResult) => Promise<T> | T,
  options: { skipProcessInventoryWhenNoRootCanExist?: boolean } = {},
): Promise<T> {
  ensureBrowserCdpProfilePrivate();
  if (!(await acquireBrowserCdpShutdownLock())) {
    throw new Error("Agentlas browser maintenance lock could not be acquired.");
  }
  try {
    // Read before leases are cancelled: cancelling touches the lease directory, which itself arms the sweep.
    const rootCanExist = !options.skipProcessInventoryWhenNoRootCanExist || browserCdpOrphanSweepArmed();
    const leasesCancelled = cancelAllBrowserCdpLeases();
    if (!rootCanExist) {
      // No owner marker, launch lock, lockfile, lease or live SingletonLock: no Agentlas browser root can be
      // running, so skip the process inventory (on Windows each one is a PowerShell + WMI start) and only
      // clear the profile's derived files.
      try { fs.rmSync(browserCdpBackoffPath(), { force: true }); } catch { /* explicit maintenance resets recovery */ }
      const staleLocksRemoved = clearBrowserCdpSingletonArtifacts();
      const session = resetBrowserCdpSessionRestoreArtifacts();
      return await work({ rootsClosed: 0, leasesCancelled, staleLocksRemoved, ...session });
    }
    const initialRoots = await inspectBrowserCdpProfileRoots();
    const ownership = await reconcileBrowserCdpOwnerWithRetry({ attempts: 2, delayMs: 50 });
    if (ownership.state === "owned" && ownership.pid) {
      const socketUrl = await readBrowserCdpWebSocketUrl();
      if (socketUrl) await requestBrowserCdpClose(socketUrl);
      await waitForBrowserCdpPortClosed(2_000);
    }
    for (const root of await inspectBrowserCdpProfileRoots()) {
      await terminateBrowserCdpProfileRoot(root.pid, false);
    }
    let remaining = await waitForBrowserCdpProfileRootsClosed(4_000);
    for (const root of remaining) await terminateBrowserCdpProfileRoot(root.pid, true);
    remaining = await waitForBrowserCdpProfileRootsClosed(2_000);
    if (remaining.length > 0) {
      throw new Error(`Agentlas browser process cleanup failed (${remaining.map((row) => row.pid).join(",")}).`);
    }
    try { fs.rmSync(browserCdpOwnerPath(), { force: true }); } catch { /* derived marker */ }
    try { fs.rmSync(browserCdpBackoffPath(), { force: true }); } catch { /* explicit maintenance resets recovery */ }
    const staleLocksRemoved = clearBrowserCdpSingletonArtifacts();
    const session = resetBrowserCdpSessionRestoreArtifacts();
    return await work({
      rootsClosed: initialRoots.length,
      leasesCancelled,
      staleLocksRemoved,
      ...session,
    });
  } finally {
    releaseBrowserCdpShutdownLock();
  }
}

/** Startup migration/recovery uses the same exact-profile boundary. */
export async function recoverAgentlasBrowserRuntimeAtStartup(): Promise<BrowserCdpMaintenanceResult> {
  // A launchd/headless wake can overlap a healthy GUI task. Live leases prove
  // the browser still has an owner; only dead/stale leases qualify as orphan
  // recovery. Interactive import/login deliberately uses the stronger
  // withBrowserCdpMaintenance policy and cancels active automation.
  if (pruneBrowserCdpLeases() > 0) {
    return {
      rootsClosed: 0,
      leasesCancelled: 0,
      staleLocksRemoved: 0,
      sessionArtifactsRemoved: 0,
      preferencesUpdated: false,
    };
  }
  let result: BrowserCdpMaintenanceResult = {
    rootsClosed: 0,
    leasesCancelled: 0,
    staleLocksRemoved: 0,
    sessionArtifactsRemoved: 0,
    preferencesUpdated: false,
  };
  await withBrowserCdpMaintenance((value) => { result = value; }, { skipProcessInventoryWhenNoRootCanExist: true });
  return result;
}

let orphanCandidate: { key: string; firstSeenAt: number } | null = null;

function execText(file: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(file, args, { encoding: "utf8", timeout: 3_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true },
      (error, stdout) => resolve(error && !stdout ? null : String(stdout ?? "")));
  });
}

/**
 * ★A lease file is not the only proof that someone is using the browser.
 * Main's mcp-proxy spawns a fresh launcher per wire and parks or kills it
 * between wires, so an automation node can be mid-run with its Playwright
 * client connected while no lease row exists. The sweep closed exactly such a
 * browser (production 2026-09-28 15:04:55Z, "cleaned lease-less automation
 * browser" while the Threads audit node's bridge was open; its next
 * browser_navigate failed "Target page, context or browser has been closed").
 * Before closing, look for a live client: a Playwright MCP child bound to this
 * CDP port, or any process with an established connection to it.
 */
export async function browserCdpHasLiveClient(port = browserCdpPort()): Promise<boolean> {
  if (process.platform === "win32") return false;
  const endpoint = `--cdp-endpoint http://127.0.0.1:${port}`;
  const ps = await execText("ps", ["-ax", "-o", "pid=,command="]);
  if (ps && ps.split("\n").some((line) => {
    const pid = Number(line.trim().split(/\s+/)[0]);
    return pid !== process.pid && (line.includes(`${endpoint} `) || line.trimEnd().endsWith(endpoint));
  })) return true;
  const lsof = await execText("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:ESTABLISHED", "-Fn"]);
  return !!lsof && lsof.split("\n").some((line) => line.startsWith("n") && line.endsWith(`->127.0.0.1:${port}`));
}

/** Lease activity this recent keeps the orphan sweep armed: the launcher's idle reaper waits at most 300 s (idleDelayMs). */
export const BROWSER_CDP_ORPHAN_SWEEP_RECENT_MS = 5 * 60_000;

/**
 * Whether an Agentlas browser root can exist, read from the dedicated profile alone (nothing is spawned). Perf review
 * MP-05 (2026-10-17): Main's 30 s sweep ran a process inventory for the life of the app even when the browser was never
 * started (Windows: PowerShell + WMI per tick; macOS: ps, plus ps/lsof for the user's own Chrome; Linux: a sync /proc
 * walk). Every launch path takes a lease and the launch lock before spawning and writes the owner marker once verified,
 * and a running root holds the profile's SingletonLock (macOS/Linux) or lockfile (Windows). So the sweep stays armed
 * while any of those exist, while lease activity is recent, or while a root is already under observation.
 */
export function browserCdpOrphanSweepArmed(now = Date.now()): boolean {
  if (orphanCandidate) return true;
  let profile: string;
  try { profile = browserCdpProfilePath(); } catch { return true; }
  const present = (name: string) => { try { fs.lstatSync(path.join(profile, name)); return true; } catch { return false; } };
  if (present(path.basename(browserCdpOwnerPath())) || present(BROWSER_CDP_LAUNCH_LOCK_BASENAME) || present("lockfile")) return true;
  try {
    const leases = browserCdpLeaseDirectory();
    if (fs.readdirSync(leases).some((entry) => entry.endsWith(".json"))) return true;
    if (now - fs.statSync(leases).mtimeMs < BROWSER_CDP_ORPHAN_SWEEP_RECENT_MS) return true;
  } catch { /* never leased */ }
  let holder = "";
  try { holder = fs.readlinkSync(path.join(profile, "SingletonLock")); } catch { return false; }
  const pid = Number(holder.split("-").pop());
  return !Number.isInteger(pid) || pid <= 0 || browserCdpProcessIsLive(pid);
}

/**
 * Desktop's always-on safety net. A browser with no live lease is observed for
 * a grace period before cleanup, so a just-spawned login/automation process is
 * not raced. Only exact Agentlas profile roots can ever enter this path.
 */
export async function sweepAgentlasBrowserOrphans(options: {
  now?: number;
  graceMs?: number;
  /** Contract seams; default to the real process inspection and maintenance. */
  hasLiveClient?: () => Promise<boolean>;
  inspectRoots?: () => Promise<BrowserCdpProcessSnapshot[]>;
  maintain?: () => Promise<BrowserCdpMaintenanceResult>;
} = {}): Promise<BrowserCdpOrphanSweepResult> {
  const now = options.now ?? Date.now();
  const graceMs = Math.max(0, options.graceMs ?? 45_000);
  if (pruneBrowserCdpLeases() > 0) {
    orphanCandidate = null;
    return { action: "protected", rootsFound: 0, maintenance: null };
  }
  const roots = await (options.inspectRoots ?? inspectBrowserCdpProfileRoots)();
  if (roots.length === 0) {
    orphanCandidate = null;
    return { action: "idle", rootsFound: 0, maintenance: null };
  }
  if (await (options.hasLiveClient ?? browserCdpHasLiveClient)()) {
    orphanCandidate = null;
    return { action: "protected", rootsFound: roots.length, maintenance: null };
  }
  const key = roots.map((root) => root.pid).sort((a, b) => a - b).join(",");
  if (graceMs > 0 && (!orphanCandidate || orphanCandidate.key !== key)) {
    orphanCandidate = { key, firstSeenAt: now };
    return { action: "observing", rootsFound: roots.length, maintenance: null };
  }
  if (graceMs > 0 && now - (orphanCandidate?.firstSeenAt ?? now) < graceMs) {
    return { action: "observing", rootsFound: roots.length, maintenance: null };
  }
  let maintenance: BrowserCdpMaintenanceResult | null = null;
  if (options.maintain) maintenance = await options.maintain();
  else await withBrowserCdpMaintenance((value) => { maintenance = value; });
  orphanCandidate = null;
  return { action: "cleaned", rootsFound: roots.length, maintenance };
}

/** Close only an attested, idle Agentlas browser before a file import or a headful login launch. */
export async function closeBrowserCdpIfIdle(maxLiveLeases = 0, control?: BrowserCdpCloseControl): Promise<BrowserCdpIdleCloseResult> {
  let pid: number | null = null;
  let locked = false;
  let mutationStarted = false;
  const onMutation = () => { mutationStarted = true; };
  const result = (closed: boolean, reason: BrowserCdpIdleCloseResult["reason"]): BrowserCdpIdleCloseResult => ({
    closed, reason, pid, ...(control ? { effect: closed ? "closed" as const : mutationStarted ? "unknown" as const : "not-started" as const } : {}),
  });
  try {
    assertBrowserCdpCloseCurrent(control);
    const initial = await reconcileBrowserCdpOwnerWithRetry();
    pid = initial.pid;
    assertBrowserCdpCloseCurrent(control);
    if (initial.state !== "owned" || !pid) return result(false, "not-owned");
    locked = await acquireBrowserCdpShutdownLock();
    assertBrowserCdpCloseCurrent(control);
    if (!locked) return result(false, "close-failed");
    const ownership = await reconcileBrowserCdpOwnerWithRetry();
    assertBrowserCdpCloseCurrent(control);
    if (ownership.state !== "owned" || ownership.pid !== pid) {
      pid = ownership.pid;
      return result(false, "not-owned");
    }
    if (pruneBrowserCdpLeases() > maxLiveLeases) return result(false, "active-leases");

    const socketUrl = await readBrowserCdpWebSocketUrl();
    assertBrowserCdpCloseCurrent(control);
    const requested = socketUrl ? await requestBrowserCdpClose(socketUrl, control, onMutation) : false;
    assertBrowserCdpCloseCurrent(control);
    // A possibly sent close with an error/timeout is not permission to kill or restart.
    if (control && mutationStarted && !requested) return result(false, "close-unknown");
    let closed = requested && await waitForBrowserCdpPortClosed();
    assertBrowserCdpCloseCurrent(control);
    if (control && mutationStarted && !closed) return result(false, "close-unknown");
    if (!closed && pruneBrowserCdpLeases() <= maxLiveLeases) {
      const stillOwned = await reconcileBrowserCdpOwnerWithRetry({ attempts: 2, delayMs: 50 });
      assertBrowserCdpCloseCurrent(control);
      if (stillOwned.state === "owned" && stillOwned.pid === pid) {
        assertBrowserCdpCloseCurrent(control);
        onMutation();
        try { process.kill(pid, "SIGTERM"); } catch (error) { if (control) throw error; }
        closed = await waitForBrowserCdpPortClosed();
      }
    }
    assertBrowserCdpCloseCurrent(control);
    if (closed) closed = await terminateAttestedBrowserCdpRoot(pid, control, onMutation);
    assertBrowserCdpCloseCurrent(control);
    if (closed) clearBrowserCdpOwner(pid);
    return result(closed, closed ? "closed" : control && mutationStarted ? "close-unknown" : "close-failed");
  } catch (error) {
    if (!control) throw error;
    let revoked = false;
    try { assertBrowserCdpCloseCurrent(control); } catch { revoked = true; }
    return result(false, mutationStarted ? "close-unknown" : revoked ? "cancelled" : "close-failed");
  } finally {
    if (locked) releaseBrowserCdpShutdownLock();
  }
}

export function browserCdpPortReady(): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(
      { host: "127.0.0.1", port: browserCdpPort(), path: "/json/version", timeout: 1200 },
      (res) => { res.resume(); resolve(res.statusCode === 200); },
    );
    req.on("error", () => resolve(false));
    req.on("timeout", () => { req.destroy(); resolve(false); });
  });
}

/** 기본 CDP 포트(MCP 런처와 동일 기본값). */
export function browserCdpPort(): number {
  return installBrowserBoundary()?.port ?? Number(process.env.AGENTLAS_CDP_PORT || 9222);
}

/** Agentlas에 번들된 Playwright Chrome for Testing 경로만 해석한다. */
export function resolveChromeExe(): string | null {
  return resolveAgentlasBrowserRuntimeExecutable();
}

export interface BrowserCdpHostEnsureResult {
  started: boolean;
  pid: number;
}

const BROWSER_CDP_HOST_ENSURE_TIMEOUT_MS = 20_000;
/**
 * How long the launcher waits for a browser it started to open its port. 20 s everywhere unless AGENTLAS_CDP_LAUNCH_WAIT_MS says more
 * (20 s to 180 s; a lower or unreadable value is 20 s). The cloud computer sets it (Dockerfile.managed-one): measured on a real MicroVM
 * (image 4.0), the first browser start after the computer comes up took longer than 20 s three times in a row and the fourth
 * start, with nothing else changed, opened; on the same computer a minute later it opened at once. The launcher file reads the same
 * variable (LAUNCH_WAIT_MS below), and this process waits that long plus 10 s for the launcher itself.
 */
export const BROWSER_CDP_LAUNCH_WAIT_ENV = "AGENTLAS_CDP_LAUNCH_WAIT_MS";
export const BROWSER_CDP_LAUNCH_WAIT_LIMITS = Object.freeze({ defaultMs: 20_000, maxMs: 180_000 });
export function browserCdpLaunchWaitMs(env: Readonly<Record<string, string | undefined>> = process.env): number {
  const value = Number(env[BROWSER_CDP_LAUNCH_WAIT_ENV]);
  if (!Number.isFinite(value)) return BROWSER_CDP_LAUNCH_WAIT_LIMITS.defaultMs;
  return Math.max(BROWSER_CDP_LAUNCH_WAIT_LIMITS.defaultMs, Math.min(BROWSER_CDP_LAUNCH_WAIT_LIMITS.maxMs, Math.trunc(value)));
}
/** How long this process waits for one answer of the bootstrap launcher: 20 s by default, the longer launch wait plus 10 s when one is set. */
export function browserCdpHostEnsureTimeoutMs(env: Readonly<Record<string, string | undefined>> = process.env): number {
  const wait = browserCdpLaunchWaitMs(env);
  return wait > BROWSER_CDP_LAUNCH_WAIT_LIMITS.defaultMs ? wait + 10_000 : BROWSER_CDP_HOST_ENSURE_TIMEOUT_MS;
}
const BROWSER_CDP_BOOTSTRAP_STDERR_LIMIT = 16 * 1024;
export interface BrowserCdpHostEnsureOptions {
  headed?: boolean;
  control?: BrowserCdpCloseControl;
}
interface BrowserCdpHostEnsureFlight {
  promise: Promise<BrowserCdpHostEnsureResult>;
  participants: Set<{ control?: BrowserCdpCloseControl }>;
}
let browserCdpHostEnsureFlight: BrowserCdpHostEnsureFlight | null = null;

function assertBrowserCdpHostEnsureCurrent(participants: BrowserCdpHostEnsureFlight["participants"]): void {
  let refusal: unknown = Object.assign(new Error("Browser host ensure has no current borrower"), {
    code: "browser.ensure.no-current-borrower",
  });
  for (const participant of participants) {
    try {
      assertBrowserCdpCloseCurrent(participant.control);
      return;
    } catch (error) {
      refusal = error;
    }
  }
  throw refusal;
}

interface BrowserCdpHostFailureDetails extends BrowserCdpHostFailureDiagnostic {
  stderrBytes?: number;
  stderrTruncated?: boolean;
}

export class BrowserCdpHostError extends Error {
  readonly diagnostic: BrowserCdpHostFailureDetails;

  constructor(stage: BrowserCdpHostFailureStage, code: BrowserCdpHostFailureCode, details: Partial<BrowserCdpHostFailureDetails> = {}) {
    super(code);
    this.name = "BrowserCdpHostError";
    this.diagnostic = { stage, code, ...details };
  }
}

export function browserCdpHostFailureDiagnostic(error: unknown): BrowserCdpHostFailureDiagnostic {
  if (error instanceof BrowserCdpHostError) return { ...error.diagnostic };
  return { stage: "unknown", code: "unknown" };
}

type BrowserCdpLauncherMessage = {
  id?: unknown;
  error?: unknown;
  result?: { isError?: unknown };
};

/**
 * Run one read-only MCP call through the shipped launcher so its own lazy
 * ensureChrome path starts the bundled browser. The launcher process is only
 * a bootstrap client: the live-view lease stays in this process and the
 * guardian is rebound to this process before the bootstrap exits.
 */
async function invokeBrowserTabsListThroughLauncher(launcher: string, options: { headed?: boolean }, assertCurrent: () => void): Promise<void> {
  let stderrBytes = 0;
  let stderrTruncated = false;
  const failure = (stage: BrowserCdpHostFailureStage, code: BrowserCdpHostFailureCode) => new BrowserCdpHostError(
    stage,
    code,
    { stderrBytes, stderrTruncated },
  );
  assertCurrent();
  const child = spawn(process.execPath, [launcher], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      AGENTLAS_CDP_PROFILE: browserCdpProfilePath(),
      AGENTLAS_CDP_PORT: String(browserCdpPort()),
      AGENTLAS_CDP_HEADLESS: options.headed ? "0" : process.env.AGENTLAS_CDP_HEADLESS ?? "1",
      // This short-lived bootstrap must leave the host alive for the Electron
      // process to attest and adopt it after the MCP child exits. AUTO_STOP=1
      // schedules the child's idle reaper when its temporary lease is released,
      // racing the ownership check and deleting the owner marker before adopt.
      AGENTLAS_CDP_AUTO_STOP: "0",
      // The bootstrap owns no live-view lease. Rebind the exact browser to the
      // Electron host below before closing this short-lived MCP client.
      AGENTLAS_CDP_SKIP_GUARDIAN: "1",
    },
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });
  const childDrain = createOwnedChildDrain(child);
  let settled = false;
  let outputBuffer = "";
  const pending = new Map<number, { resolve: (message: BrowserCdpLauncherMessage) => void; reject: (error: Error) => void }>();
  const rejectPending = (error: Error) => {
    for (const waiter of pending.values()) waiter.reject(error);
    pending.clear();
  };
  const onOutput = (chunk: Buffer | string) => {
    outputBuffer += String(chunk);
    let newline = outputBuffer.indexOf("\n");
    while (newline >= 0) {
      const line = outputBuffer.slice(0, newline).trim();
      outputBuffer = outputBuffer.slice(newline + 1);
      newline = outputBuffer.indexOf("\n");
      if (!line) continue;
      let message: BrowserCdpLauncherMessage;
      try { message = JSON.parse(line) as BrowserCdpLauncherMessage; } catch { continue; }
      const id = Number(message.id);
      if (!Number.isInteger(id)) continue;
      const waiter = pending.get(id);
      if (!waiter) continue;
      pending.delete(id);
      waiter.resolve(message);
    }
  };
  const onReadFailure = () => {
    rejectPending(failure("launcher", "unknown"));
    void childDrain.stop();
  };
  child.stdout?.on("error", onReadFailure);
  child.stderr?.on("error", onReadFailure);
  child.stdin?.on("error", onReadFailure);
  child.stdout?.on("data", onOutput);
  child.stderr?.on("data", (chunk: Buffer | string) => {
    const bytes = Buffer.byteLength(chunk);
    const nextBytes = stderrBytes + bytes;
    stderrTruncated ||= nextBytes > BROWSER_CDP_BOOTSTRAP_STDERR_LIMIT;
    stderrBytes = Math.min(BROWSER_CDP_BOOTSTRAP_STDERR_LIMIT, nextBytes);
  });
  child.once("error", () => rejectPending(failure("launcher", "launcher-spawn-failed")));
  child.once("exit", (code, signal) => {
    if (!settled) rejectPending(failure("launcher", "launcher-exited"));
  });

  const response = (id: number, stage: BrowserCdpHostFailureStage): Promise<BrowserCdpLauncherMessage> => new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(failure(stage, "launcher-timeout"));
    }, browserCdpHostEnsureTimeoutMs());
    pending.set(id, {
      resolve: (message) => { clearTimeout(timer); resolve(message); },
      reject: (error) => { clearTimeout(timer); reject(error); },
    });
  });
  const send = (message: Record<string, unknown>, stage: BrowserCdpHostFailureStage): void => {
    assertCurrent();
    if (!child.stdin || child.stdin.destroyed || child.stdin.writableEnded) {
      throw failure(stage, "launcher-stdin-closed");
    }
    child.stdin.write(`${JSON.stringify(message)}\n`);
  };
  const close = async (): Promise<void> => {
    settled = true;
    rejectPending(new Error("browser-bootstrap-closed"));
    try { child.stdin?.end(); } catch { /* already closed */ }
    // TERM asks the launcher to close its own writer child. Forcing the parent
    // dead could orphan that child, so retain this flight until actual close.
    await childDrain.stop({ graceMs: 2_000 });
  };

  try {
    send({ jsonrpc: "2.0", id: 1, method: "initialize", params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "agentlas-live-view-bootstrap", version: "1" },
    } }, "initialize");
    const initialized = await response(1, "initialize");
    if (initialized.error) throw failure("initialize", "launcher-initialize-failed");
    send({ jsonrpc: "2.0", method: "notifications/initialized", params: {} }, "initialize");
    send({ jsonrpc: "2.0", id: 2, method: "tools/call", params: {
      name: "browser_tabs",
      arguments: { action: "list" },
    } }, "browser-call");
    const listed = await response(2, "browser-call");
    if (listed.error || listed.result?.isError === true) throw failure("browser-call", "launcher-browser-call-failed");
  } finally {
    await close();
    child.stdout?.removeListener("data", onOutput);
  }
}

async function ensureBrowserCdpHostOnce(options: { headed?: boolean }, assertCurrent: () => void): Promise<BrowserCdpHostEnsureResult> {
  assertCurrent();
  try { ensureBrowserCdpProfilePrivate(); }
  catch { throw new BrowserCdpHostError("profile", "profile-unavailable"); }
  const ready = await browserCdpPortReady();
  assertCurrent();
  if (ready) {
    const ownership = await reconcileBrowserCdpOwnerWithRetry();
    assertCurrent();
    if (ownership.state !== "owned" || !ownership.pid) {
      throw new BrowserCdpHostError("existing-host", "ownership-unverified");
    }
    if (!scheduleBrowserCdpGuardian(ownership.pid)) throw new BrowserCdpHostError("guardian", "guardian-unavailable");
    return { started: false, pid: ownership.pid };
  }

  let launcher = "";
  assertCurrent();
  try { launcher = ensureBrowserCdpLauncherReady(); }
  catch (error) {
    if (error instanceof BrowserCdpHostError) throw error;
    throw new BrowserCdpHostError("launcher", "launcher-materialize-failed");
  }
  try { await invokeBrowserTabsListThroughLauncher(launcher, options, assertCurrent); }
  catch (error) {
    if (error instanceof BrowserCdpHostError) throw error;
    throw new BrowserCdpHostError("launcher", "unknown");
  }
  if (!(await browserCdpPortReady())) throw new BrowserCdpHostError("port-check", "host-not-ready");
  assertCurrent();
  const ownership = await reconcileBrowserCdpOwnerWithRetry({ attempts: 6, delayMs: 100 });
  assertCurrent();
  if (ownership.state !== "owned" || !ownership.pid) {
    throw new BrowserCdpHostError("ownership", "ownership-unverified");
  }
  if (!scheduleBrowserCdpGuardian(ownership.pid)) throw new BrowserCdpHostError("guardian", "guardian-unavailable");
  return { started: true, pid: ownership.pid };
}

/** Ensure the exact Agentlas browser host exists without opening a login window. */
export function ensureBrowserCdpHost(options: BrowserCdpHostEnsureOptions = {}): Promise<BrowserCdpHostEnsureResult> {
  try { assertBrowserCdpCloseCurrent(options.control); }
  catch (error) { return Promise.reject(error); }
  const participant = { control: options.control };
  if (browserCdpHostEnsureFlight) {
    browserCdpHostEnsureFlight.participants.add(participant);
    return browserCdpHostEnsureFlight.promise;
  }
  const participants = new Set([participant]);
  // Publish the flight before its first mutation so a synchronous join cannot
  // start another host. No borrower owns another participant's lifetime.
  const promise = Promise.resolve().then(() => ensureBrowserCdpHostOnce(
    options,
    () => assertBrowserCdpHostEnsureCurrent(participants),
  ));
  const flight: BrowserCdpHostEnsureFlight = { promise, participants };
  browserCdpHostEnsureFlight = flight;
  const release = () => {
    participants.clear();
    if (browserCdpHostEnsureFlight === flight) browserCdpHostEnsureFlight = null;
  };
  void promise.then(release, release);
  return promise;
}

/**
 * Fallback ladder rung 5 (computer use on OUR Chrome): computer use needs a real window, and the dedicated
 * Chrome is headless by default. Decision (2026-09-29): at rung 5 only, the owned dedicated Chrome is relaunched
 * visible (headed, on screen: an off-screen window cannot be seen or clicked by screen-coordinate computer use).
 * It is relaunched only when no other client holds it (at most the failing run's own lease); a browser that is
 * not ours is never touched. The next idle relaunch is headless again.
 */
export async function ensureBrowserCdpHostHeaded(input: {
  processes?: () => Promise<BrowserCdpProcessSnapshot[]>;
  close?: (maxLiveLeases: number) => Promise<BrowserCdpIdleCloseResult>;
  ensure?: (options: { headed?: boolean }) => Promise<BrowserCdpHostEnsureResult>;
  ownership?: () => Promise<BrowserCdpOwnership>;
  portReady?: () => Promise<boolean>;
} = {}): Promise<{ ok: true; pid: number; relaunched: boolean } | { ok: false; reason: "not-owned" | "shared-headless" | "relaunch-failed" }> {
  const portReady = input.portReady ?? browserCdpPortReady;
  const ownership = input.ownership ?? (() => reconcileBrowserCdpOwnerWithRetry());
  const processes = input.processes ?? (() => inspectBrowserCdpProcesses());
  const ensure = input.ensure ?? ((options) => ensureBrowserCdpHost(options));
  const close = input.close ?? ((max) => closeBrowserCdpIfIdle(max));
  if (await portReady()) {
    const owned = await ownership();
    if (owned.state !== "owned" || !owned.pid) return { ok: false, reason: "not-owned" };
    const row = (await processes().catch(() => [] as BrowserCdpProcessSnapshot[])).find((entry) => entry.pid === owned.pid);
    if (row && !/--headless\b/.test(row.commandLine)) {
      return { ok: true, pid: owned.pid, relaunched: false };
    }
    const closed = await close(1);
    if (!closed.closed) return { ok: false, reason: closed.reason === "active-leases" ? "shared-headless" : "relaunch-failed" };
  }
  try {
    const host = await ensure({ headed: true });
    return { ok: true, pid: host.pid, relaunched: true };
  } catch { return { ok: false, reason: "relaunch-failed" }; }
}

/**
 * Materialized launcher and regression tests share one classifier source so
 * approval behavior cannot drift between the shipped script and its tests.
 */
export const BROWSER_APPROVAL_CLASSIFIER_SOURCE = String.raw`
// Typed effect contract (owner rule 2026-10-13: the host does not decide meaning from words; native-harness notyet NH25).
// An approval class comes only from
//   1. the effect the model declares for a browser_click (its semantic judgment of what the click does),
//   2. the tool's own semantics (a submit key, type with submit, accepting a dialog, running page code), and
//   3. page STRUCTURE read from the target element just before the action: the HTML form method and the W3C autofill
//      tokens (cc-*) of the field or of the form a submit control belongs to.
// Never from a label, an element description, a URL or any page words: a "Pay now" label neither raises nor lowers.
// Declared effects:
//   none     - UI only (tab, filter, menu, expand, open a composer, choose a file); nothing leaves the page's draft state
//   like / follow / repost - reversible social engagement; receipted by the post-click state check, not gated
//   reply / message (class send), post (class publish), send / publish / delete / payment - the click finalizes that effect
// The same tokens feed shared/automation-activity.ts, so the approval class and the run digest agree.
// A click with no valid effect is never trusted as harmless: approvalFor() requires approval for it. Structure can only
// RAISE a declared class (a submit control of a POST form is at least send; of a form with card fields, payment); an
// unreadable structure is neutral.
const SUBMIT_KEY_RE = /(?:^|[+\s])(enter|return|numpadenter)(?:$|[+\s])/i;
const CLICK_EFFECT_CLASS = { none: null, like: null, follow: null, repost: null, reply: 'send', message: 'send', post: 'publish', send: 'send', publish: 'publish', delete: 'delete', payment: 'payment' };
const CLICK_ENGAGE_EFFECTS = { like: true, follow: true, repost: true };
const CLASS_RANK = { send: 1, publish: 2, delete: 3, payment: 4 };
function declaredClickEffect(args) {
  const raw = args && typeof args === 'object' && typeof args.effect === 'string' ? args.effect.trim().toLowerCase() : '';
  return Object.prototype.hasOwnProperty.call(CLICK_EFFECT_CLASS, raw) ? raw : null;
}
function higherApprovalClass(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return (CLASS_RANK[b] || 0) > (CLASS_RANK[a] || 0) ? b : a;
}

// Page-side probe (run through browser_evaluate on the action's target, or on the focused element for a key press).
// Returns typed DOM facts only; the classifier never sees the element's text.
const ACTION_STRUCTURE_PROBE = "(el) => { el = el || document.activeElement; if (!el || !el.getAttribute) return { found: false };"
  + " const card = (n) => !!(n && n.getAttribute && String(n.getAttribute('autocomplete') || '').toLowerCase().split(' ').some((t) => t.indexOf('cc-') === 0));"
  + " const form = el.form || (el.closest ? el.closest('form') : null); const tag = String(el.tagName || '').toLowerCase(); const type = String(el.getAttribute('type') || '').toLowerCase();"
  + " const submitControl = (tag === 'button' && !!form && (type === '' || type === 'submit')) || (tag === 'input' && (type === 'submit' || type === 'image'));"
  + " return { found: true, submitControl, formMethod: form ? String(form.getAttribute('method') || 'get').toLowerCase() : null,"
  + " paymentField: card(el), paymentForm: !!form && Array.prototype.some.call(form.elements || [], card) }; }";

function actionStructureTargets(name, args) {
  const input = args && typeof args === 'object' ? args : {};
  if (name === 'browser_click') return CLICK_EFFECT_CLASS[declaredClickEffect(input)] === 'payment' ? [] : [typeof input.target === 'string' ? input.target : null];
  if (name === 'browser_type' || name === 'browser_fill') return [typeof input.target === 'string' ? input.target : null];
  if (name === 'browser_press_key') return SUBMIT_KEY_RE.test(String(input.key || '')) ? [''] : [];
  if (name === 'browser_fill_form' && Array.isArray(input.fields)) {
    return input.fields.slice(0, 12).map((field) => field && typeof (field.target || field.ref) === 'string' ? (field.target || field.ref) : null);
  }
  return [];
}

// Merge per-target probe results (fill_form probes each field).
function mergeActionStructure(results) {
  const found = (results || []).filter((row) => row && row.found === true);
  if (!found.length) return null;
  return {
    found: true,
    submitControl: found.some((row) => row.submitControl === true),
    formMethod: found.map((row) => row.formMethod).find((method) => typeof method === 'string') || null,
    paymentField: found.some((row) => row.paymentField === true),
    paymentForm: found.some((row) => row.paymentForm === true),
  };
}

function structuralClass(name, structure, submitting) {
  if (!structure || structure.found !== true) return null;
  if (name === 'browser_type' || name === 'browser_fill' || name === 'browser_fill_form') {
    if (structure.paymentField) return 'payment';
    if (!submitting) return null;
  }
  if (structure.submitControl || submitting) {
    if (structure.paymentForm || structure.paymentField) return 'payment';
    if (structure.formMethod === 'post') return 'send';
  }
  return null;
}

function classifyAction(name, args, currentUrl = '', structure = null) {
  const input = args && typeof args === 'object' ? args : {};
  // Playwright MCP exposes page-scoped JavaScript as browser_evaluate and
  // process-scoped JavaScript as browser_run_code_unsafe. Both execute
  // caller-supplied code and both must cross the same explicit checkpoint.
  if (name === 'browser_evaluate' || name === 'browser_run_code' || name === 'browser_run_code_unsafe') return 'unsafe-code';

  const submitByType = name === 'browser_type' && input.submit === true;
  const submitByKey = name === 'browser_press_key' && SUBMIT_KEY_RE.test(String(input.key || ''));
  if (submitByType || submitByKey) return higherApprovalClass('send', structuralClass(name, structure, true));
  if (name === 'browser_handle_dialog' && input.accept === true) return 'send';
  // Filling a card field is gated before the secret reaches the page; other filling stays approval-free until a submit.
  if (name === 'browser_type' || name === 'browser_fill' || name === 'browser_fill_form') return structuralClass(name, structure, false);
  // Navigation and staging a file are not effects; the finalizing click or submit is gated on its own.
  if (name === 'browser_navigate' || name === 'browser_navigate_back' || name === 'browser_file_upload') return null;
  if (name === 'browser_click') {
    return higherApprovalClass(CLICK_EFFECT_CLASS[declaredClickEffect(input)] || null, structuralClass(name, structure, false));
  }
  return null;
}

// The gate's question. classifyAction() is the class the call is KNOWN to have (typed effect raised by structure);
// a click that declared no valid effect is not known to be harmless, so it needs approval too.
function approvalFor(name, args, currentUrl = '', structure = null) {
  const classified = classifyAction(name, args, currentUrl, structure);
  if (classified) return classified;
  if (name === 'browser_click' && !declaredClickEffect(args)) return 'send';
  return null;
}
`;

/**
 * Companion to the approval classifier: one-click social engagement (follow, like, repost) — an
 * outward effect for growth goals that the approval gate deliberately does not gate (a like must
 * not open an approval sheet). It reads the click's declared effect (the classifier's typed
 * contract) and never changes classifyAction's answer.
 *
 * Intent alone is not an effect: the launcher stamps the clicked element, reads its
 * accessibility state (aria-pressed/checked, aria-label, descendant labels, visible text) before
 * and after the click, and reports the engagement only when that state actually changed
 * (Follow → Following, aria-pressed false → true, 좋아요 → 좋아요 취소). Measured 2026-09-24:
 * the automation ledger keeps no tool results for codex runs, so the launcher is the only place
 * that can see the post-click state.
 */
export const BROWSER_SOCIAL_ENGAGE_SOURCE = String.raw`
function socialEngageIntent(name, args) {
  if (name !== 'browser_click') return null;
  // The declared effect is the model's judgment (like / follow / repost); the post-click state check decides whether it
  // happened. No label words: they neither start nor stop a receipt (native-harness notyet NH25).
  const declared = declaredClickEffect(args);
  return declared && Object.prototype.hasOwnProperty.call(CLICK_ENGAGE_EFFECTS, declared) ? declared : null;
}

const ENGAGE_STATE_BODY = "const labels = Array.from(el.querySelectorAll('[aria-label]')).slice(0, 4).map((n) => n.getAttribute('aria-label')).join('|');"
  + "return { found: true, pressed: el.getAttribute('aria-pressed'), checked: el.getAttribute('aria-checked'), label: el.getAttribute('aria-label'), inner: labels, text: String(el.innerText || el.textContent || '').trim().slice(0, 80) };";

function engageStampFunction(nonce) {
  return '(el) => { el.setAttribute("data-agentlas-engage", ' + JSON.stringify(nonce) + '); ' + ENGAGE_STATE_BODY + ' }';
}

function engageReadFunction(nonce) {
  return '() => { const el = document.querySelector(\'[data-agentlas-engage=' + JSON.stringify(nonce) + ']\'); if (!el) return { found: false }; el.removeAttribute("data-agentlas-engage"); ' + ENGAGE_STATE_BODY + ' }';
}

/** Parse browser_evaluate's "### Result" block. */
function engageStateFromResult(reply) {
  const content = reply && reply.result && !reply.result.isError && Array.isArray(reply.result.content) ? reply.result.content : null;
  if (!content) return null;
  const text = content.filter((item) => item && item.type === 'text').map((item) => String(item.text || '')).join('\n');
  const at = text.indexOf('### Result');
  const body = (at >= 0 ? text.slice(at + 10) : text).split('\n### ')[0].trim();
  try {
    const value = JSON.parse(body);
    return value && typeof value === 'object' && value.found === true ? value : null;
  } catch (e) { return null; }
}

function socialEngageChanged(before, after) {
  if (!before || !after || before.found !== true || after.found !== true) return false;
  return ['pressed', 'checked', 'label', 'inner', 'text'].some((key) => (before[key] ?? null) !== (after[key] ?? null));
}
`;

/** CDP 현재 페이지와 명시적 navigate 목적지 중 승인 사이트로 쓸 권위 URL을 고르는 순수 헬퍼. */
export const BROWSER_APPROVAL_CONTEXT_SOURCE = String.raw`
function extractCdpPageUrl(pages) {
  if (!Array.isArray(pages)) return '';
  const candidates = pages.filter((page) => page && page.type === 'page' && typeof page.url === 'string');
  const active = candidates.find((page) => !/^(?:about:blank|chrome:\/\/newtab\/?|devtools:)/i.test(page.url));
  return String((active || candidates[0] || {}).url || '');
}

function approvalContextUrl(name, args, observedUrl) {
  const input = args && typeof args === 'object' ? args : {};
  if (name === 'browser_navigate' && typeof input.url === 'string' && input.url.trim()) return input.url.trim();
  return typeof observedUrl === 'string' ? observedUrl.trim() : '';
}
`;

/**
 * ★browser_find 는 "보이는 글자"를 찾는 도구다 — 스냅샷 ref(e826)는 이미 찾은 결과다.
 *
 * 실측(Threads 자동화 f7a61706, 2026-09-23 16:00Z): agy 가 스냅샷에서 얻은 ref 를 browser_find 의
 * text 로 다시 넣었다(e826·e833·e839·e845·e851). 페이지 글자에 "e826"은 없으므로 매번 빈 결과였고,
 * 모델은 같은 프로필을 다시 열어 처음부터 되풀이했다. 상위 Playwright MCP 설명엔 이 구분이 없다.
 * 설명(tools/list)에 한 줄을 붙이고, ref 모양의 text/regex 는 보내지 않고 바로 길을 알려 준다.
 */
/*
 * Upload with no chooser open (production 2026-09-28 16:08Z and the Studio upload at 12:57Z: Playwright's
 * browser_file_upload refuses unless a file-chooser modal is open, and the agent had not clicked one).
 * When browser_file_upload comes back as an error, the files are set directly on the page's file input
 * (Playwright setInputFiles → CDP DOM.setFileInputFiles): the input the agent last clicked (the ref itself, a
 * label's control, its only contained input, or its explicit aria-controls target), else the page's only
 * file input. Shared ancestors do not establish an association. Ambiguous candidates are never guessed.
 * Paths are the staged copies
 * the upload-root check already approved. Idea: ego-lite (MIT) driver/files.ts + page-input.ts and paseo
 * (Apache-2.0) service.ts — resolve the input, then DOM.setFileInputFiles; reimplemented, no code copied.
 */
export const BROWSER_UPLOAD_FALLBACK_SOURCE = String.raw`
function uploadFallbackCode(paths, ref) {
  const safeRef = typeof ref === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(ref) ? ref : '';
  return 'async (page) => {\n'
    + '  const paths = ' + JSON.stringify(paths) + ';\n'
    + '  const ref = ' + JSON.stringify(safeRef) + ';\n'
    + '  if (ref) {\n'
    + '    try {\n'
    + '      const handle = await page.locator("aria-ref=" + ref).evaluateHandle((node) => {\n'
    + '        const isFile = (n) => n instanceof HTMLInputElement && n.type === "file";\n'
    + '        if (isFile(node)) return node;\n'
    + '        const label = node.closest && node.closest("label");\n'
    + '        if (label instanceof HTMLLabelElement && isFile(label.control)) return label.control;\n'
    + '        const candidates = new Set();\n'
    + '        for (const id of (node.getAttribute && node.getAttribute("aria-controls") || "").split(/\\s+/).filter(Boolean)) { const target = node.ownerDocument.getElementById(id); if (isFile(target)) candidates.add(target); }\n'
    + '        for (const input of node.querySelectorAll ? node.querySelectorAll("input[type=file]") : []) candidates.add(input);\n'
    + '        if (candidates.size === 1) return candidates.values().next().value;\n'
    + '        return null; }, undefined, { timeout: 3000 });\n'
    + '      const element = handle.asElement();\n'
    + '      if (element) { await element.setInputFiles(paths, { timeout: 5000 }); return { ok: true, via: "ref" }; }\n'
    + '    } catch (e) { /* fall through to the page-wide input */ }\n'
    + '  }\n'
    + '  const inputs = page.locator("input[type=file]");\n'
    + '  const count = await inputs.count();\n'
    + '  if (count !== 1) return { ok: false, reason: count === 0 ? "no-file-input" : "ambiguous-file-inputs", count };\n'
    + '  await inputs.first().setInputFiles(paths, { timeout: 5000 });\n'
    + '  return { ok: true, via: "only-file-input" };\n'
    + '}';
}
function uploadFallbackVerdict(reply) {
  const text = reply && reply.result && Array.isArray(reply.result.content)
    ? reply.result.content.map((item) => item && typeof item.text === 'string' ? item.text : '').join('\n') : '';
  if (!reply || reply.error || (reply.result && reply.result.isError)) return { ok: false, reason: 'run-code-failed' };
  const match = /\{[^{}]*"ok"\s*:\s*(true|false)[^{}]*\}/.exec(text);
  if (!match) return { ok: false, reason: 'no-verdict' };
  try { return JSON.parse(match[0]); } catch (e) { return { ok: false, reason: 'no-verdict' }; }
}
/** Returns a replacement result for a failed browser_file_upload, or null to keep the original error. */
async function uploadWithoutChooser(reply, args, lastClickRef, callChildWithin) {
  if (!reply || !(reply.error || (reply.result && reply.result.isError))) return null;
  const paths = args && Array.isArray(args.paths) ? args.paths.filter((p) => typeof p === 'string' && p) : [];
  if (!paths.length) return null;
  const verdict = uploadFallbackVerdict(await callChildWithin('browser_run_code_unsafe', { code: uploadFallbackCode(paths, lastClickRef) }, 15000));
  if (verdict.ok) {
    return { content: [{ type: 'text', text: 'Uploaded ' + paths.length + ' file(s) directly to the page\'s file input (' + verdict.via + '); no file chooser was open.' }],
      _meta: { agentlasUpload: { via: verdict.via, files: paths.length } } };
  }
  return { content: [{ type: 'text', text: 'No file chooser was open and the direct upload did not apply (' + verdict.reason + (verdict.count ? ', ' + verdict.count + ' file inputs' : '')
    + '). Click the upload control first (browser_click), then call browser_file_upload again.' }], isError: true,
    _meta: { agentlasFailureCode: 'browser_upload_' + String(verdict.reason).replace(/[^a-z-]/g, '') } };
}
`;

/*
 * browser_wait_for {text} waits for the FIRST element in page order whose text matches (Playwright's getByText(text).first()) to become
 * visible. A page that holds the same words twice, the first inside a hidden template or collapsed panel ("Total", "Published" on YouTube
 * Studio), never satisfies it though the words are on screen: 23 of 53 browser_wait_for failures in 30 days read "locator resolved to
 * hidden". The intent is "until this text is visible", so after exactly that failure the wait is repeated once against the visible
 * matches only. A text that is absent, or visible nowhere, still times out as before.
 */
export const BROWSER_WAIT_FALLBACK_SOURCE = String.raw`
function waitedOnHiddenFirstMatch(reply) {
  if (!reply || reply.error || !(reply.result && reply.result.isError) || !Array.isArray(reply.result.content)) return false;
  const text = reply.result.content.map((item) => item && typeof item.text === 'string' ? item.text : '').join('\n');
  return /waiting for getByText\([\s\S]*?\)\.first\(\) to be visible/.test(text) && /locator resolved to hidden/.test(text);
}
function waitForVisibleCode(text, timeoutMs) {
  const ms = Math.max(1000, Math.min(30000, Number(timeoutMs) || 15000));
  return 'async (page) => {\n'
    + '  const text = ' + JSON.stringify(String(text)) + ';\n'
    + '  try { await page.getByText(text).filter({ visible: true }).first().waitFor({ state: "visible", timeout: ' + ms + ' }); return { ok: true }; }\n'
    + '  catch (e) { return { ok: false }; }\n'
    + '}';
}
/** Returns a replacement result for a browser_wait_for that timed out on a hidden first match, or null to keep the original error. */
async function waitForVisibleMatch(reply, args, callChildWithin) {
  if (!waitedOnHiddenFirstMatch(reply) || !args || typeof args.text !== 'string' || !args.text || args.textGone) return null;
  const answer = await callChildWithin('browser_run_code_unsafe', { code: waitForVisibleCode(args.text, 15000) }, 20000);
  const text = answer && answer.result && Array.isArray(answer.result.content)
    ? answer.result.content.map((item) => item && typeof item.text === 'string' ? item.text : '').join('\n') : '';
  if (!answer || answer.error || (answer.result && answer.result.isError) || !/"ok"\s*:\s*true/.test(text)) return null;
  return { content: [{ type: 'text', text: 'Waited for ' + args.text + ' (a visible match appeared; an earlier match in the page source is hidden). Take a browser_snapshot to read the page.' }],
    _meta: { agentlasWaitFor: { via: 'visible-match' } } };
}
`;


/*
 * A page the run made itself, seen the way a person sees it. Two everyday checks had no plain tool (2026-12-25, one report page: 20 s on an
 * unanswered script card, about 30 s of ways around it, 9 s for a hand-made server; the same task elsewhere took none of it):
 *   - light and dark mode: browser_resize takes `colorScheme`. The host runs its own fixed line for it; the caller gives one of three words and
 *     no code, so there is nothing to approve. Scripts of the caller keep their card.
 *   - the file:// address of a page inside the run's own folders (the upload roots): the library refuses every file: address, so the page is
 *     shown from this process, on 127.0.0.1 only, under a random path. Only the kinds of file a page is made of are given out, never a hidden
 *     one and never one outside that folder; any other file: address is refused as before.
 */
export const BROWSER_OWN_PAGE_SOURCE = String.raw`
const RESIZE_COLOR_SCHEMES = { light: 'light', dark: 'dark', system: null };
const BROWSER_RESIZE_SCHEME_GUIDANCE = ' colorScheme shows the page in light or dark mode.';
const BROWSER_NAVIGATE_FILE_GUIDANCE = ' A page file in the working folder opens by its file:// address.';
function withColorSchemeSchema(tool) {
  if (!tool.inputSchema || typeof tool.inputSchema !== 'object') return;
  tool.inputSchema = { ...tool.inputSchema, properties: { ...(tool.inputSchema.properties || {}),
    colorScheme: { type: 'string', enum: Object.keys(RESIZE_COLOR_SCHEMES) } } };
}
/** null: the call asks for no scheme. Otherwise the arguments without it, and the fixed line that sets it (code null: not one of the words). */
function resizeColorScheme(name, args) {
  if (name !== 'browser_resize' || !args || typeof args !== 'object' || args.colorScheme === undefined) return null;
  const { colorScheme, ...rest } = args;
  return { args: rest, code: Object.prototype.hasOwnProperty.call(RESIZE_COLOR_SCHEMES, colorScheme)
    ? 'async (page) => { await page.emulateMedia({ colorScheme: ' + JSON.stringify(RESIZE_COLOR_SCHEMES[colorScheme]) + ' }); return { ok: true }; }' : null };
}
const OWN_PAGE_TYPES = { '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.wasm': 'application/wasm', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.pdf': 'application/pdf' };
/** The real path of a page file inside root, or null. */
function ownPageFile(file, root, insideRoot) {
  let real; try { real = fs.realpathSync(file); if (!fs.statSync(real).isFile()) return null; } catch (e) { return null; }
  if (!insideRoot(real, root) || !OWN_PAGE_TYPES[path.extname(real).toLowerCase()]) return null;
  // Windows also knows a hidden folder by a short name (HIDDEN~1).
  return path.relative(root, real).split(path.sep).some((part) => part.startsWith('.') || (process.platform === 'win32' && /^[^.]{1,6}~\d+(?:\.|$)/.test(part))) ? null : real;
}
/** The app's shared run folder holds one folder for each conversation: a page is given its own conversation's files only. */
function ownPageRoot(file, root) {
  const parts = path.relative(root, file).split(path.sep);
  return path.basename(root) === 'agent-cwd' && parts.length > 1 ? path.join(root, parts[0]) : root;
}
function createOwnPages(roots, insideRoot) {
  const tokens = new Map(); let listening = null;
  const answer = (req, res) => {
    const refuse = (code) => { res.writeHead(code, { 'Content-Length': 0 }); res.end(); };
    if (req.method !== 'GET' && req.method !== 'HEAD') return refuse(405);
    if (req.headers.host !== '127.0.0.1:' + req.socket.localPort) return refuse(403);
    let parts; try { parts = String(req.url).split(/[?#]/)[0].split('/').slice(1).map(decodeURIComponent); } catch (e) { return refuse(400); }
    const root = [...tokens].find(([, token]) => token === parts[0])?.[0];
    if (!root || parts.length < 2 || parts.slice(1).some((part) => !part || part.startsWith('.') || (process.platform === 'win32' ? /[\\/\0:]/ : /[\\/\0]/).test(part))) return refuse(404);
    const file = ownPageFile(path.join(root, ...parts.slice(1)), root, insideRoot);
    if (!file) return refuse(404);
    // As for a file opened by hand: the page shows its styles, scripts, pictures and sound, but its scripts cannot read the folder's files as text.
    const use = req.headers['sec-fetch-dest'], type = path.extname(file).toLowerCase();
    if (use === 'empty' && type !== '.wasm') return refuse(403);
    if ((use === 'iframe' || use === 'frame' || use === 'object' || use === 'embed') && ['.js', '.mjs', '.css'].includes(type)) return refuse(403);
    const total = fs.statSync(file).size;
    // Video and sound are asked for in parts.
    const range = /^bytes=(\d+)-(\d*)$/.exec(String(req.headers.range || ''));
    const start = range ? Number(range[1]) : 0, end = range && range[2] ? Math.min(Number(range[2]), total - 1) : total - 1;
    if (range && (start >= total || end < start)) return refuse(416);
    res.writeHead(range ? 206 : 200, { 'Content-Type': OWN_PAGE_TYPES[path.extname(file).toLowerCase()], 'Content-Length': total ? end - start + 1 : 0,
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin', 'Accept-Ranges': 'bytes',
      ...(range ? { 'Content-Range': 'bytes ' + start + '-' + end + '/' + total } : {}) });
    if (req.method === 'HEAD' || !total) return res.end();
    const source = fs.createReadStream(file, { start, end }).on('error', () => res.destroy());
    // The browser often stops in the middle (video, a reload): the file is let go then too, or Windows could not replace it.
    res.on('close', () => source.destroy()); source.pipe(res);
  };
  /** The address that shows this file: page, or null when it is not one of the run's own pages. */
  return async (address) => {
    let url; try { url = new URL(address); } catch (e) { return null; }
    if (url.protocol !== 'file:') return null;
    let file; try { file = fileURLToPath(url.href.split(/[?#]/)[0]); } catch (e) { return null; }
    // Windows: only looking at a path on another computer signs this person in to it. Such a path is left alone unless the run works there.
    if (process.platform === 'win32' && /^[\\/]{2}/.test(file) && !roots.some((one) => insideRoot(file, one))) return null;
    try { file = fs.realpathSync(file); } catch (e) { return null; }
    const found = roots.filter((one) => insideRoot(file, one)).sort((a, b) => b.length - a.length)[0];
    if (!found || !ownPageFile(file, found, insideRoot)) return null;
    const root = ownPageRoot(file, found);
    listening ??= new Promise((resolve, reject) => {
      // A file that goes away while it is being given out ends that answer, not the browser tools.
      const server = http.createServer((req, res) => { try { answer(req, res); } catch (e) { res.destroy(); } }); server.unref();
      server.once('error', (error) => { listening = null; reject(error); });
      server.listen(0, '127.0.0.1', () => resolve(server.address().port));
    });
    const port = await listening;
    if (!tokens.has(root)) tokens.set(root, randomBytes(16).toString('hex'));
    return 'http://127.0.0.1:' + port + '/' + [tokens.get(root), ...path.relative(root, file).split(path.sep)].map(encodeURIComponent).join('/') + url.search + url.hash;
  };
}
`;

export const BROWSER_FIND_GUIDANCE_SOURCE = String.raw`
// Playwright refs are lowercase (e123, f1e2). "E2" (a spreadsheet cell) is page text.
const SNAPSHOT_REF_TEXT = /^\s*(?:\[?\s*[Rr][Ee][Ff]\s*[=:]\s*)?((?:f\d{1,4})?e\d{1,6})\s*\]?\s*$/;
function snapshotRefShapedQuery(args) {
  const input = args && typeof args === 'object' ? args : {};
  for (const key of ['text', 'regex']) {
    const value = input[key];
    if (typeof value !== 'string') continue;
    const bare = value.replace(/^\/(.*)\/[a-z]*$/i, '$1').replace(/^\^|\$$/g, '');
    const match = SNAPSHOT_REF_TEXT.exec(bare);
    if (match) return match[1];
  }
  return null;
}
// browser_find searches page text: text, or regex. A model that named the query pattern/query/search ({"pattern":"Filter"}, 3 of 3 in 14 days) said
// what it wanted; the word is the query, so it is read as text (or as regex when the key says so). Only a query key is renamed, nothing else.
const BROWSER_FIND_TEXT_ALIASES = ['pattern', 'query', 'search', 'q', 'term', 'keyword', 'phrase', 'string'];
const BROWSER_FIND_REGEX_ALIASES = ['regexp', 'regex_pattern', 'regexPattern'];
function browserFindQueryAlias(name, args) {
  if (name !== 'browser_find' || !args || typeof args !== 'object' || Array.isArray(args) || args.text || args.regex) return args;
  const rename = (aliases, to) => {
    for (const key of aliases) {
      if (typeof args[key] === 'string' && args[key].trim()) { const next = { ...args, [to]: args[key] }; delete next[key]; return next; }
    }
    return null;
  };
  return rename(BROWSER_FIND_TEXT_ALIASES, 'text') || rename(BROWSER_FIND_REGEX_ALIASES, 'regex') || args;
}
function browserFindArgumentFailure(name, args) {
  if (name !== 'browser_find') return null;
  // Preserve the bundled tool's argument contract before dispatch. A wrong
  // query key is an input error, not a failed native browser capability.
  const input = args && typeof args === 'object' ? args : {};
  const missing = !input.text && !input.regex;
  const ambiguous = input.text && input.regex;
  if (missing || ambiguous) return {
    content: [{ type: 'text', text: missing
      ? 'Provide either "text" or "regex" to search for. The tool call was not dispatched.'
      : 'Provide only one of "text" or "regex", not both. The tool call was not dispatched.' }],
    isError: true,
    _meta: {
      agentlasToolDispatch: 'not-dispatched',
      agentlasFailureCode: missing ? 'browser_find_query_required' : 'browser_find_query_ambiguous',
    },
  };
  const ref = snapshotRefShapedQuery(args);
  if (!ref) return null;
  return {
    content: [{ type: 'text', text: '"' + ref + '" is a snapshot ref, not text on the page, so browser_find cannot match it. ' +
      'A ref is already the element you found: act on it directly, e.g. browser_click {"target":"' + ref + '"}, ' +
      'browser_hover {"target":"' + ref + '"} or browser_type {"target":"' + ref + '", "text":"..."}. ' +
      'Use browser_find only with words that are visible on the page. The tool call was not dispatched.' }],
    isError: true,
    _meta: {
      agentlasToolDispatch: 'not-dispatched',
      agentlasFailureCode: 'browser_find_snapshot_ref_as_text',
    },
  };
}
const BROWSER_FIND_REF_GUIDANCE = ' Search only for words visible on the page. Snapshot refs such as e123 are not page text: pass a ref directly as "target" to browser_click / browser_hover / browser_type instead of searching for it.';
const BROWSER_SNAPSHOT_START_GUIDANCE = ' The dedicated Agentlas browser starts with no site open: if the page is about:blank, open the site your task names with browser_navigate first.';
const BROWSER_CLICK_EFFECT_DESCRIPTION = 'What this click does, declared by you: none (tab, filter, menu, expand, open a composer, pick a file; nothing is sent), like, follow, repost, or the effect this click finalizes: reply, message, post, send, publish, delete, payment. A click without a valid effect always asks the owner for approval.';
function withClickEffectSchema(tool) {
  const schema = tool && tool.inputSchema && typeof tool.inputSchema === 'object' ? tool.inputSchema : null;
  if (!schema) return;
  schema.properties = { ...(schema.properties || {}), effect: { type: 'string', enum: ['none', 'like', 'follow', 'repost', 'reply', 'post', 'message', 'send', 'publish', 'delete', 'payment'], description: BROWSER_CLICK_EFFECT_DESCRIPTION } };
  const required = Array.isArray(schema.required) ? schema.required : [];
  if (!required.includes('effect')) schema.required = [...required, 'effect'];
}
function stripClickEffect(name, args) {
  if (name !== 'browser_click' || !args || typeof args !== 'object' || !Object.prototype.hasOwnProperty.call(args, 'effect')) return args;
  const { effect: _declared, ...rest } = args;
  return rest;
}
function patchBrowserToolDescriptions(tools) {
  if (!Array.isArray(tools)) return tools;
  for (const tool of tools) {
    if (tool && tool.name === 'browser_click') withClickEffectSchema(tool);
    if (tool && tool.name === 'browser_resize') withColorSchemeSchema(tool);
    if (!tool || typeof tool.description !== 'string') continue;
    if (tool.name === 'browser_find' && !tool.description.includes('Snapshot refs such as e123')) tool.description += BROWSER_FIND_REF_GUIDANCE;
    if (tool.name === 'browser_snapshot' && !tool.description.includes('starts with no site open')) tool.description += BROWSER_SNAPSHOT_START_GUIDANCE;
    if (tool.name === 'browser_resize' && !tool.description.includes('colorScheme')) tool.description += BROWSER_RESIZE_SCHEME_GUIDANCE;
    if (tool.name === 'browser_navigate' && !tool.description.includes('file://')) tool.description += BROWSER_NAVIGATE_FILE_GUIDANCE;
  }
  return tools;
}
// The dedicated browser launches with --no-startup-window, so the first
// observation before any navigation is an empty about:blank page. Workers read
// that as "the account surface is blank" and held every step instead of
// opening the site. Say what the blank page means, in the result itself.
const BLANK_PAGE_URL_LINE = /^- Page URL: (?:about:blank|chrome:\/\/newtab\/?)\s*$/m;
const LOADED_PAGE_URL_LINE = /^- Page URL: (?!about:blank\s*$|chrome:\/\/newtab\/?\s*$)\S/m;
const BLANK_PAGE_GUIDANCE = 'Agentlas Browser note: no site is loaded yet. The dedicated browser opens on an empty about:blank page, so this blank page says nothing about the website, account or its state. Open the site your task names with browser_navigate (for example its profile or dashboard URL), then observe again before judging it.';
function withBlankPageGuidance(result) {
  if (!result || typeof result !== 'object' || result.isError || !Array.isArray(result.content)) return result;
  const text = result.content
    .filter((item) => item && item.type === 'text' && typeof item.text === 'string')
    .map((item) => item.text).join('\n');
  if (!BLANK_PAGE_URL_LINE.test(text) || LOADED_PAGE_URL_LINE.test(text) || text.includes('Agentlas Browser note: no site is loaded yet')) return result;
  return { ...result, content: [...result.content, { type: 'text', text: BLANK_PAGE_GUIDANCE }] };
}
`;

/**
 * Request lifecycle shared by the materialized stdio proxy and regression
 * tests. MCP clients can cancel a tools/call while the approval sheet is open;
 * the original action must never be forwarded after that cancellation.
 */
export const BROWSER_GATE_LIFECYCLE_SOURCE = String.raw`
function createGateLifecycle() {
  const pending = new Map();
  return {
    begin(requestId) {
      const previous = pending.get(requestId);
      if (previous) previous.abort();
      const controller = new AbortController();
      pending.set(requestId, controller);
      return controller;
    },
    settle(requestId, controller) {
      if (pending.get(requestId) !== controller) return false;
      pending.delete(requestId);
      return !controller.signal.aborted;
    },
    cancel(requestId) {
      const controller = pending.get(requestId);
      if (!controller) return false;
      pending.delete(requestId);
      controller.abort();
      return true;
    },
    cancelAll() {
      for (const controller of pending.values()) controller.abort();
      pending.clear();
    },
    size() { return pending.size; },
  };
}
function cancelledRequestId(message) {
  if (!message || message.method !== 'notifications/cancelled' || !message.params) return null;
  return message.params.requestId ?? null;
}
`;

/**
 * Dependency-free ownership attestation used by the materialized launcher.
 * Keep this behavior aligned with classifyBrowserCdpOwnership above: an exact
 * dedicated-profile listener may be adopted, while unknown listeners fail closed.
 */
export const BROWSER_CDP_OWNERSHIP_RUNTIME_SOURCE = String.raw`
const POWERSHELL_UTF8_OUTPUT = '[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)';
function canonicalProfile(value) {
  if (process.platform === 'win32') return path.win32.resolve(value).replace(/[\\/]+$/, '').toLowerCase();
  return path.resolve(value).replace(/\/+$/, '');
}
function commandFlag(commandLine, flag) {
  const marker = '--' + flag + '=';
  const escapedFlag = flag.replace(/[.*+?^\${}()|[\]\\]/g, '\\$&');
  const switchMatches = [...commandLine.matchAll(new RegExp('(?:^|\\s)--' + escapedFlag + '=', 'g'))];
  if (switchMatches.length !== 1) return null;
  const switchMatch = switchMatches[0];
  const markerOffset = switchMatch[0].lastIndexOf(marker);
  const rest = commandLine.slice(switchMatch.index + markerOffset + marker.length);
  if (rest.startsWith('"')) { const end = rest.indexOf('"', 1); return end >= 0 ? rest.slice(1, end) : null; }
  if (rest.startsWith("'")) { const end = rest.indexOf("'", 1); return end >= 0 ? rest.slice(1, end) : null; }
  const nextSwitch = rest.search(/\s+--[a-z0-9][a-z0-9-]*(?:=|\s|$)/i);
  const value = (nextSwitch >= 0 ? rest.slice(0, nextSwitch) : rest.split(/\s+/, 1)[0]).trim();
  return value || null;
}
function allowedExecutablePaths() {
  return [BROWSER_RUNTIME_EXE, ...LEGACY_BROWSER_EXES].filter(Boolean);
}
function processMatches(snapshot) {
  assertSafeProfile();
  if (!snapshot || !Number.isInteger(snapshot.pid) || snapshot.pid <= 0) return false;
  if (snapshot.loopbackOnly !== true) return false;
  const actualExecutable = canonicalProfile(snapshot.executable || '');
  const allowedExecutables = new Set();
  for (const candidate of allowedExecutablePaths()) {
    allowedExecutables.add(canonicalProfile(candidate));
    try { allowedExecutables.add(canonicalProfile(fs.realpathSync(candidate))); } catch (e) {}
  }
  const snapChromium = process.platform === 'linux' && /^\/snap\/chromium\/(?:current|\d+)\/usr\/lib\/chromium(?:-browser)?\/(?:chrome|chromium)$/.test(actualExecutable);
  if (!allowedExecutables.has(actualExecutable) && !snapChromium) return false;
  const commandProfile = commandFlag(snapshot.commandLine || '', 'user-data-dir');
  const commandPort = commandFlag(snapshot.commandLine || '', 'remote-debugging-port');
  return Boolean(
    commandProfile && commandPort && /^\d+$/.test(commandPort) &&
    canonicalProfile(commandProfile) === canonicalProfile(CDP_PROFILE) && Number(commandPort) === PORT
  );
}
function readOwner() {
  assertSafeProfile();
  try {
    const owner = JSON.parse(fs.readFileSync(OWNER_FILE, 'utf8'));
    if (!Number.isInteger(owner.pid) || owner.pid <= 0 || !Number.isInteger(owner.port) || typeof owner.profile !== 'string') return null;
    return owner;
  } catch (e) { return null; }
}
function writeOwner(pid) {
  assertSafeProfile();
  if (!Number.isInteger(pid) || pid <= 0) return;
  fs.mkdirSync(path.dirname(OWNER_FILE), { recursive: true });
  const temp = OWNER_FILE + '.' + process.pid + '.' + Date.now() + '.' + Math.random().toString(36).slice(2) + '.tmp';
  try {
    fs.writeFileSync(temp, JSON.stringify({ pid, port: PORT, profile: path.resolve(CDP_PROFILE) }), { encoding: 'utf8', mode: 0o600 });
    try { fs.chmodSync(temp, 0o600); } catch (e) {}
    fs.renameSync(temp, OWNER_FILE);
  } finally { try { fs.rmSync(temp, { force: true }); } catch (e) {} }
}
function ensurePrivateProfile() {
  assertSafeProfile();
  fs.mkdirSync(CDP_PROFILE, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(CDP_PROFILE, 0o700); } catch (e) {}
}
// A cold PowerShell + WMI query takes longer than 3 s on slow Windows machines (2026-10-24); ps/lsof keep 3 s.
function execFileText(executable, args, allowedExitCodes = [], timeoutMs = /(^|[\\/])powershell(\.exe)?$/i.test(executable) ? 20000 : 3000) {
  return new Promise((resolve, reject) => {
    execFile(executable, args, { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 1024 * 1024, windowsHide: true }, (error, stdout) => {
      if (error) {
        if (error.code === 'ENOENT' || error.killed) return reject(error);
        if (!allowedExitCodes.includes(Number(error.code))) return reject(error);
      }
      resolve(stdout || '');
    });
  });
}
function uniquePositivePids(values) {
  return [...new Set(values.filter((pid) => Number.isInteger(pid) && pid > 0))];
}
async function inspectDarwinProcesses() {
  // lsof walks every process; 3 s was too short while Chrome was starting its helpers.
  const listenerOutput = await execFileText('/usr/sbin/lsof', ['-nP', '-a', '-iTCP:' + PORT, '-sTCP:LISTEN', '-Fpn'], [1], 10000);
  const addressesByPid = new Map();
  let currentPid = null;
  for (const line of listenerOutput.split(/\r?\n/)) {
    if (/^p\d+$/.test(line)) { currentPid = Number(line.slice(1)); if (!addressesByPid.has(currentPid)) addressesByPid.set(currentPid, []); }
    else if (currentPid && line.startsWith('n')) addressesByPid.get(currentPid).push(line.slice(1));
  }
  const pids = uniquePositivePids([...addressesByPid.keys()]);
  const snapshots = [];
  for (const pid of pids) {
    const [commandLine, textFiles] = await Promise.all([
      execFileText('/bin/ps', ['-ww', '-p', String(pid), '-o', 'command=']),
      execFileText('/usr/sbin/lsof', ['-a', '-p', String(pid), '-d', 'txt', '-Fn']),
    ]);
    const executableLine = textFiles.split(/\r?\n/).find((line) => line.startsWith('n'));
    const addresses = addressesByPid.get(pid) || [];
    const loopbackOnly = addresses.length > 0 && addresses.every((address) => address === '127.0.0.1:' + PORT || address === '[::1]:' + PORT || address === '::1:' + PORT);
    snapshots.push({ pid, executable: executableLine ? executableLine.slice(1) : '', commandLine: commandLine.trim(), loopbackOnly });
  }
  return snapshots;
}
function linuxListenerInodes() {
  const wantedPort = PORT.toString(16).toUpperCase().padStart(4, '0');
  const inodes = new Map();
  for (const table of ['/proc/net/tcp', '/proc/net/tcp6']) {
    let source = ''; try { source = fs.readFileSync(table, 'utf8'); } catch (e) { continue; }
    for (const line of source.split(/\r?\n/).slice(1)) {
      const fields = line.trim().split(/\s+/);
      if (fields.length < 10 || fields[3] !== '0A') continue;
      const localPort = (fields[1] || '').split(':').pop().toUpperCase();
      if (localPort === wantedPort && fields[9]) {
        const host = (fields[1] || '').split(':')[0].toUpperCase();
        inodes.set(fields[9], host === '0100007F' || host === '00000000000000000000000001000000');
      }
    }
  }
  return inodes;
}
function linuxListenerPids() {
  const inodes = linuxListenerInodes();
  if (inodes.size === 0) return [];
  const pids = new Map();
  let entries = []; try { entries = fs.readdirSync('/proc'); } catch (e) { return []; }
  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) continue;
    const pid = Number(entry);
    try {
      if (typeof process.getuid === 'function' && fs.statSync('/proc/' + pid).uid !== process.getuid()) continue;
      for (const fd of fs.readdirSync('/proc/' + pid + '/fd')) {
        const target = fs.readlinkSync('/proc/' + pid + '/fd/' + fd);
        const match = /^socket:\[(\d+)\]$/.exec(target);
        if (match && inodes.has(match[1])) pids.set(pid, (pids.get(pid) ?? true) && inodes.get(match[1]) === true);
      }
    } catch (e) {}
  }
  return uniquePositivePids([...pids.keys()]).map((pid) => ({ pid, loopbackOnly: pids.get(pid) === true }));
}
async function inspectLinuxProcesses() {
  const snapshots = [];
  for (const entry of linuxListenerPids()) {
    try {
      snapshots.push({
        pid: entry.pid,
        executable: fs.readlinkSync('/proc/' + entry.pid + '/exe'),
        commandLine: fs.readFileSync('/proc/' + entry.pid + '/cmdline', 'utf8').split('\0').filter(Boolean).join(' '),
        loopbackOnly: entry.loopbackOnly,
      });
    } catch (e) {}
  }
  return snapshots;
}
async function inspectWindowsProcesses() {
  const script = [
    POWERSHELL_UTF8_OUTPUT,
    '$connections = @(Get-NetTCPConnection -State Listen -LocalPort ' + PORT + ' -ErrorAction Stop)',
    '$rows = @($connections | Group-Object OwningProcess | ForEach-Object { $pidValue = [int]$_.Name; $p = Get-CimInstance Win32_Process -Filter "ProcessId = $pidValue"; $addresses = @($_.Group | Select-Object -ExpandProperty LocalAddress -Unique); $nonLoopback = @($addresses | Where-Object { $_ -ne "127.0.0.1" -and $_ -ne "::1" }); if ($p) { [pscustomobject]@{ pid = [int]$p.ProcessId; executable = [string]$p.ExecutablePath; commandLine = [string]$p.CommandLine; loopbackOnly = [bool]($addresses.Count -gt 0 -and $nonLoopback.Count -eq 0) } } })',
    '$rows | ConvertTo-Json -Compress',
  ].join('; ');
  const stdout = await execFileText('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]);
  if (!stdout.trim()) return [];
  const parsed = JSON.parse(stdout);
  return (Array.isArray(parsed) ? parsed : [parsed]).filter((row) => Number.isInteger(row.pid));
}
async function inspectProcesses() {
  if (process.platform === 'darwin') return inspectDarwinProcesses();
  if (process.platform === 'linux') return inspectLinuxProcesses();
  if (process.platform === 'win32') return inspectWindowsProcesses();
  throw new Error('CDP listener ownership inspection is unsupported on ' + process.platform + '.');
}
function classifyOwnership(processes, marker) {
  if (processes.length === 0) return { state: 'absent', pid: null, reason: 'no-listener' };
  if (processes.length !== 1) return { state: 'foreign', pid: null, reason: 'ambiguous-listeners' };
  const listener = processes[0];
  if (!processMatches(listener)) return { state: 'foreign', pid: listener.pid, reason: 'listener-command-mismatch' };
  const markerMatches = Boolean(marker && marker.pid === listener.pid && marker.port === PORT && canonicalProfile(marker.profile) === canonicalProfile(CDP_PROFILE));
  return markerMatches
    ? { state: 'owned', pid: listener.pid, reason: 'listener-and-marker-match' }
    : { state: 'adoptable', pid: listener.pid, reason: 'verified-dedicated-listener' };
}
async function inspectOwnership() {
  try { return classifyOwnership(await inspectProcesses(), readOwner()); }
  catch (e) { return { state: 'unverifiable', pid: null, reason: e && e.message || String(e) }; }
}
async function reconcileOwner() {
  const before = await inspectOwnership();
  if (before.state !== 'adoptable' || !before.pid) return before;
  writeOwner(before.pid);
  const after = await inspectOwnership();
  if (after.state === 'owned' && after.pid === before.pid) return Object.assign({ adopted: true }, after);
  return Object.assign({}, after, { reason: 'adoption-race:' + after.reason });
}
let reconcileOwnerRetryFlight = null;
// A failed inspection is not evidence of a foreign listener. Soak 1.2.50 (11:06Z, 11:09Z):
// lsof failed right after our own Chrome launch ("unverifiable:Command failed: lsof ...
// -iTCP:9222"), the launcher killed the browser it had just started and the Threads nodes
// lost their browser. Give an unverifiable result a few paced re-inspections first.
const UNVERIFIABLE_REINSPECTIONS = 6;
const UNVERIFIABLE_REINSPECT_DELAY_MS = 750;
async function runReconcileOwnerWithRetry(attempts = 4, delayMs = 90) {
  let ownership = { state: 'unverifiable', pid: null, reason: 'not-inspected' };
  let reinspections = 0;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    ownership = await reconcileOwner();
    if (ownership.state === 'owned') return ownership;
    if (ownership.state === 'unverifiable' && reinspections < UNVERIFIABLE_REINSPECTIONS) {
      reinspections += 1;
      attempt -= 1;
      await new Promise((resolve) => setTimeout(resolve, UNVERIFIABLE_REINSPECT_DELAY_MS));
      continue;
    }
    if (attempt + 1 < attempts) await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  return ownership;
}
function reconcileOwnerWithRetry(attempts = 4, delayMs = 90) {
  if (reconcileOwnerRetryFlight) return reconcileOwnerRetryFlight;
  const flight = runReconcileOwnerWithRetry(attempts, delayMs);
  reconcileOwnerRetryFlight = flight;
  flight.then(
    () => { if (reconcileOwnerRetryFlight === flight) reconcileOwnerRetryFlight = null; },
    () => { if (reconcileOwnerRetryFlight === flight) reconcileOwnerRetryFlight = null; },
  );
  return flight;
}
`;

/**
 * Cross-process lease + idle reaper protocol used by the materialized launcher.
 * A directory lock makes the final lease check and Browser.close mutually exclusive
 * with a new launch. The protocol uses only Node built-ins and works on macOS,
 * Windows, and Linux.
 */
export const BROWSER_CDP_LIFECYCLE_RUNTIME_SOURCE = String.raw`
function processIsLive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { return error && error.code === 'EPERM'; }
}
function readActiveBackoff() {
  assertSafeProfile();
  try {
    const record = JSON.parse(fs.readFileSync(BACKOFF_FILE, 'utf8'));
    const until = Number(record.until);
    if (Number.isFinite(until) && until > Date.now()) return { until, reason: String(record.reason || 'resource-limit') };
    fs.rmSync(BACKOFF_FILE, { force: true });
  } catch (e) {}
  return null;
}
function writeBackoff(reason) {
  assertSafeProfile();
  const temp = BACKOFF_FILE + '.' + process.pid + '.tmp';
  try {
    fs.writeFileSync(temp, JSON.stringify({ until: Date.now() + BACKOFF_MS, reason }), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(temp, BACKOFF_FILE);
  } finally { try { fs.rmSync(temp, { force: true }); } catch (e) {} }
}
function clearStaleShutdownLock() {
  assertSafeProfile();
  if (!fs.existsSync(SHUTDOWN_LOCK)) return true;
  try {
    const record = JSON.parse(fs.readFileSync(path.join(SHUTDOWN_LOCK, 'owner.json'), 'utf8'));
    if (processIsLive(Number(record.pid))) return false;
  } catch (e) {
    try { if (Date.now() - fs.statSync(SHUTDOWN_LOCK).mtimeMs < 5000) return false; }
    catch (statError) {}
  }
  try { fs.rmSync(path.join(SHUTDOWN_LOCK, 'owner.json'), { force: true }); } catch (e) {}
  try { fs.rmdirSync(SHUTDOWN_LOCK); } catch (e) { return !fs.existsSync(SHUTDOWN_LOCK); }
  return true;
}
async function waitForShutdownLock(timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (fs.existsSync(SHUTDOWN_LOCK) && Date.now() < deadline) {
    if (clearStaleShutdownLock()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  if (fs.existsSync(SHUTDOWN_LOCK) && !clearStaleShutdownLock()) {
    throw new Error('Agentlas dedicated browser shutdown is still in progress.');
  }
}
function pruneLeases() {
  assertSafeProfile();
  let entries = [];
  try { entries = fs.readdirSync(LEASE_DIR); } catch (e) { return 0; }
  let live = 0;
  for (const entry of entries) {
    if (!entry.endsWith('.json')) continue;
    const file = path.join(LEASE_DIR, entry);
    try {
      const record = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (processIsLive(Number(record.pid))) { live += 1; continue; }
    } catch (e) {}
    try { fs.rmSync(file, { force: true }); } catch (e) {}
  }
  return live;
}
async function acquireLease(kind) {
  const backoff = readActiveBackoff();
  if (backoff) throw new Error('Agentlas browser is recovering from ' + backoff.reason + '; retry after ' + new Date(backoff.until).toISOString() + '.');
  ensurePrivateProfile();
  fs.mkdirSync(LEASE_DIR, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(LEASE_DIR, 0o700); } catch (e) {}
  const safeKind = String(kind || 'consumer').replace(/[^a-z0-9._-]/gi, '-').slice(0, 48) || 'consumer';
  let file = '';
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const token = process.pid + '-' + Date.now() + '-' + Math.random().toString(36).slice(2);
    file = path.join(LEASE_DIR, safeKind + '-' + token + '.json');
    try {
      fs.writeFileSync(file, JSON.stringify({ pid: process.pid, kind: safeKind, createdAt: Date.now() }), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      break;
    } catch (error) {
      if (!error || error.code !== 'EEXIST' || attempt === 7) throw error;
    }
  }
  try {
    await waitForShutdownLock();
  } catch (error) {
    try { fs.rmSync(file, { force: true }); } catch (e) {}
    throw error;
  }
  const liveCount = pruneLeases();
  if (liveCount > MAX_ACTIVE_TASKS) {
    try { fs.rmSync(file, { force: true }); } catch (e) {}
    throw new Error('Agentlas browser task limit reached (' + liveCount + '/' + MAX_ACTIVE_TASKS + ').');
  }
  return file;
}
function releaseLease(file) {
  assertSafeProfile();
  if (!file || path.dirname(path.resolve(file)) !== path.resolve(LEASE_DIR)) return;
  try {
    const record = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Number(record.pid) === process.pid) fs.rmSync(file, { force: true });
  } catch (e) {}
}
function scheduleIdleReaper() {
  if (process.env.AGENTLAS_CDP_AUTO_STOP !== '1' || process.env.AGENTLAS_CDP_DISABLE_REAPER === '1' || !process.argv[1]) return;
  try {
    const child = spawn(process.execPath, [process.argv[1], '--agentlas-cdp-reap'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '1' }),
    });
    child.unref();
  } catch (e) {}
}
function scheduleBrowserGuardian(browserPid) {
  if (process.env.AGENTLAS_CDP_SKIP_GUARDIAN === '1') return;
  if (!Number.isInteger(browserPid) || browserPid <= 0 || !process.argv[1]) return;
  try {
    const child = spawn(process.execPath, [process.argv[1], '--agentlas-cdp-guard', String(browserPid), String(process.pid)], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '1' }),
    });
    child.unref();
  } catch (e) {}
}
function idleDelayMs() {
  const configured = Number(process.env.AGENTLAS_CDP_IDLE_MS);
  if (!Number.isFinite(configured)) return 15000;
  return Math.max(0, Math.min(300000, Math.trunc(configured)));
}
function tryAcquireShutdownLock() {
  ensurePrivateProfile();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      fs.mkdirSync(SHUTDOWN_LOCK, { mode: 0o700 });
      fs.writeFileSync(path.join(SHUTDOWN_LOCK, 'owner.json'), JSON.stringify({ pid: process.pid, createdAt: Date.now() }), { encoding: 'utf8', mode: 0o600 });
      return true;
    } catch (error) {
      if (!error || error.code !== 'EEXIST' || !clearStaleShutdownLock()) return false;
    }
  }
  return false;
}
function releaseShutdownLock() {
  assertSafeProfile();
  try { fs.rmSync(path.join(SHUTDOWN_LOCK, 'owner.json'), { force: true }); } catch (e) {}
  try { fs.rmdirSync(SHUTDOWN_LOCK); } catch (e) {}
}
function clearStaleLaunchLock() {
  assertSafeProfile();
  if (!fs.existsSync(LAUNCH_LOCK)) return true;
  try {
    const record = JSON.parse(fs.readFileSync(path.join(LAUNCH_LOCK, 'owner.json'), 'utf8'));
    if (processIsLive(Number(record.pid))) return false;
  } catch (e) {
    try { if (Date.now() - fs.statSync(LAUNCH_LOCK).mtimeMs < 5000) return false; }
    catch (statError) {}
  }
  try { fs.rmSync(LAUNCH_LOCK, { recursive: true, force: true }); } catch (e) {}
  return !fs.existsSync(LAUNCH_LOCK);
}
async function acquireLaunchLock(timeoutMs = 15000) {
  assertSafeProfile();
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      fs.mkdirSync(LAUNCH_LOCK, { mode: 0o700 });
      fs.writeFileSync(path.join(LAUNCH_LOCK, 'owner.json'), JSON.stringify({ pid: process.pid, createdAt: Date.now() }), { encoding: 'utf8', mode: 0o600 });
      return;
    } catch (error) {
      if (!error || error.code !== 'EEXIST') throw error;
      if (clearStaleLaunchLock()) continue;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  throw new Error('Agentlas dedicated browser launch is still in progress.');
}
function releaseLaunchLock() {
  assertSafeProfile();
  try {
    const record = JSON.parse(fs.readFileSync(path.join(LAUNCH_LOCK, 'owner.json'), 'utf8'));
    if (Number(record.pid) !== process.pid) return;
  } catch (e) { return; }
  try { fs.rmSync(LAUNCH_LOCK, { recursive: true, force: true }); } catch (e) {}
}
function clearOwner(pid) {
  assertSafeProfile();
  try {
    const owner = JSON.parse(fs.readFileSync(OWNER_FILE, 'utf8'));
    if (Number(owner.pid) === pid) fs.rmSync(OWNER_FILE, { force: true });
  } catch (e) {}
}
function readBrowserWebSocketUrl() {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: '/json/version', timeout: 1200 }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { if (body.length < 1024 * 1024) body += chunk; });
      res.on('end', () => {
        try {
          const value = JSON.parse(body).webSocketDebuggerUrl;
          const url = new URL(value);
          const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]';
          resolve(url.protocol === 'ws:' && loopback && Number(url.port) === PORT ? value : null);
        } catch (e) { resolve(null); }
      });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}
async function requestBrowserClose() {
  if (typeof WebSocket !== 'function') return false;
  const socketUrl = await readBrowserWebSocketUrl();
  if (!socketUrl) return false;
  return new Promise((resolve) => {
    const socket = new WebSocket(socketUrl);
    let sent = false;
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { socket.close(); } catch (e) {}
      resolve(value);
    };
    const timer = setTimeout(() => finish(false), 3000);
    socket.addEventListener('open', () => {
      sent = true;
      try { socket.send(JSON.stringify({ id: 1, method: 'Browser.close', params: {} })); }
      catch (e) { finish(false); }
    }, { once: true });
    socket.addEventListener('message', (event) => {
      try {
        const message = JSON.parse(String(event.data));
        if (message.id === 1) finish(!message.error);
      } catch (e) {}
    });
    socket.addEventListener('close', () => finish(sent), { once: true });
    socket.addEventListener('error', () => finish(false), { once: true });
  });
}
async function waitForPortClosed(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!(await portReady(PORT))) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return !(await portReady(PORT));
}
async function waitForProcessExit(pid, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (processIsLive(pid) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return !processIsLive(pid);
}
async function inspectProfileRootPid(pid) {
  try {
    if (process.platform === 'darwin') {
      const [commandLine, textFiles] = await Promise.all([
        execFileText('/bin/ps', ['-ww', '-p', String(pid), '-o', 'command=']),
        execFileText('/usr/sbin/lsof', ['-a', '-p', String(pid), '-d', 'txt', '-Fn']),
      ]);
      const executableLine = textFiles.split(/\r?\n/).find((line) => line.startsWith('n'));
      return { pid, executable: executableLine ? executableLine.slice(1) : '', commandLine: commandLine.trim(), loopbackOnly: true };
    }
    if (process.platform === 'win32') {
      const script = POWERSHELL_UTF8_OUTPUT + '; $p = Get-CimInstance Win32_Process -Filter "ProcessId = ' + pid + '"; if ($p) { [pscustomobject]@{ pid = [int]$p.ProcessId; executable = [string]$p.ExecutablePath; commandLine = [string]$p.CommandLine; loopbackOnly = $true } | ConvertTo-Json -Compress }';
      const output = await execFileText('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]);
      return output.trim() ? JSON.parse(output) : null;
    }
    if (process.platform === 'linux') {
      return {
        pid,
        executable: fs.readlinkSync('/proc/' + pid + '/exe'),
        commandLine: fs.readFileSync('/proc/' + pid + '/cmdline', 'utf8').split('\0').filter(Boolean).join(' '),
        loopbackOnly: true,
      };
    }
  } catch (e) {}
  return null;
}
async function profileRootStillAttested(pid) {
  const owner = readOwner();
  if (!owner || owner.pid !== pid || owner.port !== PORT || canonicalProfile(owner.profile) !== canonicalProfile(CDP_PROFILE)) return false;
  const snapshot = await inspectProfileRootPid(pid);
  return Boolean(snapshot && processMatches(snapshot));
}
async function terminateAttestedBrowserRoot(pid) {
  if (!processIsLive(pid)) return true;
  if (!(await profileRootStillAttested(pid))) return false;
  try {
    if (process.platform === 'win32') {
      await new Promise((resolve) => execFile('taskkill.exe', ['/PID', String(pid), '/T'], { windowsHide: true, timeout: 3000 }, () => resolve()));
    } else {
      process.kill(pid, 'SIGTERM');
    }
  } catch (e) {}
  if (await waitForProcessExit(pid, 2000)) return true;
  if (!(await profileRootStillAttested(pid))) return false;
  try {
    if (process.platform === 'win32') {
      await new Promise((resolve) => execFile('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 3000 }, () => resolve()));
    } else {
      process.kill(pid, 'SIGKILL');
    }
  } catch (e) {}
  return waitForProcessExit(pid, 2000);
}
function readCdpTargets() {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: '/json/list', timeout: 1200 }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { if (body.length < 4 * 1024 * 1024) body += chunk; });
      res.on('end', () => {
        try { const rows = JSON.parse(body); resolve(Array.isArray(rows) ? rows : []); }
        catch (e) { resolve([]); }
      });
    });
    req.on('error', () => resolve([]));
    req.on('timeout', () => { req.destroy(); resolve([]); });
  });
}
function descendantProcessIds(rows, rootPid) {
  const wanted = new Set([rootPid]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const row of rows) {
      if (wanted.has(row.ppid) && !wanted.has(row.pid)) { wanted.add(row.pid); changed = true; }
    }
  }
  return wanted;
}
function descendantResourceTotals(rows, rootPid, rendererPids = new Set()) {
  const wanted = descendantProcessIds(rows, rootPid);
  let rssBytes = 0;
  let renderers = 0;
  for (const row of rows) {
    if (!wanted.has(row.pid)) continue;
    rssBytes += Math.max(0, Number(row.rssBytes) || 0);
    if (rendererPids.has(row.pid)) renderers += 1;
  }
  return { rssBytes, renderers };
}
async function rendererPidsForDarwin(pids) {
  const renderers = new Set();
  const wanted = [...pids].filter((pid) => Number.isInteger(pid) && pid > 0);
  if (wanted.length === 0) return renderers;
  try {
    const output = await execFileText('/bin/ps', ['-ww', '-p', wanted.join(','), '-o', 'pid=,command=']);
    for (const line of output.split(/\r?\n/)) {
      const match = line.match(/^\s*(\d+)\s+([\s\S]+)$/);
      if (match && /(?:^|\s)--type=renderer(?:\s|$)/.test(match[2])) renderers.add(Number(match[1]));
    }
  } catch (e) {
    // A descendant can exit between the process-tree snapshot and this targeted read.
  }
  return renderers;
}
async function browserProcessResources(rootPid) {
  if (process.platform === 'darwin') {
    const output = await execFileText('/bin/ps', ['-axo', 'pid=,ppid=,rss=']);
    const rows = [];
    for (const line of output.split(/\r?\n/)) {
      const match = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s*$/);
      if (match) rows.push({ pid: Number(match[1]), ppid: Number(match[2]), rssBytes: Number(match[3]) * 1024 });
    }
    const wanted = descendantProcessIds(rows, rootPid);
    return descendantResourceTotals(rows, rootPid, await rendererPidsForDarwin(wanted));
  }
  if (process.platform === 'win32') {
    const script = [
      POWERSHELL_UTF8_OUTPUT,
      '$rows = @(Get-CimInstance Win32_Process | ForEach-Object { $p = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue; [pscustomobject]@{ pid = [int]$_.ProcessId; ppid = [int]$_.ParentProcessId; rssBytes = if ($p) { [double]$p.WorkingSet64 } else { 0 } } })',
      '$rows | ConvertTo-Json -Compress',
    ].join('; ');
    const output = await execFileText('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]);
    const parsed = output.trim() ? JSON.parse(output) : [];
    const rows = Array.isArray(parsed) ? parsed : [parsed];
    const wanted = descendantProcessIds(rows, rootPid);
    const renderers = new Set();
    if (wanted.size > 0) {
      const wantedLiteral = [...wanted].filter((pid) => Number.isInteger(pid) && pid > 0).join(',');
      const commandScript = [
        POWERSHELL_UTF8_OUTPUT,
        '$wanted = @(' + wantedLiteral + ')',
        '$rows = @(Get-CimInstance Win32_Process | Where-Object { $wanted -contains [int]$_.ProcessId } | ForEach-Object { [pscustomobject]@{ pid = [int]$_.ProcessId; commandLine = [string]$_.CommandLine } })',
        '$rows | ConvertTo-Json -Compress',
      ].join('; ');
      const commandOutput = await execFileText('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', commandScript]);
      const commands = commandOutput.trim() ? JSON.parse(commandOutput) : [];
      for (const row of (Array.isArray(commands) ? commands : [commands])) {
        if (/(?:^|\s)--type=renderer(?:\s|$)/.test(String(row.commandLine || ''))) renderers.add(Number(row.pid));
      }
    }
    return descendantResourceTotals(rows, rootPid, renderers);
  }
  if (process.platform === 'linux') {
    const rows = [];
    let entries = []; try { entries = fs.readdirSync('/proc'); } catch (e) { return { rssBytes: 0, renderers: 0 }; }
    for (const entry of entries) {
      if (!/^\d+$/.test(entry)) continue;
      try {
        const pid = Number(entry);
        const stat = fs.readFileSync('/proc/' + pid + '/stat', 'utf8');
        const close = stat.lastIndexOf(')');
        const fields = stat.slice(close + 2).split(/\s+/);
        const ppid = Number(fields[1]);
        const status = fs.readFileSync('/proc/' + pid + '/status', 'utf8');
        const rssKb = Number(status.match(/^VmRSS:\s+(\d+)\s+kB$/m)?.[1] || 0);
        rows.push({ pid, ppid, rssBytes: rssKb * 1024 });
      } catch (e) {}
    }
    const wanted = descendantProcessIds(rows, rootPid);
    const renderers = new Set();
    for (const pid of wanted) {
      try {
        const commandLine = fs.readFileSync('/proc/' + pid + '/cmdline', 'utf8').split('\0').filter(Boolean).join(' ');
        if (/(?:^|\s)--type=renderer(?:\s|$)/.test(commandLine)) renderers.add(pid);
      } catch (e) {}
    }
    return descendantResourceTotals(rows, rootPid, renderers);
  }
  return { rssBytes: 0, renderers: 0 };
}
async function enforceBrowserResourceLimits() {
  const ownership = await reconcileOwnerWithRetry();
  if (ownership.state !== 'owned' || !ownership.pid) throw new Error('Agentlas browser resource ownership could not be verified.');
  const [targets, resources] = await Promise.all([readCdpTargets(), browserProcessResources(ownership.pid)]);
  const pages = targets.filter((target) => target && target.type === 'page').length;
  let reason = '';
  if (pages > MAX_PAGES) reason = 'page-limit:' + pages + '/' + MAX_PAGES;
  else if (resources.renderers > MAX_RENDERERS) reason = 'renderer-limit:' + resources.renderers + '/' + MAX_RENDERERS;
  else if (resources.rssBytes > MAX_RSS_BYTES) reason = 'memory-limit:' + Math.ceil(resources.rssBytes / 1024 / 1024) + 'MB/' + Math.ceil(MAX_RSS_BYTES / 1024 / 1024) + 'MB';
  if (!reason) return { pages, renderers: resources.renderers, rssBytes: resources.rssBytes };
  if (tryAcquireShutdownLock()) {
    try {
      writeBackoff(reason);
      let entries = []; try { entries = fs.readdirSync(LEASE_DIR); } catch (e) {}
      for (const entry of entries) { if (entry.endsWith('.json')) { try { fs.rmSync(path.join(LEASE_DIR, entry), { force: true }); } catch (e) {} } }
      const requested = await requestBrowserClose();
      let closed = requested && await waitForPortClosed(4000);
      if (closed) closed = await terminateAttestedBrowserRoot(ownership.pid);
      if (!closed) closed = await terminateOwnedBrowserGracefully(ownership.pid);
      if (closed) clearOwner(ownership.pid);
    } finally { releaseShutdownLock(); }
  }
  throw new Error('Agentlas browser exceeded ' + reason + '. The dedicated browser was reset; retry after the recovery backoff.');
}
async function terminateOwnedBrowserGracefully(pid) {
  const current = await reconcileOwnerWithRetry(2, 50);
  if (current.state !== 'owned' || current.pid !== pid || pruneLeases() > 0) return false;
  const rootClosed = await terminateAttestedBrowserRoot(pid);
  return rootClosed && await waitForPortClosed(3000);
}
async function reapIdleBrowser() {
  if (process.env.AGENTLAS_CDP_AUTO_STOP !== '1') return;
  await new Promise((resolve) => setTimeout(resolve, idleDelayMs()));
  if (!tryAcquireShutdownLock()) return;
  try {
    if (pruneLeases() > 0) return;
    const ownership = await reconcileOwnerWithRetry();
    if (ownership.state !== 'owned' || !ownership.pid) return;
    if (pruneLeases() > 0) return;
    const requested = await requestBrowserClose();
    let closed = requested && await waitForPortClosed(4000);
    if (closed) closed = await terminateAttestedBrowserRoot(ownership.pid);
    if (!closed && pruneLeases() === 0) closed = await terminateOwnedBrowserGracefully(ownership.pid);
    if (closed) {
      clearOwner(ownership.pid);
      log('closed idle dedicated Chrome', ownership.pid);
    } else {
      log('WARN idle dedicated Chrome did not close cleanly', ownership.pid);
    }
  } finally {
    releaseShutdownLock();
  }
}
async function guardOwnedBrowser(browserPid, ownerPid) {
  if (!Number.isInteger(browserPid) || browserPid <= 0 || !Number.isInteger(ownerPid) || ownerPid <= 0) return;
  while (processIsLive(browserPid) && processIsLive(ownerPid)) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  if (!processIsLive(browserPid)) return;
  // Give normal signal/exit handlers a short chance to release their lease.
  await new Promise((resolve) => setTimeout(resolve, 250));
  if (!tryAcquireShutdownLock()) return;
  try {
    if (pruneLeases() > 0) return;
    const ownership = await reconcileOwnerWithRetry();
    if (ownership.state !== 'owned' || ownership.pid !== browserPid) return;
    const requested = await requestBrowserClose();
    let closed = requested && await waitForPortClosed(4000);
    if (closed) closed = await terminateAttestedBrowserRoot(browserPid);
    if (!closed && pruneLeases() === 0) closed = await terminateOwnedBrowserGracefully(browserPid);
    if (closed) clearOwner(browserPid);
  } finally {
    releaseShutdownLock();
  }
}
`;

/**
 * 이 런처 파일(~/.agentlas/agentlas-browser-cdp.mjs)은 **두 프로그램이 쓴다** — 데스크탑의
 * materializeBrowserCdpLauncher 와 Agentlas-OS 의 agentlas_browser.py:materialize_launcher.
 * 둘 다 "내용이 다르면 덮어쓴다"였기 때문에 나중에 실행된 쪽이 이겼고, 사용자 머신에서는
 * 자기도 모르게 동작이 오락가락했다(한쪽은 개인 Chrome 의 쿠키·저장된 비밀번호까지 시드한다).
 *
 * 그래서 파일이 자기 계약 번호와 writer를 들고 다닌다. 더 높은 계약과 같은 계약의 다른
 * writer는 보존한다. 같은 Desktop 계약은 현재 설치 앱의 런타임 경로로 다시 결합한다.
 */
export const BROWSER_CDP_LAUNCHER_CONTRACT = 25;
export const BROWSER_CDP_LAUNCHER_WRITER = "agentlas-desktop";

const UNIFIED_CUA_BOOTSTRAP_SOURCE = String.raw`
globalThis.cua = Object.freeze({
  getState: () => agentlas.invoke('root','getState',[]),
  getTab: (id) => Object.freeze({ id, snapshot:()=>agentlas.invoke('tab:'+id,'snapshot',[]), screenshot:(o={})=>agentlas.invoke('tab:'+id,'screenshot',[o]), focus:()=>agentlas.invoke('tab:'+id,'focus',[]), close:()=>agentlas.invoke('tab:'+id,'close',[]), navigate:(u)=>agentlas.invoke('tab:'+id,'navigate',[u]), back:()=>agentlas.invoke('tab:'+id,'back',[]), click:(t)=>agentlas.invoke('tab:'+id,'click',[t]), typeText:(t,x,o={})=>agentlas.invoke('tab:'+id,'typeText',[t,x,o]), pressKey:(k)=>agentlas.invoke('tab:'+id,'pressKey',[k]) }),
  getApp: (id) => Object.freeze({ id, snapshot:(o={})=>agentlas.invoke('app:'+id,'snapshot',[o]), observe:(o={})=>agentlas.invoke('app:'+id,'observe',[o]), screenshot:(o={})=>agentlas.invoke('app:'+id,'screenshot',[o]), focus:()=>agentlas.invoke('app:'+id,'focus',[]), click:(p,o={})=>agentlas.invoke('app:'+id,'click',[p,o]), drag:(a,b,o={})=>agentlas.invoke('app:'+id,'drag',[a,b,o]), scroll:(y,x=0)=>agentlas.invoke('app:'+id,'scroll',[y,x]), typeText:(x)=>agentlas.invoke('app:'+id,'typeText',[x]), pressKey:(k,o={})=>agentlas.invoke('app:'+id,'pressKey',[k,o]), setValue:(x,p)=>agentlas.invoke('app:'+id,'setValue',p===undefined?[x]:[x,p]), clickElement:(t)=>agentlas.invoke('app:'+id,'clickElement',[t]), performElementAction:(t,a)=>agentlas.invoke('app:'+id,'performElementAction',[t,a]), setElementValue:(t,x)=>agentlas.invoke('app:'+id,'setElementValue',[t,x]), selectElementText:(t,x,o={})=>agentlas.invoke('app:'+id,'selectElementText',[t,x,o]) }),
  createBrowserTab: (browser,url,options={}) => agentlas.invoke('root','createBrowserTab',[browser,url,options]),
  diff: (before,after) => agentlas.invoke('root','diff',[before,after]),
});
return true;`;

/** 설치된 런처 파일에서 계약 번호를 읽는다. 표식이 없으면 null(= 계약 이전 파일). */
export function readLauncherContractVersion(source: string): number | null {
  const match = source.match(/@agentlas-browser-cdp-contract\s+(\d+)/);
  if (!match) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) ? parsed : null;
}

/** 설치된 런처 파일의 writer 표식을 읽는다. */
export function readLauncherWriter(source: string): string | null {
  const match = source.match(/@agentlas-browser-cdp-writer\s+([a-z0-9._-]+)/i);
  return match?.[1]?.toLowerCase() || null;
}

/** Materialized Desktop launchers bind two absolute executables. */
export function readLauncherRuntimeBindings(source: string): {
  playwrightMcpCli: string;
  browserRuntimeExe: string;
} | null {
  const playwright = source.match(/const PLAYWRIGHT_MCP_CLI = ("(?:[^"\\]|\\.)*");/);
  const browser = source.match(/const BROWSER_RUNTIME_EXE = ("(?:[^"\\]|\\.)*");/);
  if (!playwright || !browser) return null;
  try {
    return {
      playwrightMcpCli: JSON.parse(playwright[1]) as string,
      browserRuntimeExe: JSON.parse(browser[1]) as string,
    };
  } catch {
    return null;
  }
}

/** A higher contract cannot be trusted when its bound runtime no longer exists. */
export function hasUsableLauncherRuntimeBindings(source: string): boolean {
  const bindings = readLauncherRuntimeBindings(source);
  return Boolean(
    bindings
    && path.isAbsolute(bindings.playwrightMcpCli)
    && path.isAbsolute(bindings.browserRuntimeExe)
    && fs.statSync(bindings.playwrightMcpCli, { throwIfNoEntry: false })?.isFile()
    && fs.statSync(bindings.browserRuntimeExe, { throwIfNoEntry: false })?.isFile(),
  );
}

// The pinned upstream can return from a modal race before its action callback.
// Observe the actual callbacks without changing that interactive behavior.
export const BROWSER_LEAF_RECEIPT_SOURCE = String.raw`
function installBrowserLeafHooks(tools) {
  const backend = tools?.BrowserBackend?.prototype;
  const tab = tools?.Tab?.prototype;
  if (typeof backend?.callTool !== 'function' || typeof tab?.waitForCompletion !== 'function'
    || typeof tab?._raceAgainstModalStates !== 'function') return false;
  const callTool = backend.callTool;
  const waitForCompletion = tab.waitForCompletion;
  const raceAgainstModalStates = tab._raceAgainstModalStates;
  const scopes = new AsyncLocalStorage();
  const actions = new Set(['browser_evaluate', 'browser_navigate', 'browser_navigate_back', 'browser_snapshot',
    'browser_click', 'browser_hover', 'browser_type', 'browser_fill_form', 'browser_select_option',
    'browser_press_key', 'browser_drag', 'browser_tabs', 'browser_take_screenshot', 'browser_console_messages',
    'browser_network_requests', 'browser_wait_for', 'browser_handle_dialog', 'browser_file_upload', 'browser_resize',
    'browser_run_code', 'browser_run_code_unsafe']);
  const track = async (scope, callback, evaluationCallback) => {
    scope.pending++;
    if (evaluationCallback) scope.callbacks++;
    try {
      const value = await callback();
      return value;
    } catch (error) {
      scope.failed = true;
      throw error;
    } finally {
      // Rejection still proves that the callback itself reached a terminal
      // state. Keep domain success separate from quiescence.
      if (evaluationCallback) scope.completedCallbacks++;
      scope.pending--;
    }
  };
  tab.waitForCompletion = function(callback) {
    const scope = scopes.getStore();
    return waitForCompletion.call(this, scope ? () => track(scope, callback, true) : callback);
  };
  tab._raceAgainstModalStates = async function(action) {
    const scope = scopes.getStore();
    const modalStates = await raceAgainstModalStates.call(this, scope ? () => track(scope, action, false) : action);
    if (scope && (!Array.isArray(modalStates) || modalStates.length)) scope.interrupted = true;
    return modalStates;
  };
  backend.callTool = function(name, args, signal) {
    const scope = { pending: 0, callbacks: 0, completedCallbacks: 0, failed: false, interrupted: false };
    return scopes.run(scope, async () => {
      const result = await callTool.call(this, name, args, signal);
      if (!result || typeof result !== 'object' || Array.isArray(result)) return result;
      const metadata = result._meta && typeof result._meta === 'object' && !Array.isArray(result._meta) ? { ...result._meta } : {};
      // Reserved proof is always authored here, never copied from tool output.
      delete metadata.agentlasBrowserLeaf;
      if (actions.has(name)) {
        let unpaused = false;
        try { unpaused = this._context.debugger().pausedDetails() == null; } catch { /* Missing hook is not proof. */ }
        const completed = Array.isArray(result.content)
          && (result.isError === undefined || typeof result.isError === 'boolean')
          && result.task === undefined && result.isClose !== true && !signal?.aborted && unpaused
          && !scope.interrupted && scope.pending === 0
          && (!['browser_evaluate', 'browser_run_code', 'browser_run_code_unsafe'].includes(name)
            || (scope.callbacks > 0 && scope.callbacks === scope.completedCallbacks));
        metadata.agentlasBrowserLeaf = {
          schemaVersion: 'agentlas.browser-leaf.v1', tool: name, state: completed ? 'completed' : 'uncertain',
        };
      }
      return { ...result, _meta: metadata };
    });
  };
  return true;
}
// Before a picture the library waits for the page's web fonts, with no limit of its own. A font server that never answers held the
// call to the action timeout and no picture came at all (defect 101). Only that one wait is bounded here: 3.3 s, just over the 3 s
// Chrome keeps text invisible for a missing font, so the picture shows the fallback text a person sees. The same page is not waited
// for twice. A page whose fonts are there loses no time.
const BROWSER_FONT_WAIT_MS = 3300;
const BROWSER_FONT_WAIT_AGAIN_MS = 300;
function installBoundedFontWait(core) {
  const page = core?.server?.Page?.prototype;
  const backend = core?.tools?.BrowserBackend?.prototype;
  if (typeof page?.mainFrame !== 'function' || typeof backend?.callTool !== 'function') return false;
  const calls = new AsyncLocalStorage();
  const waitedInVain = new WeakMap();
  const patchedFrames = new WeakSet();
  const patchFrame = (frame) => {
    const proto = frame && Object.getPrototypeOf(frame);
    if (!proto || patchedFrames.has(proto) || typeof proto.nonStallingEvaluateInExistingContext !== 'function') return;
    patchedFrames.add(proto);
    const evaluate = proto.nonStallingEvaluateInExistingContext;
    proto.nonStallingEvaluateInExistingContext = function (expression, world) {
      const ready = evaluate.call(this, expression, world);
      if (expression !== 'document.fonts.ready') return ready;
      const documentId = this._currentDocument?.documentId;
      const again = documentId !== undefined && waitedInVain.get(this) === documentId;
      const call = calls.getStore();
      let timer;
      const limit = new Promise((resolve) => {
        timer = setTimeout(() => {
          waitedInVain.set(this, documentId);
          if (call) call.fontsMissing = true;
          resolve(undefined);
        }, again ? BROWSER_FONT_WAIT_AGAIN_MS : BROWSER_FONT_WAIT_MS);
      });
      return Promise.race([Promise.resolve(ready).finally(() => clearTimeout(timer)), limit]);
    };
  };
  const mainFrame = page.mainFrame;
  page.mainFrame = function () {
    const frame = mainFrame.call(this);
    patchFrame(frame);
    return frame;
  };
  const callTool = backend.callTool;
  backend.callTool = function (name, args, signal) {
    const call = { fontsMissing: false };
    return calls.run(call, async () => {
      const result = await callTool.call(this, name, args, signal);
      if (!call.fontsMissing || !Array.isArray(result?.content)) return result;
      return { ...result, content: [...result.content, { type: 'text',
        text: 'Note: some web fonts of this page had not arrived when the picture was taken, so their text may be drawn in a fallback font. This is how the page looks while the font server does not answer.' }] };
    });
  };
  return true;
}
// Pin the complete upstream implementation, including handlers/serialization,
// not just method names. A dependency change requires a fresh contract audit.
function auditedBrowserCore(bundledRequire) {
  const bundle = bundledRequire.resolve('playwright-core/lib/coreBundle');
  const digest = createHash('sha256').update(fs.readFileSync(bundle)).digest('hex');
  return digest === 'be2e09efef3017b4eaa76f0cb5289f66c4ea57833f94319b17c1c2f184987ad7'
    ? bundledRequire('playwright-core/lib/coreBundle') : null;
}
function runBundledBrowserMcp(bundledRequire) {
  process.argv = [process.execPath, PLAYWRIGHT_MCP_CLI, ...process.argv.slice(3)];
  bundledRequire(PLAYWRIGHT_MCP_CLI);
}
// The dedicated Chrome (no native lease): the stock tool program with only the bounded font wait.
function runDedicatedBrowserMcp() {
  const bundledRequire = createRequire(PLAYWRIGHT_MCP_CLI);
  let installed = false;
  try { installed = installBoundedFontWait(auditedBrowserCore(bundledRequire)); } catch { /* The stock wait stays. */ }
  if (!installed) log('browser-font-wait-unavailable');
  runBundledBrowserMcp(bundledRequire);
}
function runNativeBrowserMcp() {
  // This mode is used only after the outer native launcher acquires its lease.
  const endpointIndex = process.argv.indexOf('--cdp-endpoint');
  const endpoint = endpointIndex >= 0 ? process.argv[endpointIndex + 1] : '';
  let native;
  try { native = new URL(NATIVE_ENDPOINT); } catch { throw new Error('browser-leaf-native-binding-invalid'); }
  if (native.protocol !== 'http:' || native.hostname !== '127.0.0.1' || !native.port || native.username || native.password
    || !/^[a-f0-9]{64}$/.test(NATIVE_TOKEN) || !endpoint?.startsWith(NATIVE_ENDPOINT + '/session/')
    || process.env.PLAYWRIGHT_MCP_CDP_HEADERS !== 'Authorization: Bearer ' + NATIVE_TOKEN) {
    throw new Error('browser-leaf-native-binding-invalid');
  }
  const bundledRequire = createRequire(PLAYWRIGHT_MCP_CLI);
  let installed = false;
  try {
    const core = auditedBrowserCore(bundledRequire);
    if (core) {
      // Before the leaf hooks, so that they stay the outermost authors of the completion evidence.
      if (!installBoundedFontWait(core)) log('browser-font-wait-unavailable');
      installed = installBrowserLeafHooks(core.tools);
      // The leased guest runs on this machine, but a CDP endpoint is treated as remote, so
      // setInputFiles sent files as base64 and refused anything over 50 MB. A 104 MB YouTube
      // long-form failed in browser_file_upload (production 2026-10-13 16:28 UTC). Marking only
      // this lease local makes Playwright pass paths through DOM.setFileInputFiles instead.
      const browserType = Object.getPrototypeOf(core.inprocess.playwright.chromium);
      const connectOverCDP = browserType.connectOverCDP;
      browserType.connectOverCDP = function (target, options) {
        if (target !== endpoint) return connectOverCDP.call(this, target, options);
        return connectOverCDP.call(this, target, { ...(options || {}), isLocal: true });
      };
    }
  } catch { /* Retain tools, but emit no completion evidence on incompatibility. */ }
  if (!installed) log('browser-leaf-hooks-unavailable');
  runBundledBrowserMcp(bundledRequire);
}
`;

function createLauncherSource(
  CURRENT_BROWSER_RUNTIME: ReturnType<typeof resolveAgentlasBrowserRuntime>,
): string {
  const installBoundary = installBrowserBoundary();
  const externalRuntimeModule = (relativeFromMcpTools: string): string => {
    const compiled = path.join(__dirname, relativeFromMcpTools);
    return compiled.split(path.sep).map((segment) => segment === "app.asar" ? "app.asar.unpacked" : segment).join(path.sep);
  };
  const LAUNCHER_SOURCE = String.raw`#!/usr/bin/env node
// @agentlas-browser-cdp-contract ${BROWSER_CDP_LAUNCHER_CONTRACT}
// @agentlas-browser-cdp-writer ${BROWSER_CDP_LAUNCHER_WRITER}
// Agentlas Browser (CDP) — 범용 엔진. Agentlas 전용 Chrome 프로필을 원격 디버깅 포트로 띄우고
// @playwright/mcp 를 CDP 로 붙여 MCP 브라우저 도구를 제공한다. 이 프로세스가 client ↔ @playwright/mcp
// 사이를 stdio 로 프록시하며 (1) 되돌릴 수 없는 행동 승인 게이트, (2) learn-and-replay 스킬 레이어를 얹는다.
// 의존성 0(순수 node). 개인 데이터는 로컬에서만 사용, 어디로도 전송하지 않는다.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createRequire } from 'node:module';
import { createHash, randomBytes } from 'node:crypto';

const INSTALL_BROWSER_BOUNDARY = ${JSON.stringify(installBoundary)};
${assertInstallBrowserPath.toString()}
${browserCdpSmallShmFlags.toString()}
if (INSTALL_BROWSER_BOUNDARY) {
  const bound = INSTALL_BROWSER_BOUNDARY;
  for (const target of [bound.profile, bound.launcher, process.argv[1]]) assertInstallBrowserPath(bound.root, target, { fs, path, canonicalRoot: bound.canonicalRoot });
  if ((process.env.AGENTLAS_CDP_PROFILE && path.resolve(process.env.AGENTLAS_CDP_PROFILE) !== bound.profile)
    || (process.env.AGENTLAS_CDP_PORT && process.env.AGENTLAS_CDP_PORT !== String(bound.port))
    || (process.env.AGENTLAS_CDP_LAUNCHER && path.resolve(process.env.AGENTLAS_CDP_LAUNCHER) !== bound.launcher)
    || bound.port === 9222 || !Number.isInteger(bound.port) || bound.port < 1024 || bound.port > 65535) {
    throw new Error('browser-install-boundary-refused');
  }
  process.env.AGENTLAS_CDP_PROFILE = bound.profile;
  process.env.AGENTLAS_CDP_PORT = String(bound.port);
  process.env.AGENTLAS_CDP_LAUNCHER = bound.launcher;
}
const PORT = INSTALL_BROWSER_BOUNDARY?.port ?? Number(process.env.AGENTLAS_CDP_PORT || 9222);
const NATIVE_ENDPOINT = process.env.AGENTLAS_NATIVE_BROWSER_ENDPOINT || '';
const NATIVE_TOKEN = process.env.AGENTLAS_NATIVE_BROWSER_TOKEN || '';
let nativeLeaseEndpoint = '';
function nativeRequest(endpoint, method) {
  return new Promise((resolve, reject) => {
    let url;
    try { url = new URL(endpoint); } catch { reject(new Error('native-browser-endpoint-invalid')); return; }
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port || url.username || url.password || !/^[a-f0-9]{64}$/.test(NATIVE_TOKEN)) {
      reject(new Error('native-browser-endpoint-invalid')); return;
    }
    let settled = false;
    let response = null;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      if (error) { response?.destroy(); req.destroy(); reject(new Error(error)); }
      else resolve(value);
    };
    const req = http.request(url, { method, headers: { authorization: 'Bearer ' + NATIVE_TOKEN }, timeout: 2500 }, (res) => {
      response = res;
      let body = '';
      res.on('data', (chunk) => { body += chunk; if (body.length > 1048576) finish('native-browser-response-limit'); });
      res.on('aborted', () => finish('native-browser-response-aborted'));
      res.on('error', () => finish('native-browser-response-unavailable'));
      res.on('end', () => {
        if (res.statusCode !== 200) { finish('native-browser-grant-unavailable'); return; }
        try { finish(null, JSON.parse(body)); } catch { finish('native-browser-response-invalid'); }
      });
    });
    const deadline = setTimeout(() => finish('native-browser-request-timeout'), 2500);
    req.on('error', () => finish('native-browser-transport-unavailable'));
    req.on('timeout', () => finish('native-browser-request-timeout'));
    req.end();
  });
}
const CDP_PROFILE = INSTALL_BROWSER_BOUNDARY?.profile || process.env.AGENTLAS_CDP_PROFILE || path.join(os.homedir(), '.agentlas', 'chrome-cdp-profile');
${assertDedicatedBrowserProfilePath.toString()}
function assertSafeProfile(targets = []) {
  if (INSTALL_BROWSER_BOUNDARY) {
    const canonicalRoot = INSTALL_BROWSER_BOUNDARY.canonicalRoot;
    assertInstallBrowserPath(INSTALL_BROWSER_BOUNDARY.root, CDP_PROFILE, { fs, path, canonicalRoot });
    for (const target of targets) assertInstallBrowserPath(INSTALL_BROWSER_BOUNDARY.root, target, { fs, path, canonicalRoot });
  }
  assertDedicatedBrowserProfilePath(CDP_PROFILE, { platform: process.platform, home: os.homedir(), env: process.env, fs, path }, targets);
}
assertSafeProfile();
const OWNER_FILE = path.join(CDP_PROFILE, '.agentlas-cdp-owner.json');
const LEASE_DIR = path.join(CDP_PROFILE, ${JSON.stringify(BROWSER_CDP_LEASE_DIRNAME)});
const SHUTDOWN_LOCK = path.join(CDP_PROFILE, ${JSON.stringify(BROWSER_CDP_SHUTDOWN_LOCK_BASENAME)});
const LAUNCH_LOCK = path.join(CDP_PROFILE, ${JSON.stringify(BROWSER_CDP_LAUNCH_LOCK_BASENAME)});
const BACKOFF_FILE = path.join(CDP_PROFILE, ${JSON.stringify(BROWSER_CDP_BACKOFF_BASENAME)});
const DEFAULT_LIMITS = ${JSON.stringify(BROWSER_CDP_RESOURCE_LIMITS)};
function boundedLimit(name, fallback, minimum, maximum) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) ? Math.max(minimum, Math.min(maximum, Math.trunc(value))) : fallback;
}
const MAX_ACTIVE_TASKS = boundedLimit('AGENTLAS_CDP_MAX_TASKS', DEFAULT_LIMITS.activeTasks, 1, 32);
const MAX_PAGES = boundedLimit('AGENTLAS_CDP_MAX_PAGES', DEFAULT_LIMITS.pages, 4, 100);
const MAX_RENDERERS = boundedLimit('AGENTLAS_CDP_MAX_RENDERERS', DEFAULT_LIMITS.renderers, 4, 128);
const MAX_RSS_BYTES = boundedLimit('AGENTLAS_CDP_MAX_RSS_MB', DEFAULT_LIMITS.rssBytes / 1024 / 1024, 512, 16384) * 1024 * 1024;
const BACKOFF_MS = boundedLimit('AGENTLAS_CDP_BACKOFF_MS', DEFAULT_LIMITS.backoffMs, 1000, 300000);
// How long a browser this launcher started may take to open its port (browserCdpLaunchWaitMs in the host: same variable, same bounds).
const LAUNCH_WAIT_MS = boundedLimit(${JSON.stringify(BROWSER_CDP_LAUNCH_WAIT_ENV)}, ${BROWSER_CDP_LAUNCH_WAIT_LIMITS.defaultMs}, ${BROWSER_CDP_LAUNCH_WAIT_LIMITS.defaultMs}, ${BROWSER_CDP_LAUNCH_WAIT_LIMITS.maxMs});
// How long one browser action (click, fill, wait_for text...) waits for its element to be visible, enabled and stable. @playwright/mcp
// stops after 5 s unless told otherwise: 45 of the 127 browser tool failures in 7 days were "Timeout 5000ms exceeded" (37 browser_wait_for
// text, 8 browser_click) on a page that was still loading or animating (YouTube Studio, X's composer). browser_wait_for {text} waits no
// longer than this, so "wait for the page to show X" could never wait more than 5 s. Navigation keeps the CLI's own 60 s.
const ACTION_TIMEOUT_MS = boundedLimit('AGENTLAS_BROWSER_ACTION_TIMEOUT_MS', 15000, 1000, 120000);
// Agent-run browsing is presented in One's Browser rail, so the automation
// host is non-windowed by default even if a caller omits the env hint. The
// explicit Browser login action uses browserOpenLogin() and never this launch
// path, preserving the one intentional headful window for human sign-in.
const HEADLESS = String(process.env.AGENTLAS_CDP_HEADLESS || '1').toLowerCase() !== '0';
const SKILLS_DIR = process.env.AGENTLAS_BROWSER_SKILLS_DIR || path.join(os.homedir(), '.agentlas', 'browser-skills');
const APPROVAL_FILE = process.env.${BROWSER_APPROVAL_FILE_ENV} || '';
const PLAYWRIGHT_MCP_CLI = ${JSON.stringify(playwrightMcpCliPath())};
const QUICKJS_ENGINE_MODULE = ${JSON.stringify(externalRuntimeModule("../computer-use/unified/quickjs-engine.js"))};
const UNIFIED_CUA_ADAPTER_MODULE = ${JSON.stringify(externalRuntimeModule("../computer-use/unified/adapter.js"))};
const UNIFIED_CUA_NATIVE_GATE_MODULE = ${JSON.stringify(externalRuntimeModule("../computer-use/unified/native-gate.js"))};
const UNIFIED_CUA_BOOTSTRAP_SOURCE = ${JSON.stringify(UNIFIED_CUA_BOOTSTRAP_SOURCE)};
const BROWSER_RUNTIME_EXE = ${JSON.stringify(CURRENT_BROWSER_RUNTIME?.executable ?? "")};
const LEGACY_BROWSER_EXES = ${JSON.stringify(legacyBrowserCdpExecutableCandidates())};
const log = (...a) => console.error('[agentlas-browser]', ...a);

function portReady(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/json/version', timeout: 1200 }, (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

${BROWSER_CDP_OWNERSHIP_RUNTIME_SOURCE}
${BROWSER_CDP_LIFECYCLE_RUNTIME_SOURCE}

// Automation keeps sign-ins and site data only. Chrome's models are removed
// outright; compiled-code and GPU caches once they pass the cache ceiling
// (--disk-cache-size bounds only the HTTP cache). Never while a Chrome holds
// the profile: a live SingletonLock (macOS/Linux) or lockfile (Windows) skips it.
const PROFILE_DISPOSABLE = ${JSON.stringify(AUTOMATION_PROFILE_DISPOSABLE)};
const PROFILE_CACHE_BYTES = ${AUTOMATION_PROFILE_CACHE_BYTES};
function profileHeldByChrome() {
  if (fs.existsSync(path.join(CDP_PROFILE, 'lockfile'))) return true;
  let target = '';
  try { target = fs.readlinkSync(path.join(CDP_PROFILE, 'SingletonLock')); } catch (e) { return false; }
  const pid = Number(String(target).split('-').pop());
  if (!Number.isInteger(pid) || pid <= 0) return true;
  try { process.kill(pid, 0); return true; } catch (e) { return e && e.code === 'EPERM'; }
}
function treeBytes(target, limit) {
  let total = 0;
  const stack = [target];
  while (stack.length && total <= limit) {
    const current = stack.pop();
    let stat;
    try { stat = fs.lstatSync(current); } catch (e) { continue; }
    if (stat.isSymbolicLink()) continue;
    if (!stat.isDirectory()) { total += stat.size; continue; }
    let names = [];
    try { names = fs.readdirSync(current); } catch (e) { continue; }
    for (const name of names) stack.push(path.join(current, name));
  }
  return total;
}
function removeProfileEntry(relative) {
  const target = path.join(CDP_PROFILE, ...relative.split('/'));
  assertSafeProfile([target]);
  try { fs.rmSync(target, { recursive: true, force: true }); } catch (e) {}
}
function trimRegenerableProfileStorage() {
  assertSafeProfile();
  if (profileHeldByChrome()) return;
  for (const relative of PROFILE_DISPOSABLE.always) removeProfileEntry(relative);
  let cached = 0;
  for (const relative of PROFILE_DISPOSABLE.overBudget) {
    cached += treeBytes(path.join(CDP_PROFILE, ...relative.split('/')), PROFILE_CACHE_BYTES - cached + 1);
    if (cached > PROFILE_CACHE_BYTES) break;
  }
  if (cached > PROFILE_CACHE_BYTES) {
    for (const relative of PROFILE_DISPOSABLE.overBudget) removeProfileEntry(relative);
    log('trimmed regenerable profile caches over', PROFILE_CACHE_BYTES, 'bytes');
  }
}

function resetSessionRestoreArtifacts() {
  assertSafeProfile();
  for (const relative of [
    path.join('Default', 'Sessions'),
    path.join('Default', 'Current Session'),
    path.join('Default', 'Current Tabs'),
    path.join('Default', 'Last Session'),
    path.join('Default', 'Last Tabs'),
  ]) {
    assertSafeProfile([path.join(CDP_PROFILE, relative)]);
    try { fs.rmSync(path.join(CDP_PROFILE, relative), { recursive: true, force: true }); } catch (e) {}
  }
  const preferencesPath = path.join(CDP_PROFILE, 'Default', 'Preferences');
  assertSafeProfile([preferencesPath]);
  try {
    if (!fs.existsSync(preferencesPath)) return;
    const parsed = JSON.parse(fs.readFileSync(preferencesPath, 'utf8'));
    parsed.profile = parsed.profile && typeof parsed.profile === 'object' ? parsed.profile : {};
    parsed.session = parsed.session && typeof parsed.session === 'object' ? parsed.session : {};
    parsed.profile.exit_type = 'Normal';
    parsed.profile.exited_cleanly = true;
    parsed.session.restore_on_startup = 5;
    parsed.session.startup_urls = [];
    assertSafeProfile([preferencesPath]);
    fs.writeFileSync(preferencesPath, JSON.stringify(parsed), { encoding: 'utf8', mode: 0o600 });
    try { fs.chmodSync(preferencesPath, 0o600); } catch (e) {}
  } catch (e) {}
}

async function ensureChromeUnlocked() {
  ensurePrivateProfile();
  if (await portReady(PORT)) {
    const ownership = await reconcileOwnerWithRetry();
    if (ownership.state === 'owned') {
      scheduleBrowserGuardian(ownership.pid);
      log('owned CDP already up on', PORT, ownership.adopted ? '(adopted)' : '');
      return;
    }
    writeBackoff('foreign-port:' + PORT);
    throw new Error('CDP port ' + PORT + ' is occupied by a non-Agentlas or unverifiable listener (' + ownership.state + ':' + ownership.reason + '). Automatic relaunch is paused.');
  }
  const exe = BROWSER_RUNTIME_EXE;
  if (!exe || !fs.existsSync(exe)) throw new Error('Bundled Agentlas Chrome for Testing runtime is missing. Reinstall Agentlas.');
  // Never copy a live everyday-Chrome profile: SQLite/WAL files can be inconsistent while Chrome
  // is running, and copying cookies/password stores would violate the dedicated-profile boundary.
  // Users sign in directly in the Agentlas window; that dedicated profile is then reused as-is.
  log('using persistent Agentlas dedicated profile (no personal-profile import)');
  resetSessionRestoreArtifacts();
  trimRegenerableProfileStorage();
  const args = [
    '--user-data-dir=' + CDP_PROFILE, '--remote-debugging-port=' + PORT,
    '--remote-debugging-address=127.0.0.1',
    '--no-first-run', '--no-default-browser-check',
    '--disable-session-crashed-bubble', ...${JSON.stringify(AUTOMATION_PROFILE_FLAGS)},
    // Stability for a long-lived automation profile: stop Chrome from crashing
    // "unexpectedly" out from under the agent. Background component/self-updates
    // swap the binary under a running instance; occluded/backgrounded renderers
    // get throttled or reaped when the window is hidden during headless-ish runs.
    '--disable-component-update', '--disable-background-networking',
    '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
    '--disable-background-timer-throttling',
  ];
  if (HEADLESS) args.push('--headless=new');
  // A small /dev/shm (a container, the cloud computer) ends the whole browser when it fills: see browserCdpSmallShmFlags.
  args.push(...browserCdpSmallShmFlags(process.platform, () => { const shm = fs.statfsSync('/dev/shm'); return shm.bsize * shm.blocks; }));
  // A CDP browser does not need a starter tab. Keeping the startup window
  // absent avoids both a visible about:blank window and a page target that
  // survives until the idle reaper. Playwright creates the first real page
  // when browser_navigate is forwarded.
  args.push('--no-startup-window');
  log('launching bundled Chrome for Testing on port', PORT, HEADLESS ? '(headless)' : '');
  const child = spawn(exe, args, { detached: true, stdio: 'ignore' });
  const launchedChildDrain = createOwnedChildDrain(child);
  let launchError = null;
  child.once('error', (error) => { launchError = error; });
  child.unref();
  for (let i = 0; i < Math.ceil(LAUNCH_WAIT_MS / 500); i++) {
    if (launchError) break;
    if (await portReady(PORT)) {
      const ownership = await reconcileOwnerWithRetry(2, 50);
      if (ownership.state === 'owned') {
        scheduleBrowserGuardian(ownership.pid);
        log('CDP ready', ownership.pid);
        return;
      }
      if (process.platform === 'win32' && child.pid) {
        // Preserve the original owned-child tree termination on Windows.
        await new Promise((resolve) => execFile('taskkill.exe', ['/PID', String(child.pid), '/T'], { windowsHide: true, timeout: 3000 }, () => resolve()));
      }
      await launchedChildDrain.stop({ forceAfterMs: 2_000 });
      throw new Error('Agentlas browser started but ownership verification failed (' + ownership.state + ':' + ownership.reason + ').');
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  // Do not release the launch lock while this unverified child can still write.
  await launchedChildDrain.stop({ forceAfterMs: 2_000 });
  // Only a genuinely never-ready port reaches here — Chrome did not come up.
  writeBackoff('launch-failed');
  throw new Error('Agentlas Chrome for Testing failed to start' + (launchError ? ': ' + launchError.message : ' on CDP port ' + PORT + '.') + ' Automatic relaunch is paused.');
}

async function ensureChrome() {
  await acquireLaunchLock();
  try { return await ensureChromeUnlocked(); }
  finally { releaseLaunchLock(); }
}

// ── 승인 게이트 ──────────────────────────────────────────────────
${BROWSER_APPROVAL_CLASSIFIER_SOURCE}
${BROWSER_SOCIAL_ENGAGE_SOURCE}
${BROWSER_APPROVAL_CONTEXT_SOURCE}
${BROWSER_FIND_GUIDANCE_SOURCE}
${BROWSER_UPLOAD_FALLBACK_SOURCE}
${BROWSER_WAIT_FALLBACK_SOURCE}
${BROWSER_OWN_PAGE_SOURCE}
${BROWSER_SITE_LEARNING_CORE_SOURCE}
${BROWSER_SITE_LEARNING_GLUE_SOURCE}
function readCdpPageUrl() {
  if (NATIVE_ENDPOINT) return nativeRequest(nativeLeaseEndpoint + '/json/list', 'GET').then(extractCdpPageUrl, () => '');
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: '/json/list', timeout: 1200 }, (res) => {
      let body = '';
      res.on('data', (chunk) => { if (body.length < 1024 * 1024) body += chunk; });
      res.on('end', () => { try { resolve(extractCdpPageUrl(JSON.parse(body))); } catch (e) { resolve(''); } });
    });
    req.on('error', () => resolve(''));
    req.on('timeout', () => { req.destroy(); resolve(''); });
  });
}
function readApprovalInfo() {
  try { if (!APPROVAL_FILE || !path.isAbsolute(APPROVAL_FILE) || !fs.existsSync(APPROVAL_FILE)) return null; return JSON.parse(fs.readFileSync(APPROVAL_FILE, 'utf8')); } catch (e) { return null; }
}
// Host receipt for a verified one-click engagement. Best effort, bounded; never blocks the click result
// for more than 3s. Main binds it to the run's chat through the same opaque authority as approvals.
function reportSocialEngage(report) {
  return new Promise((resolve) => {
    const info = readApprovalInfo();
    if (!info || !info.port) { resolve(false); return; }
    const payload = JSON.stringify({ ...report, authority: process.env.AGENTLAS_BROWSER_APPROVAL_AUTHORITY });
    const req = http.request({ host: '127.0.0.1', port: info.port, path: '/effect', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload), 'authorization': 'Bearer ' + info.token }, timeout: 3000 }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode === 200)); });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.write(payload); req.end();
  });
}
function browserApprovalFailure(denied) {
  const refused = /^approval-refused:([a-z][a-z0-9_]{2,63}):([\s\S]*)$/.exec(String(denied));
  if (refused) return { code: refused[1], content: [{ type: 'text', text: refused[2] || ('REFUSED: ' + refused[1] + '. The action was not executed.') }], isError: true,
    _meta: { agentlasToolDispatch: 'not-dispatched', agentlasFailureCode: refused[1] } };
              const code = denied === 'approval-expired' || denied === 'approval-unanswered' ? 'approval_expired'
                : denied === 'approval-cancelled' ? 'cancelled'
                : denied === 'approval-required' || denied === 'approval-unavailable' || denied === 'unverified-site' ? 'approval_required' : 'approval_declined';
              const message = denied === 'approval-unanswered' ? 'APPROVAL_EXPIRED: Nobody has answered this approval yet, so the action was not executed; the user did not decline it. The approval card stays open while this run goes on, for up to 10 minutes, and closes when you finish. Continue with work that does not need it, or look at the page without a script (browser_snapshot, browser_find, browser_take_screenshot need no approval). To run it, call the same tool on the same page with exactly the same arguments again: if the user has approved it by then, it runs at once. Do that once before you finish, not in a loop. If it is still unanswered, finish and say plainly that this step was not run because nobody approved it in time. The card is gone by then, so do not tell the user to press it: offer to ask again when they reply.'
                : code === 'approval_expired' ? 'APPROVAL_EXPIRED: The approval deadline elapsed without a decision. The action was not executed; the user did not decline it.'
                : code === 'cancelled' ? 'CANCELLED: This browser approval request was cancelled. The action was not executed.'
                : denied === 'approval-required' ? 'APPROVAL_REQUIRED: This unattended run needs an explicit browser approval. The action was not executed. Continue in an interactive chat to approve it.'
                // The two causes behind one code are told apart, because the right next step differs: the approval service is not running (retrying cannot help
                // until the Agentlas app is open) versus the page address could not be read this once (read the page again and retry).
                : denied === 'approval-unavailable' ? 'APPROVAL_REQUIRED: The Agentlas app that asks for approval could not be reached just now (it may be closed or restarting). The action was not executed. Retrying will not help until the app is open; tell the user to open Agentlas.'
                : denied === 'unverified-site' ? 'APPROVAL_REQUIRED: The address of the current page could not be read just now, so the site could not be verified. The action was not executed. Read the page again (for example browser_snapshot) and try the action once more.'
                : code === 'approval_required' ? 'APPROVAL_REQUIRED: The approval service or current site could not be verified. The action was not executed.'
                : 'DENIED: The user declined this ' + denied + ' browser action. The action was not executed. Do not say approval is still pending and do not retry it in this run.';
  return { code, content: [{ type: 'text', text: message }], isError: true };
}
// The very call a person is asked about: the page (without its fragment), the tool and every argument, in a fixed order of names.
function exactCall(name, args, pageUrl) {
  const ordered = (value) => Array.isArray(value) ? value.map(ordered)
    : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, ordered(value[key])])) : value;
  return createHash('sha256').update(JSON.stringify([name, String(pageUrl || '').split('#')[0], ordered(args || {})])).digest('hex');
}
function requestApproval(site, actionType, summary, signal, exact) {
  const autonomy = process.env.AGENTLAS_BROWSER_AUTONOMY || 'gated';
  // Main resolves the opaque run authority even for Full access. Full returns
  // immediately without a UI checkpoint, but a revoked run cannot keep using
  // a surviving child process merely because its environment still says trust.
  if (signal && signal.aborted) return Promise.resolve('cancelled');
  return new Promise((resolve) => {
    let req = null;
    let settled = false;
    const finish = (decision) => {
      if (settled) return;
      settled = true;
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve(decision);
    };
    const onAbort = () => {
      if (req && !req.destroyed) req.destroy();
      finish('cancelled');
    };
    if (signal && signal.aborted) return finish('cancelled');
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    const info = readApprovalInfo();
    if (!info || !info.port) { log('no approver (app not running); autonomy=' + autonomy + ' action=' + actionType); return finish('unavailable'); }
    const payload = JSON.stringify({ site, actionType, summary, authority: process.env.AGENTLAS_BROWSER_APPROVAL_AUTHORITY, ...(exact ? { exact } : {}) });
    req = http.request({ host: '127.0.0.1', port: info.port, path: '/approve', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload), 'authorization': 'Bearer ' + info.token }, timeout: 125000 }, (res) => {
      let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => { try { const answer = JSON.parse(b); const decision = answer.decision;
        // Main refused the action itself (typed, e.g. the per-item publish record): the code and Main's message reach the tool result.
        if (decision === 'refused' && typeof answer.code === 'string' && /^[a-z][a-z0-9_]{2,63}$/.test(answer.code)) { finish('refused:' + answer.code + ':' + String(answer.message || '').replace(/[\u0000-\u001f]+/g, ' ').slice(0, 600)); return; }
        finish(['approved', 'denied', 'expired', 'cancelled', 'required', 'unanswered'].includes(decision) ? decision : 'unavailable'); } catch (e) { finish('unavailable'); } });
    });
    req.on('error', () => finish(signal && signal.aborted ? 'cancelled' : 'unavailable'));
    req.on('timeout', () => { finish('expired'); req.destroy(); });
    req.write(payload); req.end();
  });
}

// ── learn-and-replay 스킬 레이어 ─────────────────────────────────
// 재생/기록 대상 액션 툴(읽기 전용 snapshot/screenshot 등은 제외).
const RECORDABLE = new Set(['browser_navigate', 'browser_navigate_back', 'browser_click', 'browser_type', 'browser_fill', 'browser_fill_form', 'browser_select_option', 'browser_press_key', 'browser_hover', 'browser_file_upload', 'browser_drag']);
const SKILL_TOOLS = [
  { name: 'browser_skill_list', annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, description: 'List saved Agentlas browser skills (learned action sequences).', inputSchema: { type: 'object', properties: {} } },
  { name: 'browser_skill_save', description: 'Save the actions performed so far in this session as a reusable skill. Use after successfully completing a task (e.g. an Instagram upload) so it can be replayed deterministically next time.', inputSchema: { type: 'object', properties: { name: { type: 'string', description: 'Skill name, e.g. "instagram-upload"' }, description: { type: 'string' } }, required: ['name'] } },
  { name: 'browser_skill_replay', description: 'Replay a previously saved skill by name — re-runs its recorded action sequence deterministically (no reasoning needed).', inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } },
];
const UNIFIED_CUA_TOOL = {
  name: 'browser_cua_repl',
  description: 'Run JavaScript in a persistent run-scoped isolate. The code is the body of an async function: "return" the value you want back (e.g. "return await cua.getState()"); without "return" the result is null. Global cua API: await cua.getState(); cua.getTab(id).snapshot/focus/close/navigate(url)/back/click({element,ref,effect})/typeText({element,ref},text)/pressKey(key) (click effect as in browser_click; none for plain navigation clicks); await cua.createBrowserTab("iab",url); cua.getApp(name).observe/snapshot/screenshot/focus/click({x,y,sourceId})/drag/scroll/typeText/pressKey/setValue, plus clickElement({observationId,elementIndex}), setElementValue, performElementAction, selectElementText. Native element observations are single-mutation and must be refreshed. globalThis values persist between calls. Native methods exist only when cua-driver was selected for this same run.',
  inputSchema: { type: 'object', properties: { code: { type: 'string', minLength: 1, maxLength: 65536 }, timeout_ms: { type: 'integer', minimum: 250, maximum: 120000 } }, required: ['code'], additionalProperties: false },
};
// Ask the owner to do a step in the open browser (a phone code, a consent screen). Main answers with one card whose
// Open browser shows the page this run acted on last; the agent never scripts the app window for that.
const OWNER_STEP_TOOL = {
  name: 'browser_show_owner',
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  description: 'Show the owner the browser page you are on when only they can do the next step there (enter a phone or SMS code, pass a check, approve a screen). The app posts one card with an Open browser button; then tell the owner in chat what to do. Do not type their codes and do not script the app window.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
};
function skillPath(name) { return path.join(SKILLS_DIR, String(name).replace(/[^a-zA-Z0-9._-]/g, '_') + '.json'); }
function listSkills() { try { return fs.readdirSync(SKILLS_DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)); } catch (e) { return []; } }
function saveSkill(name, steps, description) {
  fs.mkdirSync(SKILLS_DIR, { recursive: true });
  const doc = { name, description: description || '', steps, savedAt: new Date().toISOString() };
  fs.writeFileSync(skillPath(name), JSON.stringify(doc, null, 2));
  return doc;
}
function loadSkill(name) { const p = skillPath(name); if (!fs.existsSync(p)) return null; return JSON.parse(fs.readFileSync(p, 'utf8')); }

${BROWSER_LEAF_RECEIPT_SOURCE}

${OWNED_CHILD_DRAIN_SOURCE}

async function main() {
  let leaseFile = null;
  let closing = false;
  let browserReadyPromise = null;
  // Resolves once the relay session DELETE is answered (bounded). Exiting before it is sent leaked one of the
  // relay's 8 sessions per launcher; the 9th pass of a run then got 409 and the browser stayed unavailable until
  // the run ended (Yotube room 2026-10-13 20:54Z: 8 wire_aborted, then upstream_transport_closed on every pass).
  let nativeRelease = Promise.resolve();
  const releaseLeaseOnce = () => {
    closing = true;
    if (nativeLeaseEndpoint) {
      const endpoint = nativeLeaseEndpoint;
      nativeLeaseEndpoint = '';
      nativeRelease = Promise.race([
        nativeRequest(endpoint, 'DELETE').catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]);
    }
    if (leaseFile) {
      const currentLease = leaseFile;
      leaseFile = null;
      releaseLease(currentLease);
      scheduleIdleReaper();
    }
    return nativeRelease;
  };
  let exitFlight = null;
  const exitAfterRelease = (code) => {
    closing = true;
    if (!exitFlight) exitFlight = (async () => {
      // A pending ensure can still spawn/attest the dedicated browser. Close
      // dispatch first, then await that owned operation and the actual MCP child.
      if (browserReadyPromise) await browserReadyPromise.catch(() => {});
      await childDrain.closed;
      await releaseLeaseOnce();
      process.exit(code);
    })();
  };
  if (!fs.existsSync(PLAYWRIGHT_MCP_CLI)) throw new Error('Bundled Playwright MCP runtime is missing: ' + PLAYWRIGHT_MCP_CLI);
  // MCP hosts frequently start a server only to initialize/list tools. Starting
  // Chrome here created about:blank and a browser root every health-check cycle.
  // Acquire a lease and launch the browser only for the first real browser call.
  const ensureBrowserForTool = () => {
    if (NATIVE_ENDPOINT) return closing ? Promise.reject(new Error('native-browser-client-closed')) : Promise.resolve();
    if (browserReadyPromise) return browserReadyPromise;
    const flight = (async () => {
      const acquiredLease = await acquireLease('mcp');
      if (closing) {
        releaseLease(acquiredLease);
        scheduleIdleReaper();
        throw new Error('Agentlas browser client closed before launch.');
      }
      leaseFile = acquiredLease;
      try {
        await ensureChrome();
        const usage = await enforceBrowserResourceLimits();
        log('resource snapshot', usage.pages + ' pages', usage.renderers + ' renderers', Math.ceil(usage.rssBytes / 1024 / 1024) + 'MB RSS');
        if (closing) throw new Error('Agentlas browser client closed during launch.');
      } catch (error) {
        closing = true;
        safeEnd(child.stdin, 'playwright stdin');
        await childDrain.stop({ forceAfterMs: 2_000 });
        await releaseLeaseOnce();
        throw error;
      }
    })();
    browserReadyPromise = flight;
    return flight;
  };
  // 스크린샷 정본을 os.tmpdir() 기본 출력(리핑됨 + 앱이 서빙 불가) 대신
  // ~/.agentlas/captures/browser 에 남긴다 — 채팅 마크다운 이미지가 렌더되는 경로.
  if (NATIVE_ENDPOINT) {
    // The relay lives in the app's main process: a busy moment there (a 2.5 s answer budget) or a connection reset must not end the
    // browser's first call. Three asks, spaced; a relay that ANSWERS no (the grant is over) is not asked again.
    let lease = null;
    for (let attempt = 0; ; attempt++) {
      try { lease = await nativeRequest(NATIVE_ENDPOINT + '/session', 'POST'); break; }
      catch (error) {
        const message = String(error && error.message || error);
        if (attempt >= 2 || (message !== 'native-browser-transport-unavailable' && message !== 'native-browser-request-timeout' && message !== 'native-browser-response-aborted')) throw error;
        await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
      }
    }
    if (!lease || typeof lease.endpoint !== 'string' || !lease.endpoint.startsWith(NATIVE_ENDPOINT + '/session/')) throw new Error('native-browser-lease-invalid');
    nativeLeaseEndpoint = lease.endpoint;
  }
  const OUTPUT_DIR = path.join(os.homedir(), '.agentlas', 'captures', 'browser');
  const child = spawn(process.execPath, [
    fileURLToPath(import.meta.url), nativeLeaseEndpoint ? '--agentlas-browser-mcp' : '--agentlas-browser-mcp-dedicated',
    '--cdp-endpoint', nativeLeaseEndpoint || 'http://127.0.0.1:' + PORT,
    '--output-dir', OUTPUT_DIR,
    '--output-max-size', '268435456',
    '--timeout-action', String(ACTION_TIMEOUT_MS),
  ], {
    stdio: ['pipe', 'pipe', 'inherit'],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', ...(nativeLeaseEndpoint ? { PLAYWRIGHT_MCP_CDP_HEADERS: 'Authorization: Bearer ' + NATIVE_TOKEN } : {}) },
    windowsHide: true,
  });
  const childDrain = createOwnedChildDrain(child);
  child.on('error', (e) => {
    log('failed to start @playwright/mcp', String(e));
    void childDrain.stop({ forceAfterMs: 2_000 });
    exitAfterRelease(1);
  });
  child.on('close', (code) => exitAfterRelease(code == null ? 0 : code));

  const isClosedPipeError = (error) => {
    const code = error && error.code;
    return code === 'EPIPE' || code === 'ERR_STREAM_DESTROYED' || code === 'ERR_STREAM_WRITE_AFTER_END';
  };
  const observeWritable = (stream, label) => {
    if (!stream || typeof stream.on !== 'function') return;
    stream.on('error', (error) => {
      if (!isClosedPipeError(error)) log(label + ' stream failed', String(error));
    });
  };
  const safeWrite = (stream, value, label) => {
    if (!stream || stream.destroyed || stream.writableEnded || stream.writableFinished || stream.writable === false) return false;
    try {
      stream.write(value, (error) => {
        if (error && !isClosedPipeError(error)) log(label + ' write failed', String(error));
      });
      return true;
    } catch (error) {
      if (!isClosedPipeError(error)) log(label + ' write failed', String(error));
      return false;
    }
  };
  const safeEnd = (stream, label) => {
    if (!stream || stream.destroyed || stream.writableEnded || stream.writableFinished) return;
    try { stream.end(); } catch (error) { if (!isClosedPipeError(error)) log(label + ' end failed', String(error)); }
  };
  observeWritable(process.stdout, 'client stdout');
  observeWritable(child.stdin, 'playwright stdin');

  const recording = [];            // 이 세션에서 성공한 액션 시퀀스
  const pending = new Map();       // client 원본 tools/call: id -> {name, args}
  const waiters = new Map();       // 내부(replay) tools/call: id -> resolve
  const engageHooks = new Map();   // client click id -> post-click state check (social engage)
  const uploadHooks = new Map();   // client browser_file_upload id -> args (direct-input retry when no chooser)
  const waitHooks = new Map();     // client browser_wait_for id -> args (visible-match retry when the first match is hidden)
  ${BROWSER_GATE_LIFECYCLE_SOURCE}
  const gateLifecycle = createGateLifecycle();
  let currentUrl = '';
  let internalSeq = 0;
  const writeOutput = (line) => safeWrite(process.stdout, line + '\n', 'client stdout');
  const writeClient = (obj) => writeOutput(JSON.stringify(obj));
  const forwardRaw = (line) => safeWrite(child.stdin, line + '\n', 'playwright stdin');
  const writeBrowserStartFailure = (id, error) => writeClient({
    jsonrpc: '2.0',
    id,
    result: {
      content: [{ type: 'text', text: 'Agentlas Browser could not start safely: ' + String(error && error.message || error) }],
      isError: true,
      // Typed: the browser itself did not start, so no page was reached and no call ran. A graph step asks again on this mark, never on the words.
      _meta: { 'agentlas/browserStartFailed': true },
    },
  });

  // The generic call_mcp_tool surface does not expose each nested MCP schema
  // to the agent. browser_tabs is naturally a list operation when the
  // action is omitted, while Playwright's raw schema requires action=list.
  // Normalize only that safe, read-only omission so a graph does not turn a
  // harmless tab inspection into a misleading permission failure.
  const normalizeToolArguments = (name, args) => {
    if (!args || typeof args !== 'object' || Array.isArray(args)) return args || {};
    let next = args;
    // Snapshot labels are printed as [ref=e349]. Playwright's target schema
    // wants the exact ref value (e349), not the presentation prefix copied
    // from that label. Normalize only target-shaped fields so a real selector
    // or human-readable element description is never rewritten.
    const targetKeys = ['target', 'startTarget', 'endTarget'];
    for (const key of targetKeys) {
      const value = args[key];
      if (typeof value !== 'string') continue;
      const normalized = value.trim().replace(/^ref=([A-Za-z][A-Za-z0-9_-]*)$/, '$1');
      if (normalized === value) continue;
      if (next === args) next = { ...args };
      next[key] = normalized;
    }
    if (name === 'browser_tabs' && (!Object.prototype.hasOwnProperty.call(next, 'action') || next.action == null || next.action === '')) {
      if (next === args) next = { ...args };
      next.action = 'list';
    }
    next = browserFindQueryAlias(name, next);
    return next;
  };

  // Match the bundled browser_evaluate schema without inventing code/expression
  // aliases. Main may use this marker only on a response from its canonical
  // native-browser binding, never as proof supplied by another server or model.
  const browserEvaluateArgumentFailure = (name, args) => {
    if (name !== 'browser_evaluate' || typeof args?.function === 'string') return null;
    return {
      content: [{ type: 'text', text: 'browser_evaluate requires a string argument named "function". The tool call was not dispatched.' }],
      isError: true,
      _meta: {
        agentlasToolDispatch: 'not-dispatched',
        agentlasFailureCode: 'browser_evaluate_function_required',
      },
    };
  };

  // ★Uploads come from the agent's own folders. Playwright MCP only accepts
  // paths inside its output dir or the MCP client's first root; Codex sends no
  // roots, so a rendered MP4 in the agent workspace was refused and the agent
  // reported that the upload "did not open" (owner report 2026-09-28). Main
  // names the folders this run may upload from (AGENTLAS_BROWSER_UPLOAD_ROOTS:
  // the run's workspace, the Agentlas agent-cwd root, image-generation output).
  // A file inside one of them is staged by hard link (or symlink) under the
  // output dir with its own name, so the page sees the real file name. A path
  // anywhere else is refused before dispatch, with the way out.
  const UPLOAD_STAGE_ROOT = path.join(os.homedir(), '.agentlas', 'captures', 'browser', 'uploads');
  const uploadRoots = (() => {
    let roots = [];
    try { roots = JSON.parse(process.env.AGENTLAS_BROWSER_UPLOAD_ROOTS || '[]'); } catch (e) { roots = []; }
    const out = [];
    for (const root of Array.isArray(roots) ? roots : []) {
      if (typeof root !== 'string' || !path.isAbsolute(root)) continue;
      try { out.push(fs.realpathSync(root)); } catch (e) { /* absent folder grants nothing */ }
    }
    return out;
  })();
  const insideRoot = (file, root) => { const rel = path.relative(root, file); return rel === '' || (!!rel && !rel.startsWith('..') && !path.isAbsolute(rel)); };
  try {
    for (const entry of fs.readdirSync(UPLOAD_STAGE_ROOT)) {
      const dir = path.join(UPLOAD_STAGE_ROOT, entry);
      try { if (Date.now() - fs.statSync(dir).mtimeMs > 86400000) fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
    }
  } catch (e) { /* nothing staged yet */ }
  const stageUploadArguments = (name, args) => {
    if ((name !== 'browser_file_upload' && name !== 'browser_drop') || !args || !Array.isArray(args.paths) || !args.paths.length) return { args };
    const staged = [];
    const refused = [];
    let dir = '';
    for (const raw of args.paths) {
      let real = '';
      // Windows: looking at a path on another computer signs this person in to it (as for a page file above).
      const elsewhere = process.platform === 'win32' && /^[\\/]{2}/.test(String(raw)) && !uploadRoots.some((root) => insideRoot(String(raw), root));
      try { real = typeof raw === 'string' && path.isAbsolute(raw) && !elsewhere ? fs.realpathSync(raw) : ''; } catch (e) { real = ''; }
      let file = null;
      try { file = real ? fs.statSync(real) : null; } catch (e) { file = null; }
      if (!real || !file || !file.isFile() || !uploadRoots.some((root) => insideRoot(real, root))) { refused.push(String(raw)); continue; }
      if (!dir) {
        dir = path.join(UPLOAD_STAGE_ROOT, Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10));
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      }
      // Distinct names can repeat across folders; keep each one in its own slot.
      const slot = path.join(dir, String(staged.length));
      fs.mkdirSync(slot, { mode: 0o700 });
      const target = path.join(slot, path.basename(real));
      try { fs.linkSync(real, target); } catch (e) { fs.symlinkSync(real, target); }
      staged.push(target);
    }
    if (refused.length) {
      return { error: { content: [{ type: 'text', text: 'File upload refused before dispatch: ' + refused.join(', ')
        + ' is not an existing file inside the folders this run may upload from (' + (uploadRoots.join(', ') || 'none') + ').'
        + ' Save or copy the file into the run workspace and call ' + name + ' again with its absolute path.' }], isError: true,
        _meta: { agentlasToolDispatch: 'not-dispatched', agentlasFailureCode: 'browser_upload_path_outside_roots' } } };
    }
    return { args: { ...args, paths: staged } };
  };

  // 승인 게이트 통과 여부 판정(공유). 통과=null, 거부=사유문자열.
  // Typed DOM facts of the action's target (form method, card autofill tokens) for the classifier; never its text.
  // An unreadable target is neutral: the declared effect alone decides.
  const readActionStructure = async (name, args) => {
    const targets = actionStructureTargets(name, args);
    if (!targets.length) return null;
    const results = [];
    for (const target of targets) {
      if (target === null) continue;
      try {
        results.push(engageStateFromResult(await callChildWithin('browser_evaluate', target
          ? { element: String((args && args.element) || 'action target'), target, function: ACTION_STRUCTURE_PROBE }
          : { function: ACTION_STRUCTURE_PROBE }, 2000)));
      } catch (e) { /* neutral */ }
    }
    return mergeActionStructure(results);
  };

  const gate = async (name, args, signal) => {
    const observedUrl = await readCdpPageUrl();
    const contextUrl = approvalContextUrl(name, args, observedUrl);
    const actionType = approvalFor(name, args, contextUrl, await readActionStructure(name, args));
    if (!actionType) return null;
    // Full access is run-scoped Main authority, not a site permission. A fresh
    // browser legitimately starts at about:blank, so verify that authority with
    // Main even before a page exists. Gated runs remain fail-closed here.
    if (!contextUrl) {
      if (process.env.AGENTLAS_BROWSER_AUTONOMY === 'trust') {
        const decision = await requestApproval('agentlas-full-access.local', actionType, actionType + ': ' + String(args.function || args.expression || args.code || args.filename || name), signal);
        return decision === 'approved' ? null : (decision === 'denied' ? actionType : 'approval-' + decision);
      }
      log('blocked sensitive action: CDP current page unavailable', name); return 'unverified-site';
    }
    currentUrl = contextUrl;
    let site = ''; try { site = new URL(contextUrl).host; } catch (e) { site = ''; }
    if (!site) {
      if (process.env.AGENTLAS_BROWSER_AUTONOMY === 'trust') {
        const decision = await requestApproval('agentlas-full-access.local', actionType, actionType + ': ' + String(args.function || args.expression || args.code || args.filename || name), signal);
        return decision === 'approved' ? null : (decision === 'denied' ? actionType : 'approval-' + decision);
      }
      log('blocked sensitive action: invalid approval URL', contextUrl); return 'unverified-site';
    }
    const detail = actionType === 'unsafe-code'
      ? String(args.function || args.expression || args.code || args.filename || name)
      : (args.element || args.url || args.key || name) + (name === 'browser_click' && !declaredClickEffect(args) ? ' (no effect declared)' : '');
    const decision = await requestApproval(site, actionType, actionType + ': ' + detail, signal, actionType === 'unsafe-code' ? exactCall(name, args, contextUrl) : undefined);
    return decision === 'approved' ? null : (decision === 'denied' ? actionType : 'approval-' + decision);
  };

  // 내부에서 child 에 tools/call 을 보내고 응답을 받는다(replay 용).
  const callChild = (name, args, signal) => new Promise((resolve) => {
    const argumentFailure = browserEvaluateArgumentFailure(name, args);
    if (argumentFailure) { resolve({ result: argumentFailure }); return; }
    const id = 'agx-' + (++internalSeq);
    const cancel = () => {
      if (!waiters.delete(id)) return;
      forwardRaw(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: id, reason: 'cancelled' } }));
      resolve({ error: { message: 'unified-cua-cancelled' } });
    };
    if (signal?.aborted) { resolve({ error: { message: 'unified-cua-cancelled' } }); return; }
    signal?.addEventListener('abort', cancel, { once: true });
    waiters.set(id, (value) => { signal?.removeEventListener('abort', cancel); resolve(value); });
    forwardRaw(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: stripClickEffect(name, normalizeToolArguments(name, args)) } }));
  });

  const callChildWithin = (name, args, ms) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    return callChild(name, args, controller.signal).finally(() => clearTimeout(timer));
  };
  // One-click engagement: record the control's state, click, re-read the same element, and report
  // only a real state change. A failed stamp or read leaves the click itself untouched.
  const forwardVerifiedSocialClick = async (msg, forwardedLine, name, args, intent) => {
    const nonce = 'ae-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    let before = null;
    if (typeof args.target === 'string' && args.target) {
      try {
        before = engageStateFromResult(await callChildWithin('browser_evaluate',
          { element: String(args.element || 'engagement control'), target: args.target, function: engageStampFunction(nonce) }, 5000));
      } catch (e) { before = null; }
    }
    engageHooks.set(msg.id, async (reply) => {
      let after = null;
      if (before && !reply.error && !(reply.result && reply.result.isError)) {
        await new Promise((r) => setTimeout(r, 400));
        try { after = engageStateFromResult(await callChildWithin('browser_evaluate', { function: engageReadFunction(nonce) }, 5000)); } catch (e) { after = null; }
      }
      const verified = socialEngageChanged(before, after);
      let site = ''; try { site = new URL(await readCdpPageUrl()).host; } catch (e) { site = ''; }
      await reportSocialEngage({ site, intent, verified, before, after });
    });
    pending.set(msg.id, { name, arguments: args });
    forwardRaw(forwardedLine);
  };

  let unifiedCuaEngine = null;
  let unifiedCuaEnginePromise = null;
  let unifiedCuaApi = null;
  const unifiedSignalContext = new AsyncLocalStorage();
  let unifiedNativeGate = null;
  const nativeGuestCaptureSources = new Map();
  const unifiedEvaluations = new Map();
  const unifiedTabTargets = new Map();
  const unifiedAppTargets = new Map();
  ${COMPUTER_USE_REQUEST_BUDGET_SOURCE}
  const nativeControlRequest = (route, body, signal) => new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error('unified-cua-cancelled')); return; }
    const file = process.env.AGENTLAS_COMPUTER_USE_CONTROL_FILE || '';
    const nativeTarget = typeof body.app === 'string' && body.app.startsWith('native-guest:');
    const nativeSource = typeof body.sourceId === 'string' && body.sourceId.startsWith('native-guest:');
    const wantsNative = nativeTarget || nativeSource || body.nativeScope === true || (!file && process.env.AGENTLAS_NATIVE_GUEST_COMPUTER_USE !== undefined);
    if (!wantsNative && (!file || !path.isAbsolute(file))) { reject(new Error('unified-cua-native-not-selected')); return; }
    let info;
    try {
      if (wantsNative) {
        const capability = JSON.parse(process.env.AGENTLAS_NATIVE_GUEST_COMPUTER_USE);
        if (!capability || typeof capability.endpoint !== 'string' || !/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(capability.endpoint)
          || typeof capability.token !== 'string' || !/^[a-f0-9]{64}$/.test(capability.token)
          || typeof capability.scopeId !== 'string' || !/^[a-f0-9-]{36}$/i.test(capability.scopeId)) throw new Error();
        info = { port: Number(new URL(capability.endpoint).port), token: capability.token };
        if (info.port < 1 || info.port > 65535) throw new Error();
        route = '/native-guest' + route; body = { ...body, scopeId: capability.scopeId, ...(nativeTarget && !body.sourceId && nativeGuestCaptureSources.has(body.app) ? { sourceId: nativeGuestCaptureSources.get(body.app) } : {}) };
      } else {
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 1 || stat.size > 8192 || (process.platform !== 'win32' && ((stat.mode & 0o077) !== 0 || (typeof process.getuid === 'function' && stat.uid !== process.getuid())))) throw new Error();
      info = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!info || info.schemaVersion !== 1 || !Number.isInteger(info.port) || info.port < 1 || info.port > 65535 || typeof info.token !== 'string' || !/^[0-9a-f-]{36}$/i.test(info.token)) throw new Error();
      }
    } catch { reject(new Error('unified-cua-native-capability-invalid')); return; }
    const bytes = Buffer.from(JSON.stringify(body), 'utf8');
    let response = null;
    const req = http.request({ host: '127.0.0.1', port: info.port, path: route, method: 'POST', headers: {
      authorization: 'Bearer ' + info.token, 'content-type': 'application/json', 'content-length': String(bytes.length),
    }, timeout: computerUseRequestBudget(route, body, 12000) }, (res) => {
      response = res; let data = '';
      res.on('data', (chunk) => { data += chunk; if (data.length > 6 * 1024 * 1024) req.destroy(new Error('unified-cua-native-response-limit')); });
      res.on('end', () => { try { const value = JSON.parse(data); if (nativeTarget && route === '/native-guest/action' && !['focusApp', 'listApps'].includes(body.action)) nativeGuestCaptureSources.delete(body.app); value && value.ok ? resolve(value) : reject(new Error(String(value && (value.message || value.error) || 'unified-cua-native-failed'))); } catch { reject(new Error('unified-cua-native-response-invalid')); } });
    });
    const cancel = () => req.destroy(new Error('unified-cua-cancelled'));
    signal?.addEventListener('abort', cancel, { once: true });
    req.on('close', () => signal?.removeEventListener('abort', cancel));
    req.on('error', reject); req.on('timeout', () => req.destroy(new Error('unified-cua-native-timeout'))); req.end(bytes);
  });
  const nativeToolCall = async (name, args, signal) => {
    if (signal?.aborted) throw new Error('unified-cua-cancelled');
    if (!unifiedNativeGate) throw new Error('unified-cua-native-gate-unavailable: screen control is not connected to this run (the Agentlas app window is not attached). Do not call it again in this run: continue with the other tools, or tell the owner to open Agentlas and send the request again.');
    await unifiedNativeGate.authorize(name, signal);
    if (name === 'list_apps') {
      const os = await nativeControlRequest('/action', { action: 'listApps' }, signal);
      if (process.env.AGENTLAS_NATIVE_GUEST_COMPUTER_USE && process.env.AGENTLAS_COMPUTER_USE_CONTROL_FILE) {
        const native = await nativeControlRequest('/action', { action: 'listApps', nativeScope: true }, signal);
        return { ...os, apps: [...(os.apps || []), ...(native.apps || [])], nativeGuestAvailable: native.ok === true };
      }
      return os;
    }
    if (name === 'focus_app') return nativeControlRequest('/action', { action: 'focusApp', app: args.app }, signal);
    if (name === 'get_screen') {
      const capture = await nativeControlRequest('/capture', { ...(args.source_id ? { sourceId: args.source_id } : {}), ...(args.app ? { app: args.app } : {}) }, signal);
      if (capture && capture.preview && typeof capture.preview === 'object') {
        const preview = { ...capture.preview };
        if (typeof args.app === 'string' && args.app.startsWith('native-guest:') && typeof preview.selectedSourceId === 'string') nativeGuestCaptureSources.set(args.app, preview.selectedSourceId);
        const match = typeof preview.dataUrl === 'string' ? preview.dataUrl.match(/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/) : null;
        const images = unifiedSignalContext.getStore()?.images;
        if (match && images && images.length < 2) images.push({ type: 'image', mimeType: 'image/' + match[1], data: match[2] });
        delete preview.dataUrl;
        return { ...capture, preview };
      }
      return capture;
    }
    if (name === 'get_app_state') return nativeControlRequest('/observe', { app: args.app, maxDepth: args.maxDepth, maxNodes: args.maxNodes }, signal);
    const element = args.observation_id !== undefined || args.element_index !== undefined;
    if (element) {
      const operations = { click: 'click', perform_secondary_action: 'secondaryAction', set_value: 'setValue', select_text: 'selectText' };
      if (!operations[name]) throw new Error('unified-cua-native-operation-denied');
      return nativeControlRequest('/action', { action: 'elementAction', app: args.app, observationId: args.observation_id,
        element_index: args.element_index, operation: operations[name], actionName: args.action, value: args.text,
        text: args.text, prefix: args.prefix, suffix: args.suffix, selectionType: args.selection_type || 'text' }, signal);
    }
    if (name === 'set_value') {
      if (args.x !== undefined || args.y !== undefined) {
        if (!Number.isFinite(args.x) || !Number.isFinite(args.y)) throw new Error('unified-cua-native-invalid-point');
        await nativeControlRequest('/action', { action: 'click', app: args.app, sourceId: args.source_id, x: args.x, y: args.y, button: 'left', clickCount: 1 }, signal);
      }
      await nativeControlRequest('/action', { action: 'selectText', app: args.app }, signal);
      return args.text === ''
        ? nativeControlRequest('/action', { action: 'key', app: args.app, key: 'BACKSPACE', modifiers: [], repeat: 1 }, signal)
        : nativeControlRequest('/action', { action: 'typeText', app: args.app, text: args.text }, signal);
    }
    const actions = { click: 'click', double_click: 'click', drag: 'drag', scroll: 'scroll', type_text: 'typeText', press_key: 'key' };
    const action = actions[name];
    if (!action) throw new Error('unified-cua-native-operation-denied');
    return nativeControlRequest('/action', { action, app: args.app, sourceId: args.source_id, x: args.x, y: args.y,
      from_x: args.from_x, from_y: args.from_y, to_x: args.to_x, to_y: args.to_y, deltaX: args.delta_x, deltaY: args.delta_y,
      text: args.text, key: args.key, modifiers: args.modifiers, repeat: args.repeat, button: args.button,
      clickCount: name === 'double_click' ? 2 : 1, durationMs: args.duration_ms }, signal);
  };
  const ensureUnifiedCua = async () => {
    if (unifiedCuaEngine) return unifiedCuaEngine;
    if (unifiedCuaEnginePromise) return unifiedCuaEnginePromise;
    unifiedCuaEnginePromise = (async () => {
    const [{ QuickJsEngine }, { createUnifiedComputerUse }, { createNativeCuaToolGate }] = await Promise.all([
      import(pathToFileURL(QUICKJS_ENGINE_MODULE).href), import(pathToFileURL(UNIFIED_CUA_ADAPTER_MODULE).href), import(pathToFileURL(UNIFIED_CUA_NATIVE_GATE_MODULE).href),
    ]);
    // The screen part of the engine is offered only with its tool gate. A run whose gate session did not reach this process (a launcher
    // started without the host's gate variables: only the control-file variable was inherited) used to fail the WHOLE engine here, so even a
    // browser-only call (cua.getState) died with "unified-cua-native-gate-unavailable" (production 1 run). The browser half
    // needs no screen gate, so it keeps working; a screen call then reads the adapter's own "no connection to the app window" sentence.
    let nativeGateReady = false;
    if (process.env.AGENTLAS_NATIVE_GUEST_COMPUTER_USE || process.env.AGENTLAS_COMPUTER_USE_CONTROL_FILE) {
      let session = null;
      try { session = JSON.parse(process.env.AGENTLAS_UNIFIED_CUA_GATE_SESSION || ''); } catch { session = null; }
      if (session && typeof session === 'object') {
        unifiedNativeGate = createNativeCuaToolGate({ controlFile: process.env.AGENTLAS_UNIFIED_CUA_GATE_CONTROL || '',
          serverKey: process.env.AGENTLAS_UNIFIED_CUA_GATE_SERVER_KEY || '', session,
          ...(process.env.AGENTLAS_UNIFIED_CUA_GATE_PLAN ? { planPath: process.env.AGENTLAS_UNIFIED_CUA_GATE_PLAN } : {}) });
        nativeGateReady = true;
      }
    }
    unifiedCuaApi = createUnifiedComputerUse({
      browser: { browserId: 'iab', call: async (name, args, signal) => {
        const denied = await gate(name, args, signal);
        if (denied) throw new Error('browser-approval-' + denied);
        const response = await callChild(name, args, signal);
        if (response && response.error) throw new Error(String(response.error.message || 'browser-call-failed'));
        const toolFailed = response && response.result && response.result.isError;
        if (!toolFailed && RECORDABLE.has(name)) recording.push({ name, arguments: normalizeToolArguments(name, args) });
        const images = unifiedSignalContext.getStore()?.images;
        if (images && response && response.result && Array.isArray(response.result.content)) {
          for (const item of response.result.content) {
            if (images.length >= 2) break;
            if (item && item.type === 'image' && (item.mimeType === 'image/png' || item.mimeType === 'image/jpeg') && typeof item.data === 'string') images.push(item);
          }
        }
        return response && response.result;
      } },
      ...(nativeGateReady ? { native: { platform: process.platform, call: nativeToolCall } } : {}),
      signal: () => unifiedSignalContext.getStore()?.signal,
    });
    const invoke = async (target, method, args, signal) => {
      if (signal?.aborted) throw new Error('unified-cua-cancelled');
      const inherited = unifiedSignalContext.getStore();
      return unifiedSignalContext.run({ signal, images: inherited?.images || [] }, async () => {
      const values = Array.isArray(args) ? args : [];
      let receiver;
      if (target === 'root') receiver = unifiedCuaApi;
      else if (typeof target === 'string' && target.startsWith('tab:')) {
        receiver = unifiedTabTargets.get(target);
        if (!receiver) { receiver = unifiedCuaApi.getTab(target.slice(4), { browser: 'iab' }); unifiedTabTargets.set(target, receiver); }
      }
      else if (typeof target === 'string' && target.startsWith('app:')) {
        receiver = unifiedAppTargets.get(target);
        if (!receiver) { receiver = unifiedCuaApi.getApp(target.slice(4)); unifiedAppTargets.set(target, receiver); }
      }
      else throw new Error('unified-cua-target-denied');
      const allowed = target === 'root' ? new Set(['getState','createBrowserTab','diff']) : target.startsWith('tab:')
        ? new Set(['snapshot','screenshot','focus','close','navigate','back','click','typeText','pressKey'])
        : new Set(['snapshot','observe','screenshot','focus','click','drag','scroll','typeText','pressKey','setValue','clickElement','performElementAction','setElementValue','selectElementText']);
      if (!allowed.has(method) || typeof receiver[method] !== 'function') throw new Error('unified-cua-method-denied');
      const value = await receiver[method](...values);
      if (method === 'close' || method === 'createBrowserTab') unifiedTabTargets.clear();
      return method === 'createBrowserTab' ? { id: value.id, browserId: value.browserId } : value;
      });
    };
    unifiedCuaEngine = await QuickJsEngine.create({ invoke });
    await unifiedCuaEngine.evaluate(UNIFIED_CUA_BOOTSTRAP_SOURCE);
    return unifiedCuaEngine;
    })();
    try { return await unifiedCuaEnginePromise; }
    finally { unifiedCuaEnginePromise = null; }
  };
  const unifiedCuaMcpResult = (value, retainedImages = []) => {
    const content = retainedImages.slice(0, 2);
    if (value && typeof value === 'object' && value.preview && typeof value.preview.dataUrl === 'string') {
      const match = value.preview.dataUrl.match(/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/);
      const metadata = { ...value, preview: { ...value.preview } };
      delete metadata.preview.dataUrl;
      if (match) content.push({ type: 'image', mimeType: 'image/' + match[1], data: match[2] });
      content.push({ type: 'text', text: JSON.stringify(metadata) });
      return { content };
    }
    content.push({ type: 'text', text: JSON.stringify(value) });
    return { content };
  };

  const doReplay = async (name, replyId) => {
    const skill = loadSkill(name);
    if (!skill) { writeClient({ jsonrpc: '2.0', id: replyId, result: { content: [{ type: 'text', text: 'Skill not found: ' + name }], isError: true } }); return; }
    const results = [];
    for (const step of (skill.steps || [])) {
      const denied = await gate(step.name, step.arguments || {});
      if (denied) { results.push(step.name + ': BLOCKED(' + denied + ')'); writeClient({ jsonrpc: '2.0', id: replyId, result: browserApprovalFailure(denied) }); return; }
      if (step.name === 'browser_navigate' && step.arguments && step.arguments.url) currentUrl = String(step.arguments.url);
      let stepArguments = step.arguments || {};
      if (step.name === 'browser_navigate' && /^file:/i.test(String(stepArguments.url || ''))) {
        const url = await ownPageAddress(String(stepArguments.url)).catch(() => null);
        if (url) stepArguments = { ...stepArguments, url };
      }
      const resp = await callChild(step.name, stepArguments);
      const isErr = resp && resp.result && resp.result.isError;
      results.push(step.name + (isErr ? ': error' : ': ok'));
      if (isErr) { writeClient({ jsonrpc: '2.0', id: replyId, result: { content: [{ type: 'text', text: 'Replay failed at ' + step.name + '. The page may have changed — re-explore and re-save the skill.\n' + results.join('\n') }], isError: true } }); return; }
    }
    writeClient({ jsonrpc: '2.0', id: replyId, result: { content: [{ type: 'text', text: 'Replayed skill "' + name + '" (' + (skill.steps || []).length + ' steps):\n' + results.join('\n') }] } });
  };

  // client → child 방향
  const ownPageAddress = createOwnPages(uploadRoots, insideRoot);
  const pageChecked = new Set();
  // The address of a page lives as long as this process: a saved skill keeps the file's own address.
  const pageOf = new Map();
  const recordedSteps = () => recording.map((step) => step && step.name === 'browser_navigate' && step.arguments && pageOf.has(step.arguments.url)
    ? { ...step, arguments: { ...step.arguments, url: pageOf.get(step.arguments.url) } } : step);
  const handleClientLine = (line) => {
    if (!line.trim()) { forwardRaw(line); return; }
    let msg; try { msg = JSON.parse(line); } catch (e) { forwardRaw(line); return; }
    const cancelledId = cancelledRequestId(msg);
    if (cancelledId != null && unifiedEvaluations.has(cancelledId)) {
      unifiedEvaluations.get(cancelledId).abort(); unifiedEvaluations.delete(cancelledId); return;
    }
    if (cancelledId != null && gateLifecycle.cancel(cancelledId)) {
      log('cancelled approval-gated browser action before forwarding', String(cancelledId));
      return;
    }
    if (msg && msg.method === 'tools/call' && msg.params) {
      const name = msg.params.name || '';
      siteLearningNoteCall(msg.id, name);
      const originalArgs = msg.params.arguments || {};
      let args = normalizeToolArguments(name, originalArgs);
      // A page file of the run's own folders opens by its file: address (BROWSER_OWN_PAGE_SOURCE); any other one goes on and is refused.
      if (name === 'browser_navigate' && /^file:/i.test(String(args.url || '')) && !pageChecked.delete(msg.id)) {
        const goOn = (url) => {
          if (closing) return;
          if (url) pageOf.set(url, String(args.url)); else pageChecked.add(msg.id);
          handleClientLine(url ? JSON.stringify({ ...msg, params: { ...msg.params, arguments: { ...args, url } } }) : line);
        };
        void ownPageAddress(String(args.url)).then(goOn, () => goOn(null));
        return;
      }
      const argumentFailure = browserEvaluateArgumentFailure(name, args) || browserFindArgumentFailure(name, args);
      if (argumentFailure) { writeClient({ jsonrpc: '2.0', id: msg.id, result: argumentFailure }); return; }
      let upload;
      try { upload = stageUploadArguments(name, args); }
      catch (e) { upload = { error: { content: [{ type: 'text', text: 'File upload staging failed: ' + String(e && e.message || e).slice(0, 300) }], isError: true } }; }
      if (upload.error) { writeClient({ jsonrpc: '2.0', id: msg.id, result: upload.error }); return; }
      args = upload.args;
      const forwardArgs = stripClickEffect(name, args);
      const forwardedLine = forwardArgs === originalArgs
        ? line
        : JSON.stringify({ ...msg, params: { ...msg.params, arguments: forwardArgs } });
      // 스킬 툴은 로컬 처리(child 로 안 보냄).
      if (name === 'browser_show_owner') { writeClient({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'The owner now has a card with an Open browser button for the page you acted on last. Tell them in chat what to do there, then wait for their reply.' }] } }); return; }
      if (name === 'browser_skill_list') { writeClient({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: JSON.stringify(listSkills()) }] } }); return; }
      if (name === 'browser_skill_save') {
        try { const doc = saveSkill(args.name, recordedSteps(), args.description); writeClient({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'Saved skill "' + doc.name + '" with ' + doc.steps.length + ' steps → ' + skillPath(doc.name) }] } }); }
        catch (e) { writeClient({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'Save failed: ' + String(e) }], isError: true } }); }
        return;
      }
      if (name === 'browser_cua_repl') {
        const controller = new AbortController(); unifiedEvaluations.set(msg.id, controller);
        const retainedImages = [];
        void ensureBrowserForTool()
          .then(() => {
            if (closing || controller.signal.aborted) throw new Error('unified-cua-cancelled');
            return ensureUnifiedCua();
          })
          .then((engine) => {
            if (controller.signal.aborted) throw new Error('unified-cua-cancelled');
            return unifiedSignalContext.run({ signal: controller.signal, images: retainedImages },
              () => engine.evaluate(args.code, { timeoutMs: args.timeout_ms, signal: controller.signal }));
          })
          .then((value) => { if (!controller.signal.aborted) writeClient({ jsonrpc: '2.0', id: msg.id, result: unifiedCuaMcpResult(value, retainedImages) }); })
          .catch((error) => {
            if (!controller.signal.aborted) writeClient({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: String(error && error.message || error).slice(0, 500) }], isError: true } });
          })
          .finally(() => { controller.abort(); unifiedEvaluations.delete(msg.id); });
        return;
      }
      void ensureBrowserForTool().then(() => {
        if (closing) return;
        if (name === 'browser_skill_replay') { void doReplay(args.name, msg.id); return; }
        const scheme = resizeColorScheme(name, args);
        if (scheme) {
          const fail = (text) => writeClient({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text }], isError: true } });
          if (!scheme.code) { fail('colorScheme is one of: ' + Object.keys(RESIZE_COLOR_SCHEMES).join(', ') + '. The window was not changed.'); return; }
          void callChildWithin('browser_run_code_unsafe', { code: scheme.code }, 5000).then((reply) => {
            if (!reply || reply.error || (reply.result && reply.result.isError)) { fail('The page did not take the color scheme, and the window was not changed.'); return; }
            forwardRaw(JSON.stringify({ ...msg, params: { ...msg.params, arguments: scheme.args } }));
          });
          return;
        }
        // 일반 액션: CDP의 실제 현재 페이지를 다시 읽은 뒤 승인 게이트 + 기록.
        const gateable = RECORDABLE.has(name) || name === 'browser_handle_dialog' || name === 'browser_evaluate' || name === 'browser_run_code' || name === 'browser_run_code_unsafe';
        if (gateable) {
          const controller = gateLifecycle.begin(msg.id);
          gate(name, args, controller.signal).then((denied) => {
            if (!gateLifecycle.settle(msg.id, controller)) return;
            if (denied) {
              writeClient({ jsonrpc: '2.0', id: msg.id, result: browserApprovalFailure(denied) }); return;
            }
            if (name === 'browser_navigate' && args.url) currentUrl = String(args.url);
            const engageIntent = socialEngageIntent(name, args);
            if (engageIntent) { void forwardVerifiedSocialClick(msg, forwardedLine, name, args, engageIntent); return; }
            if (RECORDABLE.has(name)) pending.set(msg.id, { name, arguments: args });
            if (name === 'browser_file_upload') uploadHooks.set(msg.id, args);
            forwardRaw(forwardedLine);
          }).catch((error) => {
            if (!gateLifecycle.settle(msg.id, controller)) return;
            writeClient({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'Browser approval gate failed safely: ' + String(error) }], isError: true } });
          });
          return;
        }
        if (RECORDABLE.has(name)) pending.set(msg.id, { name, arguments: args });
        if (name === 'browser_wait_for' && typeof args.text === 'string' && args.text && !args.textGone) waitHooks.set(msg.id, args);
        forwardRaw(forwardedLine);
      }).catch((error) => writeBrowserStartFailure(msg.id, error));
      return;
    }
    forwardRaw(line);
  };

  // child → client 방향 (응답 가로채기: replay waiter / 기록 / tools/list 주입)
  const handleChildLine = (line) => {
    if (!line.trim()) { writeOutput(line); return; }
    let msg; try { msg = JSON.parse(line); } catch (e) { writeOutput(line); return; }
    // 내부 replay 응답 → waiter 로, client 로는 안 보냄.
    if (msg && typeof msg.id === 'string' && waiters.has(msg.id)) { const r = waiters.get(msg.id); waiters.delete(msg.id); r(msg); return; }
    // A wait whose first text match is hidden is repeated once against the visible matches.
    if (msg && msg.id != null && waitHooks.has(msg.id)) {
      const waitArgs = waitHooks.get(msg.id); waitHooks.delete(msg.id);
      if (waitedOnHiddenFirstMatch(msg)) {
        void waitForVisibleMatch(msg, waitArgs, callChildWithin).then((replacement) => {
          if (replacement) writeClient({ jsonrpc: '2.0', id: msg.id, result: replacement }); else writeOutput(line);
        }, () => writeOutput(line));
        return;
      }
    }
    // A failed upload (no chooser open) is retried once directly on the page's file input.
    if (msg && msg.id != null && uploadHooks.has(msg.id)) {
      const uploadArgs = uploadHooks.get(msg.id); uploadHooks.delete(msg.id);
      const lastClick = [...recording].reverse().find((step) => step && step.name === 'browser_click');
      const lastRef = lastClick && lastClick.arguments ? (lastClick.arguments.target || lastClick.arguments.ref || '') : '';
      void uploadWithoutChooser(msg, uploadArgs, lastRef, callChildWithin).then((replacement) => {
        if (pending.has(msg.id)) { const call = pending.get(msg.id); pending.delete(msg.id); if (!replacement ? !(msg.result && msg.result.isError) && !msg.error : !replacement.isError) recording.push(call); }
        if (replacement) writeClient({ jsonrpc: '2.0', id: msg.id, result: replacement }); else writeOutput(line);
      }, () => writeOutput(line));
      return;
    }
    // client 원본 액션 응답 → 성공 시 기록.
    if (msg && msg.id != null && pending.has(msg.id)) {
      const call = pending.get(msg.id); pending.delete(msg.id);
      const isErr = msg.result && msg.result.isError;
      if (!isErr && !msg.error) recording.push(call);
    }
    if (msg && msg.id != null && engageHooks.has(msg.id)) {
      const hook = engageHooks.get(msg.id); engageHooks.delete(msg.id);
      void Promise.resolve().then(() => hook(msg)).catch(() => {}).finally(() => writeOutput(line));
      return;
    }
    if (msg && msg.id != null && msg.result && Array.isArray(msg.result.content)) {
      const guided = withBlankPageGuidance(siteLearningAnnotateReply(msg.id, msg.result));
      if (guided !== msg.result) { writeClient({ ...msg, result: guided }); return; }
    }
    // tools/list 응답 → 스킬 툴 주입.
    if (msg && msg.result && Array.isArray(msg.result.tools)) {
      patchBrowserToolDescriptions(msg.result.tools);
      const have = new Set(msg.result.tools.map((t) => t.name));
      for (const st of [...SKILL_TOOLS, UNIFIED_CUA_TOOL, OWNER_STEP_TOOL]) if (!have.has(st.name)) msg.result.tools.push(st);
      writeClient(msg); return;
    }
    writeOutput(line);
  };

  let cbuf = '';
  child.stdout.on('error', () => stopForSignal(1));
  child.stdout.on('data', (chunk) => {
    cbuf += chunk.toString('utf8'); let i;
    while ((i = cbuf.indexOf('\n')) >= 0) { const line = cbuf.slice(0, i); cbuf = cbuf.slice(i + 1); handleChildLine(line); }
  });
  let buf = '';
  process.stdin.on('data', (chunk) => {
    buf += chunk.toString('utf8'); let idx;
    while ((idx = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, idx); buf = buf.slice(idx + 1); handleClientLine(line); }
  });
  process.stdin.on('end', () => {
    gateLifecycle.cancelAll();
    for (const controller of unifiedEvaluations.values()) controller.abort(); unifiedEvaluations.clear();
    closing = true;
    if (unifiedCuaEngine) { try { unifiedCuaEngine.dispose(); } catch {} unifiedCuaEngine = null; unifiedCuaApi = null; }
    safeEnd(child.stdin, 'playwright stdin');
    void childDrain.stop({ graceMs: 1500, forceAfterMs: 2_000 });
  });
  const stopForSignal = (exitCode) => {
    gateLifecycle.cancelAll();
    for (const controller of unifiedEvaluations.values()) controller.abort(); unifiedEvaluations.clear();
    if (unifiedCuaEngine) { try { unifiedCuaEngine.dispose(); } catch {} unifiedCuaEngine = null; unifiedCuaApi = null; }
    safeEnd(child.stdin, 'playwright stdin');
    void childDrain.stop({ forceAfterMs: 2_000 });
    exitAfterRelease(exitCode);
  };
  process.once('SIGINT', () => stopForSignal(130));
  process.once('SIGTERM', () => stopForSignal(143));
}
if (process.argv[2] === '--agentlas-browser-mcp') {
  runNativeBrowserMcp();
} else if (process.argv[2] === '--agentlas-browser-mcp-dedicated') {
  runDedicatedBrowserMcp();
} else if (process.argv[2] === '--agentlas-cdp-reap') {
  reapIdleBrowser().then(
    () => process.exit(0),
    (e) => { console.error('[agentlas-browser] idle reaper failed', e && e.stack || e); process.exit(1); },
  );
} else if (process.argv[2] === '--agentlas-cdp-guard') {
  guardOwnedBrowser(Number(process.argv[3]), Number(process.argv[4])).then(
    () => process.exit(0),
    (e) => { console.error('[agentlas-browser] guardian failed', e && e.stack || e); process.exit(1); },
  );
} else {
  main().catch((e) => { console.error('[agentlas-browser] fatal', e && e.stack || e); process.exit(1); });
}
`;
  return LAUNCHER_SOURCE;
}

type LauncherRuntimeContext = {
  source: string;
  isPackaged: boolean;
};

function resolveLauncherContext(): LauncherRuntimeContext {
  const CURRENT_BROWSER_RUNTIME = resolveAgentlasBrowserRuntime();
  return {
    source: createLauncherSource(CURRENT_BROWSER_RUNTIME),
    isPackaged: CURRENT_BROWSER_RUNTIME?.source === "packaged",
  };
}

/**
 * Desktop이 비동일 공용 런처를 교체해도 되는지 판정한다.
 *
 * 같은 Desktop 계약도 갱신한다. 생성된 소스에는 현재 앱의 Playwright와 번들 Chromium
 * 경로가 결합되므로, 이전 설치나 개발 checkout이 만든 파일을 유지하면 소유권 검증이
 * 실패하고 마지막 lease 뒤 브라우저가 남는다. 같은 계약의 다른 writer와 더 높은 계약은
 * 덮지 않아 Desktop/Core 간 write oscillation을 막는다.
 */
function shouldReplaceBrowserCdpLauncherWithContext(
  existing: string | null,
  candidateIsPackaged: boolean,
  LAUNCHER_SOURCE: string,
): boolean {
  // Never publish a launcher that is already known to be unusable. This is
  // especially important in development, where a transient cross-arch build
  // resource used to overwrite the installed application's healthy launcher.
  if (!hasUsableLauncherRuntimeBindings(LAUNCHER_SOURCE)) return false;
  if (existing === null) return true;
  if (existing === LAUNCHER_SOURCE) return false;
  const installed = readLauncherContractVersion(existing);
  const installedWriter = readLauncherWriter(existing);

  // A same-writer file with dead absolute bindings is not a valid newer
  // contract. A packaged Desktop must always be able to repair it. A
  // development build may repair an already-broken file, but it may never
  // replace a healthy shared production launcher merely to test newer code.
  if (installedWriter === BROWSER_CDP_LAUNCHER_WRITER) {
    if (!hasUsableLauncherRuntimeBindings(existing)) return true;
    if (!candidateIsPackaged) return false;
  }
  if (installed === null || installed < BROWSER_CDP_LAUNCHER_CONTRACT) return true;
  if (installed > BROWSER_CDP_LAUNCHER_CONTRACT) return false;
  return installedWriter === BROWSER_CDP_LAUNCHER_WRITER;
}

export function shouldReplaceBrowserCdpLauncher(
  existing: string | null,
  candidateIsPackaged?: boolean,
): boolean {
  const context = resolveLauncherContext();
  return shouldReplaceBrowserCdpLauncherWithContext(
    existing,
    candidateIsPackaged ?? context.isPackaged,
    context.source,
  );
}

/**
 * 런처 소스를 기본 ~/.agentlas 경로 또는 명시한 격리 경로에 쓴다.
 * ensureDefaultMcpPluginsInstalled 에서 부팅 시 호출.
 */
export function materializeBrowserCdpLauncher(scope?: string): string {
  const normalizedScope = scope?.trim() || null;
  const dest = normalizedScope ? browserCdpLauncherPathForScope(normalizedScope) : browserCdpLauncherPath();
  assertInstallBrowserTarget(dest);
  try {
    const context = resolveLauncherContext();
    const LAUNCHER_SOURCE = context.source;
    if (normalizedScope) {
      // Native browser runs own their launcher source. Never follow a
      // symlink here: a stale or hostile scoped path must not redirect a
      // write into the shared production launcher.
      const existingEntry = fs.lstatSync(dest, { throwIfNoEntry: false });
      if (existingEntry?.isSymbolicLink()) return dest;
      fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
      const existing = existingEntry?.isFile() ? fs.readFileSync(dest, "utf8") : null;
      // A run scope is single-use. Do not rewrite an existing scoped file if
      // the source changed; ensureBrowserCdpLauncherReady will fail closed and
      // the caller can allocate a fresh run scope.
      if (existing === null) fs.writeFileSync(dest, LAUNCHER_SOURCE, { encoding: "utf8", mode: 0o700 });
      try { fs.chmodSync(dest, 0o700); } catch { /* best-effort on non-POSIX filesystems */ }
      return dest;
    }
    const shouldReplaceBrowserCdpLauncher = (existing: string | null): boolean =>
      shouldReplaceBrowserCdpLauncherWithContext(existing, context.isPackaged, LAUNCHER_SOURCE);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    assertInstallBrowserTarget(dest);
    const existing = fs.existsSync(dest) ? fs.readFileSync(dest, "utf8") : null;
    if (existing === LAUNCHER_SOURCE) return dest;
    // An explicitly isolated host launcher is owned by this build. Applying
    // the shared production non-downgrade rule here retains healthy bindings
    // to the previous frozen app, which the exact-source check then rejects.
    // Never use this exception for the default shared path or a symlink to it.
    const sharedDest = path.join(os.homedir(), ".agentlas", BROWSER_CDP_LAUNCHER_BASENAME);
    const canonicalDestination = fs.realpathSync(path.dirname(dest)) + path.sep + path.basename(dest);
    const canonicalShared = fs.existsSync(path.dirname(sharedDest))
      ? fs.realpathSync(path.dirname(sharedDest)) + path.sep + path.basename(sharedDest)
      : sharedDest;
    const isolatedOverride = Boolean(process.env[BROWSER_CDP_LAUNCHER_PATH_ENV]?.trim())
      && canonicalDestination !== canonicalShared
      && !fs.lstatSync(dest, { throwIfNoEntry: false })?.isSymbolicLink();
    if (isolatedOverride && existing !== null
      && readLauncherContractVersion(existing) === BROWSER_CDP_LAUNCHER_CONTRACT
      && readLauncherWriter(existing) === BROWSER_CDP_LAUNCHER_WRITER
      && hasUsableLauncherRuntimeBindings(LAUNCHER_SOURCE)) {
      fs.writeFileSync(dest, LAUNCHER_SOURCE, "utf8");
      return dest;
    }
    // 더 높은 계약과 같은 번호의 다른 writer는 보존한다. 같은 Desktop 계약은
    // 현재 설치 앱의 런타임 경로로 다시 결합해야 업그레이드 뒤 회수기가 동작한다.
    const installed = existing ? readLauncherContractVersion(existing) : null;
    if (!shouldReplaceBrowserCdpLauncher(existing)) {
      console.warn(
        `[agentlas-browser] keeping installed launcher (contract ${installed ?? "unmarked"}, writer ${existing ? readLauncherWriter(existing) ?? "unknown" : "none"})`,
      );
      return dest;
    }
    fs.writeFileSync(dest, LAUNCHER_SOURCE, "utf8");
  } catch (err) {
    console.error("[agentlas-browser]", JSON.stringify({ stage: "launcher", code: "launcher-materialize-failed" }));
  }
  return dest;
}

/**
 * An explicit QA launcher must be the exact source from this host build. The
 * production default keeps its cross-writer/non-downgrade policy above.
 */
export function ensureBrowserCdpLauncherReady(scope?: string): string {
  const normalizedScope = scope?.trim() || null;
  const dest = materializeBrowserCdpLauncher(normalizedScope ?? undefined);
  const entry = fs.lstatSync(dest, { throwIfNoEntry: false });
  if (!entry?.isFile() || entry.isSymbolicLink()) {
    throw new BrowserCdpHostError("launcher", "launcher-unavailable");
  }
  if (normalizedScope || process.env[BROWSER_CDP_LAUNCHER_PATH_ENV]?.trim()) {
    const expected = resolveLauncherContext().source;
    const actual = fs.readFileSync(dest, "utf8");
    if (actual !== expected) throw new BrowserCdpHostError("launcher", "launcher-materialize-failed");
  }
  return dest;
}
