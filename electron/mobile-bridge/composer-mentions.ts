/** The "@" menu's plugins and apps for the paired phone (shared/mobile-composer-mentions.ts). */
import type { MobileComposerMention, MobileComposerMentions } from "../../shared/mobile-composer-mentions";
import { composerPluginMentions } from "../harness/composer-mentions";
import { listAgentApps } from "../store/agent-apps";
import { sanitizeMobileBridgeText } from "./sanitize";

const MAX_APPS = 50;

/** `chatId` null: a conversation that is not made yet; it has no apps. */
export async function composerMentionsForPhone(chatId: string | null): Promise<MobileComposerMentions> {
  const plugins = (await composerPluginMentions(chatId)).slice(0, 100).map((plugin): MobileComposerMention => ({
    insert: plugin.mention, name: sanitizeMobileBridgeText(plugin.name, 512), description: sanitizeMobileBridgeText(plugin.description, 1_000) }));
  const seen = new Set<string>();
  const apps: MobileComposerMention[] = [];
  for (const app of chatId ? listAgentApps(chatId) : []) {
    // The name the window's menu shows (ChatInput.tsx generatedAppMentionName).
    const name = sanitizeMobileBridgeText(app.appName || app.manifest.app?.name || app.manifest.title || "", 256).replace(/\s+/gu, " ").trim();
    if (app.status === "archived" || !name || seen.has(name) || apps.length >= MAX_APPS) continue;
    seen.add(name);
    apps.push({ insert: `@${name}`, name });
  }
  return { plugins, apps };
}
