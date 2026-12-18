import type { ReactNode } from "react";
import type { ChatPost, ChatRoom } from "@shared/agents-chat";
import { IconArchive, IconBrain, IconChat, IconCheck, IconChevronRight, IconClock, IconUsers } from "@/components/Icon";
import { ResultBody, CopyText, MissingReferences } from "./room-results";
import { FollowUpButton, type StartFollowUp } from "./follow-up";
import { Avatar } from "./agent-avatar";
import type { Question } from "./replies";
import s from "./room.module.css";

export type RoomTool = "members" | "discussion" | "tasks" | "memory" | "artifacts";
export type SaveReply = (postId: string, saved: boolean) => void;

const tools = [
  ["members", IconUsers], ["discussion", IconChat], ["tasks", IconClock], ["memory", IconBrain], ["artifacts", IconArchive],
] as const;

export function RoomTools({ labels, show, ko, discussion }: {
  discussion: boolean;
  labels: Record<RoomTool, string>; show: (tool: RoomTool) => void; ko: boolean;
}) {
  return <nav className={s.roomTools} data-discussion={discussion || undefined} aria-label={ko ? "대화방 도구" : "Room tools"}>
    {tools.filter(([tool]) => discussion || tool !== "discussion").map(([tool, Icon]) => <button key={tool} type="button" title={labels[tool]}
      aria-haspopup="dialog" onClick={() => show(tool)}>
      <Icon size={16} /><span>{labels[tool]}</span>
    </button>)}
  </nav>;
}

function stamp(post: ChatPost, ko: boolean) {
  return new Date(post.createdAt).toLocaleString(ko ? "ko-KR" : "en-US", { dateStyle: "medium", timeStyle: "short" });
}

export function Tasks({ questions, ko, compare, rows }: {
  rows: (id: string) => ReactNode;
  questions: Map<string, Question>; ko: boolean; compare: (id: string) => void;
}) {
  if (!questions.size) return <p className={s.help}>{ko ? "이 방에 보낸 질문과 답변이 여기에 표시돼요." : "Your questions and their replies will appear here."}</p>;
  return <div className={s.taskList}>
    {Array.from(questions.values()).reverse().map(q => <section key={q.post.id}><button type="button" onClick={() => compare(q.post.id)}>
      <span>
        <small>{stamp(q.post, ko)}{q.post.priority === "urgent" ? ko ? " · 긴급" : " · Urgent"
          : q.post.priority === "high" ? ko ? " · 높음" : " · High" : ""}</small>
        <b>{q.post.text || q.post.attachments?.map(a => a.name).join(", ")}</b>
        {!q.post.assignments?.length && !q.status && !q.replies.length &&
          <small>{ko ? "이 기기에 받은 답변 없음" : "No replies on this device"}</small>}
      </span>
      <IconChevronRight size={16} />
    </button>
    {rows(q.post.id)}
    </section>)}
  </div>;
}

export function ArtifactButton({ post, saved, ko, busy, save, labelVisible }: {
  post: ChatPost; saved: boolean; ko: boolean; busy: boolean; save: SaveReply; labelVisible?: boolean;
}) {
  const label = saved ? ko ? "아티팩트에서 빼기" : "Remove from artifacts"
    : ko ? "아티팩트에 저장" : "Save to artifacts";
  return <button type="button" className={s.saveReply} disabled={busy} aria-pressed={saved}
    title={label} aria-label={label + " · " + post.senderName} onClick={() => save(post.id, !saved)}>
    {saved ? <IconCheck size={14} /> : <IconArchive size={14} />}
    {labelVisible && (saved ? ko ? "저장됨" : "Saved" : ko ? "저장" : "Save")}
  </button>;
}

export function Artifacts({ room, ko, busy, save, compare, start }: {
  start?: StartFollowUp;
  room: ChatRoom; ko: boolean; busy: boolean; save: SaveReply; compare: (id: string) => void;
}) {
  const posts = new Map(room.messages.map(m => [m.id, m]));
  const items = room.artifactIds?.map(id => posts.get(id)).filter((m): m is ChatPost => m?.kind === "agent") ?? [];
  return <>
    {!items.length && <p className={s.help}>{ko ? "에이전트의 답변 옆에 있는 보관함 아이콘을 눌러 저장하세요." : "Select the archive icon beside a reply to save it here."}</p>}
    {items.map(item => {
      const question = item.replyTo && posts.get(item.replyTo);
      return <article key={item.id} className={s.artifact}>
        <header className={s.member}>
          <Avatar provider={item.provider} name={item.senderName} />
          <span><b>{item.senderName}</b><small>{stamp(item, ko)}</small></span>
        </header>
        {item.artifact ? <ResultBody card={item.artifact} text={item.text} ko={ko} /> : <p className={s.message}>{item.text}</p>}
        <MissingReferences codes={item.missingReferences} ko={ko} />
        {question && question.kind === "owner" && <button type="button" className={s.source} onClick={() => compare(question.id)}>
          <span>{ko ? "원문 보기" : "View source"} · {question.text}</span><IconChevronRight size={14} />
        </button>}
        <div className={s.artifactActions}>
          <CopyText text={item.text} ko={ko} />
          <FollowUpButton post={item} start={start} busy={busy} ko={ko} />
          <button type="button" disabled={busy} onClick={() => save(item.id, false)}>
            {ko ? "아티팩트에서 빼기" : "Remove from artifacts"}
          </button>
        </div>
      </article>;
    })}
  </>;
}
