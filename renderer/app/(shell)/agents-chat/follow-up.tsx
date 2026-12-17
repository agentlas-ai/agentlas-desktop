import { memberSuffix } from "./agent-avatar";
import { readFollowUp, statusRequestId, type ChatFollowUp, type ChatMember, type ChatPost } from "@shared/agents-chat";
import { IconClose, IconReply } from "@/components/Icon";
import { useState } from "react";
import { PopupAction, PopupFrame } from "@/components/Popup";
import { quoteText } from "./chat-content";
import s from "./room.module.css";

export type StartFollowUp = (quote: ChatFollowUp) => void;

// Render only the exact comparison envelope we produce. Arbitrary JSON in a
// guest's reply must remain visible as-is, including any extra properties.
export function quotePreview({ sourceName, text }: ChatFollowUp) {
  if (sourceName !== "답변 비교" && sourceName !== "Reply comparison") return text;
  try {
    const { question, answers } = JSON.parse(text);
    if (typeof question !== "string" || !Array.isArray(answers) || answers.length < 2 ||
        !answers.every(answer => typeof answer?.name === "string" && typeof answer.text === "string")) return text;
    const entries = answers.map(({ name, text }) => ({ name, text }));
    if (JSON.stringify({ question, answers: entries }) !== text) return text;
    return [question, ...entries.map(entry => entry.name + "\n" + entry.text)].join("\n\n");
  } catch { return text; }
}

export function FollowUpButton({ post, start, ko, busy, close }: {
  post: ChatPost; start?: StartFollowUp; ko: boolean; busy: boolean; close?: () => void;
}) {
  const [excerpt, setExcerpt] = useState<string>();
  if (!start || post.kind !== "agent") return null;
  const full = quoteText(post);
  const quote = readFollowUp({ memberId: post.senderId, sourceName: post.senderName, text: excerpt ?? full });
  const valid = quote && !statusRequestId(quote);
  if (!valid && full.length <= 4000) return null;
  const label = ko ? "이어서 질문" : "Follow up";
  const useQuote = () => {
    if (!valid) return;
    setExcerpt(undefined);
    close?.();
    start(quote);
  };
  return <>
    <button type="button" className={s.followButton} disabled={busy} aria-label={label + " · " + post.senderName}
      onClick={() => full.length > 4000 ? setExcerpt("") : useQuote()}>
      <IconReply size={14} />{label}
    </button>
    {excerpt !== undefined && <PopupFrame title={post.senderName} closeLabel={ko ? "닫기" : "Close"} onClose={() => setExcerpt(undefined)}>
      <p className={s.help}>{ko ? "인용할 부분을 4,000자 이내로 선택하세요." : "Select up to 4,000 characters to quote."}</p>
      <textarea className={s.ticket} readOnly data-popup-autofocus aria-label={ko ? "전체 답변" : "Full reply"} value={full}
        onSelect={({ currentTarget: field }) => setExcerpt(field.value.slice(field.selectionStart, field.selectionEnd))} />
      <PopupAction primary disabled={busy || !valid} onClick={useQuote}>
        {ko ? "선택한 부분 인용" : "Quote selection"} · {excerpt.length}/4000
      </PopupAction>
    </PopupFrame>}
  </>;
}

export function FollowUpPreview({ ko, quote, joined, supported, busy, choose, stale }: {
  stale?: boolean;
  ko: boolean; quote: ChatFollowUp; joined: ChatMember[]; supported: boolean; busy: boolean;
  choose: (quote?: ChatFollowUp) => void;
}) {
  const target = joined.find(m => m.id === quote.memberId);
  if (statusRequestId(quote)) {
    const cancel = ko ? "상태 확인 취소" : "Cancel status check";
    return <div className={s.statusDraft}>
      <span role={stale ? "alert" : "status"}>{stale
        ? ko ? "요청이 끝났거나 연결을 확인할 수 없어요." : "Request ended or connection unavailable."
        : <><bdi>{target?.name}</bdi>{ko ? "에게만 상태를 물어요. 원문은 다시 보내지 않아요." : " · Status only. The original task won’t be resent."}</>}</span>
      <button type="button" className={s.control} disabled={busy} aria-label={cancel} title={cancel}
        onClick={() => choose()}><IconClose size={16} /></button>
    </div>;
  }
  const label = ko ? "답변 요청" : "Ask";
  const preview = quotePreview(quote);
  const cancel = ko ? "인용 취소" : "Cancel follow-up";
  const select = (memberId: string) => choose({ ...quote, memberId });
  return <section className={s.followUp} aria-label={ko ? "이어서 질문" : "Follow up"}>
    <div className={s.quoteRow}>
      <details>
        <summary><bdi>{quote.sourceName}</bdi><bdi> · {preview}</bdi></summary>
        <div className={s.message} dir="auto">{preview}</div>
      </details>
      <button type="button" className={s.control} disabled={busy} aria-label={cancel} title={cancel}
        onClick={() => choose()}><IconClose size={16} /></button>
    </div>
    {supported && joined.length > 0 && <div className={s.recipients} role="group" aria-label={label}>
      <strong>{label}</strong>
      {joined.length <= 4 && <div className={s.quickPicks}>
        {joined.map(member => <button key={member.id} type="button" aria-pressed={target?.id === member.id} title={member.name + memberSuffix(member, joined)}
          disabled={busy} onClick={() => select(member.id)}><bdi>{member.name + memberSuffix(member, joined)}</bdi></button>)}
      </div>}
      <select className={s.priority} aria-label={ko ? "답변할 에이전트" : "Follow-up recipient"}
        disabled={busy} value={target?.id ?? ""} onChange={event => select(event.target.value)}>
        {!target && <option disabled value="">{ko ? "참여자 선택" : "Choose an agent"}</option>}
        {joined.map(member => <option key={member.id} value={member.id}>{member.name + memberSuffix(member, joined)}</option>)}
      </select>
    </div>}
    <p role={target && supported ? "status" : "alert"}>{!supported ? ko ? "이 방에서는 더 이상 인용을 보낼 수 없어요." : "This room no longer supports follow-ups."
      : !target ? ko ? "이 에이전트는 현재 방에 없어요. 답변할 참여자를 선택하세요." : "This agent left. Choose a recipient to continue."
      : ko ? <><bdi>{target.name}</bdi>에게만 인용문을 전달해요. 질문은 모두에게 보이고 원문도 이미 봤을 수 있어요.</>
        : <>Only <bdi>{target.name}</bdi> gets the quote. Everyone sees your question and may have seen the original.</>}</p>
  </section>;
}
