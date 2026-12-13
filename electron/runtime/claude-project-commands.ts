import fs from "node:fs";
import path from "node:path";
import type { ImageAttachment, RuntimeCommand } from "../../shared/types";

const yaml = require("js-yaml") as { load(input: string, options: { schema: unknown }): unknown; JSON_SCHEMA: unknown };
const valid = /^[\p{L}\p{N}_-][\p{L}\p{N}_.-]{0,127}$/u;
const local = new Set(["model","permissions","context","new","clear","goal","plan"]);
const directory = (p: string) => fs.lstatSync(p, { throwIfNoEntry: false })?.isDirectory() === true;

// Read metadata only. Do not interpret command bodies, follow project links or expose
// arbitrary first lines as descriptions on a paired phone.
function metadata(file: string): Record<string, unknown> | null {
  if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) return null;
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const head = Buffer.alloc(8192);
    const text = head.toString("utf8", 0, fs.readSync(fd, head, 0, head.length, 0)).replace(/^\uFEFF/, "");
    if (!/^---[ \t]*\r?\n/.test(text)) return {};
    const header = /^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*\r?$/m.exec(text);
    if (!header) return null;
    const fields = yaml.load(header[1], { schema: yaml.JSON_SCHEMA }) ?? {};
    if (typeof fields !== "object" || Array.isArray(fields)) return null;
    return fields as Record<string, unknown>;
  } finally { fs.closeSync(fd); }
}

// Only legacy commands use folder namespaces. A nested file inside a skill
// is reference material, never a separate slash command.
function* entries(parent: string, skill: boolean, onPartial?: () => void) {
  const pending = [{ dir: parent, prefix: "" }];
  let remaining = 400;
  for (const { dir, prefix } of pending) {
    if (remaining === 0) {
      onPartial?.();
      break;
    }
    let files: string[];
    try {
      if (!directory(dir)) continue;
      files = fs.readdirSync(dir).sort();
      if (files.length > remaining) {
        onPartial?.();
        files.length = remaining;
      }
    } catch { onPartial?.(); continue; }
    remaining -= files.length;
    for (const file of files) {
      const entry = path.join(dir, file);
      try {
        if (!skill && valid.test(file) && directory(entry)) {
          if (prefix.length + file.length < 254) pending.push({ dir: entry, prefix: prefix + file + ":" });
          continue;
        }
        if (!skill && !file.endsWith(".md")) continue;
        const leaf = skill ? file : file.slice(0, -3);
        if (!valid.test(leaf) || prefix.length + leaf.length > 255) continue;
        if (skill && !directory(entry)) continue;
        yield { name: prefix + leaf, filePath: skill ? path.join(entry, "SKILL.md") : entry };
      } catch { continue; }
    }
  }
}

export function projectClaudeCommands(folder: string | null | undefined, disabled: ReadonlySet<string>, includeAliases = false): RuntimeCommand[] {
  const result: RuntimeCommand[] = [];
  if (!folder || !path.isAbsolute(folder)) return result;
  const base = path.join(folder, ".claude");
  try { if (!directory(base)) return result; } catch { return result; }
  const seen = new Set(local);
  const aliases = new Map<string, RuntimeCommand[]>();
  let partial = false;
  const markPartial = () => { partial = true; };
  for (const layout of ["skills", "commands"]) {
    const skill = layout === "skills";
    for (const { name, filePath } of entries(path.join(base, layout), skill, markPartial)) {
      const key = name.toLowerCase();
      if (seen.has(key) || disabled.has(key)) continue;
      try {
        const data = metadata(filePath);
        if (!data) continue;
        seen.add(key);
        if ("user-invocable" in data && data["user-invocable"] !== true) continue;
        // Claude advertises the directory as the slash token. The personal
        // skill selector uses the frontmatter name, so honor both exclusions.
        if (skill && data.name !== undefined) {
          if (typeof data.name !== "string" || !data.name.trim()) continue;
          if (disabled.has(data.name.trim().replace(/^\//, "").toLowerCase())) continue;
        }
        const description = typeof data.description === "string" ? data.description.replace(/\s+/g, " ").trim().slice(0,120) : "";
        const row: RuntimeCommand = { name: "/" + name, source: "claude-code", description };
        const hint = data["argument-hint"];
        if (typeof hint === "string") {
          const clean = hint.replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "")
            .replace(/[\s\p{Cc}]+/gu, " ").trim();
          if (clean) row.argumentHint = Array.from(clean).slice(0, 100).join("");
        }
        result.push(row);
        if (includeAliases && skill && typeof data.name === "string" && valid.test(data.name)) {
          const alias = data.name.toLowerCase();
          const group = aliases.get(alias);
          if (group) group.push(row);
          else aliases.set(alias, [row]);
        }
        // A truncated scan cannot establish that an alias is unique.
        if (result.length === 200) return result;
      } catch { /* An invalid header or disappearing file cannot break other menus. */ }
    }
  }
  if (partial) return result;
  // Match the advertised folder before resolving a display name. Ambiguous
  // names require an explicit folder selection, never directory iteration order.
  for (const [alias, group] of aliases) {
    if (seen.has(alias) || disabled.has(alias)) continue;
    if (group.length === 1) group[0].skillAlias = "/" + alias;
    else for (const row of group) row.skillAliasGroup = { name: "/" + alias, size: group.length };
  }
  return result;
}

export function disabledClaudeNames(items: readonly { kind: string; source: string; enabled: boolean; name: string }[]) {
  return new Set(items.filter(item => item.source === "claude" && item.kind === "skill" && !item.enabled)
    .map(item => item.name.replace(/^\//, "").toLowerCase()));
}

// Claude parses the last text block for a slash command. Never split on a slash
// found in history, quotes or host instructions. Keep the exact context prefix.
export function projectCommandSuffix(full: string, prompt: string, folder: string, disabled: ReadonlySet<string>): string | undefined {
  if (!prompt.startsWith("/") || (full !== prompt && !full.endsWith("\n" + prompt))) return;
  const name = prompt.split(/\s/, 1)[0];
  if (projectClaudeCommands(folder, disabled).some(row => row.name === name)) return prompt;
}

// A warm CLI can keep the command names it read at startup. This bounded
// process-local hint can prevent reuse, but can never enable a command.
export function residentCommandNames(list: unknown): ReadonlySet<string> {
  if (!Array.isArray(list) || list.length > 2048 || !list.every(value => typeof value === "string")) return new Set();
  return new Set(list.filter(name => name.length <= 255));
}

// Claude's init lists names only. Keep file identities for the life of one Work
// process, including both candidates when a skill shadows a legacy command.
// No command text is read or persisted. A change can only veto process reuse.
export function projectCommandVersions(folder: string, only?: string): ReadonlyMap<string, string> {
  const versions = new Map<string, string>();
  if (!folder || !path.isAbsolute(folder)) return versions;
  const base = path.join(folder, ".claude");
  try { if (!directory(base)) return versions; } catch { return versions; }
  for (const layout of ["skills", "commands"]) {
    for (const { name, filePath } of entries(path.join(base, layout), layout === "skills")) {
      if ((only !== undefined && only !== name) || local.has(name.toLowerCase())) continue;
      try {
        const stat = fs.lstatSync(filePath, { bigint: true, throwIfNoEntry: false });
        if (!stat?.isFile()) continue;
        const stamp = [layout, stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(":");
        versions.set(name, (versions.get(name) ?? "") + "/" + stamp);
      } catch { /* A disappearing file must not prevent ordinary turns. */ }
    }
  }
  return versions;
}

export function needsClaudeCommandRefresh(names: ReadonlySet<string> | undefined, prompt: string | undefined,
  folder: string, disabled: ReadonlySet<string>, initial?: ReadonlyMap<string, string>): boolean {
  if (!prompt?.startsWith("/")) return false;
  const name = prompt.split(/\s/, 1)[0].slice(1);
  if (initial && (initial.has(name) || names?.has(name)) &&
      initial.get(name) !== projectCommandVersions(folder, name).get(name)) return true;
  if (names?.has(name)) return false;
  return projectCommandSuffix(prompt, prompt, folder, disabled) !== undefined;
}

// Use one transport for the entire group so a fallback never loses or reorders a photo.
export function claudeInlineImages(images: readonly ImageAttachment[] = []): readonly ImageAttachment[] {
  if (!images.every(image => image.data && /^image\/(?:png|jpe?g|gif|webp)$/i.test(image.mediaType))) return [];
  return images.map(image => ({ ...image, mediaType: image.mediaType.toLowerCase().replace("image/jpg", "image/jpeg") }));
}

export type ClaudeCommandBlock = string | { suffix: string; typed: string };

// The group marker belongs to the transcript. Do not pass it as $ARGUMENTS
// when the pictures are already in the message. Never strip arbitrary comments.
export function claudeCommandBlock(suffix: string, fileGroupId: string | undefined, imageCount: number): ClaudeCommandBlock | undefined {
  if (!fileGroupId) return suffix.includes("agentlas-chat-files:") ? undefined : suffix;
  const end = "\n\n<!-- agentlas-chat-files:v1:" + fileGroupId + " -->";
  if (!imageCount || !suffix.endsWith(end)) return;
  const typed = suffix.slice(0, -end.length);
  if (typed.includes("agentlas-chat-files:")) return;
  return { suffix, typed };
}

export function claudeInputBlocks(text: string, command?: ClaudeCommandBlock, images: readonly ImageAttachment[] = []) {
  const suffix = typeof command === "string" ? command : command?.suffix;
  const typed = typeof command === "string" ? command : command?.typed;
  const parts = [text];
  if (suffix && typed && (text === suffix || text.endsWith("\n" + suffix))) {
    parts.length = 0;
    if (text !== suffix) parts.push(text.slice(0, -suffix.length));
    // Keep Work replies out of $ARGUMENTS. Only detach a complete quote.
    const boundary = typed.lastIndexOf("\n\n> ↪ ");
    const quote = boundary > 0 ? typed.slice(boundary + 2) : "";
    if (typed.startsWith("/") && /^> ↪ [^\r\n]*\n/.test(quote) &&
        quote.split("\n").slice(1).every(line => line === ">" || line.startsWith("> "))) {
      parts.push(quote + "\n", typed.slice(0, boundary));
    } else {
      parts.push(typed);
    }
  }
  return [
    ...images.map(image => ({
      type: "image" as const,
      source: { type: "base64" as const, media_type: image.mediaType, data: image.data },
    })),
    ...parts.map(value => ({ type: "text" as const, text: value })),
  ];
}
