// One honest line per resumed run per start. At start the app takes interrupted runs up by itself (startup-checkpoints.ts);
// before this the person only saw the answer appear. Pure over injected stores so a plain-Node gate covers it.

export interface StartupResumeResult { runId: string; status: "started" | "scheduled" | "skipped"; reason: string }

/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type startupResumeTextTsSig = (locale: "ko" | "en") => string;

/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type startupResumeSummaryTextTsSig = (locale: "ko" | "en", count: number) => { title: string; body: string };

/**
 * Appends the line to the conversation of every run that was STARTED (not scheduled or skipped: those say nothing new) and returns the
 * chats told. One line per run per call; the caller is the single startup path, so a start announces once. Never throws.
 */
export function announceStartupResumes(results: readonly StartupResumeResult[], deps: {
  rootChatId(runId: string): string | null;
  append(chatId: string, text: string, runId: string): void;
  locale: "ko" | "en";
}): string[] {
  const told: string[] = [];
  const seen = new Set<string>();
  for (const result of results) {
    if (result.status !== "started" || seen.has(result.runId)) continue;
    seen.add(result.runId);
    try {
      const chatId = deps.rootChatId(result.runId);
      if (!chatId) continue;
      deps.append(chatId, startupResumeText(deps.locale), result.runId);
      told.push(chatId);
    } catch { /* a missing line never blocks the resume */ }
  }
  return told;
}

// ---- Rust group `one` (AGENTLAS_RUST_ONE; agentlas-core crates/desktop-longrun). The TypeScript originals above keep the *Ts names. ----
import { rustRequired } from "../rust-core/gate";
import { longrunRust } from "../rust-core/one-call";
export function startupResumeText(...args: Parameters<startupResumeTextTsSig>): ReturnType<startupResumeTextTsSig> {
  return rustRequired("one", "longrun.startup-resume-notice.startupResumeText", (core) => longrunRust<ReturnType<startupResumeTextTsSig>>(core, "resume_text", { locale: args[0] }));
}
export function startupResumeSummaryText(...args: Parameters<startupResumeSummaryTextTsSig>): ReturnType<startupResumeSummaryTextTsSig> {
  return rustRequired("one", "longrun.startup-resume-notice.startupResumeSummaryText", (core) => longrunRust<ReturnType<startupResumeSummaryTextTsSig>>(core, "resume_summary", { locale: args[0], count: args[1] }));
}
