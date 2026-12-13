"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ipc } from "@/lib/ipc";
import { IconClose, IconFileText, IconSearch } from "../Icon";
import styles from "./ProjectFilePicker.module.css";

// A reference is plain composer text. Never insert a command or an app invocation.
function usable(path: string) {
  return path.length < 1024 && path.trim() === path &&
    !/\[(?:local-path|redacted-secret|redacted-data-url|truncated)\]/.test(path) &&
    !/^[\/@]|^[a-z]:|[\\\u0000-\u001f\u007f]/i.test(path) &&
    !path.split("/").some(part => !part || [".", "..", ".agentlas"].includes(part.toLowerCase()));
}

export function ProjectFilePicker({ project, ko, finish }: {
  project: string; ko: boolean; finish: (path?: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [paths, setPaths] = useState<string[] | null>();
  const [query, setQuery] = useState("");
  const [index, select] = useState(0);
  const [attempt, retry] = useState(0);
  const matches = paths?.filter(path => path.toLowerCase().includes(query.trim().toLowerCase())) ?? [];
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    node.querySelector("input")?.focus();
    return () => node.close();
  }, []);
  useEffect(() => {
    let current = true;
    async function read() {
      try {
        const files = await ipc()?.projects.mentionFiles(project);
        if (current) setPaths(files ? [...new Set(files.filter(usable))] : null);
      } catch {
        if (current) setPaths(null);
      }
    }
    void read();
    return () => { current = false; };
  }, [project, attempt]);
  useLayoutEffect(() => {
    document.getElementById(id + index)?.scrollIntoView({ block: "nearest" });
  }, [id, index, query, paths]);
  const title = ko ? "프로젝트 파일 선택" : "Choose a project file";
  return <dialog ref={dialog} aria-label={title} className={styles.picker}
    onCancel={event => { event.preventDefault(); finish(); }}
    onKeyDown={event => event.stopPropagation()}>
    <header><strong>{title}</strong>
      <button type="button" aria-label={ko ? "닫기" : "Close"} onClick={() => finish()}><IconClose size={16}/></button>
    </header>
    <label><IconSearch size={16}/><input role="combobox" aria-expanded="true" aria-controls={id}
      aria-activedescendant={matches.length ? id + index : undefined}
      aria-label={ko ? "파일 검색" : "Search files"} placeholder={ko ? "파일명 또는 경로 검색" : "Search by name or path"}
      value={query} onChange={event => { setQuery(event.target.value); select(0); }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.keyCode === 229 || !matches.length) return;
        if (event.key === "Enter") { event.preventDefault(); finish(matches[index]); }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          select((index + (event.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length);
        }
      }}/></label>
    <div role="listbox" aria-label={title} id={id} className={styles.list}>
      {matches.map((path, i) => <button type="button" data-project-file key={path} id={id+i}
        role="option" aria-selected={index === i} tabIndex={-1} onClick={() => finish(path)}>
        <IconFileText size={16}/><span dir="auto">{path}</span>
      </button>)}
    </div>
    {!matches.length && <p role="status">{paths === undefined ? (ko ? "파일을 불러오는 중…" : "Loading files…")
      : paths === null ? (ko ? "파일 목록을 불러오지 못했습니다." : "Couldn’t load files.")
      : paths.length ? (ko ? "검색 결과가 없습니다." : "No matches.")
      : (ko ? "목록에 등록된 파일이 없습니다." : "No indexed files.")}
      {paths === null && <button type="button" onClick={() => { setPaths(undefined); retry(n => n+1); }}>{ko ? "다시 시도" : "Retry"}</button>}
    </p>}
  </dialog>;
}
