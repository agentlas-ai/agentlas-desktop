import fs from "node:fs";
import path from "node:path";

/**
 * Whether a project is small enough to be read whole. The Context Map gate (context.impact before an edit, context.verify after it)
 * exists for a codebase no model can hold in view. In a project of a few files it only costs
 * model round trips.
 *
 * Bounded: the walk stops at the first source file over the limit or after a fixed number of entries, and a folder it cannot read or
 * finish is "not small", so a real codebase never loses the gate. No Electron import: the daemon loads this too.
 */
export const SMALL_PROJECT_SOURCE_FILES = 30;
const MAX_ENTRIES = 600;
const MAX_DEPTH = 8;
const SKIPPED = new Set(["node_modules", "dist", "build", "out", "target", "vendor", "venv", "__pycache__", "coverage", "Pods", "DerivedData"]);
const SOURCE = new Set([".py", ".pyi", ".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts", ".vue", ".svelte", ".go", ".rs", ".java", ".kt", ".kts",
  ".swift", ".m", ".mm", ".c", ".h", ".cc", ".cpp", ".cxx", ".hpp", ".cs", ".rb", ".php", ".dart", ".scala", ".ex", ".exs", ".erl", ".hs", ".lua", ".pl",
  ".r", ".jl", ".sh", ".sql", ".sol", ".zig", ".clj", ".ml", ".fs", ".groovy"]);

export function isSmallProject(folder: string | null | undefined, limit = SMALL_PROJECT_SOURCE_FILES): boolean {
  if (!folder) return false;
  let entries = 0;
  let sources = 0;
  const queue: Array<{ dir: string; depth: number }> = [{ dir: folder, depth: 0 }];
  try {
    for (let at = 0; at < queue.length; at += 1) {
      const { dir, depth } = queue[at];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        entries += 1;
        if (entries > MAX_ENTRIES) return false;
        if (entry.isDirectory()) {
          // A dot folder is tooling (.git, .agentlas, .venv) and a skipped one is generated or third-party: neither is the project's source.
          if (entry.name.startsWith(".") || SKIPPED.has(entry.name)) continue;
          if (depth >= MAX_DEPTH) return false;
          queue.push({ dir: path.join(dir, entry.name), depth: depth + 1 });
        } else if (entry.isSymbolicLink()) {
          // A linked folder can hold any amount of source this walk does not count.
          if (!fs.statSync(path.join(dir, entry.name), { throwIfNoEntry: false })?.isFile()) return false;
          if (SOURCE.has(path.extname(entry.name).toLowerCase())) sources += 1;
        } else if (SOURCE.has(path.extname(entry.name).toLowerCase())) sources += 1;
        if (sources > limit) return false;
      }
    }
  } catch { return false; }
  return true;
}
