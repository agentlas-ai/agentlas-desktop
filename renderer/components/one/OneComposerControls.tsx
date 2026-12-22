"use client";

import { positionComposerMenu } from "../composer/position-menu";
import { AGENT_PICK_ATTRS } from "../../lib/composer-agent-pick";
import { useEffect, useId, useLayoutEffect, useMemo, useState, useRef } from "react";
import { createPortal } from "react-dom";
import {
  IconAtSign,
  IconCheck,
  IconChevronRight,
  IconEdit,
  IconFileUp,
  IconFileText,
  IconFolder,
  IconLayers,
  IconSearch,
  IconShield,
  IconSparkles,
  IconTarget,
} from "@/components/Icon";
import { PluginLogo, usePluginBrandMap } from "@/components/PluginLogo";
import { runtimeEffectiveModelId } from "@/components/dashboard/RuntimeModelPicker";
import { ContextBreakdown } from "@/components/ContextBreakdown";
import type { ChatAlwaysApprovalControl } from "@/lib/use-chat-always-approval";
import { sameRuntimeIdentity, selectionText } from "@shared/runtime-selection";
import type { RuntimeStatus } from "@shared/types";
import { ComposerModelMenu } from "./ComposerModelMenu";
import modelCss from "./ComposerModelMenu.module.css";
import { tFor } from "@/lib/i18n";
import styles from "./OneShell.module.css";

export type OneComposerMenuKey = "plus" | "agents" | "model" | "permission" | "context";
export type OnePermissionMode = "auto" | "read" | "write" | "full";

export type OneComposerModelOption = {
  id: string;
  label: string;
  tag?: string;
  /** An exact version: the alias of its family in the same runtime. The menu keeps it under that alias. */
  versionOf?: string;
  runtime: RuntimeStatus;
  /**
   * 벤더 로고 주소. 없으면 기본 아이콘을 그린다 — 모르는 벤더에 아무 로고나 붙이지 않는다.
   *
   */
  logo?: string | null;
};

/** Separate profiles and sources even when they offer the same model name. */
export function oneComposerModelOptionKey(runtime: RuntimeStatus, model: string): string {
  return JSON.stringify([runtime.kind, selectionText(runtime.backend) ?? null, selectionText(runtime.source) ?? null,
    selectionText(runtime.acpAgentId) ?? null, model]);
}

export type OneComposerAgentOption = {
  id: string;
  name: string;
  tagline: string;
  selected: boolean;
};

export type OneComposerPluginOption = {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  ready: boolean;
  /** 로고 조회용 — 카탈로그 id와 서버 이름 둘 다 slug 후보다. */
  catalogId?: string | null;
  serverName?: string;
  /** Skill selection inserts an explicit mention; it is not an MCP enable switch. */
  mention?: string;
  brandColor?: string;
  mark?: string;
};

type OneTurnOptionKey = "goalMode" | "planMode" | "sessionRouting" | "fastMode";

type Props = {
  activeMenu: OneComposerMenuKey;
  locale: "ko" | "en";
  runtime: RuntimeStatus | null;
  models: OneComposerModelOption[];
  agents: OneComposerAgentOption[];
  plugins: OneComposerPluginOption[];
  permission: OnePermissionMode;
  alwaysApproval: ChatAlwaysApprovalControl;
  turnOptions: Partial<Record<OneTurnOptionKey, true>>;
  localFilesConnected: boolean;
  /** Chat whose context window the "context" menu shows (harness context.inspect). */
  contextChatId?: string | null;
  /** Optional exact trigger for a picker outside the conversation composer. */
  anchor?: HTMLElement | null;
  /** The current pane owns its own buttons, even when several chats are open. */
  toolbar?: HTMLElement | null;
  /** Drawn in a Workspace pane (F-D5): the "+" menu works with the members of the room. Absent = unchanged. */
  paneShape?: boolean;
  onMenuChange: (menu: OneComposerMenuKey | null) => void;
  onAttach: () => void;
  onAddFolder: () => void;
  onClearFolder: () => void;
  onOpenPlugins: () => void;
  /** 플러그인 행 자체가 켜기/끄기 스위치다. 설정이 덜 된 항목은 관리 화면으로 보낸다. */
  onTogglePlugin: (id: string) => void;
  onToggleAgent: (id: string, name: string) => void;
  /**
   * The "@" being typed in the composer opened this list (not the "+" menu's Agents entry): the list filters by what follows the `@` in the words, has no search box
   * and never takes the keyboard focus - typing stays in the composer. Absent = the "+" menu's list with its own search box.
   */
  mentionQuery?: string | null;
  /** The row Enter would pick (arrow keys move it), by agent id. Only read with `mentionQuery`. */
  activeAgentId?: string | null;
  onSelectModel: (runtime: RuntimeStatus, id: string, effort?: string) => void;
  onViewUsage: () => void;
  onResetModel?: () => void;
  selectionIntentId?: string;

  onSelectPermission: (permission: OnePermissionMode) => void;
  onToggleTurnOption: (key: OneTurnOptionKey) => void;
};

const permissionOptions: Array<{ id: OnePermissionMode; ko: string; en: string; descriptionKo: string; descriptionEn: string }> = [
  { id: "auto", ko: "자동 모드", en: "Auto mode", descriptionKo: "대화: 읽기 · 작업: 편집 · Activity 기록", descriptionEn: "Chat: read · Work: edit · Activity records access" },
  { id: "read", ko: "읽기 전용", en: "Read only", descriptionKo: "파일·외부 변경 없음", descriptionEn: "No file or external changes" },
  { id: "write", ko: "파일 편집", en: "Accept file edits", descriptionKo: "현재 폴더 편집", descriptionEn: "Edit this workspace" },
  { id: "full", ko: "전체 액세스", en: "Full access", descriptionKo: "파일 · 명령 · 네트워크 · 도구", descriptionEn: "Files · Commands · Network · Tools" },
];

export function OneComposerControls({
  activeMenu,
  locale,
  runtime,
  models,
  agents,
  plugins,
  permission,
  alwaysApproval,
  turnOptions,
  localFilesConnected,
  contextChatId,
  anchor,
  toolbar,
  paneShape,
  onMenuChange,
  onAttach,
  onAddFolder,
  onClearFolder,
  onOpenPlugins,
  onTogglePlugin,
  onToggleAgent,
  mentionQuery = null,
  activeAgentId = null,
  onSelectModel,
  onViewUsage,
  onResetModel,
  selectionIntentId,
  onSelectPermission,
  onToggleTurnOption,
}: Props) {
  const [query, setQuery] = useState("");
  const brandMap = usePluginBrandMap();
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  const preferredWidth = { plus: 300, permission: 340, agents: 320, model: 319, context: 390 }[activeMenu];
  useEffect(() => setQuery(""), [activeMenu]);
  useEffect(() => setPortalHost(document.body), []);
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const key = activeMenu === "agents" ? "plus" : activeMenu;
    const trigger = anchor ?? toolbar?.querySelector<HTMLElement>(`[data-one-composer-trigger="${key}"]`)
      ?? toolbar?.querySelector<HTMLElement>('[data-one-composer-trigger="plus"]');
    if (!panel || !trigger) return;
    const start = trigger.closest("[data-new-chat-start]");
    const side = key === "model" ? start ? "bottom-start" : "top-start"
      : start ? "bottom" : key === "plus" ? "top-start" : "top";
    return positionComposerMenu(trigger, panel, side);
  }, [activeMenu, portalHost, anchor, toolbar]);
  useLayoutEffect(() => {
    if (!portalHost || activeMenu !== "permission") return;
    const panel = panelRef.current;
    const option = panel?.querySelector<HTMLElement>('[data-one-permission-option][data-selected="true"]')
      ?? panel?.querySelector<HTMLElement>("[data-one-permission-option]");
    option?.focus({ preventScroll: true });
  }, [activeMenu, portalHost, permission]);
  const mentionMode = activeMenu === "agents" && mentionQuery !== null;
  const normalizedQuery = (mentionMode ? mentionQuery : query).trim().toLocaleLowerCase();
  // 모델을 고르지 않았으면(빈 선택) 실제로 돌 모델 행이 체크된다 — "기본값" 행은 없다.
  const effectiveModelId = useMemo(
    () => runtime
      ? runtimeEffectiveModelId(runtime, models.filter((item) => sameRuntimeIdentity(item.runtime, runtime)))
      : undefined,
    [models, runtime],
  );
  const filteredModels = useMemo(() => {
    const seen = new Set<string>();
    return models.filter((item) => {
      if (normalizedQuery && !`${item.label} ${item.id} ${item.tag ?? ""}`.toLocaleLowerCase().includes(normalizedQuery)) return false;
      const key = oneComposerModelOptionKey(item.runtime, item.id);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [models, normalizedQuery]);
  const filteredAgents = useMemo(
    () => agents.filter((item) => !normalizedQuery || (mentionMode ? item.name : `${item.name} ${item.tagline}`).toLocaleLowerCase().includes(normalizedQuery)),
    [agents, normalizedQuery, mentionMode],
  );
  const permissions = permissionOptions.filter((item) => (
    !normalizedQuery || `${item.ko} ${item.en} ${item.descriptionKo} ${item.descriptionEn}`.toLocaleLowerCase().includes(normalizedQuery)
  ));

  const popover = (
    <section
      className={activeMenu === "model" ? `${styles.composerPopover} ${modelCss.panel}` : styles.composerPopover}
      id="one-composer-popover"
      data-one-composer-popover={activeMenu}
      role="dialog"
      ref={panelRef}
      style={{ width: `min(${preferredWidth}px, var(--menu-space-x, calc(100vw - 20px)))` }}
      aria-label={activeMenu === "model" ? (locale === "ko" ? "모델" : "Model") : locale === "ko" ? "입력 설정" : "Composer settings"}
    >
      {activeMenu === "model" ? (
        <ComposerModelMenu key={JSON.stringify([contextChatId, selectionIntentId])} ko={locale === "ko"}
          rows={filteredModels.map(item => ({ ...item, key: oneComposerModelOptionKey(item.runtime, item.id) }))}
          runtime={runtime} selectedId={effectiveModelId} write={permission === "write"}
          query={query} search={setQuery} select={onSelectModel} usage={onViewUsage} reset={onResetModel} />
      ) : activeMenu === "context" ? (
        <div data-one-context-breakdown="true" style={{ padding: "14px 16px", minWidth: 240 }}>
          <ContextBreakdown chatId={contextChatId ?? null} locale={locale} fallbackLabel="—" fallbackNote="" />
        </div>
      ) : activeMenu === "plus" && paneShape ? (
        <div className={styles.composerPopoverList} data-pane-plus-menu="true">
          <ComposerRow icon={<IconFileUp size={15} />} title={locale === "ko" ? "파일 추가" : "Add files"} compactDetails onClick={onAttach} />
          <ComposerRow icon={<IconFolder size={15} />} title={locale === "ko" ? "폴더 연결" : "Connect folder"} checked={localFilesConnected} compactDetails onClick={onAddFolder} />
          {localFilesConnected ? <ComposerRow icon={<IconShield size={15} />} title={locale === "ko" ? "폴더 연결 해제" : "Disconnect folder"} compactDetails onClick={onClearFolder} /> : null}
          <ComposerRow icon={<IconLayers size={15} />} title={locale === "ko" ? "도구" : "Tools"} trailing={<IconChevronRight size={13} />} compactDetails onClick={onOpenPlugins} />
        </div>
      ) : activeMenu === "plus" ? (
        <div className={styles.composerPopoverList}>
          <div className={styles.composerPopoverSectionLabel}>{locale === "ko" ? "추가" : "Add"}</div>
          <ComposerRow
            icon={<IconFileUp size={15} />}
            title={locale === "ko" ? "파일 추가" : "Add files"}
            subtitle={locale === "ko" ? "사진과 문서를 첨부합니다" : "Attach photos and documents"}
            compactDetails
            onClick={onAttach}
          />
          <ComposerRow
            icon={<IconFolder size={15} />}
            title={locale === "ko" ? "폴더 연결" : "Connect folder"}
            subtitle={localFilesConnected
              ? (locale === "ko" ? "이번 대화의 실행 컨텍스트입니다. 눌러서 바꿀 수 있습니다" : "Execution context for this conversation. Select to change it")
              : (locale === "ko" ? "필요할 때만 원본 위치에서 읽습니다. 업로드하거나 복사하지 않습니다" : "Read in place only when needed. Nothing is uploaded or copied")}
            checked={localFilesConnected}
            compactDetails
            onClick={onAddFolder}
          />
          {localFilesConnected ? <ComposerRow
            icon={<IconShield size={15} />}
            title={locale === "ko" ? "폴더 연결 해제" : "Disconnect folder"}
            subtitle={locale === "ko" ? "대화는 유지하고 로컬 파일 경로만 분리합니다" : "Keep the conversation and remove only its local file access"}
            compactDetails
            onClick={onClearFolder}
          /> : null}
          <div className={styles.composerPopoverDivider} />
          <ComposerRow
            icon={<IconAtSign size={15} />}
            title={locale === "ko" ? "에이전트 추가" : "Add agents"}
            subtitle={locale === "ko" ? "이 턴에만 직접 지정합니다" : "Choose agents for this turn"}
            trailing={<IconChevronRight size={13} />}
            compactDetails
            onClick={() => onMenuChange("agents")}
          />
          <div className={styles.composerPopoverDivider} />
          <div className={styles.composerPopoverSectionLabel}>{locale === "ko" ? "도구" : "Tools"}</div>
          {plugins.length > 0 && <div className={styles.composerPluginList}>
            {plugins.map((plugin) => (
              <ComposerRow
                key={plugin.id}
                icon={(
                  <PluginLogo
                    catalogId={plugin.catalogId}
                    name={plugin.serverName ?? plugin.name}
                    size={18}
                    brandColor={plugin.brandColor}
                    mark={plugin.mark}
                    brandMap={brandMap}
                  />
                )}
                title={plugin.name}
                subtitle={plugin.description}
                status={!plugin.ready ? (locale === "ko" ? "설정 필요" : "Setup needed") : undefined}
                checked={plugin.mention?undefined:plugin.enabled && plugin.ready}
                toggle={!plugin.mention}
                compactDetails
                onClick={() => onTogglePlugin(plugin.id)}
              />
            ))}
          </div>}
          <ComposerRow
            icon={<IconLayers size={15} />}
            title={locale === "ko" ? "도구 관리" : "Manage tools"}
            trailing={<IconChevronRight size={13} />}
            compactDetails
            onClick={onOpenPlugins}
          />
        </div>
      ) : (
        <>
          <header className={styles.composerPopoverHeader}>
            <strong id="one-composer-popover-title">{activeMenu === "agents" ? (locale === "ko" ? "에이전트" : "Agents") : (locale === "ko" ? "실행 모드" : "Execution mode")}</strong>
          </header>
          {activeMenu !== "permission" && !mentionMode && <label className={styles.composerPopoverSearch}>
              <IconSearch size={15} />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={locale === "ko" ? "검색..." : "Search..."} autoFocus />
            </label>}
          <div className={styles.composerPopoverDivider} />
          <div className={styles.composerPopoverScroll} data-one-composer-scroll={activeMenu}
            {...(activeMenu === "agents" ? AGENT_PICK_ATTRS : {})}>
            {activeMenu === "agents" && filteredAgents.map((item) => (
              <ComposerRow key={item.id} icon={<IconAtSign size={15} />} title={item.name} subtitle={item.tagline} compactDetails checked={mentionMode ? undefined : item.selected}
                active={mentionMode && item.id === activeAgentId} onClick={() => onToggleAgent(item.id, item.name)} />
            ))}
            {mentionMode && filteredAgents.length === 0 && (
              <p style={{ margin: 0, padding: "8px 12px", opacity: 0.7, fontSize: 12 }}>{locale === "ko" ? "맞는 에이전트가 없어요." : "No matching agent."}</p>
            )}
            {activeMenu === "permission" && permissions.map((item) => (
              <ComposerRow
                key={item.id}
                icon={item.id === "auto"
                  ? <IconSparkles size={15} />
                  : item.id === "read"
                    ? <IconFileText size={15} />
                    : item.id === "write"
                      ? <IconEdit size={15} />
                      : <IconShield size={15} />}
                title={locale === "ko" ? item.ko : item.en}
                subtitle={locale === "ko" ? item.descriptionKo : item.descriptionEn}
                dataPermission={item.id}
                checked={permission === item.id}
                onClick={() => onSelectPermission(item.id)}
              />
            ))}
            {activeMenu === "permission" && <>
              <div className={styles.composerPopoverDivider} />
              <ComposerRow
                icon={<IconCheck size={15} />}
                title={locale === "ko" ? "항상 승인" : "Always approve"}
                subtitle={locale === "ko" ? "이 대화의 요청 자동 승인" : "Auto-approve requests in this chat"}
                checked={alwaysApproval.enabled}
                toggle
                disabled={!alwaysApproval.available || alwaysApproval.pending}
                status={alwaysApproval.pending ? (locale === "ko" ? "저장 중" : "Saving") : undefined}
                compactDetails
                onClick={() => { void alwaysApproval.toggle(); }}
              />
              {alwaysApproval.failed && <div role="alert" className={styles.composerPopoverSectionLabel}>
                {locale === "ko" ? "승인 설정을 저장하지 못했습니다. 다시 시도해 주세요." : "Could not save the approval setting. Please try again."}
              </div>}
            </>}
          </div>
        </>
      )}
    </section>
  );

  return portalHost ? createPortal(popover, portalHost) : null;
}

function ComposerRow({ icon, title, subtitle, checked, active, toggle, trailing, status, compactDetails, dataPermission, disabled, onClick }: { icon: React.ReactNode; title: string; subtitle?: string; checked?: boolean; active?: boolean; toggle?: boolean; trailing?: React.ReactNode; status?: string; compactDetails?: boolean; dataPermission?: OnePermissionMode; disabled?: boolean; onClick: () => void }) {
  const descriptionId = useId();
  return (
    <button
      type="button"
      disabled={disabled}
      className={styles.composerPopoverRow}
      data-selected={checked ? "true" : undefined}
      data-active={active ? "true" : undefined}
      onMouseDown={active !== undefined ? (event) => event.preventDefault() : undefined}
      data-one-permission-option={dataPermission}
      aria-pressed={toggle ? checked : undefined}
      aria-describedby={subtitle ? descriptionId : undefined}
      title={compactDetails ? subtitle : undefined}
      onClick={onClick}
    >
      <span className={styles.composerPopoverIcon} aria-hidden="true">{icon}</span>
      <span className={styles.composerPopoverCopy}><strong>{title}</strong>{subtitle && <small id={descriptionId} className={compactDetails ? styles.composerPopoverVisuallyHidden : undefined}>{subtitle}</small>}</span>
      <span className={styles.composerPopoverMeta}>
        {status && <span className={styles.composerPopoverStatus}>{status}</span>}
        {toggle ? <span className={styles.composerPopoverToggle} data-on={checked ? "true" : "false"}><span /></span> : trailing ?? (checked && <IconCheck size={14} />)}
      </span>
    </button>
  );
}
