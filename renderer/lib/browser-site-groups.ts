import type { BrowserSite } from "@shared/types";
import type { BrowserSessionProbeResult } from "@shared/browser-session-probe";

/**
 * The sites a person signs in to, apart from every other host that came along with an import.
 *
 * Importing a browser's sign-ins registers one row per cookie domain. On a real profile that was 172 rows, nearly all of them ad and tracking hosts nobody ever
 * opened, and the two or three real accounts were lost among them. A row stands in front when the person said something about it
 * (an account name, a name of its own) or its sign-in can really be checked. The rest stay reachable, folded; nothing is removed.
 */
export function groupBrowserSites(sites: readonly BrowserSite[], probes: Readonly<Record<string, BrowserSessionProbeResult | undefined>>): { mine: BrowserSite[]; others: BrowserSite[] } {
  const mine: BrowserSite[] = [], others: BrowserSite[] = [];
  for (const site of sites) {
    const probe = probes[site.site];
    const named = Boolean(site.username?.trim()) || Boolean(site.label?.trim() && site.label.trim().toLowerCase() !== site.site.toLowerCase());
    (named || (probe && probe.reasonCode !== "unsupported-site") ? mine : others).push(site);
  }
  return { mine, others };
}

/** What the last check says, in words: never the check's own code or its milliseconds. */
export function browserProbeWords(probe: BrowserSessionProbeResult | undefined, ko: boolean): string[] {
  if (!probe) return [];
  if (probe.state === "unverified") {
    if (probe.reasonCode === "unsupported-site") return [ko ? "로그인 여부를 확인할 수 없는 사이트예요" : "This site's sign-in cannot be checked"];
    if (probe.reasonCode === "browser-unavailable") return [ko ? "전용 브라우저가 꺼져 있어 확인하지 못했어요" : "Not checked: the dedicated browser is closed"];
    return [ko ? "이번에는 확인하지 못했어요" : "Could not be checked this time"];
  }
  const time = new Date(probe.checkedAt).toLocaleTimeString(ko ? "ko-KR" : "en-US", { hour: "numeric", minute: "2-digit" });
  return [ko ? `${time}에 확인` : `Checked at ${time}`];
}
