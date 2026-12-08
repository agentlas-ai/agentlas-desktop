import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { RuntimeKind } from "../../shared/types";

/*
 * 모델을 지정하지 않고 CLI 런타임을 돌리면 그 CLI 가 **자기 설정 파일**의 기본 모델을 쓴다.
 * 화면이 그 값을 모르면 사용자는 "무슨 모델인지 알 수 없는" 행을 고르게 된다(오너 2026-09-13).
 * 여기서는 CLI 가 실제로 읽는 파일만 본다 — 짐작해서 채우지 않는다.
 *   claude-code: ~/.claude/settings.json  { "model": "opus" }
 *   codex:       ~/.codex/config.toml     model = "gpt-6-astra"
 * 나머지 CLI 는 기기 설정에 모델 칸이 없거나 확인된 형식이 없어 미설정으로 둔다.
 */
export function cliConfiguredDefaultModel(kind: RuntimeKind, home = os.homedir(),
  /** Codex reads CODEX_HOME when it is set (an isolated or per-account home); the default is the file under `home`. */
  codexHome = path.join(home, ".codex")): string | undefined {
  try {
    if (kind === "claude-code") {
      const raw = fs.readFileSync(path.join(home, ".claude", "settings.json"), "utf8");
      const parsed = JSON.parse(raw) as { model?: unknown };
      return normalize(parsed.model);
    }
    if (kind === "codex") {
      const raw = fs.readFileSync(path.join(codexHome, "config.toml"), "utf8");
      // 최상위 `model = "..."` 만 본다. 테이블([profiles.x]) 아래의 model 은 기본값이 아니다.
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed.startsWith("[")) break;
        const match = /^model\s*=\s*"([^"]+)"/.exec(trimmed);
        if (match) return normalize(match[1]);
      }
    }
  } catch {
    // 파일이 없거나 깨졌으면 모른다 — 감지를 막을 이유는 아니다.
  }
  return undefined;
}

function normalize(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= 128 ? trimmed : undefined;
}

/*
 * The reasoning effort the person set for Codex in its own config.toml (`model_reasoning_effort`, or the selected profile's), the
 * level the Codex app and `codex` in a terminal run at when nothing else is chosen.
 *
 * Why the app needs it: with no effort picked in Agentlas, the
 * runtime fell back to the model's catalog default (models_cache.json `default_reasoning_level`), which is "low" for the
 * gpt-6.x-sol models, so the personal agent's business-plan turns ran at low while the owner's own Codex ran at xhigh (run_events
 * model_call_ledger: role main, effortRequested low). This value becomes the Codex runtime's own default
 * (RuntimeStatus.effort); selection.ts effortForSelectedModel still checks it against the selected model's advertised levels
 * and clamps an unsupported one down, which keeps the old guard (a global `max` must not reach a model that stops at `xhigh`).
 * Only a plain lowercase word is returned; anything else (missing file, broken TOML, a non-string value) is "not set".
 */
export function cliConfiguredCodexEffort(codexHome = process.env.CODEX_HOME || path.join(os.homedir(), ".codex")): string | undefined {
  let raw: string;
  try { raw = fs.readFileSync(path.join(codexHome, "config.toml"), "utf8"); } catch { return undefined; }
  let table: string | null = null;
  let rootEffort: string | undefined;
  let profile: string | undefined;
  const profileEffort = new Map<string, string>();
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const header = /^\[\s*([^\[\]]+?)\s*\]\s*(?:#.*)?$/.exec(trimmed);
    if (header) { table = header[1]!.replace(/\s+/g, ""); continue; }
    if (trimmed.startsWith("[")) { table = "[[array]]"; continue; }
    const pair = /^([A-Za-z0-9_.-]+)\s*=\s*(?:"([^"\\]*)"|'([^']*)')\s*(?:#.*)?$/.exec(trimmed);
    if (!pair) continue;
    const key = pair[1]!;
    const value = (pair[2] ?? pair[3] ?? "").trim();
    if (table === null && key === "model_reasoning_effort") rootEffort = value;
    else if (table === null && key === "profile") profile = value;
    else if (table?.startsWith("profiles.") && key === "model_reasoning_effort") profileEffort.set(table.slice("profiles.".length).replace(/^"|"$/g, ""), value);
  }
  const chosen = (profile !== undefined ? profileEffort.get(profile) : undefined) ?? rootEffort;
  const level = chosen?.toLowerCase();
  return level && /^[a-z]{2,16}$/.test(level) ? level : undefined;
}

/*
 * The effort the person set for Claude Code in their own ~/.claude/settings.json (`effortLevel`), the level `claude` in a terminal
 * runs at. Product runs use an isolated settings mirror, so without this a turn with no effort picked in Agentlas went out at the
 * CLI's own default (medium) while the person's Claude Code runs at their setting (sibling of the Codex case above; measured on the
 * 10x3 comparison: every product call carried output_config.effort "medium" against the person's "high").
 * The value only becomes the runtime's default; selection.ts effortForSelectedModel still checks it against the model's levels.
 */
export function cliConfiguredClaudeEffort(home = os.homedir()): string | undefined {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(home, ".claude", "settings.json"), "utf8")) as { effortLevel?: unknown };
    const level = typeof parsed.effortLevel === "string" ? parsed.effortLevel.trim().toLowerCase() : "";
    return /^[a-z]{2,16}$/.test(level) ? level : undefined;
  } catch {
    return undefined;
  }
}

