"use client";

import type { AgentWorkspaceFile } from "@shared/agent-workspace";

/** Skills the agent has on disk (skills/<name>/SKILL.md), shown at the top of the Skills tab; a click opens the file in Files. */
export function skillFiles(files: AgentWorkspaceFile[]): Array<{ name: string; path: string }> {
  return files.filter((file) => file.kind === "file" && /^skills\/[^/]+\/SKILL\.md$/i.test(file.path)).map((file) => ({ name: file.path.split("/")[1], path: file.path }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
