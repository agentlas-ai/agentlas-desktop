import type { RuntimeCommand } from "@shared/types";
import { INSTALLED_APPS } from "./apps";

const providerLabels: Record<RuntimeCommand["source"], string> = {
  "claude-code": "Claude Code", codex: "Codex", antigravity: "Antigravity", cursor: "Cursor",
};

export function workMode(text: string) {
  // Keep the original message intact for history, retries and goal attribution.
  if (/^\s*\/plan\s+\S/.test(text)) return { planMode: true as const };
  if (/^\s*\/goal\s+\S/.test(text)) return { goalMode: true as const };
  return {};
}

export const goalArgumentHint = (ko: boolean) => ko ? "/goal 뒤에 목표를 입력하세요." : "Type an objective after /goal.";
export const needsArguments = (text: string) => /^\/(?:plan|goal)?$/.test(text.trim());
const localNames = ["/mention", "/permissions", "/context", "/usage", "/plugins", "/mcp", "/status", "/model", "/new", "/clear", "/resume", "/copy", "/rename", "/archive"];
// Reserve the complete token even if the picker is offline. A model argument
// must never fall through to a message or a queued follow-up.
export function modelArgument(text: string): string | null {
  const value = text.trim();
  return /^\/model(?:\s|$)/.test(value) ? value.slice(6).trim() : null;
}
export function uniqueModel<T extends { id: string }>(models: T[], argument: string) {
  if (!argument || /\s/.test(argument) || argument.startsWith("-")) return null;
  const matches = models.filter(model => model.id === argument);
  return matches.length === 1 ? matches[0] : null;
}
export const modelArgumentHint = (ko: boolean) => ko
  ? "모델이나 옵션을 확인할 수 없습니다. /model로 지원 모델을 확인하세요."
  : "Check the model and options. Enter /model to see available models.";

export function resumeQuery(text: string): string | null {
  const value = text.trim();
  return /^\/resume(?:\s|$)/i.test(value) ? value.slice(7).replace(/\s+/g, " ").trim() : null;
}

export function renameArgument(text: string): string | null {
  const value = text.trim();
  return /^\/rename(?:\s|$)/.test(value) ? value.slice(7).trim() : null;
}

export const hasPermissionArgument = (text: string) => /^\/permissions\s/.test(text.trim());

// Recognize the entire command token, even when a fresh chat is unavailable.
// A path such as /new/report must remain ordinary input.
export function namedSession(text: string) {
  const match = /^(\/(?:new|clear))(?=\s)([\s\S]+)$/.exec(text.trim());
  if (!match) return null;
  const title = match[2].trim();
  const valid = title.length <= 200 && !/[\u0000-\u001f\u007f\u2028\u2029]/.test(match[2]);
  return { command: match[1], title, valid };
}

export function extraLocalArgument(text: string) {
  return /^(\/(?:copy|archive|plugins|mcp|status|mention|usage|context))\s/.exec(text.trim())?.[1];
}

export function unavailableLocalCommand(text: string, available: string[]) {
  const session = namedSession(text);
  if (session) return !session.valid || !available.includes(session.command);
  if (hasPermissionArgument(text) || extraLocalArgument(text)) return true;
  if (resumeQuery(text) !== null) return !available.includes("/resume");
  if (renameArgument(text) !== null) return !available.includes("/rename");
  const name = modelArgument(text) !== null ? "/model" : text.trim();
  return localNames.includes(name) && !available.includes(name);
}
export const slashQuery = (text: string) => /^\/([\p{L}\p{N}_:.-]*)$/u.exec(text)?.[1]?.toLowerCase() ?? null;

// A caret inside the first token can reopen the picker without editing
// the arguments. Validate the whole token so paths stay ordinary text.
export function slashEdit(draft: string, selectionStart: number, selectionEnd: number) {
  // Submission trims the prompt. Resolve the caret in the same coordinates
  // without rewriting a pasted draft until the user chooses a command.
  if (selectionStart !== selectionEnd) return null;
  const text = draft.trimStart();
  const start = selectionStart - (draft.length - text.length);
  if (!text.startsWith("/") || start < 1) return null;
  const space = text.search(/\s/);
  const token = space < 0 ? text : text.slice(0, space);
  if (start > token.length || slashQuery(token) === null) return null;
  const query = slashQuery(token.slice(0, start));
  if (query === null) return null;
  return {
    query,
    choose(name: string) {
      const completes = query !== "" && name.toLowerCase().includes(token.slice(1).toLowerCase());
      const at = completes ? token.length : start;
      const prefix = name + " ";
      return { text: prefix + text.slice(at + (text[at] === " " ? 1 : 0)), caret: prefix.length };
    },
  };
}

export function workCommands(query: string, ko: boolean, apps: boolean, extra: RuntimeCommand[], local: string[] = []) {
  const choices = workCommandChoices(query, ko, apps, extra, local);
  return choices.disambiguate ? [] : choices.rows;
}

const koreanClaudeSkills: ReadonlyMap<string, string> = new Map([
  ["/dataviz", "데이터 시각화"],
  ["/simplify", "코드 검토 및 간소화"],
  ["/init", "프로젝트 지침 작성 또는 갱신"],
  ["/claude-api", "Claude API 연동 안내"],
  ["/verify", "변경 사항 동작 확인"],
  ["/debug", "문제 원인 진단"],
  ["/recap", "진행 상황과 다음 단계 요약"],
  ["/code-review", "코드 변경 사항 검토"],
  ["/team-onboarding", "팀원용 시작 안내 작성"],
]);

export function workCommandChoices(query: string, ko: boolean, apps: boolean, extra: RuntimeCommand[], local: string[] = []) {
  const rows: Pick<RuntimeCommand, "name" | "description" | "argumentHint">[] = [
    { name: "/goal", description: ko ? "현재 목표 보기 또는 새 목표 입력" : "View or set a goal" },
    { name: "/plan", description: ko ? "변경하기 전에 계획 세우기" : "Plan before making changes" },
  ];
  if (local.includes("/permissions")) rows.push({ name: "/permissions", description: ko ? "권한 설정 열기" : "Open permission settings" });
  if (local.includes("/model")) rows.push({ name: "/model", description: ko ? "모델 선택" : "Choose a model" });
  if (local.includes("/mention")) rows.push({ name: "/mention", description: ko ? "프로젝트 파일 선택" : "Choose a project file" });
  if (local.includes("/usage")) rows.push({ name: "/usage", description: ko ? "계정 사용량과 남은 한도 확인" : "Show account usage and limits" });
  if (local.includes("/mcp")) rows.push({ name: "/mcp", description: ko ? "MCP 서버와 설정 상태 확인" : "Show configured MCP servers" });
  if (local.includes("/plugins")) rows.push({ name: "/plugins", description: ko ? "연결된 플러그인 확인" : "Show connected plugins" });
  if (local.includes("/status")) rows.push({ name: "/status", description: ko ? "현재 모델과 권한, 사용량 확인" : "Show model, permissions and usage" });
  if (local.includes("/context")) rows.push({ name: "/context", description: ko ? "대화 사용량과 세션 관리" : "View context usage and session actions" });
  if (local.includes("/rename")) rows.push({ name: "/rename", description: ko ? "현재 대화 이름 변경" : "Rename this conversation" });
  if (local.includes("/archive")) rows.push({ name: "/archive", description: ko ? "현재 대화 보관" : "Archive this conversation" });
  if (local.includes("/copy")) rows.push({ name: "/copy", description: ko ? "마지막 답변을 마크다운으로 복사" : "Copy the last answer as Markdown" });
  if (local.includes("/resume")) rows.push({ name: "/resume", description: ko ? "이전 대화 이어가기" : "Resume a chat" });
  if (local.includes("/new")) rows.push({ name: "/new", description: ko ? "새 대화 시작 · 제목은 선택 사항" : "Start a new chat with an optional title" });
  if (local.includes("/clear")) rows.push({ name: "/clear", description: ko ? "기록을 남기고 새 대화 시작 · 제목은 선택 사항" : "Keep history and start fresh with an optional title" });
  if (apps) for (const app of INSTALLED_APPS) {
    const name = app.slashCommands.find(alias => alias.toLowerCase().includes(query)) ?? app.slashCommands[0];
    if (name) rows.push({ name, description: ko ? app.name : app.nameEn });
  }
  const seen = new Set([...localNames, ...rows.map(row => row.name), ...(apps ? INSTALLED_APPS.flatMap(app => app.slashCommands) : [])].map(name => name.toLowerCase()));
  const aliases: typeof rows = [];
  const group: typeof rows = [];
  const sizes = new Set<number>();
  const token = "/" + query;
  for (const { name, description, source, sessionTag, skillAlias, skillAliasGroup, argumentHint } of extra) {
    if (name.length > 256 || !slashQuery(name) || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    const label = ko && sessionTag && source === "claude-code"
      ? koreanClaudeSkills.get(name) ?? description
      : description;
    const choice = {
      name, description: [providerLabels[source], label].filter(Boolean).join(" · "),
      ...(typeof argumentHint === "string" && argumentHint.trim() ? { argumentHint: argumentHint.trim() } : {}),
    };
    rows.push(choice);
    if (source === "claude-code" && !sessionTag) {
      if (skillAlias === token) aliases.push(choice);
      if (skillAliasGroup?.name === token) {
        sizes.add(skillAliasGroup.size);
        group.push(choice);
      }
    }
  }
  const rank = (name: string) => name.toLowerCase() === "/" + query ? 0 : name.toLowerCase().startsWith("/" + query) ? 1 : 2;
  // An alias only suggests the real command. Never replace a built-in, a
  // session command, or an exact name, even with a malformed remote catalog.
  if (query && !seen.has(token)) {
    if (!group.length && aliases.length === 1) return { rows: aliases, disambiguate: false };
    if (group.length) {
      const complete = !aliases.length && group.length > 1 && sizes.size === 1 && sizes.has(group.length);
      return { rows: complete ? group : [], disambiguate: complete };
    }
  }
  const names = rows.filter(row => row.name.toLowerCase().includes(query));
  return {
    rows: names.length ? names.sort((a, b) => rank(a.name) - rank(b.name))
      : rows.filter(row => row.description.toLowerCase().includes(query)),
    disambiguate: false,
  };
}
