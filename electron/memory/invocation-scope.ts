import { workingSessionScope } from "../runtime/session-scope";
import type Database from "better-sqlite3";

export interface AssignedTargetMemoryBoundary {
  readonly kind: "assigned-target";
  readonly scopeKey: string;
  assertCurrent(): void;
}
const boundaries = new WeakSet<AssignedTargetMemoryBoundary>();
export function assertAssignedTargetMemoryBoundary(boundary: AssignedTargetMemoryBoundary): void {
  if (!boundaries.has(boundary)) throw new Error("assigned_target_memory_host_binding_required");
  boundary.assertCurrent();
}
/** Host facts only. A prompt role, actor alias, or copied DTO cannot mint this
 * boundary; both the immutable working scope and actual chat actor are read. */
export function captureAssignedTargetMemoryBoundary(db: Pick<Database.Database, "prepare">, input: {
  chatId: string; agentId: string;
}): AssignedTargetMemoryBoundary | null {
  const read = () => {
    const scope = workingSessionScope(db, input.chatId);
    const row = db.prepare("SELECT agent_id FROM chats WHERE id=?").get(input.chatId) as { agent_id: string | null } | undefined;
    if (!scope?.subSessionId) return null;
    if (!row || row.agent_id !== input.agentId) throw new Error("assigned_target_memory_scope_changed");
    return `assigned-work:${scope.projectId}:${scope.subSessionId}:${input.agentId}`;
  };
  const scopeKey = read(); if (!scopeKey) return null;
  const boundary: AssignedTargetMemoryBoundary = Object.freeze({ kind: "assigned-target", scopeKey,
    assertCurrent() { if (read() !== scopeKey) throw new Error("assigned_target_memory_scope_changed"); } });
  boundaries.add(boundary); return boundary;
}

/** Recall and curation follow the executing actor, not the storage chat's UI owner. */
export function invocationMemoryScope(
  _context: { source: string } | undefined,
  chatAgentId: string,
  desktopProjectId: string | null,
  boundary?: AssignedTargetMemoryBoundary | null,
): { agentId: string | null; projectId: string | null; boundary?: AssignedTargetMemoryBoundary } {
  if (boundary) assertAssignedTargetMemoryBoundary(boundary);
  return { agentId: chatAgentId, projectId: desktopProjectId, ...(boundary ? { boundary } : {}) };
}
