import { ipc } from "@/lib/ipc";

/** Main keeps what it started for ten minutes, so a minute between two notes is plenty. */
const AGAIN_AFTER_MS = 60_000;
let last: { chatId: string | null; at: number } | null = null;

/** The person is writing a message in this conversation. Says so at the first letter and then once a minute; the text itself stays here. */
export function noteComposing(chatId: string | null): void {
  const now = Date.now();
  if (last && last.chatId === chatId && now - last.at < AGAIN_AFTER_MS) return;
  last = { chatId, at: now };
  void ipc()?.chats.composing?.(chatId).catch(() => undefined); // only a head start: the message goes the same way without it
}
