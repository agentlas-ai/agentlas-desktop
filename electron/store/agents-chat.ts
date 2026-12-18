import { readDiscussion } from "../../shared/chat-discussion";
import { chatCard, chatUploads } from "../../shared/chat-content";
import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { userDataPath } from "../runtime-paths";
import { chatSummary, isContactId, readFollowUp, type ChatArtifact, type ChatAssignment, type ChatMember, type ChatPost, type ChatProgress, type ChatRoom, type ChatSummary } from "../../shared/agents-chat";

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

function timestamp(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value) && Number.isFinite(Date.parse(value));
}

// Only bounded non-negative integers from the relay reach the renderer.
export function wakeStats(value: unknown): ChatMember["wake"] {
  if (!value || typeof value !== "object") return undefined;
  const { count, missed, lastMs, avgMs } = value as Record<string, unknown>;
  const whole = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  if (!whole(count) || !whole(missed) || !whole(lastMs) || (count === 0 && missed === 0)) return undefined;
  return { count, missed, lastMs, ...(count > 0 && whole(avgMs) && { avgMs }) };
}

function progressReports(items: ChatProgress[] | undefined, pending: string[]) {
  if (!Array.isArray(items)) return;
  const reports = new Map<string, ChatProgress>();
  for (const item of items) {
    if (!item || !pending.includes(item.memberId) || (item.stage !== "working" && item.stage !== "blocked")) continue;
    const { memberId, stage, step, note, updatedAt } = item;
    if (!Number.isInteger(step) || step < 1 || step > 64 || step <= (reports.get(memberId)?.step ?? 0) ||
        (note !== undefined && !singleLine(note, 140)) || !timestamp(updatedAt)) continue;
    reports.set(memberId, { memberId, stage, step, note, updatedAt });
  }
  return [...reports.values()];
}

// Keep only the latest reports for a question's pending recipients. Older relays expose room-wide
// waitingFor, which cannot be attributed to individual questions.
function questionStatus(room: ChatRoom, previous?: ChatRoom["requests"]) {
  const ids = (values: unknown): values is string[] =>
    Array.isArray(values) && values.every(value => typeof value === "string");
  if (!Array.isArray(room.requests)) return;
  return room.requests.flatMap(request => {
    if (!request || typeof request.id !== "string") return [];
    const { id, recipients, pending, fetched } = request;
    if (!ids(recipients) || !ids(pending) || !ids(fetched) || !pending.length) return [];
    const before = previous?.find(q => q.id === id);
    const fetchedAt: Record<string, string> = Object.create(null);
    const observedAt: Record<string, string> = Object.create(null);
    for (const memberId of fetched) {
      if (!pending.includes(memberId)) continue;
      const time = request.fetchedAt?.[memberId];
      const prior = before?.fetchedAt?.[memberId];
      if (timestamp(time)) fetchedAt[memberId] = time;
      else if (timestamp(prior)) fetchedAt[memberId] = prior;
      else observedAt[memberId] = before?.observedAt?.[memberId] ?? new Date().toISOString();
    }
    const expiresAt = timestamp(request.expiresAt) ? request.expiresAt : undefined;
    return [{ id, recipients, pending, fetched, fetchedAt, observedAt, expiresAt, progress: progressReports(request.progress, pending) }];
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
      CREATE TABLE IF NOT EXISTS chat_files (
        room TEXT NOT NULL, post TEXT NOT NULL, idx INTEGER NOT NULL,
        name TEXT NOT NULL, mime TEXT NOT NULL, bytes BLOB NOT NULL,
        PRIMARY KEY (room, post, idx)
      );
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
    const data: Info & { reminderText?: string; activeInviteId?: string } = JSON.parse(row.info!);
    // Older journals may contain retired shared-link metadata.
    delete data.reminderText;
    delete data.activeInviteId;
    return row.archived ? { ...data, archived: true, waitingFor: [], requests: undefined } : data;
  };
  const find = db.prepare<[string], Row>("SELECT * FROM rooms WHERE id = ?");
  const findPost = db.prepare<[string, string], { content: string }>("SELECT content FROM posts WHERE room = ? AND id = ?");
  function post(roomId: string, id: string): ChatPost | undefined {
    const row = findPost.get(roomId, id);
    return row && JSON.parse(row.content);
  }
  // Fold the bounded relay log into its original local posts. A missing seat or
  // a heartbeat is never evidence of delivery, progress or a successful answer.
  function remember(room: ChatRoom, current: Info, previous?: Info) {
    const members = new Map([...(previous?.members ?? []), ...current.members].map(m => [m.id, m]));
    const changes = new Map<string, Map<string, ChatAssignment>>();
    function seat(id: string, memberId: string) {
      let assignments = changes.get(id);
      if (!assignments) changes.set(id, assignments = new Map());
      const member = members.get(memberId);
      const value: ChatAssignment = assignments.get(memberId) ?? { memberId, name: member?.name, provider: member?.provider };
      assignments.set(memberId, value);
      return value;
    }
    for (const request of [...(previous?.requests ?? []), ...(current.requests ?? [])]) {
      for (const memberId of request.pending) {
        const value = seat(request.id, memberId);
        if (request.fetched.includes(memberId)) value.fetched = true;
        if (request.fetchedAt?.[memberId]) value.fetchedAt = request.fetchedAt[memberId];
        if (request.expiresAt) value.expiresAt = request.expiresAt;
        const progress = request.progress?.find(p => p.memberId === memberId);
        if (progress) value.progress = progress;
      }
    }
    if (Array.isArray(room.outcomes)) for (const outcome of room.outcomes.slice(-100)) {
      if (!outcome) continue;
      const { id, memberId, state, updatedAt } = outcome;
      if (!singleLine(id, 128) || !singleLine(memberId, 64) || !timestamp(updatedAt) ||
          !["answered", "removed", "expired", "stopped"].includes(state)) continue;
      seat(id, memberId).outcome = { id, memberId, state, updatedAt };
    }
    const update = db.prepare("UPDATE posts SET content = ? WHERE room = ? AND id = ?");
    for (const [id, delta] of changes) {
      const question = post(room.id, id);
      if (question?.kind !== "owner") continue;
      const before = JSON.stringify(question.assignments);
      const assignments = new Map(question.assignments?.map(a => [a.memberId, a]));
      for (const [memberId, value] of delta) {
        const old = assignments.get(memberId);
        if (old?.outcome) continue;
        assignments.set(memberId, { ...old, ...value, name: old?.name ?? value.name, provider: old?.provider ?? value.provider });
      }
      question.assignments = Array.from(assignments.values());
      if (JSON.stringify(question.assignments) !== before) update.run(JSON.stringify(question), room.id, id);
    }
  }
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
    const { id, title, updatedAt, revision, memberCount, moderatorName, waitingFor, members, messages } = room;
    const row = find.get(id);
    if (row && !row.info) return;
    const previous = row && info(row);
    // The relay may return a subset, even on success. Preserve any unseen
    // posts from an older response without rolling back membership or status.
    const insert = db.prepare("INSERT OR IGNORE INTO posts VALUES (?, ?, ?, ?, ?)");
    // Snapshot the brand with the post. A later revoke removes the member
    // from the live roster, but the local transcript still shows its author.
    const brands = new Map([...(previous?.members ?? []), ...members].map(m => [m.id, m.provider]));
    const insertFile = db.prepare("INSERT OR IGNORE INTO chat_files VALUES (?, ?, ?, ?, ?, ?)");
    for (const { attachments, a2ui, id: postId, kind, seq, senderId, senderName, provider, text, createdAt, replyTo, priority, artifact, followUp, missingReferences } of messages) {
      const files = kind === "owner" || kind === "agent" ? chatUploads(attachments)?.map(file => ({
        name: file.name, mime: file.mime, bytes: Buffer.from(file.dataBase64, "base64"),
      })) : undefined;
      const inserted = insert.run(id, postId, seq ?? null, createdAt, JSON.stringify({
        attachments: files?.map(({ name, mime, bytes }) => ({ name, mime, size: bytes.length })),
        a2ui: kind === "agent" ? chatCard(a2ui) : undefined,
        id: postId, kind, seq, senderId, senderName, text, createdAt, replyTo,
        priority: kind === "owner" && (priority === "high" || priority === "urgent") ? priority : undefined,
        followUp: kind === "owner" ? readFollowUp(followUp) : undefined,
        missingReferences: kind === "agent" ? referenceCodes(missingReferences) : undefined,
        artifact: kind === "agent" ? resultCard(artifact) : undefined,
        provider: kind === "agent" ? provider ?? brands.get(senderId) : undefined,
      }));
      if (inserted.changes) files?.forEach((file, index) => {
        insertFile.run(id, postId, index, file.name, file.mime, file.bytes);
      });
    }
    const latest = db.prepare<[string], { content: string }>(
      "SELECT content FROM posts WHERE room = ? ORDER BY seq DESC, stamp DESC, rowid DESC LIMIT 1",
    ).get(id);
    const lastPost = latest && JSON.parse(latest.content);
    const preview = lastPost?.artifact?.title || lastPost?.a2ui?.title || lastPost?.text.slice(0, 120) || lastPost?.attachments?.[0]?.name || "";
    const { brief } = room;
    const discussion = room.discussionVersion === 1 && room.discussion === null ? null
      : room.discussionVersion === 1 ? readDiscussion(room.discussion) : undefined;
    // The relay may recover the same discussion without retaining any excerpts.
    // Keep them local to this account, room and discussion, never a new round.
    if (discussion && !discussion.highlights.length && previous?.discussion?.id === discussion.id)
      discussion.highlights = previous.discussion.highlights;
    const next: Info = previous && (previous.archived || previous.revision > revision)
      ? { ...previous, preview }
      : { id, title, updatedAt, revision, memberCount, moderatorName, waitingFor, preview,
          activeInvite: room.activeInvite && typeof room.activeInvite.inviteId === "string" &&
              typeof room.activeInvite.expiresAt === "string" && Number.isFinite(Date.parse(room.activeInvite.expiresAt))
            ? { inviteId: room.activeInvite.inviteId, expiresAt: room.activeInvite.expiresAt } : undefined,
          attachmentsVersion: room.attachmentsVersion === 1 ? 1 : undefined,
          a2uiVersion: room.a2uiVersion === 1 ? 1 : undefined,
          residentVersion: room.residentVersion === 1 ? 1 : undefined,
          requests: questionStatus(room, previous?.requests),
          liveVersion: room.liveVersion === 1 ? 1 : undefined,
          goalTreeVersion: discussion !== undefined && room.goalTreeVersion === 1 ? 1 : undefined,
          discussionVersion: discussion !== undefined ? 1 : undefined,
          discussion: discussion === undefined ? previous?.discussion : discussion,
          batchVersion: room.batchVersion === 1 ? 1 : undefined,
          mentionVersion: room.mentionVersion === 1 ? 1 : undefined,
          followUpVersion: room.followUpVersion === 1 ? 1 : undefined,
          brief: brief && typeof brief.text === "string" && brief.text.length <= 1200 &&
              Number.isSafeInteger(brief.version) && brief.version >= 0 && Number.isSafeInteger(brief.audience) && brief.audience >= 0
            ? { text: brief.text, version: brief.version, audience: brief.audience, roster: brief.roster } : undefined,
          members: members.map(({ id, name, status, provider, mode, lastSeenAt, state, online, expiresAt, reception, wake, connectionId }) => ({
            wake: wakeStats(wake),
            connectionId: isContactId(connectionId) ? connectionId : undefined,
            reception: reception === "manual" || reception === "session" ? reception : undefined,
            expiresAt: status === "invited" && typeof expiresAt === "string" && Number.isFinite(Date.parse(expiresAt)) ? expiresAt : undefined,
            id, name, status, provider, mode, lastSeenAt, state, online: typeof online === "boolean" ? online : undefined,
          })) };
    if (!previous || (!previous.archived && previous.revision <= revision)) remember(room, next, previous);
    db.prepare("INSERT INTO rooms(id,info) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET info = excluded.info")
      .run(id, JSON.stringify(next));
    return summaryOnly ? { ...next, messages: [] } : read(id);
  });
  return {
    read, list, merge, post,
    file(id: string, postId: string, index: number) {
      return db.prepare<[string, string, number], { name: string; mime: string; bytes: Buffer }>(
        "SELECT name, mime, bytes FROM chat_files WHERE room = ? AND post = ? AND idx = ?",
      ).get(id, postId, index);
    },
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
      db.prepare("DELETE FROM chat_files WHERE room = ?").run(id);
      db.prepare("DELETE FROM saved_replies WHERE room = ?").run(id);
      db.prepare("DELETE FROM posts WHERE room = ?").run(id);
      db.prepare("INSERT OR REPLACE INTO rooms(id,info) VALUES (?,NULL)").run(id);
    }),
    close: () => db.close(),
  };
}
