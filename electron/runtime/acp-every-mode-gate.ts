/*
 * The refusals that hold in every mode (approval-rule.ts refusedInEveryMode) for the ACP agents, through each agent's own PreToolUse hook. The hook runs the script Claude
 * and `codex exec` run (os-scheduler-gate-hook.ts), so there is one judgment, and the model reads the refusal line and goes on working.
 *  - grok (measured with 1.0.116): no session modes, so it asks the host about each command, but a "no" ends its turn without a word to the model. `--plugin-dir` is
 *    trusted for that process. A plugin's hooks are read from `hooks/hooks.json` only.
 *  - kimi (measured with 0.28.0): full access runs in its `yolo` mode, which never asks; hooks come first in every mode. The `[[hooks]]` table goes into the product
 *    mirror's own config.toml.
 *  - GitHub Copilot CLI (measured with 1.0.105): asks in the `agent` mode a full-access run gets, and a "no" ends the turn as with grok. User hooks are read from
 *    `<COPILOT_HOME>/hooks/*.json`, the product mirror here. A Claude-shaped entry gets Claude's tool names.
 *  - Cursor Agent: not installed where this was measured, so nothing is added; its documented modes hold no bypass, and what it asks reaches the arbiter.
 * Windows: kimi and Copilot run a hook command through a shell form that is not verified, so they get none there.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { userDataPath } from "../runtime-paths";
import { nodeHookCommand } from "../workflow/tool-broker-runtime";
import { osSchedulerGateScriptPath } from "./write-sandbox-launch-guard";

const TIMEOUT_S = 10;
/** grok's own tool names (the matcher tests those): what runs a shell command, and what writes a file (a job put into a scheduler folder). */
const GROK_MATCHER = "run_terminal_command|monitor|write|search_replace";
const CLAUDE_NAMED_MATCHER = "Bash|Write|Edit";

const gateScript = (): string | null => { const at = osSchedulerGateScriptPath(); return fs.existsSync(at) ? at : null; };

/** The plugin folder of a grok turn; undefined when it cannot be made (the run goes on as it did, and grok's own question still reaches the arbiter). */
export function grokEveryModePluginDir(): string | undefined {
  const script = gateScript();
  if (!script) return undefined;
  const text = JSON.stringify({ hooks: { PreToolUse: [{ matcher: GROK_MATCHER,
    hooks: [{ type: "command", command: process.execPath, args: [script], env: { ELECTRON_RUN_AS_NODE: "1" }, timeout: TIMEOUT_S }] }] } });
  try {
    // Named by its content: an app update gets a folder of its own, and a running agent keeps the one it was started with.
    const dir = userDataPath("grok-every-mode-gate", crypto.createHash("sha256").update(text).digest("hex").slice(0, 12));
    const file = path.join(dir, "hooks", "hooks.json");
    if (!fs.existsSync(file)) {
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      const temp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(temp, text, { mode: 0o600 });
      fs.renameSync(temp, file);
    }
    return dir;
  } catch { return undefined; }
}

/** The end of the kimi mirror's config.toml: an array table, so it stands after every root key. */
export function kimiEveryModeHookToml(): string {
  const script = process.platform === "win32" ? null : gateScript();
  if (!script) return "";
  return `\n[[hooks]]\nevent = "PreToolUse"\nmatcher = "${CLAUDE_NAMED_MATCHER}"\ncommand = ${JSON.stringify(nodeHookCommand(script))}\ntimeout = ${TIMEOUT_S}\n`;
}

/** The Copilot mirror's own hook file (name inside the mirror -> text). */
export function copilotEveryModeHookFile(): Record<string, string> {
  const script = process.platform === "win32" ? null : gateScript();
  if (!script) return {};
  return { "hooks/agentlas-every-mode.json": `${JSON.stringify({ version: 1, hooks: { PreToolUse: [{ matcher: CLAUDE_NAMED_MATCHER,
    hooks: [{ type: "command", command: nodeHookCommand(script), timeout: TIMEOUT_S }] }] } })}\n` };
}
