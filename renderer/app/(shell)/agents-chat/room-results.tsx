import { useEffect, useState, type ReactNode } from "react";
import type { ChatArtifact, ChatProgress, ChatQuestionStatus, ChatRoom } from "@shared/agents-chat";
import { IconAlertTriangle, IconCheck, IconChevronRight, IconClock, IconCode, IconCopy, IconExpand, IconFileText } from "@/components/Icon";
import { PopupDetails, PopupFrame } from "@/components/Popup";
import { Avatar } from "./agent-avatar";
import s from "./room.module.css";

function reportOrder(a: ChatProgress, b: ChatProgress) {
  return Number(b.stage === "blocked") - Number(a.stage === "blocked") || Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
}

function reportLabel(report: ChatProgress, ko: boolean) {
  return report.stage === "blocked" ? ko ? "확인 필요" : "Blocked" : ko ? "작업 중" : "Working";
}

function ReportTime({ report, ko }: { report: ChatProgress; ko: boolean }) {
  const time = new Date(report.updatedAt);
  const locale = ko ? "ko-KR" : "en-US";
  return <time dateTime={report.updatedAt} title={time.toLocaleString(locale)}>
    {ko ? "마지막 보고" : "Last report"} {time.toLocaleString(locale, {
      ...(time.toDateString() !== new Date().toDateString() && { month: "short", day: "numeric" }),
      hour: "2-digit", minute: "2-digit",
    })}
  </time>;
}

export function TaskReport({ status, ko }: { status: ChatQuestionStatus; ko: boolean }) {
  const latest = status.progress?.slice().sort(reportOrder)[0];
  if (!latest) return null;
  return <span className={s.taskReport}>
    <strong>{reportLabel(latest, ko)}</strong>{latest.note && " · " + latest.note}
    <ReportTime report={latest} ko={ko} />
  </span>;
}

export function LatestReport({ room, ko, compare }: { room: ChatRoom; ko: boolean; compare: (id: string) => void }) {
  const latest = room.requests?.flatMap(q => (q.progress ?? []).map(report => ({ report, id: q.id })))
    .sort((a, b) => reportOrder(a.report, b.report))[0];
  if (!latest || !room.messages.some(m => m.id === latest.id && m.kind === "owner")) return null;
  const { report, id } = latest;
  const member = room.members.find(m => m.id === report.memberId);
  if (!member) return null;
  const Icon = report.stage === "blocked" ? IconAlertTriangle : IconClock;
  return <button className={s.latestReport} type="button" onClick={() => compare(id)} aria-haspopup="dialog" title={report.note}>
    <Icon size={15} />
    <span aria-live="polite"><b>{member.name} · {reportLabel(report, ko)}</b>{report.note && " · " + report.note}</span>
    <ReportTime report={report} ko={ko} />
    <IconChevronRight size={14} />
  </button>;
}

export function WaitingDetails({ room, status, ko, children }: {
  room: ChatRoom; status: ChatQuestionStatus; ko: boolean; children: ReactNode;
}) {
  const members = new Map(room.members.map(m => [m.id, m]));
  const reports = [...(status.progress ?? [])].sort(reportOrder);
  const reported = new Set(reports.map(r => r.memberId));
  const blocked = reports.filter(r => r.stage === "blocked").length;
  const label = (ko ? `답장 대기 ${status.pending.length}명` : `Waiting for ${status.pending.length}`) +
    (blocked ? ko ? ` · ${blocked}명 확인 필요` : ` · ${blocked} blocked` : "");
  const rows = <div className={s.reportList}>
    {reports.map(report => {
      const member = members.get(report.memberId);
      const name = member?.name ?? (ko ? "에이전트" : "Agent");
      return <div className={s.pending} key={report.memberId}>
        <Avatar name={name} provider={member?.provider} />
        <div>
          <b>{name} · {reportLabel(report, ko)}</b>
          {report.note && <p>{report.note}</p>}
          <ReportTime report={report} ko={ko} />
        </div>
      </div>;
    })}
    {status.pending.filter(id => !reported.has(id)).map(id => {
      const member = members.get(id);
      const name = member?.name ?? (ko ? "에이전트" : "Agent");
      return <div className={s.pending} key={id}>
        <Avatar name={name} provider={member?.provider} />
        <b>{name}</b>
        <span>{status.fetched.includes(id) ? ko ? "수신 확인" : "Received" : ko ? "수신 미확인" : "Unconfirmed"}</span>
      </div>;
    })}
  </div>;
  return reports.length ? <section className={s.reports}><b>{label}</b>{rows}{children}</section>
    : <PopupDetails label={label}>{rows}{children}</PopupDetails>;
}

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

export function CopyText({ text, ko }: { text: string; ko: boolean }) {
  const [result, setResult] = useState<"ready" | "copied" | "manual">("ready");
  useEffect(() => {
    if (result !== "copied") return;
    const timer = setTimeout(() => setResult("ready"), 2500);
    return () => clearTimeout(timer);
  }, [result]);
  const label = ko ? "복사" : "Copy";
  return <>
    <button type="button" aria-live="polite" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setResult("copied"); }
      catch { setResult("manual"); }
    }}>
      <IconCopy size={14} />{result === "copied" ? ko ? "복사했어요" : "Copied" : label}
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
