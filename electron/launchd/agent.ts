import { app } from "electron";
import path from "node:path";
import type { LaunchdStatus } from "../../shared/types";
import { requireConfiguredInstallIdentity } from "../install-identity";
import { openedStorePath, STORE_SCHEMA_VERSION } from "../store/db";
import { readDaemonAutostartStoreReady } from "../store/daemon-autostart";
import { buildDaemonAutostartCommand, inspectDaemonAutostart } from "../daemon/app-launcher";

/** The Settings toggle controls the identity-scoped agentlasd service. */
function command() {
  const appVersion = app.getVersion();
  const storeBootstrapToken = readDaemonAutostartStoreReady({ appVersion, requiredSchemaVersion: STORE_SCHEMA_VERSION });
  if (!storeBootstrapToken) throw new Error("daemon_autostart_store_not_bootstrapped");
  const storePath = openedStorePath();
  if (!storePath) throw new Error("daemon_autostart_store_unavailable");
  return buildDaemonAutostartCommand({ userDataDir: app.getPath("userData"), storePath,
    installIdentity: requireConfiguredInstallIdentity(), appVersion, execPath: process.execPath,
    daemonEntry: path.join(__dirname, "..", "daemon", "main.js"), requiredSchemaVersion: STORE_SCHEMA_VERSION, storeBootstrapToken });
}
async function status(action?: boolean): Promise<LaunchdStatus> {
  if (process.platform !== "darwin") return { supported: false, installed: false, loaded: false, plistPath: "" };
  try {
    const plan = command();
    const coordinator = await import("../daemon/autostart-coordinator");
    if (action !== undefined) coordinator.setAutostartIntent(action);
    const result = action === undefined ? inspectDaemonAutostart(plan) : await coordinator.reconcileAutostartIntent(plan);
    return { supported: true, installed: result.installed, loaded: result.loaded, plistPath: result.filePath };
  } catch (error) {
    return { supported: true, installed: false, loaded: false, plistPath: "",
      error: error instanceof Error ? error.message : "daemon_autostart_failed" };
  }
}
export function launchdStatus(): Promise<LaunchdStatus> { return status(); }
export function enableLaunchd(): Promise<LaunchdStatus> { return status(true); }
export function disableLaunchd(): Promise<LaunchdStatus> { return status(false); }
