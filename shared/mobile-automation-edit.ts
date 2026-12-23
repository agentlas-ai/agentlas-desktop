/**
 * Making, changing, deleting and stopping an automation from the paired phone: the desktop's own form (renderer automation/new) for the one job
 * a form can say - who does it, what to do, when, in which project. Steps (a graph), a file watch and a chain stay on this computer; such an
 * automation can still be renamed, and one that runs by the clock can be given another time.
 *
 * The phone sends the fields of the schedule form, never a compiled schedule: they are read here by the rules the window uses
 * (shared/schedule-form.ts), so the two cannot disagree on what a choice means or on what may be saved.
 */
import { compilePresetFields, isoToLocalInput, hydrateSchedule, keepCronRules, scheduleProblem, toLegacyToken, type FormPreset, type PresetFields, type ScheduleProblem } from "./schedule-form";
import type { ScheduleSpec } from "./types";

export const MOBILE_AUTOMATION_EDIT_CAPABILITY = "automation-edit-v1";
export const MOBILE_AUTOMATION_EDIT_WRITE_METHODS = ["automations.create", "automations.update", "automations.remove", "automations.stopRun"] as const;
export const MOBILE_AUTOMATION_EDIT_METHODS = ["automations.editForm", "automations.previewSchedule", ...MOBILE_AUTOMATION_EDIT_WRITE_METHODS] as const;

/** The Rust wire table of the bridge does not list these methods and would refuse the frame (electron/mobile-bridge/rust-service.ts). */
export function isMobileAutomationEditMethod(method: unknown): boolean {
  return (MOBILE_AUTOMATION_EDIT_METHODS as readonly unknown[]).includes(method);
}

export const MOBILE_AUTOMATION_NAME_CHARS = 200;
export const MOBILE_AUTOMATION_PROMPT_CHARS = 32_000;
export const MOBILE_AUTOMATION_CHOICES = 300;
const EVERY_MIN_MAX = 527_040; // 366 days

const PRESETS: readonly FormPreset[] = ["daily", "weekday", "weekly", "monthly", "hourly", "interval"];

/** The schedule form as the phone fills it. `atIso` is a moment; the clock of a preset is this computer's (`tz` of the form). */
export type MobileAutomationSchedule =
  | ({ mode: "preset" } & PresetFields)
  | { mode: "once"; atIso: string }
  | { mode: "cron"; expr: string }
  | { mode: "manual" };

export interface MobileAutomationTarget { type: "agent" | "firm" | "hub"; id: string; name: string; nameEn?: string }
export interface MobileAutomationForm {
  /** null for a new one. */
  id: string | null;
  name: string;
  /**
   * What it is told to do. `hidden` parts (a place on this computer, a key) stand as «1», «2» … and come back as they were when it is saved.
   * null: not changed from the phone, for the reason in `promptLocked`.
   */
  prompt: string | null;
  promptHidden: number;
  promptLocked: "steps" | "long" | "unreadable" | null;
  /** Names the stored text these fields were read from; a save of the prompt sends it back. */
  revision: string;
  /** null: it does not run by the clock (`triggerType` says by what). */
  schedule: MobileAutomationSchedule | null;
  triggerType: string;
  tz: string;
  target: MobileAutomationTarget | null;
  targets: MobileAutomationTarget[];
  projectId: string | null;
  /** The folder choice is one the phone does not offer (it follows a goal, or must be picked again on this computer). */
  projectLocked: boolean;
  projects: Array<{ id: string; name: string }>;
}
export interface MobileAutomationSchedulePreview { problem: ScheduleProblem | null; ko: string; en: string; nextRunAt: string | null; tz: string }
export type MobileAutomationRefusal = "changed" | "running" | "target" | "project" | "locked" | `schedule:${ScheduleProblem}`;

const only = (value: Record<string, unknown>, keys: readonly string[]): boolean => Object.keys(value).every((key) => keys.includes(key));
const integer = (value: unknown, min: number, max: number): boolean => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

function scheduleShape(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "schedule must be an object";
  const s = value as Record<string, unknown>;
  switch (s.mode) {
    case "manual":
      return only(s, ["mode"]) ? null : "schedule has unknown fields";
    case "once":
      return only(s, ["mode", "atIso"]) && typeof s.atIso === "string" && s.atIso.length <= 40 ? null : "schedule.atIso must be a time";
    case "cron":
      return only(s, ["mode", "expr"]) && typeof s.expr === "string" && s.expr.length <= 200 && !/[\u0000-\u001f]/.test(s.expr) ? null : "schedule.expr must be a short line";
    case "preset":
      return only(s, ["mode", "preset", "time", "dows", "day", "everyMin", "aligned"])
        && PRESETS.includes(s.preset as FormPreset) && typeof s.time === "string" && s.time.length <= 5
        && Array.isArray(s.dows) && s.dows.length >= 1 && s.dows.length <= 7 && s.dows.every((day) => integer(day, 0, 6))
        && integer(s.day, 1, 31) && integer(s.everyMin, 1, EVERY_MIN_MAX) && typeof s.aligned === "boolean" ? null : "schedule fields are out of range";
    default:
      return "schedule.mode is unknown";
  }
}

const line = (value: unknown, max: number): boolean => typeof value === "string" && value.trim().length > 0 && value.length <= max && !/[\u0000-\u001f]/.test(value);
const text = (value: unknown, max: number): boolean => typeof value === "string" && value.trim().length > 0 && value.length <= max && !/[\u0000\u000b\u000c\u000e-\u001f]/.test(value);

/** null: these are not parameters of a method of this file, or they are fine. */
export function validateMobileAutomationEditParams(method: string, params: Record<string, unknown>): string | null {
  const id = (): string | null => (line(params.id, 256) ? null : "id must be a non-empty string");
  const fields = (required: boolean): string | null => {
    const absent = (key: string): boolean => !required && params[key] === undefined;
    if (!absent("name") && !line(params.name, MOBILE_AUTOMATION_NAME_CHARS)) return `name must be a line of at most ${MOBILE_AUTOMATION_NAME_CHARS} characters`;
    if (!absent("prompt") && !text(params.prompt, MOBILE_AUTOMATION_PROMPT_CHARS)) return `prompt must be text of at most ${MOBILE_AUTOMATION_PROMPT_CHARS} characters`;
    if (!absent("projectId") && params.projectId !== null && !line(params.projectId, 256)) return "projectId must be an id or null";
    if (!absent("target")) {
      const target = params.target as Record<string, unknown> | null;
      if (!target || typeof target !== "object" || !only(target, ["type", "id"]) || (target.type !== "agent" && target.type !== "firm") || !line(target.id, 256)) return "target must name an agent or a firm";
    }
    return absent("schedule") ? null : scheduleShape(params.schedule);
  };
  switch (method) {
    case "automations.editForm":
      return only(params, ["id"]) ? (params.id === null ? null : id()) : `${method} accepts only id`;
    case "automations.remove":
    case "automations.stopRun":
      return only(params, ["id"]) ? id() : `${method} accepts only id`;
    case "automations.previewSchedule":
      return only(params, ["id", "schedule"]) ? (params.id === null ? null : id()) ?? scheduleShape(params.schedule) : `${method} accepts only id and schedule`;
    case "automations.create":
      return only(params, ["name", "prompt", "schedule", "target", "projectId"]) ? fields(true) : `${method} accepts only name, prompt, schedule, target and projectId`;
    case "automations.update":
      return only(params, ["id", "revision", "name", "prompt", "schedule", "target", "projectId"])
        ? id() ?? (params.prompt === undefined || line(params.revision, 64) ? null : "a new prompt needs the revision it was read at") ?? fields(false)
        : `${method} accepts only id, revision, name, prompt, schedule, target and projectId`;
    default:
      return null;
  }
}

/** A stored schedule as the fields of the form. */
export function mobileScheduleOf(spec: ScheduleSpec): MobileAutomationSchedule {
  const form = hydrateSchedule(spec);
  if (form.mode === "manual") return { mode: "manual" };
  if (form.mode === "once") return { mode: "once", atIso: spec.kind === "once" ? spec.atIso : "" };
  if (form.mode === "cron") return { mode: "cron", expr: form.cronExpr };
  const { preset, time, dows, day, everyMin, aligned } = form;
  return { mode: "preset", preset, time, dows, day, everyMin, aligned };
}

/**
 * The fields as a schedule, with the reason it may not be saved. `opened` is the schedule the form was opened with: rules of it the form has no
 * field for (every other week, skipped dates, a last date) stay. `cronValid` and `nextRun` need the scheduler's own reader, so the caller brings them.
 */
export function readMobileSchedule(input: MobileAutomationSchedule, context: {
  tz: string; now: number; locale: "ko" | "en"; opened: ScheduleSpec | null;
  cronValid: (expr: string) => boolean; nextRun: (spec: ScheduleSpec) => string | null;
}): { spec: ScheduleSpec; token: string; problem: ScheduleProblem | null; nextRunAt: string | null } {
  const { tz, now } = context;
  const fields: PresetFields = input.mode === "preset" ? input : { preset: "daily", time: "09:00", dows: [1], day: 1, everyMin: 30, aligned: true };
  const at = input.mode === "once" ? Date.parse(input.atIso) : Number.NaN;
  const spec: ScheduleSpec = input.mode === "manual" ? { kind: "manual" }
    : input.mode === "once" ? { kind: "once", atIso: Number.isFinite(at) ? new Date(at).toISOString() : "" }
      : keepCronRules(context.opened, input.mode === "cron" ? { kind: "cron", expr: input.expr.trim(), tz } : compilePresetFields(fields, tz), now);
  const base = { mode: input.mode, preset: fields.preset, time: fields.time, cronExpr: input.mode === "cron" ? input.expr : "", tz,
    onceAt: Number.isFinite(at) ? isoToLocalInput(new Date(at).toISOString()) : "", now, hostTz: tz };
  let problem = scheduleProblem(base);
  if (input.mode === "once" && problem === null && at <= now) problem = "once_past";
  if (input.mode === "cron" && problem === null && !context.cronValid(input.expr.trim())) problem = "cron_invalid";
  const nextRunAt = problem || spec.kind === "manual" ? null : context.nextRun(spec);
  if (!problem && spec.kind === "cron" && nextRunAt === null) problem = "cron_never";
  return { spec, token: toLegacyToken(input.mode, fields, spec, context.locale), problem, nextRunAt };
}
