"use client";

import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import type { InvocationRunReceipt } from "@shared/types";
import {
  IconAlertTriangle,
  IconRefresh,
  IconBrain,
  IconCamera,
  IconPanelRight,
  IconCheck,
  IconChevronDown,
  IconCode,
  IconEdit,
  IconNetwork,
  IconSearch,
  IconSparkles,
  IconToolchain,
} from "@/components/Icon";
import type { OneActivityState } from "@/lib/one-activity";
import type { OneThreadRunBlock } from "@/lib/one-thread-work";
import { ScreenActivity } from "./ScreenActivity";
import { ToolObservation } from "../ToolObservation";
import { toolObservationAction } from "@/lib/tool-observation";
import { toolchainSourcesOf, type ToolchainSourceRef } from "@/lib/toolchain-source";
import { navigate } from "@/lib/navigation";
import {
  CONNECTED_TOOL_LABEL,
  buildOneWorkPresentation,
  exploreEntryLabel,
  terminalFailureCopy,
  cellVerb,
  cellObject,
  groupOneWorkerWork,
  isOneOrchestratorGroup,
  isQuietHostNote,
  workSummaryLabel,
  runWasRefused,
  recoveredFailedCellIds,
  workerModelLabel,
  type OneWorkerWorkGroup,
  formatWorkElapsed,
  type OneWorkCell,
  type OneWorkPresentation,
} from "@/lib/one-turn-work";
import type { InvocationPlanEntry } from "@shared/invocation-plan";
import styles from "./OneTurnWork.module.css";
import { BoundImageArtifacts } from "../workspace/BoundImageArtifacts";
import { toolFailureCopy } from "@shared/tool-failure";
import { invocationHostStopCopy, OWNER_STOP_CAUSE, runStopCopy } from "@shared/invocation-host-stop";
import { shellExecutionOutcome } from "@/lib/shell-execution-outcome";
import { toolInvocationOriginLabel, type ToolInvocationOrigin } from "@shared/tool-invocation-origin";

/**
 * One assistant turn's process, folded to one line by default (Claude Code / Codex):
 *
 *   running →  ✓ 파일 구조 확인                 (only when the runtime keeps its own plan)
 *              ◌ 테스트 실행
 *              ○ 결과 정리
 *              • <what it is doing now, one line, shimmering>   1분 52초  ›
 *                  탐색함  README.md            (open: the rows nest under that line)
 *   settled →  ✓ 명령 2개 실행함   27초  ›      (collapsed; click to open plan + rows)
 *
 * Every row is what the runtime actually did (typed protocol → ledger), never
 * a hard-coded status sentence. The line says the active plan step, else what
 * is running, else the latest step; failures and owner waits stay outside the fold.
 */

function useElapsed(startedAt: number | null, active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active || startedAt == null) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [active, startedAt]);
  return startedAt == null ? 0 : Math.max(0, now - startedAt);
}

/** Bold-only markdown for thought bodies: `**x**` → <strong>, lines → <br>. */
function ThoughtBody({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);
  return (
    <div className={styles.thoughtBody}>
      {lines.map((line, index) => {
        const trimmed = line.trim();
        if (!trimmed) return <span key={index} className={styles.thoughtGap} />;
        const parts = trimmed.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
        return (
          <p key={index}>
            {parts.map((part, partIndex) => (
              part.startsWith("**") && part.endsWith("**")
                ? <strong key={partIndex}>{part.slice(2, -2)}</strong>
                : <Fragment key={partIndex}>{part}</Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}

/** A monospace block with its copy button, the pair Claude draws for a command and for its output. */
function CodeBlock({ text, prefix = "", locale, kind }: { text: string; prefix?: string; locale: "ko" | "en"; kind: "command" | "output" }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    }).catch(() => undefined);
  };
  const label = copied ? (locale === "ko" ? "복사됨" : "Copied") : (locale === "ko" ? "복사" : "Copy");
  return (
    <div className={styles.codeBlock} data-kind={kind}>
      <pre className={styles.codeText}>{prefix}{text}</pre>
      <button type="button" className={styles.copyButton} onClick={copy} aria-label={label} title={label}>
        {copied
          ? <IconCheck size={14} strokeWidth={1.8} />
          : (
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="5.4" y="5.4" width="8" height="8" rx="1.8" /><path d="M10.6 5.2V4.2a1.8 1.8 0 0 0-1.8-1.8H4.2a1.8 1.8 0 0 0-1.8 1.8v4.6a1.8 1.8 0 0 0 1.8 1.8h1" />
            </svg>
          )}
      </button>
    </div>
  );
}

function ExpandableRow({
  initiallyOpen = false,
  cell,
  head,
  children,
  locale,
}: {
  initiallyOpen?: boolean;
  cell: OneWorkCell;
  head: ReactNode;
  children?: ReactNode;
  locale: "ko" | "en";
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const expandable = Boolean(children);
  const running = cell.status === "running";
  return (
    <div className={styles.row} data-kind={cell.kind} data-status={cell.status} data-open={open ? "true" : "false"}>
      <button
        type="button"
        className={styles.rowHead}
        onClick={expandable ? () => setOpen((current) => !current) : undefined}
        aria-expanded={expandable ? open : undefined}
        disabled={!expandable}
        title={expandable ? (locale === "ko" ? "자세히" : "Details") : undefined}
      >
        {/* Claude's rows carry no leading icon: the label, then its chevron. Only a failure keeps its mark. */}
        {cell.status === "failed" && (
          <span className={styles.rowMark} data-status={cell.status} aria-hidden="true">
            <CellIcon cell={cell} />
          </span>
        )}
        <span className={running ? `${styles.rowText} ${styles.shimmer}` : styles.rowText}>
          {/* 단톡 실행에서는 이 행을 누가 했는지가 곧 내용이다 (G-4). */}
          {cell.agent && <span className={styles.muted} data-cell-agent="true">{cell.agent} ·</span>}
          {head}
        </span>
        {expandable && <span className={styles.rowChevron} aria-hidden="true"><IconChevronDown size={12} /></span>}
      </button>
      {expandable && open && <div className={styles.rowBody}>{children}</div>}
    </div>
  );
}

function CellIcon({ cell }: { cell: OneWorkCell }) {
  const props = { size: 13, strokeWidth: 1.7 };
  if (cell.kind === "notice" && (cell.activityCode === "recovery_retry" || cell.activityCode === "goal_pass_retry")) return <IconRefresh {...props} />;
  if (cell.status === "failed") return <IconAlertTriangle {...props} />;
  if (cell.status === "completed" && (cell.kind === "answer" || cell.kind === "notice")) return <IconCheck {...props} />;
  switch (cell.kind) {
    case "thought":
      return <IconBrain {...props} />;
    case "explore":
    case "web_search":
    case "fetch":
      return <IconSearch {...props} />;
    case "run":
      return <IconCode {...props} />;
    case "call": {
      const icon = toolObservationAction(cell.toolName ?? cell.label, cell.label, cell.args, "en").icon;
      if (icon === "camera") return <IconCamera {...props} />;
      if (icon === "screen") return <IconPanelRight {...props} />;
      if (icon === "search") return <IconSearch {...props} />;
      if (icon === "browser") return <IconNetwork {...props} />;
      return <IconCode {...props} />;
    }
    case "edit":
      return <IconEdit {...props} />;
    case "agent":
      return <IconNetwork {...props} />;
    default:
      return <IconSparkles {...props} />;
  }
}

/**
 * Source chip: this answer ran (or published) a Toolchain. Built only from the
 * host's typed receipts (lib/toolchain-source), and it opens that Toolchain in
 * Work › Environment › Toolchains.
 */
function ToolchainSourceChip({ source, locale }: { source: ToolchainSourceRef; locale: "ko" | "en" }) {
  const ko = locale === "ko";
  const label = source.kind === "run"
    ? (ko ? "툴체인 사용" : "Used toolchain")
    : source.state === "callable"
      ? (ko ? "툴체인으로 등록" : "Published as toolchain")
      : (ko ? "툴체인 시험 미통과" : "Toolchain test not passed");
  return (
    <button
      type="button"
      className={styles.toolchainSource}
      data-toolchain-source={source.kind}
      data-toolchain-state={source.state ?? undefined}
      data-toolchain-id={source.toolchainId}
      data-toolchain-version={source.version ?? undefined}
      title={ko ? "툴체인 화면에서 열기" : "Open in Toolchains"}
      onClick={() => navigate(`/library/toolchains?asset=${encodeURIComponent(source.toolchainId)}${source.version ? `&version=${source.version}` : ""}`)}
    >
      <IconToolchain size={11} />
      <span>{label}{source.name ? ` · ${source.name}` : ""}{source.version ? ` · v${source.version}` : ""}</span>
    </button>
  );
}

function ToolOriginBadge({ origin, locale }: { origin: ToolInvocationOrigin; locale: "ko" | "en" }) {
  const label = toolInvocationOriginLabel(origin, locale);
  const icon = origin.kind === "cli" ? <IconCode size={11} />
    : origin.kind === "agentlas-plugin" || origin.kind === "agentlas" ? <IconSparkles size={11} />
      : origin.kind === "mcp" ? <IconNetwork size={11} />
        : <IconAlertTriangle size={11} />;
  return <span className={styles.toolOrigin} title={label} aria-label={label} data-tool-origin={origin.kind}>{icon}</span>;
}

function cellOriginBadge(cell: OneWorkCell, locale: "ko" | "en") {
  return cell.origin ? <ToolOriginBadge origin={cell.origin} locale={locale} /> : null;
}

function statusSuffix(cell: OneWorkCell, locale: "ko" | "en"): ReactNode {
  if ((cell.kind === "call" || cell.kind === "run") && cell.failureCode) {
    const copy = toolFailureCopy(cell.failureCode, locale);
    if (copy) {
      const tone = cell.failureCode === "tool_failed"
        ? styles.failed
        : cell.failureCode === "cancelled"
          ? styles.muted
          : styles.attention;
      return <span className={tone} data-failure-code={cell.failureCode}>{copy}</span>;
    }
  }
  if (cell.status === "failed" || (cell.kind === "run" && cell.exitCode != null && cell.exitCode !== 0)) {
    return <span className={styles.failed}>{locale === "ko" ? "실패" : "Failed"}</span>;
  }
  if (cell.status === "cancelled") return <span className={styles.muted}>{locale === "ko" ? "취소됨" : "cancelled"}</span>;
  return null;
}

function normalizeLiveLabel(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLocaleLowerCase();
}

/** Keep long shell/heredoc bodies in the expandable receipt, not the row head. */
function compactShellLabel(locale: "ko" | "en"): string {
  return locale === "ko" ? "셸 명령" : "Shell command";
}

function liveThoughtLabel(cell: OneWorkCell, locale: "ko" | "en"): string {
  if (cell.kind !== "thought") return "";
  return cell.headline ?? (cell.status === "running" ? cellVerb(cell, locale) : "");
}

function ShellResultFooter({ cell, locale }: {
  cell: Extract<OneWorkCell, { kind: "run" }>;
  locale: "ko" | "en";
}) {
  if (runWasRefused(cell)) {
    return <span className={styles.muted} data-shell-outcome="not-run">{locale === "ko" ? "실행 안 함 · 승인되지 않음" : "Not run · not approved"}</span>;
  }
  const outcome = shellExecutionOutcome(cell);
  if (outcome === "failed") {
    return (
      <span className={styles.failed} data-shell-outcome="failed">
        {cell.exitCode != null ? `exit ${cell.exitCode} · ` : ""}{locale === "ko" ? "실패" : "Failed"}
      </span>
    );
  }
  if (outcome === "succeeded") {
    return <span data-shell-outcome="succeeded"><IconCheck size={11} />{locale === "ko" ? "exit 0 · 성공" : "exit 0 · Success"}</span>;
  }
  if (outcome === "cancelled") {
    return <span className={styles.muted} data-shell-outcome="cancelled">{locale === "ko" ? "취소됨" : "Cancelled"}</span>;
  }
  return <span className={styles.muted} data-shell-outcome="response">{locale === "ko" ? "실행 응답" : "Command response"}</span>;
}

// Split only after disclosure. Keep very large request patches as a single text node.
function EditPreview({text, returned, ko}: {text: string; returned: boolean; ko: boolean}) {
  const label = returned ? (ko ? "도구가 보고한 변경 내역" : "Tool-reported changes")
    : (ko ? "요청한 변경 내용" : "Requested changes");
  const lines = useMemo(() => text.length <= 64_000 ? text.split("\n") : null, [text]);
  // Only observed, single-file diffs have already passed the matching path check.
  const [full, setFull] = useState(false);
  const firstHunk = returned && lines ? lines.findIndex(line => line.startsWith("@@ ")) : -1;
  const compact = firstHunk > 0 && !full;
  const visible = compact ? lines?.slice(firstHunk) : lines;
  return <section className={styles.review} aria-label={label}>
    <div className={styles.reviewTitle}>
      <strong>{label}</strong>
      {firstHunk > 0 && <button type="button" aria-expanded={full} onClick={() => setFull(value => !value)}>
        {ko ? (full ? "간략히" : "원문") : (full ? "Compact" : "Full diff")}
      </button>}
    </div>
    <pre tabIndex={0}>{full ? text : visible && visible.length <= 2000 ? visible.map((line, index) =>
      <span key={index} data-line={line.startsWith("@@ ") ? "hunk"
        : !compact && (line.startsWith("+++ ") || line.startsWith("--- ")) ? "header"
        : line.startsWith("+") ? "added" : line.startsWith("-") ? "removed" : undefined}>
        {line}{index < visible.length - 1 ? "\n" : ""}
      </span>) : text}</pre>
  </section>;
}

function WorkRow({ cell, locale, showEdit = false }: { cell: OneWorkCell; locale: "ko" | "en"; showEdit?: boolean }) {
  const ko = locale === "ko";
  const verb = cellVerb(cell, locale);
  switch (cell.kind) {
    case "thought": {
      // Codex draws the model's own summary headline as the row ("Planning
      // applypatch creation"); the span length is secondary. Only a thought
      // with no text falls back to "Thought for Ns".
      const seconds = cell.durationMs != null && cell.durationMs >= 1_000 ? formatWorkElapsed(cell.durationMs, locale) : null;
      const label = cell.headline
        ?? (cell.status === "running"
          ? verb
          : seconds
            ? (ko ? `${seconds} 동안 생각함` : `Thought for ${seconds}`)
            : verb);
      const bodyIsMoreThanHeadline = Boolean(cell.body && cell.headline && cell.body.replace(/[*_`#\s]/g, "") !== cell.headline.replace(/[*_`#\s]/g, "").replace(/…$/, ""));
      return (
        <ExpandableRow
          cell={cell}
          locale={locale}
          head={(
            <>
              <span className={styles.thoughtLabel}>{label}</span>
              {cell.headline && seconds && <span className={styles.muted}>{ko ? `${seconds} 생각` : `thought ${seconds}`}</span>}
            </>
          )}
        >
          {cell.body && (bodyIsMoreThanHeadline || !cell.headline) ? <ThoughtBody text={cell.body} /> : undefined}
        </ExpandableRow>
      );
    }
    case "explore":
      // Codex: "Explored" then its Read/List/Search lines, always visible.
      return (
        <ExpandableRow
          cell={cell}
          locale={locale}
          head={(
            <span className={styles.exploreHead}>
              <span>
                <strong>{verb}</strong>
                {statusSuffix(cell, locale)}
              </span>
              <span className={styles.exploreList}>
                {cell.entries.map((entry, index) => (
                  <span key={`${entry.op}:${index}`} className={styles.exploreLine}>
                    <span className={styles.exploreOp} data-status={entry.status}>
                      {exploreEntryLabel(entry, locale)}
                    </span>
                    <span className={styles.exploreTarget}>{entry.label}</span>
                    {entry.origin && <ToolOriginBadge origin={entry.origin} locale={locale} />}
                    {entry.failure && <span className={styles.exploreFailure} data-explore-failure="true">{entry.failure}</span>}
                  </span>
                ))}
              </span>
            </span>
          )}
        />
      );
    case "run":
      return (
        <ExpandableRow
          cell={cell}
          locale={locale}
          head={(
            <>
              <strong>{verb}</strong>
              <span className={styles.object}>{cell.summary ?? compactShellLabel(locale)}</span>
              {cellOriginBadge(cell, locale)}
              {statusSuffix(cell, locale)}
              {cell.exitCode != null && cell.exitCode !== 0 && <span className={styles.muted}>exit {cell.exitCode}</span>}
            </>
          )}
        >
          {(cell.command || cell.output) ? (
            <div className={styles.commandPanel} data-status={cell.status}>
              {/* Claude: the command is one monospace block (`$ command`) and its output a second one, each with its own copy button. */}
              {cell.command && <CodeBlock text={cell.command} prefix="$ " locale={locale} kind="command" />}
              {cell.output && <CodeBlock text={cell.output} locale={locale} kind="output" />}
              {(runWasRefused(cell) || shellExecutionOutcome(cell) === "failed" || shellExecutionOutcome(cell) === "cancelled") && (
                <div className={styles.commandPanelFooter}>
                  <ShellResultFooter cell={cell} locale={locale} />
                </div>
              )}
            </div>
          ) : undefined}
        </ExpandableRow>
      );
    case "edit":
      return (
        <ExpandableRow
          initiallyOpen={showEdit && !!cell.diff}
          cell={cell}
          locale={locale}
          head={(
            <>
              <strong>{verb}</strong>
              <span className={styles.files}>
                {cell.files.map((file, index) => (
                  <span key={`${file.path}:${index}`} className={styles.file}>
                    <code>{file.path}</code>
                    {(file.added !== undefined || file.removed !== undefined) && (
                      <span className={styles.diffStat}>
                        {file.added !== undefined && <em className={styles.added}>+{file.added}</em>}
                        {file.removed !== undefined && <em className={styles.removed}>−{file.removed}</em>}
                      </span>
                    )}
                  </span>
                ))}
              </span>
              {cellOriginBadge(cell, locale)}
              {statusSuffix(cell, locale)}
            </>
          )}
        >
          {cell.diff ? <EditPreview text={cell.diff} returned={cell.diffSource === "result"} ko={ko} /> : undefined}
        </ExpandableRow>
      );
    case "web_search":
      return (
        <ExpandableRow cell={cell} locale={locale} head={<><strong>{verb}</strong><span className={styles.object}>{cell.query}</span>{cellOriginBadge(cell, locale)}{statusSuffix(cell, locale)}</>} />
      );
    case "fetch":
      return (
        <ExpandableRow
          cell={cell}
          locale={locale}
          head={(
            <>
              <strong>{verb}</strong>
              <span className={styles.object}>{cell.url}</span>
              {cellOriginBadge(cell, locale)}
              {cell.statusCode !== undefined && <span className={styles.muted}>{cell.statusCode}</span>}
              {statusSuffix(cell, locale)}
            </>
          )}
        />
      );
    case "call": {
      const fallbackLabel = cell.label === CONNECTED_TOOL_LABEL
        ? (ko ? "연결된 도구 사용" : "Use connected tool") : cell.label;
      const action = toolObservationAction(cell.toolName ?? cell.label, fallbackLabel, cell.args, locale);
      return <ExpandableRow cell={cell} locale={locale}
        head={<><strong>{action.label}</strong>{action.target && <span className={styles.object}>{action.target}</span>}{cellOriginBadge(cell, locale)}{statusSuffix(cell, locale)}</>}>
        {(cell.callId || cell.detail || cell.args || cell.result) ? <ToolObservation toolName={cell.toolName ?? cell.label}
          callId={cell.callId} detail={cell.detail} args={cell.args} result={cell.result} locale={locale} /> : undefined}
      </ExpandableRow>;
    }
    case "agent":
      return (
        <ExpandableRow
          cell={cell}
          locale={locale}
          head={(
            <>
              <strong>{verb}</strong>
              <span className={styles.object}>{cell.role ? `${cell.name} · ${cell.role}` : cell.name}</span>
              {statusSuffix(cell, locale)}
            </>
          )}
        />
      );
    case "answer":
      return (
        <ExpandableRow
          cell={cell}
          locale={locale}
          head={(
            <>
              <strong>{verb}</strong>
              {cell.chars != null && cell.status !== "running" && (
                <span className={styles.muted}>{ko ? `${cell.chars.toLocaleString()}자` : `${cell.chars.toLocaleString()} chars`}</span>
              )}
            </>
          )}
        />
      );
    case "notice":
      return (
        <ExpandableRow
          cell={cell}
          locale={locale}
          head={<span className={styles.notice} data-level={cell.level}>{cell.message}</span>}
        >
          {cell.details ? <pre className={styles.output}>{cell.details}</pre> : undefined}
        </ExpandableRow>
      );
    default:
      return null;
  }
}

/** A host status chat line (effect check, wait, cycle) folded into its run's block by its durable marker. */
export interface OneTurnHostNote {
  id: string;
  /** Short status from the marker ("확인 중", "반영 안 됨 → 이어감", "예약 안 함"). */
  label: string;
  /** The sentence as stored. */
  text: string;
}

/**
 * The turn's host notes (app info, not owner decisions) as one quiet line.
 * Opening it shows every original row — display only, nothing is dropped.
 */
function HostNotesRow({ cells, notes = [], locale }: {
  cells: Extract<OneWorkCell, { kind: "notice" }>[];
  notes?: OneTurnHostNote[];
  locale: "ko" | "en";
}) {
  const [open, setOpen] = useState(false);
  const count = cells.length + notes.length;
  const statuses = [...new Set(notes.map((note) => note.label).filter(Boolean))];
  const label = `${locale === "ko" ? `실행 안내 ${count}건` : `${count} run ${count === 1 ? "note" : "notes"}`}${statuses.length ? ` · ${statuses.join(" · ")}` : ""}`;
  return (
    <div className={styles.row} data-kind="host-notes" data-status="completed" data-open={open ? "true" : "false"}
      data-one-host-notes="true" data-count={count}>
      <button type="button" className={styles.rowHead} onClick={() => setOpen((current) => !current)} aria-expanded={open}
        title={locale === "ko" ? "자세히" : "Details"}>
        <span className={styles.rowMark} data-status="completed" aria-hidden="true"><IconCheck size={13} strokeWidth={1.7} /></span>
        <span className={`${styles.rowText} ${styles.muted}`}>{label}</span>
        <span className={styles.rowChevron} aria-hidden="true"><IconChevronDown size={12} /></span>
      </button>
      {open && <div className={styles.rowBody}>
        {cells.map((cell) => <WorkRow key={cell.id} cell={{ ...cell, agent: undefined }} locale={locale} />)}
        {notes.map((note) => (
          <div key={note.id} className={styles.row} data-kind="notice" data-status="completed" data-host-status-note="true">
            <span className={styles.rowHead}>
              <span className={styles.rowMark} data-status="completed" aria-hidden="true"><IconCheck size={13} strokeWidth={1.7} /></span>
              <span className={styles.rowText}><span className={styles.notice} data-level="info">{note.label ? `${note.label} · ` : ""}{note.text}</span></span>
            </span>
          </div>
        ))}
      </div>}
    </div>
  );
}

/** One invocation's exact node identity; an avatar is a fallback, not a provider logo. */
function WorkerWorkCard({ group, active, locale, onInspectWorker }: {
  group: OneWorkerWorkGroup;
  active: boolean;
  locale: "ko" | "en";
  onInspectWorker?: (group: OneWorkerWorkGroup) => void;
}) {
  const ko = locale === "ko";
  const [open, setOpen] = useState(false);
  const name = group.name || (ko ? "이름 없는 작업자" : "Unnamed worker");
  const lifecycle = group.lifecycle;
  const terminal = lifecycle?.terminalObserved ? lifecycle.status : undefined;
  const latest = group.latest;
  const recovery = latest.kind === "notice" && (latest.activityCode === "recovery_retry" || latest.activityCode === "goal_pass_retry");
  const status = recovery && active ? "recovering" : terminal === "failed" ? "failed" : terminal === "cancelled" ? "cancelled"
    : terminal === "completed" ? "ended" : active && (lifecycle?.status === "running" || latest.status === "running") ? "running" : "recorded";
  const stateLabel = status === "recovering" ? (ko ? "복구 재시도" : "Recovery retry")
    : status === "ended" ? (ko ? "이번 실행 종료" : "Run ended")
    : status === "failed" ? (ko ? "실행 실패" : "Run failed")
    : status === "cancelled" ? runStopCopy(OWNER_STOP_CAUSE, ko ? "ko" : "en").short
    : recovery ? (ko ? "복구 재시도" : "Recovery retry")
    : status === "running" ? (ko ? "실행 중" : "Running") : (ko ? "활동 기록" : "Recorded activity");
  const stage = latest.kind === "notice" ? latest.message : latest.kind === "thought" ? latest.headline || cellVerb(latest, locale) : cellVerb(latest, locale);
  const target = latest.kind === "agent" ? "" : cellObject(latest);
  const phase = lifecycle?.phase === "plan" ? (ko ? "계획" : "Planning")
    : lifecycle?.phase === "delegate" ? (ko ? "위임" : "Delegated")
    : lifecycle?.phase === "synthesize" ? (ko ? "종합" : "Synthesis") : lifecycle?.role;
  // Color distinguishes identities only; it is not a provider logo or status.
  const tone = Array.from(group.agentId).reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 0) % 5;
  const terminalOrRecovery = terminal != null || recovery;
  const update = terminalOrRecovery ? stateLabel : latest.kind === "agent" ? `${phase ? `${phase} · ` : ""}${stateLabel}` : `${stage}${target ? ` · ${target}` : ""}`;
  const modelLabel = workerModelLabel(group, active, locale);
  const title = [name, modelLabel, phase, stateLabel, stage, target].filter(Boolean).join(" · ");
  const content = <>
    <span className={styles.workerAvatar} data-tone={tone} aria-hidden="true">{Array.from(name.trim())[0]?.toLocaleUpperCase() || "?"}</span>
    <strong className={styles.workerName}>{name}</strong>
    <span className={styles.workerStep} data-step-kind={latest.kind} data-status={status}>
      <span aria-hidden="true"><CellIcon cell={latest} /></span>
      <span>{update}</span>
    </span>
    <span className={styles.workerModel} data-worker-model="true">{modelLabel}</span>
    <span className={styles.workerChevron} aria-hidden="true"><IconChevronDown size={12} /></span>
  </>;
  if (onInspectWorker) return (
    <button type="button" className={styles.workerSummary} data-worker-id={group.agentId} data-worker-state={status}
      data-worker-panel="true" title={title} aria-label={`${name}: ${update}${modelLabel ? ` · ${modelLabel}` : ""} · ${ko ? "작업자 상세 열기" : "Open worker details"}`}
      onClick={() => onInspectWorker(group)}>{content}</button>
  );
  return (
    <details className={styles.workerCard} data-worker-id={group.agentId} data-worker-state={status} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className={styles.workerSummary} title={title}>{content}</summary>
      {open && <OneWorkerWorkDetails group={group} locale={locale} />}
    </details>
  );
}

/** Same typed tool records for the right panel and the inline disclosure. */
export function OneWorkerWorkDetails({ group, locale }: { group: OneWorkerWorkGroup; locale: "ko" | "en" }) {
  return <div className={styles.workerRows}>
    {group.cells.map((cell) => <WorkRow key={cell.id} cell={{ ...cell, agent: undefined }} locale={locale} />)}
  </div>;
}

/** Claude's plan marks: a filled check for done, a circle holding three dots for the step in progress, a dashed circle for pending. */
function PlanMark({ status, live }: { status: InvocationPlanEntry["status"]; live: boolean }) {
  if (status === "completed") {
    return (
      <svg className={styles.planMark} data-status="completed" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="7" fill="currentColor" />
        <path d="M4.9 8.2l2.1 2.1 4.1-4.3" fill="none" stroke="var(--paper)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (status === "in_progress") {
    return (
      <svg className={styles.planMark} data-status="in_progress" data-live={live ? "true" : undefined} width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" strokeWidth="1.3" />
        <circle cx="5" cy="8" r="0.95" fill="currentColor" /><circle cx="8" cy="8" r="0.95" fill="currentColor" /><circle cx="11" cy="8" r="0.95" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg className={styles.planMark} data-status="pending" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" strokeWidth="1.2" strokeDasharray="2.1 1.9" />
    </svg>
  );
}

/**
 * The runtime's own checklist as Claude draws it: one bordered card, a small title, one row per step (filled check done,
 * three-dot circle in progress, dashed circle pending). Drawn only from a typed plan event; a settled run keeps its last state.
 */
function PlanChecklist({ entries, active, locale }: {
  entries: readonly InvocationPlanEntry[];
  active: boolean;
  locale: "ko" | "en";
}) {
  const ko = locale === "ko";
  const done = entries.filter((entry) => entry.status === "completed").length;
  const statusWord = (status: InvocationPlanEntry["status"]) => status === "completed"
    ? (ko ? "완료" : "done") : status === "in_progress" ? (ko ? "진행 중" : "in progress") : (ko ? "대기" : "pending");
  return (
    <section className={styles.plan} data-one-plan="true" data-done={done} data-total={entries.length}
      aria-label={ko ? `작업 단계 ${done}/${entries.length}` : `Steps ${done} of ${entries.length}`}>
      <div className={styles.planTitle}>{ko ? "플랜" : "Plan"}</div>
      <ol className={styles.planList}>
        {entries.map((entry, index) => (
          <li key={`${entry.id ?? index}:${entry.text}`} className={styles.planStep} data-status={entry.status}
            aria-label={`${entry.text} · ${statusWord(entry.status)}`} title={entry.text}>
            <PlanMark status={entry.status} live={active} />
            <span className={styles.planText}>{entry.text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The turn's plan drawn once, for a turn that is split into several work groups. */
export function TurnPlanCard({ entries, active, locale }: {
  entries: readonly InvocationPlanEntry[];
  active: boolean;
  locale: "ko" | "en";
}) {
  if (entries.length === 0) return null;
  return <PlanChecklist entries={entries} active={active} locale={locale} />;
}

/** A failure or an owner wait the folded line must not hide (typed level / failure code only). */
function needsOwnerEye(cell: OneWorkCell): boolean {
  if (cell.kind === "notice") return cell.level === "error";
  return cell.kind === "call" && (cell.failureCode === "approval_required" || cell.failureCode === "approval_expired");
}

export function OneTurnWorkDividers({ presentation }: { presentation: OneWorkPresentation }) {
  if (presentation.dividers.length === 0) return null;
  return (
    <>
      {presentation.dividers.map((divider) => (
        <div key={divider.id} className={styles.divider} role="note" data-one-work-divider="true">
          <span className={styles.dividerIcon} aria-hidden="true">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" />
            </svg>
          </span>
          <span>{divider.message}</span>
        </div>
      ))}
    </>
  );
}

export function OneTurnWork({
  state,
  artifactScope,
  screenScope = artifactScope,
  busy,
  preparing = false,
  startedAt,
  locale,
  workspacePath,
  runStatus,
  interruptionCause,
  hostStopCause,
  supersededByRunId,
  supersededByCompleted = false,
  onRetry,
  retryDisabled = false,
  onInspectWorker,
  hostNotes,
  progressNotes,
  showPlan = true,
}: {
  state: OneActivityState;
  artifactScope?: { chatId: string; runId: string };
  screenScope?: { chatId: string; runId: string } | null;
  /** True only for the live run this block belongs to. */
  busy: boolean;
  /** Main preflight before a run id exists — no rows yet, just the live headline. */
  preparing?: boolean;
  startedAt: number | null;
  locale: "ko" | "en";
  workspacePath: string | null;
  /**
   * ★ 실행이 답 없이 끝난 것을 화면이 말하게 하는 칸 (UX-D-1).
   *
   * 원장은 "시작 줄만 있고 종료 줄이 없는" 실행을 `interrupted`로 이미 알고 있다
   * (`store/run-events.ts` getInvocationRunReceipt). 그런데 이 블록은 종료 *이벤트*로만
   * 실패를 판정해서, 앱이 통째로 죽어 종료 줄 자체가 안 남은 실행은 실패로 보이지 않았다.
   * 화면에는 "N초 동안 작업"만 남고 답은 없어, 사용자에게는 답이 조용히 증발한 것으로 읽힌다
   * (실측 2026-08-25: 같은 대화에서 질문 3개 중 2개가 이 상태였다).
   */
  runStatus?: InvocationRunReceipt["status"];
  /** Typed ledger cause; absent means an interrupted run remains an actual unanswered interruption. */
  interruptionCause?: OneThreadRunBlock["interruptionCause"];
  /**
   * Main 이 직접 끊은 실행(앱 종료·Goal 일시정지/삭제). 실행 오류가 아니므로 붉은 "실패" 대신
   *
   */
  hostStopCause?: OneThreadRunBlock["hostStopCause"];
  /**
   * A later run took this run's request over (receipt, from the ledger). Its failure is recovered history: one quiet line,
   * not a red failure, and its failure rows fold away with the rest (owner Yotube 2026-10-17: a recovered failure stayed red).
   */
  supersededByRunId?: string;
  /**
   * the later run that took this run's request over COMPLETED (ledger status of that run). A step of this run that failed is then history
   * (the blocked write the continuation finished), not the run's state: no failed-step count, no failure rows; one quiet tag says so.
   */
  supersededByCompleted?: boolean;
  /** 낸 오류에는 푸는 길이 있어야 한다 — 중단된 턴의 질문을 다시 보낸다. */
  onRetry?: () => void;
  retryDisabled?: boolean;
  /** Caller binds this exact node group to its own chat and invocation scope. */
  onInspectWorker?: (group: OneWorkerWorkGroup) => void;
  /** Quiet host status chat lines about this run (durable marker runId), folded into its one quiet line. */
  hostNotes?: OneTurnHostNote[];
  /** Commentary belonging to a completed answer, revealed with its steps. */
  progressNotes?: ReactNode;
  /** False when the caller draws the turn's plan card once itself (a turn split into several work groups). */
  showPlan?: boolean;
}) {
  const ko = locale === "ko";
  const presentation = useMemo(() => buildOneWorkPresentation(state, locale, workspacePath), [state, locale, workspacePath]);
  const toolchainSources = useMemo(() => toolchainSourcesOf(presentation.cells), [presentation.cells]);
  // A run Main still executes is live even when this screen did not start or attach to it: its durable receipt says so
  // (production Yotube 2026-10-17: a Goal turn the update restart resumed was drawn as a finished, frozen block).
  const receiptLive = !busy && !preparing && (runStatus === "running" || runStatus === "cancelling");
  const active = busy || preparing || receiptLive;
  const loginWaiting = !active && (runStatus === "waiting_input"
    || state.items.some(item => item.kind === "run" && item.status === "waiting_input"));
  // The process rows (thoughts, tool calls, notes) start folded, while the run works and after it settles; the live
  // are collapsed by default). A manual toggle holds while that run receives more events; a new run or its
  // settlement folds them again.
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    setExpanded(false);
  }, [active]);
  const liveElapsedMs = useElapsed(startedAt, active);
  // 답 없이 끊긴 실행. 종료 이벤트가 아니라 원장 판정을 근거로 삼는다 — 앱이 죽으면
  // 종료 줄을 쓸 주체가 없으므로, "종료 이벤트가 없다"는 사실 자체가 유일한 증거다.
  const steeringInterrupted = !active && runStatus === "interrupted" && interruptionCause === "steering";
  const recovered = !active && !steeringInterrupted && Boolean(supersededByRunId)
    && (runStatus === "failed" || runStatus === "interrupted");
  const interrupted = !active && runStatus === "interrupted" && !steeringInterrupted;
  // The person's own Stop (here, in another window or on the phone) is told on the work line itself, quietly: the turn's answer is not
  // there, and a line that only says "worked for 53s" reads as an answer that vanished. A host stop (update, quit, Goal pause) and a
  // steering interruption keep their own copy; the typed terminal status decides, never wording.
  const stoppedByOwner = !active && !steeringInterrupted && !hostStopCause && !recovered && presentation.terminal === "cancelled";
  // Only active runs use a wall clock. Settled rows require a measured,
  // immutable lifecycle duration; revisiting a task must not add idle time.
  const settledMs = active ? liveElapsedMs : presentation.durationMs;
  const recordedRows = presentation.cells.length > 0;
  const headline = preparing && !recordedRows
    ? (ko ? "준비하는 중" : "Preparing")
    : presentation.headline;
  // The active headline is a live projection of the latest thought. Do not
  // echo that exact thought again as the first expanded row; older thoughts
  // and the full settled ledger remain visible for audit.
  let liveHeadlineCell = -1;
  if (active) {
    const normalizedHeadline = normalizeLiveLabel(headline);
    for (let index = presentation.cells.length - 1; index >= 0; index -= 1) {
      const cell = presentation.cells[index];
      if (
        cell.kind === "thought"
        && normalizeLiveLabel(liveThoughtLabel(cell, locale)) === normalizedHeadline
      ) {
        liveHeadlineCell = index;
        break;
      }
    }
  }
  const visibleCells = useMemo(() => liveHeadlineCell < 0
    ? presentation.cells
    : presentation.cells.filter((_cell, index) => index !== liveHeadlineCell), [presentation.cells, liveHeadlineCell]);
  // Worker details retain every attributed receipt, including the live headline.
  const workerGroups = useMemo(() => groupOneWorkerWork(presentation.cells).filter((group) => !isOneOrchestratorGroup(group)), [presentation.cells]);
  // Attribution must not hide real tool actions behind the worker button.
  // Only the worker lifecycle cell is represented exclusively by that button.
  const inlineCells = useMemo(() => visibleCells.filter((cell) => !cell.agentId || cell.kind !== "agent"), [visibleCells]);
  const hasRows = visibleCells.length > 0 || (hostNotes?.length ?? 0) > 0 || Boolean(progressNotes);
  // App info notes fold into one quiet line at the first note's place; warnings,
  // failures and live retry/queue states keep their own rows.
  const quietNotes = useMemo(() => inlineCells.filter(isQuietHostNote), [inlineCells]);
  const firstQuietNote = quietNotes[0]?.id;
  // The runtime's own checklist, when it keeps one (typed plan event only).
  const planEntries = state.plan?.entries ?? [];
  const hasPlan = planEntries.length > 0;
  // Failures and owner waits are never folded away; everything else opens from the one line. A recovered run's failure is
  // history: its rows open from the line like the rest.
  const ownerEyeCells = useMemo(() => recovered || (!active && runStatus === "completed" && Boolean(supersededByRunId) && supersededByCompleted) ? [] : inlineCells.filter(needsOwnerEye), [inlineCells, recovered, active, runStatus, supersededByRunId, supersededByCompleted]);
  // Failed steps not already drawn as their own row stay countable on the folded line.
  const stepsRecovered = !active && !steeringInterrupted && runStatus === "completed" && Boolean(supersededByRunId) && supersededByCompleted;
  const recoveredInTurn = useMemo(() => recoveredFailedCellIds(visibleCells), [visibleCells]);
  const failedStepCount = recovered || stepsRecovered ? 0 : visibleCells.filter((cell) => cell.kind !== "notice" && !needsOwnerEye(cell) && !runWasRefused(cell) && !recoveredInTurn.has(cell.id)
    && (cell.status === "failed" || (cell.kind === "run" && cell.exitCode != null && cell.exitCode !== 0))).length;

  if (!active && !loginWaiting && !hasRows && !hasPlan && !presentation.terminalMessage && !interrupted && !steeringInterrupted && !stoppedByOwner && !state.artifacts.length) {
    // Nothing happened beyond the answer itself (no thought, no tool). Codex
    // shows no work line for such a turn.
    return null;
  }

  const terminal = presentation.terminal;
  const hostStop = !active && !steeringInterrupted && hostStopCause ? invocationHostStopCopy(hostStopCause, locale) : null;
  const failed = !active && !steeringInterrupted && !hostStop && !recovered && (terminal === "failed" || terminal === "cancelled");
  // The plan is its own card now, so the folded line always says what was done (Claude: "실행됨 명령 5개").
  const doneLabel = workSummaryLabel(visibleCells, locale);
  // A group that only thought (no command, edit or lookup) says so, with the time it thought when the ledger measured it.
  const thoughtOnly = visibleCells.length > 0 && visibleCells.every((cell) => cell.kind === "thought");
  const thoughtMs = visibleCells.reduce((sum, cell) => sum + (cell.kind === "thought" ? cell.durationMs ?? 0 : 0), 0);
  const workedFor = doneLabel
    ?? (thoughtOnly && settledMs == null
      ? (thoughtMs >= 1_000 ? (ko ? `${formatWorkElapsed(thoughtMs, locale)} 동안 생각함` : `Thought for ${formatWorkElapsed(thoughtMs, locale)}`) : (ko ? "생각함" : "Thought"))
      : null)
    ?? (settledMs != null
      ? (ko ? `${formatWorkElapsed(settledMs, locale)} 동안 작업` : `Worked for ${formatWorkElapsed(settledMs, locale)}`)
      : (ko ? "작업" : "Work"));
  // Only the line of a run that is still working carries a clock; a settled line is just what was done.
  const summaryElapsed = active ? formatWorkElapsed(liveElapsedMs, locale) : null;
  const expandable = hasRows;
  // The outer disclosure is enough for a single completed change. Never auto-open a live or failed step.
  const directEdit = !active && !failed && !progressNotes && !hostNotes?.length && visibleCells.length === 1
    && visibleCells[0].kind === "edit" && visibleCells[0].status === "completed" && !!visibleCells[0].diff;
  const terminalState = loginWaiting ? "waiting_input" : steeringInterrupted ? "steered" : recovered ? "recovered" : terminal ?? "completed";
  const summaryContent = (
    <>
      {/* Claude's line: two small orange dots while it works; a settled line has no mark, only a failure keeps its warning. */}
      {(active || (failed && terminal === "failed")) && (
        <span className={styles.summaryMark} data-state={active ? "running" : terminalState} aria-hidden="true">
          {active
            ? <span className={styles.dots} data-live="true"><i /><i /></span>
            : <IconAlertTriangle size={13} strokeWidth={1.7} />}
        </span>
      )}
      {directEdit && <IconCode size={16} />}
      <span className={active ? styles.liveText : styles.summaryText}
        {...(active ? { role: "status", "aria-live": "polite" as const } : {})}>
        {active ? headline : loginWaiting ? (ko ? "로그인 대기" : "Waiting for sign-in") : workedFor}
      </span>
      {failedStepCount > 0 && (
        <span className={styles.summaryAlert} data-failed-steps={failedStepCount}
          title={ko ? `실패한 단계 ${failedStepCount}개` : `${failedStepCount} failed ${failedStepCount === 1 ? "step" : "steps"}`}>
          <IconAlertTriangle size={11} strokeWidth={1.8} />{/* While the turn is still running the failed step is an earlier one, not the turn ("답변 작성 중 실패 1" read as the answer failing). */}{active ? (ko ? `앞 단계 실패 ${failedStepCount}` : `${failedStepCount} earlier ${failedStepCount === 1 ? "step" : "steps"} failed`) : (ko ? `실패 ${failedStepCount}` : `${failedStepCount} failed`)}
        </span>
      )}
      {/* Host stops, steering and unanswered turns are internal states and draw nothing; the person's own Stop is the quiet "중지함" tag below. */}
      {failed && terminal === "failed" && (
        <span className={styles.headerTerminal}>{ko ? "실패" : "failed"}</span>
      )}
      {stoppedByOwner && <span className={styles.summaryModel} data-stopped-by-owner="true">{ko ? "중지함" : "Stopped"}</span>}
      {stepsRecovered && (
        <span className={styles.summaryModel} data-steps-recovered={supersededByRunId}>{ko ? "막힌 단계는 다음 실행에서 끝냄" : "A blocked step was finished by the next run"}</span>
      )}
      {recovered && (
        <span className={styles.summaryModel} data-superseded-by={supersededByRunId}>{ko ? "다음 실행이 이어받음" : "Taken over by the next run"}</span>
      )}
      {summaryElapsed && <span className={styles.summaryElapsed} data-elapsed="true">{summaryElapsed}</span>}
      {expandable && <span className={styles.summaryChevron} aria-hidden="true"><IconChevronDown size={12} /></span>}
    </>
  );
  return (
    <>
    <section
      className={styles.work}
      data-one-turn-work="true"
      data-state={preparing ? "preparing" : active ? "running" : loginWaiting ? "waiting_input" : "settled"}
      data-receipt-live={receiptLive ? "true" : undefined}
      data-recovered={recovered ? "true" : undefined}
      data-has-plan={hasPlan ? "true" : undefined}
      aria-busy={active}
    >
      {/* The runtime's own checklist is a card above the line (Claude Code), running or settled. */}
      {showPlan && hasPlan && <PlanChecklist entries={planEntries} active={active} locale={locale} />}
      {expandable ? (
        <button
          type="button"
          className={styles.summary}
          data-review={directEdit || undefined}
          onClick={() => setExpanded((current) => !current)}
          aria-expanded={expanded}
          aria-label={active
            ? `${headline} · ${ko ? (expanded ? "과정 접기" : "과정 펼치기") : (expanded ? "Hide steps" : "Show steps")}`
            : directEdit ? (ko ? (expanded ? "변경 내역 접기" : "변경 내역 펼치기") : (expanded ? "Hide changes" : "Show changes"))
            : (ko ? "과정 접기/펼치기" : "Toggle steps")}
          data-terminal={active ? undefined : terminalState}
        >
          {summaryContent}
        </button>
      ) : (
        <div className={styles.summary} data-static="true" data-terminal={active ? undefined : terminalState}>{summaryContent}</div>
      )}
      {screenScope && !loginWaiting && !steeringInterrupted && !hostStop && !recovered && (
        <ScreenActivity key={JSON.stringify([screenScope.chatId, screenScope.runId])} {...screenScope}
          step={planEntries.find(entry => entry.status === "in_progress")?.activeText}
          items={state.items} active={active && runStatus !== "cancelling"} stopped={failed || runStatus === "cancelling"} ko={ko} />
      )}
      {/* Outside the fold: where the answer came from stays visible after the block collapses. */}
      {toolchainSources.length > 0 && (
        <div className={styles.toolchainSources} data-one-toolchain-sources="true">
          {toolchainSources.map((source) => <ToolchainSourceChip key={`${source.kind}:${source.toolchainId}:${source.version ?? ""}`} source={source} locale={locale} />)}
        </div>
      )}
      {(active || expanded) && workerGroups.length > 0 && (
        <div className={styles.workerList} aria-label={ko ? "작업자별 활동" : "Activity by worker"}>
          {workerGroups.map((group) => <WorkerWorkCard key={group.agentId} group={group} active={active} locale={locale} onInspectWorker={onInspectWorker} />)}
        </div>
      )}
      {expanded && progressNotes}
      {expanded && (inlineCells.length > 0 || (hostNotes?.length ?? 0) > 0) && (
        <div className={styles.rows} data-nested="true" data-one-work-rows="true">
          {inlineCells.map((cell) => (isQuietHostNote(cell)
            ? cell.id === firstQuietNote ? <HostNotesRow key="host-notes" cells={quietNotes} notes={hostNotes} locale={locale} /> : null
            : <WorkRow key={cell.id} cell={cell} locale={locale} showEdit={directEdit} />))}
          {!firstQuietNote && (hostNotes?.length ?? 0) > 0 && <HostNotesRow key="host-notes" cells={[]} notes={hostNotes} locale={locale} />}
          {/* 표시=실행 (C-D-1): the model this turn really ran with stays on the record, as the last quiet line of the opened rows. */}
          {!active && presentation.model && <div className={styles.rowsModel} data-run-model="true">{presentation.model}</div>}
        </div>
      )}
      {/* Folded, a failure or a pending approval still shows as its own row. */}
      {!expanded && ownerEyeCells.length > 0 && (
        <div className={styles.rows} data-nested="true" data-owner-eye="true">
          {ownerEyeCells.map((cell) => <WorkRow key={cell.id} cell={cell} locale={locale} />)}
        </div>
      )}
      {/* Keep an actionable summary visible while diagnostic payloads stay in a disclosure. */}
      {!steeringInterrupted && !hostStop && !recovered && terminal === "failed" && presentation.terminalMessage && !presentation.cells.some((cell) => cell.kind === "notice" && cell.message === presentation.terminalMessage) && (
        <div className={styles.rows}>
          <details className={styles.row} data-kind="notice" data-status="failed" data-terminal-error={presentation.terminalErrorCode ?? "unknown"}>
            <summary className={styles.rowHead} style={{ cursor: "pointer", listStyle: "none" }}>
              <IconAlertTriangle size={14} aria-hidden="true" />
              <span className={styles.rowText}><span className={styles.notice} data-level="error">{terminalFailureCopy(presentation.terminalErrorCode, locale)}</span></span>
              <IconChevronDown size={12} aria-hidden="true" />
            </summary>
            <div data-error-code={presentation.terminalErrorCode || undefined} style={{ padding: "6px 0 0 22px", whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 12, color: "var(--muted-deep)" }}>
              <div>{presentation.terminalMessage}</div>
            </div>
          </details>
        </div>
      )}
    </section>
    {/* A registered / changed schedule is told once, by its receipt card (the stored `view:receipt:` row the host wrote with the registration);
        the tool event no longer draws a second card for it. */}
    {artifactScope && <BoundImageArtifacts items={state.artifacts} chatId={artifactScope.chatId} runId={artifactScope.runId} locale={locale} />}
    <OneTurnWorkDividers presentation={presentation} />
    </>
  );
}
