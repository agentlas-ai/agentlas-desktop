"use client";

import { useEffect, useRef, useState } from "react";
import type { OneActivityItem } from "@/lib/one-activity";
import { ipc } from "@/lib/ipc";
import { IconMonitor } from "@/components/Icon";
import { latestScreenAction, type ScreenAction as Action } from "@/lib/screen-action";
import styles from "./ScreenActivity.module.css";

function caption({name, mode, item}: Action, ko: boolean, live: boolean, stopped: boolean) {
  if (stopped || item.status === "cancelled") return ko ? "화면 작업 중단" : "Screen activity stopped";
  if (item.status === "failed" || item.tool?.isError) return ko ? "화면 작업 실패" : "Screen action failed";
  if (!live && item.status !== "completed") return ko ? "화면 작업" : "Screen activity";
  const pick = (doing: string, done: string, en: string, past: string) => ko ? (live ? doing : done) : (live ? en : past);
  if (name === "browser_navigate") return pick("페이지 여는 중", "페이지 열었음", "Opening the page", "Opened the page");
  if (name === "browser_take_screenshot") return pick("화면 캡처 중", "화면 캡처함", "Capturing the page", "Captured the page");
  if (name.endsWith("click")) return pick("항목 선택 중", "항목 선택함", "Selecting an item", "Selected an item");
  if (/^(browser_type|browser_fill_form|type_text|set_value)$/u.test(name)) return pick("내용 입력 중", "내용 입력함", "Entering text", "Entered text");
  return mode === "browser" ? pick("페이지 확인 중", "페이지 확인함", "Inspecting the page", "Reviewed the page")
    : pick("앱 화면 확인 중", "앱 화면 확인함", "Inspecting the app window", "Reviewed the app window");
}

type Props = { step?: string; chatId: string; runId: string; items: readonly OneActivityItem[]; ko: boolean; active: boolean; stopped: boolean };
export function ScreenActivity(props: Props) {
  const action = latestScreenAction(props.items);
  if (!action) return null;
  const { item, latest, ...scope } = action;
  return <Card key={scope.mode + String(scope.linked)} {...props} action={action}
    eligible={props.active && latest && !props.stopped && !item.tool?.isError && (item.status === "running" || item.status === "completed")} />;
}

type Source = { id: string; name: string };
function Card({ step, chatId, runId, ko, stopped, action, eligible }: Props & {action: Action; eligible: boolean}) {
  const { item, mode, linked } = action;
  const browser = mode === "browser";
  const until = Date.parse(item.completedAt || item.updatedAt || item.observedAt) + (item.status === "running" ? 300000 : 15000);
  const [, refresh] = useState(0);
  const live = eligible && Date.now() < until;
  const [windows, setWindows] = useState<Source[]>();
  const [selected, select] = useState<Source>();
  const [picture, setPicture] = useState<{id: string; src: string}>();
  const [visible, setVisible] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const safe = !stopped && !item.tool?.isError && item.status !== "failed" && item.status !== "cancelled";
  const src = safe && picture?.id === item.id ? picture.src : undefined;
  const large = live && !!src;
  const title = live && step?.trim() ? step.trim().slice(0, 180) : caption(action, ko, live, stopped);
  const app = browser ? (ko ? "브라우저" : "Browser") : (ko ? "컴퓨터" : "Computer");
  useEffect(() => {
    if (!live) { setWindows(undefined); select(undefined); return; }
    const timer = setTimeout(() => refresh(n => n + 1), Math.max(1, until - Date.now() + 1));
    let near = false;
    const update = () => setVisible(near && !document.hidden);
    const observer = new IntersectionObserver(([entry]) => { near = entry.isIntersecting; update(); });
    observer.observe(card.current!);
    document.addEventListener("visibilitychange", update);
    return () => { clearTimeout(timer); observer.disconnect(); document.removeEventListener("visibilitychange", update); };
  }, [live, until]);

  useEffect(() => {
    const api = ipc();
    if (!api || !live || !visible || (browser ? !linked : !selected)) return;
    let disposed = false, timer: ReturnType<typeof setTimeout>;
    async function sample() {
      let data: string | undefined;
      try {
        if (browser) {
          if (item.status === "running" && action.name === "browser_navigate") return;
          const frame = await api!.browser.captureTaskFrame(chatId, runId);
          if (frame.previewRunId === runId && frame.available && !frame.error && frame.dataUrl?.startsWith("data:image/jpeg;base64,")) data = frame.dataUrl;
        } else if (selected) {
          const frame = await api!.computerUse.capturePreview(selected.id, {mode: "window"});
          const same = frame.sources.some(w => w.kind === "window" && w.id === selected.id && w.name === selected.name);
          if (same && frame.captureMode === "window" && frame.selectedSourceId === selected.id && !frame.error && frame.dataUrl?.startsWith("data:image/png;base64,")) data = frame.dataUrl;
        }
      } catch { /* A failed read also removes the previous image. */ }
      if (disposed) return;
      setPicture(data ? {id: item.id, src: data} : undefined);
      if (!browser && !data) { select(undefined); setWindows([]); return; }
      timer = setTimeout(sample, 2000);
    }
    void sample();
    return () => { disposed = true; clearTimeout(timer); };
  }, [browser, chatId, runId, live, visible, linked, selected, item.id, item.status, action.name]);

  async function chooseWindow() {
    setPicture(undefined); select(undefined);
    try {
      const result = await ipc()?.computerUse.capturePreview(undefined, {mode:"window"});
      setWindows(result?.sources.filter(w => w.kind === "window" && !/(password|keychain|login|sign in|billing|payment|api key|비밀번호|로그인|결제)/iu.test(w.name)) ?? []);
    } catch { setWindows([]); }
  }
  const icon = (small: boolean) => browser && linked
    ? <img className={styles.icon} width={small ? 12 : 20} height={small ? 12 : 20} src="/brand/browser/chrome.png" alt="" />
    : <IconMonitor size={small ? 13 : 20} />;
  return <div className={styles.card} ref={card} data-screen-activity={mode} data-large={large}>
    <div className={styles.head}>
      {!large && src ? <img className={styles.thumb} alt="" src={src} /> : icon(false)}
      <div className={styles.copy}>
        <div className={styles.title}>{title}</div>
        <div className={styles.app}>{!large && src && icon(true)}{live ? (ko ? app + " 사용 중" : "Using " + app) : app}</div>
      </div>
      {!browser && live && (selected
        ? <button type="button" onClick={() => { select(undefined); setWindows(undefined); setPicture(undefined); }}>{ko ? "숨기기" : "Hide"}</button>
        : <button type="button" onClick={chooseWindow}>{ko ? "창 선택" : "Choose window"}</button>)}
    </div>
    {!browser && live && windows && !selected && (windows.length
      ? <select aria-label={ko ? "미리 볼 창" : "Window to preview"} value="" onChange={e => select(windows.find(w => w.id === e.target.value))}>
          <option value="" disabled>{ko ? "이 기기에서 미리 볼 창 선택" : "Choose a window on this device"}</option>
          {windows.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      : <span>{ko ? "미리 볼 수 있는 창이 없습니다" : "No window available"}</span>)}
    {large && <img className={styles.preview} src={src} alt={ko ? app + " 미리보기" : app + " preview"} />}
  </div>;
}
