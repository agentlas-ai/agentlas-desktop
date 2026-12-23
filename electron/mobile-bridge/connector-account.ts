/** Signing a connected app out and removing it, from the paired phone (shared/mobile-connector-sign-in.ts). */
import type { MobileConnectorAccountChange, MobileConnectorAccounts } from "../../shared/mobile-connector-sign-in";
import { removeServerByOwner, signedInServerIds, signOutServerByOwner } from "../mcp-tools/owner-disconnect";
import { phoneConnector } from "./connectors";

export async function connectorAccountsForPhone(): Promise<MobileConnectorAccounts> {
  return { ok: true, signedIn: await signedInServerIds() };
}

/** An app that is already gone is refused as `connector_not_found`: for a phone that lost the answer to its removal that means it is done. */
export async function changeConnectorAccountFromPhone(change: "signOut" | "remove", id: string): Promise<MobileConnectorAccountChange> {
  try { phoneConnector(id); }
  catch (error) { return { ok: false, code: (error as { code?: string }).code === "connector_host_provided" ? "connector_host_provided" : "connector_not_found" }; }
  await (change === "remove" ? removeServerByOwner(id) : signOutServerByOwner(id));
  return { ok: true };
}
