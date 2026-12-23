import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { userDataPath } from "../runtime-paths";
import { realClaudeConfigDir } from "./claude-product-home";
import { cliUserHome } from "./product-home-identity";
import { withPythonRuntimeBoundary } from "./python-cache";

/*
 * The engine runs with PYTHONDONTWRITEBYTECODE (python-cache.ts: nothing may be written into the signed bundle), and
 * nothing ever filled the per-user cache it is allowed to READ, so every start compiled all of its Python again. That is
 * most of the wait: the code-map slice before each message 279 -> 63 ms, and the memory hook a CLI runs
 * before every Bash/Edit/Write 391 -> 121 ms (macOS's own Python 406 -> 221), 2,994 runs in three days.
 *
 * This fills that cache once per engine and interpreter, in the background, with hash-checked files: Python compares
 * each one with its source on every start, so a changed engine is compiled again (as before), never run from an old file.
 */

export interface BytecodeTarget {
  python: string;
  /** Arguments that select the interpreter itself (`py -3`). */
  pythonArgs?: string[];
  /** Engine folder exactly as the engine's own start names it: the cache is keyed by that path. */
  root: string;
  prefix: string;
}

const START_DELAY_MS = 8_000;
const RUN_TIMEOUT_MS = 180_000;
const PACKAGES = ["agentlas_cloud", "ontology"];

/** Every file of the engine's packages, subfolders too (its tool server lives in them: 0.76 -> 0.42 s per start). Imports nothing but the entry modules; every module they pull in (the standard library too) is then compiled by hash. */
const SCRIPT = `
import importlib, importlib.util, os, py_compile, sys
root = sys.argv[1]
sys.path.insert(0, root)
files = set()
for package in ${JSON.stringify(PACKAGES)}:
    folder = os.path.join(root, package)
    for where, folders, names in os.walk(folder):
        folders[:] = [name for name in folders if not name.startswith((".", "__pycache__"))]
        files.update(os.path.join(where, name) for name in names if name.endswith(".py"))
for name in ("agentlas_cloud.memory_hook", "agentlas_cloud.cli", "agentlas_cloud.context_map", "agentlas_cloud.mcp_stdio", "ontology.cli", "runpy"):
    try:
        importlib.import_module(name)
    except BaseException:
        pass
files.update(f for f in (getattr(m, "__file__", None) for m in list(sys.modules.values())) if f and f.endswith(".py"))
done = 0
for file in sorted(files):
    try:
        py_compile.compile(file, cfile=importlib.util.cache_from_source(file), doraise=True,
                           invalidation_mode=py_compile.PycInvalidationMode.CHECKED_HASH)
        done += 1
    except Exception:
        pass
print(done)
`;

function markerFor(target: BytecodeTarget): string {
  const stamp = (file: string): string => { try { const s = fs.statSync(file); return `${s.size}:${s.mtimeMs}`; } catch { return "-"; } };
  const key = createHash("sha256").update(JSON.stringify([SCRIPT, target.python, stamp(target.python), target.root, target.prefix,
    ...PACKAGES.map((name) => stamp(path.join(target.root, name))), stamp(path.join(target.root, "manifest.json"))])).digest("hex");
  return userDataPath("cache", `python-bytecode-ready-${key.slice(0, 24)}`);
}

/** Fills the cache for one engine and interpreter. Resolves to the number of files, 0 when it was done before or could not be. */
export async function warmPythonBytecode(target: BytecodeTarget): Promise<number> {
  const marker = markerFor(target);
  try {
    if (!path.isAbsolute(target.prefix) || !fs.existsSync(path.join(target.root, PACKAGES[0]!))) return 0;
    fs.mkdirSync(path.dirname(marker), { recursive: true, mode: 0o700 });
    // The marker is taken first, so the app and its background service do not both do the work.
    fs.closeSync(fs.openSync(marker, "wx", 0o600));
  } catch { return 0; }
  const count = await new Promise<number>((resolve) => {
    let out = "";
    try {
      fs.mkdirSync(target.prefix, { recursive: true, mode: 0o700 });
      const child = spawn(target.python, [...(target.pythonArgs ?? []), "-c", SCRIPT, target.root], {
        cwd: target.prefix, windowsHide: true, stdio: ["ignore", "pipe", "ignore"], timeout: RUN_TIMEOUT_MS,
        env: { ...withPythonRuntimeBoundary(target.python), PYTHONPYCACHEPREFIX: target.prefix },
      });
      try { if (child.pid) os.setPriority(child.pid, 10); } catch { /* an ordinary priority is fine */ }
      child.stdout.on("data", (chunk) => { out += chunk; });
      child.once("error", () => resolve(0));
      child.once("close", (code) => resolve(code === 0 ? Number.parseInt(out.trim().split("\n").pop()!, 10) || 0 : 0));
    } catch { resolve(0); }
  });
  // A run that failed is tried again by the next start of the app.
  if (count === 0) { try { fs.renameSync(marker, `${marker}.failed`); } catch { /* another process replaced it */ } }
  return count;
}

/**
 * The engine's copy a Claude CLI runs its hooks from (the installed plugin), with the cache folder that copy reads
 * (its own bin/agentlas-python-cache-boundary). Null where there is none; its Windows start is a shell path of its own.
 */
export function claudeHookEngine(env: NodeJS.ProcessEnv = process.env): { root: string; prefix: string } | null {
  if (process.platform === "win32") return null;
  try {
    const installed = JSON.parse(fs.readFileSync(path.join(realClaudeConfigDir(env), "plugins", "installed_plugins.json"), "utf8")) as { plugins?: Record<string, unknown> };
    const rows = Object.entries(installed.plugins ?? {}).filter(([id]) => id.endsWith("@agentlas-core-engine")).flatMap(([, value]) => Array.isArray(value) ? value : []);
    const root = rows.map((row) => (row as { installPath?: unknown })?.installPath)
      .find((dir): dir is string => typeof dir === "string" && path.isAbsolute(dir) && fs.existsSync(path.join(dir, "bin", "agentlas-memory-hook")));
    if (!root) return null;
    const home = fs.realpathSync(cliUserHome(env));
    return { root, prefix: process.platform === "darwin" ? path.join(home, "Library", "Caches", "Agentlas", "python") : path.join(home, ".cache", "agentlas", "python") };
  } catch { return null; }
}

/**
 * The interpreter that copy's own start (bin/agentlas-memory-hook) takes: HEPHAESTUS_PYTHON, its own bin/python3, then the PATH's. Its own one is a
 * wrapper the installer writes; it names the app's bundled Python and the cache folder itself. Compiling for the PATH's Python
 * instead left every hook start as slow as before (a bundled 3.12 ran, the files were made for 3.14).
 */
export function claudeHookPython(root: string, pathPython: () => string | null, env: NodeJS.ProcessEnv = process.env): string | null {
  if (env.HEPHAESTUS_PYTHON) return env.HEPHAESTUS_PYTHON;
  const own = path.join(root, "bin", "python3");
  try { fs.accessSync(own, fs.constants.X_OK); return own; } catch { return pathPython(); }
}

const scheduled = new Set<string>();

/** Called where an engine start is resolved: once per engine and interpreter in this process, after the start itself. */
export function scheduleBytecodeWarm(engine: BytecodeTarget, pathPython: () => string | null): void {
  const key = `${engine.python}\0${engine.root}`;
  if (scheduled.has(key)) return;
  scheduled.add(key);
  setTimeout(() => {
    void (async () => {
      await warmPythonBytecode(engine);
      const hook = claudeHookEngine();
      const python = hook ? claudeHookPython(hook.root, pathPython) : null;
      if (hook && python) await warmPythonBytecode({ python, ...hook });
    })().catch(() => undefined);
  }, START_DELAY_MS).unref();
}
