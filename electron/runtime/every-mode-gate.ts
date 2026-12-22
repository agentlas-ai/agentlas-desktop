/*
 * The refusals that hold in every mode (approval-rule.ts refusedInEveryMode), as Main and the daemon ask for them: the arbiter (tool-approval.ts), a full-access Codex
 * turn, a command the host starts itself, a quit sent through the screen. No card, no stored rule, no wait: refused with the model's line, or free to run.
 * The CLI hooks do not load this file; they call the rule themselves.
 */
import os from "node:os";
import { APPROVAL_REFUSAL_RESULT_MODULE, approvalRefusalResultText, refusedInEveryMode, type ApprovalRefusal } from "./approval-rule-main";
import { ownerAppHost } from "./owner-app-process";
import { registerDeclaredPromptModule } from "./prompt-order";

/** `elsewhere`: Main knows that the tool's server runs on another machine (mcpServerIsElsewhere). */
type EveryModeAsk = Parameters<typeof refusedInEveryMode>[0] & { elsewhere?: boolean };

/** The argument names under which a tool of an MCP server takes a shell command line. */
const COMMAND_ARGUMENTS = ["command", "cmd", "command_line", "commandLine", "shell_command", "shellCommand"] as const;
const SCRIPT_ARGUMENTS = ["script", "code", "source"] as const;
const APPLESCRIPT_TOOL = /apple_?script|osascript|jxa/i;

/**
 * The rule is about this machine: its process table and its scheduler. A tool that runs its command on another host, in a container or on a device is left alone, as `ssh` and
 * `docker exec` are on a shell line. The place is an argument of the call (`host`, `container_id`, `podName`) or in the tool's own name (`mcp__ssh__exec`, `kubectl_exec`).
 */
const PLACE_ARGUMENT = /^(?:ssh|remote|target|docker|k8s|kube|kubernetes)?(?:host|server|connection|container|pod|namespace|context|cluster|vm|instance|device|machine|sandbox)(?:name|id)?$|^(?:remote|image)$/;
const PLACE_TOOL = /\b(?:ssh|docker|podman|containers?|kube\w*|k8s|pods?|remote|adb|vms?|vagrant|sandbox(?:es)?|devcontainer|exec in)\b/;
const THIS_MACHINE = /^(?:localhost|127(?:\.\d{1,3}){3}|\[?::1\]?|local)$/;
const isThisMachine = (host: string): boolean => {
  const name = host.trim().toLowerCase(), own = os.hostname().toLowerCase();
  return THIS_MACHINE.test(name) || name === own || name.replace(/\.local$/, "") === own.replace(/\.local$/, "");
};
/** A sentence is not the name of a place, and neither is an empty field. */
const namesAnotherPlace = (value: unknown): boolean =>
  typeof value === "string" ? /^\S+$/.test(value.trim()) && !isThisMachine(value) : value === true || typeof value === "number" || (typeof value === "object" && value !== null);

/** A server reached over the network (by its own address, or through the `mcp-remote` bridge) runs its tools on its own machine; one started here, or listening on this machine, runs them here. */
export function mcpServerIsElsewhere(server: { transport?: unknown; url?: unknown; args?: readonly string[] }): boolean {
  const bridged = server.transport === "stdio" && server.args?.some((word) => /(?:^|\/)mcp-remote(?:@|$)/.test(word));
  const address = server.transport !== "stdio" ? server.url : bridged ? server.args?.find((word) => /^https?:\/\//.test(word)) : null;
  if (typeof address !== "string") return false;
  try { return !isThisMachine(new URL(address).hostname); } catch { return false; }
}

function runsElsewhere(ask: { tool?: unknown; elsewhere?: boolean }, args: Record<string, unknown>): boolean {
  if (ask.elsewhere) return true;
  // A runtime may put a display title here; only a name says where a tool runs.
  if (typeof ask.tool === "string" && !/\s/.test(ask.tool) && PLACE_TOOL.test(ask.tool.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().replace(/[^a-z0-9]+/g, " "))) return true;
  return Object.entries(args).some(([key, value]) => PLACE_ARGUMENT.test(key.toLowerCase().replace(/[^a-z0-9]/g, "")) && namesAnotherPlace(value));
}

const quoted = (word: string): string => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replace(/'/g, `'\\''`)}'`);
const lineOfArgv = (value: unknown): string => (Array.isArray(value) && value.every((word) => typeof word === "string") ? value.map(quoted).join(" ") : "");

/** The command line a tool call would run on this machine, read from its arguments, for a call whose runtime did not name one. Empty when it carries none. */
export function commandOfArguments(ask: { tool?: unknown; arguments?: unknown; elsewhere?: boolean }): string {
  if (!ask.arguments || typeof ask.arguments !== "object" || Array.isArray(ask.arguments)) return "";
  const args = ask.arguments as Record<string, unknown>;
  if (runsElsewhere(ask, args)) return "";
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
