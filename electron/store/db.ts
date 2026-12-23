// 로컬 영구 저장 — userData/agentlas.sqlite.
// PRD 6.1: better-sqlite3, 동기 API라 IPC 핸들러에서 그대로 호출 가능.
// 채팅 로그는 기본 로컬 — 클라우드 백업은 사용자 명시 토글에만 (PRD 6.3).
//
// 스키마 버전 관리: user_version pragma로 마이그레이션. M0 → projects/chats 도입 시 chat_messages 재구성.
import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isPackagedRuntime, userDataPath } from "../runtime-paths";
import { sqliteOpenPath, storePathLimit, storePathLimitError } from "./sqlite-open-path";
import { MAX_AUTOMATION_ACTIVE_TOOL_STALL_MS } from "../automation-watchdog";
import { materializeTeamMemberCells, type MaterializableFirmNode } from "./team-member-cells";
import { reconcileTaskParticipantsFromRunEventsInDb } from "./task-participant-projection";
import { repairDisprovedSeatFailuresInDb } from "./seat-failure-evidence";
import { retireGoalContinuationAutomationsInDb } from "./goal-continuation-rows";
import { currentUiLocale } from "../ui-locale";
import { pruneLegacyDatabaseBackups } from "./backup-retention";
import { currentProcessStartedAt, migrationLockOwnerState, windowsProcessStartedAt, type MigrationLockOwnerRecord } from "./migration-lock-owner";
import { sameMigrationBackupFile, sameMigrationBackupSource, type MigrationBackupFingerprint } from "./migration-backup-identity";
import { createOneDomainEventIndexes } from "./one-domain-event-indexes";
import { createAgentContextSchema } from "./agent-context";
import { createAgentStrategySchema } from "./agent-strategy-schema";
import { createRoomDiscussionSchema } from "./room-discussion-schema";
import { GRAPH_CHECKPOINT_SCHEMA, PREVIOUS_GRAPH_CHECKPOINT_SCHEMA, sha256Value } from "../../shared/graph-execution-digest";
import { tagSurfacePackChatsInDb } from "./surface-conversation-schema";
import { createChatRuntimeSelectionTicketSchema } from "./chat-runtime-selection-ticket";
import { createFollowupCustodySchema } from "./followup-custody-schema";
import { createChatFileMessageBindings } from "./chat-file-message-bindings";
import { createGeneratedVideoReceiptSchema } from "../invocation/generated-video-receipt-schema";
import { settleDeadHostTriggerEvent } from "./unconfirmed-occurrence";
import { purgeRetiredToolchainDetector } from "./retired-toolchain-detector";
import { adoptOrgMemberNamesAsAliases, alignGroupRoomNamesWithChats } from "./r3-identity-migration";

// Picks the Korean or English human-readable string for the current UI locale.
const L = (ko: string, en: string): string => (currentUiLocale() === "ko" ? ko : en);

let _db: Database.Database | null = null;
let _postContinuityRepairsDeferred = false;
let _openedStoreMigrationRole: StoreMigrationRole | null = null;

const SCHEMA_VERSION = 143;

/**
 * The schema version this binary's migration ladder produces.
 *
 * Exported because `agentlas.sqlite` is a shared, lock-free multi-writer file and
 * a follower process must be able to *check* the version without being allowed
 * to *raise* it. See `STORE_MIGRATION_AUTHORITY` below.
 */
export const STORE_SCHEMA_VERSION = SCHEMA_VERSION;

/**
 * The oldest store schema this binary upgrades. Owner decision 2026-12-04: the ladder keeps the stores of every public Desktop release of
 * the last 60 days. The oldest of them is 1.2.58 (published 2026-10-05 on agentlas-ai/agentlas-desktop-releases, commit 10c6008be), whose
 * ladder stopped at v127. A store below it is moved aside unchanged and a new one starts (setStoreAsideBelowFloor); a new store is built
 * from FLOOR_SCHEMA and then walks the steps above v127 like any v127 store.
 */
const STORE_FLOOR_VERSION = 127;

/** The meta row that carries "a store was moved aside" from initStore to the owner's notice (takeStoreSetAsideNotice). */
const STORE_SET_ASIDE_META_KEY = "store-set-aside";
let _storeSetAside: { file: string; version: number } | null = null;

/**
 * Moves a store older than STORE_FLOOR_VERSION (or one with tables but no version) aside, unchanged, with its -wal/-shm/-journal, to
 * `<name>.below-floor-<local date>` in the same folder, never over an existing file. True when it moved one. The version is read through
 * a read-only connection, which neither checkpoints the WAL nor deletes it on close, so the moved files keep their bytes. Runs only on the
 * migration owner, under the migration lock, before the store handle is opened. Windows refuses to rename a file another process holds
 * open: what already moved is put back and the start stops with a code, so the store is never left half moved.
 */
function setStoreAsideBelowFloor(dbPath: string): boolean {
  if (dbPath === ":memory:" || dbPath.startsWith("file:") || !fs.existsSync(dbPath)) return false;
  const read = (readonly: boolean): { version: number; empty: boolean } => {
    const probe = new Database(sqliteOpenPath(dbPath), { readonly, fileMustExist: true, timeout: STORE_BUSY_TIMEOUT_MS });
    try {
      const version = Number(probe.pragma("user_version", { simple: true })) || 0;
      return { version, empty: !probe.prepare("SELECT 1 FROM sqlite_master LIMIT 1").get() };
    } finally { probe.close(); }
  };
  // A rollback journal left by a crash can only be undone by a writable connection; that recovery is SQLite's own.
  let found: { version: number; empty: boolean };
  try { found = read(true); } catch { found = read(false); }
  if (found.version >= STORE_FLOOR_VERSION || (found.version === 0 && found.empty)) return false;
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const suffixes = ["", "-wal", "-shm", "-journal"];
  let aside = `${dbPath}.below-floor-${date}`;
  for (let n = 2; suffixes.some((suffix) => fs.existsSync(`${aside}${suffix}`)); n += 1) aside = `${dbPath}.below-floor-${date}-${n}`;
  const moved: string[] = [];
  try {
    for (const suffix of suffixes) {
      if (!fs.existsSync(`${dbPath}${suffix}`)) continue;
      fs.renameSync(`${dbPath}${suffix}`, `${aside}${suffix}`);
      moved.push(suffix);
    }
  } catch (error) {
    for (const suffix of moved.reverse()) {
      try { fs.renameSync(`${aside}${suffix}`, `${dbPath}${suffix}`); } catch { /* named in the error below */ }
    }
    const code = error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code) : "error";
    throw Object.assign(new Error(`store_below_floor_busy: ${path.basename(dbPath)} (schema v${found.version}) is older than v${STORE_FLOOR_VERSION} `
      + `and could not be moved aside (${code}). Close every Agentlas process and retry.`, { cause: error }), { code: "store_below_floor_busy" });
  }
  _storeSetAside = { file: aside, version: found.version };
  console.warn(`[store] schema v${found.version} is below v${STORE_FLOOR_VERSION}: moved to ${path.basename(aside)}; a new store starts`);
  return true;
}

/**
 * The one-time owner notice for a store that was moved aside: returns its text and removes the record, so the next start says nothing.
 * Null when there is none. Main shows it as an OS notification right after the store opens.
 */
export function takeStoreSetAsideNotice(): { title: string; body: string } | null {
  const db = getDb();
  const row = db.prepare("SELECT value FROM meta WHERE key = ?").get(STORE_SET_ASIDE_META_KEY) as { value: string } | undefined;
  if (!row) return null;
  db.prepare("DELETE FROM meta WHERE key = ?").run(STORE_SET_ASIDE_META_KEY);
  let name = "";
  try { name = path.basename(String((JSON.parse(row.value) as { file?: unknown }).file ?? "")); } catch { /* the notice still goes out */ }
  return {
    title: "Agentlas",
    body: L(
      `저장된 데이터가 업그레이드할 수 없을 만큼 오래된 버전이라 새로 시작했습니다. 이전 데이터는 지우지 않고 Agentlas 데이터 폴더의 ${name} 파일로 남겨 두었습니다.`,
      `Your saved data was from a version too old to upgrade, so Agentlas started fresh. The old data was kept, not deleted: ${name} in the Agentlas data folder.`,
    ),
  };
}

/**
 * ★단일 마이그레이션 권위 (Phase 0, docs/DAEMON-ARCHITECTURE-DESIGN-2026-08-18.md §2/§6).
 *
 * `~/Library/Application Support/Agentlas/agentlas.sqlite` has two products opening
 * it: this core (Desktop, and the compiled core the terminal vendors) and the
 * terminal's own light driver (`engine/core/db.cjs`). Until now BOTH could run this
 * ladder against the same file — the terminal's `desktop-core.cjs` shim reports
 * `isPackaged: true`, which by design defeats the dev sandbox guard in
 * `resolveStorePath()`. Two processes interleaving 97 steps of unwrapped DDL is
 * exactly how `run_events` + 4 indexes were corrupted (see the comment above
 * `resolveStorePath`).
 *
 * The rule is now explicit, not accidental:
 *
 *   owner    — may run the ladder and may write `user_version`. The Desktop app
 *              (and any process a human deliberately marks as the owner).
 *   follower — never runs a ladder step, never writes `user_version`. If the file
 *              is older than this binary it REFUSES with an actionable message
 *              instead of migrating or (as before) silently proceeding.
 *
 * Why "follower refuses" instead of "whoever gets there first migrates": absence of
 * the Desktop app is not observable race-free — Desktop can launch in the middle of
 * a terminal-run ladder. Guessing wrong costs a corrupt 117 MB store; refusing costs
 * one launch of the Desktop app. A refusal is recoverable, corruption is not.
 *
 * Escape hatch for a machine that genuinely has no Desktop app: the operator sets
 * `AGENTLAS_STORE_MIGRATION_ROLE=owner` deliberately, with Desktop closed. Explicit
 * beats accidental.
 */
export type StoreMigrationRole = "owner" | "follower";

function resolveMigrationRole(options: StoreInitOptions): StoreMigrationRole {
  if (options.migrationRole) return options.migrationRole;
  const fromEnv = process.env.AGENTLAS_STORE_MIGRATION_ROLE?.trim().toLowerCase();
  if (fromEnv === "follower") return "follower";
  if (fromEnv === "owner") return "owner";
  return "owner";
}

/**
 * Honest, actionable refusal. Names both versions, the file, and the two ways out.
 * Never mutate on this path — the caller is by definition not the migration owner.
 */
export function storeSchemaRefusalMessage(found: number, dbPath: string): string {
  return [
    `Agentlas store schema is v${found}, but this process needs v${SCHEMA_VERSION}.`,
    `Store: ${dbPath}`,
    "This process is not the migration owner, so it will not upgrade the shared database.",
    "Launch (or update) the Agentlas Desktop app once — it owns the migration ladder — then retry.",
    "If this machine has no Desktop app, close every Agentlas process and re-run with AGENTLAS_STORE_MIGRATION_ROLE=owner exactly once.",
  ].join("\n");
}

/**
 * Shared lock wait for `agentlas.sqlite`, in milliseconds.
 *
 * Every process that opens the store (Desktop, the background service) uses this one value.
 * Mismatched waits made the *Desktop* the first to give up with SQLITE_BUSY even when
 * another process was the slow writer — an asymmetry that made the same contention look
 * like a Desktop-only bug. Aligned upward to 15s because no long-running work holds
 * a transaction on this file (the longest writer is the migration ladder itself), so
 * 15s is a ceiling that is essentially never reached rather than added latency.
 */
const STORE_BUSY_TIMEOUT_MS = 15_000;
const STORE_MIGRATION_LOCK_WAIT_MS = 30_000;
const STORE_MIGRATION_LOCK_POLL_MS = 25;

function sleepSynchronously(milliseconds: number): void {
  const signal = new Int32Array(new SharedArrayBuffer(4));
  Atomics.wait(signal, 0, 0, milliseconds);
}

function storeMigrationOwnerAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return Boolean(error && typeof error === "object" && "code" in error && error.code === "EPERM");
  }
}

/**
 * Serialize the owner-side WAL conversion and migration ladder before opening
 * the SQLite handle. SQLite's busy handler cannot make two deferred migration
 * transactions safe: both readers can hold a snapshot that the other writer
 * needs to invalidate, so one is rejected immediately to avoid deadlock.
 *
 * The lock is an intentionally narrow boot lease. It is released as soon as
 * initStore finishes; ordinary Desktop/terminal writes continue to use the
 * SQLite busy timeout. A dead owner can be reclaimed, while a live or unknown
 * owner is never removed merely because startup is slow.
 */
function acquireStoreMigrationLock(dbPath: string): () => void {
  if (dbPath === ":memory:" || dbPath.startsWith("file:")) return () => {};
  const lockPath = `${dbPath}.migration.lock`;
  const startedAt = Date.now();
  const owner = JSON.stringify({ pid: process.pid, acquiredAt: new Date().toISOString(), nonce: randomUUID(),
    processStartedAt: currentProcessStartedAt() });
  // Windows: one start-time lookup per pid while waiting (migration-lock-owner.ts).
  const startTimes = new Map<number, number | null>();
  const ownerStartedAt = (pid: number): number | null => {
    if (!startTimes.has(pid)) startTimes.set(pid, windowsProcessStartedAt(pid));
    return startTimes.get(pid) ?? null;
  };

  while (Date.now() - startedAt < STORE_MIGRATION_LOCK_WAIT_MS) {
    try {
      const handle = fs.openSync(lockPath, "wx", 0o600);
      try {
        fs.writeSync(handle, owner, 0, "utf8");
        fs.fsyncSync(handle);
      } catch (error) {
        try { fs.closeSync(handle); } catch { /* best effort */ }
        try { fs.rmSync(lockPath, { force: true }); } catch { /* best effort */ }
        throw error;
      }
      let released = false;
      return () => {
        if (released) return;
        released = true;
        try { fs.closeSync(handle); } catch { /* best effort */ }
        try { fs.rmSync(lockPath, { force: true }); } catch { /* best effort */ }
      };
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error
        ? String((error as { code?: unknown }).code ?? "")
        : "";
      if (code !== "EEXIST") throw error;

      let ownerPid: number | null = null;
      let ownerRecord: MigrationLockOwnerRecord = {};
      try {
        const parsed = JSON.parse(fs.readFileSync(lockPath, "utf8")) as MigrationLockOwnerRecord;
        ownerRecord = parsed && typeof parsed === "object" ? parsed : {};
        if (Number.isSafeInteger(parsed.pid) && Number(parsed.pid) > 1) ownerPid = Number(parsed.pid);
      } catch {
        // A process can die between creating the lock and writing its owner.
        // Keep an unreadable, recent lock until the initializer has had time
        // to finish; an old one is reclaimed below.
      }
      let mtimeMs = 0;
      try { mtimeMs = fs.statSync(lockPath).mtimeMs; } catch { continue; }
      // A pid Windows already gave to another process counts as dead (pid reuse after a crash, fs.md #10).
      const ownerIsDead = ownerPid !== null && migrationLockOwnerState(ownerRecord, {
        platform: process.platform, alive: storeMigrationOwnerAlive, startedAt: ownerStartedAt,
      }) !== "alive";
      const ownerUnknownAndStale = ownerPid === null && Date.now() - mtimeMs >= STORE_MIGRATION_LOCK_WAIT_MS;
      if (ownerIsDead || ownerUnknownAndStale) {
        try { fs.rmSync(lockPath, { force: true }); } catch { /* another opener may have reclaimed it */ }
        continue;
      }
      sleepSynchronously(STORE_MIGRATION_LOCK_POLL_MS);
    }
  }

  throw new Error(
    `store_migration_lock_timeout: another Agentlas process is still upgrading ${path.basename(dbPath)}. `
    + "Close the other Agentlas process and retry.",
  );
}

function hardenStoreFile(file: string): void {
  if (process.platform === "win32" || !fs.existsSync(file)) return;
  const stat = fs.lstatSync(file);
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new Error(`Agentlas store path must be a regular private file: ${path.basename(file)}`);
  }
  fs.chmodSync(file, 0o600);
  if ((fs.statSync(file).mode & 0o077) !== 0) {
    throw new Error(`Agentlas could not make ${path.basename(file)} private.`);
  }
}

function preparePrivateStorePath(dbPath: string): void {
  if (process.platform === "win32" || dbPath === ":memory:" || dbPath.startsWith("file:")) return;
  const parent = path.dirname(dbPath);
  fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
  if (!fs.existsSync(dbPath)) {
    const descriptor = fs.openSync(dbPath, "wx", 0o600);
    fs.closeSync(descriptor);
  }
  hardenStoreFile(dbPath);
}

function hardenStoreSidecars(dbPath: string): void {
  if (dbPath === ":memory:" || dbPath.startsWith("file:")) return;
  hardenStoreFile(dbPath);
  hardenStoreFile(`${dbPath}-wal`);
  hardenStoreFile(`${dbPath}-shm`);
}

// The scheduler checks an active tool every 30s and then gives a cancelled
// runner 10s to settle. Two extra minutes keep recovery safely outside both
// boundaries while still repairing abandoned rows on the next periodic tick.
export const AUTOMATION_RUN_STALE_AFTER_MS =
  MAX_AUTOMATION_ACTIVE_TOOL_STALL_MS + 2 * 60 * 1000;

type SchemaColumn = {
  name: string;
  type: string;
  notnull: number;
  dflt_value: unknown;
  pk: number;
};

function quoteSqlIdentifier(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function schemaColumns(db: Database.Database, table: string): SchemaColumn[] {
  return db.prepare(`PRAGMA table_info(${quoteSqlIdentifier(table)})`).all() as SchemaColumn[];
}

/**
 * PRD §5.26 — 예전에는 다섯 개의 `ALTER TABLE … ADD COLUMN` 이 **매 기동마다 다시 돌고**
 * 모든 실패를 삼켰다(정상 경로에서도 예외가 나고, 진짜 문제도 같은 자리에서 조용히 사라졌다).
 * 칸이 있는지 먼저 보고, 없을 때만 더한다. 그리고 "이미 있다" 외의 실패는 삼키지 않는다.
 */
function addColumnIfMissing(db: Database.Database, table: string, column: string, ddl: string): void {
  if (!tableExists(db, table)) return;
  if (schemaColumns(db, table).some((entry) => entry.name === column)) return;
  try {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  } catch (error) {
    // 경합으로 다른 프로세스가 먼저 더했을 수 있다. 그 외의 실패는 올린다.
    if (!/duplicate column name/i.test(String((error as Error).message))) throw error;
  }
}

function tableExists(db: Database.Database, table: string): boolean {
  return Boolean(
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1").get(table),
  );
}

/**
 * v135: `long_runs.pause_reason` has to accept every value of shared/long-run.ts LONG_RUN_PAUSE_REASONS. v107 created the
 * CHECK without 'agent_paused' — the reason a Science loop paused by its agent/controller is projected with — so that UPDATE
 * failed the CHECK, the projection transaction rolled back and the common ledger kept showing the paused loop as running.
 * SQLite cannot alter a CHECK: the table is rebuilt from its own stored definition (columns later steps added are carried as
 * they are, never listed by hand) with foreign keys off, the way the v102 chats rebuild does. All-or-nothing in one
 * transaction; rows, indexes and child references are verified before it commits. Runs only on the migration owner.
 */
export function widenLongRunPauseReasonCheck(db: Database.Database): "rebuilt" | "current" | "absent" | "unrecognized" {
  const stored = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'long_runs'").get() as { sql: string | null } | undefined;
  if (!stored?.sql) return "absent";
  const list = /(pause_reason\s+IN\s*\()([^)]*)(\))/i.exec(stored.sql);
  // An unfamiliar definition is left as it is (a rebuild from text we cannot read could drop a rule); the cause stays typed.
  if (!list) return "unrecognized";
  const values = [...list[2]!.matchAll(/'([^']*)'/g)].map((match) => match[1]!);
  if (values.includes("agent_paused")) return "current";
  const widened = values.flatMap((value) => (value === "user" ? [value, "agent_paused"] : [value]));
  if (!widened.includes("agent_paused")) widened.push("agent_paused");
  const definition = stored.sql
    .replace(list[0]!, `${list[1]}${widened.map((value) => `'${value}'`).join(",")}${list[3]}`)
    .replace(/^(\s*CREATE\s+TABLE\s+)"?long_runs"?/i, "$1long_runs_v135");
  if (!/^\s*CREATE\s+TABLE\s+long_runs_v135\b/i.test(definition)) return "unrecognized";

  const columns = schemaColumns(db, "long_runs").map((column) => quoteSqlIdentifier(column.name)).join(", ");
  const dependents = ["long_runs", ...(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'long_runs'")
    .all() as Array<{ name: string }>).map((row) => row.name).filter((name) => {
    // A virtual table whose module is not loaded cannot be inspected and cannot reference long_runs.
    try {
      return (db.prepare(`PRAGMA foreign_key_list(${quoteSqlIdentifier(name)})`).all() as Array<{ table: string }>)
        .some((reference) => reference.table.toLowerCase() === "long_runs");
    } catch { return false; }
  })];
  const violations = (): Set<string> => new Set(dependents.flatMap((name) =>
    (db.prepare(`PRAGMA foreign_key_check(${quoteSqlIdentifier(name)})`).all() as Array<{ table: string; rowid: number | null; parent: string; fkid: number }>)
      .map((row) => `${row.table}:${row.rowid ?? "null"}:${row.parent}:${row.fkid}`)));

  // With foreign keys on, DROP TABLE deletes the parent's rows first and cascades into every child table. The pragma is a
  // no-op inside a transaction, so refuse to go on rather than risk that.
  db.pragma("foreign_keys = OFF");
  try {
    if (Number(db.pragma("foreign_keys", { simple: true })) !== 0) throw new Error("long_runs_rebuild_needs_foreign_keys_off");
    db.transaction(() => {
      const dependentsBefore = violations();
      const owned = (kind: "index" | "trigger") => (db.prepare(
        "SELECT sql FROM sqlite_master WHERE type = ? AND tbl_name = 'long_runs' AND sql IS NOT NULL").all(kind) as Array<{ sql: string }>).map((row) => row.sql);
      const indexes = owned("index");
      const triggers = owned("trigger");
      db.exec("DROP TABLE IF EXISTS long_runs_v135");
      db.exec(definition);
      // rowid is carried too: row order and the integrity check's row keys stay what they were.
      db.exec(`INSERT INTO long_runs_v135 (rowid, ${columns}) SELECT rowid, ${columns} FROM long_runs`);
      const before = (db.prepare("SELECT COUNT(*) AS n FROM long_runs").get() as { n: number }).n;
      const after = (db.prepare("SELECT COUNT(*) AS n FROM long_runs_v135").get() as { n: number }).n;
      if (before !== after) throw new Error(`v135 long_runs rebuild lost rows: ${before} -> ${after}`);
      db.exec("DROP TABLE long_runs");
      db.exec("ALTER TABLE long_runs_v135 RENAME TO long_runs");
      for (const sql of indexes) db.exec(sql.replace(/^CREATE (UNIQUE )?INDEX /i, (head) => `${head}IF NOT EXISTS `));
      for (const sql of triggers) db.exec(sql.replace(/^CREATE TRIGGER /i, "CREATE TRIGGER IF NOT EXISTS "));
      const introduced = [...violations()].filter((key) => !dependentsBefore.has(key));
      if (introduced.length > 0) throw new Error(`v135 long_runs rebuild introduced ${introduced.length} integrity violation(s): ${introduced.slice(0, 5).join(", ")}`);
    }).immediate();
  } finally {
    db.pragma("foreign_keys = ON");
  }
  return "rebuilt";
}

/**
 * Read the persisted agent-route source map (userData/agent-routes.json) without
 * importing the routes module — the migration must stay self-contained and must
 * not pull the full agent registry into the schema-bootstrap path. A missing or
 * unreadable file means "no cloud/hub provenance recorded" → treated as local.
 */
function readAgentRouteSourcesForMigration(): Map<string, string> {
  const out = new Map<string, string>();
  try {
    const file = userDataPath("agent-routes.json");
    const raw = fs.readFileSync(file, "utf8");
    const parsed = JSON.parse(raw) as Record<string, { source?: unknown }>;
    if (parsed && typeof parsed === "object") {
      for (const [agentId, route] of Object.entries(parsed)) {
        const source = route && typeof route === "object" ? (route as { source?: unknown }).source : undefined;
        if (typeof source === "string") out.set(agentId, source);
      }
    }
  } catch {
    // No routes file (fresh install / test fixture) → every firm is local-owned.
  }
  return out;
}

/**
 * Reconcile durable member cells for every locally owned team.
 *
 * v75 originally ran this only during one schema transition. That left every
 * team imported after the transition with display-only children. The writer
 * now materializes members transactionally, and this boot projection repairs
 * rows produced by older binaries or interrupted restores. Hub-borrowed teams
 * remain excluded because their workers need Hub asset/release identities, not
 * locally minted installed-agent ownership.
 */
function reconcileLocalTeamMemberCells(db: Database.Database): void {
  if (!tableExists(db, "firms") || !tableExists(db, "installed_agents")) return;
  const agentColumns = new Set(schemaColumns(db, "installed_agents").map((column) => column.name));
  if (!agentColumns.has("parent_team_id")) return;

  const routeSources = readAgentRouteSourcesForMigration();
  const isBorrowedCeo = (ceoAgentId: string): boolean => {
    const source = routeSources.get(ceoAgentId);
    return source === "hub" || source === "agent-cloud";
  };

  const firms = db
    .prepare("SELECT id, slug, ceo_agent_id, org_chart_json, installed_at FROM firms")
    .all() as Array<{
      id: string;
      slug: string;
      ceo_agent_id: string;
      org_chart_json: string;
      installed_at: string;
    }>;
  if (firms.length === 0) return;

  const updateFirmChart = db.prepare("UPDATE firms SET org_chart_json = ? WHERE id = ?");

  for (const firm of firms) {
    if (isBorrowedCeo(firm.ceo_agent_id)) continue;

    let chart: MaterializableFirmNode[];
    try {
      const parsed = JSON.parse(firm.org_chart_json);
      if (!Array.isArray(parsed)) continue;
      chart = parsed as MaterializableFirmNode[];
    } catch {
      continue;
    }

    const repaired = materializeTeamMemberCells(db, {
      firmId: firm.id,
      firmSlug: firm.slug,
      ceoAgentId: firm.ceo_agent_id,
      installedAt: firm.installed_at,
      orgChart: chart,
      preserveLegacySlugIds: true,
    });
    const serialized = JSON.stringify(repaired);
    if (serialized !== firm.org_chart_json) updateFirmChart.run(serialized, firm.id);
  }
}

type RecoverableAutomationRunRow = {
  id: string;
  automation_id: string;
  started_at: string | null;
  last_activity_at: string | null;
  node_states_json: string | null;
  occurrence_id: string | null;
  graph_digest: string | null;
  checkpoint_json: string | null;
  claimed_at: string | null;
  lease_owner: string | null;
  latest_run_event_at: string | null;
  latest_failure_event_at: string | null;
};

type RecoverableTriggerEventRow = {
  id: string;
  run_outcome: string | null;
};

function failRunningWorkflowNodes(raw: string | null): string | null {
  if (!raw) return raw;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return raw;
    let changed = false;
    for (const [nodeId, state] of Object.entries(parsed)) {
      if (state === "running") {
        parsed[nodeId] = "failed";
        changed = true;
      }
    }
    return changed ? JSON.stringify(parsed) : raw;
  } catch {
    return raw;
  }
}

const AUTOMATION_RECOVERY_LEASE_TTL_MS = 15 * 60 * 1000;

function trustedRecoveryPid(owner: string | null): number | null {
  const match = owner?.match(/^([1-9][0-9]*):(gui|headless)$/);
  if (!match) return null;
  const pid = Number(match[1]);
  return Number.isSafeInteger(pid) && pid <= 2_147_483_647 ? pid : null;
}

function recoveryProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return Boolean(error && typeof error === "object" && "code" in error && error.code === "EPERM");
  }
}

function finiteTimestamp(value: string | null): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function recoveryOwnerActive(row: RecoverableAutomationRunRow, nowMs: number): boolean {
  const claimedAt = finiteTimestamp(row.claimed_at);
  if (claimedAt == null) return false;
  const age = nowMs - claimedAt;
  if (age <= AUTOMATION_RECOVERY_LEASE_TTL_MS) return true;
  const pid = trustedRecoveryPid(row.lease_owner);
  return pid != null && age <= AUTOMATION_RUN_STALE_AFTER_MS && recoveryProcessAlive(pid);
}

function recoveryOwnerProvenDead(row: RecoverableAutomationRunRow): boolean {
  const pid = trustedRecoveryPid(row.lease_owner);
  return pid != null && !recoveryProcessAlive(pid);
}

function rowHasFreshActivity(row: RecoverableAutomationRunRow, cutoffMs: number): boolean {
  const times = [
    row.last_activity_at,
    row.started_at,
    row.latest_run_event_at,
    row.latest_failure_event_at,
  ].map(finiteTimestamp).filter((value): value is number => value != null);
  return times.length > 0 && Math.max(...times) > cutoffMs;
}

// A sealed checkpoint is recognised by the graph runner's own schema strings (shared/graph-execution-digest.ts): the
// current one and the previous one it still resumes. A literal copy here once named only the previous schema, so no
// checkpoint the runner writes now was ever replay-safe and every recoverable event was parked for the owner.
function sealedRecoveryCheckpointIsReplaySafe(row: RecoverableAutomationRunRow): boolean {
  if (!row.checkpoint_json || !row.occurrence_id || !row.graph_digest) return false;
  try {
    const checkpoint = JSON.parse(row.checkpoint_json) as Record<string, unknown>;
    if (
      !checkpoint || typeof checkpoint !== "object" || Array.isArray(checkpoint) ||
      (checkpoint.schemaVersion !== GRAPH_CHECKPOINT_SCHEMA && checkpoint.schemaVersion !== PREVIOUS_GRAPH_CHECKPOINT_SCHEMA) ||
      checkpoint.occurrenceId !== row.occurrence_id || checkpoint.graphDigest !== row.graph_digest ||
      !Array.isArray(checkpoint.ambiguousNodeIds) || !Array.isArray(checkpoint.inFlightNodeIds) ||
      checkpoint.ambiguousNodeIds.some((id) => typeof id !== "string") ||
      checkpoint.inFlightNodeIds.some((id) => typeof id !== "string") ||
      typeof checkpoint.checkpointDigest !== "string" ||
      !/^sha256:[0-9a-f]{64}$/.test(checkpoint.checkpointDigest)
    ) return false;
    const payload = { ...checkpoint };
    delete payload.checkpointDigest;
    return sha256Value(payload) === checkpoint.checkpointDigest &&
      checkpoint.ambiguousNodeIds.length === 0 && checkpoint.inFlightNodeIds.length === 0;
  } catch {
    return false;
  }
}

export const AUTOMATION_RUN_INTERRUPTED_SCHEMA = "agentlas.automation-run-interrupted.v1";

/** Host facts only: whose process held the run, whether it is proven gone, and what was in flight. */
function interruptedRunPayload(row: RecoverableAutomationRunRow): Record<string, unknown> {
  let inFlightNodeIds: string[] = [];
  try {
    const checkpoint = row.checkpoint_json ? JSON.parse(row.checkpoint_json) as { inFlightNodeIds?: unknown } : null;
    if (Array.isArray(checkpoint?.inFlightNodeIds)) {
      inFlightNodeIds = checkpoint.inFlightNodeIds.filter((id): id is string => typeof id === "string" && id.length <= 512).sort();
    }
  } catch { /* a malformed checkpoint still records the interruption; the resume re-reads its own checkpoint */ }
  const hostPid = trustedRecoveryPid(row.lease_owner);
  return {
    schemaVersion: AUTOMATION_RUN_INTERRUPTED_SCHEMA,
    reasonCode: recoveryOwnerProvenDead(row) ? "automation_host_died" : "automation_host_unresponsive",
    hostPid,
    occurrenceId: row.occurrence_id,
    inFlightNodeIds,
  };
}

function recoverStaleAutomationRunsInDb(db: Database.Database, now: Date): number {
  if (!tableExists(db, "automation_runs") || !tableExists(db, "automations")) return 0;
  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) throw new Error("automation_recovery_time_invalid");
  const cutoffMs = nowMs - AUTOMATION_RUN_STALE_AFTER_MS;
  const hasRunEvents = tableExists(db, "run_events");
  const hasFailureEvents = tableExists(db, "failure_events");
  const hasTriggerEvents = tableExists(db, "automation_trigger_events");

  const candidateSql = `SELECT r.id, r.automation_id, r.started_at, r.last_activity_at,
              r.node_states_json, r.occurrence_id, r.graph_digest, r.checkpoint_json,
              a.claimed_at, a.lease_owner,
              ${hasRunEvents ? "(SELECT MAX(e.ts) FROM run_events e WHERE e.run_id = r.id)" : "NULL"} AS latest_run_event_at,
              ${hasFailureEvents ? "(SELECT MAX(f.ts) FROM failure_events f WHERE f.run_id = r.id)" : "NULL"} AS latest_failure_event_at
       FROM automation_runs r
       JOIN automations a ON a.id = r.automation_id
       WHERE r.status = 'running'`;
  const isStale = (candidate: RecoverableAutomationRunRow): boolean =>
    recoveryOwnerProvenDead(candidate)
    || (!rowHasFreshActivity(candidate, cutoffMs) && !recoveryOwnerActive(candidate, nowMs));

  // Read-only precheck (WAL readers never wait on a writer). The IMMEDIATE transaction below takes the database write lock, and it
  // ran every scheduler minute even when there was nothing to close or delete: 64 "store busy" skips in a week against the background
  // service and the terminal engine, and a needless writer lock on every one of the other minutes. Work found here is read again and
  // done inside the transaction exactly as before, so a peer that changes a row in between is still handled by the CAS below.
  const hasOrphans = db.prepare(`SELECT EXISTS (SELECT 1 FROM automation_runs
      WHERE automation_id IS NULL OR NOT EXISTS (SELECT 1 FROM automations a WHERE a.id = automation_runs.automation_id))
    OR EXISTS (SELECT 1 FROM run_history
      WHERE automation_id IS NULL OR NOT EXISTS (SELECT 1 FROM automations a WHERE a.id = run_history.automation_id))`)
    .pluck().get() === 1;
  if (!hasOrphans && !(db.prepare(candidateSql).all() as RecoverableAutomationRunRow[]).some(isStale)) return 0;

  const recover = db.transaction(() => {
    // Guarded inserts prevent this in the normal path, but a peer running an
    // older binary may still commit a child just after parent deletion.
    db.exec(`
      DELETE FROM automation_runs
      WHERE automation_id IS NULL
         OR NOT EXISTS (SELECT 1 FROM automations a WHERE a.id = automation_runs.automation_id);
      DELETE FROM run_history
      WHERE automation_id IS NULL
         OR NOT EXISTS (SELECT 1 FROM automations a WHERE a.id = run_history.automation_id);
    `);
    const candidates = db.prepare(candidateSql).all() as RecoverableAutomationRunRow[];
    const staleCandidates = candidates.filter(isStale);
    if (staleCandidates.length === 0) return 0;

    // The IMMEDIATE transaction already prevents a peer writer from entering
    // between the scan and this update. Keep an explicit snapshot CAS as well:
    // it makes that safety property local to the mutation and prevents a future
    // refactor (or a same-transaction recovery hook) from overwriting a newly
    // renewed lease, heartbeat, checkpoint, or run/failure event.
    const update = db.prepare(
      `UPDATE automation_runs
       SET status = 'error', node_states_json = ?, last_activity_at = ?
       WHERE id = ? AND automation_id = ? AND status = 'running'
         AND started_at IS ?
         AND last_activity_at IS ?
         AND node_states_json IS ?
         AND occurrence_id IS ?
         AND graph_digest IS ?
         AND checkpoint_json IS ?
         AND EXISTS (
           SELECT 1 FROM automations a
           WHERE a.id = automation_runs.automation_id
             AND a.claimed_at IS ?
             AND a.lease_owner IS ?
         )
         ${hasRunEvents
           ? "AND (SELECT MAX(e.ts) FROM run_events e WHERE e.run_id = automation_runs.id) IS ?"
           : ""}
         ${hasFailureEvents
           ? "AND (SELECT MAX(f.ts) FROM failure_events f WHERE f.run_id = automation_runs.id) IS ?"
           : ""}`,
    );
    let recovered = 0;
    for (const candidate of staleCandidates) {
      const result = update.run(
        failRunningWorkflowNodes(candidate.node_states_json),
        now.toISOString(),
        candidate.id,
        candidate.automation_id,
        candidate.started_at,
        candidate.last_activity_at,
        candidate.node_states_json,
        candidate.occurrence_id,
        candidate.graph_digest,
        candidate.checkpoint_json,
        candidate.claimed_at,
        candidate.lease_owner,
        ...(hasRunEvents ? [candidate.latest_run_event_at] : []),
        ...(hasFailureEvents ? [candidate.latest_failure_event_at] : []),
      );
      if (result.changes !== 1) continue;
      recovered += result.changes;

      if (hasTriggerEvents) {
        const triggerRows = db.prepare(
          `SELECT id, run_outcome
           FROM automation_trigger_events
           WHERE automation_id = ? AND status = 'claimed'
             AND (run_id = ? OR ('trigger-event:' || id) = ?)`,
        ).all(candidate.automation_id, candidate.id, candidate.occurrence_id) as RecoverableTriggerEventRow[];
        const replaySafe = sealedRecoveryCheckpointIsReplaySafe(candidate);
        for (const event of triggerRows) {
          if (event.run_outcome === "ok" || event.run_outcome === "skipped") {
            db.prepare(
              `UPDATE automation_trigger_events
               SET status = 'delivered', claim_owner = NULL, claimed_until = NULL,
                   delivered_at = ?, last_error = NULL, updated_at = ?
               WHERE id = ? AND status = 'claimed'`,
            ).run(now.toISOString(), now.toISOString(), event.id);
          } else if (replaySafe) {
            db.prepare(
              `UPDATE automation_trigger_events
               SET status = 'pending', claim_owner = NULL, claimed_until = NULL,
                   run_id = NULL, run_outcome = NULL, next_attempt_at = ?,
                   last_error = NULL, updated_at = ?
               WHERE id = ? AND status = 'claimed'`,
            ).run(now.toISOString(), now.toISOString(), event.id);
          } else {
            // The host died while this occurrence ran and the checkpoint cannot prove the step in flight only read. decision
            // an unknown outcome never stops to ask (this used to park the event for the owner). The occurrence is
            // delivered again and resumes where it was; the dead run counts as one delivery with an unknown outcome and the third
            // closes it by itself (store/unconfirmed-occurrence.ts).
            settleDeadHostTriggerEvent(db, {
              eventId: event.id, automationId: candidate.automation_id, runId: candidate.id,
              occurrenceId: candidate.occurrence_id, now, hasRunEvents,
            });
          }
        }
      }
      if (hasRunEvents) {
        const seq = Number((db.prepare(
          "SELECT COALESCE(MAX(seq) + 1, 0) AS seq FROM run_events WHERE run_id = ?",
        ).get(candidate.id) as { seq?: number } | undefined)?.seq ?? 0);
        db.prepare(
          `INSERT INTO run_events
             (id, run_id, seq, ts, kind, automation_id, payload_json)
           VALUES (?, ?, ?, ?, 'automation_stale_run_recovered', ?, ?)`,
        ).run(
          `evt_${randomUUID()}`,
          candidate.id,
          seq,
          now.toISOString(),
          candidate.automation_id,
          JSON.stringify({ replaySafeCheckpoint: sealedRecoveryCheckpointIsReplaySafe(candidate) }),
        );
        // The typed fact the resume and the owner notice read: this occurrence was interrupted because the host
        // that ran it died (or went silent past every active-tool ceiling), with the steps that were in flight.
        // A resume re-runs only those proven replay-safe; one that may have acted waits for the owner
        // (run-graph.ts interruptedRunFacts).
        db.prepare(
          `INSERT INTO run_events
             (id, run_id, seq, ts, kind, automation_id, payload_json)
           VALUES (?, ?, ?, ?, 'automation_run_interrupted', ?, ?)`,
        ).run(
          `evt_${randomUUID()}`,
          candidate.id,
          seq + 1,
          now.toISOString(),
          candidate.automation_id,
          JSON.stringify(interruptedRunPayload(candidate)),
        );
      }
      /*
       * ★목표 재기동 (2026-08-10) — 죽은 런을 error로 "닫기만" 하던 자리에,
       * goal 연속실행(automations.goal_id)만은 다음 tick에 재투입한다.
       * 진행 중이던 목표는 프로세스가 죽었다고 끝난 것이 아니다("에이전트가
       * 죽거나 멈추면 다시 띄워서 계속 진행"). 시계 트리거이고 켜져 있는
       * 자동화에 한해 next_run_at을 지금으로 당긴다 — 예산·정지 판단은
       * 실행 시점에 goal 원장(should_continue)이 다시 내린다.
       * 이 UPDATE가 참조하는 칸(goal_id·enabled·next_run_at·trigger_type) 중
       * 하나라도 없는 옛 스키마에서는 통째로 건너뛴다 — 복구 경로는 어떤
       * 과거 스키마 위에서도 죽어선 안 된다(v52 픽스처가 실측한다).
       */
      const automationColumns = new Set(
        schemaColumns(db, "automations").map((column) => column.name),
      );
      if (["goal_id", "enabled", "next_run_at", "trigger_type"].every((column) => automationColumns.has(column))) {
        db.prepare(
          `UPDATE automations
           SET next_run_at = ?
           WHERE id = ? AND enabled = 1 AND goal_id IS NOT NULL
             AND COALESCE(trigger_type, 'schedule') = 'schedule'
             AND (next_run_at IS NULL OR next_run_at > ?)`,
        ).run(now.toISOString(), candidate.automation_id, now.toISOString());
      }
    }
    return recovered;
  });
  const previousBusyTimeout = Number(db.pragma("busy_timeout", { simple: true }) ?? 0);
  db.pragma("busy_timeout = 0");
  try {
    return recover.immediate();
  } finally {
    db.pragma(`busy_timeout = ${Math.max(0, Math.floor(previousBusyTimeout))}`);
  }
}

const MANAGED_MIGRATION_BACKUP_SCHEMA = "agentlas.managed-migration-backup.v1";
/**
 * How many managed DB-upgrade copies stay beside the live store once their migration has landed: none. Each copy is a full
 * VACUUM INTO image of the store, as large as the store itself, and nothing reads it after a successful upgrade (the updater
 * never restores from it). A copy whose target schema is not yet in the live store (a failed or interrupted migration) is
 * still kept by pruneManagedMigrationBackups, and the storage pass removes the others only after the live store passes its
 * integrity checks. Exported so the private gates read the number from the compiled dist instead of pinning it.
 */
export const MAX_MANAGED_MIGRATION_BACKUPS = 0;
const MIGRATION_BACKUP_TAG_RE = /^(?:pre-upgrade-v[1-9]\d*|v102-seats|v103-seat-session)$/;

function migrationBackupFingerprint(file: string): MigrationBackupFingerprint {
  const stat = fs.lstatSync(file, { bigint: true });
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("migration_backup_unsafe_file");
  return { dev: String(stat.dev), ino: String(stat.ino), size: String(stat.size),
    mtime: String(stat.mtimeNs), ctime: String(stat.ctimeNs) };
}

/**
 * One non-blocking attempt at the store migration lock. Returns null while
 * another process holds it (an owner running the ladder). Unlike
 * acquireStoreMigrationLock it never waits, so a maintenance step skips
 * instead of stalling its host.
 */
function tryAcquireStoreMigrationLock(dbPath: string): (() => void) | null {
  const lockPath = `${dbPath}.migration.lock`;
  let handle: number;
  try {
    handle = fs.openSync(lockPath, "wx", 0o600);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && (error as { code?: unknown }).code === "EEXIST") return null;
    throw error;
  }
  try {
    fs.writeSync(handle, JSON.stringify({ pid: process.pid, acquiredAt: new Date().toISOString(), nonce: randomUUID() }), 0, "utf8");
  } catch (error) {
    try { fs.closeSync(handle); } catch { /* best effort */ }
    try { fs.rmSync(lockPath, { force: true }); } catch { /* best effort */ }
    throw error;
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    try { fs.closeSync(handle); } catch { /* best effort */ }
    try { fs.rmSync(lockPath, { force: true }); } catch { /* best effort */ }
  };
}

/** Why a managed-backup pass removed nothing (or stopped early). "none" = nothing above the cap. */
export type ManagedMigrationBackupSkip = "none" | "unverified" | "integrity" | "migration-lock" | "changed" | "busy" | "error";
export interface ManagedMigrationBackupPruneOutcome { removed: number; bytes: number; skipped: ManagedMigrationBackupSkip }

/**
 * Cheap preflight for the storage pass: one readdir, no file opened. True when
 * more managed copies sit next to `source` than the cap keeps. The steady state
 * (at most MAX_MANAGED_MIGRATION_BACKUPS copies) therefore costs the pass nothing.
 */
export function managedMigrationBackupsOverCap(source: string): boolean {
  const prefix = `${path.basename(source)}.migration-backup.v1.`;
  return fs.readdirSync(path.dirname(source))
    .filter((name) => name.startsWith(prefix) && name.endsWith(".bak")).length > MAX_MANAGED_MIGRATION_BACKUPS;
}

/** Only future, explicitly managed copies participate. Legacy .bak files are
 * recovery evidence, not candidates inferred from their age or filename.
 * `currentBackup` is the copy a migration just took (its rollback material), or
 * null after open, when the newest copy simply counts toward the cap.
 *
 * Never call this on the Main thread or during store open. Its integrity checks
 * are proportional to the database size (about 29 s on a 1.9 GB store with
 * seven copies, measured 2026-10-17). The storage pass runs it in a short-lived
 * child process (migration-backup-check.ts, started by
 * migration-backup-retention.ts). It used to run inside initStore, where an
 * update launch's install journal or a follower open always stopped it, so the
 * cap never held (7 copies, 8.3 GB). The install journal is not a
 * reason to keep these copies: the updater restores from updater/recovery and
 * never reads them. A copy still ahead of the live schema always stays. */
export function pruneManagedMigrationBackups(db: Database.Database, currentBackup: string | null): ManagedMigrationBackupPruneOutcome {
  const result: ManagedMigrationBackupPruneOutcome = { removed: 0, bytes: 0, skipped: "none" };
  const skip = (skipped: ManagedMigrationBackupSkip): ManagedMigrationBackupPruneOutcome => ({ ...result, skipped });
  try {
    const source = db.name;
    const directory = path.dirname(source);
    const prefix = `${path.basename(source)}.migration-backup.v1.`;
    const names = fs.readdirSync(directory).filter((name) => name.startsWith(prefix));
    const backupNames = names.filter((name) => name.endsWith(".bak"));
    if (backupNames.length <= MAX_MANAGED_MIGRATION_BACKUPS) return result;
    const sourceIdentity = migrationBackupFingerprint(source);
    const liveVersion = Number(db.pragma("user_version", { simple: true }));
    if (!Number.isSafeInteger(liveVersion) || liveVersion < 0) return skip("unverified");
    const copies: Array<{ file: string; metadataFile: string; createdAt: number; sourceVersion: number; fingerprint: MigrationBackupFingerprint }> = [];
    for (const name of names) {
      if (name.endsWith(".bak.retention.json") && !backupNames.includes(name.slice(0, -".retention.json".length))) return skip("unverified");
    }
    for (const name of backupNames) {
      const suffix = name.slice(prefix.length);
      if (!/^(?:pre-upgrade-v[1-9]\d*|v102-seats|v103-seat-session)\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.bak$/.test(suffix)) return skip("unverified");
      const file = path.join(directory, name);
      const metadataFile = `${file}.retention.json`;
      const metadataStat = fs.lstatSync(metadataFile);
      if (!metadataStat.isFile() || metadataStat.isSymbolicLink() || metadataStat.size > 8 * 1024) return skip("unverified");
      const meta = JSON.parse(fs.readFileSync(metadataFile, "utf8")) as Record<string, unknown>;
      const identity = meta.sourceIdentity as Record<string, unknown> | null;
      const targetVersion = Number(meta.targetSchemaVersion);
      const fingerprint = migrationBackupFingerprint(file);
      if (meta.schemaVersion !== MANAGED_MIGRATION_BACKUP_SCHEMA || meta.backupName !== name
        || meta.sourceName !== path.basename(source) || !sameMigrationBackupSource(identity, sourceIdentity)
        || typeof meta.tag !== "string" || !MIGRATION_BACKUP_TAG_RE.test(meta.tag)
        || !suffix.startsWith(`${meta.tag}.`) || !Number.isSafeInteger(meta.sourceSchemaVersion)
        || !Number.isSafeInteger(meta.targetSchemaVersion) || Number(meta.sourceSchemaVersion) < 0
        || targetVersion < Number(meta.sourceSchemaVersion) || targetVersion > SCHEMA_VERSION
        || (meta.tag.startsWith("pre-upgrade-v") && Number(meta.tag.slice("pre-upgrade-v".length)) !== meta.sourceSchemaVersion)
        || !sameMigrationBackupFile(meta.fingerprint, fingerprint)
        || typeof meta.createdAt !== "string" || !Number.isFinite(Date.parse(meta.createdAt))
        || new Date(meta.createdAt).toISOString() !== meta.createdAt) return skip("unverified");
      for (const sidecar of ["-wal", "-shm", "-journal"]) if (fs.existsSync(`${file}${sidecar}`)) return skip("unverified");
      // The newest copy is the active migration's rollback material. Earlier
      // copies become eligible only after their target schema actually exists
      // in the same source inode; a failed migration cannot age them out.
      if (file !== currentBackup && targetVersion > liveVersion) return skip("unverified");
      copies.push({ file, metadataFile, createdAt: Date.parse(meta.createdAt), sourceVersion: Number(meta.sourceSchemaVersion), fingerprint });
    }
    const candidates = copies.filter((copy) => copy.file !== currentBackup)
      .sort((a, b) => b.createdAt - a.createdAt || b.file.localeCompare(a.file))
      .slice(currentBackup ? Math.max(0, MAX_MANAGED_MIGRATION_BACKUPS - 1) : MAX_MANAGED_MIGRATION_BACKUPS);
    if (candidates.length === 0) return result;
    const kept = copies.filter((copy) => !candidates.includes(copy));
    // Complete preflight before deleting anything. Read failures or corruption
    // preserve the whole set, even above cap. A copy's file name appearing in
    // free text (an agent's `ls` of userData in run_events) is not a reference:
    // that scan pinned every copy forever (7 copies, 8.3 GB on 2026-10-16), and
    // backup paths are persisted nowhere in typed form.
    // The integrity checks are read-only and run before the write lock: each
    // takes ~4 s per 1.6 GB copy (measured 2026-10-16), so inside .immediate()
    // the first real prune would have blocked every other writer for ~40 s.
    // Only the copies that stay are checked: they are the rollback material
    // that remains, and checking copies about to go only cost time.
    // The fingerprint re-check under the lock still catches a copy that changed.
    if (String(db.pragma("quick_check", { simple: true })) !== "ok") return skip("integrity");
    if ((db.pragma("foreign_key_check") as unknown[]).length > 0) return skip("integrity");
    for (const copy of kept) {
      let backup: Database.Database | null = null;
      try {
        backup = new Database(copy.file, { readonly: true, fileMustExist: true });
        if (String(backup.pragma("quick_check", { simple: true })) !== "ok"
          || Number(backup.pragma("user_version", { simple: true })) !== copy.sourceVersion) return skip("integrity");
      } finally { backup?.close(); }
    }
    // An owner running the migration ladder holds this lock; never race it.
    const releaseMigrationLock = tryAcquireStoreMigrationLock(source);
    if (!releaseMigrationLock) return skip("migration-lock");
    try {
      return db.transaction((): ManagedMigrationBackupPruneOutcome => {
        if (Number(db.pragma("user_version", { simple: true })) !== liveVersion) return skip("changed");
        for (const copy of copies) {
          if (!sameMigrationBackupFile(copy.fingerprint, migrationBackupFingerprint(copy.file))) return skip("changed");
        }
        for (const candidate of candidates) {
          try {
            fs.unlinkSync(candidate.file);
          } catch (error) {
            // Windows refuses to unlink a file another process holds open.
            const code = error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code) : "";
            if (code === "EBUSY" || code === "EPERM" || code === "EACCES") return skip("busy");
            throw error;
          }
          result.removed += 1;
          result.bytes += Number(candidate.fingerprint.size);
          fs.unlinkSync(candidate.metadataFile);
        }
        return result;
      }).immediate();
    } finally {
      releaseMigrationLock();
    }
  } catch {
    // Retention failure never weakens recovery or prevents an upgrade.
    return skip("error");
  }
}

export interface StoreInitOptions {
  /**
   * A just-installed binary must verify the pre-update recovery snapshot before
   * any boot repair mutates protected rows. Schema migrations still run here;
   * repair projections resume only after the updater continuity gate passes.
   */
  deferPostContinuityRepairs?: boolean;
  /**
   * Who may migrate the shared store. Defaults to the `AGENTLAS_STORE_MIGRATION_ROLE`
   * env var, then to "owner" (the Desktop app). Pass "follower" from any process that
   * shares `agentlas.sqlite` but must not be a second migration authority — the
   * terminal's vendored-core path does exactly this. See `StoreMigrationRole`.
   */
  migrationRole?: StoreMigrationRole;
}

function runStoreRepairProjections(db: Database.Database): void {
  // The local-team writer now materializes members in the same transaction as
  // the firm. Reconcile on ordinary boots as a repair projection so teams
  // created by older binaries, restores, or interrupted imports cannot remain
  // display-only forever. A pending update defers this until continuity passes.
  try {
    db.transaction(() => reconcileLocalTeamMemberCells(db))();
  } catch (error) {
    console.warn(
      `[migration] v77 member-cell reconciliation deferred: ${error instanceof Error ? error.message : "unknown"}`,
    );
  }

  try {
    const repairedTaskParticipants = db.transaction(() =>
      reconcileTaskParticipantsFromRunEventsInDb(db),
    )();
    if (repairedTaskParticipants > 0) {
      console.warn(
        `[task] repaired ${repairedTaskParticipants} runtime participant projection(s)`,
      );
    }
  } catch (error) {
    console.warn(
      `[task] runtime participant repair deferred: ${error instanceof Error ? error.message : "unknown"}`,
    );
  }

  // A seat marked failed by a CLI close that came right after the teammate's completed turn (healthy closes
  // logged as `error` before 2f77db63) stayed failed until its next run. Clear only marks the run ledger
  // disproves; idempotent, and the org read path applies the same verdict (store/seat-failure-evidence.ts).
  try {
    const cleared = db.transaction(() => repairDisprovedSeatFailuresInDb(db))();
    if (cleared.length > 0) {
      console.warn(`[one-org] cleared ${cleared.length} seat failure mark(s) disproved by the run ledger: ${
        cleared.map((seat) => `${seat.installedAgentId.slice(0, 8)}:${seat.evidence}`).join(", ")}`);
    }
  } catch (error) {
    console.warn(`[one-org] seat failure repair deferred: ${error instanceof Error ? error.message : "unknown"}`);
  }

  // A Goal's continuation is woken by the host, never by an automation (store/goal-continuation-rows.ts). Switch the
  // legacy "Goal continuation · …" rows off once with a retirement record in meta; rows and run history are kept.
  try {
    const retired = db.transaction(() => retireGoalContinuationAutomationsInDb(db))();
    if (retired.length > 0) {
      console.warn(`[automation] retired ${retired.length} Goal continuation automation(s); the host wakes their Goals: ${
        retired.map((row) => `${row.automationId.slice(0, 8)}${row.wasEnabled ? "" : "(off)"}`).join(", ")}`);
    }
  } catch (error) {
    console.warn(`[automation] Goal continuation retirement deferred: ${error instanceof Error ? error.message : "unknown"}`);
  }

  // Run on every ordinary boot as well as the v52 upgrade. During a pending
  // update this is deferred because terminalizing a stale run is a legitimate
  // write that must not race the pre-update continuity snapshot.
  try {
    const recoveredAutomationRuns = recoverStaleAutomationRunsInDb(db, new Date());
    if (recoveredAutomationRuns > 0) {
      console.warn(`[automation] recovered ${recoveredAutomationRuns} abandoned run snapshot(s)`);
    }
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code ?? "busy")
      : "busy";
    console.warn(`[automation] boot run recovery deferred (${code})`);
  }
}

export function runPostContinuityStoreRepairs(): void {
  if (!_db) {
    throw new Error("Store not initialized. Call initStore() before post-continuity repairs.");
  }
  if (!_postContinuityRepairsDeferred) return;
  runStoreRepairProjections(_db);
  _postContinuityRepairsDeferred = false;
}

/**
 * 이 프로세스가 열어도 되는 저장소 경로.
 *
 * ★스크립트로 띄운 Electron 은 사람의 실제 데이터를 열지 않는다(2026-08-11).
 * 게이트 51개가 `userData` 를 격리하지 않은 채 라이브 `agentlas.sqlite` 를 직접 열고
 * 있었고, 앱이 켜진 상태에서 게이트를 돌리자 동시 접근으로 `run_events` 와 그 인덱스
 * 4개가 malformed 가 됐다 — 앱이 아예 시작하지 못했다(복구는 `.recover` 로 손실 0,
 * 사용자 데이터 81개 테이블 중 깨진 것은 그 하나뿐이었다).
 *
 * 패키징되지 않은 Electron은 스크립트와 GUI를 가리지 않고 격리한다. 예전에는
 * `scripts/` 엔트리만 막아서 `electron .`로 띄운 개발 창이 실행 중인 설치 앱의 WAL을
 * 함께 열 수 있었다. 실제 One QA에서 이 경로가 SQLITE_CORRUPT를 만들었다. 명시적
 * 경로가 없으면 **조용히 라이브로 떨어지지 않고** 프로세스별 임시 저장소로 돌린다.
 * 라이브 복제본으로 QA하려면 `AGENTLAS_STORE_PATH`를 별도 복사본에 명시해야 한다 —
 * 실수로 되는 일과 적어서 되는 일은 달라야 한다.
 */
export function resolveStorePath(): string {
  const explicit = process.env.AGENTLAS_STORE_PATH?.trim();
  if (explicit) return explicit;

  // The packaged daemon has no importable Electron module. Its injected app
  // user-data directory is the ownership proof used by isPackagedRuntime().
  const packaged = isPackagedRuntime();
  if (!packaged) {
    const entry = process.argv[1] ?? "";
    const sandbox = path.join(
      os.tmpdir(),
      `agentlas-dev-store-${process.pid}`,
      "agentlas.sqlite",
    );
    console.warn(
      `[store] unpackaged run detected (${path.basename(entry) || "electron"}) — using an isolated store at ${sandbox}.\n` +
      "[store] set AGENTLAS_STORE_PATH to open a specific database on purpose.",
    );
    return sandbox;
  }

  return userDataPath("agentlas.sqlite");
}

/**
 * Put the shared store in WAL, tolerating a peer that is doing the same thing.
 *
 * ★`PRAGMA journal_mode = WAL` is not an ordinary write: switching a rollback-journal
 * database to WAL takes an EXCLUSIVE lock on the file, and SQLite reports SQLITE_BUSY
 * for that transition without consulting the busy handler. So on a store that is not
 * WAL yet, two processes opening it at the same time meant one of them died at boot
 * with "database is locked" — reproduced by the cross-product contention test in
 * scripts/test-store-migration-authority.cjs.
 *
 * Two defences: never ask when the file is already WAL (the steady state, so the race
 * window only exists on a brand-new store), and treat a busy transition as "a peer is
 * converting it right now" — re-read, and only fail if it is still not WAL.
 */
function ensureWalJournal(db: Database.Database, dbPath: string): void {
  const mode = (): string => String(db.pragma("journal_mode", { simple: true }) ?? "").toLowerCase();
  if (mode() === "wal") return;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      db.pragma("journal_mode = WAL");
    } catch {
      /* a peer holds the exclusive lock for the same conversion — re-read below */
    }
    if (mode() === "wal") return;
  }
  throw new Error(
    `Agentlas could not put the store in WAL mode: ${path.basename(dbPath)} is still in "${mode()}". `
    + "Close every other Agentlas process and retry.",
  );
}

/**
 * 이 프로세스가 실제로 연 DB 파일. **호스트끼리 "우리가 같은 DB 를 보고 있나" 를
 * 물을 수 있어야 한다** — 터미널이 `AGENTLAS_STORE_PATH` 로 사본을 지정해도 그 값은
 * 데몬까지 가지 않으므로, 일을 넘기기 전에 서로 확인하지 않으면 한쪽은 사본에 쓰고
 * 다른 쪽은 라이브에 쓰는 상태가 조용히 성립한다.
 */
export function openedStorePath(): string | null {
  return _openedStorePath;
}
/** Resolved authority of the currently open handle; null before init/after close. */
export function openedStoreMigrationRole(): StoreMigrationRole | null {
  return _openedStoreMigrationRole;
}
let _openedStorePath: string | null = null;

export function initStore(options: StoreInitOptions = {}): void {
  if (_db) return;
  const migrationRole = resolveMigrationRole(options);
  let releaseMigrationLock: (() => void) | null = null;
  try {
  const dbPath = resolveStorePath();
  _openedStorePath = dbPath;
  const limit = storePathLimit(dbPath);
  if (limit) throw storePathLimitError(dbPath, limit);
  preparePrivateStorePath(dbPath);
  if (migrationRole === "owner") {
    releaseMigrationLock = acquireStoreMigrationLock(dbPath);
    if (setStoreAsideBelowFloor(dbPath)) preparePrivateStorePath(dbPath);
  }
  _db = new Database(sqliteOpenPath(dbPath));
  // ★busy_timeout 이 journal_mode 보다 **먼저** 와야 한다 (2026-08-18 실측).
  // `journal_mode = WAL` 은 파일에 배타 락을 잡는다. busy_timeout 이 아직 0이면
  // 다른 프로세스가 쓰는 중일 때 대기 없이 즉시 SQLITE_BUSY 로 터진다 — 즉 부팅
  // 자체가 "database is locked" 로 실패했다. 순서를 뒤집으면 같은 경합을 기다린다.
  // (교차 제품 동시 쓰기 테스트가 이 순서로 재현시켰다:
  //  scripts/test-store-migration-authority.cjs)
  //
  // GUI, launchd and the terminal share this WAL. Event-source callbacks must wait
  // for the current writer instead of dropping a filesystem/chain delivery on an
  // immediate SQLITE_BUSY. Long-running work never holds a DB transaction.
  _db.pragma(`busy_timeout = ${STORE_BUSY_TIMEOUT_MS}`);
  ensureWalJournal(_db, dbPath);
  hardenStoreSidecars(dbPath);
  _db.pragma("foreign_keys = ON");

  let userVersion = (_db.pragma("user_version", { simple: true }) as number) ?? 0;

  // ── 단일 마이그레이션 권위 게이트 ──────────────────────────────────────
  // A follower opens the shared store read/write for ordinary work but is not a
  // migration authority: it runs no ladder step, writes no `user_version`, and runs
  // no boot repair projection (those are owner-side writes). Too old → honest refusal.
  if (migrationRole === "follower") {
    if (userVersion < SCHEMA_VERSION) {
      throw new Error(storeSchemaRefusalMessage(userVersion, dbPath));
    }
    _openedStoreMigrationRole = migrationRole;
    return;
  }

  try {

  // A new store starts at the floor in one transaction: the exact tables, indexes, triggers and seed row the ladder left a new
  // install at v127 (FLOOR_SCHEMA), then takes the steps above the floor like any v127 store. A store older than the floor was
  // moved aside before this handle was opened (setStoreAsideBelowFloor); one that still has objects here is refused untouched.
  if (userVersion < STORE_FLOOR_VERSION) {
    if (_db.prepare("SELECT 1 FROM sqlite_master LIMIT 1").get()) {
      throw new Error(`store_below_floor: schema v${userVersion} is older than v${STORE_FLOOR_VERSION}, the oldest this app upgrades`);
    }
    _db.transaction(() => {
      for (const statement of FLOOR_SCHEMA) _db!.exec(statement);
      _db!.pragma(`user_version = ${STORE_FLOOR_VERSION}`);
    })();
    userVersion = STORE_FLOOR_VERSION;
  }

  // Every start from here on runs what a v127+ store from an older binary may still lack, in the order the full ladder ran it.
  // Each block reads first and writes only when something is missing. Columns and tables that came after the first v127 release
  // (1.2.53) without a schema number of their own are added here; everything the 1.2.53 ladder already ensured on every start is
  // in every v127+ store and in FLOOR_SCHEMA.
  if (tableExists(_db, "automation_trigger_events")) {
    const eventColumns = new Set(schemaColumns(_db, "automation_trigger_events").map((column) => column.name));
    // Deliveries of this occurrence that ended with an unknown outside effect, and the fingerprint of the last one. The outbox
    // closes an occurrence whose outcome stays unknown after 3 deliveries (the scheduled-occurrence cap), or at the first repeat
    // of the same failure for a step no model can re-read (store/trigger-events.ts settleUnconfirmedTriggerEventAttempt).
    if (!eventColumns.has("unknown_outcome_count")) {
      _db.exec("ALTER TABLE automation_trigger_events ADD COLUMN unknown_outcome_count INTEGER NOT NULL DEFAULT 0");
    }
    if (!eventColumns.has("unknown_outcome_signature")) {
      _db.exec("ALTER TABLE automation_trigger_events ADD COLUMN unknown_outcome_signature TEXT");
    }
  }

  // A runtime chosen through the legacy active_runtime row (runtime/detect.ts writes only that row) gets its orchestrator and
  // worker rows here on the next start. Read first; nothing is written when both rows exist.
  const storedModelRoles = new Set(
    (_db.prepare("SELECT role FROM model_roles").all() as Array<{ role: string }>).map(
      (row) => row.role,
    ),
  );
  if (!storedModelRoles.has("orchestrator") || !storedModelRoles.has("worker")) {
    // 마이그레이션은 자기가 만들지 않은 테이블의 존재를 가정하면 안 된다. 여기서 던지면
    // initStore 전체가 실패해 앱이 열리지 않는다 — 모델 역할 시드는 있으면 좋은 것이지
    // 부팅 전제가 아니다(바로 아래 meta 조회는 이미 같은 방식으로 방어하고 있었다).
    const active = (tableExists(_db, "active_runtime")
      ? _db
        .prepare("SELECT kind, backend, source, model, long_context FROM active_runtime WHERE id = 1")
        .get()
      : undefined) as {
        kind: string;
        backend: string | null;
        source: string | null;
        model: string | null;
        long_context: number;
      } | undefined;
    if (active) {
      const effort = tableExists(_db, "meta")
        ? (_db.prepare("SELECT value FROM meta WHERE key = 'claude_effort'").get() as
            | { value: string }
            | undefined)?.value ?? null
        : null;
      const updatedAt = new Date().toISOString();
      const insert = _db.prepare(
        `INSERT OR IGNORE INTO model_roles
         (role, kind, backend, source, model, effort, long_context, inherit, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      insert.run(
        "orchestrator",
        active.kind,
        active.backend,
        active.source,
        active.model,
        effort,
        active.long_context ? 1 : 0,
        0,
        updatedAt,
      );
      insert.run(
        "worker",
        active.kind,
        active.backend,
        active.source,
        active.model,
        effort,
        active.long_context ? 1 : 0,
        1,
        updatedAt,
      );
    }
  }

  // The stale-run check below asks "which runs are still marked running" at every start and every scheduler minute. Without an index
  // it read the whole table with its checkpoints (9,822 rows, 137 MB: 0.35 s cold) to find none. Only running rows are
  // in this one; SQLite uses it only for the literal status below, so keep that literal in the statement.
  if (tableExists(_db, "automation_runs")) {
    _db.exec("CREATE INDEX IF NOT EXISTS idx_automation_runs_running ON automation_runs(automation_id) WHERE status = 'running'");
  }

  if (options.deferPostContinuityRepairs) {
    _postContinuityRepairsDeferred = true;
  } else {
    runStoreRepairProjections(_db);
  }

  if (tableExists(_db, "run_events")) {
    const runEventColumns = new Set(schemaColumns(_db, "run_events").map((column) => column.name));
    // invocationSupersedingRunId (run-events.ts) asks "which prompt row did this run bind" with run_id + kind =
    // 'invoke_prompt_bound'. The only run_id index is (run_id, seq), so the kind test ran on every row of the run's ledger:
    // measured on an 871k-row, 3.3 GB store, 139 ms for the 30 largest chat runs (up to 4 s cold for a
    // 77k-row run) and the largest CPU line of Main's 30 s profile. Only the bound rows are indexed (~475 of 871k): the
    // build took 0.6 s and added no size, against 5.4 s and +20 MB for a full (run_id, kind, seq) index, and the query
    // fell to 0.17 ms. SQLite uses it only for the literal kind below, so keep that literal in the statement.
    if (["run_id", "kind", "seq"].every((column) => runEventColumns.has(column))) {
      _db.exec(`
        CREATE INDEX IF NOT EXISTS idx_run_events_prompt_bound_run
          ON run_events(run_id, seq) WHERE kind = 'invoke_prompt_bound';
      `);
    }
  }
  // G04: optional expiry (ISO, NULL = never) and the consent revision a grant was given under. Old rows read as revision 0, no expiry.
  addColumnIfMissing(_db, "capability_grants", "expires_at", "expires_at TEXT");
  addColumnIfMissing(_db, "capability_grants", "consent_revision", "consent_revision INTEGER NOT NULL DEFAULT 0");

  // Experience rows an older binary wrote on the one-axis record (axis_version 2, no base_core_hash; 1.2.53 still did) are
  // promoted to the two-axis record; a row whose core cannot be named stays at 2. Counted first so a start takes no write lock.
  const dbForPromotion = _db;
  const pendingPromotion = (table: string, extraWhere: string): number => {
    if (!tableExists(dbForPromotion, table)) return 0;
    const columns = new Set(schemaColumns(dbForPromotion, table).map((column) => column.name));
    if (!columns.has("axis_version")) return 0;
    const row = dbForPromotion
      .prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE axis_version < 3 ${extraWhere}`)
      .get() as { n?: number } | undefined;
    return Number(row?.n ?? 0);
  };

  if (pendingPromotion("experience_packs", "AND base_package_hash IS NOT NULL AND base_package_hash != ''") > 0) {
    _db.exec(`
      UPDATE experience_packs
         SET base_core_hash = base_package_hash,
             module_set_hash = COALESCE(module_set_hash, ''),
             axis_version = 3
       WHERE axis_version < 3 AND base_package_hash IS NOT NULL AND base_package_hash != ''`);
  }
  if (pendingPromotion("experience_candidates", "") > 0) {
    const candidateColumns = new Set(schemaColumns(_db, "experience_candidates").map((column) => column.name));
    if (candidateColumns.has("base_package_hash")) {
      _db.exec(`
        UPDATE experience_candidates
           SET base_core_hash = base_package_hash,
               module_set_hash = COALESCE(module_set_hash, ''),
               axis_version = 3
         WHERE axis_version < 3 AND base_package_hash IS NOT NULL AND base_package_hash != ''`);
    } else {
      // 후보는 팩을 통해 몸통 축을 물려받는다. 자기 칸이 없는 스키마에서는 팩과 조인한다.
      _db.exec(`
        UPDATE experience_candidates
           SET base_core_hash = (SELECT p.base_core_hash FROM experience_packs p WHERE p.id = experience_candidates.pack_id),
               module_set_hash = COALESCE(module_set_hash, ''),
               axis_version = 3
         WHERE axis_version < 3
           AND (SELECT p.base_core_hash FROM experience_packs p WHERE p.id = experience_candidates.pack_id) IS NOT NULL`);
    }
  }
  // An UPDATE takes the store's write lock even when no row matches, and an ordinary boot must not (a healthy peer may hold it). A read
  // decides whether there is anything to write.
  if (_db.prepare("SELECT 1 FROM one_org_members WHERE unread_count > 0 AND unread_generation = 0 LIMIT 1").get()) {
    _db.prepare(
      "UPDATE one_org_members SET unread_generation = 1 WHERE unread_count > 0 AND unread_generation = 0",
    ).run();
  }
  // A conversation still pointing at a firm that was deleted (chats.firm_id lost its FK in v102, so a firm deletion left the pointer)
  // is cleared once. A read decides whether there is anything to write, like the statement above; the conversation itself is kept.
  // (A store this old that has no firm_id column or no firms table has nothing to clear.)
  if (tableExists(_db, "firms") && tableExists(_db, "chats") && schemaColumns(_db, "chats").some((column) => column.name === "firm_id") && _db.prepare(
    "SELECT 1 FROM chats WHERE firm_id IS NOT NULL AND firm_id NOT IN (SELECT id FROM firms) LIMIT 1",
  ).get()) {
    _db.prepare("UPDATE chats SET firm_id = NULL WHERE firm_id IS NOT NULL AND firm_id NOT IN (SELECT id FROM firms)").run();
  }
  // Per-connection credential references (native-harness notyet NH29): two accounts of one MCP endpoint are two rows,
  // each naming the Vault key that holds its own value. Additive and idempotent; an empty object keeps the global key.
  addColumnIfMissing(_db, "mcp_servers", "credential_refs_json", "credential_refs_json TEXT NOT NULL DEFAULT '{}'");
  _db.exec(`
    -- The common invocation harness accepts owner directions independently
    -- of its CLI/API brain. Dispatch claims never replay after a restart.
    CREATE TABLE IF NOT EXISTS invocation_current_turn_steers (
      intent_id TEXT PRIMARY KEY,
      chat_id TEXT NOT NULL,
      run_id TEXT NOT NULL,
      prompt_text TEXT NOT NULL,
      prompt_hash TEXT NOT NULL,
      message_id TEXT NOT NULL,
      binding_json TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('queued','dispatching','applied','rejected','uncertain')),
      code TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_current_turn_steers_chat
      ON invocation_current_turn_steers(chat_id, created_at, intent_id);

    -- v129: every interactive harness has one exact execution owner. Retain
    -- released identities so a late acknowledgement can never reopen a run.
    CREATE TABLE IF NOT EXISTS invocation_run_owners (
      run_id TEXT PRIMARY KEY,
      chat_id TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      owner_kind TEXT NOT NULL CHECK(owner_kind IN ('desktop','daemon','terminal')),
      lease_id TEXT NOT NULL UNIQUE,
      state TEXT NOT NULL CHECK(state IN ('active','settling','released')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_invocation_active_owner_chat
      ON invocation_run_owners(chat_id) WHERE state IN ('active','settling');

  `);
  // 지우는 코드가 없어 영원히 쌓였다. 사라진 대화의 바인딩과 아주 오래된 행은 거둔다
  // (바인딩은 미리보기 발급용 색인이지 사용자 기록이 아니다).
  try {
    _db.exec(`
      DELETE FROM one_artifact_bindings
       WHERE chat_id NOT IN (SELECT id FROM chats)
          OR created_at < datetime('now', '-90 days');
      DELETE FROM meta
       WHERE key GLOB 'invocation-artifact-workspace:*'
         AND CASE WHEN json_valid(value) THEN
           julianday(json_extract(value, '$.expiresAt')) <= julianday('now')
           OR json_extract(value, '$.chatId') NOT IN (SELECT id FROM chats)
         ELSE 0 END;
    `);
  } catch {
    // 정리는 베스트에포트다 — 기동을 막지 않는다.
  }
  // 없앤 자동 도구묶음 감지기의 잔여 meta 행만 지운다(초안·자산은 건드리지 않는다). 지울 행이 없으면 아무 일도 안 한다.
  purgeRetiredToolchainDetector(_db);

  // A schema-only bootstrap can already advertise v118 while omitting the
  // singleton seed row. Keep this owner-side invariant outside the version
  // ladder: followers never repair, an existing epoch is never overwritten,
  // and a missing row resumes after the greatest durable revocation epoch.
  // It is repaired only when it is broken: an immediate transaction is the store's write lock on every
  // boot even when it changes nothing, and an ordinary boot must not take it from a healthy peer.
  if (!tableExists(_db, "memory_forget_clock") || !_db.prepare("SELECT 1 FROM memory_forget_clock WHERE id = 1").get()) {
    _db.transaction(() => {
      _db!.exec(`
      CREATE TABLE IF NOT EXISTS memory_forget_clock (
        id INTEGER PRIMARY KEY CHECK(id = 1),
        epoch INTEGER NOT NULL CHECK(epoch >= 0)
      );
    `);
      if (tableExists(_db!, "memory_revocations")) {
        _db!.exec(`
        INSERT OR IGNORE INTO memory_forget_clock (id, epoch)
          SELECT 1, COALESCE(MAX(revoked_epoch), 0) FROM memory_revocations;
      `);
      } else {
        _db!.exec("INSERT OR IGNORE INTO memory_forget_clock (id, epoch) VALUES (1, 0)");
      }
    }).immediate();
  }

  // v128: domain event identity, version and type/time are indexed projections of
  // the immutable ledger. Guard malformed legacy JSON; preserve duplicate IDs
  // and let the existing immediate transaction enforce collision/version rules.
  if (userVersion < 128) {
    _db.transaction(() => {
      createOneDomainEventIndexes(_db!);
      if (!schemaColumns(_db!, "one_preflight_steers").some(column => column.name === "request_json")) {
        _db!.exec("ALTER TABLE one_preflight_steers ADD COLUMN request_json TEXT");
      }
    })();
  }

  // v130: portable actor context belongs to the shared store and follows its
  // existing owner/follower migration authority. Daemons never run lazy DDL.
  if (userVersion < 130) {
    _db.transaction(() => { createAgentContextSchema(_db!); })();
  }

  // v131: Agent Strategy KPI ledger (goal_kpis / goal_kpi_samples / goal_kpi_state). Shared-store DDL follows the same
  // owner/follower migration authority; CREATE IF NOT EXISTS keeps the step idempotent.
  if (userVersion < 131) {
    _db.transaction(() => { createAgentStrategySchema(_db!); })();
  }

  // v132: room discussion engine (room_messages seq/thread index, discussions, rounds, turns, member cursors, owner
  // inbox, per-room setting). Shared-store DDL follows the same owner/follower migration authority; CREATE IF NOT
  // EXISTS keeps the step idempotent.
  if (userVersion < 132) {
    _db.transaction(() => { createRoomDiscussionSchema(_db!); })();
  }

  // v133: private queued Group report custody follows the original native
  // account/store. Only the canonical owner migration runs this additive DDL.
  if (userVersion < 133) {
    _db.transaction(() => { addColumnIfMissing(_db!, "invocation_steers", "one_team_report_custody_json", "one_team_report_custody_json TEXT"); })();
  }

  // v134: exact-connection logout survives enablement toggles and host restarts.
  // Followers refuse older schema; only the existing migration owner performs DDL.
  if (userVersion < 134) {
    _db.transaction(() => { addColumnIfMissing(_db!, "mcp_servers", "connection_epoch", "connection_epoch INTEGER NOT NULL DEFAULT 0 CHECK(connection_epoch >= 0)"); })();
  }

  // v135: long_runs.pause_reason accepts 'agent_paused' (a Science loop paused by its agent). Rebuild of an existing table; fresh
  // and v107-bootstrapped stores already carry it and are left as they are. A shape the rebuild cannot read is left too and named
  // here, so the Science projection's own failure code has a cause beside it.
  if (userVersion < 135) {
    const widened = widenLongRunPauseReasonCheck(_db);
    if (widened === "unrecognized") console.warn("[store] v135 long_runs_pause_reason_check_unrecognized: left as it is");
  }

  // v136 (Science S6): a screen pack's conversation lives in an ordinary common chat. `chats.surface_pack` names the pack whose
  // screen shows the chat (Science's hidden per-conversation chat is tagged; Work/One chats stay NULL), and
  // `chat_messages.row_scope` says what a row is for when a pack keeps two records of one turn: 'view' = shown by the pack's
  // screen but not runtime input, 'runtime-input' = the composed prompt the runtime took, not shown. NULL (every existing
  // Work/One row) = both, as before. Additive columns plus a tag on rows whose identity is the exact derived chat id.
  if (userVersion < 136) {
    _db.transaction(() => {
      addColumnIfMissing(_db!, "chats", "surface_pack", "surface_pack TEXT CHECK(surface_pack IS NULL OR (length(surface_pack) BETWEEN 1 AND 40 AND surface_pack NOT GLOB '*[^a-z0-9-]*'))");
      addColumnIfMissing(_db!, "chat_messages", "row_scope", "row_scope TEXT CHECK(row_scope IS NULL OR row_scope IN ('view','runtime-input'))");
      tagSurfacePackChatsInDb(_db!);
    })();
  }

  // v137: invalidate outstanding runtime-selection intents even when an older
  // writer updates the chat, including a same-value write or INSERT OR REPLACE.
  // Additive triggers only: existing chats and preferences are not rewritten.
  if (userVersion < 137) {
    _db.transaction(() => { createChatRuntimeSelectionTicketSchema(_db!); })();
  }

  // v138: immutable renderer follow-up capture and exact next-turn provenance.
  if (userVersion < 138) {
    _db.transaction(() => { createFollowupCustodySchema(_db!); })();
  }

  // v139: exact host-recorded message/group associations; legacy marker text is not authority.
  if (userVersion < 139) {
    _db.transaction(() => { createChatFileMessageBindings(_db!); createGeneratedVideoReceiptSchema(_db!); })();
  }

  // v140 (Science S7): a long run may carry a segment budget (shared/segment-budget.ts) beside its fixed cycle/cost/deadline limits.
  // `budget_segment_json` is the whole versioned state, `budget_segment_epoch` its generation (the next segment is epoch + 1) so
  // sweeps can find segmented runs without parsing. NULL on both = no segment budget = every row that existed before and every
  // surface that has not opted in. Additive columns only; nothing is rewritten.
  if (userVersion < 140) {
    _db.transaction(() => {
      addColumnIfMissing(_db!, "long_runs", "budget_segment_epoch", "budget_segment_epoch INTEGER CHECK(budget_segment_epoch IS NULL OR budget_segment_epoch >= 1)");
      addColumnIfMissing(_db!, "long_runs", "budget_segment_json", "budget_segment_json TEXT CHECK(budget_segment_json IS NULL OR json_valid(budget_segment_json))");
    })();
  }

  // v141 (Agentlas Harness N3b, decision): harness_due, the one line a conversation has for "when the host looks at this Goal next".
  // No other table gains a column. Reader, writer and deletion rules sit beside the table in store/harness-due.ts; a store that has only
  // the old schedule events gets its lines from backfillHarnessDue() on the first start (idempotent). The partial index serves the
  // earliest-due read of the timer and is empty while no Goal rests on a schedule.
  if (userVersion < 141) {
    _db.transaction(() => {
      _db!.exec(`
        CREATE TABLE IF NOT EXISTS harness_due (
          chat_id TEXT PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
          due_at TEXT,
          cause TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_harness_due_at ON harness_due(due_at) WHERE due_at IS NOT NULL;
      `);
    })();
  }

  // v142 (Agentlas 2.0 root/C): one identity per saved row and one author rule per conversation.
  //  - chat_messages.client_intent_id: the id the composer made for a message it sent; the saved row carries it so a screen matches
  //    "the bubble I drew" to "the row that was saved" by id, never by text. NULL on every row that exists today (matched by row id).
  //    Read by the transcript model and the prepared-row claim; deleted with the row. A partial unique index makes the same intent
  //    in one chat a single row.
  //  - chats.stop_epoch: raised by chat.stop; a writer that is not a run (Goal wake, continuation) compares its start-time value inside
  //    its write transaction and writes nothing when it differs. 0 on every chat today. Deleted with the chat.
  //  - names: group-room and seat titles are brought to chats.title once (revision + 1 only where they differed), and a team member's
  //    own name moves to the agent it names (store/r3-identity-migration.ts). Everything runs in this one transaction, so a restart
  //    in the middle runs the whole step again from the old version.
  if (userVersion < 142) {
    _db.transaction(() => {
      addColumnIfMissing(_db!, "chat_messages", "client_intent_id", "client_intent_id TEXT CHECK(client_intent_id IS NULL OR length(client_intent_id) BETWEEN 1 AND 128)");
      if (tableExists(_db!, "chat_messages")) {
        _db!.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_messages_client_intent ON chat_messages(chat_id, client_intent_id) WHERE client_intent_id IS NOT NULL");
      }
      addColumnIfMissing(_db!, "chats", "stop_epoch", "stop_epoch INTEGER NOT NULL DEFAULT 0 CHECK(stop_epoch >= 0)");
      const renamed = alignGroupRoomNamesWithChats(_db!);
      const adopted = adoptOrgMemberNamesAsAliases(_db!);
      if (renamed || adopted) console.info(`[store] v142 names aligned: group rooms=${renamed} agent names adopted=${adopted}`);
    })();
  }

  // v143 (the standalone terminal product was discontinued): a terminal owner can no longer prove itself gone, so a lease it left
  // active or settling would refuse its chat for good (invocation_chat_owned_by_other_run). Released here once. The CHECK constraint
  // and the 'terminal' value stay (the v127 floor and old rows still carry them); no new row is ever written with that kind.
  if (userVersion < 143) {
    _db.transaction(() => {
      if (tableExists(_db!, "invocation_run_owners")) {
        const released = _db!.prepare("UPDATE invocation_run_owners SET state = 'released', updated_at = ? WHERE owner_kind = 'terminal' AND state IN ('active','settling')")
          .run(new Date().toISOString()).changes;
        if (released) console.info(`[store] v143 released ${released} run lease(s) of the discontinued terminal`);
      }
    })();
  }

  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `store_upgrade_failed: ${L(
        `스키마 ${userVersion} → ${SCHEMA_VERSION} 승급이 멈췄습니다 — ${reason}`,
        `schema ${userVersion} → ${SCHEMA_VERSION} upgrade stopped — ${reason}`,
      )}` +
        L(
          " · 멈춘 단계는 되돌려졌고 기존 데이터는 그대로입니다. 다음 실행에서 이 단계를 다시 시도합니다. 계속 멈추면 보고해 주세요.",
          " · The stopped step was rolled back and existing data is unchanged. The next start tries this step again; report this if it keeps stopping.",
        ),
      { cause: error instanceof Error ? error : undefined },
    );
  }

  if (userVersion < SCHEMA_VERSION) _db.pragma(`user_version = ${SCHEMA_VERSION}`);
  if (_storeSetAside) {
    _db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)").run(STORE_SET_ASIDE_META_KEY, JSON.stringify(_storeSetAside));
    _storeSetAside = null;
  }
  _openedStoreMigrationRole = migrationRole;
  pruneLegacyDatabaseBackups({ db: _db, schemaVersion: SCHEMA_VERSION, recoveryProfilePaths: [userDataPath()] });
  // Managed migration copies are capped by the storage pass, never here: its
  // integrity checks scale with the database and would hold the window before
  // store-ready (storage/storage-maintenance.ts → store/migration-backup-retention.ts).
  } catch (error) {
    try { _db?.close(); } catch {}
    _db = null;
    _openedStoreMigrationRole = null;
    _postContinuityRepairsDeferred = false;
    throw error;
  } finally {
    releaseMigrationLock?.();
  }
}

/**
 * Periodic counterpart to boot recovery. This lets a crash-recent row age out
 * without requiring another restart, while the silence/event checks protect a
 * healthy run owned by the GUI or headless peer process.
 */
export function recoverStaleAutomationRuns(now: Date = new Date()): number {
  return recoverStaleAutomationRunsInDb(getDb(), now);
}

export function getDb(): Database.Database {
  if (!_db) {
    throw new Error("Store not initialized. Call initStore() in app.whenReady().");
  }
  return _db;
}

/**
 * Release this process's SQLite handles during a normal host shutdown. This
 * does not touch WAL/SHM files: another authorized process may still own read
 * marks, and SQLite alone decides when those sidecars can be retired.
 */
export function closeStore(): void {
  const db = _db;
  _db = null;
  _openedStoreMigrationRole = null;
  _postContinuityRepairsDeferred = false;
  if (!db) return;
  db.close();
}

/**
 * Exactly what the ladder (as of 2026-12-04) left a new install at v127: tables, then indexes, then triggers, each in creation order, with
 * the CREATE text byte for byte as SQLite stored it, then the one seed row. Generated from that ladder, never edited by hand: a later
 * change belongs in a new step above the floor, not here.
 */
const FLOOR_SCHEMA: readonly string[] = [
  "CREATE TABLE active_runtime (\n        id INTEGER PRIMARY KEY CHECK(id = 1),\n        kind TEXT NOT NULL\n      , backend TEXT, source TEXT, model TEXT, long_context INTEGER NOT NULL DEFAULT 0, acp_agent_id TEXT, runtime_label TEXT)",
  "CREATE TABLE installed_agents (\n        id TEXT PRIMARY KEY,\n        slug TEXT UNIQUE NOT NULL,\n        name TEXT NOT NULL,\n        tagline TEXT NOT NULL,\n        system_prompt TEXT NOT NULL DEFAULT '',\n        mcp_servers_json TEXT NOT NULL,\n        preferred_backend TEXT,\n        trust_grade TEXT NOT NULL,\n        installed_at TEXT NOT NULL,\n        tone TEXT NOT NULL\n      , env_requirements_json TEXT NOT NULL DEFAULT '[]', name_en TEXT NOT NULL DEFAULT '', tagline_en TEXT NOT NULL DEFAULT '', builtin INTEGER NOT NULL DEFAULT 0, role TEXT, visibility TEXT NOT NULL DEFAULT 'visible' CHECK(visibility IN ('visible','background','private')), entity_kind TEXT, local_display_name TEXT, bookmarked_at TEXT NULL, parent_team_id TEXT NULL)",
  "CREATE TABLE projects (\n        id TEXT PRIMARY KEY,\n        name TEXT NOT NULL,\n        description TEXT,\n        default_agent_id TEXT,\n        context_note TEXT,\n        created_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL, folder_path TEXT, system_prompt TEXT, agent_pool_json TEXT NOT NULL DEFAULT '[]', source_type TEXT NOT NULL DEFAULT 'local', source_ref TEXT,\n        FOREIGN KEY(default_agent_id) REFERENCES installed_agents(id) ON DELETE SET NULL\n      )",
  "CREATE TABLE chat_messages (\n        id TEXT PRIMARY KEY,\n        chat_id TEXT NOT NULL,\n        role TEXT NOT NULL CHECK(role IN ('user','assistant','system')),\n        text TEXT NOT NULL,\n        created_at TEXT NOT NULL, host_notice_json TEXT, speaker_agent_id TEXT,\n        FOREIGN KEY(chat_id) REFERENCES chats(id) ON DELETE CASCADE\n      )",
  "CREATE TABLE firms (\n        id TEXT PRIMARY KEY,\n        slug TEXT UNIQUE NOT NULL,\n        name TEXT NOT NULL,\n        tagline TEXT NOT NULL,\n        persona TEXT NOT NULL,\n        ceo_agent_id TEXT NOT NULL,\n        org_chart_json TEXT NOT NULL,\n        installed_at TEXT NOT NULL, name_en TEXT NOT NULL DEFAULT '', tagline_en TEXT NOT NULL DEFAULT '',\n        FOREIGN KEY(ceo_agent_id) REFERENCES installed_agents(id) ON DELETE RESTRICT\n      )",
  "CREATE TABLE mcp_servers (\n        id TEXT PRIMARY KEY,\n        catalog_id TEXT,\n        name TEXT NOT NULL,\n        name_en TEXT NOT NULL DEFAULT '',\n        transport TEXT NOT NULL,\n        command TEXT,\n        args_json TEXT NOT NULL DEFAULT '[]',\n        url TEXT,\n        env_keys_json TEXT NOT NULL DEFAULT '[]',\n        enabled INTEGER NOT NULL DEFAULT 1,\n        installed_at TEXT NOT NULL\n      , credential_refs_json TEXT NOT NULL DEFAULT '{}')",
  "CREATE TABLE agent_mcp_servers (\n        agent_id TEXT NOT NULL,\n        server_id TEXT NOT NULL,\n        PRIMARY KEY (agent_id, server_id),\n        FOREIGN KEY(agent_id) REFERENCES installed_agents(id) ON DELETE CASCADE,\n        FOREIGN KEY(server_id) REFERENCES mcp_servers(id) ON DELETE CASCADE\n      )",
  "CREATE TABLE meta (\n        key TEXT PRIMARY KEY,\n        value TEXT NOT NULL\n      )",
  "CREATE TABLE memory_entries (\n        id TEXT PRIMARY KEY,\n        scope TEXT NOT NULL,\n        kind TEXT NOT NULL,\n        content TEXT NOT NULL,\n        project_id TEXT,\n        project_path TEXT,\n        agent_id TEXT,\n        chat_id TEXT,\n        confidence TEXT NOT NULL DEFAULT 'medium',\n        sensitivity TEXT NOT NULL DEFAULT 'internal',\n        evidence_json TEXT NOT NULL DEFAULT '[]',\n        superseded_at TEXT,\n        created_at TEXT NOT NULL\n      , context_json TEXT NOT NULL DEFAULT '{}', embedding_model TEXT, embedding_adapter TEXT, embedding_model_sha256 TEXT, embedding_content_hash TEXT, embedding_dimensions INTEGER, embedding_json TEXT)",
  "CREATE TABLE folder_activity (\n        path TEXT PRIMARY KEY,\n        visits INTEGER NOT NULL DEFAULT 0,\n        activated_at TEXT,\n        first_seen TEXT NOT NULL,\n        last_seen TEXT NOT NULL\n      )",
  "CREATE TABLE automations (\n        id TEXT PRIMARY KEY,\n        name TEXT NOT NULL,\n        schedule TEXT NOT NULL,\n        target_type TEXT NOT NULL,\n        target_id TEXT NOT NULL,\n        prompt_template TEXT NOT NULL,\n        enabled INTEGER NOT NULL DEFAULT 1,\n        created_by TEXT NOT NULL DEFAULT 'user',\n        last_run_at TEXT,\n        next_run_at TEXT,\n        created_at TEXT NOT NULL\n      , graph_json TEXT, goal TEXT, schedule_json TEXT, timezone TEXT, end_at TEXT, max_runs INTEGER, run_count INTEGER NOT NULL DEFAULT 0, trigger_type TEXT NOT NULL DEFAULT 'schedule', trigger_json TEXT, claimed_at TEXT, lease_owner TEXT, tool_mode TEXT NOT NULL DEFAULT 'auto', hub_mode TEXT NOT NULL DEFAULT 'hub-allowed', execution_permission TEXT NOT NULL DEFAULT 'write' CHECK(execution_permission IN ('read','write')), target_version TEXT, runtime_selection_json TEXT, project_id TEXT REFERENCES projects(id) ON DELETE SET NULL, goal_id TEXT, attention_cleared_at TEXT)",
  "CREATE TABLE agent_apps (\n        id TEXT PRIMARY KEY,\n        chat_id TEXT NOT NULL,\n        project_id TEXT,\n        agent_id TEXT NOT NULL,\n        surface_id TEXT NOT NULL,\n        action_id TEXT,\n        app_name TEXT NOT NULL,\n        domain TEXT NOT NULL,\n        layout TEXT NOT NULL,\n        root_path TEXT NOT NULL,\n        preview_path TEXT NOT NULL,\n        setup_path TEXT NOT NULL,\n        smoke_path TEXT NOT NULL,\n        manifest_json TEXT NOT NULL,\n        result_json TEXT NOT NULL,\n        status TEXT NOT NULL DEFAULT 'scaffolded',\n        created_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL,\n        FOREIGN KEY(chat_id) REFERENCES chats(id) ON DELETE CASCADE,\n        FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE SET NULL\n      )",
  "CREATE TABLE agent_app_operations (\n        id TEXT PRIMARY KEY,\n        app_id TEXT NOT NULL,\n        operation TEXT NOT NULL,\n        ok INTEGER NOT NULL DEFAULT 1,\n        result_json TEXT NOT NULL,\n        created_at TEXT NOT NULL,\n        FOREIGN KEY(app_id) REFERENCES agent_apps(id) ON DELETE CASCADE\n      )",
  "CREATE TABLE agent_tools (\n        id TEXT PRIMARY KEY,\n        chat_id TEXT NOT NULL,\n        project_id TEXT,\n        agent_id TEXT NOT NULL,\n        surface_id TEXT NOT NULL,\n        action_id TEXT,\n        requested_tool_id TEXT NOT NULL,\n        generated_tool_id TEXT NOT NULL,\n        tool_name TEXT NOT NULL,\n        domain TEXT NOT NULL,\n        kind TEXT NOT NULL,\n        root_path TEXT NOT NULL,\n        config_path TEXT NOT NULL,\n        tool_path TEXT NOT NULL,\n        mcp_path TEXT NOT NULL,\n        smoke_path TEXT NOT NULL,\n        result_json TEXT NOT NULL,\n        status TEXT NOT NULL DEFAULT 'scaffolded',\n        installed_server_id TEXT,\n        created_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL,\n        FOREIGN KEY(chat_id) REFERENCES chats(id) ON DELETE CASCADE,\n        FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE SET NULL,\n        FOREIGN KEY(installed_server_id) REFERENCES mcp_servers(id) ON DELETE SET NULL\n      )",
  "CREATE TABLE agent_tool_operations (\n        id TEXT PRIMARY KEY,\n        tool_id TEXT NOT NULL,\n        operation TEXT NOT NULL,\n        ok INTEGER NOT NULL DEFAULT 1,\n        result_json TEXT NOT NULL,\n        created_at TEXT NOT NULL,\n        FOREIGN KEY(tool_id) REFERENCES agent_tools(id) ON DELETE CASCADE\n      )",
  "CREATE TABLE agent_surfaces (\n        id TEXT PRIMARY KEY,\n        chat_id TEXT NOT NULL,\n        project_id TEXT,\n        agent_id TEXT NOT NULL,\n        title TEXT NOT NULL,\n        domain TEXT NOT NULL,\n        layout TEXT NOT NULL,\n        manifest_json TEXT NOT NULL,\n        state_json TEXT NOT NULL DEFAULT '{}',\n        provenance_json TEXT NOT NULL DEFAULT '[]',\n        created_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL, artifact_revision INTEGER NOT NULL DEFAULT 1, state_revision INTEGER NOT NULL DEFAULT 0,\n        FOREIGN KEY(chat_id) REFERENCES chats(id) ON DELETE CASCADE,\n        FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE SET NULL\n      )",
  "CREATE TABLE agent_surface_asset_packs (\n        id TEXT PRIMARY KEY,\n        chat_id TEXT NOT NULL,\n        project_id TEXT,\n        agent_id TEXT NOT NULL,\n        surface_id TEXT NOT NULL,\n        action_id TEXT,\n        pack_name TEXT NOT NULL,\n        domain TEXT NOT NULL,\n        layout TEXT NOT NULL,\n        root_path TEXT NOT NULL,\n        manifest_path TEXT NOT NULL,\n        index_path TEXT NOT NULL,\n        assets_path TEXT NOT NULL,\n        manifest_json TEXT NOT NULL,\n        result_json TEXT NOT NULL,\n        status TEXT NOT NULL DEFAULT 'materialized',\n        created_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL,\n        FOREIGN KEY(chat_id) REFERENCES chats(id) ON DELETE CASCADE,\n        FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE SET NULL,\n        FOREIGN KEY(surface_id) REFERENCES agent_surfaces(id) ON DELETE CASCADE\n      )",
  "CREATE TABLE agent_surface_asset_pack_operations (\n        id TEXT PRIMARY KEY,\n        pack_id TEXT NOT NULL,\n        operation TEXT NOT NULL,\n        ok INTEGER NOT NULL DEFAULT 1,\n        result_json TEXT NOT NULL,\n        created_at TEXT NOT NULL,\n        FOREIGN KEY(pack_id) REFERENCES agent_surface_asset_packs(id) ON DELETE CASCADE\n      )",
  "CREATE TABLE agent_surface_jobs (\n        id TEXT PRIMARY KEY,\n        chat_id TEXT NOT NULL,\n        project_id TEXT,\n        agent_id TEXT NOT NULL,\n        surface_id TEXT NOT NULL,\n        job_id TEXT NOT NULL,\n        label TEXT NOT NULL,\n        status TEXT NOT NULL,\n        cost_estimate REAL,\n        cost_spent REAL,\n        currency TEXT,\n        resumable INTEGER NOT NULL DEFAULT 0,\n        manifest_job_json TEXT NOT NULL,\n        created_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL,\n        FOREIGN KEY(chat_id) REFERENCES chats(id) ON DELETE CASCADE,\n        FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE SET NULL,\n        FOREIGN KEY(surface_id) REFERENCES agent_surfaces(id) ON DELETE CASCADE,\n        UNIQUE(surface_id, job_id)\n      )",
  "CREATE TABLE agent_surface_events (\n        id TEXT PRIMARY KEY,\n        chat_id TEXT NOT NULL,\n        project_id TEXT,\n        agent_id TEXT NOT NULL,\n        surface_id TEXT NOT NULL,\n        actor TEXT NOT NULL,\n        event_type TEXT NOT NULL,\n        path TEXT NOT NULL,\n        value_json TEXT NOT NULL,\n        previous_value_json TEXT,\n        label TEXT,\n        created_at TEXT NOT NULL,\n        FOREIGN KEY(chat_id) REFERENCES chats(id) ON DELETE CASCADE,\n        FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE SET NULL,\n        FOREIGN KEY(surface_id) REFERENCES agent_surfaces(id) ON DELETE CASCADE\n      )",
  "CREATE TABLE agent_surface_approvals (\n        id TEXT PRIMARY KEY,\n        chat_id TEXT NOT NULL,\n        project_id TEXT,\n        agent_id TEXT NOT NULL,\n        surface_id TEXT NOT NULL,\n        action_id TEXT,\n        action_type TEXT NOT NULL,\n        kind TEXT NOT NULL,\n        scope_key TEXT NOT NULL,\n        title TEXT NOT NULL,\n        summary TEXT NOT NULL,\n        metadata_json TEXT NOT NULL DEFAULT '{}',\n        revoked_at TEXT,\n        created_at TEXT NOT NULL,\n        FOREIGN KEY(chat_id) REFERENCES chats(id) ON DELETE CASCADE,\n        FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE SET NULL,\n        FOREIGN KEY(surface_id) REFERENCES agent_surfaces(id) ON DELETE CASCADE\n      )",
  "CREATE TABLE agent_runtime_overrides (\n        scope TEXT NOT NULL CHECK(scope IN ('agent','firm','division')),\n        target_id TEXT NOT NULL,\n        label TEXT,\n        kind TEXT NOT NULL,\n        backend TEXT,\n        source TEXT,\n        model TEXT,\n        effort TEXT,\n        long_context INTEGER NOT NULL DEFAULT 0,\n        updated_at TEXT NOT NULL,\n        PRIMARY KEY(scope, target_id)\n      )",
  "CREATE TABLE run_history (\n        id TEXT PRIMARY KEY,\n        automation_id TEXT,\n        scheduled_for TEXT,\n        ran_at TEXT,\n        status TEXT,\n        skipped_count INTEGER DEFAULT 0,\n        error TEXT\n      , outcome TEXT, outcome_reason TEXT, acknowledged_at TEXT)",
  "CREATE TABLE automation_runs (\n        id TEXT PRIMARY KEY,\n        automation_id TEXT,\n        started_at TEXT,\n        last_activity_at TEXT,\n        status TEXT,\n        node_states_json TEXT,\n        occurrence_id TEXT,\n        graph_digest TEXT,\n        checkpoint_json TEXT,\n        resume_of_run_id TEXT,\n        dry_run INTEGER NOT NULL DEFAULT 0 CHECK(dry_run IN (0, 1))\n      , node_failures_json TEXT, resume_consumed_at TEXT)",
  "CREATE TABLE agent_evolution_proposals (\n        id TEXT PRIMARY KEY,\n        agent_id TEXT NOT NULL,\n        proposal_type TEXT NOT NULL,\n        summary TEXT NOT NULL,\n        target_path TEXT NOT NULL,\n        before_hash TEXT NOT NULL,\n        after_hash TEXT NOT NULL,\n        before_content TEXT NOT NULL,\n        after_content TEXT NOT NULL,\n        risk TEXT NOT NULL,\n        status TEXT NOT NULL,\n        source_json TEXT NOT NULL DEFAULT '{}',\n        decision_note TEXT,\n        last_error TEXT,\n        created_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL,\n        approved_at TEXT,\n        applied_at TEXT,\n        measured_at TEXT,\n        rolled_back_at TEXT\n      , operation_json TEXT)",
  "CREATE TABLE run_events (\n        id TEXT PRIMARY KEY,\n        run_id TEXT NOT NULL,\n        seq INTEGER NOT NULL,\n        ts TEXT NOT NULL,\n        kind TEXT NOT NULL,\n        chat_id TEXT,\n        automation_id TEXT,\n        node_id TEXT,\n        agent_id TEXT,\n        payload_json TEXT NOT NULL DEFAULT '{}',\n        UNIQUE(run_id, seq)\n      )",
  "CREATE TABLE failure_events (\n        id TEXT PRIMARY KEY,\n        run_id TEXT,\n        ts TEXT NOT NULL,\n        source TEXT NOT NULL,\n        chat_id TEXT,\n        automation_id TEXT,\n        node_id TEXT,\n        agent_id TEXT,\n        error_code TEXT,\n        error_message TEXT NOT NULL,\n        payload_json TEXT NOT NULL DEFAULT '{}'\n      )",
  "CREATE TABLE browser_sites (\n        id TEXT PRIMARY KEY,\n        site TEXT NOT NULL UNIQUE,\n        label TEXT,\n        username TEXT,\n        has_password INTEGER NOT NULL DEFAULT 0,\n        created_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL\n      )",
  "CREATE TABLE browser_sessions (\n        id TEXT PRIMARY KEY,\n        site TEXT NOT NULL,\n        status TEXT NOT NULL DEFAULT 'none',\n        captured_at TEXT,\n        note TEXT,\n        FOREIGN KEY(site) REFERENCES browser_sites(site) ON DELETE CASCADE\n      )",
  "CREATE TABLE browser_permissions (\n        id TEXT PRIMARY KEY,\n        site TEXT NOT NULL,\n        action_type TEXT NOT NULL,\n        decision TEXT NOT NULL,\n        created_at TEXT NOT NULL\n      )",
  "CREATE TABLE browser_action_logs (\n        id TEXT PRIMARY KEY,\n        ts TEXT NOT NULL,\n        site TEXT,\n        action TEXT NOT NULL,\n        target TEXT,\n        result TEXT,\n        approval TEXT,\n        meta TEXT\n      )",
  "CREATE TABLE agent_asset_versions (\n        agent_id TEXT PRIMARY KEY,\n        version INTEGER NOT NULL,\n        package_hash TEXT NOT NULL,\n        updated_at TEXT NOT NULL,\n        FOREIGN KEY(agent_id) REFERENCES installed_agents(id) ON DELETE CASCADE\n      )",
  "CREATE TABLE agent_evolution_receipts (\n        id TEXT PRIMARY KEY,\n        proposal_id TEXT NOT NULL,\n        agent_id TEXT NOT NULL,\n        action TEXT NOT NULL,\n        target_path TEXT NOT NULL,\n        version_before INTEGER NOT NULL,\n        version_after INTEGER NOT NULL,\n        target_hash_before TEXT NOT NULL,\n        target_hash_after TEXT NOT NULL,\n        package_hash_before TEXT NOT NULL,\n        package_hash_after TEXT NOT NULL,\n        created_at TEXT NOT NULL,\n        FOREIGN KEY(proposal_id) REFERENCES agent_evolution_proposals(id) ON DELETE CASCADE,\n        FOREIGN KEY(agent_id) REFERENCES installed_agents(id) ON DELETE CASCADE,\n        UNIQUE(proposal_id, action)\n      )",
  "CREATE TABLE hub_agent_bookmarks (\n            workspace_id TEXT NOT NULL,\n            slug TEXT NOT NULL,\n            entity_kind TEXT NOT NULL DEFAULT 'agent',\n            listing_json TEXT NOT NULL,\n            bookmarked_at TEXT NOT NULL,\n            server_updated_at TEXT,\n            sync_state TEXT NOT NULL DEFAULT 'clean'\n              CHECK(sync_state IN ('clean','pending_upsert','pending_delete')),\n            last_sync_error TEXT,\n            claim_workspace_id TEXT,\n            PRIMARY KEY(workspace_id, entity_kind, slug)\n          )",
  "CREATE TABLE experience_packs (\n        id TEXT PRIMARY KEY,\n        agent_id TEXT NOT NULL,\n        project_id TEXT,\n        project_path TEXT,\n        project_scope_key TEXT NOT NULL,\n        environment_key TEXT NOT NULL,\n        name TEXT NOT NULL,\n        description TEXT NOT NULL DEFAULT '',\n        base_package_hash TEXT,\n        -- 2축 좌표. 몸통(코어) 해시가 신원이고 부품 목록 해시는 실행 무결성이다.\n        -- axis_version 2 = 옛 한 축 기록, 3 = 두 축을 갖춘 기록. 상세는 REQUIRED_COLUMNS 주석.\n        axis_version INTEGER NOT NULL DEFAULT 2,\n        base_core_hash TEXT,\n        module_set_hash TEXT,\n        status TEXT NOT NULL DEFAULT 'active'\n          CHECK(status IN ('active','archived')),\n        created_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL, mcp_requirements_json TEXT NOT NULL DEFAULT '[]', base_agent_definition_id TEXT, base_agent_release_id TEXT, base_package_hash_version TEXT, environment_profile_json TEXT, auto_managed INTEGER NOT NULL DEFAULT 0 CHECK(auto_managed IN (0,1)),\n        FOREIGN KEY(agent_id) REFERENCES installed_agents(id) ON DELETE CASCADE\n      )",
  "CREATE TABLE experience_candidates (\n        id TEXT PRIMARY KEY,\n        pack_id TEXT NOT NULL,\n        agent_id TEXT NOT NULL,\n        project_scope_key TEXT NOT NULL,\n        environment_key TEXT NOT NULL,\n        source_memory_id TEXT NOT NULL,\n        summary TEXT NOT NULL,\n        task_terms_json TEXT NOT NULL DEFAULT '[]',\n        sensitivity TEXT NOT NULL\n          CHECK(sensitivity IN ('public','internal','private')),\n        confidence TEXT NOT NULL\n          CHECK(confidence IN ('high','medium','low')),\n        status TEXT NOT NULL DEFAULT 'candidate'\n          CHECK(status IN ('candidate','promoted','rejected')),\n        outcome_status TEXT NOT NULL DEFAULT 'unverified'\n          CHECK(outcome_status IN ('unverified','attested','verified','failed')),\n        public_safe INTEGER NOT NULL DEFAULT 0 CHECK(public_safe IN (0,1)),\n        created_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL,\n        promoted_at TEXT, auto_managed INTEGER NOT NULL DEFAULT 0 CHECK(auto_managed IN (0,1)), embedding_model TEXT, embedding_adapter TEXT, embedding_model_sha256 TEXT, embedding_content_hash TEXT, embedding_dimensions INTEGER, embedding_json TEXT, axis_version INTEGER NOT NULL DEFAULT 2, base_core_hash TEXT, module_set_hash TEXT,\n        FOREIGN KEY(pack_id) REFERENCES experience_packs(id) ON DELETE CASCADE,\n        FOREIGN KEY(agent_id) REFERENCES installed_agents(id) ON DELETE CASCADE,\n        UNIQUE(pack_id, source_memory_id)\n      )",
  "CREATE TABLE experience_promotion_receipts (\n        id TEXT PRIMARY KEY,\n        pack_id TEXT NOT NULL,\n        candidate_id TEXT NOT NULL,\n        agent_id TEXT NOT NULL,\n        action TEXT NOT NULL CHECK(action = 'promote'),\n        explicit_consent INTEGER NOT NULL CHECK(explicit_consent = 1),\n        verification_status TEXT NOT NULL CHECK(verification_status IN ('attested','verified')),\n        verification_method TEXT NOT NULL\n          CHECK(verification_method IN ('user-attested','local-run-receipt','local-test-receipt')),\n        evidence_hash TEXT NOT NULL,\n        public_safe INTEGER NOT NULL CHECK(public_safe IN (0,1)),\n        created_at TEXT NOT NULL,\n        FOREIGN KEY(pack_id) REFERENCES experience_packs(id) ON DELETE CASCADE,\n        FOREIGN KEY(candidate_id) REFERENCES experience_candidates(id) ON DELETE CASCADE,\n        FOREIGN KEY(agent_id) REFERENCES installed_agents(id) ON DELETE CASCADE,\n        UNIQUE(candidate_id, action)\n      )",
  "CREATE TABLE experience_export_intents (\n        id TEXT PRIMARY KEY,\n        pack_id TEXT NOT NULL,\n        agent_id TEXT NOT NULL,\n        visibility TEXT NOT NULL CHECK(visibility IN ('private','public')),\n        status TEXT NOT NULL DEFAULT 'local_intent' CHECK(status = 'local_intent'),\n        manifest_hash TEXT NOT NULL,\n        created_at TEXT NOT NULL,\n        FOREIGN KEY(pack_id) REFERENCES experience_packs(id) ON DELETE CASCADE,\n        FOREIGN KEY(agent_id) REFERENCES installed_agents(id) ON DELETE CASCADE\n      )",
  "CREATE TABLE experience_lineage_events (\n        id TEXT PRIMARY KEY,\n        pack_id TEXT NOT NULL,\n        release_id TEXT NOT NULL,\n        event_type TEXT NOT NULL CHECK(event_type IN ('promotion','export-intent')),\n        base_package_hash TEXT NOT NULL,\n        project_scope_key TEXT NOT NULL,\n        environment_key TEXT NOT NULL,\n        item_ids_json TEXT NOT NULL DEFAULT '[]',\n        task_bindings_json TEXT NOT NULL DEFAULT '[]',\n        mcp_requirements_json TEXT NOT NULL DEFAULT '[]',\n        evidence_bindings_json TEXT NOT NULL DEFAULT '[]',\n        supersedes_release_id TEXT,\n        source_fingerprint TEXT NOT NULL,\n        created_at TEXT NOT NULL,\n        FOREIGN KEY(pack_id) REFERENCES experience_packs(id) ON DELETE CASCADE,\n        UNIQUE(pack_id, release_id, event_type)\n      )",
  "CREATE TABLE experience_relation_nodes (\n        node_id TEXT PRIMARY KEY,\n        pack_id TEXT NOT NULL,\n        node_type TEXT NOT NULL\n          CHECK(node_type IN ('Pack','Release','Item','TaskTag','Environment','MCPRequirement','EvidenceReceipt')),\n        entity_ref TEXT NOT NULL,\n        project_scope_key TEXT NOT NULL,\n        environment_key TEXT NOT NULL,\n        base_package_hash TEXT NOT NULL,\n        normalized_value TEXT,\n        payload_json TEXT NOT NULL DEFAULT '{}',\n        source_fingerprint TEXT NOT NULL,\n        rebuilt_at TEXT NOT NULL,\n        FOREIGN KEY(pack_id) REFERENCES experience_packs(id) ON DELETE CASCADE,\n        UNIQUE(pack_id, node_type, entity_ref)\n      )",
  "CREATE TABLE experience_relation_index_state (\n        scope_key TEXT PRIMARY KEY CHECK(scope_key = 'shared'),\n        source_fingerprint TEXT NOT NULL,\n        rebuilt_at TEXT NOT NULL,\n        node_count INTEGER NOT NULL,\n        edge_count INTEGER NOT NULL\n      )",
  "CREATE TABLE experience_cloud_uploads (\n        id TEXT PRIMARY KEY,\n        pack_id TEXT NOT NULL,\n        requested_visibility TEXT NOT NULL\n          CHECK(requested_visibility IN ('private','public')),\n        bundle_id TEXT NOT NULL,\n        bundle_hash TEXT NOT NULL,\n        canonical_bundle_json TEXT NOT NULL,\n        idempotency_key TEXT NOT NULL UNIQUE,\n        remote_upload_id TEXT,\n        remote_revision TEXT,\n        remote_status TEXT NOT NULL\n          CHECK(remote_status IN (\n            'local-ready','saving-private','private-saved','requesting-verification',\n            'verification-requested','verification-pending','verified-private',\n            'public-active','conflict','offline','error','withdrawn','rejected'\n          )),\n        remote_error_code TEXT,\n        remote_error_message TEXT,\n        remote_receipt_json TEXT,\n        attempt_count INTEGER NOT NULL DEFAULT 0 CHECK(attempt_count >= 0),\n        created_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL,\n        FOREIGN KEY(pack_id) REFERENCES experience_packs(id) ON DELETE CASCADE,\n        UNIQUE(pack_id, bundle_hash, requested_visibility)\n      )",
  "CREATE TABLE experience_auto_intake_receipts (\n        id TEXT PRIMARY KEY,\n        agent_id TEXT NOT NULL,\n        pack_id TEXT,\n        candidate_id TEXT,\n        source_memory_hash TEXT NOT NULL,\n        status TEXT NOT NULL\n          CHECK(status IN ('candidate-created','blocked','skipped')),\n        memory_kind TEXT NOT NULL,\n        reason_codes_json TEXT NOT NULL DEFAULT '[]',\n        created_at TEXT NOT NULL, run_id TEXT NULL, redaction_count INTEGER NOT NULL DEFAULT 0,\n        FOREIGN KEY(agent_id) REFERENCES installed_agents(id) ON DELETE CASCADE,\n        FOREIGN KEY(pack_id) REFERENCES experience_packs(id) ON DELETE SET NULL,\n        FOREIGN KEY(candidate_id) REFERENCES experience_candidates(id) ON DELETE SET NULL,\n        UNIQUE(agent_id, source_memory_hash)\n      )",
  "CREATE TABLE installed_agent_hub_bindings (\n        installed_agent_id TEXT PRIMARY KEY,\n        agent_definition_id TEXT NOT NULL,\n        agent_release_id TEXT NOT NULL,\n        source TEXT NOT NULL CHECK(source IN ('hub-install','agent-cloud-restore')),\n        bound_at TEXT NOT NULL,\n        FOREIGN KEY(installed_agent_id) REFERENCES installed_agents(id) ON DELETE CASCADE,\n        UNIQUE(agent_definition_id, agent_release_id, installed_agent_id)\n      )",
  "CREATE TABLE taste_draft_candidates (\n        id TEXT PRIMARY KEY,\n        agent_id TEXT NOT NULL,\n        source_memory_id TEXT NOT NULL,\n        source_memory_hash TEXT NOT NULL,\n        project_scope_key TEXT NOT NULL,\n        environment_key TEXT NOT NULL,\n        base_package_hash TEXT NOT NULL\n          CHECK(length(base_package_hash) = 64 AND base_package_hash NOT GLOB '*[^0-9a-f]*'),\n        base_agent_definition_id TEXT,\n        base_agent_release_id TEXT,\n        sensitivity TEXT NOT NULL\n          CHECK(sensitivity IN ('public','internal','private')),\n        confidence TEXT NOT NULL\n          CHECK(confidence IN ('high','medium','low')),\n        axis_candidates_json TEXT NOT NULL DEFAULT '[]',\n        task_signatures_json TEXT NOT NULL DEFAULT '[]',\n        evidence_state TEXT NOT NULL DEFAULT 'pairwise-required'\n          CHECK(evidence_state = 'pairwise-required'),\n        status TEXT NOT NULL DEFAULT 'observation'\n          CHECK(status IN ('observation','rejected')),\n        created_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL,\n        FOREIGN KEY(agent_id) REFERENCES installed_agents(id) ON DELETE CASCADE,\n        UNIQUE(agent_id, source_memory_hash, base_package_hash)\n      )",
  "CREATE TABLE taste_chip_workflows (\n        workflow_id TEXT PRIMARY KEY,\n        draft_id TEXT NOT NULL UNIQUE,\n        agent_id TEXT NOT NULL,\n        base_package_hash TEXT NOT NULL,\n        base_agent_definition_id TEXT NOT NULL,\n        base_agent_release_id TEXT NOT NULL,\n        environment_key TEXT NOT NULL,\n        taste_style_id TEXT NOT NULL,\n        release_id TEXT NOT NULL UNIQUE,\n        title TEXT NOT NULL,\n        summary TEXT NOT NULL,\n        rule_statement TEXT NOT NULL,\n        axis TEXT NOT NULL,\n        task_signature TEXT NOT NULL,\n        contexts_json TEXT NOT NULL,\n        generalization_hash TEXT NOT NULL,\n        privacy_issue_codes_json TEXT NOT NULL DEFAULT '[]',\n        status TEXT NOT NULL CHECK(status IN ('proposal','confirmed','moderation-pending','ab-ready','error')),\n        confirmed_at TEXT,\n        preview_grants_json TEXT,\n        preview_names_json TEXT,\n        preview_digests_json TEXT,\n        preview_rights TEXT,\n        remote_preview_asset_ids_json TEXT,\n        remote_revision TEXT,\n        remote_error_code TEXT,\n        created_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL, preview_provenance_json TEXT,\n        FOREIGN KEY(draft_id) REFERENCES taste_draft_candidates(id) ON DELETE CASCADE,\n        FOREIGN KEY(agent_id) REFERENCES installed_agents(id) ON DELETE CASCADE\n      )",
  "CREATE TABLE experience_public_projections (\n        projection_id TEXT PRIMARY KEY,\n        pack_id TEXT NOT NULL UNIQUE,\n        agent_id TEXT NOT NULL,\n        base_package_hash TEXT NOT NULL\n          CHECK(length(base_package_hash) = 64 AND base_package_hash NOT GLOB '*[^0-9a-f]*'),\n        base_agent_definition_id TEXT NOT NULL,\n        base_agent_release_id TEXT NOT NULL,\n        environment_key TEXT NOT NULL,\n        source_bindings_json TEXT NOT NULL,\n        source_snapshot_hash TEXT NOT NULL\n          CHECK(length(source_snapshot_hash) = 64 AND source_snapshot_hash NOT GLOB '*[^0-9a-f]*'),\n        title TEXT NOT NULL,\n        instructions_json TEXT NOT NULL,\n        task_signatures_json TEXT NOT NULL,\n        environment_constraints_json TEXT NOT NULL,\n        proposal_hash TEXT NOT NULL\n          CHECK(length(proposal_hash) = 64 AND proposal_hash NOT GLOB '*[^0-9a-f]*'),\n        privacy_issue_codes_json TEXT NOT NULL DEFAULT '[]',\n        status TEXT NOT NULL CHECK(status IN ('proposal','confirmed')),\n        confirmation_hash TEXT,\n        confirmed_at TEXT,\n        created_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL,\n        FOREIGN KEY(pack_id) REFERENCES experience_packs(id) ON DELETE CASCADE,\n        FOREIGN KEY(agent_id) REFERENCES installed_agents(id) ON DELETE CASCADE,\n        CHECK(\n          (status = 'proposal' AND confirmation_hash IS NULL AND confirmed_at IS NULL) OR\n          (status = 'confirmed' AND length(confirmation_hash) = 64\n            AND confirmation_hash NOT GLOB '*[^0-9a-f]*' AND confirmed_at IS NOT NULL)\n        )\n      )",
  "CREATE TABLE experience_governance_relations (\n          relation_id TEXT PRIMARY KEY,\n          agent_id TEXT NOT NULL,\n          pack_id TEXT NOT NULL,\n          from_candidate_id TEXT NOT NULL,\n          to_candidate_id TEXT NOT NULL,\n          relation_type TEXT NOT NULL CHECK(relation_type IN ('supersedes','contradicts')),\n          reason TEXT NOT NULL,\n          created_at TEXT NOT NULL,\n          FOREIGN KEY(pack_id) REFERENCES experience_packs(id) ON DELETE CASCADE,\n          FOREIGN KEY(from_candidate_id) REFERENCES experience_candidates(id) ON DELETE CASCADE,\n          FOREIGN KEY(to_candidate_id) REFERENCES experience_candidates(id) ON DELETE CASCADE,\n          UNIQUE(from_candidate_id, to_candidate_id, relation_type)\n        )",
  "CREATE TABLE \"experience_relation_edges\" (\n                edge_id TEXT PRIMARY KEY,\n                pack_id TEXT NOT NULL,\n                from_node TEXT NOT NULL,\n                to_node TEXT NOT NULL,\n                edge_type TEXT NOT NULL\n                  CHECK(edge_type IN (\n                    'has_release','exact_base_binding','contains','applies_to_task',\n                    'applies_in_environment','requires_mcp','supports_mcp',\n                    'alternative_mcp','supported_by','supersedes','contradicts',\n                    'similar_to','similar_by_tag'\n                  )),\n                project_scope_key TEXT NOT NULL,\n                environment_key TEXT NOT NULL,\n                base_package_hash TEXT NOT NULL,\n                payload_json TEXT NOT NULL DEFAULT '{}',\n                source_fingerprint TEXT NOT NULL,\n                rebuilt_at TEXT NOT NULL,\n                FOREIGN KEY(pack_id) REFERENCES experience_packs(id) ON DELETE CASCADE,\n                FOREIGN KEY(from_node) REFERENCES experience_relation_nodes(node_id) ON DELETE CASCADE,\n                FOREIGN KEY(to_node) REFERENCES experience_relation_nodes(node_id) ON DELETE CASCADE\n              )",
  "CREATE TABLE memory_tickets (\n        ticket_id TEXT PRIMARY KEY,\n        turn_key TEXT NOT NULL UNIQUE,\n        turn_id TEXT,\n        run_id TEXT,\n        node_id TEXT,\n        chat_id TEXT,\n        agent_id TEXT,\n        project_id TEXT,\n        project_path_hash TEXT,\n        emitter_status TEXT NOT NULL\n          CHECK(emitter_status IN ('valid','empty','missing','malformed','read_only')),\n        candidate_count INTEGER NOT NULL DEFAULT 0 CHECK(candidate_count >= 0),\n        state TEXT NOT NULL DEFAULT 'received'\n          CHECK(state IN ('received','completed','read_only','failed')),\n        curator_mode TEXT NOT NULL DEFAULT 'policy'\n          CHECK(curator_mode IN ('semantic','policy','policy_fallback','read_only')),\n        curation_outcome TEXT NOT NULL DEFAULT 'no_candidates'\n          CHECK(curation_outcome IN ('decided','no_candidates','malformed_output','curator_failed','read_only')),\n        written_count INTEGER NOT NULL DEFAULT 0 CHECK(written_count >= 0),\n        deduped_count INTEGER NOT NULL DEFAULT 0 CHECK(deduped_count >= 0),\n        redacted_count INTEGER NOT NULL DEFAULT 0 CHECK(redacted_count >= 0),\n        session_count INTEGER NOT NULL DEFAULT 0 CHECK(session_count >= 0),\n        discarded_count INTEGER NOT NULL DEFAULT 0 CHECK(discarded_count >= 0),\n        failure_code TEXT,\n        created_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL\n      )",
  "CREATE TABLE memory_decisions (\n        decision_id TEXT PRIMARY KEY,\n        ticket_id TEXT NOT NULL,\n        candidate_index INTEGER NOT NULL CHECK(candidate_index >= 0),\n        content_hash TEXT NOT NULL\n          CHECK(length(content_hash) = 64 AND content_hash NOT GLOB '*[^0-9a-f]*'),\n        memory_kind TEXT NOT NULL,\n        proposed_scope TEXT NOT NULL,\n        resolved_scope TEXT NOT NULL,\n        action TEXT NOT NULL\n          CHECK(action IN ('written','deduped','redacted','session','discarded','deferred')),\n        reason_code TEXT NOT NULL,\n        target_memory_id TEXT,\n        confidence TEXT NOT NULL,\n        sensitivity TEXT NOT NULL,\n        curator_mode TEXT NOT NULL\n          CHECK(curator_mode IN ('semantic','policy','policy_fallback','read_only')),\n        created_at TEXT NOT NULL,\n        FOREIGN KEY(ticket_id) REFERENCES memory_tickets(ticket_id) ON DELETE CASCADE,\n        FOREIGN KEY(target_memory_id) REFERENCES memory_entries(id) ON DELETE SET NULL,\n        UNIQUE(ticket_id, candidate_index)\n      )",
  "CREATE TABLE memory_relation_edges (\n        relation_id TEXT PRIMARY KEY,\n        from_memory_id TEXT NOT NULL,\n        to_memory_id TEXT NOT NULL,\n        relation_type TEXT NOT NULL\n          CHECK(relation_type IN ('similar_to','supersedes','contradicts')),\n        score REAL,\n        owner_scope_key TEXT NOT NULL,\n        embedding_model TEXT,\n        embedding_adapter TEXT,\n        embedding_model_sha256 TEXT,\n        created_at TEXT NOT NULL,\n        FOREIGN KEY(from_memory_id) REFERENCES memory_entries(id) ON DELETE CASCADE,\n        FOREIGN KEY(to_memory_id) REFERENCES memory_entries(id) ON DELETE CASCADE,\n        CHECK(from_memory_id <> to_memory_id),\n        CHECK(score IS NULL OR (score >= -1.0 AND score <= 1.0)),\n        UNIQUE(from_memory_id, to_memory_id, relation_type)\n      )",
  "CREATE TABLE memory_episodes (\n        episode_id TEXT PRIMARY KEY,\n        ticket_id TEXT NOT NULL UNIQUE,\n        project_id TEXT,\n        project_path_hash TEXT,\n        agent_id TEXT,\n        chat_id TEXT,\n        summary TEXT,\n        summary_hash TEXT,\n        embedding_model TEXT,\n        embedding_adapter TEXT,\n        embedding_model_sha256 TEXT,\n        embedding_content_hash TEXT,\n        embedding_dimensions INTEGER,\n        embedding_json TEXT,\n        created_at TEXT NOT NULL,\n        FOREIGN KEY(ticket_id) REFERENCES memory_tickets(ticket_id) ON DELETE CASCADE,\n        CHECK(project_path_hash IS NULL OR\n          (length(project_path_hash) = 64 AND project_path_hash NOT GLOB '*[^0-9a-f]*')),\n        CHECK(summary_hash IS NULL OR\n          (length(summary_hash) = 64 AND summary_hash NOT GLOB '*[^0-9a-f]*'))\n      )",
  "CREATE TABLE tasks (\n        id TEXT PRIMARY KEY,\n        title TEXT NOT NULL DEFAULT '',\n        project_id TEXT,\n        firm_id TEXT,\n        status TEXT NOT NULL DEFAULT 'open',\n        created_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL,\n        archived_at TEXT,\n        origin_chat_id TEXT,\n        FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE SET NULL,\n        FOREIGN KEY(firm_id)    REFERENCES firms(id)    ON DELETE SET NULL\n      )",
  "CREATE TABLE task_agent_participants (\n        task_id TEXT NOT NULL,\n        agent_id TEXT,\n        agent_slug TEXT NOT NULL,\n        role TEXT,\n        first_seen_at TEXT NOT NULL,\n        last_seen_at TEXT NOT NULL,\n        PRIMARY KEY(task_id, agent_slug),\n        FOREIGN KEY(task_id)  REFERENCES tasks(id)            ON DELETE CASCADE,\n        FOREIGN KEY(agent_id) REFERENCES installed_agents(id) ON DELETE SET NULL\n      )",
  "CREATE TABLE agent_usage (\n        agent_key TEXT PRIMARY KEY,\n        kind TEXT NOT NULL,\n        first_used_at TEXT NOT NULL,\n        last_used_at TEXT NOT NULL,\n        use_count INTEGER NOT NULL DEFAULT 0\n      )",
  "CREATE TABLE \"borrowed_agent_careers_v76_legacy\" (\n        owner_scope_key TEXT NOT NULL,\n        entity_kind TEXT NOT NULL CHECK(entity_kind IN ('agent','team')),\n        slug TEXT NOT NULL,\n        first_used_at TEXT NOT NULL,\n        last_used_at TEXT NOT NULL,\n        use_count INTEGER NOT NULL DEFAULT 0 CHECK(use_count >= 0),\n        latest_runtime_json TEXT,\n        name_en TEXT,\n        name_ko TEXT,\n        tagline_en TEXT,\n        tagline_ko TEXT,\n        PRIMARY KEY(owner_scope_key, entity_kind, slug)\n      )",
  "CREATE TABLE \"borrowed_agent_career_runs_v76_legacy\" (\n        owner_scope_key TEXT NOT NULL,\n        entity_kind TEXT NOT NULL CHECK(entity_kind IN ('agent','team')),\n        slug TEXT NOT NULL,\n        run_id_hash TEXT NOT NULL,\n        recorded_at TEXT NOT NULL,\n        PRIMARY KEY(owner_scope_key, entity_kind, slug, run_id_hash),\n        FOREIGN KEY(owner_scope_key, entity_kind, slug)\n          REFERENCES \"borrowed_agent_careers_v76_legacy\"(owner_scope_key, entity_kind, slug)\n          ON DELETE CASCADE\n      )",
  "CREATE TABLE borrowed_agent_careers (\n        owner_scope_key TEXT NOT NULL,\n        entity_kind TEXT NOT NULL CHECK(entity_kind IN ('agent','team')),\n        agent_definition_id TEXT NOT NULL,\n        agent_release_id TEXT NOT NULL,\n        component_id TEXT NOT NULL DEFAULT '',\n        slug TEXT NOT NULL,\n        memory_key TEXT NOT NULL,\n        first_used_at TEXT NOT NULL,\n        last_used_at TEXT NOT NULL,\n        use_count INTEGER NOT NULL DEFAULT 0 CHECK(use_count >= 0),\n        latest_runtime_json TEXT,\n        name_en TEXT,\n        name_ko TEXT,\n        tagline_en TEXT,\n        tagline_ko TEXT,\n        PRIMARY KEY(\n          owner_scope_key, entity_kind, agent_definition_id,\n          agent_release_id, component_id\n        )\n      )",
  "CREATE TABLE borrowed_agent_career_runs (\n        owner_scope_key TEXT NOT NULL,\n        entity_kind TEXT NOT NULL CHECK(entity_kind IN ('agent','team')),\n        agent_definition_id TEXT NOT NULL,\n        agent_release_id TEXT NOT NULL,\n        component_id TEXT NOT NULL DEFAULT '',\n        run_id_hash TEXT NOT NULL,\n        recorded_at TEXT NOT NULL,\n        PRIMARY KEY(\n          owner_scope_key, entity_kind, agent_definition_id,\n          agent_release_id, component_id, run_id_hash\n        ),\n        FOREIGN KEY(\n          owner_scope_key, entity_kind, agent_definition_id,\n          agent_release_id, component_id\n        )\n          REFERENCES borrowed_agent_careers(\n            owner_scope_key, entity_kind, agent_definition_id,\n            agent_release_id, component_id\n          )\n          ON DELETE CASCADE\n      )",
  "CREATE TABLE model_roles (\n        role TEXT PRIMARY KEY CHECK(role IN ('orchestrator','worker','multimodal')),\n        kind TEXT NOT NULL,\n        backend TEXT,\n        source TEXT,\n        model TEXT,\n        effort TEXT,\n        long_context INTEGER NOT NULL DEFAULT 0 CHECK(long_context IN (0,1)),\n        inherit INTEGER NOT NULL DEFAULT 0 CHECK(inherit IN (0,1)),\n        updated_at TEXT NOT NULL, acp_agent_id TEXT, runtime_label TEXT,\n        CHECK(role = 'worker' OR inherit = 0)\n      )",
  "CREATE TABLE model_role_members (\n        role TEXT NOT NULL CHECK(role IN ('orchestrator','worker','multimodal')),\n        position INTEGER NOT NULL CHECK(position >= 1),\n        kind TEXT NOT NULL,\n        backend TEXT,\n        source TEXT,\n        model TEXT,\n        effort TEXT,\n        long_context INTEGER NOT NULL DEFAULT 0 CHECK(long_context IN (0,1)),\n        updated_at TEXT NOT NULL, acp_agent_id TEXT, runtime_label TEXT,\n        PRIMARY KEY(role, position)\n      )",
  "CREATE TABLE automation_sessions (\n        id TEXT PRIMARY KEY,\n        automation_id TEXT NOT NULL,\n        target_kind TEXT NOT NULL CHECK(target_kind IN ('host','agent','firm','hub')),\n        target_id TEXT NOT NULL,\n        ledger_chat_id TEXT NOT NULL UNIQUE REFERENCES chats(id) ON DELETE CASCADE,\n        created_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL,\n        UNIQUE(automation_id, target_kind, target_id)\n      )",
  "CREATE TABLE \"telegram_bindings\" (\n        id TEXT PRIMARY KEY,\n        target_kind TEXT NOT NULL CHECK(target_kind IN ('agent','firm','one')),\n        target_id TEXT NOT NULL,\n        telegram_chat_id TEXT,\n        telegram_chat_title TEXT,\n        bot_user_id INTEGER,\n        bot_username TEXT,\n        bot_display_name TEXT,\n        chat_session_id TEXT REFERENCES chats(id) ON DELETE SET NULL,\n        status TEXT NOT NULL,\n        enabled INTEGER NOT NULL DEFAULT 0,\n        last_update_id INTEGER NOT NULL DEFAULT 0,\n        last_error TEXT,\n        last_test_at TEXT,\n        created_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL,\n        automation_report_enabled INTEGER NOT NULL DEFAULT 0,\n        token_saved INTEGER NOT NULL DEFAULT 0,\n        token_fingerprint TEXT,\n        designated_project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,\n        designated_graph_id TEXT,\n        legacy_notice_at TEXT\n      , seat_id TEXT)",
  "CREATE TABLE automation_node_approvals (\n      automation_id TEXT NOT NULL,\n      occurrence_id TEXT NOT NULL,\n      node_id       TEXT NOT NULL,\n      decision      TEXT NOT NULL,\n      decided_at    TEXT NOT NULL,\n      decided_by    TEXT NOT NULL, scope TEXT NOT NULL DEFAULT 'once',\n      PRIMARY KEY (automation_id, occurrence_id, node_id)\n    )",
  "CREATE TABLE automation_eval_corrections (\n      automation_id  TEXT NOT NULL,\n      node_id        TEXT NOT NULL,\n      subject_preview TEXT NOT NULL,\n      corrected_verdict TEXT NOT NULL,\n      note           TEXT NOT NULL DEFAULT '',\n      created_at     TEXT NOT NULL,\n      PRIMARY KEY (automation_id, node_id, created_at)\n    )",
  "CREATE TABLE graph_run_journal (\n      run_id   TEXT NOT NULL,\n      seq      INTEGER NOT NULL,\n      ts       TEXT NOT NULL,\n      kind     TEXT NOT NULL,\n      node_id  TEXT,\n      payload_json TEXT,\n      PRIMARY KEY (run_id, seq)\n    )",
  "CREATE TABLE automation_graph_versions (\n      id            TEXT PRIMARY KEY,\n      automation_id TEXT NOT NULL,\n      saved_at      TEXT NOT NULL,\n      note          TEXT,\n      node_count    INTEGER NOT NULL DEFAULT 0,\n      graph_json    TEXT NOT NULL\n    )",
  "CREATE TABLE automation_strategy_revision_events (\n      id                    TEXT PRIMARY KEY,\n      automation_id         TEXT NOT NULL,\n      revision              INTEGER NOT NULL CHECK(revision >= 1),\n      previous_revision     INTEGER NOT NULL CHECK(previous_revision >= 0),\n      request_id            TEXT NOT NULL,\n      source_run_id         TEXT NOT NULL,\n      base_graph_digest     TEXT NOT NULL,\n      graph_digest          TEXT NOT NULL,\n      base_definition_digest TEXT NOT NULL,\n      definition_digest     TEXT NOT NULL,\n      strategy_digest       TEXT NOT NULL,\n      strategy_json         TEXT NOT NULL,\n      graph_patch_json      TEXT,\n      input_digest          TEXT NOT NULL,\n      receipt_json          TEXT NOT NULL,\n      created_at            TEXT NOT NULL,\n      UNIQUE(automation_id, revision),\n      UNIQUE(request_id)\n    )",
  "CREATE TABLE automation_run_inputs (\n      id            TEXT PRIMARY KEY,\n      automation_id TEXT NOT NULL,\n      payload_json  TEXT NOT NULL,\n      requested_by  TEXT NOT NULL,\n      created_at    TEXT NOT NULL,\n      consumed_at   TEXT,\n      consumed_run_id TEXT\n    )",
  "CREATE TABLE automation_approval_waits (\n      automation_id      TEXT NOT NULL,\n      node_id            TEXT NOT NULL,\n      first_requested_at TEXT NOT NULL,\n      PRIMARY KEY (automation_id, node_id)\n    )",
  "CREATE TABLE automation_trigger_events (\n        id TEXT PRIMARY KEY,\n        automation_id TEXT NOT NULL,\n        trigger_kind TEXT NOT NULL CHECK(trigger_kind IN ('fs','chain','webhook','poll','command')),\n        dedupe_key TEXT NOT NULL,\n        payload_json TEXT NOT NULL,\n        status TEXT NOT NULL DEFAULT 'pending'\n          CHECK(status IN ('pending','claimed','delivered','parked')),\n        attempt_count INTEGER NOT NULL DEFAULT 0 CHECK(attempt_count >= 0),\n        next_attempt_at TEXT NOT NULL,\n        claim_owner TEXT,\n        claimed_until TEXT,\n        run_id TEXT,\n        run_outcome TEXT CHECK(run_outcome IS NULL OR run_outcome IN\n          ('ok','partial','error','skipped','blocked','needs_input')),\n        last_error TEXT,\n        created_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL,\n        delivered_at TEXT, unknown_outcome_count INTEGER NOT NULL DEFAULT 0, unknown_outcome_signature TEXT,\n        FOREIGN KEY(automation_id) REFERENCES automations(id) ON DELETE CASCADE,\n        UNIQUE(automation_id, trigger_kind, dedupe_key),\n        CHECK(\n          (status = 'claimed' AND claim_owner IS NOT NULL AND claimed_until IS NOT NULL) OR\n          (status <> 'claimed' AND claim_owner IS NULL AND claimed_until IS NULL)\n        ),\n        CHECK((status = 'delivered' AND delivered_at IS NOT NULL) OR status <> 'delivered')\n      )",
  "CREATE TABLE chat_goal_contracts (\n      goal_id TEXT PRIMARY KEY,\n      chat_id TEXT NOT NULL,\n      objective TEXT,\n      acceptance_criteria_json TEXT NOT NULL DEFAULT '[]',\n      status TEXT NOT NULL DEFAULT 'active'\n        CHECK(status IN ('active','blocked','completed','cancelled')),\n      created_at TEXT NOT NULL,\n      updated_at TEXT NOT NULL,\n      completed_at TEXT,\n      FOREIGN KEY(chat_id) REFERENCES chats(id) ON DELETE CASCADE\n    )",
  "CREATE TABLE chat_message_attachments (\n      id TEXT PRIMARY KEY,\n      message_id TEXT NOT NULL,\n      chat_id TEXT NOT NULL,\n      name TEXT NOT NULL,\n      media_type TEXT NOT NULL,\n      size_bytes INTEGER NOT NULL CHECK(size_bytes > 0),\n      sha256 TEXT NOT NULL,\n      data BLOB NOT NULL,\n      created_at TEXT NOT NULL,\n      FOREIGN KEY(message_id) REFERENCES chat_messages(id) ON DELETE CASCADE,\n      FOREIGN KEY(chat_id) REFERENCES chats(id) ON DELETE CASCADE\n    )",
  "CREATE TABLE judgment_verdicts (\n      kind          TEXT NOT NULL,\n      signature     TEXT NOT NULL,\n      verdict       TEXT NOT NULL,\n      confidence    REAL NOT NULL DEFAULT 0,\n      reason        TEXT NOT NULL DEFAULT '',\n      created_at    TEXT NOT NULL,\n      last_hit_at   TEXT NOT NULL,\n      hits          INTEGER NOT NULL DEFAULT 1,\n      PRIMARY KEY (kind, signature)\n    )",
  "CREATE TABLE agent_architecture_migrations (\n      agent_id TEXT NOT NULL,\n      step_id TEXT NOT NULL,\n      architecture_version TEXT NOT NULL,\n      outcome TEXT NOT NULL CHECK(outcome IN ('applied','noop','failed')),\n      changed INTEGER NOT NULL DEFAULT 0,\n      detail TEXT,\n      applied_at TEXT NOT NULL,\n      PRIMARY KEY (agent_id, step_id)\n    )",
  "CREATE TABLE project_agent_rent_allow (\n      project_id TEXT NOT NULL,\n      slug TEXT NOT NULL,\n      allowed INTEGER NOT NULL DEFAULT 0,\n      updated_at TEXT NOT NULL,\n      PRIMARY KEY (project_id, slug)\n    )",
  "CREATE TABLE capability_grants (\n      id INTEGER PRIMARY KEY AUTOINCREMENT,\n      capability TEXT NOT NULL,\n      pattern TEXT,\n      decision TEXT NOT NULL CHECK(decision IN ('allow','deny')),\n      scope TEXT NOT NULL DEFAULT 'global',\n      source TEXT NOT NULL DEFAULT 'chip',\n      created_at TEXT NOT NULL,\n      -- v1 exact durable-consent binding. Legacy rows stay NULL/0 and keep\n      -- their historical scope semantics; new allow-always rows must carry\n      -- every identity component so an old grant cannot broaden a new one.\n      binding_version INTEGER NOT NULL DEFAULT 0,\n      user_identity TEXT,\n      workspace_identity TEXT,\n      requester_identity TEXT,\n      resource_identity TEXT,\n      permission_scope TEXT CHECK(permission_scope IS NULL OR permission_scope IN ('read','write','full')),\n      tool_identity TEXT,\n      -- G04: optional expiry (ISO, NULL = never) and the consent revision the grant was given under.\n      -- Also declared in REQUIRED_COLUMNS for installs that already have the table.\n      expires_at TEXT,\n      consent_revision INTEGER NOT NULL DEFAULT 0,\n      UNIQUE(capability, pattern, scope)\n    )",
  "CREATE TABLE one_org_members (\n      id TEXT PRIMARY KEY,\n      agent_slug TEXT NOT NULL,\n      installed_agent_id TEXT NOT NULL,\n      display_name TEXT,\n      icon TEXT NOT NULL DEFAULT 'one-puppy',\n      sort_order INTEGER NOT NULL DEFAULT 0,\n      source TEXT NOT NULL CHECK(source IN ('local','cloud','hub')),\n      lease_expires_at TEXT,\n      added_at TEXT NOT NULL,\n      updated_at TEXT NOT NULL,\n      archived_at TEXT,\n      status_kind TEXT NOT NULL DEFAULT 'new',\n      -- PRD §4.33 — 스키마에 사람이 읽는 문구(그것도 한 언어)를 박지 않는다.\n      -- 빈 값이면 투영이 로케일 표에서 \"아직 맡은 일 없음 / No work assigned yet\"을 만든다.\n      status_line TEXT NOT NULL DEFAULT '',\n      last_activity_at TEXT,\n      pending_count INTEGER NOT NULL DEFAULT 0,\n      pending_kind TEXT NOT NULL DEFAULT 'approval' CHECK(pending_kind IN ('approval','review','input')),\n      unread_count INTEGER NOT NULL DEFAULT 0,\n      unread_generation INTEGER NOT NULL DEFAULT 0,\n      credit_state TEXT NOT NULL DEFAULT 'unknown' CHECK(credit_state IN ('ok','insufficient','unknown')),\n      auto_select_tools INTEGER NOT NULL DEFAULT 1 CHECK(auto_select_tools IN (0,1)),\n      collaboration_style TEXT NOT NULL DEFAULT 'default' CHECK(collaboration_style IN ('default','concise','warm','direct')),\n      handover_note TEXT,\n      revision INTEGER NOT NULL DEFAULT 1\n    )",
  "CREATE TABLE one_org_completion_cache (\n      installed_agent_id TEXT PRIMARY KEY,\n      run_id TEXT,\n      summary_json TEXT NOT NULL,\n      updated_at TEXT NOT NULL\n    )",
  "CREATE TABLE one_taskforces (\n      id TEXT PRIMARY KEY,\n      chat_id TEXT NOT NULL UNIQUE,\n      title TEXT NOT NULL,\n      description TEXT NOT NULL DEFAULT '',\n      member_agent_ids_json TEXT NOT NULL DEFAULT '[]',\n      created_at TEXT NOT NULL,\n      updated_at TEXT NOT NULL,\n      revision INTEGER NOT NULL DEFAULT 1,\n      FOREIGN KEY(chat_id) REFERENCES chats(id) ON DELETE CASCADE\n    )",
  "CREATE TABLE invocation_steers (\n      id TEXT PRIMARY KEY,\n      chat_id TEXT NOT NULL,\n      original_run_id TEXT NOT NULL,\n      prompt_text TEXT NOT NULL,\n      prompt_hash TEXT NOT NULL,\n      request_json TEXT NOT NULL,\n      workspace_binding_json TEXT,\n      execution_context_json TEXT,\n      status TEXT NOT NULL CHECK(status IN ('queued','draining','started','cancelled','failed')),\n      drained_run_id TEXT,\n      recovery_state TEXT NOT NULL DEFAULT 'ready' CHECK(recovery_state IN ('ready','held')),\n      recovery_reason TEXT,\n      queued_at TEXT NOT NULL,\n      updated_at TEXT NOT NULL\n    )",
  "CREATE TABLE invocation_current_turn_steers (\n      intent_id TEXT PRIMARY KEY,\n      chat_id TEXT NOT NULL,\n      run_id TEXT NOT NULL,\n      prompt_text TEXT NOT NULL,\n      prompt_hash TEXT NOT NULL,\n      message_id TEXT NOT NULL,\n      binding_json TEXT NOT NULL,\n      status TEXT NOT NULL CHECK(status IN ('queued','dispatching','applied','rejected','uncertain')),\n      code TEXT,\n      created_at TEXT NOT NULL,\n      updated_at TEXT NOT NULL\n    )",
  "CREATE TABLE invocation_run_owners (\n      run_id TEXT PRIMARY KEY,\n      chat_id TEXT NOT NULL,\n      owner_id TEXT NOT NULL,\n      owner_kind TEXT NOT NULL CHECK(owner_kind IN ('desktop','daemon','terminal')),\n      lease_id TEXT NOT NULL UNIQUE,\n      state TEXT NOT NULL CHECK(state IN ('active','settling','released')),\n      created_at TEXT NOT NULL,\n      updated_at TEXT NOT NULL\n    )",
  "CREATE TABLE prompt_chat_start_intents (\n      intent_id TEXT PRIMARY KEY,\n      chat_id TEXT NOT NULL UNIQUE,\n      prompt_digest TEXT NOT NULL,\n      seed_only INTEGER NOT NULL CHECK(seed_only IN (0,1)),\n      created_at TEXT NOT NULL\n    )",
  "CREATE TABLE science_runtime_event_outbox (\n      delivery_id TEXT PRIMARY KEY,\n      run_id TEXT NOT NULL,\n      chat_id TEXT NOT NULL,\n      source_run_event_id TEXT NOT NULL UNIQUE,\n      source_sequence INTEGER NOT NULL CHECK(source_sequence >= 1),\n      source_kind TEXT NOT NULL,\n      source_event_sha256 TEXT NOT NULL CHECK(length(source_event_sha256) = 64),\n      event_json TEXT NOT NULL CHECK(length(event_json) BETWEEN 2 AND 262144),\n      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','delivered')),\n      created_at TEXT NOT NULL,\n      delivered_at TEXT,\n      UNIQUE(run_id, source_sequence),\n      CHECK((status = 'pending' AND delivered_at IS NULL) OR (status = 'delivered' AND delivered_at IS NOT NULL))\n    )",
  "CREATE TABLE one_artifact_bindings (\n      id TEXT PRIMARY KEY,\n      task_id TEXT NOT NULL,\n      task_version INTEGER NOT NULL,\n      bound_task_version INTEGER NOT NULL,\n      chat_id TEXT NOT NULL,\n      run_id TEXT NOT NULL,\n      manifest_id TEXT NOT NULL,\n      artifact_ref TEXT NOT NULL,\n      source_path TEXT NOT NULL,\n      kind TEXT NOT NULL,\n      mime_type TEXT NOT NULL,\n      size_bytes INTEGER NOT NULL,\n      file_dev TEXT NOT NULL,\n      file_ino TEXT NOT NULL,\n      file_mtime_ns TEXT NOT NULL,\n      file_ctime_ns TEXT NOT NULL,\n      sha256 TEXT NOT NULL,\n      created_at TEXT NOT NULL,\n      UNIQUE(task_id, chat_id, run_id, manifest_id, artifact_ref)\n    )",
  "CREATE TABLE plugin_builder_sessions (\n        id TEXT PRIMARY KEY,\n        chat_id TEXT NOT NULL,\n        slug TEXT,\n        phase TEXT NOT NULL CHECK(phase IN ('interview','draft','verify','install','prove','discarded')),\n        staging_dir TEXT,\n        answers_json TEXT,\n        gate_report_json TEXT,\n        seed_json TEXT NOT NULL,\n        created_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL\n      )",
  "CREATE TABLE one_seats (\n        id          TEXT PRIMARY KEY,\n        kind        TEXT NOT NULL CHECK(kind IN ('solo','group')),\n        title       TEXT NOT NULL DEFAULT '',\n        project_id  TEXT REFERENCES projects(id) ON DELETE SET NULL,\n        created_at  TEXT NOT NULL,\n        updated_at  TEXT NOT NULL,\n        archived_at TEXT\n      , dissolved_at TEXT)",
  "CREATE TABLE one_seat_occupants (\n        seat_id      TEXT NOT NULL REFERENCES one_seats(id) ON DELETE CASCADE,\n        slot         INTEGER NOT NULL DEFAULT 0,\n        agent_id     TEXT,\n        display_name TEXT NOT NULL DEFAULT '',\n        since        TEXT NOT NULL,\n        until        TEXT,\n        PRIMARY KEY (seat_id, slot, since)\n      )",
  "CREATE TABLE \"chats\" (\n            id TEXT PRIMARY KEY,\n            project_id TEXT,\n            title TEXT NOT NULL DEFAULT 'New chat',\n            created_at TEXT NOT NULL,\n            updated_at TEXT NOT NULL,\n            firm_id TEXT,\n            archived_at TEXT,\n            working_folder TEXT,\n            kind TEXT NOT NULL DEFAULT 'user',\n            parent_chat_id TEXT,\n            used_at TEXT,\n            continuous_mode INTEGER NOT NULL DEFAULT 0,\n            swarm_mode INTEGER NOT NULL DEFAULT 0,\n            last_viewed_at TEXT,\n            hired_agents TEXT,\n            origin_surface TEXT NOT NULL DEFAULT 'work',\n            runtime_selection_json TEXT,\n            goal_id TEXT,\n            seat_id TEXT,\n            agent_id TEXT, seat_label TEXT, seat_kind TEXT, participants_json TEXT,\n            FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE SET NULL,\n            FOREIGN KEY(seat_id) REFERENCES one_seats(id) ON DELETE CASCADE,\n            FOREIGN KEY(agent_id) REFERENCES installed_agents(id) ON DELETE SET NULL\n          )",
  "CREATE TABLE \"chat_runtime_sessions\" (\n                chat_id TEXT NOT NULL,\n                kind TEXT NOT NULL,\n                agent_id TEXT NOT NULL DEFAULT '',\n                session_id TEXT NOT NULL,\n                fingerprint TEXT NOT NULL,\n                updated_at TEXT NOT NULL,\n                reported_output_tokens INTEGER,\n                reported_input_tokens INTEGER,\n                reported_cached_input_tokens INTEGER,\n                PRIMARY KEY (chat_id, kind, agent_id),\n                FOREIGN KEY(chat_id) REFERENCES chats(id) ON DELETE CASCADE\n              )",
  "CREATE TABLE agent_identity_map (\n        -- CASCADE 다. 대응표는 **파생 데이터**이고 정본은 패키지의 agentId 다.\n        -- RESTRICT 로 두면 에이전트 삭제가 6곳에서 막힌다 — 사용자 삭제, 중복정리 2곳,\n        -- 설치 실패 롤백, One 멤버 생성 실패 롤백, 터미널 삭제. 롤백이 막히면\n        -- \"설치 실패\"가 \"설치 실패 + 복구 실패 + 유령 행\"이 된다.\n        local_id            TEXT PRIMARY KEY REFERENCES installed_agents(id) ON DELETE CASCADE,\n        -- 이름을 agent_id 로 두면 agent-dedupe 의 컬럼명 스윕에 걸린다. 값이 달라\n        -- 지금은 매칭이 0건이지만, 이름 우연에 기대는 구조 자체가 지뢰다.\n        immutable_agent_id  TEXT NOT NULL,\n        agent_version       INTEGER NOT NULL DEFAULT 1,\n        -- package: 패키지 agentlas.json 에서 읽음 (정본)\n        -- builtin-reserved: 앱에 구워진 에이전트 — 패키지가 없어 예약 네임스페이스를 쓴다\n        -- minted-local: 출처가 없어 이 기기에서 발급 (다음에 패키지를 받으면 package 가 이긴다)\n        mapping_source      TEXT NOT NULL,\n        bound_at            TEXT NOT NULL\n      )",
  "CREATE TABLE long_runs (\n        id TEXT PRIMARY KEY,\n        goal_id TEXT NOT NULL UNIQUE,\n        idempotency_key TEXT NOT NULL UNIQUE,\n        surface TEXT NOT NULL CHECK(surface IN ('one','work','science')),\n        execution_location TEXT NOT NULL DEFAULT 'desktop-local'\n          CHECK(execution_location IN ('desktop-local','web-hosted')),\n        root_chat_id TEXT,\n        project_id TEXT,\n        science_job_id TEXT,\n        objective TEXT NOT NULL,\n        acceptance_criteria_json TEXT NOT NULL DEFAULT '[]',\n        status TEXT NOT NULL CHECK(status IN (\n          'draft','queued','running','waiting_worker','waiting_tool','waiting_user',\n          'verifying','pausing','paused','blocked','completed','failed','cancelling','cancelled'\n        )),\n        pause_reason TEXT CHECK(pause_reason IS NULL OR pause_reason IN (\n          'user','agent_paused','app_closed','budget','runtime_unavailable','approval_required','crash_recovery'\n        )),\n        runtime_fallback_policy TEXT NOT NULL DEFAULT 'locked'\n          CHECK(runtime_fallback_policy IN ('locked','preapproved_safe')),\n        max_cycles INTEGER CHECK(max_cycles IS NULL OR max_cycles > 0),\n        max_cost_usd REAL CHECK(max_cost_usd IS NULL OR max_cost_usd >= 0),\n        wallclock_deadline TEXT,\n        max_workers INTEGER CHECK(max_workers IS NULL OR max_workers > 0),\n        cycle_count INTEGER NOT NULL DEFAULT 0 CHECK(cycle_count >= 0),\n        cost_used_usd REAL NOT NULL DEFAULT 0 CHECK(cost_used_usd >= 0),\n        last_progress_key TEXT,\n        stall_streak INTEGER NOT NULL DEFAULT 0 CHECK(stall_streak >= 0),\n        stall_window INTEGER NOT NULL DEFAULT 3 CHECK(stall_window > 0),\n        blocked_reason TEXT,\n        app_instance_id TEXT,\n        last_event_seq INTEGER NOT NULL DEFAULT 0 CHECK(last_event_seq >= 0),\n        version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),\n        created_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL,\n        started_at TEXT,\n        paused_at TEXT,\n        completed_at TEXT, host_owner_kind TEXT NOT NULL DEFAULT 'desktop'\n          CHECK(host_owner_kind IN ('desktop','daemon','hosted')),\n        FOREIGN KEY(root_chat_id) REFERENCES chats(id) ON DELETE SET NULL,\n        FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE SET NULL\n      )",
  "CREATE TABLE long_run_tasks (\n        run_id TEXT NOT NULL,\n        id TEXT NOT NULL,\n        parent_task_id TEXT,\n        title TEXT NOT NULL,\n        objective TEXT NOT NULL,\n        acceptance_criteria_json TEXT NOT NULL DEFAULT '[]',\n        dependency_ids_json TEXT NOT NULL DEFAULT '[]',\n        criterion_indices_json TEXT NOT NULL DEFAULT '[]',\n        state TEXT NOT NULL DEFAULT 'todo' CHECK(state IN (\n          'todo','doing','waiting_worker','waiting_tool','waiting_user',\n          'verifying','blocked','completed','failed','cancelled'\n        )),\n        assigned_worker_id TEXT,\n        attempt_count INTEGER NOT NULL DEFAULT 0 CHECK(attempt_count >= 0),\n        attempt_limit INTEGER CHECK(attempt_limit IS NULL OR attempt_limit > 0),\n        evidence_ref TEXT,\n        blocked_reason TEXT,\n        sort_order INTEGER NOT NULL DEFAULT 0,\n        created_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL,\n        completed_at TEXT,\n        PRIMARY KEY(run_id, id),\n        FOREIGN KEY(run_id) REFERENCES long_runs(id) ON DELETE CASCADE\n      )",
  "CREATE TABLE long_run_workers (\n        id TEXT PRIMARY KEY,\n        run_id TEXT NOT NULL,\n        parent_worker_id TEXT,\n        task_id TEXT,\n        role TEXT NOT NULL CHECK(role IN ('controller','specialist','verifier','executor','multimodal')),\n        agent_definition_id TEXT,\n        agent_release_json TEXT,\n        runtime_selection_json TEXT NOT NULL,\n        capability_descriptor_id TEXT,\n        workspace_binding_json TEXT NOT NULL,\n        permission_profile TEXT NOT NULL,\n        state TEXT NOT NULL CHECK(state IN (\n          'provisioning','idle','running','waiting','blocked','completed',\n          'failed','interrupted','cancelled'\n        )),\n        current_attempt INTEGER NOT NULL DEFAULT 0 CHECK(current_attempt >= 0),\n        last_heartbeat_at TEXT,\n        created_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL,\n        FOREIGN KEY(run_id) REFERENCES long_runs(id) ON DELETE CASCADE,\n        FOREIGN KEY(parent_worker_id) REFERENCES long_run_workers(id) ON DELETE SET NULL\n      )",
  "CREATE TABLE long_run_messages (\n        id TEXT PRIMARY KEY,\n        run_id TEXT NOT NULL,\n        from_worker_id TEXT NOT NULL,\n        to_worker_id TEXT NOT NULL,\n        kind TEXT NOT NULL CHECK(kind IN ('task','result','question','steer','cancel','receipt')),\n        body_ref TEXT NOT NULL,\n        artifact_refs_json TEXT NOT NULL DEFAULT '[]',\n        state TEXT NOT NULL DEFAULT 'queued'\n          CHECK(state IN ('queued','delivered','acknowledged','failed','cancelled')),\n        created_at TEXT NOT NULL,\n        delivered_at TEXT,\n        acknowledged_at TEXT,\n        FOREIGN KEY(run_id) REFERENCES long_runs(id) ON DELETE CASCADE,\n        FOREIGN KEY(from_worker_id) REFERENCES long_run_workers(id) ON DELETE CASCADE,\n        FOREIGN KEY(to_worker_id) REFERENCES long_run_workers(id) ON DELETE CASCADE\n      )",
  "CREATE TABLE long_run_verification_receipts (\n        id TEXT PRIMARY KEY,\n        run_id TEXT NOT NULL,\n        task_id TEXT,\n        criterion_index INTEGER NOT NULL CHECK(criterion_index >= 0),\n        verifier_worker_id TEXT,\n        verdict TEXT NOT NULL CHECK(verdict IN ('passed','failed','inconclusive')),\n        evidence_refs_json TEXT NOT NULL DEFAULT '[]',\n        artifact_refs_json TEXT NOT NULL DEFAULT '[]',\n        summary TEXT NOT NULL,\n        created_at TEXT NOT NULL,\n        FOREIGN KEY(run_id) REFERENCES long_runs(id) ON DELETE CASCADE,\n        FOREIGN KEY(verifier_worker_id) REFERENCES long_run_workers(id) ON DELETE SET NULL\n      )",
  "CREATE TABLE long_run_events (\n        run_id TEXT NOT NULL,\n        seq INTEGER NOT NULL CHECK(seq > 0),\n        kind TEXT NOT NULL,\n        actor_kind TEXT NOT NULL CHECK(actor_kind IN ('host','user','worker','runtime','tool','system')),\n        actor_id TEXT,\n        payload_json TEXT NOT NULL DEFAULT '{}',\n        occurred_at TEXT NOT NULL,\n        PRIMARY KEY(run_id, seq),\n        FOREIGN KEY(run_id) REFERENCES long_runs(id) ON DELETE CASCADE\n      )",
  "CREATE TABLE \"long_run_worker_attempts\" (\n        id TEXT PRIMARY KEY,\n        worker_id TEXT NOT NULL,\n        run_id TEXT NOT NULL,\n        task_id TEXT,\n        invocation_run_id TEXT,\n        attempt INTEGER NOT NULL CHECK(attempt > 0),\n        state TEXT NOT NULL CHECK(state IN (\n          'running','completed','failed','interrupted','cancelled','uncertain'\n        )),\n        runtime_selection_json TEXT NOT NULL,\n        native_coordinate_json TEXT,\n        continuity_capsule_json TEXT,\n        app_instance_id TEXT,\n        side_effect_state TEXT NOT NULL DEFAULT 'none'\n          CHECK(side_effect_state IN ('none','committed','uncertain')),\n        error_code TEXT,\n        error_message TEXT,\n        started_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL,\n        completed_at TEXT,\n        FOREIGN KEY(worker_id) REFERENCES long_run_workers(id) ON DELETE CASCADE,\n        FOREIGN KEY(run_id) REFERENCES long_runs(id) ON DELETE CASCADE,\n        UNIQUE(worker_id, attempt)\n      )",
  "CREATE TABLE long_run_domain_bindings (\n        long_run_id TEXT PRIMARY KEY,\n        domain TEXT NOT NULL CHECK(domain IN ('science')),\n        object_type TEXT NOT NULL CHECK(object_type IN ('loop_session')),\n        object_id TEXT NOT NULL,\n        external_project_id TEXT NOT NULL,\n        contract_id TEXT,\n        contract_version INTEGER CHECK(contract_version IS NULL OR contract_version > 0),\n        contract_content_sha256 TEXT,\n        object_version INTEGER NOT NULL CHECK(object_version > 0),\n        state_sha256 TEXT NOT NULL,\n        event_cursor INTEGER NOT NULL DEFAULT 0 CHECK(event_cursor >= 0),\n        projection_status TEXT NOT NULL DEFAULT 'current'\n          CHECK(projection_status IN ('current','stale','error')),\n        last_error TEXT,\n        synced_at TEXT NOT NULL,\n        FOREIGN KEY(long_run_id) REFERENCES long_runs(id) ON DELETE CASCADE,\n        UNIQUE(domain, object_type, object_id)\n      )",
  "CREATE TABLE chat_goal_revisions (\n          goal_id TEXT NOT NULL,\n          revision INTEGER NOT NULL CHECK(revision > 0),\n          source_message_id TEXT NOT NULL,\n          payload_json TEXT NOT NULL,\n          created_at TEXT NOT NULL,\n          PRIMARY KEY(goal_id, revision),\n          UNIQUE(goal_id, source_message_id),\n          FOREIGN KEY(goal_id) REFERENCES chat_goal_contracts(goal_id) ON DELETE CASCADE\n        )",
  "CREATE TABLE agent_surface_revisions (\n        surface_id TEXT NOT NULL,\n        revision INTEGER NOT NULL CHECK(revision > 0),\n        manifest_json TEXT NOT NULL,\n        reference_json TEXT NOT NULL,\n        created_at TEXT NOT NULL,\n        PRIMARY KEY(surface_id, revision),\n        FOREIGN KEY(surface_id) REFERENCES agent_surfaces(id) ON DELETE CASCADE\n      )",
  "CREATE TABLE media_operations (\n          id TEXT PRIMARY KEY,\n          modality TEXT NOT NULL CHECK(modality IN ('image','video','audio')),\n          provider_id TEXT NOT NULL,\n          model_id TEXT NOT NULL,\n          client_request_key TEXT NOT NULL UNIQUE,\n          input_digest TEXT NOT NULL,\n          intent_json TEXT NOT NULL,\n          spend_limit_usd REAL,\n          capabilities_json TEXT NOT NULL,\n          lifecycle TEXT NOT NULL CHECK(lifecycle IN ('submit_intent','submitting','provider_accepted','running','verifying','succeeded','failed','outcome_unknown')),\n          provider_operation_id TEXT,\n          provider_checkpoint_json TEXT,\n          provider_status TEXT,\n          cancellation TEXT NOT NULL CHECK(cancellation IN ('none','requested','confirmed','unconfirmed')),\n          cancel_requested_at TEXT,\n          cancel_confirmed_at TEXT,\n          result_path TEXT,\n          result_sha256 TEXT,\n          result_receipt_json TEXT,\n          failure_code TEXT,\n          failure_message TEXT,\n          poll_attempts INTEGER NOT NULL DEFAULT 0 CHECK(poll_attempts >= 0),\n          version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),\n          created_at TEXT NOT NULL,\n          updated_at TEXT NOT NULL,\n          CHECK(spend_limit_usd IS NULL OR spend_limit_usd >= 0),\n          CHECK((result_path IS NULL AND result_sha256 IS NULL AND result_receipt_json IS NULL)\n            OR (result_path IS NOT NULL AND result_sha256 IS NOT NULL AND result_receipt_json IS NOT NULL)),\n          CHECK(lifecycle != 'succeeded' OR result_path IS NOT NULL)\n        )",
  "CREATE TABLE media_operation_events (\n          operation_id TEXT NOT NULL,\n          sequence INTEGER NOT NULL CHECK(sequence > 0),\n          from_lifecycle TEXT,\n          to_lifecycle TEXT NOT NULL,\n          cancellation TEXT NOT NULL,\n          reason_code TEXT NOT NULL,\n          detail_json TEXT,\n          created_at TEXT NOT NULL,\n          PRIMARY KEY(operation_id, sequence),\n          FOREIGN KEY(operation_id) REFERENCES media_operations(id) ON DELETE CASCADE\n        )",
  "CREATE TABLE work_start_intents (\n          intent_id TEXT PRIMARY KEY,\n          input_digest TEXT NOT NULL,\n          project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,\n          chat_id TEXT NOT NULL UNIQUE REFERENCES chats(id) ON DELETE CASCADE,\n          task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,\n          prompt_text TEXT NOT NULL,\n          options_json TEXT NOT NULL CHECK(json_valid(options_json)),\n          runtime_selection_json TEXT NOT NULL CHECK(json_valid(runtime_selection_json)),\n          status TEXT NOT NULL CHECK(status IN ('queued','claimed','accepted','failed')),\n          claim_token TEXT,\n          error_code TEXT,\n          created_at TEXT NOT NULL,\n          updated_at TEXT NOT NULL\n        )",
  "CREATE TABLE office_task_context (\n          chat_id TEXT PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,\n          revision INTEGER NOT NULL,\n          receipt_json TEXT\n        )",
  "CREATE TABLE office_task_context_operations (\n          operation_id TEXT PRIMARY KEY,\n          request_sha256 TEXT NOT NULL,\n          receipt_json TEXT NOT NULL,\n          chat_id TEXT REFERENCES chats(id) ON DELETE CASCADE\n        )",
  "CREATE TABLE memory_forget_clock (\n          id INTEGER PRIMARY KEY CHECK(id = 1),\n          epoch INTEGER NOT NULL CHECK(epoch >= 0)\n        )",
  "CREATE TABLE memory_run_epochs (\n          run_id TEXT PRIMARY KEY,\n          intake_epoch INTEGER NOT NULL CHECK(intake_epoch >= 0),\n          captured_at TEXT NOT NULL\n        )",
  "CREATE TABLE memory_revocations (\n          revocation_id TEXT PRIMARY KEY,\n          owner_key TEXT NOT NULL\n            CHECK(length(owner_key) = 64 AND owner_key NOT GLOB '*[^0-9a-f]*'),\n          memory_kind TEXT NOT NULL,\n          content_hash TEXT NOT NULL\n            CHECK(length(content_hash) = 64 AND content_hash NOT GLOB '*[^0-9a-f]*'),\n          source_memory_id TEXT NOT NULL,\n          revoked_epoch INTEGER NOT NULL CHECK(revoked_epoch > 0),\n          revoked_at TEXT NOT NULL,\n          UNIQUE(owner_key, memory_kind, content_hash)\n        )",
  "CREATE TABLE memory_revocation_sources (\n          source_memory_id TEXT PRIMARY KEY,\n          revocation_id TEXT NOT NULL REFERENCES memory_revocations(revocation_id) ON DELETE CASCADE\n        )",
  "CREATE TABLE memory_episode_quarantines (\n          ticket_id TEXT PRIMARY KEY REFERENCES memory_tickets(ticket_id) ON DELETE CASCADE,\n          revocation_id TEXT NOT NULL REFERENCES memory_revocations(revocation_id) ON DELETE CASCADE,\n          reason TEXT NOT NULL CHECK(reason IN ('legacy-unlinked-dedup')),\n          created_at TEXT NOT NULL\n        )",
  "CREATE TABLE memory_revocation_cleanup_targets (\n        target_id TEXT PRIMARY KEY,\n        source_memory_id TEXT NOT NULL,\n        revocation_id TEXT REFERENCES memory_revocations(revocation_id) ON DELETE CASCADE,\n        target_kind TEXT NOT NULL CHECK(target_kind IN ('project-files','agent-nest-scan')),\n        target_ref TEXT NOT NULL,\n        target_ref_hash TEXT NOT NULL\n          CHECK(length(target_ref_hash) = 64 AND target_ref_hash NOT GLOB '*[^0-9a-f]*'),\n        state TEXT NOT NULL CHECK(state IN ('writing','registered','pending','leased','complete')),\n        lease_kind TEXT CHECK(lease_kind IN ('writer','cleanup')),\n        lease_token TEXT,\n        lease_expires_at TEXT,\n        attempt_count INTEGER NOT NULL DEFAULT 0 CHECK(attempt_count >= 0),\n        progress_cursor TEXT,\n        next_attempt_at TEXT,\n        last_error_code TEXT,\n        created_at TEXT NOT NULL,\n        updated_at TEXT NOT NULL,\n        completed_at TEXT,\n        UNIQUE(source_memory_id, target_kind, target_ref_hash),\n        CHECK(\n          (lease_kind IS NULL AND lease_token IS NULL AND lease_expires_at IS NULL)\n          OR (lease_kind IS NOT NULL AND lease_token IS NOT NULL AND lease_expires_at IS NOT NULL)\n        )\n      )",
  "CREATE TABLE invocation_admissions (\n          run_id TEXT PRIMARY KEY,\n          chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,\n          input_digest TEXT NOT NULL\n            CHECK(length(input_digest) = 64 AND input_digest NOT GLOB '*[^0-9a-f]*'),\n          digest_version TEXT NOT NULL CHECK(digest_version = 'main-canonical-json-v1'),\n          owner_process_epoch TEXT NOT NULL CHECK(length(owner_process_epoch) BETWEEN 1 AND 128),\n          status TEXT NOT NULL CHECK(status IN ('pending','admitted','rejected')),\n          pending_at TEXT NOT NULL,\n          updated_at TEXT NOT NULL,\n          admitted_at TEXT,\n          rejected_at TEXT,\n          rejection_reason_code TEXT,\n          CHECK(\n            (status = 'pending' AND admitted_at IS NULL AND rejected_at IS NULL AND rejection_reason_code IS NULL)\n            OR (status = 'admitted' AND admitted_at IS NOT NULL AND rejected_at IS NULL AND rejection_reason_code IS NULL)\n            OR (status = 'rejected' AND admitted_at IS NULL AND rejected_at IS NOT NULL AND rejection_reason_code IS NOT NULL)\n          )\n        )",
  "CREATE TABLE automation_strategy_proposals (\n          id                    TEXT PRIMARY KEY,\n          automation_id         TEXT NOT NULL,\n          source_run_id         TEXT NOT NULL,\n          request_id            TEXT NOT NULL UNIQUE,\n          actor                 TEXT NOT NULL CHECK(actor = 'main'),\n          input_digest          TEXT NOT NULL,\n          intent                TEXT NOT NULL CHECK(intent IN ('keep','change','schedule-change')),\n          rationale             TEXT NOT NULL,\n          conflict              TEXT NOT NULL CHECK(conflict IN ('within_scope','needs_user_approval','uncertain')),\n          state                  TEXT NOT NULL CHECK(state IN ('pending','approved','rejected','applied')),\n          source_graph_digest   TEXT NOT NULL,\n          current_graph_digest  TEXT NOT NULL,\n          expected_graph_digest TEXT NOT NULL,\n          current_definition_digest  TEXT NOT NULL,\n          expected_definition_digest TEXT NOT NULL,\n          goal_bound            INTEGER NOT NULL CHECK(goal_bound IN (0,1)),\n          expected_revision     INTEGER NOT NULL CHECK(expected_revision >= 0),\n          strategy_json         TEXT,\n          graph_patch_json       TEXT,\n          receipt_json           TEXT NOT NULL,\n          created_at             TEXT NOT NULL,\n          updated_at             TEXT NOT NULL\n        )",
  "CREATE TABLE one_preflight_submissions (\n          submission_id TEXT PRIMARY KEY,\n          chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,\n          prompt_digest TEXT NOT NULL CHECK(length(prompt_digest) = 64),\n          runtime_digest TEXT NOT NULL CHECK(length(runtime_digest) = 64),\n          runtime_selection_json TEXT,\n          owner_process_epoch TEXT NOT NULL,\n          state TEXT NOT NULL CHECK(state IN ('open','reserved','bound','held','cancelled')),\n          parent_run_id TEXT UNIQUE,\n          steer_template_json TEXT,\n          created_at TEXT NOT NULL,\n          updated_at TEXT NOT NULL,\n          CHECK((state = 'open' AND parent_run_id IS NULL AND steer_template_json IS NULL)\n            OR (state = 'reserved' AND parent_run_id IS NOT NULL AND steer_template_json IS NOT NULL)\n            OR (state = 'bound' AND parent_run_id IS NOT NULL AND steer_template_json IS NOT NULL)\n            OR state IN ('held','cancelled'))\n        )",
  "CREATE TABLE one_preflight_steers (\n          steer_id TEXT PRIMARY KEY,\n          submission_id TEXT NOT NULL REFERENCES one_preflight_submissions(submission_id) ON DELETE CASCADE,\n          chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,\n          prompt_text TEXT NOT NULL,\n          prompt_digest TEXT NOT NULL CHECK(length(prompt_digest) = 64),\n          status TEXT NOT NULL CHECK(status IN ('queued','claimed','attached','held','cancelled')),\n          parent_run_id TEXT,\n          created_at TEXT NOT NULL,\n          updated_at TEXT NOT NULL,\n          CHECK((status = 'queued' AND parent_run_id IS NULL)\n            OR (status IN ('claimed','attached') AND parent_run_id IS NOT NULL)\n            OR status IN ('held','cancelled'))\n        )",
  "CREATE INDEX idx_chat_messages_chat_created\n        ON chat_messages(chat_id, created_at)",
  "CREATE INDEX idx_firms_installed ON firms(installed_at DESC)",
  "CREATE INDEX idx_agent_mcp_agent ON agent_mcp_servers(agent_id)",
  "CREATE INDEX idx_memory_path ON memory_entries(project_path, superseded_at)",
  "CREATE INDEX idx_memory_scope ON memory_entries(scope, superseded_at)",
  "CREATE INDEX idx_memory_chat ON memory_entries(chat_id)",
  "CREATE INDEX idx_memory_agent ON memory_entries(agent_id, superseded_at)",
  "CREATE INDEX idx_automations_due ON automations(enabled, next_run_at)",
  "CREATE INDEX idx_agent_apps_chat_updated\n        ON agent_apps(chat_id, updated_at DESC)",
  "CREATE INDEX idx_agent_apps_surface\n        ON agent_apps(chat_id, surface_id, updated_at DESC)",
  "CREATE UNIQUE INDEX idx_agent_apps_root\n        ON agent_apps(root_path)",
  "CREATE INDEX idx_agent_app_ops_app_created\n        ON agent_app_operations(app_id, created_at DESC)",
  "CREATE INDEX idx_agent_tools_chat_updated\n        ON agent_tools(chat_id, updated_at DESC)",
  "CREATE INDEX idx_agent_tools_surface\n        ON agent_tools(chat_id, surface_id, requested_tool_id, updated_at DESC)",
  "CREATE UNIQUE INDEX idx_agent_tools_root\n        ON agent_tools(root_path)",
  "CREATE INDEX idx_agent_tool_ops_tool_created\n        ON agent_tool_operations(tool_id, created_at DESC)",
  "CREATE INDEX idx_agent_surfaces_chat_updated\n        ON agent_surfaces(chat_id, updated_at DESC)",
  "CREATE INDEX idx_agent_surfaces_domain_updated\n        ON agent_surfaces(domain, updated_at DESC)",
  "CREATE INDEX idx_agent_surfaces_project_updated\n        ON agent_surfaces(project_id, updated_at DESC)",
  "CREATE INDEX idx_agent_surface_asset_packs_chat_updated\n        ON agent_surface_asset_packs(chat_id, updated_at DESC)",
  "CREATE INDEX idx_agent_surface_asset_packs_surface_updated\n        ON agent_surface_asset_packs(chat_id, surface_id, updated_at DESC)",
  "CREATE UNIQUE INDEX idx_agent_surface_asset_packs_root\n        ON agent_surface_asset_packs(root_path)",
  "CREATE INDEX idx_agent_surface_asset_pack_ops_pack_created\n        ON agent_surface_asset_pack_operations(pack_id, created_at DESC)",
  "CREATE INDEX idx_agent_surface_jobs_chat_updated\n        ON agent_surface_jobs(chat_id, updated_at DESC)",
  "CREATE INDEX idx_agent_surface_jobs_surface_updated\n        ON agent_surface_jobs(surface_id, updated_at DESC)",
  "CREATE INDEX idx_agent_surface_jobs_status_updated\n        ON agent_surface_jobs(status, updated_at DESC)",
  "CREATE INDEX idx_agent_surface_events_surface_created\n        ON agent_surface_events(surface_id, created_at DESC)",
  "CREATE INDEX idx_agent_surface_events_chat_created\n        ON agent_surface_events(chat_id, created_at DESC)",
  "CREATE INDEX idx_installed_agents_visibility ON installed_agents(visibility, installed_at DESC)",
  "CREATE INDEX idx_agent_surface_approvals_surface_created\n        ON agent_surface_approvals(surface_id, created_at DESC)",
  "CREATE INDEX idx_agent_surface_approvals_scope_active\n        ON agent_surface_approvals(surface_id, scope_key, revoked_at, created_at DESC)",
  "CREATE INDEX idx_agent_runtime_overrides_updated\n        ON agent_runtime_overrides(updated_at DESC)",
  "CREATE INDEX idx_run_history_automation ON run_history(automation_id)",
  "CREATE INDEX idx_automation_runs_auto\n      ON automation_runs(automation_id, started_at)",
  "CREATE INDEX idx_agent_evolution_agent_status\n        ON agent_evolution_proposals(agent_id, status, updated_at DESC)",
  "CREATE INDEX idx_agent_evolution_created\n        ON agent_evolution_proposals(created_at DESC)",
  "CREATE INDEX idx_run_events_ts\n        ON run_events(ts DESC)",
  "CREATE INDEX idx_run_events_automation\n        ON run_events(automation_id, ts DESC)",
  "CREATE INDEX idx_failure_events_ts\n        ON failure_events(ts DESC)",
  "CREATE INDEX idx_failure_events_run\n        ON failure_events(run_id, ts DESC)",
  "CREATE INDEX idx_failure_events_automation\n        ON failure_events(automation_id, ts DESC)",
  "CREATE UNIQUE INDEX idx_browser_sessions_site ON browser_sessions(site)",
  "CREATE UNIQUE INDEX idx_browser_perm_site_action\n        ON browser_permissions(site, action_type)",
  "CREATE INDEX idx_browser_logs_ts ON browser_action_logs(ts DESC)",
  "CREATE INDEX idx_agent_evolution_receipts_agent\n        ON agent_evolution_receipts(agent_id, created_at DESC)",
  "CREATE INDEX idx_agent_evolution_receipts_proposal\n        ON agent_evolution_receipts(proposal_id, created_at ASC)",
  "CREATE INDEX idx_hub_agent_bookmarks_workspace_time\n          ON hub_agent_bookmarks(workspace_id, bookmarked_at DESC)",
  "CREATE INDEX idx_hub_agent_bookmarks_outbox\n          ON hub_agent_bookmarks(workspace_id, sync_state, bookmarked_at ASC)",
  "CREATE INDEX idx_experience_packs_agent_scope\n        ON experience_packs(agent_id, project_scope_key, environment_key, updated_at DESC)",
  "CREATE INDEX idx_experience_candidates_retrieval\n        ON experience_candidates(agent_id, project_scope_key, environment_key, status, outcome_status, updated_at DESC)",
  "CREATE INDEX idx_experience_candidates_pack\n        ON experience_candidates(pack_id, created_at DESC)",
  "CREATE INDEX idx_experience_receipts_pack\n        ON experience_promotion_receipts(pack_id, created_at DESC)",
  "CREATE INDEX idx_experience_export_intents_pack\n        ON experience_export_intents(pack_id, created_at DESC)",
  "CREATE INDEX idx_experience_lineage_pack_created\n        ON experience_lineage_events(pack_id, created_at ASC, id ASC)",
  "CREATE INDEX idx_experience_relation_nodes_scope\n        ON experience_relation_nodes(project_scope_key, environment_key, base_package_hash, node_type)",
  "CREATE INDEX idx_experience_relation_nodes_pack_type\n        ON experience_relation_nodes(pack_id, node_type, normalized_value)",
  "CREATE INDEX idx_experience_cloud_uploads_pack\n        ON experience_cloud_uploads(pack_id, updated_at DESC)",
  "CREATE UNIQUE INDEX idx_experience_cloud_uploads_remote\n        ON experience_cloud_uploads(remote_upload_id)\n        WHERE remote_upload_id IS NOT NULL",
  "CREATE INDEX idx_experience_cloud_uploads_recovery\n        ON experience_cloud_uploads(remote_status, updated_at ASC)",
  "CREATE UNIQUE INDEX idx_experience_auto_pack_exact\n        ON experience_packs(agent_id, project_scope_key, environment_key, base_package_hash)\n        WHERE auto_managed = 1 AND status = 'active'",
  "CREATE INDEX idx_experience_auto_intake_agent_status\n        ON experience_auto_intake_receipts(agent_id, status, created_at DESC)",
  "CREATE INDEX idx_run_events_agent_ts ON run_events(agent_id, ts DESC)",
  "CREATE INDEX idx_failure_events_agent_ts ON failure_events(agent_id, ts DESC)",
  "CREATE INDEX idx_run_events_agent_kind_ts\n          ON run_events(agent_id, kind, ts DESC)",
  "CREATE INDEX idx_installed_agent_hub_binding_exact\n        ON installed_agent_hub_bindings(agent_definition_id, agent_release_id)",
  "CREATE INDEX idx_taste_drafts_agent_status\n        ON taste_draft_candidates(agent_id, status, updated_at DESC)",
  "CREATE INDEX idx_taste_drafts_exact_base\n        ON taste_draft_candidates(agent_id, base_package_hash, project_scope_key, environment_key)",
  "CREATE INDEX idx_taste_chip_workflows_agent_status\n        ON taste_chip_workflows(agent_id, status, updated_at DESC)",
  "CREATE INDEX idx_experience_public_projection_agent_status\n        ON experience_public_projections(agent_id, status, updated_at DESC)",
  "CREATE INDEX idx_experience_public_projection_exact_base\n        ON experience_public_projections(\n          base_agent_definition_id, base_agent_release_id, base_package_hash, environment_key\n        )",
  "CREATE INDEX idx_experience_governance_pack\n          ON experience_governance_relations(pack_id, relation_type, created_at ASC)",
  "CREATE INDEX idx_experience_relation_edges_scope\n                ON experience_relation_edges(project_scope_key, environment_key, base_package_hash, edge_type)",
  "CREATE INDEX idx_experience_relation_edges_from\n                ON experience_relation_edges(pack_id, from_node, edge_type)",
  "CREATE INDEX idx_experience_relation_edges_to\n                ON experience_relation_edges(pack_id, to_node, edge_type)",
  "CREATE INDEX idx_memory_tickets_project_created\n        ON memory_tickets(project_id, created_at DESC)",
  "CREATE INDEX idx_memory_tickets_agent_created\n        ON memory_tickets(agent_id, created_at DESC)",
  "CREATE INDEX idx_memory_tickets_status_created\n        ON memory_tickets(emitter_status, state, created_at DESC)",
  "CREATE INDEX idx_memory_decisions_ticket_action\n        ON memory_decisions(ticket_id, action, candidate_index)",
  "CREATE INDEX idx_memory_relation_from\n        ON memory_relation_edges(from_memory_id, relation_type, score DESC)",
  "CREATE INDEX idx_memory_relation_to\n        ON memory_relation_edges(to_memory_id, relation_type, score DESC)",
  "CREATE INDEX idx_memory_relation_owner\n        ON memory_relation_edges(owner_scope_key, relation_type, score DESC)",
  "CREATE INDEX idx_memory_episodes_project_created\n        ON memory_episodes(project_id, created_at DESC)",
  "CREATE INDEX idx_memory_episodes_project_path_created\n        ON memory_episodes(project_path_hash, created_at DESC)",
  "CREATE INDEX idx_memory_episodes_agent_created\n        ON memory_episodes(agent_id, created_at DESC)",
  "CREATE INDEX idx_automation_runs_occurrence\n      ON automation_runs(automation_id, occurrence_id, started_at)",
  "CREATE INDEX idx_tasks_updated ON tasks(updated_at DESC)",
  "CREATE INDEX idx_tasks_project_updated ON tasks(project_id, updated_at DESC)",
  "CREATE INDEX idx_tasks_firm_updated ON tasks(firm_id, updated_at DESC)",
  "CREATE INDEX idx_tasks_origin_chat ON tasks(origin_chat_id)",
  "CREATE INDEX idx_task_participants_agent ON task_agent_participants(agent_id)",
  "CREATE INDEX idx_experience_auto_intake_run\n          ON experience_auto_intake_receipts(agent_id, run_id)\n          WHERE run_id IS NOT NULL",
  "CREATE INDEX idx_installed_agents_parent_team ON installed_agents(parent_team_id) WHERE parent_team_id IS NOT NULL",
  "CREATE UNIQUE INDEX idx_borrowed_agent_careers_owner_memory\n        ON borrowed_agent_careers(owner_scope_key, memory_key)",
  "CREATE INDEX idx_borrowed_agent_careers_owner_recent\n        ON borrowed_agent_careers(owner_scope_key, last_used_at DESC)",
  "CREATE INDEX idx_automation_sessions_owner\n        ON automation_sessions(automation_id, updated_at DESC)",
  "CREATE INDEX idx_telegram_bindings_target\n        ON telegram_bindings(target_kind, target_id)",
  "CREATE INDEX idx_telegram_bindings_chat\n        ON telegram_bindings(telegram_chat_id)",
  "CREATE INDEX idx_telegram_bindings_enabled\n        ON telegram_bindings(enabled, status)",
  "CREATE INDEX idx_telegram_bindings_automation_report\n        ON telegram_bindings(automation_report_enabled, enabled, telegram_chat_id)",
  "CREATE INDEX idx_automation_node_approvals_node ON automation_node_approvals(automation_id, node_id, decided_at)",
  "CREATE INDEX idx_graph_run_journal_run ON graph_run_journal(run_id, seq)",
  "CREATE INDEX idx_automation_graph_versions ON automation_graph_versions(automation_id, saved_at DESC)",
  "CREATE INDEX idx_automation_strategy_revision_events_latest ON automation_strategy_revision_events(automation_id, revision DESC)",
  "CREATE INDEX idx_automation_run_inputs_pending ON automation_run_inputs(automation_id, consumed_at, created_at)",
  "CREATE INDEX idx_automation_trigger_events_due\n          ON automation_trigger_events(status, next_attempt_at, created_at)",
  "CREATE INDEX idx_automation_trigger_events_automation\n          ON automation_trigger_events(automation_id, status, created_at)",
  "CREATE INDEX idx_automation_trigger_events_run\n          ON automation_trigger_events(run_id) WHERE run_id IS NOT NULL",
  "CREATE INDEX idx_run_events_chat_kind_ts\n          ON run_events(chat_id, kind, ts DESC)",
  "CREATE INDEX idx_run_events_kind_ts\n          ON run_events(kind, ts DESC)",
  "CREATE INDEX idx_run_events_prompt_bound_run\n          ON run_events(run_id, seq) WHERE kind = 'invoke_prompt_bound'",
  "CREATE UNIQUE INDEX idx_chat_goal_contracts_active_chat\n      ON chat_goal_contracts(chat_id)\n      WHERE status = 'active'",
  "CREATE INDEX idx_chat_message_attachments_message\n      ON chat_message_attachments(message_id, created_at, id)",
  "CREATE INDEX idx_experience_packs_core_axis\n                  ON experience_packs(agent_id, project_scope_key, environment_key, base_core_hash)",
  "CREATE INDEX idx_judgment_verdicts_recency ON judgment_verdicts(last_hit_at)",
  "CREATE INDEX idx_agent_architecture_migrations_step\n      ON agent_architecture_migrations(step_id, outcome)",
  "CREATE INDEX idx_capability_grants_scope ON capability_grants(scope)",
  "CREATE INDEX idx_capability_grants_exact_binding\n      ON capability_grants(\n        binding_version, user_identity, workspace_identity,\n        requester_identity, resource_identity, permission_scope\n      )",
  "CREATE INDEX idx_one_org_members_order\n      ON one_org_members(archived_at, sort_order, added_at)",
  "CREATE INDEX idx_one_org_members_agent\n      ON one_org_members(installed_agent_id)",
  "CREATE INDEX idx_one_taskforces_updated\n      ON one_taskforces(updated_at DESC)",
  "CREATE INDEX idx_invocation_steers_queue\n      ON invocation_steers(status, queued_at, id)",
  "CREATE INDEX idx_invocation_steers_chat\n      ON invocation_steers(chat_id, queued_at, id)",
  "CREATE INDEX idx_current_turn_steers_chat\n      ON invocation_current_turn_steers(chat_id, created_at, intent_id)",
  "CREATE UNIQUE INDEX idx_invocation_active_owner_chat\n      ON invocation_run_owners(chat_id) WHERE state IN ('active','settling')",
  "CREATE INDEX idx_prompt_chat_start_chat\n      ON prompt_chat_start_intents(chat_id)",
  "CREATE INDEX idx_science_runtime_event_outbox_pending\n      ON science_runtime_event_outbox(status, created_at, delivery_id)",
  "CREATE INDEX idx_science_runtime_event_outbox_run\n      ON science_runtime_event_outbox(run_id, source_sequence)",
  "CREATE INDEX idx_one_artifact_binding_exact\n      ON one_artifact_bindings(task_id, chat_id, run_id, manifest_id, artifact_ref)",
  "CREATE INDEX idx_one_artifact_binding_chat\n      ON one_artifact_bindings(chat_id, created_at)",
  "CREATE INDEX idx_plugin_builder_sessions_chat_updated\n        ON plugin_builder_sessions(chat_id, updated_at DESC)",
  "CREATE INDEX idx_plugin_builder_sessions_slug_phase\n        ON plugin_builder_sessions(slug, phase)",
  "CREATE UNIQUE INDEX idx_telegram_bindings_one_room\n        ON telegram_bindings(telegram_chat_id)\n        WHERE target_kind = 'one' AND telegram_chat_id IS NOT NULL",
  "CREATE INDEX idx_one_seats_updated ON one_seats(updated_at DESC)",
  "CREATE UNIQUE INDEX idx_seat_occupants_current\n        ON one_seat_occupants(seat_id, slot) WHERE until IS NULL",
  "CREATE INDEX idx_seat_occupants_agent\n        ON one_seat_occupants(agent_id) WHERE agent_id IS NOT NULL",
  "CREATE INDEX idx_chats_updated ON chats(updated_at DESC)",
  "CREATE INDEX idx_chats_project_updated\n        ON chats(project_id, updated_at DESC)",
  "CREATE INDEX idx_chats_firm_updated ON chats(firm_id, updated_at DESC)",
  "CREATE INDEX idx_chats_archived_updated ON chats(archived_at, updated_at DESC)",
  "CREATE INDEX idx_chats_parent ON chats(parent_chat_id)",
  "CREATE INDEX idx_chats_used_updated ON chats(used_at, updated_at DESC)",
  "CREATE INDEX idx_chats_seat_updated ON chats(seat_id, updated_at DESC)",
  "CREATE INDEX idx_occupants_seat_time ON one_seat_occupants(seat_id, since)",
  "CREATE INDEX idx_agent_identity_map_agent ON agent_identity_map(immutable_agent_id)",
  "CREATE INDEX idx_agent_identity_map_source ON agent_identity_map(mapping_source)",
  "CREATE INDEX idx_long_runs_status_updated\n        ON long_runs(status, updated_at DESC)",
  "CREATE INDEX idx_long_runs_surface_updated\n        ON long_runs(surface, updated_at DESC)",
  "CREATE INDEX idx_long_runs_chat\n        ON long_runs(root_chat_id, updated_at DESC) WHERE root_chat_id IS NOT NULL",
  "CREATE INDEX idx_long_runs_project\n        ON long_runs(project_id, updated_at DESC) WHERE project_id IS NOT NULL",
  "CREATE INDEX idx_long_run_tasks_state\n        ON long_run_tasks(run_id, state, sort_order, created_at)",
  "CREATE INDEX idx_long_run_tasks_worker\n        ON long_run_tasks(run_id, assigned_worker_id, state)\n        WHERE assigned_worker_id IS NOT NULL",
  "CREATE INDEX idx_long_run_workers_run_state\n        ON long_run_workers(run_id, state, created_at)",
  "CREATE INDEX idx_long_run_workers_parent\n        ON long_run_workers(parent_worker_id, created_at)\n        WHERE parent_worker_id IS NOT NULL",
  "CREATE INDEX idx_long_run_messages_delivery\n        ON long_run_messages(to_worker_id, state, created_at)",
  "CREATE INDEX idx_long_run_verification_criterion\n        ON long_run_verification_receipts(run_id, criterion_index, created_at DESC)",
  "CREATE INDEX idx_long_run_verification_task\n        ON long_run_verification_receipts(run_id, task_id, created_at DESC)\n        WHERE task_id IS NOT NULL",
  "CREATE INDEX idx_long_run_events_kind\n        ON long_run_events(run_id, kind, seq DESC)",
  "CREATE INDEX idx_long_run_attempts_run_state\n        ON long_run_worker_attempts(run_id, state, started_at DESC)",
  "CREATE INDEX idx_long_run_attempts_invocation\n        ON long_run_worker_attempts(invocation_run_id, worker_id, attempt)\n        WHERE invocation_run_id IS NOT NULL",
  "CREATE UNIQUE INDEX idx_long_runs_science_job\n        ON long_runs(science_job_id)\n        WHERE surface = 'science' AND science_job_id IS NOT NULL",
  "CREATE INDEX idx_long_run_domain_bindings_status\n        ON long_run_domain_bindings(domain, projection_status, synced_at DESC)",
  "CREATE INDEX idx_media_operations_recovery\n          ON media_operations(modality, lifecycle, cancellation, updated_at)",
  "CREATE INDEX idx_media_operation_events_created\n          ON media_operation_events(operation_id, created_at)",
  "CREATE INDEX idx_work_start_intents_project\n          ON work_start_intents(project_id, created_at DESC)",
  "CREATE INDEX idx_office_task_context_operations_chat ON office_task_context_operations(chat_id)",
  "CREATE INDEX idx_memory_revocations_owner_epoch\n          ON memory_revocations(owner_key, revoked_epoch DESC)",
  "CREATE INDEX idx_memory_episode_quarantines_revocation\n          ON memory_episode_quarantines(revocation_id)",
  "CREATE INDEX idx_memory_revocation_cleanup_due\n        ON memory_revocation_cleanup_targets(state, next_attempt_at, lease_expires_at, created_at)",
  "CREATE INDEX idx_memory_revocation_cleanup_revocation\n        ON memory_revocation_cleanup_targets(revocation_id, state)",
  "CREATE UNIQUE INDEX idx_invocation_admissions_pending_chat\n          ON invocation_admissions(chat_id) WHERE status = 'pending'",
  "CREATE INDEX idx_invocation_admissions_chat_time\n          ON invocation_admissions(chat_id, pending_at DESC)",
  "CREATE INDEX idx_invocation_steers_recovery\n        ON invocation_steers(chat_id, recovery_state, queued_at, id)",
  "CREATE INDEX idx_automation_strategy_proposals_automation\n          ON automation_strategy_proposals(automation_id, created_at DESC)",
  "CREATE INDEX idx_automation_strategy_proposals_source\n          ON automation_strategy_proposals(source_run_id)",
  "CREATE UNIQUE INDEX idx_one_preflight_submission_open_chat\n          ON one_preflight_submissions(chat_id) WHERE state = 'open'",
  "CREATE INDEX idx_one_preflight_submission_chat\n          ON one_preflight_submissions(chat_id, created_at DESC)",
  "CREATE INDEX idx_one_preflight_steers_submission\n          ON one_preflight_steers(submission_id, created_at, steer_id)",
  "CREATE INDEX idx_one_preflight_steers_chat_status\n          ON one_preflight_steers(chat_id, status, created_at)",
  "CREATE TRIGGER trg_science_runtime_event_outbox_identity_update\n    BEFORE UPDATE ON science_runtime_event_outbox\n    BEGIN\n      SELECT CASE WHEN NEW.delivery_id != OLD.delivery_id OR NEW.run_id != OLD.run_id OR NEW.chat_id != OLD.chat_id\n        OR NEW.source_run_event_id != OLD.source_run_event_id OR NEW.source_sequence != OLD.source_sequence\n        OR NEW.source_kind != OLD.source_kind OR NEW.source_event_sha256 != OLD.source_event_sha256\n        OR NEW.event_json != OLD.event_json OR NEW.created_at != OLD.created_at\n        THEN RAISE(ABORT, 'science-runtime-outbox-identity-immutable') END;\n      SELECT CASE WHEN NOT (NEW.status = OLD.status OR (OLD.status = 'pending' AND NEW.status = 'delivered'))\n        THEN RAISE(ABORT, 'science-runtime-outbox-state-invalid') END;\n    END",
  "CREATE TRIGGER trg_science_runtime_event_outbox_delete\n    BEFORE DELETE ON science_runtime_event_outbox\n    BEGIN\n      SELECT RAISE(ABORT, 'science-runtime-outbox-append-only');\n    END",
  "CREATE TRIGGER trg_memory_capture_run_epoch\n        AFTER INSERT ON run_events\n        WHEN NEW.kind = 'invoke_started'\n        BEGIN\n          INSERT OR IGNORE INTO memory_run_epochs (run_id, intake_epoch, captured_at)\n          SELECT NEW.run_id, epoch, NEW.ts FROM memory_forget_clock WHERE id = 1;\n        END",
  "INSERT INTO memory_forget_clock (id, epoch) VALUES (1, 0)",
];
