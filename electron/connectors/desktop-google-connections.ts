import {
  DESKTOP_GOOGLE_CONNECTION_IDS,
  type DesktopGoogleConnection,
  type DesktopGoogleConnectionId,
  type DesktopGoogleConnectionPhase,
  type DesktopGoogleConnectionsSnapshot,
} from "../../shared/desktop-google-connections";

const GOOGLE_AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth";
export const DESKTOP_GOOGLE_CALLBACK = "agentlas://google-connections/callback";
const STATE_PATTERN = /^[A-Za-z0-9_-]{16,256}$/;
const CODE_PATTERN = /^[\x21-\x7e]{1,2048}$/;
const ERROR_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
const MAX_WAIT_MS = 10 * 60_000;

export function isDesktopGoogleCallback(url: string): boolean {
  return url === DESKTOP_GOOGLE_CALLBACK || url.startsWith(`${DESKTOP_GOOGLE_CALLBACK}?`);
}

type Binding = { userId: string; workspaceId: string; sessionId: string };
type Ports = {
  binding(): Binding | null;
  request(body?: Record<string, unknown>): Promise<Response>;
  expectedCallback(): string;
  openExternal(url: string): Promise<void>;
  changed(): void;
  connected?(): void;
};
type Pending = {
  id: DesktopGoogleConnectionId;
  binding: Binding;
  phase: DesktopGoogleConnectionPhase;
  state?: string;
  timer?: ReturnType<typeof setTimeout>;
};

function record(raw: unknown): Record<string, unknown> | null {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
}

function validId(raw: unknown): raw is DesktopGoogleConnectionId {
  return DESKTOP_GOOGLE_CONNECTION_IDS.some((id) => id === raw);
}

function sameBinding(a: Binding, b: Binding | null): boolean {
  return !!b && a.userId === b.userId && a.workspaceId === b.workspaceId && a.sessionId === b.sessionId;
}

function responseCode(body: Record<string, unknown> | null): string {
  for (const value of [body?.code, body?.error, body?.reason]) {
    if (typeof value === "string" && ERROR_PATTERN.test(value)) return value;
  }
  return "connection_unavailable";
}

function accountLabel(raw: unknown): string | undefined {
  if (typeof raw !== "string" || /[\p{C}]/u.test(raw)) return undefined;
  const label = raw.trim();
  return label && label.length <= 120 ? label : undefined;
}

function connectionRows(body: Record<string, unknown> | null): DesktopGoogleConnection[] | null {
  if (!Array.isArray(body?.items) || !Array.isArray(body.connections)) return null;
  const items = body.items.map(record);
  const connections = body.connections.map(record);
  return DESKTOP_GOOGLE_CONNECTION_IDS.map((id) => {
    const item = items.find((row) => row?.id === id);
    const connection = connections.find((row) => row?.id === id);
    const evidence = connection?.state ?? item?.state;
    const state = evidence === "connected" || evidence === "reconnect" || evidence === "saved" ? evidence : "not_connected";
    const label = accountLabel(connection?.accountLabel ?? item?.accountLabel);
    return { id, state, available: item?.eligibleHere === true, ...(label ? { accountLabel: label } : {}) };
  });
}

function authorizeUrl(raw: unknown, state: string, callback: string): string | null {
  if (typeof raw !== "string" || raw.length > 8_192) return null;
  try {
    const url = new URL(raw);
    if (url.origin + url.pathname !== GOOGLE_AUTHORIZE || url.username || url.password || url.hash) return null;
    const params = url.searchParams;
    if (params.getAll("state").length !== 1 || params.get("state") !== state ||
        params.getAll("redirect_uri").length !== 1 || params.get("redirect_uri") !== callback ||
        params.getAll("response_type").length !== 1 || params.get("response_type") !== "code") return null;
    return url.href;
  } catch {
    return null;
  }
}

export function createDesktopGoogleConnections(ports: Ports) {
  let pending: Pending | null = null;
  let notice: DesktopGoogleConnectionsSnapshot["notice"] = null;
  const owns = (flow: Pending) => pending === flow && sameBinding(flow.binding, ports.binding());

  function finish(flow: Pending, code?: string) {
    if (pending !== flow) return;
    clearTimeout(flow.timer);
    pending = null;
    notice = code ? { id: flow.id, code } : null;
    ports.changed();
    if (code === "check_status") ports.connected?.();
  }

  function reset() {
    if (pending) clearTimeout(pending.timer);
    pending = null;
    notice = null;
    ports.changed();
  }

  async function read(): Promise<DesktopGoogleConnectionsSnapshot> {
    const binding = ports.binding();
    const snapshot = (status: DesktopGoogleConnectionsSnapshot["status"], connections: DesktopGoogleConnection[] = []) =>
      ({ status, connections, pending: pending && { id: pending.id, phase: pending.phase }, notice });
    if (!binding) return snapshot("signed_out");
    try {
      const response = await ports.request();
      const rows = response.ok ? connectionRows(record(await response.json())) : null;
      if (!sameBinding(binding, ports.binding())) return snapshot(ports.binding() ? "unavailable" : "signed_out");
      return rows ? snapshot("ready", rows) : snapshot("unavailable");
    } catch {
      return snapshot(ports.binding() ? "unavailable" : "signed_out");
    }
  }

  async function start(id: unknown, refreshPicker?: unknown): Promise<void> {
    if (!validId(id) || (refreshPicker !== undefined && refreshPicker !== false && (refreshPicker !== true || id !== "google-drive-files"))) {
      throw new Error("invalid_google_connection");
    }
    if (pending) return;
    const binding = ports.binding();
    if (!binding) { notice = { id, code: "sign_in_required" }; ports.changed(); return; }
    const flow: Pending = { id, binding, phase: "starting" };
    pending = flow;
    notice = null;
    ports.changed();
    try {
      const response = await ports.request({ operation: "start", id, ...(refreshPicker === true ? { refreshPicker } : {}) });
      const body = record(await response.json());
      if (!owns(flow)) return;
      if (!response.ok) { finish(flow, responseCode(body)); return; }
      if (body?.connected === true) { finish(flow, "check_status"); return; }
      const state = body?.state;
      const url = typeof state === "string" && STATE_PATTERN.test(state)
        ? authorizeUrl(body?.authUrl, state, ports.expectedCallback()) : null;
      const expiresIn = typeof body?.expiresIn === "number" ? body.expiresIn * 1_000 : Number.NaN;
      const expiresAt = typeof body?.expiresAt === "string" ? Date.parse(body.expiresAt) - Date.now() : Number.NaN;
      const waitMs = Math.min(MAX_WAIT_MS, Number.isFinite(expiresIn) ? expiresIn : expiresAt);
      if (typeof state !== "string" || !url || !Number.isFinite(waitMs) || waitMs <= 0) {
        finish(flow, "invalid_authorization_response");
        return;
      }
      flow.state = state;
      flow.phase = "waiting";
      flow.timer = setTimeout(() => finish(flow, "authorization_expired"), waitMs);
      flow.timer.unref?.();
      ports.changed();
      try {
        await ports.openExternal(url);
      } catch {
        if (flow.phase === "waiting") finish(flow, "browser_open_failed");
      }
    } catch {
      if (owns(flow)) finish(flow, "connection_unavailable");
    }
  }

  async function complete(flow: Pending, state: string, code: string) {
    try {
      const response = await ports.request({ operation: "complete", state, code });
      const body = record(await response.json());
      if (owns(flow)) finish(flow, response.ok && body?.connected === true ? "check_status" : responseCode(body));
    } catch {
      if (owns(flow)) finish(flow, "connection_outcome_unknown");
    }
  }

  function acceptCallback(raw: string): { handled: boolean; accepted: boolean } {
    if (!isDesktopGoogleCallback(raw)) return { handled: false, accepted: false };
    const stale = { handled: true, accepted: false };
    if (raw.length > 4_096 || !pending || pending.phase !== "waiting" || !owns(pending)) return stale;
    let url: URL;
    try { url = new URL(raw); } catch { return stale; }
    const params = url.searchParams;
    const state = params.get("state");
    const code = params.get("code");
    const error = params.get("error");
    if (url.hash || !state || params.getAll("state").length !== 1 || state !== pending.state) return stale;
    const flow = pending;
    if (error && params.getAll("error").length === 1 && !params.has("code")) {
      finish(flow, error === "access_denied" ? "authorization_denied" : "authorization_failed");
      return { handled: true, accepted: true };
    }
    if (!code || !CODE_PATTERN.test(code) || params.getAll("code").length !== 1 || params.has("error")) return stale;
    clearTimeout(flow.timer);
    flow.phase = "completing";
    delete flow.state;
    ports.changed();
    void complete(flow, state, code);
    return { handled: true, accepted: true };
  }

  return {
    read,
    start,
    acceptCallback,
    reset,
    cancel: () => { if (pending && pending.phase !== "completing") finish(pending, "authorization_cancelled"); },
  };
}
