// Anonymous usage counters: which features are opened and whether runs succeed, never what was said or done.
//
// Ownership: only the Electron Main process calls startUsageEvents. Every other host (the background daemon, a gate
// that loads a store module) can call recordUsage too, and it is a no-op there, so one run is never counted twice
// and a daemon-only run is not counted at all.
//
// Content: an event is a name plus props that pass the closed table below (short enums and booleans). Anything else,
// including extra props, is dropped. No text, paths, emails or keys can pass because no field accepts free text.
// The install is identified by a salted hash of its install id, never the id itself.
import { createHash, randomUUID } from "node:crypto";
import { getMeta, setMeta } from "../store/meta";

export const USAGE_EVENTS_ENDPOINT = "https://agentlas.cloud/api/usage/events";
export const USAGE_EVENTS_META_KEY = "usage_stats.enabled";
export const USAGE_BATCH_MAX = 50;
export const USAGE_FLUSH_INTERVAL_MS = 60_000;
const QUEUE_MAX = 500;
const POST_TIMEOUT_MS = 5_000;

export const USAGE_MENUS = [
  "home", "one", "apps", "automation", "browser", "build", "business", "chat", "cloud", "dashboard", "finance", "firm",
  "library", "local-models", "marketplace", "project", "prompts", "settings", "site", "startup-founder-studio", "workspace",
] as const;
export const USAGE_RUNTIME_FAMILIES = [
  "claude-code", "codex", "antigravity", "kimi", "grok", "cursor", "byok", "ollama", "lmstudio", "mlx", "agentlas-local", "acp", "agentlas", "other",
] as const;
export const USAGE_AGENT_SOURCES = ["local", "cloud", "hub"] as const;

type Props = Record<string, string | boolean>;
type Rule = (value: unknown) => string | boolean | null;
const oneOf = (values: readonly string[]): Rule => (value) => (typeof value === "string" && values.includes(value) ? value : null);
const flag: Rule = (value) => (typeof value === "boolean" ? value : null);
const shortCode: Rule = (value) => (typeof value === "string" && /^[a-z][a-z0-9_]{1,59}$/.test(value) ? value : null);

/** The whole wire vocabulary. A name or prop not in this table is never queued. */
const SCHEMA: Record<string, Record<string, Rule>> = {
  app_open: {},
  feature_open: { menu: oneOf(USAGE_MENUS) },
  chat_turn: { runtime_family: oneOf(USAGE_RUNTIME_FAMILIES), ok: flag },
  agent_run: { source: oneOf(USAGE_AGENT_SOURCES), ok: flag },
  automation_run: { ok: flag },
  build_done: { ok: flag },
  mobile_paired: {},
  error: { code: shortCode },
};

export function sanitizeUsageEvent(name: string, props: Record<string, unknown> = {}): { name: string; props: Props } | null {
  const rules = SCHEMA[name];
  if (!rules) return null;
  const clean: Props = {};
  for (const [key, rule] of Object.entries(rules)) {
    const value = rule(props[key]);
    if (value === null) return null;
    clean[key] = value;
  }
  return { name, props: clean };
}

/** "/chat/abc" and "/chat" are both the chat menu; a path outside the list is not reported. */
export function usageMenuOfUrl(url: string): string | null {
  try {
    const path = new URL(url).pathname.replace(/\/+$/, "");
    const first = path.split("/").filter(Boolean)[0] ?? "";
    const name = first.replace(/\.html$/, "");
    const menu = name === "" || name === "index" ? "home" : name;
    return (USAGE_MENUS as readonly string[]).includes(menu) ? menu : null;
  } catch { return null; }
}

export function usageStatsEnabled(): boolean {
  try { return getMeta(USAGE_EVENTS_META_KEY) !== "0"; } catch { return false; }
}
export function setUsageStatsEnabled(enabled: boolean): boolean {
  setMeta(USAGE_EVENTS_META_KEY, enabled ? "1" : "0");
  if (!enabled) queue.length = 0;
  return usageStatsEnabled();
}

type Deps = {
  appVersion: string;
  installId: () => string;
  os: "macos" | "windows" | "linux";
  enabled?: () => boolean;
  endpoint?: string;
  fetchImpl?: typeof fetch;
  intervalMs?: number;
};
type QueuedEvent = { name: string; props: Props; at: string };

const queue: QueuedEvent[] = [];
let deps: Required<Omit<Deps, "intervalMs">> | null = null;
let sessionId = "";
let timer: NodeJS.Timeout | null = null;
let lastMenu: string | null = null;
let flushing: Promise<void> | null = null;

export function osOfPlatform(platform: NodeJS.Platform): "macos" | "windows" | "linux" {
  return platform === "darwin" ? "macos" : platform === "win32" ? "windows" : "linux";
}

export function startUsageEvents(input: Deps): void {
  if (deps) return;
  deps = {
    appVersion: input.appVersion, installId: input.installId, os: input.os,
    enabled: input.enabled ?? usageStatsEnabled,
    endpoint: input.endpoint ?? USAGE_EVENTS_ENDPOINT,
    fetchImpl: input.fetchImpl ?? fetch,
  };
  sessionId = randomUUID();
  timer = setInterval(() => { void flushUsageEvents(); }, input.intervalMs ?? USAGE_FLUSH_INTERVAL_MS);
  timer.unref?.();
}

export function stopUsageEventsForTest(): void {
  if (timer) clearInterval(timer);
  timer = null; deps = null; queue.length = 0; lastMenu = null; flushing = null;
}

export function recordUsage(name: string, props: Record<string, unknown> = {}): void {
  try {
    if (!deps || !deps.enabled()) return;
    const event = sanitizeUsageEvent(name, props);
    if (!event) return;
    queue.push({ ...event, at: new Date().toISOString() });
    if (queue.length > QUEUE_MAX) queue.splice(0, queue.length - QUEUE_MAX);
    if (queue.length >= USAGE_BATCH_MAX) void flushUsageEvents();
  } catch { /* counters never affect the product */ }
}

/** A renderer route change: reported once per menu change, not per sub-page. */
export function recordFeatureOpenFromUrl(url: string): void {
  const menu = usageMenuOfUrl(url);
  if (!menu || menu === lastMenu) return;
  lastMenu = menu;
  recordUsage("feature_open", { menu });
}

function installHash(d: NonNullable<typeof deps>): string {
  return createHash("sha256").update(`agentlas-usage-v1:${d.installId()}`).digest("hex").slice(0, 32);
}

/** Sends everything queued, 50 per request. A refusal, a 404 or a network error drops the batch silently. */
export function flushUsageEvents(): Promise<void> {
  if (flushing) return flushing;
  const d = deps;
  if (!d) return Promise.resolve();
  flushing = (async () => {
    try {
      if (!d.enabled()) { queue.length = 0; return; }
      const iid = installHash(d);
      for (let round = 0; round < 10 && queue.length > 0; round += 1) {
        const events = queue.splice(0, USAGE_BATCH_MAX);
        const ctrl = new AbortController();
        const abort = setTimeout(() => ctrl.abort(), POST_TIMEOUT_MS);
        try {
          await d.fetchImpl(d.endpoint, {
            method: "POST",
            headers: { "content-type": "application/json", "user-agent": `agentlas-desktop/${d.appVersion}` },
            body: JSON.stringify({ surface: "desktop", os: d.os, appVersion: d.appVersion, iid, sid: sessionId, events }),
            signal: ctrl.signal,
          });
        } catch { /* offline: dropped */ } finally { clearTimeout(abort); }
      }
    } catch { /* dropped */ } finally { flushing = null; }
  })();
  return flushing;
}
