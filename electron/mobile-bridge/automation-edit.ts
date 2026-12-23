/**
 * The desktop's automation form for the paired phone (shared/mobile-automation-edit.ts): what the form shows, and the same calls the window makes
 * when it is saved (ipc.ts automations:create / update / remove / stopRun). Whether this phone may ask is the authority's decision, made before.
 */
import { withoutArchivedAgents } from "../archive/auto-archive";
import { withOwnerAutomationWorkspaceIntent, automationWorkspaceView } from "../automation-workspace";
import { listInstalledAgents } from "../mcp/registry";
import { createAutomation, getAutomation, updateAutomation } from "../store/automations";
import { listFirms } from "../store/firms";
import { listProjects } from "../store/projects";
import { defaultTz, nextRun, specFromStored, validateCron } from "../store/schedule";
import { prejudgeAutomationComputerUse } from "../system-agents/judged-tool-mode";
import { currentUiLocale } from "../ui-locale";
import { agentDisplayName } from "../../shared/agent-display-name";
import { describeSchedule } from "../../shared/schedule-describe";
import type { Automation, AutomationUpdatePatch, InstalledAgent, ScheduleSpec } from "../../shared/types";
import { MOBILE_AUTOMATION_CHOICES, MOBILE_AUTOMATION_PROMPT_CHARS, mobileScheduleOf, readMobileSchedule, type MobileAutomationForm, type MobileAutomationRefusal,
  type MobileAutomationSchedule, type MobileAutomationSchedulePreview, type MobileAutomationTarget } from "../../shared/mobile-automation-edit";
import { nameEnField } from "./agent-faces";
import { hideForPhone, restoreHidden, revisionOf } from "./hidden-text";
import { sanitizeMobileBridgeText } from "./sanitize";

const shown = (value: string): string => sanitizeMobileBridgeText(value, 1_024);

function readablePrompt(automation: Automation): { text: string; hidden: string[] } | NonNullable<MobileAutomationForm["promptLocked"]> {
  if (automation.graph) return "steps"; // its steps say what it does; this text is not what runs
  if (automation.promptTemplate.length > MOBILE_AUTOMATION_PROMPT_CHARS) return "long";
  return hideForPhone(automation.promptTemplate) ?? "unreadable";
}

const specOf = (automation: Automation): ScheduleSpec | null =>
  automation.scheduleSpec ?? specFromStored(automation.scheduleHuman, automation.timezone || defaultTz());
const byClock = (automation: Automation): boolean => (automation.triggerType ?? "schedule") === "schedule";
const zoneOf = (automation: Automation | null): string => {
  const spec = automation ? specOf(automation) : null;
  return (spec?.kind === "cron" && spec.tz) || automation?.timezone || defaultTz();
};

/** What a new automation may be given to: what the window's own list offers (renderer/lib/agent-visibility.ts), and what this one already uses. */
function targetsFor(current: Automation | null): { target: MobileAutomationTarget | null; targets: MobileAutomationTarget[] } {
  const agents = listInstalledAgents(), firms = listFirms();
  const agentRow = (agent: InstalledAgent): MobileAutomationTarget => {
    const name = shown(agentDisplayName(agent, "ko"));
    return { type: "agent", id: agent.id, name, ...nameEnField(name, shown(agentDisplayName(agent, "en"))) };
  };
  const targets = [
    ...firms.map((firm): MobileAutomationTarget => ({ type: "firm", id: firm.id, name: shown(firm.name), ...nameEnField(shown(firm.name), shown(firm.nameEn ?? "")) })),
    ...withoutArchivedAgents(agents).filter((agent) => agent.visibility !== "background" && agent.visibility !== "private" && (agent.kind ?? "agent") !== "team").map(agentRow),
  ];
  if (!current) return { target: null, targets: targets.slice(0, MOBILE_AUTOMATION_CHOICES) };
  const same = (row: MobileAutomationTarget): boolean => row.type === current.targetType && row.id === current.targetId;
  const own = current.targetType === "agent" ? agents.find((agent) => agent.id === current.targetId) : undefined;
  const target = targets.find(same) ?? (own ? agentRow(own) : { type: current.targetType, id: current.targetId, name: current.targetType === "hub" ? shown(current.targetId) : "" });
  return { target, targets: [target, ...targets.filter((row) => !same(row))].slice(0, MOBILE_AUTOMATION_CHOICES) };
}

export function automationFormForPhone(id: string | null): MobileAutomationForm {
  const automation = id === null ? null : getAutomation(id);
  if (id !== null && !automation) throw new Error(`Automation not found: ${id}`);
  const view = automation ? automationWorkspaceView(automation) : null;
  const prompt = automation ? readablePrompt(automation) : { text: "", hidden: [] };
  const spec = automation && byClock(automation) ? specOf(automation) : null;
  return {
    id,
    name: automation ? shown(automation.name) : "",
    prompt: typeof prompt === "string" ? null : prompt.text,
    promptHidden: typeof prompt === "string" ? 0 : prompt.hidden.length,
    promptLocked: typeof prompt === "string" ? prompt : null,
    revision: revisionOf(automation?.promptTemplate ?? ""),
    schedule: !automation ? { mode: "preset", preset: "daily", time: "09:00", dows: [1], day: 1, everyMin: 30, aligned: true } : spec ? mobileScheduleOf(spec) : byClock(automation) ? { mode: "manual" } : null,
    triggerType: automation?.triggerType ?? "schedule",
    tz: zoneOf(automation),
    ...targetsFor(automation),
    projectId: automation?.projectId ?? null,
    projectLocked: view !== null && (view.workspaceMode === "follow_goal" || view.workspaceNeedsReview === true),
    projects: listProjects().slice(0, MOBILE_AUTOMATION_CHOICES).map((project) => ({ id: project.id, name: shown(project.name) })),
  };
}

const readSchedule = (schedule: MobileAutomationSchedule, automation: Automation | null): ReturnType<typeof readMobileSchedule> => readMobileSchedule(schedule, {
  tz: zoneOf(automation), now: Date.now(), locale: currentUiLocale() === "ko" ? "ko" : "en", opened: automation ? specOf(automation) : null,
  cronValid: validateCron, nextRun: (spec) => { try { return nextRun(spec); } catch { return null; } },
});

export function previewScheduleForPhone(id: string | null, schedule: MobileAutomationSchedule): MobileAutomationSchedulePreview {
  const automation = id === null ? null : getAutomation(id);
  const { spec, problem, nextRunAt } = readSchedule(schedule, automation);
  return { problem, ko: problem ? "" : describeSchedule(spec, "ko"), en: problem ? "" : describeSchedule(spec, "en"), nextRunAt, tz: zoneOf(automation) };
}

export interface PhoneAutomationFields {
  name?: string;
  prompt?: string;
  schedule?: MobileAutomationSchedule;
  target?: { type: "agent" | "firm"; id: string };
  projectId?: string | null;
}

const targetKnown = (target: { type: string; id: string }, current: Automation | null): boolean =>
  targetsFor(current).targets.some((row) => row.type === target.type && row.id === target.id);
const projectKnown = (id: string | null): boolean => id === null || listProjects().some((project) => project.id === id);

/** The whole form, as the window sends it for a new one. */
export async function createAutomationFromPhone(input: Required<PhoneAutomationFields>): Promise<Automation | { refused: MobileAutomationRefusal }> {
  const read = readSchedule(input.schedule, null);
  if (read.problem) return { refused: `schedule:${read.problem}` };
  if (!targetKnown(input.target, null)) return { refused: "target" };
  if (!projectKnown(input.projectId)) return { refused: "project" };
  const name = input.name.trim(), promptTemplate = input.prompt.trim();
  // The connected model decides the tool mode at creation; the store reads the verdict synchronously (as in ipc.ts automations:create).
  await prejudgeAutomationComputerUse({ toolMode: "auto", name, promptTemplate, targetLabel: input.target.type }, { timeoutMs: 6_000 });
  return withOwnerAutomationWorkspaceIntent(input.projectId === null ? "standalone" : "project", null, () => createAutomation({
    name, promptTemplate, targetType: input.target.type, targetId: input.target.id, targetVersion: "", projectId: input.projectId, toolMode: "auto", hubMode: "hub-allowed",
    scheduleHuman: read.token, scheduleJson: JSON.stringify(read.spec), triggerType: "schedule", trigger: { kind: "schedule" }, createdBy: "user",
  }));
}

/** Only the fields the phone changed (renderer/lib/automation-edit-patch.ts says why): a field that is left out keeps what is stored. */
export async function updateAutomationFromPhone(id: string, input: PhoneAutomationFields & { revision?: string }): Promise<Automation | { refused: MobileAutomationRefusal }> {
  const before = getAutomation(id);
  if (!before) throw new Error(`Automation not found: ${id}`);
  const patch: AutomationUpdatePatch = {};
  if (input.name !== undefined) patch.name = input.name.trim();
  if (input.prompt !== undefined) {
    const stored = readablePrompt(before);
    if (typeof stored === "string") return { refused: "locked" };
    if (input.revision !== revisionOf(before.promptTemplate)) return { refused: "changed" };
    patch.promptTemplate = restoreHidden(input.prompt, stored.hidden).trim();
  }
  if (input.target !== undefined && (input.target.type !== before.targetType || input.target.id !== before.targetId)) {
    if (!targetKnown(input.target, before)) return { refused: "target" };
    Object.assign(patch, { targetType: input.target.type, targetId: input.target.id, targetVersion: "" });
  }
  if (input.schedule !== undefined) {
    if (!byClock(before)) return { refused: "locked" };
    const read = readSchedule(input.schedule, before);
    if (read.problem) return { refused: `schedule:${read.problem}` };
    Object.assign(patch, { scheduleHuman: read.token, scheduleJson: JSON.stringify(read.spec) });
  }
  if (input.projectId !== undefined) {
    if (automationWorkspaceView(before).workspaceMode === "follow_goal") return { refused: "locked" };
    if (!projectKnown(input.projectId)) return { refused: "project" };
    patch.projectId = input.projectId;
  }
  await prejudgeAutomationComputerUse({ toolMode: patch.toolMode, name: patch.name, promptTemplate: patch.promptTemplate, targetLabel: patch.targetType }, { timeoutMs: 6_000 });
  // The judgment above waits for a model: a text written in the window meanwhile is not written over.
  const now = getAutomation(id);
  if (!now) throw new Error(`Automation not found: ${id}`);
  if (patch.promptTemplate !== undefined && now.promptTemplate !== before.promptTemplate) return { refused: "changed" };
  return withOwnerAutomationWorkspaceIntent(input.projectId === undefined ? undefined : input.projectId === null ? "standalone" : "project", now, () => updateAutomation(id, patch));
}

/** false: a run still goes, and deleting now could leave it working with nobody to stop it. */
export async function removeAutomationFromPhone(id: string): Promise<boolean> {
  const { removeAutomationSafely } = await import("../automation-removal");
  const { AutomationActiveRemovalError } = await import("../automation-scheduler");
  try { removeAutomationSafely(id); return true; } catch (error) {
    if (error instanceof AutomationActiveRemovalError) return false;
    throw error;
  }
}

/** As the window's Stop (ipc.ts automations:stopRun). */
export async function stopAutomationRunFromPhone(id: string): Promise<boolean> {
  try { (await import("../workflow/graph-supervision")).invalidateGraphSupervision(id); } catch { /* Stop is unconditional. */ }
  return (await import("../automation-scheduler")).stopAutomationRun(id);
}
