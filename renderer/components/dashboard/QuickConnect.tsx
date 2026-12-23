"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { IconChevronRight, IconExternalLink } from "@/components/Icon";
import { usePluginBrandMap } from "@/components/PluginLogo";
import {
  ConnectorCarousel, ConnectorCarouselCard, type ConnectorCarouselCardProps,
} from "@/components/connectors/ConnectorCarousel";
import { curatedCatalogServices, hasCatalogId, isKnownCatalogOAuthServer } from "@/components/connectors/curatedCatalog";
import { ToolLogo } from "@/components/plugins/ToolLogo";
import { connectionState } from "@/components/plugins/toolsModel";
import { useT } from "@/lib/i18n";
import { ipc } from "@/lib/ipc";
import { afterGoogleReturn, onReturnToGoogleConnections } from "@/lib/google-connections-return";
import type { BrowserSite } from "@/lib/types";
import type { BrowserSessionProbeResult } from "@shared/browser-session-probe";
import {
  requiresGmailDataUseConsent,
  type DesktopGoogleConnection, type DesktopGoogleConnectionId, type DesktopGoogleConnectionStartOptions,
  type DesktopGoogleConnectionState, type DesktopGoogleConnectionsBridge, type DesktopGoogleConnectionsSnapshot,
} from "@shared/desktop-google-connections";
import styles from "./QuickConnect.module.css";

declare global {
  interface Window { agentlasGoogleConnections?: DesktopGoogleConnectionsBridge }
}

const googleServices = [
  { id: "google-drive-files", ko: "Google Drive", en: "Google Drive", summaryKo: "선택한 Google Drive 파일을 찾고 읽어요.", summaryEn: "List, search, and read selected Google Drive files." },
  { id: "gmail-read", ko: "Gmail 읽기", en: "Gmail read", summaryKo: "받은 메일 검색과 읽기", summaryEn: "Search and read email" },
  { id: "gmail-send", ko: "Gmail 보내기", en: "Gmail send", summaryKo: "메일 작성과 발송", summaryEn: "Write and send email" },
] as const;

type CatalogConnectorState = "off" | "enabled" | "connected" | "authorized" | "sign_in" | "absent";
type CatalogConnectorId = typeof curatedCatalogServices[number]["id"];
type CardState = NonNullable<ConnectorCarouselCardProps["state"]>;

const unavailable: DesktopGoogleConnectionsSnapshot = { status: "unavailable", connections: [], pending: null, notice: null };
const GITHUB_SITE = "github.com";

function GmailLogo() {
  return (
    <span className={styles.googleLogo}>
      <svg width="28" height="21" viewBox="52 42 88 66" aria-hidden="true">
        {/* Google Gmail brand colours. */}
        <path fill="#4285F4" d="M58 108h14V74L52 59v43c0 3.32 2.69 6 6 6" />
        <path fill="#34A853" d="M120 108h14c3.32 0 6-2.69 6-6V59l-20 15" />
        <path fill="#FBBC04" d="M120 48v26l20-15v-8c0-7.42-8.47-11.65-14.4-7.2" />
        <path fill="#EA4335" d="M72 74V48l24 18 24-18v26L96 92" />
        <path fill="#C5221F" d="M52 51v8l20 15V48l-5.6-4.2c-5.94-4.45-14.4-.22-14.4 7.2" />
      </svg>
    </span>
  );
}

function noticeText(code: string, ko: boolean) {
  switch (code) {
    case "authorization_denied":
    case "authorization_cancelled":
      return ko ? "Google 연결을 취소했어요." : "Google connection was cancelled.";
    case "authorization_expired":
      return ko ? "로그인 시간이 지났어요. 다시 연결해 주세요." : "Sign-in expired. Connect again.";
    case "sign_in_required":
      return ko ? "먼저 Agentlas에 로그인해 주세요." : "Sign in to Agentlas first.";
    case "oauth_blocked":
    case "review_not_allowed":
      return ko ? "이 Google 권한은 아직 사용할 수 없어요." : "This Google permission is unavailable.";
    case "connection_outcome_unknown":
      return ko ? "연결 결과 확인이 늦어지고 있어요. 잠시 후 다시 확인해 주세요." : "Connection status is still unknown. Check again shortly.";
    case "google_account_mismatch":
      return ko ? "선택한 Google 계정으로 로그인해 주세요." : "Sign in with the Google account you selected.";
    default:
      return ko ? "Google 연결을 완료하지 못했어요. 다시 시도해 주세요." : "Could not finish connecting Google. Try again.";
  }
}

function googleAccountState(state: DesktopGoogleConnectionState, ko: boolean): CardState {
  if (state === "connected") return { label: ko ? "연결됨" : "Connected", tone: "positive" };
  if (state === "saved") return { label: ko ? "권한 확인 중" : "Verifying access", tone: "pending" };
  if (state === "reconnect") return { label: ko ? "다시 연결 필요" : "Reconnect needed", tone: "pending" };
  return { label: ko ? "연결 안 됨" : "Not connected", tone: "neutral" };
}

function googleState(snapshot: DesktopGoogleConnectionsSnapshot | null, row: DesktopGoogleConnection | undefined, id: DesktopGoogleConnectionId, ko: boolean): CardState {
  if (snapshot?.pending?.id === id) return { label: ko ? "연결 중" : "Connecting", tone: "pending" };
  const state = row?.accounts?.some((account) => account.state === "connected") ? "connected" : row?.state;
  if (state && state !== "not_connected") return googleAccountState(state, ko);
  if (snapshot?.status === "signed_out") return { label: ko ? "로그인 필요" : "Sign-in needed", tone: "pending" };
  if (!snapshot || snapshot.status === "unavailable") {
    return { label: snapshot ? (ko ? "확인 불가" : "Status unavailable") : (ko ? "확인 중" : "Checking"), tone: "muted" };
  }
  return row?.available
    ? { label: ko ? "연결 가능" : "Available", tone: "neutral" }
    : { label: ko ? "사용 불가" : "Unavailable", tone: "muted" };
}

function catalogState(state: CatalogConnectorState | undefined, ko: boolean): CardState {
  switch (state) {
    case "connected": return { label: ko ? "연결됨" : "Connected", tone: "positive" };
    case "authorized": return { label: ko ? "인증 저장됨" : "Sign-in saved", tone: "pending" };
    case "enabled": return { label: ko ? "켜짐" : "Enabled", tone: "neutral" };
    case "sign_in": return { label: ko ? "로그인 필요" : "Sign-in needed", tone: "pending" };
    case "off": return { label: ko ? "꺼짐" : "Off", tone: "muted" };
    case "absent": return { label: ko ? "카탈로그" : "In catalog", tone: "neutral" };
    default: return { label: ko ? "상태 미확인" : "Status unchecked", tone: "muted" };
  }
}

export function QuickConnect() {
  const { locale } = useT();
  const ko = locale === "ko";
  const brandMap = usePluginBrandMap();
  const [opening, setOpening] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; failed: boolean } | null>(null);
  const [google, setGoogle] = useState<DesktopGoogleConnectionsSnapshot | null>(null);
  const [managedGoogleId, setManagedGoogleId] = useState<DesktopGoogleConnectionId | null>(null);
  const googleAccountsDialog = useRef<HTMLDialogElement>(null);
  const googleAccountsTitleId = useId();
  const [gmailConsent, setGmailConsent] = useState<{ id: "gmail-read" | "gmail-send"; options?: DesktopGoogleConnectionStartOptions } | null>(null);
  const [gmailConsentChecked, setGmailConsentChecked] = useState(false);
  const gmailConsentDialog = useRef<HTMLDialogElement>(null);
  const gmailConsentTitleId = useId();
  const [github, setGitHub] = useState<{ site: BrowserSite | null; proof: BrowserSessionProbeResult | null } | null>(null);
  const [catalog, setCatalog] = useState<Partial<Record<CatalogConnectorId, CatalogConnectorState>>>({});
  const googleRead = useRef(0);
  const catalogRead = useRef(0);
  const githubRead = useRef<{ pending?: Promise<void> }>({});
  const githubConnected = github?.proof?.state === "signed-in";

  useEffect(() => {
    const dialog = gmailConsentDialog.current;
    if (gmailConsent && dialog && !dialog.open) dialog.showModal();
  }, [gmailConsent]);

  const reloadGoogle = useCallback(async (returning = false) => {
    const request = ++googleRead.current;
    const result = await window.agentlasGoogleConnections?.read().catch(() => null) ?? unavailable;
    if (googleRead.current === request) setGoogle((before) => returning ? afterGoogleReturn(before, result) : result);
  }, []);

  const reloadCatalog = useCallback(async () => {
    const request = ++catalogRead.current;
    const api = ipc();
    if (!api) return;
    const installed = await api.mcpTools.listInstalled().catch(() => undefined);
    if (catalogRead.current !== request) return;
    if (!installed) {
      setCatalog({});
      return;
    }
    const entries = await Promise.all(curatedCatalogServices.map(async ({ id }) => {
      const rows = installed.filter((row) => hasCatalogId(row, id));
      const enabled = rows.filter((row) => row.enabled);
      if (!enabled.length) return [id, rows.length ? "off" : "absent"] as const;
      const results = await Promise.all(enabled.filter((row) => isKnownCatalogOAuthServer(row, id)).map(async (row) => {
        const auth = await api.mcpTools.oauthStatus(row.id).catch(() => null);
        if (!auth?.supported) return null;
        if (!auth.connected) return "sign_in";
        const status = await api.mcpTools.test(row.id).catch(() => undefined);
        const state = connectionState(row, status, false);
        if (state === "ready") return "connected";
        return state === "login" ? "sign_in" : "authorized";
      }));
      if (results.includes("connected")) return [id, "connected"] as const;
      if (results.includes("authorized")) return [id, "authorized"] as const;
      if (results.includes("sign_in")) return [id, "sign_in"] as const;
      return [id, "enabled"] as const;
    }));
    if (catalogRead.current === request) setCatalog(Object.fromEntries(entries));
  }, []);

  const reloadGitHub = useCallback(() => {
    const browser = ipc()?.browser;
    if (!browser) return;
    const request = githubRead.current;
    if (request.pending) return request.pending;
    const pending = (async () => {
      try {
        const sites = await browser.listSites();
        if (githubRead.current !== request) return;
        const site = sites.find((saved) => saved.site === GITHUB_SITE) ?? null;
        const proof = site ? await browser.probeSession?.(GITHUB_SITE).catch(() => null) ?? null : null;
        if (githubRead.current === request) setGitHub({ site, proof });
      } catch {
        if (githubRead.current === request) setGitHub(null);
      }
    })();
    request.pending = pending;
    void pending.finally(() => { delete request.pending; });
    return pending;
  }, []);

  useEffect(() => {
    const stop = window.agentlasGoogleConnections?.onChanged(() => void reloadGoogle());
    const stopAuth = ipc()?.auth?.onSessionChanged?.(() => {
      setGoogle(null);
      githubRead.current = {};
      setGitHub(null);
      setCatalog({});
      setNotice(null);
      void reloadGoogle();
      void reloadGitHub();
      void reloadCatalog();
    });
    const onFocus = () => {
      void reloadCatalog();
      void reloadGitHub();
    };
    window.addEventListener("focus", onFocus);
    const stopReturn = onReturnToGoogleConnections(window, () => void reloadGoogle(true));
    void reloadGoogle();
    void reloadGitHub();
    void reloadCatalog();
    return () => {
      googleRead.current += 1;
      catalogRead.current += 1;
      githubRead.current = {};
      stop?.();
      stopAuth?.();
      stopReturn();
      window.removeEventListener("focus", onFocus);
    };
  }, [reloadGoogle, reloadGitHub, reloadCatalog]);

  async function openGitHub() {
    if (opening) return;
    setOpening(GITHUB_SITE);
    setNotice(null);
    const unavailableMessage = ko ? "GitHub 페이지를 열지 못했어요." : "Could not open GitHub.";
    try {
      const browser = ipc()?.browser;
      if (!browser) throw new Error("browser_unavailable");
      const sites = await browser.listSites();
      if (!sites.some((saved) => saved.site === GITHUB_SITE)) await browser.saveSite({ site: GITHUB_SITE, label: "GitHub" });
      if (!(await browser.openLogin(GITHUB_SITE)).ok) throw new Error("browser_open_failed");
      setNotice({ text: ko ? "Agentlas 전용 브라우저에서 GitHub를 열었어요." : "Opened GitHub in the Agentlas browser.", failed: false });
    } catch {
      setNotice({ text: unavailableMessage, failed: true });
    } finally {
      setOpening(null);
    }
  }

  async function startGoogle(id: DesktopGoogleConnectionId, options?: DesktopGoogleConnectionStartOptions) {
    if (opening || google?.pending || !window.agentlasGoogleConnections) return;
    setOpening(id);
    setNotice(null);
    try {
      await window.agentlasGoogleConnections.start(id, options);
    } catch {
      setNotice({ text: noticeText("connection_unavailable", ko), failed: true });
    } finally {
      await reloadGoogle();
      setOpening(null);
    }
  }

  function requestGoogleStart(id: DesktopGoogleConnectionId, options?: DesktopGoogleConnectionStartOptions) {
    if (!requiresGmailDataUseConsent(id)) { void startGoogle(id, options); return; }
    setGmailConsentChecked(false);
    setGmailConsent({ id, options });
  }

  const phase = google?.pending?.phase;
  const waiting = phase === "waiting";
  const pendingLabel = phase === "starting"
    ? (ko ? "Google 로그인 창을 준비하고 있어요." : "Preparing Google sign-in.")
    : phase === "completing"
      ? (ko ? "Google 권한과 연결 계정을 확인하고 있어요." : "Verifying Google access and the connected account.")
      : (ko ? "열린 브라우저에서 Google 로그인을 마쳐 주세요." : "Complete Google sign-in in your browser.");
  const completed = google?.notice?.code === "check_status";
  const completedRow = completed ? google?.connections.find((row) => row.id === google.notice?.id) : undefined;
  const completedState = google?.notice?.accountId
    ? completedRow?.accounts?.find((r) => r.accountId === google.notice?.accountId)?.state
    : google?.notice?.addedAccount ? undefined : completedRow?.state;
  const complete = completedState === "connected" || completedState === "saved";
  const warning = !!phase || !!notice || (!!google && google.status !== "ready") || !!google?.notice;
  const githubState: CardState | undefined = githubConnected
    ? { label: ko ? "연결됨" : "Connected", tone: "positive" }
    : github?.proof?.state === "signed-out" || github?.site?.session.status === "expired"
      ? { label: ko ? "로그인 필요" : "Sign-in needed", tone: "pending" }
      : github?.site?.session.status === "valid"
        ? { label: ko ? "로그인 확인 필요" : "Sign-in unverified", tone: "muted" } : undefined;
  const connectLabel = ko ? "연결" : "Connect";
  const chooseFilesLabel = ko ? "파일 선택" : "Choose files";
  const manageLabel = ko ? "계정 관리" : "Manage accounts";
  const googleBusy = opening !== null || !!phase;
  const managedService = googleServices.find(({ id }) => id === managedGoogleId);
  const managedName = managedService && (ko ? managedService.ko : managedService.en);
  const managedRow = google?.connections.find((row) => row.id === managedGoogleId);

  function showGoogleAccounts(id: DesktopGoogleConnectionId) {
    setManagedGoogleId(id);
    googleAccountsDialog.current?.showModal();
  }

  const googleItems = googleServices.map(({ id, ko: korean, en, summaryKo, summaryEn }) => {
    const row = google?.connections.find((connection) => connection.id === id);
    const name = ko ? korean : en;
    const state = googleState(google, row, id, ko);
    const accounts = row?.accounts ?? [];
    const manage = accounts.length > 0 ? <button type="button" aria-label={`${name} · ${manageLabel}`} aria-haspopup="dialog"
      onClick={() => showGoogleAccounts(id)}>{manageLabel}</button> : undefined;
    const legacyFilePicker = accounts.length === 0 && id === "google-drive-files" && row?.state === "connected"
      ? <button type="button" disabled={googleBusy} onClick={() => requestGoogleStart(id, { refreshPicker: true })}>{chooseFilesLabel}</button> : undefined;
    const maker = accounts.length > 1 ? (ko ? `Google 계정 ${accounts.length}개` : `${accounts.length} Google accounts`)
      : accounts[0]?.accountLabel ?? row?.accountLabel ?? "Google";
    return { id, content: <ConnectorCarouselCard name={name} maker={maker}
      logo={id === "google-drive-files" ? <ToolLogo slug="google-drive" name="Google Drive" frame="card" brandMap={brandMap} /> : <GmailLogo />}
      state={state} metadata={state.tone === "positive" ? manage ?? legacyFilePicker : undefined} detail={ko ? summaryKo : summaryEn}
      action={manage ?? <button type="button" disabled={!row?.available || googleBusy}
        aria-label={`${name} · ${connectLabel}`} aria-busy={opening === id || google?.pending?.id === id || undefined}
        onClick={() => requestGoogleStart(id)}>{connectLabel}<IconChevronRight size={13} /></button>}
    /> };
  });
  const githubItem = { id: "github", content: <ConnectorCarouselCard name="GitHub" maker="GitHub"
    logo={<ToolLogo slug="github-mcp" name="GitHub" frame="card" brandMap={brandMap} />} state={githubState}
    detail={ko ? "저장소, 이슈, 풀 리퀘스트를 열어요." : "Open repositories, issues, and pull requests."}
    action={<button type="button" disabled={opening !== null} aria-label={`GitHub · ${connectLabel}`}
      aria-busy={opening === GITHUB_SITE || undefined} onClick={() => void openGitHub()}>
      {connectLabel}<IconExternalLink size={12} />
    </button>}
  /> };
  const catalogItems = curatedCatalogServices.map(({ id, name, maker, ko: koDetail, en: enDetail }) => {
    const state = catalog[id];
    const entry = state === "sign_in" || state === "authorized" ? "login" : "1";
    return { id, content: <ConnectorCarouselCard name={name} maker={maker}
      logo={<ToolLogo slug={id} name={name} frame="card" brandMap={brandMap} />}
      state={catalogState(state, ko)} detail={ko ? koDetail : enDetail}
      action={<Link href={`/library/mcps?plugin=${id}&connect=${entry}`} aria-label={`${name} · ${connectLabel}`}>
        {connectLabel}<IconChevronRight size={13} />
      </Link>}
    /> };
  });

  const messages = warning ? <>
    {phase && <p role="status">
      {pendingLabel} {waiting && <button type="button" onClick={() => void window.agentlasGoogleConnections?.cancel().catch(() => undefined)}>{ko ? "취소" : "Cancel"}</button>}
    </p>}
    {!phase && google?.status === "signed_out" && <p role="status">{noticeText("sign_in_required", ko)}</p>}
    {!phase && google?.status === "unavailable" && <p role="status">
      {ko ? "Google 연결 상태를 확인하지 못했어요." : "Could not check Google connections."}{" "}
      <button type="button" onClick={() => void reloadGoogle()}>{ko ? "다시 확인" : "Check again"}</button>
    </p>}
    {!phase && google?.status === "ready" && google.notice && (completed
      ? <p role="status">{complete
        ? completedState === "saved" ? (ko ? "Google 권한을 저장했어요." : "Google access saved.") : (ko ? "Google 연결을 확인했어요." : "Google connection verified.")
        : (ko ? "Google에서 승인했어요. 앱에서 권한을 확인하는 중이에요." : "Google approved access. Agentlas is checking permissions.")}{" "}
        {!complete && <button type="button" onClick={() => void reloadGoogle()}>{ko ? "다시 확인" : "Check again"}</button>}
      </p>
      : <p role="alert">{noticeText(google.notice.code, ko)}</p>)}
    {notice && <p role={notice.failed ? "alert" : "status"}>{notice.text}</p>}
  </> : null;

  return <>
    <ConnectorCarousel
      title={ko ? "자주 쓰는 커넥터" : "Frequently used connectors"}
      locale={locale}
      layout="grid"
      action={<Link href="/library/mcps" aria-label={ko ? "더보기 · MCP·플러그인" : "More · MCP and plugins"}>
        {ko ? "더보기" : "More"}<IconChevronRight size={14} />
      </Link>}
      items={[googleItems[0], githubItem, ...catalogItems.slice(0, 2), ...googleItems.slice(1), ...catalogItems.slice(2)]}
      footer={managedGoogleId ? null : messages}
    />
    <dialog ref={googleAccountsDialog} className={styles.googleAccountsDialog} aria-labelledby={googleAccountsTitleId}
      onClose={() => setManagedGoogleId(null)}>
      <header className={styles.googleAccountsHeader}>
        <h3 id={googleAccountsTitleId}>{managedName} · {manageLabel}</h3>
        <button type="button" onClick={() => googleAccountsDialog.current?.close()}>{ko ? "닫기" : "Close"}</button>
      </header>
      {managedGoogleId && managedRow?.accounts?.length ? <ul className={styles.googleAccountsList}>
        {managedRow.accounts.map((account, index) => {
          const label = account.accountLabel ?? (ko ? `Google 계정 ${index + 1}` : `Google account ${index + 1}`);
          const state = google?.pending?.accountId === account.accountId
            ? { label: ko ? "연결 중" : "Connecting", tone: "pending" } : googleAccountState(account.state, ko);
          const pick = account.state === "connected" && managedGoogleId === "google-drive-files";
          const reconnect = account.state === "reconnect" || account.state === "not_connected";
          const action = pick ? chooseFilesLabel : account.state === "reconnect" ? (ko ? "다시 연결" : "Reconnect") : connectLabel;
          return <li key={account.accountId}>
            <div><strong>{label}</strong><span data-tone={state.tone}>{state.label}</span></div>
            {(pick || reconnect) && <button type="button" disabled={googleBusy || (reconnect && !managedRow.available)}
              aria-label={`${label} · ${action}`}
              onClick={() => requestGoogleStart(managedGoogleId, { accountId: account.accountId, ...(pick ? { refreshPicker: true } : {}) })}>{action}</button>}
          </li>;
        })}
      </ul> : null}
      {messages && <div className={styles.googleAccountsMessages}>{messages}</div>}
      {managedGoogleId && managedRow?.accounts && managedRow.available && <button type="button" className={styles.addGoogleAccount}
        disabled={googleBusy} onClick={() => requestGoogleStart(managedGoogleId, { addAccount: true })}>
        {ko ? "Google 계정 추가" : "Add Google account"}
      </button>}
    </dialog>
    <dialog ref={gmailConsentDialog} className={styles.googleAccountsDialog} aria-labelledby={gmailConsentTitleId}
      aria-describedby={`${gmailConsentTitleId}-details`} onClose={() => setGmailConsent(null)}>
      {gmailConsent && <form className={styles.gmailConsentForm} onSubmit={(event) => {
        event.preventDefault();
        if (!gmailConsentChecked || googleBusy) return;
        gmailConsentDialog.current?.close();
        void startGoogle(gmailConsent.id, { ...gmailConsent.options, dataUseAcknowledged: true });
      }}>
        <header className={styles.googleAccountsHeader}>
          <h3 id={gmailConsentTitleId}>{gmailConsent.id === "gmail-read"
            ? (ko ? "Gmail 읽기 데이터 이용" : "Gmail read data use")
            : (ko ? "Gmail 보내기 데이터 이용" : "Gmail send data use")}</h3>
        </header>
        <div id={`${gmailConsentTitleId}-details`} className={styles.gmailConsentDetails}>
          <p>{gmailConsent.id === "gmail-read"
            ? (ko ? "이 권한은 요청하신 이메일을 검색하고 읽는 데 사용해요. 발신자, 제목, 본문을 읽을 수 있어요."
              : "Agentlas uses this permission to find and read emails you ask for, including the sender, subject, and message body.")
            : (ko ? "이 권한은 요청하신 이메일을 Gmail에서 보내는 데 사용해요. 발송할 때 받는 사람 주소, 제목, 본문을 Gmail에 전달해요."
              : "Agentlas uses this permission to send email through Gmail at your request. When sending, Agentlas gives Gmail the recipient addresses, subject, and message body.")}</p>
          <p>{ko ? "작업에 필요한 Gmail 데이터는 선택하신 모델 또는 실행 엔진에 전달될 수 있어요."
            : "Gmail data relevant to your task may be shared with the model or engine you selected."}</p>
        </div>
        <label className={styles.gmailConsentCheck}>
          <input type="checkbox" required checked={gmailConsentChecked} onChange={(event) => setGmailConsentChecked(event.target.checked)} />
          {ko ? "위 Gmail 데이터 이용에 동의합니다." : "I agree to this use of my Gmail data."}
        </label>
        <div className={styles.gmailConsentActions}>
          <button type="button" onClick={() => gmailConsentDialog.current?.close()}>{ko ? "취소" : "Cancel"}</button>
          <button type="submit" disabled={!gmailConsentChecked || googleBusy}>{ko ? "Google로 계속" : "Continue to Google"}</button>
        </div>
      </form>}
    </dialog>
  </>;
}
