#!/usr/bin/env node
// Contract: every module the background service (daemon/main.js, run with ELECTRON_RUN_AS_NODE) can reach loads
// without the 'electron' module, except the GUI-only modules listed below that the daemon never executes.
//
// Production 2026-10-10 (desktop 1.2.83 -> 1.2.84): One personal-native modules under electron/secrets imported
// BrowserWindow/dialog at top level; mcp/client -> one-personal-native-main-owner pulled them into the daemon, which
// then failed "Cannot find module 'electron'" on every start and restarted every ~15 s (local models, mobile
// bridge, invocations all down). Requires a built dist/electron.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const repo = path.resolve(__dirname, "..");
const dist = path.join(repo, "dist", "electron");
const electronBin = path.join(repo, "node_modules", ".bin", "electron");
if (!fs.existsSync(path.join(dist, "daemon", "main.js"))) { console.log("SKIP: dist/electron not built"); process.exit(0); }
if (!fs.existsSync(electronBin)) { console.log("SKIP: electron not installed"); process.exit(0); }

// Reachable from daemon/main.js only through GUI code paths (1.2.83 baseline, the last daemon that started cleanly).
const GUI_ONLY = new Set([
  "automation-scheduler.js", "browser/agent-download.js", "browser/annotation.js", "browser/download-registry.js",
  "browser/native-cdp-relay.js", "browser/native-session-cookie-import.js",
  "computer-use/control-server.js", "computer-use/native-driver.js", "computer-use/native-guest.js",
  "computer-use/preview.js", "mac-permissions.js", "native-view-bounds.js",
  "one/context-platform.js", "telegram/connect.js", "work-live-view.js",
  "workflow/live-run.js",
]);
// The services the daemon actually starts; each must load. login-recovery-runtime is loaded on demand by mcp/client at
// every browser/computer-use result boundary in daemon runs (production 1.3.5: MODULE_NOT_FOUND withheld every result).
const REQUIRED = ["invocation/service.js", "mcp/client.js", "browser/login-recovery-runtime.js", "mobile-bridge/runtime.js",
  "daemon/local-model-rpc.js", "one/supervisor.js"];

const probe = `
const Module = require("module"); const fs = require("fs"); const path = require("path");
const orig = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) { if (req === "electron") { const e = new Error("Cannot find module 'electron'"); e.code = "MODULE_NOT_FOUND"; throw e; } return orig.call(this, req, ...rest); };
const root = process.argv[1]; const entry = path.join(root, "daemon/main.js");
const seen = new Set([entry]); const q = [entry];
while (q.length) { const f = q.shift(); let src; try { src = fs.readFileSync(f, "utf8"); } catch { continue; }
  for (const m of src.matchAll(/require\\(\\s*["']([^"']+)["']\\s*\\)/g)) { const s = m[1]; if (!s.startsWith(".")) continue;
    let t = path.resolve(path.dirname(f), s); if (!t.endsWith(".js")) t = fs.existsSync(t + ".js") ? t + ".js" : path.join(t, "index.js");
    if (!seen.has(t)) { seen.add(t); q.push(t); } } }
seen.delete(entry);
const fails = [];
for (const f of [...seen].sort()) { try { require(f); } catch (e) { if (/Cannot find module 'electron'/.test(String(e && e.message))) fails.push(path.relative(root, f)); } }
process.stdout.write(JSON.stringify({ reachable: seen.size, fails }));
setTimeout(() => process.exit(0), 50);
`;
const home = fs.mkdtempSync(path.join(os.tmpdir(), "daemon-electron-"));
const run = spawnSync(electronBin, ["-e", probe, dist], {
  cwd: os.tmpdir(), encoding: "utf8", timeout: 180_000,
  env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", HOME: home },
});
fs.rmSync(home, { recursive: true, force: true });
let result;
try { result = JSON.parse(run.stdout.slice(run.stdout.indexOf("{"))); } catch {
  console.error("FAIL: probe produced no result", run.status, run.signal, (run.stderr || "").slice(-800)); process.exit(1);
}
const unexpected = result.fails.filter((f) => !GUI_ONLY.has(f));
const missingRequired = REQUIRED.filter((f) => result.fails.includes(f));
if (result.reachable < 200) { console.error(`FAIL: only ${result.reachable} modules reachable from daemon/main.js`); process.exit(1); }
if (unexpected.length || missingRequired.length) {
  console.error(`FAIL: ${unexpected.length} daemon-reachable module(s) need 'electron' at load:\n  ${unexpected.join("\n  ")}`);
  process.exit(1);
}
console.log(`PASS daemon loads without electron (${result.reachable} reachable, ${result.fails.length} GUI-only, required services ok)`);
