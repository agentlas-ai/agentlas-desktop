/** How a sign-in of a remote server stands, for whoever asks: the window's poll or the paired phone. A finished one switches the server on. */
import { getMcpOAuthAuthorizationStatus, resolveMcpOAuthAccessToken, type McpOAuthAuthorizationStatus } from "./oauth";
import { getServer, setServerEnabled } from "./registry";

export async function settledMcpSignIn(serverId: string, attemptId: string): Promise<McpOAuthAuthorizationStatus> {
  const status = getMcpOAuthAuthorizationStatus(serverId, attemptId);
  if (status.status !== "connected") return status;
  const server = getServer(serverId);
  // A row can be removed or its endpoint changed during consent. Never
  // enable that replacement with credentials for the previous resource.
  if (!server?.url || !await resolveMcpOAuthAccessToken(serverId, server.url)) {
    return { status: "failed", error: "The server authorization is no longer valid. Reconnect the server." };
  }
  if (!server.enabled) setServerEnabled(serverId, true);
  return status;
}
