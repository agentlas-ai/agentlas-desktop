/** What the reviewing AI is given (shared/second-opinion.ts): the request, the other AI's answer and the change itself, from the app's own records. */
import { getDb } from "../store/db";
import { runsOfAnswers, storedToolEvents } from "../mobile-bridge/turn-files";
import { isCommandTool } from "../../shared/tool-taxonomy";
import { filesOfToolEvents, mergeTurnFiles, turnFileDiff } from "../../shared/turn-files";

const DIFF_CHARS = 60_000;
const TEXT_CHARS = 8_000;
const cut = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max)}\n[cut: read the file for the rest]`);

/** Null when the message is not an assistant answer of this conversation: the caller refuses the review instead of guessing what to check. */
export function secondOpinionBrief(input: { chatId: string; messageId: string; workFolder?: string | null; locale: "ko" | "en" }): string | null {
  const answer = getDb().prepare("SELECT rowid AS seq, text FROM chat_messages WHERE id = ? AND chat_id = ? AND role = 'assistant'")
    .get(input.messageId, input.chatId) as { seq: number; text: string } | undefined;
  if (!answer) return null;
  const request = getDb().prepare("SELECT text FROM chat_messages WHERE chat_id = ? AND role = 'user' AND rowid < ? ORDER BY rowid DESC LIMIT 1")
    .get(input.chatId, answer.seq) as { text: string } | undefined;
  const runs = runsOfAnswers(input.chatId, [input.messageId]).get(input.messageId) ?? [];
  const events = runs.map((runId) => storedToolEvents(input.chatId, runId));
  const files = mergeTurnFiles(events.map((rows) => filesOfToolEvents(rows, true, input.workFolder ?? undefined)));
  let room = DIFF_CHARS;
  const changes = files.map((file) => {
    const diff = cut(turnFileDiff(file)?.text ?? "", Math.max(0, room));
    room -= diff.length;
    return `### ${file.path} (${file.op})\n${diff || "[no text kept for this change: read the file]"}`;
  });
  // A file written by a command is in no typed edit: the command itself is the evidence.
  const commands = [...new Set(events.flat().filter((row) => isCommandTool(row.name) && row.args).map((row) => row.args!))].join("\n");
  const [none, some] = input.locale === "ko" ? ["문제 없음", "문제 N개"] : ["No problems", "N problems"];
  return [
    "review: another AI finished the work below; the owner picked you as the second pair of eyes, so check it yourself. Read the real files around the change; do not edit, create or run anything that writes.",
    "report only defects you can show: a wrong result, something asked for and missing, a broken caller, lost data, a security hole. Not style, naming, extra features or missing tests nobody asked for.",
    "each defect: file:line, the exact input or state that goes wrong, what happens and what should happen. Leave out anything you could not confirm in the code.",
    `first line exactly "${none}" or "${some}" (N = the number listed), nothing else on that line. With no defects, add one sentence on what you checked. Write in ${input.locale === "ko" ? "Korean" : "English"}.`,
    `<owner_request>\n${cut(request?.text ?? "", TEXT_CHARS)}\n</owner_request>`,
    `<answer_to_check note="a claim, not evidence">\n${cut(answer.text, TEXT_CHARS)}\n</answer_to_check>`,
    `<changes>\n${changes.join("\n\n") || "[the app has no list of changed files: find them from the request, the answer and the commands]"}\n</changes>`,
    ...(commands ? [`<commands_run note="already run; do not run them again">\n${cut(commands, TEXT_CHARS)}\n</commands_run>`] : []),
  ].join("\n");
}
