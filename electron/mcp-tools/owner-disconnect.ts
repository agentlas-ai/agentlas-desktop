/** What the owner does to a connected app by hand, the same from the desktop window (ipc.ts) and the paired phone (mobile-bridge/connector-account.ts). */
import { forgetMcpOAuth, mcpOAuthCredentialPresence, readMcpOAuthSession } from "./oauth";
import { getServer, listInstalledServers, removeServer, revokeServerConnectionSession } from "./registry";

/**
 * Sign out. Live prepared sessions end before the tokens go, the same revoke as auth.logout (NH29). The row stays on, so its switch on the
 * screen does not move; a removed row has no session left to revoke.
 */
export async function signOutServerByOwner(id: string): Promise<void> {
  if (getServer(id)) revokeServerConnectionSession(id, { keepEnabled: true });
  await forgetMcpOAuth(id);
}

/**
 * Remove. The sign-in goes with the row: it was kept in the vault under an id nothing could reach any more. The row goes
 * first, so nothing starts with it meanwhile; a vault that cannot be written does not bring a removed app back.
 */
export async function removeServerByOwner(id: string): Promise<void> {
  const remote = Boolean(getServer(id)?.url);
  removeServer(id);
  if (!remote) return;
  try { await forgetMcpOAuth(id); } catch (error) {
    console.warn(`[mcp-tools] the sign-in of a removed app could not be deleted server=${id} code=${(error as { code?: unknown })?.code ?? "vault"}`);
  }
}

/** Whether a sign-in is stored for this app. An expired one counts: it is what signing out deletes. */
export async function hasStoredSignIn(id: string): Promise<boolean> {
  const presence = mcpOAuthCredentialPresence(id);
  return presence === "unknown" ? await readMcpOAuthSession(id) !== null : presence === "present";
}

export async function signedInServerIds(): Promise<string[]> {
  const remote = listInstalledServers().filter((server) => server.url);
  const signedIn = await Promise.all(remote.map((server) => hasStoredSignIn(server.id).catch(() => false)));
  return remote.filter((_, index) => signedIn[index]).map((server) => server.id);
}
