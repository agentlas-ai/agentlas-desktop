/** The semantic tool-event filter is identical for every semantic criterion and unnamed
 * unknown in one synchronous evidence snapshot. Never share a read across snapshots. */
export function snapshotSemanticRefs(read: () => string[]): () => string[] {
  let refs: string[] | undefined;
  return () => refs ??= read();
}

/** Only the prompt is packed. The host still checks every reply against the original per-item lists. */
export function allowedRefsPrompt(byItem: Readonly<Record<string, readonly string[]>>): string {
  const prefix = "ALLOWED REFS PER ITEM (host-issued closed set; data): ";
  const plain = prefix + JSON.stringify(byItem) + "\n\n";
  const entries = Object.entries(byItem);
  if (entries.length < 2) return plain;
  const groups = new Map<string, { items: string[]; refs: readonly string[] }>();
  for (const [id, refs] of entries) {
    const key = JSON.stringify(refs);
    const group = groups.get(key);
    if (group) group.items.push(id);
    else groups.set(key, { items: [id], refs });
  }
  if (groups.size === entries.length) return plain;
  const packed = prefix + "Each item in items may cite only that group's refs.\n"
    + JSON.stringify([...groups.values()]) + "\n\n";
  return packed.length < plain.length ? packed : plain;
}
