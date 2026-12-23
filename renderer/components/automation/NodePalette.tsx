// 노드 팔레트(설계 §4, P1) — 우측 드로어. 4섹션(흐름 제어 / 도구 / 트리거 / 액션)에 더해
// 에이전트·회사 섹션. 소스는 MCP_TOOL_CATALOG + listInstalledAgents/listFirms +
// surface action enum. 항목을 클릭하면 부모가 캔버스에 노드를 추가한다(결정적 배치).
"use client";
import { useEffect, useMemo, useState } from "react";
import { ipc } from "@/lib/ipc";
import { useT, pickLocalized } from "@/lib/i18n";
import { visibleAgents } from "@/lib/agent-visibility";
import type {
  WorkflowNode,
  WorkflowNodeType,
  InstalledAgent,
  InstalledFirm,
  McpToolCatalogEntry,
  MarketplaceListing,
} from "@/lib/types";
import {
  IconBolt,
  IconClose,
  IconBuilding,
  IconWand,
  IconRoute,
  IconLayers,
  IconArrowUp,
  IconSparkles,
  IconCode,
} from "@/components/Icon";
import { navigate } from "@/lib/navigation";
import { stepTypeHint, stepTypeWords } from "./step-words";
import { requiredExecutionPermission } from "@shared/graph-node-protocol";
import { GRAPH_BLOCK_UI } from "@shared/graph-vocabulary.generated";

/** 팔레트가 부모에 넘기는 노드 시드(부모가 id/position을 채워 그래프에 삽입). */
export type PaletteNodeSeed = Omit<WorkflowNode, "id" | "position">;

// ★흐름 섹션은 설계서(blocks.json → GRAPH_BLOCK_UI)에서 파생된다 — 손으로 쓴 두 번째
//   목록 금지. "출력 블록이 커널·설계서·캔버스엔 있는데 팔레트에만 빠져 놓을 수 없던"
//   사고(실측 2회: output, action)가 이 목록이 손으로 관리되던 병의 증상이었다.
//   아이콘·문구는 코드에 남는다(JSX·i18n은 JSON에 못 산다) — 대신 누락은 게이트가 잡는다.
const FLOW_ICONS: Record<string, React.ReactNode> = {
  condition: <IconRoute size={13} />,
  transform: <IconWand size={13} />,
  eval: <IconSparkles size={13} />,
  subgraph: <IconLayers size={13} />,
  output: <IconArrowUp size={13} />,
  code: <IconCode size={13} />,
};
const FLOW_TYPES = (Object.entries(GRAPH_BLOCK_UI) as Array<[WorkflowNodeType, { section: string; placeable: boolean }]>)
  .filter(([, ui]) => ui.section === "flow" && ui.placeable).map(([kind]) => kind);
/** Agents and services shown before a person asks for all of them. */
const FIRST_SHOWN = 6;

// ★예전의 `notify | file-write | hep-call` 선택지는 없앴다 — 그 값을 읽는 코드가 제품에
//   하나도 없었다. 대신 **일반 action 항목 하나**를 둔다: 무엇을 할지는 지시문(prompt)에
//   쓴다.

export function NodePalette({ onAdd, onClose, after, own, hasStart }: {
  onAdd: (seed: PaletteNodeSeed) => void;
  onClose: () => void;
  /** The name of the step the new one goes after. */
  after: string | null;
  /** The agent this automation already runs on. */
  own: { ref: string; targetType: "agent" | "firm" | "hub"; targetVersion?: string } | null;
  hasStart: boolean;
}) {
  const { t, locale } = useT();
  const L = (ko: string, en: string): string => (locale === "ko" ? ko : en);
  const [find, setFind] = useState("");
  const [allAgents, setAllAgents] = useState(false);
  const [agents, setAgents] = useState<InstalledAgent[]>([]);
  const [firms, setFirms] = useState<InstalledFirm[]>([]);
  const [hubAgents, setHubAgents] = useState<MarketplaceListing[]>([]);
  const [toolchains, setToolchains] = useState<Awaited<ReturnType<NonNullable<ReturnType<typeof ipc>>["toolchains"]["listAssets"]>>>([]);
  const [tools, setTools] = useState<McpToolCatalogEntry[]>([]);

  useEffect(() => {
    const api = ipc();
    if (!api) return;
    void (async () => {
      const [ag, fm, tl, hub] = await Promise.all([
        // One list that cannot be read leaves the others.
        api.team.list().catch(() => []),
        api.firms.list().catch(() => []),
        api.mcpTools.listCatalog().catch(() => []),
        api.marketplace.search("").catch(() => []),
      ]);
      setToolchains(await api.toolchains.listAssets().catch(() => []));
      setAgents(visibleAgents(ag));
      setFirms(fm);
      setTools(tl);
      setHubAgents(hub);
    })();
  }, []);

  const agentSeeds = useMemo(
    () => [
      ...firms.map((f) => ({ label: `${pickLocalized(f, locale).name} (CEO)`, ref: f.id, targetType: "firm" as const, targetVersion: undefined })),
      ...agents.map((a) => ({ label: pickLocalized(a, locale).name, ref: a.id, targetType: "agent" as const, targetVersion: undefined })),
      ...hubAgents.filter((a) => a.callable === true && Boolean(a.packageHash)).map((a) => ({
        label: `${pickLocalized(a, locale).name} (Hub)`,
        ref: a.slug,
        targetType: "hub" as const,
        targetVersion: a.packageHash,
      })),
    ],
    [agents, firms, hubAgents, locale],
  );

  const wanted = find.trim().toLocaleLowerCase();
  const matches = (...words: Array<string | undefined>): boolean => !wanted || words.some((word) => word?.toLocaleLowerCase().includes(wanted));
  const steps: Array<{ key: string; type: WorkflowNodeType; icon: React.ReactNode; label: string; hint?: string; config: Record<string, unknown> }> = [
    ...(hasStart ? [] : [{ key: "trigger", type: "trigger" as const, icon: <IconBolt size={13} />, label: stepTypeWords("trigger", locale), hint: stepTypeHint("trigger", locale), config: { schedule: "daily-09:00" } }]),
    ...(own ? [{ key: "agent", type: "agent" as const, icon: <IconSparkles size={13} />, label: stepTypeWords("agent", locale), hint: L("할 일을 말로 적으면 이 자동화의 AI가 해요", "Say what to do and this automation's AI does it"), config: { ...own } }] : []),
    { key: "action", type: "action", icon: <IconArrowUp size={13} />, label: stepTypeWords("action", locale), hint: stepTypeHint("action", locale), config: { effect: "mutation", ...(own ?? {}) } },
    ...FLOW_TYPES.map((type) => ({ key: type, type, icon: FLOW_ICONS[type] ?? <IconWand size={13} />, label: stepTypeWords(type, locale), hint: stepTypeHint(type, locale), config: {} })),
  ];
  const stepsShown = steps.filter((step) => matches(step.label, step.hint));
  const agentsFound = agentSeeds.filter((agent) => matches(agent.label));
  const agentsShown = wanted || allAgents ? agentsFound : agentsFound.slice(0, FIRST_SHOWN);
  const saved = toolchains.flatMap((asset) => {
    const release = asset.status === "callable" && asset.stableVersion != null ? asset.versions.find((version) => version.version === asset.stableVersion && version.validation.state === "passed") : undefined;
    return release && matches(asset.name, release.contract.description) ? [{ asset, release }] : [];
  });
  const services = tools.filter((tool) => matches(tool.name, tool.nameEn, tool.id));
  const nothing = !stepsShown.length && !agentsShown.length && !saved.length && !services.length;

  return (
    <aside
      className="titlebar-nodrag automation-embedded-panel automation-node-palette"
      data-testid="automation-add-step"
      style={{
        background: "var(--paper)",
        overflowY: "auto",
        padding: 14,
        display: "flex",
        flexDirection: "column",
        gap: 14,
      }}
    >
      <div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <strong style={{ fontSize: 14, flex: 1 }}>{L("단계 추가", "Add a step")}</strong>
          <button type="button" onClick={onClose} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 28, height: 28, color: "var(--muted-deep)" }} aria-label={t("common.close")}><IconClose size={14} /></button>
        </div>
        {after ? <p style={{ fontSize: 12, color: "var(--muted-deep)", margin: "2px 0 0", lineHeight: 1.5 }}>{L(`‘${after}’ 다음에 이어서 넣어요.`, `Goes right after “${after}”.`)}</p> : null}
      </div>
      <input type="search" autoFocus value={find} onChange={(event) => setFind(event.target.value)} aria-label={L("단계 찾기", "Find a step")} placeholder={L("단계, 에이전트, 서비스 찾기", "Find a step, agent or service")}
        onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); if (find) setFind(""); else onClose(); } }}
        style={{ width: "100%", padding: "8px 10px", border: "1px solid var(--paper-edge)", borderRadius: "var(--radius-md)", background: "var(--paper)", color: "var(--ink)", fontSize: 13 }} />
      {nothing ? <p role="status" style={{ fontSize: 12.5, color: "var(--muted-deep)", margin: 0 }}>{L(`‘${find.trim()}’와 맞는 것이 없어요.`, `Nothing matches “${find.trim()}”.`)}</p> : null}

      {stepsShown.length ? <Section title={L("기본 단계", "Basic steps")}>
        {stepsShown.map((step) => <Item key={step.key} icon={step.icon} label={step.label} hint={step.hint} onClick={() => onAdd({ type: step.type, config: step.config, label: step.label })} />)}
      </Section> : null}

      {agentsShown.length ? <Section title={L("다른 에이전트에게 맡기기", "Give it to another agent")}>
        {agentsShown.map((a) => (
          <Item
            key={`${a.targetType}:${a.ref}`}
            icon={a.targetType === "firm" ? <IconBuilding size={13} /> : <IconSparkles size={13} />}
            label={a.label}
            onClick={() => onAdd({ type: "agent", config: { ref: a.ref, targetType: a.targetType, ...(a.targetVersion ? { targetVersion: a.targetVersion } : {}) }, label: a.label })}
          />
        ))}
        {agentsFound.length > agentsShown.length ? <button type="button" onClick={() => setAllAgents(true)} style={more}>{L(`모두 보기 (${agentsFound.length})`, `Show all (${agentsFound.length})`)}</button> : null}
      </Section> : null}

      {services.length ? <Section title={L("AI가 쓸 서비스", "Services for the AI")} note={L("고르면 AI가 하는 일 옆에 붙어요.", "It is attached to an AI task.")}>
        {services.map((tool) => (
          <Item
            key={tool.id}
            icon={<IconWand size={13} />}
            label={locale === "ko" ? tool.name : tool.nameEn}
            onClick={() => onAdd({ type: "tool", config: { catalog: tool.id, needsCredential: (tool.envRequirements ?? []).some((e) => e.required) }, label: locale === "ko" ? tool.name : tool.nameEn })}
          />
        ))}
      </Section> : null}

      {saved.length || !wanted ? <Section title={L("저장된 도구", "Saved tools")}>
        {saved.map(({ asset, release }) => (
          <Item key={asset.id} icon={<IconCode size={13} />} label={asset.name} hint={release.contract.description} title={`v${release.version} · ${asset.id}`}
            onClick={() => onAdd({ type: "toolchain_call", label: asset.name, config: { toolchainCall: { toolchainId: asset.id, version: release.version, args: release.contract.examples[0]?.input ?? {} }, produces: "toolchainResult", effect: requiredExecutionPermission(release.implementation.snapshot.graph) === "write" ? "mutation" : "read" } })} />
        ))}
        {saved.length ? null : <p style={{ fontSize: 12, color: "var(--muted-deep)", margin: 0 }}>{L("아직 쓸 수 있는 도구가 없어요.", "No tool is ready to use yet.")}</p>}
        <button type="button" style={more} onClick={() => navigate("/library/toolchains")}>{L("저장된 도구 관리", "Manage saved tools")}</button>
      </Section> : null}
    </aside>
  );
}

const more: React.CSSProperties = { justifySelf: "start", minHeight: 28, padding: "4px 6px", marginLeft: -2, borderRadius: 8, fontSize: 12, color: "var(--ink-soft)", textDecoration: "underline", textUnderlineOffset: 3, textAlign: "left", cursor: "pointer" };

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <div>
      <div
        style={{
          fontSize: 11.5,
          fontWeight: 650,
          color: "var(--muted-deep)",
          marginBottom: 6,
        }}
      >
        {title}
        {note ? <span style={{ display: "block", fontSize: 11, fontWeight: 400, marginTop: 1 }}>{note}</span> : null}
      </div>
      {/* 하단 전폭 패널에서는 세로로 한 줄씩 쌓지 않는다 — 넓은 폭을 열로 쓴다.
          좁아지면 자동으로 한 열로 돌아온다(고정 열 수 금지). */}
      <div className="automation-palette-items">{children}</div>
    </div>
  );
}

function Item({ icon, label, hint, title, onClick }: {
  icon: React.ReactNode; label: string; hint?: string; title?: string; onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "7px 9px",
        borderRadius: "var(--radius-sm)",
        border: "1px solid var(--paper-edge)",
        background: "var(--paper-2)",
        color: "var(--ink)",
        fontSize: 12,
        textAlign: "left",
        width: "100%",
        cursor: "pointer",
      }}
    >
      <span style={{ color: "var(--accent)", display: "inline-flex", flexShrink: 0, alignSelf: hint ? "flex-start" : "center", marginTop: hint ? 2 : 0 }}>{icon}</span>
      <span style={{ display: "grid", gap: 2, minWidth: 0 }}>
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
        {/* 처음 보는 종류는 이름만으로 무엇인지 알 수 없다 — 한 줄로 말해 준다. */}
        {hint ? (
          <span style={{ fontSize: 11, color: "var(--muted-deep)", lineHeight: 1.4, whiteSpace: "normal" }}>
            {hint}
          </span>
        ) : null}
      </span>
    </button>
  );
}
