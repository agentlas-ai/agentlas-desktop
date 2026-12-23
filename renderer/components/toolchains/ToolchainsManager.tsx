"use client";
import { useVisibleInterval } from "@/lib/useVisibleInterval";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ToolchainsApi } from "@shared/toolchain";
import { isFinanceSourceCapability } from "@shared/finance-source-contract";
import { requiredExecutionPermission } from "@shared/graph-node-protocol";
import { useDismissibleLayer } from "@/lib/use-dismissible-layer";
import { navigate } from "@/lib/navigation";
import { IconClose, IconPlus, IconRefresh, IconToolchain } from "@/components/Icon";
import styles from "./ToolchainsManager.module.css";

type Asset = Awaited<ReturnType<ToolchainsApi["listAssets"]>>[number];
const pretty = (value: unknown) => JSON.stringify(value, null, 2);

export function ToolchainsManager({ api, locale, focusAssetId = null, focusVersionNumber = null }: { api: ToolchainsApi | null | undefined; locale: string; focusAssetId?: string | null; focusVersionNumber?: number | null }) {
  const ko = locale === "ko";
  const say = (kr: string, en: string) => ko ? kr : en;
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [lane, setLane] = useState("all");
  const [openId, setOpenId] = useState<string | null>(focusAssetId);
  const [allowEffectfulValidation, setAllowEffectfulValidation] = useState(false);
  const [versionNumber, setVersionNumber] = useState<number | null>(focusVersionNumber);
  const [form, setForm] = useState<string | null>(null);
  const [generation, setGeneration] = useState<Awaited<ReturnType<ToolchainsApi["generateAsset"]>> | null>(null);
  const [revisionOf, setRevisionOf] = useState<string | null>(null);
  const [args, setArgs] = useState("{}");
  const [runs, setRuns] = useState<unknown[]>([]);
  const [result, setResult] = useState<unknown>(null);
  const load = useCallback(async () => {
    if (!api) return;
    try { setAssets(await api.listAssets()); setLoaded(true); }
    catch (cause) { setError(String(cause instanceof Error ? cause.message : cause)); }
  }, [api]);
  useVisibleInterval(load, 60_000, { initial: load });
  useEffect(() => { if (focusAssetId) { setOpenId(focusAssetId); setVersionNumber(focusVersionNumber); } }, [focusAssetId, focusVersionNumber]);
  const open = assets.find((asset) => asset.id === openId);
  const detailRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  useDismissibleLayer({ open: Boolean(open) || form !== null, roots: [detailRef, editorRef], onDismiss: () => { if (form !== null) setForm(null); else setOpenId(null); } });
  const version = versionNumber !== null ? open?.versions.find((item) => item.version === versionNumber) : open?.versions.find((item) => item.version === open.stableVersion) ?? open?.versions.at(-1);
  useEffect(() => { setAllowEffectfulValidation(false); }, [openId, versionNumber]);
  const effectful = Boolean(version && requiredExecutionPermission(version.implementation.snapshot.graph) === "write");
  useEffect(() => { setRuns([]); setResult(null); if (openId && api) void api.assetRuns(openId).then(setRuns).catch((cause) => setError(String(cause))); }, [openId, api]);
  const act = async (action: () => Promise<unknown>) => {
    setBusy(true); setError("");
    try { await action(); await load(); }
    catch (cause) { setError(String(cause instanceof Error ? cause.message : cause)); }
    finally { setBusy(false); }
  };
  const edit = (asset?: Asset) => {
    setError("");
    setGeneration(null);
    setRevisionOf(asset?.id ?? null);
    setForm("");
  };
  const generate = async () => {
    if (!api || form === null || !form.trim()) return;
    await act(async () => {
      const generated = await api.generateAsset({ request: form.trim(), requestId: crypto.randomUUID(), ...(revisionOf ? { toolchainId: revisionOf } : {}), ...(revisionOf && isFinanceSourceCapability(assets.find(asset => asset.id === revisionOf)?.capabilityKey) ? { purpose: "finance-source" as const } : {}) });
      setGeneration(generated);
      setOpenId(generated.asset.id);
      setVersionNumber(generated.version);
      const release = generated.asset.versions.find((item) => item.version === generated.version);
      setArgs(pretty(release?.contract.examples[0]?.input ?? {}));
      setForm(null);
    });
  };
  /** One short word under the name: what it is now. The id stays in the tooltip and the sheet; a code and three words did not fit a tile and ran over the next one. */
  const tileState = (asset: (typeof assets)[number]): { label: string; tone?: "ok" | "warn" } =>
    asset.health?.state === "pulled_back" ? { label: say("수리 중", "Under repair"), tone: "warn" }
      : asset.health?.state === "degraded" ? { label: say("오류 잦음", "Failing often"), tone: "warn" }
        : asset.status === "withdrawn" ? { label: say("철회됨", "Withdrawn") }
          : asset.stableVersion ? { label: `v${asset.stableVersion}`, tone: "ok" }
            : asset.status === "draft" ? { label: say("초안", "Draft") } : { label: say("미검증", "Unverified") };
  const visible = assets.filter((asset) => (lane === "all" || asset.status === lane) && `${asset.name} ${asset.versions.at(-1)?.contract.description ?? ""}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  if (!api) return <p className={styles.notice}>{say("이 화면에서는 툴체인을 불러올 수 없습니다.", "Toolchains are unavailable here.")}</p>;
  return <section className={styles.root} data-toolchains-manager="true">
    <header className={styles.header}><h2>{say("툴체인", "Toolchains")}</h2><input className={styles.search} aria-label={say("툴체인 검색", "Search toolchains")} placeholder={say("이름·용도로 찾기", "Find by name or purpose")} value={query} onChange={(event) => setQuery(event.target.value)} /><button className={styles.refresh} aria-label={say("새로고침", "Refresh")} onClick={() => void load()}><IconRefresh size={16}/></button><button className={styles.create} disabled={busy} onClick={() => edit()}><IconPlus size={14}/>{say("새 툴체인", "New toolchain")}</button></header>
    <p className={styles.intro}>{say("툴체인은 손으로 다루던 앱·웹 페이지 작업을 MCP 도구로 굳힌 것입니다. 에이전트는 검증된 버전을 도구로 바로 부르고, 앱이나 페이지가 바뀌어 실패가 잦아지면 툴체인을 고칩니다.", "A Toolchain turns app or web-page work that was done by hand into an MCP tool. Agents call its verified version directly as a tool, and when the app or page changes and calls keep failing, the Toolchain is repaired.")}</p>
    <div className={styles.lanes}>{["all", "callable", "draft", "withdrawn"].map((key) => <button key={key} data-active={lane === key} onClick={() => setLane(key)}>{({ all: say("전체", "All"), callable: say("호출 가능", "Callable"), draft: say("초안", "Draft"), withdrawn: say("호출 중단", "Withdrawn") })[key]}</button>)}</div>
    {error && <p className={styles.error} role="alert">{error}</p>}
    {!loaded ? <p className={styles.notice}>{say("불러오는 중…", "Loading…")}</p> : visible.length === 0 ? <p className={styles.notice}>{say("등록된 툴체인이 없습니다. 반복해서 사용할 기능을 AI에 요청하세요.", "No registered toolchains. Ask AI for a capability you can use repeatedly.")}</p> : <div className={styles.grid}>{visible.map((asset) => <button key={asset.id} className={styles.tile} data-toolchain-entry={asset.id} onClick={() => { setOpenId(asset.id); setVersionNumber(null); }}><span className={styles.assetIcon}><IconToolchain size={30}/></span><span className={styles.tileName}>{asset.name}</span><span className={styles.pill} data-tone={tileState(asset).tone} title={asset.id}>{tileState(asset).label}</span></button>)}</div>}
    {open && !version && <p className={styles.error} role="status">{say("요청한 버전을 찾지 못했습니다.", "The requested version could not be found.")} <button onClick={() => setVersionNumber(null)}>{say("현재 버전 보기", "View current version")}</button></p>}
    {open && version && form === null && <div className={styles.backdrop} onClick={() => setOpenId(null)}><div ref={detailRef} className={styles.sheet} role="dialog" aria-modal="true" aria-label={open.name} onClick={(event) => event.stopPropagation()}><button className={styles.close} aria-label={say("닫기", "Close")} onClick={() => setOpenId(null)}><IconClose size={14}/></button><h3 className={styles.popupTitle}><span><IconToolchain size={21}/></span>{open.name}</h3>{error && <p className={styles.error} role="alert">{error}</p>}<details className={styles.description}><summary>{say("기능 설명", "Capability details")}</summary><p className={styles.intro}>{version.contract.description}</p></details><code>{open.id}</code>{generation?.asset.id === open.id && <p className={styles.notice} role="status">{({ reuse: say("기존 기능 재사용", "Existing capability reused"), new_version: say("같은 항목에 새 버전 생성", "New version in the same catalog item"), new_asset: say("새 기능 생성", "New capability created") })[generation.decision]} · v{generation.version}<br/>{generation.rationale}</p>}{effectful && <label className={styles.effectConsent}><input type="checkbox" checked={allowEffectfulValidation} onChange={(event) => setAllowEffectfulValidation(event.target.checked)}/><span>{say("예시 입력을 검토했습니다. 검증 예시는 실제로 실행되며 파일 작성·업로드·전송을 할 수 있습니다.", "I reviewed the example inputs. Validation executes them and may write files, upload or send.")}</span></label>}<div className={styles.sheetActions}><button disabled={busy || open.status === "withdrawn"} onClick={() => edit(open)}>{say("AI로 기능 개선", "Improve capability with AI")}</button><button disabled={busy || open.status === "withdrawn" || (effectful && !allowEffectfulValidation)} onClick={() => void act(() => api.publishVersion({ id: open.id, version: version.version, allowEffectfulValidation }))}>{say("예시 실행·검증 후 호출 등록", "Validate examples & make callable")}</button>{open.status !== "withdrawn" && <button disabled={busy} onClick={() => void act(() => api.withdrawAsset(open.id))}>{say("호출 중단", "Withdraw")}</button>}</div><p className={styles.intro}>{say("호출을 중단해도 이 도구를 만든 원래 자동화는 바뀌지 않습니다.", "Withdrawing does not change the automation it was made from.")}</p><label className={styles.field}>{say("버전 (저장된 버전은 변경되지 않습니다)", "Version (saved versions are immutable)")}<select value={version.version} onChange={(event) => setVersionNumber(Number(event.target.value))}>{open.versions.map((item) => <option key={item.version} value={item.version}>v{item.version}{item.version === open.stableVersion ? " · stable" : ""}</option>)}</select></label><details className={styles.description}><summary>{say("입력별 동작", "Behavior by input")}</summary><p>{version.contract.variationStatement}</p></details><p className={version.validation.state === "failed" ? styles.error : styles.intro} role="status">{say("검증 상태", "Validation")}: {version.validation.state}{version.validation.problems.length > 0 ? ` · ${version.validation.problems.join("; ")}` : ""}</p><details><summary>{say("입력·출력·예시·검증 보기", "Inputs, outputs, examples & validation")}</summary><pre className={styles.json}>{pretty({ inputSchema: version.contract.inputSchema, outputSchema: version.contract.outputSchema, examples: version.contract.examples, validation: version.validation })}</pre></details><label className={styles.field}>{say("호출 입력 JSON", "Call input JSON")}<textarea value={args} onChange={(event) => setArgs(event.target.value)}/></label><div className={styles.sheetActions}><button disabled={busy || open.status !== "callable" || version.validation.state !== "passed"} onClick={() => void act(async () => { const receipt = await api.runAsset({ id: open.id, version: version.version, input: JSON.parse(args), requestId: crypto.randomUUID() }); setResult(receipt); setRuns(await api.assetRuns(open.id)); })}>{busy ? say("처리 중…", "Working…") : say("이 버전 호출", "Call this version")}</button><button onClick={() => navigate(`/automation/flow?id=${encodeURIComponent(version.implementation.automationId)}`)}>{say("구현 단계 보기", "View implementation steps")}</button></div>{result != null && <pre className={styles.json} role="status">{pretty(result)}</pre>}<details><summary>{say("호출 이력", "Call history")} ({runs.length})</summary><pre className={styles.json}>{pretty(runs)}</pre></details></div></div>}
    {form !== null && <div className={styles.backdrop} onClick={() => { if (!busy) setForm(null); }}><div ref={editorRef} className={`${styles.sheet} ${styles.editor}`} role="dialog" aria-modal="true" aria-label={say("AI 툴체인 생성", "Generate toolchain with AI")} onClick={(event) => event.stopPropagation()}><button className={styles.close} disabled={busy} aria-label={say("닫기", "Close")} onClick={() => setForm(null)}><IconClose size={14}/></button><h3 className={styles.popupTitle}><span><IconToolchain size={21}/></span>{revisionOf ? say("AI로 기능 개선", "Improve capability with AI") : say("AI로 재사용 기능 만들기", "Create a reusable capability with AI")}</h3><details className={styles.description}><summary>{say("생성 안내", "Generation details")}</summary><p className={styles.intro}>{revisionOf ? say("이 기능에서 바꾸거나 확장할 내용을 알려 주세요. 개선 버전은 같은 항목에 저장되고 기존 버전은 유지됩니다.", "Describe what to change or extend. An improved version stays in this catalog item and preserves existing versions.") : say("손으로 반복하던 앱·웹 페이지 작업과 매번 달라지는 입력을 설명해 주세요. AI가 MCP 도구의 입력·출력 계약과 검증 예시를 설계하고, 같은 도구가 있으면 재사용합니다.", "Describe the app or web-page work you keep doing by hand and the inputs that vary. AI designs the MCP tool's input/output contract and validation examples, and reuses an existing tool when it fits.")}</p></details><label className={styles.field}>{say("어떤 기능이 필요한가요?", "What capability do you need?")}<textarea data-toolchain-generation-request rows={7} disabled={busy} value={form} placeholder={say("예: 데스크탑 블렌더에서 받은 스크립트를 실행하고 렌더 결과를 저장하는 도구. 스크립트와 저장 경로는 매번 달라집니다.", "Example: run a given script in the desktop Blender app and save the render. The script and output path vary each time.")} onChange={(event) => setForm(event.target.value)}/></label><p className={styles.intro}>{say("생성 후 계약과 예시를 검토하고 실제 예시 실행으로 검증하세요. 기존 그래프를 툴체인으로 바꾸지 않습니다.", "Review the generated contract and examples, then validate with real example executions. Existing graphs are not turned into Toolchains.")}</p><div className={styles.sheetActions}><button disabled={busy || !form.trim()} data-primary="true" onClick={() => void generate()}>{busy ? say("AI가 기능을 설계하는 중…", "AI is designing the capability…") : say("AI로 기능 생성", "Generate capability with AI")}</button><button disabled={busy} onClick={() => setForm(null)}>{say("취소", "Cancel")}</button></div>{error && <p className={styles.error} role="alert">{error}</p>}</div></div>}

  </section>;
}
