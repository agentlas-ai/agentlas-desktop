"use client";

import { ComposerDecisionPortal, decisionKeysBelongHere } from "./ComposerDecisionPortal";

// 에이전트의 **동기 질문** 시트 — 도구가 답을 기다리는 질문이다.
//
// 기존 ChatQuestionSheet 는 `<<agentlas-ask>>` 펜스를 그린다: 답이 다음 채팅 메시지로
// 가고 실행은 이미 끝나 있다. 대화에서는 자연스럽지만 **도구로는 쓸 수 없다** — 도구는
// 결과를 받아 다음 단계로 가야 한다. 이 시트가 답을 돌려주면 그 자리에서 실행이 이어진다.
//
// 형태는 BrowserActionApprovalSheet 와 같은 규칙(큐 + 만료 + 창 없으면 애초에 안 옴).
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { usePathname } from "next/navigation";
import { useT } from "@/lib/i18n";
import { QuestionCardFrame } from "@/components/decision/QuestionCardHost";
import { ASK_ACTION_COPY } from "@shared/ask-action-bar";
import { clearAskUserDraft, loadAskUserDraft, saveAskUserDraft } from "@/lib/ask-user-draft";
import { ipc } from "@/lib/ipc";
import { askUserQueueSnapshot, removeAskUserRequest, useAskUserQueue } from "@/lib/ask-user-queue";
import { useOrphanAttentionRevealed } from "@/lib/attention";
import { useToolApprovals } from "@/lib/tool-approvals";
import { roomOfChat } from "@/lib/room-children";
import { firstRequestPerOwner } from "@/lib/composer-decision-target";
import type { AskUserRequestEvent } from "@/lib/types";

export function AskUserSheet() {
  const queue = useAskUserQueue();
  const orphansRevealed = useOrphanAttentionRevealed();
  const { visible } = useToolApprovals();
  const onScreen = (item: AskUserRequestEvent): boolean => item.chatId ? visible.has(item.chatId) : orphansRevealed;
  // One card per conversation on screen (a room and its member sessions count as one), each drawn in its own conversation's composer.
  const cards = firstRequestPerOwner(queue.filter(onScreen), (chatId) => roomOfChat(chatId));
  return <>{cards.map((request) => <AskUserCard key={request.requestId} req={request} />)}</>;
}

/** The whole address, with the part that says whose page it is standing out. */
function linkParts(link: string | undefined): { before: string; host: string; after: string } | null {
  if (!link) return null;
  try {
    const { protocol, host } = new URL(link);
    return { before: `${protocol}//`, host, after: link.slice(protocol.length + 2 + host.length) };
  } catch { return { before: "", host: link, after: "" }; }
}

function AskUserCard({ req }: { req: AskUserRequestEvent }) {
  const pathname = usePathname();
  const { locale } = useT();
  const ko = locale === "ko";
  const oneRoute = pathname.startsWith("/one");
  const cardRef = useRef<HTMLDivElement>(null);
  const attemptsRef = useRef(new Map<string, symbol>());
  const [submission, setSubmission] = useState<{
    requestId: string;
    value: string | null;
    pending: boolean;
    error?: "unavailable" | "ended";
  } | null>(null);
  const [draftValue, setDraftValue] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const isLive = (requestId: string): boolean => askUserQueueSnapshot().some((item) => item.requestId === requestId);

  useEffect(() => {
    setDraftValue(loadAskUserDraft(req) ?? "");
    setNow(Date.now());
    const tick = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => {
      window.clearInterval(tick);
    };
  }, [req]);

  const answer = async (value: string | null) => {
    const requestId = req.requestId;
    if (!isLive(requestId) || attemptsRef.current.has(requestId)) return;
    const attempt = Symbol(requestId);
    attemptsRef.current.set(requestId, attempt);
    setSubmission({ requestId, value, pending: true });
    try {
      const api = ipc();
      if (typeof api?.confirm?.submitAskUserAnswer !== "function") throw new Error("ask_bridge_unavailable");
      const accepted = await api.confirm.submitAskUserAnswer(requestId, value);
      if (attemptsRef.current.get(requestId) !== attempt || !isLive(requestId)) return;
      if (accepted === true) {
        clearAskUserDraft(req);
        setDraftValue("");
        removeAskUserRequest(requestId);
      } else {
        // Main returns false only when this request is no longer pending. It
        // exposes no Desktop pending-list API; do not invent an accepted reply
        // or replay it into a different request. Keep the draft for the user.
        setSubmission((current) => current?.requestId === requestId
          ? { ...current, pending: false, error: "ended" } : current);
      }
    } catch {
      if (attemptsRef.current.get(requestId) !== attempt || !isLive(requestId)) return;
      setSubmission((current) => current?.requestId === requestId
        ? { ...current, pending: false, error: "unavailable" } : current);
    } finally {
      if (attemptsRef.current.get(requestId) === attempt) attemptsRef.current.delete(requestId);
    }
  };

  const dismiss = () => {
    const requestId = req.requestId;
    // A close is a real null answer, not a renderer-only dismissal. Keep the
    // request mounted until Main acknowledges it so a bridge failure cannot
    // silently leave the runtime waiting with no visible way to retry.
    if (attemptsRef.current.has(requestId)) return;
    // Main explicitly reported that this request ended elsewhere. It is safe
    // to clear this stale card locally; no answer is still waiting for it.
    if (submission?.requestId === requestId && submission.error === "ended") {
      clearAskUserDraft(req);
      setDraftValue("");
      removeAskUserRequest(requestId);
      return;
    }
    void answer(null);
  };

  /*
   * ★대화상자는 Escape 로 닫혀야 한다 (실측 2026-09-08).
   *   이 화면에는 Escape 처리가 없어 나가는 길이 마우스뿐이었다.
   *   모달은 어디서나 같은 방법으로 닫혀야 한다.
   */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.metaKey || event.ctrlKey || event.altKey) return;
      // Several conversations may each hold a card: Esc closes the one in the pane that holds the focus, not all of them.
      if (!decisionKeysBelongHere(cardRef.current, event.target)) return;
      event.stopPropagation();
      dismiss();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [dismiss, req]);
  const currentSubmission = submission?.requestId === req.requestId ? submission : null;
  const updateDraft = (value: string) => {
    setDraftValue(value);
    if (req.allowFreeText) saveAskUserDraft(req, value);
  };

  const secondsLeft = Math.max(0, Math.ceil((req.expiresAt - now) / 1_000));
  const copy = ASK_ACTION_COPY[ko ? "ko" : "en"];
  const minutesLeft = Math.floor(secondsLeft / 60);
  const timeLeft = minutesLeft > 0
    ? (ko ? `${minutesLeft}분 ${secondsLeft % 60}초` : `${minutesLeft}m ${secondsLeft % 60}s`)
    : (ko ? `${secondsLeft}초` : `${secondsLeft}s`);
  /*
   * 제출(⌘↵)은 적은 답이 있으면 그 글을, 없으면 강조된 보기(첫 보기 = 추천)를 보낸다 — Claude Code 카드에서 추천이 기본 선택인 것과 같다.
   * 보기를 누르면 예전처럼 그 자리에서 답이 된다. 건너뛰기는 예전 닫기와 같은 null 답이다.
   */
  const typedAnswer = req.allowFreeText ? draftValue.trim() : "";
  const defaultOption = req.options[0]?.label ?? null;
  const submitValue = typedAnswer || defaultOption;
  const pending = Boolean(currentSubmission?.pending);
  const link = linkParts(req.link);

  /*
   * 오너 지시 2026-08-24: 묻는 자리는 앱 어디서나 한 모양이다.
   * 규격은 docs/DESIGN-ASK-CARD.md.
   */
  return (
    <ComposerDecisionPortal enabled chatId={req.chatId}>
    <div
      ref={cardRef}
      data-composer-decision-card="true"
      className={`aus ${oneRoute ? "aus-one" : ""}`}
      role="dialog"
      aria-modal="false"
      aria-label={ko ? "확인이 필요합니다" : "Your input is needed"}
      style={oneRoute ? ({ "--agentlas-composer-width": "720px" } as CSSProperties) : undefined}
    >
      {/* 카드의 겉모양(테두리·그림자·여백)은 AskCard 하나가 정한다 — 예전에는 여기서 한 겹을 더 씌워 테두리가 둘이었다. */}
      <QuestionCardFrame
        source="ask-user"
        key={req.requestId}
        title={req.askedBy ? `${req.askedBy} · ${req.question}` : req.question}
        locale={ko ? "ko" : "en"}
        options={req.options.map((option, index) => ({
          id: option.label,
          title: option.label,
          note: option.description ?? undefined,
          active: currentSubmission ? currentSubmission.value === option.label : !typedAnswer && index === 0,
          disabled: currentSubmission?.pending,
        }))}
        // "Other" is one choice among others; a question with none is simply written in.
        otherOption={req.allowFreeText && req.options.length > 0 ? {
          title: copy.other,
          note: copy.otherNote,
        } : undefined}
        freeText={draftValue}
        onFreeTextChange={updateDraft}
        onChoose={(id) => { void answer(id); }}
        onClose={dismiss}
        closeLabel={ko ? "건너뛰기 — 에이전트에게 '답하지 않음'을 보냅니다" : "Skip - tells the agent you did not answer"}
        collapsible
        footer={req.allowFreeText ? {
          placeholder: ko ? "직접 답하기" : "Answer in your own words",
          skipLabel: copy.skip,
          submitLabel: copy.submitSingle,
          hasSelection: false,
          // 단추는 아래 동작 줄이 맡는다. 입력칸의 Enter 는 예전처럼 적은 답을 보내고, 비었으면 건너뛴다.
          hideButton: true,
          onSkip: (text) => { void answer(text ? text : null); },
        } : undefined}
        actionRow={{
          hint: ko ? `${timeLeft} 뒤 답하지 않은 것으로 넘어갑니다` : `Skips itself in ${timeLeft}`,
          secondary: { id: "skip", label: copy.skip, disabled: pending },
          primary: { id: "submit", label: copy.submitSingle, disabled: pending || submitValue === null },
          onAction: (id) => {
            if (id === "skip") { dismiss(); return; }
            if (submitValue !== null) void answer(submitValue);
          },
        }}
        statusLabel={copy.needsInput}
      >
        {link && <p className="aus-link" data-ask-link="true"><span>{link.before}</span><strong>{link.host}</strong><span>{link.after}</span></p>}
        {currentSubmission?.pending && <p role="status">{currentSubmission.value === null
          ? (ko ? "질문을 닫는 중…" : "Closing the question…")
          : (ko ? "답변 전달 중…" : "Sending answer…")}</p>}
        {currentSubmission?.error && <p role="alert">
          {currentSubmission.error === "ended"
            ? (ko ? "이 질문은 이미 종료되었거나 다른 곳에서 답변되었습니다. 입력은 남겨 두었습니다. 닫고 현재 질문을 확인해 주세요."
              : "This question has ended or was answered elsewhere. Your draft is still here. Close it and check the current question.")
            : (ko ? "답변을 전달했는지 확인하지 못했습니다. 선택하거나 입력한 답변을 다시 보내 주세요."
              : "The answer was not acknowledged. Choose or submit your draft again to retry.")}
        </p>}
      </QuestionCardFrame>
      <style jsx>{`
        /* Without a composer slot (a chat-less question on a non-chat page) there is no
           composer to line up with; window-centred fell left of the content column. Sit in
           the badge column instead. Inside the slot the shared composer rule resets this. */
        .aus {
          position: fixed;
          right: 84px;
          bottom: 64px;
          z-index: 95;
          width: min(440px, calc(100vw - 32px));
          max-width: calc(100vw - 32px);
        }
        @media (max-width: 600px) {
          .aus { right: 16px; left: 16px; width: auto; }
        }
        .aus-link {
          margin: 0;
          max-height: 6.5em;
          overflow-y: auto;
          overflow-wrap: anywhere;
          user-select: text;
          font-size: 12px;
          line-height: 1.6;
          color: var(--rd-ink-3);
        }
        .aus-link strong { font-weight: 600; color: var(--rd-ink); }
        .aus-top {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .aus-tag {
          font-size: 11px;
          font-weight: 600;
          padding: 3px 8px;
          border-radius: 999px;
          background: var(--info-soft);
          color: var(--info);
        }
        .aus-one .aus-tag {
          background: var(--accent-soft);
          color: var(--accent-strong);
        }
        .aus-by {
          font-size: 11.5px;
          opacity: 0.6;
        }
        .aus-question {
          font-size: 14px;
          line-height: 1.5;
          white-space: pre-wrap;
        }
        .aus-options {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .aus-option {
          text-align: left;
          padding: 9px 11px;
          border-radius: 10px;
          border: 1px solid var(--rd-hair, rgba(255, 255, 255, 0.14));
          background: transparent;
          color: inherit;
          cursor: pointer;
          display: flex;
          flex-direction: column;
          gap: 2px;
        }
        .aus-option:hover {
          border-color: rgba(120, 170, 255, 0.5);
        }
        .aus-option-label {
          font-size: 13px;
          font-weight: 600;
        }
        .aus-option-desc {
          font-size: 11.5px;
          opacity: 0.65;
        }
        .aus-free {
          display: flex;
          gap: 6px;
        }
        .aus-input {
          flex: 1;
          padding: 8px 10px;
          border-radius: 9px;
          border: 1px solid var(--rd-hair, rgba(255, 255, 255, 0.14));
          background: transparent;
          color: inherit;
          font-size: 13px;
        }
        .aus-send {
          padding: 8px 12px;
          border-radius: 9px;
          border: none;
          background: var(--accent);
          color: var(--white);
          font-size: 12.5px;
          cursor: pointer;
        }
        .aus-send:disabled {
          opacity: 0.4;
          cursor: default;
        }
        .aus-foot {
          display: flex;
          align-items: center;
          justify-content: space-between;
        }
        .aus-note {
          font-size: 11.5px;
          opacity: 0.6;
        }
        .aus-skip {
          background: none;
          border: none;
          color: inherit;
          opacity: 0.6;
          font-size: 12px;
          cursor: pointer;
          padding: 4px 2px;
        }
      `}</style>
    </div>
    </ComposerDecisionPortal>
  );
}
