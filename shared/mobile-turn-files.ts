/**
 * The files one answer made or changed, for the paired phone: the line under an answer (renderer OneTurnFiles.tsx), the change in each
 * file, and Undo. The phone names the answer and a file id this computer gave it, never a path or a text: what changed and what
 * Undo writes back are read here from the records of the run that wrote the answer. No absolute path leaves the computer.
 */
export const MOBILE_TURN_FILES_CAPABILITY = "turn-files-v1";
export const MOBILE_TURN_FILE_METHODS = ["chats.turnFiles", "chats.turnFileChanges", "chats.undoTurnFiles"] as const;
export const MOBILE_TURN_FILE_WRITE_METHODS = ["chats.undoTurnFiles"] as const;

/** The Rust wire table of the bridge does not list these methods and would refuse the frame (electron/mobile-bridge/rust-service.ts). */
export function isMobileTurnFileMethod(method: unknown): boolean {
  return (MOBILE_TURN_FILE_METHODS as readonly unknown[]).includes(method);
}

/** Answers one read may name, and files one answer lists (`total` says how many there are; Undo covers all of them). */
export const MOBILE_TURN_FILE_ANSWERS = 20;
export const MOBILE_TURN_FILE_ROWS = 100;
/** One file's change as text; a longer one is cut at a line and says so. */
export const MOBILE_TURN_FILE_DIFF_BYTES = 128 * 1024;

export interface MobileTurnFile {
  id: string;
  name: string;
  /** The folder inside the work folder, ending in "/"; "" at its top, and for a file outside it. */
  dir: string;
  op: "created" | "edited";
  kind: "text" | "code" | "table" | "image" | "pdf" | "other";
  /** There is a change to show (chats.turnFileChanges). */
  changes: boolean;
  /** The file is not there any more. */
  missing?: true;
}
export interface MobileTurnFiles {
  messageId: string;
  files: MobileTurnFile[];
  total: number;
  /** How many files Undo would put back, and how many it would leave because their earlier content is not known. */
  undo: number;
  kept: number;
}
/** `pending`: the run that writes this answer has not ended (or has not told its message yet); the phone asks again. An answer in neither list has no file. */
export interface MobileTurnFilesPage { answers: MobileTurnFiles[]; pending: string[] }
export interface MobileTurnFileChanges {
  id: string;
  /** Lines of a diff: "+", "-", " " and "@@" between parts. "" when there is nothing to show. */
  text: string;
  cut?: true;
  /** Changes to this file whose text was not recorded. */
  untold?: number;
}
export type MobileUndoRefusal = "changed" | "ambiguous" | "untold" | "missing" | "not-text" | "too-large" | "outside";
export interface MobileUndoTurnFilesResult {
  /** File ids put back as they were, and those of them that were removed because the answer had made them. */
  undone: string[];
  removed: string[];
  /** Any file here means nothing was written. */
  refused: Array<{ id: string; name: string; reason: MobileUndoRefusal }>;
  kept: number;
}
