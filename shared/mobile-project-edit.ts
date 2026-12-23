/**
 * Making, changing and deleting a project from the paired phone: the window's project settings (renderer ProjectSettingsModal.tsx) without the folder
 * picker. A new project gets a folder of its own or a copy of a GitHub repository; a folder that is already on the computer is picked there. No path crosses:
 * the phone names a project and its texts, this computer decides where things go.
 */
export const MOBILE_PROJECT_EDIT_CAPABILITY = "project-edit-v1";
export const MOBILE_PROJECT_EDIT_WRITE_METHODS = ["projects.create", "projects.update", "projects.remove"] as const;
export const MOBILE_PROJECT_EDIT_METHODS = ["projects.editForm", ...MOBILE_PROJECT_EDIT_WRITE_METHODS] as const;

/** The Rust wire table of the bridge does not list these methods and would refuse the frame (electron/mobile-bridge/rust-service.ts). */
export function isMobileProjectEditMethod(method: unknown): boolean {
  return (MOBILE_PROJECT_EDIT_METHODS as readonly unknown[]).includes(method);
}

/** The window's own limits (ProjectSettingsModal.tsx). */
export const MOBILE_PROJECT_NAME_CHARS = 160;
export const MOBILE_PROJECT_GOAL_CHARS = 1_200;
export const MOBILE_PROJECT_INSTRUCTIONS_CHARS = 32_000;

export interface MobileProjectForm {
  id: string;
  name: string;
  /** Parts that stay on this computer stand as «1», «2» ... and come back as they were. null: not changed from the phone (too long, or marks of its own). */
  goal: string | null;
  instructions: string | null;
  hidden: number;
  /** Names the stored goal and instructions these were read from. */
  revision: string;
}
/** `github:*`: what is missing to copy the repository (project-sources/github.ts). */
export type MobileProjectRefusal = "changed" | "locked" | "github:repository" | "github:github_client" | "github:github_auth" | "github:destination" | "github:clone";

const only = (value: Record<string, unknown>, keys: readonly string[]): boolean => Object.keys(value).every((key) => keys.includes(key));
const line = (value: unknown, max: number): boolean => typeof value === "string" && value.trim().length > 0 && value.length <= max && !/[\u0000-\u001f]/.test(value);
const text = (value: unknown, max: number): boolean => typeof value === "string" && value.length <= max && !/[\u0000\u000b\u000c\u000e-\u001f]/.test(value);

/** null: these are not parameters of a method of this file, or they are fine. */
export function validateMobileProjectEditParams(method: string, params: Record<string, unknown>): string | null {
  const fields = (): string | null =>
    params.goal !== undefined && !text(params.goal, MOBILE_PROJECT_GOAL_CHARS) ? `goal must be text of at most ${MOBILE_PROJECT_GOAL_CHARS} characters`
      : params.instructions !== undefined && !text(params.instructions, MOBILE_PROJECT_INSTRUCTIONS_CHARS) ? `instructions must be text of at most ${MOBILE_PROJECT_INSTRUCTIONS_CHARS} characters` : null;
  const name = (): string | null => (line(params.name, MOBILE_PROJECT_NAME_CHARS) ? null : `name must be a line of at most ${MOBILE_PROJECT_NAME_CHARS} characters`);
  const id = (): string | null => (line(params.id, 256) ? null : "id must be a non-empty string");
  switch (method) {
    case "projects.editForm":
    case "projects.remove":
      return only(params, ["id"]) ? id() : `${method} accepts only id`;
    case "projects.create":
      return only(params, ["name", "goal", "instructions", "repository"])
        ? name() ?? fields() ?? (params.repository === undefined || line(params.repository, 300) ? null : "repository must be an address")
        : `${method} accepts only name, goal, instructions and repository`;
    case "projects.update":
      return only(params, ["id", "revision", "name", "goal", "instructions"])
        ? id() ?? (params.name === undefined ? null : name()) ?? fields()
          ?? ((params.goal === undefined && params.instructions === undefined) || line(params.revision, 64) ? null : "a new goal or new instructions need the revision they were read at")
        : `${method} accepts only id, revision, name, goal and instructions`;
    default:
      return null;
  }
}
