import type { ProviderUsage, UsageWindow } from "../../shared/types";
import { probeCliVersion } from "../runtime/exec";
import { cliQuotaError, cliQuotaFailure, quotaPercent, quotaRecord, readQuotaCommand, withQuotaCli } from "./cli-quota";
import { toResetMs } from "./util";

const API_OVERRIDES = new Set([
  "GEMINI_API_KEY", "GOOGLE_API_KEY", "GOOGLE_APPLICATION_CREDENTIALS",
  "GOOGLE_GENAI_USE_VERTEXAI", "GOOGLE_GEMINI_BASE_URL", "ANTIGRAVITY_API_KEY",
]);

/** Google's headless usage command reports a remaining fraction per model pool. */
export function antigravityUsageFromResponse(value: unknown, fetchedAt: number): ProviderUsage {
  const root = quotaRecord(value);
  const data = quotaRecord(quotaRecord(root?.command)?.data);
  if (!Array.isArray(data?.groups)) return cliQuotaError("antigravity", "provider_error", fetchedAt);
  const windows = new Map<string, UsageWindow>();
  for (const groupValue of data.groups) {
    const group = quotaRecord(groupValue);
    if (!Array.isArray(group?.buckets)) continue;
    const groupName = typeof group.name === "string" && /^[\p{L}\p{N} ().&+\/-]{1,80}$/u.test(group.name)
      ? group.name : null;
    for (const bucketValue of group.buckets) {
      const bucket = quotaRecord(bucketValue);
      const key = bucket?.id;
      const remaining = quotaPercent(bucket?.remaining_fraction, 1);
      if (typeof key !== "string" || !/^[a-z0-9_.-]{1,80}$/i.test(key) || remaining === null) continue;
      const kind = bucket?.window === "5h" ? "5h" : bucket?.window === "weekly" ? "7d" : "unknown";
      if (windows.has(key)) continue;
      windows.set(key, {
        id: key,
        label: groupName || "Model quota",
        kind,
        limitId: key,
        limitName: groupName,
        quotaRole: "subscription",
        usedPercent: (1 - remaining) * 100,
        resetAt: toResetMs(bucket?.reset_time),
        windowDurationMins: kind === "5h" ? 300 : kind === "7d" ? 10_080 : null,
      });
    }
  }
  return { provider: "antigravity", label: "Antigravity", status: windows.size ? "ok" : "no_quota", windows: [...windows.values()], fetchedAt };
}

export async function getAntigravityUsage(): Promise<ProviderUsage | null> {
  const fetchedAt = Date.now();
  try {
    // The top-level command exists from v1.5.22. Older versions are not given
    // a prompt: a subscription observation has no inference fallback.
    const version = await probeCliVersion("agy");
    if (!version) return null;
    const parts = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
    const [, major, minor, patch] = (parts ?? []).map(Number);
    if (!parts || (major === 1 && (minor < 5 || (minor === 5 && patch < 22))) || major < 1) {
      return cliQuotaError("antigravity", "unsupported_client", fetchedAt);
    }
    const result = await withQuotaCli("agy", ["usage", "--json"], API_OVERRIDES, readQuotaCommand);
    if (result.code !== 0) return cliQuotaError("antigravity", "provider_error", fetchedAt);
    return antigravityUsageFromResponse(JSON.parse(result.stdout), fetchedAt);
  } catch (error) {
    return cliQuotaError("antigravity", cliQuotaFailure(error), fetchedAt);
  }
}
