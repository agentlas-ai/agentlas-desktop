// 사이드바·버튼·페르소나 칩에 쓸 라인 아이콘. Lucide 스타일 미니 SVG 인라인.
// 의존성 0 — 번들 가벼움. 이모지 대체용으로도 사용 (no AI slop).
"use client";
import type { CSSProperties } from "react";

type Props = {
  size?: number;
  color?: string;
  style?: CSSProperties;
  strokeWidth?: number;
};

function svg(d: string, { size = 16, color = "currentColor", style, strokeWidth = 1.7 }: Props) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={style}
      aria-hidden
    >
      <path d={d} />
    </svg>
  );
}

// ── 기본 ────────────────────────────────────────────────
export const IconPlus = (p: Props) => svg("M12 5v14M5 12h14", p);
export const IconPause = (p: Props) => svg("M8 5v14M16 5v14", { strokeWidth: 3, ...p });
export const IconCheck = (p: Props) => svg("M4 12l5 5L20 6", p);
export const IconChevronRight = (p: Props) => svg("M9 6l6 6-6 6", p);
export const IconChevronDown = (p: Props) => svg("M6 9l6 6 6-6", p);
export const IconArrowLeft = (p: Props) => svg("M19 12H5M12 19l-7-7 7-7", p);
export const IconClose = (p: Props) => svg("M6 6l12 12M18 6L6 18", p);
export const IconCopy = (p: Props) => svg("M9 9h12v12H9zM15 9V3H3v12h6", p);
export const IconDownload = (p: Props) => svg("M12 3v12M7 10l5 5 5-5M4 16v5h16v-5", p);
export const IconMonitor = (p: Props) => svg("M3 4h18v13H3zM12 17v4M8 21h8", p);
export const IconSmartphone = (p: Props) => svg("M6 2h12v20H6zM10 18h4", p);
export const IconSearch = (p: Props) =>
  svg("M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3", p);
export const IconFilter = (p: Props) => svg("M4 6h16M7 12h10M10 18h4", p);
export const IconMoreHorizontal = (p: Props) =>
  svg("M5 12h.01M12 12h.01M19 12h.01", { ...p, strokeWidth: (p.strokeWidth ?? 1.7) + 0.6 });
export const IconAlertTriangle = (p: Props) =>
  svg("M10.3 3.7 2.7 17a2 2 0 0 0 1.7 3h15.2a2 2 0 0 0 1.7-3L13.7 3.7a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01", p);

// ── 사이드바 ────────────────────────────────────────────
export const IconChat = (p: Props) =>
  svg("M21 12c0 4.4-4 8-9 8-1.4 0-2.7-.3-3.9-.8L3 21l1.9-4.4C3.7 15 3 13.6 3 12c0-4.4 4-8 9-8s9 3.6 9 8z", p);
export const IconFolder = (p: Props) =>
  svg("M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z", p);
export const IconGithub = (p: Props) =>
  svg("M9 19c-4 1-4-2-6-2M15 22v-3.9c0-1.1-.4-1.7-.8-2 2.7-.3 5.6-1.3 5.6-6a4.7 4.7 0 0 0-1.3-3.3 4.3 4.3 0 0 0-.1-3.3s-1-.3-3.4 1.3a11.4 11.4 0 0 0-6 0C6.6 3.2 5.6 3.5 5.6 3.5a4.3 4.3 0 0 0-.1 3.3A4.7 4.7 0 0 0 4.2 10c0 4.7 2.9 5.7 5.6 6-.4.3-.8 1-.8 2V22", p);
export const IconCloud = (p: Props) =>
  svg("M7 18a4 4 0 0 1-.6-7.96A6 6 0 0 1 18 9.5a4.5 4.5 0 0 1-.5 8.5H7z", p);
export const IconBolt = (p: Props) => svg("M13 2 4 14h7l-1 8 9-12h-7l1-8z", p);
export const IconLibrary = (p: Props) =>
  svg("M4 5v14M9 4v16M14 7v13M19 5v14", p);
export const IconStore = (p: Props) =>
  svg("M3 9l1.5-4h15L21 9M3 9v11h18V9M3 9h18M9 14h6", p);
export const IconApps = (p: Props) =>
  svg("M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z", p);
export const IconCpu = (p: Props) =>
  svg("M6 6h12v12H6zM9 9h6v6H9zM9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4", p);
export const IconTrash = (p: Props) =>
  svg("M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6", p);
export const IconRefresh = (p: Props) =>
  svg("M21 12a9 9 0 0 1-15.4 6.4L3 21M3 12a9 9 0 0 1 15.4-6.4L21 3M21 3v6h-6M3 21v-6h6", p);
export const IconCamera = (p: Props) =>
  svg("M4 7h3l1.5-2h7L17 7h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zM12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", p);
export const IconPower = (p: Props) =>
  svg("M12 2v10M6.2 5.8a8 8 0 1 0 11.6 0", p);
export const IconLogOut = (p: Props) =>
  svg("M10 17l5-5-5-5M15 12H3M21 19V5a2 2 0 0 0-2-2h-4M15 21h4a2 2 0 0 0 2-2", p);
export const IconExpand = (p: Props) =>
  svg("M8 3H3v5M3 3l6 6M16 3h5v5M21 3l-6 6M8 21H3v-5M3 21l6-6M16 21h5v-5M21 21l-6-6", p);
export const IconSettings = (p: Props) =>
  svg(
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1A2 2 0 1 1 4.4 17l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8L4.4 7A2 2 0 1 1 7 4.4l.1.1a1.7 1.7 0 0 0 1.8.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1A2 2 0 1 1 19.6 7l-.1.1a1.7 1.7 0 0 0-.3 1.8v.1c.4.6 1 1 1.6 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
    p,
  );
export const IconSparkles = (p: Props) =>
  svg("M12 3v3M12 18v3M3 12h3M18 12h3M5.5 5.5l2 2M16.5 16.5l2 2M5.5 18.5l2-2M16.5 7.5l2-2", p);
export const IconBuilding = (p: Props) =>
  svg(
    "M3 21h18M5 21V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v16M15 21v-9h4a1 1 0 0 1 1 1v8M8 8h2M8 12h2M8 16h2",
    p,
  );
/** 싱글 에이전트 — 사람 하나 */
export const IconUser = (p: Props) =>
  svg("M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", p);
/** 플러그인(도구) — 퍼즐 조각 */
export const IconPuzzle = (p: Props) =>
  svg("M14 3a2 2 0 0 1 2 2v2h3a1 1 0 0 1 1 1v3h-2a2 2 0 1 0 0 4h2v3a1 1 0 0 1-1 1h-3v-2a2 2 0 1 0-4 0v2H9a1 1 0 0 1-1-1v-3H6a2 2 0 1 1 0-4h2V8a1 1 0 0 1 1-1h3V5a2 2 0 0 1 2-2z", p);
export const IconUsers = (p: Props) =>
  svg(
    "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
    p,
  );

// ── 페르소나 (이모지 대체) ──────────────────────────────
/** 쇼핑몰 사장 — 쇼핑백 */
export const IconShoppingBag = (p: Props) =>
  svg("M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4zM3 6h18M16 10a4 4 0 1 1-8 0", p);
/** 1인 마케터 — 메가폰 */
export const IconMegaphone = (p: Props) =>
  svg("M3 11v2a2 2 0 0 0 2 2h1l4 4V5l-4 4H5a2 2 0 0 0-2 2zM14 8a4 4 0 0 1 0 8M18 5a8 8 0 0 1 0 14", p);
/** 부동산 — 집 */
export const IconHome = (p: Props) =>
  svg("M3 12 12 4l9 8M5 10v10h14V10M9 20v-6h6v6", p);
/** 크리에이터 — 필름 */
export const IconFilm = (p: Props) =>
  svg("M3 4h18v16H3zM7 4v16M17 4v16M3 8h4M3 12h4M3 16h4M17 8h4M17 12h4M17 16h4", p);

// ── 그 외 (배너·하이라이트용) ───────────────────────────
export const IconLock = (p: Props) =>
  svg("M5 11h14a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1zM8 11V7a4 4 0 1 1 8 0v4", p);
export const IconKey = (p: Props) =>
  svg("M21 2 12 11M16 7l3 3M15 12a5 5 0 1 1-3-3", p);
export const IconBrain = (p: Props) =>
  svg(
    "M12 5a3 3 0 0 0-3-3 3 3 0 0 0-3 3 3 3 0 0 0-3 3 3 3 0 0 0 1 2.2A3 3 0 0 0 3 13a3 3 0 0 0 3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3M12 5a3 3 0 0 1 3-3 3 3 0 0 1 3 3 3 3 0 0 1 3 3 3 3 0 0 1-1 2.2A3 3 0 0 1 21 13a3 3 0 0 1-3 3 3 3 0 0 1-3 3 3 3 0 0 1-3-3V5z",
    p,
  );
export const IconEdit = (p: Props) =>
  svg("M11 4H4a1 1 0 0 0-1 1v15a1 1 0 0 0 1 1h15a1 1 0 0 0 1-1v-7M18.5 2.5a2.12 2.12 0 1 1 3 3L12 15l-4 1 1-4z", p);
export const IconAtSign = (p: Props) =>
  svg("M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM16 12v1.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-3.5 7.1", p);
export const IconSlash = (p: Props) => svg("M7 21 17 3", p);
export const IconBug = (p: Props) =>
  svg(
    "M8 6a4 4 0 0 1 8 0M6 10h12M12 8v11M8 10v9M16 10v9M5 8l2 2M19 8l-2 2M4 14h2M18 14h2M5 20l2-2M19 20l-2-2",
    p,
  );
export const IconLayers = (p: Props) =>
  svg("M12 2 3 7l9 5 9-5-9-5zM3 12l9 5 9-5M3 17l9 5 9-5", p);
export const IconTarget = (p: Props) =>
  svg("M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z", p);
export const IconRoute = (p: Props) =>
  svg("M6 19a2 2 0 1 1 0-4 2 2 0 0 1 0 4zM18 9a2 2 0 1 1 0-4 2 2 0 0 1 0 4zM18 9v7a4 4 0 0 1-4 4H7M6 15V8a4 4 0 0 1 4-4h3", p);
/** 툴체인 — 저장된 그래프가 다른 대화에서 부르는 도구로 이어진다는 표시(사슬 고리). */
export const IconToolchain = (p: Props) =>
  svg("M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71", p);
export const IconCode = (p: Props) =>
  svg("M8 6 3 12l5 6M16 6l5 6-5 6M14 4l-4 16", p);
export const IconShield = (p: Props) =>
  svg("M12 3 4 6v6c0 5 3.5 9.3 8 10 4.5-.7 8-5 8-10V6l-8-3z", p);
export const IconFileUp = (p: Props) =>
  svg("M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6zM14 3v6h6M12 18v-6M9 15l3-3 3 3", p);
export const IconCircleDollar = (p: Props) =>
  svg("M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15 9.5a2.5 2.5 0 0 0-2.5-2H12a2.5 2.5 0 0 0 0 5h.5a2.5 2.5 0 0 1 0 5H12a2.5 2.5 0 0 1-2.5-2M12 6v2M12 16v2", p);
export const IconWand = (p: Props) =>
  svg("M15 4V2M15 16v-2M8 9h2M20 9h2M17.8 11.8 19 13M17.8 6.2 19 5M3 21l9-9M12.2 6.2 11 5", p);
export const IconPaperclip = (p: Props) =>
  svg("M21 11.5V6a4 4 0 0 0-8 0v12a2.5 2.5 0 0 0 5 0V8.5a1 1 0 0 0-2 0V17", p);
export const IconImage = (p: Props) =>
  svg("M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5zM8.5 11a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM21 15l-5-5L5 21", p);
export const IconArrowUp = (p: Props) =>
  svg("M12 19V5M5 12l7-7 7 7", { ...p, strokeWidth: (p.strokeWidth ?? 1.7) + 0.3 });
export const IconSidebar = (p: Props) =>
  svg("M3 4h18a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM9 4v16", p);
/** 우측 패널 토글 — 오른쪽에 구분선 */
export const IconPanelRight = (p: Props) =>
  svg("M3 4h18a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM15 4v16", p);
export const IconSun = (p: Props) =>
  svg(
    "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4",
    p,
  );
export const IconMoon = (p: Props) => svg("M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z", p);
/** 팀 네트워크 — 상단 노드 + 두 하위 노드 + 연결선 */
export const IconNetwork = (p: Props) =>
  svg(
    "M12 3a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM5.5 16a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM18.5 16a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM11 7.7 6.5 14.5M13 7.7l4.5 6.8",
    p,
  );

// One mailbox (2026-09-26): list toolbar, row hover actions, mini-nav.
export const IconArchive = (p: Props) =>
  svg("M3 3h18a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8 M10 12h4", p);
export const IconMail = (p: Props) =>
  svg("M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M22 7l-10 6L2 7", p);
export const IconMailOpen = (p: Props) =>
  svg("M21.2 8.4c.5.38.8.97.8 1.6v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V10a2 2 0 0 1 .8-1.6l8-6a2 2 0 0 1 2.4 0l8 6z M22 10l-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 10", p);
export const IconChevronLeft = (p: Props) => svg("M15 18l-6-6 6-6", p);
export const IconInbox = (p: Props) =>
  svg("M22 12h-6l-2 3h-4l-2-3H2 M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z", p);
export const IconSend = (p: Props) => svg("M22 2L11 13 M22 2l-7 20-4-9-9-4 20-7z", p);
export const IconFileText = (p: Props) =>
  svg("M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M16 13H8 M16 17H8 M10 9H8", p);
export const IconClock = (p: Props) => svg("M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z M12 6v6l4 2", p);
export const IconReply = (p: Props) => svg("M9 17l-5-5 5-5 M20 18v-2a4 4 0 0 0-4-4H4", p);
export const IconForward = (p: Props) => svg("M15 17l5-5-5-5 M4 18v-2a4 4 0 0 1 4-4h12", p);
export const IconExternalLink = (p: Props) => svg("M15 3h6v6 M10 14L21 3 M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6", p);
