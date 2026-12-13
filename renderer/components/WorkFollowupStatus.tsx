"use client";

export function WorkFollowupStatus({ ko, restore }: { ko: boolean; restore: () => void }) {
  return (
    <div role="status" data-owner-input-state="withdrawn" style={{
      margin: "5px 2px 0", display: "flex", alignItems: "center", justifyContent: "flex-end",
      gap: "3px 9px", flexWrap: "wrap", color: "var(--ink-soft)", fontSize: 12,
    }}>
      <span>{ko ? "대기 중 취소되어 전송되지 않았습니다." : "Cancelled before sending."}</span>
      <button type="button" onClick={restore} style={{
        background: "transparent", color: "var(--ink)", border: "1px solid var(--paper-edge-strong)",
        font: "inherit", fontWeight: 550, borderRadius: 8, padding: "4px 9px", cursor: "pointer",
      }}>{ko ? "입력창으로 복원" : "Restore draft"}</button>
    </div>
  );
}
