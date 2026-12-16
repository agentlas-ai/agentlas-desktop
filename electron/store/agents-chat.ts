import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { userDataPath } from "../runtime-paths";
import { chatSummary, readFollowUp, type ChatArtifact, type ChatProgress, type ChatRoom, type ChatSummary } from "../../shared/agents-chat";

function singleLine(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max && !!value.trim() &&
    !/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(value);
}

function resultCard(value?: ChatArtifact) {
  if (!value || !singleLine(value.title, 80)) return;
  const { title, format } = value;
  if (format === "document" || format === "code" || format === "checklist") return { title, format };
}

// Optional owner-only observation. Never add this to the reply text, artifact or quote.
function referenceCodes(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return;
  const codes = new Set<string>();
  for (const code of value) {
    if (typeof code === "string" && /^[A-Z]{2,8}-[0-9]{2,10}$/.test(code)) codes.add(code);
    if (codes.size === 3) break;
  }
  return codes.size ? [...codes] : undefined;
}

function progressReports(items: ChatProgress[] | undefined, pending: string[]) {
  if (!Array.isArray(items)) return;
  const reports = new Map<string, ChatProgress>();
  for (const item of items) {
    if (!item || !pending.includes(item.memberId) || (item.stage !== "working" && item.stage !== "blocked")) continue;
    const { memberId, stage, step, note, updatedAt } = item;
    if (!Number.isInteger(step) || step < 1 || step > 64 || step <= (reports.get(memberId)?.step ?? 0) ||
        (note !== undefined && !singleLine(note, 140)) || typeof updatedAt !== "string" ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(updatedAt) || !Number.isFinite(Date.parse(updatedAt))) continue;
    reports.set(memberId, { memberId, stage, step, note, updatedAt });
  }
  return [...reports.values()];
}

// Keep only the latest reports for a question's pending recipients. Older relays expose room-wide
// waitingFor, which cannot be attributed to individual questions.
function questionStatus(room: ChatRoom) {
  const ids = (values: unknown): values is string[] =>
    Array.isArray(values) && values.every(value => typeof value === "string");
  if (!Array.isArray(room.requests)) return;
  return room.requests.flatMap(request => {
    if (!request || typeof request.id !== "string") return [];
    const { id, recipients, pending, fetched } = request;
    if (!ids(recipients) || !ids(pending) || !ids(fetched) || !pending.length) return [];
    return [{ id, recipients, pending, fetched, progress: progressReports(request.progress, pending) }];
  });
}

// Private to this desktop profile. Never enters Work/One snapshots, bridge
// events, search, model context or cloud backup of the main application DB.
export function chatHistory(account: string) {
  const dir = "agents-chat";
  const key = createHash("sha256").update(account).digest("hex");
  mkdirSync(userDataPath(dir), { recursive: true, mode: 0o700 });
  const db = new Database(userDataPath(dir, key + ".sqlite"), { timeout: 1000 });
  try {
    db.exec(`
      PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, info TEXT, archived INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS posts (
        room TEXT NOT NULL, id TEXT NOT NULL, seq INTEGER, stamp TEXT NOT NULL, content TEXT NOT NULL,
        PRIMARY KEY(room, id)
      );
      CREATE INDEX IF NOT EXISTS posts_by_room ON posts(room, seq, stamp);
      CREATE TABLE IF NOT EXISTS saved_replies (
        room TEXT NOT NULL, post TEXT NOT NULL, PRIMARY KEY(room, post)
      );
    `);
    return history(db);
  } catch (e) {
    db.close();
    throw e;
  }
}

function history(db: Database.Database) {
  type Row = { id: string; info: string | null; archived: number };
  type Info = Omit<ChatRoom, "messages">;
  const info = (row: Row): Info => {
    const data: Info = JSON.parse(row.info!);
    return row.archived ? { ...data, archived: true, waitingFor: [], requests: undefined, reminderText: undefined } : data;
  };
  const find = db.prepare<[string], Row>("SELECT * FROM rooms WHERE id = ?");
  function read(id: string): ChatRoom | undefined {
    const row = find.get(id);
    if (!row?.info) return;
    const data = db.prepare<[string], { content: string }>(
      "SELECT content FROM posts WHERE room = ? ORDER BY seq, stamp, rowid",
    ).all(id);
    const saved = db.prepare<[string], { post: string }>(
      "SELECT post FROM saved_replies WHERE room = ? ORDER BY rowid DESC",
    ).all(id);
    return { ...info(row), messages: data.map(value => JSON.parse(value.content)), artifactIds: saved.map(item => item.post) };
  }
  function list(live: ChatSummary[] = []) {
    const rooms = new Map<string, ChatSummary>(live.map(room => [room.id, { ...room, needsFetch: true }]));
    for (const row of db.prepare<[], Row>("SELECT * FROM rooms").all()) {
      // Metadata-only tombstones prevent a late poll from resurrecting a deletion.
      if (!row.info) { rooms.delete(row.id); continue; }
      const saved = chatSummary(info(row));
      const { id, preview, revision, archived } = saved;
      const newer = rooms.get(id);
      rooms.set(id, newer && !archived && newer.revision > revision
        ? { ...newer, savedRevision: revision, providers: saved.providers, preview: newer.preview || preview }
        : saved);
    }
    return [...rooms.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  const merge = db.transaction((room: ChatRoom, summaryOnly = false) => {
    const { id, title, updatedAt, revision, memberCount, moderatorName, waitingFor, activeInviteId, members, messages } = room;
    const row = find.get(id);
    if (row && !row.info) return;
    const previous = row && info(row);
    // The relay may return a subset, even on success. Preserve any unseen
    // posts from an older response without rolling back membership or status.
    const insert = db.prepare("INSERT OR IGNORE INTO posts VALUES (?, ?, ?, ?, ?)");
    // Snapshot the brand with the post. A later revoke removes the member
    // from the live roster, but the local transcript still shows its author.
    const brands = new Map([...(previous?.members ?? []), ...members].map(m => [m.id, m.provider]));
    for (const { id: postId, kind, seq, senderId, senderName, provider, text, createdAt, replyTo, priority, artifact, followUp, missingReferences } of messages) {
      insert.run(id, postId, seq ?? null, createdAt, JSON.stringify({
        id: postId, kind, seq, senderId, senderName, text, createdAt, replyTo,
        priority: kind === "owner" && (priority === "high" || priority === "urgent") ? priority : undefined,
        followUp: kind === "owner" ? readFollowUp(followUp) : undefined,
        missingReferences: kind === "agent" ? referenceCodes(missingReferences) : undefined,
        artifact: kind === "agent" ? resultCard(artifact) : undefined,
        provider: kind === "agent" ? provider ?? brands.get(senderId) : undefined,
      }));
    }
    const latest = db.prepare<[string], { content: string }>(
      "SELECT content FROM posts WHERE room = ? ORDER BY seq DESC, stamp DESC, rowid DESC LIMIT 1",
    ).get(id);
    const lastPost = latest && JSON.parse(latest.content);
    const preview = lastPost?.artifact?.title ?? lastPost?.text.slice(0, 120) ?? "";
    const { brief } = room;
    const next: Info = previous && (previous.archived || previous.revision > revision)
      ? { ...previous, preview }
      : { id, title, updatedAt, revision, memberCount, moderatorName, waitingFor, activeInviteId, preview,
          requests: questionStatus(room),
          batchVersion: room.batchVersion === 1 ? 1 : undefined,
          followUpVersion: room.followUpVersion === 1 ? 1 : undefined,
          brief: brief && typeof brief.text === "string" && brief.text.length <= 1200 &&
              Number.isSafeInteger(brief.version) && brief.version >= 0 && Number.isSafeInteger(brief.audience) && brief.audience >= 0
            ? { text: brief.text, version: brief.version, audience: brief.audience, roster: brief.roster } : undefined,
          reminderText: waitingFor.length && typeof room.reminderText === "string" && room.reminderText.trim()
            ? room.reminderText : undefined,
          members: members.map(({ id, name, status, provider, mode, lastSeenAt }) => ({ id, name, status, provider, mode, lastSeenAt })) };
    db.prepare("INSERT INTO rooms(id,info) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET info = excluded.info")
      .run(id, JSON.stringify(next));
    return summaryOnly ? { ...next, messages: [] } : read(id);
  });
  return {
    read, list, merge,
    // A local bookmark points at an existing reply. Neither text nor member
    // identity comes from the renderer, and a save never changes relay state.
    setArtifact: db.transaction((id: string, postId: string, saved: boolean) => {
      const row = db.prepare<[string, string], { content: string }>(
        "SELECT content FROM posts WHERE room = ? AND id = ?",
      ).get(id, postId);
      if (!row || JSON.parse(row.content).kind !== "agent") return;
      if (saved) db.prepare("INSERT OR IGNORE INTO saved_replies(room, post) VALUES (?, ?)").run(id, postId);
      else db.prepare("DELETE FROM saved_replies WHERE room = ? AND post = ?").run(id, postId);
      return read(id);
    }),
    committed(id: string) {
      const row = find.get(id);
      return row?.info ? info(row) : undefined;
    },
    archive(id: string) {
      db.prepare("UPDATE rooms SET archived = 1 WHERE id = ?").run(id);
      return read(id);
    },
    remove: db.transaction((id: string) => {
      db.prepare("DELETE FROM saved_replies WHERE room = ?").run(id);
      db.prepare("DELETE FROM posts WHERE room = ?").run(id);
      db.prepare("INSERT OR REPLACE INTO rooms(id,info) VALUES (?,NULL)").run(id);
    }),
    close: () => db.close(),
  };
}
