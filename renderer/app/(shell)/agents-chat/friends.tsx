"use client";

// Friends first, group chats second. A friend is an AI app the owner
// invited once.
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatConnection, ChatContact, ChatRequest, ChatResult } from "@shared/agents-chat";
import { localBrandIdOf } from "@shared/agents-chat-local";
import { IconCheck, IconCopy, IconPlus } from "@/components/Icon";
import { PopupAction } from "@/components/Popup";
import { Select } from "@/components/Select";
import { llmLogoSrc } from "@/lib/llm-logo";
import { Avatar } from "./agent-avatar";
import s from "./room.module.css";

export function useFriends(owner: string, locale: "ko" | "en", waiting: boolean) {
  // Null until this relay reports the owner's friends.
  const [friends, setFriends] = useState<ChatContact[] | null>(null);
  // AgentsChat is keyed by owner. An old read must not roll back a newer list
  // or a completed mutation, even when the connect panel changes the timer.
  const sync = useRef({ next: 0, applied: 0, writes: 0, retryAt: 0 });
  const call = useCallback(async (input: ChatRequest): Promise<ChatResult> => {
    const state = sync.current;
    const id = ++state.next;
    const read = input.action === "contacts";
    if (!read) state.writes++;
    let result: ChatResult;
    try { result = await window.agentlasAgentsChat?.request(owner, { ...input, locale }) ?? { ok: false, code: "unavailable" }; }
    catch { result = { ok: false, code: "network" }; }
    finally { if (!read) state.writes--; }
    if (result.ok && result.contacts && id > state.applied) {
      state.applied = id;
      state.retryAt = 0;
      setFriends(result.contacts);
    } else if (!result.ok && read && id === state.next && result.code === "invalid_request") {
      // An older relay can be upgraded while this window stays open.
      state.retryAt = Date.now() + 60_000;
    }
    return result;
  }, [owner, locale]);
  useEffect(() => {
    let live = true;
    const tick = () => {
      if (live && !document.hidden && !sync.current.writes && Date.now() >= sync.current.retryAt)
        void call({ action: "contacts" });
    };
    tick();
    // Poll faster only while the owner is waiting for a pasted connection.
    const timer = setInterval(tick, waiting ? 3_000 : 20_000);
    return () => { live = false; clearInterval(timer); };
  }, [call, waiting]);
  return { friends, call };
}

export const friendName = (friend: ChatContact, ko: boolean) => friend.name || (ko ? "새 친구" : "New friend");

// True when the relay's measurements say this friend stopped answering. A friend that runs on this computer answers
// only while the app is open, so the relay's schedule does not apply to it.
export const needsHelp = (friend: ChatContact) => !friend.local && friend.status === "connected" && (friend.overdue === true || (friend.wake?.missed ?? 0) > 0);

// Its own app could start it on every new message, and that is not on yet.
export const canAnswerAtOnce = (friend: ChatContact) => friend.status === "connected" && friend.answerAtOnce === false;

// A friend row is a face and a name. Words appear only when a friend the owner invited is not usable yet or stopped
// answering. A friend that runs here never has words: one that cannot run now is drawn faded.
export const friendStatus = (friend: ChatContact, ko: boolean) =>
  friend.local ? "" : friend.status !== "connected" ? (ko ? "대기 중" : "Pending") :
    friend.hosted?.replyFailed ? (ko ? "최근 응답 실패" : "Last reply failed") : needsHelp(friend) ? (ko ? "응답 없음" : "Not responding") : "";

// The face of a friend: a brand this computer runs and a model added with a key show their model logo.
export function FriendFace({ friend, ko }: { friend: ChatContact; ko: boolean }) {
  const name = friendName(friend, ko);
  if (friend.local) return <Avatar name={name} provider={friend.local.brand} src={friend.local.logo ? `/brand/${friend.local.logo}` : undefined} />;
  if (friend.kind === "model") return <Avatar name={name} src={llmLogoSrc({ model: friend.model?.model, backend: friend.model?.label })} />;
  return <Avatar name={name} provider={friend.status === "connected" ? friend.provider : undefined} />;
}

// A brand that runs here names the model that answers, unless the only name known is the brand's own.
const shownModel = (friend: ChatContact) => !!friend.local && friend.local.models.length > 0
  && (friend.local.available ? friend.local.models.length > 1 || friend.local.models[0].label !== friend.name : !friend.local.model);

// One friend per brand; which of its models answers is the person's pick.
export function ModelPick({ friend, ko, busy, pick }: { friend: ChatContact; ko: boolean; busy: boolean; pick: (model: string) => void }) {
  const local = friend.local;
  if (!local || !shownModel(friend)) return null;
  // One model: its name, nothing to pick. The name shown is the model that answers (the host sends `model` for both).
  if (local.available && local.models.length < 2) return <span className={s.model}>{local.models[0].label}</span>;
  return <Select className={s.model} aria-label={ko ? "모델" : "Model"} disabled={busy} value={local.model}
    onChange={event => pick(event.target.value)}>
    {!local.available && <option value="" disabled>{ko ? "선택한 모델 사용 불가" : "Selected model unavailable"}</option>}
    {local.models.map(model => <option key={model.key} value={model.key}>{model.label}</option>)}
  </Select>;
}

export function FriendList({ me, friends, busy, ko, add, open, pick }: {
  me: string; friends: ChatContact[]; busy: boolean; ko: boolean; add: () => void; open: (friend: ChatContact) => void;
  pick: (friend: ChatContact, model: string) => void;
}) {
  const t = (a: string, b: string) => ko ? a : b;
  return <>
    <div className={s.me}><Avatar name={me} /><b>{me}</b></div>
    {friends.length > 0 && <small className={s.count}>{t(`친구 ${friends.length}`, friends.length === 1 ? "1 friend" : `${friends.length} friends`)}</small>}
    <div className={s.roomList}>{friends.map(f =>
      <div key={f.id} className={s.friend} data-off={f.local && !f.local.available ? "" : undefined}
        data-pick={shownModel(f) ? "" : undefined}>
        <button className={`${s.roomRow} ${s.friendRow}`} disabled={busy} onClick={() => open(f)}>
          <FriendFace friend={f} ko={ko} />
          <b>{friendName(f, ko)}</b>{friendStatus(f, ko) && <small>{friendStatus(f, ko)}</small>}
        </button>
        <ModelPick friend={f} ko={ko} busy={busy} pick={model => pick(f, model)} />
      </div>)}</div>
    <button className={s.invite} disabled={busy} onClick={add}><IconPlus />{t("친구 초대하기", "Invite a friend")}</button>
  </>;
}

// The invitation text stays in this view only. The panel turns into a
// confirmation as soon as the relay reports the friend connected.
export function ConnectPanel({ ticket, friend, ko, group, more }: {
  ticket: ChatConnection; friend?: ChatContact; ko: boolean; group: (friend: ChatContact) => void; more: () => void;
}) {
  const t = (a: string, b: string) => ko ? a : b;
  const [copy, setCopy] = useState<"ready" | "copied" | "error">("ready");
  const [expired, setExpired] = useState(() => Date.parse(ticket.expiresAt) <= Date.now());
  useEffect(() => {
    const timer = setTimeout(() => setExpired(true), Math.max(0, Date.parse(ticket.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [ticket.expiresAt]);
  if (friend?.status === "connected") return <>
    <div className={s.member}><Avatar name={friend.name} provider={friend.provider} /><span><b>{t(`${friend.name} 추가됨`, `${friend.name} added`)}</b></span></div>
    <PopupAction primary onClick={() => group(friend)}>{t("그룹 채팅 만들기", "New group chat")}</PopupAction>
    <PopupAction onClick={more}>{t("친구 더 초대하기", "Invite another")}</PopupAction>
  </>;
  if (expired) return <p className={s.help}>{t("만료됐어요", "Expired")}</p>;
  return <>
    <textarea readOnly rows={6} className={`${s.ticket} ${s.setupMessage}`} spellCheck={false}
      aria-label={t("초대 글", "Invitation")} value={ticket.message} onFocus={e => e.currentTarget.select()} />
    <PopupAction primary aria-live="polite" icon={copy === "copied" ? <IconCheck /> : <IconCopy />} onClick={async () => {
      try { await navigator.clipboard.writeText(ticket.message); setCopy("copied"); }
      catch { setCopy("error"); }
    }}>{copy === "copied" ? t("복사했어요", "Copied") : t("복사", "Copy")}</PopupAction>
    <p className={s.help}>{copy === "error" ? t("글을 선택해 복사하세요", "Select the text and copy it") : t("쓰는 AI 앱 대화창에 붙여넣으세요", "Paste this into your AI app")}</p>
  </>;
}

export function FriendPanel({ friend, ko, busy, group, renew, remove, repair }: {
  friend: ChatContact; ko: boolean; busy: boolean; group: () => void; renew: () => void; remove: () => void;
  repair: () => Promise<{ message: string; into?: string } | undefined>;
}) {
  const t = (a: string, b: string) => ko ? a : b;
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState<"ready" | "copied" | "error">("ready");
  const [into, setInto] = useState<string>();
  const connected = friend.status === "connected";
  const name = friendName(friend, ko);
  const personal = friend.hosted?.kind === "personal";
  // A friend that runs here has no invitation to renew, and nothing to remove until it has joined a chat.
  if (friend.local) return <>
    <div className={s.member}><FriendFace friend={friend} ko={ko} /><span><b>{name}</b></span></div>
    {confirming ? <PopupAction danger disabled={busy} onClick={remove}>{t("삭제", "Remove")}</PopupAction> : <>
      <PopupAction primary disabled={busy || !connected} onClick={group}>{t("그룹 채팅 만들기", "New group chat")}</PopupAction>
      {!localBrandIdOf(friend.id) && <PopupAction danger disabled={busy} onClick={() => setConfirming(true)}>{t("채팅에서 빼기", "Remove from chats")}</PopupAction>}
    </>}
  </>;
  return <>
    <div className={s.member}><FriendFace friend={friend} ko={ko} />
      <span><b>{name}</b>{friendStatus(friend, ko) && <small>{friendStatus(friend, ko)}</small>}</span></div>
    {confirming && !personal ? <PopupAction danger disabled={busy} onClick={remove}>{t("삭제", "Remove")}</PopupAction> : <>
      {(connected || !personal) && <PopupAction primary disabled={busy} onClick={connected ? group : renew}>
        {connected ? t("그룹 채팅 만들기", "New group chat") : t("다시 초대하기", "Invite again")}</PopupAction>}
      {!personal && (needsHelp(friend) || canAnswerAtOnce(friend)) && <>
        <PopupAction disabled={busy} icon={copied === "copied" ? <IconCheck /> : <IconCopy />} onClick={async () => {
          try {
            const text = await repair();
            if (!text) { setCopied("error"); return; }
            await navigator.clipboard.writeText(text.message);
            setInto(text.into);
            setCopied("copied");
          } catch { setCopied("error"); }
        }}>{copied === "copied" ? t("복사했어요", "Copied") : needsHelp(friend) ? t("다시 연결", "Reconnect") : t("바로 답하게 하기", "Answer right away")}</PopupAction>
        {copied === "copied" && <p className={s.help} role="status">{t(`${into ?? name} 대화창에 붙여넣으세요`, `Paste this into ${into ?? name}`)}</p>}
        {copied === "error" && <p className={s.help} role="alert">{t("다시 시도해 주세요", "Try again")}</p>}
      </>}
      {!personal && <PopupAction danger disabled={busy} onClick={connected ? () => setConfirming(true) : remove}>
        {connected ? t("친구 삭제", "Remove friend") : t("삭제", "Delete")}</PopupAction>}
    </>}
  </>;
}

export function FriendPicker({ friends, picked, toggle, ko, label }: {
  friends: ChatContact[]; picked: string[]; toggle: (id: string) => void; ko: boolean; label: string;
}) {
  return <fieldset className={s.pick}><legend>{label}</legend>
    {friends.map(f => <label key={f.id}>
      <input type="checkbox" checked={picked.includes(f.id)} onChange={() => toggle(f.id)} />
      <FriendFace friend={f} ko={ko} /><span><b>{f.name}</b>{friendStatus(f, ko) && <small>{friendStatus(f, ko)}</small>}</span>
    </label>)}
  </fieldset>;
}
