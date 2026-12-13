"use client";

import { createPortal } from "react-dom";
import { useCallback, useEffect, useRef, useState } from "react";
import { IconAlertTriangle, IconArrowLeft, IconClose, IconPlus } from "@/components/Icon";
import { NativeLiveWebView } from "@/components/NativeLiveWebView";
import { browserLoginImportNotice } from "@/lib/browser-login-import-notice";
import { browserPageNotice, BROWSER_SLOW_LOAD_MS } from "@/lib/browser-page-notice";
import type { WorkLiveViewStatus } from "@/lib/types";
import styles from "./TaskBrowser.module.css";
import { BrowserControls } from "./BrowserControls";
import { BrowserAnnotation } from "./BrowserAnnotation";
import type { BrowserAnnotationReceipt } from "@shared/browser-annotation";
import { BrowserImportBanner } from "./BrowserImportBanner";
import { CredentialImportDialog } from "@/components/connect/CredentialImportDialog";
const IMPORT_DISMISSED = "agentlas.browser.import-banner.v1.dismissed";

type BrowserTab = { id: string; initialUrl: string; status: WorkLiveViewStatus };
const tabHost = (url: string) => { try { return new URL(url).host; } catch { return "Agentlas Browser"; } };
function navigationUrl(input: string): string | null {
  const value = input.trim();
  try {
    const url = new URL(/^(localhost|127\.0\.0\.1|\[::1\])(?::|\/|$)/i.test(value) ? `http://${value}`
      : /^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : `https://${value}`);
    return !url.username && !url.password && (url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) ? url.href : null;
  } catch { return null; }
}

/** A refused tab must say what to do next, never a raw machine code. */
function tabCreateFailureNotice(reason: string | undefined, ko: boolean): string {
  if (reason === "browser-tab-limit") {
    return ko ? "브라우저 탭이 모두 사용 중입니다(직접 연 탭 또는 아직 실행 중인 작업). 브라우저 패널에서 탭을 하나 닫거나 실행 중인 작업이 끝난 뒤 다시 시도하세요."
      : "All browser tabs are in use by you or by tasks that are still running. Close a tab in the Browser panel, or wait for a running task to finish, then try again.";
  }
  return reason ?? (ko ? "탭을 열지 못했습니다." : "Could not open a tab.");
}

/** Main owns the tabs. One, Work and their tools attach to the same scoped guests. */
export function TaskBrowser({ taskScopeId, preferredUrl, locale, active = true, headerHost, onActivate, onDismiss, newTabRequest = 0, newTabUrl, onNewTabRequestConsumed, presentation, initialTabId, onTabSelected, onAnnotation }: {
  onAnnotation?: (receipt: BrowserAnnotationReceipt) => boolean | Promise<boolean>;
  taskScopeId: string; preferredUrl?: string; locale: "ko" | "en"; active?: boolean;
  headerHost?: HTMLElement | null; onActivate?: () => void; newTabRequest?: number; presentation?: { viewId: string; id: string };
  initialTabId?: string;
  onTabSelected?: (id: string) => void;
  /** The last native page was explicitly and successfully closed by the person. */
  onDismiss?: () => void;
  /** Keep an explicit new-tab request from replaying after the rail unmounts. */
  onNewTabRequestConsumed?: (request: number) => void;
  /** A directly clicked link; background preferredUrl changes never navigate. */
  newTabUrl?: string;
}) {
  const ko = locale === "ko";
  const [tabs, setTabs] = useState<BrowserTab[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [address, setAddress] = useState("");
  const addressEdited = useRef(false);
  const addressRevision = useRef(0);
  const addressTab = useRef<string | undefined>(undefined);
  const [pendingUrl, setPendingUrl] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importBanner, setImportBanner] = useState(false);
  const [frozenPage, setFrozenPage] = useState<{ viewId: string; dataUrl: string } | null>(null);
  const frozenPageRef = useRef<{ viewId: string; dataUrl: string } | null>(null);
  const overlayEpoch = useRef(0);
  const pendingCapture = useRef<{ viewId: string; epoch: number; promise: Promise<void> } | null>(null);
  const createInFlight = useRef(false);
  const pagesRef = useRef<HTMLDivElement>(null);
  const current = tabs.find((tab) => tab.id === selectedId) ?? tabs[0];
  const loginNotice = browserLoginImportNotice(current?.status.nativeSession, ko);
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const mounted = useRef(false);
  const navigation = useRef(0);
  const currentId = useRef(current?.id);
  currentId.current = current?.id;
  const newTabRequestRef = useRef(newTabRequest);
  newTabRequestRef.current = newTabRequest;
  const knownTabs = useRef(new Set<string>());
  const dismissedTabs = useRef(new Set<string>());
  const initialViewId = useRef(initialTabId ?? presentation?.viewId);
  const userSelectedTab = useRef(false);

  useEffect(() => {
    const id = initialViewId.current;
    if (!id || userSelectedTab.current || !tabs.some(tab => tab.id === id)) return;
    initialViewId.current = undefined;
    setSelectedId(id);
  }, [tabs]);
  const selectTab = useCallback((id: string) => {
    userSelectedTab.current = true;
    setSelectedId(id);
    onTabSelected?.(id);
  }, [onTabSelected]);
  const refreshImportReadiness = useCallback(async () => {
    try {
      if (window.localStorage.getItem(IMPORT_DISMISSED) === "1") return;
      const result = await window.agentlas?.browserUi.readiness();
      setImportBanner(result?.state === "confirmed-empty");
    } catch { /* Unknown connection state does not imply empty cookies. */ }
  }, []);
  useEffect(() => { if (connected && active) void refreshImportReadiness(); }, [connected, active, refreshImportReadiness]);
  const dismissImportBanner = () => {
    setImportBanner(false);
    try { window.localStorage.setItem(IMPORT_DISMISSED, "1"); } catch { /* Session-only dismissal. */ }
  };
  const prepareOverlay = useCallback(async () => {
    const id = currentId.current;
    if (!id || frozenPageRef.current?.viewId === id) return;
    const epoch = overlayEpoch.current;
    if (pendingCapture.current?.viewId === id && pendingCapture.current.epoch === epoch) return pendingCapture.current.promise;
    const promise = (async () => {
      try {
        const capture = await window.agentlas?.workLiveView.capture(id, taskScopeId);
        if (capture?.ok && capture.dataUrl && currentId.current === id && overlayEpoch.current === epoch && mounted.current) {
          const frame = { viewId: id, dataUrl: capture.dataUrl };
          frozenPageRef.current = frame; setFrozenPage(frame);
        }
      } catch { /* Overlay controls remain available when capture is unavailable. */ }
    })();
    pendingCapture.current = { viewId: id, epoch, promise };
    await promise;
    if (pendingCapture.current?.promise === promise) pendingCapture.current = null;
  }, [taskScopeId]);
  const overlayClosed = useCallback(() => { overlayEpoch.current++; frozenPageRef.current = null; setFrozenPage(null); }, []);
  const openImport = () => { void prepareOverlay().finally(() => setImporting(true)); };

  const acceptStatus = useCallback((status: WorkLiveViewStatus) => {
    if (status.taskScopeId !== taskScopeId || dismissedTabs.current.has(status.viewId)) return;
    if (status.state === "closed") knownTabs.current.delete(status.viewId);
    else if (!knownTabs.current.has(status.viewId)) {
      knownTabs.current.add(status.viewId);
      setSelectedId((current) => current ?? status.viewId);
    }
    setTabs((prior) => {
      if (status.state === "closed") return prior.filter((tab) => tab.id !== status.viewId);
      const existing = prior.find((tab) => tab.id === status.viewId);
      return existing ? prior.map((tab) => tab.id === status.viewId ? { ...tab, status } : tab)
        : [...prior, { id: status.viewId, initialUrl: status.url || "about:blank", status }];
    });
  }, [taskScopeId]);

  useEffect(() => {
    const api = window.agentlas?.workLiveView;
    mounted.current = true;
    let disposed = false;
    const closed = new Set<string>();
    const off = api?.onStatus((status) => {
      if (disposed || status.taskScopeId !== taskScopeId) return;
      if (status.state === "closed") closed.add(status.viewId);
      else closed.delete(status.viewId);
      acceptStatus(status);
    });
    if (api?.listTabs) void api.listTabs({ taskScopeId }).then(async (result) => {
      if (disposed) return;
      if (!result.ok) { setNotice(result.reason || (ko ? "이 작업의 브라우저에 연결하지 못했습니다." : "Could not connect this task browser.")); return; }
      setConnected(true);
      for (const tab of result.tabs) if (tab.taskScopeId === taskScopeId && !closed.has(tab.viewId) && !dismissedTabs.current.has(tab.viewId)) knownTabs.current.add(tab.viewId);
      setTabs((current) => {
        const merged = new Map(result.tabs.filter((tab) => tab.taskScopeId === taskScopeId && !closed.has(tab.viewId) && !dismissedTabs.current.has(tab.viewId))
          .map((status) => [status.viewId, { id: status.viewId, initialUrl: status.url || "about:blank", status }]));
        for (const tab of current) if (!closed.has(tab.id)) merged.set(tab.id, { ...tab, status: { ...tab.status, taskScopeId, url: tab.status.url || tab.initialUrl } });
        return [...merged.values()];
      });
      if (!result.tabs.length && preferredUrl && newTabRequestRef.current === 0 && knownTabs.current.size === 0 && !createInFlight.current) {
        createInFlight.current = true;
        setCreating(true);
        try {
          const created = await api.createTab({ taskScopeId, url: preferredUrl });
          if (!disposed && created.tab) {
            acceptStatus(created.tab);
          }
          else if (!disposed && !created.ok) setNotice(tabCreateFailureNotice(created.reason, ko));
        } finally {
          createInFlight.current = false;
          if (!disposed) setCreating(false);
        }
      }
    }).catch(() => { if (!disposed) setNotice(ko ? "브라우저 연결을 확인해 주세요." : "Check the browser connection."); });
    return () => { disposed = true; mounted.current = false; navigation.current += 1; off?.(); };
  // Initial connection belongs to an explicit rail open. Later navigation is
  // metadata and cannot replace the person's selected native page.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskScopeId, acceptStatus]);

  useEffect(() => {
    const url = current?.status.url ?? current?.initialUrl ?? "";
    // Initial tab/status delivery must not replace text being entered. An
    // explicit switch between existing tabs starts a fresh address draft.
    if (addressTab.current && addressTab.current !== current?.id) addressEdited.current = false;
    addressTab.current = current?.id;
    if (!addressEdited.current) setAddress(url === "about:blank" ? "" : url);
    setNotice(null);
  }, [current?.id, current?.status.url, current?.initialUrl]);

  const create = useCallback(async (url = "about:blank") => {
    if (!connected || createInFlight.current) return;
    createInFlight.current = true;
    setCreating(true);
    try {
      const result = await window.agentlas.workLiveView.createTab({ taskScopeId, url });
      if (!mounted.current) return;
      if (result.tab) {
        acceptStatus(result.tab);
        selectTab(result.tab.viewId);
        return result.tab;
      }
      else if (!result.ok) setNotice(tabCreateFailureNotice(result.reason, ko));
    } catch { if (mounted.current) setNotice(ko ? "브라우저 연결을 확인해 주세요." : "Check the browser connection."); }
    finally { createInFlight.current = false; if (mounted.current) setCreating(false); }
  }, [acceptStatus, connected, ko, taskScopeId, selectTab]);

  const navigate = useCallback(async (tabId: string | undefined, input: string) => {
    const url = navigationUrl(input);
    if (!url) { setNotice(ko ? "HTTPS 주소 또는 로컬 앱 주소를 입력해 주세요." : "Enter an HTTPS address or a local app URL."); return; }
    if (!tabId || !connected) { setPendingUrl(url); return; }
    setNotice(null);
    const generation = ++navigation.current;
    const draftRevision = addressRevision.current;
    try {
      const result = await window.agentlas.workLiveView.navigate({ viewId: tabId, taskScopeId, url });
      if (!mounted.current || generation !== navigation.current || currentId.current !== tabId) return;
      if (result.ok && draftRevision === addressRevision.current) {
        addressEdited.current = false;
        const observed = tabsRef.current.find(tab => tab.id === tabId)?.status.url;
        setAddress(observed && observed !== "about:blank" ? observed : url);
      }
      if (!result.ok && result.reason !== "navigation-superseded") setNotice(result.reason ?? (ko ? "페이지를 열지 못했습니다." : "Could not open this page."));
    } catch {
      if (mounted.current && generation === navigation.current && currentId.current === tabId) setNotice(ko ? "브라우저 연결을 확인해 주세요." : "Check the browser connection.");
    }
  }, [connected, ko, taskScopeId]);

  useEffect(() => {
    if (!pendingUrl || !connected || creating || createInFlight.current) return;
    if (current?.id) {
      setPendingUrl(null);
      void navigate(current.id, pendingUrl);
    } else {
      void create().then(tab => { if (!tab && mounted.current) setPendingUrl(null); });
    }
  }, [pendingUrl, connected, creating, current?.id, navigate, create]);

  const close = async (id: string) => {
    navigation.current += 1;
    setPendingUrl(null);
    try {
      const result = await window.agentlas?.workLiveView.close(id, taskScopeId);
      if (!mounted.current) return;
      if (result?.ok) {
        dismissedTabs.current.add(id);
        knownTabs.current.delete(id);
        const remaining = tabsRef.current.filter((tab) => tab.id !== id);
        tabsRef.current = remaining;
        setTabs((prior) => prior.filter((tab) => tab.id !== id));
        setSelectedId((current) => current === id ? remaining[0]?.id ?? null : current);
        if (remaining.length === 0) onDismiss?.();
      }
      else setNotice(ko ? "탭을 닫지 못했습니다." : "Could not close this tab.");
    } catch { if (mounted.current) setNotice(ko ? "브라우저 연결이 끊겼습니다." : "Browser connection lost."); }
  };
  const history = async (direction: "back" | "forward" | "reload") => {
    if (!current) return;
    const api = window.agentlas?.workLiveView;
    if (!api) return;
    const tabId = current.id;
    const generation = ++navigation.current;
    try {
      const result = await (direction === "back" ? api.goBack(tabId, taskScopeId)
        : direction === "forward" ? api.goForward(tabId, taskScopeId) : api.reload(tabId, taskScopeId));
      if (mounted.current && navigation.current === generation && currentId.current === tabId && !result.ok) setNotice(ko ? "이 탭에서 작업을 수행하지 못했습니다." : "The action is unavailable in this tab.");
    } catch {
      if (mounted.current && navigation.current === generation && currentId.current === tabId) setNotice(ko ? "브라우저 연결이 끊겼습니다." : "Browser connection lost.");
    }
  };

  // The shown tab's own state in words (failed to open / slow), from the status Main already sends.
  const [loadingForMs, setLoadingForMs] = useState(0);
  const shownState = current?.status.state;
  useEffect(() => {
    setLoadingForMs(0);
    if (shownState !== "loading" && shownState !== "opening") return;
    const timer = setTimeout(() => setLoadingForMs(BROWSER_SLOW_LOAD_MS), BROWSER_SLOW_LOAD_MS);
    return () => clearTimeout(timer);
  }, [current?.id, current?.status.url, shownState]);
  const pageNotice = browserPageNotice(current?.status, loadingForMs, ko);

  const lastNewTabRequest = useRef(0);
  useEffect(() => {
    // A clicked link is consumed only when its tab can really start: a create that is still in flight (the ref is ahead of the state) used to swallow the second link without a word.
    if (!connected || creating || createInFlight.current || newTabRequest <= 0 || lastNewTabRequest.current === newTabRequest) return;
    lastNewTabRequest.current = newTabRequest;
    onNewTabRequestConsumed?.(newTabRequest);
    void create(newTabUrl);
  }, [newTabRequest, newTabUrl, connected, creating, create, onNewTabRequestConsumed]);
  const addressInput = useRef<HTMLInputElement>(null);
  const selectedTab = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const tab = selectedTab.current;
    if (!active || !tab) return;
    const reveal = () => tab.scrollIntoView({ block: "nearest", inline: "nearest" });
    reveal();
    // The strip can shrink without a window resize when the rail is dragged.
    const strip = headerHost?.parentElement ?? tab.parentElement;
    if (!strip || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(reveal);
    observer.observe(strip);
    return () => observer.disconnect();
  }, [active, current?.id, headerHost]);

  const blank = !current || current.status.url === "about:blank";
  const header = (
    <div className={styles.tabs} data-inline={Boolean(headerHost)} role={headerHost ? "presentation" : "tablist"} aria-label={headerHost ? undefined : ko ? "브라우저 탭" : "Browser tabs"}>
      {tabs.map((tab) => <div key={tab.id} ref={tab.id === current?.id ? selectedTab : null} className={styles.tab} data-selected={active && tab.id === current?.id}>
        <button role="tab" type="button" title={tab.status.title || undefined} aria-selected={active && tab.id === current?.id} onClick={() => { selectTab(tab.id); onActivate?.(); }}>
          <svg className={styles.globe} data-state={tab.status.state} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <circle cx="12" cy="12" r="9.6" />
            <ellipse cx="12" cy="12" rx="4" ry="9.6" />
            <path d="M2.5 12h19" />
          </svg>
          <span>{tab.status.url === "about:blank" ? (ko ? "새 탭" : "New tab") : tab.status.title || tabHost(tab.status.url || tab.initialUrl)}</span>
        </button>
        <button className={styles.closeTab} type="button" aria-label={ko ? "브라우저 탭 닫기" : "Close browser tab"} onClick={() => void close(tab.id)}><IconClose size={18} strokeWidth={1.55}/></button>
      </div>)}
      <button className={styles.add} type="button" disabled={!connected || creating || tabs.length >= 8} aria-label={ko ? "새 브라우저 탭" : "New browser tab"} onClick={async (event) => {
        const trigger = event.currentTarget;
        const created = await create();
        // Ignore background requests and keep focus if the user moved elsewhere while waiting.
        if (created && (document.activeElement === trigger || document.activeElement === document.body)) {
          addressInput.current?.focus({ preventScroll: true });
        }
      }}><IconPlus size={20} strokeWidth={1.5}/></button>
    </div>
  );
  return <section className={styles.browser} data-task-browser={taskScopeId} data-inline-header={Boolean(headerHost)} aria-label={ko ? "작업 브라우저" : "Task browser"}>
    {headerHost ? createPortal(header, headerHost) : header}
    <form className={styles.navigation} onSubmit={(event) => { event.preventDefault(); void navigate(current?.id, address); }}>
      <button type="button" disabled={!current?.status?.canGoBack} aria-label={ko ? "뒤로" : "Back"} onClick={() => void history("back")}><IconArrowLeft size={20} strokeWidth={1.6}/></button>
      <button type="button" disabled={!current?.status?.canGoForward} aria-label={ko ? "앞으로" : "Forward"} onClick={() => void history("forward")}><IconArrowLeft size={20} strokeWidth={1.6} style={{ transform: "rotate(180deg)" }}/></button>
      <button type="button" disabled={blank || !current?.initialUrl} aria-label={ko ? "새로고침" : "Reload"} onClick={() => void history("reload")}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 9a8.4 8.4 0 1 0 0 6M20 3v6h-6"/></svg></button>
      <input ref={addressInput} aria-label={ko ? "브라우저 주소" : "Browser address"} placeholder={ko ? "URL 입력" : "Enter URL"} value={address} onChange={(event) => { addressEdited.current = true; addressRevision.current++; setAddress(event.target.value); }} onFocus={(event) => event.target.select()} onKeyDown={(event) => {
        if (event.key === "Escape") {
          addressEdited.current = false; setPendingUrl(null);
          const url = current?.status.url ?? current?.initialUrl ?? "";
          setAddress(url === "about:blank" ? "" : url); event.currentTarget.blur();
        }
      }} spellCheck={false}/>
      {loginNotice && !importBanner && <button type="button" title={ko ? "로그인 연결 확인" : "Check sign-in connection"} aria-label={ko ? "로그인 연결 확인" : "Check sign-in connection"} onClick={() => void openImport()}><IconAlertTriangle size={15}/></button>}
      {onAnnotation && <BrowserAnnotation target={current && active && !blank ? { viewId: current.id, taskScopeId } : null} documentKey={current?.status.url} ko={ko} onPrepareOverlay={prepareOverlay} onOverlayClosed={overlayClosed} onComment={onAnnotation} getViewportBounds={() => pagesRef.current?.getBoundingClientRect() ?? null} />}
      <BrowserControls target={current ? { viewId: current.id, taskScopeId } : null} ko={ko} onImport={openImport} onNavigate={url => void navigate(current?.id, url)} onPrepareOverlay={prepareOverlay} onOverlayClosed={overlayClosed} />
    </form>
    {importBanner && <BrowserImportBanner ko={ko} onImport={openImport} onDismiss={dismissImportBanner} />}
    {importing && <CredentialImportDialog taskScopeId={taskScopeId} ko={ko} onClose={() => { setImporting(false); overlayClosed(); }} onDone={message => { setImporting(false); overlayClosed(); setNotice(message); void refreshImportReadiness(); }} />}

    {(notice || pageNotice) && <p className={styles.notice} role="status">{notice ?? pageNotice}</p>}
    <div ref={pagesRef} className={styles.pages}>
      {frozenPage && frozenPage.viewId === current?.id && <img className={styles.frozenPage} src={frozenPage.dataUrl} alt="" aria-hidden="true" />}
      {tabs.filter((tab) => tab.initialUrl).map((tab) => <div key={tab.id} className={styles.page} hidden={blank || tab.id !== current?.id}>
        <NativeLiveWebView mode="browser" bare stableNavigation retainOnUnmount viewId={tab.id} taskScopeId={taskScopeId} url={tab.initialUrl}
          title={tab.status?.title ?? "Agentlas Browser"} active={active && tab.id === current?.id && tab.status.url !== "about:blank"} onStatus={acceptStatus}/>
      </div>)}
      {blank && <div className={styles.empty}><strong>Agentlas Browser</strong><p>{ko ? "이 작업에서 사용할 페이지를 여세요." : "Open a page for this task."}</p></div>}
    </div>
  </section>;
}
