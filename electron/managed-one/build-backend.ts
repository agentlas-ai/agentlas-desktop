/**
 * The Build backend of the paid cloud computer (managed-one host): what Desktop Main registers for the Build window (ipc.ts registerBuildWorkbenchIpc + registerTrackedBuildDeps), without a window.
 * With it `buildWorkbenchAvailable()` is true, the phone's `build.start` runs a tracked Build turn in this process (mobile-bridge/build-turns.ts), and the phone reads the saved Builds as it does on a desktop.
 *
 * Owner = the host's authenticated account (auth.ts getAuthenticatedSessionBinding follows the managed bearer). The runtime is the host's own (serving-only policy: agentlas serving).
 * Files: every Build workspace is created under the host's own data dir (`<userData>/mobile-builds`, see mobile-bridge/cloud-actions.ts workspaceParent) and granted for this process only (durable: false).
 * No window exists: the IPC channels of the Build window are given a registrar that keeps none of them. Loaded only by managed-one/host.ts.
 */
import fs from "node:fs";
import { getDb } from "../store/db";
import { getAuthenticatedSessionBinding } from "../auth";
import { resolveHephaestusBuildRequest, resolveHephaestusBuildRequestForRun } from "../hephaestus/build-access";
import { runHephaestusBuild } from "../hephaestus/builder";
import { buildTurnRefusal, registerBuildWorkbenchIpc, startBuildFilesSignal } from "../hephaestus/build-workbench-ipc";
import { activeBuilds, buildTranscripts, registerTrackedBuildDeps, type TrackedBuildDeps } from "../hephaestus/build-turn-tracked";
import { pickLocale } from "../runtime/status-i18n";
import type { StoredBuilderConversation } from "../hephaestus/builder-conversation-store";
import type { RuntimeSelection } from "../../shared/types";

const sameFolder = (a: string, b: string): boolean => { try { return fs.realpathSync.native(a) === fs.realpathSync.native(b); } catch { return a === b; } };

/** The managed host's owner: its authenticated account (never "local": a host with no session has no Build owner). */
export function managedBuilderOwner(): { userId: string; workspaceId: string; sessionId: string; scope: "account" } {
  const account = getAuthenticatedSessionBinding();
  if (!account) throw new Error("managed_build_owner_unavailable");
  return { ...account, scope: "account" as const };
}

function workspaceIdentity(workspace: string): StoredBuilderConversation["workspaceIdentity"] {
  const realPath = fs.realpathSync(workspace);
  const info = fs.statSync(realPath, { bigint: true });
  if (!info.isDirectory()) throw new Error("BUILD_WORKSPACE_UNAVAILABLE");
  return { realPath, dev: String(info.dev), ino: String(info.ino), birthtimeNs: String(info.birthtimeNs) };
}

/** Registers the Build backend in this process. Idempotent. */
export function registerManagedBuildBackend(): void {
  const owner = () => { const o = managedBuilderOwner(); return { userId: o.userId, workspaceId: o.workspaceId, scope: o.scope }; };
  registerBuildWorkbenchIpc({ handle: () => undefined }, {
    getDb,
    ownerBinding: owner,
    assertTrustedSender: () => { throw new Error("managed_host_has_no_window"); },
    isRunning: (folder) => [...buildTranscripts.values()].some((item) => item.running && item.workspace !== "" && sameFolder(item.workspace, folder)),
    activeEvents: (folder) => [...buildTranscripts.values()].filter((item) => item.running && item.workspace !== "" && sameFolder(item.workspace, folder)).at(-1)?.events ?? [],
    anyBuildActive: () => activeBuilds.size > 0,
  });
  const tracked: TrackedBuildDeps = {
    ownerBinding: managedBuilderOwner,
    getDb,
    workspaceIdentity,
    resolveRequest: (req) => resolveHephaestusBuildRequest(req) as never,
    resolveRequestForRun: (req, signal) => resolveHephaestusBuildRequestForRun(req, signal) as never,
    turnRefusal: buildTurnRefusal,
    startFilesSignal: (input) => startBuildFilesSignal(input as Parameters<typeof startBuildFilesSignal>[0]),
    runBuild: (runId, resolved, emit, signal, locale, onRuntimeResolved) => runHephaestusBuild(runId, resolved as never, emit, signal, locale, onRuntimeResolved as (runtime: RuntimeSelection) => void),
    locale: (req) => pickLocale(req),
  };
  registerTrackedBuildDeps(tracked);
}
