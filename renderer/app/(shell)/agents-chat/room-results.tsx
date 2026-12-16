import { useEffect, useState, type ReactNode } from "react";
import type { ChatArtifact } from "@shared/agents-chat";
import { IconCheck, IconCode, IconCopy, IconExpand, IconFileText } from "@/components/Icon";
import { PopupDetails, PopupFrame } from "@/components/Popup";
import s from "./room.module.css";

function Checklist({ text, ko }: { text: string; ko: boolean }) {
  return <ul className={s.checklist}>{text.split(/\r?\n/).filter(line => line.trim()).map((line, index) => {
    const marker = line.match(/^\s*(?:[-*+]\s+)?(?:\[([ xX])\]|([✓☑☐]))\s*/);
    const checked = marker && (marker[1]?.toLowerCase() === "x" || marker[2] === "✓" || marker[2] === "☑");
    return <li key={index}>
      <span role="img" aria-label={checked ? ko ? "완료" : "Checked" : ko ? "미완료" : "Unchecked"}>
        {checked && <IconCheck size={12} />}
      </span>
      <div>{marker ? line.slice(marker[0].length) : line.replace(/^\s*[-*+]\s+/, "")}</div>
    </li>;
  })}</ul>;
}

export function ResultBody({ card, text, ko, preview }: {
  card: ChatArtifact; text: string; ko: boolean; preview?: boolean;
}) {
  const Icon = card.format === "code" ? IconCode : card.format === "checklist" ? IconCheck : IconFileText;
  const format = card.format === "code" ? ko ? "코드" : "Code" : card.format === "checklist" ? ko ? "체크리스트" : "Checklist" : ko ? "문서" : "Document";
  const lines = text.split(/\r?\n/);
  const clipped = preview && (lines.length > 5 || text.length > 340);
  const sample = clipped ? Array.from(lines.slice(0, 5).join("\n")).slice(0, 340).join("") : text;
  return <div className={s.resultBody}>
    <div className={s.resultHeading}>
      <Icon size={17} /><strong>{card.title}</strong><small>{format}</small>
    </div>
    {card.format === "code" ? <pre dir="auto"><code>{sample}</code></pre>
      : card.format === "checklist" ? <Checklist text={sample} ko={ko} />
      : <p className={s.message} dir="auto">{sample}</p>}
    {clipped && <span aria-hidden="true">…</span>}
    {!preview && card.format === "checklist" && <PopupDetails label={ko ? "원문" : "Original text"}>
      <p className={s.message}>{text}</p>
    </PopupDetails>}
  </div>;
}

export function MissingReferences({ codes, ko }: { codes?: string[]; ko: boolean }) {
  if (!codes?.length) return null;
  const list = codes.join(", ");
  const particle = /[013678]$/.test(list) ? "이" : "가";
  return <small className={s.missingReferences}>
    {!ko ? `Not in this reply · ${list}` : codes.length === 1
      ? `질문에 있던 ${list}${particle} 답변에 없어요`
      : `질문에 있던 다음 코드가 답변에 없어요 · ${list}`}
  </small>;
}

export function CopyText({ text, ko, compact }: { text: string; ko: boolean; compact?: boolean }) {
  const [result, setResult] = useState<"ready" | "copied" | "manual">("ready");
  useEffect(() => {
    if (result !== "copied") return;
    const timer = setTimeout(() => setResult("ready"), 2500);
    return () => clearTimeout(timer);
  }, [result]);
  const label = ko ? "복사" : "Copy";
  const caption = result === "copied" ? ko ? "복사했어요" : "Copied" : label;
  return <>
    <button type="button" aria-live="polite" className={compact ? s.messageCopy : undefined} aria-label={caption} title={caption} onClick={async () => {
      try { await navigator.clipboard.writeText(text); setResult("copied"); }
      catch { setResult("manual"); }
    }}>
      {result === "copied" ? <IconCheck size={14} /> : <IconCopy size={14} />}{!compact && caption}
    </button>
    {result === "manual" && <PopupFrame title={label} closeLabel={ko ? "닫기" : "Close"} onClose={() => setResult("ready")}>
      <p className={s.help} role="alert">{ko ? "아래 원문을 직접 복사하세요." : "Select and copy the original text below."}</p>
      <textarea readOnly autoFocus aria-label={ko ? "원문" : "Original text"} className={s.ticket} value={text} onFocus={e => e.currentTarget.select()} />
    </PopupFrame>}
  </>;
}

export function ResultCard({ card, text, ko, children }: {
  card: ChatArtifact; text: string; ko: boolean; children: (close?: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return <div className={s.resultCard}>
    <ResultBody card={card} text={text} ko={ko} preview />
    <div className={s.resultActions}>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}><IconExpand size={14} />{ko ? "열기" : "Open"}</button>
      <CopyText text={text} ko={ko} />{children()}
    </div>
    {open && <PopupFrame title={ko ? "결과 보기" : "View result"} size="wide" closeLabel={ko ? "닫기" : "Close"} onClose={() => setOpen(false)}>
      <ResultBody card={card} text={text} ko={ko} />
      <div className={s.resultActions}><CopyText text={text} ko={ko} />{children(() => setOpen(false))}</div>
    </PopupFrame>}
  </div>;
}
