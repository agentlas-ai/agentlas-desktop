"use client";

import { useMemo, useRef, useState } from "react";
import { IconCheck } from "@/components/Icon";
import { PluginLogo, usePluginBrandMap } from "@/components/PluginLogo";
import {
  installPlugins,
  KeyStep,
  LoginStep,
  setupHintFor,
  usePluginCatalog,
  type KeyStepState,
  type LoginStepState,
  type PluginPickerResult,
} from "@/components/plugins/PluginPickerCore";
import { onboardingCopy } from "@/lib/onboarding-flow";
import styles from "./OnboardingChat.module.css";

/** Tiles shown before "show more". */
const TOOL_TILES = 12;

export interface ToolsCardResult {
  connected: number;
  /** Things that still need the person (skipped plugins, approvals waiting). Never swallowed. */
  notes: string[];
}

/**
 * The existing optional-tools picker (same catalog, same install / sign-in / key steps as the old onboarding),
 * placed inside the chat. Picking tiles is not consent: installing waits for an explicit "connect them" answer.
 */
export function OnboardingToolsCard({
  ko,
  onResult,
  onBusy,
}: {
  ko: boolean;
  onResult: (result: ToolsCardResult | null) => void;
  onBusy: (busy: boolean) => void;
}) {
  const c = onboardingCopy(ko ? "ko" : "en");
  const brandMap = usePluginBrandMap();
  const catalog = usePluginCatalog({ enabled: true });
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [loginStage, setLoginStage] = useState<LoginStepState | null>(null);
  const [keyStage, setKeyStage] = useState<KeyStepState | null>(null);
  const startedRef = useRef(false);

  const setBusyBoth = (value: boolean) => { setBusy(value); onBusy(value); };

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return catalog.listings;
    return catalog.listings.filter((listing) =>
      [listing.name, listing.slug, listing.tagline, listing.category, listing.developer].filter(Boolean).join(" ").toLowerCase().includes(needle));
  }, [catalog.listings, query]);
  const narrowed = !expanded && !query.trim();
  const visible = useMemo(() => {
    if (!narrowed) return matches;
    return [...matches.filter((l) => l.featured), ...matches.filter((l) => !l.featured)].slice(0, TOOL_TILES);
  }, [matches, narrowed]);

  const toggle = (slug: string) => setPicked((current) => {
    const next = new Set(current);
    if (next.has(slug)) next.delete(slug); else next.add(slug);
    return next;
  });

  const finish = (result: PluginPickerResult) => {
    const notes = [
      // Plain words only: the host's reason text may carry command or path text, which belongs in logs, not in the chat.
      ...result.skipped.map((row) => `${catalog.listings.find((listing) => listing.slug === row.slug)?.name ?? row.slug}: ${ko ? "연결하지 못했어요. 설정에서 다시 해 볼 수 있어요" : "couldn't be connected. You can try again in Settings"}`),
      ...(result.pending ?? []).map((row) => `${row.serverName}: ${ko ? "로컬 실행 승인 대기" : "Local execution approval needed"}`),
    ];
    onResult({ connected: result.installed.length, notes });
  };

  const install = async () => {
    if (startedRef.current) return; // a double click must not install twice
    startedRef.current = true;
    setConfirming(false);
    setBusyBoth(true);
    const chosen = catalog.listings.filter((listing) => picked.has(listing.slug));
    let outcome: Awaited<ReturnType<typeof installPlugins>>;
    try {
      outcome = await installPlugins({ chosen, ko, onProgress: setProgress });
    } catch (error) {
      setBusyBoth(false);
      startedRef.current = false;
      console.warn("[onboarding] tool install failed", error);
      setProgress(ko ? "도구를 연결하지 못했어요. 잠시 뒤 다시 해 주세요." : "I couldn't connect the tools. Please try again in a moment.");
      return;
    }
    try {
      const refreshed = await catalog.refresh();
      if (!(refreshed.catalog && refreshed.installed && refreshed.sites)) {
        outcome.result.skipped.push({ slug: ko ? "도구 목록" : "Tool list", reason: ko ? "도구 목록 또는 연결 상태를 다시 확인하지 못했어요." : "The tool list or connection status could not be refreshed." });
      }
    } catch { /* keep the install receipt */ }
    setBusyBoth(false);
    // Sign-in first (usually two clicks), keys after: same order as the old onboarding.
    if (outcome.needLogin.length > 0) { setLoginStage({ queue: outcome.needLogin, index: 0, keyQueue: outcome.needKeys, result: outcome.result }); return; }
    if (outcome.needKeys.length > 0) { setKeyStage({ queue: outcome.needKeys, index: 0, result: outcome.result }); return; }
    finish(outcome.result);
  };

  const askConfirm = () => {
    if (picked.size === 0) { onResult(null); return; }
    setConfirming(true);
  };

  if (loginStage) {
    return (
      <div className={styles.toolsCard}>
        <LoginStep
          ko={ko}
          chrome="inline"
          state={loginStage}
          brandMap={brandMap}
          onDone={(result, keyQueue) => {
            setLoginStage(null);
            if (keyQueue.length > 0) { setKeyStage({ queue: keyQueue, index: 0, result }); return; }
            finish(result);
          }}
          onAdvance={setLoginStage}
        />
      </div>
    );
  }
  if (keyStage) {
    return (
      <div className={styles.toolsCard}>
        <KeyStep ko={ko} chrome="inline" state={keyStage} brandMap={brandMap} onDone={(result) => { setKeyStage(null); finish(result); }} onAdvance={setKeyStage} />
      </div>
    );
  }

  const confirm = c.toolsConfirm(picked.size);
  return (
    <div className={styles.toolsCard}>
      <input
        className={styles.toolsSearch}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={ko ? "서비스 이름으로 찾기" : "Find a service by name"}
        aria-label={ko ? "서비스 이름으로 찾기" : "Find a service by name"}
        autoComplete="off"
        spellCheck={false}
        disabled={busy || confirming}
      />
      {!catalog.loaded && <p className={styles.cardNote}>{ko ? "목록을 불러오는 중이에요…" : "Loading…"}</p>}
      {catalog.loaded && catalog.loadError && <p className={styles.cardError}>{catalog.loadError}</p>}
      {catalog.loaded && !catalog.loadError && visible.length === 0 && (
        <p className={styles.cardNote}>{query.trim() ? (ko ? "찾는 이름과 맞는 서비스가 없어요." : "No service matches that name.") : (ko ? "표시할 서비스가 없어요." : "Nothing to show yet.")}</p>
      )}
      {visible.length > 0 && (
        <div className={styles.tileGrid}>
          {visible.map((listing) => {
            const on = picked.has(listing.slug);
            const already = catalog.isInstalled(listing);
            const hint = setupHintFor({ listing, ko, hasLogin: catalog.hasBrowserLogin(listing) });
            return (
              <button key={listing.slug} type="button" className={styles.tile} data-selected={on} aria-pressed={on} disabled={busy || confirming} onClick={() => toggle(listing.slug)}>
                <PluginLogo slug={listing.slug} name={listing.name} size={30} brandColor={listing.brandColor} brandMap={brandMap} />
                <strong>{listing.name}</strong>
                <small>{already ? (ko ? "이미 연결됨" : "Already connected") : hint ? hint.text : listing.tagline}</small>
                {on && <span className={styles.tileCheck} aria-hidden="true"><IconCheck size={11} /></span>}
              </button>
            );
          })}
        </div>
      )}
      {narrowed && matches.length > visible.length && (
        <button type="button" className={styles.moreButton} onClick={() => setExpanded(true)}>{`${ko ? "더 보기" : "Show more"} (${matches.length - visible.length})`}</button>
      )}
      {busy && progress && <p className={styles.cardNote}>{`${ko ? "추가하는 중…" : "Adding…"} ${progress}`}</p>}
      {!busy && progress && <p className={styles.cardError}>{progress}</p>}
      {confirming ? (
        <div className={styles.approval} role="group" aria-label={confirm.title}>
          <strong>{confirm.title}</strong>
          <div className={styles.approvalActions}>
            <button type="button" className={styles.chipPrimary} onClick={() => void install()}>{confirm.yes}</button>
            <button type="button" className={styles.chip} onClick={() => setConfirming(false)}>{confirm.no}</button>
          </div>
        </div>
      ) : (
        <div className={styles.cardActions}>
          <button type="button" className={styles.chipPrimary} disabled={busy || picked.size === 0} onClick={askConfirm}>
            {picked.size > 0 ? (ko ? `${picked.size}개 연결하기` : `Connect ${picked.size}`) : (ko ? "도구를 골라 주세요" : "Pick some tools")}
          </button>
          <button type="button" className={styles.chip} disabled={busy} onClick={() => onResult(null)}>{ko ? "나중에 할게요" : "Maybe later"}</button>
        </div>
      )}
    </div>
  );
}
