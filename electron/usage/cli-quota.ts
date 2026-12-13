import type { ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ProviderUsage, UsageProviderErrorCode } from "../../shared/types";
import { detachedSpawnOpts, killCliTree, spawnCli, waitForCliTreeTermination } from "../runtime/exec";

export type CliQuotaProviderId = "antigravity" | "grok";

const QUOTA_CLI_TIMEOUT_MS = 12_000;
const QUOTA_OUTPUT_LIMIT_BYTES = 512 * 1_024;

export function isCliQuotaProvider(id: string): id is CliQuotaProviderId {
  return id === "antigravity" || id === "grok";
}

export function quotaRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function quotaPercent(value: unknown, max = 100): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max ? value : null;
}

/** This IPC boundary carries bounded provider fields, never raw CLI output. */
export function cliQuotaError(provider: CliQuotaProviderId, error: UsageProviderErrorCode, fetchedAt: number): ProviderUsage {
  return { provider, label: provider === "grok" ? "Grok" : "Antigravity", status: "error", error, windows: [], fetchedAt };
}

export function cliQuotaFailure(error: unknown): UsageProviderErrorCode {
  const text = error instanceof Error ? error.message : "";
  if (/^(auth_expired|unsupported_client|provider_error|rate_limited|network_error)$/.test(text)) return text as UsageProviderErrorCode;
  return "provider_error";
}

/** Start a short-lived read-only command in an empty directory. Both vendors
 * own their login, and API-key overrides are excluded from subscription probes. */
export async function withQuotaCli<T>(
  command: string,
  args: string[],
  excludedEnv: ReadonlySet<string>,
  read: (child: ChildProcess, signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const cwd = await mkdtemp(path.join(tmpdir(), "agentlas-quota-"));
  let child: ChildProcess | undefined;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error("network_error")), QUOTA_CLI_TIMEOUT_MS);
  try {
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !excludedEnv.has(key.toUpperCase())));
    child = spawnCli(command, args, { ...detachedSpawnOpts(), cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    const stopped = new Promise<never>((_, reject) => {
      controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true });
      child!.once("error", (error: NodeJS.ErrnoException) => reject(new Error(error.code === "ENOENT" ? "unsupported_client" : "provider_error")));
    });
    let size = 0;
    const limit = (chunk: Buffer) => {
      size += chunk.length;
      if (size <= QUOTA_OUTPUT_LIMIT_BYTES) return;
      child?.stdout?.pause();
      child?.stderr?.pause();
      controller.abort(new Error("provider_error"));
    };
    child.stdout?.on("data", limit);
    child.stderr?.on("data", limit);
    return await Promise.race([read(child, controller.signal), stopped]);
  } finally {
    clearTimeout(timeout);
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      const terminated = waitForCliTreeTermination(child);
      killCliTree(child, 250);
      await terminated;
    }
    await rm(cwd, { recursive: true, force: true }).catch(() => {});
  }
}

export function readQuotaCommand(child: ChildProcess): Promise<{ stdout: string; code: number | null }> {
  const stdout: Buffer[] = [];
  return new Promise((resolve) => {
    child.stdout?.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stdin?.end();
    child.once("close", (code) => resolve({ stdout: Buffer.concat(stdout).toString(), code }));
  });
}
