/**
 * One AI's finished change, checked by another AI the person has connected, in the same conversation; what it finds goes back to the
 * first one to fix. The review message is the person's own (they pressed the button); these are its exact words, so a transcript read
 * again after a restart still knows which answer is a review. No Electron import: the window and Main both read this.
 */
import type { RuntimeKind, RuntimeStatus } from "./types";

/** Engines that can read a project and judge a change, in the order they are offered. A model on this computer may be small: not offered. */
export const REVIEW_ENGINES: readonly RuntimeKind[] = ["codex", "claude-code", "antigravity", "grok", "kimi", "cursor"];

type ReviewRuntime = Pick<RuntimeStatus, "kind" | "version" | "signInRequired" | "credentialAccess">;

/** The engines a change by `author` can be shown to: another maker's, installed, not known to be signed out. */
export function reviewEngines<T extends ReviewRuntime>(runtimes: readonly T[], author: RuntimeKind | null | undefined, signedOut: ReadonlySet<string> = new Set()): T[] {
  return REVIEW_ENGINES.flatMap((kind) => {
    if (kind === author || signedOut.has(kind)) return [];
    const row = runtimes.find((item) => item.kind === kind && Boolean(item.version) && !item.signInRequired && item.credentialAccess?.status !== "unavailable");
    return row ? [row] : [];
  });
}

/** "Codex로", "Grok으로": the names are fixed, so their endings are too. */
export const withEngineKo = (engine: string): string => `${engine}${engine === "Grok" ? "으로" : "로"}`;

export function reviewRequestText(engine: string, locale: "ko" | "en"): string {
  return locale === "ko" ? `${withEngineKo(engine)} 이 변경 검토하기` : `Review this change with ${engine}`;
}
const REQUEST = /^(?:.{1,40}(?:으)?로 이 변경 검토하기|Review this change with .{1,40})$/u;
export const isReviewRequestText = (text: string | null | undefined): boolean => REQUEST.test((text ?? "").trim());

export type ReviewVerdict = { problems: number };
/** The verdict line, as the reviewer is told to write it: alone on its line. Some engines say what they are about to read first, so it is not
 * always the first line. Null: no such line, so nothing is claimed. */
export function reviewVerdict(answer: string | null | undefined): ReviewVerdict | null {
  for (const raw of (answer ?? "").split("\n")) {
    const line = raw.replace(/[*#_`.。]/g, "").trim();
    if (/^(?:문제 없음|no problems)$/iu.test(line)) return { problems: 0 };
    const count = /^(?:문제 (\d{1,2})개|(\d{1,2}) problems?)$/iu.exec(line);
    if (count) return { problems: Number(count[1] ?? count[2]) };
  }
  return null;
}

export function reviewFixText(locale: "ko" | "en"): string {
  return locale === "ko"
    ? "위 검토에서 나온 문제를 하나씩 코드로 확인하고, 맞는 것만 고쳐 줘. 틀린 지적은 왜 틀렸는지 한 줄로 알려 줘."
    : "Check each problem in the review above against the code and fix only the ones that are right. For a wrong one, say why in one line.";
}
