import { readFollowUp, type ChatPost, type ChatQuestionStatus, type ChatRoom } from "@shared/agents-chat";
import type { ReactNode } from "react";
import { IconReply } from "@/components/Icon";
import type { StartFollowUp } from "./follow-up";
import { PopupDetails } from "@/components/Popup";
import { ResultBody, MissingReferences } from "./room-results";
import { Avatar } from "./agent-avatar";
import s from "./room.module.css";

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

type ComparisonProps = {
  question: Question; room: ChatRoom; ko: boolean; start?: StartFollowUp; busy: boolean;
};

// Only build the attachment for an open comparison. The user still chooses
// the recipient and writes the question in the normal follow-up composer.
function SynthesisAction({ question, room, ko, start, busy }: ComparisonProps) {
  const { post, status, replies } = question;
  if (!start || room.archived || room.followUpVersion !== 1 || status?.pending.length ||
      (!room.requests && room.waitingFor.length) || replies.length < 2) return null;
  const authors = new Set(replies.map(reply => reply.senderId));
  if (authors.size < 2 || new Set(replies.map(reply => reply.text.trim()).filter(Boolean)).size < 2) return null;
  const joined = room.members.filter(m => m.status === "joined");
  const target = joined.find(m => m.online && authors.has(m.id)) ?? joined.find(m => authors.has(m.id)) ?? joined[0];
  if (!target) return null;
  const text = JSON.stringify({
    question: post.text,
    answers: replies.map(reply => ({ name: reply.senderName, text: reply.text })),
  });
  if (text.length > 4000) return <p className={s.help}>
    {ko ? "한 번에 인용하기엔 너무 길어요. 필요한 답변에서 ‘이어서 질문’을 선택하세요."
      : "These replies are too long to quote together. Choose Follow up on an individual reply."}
  </p>;
  const quote = readFollowUp({ memberId: target.id, sourceName: ko ? "답변 비교" : "Reply comparison", text });
  if (!quote) return null;
  return <button type="button" className={s.followButton} disabled={busy} onClick={() => start(quote)}>
    <IconReply size={14} />{ko ? "한 명에게 종합 요청" : "Ask one agent to synthesize"}
  </button>;
}

export function ReplyComparison({ question, room, ko, start, busy, artifact, rows }: ComparisonProps & {
  rows: ReactNode;
  artifact: (reply: ChatPost) => ReactNode;
}) {
  const { post, replies } = question;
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
    {rows}
    <SynthesisAction question={question} room={room} ko={ko} start={start} busy={busy} />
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
