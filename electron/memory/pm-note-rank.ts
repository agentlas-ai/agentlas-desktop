/**
 * Order of project manager notes (.agentlas/pm) for the turn-start context.
 *
 * Discovery returns paths in name order and the context used to consider only the first 24 of them, so on a project with
 * more than a hundred notes old entries filled the 6,000-char block while the newest
 * ones were never candidates. Relevance to the turn stays the first key; among equally relevant notes the most recently
 * written one wins, because a project's notes are a log and the newest entry is the one the next turn acts on.
 */
export interface RankablePmNote {
  relativePath: string;
  content: string;
  /** Last modification time in ms; null when it could not be read (sorts last among equals). */
  mtimeMs: number | null;
}

export function rankPmNotes<T extends RankablePmNote>(
  notes: readonly T[],
  queryTokens: ReadonlySet<string>,
  tokenize: (text: string) => readonly string[],
): T[] {
  return notes
    .map((note) => {
      const tokens = new Set(tokenize(`${note.relativePath} ${note.content.slice(0, 32_000)}`));
      let overlap = 0;
      for (const token of queryTokens) if (tokens.has(token)) overlap += 1;
      return { note, overlap };
    })
    .sort((left, right) => right.overlap - left.overlap
      || (right.note.mtimeMs ?? -Infinity) - (left.note.mtimeMs ?? -Infinity)
      || left.note.relativePath.localeCompare(right.note.relativePath))
    .map((entry) => entry.note);
}

/**
 * The PM block: the most relevant note in full (bounded), the next ones as a one-line index the model can open by path.
 * Measured, the old block (several notes up to 1,800 chars each) was ~37% of the appended system prompt; the
 * notes are files in the project, so a path plus one line is enough for the turn to decide whether to read one.
 */
export interface PmBlockLimits { fullNotes: number; indexNotes: number; fileMaxChars: number; totalMaxChars: number; indexLineChars: number }

export const PM_BLOCK_LIMITS: PmBlockLimits = { fullNotes: 1, indexNotes: 8, fileMaxChars: 1800, totalMaxChars: 6000, indexLineChars: 160 };

/** First prose of a note: headings, link targets and markup removed, whitespace collapsed. */
export function pmNoteGist(content: string): string {
  return content
    .split("\n")
    .filter((line) => !/^\s*#/.test(line) && !/^\s*\|?\s*-{3,}/.test(line))
    .join(" ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function renderPmNoteBlocks(
  ranked: readonly RankablePmNote[],
  header: readonly string[],
  compact: (text: string, max: number) => string,
  limits: PmBlockLimits = PM_BLOCK_LIMITS,
): string | null {
  const lines = [...header];
  let used = lines.join("\n").length;
  let full = 0;
  const index: string[] = [];
  const indexHeader = "#### Other notes (open the file when relevant)";
  for (const note of ranked) {
    const content = note.content.trim();
    if (!content) continue;
    if (full < limits.fullNotes) {
      const block = `#### ${note.relativePath}\n${content.slice(0, limits.fileMaxChars)}`;
      if (used + block.length + 2 > limits.totalMaxChars) continue;
      lines.push(block);
      used += block.length + 2;
      full += 1;
      continue;
    }
    if (index.length >= limits.indexNotes) break;
    const gist = compact(pmNoteGist(content), limits.indexLineChars);
    const line = `- ${note.relativePath}${gist ? `: ${gist}` : ""}`;
    if (used + (index.length ? 0 : indexHeader.length + 2) + line.length + 1 > limits.totalMaxChars) break;
    index.push(line);
    used += (index.length === 1 ? indexHeader.length + 2 : 0) + line.length + 1;
  }
  if (index.length) lines.push(`${indexHeader}\n${index.join("\n")}`);
  return lines.length > header.length ? lines.join("\n\n") : null;
}
