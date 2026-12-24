import { stripAllMemoryEventBlocks } from "../memory/events";
import { flattenAskFences } from "../../shared/ask-fence-flatten";
import { stripAgentControlBlocks } from "../../shared/agent-control-blocks";
import { stripStrayProtocolTokens } from "../../shared/protocol-token-strip";

/**
 * A Preview answer as words for a person. An agent's own instructions often end with "close every reply with a `## Memory Events` record", and a Preview
 * is never remembered, so nothing used to take that record out: the window and the phone both printed the JSON. Only its text is dropped here; nothing is
 * recorded from it. A question card becomes the question and its choices, as on every screen that has no card.
 */
export function previewReplyText(text: string, locale: "ko" | "en"): string {
  const words = stripAgentControlBlocks(flattenAskFences(stripAllMemoryEventBlocks(text).cleanedText, locale));
  return String(stripStrayProtocolTokens(words) ?? "").trim();
}

/** What a finished Preview turn gives the conversation. An answer that held only its record is no answer (not an empty one). */
export function previewOutcome(result: { text: string; failure?: { providerCode?: string | null; kind?: string } | null }, locale: "ko" | "en"): { text: string; failure: string | null } {
  const text = previewReplyText(result.text, locale);
  return { text, failure: result.failure ? (result.failure.providerCode ?? result.failure.kind ?? "failed") : text ? null : "empty_answer" };
}
