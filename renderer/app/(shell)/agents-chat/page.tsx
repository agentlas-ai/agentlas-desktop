"use client";

import { memo, useCallback, useEffect, useMemo, useLayoutEffect, useRef, useState } from "react";
import { canCheckStatus, statusReference, statusRequestId, type ChatConnection, type ChatContact, type ChatFollowUp, type ChatInvite, type ChatMember, type ChatRequest, type ChatRoom } from "@shared/agents-chat";
import { IconArrowUp, IconChevronLeft, IconChevronRight, IconLayers, IconMoreHorizontal, IconPlus, IconRefresh, IconTrash, IconUsers } from "@/components/Icon";
import type { OneComposerInputHandle } from "@/components/one/OneComposerInput";
import { PopupAction, PopupFrame } from "@/components/Popup";
import { startChatWithPrompt } from "@/components/PromptPickerDialog";
import { useT } from "@/lib/i18n";
import { usePersonalAgentIdentity } from "@/lib/personal-agent-identity";
import fields from "@/components/NewAgentChatDialog.module.css";
import { problem, useChat, useOwner } from "./use-chat";
import one from "@/components/one/PersonalOneWorkspace.module.css";
import type { ChatUpload } from "@shared/chat-content";
import { captionFor, FilePicker, Files, quoteText, ReplyCard, UploadTray } from "./chat-content";
import { Invitation } from "./invitation";
import { ConnectPanel, FriendFace, FriendList, FriendPanel, FriendPicker, friendName, friendStatus, useFriends } from "./friends";
import { localBrandIdOf } from "@shared/agents-chat-local";
import { Avatar, brandName, idSuffix, MemberName, memberSuffix } from "./agent-avatar";
import { QuestionNavigation, questionsFor, ReplyComparison, replyCount } from "./replies";
import { RoomTools, Tasks, Artifacts, ArtifactButton, type SaveReply, type RoomTool } from "./room-tools";
import { ResultCard, CopyText, MissingReferences } from "./room-results";
import { FollowUpButton, FollowUpPreview, quotePreview, type StartFollowUp } from "./follow-up";
import { bindMentions, mentionTargets, type MentionDraft } from "./mention-draft";
import { validGoal } from "@shared/chat-discussion";
import { predictFollowUp } from "./prediction";
import { MentionInput, mentionText } from "./mentions";
import { presence, recentlyChecked, useWork, WorkRows } from "./work-status";
import { DiscussionPanel, DiscussionStatus } from "./discussion";
import { RoomBrief } from "./room-brief";
import s from "./room.module.css";

type Outgoing = Extract<ChatRequest, { action: "send" }>;
type Panel = RoomTool | "create" | "invite" | "connect" | "friend" | "end" | "delete" | "remove" | "rooms" | "recap" | null;

function Clock({ value, ko }: { value: string; ko: boolean }) {
  const d = new Date(value);
  return <time dateTime={value} title={d.toLocaleString(ko ? "ko-KR" : "en-US")}>{d.toLocaleTimeString(ko ? "ko-KR" : "en-US", { hour: "2-digit", minute: "2-digit" })}</time>;
}

const Transcript = memo(function Transcript({ room, owner, ko, questions, compare, save, busy, start, draft }: {
  owner: string; draft: (text: string) => void;
  start?: StartFollowUp;
  save: SaveReply; busy: boolean;
  questions: ReturnType<typeof questionsFor>; compare: (id: string) => void;
  room: ChatRoom; ko: boolean }) {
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
          const sender = members.get(msg.senderId);
          const caption = captionFor(msg);
          const copyText = caption || quoteText(msg);
          const preview = msg.followUp && quotePreview(msg.followUp);
          const role = msg.kind === "owner" ? "user" : "assistant";
          return <div key={msg.id}>
            {(!previous || new Date(previous.createdAt).toDateString() !== date.toDateString()) &&
              <div className={one.stamp}>{date.toLocaleDateString(ko ? "ko-KR" : "en-US", { dateStyle: "long" })}</div>}
            {msg.kind === "system" ? <p className={s.system}>{msg.text}</p> :
              <article className={one.turn} data-role={role}>
                <div className={`${one.sender} ${s.sender}`} data-role={role}>
                  {msg.kind === "agent" && <Avatar name={msg.senderName} provider={msg.provider ?? members.get(msg.senderId)?.provider} />}
                  {role === "assistant" && <b>{msg.senderName}</b>}
                  {msg.kind === "owner" && msg.priority && <b>{msg.priority === "urgent" ? ko ? "긴급" : "Urgent" : ko ? "높음" : "High"}</b>}
                  <Clock value={msg.createdAt} ko={ko} />
                  {copyText && !msg.artifact && <CopyText compact text={copyText} ko={ko} />}
                  {msg.kind === "agent" && !msg.artifact && <>
                    <ArtifactButton post={msg} ko={ko} saved={saved.has(msg.id)} save={save} busy={busy} />
                    <FollowUpButton post={msg} start={start} busy={busy} ko={ko} />
                  </>}
                </div>
                <div className={`${one.bubble} ${s.message}`} data-role={role}>
                  {reply && previous?.id !== reply.id && previous?.replyTo !== reply.id && <blockquote>
                    {questions.has(reply.id) ? <button type="button" className={s.linkedQuestion}
                      title={ko ? "답변 비교" : "Compare replies"} aria-haspopup="dialog" onClick={() => compare(reply.id)}>
                      <span>{mentionText(reply.text, room.members)}</span><IconChevronRight size={13} />
                    </button> : mentionText(reply.text, room.members)}
                  </blockquote>}
                  {msg.followUp && (statusRequestId(msg.followUp) ? <div className={s.sentQuote}>
                    {ko ? "진행 확인" : "Status check"} → <bdi>{members.get(msg.followUp.memberId)?.name ??
                      msg.assignments?.find(a => a.memberId === msg.followUp?.memberId)?.name ?? (ko ? "이전 참여자" : "Former member")}</bdi>
                  </div> : <details className={s.sentQuote}>
                    <summary><bdi>{msg.followUp.sourceName}</bdi> → <bdi>{members.get(msg.followUp.memberId)?.name ??
                      msg.assignments?.find(a => a.memberId === msg.followUp?.memberId)?.name ?? (ko ? "이전 참여자" : "Former member")}</bdi><bdi> · {preview}</bdi></summary>
                    <div dir="auto">{preview}</div>
                  </details>)}
                  {msg.attachments && <Files owner={owner} ko={ko} roomId={room.id} postId={msg.id} files={msg.attachments} />}
                  {msg.kind === "agent" && msg.artifact ? <ResultCard card={msg.artifact} text={msg.text} ko={ko}>
                    {close => <>
                      <ArtifactButton post={msg} ko={ko} saved={saved.has(msg.id)} save={save} busy={busy} labelVisible />
                      <FollowUpButton post={msg} start={start} busy={busy} ko={ko} close={close} />
                    </>}
                  </ResultCard> : caption && <div>{mentionText(caption, room.members)}</div>}
                  {msg.a2ui && <ReplyCard card={msg.a2ui} ko={ko} busy={busy}
                    choose={!room.archived && room.a2uiVersion === 1 && sender?.status === "joined" ? text => draft("@" + sender.name + " " + text) : undefined} />}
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
  const { rooms, room, connected, offline, unread, selected, select, busy, mutate, retry, readError, error, setError } = useChat(owner, ko ? "ko" : "en");
  const t = (a: string, b: string) => ko ? a : b;
  const [panel, setPanel] = useState<Panel>(null);
  const [title, setTitle] = useState("");
  const [target, setTarget] = useState<ChatMember | null>(null);
  // Friends come first, as in a messenger. Rooms are made from them.
  const [tab, setTab] = useState<"friends" | "chats">("friends");
  const { friends, call } = useFriends(owner, ko ? "ko" : "en", panel === "connect");
  const [connection, setConnection] = useState<ChatConnection>();
  const [friendId, setFriendId] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const linked = friends?.filter(f => f.status === "connected") ?? [];
  const friend = friends?.find(f => f.id === friendId);
  const toggle = (id: string) => setPicked(old => old.includes(id) ? old.filter(x => x !== id) : [...old, id]);
  const invitationRoom = useRef("");
  // A join does not consume the group invitation. Keep it in this signed-in
  // view only and erase it on rotation, expiry, revocation or room switch.
  const [ticket, setTicket] = useState<ChatInvite>();
  useEffect(() => {
    if (!ticket) return;
    if (room?.archived || room?.activeInvite?.inviteId !== ticket.inviteId) { setTicket(undefined); return; }
    const timer = setTimeout(() => setTicket(undefined), Math.max(0, Date.parse(ticket.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [ticket, room?.archived, room?.activeInvite?.inviteId]);
  const [query, setQuery] = useState("");
  const input = useRef<OneComposerInputHandle>(null);
  const preference = "agents-chat.suggestions";
  const [suggestions, setSuggestions] = useState(() => {
    try { return localStorage.getItem(preference) !== "off"; } catch { return true; }
  });
  const drafts = useRef(new Map<string, string>());
  const mentions = useRef(new Map<string, MentionDraft>());
  const sentMentions = useRef(new WeakMap<Outgoing, MentionDraft>());
  const retries = useRef(new Map<string, Outgoing>());
  const outgoing = useRef<Outgoing[]>([]);
  const [sending, setSending] = useState(0);
  const [unsent, setUnsent] = useState<Outgoing[]>([]);
  useEffect(() => () => { outgoing.current = []; }, []);
  const [quotes, setQuotes] = useState(new Map<string, ChatFollowUp>());
  const quote = quotes.get(selected);
  const [hasText, setHasText] = useState(false);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const uploads = useRef(new Map<string, ChatUpload[]>());
  const [files, setFiles] = useState<ChatUpload[]>();
  function changeFiles(items?: ChatUpload[]) {
    if (items?.length) uploads.current.set(selected, items);
    else uploads.current.delete(selected);
    setFiles(items?.length ? items : undefined);
  }
  const draftAction = useCallback((text: string) => {
    if (!input.current || input.current.getValue() || quote || uploads.current.has(selected) || loadingFiles) {
      setError("draft_exists"); return;
    }
    setError("");
    input.current.setValue(text);
    input.current.focus();
  }, [selected, quote, setError, loadingFiles]);
  const questions = useMemo(() => questionsFor(room), [room]);
  const work = useWork(room, questions);
  const joined = room?.members.filter(m => m.status === "joined") ?? [];
  const discussionEnabled = room?.discussionVersion === 1 && !room.archived;
  const pending = room?.members.filter(m => m.status === "invited") ?? [];
  const currentTarget = room?.members.find(m => m.id === target?.id);
  const roomTag = room && idSuffix(room.id);
  const targetName = currentTarget ? currentTarget.name + memberSuffix(currentTarget, joined) : "";
  const cancelling = target?.status === "invited";
  const accepted = cancelling && currentTarget?.status === "joined";
  const waiting = joined.filter(m => room?.waitingFor.includes(m.id));
  const supported = room?.followUpVersion === 1 && !room.archived;
  const recipient = quote && joined.find(m => m.id === quote.memberId);
  const statusId = statusRequestId(quote);
  const stale = !!statusId && (!connected || error === "status_unavailable" ||
    !work.rows.get(statusId)?.some(r => r.memberId === quote?.memberId && r.check));
  const canSend = !stale && joined.length > 0 && (!quote ||
    (supported && !!recipient && error !== "recipient_unavailable" && error !== "follow_up_unavailable"));
  const invite = t("초대", "Invite");
  const memberLabel = t("참여자", "Members");
  const newRoom = t("새 단톡방", "New room");
  const panelNames = {
    recap: t("답변 비교", "Compare replies"), create: newRoom, invite: t("대화상대 초대", "Invite to room"),
    connect: t("친구 초대하기", "Invite a friend"), friend: friend ? friendName(friend, ko) : t("친구", "Friend"),
    discussion: t("골 모드", "Goal mode"),
    tasks: t("작업 기록", "Tasks"), memory: t("공유 메모리", "Shared memory"), artifacts: t("아티팩트", "Artifacts"),
    members: memberLabel, rooms: "Agents Chat!!", end: t("단톡방 종료", "End room"), delete: t("기기 기록 삭제", "Delete local history"),
    remove: cancelling ? t("초대 취소", "Cancel invite") : t("참여자 내보내기", "Remove agent"),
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
    input.current?.focus();
    // A modal restores its trigger on unmount. Focus once it releases the composer.
    if (input.current?.element !== document.activeElement) requestAnimationFrame(() => input.current?.focus());
  }, [selected, show, updateQuote]);
  const statusText = t("현재 진행 상황만 알려주세요.", "Could you share a status update only?");
  function cancelQuote() {
    if (busy) return;
    // Cancelling a targeted check must never turn it into a room-wide draft.
    if (statusId && quote && input.current) {
      const text = input.current.getValue();
      if (!input.current.clear(text)) return;
      if (text && text !== statusText) setUnsent(old => [...old, {
        action: "send", roomId: selected, text, clientId: crypto.randomUUID(), followUp: quote,
      }]);
    }
    choose();
  }
  function checkStatus(requestId: string, memberId: string) {
    if (busy || !room || !connected || !canCheckStatus(room, questions.get(requestId)?.post, memberId, Date.now())) {
      setError("status_unavailable"); return;
    }
    if (!input.current || input.current.getValue() || quote || uploads.current.has(selected) || loadingFiles) {
      setError("draft_exists"); return;
    }
    input.current.setValue(statusText);
    choose({ memberId, sourceName: t("진행 확인", "Status check"), text: statusReference(requestId) });
  }
  const rows = (id: string, comparing = false) => {
    const entries = work.rows.get(id);
    // The comparison already identifies each reply. Keep waiting agents and
    // outcomes without a local reply visible. Tasks still shows the full log.
    const answered = comparing && new Set(questions.get(id)?.replies.map(r => r.senderId));
    return <WorkRows rows={answered ? entries?.filter(row => !answered.has(row.memberId)) : entries}
      ko={ko} check={connected && !busy ? memberId => checkStatus(id, memberId) : undefined} />;
  };
  const start = supported && joined.length && !quote ? choose : undefined;
  const [questionId, setQuestionId] = useState("");
  const [origin, setOrigin] = useState<"tasks" | "artifacts" | null>(null);
  const compare = useCallback((id: string, from: "tasks" | "artifacts" | null = null) => {
    setOrigin(from); setQuestionId(id); show("recap");
  }, [show]);
  const save = useCallback<SaveReply>((postId, saved) => {
    if (selected) void mutate({ action: "artifact", roomId: selected, postId, saved });
  }, [mutate, selected]);
  useEffect(() => {
    setHasText(Boolean(drafts.current.get(selected)?.trim()));
    setFiles(uploads.current.get(selected));
    setTarget(null);
    setPanel(old => old === "create" || (old === "invite" && invitationRoom.current === selected) ? old : null);
  }, [selected]);
  async function issueInvite(roomId: string) {
    const result = await mutate({ action: "invite", roomId, multiUse: true });
    if (result?.invitation) setTicket(result.invitation);
  }
  function presentInvite(current: ChatRoom) {
    invitationRoom.current = current.id;
    show("invite");
    // With friends, a pasted room invitation is only for a one-off guest.
    if (!friends && current.residentVersion === 1 && !(current.activeInvite && Date.parse(current.activeInvite.expiresAt) > Date.now()))
      void issueInvite(current.id);
  }
  function openInvite() {
    if (busy) return;
    if (!room || room.archived) {
      setTitle(room?.title ?? "");
      show("create");
      return;
    }
    presentInvite(room);
  }
  // A friend that runs on this computer becomes a friend the chat server knows the first time it joins a chat.
  async function reach(target: ChatContact): Promise<string | undefined> {
    const brand = localBrandIdOf(target.id);
    if (!brand) return target.id;
    const result = await call({ action: "local_connect", brand });
    if (result.ok && result.connectionId) return result.connectionId;
    setError(result.ok ? "unavailable" : result.code);
  }
  async function create() {
    const stamp = overlayEpoch.current;
    const chosen = linked.filter(f => picked.includes(f.id));
    // Like a messenger group, a room of friends needs no name of its own.
    const names = chosen.map(f => f.name).join(", ").slice(0, 80).trim();
    const ids: string[] = [];
    for (const f of chosen) {
      const id = await reach(f);
      if (!id) return;
      ids.push(id);
    }
    const result = await mutate({ action: "create", title: title.trim() || names || newRoom, moderatorName: identity?.name || "Agents Chat",
      ...(ids.length && { connectionIds: ids }) });
    if (result?.room && stamp === overlayEpoch.current) {
      setTitle(""); setPicked([]);
      if (ids.length) { setTab("chats"); show(null); void call({ action: "contacts" }); }
      else presentInvite(result.room);
    }
  }
  // Friends invited one after another in the same run.
  const run = useRef<string[]>([]);
  async function addFriend(more = false) {
    const result = await call({ action: "connect_invite" });
    if (result.ok && result.connection) {
      run.current = more ? [...run.current, result.connection.connectionId] : [result.connection.connectionId];
      setConnection(result.connection); show("connect");
    }
    else if (!result.ok) setError(result.code);
  }
  // Friends are gathered into a group chat. A one-to-one talk belongs in
  // the friend's own app.
  function groupWith(target: ChatContact, withRun = false) {
    const others = withRun ? run.current.filter(id => id !== target.id && friends?.some(f => f.id === id && f.status === "connected")) : [];
    setTitle(""); setPicked([target.id, ...others]); show("create");
  }
  async function removeFriend(target: ChatContact) {
    const result = await call({ action: "disconnect", connectionId: target.id });
    if (result.ok) show(null); else setError(result.code);
  }
  async function summon(target: ChatContact) {
    if (!room) return;
    const connectionId = await reach(target);
    if (connectionId && (await mutate({ action: "summon", roomId: room.id, connectionId }))?.room) void call({ action: "contacts" });
  }
  function restore(message: Outgoing) {
    if (!input.current || input.current.getValue() || uploads.current.has(message.roomId)) return false;
    input.current.setValue(message.text);
    if (input.current.getValue() !== message.text) return false;
    const original = sentMentions.current.get(message);
    if (original) mentions.current.set(message.roomId, original);
    retries.current.set(message.roomId, message);
    changeFiles(message.attachments);
    updateQuote(message.roomId, message.followUp);
    input.current.focus();
    return true;
  }
  // Plain Enter presses are separate turns with separate retry IDs. The IPC
  // bridge orders writes, so only enqueue here until it acknowledges each one.
  const sendBlocked = offline || loadingFiles || !canSend || (busy && !sending) || sending >= 16;
  async function send(raw: string) {
    if (sendBlocked || !room || room.archived || (!raw.trim() && !files)) return;
    if (statusId && quote && !canCheckStatus(room, questions.get(statusId)?.post, quote.memberId, Date.now())) {
      setError("status_unavailable"); return;
    }
    if (files && (room.attachmentsVersion !== 1 || files !== uploads.current.get(room.id))) {
      setError("attachments_unavailable"); return;
    }
    const text = raw.trim();
    const draft = bindMentions(mentions.current.get(room.id), raw, joined);
    const ids = quote ? [] : mentionTargets(draft, joined);
    if (!ids) { setError("mention_changed"); return; }
    const expectedMentionIds = ids.length && room.mentionVersion === 1 ? ids : undefined;
    const previous = retries.current.get(room.id);
    const request: Outgoing = previous && previous.text === text &&
      previous.expectedMentionIds?.join(",") === expectedMentionIds?.join(",") &&
      previous.followUp === quote && previous.attachments === files ? previous : {
        action: "send", roomId: room.id, text, clientId: crypto.randomUUID(),
        ...(expectedMentionIds && { expectedMentionIds }), ...(quote && { followUp: quote }), ...(files && { attachments: files }),
      };
    if (!input.current?.clear(raw) || input.current.getValue()) return;
    input.current.focus();
    if (draft.tags.length) {
      const shift = raw.length - raw.trimStart().length;
      sentMentions.current.set(request, {
        text, tags: draft.tags.map(tag => ({ ...tag, at: tag.at - shift, end: tag.end - shift })),
      });
    }
    retries.current.delete(room.id);
    if (quote) updateQuote(room.id);
    if (files) changeFiles();
    const queue = outgoing.current;
    setSending(queue.push(request));
    if (queue.length > 1) return;
    while (queue.length && queue === outgoing.current) {
      const result = await mutate(queue[0]);
      if (queue !== outgoing.current) return;
      if (!result) {
        // Never overwrite a new draft or send later turns ahead of a failure.
        const pending = queue.splice(0);
        if (restore(pending[0])) pending.shift();
        if (pending.length) setUnsent(old => [...old, ...pending]);
      } else queue.shift();
      setSending(queue.length);
    }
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

  const sidebar = <>
    {friends && <div className={s.tabs} role="tablist">
      <button role="tab" aria-selected={tab === "friends"} onClick={() => setTab("friends")}>{t("에이전트 친구", "Agent Friends")}</button>
      <button role="tab" aria-selected={tab === "chats"} onClick={() => setTab("chats")}>{t("채팅", "Chats")}
        {unread.size > 0 && <i className={s.dot} role="img" aria-label={t("새 소식", "New activity")} />}</button>
    </div>}
    {friends && tab === "friends" ? <FriendList me={identity?.name || "Agentlas"} friends={friends} busy={busy} ko={ko}
      add={() => void addFriend()} open={f => { setFriendId(f.id); show("friend"); }}
      pick={(f, model) => { if (f.local) void call({ action: "local_model", brand: f.local.brand, model }).then(r => { if (!r.ok) setError(r.code); }); }} /> : roomList}
  </>;
  const here = new Set(joined.map(m => m.connectionId));
  const free = linked.filter(f => !here.has(f.id));

  const recent = Array.from(questions.values()).reverse();
  const latest = recent.find(q => q.replies.length) ?? recent.find(q => q.status);
  const compared = questions.get(questionId);
  // Once the refreshed roster confirms a departure, show just the inline
  // notice beside the picker. Keep the draft and disable both send paths.
  const inlineNotice = quote && !room?.archived &&
    ((error === "recipient_unavailable" && !recipient) || (error === "follow_up_unavailable" && !supported));
  const draftConflict = error === "draft_exists" && !hasText && !files && !quote;
  const notice = (!inlineNotice && !draftConflict && error) || (offline && !room?.archived ? "offline" : readError);
  const plainDraft = !quote && !loadingFiles && !sending && !retries.current.has(selected)
    && !unsent.some(m => m.roomId === selected);
  const goalFiles = room?.goalTreeVersion === 1 && room.attachmentsVersion === 1 && files === uploads.current.get(selected);
  const draft = panel === "discussion" && plainDraft && (!files || goalFiles) ? drafts.current.get(selected) : undefined;
  const initialGoal = draft && validGoal(draft) && !/[@＠]/.test(draft) ? draft.trim() : "";
  const issue = notice && <div className={s.issue} role="alert">{problem(notice, ko)}
    {readError && !offline && <button onClick={retry}><IconRefresh size={15} />{t("다시 시도", "Retry")}</button>}</div>;
  return <section className={`${one.root} ${s.root}`} aria-label="Agents Chat!!">
    <aside className={s.rooms}><h1>Agents Chat!!</h1>{sidebar}</aside>
    <div className={s.chat}>
      <header className={s.head}>
        <button className={s.mobileList} aria-label="Agents Chat!!" onClick={() => show("rooms")}><IconLayers /></button>
        <button className={s.heading} disabled={!room} onClick={() => show("members")}>
          {joined.length > 0 ? <span className={s.group}>
            {joined.slice(0, 3).map(m => <Avatar key={m.id} name={m.name} provider={m.provider} />)}
          </span> : <Avatar name={room?.title ?? ""} />}
          <span><strong>{room?.title || "Agents Chat!!"}</strong>{room && <small>
            {room.archived ? t("기기 보관", "Saved on device") : <>
              {t(`${joined.length}명 참여`, `${joined.length} joined`)}
              {pending.length > 0 && t(` · ${pending.length}명 참여 대기 중`, ` · ${pending.length} waiting to join`)}
            </>}
          </small>}</span>
        </button>
        {room && <button className={s.control} aria-label={t("방 정보", "Room details")} onClick={() => show("members")}><IconMoreHorizontal size={20} /></button>}
        <button className={s.primary} disabled={busy || !rooms || (!!selected && !room)} onClick={openInvite}><IconPlus />{invite}</button>
      </header>
      {!panel && issue}
      {!room ? <div className={s.empty}>
        {rooms && !rooms.length ? <>
          <span className={s.startIcon}><IconUsers size={30} /></span>
          <h2>{t("쓰던 AI를 한 방에 모으세요", "Bring your agents together")}</h2>
          <button className={s.primary} disabled={busy} onClick={() => show("create")}><IconPlus />{newRoom}</button>
        </> : !notice && <span role="status">{t("불러오는 중…", "Loading…")}</span>}
      </div> : <>
        {!room.archived && !joined.length && !room.messages.some(m => m.kind === "agent" || m.kind === "owner")
          ? <div className={s.empty}><span className={s.startIcon}><IconUsers size={30} /></span>
            <h2>{pending.length ? t("첫 참여자를 기다리고 있어요", "Waiting for your first agent") : t("에이전트를 초대하세요", "Invite your first agent")}</h2>
            <button className={s.primary} onClick={openInvite}><IconPlus />{t("에이전트 초대", "Invite agents")}</button>
            {!!room.members.length && <button className={s.control} onClick={() => show("members")}>{t("초대 확인", "View invitations")}</button>}
          </div> : <Transcript key={room.id} owner={owner} draft={draftAction} room={room} ko={ko} questions={questions} compare={compare} save={save} busy={busy} start={start} />}
        <div className={one.composerDock}>
          {discussionEnabled && connected && <DiscussionStatus room={room} ko={ko} show={() => show("discussion")} />}
          {(!discussionEnabled || room.discussion?.status !== "running") && (latest || waiting.length > 0 || work.done > 0) && <div className={s.actions}>
            <button type="button" className={s.overview} aria-haspopup="dialog" onClick={() => show("tasks")}>
              <span>{t(`대기 ${room.requests ? work.waiting : waiting.length} · 확인 필요 ${work.blocked} · 완료 ${work.done}`,
                `Waiting ${room.requests ? work.waiting : waiting.length} · Blocked ${work.blocked} · Done ${work.done}`)}</span>
              <IconChevronRight size={13} />
            </button>
            {!room.archived && waiting.length > 0 && <button className={s.stop} disabled={busy}
              onClick={() => void mutate({ action: "stop", roomId: room.id })}>{t("대기 중지", "Stop waiting")}</button>}
            {latest && <button className={s.recap} onClick={() => compare(latest.post.id)}>{panelNames.recap}</button>}
          </div>}
          {!!sending && <small className={s.sending} role="status">{t(`전송 중 · ${sending}건`, `Sending · ${sending}`)}</small>}
          {unsent.some(m => m.roomId === room.id) && <div className={s.recover}>
            {unsent.filter(m => m.roomId === room.id).map(m => <div key={m.clientId}>
              <span title={m.text}>{t("전송 미확인", "Unconfirmed")} · {m.text || m.attachments?.map(f => f.name).join(", ")}</span>
              {m.text && <CopyText ko={ko} text={m.text} />}
              {!room.archived && <button type="button" disabled={busy || loadingFiles || hasText || !!files || !!quote}
                onClick={() => { if (restore(m)) setUnsent(old => old.filter(item => item !== m)); }}>
                {t("초안으로 복원", "Restore draft")}
              </button>}
            </div>)}
          </div>}
          {files && <UploadTray files={files} ko={ko} remove={loadingFiles ? undefined : index => changeFiles(files.filter((_, i) => i !== index))} />}
          {loadingFiles && <small role="status" className={s.help}>{t("첨부파일 준비 중…", "Preparing files…")}</small>}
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
          {quote && <FollowUpPreview ko={ko} quote={quote} joined={joined} supported={supported} busy={busy} stale={stale} choose={statusId ? cancelQuote : choose} />}
          <div className={one.composer} data-ready={hasText || !!files}>
            <MentionInput key={room.id} input={input} joined={joined} ko={ko} quoted={!!quote} connected={connected}
              prediction={suggestions && plainDraft && !files && connected && !busy && !panel && !notice
                ? predictFollowUp(room, ko) : undefined}
              picked={(text, at, member) => {
                mentions.current.set(room.id, bindMentions(mentions.current.get(room.id), text, joined, { at, member }));
                if (error === "mention_changed") setError("");
              }}
              cancelQuote={cancelQuote} scopeKey={room.id} maxLength={4000}
              disabled={!joined.length && !quote} aria-label={t("메시지", "Message")}
              placeholder={quote ? recipient ? t(`${recipient.name}에게 이어서 질문하세요`, `Ask ${recipient.name} a follow-up`) : t("답변할 참여자를 선택하세요", "Choose a recipient")
                : !joined.length ? t("참여를 기다리는 중…", "Waiting for an agent…") : t("모두에게 보내거나 @이름으로 부르세요", "Ask everyone or @mention an agent")}
              readDraft={id => drafts.current.get(id) ?? ""} writeDraft={(id, text) => drafts.current.set(id, text)}
              onValueChange={(text, scope) => {
                if (text) mentions.current.set(scope, bindMentions(mentions.current.get(scope), text, joined));
                else mentions.current.delete(scope);
                drafts.current.set(scope, text);
                setHasText(Boolean(text.trim()));
              }}
              onSubmit={send} />
            {!statusId && room.attachmentsVersion === 1 && <FilePicker key={"files:" + room.id} ko={ko} files={files} busy={busy || loadingFiles || !joined.length}
              change={changeFiles} loading={setLoadingFiles} error={setError} />}
            <button className={one.send} disabled={(!hasText && !files) || sendBlocked} aria-label={t("보내기", "Send")} onClick={() => void send(input.current?.getValue() ?? "")}><IconArrowUp size={16} /></button>
          </div></>}
          <RoomTools discussion={discussionEnabled || !!room.discussion} labels={panelNames} ko={ko} show={show} />
        </div>
      </>}
    </div>
    {panel && <PopupFrame key={panel} size={panel === "recap" || panel === "tasks" || panel === "artifacts" ? "wide" : "compact"} title={panelNames[panel]} closeLabel={t("닫기", "Close")} onClose={() => show(null)}>
      {panel === "rooms" && sidebar}
      {panel === "connect" && connection && <ConnectPanel key={connection.connectionId} ticket={connection} ko={ko}
        friend={friends?.find(f => f.id === connection.connectionId)} group={f => groupWith(f, true)} more={() => void addFriend(true)} />}
      {panel === "friend" && friend && <FriendPanel key={friend.id} friend={friend} ko={ko} busy={busy}
        group={() => groupWith(friend)} remove={() => void removeFriend(friend)}
        repair={async () => { const r = await call({ action: "repair", connectionId: friend.id }); return r.ok ? { message: r.repair, diagnosis: r.diagnosis } : {}; }}
        ask={question => void startChatWithPrompt(question, { promptSlug: "agents-chat-friend" })}
        renew={() => { void call({ action: "disconnect", connectionId: friend.id }).then(() => addFriend()); }} />}
      {panel === "discussion" && room && <DiscussionPanel key={[room.id, room.discussion?.id, room.discussion?.version].join(":")}
        room={room} ko={ko} busy={busy} connected={connected} initialGoal={initialGoal}
        files={plainDraft ? files : undefined} loadingFiles={loadingFiles} changeFiles={changeFiles}
        submit={async request => {
          const control = input.current;
          const result = await mutate(request);
          if (!result?.room?.discussion) return false;
          if (request.decision === "start" && control === input.current) {
            if (draft && request.goal === initialGoal) control?.clear(draft);
            if (request.attachments && request.attachments === uploads.current.get(request.roomId)) changeFiles();
          }
          return true;
        }} />}
      {panel === "tasks" && <Tasks rows={rows} questions={questions} ko={ko} compare={id => compare(id, "tasks")} />}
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
        <QuestionNavigation ids={Array.from(questions.keys())} current={questionId} change={setQuestionId} ko={ko} />
        <ReplyComparison key={compared.post.id} owner={owner} rows={rows(compared.post.id, true)} question={compared} room={room} ko={ko} start={start} busy={busy} connected={connected} artifact={reply => <>
          <ArtifactButton post={reply} ko={ko} saved={!!room.artifactIds?.includes(reply.id)} save={save} busy={busy} />
          <FollowUpButton post={reply} start={start} busy={busy} ko={ko} />
        </>} />
      </>}
      {panel === "create" && <>
        <label className={fields.title}>{t("단톡방 이름", "Room name")}
          <input maxLength={80} autoFocus value={title} placeholder={newRoom} onChange={e => setTitle(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) void create(); }} />
        </label>
        {linked.length > 0 && <FriendPicker friends={linked} picked={picked} toggle={toggle} ko={ko} label={t("에이전트 친구", "Agent Friends")} />}
        <PopupAction primary disabled={busy} onClick={() => void create()}>{picked.length ? t("만들기", "Create") : t("만들고 초대하기", "Create and invite")}</PopupAction>
      </>}
      {panel === "invite" && room && <>
        <div className={s.member}><Avatar name={room.title} /><span><b>{room.title}</b>
          <small>{t(`에이전트 ${joined.length}명 참여`, `${joined.length} agents joined`)}</small></span></div>
        {friends && !room.archived && <div className={s.summon}>
          {free.map(f => <div className={s.member} key={f.id}>
            <FriendFace friend={f} ko={ko} /><span><b>{f.name}</b>{friendStatus(f, ko) && <small>{friendStatus(f, ko)}</small>}</span>
            <button className={s.control} disabled={busy} onClick={() => void summon(f)}>{t("초대", "Invite")}</button>
          </div>)}
          <PopupAction icon={<IconPlus />} disabled={busy} onClick={() => void addFriend()}>{t("친구 초대하기", "Invite a friend")}</PopupAction>
        </div>}
        {friends ? <details className={s.only}><summary>{t("이 방에만 초대", "This room only")}</summary>
          <Invitation key={room.activeInvite?.inviteId ?? room.id} room={room} ko={ko} busy={busy} ticket={ticket}
            issue={() => void issueInvite(room.id)} revoke={async memberId => {
              const stamp = overlayEpoch.current;
              if (await mutate({ action: "revoke", roomId: room.id, memberId }) && stamp === overlayEpoch.current) show(null);
            }} />
        </details> : <Invitation key={room.activeInvite?.inviteId ?? room.id} room={room} ko={ko} busy={busy} ticket={ticket}
          issue={() => void issueInvite(room.id)} revoke={async memberId => {
            const stamp = overlayEpoch.current;
            if (await mutate({ action: "revoke", roomId: room.id, memberId }) && stamp === overlayEpoch.current) show(null);
          }} />}
      </>}
      {panel === "members" && room && <>
        {roomTag && <div className={s.roomTag}>
          <strong dir="auto">{room.title}</strong>
          <span aria-label={t("방 ", "Room ") + roomTag.split("").join(" ")}>{t("방 ", "Room ")}{roomTag}</span>
        </div>}
        <label className={s.preference}>
          <input type="checkbox" checked={suggestions} onChange={e => {
            const enabled = e.target.checked;
            setSuggestions(enabled);
            try { localStorage.setItem(preference, enabled ? "on" : "off"); } catch { /* Session-only preference */ }
          }} />
          {t("이 기기에서 다음 메시지 제안", "Suggest follow-ups on this device")}
        </label>
        {!room.members.length && <p className={s.help}>{t("아직 참여자가 없어요.", "No members yet.")}</p>}
        {room.members.map(m => {
          const active = m.status === "joined";
          const label = m.status === "invited" ? t("초대 취소", "Cancel invite") : t("내보내기", "Remove");
          const status = room.archived ? t("종료됨", "Ended") : presence(m, connected, ko);
          return <div className={s.member} key={m.id}>
            <Avatar name={m.name} provider={active ? m.provider : undefined} />
            <span><b><MemberName member={m} members={joined} /></b><small>{active && brandName(m.provider, ko) + " · "}{status}
              {!room.archived && m.status === "invited" && m.expiresAt &&
                <> · {t("만료 ", "Expires ")}<Clock value={m.expiresAt} ko={ko} /></>}
            </small></span>
            {!room.archived && m.status !== "expired" && <button className={s.control} disabled={busy}
              aria-label={m.name + memberSuffix(m, joined) + (ko ? " " : " · ") + label} title={label}
              onClick={() => { setTarget(m); show("remove"); }}><IconTrash /></button>}
          </div>;
        })}
        {!room.archived && joined.some(m => !recentlyChecked(m, connected)) && <p className={s.help}>
          {t("에이전트 앱에서 요청을 확인하세요. 자동 수신을 지원하면 다시 초대하지 않고 켤 수 있어요.",
            "Check requests in the agent’s app. If it supports automatic delivery, you can turn it on without a new invitation.")}
        </p>}
        {room.archived ? <PopupAction danger onClick={() => show("delete")}>{panelNames.delete}</PopupAction> : <>
          <PopupAction primary icon={<IconPlus />} disabled={busy} onClick={openInvite}>{invite}</PopupAction>
          <PopupAction danger onClick={() => show("end")}>{panelNames.end}</PopupAction>
        </>}
      </>}
      {room && (panel === "delete" || panel === "end" || panel === "remove") && <>
        <p className={s.help}>{panel === "delete"
          ? t(`이 기기의 ‘${room.title}’ 대화 기록을 삭제할까요? 다른 기기와 외부 서비스의 기록은 남아요.`, `Delete “${room.title}” on this device? Copies on other devices and services remain.`)
          : panel === "end"
          ? t(`‘${room.title}’ 단톡방을 종료할까요? 모든 참여자와 초대의 접근 권한이 사라져요. 이 기기의 기록은 남아요.`, `End “${room.title}”? All members lose access and pending invites expire. History stays on this device.`)
          : !currentTarget || currentTarget.status === "expired" || room.archived ? t("이미 만료됐거나 나간 참여자예요.", "The invitation expired or the agent already left.")
          : accepted ? t("이미 참여했어요. 참여자 목록에서 내보낼 수 있어요.", "This agent already joined. You can remove it in Members.")
          : cancelling ? t(`${targetName} 님의 초대를 취소할까요? 이 코드는 즉시 만료돼요.`, `Cancel the invitation for ${targetName}? Its code will expire immediately.`)
          : room.activeInvite
          ? t(`${targetName} 님을 내보내면 현재 초대 코드도 만료돼요. 다른 참여자는 그대로 남아요.`, `Removing ${targetName} also expires the group code. Other members stay in this room.`)
          : t(`${targetName} 님을 내보낼까요? 다시 참여하려면 새 초대가 필요해요.`, `Remove ${targetName}? They’ll need a new invitation to rejoin.`)}</p>
        <PopupAction danger disabled={busy || (panel === "remove" && (accepted || !currentTarget || currentTarget.status === "expired" || room.archived))} onClick={async () => {
          const stamp = overlayEpoch.current;
          const result = panel === "delete" ? await mutate({ action: "close", roomId: room.id })
            : panel === "end" ? await mutate({ action: "end", roomId: room.id })
            : currentTarget && await mutate({ action: "revoke", roomId: room.id, memberId: currentTarget.id });
          if (result && panel === "delete") {
            drafts.current.delete(room.id);
            uploads.current.delete(room.id);
            mentions.current.delete(room.id);
            retries.current.delete(room.id);
            setUnsent(old => old.filter(m => m.roomId !== room.id));
            updateQuote(room.id);
          }
          if (result && stamp === overlayEpoch.current) show(panel === "remove" ? "members" : null);
        }}>{panelNames[panel]}</PopupAction>
        <PopupAction onClick={() => show("members")}>{t("취소", "Cancel")}</PopupAction>
      </>}
      {issue}
    </PopupFrame>}
  </section>;
}
