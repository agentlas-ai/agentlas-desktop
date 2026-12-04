// Materialize exact plugin releases under the install-owned plugin root.
// Only `.state/` is host/user data. The release itself is staged and verified
// before an atomic directory swap, so plugin.json can never claim a new
// version over a partial mixture of old and new files.
import { renameSyncWithRetry } from "../fs/retry";
import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { pluginTreeSignature } from "./tree-signature";
import type Database from "better-sqlite3";
import { electronAppVersion, isPackagedRuntime, optionalElectronAppPath, userDataPath } from "../runtime-paths";
import { configuredIdentity } from "../install-identity";

function bundledPluginsRoot(): string {
  const appPath = optionalElectronAppPath();
  if (!appPath) throw new Error("bundled_plugins_app_path_unavailable");
  // Electron's ASAR shim synthesizes fs.Stats for lstat/stat calls. Apart from
  // emitting DEP0180 on every packaged launch, those virtual stats are the
  // wrong trust boundary for materialization: this module deliberately checks
  // real file modes and rejects symlinks before hashing/copying a release.
  // electron-builder keeps unpacked entries beside app.asar, so derive the
  // real path from the packaged app root without changing the development path.
  if (path.basename(appPath).toLowerCase() === "app.asar") {
    return path.join(`${appPath}.unpacked`, "dist", "plugins");
  }
  // A dev launch (`electron dist/electron/main.js`) reports dist/electron as the app path, and
  // dist/electron/dist/plugins does not exist -- so no dev app ever materialized a bundled plugin
  // ("bundled packages unreadable", persona apps 2026-09-14).
  if (path.basename(appPath) === "electron" && path.basename(path.dirname(appPath)) === "dist") {
    // dist/plugins is a build product nobody refreshes on a source bump, so every service pin bump
    // bricked every dev/QA app on the machine until someone rebuilt (rounds 3·5·6, 2026-09-14). A dev
    // launch reads the source tree (a bundled package that is always there marks it).
    const repositoryRoot = path.dirname(path.dirname(appPath));
    const sourcePlugins = path.join(repositoryRoot, "plugins");
    if (fs.existsSync(path.join(sourcePlugins, "agentlas-browser", "plugin.json"))) return sourcePlugins;
    return path.join(path.dirname(appPath), "plugins");
  }
  return path.join(appPath, "dist", "plugins");
}

/**
 * Official packaged apps share the machine root. Local candidates and dev/QA apps
 * keep their own root under userData: two desktop builds on one machine bundle
 * different package versions, and whichever materialized last would break the other
 * (production 1.2.6 vs a dev app, 2026-09-14).
 */
export function installedPluginsRoot(): string {
  if (!isPackagedRuntime() || process.env.AGENTLAS_QA_USER_DATA_DIR
    || configuredIdentity()?.channel === "local-candidate"
    || configuredIdentity()?.channel === "managed-cloud") {
    return userDataPath("plugins");
  }
  return path.join(os.homedir(), ".agentlas", "plugins");
}

/**
 * The one rule for an installed plugin this app does not know: a copy an app bundle materialized (the `.install.json` receipt below)
 * whose slug this app's own bundle does not ship, i.e. an earlier build's plugin or another product's. The menus, the plugin router
 * and the judge skip it (mcp-tools/domain-tool-menu.ts); nothing deletes it (the terminal engine reads the same root). Hub, local-build
 * and hand-installed plugins carry no bundle receipt and are always known. A host that cannot read its own bundle skips nothing.
 */
export function isKnownInstalledPlugin(slug: string): boolean {
  const bundled = bundledSlugs();
  if (!bundled || bundled.has(slug)) return true;
  const now = Date.now(), cached = knownCache.get(slug);
  if (cached && now - cached.at < KNOWN_CACHE_MS) return cached.known;
  let known = true;
  try {
    const receipt = path.join(installedPluginsRoot(), slug, ".install.json");
    const stat = lstatIfPresent(receipt);
    if (stat?.isFile()) known = (JSON.parse(fs.readFileSync(receipt, "utf8")) as { schema?: unknown }).schema !== "agentlas.plugin-install/v1";
  } catch { known = true; }
  knownCache.set(slug, { at: now, known });
  return known;
}
const KNOWN_CACHE_MS = 5_000;
const knownCache = new Map<string, { at: number; known: boolean }>();
let bundledSlugCache: ReadonlySet<string> | null | undefined;
function bundledSlugs(): ReadonlySet<string> | null {
  if (bundledSlugCache !== undefined) return bundledSlugCache;
  try {
    bundledSlugCache = new Set(fs.readdirSync(bundledPluginsRoot(), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && validSlug(entry.name)).map((entry) => entry.name));
  } catch { bundledSlugCache = null; }
  return bundledSlugCache;
}

function isHostOwned(name: string): boolean {
  // Dot-prefixed package content such as `.claude-plugin/` is part of an
  // exact release. Only these two entries are written by the host.
  return name === ".state" || name === ".install.json";
}

function validSlug(value: string): boolean {
  return /^[a-z0-9][a-z0-9_-]{0,127}$/u.test(value) && !value.includes("..");
}

function lstatIfPresent(target: string): fs.Stats | null {
  try {
    return fs.lstatSync(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

function assertRealDirectory(target: string, label: string): void {
  const stat = lstatIfPresent(target);
  if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new Error(`${label} must be a real directory`);
  }
}

type PluginManifestIdentity = { slug: string; version: string };

type SemverIdentity = {
  major: number;
  minor: number;
  patch: number;
  prerelease: Array<number | string>;
};

function parseSemver(value: string): SemverIdentity | null {
  const match = /^(?:v)?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u.exec(value);
  if (!match) return null;
  const prerelease = match[4]
    ? match[4].split(".").map((part) => /^\d+$/u.test(part) ? Number(part) : part)
    : [];
  if (prerelease.some((part) => typeof part === "number" && !Number.isSafeInteger(part))) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease,
  };
}

function compareSemver(left: string, right: string): number {
  const a = parseSemver(left);
  const b = parseSemver(right);
  if (!a || !b) throw new Error("plugin version must be exact SemVer");
  for (const key of ["major", "minor", "patch"] as const) {
    if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1;
  }
  if (a.prerelease.length === 0 || b.prerelease.length === 0) {
    return a.prerelease.length === b.prerelease.length ? 0 : a.prerelease.length === 0 ? 1 : -1;
  }
  const length = Math.max(a.prerelease.length, b.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    const av = a.prerelease[index];
    const bv = b.prerelease[index];
    if (av === undefined || bv === undefined) return av === undefined ? -1 : 1;
    if (av === bv) continue;
    if (typeof av === "number" && typeof bv === "string") return -1;
    if (typeof av === "string" && typeof bv === "number") return 1;
    return av < bv ? -1 : 1;
  }
  return 0;
}

function readManifestIdentity(dir: string): PluginManifestIdentity {
  assertRealDirectory(dir, "plugin directory");
  const manifestPath = path.join(dir, "plugin.json");
  const manifestStat = lstatIfPresent(manifestPath);
  if (!manifestStat || manifestStat.isSymbolicLink() || !manifestStat.isFile()) {
    throw new Error("plugin.json must be a real file");
  }
  const value = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as { slug?: unknown; version?: unknown };
  const slug = typeof value.slug === "string" ? value.slug.trim() : "";
  const version = typeof value.version === "string" ? value.version.trim() : "";
  if (!validSlug(slug) || !version || version.length > 128 || !parseSemver(version)) {
    throw new Error("invalid plugin manifest identity");
  }
  return { slug, version };
}

function releaseDigest(root: string): string {
  assertRealDirectory(root, "plugin release");
  const hash = createHash("sha256");
  const visit = (dir: string, relativeDir: string, topLevel: boolean): void => {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (topLevel && isHostOwned(entry.name)) continue;
      const absolute = path.join(dir, entry.name);
      const relative = path.posix.join(relativeDir, entry.name);
      const stat = fs.lstatSync(absolute);
      if (stat.isSymbolicLink()) throw new Error(`plugin release contains symlink: ${relative}`);
      if (stat.isDirectory()) {
        hash.update(`D\0${relative}\0`);
        visit(absolute, relative, false);
      } else if (stat.isFile()) {
        hash.update(`F\0${relative}\0${stat.size}\0${stat.mode & 0o777}\0`);
        hash.update(fs.readFileSync(absolute));
      } else {
        throw new Error(`plugin release contains unsupported entry: ${relative}`);
      }
    }
  };
  visit(root, "", true);
  return `sha256:${hash.digest("hex")}`;
}

type ReleaseCopier = (source: string, destination: string) => void;

function copyExactTree(from: string, to: string, copier: ReleaseCopier, topLevel = true): number {
  assertRealDirectory(from, "copy source");
  fs.mkdirSync(to, { recursive: true, mode: 0o700 });
  let count = 0;
  const entries = fs.readdirSync(from, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (topLevel && isHostOwned(entry.name)) continue;
    const source = path.join(from, entry.name);
    const destination = path.join(to, entry.name);
    const stat = fs.lstatSync(source);
    if (stat.isSymbolicLink()) throw new Error(`copy source contains symlink: ${entry.name}`);
    if (stat.isDirectory()) {
      count += copyExactTree(source, destination, copier, false);
    } else if (stat.isFile()) {
      copier(source, destination);
      fs.chmodSync(destination, stat.mode & 0o777);
      count += 1;
    } else {
      throw new Error(`copy source contains unsupported entry: ${entry.name}`);
    }
  }
  return count;
}

function invalidateFalseCurrent(
  destination: string,
  expectedVersion: string,
  expectedDigest: string,
): void {
  try {
    const current = readManifestIdentity(destination);
    if (current.version !== expectedVersion) return;
    // A concurrent exact repair may have won after our failed staging attempt.
    // Never invalidate that release merely because this caller failed.
    if (releaseDigest(destination) === expectedDigest) return;
    const manifestPath = path.join(destination, "plugin.json");
    const invalidPath = path.join(destination, ".plugin.invalid.json");
    if (lstatIfPresent(invalidPath)) fs.rmSync(invalidPath, { force: true });
    fs.renameSync(manifestPath, invalidPath);
  } catch {
    // Unsafe/unavailable destinations are not followed just to write a marker.
  }
}

const MATERIALIZE_LOCK_WAIT_MS = 15_000;
type MaterializeLock = { database: Database.Database; token: string };

/**
 * Cross-process materialization lock backed by SQLite's OS file lock.
 *
 * A mkdir lease needs a stale-owner reaper. Two reapers can observe the same
 * stale directory, then one can move a newly-created live directory after an
 * ABA path reuse. SQLite transactions do not reap or replace a canonical lock
 * path: the kernel releases the writer lock when a process exits, and every
 * contender waits on the same database inode. One database per slug keeps
 * unrelated plugin releases independent.
 */
function acquireMaterializeLock(parent: string, slug: string): MaterializeLock {
  const lockPath = path.join(parent, `.${slug}.materialize-lock.sqlite3`);
  const existing = lstatIfPresent(lockPath);
  if (existing && (existing.isSymbolicLink() || !existing.isFile())) {
    throw new Error("plugin materialize lock database must be a real file");
  }
  const token = randomUUID();
  // Verification-only child processes do not open this writer lock or load a native SQLite binding.
  const Database = require("better-sqlite3") as typeof import("better-sqlite3");
  const database = new Database(lockPath, { timeout: MATERIALIZE_LOCK_WAIT_MS });
  try {
    const opened = lstatIfPresent(lockPath);
    if (!opened || opened.isSymbolicLink() || !opened.isFile()) {
      throw new Error("plugin materialize lock database changed during open");
    }
    fs.chmodSync(lockPath, 0o600);
    database.pragma(`busy_timeout = ${MATERIALIZE_LOCK_WAIT_MS}`);
    database.exec("BEGIN IMMEDIATE");
    database.exec(`
      CREATE TABLE IF NOT EXISTS materialize_owner (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        token TEXT NOT NULL,
        pid INTEGER NOT NULL,
        acquired_at INTEGER NOT NULL
      )
    `);
    database.prepare(`
      INSERT INTO materialize_owner (singleton, token, pid, acquired_at)
      VALUES (1, ?, ?, ?)
      ON CONFLICT(singleton) DO UPDATE SET
        token = excluded.token,
        pid = excluded.pid,
        acquired_at = excluded.acquired_at
    `).run(token, process.pid, Date.now());
    return { database, token };
  } catch (error) {
    try { if (database.inTransaction) database.exec("ROLLBACK"); } catch { /* surface acquisition failure */ }
    try { database.close(); } catch { /* surface acquisition failure */ }
    throw error;
  }
}

function releaseMaterializeLock(lock: MaterializeLock): void {
  try {
    const owner = lock.database
      .prepare("SELECT token FROM materialize_owner WHERE singleton = 1")
      .get() as { token?: unknown } | undefined;
    if (owner?.token === lock.token && lock.database.inTransaction) lock.database.exec("COMMIT");
    else if (lock.database.inTransaction) lock.database.exec("ROLLBACK");
  } catch {
    try { if (lock.database.inTransaction) lock.database.exec("ROLLBACK"); } catch { /* close releases OS lock */ }
  } finally {
    try { lock.database.close(); } catch { /* process exit also releases the OS lock */ }
  }
}

function installationToken(destination: string): string | null {
  try {
    const stat = lstatIfPresent(path.join(destination, ".install.json"));
    if (!stat || stat.isSymbolicLink() || !stat.isFile()) return null;
    const value = JSON.parse(fs.readFileSync(path.join(destination, ".install.json"), "utf8")) as {
      installationId?: unknown;
    };
    return typeof value.installationId === "string" ? value.installationId : null;
  } catch {
    return null;
  }
}

function exactInstalledMetadata(
  destination: string,
  slug: string,
  version: string,
  digest: string,
): boolean {
  try {
    const metadataPath = path.join(destination, ".install.json");
    const stat = lstatIfPresent(metadataPath);
    if (!stat || stat.isSymbolicLink() || !stat.isFile()) return false;
    const value = JSON.parse(fs.readFileSync(metadataPath, "utf8")) as {
      schema?: unknown;
      slug?: unknown;
      version?: unknown;
      digest?: unknown;
    };
    return value.schema === "agentlas.plugin-install/v1"
      && value.slug === slug
      && value.version === version
      && value.digest === digest;
  } catch {
    return false;
  }
}

export type VerifiedInstalledPluginRelease = {
  slug: string;
  version: string;
  digest: string;
  directory: string;
};

/** Read an app-bundled release without installing it or accepting a caller path. */
export function bundledPluginRelease(slug: string): VerifiedInstalledPluginRelease {
  if (!validSlug(slug)) throw new Error("plugin bundled slug invalid");
  const directory = path.join(bundledPluginsRoot(), slug);
  const identity = readManifestIdentity(directory);
  if (identity.slug !== slug) throw new Error("plugin bundled identity mismatch");
  return { ...identity, digest: releaseDigest(directory), directory };
}

/**
 * Recomputes the exact installed release before another subsystem trusts files
 * from it. `.install.json` is only a receipt; matching its stored digest to the
 * current real, symlink-free tree is the admission check.
 */
const releaseVerificationCache = new Map<string, { signature: string; release: VerifiedInstalledPluginRelease }>();
export function verifiedInstalledPluginRelease(destination: string): VerifiedInstalledPluginRelease | null {
  // 트리 메타데이터가 마지막 성공 검증과 같으면 내용도 같다 — 매 실행 전 파일 sha256 을 다시 내지 않는다(tree-signature.ts).
  const signature = pluginTreeSignature(path.resolve(destination), isHostOwned);
  const cached = signature ? releaseVerificationCache.get(path.resolve(destination)) : undefined;
  if (cached && cached.signature === signature) return cached.release;
  const release = computeVerifiedInstalledPluginRelease(destination);
  if (release && signature) releaseVerificationCache.set(path.resolve(destination), { signature, release });
  return release;
}
function computeVerifiedInstalledPluginRelease(destination: string): VerifiedInstalledPluginRelease | null {
  try {
    const root = path.resolve(installedPluginsRoot());
    const directory = path.resolve(destination);
    if (path.dirname(directory) !== root) return null;
    return verifyReleaseTree(directory);
  } catch {
    return null;
  }
}

function verifyReleaseTree(directory: string): VerifiedInstalledPluginRelease | null {
  const identity = readManifestIdentity(directory);
  if (path.basename(directory) !== identity.slug) return null;
  const digest = releaseDigest(directory);
  if (!exactInstalledMetadata(directory, identity.slug, identity.version, digest)) return null;
  return { ...identity, digest, directory };
}

/** Revalidate the exact root/digest admitted by the host's tool-provider.
 * The launcher runs with ELECTRON_RUN_AS_NODE and has no Electron app (nor
 * access to its profile). Root membership is checked when the host creates
 * the launch contract; the child checks its pinned tree again before execution.
 * Never use this in place of host-side installed-root admission.
 */
export function verifiedPinnedPluginRelease(destination: string, expectedDigest: string): VerifiedInstalledPluginRelease | null {
  try {
    if (!path.isAbsolute(destination) || !/^sha256:[a-f0-9]{64}$/u.test(expectedDigest)) return null;
    const release = verifyReleaseTree(path.resolve(destination));
    return release?.digest === expectedDigest ? release : null;
  } catch {
    return null;
  }
}

export interface MaterializeReceipt {
  slug: string;
  action: "installed" | "updated" | "unchanged" | "failed";
  version?: string;
  digest?: string;
  files?: number;
  reason?: string;
  /** Host state or an owned failed generation retained for manual recovery. */
  recoveryPaths?: string[];
}

/** Exact-release primitive exported for isolated filesystem regression tests. */
export function materializePluginRelease(input: {
  slug: string;
  sourceDir: string;
  destinationDir: string;
  copyFile?: ReleaseCopier;
  /** Private fixture hook; production never injects lifecycle callbacks. */
  onAfterDestinationBackup?: () => void;
  /** Private fixture hook for a path-based state writer during the swap. */
  onAfterReleaseSwap?: () => void;
  /** Private fixture hook for a writer arriving after post-swap state reconciliation. */
  onBeforeBackupRetention?: () => void;
}): MaterializeReceipt {
  const { slug, sourceDir, destinationDir } = input;
  const copyFile = input.copyFile ?? ((source, destination) => fs.copyFileSync(source, destination));
  let version: string | undefined;
  let digest: string | undefined;
  let presentVersion: string | null = null;
  let presentDigest: string | null = null;
  let stage = "";
  let backup = "";
  let swapped = false;
  let stateMoved = false;
  const recoveryPaths = new Set<string>();
  const installationId = randomUUID();
  let lock: MaterializeLock | null = null;
  try {
    if (!validSlug(slug) || path.basename(sourceDir) !== slug || path.basename(destinationDir) !== slug) {
      throw new Error("plugin slug/path mismatch");
    }
    const sourceIdentity = readManifestIdentity(sourceDir);
    if (sourceIdentity.slug !== slug) throw new Error("bundled plugin slug mismatch");
    version = sourceIdentity.version;
    digest = releaseDigest(sourceDir);

    const parent = path.dirname(destinationDir);
    fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
    assertRealDirectory(parent, "installed plugins root");
    lock = acquireMaterializeLock(parent, slug);
    const destinationStat = lstatIfPresent(destinationDir);
    if (destinationStat) {
      if (destinationStat.isSymbolicLink() || !destinationStat.isDirectory()) {
        throw new Error("plugin destination must be a real directory");
      }
      try {
        const identity = readManifestIdentity(destinationDir);
        presentVersion = identity.slug === slug ? identity.version : null;
        presentDigest = releaseDigest(destinationDir);
      } catch {
        presentVersion = null;
        presentDigest = null;
      }
      if (presentVersion === version && presentDigest === digest) {
        return { slug, action: "unchanged", version, digest };
      }
      if (presentVersion && presentDigest && compareSemver(presentVersion, version) > 0) {
        if (exactInstalledMetadata(destinationDir, slug, presentVersion, presentDigest)) {
          return {
            slug,
            action: "unchanged",
            version: presentVersion,
            digest: presentDigest,
            reason: `newer installed release ${presentVersion} preserved`,
          };
        }
        throw new Error(`newer installed release ${presentVersion} was preserved but could not be integrity-verified`);
      }
    }

    stage = fs.mkdtempSync(path.join(parent, `.${slug}.stage-`));
    const files = copyExactTree(sourceDir, stage, copyFile);
    const stagedIdentity = readManifestIdentity(stage);
    const stagedDigest = releaseDigest(stage);
    if (stagedIdentity.slug !== slug || stagedIdentity.version !== version || stagedDigest !== digest) {
      throw new Error("staged plugin release failed identity verification");
    }
    fs.writeFileSync(
      path.join(stage, ".install.json"),
      `${JSON.stringify({ schema: "agentlas.plugin-install/v1", slug, version, digest, installationId }, null, 2)}\n`,
      { encoding: "utf8", mode: 0o600 },
    );

    if (destinationStat) {
      backup = path.join(parent, `.${slug}.backup-${randomUUID()}`);
      // Defender scans every freshly written plugin tree; retry a transient lock (fs/retry.ts, Windows audit fs.md #15).
      renameSyncWithRetry(destinationDir, backup);
      input.onAfterDestinationBackup?.();
    }
    try {
      renameSyncWithRetry(stage, destinationDir);
      stage = "";
      swapped = true;
      input.onAfterReleaseSwap?.();
      const backupState = backup ? path.join(backup, ".state") : "";
      const destinationState = path.join(destinationDir, ".state");
      const backupStateExists = Boolean(backupState && lstatIfPresent(backupState));
      const destinationStateExists = Boolean(lstatIfPresent(destinationState));
      if (backupStateExists && !destinationStateExists) {
        // Re-read after the public swap rather than trusting a pre-swap
        // snapshot. A writer holding the renamed old directory may create its
        // first `.state` entry after destination→backup. Move that exact inode
        // into the active release when there is no competing new-path state.
        fs.renameSync(backupState, destinationState);
        stateMoved = true;
      } else if (backupStateExists && destinationStateExists) {
        // Two independently written host-state trees cannot be merged without
        // application semantics. Keep the new public-path state active and
        // retain the old tree as explicit recovery material; delete neither.
        recoveryPaths.add(backup);
      }
      input.onBeforeBackupRetention?.();
    } catch (error) {
      if (backup && !lstatIfPresent(destinationDir) && lstatIfPresent(backup)) {
        fs.renameSync(backup, destinationDir);
        backup = "";
      }
      throw error;
    }
    if (installationToken(destinationDir) !== installationId) {
      throw new Error("installed plugin generation changed during swap");
    }
    if (releaseDigest(destinationDir) !== digest) throw new Error("installed plugin digest mismatch after swap");
    // The old release was kept only so a failed swap could be rolled back. It is not removed inside this transaction:
    // a plugin process started from the old tree may still be reading it, and an old-path writer can still create
    // `.state` there. The next launch's sweep (retirePluginInstallerLeftovers) removes it once it is older than the
    // grace period, unless it holds host state. Before that sweep existed every update left one full copy per changed
    // plugin on every machine and nothing removed them (one machine, 1,283 copies, 1.5 GB).
    return {
      slug,
      action: destinationStat ? "updated" : "installed",
      version,
      digest,
      files,
      ...(recoveryPaths.size > 0
        ? { reason: "host state recovery retained", recoveryPaths: [...recoveryPaths] }
        : {}),
    };
  } catch (error) {
    if (stage && lstatIfPresent(stage)) {
      try { fs.rmSync(stage, { recursive: true, force: true }); } catch { /* report original failure */ }
    }
    const ownsDestination = swapped && installationToken(destinationDir) === installationId;
    if (ownsDestination && stateMoved && backup && lstatIfPresent(path.join(destinationDir, ".state"))) {
      try {
        fs.renameSync(path.join(destinationDir, ".state"), path.join(backup, ".state"));
        stateMoved = false;
      } catch { /* do not delete the only surviving host-state inode */ }
    }
    if (ownsDestination && lstatIfPresent(destinationDir)) {
      // Never recursively delete a directory that has been visible at the
      // public plugin path: an external host writer can create `.state` after
      // any check. Atomically move our exact generation aside instead. This
      // preserves both the original state inode and any path-based write that
      // raced the swap; a later materialization can inspect the recovery tree.
      const recovery = path.join(
        path.dirname(destinationDir),
        `.${slug}.recovery-${installationId}`,
      );
      try {
        fs.renameSync(destinationDir, recovery);
        recoveryPaths.add(recovery);
        swapped = false;
      } catch {
        // Leave the live tree untouched if it cannot be moved safely.
      }
    }
    if (backup && !lstatIfPresent(destinationDir) && lstatIfPresent(backup)) {
      try { fs.renameSync(backup, destinationDir); } catch { /* surfaced by failed receipt */ }
    }
    if (backup && lstatIfPresent(backup)) recoveryPaths.add(backup);
    // Same-version non-exact content must not continue advertising itself as
    // current when repair fails. `.state` stays in place, but the package is
    // unavailable until a later exact materialization succeeds.
    if (version && digest && presentVersion === version && presentDigest !== digest) {
      invalidateFalseCurrent(destinationDir, version, digest);
    }
    const reason = error instanceof Error ? error.message : String(error);
    return {
      slug,
      action: "failed",
      ...(version ? { version } : {}),
      ...(digest ? { digest } : {}),
      reason,
      ...(recoveryPaths.size > 0 ? { recoveryPaths: [...recoveryPaths] } : {}),
    };
  } finally {
    if (lock) releaseMaterializeLock(lock);
  }
}

/**
 * Trees this installer creates beside a release: the old release during a swap (`backup`), an owned failed generation
 * (`recovery`), a tree being removed (`retiring`) and an unfinished copy (`stage`, mkdtemp's six-character suffix).
 */
const INSTALLER_TREE = /^\.([a-z0-9][a-z0-9_-]{0,127})\.(?:(?:backup|recovery|retiring)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|stage-[A-Za-z0-9]{6})$/u;

/**
 * Removes one tree this installer left beside a release, unless it holds host state (`.state`, the only user data in a
 * plugin tree). The tree is first renamed to a private `retiring` name, so a writer that still resolves the old path can no
 * longer add to it, and `.state` is checked after that rename. A tree holding state is kept under a `recovery` name.
 */
function retireInstallerTree(parent: string, name: string, slug: string): { removed: boolean; keptPath?: string } {
  const current = path.join(parent, name);
  try {
    const stat = lstatIfPresent(current);
    if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) return { removed: false };
    const retiring = name.includes(".retiring-") ? current : path.join(parent, `.${slug}.retiring-${randomUUID()}`);
    // Windows: a scanner or a process still inside the old tree can hold it briefly (fs/retry.ts).
    if (retiring !== current) renameSyncWithRetry(current, retiring);
    if (lstatIfPresent(path.join(retiring, ".state"))) {
      const kept = path.join(parent, `.${slug}.recovery-${randomUUID()}`);
      renameSyncWithRetry(retiring, kept);
      return { removed: false, keptPath: kept };
    }
    fs.rmSync(retiring, { recursive: true, force: true });
    return { removed: !lstatIfPresent(retiring) };
  } catch {
    // A tree that cannot be retired now is found again by the next startup sweep.
    return { removed: false };
  }
}

export interface InstallerLeftoverSweep { removed: number; keptWithState: number; skippedRecent: number }

let startupSweepGraceMs = 10 * 60_000;

/**
 * Startup sweep of the installed plugins root: removes every installer tree left by an earlier launch (backups kept by
 * releases before this fix, a stage or recovery tree from a crash). Trees younger than `graceMs` may belong to a swap in
 * progress in another process and are left for the next launch. A tree holding host state is kept, newest one per plugin;
 * an older state-bearing tree of the same plugin was superseded by it and is removed.
 */
export function retirePluginInstallerLeftovers(root: string, options: { graceMs?: number; now?: number } = {}): InstallerLeftoverSweep {
  const result: InstallerLeftoverSweep = { removed: 0, keptWithState: 0, skippedRecent: 0 };
  const graceMs = options.graceMs ?? startupSweepGraceMs;
  const now = options.now ?? Date.now();
  let names: string[];
  try {
    const rootStat = lstatIfPresent(root);
    if (!rootStat || rootStat.isSymbolicLink() || !rootStat.isDirectory()) return result;
    names = fs.readdirSync(root);
  } catch {
    return result;
  }
  const bySlug = new Map<string, string[]>();
  for (const name of names) {
    const match = INSTALLER_TREE.exec(name);
    if (match) bySlug.set(match[1]!, [...(bySlug.get(match[1]!) ?? []), name]);
  }
  for (const [slug, slugNames] of bySlug) {
    // A swap of this plugin in another process holds the same lock, so its backup is never taken mid-transaction.
    let lock: MaterializeLock | null = null;
    try { lock = acquireMaterializeLock(root, slug); } catch { continue; }
    try {
      const kept: Array<{ path: string; at: number }> = [];
      for (const name of slugNames) {
        let stat: fs.Stats | null;
        try { stat = lstatIfPresent(path.join(root, name)); } catch { continue; }
        if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) continue;
        // A rename keeps a tree's mtime (an old release keeps its old one); ctime moves with the rename.
        const at = Math.max(stat.mtimeMs, stat.ctimeMs, stat.birthtimeMs || 0);
        // A filesystem time can sit a fraction of a millisecond past Date.now(); a zero grace still means "no wait".
        if (graceMs > 0 && now - at < graceMs) { result.skippedRecent += 1; continue; }
        const retired = retireInstallerTree(root, name, slug);
        if (retired.removed) result.removed += 1;
        if (retired.keptPath) kept.push({ path: retired.keptPath, at });
      }
      kept.sort((a, b) => b.at - a.at);
      if (kept.length) result.keptWithState += 1;
      for (const older of kept.slice(1)) {
        try {
          fs.rmSync(older.path, { recursive: true, force: true });
          if (!lstatIfPresent(older.path)) result.removed += 1;
        } catch { /* the next sweep tries again */ }
      }
    } finally {
      releaseMaterializeLock(lock);
    }
  }
  return result;
}

/**
 * Startup verification record for a bundled release (perf MP-04). Every launch hashed both the bundled
 * and the installed tree of every built-in plugin (about 2,100 files, 30 MB, ~1 s on Main before the
 * window) only to report `unchanged`. After an exact verification we record the app version, the
 * bundled tree stamp, the installed tree stamp (sizes, mtimes, modes and ctimes, so content edits and
 * forged mtimes still differ) and the installed generation. A later launch of the same app version
 * skips the two full digests only while all of them still match; anything else takes the full path.
 */
type BuiltinVerifiedRecord = {
  schema: "agentlas.plugin-builtin-verified/v1";
  slug: string; appVersion: string; sourceDir: string; sourceStamp: string;
  version: string; digest: string; installationId: string; installedStamp: string;
};
const builtinRecordPath = (slug: string, destinationDir: string) => path.join(path.dirname(destinationDir), `.${slug}.verified.json`);

function unchangedSinceVerified(slug: string, sourceDir: string, destinationDir: string): MaterializeReceipt | null {
  try {
    const file = builtinRecordPath(slug, destinationDir);
    const stat = lstatIfPresent(file);
    if (!stat || stat.isSymbolicLink() || !stat.isFile() || stat.size > 8192) return null;
    const record = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<BuiltinVerifiedRecord>;
    if (record.schema !== "agentlas.plugin-builtin-verified/v1" || record.slug !== slug || !record.version || !record.digest
      || !record.installationId || record.appVersion !== electronAppVersion() || record.sourceDir !== path.resolve(sourceDir)) return null;
    if (!record.sourceStamp || pluginTreeSignature(sourceDir, undefined, { changeTime: true }) !== record.sourceStamp) return null;
    const destination = lstatIfPresent(destinationDir);
    if (!destination || destination.isSymbolicLink() || !destination.isDirectory()) return null;
    if (!record.installedStamp || pluginTreeSignature(destinationDir, isHostOwned, { changeTime: true }) !== record.installedStamp) return null;
    if (installationToken(destinationDir) !== record.installationId
      || !exactInstalledMetadata(destinationDir, slug, record.version, record.digest)
      || readManifestIdentity(sourceDir).version !== record.version || readManifestIdentity(destinationDir).version !== record.version) return null;
    return { slug, action: "unchanged", version: record.version, digest: record.digest };
  } catch {
    return null;
  }
}

function rememberVerified(receipt: MaterializeReceipt, sourceDir: string, destinationDir: string, sourceStampBefore: string | null): void {
  const file = builtinRecordPath(receipt.slug, destinationDir);
  try {
    // Only the bundled release verified exactly in this pass is recorded; a failure or a preserved newer release is not.
    const recordable = receipt.action !== "failed" && receipt.version && receipt.digest && sourceStampBefore
      && readManifestIdentity(sourceDir).version === receipt.version
      && pluginTreeSignature(sourceDir, undefined, { changeTime: true }) === sourceStampBefore;
    const installedStamp = recordable ? pluginTreeSignature(destinationDir, isHostOwned, { changeTime: true }) : null;
    const installationId = installedStamp ? installationToken(destinationDir) : null;
    if (!installedStamp || !installationId || !exactInstalledMetadata(destinationDir, receipt.slug, receipt.version!, receipt.digest!)) {
      if (lstatIfPresent(file)?.isFile()) fs.unlinkSync(file);
      return;
    }
    const record: BuiltinVerifiedRecord = { schema: "agentlas.plugin-builtin-verified/v1", slug: receipt.slug,
      appVersion: electronAppVersion(), sourceDir: path.resolve(sourceDir), sourceStamp: sourceStampBefore!,
      version: receipt.version!, digest: receipt.digest!, installationId, installedStamp };
    const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(record)}\n`, { encoding: "utf8", mode: 0o600 });
    fs.renameSync(temp, file);
  } catch {
    // A missing record only costs the full verification on the next launch.
  }
}

export function materializeBuiltinPlugins(): MaterializeReceipt[] {
  const source = bundledPluginsRoot();
  let slugs: string[];
  try {
    assertRealDirectory(source, "bundled plugins root");
    slugs = fs
      .readdirSync(source, { withFileTypes: true })
      // Finance is activated from its owner consent flow, never global startup.
      // Already-installed editions are retained; this only defers new materialization.
      .filter((entry) => entry.isDirectory() && validSlug(entry.name) && entry.name !== "finance")
      .map((entry) => entry.name)
      .sort();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error("[plugins] bundled packages unreadable:", source, reason);
    return [{ slug: "*", action: "failed", reason }];
  }

  const sweep = retirePluginInstallerLeftovers(installedPluginsRoot());
  if (sweep.removed || sweep.keptWithState) {
    console.log(`[plugins] installer leftovers — removed ${sweep.removed}, kept with host state ${sweep.keptWithState}, recent ${sweep.skippedRecent}`);
  }

  const receipts = slugs.map((slug) => {
    const sourceDir = path.join(source, slug);
    const destinationDir = path.join(installedPluginsRoot(), slug);
    const recorded = unchangedSinceVerified(slug, sourceDir, destinationDir);
    if (recorded) return recorded;
    const sourceStamp = pluginTreeSignature(sourceDir, undefined, { changeTime: true });
    const receipt = materializePluginRelease({ slug, sourceDir, destinationDir });
    rememberVerified(receipt, sourceDir, destinationDir, sourceStamp);
    return receipt;
  });
  for (const receipt of receipts) {
    if (receipt.action === "failed") console.error(`[plugins] ${receipt.slug} materialize failed:`, receipt.reason);
  }
  console.log(`[plugins] builtin packages — ${receipts.map((receipt) => `${receipt.slug}:${receipt.action}`).join(" ") || "(none bundled)"}`);
  return receipts;
}
