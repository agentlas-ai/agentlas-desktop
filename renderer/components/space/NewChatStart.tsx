"use client";

import { positionComposerMenu } from "../composer/position-menu";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ipc, grantForDroppedFile, grantForPastedAttachment } from "@/lib/ipc";
import { emptyProjectName } from "@/lib/empty-project-name";
import { useToolbarFit } from "@/lib/use-toolbar-fit";
import { useT } from "@/lib/i18n";
import { listFailureText } from "@/lib/workspace-list-copy";
import { readViewData, writeViewData } from "@/lib/view-data-cache";
import { holdFirstMessage, type DraftPermission, type FirstPhoto } from "@/lib/new-chat-start";
import { MediaStrip } from "../media/MediaStrip";
import { WorkResumeDialog } from "../composer/WorkResumeDialog";
import { WorkPluginsDialog } from "@/components/composer/WorkPluginsDialog";
import { WorkUsageDialog } from "@/components/composer/WorkUsageDialog";
import { goalArgumentHint, extraLocalArgument, resumeQuery, hasPermissionArgument, modelArgument, modelArgumentHint, namedSession, needsArguments, unavailableLocalCommand } from "@/lib/work-commands";
import { useSlashPicker } from "../composer/SlashPicker";
import { openProjectSettings } from "@/lib/project-settings";
import { isCallOnlyHubAgent } from "@shared/call-only-agent";
import { runtimeSelectionReceiptMatches } from "@shared/runtime-selection-receipt";
import type { Chat, FsPathGrant, InstalledAgent, Project, RuntimeSelection } from "@/lib/types";
import { pickableAgents, toggleSelection } from "../NewAgentChatDialog";
import { IconRoute, IconClose, IconArrowUp, IconShield, IconCheck, IconPlus, IconChevronDown, IconCode, IconFolder, IconGithub, IconImage, IconSearch, IconUsers } from "../Icon";
import { OneVoiceInputHelp } from "../one/OneVoiceInputHelp";
import { OneAgentPortrait } from "../one/OneAgentPortrait";
import { OneRuntimeChips, type ModelPicker } from "../one/OneRuntimeChips";
import { OneBottomSheet } from "../one/OneBottomSheet";
import { PopupAction } from "../Popup";
import { startCopy, type SpaceLocale } from "./copy";
import styles from "./NewChatStart.module.css";

/*
 * New chat (Agentlas 2.0 F-D6, confirmed pictures workspace-v5-start-*): a pane with a centered composer and two drop-downs under it. Nothing exists
 * until the first message is sent - then the chat is made, opened in this pane, and shows in the left list with its first line.
 *   - project: the project of the conversation the person is looking at (the caller says which; none = "No project"). Never "the last one used".
 *   - the second drop-down is always "Work session" when it opens; picking agents there starts an Agent Chat with them instead (one = 1:1, more = a group).
 *   - the first message of a Work session is handed to the new chat's surface, which sends it like any typed message; an Agent Chat room opens with the
 *     words in its composer (the room's composer belongs to the personal agent's screen, which this change does not touch).
 * The box is the personal agent's own composer (the round + beside a thin-bordered pill, the mic and the send arrow only when there is something to send),
 * and under it sit the personal agent's own model and effort chips (OneRuntimeChips in its draft form): a pick is kept here and pinned to the chat the
 * moment it is made; with no pick the chips show what the run takes (the orchestrator pool's pick), so nothing is claimed that is not so.
 */

const folderName = (grant: FsPathGrant): string => grant.path.split(/[\\/]/).filter(Boolean).pop() || grant.path;

export function NewChatStart({ projectId: wanted, onStarted }: {
  /** The project to start in: an id, or null = no project (a Work session with no project; nothing is created). */
  projectId: string | null;
  onStarted: (chatId: string, kind: "room" | "work") => void;
}) {
  const { t, locale: appLocale } = useT();
  const locale: SpaceLocale = appLocale === "ko" ? "ko" : "en";
  const copy = startCopy(locale);
  const [projects, setProjects] = useState<Project[] | "failed">(() => readViewData<Project[]>("dashboard.projects")?.value ?? []);
  const [projectId, setProjectId] = useState<string | null>(wanted);
  // An "Empty project" (a project with a folder the app makes) is made only when the person picks it here; starting with no project never makes one (L3 S1 D14).
  const [makeEmpty, setMakeEmpty] = useState(false);
  const [agents, setAgents] = useState<InstalledAgent[] | "loading" | "failed">("loading");
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [text, setText] = useState("");
  const [menu, setMenu] = useState<"project" | "agents" | "plus" | "permissions" | null>(null);
  const [permissions, setPermissions] = useState<DraftPermission>("write");
  const [env, setEnv] = useState<{ grant: FsPathGrant | null; busy: boolean; error: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileNote, setFileNote] = useState(false);
  const photoPicker = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<File[]>([]);
  const [thumbs, setThumbs] = useState<string[]>([]);
  useEffect(() => {
    const urls = photos.map(file => URL.createObjectURL(file));
    setThumbs(urls);
    return () => urls.forEach(url => URL.revokeObjectURL(url));
  }, [photos]);
  function addPhotos(files: File[]) {
    if (busy) return;
    if (selected.length || !files.length || files.some(file => !file.type.startsWith("image/"))) {
      setFileNote(true);
      return;
    }
    setFileNote(false);
    setError(null);
    setPhotos(current => [...current, ...files]);
  }
  // A model / effort the person picked on this screen (null = the run takes the pool's pick, which the chips show). Pinned to the chat when it is made.
  const [pickedRuntime, setPickedRuntime] = useState<RuntimeSelection | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = menuRef.current;
    const button = panel?.previousElementSibling;
    if (!panel || !(button instanceof HTMLButtonElement)) return;
    const side = menu === "plus" ? "top-start" : menu === "permissions" ? "bottom" : "bottom-start";
    return positionComposerMenu(button, panel, side);
  }, [menu]);
  const toolsRef = useRef<HTMLDivElement>(null);
  useToolbarFit(toolsRef);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const work = selected.length === 0;
  const [planMode, setPlanMode] = useState(false);
  useEffect(() => { if (!work) setPlanMode(false); }, [work]);
  const [modelPicker, setModelPicker] = useState<ModelPicker | null>(null);
  const [resumeSearch, setResumeSearch] = useState<string | null>(null);
  useEffect(() => setResumeSearch(null), [projectId, work, makeEmpty]);
  const [inventory, setInventory] = useState<"/plugins" | "/mcp" | null>(null);
  useEffect(() => setInventory(null), [projectId, work, pickedRuntime?.kind]);
  const [usageOpen, setUsageOpen] = useState(false);
  useEffect(() => setUsageOpen(false), [projectId, work, pickedRuntime?.kind]);
  const local = ["/permissions", "/usage", "/plugins", "/mcp", ...(!photos.length && !makeEmpty ? ["/resume"] : []), ...(projectId ? ["/mention"] : []), ...(modelPicker ? ["/model"] : [])];
  useEffect(() => {
    // Full access is only selected for this draft's current target.
    setPermissions(level => level === "full" ? "write" : level);
  }, [projectId, makeEmpty, work]);
  const hasContent = Boolean(text.trim() || (work && photos.length));
  const permissionLabel = t("chatinput.perm.title") + " · " + t(`chatinput.perm.${permissions}`);
  const pickingPermission = work && text.trim() === "/permissions";
  const actionLabel = work && projectId && text.trim() === "/mention"
    ? (locale === "ko" ? "프로젝트 파일 선택" : "Choose a project file")
    : work && text.trim() === "/mcp" ? (locale === "ko" ? "MCP 서버와 설정 상태 확인" : "Show configured MCP servers")
    : work && resumeQuery(text) !== null ? (locale === "ko" ? "이전 대화 이어가기" : "Resume a chat")
    : work && text.trim() === "/plugins" ? (locale === "ko" ? "연결된 플러그인 확인" : "Show connected plugins")
    : work && text.trim() === "/usage" ? (locale === "ko" ? "계정 사용량 열기" : "Open account usage")
    : work && text.trim() === "/plan" ? t("chatinput.plan_mode") : pickingPermission ? t("chatinput.perm.title") : copy.send;
  // A draft may be retargeted in place, or replaced while a native request
  // is pending. Returning to the same project must not revive the old send.
  const sendRevision = useMemo(() => Symbol(), [
    projectId, makeEmpty, pickedRuntime, selected, text, photos, permissions, planMode,
  ]);
  const attempt = useRef(0);
  const creating = useRef<number | null>(null);
  const [reviewStart, setReviewStart] = useState<"pending" | "unsent" | null>(null);
  useLayoutEffect(() => {
    if (creating.current) setReviewStart("pending");
    setBusy(false);
    return () => { attempt.current += 1; };
  }, [sendRevision]);
  const slash = useSlashPicker(inputRef, text, setText, locale === "ko", pickedRuntime?.kind, work && !busy && !menu, false, local, { projectId: projectId ?? undefined, sendRevision });
  const choiceLabel = work ? slash.choiceLabel : undefined;
  const blockedCommand = slash.changed || slash.blocked || (!work && slash.selected) || (work && ((text.trim() !== "/plan" && needsArguments(text)) || unavailableLocalCommand(text, local)));

  // The project the caller wants follows the caller (a new "+" on another project row), but never overrides a pick the person made here.
  const pickedHere = useRef(false);
  useLayoutEffect(() => { if (!pickedHere.current) setProjectId(wanted); }, [wanted]);

  // Projects and agents are read once when the screen opens (and when the project list says it changed); nothing here polls.
  useEffect(() => {
    let cancelled = false;
    const api = ipc();
    const load = () => {
      if (!api) { setProjects("failed"); return; }
      api.projects.list().then((rows) => { if (!cancelled) { setProjects(rows); writeViewData("dashboard.projects", rows); setProjectId((chosen) => (chosen && !rows.some((row) => row.id === chosen) ? null : chosen)); } }).catch(() => { if (!cancelled) setProjects((previous) => (Array.isArray(previous) && previous.length ? previous : "failed")); });
    };
    load();
    window.addEventListener("agentlas:projects-changed", load);
    if (!api?.team?.list) setAgents("failed");
    else api.team.list().then((list) => { if (!cancelled) setAgents(pickableAgents(list)); }).catch(() => { if (!cancelled) setAgents("failed"); });
    return () => { cancelled = true; window.removeEventListener("agentlas:projects-changed", load); };
  }, []);

  // A drop-down closes on Escape, on a press outside it and when the keyboard focus moves outside it (events, not a clock).
  useEffect(() => {
    if (!menu) return undefined;
    const away = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && (menuRef.current?.contains(target) || menuRef.current?.previousElementSibling?.contains(target))) return;
      setMenu(null);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMenu(null);
      if (menu === "permissions") inputRef.current?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("focusin", away, true);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("focusin", away, true); document.removeEventListener("keydown", key); };
  }, [menu]);

  const list = Array.isArray(agents) ? agents : [];
  const callOnly = useMemo(() => new Set(list.filter((agent) => isCallOnlyHubAgent(agent)).map((agent) => agent.id)), [list]);
  const nameOf = (agent: InstalledAgent) => agent.localDisplayName || (locale === "ko" ? agent.name : agent.nameEn || agent.name);
  const needle = query.trim().toLocaleLowerCase();
  const shown = needle ? list.filter((agent) => `${agent.localDisplayName ?? ""} ${agent.name} ${agent.nameEn}`.toLocaleLowerCase().includes(needle)) : list;
  const projectList = Array.isArray(projects) ? projects : [];
  const currentProject = projectId ? projectList.find((project) => project.id === projectId) : null;
  const projectName = currentProject?.name ?? (projectId ? "…" : makeEmpty ? copy.emptyProject : copy.noProject);
  const sessionName = selected.length === 0 ? copy.workSession : selected.length === 1 ? nameOf(list.find((agent) => agent.id === selected[0]) ?? ({ name: "?", nameEn: "?" } as InstalledAgent)) : copy.agentCount(selected.length);

  const start = useCallback(async () => {
    const message = text.trim();
    const api = ipc();
    if (!hasContent || busy || blockedCommand) return;
    if (work && message === "/mention") return slash.openFiles();
    const search = resumeQuery(message);
    if (work && search !== null) {
      setError(null);
      setText("");
      setResumeSearch(search);
      return;
    }
    if (work && message === "/plan") {
      setPlanMode(true);
      setError(null);
      setText("");
      inputRef.current?.focus();
      return;
    }
    if (work && (message === "/permissions" || message === "/plugins" || message === "/mcp" || message === "/usage")) {
      setError(null);
      setText("");
      if (message === "/plugins" || message === "/mcp") setInventory(message);
      else if (message === "/usage") setUsageOpen(true);
      else setMenu("permissions");
      return;
    }
    const argument = modelArgument(message);
    if (work && argument !== null) {
      if (!modelPicker?.open(argument)) {
        setError(modelArgumentHint(locale === "ko"));
        return;
      }
      setError(null);
      setText("");
      return;
    }
    if (!api || reviewStart || creating.current || (work && slash.requestSelection())) return;
    const mine = ++attempt.current;
    setBusy(true); setError(null);
    let madeProject: string | null = null;
    let madeChat: string | null = null;
    try {
      if (slash.selected && (!work || !await slash.confirmSelection())) {
        if (mine === attempt.current) setBusy(false);
        return;
      }
      if (mine !== attempt.current) return;
      // Check every file before creating a project or a chat. Never send a partial batch.
      const attachments = new Map<string, FirstPhoto>();
      for (const file of photos) {
        const dropped = await grantForDroppedFile(file);
        if (mine !== attempt.current) return;
        const grant = dropped ?? await grantForPastedAttachment(file);
        if (mine !== attempt.current) return;
        if (!grant?.path || grant.kind !== "file") {
          setError(locale === "ko" ? "사진을 준비하지 못했습니다. 사진을 확인하고 다시 보내세요." : "Could not prepare the photos. Check them and try again.");
          setBusy(false);
          return;
        }
        attachments.set(grant.path, { file, draft: { grant, name: file.name || "image.png", mediaType: file.type, size: file.size, kind: grant.kind } });
      }
      // Pasting may wait on multiple file grants. Recheck before creating anything.
      if (attachments.size && slash.selected) {
        const valid = await slash.confirmSelection();
        if (mine !== attempt.current) return;
        if (!valid) { setBusy(false); return; }
      }
      // Once creation begins the old project may already contain a new chat.
      // Keep the draft editable, but do not replay on a quick return.
      creating.current = mine;
      let target = projectId;
      if (target === null && makeEmpty) {
        // "Empty project" (picked on purpose): a project whose folder Main makes and manages - made now, with the first message, never before.
        // Named by what the first message says, so the sidebar's projects can be told apart (the fixed name is the fallback).
        const made = await api.projects.create({ name: emptyProjectName(message, copy.emptyName), sourceType: "empty" });
        if (mine !== attempt.current) return;
        madeProject = made.id; target = made.id;
        window.dispatchEvent(new Event("agentlas:projects-changed"));
      }
      // A model / effort picked here is the chat's own pin from its first turn on: Main must acknowledge exactly what was asked, or nothing starts.
      const pinPick = async (chatId: string) => {
        if (!pickedRuntime) return;
        const updated = await api.chats.setRuntimeSelection(chatId, pickedRuntime);
        if (!updated || updated.id !== chatId || !runtimeSelectionReceiptMatches(pickedRuntime, updated.runtimeSelection)) throw new Error("runtime_selection_unacknowledged");
      };
      if (selected.length === 0) {
        // A lost response can follow a successful write. Keep both the
        // project and the draft until the user can inspect the chat list.
        const start = (window as Window & {
          agentlasWorkStart?: { create(projectId: string | null): Promise<Chat | null> };
        }).agentlasWorkStart;
        const chat = await (start
          ? start.create(target)
          : api.chats.create({ projectId: target })).catch(() => null);
        if (mine !== attempt.current) return;
        // A mismatched receipt proves neither ownership nor a safe rollback.
        // Don't pin, open or remove the returned chat, or replay creation.
        if (typeof chat?.id !== "string" || !chat.id || chat.id !== chat.id.trim() ||
            chat.projectId !== target || chat.originSurface === "one" ||
            chat.kind !== "user" || chat.firmId !== null || chat.archivedAt !== null) {
          setBusy(false);
          setReviewStart("unsent");
          return;
        }
        madeChat = chat.id;
        await pinPick(chat.id);
        if (mine !== attempt.current) return;
        holdFirstMessage(chat.id, message, [...attachments.values()], slash.firstCommand, permissions, planMode);
        onStarted(chat.id, "work");
      } else {
        if (!api.chats.createAgentChat) throw new Error("unavailable");
        const made = await api.chats.createAgentChat({ agentIds: selected, projectId: target });
        madeChat = made.chat.id;
        if (mine !== attempt.current) return;
        await pinPick(made.chat.id);
        if (mine !== attempt.current) return;
        holdFirstMessage(made.chat.id, message);
        onStarted(made.chat.id, "room");
      }
    } catch (cause) {
      if (mine !== attempt.current) return;
      // A chat made for this start that never opened (its model pick was refused) and a project made for it are not left behind.
      if (madeChat) { void api.chats.remove(madeChat).catch(() => undefined); }
      if (madeProject) { void api.projects.remove(madeProject).then(() => window.dispatchEvent(new Event("agentlas:projects-changed"))).catch(() => undefined); }
      setBusy(false);
      setError(copy.failed(listFailureText(cause, locale)));
    } finally {
      if (creating.current === mine) {
        creating.current = null;
        if (mine !== attempt.current) setReviewStart("unsent");
      }
    }
  }, [text, planMode, photos, hasContent, busy, reviewStart, blockedCommand, slash, work, modelPicker, projectId, makeEmpty, selected, pickedRuntime, permissions, onStarted, copy, locale]);

  const addEnvironment = async () => {
    const api = ipc();
    if (!api || !env?.grant || env.busy) return;
    setEnv({ ...env, busy: true, error: null });
    try {
      const made = await api.projects.create({ name: folderName(env.grant), sourceType: "local", folderGrant: env.grant });
      pickedHere.current = true;
      setProjects((previous) => { const rows = [made, ...(Array.isArray(previous) ? previous.filter((item) => item.id !== made.id) : [])]; writeViewData("dashboard.projects", rows); return rows; });
      setProjectId(made.id);
      setEnv(null);
      window.dispatchEvent(new Event("agentlas:projects-changed"));
    } catch { setEnv((current) => (current ? { ...current, busy: false, error: copy.envFailed } : current)); }
  };

  return (
    <div ref={root} className={styles.start} data-new-chat-start="true" aria-busy={busy ? "true" : "false"}>
      <div className={styles.column}>
        <div className={styles.composer} data-new-chat-composer="true" data-photos={photos.length > 0} data-ready={hasContent ? "true" : "false"}>
          {photos.length > 0 && <div className={styles.photos}>
            <MediaStrip variant="composer" locale={locale} items={photos.map((file, index) => ({
              key: thumbs[index] ?? String(index), kind: "image", name: file.name || "image.png", src: thumbs[index], thumbSrc: thumbs[index],
              onRemove: busy ? undefined : () => { setPhotos(current => current.filter((_, i) => i !== index)); setError(null); },
            }))} />
          </div>}
          <input hidden type="file" ref={photoPicker} multiple accept="image/*" disabled={!work || busy}
            onChange={event => { const files = Array.from(event.target.files ?? []); event.target.value = ""; if (files.length) addPhotos(files); }} />
          <div className={styles.plusWrap} data-start-menu-area="true">
            <button type="button" className={styles.plus} aria-haspopup="menu" aria-expanded={menu === "plus"} aria-label={copy.plus} title={copy.plus} disabled={busy} data-new-chat-plus="true" onClick={() => setMenu(menu === "plus" ? null : "plus")}><IconPlus size={20} /></button>
            {menu === "plus" ? (
              <div ref={menuRef} className={styles.menu} role="menu" aria-label={copy.plus}>
                {work && <button type="button" role="menuitem" className={styles.item} onClick={() => { setMenu(null); photoPicker.current?.click(); }}>
                  <IconImage size={15} /><span className={styles.itemText}>{locale === "ko" ? "사진 첨부" : "Attach photos"}</span>
                </button>}
                <button type="button" role="menuitem" className={styles.item} data-start-attach-folder="true" onClick={() => { setMenu(null); setEnv({ grant: null, busy: false, error: null }); }}>
                  <IconFolder size={15} /><span className={styles.itemText}>{copy.attachFolder}</span>
                </button>
              </div>
            ) : null}
          </div>
          {slash.menu}
          <textarea ref={inputRef} {...slash.bindings} className={styles.input} value={text} rows={1} placeholder={work ? copy.composer : copy.title} aria-label={copy.title} disabled={busy} data-new-chat-input="true" autoFocus
            onChange={(event) => { setText(event.target.value); if (error === modelArgumentHint(locale === "ko")) setError(null); if (fileNote) setFileNote(false); }}
            onPaste={(event) => {
              const clipboard = event.clipboardData;
              if (!clipboard) return;
              const items = Array.from(clipboard.items).filter(item => item.kind === "file");
              if (!clipboard.files.length && !items.length) return;
              event.preventDefault();
              addPhotos(clipboard.files.length ? Array.from(clipboard.files) : items.flatMap(item => item.getAsFile() ?? []));
            }}
            onKeyDown={(event) => {
              if (slash.handleKey(event) || event.nativeEvent.isComposing || event.keyCode === 229) return;
              if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void start(); }
            }} />
          <span className={styles.voice} data-new-chat-voice="true"><OneVoiceInputHelp locale={locale} composerRef={inputRef} disabled={busy} surface="work" /></span>
          <button type="button" className={styles.send} aria-label={choiceLabel ?? actionLabel} title={choiceLabel ?? actionLabel} disabled={busy || !!reviewStart || !hasContent || blockedCommand} data-new-chat-send="true" onMouseDown={choiceLabel ? e => e.preventDefault() : undefined} onClick={() => void start()}>{choiceLabel ? <IconSearch size={19} /> : pickingPermission ? <IconShield size={20} /> : <IconArrowUp size={20} strokeWidth={2} />}</button>
        </div>
        <div ref={toolsRef} className={styles.row}>
          <div className={styles.drops} data-start-menu-area="true">
            {work && planMode && <button type="button" className={styles.drop} data-work-plan="true" disabled={busy}
              title={t("chatinput.plan_mode")} aria-label={locale === "ko" ? "계획 모드 해제" : "Exit plan mode"}
              onClick={() => { setPlanMode(false); inputRef.current?.focus(); }}>
              <IconRoute size={15} /><span>{t("chatinput.plan_mode")}</span><IconClose size={12} />
            </button>}
            <div className={styles.dropWrap}>
              <button type="button" className={styles.drop} aria-haspopup="menu" aria-expanded={menu === "project"} data-start-project="true" aria-label={projectName} title={projectName} disabled={busy} onClick={() => setMenu(menu === "project" ? null : "project")}>
                <IconFolder size={14} /><span className={styles.dropText}>{projectName}</span><IconChevronDown size={13} />
              </button>
              {menu === "project" ? (
                // menu is at most 320px tall (it used to grow with every project and ran under the window edge). It opens upward when the
                // start screen has no room for it below the button.
                <div ref={menuRef} className={`${styles.menu} ${styles.projectMenu}`} role="menu" aria-label={copy.projectLabel} data-start-project-menu="down">
                  <div className={styles.menuFixed}>
                    <button type="button" role="menuitem" className={styles.item} data-start-add-environment="true" onClick={() => { setMenu(null); setEnv({ grant: null, busy: false, error: null }); }}>
                      <IconPlus size={15} /><span className={styles.itemText}>{copy.newProject}</span>
                    </button>
                    <button type="button" role="menuitemradio" aria-checked={projectId === null && makeEmpty} className={styles.item} data-start-empty="true"
                      onClick={() => { pickedHere.current = true; setMakeEmpty(true); setProjectId(null); setMenu(null); }}>
                      <IconFolder size={15} /><span className={styles.itemText}>{copy.emptyProject}</span>{projectId === null && makeEmpty ? <IconCheck size={14} /> : null}
                    </button>
                    <button type="button" role="menuitemradio" aria-checked={projectId === null && !makeEmpty} className={styles.item} data-start-no-project="true"
                      onClick={() => { pickedHere.current = true; setMakeEmpty(false); setProjectId(null); setMenu(null); }}>
                      <IconCode size={15} /><span className={styles.itemText}>{copy.noProject}</span>{projectId === null && !makeEmpty ? <IconCheck size={14} /> : null}
                    </button>
                  </div>
                  {projectList.length || projects === "failed" ? <div className={styles.rule} role="separator" /> : null}
                  {projectList.length || projects === "failed" ? (
                    <div className={styles.menuScroll} data-start-project-list="true">
                      {projects === "failed" ? <p className={styles.note} role="alert">{copy.projectsFailed}</p> : null}
                      {projectList.map((project) => (
                        <button key={project.id} type="button" role="menuitemradio" aria-checked={project.id === projectId} className={styles.item} data-project-id={project.id}
                          onClick={() => { pickedHere.current = true; setMakeEmpty(false); setProjectId(project.id); setMenu(null); }}>
                          <IconFolder size={15} /><span className={styles.itemText}>{project.name}</span>{project.id === projectId ? <IconCheck size={14} /> : null}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
            <div className={styles.dropWrap}>
              <button type="button" className={styles.drop} aria-haspopup="menu" aria-expanded={menu === "agents"} data-start-session="true" aria-label={sessionName} title={sessionName} disabled={busy || photos.length > 0} onClick={() => setMenu(menu === "agents" ? null : "agents")}>
                {selected.length === 0 ? <IconCode size={14} /> : <IconUsers size={14} />}<span className={styles.dropText}>{sessionName}</span><IconChevronDown size={13} />
              </button>
              {menu === "agents" ? (
                <div ref={menuRef} className={`${styles.menu} ${styles.menuWide}`} role="menu" aria-label={copy.workSession}>
                  <button type="button" role="menuitemradio" aria-checked={selected.length === 0} className={styles.item} data-start-work-session="true" onClick={() => { setSelected([]); setMenu(null); }}>
                    <IconCode size={15} /><span className={styles.itemText}>{copy.workSession}</span>{selected.length === 0 ? <IconCheck size={14} /> : null}
                  </button>
                  <div className={styles.rule} role="separator" />
                  <label className={styles.search}><IconSearch size={14} />
                    <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={copy.findAgent} aria-label={copy.findAgent} />
                  </label>
                  <div className={styles.agents} role="group" aria-label={copy.findAgent}>
                    {agents === "loading" ? <p className={styles.note}>{copy.agentsLoading}</p>
                      : agents === "failed" ? <p className={styles.note} role="alert">{copy.agentsFailed}</p>
                      : list.length === 0 ? <p className={styles.note}>{copy.agentsNone}</p>
                      : shown.length === 0 ? <p className={styles.note}>{copy.agentsNoMatch}</p>
                      : shown.map((agent) => {
                        const checked = selected.includes(agent.id), only1to1 = callOnly.has(agent.id);
                        const blocked = only1to1 && selected.length > 0 && !checked;
                        return (
                          <button key={agent.id} type="button" role="menuitemcheckbox" aria-checked={checked} className={styles.item} data-agent-id={agent.id} disabled={blocked}
                            onClick={() => setSelected((current) => toggleSelection(current, agent.id, callOnly))}>
                            <OneAgentPortrait status="quiet" label={nameOf(agent)} tone={agent.tone} size="small" />
                            <span className={styles.itemText}>{nameOf(agent)}{only1to1 ? <small className={styles.sub}>{copy.callOnly}</small> : null}</span>
                            <span className={styles.box} data-checked={checked ? "true" : undefined} aria-hidden="true">{checked ? <IconCheck size={12} /> : null}</span>
                          </button>
                        );
                      })}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
          <div className={styles.trail} data-start-words="true" data-fit-end>
            {work && <div style={{ position: "relative" }} data-start-menu-area="true">
              <button type="button" data-one-composer-trigger="true" disabled={busy}
                data-access={permissions} data-fit-chip="permission" aria-label={permissionLabel} title={permissionLabel}
                aria-expanded={menu === "permissions"} aria-haspopup="menu"
                onClick={() => setMenu(menu === "permissions" ? null : "permissions")}>
                <IconShield size={15} /><span>{t(`chatinput.perm.${permissions}`)}</span>
              </button>
              {menu === "permissions" && (
                <div ref={menuRef} className={styles.menu} style={{ width: 310 }}
                  role="menu" aria-label={t("chatinput.perm.title")}
                  onKeyDown={event => {
                    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
                    event.preventDefault();
                    const rows = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'));
                    const index = rows.findIndex(row => row === document.activeElement);
                    const next = event.key === "Home" ? 0 : event.key === "End" ? rows.length - 1
                      : (index + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
                    rows[next]?.focus();
                  }}>
                  {(["read", "write", "full"] as const).map(level => (
                    <button key={level} type="button" className={styles.item} role="menuitemradio"
                      aria-checked={permissions === level} autoFocus={permissions === level}
                      onClick={() => { setPermissions(level); setMenu(null); inputRef.current?.focus(); }}>
                      <IconShield size={14} />
                      <span className={styles.itemText}>{t(`chatinput.perm.${level}`)}
                        <small className={styles.sub} style={{ whiteSpace: "normal" }}>{t(`chatinput.perm.${level}.desc`)}</small>
                      </span>
                      {permissions === level && <IconCheck size={14} />}
                    </button>
                  ))}
                </div>
              )}
            </div>}
            <OneRuntimeChips modelPickerRef={setModelPicker} chatId={null} locale={locale} disabled={busy} draftSelection={{ value: pickedRuntime, onChange: setPickedRuntime }} />
          </div>
        </div>
        {busy ? <p className={styles.status} role="status">{copy.working}</p> : null}
        {work && text.trim() === "/goal" && (
          <p className={styles.note} role="status">{goalArgumentHint(locale === "ko")}</p>
        )}
        {work && text.trim() === "/archive" && (
          <p className={styles.note} role="status">{locale === "ko" ? "보관할 대화를 먼저 여세요." : "Open the conversation you want to archive first."}</p>
        )}
        {work && namedSession(text) && (
          <p className={styles.note} role="status">{locale === "ko" ? "이미 새 대화입니다. 첫 메시지를 입력하세요." : "This is already a new chat. Enter your first message."}</p>
        )}
        {work && extraLocalArgument(text) && <p className={styles.note} role="status">
          {locale === "ko" ? extraLocalArgument(text) + "만 입력하세요." : "Enter " + extraLocalArgument(text) + " on its own."}
        </p>}
        {work && hasPermissionArgument(text) && (
          <p className={styles.note} role="status">{locale === "ko" ? "/permissions만 입력한 뒤 목록에서 권한을 선택하세요." : "Enter /permissions on its own, then choose a permission level."}</p>
        )}
        {reviewStart && (
          <div role="alert" className={styles.error} data-new-chat-error="true"
            style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            {reviewStart === "pending"
              ? (locale === "ko" ? "이전 대화 생성 결과를 기다리고 있습니다. 초안은 수정할 수 있습니다." : "Waiting for the previous chat request. You can edit your draft.")
              : <>
                  <span>{locale === "ko" ? "메시지를 보내지 않았습니다. 새 대화가 생겼는지 목록을 확인하세요." : "Message unsent. Check the chat list for a new conversation."}</span>
                  <button type="button" className={styles.drop} data-review-start="true"
                    onClick={() => { setReviewStart(null); inputRef.current?.focus(); }}>
                    {locale === "ko" ? "확인" : "Got it"}
                  </button>
                </>}
          </div>
        )}
        {!reviewStart && slash.changed ? <div role="status" className={styles.error}>{slash.changeNotice}</div> : null}
        {!reviewStart && slash.warning && <p role="status" className={styles.error}>{slash.warning}</p>}
        {error ? <p className={styles.error} role="alert" data-new-chat-error="true">{error}</p> : null}
        {fileNote ? <p className={styles.note} role="status" data-new-chat-file-note="true">{copy.pasteFilesLater}</p> : null}
      </div>
      {resumeSearch !== null && work && !photos.length && !makeEmpty && <WorkResumeDialog initialQuery={resumeSearch} ko={locale === "ko"}
        projectId={projectId} onClose={() => setResumeSearch(null)} onResume={id => onStarted(id, "work")} />}
      {inventory && <WorkPluginsDialog key={inventory} mcp={inventory === "/mcp"} ko={locale === "ko"} onClose={() => setInventory(null)} />}
      {usageOpen && <WorkUsageDialog kind={pickedRuntime?.kind} ko={locale === "ko"} onClose={() => setUsageOpen(false)} />}
      <OneBottomSheet open={env !== null} onClose={() => setEnv(null)} closeLabel={copy.close} size="compact" title={copy.envTitle} titleId="new-chat-env-title" ariaLabelledBy="new-chat-env-title"
        description={copy.envBody} dataAttributes={{ "data-new-chat-env": "true" }}
        footer={<>
          <PopupAction onClick={() => setEnv(null)}>{copy.envCancel}</PopupAction>
          <PopupAction primary data-env-add="true" disabled={!env?.grant || env.busy} onClick={() => void addEnvironment()}>{copy.envAdd}</PopupAction>
        </>}>
        <div className={styles.envBody}>
          <div className={styles.envDrop} data-env-drop="true"
            onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; }}
            onDrop={(event) => {
              event.preventDefault();
              const file = event.dataTransfer.files?.[0];
              if (!file) return;
              void grantForDroppedFile(file).then((grant) => setEnv((current) => (current ? { ...current, grant: grant && grant.kind === "directory" ? grant : null, error: grant && grant.kind === "directory" ? null : copy.envNoDrop } : current)));
            }}>
            <IconFolder size={22} />
            <strong>{env?.grant ? copy.envPicked(folderName(env.grant)) : copy.envDrop}</strong>
            <PopupAction data-env-choose="true" onClick={() => { void ipc()?.workspace.selectFolder().then((grant) => { if (grant) setEnv((current) => (current ? { ...current, grant, error: null } : current)); }).catch(() => setEnv((current) => (current ? { ...current, error: copy.envFailed } : current))); }}>{copy.envChoose}</PopupAction>
          </div>
          {env?.error ? <p className={styles.error} role="alert">{env.error}</p> : null}
          <button type="button" className={styles.github} data-env-github="true" onClick={() => { setEnv(null); openProjectSettings({ mode: "create", sourceType: "github" }); }}>
            <IconGithub size={16} /><span>{copy.envGithub}</span>
          </button>
        </div>
      </OneBottomSheet>
    </div>
  );
}
