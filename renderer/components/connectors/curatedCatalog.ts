import { getBundledHubManifest } from "@shared/bundled-hub-catalog";
import type { InstalledMcpServer } from "@/lib/types";

export const curatedCatalogServices = [
  { id: "notion", name: "Notion", maker: "Notion", ko: "Notion 페이지와 데이터베이스를 검색하고 편집해요.", en: "Search and update Notion pages and databases." },
  { id: "slack", name: "Slack", maker: "Slack (Salesforce)", ko: "채널을 읽고 대화 기록을 검색해요.", en: "Read channels and search Slack conversations." },
  { id: "linear", name: "Linear", maker: "Linear", ko: "이슈와 프로젝트를 찾아서 관리해요.", en: "Find and manage issues and projects." },
  { id: "figma", name: "Figma", maker: "Figma", ko: "디자인 파일과 사양을 살펴봐요.", en: "Explore design files and specs." },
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
