"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { RuntimeBackend, RuntimeKind, RuntimeSelection, RuntimeStatus } from "@/lib/types";
import { API_GATEWAYS, isApiGatewayBackend } from "@shared/api-gateways";
import { claudeModelName, cliModelTagLabel, cliModels, runtimeUsesEngineModelSetting } from "@shared/models";
import { runtimeIdentityKey, sameRuntimeIdentity } from "@shared/runtime-selection";
import { llmLogoSrc } from "@/lib/llm-logo";
import { IconChevronDown } from "@/components/Icon";
import styles from "./RuntimeModelPicker.module.css";

export type RuntimeModelPickerOption = {
  key: string;
  model?: string;
  label: string;
  tag?: string;
  runtime: RuntimeStatus;
  /**
   * 모델을 비워 둔 선택(엔진 설정을 따름)을 가리키는 내부 항목. 목록에 행으로 보이지 않고,
   * 그 선택이 현재 값일 때 트리거 이름과 하이라이트가 실제로 돌 모델(resolvesTo)을 가리키게 한다.
   */
  isDefault?: boolean;
  /** isDefault 항목이 실제로 가리키는 모델 id — 목록의 같은 런타임 행 중 이 id 인 행이 하이라이트된다. */
  resolvesTo?: string;
  unavailable?: boolean;
  /**
   * 이 별칭이 실제로 어느 모델로 풀렸는지 — 실행이 알려준 값(우리가 적은 값이 아니다).
   * claude-code 는 모델 목록 명령이 없어 화면에 별칭 `opus` 만 보였다. 세대가 바뀌면
   * 다음 실행이 새 값으로 덮으므로 하드코딩과 달리 낡지 않는다.
   */
  resolvedId?: string;
};

const RUNTIME_LABEL: Record<string, string> = {
  "claude-code": "Claude Code",
  codex: "Codex",
  antigravity: "Antigravity",
  kimi: "Kimi Code",
  grok: "Grok",
  cursor: "Cursor Agent",
  byok: "BYOK API",
  ollama: "Ollama",
  lmstudio: "LM Studio",
  mlx: "MLX",
  "agentlas-local": "Agentlas Local · On-device",
  acp: "ACP",
  agentlas: "Agentlas",
};

const BACKEND_LABEL: Record<string, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google",
  ollama: "Ollama",
  lmstudio: "LM Studio",
  mlx: "MLX",
  "agentlas-local": "Agentlas Local · On-device",
  upstage: "Upstage",
  custom: "Custom",
  glm: "GLM",
  kimi: "Kimi",
  deepseek: "DeepSeek",
  minimax: "MiniMax",
  xai: "xAI",
  openrouter: "OpenRouter",
  cursor: "Cursor",
  agentlas: "Agentlas",
};

/**
 * Older saved selections may omit `backend`. Keep their provider identity
 * honest by deriving the stable built-in provider from the runtime kind; only
 * runtimes whose provider is genuinely user/configuration-defined stay custom.
 */
const DEFAULT_BACKEND_BY_KIND: Record<RuntimeKind, RuntimeBackend> = {
  "claude-code": "anthropic",
  codex: "openai",
  antigravity: "google",
  kimi: "kimi",
  grok: "custom",
  cursor: "cursor",
  byok: "custom",
  ollama: "ollama",
  lmstudio: "lmstudio",
  mlx: "mlx",
  "agentlas-local": "agentlas-local",
  acp: "custom",
  agentlas: "agentlas",
};

export function runtimeBackendForSelection(
  selection: Pick<RuntimeSelection, "kind" | "backend">,
): RuntimeBackend {
  return selection.backend ?? DEFAULT_BACKEND_BY_KIND[selection.kind];
}

export function runtimeProviderLabel(runtime: Pick<RuntimeStatus, "backend">): string {
  const { backend } = runtime;
  return isApiGatewayBackend(backend) ? API_GATEWAYS[backend].label : BACKEND_LABEL[backend] ?? backend;
}

export function runtimeEngineLabel(runtime: Pick<RuntimeStatus, "kind" | "backend" | "label">): string {
  if (runtime.kind === "byok") return `${runtimeProviderLabel(runtime)} API`;
  return runtime.label ?? RUNTIME_LABEL[runtime.kind] ?? runtime.kind;
}

function runtimeProviderEngineLabel(runtime: Pick<RuntimeStatus, "kind" | "backend" | "label">): string {
  const provider = runtimeProviderLabel(runtime);
  const engine = runtimeEngineLabel(runtime);
  const providerKey = provider.trim().toLocaleLowerCase();
  const engineKey = engine.trim().toLocaleLowerCase();
  if (providerKey === engineKey || engineKey.startsWith(`${providerKey} `)) return engine;
  return `${provider} · ${engine}`;
}

function optionId(prefix: string, index: number): string {
  return `${prefix}-option-${index}`;
}

function optionIsUnavailable(option: RuntimeModelPickerOption): boolean {
  return option.unavailable === true || option.runtime.credentialAccess?.status === "unavailable";
}

function optionModelLabel(option: RuntimeModelPickerOption, locale: "ko" | "en"): string {
  const label = option.label;
  if (option.runtime.credentialAccess?.status === "unavailable") {
    return `${label} · ${locale === "ko" ? "API 키 접근 불가" : "API key unavailable"}`;
  }
  if (option.isDefault) {
    const fallback = runtimeModelFallbackLabel(option.runtime.kind, locale, option.runtime);
    return fallback;
  }
  if (option.unavailable) return `${label} · ${locale === "ko" ? "연결 안 됨" : "unavailable"}`;
  return label;
}

/*
 * 모델을 비워 둔(엔진 설정을 따르는) 선택이 **실제로 돌 모델의 id**.
 * 명시한 모델이 있으면 그것, 없으면 CLI 가 자기 설정 파일에 적어 둔 모델(cliDefaultModel),
 * 그것도 없으면 마지막 실행이 알려준 모델(observedDefaultModel)을 목록 행에서 찾아 그 id 를 준다.
 * 모르면 undefined — 짐작해서 채우지 않는다. 런타임 마지막 선택(runtime.model)은 설정 파일과
 *
 */
export function runtimeEffectiveModelId(
  runtime: Pick<RuntimeStatus, "kind" | "model" | "cliDefaultModel" | "observedDefaultModel">,
  models: ReadonlyArray<{ id: string; resolvedId?: string }> = [],
): string | undefined {
  const explicit = runtime.model?.trim();
  if (explicit) return explicit;
  if (!runtimeUsesEngineModelSetting(runtime.kind)) return undefined;
  const configured = runtime.cliDefaultModel?.trim();
  if (configured) return configured;
  const observed = runtime.observedDefaultModel?.trim();
  if (!observed) return undefined;
  return models.find((model) => model.id === observed || model.resolvedId === observed)?.id ?? observed;
}

/*
 * 모델 이름을 비워 둔 선택이 화면에 보일 이름. "기본값" 같은 말은 쓰지 않는다 — 실제로 돌
 *
 * 실제 모델을 모르면 엔진 이름만 쓴다. 다른 런타임의 모델 이름으로 새지 않도록 반드시 그
 * 런타임(runtime)의 값만 본다.
 */
export function runtimeModelFallbackLabel(
  kind: RuntimeKind,
  locale: "ko" | "en",
  runtime?: Pick<RuntimeStatus, "cliDefaultModel" | "observedDefaultModel" | "modelLabels" | "label"> | null,
): string {
  if (!runtimeUsesEngineModelSetting(kind)) {
    return locale === "ko" ? "모델 미지정" : "Model not specified";
  }
  const configured = runtime?.cliDefaultModel
    ? (runtime.modelLabels?.[runtime.cliDefaultModel] ?? cliModels(kind).find((option) => option.id === runtime.cliDefaultModel)?.label ?? runtime.cliDefaultModel)
    : "";
  const observed = runtime?.observedDefaultModel ?? "";
  const model = configured || runtime?.modelLabels?.[observed] || observed;
  if (model) return model;
  return runtime?.label ?? RUNTIME_LABEL[kind] ?? kind;
}

/** 모델 칩·헤더에 쓰는 이름: 고른 모델 라벨 → 실제로 돌 모델 이름. 목록(models)에 있으면 그 라벨을 쓴다. */
export function runtimeModelDisplayLabel(
  runtime: Pick<RuntimeStatus, "kind" | "model" | "cliDefaultModel" | "observedDefaultModel" | "modelLabels" | "label">,
  locale: "ko" | "en",
  models: ReadonlyArray<{ id: string; label: string; resolvedId?: string }> = [],
): string {
  const id = runtimeEffectiveModelId(runtime, models);
  if (id) {
    const row = models.find((model) => model.id === id);
    if (row) return row.label;
    // The runtime's own names (Main read them from the CLI), then the name an exact Claude id carries in itself.
    const named = runtime.modelLabels?.[id] ?? claudeModelName(id);
    if (named) return named;
    if (runtime.model?.trim()) return runtime.model.trim();
    const configured = cliModels(runtime.kind).find((option) => option.id === id)?.label;
    if (configured) return configured;
  }
  return runtimeModelFallbackLabel(runtime.kind, locale, runtime);
}

export function RuntimeBrandIdentity({
  runtime,
  selection,
  locale,
}: {
  runtime: RuntimeStatus | null;
  selection: RuntimeSelection;
  locale: "ko" | "en";
}) {
  const backend = runtime?.backend ?? runtimeBackendForSelection(selection);
  const provider = runtime
    ? runtimeProviderLabel(runtime)
    : runtimeProviderLabel({ backend }) || (locale === "ko" ? "알 수 없음" : "Unknown provider");
  const engine = runtime
    ? runtimeEngineLabel(runtime)
    : RUNTIME_LABEL[selection.kind] ?? selection.kind;
  const source = runtime?.source ?? selection.source;
  const logo = llmLogoSrc({
    model: selection.model,
    backend,
    kind: runtime?.kind ?? selection.kind,
  });
  const label = `${provider} · ${engine}${source ? ` · ${source}` : ""}`;

  return (
    <span className="dashboard-runtime-identity" data-runtime-identity="true" aria-label={label}>
      <span className="dashboard-runtime-identity-mark" aria-hidden="true">
        {logo
          ? <img src={logo} alt="" />
          : <span>{provider.slice(0, 1).toUpperCase()}</span>}
      </span>
      <span className="dashboard-runtime-identity-copy">
        <strong>{provider}</strong>
        <small>{engine}{source ? ` · ${source}` : ""}</small>
        {runtime?.credentialAccess?.status === "unavailable" && (
          <small role="status">{locale === "ko"
            ? "저장된 API 키에 접근할 수 없어요 · 도움말 메뉴에서 다시 시도할 수 있어요."
            : "Saved API key unavailable · Retry access from the Help menu."}</small>
        )}
      </span>
    </span>
  );
}

export function RuntimeModelPicker({
  options,
  value,
  locale,
  disabled = false,
  ariaLabel,
  placeholder,
  dashboardLook = false,
  onSelect,
}: {
  options: RuntimeModelPickerOption[];
  value: string;
  locale: "ko" | "en";
  disabled?: boolean;
  ariaLabel: string;
  placeholder?: string;
  /** Dashboard picture: the same chevron icon as the effort box, and the engine name alone under the model (no provider). */
  dashboardLook?: boolean;
  onSelect: (option: RuntimeModelPickerOption) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const providerRef = useRef<HTMLSelectElement>(null);
  const optionRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [query, setQuery] = useState("");
  const [providerFilter, setProviderFilter] = useState("");
  /*
   * ★목록을 뷰포트에 고정한다 — 조상 상자가 잘라내지 못하게.
   *
   *
   * 목록은 `position: absolute` 였고 조상 `.dashboard-runtime-control` 에
   * `overflow: hidden` 이 걸려 있다(globals.css). absolute 는 z-index 와 무관하게
   * overflow 를 가진 조상에게 **잘린다.** 그리고 멀티모달은 역할 줄의 **마지막**이라
   * 목록이 아래로 열리며 정확히 그 경계를 넘는다 — 그래서 이 줄에서만 눈에 띈다.
   *
   * fixed 로 띄우고 좌표를 트리거의 실제 사각형에서 계산하면 조상이 무엇을 하든
   * 잘리지 않는다. 아래 공간이 모자라면 위로 뒤집는다(마지막 줄의 실제 상황).
   */
  const [popover, setPopover] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null);
  const positioned = popover !== null;
  const placePopover = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const gap = 6;
    const margin = 12;
    const preferredWidth = dashboardLook ? 510 : 410;
    const width = Math.min(Math.max(rect.width, preferredWidth), window.innerWidth - margin * 2);
    const below = window.innerHeight - rect.bottom - gap - margin;
    const above = rect.top - gap - margin;
    // 아래가 좁으면 위로 뒤집는다. 둘 다 좁으면 넓은 쪽에 붙이고 높이를 그만큼만 준다.
    const flip = below < 180 && above > below;
    const maxHeight = Math.max(0, Math.min(390, flip ? above : below));
    const left = Math.min(Math.max(margin, rect.left), Math.max(margin, window.innerWidth - width - margin));
    setPopover({
      top: flip ? Math.max(margin, rect.top - gap - maxHeight) : rect.bottom + gap,
      left,
      width,
      maxHeight,
    });
  }, [dashboardLook]);
  useLayoutEffect(() => {
    if (!open) { setPopover(null); return; }
    placePopover();
    // 스크롤·리사이즈로 트리거가 움직이면 목록도 따라간다. capture 로 어떤 조상이
    // 스크롤하든 받는다 — 안 그러면 목록만 제자리에 떠 있는다.
    const onMove = () => placePopover();
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [open, placePopover]);
  const instanceId = useId();
  const listId = `runtime-model-picker-${instanceId.replace(/:/g, "")}`;
  const dialogId = `${listId}-popup`;
  /*
   *
   * 다만 그 선택이 현재 값이면 트리거는 실제로 돌 모델 이름을 말하고, 목록에서는 같은 런타임의
   * 그 모델 행이 하이라이트된다. 고를 구체 모델 행이 하나도 없는 런타임만 그 항목을 행으로 남긴다.
   */
  const providers = useMemo(() => {
    const groups = new Map<RuntimeBackend, { backend: RuntimeBackend; label: string; entries: RuntimeModelPickerOption[] }>();
    const concreteRuntimes = new Set(options.filter((option) => !option.isDefault).map((option) => runtimeIdentityKey(option.runtime)));
    for (const option of options) {
      if (option.isDefault && concreteRuntimes.has(runtimeIdentityKey(option.runtime))) continue;
      const { backend } = option.runtime;
      const group = groups.get(backend) ?? { backend, label: runtimeProviderLabel(option.runtime), entries: [] };
      group.entries.push(option);
      groups.set(backend, group);
    }
    return [...groups.values()];
  }, [options]);
  const filteredGroups = useMemo(() => {
    const words = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
    const groups = [];
    let index = 0;
    for (const group of providers) {
      if (providerFilter && providerFilter !== group.backend) continue;
      const entries = group.entries.filter((option) => {
        if (!words.length) return true;
        const { runtime } = option;
        const searchable = [option.label, option.model, option.resolvedId, option.resolvesTo, group.label, runtimeEngineLabel(runtime), runtime.source,
          option.tag && cliModelTagLabel(option.tag, locale)].filter(Boolean).join(" ").toLocaleLowerCase();
        return words.every((word) => searchable.includes(word));
      });
      if (!entries.length) continue;
      groups.push({ ...group, entries, startIndex: index });
      index += entries.length;
    }
    return groups;
  }, [providers, providerFilter, query, locale]);
  const matchingOptions = useMemo(() => filteredGroups.flatMap((group) => group.entries), [filteredGroups]);
  const activeOption = Math.min(activeIndex, Math.max(0, matchingOptions.length - 1));
  const selected = useMemo(
    () => options.find((option) => option.key === value) ?? null,
    [options, value],
  );
  const isHighlighted = useCallback((option: RuntimeModelPickerOption): boolean => (
    option.key === value
    || (selected?.isDefault === true
      && selected.resolvesTo !== undefined
      && option.model === selected.resolvesTo
      && sameRuntimeIdentity(option.runtime, selected.runtime))
  ), [selected, value]);
  const selectedIndex = useMemo(
    () => providers.flatMap((provider) => provider.entries).findIndex(isHighlighted),
    [providers, isHighlighted],
  );
  const selectedProvider = selected ? runtimeProviderLabel(selected.runtime) : "";
  const identityWithModel = (option: RuntimeModelPickerOption, base: string): string => (
    // 별칭이 어느 세대로 풀렸는지 아는 경우에만 덧붙인다. 모르면 아무 말도 하지 않는다.
    option.resolvedId ? (base ? `${base} · ${option.resolvedId}` : option.resolvedId) : base
  );
  const selectedIdentity = selected
    ? identityWithModel(selected, runtimeProviderEngineLabel(selected.runtime))
    : "";
  const selectedLogo = selected
    ? llmLogoSrc({
        model: selected.model,
        backend: selected.runtime.backend,
        kind: selected.runtime.kind,
      })
    : null;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && event.target instanceof Node && !rootRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (positioned) searchRef.current?.focus({ preventScroll: true });
  }, [positioned]);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => optionRefs.current[activeOption]?.scrollIntoView({ block: "nearest" }));
    return () => window.cancelAnimationFrame(frame);
  }, [activeOption, matchingOptions, open]);

  const openPicker = () => {
    setQuery("");
    setProviderFilter("");
    setActiveIndex(Math.max(0, selectedIndex));
    setOpen(true);
  };

  const closeAndRestoreFocus = () => {
    setOpen(false);
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const selectOption = (option: RuntimeModelPickerOption) => {
    if (optionIsUnavailable(option)) return;
    onSelect(option);
    closeAndRestoreFocus();
  };

  const moveActive = (delta: number) => {
    if (!matchingOptions.length) return;
    setActiveIndex((activeOption + delta + matchingOptions.length) % matchingOptions.length);
  };

  // Keep text input focused while ArrowUp/Down moves through the model list.
  const onPickerKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (disabled || !providers.length || event.nativeEvent.isComposing) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (!open) {
      if (event.key !== "Enter" && event.key !== " " && event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      openPicker();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeAndRestoreFocus();
      return;
    }
    if (providerRef.current && event.target === providerRef.current) return;
    const typing = event.target === searchRef.current;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveActive(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveActive(-1);
    } else if (event.key === "Home" && !typing) {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === "End" && !typing) {
      event.preventDefault();
      setActiveIndex(Math.max(0, matchingOptions.length - 1));
    } else if (event.key === "Enter" || (event.key === " " && !typing)) {
      event.preventDefault();
      const option = matchingOptions[activeOption];
      if (option) selectOption(option);
    }
  };

  return (
    <div
      className="dashboard-runtime-model-picker"
      ref={rootRef}
      data-open={open ? "true" : "false"}
      onKeyDown={onPickerKeyDown}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="dashboard-runtime-model-picker-trigger"
        data-testid="runtime-model-picker"
        data-api-route={selected?.runtime.kind === "byok" || undefined}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        disabled={disabled || !providers.length}
        /*
         * ★좁은 창에서 모델 이름이 말줄임으로 잘리는데 **전문을 볼 곳이 없었다**
         *   (실측 2026-09-08, 1180px: "GPT-5.1 Codex" 가 62px 자리에 83px).
         *   그리고 고를 모델이 하나도 없어 회색일 때도 이유가 없었다.
         */
        title={open ? undefined : !providers.length
          ? (locale === "ko" ? "고를 수 있는 모델이 없어요. 설정에서 모델과 엔진을 먼저 연결해 주세요." : "No models to choose from. Connect a runtime in Settings first.")
          : selected
            ? `${optionModelLabel(selected, locale)} · ${selectedIdentity}`
            : undefined}
        onClick={() => {
          if (disabled || !providers.length) return;
          if (open) setOpen(false);
          else openPicker();
        }}
      >
        {selected ? (
          <>
            <span className="dashboard-runtime-model-picker-trigger-mark" aria-hidden="true">
              {selectedLogo
                ? <img src={selectedLogo} alt="" />
                : <span>{selectedProvider.slice(0, 1).toUpperCase()}</span>}
            </span>
            <span className="dashboard-runtime-model-picker-value">
              <strong>{optionModelLabel(selected, locale)}</strong>
              <small>{dashboardLook && selected ? runtimeEngineLabel(selected.runtime) : selectedIdentity}</small>
            </span>
          </>
        ) : (
          <span className="dashboard-runtime-model-picker-value">
            {placeholder ?? (locale === "ko" ? "사용 가능한 모델 없음" : "No models available")}
          </span>
        )}
        <span className="dashboard-runtime-model-picker-chevron" aria-hidden="true">{dashboardLook ? <IconChevronDown size={15} /> : "⌄"}</span>
      </button>
      {open && (
        <div
          id={dialogId}
          role="dialog"
          aria-label={ariaLabel}
          className={`dashboard-runtime-model-picker-popover ${styles.popup}`}
          style={popover
            ? { position: "fixed", top: popover.top, left: popover.left, width: popover.width, maxHeight: popover.maxHeight }
            : { visibility: "hidden" }}
        >
          <div className={styles.filters}>
            <input
              ref={searchRef}
              type="search"
              role="combobox"
              aria-label={locale === "ko" ? "모델 검색" : "Search models"}
              aria-autocomplete="list"
              aria-expanded="true"
              aria-controls={listId}
              aria-activedescendant={matchingOptions.length ? optionId(listId, activeOption) : undefined}
              placeholder={locale === "ko" ? "모델 이름 또는 ID 검색" : "Search model name or ID"}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              value={query}
              onChange={(event) => { setQuery(event.currentTarget.value); setActiveIndex(0); }}
            />
            {providers.length > 1 && (
              <select ref={providerRef} aria-label={locale === "ko" ? "모델 공급자" : "Model provider"} value={providerFilter}
                onChange={(event) => { setProviderFilter(event.currentTarget.value); setActiveIndex(0); }}>
                <option value="">{locale === "ko" ? "모든 공급자" : "All providers"}</option>
                {providers.map(({ backend, label }) => <option key={backend} value={backend}>{label}</option>)}
              </select>
            )}
          </div>
          {!matchingOptions.length && <div className={styles.empty} role="status">
            {locale === "ko" ? "조건에 맞는 모델이 없어요." : "No matching models."}
          </div>}
          <div
            id={listId}
            role="listbox"
            aria-label={ariaLabel}
            className={`dashboard-runtime-model-picker-list ${styles.list}`}
          >
            {filteredGroups.map((group) => (
              <div key={group.backend} role="group" aria-label={group.label} className={styles.group}>
                <div className={styles.groupLabel} aria-hidden="true">{group.label}</div>
                {group.entries.map((option, offset) => {
                  const index = group.startIndex + offset;
                  const name = optionModelLabel(option, locale);
                  const identity = identityWithModel(option, runtimeProviderEngineLabel(option.runtime));
                  const unavailable = optionIsUnavailable(option);
                  const highlighted = isHighlighted(option);
                  const logo = llmLogoSrc({ model: option.model, backend: option.runtime.backend, kind: option.runtime.kind });
                  return (
                    <div
                      key={option.key}
                      ref={(element) => { optionRefs.current[index] = element; }}
                      id={optionId(listId, index)}
                      role="option"
                      aria-selected={highlighted}
                      aria-disabled={unavailable || undefined}
                      data-unavailable={unavailable}
                      data-active={activeOption === index}
                      className={`dashboard-runtime-model-picker-option ${styles.option}`}
                      title={`${name} · ${identity}`}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => selectOption(option)}
                    >
                      <span className="dashboard-runtime-model-picker-option-mark" aria-hidden="true">
                        {logo ? <img src={logo} alt="" /> : <span>{group.label.slice(0, 1).toUpperCase()}</span>}
                      </span>
                      <span className={`dashboard-runtime-model-picker-option-copy ${styles.optionCopy}`}>
                        <strong>{name}</strong>
                        <small>{identity}</small>
                        {option.tag && <em>{cliModelTagLabel(option.tag, locale)}</em>}
                      </span>
                      {highlighted && <span className="dashboard-runtime-model-picker-check" aria-hidden="true">✓</span>}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
