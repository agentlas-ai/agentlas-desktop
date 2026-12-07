/*
 * The writes of the first-run steps, lifted unchanged out of components/first-run/FirstRunOnboarding.tsx so the
 * onboarding chat and that file share one set of rules: every write goes to the One profile with expectedVersion and is
 * re-read before it counts as saved (02 name, 07 preferences).
 */
import { nameSaveAllowed } from "../../shared/one-agent-name";
import { FIRST_RUN_PILLS, pillText } from "./first-run-copy";

/** Same bounds as shared/one-profile.ts validation (profileContext <=4000, principle <=500, <=128 principles). */
export const PROFILE_CONTEXT_MAX = 4_000;
export const PRINCIPLE_MAX = 500;
export const PRINCIPLES_MAX = 128;

interface ProfileLike {
  version: number;
  displayName: string;
  profileContext?: string | null;
  operatingPrinciples: Array<{ content: string }>;
}

export interface ProfileApi {
  get(): Promise<ProfileLike>;
  update(input: { expectedVersion: number; patch: { displayName?: string; profileContext?: string } }): Promise<ProfileLike>;
  addPrinciple(input: { expectedVersion: number; content: string; scope: "personal"; scopeRef: null; approvedByUser: true }): Promise<ProfileLike>;
}

/** 02 name: save, re-read, and only then report. Throws when the re-read does not show the name. */
export async function saveAgentName(profile: ProfileApi, name: string): Promise<ProfileLike> {
  const clean = name.trim();
  if (!clean) throw new Error("empty name");
  const current = await profile.get();
  if (!nameSaveAllowed(clean, current.displayName)) throw new Error("name too long");
  if (current.displayName !== clean) await profile.update({ expectedVersion: current.version, patch: { displayName: clean } });
  const reread = await profile.get();
  if (reread.displayName !== clean) throw new Error("not saved");
  return reread;
}

/** What the two preference fields start with: a saved profile keeps its text; an empty one gets the preselected pills. */
export function defaultPreferenceText(profile: ProfileLike | null, ko: boolean): { tone: string; rule: string } {
  if (!profile) return { tone: "", rule: "" };
  if (profile.profileContext) return { tone: profile.profileContext, rule: "" };
  const known = new Set(profile.operatingPrinciples.map((x) => x.content.trim()));
  const pick = (field: "tone" | "rule") => FIRST_RUN_PILLS.filter((pill) => pill.field === field && pill.preselected && !known.has(pillText(pill, ko))).map((pill) => pillText(pill, ko)).join("\n");
  return { tone: pick("tone"), rule: pick("rule") };
}

export type PreferenceSave = "done" | "skipped";

/** 07 preferences: one normal form for compare, save and re-read. Throws when nothing could be saved or the re-read differs. */
export async function savePreferences(profile: ProfileApi, tone: string, rule: string): Promise<PreferenceSave> {
  const context = tone.trim().slice(0, PROFILE_CONTEXT_MAX).trim();
  const principles = [...new Set(rule.split("\n").map((line) => line.trim().slice(0, PRINCIPLE_MAX).trim()).filter(Boolean))];
  let current = await profile.get();
  if (!context && principles.length === 0 && !current.profileContext) return "skipped";
  const existing = new Set(current.operatingPrinciples.map((p) => p.content.trim()));
  const toAdd = principles.filter((content) => !existing.has(content));
  if (toAdd.length > Math.max(0, PRINCIPLES_MAX - current.operatingPrinciples.length)) throw new Error("too many principles");
  if ((current.profileContext ?? "") !== context) current = await profile.update({ expectedVersion: current.version, patch: { profileContext: context } });
  for (const content of toAdd) {
    // The person picked or typed this under "must-keep principles".
    current = await profile.addPrinciple({ expectedVersion: current.version, content, scope: "personal", scopeRef: null, approvedByUser: true });
    existing.add(content);
  }
  const reread = await profile.get();
  const contents = new Set(reread.operatingPrinciples.map((p) => p.content.trim()));
  if ((reread.profileContext ?? "") !== context || !principles.every((p) => contents.has(p))) throw new Error("not saved");
  return context || principles.length > 0 ? "done" : "skipped";
}
