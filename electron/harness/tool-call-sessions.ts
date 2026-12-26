import type { InstalledMcpServer } from "../../shared/types";
import type { McpToolCallSession } from "../mcp-tools/client";

/*
 * One connection per stdio server for the tool.call jobs of one run.
 *
 * tool.call started a new server process for every call, so a stateful server forgot everything between two calls of the same
 * run: browser_navigate opened the page and the next browser_take_screenshot photographed about:blank (reproduced 2026-12-26).
 * The host-loop runtimes had the same fault and keep a session (mcp-tools/client.ts McpToolCallSession); this is its sibling.
 *
 * Keyed by chat and run: two runs never share a connection. A session closes itself after idleMs without a call, and a failed,
 * timed-out or cancelled call drops its connection. A sealed binding (prepared) belongs to the run's own config and keeps its
 * one connection per call; a remote server holds its state on its own side.
 */
const IDLE_MS = 180_000;

interface RunSession { session: McpToolCallSession; servers: Map<string, { fingerprint: string; server: InstalledMcpServer }> }
const sessions = new Map<string, RunSession>();

export async function runToolCallSession(
  owner: { chatId: string; runId: string },
  server: InstalledMcpServer,
  open: () => Promise<McpToolCallSession> = async () => (await import("../mcp-tools/client")).createMcpToolCallSession({ idleMs: IDLE_MS }),
): Promise<{ session?: McpToolCallSession; server: InstalledMcpServer }> {
  if (!owner.chatId || !owner.runId || server.transport !== "stdio") return { server };
  for (const [key, entry] of sessions) if (entry.session.closed) sessions.delete(key);
  const key = JSON.stringify([owner.chatId, owner.runId]);
  let entry = sessions.get(key);
  if (!entry) {
    const session = await open();
    entry = sessions.get(key);
    if (entry) session.close();
    else sessions.set(key, entry = { session, servers: new Map() });
  }
  // The session reuses a connection only for the same server object; the installed row is read again for every call, so an
  // unchanged row is handed back as the object the connection was opened with. A changed row is a new object: it reconnects.
  const fingerprint = JSON.stringify(server);
  const known = entry.servers.get(server.id);
  if (known?.fingerprint === fingerprint) return { session: entry.session, server: known.server };
  entry.servers.set(server.id, { fingerprint, server });
  return { session: entry.session, server };
}
