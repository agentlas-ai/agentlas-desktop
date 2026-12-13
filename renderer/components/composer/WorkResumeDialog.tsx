"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Chat } from "@shared/types";
import { chatBelongsToOne } from "@shared/chat-surface";
import { ipc } from "@/lib/ipc";
import { OneBottomSheet } from "../one/OneBottomSheet";
import { IconChat, IconChevronRight, IconSearch } from "../Icon";
import { PopupAction } from "../Popup";
import styles from "./WorkResumeDialog.module.css";

function eligible(chat: Chat | null, projectId: string | null, current?: string): chat is Chat {
  return !!chat && !!chat.id?.trim() && chat.id !== current && chat.kind === "user" &&
    chat.projectId === projectId && !chat.archivedAt && !chat.parentChatId &&
    !chat.supervisedByPersonalAgent && !chatBelongsToOne(chat);
}

export function WorkResumeDialog({ ko, projectId, current, onClose, onResume, initialQuery }: {
  initialQuery: string; ko: boolean; projectId: string | null; current?: string;
  onClose: () => void; onResume: (id: string) => void;
}) {
  const [rows, setRows] = useState<Chat[] | null>();
  const [attempt, retry] = useState(0);
  const [query, setQuery] = useState(initialQuery);
  const [index, setIndex] = useState(0);
  const [pending, setPending] = useState(false);
  const active = useRef<HTMLButtonElement>(null);
  const revision = useRef(0);
  useLayoutEffect(() => () => { revision.current++; }, [projectId, current]);
  useEffect(() => {
    let alive = true;
    async function read() {
      const api = ipc();
      if (!api) throw new Error();
      const chats = await (projectId ? api.chats.listByProject(projectId) : api.chats.listRecent(100));
      return chats.filter(c => eligible(c, projectId, current))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }
    read().then(list => { if (alive) setRows(list); }, () => { if (alive) setRows(null); });
    return () => { alive = false; };
  }, [attempt, current, projectId]);

  const title = ko ? "이전 대화 이어가기" : "Resume a chat";
  const search = ko ? "대화 제목 검색" : "Search by title";
  const visible = rows?.filter(c => c.title.toLowerCase().includes(query.trim().toLowerCase()));
  useEffect(() => { active.current?.scrollIntoView({ block: "nearest" }); }, [index, query]);

  async function choose(id: string) {
    if (pending) return;
    const token = ++revision.current;
    setPending(true);
    // A row can move, be archived or disappear while the sheet is open.
    const chat = await Promise.resolve().then(() => ipc()?.chats.get(id)).catch(() => null);
    if (revision.current !== token) return;
    setPending(false);
    if (!chat || chat.id !== id || !eligible(chat, projectId, current)) {
      setRows(null);
      return;
    }
    onClose();
    onResume(id);
  }

  return <OneBottomSheet open size="compact" title={title} ariaLabel={title}
    closeLabel={ko ? "닫기" : "Close"} onClose={onClose}
    footer={rows === null ? <PopupAction onClick={() => {
      setRows(undefined); setIndex(0); retry(n => n + 1);
    }}>{ko ? "다시 시도" : "Try again"}</PopupAction> : undefined}>
    <label className={styles.search}>
      <IconSearch size={17} />
      <input type="search" aria-label={search} placeholder={search} data-popup-autofocus
        readOnly={pending} value={query} onChange={e => { setQuery(e.target.value); setIndex(0); }}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing || !visible?.length || pending) return;
          if (e.key === "Enter") { e.preventDefault(); void choose(visible[index].id); }
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setIndex(i => (i + (e.key === "ArrowDown" ? 1 : -1) + visible.length) % visible.length);
          }
        }} />
    </label>
    {!visible?.length && <p className={styles.note} role="status">{rows === undefined
      ? (ko ? "불러오는 중…" : "Loading…") : rows === null
      ? (ko ? "대화를 열 수 없습니다. 목록을 다시 불러오세요." : "Chat unavailable. Reload the list.")
      : rows.length ? (ko ? "일치하는 대화가 없습니다." : "No matching chats.")
      : (ko ? "이어갈 대화가 없습니다." : "No previous chats.")}</p>}
    {visible?.map((row, i) => <button type="button" key={row.id} className={styles.row}
      ref={i === index ? active : null} data-active={i === index} disabled={pending}
      onClick={() => void choose(row.id)}>
      <IconChat size={18} />
      <span>{row.title.trim() || (ko ? "제목 없는 대화" : "Untitled chat")}</span>
      <time dateTime={row.updatedAt}>{new Date(row.updatedAt).toLocaleDateString(ko ? "ko-KR" : "en-US", { month: "short", day: "numeric" })}</time>
      <IconChevronRight size={15} />
    </button>)}
  </OneBottomSheet>;
}
