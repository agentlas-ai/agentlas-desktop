// The files a conversation's own runs wrote, wherever they lie. An AI that works in a second checkout or a temp folder writes there, and the app
// listed such a file under the answer, opened its panel for it and then refused to read it (29 of 219 files in the owner's record, 2026-12-24).
// The authority is Main's own record of the run: a finished write or edit of exactly this path, by a run of this
// conversation. It covers that one file, never its folder, never a link, and never a place that holds keys. For showing only: nothing is written on this ground.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getDb } from "../store/db";
import { localSandboxSecretRelativePaths } from "../../shared/local-sandbox-policy";
import { filesOfToolEvents, toolEventsOfRows } from "../../shared/turn-files";

const RUNS_MAX = 12;
const ROWS_MAX = 4_000;
const KNOWN_MAX = 500;
/** Found once, a finished write stays one. What was not found is asked again: the run may be writing it now. */
const known = new Set<string>();

/** macOS serves /tmp, /var and /etc from /private; a call names either. */
const plain = (value: string): string => process.platform === "darwin" ? value.replace(/^\/private(?=\/(?:tmp|var|etc)(?:\/|$))/, "") : value;

/** Files that hold a key by their name, wherever they lie; the folders that hold keys are the sandbox's own list. */
const KEY_FILE = /^(?:\.env(?:\..+)?|\.netrc|_netrc|\.npmrc|\.pypirc|\.git-credentials|\.credentials\.json|auth\.json|credentials(?:\.json)?|id_(?:rsa|dsa|ecdsa|ed25519)(?:_sk)?|.+\.(?:pem|key|p12|pfx|p8|jks|keystore))$/i;
const KEY_FOLDERS = [".docker", ".kube", ".azure", ".config/gcloud"];

function holdsKeys(real: string): boolean {
  if (KEY_FILE.test(path.basename(real))) return true;
  const home = os.homedir();
  return [...localSandboxSecretRelativePaths(process.platform), ...KEY_FOLDERS].some((entry) => {
    const rel = path.relative(path.join(home, entry), real);
    return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
  });
}

/** `requested`: the path as asked for (resolved); `real`: where it really is. A path that leads elsewhere through a link is not the file that was written. */
export function writtenByConversation(chatId: string, requested: string, real: string): boolean {
  if (!chatId || chatId.length > 256 || plain(requested) !== plain(real) || holdsKeys(real)) return false;
  const key = `${chatId}\0${real}`;
  if (known.has(key)) return true;
  try {
    if (!fs.lstatSync(real).isFile()) return false;
    const db = getDb();
    // The name as the record holds it: arguments are JSON kept as a string inside JSON.
    const name = JSON.stringify(JSON.stringify(path.basename(real)).slice(1, -1)).slice(1, -1);
    const runs = db.prepare(`SELECT run_id FROM run_events WHERE chat_id = ? AND kind = 'mcp_tool-use' AND instr(payload_json, ?) > 0
      GROUP BY run_id ORDER BY MAX(ts) DESC LIMIT ?`).all(chatId, name, RUNS_MAX) as Array<{ run_id: string }>;
    const folder = (db.prepare("SELECT COALESCE(c.working_folder, p.folder_path) AS path FROM chats c LEFT JOIN projects p ON p.id = c.project_id WHERE c.id = ?")
      .get(chatId) as { path: string | null } | undefined)?.path ?? undefined;
    const rows = db.prepare("SELECT node_id, agent_id, payload_json FROM run_events WHERE run_id = ? AND chat_id = ? AND kind = 'mcp_tool-use' ORDER BY seq ASC LIMIT ?");
    for (const { run_id } of runs) {
      const events = toolEventsOfRows((rows.all(run_id, chatId, ROWS_MAX) as Array<{ node_id: string | null; agent_id: string | null; payload_json: string }>)
        .flatMap((row) => { try { return [{ nodeId: row.node_id, agentId: row.agent_id, payload: JSON.parse(row.payload_json) as Record<string, unknown> }]; } catch { return []; } }));
      // Only a call whose end was reported counts: a write that was refused or cut off proves nothing.
      if (!filesOfToolEvents(events, false, folder).some((file) => file.absolute && plain(path.resolve(file.path)) === plain(real))) continue;
      if (known.size >= KNOWN_MAX) known.delete(known.values().next().value!);
      known.add(key);
      return true;
    }
  } catch { /* no record, no authority */ }
  return false;
}
