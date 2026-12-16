import type { ChatPost, ChatQuestionStatus, ChatRoom } from "@shared/agents-chat";
import { useEffect, useState, type ReactNode } from "react";
import { IconCheck, IconCopy } from "@/components/Icon";
import { PopupFrame, PopupDetails } from "@/components/Popup";
import { WaitingDetails, ResultBody, MissingReferences } from "./room-results";
import { Avatar } from "./agent-avatar";
import s from "./room.module.css";

export function Reminder({ text, ko }: { text: string; ko: boolean }) {
  const [status, setStatus] = useState<"ready" | "copied" | "manual">("ready");
  useEffect(() => {
    if (status !== "copied") return;
    const timer = setTimeout(() => setStatus("ready"), 2500);
    return () => clearTimeout(timer);
  }, [status]);
  const label = ko ? "호출 문구 복사" : "Copy reminder";
  const hint = ko ? "답장이 없는 에이전트의 앱에서 기존 대화에 붙여넣어 보내세요." : "Paste this in the existing chat with each agent that hasn’t replied.";
  return <>
    <button type="button" title={hint} aria-live="polite" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setStatus("copied"); }
      catch { setStatus("manual"); }
    }}>
      {status === "copied" ? <><IconCheck size={14} />{ko ? "복사했어요" : "Copied"}</> : <><IconCopy size={14} />{label}</>}
    </button>
    {status === "manual" && <PopupFrame title={label} closeLabel={ko ? "닫기" : "Close"} onClose={() => setStatus("ready")}>
      <p role="alert" className={s.help}>{ko ? "자동 복사할 수 없어요. 아래 문구를 직접 복사하세요." : "Clipboard unavailable. Copy the text below manually."}</p>
      <textarea autoFocus readOnly className={s.ticket} aria-label={ko ? "호출 문구" : "Reminder"} value={text} onFocus={e => e.currentTarget.select()} />
      <p className={s.help}>{hint}</p>
    </PopupFrame>}
  </>;
}

export type Question = { post: ChatPost; replies: ChatPost[]; status?: ChatQuestionStatus };

// Match by ID, never by proximity. Replies can arrive after a newer question.
export function questionsFor(room: ChatRoom | null) {
  const questions = new Map<string, Question>();
  if (!room) return questions;
  for (const post of room.messages) {
    if (post.kind === "owner") questions.set(post.id, { post, replies: [] });
  }
  for (const post of room.messages) {
    if (post.kind === "agent" && post.replyTo) questions.get(post.replyTo)?.replies.push(post);
  }
  for (const status of room.requests ?? []) {
    const question = questions.get(status.id);
    if (question) question.status = status;
  }
  return questions;
}

export function replyCount(question: Question, ko: boolean) {
  const count = question.replies.length;
  const { status, replies } = question;
  // An agent may have left after replying, or this device may not have
  // received every post. Only show a fraction when the sets reconcile.
  if (status && status.recipients.length === count + status.pending.length &&
      replies.every(reply => status.recipients.includes(reply.senderId) && !status.pending.includes(reply.senderId))) {
    const total = status.recipients.length;
    return ko ? `${total}명 중 ${count}명 답변` : `${count} of ${total} replied`;
  }
  return ko ? `답변 ${count}개` : count === 1 ? "1 reply" : `${count} replies`;
}

export function ReplyComparison({ question, room, ko, artifact }: {
  question: Question; room: ChatRoom; ko: boolean; artifact: (reply: ChatPost) => ReactNode;
}) {
  const { post, status, replies } = question;
  const members = new Map(room.members.map(m => [m.id, m]));
  const groups = new Map<string, ChatPost[]>();
  for (const reply of replies) {
    const key = JSON.stringify([reply.text, reply.artifact?.title, reply.artifact?.format, reply.missingReferences]);
    const group = groups.get(key);
    if (group) group.push(reply);
    else groups.set(key, [reply]);
  }
  return <div className={s.comparison}>
    <strong className={s.message}>{post.text}</strong>
    <p className={s.help} role="status">{replyCount(question, ko)} · {ko ? "이 기기에서 받은 답변" : "Received on this device"}</p>
    {status && <WaitingDetails room={room} status={status} ko={ko}>
      {room.reminderText && <div className={s.actions}><Reminder text={room.reminderText} ko={ko} /></div>}
    </WaitingDetails>}
    {groups.size > 0 && <div className={s.answers}>
      {Array.from(groups.values(), authors => {
        const { text, artifact: card } = authors[0];
        return <article key={authors[0].id}>
        {authors.map(reply => <b key={reply.id} className={s.member}>
          <Avatar name={reply.senderName} provider={reply.provider ?? members.get(reply.senderId)?.provider} />
          {reply.senderName}{artifact(reply)}
        </b>)}
        {card ? <ResultBody card={card} text={text} ko={ko} preview /> : <p className={s.message}>{text.length <= 240 ? text : Array.from(text).slice(0, 240).join("") + "…"}</p>}
        <MissingReferences codes={authors[0].missingReferences} ko={ko} />
        {(text.length > 240 || card) && <PopupDetails label={ko ? "전체 답변" : "Full reply"}><div className={s.message}>{text}</div></PopupDetails>}
      </article>;
      })}
    </div>}
  </div>;
}
