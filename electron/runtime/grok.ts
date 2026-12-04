// Grok Build CLI (official xAI CLI) discovery: the binary and its `grok models` listing. Runs go through the ACP runner
// (acp.ts ACP_AGENTS.grok, `grok agent stdio`); this file never starts a turn.
import path from "node:path";
import os from "node:os";
import { StringDecoder } from "node:string_decoder";
import { firstExistingCli, probeCliVersion, spawnCli } from "./exec";
import { nativeCliCandidates } from "./native-cli";
import { grokListingSignedOut, parseGrokModels, type DiscoveryOutcome } from "../../shared/model-discovery";
import { settleDiscovery } from "./model-discovery-store";
import { failedDiscoveryRetryWaitMs } from "./failed-discovery-retry";

const CANDIDATES = [
  // Windows: `.cmd`/`.exe`를 bare `grok`보다 먼저(bare는 PATHEXT 해석 시 `.ps1`을 잡아 막힐 수 있음).
  ...(process.platform === "win32"
    ? [
        "grok.cmd",
        "grok.exe",
        path.join(process.env.APPDATA ?? "", "npm", "grok.cmd"),
        path.join(process.env.LOCALAPPDATA ?? "", "npm", "grok.cmd"),
        path.join(os.homedir(), ".local", "bin", "grok.exe"),
      ]
    : []),
  path.join(os.homedir(), ".grok/bin/grok"), // 공식 install.sh 기본 설치 경로
  path.join(os.homedir(), ".local/bin/grok"),
  "grok",
  "/opt/homebrew/bin/grok",
  "/usr/local/bin/grok",
  path.join(os.homedir(), ".bun/bin/grok"), // legacy compatibility; official paths above win
];

function grokCandidates(): string[] {
  const override = process.env.AGENTLAS_GROK_BIN?.trim();
  const native = nativeCliCandidates("grok");
  return override ? [override, ...native, ...CANDIDATES] : [...native, ...CANDIDATES];
}

// grok-cli는 GROK_API_KEY를 읽는다. 앱은 같은 키를 XAI_API_KEY로 저장하므로 둘 다 채워준다.
function grokEnv(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env = { ...base };
  const key = env.GROK_API_KEY || env.XAI_API_KEY;
  if (key) {
    env.GROK_API_KEY = key;
    env.XAI_API_KEY = key;
  }
  return env;
}

// `grok models` → DiscoveryOutcome (PRD 2026-08-15 D-1). 파싱은 shared/model-discovery.ts
// (parseGrokModels: 글머리표 `  * grok-4.6 (default)` 우선, 없으면 grok-* 토큰). 실패는
// []가 아니라 `failed`로 돌려주고, 마지막 성공 목록이 있으면 stale로 채운다.
function listGrokModels(bin: string): Promise<DiscoveryOutcome> {
  return new Promise((resolve) => {
    let out = "";
    let settled = false;
    const finish = (input: { timedOut?: boolean; exitCode?: number | null }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // Signed out is typed (cli:auth-required), not a yield regression: "You are not authenticated." (2026-10-24).
      resolve(settleDiscovery("grok", { stdout: out, models: parseGrokModels(out), source: "cli", signedOut: grokListingSignedOut(out), ...input }));
    };
    let child: ReturnType<typeof spawnCli>;
    try {
      child = spawnCli(bin, ["models"], { stdio: ["ignore", "pipe", "ignore"], env: grokEnv(process.env) });
    } catch {
      resolve(settleDiscovery("grok", { stdout: "", models: [], exitCode: null, source: "cli" }));
      return;
    }
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // ignore
      }
      finish({ timedOut: parseGrokModels(out).length === 0 });
    }, 5000);
    const outDecoder = new StringDecoder("utf8");
    child.stdout?.on("data", (c: Buffer) => (out += outDecoder.write(c)));
    child.on("error", () => {
      child.stdout?.removeAllListeners("data");
      finish({ exitCode: null });
    });
    child.on("close", (code) => {
      child.stdout?.removeAllListeners("data");
      finish({ exitCode: code });
    });
  });
}

export interface GrokProbe {
  path: string;
  version: string;
  /** `grok models` 라이브 목록(실패 시 마지막 성공 목록, discovery.stale 참고). */
  models: string[];
  discovery: DiscoveryOutcome;
}

/*
 * `grok models` the same way as `agy models` (antigravity.ts cachedAgyModelDiscovery). detectRuntimes() caches for
 * 10 seconds only, so every runtime list the app needed started a `grok models` process: production 2026-10-12,
 * 27 of them from Main in 15 minutes (procmon). The list changes with a CLI update or a new sign-in.
 *   - success: kept 10 minutes; failure: looked at again after 1, 2, 4, 8 and 16 minutes, then only when a sign-in, a CLI
 *     update or the owner's "check again" clears the cache (failed-discovery-retry.ts);
 *   - an expired value is returned at once and refreshed once in the background;
 *   - only the first detection (or a changed binary) waits.
 */
export const GROK_MODEL_DISCOVERY_FRESH_MS = 10 * 60_000;
/** The first wait after a failed listing; later waits grow and then stop (failed-discovery-retry.ts). */
export const GROK_MODEL_DISCOVERY_FAILED_RETRY_MS = failedDiscoveryRetryWaitMs(1);
let grokModelsCache: { binary: string; at: number; outcome: DiscoveryOutcome; version: string; failures: number } | null = null;
let grokModelsFlight: { binary: string; promise: Promise<{ outcome: DiscoveryOutcome; version: string }> } | null = null;

/** Runtime replaced or signed in again: keep the value, refresh it on the next detection. */
export function invalidateGrokModelDiscovery(): void {
  if (grokModelsCache) grokModelsCache = { ...grokModelsCache, at: 0, failures: 0 };
}

export function cachedGrokModelDiscovery(
  binary: string,
  probe: (binary: string) => Promise<{ outcome: DiscoveryOutcome; version: string }>,
  now: number = Date.now(),
): Promise<{ outcome: DiscoveryOutcome; version: string }> {
  const refresh = (): Promise<{ outcome: DiscoveryOutcome; version: string }> => {
    if (grokModelsFlight?.binary === binary) return grokModelsFlight.promise;
    const promise = probe(binary)
      .then((value) => {
        const failures = value.outcome.status === "ok" ? 0 : (grokModelsCache?.binary === binary ? grokModelsCache.failures : 0) + 1;
        grokModelsCache = { binary, at: Date.now(), ...value, failures };
        return value;
      })
      .finally(() => { if (grokModelsFlight?.promise === promise) grokModelsFlight = null; });
    grokModelsFlight = { binary, promise };
    return promise;
  };
  const cached = grokModelsCache?.binary === binary ? grokModelsCache : null;
  if (!cached) return refresh();
  const ttl = cached.outcome.status === "ok" ? GROK_MODEL_DISCOVERY_FRESH_MS : failedDiscoveryRetryWaitMs(cached.failures);
  if (now - cached.at >= ttl) void refresh().catch(() => undefined);
  return Promise.resolve({ outcome: cached.outcome, version: cached.version });
}

async function probeGrokModelsAndVersion(found: string): Promise<{ outcome: DiscoveryOutcome; version: string }> {
  const version = (await probeCliVersion(found)) ?? "unknown";
  const outcome = await listGrokModels(found).catch(
    (err): DiscoveryOutcome => ({ status: "failed", models: [], rawLineCount: 0, reason: `spawn-error:${err instanceof Error ? err.message : String(err)}`, source: "cli" }),
  );
  return { outcome, version };
}

export async function probeGrok(): Promise<GrokProbe | null> {
  const found = await firstExistingCli(grokCandidates());
  if (!found) return null;
  const { outcome: discovery, version } = await cachedGrokModelDiscovery(found, probeGrokModelsAndVersion);
  return { path: found, version, models: discovery.models, discovery };
}
