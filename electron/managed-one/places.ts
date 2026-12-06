/**
 * The paid cloud computer's way to read and answer its hand-off rows (plural-agents contract sections 2 and 4).
 *
 * A desktop does this through its login session's cookie (mobile-bridge/places-link.ts, one/plural-work-real.ts). The headless managed host has no login session, so the SAME
 * routes (`GET|POST /api/desktop/plural`) take the host's own managed `control` bearer instead (the server resolves it to this host's owner and hostId; see the route).
 * Nothing of the row logic is reimplemented: only the proof of the request differs.
 *
 * The bearer goes only to the configured web origin (the bootstrap's `webBaseUrl`, already limited to Agentlas' own hosts) and never to a URL a row or a model supplied.
 */
import { managedOneAuthentication, managedOneHeaders } from "./auth";

export const MANAGED_PLACES_REQUEST_TIMEOUT_MS = 20_000;
type Init = { method: "GET" | "POST"; headers: Record<string, string>; body?: string };
type Answer = { status: number; headers?: { get(name: string): string | null }; text(): Promise<string> };

export interface ManagedPlacesRequestDeps {
  origin(): string;
  request(url: string, init: Init): Promise<Answer> | null;
  userId(): string | null;
}

/** Only the plural routes of the configured origin; null (nothing is sent) when the host is signed out of its bootstrap or the URL is anywhere else. */
export function createManagedPlacesRequestDeps(options: { fetch?: typeof globalThis.fetch; timeoutMs?: number } = {}): ManagedPlacesRequestDeps {
  const doFetch = options.fetch ?? ((...args: Parameters<typeof globalThis.fetch>) => globalThis.fetch(...args));
  return {
    origin: () => managedOneAuthentication()?.webBaseUrl ?? "",
    userId: () => managedOneAuthentication()?.userId ?? null,
    request: (url, init) => {
      const auth = managedOneAuthentication(), headers = managedOneHeaders("control");
      if (!auth || !headers) return null;
      const target = `${auth.webBaseUrl}/api/desktop/plural`;
      if (url !== target && !url.startsWith(`${target}?`)) return null;
      return doFetch(url, { method: init.method, headers: { ...init.headers, ...headers }, ...(init.body !== undefined ? { body: init.body } : {}), redirect: "error", signal: AbortSignal.timeout(options.timeoutMs ?? MANAGED_PLACES_REQUEST_TIMEOUT_MS) }) as Promise<Answer>;
    },
  };
}
