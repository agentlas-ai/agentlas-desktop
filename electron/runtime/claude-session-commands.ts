import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { RuntimeCommand } from "../../shared/types";
import { getDb } from "../store/db";
import { claudeCommandBlock, projectCommandSuffix } from "./claude-project-commands";

// A name in system/init can be a private or terminal-only control. Only offer
// commands with verified behavior in a noninteractive session.
const supported = [
  { name: "dataviz", description: "Visualize data" },
  { name: "simplify", description: "Review and simplify code" },
  { name: "init", description: "Create or update project instructions in CLAUDE.md" },
  { name: "claude-api", description: "Build with the Claude API" },
  { name: "verify", description: "Check that changes work" },
  { name: "debug", description: "Diagnose Claude Code issues" },
  { name: "recap", description: "Summarize progress and the next step" },
  { name: "code-review", description: "Review code changes" },
  { name: "team-onboarding", description: "Help teammates get started" },
];
type Binding = { chatId: string; cwd: string; owner: string; sessionId: string; fingerprint: string };
type Advertisement = { sessionId: string; names: string[] };
type Init = { type?: string; subtype?: string; parent_tool_use_id?: string | null; isSidechain?: boolean;
  session_id?: string; slash_commands?: unknown };

export function claudeCommandInit(ev: Init): Advertisement | null {
  if (ev.type !== "system" || ev.subtype !== "init" || ev.parent_tool_use_id || ev.isSidechain ||
      typeof ev.session_id !== "string" || !ev.session_id.trim()) return null;
  const list = ev.slash_commands;
  const valid = Array.isArray(list) && list.length <= 2048 && list.every(item => typeof item === "string");
  return { sessionId: ev.session_id, names: valid ? supported.map(s => s.name).filter(name => list.includes(name)) : [] };
}

// The renderer and daemon can be separate processes. Store one bounded hint
// per chat. Rejoin it to the actual resume row on every read, including send.
// Never persist raw provider frames, directory names, or command bodies.
const key = (chat: string) => "work.claude.commands.v1:" + chat;
const digest = (b: Binding) => createHash("sha256").update(JSON.stringify(
  [b.chatId, b.owner, b.sessionId, b.fingerprint, path.resolve(b.cwd)])).digest("hex");
const expiresIn = 30 * 60_000;

export function saveClaudeCommands(binding: Binding, init: Advertisement | null) {
  try {
    const { chatId, owner, sessionId, fingerprint } = binding;
    const names = init?.sessionId === sessionId ? init.names : [];
    const value = JSON.stringify({ id: digest(binding), at: Date.now(), names });
    getDb().prepare(`INSERT OR REPLACE INTO meta(key,value)
      SELECT ?, ? FROM chat_runtime_sessions
      WHERE chat_id=? AND kind='claude-code' AND agent_id=? AND session_id=? AND fingerprint=?`)
      .run(key(chatId), value, chatId, owner, sessionId, fingerprint);
  } catch { /* A missing menu hint must not fail an already completed turn. */ }
}

function shadowed(cwd: string, name: string) {
  // A disabled, hidden or unreadable project entry cannot reappear as a built-in.
  const base = path.join(cwd, ".claude");
  for (const group of ["skills", "commands"]) {
    const dir = path.join(base, group);
    for (const part of [base, dir]) {
      const stat = fs.lstatSync(part, { throwIfNoEntry: false });
      if (stat && !stat.isDirectory()) return true;
    }
    if (fs.lstatSync(path.join(dir, group === "skills" ? name : name + ".md"), { throwIfNoEntry: false })) return true;
  }
  return false;
}

export function sessionClaudeCommands(chatId: string, cwd: string, disabled: ReadonlySet<string>,
  expected?: Binding): RuntimeCommand[] {
  if (!chatId || !path.isAbsolute(cwd)) return [];
  try {
    const rows = getDb().prepare(`SELECT m.value, s.agent_id AS owner, s.session_id AS sessionId, s.fingerprint
      FROM meta m JOIN chat_runtime_sessions s ON s.chat_id=? AND s.kind='claude-code'
      WHERE m.key=? ORDER BY s.updated_at DESC LIMIT 1`).all(chatId, key(chatId)) as (Binding & { value: string })[];
    for (const row of rows) {
      const hint = JSON.parse(row.value);
      if (hint?.id !== digest({ ...row, chatId, cwd }) || (expected && hint.id !== digest(expected))) continue;
      const age = Date.now() - hint.at;
      if (!Number.isSafeInteger(hint.at) || age < 0 || age >= expiresIn || !Array.isArray(hint.names)) return [];
      return supported.filter(({ name }) => hint.names.includes(name) && !disabled.has(name) && !shadowed(cwd, name))
        .map(({ name, description }) => ({ name: "/" + name, description, source: "claude-code", sessionTag: hint.id }));
    }
  } catch { /* No valid observation, so only file-based commands are available. */ }
  return [];
}

function resolveWorkCommand(full: string, prompt: string, binding: Binding, disabled: ReadonlySet<string>) {
  if (!prompt.startsWith("/") || (full !== prompt && !full.endsWith("\n" + prompt))) return;
  const token = prompt.split(/\s/, 1)[0];
  if (supported.some(item => "/" + item.name === token) &&
      sessionClaudeCommands(binding.chatId, binding.cwd, disabled, binding).some(row => row.name === token)) {
    return { suffix: prompt, recap: token === "/recap", review: token === "/code-review" };
  }
  const suffix = projectCommandSuffix(full, prompt, binding.cwd, disabled);
  if (suffix) return { suffix, recap: false, review: false };
}

export function workClaudeSuffix(full: string, prompt: string, binding: Binding, disabled: ReadonlySet<string>) {
  return resolveWorkCommand(full, prompt, binding, disabled)?.suffix;
}

export function workClaudeBlock(full: string, prompt: string, binding: Binding, disabled: ReadonlySet<string>,
  fileGroupId: string | undefined, imageCount: number) {
  const command = resolveWorkCommand(full, prompt, binding, disabled);
  if (!command) return;
  const block = claudeCommandBlock(command.suffix, fileGroupId, imageCount);
  if (block && command.review) {
    return { suffix: command.suffix, typed: typeof block === "string" ? block : block.typed, sessionReview: true as const };
  }
  if (!block || !command.recap) return block;

  // Native /recap replaces the entire message, dropping Work context and
  // user-supplied focus. Expand only this session control, never a project skill.
  const focus = (typeof block === "string" ? block : block.typed).slice("/recap".length).trim();
  const recap = "In the conversation's language, summarize the goal, current progress and one next step in one or two plain sentences, under 40 words. Omit implementation details and markdown.";
  return { suffix: command.suffix, typed: focus ? recap + "\n\n" + focus : recap };
}
