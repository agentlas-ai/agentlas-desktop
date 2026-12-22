"use client";

import { useEffect, useState } from "react";
import { ipc, ipcEvents } from "@/lib/ipc";
import { ToolApprovalInline } from "../ToolApprovalInline";
import { toolApprovalIsWaiting, useToolApprovals } from "@/lib/tool-approvals";
import { subscribeStoreChanges } from "@/lib/store-change-bus";
import { childOfRoom, useRoomChildren } from "@/lib/room-children";
import { homeBridge } from "@/lib/home-tree";
import styles from "../one/OneShell.module.css";
import { UsageMeter } from "@/components/usage/UsageMeter";
import { usageLimitRetryLine } from "@/lib/usage-copy";

/*
 * What only a team-lead room has (Agentlas 2.0): who is working, who is lined up behind an earlier turn, who waits out a provider
 * limit, Stop for the whole room, and the cards of the members' own sessions. The room chat never runs a turn itself, so the One
 * conversation view cannot know any of this from the chat: it mounts <RoomLeadStatus> above its composer. Moved out of RoomPane
 * unchanged (RoomPane's split variant and the One view in a Space pane use the same code).
 */

/** The row above the composer of a group room in a pane: the working row and the members' approval strips. */
export function RoomLeadStatus({ roomChatId, locale, permission }: { roomChatId: string; locale: "ko" | "en"; permission: "auto" | "read" | "write" | "full" }) {
  const childIds = useRoomChildren(roomChatId, true);
  return (
    <>
      <RoomPaneWorking roomChatId={roomChatId} locale={locale} childIds={childIds} />
      <RoomPaneMemberAsks childIds={childIds} permission={permission} />
    </>
  );
}

/**
 * The cards of the members' own sessions (a member asks a question, a browser step wants approval): they are addressed to the child
 * session, which is not on screen by itself. Mounting the approval strip for each child makes its chat "visible" in this pane,
 * so the shared sheets draw its cards here instead of nowhere.
 */
export function RoomPaneMemberAsks({ childIds, permission }: { childIds: string[]; permission: "auto" | "read" | "write" | "full" }) {
  if (childIds.length === 0) return null;
  return <>{childIds.map((id) => <ToolApprovalInline key={id} permission={permission} chatId={id} compact chip />)}</>;
}

/**
 * "Working" row: the members whose turn in THIS room is running right now. It reads only live state - the app's active-chats broadcast
 * joined with each running chat's parent room - so after a restart (nothing runs) it shows nothing, never a stale "working".
 */
/**
 * Members the router holds back, from Main's live state: lined up behind their own earlier turn ("turn") or waiting out a provider
 * limit ("retry"). Read on a store change of this room (coalesced); an older window without the bridge call shows none.
 */
type RoomGoalProgress = { total: number; done: number; doing: number; failed: number };
type RoomWaitingState = { busy: boolean; held: ReadonlyArray<{ agentId: string; kind: "turn" | "retry"; retryAt?: number }>; working: ReadonlyArray<string>; goal: RoomGoalProgress | null };
const NO_WAITING: RoomWaitingState = { busy: false, held: [], working: [], goal: null };
function sameWaiting(a: RoomWaitingState, b: RoomWaitingState): boolean {
  return a.busy === b.busy && a.held.length === b.held.length && a.held.every((item, index) => item.agentId === b.held[index].agentId && item.kind === b.held[index].kind && item.retryAt === b.held[index].retryAt)
    && a.working.join(",") === b.working.join(",")
    && (a.goal === b.goal || (a.goal !== null && b.goal !== null && a.goal.total === b.goal.total && a.goal.done === b.goal.done && a.goal.doing === b.goal.doing && a.goal.failed === b.goal.failed));
}
/**
 * The room's live state from Main's records: who is working, who is held back, and the room Goal's task counts. Read at once when the pane
 * opens (a reload must not show an idle room while a member still works), again on every store change of this room, and every 5 s while the
 * window is visible (a member can work for many minutes without a store change).
 */
function useRoomWaiting(roomChatId: string): RoomWaitingState {
  const [waiting, setWaiting] = useState<RoomWaitingState>(NO_WAITING);
  useEffect(() => {
    const bridge = homeBridge();
    if (!bridge?.roomWaiting) return;
    let cancelled = false;
    let burst: ReturnType<typeof setTimeout> | null = null;
    const read = () => {
      burst = null;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void bridge.roomWaiting!(roomChatId).then((list) => {
        if (cancelled) return;
        const goal = list?.goal && list.goal.active && list.goal.tasks ? list.goal.tasks : null;
        const next: RoomWaitingState = { busy: Boolean(list?.busy), held: Array.isArray(list?.held) ? list.held : [], working: Array.isArray(list?.working) ? list.working : [], goal };
        setWaiting((previous) => (sameWaiting(previous, next) ? previous : next));
      }).catch(() => undefined);
    };
    read();
    const tick = setInterval(read, 5000);
    const off = subscribeStoreChanges((change) => {
      if (change.entity !== "chat" || (change.id && change.id !== roomChatId) || burst) return;
      burst = setTimeout(read, 250);
    });
    return () => { cancelled = true; off(); clearInterval(tick); if (burst) clearTimeout(burst); setWaiting(NO_WAITING); };
  }, [roomChatId]);
  return waiting;
}

/** One short live line for a running member, from the typed run event only (kind + tool name), never from model prose. */
function liveLineOf(event: { kind?: string; tool?: { name?: string } } | undefined, ko: boolean): string | null {
  if (!event) return null;
  if (event.kind === "tool-use" && event.tool?.name) {
    const name = event.tool.name.replace(/^mcp__/, "").toLowerCase();
    const is = (...keys: string[]) => keys.some((key) => name.includes(key));
    if (is("websearch", "web_search", "webfetch", "fetch", "search_query")) return ko ? "웹에서 찾는 중" : "Searching the web";
    if (is("grep", "glob", "find", "search")) return ko ? "파일을 찾는 중" : "Searching files";
    if (is("read", "open", "view")) return ko ? "파일을 읽는 중" : "Reading files";
    if (is("edit", "write", "patch", "apply")) return ko ? "파일을 고치는 중" : "Editing files";
    if (is("bash", "shell", "exec", "command", "terminal")) return ko ? "명령을 실행하는 중" : "Running a command";
    return ko ? "도구를 쓰는 중" : "Using a tool";
  }
  if (event.kind === "thinking" || event.kind === "reasoning") return ko ? "생각하는 중" : "Thinking";
  if (event.kind === "partial") return ko ? "답을 쓰는 중" : "Writing the answer";
  if (event.kind === "plan") return ko ? "할 일을 정리하는 중" : "Planning the steps";
  return null;
}

export function RoomPaneWorking({ roomChatId, locale, childIds: runningChildren }: { roomChatId: string; locale: "ko" | "en"; childIds: string[] }) {
  const ko = locale === "ko";
  const { busy, held, working: recordedWorking, goal } = useRoomWaiting(roomChatId);
  const { queue: approvals, actions: approvalActions } = useToolApprovals();
  const approvalQueue = approvals.filter((item) => toolApprovalIsWaiting(item.id, approvalActions)); // a closed card waits for nobody
  const [names, setNames] = useState<ReadonlyMap<string, string | null>>(() => new Map());
  const workers = runningChildren.map((id) => childOfRoom.get(id)).filter((entry): entry is { parent: string | null; agentId: string } => Boolean(entry));
  const key = [...workers.map((entry) => entry.agentId), ...held.map((item) => item.agentId)].join(",");
  useEffect(() => {
    if (!key) return;
    const bridge = homeBridge();
    if (!bridge) return;
    let cancelled = false;
    void bridge.participants(roomChatId).then((list) => { if (!cancelled) setNames(new Map(list.map((item) => [item.agentId, item.name]))); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [key, roomChatId]);
  // Which of the running members are WAITING for a free run slot: the run's own machine-readable `queue_wait` signal, live only.
  const childIds = runningChildren;
  const childKey = childIds.join(",");
  const [waitingChildren, setWaitingChildren] = useState<ReadonlySet<string>>(() => new Set());
  const [liveLines, setLiveLines] = useState<ReadonlyMap<string, string>>(() => new Map());
  useEffect(() => {
    const api = ipc();
    const events = ipcEvents();
    if (!api || !events || !childKey) { setWaitingChildren((previous) => (previous.size ? new Set() : previous)); setLiveLines((previous) => (previous.size ? new Map() : previous)); return; }
    let cancelled = false;
    const offs: Array<() => void> = [];
    const mark = (childId: string, queued: boolean) => setWaitingChildren((previous) => {
      if (previous.has(childId) === queued) return previous;
      const next = new Set(previous); if (queued) next.add(childId); else next.delete(childId); return next;
    });
    const line = (childId: string, text: string | null) => { if (text) setLiveLines((previous) => (previous.get(childId) === text ? previous : new Map(previous).set(childId, text))); };
    for (const childId of childKey.split(",")) {
      void api.invoke.attach(childId, { includeEvents: true }).then((attached) => {
        if (cancelled || !attached) return;
        const last = [...(attached.events ?? [])].reverse().find((event) => event.activity?.code !== "runtime_wait");
        mark(childId, last?.activity?.code === "queue_wait");
        line(childId, liveLineOf([...(attached.events ?? [])].reverse().find((event) => liveLineOf(event, ko) !== null), ko));
        offs.push(events.on(api.invoke.eventChannel(attached.runId), (event) => { if (event.activity?.code !== "runtime_wait") mark(childId, event.activity?.code === "queue_wait"); line(childId, liveLineOf(event, ko)); }));
      }).catch(() => undefined);
    }
    return () => { cancelled = true; offs.forEach((off) => off()); };
  }, [childKey, ko]);
  if (workers.length === 0 && held.length === 0 && !busy && recordedWorking.length === 0 && !goal && approvalQueue.every((item) => !(item.chatId && childOfRoom.get(item.chatId)?.parent === roomChatId))) return null;
  const nameOf = (entry: { agentId: string }) => names.get(entry.agentId) ?? (ko ? "팀원" : "A member");
  // A member whose card (money, delete, send) is waiting for the owner is not "working": the row says whose answer it waits for.
  const askingIds = new Set(approvalQueue.filter((item) => item.mode === "live" && item.chatId && childOfRoom.get(item.chatId)?.parent === roomChatId).map((item) => item.chatId as string));
  const askingNames = [...askingIds].map((id) => nameOf(childOfRoom.get(id)!));
  const waitingNames = childIds.filter((id) => waitingChildren.has(id) && !askingIds.has(id)).map((id) => nameOf(childOfRoom.get(id)!));
  const liveWorkingNames = childIds.filter((id) => !waitingChildren.has(id) && !askingIds.has(id)).map((id) => nameOf(childOfRoom.get(id)!));
  // After a reload the live broadcast knows no running member yet; the records do (the room Goal's members at work).
  const workingNames = liveWorkingNames.length ? liveWorkingNames : recordedWorking.map((agentId) => nameOf({ agentId }));
  const queuedNames = held.filter((item) => item.kind === "turn").map((item) => nameOf(item));
  const limitNames = held.filter((item) => item.kind === "retry").map((item) => nameOf(item));
  // When the wait ends, so the owner sees the limit lifts by itself and roughly when (the router's own retry time, local clock).
  const limitTimes = held.filter((item) => item.kind === "retry" && typeof item.retryAt === "number").map((item) => item.retryAt as number);
  const limitClock = limitTimes.length ? new Date(Math.min(...limitTimes)).toLocaleTimeString(ko ? "ko-KR" : "en-US", { hour: "2-digit", minute: "2-digit", hour12: false }) : null;
  const stop = homeBridge()?.stopRoom;
  const lineRows = workingNames.length ? childIds.filter((id) => !waitingChildren.has(id) && !askingIds.has(id)).map((id) => ({ id, name: nameOf(childOfRoom.get(id)!), line: liveLines.get(id) ?? (ko ? "작업 중" : "Working") })) : [];
  return (
    <>
    <p role="status" className={styles.splitPaneNote} data-room-pane-working={roomChatId}>
      {!workingNames.length && !waitingNames.length && !queuedNames.length && !limitNames.length && !askingNames.length ? <span data-room-pane-working-now="true"><span className={styles.sessionRunningDot} aria-hidden="true" /> {ko ? "주고받는 중" : "Members are talking"}</span> : null}
      {workingNames.length ? <span data-room-pane-working-now="true"><span className={styles.sessionRunningDot} aria-hidden="true" /> {ko ? `${workingNames.join(", ")} 작업 중` : `${workingNames.join(", ")} working`}</span> : null}
      {askingNames.length ? <span data-room-pane-waiting-approval="true">{(workingNames.length ? " · " : "")}{ko ? `${askingNames.join(", ")}가 허락을 기다려요` : `${askingNames.join(", ")} waiting for your approval`}</span> : null}
      {(workingNames.length || askingNames.length) && waitingNames.length ? " · " : ""}
      {waitingNames.length ? <span data-room-pane-waiting-slot="true">{ko ? `${waitingNames.join(", ")} 대기 중` : `${waitingNames.join(", ")} waiting for a turn`}</span> : null}
      {queuedNames.length ? <span data-room-pane-waiting-turn="true">{(workingNames.length || waitingNames.length ? " · " : "")}{ko ? `${queuedNames.join(", ")} 앞선 차례를 기다리는 중` : `${queuedNames.join(", ")} waiting for an earlier turn`}</span> : null}
      {limitNames.length ? <span data-room-pane-waiting-limit="true">{(workingNames.length || waitingNames.length || queuedNames.length ? " · " : "")}<UsageMeter variant="note" ko={ko} note={usageLimitRetryLine(limitNames, limitClock, ko)} /></span> : null}
      {goal ? <span data-room-pane-goal="true">{" · "}{goal.total === 0 ? (ko ? "목표 계획 세우는 중" : "Planning the goal") : ko ? `목표 작업 ${goal.done}/${goal.total} 완료` : `Goal: ${goal.done} of ${goal.total} tasks done`}</span> : null}
      {stop ? <>{" "}<button type="button" className={styles.splitPaneRailToggle} data-room-pane-stop={roomChatId} onClick={() => { void stop(roomChatId).catch(() => undefined); }}>{ko ? "중단" : "Stop"}</button></> : null}
    </p>
    {lineRows.length > 1 || (lineRows.length === 1 && liveLines.has(lineRows[0].id)) ? <ul className={styles.splitPaneLines} data-room-pane-lines={roomChatId}>
      {lineRows.map((row) => <li key={row.id}><strong>{row.name}</strong><span>{row.line}</span></li>)}
    </ul> : null}
    </>
  );
}
