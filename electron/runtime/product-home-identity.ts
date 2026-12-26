/**
 * Is this path one of Agentlas' own product homes? Product CLI runs get a mirror of the person's config folder
 * (codex/claude/kimi/cursor/copilot/grok/agy product homes), and their environment points at it (CODEX_HOME,
 * CLAUDE_CONFIG_DIR, HOME for grok/agy, ...).
 *
 * A process that inherits such an environment (Agentlas started again from inside a product run) used to take the mirror
 * for the person's real folder and mirror it once more. Owner Mac, 2026-10-14: codex-product-home/10161a503527{,-isolated}
 * is the mirror of the mirror c183d58fa429-isolated (sha256 of that path), with its own 609 MB state_5.sqlite and 75 MB
 * thread history, 1.48 GB in all (performance review C6, 2026-10-17).
 *
 * The check is structural: the folder itself, or its parent, is a product-home root. No userData comparison, so dev and
 * QA instances' homes count too. A person's own override elsewhere (CODEX_HOME=/opt/codex) is still honoured.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { configuredIdentity } from "../install-identity";
import { sandboxNpmCacheDir, sandboxTmpRoot } from "./sandbox-tool-cache";

export const PRODUCT_HOME_ROOTS: readonly string[] = Object.freeze([
  "codex-product-home", "claude-product-home", "copilot-product-home", "kimi-product-home", "cursor-product-home",
  "grok-product-home", "grok-product-user-home", "agy-product-home",
]);
const ROOTS = new Set(PRODUCT_HOME_ROOTS);

export function isAgentlasProductHome(candidate: string | null | undefined): boolean {
  if (!candidate) return false;
  const resolved = path.resolve(candidate);
  return ROOTS.has(path.basename(resolved)) || ROOTS.has(path.basename(path.dirname(resolved)));
}

/**
 * A product home mirrors a person's own config only inside a configured install: Main and the daemon of an official,
 * local-candidate, QA or dev install configure their identity at startup (install-identity.ts). A host with none (a gate,
 * a script) never mirrors the ACCOUNT's own home or a config folder directly in it (~/.codex, ~/.grok, ~/.claude, ...).
 * Owner Mac, 2026-10-18: ~/Library/Application Support/Electron, the unnamed userData of test hosts, held mirrors of the
 * owner's ~/.codex (8.8 MB, written 10-18 11:29), ~/.grok (10-13), ~/.copilot (10-17) and links to their Claude skills
 * and commands, and a test host ran the agy cleanup on the owner's ~/.gemini file (04:09Z). A temporary HOME is still
 * mirrored, so a gate that names its own HOME keeps working.
 */
export function productHomeRefusedOnThisHost(realDir: string): boolean {
  if (configuredIdentity() !== null) return false;
  let account: string;
  try { account = os.userInfo().homedir; } catch { account = os.homedir(); }
  const resolved = path.resolve(realDir);
  const home = path.resolve(account);
  return resolved === home || path.dirname(resolved) === home;
}

const reported = new Set<string>();
function reportIgnored(variable: string): void {
  if (reported.has(variable)) return;
  reported.add(variable);
  console.warn("[product-home]", JSON.stringify({ code: "product_home_env_ignored", variable }));
}

/** The person's own override of a CLI's config folder, or undefined when unset or inherited from a product run. */
export function personalHomeOverride(env: NodeJS.ProcessEnv, variable: string): string | undefined {
  const value = env[variable];
  if (!value) return undefined;
  if (!isAgentlasProductHome(value)) return value;
  reportIgnored(variable);
  return undefined;
}

/**
 * The home folder a CLI started with `env` reads its config from. Windows: USERPROFILE. The CLIs are Node (os.homedir()),
 * Go (os.UserHomeDir), Rust and Python, and on Windows all of them read USERPROFILE (or the profile API), never HOME;
 * HOME is often set there anyway (Git Bash, MSYS, Cygwin, a roaming H:\ drive), and reading it made the app look in
 * another folder than the CLI (Windows audit 2026-10-24, spawn.md #8, runtimes.md W-09: agy MCP config staged under
 * HOME, kimi sign-in and codex e-mail read from HOME). Elsewhere: HOME. Then os.homedir().
 */
export function cliUserHome(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  return (platform === "win32" ? env.USERPROFILE : env.HOME) || os.homedir();
}

/**
 * `env` with the CLI's home moved to `home`: HOME, and on Windows USERPROFILE too (the variable a Windows CLI reads; a
 * HOME-only override left it in the person's profile, spawn.md #8). The grok and agy product HOMEs use it.
 */
export function withCliUserHome(env: NodeJS.ProcessEnv, home: string, platform: NodeJS.Platform = process.platform): NodeJS.ProcessEnv {
  return platform === "win32" ? { ...env, HOME: home, USERPROFILE: home } : { ...env, HOME: home };
}

/**
 * The person's own home folder. A grok or agy product run sets HOME to a product home, and a process started from it
 * inherits that HOME (os.homedir() reads HOME too). Then the run's recorded real home, else the account's home.
 * On Windows USERPROFILE comes first (cliUserHome: the folder the CLIs read).
 */
export function personalHomeDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  const first = platform === "win32" ? [env.USERPROFILE, env.HOME] : [env.HOME, env.USERPROFILE];
  for (const candidate of [...first, env.AGENTLAS_GROK_REAL_HOME, env.AGENTLAS_AGY_REAL_HOME]) {
    if (!candidate) continue;
    if (!isAgentlasProductHome(candidate)) return candidate;
    reportIgnored("HOME");
  }
  try { return os.userInfo().homedir; } catch { return os.homedir(); }
}

/** A value of this variable that the run did not choose: inherited unchanged from this process and a product home. */
export function inheritedProductHome(env: NodeJS.ProcessEnv, variable: string): boolean {
  const value = env[variable];
  return !!value && value === process.env[variable] && isAgentlasProductHome(value);
}

const PRODUCT_HOME_VARIABLES: readonly string[] = ["CODEX_HOME", "GROK_HOME", "KIMI_CODE_HOME", "CURSOR_CONFIG_DIR", "COPILOT_HOME"];
/** Only a run sets these: its MCP secrets and wires, its shell gate, its memory place, its recorded real home. */
const RUN_ONLY = /^AGENTLAS_(?:MCP_SECRET_[A-F0-9]{32}|MCP_PROXY_[A-Z_]+|MCP_RUN_BINDING|AGY_MCP_[A-Z_]+|AGY_WRITE_ROOTS|(?:AGY|GROK)_REAL_HOME|SHELL_GATE_[A-Z]+|NATIVE_BROWSER_SCOPE|UNTRUSTED_NO_TOOLS|MEMORY_(?:PROJECT_REF|AGENT_FOLDER|PERSONAL_READ))$/;
/** The session a Codex or Antigravity CLI names to the commands it runs: its thread, sandbox, install, server address and token. */
const CLI_SESSION = /^(?:CODEX_(?:THREAD_ID|SANDBOX|SANDBOX_NETWORK_DISABLED|CI|INTERNAL_ORIGINATOR_OVERRIDE|MANAGED_[A-Z_]+)|ANTIGRAVITY_(?:LS_ADDRESS|CSRF_TOKEN|CONVERSATION_ID))$/;
/** Settings a run gets that a person may also set (claude-product-home.ts, foreign-cli-context.ts, antigravity.ts): dropped only when a run left them. */
const RUN_SETTINGS = /^(?:CLAUDE_CODE_(?:ENABLE_TODO_TOOLS|DISABLE_BACKGROUND_TASKS|DISABLE_CRON|STARTUP_FAILURE_RESULTS|AUTO_COMPACT_WINDOW)|CLAUDE_AUTOCOMPACT_PCT_OVERRIDE|ENABLE_CLAUDEAI_MCP_SERVERS|GROK_(?:CLAUDE|CURSOR|CODEX)_[A-Z]+_ENABLED|GROK_MEMORY|GEMINI_CLI_TRUST_WORKSPACE)$/;
/** Folders Codex puts first in the PATH of the commands it runs: links that die with that process, and its own ripgrep. */
const CODEX_PATH_ENTRY = /\/(?:codex-arg0\w+|codex-path)$/;

const slashed = (value: string): string => value.replace(/\\/g, "/").replace(/\/+$/, "");
const SANDBOX_NPM = `/${slashed(sandboxNpmCacheDir(""))}`;
const SANDBOX_TMP = `/${slashed(sandboxTmpRoot(""))}/`;
const SANDBOX_ENV_FILE = `${path.posix.dirname(SANDBOX_NPM)}/claude-sandbox-env.sh`;
/** A chat's temp folder (sandbox-tool-cache.ts) or one command's (confined-shell.ts). Both are removed while an app may still run. */
const isRunTemp = (value: string | undefined): boolean => !!value
  && (`${slashed(value)}/`.includes(SANDBOX_TMP) || /\/agentlas-shell-\w+$/.test(slashed(value)));

/** The account's temp folder, not read from TMPDIR. Null when the system does not name one. */
export function accountTempDir(env: Record<string, string | undefined>, platform: NodeJS.Platform): string | null {
  if (platform === "win32") return path.join(env.LOCALAPPDATA || path.join(personalHomeDir(env, platform), "AppData", "Local"), "Temp");
  if (platform !== "darwin") return "/tmp";
  try {
    return execFileSync("/usr/bin/getconf", ["DARWIN_USER_TEMP_DIR"], { env: {}, encoding: "utf8", timeout: 2_000, stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
  } catch { return null; }
}

/** Asked by writing: access() does not see every sandbox. */
function canWriteTemp(dir: string): boolean {
  try { fs.rmdirSync(fs.mkdtempSync(path.join(dir, "agentlas-temp-"))); return true; } catch { return false; }
}

/**
 * Takes out of `env`, in place, what an Agentlas process inherited from one of its own runs, so it reads the person's
 * folders again and passes nothing of that run to its own runs or to the apps it opens. Returns the changed names, never
 * values. AGENTLAS_SPAWN_MARKER stays (a log reads it), and so do AGENTLAS_USER_DATA and AGENTLAS_STORE_PATH, which a
 * development start sets on purpose. Runs before scrubHostSessionEnv, which drops CLAUDE_SECURESTORAGE_CONFIG_DIR.
 */
export function scrubProductRunEnv(env: Record<string, string | undefined>, platform: NodeJS.Platform = process.platform,
  accountTemp: typeof accountTempDir = accountTempDir): string[] {
  const changed = new Set<string>();
  const drop = (name: string): void => { if (env[name] !== undefined) { delete env[name]; changed.add(name); } };
  // The home first: the default config folders are named from it.
  const homes = ["HOME", "USERPROFILE"].filter((name) => isAgentlasProductHome(env[name]));
  if (homes.length > 0) {
    const recorded = [env.AGENTLAS_GROK_REAL_HOME, env.AGENTLAS_AGY_REAL_HOME].find((home) => home && !isAgentlasProductHome(home));
    for (const name of homes) delete env[name];
    const home = recorded || personalHomeDir(env, platform);
    for (const name of homes) { env[name] = home; changed.add(name); }
  }
  const fromClaudeRun = isAgentlasProductHome(env.CLAUDE_CONFIG_DIR);
  const secure = env.CLAUDE_SECURESTORAGE_CONFIG_DIR;
  if (fromClaudeRun) {
    // The run kept the name of a person's own config folder here. The default folder is not one: naming it would make
    // Claude look for another keychain item than the person's.
    const own = secure && !isAgentlasProductHome(secure) && path.resolve(secure) !== defaultClaudeConfigDir(env, platform) ? secure : null;
    drop("CLAUDE_CONFIG_DIR");
    if (own) env.CLAUDE_CONFIG_DIR = own;
  }
  // Left behind, it tells claude-product-home.ts that this run already has its folders.
  if (fromClaudeRun || isAgentlasProductHome(secure) || (secure === "" && !env.CLAUDE_CONFIG_DIR)) drop("CLAUDE_SECURESTORAGE_CONFIG_DIR");
  for (const name of PRODUCT_HOME_VARIABLES) if (isAgentlasProductHome(env[name])) drop(name);
  for (const name of Object.keys(env)) if (RUN_ONLY.test(name)) drop(name);
  // What a run's shell got for its sandbox, known by its value: a person's own setting of the same name stays.
  const temps = ["TMPDIR", "TMP", "TEMP", "TMPPREFIX"].filter((name) => isRunTemp(env[name]));
  if (temps.length > 0) {
    // Inside the write sandbox the run's folder is the only temp folder that works, so it stays there.
    const temp = accountTemp(env, platform);
    if (temp && canWriteTemp(temp)) {
      for (const name of temps) drop(name);
      for (const name of platform === "darwin" ? ["TMPDIR"] : platform === "win32" ? ["TEMP", "TMP"] : []) env[name] ??= temp;
    }
  }
  for (const name of Object.keys(env)) {
    const value = slashed(env[name] ?? "");
    // npm hands its scripts the name in lower case.
    if (/^npm_config_cache$/i.test(name) && value.endsWith(SANDBOX_NPM)) drop(name);
    if (name === "CLAUDE_ENV_FILE" && value.endsWith(SANDBOX_ENV_FILE)) drop(name);
    // python-cache.ts sets the two together.
    if (name === "PYTHONPYCACHEPREFIX" && /\/(?:cache\/python-bytecode|agentlas\/python-bytecode-\w+)$/.test(value)) { drop(name); drop("PYTHONDONTWRITEBYTECODE"); }
  }
  const fromOwnRun = changed.size > 0 || !!env.AGENTLAS_SPAWN_MARKER;
  // The session names also come from the person's own Codex or Antigravity, where their settings are their choice.
  for (const name of Object.keys(env)) if (CLI_SESSION.test(name) || (fromOwnRun && RUN_SETTINGS.test(name))) drop(name);
  for (const name of Object.keys(env)) {
    if (name.toUpperCase() !== "PATH" || (platform !== "win32" && name !== "PATH")) continue;
    const separator = platform === "win32" ? ";" : ":";
    const entries = (env[name] ?? "").split(separator);
    const kept = entries.filter((entry) => !CODEX_PATH_ENTRY.test(slashed(entry)) && !slashed(entry).split("/").some((part) => ROOTS.has(part)));
    if (kept.length < entries.length) { env[name] = kept.join(separator); changed.add(name); }
  }
  return [...changed].sort();
}

/** Claude's config folder when CLAUDE_CONFIG_DIR is not set. */
export function defaultClaudeConfigDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  return path.resolve(personalHomeDir(env, platform), ".claude");
}
