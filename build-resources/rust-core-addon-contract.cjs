"use strict";
// afterPack gate for the Rust addon (agentlas-core.node): a release that is supposed to run the Rust groups must contain, for the
// package being built, exactly the reviewed binary for its platform and architecture, and that binary must carry every group the
// desktop calls. Without it a stale or missing addon would pass silently and every call would run the TypeScript path.
//
// build-resources/native/agentlas-core/manifest.json (checked in next to the binaries; no Rust source):
//   { "schema": "agentlas.core-addon-manifest.v1", "files": { "mac-arm64": { "sha256": "...", "size": N }, "mac-x64": {...}, "win-x64": {...}, "linux-x64": {...} } }
// Written from the sha256 and byte size of each staged binary. A missing or unreadable manifest rejects the package.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const SCHEMA = "agentlas.core-addon-manifest.v1";
// group -> exports the desktop calls through rustCall / runtimeRust / oneRust / bridge authority.
const REQUIRED_GROUPS = Object.freeze({
  runtime: ["runtimeCall"],
  one: ["oneCall", "longrunCall"],
  bridge: ["bridgeAuthority"],
  act: ["screenActCall"],
});
const OS_DIR = { darwin: "mac", win32: "win", linux: "linux" };

function targetDir(platform, arch) {
  const os = OS_DIR[platform];
  const a = typeof arch === "string" ? arch : require("builder-util").Arch[arch];
  if (!os || (a !== "arm64" && a !== "x64")) throw new Error(`[afterPack] unsupported Rust addon target ${platform}/${a}`);
  return `${os}-${a}`;
}

/** The magic bytes and machine field that prove the file is a library for this target (not a copy for another arch). */
function verifyBinaryFormat(bytes, dir) {
  const ok = (cond, what) => { if (!cond) throw new Error(`[afterPack] Rust addon for ${dir} is not ${what}`); };
  if (dir.startsWith("mac-")) {
    ok(bytes.readUInt32LE(0) === 0xfeedfacf, "a 64-bit Mach-O");
    const cpu = bytes.readUInt32LE(4);
    ok(cpu === (dir === "mac-arm64" ? 0x0100000c : 0x01000007), `the ${dir.slice(4)} architecture`);
  } else if (dir === "win-x64") {
    ok(bytes[0] === 0x4d && bytes[1] === 0x5a, "a PE file");
    const pe = bytes.readUInt32LE(0x3c);
    ok(bytes.toString("latin1", pe, pe + 4) === "PE\0\0" && bytes.readUInt16LE(pe + 4) === 0x8664, "x86-64 PE");
  } else {
    ok(bytes.toString("latin1", 0, 4) === "\x7fELF" && bytes[4] === 2 && bytes.readUInt16LE(18) === 0x3e, "a 64-bit x86-64 ELF");
  }
}

/** Every export name must be present as text in the binary (napi registers properties by name). The host-native file is also loaded. */
function verifyExports(bytes, dir) {
  const missing = Object.values(REQUIRED_GROUPS).flat().concat("coreInfo").filter((name) => !bytes.includes(Buffer.from(`${name}\0`)) && !bytes.includes(Buffer.from(name)));
  if (missing.length) throw new Error(`[afterPack] Rust addon for ${dir} lacks ${missing.join(", ")} (stale binary)`);
}

function verifyLoads(file, dir) {
  const hostDir = (() => { try { return targetDir(process.platform, process.arch); } catch { return null; } })();
  if (hostDir !== dir) return false; // another architecture cannot be loaded on this runner; the static checks above stand
  const core = require(file);
  const info = JSON.parse(core.coreInfo());
  for (const [group, names] of Object.entries(REQUIRED_GROUPS)) {
    for (const name of names) {
      if (typeof core[name] !== "function" || !(info.groups?.[group] ?? []).includes(name)) throw new Error(`[afterPack] Rust addon ${dir}: coreInfo() does not list ${group}.${name}`);
    }
  }
  return true;
}

/** Throws unless the packaged resources hold the manifest-pinned addon for this target. Returns a short summary for the log. */
function verifyPackagedRustAddon(context, resourcesDir) {
  const projectDir = context.packager?.projectDir || process.cwd();
  const dir = targetDir(context.electronPlatformName, context.arch);
  const manifestPath = path.join(projectDir, "build-resources", "native", "agentlas-core", "manifest.json");
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")); } catch (error) {
    throw new Error(`[afterPack] Rust addon manifest is missing or unreadable (rewrite manifest.json after staging the binaries): ${error && error.code ? error.code : "invalid"}`);
  }
  if (manifest.schema !== SCHEMA) throw new Error("[afterPack] Rust addon manifest has an unknown schema");
  const pin = manifest.files?.[dir];
  if (!pin || !/^[0-9a-f]{64}$/.test(pin.sha256)) throw new Error(`[afterPack] Rust addon manifest has no pin for ${dir}`);
  const packaged = path.join(resourcesDir, "native", "agentlas-core", "agentlas-core.node");
  const stat = fs.lstatSync(packaged, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.isSymbolicLink()) throw new Error(`[afterPack] Rust addon for ${dir} is missing from the package`);
  const bytes = fs.readFileSync(packaged);
  // The macOS signature changes the bytes after afterPack, never before: the file here is still the staged one.
  const digest = crypto.createHash("sha256").update(bytes).digest("hex");
  if (digest !== pin.sha256 || bytes.length !== pin.size) throw new Error(`[afterPack] Rust addon for ${dir} differs from the manifest pin`);
  verifyBinaryFormat(bytes, dir);
  verifyExports(bytes, dir);
  const loaded = verifyLoads(packaged, dir);
  return { target: dir, sha256: digest.slice(0, 16), loaded };
}

module.exports = { verifyPackagedRustAddon, targetDir, REQUIRED_GROUPS };
