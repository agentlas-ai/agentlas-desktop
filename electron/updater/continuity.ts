import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  CONTINUITY_CORE_TABLES,
  isValidContinuitySnapshot,
  type ContinuitySnapshot,
  type ContinuityVerification,
} from "./controller";
import { MAX_AUTOMATION_ACTIVE_TOOL_STALL_MS } from "../automation-watchdog";
import { movedFolders, relocatedPath, type MovedFolder } from "../agents/home-relocation";

const CONTINUITY_TABLES = CONTINUITY_CORE_TABLES;
const V52_AUTOMATION_RECOVERY_STALE_MS = MAX_AUTOMATION_ACTIVE_TOOL_STALL_MS + 2 * 60 * 1000;

type TableColumn = { name: string; pk: number };

function protectedTablesForSnapshot(snapshot: ContinuitySnapshot): readonly string[] {
  // Verify exactly the tables the snapshot's writer protected. The writer is
  // the previous app version, so the current CONTINUITY_CORE_TABLES may be
  // larger; verifying against it would flag healthy journals as violations.
  return Object.keys(snapshot.rowCounts).sort();
}

function quoteIdentifier(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function sha256(value: Buffer | string): string {
  return createHash("sha256").update(value).digest("hex");
}

function hashFile(file: string): string {
  return sha256(fs.readFileSync(file));
}

function tableExists(db: Database.Database, table: string): boolean {
  return Boolean(
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1").get(table),
  );
}

function databaseFacts(db: Database.Database, protectedTables: readonly string[] = CONTINUITY_TABLES): {
  databaseSchemaVersion: number;
  rowCounts: Record<string, number>;
  tableIdentityHashes: Record<string, string>;
} {
  const databaseSchemaVersion = Number(db.pragma("user_version", { simple: true }) ?? 0);
  const rowCounts: Record<string, number> = {};
  const tableIdentityHashes: Record<string, string> = {};
  for (const table of protectedTables) {
    if (!tableExists(db, table)) {
      rowCounts[table] = 0;
      tableIdentityHashes[table] = sha256(`missing:${table}`);
      continue;
    }
    rowCounts[table] = Number(
      (db.prepare(`SELECT COUNT(*) AS count FROM ${quoteIdentifier(table)}`).get() as { count?: number } | undefined)?.count ?? 0,
    );
    const columns = db.prepare(`PRAGMA table_info(${quoteIdentifier(table)})`).all() as TableColumn[];
    const identityColumns = columns.filter((column) => column.pk > 0).sort((a, b) => a.pk - b.pk);
    const selected = identityColumns.length > 0 ? identityColumns : columns.slice(0, 1);
    if (selected.length === 0) {
      tableIdentityHashes[table] = sha256(`empty-schema:${table}`);
      continue;
    }
    // This projects PRIMARY KEY columns only, so it is an index scan rather
    // than a table scan — cheap even at tens of thousands of rows. It was
    // briefly replaced with an inert digest on the assumption that it was the
    // update-time cost that forced writer quiescence; that assumption was
    // wrong, and removing it also silently disabled the identity comparison
    // this snapshot still owes its callers. Keep it.
    const projection = selected.map((column) => quoteIdentifier(column.name)).join(", ");
    const order = selected.map((column) => quoteIdentifier(column.name)).join(", ");
    const identityHash = createHash("sha256");
    for (const row of db.prepare(`SELECT ${projection} FROM ${quoteIdentifier(table)} ORDER BY ${order}`).iterate()) {
      identityHash.update(JSON.stringify(row));
      identityHash.update("\n");
    }
    tableIdentityHashes[table] = identityHash.digest("hex");
  }
  return { databaseSchemaVersion, rowCounts, tableIdentityHashes };
}

function assetFingerprint(root: string): Record<string, string> {
  const hashes: Record<string, string> = {};
  if (!fs.existsSync(root)) return hashes;
  const walk = (directory: string): void => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const fullPath = path.join(directory, entry.name);
      const relativePath = path.relative(root, fullPath).split(path.sep).join("/");
      const stat = fs.lstatSync(fullPath);
      if (stat.isDirectory()) {
        walk(fullPath);
      } else if (stat.isFile()) {
        hashes[relativePath] = `file:${hashFile(fullPath)}`;
      } else if (stat.isSymbolicLink()) {
        hashes[relativePath] = `symlink:${sha256(fs.readlinkSync(fullPath))}`;
      } else {
        throw new Error(`Unsupported agent asset type: ${relativePath}`);
      }
    }
  };
  walk(root);
  return hashes;
}

function copyAgentAssets(sourceRoot: string, backupRoot: string): Record<string, string> {
  fs.mkdirSync(backupRoot, { recursive: true, mode: 0o700 });
  if (!fs.existsSync(sourceRoot)) return {};
  const walk = (sourceDirectory: string, targetDirectory: string): void => {
    fs.mkdirSync(targetDirectory, { recursive: true, mode: 0o700 });
    for (const entry of fs.readdirSync(sourceDirectory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const source = path.join(sourceDirectory, entry.name);
      const target = path.join(targetDirectory, entry.name);
      const stat = fs.lstatSync(source);
      if (stat.isDirectory()) {
        walk(source, target);
      } else if (stat.isFile()) {
        fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
        fs.chmodSync(target, stat.mode & 0o777);
      } else if (stat.isSymbolicLink()) {
        fs.symlinkSync(fs.readlinkSync(source), target);
      } else {
        throw new Error(`Unsupported agent asset type: ${path.relative(sourceRoot, source)}`);
      }
    }
  };
  walk(sourceRoot, backupRoot);
  const sourceHashes = assetFingerprint(sourceRoot);
  const backupHashes = assetFingerprint(backupRoot);
  if (JSON.stringify(sourceHashes) !== JSON.stringify(backupHashes)) {
    throw new Error("Agent asset recovery copy does not match the live assets");
  }
  return sourceHashes;
}

/** 옛 `userData/agents/<이름>` 이 지금 어디에 있나(폴더 이동 뒤): 새 폴더 또는 null. */
function relocatedAgentFolder(userDataPath: string, name: string, moved: readonly MovedFolder[]): string | null {
  return relocatedPath(path.join(path.resolve(userDataPath), "agents", name), moved);
}

/**
 * 라우트 파일 해시가 달라졌을 때: 옛 스냅샷의 모든 라우트가 지금도 같은 에이전트·같은 종류·같은 출처·같은 패키지 해시이고, 경로가 같거나 폴더 이동으로
 * 새 경로가 된 것이면 "바뀌지 않았다". 새로 생긴 라우트는 허용한다. 읽지 못하면 바뀐 것으로 본다(기존 동작).
 */
function routesSemanticallyUnchanged(backupPath: string | null, currentPath: string, moved: readonly MovedFolder[]): boolean {
  if (!backupPath) return false;
  try {
    const before = JSON.parse(fs.readFileSync(backupPath, "utf8").replace(/^﻿/, "")) as Record<string, { path?: string; kind?: string; source?: string; packageHash?: string }>;
    const after = JSON.parse(fs.readFileSync(currentPath, "utf8").replace(/^﻿/, "")) as typeof before;
    for (const [agentId, route] of Object.entries(before)) {
      const next = after[agentId];
      if (!next || next.kind !== route.kind || (next.source ?? "local-import") !== (route.source ?? "local-import") || next.packageHash !== route.packageHash) return false;
      if (typeof route.path !== "string" || typeof next.path !== "string") return false;
      if (path.resolve(route.path) === path.resolve(next.path)) continue;
      const relocated = relocatedPath(route.path, moved);
      if (!relocated || path.resolve(relocated) !== path.resolve(next.path)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function topLevelAgentDirectories(userDataPath: string): string[] {
  const agentsPath = path.join(userDataPath, "agents");
  try {
    return fs
      .readdirSync(agentsPath, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
}

function copyRouteFile(userDataPath: string, recoveryDir: string): {
  routeFilePresent: boolean;
  routeFileHash: string | null;
  routeBackupPath: string | null;
} {
  const source = path.join(userDataPath, "agent-routes.json");
  if (!fs.existsSync(source)) return { routeFilePresent: false, routeFileHash: null, routeBackupPath: null };
  if (!fs.lstatSync(source).isFile()) throw new Error("Route state must be a regular file");
  const routeBackupPath = path.join(recoveryDir, "agent-routes.json");
  fs.copyFileSync(source, routeBackupPath, fs.constants.COPYFILE_EXCL);
  fs.chmodSync(routeBackupPath, 0o600);
  const sourceHash = hashFile(source);
  if (hashFile(routeBackupPath) !== sourceHash) throw new Error("Route recovery copy does not match the live route file");
  return { routeFilePresent: true, routeFileHash: sourceHash, routeBackupPath };
}

function valueKey(value: unknown): string {
  if (Buffer.isBuffer(value)) return `buffer:${value.toString("base64")}`;
  return `${typeof value}:${JSON.stringify(value)}`;
}

function rowKey(row: Record<string, unknown>, columns: TableColumn[]): string {
  return columns.map((column) => valueKey(row[column.name])).join("\u001f");
}

function migrationApprovedDeletedChats(current: Database.Database): Set<string> {
  if (!tableExists(current, "meta")) return new Set();
  try {
    const columns = current.prepare("PRAGMA table_info(meta)").all() as TableColumn[];
    if (!columns.some((column) => column.name === "key") || !columns.some((column) => column.name === "value")) {
      return new Set();
    }
    const row = current
      .prepare("SELECT value FROM meta WHERE key = ? LIMIT 1")
      .get("migration:v50:orphan-chat-repair") as { value?: unknown } | undefined;
    const parsed = JSON.parse(String(row?.value ?? "{}")) as { deleted?: Array<{ chatId?: unknown }> };
    return new Set(
      Array.isArray(parsed.deleted)
        ? parsed.deleted.map((entry) => entry.chatId).filter((id): id is string => typeof id === "string")
        : [],
    );
  } catch {
    return new Set();
  }
}

function v52RecoveredNodeStates(value: unknown): unknown {
  if (typeof value !== "string" || !value) return value;
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return value;
    let changed = false;
    for (const [nodeId, state] of Object.entries(parsed)) {
      if (state === "running") {
        parsed[nodeId] = "failed";
        changed = true;
      }
    }
    return changed ? JSON.stringify(parsed) : value;
  } catch {
    return value;
  }
}

function isV52ApprovedDeletedAutomationRun(
  backup: Database.Database,
  before: Record<string, unknown>,
): boolean {
  if (!tableExists(backup, "automations")) return false;
  const automationId = typeof before.automation_id === "string" ? before.automation_id : "";
  if (!automationId) return true;
  return !backup.prepare("SELECT 1 FROM automations WHERE id = ? LIMIT 1").get(automationId);
}

function isV52ApprovedRecoveredAutomationRun(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  comparableColumns: TableColumn[],
  nowMs: number,
): boolean {
  if (before.status !== "running" || after.status !== "error") return false;
  const lastActivity = before.last_activity_at ?? before.started_at;
  const lastActivityMs = Date.parse(String(lastActivity ?? ""));
  if (!Number.isFinite(lastActivityMs) || lastActivityMs > nowMs - V52_AUTOMATION_RECOVERY_STALE_MS) {
    return false;
  }
  for (const column of comparableColumns) {
    if (column.name === "status") continue;
    const expected = column.name === "node_states_json"
      ? v52RecoveredNodeStates(before[column.name])
      : before[column.name];
    if (valueKey(after[column.name]) !== valueKey(expected)) return false;
  }
  return true;
}

function verifyProtectedDatabaseRows(
  backup: Database.Database,
  current: Database.Database,
  nowMs: number,
  protectedTables: readonly string[],
): string[] {
  const violations: string[] = [];
  const approvedDeletedChats = migrationApprovedDeletedChats(current);
  const currentSchemaVersion = Number(current.pragma("user_version", { simple: true }) ?? 0);
  for (const table of protectedTables) {
    if (!tableExists(backup, table)) continue;
    if (!tableExists(current, table)) {
      const count = Number(
        (backup.prepare(`SELECT COUNT(*) AS count FROM ${quoteIdentifier(table)}`).get() as { count?: number })?.count ?? 0,
      );
      if (count > 0) violations.push(`protected-table-missing:${table}`);
      continue;
    }
    const backupColumns = backup.prepare(`PRAGMA table_info(${quoteIdentifier(table)})`).all() as TableColumn[];
    const currentColumns = current.prepare(`PRAGMA table_info(${quoteIdentifier(table)})`).all() as TableColumn[];
    const currentColumnNames = new Set(currentColumns.map((column) => column.name));
    const comparableColumns = backupColumns.filter((column) => currentColumnNames.has(column.name));
    const primaryKeyColumns = backupColumns.filter((column) => column.pk > 0).sort((a, b) => a.pk - b.pk);
    if (primaryKeyColumns.length === 0 || primaryKeyColumns.some((column) => !currentColumnNames.has(column.name))) {
      violations.push(`protected-table-key-unavailable:${table}`);
      continue;
    }
    const projection = comparableColumns.map((column) => quoteIdentifier(column.name)).join(", ");
    const isV53HubBookmarkKeyMigration =
      table === "hub_agent_bookmarks" &&
      currentSchemaVersion >= 53 &&
      !backupColumns.some((column) => column.name === "workspace_id") &&
      currentColumnNames.has("workspace_id") &&
      currentColumnNames.has("entity_kind");
    const currentProjection = isV53HubBookmarkKeyMigration
      ? `${projection}, sync_state, server_updated_at, last_sync_error, claim_workspace_id`
      : projection;
    const currentLookup = current.prepare(
      isV53HubBookmarkKeyMigration
        ? `SELECT ${currentProjection} FROM ${quoteIdentifier(table)}
           WHERE workspace_id = '__device__' AND slug = ? AND entity_kind = ? LIMIT 1`
        : `SELECT ${currentProjection} FROM ${quoteIdentifier(table)} WHERE ${primaryKeyColumns
            .map((column) => `${quoteIdentifier(column.name)} = ?`)
            .join(" AND ")} LIMIT 1`,
    );
    const backupRows = backup.prepare(`SELECT ${projection} FROM ${quoteIdentifier(table)}`).iterate() as Iterable<Record<string, unknown>>;
    for (const before of backupRows) {
      const key = rowKey(before, primaryKeyColumns);
      const after = currentLookup.get(
        ...(isV53HubBookmarkKeyMigration
          ? [
              before.slug,
              String(before.entity_kind ?? "").trim().toLowerCase() === "team"
                ? "team"
                : String(before.entity_kind ?? "").trim().toLowerCase() === "plugin"
                  ? "plugin"
                  : "agent",
            ]
          : primaryKeyColumns.map((column) => before[column.name])),
      ) as Record<string, unknown> | undefined;
      if (!after) {
        if (
          table === "automation_runs" &&
          currentSchemaVersion >= 52 &&
          isV52ApprovedDeletedAutomationRun(backup, before)
        ) {
          continue;
        }
        const chatId = table === "chats" && primaryKeyColumns.length === 1
          ? String(before[primaryKeyColumns[0].name] ?? "")
          : "";
        if (!chatId || !approvedDeletedChats.has(chatId)) violations.push(`protected-row-missing:${table}:${sha256(key)}`);
        continue;
      }
      if (isV53HubBookmarkKeyMigration) {
        const expectedNewFields: Record<string, unknown> = {
          sync_state: "clean",
          server_updated_at: null,
          last_sync_error: null,
          claim_workspace_id: null,
        };
        for (const [column, expected] of Object.entries(expectedNewFields)) {
          if (valueKey(after[column]) !== valueKey(expected)) {
            violations.push(`protected-value-changed:${table}:${column}:${sha256(key)}`);
          }
        }
      }
      if (
        table === "automation_runs" &&
        currentSchemaVersion >= 52 &&
        isV52ApprovedRecoveredAutomationRun(before, after, comparableColumns, nowMs)
      ) {
        continue;
      }
      for (const column of comparableColumns) {
        if (valueKey(after[column.name]) !== valueKey(before[column.name])) {
          violations.push(`protected-value-changed:${table}:${column.name}:${sha256(key)}`);
        }
      }
    }
  }
  return violations;
}

function quickCheck(databasePath: string): boolean {
  let db: Database.Database | null = null;
  try {
    db = new Database(databasePath, { readonly: true, fileMustExist: true });
    const result = db.pragma("quick_check", { simple: true });
    return String(result).toLowerCase() === "ok";
  } catch {
    return false;
  } finally {
    db?.close();
  }
}

/** An update's recovery copy is the whole database plus every agent asset. A pending installation journal keeps its copies;
 * once the app started and the journal was cleared, no copy protects anything (nothing restores from one), so none stays. */
const RECOVERY_COPIES_AT_CAPTURE = 1;
const RECOVERY_COPIES_AFTER_VERIFIED_START = 0;

function pruneOldRecoveryCopies(root: string, keepPath: string | null, keepTotal = RECOVERY_COPIES_AT_CAPTURE): void {
  try {
    // A journal (including a quarantined corrupt one) still owns its recovery
    // copies. Never infer that an old directory is disposable from its age.
    const updaterRoot = path.dirname(root);
    if (fs.existsSync(path.join(updaterRoot, "install-journal.v1.json"))
      || fs.existsSync(path.join(updaterRoot, "install-journal-corrupt.v1.json"))) return;
    const realRoot = fs.realpathSync(root);
    const directories = fs
      .readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^[0-9][0-9A-Za-z._-]*-\d{13}(?:-[a-f0-9-]{36})?$/.test(entry.name))
      .map((entry) => {
        const fullPath = path.join(root, entry.name);
        const manifestPath = path.join(fullPath, "continuity.json");
        try {
          const manifestStat = fs.lstatSync(manifestPath);
          if (!manifestStat.isFile() || manifestStat.isSymbolicLink() || manifestStat.size > 4 * 1024 * 1024) return null;
          const manifest: unknown = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
          if (!isValidContinuitySnapshot(manifest)) return null;
          if (path.resolve(manifest.backupPath) !== path.join(fullPath, "agentlas.sqlite")
            || path.resolve(manifest.agentsBackupPath) !== path.join(fullPath, "agents")
            || fs.realpathSync(fullPath) !== path.join(realRoot, entry.name)) return null;
        } catch { return null; }
        return { fullPath, mtimeMs: fs.statSync(fullPath).mtimeMs };
      })
      .filter((entry): entry is { fullPath: string; mtimeMs: number } => entry !== null)
      .sort((left, right) => right.mtimeMs - left.mtimeMs);
    let kept = 0;
    for (const directory of directories) {
      if (directory.fullPath === keepPath || kept < keepTotal) {
        kept += 1;
        continue;
      }
      fs.rmSync(directory.fullPath, { recursive: true, force: true });
    }
  } catch {
    // Retention is best effort. Never fail a safe install because an older backup could not be pruned.
  }
}

/**
 * After updater reconciliation has verified the last install and cleared its
 * durable journal, older recovery copies protect nothing. Any live/corrupt
 * install journal proves that recovery ownership is unresolved, so every copy
 * is then left untouched.
 */
export function pruneVerifiedUpdaterRecoveryCopies(input: { userDataPath: string }): void {
  const updaterRoot = path.join(input.userDataPath, "updater");
  if (fs.existsSync(path.join(updaterRoot, "install-journal.v1.json"))
    || fs.existsSync(path.join(updaterRoot, "install-journal-corrupt.v1.json"))) return;
  const recoveryRoot = path.join(updaterRoot, "recovery");
  if (fs.existsSync(recoveryRoot)) pruneOldRecoveryCopies(recoveryRoot, null, RECOVERY_COPIES_AFTER_VERIFIED_START);
}

export function readDatabaseSchemaVersion(databasePath: string): number | null {
  let db: Database.Database | null = null;
  try {
    db = new Database(databasePath, { readonly: true, fileMustExist: true });
    const value = Number(db.pragma("user_version", { simple: true }));
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

export function readBundledRuntimeVersion(resourcesPath: string, sourceRoot?: string): string | null {
  const candidates = [
    path.join(resourcesPath, "Hephaestus", "manifest.json"),
    sourceRoot ? path.join(sourceRoot, "Hephaestus", "manifest.json") : "",
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(fs.readFileSync(candidate, "utf8")) as { version?: unknown };
      if (typeof parsed.version === "string" && parsed.version.trim()) return parsed.version.trim();
    } catch {
      // Try the source-tree fallback for local verification builds.
    }
  }
  return null;
}

export async function captureUpdaterContinuity(input: {
  userDataPath: string;
  databasePath: string;
  targetVersion: string;
  accountSignedIn: boolean;
  accountExpiresAt?: number;
  now?: () => number;
  /** Parent-created directory; worker never prunes or writes shared clean-ledger state. */
  ownedDirectory?: string;
}): Promise<ContinuitySnapshot> {
  const now = input.now ?? Date.now;
  const safeVersion = input.targetVersion.replace(/[^0-9A-Za-z._-]/g, "_");
  const recoveryRoot = path.join(input.userDataPath, "updater", "recovery");
  const recoveryDir = input.ownedDirectory ?? path.join(recoveryRoot, `${safeVersion}-${now()}`);
  if (path.dirname(recoveryDir) !== path.resolve(recoveryRoot)) throw new Error("continuity_capture_directory_invalid");
  const backupPath = path.join(recoveryDir, "agentlas.sqlite");
  const agentsBackupPath = path.join(recoveryDir, "agents");
  fs.mkdirSync(recoveryDir, { recursive: true, mode: 0o700 });

  let source: Database.Database | null = null;
  try {
    source = new Database(input.databasePath, { readonly: true, fileMustExist: true });
    // Read the reference facts and copy the pages from ONE read snapshot. Each autocommit SELECT used to see its own
    // snapshot and the backup a later one, so a single commit to a protected table in between (a judgment ledger row
    // 248 ms into the capture, production 1.3.44 -> 1.3.47, 2026-10-16) dropped the recovery copy. sqlite3_backup_step
    // copies the read transaction already open on its source connection; WAL writers keep committing meanwhile.
    source.exec("BEGIN");
    const before = databaseFacts(source);
    // Copy every page in ONE step. The default is 100 pages per step, and SQLite restarts a backup from page 1
    // whenever another connection (the daemon, or Main's own store handle) commits between two steps. On a busy
    // 1.4 GB store that never finished: Main sat at ~98% CPU for 12+ minutes inside sqlite3_backup_step while the
    // install button looked dead (production 1.2.95, 2026-10-11). One step holds a single read snapshot.
    await source.backup(backupPath, { progress: () => 0x7fffffff });
    source.exec("COMMIT");
    if (!fs.existsSync(backupPath) || fs.statSync(backupPath).size <= 0 || !quickCheck(backupPath)) {
      throw new Error("SQLite recovery copy did not pass quick_check");
    }
    try {
      fs.chmodSync(backupPath, 0o600);
    } catch {
      // Windows ACLs are inherited from userData.
    }
    const backup = new Database(backupPath, { readonly: true, fileMustExist: true });
    let copied: ReturnType<typeof databaseFacts>;
    try { copied = databaseFacts(backup); } finally { backup.close(); }
    if (
      copied.databaseSchemaVersion !== before.databaseSchemaVersion ||
      CONTINUITY_TABLES.some(
        (table) =>
          copied.rowCounts[table] !== before.rowCounts[table] ||
          copied.tableIdentityHashes[table] !== before.tableIdentityHashes[table],
      )
    ) {
      throw new Error("SQLite recovery copy facts do not match the live store");
    }

    const agentAssetHashes = copyAgentAssets(path.join(input.userDataPath, "agents"), agentsBackupPath);
    const route = copyRouteFile(input.userDataPath, recoveryDir);

    const snapshot: ContinuitySnapshot = {
      schemaVersion: 2,
      userDataPath: path.resolve(input.userDataPath),
      databasePath: path.resolve(input.databasePath),
      backupPath: path.resolve(backupPath),
      databaseSchemaVersion: before.databaseSchemaVersion,
      rowCounts: before.rowCounts,
      tableIdentityHashes: before.tableIdentityHashes,
      agentDirectoryNames: topLevelAgentDirectories(input.userDataPath),
      agentAssetHashes,
      agentsBackupPath: path.resolve(agentsBackupPath),
      authCookiePresent: fs.existsSync(path.join(input.userDataPath, "auth", "session-cookie.v1.json")),
      accountSignedIn: input.accountSignedIn,
      ...(input.accountExpiresAt !== undefined ? { accountExpiresAt: input.accountExpiresAt } : {}),
      ...route,
      capturedAt: new Date(now()).toISOString(),
    };
    fs.writeFileSync(path.join(recoveryDir, "continuity.json"), `${JSON.stringify(snapshot, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
    if (!input.ownedDirectory) pruneOldRecoveryCopies(recoveryRoot, recoveryDir);
    return snapshot;
  } catch (error) {
    if (!input.ownedDirectory) fs.rmSync(recoveryDir, { recursive: true, force: true });
    throw error;
  } finally {
    source?.close();
  }
}

function isInside(root: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

/**
 * Pre-migration gate: prove that the recovery material named by the durable
 * install journal is local, contained, and readable before initStore can mutate
 * the live DB. It deliberately does not open or migrate the live database.
 */
export function verifyUpdaterRecoveryCopies(input: {
  snapshot: ContinuitySnapshot;
  currentUserDataPath: string;
}): ContinuityVerification {
  const violations: string[] = [];
  const recoveryRoot = path.join(input.currentUserDataPath, "updater", "recovery");
  if (path.resolve(input.currentUserDataPath) !== path.resolve(input.snapshot.userDataPath)) {
    violations.push("user-data-path-changed");
  }
  for (const candidate of [
    input.snapshot.backupPath,
    input.snapshot.agentsBackupPath,
    ...(input.snapshot.routeBackupPath ? [input.snapshot.routeBackupPath] : []),
  ]) {
    if (!isInside(recoveryRoot, candidate)) {
      violations.push("recovery-path-outside-user-data");
      continue;
    }
    try {
      if (fs.existsSync(candidate) && !isInside(fs.realpathSync(recoveryRoot), fs.realpathSync(candidate))) {
        violations.push("recovery-path-outside-user-data");
      }
    } catch {
      // Missing/unreadable material is reported by the artifact checks below.
    }
  }
  if (!fs.existsSync(input.snapshot.backupPath) || !quickCheck(input.snapshot.backupPath)) {
    violations.push("recovery-copy-missing-or-invalid");
  } else {
    let recoveryDb: Database.Database | null = null;
    try {
      recoveryDb = new Database(input.snapshot.backupPath, { readonly: true, fileMustExist: true });
      const protectedTables = protectedTablesForSnapshot(input.snapshot);
      const facts = databaseFacts(recoveryDb, protectedTables);
      if (facts.databaseSchemaVersion !== input.snapshot.databaseSchemaVersion) {
        violations.push("recovery-schema-mismatch");
      }
      for (const table of protectedTables) {
        if (
          facts.rowCounts[table] !== input.snapshot.rowCounts[table] ||
          facts.tableIdentityHashes[table] !== input.snapshot.tableIdentityHashes[table]
        ) {
          violations.push(`recovery-table-mismatch:${table}`);
        }
      }
    } catch {
      violations.push("recovery-copy-missing-or-invalid");
    } finally {
      recoveryDb?.close();
    }
  }
  try {
    const backupAssets = assetFingerprint(input.snapshot.agentsBackupPath);
    if (JSON.stringify(backupAssets) !== JSON.stringify(input.snapshot.agentAssetHashes)) {
      violations.push("agent-recovery-copy-invalid");
    }
  } catch {
    violations.push("agent-recovery-copy-invalid");
  }
  if (input.snapshot.routeFilePresent) {
    try {
      if (
        !input.snapshot.routeBackupPath ||
        !fs.existsSync(input.snapshot.routeBackupPath) ||
        hashFile(input.snapshot.routeBackupPath) !== input.snapshot.routeFileHash
      ) {
        violations.push("route-recovery-copy-invalid");
      }
    } catch {
      violations.push("route-recovery-copy-invalid");
    }
  }
  return { ok: violations.length === 0, violations: [...new Set(violations)] };
}

export async function verifyUpdaterContinuity(input: {
  snapshot: ContinuitySnapshot;
  currentUserDataPath: string;
  currentDatabasePath: string;
  currentAccountSignedIn: boolean;
  now?: () => number;
}): Promise<ContinuityVerification> {
  const recoveryVerification = verifyUpdaterRecoveryCopies({
    snapshot: input.snapshot,
    currentUserDataPath: input.currentUserDataPath,
  });
  const violations: string[] = [...recoveryVerification.violations];
  if (path.resolve(input.currentDatabasePath) !== path.resolve(input.snapshot.databasePath)) {
    violations.push("database-path-changed");
  }

  let db: Database.Database | null = null;
  let backupDb: Database.Database | null = null;
  try {
    db = new Database(input.currentDatabasePath, { readonly: true, fileMustExist: true });
    backupDb = new Database(input.snapshot.backupPath, { readonly: true, fileMustExist: true });
    const protectedTables = protectedTablesForSnapshot(input.snapshot);
    const current = databaseFacts(db, protectedTables);
    if (current.databaseSchemaVersion < input.snapshot.databaseSchemaVersion) {
      violations.push("database-schema-regressed");
    }
    for (const [table, expected] of Object.entries(input.snapshot.rowCounts)) {
      // v52 intentionally prunes only orphan live projections and terminalizes
      // abandoned ones. Row-level verification below proves every missing or
      // changed pre-update identity matches that narrow migration contract.
      if (table === "automation_runs" && current.databaseSchemaVersion >= 52) continue;
      if ((current.rowCounts[table] ?? 0) < expected) violations.push(`row-count-regressed:${table}`);
      if (
        (current.rowCounts[table] ?? 0) === expected &&
        current.tableIdentityHashes[table] !== input.snapshot.tableIdentityHashes[table] &&
        // v53 intentionally changes only this table's identity from slug to
        // device/workspace + entity kind + slug. Row-level verification above
        // still proves every pre-update value survived at its exact device key.
        !(table === "hub_agent_bookmarks" && current.databaseSchemaVersion >= 53)
      ) {
        violations.push(`table-identity-changed:${table}`);
      }
    }
    violations.push(...verifyProtectedDatabaseRows(
      backupDb,
      db,
      (input.now ?? Date.now)(),
      protectedTables,
    ));
  } catch {
    violations.push("database-unavailable");
  } finally {
    db?.close();
    backupDb?.close();
  }

  // 폴더 이동 뒤에는 `userData/agents/<이름>` 이 에이전트 루트로 옮겨져 있을 수 있다. 이름 → 지금 위치를 풀어 같은 파일을 비교한다 — 옮겨진 것을
  // 사라진 것·바뀐 것으로 오판하지 않는다. 진짜 삭제·수정은 여전히 위반이다. 옮겨진 폴더가 하나도 없으면 아래는 예전과 똑같이 동작한다.
  let movedList: MovedFolder[] | null = null;
  const moved = (): MovedFolder[] => (movedList ??= movedFolders());
  const currentAgents = new Set(topLevelAgentDirectories(input.currentUserDataPath));
  for (const agentDirectory of input.snapshot.agentDirectoryNames) {
    if (!currentAgents.has(agentDirectory) && !relocatedAgentFolder(input.currentUserDataPath, agentDirectory, moved())) violations.push(`agent-directory-missing:${agentDirectory}`);
  }
  try {
    const currentAssetHashes = assetFingerprint(path.join(input.currentUserDataPath, "agents"));
    const relocatedHashes = new Map<string, Record<string, string> | null>();
    for (const [relativePath, expectedHash] of Object.entries(input.snapshot.agentAssetHashes)) {
      if (currentAssetHashes[relativePath] === expectedHash) continue;
      const name = relativePath.split("/")[0];
      if (!currentAgents.has(name)) {
        if (!relocatedHashes.has(name)) {
          const folder = relocatedAgentFolder(input.currentUserDataPath, name, moved());
          let hashes: Record<string, string> | null = null;
          try { hashes = folder ? assetFingerprint(folder) : null; } catch { hashes = null; }
          relocatedHashes.set(name, hashes);
        }
        const there = relocatedHashes.get(name);
        if (there && there[relativePath.slice(name.length + 1)] === expectedHash) continue;
      }
      violations.push(`agent-asset-changed:${relativePath}`);
    }
  } catch {
    violations.push("agent-assets-unavailable");
  }
  const now = input.now ?? Date.now;
  const priorSessionStillValid =
    input.snapshot.accountExpiresAt === undefined || input.snapshot.accountExpiresAt > now();
  if (
    input.snapshot.accountSignedIn &&
    priorSessionStillValid &&
    input.snapshot.authCookiePresent &&
    !fs.existsSync(path.join(input.currentUserDataPath, "auth", "session-cookie.v1.json"))
  ) {
    violations.push("account-session-missing");
  }
  if (input.snapshot.accountSignedIn && priorSessionStillValid && !input.currentAccountSignedIn) {
    violations.push("account-session-not-restored");
  }
  if (input.snapshot.routeFilePresent) {
    const currentRoutePath = path.join(input.currentUserDataPath, "agent-routes.json");
    if (!fs.existsSync(currentRoutePath)) {
      violations.push("agent-routes-missing");
    } else if (input.snapshot.routeFileHash && hashFile(currentRoutePath) !== input.snapshot.routeFileHash
      && !routesSemanticallyUnchanged(input.snapshot.routeBackupPath, currentRoutePath, moved())) {
      violations.push("agent-routes-changed");
    }
  }
  return { ok: violations.length === 0, violations };
}
