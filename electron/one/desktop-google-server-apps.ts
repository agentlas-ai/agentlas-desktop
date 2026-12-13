import { createServerApps, type ServerApps, type ServerAppsAnswer } from "./server-apps";

const GOOGLE_READ_TOOLS: Readonly<Record<string, ReadonlySet<string>>> = Object.freeze({
  "google-drive-files": new Set(["files_list", "files_get", "document_read", "spreadsheet_read", "presentation_read"]),
  "gmail-read": new Set(["messages_list", "messages_get"]),
});

function googleReadTool(connectorId: unknown, tool: unknown): boolean {
  return typeof connectorId === "string" && Object.hasOwn(GOOGLE_READ_TOOLS, connectorId) &&
    typeof tool === "string" && GOOGLE_READ_TOOLS[connectorId].has(tool);
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;

/** Only native-known read operations are projected, regardless of other catalog claims. */
function validateDiscovery(body: Record<string, unknown>): Record<string, unknown> | null {
  if (body.same === true) return { same: true };
  if (!Array.isArray(body.apps)) return null;
  const apps = body.apps.flatMap((raw) => {
    const app = asRecord(raw);
    if (!app || !Array.isArray(app.tools)) return [];
    const tools = app.tools.filter((rawTool) => {
      const tool = asRecord(rawTool);
      const effects = asRecord(tool?.effects);
      return googleReadTool(app.connectorId, tool?.name) && effects?.readOnly === true &&
        effects.destructive !== true && effects.costsMoney !== true;
    });
    return tools.length > 0 ? [{ ...app, tools }] : [];
  });
  // A newer denial or unavailable connection must not retain an older list for it.
  return { apps, rev: body.rev, complete: body.complete };
}

type Ports = {
  sessionKey(): string | null;
  request(input: { body?: Record<string, unknown>; rev?: string; waitMs: number }): Promise<Response>;
  computerHas(): Promise<ReadonlySet<string>>;
};

/** Google account grants belong to the current native Agentlas session, independent of One Home. */
export function createDesktopGoogleServerApps(ports: Ports) {
  let scoped: { key: string; apps: ServerApps } | null = null;
  let refreshFlight: Promise<unknown> | null = null;

  function current(): ServerApps | null {
    const key = ports.sessionKey();
    if (!key) { reset(); return null; }
    if (scoped?.key === key) return scoped.apps;
    const isCurrent = () => scoped?.apps === apps && ports.sessionKey() === key;
    const unavailable: ServerAppsAnswer = { ok: false, code: "authentication_required" };
    const apps: ServerApps = createServerApps({
      now: Date.now,
      userId: () => isCurrent() ? key : null,
      switchOn: isCurrent,
      standing: () => isCurrent() ? { ok: true, epoch: 0 } : { ok: false, why: "authentication_required" },
      refreshPointer: async () => undefined,
      loadState: () => null,
      saveState: () => undefined,
      clearState: () => undefined,
      computerHas: ports.computerHas,
      async call(route, fields, waitMs) {
        if (!isCurrent()) return unavailable;
        if (route === "tools/tasks") return { ok: false, status: 404, code: "task_not_found" };
        let request: Parameters<Ports["request"]>[0] = { waitMs };
        if (route === "tools/call") {
          if (fields.allowWrite === true) return { ok: false, status: 403, code: "write_not_allowed" };
          if (!googleReadTool(fields.connectorId, fields.tool)) return { ok: false, status: 404, code: "tool_not_found" };
          request = { waitMs, body: { callId: fields.callId, connectorId: fields.connectorId, tool: fields.tool, arguments: fields.arguments } };
        } else if (typeof fields.rev === "string" && /^[0-9a-f]{32}$/.test(fields.rev)) {
          request.rev = fields.rev;
        }
        try {
          const response = await ports.request(request);
          const body = asRecord(await response.json());
          if (!isCurrent()) return unavailable;
          if (!response.ok) return { ok: false, status: response.status, body };
          if (!body || response.status !== 200) return { ok: false, status: 502, code: "tools_unavailable" };
          if (route === "tools/call") return { ok: true, status: 200, body };
          const discovery = validateDiscovery(body);
          return discovery ? { ok: true, status: 200, body: discovery } : { ok: false, status: 502, code: "tools_unavailable" };
        } catch {
          return isCurrent() ? { ok: false, unreachable: true } : unavailable;
        }
      },
    });
    scoped = { key, apps };
    refreshFlight = null;
    return apps;
  }

  function reset(): void {
    scoped = null;
    refreshFlight = null;
  }

  async function refresh(force = false): Promise<void> {
    const apps = current();
    if (!apps) return;
    if (refreshFlight && !force) { await refreshFlight; return; }
    const flight = apps.list(force ? "start" : "turn");
    refreshFlight = flight;
    try { await flight; }
    finally { if (refreshFlight === flight) refreshFlight = null; }
  }

  return { current, refresh, reset };
}
