"use client";

import { useEffect, useState } from "react";
import { isSupportedProviderUsageWindow } from "@shared/runtime-quota";
import type { ProviderUsage, UsageWindow } from "@shared/types";
import { ipc } from "@/lib/ipc";
import { invalidateIpcCache } from "@/lib/ipc-cache";
import { runtimeProviderLabel } from "@/lib/runtime-provider-label";
import { OneBottomSheet } from "../one/OneBottomSheet";
import { PopupAction } from "../Popup";
import { UsageMeter } from "../usage/UsageMeter";

function windowTitle(w: UsageWindow, ko: boolean) {
  if (w.quotaRole === "paid-overage" || w.id === "extra_usage") return ko ? "크레딧 사용" : "Credit usage";
  const label = ({
    "5h": ko ? "5시간" : "5-hour",
    "7d": ko ? "주간(7일)" : "Weekly (7d)",
    daily: ko ? "일일" : "Daily",
    monthly: ko ? "월간" : "Monthly",
    unknown: w.label || (ko ? "사용량 한도" : "Usage limit"),
  })[w.kind];
  return [w.limitName || w.model, label].filter(Boolean).join(" · ");
}

type Props = { kind?: string; ko: boolean; onClose: () => void };

export function WorkUsageDialog({ kind, ko, onClose }: Props) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ provider?: ProviderUsage; failed?: boolean } | null>(null);
  useEffect(() => {
    let closed = false;
    async function read() {
      const api = ipc();
      if (!api?.usage) throw new Error();
      const source = kind ?? (await api.runtime.listRoleMembers()).picks?.orchestrator?.selection?.kind;
      if (closed || !source) return;
      const snapshot = await api.usage.snapshot(attempt ? { force: true } : undefined);
      // Forced reads bypass the ordinary snapshot cache. Drop the pre-refresh
      // value and any older in-flight read before the dialog can reopen.
      if (attempt) invalidateIpcCache("usage");
      const matches = snapshot.providers.filter(p => p.provider === source);
      return matches.length === 1 ? matches[0] : undefined;
    }
    void read().then(provider => {
      if (!closed) setResult({ provider, failed: provider?.status === "error" });
    }, () => { if (!closed) setResult({ failed: true }); });
    return () => { closed = true; };
  }, [kind, attempt]);

  const provider = result?.provider;
  // Local token counters have no account quota. Their zero is not 100% remaining.
  const windows = provider?.windows.filter(w =>
    isSupportedProviderUsageWindow(w, provider.provider) && !w.id.includes("-local-") &&
    w.unit !== "tokens" && Number.isFinite(w.usedPercent) && w.usedPercent >= 0 && w.usedPercent <= 100
  ) ?? [];
  const title = ko ? "계정 사용량" : "Account usage";
  const time = (ms: number) => new Date(ms).toLocaleString(ko ? "ko-KR" : "en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return (
    <OneBottomSheet open size="compact" title={title} ariaLabel={title} closeLabel={ko ? "닫기" : "Close"}
      onClose={onClose} description={provider?.label || (kind && runtimeProviderLabel(kind)) || undefined}
      footer={<PopupAction disabled={!result} onClick={() => { setResult(null); setAttempt(n => n + 1); }}>
        {result?.failed ? (ko ? "다시 시도" : "Try again") : (ko ? "새로고침" : "Refresh")}
      </PopupAction>}>
      <div role="status" style={{ display: "grid", gap: 18, fontSize: 14, overflowWrap: "anywhere" }}>
        {!result ? (ko ? "불러오는 중…" : "Loading…")
          : result.failed && !provider?.stale ? (ko ? "사용량을 불러오지 못했습니다." : "Couldn’t load usage.")
          : !windows.length ? (ko ? "이 실행기에 표시할 사용량 정보가 없습니다." : "No usage data available for this runtime.")
          : <>
            {provider?.stale && <span>{ko ? "갱신하지 못해 이전 사용량을 표시합니다." : "Refresh failed. Showing previous usage."}</span>}
            {windows.map(w => (
              <UsageMeter key={w.id} variant="popup" ko={ko} label={windowTitle(w, ko)} percent={w.usedPercent}>
                {w.resetAt != null && w.resetAt > 0 && <div style={{ color: "var(--ink-soft)", fontSize: 12 }}>
                  {ko ? `${time(w.resetAt)} 초기화` : `Resets ${time(w.resetAt)}`}
                </div>}
              </UsageMeter>
            ))}
          </>}
      </div>
    </OneBottomSheet>
  );
}
