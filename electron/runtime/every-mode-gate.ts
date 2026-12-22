/*
 * The refusals that hold in every mode (approval-rule.ts refusedInEveryMode), as Main and the daemon ask for them: the arbiter (tool-approval.ts), a full-access Codex
 * turn, a command the host starts itself, a quit sent through the screen. No card, no stored rule, no wait: refused with the model's line, or free to run.
 * The CLI hooks do not load this file; they call the rule themselves.
 */
import { APPROVAL_REFUSAL_RESULT_MODULE, approvalRefusalResultText, refusedInEveryMode, type ApprovalRefusal } from "./approval-rule-main";
import { ownerAppHost } from "./owner-app-process";
import { registerDeclaredPromptModule } from "./prompt-order";

type EveryModeAsk = Parameters<typeof refusedInEveryMode>[0];

/** The argument names under which a tool of an MCP server takes a shell command line. */
const COMMAND_ARGUMENTS = ["command", "cmd", "command_line", "commandLine", "shell_command", "shellCommand"] as const;
const SCRIPT_ARGUMENTS = ["script", "code", "source"] as const;
const APPLESCRIPT_TOOL = /apple_?script|osascript|jxa/i;

const quoted = (word: string): string => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replace(/'/g, `'\\''`)}'`);
const lineOfArgv = (value: unknown): string => (Array.isArray(value) && value.every((word) => typeof word === "string") ? value.map(quoted).join(" ") : "");

/** The command line a tool call carries in its arguments, for a call whose runtime did not name one. Empty when it carries none. */
export function commandOfArguments(ask: { tool?: unknown; arguments?: unknown }): string {
  if (!ask.arguments || typeof ask.arguments !== "object" || Array.isArray(ask.arguments)) return "";
  const args = ask.arguments as Record<string, unknown>;
  for (const key of COMMAND_ARGUMENTS) {
    const value = args[key];
    if (typeof value === "string" && value.trim()) { const rest = lineOfArgv(args.args); return rest ? `${value} ${rest}` : value; }
    const line = lineOfArgv(value);
    if (line) return line;
  }
  if (typeof ask.tool === "string" && APPLESCRIPT_TOOL.test(ask.tool)) {
    const script = SCRIPT_ARGUMENTS.map((key) => args[key]).find((value) => typeof value === "string" && value.trim());
    if (script) return `osascript -e ${quoted(String(script))}`;
  }
  return "";
}

export function everyModeRefusal(ask: EveryModeAsk): ApprovalRefusal | null {
  const command = typeof ask.command === "string" && ask.command ? ask.command : commandOfArguments(ask);
  return refusedInEveryMode(command ? { ...ask, command } : ask, ownerAppHost());
}

/** Refusals that are not an answer to a card: the same in every mode. */
export const isEveryModeRefusal = (refusal: ApprovalRefusal | undefined): boolean =>
  refusal?.action === "os_scheduler" || refusal?.action === "quit_owner_app" || refusal?.action === "launch_owner_app";

/** The registered module's line for the model. */
export function everyModeRefusalLine(refusal: ApprovalRefusal): string {
  registerDeclaredPromptModule(APPROVAL_REFUSAL_RESULT_MODULE);
  return approvalRefusalResultText(refusal);
}

/** The model's line when the call is refused in every mode, "" when it may run. */
export function everyModeRefusalText(ask: EveryModeAsk): string {
  const refusal = everyModeRefusal(ask);
  return refusal ? everyModeRefusalLine(refusal) : "";
}

const BUNDLE_ID = /^[A-Za-z0-9][\w.-]*$/;
/**
 * The line when ending this app through the screen would cut the owner's session, "" otherwise. The app is known by its bundle id and pid, as the system reports
 * them, never by the name a call used. A test copy shares the bundle id, so the live process decides when there is a process table.
 */
export function quitThroughScreenRefusalText(target: { bundleId: string; pid: number }): string {
  if (!BUNDLE_ID.test(target.bundleId)) return "";
  const host = ownerAppHost();
  const byId = refusedInEveryMode({ command: `osascript -e 'tell application id "${target.bundleId}" to quit'` }, { ...host, processes: () => null });
  if (!byId) return "";
  const table = host.processes?.() ?? null;
  const refusal = table ? refusedInEveryMode({ command: `kill ${target.pid}` }, { ...host, processes: () => table }) : byId;
  return refusal ? everyModeRefusalLine(refusal) : "";
}
