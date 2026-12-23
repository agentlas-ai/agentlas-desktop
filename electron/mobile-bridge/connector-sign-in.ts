/** A connected app's sign-in, driven from the paired phone (shared/mobile-connector-sign-in.ts). */
import http from "node:http";
import type { MobileConnectorSignInRefusal, MobileConnectorSignInReply, MobileConnectorSignInView } from "../../shared/mobile-connector-sign-in";
import { cancelMcpOAuthAuthorization, startMcpOAuthAuthorization, type McpOAuthAuthorizationStatus } from "../mcp-tools/oauth";
import { settledMcpSignIn } from "../mcp-tools/sign-in-result";
import { phoneConnector } from "./connectors";

interface Attempt { serverId: string; deviceId: string; url: string; port: number; startedAt: number }
/** The attempts phones started, by the authorization's own id. The authorization itself expires after ten minutes (oauth.ts). */
const attempts = new Map<string, Attempt>();
const KEEP_MS = 15 * 60_000;

const refused = (code: MobileConnectorSignInRefusal): MobileConnectorSignInReply => ({ ok: false, code });

function startRefusal(error: unknown): MobileConnectorSignInRefusal {
  const message = error instanceof Error ? error.message : "";
  if (/already pending|already in use/i.test(message)) return "sign_in_busy";
  if (/did not ask for authorization/i.test(message)) return "sign_in_not_needed";
  if (/client|registration/i.test(message)) return "sign_in_unavailable";
  return "sign_in_unreachable";
}

async function answer(signInId: string, attempt: Attempt): Promise<MobileConnectorSignInReply> {
  const { status } = await settledMcpSignIn(attempt.serverId, signInId);
  const state: Exclude<McpOAuthAuthorizationStatus["status"], "unknown"> = status === "unknown" ? "failed" : status;
  const signIn: MobileConnectorSignInView = { signInId, state, ...(state === "waiting" ? { url: attempt.url } : {}) };
  return { ok: true, signIn };
}

export async function startConnectorSignInFromPhone(id: string, deviceId: string): Promise<MobileConnectorSignInReply> {
  let url: string | null | undefined;
  try { url = phoneConnector(id).url; }
  catch (error) { return refused((error as { code?: string }).code === "connector_host_provided" ? "connector_host_provided" : "connector_not_found"); }
  if (!url) return refused("sign_in_not_needed");
  for (const [signInId, attempt] of attempts) {
    if (Date.now() - attempt.startedAt > KEEP_MS) attempts.delete(signInId);
    // The phone that asks again (its app was closed on the page) starts over; its own earlier attempt never stands in the way.
    else if (attempt.serverId === id && attempt.deviceId === deviceId) await cancelMcpOAuthAuthorization(id, signInId);
  }
  try {
    const { attemptId, manualUrl } = await startMcpOAuthAuthorization({ serverId: id, serverUrl: url, openBrowser: false });
    const attempt: Attempt = { serverId: id, deviceId, url: manualUrl, startedAt: Date.now(),
      port: Number(new URL(new URL(manualUrl).searchParams.get("redirect_uri")!).port) };
    attempts.set(attemptId, attempt);
    return await answer(attemptId, attempt);
  } catch (error) { return refused(startRefusal(error)); }
}

const own = (signInId: string, deviceId: string): Attempt | null => {
  const attempt = attempts.get(signInId);
  return attempt?.deviceId === deviceId ? attempt : null;
};

/** Hands the answer to the listener the authorization itself opened, so it is checked exactly as one from this computer's browser. */
export async function returnConnectorSignInFromPhone(signInId: string, deviceId: string, query: string): Promise<MobileConnectorSignInReply> {
  const attempt = own(signInId, deviceId);
  if (!attempt) return refused("sign_in_not_found");
  await new Promise<void>((resolve) => {
    const request = http.get({ host: "127.0.0.1", port: attempt.port, path: `/callback?${query}`, timeout: 5_000 }, (response) => { response.resume(); response.once("close", resolve); });
    request.once("timeout", () => request.destroy());
    request.once("error", () => resolve()); // the listener is gone: the authorization ended, and its state says how
  });
  return answer(signInId, attempt);
}

export async function connectorSignInFromPhone(signInId: string, deviceId: string): Promise<MobileConnectorSignInReply> {
  const attempt = own(signInId, deviceId);
  return attempt ? answer(signInId, attempt) : refused("sign_in_not_found");
}

export async function cancelConnectorSignInFromPhone(signInId: string, deviceId: string): Promise<MobileConnectorSignInReply> {
  const attempt = own(signInId, deviceId);
  if (!attempt) return refused("sign_in_not_found");
  await cancelMcpOAuthAuthorization(attempt.serverId, signInId);
  return answer(signInId, attempt);
}
