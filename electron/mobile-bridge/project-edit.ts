/**
 * The window's project settings for the paired phone (shared/mobile-project-edit.ts): the same save the window makes (project-sources/save.ts), and a
 * GitHub copy into this app's own projects folder. Whether this phone may ask is the authority's decision, made before.
 */
import fs from "node:fs";
import path from "node:path";
import type { connectGithubProject as ConnectGithubProject } from "../project-sources/github";
import { createProjectFromExplicitSave, updateProjectFromExplicitSave, type ExplicitProjectUpdatePatch } from "../project-sources/save";
import { defaultManagedProjectsRoot, getProject } from "../store/projects";
import { MOBILE_PROJECT_GOAL_CHARS, MOBILE_PROJECT_INSTRUCTIONS_CHARS, type MobileProjectForm, type MobileProjectRefusal } from "../../shared/mobile-project-edit";
import type { Project } from "../../shared/types";
import { hideForPhone, restoreHidden, revisionOf } from "./hidden-text";
import { sanitizeMobileBridgeText } from "./sanitize";

type GithubOptions = Parameters<typeof ConnectGithubProject>[2];

const readable = (stored: string | null, max: number): { text: string; hidden: string[] } | null => ((stored ?? "").length > max ? null : hideForPhone(stored ?? ""));
const goalOf = (project: Project) => readable(project.description, MOBILE_PROJECT_GOAL_CHARS);
const instructionsOf = (project: Project) => readable(project.systemPrompt, MOBILE_PROJECT_INSTRUCTIONS_CHARS);
const revision = (project: Project): string => revisionOf(JSON.stringify([project.description ?? "", project.systemPrompt ?? ""]));

export function projectFormForPhone(project: Project): MobileProjectForm {
  const goal = goalOf(project), instructions = instructionsOf(project);
  return {
    id: project.id,
    name: sanitizeMobileBridgeText(project.name, 1_024),
    goal: goal?.text ?? null,
    instructions: instructions?.text ?? null,
    hidden: (goal?.hidden.length ?? 0) + (instructions?.hidden.length ?? 0),
    revision: revision(project),
  };
}

/** As ipc.ts seedProjectMapInBackground: a first map of a large folder takes tens of seconds and never holds the answer; the next turn tries again. */
function seedMap(project: Project): void {
  if (!project.folderPath) return;
  const projectPath = project.folderPath;
  void import("../architecture/project-bootstrap").then(({ ensureDesktopProjectBootstrap }) =>
    ensureDesktopProjectBootstrap({ projectPath, projectName: project.name, access: { permission: "full" }, reason: "desktop-project-created" }))
    .catch((error: unknown) => console.error("[architecture] project map seed failed:", error));
}

/**
 * Copies the repository under this app's projects folder. Nobody is at the computer to answer a window, so none is opened: a GitHub sign-in that is
 * missing is told to the phone. A folder of that name that is already there is left alone and the copy goes into a new one beside it.
 */
async function copyRepository(address: string, options: GithubOptions): ReturnType<typeof ConnectGithubProject> {
  const { connectGithubProject } = await import("../project-sources/github"); // it loads the window's folder dialog, which a phone never sees
  const root = defaultManagedProjectsRoot();
  let own: string | null = null;
  const result = await connectGithubProject(null, address, {
    ...options, signIn: false,
    selectDestination: async (name) => {
      fs.mkdirSync(root, { recursive: true, mode: 0o700 });
      if (fs.existsSync(path.join(root, name))) own = fs.mkdtempSync(path.join(root, `${name}-`));
      return { canceled: false, filePaths: [own ?? root] };
    },
  });
  if (own && result.status !== "connected") { try { fs.rmdirSync(own); } catch { /* it is not empty: left as it is */ } }
  return result;
}

export async function createProjectFromPhone(input: { name: string; goal?: string; instructions?: string; repository?: string }, github: GithubOptions = {}): Promise<Project | { refused: MobileProjectRefusal }> {
  const common = { name: input.name.trim(), description: input.goal?.trim() || null, systemPrompt: input.instructions?.trim() || null, agentPool: [] };
  let project: Project;
  if (input.repository === undefined) project = createProjectFromExplicitSave({ ...common, sourceType: "empty" });
  else {
    const copied = await copyRepository(input.repository, github);
    if (copied.status !== "connected") return { refused: `github:${copied.status === "cancelled" ? "destination" : copied.capability}` as MobileProjectRefusal };
    project = createProjectFromExplicitSave({ ...common, sourceType: "github", sourceRef: copied.repositoryUrl, folderGrant: copied.folderGrant });
  }
  seedMap(project);
  return project;
}

/** Only the fields the phone changed (renderer/lib/edit-patch.ts); a text that was changed here since it was read is not written over. */
export function updateProjectFromPhone(before: Project, input: { revision?: string; name?: string; goal?: string; instructions?: string }): Project | { refused: MobileProjectRefusal } {
  const patch: ExplicitProjectUpdatePatch = {};
  if (input.name !== undefined) patch.name = input.name.trim();
  if (input.goal !== undefined || input.instructions !== undefined) {
    if (input.revision !== revision(before)) return { refused: "changed" };
    const goal = goalOf(before), instructions = instructionsOf(before);
    if ((input.goal !== undefined && !goal) || (input.instructions !== undefined && !instructions)) return { refused: "locked" };
    if (input.goal !== undefined) patch.description = restoreHidden(input.goal, goal!.hidden).trim() || null;
    if (input.instructions !== undefined) patch.systemPrompt = restoreHidden(input.instructions, instructions!.hidden).trim() || null;
  }
  return Object.keys(patch).length === 0 ? before : updateProjectFromExplicitSave(before.id, patch);
}
