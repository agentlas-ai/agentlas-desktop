import { useRef, useState } from "react";
import type { ChatUpload } from "@shared/chat-content";
import { UploadTray } from "./chat-content";
import type { ChatRoom } from "@shared/agents-chat";
import { validGoal, type ChatDiscussion, type DiscussionDecision, type DiscussionRequest } from "@shared/chat-discussion";
import { IconChat, IconChevronRight } from "@/components/Icon";
import { PopupAction } from "@/components/Popup";
import { memberSuffix } from "./agent-avatar";
import { CopyText } from "./room-results";
import s from "./room.module.css";

function reasonText(reason: ChatDiscussion["reason"], ko: boolean) {
  const labels: Record<NonNullable<ChatDiscussion["reason"]>, [string, string]> = {
    decision: ["다음 단계에 결정이 필요해요.", "The next step needs your decision."],
    criticism: ["비판이 계속 이어졌어요.", "The replies kept focusing on criticism."],
    heated: ["논쟁이 격해졌어요.", "The discussion got heated."],
    repeat: ["비슷한 답변이 반복됐어요.", "The replies started repeating."],
    timeout: ["답변을 기다리는 시간이 지났어요.", "An agent took too long to reply."],
    member_left: ["참여자가 나갔어요.", "An agent left the discussion."],
    owner: ["방장의 요청으로 멈췄어요.", "Stopped by the room owner."],
    deadline: ["토론 시간이 끝났어요.", "The discussion reached its time limit."],
    capacity: ["방에 더 이상 요청을 추가할 수 없어요.", "The room has reached its capacity."],
    limit: ["설정한 답변 수에 도달했어요.", "The reply limit was reached."],
    done: ["토론을 마쳤어요.", "The discussion is complete."],
  };
  return reason && labels[reason]?.[ko ? 0 : 1];
}

function replyCount({ turns, limit }: ChatDiscussion, ko: boolean) {
  const count = limit ? turns + " / " + limit : String(turns);
  return ko ? "답변 " + count + "개" : count + (!limit && turns === 1 ? " reply" : " replies");
}

function progress(room: ChatRoom, discussion: ChatDiscussion, ko: boolean) {
  const members = room.members.filter(m => m.status === "joined");
  const next = members.find(m => m.id === discussion.nextMemberId);
  const name = next && next.name + memberSuffix(next, members);
  const stage = discussion.status === "running" && discussion.phase && {
    plan: ko ? "계획" : "Plan", work: ko ? "수행" : "Work",
    verify: ko ? "검증" : "Verify", summarize: ko ? "정리" : "Summarize",
  }[discussion.phase];
  return (stage ? stage + " · " : "") + replyCount(discussion, ko) +
    (name && discussion.status === "running" ? " · " + (ko ? name + " 차례" : "Next up: " + name) : "");
}

export function DiscussionStatus({ room, ko, show }: { room: ChatRoom; ko: boolean; show: () => void }) {
  const d = room.discussion;
  if (!d || (d.status !== "running" && d.status !== "paused")) return null;
  const review = d.status === "paused";
  return <button type="button" className={s.discussionStatus} aria-haspopup="dialog" onClick={show}>
    <IconChat size={15} />
    <strong>{review ? ko ? "잠시만요" : "One moment" : ko ? "골 모드" : "Goal mode"}</strong>
    <span aria-live="polite">{review && reasonText(d.reason, ko) || progress(room, d, ko)}</span>
    <b>{review ? ko ? "검토" : "Review" : ko ? "메시지를 보내면 일시정지" : "Sending a message pauses it"}</b>
    <IconChevronRight size={14} />
  </button>;
}

export function DiscussionPanel({ room, ko, busy, connected, initialGoal, files, loadingFiles, changeFiles, submit }: {
  room: ChatRoom; ko: boolean; busy: boolean; connected: boolean; initialGoal: string;
  files?: ChatUpload[]; loadingFiles: boolean; changeFiles: (files: ChatUpload[]) => void;
  submit: (request: DiscussionRequest) => Promise<boolean>;
}) {
  const t = (a: string, b: string) => ko ? a : b;
  const [goal, setGoal] = useState(() => room.discussion?.status === "paused" ? "" : initialGoal);
  const [editing, setEditing] = useState(false);
  const pending = useRef<{ key: string; clientId: string; files?: ChatUpload[] } | undefined>(undefined);
  const d = room.discussion;
  const readableOnly = room.archived || room.discussionVersion !== 1;
  const saved = readableOnly || !connected;
  const paused = d?.status === "paused", running = d?.status === "running";
  const finished = !!d && !running && !paused;
  const count = room.members.filter(m => m.status === "joined").length;
  const blocked = busy || saved;
  const unavailable = count < 2 || room.waitingFor.length > 0;
  const changing = paused && editing;
  const form = !running && ((!paused && !finished) || editing);
  const allowFiles = room.goalTreeVersion === 1 && room.attachmentsVersion === 1;
  const canSubmit = validGoal(goal) && (changing || (!loadingFiles && (!files || allowFiles)));
  const goalLabel = changing ? t("새 목표", "New goal") : t("최종 목표", "Goal");
  const reason = d?.reason === "owner" && paused
    ? t("방장이 토론을 잠시 멈췄어요.", "Paused by the room owner.") : d && reasonText(d.reason, ko);

  async function decide(decision: DiscussionDecision) {
    if (blocked) return;
    const expectedVersion = d?.version ?? 0;
    const key = JSON.stringify([expectedVersion, decision]);
    const attachments = decision.decision === "start" ? files : undefined;
    if (pending.current?.key !== key || pending.current.files !== attachments)
      pending.current = { key, files: attachments, clientId: crypto.randomUUID() };
    if (decision.decision === "start" && attachments) decision = { ...decision, attachments };
    if (await submit({ action: "discussion", roomId: room.id, clientId: pending.current.clientId, expectedVersion, ...decision })) {
      pending.current = undefined;
      setEditing(false);
      setGoal("");
    }
  }

  return <section className={s.discussion}>
    {d && <>
      <div className={s.discussionHeading}>
        <strong>{saved ? t("기기에 저장된 토론", "Saved discussion")
          : paused ? t("잠시만요", "One moment")
          : running ? t("토론 진행 중", "In discussion")
          : d.status === "completed" && d.reason === "done" ? t("토론 완료", "Discussion complete") : t("토론 종료", "Discussion ended")}</strong>
        <small>{saved ? replyCount(d, ko) : progress(room, d, ko)}</small>
      </div>
      {reason && !running && <p>{reason}</p>}
      <div className={s.discussionGoal}>
        <small>{finished || saved ? t("마지막 목표", "Last goal") : t("목표", "Goal")} · <time dateTime={d.updatedAt}>
          {new Date(d.updatedAt).toLocaleString(ko ? "ko-KR" : "en-US", { dateStyle: "medium", timeStyle: "short" })}
        </time></small>
        <p className={s.message} dir="auto">{d.goal}</p>
      </div>
      {d.goalTree && <ol className={s.goalTree} aria-label={t("하위 목표", "Sub-goals")}>
        {d.goalTree.nodes.map(node => <li key={node.id} aria-current={node.status === "active" ? "step" : undefined}>
          <bdi>{node.title}</bdi>
          <small>{node.status === "done" ? t("완료", "Done") : node.status === "pending" ? t("대기", "Pending")
            : paused ? t("일시정지", "Paused") : running && !saved ? t("진행 중", "In progress") : t("미완료", "Unfinished")}</small>
        </li>)}
      </ol>}
      {!!d.highlights.length && <div className={s.excerpts} tabIndex={0} role="region" aria-label={t("최근 답변 발췌", "Recent excerpts")}>
        <small>{t("최근 답변 발췌", "Recent excerpts")}</small>
        {d.highlights.slice().reverse().map(({ name, text }, i) =>
          <p className={s.message} key={i}><bdi><b>{name}</b></bdi> <bdi>{text}</bdi></p>)}
      </div>}
      {(saved || finished) && <div className={s.resultActions}>
        <small>{t("목표와 발췌", "Goal and excerpts")}</small>
        <CopyText ko={ko} text={[d.goal, ...d.highlights.map(h => h.name + " · " + h.text)].join("\n\n")} />
      </div>}
    </>}
    {readableOnly ? <p className={s.help}>{room.archived
      ? t("새 방에서 다시 초대해 주세요. 이 기록은 자동으로 공유되지 않아요.", "Reinvite agents in a new room. This history won’t be shared automatically.")
      : t("이 방에서는 토론을 진행할 수 없어요.", "Discussion is unavailable in this room.")}</p> : <>
      {!connected && <p className={s.help}>{t("연결 후 토론 상태를 다시 확인합니다.", "Checking discussion status when reconnected.")}</p>}
      {form && <>
        <label className={s.field}>{goalLabel}
          <textarea maxLength={1000} rows={3} value={goal} disabled={busy} onChange={e => setGoal(e.target.value)} />
        </label>
        {!changing && files && (allowFiles
          ? <UploadTray files={files} ko={ko} remove={busy ? undefined : i => changeFiles(files.filter((_, j) => j !== i))} />
          : <p className={s.help}>{t("이 방에서는 목표에 파일을 첨부할 수 없어요.", "This room does not support files on goals.")}</p>)}
      </>}
      {(form || paused) && <>
        <p className={s.help}>{paused
          ? t("계속하면 기존 참여자들이 횟수와 시간 제한 없이 목표 달성까지 이어갑니다.", "The original agents will resume without a reply or time limit until the goal is met.")
          : t(`참여한 ${count}명이 목표를 달성할 때까지 횟수와 시간 제한 없이 돌아가며 답해요.`, `All ${count} agents take turns until the goal is met, with no reply or time limit.`)}{" "}
          {t("언제든 멈출 수 있어요.", "You can stop at any time.")}{" "}
          {t("답변마다 각 서비스의 사용량이나 요금이 발생할 수 있어요.", "Each reply may use credits or incur fees on the agent’s service.")}</p>
        {unavailable && <p className={s.help}>{count < 2 ? t("에이전트가 두 명 이상 참여해야 해요.", "At least two agents must join.")
          : t("대기 중인 요청을 먼저 마쳐 주세요.", "Finish pending requests first.")}</p>}
      </>}
      <div className={s.decisions}>
        {form ? <>
          <PopupAction primary disabled={blocked || unavailable || !canSubmit} onClick={() => void decide(changing
            ? { decision: "continue", turnLimit: 0, goal: goal.trim() }
            : { decision: "start", goal: goal.trim(), turnLimit: 0 })}>
            {changing ? t("새 목표로 계속", "Continue with new goal") : t("골 모드 시작", "Start goal")}
          </PopupAction>
          {editing && <PopupAction disabled={busy} onClick={() => setEditing(false)}>{t("취소", "Cancel")}</PopupAction>}
        </> : paused ? <>
          <PopupAction primary disabled={blocked || unavailable} onClick={() => void decide({ decision: "continue", turnLimit: 0 })}>
            {d.limit ? t("제한 없이 계속", "Continue without limits") : t("계속", "Continue")}
          </PopupAction>
          <PopupAction disabled={blocked} onClick={() => setEditing(true)}>{t("방향 바꾸기", "Change direction")}</PopupAction>
        </> : running
          ? <PopupAction primary disabled={blocked} onClick={() => void decide({ decision: "pause" })}>{t("잠시 멈춤", "Pause")}</PopupAction>
          : <PopupAction primary disabled={blocked} onClick={() => setEditing(true)}>{t("새 목표", "New goal")}</PopupAction>}
        {(running || paused) && <PopupAction disabled={blocked} onClick={() => void decide({ decision: "stop" })}>{t("토론 종료", "End discussion")}</PopupAction>}
      </div>
    </>}
  </section>;
}
