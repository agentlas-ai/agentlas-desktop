import { useRef, useState } from "react";
import { batchIssue } from "@shared/agents-chat";
import { PopupAction } from "@/components/Popup";
import { IconArrowUp } from "@/components/Icon";
import s from "./room.module.css";

export function BatchQuestions({ ko, initial, regular, remember, busy, available, submit }: {
  ko: boolean; initial: string; regular: string; remember: (text: string) => void;
  busy: boolean; available: boolean; submit: (questions: string[]) => void;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(initial);
  const edit = (value: string) => { setText(value); remember(value); };
  const t = (a: string, b: string) => ko ? a : b;
  // Keep the raw draft intact. Each preview item selects its original line for editing.
  const lines = [];
  for (const match of text.matchAll(/[^\r\n\u2028\u2029]+/gu)) {
    const line = match[0].trim();
    if (line) lines.push({ line, at: match.index, length: match[0].length });
    if (lines.length > 6) break;
  }
  const questions = lines.map(row => row.line);
  const issue = batchIssue(questions);
  const warnings = {
    count: t("질문은 2~6개까지 보낼 수 있어요.", "Enter 2–6 questions."),
    duplicate: t("같은 질문이 두 번 들어 있어요. 중복된 줄을 수정해 주세요.", "Edit or remove the repeated question."),
    length: t("모든 질문을 합해 4,000자 이내로 줄여 주세요.", "Keep the questions to 4,000 characters or fewer in total."),
    line: t("질문에 사용할 수 없는 문자가 있어요.", "A question contains an unsupported character."),
  };
  const ready = available && !issue && !busy;
  const count = questions.length;
  return <div className={s.batch}>
    <p className={s.help} id="batch-help">{t(
      "한 줄에 한 질문씩 2~6개를 입력하세요. 빈 줄은 건너뛰어요. @이름으로 답변할 에이전트를 지정해도 질문은 모두에게 보여요.",
      "Enter 2–6 questions, one per line. Blank lines are skipped. Use @name to choose who answers. Everyone sees the questions.",
    )}</p>
    <textarea ref={input} data-popup-autofocus aria-label={t("질문 목록", "Questions")} aria-describedby="batch-help"
      value={text} rows={5} readOnly={busy} onChange={event => edit(event.target.value)}
      placeholder={t("질문을 여기에 붙여넣으세요", "Paste your questions here")}
      onKeyDown={event => {
        if (event.key !== "Enter" || event.nativeEvent.isComposing || (!event.metaKey && !event.ctrlKey)) return;
        event.preventDefault();
        if (ready && !event.repeat) submit(questions);
      }} />
    {!text && /[\r\n\u2028\u2029]/.test(regular) && <button type="button" className={s.source}
      disabled={busy} onClick={() => { edit(regular); input.current?.focus(); }}>
      {t("입력 중인 초안 복사", "Copy current draft here")}
    </button>}
    {!available ? <p role="alert" className={s.help}>{t("지금은 이 방에 여러 질문을 보낼 수 없어요.", "Batch sending is unavailable in this room.")}</p>
      : issue && count > 0 && <p role="status" className={s.help}>{warnings[issue]}</p>}
    {count > 0 && count <= 6 && <>
      <div className={s.batchHeading}><strong>{t("미리보기", "Preview")}</strong>
        <small>{questions.reduce((n, line) => n + line.length, 0).toLocaleString()} / 4,000</small>
      </div>
      <ol className={s.batchPreview}>
        {lines.map(({ line, at, length }, index) => <li key={index}><button type="button"
          title={t("이 줄 수정", "Edit this line")} disabled={busy} onClick={() => {
            input.current?.focus(); input.current?.setSelectionRange(at, at + length);
          }}>
          <span>{index + 1}</span><bdi>{line}</bdi>
        </button></li>)}
      </ol>
    </>}
    <PopupAction primary aria-keyshortcuts="Meta+Enter Control+Enter" disabled={!ready} icon={<IconArrowUp size={16} />} onClick={() => submit(questions)}>
      {busy ? t("보내는 중…", "Sending…") : issue ? t("함께 보내기", "Send together")
        : t(`질문 ${count}개 보내기`, `Send ${count} questions`)}
    </PopupAction>
  </div>;
}
