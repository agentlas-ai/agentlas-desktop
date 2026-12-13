import type { Chat } from "../../shared/types";

interface WorkStartStore {
  create(projectId: string | null): Chat;
  get(id: string): Chat | null;
  hasMessages(id: string): boolean;
}

type Identity = Pick<Chat, "id" | "projectId" | "agentId" | "taskId" | "createdAt" | "updatedAt">;
type Receipt = { expires: number; identity?: Identity };

function emptyWork(chat: Chat, projectId: string | null): boolean {
  return chat.projectId === projectId && chat.originSurface === "work" &&
    chat.kind === "user" && chat.firmId === null && chat.archivedAt === null &&
    !!chat.id && !!chat.taskId && !!chat.agentId && !chat.parentChatId &&
    !chat.lastMessagePreview && !chat.lastActivityAt && !chat.runtimeSelection;
}

// A short-lived, one-read receipt for the originating renderer. No prompt,
// file references or user-provided chat IDs. A miss never starts a chat.
export function workStartReceipts(store: WorkStartStore, now = Date.now) {
  const windows = new WeakMap<object, Map<string, Receipt>>();
  function active(sender: object) {
    let entries = windows.get(sender);
    if (!entries) windows.set(sender, entries = new Map());
    const time = now();
    for (const [key, item] of entries) if (item.expires <= time) entries.delete(key);
    return entries;
  }
  return {
    create(sender: object, key: string, projectId: string | null): Chat | null {
      if (typeof key !== "string" || !/^[a-f0-9-]{36}$/i.test(key) ||
          (projectId !== null && (typeof projectId !== "string" ||
            !projectId || projectId !== projectId.trim()))) return null;
      const entries = active(sender);
      if (entries.has(key)) return null;
      if (entries.size >= 64) entries.delete(entries.keys().next().value!);
      const receipt: Receipt = { expires: now() + 60_000 };
      entries.set(key, receipt);
      const chat = store.create(projectId);
      if (emptyWork(chat, projectId)) {
        const { id, agentId, taskId, createdAt, updatedAt } = chat;
        receipt.identity = { id, projectId, agentId, taskId, createdAt, updatedAt };
      }
      return chat;
    },
    read(sender: object, key: string, projectId: string | null): Chat | null {
      const receipt = active(sender).get(key);
      const expected = receipt?.identity;
      if (!receipt || !expected || expected.projectId !== projectId) return null;
      delete receipt.identity;
      const chat = store.get(expected.id);
      if (!chat || !emptyWork(chat, projectId) || chat.id !== expected.id ||
          chat.taskId !== expected.taskId || chat.agentId !== expected.agentId ||
          chat.createdAt !== expected.createdAt || chat.updatedAt !== expected.updatedAt ||
          store.hasMessages(expected.id)) return null;
      return chat;
    },
  };
}
