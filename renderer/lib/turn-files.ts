/*
 * The files one answer made or changed, read from the typed work cells the block above the answer draws. The rules (one entry per path, new or
 * edited, what Undo may send, the words) are shared/turn-files.ts: the phone reads the same ones through Main.
 */
import { buildOneWorkPresentation, runWasRefused, type OneWorkCell } from "./one-turn-work";
import type { OneActivityState } from "./one-activity";
import { mergeTurnFiles, turnFilesOfCalls, type TurnFile } from "@shared/turn-files";

export * from "@shared/turn-files";

/** The turn's files in the order they were first touched. Failed or cancelled calls are left out. */
export function turnFilesOfCells(cells: readonly OneWorkCell[], workspacePath: string | null | undefined, argsOf?: ReadonlyMap<string, string | undefined>, resultOf?: ReadonlyMap<string, string | undefined>): TurnFile[] {
  return turnFilesOfCalls(cells.flatMap((cell) => (cell.kind !== "edit" || cell.status !== "completed" ? [] : [{
    path: cell.files[0]?.path ?? "",
    created: cell.files[0]?.op === "write",
    ...(cell.diff ? { diff: { text: cell.diff, returned: "diffSource" in cell && cell.diffSource === "result" } } : {}),
    args: argsOf?.get(cell.id),
    result: resultOf?.get(cell.id),
  }])), workspacePath);
}

/** The files of one answer: its run(s) activity, read through the same typed projection the work block above the answer draws. */
export function turnFilesOfActivity(states: readonly OneActivityState[], locale: "ko" | "en", workspacePath: string | null | undefined): TurnFile[] {
  return mergeTurnFiles(states.map((state) => turnFilesOfCells(
    buildOneWorkPresentation(state, locale, workspacePath ?? null).cells, workspacePath,
    new Map(state.items.map((item) => [item.id, item.tool?.args])),
    new Map(state.items.map((item) => [item.id, item.tool && !item.tool.isError ? item.tool.result : undefined])),
  )));
}

/** Whether the answer ran a command that is more than a look (a read or a search is an "explore" cell): it may have written files no typed edit names. */
export function turnRanCommands(states: readonly OneActivityState[], locale: "ko" | "en", workspacePath: string | null | undefined): boolean {
  return states.some((state) => buildOneWorkPresentation(state, locale, workspacePath ?? null).cells.some((cell) => cell.kind === "run" && !runWasRefused(cell)));
}
