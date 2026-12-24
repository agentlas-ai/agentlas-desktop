import type { HomeArchivedRow } from "@shared/home-tree";

/** Words and rules of the archived conversations' sheet, without React, so they can be checked by themselves. */
type Locale = "ko" | "en";

const day = (iso: string, locale: Locale): string => {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const sameYear = at.getFullYear() === new Date().getFullYear();
  return at.toLocaleDateString(locale === "ko" ? "ko-KR" : "en-US", { ...(sameYear ? {} : { year: "numeric" as const }), month: "short", day: "numeric" });
};

export function archivedChatsCopy(locale: Locale) {
  return locale === "ko" ? {
    title: "보관한 대화", description: "꺼내면 원래 있던 목록으로 돌아가고 바로 열려요.", close: "닫기", search: "제목이나 프로젝트로 찾기", retry: "다시 시도",
    loading: "불러오는 중…", failed: "보관한 대화를 불러오지 못했어요.", noMatch: "맞는 대화가 없어요.", empty: "보관한 대화가 없어요.",
    restore: "꺼내기", restoring: "꺼내는 중…", restoreNamed: (title: string) => `${title} 꺼내기`, noProject: "프로젝트 없음",
    archivedOn: (iso: string) => { const at = day(iso, "ko"); return at ? `${at} 보관` : "보관함"; }, more: (n: number) => `더 보기 (${n})`,
  } : {
    title: "Archived conversations", description: "Bringing one back returns it to its list and opens it.", close: "Close", search: "Find by title or project", retry: "Try again",
    loading: "Loading…", failed: "The archived conversations could not load.", noMatch: "No matching conversations.", empty: "Nothing is archived.",
    restore: "Bring back", restoring: "Bringing back…", restoreNamed: (title: string) => `Bring back ${title}`, noProject: "No project",
    archivedOn: (iso: string) => { const at = day(iso, "en"); return at ? `Archived ${at}` : "Archived"; }, more: (n: number) => `Show more (${n})`,
  };
}

/** An agent chat without a title of its own is named after its agents, as in the list. */
export function archivedRowTitle(row: Pick<HomeArchivedRow, "title" | "kind">, agentNames: readonly string[], locale: Locale): string {
  const title = row.title.trim();
  if (title && title !== "New chat") return title;
  const names = row.kind === "work" ? "" : agentNames.filter(Boolean).join(", ");
  return names || (locale === "ko" ? "제목 없는 대화" : "Untitled conversation");
}

export function matchesArchived(row: Pick<HomeArchivedRow, "title" | "agentNames" | "agentNamesEn">, query: string, project: string | null): boolean {
  const wanted = query.normalize("NFC").trim().toLowerCase();
  return !wanted || [row.title, project ?? "", ...row.agentNames, ...(row.agentNamesEn ?? [])].some((text) => text.normalize("NFC").toLowerCase().includes(wanted));
}
