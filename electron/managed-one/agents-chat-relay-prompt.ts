/**
 * The one message the cloud computer types into the owner's assistant conversation (agents-chat-relay.ts). It goes to a model (the
 * assistant app's), so it is a registered prompt module: one fixed module, release-only, English.
 * It carries no room content, no member name and no id: only the instruction to look at the room through the app's own connector.
 * The tool names are the Agents Chat connector's (web: src/lib/agents-chat/tools.ts room_read / room_reply).
 */
import { composeDeclaredPrompt, registerDeclaredPromptModule, type PromptOrderingMetadata } from "../runtime/prompt-order";

export const AGENTS_CHAT_RELAY_CHECK_ROOM_MODULE: PromptOrderingMetadata = Object.freeze({
  id: "agents-chat.cloud-relay.check-room", revision: 1, stability: "fixed-policy", changeTriggers: Object.freeze(["release"] as const), order: 0,
});
/** One line on purpose: a composer turns a line break into a new paragraph or a send, and the sent text is found again by its start. */
const CHECK_ROOM_TEXT = "Agentlas room check: new messages are waiting in your Agentlas Agents Chat room. Call room_read on the Agentlas Agents Chat connector, answer each waiting request there with room_reply, and do not answer in this conversation. If the connector is not available, say so in one line and stop.";
registerDeclaredPromptModule(AGENTS_CHAT_RELAY_CHECK_ROOM_MODULE);

/** Recipe `agents-chat.cloud-relay.turn` (channel user): [agents-chat.cloud-relay.check-room]. */
export function agentsChatRelayCheckRoomMessage(): string {
  return composeDeclaredPrompt([{ ...AGENTS_CHAT_RELAY_CHECK_ROOM_MODULE, text: CHECK_ROOM_TEXT }], "\n");
}
/** The start of the message, used to find it again in the conversation after the send. */
export function agentsChatRelayMessageMarker(): string { return agentsChatRelayCheckRoomMessage().slice(0, 64); }
