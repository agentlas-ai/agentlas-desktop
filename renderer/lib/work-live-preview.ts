// Unmarked partial events can include earlier narration. Match the phone's
// two-paragraph window, without inferring a durable answer boundary.
export function workLivePreview(text: string) {
  const body = text.trimEnd();
  const last = body.lastIndexOf("\n\n");
  if (last < 2) return null;
  const previous = body.lastIndexOf("\n\n", last - 2);
  if (previous < 2 || !body.slice(previous + 2, last).trim()) return null;
  const earlier = body.slice(0, previous);
  // Leave rich blocks, code, lists, and ambiguous separators together.
  if (!earlier.includes("\n\n") || /[\x60~*_\[\]<>|\\\r]|\n{3}|^(?:[ \t]|#|[-+] |\d+[.)] )/m.test(earlier)
    || earlier.endsWith("\n") || body[previous + 2] === "\n") return null;
  return { earlier, recent: previewStrong(text.slice(previous + 2)) };
}

// Only the rendering copy gets the missing delimiter during a partial span.
export function previewStrong(text: string): string {
  const start = text.lastIndexOf("\n\n");
  const offset = start < 0 ? 0 : start + 2;
  if (!text.startsWith("**", offset)) return text;
  const span = text.slice(offset + 2).trimEnd();
  if (!span || span.trimStart() !== span || /[\r\n*\\]/.test(span) || /[\x60~]/.test(text)) return text;
  return text.trimEnd() + "**";
}
