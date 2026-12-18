/** A host bootstrap for the existing One domain and prepared invocation service.
 * No provider loop, prompt, queue or Mobile protocol is reimplemented here. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { timingSafeEqual, randomUUID } from "node:crypto";
import type { ManagedOneBootstrap, ManagedOneHealth } from "../../shared/managed-one";
import { configureManagedOneAuthentication, managedOneAuthentication, managedOneHeaders, managedOneAuthenticationEpoch, managedOneFeatures } from "./auth";
import { activeBuilds } from "../hephaestus/build-turn-tracked";
import { createManagedOneActivityMonitor, managedScheduledWork, managedOneNextWakeAt, shouldPushManagedOneRenewal, isManagedOneActivityOnlyRenewal } from "./activity";
import { createManagedOneSnapshot, managedEngineMemoryRoot, restoreManagedOneSnapshot } from "./snapshot";
import { createManagedPlacesRequestDeps } from "./places";
import { sameFileIdentity } from "../../shared/file-identity";

export interface ManagedOneHostOptions { port?: number; fetch?: typeof globalThis.fetch; onDrained?(): void }
export async function startManagedOneHost(raw: unknown, options: ManagedOneHostOptions = {}) {
  const config = configureManagedOneAuthentication(raw);
  const root = config.userDataDir;
  const port = options.port ?? 43127;
  if (!Number.isSafeInteger(port) || port < 0 || port > 65535) throw new Error("managed_one_control_port_invalid");
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  if (fs.realpathSync(root) !== root || fs.lstatSync(root).isSymbolicLink()) throw new Error("managed_one_data_directory_not_canonical");
  if (process.platform !== "win32" && (fs.statSync(root).mode & 0o077) !== 0) throw new Error("managed_one_data_directory_not_private");
  const ownerFile = path.join(root, "managed-one-owner.json"), lockFile = path.join(root, ".managed-one-process.lock");
  const binding = { hostId: config.hostId, userId: config.userId, workspaceId: config.workspaceId };
  const files = fs.readdirSync(root);
  if (!fs.existsSync(ownerFile) && files.some(name => name !== ".managed-one-process.lock")) throw new Error("managed_one_existing_unowned_data");
  if (fs.existsSync(ownerFile)) {
    const prior = JSON.parse(fs.readFileSync(ownerFile, "utf8"));
    if (JSON.stringify(prior.binding) !== JSON.stringify(binding) || !Number.isSafeInteger(prior.generation) || prior.generation > config.generation) throw new Error("managed_one_store_authority_changed");
  }
  const acquire = () => fs.openSync(lockFile, "wx", 0o600);
  let lock: number;
  try { lock = acquire(); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    const priorFile = fs.lstatSync(lockFile);
    const prior = JSON.parse(fs.readFileSync(lockFile, "utf8"));
    if (!Number.isSafeInteger(prior.pid) || prior.pid < 1) throw new Error("managed_one_process_owner_unknown");
    try { process.kill(prior.pid, 0); throw new Error("managed_one_process_owner_live"); }
    catch (cause) { if ((cause as NodeJS.ErrnoException).code !== "ESRCH") throw cause; }
    const currentFile = fs.lstatSync(lockFile);
    if (currentFile.dev !== priorFile.dev || currentFile.ino !== priorFile.ino) throw new Error("managed_one_process_owner_changed");
    fs.unlinkSync(lockFile); lock = acquire();
  }
  const stat = fs.fstatSync(lock);
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, hostId: config.hostId, generation: config.generation }));
  const ownerTemporary = `${ownerFile}.${process.pid}.tmp`;
  fs.writeFileSync(ownerTemporary, JSON.stringify({ binding, generation: config.generation }), { mode: 0o600, flag: "wx" });
  fs.renameSync(ownerTemporary, ownerFile);
  // A new computer made from a snapshot gets its databases back before anything opens them. Never over existing data.
  if (config.restoreFrom) await restoreManagedOneSnapshot({ root, file: config.restoreFrom, sha256: config.restoreSha256! });
  let accepting = true, stopped = false, supervisorReady = false;
  const assertOwner = () => {
    if (!accepting || !managedOneAuthentication()) throw new Error("managed_one_host_admission_closed");
    const actual = fs.lstatSync(lockFile);
    if (!sameFileIdentity(actual, stat)) throw new Error("managed_one_process_fenced");
  };
  // Bootstrap credentials never enter process.env or a model-visible file.
  for (const key of Object.keys(process.env)) if (/^AGENTLAS_MANAGED_ONE_.*(?:TOKEN|SECRET|BOOTSTRAP|CREDENTIAL|BEARER)/.test(key)) delete process.env[key];
  process.env.AGENTLAS_USER_DATA = root;
  process.env.AGENTLAS_MOBILE_BRIDGE_HOST = "127.0.0.1";
  process.env.AGENTLAS_STORE_PATH = path.join(root, "agentlas.sqlite");
  // The cloud computer is a tool and keeps NO durable memory: the phone is the memory home, the server holds
  // the working copy, and any context a task needs arrives inside the handed task. The engine still needs a memory database to run, so it
  // gets a throwaway one that is emptied at every start and lives outside everything a snapshot reads. An earlier memory folder is not used.
  process.env.AGENTLAS_MEMORY_ROOT = managedEngineMemoryRoot(root);
  fs.rmSync(process.env.AGENTLAS_MEMORY_ROOT, { recursive: true, force: true });
  fs.mkdirSync(process.env.AGENTLAS_MEMORY_ROOT, { recursive: true, mode: 0o700 });
  // The image installs Chromium under /opt/ms-playwright. A sandbox command may not inherit the image's ENV, so name the folder here.
  if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync("/opt/ms-playwright")) process.env.PLAYWRIGHT_BROWSERS_PATH = "/opt/ms-playwright";
  // A daily HH:MM check-in is evaluated in the process time zone; the owner's zone, when given, makes it the owner's local time.
  if (config.timeZone) process.env.TZ = config.timeZone;
  const packageRoot = [path.resolve(__dirname,"../../.."),path.resolve(__dirname,"../..")].find(candidate => {
    try { return JSON.parse(fs.readFileSync(path.join(candidate,"package.json"),"utf8")).name === "agentlas-desktop"; } catch { return false; }
  });
  if (!packageRoot) throw new Error("managed_one_runtime_package_missing");
  const appVersion = JSON.parse(fs.readFileSync(path.join(packageRoot,"package.json"),"utf8")).version as string;
  process.env.AGENTLAS_RUNTIME_APP_METADATA = JSON.stringify({version:appVersion,isPackaged:true,appPath:packageRoot,resourcesPath:packageRoot});
  const [{ setUserDataDir }, identity, store, owners, policy, auth, proxy] = await Promise.all([
    import("../runtime-paths"), import("../install-identity"), import("../store/db"), import("../store/invocation-run-owners"),
    import("../runtime/host-tool-permission-policy"), import("../auth"), import("../mcp-tools/proxy-server"),
  ]);
  setUserDataDir(root);
  identity.configureInstallIdentity(identity.managedCloudInstallIdentity(root));
  // A managed identity is not the official channel, so the browser launcher refuses to start until its private profile, launcher and
  // port record exist (install-browser-boundary: "browser-install-port-unconfigured" made every browser probe fail).
  // Desktop does this in main.ts; this host has no main.ts, so it does it here, before any tool probe.
  {
    const boundary = await import("../browser/install-browser-boundary");
    const appData = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
    boundary.configureInstallBrowserBoundary(root, path.join(appData, "Agentlas"));
    await boundary.prepareInstallBrowserBoundary();
  }
  (await import("../runtime/selection")).configureServingOnlyHostPolicy(()=>!!managedOneAuthentication());
  (await import("../one/supervisor-os-execution")).configureSupervisorScreenPolicy(Object.freeze({computerUse:false,reason:"managed_one_computer_use_unavailable"}));
  (await import("../memory/durable-policy")).configureDurableMemoryPolicy(Object.freeze({reason:"managed_one_keeps_no_memory"}));
  // Explicit writer authority is restricted to this fenced, isolated service store.
  store.initStore({ migrationRole: "owner" });
  owners.configureInvocationProcessOwner("daemon", `managed-one:${config.hostId}:${config.generation}:${randomUUID()}`);
  owners.invocationRunOwners.releaseAbandoned("daemon", owners.invocationProcessOwner().ownerId);
  // The same proof ends the sign-in waits an earlier host parked and could no longer resume (invocation/browser-login-wait).
  try { (await import("../invocation/browser-login-wait")).blockAbandonedBrowserLoginWaits("daemon", owners.invocationProcessOwner().ownerId); }
  catch { console.warn("[managed-one] abandoned sign-in wait sweep deferred"); }
  (await import("../architecture/seed")).seedBuiltinAgents();
  const { CONVERSATIONAL_ROLES } = await import("../../shared/runtime-roles");
  const { setModelRoleMembers } = await import("../store/model-roles");
  const { AGENTLAS_SERVING_DEFAULT_MODEL } = await import("../../shared/agentlas-serving");
  for (const role of CONVERSATIONAL_ROLES) setModelRoleMembers(role, [{ kind: "agentlas", backend: "agentlas", source: "agentlas:serving", model: AGENTLAS_SERVING_DEFAULT_MODEL, role, inherit: false }]);
  policy.installHostToolPermissionPolicy({ hostKind: "daemon", getAuthenticatedActorIds: auth.getAuthenticatedActorIds });
  if (await proxy.startMcpProxyApprovalServer() <= 0) throw new Error("managed_one_mcp_proxy_unavailable");
  (await import("../runtime/model-catalog")).installModelCatalogResolver();
  const supervisor = await import("../one/supervisor");
  supervisor.configureOneSupervisorDaemonHost({ ownerKind: "work-daemon", ownerEpoch: owners.invocationProcessOwner().ownerId, executor: "agentlas-cloud", assertAuthority: assertOwner });
  const domain = supervisor.oneSupervisor();
  await domain.snapshot();
  supervisorReady = true;
  // The Build backend (what Main registers for the Build window), so the phone's build.start runs a Build turn in this process (managed-one/build-backend.ts).
  try { (await import("./build-backend")).registerManagedBuildBackend(); }
  catch (error) { console.warn(`[managed-one] build backend not registered: ${error instanceof Error ? error.message.slice(0, 120) : "unknown"}`); }
  const bridge = await import("../mobile-bridge/runtime");
  const pairing = await import("../mobile-bridge/pairing");
  const { MOBILE_BRIDGE_PROTOCOL_VERSION } = await import("../../shared/mobile-bridge");
  const identityFile = pairing.mobileBridgeHostIdentityPath(root);
  fs.mkdirSync(path.dirname(identityFile), { recursive: true, mode: 0o700 });
  if (!fs.existsSync(identityFile)) fs.writeFileSync(identityFile, JSON.stringify({ version: MOBILE_BRIDGE_PROTOCOL_VERSION, hostId: config.hostId, createdAt: new Date().toISOString() }), { flag: "wx", mode: 0o600 });
  if (pairing.loadOrCreateMobileBridgeHostIdentity(root).hostId !== config.hostId) throw new Error("managed_one_mobile_host_identity_changed");
  // The paid cloud computer reads and answers its hand-off rows with its managed bearer; the server accepts it only for this host's own rows.
  const managedPlaces = Object.freeze(createManagedPlacesRequestDeps({ ...(options.fetch ? { fetch: options.fetch } : {}) }));
  // A borrowed Hub agent needs the Hub's runtime bundle. The engine has no sign-in here, so its Hub client is pointed at a loopback relay that adds this host's
  // managed bearer for the owner's own Hub runtime fetches (hub-link.ts). Not fatal: without it a borrow reports the Hub unavailable and the rest keeps working.
  let hubLink: import("./hub-link").ManagedHubLink | null = null;
  try { const hub = await import("./hub-link"); hubLink = await hub.startManagedHubLink(hub.managedHubRelayDeps({ ...(options.fetch ? { fetch: options.fetch } : {}) })); }
  catch { console.warn("[managed-one] hub link not started"); }
  // Cloud sign-in view (cloud-sign-in.ts): the owner signs in to an assistant site in this computer's browser from the phone, so the relay below
  // finds a signed-in conversation. Only a host with the browser feature has it; a load failure leaves the rest working (the phone is told "unavailable").
  let signInViews: import("./cloud-sign-in").CloudSignInViews | null = null;
  if (managedOneFeatures().browser) {
    try {
      const [view, viewBrowser] = await Promise.all([import("./cloud-sign-in"), import("./cloud-sign-in-browser")]);
      signInViews = view.createCloudSignInViews({
        browser: viewBrowser.createCdpSignInViewBrowser(), now: Date.now, sleep: ms => new Promise(resolve => { setTimeout(resolve, ms).unref(); }),
        onSignedIn: view.createManagedSignedInReporter({ ...(options.fetch ? { fetch: options.fetch } : {}) }), log: line => console.info(line),
      });
    } catch { signInViews = null; console.warn("[managed-one] cloud sign-in view not started"); }
  }
  await bridge.startAgentlasMobileBridge({ userDataPath: root, appVersion, displayName: "Agentlas One Cloud",
    hostAuthority:Object.freeze({
      places:managedPlaces,
      sessionActive:()=>!!managedOneAuthentication(),
      workspaceId:()=>managedOneAuthentication()?.workspaceId ?? null,
      goalControl:false as const,
      managedHost:true as const,
      ...(signInViews ? { cloudSignIn: signInViews.port } : {}),
      relayEndpoint:config.relayUrl,
      relayAuthentication:Object.freeze({current(){
        const epoch=managedOneAuthenticationEpoch("relay"),headers=managedOneHeaders("relay");
        return epoch && headers ? {epoch,headers} : null;
      }}),
    }),
  });
  const { invocationService } = await import("../invocation/service");
  const { drainInvocationService } = await import("../runtime/invocation-lifecycle");
  const { drainRunChildrenForHostShutdown, liveRunChildCount } = await import("../runtime/exec");
  const { mobileBridgePhoneActivityAt } = await import("../mobile-bridge/relay");
  // Graph automations: the same scheduler the window app runs (its 5 s startup tick catches up what came due while this computer was paused).
  // It never needs the 'electron' module here (isElectronMainProcess is false: no desktop notifications). A load failure leaves the
  // computer without schedules but never stops it from serving the phone.
  let scheduler: typeof import("../automation-scheduler") | null = null;
  try { scheduler = await import("../automation-scheduler"); scheduler.startAutomationScheduler(); }
  catch { scheduler = null; console.warn("[managed-one] automation scheduler not started"); }
  // Agents Chat relay (agents-chat-relay.ts): this computer opens a "check your room" turn in the owner's signed-in assistant conversation when the
  // server has a job for it. Only a host with the browser feature runs it (the paid cloud computer); a load failure leaves the rest working.
  let relay: import("./agents-chat-relay").AgentsChatRelayRunner | null = null;
  let relayTimer: ReturnType<typeof setInterval> | undefined, relayFirst: ReturnType<typeof setTimeout> | undefined;
  if (managedOneFeatures().browser) {
    try {
      const [runner, browser] = await Promise.all([import("./agents-chat-relay"), import("./agents-chat-relay-browser")]);
      relay = runner.createAgentsChatRelayRunner({
        api: runner.createManagedRelayApi({ ...(options.fetch ? { fetch: options.fetch } : {}) }), browser: browser.createCdpRelayBrowser(), state: runner.createRelayStateFile(root),
        webOrigin: () => managedOneAuthentication()?.webBaseUrl ?? "", now: Date.now, sleep: ms => new Promise(resolve => { setTimeout(resolve, ms).unref(); }), log: line => console.info(line),
      });
      const tick = () => { if (accepting && managedOneAuthentication()) void relay?.runOnce().catch(() => undefined); };
      relayFirst = setTimeout(tick, 3_000); relayFirst.unref();
      relayTimer = setInterval(tick, 15_000); relayTimer.unref();
    } catch { relay = null; console.warn("[managed-one] agents chat relay not started"); }
  }
  // The server refused to extend this computer (session limit) while a run was still live: it will pause, so ask to be woken at once.
  let sessionLimited = false;
  // A Build turn (a phone's "만들기", build-turn-tracked's registry) is live work too: without it the computer paused mid-build and the engine died.
  const liveRuns = () => invocationService.activeRunIds().length + liveRunChildCount() + activeBuilds.size;
  // What the server needs to let an idle computer pause: a live run, an automation, or a scheduled review, or a recent phone request.
  const activity = createManagedOneActivityMonitor({
    now: Date.now, phoneActivityAt: mobileBridgePhoneActivityAt,
    // A relay job in the browser is live work too: the computer must not pause between typing a message and seeing it sent.
    liveWork: () => liveRuns() + (scheduler?.automationWorkInFlight() ?? 0) + (relay?.inFlight() ?? 0) + (signInViews?.active() ?? 0),
    scheduledWork: lookaheadMs => managedScheduledWork(store.getDb(), Date.now(), lookaheadMs),
    nextWakeAt: () => managedOneNextWakeAt(store.getDb(), Date.now()),
    workRemainsOverLimit: () => sessionLimited && liveRuns() + (scheduler?.automationWorkInFlight() ?? 0) > 0,
  });
  // The wake time of this computer at the moment it drained (the /drain reply), read before the store closes. undefined = not read;
  // null = read, nothing scheduled (the server then clears the time the last renewal gave it).
  let drainNextWakeAt: string | null | undefined;
  let drainPromise: Promise<boolean> | undefined;
  const drain = (): Promise<boolean> => drainPromise ??= (async () => {
    accepting = false; supervisorReady = false;
    supervisor.closeOneSupervisorHostAdmission();
    // No new automation starts; one already running gets the same bounded time as a model run to finish and record its outcome.
    scheduler?.closeAutomationDispatchForShutdown();
    // No new relay job is claimed. One in the browser gets a short time to finish; one that does not is settled by the server's own rule
    // (a send that was started and never reported is `unconfirmed` and is not sent again).
    // An open sign-in view ends (its tab is closed); the phone reads the end on its next picture request.
    await signInViews?.stopAll("host_stopping").catch(() => undefined);
    relay?.stop(); clearInterval(relayTimer); clearTimeout(relayFirst);
    for (const until = Date.now() + 10_000; relay && relay.inFlight() > 0 && Date.now() < until;) await new Promise(resolve => setTimeout(resolve, 100));
    clearInterval(renewTimer);
    await bridge.stopAgentlasMobileBridge();
    const settled = drainInvocationService(invocationService);
    const children = await drainRunChildrenForHostShutdown([], 10_000);
    const complete = await Promise.race([settled.then(() => true), new Promise<false>(resolve => { const timer=setTimeout(()=>resolve(false),20_000);timer.unref(); })]);
    // The replies of left words that settled while this host drained go to the service now (op replied / blocked, then `drained` when none is still pending): a later generation must not deliver those words again.
    await Promise.race([bridge.flushPluralReplies(), new Promise<void>(resolve => { const timer=setTimeout(resolve,8_000);timer.unref(); })]).catch(() => undefined);
    const automationsDeadline = Date.now() + 20_000;
    while (scheduler && scheduler.automationWorkInFlight() > 0 && Date.now() < automationsDeadline) await new Promise(resolve => setTimeout(resolve, 100));
    // Read after the runs settled (an automation advances its own next time) and before the store closes. A failed read says nothing.
    try { drainNextWakeAt = activity.sample().nextWakeAt ?? null; } catch { drainNextWakeAt = undefined; }
    if (!complete || children.timedOut || children.remaining || children.pendingEscalations || invocationService.activeRunIds().length || liveRunChildCount() || (scheduler?.automationWorkInFlight() ?? 0) > 0) return false;
    await hubLink?.close().catch(() => undefined);
    await proxy.stopMcpProxyApprovalServer();
    store.closeStore();
    fs.closeSync(lock); fs.unlinkSync(lockFile);
    stopped = true; return true;
  })().catch(() => false).then(confirmed => { if (!confirmed) drainPromise = undefined; return confirmed; });
  let renewalBusy = false, lastRenewalAt = 0, lastExtended = true;
  const renew = async () => {
    if (!accepting || renewalBusy) return;
    const active = managedOneAuthentication();
    if (!active) { void drain(); return; }
    // A renewal is also the activity report: the server extends the sandbox timeout only for a busy or recently used
    // computer. So it is sent when the token is near expiry, and about once a minute while the computer is in use.
    const sample = activity.sample();
    if (!shouldPushManagedOneRenewal({ now: Date.now(), expiresAt: active.expiresAt, lastRenewalAt, activity: sample })) return;
    lastRenewalAt = Date.now();
    // With more than 2 minutes of token left, this call only reports activity: the server answers credentials:null and keeps
    // the credentials we hold, so nothing is re-authenticated and phone connections are not touched.
    const activityOnly = isManagedOneActivityOnlyRenewal(lastRenewalAt, active.expiresAt);
    renewalBusy = true;
    try {
      const response = await (options.fetch ?? globalThis.fetch)(`${config.webBaseUrl}/api/managed-one/host/renew`, {
        method: "POST", headers: { ...managedOneHeaders("control"), "content-type": "application/json" },
        body: JSON.stringify({ hostId: config.hostId, generation: config.generation, activity: sample, ...(activityOnly ? { activityOnly: true } : {}) }), signal: AbortSignal.timeout(10_000), redirect: "error",
      });
      if (response.status === 401 || response.status === 403 || response.status === 409 || response.status === 410) { void drain(); return; }
      if (!response.ok) return;
      const value = await response.json() as { credentials: ManagedOneBootstrap["credentials"] | null; expiresAt: number; extended?: boolean; reason?: string };
      // The server decides whether the sandbox timeout was extended (a maximum continuous time, a usage cap). The host keeps working
      // either way and only leaves a trace when the answer changes; what to do about it is the server's call.
      if (value.extended === false && lastExtended) console.warn(`[managed-one] the server did not extend this computer's time (${typeof value.reason === "string" ? value.reason.slice(0, 80) : "no reason given"})`);
      lastExtended = value.extended !== false;
      sessionLimited = value.extended === false && value.reason === "session_limit";
      if (value.credentials) {
        configureManagedOneAuthentication({ ...config, credentials: value.credentials, expiresAt: value.expiresAt });
        bridge.refreshMobileBridgeRelayAuthentication();
      }
    } catch { /* A transient failure never invents a new generation; expiry closes admission. */ }
    finally { renewalBusy = false; }
  };
  const renewTimer = setInterval(() => { void renew(); }, 30_000); renewTimer.unref();
  const features = managedOneFeatures();
  const health = (): ManagedOneHealth => {
    const ready = accepting && supervisorReady && !!managedOneAuthentication();
    return { hostId: config.hostId, generation: config.generation, supervisorSchema: "agentlas.one-supervisor.v1", executor: "agentlas-cloud", supervisorReady: ready,
      relayReady: ready && bridge.mobileBridgeRelayReady(),
      capabilities: { one: ready && features.one, work: ready && features.work, goal: false, computerUse: false, team: ready && features.team, browser: ready && features.browser } };
  };
  const expected = Buffer.from(`Bearer ${config.controlBearer}`);
  const server = http.createServer((request, response) => {
    const supplied = Buffer.from(request.headers.authorization ?? "");
    response.setHeader("cache-control", "no-store"); response.setHeader("content-type", "application/json");
    const send = (status: number, value: unknown) => { response.statusCode = status; response.end(JSON.stringify(value)); };
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) { send(401, { error: "managed_one_control_unauthenticated" }); return; }
    const run = async () => {
      if (request.method === "GET" && request.url === "/health") return send(200, health());
      if (request.method === "POST" && ["/drain","/pair","/control/snapshot"].includes(request.url ?? "")) {
        let body = "";
        for await (const chunk of request) { body += chunk.toString(); if (Buffer.byteLength(body) > 2048) return send(400, { error: "managed_one_control_body_invalid" }); }
        let input: unknown; try { input = body ? JSON.parse(body) : {}; } catch { return send(400, { error: "managed_one_control_body_invalid" }); }
        const keys = request.url === "/drain" ? ["hostId","generation","exit"] : request.url === "/control/snapshot" ? ["hostId","generation"] : ["hostId","generation","requestId"];
        if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(key => !keys.includes(key))) return send(400, { error: "managed_one_control_body_invalid" });
        const command=input as {hostId?:unknown;generation?:unknown;exit?:unknown;requestId?:unknown};
        if (command.hostId !== config.hostId || command.generation !== config.generation) return send(409, { error: "managed_one_control_generation_changed" });
        if (request.url === "/control/snapshot") {
          // Works in any host state (also after /drain): it reads the files through its own connections and never blocks the host's writes.
          try { return send(200, await createManagedOneSnapshot(root)); }
          catch (error) { const code = error instanceof Error && /^managed_one_snapshot_[a-z_]+$/.test(error.message) ? error.message : "managed_one_snapshot_failed"; return send(503, { error: code }); }
        }
        if (request.url === "/drain") {
          if (Object.hasOwn(command,"exit") && command.exit !== true) return send(400, { error: "managed_one_control_body_invalid" });
          const confirmed = stopped || await drain();
          if (confirmed && command.exit) response.once("finish", () => options.onDrained?.());
          send(confirmed ? 200 : 503, { stopped: confirmed, ...(drainNextWakeAt !== undefined ? { nextWakeAt: drainNextWakeAt } : {}) }); return;
        }
        if (typeof command.requestId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/.test(command.requestId)) return send(400, { error: "managed_one_control_body_invalid" });
        if (!health().supervisorReady || !health().relayReady) return send(503, { error: "managed_one_host_not_ready" });
        assertOwner(); const payload = await bridge.issueMobileBridgePairing("managed"); assertOwner();
        return send(200, { pairingUri: JSON.stringify(payload) });
      }
      send(404, { error: "managed_one_control_method_unknown" });
    };
    void run().catch(() => send(503, { error: "managed_one_control_unavailable" }));
  });
  server.requestTimeout = 25_000; server.headersTimeout = 10_000; server.maxHeadersCount = 24;
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", resolve); });
  return { server, health, drain, renew, close: async () => { await drain(); await new Promise<void>(resolve=>server.close(()=>resolve())); } };
}
