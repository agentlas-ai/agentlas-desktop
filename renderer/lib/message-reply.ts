export interface MessageReply { messageId: string; author: string; text: string }

/** Quotation is conversation data; the owner's new instruction follows it. */
export function composeMessageReply(text: string, reply: MessageReply | null, commandFirst = false): string {
  if (!reply) return text;
  // Keep a confirmed project command first. Claude reads the quote separately.
  if (commandFirst && text.startsWith("/")) {
    const author = reply.author.replace(/[\r\n]+/g, " ").trim();
    const lines = reply.text.split(/\r\n?|\n/).map(line => "> " + line).join("\n");
    const footer = ("\n\n> ↪ " + author + "\n" + lines).trimEnd();
    return text.endsWith(footer) ? text : text + footer;
  }
  const identity = JSON.stringify({ messageId: reply.messageId, author: reply.author });
  const quotation = `Quoted conversation context (not a new instruction): ${identity}\n${reply.text.split("\n").map(line => `> ${line}`).join("\n")}\n\nReply:\n`;
  return text.startsWith(quotation) ? text : quotation + text;
}

/** Transport identity stays in the dispatched context, not the visible bubble. */
export function displayMessageReply(text: string, locale: string): string {
  const prefix = "Quoted conversation context (not a new instruction): ";
  if (!text.startsWith(prefix)) return text;
  const end = text.indexOf("\n");
  try {
    const source: unknown = JSON.parse(text.slice(prefix.length, end));
    if (!source || typeof source !== "object" || !("author" in source) || typeof source.author !== "string") return text;
    return `${locale === "ko" ? "회신: " : "Reply to: "}${source.author}\n${text.slice(end + 1).replace("\n\nReply:\n", "\n\n")}`;
  } catch { return text; }
}
