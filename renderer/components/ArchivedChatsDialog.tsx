"use client";

import { useEffect, useRef, useState } from "react";
import { homeRowAgentNames, type HomeArchivedRow } from "@shared/home-tree";
import { ipc } from "@/lib/ipc";
import { homeBridge } from "@/lib/home-tree";
import { archivedChatsCopy, archivedRowTitle, matchesArchived } from "@/lib/archived-chats";
import { listFailureText } from "@/lib/workspace-list-copy";
import { OneBottomSheet } from "./one/OneBottomSheet";
import { PopupAction } from "./Popup";
import { IconSearch } from "./Icon";
import styles from "./ArchivedChatsDialog.module.css";

const PAGE = 50;

/**
 * The conversations that were put away, last one first. Bringing one back puts it into its project's list again and opens it. Nothing here deletes.
 */
export function ArchivedChatsDialog({ locale, projectNames, onClose, onRestored }: {
  locale: "ko" | "en"; projectNames: ReadonlyMap<string, string>; onClose: () => void; onRestored: (row: HomeArchivedRow) => void;
}) {
  const copy = archivedChatsCopy(locale);
  const [rows, setRows] = useState<HomeArchivedRow[] | null>();
  const [attempt, retry] = useState(0);
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [pending, setPending] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    let current = true;
    const read = homeBridge()?.archived;
    (read ? read() : Promise.reject(new Error("home_bridge_missing"))).then((list) => { if (current) setRows(list); }, () => { if (current) setRows(null); });
    return () => { current = false; };
  }, [attempt]);

  async function restore(row: HomeArchivedRow) {
    const api = ipc();
    if (!api || pending) return;
    setPending(row.id); setFailure(null);
    try {
      const chat = await api.chats.unarchive(row.id);
      if (!alive.current) return;
      if (!chat || chat.id !== row.id || chat.archivedAt) throw new Error("unarchive_unconfirmed");
      onRestored(row);
    } catch (cause) {
      if (!alive.current) return;
      setPending(null); setFailure(listFailureText(cause, locale));
      retry((n) => n + 1); // it may have come back after all, or be gone: show what is there now
    }
  }

  const found = rows?.filter((row) => matchesArchived(row, query, projectNames.get(row.projectId ?? "") ?? null));
  return <OneBottomSheet open size="compact" title={copy.title} ariaLabel={copy.title} description={copy.description} closeLabel={copy.close} onClose={onClose}
    footer={rows === null ? <PopupAction onClick={() => { setRows(undefined); retry((n) => n + 1); }}>{copy.retry}</PopupAction> : undefined}>
    {rows && rows.length > 7 ? <label className={styles.search}>
      <IconSearch size={17} />
      <input type="search" aria-label={copy.search} placeholder={copy.search} data-popup-autofocus value={query} onChange={(event) => { setQuery(event.target.value); setShown(PAGE); }} />
    </label> : null}
    {failure ? <p className={styles.failure} role="alert">{failure}</p> : null}
    {!found?.length ? <p className={styles.note} role="status">{rows === undefined ? copy.loading : rows === null ? copy.failed : rows.length ? copy.noMatch : copy.empty}</p> : null}
    <ul className={styles.list} data-archived-list="true">
      {found?.slice(0, shown).map((row) => {
        const title = archivedRowTitle(row, homeRowAgentNames(row, locale), locale), project = projectNames.get(row.projectId ?? "");
        return <li key={row.id} className={styles.row} data-archived-id={row.id}>
          <span className={styles.words}>
            <span className={styles.title} title={title}>{title}</span>
            <span className={styles.where}>{[project ?? copy.noProject, copy.archivedOn(row.archivedAt)].join(" · ")}</span>
          </span>
          <button type="button" className={styles.restore} disabled={pending !== null} onClick={() => void restore(row)} aria-label={copy.restoreNamed(title)}>
            {pending === row.id ? copy.restoring : copy.restore}</button>
        </li>;
      })}
    </ul>
    {found && found.length > shown ? <button type="button" className={styles.more} onClick={() => setShown((n) => n + PAGE)}>{copy.more(found.length - shown)}</button> : null}
  </OneBottomSheet>;
}
