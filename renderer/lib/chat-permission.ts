/*
 * The permission chosen in one conversation's composer. Leaving the conversation unmounts the composer, so a level kept only in the component
 * went back to the default each time. It is kept per conversation and never carried into another one. Only a level that differs from the
 * default is stored. Best effort: no storage means the default, never a broken composer.
 */
export type ChatPermission = "read" | "write" | "full";
export const DEFAULT_CHAT_PERMISSION: ChatPermission = "write";
const KEY = "agentlas.chat-permissions.v1";
const MAX_CHATS = 200;

type Rows = Array<[string, ChatPermission]>;

function rows(storage: Storage | undefined): Rows {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(KEY) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter((row): row is [string, ChatPermission] => Array.isArray(row) && typeof row[0] === "string" && (row[1] === "read" || row[1] === "full"))
      : [];
  } catch { return []; }
}

const local = (): Storage | undefined => { try { return typeof window === "undefined" ? undefined : window.localStorage; } catch { return undefined; } };

export function readChatPermission(chatId: string | null | undefined): ChatPermission {
  return (chatId && rows(local()).find(([id]) => id === chatId)?.[1]) || DEFAULT_CHAT_PERMISSION;
}

export function writeChatPermission(chatId: string | null | undefined, level: ChatPermission): void {
  if (!chatId) return;
  try {
    const next = rows(local()).filter(([id]) => id !== chatId);
    if (level !== DEFAULT_CHAT_PERMISSION) next.push([chatId, level]);
    local()?.setItem(KEY, JSON.stringify(next.slice(-MAX_CHATS)));
  } catch { /* quota or security: choosing a level must never break */ }
}
