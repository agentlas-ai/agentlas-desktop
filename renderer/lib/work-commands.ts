import type { RuntimeCommand } from "@shared/types";
import { INSTALLED_APPS } from "./apps";

export function workMode(text: string) {
  // Keep the original message intact for history, retries and goal attribution.
  if (/^\s*\/plan\s+\S/.test(text)) return { planMode: true as const };
  if (/^\s*\/goal\s+\S/.test(text)) return { goalMode: true as const };
  return {};
}

export const needsArguments = (text: string) => /^\/(?:plan|goal)?$/.test(text.trim());
const localNames = ["/permissions", "/context", "/model", "/new", "/clear"];
export function unavailableLocalCommand(text: string, available: string[]) {
  const name = text.trim();
  return localNames.includes(name) && !available.includes(name);
}
export const slashQuery = (text: string) => /^\/([\p{L}\p{N}_:.-]*)$/u.exec(text)?.[1]?.toLowerCase() ?? null;

export function workCommands(query: string, ko: boolean, apps: boolean, extra: RuntimeCommand[], local: string[] = []) {
  const rows = [
    { name: "/goal", description: ko ? "목표를 정하고 완료할 때까지 진행" : "Work toward a goal until it’s complete" },
    { name: "/plan", description: ko ? "변경하기 전에 계획 세우기" : "Plan before making changes" },
  ];
  if (local.includes("/permissions")) rows.push({ name: "/permissions", description: ko ? "권한 설정 열기" : "Open permission settings" });
  if (local.includes("/model")) rows.push({ name: "/model", description: ko ? "모델 선택" : "Choose a model" });
  if (local.includes("/context")) rows.push({ name: "/context", description: ko ? "대화 사용량과 세션 관리" : "View context usage and session actions" });
  if (local.includes("/new")) rows.push({ name: "/new", description: ko ? "새 세션 시작" : "Start a new session" });
  if (local.includes("/clear")) rows.push({ name: "/clear", description: ko ? "기록을 남기고 새 대화 시작" : "Start a fresh chat and keep this history" });
  if (apps) for (const app of INSTALLED_APPS) {
    const name = app.slashCommands.find(alias => alias.toLowerCase().includes(query)) ?? app.slashCommands[0];
    if (name) rows.push({ name, description: ko ? app.name : app.nameEn });
  }
  const seen = new Set([...localNames, ...rows.map(row => row.name), ...(apps ? INSTALLED_APPS.flatMap(app => app.slashCommands) : [])]);
  for (const { name, description, source } of extra) {
    if (!slashQuery(name) || seen.has(name)) continue;
    seen.add(name);
    rows.push({ name, description: [source, description].filter(Boolean).join(" · ") });
  }
  const rank = (name: string) => name.toLowerCase() === "/" + query ? 0 : name.toLowerCase().startsWith("/" + query) ? 1 : 2;
  const names = rows.filter(row => row.name.toLowerCase().includes(query));
  if (!names.length) return rows.filter(row => row.description.toLowerCase().includes(query));
  return names.sort((a, b) => rank(a.name) - rank(b.name));
}
