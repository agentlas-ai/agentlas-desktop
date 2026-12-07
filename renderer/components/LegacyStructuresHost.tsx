"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PopupAction, PopupFrame } from "@/components/Popup";
import { IconAlertTriangle, IconCheck, IconLayers, IconTrash } from "@/components/Icon";
import { useT } from "@/lib/i18n";
import { ipc } from "@/lib/ipc";
import { confirmPopup } from "@/lib/popup";
import { announceLegacyStructuresChanged, legacyStructureFailureCode, legacyStructureFailureReason, onLegacyStructuresOpen } from "@/lib/legacy-structures";
import type { LegacyStructureSummary } from "@shared/types";

/** Shown once per app launch (the window's session), for every account that has an undecided old structure. */
const SHOWN_THIS_LAUNCH_KEY = "agentlas:legacy-structures-shown";
const FIRST_LOOK_DELAY_MS = 2500;

type Outcome = { converted: number; deleted: number; failures: Array<{ name: string; reason: string }> };

function shownThisLaunch(): boolean {
  try { return window.sessionStorage.getItem(SHOWN_THIS_LAUNCH_KEY) === "1"; } catch { return false; }
}
function markShownThisLaunch(): void {
  try { window.sessionStorage.setItem(SHOWN_THIS_LAUNCH_KEY, "1"); } catch { /* Once per window load is still the fallback below. */ }
}

/**
 * Pre-2.0 team structures cannot be used in Agentlas 2.0. The owner picks Convert (members become agents, the team becomes a group Agent Chat room)
 * or Delete (the team, its members and their memory). Closing the popup is "decide later": nothing changes and it comes back next launch.
 * Main does the work (electron/agents/legacy-structures.ts); this only asks, and says what happened.
 */
export function LegacyStructuresHost() {
  const { locale } = useT();
  const ko = locale === "ko";
  const [structures, setStructures] = useState<LegacyStructureSummary[] | null>(null);
  const [busy, setBusy] = useState<"" | "convert" | "delete">("");
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const autoChecked = useRef(false);

  const load = useCallback(async (): Promise<LegacyStructureSummary[]> => {
    const bridge = ipc()?.agents;
    if (!bridge?.legacyStructures) return [];
    try { const list = await bridge.legacyStructures(); return Array.isArray(list) ? list : []; } catch { return []; }
  }, []);

  // The automatic look: once per launch, a moment after the shell is up so it never competes with start-up work.
  useEffect(() => {
    if (autoChecked.current || shownThisLaunch()) return;
    autoChecked.current = true;
    const timer = window.setTimeout(() => {
      void load().then((list) => {
        if (list.length === 0) return;
        markShownThisLaunch();
        setOutcome(null);
        setStructures(list);
      });
    }, FIRST_LOOK_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [load]);

  // The Agents page line.
  useEffect(() => onLegacyStructuresOpen(() => {
    void load().then((list) => { if (list.length > 0) { markShownThisLaunch(); setOutcome(null); setStructures(list); } });
  }), [load]);

  const close = () => { if (busy) return; setStructures(null); setOutcome(null); };
  if (structures === null && outcome === null) return null;

  const nameOf = (item: LegacyStructureSummary) => (ko ? item.name : item.nameEn || item.name);

  async function run(mode: "convert" | "delete") {
    const bridge = ipc()?.agents;
    if (!bridge || !structures || busy) return;
    if (mode === "delete") {
      const sure = await confirmPopup(
        ko ? "팀과 구성원을 지울까요?\n구성원의 기억도 함께 지워지고, 되돌릴 수 없어요."
          : "Delete these teams and their members?\nTheir memory is erased too, and this cannot be undone.",
        { locale, tone: "danger", confirmLabel: ko ? "삭제" : "Delete", title: ko ? "삭제 확인" : "Confirm delete" },
      );
      if (!sure) return;
    }
    setBusy(mode);
    const result: Outcome = { converted: 0, deleted: 0, failures: [] };
    const left: LegacyStructureSummary[] = [];
    for (const item of structures) {
      try {
        if (mode === "convert") { await bridge.convertLegacyStructure(item.id, item.type); result.converted += 1; }
        else { await bridge.deleteLegacyStructure(item.id, item.type); result.deleted += 1; }
      } catch (failure) {
        left.push(item);
        result.failures.push({ name: nameOf(item), reason: legacyStructureFailureReason(legacyStructureFailureCode(failure), ko) });
      }
    }
    setBusy("");
    announceLegacyStructuresChanged();
    // What is still undecided stays listed so the owner can try again or choose the other way.
    const remaining = await load();
    setStructures(remaining.length > 0 && result.failures.length > 0 ? remaining : []);
    setOutcome(result);
  }

  const list = structures ?? [];
  const finished = outcome !== null && (list.length === 0 || outcome.failures.length === 0);
  const resultLine = outcome && (() => {
    const parts: string[] = [];
    if (outcome.converted > 0) parts.push(ko ? `${outcome.converted}개를 2.0 구조로 바꿨어요.` : `Converted ${outcome.converted} to the 2.0 structure.`);
    if (outcome.deleted > 0) parts.push(ko ? `${outcome.deleted}개를 삭제했어요.` : `Deleted ${outcome.deleted}.`);
    return parts.join(" ");
  })();

  return <PopupFrame
    title={ko ? "2.0에서 쓰지 않는 옛 팀 구조가 있어요" : "Some old team structures are no longer used in 2.0"}
    icon={<IconLayers size={20} />} closeLabel={ko ? "닫기" : "Close"} onClose={close} busy={Boolean(busy)}
    dataAttributes={{ "data-testid": "legacy-structures-popup" }}
    footer={finished
      ? <PopupAction primary icon={<IconCheck size={16} />} onClick={close}>{ko ? "확인" : "OK"}</PopupAction>
      : <>
        <PopupAction danger icon={<IconTrash size={16} />} disabled={Boolean(busy)} onClick={() => void run("delete")}>{busy === "delete" ? (ko ? "삭제하는 중" : "Deleting") : (ko ? "삭제" : "Delete")}</PopupAction>
        <PopupAction primary icon={<IconLayers size={16} />} disabled={Boolean(busy)} onClick={() => void run("convert")}>{busy === "convert" ? (ko ? "바꾸는 중" : "Converting") : (ko ? "2.0 구조로 바꾸기" : "Convert to 2.0")}</PopupAction>
      </>}>
    {resultLine && <p role="status" style={{ margin: 0, fontSize: 13, lineHeight: 1.6 }}>{resultLine}</p>}
    {outcome && outcome.failures.length > 0 && <ul role="alert" style={{ margin: 0, paddingLeft: 18, fontSize: 12, lineHeight: 1.6, color: "var(--danger)" }}>
      {outcome.failures.map((failure, index) => <li key={index}><IconAlertTriangle size={12} /> {failure.name}: {failure.reason}</li>)}
    </ul>}
    {!finished && <>
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.7 }} data-testid="legacy-structures-list">
        {list.map((item) => <li key={`${item.type}:${item.id}`}>{nameOf(item)} <span style={{ color: "var(--muted-deep)" }}>{ko ? `(구성원 ${item.memberCount}명)` : `(${item.memberCount} ${item.memberCount === 1 ? "member" : "members"})`}</span></li>)}
      </ul>
      <p style={{ margin: 0, fontSize: 12, lineHeight: 1.6, color: "var(--muted-deep)" }}>
        {ko ? "2.0 구조로 바꾸기: 구성원은 각자 에이전트로 남고, 팀은 같은 이름의 에이전트 채팅방이 됩니다."
          : "Convert to 2.0: members stay as separate agents, and the team becomes an agent chat room with the same name."}
      </p>
      <p style={{ margin: 0, fontSize: 12, lineHeight: 1.6, color: "var(--muted-deep)" }}>
        {ko ? "삭제: 팀과 구성원, 그 기억을 지웁니다." : "Delete: removes the team, its members and their memory."}
      </p>
    </>}
  </PopupFrame>;
}
