import { homedir } from "node:os";
import path from "node:path";
import type { ProviderUsage, UsageWindow } from "../../shared/types";
import { ACP_PROTOCOL_VERSION, AcpConnection, AcpRpcError } from "../runtime/acp-protocol";
import { firstExistingCli } from "../runtime/exec";
import { cliQuotaError, cliQuotaFailure, quotaPercent, quotaRecord, withQuotaCli } from "./cli-quota";
import { toResetMs } from "./util";

const API_OVERRIDES = new Set([
  "XAI_API_KEY", "GROK_API_KEY", "XAI_MANAGEMENT_API_KEY", "XAI_BASE_URL", "GROK_API_BASE_URL",
]);

function cents(value: unknown): number | null {
  const amount = quotaRecord(value)?.val;
  return typeof amount === "number" && Number.isSafeInteger(amount) && amount >= 0 ? amount : null;
}

/** xAI ships the extension used by its own CLI/desktop billing UI. A reset can
 * exist without the backend providing an allowance or a usage percentage. */
export function grokUsageFromBilling(value: unknown, fetchedAt: number): ProviderUsage {
  const result = quotaRecord(value);
  if (!result || !Object.hasOwn(result, "config")) return cliQuotaError("grok", "provider_error", fetchedAt);
  const config = quotaRecord(result.config);
  const currentPeriod = quotaRecord(config?.currentPeriod);
  const resetAt = toResetMs(currentPeriod?.end ?? config?.billingPeriodEnd);
  const used = cents(config?.used);
  const monthlyLimit = cents(config?.monthlyLimit);
  const legacyMonthly = !currentPeriod || currentPeriod.type === "USAGE_PERIOD_TYPE_MONTHLY";
  const legacyPercent = legacyMonthly && used !== null && monthlyLimit !== null && monthlyLimit > 0
    ? Math.min(100, used / monthlyLimit * 100) : null;
  const usedPercent = quotaPercent(config?.creditUsagePercent) ?? legacyPercent;
  const kind = currentPeriod?.type === "USAGE_PERIOD_TYPE_WEEKLY" ? "7d"
    : currentPeriod?.type === "USAGE_PERIOD_TYPE_MONTHLY" || (!currentPeriod && legacyPercent !== null) ? "monthly" : "unknown";
  const windows: UsageWindow[] = usedPercent === null ? [] : [{
    id: "grok-included",
    label: "Included usage",
    kind,
    quotaRole: "subscription",
    usedPercent,
    resetAt,
    windowDurationMins: kind === "7d" ? 10_080 : null,
  }];
  return {
    provider: "grok", label: "Grok", status: windows.length ? "ok" : "no_quota", windows, fetchedAt,
    ...(resetAt !== null ? { nextResetAt: resetAt } : {}),
  };
}

export async function getGrokUsage(): Promise<ProviderUsage | null> {
  const fetchedAt = Date.now();
  try {
    const standalone = path.join(homedir(), ".grok", "bin", process.platform === "win32" ? "grok.exe" : "grok");
    const binary = await firstExistingCli(["grok", standalone]);
    if (!binary) return null;
    const billing = await withQuotaCli(binary, ["--no-auto-update", "agent", "stdio"], API_OVERRIDES, async (child, signal) => {
      const acp = new AcpConnection(child);
      const init = quotaRecord(await acp.request("initialize", {
        protocolVersion: ACP_PROTOCOL_VERSION,
        clientCapabilities: {},
        clientInfo: { name: "Agentlas", version: "1.0" },
      }, { signal }));
      if (!init || init.protocolVersion !== ACP_PROTOCOL_VERSION) throw new Error("unsupported_client");
      if (!Array.isArray(init.authMethods) || !init.authMethods.some((entry) => quotaRecord(entry)?.id === "cached_token")) {
        throw new Error("auth_expired");
      }
      acp.notify("initialized", {});
      await acp.request("authenticate", { methodId: "cached_token", authMethodId: "cached_token" }, { signal });
      // New ACP versions prefix extension methods with an underscore.
      try {
        return await acp.request("_x.ai/billing", {}, { signal });
      } catch (error) {
        if (!(error instanceof AcpRpcError) || error.code !== -32601) throw error;
        return await acp.request("x.ai/billing", {}, { signal });
      }
    });
    return grokUsageFromBilling(billing, fetchedAt);
  } catch (error) {
    if (error instanceof AcpRpcError && error.code === -32601) return cliQuotaError("grok", "unsupported_client", fetchedAt);
    if (error instanceof AcpRpcError && error.code === -32000) return cliQuotaError("grok", "auth_expired", fetchedAt);
    return cliQuotaError("grok", cliQuotaFailure(error), fetchedAt);
  }
}
