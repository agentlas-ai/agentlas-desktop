// Kimi Code CLI discovery (official Moonshot CLI, `@moonshot-ai/kimi-code`): the binary, its sign-in configuration and a
// remembered connection check. Runs go through the ACP runner (acp.ts ACP_AGENTS.kimi, `kimi acp`).
import path from "node:path";
import os from "node:os";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { StringDecoder } from "node:string_decoder";
import { ensureChildCloseAfterExit } from "./runner";
import { withForeignCliContext } from "./foreign-cli-context";
import { selectionFor } from "../capabilities/one-capabilities";
import { detachedSpawnOpts, firstExistingCli, killCliTree, probeCliVersion, spawnCli, trackRunChild } from "./exec";

const CONNECTION_RECEIPT_VERSION = 1 as const;
const CONNECTION_RECEIPT_MAX_AGE_MS = 30 * 24 * 60 * 60_000;
const CONNECTION_RECEIPT_FILE = process.env.AGENTLAS_KIMI_CONNECTION_RECEIPT?.trim()
  || path.join(os.homedir(), ".agentlas", "runtime-connections", "kimi.v1.json");
const CONNECTION_CHECK_DIR = path.join(os.homedir(), ".agentlas", "runtime-verification", "kimi");

const CANDIDATES = [
  ...(process.platform === "win32"
    ? [
        "kimi.cmd",
        "kimi.exe",
        path.join(process.env.APPDATA ?? "", "npm", "kimi.cmd"),
        path.join(process.env.LOCALAPPDATA ?? "", "npm", "kimi.cmd"),
        path.join(os.homedir(), ".agentlas", "npm", "kimi.cmd"),
      ]
    : []),
  path.join(os.homedir(), ".agentlas", "npm", "bin", "kimi"),
  path.join(os.homedir(), ".local", "bin", "kimi"),
  path.join(os.homedir(), ".kimi-code", "bin", "kimi"),
  "kimi",
  "/opt/homebrew/bin/kimi",
  "/usr/local/bin/kimi",
];

function kimiCandidates(): string[] {
  const override = process.env.AGENTLAS_KIMI_BIN?.trim();
  return override ? [override, ...CANDIDATES] : CANDIDATES;
}

// 공유 헬퍼로 통합 — kimi는 절대경로도 버전 프로브를 요구한다(설치는 됐지만
// 실행이 죽는 바이너리 거절). 사본 시절의 진리값 판정(빈 버전 문자열을 거절)은
// 다른 러너들과 같은 `!== null` 판정으로 정렬됐다.
function firstExisting(paths: string[]): Promise<string | null> {
  return firstExistingCli(paths, { probeTimeoutMs: 2_500, probeAbsolute: true });
}

/**
 * A Kimi binary alone is not a connection. The official CLI reports
 * `No model configured` before login; a non-empty default_model is the local,
 * non-secret receipt that the login/provider setup reached a usable state.
 */
async function kimiConfigurationDigest(): Promise<string | null> {
  const root = process.env.KIMI_CODE_HOME?.trim() || path.join(os.homedir(), ".kimi-code");
  try {
    const config = await fs.readFile(path.join(root, "config.toml"), "utf8");
    if (!/^\s*default_model\s*=\s*["'][^"']+["']\s*$/m.test(config)) return null;
    return createHash("sha256").update(config).digest("hex");
  } catch {
    return null;
  }
}

interface KimiConnectionReceipt {
  version: typeof CONNECTION_RECEIPT_VERSION;
  configDigest: string;
  binaryVersion: string;
  verifiedAt: string;
}

async function readConnectionReceipt(configDigest: string, binaryVersion: string): Promise<boolean> {
  try {
    const parsed = JSON.parse(await fs.readFile(CONNECTION_RECEIPT_FILE, "utf8")) as Partial<KimiConnectionReceipt>;
    return parsed.version === CONNECTION_RECEIPT_VERSION
      && parsed.configDigest === configDigest
      && parsed.binaryVersion === binaryVersion
      && typeof parsed.verifiedAt === "string"
      && Date.now() - Date.parse(parsed.verifiedAt) >= 0
      && Date.now() - Date.parse(parsed.verifiedAt) <= CONNECTION_RECEIPT_MAX_AGE_MS;
  } catch {
    return false;
  }
}

/** This exact configuration was verified once, by any CLI version, however long ago: a later check that fails or cannot finish does not unplug it. */
async function readKnownGoodConfiguration(configDigest: string): Promise<boolean> {
  try {
    const parsed = JSON.parse(await fs.readFile(CONNECTION_RECEIPT_FILE, "utf8")) as Partial<KimiConnectionReceipt>;
    return parsed.version === CONNECTION_RECEIPT_VERSION && parsed.configDigest === configDigest;
  } catch {
    return false;
  }
}

async function writeConnectionReceipt(configDigest: string, binaryVersion: string): Promise<void> {
  await fs.mkdir(path.dirname(CONNECTION_RECEIPT_FILE), { recursive: true, mode: 0o700 });
  await fs.writeFile(CONNECTION_RECEIPT_FILE, JSON.stringify({
    version: CONNECTION_RECEIPT_VERSION,
    configDigest,
    binaryVersion,
    verifiedAt: new Date().toISOString(),
  } satisfies KimiConnectionReceipt), { encoding: "utf8", mode: 0o600 });
}

/**
 * A connection check is a real model turn (a billed round trip), so it is bounded and remembered:
 * - it cannot hang a detect: the child is killed at the deadline, and a probe waits for it only within a short budget;
 * - a failed check is not repeated at every detect (10 s cache expiry), only after the retry pause;
 * - a configuration that was verified once is not unplugged by a check that fails or cannot finish (offline, a usage
 *   limit, a slow server cannot be told from a lost login without reading prose); only a configuration that never
 *   verified stays out until a check succeeds.
 */
const CONNECTION_VERIFY_DEADLINE_MS = 45_000;
const CONNECTION_VERIFY_BUDGET_MS = 5_000;
/**
 * Pause before the same check runs again: 30 s after the first failure, then 90 s, tripling each time. A configuration nobody
 * has verified is retried at least every 3 min (a reader is waiting on it). One that was verified before is already listed,
 * so a check that keeps failing only bills model turns for nothing: it backs off up to 6 h. A login or any config change makes
 * a new key, which is checked at once.
 */
function connectionFailureRetryMs(failures: number, knownGood: boolean): number {
  return Math.min(30_000 * 3 ** Math.max(0, failures - 1), knownGood ? 6 * 60 * 60_000 : 3 * 60_000);
}

type KimiConnectionCheck = "verified" | "failed";
interface KimiVerification { key: string; startedAt: number; promise: Promise<KimiConnectionCheck>; supersede(): void }

const verifiedThisRun = new Map<string, number>();
const failedThisRun = new Map<string, { at: number; count: number }>();
let connectionVerification: KimiVerification | null = null;

function startKimiVerification(bin: string, configDigest: string, binaryVersion: string, key: string): KimiVerification {
  if (connectionVerification?.key === key) return connectionVerification;
  connectionVerification?.supersede();
  const controller = new AbortController();
  let superseded = false;
  const timer = setTimeout(() => controller.abort(), CONNECTION_VERIFY_DEADLINE_MS);
  timer.unref?.();
  const entry: KimiVerification = {
    key,
    startedAt: Date.now(),
    supersede: () => { superseded = true; controller.abort(); },
    promise: (async (): Promise<KimiConnectionCheck> => {
      await fs.mkdir(CONNECTION_CHECK_DIR, { recursive: true, mode: 0o700 });
      const marker = "AGENTLAS_KIMI_CONNECTED";
      const result = await runKimiConnectionCheck(bin, `Reply with exactly ${marker}. Do not use tools.`, CONNECTION_CHECK_DIR,
        controller.signal).catch(() => null);
      return result && result.code === 0 && result.text.includes(marker) ? "verified" : "failed";
    })().catch((): KimiConnectionCheck => "failed").then(async (outcome) => {
      clearTimeout(timer);
      if (superseded) return outcome;
      if (outcome === "verified") {
        failedThisRun.delete(key);
        verifiedThisRun.set(key, Date.now());
        // Without a version the receipt could not tell one binary from another: such a connection is remembered for this run only.
        if (binaryVersion !== "unknown") await writeConnectionReceipt(configDigest, binaryVersion).catch(() => undefined);
      } else {
        failedThisRun.set(key, { at: Date.now(), count: (failedThisRun.get(key)?.count ?? 0) + 1 });
      }
      return outcome;
    }).finally(() => { if (connectionVerification === entry) connectionVerification = null; }),
  };
  connectionVerification = entry;
  return entry;
}

/** Waits for the check only until its budget (counted from its start) is spent; null = still running. */
async function waitForKimiVerification(check: KimiVerification, budgetMs: number): Promise<KimiConnectionCheck | null> {
  const remaining = budgetMs - (Date.now() - check.startedAt);
  if (remaining <= 0) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      check.promise,
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), remaining); timer.unref?.(); }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface KimiProbe { path: string; version: string; }
export interface KimiProbeOptions {
  /** Read what is already known and spend no model turn. */
  observationOnly?: boolean;
  /** Called when a check that outlived this probe finishes, so the caller can read the answer instead of waiting for its cache to expire. */
  onSettled?: () => void;
}

/** Return only an executable, configured runtime; install-only is not connected. */
export async function probeKimi(options: KimiProbeOptions = {}): Promise<KimiProbe | null> {
  const found = await firstExisting(kimiCandidates());
  if (!found) return null;
  const configDigest = await kimiConfigurationDigest();
  if (!configDigest) return null;
  const version = (await probeCliVersion(found, 2_500)) ?? "unknown";
  const connected: KimiProbe = { path: found, version };
  const key = `${configDigest}\0${version}`;
  const verifiedAt = verifiedThisRun.get(key);
  if (verifiedAt !== undefined && Date.now() - verifiedAt <= CONNECTION_RECEIPT_MAX_AGE_MS) return connected;
  if (await readConnectionReceipt(configDigest, version)) return connected;
  const knownGood = await readKnownGoodConfiguration(configDigest);
  if (options.observationOnly) return knownGood ? connected : null;
  const failed = failedThisRun.get(key);
  if (failed && Date.now() - failed.at < connectionFailureRetryMs(failed.count, knownGood)) return knownGood ? connected : null;
  const check = startKimiVerification(found, configDigest, version, key);
  if (!knownGood) {
    const outcome = await waitForKimiVerification(check, CONNECTION_VERIFY_BUDGET_MS);
    if (outcome === "verified") return connected;
  }
  // Only a check that connects a configuration nobody had verified changes what a reader sees.
  if (!knownGood && options.onSettled) void check.promise.then((outcome) => { if (outcome === "verified") options.onSettled?.(); }, () => undefined);
  return knownGood ? connected : null;
}

function contentText(value: unknown): string {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return "";
  return value.map((item) => {
    if (typeof item === "string") return item;
    if (!item || typeof item !== "object") return "";
    const text = (item as Record<string, unknown>).text;
    return typeof text === "string" ? text : "";
  }).join("");
}

/** One `kimi -p` connection check (a real model turn): its exit code and the assistant's text, nothing else. */
function runKimiConnectionCheck(bin: string, prompt: string, cwd: string, signal: AbortSignal): Promise<{ code: number | null; text: string }> {
  return new Promise((resolve, reject) => {
    let child: ReturnType<typeof spawnCli>;
    try {
      if (signal.aborted) throw new Error("kimi_connection_check_aborted");
      child = spawnCli(bin, ["-p", prompt, "--output-format", "stream-json"], {
        stdio: ["ignore", "pipe", "ignore"],
        cwd,
        // Sessions go to the product mirror of the CLI's config folder, never the person's own (cli-product-homes.ts).
        env: withForeignCliContext("kimi", process.env, selectionFor(undefined)),
        ...detachedSpawnOpts(),
      });
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    trackRunChild(child);
    ensureChildCloseAfterExit(child, () => {});
    const onAbort = () => killCliTree(child);
    if (signal.aborted) killCliTree(child);
    else signal.addEventListener("abort", onAbort, { once: true });
    let buffer = "";
    let text = "";
    const consume = (line: string) => {
      if (!line.trim()) return;
      try {
        const event = JSON.parse(line) as Record<string, unknown>;
        if (event.role === "assistant") text += contentText(event.content);
      } catch {
        // Diagnostics and malformed lines are not the answer.
      }
    };
    const decoder = new StringDecoder("utf8");
    child.stdout?.on("data", (chunk: Buffer) => {
      buffer += decoder.write(chunk);
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      lines.forEach(consume);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      signal.removeEventListener("abort", onAbort);
      if (buffer.trim()) consume(buffer);
      resolve({ code, text: text.trim() });
    });
  });
}
