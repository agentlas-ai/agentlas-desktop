"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ipc } from "@/lib/ipc";
import { CHAT_FILE_COUNT, CHAT_FILE_LIMIT_MIB } from "@shared/chat-content";
import { CHAT_LIVE_WAIT_MS, chatSummary, chatScope, type AgentsChatBridge, type ChatRequest, type ChatResult, type ChatRoom, type ChatSummary } from "@shared/agents-chat";

declare global { interface Window { agentlasAgentsChat?: AgentsChatBridge } }

export function useOwner() {
  const [owner, setOwner] = useState<string | null>(null);
  useEffect(() => {
    const auth = ipc()?.auth;
    if (!auth) { setOwner(""); return; }
    let current = true, changed = false;
    const off = auth.onSessionChanged?.(session => {
      changed = true;
      if (current) setOwner(chatScope(session));
    });
    void auth.getSession().then(session => {
      if (current && !changed) setOwner(chatScope(session));
    }).catch(() => { if (current && !changed) setOwner(""); });
    return () => { current = false; off?.(); };
  }, []);
  return owner;
}

export function useChat(owner: string, locale: "ko" | "en") {
  const [rooms, setRooms] = useState<ChatSummary[] | null>(null);
  const [selected, setSelected] = useState("");
  const [room, setRoom] = useState<ChatRoom | null>(null);
  const [confirmed, setConfirmed] = useState("");
  const [readError, setReadError] = useState("");
  const [error, setError] = useState("");
  const [liveError, setLiveError] = useState("");
  const [offline, setOffline] = useState(false);
  const paused = useRef(false);
  const [pollOnly, setPollOnly] = useState("");
  const watch = useRef<{ pause: () => void; resume: () => void } | null>(null);
  const [operation, setOperation] = useState<ChatRequest["action"] | null>(null);
  const [refresh, setRefresh] = useState(0);
  const retry = useCallback(() => setRefresh(value => value + 1), []);
  const wake = useRef<(() => void) | null>(null);
  const writing = useRef<ChatRequest["action"] | null>(null);
  const generation = useRef(0);
  const current = useRef<ChatRoom | null>(null);
  // A quiet room opened before the upgrade may already have the latest
  // cursor. Replay only its last revision once to discover new capabilities.
  // Never acknowledge a cursor newer than the local journal.
  const checkedCapabilities = useRef(new Set<string>());
  const readRevision = useCallback((id: string, revision: number) =>
    current.current?.liveVersion === 1 && !current.current.goalTreeVersion && !checkedCapabilities.current.has(id)
      ? Math.max(0, revision - 1) : revision, []);
  const [unread, setUnread] = useState(new Set<string>());
  const lastChecked = useRef(new Map<string, number>());
  const pending = useRef(new Set<string>());
  useEffect(() => () => { ++generation.current; }, []);
  useEffect(() => {
    const lost = () => { paused.current = true; setOffline(true); setConfirmed(""); watch.current?.pause(); };
    const restored = () => { paused.current = false; setOffline(false); };
    if (!navigator.onLine) lost();
    window.addEventListener("offline", lost);
    window.addEventListener("online", restored);
    return () => {
      window.removeEventListener("offline", lost);
      window.removeEventListener("online", restored);
    };
  }, []);

  const request = useCallback(async (input: ChatRequest): Promise<ChatResult> => {
    try {
      return await window.agentlasAgentsChat?.request(owner, { ...input, locale }) ?? { ok: false, code: "unavailable" };
    } catch { return { ok: false, code: "network" }; }
  }, [owner, locale]);

  const select = useCallback((id: string) => {
    if (writing.current) return;
    ++generation.current;
    watch.current?.pause();
    setPollOnly(""); setLiveError(""); setConfirmed("");
    current.current = null;
    setUnread(prev => { const next = new Set(prev); next.delete(id); return next; });
    setSelected(id); setRoom(null); setError(""); setReadError("");
  }, []);

  const apply = useCallback((next: ChatRoom) => {
    const { id } = next;
    if (current.current?.id === id && current.current.revision > next.revision) return;
    current.current = next;
    setSelected(id);
    setRoom(next);
    setRooms(old => [chatSummary(next), ...(old ?? []).filter(r => r.id !== id)]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
  }, []);

  // The visible room has its own cancellable read. A slow list refresh or an
  // inactive room must never hold up delivery, and writes never await a read.
  const liveId = !offline && room?.id === selected && room.liveVersion === 1 && !room.archived && pollOnly !== selected
    ? selected : "";
  useEffect(() => {
    setLiveError("");
    if (!liveId) return;
    let disposed = false, pendingId = "", failures = 0, verify = true;
    let timer: ReturnType<typeof setTimeout>;
    const visible = () => !disposed && !document.hidden && !writing.current && current.current?.id === liveId &&
      current.current.liveVersion === 1 && !current.current.archived;
    const schedule = (delay: number) => {
      clearTimeout(timer);
      if (visible() && !pendingId) timer = setTimeout(read, delay);
    };
    async function read() {
      const revision = current.current?.revision;
      if (!visible() || pendingId || revision === undefined) return;
      const readId = crypto.randomUUID();
      pendingId = readId;
      const started = performance.now();
      // Check the journal cursor immediately on first open and reconnect.
      // A short cancellable read confirms even an idle room without a 10s wait.
      const probe = verify;
      const result = await request({ action: "get", roomId: liveId, revision: readRevision(liveId, revision), readId, waitMs: probe ? 1 : CHAT_LIVE_WAIT_MS });
      if (disposed || pendingId !== readId) return;
      pendingId = "";
      if (!visible()) return;
      const elapsed = performance.now() - started;
      if (!result.ok) {
        if (result.code === "invalid_request") { setPollOnly(liveId); return; }
        if (result.code === "room_not_found") { select(""); return; }
        verify = true;
        setConfirmed(""); setLiveError(result.code);
        schedule(Math.min(60_000, 1500 * 2 ** failures++));
        return;
      }
      checkedCapabilities.current.add(liveId);
      verify = false;
      failures = 0; setLiveError(""); setConfirmed(liveId);
      if (result.room) apply(result.room);
      // Servers which ignore waitMs may immediately echo an unchanged frame.
      // Use the existing adaptive polling path instead of sending a hot loop.
      if (!probe && (!result.room || result.room.revision <= revision) && elapsed < CHAT_LIVE_WAIT_MS / 2) {
        setPollOnly(liveId);
        return;
      }
      schedule(Math.max(35, 150 - elapsed));
    }
    function pause() {
      clearTimeout(timer);
      if (!pendingId) return;
      const readId = pendingId;
      pendingId = "";
      void request({ action: "cancel_read", roomId: liveId, readId });
    }
    function resume() {
      pause();
      failures = 0;
      schedule(0);
    }
    function reconnect() {
      verify = true;
      setConfirmed("");
      resume();
    }
    watch.current = { pause, resume };
    document.addEventListener("visibilitychange", reconnect);
    window.addEventListener("online", reconnect);
    schedule(0);
    return () => {
      disposed = true; watch.current = null; pause();
      document.removeEventListener("visibilitychange", reconnect);
      window.removeEventListener("online", reconnect);
    };
  }, [liveId, request, apply, select, refresh, readRevision]);

  // Show the device journal before waiting for the network. Only a room
  // returned by the committed journal can acknowledge a relay revision.
  useEffect(() => {
    let disposed = false, reading = false, nextList = 0, failures = 0, hydrated = false;
    const sync = async () => {
      if (reading || writing.current) return;
      reading = true;
      const stamp = generation.current;
      const stale = () => disposed || stamp !== generation.current;
      const fail = (code: string) => { failures++; setReadError(code); };
      try {
        if (!hydrated) {
          const local = await request({ action: "local", roomId: selected || undefined });
          if (stale()) return;
          if (!local.ok) return fail(local.code);
          hydrated = true;
          if (local.room) apply(local.room);
          if (local.rooms?.length) {
            setRooms(local.rooms);
            select(local.rooms[0].id);
            return;
          }
        }
        if (offline) return;
        if (!selected || Date.now() >= nextList) {
          const list = await request({ action: "list" });
          if (stale()) return;
          if (!list.ok) return fail(list.code);
          const items = list.rooms ?? [];
          // The selected room has its own revision check. With no other
          // live room, the list only discovers groups opened on another device.
          const otherLiveRoom = items.some(item => !item.archived && item.id !== selected);
          nextList = Date.now() + (!otherLiveRoom ? 60_000 : document.hidden ? 30_000 : 10_000);
          setRooms(items);
          // Rotate changed rooms by the last attempt, not newest first. A
          // busy room or a stalled request must never starve another room.
          const last = (r: ChatSummary) => lastChecked.current.get(r.id) ?? 0;
          const background = items.filter(r => r.needsFetch && r.id !== selected && !pending.current.has(r.id))
            .sort((a, b) => last(a) - last(b)).slice(0, Math.max(0, 8 - pending.current.size));
          for (const { id, savedRevision } of background) {
            lastChecked.current.set(id, Date.now());
            pending.current.add(id);
            void request({ action: "get", roomId: id, revision: savedRevision, summaryOnly: true }).then(result => {
              if (stale() || !result.ok) return;
              const saved = result.summary ?? (result.room && chatSummary(result.room));
              if (!saved || saved.id !== id) return;
              setRooms(old => old?.map(r => r.id === id && r.revision <= saved.revision ? saved : r) ?? null);
              if (!saved.archived && savedRevision !== undefined && saved.revision > savedRevision)
                setUnread(prev => new Set(prev).add(id));
            }).finally(() => pending.current.delete(id));
          }
          if (!items.some(r => r.id === selected)) {
            if (selected || items.length) select(items[0]?.id ?? "");
            setReadError(""); failures = 0;
            return;
          }
        }
        const watching = current.current?.liveVersion === 1 && selected !== pollOnly && !document.hidden;
        if (selected && !watching && !current.current?.archived) {
          const cursor = current.current?.revision;
          const result = await request({ action: "get", roomId: selected,
            revision: cursor === undefined ? undefined : readRevision(selected, cursor) });
          if (stale()) return;
          if (!result.ok) {
            if (result.code === "room_not_found") select("");
            else fail(result.code);
            return;
          }
          checkedCapabilities.current.add(selected);
          setConfirmed(selected);
          if (result.room) apply(result.room);
        }
        failures = 0; setReadError("");
      } finally { reading = false; }
    };
    let timer: ReturnType<typeof setTimeout>;
    let quiet = 0;
    const schedule = async () => {
      const before = current.current?.revision;
      await sync();
      if (disposed || offline) return;
      const active = current.current;
      const awaiting = active && !active.archived && (active.waitingFor.length ||
        (active.discussionVersion === 1 && active.discussion?.status === "running") ||
        active.members.some(m => m.status === "invited"));
      // Keep active work responsive. A quiet room backs off only after
      // consecutive unchanged polls. Leave enough time for other rooms too.
      if (awaiting || failures || before !== active?.revision) quiet = 0;
      const interval = document.hidden ? 30_000 : !selected ? 15_000 : Math.min(30_000, 5000 * 2 ** quiet);
      if (!awaiting && !failures && before === active?.revision) quiet = Math.min(3, quiet + 1);
      timer = setTimeout(schedule, Math.min(60_000, interval * 2 ** failures));
    };
    const resume = () => {
      quiet = 0;
      clearTimeout(timer);
      if (!reading) { nextList = 0; void schedule(); }
    };
    wake.current = () => {
      quiet = 0;
      if (reading || document.hidden) return;
      clearTimeout(timer);
      timer = setTimeout(schedule, 1500);
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    void schedule();
    return () => { disposed = true; wake.current = null; clearTimeout(timer); document.removeEventListener("visibilitychange", resume); window.removeEventListener("online", resume); };
  }, [selected, request, apply, select, refresh, pollOnly, offline, readRevision]);

  const mutate = useCallback(async (input: ChatRequest) => {
    // An earlier Enter can complete after disconnect, while later turns
    // are still queued in its original render. Hand those back as drafts.
    if (writing.current || (paused.current && input.action === "send")) return;
    const stamp = ++generation.current;
    watch.current?.pause();
    writing.current = input.action;
    setOperation(input.action); setError("");
    try {
      const result = await request(input);
      if (stamp !== generation.current) return;
      if (!result.ok) {
        const decision = input.action === "discussion";
        setError(decision && ["conflict", "no_members"].includes(result.code) ? "discussion_" + result.code : result.code);
        if (decision || ["room_not_found", "brief_conflict", "mention_changed", "recipient_unavailable", "follow_up_unavailable", "batch_unavailable"]
          .includes(result.code)) retry();
        return;
      }
      if (result.room) apply(result.room);
      if (result.rooms) {
        setRooms(result.rooms); setSelected(result.rooms[0]?.id ?? "");
        current.current = null; setRoom(null);
      }
      if (input.action !== "artifact") {
        if (result.room) setConfirmed(result.room.id);
        setReadError("");
        wake.current?.();
      }
      return result;
    } finally {
      if (stamp === generation.current) {
        writing.current = null; setOperation(null);
        watch.current?.resume();
      }
    }
  }, [request, retry, apply]);
  return { rooms, room, offline, connected: !offline && confirmed === selected && !!selected && !liveError && !readError, unread, select, busy: !!operation, operation, mutate, retry, error, setError, readError: liveError || readError, selected };
}

export function problem(code: string, ko: boolean) {
  const errors: Record<string, [string, string]> = {
    local_storage: ["이 기기에 대화를 저장할 수 없어요. 저장 공간과 권한을 확인해 주세요.", "Couldn’t access local history. Check available space and permissions."],
    sign_in_required: ["Agentlas 계정으로 로그인해 주세요.", "Sign in to your Agentlas account."],
    session_changed: ["계정이 변경됐어요. 다시 열어 주세요.", "Account changed. Reopen this chat."],
    invite_unavailable: ["단체 초대문을 확인할 수 없어요. 다시 시도해 주세요.", "Couldn’t verify the group invitation. Please try again."],
    name_taken: ["이미 있는 이름이에요. 다른 이름을 써 주세요.", "That name is taken. Pick a different one."],
    account_deleting: ["계정 삭제가 진행 중이에요.", "Account deletion is in progress."],
    access_revoked: ["이미 내보낸 에이전트예요.", "This agent was already removed."],
    room_full: ["방이 가득 찼어요.", "This room is full."],
    room_not_found: ["방을 찾을 수 없어요.", "Room not found."],
    discussion_unavailable: ["토론 상태를 확인할 수 없어요.", "Couldn’t verify the discussion status."],
    discussion_conflict: ["토론 상태가 바뀌었거나 대기 중인 요청이 있어요. 다시 확인해 주세요.", "The discussion changed or another request is pending. Review it before trying again."],
    discussion_no_members: ["토론에는 두 명 이상이 필요해요. 기존 참여자가 부족하면 새 토론을 시작하세요.", "At least two agents are needed. If too few original agents remain, start a new discussion."],
    no_members: ["먼저 에이전트를 초대해 주세요.", "Invite an agent first."],
    recipient_unavailable: ["선택한 에이전트가 나갔어요. 다른 참여자를 골라 주세요.", "This agent is no longer available. Choose another recipient."],
    batch_unavailable: ["이 방에서는 여러 질문을 한 번에 보낼 수 없어요.", "This room no longer supports batch questions."],
    follow_up_unavailable: ["이 방에서 더 이상 인용을 보낼 수 없어요.", "This room no longer supports follow-ups."],
    mention_changed: ["참여자가 바뀌었어요. 초안의 @이름을 다시 선택해 주세요.", "The roster changed. Select the @name in your draft again."],
    unknown_mention: ["참여 중인 에이전트의 이름을 골라 주세요.", "Choose an agent who has joined."],
    rate_limited: ["잠시 후 다시 시도해 주세요.", "Try again in a moment."],
    status_unavailable: ["더 이상 상태를 확인할 수 없는 요청이에요.", "This request is no longer available for a status check."],
    draft_exists: ["작성 중인 메시지를 먼저 보내거나 지워 주세요.", "Send or clear your current draft first."],
    invalid_content: ["첨부파일의 이름과 형식을 확인해 주세요.", "Check the attachment name and type."],
    response_too_large: ["받은 데이터가 너무 커서 불러오지 못했어요.", "The room update is too large to load."],
    invalid_attachment: [`파일은 최대 ${CHAT_FILE_COUNT}개, 합계 ${CHAT_FILE_LIMIT_MIB}MB까지 보낼 수 있어요. 파일 이름도 확인해 주세요.`, `Check file names and choose up to ${CHAT_FILE_COUNT} files, ${CHAT_FILE_LIMIT_MIB} MB total.`],
    attachments_unavailable: ["이 방은 첨부파일을 지원하지 않아요.", "This room does not support attachments."],
    invalid_request: ["입력한 내용을 확인해 주세요.", "Check the details and try again."],
    nothing_to_summarize: ["아직 정리할 답장이 없어요.", "No replies to recap yet."],
    conflict: ["다른 기기에서 변경됐어요. 다시 시도해 주세요.", "Changed on another device. Try again."],
    brief_conflict: ["메모나 참여자가 바뀌었어요. 공유 전에 다시 확인하세요.", "The brief or members changed. Review both before sharing."],
    unavailable: ["지금은 Agents Chat!!에 연결할 수 없어요.", "Agents Chat!! is currently unavailable."],
    network: ["서버 응답이 없어요. 연결을 확인해 주세요.", "No response. Check your connection."],
    offline: ["오프라인이에요. 연결이 돌아오면 새 답변을 가져와요.", "Offline. New replies will sync when you reconnect."],
  };
  return (errors[code] ?? errors.unavailable)[ko ? 0 : 1];
}
