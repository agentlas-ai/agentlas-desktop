"use strict";

// sharp (libvips) is shipped for the main process (electron/media/image-fit.ts). npm ci installs the native
// packages for its host CPU only, so a second architecture packaged from the same checkout gets its own exact
// lockfile artifacts here (beforePack), and the packaged archive is checked for them (afterPack).
const asar = require("@electron/asar");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");
const tar = require("tar");

function sharpNativePackages(platform, arch) {
  return [`@img/sharp-${platform}-${arch}`, ...(platform === "win32" ? [] : [`@img/sharp-libvips-${platform}-${arch}`])];
}

// Fetch only the exact lockfile artifacts; never resolve or rewrite dependencies.
async function prepareSharpNativeDependencies(projectDir, platform, arch) {
  const lock = JSON.parse(await fsp.readFile(path.join(projectDir, "package-lock.json"), "utf8"));
  const prepared = [];
  for (const name of sharpNativePackages(platform, arch)) {
    const record = lock.packages?.[`node_modules/${name}`];
    if (!record?.version || !/^sha512-[A-Za-z0-9+/]+=*$/.test(record.integrity ?? "")) {
      throw new Error(`sharp-native-lock-missing:${name}`);
    }
    const url = new URL(record.resolved);
    if (url.protocol !== "https:" || url.hostname !== "registry.npmjs.org" || url.username || url.password) {
      throw new Error(`sharp-native-registry-invalid:${name}`);
    }
    const target = path.join(projectDir, "node_modules", name);
    let installed;
    try { installed = JSON.parse(await fsp.readFile(path.join(target, "package.json"), "utf8")); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    if (installed) {
      if (installed.name !== name || installed.version !== record.version) {
        throw new Error(`sharp-native-installed-version-mismatch:${name}`);
      }
      prepared.push({ name, version: record.version, downloaded: false });
      continue;
    }
    await fsp.mkdir(path.dirname(target), { recursive: true });
    const stage = await fsp.mkdtemp(path.join(path.dirname(target), ".agentlas-sharp-"));
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(60_000), redirect: "error" });
      if (!response.ok) throw new Error(`sharp-native-download-failed:${name}:${response.status}`);
      const bytes = Buffer.from(await response.arrayBuffer());
      const actual = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
      if (actual !== record.integrity) throw new Error(`sharp-native-integrity-mismatch:${name}`);
      const archive = path.join(stage, "package.tgz");
      const extracted = path.join(stage, "extracted");
      await fsp.writeFile(archive, bytes);
      await fsp.mkdir(extracted);
      await tar.x({ file: archive, cwd: extracted, strip: 1, filter(file, entry) {
        if (!file.startsWith("package/") || file.split("/").includes("..") || /[\\\0]/.test(file)
          || entry.type === "SymbolicLink" || entry.type === "Link") {
          throw new Error(`sharp-native-archive-entry-invalid:${name}`);
        }
        return true;
      } });
      const manifest = JSON.parse(await fsp.readFile(path.join(extracted, "package.json"), "utf8"));
      if (manifest.name !== name || manifest.version !== record.version) {
        throw new Error(`sharp-native-archive-identity-mismatch:${name}`);
      }
      await fsp.rename(extracted, target);
      prepared.push({ name, version: record.version, downloaded: true });
    } finally {
      await fsp.rm(stage, { recursive: true, force: true });
    }
  }
  return prepared;
}

// Resolve from the final archive so a development dependency cannot mask a missing production module.
// Native binaries must also exist outside ASAR.
function verifySharpRuntimePackage(archive, platform, arch) {
  const files = new Set(asar.listPackage(archive).map((name) => name.replace(/\\/g, "/").replace(/^\/+/, "")));
  const manifest = JSON.parse(asar.extractFile(archive, "package.json").toString());
  if (!manifest.dependencies?.sharp) throw new Error("sharp-package-runtime-dependency-missing");
  if (!files.has("node_modules/sharp/package.json")) throw new Error("sharp-package-file-missing:node_modules/sharp/package.json");
  const nativeRoot = `node_modules/@img/sharp-${platform}-${arch}/`;
  const nativeFiles = [...files].filter((name) => name.startsWith(nativeRoot) && name.endsWith(".node"));
  if (!nativeFiles.length) throw new Error(`sharp-package-native-missing:${platform}-${arch}`);
  for (const file of nativeFiles) {
    if (!fs.existsSync(path.join(`${archive}.unpacked`, file))) throw new Error(`sharp-package-native-not-unpacked:${file}`);
  }
  if (platform !== "win32") {
    const vipsRoot = `node_modules/@img/sharp-libvips-${platform}-${arch}/`;
    const libraries = [...files].filter((name) => name.startsWith(vipsRoot) && /\.(?:dylib|so(?:\.\d+)*)$/.test(name));
    if (!libraries.length || libraries.some((file) => !fs.existsSync(path.join(`${archive}.unpacked`, file)))) {
      throw new Error(`sharp-package-libvips-missing:${platform}-${arch}`);
    }
  }
  return { platform, arch, nativeFiles: nativeFiles.length };
}

module.exports = { prepareSharpNativeDependencies, verifySharpRuntimePackage };
