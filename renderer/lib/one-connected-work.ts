import type { Automation, InstalledMcpServer } from "@/lib/types";

/** `github-mcp:github` is the registry's own row name; the person reads the part after the plugin. */
export function connectedToolName(server: Pick<InstalledMcpServer, "name" | "nameEn" | "catalogId">, ko: boolean): string {
  const name = ko ? server.name : server.nameEn || server.name;
  return server.catalogId ? name : name.replace(/^[a-z0-9][a-z0-9._-]*:(?=\S)/i, "");
}

/** A paused item has no next run, and a time that already passed is not a next run either. */
export function nextRunLine(item: Pick<Automation, "enabled" | "nextRunAt">, locale: "ko" | "en", now = Date.now()): string {
  const ko = locale === "ko";
  if (!item.enabled) return ko ? "다시 켜면 다음 실행 시각이 잡혀요" : "Resume to schedule the next run";
  const at = item.nextRunAt ? new Date(item.nextRunAt).getTime() : Number.NaN;
  if (!Number.isFinite(at) || at <= now) return ko ? "다음 실행 시각 알 수 없음" : "Next run not confirmed";
  return `${ko ? "다음" : "Next"}: ${new Date(at).toLocaleString(ko ? "ko-KR" : "en-US")}`;
}
