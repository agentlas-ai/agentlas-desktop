// 설정 — BYOC 연결 관리. PRD 3.1 FRE 6단계 + 10번 리스크 "키 저장 위치 명시".
"use client";

import { PopupSteps } from "@/components/Popup";

import { confirmPopup } from "@/lib/popup";
import { FIRST_RUN_OPEN_EVENT } from "@/lib/first-run-state";
import { SettingsPlanRow } from "@/components/billing/SettingsPlanRow";
import { coreAccountState, type CoreAccountState } from "@/lib/core-account-state";
import { requestWhatsNewReplay } from "@/lib/whats-new";
import { updaterCanUseOfficialInstaller } from "@shared/types";
import { useCallback, useEffect, useRef, useState, type CSSProperties , useMemo} from "react";
import { ipc, ipcEvents, updaterEvents } from "@/lib/ipc";
import { detailForUser, failureMessage, humanFailure, looksLikeMachineText } from "@/lib/invocation-failure";
import { useT, type LocalePref } from "@/lib/i18n";
import { DARK_THEME_ENABLED, useTheme, type ThemePref } from "@/lib/theme";
import type {
  MultimodalModality,
  AgentConcurrencyInfo,
  MultimodalProvider,
  MultimodalProviderStatus,
  MultimodalSettings,
  RuntimeBackend,
  RuntimeStatus,
  TerminalProfile,
  UpdaterState,
} from "@/lib/types";
import {
  type ByokBackend,
} from "@shared/models";
import { AUTO_PROVIDER, MULTIMODAL_PROVIDERS } from "@shared/multimodal";
import { credentialRetryTargets } from "@shared/credential-recovery";
import { daemonAutostartSentence } from "@shared/daemon-autostart-notice";
import { PAIRING_QR_AUTO_RENEWALS, pairingQrShouldRenew } from "@shared/pairing-qr-renewal";
import { navigate } from "@/lib/navigation";
import { IconCheck, IconFilm, IconImage, IconKey, IconLock, IconWand } from "@/components/Icon";
import { MigrationPanel } from "@/components/MigrationPanel";
import { UpdateResumeConfirm } from "@/components/UpdateResumeConfirm";
import { MediaDisplaySettings } from "@/components/MediaDisplaySettings";
import QRCode from "qrcode";
import type { HephaestusUpdateJournal, MobileBridgeDeviceSummary, MobileBridgeRuntimeStatus, RunAlertSettings } from "@shared/types";
import type { MobileBridgePairingPayload } from "@shared/mobile-bridge";
import { classifyHephaestusUpdateJournal, hephaestusPendingHostLabels } from "@shared/hephaestus-update-contract";
import { OllamaMigrationPanel } from "@/components/settings/OllamaMigrationPanel";
import { PersonalAgentFrontPanel } from "@/components/settings/PersonalAgentFrontPanel";
import { PersonalAgentHome, useOneHomeAvailable } from "@/components/settings/PersonalAgentHome";
import { AgentMailPanel } from "@/components/settings/AgentMailPanel";
import { ArchivePanel } from "@/components/settings/ArchivePanel";
import { ReachPanel } from "@/components/settings/ReachPanel";
import { AlwaysAllowedPanel } from "@/components/settings/AlwaysAllowedPanel";
import { PricingPanel } from "@/components/settings/PricingPanel";
import { multimodalProviderPatch, wholeListWritable, type StoredListLoad } from "@/lib/edit-patch";
import { ServiceConnectionsButton } from "@/components/connect/ServiceConnectionsButton";
import { manualSetupFor, manualSetupShellLabel, manualSetupText, setupOsFromNavigator, type ManualSetupRuntime } from "@shared/runtime-manual-setup";
import { engineConnection } from "@shared/runtime-connection";
import { ChipGrid, ConnectChip, RUNTIME_CHIPS, RuntimeChip, RuntimeConnectPopup, connectCopy, useRuntimeAuth, type RuntimeChipSpec } from "@/components/connect/RuntimeConnect";

// BYOK 백엔드 목록은 shared/models.ts의 ByokBackend(단일 출처)를 그대로 쓴다.
const BYOK_BACKENDS: ByokBackend[] = [
  "anthropic",
  "openai",
  "google",
  "upstage",
  // Anthropic 호환 서드파티(구독/종량제) — base URL은 프리셋 자동, 사용자는 키만 입력.
  "glm",
  "kimi",
  "deepseek",
  "minimax",
  "xai",
  "openrouter",
  "custom",
];

const BACKEND_LABEL_KO: Record<RuntimeBackend, string> = {
  anthropic: "Anthropic (Claude)",
  openai: "OpenAI (ChatGPT)",
  google: "Google (Gemini)",
  ollama: "Ollama (로컬)",
  lmstudio: "LM Studio (로컬)",
  mlx: "MLX (로컬)",
  "agentlas-local": "Agentlas 로컬 모델",
  upstage: "Upstage Solar (🇰🇷 한국 소버린)",
  custom: "Custom OpenAI (호환 모델)",
  glm: "GLM (Z.ai)",
  kimi: "Kimi (Moonshot)",
  deepseek: "DeepSeek",
  minimax: "MiniMax",
  xai: "xAI (Grok API)",
  openrouter: "OpenRouter",
  cursor: "Cursor",
  agentlas: "Agentlas (포함된 모델)",
};

const BACKEND_LABEL_EN: Record<RuntimeBackend, string> = {
  anthropic: "Anthropic (Claude)",
  openai: "OpenAI (ChatGPT)",
  google: "Google (Gemini)",
  ollama: "Ollama (local)",
  lmstudio: "LM Studio (local)",
  mlx: "MLX (local)",
  "agentlas-local": "Agentlas local model",
  upstage: "Upstage Solar (🇰🇷 Korean sovereign)",
  custom: "Custom OpenAI (compatible model)",
  glm: "GLM (Z.ai)",
  kimi: "Kimi (Moonshot)",
  deepseek: "DeepSeek",
  minimax: "MiniMax",
  xai: "xAI (Grok API)",
  openrouter: "OpenRouter",
  cursor: "Cursor",
  agentlas: "Agentlas (included models)",
};

function backendLabel(b: RuntimeBackend, locale: string): string {
  return (locale === "ko" ? BACKEND_LABEL_KO : BACKEND_LABEL_EN)[b];
}

const BACKEND_KEY_HINT_KO: Record<ByokBackend, string> = {
  anthropic: "console.anthropic.com/settings/keys",
  openai: "platform.openai.com/api-keys",
  google: "aistudio.google.com/app/apikey",
  upstage: "console.upstage.ai/api-keys",
  custom: "Your Base URL's Provider",
  glm: "z.ai/subscribe · 구독 코딩 플랜",
  kimi: "platform.moonshot.ai · 구독 코딩 플랜",
  deepseek: "platform.deepseek.com/api_keys · 종량제",
  minimax: "platform.minimax.io",
  xai: "console.x.ai",
  openrouter: "openrouter.ai/settings/keys",
};

const BACKEND_KEY_HINT_EN: Record<ByokBackend, string> = {
  anthropic: "console.anthropic.com/settings/keys",
  openai: "platform.openai.com/api-keys",
  google: "aistudio.google.com/app/apikey",
  upstage: "console.upstage.ai/api-keys",
  custom: "Your Base URL's Provider",
  glm: "z.ai/subscribe · subscription coding plan",
  kimi: "platform.moonshot.ai · subscription coding plan",
  deepseek: "platform.deepseek.com/api_keys · pay-as-you-go",
  minimax: "platform.minimax.io",
  xai: "console.x.ai",
  openrouter: "openrouter.ai/settings/keys",
};

function backendKeyHint(b: ByokBackend, locale: string): string {
  return (locale === "ko" ? BACKEND_KEY_HINT_KO : BACKEND_KEY_HINT_EN)[b];
}


export default function SettingsPage() {
  const { t, pref, setPref, locale } = useT();
  const [settingsSection, setSettingsSection] = useState("general");
  const homeShown = useOneHomeAvailable();
  const settingsContentRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const applyHash = () => {
      const hash = window.location.hash.slice(1);
      const targets: Record<string, string> = { multimodal: "models", "run-alerts": "notifications", "service-connections": "connections" };
      const section = targets[hash] ?? (hash.startsWith("settings-") ? hash.slice(9) : "");
      if (!["general", "mobile", "connections", "models", "notifications", "privacy", "billing", "personal"].includes(section)) return;
      setSettingsSection(section);
      if (targets[hash]) requestAnimationFrame(() => document.getElementById(hash)?.scrollIntoView({ block: "start" }));
    };
    applyHash();
    window.addEventListener("hashchange", applyHash);
    return () => window.removeEventListener("hashchange", applyHash);
  }, []);
  const { pref: themePref, setPref: setThemePref } = useTheme();
  const [statuses, setStatuses] = useState<RuntimeStatus[]>([]);
  const [draftKey, setDraftKey] = useState<Record<ByokBackend, string>>({
    anthropic: "",
    openai: "",
    google: "",
    upstage: "",
    custom: "",
    glm: "",
    kimi: "",
    deepseek: "",
    minimax: "",
    xai: "",
    openrouter: "",
  });
  const [hasKey, setHasKey] = useState<Record<ByokBackend, boolean>>({
    anthropic: false,
    openai: false,
    google: false,
    upstage: false,
    custom: false,
    glm: false,
    kimi: false,
    deepseek: false,
    minimax: false,
    xai: false,
    openrouter: false,
  });
  const [customBaseUrl, setCustomBaseUrl] = useState<string | null>(null);
  const [draftCustomBaseUrl, setDraftCustomBaseUrl] = useState("");
  const [customBaseUrlLoadFailed, setCustomBaseUrlLoadFailed] = useState(false);
  const customBaseUrlRead = useRef(0);
  const customBaseUrlEdit = useRef(0);
  const customBaseUrlDirty = useRef(false);
  const savingKeys = useRef(new Set<ByokBackend>());
  const [savingKeyBackends, setSavingKeyBackends] = useState<Set<ByokBackend>>(() => new Set());
  const [multimodalProviders, setMultimodalProviders] = useState<MultimodalProvider[]>([]);
  const [multimodalSettings, setMultimodalSettings] = useState<MultimodalSettings | null>(null);
  const [multimodalStatus, setMultimodalStatus] = useState<MultimodalProviderStatus[]>([]);
  const [multimodalDraft, setMultimodalDraft] = useState<Record<string, string>>({});
  const [multimodalLoadFailed, setMultimodalLoadFailed] = useState(false);
  const [multimodalRefreshing, setMultimodalRefreshing] = useState(false);
  const [runtimeMessage, setRuntimeMessage] = useState("");
  const [concurrency, setConcurrency] = useState<AgentConcurrencyInfo | null>(null);
  const [concurrencyDraft, setConcurrencyDraft] = useState<number | null>(null);
  const [concurrencyBusy, setConcurrencyBusy] = useState(false);
  const [concurrencyNotice, setConcurrencyNotice] = useState<string | null>(null);
  // 데몬 자동 시작(로그인 기동) — 기본 off. 값과 부팅 항목이 어긋나면 사유를 그대로 보여준다.
  const [daemonAutostart, setDaemonAutostart] = useState(false);
  const [daemonAutostartBusy, setDaemonAutostartBusy] = useState(false);
  const [daemonAutostartNotice, setDaemonAutostartNotice] = useState<string | null>(null);
  useEffect(() => {
    void ipc()?.getDaemonAutostart?.()
      .then((result) => setDaemonAutostart(Boolean(result?.enabled)))
      .catch(() => {});
  }, []);
  const [interviewMode, setInterviewMode] = useState<"smart" | "build-only" | "off">("build-only");
  const [interviewBusy, setInterviewBusy] = useState(false);
  const [interviewNotice, setInterviewNotice] = useState<string | null>(null);

  const refreshMultimodal = useCallback(async () => {
    const api = ipc();
    if (!api) return false;
    setMultimodalRefreshing(true);
    try {
      const [providers, settings, status] = await Promise.allSettled([
        api.multimodal.listProviders(),
        api.multimodal.getSettings(),
        api.multimodal.status(),
      ]);
      if (providers.status === "fulfilled") setMultimodalProviders(providers.value);
      if (settings.status === "fulfilled") setMultimodalSettings(settings.value);
      if (status.status === "fulfilled") setMultimodalStatus(status.value);
      const failed = [providers, settings, status].some((result) => result.status === "rejected");
      setMultimodalLoadFailed(failed);
      return !failed;
    } finally {
      setMultimodalRefreshing(false);
    }
  }, []);

  /**
   * Retry: first an explicit read of each key of this section whose automatic read failed (value-free Main handles, the
   * same call as the credential recovery panel), then the reload. A reload alone repeated the refused automatic read.
   */
  const retryMultimodal = useCallback(async () => {
    const api = ipc();
    if (!api) return false;
    setMultimodalRefreshing(true);
    try {
      const failures = await api.credentialRecovery.list().catch(() => []);
      // The catalog itself when the provider list is what failed to load.
      const providers = multimodalProviders.length > 0 ? multimodalProviders : MULTIMODAL_PROVIDERS;
      const envKeys = [...new Set(providers.flatMap((provider) => provider.envKeys))];
      for (const failure of credentialRetryTargets(failures, envKeys)) {
        await api.credentialRecovery.retry(failure.retryToken).catch(() => undefined);
      }
    } finally {
      setMultimodalRefreshing(false);
    }
    return refreshMultimodal();
  }, [multimodalProviders, refreshMultimodal]);

  const refreshCustomBaseUrl = useCallback(async () => {
    const api = ipc();
    if (!api) return;
    const read = ++customBaseUrlRead.current;
    try {
      const baseUrl = await api.config.getCustomBaseUrl();
      if (read !== customBaseUrlRead.current) return;
      setCustomBaseUrl(baseUrl);
      if (!customBaseUrlDirty.current) setDraftCustomBaseUrl(baseUrl);
      setCustomBaseUrlLoadFailed(false);
    } catch {
      if (read === customBaseUrlRead.current) setCustomBaseUrlLoadFailed(true);
    }
  }, []);

  const refresh = useCallback(async () => {
    const api = ipc();
    if (!api) return;
    api.system?.concurrencyInfo().then((info) => {
      setConcurrency(info);
      setConcurrencyDraft(info.current);
      setConcurrencyNotice(null);
    }).catch(() => setConcurrencyNotice(locale === "ko"
      ? "저장된 동시 실행 수를 불러오지 못했습니다. 다시 열어 확인해 주세요."
      : "The saved concurrency could not be loaded. Reopen Settings to check it."));
    api.interview?.getMode().then((mode) => {
      setInterviewMode(mode);
      setInterviewNotice(null);
    }).catch(() => setInterviewNotice(locale === "ko"
      ? "저장된 인터뷰 모드를 불러오지 못했습니다."
      : "The saved interview mode could not be loaded."));
    const runtimeRefresh = api.runtime.detect().then((nextStatuses) => {
      setStatuses(nextStatuses);
      // New provider families are discovered from the runtime inventory rather
      // than adding one secret IPC round-trip per provider forever. This keeps
      // Settings startup bounded as the provider catalog grows.
      setHasKey((current) => ({
        ...current,
        minimax: nextStatuses.some((status) => status.kind === "byok" && status.backend === "minimax"),
        xai: nextStatuses.some((status) => status.kind === "byok" && status.backend === "xai"),
        openrouter: nextStatuses.some((status) => status.kind === "byok" && status.backend === "openrouter"),
      }));
    });
    const keyBackends: ByokBackend[] = ["anthropic", "openai", "google", "upstage", "custom", "glm", "kimi", "deepseek"];
    const keyRefresh = Promise.allSettled(keyBackends.map((backend) => api.secrets.hasApiKey(backend))).then((results) => {
      setHasKey((current) => {
        const next = { ...current };
        results.forEach((result, index) => { if (result.status === "fulfilled") next[keyBackends[index]] = result.value; });
        return next;
      });
    });

    // 런타임·키·멀티모달은 서로 다른 설정 도메인이다. 한 도메인의 IPC 실패가
    // 나머지 화면까지 초기화하지 못하게 만들지 않도록 각각 독립적으로 정착시킨다.
    await Promise.allSettled([runtimeRefresh, keyRefresh, refreshCustomBaseUrl(), refreshMultimodal()]);
  }, [locale, refreshCustomBaseUrl, refreshMultimodal]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function saveConcurrency(value: number) {
    const api = ipc();
    if (!api?.system || !concurrency || concurrencyBusy) {
      if (!api?.system) setConcurrencyNotice(locale === "ko"
        ? "Desktop에 연결되지 않아 값을 저장하지 못했습니다."
        : "The value was not saved because Desktop is unavailable.");
      return;
    }
    const requested = Math.max(1, Math.min(concurrency.hardMax, Math.floor(value)));
    setConcurrencyBusy(true);
    setConcurrencyNotice(null);
    try {
      const receipt = await api.system.setConcurrency(requested);
      if (!receipt || receipt.current !== requested) throw new Error("concurrency_receipt_mismatch");
      setConcurrency(receipt);
      setConcurrencyDraft(receipt.current);
      setConcurrencyNotice(locale === "ko" ? `동시 실행 수 ${receipt.current}개를 저장했습니다.` : `Saved ${receipt.current} concurrent slots.`);
    } catch {
      setConcurrencyDraft(concurrency.current);
      try {
        const readback = await api.system.concurrencyInfo();
        setConcurrency(readback);
        setConcurrencyDraft(readback.current);
        if (readback.current === requested) {
          setConcurrencyNotice(locale === "ko" ? `동시 실행 수 ${readback.current}개가 저장된 것을 다시 확인했습니다.` : `Verified that ${readback.current} concurrent slots were saved.`);
        } else if (readback.current === concurrency.current) {
          setConcurrencyNotice(locale === "ko" ? "변경이 반영되지 않아 이전 값으로 돌아왔습니다." : "The change was not applied, so the prior value is shown.");
        } else {
          setConcurrencyNotice(locale === "ko" ? `요청값과 다른 실제 값 ${readback.current}개를 다시 읽었습니다.` : `Read back ${readback.current} actual slots, which differs from the request.`);
        }
      } catch {
        setConcurrencyNotice(locale === "ko"
          ? "저장 요청 뒤 실제 값을 확인하지 못했습니다. 화면은 이전 값으로 되돌렸습니다. 반복 저장하지 말고 설정을 다시 열어 확인해 주세요."
          : "The actual value could not be read after the save request. This screen reverted to its prior value. Do not save again; reopen Settings to check it.");
      }
    } finally {
      setConcurrencyBusy(false);
    }
  }

  async function saveInterviewMode(requested: "smart" | "build-only" | "off") {
    const api = ipc();
    if (!api?.interview || interviewBusy || requested === interviewMode) return;
    setInterviewBusy(true);
    setInterviewNotice(null);
    try {
      const receipt = await api.interview.setMode(requested);
      if (receipt !== requested) throw new Error("interview_mode_receipt_mismatch");
      setInterviewMode(receipt);
      setInterviewNotice(locale === "ko" ? "인터뷰 모드를 저장했습니다." : "Interview mode saved.");
    } catch {
      try {
        const readback = await api.interview.getMode();
        setInterviewMode(readback);
        if (readback === requested) {
          setInterviewNotice(locale === "ko" ? "요청한 인터뷰 모드가 저장된 것을 다시 확인했습니다." : "Verified that the requested interview mode was saved.");
        } else if (readback === interviewMode) {
          setInterviewNotice(locale === "ko" ? "변경이 반영되지 않아 이전 모드를 유지합니다." : "The change was not applied, so the prior mode remains active.");
        } else {
          setInterviewNotice(locale === "ko" ? "요청과 다른 저장 모드를 다시 읽어 화면에 반영했습니다." : "A saved mode different from the request was read back and is now shown.");
        }
      } catch {
        setInterviewNotice(locale === "ko"
          ? "저장 요청 뒤 실제 모드를 확인하지 못했습니다. 화면은 이전 모드를 유지합니다. 반복하지 말고 설정을 다시 열어 확인해 주세요."
          : "The actual mode could not be read after the save request. This screen keeps the prior mode. Do not repeat the action; reopen Settings to check it.");
      }
    } finally {
      setInterviewBusy(false);
    }
  }

  // BYOK 모델/1M 선택 — 해당 백엔드를 model·longContext와 함께 활성화.
  async function activateByok(backend: ByokBackend, model: string, longContext: boolean) {
    const api = ipc();
    if (!api) return;
    try {
      const updated = await api.runtime.setActive({
        kind: "byok",
        backend,
        source: `byok:${backend}`,
        model,
        longContext,
      });
      setStatuses(updated);
      setRuntimeMessage("");
    } catch (err) {
      setRuntimeMessage(locale === "ko" ? `BYOK 런타임을 바꾸지 못했습니다. ${detailForUser(err)}` : `BYOK runtime did not change. ${detailForUser(err)}`);
    }
  }

  // custom 백엔드는 "키"와 "Base URL"이라는 서로 독립적인 두 값을 한 저장 버튼으로 다룬다.
  // 키는 저장 후 다시 표시하지 않으므로(아래 안내 문구), Base URL만 고치려는 사용자의
  // 키 입력칸은 항상 비어 있다. 이때 빈 문자열을 saveApiKey로 넘기면 vault가 기존 키를
  // 삭제해버리므로(electron/secrets/vault.ts saveApiKey), 값이 실제로 입력된 항목만 저장한다.
  function isSaveable(backend: ByokBackend): boolean {
    if (savingKeyBackends.has(backend)) return false;
    if (draftKey[backend].trim()) return true;
    // 키를 다시 입력하지 않아도 Base URL 변경만으로 저장할 수 있어야 한다.
    return backend === "custom" && customBaseUrlDirty.current && customBaseUrl !== null && !customBaseUrlLoadFailed
      && draftCustomBaseUrl.trim() !== customBaseUrl.trim();
  }

  async function saveKey(backend: ByokBackend) {
    const api = ipc();
    if (!api || savingKeys.current.has(backend)) return;
    const keyDraft = draftKey[backend];
    const key = keyDraft.trim();
    const urlDraft = draftCustomBaseUrl.trim();
    const urlEdit = customBaseUrlEdit.current;
    const writeUrl = backend === "custom" && customBaseUrlDirty.current && customBaseUrl !== null && !customBaseUrlLoadFailed
      && urlDraft !== customBaseUrl.trim();
    const pendingUrl = backend === "custom" && customBaseUrlDirty.current && (customBaseUrl === null || customBaseUrlLoadFailed);
    let keySaved = false;
    savingKeys.current.add(backend);
    setSavingKeyBackends((current) => new Set(current).add(backend));
    try {
      if (key) {
        await api.secrets.saveApiKey(backend, keyDraft);
        keySaved = true;
        setDraftKey((d) => d[backend] === keyDraft ? { ...d, [backend]: "" } : d);
      }
      if (writeUrl) {
        // Reads started before or during this write may contain the previous URL.
        customBaseUrlRead.current += 1;
        await api.config.setCustomBaseUrl(urlDraft);
        customBaseUrlRead.current += 1;
        setCustomBaseUrl(urlDraft);
        if (customBaseUrlEdit.current === urlEdit) {
          customBaseUrlDirty.current = false;
          setDraftCustomBaseUrl(urlDraft);
        }
      }
      setRuntimeMessage(
        pendingUrl && keySaved
          ? locale === "ko"
            ? "키는 저장했습니다. Base URL을 다시 불러온 뒤 변경 사항을 저장해 주세요."
            : "Key saved. Reload the Base URL before saving its changes."
          : key
          ? locale === "ko"
            ? "키를 저장했습니다. 값은 화면에 다시 표시하지 않습니다."
            : "Key saved. The value will not be shown again."
          : locale === "ko"
          ? "Base URL을 저장했습니다. 저장된 키는 그대로입니다."
          : "Base URL saved. The stored key was kept.",
      );
      await refresh();
    } catch (err) {
      setRuntimeMessage(keySaved
        ? (locale === "ko" ? `키는 저장했습니다. Base URL 저장 여부는 확인하지 못했습니다. ${detailForUser(err)}` : `The key was saved, but the Base URL save could not be confirmed. ${detailForUser(err)}`)
        : (locale === "ko" ? `설정 저장 여부를 확인하지 못했습니다. ${detailForUser(err)}` : `The setting save could not be confirmed. ${detailForUser(err)}`));
    } finally {
      savingKeys.current.delete(backend);
      setSavingKeyBackends((current) => { const next = new Set(current); next.delete(backend); return next; });
    }
  }

  async function clearKey(backend: ByokBackend) {
    const api = ipc();
    if (!api) return;
    try {
      await api.secrets.deleteApiKey(backend);
      setRuntimeMessage(locale === "ko" ? "키를 삭제했습니다." : "Key deleted.");
      await refresh();
    } catch (err) {
      setRuntimeMessage(locale === "ko" ? `키를 삭제하지 못했습니다. ${detailForUser(err)}` : `Key was not deleted. ${detailForUser(err)}`);
    }
  }

  async function saveMultimodalProvider(modality: MultimodalModality, providerId: string) {
    const api = ipc();
    if (!api || !multimodalSettings) return;
    // Only this choice is sent. The store merges it into what is stored now; this screen's snapshot may be older than that.
    const patch = multimodalProviderPatch(modality, providerId);
    try {
      const next = await api.multimodal.saveSettings(patch);
      setMultimodalSettings(next);
      await refreshMultimodal();
      setRuntimeMessage("");
    } catch (err) {
      setRuntimeMessage(locale === "ko" ? `프로바이더를 바꾸지 못했습니다. 이전 설정이 유지됩니다. ${detailForUser(err)}` : `Provider did not change. The previous setting was kept. ${detailForUser(err)}`);
    }
  }

  async function saveMultimodalEnv(key: string) {
    const api = ipc();
    const value = multimodalDraft[key]?.trim();
    if (!api || !value) return;
    try {
      await api.env.set(key, value);
      setMultimodalDraft((draft) => ({ ...draft, [key]: "" }));
      await refresh();
      setRuntimeMessage("");
    } catch (err) {
      setRuntimeMessage(locale === "ko" ? `키를 저장하지 못했습니다. 이전 값은 그대로입니다. ${detailForUser(err)}` : `Key was not saved. The previous value was kept. ${detailForUser(err)}`);
    }
  }

  return (
    <div style={{ flex: 1, minWidth: 0, background: "var(--paper-2)", display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <header
        className="titlebar-drag"
        style={{
          padding: "16px 32px",
          borderBottom: "var(--hairline)",
          background: "var(--paper)",
          display: "flex",
          alignItems: "center",
          gap: 16,
          minHeight: 56,
        }}
      >
        <h1 style={{ margin: 0, fontFamily: "var(--font-head)", fontSize: 17, fontWeight: 700 }}>
          {settingsSection === "models" ? t("settings.title") : (locale === "ko" ? "설정" : "Settings")}
          {settingsSection === "personal" ? <small style={{ marginLeft: 10, fontFamily: "var(--rd-f-body, inherit)", fontSize: 12.5, fontWeight: 400, color: "var(--muted-deep, var(--ink-soft))" }}>{locale === "ko" ? "개인 에이전트" : "Personal agent"}</small> : null}
        </h1>
      </header>

      <style>{`.desktop-settings-layout { display: flex; flex: 1; min-height: 0; min-width: 0; }
        .desktop-settings-nav { width: 220px; flex: 0 0 220px; overflow-y: auto; padding: 16px 12px; border-right: var(--hairline); background: var(--paper); }
        .desktop-settings-nav button { display: block; width: 100%; text-align: left; border: 0; border-radius: 8px; background: transparent; color: var(--ink-soft); padding: 10px 12px; cursor: pointer; font: inherit; }
        .desktop-settings-nav button[aria-current="page"] { color: var(--ink); background: var(--paper-2); font-weight: 700; }
        .desktop-settings-content { flex: 1; min-width: 0; overflow: auto; }
        .desktop-settings-inner { max-width: 760px; margin: 0 auto; padding: 24px 32px 48px; }
        @media (max-width: 620px) { .desktop-settings-layout { flex-direction: column; } .desktop-settings-nav { width: auto; flex: 0 0 auto; display: flex; overflow-x: auto; overflow-y: hidden; border-right: 0; border-bottom: var(--hairline); padding: 8px; } .desktop-settings-nav button { width: auto; flex: 0 0 auto; white-space: nowrap; } .desktop-settings-inner { padding: 16px; } }
      `}</style>
      <div className="desktop-settings-layout titlebar-nodrag">
      <nav className="desktop-settings-nav" aria-label={locale === "ko" ? "설정 항목" : "Settings sections"}>
        {([
          ["general", "일반", "General"], ["mobile", "모바일 연결", "Mobile connection"],
          ["connections", "서비스 연결", "Connections"], ["models", "모델과 엔진", "Models and engines"],
          ["notifications", "알림", "Notifications"], ["privacy", "개인정보와 데이터", "Privacy and data"],
          ["billing", "요금제", "Plan"], ["personal", "개인 에이전트", "Personal agent"],
        ] as const).filter(([id]) => id !== "personal" || homeShown).map(([id, ko, en]) => <button key={id} type="button" aria-current={settingsSection === id ? "page" : undefined}
          onClick={() => { setSettingsSection(id); window.location.hash = `settings-${id}`; settingsContentRef.current?.scrollTo({ top: 0 }); }}>
          {locale === "ko" ? ko : en}
        </button>)}
      </nav>
      <section className="desktop-settings-content" ref={settingsContentRef} aria-label={locale === "ko" ? "설정 내용" : "Settings content"}>
      <div className="desktop-settings-inner">
        <div hidden={settingsSection !== "general"}>
        <Banner />
        <UpdatePanel />
        </div>
        <div hidden={settingsSection !== "mobile"}><MobileBridgePanel active={settingsSection === "mobile"} /></div>
        <div hidden={settingsSection !== "personal"}><PersonalAgentHome /></div>
        <div hidden={settingsSection !== "connections"}><AgentMailPanel locale={locale} /></div>
        <div hidden={settingsSection !== "privacy"}>
          <ArchivePanel locale={locale} />
          <ReachPanel locale={locale} />
          <AlwaysAllowedPanel locale={locale} active={settingsSection === "privacy"} />
        </div>
        <div hidden={settingsSection !== "billing"}><SettingsPlanRow /></div>
        <div hidden={settingsSection !== "general"}>

        {/* 언어 선택 */}
        <h2 style={{ fontFamily: "var(--font-head)", fontSize: 15, margin: "24px 0 12px" }}>
          {t("settings.lang.title")}
        </h2>
        <div
          style={{
            padding: 6,
            borderRadius: "var(--radius-md)",
            display: "flex",
            gap: 6,
            background: "var(--paper-2)",
            border: "1px solid var(--paper-edge)",
            boxShadow: "var(--neu-inset)",
          }}
        >
          {(["system", "ko", "en"] as LocalePref[]).map((p) => {
            const active = pref === p;
            return (
              <button
                key={p}
                onClick={() => setPref(p)}
                style={{
                  flex: 1,
                  padding: "8px 12px",
                  borderRadius: "var(--radius-md)",
                  fontSize: 12.5,
                  fontWeight: active ? 600 : 500,
                  background: active ? "var(--paper)" : "transparent",
                  color: active ? "var(--ink)" : "var(--ink-soft)",
                  boxShadow: active ? "var(--neu-raised)" : "none",
                  border: active ? "1px solid var(--paper-edge)" : "1px solid transparent",
                }}
              >
                {p === "system"
                  ? t("settings.lang.system")
                  : p === "ko"
                  ? t("settings.lang.ko")
                  : t("settings.lang.en")}
              </button>
            );
          })}
        </div>

        {/* 첫 설정 다시 열기 — 새 설치에서만 스스로 뜨는 첫 설정(이름·Chrome·AI·말투·메일)을
            기존 사용자와 건너뛴 사람이 여기서 연다(Raycast "Show Onboarding" 과 같은 자리). */}
        <h2 style={{ fontFamily: "var(--font-head)", fontSize: 15, margin: "24px 0 12px" }}>
          {locale === "ko" ? "첫 설정" : "First-time setup"}
        </h2>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            padding: "12px 14px",
            borderRadius: "var(--radius-md)",
            background: "var(--paper)",
            border: "1px solid var(--paper-edge)",
            boxShadow: "var(--shadow-1)",
            wordBreak: "keep-all",
          }}
        >
          <span style={{ fontSize: 12.5, color: "var(--ink-soft)", lineHeight: 1.5 }}>
            {locale === "ko"
              ? "에이전트 이름, Chrome 연결, AI 연결, 성격과 말투를 다시 설정해요."
              : "Set your agent's name, Chrome, AI connections, and tone again."}
          </span>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event(FIRST_RUN_OPEN_EVENT))}
            style={{
              flex: "0 0 auto",
              whiteSpace: "nowrap",
              padding: "8px 14px",
              borderRadius: "var(--radius-sm)",
              fontSize: 12.5,
              fontWeight: 600,
              background: "var(--black)",
              color: "var(--white)",
              border: 0,
              cursor: "pointer",
            }}
          >
            {locale === "ko" ? "첫 설정 다시 열기" : "Run setup again"}
          </button>
        </div>
        {/* 새 기능 다시 보기 — 업데이트 뒤 한 번 뜨는 What's New 카드(One 화면)를 다시 연다. */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            marginTop: 8,
            padding: "12px 14px",
            borderRadius: "var(--radius-md)",
            background: "var(--paper)",
            border: "1px solid var(--paper-edge)",
            boxShadow: "var(--shadow-1)",
            wordBreak: "keep-all",
          }}
        >
          <span style={{ fontSize: 12.5, color: "var(--ink-soft)", lineHeight: 1.5 }}>
            {locale === "ko"
              ? "이번 업데이트의 새 기능 안내를 One 화면에서 다시 봅니다."
              : "See this update's feature tour again on the One screen."}
          </span>
          <button
            type="button"
            data-settings-whats-new
            onClick={() => {
              requestWhatsNewReplay();
              navigate("/one");
            }}
            style={{
              flex: "0 0 auto",
              whiteSpace: "nowrap",
              padding: "8px 14px",
              borderRadius: "var(--radius-sm)",
              fontSize: 12.5,
              fontWeight: 600,
              background: "var(--paper-3)",
              color: "var(--ink)",
              border: "1px solid var(--paper-edge)",
              cursor: "pointer",
            }}
          >
            {locale === "ko" ? "새 기능 다시 보기" : "See what's new"}
          </button>
        </div>

        {/* 화면 테마 (라이트/다크/시스템) */}
        {/*
          다크가 꺼져 있으면 이 선택지 자체를 감춘다(오너 지시 2026-08-24).
          남겨 두면 눌러도 아무 일이 안 일어나는 죽은 버튼이 된다 — 화면이 고장 난 것처럼 보이고,
          그건 다크가 깨져 보이던 것과 같은 종류의 문제다.
        */}
        {DARK_THEME_ENABLED && <h2 style={{ fontFamily: "var(--font-head)", fontSize: 15, margin: "24px 0 12px" }}>
          {t("settings.appearance.title")}
        </h2>}
        {DARK_THEME_ENABLED && <div
          style={{
            padding: 6,
            borderRadius: "var(--radius-md)",
            display: "flex",
            gap: 6,
            background: "var(--paper-2)",
            border: "1px solid var(--paper-edge)",
            boxShadow: "var(--neu-inset)",
          }}
        >
          {(["system", "light", "dark"] as ThemePref[]).map((p) => {
            const active = themePref === p;
            return (
              <button
                key={p}
                onClick={() => setThemePref(p)}
                style={{
                  flex: 1,
                  padding: "8px 12px",
                  borderRadius: "var(--radius-md)",
                  fontSize: 12.5,
                  fontWeight: active ? 600 : 500,
                  background: active ? "var(--paper)" : "transparent",
                  color: active ? "var(--ink)" : "var(--ink-soft)",
                  boxShadow: active ? "var(--neu-raised)" : "none",
                  border: active ? "1px solid var(--paper-edge)" : "1px solid transparent",
                }}
              >
                {p === "system"
                  ? t("settings.appearance.system")
                  : p === "light"
                  ? t("settings.appearance.light")
                  : t("settings.appearance.dark")}
              </button>
            );
          })}
        </div>}

        <MediaDisplaySettings locale={locale} />

        </div>
        <div hidden={settingsSection !== "models"}>

        {/* 에이전트 동시성(스웜 크기) — 게임 그래픽 세팅처럼 내 컴 사양 기반 추천 + 슬라이더 */}
        {concurrency && (
          <>
            <h2 style={{ fontFamily: "var(--font-head)", fontSize: 15, margin: "24px 0 12px" }}>
              {locale === "ko" ? "에이전트 동시 실행 (스웜 크기)" : "Parallel agents (swarm size)"}
            </h2>
            <div
              style={{
                padding: 14,
                marginBottom: 12,
                border: "1px solid var(--paper-edge)",
                borderRadius: "var(--radius-md)",
                background: "var(--paper)",
              }}
            >
              <p style={{ fontSize: 12, color: "var(--muted-deep)", margin: "0 0 12px" }}>
                {locale === "ko"
                  ? "여러 에이전트가 한 번에 몇 명까지 동시에 일할지. 에이전트 1명 = 무거운 프로세스라, 높이면 빨라지지만 컴이 느려질 수 있어요."
                  : "How many agents work at once. Each agent is a heavy process — higher is faster but can slow your machine."}
              </p>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <input
                  type="range"
                  aria-label={locale === "ko" ? "동시 실행 수" : "Concurrent runs"}
                  min={1}
                  max={concurrency.hardMax}
                  value={concurrencyDraft ?? concurrency.current}
                  disabled={concurrencyBusy}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setConcurrencyDraft(v);
                    setConcurrencyNotice(null);
                  }}
                  onPointerUp={(e) => {
                    const v = Number((e.target as HTMLInputElement).value);
                    void saveConcurrency(v);
                  }}
                  onKeyUp={(e) => {
                    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
                    void saveConcurrency(Number((e.target as HTMLInputElement).value));
                  }}
                  style={{ flex: 1, accentColor: "var(--accent)" }}
                />
                <strong style={{ fontSize: 20, minWidth: 32, textAlign: "center" }}>
                  {concurrencyDraft ?? concurrency.current}
                </strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8, gap: 8, flexWrap: "wrap" }}>
                <span style={{ fontSize: 11, color: "var(--muted-deep)" }}>
                  {locale === "ko"
                    ? `내 컴: 코어 ${concurrency.cores}개 · 메모리 ${concurrency.totalMemGB}GB`
                    : `Your machine: ${concurrency.cores} cores · ${concurrency.totalMemGB}GB RAM`}
                </span>
                <button
                  type="button"
                  disabled={concurrencyBusy}
                  onClick={() => void saveConcurrency(concurrency.recommended)}
                  style={{
                    fontSize: 11,
                    padding: "3px 10px",
                    borderRadius: 999,
                    border: "1px solid var(--paper-edge)",
                    background: concurrency.current === concurrency.recommended ? "var(--accent)" : "var(--paper-2)",
                    color: concurrency.current === concurrency.recommended ? "var(--white)" : "var(--ink)",
                    cursor: "pointer",
                    fontWeight: 600,
                  }}
                >
                  {locale === "ko" ? `추천: ${concurrency.recommended}` : `Recommended: ${concurrency.recommended}`}
                </button>
              </div>
              {concurrency.current > concurrency.recommended && (
                <p style={{ fontSize: 11, color: "var(--warn-deep, var(--warn))", margin: "8px 0 0" }}>
                  {locale === "ko"
                    ? "⚠️ 추천보다 높아요 — 이 컴에선 느려지거나 버벅일 수 있어요."
                    : "⚠️ Above recommended — this machine may slow down or stutter."}
                </p>
              )}
              {concurrencyNotice && (
                <p role="status" style={{ fontSize: 11, color: "var(--warn-deep, var(--warn))", margin: "8px 0 0" }}>
                  {concurrencyNotice}
                </p>
              )}
            </div>
          </>
        )}

        <UsageStatsToggle locale={locale} />

        {/* 백그라운드 데몬 — 앱을 닫아도 자동화·에이전트가 계속 돌게 한다(기본 off) */}
        <h2 style={{ fontFamily: "var(--font-head)", fontSize: 15, margin: "24px 0 12px" }}>
          {locale === "ko" ? "백그라운드 데몬" : "Background daemon"}
        </h2>
        <div
          style={{
            padding: 14,
            marginBottom: 12,
            border: "1px solid var(--paper-edge)",
            borderRadius: "var(--radius-md)",
            background: "var(--paper)",
          }}
        >
          <p style={{ fontSize: 12, color: "var(--muted-deep)", margin: "0 0 12px" }}>
            {locale === "ko"
              ? "켜면 로그인할 때 데몬이 자동으로 떠서, 앱을 닫아도 예약 자동화와 상주 에이전트가 계속 동작합니다. 끄면 이 기계의 부팅 항목에서 제거합니다."
              : "When on, the daemon starts at login so scheduled automations and resident agents keep running with the app closed. Turning it off removes the login item from this machine."}
          </p>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
            <input
              type="checkbox"
              checked={daemonAutostart}
              disabled={daemonAutostartBusy}
              onChange={(event) => {
                const next = event.target.checked;
                setDaemonAutostartBusy(true);
                setDaemonAutostart(next);
                void ipc()?.setDaemonAutostart?.(next)
                  .then((result) => {
                    setDaemonAutostart(Boolean(result?.enabled));
                    // 값은 저장됐는데 부팅 항목을 못 고친 경우를 조용히 넘기지 않는다.
                    if (next && result && !result.enabled && result.reconciled !== false) {
                      // Main 이 앱 범위(app-scoped)라 로그인 자동 시작을 받지 않는다 — 체크가 조용히 풀리던 자리.
                      setDaemonAutostartNotice(
                        locale === "ko"
                          ? "이 앱 버전에서는 로그인 시 자동 시작을 지원하지 않습니다. 앱을 열어 두면 자동화가 돕니다."
                          : "Login autostart is not supported in this app version. Automations run while the app is open.",
                      );
                    } else if (result && result.reconciled === false) {
                      // 코드는 Main 로그에만 남는다. 화면에는 할 일이 담긴 한 문장만 보인다.
                      setDaemonAutostartNotice(daemonAutostartSentence(result.reason, locale === "ko" ? "ko" : "en"));
                    } else {
                      setDaemonAutostartNotice(null);
                    }
                  })
                  .catch(() => setDaemonAutostart(!next))
                  .finally(() => setDaemonAutostartBusy(false));
              }}
            />
            {locale === "ko" ? "로그인할 때 자동으로 시작" : "Start automatically at login"}
          </label>
          {daemonAutostartNotice && (
            <p style={{ fontSize: 11, color: "var(--warn-deep, var(--warn))", margin: "8px 0 0" }}>{daemonAutostartNotice}</p>
          )}
        </div>

        {/* 브리핑 인터뷰 모드 — 모호한 요청 앞에 배치 질문을 강제할지 (smart/build-only/off) */}
        <h2 style={{ fontFamily: "var(--font-head)", fontSize: 15, margin: "24px 0 12px" }}>
          {locale === "ko" ? "브리핑 인터뷰" : "Briefing interview"}
        </h2>
        <div
          style={{
            padding: 14,
            marginBottom: 12,
            border: "1px solid var(--paper-edge)",
            borderRadius: "var(--radius-md)",
            background: "var(--paper)",
          }}
        >
          <p style={{ fontSize: 12, color: "var(--muted-deep)", margin: "0 0 12px" }}>
            {locale === "ko"
              ? "요청이 모호하면 실행 전에 3–5개 질문으로 스코프를 먼저 확정합니다. 명확하거나 사소한 요청엔 질문하지 않아요."
              : "When a request is ambiguous, the agent locks scope with 3–5 questions before executing. Clear or trivial requests are never questioned."}
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {([
              { id: "smart", ko: "스마트 (챗에서도)", en: "Smart (chat too)" },
              { id: "build-only", ko: "빌드에서만 (기본)", en: "Build only (default)" },
              { id: "off", ko: "끔", en: "Off" },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={interviewBusy}
                onClick={() => void saveInterviewMode(opt.id)}
                style={{
                  fontSize: 12,
                  padding: "6px 14px",
                  borderRadius: 999,
                  border: "1px solid var(--paper-edge)",
                  background: interviewMode === opt.id ? "var(--accent)" : "var(--paper-2)",
                  color: interviewMode === opt.id ? "var(--white)" : "var(--ink)",
                  cursor: "pointer",
                  fontWeight: 600,
                }}
              >
                {locale === "ko" ? opt.ko : opt.en}
              </button>
            ))}
          </div>
          {interviewNotice && (
            <p role="status" style={{ fontSize: 11, color: "var(--warn-deep, var(--warn))", margin: "8px 0 0" }}>
              {interviewNotice}
            </p>
          )}
        </div>

        <LaunchdPanel />

        <h2 style={{ fontFamily: "var(--font-head)", fontSize: 15, margin: "24px 0 12px" }}>
          {locale === "ko" ? "엔진" : "Engines"}
        </h2>
        {runtimeMessage && (
          <div
            style={{
              padding: 12,
              border: "1px solid var(--paper-edge)",
              borderRadius: "var(--radius-md)",
              color: "var(--ink-soft)",
              background: "var(--paper)",
              fontSize: 13,
              lineHeight: 1.5,
              marginBottom: 10,
            }}
          >
            {runtimeMessage}
          </div>
        )}
        {/* 감지된 LLM 목록·활성화는 대시보드(엔진 사용량 카드)로 이관 — 엔진 관리 일원화. */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "12px 14px",
            border: "1px solid var(--paper-edge)",
            borderRadius: "var(--radius-md)",
            background: "var(--paper)",
            fontSize: 13,
            color: "var(--ink-soft)",
            marginBottom: 10,
          }}
        >
          <span style={{ flex: 1, minWidth: 0 }}>
            {locale === "ko"
              ? "엔진 연결·사용량·기본 엔진 선택은 대시보드에서 관리합니다."
              : "Engine connections, usage, and the default engine are managed on the dashboard."}
          </span>
          <button
            type="button"
            onClick={() => navigate("/dashboard")}
            style={{
              flexShrink: 0,
              border: "1px solid var(--paper-edge)",
              borderRadius: 8,
              background: "var(--paper-2)",
              color: "var(--ink)",
              padding: "6px 10px",
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            {locale === "ko" ? "대시보드 열기" : "Open dashboard"}
          </button>
        </div>
        <MultimodalFallbackPanel
          providers={multimodalProviders}
          settings={multimodalSettings}
          status={multimodalStatus}
          loadFailed={multimodalLoadFailed}
          refreshing={multimodalRefreshing}
          drafts={multimodalDraft}
          onDraftChange={(key, value) => setMultimodalDraft((draft) => ({ ...draft, [key]: value }))}
          onSelect={(modality, providerId) => void saveMultimodalProvider(modality, providerId)}
          onSaveEnv={(key) => void saveMultimodalEnv(key)}
          onRetry={() => void retryMultimodal()}
        />

        </div>
        <div hidden={settingsSection !== "notifications"}><RunAlertsPanel locale={locale} /></div>
        <div hidden={settingsSection !== "models"}>

        <TerminalProfilesPanel />

        <a href="/local-models" style={{ display: "block", marginTop: 24, padding: 16, border: "1px solid var(--paper-edge)", borderRadius: 12, color: "var(--ink)", textDecoration: "none" }}>
          <strong>{t("nav.localModels")}</strong>
          <span style={{ display: "block", marginTop: 6, fontSize: 12, color: "var(--muted-deep)" }}>{locale === "ko" ? "Hugging Face 모델 탐색 · 다운로드 · 실행 관리 →" : "Browse Hugging Face models · Download · Manage runtime →"}</span>
        </a>
        <OllamaMigrationPanel locale={locale} />

        </div>
        <div hidden={settingsSection !== "connections"}>
        <section id="service-connections" style={{ marginTop: 32 }}>
          <h2 style={{ fontFamily: "var(--font-head)", fontSize: 15 }}>{locale === "ko" ? "서비스 API·도구 연결" : "Service API and tool connections"}</h2>
            <p style={{ fontSize: 12, color: "var(--muted-deep)", lineHeight: 1.6 }}>{locale === "ko"
              ? "서비스 검색·로고·연결 상태·사용자 지정 MCP API를 한곳에서 관리하세요. 저장된 키의 이름과 서비스·계정 연결은 별개입니다. 작업 중 키 요청에도 같은 연결 화면을 사용합니다."
              : "Search services, review logos and connection status, and add custom MCP APIs here. A stored key's name is separate from its service and account binding. In-task key requests use this same connection screen."}</p>
          <ServiceConnectionsButton locale={locale} embedded active={settingsSection === "connections"} />
        </section>

        <ConnectSection
          title={locale === "ko" ? "API 모델" : "API models"}
          hint={t("settings.byok.note")}
          count={BYOK_BACKENDS.length}
          defaultOpen={false}
        >
        {BYOK_BACKENDS.map((b) => (
          <div
            key={b}
            style={{
              padding: 14,
              marginBottom: 12,
              border: "1px solid var(--paper-edge)",
              borderRadius: "var(--radius-md)",
              background: "var(--paper)",
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <strong style={{ fontSize: 13 }}>{backendLabel(b, locale)}</strong>
              {hasKey[b] && (
                <span
                  style={{
                    fontSize: 10,
                    color: "var(--green-deep)",
                    background: "rgba(168,217,155,0.20)",
                    padding: "2px 8px",
                    borderRadius: 999,
                  }}
                >
                  {t("settings.saved")}
                </span>
              )}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              {b === "custom" && (
                <input
                  type="text"
                  value={draftCustomBaseUrl}
                  disabled={customBaseUrl === null || customBaseUrlLoadFailed}
                  onChange={(e) => {
                    customBaseUrlDirty.current = true;
                    customBaseUrlEdit.current += 1;
                    setDraftCustomBaseUrl(e.target.value);
                  }}
                  placeholder="Base URL (e.g. https://api.deepseek.com/v1)"
                  style={{
                    flex: 1,
                    padding: "8px 12px",
                    border: "1px solid var(--paper-edge)",
                    borderRadius: "var(--radius-md)",
                    background: "var(--paper-2)",
                    fontFamily: "var(--font-mono)",
                    fontSize: 12,
                  }}
                />
              )}
              <input
                type="password"
                value={draftKey[b]}
                onChange={(e) => setDraftKey((d) => ({ ...d, [b]: e.target.value }))}
                placeholder={`sk-...  (${backendKeyHint(b, locale)})`}
                style={{
                  flex: 1,
                  padding: "8px 12px",
                  border: "1px solid var(--paper-edge)",
                  borderRadius: "var(--radius-md)",
                  background: "var(--paper-2)",
                  fontFamily: "var(--font-mono)",
                  fontSize: 12,
                }}
              />
              <button
                onClick={() => void saveKey(b)}
                disabled={!isSaveable(b)}
                style={{
                  padding: "8px 14px",
                  borderRadius: "var(--radius-md)",
                  background: isSaveable(b) ? "var(--paper)" : "var(--paper-2)",
                  color: isSaveable(b) ? "var(--ink)" : "var(--muted-deep)",
                  fontWeight: 600,
                  fontSize: 12,
                  border: "1px solid var(--paper-edge)",
                  boxShadow: isSaveable(b) ? "var(--neu-raised)" : "none",
                }}
              >
                {t("settings.save")}
              </button>
              {hasKey[b] && (
                <button
                  onClick={() => void clearKey(b)}
                  style={{
                    padding: "8px 14px",
                    borderRadius: "var(--radius-md)",
                    background: "var(--paper)",
                    color: "var(--red-deep)",
                    fontWeight: 600,
                    fontSize: 12,
                    border: "1px solid var(--paper-edge)",
                  }}
                >
                  {t("settings.delete")}
                </button>
              )}
            </div>
            {b === "custom" && customBaseUrlLoadFailed && (
              <div role="status" style={{ fontSize: 12, color: "var(--muted-deep)" }}>
                {locale === "ko" ? "저장된 Base URL을 불러오지 못했습니다. " : "The saved Base URL could not be loaded. "}
                <button type="button" onClick={() => void refreshCustomBaseUrl()}>
                  {locale === "ko" ? "다시 불러오기" : "Reload"}
                </button>
              </div>
            )}
            {hasKey[b] && (
              <ByokModelControls
                backend={b}
                status={statuses.find((s) => s.kind === "byok" && s.backend === b)}
                onActivate={activateByok}
              />
            )}
            {hasKey[b] && b === "google" && <GeminiExplicitCacheControl />}
            {hasKey[b] && b === "deepseek" && <ByokWireControl backend="deepseek" />}
          </div>
        ))}
        </ConnectSection>
        </div>
        <div hidden={settingsSection !== "billing"}>
        <PricingPanel locale={locale} />
        </div>
        <div hidden={settingsSection !== "privacy"}>
        <PersonalAgentFrontPanel />

        <MemoryDiagnosticsPanel />

        <MigrationPanel />
        </div>
      </div>
      </section>
      </div>
    </div>
  );
}

function MobileBridgePanel({ active }: { active: boolean }) {
  const { locale } = useT();
  const [status, setStatus] = useState<MobileBridgeRuntimeStatus | null>(null);
  const [devices, setDevices] = useState<MobileBridgeDeviceSummary[]>([]);
  const [pairing, setPairing] = useState<MobileBridgePairingPayload | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [message, setMessage] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  // Install gate — asked before a pairing QR is issued, because the QR is only
  // readable by the app's own scanner and is useless to someone without the app.
  const [installGate, setInstallGate] = useState<"closed" | "ask" | "stores">("closed");
  const [storeChoice, setStoreChoice] = useState<"android" | "ios" | null>(null);
  const [storeQrDataUrl, setStoreQrDataUrl] = useState("");
  const activeRef = useRef(active);
  activeRef.current = active;
  const pairButtonRef = useRef<HTMLButtonElement>(null);
  const installHeadingRef = useRef<HTMLHeadingElement>(null);
  const pairingNeedsRenewal = useRef(false);
  function closeInstallGate() {
    setInstallGate("closed");
    window.requestAnimationFrame(() => { if (activeRef.current) pairButtonRef.current?.focus(); });
  }
  useEffect(() => { if (activeRef.current && installGate !== "closed") installHeadingRef.current?.focus(); }, [installGate]);
  useEffect(() => {
    if (!active || !pairingNeedsRenewal.current) return;
    pairingNeedsRenewal.current = false;
    renewPairingQr();
  }, [active]);

  /*
   * ★이 대화상자는 **나가는 길이 바깥 클릭 하나뿐**이었다 (대화상자 실측 2026-09-08).
   *   화면을 통째로 덮는데 닫기 단추가 없고 Escape 도 안 먹었다 — 키보드만 쓰면
   *   갇힌다. 모달은 어디서나 같은 방법으로 닫혀야 한다.
   */
  useEffect(() => {
    if (!active || installGate === "closed") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.metaKey || event.ctrlKey || event.altKey) return;
      event.stopPropagation();
      closeInstallGate();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active, installGate]);

  const refresh = useCallback(async () => {
    const api = ipc();
    if (!api) return;
    try {
      const [nextStatus, nextDevices] = await Promise.all([
        api.mobileBridge.status(),
        api.mobileBridge.listDevices(),
      ]);
      setStatus(nextStatus);
      setDevices(nextDevices);
      /*
       * ★엔진이 준 문구를 그대로 화면에 올리던 자리 (실측 2026-09-08).
       *   그 문구가 사람 문장이 아니라 식별자일 수 있다 — 그러면 사용자는
       *   무엇을 해야 할지 알 수 없다. 사람 문장을 먼저 세운다.
       */
      setLoadError(nextStatus.error && !looksLikeMachineText(nextStatus.error)
        ? nextStatus.error
        : nextStatus.error
          ? (locale === "ko" ? "모바일 연결을 열지 못했습니다. 로그를 열어 자세한 내용을 볼 수 있습니다." : "The mobile connection is not available. Open the log for details.")
          : "");
    } catch (error) {
      setLoadError(humanFailure(error, locale === "ko"
        ? "모바일 연결 상태를 읽지 못했습니다."
        : "The mobile connection status could not be read."));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const off = ipcEvents()?.onMobileBridgeChanged?.(({ reason }) => {
      if (reason === "device-paired") {
        pairingNeedsRenewal.current = false;
        setPairing(null);
        setQrDataUrl("");
        setMessage(locale === "ko" ? "새 모바일 기기가 연결됐습니다." : "A new mobile device is paired.");
      } else if (reason === "challenge-expired" || reason === "challenge-invalidated") {
        if (reason === "challenge-invalidated") pairingNeedsRenewal.current = false;
        setPairing(null);
        setQrDataUrl("");
        // The card is still on screen: make the next QR instead of leaving a blank card (R10, shared/pairing-qr-renewal.ts).
        if (reason === "challenge-expired" && !activeRef.current) pairingNeedsRenewal.current = true;
        if (reason === "challenge-expired" && renewPairingQr()) return;
        setMessage(locale === "ko" ? "연결 QR이 만료됐습니다. 새 QR을 만들어 주세요." : "The pairing QR expired. Create a new one.");
      } else if (reason === "runtime-rebinding" || reason === "runtime-stopped") {
        pairingNeedsRenewal.current = false;
        setPairing(null);
        setQrDataUrl("");
        setMessage(locale === "ko" ? "Desktop 연결 주소를 다시 확인하고 있습니다." : "Refreshing the Desktop connection address.");
      }
      void refresh();
    });
    return () => off?.();
  }, [locale, refresh]);

  useEffect(() => {
    if (!pairing) return;
    const expiresAt = Date.parse(pairing.expiresAt);
    if (!Number.isFinite(expiresAt)) return;
    const timer = window.setTimeout(() => {
      setPairing(null);
      setQrDataUrl("");
      if (!activeRef.current) pairingNeedsRenewal.current = true;
      if (renewPairingQr()) return;
      setMessage(locale === "ko" ? "연결 QR이 만료됐습니다. 새 QR을 만들어 주세요." : "The pairing QR expired. Create a new one.");
      void refresh();
    }, Math.max(0, expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [locale, pairing, refresh]);

  // Unlike the pairing QR, a store QR carries an ordinary https URL, so the
  // phone's default camera opens it. iOS has no listing yet (App Store review),
  // so that branch states the truth instead of producing a dead link.
  const ANDROID_STORE_URL = "https://play.google.com/store/apps/details?id=com.agentai.agentlas";

  async function showStoreQr(platform: "android" | "ios") {
    setStoreChoice(platform);
    if (platform === "ios") {
      setStoreQrDataUrl("");
      return;
    }
    try {
      setStoreQrDataUrl(
        await QRCode.toDataURL(ANDROID_STORE_URL, {
          errorCorrectionLevel: "M",
          margin: 2,
          width: 336,
          // QR 인코더는 CSS 변수를 모른다 — 스캐너 대비를 위해 값으로 고정한다.
          color: { dark: "#111210", light: "#FFFFFF" }, // colour-literal-allowed: QR encoder cannot read CSS variables
        }),
      );
    } catch {
      // A failed render must not strand the person on a blank panel; the link
      // itself is still shown by the caller's copy.
      setStoreQrDataUrl("");
    }
  }

  // Automatic renewals since the last manual request; the expiry timer and the Main event both call renewPairingQr, one of them wins.
  const pairingRenewals = useRef(0);
  const pairingRenewing = useRef(false);
  function renewPairingQr(): boolean {
    if (!activeRef.current) return false;
    if (pairingRenewing.current) return true;
    if (!pairingQrShouldRenew({ visible: document.visibilityState === "visible", renewals: pairingRenewals.current })) return false;
    pairingRenewals.current += 1;
    pairingRenewing.current = true;
    void issuePairing({ automatic: true }).finally(() => { pairingRenewing.current = false; });
    return true;
  }

  async function issuePairing(options: { automatic?: boolean } = {}) {
    const api = ipc();
    if (!api || (busy && !options.automatic)) return;
    if (!options.automatic) pairingNeedsRenewal.current = false;
    if (!options.automatic) pairingRenewals.current = 0;
    setBusy(true);
    setMessage("");
    try {
      const payload = await api.mobileBridge.issuePairing();
      const encoded = JSON.stringify(payload);
      // Scannability is set by how physically large one module lands on the
      // phone's sensor. The payload used to be 1228 chars, forcing a ~101x101
      // symbol into a ~200px box — under half a millimetre per module, which a
      // slightly blurred camera cannot resolve. The payload is now 410 chars,
      // so the same box carries a far coarser symbol and can afford medium
      // error correction (15% recoverable) instead of the 7% floor.
      const image = await QRCode.toDataURL(encoded, {
        errorCorrectionLevel: "M",
        margin: 3,
        width: 512,
        // QR 인코더는 CSS 변수를 모른다 — 스캐너 대비를 위해 값으로 고정한다.
          color: { dark: "#111210", light: "#FFFFFF" }, // colour-literal-allowed: QR encoder cannot read CSS variables
      });
      setPairing(payload);
      setQrDataUrl(image);
      await refresh();
    } catch (error) {
      setPairing(null);
      setQrDataUrl("");
      /* ★엔진 식별자를 그대로 그리던 자리 (실측 2026-09-08). 사람 문장을 먼저 세운다. */
      setMessage(humanFailure(error, locale === "ko"
        ? "연결 QR을 만들지 못했습니다. 잠시 뒤 다시 시도해 주세요."
        : "The pairing QR could not be created. Try again in a moment."));
    } finally {
      setBusy(false);
    }
  }

  async function retryBridge() {
    const api = ipc();
    if (!api || busy) return;
    setBusy(true);
    setMessage(locale === "ko" ? "모바일 연결을 다시 여는 중입니다…" : "Restarting the mobile connection…");
    try {
      const next = await api.mobileBridge.retry();
      setStatus(next);
      setLoadError(next.error && !looksLikeMachineText(next.error) ? next.error : "");
      setMessage(
        next.running
          ? (locale === "ko" ? "모바일 연결을 다시 열었습니다." : "The mobile connection is available again.")
          : (next.error && !looksLikeMachineText(next.error)
            ? next.error
            : (locale === "ko" ? "모바일 연결을 열지 못했습니다." : "Could not restart the mobile connection.")),
      );
      await refresh();
    } catch (error) {
      /* ★loadError 가 message 보다 우선 렌더된다 — 여기도 사람 문장이어야 한다. */
      const detail = failureMessage(error);
      setLoadError(looksLikeMachineText(detail) ? "" : detail);
      setMessage(humanFailure(error, locale === "ko"
        ? "모바일 연결을 다시 열지 못했습니다. 로그를 열어 자세한 내용을 볼 수 있습니다."
        : "The mobile connection could not be restarted. Open the log for details."));
    } finally {
      setBusy(false);
    }
  }

  async function revealBridgeLog() {
    const api = ipc();
    if (!api) return;
    // The log is the only way to see why remote access (Cloud Relay) is not
    // connecting; a packaged app otherwise discards those diagnostics.
    const result = await api.mobileBridge.revealLog();
    if (!result?.ok) {
      setMessage(
        locale === "ko"
          ? "아직 기록된 로그 파일이 없습니다. 앱을 다시 시작한 뒤 시도해 주세요."
          : "No log file has been written yet. Restart the app and try again.",
      );
    }
  }

  async function copyPairing() {
    if (!pairing) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(pairing));
      setMessage(locale === "ko" ? "1회용 연결 내용을 복사했습니다." : "One-time pairing payload copied.");
    } catch {
      setMessage(locale === "ko" ? "클립보드에 복사하지 못했습니다." : "Could not copy to the clipboard.");
    }
  }

  async function revoke(device: MobileBridgeDeviceSummary) {
    const api = ipc();
    if (!api) return;
    const confirmed = await confirmPopup(
      locale === "ko"
        ? `${device.name}의 모바일 연결을 해제할까요? 즉시 다시 인증해야 합니다.`
        : `Disconnect ${device.name}? It will need to pair again.`,
      { locale, tone: "warning", confirmLabel: locale === "ko" ? "연결 해제" : "Disconnect" },
    );
    if (!confirmed) return;
    try {
      const result = await api.mobileBridge.revokeDevice(device.deviceId);
      if (!result.ok) {
        setMessage(locale === "ko" ? "이미 해제됐거나 찾을 수 없는 기기입니다." : "The device was already revoked or not found.");
      }
      await refresh();
    } catch (error) {
      setMessage(humanFailure(error, locale === "ko"
        ? "기기 연결을 해제하지 못했습니다. 잠시 뒤 다시 시도해 주세요."
        : "The device could not be disconnected. Try again in a moment."));
    }
  }

  const activeDevices = devices.filter((device) => device.revokedAt === null);
  return (
    <>
      <h2 style={{ fontFamily: "var(--font-head)", fontSize: 15, margin: "24px 0 12px" }}>
        {locale === "ko" ? "Agentlas Mobile 연결" : "Agentlas Mobile connection"}
      </h2>
      <div
        style={{
          padding: 16,
          border: "1px solid var(--paper-edge)",
          borderRadius: 18,
          background: "var(--paper)",
          boxShadow: "var(--neu-raised)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <div style={{ flex: "1 1 280px", minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 700 }}>
              {status?.running
                ? locale === "ko" ? "이 Desktop을 폰에서 제어할 수 있습니다" : "This Desktop is ready for Mobile"
                : locale === "ko" ? "모바일 연결을 시작하지 못했습니다" : "Mobile connection is unavailable"}
            </div>
            {status?.endpoint ? (
              <details data-testid="mobile-bridge-endpoint-details" style={{ marginTop: 4, color: "var(--muted-deep)", fontSize: 11.5, lineHeight: 1.5 }}>
                <summary style={{ cursor: "pointer" }}>{locale === "ko" ? "연결 주소 보기(문제 해결용)" : "Connection address (for troubleshooting)"}</summary>
                <code style={{ overflowWrap: "anywhere" }}>{status.endpoint}</code>
              </details>
            ) : (
              <div style={{ marginTop: 4, color: "var(--muted-deep)", fontSize: 11.5, lineHeight: 1.5, overflowWrap: "anywhere" }}>
                {status === null
                  ? locale === "ko" ? "연결 주소가 아직 확인되지 않았습니다." : "The connection address has not been confirmed."
                  : locale === "ko" ? "Desktop Bridge가 준비되지 않았습니다." : "Desktop Bridge is not ready."}
              </div>
            )}
          </div>
          <button
            data-testid="mobile-bridge-retry"
            type="button"
            disabled={busy}
            onClick={() => void retryBridge()}
            style={{
              border: "1px solid var(--paper-edge)",
              borderRadius: 999,
              padding: "9px 14px",
              background: "var(--paper-2)",
              color: busy ? "var(--muted-deep)" : "var(--ink)",
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            {locale === "ko" ? "연결 다시 열기" : "Restart connection"}
          </button>
          <button
            type="button"
            onClick={() => void revealBridgeLog()}
            style={{
              border: "1px solid var(--paper-edge)",
              borderRadius: 999,
              padding: "9px 16px",
              background: "var(--paper)",
              color: "var(--ink)",
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            {locale === "ko" ? "로그 열기" : "Open log"}
          </button>
          <button
            type="button"
            disabled={!status?.running || busy}
            ref={pairButtonRef}
            onClick={() => setInstallGate("ask")}
            style={{
              border: 0,
              borderRadius: 999,
              padding: "9px 16px",
              background: status?.running && !busy ? "var(--ink)" : "var(--paper-2)",
              color: status?.running && !busy ? "var(--paper)" : "var(--muted-deep)",
              fontSize: 12,
              fontWeight: 700,
              boxShadow: status?.running && !busy ? "0 6px 16px -6px rgba(20,20,20,.5)" : "none",
            }}
          >
            {busy
              ? locale === "ko" ? "처리 중…" : "Working…"
              : locale === "ko" ? "새 기기 연결" : "Pair a device"}
          </button>
        </div>

        {/* The pairing QR carries app-only data, so a phone's default camera cannot
            complete a pairing — it just dumps the text (measured: a user's scan
            landed in a notes app). WhatsApp has the same constraint and solves it
            the same way: state the exact in-app path before showing the code.
            This gate also answers the prerequisite question — is the app even
            installed — instead of leaving a person with an unusable QR. */}
        {installGate !== "closed" && (
          <section aria-labelledby="mobile-install-title" style={{ marginTop: 18, padding: 20, border: "1px solid var(--paper-edge)", borderRadius: 14, background: "var(--paper)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
              <h3 ref={installHeadingRef} tabIndex={-1} id="mobile-install-title" style={{ margin: 0, flex: 1, fontSize: 16 }}>{locale === "ko" ? "모바일 연결" : "Connect Mobile"}</h3>
              <button type="button" onClick={closeInstallGate} style={{ border: "1px solid var(--paper-edge)", borderRadius: 8, padding: "7px 11px", background: "var(--paper)", color: "var(--ink)", cursor: "pointer" }}>{locale === "ko" ? "닫기" : "Close"}</button>
            </div>
            <div data-testid="mobile-bridge-install-gate">
              {installGate === "ask" ? (
                <>
                  <div style={{ fontSize: 15, fontWeight: 750 }}>
                    {locale === "ko" ? "Agentlas 모바일 앱을 설치하셨나요?" : "Do you have the Agentlas mobile app?"}
                  </div>
                  <p style={{ margin: "8px 0 18px", color: "var(--muted-deep)", fontSize: 12, lineHeight: 1.65 }}>
                    {locale === "ko"
                      ? "연결 QR은 Agentlas 앱에서 스캔하세요."
                      : "Scan the pairing QR inside Agentlas."}
                  </p>
                  <PopupSteps steps={[{ label: locale === "ko" ? "앱 설치" : "Install app", icon: <IconCheck size={16} /> }, { label: locale === "ko" ? "기기 추가" : "Add device", icon: <IconKey size={16} /> }, { label: locale === "ko" ? "QR 스캔" : "Scan QR", icon: <IconImage size={16} /> }]} />
                  <div style={{ display: "grid", gap: 8 }}>
                    <button
                      type="button"
                      data-testid="install-gate-have-app"
                      onClick={() => { setInstallGate("closed"); void issuePairing(); }}
                      style={{
                        border: 0, borderRadius: 12, padding: "11px 14px", background: "var(--ink)",
                        color: "var(--paper)", fontSize: 12.5, fontWeight: 700,
                      }}
                    >
                      {locale === "ko" ? "이미 설치했습니다" : "I already have it"}
                    </button>
                    <button
                      type="button"
                      data-testid="install-gate-need-app"
                      onClick={() => setInstallGate("stores")}
                      style={{
                        border: "1px solid var(--paper-edge)", borderRadius: 12, padding: "11px 14px",
                        background: "var(--paper-2)", color: "var(--ink)", fontSize: 12.5, fontWeight: 700,
                      }}
                    >
                      {locale === "ko" ? "설치하러 가기" : "Get the app"}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div style={{ fontSize: 15, fontWeight: 750 }}>
                    {locale === "ko" ? "설치할 기기를 고르세요" : "Choose your phone"}
                  </div>
                  <p style={{ margin: "8px 0 18px", color: "var(--muted-deep)", fontSize: 12, lineHeight: 1.65 }}>
                    {locale === "ko"
                      ? "설치 QR은 폰 카메라로 스캔하세요."
                      : "Scan the install QR with your phone camera."}
                  </p>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    <button
                      type="button"
                      data-testid="install-gate-android"
                      onClick={() => void showStoreQr("android")}
                      style={{
                        display: "grid", placeItems: "center", gap: 8, padding: "18px 12px",
                        border: `1px solid ${storeChoice === "android" ? "var(--ink)" : "var(--paper-edge)"}`,
                        borderRadius: 14, background: "var(--paper-2)", color: "var(--ink)",
                        fontSize: 11.5, fontWeight: 700,
                      }}
                    >
                      <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
                        <path fill="var(--ok)" d="M3.6 1.9a1 1 0 0 0-.5.9v18.4a1 1 0 0 0 .5.9l10-10.1z" />
                        <path fill="var(--warn)" d="M17.3 8.3 14 6.4 3.6 1.9c-.1 0-.1 0-.1.1l10.1 10z" />
                        <path fill="var(--danger)" d="M13.6 12.1 3.5 22c0 .1 0 .1.1.1l10.4-4.5 3.3-1.9z" />
                        <path fill="var(--info)" d="M20.7 10.9 17.3 9l-3.7 3.1 3.7 3.4 3.4-1.9c.8-.4.8-2.3 0-2.7z" />
                      </svg>
                      Google Play
                    </button>
                    <button
                      type="button"
                      data-testid="install-gate-ios"
                      onClick={() => void showStoreQr("ios")}
                      style={{
                        display: "grid", placeItems: "center", gap: 8, padding: "18px 12px",
                        border: `1px solid ${storeChoice === "ios" ? "var(--ink)" : "var(--paper-edge)"}`,
                        borderRadius: 14, background: "var(--paper-2)", color: "var(--ink)",
                        fontSize: 11.5, fontWeight: 700,
                      }}
                    >
                      <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
                        <path d="M16.4 12.7c0-2.2 1.8-3.2 1.9-3.3-1-1.5-2.6-1.7-3.2-1.7-1.4-.1-2.7.8-3.3.8-.7 0-1.7-.8-2.8-.8-1.5 0-2.8.8-3.6 2.1-1.5 2.6-.4 6.5 1.1 8.6.7 1 1.6 2.2 2.7 2.2 1.1 0 1.5-.7 2.8-.7 1.3 0 1.6.7 2.8.7 1.2 0 1.9-1.1 2.6-2.1.8-1.2 1.2-2.4 1.2-2.4s-2.2-.9-2.2-3.4zM14.3 5.9c.6-.7 1-1.7.9-2.7-.9 0-2 .6-2.6 1.3-.6.6-1.1 1.7-.9 2.6 1 .1 2-.5 2.6-1.2z" />
                      </svg>
                      App Store
                    </button>
                  </div>

                  {storeChoice === "ios" && (
                    <div
                      data-testid="install-gate-ios-pending"
                      style={{
                        marginTop: 14, padding: "11px 12px", borderRadius: 10,
                        background: "var(--paper-2)", color: "var(--ink-soft)", fontSize: 11.5, lineHeight: 1.6,
                      }}
                    >
                      {locale === "ko"
                        ? "iOS 앱은 App Store 심사 중입니다. 지금은 Android만 설치할 수 있습니다."
                        : "The iOS app is still in App Store review. Android is the only install available right now."}
                    </div>
                  )}

                  {storeChoice === "android" && storeQrDataUrl && (
                    <div data-testid="install-gate-android-qr" style={{ marginTop: 14, display: "grid", gap: 10, justifyItems: "center" }}>
                      <div style={{ border: "1px solid var(--paper-edge)", borderRadius: 14, background: "var(--paper)", padding: 10 }}>
                        <img
                          src={storeQrDataUrl}
                          alt={locale === "ko" ? "Google Play 설치 QR" : "Google Play install QR"}
                          style={{ display: "block", width: 168, height: 168 }}
                        />
                      </div>
                      <div style={{ color: "var(--muted-deep)", fontSize: 11, textAlign: "center", lineHeight: 1.6 }}>
                        {locale === "ko"
                          ? "카메라로 스캔 → 설치 → “설치했습니다”"
                          : "Scan with camera → Install → “Installed — continue”"}
                      </div>
                    </div>
                  )}

                  <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
                    <button
                      type="button"
                      onClick={() => { setStoreChoice(null); setStoreQrDataUrl(""); setInstallGate("ask"); }}
                      style={{
                        flex: 1, border: "1px solid var(--paper-edge)", borderRadius: 12, padding: "9px 12px",
                        background: "var(--paper-2)", color: "var(--ink)", fontSize: 12, fontWeight: 700,
                      }}
                    >
                      {locale === "ko" ? "뒤로" : "Back"}
                    </button>
                    <button
                      type="button"
                      onClick={() => { setInstallGate("closed"); void issuePairing(); }}
                      style={{
                        flex: 1, border: 0, borderRadius: 12, padding: "9px 12px",
                        background: "var(--ink)", color: "var(--paper)", fontSize: 12, fontWeight: 700,
                      }}
                    >
                      {locale === "ko" ? "설치했습니다" : "Installed — continue"}
                    </button>
                  </div>
                </>
              )}
            </div>
          </section>
        )}

        {pairing && qrDataUrl && (
          <div data-testid="mobile-bridge-pairing" style={{ display: "flex", flexWrap: "wrap", gap: 20, marginTop: 18, alignItems: "center" }}>
            <div style={{ flex: "0 1 288px", minWidth: 200, border: "1px solid var(--paper-edge)", borderRadius: 18, background: "var(--paper)", padding: 12 }}>
              {/* The data URL is produced locally; the QR contains a two-minute nonce and public certificate only. */}
              <img src={qrDataUrl} alt={locale === "ko" ? "Agentlas Mobile 연결 QR" : "Agentlas Mobile pairing QR"} style={{ display: "block", width: "100%", aspectRatio: "1" }} />
            </div>
            <div style={{ flex: "1 1 240px", minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 700 }}>
                {locale === "ko"
                  ? "Agentlas 앱에서 스캔하세요 — 기기 추가 → QR 스캔"
                  : "Scan from the Agentlas app — Add device → Scan QR"}
              </div>
              {/* Naming the in-app path is the fix for the reported failure: the
                  instruction used to say only "scan this", so people reached for
                  the default camera, which cannot complete a pairing. */}
              <p style={{ margin: "6px 0 12px", color: "var(--muted-deep)", fontSize: 11.5, lineHeight: 1.6 }}>
                {locale === "ko"
                  ? "폰 기본 카메라로는 연결되지 않습니다. 2분 후 만료되며 한 번만 쓸 수 있고, 장기 기기 키나 Desktop 비밀값은 QR에 들어가지 않습니다."
                  : "Your phone's default camera cannot complete this pairing. It expires in two minutes and works once; the QR never contains a long-lived device key or Desktop secret."}
              </p>
              {/* The Desktop makes the next code by itself when this one runs out (up to PAIRING_QR_AUTO_RENEWALS times), and the new one looks the same: the end time says which code this is. */}
              <p role="status" data-testid="mobile-bridge-pairing-until" style={{ margin: "0 0 12px", color: "var(--muted-deep)", fontSize: 11.5, lineHeight: 1.6 }}>
                {(() => {
                  const until = new Date(pairing.expiresAt).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
                  return locale === "ko"
                    ? `이 코드는 ${until}까지 쓸 수 있어요. 지나면 이 화면이 새 코드를 스스로 만들어요(최대 ${PAIRING_QR_AUTO_RENEWALS}번).`
                    : `This code works until ${until}. When it runs out, this page makes a new one by itself (up to ${PAIRING_QR_AUTO_RENEWALS} times).`;
                })()}
              </p>
              <button
                type="button"
                onClick={() => void copyPairing()}
                style={{ border: "1px solid var(--paper-edge)", borderRadius: 999, padding: "7px 12px", background: "var(--paper-2)", color: "var(--ink)", fontSize: 11.5, fontWeight: 700 }}
              >
                {locale === "ko" ? "연결 내용 복사" : "Copy pairing payload"}
              </button>
            </div>
          </div>
        )}

        {(loadError || message) && (
          <div role="status" style={{ marginTop: 12, padding: "9px 11px", borderRadius: 10, background: "var(--paper-2)", color: "var(--ink-soft)", fontSize: 11.5, overflowWrap: "anywhere" }}>
            {loadError || message}
          </div>
        )}

        <div style={{ marginTop: 16, borderTop: "1px solid var(--paper-edge)", paddingTop: 14 }}>
          <div data-testid="mobile-bridge-device-count" style={{ color: "var(--muted-deep)", fontSize: 11, fontWeight: 700, marginBottom: 8 }}>
            {locale === "ko" ? `연결된 모바일 ${activeDevices.length}대` : `${activeDevices.length} paired mobile device${activeDevices.length === 1 ? "" : "s"}`}
          </div>
          {activeDevices.length === 0 ? (
            <div style={{ color: "var(--muted-deep)", fontSize: 12 }}>
              {locale === "ko" ? "아직 연결된 기기가 없습니다." : "No mobile device is paired yet."}
            </div>
          ) : activeDevices.map((device) => (
            <div key={device.deviceId} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12.5, fontWeight: 650 }}>{device.name}</div>
                <div style={{ color: "var(--muted-deep)", fontSize: 10.5 }}>
                  {device.platform.toUpperCase()} · {new Date(device.issuedAt).toLocaleString(locale === "ko" ? "ko-KR" : "en-US")}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void revoke(device)}
                style={{ border: "1px solid var(--paper-edge)", borderRadius: 999, padding: "5px 10px", background: "transparent", color: "var(--red-deep, var(--danger))", fontSize: 11, fontWeight: 700 }}
              >
                {locale === "ko" ? "연결 해제" : "Revoke"}
              </button>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

/** 메모리 & 진단 — 유휴 드리밍 큐레이션 토글(옵트인) + Hephaestus 엔진 진단/슈퍼바이저.
 *  드리밍: 자리를 비운 유휴 시간에만 큐레이터 메모리를 통합(dedup+LLM 요약). 기본 OFF. */
function MemoryDiagnosticsPanel() {
  const { t, locale } = useT();
  const ko = locale !== "en";
  const [dreaming, setDreaming] = useState<{ enabled: boolean; lastRunAt: string | null; running: boolean } | null>(null);
  const [supervisor, setSupervisor] = useState<boolean | null>(null);
  // 공개 Hub 에이전트의 무료 자동 사용 설정. 기존 network 토글 API를 유지한다.
  const [networkAuto, setNetworkAuto] = useState<boolean | null>(null);
  const [toggleBusy, setToggleBusy] = useState<"dreaming" | "supervisor" | "network" | null>(null);
  const [toggleNotice, setToggleNotice] = useState<string | null>(null);
  const [doctorOut, setDoctorOut] = useState<string | null>(null);
  const [doctorBusy, setDoctorBusy] = useState(false);

  useEffect(() => {
    const api = ipc();
    if (!api) return;
    void api.memoryDreaming.status().then(setDreaming).catch(() => {});
    void api.hephaestus.getSupervisor().then((s) => setSupervisor(s.enabled)).catch(() => {});
    void api.hephaestus.getEngineToggles().then((t) => setNetworkAuto(t?.networkAuto === true)).catch(() => {});
  }, []);

  const toggleDreaming = async () => {
    const api = ipc();
    if (!api || !dreaming || toggleBusy) return;
    const requested = !dreaming.enabled;
    setToggleBusy("dreaming");
    setToggleNotice(null);
    try {
      const receipt = await api.memoryDreaming.setEnabled(requested);
      if (receipt?.enabled !== requested) throw new Error("dreaming_receipt_mismatch");
      const readback = await api.memoryDreaming.status();
      if (readback?.enabled !== requested) throw new Error("dreaming_readback_mismatch");
      setDreaming(readback);
      setToggleNotice(ko ? "드리밍 설정을 저장하고 다시 확인했습니다." : "Dreaming was saved and verified.");
    } catch {
      setToggleNotice(ko
        ? "드리밍 변경의 최종 상태를 확인하지 못했습니다. 화면은 바꾸지 않았습니다. 반복해서 누르지 말고 설정을 다시 열어 확인해 주세요."
        : "The final dreaming state could not be verified. This screen was not changed. Do not repeat the action; reopen Settings to check it.");
    } finally {
      setToggleBusy(null);
    }
  };

  const toggleSupervisor = async () => {
    const api = ipc();
    if (!api || supervisor == null || toggleBusy) return;
    const requested = !supervisor;
    setToggleBusy("supervisor");
    setToggleNotice(null);
    try {
      const receipt = await api.hephaestus.setSupervisor(requested);
      if (receipt?.enabled !== requested) throw new Error("supervisor_receipt_mismatch");
      const readback = await api.hephaestus.getSupervisor();
      if (readback?.enabled !== requested) throw new Error("supervisor_readback_mismatch");
      setSupervisor(readback.enabled);
      setToggleNotice(ko ? "슈퍼바이저 설정을 저장하고 다시 확인했습니다." : "Supervisor was saved and verified.");
    } catch {
      setToggleNotice(ko
        ? "슈퍼바이저 변경의 최종 상태를 확인하지 못했습니다. 화면은 바꾸지 않았습니다. 설정을 다시 열어 확인해 주세요."
        : "The final supervisor state could not be verified. This screen was not changed. Reopen Settings to check it.");
    } finally {
      setToggleBusy(null);
    }
  };

  const toggleNetworkAuto = async () => {
    const api = ipc();
    if (!api || networkAuto == null || toggleBusy) return;
    const requested = !networkAuto;
    setToggleBusy("network");
    setToggleNotice(null);
    try {
      const receipt = await api.hephaestus.setEngineToggle({ id: "network", enabled: requested });
      if (receipt?.networkAuto !== requested) throw new Error("network_toggle_receipt_mismatch");
      const readback = await api.hephaestus.getEngineToggles();
      if (readback?.networkAuto !== requested) throw new Error("network_toggle_readback_mismatch");
      setNetworkAuto(readback.networkAuto);
      setToggleNotice(ko ? "Hub 자동 사용 설정을 저장하고 다시 확인했습니다." : "Automatic Hub use was saved and verified.");
    } catch {
      setToggleNotice(ko
        ? "Hub 자동 호출의 최종 상태를 확인하지 못했습니다. 화면은 바꾸지 않았습니다. 설정을 다시 열어 확인해 주세요."
        : "The final automatic Hub use state could not be verified. This screen was not changed. Reopen Settings to check it.");
    } finally {
      setToggleBusy(null);
    }
  };

  const runDoctor = async () => {
    const api = ipc();
    if (!api) return;
    setDoctorBusy(true);
    setDoctorOut(null);
    try {
      const res = await api.hephaestus.doctor();
      const text = typeof res === "string" ? res : JSON.stringify(res, null, 2);
      setDoctorOut(text.length > 4000 ? `${text.slice(0, 4000)}…` : text);
    } catch (e) {
      setDoctorOut(String(e));
    } finally {
      setDoctorBusy(false);
    }
  };

  const rowStyle: CSSProperties = {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    padding: "12px 14px",
    borderRadius: "var(--radius-md)",
    background: "var(--paper)",
    border: "1px solid var(--paper-edge)",
    marginBottom: 8,
  };
  const btnStyle: CSSProperties = {
    padding: "7px 12px",
    borderRadius: "var(--radius-md)",
    background: "var(--paper)",
    border: "1px solid var(--paper-edge)",
    boxShadow: "var(--neu-raised)",
    fontSize: 12,
    fontWeight: 600,
    color: "var(--ink)",
  };

  return (
    <>
      <h2 style={{ fontFamily: "var(--font-head)", fontSize: 15, margin: "28px 0 12px" }}>
        {ko ? "메모리 & 진단" : "Memory & Diagnostics"}
      </h2>
      {toggleNotice && (
        <p role="status" style={{ fontSize: 11.5, color: "var(--warn-deep, var(--warn))", margin: "0 0 10px" }}>
          {toggleNotice}
        </p>
      )}

      <div style={rowStyle}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 600 }}>
            {ko ? "유휴 드리밍 메모리 정리" : "Idle dreaming memory curation"}
          </div>
          <div style={{ fontSize: 11.5, color: "var(--muted-deep)", marginTop: 2 }}>
            {ko
              ? "자리를 비운 유휴 시간에만 에이전트 메모리를 자동 통합합니다 (10분 유휴 + 실행 없음 + 6시간 쿨다운). 작업 중에는 절대 켜지지 않습니다."
              : "Consolidates agent memory only while you're away (10min idle + no runs + 6h cooldown). Never fires while you work."}
            {dreaming?.lastRunAt
              ? ` · ${ko ? "마지막 실행" : "Last run"}: ${new Date(dreaming.lastRunAt).toLocaleString()}`
              : ""}
          </div>
        </div>
        <button onClick={() => void toggleDreaming()} style={{ ...btnStyle, minWidth: 64 }} disabled={!dreaming || toggleBusy !== null}>
          {toggleBusy === "dreaming" ? "…" : dreaming ? (dreaming.enabled ? "ON" : "OFF") : "…"}
        </button>
      </div>

      <div style={rowStyle}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 600 }}>
            {ko ? "Hephaestus 슈퍼바이저" : "Hephaestus supervisor"}
          </div>
          <div style={{ fontSize: 11.5, color: "var(--muted-deep)", marginTop: 2 }}>
            {ko ? "Stormbreaker 견고-실행 감독 레이어" : "Stormbreaker robust-execution supervision layer"}
          </div>
        </div>
        <button onClick={() => void toggleSupervisor()} style={{ ...btnStyle, minWidth: 64 }} disabled={supervisor == null || toggleBusy !== null}>
          {toggleBusy === "supervisor" ? "…" : supervisor == null ? "…" : supervisor ? "ON" : "OFF"}
        </button>
      </div>

      <div style={rowStyle}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 600 }}>
            {ko ? "공개 Hub 에이전트 자동 사용" : "Use public Hub agents automatically"}
          </div>
          <div style={{ fontSize: 11.5, color: "var(--muted-deep)", marginTop: 2 }}>
            {ko
              ? "설치된 에이전트로 부족할 때 공개 Hub 에이전트를 무료로 사용합니다."
              : "Uses public Hub agents for free when installed agents fall short."}
          </div>
        </div>
        <button onClick={() => void toggleNetworkAuto()} style={{ ...btnStyle, minWidth: 64 }} disabled={networkAuto == null || toggleBusy !== null}>
          {toggleBusy === "network" ? "…" : networkAuto == null ? "…" : networkAuto ? "ON" : "OFF"}
        </button>
      </div>

      <div style={{ ...rowStyle, flexDirection: "column", alignItems: "stretch" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>
              {ko ? "Hephaestus 엔진 진단" : "Hephaestus engine doctor"}
            </div>
            <div style={{ fontSize: 11.5, color: "var(--muted-deep)", marginTop: 2 }}>
              {ko ? "번들 엔진/Python/라우팅 자가진단을 실행합니다" : "Runs the bundled engine self-diagnostics"}
            </div>
          </div>
          <button onClick={() => void runDoctor()} style={btnStyle} disabled={doctorBusy}>
            {doctorBusy ? (ko ? "진단 중…" : "Running…") : ko ? "진단 실행" : "Run doctor"}
          </button>
        </div>
        {doctorOut && (
          <pre
            style={{
              margin: "10px 0 0",
              padding: 10,
              borderRadius: "var(--radius-md)",
              background: "var(--paper-2)",
              border: "1px solid var(--paper-edge)",
              fontSize: 11,
              maxHeight: 260,
              overflow: "auto",
              whiteSpace: "pre-wrap",
            }}
          >
            {doctorOut}
          </pre>
        )}
      </div>
    </>
  );
}

function MultimodalFallbackPanel({
  providers,
  settings,
  status,
  loadFailed,
  refreshing,
  drafts,
  onDraftChange,
  onSelect,
  onSaveEnv,
  onRetry,
}: {
  providers: MultimodalProvider[];
  settings: MultimodalSettings | null;
  status: MultimodalProviderStatus[];
  loadFailed: boolean;
  refreshing: boolean;
  drafts: Record<string, string>;
  onDraftChange: (key: string, value: string) => void;
  onSelect: (modality: MultimodalModality, providerId: string) => void;
  onSaveEnv: (key: string) => void;
  onRetry: () => void;
}) {
  const { t, locale } = useT();
  const selected = {
    image: settings?.imageProvider ?? "",
    video: settings?.videoProvider ?? "",
    audio: settings?.audioProvider ?? "",
  };
  const statusByProvider = new Map(status.map((item) => [item.provider.id, item]));
  const modalities: Array<{ id: MultimodalModality; icon: JSX.Element; label: string }> = [
    { id: "image", icon: <IconImage size={15} />, label: t("settings.multimodal.image") },
    { id: "video", icon: <IconFilm size={15} />, label: t("settings.multimodal.video") },
    { id: "audio", icon: <IconWand size={15} />, label: t("settings.multimodal.audio") },
  ];

  return (
    <>
      <h2 id="multimodal" style={{ fontFamily: "var(--font-head)", fontSize: 15, margin: "32px 0 12px", scrollMarginTop: 24 }}>
        {t("settings.multimodal.title")}
      </h2>
      <p style={{ fontSize: 12, color: "var(--muted-deep)", margin: "0 0 12px", lineHeight: 1.55 }}>
        {t("settings.multimodal.note")}
      </p>
      {loadFailed && (
        <div
          role="alert"
          data-testid="settings-multimodal-error"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "10px 12px",
            marginBottom: 10,
            border: "1px solid var(--peach-edge, var(--warn-soft))",
            borderRadius: "var(--radius-md)",
            background: "var(--peach-soft, var(--warn-soft))",
            color: "var(--ink-soft)",
            fontSize: 12,
            lineHeight: 1.5,
          }}
        >
          <span style={{ flex: 1 }}>
            {locale === "en"
              ? "Some multimodal connection details could not be loaded. Other settings are still available."
              : "일부 멀티모달 연결 정보를 불러오지 못했습니다. 다른 설정은 그대로 사용할 수 있습니다."}
          </span>
          <button type="button" onClick={onRetry} disabled={refreshing} style={multimodalSecretButtonStyle}>
            {refreshing ? (locale === "en" ? "Retrying…" : "다시 확인 중…") : locale === "en" ? "Retry" : "다시 시도"}
          </button>
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {modalities.map((modality) => {
          const items = providers.filter((provider) => provider.modality === modality.id);
          // 값이 없거나 알 수 없으면 auto로 취급(기본값이 auto).
          const isAuto =
            selected[modality.id] === AUTO_PROVIDER ||
            !items.some((p) => p.id === selected[modality.id]);
          const autoStatus = status.find((s) => s.modality === modality.id && s.auto);
          const autoResolvedName = autoStatus
            ? locale === "en"
              ? autoStatus.provider.label
              : autoStatus.provider.labelKo
            : null;
          return (
            <div key={modality.id} style={multimodalGroupStyle}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                <span style={{ color: "var(--accent)", display: "inline-flex" }}>{modality.icon}</span>
                <strong style={{ fontSize: 13 }}>{modality.label}</strong>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <button
                  key="auto"
                  onClick={() => onSelect(modality.id, AUTO_PROVIDER)}
                  style={{
                    ...multimodalProviderStyle,
                    borderColor: isAuto ? "var(--accent)" : "var(--paper-edge)",
                    boxShadow: isAuto ? "var(--neu-raised)" : "none",
                  }}
                >
                  <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flex: "1 1 220px" }}>
                    {isAuto && <IconCheck size={14} style={{ color: "var(--green-deep)", flexShrink: 0 }} />}
                    <span style={{ fontWeight: 700, color: "var(--ink)", lineHeight: 1.25, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {locale === "en" ? "Auto (recommended)" : "자동 선택 (권장)"}
                    </span>
                  </span>
                  <span style={{ color: "var(--muted-deep)", fontSize: 11, lineHeight: 1.35, minWidth: 0, flex: "2 1 280px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {locale === "en"
                      ? "Pick a connected engine automatically — keyless (Codex / Nano Banana) first, then API."
                      : "연결된 엔진을 자동으로 사용 — 키 없는 것(Codex / 나노바나나) 우선, 그다음 API."}
                  </span>
                  {isAuto && autoResolvedName && (
                    <span
                      style={{
                        ...multimodalEnvRowStyle,
                        justifyContent: "flex-start",
                        flex: "0 1 auto",
                        minWidth: 0,
                        overflow: "hidden",
                        color: autoStatus?.ready ? "var(--green-deep)" : "var(--peach-ink)",
                        fontWeight: 700,
                        whiteSpace: "nowrap",
                      }}
                    >
                      {autoStatus?.ready
                        ? `→ ${autoResolvedName}`
                        : locale === "en"
                          ? "no engine connected"
                          : "연결된 엔진 없음"}
                    </span>
                  )}
                </button>
                {items.map((provider) => {
                  const active = selected[modality.id] === provider.id;
                  const providerStatus = statusByProvider.get(provider.id);
                  const providerName = locale === "en" ? provider.label : provider.labelKo;
                  return (
                    <button
                      key={provider.id}
                      onClick={() => onSelect(modality.id, provider.id)}
                      style={{
                        ...multimodalProviderStyle,
                        borderColor: active ? "var(--accent)" : "var(--paper-edge)",
                        boxShadow: active ? "var(--neu-raised)" : "none",
                      }}
                    >
                      <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flex: "1 1 220px" }}>
                        {active && <IconCheck size={14} style={{ color: "var(--green-deep)", flexShrink: 0 }} />}
                        <span style={{ fontWeight: 700, color: "var(--ink)", lineHeight: 1.25, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{providerName}</span>
                      </span>
                      <span style={{ color: "var(--muted-deep)", fontSize: 11, lineHeight: 1.35, minWidth: 0, flex: "2 1 280px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {locale === "en" ? provider.summary : provider.summaryKo}
                      </span>
                      <span style={{ color: "var(--muted)", fontSize: 10.5, fontFamily: "var(--font-mono)", flex: "0 1 auto", minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {provider.defaultModel ?? provider.mode}
                      </span>
                      {active && providerStatus && providerStatus.env.length > 0 && (
                        <span
                          style={{
                            ...multimodalEnvRowStyle,
                            justifyContent: "flex-start",
                            flex: "0 1 auto",
                            minWidth: 0,
                            overflow: "hidden",
                            color: providerStatus.env.every((e) => e.hasValue) ? "var(--green-deep)" : "var(--peach-ink)",
                            fontWeight: 700,
                            whiteSpace: "nowrap",
                          }}
                        >
                          <IconKey size={11} />
                          {providerStatus.env.every((e) => e.hasValue)
                            ? t("settings.multimodal.key_saved")
                            : t("settings.multimodal.key_missing")}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              {items
                .filter((provider) => selected[modality.id] === provider.id)
                .flatMap((provider) => provider.envKeys)
                .map((key) => (
                  <div key={key} style={multimodalSecretRowStyle}>
                    <input
                      type="password"
                      value={drafts[key] ?? ""}
                      onChange={(event) => onDraftChange(key, event.target.value)}
                      placeholder={t("settings.multimodal.key_placeholder", { key })}
                      style={multimodalSecretInputStyle}
                    />
                    <button
                      onClick={() => onSaveEnv(key)}
                      disabled={!(drafts[key] ?? "").trim()}
                      style={{
                        ...multimodalSecretButtonStyle,
                        opacity: (drafts[key] ?? "").trim() ? 1 : 0.45,
                      }}
                    >
                      {t("settings.save")}
                    </button>
                  </div>
                ))}
            </div>
          );
        })}
      </div>
    </>
  );
}

/*
 * The attached Agentlas-OS engine, shown under the app version.
 *
 * Two things this deliberately does that a bare version string does not:
 *
 *  1. It names the SOURCE. `managed` follows its own release train; `bundled`
 *     is the frozen copy inside this app and never advances; `override` is a
 *     developer path. They are functionally different — the bundled fallback
 *     ships without the Workforce goal-continuity tools, so "keep working on
 *     this goal" silently stops persisting while the version still looks fine
 *     and the engine still passes its self-check. A number cannot say that.
 *
 *  2. It says the engine updates separately. This sits directly above a
 *     "check for updates" button that only ever touches the app — the engine
 *     is refreshed by a detached worker at launch. Without the suffix the
 *     button reads as covering both, which is a promise it cannot keep.
 *
 *  3. It can be acted on. Telling someone their engine is stale and giving them
 *     nothing to press is worse than saying nothing — it converts a silent
 *     problem into a visible dead end. The button runs Core's own updater
 *     attached and reports what the journal says it did.
 *
 * The warning line appears only when something is actually off. On a healthy
 * managed runtime this is one quiet monospace line, because a settings panel
 * that explains itself every time trains people to stop reading it.
 */
/*
 * 엔진 계정 — 데스크탑 로그인과 **별개**라는 사실을 사용자에게 처음으로 보여준다.
 *
 * 두 자격증명이 다르다: 데스크탑은 `agentlas_session` 쿠키를 OS 키체인으로 감싸 두고,
 * 엔진은 OAuth access token 을 `~/.agentlas/auth/<host>.json` 에 둔다. 엔진은 쿠키를
 * 받지 않으므로 데스크탑 세션을 그대로 넘겨줄 수 없다(엔진은 수정 범위 밖).
 *
 * 예전에는 이 차이가 **Publish 도중에** 드러났다 — 난데없이 브라우저 로그인 창이 뜨거나
 * 무응답 후 타임아웃. 오늘 그 습격은 막았고(`--no-open`), 대신 여기서 상태를 보여주고
 * 사용자가 원할 때 **한 번** 끝내게 한다. 토큰 값은 데스크탑이 보지도 저장하지도 않는다.
 */
function CoreAccountLine({ attached }: { attached: boolean }) {
  const { t } = useT();
  const [state, setState] = useState<CoreAccountState>("unknown");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!attached) return;
    try {
      const result = await ipc()?.hephaestus.coreAuthStatus();
      const status = (result?.json as { status?: string } | null)?.status;
      setState(coreAccountState(status));
    } catch {
      setState("unknown");
    }
  }, [attached]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!attached || state === "unknown") return null;

  async function signIn() {
    if (busy) return;
    setBusy(true);
    setNote(t("settings.update.core_account_opening"));
    try {
      const result = await ipc()?.hephaestus.coreAuthLogin();
      const status = (result?.json as { status?: string } | null)?.status;
      setNote(status === "authenticated" ? null : t("settings.update.core_account_failed"));
      await refresh();
    } catch {
      setNote(t("settings.update.core_account_failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ fontSize: 11, color: "var(--muted-deep)", marginTop: 6, lineHeight: 1.55 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <span>
          {state === "authenticated"
            ? t("settings.update.core_account_in")
            : t("settings.update.core_account_out")}
        </span>
        {state !== "authenticated" && (
          <button
            type="button"
            onClick={() => void signIn()}
            disabled={busy}
            style={{
              fontSize: 11, padding: "2px 8px", borderRadius: 6,
              border: "1px solid var(--paper-edge)", background: "transparent",
              color: "var(--muted-deep)", cursor: busy ? "default" : "pointer", opacity: busy ? 0.6 : 1,
            }}
          >
            {busy ? t("settings.update.core_account_opening") : t("settings.update.core_account_signin")}
          </button>
        )}
      </div>
      {note && <div style={{ marginTop: 3 }}>{note}</div>}
    </div>
  );
}

function CoreEngineLine({
  core,
  onUpdated,
}: {
  core: {
    version: string | null;
    root: string | null;
    source: "managed" | "bundled" | "override" | null;
    available: boolean;
    reason: string | null;
  };
  onUpdated: () => void;
}) {
  const { t, locale } = useT();
  const [journal, setJournal] = useState<HephaestusUpdateJournal | null>(null);
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<string | null>(null);

  const pendingReloadMessage = (
    state: "applied" | "current" | "unknown" | "unobserved",
    hosts: string,
  ) => state === "applied"
    ? t("settings.update.core_update_applied_pending_reload", { hosts })
    : state === "current"
      ? t("settings.update.core_update_current_pending_reload", { hosts })
      : t("settings.update.core_update_unknown_pending_reload", { hosts });

  useEffect(() => {
    let cancelled = false;
    void ipc()?.hephaestus.updateJournal()
      .then((j) => {
        if (!cancelled) setJournal(j);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const sourceLabel =
    core.source === "managed" ? t("settings.update.core_source_managed")
      : core.source === "bundled" ? t("settings.update.core_source_bundled")
      : core.source === "override" ? t("settings.update.core_source_override")
      : null;
  const warning =
    !core.root ? t("settings.update.core_warn_missing")
      // Files present but unusable — most often no Python 3.9+. This must win
      // over the source note: an engine that cannot run is not a nuance.
      : !core.available ? (core.reason || t("settings.update.core_warn_unusable"))
      : core.source === "bundled" ? t("settings.update.core_warn_bundled")
      : core.source === "override" ? t("settings.update.core_warn_override")
      : null;

  // An explicit override is the user's own pin. Offering to update it would
  // fight the thing they deliberately set.
  const canUpdate = core.source !== "override";

  async function runUpdate() {
    const api = ipc();
    if (!api || running) return;
    setRunning(true);
    setOutcome(null);
    try {
      const result = await api.hephaestus.runUpdate();
      setJournal(result.journal);
      const updateDisposition = classifyHephaestusUpdateJournal(result.journal);
      const pendingHostLabel = hephaestusPendingHostLabels(result.journal).join("/")
        || (locale === "ko" ? "호스트 앱" : "host apps");
      // Every branch here is a state the user can understand and, where it
      // matters, keep waiting on. None of them is a dead end: a long download
      // continues on its own, and no network resolves itself once there is one.
      setOutcome(
        result.outcome === "failed" || result.journal?.status === "failed"
          ? t("settings.update.core_update_failed")
        : updateDisposition.reloadRequired
          ? pendingReloadMessage(updateDisposition.state, pendingHostLabel)
        : result.outcome === "applied" ? t("settings.update.core_update_applied")
          : result.outcome === "current" ? t("settings.update.core_update_already_current")
          : result.outcome === "working" ? t("settings.update.core_update_working")
          : result.outcome === "busy" ? t("settings.update.core_update_busy")
          : result.outcome === "unknown" ? t("settings.update.core_update_unknown")
          : result.outcome === "offline" ? t("settings.update.core_update_offline")
          : result.outcome === "no_python" ? t("settings.update.core_update_no_python")
          : t("settings.update.core_update_no_engine"),
      );
      if (result.outcome === "applied") onUpdated();
    } catch {
      setOutcome(t("settings.update.core_update_offline"));
    } finally {
      setRunning(false);
    }
  }

  const lastChecked = journal?.lastCheckedEpoch
    ? new Date(journal.lastCheckedEpoch * 1000).toLocaleString(locale === "ko" ? "ko-KR" : "en-US")
    : null;
  const journalDisposition = classifyHephaestusUpdateJournal(journal);
  const journalPendingHostLabel = hephaestusPendingHostLabels(journal).join("/")
    || (locale === "ko" ? "호스트 앱" : "host apps");
  const journalPendingOutcome = journal?.status === "failed"
    ? t("settings.update.core_update_failed")
    : journalDisposition.reloadRequired
      ? pendingReloadMessage(journalDisposition.state, journalPendingHostLabel)
      : null;

  return (
    <div style={{ marginTop: 4 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <div
          style={{
            fontFamily: "var(--font-mono)",
            fontSize: 11,
            color: "var(--muted-deep)",
            overflowWrap: "anywhere",
            // Support asks people to read this back. Let them select it.
            userSelect: "text",
          }}
          title={core.root ?? undefined}
        >
          {core.version ? `agentlas-os v${core.version}` : t("settings.update.core_missing")}
          {sourceLabel ? ` · ${sourceLabel}` : ""}
        </div>
        {canUpdate && (
          <button
            type="button"
            onClick={() => void runUpdate()}
            disabled={running}
            style={{
              fontSize: 11,
              padding: "2px 8px",
              borderRadius: 6,
              border: "1px solid var(--paper-edge)",
              background: "transparent",
              color: "var(--muted-deep)",
              cursor: running ? "default" : "pointer",
              opacity: running ? 0.6 : 1,
            }}
          >
            {running ? t("settings.update.core_update_running") : t("settings.update.core_update_now")}
          </button>
        )}
      </div>
      {warning && (
        <div style={{ fontSize: 11, color: "var(--warn, var(--muted-deep))", marginTop: 3, lineHeight: 1.5 }}>
          {warning}
        </div>
      )}
      <CoreAccountLine attached={Boolean(core.root)} />
      {(outcome || journalPendingOutcome || lastChecked) && (
        <div style={{ fontSize: 11, color: "var(--muted-deep)", marginTop: 3, lineHeight: 1.5 }}>
          {outcome ?? journalPendingOutcome ?? t("settings.update.core_last_checked", { when: lastChecked ?? "" })}
        </div>
      )}
    </div>
  );
}

function UpdatePanel() {
  const { t, locale } = useT();
  const [version, setVersion] = useState("");
  const [checking, setChecking] = useState(false);
  const [installDeferred, setInstallDeferred] = useState(false);
  const [resumeConfirm, setResumeConfirm] = useState<{ count: number; line?: string } | null>(null);
  const [resumeBusy, setResumeBusy] = useState(false);
  const [laterChosen, setLaterChosen] = useState(false);
  const [state, setState] = useState<UpdaterState>({ status: "idle" });
  /*
   * Desktop's own version is not the whole answer. Build, upload, routing and
   * the Workforce contract all belong to the attached Agentlas-OS Core, which
   * updates on its own release train and is resolved at runtime — managed
   * `~/.agentlas/os-runtime/current` when newer, the bundled copy otherwise.
   * Measured 2026-07-28: managed 1.1.73 vs bundled 1.1.62, and the bundled
   * fallback is missing five workforce goal-continuity tools outright. Showing
   * only the app version left no surface anywhere telling the user (or support)
   * which Core they are actually on.
   */
  const [core, setCore] = useState<{
    version: string | null;
    root: string | null;
    source: "managed" | "bundled" | "override" | null;
    // Kept, not dropped. `hephaestusAvailable` still fills root/version/source
    // when Python is missing, so a status line built from those three alone
    // rendered a broken engine as perfectly healthy — while the dashboard, from
    // the same call, said "blocked". Two screens, one moment, opposite answers.
    available: boolean;
    reason: string | null;
  } | null>(null);

  // Shared by first paint and the update button: after an engine update the
  // version on screen must be the new one, not the one we read at mount.
  const refreshCore = useCallback(async () => {
    try {
      const s = await ipc()?.hephaestus.status(locale);
      setCore({
        version: s?.version ?? null,
        root: s?.root ?? null,
        source: s?.source ?? null,
        available: s?.available ?? false,
        reason: s?.reason ?? null,
      });
    } catch {
      setCore({ version: null, root: null, source: null, available: false, reason: null });
    }
  }, [locale]);

  useEffect(() => {
    let cancelled = false;
    const api = ipc();
    if (api) {
      void api.app.getVersion().then((v) => {
        if (!cancelled) setVersion(v);
      });
      void api.updater.getState().then((s) => {
        if (!cancelled) setState(s);
      });
      // Core absence is a real state, not an error: most of Desktop works
      // without it. Report it plainly rather than hiding the row.
      void refreshCore();
    }
    const off = updaterEvents()?.onState((next) => {
      if (!cancelled) setState(next);
    });
    return () => {
      cancelled = true;
      off?.();
    };
  }, []);

  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  async function check() {
    const api = ipc();
    if (!api || checking) return;
    setChecking(true);
    try {
      await api.updater.check();
      setCheckedAt(Date.now());
    } finally {
      setTimeout(() => setChecking(false), 900);
    }
  }

  async function install() {
    const api = ipc();
    if (!api) return;
    setInstallDeferred(false);
    const result = await api.updater.install();
    // Work is running: the in-app confirm names it (Main's count and line) instead of refusing.
    if (result.blockedBy === "active-runs") setResumeConfirm({ count: result.activeRunCount ?? 1, line: result.activeWorkLine });
  }

  async function installAndResume() {
    const api = ipc();
    if (!api || resumeBusy) return;
    setResumeBusy(true);
    try {
      const result = await api.updater.install({ resumeWork: true });
      if (!result.accepted) setInstallDeferred(result.blockedBy === "active-runs");
    } finally {
      setResumeBusy(false);
      setResumeConfirm(null);
    }
  }

  async function installLater() {
    const result = await ipc()?.updater.deferInstall();
    setResumeConfirm(null);
    setLaterChosen(Boolean(result?.deferred));
  }

  async function revealRecoveryBackup() {
    await ipc()?.updater.revealRecoveryBackup();
  }

  async function retrySafetyAction() {
    const api = ipc();
    if (!api) return;
    if (state.code === "continuity-backup-failed") await api.updater.install();
    else await api.updater.check();
  }

  async function openOfficialInstaller() {
    await ipc()?.updater.openManualDownload();
  }

  const statusText = (() => {
    if (installDeferred) return t("settings.update.active_runs");
    if (laterChosen && state.status === "downloaded") return t("update.resume_deferred");
    if (state.code === "install-source-untrusted") return t(state.diagnostic?.category === "source-seal" ? "settings.update.source_files_changed" : "settings.update.repair_required");
    if (state.code === "install-not-applied") return t("settings.update.install_not_applied");
    if (state.code === "install-start-failed") return t("settings.update.install_start_failed");
    if (state.code === "continuity-backup-failed") return t("settings.update.safety_backup_failed");
    if (state.code === "legacy-cleanup-failed") return t("settings.update.cleanup_failed");
    if (state.code === "compatibility-metadata-missing") return t("settings.update.metadata_missing");
    if (state.code === "install-integrity-unverified") return t("settings.update.integrity_unverified");
    if (state.code === "minimum-app-version") return t("settings.update.too_old_to_auto_update");
    if (state.code === "minimum-schema-version") return t("settings.update.schema_incompatible");
    switch (state.status) {
      case "checking":
        return t("settings.update.checking");
      case "available":
        return t("settings.update.available", { version: state.version ?? "?" });
      case "downloading":
        return t("settings.update.downloading", {
          version: state.version ?? "?",
          pct: state.progress ?? 0,
        });
      case "downloaded":
        return t("settings.update.downloaded", { version: state.version ?? "?" });
      case "installing":
        return t("settings.update.installing", { version: state.version ?? "?" });
      case "updated":
        return t("settings.update.updated", { version: state.version ?? version ?? "?" });
      case "not-available":
        return t("settings.update.not_available");
      case "manual-required":
        return t("settings.update.manual_required");
      case "incompatible":
        return t("settings.update.incompatible");
      case "error":
        return t("settings.update.error", { message: state.error ?? "Unknown error" });
      default:
        return t("settings.update.idle");
    }
  })();

  return (
    <>
      <h2 style={{ fontFamily: "var(--font-head)", fontSize: 15, margin: "24px 0 12px" }}>
        {t("settings.update.title")}
      </h2>
      <div
        className="glass-strong"
        style={{
          padding: 14,
          borderRadius: "var(--radius-md)",
          display: "flex",
          alignItems: "flex-start",
          gap: 12,
        }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 11, color: "var(--muted-deep)", marginBottom: 4 }}>
            {t("settings.update.current")}
          </div>
          <div style={{ fontFamily: "var(--font-mono)", fontSize: 13, fontWeight: 700 }}>
            v{version || "?"}
          </div>
          {core && <CoreEngineLine core={core} onUpdated={refreshCore} />}
          <div role="status" aria-live="polite" style={{ fontSize: 12, color: "var(--muted-deep)", marginTop: 6, lineHeight: 1.55, whiteSpace: "normal", overflowWrap: "anywhere" }}>
            {statusText}
            {checkedAt !== null && (state.status === "not-available" || state.status === "idle")
              ? ` · ${t("settings.update.checked_at", { time: new Date(checkedAt).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }) })}`
              : ""}
          </div>
        </div>
        {resumeConfirm && (
          <UpdateResumeConfirm
            count={resumeConfirm.count}
            line={resumeConfirm.line}
            busy={resumeBusy}
            onInstall={() => void installAndResume()}
            onLater={() => void installLater()}
          />
        )}
        {state.status === "downloaded" ? (
          <button
            onClick={() => void install()}
            style={{
              padding: "8px 14px",
              borderRadius: "var(--radius-md)",
              background: "var(--paper)",
              color: "var(--ink)",
              fontWeight: 700,
              fontSize: 12,
              flexShrink: 0,
              maxWidth: 180,
              whiteSpace: "normal",
              lineHeight: 1.35,
              border: "1px solid var(--paper-edge)",
              boxShadow: "var(--neu-raised)",
            }}
          >
            {t("settings.update.install")}
          </button>
        ) : updaterCanUseOfficialInstaller(state) ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <button
            onClick={() => void (state.diagnostic?.category === "source-seal" && state.canRetry ? retrySafetyAction() : openOfficialInstaller())}
            style={{
              padding: "8px 14px",
              borderRadius: "var(--radius-md)",
              background: "var(--paper)",
              color: "var(--ink)",
              fontWeight: 700,
              fontSize: 12,
              flexShrink: 0,
              maxWidth: 180,
              whiteSpace: "normal",
              lineHeight: 1.35,
              border: "1px solid var(--paper-edge)",
              boxShadow: "var(--neu-raised)",
            }}
          >
            {state.diagnostic?.category === "source-seal" && state.canRetry ? t("update.retry") : t("settings.update.open_download")}
          </button>
          {state.diagnostic?.category === "source-seal" && state.canRetry && <button type="button" onClick={() => void openOfficialInstaller()}>{t("settings.update.open_download")}</button>}
          </div>
        ) : (state.status === "manual-required" || state.status === "incompatible") && state.canRetry ? (
          <button
            onClick={() => void retrySafetyAction()}
            style={{
              padding: "8px 14px",
              borderRadius: "var(--radius-md)",
              background: "var(--paper)",
              color: "var(--ink)",
              fontWeight: 700,
              fontSize: 12,
              flexShrink: 0,
              maxWidth: 180,
              whiteSpace: "normal",
              lineHeight: 1.35,
              border: "1px solid var(--paper-edge)",
              boxShadow: "var(--neu-raised)",
            }}
          >
            {t("settings.update.retry")}
          </button>
        ) : state.status === "manual-required" || state.status === "incompatible" ? null
        : (
          <button
            onClick={() => void check()}
            disabled={checking || state.status === "installing"}
            style={{
              padding: "8px 14px",
              borderRadius: "var(--radius-md)",
              background: checking ? "var(--paper-2)" : "var(--paper)",
              color: checking ? "var(--muted-deep)" : "var(--ink)",
              fontWeight: 700,
              fontSize: 12,
              border: "1px solid var(--paper-edge)",
              boxShadow: checking ? "none" : "var(--neu-raised)",
            }}
          >
            {state.status === "installing"
              ? t("settings.update.installing", { version: state.version ?? "?" })
              : checking
                ? t("settings.update.checking")
                : t("settings.update.check")}
          </button>
        )}
      </div>
    </>
  );
}


// ── BYOK live model catalog + manual ID escape hatch ─────
// Model generations are provider-owned. Never pin versioned IDs in the UI.
/**
 * Gemini explicit cachedContents (docs/2026-10-13-native-harness/13 §7): off by default; the owner's switch and TTL.
 * Google bills cached tokens per hour of storage, so the switch says so in its tooltip; harness cache.settings.* is the
 * one path (receipted), the same one the SDK and app control use.
 */
function GeminiExplicitCacheControl() {
  const { locale } = useT();
  const ko = locale === "ko";
  const [setting, setSetting] = useState<{ enabled: boolean; ttlSeconds: number } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void ipc()?.harness?.call("cache.settings.get", {}).then((result) => {
      const gemini = (result?.data as { gemini?: { enabled: boolean; ttlSeconds: number } } | undefined)?.gemini;
      if (live && gemini) setSetting(gemini);
    }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  const save = async (next: { enabled?: boolean; ttlSeconds?: number }) => {
    setBusy(true);
    try {
      const result = await ipc()?.harness?.call("cache.settings.set", { provider: "gemini", ...next });
      const gemini = (result?.data as { gemini?: { enabled: boolean; ttlSeconds: number } } | undefined)?.gemini;
      if (gemini) setSetting(gemini);
    } finally { setBusy(false); }
  };
  if (!setting) return null;
  const hint = ko
    ? "고정 지시·도구를 Google에 캐시로 저장해 반복 입력 비용을 줄입니다. 저장 시간만큼 Google이 시간당 요금을 받습니다."
    : "Stores the fixed instructions and tools as a Google cache to cut repeated input cost. Google bills storage per hour.";
  return (
    <div data-gemini-explicit-cache="true" title={hint}
      style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10, padding: "8px 10px", borderRadius: "var(--radius-md)", border: "1px solid var(--paper-edge)" }}>
      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, fontWeight: 650, color: "var(--ink)", cursor: busy ? "default" : "pointer" }}>
        <input type="checkbox" checked={setting.enabled} disabled={busy} onChange={(event) => void save({ enabled: event.target.checked })} />
        {ko ? "명시 캐시" : "Explicit cache"}
      </label>
      <select value={setting.ttlSeconds} disabled={busy || !setting.enabled} aria-label="TTL"
        onChange={(event) => void save({ ttlSeconds: Number(event.target.value) })}
        style={{ fontSize: 12, padding: "4px 6px", borderRadius: "var(--radius-sm)", border: "1px solid var(--paper-edge)", background: "var(--paper)" }}>
        {[300, 600, 1800, 3600].map((sec) => <option key={sec} value={sec}>{sec < 3600 ? `${sec / 60}m` : "1h"}</option>)}
      </select>
    </div>
  );
}

/** The wire a BYOK backend speaks (harness byok.wire.*): Chat Completions by default, DeepSeek's stateless Responses on request. */
function ByokWireControl({ backend }: { backend: "deepseek" }) {
  const { locale } = useT();
  const [wire, setWire] = useState<"chat" | "responses" | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void ipc()?.harness?.call("byok.wire.get", {}).then((result) => {
      const value = (result?.data as { wires?: Record<string, "chat" | "responses"> } | undefined)?.wires?.[backend];
      if (live && value) setWire(value);
    }).catch(() => undefined);
    return () => { live = false; };
  }, [backend]);
  if (!wire) return null;
  const hint = locale === "ko"
    ? "Responses는 상태를 저장하지 않는 호환 API입니다. 대화·도구 기록은 계속 Agentlas가 관리합니다."
    : "Responses is a stateless compatibility API; Agentlas still keeps the conversation and tool history.";
  return (
    <div data-byok-wire={backend} title={hint}
      style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, padding: "8px 10px", borderRadius: "var(--radius-md)", border: "1px solid var(--paper-edge)" }}>
      <span style={{ fontSize: 12, fontWeight: 650, color: "var(--ink)" }}>API</span>
      <select value={wire} disabled={busy} aria-label="API"
        onChange={(event) => {
          const next = event.target.value === "responses" ? "responses" : "chat";
          setBusy(true);
          void ipc()?.harness?.call("byok.wire.set", { backend, wire: next }).then((result) => {
            const value = (result?.data as { wires?: Record<string, "chat" | "responses"> } | undefined)?.wires?.[backend];
            if (value) setWire(value);
          }).finally(() => setBusy(false));
        }}
        style={{ fontSize: 12, padding: "4px 6px", borderRadius: "var(--radius-sm)", border: "1px solid var(--paper-edge)", background: "var(--paper)" }}>
        <option value="chat">Chat Completions</option>
        <option value="responses">Responses</option>
      </select>
    </div>
  );
}

function ByokModelControls({
  backend,
  status,
  onActivate,
}: {
  backend: ByokBackend;
  status?: RuntimeStatus;
  onActivate: (backend: ByokBackend, model: string, longContext: boolean) => void | Promise<void>;
}) {
  const { t, locale } = useT();
  const [models, setModels] = useState<Array<{ id: string; label: string }>>([]);
  const [manualModel, setManualModel] = useState(status?.model ?? "");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const currentModel = status?.model ?? "";

  useEffect(() => {
    let live = true;
    const api = ipc();
    if (!api) {
      setLoading(false);
      return () => { live = false; };
    }
    setLoading(true);
    setLoadError(false);
    void api.runtime
      .listModels({ kind: "byok", backend, availableModels: status?.availableModels })
      .then((next) => {
        if (!live) return;
        const unique = new Map(next.map((model) => [model.id, model] as const));
        if (currentModel && !unique.has(currentModel)) {
          unique.set(currentModel, { id: currentModel, label: currentModel });
        }
        setModels([...unique.values()]);
      })
      .catch(() => {
        if (live) setLoadError(true);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => { live = false; };
  }, [backend, currentModel, status?.availableModels]);

  useEffect(() => {
    if (currentModel) setManualModel(currentModel);
  }, [currentModel]);

  const activateManual = () => {
    const model = manualModel.trim();
    if (model) void onActivate(backend, model, false);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 4 }}>
      <div style={{ fontSize: 11, color: "var(--muted-deep)" }}>{t("settings.byok.model_label")}</div>
      <div style={{ fontSize: 11, color: "var(--muted-deep)", lineHeight: 1.5 }}>
        {locale === "ko"
          ? "공급자의 실시간 모델 목록입니다. 새 모델은 앱 업데이트 없이 나타나며, 목록이 없으면 아래에 모델 ID를 직접 입력하세요."
          : "Live provider catalog. New models appear without an app update; enter a model ID below when a provider exposes no catalog."}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {models.map((m) => {
          const isCurrent = currentModel === m.id;
          return (
            <button
              key={m.id}
              onClick={() => void onActivate(backend, m.id, false)}
              style={{
                padding: "6px 12px",
                borderRadius: 999,
                fontSize: 12,
                fontFamily: "var(--font-mono)",
                fontWeight: isCurrent ? 700 : 500,
                background: isCurrent ? "var(--paper)" : "var(--paper-2)",
                color: isCurrent ? "var(--ink)" : "var(--ink-soft)",
                border: "1px solid var(--paper-edge)",
                boxShadow: isCurrent ? "var(--neu-raised)" : "none",
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              {m.label}
            </button>
          );
        })}
      </div>
      {loading && <div style={{ fontSize: 11, color: "var(--muted-deep)" }}>{locale === "ko" ? "모델 목록을 읽는 중…" : "Loading model catalog…"}</div>}
      {!loading && models.length === 0 && (
        <div style={{ fontSize: 11, color: loadError ? "var(--red-deep)" : "var(--muted-deep)" }}>
          {locale === "ko" ? "이 공급자는 모델 목록을 주지 않았습니다. 모델 ID를 직접 입력하세요." : "This provider did not return a model catalog. Enter a model ID manually."}
        </div>
      )}
      <div style={{ display: "flex", gap: 8 }}>
        <input
          value={manualModel}
          onChange={(event) => setManualModel(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              activateManual();
            }
          }}
          placeholder={locale === "ko" ? "모델 ID 직접 입력" : "Enter model ID"}
          style={{
            flex: 1,
            minWidth: 180,
            padding: "8px 10px",
            border: "1px solid var(--paper-edge)",
            borderRadius: "var(--radius-md)",
            background: "var(--paper-2)",
            color: "var(--ink)",
            fontFamily: "var(--font-mono)",
            fontSize: 12,
          }}
        />
        <button
          type="button"
          onClick={activateManual}
          disabled={!manualModel.trim()}
          style={{
            padding: "8px 12px",
            border: "1px solid var(--paper-edge)",
            borderRadius: "var(--radius-md)",
            background: "var(--paper)",
            color: "var(--ink)",
            fontSize: 12,
            fontWeight: 700,
            opacity: manualModel.trim() ? 1 : 0.5,
          }}
        >
          {locale === "ko" ? "이 모델 사용" : "Use model"}
        </button>
      </div>
    </div>
  );
}

// ── Desktop local-runtime lifetime ─────────────────────────
function LaunchdPanel() {
  const { t } = useT();
  return (
    <>
      <h2 style={{ fontFamily: "var(--font-head)", fontSize: 15, margin: "24px 0 12px" }}>
        {t("settings.launchd.title")}
      </h2>
      <div
        style={{
          padding: 14,
          border: "1px solid var(--paper-edge)",
          borderRadius: "var(--radius-md)",
          background: "var(--paper)",
          display: "flex",
          alignItems: "center",
          gap: 12,
        }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 12, color: "var(--muted-deep)", lineHeight: 1.55 }}>{t("settings.launchd.note")}</div>
        </div>
        <span style={{ fontSize: 11, fontWeight: 700, color: "var(--green-deep)", flexShrink: 0 }}>
          {t("settings.launchd.on")}
        </span>
      </div>
    </>
  );
}

// ── 터미널 프로필(사용자 편집형 CLI 러너) — Paseo식 "프로바이더" ──────────
// 하드코딩된 claude/codex/antigravity 외에, 사용자가 임의 CLI를 등록·편집한다.
// template의 {{{prompt}}}가 메시지로 치환돼 실행된다(예: `claude {{{prompt}}}`).
// ★런타임 dispatch(RuntimeKind 편입)는 후속 단계 — 이 패널은 저장/조회만 담당.
const TP_PRESETS: Array<{ name: string; template: string }> = [
  { name: "Claude Code", template: "claude {{{prompt}}}" },
  { name: "Codex", template: "codex {{{prompt}}}" },
  { name: "Antigravity", template: "agy --prompt {{{prompt}}}" },
];

// ACP(Agent Client Protocol) 프리셋 — 실행 명령은 agentclientprotocol/registry(2026-08-15) 실물 기준.
// 이 모드의 프로필은 저장 즉시 엔진 선택에 kind "acp"로 나타난다(PRD 2026-08-15 B-1).
/**
 * 접이식 연결 섹션 (오너 결정 2026-08-18).
 *
 * 연결 대상이 18개까지 늘면서 한 줄로 늘어놓는 방식은 "무엇을 골라야 하는가"에
 * 답하지 못했다. 두 섹션이 그 질문에 바로 답한다:
 *   · 구독 모델 — 이미 내고 있는 구독으로 추가 비용 없이 (기본 펼침)
 *   · API 모델 — 종량제 키로 (기본 접힘)
 * 구독을 먼저 펼치는 이유: 대부분의 사용자에게 돈이 덜 드는 길이고, 우리가 CLI를
 * 백그라운드로 띄우는 이유 자체가 그 구독 인증이기 때문이다.
 */
function ConnectSection({
  title,
  hint,
  count,
  defaultOpen,
  children,
}: {
  title: string;
  hint: string;
  count: number;
  defaultOpen: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section style={{ margin: "32px 0 0" }}>
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "10px 12px",
          border: "1px solid var(--paper-edge)",
          borderRadius: "var(--radius-md)",
          background: "var(--paper)",
          cursor: "pointer",
          textAlign: "left",
        }}
      >
        <span
          aria-hidden
          style={{
            display: "inline-block",
            transition: "transform 120ms ease",
            transform: open ? "rotate(90deg)" : "rotate(0deg)",
            fontSize: 11,
            color: "var(--muted-deep)",
          }}
        >
          ▶
        </span>
        <span style={{ fontFamily: "var(--font-head)", fontSize: 15, flex: 1, minWidth: 0 }}>{title}</span>
        <span style={{ fontSize: 11, color: "var(--muted-deep)" }}>{count}</span>
      </button>
      {open && (
        <div style={{ padding: "12px 0 0" }}>
          <p style={{ fontSize: 12, color: "var(--muted-deep)", margin: "0 0 12px", lineHeight: 1.6 }}>{hint}</p>
          {children}
        </div>
      )}
    </section>
  );
}

// 오너 결정(2026-08-18): 프리셋은 **자체 모델·구독을 가진 제공자**만 남긴다.
// 사용자의 API 키를 중개할 뿐인 껍데기 런타임(OpenCode·Goose·Kilo·Cline)은 우리가
// BYOK로 직접 부르는 것과 결과가 같아 고를 이유가 없고, 목록에 있으면 "무엇을 골라야
// 하나"만 흐린다. Copilot은 구독 섹션(CLI 설치 패널)으로 승격돼 여기서는 뺀다.
// 임의 ACP 에이전트를 붙이는 자리는 그대로 열려 있다 — 그건 사용자가 추가하는 것이다.
const TP_ACP_PRESETS: Array<{ name: string; command: string; args: string[] }> = [
  { name: "Qwen Code", command: "npx", args: ["-y", "@qwen-code/qwen-code@0.21.12", "--acp", "--experimental-skills"] },
  { name: "Gemini CLI (enterprise)", command: "gemini", args: ["--acp"] },
];

function splitArgs(text: string): string[] {
  return text.trim() ? text.trim().split(/\s+/) : [];
}

function TerminalProfilesPanel() {
  const { locale } = useT();
  const ko = locale === "ko";
  const [profiles, setProfiles] = useState<TerminalProfile[] | null>(null);
  const [load, setLoad] = useState<StoredListLoad>("loading");
  const [editing, setEditing] = useState<TerminalProfile | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    const api = ipc();
    if (!api) return;
    // A failed read is not an empty list: every change below saves the whole list, so it must start from what is stored.
    void api.config.getTerminalProfiles()
      .then((rows) => { setProfiles(rows); setLoad("ready"); })
      .catch(() => { setProfiles([]); setLoad("failed"); });
  }, []);

  const list = profiles ?? [];

  async function persist(next: TerminalProfile[]): Promise<boolean> {
    const api = ipc();
    if (!api || !wholeListWritable(load)) {
      setErr(ko ? "저장된 프로필을 읽지 못해 지금은 바꿀 수 없습니다. 설정을 다시 열어 주세요." : "The stored profiles could not be read, so they cannot be changed now. Reopen Settings.");
      return false;
    }
    // setter가 정제한 목록을 되돌려준다({{{prompt}}} 없는 항목은 서버가 제거) — 그걸 신뢰.
    const saved = await api.config.setTerminalProfiles(next);
    setProfiles(saved);
    return true;
  }

  function startAdd() {
    setErr("");
    setEditing({ id: `tp-${crypto.randomUUID()}`, name: "", template: "", enabled: true, mode: "acp", acp: { command: "", args: [] } });
  }
  async function saveEditing() {
    if (!editing) return;
    const name = editing.name.trim();
    const template = editing.template.trim();
    const isAcp = editing.mode === "acp";
    if (!name) { setErr(ko ? "이름을 입력하세요." : "Enter a name."); return; }
    if (isAcp) {
      if (!editing.acp?.command?.trim()) {
        setErr(ko ? "ACP 실행 명령을 입력하세요 (예: gemini)." : "Enter the ACP command (e.g. gemini).");
        return;
      }
    } else if (!template.includes("{{{prompt}}}")) {
      setErr(ko
        ? "명령 템플릿에 {{{prompt}}} 를 반드시 포함하세요 — 메시지가 들어갈 자리입니다."
        : "The command template must contain {{{prompt}}} — that is where the message goes.");
      return;
    }
    const cleaned: TerminalProfile = isAcp
      ? { ...editing, name, template, mode: "acp", acp: { command: editing.acp!.command.trim(), args: editing.acp?.args ?? [] } }
      : { ...editing, name, template, mode: "template" };
    const exists = list.some((p) => p.id === cleaned.id);
    const next = exists ? list.map((p) => (p.id === cleaned.id ? cleaned : p)) : [...list, cleaned];
    if (!(await persist(next))) return;
    setEditing(null);
    setErr("");
  }
  async function remove(id: string) { await persist(list.filter((p) => p.id !== id)); }
  async function toggle(id: string) {
    await persist(list.map((p) => (p.id === id ? { ...p, enabled: !p.enabled } : p)));
  }
  async function move(id: string, dir: -1 | 1) {
    const idx = list.findIndex((p) => p.id === id);
    const swap = idx + dir;
    if (idx < 0 || swap < 0 || swap >= list.length) return;
    const next = [...list];
    [next[idx], next[swap]] = [next[swap], next[idx]];
    await persist(next);
  }

  const chip = (bg: string, color: string): CSSProperties => ({
    fontSize: 11, fontWeight: 700, padding: "5px 10px", borderRadius: 8,
    border: "1px solid var(--paper-edge)", background: bg, color, cursor: "pointer", flexShrink: 0,
  });
  const inputStyle: CSSProperties = {
    width: "100%", boxSizing: "border-box", padding: "8px 10px", fontSize: 12.5,
    border: "1px solid var(--paper-edge)", borderRadius: 8, background: "var(--paper-2)", color: "var(--ink)",
  };

  return (
    <>
      <h2 style={{ fontFamily: "var(--font-head)", fontSize: 15, margin: "32px 0 12px" }}>
        {ko ? "터미널 프로필" : "Terminal profiles"}
      </h2>
      <p style={{ fontSize: 12, color: "var(--muted-deep)", margin: "0 0 8px", lineHeight: 1.55 }}>
        {ko
          ? "임의의 CLI를 러너 프로필로 등록합니다. 명령 템플릿의 {{{prompt}}} 자리에 메시지가 치환됩니다. 내장 엔진(Claude·Codex·Antigravity) 외에 원하는 도구를 자유롭게 정의하세요."
          : "Register any CLI as a runner profile. The message is substituted into the {{{prompt}}} slot of the command template. Define whatever tool you want beyond the built-in engines (Claude, Codex, Antigravity)."}
      </p>
      <p style={{ fontSize: 11, color: "var(--muted-deep)", margin: "0 0 12px", opacity: 0.85 }}>
        {ko
          ? "※ ACP 모드 프로필은 저장 즉시 엔진 선택에 나타나 실제 실행 러너가 됩니다(도구 호출·사고 신호 표준 표시). 명령 템플릿 모드는 아직 저장만 지원합니다."
          : "※ ACP-mode profiles become real execution runners as soon as they are saved (standard tool-call and thinking signals). Command-template mode is still save-only."}
      </p>

      {load === "failed" && (
        <p role="status" style={{ fontSize: 12, color: "var(--red-deep, var(--danger))", margin: "0 0 8px" }}>
          {ko ? "저장된 프로필을 읽지 못했습니다. 저장된 것은 그대로이며, 다시 읽을 때까지 바꿀 수 없습니다. 설정을 다시 열어 주세요." : "The stored profiles could not be read. They are unchanged, and cannot be edited until they are read. Reopen Settings."}
        </p>
      )}
      <div style={{ border: "1px solid var(--paper-edge)", borderRadius: "var(--radius-md)", background: "var(--paper)", overflow: "hidden" }}>
        {list.length === 0 && !editing && (
          <div style={{ padding: 16, fontSize: 12, color: "var(--muted-deep)", textAlign: "center" }}>
            {ko ? "등록된 프로필이 없습니다." : "No profiles yet."}
          </div>
        )}

        {list.map((p, i) => (
          <div key={p.id} style={{
            display: "flex", alignItems: "center", gap: 10, padding: "10px 12px",
            borderTop: i === 0 ? "none" : "1px solid var(--paper-edge)",
            opacity: p.enabled ? 1 : 0.5,
          }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
              <button type="button" aria-label="up" disabled={i === 0} onClick={() => void move(p.id, -1)}
                style={{ fontSize: 9, lineHeight: 1, padding: "1px 4px", border: "none", background: "none", color: i === 0 ? "var(--paper-edge)" : "var(--muted-deep)", cursor: i === 0 ? "default" : "pointer" }}>▲</button>
              <button type="button" aria-label="down" disabled={i === list.length - 1} onClick={() => void move(p.id, 1)}
                style={{ fontSize: 9, lineHeight: 1, padding: "1px 4px", border: "none", background: "none", color: i === list.length - 1 ? "var(--paper-edge)" : "var(--muted-deep)", cursor: i === list.length - 1 ? "default" : "pointer" }}>▼</button>
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: "var(--ink)" }}>{p.name}</div>
              <code style={{ fontSize: 11.5, color: "var(--muted-deep)", fontFamily: "var(--font-mono, monospace)", wordBreak: "break-all" }}>
                {p.mode === "acp" ? `ACP · ${[p.acp?.command ?? "", ...(p.acp?.args ?? [])].join(" ")}` : p.template}
              </code>
            </div>
            <button type="button" onClick={() => void toggle(p.id)}
              style={chip(p.enabled ? "var(--fill-1)" : "var(--paper-2)", p.enabled ? "var(--accent)" : "var(--muted-deep)")}>
              {p.enabled ? (ko ? "켜짐" : "On") : (ko ? "꺼짐" : "Off")}
            </button>
            <button type="button" onClick={() => { setErr(""); setEditing({ ...p }); }} style={chip("var(--paper-2)", "var(--ink)")}>
              {ko ? "편집" : "Edit"}
            </button>
            <button type="button" onClick={() => void remove(p.id)} style={chip("var(--paper-2)", "var(--red-deep, var(--danger))")}>
              {ko ? "삭제" : "Delete"}
            </button>
          </div>
        ))}

        {editing && (
          <div style={{ padding: 14, borderTop: list.length ? "1px solid var(--paper-edge)" : "none", background: "var(--paper-2)" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <label style={{ fontSize: 11, fontWeight: 700, color: "var(--muted-deep)" }}>
                {ko ? "이름" : "Name"}
                <input value={editing.name} placeholder={ko ? "예: 내 CLI" : "e.g. My CLI"}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  style={{ ...inputStyle, marginTop: 5 }} />
              </label>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: "var(--muted-deep)" }}>{ko ? "모드" : "Mode"}</span>
                <button type="button" onClick={() => setEditing({ ...editing, mode: "acp", acp: editing.acp ?? { command: "", args: [] } })}
                  style={chip(editing.mode === "acp" ? "var(--fill-1)" : "var(--paper)", editing.mode === "acp" ? "var(--accent)" : "var(--ink-soft)")}>
                  {ko ? "ACP 에이전트 (권장)" : "ACP agent (recommended)"}
                </button>
                <button type="button" onClick={() => setEditing({ ...editing, mode: "template" })}
                  style={chip(editing.mode !== "acp" ? "var(--fill-1)" : "var(--paper)", editing.mode !== "acp" ? "var(--accent)" : "var(--ink-soft)")}>
                  {ko ? "명령 템플릿" : "Command template"}
                </button>
              </div>
              {editing.mode === "acp" ? (
                <>
                  <label style={{ fontSize: 11, fontWeight: 700, color: "var(--muted-deep)" }}>
                    {ko ? "실행 명령" : "Command"}
                    <input value={editing.acp?.command ?? ""} placeholder="gemini" spellCheck={false}
                      onChange={(e) => setEditing({ ...editing, acp: { command: e.target.value, args: editing.acp?.args ?? [] } })}
                      style={{ ...inputStyle, marginTop: 5, fontFamily: "var(--font-mono, monospace)" }} />
                  </label>
                  <label style={{ fontSize: 11, fontWeight: 700, color: "var(--muted-deep)" }}>
                    {ko ? "인자 (공백 구분)" : "Arguments (space separated)"}
                    <input value={(editing.acp?.args ?? []).join(" ")} placeholder="acp" spellCheck={false}
                      onChange={(e) => setEditing({ ...editing, acp: { command: editing.acp?.command ?? "", args: splitArgs(e.target.value) } })}
                      style={{ ...inputStyle, marginTop: 5, fontFamily: "var(--font-mono, monospace)" }} />
                  </label>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                    <span style={{ fontSize: 11, color: "var(--muted-deep)" }}>{ko ? "예시:" : "Presets:"}</span>
                    {TP_ACP_PRESETS.map((preset) => (
                      <button key={preset.name} type="button"
                        onClick={() => setEditing({ ...editing, name: editing.name || preset.name, mode: "acp", acp: { command: preset.command, args: preset.args } })}
                        style={chip("var(--paper)", "var(--ink-soft)")}>{preset.name}</button>
                    ))}
                  </div>
                  <p style={{ fontSize: 11, color: "var(--muted-deep)", margin: 0, lineHeight: 1.5 }}>
                    {ko
                      ? "에이전트 자체 로그인 세션을 그대로 씁니다(키를 새로 받지 않음). 저장 후 엔진 선택 목록에 이 이름으로 나타나며, 모델 목록은 에이전트가 ACP로 직접 알려줍니다."
                      : "Uses the agent's own login session (no new keys). After saving it appears under this name in the engine picker; the model list comes from the agent over ACP."}
                  </p>
                </>
              ) : (
                <>
                  <label style={{ fontSize: 11, fontWeight: 700, color: "var(--muted-deep)" }}>
                    {ko ? "명령 템플릿" : "Command template"}
                    <input value={editing.template} placeholder="claude {{{prompt}}}" spellCheck={false}
                      onChange={(e) => setEditing({ ...editing, template: e.target.value })}
                      style={{ ...inputStyle, marginTop: 5, fontFamily: "var(--font-mono, monospace)" }} />
                  </label>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                    <span style={{ fontSize: 11, color: "var(--muted-deep)" }}>{ko ? "예시:" : "Presets:"}</span>
                    {TP_PRESETS.map((preset) => (
                      <button key={preset.name} type="button"
                        onClick={() => setEditing({ ...editing, name: editing.name || preset.name, template: preset.template })}
                        style={chip("var(--paper)", "var(--ink-soft)")}>{preset.name}</button>
                    ))}
                  </div>
                </>
              )}
              {err && <div style={{ fontSize: 11.5, color: "var(--red-deep, var(--danger))" }}>{err}</div>}
              <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                <button type="button" onClick={() => { setEditing(null); setErr(""); }} style={chip("var(--paper)", "var(--muted-deep)")}>
                  {ko ? "취소" : "Cancel"}
                </button>
                <button type="button" onClick={() => void saveEditing()}
                  style={{ ...chip("var(--accent)", "var(--white)"), padding: "6px 14px" }}>
                  {ko ? "저장" : "Save"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {!editing && (
        <button type="button" onClick={startAdd} disabled={!wholeListWritable(load)}
          style={{
            marginTop: 10, padding: "8px 14px", borderRadius: "var(--radius-md)", fontSize: 12, fontWeight: 700,
            border: "1px dashed var(--paper-edge)", background: "var(--paper)", color: "var(--ink)", cursor: "pointer",
          }}>
          + {ko ? "프로필 추가" : "Add profile"}
        </button>
      )}
    </>
  );
}

function UsageStatsToggle({ locale }: { locale: string }) {
  const [enabled, setEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void ipc()?.usageStats?.get?.().then((value) => setEnabled(value !== false)).catch(() => {});
  }, []);
  return (
    <div
      style={{
        padding: 14,
        margin: "24px 0 12px",
        border: "1px solid var(--paper-edge)",
        borderRadius: "var(--radius-md)",
        background: "var(--paper)",
      }}
    >
      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
        <input
          type="checkbox"
          checked={enabled}
          disabled={busy}
          onChange={(event) => {
            const next = event.target.checked;
            setBusy(true);
            setEnabled(next);
            void ipc()?.usageStats?.set?.(next)
              .then((saved) => setEnabled(saved !== false))
              .catch(() => setEnabled(!next))
              .finally(() => setBusy(false));
          }}
        />
        {locale === "ko" ? "사용 통계 보내기" : "Send usage statistics"}
      </label>
      <p style={{ fontSize: 12, color: "var(--muted-deep)", margin: "8px 0 0" }}>
        {locale === "ko"
          ? "어떤 메뉴를 열고 실행이 성공했는지만 익명으로 보냅니다. 대화·파일·경로·이메일은 보내지 않습니다."
          : "Sends only which menus you open and whether runs succeed, anonymously. Conversations, files, paths and emails are never sent."}
      </p>
    </div>
  );
}

function Banner() {
  const { t } = useT();
  return (
    <div
      className="glass-strong"
      style={{
        padding: "14px 16px",
        borderRadius: "var(--radius-md)",
        fontSize: 12,
        color: "var(--ink-soft)",
        lineHeight: 1.55,
        display: "flex",
        gap: 12,
        alignItems: "flex-start",
      }}
    >
      <span
        style={{
          width: 28,
          height: 28,
          flexShrink: 0,
          borderRadius: 8,
          background: "var(--fill-1)",
          color: "var(--accent)",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <IconLock size={14} />
      </span>
      <div>{t("settings.banner")}</div>
    </div>
  );
}

// ── CLI 설치 패널 (요청 ⑤) ────────────────────────────────
// 구독 모델 — 이미 내고 있는 구독으로 추가 비용 없이 쓰는 CLI 제공자.
// 판단 기준(오너 결정 2026-08-18): "그 CLI를 통해야만 얻는 것" = 구독 인증.
// 실행되는 런타임과 이 목록은 반드시 일치해야 한다 — 예전에는 grok·cursor가 실제로
// 실행되는데 이 패널에 없어서, 사용자가 설치·로그인할 방법이 화면에 없었다.
type CliKind = "claude-code" | "codex" | "antigravity" | "kimi" | "grok" | "cursor" | "github-copilot-cli";
/**
 * `setup`은 이 CLI를 실제로 쓸 수 있게 만드는 방법이다 — 버튼이 하는 일과 반드시 일치해야 한다.
 *  - install: 우리가 관리 npm으로 설치한다(설치 후 로그인 버튼)
 *  - login:   이미 배포된 앱이라 로그인만 연다(Antigravity)
 *  - manual:  우리가 대신 설치할 수 없다 — 정확한 명령을 보여주고 사용자가 실행한다
 *             (예전에는 이런 CLI가 목록에 아예 없어서, 실행은 되는데 화면에 길이 없었다)
 */
type CliSetup = "install" | "login" | "manual";
const CLI_DEFS: Array<{ kind: CliKind; name: string; sub: string; setup: CliSetup; manual?: ManualSetupRuntime }> = [
  { kind: "claude-code", name: "Claude Code", sub: "Claude Pro · Max", setup: "install" },
  { kind: "codex", name: "Codex", sub: "ChatGPT Plus · Pro", setup: "install" },
  { kind: "antigravity", name: "Antigravity", sub: "Google AI subscription", setup: "login" },
  { kind: "grok", name: "Grok", sub: "X Premium · xAI", setup: "install" },
  { kind: "kimi", name: "Kimi Code", sub: "Kimi Code membership", setup: "install" },
  // Cursor의 공식 배포는 OS별 설치 스크립트다. 우리가 대신 실행하지 않고 이 OS의 명령만 보여준다(shared/runtime-manual-setup.ts).
  { kind: "cursor", name: "Cursor", sub: "Cursor Pro", setup: "manual", manual: "cursor" },
  // Copilot CLI는 npx로 실행된다 — Node.js(npx)와 GitHub CLI 로그인이 필요하다. 이 OS의 설치·로그인 명령을 보여준다.
  { kind: "github-copilot-cli", name: "GitHub Copilot CLI", sub: "GitHub Copilot subscription", setup: "manual", manual: "github-copilot-cli" },
];

function CliInstallPanel({
  statuses,
  onChanged,
}: {
  statuses: RuntimeStatus[];
  onChanged: () => void | Promise<void>;
}) {
  // 오너 2026-09-29: 온보딩과 같은 한 벌 — 칩 하나 = 연결할 것 하나, 초록은 살아 있는 확인 뒤에만,
  // 작은 [연결] → 단계 팝업(확인·설치·로그인·확인·완료), 끝나면 알아서 닫힌다.
  const { t, locale } = useT();
  const ko = locale === "ko";
  const cc = useMemo(() => connectCopy(ko), [ko]);
  const auth = useRuntimeAuth();
  const [connectFor, setConnectFor] = useState<RuntimeChipSpec | null>(null);
  const [copilotNote, setCopilotNote] = useState<{ label: string; command: string; note: string | null } | null>(null);
  // The same rule as the Dashboard's Connections row (shared/runtime-connection.ts): the ACP seat has no sign-in probe, so its model listing is the evidence.
  const copilotState = engineConnection({ runtime: statuses.find((s) => s.kind === "acp" && s.acpAgentId === "github-copilot-cli"), hasProbe: false });
  const copilot = CLI_DEFS.find((def) => def.kind === "github-copilot-cli");
  const subOf = (kind: string, fallback: string) => CLI_DEFS.find((def) => def.kind === kind)?.sub ?? fallback;

  return (
    <>
      <ConnectSection
        title={t("settings.cli.subscription_title")}
        hint={t("settings.cli.note")}
        count={CLI_DEFS.length}
        defaultOpen
      >
        <ChipGrid label={t("settings.cli.subscription_title")}>
          {RUNTIME_CHIPS.map((spec) => (
            <RuntimeChip
              key={spec.kind}
              spec={{ ...spec, sub: subOf(spec.kind, spec.sub) }}
              probe={auth.probes[spec.kind]}
              loaded={auth.loaded}
              copy={cc}
              onConnect={setConnectFor}
            />
          ))}
          {copilot && (
            <ConnectChip
              logo="/brand/llm/githubcopilot.svg"
              name={copilot.name}
              sub={copilot.sub}
              ready={copilotState === "connected"}
              badge={copilotState === "connected" ? cc.installed
                : copilotState === "refused" ? (ko ? "계정 사용 권한 없음" : "Account not authorized")
                : copilotState === "signed-out" ? cc.signedOut
                : copilotState === "unverified" ? cc.unverified
                : cc.notInstalled}
              badgeTone={copilotState === "connected" ? "ok" : copilotState === "refused" || copilotState === "signed-out" ? "warn" : undefined}
              action={{ label: cc.connect, onClick: () => {
                if (!copilot.manual) return;
                const setup = manualSetupFor(copilot.manual, setupOsFromNavigator(typeof navigator === "undefined" ? undefined : navigator));
                setCopilotNote({ label: manualSetupShellLabel(setup, ko), command: manualSetupText(setup), note: setup.note ? (ko ? setup.note.ko : setup.note.en) : null });
              } }}
            />
          )}
        </ChipGrid>
        {copilotNote && (
          <div style={{ marginTop: 8, fontSize: 11.5, color: "var(--ink-soft)" }}>
            {copilotNote.label}
            <div style={{ fontFamily: "var(--font-mono)", whiteSpace: "pre-wrap" }}>{copilotNote.command}</div>
            {copilotNote.note && <div>{copilotNote.note}</div>}
          </div>
        )}
      </ConnectSection>
      {connectFor && (
        <RuntimeConnectPopup
          spec={{ ...connectFor, sub: subOf(connectFor.kind, connectFor.sub) }}
          copy={cc}
          onClose={() => { const kind = connectFor.kind; setConnectFor(null); void auth.refresh(kind); }}
          onDone={() => { const kind = connectFor.kind; setConnectFor(null); void auth.refresh(kind); void onChanged(); }}
        />
      )}
    </>
  );
}

const multimodalGroupStyle: CSSProperties = {
  padding: 12,
  border: "1px solid var(--paper-edge)",
  borderRadius: "var(--radius-md)",
  background: "var(--paper)",
};

const multimodalProviderStyle: CSSProperties = {
  textAlign: "left",
  padding: "8px 10px",
  border: "1px solid var(--paper-edge)",
  borderRadius: "var(--radius-sm)",
  background: "var(--paper-2)",
  display: "flex",
  alignItems: "center",
  flexWrap: "nowrap",
  gap: 8,
  minHeight: 38,
  overflow: "hidden",
  width: "100%",
};

const multimodalEnvRowStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: 8,
  padding: "5px 7px",
  borderRadius: "var(--radius-sm)",
  background: "var(--paper)",
  fontSize: 10.5,
};

const multimodalSecretRowStyle: CSSProperties = {
  display: "flex",
  gap: 8,
  marginTop: 10,
};

const multimodalSecretInputStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  padding: "8px 12px",
  border: "1px solid var(--paper-edge)",
  borderRadius: "var(--radius-md)",
  background: "var(--paper-2)",
  fontFamily: "var(--font-mono)",
  fontSize: 12,
};

const multimodalSecretButtonStyle: CSSProperties = {
  padding: "8px 14px",
  borderRadius: "var(--radius-md)",
  background: "var(--paper)",
  color: "var(--ink)",
  fontWeight: 700,
  fontSize: 12,
  border: "1px solid var(--paper-edge)",
  boxShadow: "var(--neu-raised)",
};

/**
 * 실행 완료 알람 — 소리·앱 흔들기 (오너 2026-09-07).
 *
 * 긴 실행은 몇 분에서 몇 시간이다. 그동안 다른 창을 보고 있으면 끝난 줄 모른다.
 * "지금 들어보기"를 둔 이유: 켜 놓고도 OS 알림 권한이 꺼져 있으면 아무 일도 안 일어나는데,
 * 그 사실을 다음 실행이 끝날 때까지 알 수 없다. 그 자리에서 확인하게 한다.
 */
function RunAlertsPanel({ locale }: { locale: string }) {
  const ko = locale === "ko";
  const [settings, setSettings] = useState<RunAlertSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    const api = ipc();
    if (!api?.runAlerts) return;
    void api.runAlerts.get().then(setSettings).catch(() => setSettings(null));
  }, []);
  const patch = async (next: Partial<RunAlertSettings>) => {
    const api = ipc();
    if (!api?.runAlerts || !settings) return;
    setBusy(true);
    // 화면을 먼저 바꾸지 않는다 — main 이 정규화한 값을 받아 그것만 그린다.
    // 그래야 화면의 스위치와 실제로 판단에 쓰이는 값이 갈리지 않는다.
    try {
      setSettings(await api.runAlerts.set(next));
      setNotice(null);
    } catch {
      setNotice(ko ? "설정을 저장하지 못했습니다. 화면은 이전 값을 유지합니다." : "The setting was not saved; this screen keeps the prior value.");
    } finally {
      setBusy(false);
    }
  };
  const row = (key: keyof RunAlertSettings, title: string, description: string) => (
    <label style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "8px 0", cursor: "pointer" }}>
      <input
        type="checkbox"
        checked={Boolean(settings?.[key])}
        disabled={!settings || busy}
        onChange={(event) => void patch({ [key]: event.target.checked } as Partial<RunAlertSettings>)}
        style={{ marginTop: 2 }}
      />
      <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
        <strong style={{ fontSize: 12.5, color: "var(--ink)" }}>{title}</strong>
        <small style={{ fontSize: 11, color: "var(--muted-deep)", lineHeight: 1.4 }}>{description}</small>
      </span>
    </label>
  );
  return (
    <>
      <h2 id="run-alerts" style={{ fontFamily: "var(--font-head)", fontSize: 15, margin: "32px 0 12px", scrollMarginTop: 24 }}>
        {ko ? "완료 알림" : "Completion alerts"}
      </h2>
      <p style={{ fontSize: 12, color: "var(--muted-deep)", margin: "0 0 12px" }}>
        {ko
          ? "작업이 끝나거나 실패하면 알려줍니다. 앱 흔들기는 맥에서는 Dock 아이콘이 튀고, 윈도우·리눅스에서는 작업표시줄 단추가 깜빡입니다."
          : "Tells you when a run finishes or fails. Shaking bounces the Dock icon on macOS and flashes the taskbar button on Windows and Linux."}
      </p>
      {!settings && (
        <p style={{ fontSize: 12, color: "var(--muted-deep)" }}>
          {ko ? "설정을 불러오는 중입니다." : "Loading settings."}
        </p>
      )}
      {settings && (
        <div style={{ display: "flex", flexDirection: "column", border: "1px solid var(--paper-edge)", borderRadius: 10, padding: "6px 12px" }}>
          {row("enabled", ko ? "완료 알림 사용" : "Enable completion alerts", ko ? "끄면 아래 항목과 무관하게 아무 알림도 나오지 않습니다." : "When off, nothing below applies.")}
          {row("notification", ko ? "알림 표시" : "Show a notification", ko ? "무엇이 끝났는지 제목과 함께 뜹니다. 누르면 앱이 열립니다." : "Shows what finished. Clicking opens the app.")}
          {row("sound", ko ? "소리" : "Sound", ko ? "알림에 OS 알림음을 넣습니다." : "Plays the OS notification sound with the alert.")}
          {row("bounce", ko ? "앱 흔들기" : "Shake the app", ko ? "맥: Dock 아이콘 튀기기 · 윈도우·리눅스: 작업표시줄 깜빡임." : "macOS: bounce the Dock icon · Windows and Linux: flash the taskbar button.")}
          {row("onlyWhenUnfocused", ko ? "다른 창을 보고 있을 때만" : "Only when the app is not focused", ko ? "이미 앱을 보고 있으면 알리지 않습니다." : "Stays quiet while you are already looking at the app.")}
          {row("alsoOnFailure", ko ? "실패했을 때도 알림" : "Alert on failure too", ko ? "실패·중단은 길이와 무관하게 알립니다." : "Failures and interruptions alert regardless of length.")}
          <label style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderTop: "1px solid var(--paper-edge)" }}>
            <span style={{ fontSize: 12.5, color: "var(--ink)", fontWeight: 700 }}>
              {ko ? "이보다 짧으면 알리지 않음" : "Stay quiet below"}
            </span>
            <input
              type="number"
              min={0}
              max={600}
              value={settings.minSeconds}
              disabled={busy}
              onChange={(event) => void patch({ minSeconds: Number(event.target.value) })}
              style={{ width: 72, padding: "4px 8px", border: "1px solid var(--paper-edge)", borderRadius: 6, background: "var(--paper-2)", color: "var(--ink)", fontSize: 12 }}
            />
            <small style={{ fontSize: 11, color: "var(--muted-deep)" }}>
              {ko ? "초 · 0이면 언제나 알립니다" : "seconds · 0 alerts every time"}
            </small>
          </label>
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderTop: "1px solid var(--paper-edge)" }}>
            <button
              type="button"
              disabled={busy}
              onClick={() => { void ipc()?.runAlerts?.preview().catch(() => null); }}
              style={{ border: "1px solid var(--paper-edge)", borderRadius: 8, background: "var(--paper-2)", color: "var(--ink)", padding: "6px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
            >
              {ko ? "지금 들어보기" : "Preview now"}
            </button>
            <small style={{ fontSize: 11, color: "var(--muted-deep)" }}>
              {ko ? "아무 일도 없으면 OS 알림 권한이 꺼져 있는 것입니다." : "If nothing happens, the OS notification permission is off."}
            </small>
          </div>
        </div>
      )}
      {notice && <p role="status" style={{ fontSize: 11.5, color: "var(--warn)", margin: "8px 0 0" }}>{notice}</p>}
    </>
  );
}
