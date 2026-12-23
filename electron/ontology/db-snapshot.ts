import { execFile } from "node:child_process";
import fs from "node:fs";
import Database from "better-sqlite3";

/*
 * A private copy of a project's ontology DB for one turn's lookup (a background ingest may be writing the live file).
 *
 * It used to be made with better-sqlite3's online backup, which copies page by page on the calling thread: on a 736 MB DB
 * Main did nothing else for 0.9-1.6 s on every turn, 7-29 s when the file was not in the disk cache, so the
 * whole app froze after each message. The file is now copied by the OS off the thread, and where the file system can
 * clone (APFS, btrfs) that is a few milliseconds whatever its size.
 */

/** Identity of the DB's content on disk: the file and its write-ahead log. */
export function databaseStamp(dbPath: string): string | null {
  try {
    const db = fs.statSync(dbPath, { bigint: true });
    const wal = fs.statSync(`${dbPath}-wal`, { bigint: true, throwIfNoEntry: false });
    return `${db.ino}:${db.size}:${db.mtimeNs}|${wal?.size ? `${wal.size}:${wal.mtimeNs}` : "-"}`;
  } catch { return null; }
}

type FileCopy = (source: string, target: string) => Promise<void>;

/**
 * One file, cloned where the file system can. Node's COPYFILE_FICLONE does not clone on macOS (libuv 1.52 copies every byte:
 * 0.5 s for 736 MB, `cp -c` 3 ms), so the system's own cp does it there; without cloning cp makes a plain copy itself.
 */
const cloneOrCopy: FileCopy = async (source, target) => {
  if (process.platform === "darwin") {
    const cloned = await new Promise<boolean>((resolve) => { execFile("/bin/cp", ["-c", source, target], (error) => resolve(!error)); });
    if (cloned) return;
  }
  await fs.promises.copyFile(source, target, fs.constants.COPYFILE_FICLONE);
};

async function copyFiles(source: string, target: string, copyFile: FileCopy): Promise<void> {
  // The DB first, then its log: every page a checkpoint may have moved meanwhile is still in the log copied after it.
  await copyFile(source, target);
  if (!fs.existsSync(`${source}-wal`)) return;
  await copyFile(`${source}-wal`, `${target}-wal`).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
}

/**
 * Copies `source` to `target` (which must not exist) as one consistent state. A read transaction is held on the source
 * while the files are copied: with it no writer can move pages into the DB file or restart the log under the copy.
 * A log-mode DB that nobody has open may refuse a read-only connection; then nobody holds it, and the copy counts only
 * when neither file changed while it was made.
 */
export async function copyDatabaseSnapshot(source: string, target: string, copyFile: FileCopy = cloneOrCopy): Promise<void> {
  let held: Database.Database | null = null;
  try {
    try {
      held = new Database(source, { readonly: true, fileMustExist: true });
      held.exec("BEGIN");
      held.prepare("SELECT count(*) FROM sqlite_schema").get();
    } catch {
      held?.close();
      held = null;
    }
    const before = databaseStamp(source);
    await copyFiles(source, target, copyFile);
    if (!held && (before === null || databaseStamp(source) !== before)) throw new Error("The database changed while it was copied.");
  } finally {
    held?.close();
  }
  // Fold the log into the copy and leave log mode: SQLite builds differ in whether a log-mode file without its side
  // files can be opened read-only at all (macOS's own refuses), and the lookup opens it read-only.
  const copy = new Database(target, { fileMustExist: true });
  try {
    copy.pragma("synchronous = OFF");
    copy.pragma("journal_mode = DELETE");
  } finally {
    copy.close();
  }
}
