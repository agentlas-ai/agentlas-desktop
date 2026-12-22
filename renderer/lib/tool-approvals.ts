"use client";

/*
 * 도구 승인 대기열 — 화면 어디서든 같은 큐를 본다.
 *
 *
 * 뜬다. 예전에는 시트가 AppShell 전역 모달이라 대시보드든 설정이든 지금 보고 있는 화면
 * 위로 튀어나왔고, 그 실행이 어느 대화의 것인지 화면이 알 길이 없었다.
 *
 * 그래서 이 모듈은
 *  - live 요청만 담는다. post-denial(런타임이 이미 거부하고 지나간 것)은 카드가 아니라
 *    실행 본문의 알림 한 줄로만 남는다 — 이미 각 러너가 onNotice 로 남기고 있다.
 *  - 요청의 `chatId` 로 "어느 대화 것인가"를 들고 다닌다. 대화 화면은 자기 chatId 로
 *    카드를 인라인 렌더하고, 다른 화면은 배지만 본다.
 *  - 답을 한 번만 보낸다(같은 id 는 한 번 결정되면 큐에서 사라진다).
 *
 *
 *   대화는 자기가 감독하는 방(맡긴 Work 방·메시지를 보낸 방·팀원 디스패치 방, Main 이 정함)의 카드도 그 방의 chatId 로
 *   그린다(components/one/PersonalOneSupervisedApprovals). 같은 큐·같은 답 경로이고, 원래 방에서도 같은 카드가 보인다.
 *   먼저 답한 쪽이 이기고 다른 쪽 카드는 물러난다(아래 retireClosedCard). 다른 화면의 동작은 그대로다.
 */
import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { ipc, ipcEvents } from "@/lib/ipc";
import type {
  ToolApprovalRequestEvent,
  ToolApprovalResolutionReceipt,
  ToolApprovalDecision,
  ToolApprovalDurableConsentReceipt,
} from "@/lib/types";
import {
  commitToolApprovalDecision,
  isToolApprovalResolutionReceipt,
  reconcileToolApprovalDecision,
  toolApprovalActionId,
  type ToolApprovalDecisionResult,
} from "@shared/tool-approval-action";
import { approvalNeedsOwnerAnswer, approvalScopeStep } from "@shared/approval-card";
import { readChatAlwaysApproval } from "./always-approved-chats";
import { clearApprovalNoteDraft, cleanApprovalNote, readApprovalNoteDraft } from "./approval-note-drafts";

let queue: ToolApprovalRequestEvent[] = [];
const visibleChats = new Map<string, number>();
const listeners = new Set<() => void>();
let subscribed = false;
const decided = new Set<string>();
export type ToolApprovalActionState = {
  phase: "submitting" | "retryable" | "unknown" | "terminal";
  decision: ToolApprovalDecision;
  terminalStatus?: "expired" | "conflict";
  resolvedDecision?: ToolApprovalDecision | null;
  durableConsent?: ToolApprovalDurableConsentReceipt;
  /** The owner's "No, and do this instead" line sent with this deny; kept until Main's receipt says what became of it. */
  note?: string;
  /** The refusal took effect but the room could not take the line: the card stays (terminal) and shows the text. */
  noteFailure?: { text: string; code?: string };
};
const actions = new Map<string, ToolApprovalActionState>();

type Snapshot = {
  queue: ToolApprovalRequestEvent[];
  visible: ReadonlySet<string>;
  actions: ReadonlyMap<string, ToolApprovalActionState>;
};
let current: Snapshot = { queue, visible: new Set(), actions: new Map() };

function emit(): void {
  // useSyncExternalStore 는 스냅샷 참조가 바뀌어야 다시 그린다 — 큐든 가시성이든 변할 때
  // 새 객체를 만든다.
  current = { queue, visible: new Set(visibleChats.keys()), actions: new Map(actions) };
  for (const fn of listeners) fn();
}

async function upsert(next: ToolApprovalRequestEvent): Promise<void> {
  if (next.mode !== "live") return; // 사후 고지는 카드가 아니다.
  if (decided.has(next.id) || queue.some((item) => item.id === next.id)) return;
  // A money / delete / sending-out card is the owner's to answer (shared/approval-card.ts): Main applied the owner's own
  // "always allow" before it made the card, so it is drawn, never settled here. This used to answer it "allow" for every
  // conversation marked always-approved - and a room teammate's hidden session carries that mark from the host, so a teammate's
  // transfer ran with no card on any permission mode (real app rows 01-04).
  const alwaysApproved = approvalNeedsOwnerAnswer(next) ? false : await readChatAlwaysApproval(next.chatId);
  if (decided.has(next.id) || queue.some((item) => item.id === next.id)) return;
  /*
   * 이 대화에 이미 "항상 승인"을 준 사용자에게는 카드를 만들지 않는다.
   *
   * 큐에 넣고 화면에서 지우는 방식이면 카드가 한 프레임 깜빡이고, 무엇보다 사용자가
   * 이미 답한 질문을 제품이 또 꺼낸 셈이 된다. 여기서 이번 호출 허용으로 답하면
   * 실행이 멈추지 않는다 — 답 자체는 평소 경로(resolveToolApproval)로 나가므로
   * 영수증과 기록은 그대로 남는다.
   */
  if (alwaysApproved) {
    // Auto-approval still needs an exact Main receipt. Keep the card in the
    // shared queue while it is being committed so a failed bridge cannot make
    // a live runtime question disappear without feedback.
    queue = [...queue, next];
    emit();
    void decideToolApproval(next.id, "allow_once");
    return;
  }
  queue = [...queue, next];
  emit();
}

// Main closed this card and this window never touched it: the conversation already keeps its one line
// (lib/use-settled-approvals.ts), and a dead card in the deck hides the next live one. A card with feedback about a
// choice made here, an unsent note, or no conversation to keep the line stays.
function retireClosedCard(receipt: ToolApprovalResolutionReceipt): boolean {
  const id = receipt.requestId;
  const closed = receipt.status === "expired"
    ? receipt.resolvedDecision === "deny" && receipt.actionId === null
    : (receipt.status === "resolved" || receipt.status === "replayed") && receipt.resolvedDecision !== null;
  if (!closed || !receipt.decidedAt || receipt.ownerNote || actions.has(id) ||
      (receipt.durableConsent && receipt.durableConsent.status !== "persisted")) return false;
  const request = queue.find(item => item.id === id);
  if (!request || !toolApprovalChatOf(request) || readApprovalNoteDraft(id).text) return false;
  decided.add(id);
  clearApprovalNoteDraft(id);
  queue = queue.filter(item => item.id !== id);
  emit();
  return true;
}

const recoveredListeners = new Set<(chatId: string) => void>();

export function onRecoveredApproval(listener: (chatId: string) => void): () => void {
  recoveredListeners.add(listener);
  return () => { recoveredListeners.delete(listener); };
}

/** The local deadline only locks the choices. Recover a missed close event by reading, never by answering. */
export async function checkApprovalExpiry(id: string): Promise<void> {
  const previous = actions.get(id);
  const request = queue.find(item => item.id === id);
  if (!request || decided.has(id) || (previous && previous.phase !== "retryable")) return;
  try {
    const result = await ipc()?.getToolApprovalResolution?.(id);
    // A decision or a broadcast while the read was in flight wins.
    if (decided.has(id) || actions.get(id) !== previous || result?.requestId !== id) return;
    if (!isToolApprovalResolutionReceipt(result) || result.pending) return;
    if (result.status === "expired" && (result.ok || result.resolvedDecision !== "deny" || !result.decidedAt)) return;
    receiveResolution(result);
    const chatId = toolApprovalChatOf(request);
    if (chatId && (decided.has(id) || actions.get(id)?.phase === "terminal")) {
      recoveredListeners.forEach(listener => listener(chatId));
    }
  } catch { /* Keep the locked card while the computer cannot confirm its result. */ }
}

function receiveResolution(receipt: ToolApprovalResolutionReceipt): void {
  if (!isToolApprovalResolutionReceipt(receipt)) return;
  if (receipt.pending || receipt.status === "pending" || receipt.status === "not_found" || receipt.status === "invalid_action") return;
  if (retireClosedCard(receipt)) return;
  const currentAction = actions.get(receipt.requestId);
  if (currentAction?.noteFailure || (currentAction?.durableConsent && currentAction.durableConsent.status !== "persisted")) return;
  // This renderer already settled and dismissed the same receipt. A late
  // broadcast must not resurrect an orphan terminal action after the user
  // explicitly closed it.
  if (decided.has(receipt.requestId) && !currentAction && !queue.some((item) => item.id === receipt.requestId)) return;
  const exactOwnAction = currentAction?.phase === "submitting"
    && receipt.ok
    && receipt.resolvedDecision === currentAction.decision
    && receipt.actionId === toolApprovalActionId(receipt.requestId, currentAction.decision)
    && (receipt.status === "resolved" || receipt.status === "replayed");
  const exactSettledAction = currentAction?.phase === "terminal"
    && receipt.ok
    && receipt.resolvedDecision === (currentAction.resolvedDecision ?? currentAction.decision)
    && receipt.actionId === toolApprovalActionId(receipt.requestId, currentAction.resolvedDecision ?? currentAction.decision)
    && (receipt.status === "resolved" || receipt.status === "replayed");
  // A refusal that carries a note is finished by the invoke reply, which alone says whether the room took the line.
  if (exactOwnAction && currentAction?.note !== undefined) return;
  if (exactOwnAction || exactSettledAction || !queue.some((item) => item.id === receipt.requestId)) {
    // Main emitted this only after recording the exact runtime result. Our
    // own click may therefore finish from the event before the invoke reply.
    decided.add(receipt.requestId);
    const durableConsent = receipt.durableConsent ?? currentAction?.durableConsent;
    if (durableConsent && durableConsent.status !== "persisted") {
      actions.set(receipt.requestId, {
        phase: "terminal",
        decision: currentAction?.decision ?? receipt.resolvedDecision ?? "deny",
        resolvedDecision: receipt.resolvedDecision,
        durableConsent,
      });
      // Keep the request mounted so the user can see and dismiss a durable
      // save failure. A successful receipt can disappear immediately.
    } else {
      actions.delete(receipt.requestId);
      queue = queue.filter((item) => item.id !== receipt.requestId);
    }
    emit();
    return;
  }
  // A timeout or a decision from Mobile/another window ended a card this window
  // had already touched. It is not the choice sent here, so keep one explicit
  // result until the user acknowledges it.
  actions.set(receipt.requestId, {
    phase: "terminal",
    decision: currentAction?.decision ?? receipt.resolvedDecision ?? "deny",
    terminalStatus: receipt.status === "expired" ? "expired" : "conflict",
    resolvedDecision: receipt.resolvedDecision,
    durableConsent: receipt.durableConsent,
  });
  emit();
}

function ensureSubscribed(): void {
  if (subscribed) return;
  const events = ipcEvents();
  const api = ipc();
  if (!events?.onToolApproval || !api) return;
  subscribed = true;
  events.onToolApproval((item) => { void upsert(item); });
  events.onToolApprovalResolution?.(receiveResolution);
  // 화면이 뜨기 전에 온 요청 — 메인이 아직 답을 기다리고 있으면 여기서 따라잡는다.
  void api.listToolApprovals?.().then((pending) => {
    for (const item of pending ?? []) void upsert(item);
  }).catch(() => {});
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  ensureSubscribed();
  return () => { listeners.delete(fn); };
}

const SERVER: Snapshot = { queue: [], visible: new Set(), actions: new Map() };
function snapshot(): Snapshot {
  return current;
}

/**
 * What one "always allow" on a card of this conversation covers (decision; Main: runtime/approval-scope.ts): its project,
 * or the conversation itself when it has none (a room's hidden member session counts as its room). The same step function as Main.
 * null when the bridge cannot say: the card then names no unit.
 */
export async function approvalUnitOfChat(chatId: string): Promise<"project" | "chat" | null> {
  const api = ipc();
  if (!api?.chats?.get) return null;
  try {
    let id = chatId;
    for (let hop = 0; hop < 4; hop += 1) {
      const step = approvalScopeStep(id, await api.chats.get(id));
      if ("scope" in step) return step.scope.kind;
      id = step.parent;
    }
    return "chat";
  } catch { return null; }
}

/**
 * Whether a card of the queue is still WAITING for the person. An expired / settled-elsewhere card (terminal) stays in the queue only so the person can dismiss it,
 * and the conversation draws it as "승인 만료"; it is a closed record, not a wait - the dashboard and the dock badge must not count it.
 */
export function toolApprovalIsWaiting(id: string, actionStates: ReadonlyMap<string, ToolApprovalActionState>): boolean {
  return actionStates.get(id)?.phase !== "terminal";
}

/** What the pinned card slot shows: the cards still waiting; closed ones only when nothing waits, so they never cover a live card. */
export function approvalsOnDeck<T extends { id: string }>(items: readonly T[], actionStates: ReadonlyMap<string, ToolApprovalActionState>): readonly T[] {
  const live = items.filter((item) => toolApprovalIsWaiting(item.id, actionStates));
  return live.length ? live : items;
}

/** 훅 밖(전역 주의 저장소 lib/attention)에서 같은 큐를 구독한다. */
export function subscribeToolApprovals(fn: () => void): () => void {
  return subscribe(fn);
}
export function toolApprovalsSnapshot(): Snapshot {
  return current;
}

/** 대기 중인 live 승인 요청 전부(렌더 순서 = 도착 순서) + 지금 보이는 대화 집합. */
export function useToolApprovals(): Snapshot {
  return useSyncExternalStore(subscribe, snapshot, () => SERVER);
}

function applyDecisionResult(
  id: string,
  decision: ToolApprovalDecision,
  result: ToolApprovalDecisionResult,
): void {
  const sentNote = actions.get(id)?.note;
  const noteReceipt = result.receipt?.ownerNote;
  // The refusal is settled, but the room did not take the owner's line: keep the card (terminal) with the text, as with a
  // durable-save failure, until the owner has seen it.
  const noteFailure = sentNote !== undefined && noteReceipt?.status === "failed"
    ? { text: sentNote, ...(noteReceipt.code ? { code: noteReceipt.code } : {}) } : undefined;
  if (result.state === "resolved") clearApprovalNoteDraft(id);
  // The exact Main event can arrive before the invoke promise. Do not replace
  // that already-confirmed outcome with a later transport/readback error.
  if (decided.has(id)) {
    const previous = actions.get(id);
    const durableConsent = result.receipt?.durableConsent ?? previous?.durableConsent;
    if (durableConsent && durableConsent.status !== "persisted") {
      actions.set(id, {
        phase: "terminal",
        decision: previous?.decision ?? decision,
        resolvedDecision: result.receipt?.resolvedDecision ?? previous?.resolvedDecision,
        durableConsent,
      });
    } else {
      actions.delete(id);
    }
    queue = queue.filter((item) => item.id !== id);
    emit();
    return;
  }
  if (result.state === "resolved") {
    decided.add(id);
    const durableConsent = result.receipt.durableConsent;
    if ((durableConsent && durableConsent.status !== "persisted") || noteFailure) {
      actions.set(id, {
        phase: "terminal",
        decision,
        resolvedDecision: result.receipt.resolvedDecision,
        ...(durableConsent && durableConsent.status !== "persisted" ? { durableConsent } : {}),
        ...(noteFailure ? { noteFailure } : {}),
      });
      // Retain the card until the user acknowledges that the current choice
      // ran but the durable rule was not committed, or the room did not take the line.
    } else {
      queue = queue.filter((item) => item.id !== id);
      actions.delete(id);
    }
    emit();
    return;
  }
  if (result.state === "pending") {
    actions.set(id, { phase: "retryable", decision });
    emit();
    return;
  }
  if (result.state === "terminal") {
    actions.set(id, {
      phase: "terminal",
      decision,
      terminalStatus: result.receipt.status === "expired" ? "expired" : "conflict",
      resolvedDecision: result.receipt.resolvedDecision,
      durableConsent: result.receipt.durableConsent,
    });
    emit();
    return;
  }
  actions.set(id, { phase: "unknown", decision });
  emit();
}

/**
 * 사용자의 답. exact Main receipt 전에는 큐에서 지우지 않는다. false/reject/응답 유실은
 * resolution ledger + pending queue를 재조회하고, 실제 미적용이면 같은 카드를 복구한다.
 */
export async function decideToolApproval(id: string, decision: ToolApprovalDecision, rawNote?: string): Promise<void> {
  const previous = actions.get(id);
  if (decided.has(id) || (previous && previous.phase !== "retryable")) return;
  // "No, and do this instead": only a refusal carries the owner's line (an empty or whitespace line is no line).
  const note = decision === "deny" ? cleanApprovalNote(rawNote) : undefined;
  const api = ipc();
  if (!api) {
    actions.set(id, { phase: "unknown", decision, ...(note !== undefined ? { note } : {}) });
    emit();
    return;
  }
  actions.set(id, { phase: "submitting", decision, ...(note !== undefined ? { note } : {}) });
  emit();
  const result = await commitToolApprovalDecision(api, id, decision, note);
  applyDecisionResult(id, decision, result);
}

/** Outcome-unknown 상태에서 결정을 다시 보내지 않고 Main 원장만 재조회한다. */
export async function refreshToolApprovalDecision(id: string): Promise<void> {
  const previous = actions.get(id);
  if (!previous || previous.phase === "submitting") return;
  const api = ipc();
  if (!api) return;
  actions.set(id, { ...previous, phase: "submitting" });
  emit();
  const result = await reconcileToolApprovalDecision(api, id, previous.decision);
  applyDecisionResult(id, previous.decision, result);
}

/** 만료·다른 표면의 결정처럼 이미 terminal인 카드만 사용자가 닫는다. */
export function dismissToolApproval(id: string): void {
  if (actions.get(id)?.phase !== "terminal") return;
  clearApprovalNoteDraft(id);
  decided.add(id);
  actions.delete(id);
  queue = queue.filter((item) => item.id !== id);
  emit();
}

/*
 * "지금 화면에 보이는 대화" 등록 — 대화 화면이 마운트되면 자기 chatId 를 올려 둔다.
 * 전역 배지는 여기 없는 대화의 요청만 세고, 여기 있는 대화의 요청은 그 대화가 인라인으로
 * 그린다. 같은 대화를 두 화면이 동시에 보여도 각자 그리는 것은 무해하다(답은 한 번).
 */
export function markChatVisible(chatId: string | null | undefined): () => void {
  if (!chatId) return () => {};
  visibleChats.set(chatId, (visibleChats.get(chatId) ?? 0) + 1);
  emit();
  return () => {
    const n = (visibleChats.get(chatId) ?? 1) - 1;
    if (n <= 0) visibleChats.delete(chatId); else visibleChats.set(chatId, n);
    emit();
  };
}
/**
 * the conversation a request is for. Main stamped it when it made the request (the stamp's chat; one function for every surface); a Main
 * that does not stamp yet (older build) leaves the request's own chatId. null = a request of no conversation: no conversation pane draws it.
 */
export function toolApprovalChatOf(request: Pick<ToolApprovalRequestEvent, "chatId" | "scope">): string | null {
  if (request.scope) return request.scope.chat ?? null;
  return request.chatId ?? null;
}
/** The one renderer test "is this request this conversation's card" (the pane's own pick of a slot is lib/composer-decision-target.ts). */
export function toolApprovalIsForChat(request: Pick<ToolApprovalRequestEvent, "chatId" | "scope">, chatId: string | null | undefined): boolean {
  const owner = toolApprovalChatOf(request);
  return !!chatId && owner !== null && owner === chatId;
}
/** 요청을 인라인으로 그릴 대화가 지금 화면에 없는가(→ 배지 대상). */
export function needsBadge(request: ToolApprovalRequestEvent, visible: ReadonlySet<string>): boolean {
  const owner = toolApprovalChatOf(request);
  return !(owner && visible.has(owner));
}

/**
 *
 * 보고 있던 요청 id 를 붙들고, 그 요청이 답으로 사라지면 같은 자리의 다음 요청을 즉시 보여 준다 (쌓지 않는다).
 */
export interface ApprovalDeck<T> {
  current: T | null;
  /** 0부터. */
  index: number;
  total: number;
  next: () => void;
  prev: () => void;
}
export function useApprovalDeck<T extends { id: string }>(items: readonly T[]): ApprovalDeck<T> {
  const [pinned, setPinned] = useState<string | null>(null);
  const lastIndex = useRef(0);
  const found = pinned ? items.findIndex((item) => item.id === pinned) : -1;
  const index = items.length === 0 ? 0 : found >= 0 ? found : Math.min(lastIndex.current, items.length - 1);
  lastIndex.current = index;
  const count = items.length;
  const go = useCallback((step: number) => {
    if (count < 2) return;
    setPinned(items[(index + step + count) % count].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, index, items]);
  return {
    current: items[index] ?? null,
    index,
    total: count,
    next: useCallback(() => go(1), [go]),
    prev: useCallback(() => go(-1), [go]),
  };
}
