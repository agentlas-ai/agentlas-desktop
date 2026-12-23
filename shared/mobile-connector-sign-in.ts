/**
 * Sign a connected app of this computer (a remote MCP server) in from the paired phone. The computer runs the same authorization as its
 * own window (electron/mcp-tools/oauth.ts) without opening a browser here; the person approves on the service's page in the phone's
 * browser. That page returns to http://127.0.0.1:<port>/callback, which on the phone is the phone: the app listens there for this one
 * answer and hands its query on. The computer alone checks it (state, issuer), holds the PKCE verifier and gets and keeps the tokens.
 *
 * None of these is a WRITE method: the returned query carries a one-time code, and a write's request is kept in the replay ledger.
 */
export const MOBILE_CONNECTOR_SIGN_IN_METHODS = ["connectors.signIn.start", "connectors.signIn.returned", "connectors.signIn.get", "connectors.signIn.cancel"] as const;
export type MobileConnectorSignInMethod = (typeof MOBILE_CONNECTOR_SIGN_IN_METHODS)[number];

/**
 * What the desktop window offers beside the sign-in: which apps are signed in, signing one out, removing one. A computer without them
 * answers `unsupported_method` and the phone shows neither button. Nothing secret is in them, and the two that change something are writes.
 */
export const MOBILE_CONNECTOR_ACCOUNT_METHODS = ["connectors.accounts", "connectors.signOut", "connectors.remove"] as const;
export const MOBILE_CONNECTOR_ACCOUNT_WRITE_METHODS = ["connectors.signOut", "connectors.remove"] as const;
export type MobileConnectorAccountMethod = (typeof MOBILE_CONNECTOR_ACCOUNT_METHODS)[number];

/** The methods of this file: the Rust wire table of the bridge does not list them and would refuse the frame (electron/mobile-bridge/rust-service.ts). */
export function isMobileConnectorSignInMethod(value: unknown): value is MobileConnectorSignInMethod | MobileConnectorAccountMethod {
  return (MOBILE_CONNECTOR_SIGN_IN_METHODS as readonly unknown[]).includes(value) || (MOBILE_CONNECTOR_ACCOUNT_METHODS as readonly unknown[]).includes(value);
}

export interface MobileConnectorSignInView {
  signInId: string;
  state: "waiting" | "exchanging" | "connected" | "failed" | "cancelled";
  /** The service's own approval page, while it is waited for. */
  url?: string;
}
export type MobileConnectorSignInRefusal = "sign_in_unavailable" | "sign_in_not_needed" | "sign_in_busy" | "sign_in_unreachable" | "sign_in_not_found"
  | "not_owner" | "connector_not_found" | "connector_host_provided";
export type MobileConnectorSignInReply = { ok: true; signIn: MobileConnectorSignInView } | { ok: false; code: MobileConnectorSignInRefusal };
/** `signedIn`: the ids of the installed apps this computer keeps a sign-in for. */
export type MobileConnectorAccounts = { ok: true; signedIn: string[] };
export type MobileConnectorAccountChange = { ok: true } | { ok: false; code: "connector_not_found" | "connector_host_provided" };

const SIGN_IN_ID = /^[a-f0-9]{48}$/u;
/** The query as a browser sends it: percent-encoded, no `#`, no white space. */
const QUERY = /^[A-Za-z0-9\-._~!$&'()*+,;=:@/?%[\]]{1,8192}$/u;

/** Never throws; a message names the field, never a value. */
export function validateMobileConnectorSignInParams(method: MobileConnectorSignInMethod | MobileConnectorAccountMethod, params: Record<string, unknown>): string | null {
  const only = (...keys: string[]): boolean => Object.keys(params).length === keys.length && keys.every((key) => typeof params[key] === "string");
  switch (method) {
    case "connectors.accounts":
      return only() ? null : `${method} accepts no parameters`;
    case "connectors.signIn.start": case "connectors.signOut": case "connectors.remove":
      return only("id") && (params.id as string).length >= 1 && (params.id as string).length <= 256 ? null : `${method} accepts only id`;
    case "connectors.signIn.returned":
      return only("signInId", "query") && SIGN_IN_ID.test(params.signInId as string) && QUERY.test(params.query as string)
        ? null : `${method} accepts only signInId and query`;
    case "connectors.signIn.get": case "connectors.signIn.cancel":
      return only("signInId") && SIGN_IN_ID.test(params.signInId as string) ? null : `${method} accepts only signInId`;
  }
}
