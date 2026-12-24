import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { codeMapDir } from "./project-index";

/**
 * Whether the code map in a folder is that folder's own. The engine writes the hash of the folder's path into the map and refuses any other,
 * but Desktop went by the files alone: a workspace that held the empty map of a scratch folder told the model "do NOT scan source first, query
 * the map" on every message for two months. Only an explicit other owner is refused; a map from before the hash says nothing.
 */
export function codeMapIsOfFolder(projectPath: string): boolean {
  try {
    const owner = (JSON.parse(fs.readFileSync(path.join(codeMapDir(projectPath), "manifest.json"), "utf8")) as { projectRootHash?: unknown }).projectRootHash;
    if (typeof owner !== "string") return true;
    return [projectPath, fs.realpathSync(projectPath), fs.realpathSync.native(projectPath)]
      .some((place) => owner === `sha256:${createHash("sha256").update(path.resolve(place)).digest("hex")}`);
  } catch { return true; /* no readable manifest: whatever reads the map decides */ }
}

function insideRepository(folder: string): boolean {
  for (let current = path.resolve(folder); ;) {
    if (fs.existsSync(path.join(current, ".git"))) return true;
    const parent = path.dirname(current);
    if (parent === current) return false;
    current = parent;
  }
}

/**
 * The repositories of a folder that only holds them (two or more direct children, none around them); empty for a project. The engine's own rule
 * (project_bootstrap.py multi_repository_root_children): it makes and reads no map of such a folder.
 * The names reach the prompt, so one with a line break or another control character is left out.
 */
export function repositoryChildren(projectPath: string): string[] {
  try {
    if (insideRepository(projectPath)) return [];
    const children = fs.readdirSync(projectPath, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(entry.name) && fs.existsSync(path.join(projectPath, entry.name, ".git")))
      .map((entry) => entry.name).sort();
    return children.length > 1 ? children : [];
  } catch { return []; }
}
