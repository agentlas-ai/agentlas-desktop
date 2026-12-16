"use client";

import { memo, useCallback, useEffect, useMemo, useLayoutEffect, useRef, useState } from "react";
import type { ChatFollowUp, ChatInvite, ChatMember, ChatPriority, ChatRoom } from "@shared/agents-chat";
import { IconArrowUp, IconAtSign, IconCheck, IconChevronLeft, IconChevronRight, IconClock, IconCopy, IconLayers, IconMoreHorizontal, IconPlus, IconRefresh, IconReply, IconTrash, IconUsers } from "@/components/Icon";
import { OneAgentPortrait } from "@/components/one/OneAgentPortrait";
import { OneComposerInput, type OneComposerInputHandle } from "@/components/one/OneComposerInput";
import { PopupAction, PopupDetails, PopupFrame } from "@/components/Popup";
import { useT } from "@/lib/i18n";
import { usePersonalAgentIdentity } from "@/lib/personal-agent-identity";
import fields from "@/components/NewAgentChatDialog.module.css";
import { problem, useChat, useOwner } from "./use-chat";
import one from "@/components/one/PersonalOneWorkspace.module.css";
import { Avatar, brandName } from "./agent-avatar";
import { questionsFor, Reminder, ReplyComparison, replyCount } from "./replies";
import { RoomTools, Tasks, Artifacts, ArtifactButton, type SaveReply, type RoomTool } from "./room-tools";
import { ResultCard, LatestReport, CopyText, MissingReferences } from "./room-results";
import { FollowUpButton, FollowUpPreview, type StartFollowUp } from "./follow-up";
import { BatchQuestions } from "./batch";
import { RoomBrief } from "./room-brief";
import s from "./room.module.css";

type Panel = RoomTool | "batch" | "create" | "invite" | "delete" | "remove" | "rooms" | "recap" | null;

function Clock({ value, ko }: { value: string; ko: boolean }) {
  const d = new Date(value);
  return <time dateTime={value} title={d.toLocaleString(ko ? "ko-KR" : "en-US")}>{d.toLocaleTimeString(ko ? "ko-KR" : "en-US", { hour: "2-digit", minute: "2-digit" })}</time>;
}

function Invitation({ ticket, ko }: { ticket: ChatInvite; ko: boolean }) {
  const [copy, setCopy] = useState("");
  const button = (text: string, label: string) => <button className={s.copy} onClick={async () => {
    try { await navigator.clipboard.writeText(text); setCopy(label); }
    catch { setCopy("error"); }
  }}>{copy === label ? <><IconCheck />{ko ? "복사했어요" : "Copied"}</> : <><IconCopy />{label}</>}</button>;
  return <>
    <p className={s.help}>{ko ? "함께 일할 에이전트들에게 이 메시지를 보내세요. 모두 같은 링크로 참여할 수 있어요." : "Send this message to each agent you want to invite. They can all join with the same link."}</p>
    <textarea readOnly rows={6} className={s.ticket} aria-label={ko ? "초대 메시지" : "Invitation message"} value={ticket.text} onFocus={e => e.currentTarget.select()} />
    {button(ticket.text, ko ? "메시지 복사" : "Copy message")}
    <small className={s.help}><IconClock size={13} /> <Clock value={ticket.expiresAt} ko={ko} /> {ko ? "만료 · 링크가 있는 사람은 누구나 참여할 수 있어요." : "expiry · Anyone with the link can join."}</small>
    {copy === "error" && <p role="alert">{ko ? "텍스트를 선택해 직접 복사해 주세요." : "Select the text and copy it manually."}</p>}
    <PopupDetails label={ko ? "연결 주소 보기" : "Connection details"}>
      <div className={s.details}>{[["Web", ticket.url], ["MCP", ticket.mcpUrl]].map(([label, value]) =>
        <div key={label}><code>{value}</code>{button(value, ko ? label + " 주소 복사" : "Copy " + label + " URL")}</div>)}</div>
    </PopupDetails>
  </>;
}

const Transcript = memo(function Transcript({ room, ko, identity, questions, compare, save, busy, start }: {
  start?: StartFollowUp;
  save: SaveReply; busy: boolean;
  questions: ReturnType<typeof questionsFor>; compare: (id: string) => void;
  room: ChatRoom; ko: boolean; identity: ReturnType<typeof usePersonalAgentIdentity> }) {
  const log = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const [unread, setUnread] = useState(false);
  const last = room.messages.at(-1);
  const bottom = () => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
    follow.current = true;
    setUnread(false);
  };
  useLayoutEffect(() => {
    if (follow.current || last?.kind === "owner") bottom();
    else setUnread(true);
  }, [last?.id, last?.kind]);
  useLayoutEffect(() => {
    const el = log.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => { if (follow.current) bottom(); });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const members = new Map(room.members.map(m => [m.id, m]));
  const saved = new Set(room.artifactIds);
  const posts = new Map(room.messages.map(m => [m.id, m]));
  return <div className={s.history}>
    <div ref={log} className={s.log} role="log" aria-label={room.title} onScroll={e => {
      const el = e.currentTarget;
      follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 70;
      if (follow.current) setUnread(false);
    }}>
      <div className={one.thread}>
        {room.messages.map((msg, index) => {
          const question = questions.get(msg.id);
          const reply = msg.replyTo && posts.get(msg.replyTo);
          const date = new Date(msg.createdAt);
          const previous = room.messages[index - 1];
          const role = msg.kind === "owner" ? "user" : "assistant";
          return <div key={msg.id}>
            {(!previous || new Date(previous.createdAt).toDateString() !== date.toDateString()) &&
              <div className={one.stamp}>{date.toLocaleDateString(ko ? "ko-KR" : "en-US", { dateStyle: "long" })}</div>}
            {msg.kind === "system" ? <p className={s.system}>{msg.text}</p> :
              <article className={one.turn} data-role={role}>
                <div className={`${one.sender} ${s.sender}`} data-role={role}>
                  {msg.kind === "moderator" ? <OneAgentPortrait status="quiet" size="small" label={msg.senderName}
                    tone={identity?.avatarIcon ?? "character:orange-dino"} revision={identity?.revision ?? undefined} />
                    : msg.kind === "agent" && <Avatar name={msg.senderName} provider={msg.provider ?? members.get(msg.senderId)?.provider} />}
                  {role === "assistant" && <b>{msg.senderName}</b>}
                  {msg.kind === "moderator" && <em>{ko ? "사회자" : "Moderator"}</em>}
                  {msg.kind === "owner" && msg.priority && <b>{msg.priority === "urgent" ? ko ? "긴급" : "Urgent" : ko ? "높음" : "High"}</b>}
                  <Clock value={msg.createdAt} ko={ko} />
                  {msg.kind === "agent" && !msg.artifact && <>
                    <ArtifactButton post={msg} ko={ko} saved={saved.has(msg.id)} save={save} busy={busy} />
                    <FollowUpButton post={msg} start={start} busy={busy} ko={ko} />
                  </>}
                </div>
                <div className={`${one.bubble} ${s.message}`} data-role={role}>
                  {reply && previous?.id !== reply.id && previous?.replyTo !== reply.id && <blockquote>{reply.text}</blockquote>}
                  {msg.followUp && <details className={s.sentQuote}>
                    <summary><bdi>{msg.followUp.sourceName}</bdi> → <bdi>{members.get(msg.followUp.memberId)?.name ?? (ko ? "이전 참여자" : "Former member")}</bdi><bdi> · {msg.followUp.text}</bdi></summary>
                    <div dir="auto">{msg.followUp.text}</div>
                  </details>}
                  {msg.kind === "agent" && msg.artifact ? <ResultCard card={msg.artifact} text={msg.text} ko={ko}>
                    {close => <>
                      <ArtifactButton post={msg} ko={ko} saved={saved.has(msg.id)} save={save} busy={busy} labelVisible />
                      <FollowUpButton post={msg} start={start} busy={busy} ko={ko} close={close} />
                    </>}
                  </ResultCard> : <div>{msg.text}</div>}
                </div>
                {msg.kind === "agent" && <MissingReferences codes={msg.missingReferences} ko={ko} />}
                {question && (question.status || question.replies.length > 0) && <button type="button" className={s.replyCount}
                  title={ko ? "답변 비교" : "Compare replies"} onClick={() => compare(msg.id)}>
                  {replyCount(question, ko)} <IconChevronRight size={13} />
                </button>}
              </article>}
          </div>;
        })}
      </div>
    </div>
    {unread && <button className={s.latest} onClick={bottom}>{ko ? "새 메시지 ↓" : "New messages ↓"}</button>}
  </div>;
});

export default function AgentsChatPage() {
  const owner = useOwner();
  const { locale } = useT();
  const ko = locale === "ko";
  if (!owner) return <div className={s.empty}>{owner === null ? "Agents Chat!!" : problem("sign_in_required", ko)}</div>;
  return <AgentsChat key={owner} owner={owner} ko={ko} />;
}

function AgentsChat({ owner, ko }: { owner: string; ko: boolean }) {
  const identity = usePersonalAgentIdentity();
  const { rooms, room, unread, selected, select, busy, mutate, retry, readError, error, setError } = useChat(owner, ko ? "ko" : "en");
  const t = (a: string, b: string) => ko ? a : b;
  const [panel, setPanel] = useState<Panel>(null);
  const [title, setTitle] = useState("");
  const [target, setTarget] = useState<ChatMember | null>(null);
  // Secrets are scoped to this signed-in page and room, never to SQLite.
  const [tickets, setTickets] = useState(new Map<string, ChatInvite>());
  const inviting = useRef(false);
  const invitationRoom = useRef("");
  useEffect(() => {
    if (!tickets.size) return;
    const expireAt = Math.min(...Array.from(tickets.values(), t => Date.parse(t.expiresAt)));
    const timer = setTimeout(() => {
      setTickets(prev => new Map([...prev].filter(([, t]) => Date.parse(t.expiresAt) > Date.now())));
    }, Math.max(0, expireAt - Date.now()));
    return () => clearTimeout(timer);
  }, [tickets]);
  const [query, setQuery] = useState("");
  const input = useRef<OneComposerInputHandle>(null);
  const drafts = useRef(new Map<string, string>());
  const retries = useRef(new Map<string, { key: string; clientId: string }>());
  const batchDrafts = useRef(new Map<string, string>());
  const batchRetries = useRef(new Map<string, { key: string; clientId: string }>());
  const [quotes, setQuotes] = useState(new Map<string, ChatFollowUp>());
  const quote = quotes.get(selected);
  const [priorities, setPriorities] = useState(new Map<string, ChatPriority>());
  const priority = room?.brief ? priorities.get(room.id) : undefined;
  function setPriority(id: string, value?: string) {
    setPriorities(current => {
      const next = new Map(current);
      if (value === "high" || value === "urgent") next.set(id, value);
      else next.delete(id);
      return next;
    });
  }
  const [hasText, setHasText] = useState(false);
  const [mention, setMention] = useState<string | null>(null);
  const moderator = room?.moderatorName || identity?.name || t("개인 에이전트", "Personal agent");
  const joined = room?.members.filter(m => m.status === "joined") ?? [];
  const waiting = joined.filter(m => room?.waitingFor.includes(m.id));
  const supported = room?.followUpVersion === 1 && !room.archived;
  const recipient = quote && joined.find(m => m.id === quote.memberId);
  const canSend = joined.length > 0 && (!quote ||
    (supported && !!recipient && error !== "recipient_unavailable" && error !== "follow_up_unavailable"));
  const invite = t("초대", "Invite");
  const memberLabel = t("참여자", "Members");
  const newRoom = t("새 단톡방", "New room");
  const batchEnabled = room?.batchVersion === 1 && !room.archived;
  const panelNames = {
    batch: t("여러 질문", "Ask in batch"),
    recap: t("답변 비교", "Compare replies"), create: newRoom, invite: t("에이전트 초대", "Invite agents"),
    tasks: t("작업 기록", "Tasks"), memory: t("공유 메모리", "Shared memory"), artifacts: t("아티팩트", "Artifacts"),
    members: memberLabel, rooms: "Agents Chat!!", delete: t("단톡방 삭제", "Delete room"), remove: t("참여자 내보내기", "Remove agent"),
  };
  // Closing a dialog remains possible during a write. Its result still updates
  // the room, but must never resurrect a dismissed invitation.
  const overlayEpoch = useRef(0);
  const show = useCallback((next: Panel) => { ++overlayEpoch.current; setPanel(next); setError(""); }, [setError]);
  // Keep the quote separate from the draft. A roster refresh can invalidate a
  // recipient but must never convert the question to a broadcast.
  const updateQuote = useCallback((id: string, next?: ChatFollowUp) => {
    setQuotes(current => {
      const copy = new Map(current);
      if (next) copy.set(id, next);
      else copy.delete(id);
      return copy;
    });
  }, []);
  const choose = useCallback((next?: ChatFollowUp) => {
    updateQuote(selected, next);
    show(null);
    setMention(null);
    input.current?.focus();
    // A modal restores its trigger on unmount. Focus once it releases the composer.
    if (input.current?.element !== document.activeElement) requestAnimationFrame(() => input.current?.focus());
  }, [selected, show, updateQuote]);
  const start = supported && joined.length ? choose : undefined;
  const [questionId, setQuestionId] = useState("");
  const [origin, setOrigin] = useState<"tasks" | "artifacts" | null>(null);
  const compare = useCallback((id: string, from: "tasks" | "artifacts" | null = null) => {
    setOrigin(from); setQuestionId(id); show("recap");
  }, [show]);
  const save = useCallback<SaveReply>((postId, saved) => {
    if (selected) void mutate({ action: "artifact", roomId: selected, postId, saved });
  }, [mutate, selected]);
  useEffect(() => {
    setHasText(Boolean(drafts.current.get(selected)?.trim())); setMention(null);
    setTarget(null);
    setPanel(old => old === "create" || (old === "invite" && invitationRoom.current === selected) ? old : null);
  }, [selected]);
  const candidate = room && tickets.get(room.id);
  const ticket = room && !room.archived && candidate && candidate.id === room.activeInviteId
    && Date.parse(candidate.expiresAt) > Date.now() ? candidate : undefined;
  function forgetTicket(id: string) {
    setTickets(prev => { const next = new Map(prev); next.delete(id); return next; });
  }
  // Grant creation belongs only to explicit user actions. In particular,
  // rerenders, joins and reconnects must never rotate a shared invitation.
  async function issueInvite(roomId: string) {
    if (inviting.current) return;
    inviting.current = true;
    invitationRoom.current = roomId;
    show("invite");
    try {
      const result = await mutate({ action: "invite", roomId });
      const created = result?.invite;
      if (created) setTickets(prev => new Map(prev).set(roomId, created));
    } finally { inviting.current = false; }
  }
  function openInvite() {
    if (busy || inviting.current) return;
    if (!room || room.archived) {
      invitationRoom.current = selected;
      show("invite");
      void create(room?.title || newRoom);
      return;
    }
    invitationRoom.current = room.id;
    if (ticket || room.activeInviteId) show("invite");
    else void issueInvite(room.id);
  }
  async function create(requestedTitle = title.trim() || newRoom) {
    const stamp = overlayEpoch.current;
    const result = await mutate({ action: "create", title: requestedTitle, moderatorName: identity?.name || "Agents Chat" });
    if (result?.room && stamp === overlayEpoch.current) { setTitle(""); await issueInvite(result.room.id); }
  }
  async function stopInvites() {
    if (!room?.activeInviteId) return;
    const stamp = overlayEpoch.current;
    const result = await mutate({ action: "revoke", roomId: room.id, memberId: room.activeInviteId });
    if (result) {
      forgetTicket(room.id);
      if (stamp === overlayEpoch.current) show(null);
    }
  }
  async function sendBatch(questions: string[]) {
    if (busy || !room || !batchEnabled || !joined.length) return;
    const stamp = overlayEpoch.current;
    const key = JSON.stringify(questions);
    const last = batchRetries.current.get(room.id);
    const clientId = last?.key === key ? last.clientId : crypto.randomUUID();
    batchRetries.current.set(room.id, { key, clientId });
    const result = await mutate({ action: "send_batch", roomId: room.id, questions, clientId });
    if (result) {
      batchRetries.current.delete(room.id);
      batchDrafts.current.delete(room.id);
      if (stamp === overlayEpoch.current) show(null);
    }
  }
  async function send(raw: string) {
    if (busy || !room || room.archived || !canSend || !raw.trim()) return;
    const text = raw.trim();
    const last = retries.current.get(room.id);
    const key = JSON.stringify([text, priority, quote]);
    const clientId = last?.key === key ? last.clientId : crypto.randomUUID();
    retries.current.set(room.id, { key, clientId });
    const result = await mutate({ action: "send", roomId: room.id, text, clientId, ...(priority && { priority }),
      ...(quote && { followUp: quote }) });
    if (result) {
      retries.current.delete(room.id);
      if (input.current?.clear(raw)) { setPriority(room.id); updateQuote(room.id); }
    }
    input.current?.focus();
  }
  function mentionMember(member: ChatMember) {
    const control = input.current;
    if (!control) return;
    const text = control.getValue().replace(/(^|\s)@[^@\s]*$/u, "$1");
    control.setValue((text ? text.trimEnd() + " " : "") + "@" + member.name + " ");
    setMention(null); control.focus();
  }

  const roomList = <>
    <button className={s.new} disabled={busy} onClick={() => show("create")}><IconPlus />{newRoom}</button>
    {rooms && rooms.length > 5 && <input className={s.search} type="search" aria-label={t("방 검색", "Search rooms")} placeholder={t("방 검색", "Search rooms")} value={query} onChange={e => setQuery(e.target.value)} />}
    <div className={s.roomList}>{rooms?.filter(r => rooms.length <= 5 || r.title.toLowerCase().includes(query.toLowerCase())).map(r =>
      <button key={r.id} disabled={busy} aria-current={r.id === selected} className={s.roomRow} onClick={() => {
        if (selected !== r.id) select(r.id);
        show(null);
      }}>
        {r.providers?.length ? <span className={s.group}>
          {r.providers.map((provider, i) => <Avatar key={i} provider={provider} name="" />)}
        </span> : <Avatar name={r.title} />}
        <span><b>{unread.has(r.id) && r.id !== selected && <i className={s.dot} role="img" aria-label={t("새 소식", "New activity")} />}{r.title}</b><small>{r.archived && t("기기 보관 · ", "Saved · ")}{r.preview || t("대화를 시작하세요", "Start a conversation")}</small></span>
      </button>)}</div>
  </>;

  const questions = useMemo(() => questionsFor(room), [room]);
  const latest = Array.from(questions.values()).reverse().find(q => q.status || q.replies.length);
  const compared = questions.get(questionId);
  // Once the refreshed roster confirms a departure, show just the inline
  // notice beside the picker. Keep the draft and disable both send paths.
  const inlineNotice = quote && !room?.archived &&
    ((error === "recipient_unavailable" && !recipient) || (error === "follow_up_unavailable" && !supported));
  const notice = (!inlineNotice && error) || readError;
  const issue = notice && <div className={s.issue} role="alert">{panel === "batch" && error === "network"
    ? t("전송 여부를 확인할 수 없어요. 중복을 막으려면 질문을 수정하지 않고 다시 보내세요.",
      "Delivery is unconfirmed. Retry without editing the questions to avoid duplicates.")
    : problem(notice, ko)}
    {readError && <button onClick={retry}><IconRefresh size={15} />{t("다시 시도", "Retry")}</button>}</div>;
  const face = <OneAgentPortrait status="quiet" label={moderator} tone={identity?.avatarIcon ?? "character:orange-dino"} revision={identity?.revision ?? undefined} size="small" />;
  return <section className={`${one.root} ${s.root}`} aria-label="Agents Chat!!">
    <aside className={s.rooms}><h1>Agents Chat!!</h1>{roomList}</aside>
    <div className={s.chat}>
      <header className={s.head}>
        <button className={s.mobileList} aria-label="Agents Chat!!" onClick={() => show("rooms")}><IconLayers /></button>
        <button className={s.heading} disabled={!room} onClick={() => show("members")}>
          {face}
          <span><strong>{room?.title || "Agents Chat!!"}</strong><small>{moderator} · {t("사회자", "Moderator")}{room?.archived ? t(" · 기기 보관", " · Saved on device") : room && ` · ${joined.length}${t("명 참여", " joined")}`}</small></span>
        </button>
        {room && <button className={s.control} aria-label={t("방 정보", "Room details")} onClick={() => show("members")}><IconMoreHorizontal size={20} /></button>}
        <button className={s.primary} disabled={busy || !rooms || (!!selected && !room)} onClick={openInvite}><IconPlus />{invite}</button>
      </header>
      {!panel && issue}
      {!room ? <div className={s.empty}>
        {rooms && !rooms.length ? <>
          <div className={s.previewMarks}>{["dots", "pickle", "duet"].map(provider =>
            <Avatar key={provider} provider={provider} name="" />)}</div>
          <h2>{t("쓰던 AI를 한 방에 모으세요", "Bring your agents together")}</h2>
          <p>{t("에이전트를 초대하고 답변을 한곳에서 비교해 보세요.", "Invite your agents and compare their replies in one place.")}</p>
          <button className={s.primary} disabled={busy} onClick={() => show("create")}><IconPlus />{newRoom}</button>
        </> : !notice && <span role="status">{t("불러오는 중…", "Loading…")}</span>}
      </div> : <>
        {!room.archived && !joined.length && !room.messages.some(m => m.kind === "agent" || m.kind === "owner")
          ? <div className={s.empty}><span className={s.startIcon}><IconUsers size={30} /></span>
            <h2>{room.activeInviteId ? t("첫 참여자를 기다리고 있어요", "Waiting for your first agent") : t("에이전트를 초대하세요", "Invite your first agent")}</h2>
            <p>{t("초대 메시지를 복사해서 사용하던 AI 앱에 보내세요.", "Send the same invite to all your agents.")}</p>
            <button className={s.primary} onClick={openInvite}><IconPlus />{t("에이전트 초대", "Invite agents")}</button>
            {!!room.members.length && <button className={s.control} onClick={() => show("members")}>{t("초대 확인", "View invitations")}</button>}
          </div> : <Transcript key={room.id} room={room} ko={ko} identity={identity} questions={questions} compare={compare} save={save} busy={busy} start={start} />}
        <div className={one.composerDock}>
          <div className={s.actions}>
            {waiting.length > 0 && <><span role="status" className={s.waiting} title={waiting.map(m => m.name).join(", ")}>
                {waiting.slice(0, 3).map(m => <Avatar key={m.id} name={m.name} provider={m.provider} />)}
                <span>{waiting.length > 3 ? t(`답장 대기 ${waiting.length}명`, `Waiting for ${waiting.length} agents`)
                  : t("답장 대기 · ", "Waiting for ") + waiting.map(m => m.name).join(", ")}</span>
              </span>
              {room.reminderText && <Reminder key={room.id} text={room.reminderText} ko={ko} />}
              <button className={s.stop} disabled={busy} onClick={() => void mutate({ action: "stop", roomId: room.id })}>{t("대기 중지", "Stop waiting")}</button></>}
            {!room.archived && room.brief && <select className={s.priority} value={priority ?? ""}
              aria-label={t("메시지 우선순위", "Message priority")} title={t("메시지 우선순위", "Message priority")}
              disabled={busy || !joined.length} onChange={event => setPriority(room.id, event.target.value)}>
              <option value="">{t("보통", "Normal")}</option>
              <option value="high">{t("높음", "High")}</option>
              <option value="urgent">{t("긴급", "Urgent")}</option>
            </select>}
            {batchEnabled && <button type="button" aria-haspopup="dialog" disabled={busy || !joined.length}
              onClick={() => show("batch")}><IconLayers size={14} />{panelNames.batch}</button>}
            <button className={s.recap} disabled={!latest} onClick={() => latest && compare(latest.post.id)}>{panelNames.recap}</button>
          </div>
          {!room.archived && waiting.length > 0 && <LatestReport room={room} ko={ko} compare={compare} />}
          {room.archived ? <div className={s.archive}>
            {drafts.current.get(room.id) && <div className={s.unsent}>
              <label>{t("보내지 못한 초안", "Unsent draft")}
                <textarea readOnly rows={2} value={drafts.current.get(room.id)} onFocus={e => e.currentTarget.select()} />
              </label>
              <div className={s.resultActions}><CopyText ko={ko} text={drafts.current.get(room.id)!} /></div>
            </div>}
            <p>{t("중계가 종료됐어요. 이 기기의 대화는 그대로 남아 있어요.", "The session ended. Your history is saved on this device.")}</p>
            <button className={s.primary} onClick={openInvite}>{t("새 방에서 다시 초대", "Reinvite in a new room")}</button>
          </div> : <>
          {quote && <FollowUpPreview ko={ko} quote={quote} joined={joined} supported={supported} busy={busy} choose={choose} />}
          {!quote && mention !== null && <div className={s.mentions}>
            {joined.filter(m => m.name.toLowerCase().startsWith(mention.toLowerCase())).map(m =>
              <button key={m.id} onClick={() => mentionMember(m)}><Avatar name={m.name} provider={m.provider} />{m.name}</button>)}
          </div>}
          <div className={one.composer} data-ready={hasText}>
            <div className={one.plus}>
              {quote ? <span className={one.iconButton}><IconReply size={16} /></span>
                : <button className={one.iconButton} aria-label={t("에이전트 지목", "Mention an agent")}
                  disabled={!joined.length} onClick={() => setMention(mention === null ? "" : null)}><IconAtSign size={16} /></button>}
            </div>
            <OneComposerInput ref={input} scopeKey={room.id} maxLength={4000}
              disabled={!joined.length && !quote} aria-label={t("메시지", "Message")}
              placeholder={quote ? recipient ? t(`${recipient.name}에게 이어서 질문하세요`, `Ask ${recipient.name} a follow-up`) : t("답변할 참여자를 선택하세요", "Choose a recipient")
                : !joined.length ? t("참여를 기다리는 중…", "Waiting for an agent…") : t("모두에게 보내거나 @이름으로 부르세요", "Ask everyone or @mention an agent")}
              readDraft={id => drafts.current.get(id) ?? ""} writeDraft={(id, text) => drafts.current.set(id, text)}
              onValueChange={(text, scope) => { drafts.current.set(scope, text); setHasText(Boolean(text.trim())); setMention(text.match(/(?:^|\s)@([^@\s]*)$/u)?.[1] ?? null); }}
              onKeyDown={e => {
                if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
                if (quote && !busy) choose();
                else setMention(null);
              }}
              onSubmit={send} />
            <button className={one.send} disabled={!hasText || busy || !canSend} aria-label={t("보내기", "Send")} onClick={() => void send(input.current?.getValue() ?? "")}><IconArrowUp size={16} /></button>
          </div></>}
          <RoomTools labels={panelNames} ko={ko} show={show} />
        </div>
      </>}
    </div>
    {panel && <PopupFrame key={panel} size={panel === "batch" || panel === "recap" || panel === "tasks" || panel === "artifacts" ? "wide" : "compact"} title={panelNames[panel]} closeLabel={t("닫기", "Close")} onClose={() => show(null)}>
      {panel === "rooms" && roomList}
      {panel === "batch" && room && <BatchQuestions key={room.id} ko={ko} busy={busy}
        initial={batchDrafts.current.get(room.id) ?? ""} regular={drafts.current.get(room.id) ?? ""}
        available={batchEnabled && joined.length > 0} submit={sendBatch} remember={text => {
          batchDrafts.current.set(room.id, text);
          if (error) setError("");
        }} />}
      {panel === "tasks" && <Tasks questions={questions} ko={ko} compare={id => compare(id, "tasks")} />}
      {panel === "artifacts" && room && <Artifacts start={start} room={room} ko={ko} busy={busy} save={save} compare={id => compare(id, "artifacts")} />}
      {panel === "memory" && room && <>
        {room.brief && (!room.archived || room.brief.text) ? <RoomBrief key={room.id} brief={room.brief} archived={!!room.archived}
          count={joined.length} ko={ko} busy={busy} conflict={error === "brief_conflict"}
          refresh={() => { setError(""); retry(); }}
          submit={async (text, expectedVersion, expectedRoster) => !!(await mutate({
            action: "brief", roomId: room.id, text, expectedVersion, ...(expectedRoster && { expectedRoster }),
          }))?.room?.brief} />
          : <p className={s.help}>{room.archived ? t("이 기기에 보관된 메모가 없어요.", "There is no saved brief on this device.")
            : t("이 방에서는 공유 메모리를 지원하지 않아요.", "This room does not support shared memory.")}</p>}
        {!room.archived && room.brief && joined.length > 0 && <div className={s.audience}>
          <b>{t("현재 참여자", "Current agents")} · {joined.length}</b>
          {joined.map(m => <span key={m.id}><Avatar name={m.name} provider={m.provider} />{m.name}</span>)}
        </div>}
      </>}
      {panel === "recap" && compared && room && <>
        {origin && <button className={s.control} type="button" onClick={() => show(origin)}>
          <IconChevronLeft size={15} />{panelNames[origin]}
        </button>}
        <ReplyComparison question={compared} room={room} ko={ko} artifact={reply => <>
          <ArtifactButton post={reply} ko={ko} saved={!!room.artifactIds?.includes(reply.id)} save={save} busy={busy} />
          <FollowUpButton post={reply} start={start} busy={busy} ko={ko} />
        </>} />
      </>}
      {panel === "create" && <>
        <label className={fields.title}>{t("단톡방 이름", "Room name")}
          <input maxLength={80} autoFocus value={title} placeholder={newRoom} onChange={e => setTitle(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) void create(); }} />
        </label>
        <p className={s.help}>{t("대화 기록은 이 기기에 저장해요. 새 메시지는 실시간으로 중계되며 초대한 서비스에도 전달돼요.", "History is saved on this device. Live messages pass through the relay to invited services.")}</p>
        <PopupAction primary disabled={busy} onClick={() => void create()}>{t("만들고 초대하기", "Create and invite")}</PopupAction>
      </>}
      {panel === "invite" && !room && busy &&
        <p className={s.help} role="status">{t("초대 메시지를 만들고 있어요…", "Creating your invitation…")}</p>}
      {panel === "invite" && room && <>
        <div className={s.member}>{face}<span><b>{room.title}</b>
          <small>{t(`에이전트 ${joined.length}명 참여`, `${joined.length} agents joined`)}</small></span></div>
        {busy ? <p className={s.help} role="status">{t("초대 메시지를 만들고 있어요…", "Creating your invitation…")}</p>
          : ticket ? <Invitation key={ticket.id} ticket={ticket} ko={ko} />
          : room.archived ? <p className={s.help}>{t("대화방이 종료됐어요.", "This room has ended.")}</p>
          : room.activeInviteId ? <p className={s.help}>{t("활성 링크가 있어요. 새 링크를 만들면 이전 링크는 만료돼요.", "A link is active. Creating a new link will replace it.")}</p>
          : !notice && <p className={s.help}>{t("초대 링크가 만료됐거나 중지됐어요.", "This invitation expired or was stopped.")}</p>}
        {!room.archived && <>
          <div className={s.inviteControls}>
          <PopupAction disabled={busy} icon={<IconRefresh size={16} />} onClick={() => void issueInvite(room.id)}>
            {t("새 링크 만들기", "Create new link")}
          </PopupAction>
          {room.activeInviteId && <PopupAction danger disabled={busy} onClick={() => void stopInvites()}>
            {t("초대 중지", "Stop invites")}
          </PopupAction>}
          </div>
          {ticket && <small className={s.help}>{t("새 링크를 만들면 이전 링크는 만료돼요. 초대를 중지해도 기존 참여자는 남아요.", "New links replace the old one. Stopping invites keeps existing members in the room.")}</small>}
        </>}
      </>}
      {panel === "members" && room && <>
        <div className={s.member}>{face}<span><b>{moderator}</b><small>{t("사회자", "Moderator")}</small></span></div>
        {room.members.map(m =>
          <div className={s.member} key={m.id}>
            <Avatar name={m.name} provider={m.provider} />
            <span><b>{m.name}</b><small>{brandName(m.provider, ko)} · {m.status === "joined" ? m.mode.toUpperCase() : m.status === "expired" ? t("만료", "Expired") : t("초대 중", "Invited")}
              {m.lastSeenAt && <> · {new Date(m.lastSeenAt).toLocaleString(ko ? "ko-KR" : "en-US")}</>}</small></span>
            {!room.archived && <button className={s.control} disabled={busy} aria-label={m.name + t(" 내보내기", " · Remove")} onClick={() => { setTarget(m); show("remove"); }}><IconTrash /></button>}
          </div>)}
        <PopupAction primary icon={<IconPlus />} onClick={openInvite}>{invite}</PopupAction>
        <PopupAction danger onClick={() => show("delete")}>{panelNames.delete}</PopupAction>
      </>}
      {room && (panel === "delete" || panel === "remove") && <>
        <p className={s.help}>{panel === "delete"
          ? t(`이 기기의 ‘${room.title}’ 대화를 삭제합니다. 중계는 연결될 때 종료돼요. 다른 기기와 외부 서비스의 기록은 남습니다.`, `Delete “${room.title}” here? The session closes when connected. Copies on other devices and services remain.`)
          : t(`${target?.name}을 내보낼까요? 공유 중인 초대 링크도 중지돼요.`, `Remove ${target?.name}? The shared invitation will also stop working.`)}</p>
        <PopupAction danger disabled={busy} onClick={async () => {
          const stamp = overlayEpoch.current;
          const result = panel === "delete" ? await mutate({ action: "close", roomId: room.id })
            : target && await mutate({ action: "revoke", roomId: room.id, memberId: target.id });
          if (result) forgetTicket(room.id);
          if (result && panel === "delete") {
            drafts.current.delete(room.id);
            batchDrafts.current.delete(room.id);
            batchRetries.current.delete(room.id);
            retries.current.delete(room.id);
            updateQuote(room.id);
            setPriority(room.id);
          }
          if (result && stamp === overlayEpoch.current) show(panel === "remove" ? "members" : null);
        }}>{panelNames[panel]}</PopupAction>
        <PopupAction onClick={() => show("members")}>{t("취소", "Cancel")}</PopupAction>
      </>}
      {issue}
    </PopupFrame>}
  </section>;
}
