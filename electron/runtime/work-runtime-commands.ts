import { selectionFor } from "../capabilities/one-capabilities";
import { BUILTIN_ORCHESTRATOR_AGENT_ID } from "../../shared/builtin-agent-ids";
import { listRuntimeCommands } from "./commands";
import { disabledClaudeNames, projectClaudeCommands } from "./claude-project-commands";
import { sessionClaudeCommands } from "./claude-session-commands";

export function workRuntimeCommands(folder?: string | null, chatId?: string) {
  // Work does not enable the user's personal Claude catalog. Resolve the same
  // exclusions as the runtime even when a project defines a matching name.
  if (!folder) return listRuntimeCommands([]);
  const disabled = disabledClaudeNames(selectionFor(BUILTIN_ORCHESTRATOR_AGENT_ID, undefined, chatId).items);
  const project = projectClaudeCommands(folder, disabled, true);
  const session = chatId ? sessionClaudeCommands(chatId, folder, disabled) : [];
  return listRuntimeCommands([...session, ...project]);
}
