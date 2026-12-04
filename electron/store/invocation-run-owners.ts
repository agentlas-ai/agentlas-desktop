import { randomUUID } from "node:crypto";
import { getDb } from "./db";
import { createInvocationRunOwnerStore, type InvocationRunOwner } from "./invocation-owner-core";

let processOwnerId: string = randomUUID();
let processOwnerKind: InvocationRunOwner["ownerKind"] = "desktop";
let ownerUsed = false;

/** Configure before the daemon imports its invocation service. The identity is
 * frozen on first admission and cannot be changed underneath a running brain. */
export function configureInvocationProcessOwner(kind: InvocationRunOwner["ownerKind"], ownerId: string): void {
  if (ownerUsed || !ownerId || !["desktop", "daemon"].includes(kind)) {
    throw new Error("invocation_process_owner_already_bound");
  }
  processOwnerKind = kind;
  processOwnerId = ownerId;
}

export function invocationProcessOwner(): { ownerId: string; ownerKind: InvocationRunOwner["ownerKind"] } {
  return { ownerId: processOwnerId, ownerKind: processOwnerKind };
}

export const invocationRunOwners = createInvocationRunOwnerStore({ getDb });

/** `reopenReleased`: the caller runs several executions in sequence under one run id (graph agent nodes) and may open
 * this process's own released lease again. Chat turns never pass it: a released turn stays closed. */
export function claimInvocationRunOwner(chatId: string, runId: string, opts: { reopenReleased?: boolean } = {}): InvocationRunOwner {
  ownerUsed = true;
  const local = invocationProcessOwner();
  const claimOnce = () => invocationRunOwners.claim({ chatId, runId, ...local, reopenReleased: opts.reopenReleased === true });
  const claim = claimOnce();
  if (claim.kind !== "claimed") {
    // The other run is live in the other process (Desktop <-> background service): one host per chat at a time (A2).
    const other = claim.owner;
    const code = (other.state === "active" || other.state === "settling")
      && other.ownerKind !== local.ownerKind && (other.ownerKind === "desktop" || other.ownerKind === "daemon")
      && (local.ownerKind === "desktop" || local.ownerKind === "daemon")
      ? "invocation_chat_busy_other_host" : "invocation_chat_owned_by_other_run";
    throw Object.assign(new Error(code), { code, holderKind: other.ownerKind });
  }
  return claim.owner;
}

export function assertInvocationRunOwner(expected: InvocationRunOwner): void {
  const current = invocationRunOwners.getRunOwner(expected.chatId, expected.runId);
  if (!current || current.ownerId !== expected.ownerId || current.ownerKind !== expected.ownerKind
    || current.leaseId !== expected.leaseId || current.state !== "active") {
    throw new Error("invocation_owner_custody_unavailable");
  }
}
