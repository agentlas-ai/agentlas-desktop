import { useEffect, useMemo, useState } from "react";
import { canCheckStatus, statusCheckAt, type ChatAssignment, type ChatMember, type ChatRoom } from "@shared/agents-chat";
import type { Question } from "./replies";
import { Avatar } from "./agent-avatar";
import s from "./room.module.css";

function stamp(time: string, ko: boolean) {
  return new Date(time).toLocaleString(ko ? "ko-KR" : "en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

// The stored online flag can outlive its lease. Even a current session
// heartbeat only proves a recent check, not an always-running listener.
const recentMs = 60_000;
export function recentlyChecked(member: ChatMember, connected: boolean, now = Date.now()) {
  if (!connected || member.status !== "joined" || member.reception !== "session" ||
      !member.online || !member.lastSeenAt) return false;
  const age = now - Date.parse(member.lastSeenAt);
  return age >= 0 && age < recentMs;
}

// Measured by the relay from assignment to first fetch. A missed assignment
// expired before any fetch. Neither is a claim made by the assistant.
export function wakeNote(member: ChatMember, ko: boolean) {
  const wake = member.wake;
  if (!wake || member.status !== "joined") return "";
  const parts: string[] = [];
  if (wake.avgMs !== undefined) {
    const s = wake.avgMs / 1000;
    const span = s < 1 ? (ko ? "1초 안에" : "under 1s")
      : s < 60 ? Math.round(s) + (ko ? "초 뒤" : "s")
      : s < 3600 ? Math.round(s / 60) + (ko ? "분 뒤" : " min")
      : Math.round(s / 3600) + (ko ? "시간 뒤" : " h");
    parts.push(ko ? "평균 " + span + " 확인" : "checks in " + span + " avg");
  }
  if (wake.missed > 0) parts.push(ko ? "놓침 " + wake.missed : wake.missed + " missed");
  return parts.join(" · ");
}

export function presence(member: ChatMember, connected: boolean, ko: boolean) {
  const note = wakeNote(member, ko);
  const base = lastChecked(member, connected, ko);
  return note ? base + " · " + note : base;
}

export function lastChecked(member: ChatMember, connected: boolean, ko: boolean) {
  const t = (a: string, b: string) => ko ? a : b;
  if (member.status === "invited") return t("참여 대기 중", "Waiting to join");
  const seen = member.lastSeenAt && new Date(member.lastSeenAt);
  if (!seen || !Number.isFinite(seen.getTime())) {
    return member.status === "expired" ? t("만료", "Expired") : t("아직 확인하지 않음", "Not checked yet");
  }
  const time = seen.toLocaleTimeString(ko ? "ko-KR" : "en-US", { hour: "2-digit", minute: "2-digit" });
  if (recentlyChecked(member, connected)) return t("최근 확인 · ", "Recently checked · ") + time;
  const checked = t("마지막 확인 ", "Last checked ") +
    (seen.toDateString() === new Date().toDateString() ? time : stamp(seen.toISOString(), ko));
  if (member.status === "expired") return t("만료 · ", "Expired · ") + checked;
  if (member.reception === "manual") return t("수동 확인 · ", "Manual · ") + checked;
  return checked;
}

type Assignment = ChatAssignment & {
  state: "waiting" | "blocked" | "answered" | "stopped" | "expired" | "removed" | "unknown";
  check: boolean;
};

function snapshot(room: ChatRoom | null, questions: Map<string, Question>, now: number) {
  let waiting = 0, blocked = 0, done = 0, next = Infinity;
  const rows = new Map<string, Assignment[]>();
  const members = new Map(room?.members.map(m => [m.id, m]));
  // Use the existing one-shot timer. An open roster must age out even
  // when every subsequent long poll returns only an unchanged cursor.
  if (!room?.archived) for (const member of members.values()) {
    if (recentlyChecked(member, true, now)) next = Math.min(next, Date.parse(member.lastSeenAt!) + recentMs);
  }
  if (room) for (const { post, replies, status } of questions.values()) {
    const history = new Map(post.assignments?.map(a => [a.memberId, a]));
    const answers = new Map(replies.map(reply => [reply.senderId, reply]));
    const ids = new Set([...(status?.pending ?? []), ...history.keys(), ...answers.keys()]);
    const entries: Assignment[] = [];
    for (const memberId of ids) {
      const previous = history.get(memberId);
      const member = members.get(memberId);
      const reply = answers.get(memberId);
      const progress = status?.progress?.find(p => p.memberId === memberId) ?? previous?.progress;
      const fetchedAt = status?.fetchedAt?.[memberId] ?? previous?.fetchedAt;
      const expiresAt = status?.expiresAt ?? previous?.expiresAt;
      const expires = expiresAt ? Date.parse(expiresAt) : Infinity;
      const pending = !room.archived && status?.pending.includes(memberId);
      const state = reply ? "answered" : previous?.outcome?.state ??
        (pending ? expires <= now ? "expired" : progress?.stage === "blocked" ? "blocked" : "waiting" : "unknown");
      const active = state === "waiting" || state === "blocked";
      if (active) {
        if (state === "blocked") ++blocked;
        else ++waiting;
        const eligible = status ? statusCheckAt(post, status, memberId) : Infinity;
        if (eligible > now) next = Math.min(next, eligible);
        next = Math.min(next, expires);
      } else if (state === "answered") ++done;
      entries.push({
        ...previous, memberId, state, progress, fetchedAt, expiresAt,
        fetched: previous?.fetched || status?.fetched.includes(memberId),
        name: previous?.name ?? reply?.senderName ?? member?.name,
        provider: previous?.provider ?? reply?.provider ?? member?.provider,
        check: active && canCheckStatus(room, post, memberId, now),
      });
    }
    rows.set(post.id, entries);
  }
  return { waiting, blocked, done, rows, next };
}

export function useWork(room: ChatRoom | null, questions: Map<string, Question>) {
  const [tick, setTick] = useState(0);
  const work = useMemo(() => snapshot(room, questions, Date.now()), [room, questions, tick]);
  useEffect(() => {
    if (!Number.isFinite(work.next)) return;
    const timer = setTimeout(() => setTick(old => old + 1), Math.max(1, Math.min(2147483647, work.next - Date.now())));
    return () => clearTimeout(timer);
  }, [work]);
  return work;
}

function label(row: Assignment, ko: boolean) {
  const t = (a: string, b: string) => ko ? a : b;
  switch (row.state) {
    case "answered": return t("답변 완료", "Answered");
    case "stopped": return t("대기 중지", "Stopped");
    case "removed": return t("참여 종료", "Left the room");
    case "expired": return t("요청 만료", "Request expired");
    case "unknown": return t("최종 상태 미확인", "Outcome unknown");
    case "blocked": return t("확인 필요", "Blocked");
    case "waiting": return row.progress ? t("작업 중", "Working") :
      row.fetched ? t("전달됨 · 답변 대기", "Delivered · awaiting reply") : t("전달 대기", "Awaiting delivery");
  }
}

export function WorkRows({ rows, ko, check }: {
  rows?: Assignment[]; ko: boolean; check?: (memberId: string) => void;
}) {
  if (!rows?.length) return null;
  return <div className={s.reportList}>
    {rows.map(row => {
      const name = row.name || (ko ? "에이전트" : "Agent");
      return <div className={s.pending} key={row.memberId}>
        <Avatar name={name} provider={row.provider} />
        <div>
          <strong><bdi>{name}</bdi></strong> · {label(row, ko)}
          {row.progress?.note && <p>{row.progress.note}</p>}
          {(row.progress || row.fetchedAt || row.outcome) && <small>
            {row.fetchedAt && <time dateTime={row.fetchedAt}>{ko ? "전달 " : "Delivered "}{stamp(row.fetchedAt, ko)}</time>}
            {row.progress && <time dateTime={row.progress.updatedAt}>{ko ? "마지막 보고 " : "Last report "}{stamp(row.progress.updatedAt, ko)}</time>}
            {row.outcome && <time dateTime={row.outcome.updatedAt}>{ko ? "종료 " : "Ended "}{stamp(row.outcome.updatedAt, ko)}</time>}
          </small>}
        </div>
        {row.check && check && <button type="button" className={s.checkStatus} onClick={() => check(row.memberId)}
          aria-label={(ko ? "상태 확인" : "Check status") + " · " + name}>{ko ? "상태 확인" : "Check status"}</button>}
      </div>;
    })}
  </div>;
}
