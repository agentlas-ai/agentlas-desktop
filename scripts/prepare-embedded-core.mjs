#!/usr/bin/env node

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const contract = require("../build-resources/embedded-core-contract.cjs");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const sourceRoot = path.resolve(process.env.HEPHAESTUS_DIR || path.join(root, "Hephaestus"));
const managedArchive = (process.env.AGENTLAS_MANAGED_ONE_CORE_ARCHIVE || "").trim();
if (managedArchive && process.env.AGENTLAS_EMBEDDED_CORE_DIR) throw new Error("managed_one_archive_output_override_forbidden");
// Archive preparation is deliberately separate from the Desktop Git checkout
// path and can never overwrite the ordinary dist/embedded-core staging root.
const managedPrivateRoot = managedArchive ? fs.mkdtempSync(path.join(os.tmpdir(), "agentlas-managed-one-core-")) : null;
const stageRoot = managedPrivateRoot
  ? path.join(managedPrivateRoot, "embedded-core")
  : path.resolve(process.env.AGENTLAS_EMBEDDED_CORE_DIR || path.join(root, contract.EMBEDDED_CORE_STAGE_RELATIVE));
const temporaryRoot = `${stageRoot}.tmp-${process.pid}`;

function replaceExactly(source, before, after, label) {
  const first = source.indexOf(before);
  if (first < 0 || source.indexOf(before, first + before.length) >= 0) {
    throw new Error(`${label}: expected exactly one pinned-source fragment`);
  }
  return `${source.slice(0, first)}${after}${source.slice(first + before.length)}`;
}

function transformActivation(filePath) {
  const payload = JSON.parse(fs.readFileSync(filePath, "utf8"));
  if (!Array.isArray(payload.seedFiles)) throw new Error(`${filePath}: missing seedFiles`);
  // The upstream activation contract contains one entry per retired ontology
  // seed. All matching entries belong to the same retirement boundary and
  // must be removed together for the prepared runtime to be internally
  // consistent.
  payload.seedFiles = payload.seedFiles.filter((entry) => !/super[-_ ]ontology/i.test(String(entry)));
  fs.writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

// The embedded Core is the closed, retired-runtime form of the engine: it never starts a detached background process. Agentlas OS 1.2.97 and
// later let a command end by starting a detached project-index ingest (`_spawn_detached_ingest`); the embedded copy keeps the index it wrote
// and starts nothing (the release gate runs the embedded Core with every external effect denied).
function transformBackstop(filePath) {
  let source = fs.readFileSync(filePath, "utf8");
  source = replaceExactly(source,
    "                           private_digest: str | None = None) -> None:\n    runtime_root = Path(__file__).resolve().parent.parent\n",
    "                           private_digest: str | None = None) -> None:\n    return  # embedded Core: no detached background ingest\n    runtime_root = Path(__file__).resolve().parent.parent\n",
    "embedded Core detached ingest");
  fs.writeFileSync(filePath, source);
}

// The pinned commit's tracked files plus the plugin engine copies Agentlas OS generates from them (contract.sourceCheckoutFiles).
function copyPinnedSourceTree() {
  contract.verifyPinnedSource(sourceRoot, pkg);
  const { tracked, generated } = contract.sourceCheckoutFiles(sourceRoot);
  fs.rmSync(temporaryRoot, { recursive: true, force: true });
  fs.mkdirSync(temporaryRoot, { recursive: true });
  for (const relative of [...tracked, ...generated]) {
    const source = path.join(sourceRoot, ...relative.split("/"));
    const target = path.join(temporaryRoot, ...relative.split("/"));
    const stat = fs.lstatSync(source);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (stat.isSymbolicLink()) fs.symlinkSync(fs.readlinkSync(source), target);
    else if (stat.isFile()) {
      fs.copyFileSync(source, target, fs.constants.COPYFILE_FICLONE);
      fs.chmodSync(target, stat.mode & 0o777);
    } else throw new Error(`unsupported Core source entry: ${relative}`);
  }
}

// The runtime instructions (root AGENTS.md and the two plugin copies) ship as reviewed: each upstream text is pinned by its
// checksum, so any other upstream text is a new review, not a silent pass.
const REVIEWED_RUNTIME_INSTRUCTIONS = new Set(["0dcd7df7ca839188bc5bfec414f278e7217bd788dc956e614576defac693c250"]);
function verifyRuntimeInstructions(files) {
  const expected = ["AGENTS.md", "claude/plugins/agentlas-core-engine-meta-agent/AGENTS.md", "codex/plugins/agentlas-core-engine-meta-agent/AGENTS.md"];
  const actual = files.filter(file => path.basename(file) === "AGENTS.md")
    .map(file => path.relative(temporaryRoot, file).replaceAll("\\", "/")).sort();
  if (JSON.stringify(actual) !== JSON.stringify([...expected].sort())) {
    throw new Error("embedded Core runtime instruction mirror count/path mismatch");
  }
  for (const relative of expected) {
    const digest = require("node:crypto").createHash("sha256").update(fs.readFileSync(path.join(temporaryRoot, relative))).digest("hex");
    if (!REVIEWED_RUNTIME_INSTRUCTIONS.has(digest)) throw new Error(`embedded Core runtime instruction source checksum mismatch: ${relative}`);
  }
}

function transformPreparedTree() {
  const all = [];
  const queue = [temporaryRoot];
  while (queue.length > 0) {
    const current = queue.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) queue.push(absolute);
      else all.push(absolute);
    }
  }

  for (const filePath of all) {
    if (/super[-_]ontology/i.test(path.basename(filePath))) fs.rmSync(filePath, { force: true });
  }

  const remaining = all.filter((filePath) => fs.existsSync(filePath));
  verifyRuntimeInstructions(remaining);
  for (const filePath of remaining) {
    const normalized = filePath.replaceAll("\\", "/");
    if (path.basename(filePath) === "activation.json.tpl") transformActivation(filePath);
    else if (normalized.endsWith("/agentlas_cloud/project_index_backstop.py")) transformBackstop(filePath);
  }

  const retired = contract.scanRetiredRuntime(temporaryRoot);
  if (retired.length > 0) throw new Error(`retirement transform incomplete: ${retired.slice(0, 12).join(", ")}`);
  contract.assertRetainedCapabilities(temporaryRoot);
}

try {
  let archiveReceipt;
  if (managedPrivateRoot) {
    fs.chmodSync(managedPrivateRoot, 0o700);
    fs.writeFileSync(path.join(managedPrivateRoot, "owner.json"), JSON.stringify({
      schemaVersion: "agentlas.managed-one-core-owner.v1", purpose: "managed-one-build-input",
      pid: process.pid, createdAt: new Date().toISOString(), stageRoot,
    }), { mode: 0o600, flag: "wx" });
    const archive = require("../build-resources/managed-one-core-archive.cjs");
    archiveReceipt = archive.copyPinnedReleaseArchive({ archivePath: managedArchive,
      privateRoot: managedPrivateRoot, destination: temporaryRoot, pkg });
  } else copyPinnedSourceTree();
  transformPreparedTree();
  contract.writeReceipt(temporaryRoot, {
    sourceCommit: pkg.agentlasBundledRuntimeSource.commit,
    sourceVersion: pkg.agentlasUpdateCompatibility.bundledRuntimeVersion,
    ...(archiveReceipt ? { sourceKind: archiveReceipt.sourceKind, sourceAssetSha256: archiveReceipt.sourceAssetSha256 } : {}),
  });
  contract.verifyReceipt(temporaryRoot, pkg, archiveReceipt ? { requiredSourceKind: archiveReceipt.sourceKind } : {});
  if (!managedPrivateRoot) fs.rmSync(stageRoot, { recursive: true, force: true });
  fs.renameSync(temporaryRoot, stageRoot);
  if (managedPrivateRoot) {
    console.log(JSON.stringify({ event: "managed_one_core_ready", stageRoot, sourceKind: archiveReceipt.sourceKind,
      sourceAssetSha256: archiveReceipt.sourceAssetSha256, entries: archiveReceipt.entries, uncompressedBytes: archiveReceipt.uncompressedBytes }));
  } else console.log(`[embedded-core] prepared ${path.relative(root, stageRoot)} from ${pkg.agentlasBundledRuntimeSource.commit.slice(0, 12)} (${contract.RETIREMENT_TRANSFORM_ID})`);
} catch (error) {
  if (managedPrivateRoot) fs.rmSync(managedPrivateRoot, { recursive: true, force: true });
  else fs.rmSync(temporaryRoot, { recursive: true, force: true });
  throw error;
}
