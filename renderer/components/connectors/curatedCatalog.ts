import { getBundledHubManifest } from "@shared/bundled-hub-catalog";
import type { InstalledMcpServer } from "@/lib/types";

export const curatedCatalogServices = [
  { id: "slack", name: "Slack", ko: "팀 대화와 채널", en: "Team messages and channels" },
  { id: "notion", name: "Notion", ko: "페이지와 데이터베이스", en: "Pages and databases" },
  { id: "linear", name: "Linear", ko: "이슈와 프로젝트", en: "Issues and projects" },
  { id: "figma", name: "Figma", ko: "디자인 파일과 사양", en: "Design files and specs" },
] as const;

export function isCuratedCatalogService(slug: string) {
  return curatedCatalogServices.some((service) => service.id === slug);
}

export function hasCatalogId(server: Pick<InstalledMcpServer, "catalogId">, slug: string) {
  return server.catalogId === slug || server.catalogId === `hub:${slug}`;
}

export function isKnownCatalogOAuthServer(server: InstalledMcpServer, slug: string) {
  if (!hasCatalogId(server, slug) || !server.url || server.configurationValid === false || server.envKeys.length) return false;
  const manifest = getBundledHubManifest(slug) as { auth?: { kind?: string }; mcp?: Array<{ transport?: string; url?: string }> } | null;
  return manifest?.auth?.kind === "oauth" && manifest.mcp?.some((entry) =>
    (entry.transport === "http" || entry.transport === "sse") && server.transport === entry.transport && server.url === entry.url) === true;
}
