/**
 * What the owner is shown versus what the agents can reach (owner 2026-11-04: domain-owned tools stay out of the One/Work "@"
 * menu while the agents can still use them).
 *
 * Two readers of the same conversation menu (mcp-tools/domain-tool-menu.ts), two rules:
 *  - the agents' readers (the judge, the model's lookups, the prompt's name lists) keep `pluginInToolMenu`;
 *  - the owner's readers (the composer's "@" menu) use `pluginInUserMenu` below, which also hides what any domain owns from an
 *    ordinary One/Work conversation. A domain conversation (a domain's Work project) lists its own restricted menu as before,
 *    and an explicit "@name" typed by hand still opens a plugin (auto-select.ts hasExplicitMention).
 *
 * Domain ownership is data: every domain that owns Work projects declares its own on its
 * project-domain binding (invocation/project-domain-binding.ts domainOwnedPlugins), so this file names no domain.
 */
import { domainOwnedPlugins } from "../invocation/project-domain-binding";
import { pluginInToolMenu, type ToolMenu } from "./domain-tool-menu";

/** Every plugin a product domain owns. */
export function domainOwnedPluginSlugs(): readonly string[] {
  return [...new Set(domainOwnedPlugins())];
}

/** Whether a plugin is offered to the owner in a conversation's "@" menu. */
export function pluginInUserMenu(menu: ToolMenu, slug: string): boolean {
  return pluginInToolMenu(menu, slug) && (menu.restricted || !domainOwnedPluginSlugs().includes(slug));
}
