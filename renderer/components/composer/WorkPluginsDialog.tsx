"use client";

import { useEffect, useState } from "react";
import { ipc } from "@/lib/ipc";
import { invalidateIpcCache } from "@/lib/ipc-cache";
import { hostProvidedIndex, isHostProvidedServer } from "../plugins/hostProvided";
import { connectorDisplayName } from "../plugins/toolsModel";
import { IconCloud, IconMonitor, IconLayers } from "../Icon";
import { PopupAction } from "../Popup";
import { OneBottomSheet } from "../one/OneBottomSheet";

type Plugin = { id: string; name: string; enabled: boolean; valid: boolean; remote: boolean };

export function WorkPluginsDialog({ ko, mcp = false, onClose }: { ko: boolean; mcp?: boolean; onClose: () => void }) {
  const [attempt, setAttempt] = useState(0);
  const [rows, setRows] = useState<Plugin[] | null>();
  const [query, setQuery] = useState("");
  useEffect(() => {
    let closed = false;
    async function read() {
      invalidateIpcCache("mcpTools");
      const api = ipc()?.mcpTools;
      if (!api) throw new Error();
      // Mirror connectors.list without probing or starting any server.
      const [servers, catalog] = await Promise.all([api.listInstalled(), mcp ? api.listCatalog() : []]);
      if (!Array.isArray(servers) || !Array.isArray(catalog)) throw new Error();
      const index = mcp ? hostProvidedIndex(catalog, servers) : null;
      const visible = index ? servers.filter(server => !isHostProvidedServer(server, index)) : servers;
      if (mcp && visible.some(s => typeof s.name !== "string" || typeof s.enabled !== "boolean" ||
          !["stdio", "sse", "http"].includes(s.transport))) throw new Error();
      return visible.slice(0, 100).map(server => ({
        id: server.id,
        remote: server.transport !== "stdio",
        name: mcp ? connectorDisplayName(server, ko) : ko ? server.name || server.nameEn : server.nameEn || server.name,
        enabled: server.enabled === true,
        valid: server.configurationValid !== false,
      }));
    }
    read().then(list => { if (!closed) setRows(list); }, () => { if (!closed) setRows(null); });
    return () => { closed = true; };
  }, [attempt, ko, mcp]);

  const search = mcp ? (ko ? "서버 검색" : "Search servers") : (ko ? "플러그인 검색" : "Search plugins");
  const title = mcp ? (ko ? "MCP 서버" : "MCP servers") : ko ? "연결된 플러그인" : "Connected plugins";
  const visible = rows?.filter(row => row.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <OneBottomSheet open size="compact" title={title} ariaLabel={title} closeLabel={ko ? "닫기" : "Close"}
      onClose={onClose} footer={<PopupAction disabled={rows === undefined} onClick={() => {
        setRows(undefined);
        setQuery("");
        setAttempt(n => n + 1);
      }}>{rows === null ? (ko ? "다시 시도" : "Try again") : (ko ? "새로고침" : "Refresh")}</PopupAction>}>
      {mcp && !!rows?.length && <p style={{ fontSize: 13, color: "var(--ink-soft)", margin: "0 0 10px" }}>
        {ko ? `등록 ${rows.length}개 · 켜짐 ${rows.filter(r => r.enabled).length}개 · 연결 검사 전`
          : `${rows.length} configured · ${rows.filter(r => r.enabled).length} enabled · Connection untested`}
      </p>}
      {rows && rows.length > 5 && <input type="search" value={query}
        aria-label={search} placeholder={search}
        onChange={event => setQuery(event.target.value)}
        style={{ width: "100%", padding: "10px 12px", borderRadius: 10, border: "1px solid var(--line)", color: "inherit", background: "transparent", marginBottom: 8 }} />}
      <div role="status" style={{ fontSize: 14 }}>
        {rows === undefined ? (ko ? "불러오는 중…" : "Loading…")
          : rows === null ? mcp ? (ko ? "서버 목록을 불러오지 못했습니다." : "Couldn’t load servers.") : (ko ? "플러그인 목록을 불러오지 못했습니다." : "Couldn’t load plugins.")
          : !rows.length ? mcp ? (ko ? "등록된 MCP 서버가 없습니다." : "No MCP servers configured.") : (ko ? "연결된 플러그인이 없습니다." : "No plugins connected.")
          : !visible?.length ? mcp ? (ko ? "일치하는 서버가 없습니다." : "No matching servers.") : (ko ? "일치하는 플러그인이 없습니다." : "No matching plugins.")
          : visible.map(row => (
            <div key={row.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 0" }}>
              {!mcp ? <IconLayers size={17} aria-hidden /> : row.remote ? <IconCloud size={18} aria-hidden /> : <IconMonitor size={18} aria-hidden />}
              <span style={{ flex: 1, overflowWrap: "anywhere", fontWeight: 550 }}>{row.name}
                {mcp && <span style={{ display: "block", marginTop: 3, color: "var(--ink-soft)", fontSize: 12, fontWeight: 400 }}>
                  {row.remote ? (ko ? "원격" : "Remote") : (ko ? "로컬" : "Local")}
                </span>}
              </span>
              <span style={{ fontSize: 13, color: "var(--ink-soft)" }}>
                {!row.enabled ? (ko ? "꺼짐" : "Disabled") : row.valid ? (ko ? "켜짐" : "Enabled") : (ko ? "설정 확인" : "Check settings")}
              </span>
            </div>
          ))}
      </div>
    </OneBottomSheet>
  );
}
