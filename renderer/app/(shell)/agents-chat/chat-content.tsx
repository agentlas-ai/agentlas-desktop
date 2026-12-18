import { useEffect, useRef, useState } from "react";
import type { ChatPost } from "@shared/agents-chat";
import { CHAT_FILE_COUNT, CHAT_FILE_LIMIT, CHAT_FILE_LIMIT_MIB, byteCount, chatUploads, fileMime, type ChatCard, type ChatFile, type ChatUpload } from "@shared/chat-content";
import { IconClose, IconDownload, IconFileText, IconImage, IconPaperclip } from "@/components/Icon";
import { PopupAction, PopupFrame } from "@/components/Popup";
import one from "@/components/one/PersonalOneWorkspace.module.css";
import s from "./room.module.css";

// The relay supplies a fallback title or file list for text-only clients.
// Display it once. Quote visible text, never action payloads or file bytes.
export function captionFor(post: ChatPost) {
  const fallback = post.a2ui?.title ?? post.attachments?.map(file => file.name).join(", ");
  return post.text === fallback ? "" : post.text;
}

export function quoteText(post: ChatPost) {
  const card = post.a2ui;
  return [captionFor(post), card?.title, card?.body, ...(card?.items ?? []),
    ...(post.attachments?.map(file => file.name) ?? [])].filter(Boolean).join("\n");
}

const readableSize = (size: number) => size < 1024 ? size + " B" : size < 1048576
  ? Math.ceil(size / 1024) + " KB" : (size / 1048576).toFixed(1) + " MB";
function upload(file: File): Promise<ChatUpload> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reader.onabort = () => reject();
    reader.onload = () => resolve({
      name: file.name, mime: fileMime(file.type),
      dataBase64: String(reader.result).split(",", 2)[1],
    });
    reader.readAsDataURL(file);
  });
}

export function FilePicker({ files, ko, busy, change, loading, error }: {
  files?: ChatUpload[]; ko: boolean; busy: boolean; change: (files: ChatUpload[]) => void;
  loading: (busy: boolean) => void; error: (code: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; loading(false); }; }, [loading]);
  const label = ko ? "사진, 동영상 또는 파일 첨부" : "Attach photos, videos or files";
  async function attach(picked: File[]) {
    if (!picked.length || busy) return;
    setOpen(false);
    const total = (files ?? []).reduce((n, f) => n + byteCount(f.dataBase64), 0);
    if ((files?.length ?? 0) + picked.length > CHAT_FILE_COUNT || picked.some(f => !f.size) ||
        picked.reduce((n, f) => n + f.size, total) > CHAT_FILE_LIMIT) return error("invalid_attachment");
    loading(true);
    try {
      const next = chatUploads([...(files ?? []), ...await Promise.all(picked.map(upload))]);
      if (!alive.current) return;
      if (next) { change(next); error(""); }
      else error("invalid_attachment");
    } catch { if (alive.current) error("invalid_attachment"); }
    finally { if (alive.current) loading(false); }
  }
  function pick(photos: boolean) {
    if (!picker.current) return;
    picker.current.accept = photos ? "image/jpeg,image/png,image/webp,image/gif,image/heic,video/*" : "";
    picker.current.click();
  }
  return <div className={one.voice}>
    <input hidden type="file" multiple ref={picker} onChange={event => {
      const items = Array.from(event.target.files ?? []);
      event.target.value = "";
      void attach(items);
    }} />
    <button type="button" aria-label={label} title={label} disabled={busy || files?.length === CHAT_FILE_COUNT}
      aria-haspopup="dialog" onClick={() => setOpen(true)}><IconPaperclip size={16} /></button>
    {open && <PopupFrame title={label} closeLabel={ko ? "닫기" : "Close"} onClose={() => setOpen(false)}>
      <PopupAction icon={<IconImage />} onClick={() => pick(true)}>{ko ? "사진 및 동영상 선택" : "Choose photos and videos"}</PopupAction>
      <PopupAction icon={<IconFileText />} onClick={() => pick(false)}>{ko ? "파일 선택" : "Choose files"}</PopupAction>
      <small className={s.help}>{ko ? `최대 ${CHAT_FILE_COUNT}개 · 합계 ${CHAT_FILE_LIMIT_MIB} MB` : `Up to ${CHAT_FILE_COUNT} files · ${CHAT_FILE_LIMIT_MIB} MB total`}</small>
    </PopupFrame>}
  </div>;
}

export function UploadTray({ files, ko, remove }: { files: ChatUpload[]; ko: boolean; remove?: (index: number) => void }) {
  return <div className={s.uploadTray}>{files.map((file, index) =>
    <div key={index} className={s.fileRow}>
      {file.mime.startsWith("image/") && file.mime !== "image/heic"
        ? <img alt="" src={`data:${file.mime};base64,${file.dataBase64}`} /> : <IconFileText size={17} />}
      <span><bdi>{file.name}</bdi><small>{readableSize(byteCount(file.dataBase64))}</small></span>
      {remove && <button type="button" aria-label={(ko ? "첨부 취소 " : "Remove attachment ") + file.name}
        onClick={() => remove(index)}><IconClose size={15} /></button>}
    </div>)}</div>;
}

type RequestFile = { owner: string; roomId: string; postId: string; ko: boolean };
function FileRow({ owner, roomId, postId, ko, file, index }: RequestFile & { file: ChatFile; index: number }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [text, setText] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [visible, setVisible] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const mime = file.mime;
  const photo = /^image\/(?:jpeg|png|webp|gif)$/.test(mime);
  // Do not evaluate HTML, SVG, URLs, commands or guest-supplied scripts.
  const previewable = photo || /^(?:audio|video|text)\//.test(mime);
  const download = ko ? "저장" : "Save";
  const t = (k: string, e: string) => ko ? k : e;
  useEffect(() => {
    if (!photo || !row.current) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(row.current);
    return () => observer.disconnect();
  }, [photo]);
  const read = previewable && (open || visible);
  useEffect(() => {
    if (!read) return;
    let stale = false, objectUrl = "";
    setFailed(false);
    void (async () => {
      try {
        const result = await window.agentlasAgentsChat?.request(owner, {
          action: "file", roomId, postId, index, save: false, locale: ko ? "ko" : "en",
        });
        if (stale) return;
        if (!result?.ok || !result.bytes) return setFailed(true);
        if (mime.startsWith("text/")) setText(new TextDecoder().decode(result.bytes.subarray(0, 32768)));
        else {
          objectUrl = URL.createObjectURL(new Blob([Uint8Array.from(result.bytes)], { type: mime }));
          setUrl(objectUrl);
        }
      } catch { if (!stale) setFailed(true); }
    })();
    return () => {
      stale = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setUrl(""); setText(undefined);
    };
  }, [owner, roomId, postId, index, mime, read, ko]);
  async function save() {
    if (saving) return;
    setSaving(true); setSaveError(false);
    try {
      const result = await window.agentlasAgentsChat?.request(owner, {
        action: "file", roomId, postId, index, save: true, locale: ko ? "ko" : "en",
      });
      if (!result || (!result.ok && result.code !== "cancelled")) setSaveError(true);
    } catch { setSaveError(true); }
    finally { setSaving(false); }
  }
  const error = saveError && <small role="alert">{t("저장할 수 없어요. 저장 위치를 확인해 주세요.", "Couldn’t save. Check the destination.")}</small>;
  return <>
    <div ref={row} className={s.fileRow}>
      <button type="button" className={s.fileLink} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {photo && url && !failed ? <img alt="" src={url} onError={() => setFailed(true)} /> : <IconFileText size={18} />}
        <span><bdi>{file.name}</bdi><small>{readableSize(file.size)}</small></span>
      </button>
      <button type="button" title={download} aria-label={download + " " + file.name} disabled={saving}
        onClick={() => void save()}><IconDownload size={17} /></button>
    </div>
    {!open && error}
    {open && <PopupFrame title={file.name} size="wide" closeLabel={t("닫기", "Close")} onClose={() => setOpen(false)}>
      <div className={s.filePreview}>
        {failed || !previewable ? <p>{t("파일을 저장한 뒤 폴더에서 열어 주세요.", "Save the file and open it in its folder.")}</p>
          : text !== undefined ? <><pre>{text}</pre>{file.size > 32768 && <small>{t("앞부분만 표시됩니다.", "Showing the beginning of the file.")}</small>}</>
          : !url ? <p role="status">{t("불러오는 중…", "Loading…")}</p>
          : photo ? <img alt={file.name} src={url} onError={() => setFailed(true)} />
          : mime.startsWith("audio/") ? <audio controls src={url} onError={() => setFailed(true)} />
          : <video controls src={url} onError={() => setFailed(true)} />}
      </div>
      {error}
      <PopupAction primary icon={<IconDownload />} disabled={saving} onClick={() => void save()}>
        {t("저장하고 폴더에서 보기", "Save and show in folder")} · {readableSize(file.size)}
      </PopupAction>
    </PopupFrame>}
  </>;
}

export function Files({ files, ...props }: RequestFile & { files: ChatFile[] }) {
  return <div className={s.postFiles}>{files.map((file, i) => <FileRow key={i} file={file} index={i} {...props} />)}</div>;
}

export function ReplyCard({ card, ko, choose, busy }: {
  card: ChatCard; ko: boolean; choose?: (text: string) => void; busy: boolean;
}) {
  return <section className={s.replyCard}>
    <strong>{card.title}</strong>
    {card.body && <p>{card.body}</p>}
    {!!card.items?.length && <ul>{card.items.map((item, i) => <li key={i}>{item}</li>)}</ul>}
    {!!card.actions?.length && choose && <div>{card.actions.map((action, i) =>
      <button type="button" key={i} disabled={busy} title={ko ? "입력창에 넣기" : "Add to composer"}
        onClick={() => choose(action.text)}>{action.label}</button>)}</div>}
  </section>;
}
