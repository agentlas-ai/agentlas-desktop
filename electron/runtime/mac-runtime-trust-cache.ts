import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  readMacInstalledAppSignedIdentity,
  readMacReleaseSigningPolicy,
  type MacTrustCommandRunner,
} from "../updater/mac-app-trust";

/**
 * PASS-only cache for the official macOS runtime seal.
 *
 * The full gate (`codesign --verify --deep --strict` + `spctl`) hashes the
 * whole 1.7GB bundle: 3.4–5.8s per launch, twice after an update. A PASS may
 * be reused only while every one of these is byte-identical to the moment the
 * full gate passed:
 *   - realpath of the .app, CFBundleVersion, CFBundleShortVersionString
 *   - ino/size/mtime/ctime of Contents/_CodeSignature/CodeResources,
 *     the main executable and Info.plist
 *   - the CDHash, bundle identifier, team and leaf authority (`codesign -d`)
 *   - sha256 of the signing policy, the OS release/build
 *   - an lstat digest of EVERY entry in the bundle (path, type, mode, size,
 *     ino, mtime, ctime, link target). Any write, chmod, rename, add or
 *     remove anywhere in the bundle changes ctime/ino/the entry set, and
 *     user space cannot set ctime, so content drift cannot hide behind an
 *     unchanged CodeResources.
 *   - st_dev is NOT part of it: macOS gives the volume a new device number at
 *     every boot (owner Mac 16777229 -> 16777231 -> 16777233), so a recorded
 *     PASS never survived a reboot and every first launch after one paid the
 *     3.4-5.8 s full gate. A record written with dev by an older build simply
 *     misses (full gate), as after any update.
 * and the PASS is younger than MAX_AGE_MS (Gatekeeper/revocation freshness).
 *
 * A FAIL is never written. A missing, malformed, foreign-owned, linked or
 * stale record means the full gate. A version change is a different identity,
 * so the first launch after every update runs the full gate.
 */

export const MAC_RUNTIME_TRUST_CACHE_SCHEMA = "agentlas.mac-runtime-seal-pass.v1";
export const MAC_RUNTIME_TRUST_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_RECORD_BYTES = 64 * 1024;
const MAX_TREE_ENTRIES = 250_000;

type FileIdentity = { ino: string; size: string; mtimeNs: string; ctimeNs: string };

export type MacBundleIdentity = {
  bundleRealpath: string;
  bundleVersion: string;
  shortVersion: string;
  cdhash: string;
  codeResources: FileIdentity;
  mainExecutable: FileIdentity;
  infoPlist: FileIdentity;
  policySha256: string;
  osRelease: string;
  osVersion: string;
  tree: { entries: number; sha256: string };
};

type CacheRecord = {
  schema: typeof MAC_RUNTIME_TRUST_CACHE_SCHEMA;
  recordedAt: number;
  identity: MacBundleIdentity;
};

function fileIdentity(file: string): FileIdentity | null {
  const stat = fs.lstatSync(file, { bigint: true });
  if (!stat.isFile() || stat.isSymbolicLink()) return null;
  return {
    ino: stat.ino.toString(),
    size: stat.size.toString(),
    mtimeNs: stat.mtimeNs.toString(),
    ctimeNs: stat.ctimeNs.toString(),
  };
}

/**
 * Deterministic lstat digest of the whole bundle; never follows links.
 *
 * The walk sees the real file system, so app.asar is one file. Inside Electron
 * the asar shim presents app.asar as a directory and gives each virtual entry a
 * new inode on every lstat. Two digests of the same bundle then never matched,
 * and the PASS was never recorded. Measured 2026-10-17 on 1.3.58: 0 cached
 * PASS in 12 launches, about 4.5 s of full gate before the store opened each
 * time. The plain-Node gate could not see this.
 */
export function macBundleTreeDigest(bundleRoot: string): { entries: number; sha256: string } | null {
  const walk = walkBundleTree(bundleRoot);
  for (;;) {
    const step = withoutAsar(() => walk.next());
    if (step.done) return step.value;
  }
}

/** The same digest in slices of about 10 ms, for use while the app is on screen (the whole walk takes 0.1 s and more). */
export async function macBundleTreeDigestInSlices(bundleRoot: string): Promise<{ entries: number; sha256: string } | null> {
  const walk = walkBundleTree(bundleRoot);
  for (;;) {
    const until = performance.now() + 10;
    const step = withoutAsar(() => {
      let next = walk.next();
      while (!next.done && performance.now() < until) next = walk.next();
      return next;
    });
    if (step.done) return step.value;
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

/** `process.noAsar` is process-wide, so it is set only while a slice runs, never across an await. */
function withoutAsar<T>(run: () => T): T {
  const proc = process as NodeJS.Process & { noAsar?: boolean };
  const previousNoAsar = proc.noAsar;
  proc.noAsar = true;
  try {
    return run();
  } finally {
    proc.noAsar = previousNoAsar;
  }
}

/** Yields after every folder; the returned digest does not depend on how the walk was sliced. */
function* walkBundleTree(bundleRoot: string): Generator<void, { entries: number; sha256: string } | null> {
  const hash = createHash("sha256");
  let entries = 0;
  function* visit(absolute: string, relative: string): Generator<void, boolean> {
    if (++entries > MAX_TREE_ENTRIES) return false;
    const stat = fs.lstatSync(absolute, { bigint: true });
    const type = stat.isSymbolicLink() ? "l" : stat.isDirectory() ? "d" : stat.isFile() ? "f" : "o";
    hash.update(`${relative}\0${type}\0${stat.mode}\0${stat.size}\0${stat.ino}\0${stat.mtimeNs}\0${stat.ctimeNs}\0`);
    if (type === "l") hash.update(fs.readlinkSync(absolute));
    hash.update("\n");
    if (type !== "d") return true;
    const names = fs.readdirSync(absolute).sort();
    for (const name of names) {
      if (!(yield* visit(path.join(absolute, name), relative ? `${relative}/${name}` : name))) return false;
    }
    yield;
    return true;
  }
  try {
    if (!(yield* visit(bundleRoot, ""))) return null;
  } catch {
    return null;
  }
  return { entries, sha256: hash.digest("hex") };
}

async function readInfoPlist(infoPlist: string): Promise<{ bundleVersion: string; shortVersion: string; executable: string } | null> {
  const stdout = await new Promise<string | null>((resolve) => {
    execFile(
      "/usr/bin/plutil",
      ["-convert", "json", "-o", "-", infoPlist],
      { encoding: "utf8", timeout: 5_000, maxBuffer: 1024 * 1024 },
      (error, out) => resolve(error ? null : out),
    );
  });
  if (stdout === null) return null;
  try {
    const parsed = JSON.parse(stdout) as Record<string, unknown>;
    const bundleVersion = parsed.CFBundleVersion;
    const shortVersion = parsed.CFBundleShortVersionString;
    const executable = parsed.CFBundleExecutable;
    if (
      typeof bundleVersion !== "string" || !bundleVersion
      || typeof shortVersion !== "string" || !shortVersion
      || typeof executable !== "string" || !/^[A-Za-z0-9 ._-]+$/.test(executable) || executable.startsWith(".")
    ) return null;
    return { bundleVersion, shortVersion, executable };
  } catch {
    return null;
  }
}

/**
 * Current identity of an installed official bundle, or null when any part
 * cannot be established (then the caller must run the full gate). `bundlePath`
 * must already be the realpath the full gate verifies.
 */
export async function computeMacBundleIdentity(input: {
  bundlePath: string;
  policyPath: string;
  runCommand?: MacTrustCommandRunner;
  /** The app is on screen: walk the tree in slices so typing and scrolling never wait for it. */
  inSlices?: boolean;
}): Promise<MacBundleIdentity | null> {
  try {
    const bundleRealpath = fs.realpathSync(input.bundlePath);
    if (bundleRealpath !== path.resolve(input.bundlePath)) return null;
    const contents = path.join(bundleRealpath, "Contents");
    const infoPlistPath = path.join(contents, "Info.plist");
    const infoPlist = fileIdentity(infoPlistPath);
    const codeResources = fileIdentity(path.join(contents, "_CodeSignature", "CodeResources"));
    if (!infoPlist || !codeResources) return null;
    const info = await readInfoPlist(infoPlistPath);
    if (!info) return null;
    const mainExecutable = fileIdentity(path.join(contents, "MacOS", info.executable));
    if (!mainExecutable) return null;
    const policyBytes = fs.readFileSync(input.policyPath);
    const policy = readMacReleaseSigningPolicy(input.policyPath);
    if (!policy) return null;
    const signed = await readMacInstalledAppSignedIdentity({
      bundlePath: bundleRealpath,
      policy,
      runCommand: input.runCommand,
    });
    if (!signed.ok || !signed.cdhash) return null;
    // Walk last so the digest reflects the tree as of the newest read.
    const tree = input.inSlices ? await macBundleTreeDigestInSlices(bundleRealpath) : macBundleTreeDigest(bundleRealpath);
    if (!tree) return null;
    return {
      bundleRealpath,
      bundleVersion: info.bundleVersion,
      shortVersion: info.shortVersion,
      cdhash: signed.cdhash,
      codeResources,
      mainExecutable,
      infoPlist,
      policySha256: createHash("sha256").update(policyBytes).digest("hex"),
      osRelease: os.release(),
      osVersion: typeof os.version === "function" ? os.version() : "",
      tree,
    };
  } catch {
    return null;
  }
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`).join(",")}}`;
}

const IDENTITY_KEYS: Array<keyof MacBundleIdentity> = [
  "bundleRealpath", "bundleVersion", "shortVersion", "cdhash", "codeResources", "mainExecutable",
  "infoPlist", "policySha256", "osRelease", "osVersion", "tree",
];

export function sameMacBundleIdentity(left: MacBundleIdentity, right: MacBundleIdentity): boolean {
  return canonical(left) === canonical(right);
}

function readRecord(cachePath: string, now: number): CacheRecord | null {
  try {
    const stat = fs.lstatSync(cachePath);
    if (
      !stat.isFile()
      || stat.isSymbolicLink()
      || stat.nlink !== 1
      || stat.size > MAX_RECORD_BYTES
      || (typeof process.getuid === "function" && stat.uid !== process.getuid())
      || (stat.mode & 0o022) !== 0
    ) return null;
    const raw = JSON.parse(fs.readFileSync(cachePath, "utf8")) as Partial<CacheRecord>;
    if (
      !raw
      || typeof raw !== "object"
      || raw.schema !== MAC_RUNTIME_TRUST_CACHE_SCHEMA
      || typeof raw.recordedAt !== "number"
      || !Number.isFinite(raw.recordedAt)
      || raw.recordedAt > now + 5 * 60_000
      || now - raw.recordedAt > MAC_RUNTIME_TRUST_CACHE_MAX_AGE_MS
      || !raw.identity
      || typeof raw.identity !== "object"
      || canonical(Object.keys(raw.identity).sort()) !== canonical([...IDENTITY_KEYS].sort())
    ) return null;
    return raw as CacheRecord;
  } catch {
    return null;
  }
}

/** True only for a fresh, well-formed PASS whose identity equals `current`. */
export function macRuntimeTrustCacheHit(cachePath: string, current: MacBundleIdentity, now = Date.now()): boolean {
  const record = readRecord(cachePath, now);
  return record !== null && sameMacBundleIdentity(record.identity, current);
}

export function clearMacRuntimeTrustCache(cachePath: string): void {
  try {
    const stat = fs.lstatSync(cachePath);
    if (stat.isFile() || stat.isSymbolicLink()) fs.unlinkSync(cachePath);
  } catch {
    // Absent is the goal.
  }
}

/** Record a PASS. Callers must only pass an identity that was stable across the full gate. */
export function recordMacRuntimeTrustPass(cachePath: string, identity: MacBundleIdentity, now = Date.now()): boolean {
  const directory = path.dirname(cachePath);
  const temporary = `${cachePath}.${process.pid}.${now}.tmp`;
  try {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const record: CacheRecord = { schema: MAC_RUNTIME_TRUST_CACHE_SCHEMA, recordedAt: now, identity };
    fs.writeFileSync(temporary, JSON.stringify(record), { mode: 0o600, flag: "wx" });
    fs.renameSync(temporary, cachePath);
    return true;
  } catch {
    try { fs.unlinkSync(temporary); } catch { /* never created */ }
    return false;
  }
}
