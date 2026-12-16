import type { ChatMember } from "@shared/agents-chat";

export const fold = (value: string) => value.normalize("NFKC").toLowerCase();
const boundary = /^(?:에게|한테|이랑|하고|은|는|이|가|랑|와|과|도)?(?:$|[\s\p{P}])/u;
export const before = /[\s(,]/u;

// Use the same longest-name and Korean suffix rules as the room relay.
// The textarea and clipboard always contain the original, unformatted text.
export function mentionsIn(text: string, members: ChatMember[]) {
  const found: { at: number; end: number; member: ChatMember }[] = [];
  if (!/[@＠]/u.test(text)) return found;
  const names = [...members].sort((a, b) => b.name.length - a.name.length);

  for (const match of text.matchAll(/[@＠]/gu)) {
    const at = match.index!;
    if (at && found.at(-1)?.end !== at && !before.test(fold(text[at - 1]))) continue;
    const tail = text.slice(at + 1, at + 41);
    const member = names.find(m => fold(tail.slice(0, m.name.length)) === fold(m.name) &&
      boundary.test(fold(tail.slice(m.name.length))));
    if (!member) continue;
    const end = at + 1 + member.name.length;
    found.push({ at, end, member });
  }
  return found;
}

type Mention = { at: number; end: number; id: string; picked?: boolean };
export type MentionDraft = { text: string; tags: Mention[] };

// Preserve the identity of an unchanged @name across roster refreshes and
// edits before or after it. A former "@Lara 2" must not resolve as "@Lara".
export function bindMentions(previous: MentionDraft | undefined, text: string, members: ChatMember[], pick?: { at: number; member: ChatMember }): MentionDraft {
  if (previous?.text === text && !pick) return previous;
  const tags = new Map<number, Mention>();
  for (const { at, end, member } of mentionsIn(text, members)) tags.set(at, { at, end, id: member.id });
  if (previous?.tags.length) {
    const before = previous.text;
    let left = 0, right = 0;
    const shorter = Math.min(before.length, text.length);
    while (left < shorter && text[left] === before[left]) ++left;
    while (right < shorter - left && text[text.length - 1 - right] === before[before.length - 1 - right]) ++right;
    for (const tag of previous.tags) {
      const shift = tag.end <= left ? 0 : tag.at >= before.length - right ? text.length - before.length : null;
      if (shift === null) continue;
      const at = tag.at + shift, end = tag.end + shift;
      const current = tags.get(at);
      // Typing a longer name can extend a manually typed prefix. A deliberate
      // picker selection stays pinned until edited or explicitly reselected.
      if (!tag.picked && current && current.end > end && current.end > left && at < left) continue;
      tags.set(at, { ...tag, at, end });
    }
  }
  if (pick) tags.set(pick.at, { at: pick.at, end: pick.at + 1 + pick.member.name.length, id: pick.member.id, picked: true });
  return { text, tags: [...tags.values()] };
}

// A null result blocks the entire send. Never silently remove a recipient.
export function mentionTargets(draft: MentionDraft, members: ChatMember[]) {
  const matches = mentionsIn(draft.text, members);
  if (matches.length !== draft.tags.length || draft.tags.some(tag => !matches.some(m =>
    m.at === tag.at && m.end === tag.end && m.member.id === tag.id))) return null;
  return [...new Set(matches.map(m => m.member.id))];
}
