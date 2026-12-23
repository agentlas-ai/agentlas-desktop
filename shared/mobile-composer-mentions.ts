/**
 * What the composer's "@" menu offers beside agents and projects, for the paired phone: the skill plugins of one conversation and the apps
 * made in it (electron/harness/composer-mentions.ts, the window's own menu). Picking one only writes its name into the words, as there.
 * The phone has the agents and the projects from the snapshot, so it offers those to any Desktop. The names of saved keys, which the
 * window's menu lists too, are not sent.
 */
export const MOBILE_COMPOSER_MENTIONS_CAPABILITY = "composer-mentions-v1";
export const MOBILE_COMPOSER_MENTION_METHODS = ["composer.mentions"] as const;

/** The Rust wire table of the bridge does not list this method and would refuse the frame (electron/mobile-bridge/rust-service.ts). */
export function isMobileComposerMentionMethod(method: unknown): boolean {
  return (MOBILE_COMPOSER_MENTION_METHODS as readonly unknown[]).includes(method);
}

/** `insert` starts with "@" and is what the words get; `name` and `description` are the row. */
export interface MobileComposerMention { insert: string; name: string; description?: string }
export interface MobileComposerMentions { plugins: MobileComposerMention[]; apps: MobileComposerMention[] }
