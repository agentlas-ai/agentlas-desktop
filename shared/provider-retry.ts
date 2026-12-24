/**
 * The model service refused or could not be reached and the runtime is sending the same request again. A runtime may do that for minutes
 * (Claude Code: ten times, about three minutes); without this the screen only said that work goes on.
 */
export type ProviderRetryReason = "unreachable" | "busy" | "limited" | "auth" | "server";
export interface ProviderRetry {
  /** Which resend this is, from 1. Absent when the runtime does not say. */
  attempt?: number;
  max?: number;
  reason: ProviderRetryReason;
}

export function providerRetryReason(status: unknown): ProviderRetryReason {
  if (typeof status !== "number") return "unreachable"; // no HTTP answer at all
  if (status === 429) return "limited";
  if (status === 401 || status === 403) return "auth";
  return status === 529 || status === 503 ? "busy" : "server";
}

const count = (value: unknown): number | undefined => (Number.isSafeInteger(value) && (value as number) > 0 && (value as number) < 1000 ? value as number : undefined);

/** Claude Code's `system/api_retry` line. The first resend comes within a second and usually works, so it is said only when it is the second, or a long wait. */
export function claudeProviderRetry(event: unknown): ProviderRetry | null {
  const ev = event as { type?: unknown; subtype?: unknown; attempt?: unknown; max_retries?: unknown; retry_delay_ms?: unknown; error_status?: unknown } | null;
  if (ev?.type !== "system" || ev.subtype !== "api_retry") return null;
  const attempt = count(ev.attempt), max = count(ev.max_retries);
  if ((attempt ?? 1) < 2 && !(typeof ev.retry_delay_ms === "number" && ev.retry_delay_ms >= 2_000)) return null;
  return { ...(attempt ? { attempt } : {}), ...(max ? { max } : {}), reason: providerRetryReason(ev.error_status) };
}

/** Codex app-server's `error` notification that says `willRetry` ("Reconnecting... 2/5"; the numbers are only in its words). */
export function codexProviderRetry(params: unknown): ProviderRetry | null {
  const p = params as { willRetry?: unknown; error?: { message?: unknown; codexErrorInfo?: unknown } } | null;
  if (p?.willRetry !== true) return null;
  const at = /\b(\d{1,3})\s*\/\s*(\d{1,3})\b/.exec(typeof p.error?.message === "string" ? p.error.message : "");
  const attempt = count(Number(at?.[1])), max = count(Number(at?.[2]));
  const info = p.error?.codexErrorInfo;
  const detail = info && typeof info === "object" ? Object.values(info)[0] as { httpStatusCode?: unknown } | undefined : undefined;
  const reason = info === "serverOverloaded" ? "busy" : typeof detail?.httpStatusCode === "number" ? providerRetryReason(detail.httpStatusCode) : info ? "server" : "unreachable";
  return { ...(attempt && max && attempt <= max ? { attempt, max } : {}), reason };
}

const WORDS: Record<ProviderRetryReason, { ko: string; en: string }> = {
  unreachable: { ko: "모델 서버에 연결되지 않아 다시 시도하는 중", en: "Can't reach the model service; trying again" },
  busy: { ko: "모델 서버가 붐벼 다시 시도하는 중", en: "The model service is busy; trying again" },
  limited: { ko: "요청이 많아 잠시 뒤 다시 시도하는 중", en: "Too many requests; trying again shortly" },
  auth: { ko: "모델 로그인을 다시 확인하는 중", en: "Checking the model sign-in again" },
  server: { ko: "모델 서버 오류로 다시 시도하는 중", en: "The model service had an error; trying again" },
};

export function providerRetryText(retry: ProviderRetry | undefined, locale: "ko" | "en"): string {
  const words = WORDS[retry?.reason ?? "server"][locale];
  return retry?.attempt ? `${words} (${retry.attempt}${retry.max ? `/${retry.max}` : ""})` : words;
}

/** The same row once the service answered (or the run went on without it). */
export function providerRetryDoneText(retry: ProviderRetry | undefined, locale: "ko" | "en"): string {
  if (locale === "ko") return retry?.attempt ? `모델 서버에 ${retry.attempt}번 다시 요청함` : "모델 서버에 다시 요청함";
  return retry?.attempt ? `Asked the model service again ${retry.attempt} ${retry.attempt === 1 ? "time" : "times"}` : "Asked the model service again";
}
