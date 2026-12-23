import type Database from "better-sqlite3";

interface ChatLinkRow {
  id: string;
  kind: string | null;
  parent_chat_id: string | null;
}

interface TaskRow {
  id: string;
  updated_at: string;
}

interface InstalledAgentRow {
  id: string;
  slug: string;
}

interface ParticipantRow {
  agent_id: string | null;
}

export interface ObservedTaskParticipantInput {
  chatId: string;
  observedAgentIdentity: string;
  seenAt: string;
}

export interface ObservedTaskParticipantProjection {
  taskId: string | null;
  changed: boolean;
}

function tableExists(db: Database.Database, name: string): boolean {
  return Boolean(
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1").get(name),
  );
}

function resolveRootChatId(db: Database.Database, startChatId: string): string | null {
  const seen = new Set<string>();
  let currentId: string | null = startChatId;
  for (let depth = 0; currentId && depth < 64; depth += 1) {
    if (seen.has(currentId)) return null;
    seen.add(currentId);
    const row = db
      .prepare("SELECT id, kind, parent_chat_id FROM chats WHERE id = ? LIMIT 1")
      .get(currentId) as ChatLinkRow | undefined;
    if (!row) return null;
    if (row.kind !== "division") return row.id;
    currentId = row.parent_chat_id;
  }
  return null;
}

function resolveExactAgentIdentity(
  db: Database.Database,
  observedIdentity: string,
): { agentId: string | null; agentSlug: string } | null {
  const identity = observedIdentity.trim();
  if (!identity) return null;
  const installed = db
    .prepare(
      `SELECT id, slug
       FROM installed_agents
       WHERE id = ? OR slug = ?
       ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END
       LIMIT 1`,
    )
    .get(identity, identity, identity) as InstalledAgentRow | undefined;
  if (installed) return { agentId: installed.id, agentSlug: installed.slug };

  // Preserve the exact runtime identity even when its package is no longer
  // installed. Never replace it with a default agent or infer from words.
  return { agentId: null, agentSlug: identity };
}

function monotonicTimestamp(previous: string, candidate: string): string {
  const previousMs = Date.parse(previous);
  const candidateMs = Date.parse(candidate);
  const nextMs = Number.isFinite(candidateMs) ? candidateMs : Date.now();
  if (!Number.isFinite(previousMs)) return new Date(nextMs).toISOString();
  return new Date(nextMs > previousMs ? nextMs : previousMs + 1).toISOString();
}

/**
 * Project one runtime-attributed worker into the already-existing canonical
 * Task for its chat lineage. The projection is exact-identity only: an
 * installed id or slug can bind to its package, while an unknown identity is
 * retained verbatim with a null FK. It never manufactures a Task for a One
 * conversation and never changes an existing owner/hired role.
 */
export function projectObservedTaskParticipantInDb(
  db: Database.Database,
  input: ObservedTaskParticipantInput,
): ObservedTaskParticipantProjection {
  if (
    !tableExists(db, "chats") ||
    !tableExists(db, "tasks") ||
    !tableExists(db, "task_agent_participants") ||
    !tableExists(db, "installed_agents")
  ) {
    return { taskId: null, changed: false };
  }
  const rootChatId = resolveRootChatId(db, input.chatId);
  if (!rootChatId) return { taskId: null, changed: false };
  const task = db
    .prepare("SELECT id, updated_at FROM tasks WHERE origin_chat_id = ? LIMIT 1")
    .get(rootChatId) as TaskRow | undefined;
  if (!task) return { taskId: null, changed: false };
  const agent = resolveExactAgentIdentity(db, input.observedAgentIdentity);
  if (!agent) return { taskId: task.id, changed: false };
  const priorParticipant = db
    .prepare(
      `SELECT agent_id
       FROM task_agent_participants
       WHERE task_id = ? AND agent_slug = ?
       LIMIT 1`,
    )
    .get(task.id, agent.agentSlug) as ParticipantRow | undefined;
  const participantIdentityChanged = !priorParticipant
    || (priorParticipant.agent_id === null && agent.agentId !== null);
  const seenAt = Number.isFinite(Date.parse(input.seenAt))
    ? new Date(Date.parse(input.seenAt)).toISOString()
    : new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO task_agent_participants
         (task_id, agent_id, agent_slug, role, first_seen_at, last_seen_at)
       VALUES (?, ?, ?, 'worker', ?, ?)
       ON CONFLICT(task_id, agent_slug) DO UPDATE SET
         agent_id = COALESCE(task_agent_participants.agent_id, excluded.agent_id),
         last_seen_at = CASE
           WHEN excluded.last_seen_at > task_agent_participants.last_seen_at
             THEN excluded.last_seen_at
           ELSE task_agent_participants.last_seen_at
         END
       WHERE
         (task_agent_participants.agent_id IS NULL AND excluded.agent_id IS NOT NULL)
         OR excluded.last_seen_at > task_agent_participants.last_seen_at`,
    )
    .run(task.id, agent.agentId, agent.agentSlug, seenAt, seenAt);
  if (result.changes === 0) return { taskId: task.id, changed: false };
  // last_seen_at is operational telemetry, not a semantic Task mutation. A
  // repeat observation of the same exact participant must not invalidate an
  // already accepted Task result or its Task-version-bound receipts.
  if (participantIdentityChanged) {
    db.prepare("UPDATE tasks SET updated_at = ? WHERE id = ?").run(
      monotonicTimestamp(task.updated_at, seenAt),
      task.id,
    );
  }
  return { taskId: task.id, changed: true };
}

/** Repair the same projection from durable historical events on ordinary boot. */
/*
 * ★The full GROUP BY over every run_events row ran on every boot: 1.0–1.3s of
 *   blocked Main on a real 153k-row ledger (2026-09-27) to yield 212
 *   observations and, on a healthy store, zero changes. The projection is
 *   monotonic (participants are only added, agent_id only filled, last_seen
 *   only advanced), so rows already reconciled cannot produce a new change
 *   while the other inputs are unchanged. A boot therefore reconciles only the
 *   run_events rows added since the last pass.
 *
 *   Rules 2: a new Task, agent or participant used to force the full pass
 *   again, and ordinary use makes one between almost any two starts (2.9 s of
 *   blocked Main on 597k rows, to yield 865 observations). Those
 *   changes only need the observations judged again, not the ledger read again,
 *   so the observations themselves are kept beside the watermark. Rows never
 *   change their chat, agent or time, so an observation once read stays true;
 *   one whose chat is gone is dropped. The full pass is left for a store
 *   without the record, a stored rowid that no longer holds the same row, or a
 *   new rules version.
 */
const PARTICIPANT_REPAIR_RULES = 2;
const PARTICIPANT_REPAIR_MARK_KEY = "task_participant_repair_watermark";
/** [chat id, agent identity, last seen] */
type ParticipantObservation = [string, string, string];
type ParticipantRepairMark = { rules: number; inputs: string; rowid: number; id: string; seen: ParticipantObservation[] };

function isParticipantObservation(value: unknown): value is ParticipantObservation {
  return Array.isArray(value) && value.length === 3 && value.every((part) => typeof part === "string");
}

function participantRepairInputs(db: Database.Database): string {
  const shape = (table: string): string => {
    const row = db.prepare(`SELECT COUNT(*) AS n, COALESCE(MAX(rowid), 0) AS top FROM ${table}`).get() as { n: number; top: number };
    return `${table}:${row.n}:${row.top}`;
  };
  return ["tasks", "installed_agents", "task_agent_participants"].map(shape).join("|");
}

/** The order SQLite's own ORDER BY gave these ASCII ids and ISO times. */
function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function reconcileTaskParticipantsFromRunEventsInDb(db: Database.Database): number {
  if (!tableExists(db, "run_events")) return 0;
  const canMark = tableExists(db, "meta") && tableExists(db, "tasks")
    && tableExists(db, "installed_agents") && tableExists(db, "task_agent_participants");
  let from = 0;
  let inputsBefore = "";
  let known: ParticipantObservation[] = [];
  let sameInputs = false;
  if (canMark) {
    inputsBefore = participantRepairInputs(db);
    try {
      const raw = (db.prepare("SELECT value FROM meta WHERE key = ?").get(PARTICIPANT_REPAIR_MARK_KEY) as { value?: string } | undefined)?.value;
      const mark = raw ? JSON.parse(raw) as Partial<ParticipantRepairMark> : null;
      if (mark && mark.rules === PARTICIPANT_REPAIR_RULES
        && Number.isSafeInteger(mark.rowid) && (mark.rowid ?? 0) > 0 && typeof mark.id === "string"
        && Array.isArray(mark.seen) && mark.seen.every(isParticipantObservation)) {
        const atMark = db.prepare("SELECT id FROM run_events WHERE rowid = ?").get(mark.rowid) as { id: string } | undefined;
        if (atMark?.id === mark.id) {
          from = mark.rowid!;
          known = mark.seen;
          sameInputs = mark.inputs === inputsBefore;
        }
      }
    } catch {
      from = 0;
      known = [];
      sameInputs = false;
    }
  }
  const top = db.prepare("SELECT rowid AS rowid, id FROM run_events ORDER BY rowid DESC LIMIT 1").get() as { rowid: number; id: string } | undefined;
  const added = db
    .prepare(
      `SELECT chat_id, agent_id, MAX(ts) AS seen_at
       FROM run_events
       WHERE rowid > ? AND chat_id IS NOT NULL AND agent_id IS NOT NULL
       GROUP BY chat_id, agent_id
       ORDER BY MAX(ts), chat_id, agent_id`,
    )
    .all(from) as Array<{ chat_id: string; agent_id: string; seen_at: string }>;
  const seen = new Map<string, { chat_id: string; agent_id: string; seen_at: string }>();
  for (const row of [...known.map(([chat_id, agent_id, seen_at]) => ({ chat_id, agent_id, seen_at })), ...added]) {
    const key = JSON.stringify([row.chat_id, row.agent_id]);
    const before = seen.get(key);
    if (!before || row.seen_at > before.seen_at) seen.set(key, row);
  }
  // Nothing but the ledger moved: only what the ledger added can change the projection.
  const observations = sameInputs ? added : [...seen.values()].sort((a, b) =>
    compareText(a.seen_at, b.seen_at) || compareText(a.chat_id, b.chat_id) || compareText(a.agent_id, b.agent_id));
  let changes = 0;
  for (const observation of observations) {
    const projected = projectObservedTaskParticipantInDb(db, {
      chatId: observation.chat_id,
      observedAgentIdentity: observation.agent_id,
      seenAt: observation.seen_at,
    });
    if (projected.changed) changes += 1;
  }
  if (canMark && top) {
    // Record the inputs as they stand after this pass, so its own writes do
    // not force the next boot into a full scan.
    const chats = tableExists(db, "chats")
      ? new Set(db.prepare("SELECT id FROM chats").pluck().all() as string[])
      : null;
    const mark: ParticipantRepairMark = {
      rules: PARTICIPANT_REPAIR_RULES, inputs: participantRepairInputs(db), rowid: top.rowid, id: top.id,
      seen: [...seen.values()].filter((row) => !chats || chats.has(row.chat_id))
        .map((row): ParticipantObservation => [row.chat_id, row.agent_id, row.seen_at]),
    };
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)").run(PARTICIPANT_REPAIR_MARK_KEY, JSON.stringify(mark));
  }
  return changes;
}
