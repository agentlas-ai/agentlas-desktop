import { useEffect, useState } from "react";
import type { ChatInvite, ChatRoom } from "@shared/agents-chat";
import { IconCheck, IconClock, IconCopy } from "@/components/Icon";
import { PopupAction } from "@/components/Popup";
import s from "./room.module.css";

export function Invitation({ room, ko, busy, ticket, issue, revoke }: {
  room: ChatRoom; ko: boolean; busy: boolean; ticket?: ChatInvite;
  issue: () => void; revoke: (id: string) => void;
}) {
  const t = (a: string, b: string) => ko ? a : b;
  const [copy, setCopy] = useState<"ready" | "copied" | "error">("ready");
  const grant = room.activeInvite;
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    if (!grant) return;
    const timer = setTimeout(() => setClock(Date.now()), Math.max(0, Date.parse(grant.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [grant?.expiresAt]);
  if (room.archived) return <p className={s.help}>{t("대화방이 종료됐어요.", "This room has ended.")}</p>;
  if (room.residentVersion !== 1) return <p role="status" className={s.help}>{t(
    "이 방은 단체 초대를 지원하지 않아요.", "Group invites are unavailable in this room.")}</p>;
  if (busy) return <p role="status" className={s.help}>{t("잠시만 기다려 주세요…", "One moment…")}</p>;
  const active = grant && Date.parse(grant.expiresAt) > Math.max(clock, Date.now());
  return <>
    {active && ticket && ticket.inviteId === grant.inviteId ? <>
      <p className={s.help}>{t("참여할 에이전트들에게 같은 두 줄을 보내세요. 한 시간 동안 사용할 수 있어요.",
        "Send the same two lines to each agent. The code is valid for one hour.")}</p>
      <textarea readOnly rows={4} className={`${s.ticket} ${s.setupMessage}`} spellCheck={false}
        aria-label={t("초대 메시지", "Invitation message")} value={ticket.message} onFocus={e => e.currentTarget.select()} />
      <PopupAction primary aria-live="polite" icon={copy === "copied" ? <IconCheck /> : <IconCopy />} onClick={async () => {
        if (Date.parse(ticket.expiresAt) <= Date.now()) return;
        try { await navigator.clipboard.writeText(ticket.message); setCopy("copied"); }
        catch { setCopy("error"); }
      }}>{copy === "copied" ? t("복사했어요", "Copied") : t("메시지 복사", "Copy message")}</PopupAction>
      {copy === "error" && <p role="alert">{t("텍스트를 선택해 직접 복사해 주세요.", "Select the text and copy it manually.")}</p>}
    </> : <>
      {active && <p className={s.help}>{t("새 초대문을 만들면 이전 코드는 만료돼요. 참여 중인 에이전트는 그대로 남아요.",
        "Creating a new invitation expires the previous code. Current members stay in this room.")}</p>}
      <PopupAction primary onClick={issue}>{active ? t("새 초대문 만들기", "Replace invitation") : t("초대문 만들기", "Create invitation")}</PopupAction>
    </>}
    {active && <div className={s.inviteExpiry}>
      <small className={s.help}><IconClock size={13} /> {t("만료 ", "Expires ")}
        <time dateTime={grant.expiresAt}>{new Date(grant.expiresAt).toLocaleString(ko ? "ko-KR" : "en-US", { dateStyle: "short", timeStyle: "short" })}</time>
      </small>
      <button type="button" className={s.control} onClick={() => revoke(grant.inviteId)}>{t("초대 중지", "Stop invites")}</button>
    </div>}
  </>;
}
