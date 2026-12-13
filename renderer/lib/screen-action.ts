import { BUILTIN_ONE_AGENT_ID, BUILTIN_ORCHESTRATOR_AGENT_ID } from "@shared/builtin-agent-ids";
import { canonicalAgentlasBrowserToolName } from "@shared/graph-browser-observation";
import type { OneActivityItem } from "./one-activity";

// Only a typed operation can select a surface. Never infer one from output text.
export function screenTool(raw: string, argsJson?: string) {
  let name = canonicalAgentlasBrowserToolName(raw), server = "";
  if (name === "call_mcp_tool") {
    try {
      const args = JSON.parse(argsJson || "{}");
      if (typeof args.ServerName !== "string" || typeof args.ToolName !== "string") return null;
      server = args.ServerName;
      name = args.ToolName;
    } catch { return null; }
  } else {
    const match = /^(?:mcp__([a-z_-]+?)__|([a-z_-]+)\.)([a-z_]+)$/u.exec(name);
    if (match) { server = match[1] || match[2]; name = match[3]; }
  }
  if (/^browser_[a-z_]+$/u.test(name)) {
    return { mode: "browser", name, linked: server === "agentlas-browser" } as const;
  }
  if ((/^(?:cua[-_]driver|computer[-_]use)$/u.test(server) || (!server && name === "computer_use")) &&
      /^(?:get_app_state|get_screen|click|double_click|focus_app|move_mouse|scroll|drag|type_text|press_key|set_value|select_text|perform_secondary_action|computer_use)$/u.test(name)) {
    return { mode: "computer", name, linked: false } as const;
  }
  return null;
}

export function latestScreenAction(items: readonly OneActivityItem[]) {
  let latest = true;
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (item.kind !== "tool" || !item.tool) continue;
    if (item.agentId && item.agentId !== BUILTIN_ONE_AGENT_ID && item.agentId !== BUILTIN_ORCHESTRATOR_AGENT_ID) continue;
    const action = screenTool(item.tool.name, item.tool.args);
    if (action) return { ...action, item, latest };
    latest = false;
  }
  return null;
}

export type ScreenAction = NonNullable<ReturnType<typeof latestScreenAction>>;
