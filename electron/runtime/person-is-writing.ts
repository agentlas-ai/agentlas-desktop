import { getChat } from "../store/chats";

/** The person began to write in this conversation (null: one that is not made yet, or the personal agent), in the window or on the phone. Says how many programs it started. */
export async function personIsWriting(chatId: string | null): Promise<number> {
  const chat = chatId ? getChat(chatId) : null;
  // A Goal's conversation and one on another runtime do not ask these questions of Claude.
  if (chat?.goalId || (chat?.runtimeSelection?.kind && chat.runtimeSelection.kind !== "claude-code")) return 0;
  const [{ prepareJudgesForComposing }, { runClaudeCode }] = [await import("./composing-prewarm"), await import("./claude-code")];
  return prepareJudgesForComposing(async (request) => (await runClaudeCode(request, { onPartial: () => {}, onStatus: () => {} })).text === "started");
}
