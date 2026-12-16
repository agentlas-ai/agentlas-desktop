import { useState } from "react";
import type { ChatBrief } from "@shared/agents-chat";
import { PopupAction } from "@/components/Popup";
import s from "./room.module.css";

export function RoomBrief({ brief, archived, count, ko, busy, conflict, refresh, submit }: {
  brief: ChatBrief; archived: boolean; count: number; ko: boolean; busy: boolean; conflict: boolean;
  refresh: () => void; submit: (text: string, expectedVersion: number, expectedRoster?: string) => Promise<boolean>;
}) {
  const t = (a: string, b: string) => ko ? a : b;
  // Freeze the version on the first keystroke, never on the next poll.
  const [draft, setDraft] = useState<{ text: string; version: number }>();
  // Resharing unchanged text must also target the roster the owner reviewed.
  const [roster, setRoster] = useState(brief.roster);
  const rosterChanged = roster !== brief.roster;
  const [confirmed, setConfirmed] = useState(false);
  const [clearing, setClearing] = useState(false);
  const text = draft?.text ?? brief.text;
  const changed = draft && draft.version !== brief.version;
  const label = t("공유 메모", "Shared brief");
  if (archived) return brief.text ? <div className={s.brief}>
    <b>{label}</b><p className={s.message}>{brief.text}</p>
  </div> : null;
  async function save(clear: boolean) {
    setConfirmed(false);
    if (await submit(clear ? "" : text.trim(), draft?.version ?? brief.version, clear ? undefined : roster)) {
      setDraft(undefined);
      setConfirmed(true);
      setClearing(false);
    }
  }
  return <section className={s.brief} aria-label={label}>
    <div><b>{label}</b><small>{text.length} / 1200</small></div>
    <textarea aria-label={label} value={text} maxLength={1200} rows={3} disabled={busy || clearing}
      placeholder={t("함께 기억할 목표나 결정 사항", "Goals or decisions for this room")}
      onChange={event => {
        setDraft({ text: event.target.value, version: draft?.version ?? brief.version });
        setConfirmed(false);
      }} />
    <p className={s.help} role="status">{brief.text
      ? t(`현재 ${brief.audience}명에게 공유 중`, brief.audience === 1 ? "Shared with 1 agent" : `Shared with ${brief.audience} agents`)
      : confirmed ? t("공유를 중지했어요.", "Brief cleared.") : null}</p>
    {rosterChanged && !changed && !clearing ? <>
      <p role="alert" className={s.help}>{t("참여자가 바뀌었어요. 아래 명단을 확인한 뒤 다시 공유하세요.", "Members changed. Check the list below before sharing again.")}</p>
      <PopupAction disabled={busy} onClick={() => { setRoster(brief.roster); refresh(); }}>
        {t("현재 참여자 확인했어요", "I reviewed the current agents")}
      </PopupAction>
    </> : changed || (conflict && !clearing) ? <>
      <p className={s.help}>{t("메모나 참여자가 바뀌었어요. 최신 메모를 불러오면 작성 중인 내용이 교체돼요.", "The brief or members changed. Loading the latest version replaces your draft.")}</p>
      <PopupAction disabled={busy} onClick={() => { setDraft(undefined); setRoster(brief.roster); setClearing(false); refresh(); }}>
        {t("최신 메모 불러오기", "Load latest brief")}
      </PopupAction>
    </> : clearing ? <>
      <p className={s.help}>{t("공유 메모를 지울까요? 다른 앱에 이미 전달된 내용은 남을 수 있어요.", "Clear the shared brief? Other apps may keep copies they already received.")}</p>
      <div className={s.inviteControls}>
        <PopupAction danger disabled={busy} onClick={() => void save(true)}>{t("메모 지우기", "Clear brief")}</PopupAction>
        <PopupAction onClick={() => setClearing(false)}>{t("취소", "Cancel")}</PopupAction>
      </div>
    </> : <>
      <p className={s.help}>{t("현재 참여한 에이전트에게만 전달돼요. 나중에 들어온 에이전트에게는 다시 공유해야 해요.", "Only current agents receive this brief. Share it again to include anyone who joins later.")}</p>
      <PopupAction primary disabled={busy || !count || !text.trim() || text.length > 1200} onClick={() => void save(false)}>
        {t("현재 참여자에게 공유", "Share with current agents")}
      </PopupAction>
    </>}
    {brief.text && !changed && !clearing && <PopupAction danger disabled={busy} onClick={() => {
      setDraft({ text, version: brief.version }); setClearing(true);
    }}>{t("공유 메모 지우기", "Clear shared brief")}</PopupAction>}
  </section>;
}
