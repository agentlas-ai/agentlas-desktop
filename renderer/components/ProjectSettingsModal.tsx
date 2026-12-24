"use client";

import { useEffect, useRef, useState } from "react";
import { ipc } from "@/lib/ipc";
import { useT } from "@/lib/i18n";
import { invalidateViewData } from "@/lib/view-data-cache";
import { confirmPopup } from "@/lib/popup";
import { projectAgentLimitMessage } from "@/lib/project-agent-roster";
import type { NewProjectSource, ProjectSettingsRequest } from "@/lib/project-settings";
import type { FsPathGrant, Project, ProjectAgentPoolMember } from "@/lib/types";
import { IconArrowLeft, IconCheck, IconFolder, IconGithub, IconPlus } from "./Icon";
import { projectSettingsPatch } from "@/lib/edit-patch";
import styles from "./ProjectSettingsModal.module.css";

/** What the two fields hold. The browser cuts longer input without a word, so a field near its limit says how much it holds (the store keeps a goal of at most 1,200 too). */
export const PROJECT_NAME_LIMIT = 160;
export const PROJECT_GOAL_LIMIT = 1200;

export function ProjectSettingsModal({ request, onClose, onSaved, onBackgroundError }: {
  request: ProjectSettingsRequest;
  onClose: () => void;
  onSaved: (project: Project) => void;
  onBackgroundError?: (message: string) => void;
}) {
  const { locale, t } = useT();
  const ko = locale === "ko";
  const editing = request.mode === "edit";
  // One screen: name, folder, goal. A new project starts as "decide the folder later" (the app prepares its own folder, as the
  // empty project always did) unless the caller chose a source. A project has no page of its own, so deleting it is here too.
  const [source, setSource] = useState<NewProjectSource | "sample" | null>(request.mode === "create" ? request.sourceType ?? "empty" : null);
  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(editing);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [name, setName] = useState("");
  const [instructions, setInstructions] = useState("");
  const [goal, setGoal] = useState("");
  const [agentPool, setAgentPool] = useState<ProjectAgentPoolMember[]>([]);
  const [folderPath, setFolderPath] = useState("");
  const [folderGrant, setFolderGrant] = useState<FsPathGrant | null>(null);
  const [githubUrl, setGithubUrl] = useState("");
  const [connectedGithub, setConnectedGithub] = useState("");
  const [pending, setPending] = useState<"folder" | "github" | "save" | null>(null);
  const [error, setError] = useState("");
  const pageRef = useRef<HTMLElement>(null);
  const mounted = useRef(false);
  const operation = useRef(false);
  const nameEdited = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onBackgroundErrorRef = useRef(onBackgroundError);
  onBackgroundErrorRef.current = onBackgroundError;

  function requestClose() {
    onCloseRef.current();
  }

  function reportFailure(visibleMessage: string, backgroundMessage: string) {
    if (mounted.current) setError(visibleMessage);
    else onBackgroundErrorRef.current?.(backgroundMessage);
  }

  useEffect(() => {
    mounted.current = true;
    pageRef.current?.focus();
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (request.mode !== "edit") return;
    let cancelled = false;
    setLoading(true);
    setError("");
    const api = ipc();
    void (api ? api.projects.get(request.projectId) : Promise.reject(new Error("bridge unavailable"))).then((saved) => {
      if (cancelled) return;
      if (!saved) throw new Error("project unavailable");
      setProject(saved);
      setSource(saved.sourceType);
      setName(saved.name);
      setInstructions(saved.systemPrompt ?? "");
      setGoal(saved.description ?? "");
      setAgentPool(saved.agentPool ?? []);
      setFolderPath(saved.folderPath ?? "");
      setGithubUrl(saved.sourceType === "github" ? saved.sourceRef ?? "" : "");
      setConnectedGithub(saved.sourceType === "github" ? saved.sourceRef ?? "" : "");
    }).catch(() => {
      if (!cancelled) setError(ko ? "프로젝트를 불러오지 못했습니다. 다시 시도해 주세요." : "Could not load this project. Please try again.");
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [request.mode === "edit" ? request.projectId : null, loadAttempt, ko]);

  const managed = source === "empty" || source === "sample";
  const sourceReady = managed || (source === "local"
    ? Boolean(folderGrant || (project?.sourceType === "local" && project.folderPath))
    : source === "github" && Boolean(folderPath && connectedGithub && connectedGithub === githubUrl.trim()));
  const canSave = Boolean(source && sourceReady && name.trim() && !pending && (!editing || project));

  function selectSource(next: NewProjectSource) {
    setSource(next);
    setError("");
    setFolderGrant(null);
    setFolderPath("");
    setConnectedGithub("");
  }

  // `startNow`: the press was "Local folder" on a new project with nothing else typed or chosen, so the folder is the whole decision and the
  // project is made as soon as it is picked (Codex: new chat, folder, send). Anything typed first keeps the Create button for review.
  async function chooseFolder(startNow = false) {
    if (operation.current) return;
    operation.current = true;
    setPending("folder"); setError("");
    let made: { grant: FsPathGrant; name: string } | null = null;
    try {
      const api = ipc();
      if (!api) throw new Error("bridge unavailable");
      const picked = await api.workspace.selectFolder();
      if (!mounted.current || !picked) return;
      setFolderGrant(picked); setFolderPath(picked.path);
      const folderName = picked.path.split(/[\\/]/).filter(Boolean).at(-1) ?? "";
      if (!editing && !nameEdited.current) setName(folderName);
      if (startNow && !editing && !nameEdited.current && !goal.trim() && !instructions.trim() && agentPool.length === 0 && folderName) made = { grant: picked, name: folderName };
    } catch {
      reportFailure(
        ko ? "폴더를 연결하지 못했습니다. 다시 선택해 주세요." : "Could not connect the folder. Please select it again.",
        ko ? "백그라운드 폴더 연결에 실패했습니다. 프로젝트 설정을 다시 열어 시도해 주세요." : "The background folder connection failed. Reopen project settings to try again.",
      );
    } finally {
      operation.current = false;
      if (mounted.current) setPending(null);
    }
    if (made) await save({ source: "local", folderGrant: made.grant, name: made.name });
  }

  function githubFailure(capability: "repository" | "github_client" | "github_auth" | "destination" | "clone" | "ready") {
    const messages = {
      repository: ko ? "GitHub 저장소 주소를 확인해 주세요." : "Check the GitHub repository URL.",
      github_client: ko ? "GitHub 연결에 필요한 GitHub CLI를 사용할 수 없습니다." : "The GitHub CLI required to connect is unavailable.",
      github_auth: ko ? "GitHub 로그인이 필요합니다. 로그인 후 다시 연결해 주세요." : "Sign in to GitHub and connect again.",
      destination: ko ? "저장할 폴더를 선택해 주세요." : "Choose a folder to save the repository.",
      clone: ko ? "저장소를 복제하지 못했습니다. 접근 권한과 연결을 확인해 주세요." : "Could not clone the repository. Check access and connection.",
      ready: "",
    };
    return messages[capability];
  }

  async function connectGithub() {
    if (operation.current || !githubUrl.trim()) return;
    operation.current = true;
    setPending("github"); setError("");
    try {
      const api = ipc();
      if (!api) throw new Error("bridge unavailable");
      const result = await api.projects.connectGithub(githubUrl.trim());
      if (result.status === "connected") {
        if (!mounted.current) return;
        setGithubUrl(result.repositoryUrl); setConnectedGithub(result.repositoryUrl);
        setFolderGrant(result.folderGrant); setFolderPath(result.folderGrant.path);
        if (!editing && !nameEdited.current) setName(result.folderGrant.path.split(/[\\/]/).filter(Boolean).at(-1) ?? "");
      } else if (result.status === "action_required") {
        const message = githubFailure(result.capability);
        reportFailure(message, ko ? `백그라운드 GitHub 연결 실패: ${message}` : `Background GitHub connection failed: ${message}`);
      }
    } catch {
      reportFailure(
        ko ? "저장소를 연결하지 못했습니다. 주소와 연결 상태를 확인해 주세요." : "Could not connect the repository. Check its URL and your connection.",
        ko ? "백그라운드 GitHub 연결에 실패했습니다. 프로젝트 설정을 다시 열어 시도해 주세요." : "The background GitHub connection failed. Reopen project settings to try again.",
      );
    } finally {
      operation.current = false;
      if (mounted.current) setPending(null);
    }
  }

  /** `picked`: the values chooseFolder just set, which this render's state does not hold yet. */
  async function save(picked?: { source: "local"; folderGrant: FsPathGrant; name: string }) {
    const source_ = picked?.source ?? source;
    const folderGrant_ = picked?.folderGrant ?? folderGrant;
    const name_ = picked?.name ?? name;
    if ((!picked && !canSave) || operation.current || !source_) return;
    operation.current = true;
    setPending("save"); setError("");
    try {
      const api = ipc();
      if (!api) throw new Error("bridge unavailable");
      const common = { name: name_.trim(), description: goal.trim() || null, systemPrompt: instructions.trim() || null, agentPool };
      // Create sends the whole spec. An edit sends only what differs from the project as it was read when the dialog opened,
      // so a field the owner never touched (or one changed elsewhere since) is not written back from this screen's copy.
      const saved = project
        ? await api.projects.update(project.id, { ...projectSettingsPatch(project, { name, goal, instructions, agentPool }), ...(folderGrant ? { folderGrant, ...(source === "github" ? { sourceRef: connectedGithub } : {}) } : {}) })
        : await api.projects.create({ ...common, sourceType: source_, sourceRef: source_ === "github" ? connectedGithub : null, folderGrant: source_ === "empty" || source_ === "sample" ? null : folderGrant_ });
      invalidateViewData("dashboard.projects");
      window.dispatchEvent(new CustomEvent("agentlas:projects-changed", { detail: { projectId: saved.id } }));
      if (mounted.current) onSaved(saved);
    } catch (failure) {
      const planMessage = projectAgentLimitMessage(failure, ko);
      reportFailure(
        planMessage ?? (ko ? "저장하지 못했습니다. 입력은 유지되어 있으니 다시 시도해 주세요." : "Could not save. Your entries are preserved; please try again."),
        planMessage ?? (ko ? "백그라운드 저장에 실패했습니다. 프로젝트 설정을 다시 열어 시도해 주세요." : "The background save failed. Reopen project settings to try again."),
      );
    } finally {
      operation.current = false;
      if (mounted.current) setPending(null);
    }
  }

  // The one place a project is deleted. Its chats keep their rows under "No project"; the folder is never touched (the confirm text says so).
  async function removeProject() {
    if (!project || operation.current) return;
    if (!await confirmPopup(t("project.confirm_delete", { name: project.name }), { locale, tone: "danger", confirmLabel: ko ? "삭제" : "Delete" })) return;
    if (operation.current) return;
    operation.current = true;
    setPending("save"); setError("");
    try {
      const api = ipc();
      if (!api) throw new Error("bridge unavailable");
      await api.projects.remove(project.id);
      invalidateViewData("dashboard.projects");
      window.dispatchEvent(new CustomEvent("agentlas:projects-changed", { detail: { projectId: project.id } }));
      onCloseRef.current();
    } catch {
      reportFailure(
        ko ? "삭제하지 못했습니다. 프로젝트는 그대로 있어요. 다시 시도해 주세요." : "Could not delete. The project is unchanged; please try again.",
        ko ? "백그라운드 삭제에 실패했습니다. 프로젝트 설정을 다시 열어 시도해 주세요." : "The background delete failed. Reopen project settings to try again.",
      );
    } finally {
      operation.current = false;
      if (mounted.current) setPending(null);
    }
  }

  // A field with a length limit says so: the browser cuts a longer paste silently, and the person reads a short name where they typed a long one.
  const limitNote = (length: number, limit: number) => length >= Math.floor(limit * 0.8)
    ? <small className={styles.count} data-limit={length >= limit ? "true" : undefined} data-project-limit={limit} aria-live="polite">{length.toLocaleString()} / {limit.toLocaleString()}{length >= limit ? (ko ? " · 여기까지만 저장돼요" : " · this is the most that is kept") : ""}</small> : null;
  const nameField = <label className={styles.field}><span>{ko ? "프로젝트 이름" : "Project name"}</span>
    <input value={name} maxLength={PROJECT_NAME_LIMIT} onChange={(event) => { nameEdited.current = true; setName(event.target.value); }} placeholder={ko ? "예: 고양이 왕국" : "e.g. Cat Kingdom"} disabled={Boolean(pending)} />
    {limitNote(name.length, PROJECT_NAME_LIMIT)}
  </label>;
  // Work 자동 팀(PLAN §6)은 이름과 목표로 역할을 정한다. 목표는 project.description 에 저장된다.
  const goalField = <label className={`${styles.field} ${styles.goalField}`}><span>{ko ? "프로젝트 목표" : "Project goal"}</span>
    <textarea value={goal} rows={2} maxLength={PROJECT_GOAL_LIMIT} onChange={(event) => setGoal(event.target.value)} placeholder={ko ? "예: 쇼핑몰 홈페이지를 새로 만들고 SNS로 알리기" : "e.g. Rebuild my store homepage and promote it on social media"} disabled={Boolean(pending)} data-project-goal />
    {limitNote(goal.length, PROJECT_GOAL_LIMIT)}
  </label>;
  const instructionField = <details className={styles.instructions}>
    <summary>{ko ? "프로젝트 지시" : "Project instructions"}<span>{ko ? "선택" : "Optional"}</span></summary>
    <label className={styles.field}><span>{ko ? "이 프로젝트에서 지킬 기준" : "Guidelines for this project"}</span>
      <textarea value={instructions} rows={3} onChange={(event) => setInstructions(event.target.value)} placeholder={ko ? "예: 한국어로 설명하고, 기존 디자인을 유지해 주세요." : "e.g. Keep the existing design and explain changes clearly."} disabled={Boolean(pending)} />
    </label>
  </details>;

  const sourceOptions: Array<{ id: NewProjectSource; label: string; detail: string; icon: React.ReactNode }> = [
    { id: "empty", label: ko ? "나중에 정하기" : "Decide later", detail: ko ? "앱이 전용 폴더를 준비합니다" : "The app prepares its own folder", icon: <IconPlus size={17} /> },
    { id: "local", label: ko ? "로컬 폴더" : "Local folder", detail: ko ? "내 데스크탑의 폴더" : "A folder on this computer", icon: <IconFolder size={17} /> },
    { id: "github", label: "GitHub", detail: ko ? "저장소 주소로 연결" : "Connect a repository URL", icon: <IconGithub size={17} /> },
  ];
  const caption = editing ? (ko ? "프로젝트 설정" : "Project settings") : (ko ? "새 프로젝트" : "New project");
  const folderBlock = <div className={styles.sourceBody}>
    {!editing && <div role="radiogroup" aria-label={ko ? "작업 폴더" : "Work folder"} className={styles.sourceChoices} data-project-source-choices>
      {sourceOptions.map((option) => <button key={option.id} type="button" role="radio" aria-checked={source === option.id} data-project-source={option.id} disabled={Boolean(pending)}
        className={styles.sourceChoice} data-selected={source === option.id} onClick={() => { selectSource(option.id); /* A local folder is the next thing to pick: open the picker now (one press, as Codex and Claude do). Cancel leaves "Choose folder" in place. */ if (option.id === "local") void chooseFolder(true); }}>{option.icon}<strong>{option.label}</strong><span>{option.detail}</span></button>)}
    </div>}
    {source === "github" ? <label className={styles.field}><span>{ko ? "GitHub 주소" : "GitHub URL"}</span><div className={styles.urlRow}>
      <input type="url" aria-label={ko ? "GitHub 주소" : "GitHub URL"} value={githubUrl} placeholder="https://github.com/owner/repository" disabled={Boolean(pending)} onChange={(event) => { setGithubUrl(event.target.value); setConnectedGithub(""); setFolderGrant(null); setFolderPath(""); }} />
      <button type="button" className={styles.secondary} onClick={() => void connectGithub()} disabled={!githubUrl.trim() || Boolean(pending)}>{pending === "github" ? (ko ? "연결 중…" : "Connecting…") : (ko ? "연결" : "Connect")}</button>
    </div></label> : null}
    {source === "github" || source === "local" ? <div className={styles.folder} data-connected={Boolean(folderPath)}>
      <span className={styles.folderIcon}><IconFolder size={26} /></span>
      <div><strong>{folderPath ? folderPath.split(/[\\/]/).filter(Boolean).at(-1) : (ko ? "연결된 폴더가 없어요" : "No folder connected")}</strong><span>{folderPath || (ko ? "프로젝트에 사용할 폴더를 선택해 주세요." : "Choose a folder for this project.")}</span></div>
      {folderPath ? <button type="button" className={styles.secondary} data-project-open-folder="true" onClick={() => void ipc()?.fs?.openPath(folderPath).catch(() => undefined)}>{ko ? "폴더 열기" : "Open folder"}</button> : null}
      {source === "local" ? <button type="button" className={styles.secondary} onClick={() => void chooseFolder()} disabled={Boolean(pending)}>{pending === "folder" ? (ko ? "선택 중…" : "Selecting…") : folderPath ? (ko ? "변경" : "Change") : (ko ? "폴더 선택" : "Choose folder")}</button> : folderPath ? <IconCheck size={18} /> : null}
    </div> : <p className={styles.hint}>{project?.folderPath ? <button type="button" className={styles.secondary} data-project-open-folder="true" onClick={() => void ipc()?.fs?.openPath(project.folderPath as string).catch(() => undefined)}>{ko ? "폴더 열기" : "Open folder"}</button> : null}{project?.folderPath || (ko ? "만들기를 누르면 ~/.agentlas/projects/에 전용 폴더를 준비합니다. 폴더는 나중에 바꿀 수 있어요." : "Creating the project prepares its own folder in ~/.agentlas/projects/. You can change the folder later.")}</p>}
  </div>;

  return (
    <section ref={pageRef} tabIndex={-1} className={styles.dialog} aria-labelledby="project-settings-title" aria-busy={Boolean(pending)} data-project-settings
      // Esc is the keyboard's Cancel: nothing is saved and the page closes, as the Cancel button does. A key an input method is still composing is not Esc.
      onKeyDown={(event) => { if (event.key === "Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing) { event.preventDefault(); requestClose(); } }}>
      <div className={styles.layout}>
        <aside className={styles.nav}>
          <button className={styles.back} type="button" onClick={requestClose}><IconArrowLeft size={16} />{ko ? "뒤로" : "Back"}</button>
          <div className={styles.projectMark}><IconFolder size={20} /></div>
          <strong className={styles.projectName}>{project?.name || (ko ? "새 프로젝트" : "New project")}</strong>
          <span className={styles.navCaption}>{caption}</span>
          <div className={styles.navFoot}><span>Agentlas</span></div>
        </aside>
        <div className={styles.right}>
          <header className={styles.header}>
            <div><h2 id="project-settings-title">{editing ? (ko ? "프로젝트 설정" : "Project settings") : (ko ? "새 프로젝트" : "New project")}</h2>
              <p>{ko ? "이름만 있으면 시작할 수 있어요. 폴더와 목표는 나중에 정해도 됩니다." : "A name is enough to start. The folder and goal can wait."}</p>
            </div>
          </header>
          <div className={styles.content}>
            {loading ? <p role="status">{ko ? "프로젝트를 불러오는 중…" : "Loading project…"}</p> : editing && !project ? <div role="alert"><p>{error}</p><button className={styles.secondary} onClick={() => setLoadAttempt((value) => value + 1)}>{ko ? "다시 시도" : "Retry"}</button></div> : <div className={styles.sourceBody}>
              {nameField}
              {folderBlock}
              {goalField}
              {instructionField}
            </div>}
          </div>
          {source && !loading && (!editing || project) && <footer className={styles.footer}>
            <div className={styles.feedback} aria-live="polite">{error ? <span role="alert" className={styles.error}>{error}</span> : pending ? (ko ? "닫아도 작업은 백그라운드에서 계속됩니다." : "You can close this window; the operation will continue in the background.") : !name.trim() ? (ko ? "프로젝트 이름을 적어 주세요." : "Give your project a name.") : !sourceReady ? (ko ? "폴더를 연결하거나 '나중에 정하기'를 고르세요." : "Connect a folder, or choose “Decide later”.") : ""}</div>
            {editing && project ? <button className={styles.danger} type="button" data-project-delete="true" onClick={() => void removeProject()} disabled={Boolean(pending)}>{ko ? "프로젝트 삭제" : "Delete project"}</button> : null}
            <button className={styles.secondary} type="button" onClick={requestClose}>{pending ? (ko ? "백그라운드에서 계속" : "Continue in background") : (ko ? "취소" : "Cancel")}</button>
            <button className={styles.primary} type="button" onClick={() => void save()} disabled={!canSave}>{pending === "save" ? (ko ? "저장 중…" : "Saving…") : editing ? (ko ? "저장" : "Save changes") : (ko ? "프로젝트 만들기" : "Create project")}</button>
          </footer>}
        </div>
      </div>
    </section>
  );
}
