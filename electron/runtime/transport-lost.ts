/**
 * "The connection to the model service dropped": a fetch that never produced a response (an idle or proxy timeout in between, a reset, a socket closed with no bytes). Read from typed facts only: undici's / the OS's error
 * codes in the cause chain, or the fetch spec's own network-error TypeError - never from a message's words. Not an abort (the owner's Stop, a signal), not the API silence window (its own closed word), and not "never
 * connected" (reconnecting-fetch.ts fetchNeverConnected: no connection was made; that case has its own rule).
 * A model call has no effect of its own (tools run locally between calls), so a request that failed this way before any response may be sent again; what it may have cost on the server is reconciled there.
 */
import { fetchNeverConnected } from "./reconnecting-fetch";

const LOST_CODES = new Set(["UND_ERR_SOCKET", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_CLOSED", "ECONNRESET", "EPIPE", "ETIMEDOUT", "ECONNABORTED", "ENETRESET"]);

export function fetchTransportLost(error: unknown): boolean {
  if (!error || typeof error !== "object" || fetchNeverConnected(error)) return false;
  let current: unknown = error;
  let networkError = false;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth += 1) {
    const e = current as { name?: unknown; code?: unknown; cause?: unknown; message?: unknown };
    if (e.name === "AbortError" || e.code === "ABORT_ERR" || e.code === "runtime_silent_timeout") return false;
    if (typeof e.code === "string" && LOST_CODES.has(e.code)) return true;
    // The fetch spec's network error as undici raises it: a TypeError whose message is one of its two fixed words. Any other TypeError is a bug, not a lost connection.
    if (current instanceof TypeError && (e.message === "fetch failed" || e.message === "terminated")) networkError = true;
    current = e.cause;
  }
  return networkError;
}

/** The structured code a Build (or any turn) reports for it. The phone words it. */
export const MODEL_CONNECTION_LOST_CODE = "model_connection_lost";
