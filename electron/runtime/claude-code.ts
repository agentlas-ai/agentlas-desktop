import { serverFailureCodeForStatus } from "./provider-overload";
import { rustCall } from "../rust-core/gate";
import { runtimeRust } from "../rust-core/runtime-call";
import { MODEL_REQUIRES_CREDITS_CLI_CODE, MODEL_REQUIRES_CREDITS_CODE } from "../../shared/runtime-failure-scope";
import { BUILTIN_ORCHESTRATOR_AGENT_ID } from "../../shared/builtin-agent-ids";
import { claudeCommandBlock, claudeInlineImages, claudeInputBlocks, disabledClaudeNames, needsClaudeCommandRefresh, projectCommandVersions, projectCommandSuffix, residentCommandNames } from "./claude-project-commands";
import { ClaudeReviewProof } from "./claude-review-proof";
import { claudeCommandInit, saveClaudeCommands, workClaudeBlock } from "./claude-session-commands";
import { selectionFor } from "../capabilities/one-capabilities";
import type { ChildProcess } from "node:child_process";
import { reportModelPayload, ledgerFromCliSent } from "./model-call-ledger";
import { recordNativeCompaction } from "./native-compaction-event";
import { nativeCompactionLimit, recordObservedContextWindow, runtimeContextWindow } from "./session-generation";
import { internalCompactionRatio } from "./internal-session";
import { ClaudeTaskPlanTracker, createRuntimePlanEmitter, openRustHandle, type RustHandle } from "./runtime-plan";
import { claudeMcpIsolation, withClaudePersonalContext, withDisallowedTools } from "./claude-personal-context";
import { builtinEgressReceipt, claudeBuiltinEgressDenial } from "./runtime-builtin-egress-policy";
import { mcpToolSurfaceDenial } from "../mcp-tools/hephaestus-tool-surface";
import { recordClaudeCapabilityRequest, recordClaudeCapabilityInit } from "./capability-receipt";
import { claudeBrowserSurfaceArgs, claudeEngineBrowserEnabled } from "./claude-browser-surface";
import { waitForRetiredCliExit } from "./retired-cli-exit";
// Claude Code CLI — 감지 + 실호출.
// 사용자의 Claude Pro/Max 구독으로 돌아간다 (PRD §3.1 6-A).
//
// 호출 형식: claude -p "<user prompt>" --append-system-prompt-file <system>
// 첫 턴은 full-context로 시작하고, 이후 턴은 Claude Code session_id로 resume한다.
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import os from "node:os";
import fs from "node:fs/promises";
import crypto from "node:crypto";
import { ToolRequestReplayGuard } from "../../shared/tool-request-replay";
import type { Runner, RunnerRequest, RunnerEvents, RunnerResult , RunnerFailure, RunnerNativeSteerResult, RunnerNativeTurnController } from "./runner";
import { WORK_PROJECT_RESIDENCY_BUSY_CODE } from "./project-residency";
import {
  ensureChildCloseAfterExit,
  startCliHeartbeat,
  startCliSilenceGuard,
  runtimeSilentTimeoutFailure,
  runtimeProtocolUnrecognizedFailure,
  cliSilenceWindowMs,
  cliToolSilenceWindowMs,
  workforceObservedHostAuthorityEnforcement,
  workforceNativeToolEnforcement,
  workforceZeroToolsEnforcement,
  wrapSystemPrompt,
  unsettledTurnError,
  childExitReason,
  markRefusedBeforeDispatch,
  spawnStartFailureRefusal,
  markProviderUsageRefusalBeforeModel,
} from "./runner";
import { memoryDeathCause } from "./child-death";
import { containsMcpStartupTransportFatal } from "./mcp-startup-fatal";
import { detectApprovalRequired } from "./runtime-refusal";
import { detectSandboxDeath, detectSandboxLaunchDenial, sandboxDeathNotice, sandboxLaunchDenialNotice } from "./sandbox-death";
import { armCliStagingFolder, watchCliStagingFolder } from "./cli-staging-leftovers";
import { osSchedulerGateHook, shellDeleteGateHook, writeSandboxLaunchGuardHook } from "./write-sandbox-launch-guard";
import { SHELL_GATE_CONTROL_ENV, SHELL_GATE_HANDLE_ENV, openShellDeleteGate, shellDeleteGateHandle } from "./shell-delete-gate";
import { remoteRowShellGateWanted } from "../one/plural-remote-ask";
import { ensureMcpProxyApprovalServer } from "../mcp-tools/proxy-server";
import { mcpProxyControlInfoPath } from "../mcp-tools/proxy-channel";
import { detectMcpServerDisconnected, mcpOutageNotice, toolOutageGuidance } from "./mcp-outage";
import { announceToolDenied, announcedCallDeclined, toolApprovalSessionKey } from "./tool-approval";
import { PERMISSION_ESCALATION_MARKER } from "../../shared/permission-escalation";
import {
  claudeMcpGrantDigest,
  claudeMcpSwapApplied,
  claudeMcpSwapPayload,
  claudePoolKey,
  claudeResidentSessionAlive,
  claudeSessionPool,
  createNdjsonLineReader,
  openClaudeResidentSession,
  retireClaudeModelSiblings,
  retireSupersededClaudeSessions,
  captureClaudeExecutableOwner,
  sendClaudeResidentControl,
  setClaudeResidentModel,
  writeClaudeResidentTurn,
  interruptClaudeResidentTurn,
  type AcpSessionLease,
  type ClaudeInterruptReceipt,
  type ClaudeResidentSession,
  type ClaudeStreamEvent,
  type ClaudeTurnSink,
} from "./claude-session";
import { isResidencyExemptAgent, resolveAgentResidencySource } from "./agent-residency";
import {
  cliHistoryContextTokens,
  composeResumeTurnPrompt,
  renderConversationContext,
  renderGapContext,
  unseenHistoryGap, dedupeStableTurnContext, acknowledgeStableTurnContext, invalidateStableTurnContext } from "./continuity";
import { agentContextColdBootstrapForRequest, agentContextSessionKey } from "./agent-context";
import { unattendedFreshSessionStatus } from "./unattended-session-turns";
import { tStatus } from "./status-i18n";
import { abortReasonError } from "./abort-reason";
import { agentRunCwd, detachedSpawnOpts, killCliTree, probeCliVersion, spawnCli, trackRunChild, withCliPath, writeStdin } from "./exec";
import { nativeCliCandidates } from "./native-cli";
import { observeCliExecutableIdentity, type CliExecutableIdentity } from "./cli-executable-identity";
import { stageCliImageAttachments } from "./image-attachments";
import { createUntrustedRuntimeFailure } from "./untrusted-error";
import {
  clearRuntimeSession,
  getRuntimeSession,
  saveRuntimeSession,
} from "../store/runtime-sessions";
import { validSiteAgentAppMcpGrantTools } from "../site/agent-app-tool-policy";
import { isAuthenticSystemTimeMcpLaunch } from "../mcp-tools/system-time-server";
import { createClaudeWorkforceObservation } from "./claude-workforce-observation";
import { adoptClaudeSessionIntoProductHome, claudeProductHomeDir, withClaudeMirrorExcludes, withClaudeProductHome } from "./claude-product-home";
import { claudeSandboxEnvFile, ensureSandboxNpmCacheDir, sandboxNpmCacheDir } from "./sandbox-tool-cache";
import { bindNativeFileProofObserver, mcpFileProofCandidate } from "../long-run/file-proof";
import { normalEndToolEvidence, settleNormalEnd, trackReportedToolCalls } from "../../shared/turn-settlement";
import { cliUserHome } from "./product-home-identity";

/** Claude exposes file mutations as a typed tool_use input followed by a
 * tool_result. Admit only exact paths from known mutation tools; Main still
 * opens and seals every candidate before it can reach One Outputs. */
export function claudeArtifactPathsFromToolUseTs(name: string, input: unknown): string[] {
  if (!input || typeof input !== "object") return [];
  const record = input as Record<string, unknown>;
  if (/^(?:Write|Edit|MultiEdit|NotebookEdit)$/iu.test(name)) {
    const candidates = [record.file_path, record.path];
    const paths = candidates.filter((value): value is string => typeof value === "string" && path.isAbsolute(value));
    return [...new Set(paths)];
  }
  // A successful Read of an image is host evidence that the exact file exists
  // and was actually inspected. Preserve it as a durable One output instead of
  // relying on a model-authored Markdown path that can disappear on reload.
  if (/^Read$/iu.test(name)) {
    const candidate = typeof record.file_path === "string" ? record.file_path : record.path;
    if (typeof candidate === "string" && path.isAbsolute(candidate) && /\.(?:png|jpe?g|gif|webp|avif|svg)$/iu.test(candidate)) {
      return [candidate];
    }
  }
  // Bash가 만든 파일도 산출물이다 — 리다이렉트/tee/cp/mv의 목적지가 절대
  // 경로이고 확장자를 가진 경우만 보수적으로 등재한다(장치 파일·옵션 제외).
  // 이것 없이는 셸로 쓴 index.html이 결과 탭에 영영 안 올랐다
  // (U-D-1 범위 밖 3종 ②, 2026-08-25).
  if (/^Bash$/iu.test(name) && typeof record.command === "string") {
    const command = record.command;
    const paths = new Set<string>();
    const collect = (value: string | undefined) => {
      if (!value) return;
      const raw = value.replace(/^["']|["']$/g, "");
      if (!path.isAbsolute(raw)) return;
      if (raw.startsWith("/dev/") || raw.startsWith("/proc/")) return;
      if (!/\.[A-Za-z0-9]{1,8}$/.test(raw)) return;
      paths.add(raw);
    };
    for (const match of command.matchAll(/>{1,2}\s*("[^"]+"|'[^']+'|\S+)/gu)) collect(match[1]);
    for (const match of command.matchAll(/\btee\s+(?:-a\s+)?("[^"]+"|'[^']+'|\S+)/gu)) collect(match[1]);
    for (const match of command.matchAll(/\b(?:cp|mv)\s+(?:-\S+\s+)*(?:"[^"]+"|'[^']+'|\S+)\s+("[^"]+"|'[^']+'|\S+)/gu)) collect(match[1]);
    return [...paths];
  }
  return [];
}

/**
 * Claude returns standard MCP rich content in the tool_result block. Computer
 * Use capture results include a Main-authored JSON metadata text block next to
 * the inline image; `savedPath` is the exact private capture that Main wrote.
 * Read only that typed host result for the two canonical capture tools. Model
 * prose and arbitrary MCP text never enter this boundary.
 */
export function claudeArtifactPathsFromToolResultTs(name: string, content: unknown): string[] {
  if (!/^mcp__cua-driver__(?:get_screen|get_app_state)$/u.test(name) || !Array.isArray(content)) return [];
  const paths = new Set<string>();
  for (const item of content.slice(0, 16)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const block = item as { type?: unknown; text?: unknown };
    if (block.type !== "text" || typeof block.text !== "string" || block.text.length > 32_000) continue;
    try {
      const metadata = JSON.parse(block.text) as { savedPath?: unknown };
      const savedPath = typeof metadata?.savedPath === "string" ? metadata.savedPath : "";
      if (path.isAbsolute(savedPath) && /\.(?:png|jpe?g)$/iu.test(savedPath)) paths.add(path.resolve(savedPath));
    } catch {
      // A malformed metadata block is not host evidence.
    }
  }
  return [...paths].slice(0, 4);
}

/**
 * 중지 사유를 그대로 전한다. 중지는 사람이 누른 것 외에도 무활동 워치독·단계 시간 초과·
 * 예산 소진으로 일어난다. 예전엔 전부 "사용자가 정지 버튼으로"라고 단정해,
 * 누른 적 없는 사람이 거짓 사유를 받았다(실사용 실측).
 */

/** Stop → protocol interrupt → tree kill if the CLI has not ended the turn by then (Paseo: 3s). */
const CLAUDE_INTERRUPT_GRACE_MS = 3_000;
/**
 * One-shot `-p` keeps running after its result while background work (a background shell, subagent or monitor) lives:
 * up to 10 minutes idle, or as long as that work runs (headless docs; default since 2.1.292). The turn is over at its
 * root result, so a process still alive this long after it is ended instead of waiting for the 20-minute silence guard.
 */
const CLAUDE_ONESHOT_EXIT_GRACE_MS = 5_000;
/** mcp_set_servers answers after the new servers connected and listed their tools (2.1.301, measured offline). */
const CLAUDE_MCP_SWAP_TIMEOUT_MS = 45_000;
const KIND = "claude-code";
const terminalResultReceipts = new Map<string, Set<string>>();
const AGENT_APP_MCP_SECRET_ALIAS_RE = /^AGENTLAS_MCP_SECRET_[A-F0-9]{32}$/;

type NativeFileProofObserver = ReturnType<typeof bindNativeFileProofObserver>;
type NativeFileProofInput = Parameters<NativeFileProofObserver>[0];
type NativeFileProofTicket = Exclude<ReturnType<NativeFileProofObserver>, null>;

/** Map only Claude's raw structured native file-tool input. */
export function claudeNativeFileProofCandidate(
  toolId: string | undefined,
  toolName: string,
  rawInput: unknown,
  runReq: Pick<RunnerRequest, "chatId" | "cwd" | "permission">,
): NativeFileProofInput | null {
  if (!toolId || !rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) return null;
  const input = rawInput as Record<string, unknown>;
  if (typeof input.file_path !== "string") return null;
  const base = { runtimeKind: KIND, chatId: runReq.chatId, cwd: runReq.cwd,
    permission: runReq.permission, toolId, toolName, filePath: input.file_path } as const;
  if (toolName === "Read") {
    if (input.offset !== undefined || input.limit !== undefined) return null;
    return { ...base, action: "read" };
  }
  if (toolName === "Write" && typeof input.content === "string") {
    return { ...base, action: "write", expectedText: input.content };
  }
  if (toolName === "Edit" && typeof input.old_string === "string" && typeof input.new_string === "string"
    && input.old_string !== input.new_string) return { ...base, action: "edit" };
  return null;
}

/** MCP file tools arrive as `mcp__<configKey>__<tool>`; Main's sealed config names the server. */
export function claudeMcpFileProofCandidate(
  toolId: string | undefined,
  toolName: string,
  rawInput: unknown,
  runReq: Pick<RunnerRequest, "chatId" | "cwd" | "permission" | "mcpConfigPath">,
): NativeFileProofInput | null {
  if (!toolName.startsWith("mcp__") || !runReq.mcpConfigPath) return null;
  const rest = toolName.slice(5);
  const split = rest.indexOf("__");
  if (split < 1) return null;
  return mcpFileProofCandidate({ toolId, toolName, serverToolName: rest.slice(split + 2), args: rawInput,
    chatId: runReq.chatId, cwd: runReq.cwd, permission: runReq.permission,
    mcpConfigPath: runReq.mcpConfigPath, configKey: rest.slice(0, split) });
}

const CLAUDE_WORKSPACE_SANDBOX_SETTINGS = {
  sandbox: {
    enabled: true,
    failIfUnavailable: true,
    autoAllowBashIfSandboxed: true,
    allowUnsandboxedCommands: false,
    network: {
      // Preserve the pre-existing write-mode network surface while keeping
      // filesystem writes inside the assigned cwd. Explicit loopback entries
      // plus local binding are required for Vite/browser QA on macOS.
      allowedDomains: ["*", "127.0.0.1", "localhost", "[::1]"],
      strictAllowlist: true,
      allowLocalBinding: true,
    },
  },
} as const;

/**
 * The OS sandbox block a write run's settings carry, per platform.
 *
 * macOS/Linux: the strict workspace sandbox above, unchanged. Windows: none. Claude Code's sandbox exists only on
 * macOS, Linux and WSL2 ("Sandboxing is currently only supported on macOS, Linux, and WSL2"), so with
 * `failIfUnavailable` every native-Windows write turn exited at startup (2026-10-24 audit F1 / W-05). Owner decision
 * 2026-10-24 ("편집 허용+셸은 관문"): on Windows a write run allows file edits (acceptEdits, the runtime's configured
 * permission) and every shell call (Bash, or the PowerShell tool) goes through the Agentlas tool gate hook, which blocks
 * the call when it cannot run (write-sandbox-launch-guard.ts, tool-broker-runtime.ts windowsPowerShellHookCommand).
 */
export function claudeWorkspaceSandboxSettings(
  platform: NodeJS.Platform = process.platform,
): typeof CLAUDE_WORKSPACE_SANDBOX_SETTINGS | Record<string, never> {
  return platform === "win32" ? {} : CLAUDE_WORKSPACE_SANDBOX_SETTINGS;
}

/**
 * The [Write run] notice of a claude-code write run (ledger desktop.main.claude-code.system, module R09
 * runtime.permissions.workspace_sandbox: configuration, trigger permission; one text per host platform, which never
 * changes within an install). It must say what actually bounds the run. macOS/Linux: the OS workspace sandbox
 * (claudeWorkspaceSandboxSettings), text unchanged. Windows has no Claude Code sandbox (owner decision 2026-10-24,
 * "편집 허용+셸은 관문"): every shell call goes through the Agentlas tool gate, so the notice says that, and names the
 * Windows launchers the gate refuses (shared/write-sandbox-launch-guard.ts) instead of macOS ones; SIGILL/exit 132 is a
 * macOS sandbox signal and is left out.
 */
export function claudeWriteRunNotice(platform: NodeJS.Platform = process.platform): string {
  if (platform === "win32") {
    return `[Write run] shell: Agentlas tool gate, no OS sandbox (Windows). Blocked (gate denial, approval, Access is denied, GUI/service start failure) = permission boundary, not machine limit; no launcher workaround (start, explorer, rundll32, Start-Process, Invoke-Item). Needs more: one sentence why, then final line exactly ${PERMISSION_ESCALATION_MARKER}.`;
  }
  return `[Write run] shell: workspace sandbox. Blocked (approval, Operation not permitted, GUI/emulator/service start failure, SIGILL/exit 132) = permission boundary, not machine limit; no launcher workaround (open, osascript, launchctl, .command, tmux). Needs more: one sentence why, then final line exactly ${PERMISSION_ESCALATION_MARKER}.`;
}

/** The Windows shell gate runs under PowerShell (pwsh 7 or Windows PowerShell 5.1); without either it cannot run. */
export function windowsShellGateHostAvailable(env: NodeJS.ProcessEnv = process.env): boolean {
  const nodeFs = require("node:fs") as typeof import("node:fs");
  const root = env.SystemRoot || env.SYSTEMROOT || env.windir || "C:\\Windows";
  if (nodeFs.existsSync(path.win32.join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"))) return true;
  const { findExecutableSync } = require("./path-lookup") as typeof import("./path-lookup");
  return findExecutableSync("pwsh", [], env, "win32") !== null;
}

/**
 * ★read 는 "플래그 없음"이 아니다.
 *
 * 예전에는 read 에 아무 인자도 주지 않고 "헤드리스면 위험한 도구는 알아서 거부된다"고
 * 가정했다. 실측으로 그 가정이 깨졌다: 읽기 권한으로 파일 생성을 시켰더니 claude 는
 * 그냥 만들었다(같은 요청에서 codex·antigravity·grok 은 셋 다 거절했다). 사용자가
 * 읽기를 골랐다는 것은 "내 파일을 바꾸지 마라"는 뜻인데, 그 약속이 지켜지지 않았다.
 *
 * 그래서 변경 수단을 이름으로 막는다. Bash 까지 막는 이유는 그것으로 파일을 쓸 수
 * 있기 때문이다 — Bash 를 열어 둔 채 "읽기 전용"이라고 말하면 그 경계는 거짓말이고,
 * 이 제품은 지킬 수 없는 경계를 조용히 통과시키지 않기로 했다.
 */
export const READ_ONLY_DENIED_TOOLS = ["Write", "Edit", "MultiEdit", "NotebookEdit", "Bash", "BashOutput", "KillShell"];
// judgment-exempt: 관측된 이름을 **분류**하는 게 아니라, 이 런타임에 **줄 도구를
//   열거**하는 목록이다. 분류기는 이름을 받아 답할 뿐 열거를 못 한다.
//   그리고 이건 벤더 CLI 플래그라 이름도 그 벤더의 것이어야 한다.
/** write 모드에서 acceptEdits 가 여전히 묻는 내장 도구 — 헤드리스는 답할 수 없으니 미리 허용. */
export const WRITE_MODE_PRE_ALLOWED_TOOLS = ["Bash", "BashOutput", "KillShell", "WebFetch", "WebSearch"];
/** Read permits public web retrieval; headless CLI cannot answer its own permission prompt. */
/**
 * A read rule for the running agent's own package: its AGENTS.md, docs and references, i.e. the files its instructions
 * point to. A write (acceptEdits) or read run reads only inside its working folders, and nobody answers a headless
 * prompt. Production 2026-10-17, Yotube room: Motion Explainer Video Producer ran as a task-force write worker, and its
 * Reads of ~/.agentlas/agentlas-agent/motion-explainer-video-producer/docs/stage-guide.md and AGENTS.md came back
 * "requested permissions to read … but you haven't granted it yet". A codex worker at write reads them through its
 * sandbox. The rule is read only: the package is never added as a working folder, so the run cannot edit it.
 * Both forms of Claude's `//` absolute rule: POSIX `//Users/a/pkg`, and Windows `//c/Users/a/pkg` (Claude normalizes `C:\Users\a`
 * to `/c/Users/a` before matching: code.claude.com permissions, "Windows path normalization"). A Windows worker used to get
 * no rule at all and could not read its own package (round 3, runtime-tools 134).
 */
export function claudeAgentPackageReadRule(dir: string, platform: NodeJS.Platform = process.platform): string | null {
  if (/[(),]/.test(dir)) return null;
  if (platform === "win32") {
    // A drive path only. A UNC path is a network path (Claude asks about it whatever the rules say) and `C:\` alone would open the whole drive.
    const normalized = path.win32.normalize(dir);
    const match = /^([A-Za-z]):\\(.+)$/.exec(normalized);
    if (!match) return null;
    const rest = match[2].replace(/\\/g, "/").replace(/\/+$/, "");
    if (!rest || rest.split("/").includes("..")) return null;
    return `Read(//${match[1].toLowerCase()}/${rest}/**)`;
  }
  if (!dir.startsWith("/")) return null;
  return `Read(//${dir.replace(/^\/+/, "").replace(/\/+$/, "")}/**)`;
}

export function claudeAgentPackageReadRules(agentId: string | null | undefined, platform: NodeJS.Platform = process.platform): string[] {
  if (!agentId) return [];
  let dir: string | null = null;
  try {
    dir = (require("../agents/routes") as typeof import("../agents/routes")).getRoute(agentId)?.path ?? null;
    if (!dir) {
      const row = (require("../store/db") as typeof import("../store/db")).getDb()
        .prepare("SELECT slug FROM installed_agents WHERE id = ?").get(agentId) as { slug?: unknown } | undefined;
      if (typeof row?.slug === "string" && row.slug) dir = (require("../agents/files") as typeof import("../agents/files")).currentAgentFolderPath(row.slug);
    }
  } catch {
    dir = null;
  }
  if (!dir || !(platform === "win32" ? path.win32 : path.posix).isAbsolute(dir) || !(require("node:fs") as typeof import("node:fs")).existsSync(dir)) return [];
  const rule = claudeAgentPackageReadRule(dir, platform);
  return rule ? [rule] : [];
}

/**
 * Read rules for the skill text of the plugins the app itself installs (~/.agentlas/plugins/<slug>/skills and /references).
 * The router prompt points the model at those files ("open the skill by reading it", plugins/router-prompt.ts), but a
 * write (acceptEdits) or read run reads only inside its working folders and nobody answers a headless prompt: the Read came
 * back denied and the person was asked "Continue with full access?" for opening the app's own skill file (L2 M2-12, the
 * phone chat asking for a dinosaur picture). Read only and only these two folders: a plugin's `.state/` and its code stay
 * closed, and the plugin folder is never added as a working folder, so the run cannot edit it.
 */
export function claudeInstalledPluginReadRules(platform: NodeJS.Platform = process.platform): string[] {
  let root: string | null = null;
  try { root = (require("../plugins/materialize") as typeof import("../plugins/materialize")).installedPluginsRoot(); } catch { root = null; }
  if (!root) return [];
  const rules: string[] = [];
  for (const folder of ["skills", "references"]) {
    const rule = claudeAgentPackageReadRule((platform === "win32" ? path.win32 : path.posix).join(root, "*", folder), platform);
    if (rule) rules.push(rule);
  }
  return rules;
}

/**
 * The read-only tools of Agentlas's own Claude plugin (hephaestus, server "hephaestus-network"): status, search, memory reads and goal context.
 * A read or write run admits them up front: a headless run has nobody to answer the CLI's prompt, so "is this working?" stopped on two
 *
 */
export const AGENTLAS_PLUGIN_READ_ONLY_TOOLS: readonly string[] = [
  "agentlas_auth_status", "hephaestus_network_status", "hephaestus_search", "agentlas_tool_search", "agentlas_read_agent_file", "agentlas_resolve_plugins",
  "memory_search", "memory_get", "memory_timeline", "memory_crosscheck",
  "workforce_goal_context", "workforce_goal_runtime", "workforce_search_candidates", "workforce_expand_candidates", "workforce_validate_selection",
  "workforce_preflight_work_order", "workforce_validate_execution_receipt", "model_resolve_allocation", "goal_strategy",
].map((tool) => `mcp__plugin_hephaestus_hephaestus-network__${tool}`);

export function claudeAgentlasPluginReadTools(permission: RunnerRequest["permission"], opts: { browserOnly?: boolean; untrustedNoTools?: boolean } = {}): string[] {
  if (opts.browserOnly || opts.untrustedNoTools || permission === "full") return [];
  return permission === "read" || permission === "write" ? [...AGENTLAS_PLUGIN_READ_ONLY_TOOLS] : [];
}

export function claudeBuiltinPreAllowedTools(
  permission: RunnerRequest["permission"],
  opts: { browserOnly?: boolean; untrustedNoTools?: boolean } = {},
  platform: NodeJS.Platform = process.platform,
): string[] {
  if (opts.browserOnly || opts.untrustedNoTools) return [];
  if (permission === "read") return ["WebFetch", "WebSearch"];
  if (permission !== "write") return [];
  // Windows without Git Bash gives Claude a PowerShell tool instead of Bash. Like Bash it is admitted up front (nobody
  // answers a headless prompt) and, like Bash, the PreToolUse shell gate decides each call first.
  return platform === "win32" ? [...WRITE_MODE_PRE_ALLOWED_TOOLS, "PowerShell"] : [...WRITE_MODE_PRE_ALLOWED_TOOLS];
}


/**
 * 권한 칩 → claude 권한 플래그. **순수 함수다.**
 *
 * 모듈 밖으로 꺼내 둔 이유(2026-09-07): 이 판단이 러너 안쪽 지역 변수로만 살면,
 * "설치된 CLI 로 실제로 이 벡터가 아직 통하는가"를 재는 프로브가 그 벡터를 **베껴
 * 적을 수밖에 없다.** 베낀 사본은 러너가 바뀌어도 안 바뀌므로, 프로브가 초록인데
 * 제품은 막히는 상태가 만들어진다. 프로브는 이 함수를 그대로 부른다.
 */
/**
 * result.modelUsage 의 세션 누적 집계를 읽는 진단용 순수 함수.
 *
 *
 *   명령이 없어(detect.ts `no-list-concept:cli-aliases`) 우리가 보낼 수 있는 것은 벤더
 *   별칭 `opus|sonnet|haiku|fable` 뿐이고, 화면에도 그것만 보였다. 버전을 코드에 적어
 *   두면 벤더가 세대를 올리는 순간 거짓이 된다.
 *
 *   실측(2.1.263)한 result 이벤트:
 *     "modelUsage": { "claude-opus-5[1m]": { …토큰… } }
 *   대괄호 뒤는 컨텍스트 창 표식(1m)이라 잘라낸다. --resume 뒤 모델을 바꾸면
 *   이전 모델의 캐시 토큰이 더 커서 이번 턴 모델로 잘못 선택될 수 있다.
 *   이 집계는 실행 모델 영수증에 쓰지 않는다.
 *
 * @returns 모델 id, 못 읽으면 null(짐작하지 않는다)
 */
export function observedClaudeModelIdTs(modelUsage: unknown): string | null {
  if (!modelUsage || typeof modelUsage !== "object" || Array.isArray(modelUsage)) return null;
  let best: { id: string; tokens: number } | null = null;
  for (const [rawKey, value] of Object.entries(modelUsage as Record<string, unknown>)) {
    const id = String(rawKey).replace(/\[[^\]]*\]\s*$/, "").trim();
    if (!id || id.length > 128 || /[\s"']/.test(id)) continue;
    const usage = value && typeof value === "object" ? value as Record<string, unknown> : {};
    const tokens = ["inputTokens", "outputTokens", "cacheReadInputTokens", "cacheCreationInputTokens"]
      .reduce((sum, field) => sum + (typeof usage[field] === "number" ? usage[field] as number : 0), 0);
    if (!best || tokens > best.tokens) best = { id, tokens };
  }
  return best ? best.id : null;
}

/**
 * The context window Claude Code reported for this turn's model: `result.modelUsage[<model>].contextWindow`.
 *
 * Shape (SDK `ModelUsage`, embedded in the installed CLI 2.1.302 and claude-agent-sdk 0.3.293 sdk.d.ts):
 *   { inputTokens, outputTokens, cacheReadInputTokens, cacheCreationInputTokens, webSearchRequests, costUSD,
 *     contextWindow, maxOutputTokens, canonicalModel? } keyed by the model string the CLI used ("claude-opus-5[1m]").
 * The CLI fills contextWindow per request from its own model table and the account's opt-ins, so it is the window that
 * actually admits this session's requests (production 2026-10-17: autocompact at 967,014 tokens on "sonnet" = 1M).
 * Only the turn's root model counts (subagent models share the map; the map also carries earlier models after --resume).
 * null when the root model is unknown, not in the map, reported with two different windows, or 0 (crash/startup results
 * carry zeroed values): never a guess.
 */
export function claudeReportedContextWindowTs(modelUsage: unknown, turnModel: string | null): number | null {
  if (!turnModel || !modelUsage || typeof modelUsage !== "object" || Array.isArray(modelUsage)) return null;
  const windows = new Set<number>();
  for (const [rawKey, value] of Object.entries(modelUsage as Record<string, unknown>)) {
    if (String(rawKey).replace(/\[[^\]]*\]\s*$/, "").trim() !== turnModel) continue;
    const window = value && typeof value === "object" ? (value as { contextWindow?: unknown }).contextWindow : undefined;
    if (typeof window === "number" && Number.isSafeInteger(window) && window > 0) windows.add(window);
  }
  return windows.size === 1 ? windows.values().next().value ?? null : null;
}

/** Only root assistant messages emitted in this turn identify its actual model. */
export class ClaudeTurnModelTrackerTs {
  private readonly models = new Set<string>();

  observe(event: unknown): void {
    if (!event || typeof event !== "object" || Array.isArray(event)) return;
    const value = event as {
      type?: unknown;
      parent_tool_use_id?: unknown;
      isSidechain?: unknown;
      message?: { model?: unknown; content?: unknown };
    };
    if (value.type !== "assistant" || value.parent_tool_use_id != null || value.isSidechain === true) return;
    if (!Array.isArray(value.message?.content) || typeof value.message?.model !== "string") return;
    const model = value.message.model.replace(/\[[^\]]*\]\s*$/, "").trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,127}$/.test(model)) return;
    this.models.add(model);
  }

  get observedModel(): string | null {
    // A mixed-model root turn has no single truthful label. Never choose the
    // largest result.modelUsage entry: it can include earlier resumed turns.
    return this.models.size === 1 ? this.models.values().next().value ?? null : null;
  }
}

/**
 * The scratch folders a headless Claude write run may write besides its working folder: the CLI's own per-user scratch
 * folder (`claude-<uid>` / `claude`) inside each temp root, and the product's sandbox npm cache. Never a whole temp root:
 * `--add-dir /tmp` made every file under /tmp (a person's own folder there, /private/tmp/<anything>) writable with no card
 * and no grant (L4 D22, 2026-11-20, work chat 2d79dbbb: Write of /private/tmp/l4-desk/outside/meal-plan.md). Codex
 * already refuses the same wall (sandbox-tool-cache.ts: "never /tmp, never the real TMPDIR"); this is the Claude sibling.
 * A write outside these and the working folder is refused by the CLI, which the room reads as the permission boundary
 * (card or grant), not silently allowed.
 */
export function claudeScratchDirs(opts: { tmpdir?: string; uid?: number | null; npmCache?: string } = {}): string[] {
  const uid = opts.uid === undefined ? (typeof process.getuid === "function" ? process.getuid() : null) : opts.uid;
  const names = uid === null ? ["claude"] : [`claude-${uid}`, "claude"];
  const roots = new Set<string>();
  for (const root of [opts.tmpdir ?? os.tmpdir(), "/tmp"]) {
    if (root && path.isAbsolute(root)) roots.add(root.replace(/[\\/]+$/, ""));
  }
  const dirs = new Set<string>();
  for (const root of roots) for (const name of names) dirs.add(path.join(root, name));
  const cache = opts.npmCache ?? sandboxNpmCacheDir();
  if (cache && path.isAbsolute(cache)) dirs.add(cache);
  return [...dirs];
}

/** 헤드리스 쓰기 실행에 허용하는 임시 폴더 — Claude CLI 자체 스크래치(claude-<uid>)와 제품 npm 캐시만(통째 /tmp 아님). */
export function claudeScratchDirArgs(): string[] {
  const dirs = claudeScratchDirs();
  for (const dir of dirs) {
    // An --add-dir that does not exist is dropped by the CLI; our own scratch folders are created (0700) so the grant holds.
    try { require("node:fs").mkdirSync(dir, { recursive: true, mode: 0o700 }); } catch { /* the run keeps the narrower wall */ }
  }
  return dirs.flatMap((dir) => ["--add-dir", dir]);
}

export function claudePermissionArgs(
  permission: RunnerRequest["permission"],
  opts: { browserOnly?: boolean; untrustedNoTools?: boolean } = {},
): string[] {
  if (opts.browserOnly || opts.untrustedNoTools) return [];
  if (permission === "full") return ["--permission-mode", "bypassPermissions"];
  if (permission === "write") {
    // 쓰기 실행은 프로젝트 폴더 밖 임시 파일(/tmp/claude-<uid>/…, TMPDIR)을 쓰려다 "requested permissions
    // to write … but you haven't granted it yet" 로 헤드리스 거절을 맞았다(실측 2026-09-13,

    return ["--permission-mode", "acceptEdits", ...claudeScratchDirArgs()];
  }
  return ["--disallowed-tools", ...READ_ONLY_DENIED_TOOLS];
}

/**
 * Claude merges sandbox paths from every settings source. A project or user
 * setting can therefore silently widen a task worker beyond its assigned cwd.
 * Write turns load no ambient settings and receive one Main-authored settings
 * object containing both the strict OS sandbox and, when present, the exact
 * PreToolUse hook. Passing two --settings flags is unsafe because Claude keeps
 * only the latter object.
 */
export async function claudeExecutionSettings(req: RunnerRequest): Promise<string | null> {
  // A full-access run of a Work handed over by a hand-off row keeps its full access but gets the shell delete gate alone (no sandbox, no launch guard): its deletes are asked on the row.
  const remoteRowShell = remoteRowShellGateWanted(req);
  // The OS scheduler gate (os-scheduler-gate-hook.ts) is on every run that has a shell, write or full access: no run puts a job in launchd / cron / systemd / a Windows task.
  const schedulerGateWanted = (req.permission === "write" || req.permission === "full") && !req.browserOnly && !req.untrustedNoTools && !req.minimalObservation;
  if (req.permission !== "write" && !remoteRowShell && !schedulerGateWanted) return req.toolBrokerSettingsPath ?? null;

  let hooks: unknown;
  if (req.toolBrokerSettingsPath) {
    if (!path.isAbsolute(req.toolBrokerSettingsPath)) {
      throw new Error("claude_tool_broker_settings_invalid");
    }
    const before = await fs.lstat(req.toolBrokerSettingsPath);
    if (!before.isFile() || before.isSymbolicLink() || before.size > 32_768) {
      throw new Error("claude_tool_broker_settings_invalid");
    }
    const raw = await fs.readFile(req.toolBrokerSettingsPath, "utf8");
    const after = await fs.lstat(req.toolBrokerSettingsPath);
    if (
      before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size ||
      before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs
    ) {
      throw new Error("claude_tool_broker_settings_changed");
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (
      !parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
      JSON.stringify(Object.keys(parsed)) !== JSON.stringify(["hooks"]) ||
      !parsed.hooks || typeof parsed.hooks !== "object" || Array.isArray(parsed.hooks)
    ) {
      throw new Error("claude_tool_broker_settings_invalid");
    }
    hooks = parsed.hooks;
  }

  const schedulerGate = schedulerGateWanted ? osSchedulerGateHook() : null;
  if (schedulerGateWanted && !schedulerGate) throw new Error("claude_os_scheduler_gate_missing");
  if (remoteRowShell) {
    const remoteDeleteGate = shellDeleteGateHook();
    if (!remoteDeleteGate) throw new Error("claude_write_shell_delete_gate_missing");
    const remoteBrokerHooks = hooks && typeof hooks === "object" && !Array.isArray(hooks) ? hooks as Record<string, unknown> : {};
    const remotePreToolUse = Array.isArray(remoteBrokerHooks.PreToolUse) ? remoteBrokerHooks.PreToolUse as unknown[] : [];
    return JSON.stringify({ hooks: { ...remoteBrokerHooks, PreToolUse: [...remotePreToolUse, ...(schedulerGate ? [schedulerGate] : []), remoteDeleteGate] } });
  }
  if (req.permission !== "write") {
    // Full access: no sandbox, no launch guard, no delete card (O29) - the scheduler gate alone, beside the tool broker's own hooks.
    const fullBrokerHooks = hooks && typeof hooks === "object" && !Array.isArray(hooks) ? hooks as Record<string, unknown> : {};
    const fullPreToolUse = Array.isArray(fullBrokerHooks.PreToolUse) ? fullBrokerHooks.PreToolUse as unknown[] : [];
    return JSON.stringify({ hooks: { ...fullBrokerHooks, PreToolUse: [...fullPreToolUse, schedulerGate] } });
  }
  /*
   * 런처 관문(2026-09-14, 페르소나 라운드 2 재시험): seatbelt 는 `open`·osascript·launchctl 같은 OS 런처가
   * 샌드박스 밖에 프로세스를 만드는 것을 막지 못한다(실측: .command 를 open → 터미널 앱이 에뮬레이터를 띄움,
   * 승격 0건). 쓰기 실행은 그런 Bash 호출을 실행 전에 거부하고, 거부문이 승격 요청으로 이어진다.
   * 관문 스크립트가 없으면 쓰기 실행을 시작하지 않는다 — 관문 없이 "샌드박스"라고 부르는 것이 그 구멍이다.
   */
  const launchGuard = writeSandboxLaunchGuardHook();
  if (!launchGuard) throw new Error("claude_write_sandbox_launch_guard_missing");
  // Windows has no OS sandbox: the shell gate is the only boundary on shell calls, so a write run whose gate cannot run
  // (no PowerShell to host it) does not start.
  if (process.platform === "win32" && !windowsShellGateHostAvailable(req.env ?? process.env)) {
    throw new Error("claude_windows_shell_gate_unavailable");
  }
  // The delete gate: a shell command that deletes asks the owner's card first (shell-delete-gate.ts). Without its script the run does not start.
  const deleteGate = shellDeleteGateHook();
  if (!deleteGate) throw new Error("claude_write_shell_delete_gate_missing");
  const brokerHooks = hooks && typeof hooks === "object" && !Array.isArray(hooks) ? hooks as Record<string, unknown> : {};
  const brokerPreToolUse = Array.isArray(brokerHooks.PreToolUse) ? brokerHooks.PreToolUse as unknown[] : [];
  const mergedHooks = { ...brokerHooks, PreToolUse: [...brokerPreToolUse, ...(schedulerGate ? [schedulerGate] : []), launchGuard, deleteGate] };
  const encoded = JSON.stringify({
    ...claudeWorkspaceSandboxSettings(),
    hooks: mergedHooks,
  });
  if (Buffer.byteLength(encoded, "utf8") > 40_960) {
    throw new Error("claude_execution_settings_too_large");
  }
  return encoded;
}

/**
 *
 * `"language": "korean"` 은 CLI 가 시스템 수준에 넣어서 프롬프트를 이긴다(실측 2026-09-14, claude 2.1.270). 그래서
 * 제품 실행은 그 값을 빈 문자열로 덮는다 — 2.1.296 실측: 덮지 않으면 영어 질문에도 한국어, "" 이면 질문 언어 그대로.
 * --settings 는 두 번 주면 뒤의 것만 남으므로(위 claudeExecutionSettings 주석) 기존 설정 객체에 language 만 합친다.
 */
/**
 * The user's own Claude instruction files, left out of every product run (owner decision 2026-10-06, all users:
 * personal coding rules must not drive product agents). `~/.claude/CLAUDE.md` and the user rules folder are the
 * person's rules for their own sessions — on this machine they made product agents answer "**[Hope]**" and follow
 * a git-commit policy. `claudeMdExcludes` drops only these files: the user's settings, plugins, hooks and sign-in
 * stay, and a project's own CLAUDE.md still applies. Measured (claude 2.x, -p): with the default sources the model
 * quotes the "**[Hope]**" prefix; with this exclusion it reports none. (Codex: codex-product-home.ts.)
 */
export function personalClaudeInstructionFiles(env: NodeJS.ProcessEnv = process.env): string[] {
  const configDir = path.resolve(env.CLAUDE_CONFIG_DIR || path.join(cliUserHome(env), ".claude"));
  return [path.join(configDir, "CLAUDE.md"), path.join(configDir, "rules", "**", "*.md")];
}

export function withoutPersonalClaudeInstructions(settings: string, env: NodeJS.ProcessEnv = process.env): string {
  const base = JSON.parse(settings) as Record<string, unknown>;
  const existing = Array.isArray(base.claudeMdExcludes) ? base.claudeMdExcludes.filter((item): item is string => typeof item === "string") : [];
  return JSON.stringify({ ...base, claudeMdExcludes: [...new Set([...existing, ...personalClaudeInstructionFiles(env)])] });
}

export async function withProductReplyLanguage(settings: string | null, _locale?: RunnerRequest["locale"]): Promise<string> {
  // "language": "korean" would still force Korean, so the product run clears it. Measured (claude 2.1.296, personal
  // setting korean): unset → an English question answered in Korean; "" → English for English, Korean for Korean.
  const language = "";
  let base: Record<string, unknown> = {};
  if (settings) {
    const trimmed = settings.trim();
    const raw = trimmed.startsWith("{") ? trimmed : await fs.readFile(trimmed, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("claude_execution_settings_invalid");
    base = parsed as Record<string, unknown>;
  }
  const encoded = JSON.stringify({ ...base, language });
  if (Buffer.byteLength(encoded, "utf8") > 40_960) throw new Error("claude_execution_settings_too_large");
  return encoded;
}

function isCanonicalAgentAppInlineMcpConfig(value: string | undefined): boolean {
  if (!value || !value.startsWith('{"mcpServers":') || /[\r\n\0]/.test(value) ||
      Buffer.byteLength(value, "utf8") > 4_096) return false;
  try {
    const parsed = JSON.parse(value) as { mcpServers?: Record<string, unknown> };
    if (JSON.stringify(parsed) !== value || !parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
        JSON.stringify(Object.keys(parsed)) !== JSON.stringify(["mcpServers"]) ||
        !parsed.mcpServers || typeof parsed.mcpServers !== "object" || Array.isArray(parsed.mcpServers) ||
        JSON.stringify(Object.keys(parsed.mcpServers)) !== JSON.stringify(["agentlas-time"])) return false;
    const entry = parsed.mcpServers["agentlas-time"] as {
      command?: unknown;
      args?: unknown;
      env?: unknown;
    };
    if (!entry || typeof entry !== "object" || Array.isArray(entry) ||
        JSON.stringify(Object.keys(entry).sort()) !== JSON.stringify(["args", "command", "env"]) ||
        typeof entry.command !== "string" || !Array.isArray(entry.args) ||
        entry.args.some((arg) => typeof arg !== "string") ||
        !entry.env || typeof entry.env !== "object" || Array.isArray(entry.env)) return false;
    const env = entry.env as Record<string, unknown>;
    return isAuthenticSystemTimeMcpLaunch(entry.command, entry.args as string[]) &&
      JSON.stringify(Object.keys(env)) === JSON.stringify(["ELECTRON_RUN_AS_NODE"]) &&
      env.ELECTRON_RUN_AS_NODE === "1";
  } catch {
    return false;
  }
}

async function inspectWorkforceMcpConfig(req: RunnerRequest): Promise<{
  bytes: string;
  serverConfigKeys: string[];
} | null> {
  const grant = req.workforceRuntimeToolGrant;
  if (!grant || grant.grantedToolIds.length === 0) return null;
  if (
    !req.untrustedNoTools ||
    !req.mcpConfigPath ||
    !path.isAbsolute(req.mcpConfigPath) ||
    JSON.stringify(req.mcpAllowedTools) !== JSON.stringify(grant.grantedToolIds) ||
    JSON.stringify(req.untrustedAllowedMcpTools) !== JSON.stringify(grant.grantedToolIds)
  ) return null;
  try {
    const before = await fs.lstat(req.mcpConfigPath);
    if (!before.isFile() || before.isSymbolicLink()) return null;
    const bytes = await fs.readFile(req.mcpConfigPath, "utf8");
    const after = await fs.lstat(req.mcpConfigPath);
    if (
      before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size ||
      before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs
    ) return null;
    const digest = `sha256:${crypto.createHash("sha256").update(bytes, "utf8").digest("hex")}`;
    if (digest !== grant.canonicalConfigSha256) return null;
    const parsed = JSON.parse(bytes) as { mcpServers?: Record<string, unknown> };
    if (
      !parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
      JSON.stringify(Object.keys(parsed)) !== JSON.stringify(["mcpServers"]) ||
      !parsed.mcpServers || typeof parsed.mcpServers !== "object" || Array.isArray(parsed.mcpServers)
    ) return null;
    const serverConfigKeys = Object.keys(parsed.mcpServers).sort();
    if (JSON.stringify(serverConfigKeys) !== JSON.stringify([...grant.expectedServerConfigKeys].sort())) return null;
    if (grant.grantedToolIds.some((toolId) => !serverConfigKeys.some((key) => toolId.startsWith(`mcp__${key}__`)))) {
      return null;
    }
    return { bytes, serverConfigKeys };
  } catch {
    return null;
  }
}

/**
 * The invocation's MCP servers for a resident swap: the config Main wrote (a file path, or the canonical inline JSON),
 * its grant identity (claudeMcpGrantDigest) and the digest of its bytes. null when it cannot be read as `{mcpServers}`;
 * the pool key then keeps the per-path identity and nothing is reused.
 */
async function readClaudeMcpServers(config: string): Promise<{ servers: Record<string, unknown>; grant: string; digest: string } | null> {
  try {
    const bytes = config.trimStart().startsWith("{") ? config : await fs.readFile(config, "utf8");
    const parsed = JSON.parse(bytes) as { mcpServers?: unknown };
    const servers = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed.mcpServers : undefined;
    if (!servers || typeof servers !== "object" || Array.isArray(servers)) return null;
    if (Object.values(servers).some((entry) => !entry || typeof entry !== "object" || Array.isArray(entry))) return null;
    return { servers: servers as Record<string, unknown>, grant: claudeMcpGrantDigest(servers as Record<string, unknown>),
      digest: crypto.createHash("sha256").update(bytes, "utf8").digest("hex") };
  } catch {
    return null;
  }
}

async function materializeWorkforceMcpConfig(bytes: string): Promise<{ arg: string; cleanup: () => void }> {
  const file = path.join(os.tmpdir(), `agentlas-workforce-mcp-${process.pid}-${crypto.randomUUID()}.json`);
  await fs.writeFile(file, bytes, { encoding: "utf8", mode: 0o600, flag: "wx" });
  if (process.platform !== "win32") await fs.chmod(file, 0o600);
  return {
    arg: file,
    cleanup: () => { void fs.unlink(file).catch(() => {}); },
  };
}

function stripAgentAppMcpSecretAliases(env: NodeJS.ProcessEnv | undefined): NodeJS.ProcessEnv | undefined {
  if (!env) return env;
  return Object.fromEntries(
    Object.entries(env).filter(([key]) => !AGENT_APP_MCP_SECRET_ALIAS_RE.test(key)),
  );
}

async function materializeWindowsAgentAppMcpConfig(
  bin: string,
  inlineConfig: string,
): Promise<{ arg: string; cleanup: () => void }> {
  if (process.platform !== "win32" || !/\.cmd$/i.test(bin)) {
    return { arg: inlineConfig, cleanup: () => {} };
  }
  // cmd.exe has an 8,191-character command-line ceiling. JSON quoting can
  // exceed it even while the canonical config itself remains under 4 KiB.
  // Snapshot the already validated in-memory bytes into a new private folder;
  // never pass the mutable preflight path that Main originally re-opened.
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "agentlas-claude-mcp-"));
  const file = path.join(dir, "mcp.json");
  let removed = false;
  const cleanup = () => {
    if (removed) return;
    // The init receipt and process close can both request cleanup. Let each
    // call retry independently so a transient Windows reader lock at init
    // cannot strand the snapshot after the CLI exits.
    void fs.rm(dir, {
      recursive: true,
      force: true,
      maxRetries: process.platform === "win32" ? 8 : 2,
      retryDelay: 125,
    }).then(() => { removed = true; }).catch(() => {});
  };
  try {
    await fs.chmod(dir, 0o700).catch(() => {});
    const handle = await fs.open(file, "wx", 0o600);
    try {
      await handle.writeFile(inlineConfig, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    if (await fs.readFile(file, "utf8") !== inlineConfig) {
      throw new Error("Agent App MCP dispatch snapshot mismatch.");
    }
    return { arg: file, cleanup };
  } catch (error) {
    cleanup();
    throw error;
  }
}

const CANDIDATES = [
  // Windows: `.cmd`/`.exe`를 bare `claude`보다 먼저 시도한다. bare `claude`는
  // cross-spawn이 PATHEXT로 해석하다 `claude.ps1`을 잡으면 PowerShell 실행정책
  // (Restricted/RemoteSigned)에 막혀 감지가 실패한다 — 정작 claude 자체는 정상(exit 0)인데도.
  // `.cmd` 심은 cmd.exe로 실행돼 실행정책과 무관하고, `.exe`는 네이티브 인스톨러 산출물이다.
  ...(process.platform === "win32"
    ? [
        "claude.cmd", // PATH의 npm .cmd 심 (실행정책 무관)
        "claude.exe", // 네이티브 인스톨러 exe
        path.join(process.env.APPDATA ?? "", "npm", "claude.cmd"),
        path.join(process.env.LOCALAPPDATA ?? "", "npm", "claude.cmd"),
        path.join(os.homedir(), ".local", "bin", "claude.exe"),
        path.join(os.homedir(), ".local", "bin", "claude.cmd"),
      ]
    : []),
  "claude",
  path.join(os.homedir(), ".local/bin/claude"), // 네이티브 인스톨러 기본 위치
  path.join(os.homedir(), ".agentlas/npm/bin/claude"), // 앱이 설치한 유저 prefix (sudo 불필요)
  path.join(os.homedir(), ".claude/local/claude"),
  "/opt/homebrew/bin/claude",
  "/usr/local/bin/claude",
];

export interface ClaudeCodeProbe {
  path: string;
  version: string;
}

export async function probeClaudeCode(): Promise<ClaudeCodeProbe | null> {
  let found: CliExecutableIdentity | null;
  try { found = getExecutable(); } catch { return null; }
  if (!found) return null;
  const version = (await probeCliVersion(found.executable)) ?? "unknown";
  return { path: found.executable, version };
}

function getExecutable(source?: string, cwd = process.cwd(), env = process.env): CliExecutableIdentity | null {
  const childEnv = withCliPath(env);
  for (const bin of source ? [source] : [...nativeCliCandidates("claude-code"), ...CANDIDATES]) {
    const identity = observeCliExecutableIdentity({ bin, cwd, env: childEnv });
    if (identity) return identity;
  }
  return null;
}

type ClaudeExecutableCapabilities = {
  /** This executable refused the mcp_set_servers control request: a resident keeps its per-invocation MCP config identity. */
  mcpSwapUnsupported?: boolean;
  efforts?: Array<{ id: string; label: string }>;
  effortRead?: Promise<Array<{ id: string; label: string }>>;
};
const executableCapabilities = new Map<string, ClaudeExecutableCapabilities>();
function capabilitiesFor(identity: CliExecutableIdentity): ClaudeExecutableCapabilities {
  let capabilities = executableCapabilities.get(identity.generation);
  if (!capabilities) {
    capabilities = {};
    executableCapabilities.set(identity.generation, capabilities);
    if (executableCapabilities.size > 128) executableCapabilities.delete(executableCapabilities.keys().next().value!);
  }
  return capabilities;
}

// ── 작업량(effort) 자동 동기화 ─────────────────────────────
// 하드코딩 대신 `claude --help`를 파싱해 이 CLI 버전이 실제 지원하는 --effort 레벨만 노출한다.
// CLI가 업데이트돼 레벨이 바뀌면 자동 반영. --effort 자체가 없으면 빈 배열(=작업량 미지원).
function effortLabel(id: string): string {
  return id
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function runClaudeHelp(bin: string, timeoutMs = 4000): Promise<string | null> {
  return new Promise((resolve) => {
    let out = "";
    let settled = false;
    const finish = (ok = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(ok ? out : null);
    };
    const child = spawnCli(bin, ["--help"], { stdio: ["ignore", "pipe", "pipe"] });
    const timer = setTimeout(() => {
      child.kill();
      finish();
    }, timeoutMs);
    const outDecoder = new StringDecoder("utf8");
    child.stdout?.on("data", (c: Buffer) => (out += outDecoder.write(c)));
    child.on("error", () => finish());
    child.on("close", (code) => finish(code === 0));
  });
}

function parseEffortChoices(help: string): string[] {
  // Parse the choices printed by the installed CLI instead of assuming a version-specific set.
  const m = help.match(/--effort[\s\S]{0,240}?\(([a-z0-9, ]+)\)/i);
  if (!m) return [];
  return m[1]
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Cache successful help only for the measured executable generation. */
export async function probeClaudeEfforts(): Promise<Array<{ id: string; label: string }>> {
  let identity: CliExecutableIdentity | null;
  try { identity = getExecutable(); } catch { return []; }
  if (!identity) return [];
  const capabilities = capabilitiesFor(identity);
  if (capabilities.efforts) return capabilities.efforts.map((item) => ({ ...item }));
  if (capabilities.effortRead) return capabilities.effortRead;
  const started = (async () => {
    const help = await runClaudeHelp(identity.executable);
    let current: CliExecutableIdentity | null;
    try { current = getExecutable(); } catch { return []; }
    if (!help?.trim() || !current || current.generation !== identity.generation) return [];
    const efforts = parseEffortChoices(help).map((id) => ({ id, label: effortLabel(id) }));
    capabilities.efforts = efforts;
    return efforts.map((item) => ({ ...item }));
  })();
  capabilities.effortRead = started;
  try { return await started; }
  finally { if (capabilities.effortRead === started) capabilities.effortRead = undefined; }
}

function flattenHistory(req: RunnerRequest): string {
  // CLI는 단일 turn — 이전 대화를 연속성 프레이밍과 함께 user 메시지에 inline으로 prepend.
  // 컨텍스트 예산을 넘길 때만 오래된 턴이 다이제스트로 접힌다(그 외 원문 유지).
  if (req.history.length === 0) return req.userPrompt;
  const { block } = renderConversationContext(req.history, req.locale, cliHistoryContextTokens(KIND, req.model));
  return [block, "", tStatus(req.locale, "histThis"), req.userPrompt].join("\n");
}

/**
 * 세션 지문 — 안정 시드(sessionFingerprintSeed)가 있으면 시드만 해시한다. 시드가 곧
 * 세션 정체성의 전부다: 모델/effort/권한은 매 호출 CLI 인자로 다시 적용되므로 세션을
 * 가를 이유가 없고, 지문에 섞으면 칩 하나 바꿀 때마다 대화 연속성이 끊긴다
 * (2026-07-16 세션유지 사고 — 턴마다 fingerprint_changed로 세션 전멸).
 * 시드가 없는 레거시 호출만 시스템 프롬프트 전체 해시로 폴백한다.
 * Build처럼 runtimeSessionId를 직접 넘기는 표면은 호출자가 세션 수명을 관리한다.
 */
/*
 * ★Owner decision 2026-09-07 — a conversation survives a model change.
 *
 * The model used to be part of session identity, on the reasoning that a session belongs to the
 * model that created it. The reasoning is sound and the result was not: a usage limit that moved
 * the run to another model, or the person simply picking a different one, threw the CLI session
 * away. A fresh session receives only the conversation text, so everything the CLI actually held
 * -- files it had read, what its tools returned, the plan it was working from -- was gone, while
 * the transcript on screen stayed continuous and hid it.
 *
 * These CLIs take the model as a per-call argument; the thread is not bound to it. So the model
 * leaves the identity. A different executable still starts a new session, because that genuinely
 * is a different conversation.
 */
function systemFingerprint(req: RunnerRequest, executableFingerprint: string): string {
  // Model selection is per turn. The native conversation survives an in-process
  // set_model (verified against the installed stream-json CLI), and a dead
  // resident still resumes by session id with the next requested model.
  if (req.sessionFingerprintSeed) {
    return crypto
      .createHash("sha256")
      .update("seed.v3\0")
      .update(executableFingerprint).update("\0")
      .update(req.sessionFingerprintSeed)
      .digest("hex");
  }
  return crypto
    .createHash("sha256")
    .update(executableFingerprint).update("\0")
    .update(req.systemPrompt)
    .update("\0")
    .update(req.locale)
    .update("\0")
    .update(req.permission ?? "")
    .update("\0")
    .update(req.forceSurface ? "force-surface" : "normal")
    .update("\0")
    .update(req.effort ?? "")
    // The system `ask:` module is left out for RunnerRequest.unattendedNoAsk (team workers): a thread seeded with it is another conversation.
    .update(req.unattendedNoAsk ? "\0unattended-no-ask" : "")
    .digest("hex");
}


/**
 * True when a stream-json line has a protocol shape this adapter understands: assistant/user messages carrying
 * content, a stream_event with a typed inner event, a rate-limit event with info, or a system/result line whose
 * subtype / is_error are the documented types. Well-formed JSON of the wrong shape is NOT an event.
 */
export function claudeStreamEventRecognizedTs(ev: unknown): boolean {
  if (!ev || typeof ev !== "object" || Array.isArray(ev)) return false;
  const e = ev as { type?: unknown; subtype?: unknown; is_error?: unknown; message?: unknown; event?: unknown; rate_limit_info?: unknown };
  switch (e.type) {
    case "assistant":
    case "user": {
      const content = e.message && typeof e.message === "object" ? (e.message as { content?: unknown }).content : undefined;
      return Array.isArray(content) || typeof content === "string";
    }
    case "stream_event":
      return Boolean(e.event) && typeof e.event === "object" && typeof (e.event as { type?: unknown }).type === "string";
    case "rate_limit_event":
      return Boolean(e.rate_limit_info) && typeof e.rate_limit_info === "object";
    case "system":
      return typeof e.subtype === "string";
    case "result":
      return typeof e.subtype === "string" || typeof e.is_error === "boolean";
    default:
      return false;
  }
}

/**
 * claude stream-json 이벤트 하나에서 실패 표식을 읽는다 — 순수 함수(게이트가 픽스처 주입).
 * 실측 스트림(2026-08-06): rate_limit_event(status:rejected) → assistant(error:"rate_limit")
 * → result(is_error:true, api_error_status:429). 종료코드는 가변 — 이벤트가 진실.
 */
/**
 * The assistant message's typed `error` (Agent SDK SDKAssistantMessageError, 2.1.301): provider-wide sign-in and quota
 * refusals become the same typed kinds as the measured auth and rate-limit markers; every other value keeps "exit" with
 * the provider's own code, so no failure class gains a new fallback path.
 */
const CLAUDE_ASSISTANT_ERROR_KIND: Record<string, RunnerFailure["kind"]> = {
  authentication_failed: "auth",
  oauth_org_not_allowed: "auth",
  verification_required: "auth",
  cloud_credential_error: "auth",
  // Request throttling. An exhausted subscription window arrives first as rate_limit_event "rejected" (quota, below),
  // and that earlier marker is kept over this echo.
  rate_limit: "rate_limit",
  billing_error: "quota",
};

/** A provider machine code is kept only when it is identifier-shaped and bounded (RunnerFailure.providerCode). */
function claudeProviderCode(value: unknown): string | undefined {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/.test(value) ? value : undefined;
}

/** Short owner-language lead for a terminal error; the provider's own words follow it unchanged. */
function claudeErrorLead(code: string | undefined, locale: string | undefined): string {
  const ko = locale === "ko";
  switch (code) {
    case "prompt_too_long": return ko ? "대화가 모델이 받을 수 있는 길이를 넘었습니다" : "The conversation is longer than the model accepts";
    case "model_error": return ko ? "모델이 오류로 답을 끝냈습니다" : "The model ended its answer with an error";
    case "api_error": return ko ? "Claude API 오류로 턴이 끝났습니다" : "The turn ended on a Claude API error";
    case "max_turns": case "error_max_turns": return ko ? "턴 수 한도에 닿았습니다" : "The turn limit was reached";
    case "budget_exhausted": case "error_max_budget_usd": return ko ? "예산 한도에 닿았습니다" : "The budget limit was reached";
    case "structured_output_retry_exhausted": case "error_max_structured_output_retries":
      return ko ? "구조화 답 재시도를 모두 썼습니다" : "Structured answer retries were used up";
    case "turn_setup_failed": return ko ? "Claude Code가 턴을 시작하지 못했습니다" : "Claude Code could not start the turn";
    default: return ko ? "Claude Code가 오류로 턴을 끝냈습니다" : "Claude Code ended the turn with an error";
  }
}

export function claudeFailureFromEventTs(
  ev: { type?: string; subtype?: string; error?: unknown; is_error?: boolean; result?: unknown; terminal_reason?: string;
        errors?: unknown; api_error_status?: number | null; rate_limit_info?: { status?: string; resetsAt?: number; errorCode?: string };
        startup_failure_reason?: unknown },
  finalText: string,
  prior: RunnerFailure | null,
  locale?: string,
): RunnerFailure | null {
  if (ev.error === "authentication_failed") {
    return {
      kind: "auth",
      message: "authentication_failed",
      providerCode: "authentication_failed",
      runtime: "claude",
      source: "marker",
    };
  }
  if (ev.type === "assistant" && typeof ev.error === "string" && CLAUDE_ASSISTANT_ERROR_KIND[ev.error]) {
    // Keep an earlier, more specific marker (a rate-limit event with its reset hint) over this message-level echo; the
    // subscription window's rejection (quota) stays quota when the assistant echoes rate_limit.
    if (prior?.source === "marker" && (prior.kind === CLAUDE_ASSISTANT_ERROR_KIND[ev.error]
      || (ev.error === "rate_limit" && prior.kind === "quota"))) return prior;
    return { kind: CLAUDE_ASSISTANT_ERROR_KIND[ev.error]!, message: ev.error, providerCode: ev.error, runtime: "claude", source: "marker",
      ...(prior?.retryAfterHint ? { retryAfterHint: prior.retryAfterHint } : {}) };
  }
  // The subscription's usage window rejected the request: an exhausted plan until resetsAt (quota), not throttling.
  if (ev.type === "rate_limit_event" && ev.rate_limit_info?.status === "rejected") {
    return {
      // A model that needs paid usage credits (the CLI's errorCode "credits_required") refuses only that model: the subscription window
      // itself is not used up, so the code says so and the retry store keeps the wait on that model (store/runtime-retry.ts scope).
      kind: "quota", message: "Claude rate limit rejected",
      providerCode: ev.rate_limit_info.errorCode === MODEL_REQUIRES_CREDITS_CLI_CODE ? MODEL_REQUIRES_CREDITS_CODE : "rate_limit_rejected",
      runtime: "claude", source: "marker",
      ...(typeof ev.rate_limit_info.resetsAt === "number"
        ? { retryAfterHint: new Date(ev.rate_limit_info.resetsAt * 1000).toISOString() }
        : {}),
    };
  }
  if (ev.type === "result" && ev.is_error === true) {
    // A terminal API envelope is less specific than an observed provider cause.
    // Preserve auth, rate-limit and other explicit failures across that envelope.
    if (prior?.source === "marker" && prior.kind !== "exit") {
      // The rate-limit event supplies only a placeholder. A matching terminal
      // 429 may add the provider's explanation without replacing its cause or reset hint.
      if ((prior.kind === "quota" || prior.kind === "rate_limit") && (prior.message === "Claude rate limit rejected" || prior.message === prior.providerCode)
        && ev.api_error_status === 429 && typeof ev.result === "string" && ev.result.trim()) {
        return { ...prior, message: ev.result.trim().slice(0, 2000) };
      }
      return prior;
    }
    // Error results (error_during_execution, error_max_turns, …) carry `errors[]` and no `result` (probe 2.1.301).
    const providerText = typeof ev.result === "string" && ev.result.trim() ? ev.result.trim()
      : Array.isArray(ev.errors) ? ev.errors.filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
        .map((item) => item.trim()).join("; ") : "";
    // A known startup refusal names its own cause (CLI 2.1.302 startup_failure_reason: session_held_by_background,
    // cwd_unavailable, ...): that typed reason is the provider code, never the generic error_during_execution envelope.
    const startupReason = claudeProviderCode(ev.startup_failure_reason);
    const code = startupReason
      ?? claudeProviderCode(ev.terminal_reason && ev.terminal_reason !== "completed" ? ev.terminal_reason : undefined)
      ?? claudeProviderCode(ev.subtype && ev.subtype !== "success" ? ev.subtype : undefined)
      ?? (typeof ev.api_error_status === "number" ? `api_error_${ev.api_error_status}` : undefined)
      ?? prior?.providerCode;
    const lead = claudeErrorLead(startupReason ? "turn_setup_failed" : code, locale);
    const message = `${lead}${code ? ` (${code})` : ""}${providerText ? `: ${providerText}` : ""}`.slice(0, 2000);
    // A 5xx (529 overloaded, 503, 500 ...) is the provider's outage: the shared server-failure code every runner uses, so it gets the
    // same short continuation as on codex or an API lane (shared/transient-provider-failure.ts). It was a plain exit before.
    const serverFailure = typeof ev.api_error_status === "number" ? serverFailureCodeForStatus(ev.api_error_status) : null;
    return {
      // A bare 429 with no window rejection before it is request throttling (rate_limit), retried after its reset hint.
      kind: ev.api_error_status === 429 ? "rate_limit"
        : serverFailure ? "unavailable"
        : /not logged in|please run \/login/i.test(finalText) ? "auth"
        : "exit",
      message, runtime: "claude",
      ...(ev.api_error_status === 429 ? { providerCode: code ?? "api_error_429" } : serverFailure ? { providerCode: serverFailure } : code ? { providerCode: code } : {}),
      source: ev.api_error_status !== 429 && /not logged in|please run \/login/i.test(finalText) ? "heuristic" : "marker",
      ...(prior?.retryAfterHint ? { retryAfterHint: prior.retryAfterHint } : {}),
    };
  }
  return prior;
}

/** Result origins (SDKMessageOrigin kinds) raised by work that is not the owner's turn. */
const CLAUDE_BACKGROUND_ORIGINS = new Set(["task-notification", "observer", "observer-activity", "coordinator"]);
/** A result or frame the CLI attributes to background work (its origin kind), read from a data property only. */
function claudeBackgroundOrigin(ev: ClaudeStreamEvent): boolean {
  const origin = ev.origin && typeof ev.origin === "object" ? (ev.origin as { kind?: unknown }).kind : undefined;
  return typeof origin === "string" && CLAUDE_BACKGROUND_ORIGINS.has(origin);
}

/**
 * The typed cause of a zeroed startup-refusal result, else undefined. CLI 2.1.302 writes startup_failure_reason on "the
 * zeroed error_during_execution result a stream-json run writes before exiting on a known startup failure" (enum:
 * session_held_by_background, cwd_unavailable, temp_dir_unusable, worktree_resume_refused, org_*, proxy_invalid,
 * cli_version_too_old, ...). Nothing ran: num_turns is 0 and no model request was made.
 */
/** Startup codes the Claude Code CLI writes when the session named by --resume is not on disk (claude 2.x stream-json result). */
const CLAUDE_RESUME_TARGET_GONE_CODES: ReadonlySet<string> = new Set(["resume_target_not_found"]);
export function claudeResumeTargetGoneTs(code: string | undefined): boolean {
  return !!code && CLAUDE_RESUME_TARGET_GONE_CODES.has(code);
}

export function claudeStartupRefusalTs(ev: Record<string, unknown>): string | undefined {
  if (ev.type !== "result" || ev.is_error !== true || ev.num_turns !== 0 || ev.parent_tool_use_id || ev.isSidechain === true) return undefined;
  return claudeProviderCode(ev.startup_failure_reason);
}

/**
 * The machine facts of a root result that did not settle this pass completed, as one status line (a run event): only
 * fields the CLI types as codes, each validated, never the provider's words. It tells an uncertain pass from a refused
 * start, an interrupted turn or a background-attributed result.
 */
export function claudeResultFactsStatusTs(ev: Record<string, unknown>, facts: { rootAccepted: boolean; own: boolean; backgroundLive: number }): string {
  const code = (value: unknown): string => claudeProviderCode(value) ?? "none";
  const origin = ev.origin && typeof ev.origin === "object" ? (ev.origin as { kind?: unknown }).kind : undefined;
  return `[runtime-session] result_facts kind=${KIND} subtype=${code(ev.subtype)}`
    + ` is_error=${typeof ev.is_error === "boolean" ? String(ev.is_error) : "none"}`
    + ` terminal_reason=${code(ev.terminal_reason)} stop_reason=${code(ev.stop_reason)}`
    + ` startup_failure_reason=${code(ev.startup_failure_reason)} origin=${code(origin)}`
    + ` num_turns=${Number.isSafeInteger(ev.num_turns) && (ev.num_turns as number) >= 0 ? String(ev.num_turns) : "none"}`
    + ` root_accepted=${facts.rootAccepted} own=${facts.own} background_live=${facts.backgroundLive}`;
}

/** The `usage` block of one CLI result, as the stream writes it. */
export interface ClaudeResultUsage {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}

/**
 * What a runner turn's own CLI results add up to, in the two scopes the model-call ledger requires to agree (flow audit
 * 2026-10-18 AD-7; ledger: usage.inputTokens must equal rawInputTokens + cachedInputTokens + cacheCreationInputTokens).
 *
 * Usage contract (CLI 2.1.302):
 *  - A result's `usage` is the ROOT agent's own model requests of that one CLI turn, "a per-turn main-loop usage" (the
 *    SDK type's wording). It is not a running total: two production passes (35f7ec1f, 2026-10-18) recorded exactly the sum
 *    of their root transcript's per-message usage (38,575,896 / 83,415 and 741,142 / 4,311 input / output tokens) and none
 *    of the 25-31 M tokens their subagents spent. total_cost_usd, duration_api_ms and modelUsage ARE session running
 *    totals ("read the latest result rather than summing") and are never added here.
 *  - So a runner turn's receipt is the sum of `usage` over the results it took as its own (one per CLI turn it ran: its
 *    prompt, a steered direction that ran as the next turn). The same sum covers all four counters, so the total can
 *    never disagree with its parts.
 *  - `observed.inputTokens` counts everything the model took in: fresh input + cache reads + cache writes. Fresh input alone
 *    under-reports the real context size (measured 2 vs 52,518); the ledger's single integer cannot carry the three prices,
 *    so it carries the true size and `detail` keeps the split.
 *  - Never in it: subagent usage (absent from `usage`; a sidechain-tagged result is not the root's), and the results of
 *    CLI turns raised by background work, which are not this runner turn's (noted, not added: result_usage_unattributed).
 *
 * Returns `prior` unchanged for a block that is not an exact, non-negative integer count (or whose sum would stop being
 * one): an impossible report never poisons the receipt.
 */
export function addClaudeResultUsageTs(prior: ClaudeUsageReceipt | undefined, usage: ClaudeResultUsage | null | undefined): ClaudeUsageReceipt | undefined {
  if (!usage) return prior;
  const inputParts = [usage.input_tokens, usage.cache_read_input_tokens, usage.cache_creation_input_tokens];
  if (!inputParts.some((value) => value !== undefined && value !== null)
    || !inputParts.every((value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0)
    || !Number.isSafeInteger(usage.output_tokens) || usage.output_tokens! < 0) return prior;
  const inputNow = inputParts.reduce<number>((total, value) => total + Number(value), 0);
  const inputTokens = (prior?.observed.inputTokens ?? 0) + inputNow;
  const outputTokens = (prior?.observed.outputTokens ?? 0) + usage.output_tokens!;
  if (!Number.isSafeInteger(inputTokens) || !Number.isSafeInteger(outputTokens) || !Number.isSafeInteger(inputTokens + outputTokens)) return prior;
  const sum = (before: number | undefined, now: unknown): number | undefined =>
    before !== undefined || Number.isSafeInteger(now) ? (before ?? 0) + (Number.isSafeInteger(now) ? now as number : 0) : undefined;
  const cachedInputTokens = sum(prior?.observed.cachedInputTokens, usage.cache_read_input_tokens);
  const rawInputTokens = sum(prior?.detail.rawInputTokens, usage.input_tokens);
  const cacheCreationInputTokens = sum(prior?.detail.cacheCreationInputTokens, usage.cache_creation_input_tokens);
  return {
    observed: { inputTokens, outputTokens, ...(cachedInputTokens !== undefined ? { cachedInputTokens } : {}) },
    detail: { ...(cacheCreationInputTokens !== undefined ? { cacheCreationInputTokens } : {}),
      ...(rawInputTokens !== undefined ? { rawInputTokens } : {}) },
  };
}

/** The receipt addClaudeResultUsage builds: the logical total, plus the provider's own split of its input. */
export interface ClaudeUsageReceipt {
  observed: { inputTokens: number; outputTokens: number; cachedInputTokens?: number };
  detail: { rawInputTokens?: number; cacheCreationInputTokens?: number };
}

/**
 * Live background tasks of one Claude process, from the CLI's own task lifecycle frames (2.1.302): system/task_started
 * (is_backgrounded), task_updated (patch.is_backgrounded / a terminal patch.status), task_notification (the task ended),
 * and background_tasks_changed, the level signal that replaces the whole set. Ambient (housekeeping) tasks are not work
 * of the turn. Product runs set CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1, so this stays 0 unless a CLI starts one anyway.
 */
export class ClaudeBackgroundTasksTs {
  private readonly live = new Set<string>();
  observe(ev: Record<string, unknown>): void {
    if (ev.type !== "system") return;
    const id = typeof ev.task_id === "string" && ev.task_id ? ev.task_id : null;
    switch (ev.subtype) {
      case "background_tasks_changed": {
        if (!Array.isArray(ev.tasks)) return;
        this.live.clear();
        for (const task of ev.tasks.slice(0, 1024)) {
          if (task && typeof task === "object" && typeof (task as { task_id?: unknown }).task_id === "string"
            && (task as { ambient?: unknown }).ambient !== true) this.live.add((task as { task_id: string }).task_id);
        }
        return;
      }
      case "task_started":
        if (id && ev.is_backgrounded === true && ev.ambient !== true && this.live.size < 1024) this.live.add(id);
        return;
      case "task_updated": {
        const patch = ev.patch && typeof ev.patch === "object" ? ev.patch as { is_backgrounded?: unknown; status?: unknown } : null;
        if (!id || !patch) return;
        if (patch.status === "completed" || patch.status === "failed" || patch.status === "killed") this.live.delete(id);
        else if (patch.is_backgrounded === true && this.live.size < 1024) this.live.add(id);
        return;
      }
      case "task_notification":
        if (id) this.live.delete(id);
        return;
      default:
        return;
    }
  }
  get count(): number { return this.live.size; }
}

/** Resident processes seen stamping a turn's system/init with the client uuids it answers (2.1.301 does). */
const initEchoSessions = new WeakSet<ClaudeResidentSession>();

// Captured session identity remains valid after its exclusive lease is returned.

const runClaudeTurn = async (
  req: RunnerRequest,
  events: RunnerEvents,
  allowResidency: boolean,
  observeNativeFile: NativeFileProofObserver,
): Promise<RunnerResult> => {
  // Tool-call evidence of this attempt for the shared normal-end rule (R-065).
  const toolEvidence = trackReportedToolCalls(events);
  events = toolEvidence.events;
  // A read-only automation (restrictedReadBoundary) runs under its configured read permission: claudePermissionArgs(read).
  const executableIdentity = getExecutable(req.runtimeSource, req.cwd ?? agentRunCwd(), req.env ?? process.env);
  if (!executableIdentity) {
    // Nothing was spawned: a refusal before dispatch, never an unknown effect (docs 31 W1).
    throw markRefusedBeforeDispatch(new Error(tStatus(req.locale, "errCliMissingClaude")));
  }
  const bin = executableIdentity.executable;
  const executableState = capabilitiesFor(executableIdentity);

  // Canonical host identity only keys resident/cache resources. Observable
  // chat ids, approval closures, effects and runtime-session FK rows stay actual.
  const canonicalContextKey = req.agentContext && !req.minimalObservation && !req.untrustedNoTools
    && !req.restrictedReadBoundary && !req.judgmentOnly
    ? agentContextSessionKey(req.agentContext) : undefined;
  const contextChatId = canonicalContextKey ?? req.chatId;
  const executableOwner = req.chatId ? {
    chatId: contextChatId!,
    sessionOwnerId: req.runtimeSessionOwnerId ?? req.agentId ?? null,
    isolateOwner: req.runtimeSessionOwnerId != null,
    generation: executableIdentity.generation,
  } : null;
  const retainExecutableOwner = executableOwner && allowResidency
    && !req.untrustedNoTools && !req.workforceRuntimeToolGrant
    ? captureClaudeExecutableOwner(executableOwner) : () => true;

  const workChat = req.agentId === BUILTIN_ORCHESTRATOR_AGENT_ID && req.cwd &&
    !req.minimalObservation && !req.untrustedNoTools && !req.judgmentOnly &&
    !req.workforceRuntimeToolGrant && !req.restrictedReadBoundary ? req.chatId : undefined;
  // Work sends pixels in this turn, without depending on a later file read.
  // No-tools observations must always stay inline even when Work would stage a file.
  const inlineImages = req.untrustedNoTools ? req.images ?? [] : workChat ? claudeInlineImages(req.images) : [];
  const stagedImages = inlineImages.length
    ? { userPrompt: req.userPrompt, images: [] }
    : await stageCliImageAttachments(req);
  const runReq = stagedImages.images.length > 0 ? { ...req, userPrompt: stagedImages.userPrompt } : req;
  const runtimeSessionOwnerId = runReq.runtimeSessionOwnerId ?? runReq.agentId;
  const isolateRuntimeSessionOwner = runReq.runtimeSessionOwnerId != null;

  // Establish the exact one-run MCP authority before writing the system
  // prompt. A malformed config must not leave the model believing a tool is
  // available after the argv gate has already removed it.
  const hasExactAgentAppMcpGrant = Boolean(
    runReq.untrustedNoTools &&
    isCanonicalAgentAppInlineMcpConfig(runReq.mcpConfigPath) &&
    runReq.mcpAllowedTools?.length &&
    runReq.untrustedAllowedMcpTools?.length &&
    validSiteAgentAppMcpGrantTools(runReq.mcpAllowedTools) &&
    validSiteAgentAppMcpGrantTools(runReq.untrustedAllowedMcpTools) &&
    JSON.stringify(runReq.mcpAllowedTools) === JSON.stringify(runReq.untrustedAllowedMcpTools),
  );
  const workforceMcpConfig = await inspectWorkforceMcpConfig(runReq);
  const hasExactWorkforceMcpGrant = Boolean(workforceMcpConfig);
  // Host-authority Workforce row (2026-09-05): the grant travels for the receipt, but the
  // run keeps the host's own MCP wiring and permission mode.
  const hostAuthorityWorkforce = Boolean(runReq.workforceRuntimeToolGrant) && !runReq.untrustedNoTools;
  const workforceGrantHasTools = Boolean(runReq.workforceRuntimeToolGrant?.grantedToolIds.length);
  if (workforceGrantHasTools && !hasExactWorkforceMcpGrant && !hostAuthorityWorkforce) {
    throw new Error("workforce_runtime_tool_grant_config_unverified");
  }
  if (
    runReq.workforceRuntimeToolGrant &&
    !hostAuthorityWorkforce &&
    !workforceGrantHasTools &&
    (runReq.mcpConfigPath || runReq.mcpAllowedTools?.length || runReq.untrustedAllowedMcpTools?.length)
  ) {
    throw new Error("workforce_zero_tool_grant_contains_mcp_authority");
  }
  const hasExactUntrustedMcpGrant = hasExactAgentAppMcpGrant || hasExactWorkforceMcpGrant;
  if (
    runReq.untrustedNoTools && runReq.mcpConfigPath && !hasExactUntrustedMcpGrant &&
    !runReq.workforceRuntimeToolGrant
  ) {
    try { runReq.onAgentAppMcpRuntimeUnavailable?.(); } catch { /* receipt reconciliation is best effort */ }
  }

  // A minimal observation carries its own complete prompt: none of the Agentlas header, skills and
  // protocols (~33 KB) that wrapSystemPrompt adds for conversation turns.
  const systemPrompt = runReq.minimalObservation && !runReq.untrustedNoTools ? runReq.systemPrompt : wrapSystemPrompt(
    runReq.systemPrompt,
    runReq.locale,
    runReq.permission,
    runReq.userPrompt,
    runReq.forceSurface,
    runReq.restrictedReadBoundary,
    runReq.untrustedNoTools,
    runReq.untrustedNoTools
      ? (hasExactUntrustedMcpGrant ? runReq.untrustedAllowedMcpTools : undefined)
      : runReq.untrustedAllowedMcpTools,
    runReq.workforceRuntimeToolGrant,
    undefined,
    runReq.surfaceGate,
    "claude-code",
    runReq.judgmentOnly === true ? "host-judgment" : undefined,
      undefined,
      runReq.systemPromptComposition,
      runReq.unattendedNoAsk,
      runReq.uiPresentationDecided,
  );
  const fingerprint = !runReq.untrustedNoTools && runReq.chatId ? systemFingerprint(runReq, executableIdentity.fingerprint) : null;
  const savedFingerprintMatches = (saved: string) => saved === fingerprint;
  const savedSession = !runReq.untrustedNoTools && runReq.chatId
    ? getRuntimeSession(runReq.chatId, KIND, runtimeSessionOwnerId, { isolateOwner: isolateRuntimeSessionOwner })
    : null;
  const storedSessionId =
    savedSession && fingerprint && savedFingerprintMatches(savedSession.fingerprint)
      ? savedSession.sessionId
      : null;
  if (runReq.chatId && savedSession && fingerprint && !savedFingerprintMatches(savedSession.fingerprint)) {
    events.onStatus(`[runtime-session] fingerprint_changed kind=${KIND}`);
    clearRuntimeSession(runReq.chatId, KIND, runtimeSessionOwnerId, { isolateOwner: isolateRuntimeSessionOwner });
  }
  const resumeSessionId = runReq.untrustedNoTools ? null : (runReq.runtimeSessionId ?? storedSessionId);
  // gap-replay — 이 세션이 마지막으로 본 이후 다른 경로(스웜/다른 러너)로 진행된 턴을 메운다.
  // 호출자가 세션 수명을 직접 관리하는 runtimeSessionId(Build 등)에는 적용하지 않는다.
  const gapContext = !runReq.runtimeSessionId && storedSessionId && savedSession
    ? renderGapContext(unseenHistoryGap(runReq.history, savedSession.updatedAt), runReq.locale)
    : "";
  // resume 턴: 시스템 프롬프트가 재전송되지 않으므로 gap+턴 컨텍스트를 사용자 메시지에 싣는다.
  // 새 세션: 턴 컨텍스트를 시스템 프롬프트 뒤에 붙여 세션을 시드한다.
  let continuationPrompt = composeResumeTurnPrompt(
    runReq.userPrompt,
    [gapContext, runReq.turnContext].filter(Boolean).join("\n\n"),
    runReq.locale,
  );
  let flatUser = resumeSessionId ? continuationPrompt : flattenHistory(runReq);
  /*
   * 읽기 전용 실행이면 그 사실을 말해 준다 — 도구를 조용히 빼기만 하면 모델은 그것을
   * 일시적 장애로 읽고 우회를 찾는다. 실측: 서브에이전트 위임 → 다른 도구 대체 →
   * 브라우저까지 시도하며 2분을 썼고, 결국 아무것도 못 했다. 경계는 숨길 이유가 없다.
   */
  const readOnlyToolNotice =
    !runReq.untrustedNoTools && req.permission !== "write" && req.permission !== "full"
      ? `\n\n[Read-only run] write/edit/shell: removed; no workaround (subagent, other tool). Needs write: one sentence why, then final line exactly ${PERMISSION_ESCALATION_MARKER}. agent_mail_*: allowed.`
      : "";
  /*
   * 쓰기 실행은 작업 폴더 샌드박스 안에서 돈다. 샌드박스·승인 거부를 말해 주지 않으면 모델은 그것을
   * "이 기계의 한계"로 진단한다 — 실측(페르소나 루프 2026-09-13): 에뮬레이터·GUI 실행이 샌드박스에 막히자
   * 15분간 네 방법을 시도한 뒤 "하이퍼바이저 접근 권한이 없다"고 사용자에게 보고했다(기계는 멀쩡했다).
   */
  const writeSandboxNotice =
    !runReq.untrustedNoTools && req.permission === "write" ? `\n\n${claudeWriteRunNotice()}` : "";
  // Snapshot what this prompt actually dispatches before asynchronous native init.
  const stableContextSnapshot = { turnContext: runReq.turnContext,
    stableBlocks: runReq.turnContextStable ? [...runReq.turnContextStable] : undefined };
  // Composition order: fixed → variable (docs/PROMPT-COMPOSITION-POLICY.md, ledger desktop.main.claude-code.system).
  // The wrapped prompt (runner.ts wrapSystemPrompt) leads; then the tool-outage guidance and the permission notices;
  // the per-session turn context comes last.
  const seededSystemPrompt = systemPrompt + (runReq.minimalObservation ? ""
    : (runReq.untrustedNoTools ? "" : toolOutageGuidance(runReq.locale)) + readOnlyToolNotice + writeSandboxNotice)
    + (!resumeSessionId && stableContextSnapshot.turnContext?.trim() ? `\n\n${stableContextSnapshot.turnContext.trim()}` : "");

  if (stagedImages.images.length > 0) {
    events.onStatus(
      tStatus(runReq.locale, "cliImageReady", {
        backend: runReq.backendLabel,
        count: stagedImages.images.length,
      }),
    );
  } else if (resumeSessionId) {
    events.onStatus(
      runReq.locale === "ko"
        ? `${runReq.backendLabel} 세션 이어가는 중...`
        : `Resuming ${runReq.backendLabel} session...`,
    );
  } else {
    events.onStatus(tStatus(runReq.locale, "callingBackend", { backend: runReq.backendLabel }));
  }

  /*
   * 권한 칩 → claude 권한 모드. full=전체, write=편집 허용.
   *
   * ★read 는 "플래그 없음"이 아니다.
   *
   * 예전에는 read 에 아무 인자도 주지 않고 "헤드리스면 위험한 도구는 알아서 거부된다"고
   * 가정했다. 실측으로 그 가정이 깨졌다: 읽기 권한으로 파일 생성을 시켰더니 claude 는
   * 그냥 만들었다(같은 요청에서 codex·antigravity·grok 은 셋 다 거절했다). 사용자가
   * 읽기를 골랐다는 것은 "내 파일을 바꾸지 마라"는 뜻인데, 그 약속이 지켜지지 않았다.
   *
   * 그래서 변경 수단을 이름으로 막는다. Bash 까지 막는 이유는 그것으로 파일을 쓸 수
   * 있기 때문이다 — Bash 를 열어 둔 채 "읽기 전용"이라고 말하면 그 경계는 거짓말이고,
   * 이 제품은 지킬 수 없는 경계를 조용히 통과시키지 않기로 했다(kimi 는 플래그 자체가
   * 없어서 강제 불가를 사용자에게 말한다). 읽기·검색·분석은 그대로 가능하다.
   */
  const permArgs = claudePermissionArgs(req.permission, {
    browserOnly: Boolean(runReq.browserOnly),
    untrustedNoTools: Boolean(runReq.untrustedNoTools),
  });
  const hostObservation = hostAuthorityWorkforce && runReq.workforceRuntimeToolGrant
    ? createClaudeWorkforceObservation({
        grant: runReq.workforceRuntimeToolGrant,
        expectedSessionId: resumeSessionId,
        expectedPermissionMode: runReq.browserOnly ? null
          : req.permission === "full" ? "bypassPermissions"
          : req.permission === "write" ? "acceptEdits" : null,
        deniedTools: [...(!runReq.browserOnly && req.permission !== "write" && req.permission !== "full"
          ? READ_ONLY_DENIED_TOOLS : []), ...claudeBuiltinEgressDenial()],
      })
    : null;

  // 모델 선택 — opus/sonnet/haiku 별칭(또는 풀 ID). 미지정이면 Claude Code 설정 사용.
  const modelArgs = req.model && req.model.trim() ? ["--model", req.model.trim()] : [];
  // 작업량(reasoning effort) — installed CLI가 노출한 값을 그대로 전달. 미지정이면 CLI 기본.
  const effortArgs = req.effort && req.effort.trim() ? ["--effort", req.effort.trim()] : [];
  // 출력 형태 계약 — 실측 claude 2.1.234 `--json-schema <schema>`.
  const schemaArgs = req.outputSchema ? ["--json-schema", JSON.stringify(req.outputSchema.schema)] : [];

  // MCP 서버 구성 주입 — mcp/client.ts가 설치·활성 서버를 .mcp.json으로 직렬화해 경로를 넘긴다.
  // 이게 있어야 에이전트가 브라우저(Playwright) 등 실제 MCP 툴을 호출한다. (사용자 config와 병합)
  let agentAppMcpConfigArg = runReq.mcpConfigPath;
  let cleanupAgentAppMcpConfig = () => {};
  if (hasExactUntrustedMcpGrant && runReq.mcpConfigPath) {
    try {
      const materialized = hasExactWorkforceMcpGrant && workforceMcpConfig
        ? await materializeWorkforceMcpConfig(workforceMcpConfig.bytes)
        : await materializeWindowsAgentAppMcpConfig(bin, runReq.mcpConfigPath);
      agentAppMcpConfigArg = materialized.arg;
      cleanupAgentAppMcpConfig = materialized.cleanup;
    } catch (error) {
      if (runReq.workforceRuntimeToolGrant) throw new Error("workforce_runtime_tool_grant_materialization_failed");
      try { runReq.onAgentAppMcpRuntimeUnavailable?.(); } catch { /* receipt reconciliation is best effort */ }
      throw createUntrustedRuntimeFailure();
    }
  }
  // A minimal observation keeps only the Agentlas browser server from Main's config: every other
  // server's tool schemas are context the look does not need (measured: ~50k of a 57k look).
  if (runReq.minimalObservation && !runReq.untrustedNoTools && agentAppMcpConfigArg) {
    try {
      const parsed = JSON.parse(await fs.readFile(agentAppMcpConfigArg, "utf8")) as { mcpServers?: Record<string, unknown> };
      const servers = Object.fromEntries(Object.entries(parsed.mcpServers ?? {}).filter(([name]) => name === "agentlas-browser"));
      const slim = path.join(os.tmpdir(), `agentlas-observation-mcp-${process.pid}-${crypto.randomUUID()}.json`);
      await fs.writeFile(slim, JSON.stringify({ mcpServers: servers }), { encoding: "utf8", mode: 0o600 });
      const previousCleanup = cleanupAgentAppMcpConfig;
      cleanupAgentAppMcpConfig = () => { previousCleanup(); void fs.unlink(slim).catch(() => {}); };
      agentAppMcpConfigArg = slim;
    } catch {
      agentAppMcpConfigArg = undefined; // unreadable config: look with the read built-ins only
    }
  }
  const mcpArgs = agentAppMcpConfigArg && (!runReq.untrustedNoTools || hasExactUntrustedMcpGrant)
    ? ["--mcp-config", agentAppMcpConfigArg]
    : [];
  // Keep the user's Claude Code tools and plugins available when Agentlas is
  // wrapping the CLI. The native runtime owns its own tool policy; Agentlas
  // must only add its MCP bridge and approval broker. `isolatedMcpConfig` is
  // retained as metadata for audit/replay, but must not silently erase the
  // runtime's settings or plugins.
  const isolatedMcpArgs: string[] = [];
  /*
   * 헤드리스에서 권한 프롬프트로 막히지 않도록 승인된 MCP 툴을 미리 허용한다.
   *
   * (파일 변경·셸)이 이름으로 지키고, MCP 서버는 우리 승인 관문을 이미 통과한 것만
   * 이 목록에 온다. 예전엔 write/full 전용이라, 읽기 실행이 MCP 설정은 받았는데
   * 모든 호출이 승인 대기로 자동 거부되는 반배선 상태가 됐다.
   */
  const mcpPreAllowed =
    runReq.mcpConfigPath &&
    runReq.mcpAllowedTools &&
    runReq.mcpAllowedTools.length > 0 &&
    (!runReq.untrustedNoTools || hasExactUntrustedMcpGrant)
      ? runReq.mcpAllowedTools
      : [];
  /*
   *
   * 처음부터 풀어 둔다.** `acceptEdits` 는 파일 편집만 자동 허용하고 Bash·웹은 여전히
   * 물어보는데, `-p` 에는 답할 사람이 없어 런타임이 스스로 거부하고 지나갔다 — 그래서
   * "파일 편집은 되는데 npm test 만 조용히 안 되는" 실행이 나왔고, 그 뒤에 "다음부터
   * 허용?" 카드가 떴다. 사용자가 write 를 골랐다는 것은 프로젝트 안에서 일하라는 뜻이지
   * 셸을 막으라는 뜻이 아니다. 거부를 사후에 알리는 대신 거부가 생길 이유를 없앤다.
   * read 는 파일 변경·셸만 제거하고 웹 조회는 미리 허용한다. 정책 거절은 도구
   * 브로커 PreToolUse 훅이 계속 맡는다 — 허용 깃발은 켜기만 하고 거절은 훅만 한다.
   */
  const builtinPreAllowed = claudeBuiltinPreAllowedTools(req.permission, {
    browserOnly: runReq.browserOnly, untrustedNoTools: runReq.untrustedNoTools,
  });
  // A full run bypasses permissions anyway; browser-only and untrusted runs get no file tools at all.
  const packageReadRules = req.permission === "full" || runReq.browserOnly || runReq.untrustedNoTools ? [] : claudeAgentPackageReadRules(runReq.agentId);
  const pluginReadRules = req.permission === "full" || runReq.browserOnly || runReq.untrustedNoTools ? [] : claudeInstalledPluginReadRules();
  // The owner's personal-agent conversation reads the owner's home folder (read only; the API lanes' read tools do the same through
  // RunnerRequest.readOutsideWorkingFolder). Full already bypasses permissions.
  const personalReadRules = req.permission === "full" || runReq.browserOnly || runReq.untrustedNoTools || !runReq.readOutsideWorkingFolder
    ? [] : [claudeAgentPackageReadRule(os.homedir())].filter((rule): rule is string => !!rule);
  const agentlasPluginReads = claudeAgentlasPluginReadTools(req.permission, { browserOnly: runReq.browserOnly, untrustedNoTools: runReq.untrustedNoTools });
  const preAllowedTools = [...builtinPreAllowed, ...mcpPreAllowed, ...agentlasPluginReads, ...packageReadRules, ...pluginReadRules, ...personalReadRules];
  recordClaudeCapabilityRequest({ permission: req.permission, browserOnly: Boolean(runReq.browserOnly),
    untrustedNoTools: Boolean(runReq.untrustedNoTools), allowedBuiltins: builtinPreAllowed });
  const allowedToolArgs = preAllowedTools.length > 0 ? ["--allowedTools", preAllowedTools.join(",")] : [];
  // ★C38 — 도구 호출 직전 관문. 실측(2026-08-04, claude 2.1.220): PreToolUse deny가
  // `--permission-mode bypassPermissions`를 이기고 Bash 호출을 실제로 막았다. 허용 깃발
  // (`--allowedTools`)은 켜기만 하므로, 선언되지 않은 호출을 거절하는 곳은 여기뿐이다.
  // Settings and the write-sandbox launch guard are checked before the CLI starts: their refusals precede dispatch.
  const executionSettings = await withProductReplyLanguage(await claudeExecutionSettings(runReq)
    .catch((error: unknown) => { throw markRefusedBeforeDispatch(error); }), runReq.locale);
  const productSettings = withoutPersonalClaudeInstructions(executionSettings, runReq.env ?? process.env);
  // Personal skills, plugins and project memory stay out of every product run; One alone gets the ones the person
  // switched on (capabilities/one-capabilities.ts, claude-personal-context.ts). A settings overlay, not a config-dir mirror:
  // Claude's sign-in is keyed by its config dir.
  const personalSelection = selectionFor(runReq.agentId, undefined, runReq.chatId);
  const personalSettings = withClaudePersonalContext(productSettings, personalSelection,
    path.resolve((runReq.env ?? process.env).CLAUDE_CONFIG_DIR || path.join(cliUserHome(runReq.env ?? process.env), ".claude")),
    req.cwd ?? agentRunCwd());
  // The run's config dir is the product mirror (claude-product-home.ts): exclude the same files under its path too.
  const mirroredSettings = personalSettings ? withClaudeMirrorExcludes(personalSettings,
    path.resolve((runReq.env ?? process.env).CLAUDE_CONFIG_DIR || path.join(cliUserHome(runReq.env ?? process.env), ".claude")),
    claudeProductHomeDir()) : personalSettings;
  const toolBrokerArgs = mirroredSettings ? ["--settings", mirroredSettings] : [];
  const noToolsArgs = runReq.untrustedNoTools
    ? [
        // Claude's safe-mode disables even an explicit --mcp-config. Keep it
        // for the absolute no-tool path, but omit it for the exact System Time
        // grant; --tools "" still removes every built-in and --allowedTools
        // admits only the two audited read-only MCP tools.
        ...(hasExactUntrustedMcpGrant ? ["--setting-sources", ""] : ["--safe-mode"]),
        "--disable-slash-commands",
        "--no-chrome",
        "--no-session-persistence",
        "--strict-mcp-config",
        "--tools",
        "",
      ]
    : [];
  // A Main-issued effect observation looks only: read built-ins, the Main-selected MCP config and
  // nothing from the user's CLI setup (settings, plugins, CLAUDE.md). ~6k tokens per look instead of
  // the full conversation context (isolated measurement 2026-09-24).
  const minimalObservationArgs = runReq.minimalObservation && !runReq.untrustedNoTools
    ? ["--setting-sources", "", "--strict-mcp-config", "--tools", "Read,Glob,Grep,LS",
        "--disable-slash-commands", "--no-session-persistence"]
    : [];
  // Claude Code's own shell, slash commands and plugins remain usable. The
  // Agentlas browser comes first: while one is reachable (Main bound it, or the
  // engine plugin's copy is enabled) outside browser servers are hidden; with
  // none reachable they stay as the fallback. Claude in Chrome (the owner's real
  // Chrome) needs a Computer Use grant (claude-browser-surface.ts). The
  // untrustedNoTools path disables all tools.
  const browserSurface = claudeBrowserSurfaceArgs({
    desktopControlGrant: runReq.desktopControlGrant === true,
    untrustedNoTools: runReq.untrustedNoTools === true,
    hostAllowedTools: runReq.mcpAllowedTools ?? [],
    engineBrowserEnabled: runReq.desktopControlGrant === true || runReq.untrustedNoTools === true
      ? undefined
      : claudeEngineBrowserEnabled({ env: runReq.env ?? process.env, cwd: runReq.cwd ?? agentRunCwd() }),
  });
  if (browserSurface.receipt) events.onStatus(browserSurface.receipt);
  // The person's user-scope MCP servers stay out of every product run (owner decision 2026-10-11): strict config, or
  // a deny by name where strict would also drop a plugin server the run needs (claude-personal-context.ts).
  const mcpIsolation = claudeMcpIsolation(selectionFor(runReq.agentId, undefined, runReq.chatId), runReq.mcpAllowedTools ?? [], browserSurface.pluginBrowserNeeded);
  events.onStatus(mcpIsolation.receipt);
  // Claude Code's own outward tools (claude.ai Artifact publish, cloud routines, cross-session messaging, push, cron)
  // never reach the Agentlas arbiter; every spawn denies them from one table (runtime-builtin-egress-policy.ts).
  const builtinEgressDenial = claudeBuiltinEgressDenial();
  events.onStatus(builtinEgressReceipt(KIND, builtinEgressDenial.length));
  const alreadyStrict = noToolsArgs.includes("--strict-mcp-config") || minimalObservationArgs.includes("--strict-mcp-config");
  const browserOnlyArgs: string[] = browserSurface.args;
  const mcpIsolationArgs: string[] = [
    ...(mcpIsolation.strict && !alreadyStrict ? ["--strict-mcp-config"] : []),
  ];

  // 시스템 프롬프트(Agentlas 헤더+스킬+프로토콜만 ~24KB)는 argv가 아니라 파일로 전달한다.
  // Windows에서 claude는 `.cmd` 심 → cmd.exe로 실행되고 커맨드라인은 ~8191자 한계라,
  // `--append-system-prompt`에 24KB를 실으면 잘려서 exit 1. `--append-system-prompt-file`은
  // 경로만 넘기므로 안전. 사용자 프롬프트(+히스토리)는 stdin으로 보낸다(`-p`는 stdin을 읽음).
  //
  // 캐시 계약(2026-08-18 A/B 실측, run-e.sh):
  //  - append를 턴1에만 보내면 재개 스폰의 요청 형상이 턴1과 달라져 세션 프리픽스가
  //    매 턴 전액 재작성된다. **같은 바이트를 매 스폰 다시 보내야** 턴2부터 캐시가 읽힌다
  //    (실측: no-fork+매 턴 동일 append = 턴2 write 373tok vs 현행 패턴 = 매 턴 26K+ 재작성).
  //  - 그래서 파일 경로·내용을 세션 수명 동안 고정한다: 키는 chatId|KIND|fingerprint.
  //    fingerprint가 바뀌면 storedSessionId도 함께 버려지므로(위 clearRuntimeSession)
  //    낡은 내용이 재사용될 수 없다. 앱 재시작 등으로 파일이 사라졌으면 append 없이
  //    재개한다(그 턴만 재작성, 다음 세션 생성 때 파일 재생성).
  //  - 권한은 그 키에 들어간다. 세션 지문은 권한을 무시하지만(칩을 바꿔도 대화는 이어진다) 이 파일 안에는 권한이 정하는 글이
  //    있다 — 읽기 전용/쓰기 안내와 권한에 따라 갈리는 모듈들(runner.ts wrapSystemPrompt). 칩을 올려도 파일이 그대로면 CLI 인자는
  //    쓰기를 열어 놓았는데 모델은 "[Read-only run] write/edit/shell: removed"를 계속 읽는다(반대도 같다). 권한이 다르면 다른 파일:
  //    칩이 바뀐 턴에만 한 번 새로 쓰이고(캐시 한 번 재작성), 같은 권한으로 돌아오면 그 권한의 파일을 바이트 그대로 다시 쓴다.
  const stableSysKey = contextChatId && fingerprint
    ? crypto.createHash("sha256").update(`${contextChatId}\0${KIND}\0${fingerprint}\0${runReq.permission ?? ""}\0${req.permission ?? ""}`).digest("hex").slice(0, 20)
    : null;
  const sysPromptFile = stableSysKey
    ? path.join(os.tmpdir(), `agentlas-claude-sys-${stableSysKey}.txt`)
    : path.join(os.tmpdir(), `agentlas-claude-sys-${process.pid}-${crypto.randomUUID()}.txt`);
  let resumeAppendArgs: string[] = [];
  if (!resumeSessionId) {
    try {
      await fs.writeFile(sysPromptFile, seededSystemPrompt, "utf8");
    } catch (error) {
      cleanupAgentAppMcpConfig();
      throw error;
    }
  } else if (stableSysKey) {
    try {
      await fs.access(sysPromptFile);
      resumeAppendArgs = ["--append-system-prompt-file", sysPromptFile];
    } catch {
      // 세션 생성 때의 파일이 없다(앱 재시작 뒤 임시 폴더 정리 등). Claude 기록에는 시스템 프롬프트가 남지 않으므로
      // append 없이 재개하면 이 세션은 이후 모든 턴을 Agentlas 지시 없이 돈다 — 현재 지시로 파일을 다시 써서 붙인다.
      // 이 턴만 캐시가 다시 쓰이고, 다음 턴부터는 같은 바이트를 다시 읽는다.
      try {
        await fs.writeFile(sysPromptFile, seededSystemPrompt, "utf8");
        resumeAppendArgs = ["--append-system-prompt-file", sysPromptFile];
      } catch { /* 쓸 수 없으면 이전처럼 append 없이 재개한다 */ }
    }
  }
  const cleanupSysFile = () => {
    // 고정 파일은 다음 턴이 같은 바이트로 재사용해야 하므로 지우지 않는다(챗당 1개, ~24KB).
    if (!stableSysKey) void fs.unlink(sysPromptFile).catch(() => {});
  };

  // stream-json + verbose: tool_use / 텍스트 / 토큰(usage) 이벤트를 NDJSON으로 받아
  // Claude Code식 tool-use 블록 + 토큰 표시를 가능하게 한다.
  // --include-partial-messages: 텍스트를 메시지 블록 덩어리가 아니라 토큰 델타로 받아 타자기 스트리밍을 가능하게 한다.
  const partialFlagArgs = ["--include-partial-messages"];
  const systemPromptFileFlag = runReq.untrustedNoTools
    ? "--system-prompt-file"
    : "--append-system-prompt-file";
  // A minimal observation replaces the prompt too (its own 5 sentences are the whole prompt).
  const promptFileFlag = runReq.minimalObservation ? "--system-prompt-file" : systemPromptFileFlag;
  // --fork-session 제거(2026-08-18 실측): fork는 재개 스폰마다 요청 프리픽스를 바꿔
  // 세션 캐시를 영원히 못 잇게 한다(fork 재개 3턴 연속 write 8.6K+ vs no-fork 3턴째
  // write 360). `-p` 재개는 fork 없이도 매 스폰 새 세션 파일을 만들므로(D실측: 재개마다
  // 새 session_id 반환) 원본 세션 훼손·동시성 문제도 없다.
  const args = resumeSessionId
      ? [
          "--resume",
          resumeSessionId,
          ...resumeAppendArgs,
          "-p",
          "--output-format",
          "stream-json",
          "--verbose",
          ...partialFlagArgs,
          ...modelArgs,
          ...effortArgs,
          ...schemaArgs,
          ...permArgs,
          ...noToolsArgs,
          ...minimalObservationArgs,
          ...withDisallowedTools(browserOnlyArgs, [...builtinEgressDenial, ...mcpIsolation.deny, ...mcpToolSurfaceDenial(runReq.mcpConfigPath)]),
          ...mcpIsolationArgs,
          ...isolatedMcpArgs,
          ...mcpArgs,
          ...allowedToolArgs,
          ...toolBrokerArgs,
        ]
      : [
          "-p",
          promptFileFlag,
          sysPromptFile,
          "--output-format",
          "stream-json",
          "--verbose",
          ...partialFlagArgs,
          ...modelArgs,
          ...effortArgs,
          ...schemaArgs,
          ...permArgs,
          ...noToolsArgs,
          ...minimalObservationArgs,
          ...withDisallowedTools(browserOnlyArgs, [...builtinEgressDenial, ...mcpIsolation.deny, ...mcpToolSurfaceDenial(runReq.mcpConfigPath)]),
          ...mcpIsolationArgs,
          ...isolatedMcpArgs,
          ...mcpArgs,
          ...allowedToolArgs,
          ...toolBrokerArgs,
        ];

  /*
   *
   *
   * 예전에는 매 턴이 `-p`(단발)로 새 프로세스를 띄우고 `--resume` 으로 문맥만 이었다.
   * `--input-format stream-json` 을 붙이면 같은 프로세스가 stdin 으로 여러 턴을 받는다
   * (실측: 두 턴이 같은 pid·같은 session_id). 키가 있는(=대화에 속한) 실행만 풀에서
   * 빌린다 — chatId 가 없는 일회성 실행은 이어 쓸 다음 턴이 정의상 없다.
   *
   *
   * 프로세스가 사라져도 손실이 아니다: 연속성은 지금 그대로 세션 id(`--resume`)와
   * 대화 히스토리 재주입이 잇는다. 그래서 아래 모든 실패 경로가 조용히 1회성 경로로
   * 떨어지고, 사용자 화면에는 아무 차이도 남지 않는다.
   */
  const runCwd = req.cwd ?? agentRunCwd();
  let reviewProof: ClaudeReviewProof | undefined;
  const commandSuffix = (full: string, uuid: string | null) => {
    reviewProof = undefined;
    const input = runReq.workCommandInput;
    if (!workChat || !input) return;
    const disabled = disabledClaudeNames(personalSelection.items);
    if (contextSessionId && fingerprint && runtimeSessionOwnerId) {
      const block = workClaudeBlock(full, input.prompt, {
        chatId: workChat, cwd: runCwd, owner: runtimeSessionOwnerId, sessionId: contextSessionId, fingerprint,
      }, disabled, input.fileGroupId, inlineImages.length);
      if (uuid && typeof block === "object" && "sessionReview" in block && block.sessionReview) {
        reviewProof = new ClaudeReviewProof(contextSessionId, uuid);
      }
      return block;
    }
    const suffix = projectCommandSuffix(full, input.prompt, runCwd, disabled);
    if (suffix) return claudeCommandBlock(suffix, input.fileGroupId, inlineImages.length);
  };
  armCliStagingFolder(runCwd);
  // Product sessions live in Agentlas's own Claude config dir, never in the person's ~/.claude; the
  // person's keychain sign-in is reused unchanged (claude-product-home.ts). One keeps the user MCP servers it switched on.
  // Claude Code compacts at 80% of the model's own window, as Codex does with model_auto_compact_token_limit:
  // the window the CLI reported for this model (or the table's), translated into its two variables there.
  const compactionModel = runReq.model?.trim() || null;
  const runEnv = withClaudeProductHome(req.env ?? process.env, {
    keepMcpServers: (selectionFor(runReq.agentId, undefined, runReq.chatId)?.items ?? []).filter((item) => item.source === "claude" && item.kind === "connector" && item.enabled).map((item) => item.name),
    nativeCompaction: { windowTokens: runtimeContextWindow(KIND, compactionModel), limitTokens: nativeCompactionLimit(KIND, compactionModel, internalCompactionRatio(req)) },
  });
  // A write run's Bash points npm at the cache its sandbox may write (sandbox-tool-cache.ts). CLAUDE_ENV_FILE is sourced
  // before each Bash command only, so MCP servers keep the person's cache.
  if (req.permission === "write" && !runReq.browserOnly && !runReq.untrustedNoTools) {
    const npmCache = ensureSandboxNpmCacheDir();
    const envFile = npmCache ? claudeSandboxEnvFile(npmCache, runEnv.CLAUDE_ENV_FILE) : null;
    if (envFile) runEnv.CLAUDE_ENV_FILE = envFile;
  }
  // A write run's shell asks the owner's card before it deletes (shell-delete-gate.ts): the CLI's hook finds Main's approval wire and this run's handle in its
  // environment. The handle is stable for the run key, so a resident process keeps one environment across turns; the gate is opened per turn below.
  const shellGateKey = `${KIND}\0${contextChatId ?? ""}\0${runCwd}\0${runtimeSessionOwnerId ?? ""}`;
  if ((req.permission === "write" && !runReq.browserOnly && !runReq.untrustedNoTools) || remoteRowShellGateWanted(runReq)) {
    // The wire must exist before the CLI starts; without it the hook refuses every delete (it never lets one through unasked).
    try { await ensureMcpProxyApprovalServer(); } catch { /* the hook refuses a delete it cannot ask about */ }
    runEnv[SHELL_GATE_CONTROL_ENV] = mcpProxyControlInfoPath();
    runEnv[SHELL_GATE_HANDLE_ENV] = shellDeleteGateHandle(shellGateKey);
  }
  // A product session an older install wrote into ~/.claude/projects moves into the mirror before it is resumed.
  if (resumeSessionId) { try { adoptClaudeSessionIntoProductHome(runEnv, resumeSessionId, runCwd); } catch { /* resume falls back below */ } }
  const residencyEligible =
    allowResidency &&
    !runReq.untrustedNoTools &&
    // Browser and isolated MCP grants are per-turn authority. A resident
    // process must never retain one after this turn has completed.
    !runReq.browserOnly &&
    !runReq.isolatedMcpConfig &&
    // A per-run tool grant dies with its turn; a process that carries it cannot serve the next one.
    !runReq.ephemeralToolGrant &&
    !runReq.singleUse &&
    // One look; nothing to keep warm.
    !runReq.minimalObservation &&
    // A pooled process does not repeat system/init for each turn. This
    // Workforce call needs fresh native observations; existing pools stay intact.
    !hostAuthorityWorkforce &&
    Boolean(runReq.chatId) &&
    Boolean(fingerprint);
  /*
   * Per-turn authority (a browser grant, an isolated MCP config, a per-run tool grant) keeps a process from being REUSED,
   * not from taking the owner's directions mid-turn. Such a turn used to run one-shot `-p`, which has no input channel
   * once started, so native steering never applied: production 1.3.67, Yotube room (every daily-production turn binds the
   * Agentlas Browser, so isolatedMcpConfig): 0 of 6 claude-code steers applied while codex app-server applied 25 of 25;
   * on 2026-10-18 the owner's 02:45Z/02:46Z directions waited for the 43-minute turn to end. An attended chat turn of
   * that kind now opens a stream-json process of its own under a pool key no other turn can match, and the process is
   * discarded when the turn ends (finally below), so the grant still dies with its turn.
   */
  const turnScopedResidency = !residencyEligible &&
    allowResidency &&
    Boolean(runReq.browserOnly || runReq.isolatedMcpConfig || runReq.ephemeralToolGrant) &&
    !runReq.untrustedNoTools && !runReq.singleUse && !runReq.minimalObservation && !runReq.judgmentOnly &&
    !hostAuthorityWorkforce && !req.unattended && Boolean(events.onNativeTurnController) &&
    Boolean(runReq.chatId) && Boolean(fingerprint);
  // The invocation's MCP servers, when a reused resident can take them by an acknowledged mcp_set_servers: the pool key
  // then holds the grant (server names) instead of this invocation's file path (claude-session.ts claudePoolKey).
  const mcpSwap = residencyEligible && mcpArgs.length > 0 && agentAppMcpConfigArg && !executableState.mcpSwapUnsupported
    ? await readClaudeMcpServers(agentAppMcpConfigArg) : null;
  const sharedPoolKey =
    (residencyEligible || turnScopedResidency) && contextChatId && fingerprint
      ? claudePoolKey({
          chatId: contextChatId!,
          sessionOwnerId: runtimeSessionOwnerId ?? null,
          isolateOwner: isolateRuntimeSessionOwner,
          fingerprint,
          executableGeneration: executableIdentity.generation,
          cwd: runCwd,
          bin,
          ...(mcpSwap ? { mcpGrant: mcpSwap.grant } : runReq.mcpConfigPath ? { mcpConfigPath: runReq.mcpConfigPath } : {}),
          ...(runReq.toolBrokerSettingsPath ? { toolBrokerSettingsPath: runReq.toolBrokerSettingsPath } : {}),
          args,
          env: runEnv,
        })
      : null;
  const poolKey = sharedPoolKey && turnScopedResidency ? `${sharedPoolKey}:turn:${crypto.randomUUID()}` : sharedPoolKey;
  const pool = claudeSessionPool();
  let lease: AcpSessionLease<ClaudeResidentSession> | null = null;
  let modelHandoff: { retired: number; pending: number } | null = null;
  /** 이 세션을 풀에 되돌리면 안 되는가(취소·오류·프로토콜 파손). */
  let broken = false;
  /*
   * Another process of this chat owner that holds the native session this turn resumes. Codex (claimCodexThreadWriter)
   * and ACP (retireSupersededAcpSessions) hand a session over only after its previous process has exited and refuse
   * while that process runs a turn; Claude marked a busy sibling "retire on release" and resumed the same session at
   *
   * sibling running a turn is a typed pre-dispatch refusal (runtime_session_owner_busy), and every retired one has
   * exited before this turn spawns or reuses a process (runtime_retired_cli_exit_timeout otherwise).
   */
  const handOverNativeSession = async (handoff: { busy: boolean; retired: ClaudeResidentSession[] }): Promise<number> => {
    if (handoff.busy) {
      cleanupSysFile();
      cleanupAgentAppMcpConfig();
      events.onStatus(`[runtime-session] owner_busy kind=${KIND}`);
      throw markRefusedBeforeDispatch(Object.assign(new Error("runtime_session_owner_busy"), { code: "runtime_session_owner_busy" }));
    }
    try {
      await Promise.all(handoff.retired.map((retired) => waitForRetiredCliExit(retired.child)));
    } catch (error) {
      cleanupSysFile();
      cleanupAgentAppMcpConfig();
      throw markRefusedBeforeDispatch(Object.assign(new Error("runtime_retired_cli_exit_timeout"),
        { code: "runtime_retired_cli_exit_timeout", cause: error }));
    }
    return handoff.retired.length;
  };
  if (resumeSessionId && executableOwner) {
    const retired = await handOverNativeSession(retireClaudeModelSiblings(pool, {
      owner: executableOwner,
      nativeSessionId: resumeSessionId,
      model: runReq.model,
      poolKey,
      allowModelSwitch: Boolean(poolKey),
      retireSameModel: !poolKey,
    }));
    if (retired > 0) modelHandoff = { retired, pending: 0 };
  }
  if (poolKey && executableOwner) {
    try {
      const current = getExecutable(req.runtimeSource, runCwd, runEnv);
      if (!retainExecutableOwner() || current?.generation !== executableIdentity.generation) {
        throw new Error("cli_executable_identity_changed_during_preparation");
      }
    } catch (error) {
      cleanupSysFile();
      cleanupAgentAppMcpConfig();
      throw error;
    }
    retireSupersededClaudeSessions(pool, executableOwner);
    try {
      lease = await pool.acquire(
        poolKey,
        {
          agentId: runReq.agentId ?? null,
          nodeId: runReq.orchestrationAgentId ?? runReq.agentId ?? null,
          chatId: runReq.chatId ?? null,
          // The same journal key the pool key holds: the registry releases a shared session by it (agent-residency.ts).
          ...(canonicalContextKey && !turnScopedResidency ? { sessionScopeKey: canonicalContextKey } : {}),
          projectId: runReq.workProjectId ?? null,
          runtimeKind: KIND,
          source: resolveAgentResidencySource(runReq.agentId),
          reaperExempt: isResidencyExemptAgent(runReq.agentId),
        },
        async () =>
          openClaudeResidentSession({
            executableOwner,
            projectCommandVersions: workChat ? projectCommandVersions(runCwd) : undefined,
            bin,
            // `--input-format stream-json` 은 `--print` 와 함께만 동작한다(claude --help).
            // args 에는 `-p` 가 이미 들어 있다.
            args: [...args, "--input-format", "stream-json"],
            // 사용자가 워킹 폴더(프로젝트)를 지정했으면 거기서 실행 — 빌드/파일 생성이 프로젝트에 일어난다.
            // 미지정이면 쓰기 가능한 전용 폴더(packaged 앱은 cwd가 비쓰기/루트라 claude가 exit 1).
            cwd: runCwd,
            env: runEnv,
            model: runReq.model,
            poolKey,
            mcpConfigDigest: mcpSwap?.digest ?? null,
          }),
        retainExecutableOwner,
      );
      // A process opened with --resume holds that native session from its spawn, before its first init names it: a
      // sibling handoff (retireClaudeModelSiblings) must see the holder in that window too.
      if (lease.fresh && resumeSessionId && !lease.session.nativeSessionId) lease.session.nativeSessionId = resumeSessionId;
    } catch (error) {
      // A turn-scoped process only adds steering to a turn that ran one-shot before: a busy project residency keeps it one-shot.
      if (!turnScopedResidency && error && typeof error === "object" && "code" in error && error.code === WORK_PROJECT_RESIDENCY_BUSY_CODE) {
        throw error;
      }
      // 상주 세션을 못 열었으면 조용히 1회성 경로로 — 사용자에게 차이가 없어야 한다.
      lease = null;
      if (resumeSessionId && executableOwner) {
        // A one-shot fallback can still mutate the provider's native session. Do not leave an
        // idle resident with the same native id behind to replay stale local transcript state.
        const fallbackRetired = await handOverNativeSession(retireClaudeModelSiblings(pool, {
          owner: executableOwner,
          nativeSessionId: resumeSessionId,
          model: runReq.model,
          poolKey,
          retireSameModel: true,
        }));
        if (fallbackRetired > 0) modelHandoff = { retired: (modelHandoff?.retired ?? 0) + fallbackRetired, pending: 0 };
      }
    }
  }
  // Restart before writing, never retry a command that may have run. The
  // ordinary one-shot path below resumes the same conversation with fresh files.
  const staleCommand = lease && !lease.fresh && workChat && runReq.workCommandInput &&
    needsClaudeCommandRefresh(lease.session.advertisedCommands, runReq.workCommandInput.prompt,
      runCwd, disabledClaudeNames(personalSelection.items), lease.session.projectCommandVersions);
  if (lease && !lease.fresh && (staleCommand || lease.session.model !== (runReq.model?.trim() ?? ""))) {
    // The installed CLI accepts an idle stream-json control_request(set_model).
    // Only an acknowledged switch may receive the user turn; an old CLI or a
    // failed hook falls back to a fresh one-shot --resume with the requested model.
    const switched = !staleCommand && await setClaudeResidentModel(lease.session, runReq.model, req.signal);
    if (switched) modelHandoff = { retired: 0, pending: 0 };
    else {
      const retiredChild = lease.session.child;
      pool.discard(lease, staleCommand ? "turn-complete" : "error");
      lease = null;
      try { await waitForRetiredCliExit(retiredChild); }
      catch (error) { cleanupSysFile(); cleanupAgentAppMcpConfig(); throw error; }
    }
  }
  /*
   * A reused resident still runs the previous invocation's MCP servers, whose launch handles and capability files Main
   * revoked when that invocation ended. Swap in this invocation's servers (same grant: the pool key matched) and wait for
   * the acknowledgement before the turn. Identical config bytes (a session-scoped grant) need no swap. Anything short of
   * success with no per-server error discards the resident; the turn then runs one-shot with this config, as before.
   */
  if (lease && !lease.fresh && mcpSwap && lease.session.mcpConfigDigest !== mcpSwap.digest) {
    const payload = claudeMcpSwapPayload(mcpSwap.servers, runEnv);
    const response = payload
      ? await sendClaudeResidentControl(lease.session, { subtype: "mcp_set_servers", servers: payload },
        { timeoutMs: CLAUDE_MCP_SWAP_TIMEOUT_MS, ...(req.signal ? { signal: req.signal } : {}) })
      : null;
    if (claudeMcpSwapApplied(response)) {
      lease.session.mcpConfigDigest = mcpSwap.digest;
    } else {
      if (response?.subtype === "error" && /unsupported control request/i.test(String(response.error ?? ""))) {
        executableState.mcpSwapUnsupported = true;
      }
      if (!req.signal?.aborted) events.onStatus(`[residency] mcp_swap_refused kind=${KIND}`);
      const retiredChild = lease.session.child;
      pool.discard(lease);
      lease = null;
      try { await waitForRetiredCliExit(retiredChild); }
      catch (error) { cleanupSysFile(); cleanupAgentAppMcpConfig(); throw error; }
    }
  }
  if (req.signal?.aborted) {
    if (lease) { pool.discard(lease); lease = null; }
    cleanupSysFile();
    cleanupAgentAppMcpConfig();
    throw abortReasonError(req);
  }
  const session = lease?.session ?? null;
  // A fresh native id binds the dispatched seed snapshot at root system/init;
  // only its valid terminal result acknowledges delivery, never init/stdin alone.
  let contextSessionId = session?.nativeSessionId ?? resumeSessionId;
  let initialSeedCompacted = false;
  let compactionsThisTurn = 0;
  if (contextSessionId && lease?.fresh) {
    invalidateStableTurnContext({ chatId: contextChatId, runtimeKind: KIND, sessionId: contextSessionId });
  }
  // Use semantic request authority, not transport argv/pool identity: resume vs
  // fresh argument order, one-shot vs pooled carriers and materialized temporary
  // MCP filenames must not make an unchanged native contract look new.
  const contextFingerprint = crypto.createHash("sha256").update(JSON.stringify([fingerprint,
    runtimeSessionOwnerId ?? null, isolateRuntimeSessionOwner, runReq.systemPrompt, runReq.locale,
    runReq.permission, runReq.approvalsReviewer, runReq.model, runReq.effort,
    runReq.forceSurface, runReq.browserOnly, runReq.minimalObservation, runReq.desktopControlGrant,
    // The MCP config/broker file paths are per-invocation names; the allowed tool list identifies the servers.
    runReq.isolatedMcpConfig, runReq.mcpAllowedTools, executableIdentity.fingerprint,
    runCwd, runEnv.CLAUDE_CONFIG_DIR])).digest("hex");
  let resumeContext = contextSessionId ? dedupeStableTurnContext({ chatId: contextChatId, runtimeKind: KIND,
    sessionId: contextSessionId, contextFingerprint, ...stableContextSnapshot,
    ...(session ? { retention: "native-compaction" as const } : {}) }) : undefined;
  let stableContextAcknowledged = false;
  if (resumeContext) {
    continuationPrompt = composeResumeTurnPrompt(runReq.userPrompt,
      [gapContext, resumeContext.text].filter(Boolean).join("\n\n"), runReq.locale);
    if (resumeSessionId) flatUser = continuationPrompt;
    if (resumeContext.skipped && process.env.AGENTLAS_PROMPT_DEBUG) {
      console.warn(`[prompt] stable turn-context blocks skipped=${resumeContext.skipped} savedBytes=${resumeContext.savedBytes} chat=${runReq.chatId ?? "-"}`);
    }
  }

  /*
   * A one-shot turn speaks the same uuid'd stream-json input as a resident one.
   * Measured offline on the installed 2.1.302: a uuid'd stream-json message is queued, run and answered before the CLI
   * exits on stdin EOF, and that turn's init, assistant and result frames carry the uuid as user_message_uuid(s); the
   * result of a plain-text prompt carries none. Production 2026-10-18 (Yotube Goal turn fd5f52e7, 1.3.67): a resumed
   * one-shot first ran the task notifications the session had queued for its earlier background tasks, and the CLI joined
   * the prompt into that turn, so the turn's result was attributed to the task notification. With no uuid to tell it was
   * ours, the root result read as background work: the 5 s exit grace never started, the process lived until every
   * background subagent finished (28 and 39 minutes), and the last result, a background one, left the pass "uncertain".
   * Both passes went unsettled and the Goal turn failed red with runtime_turn_unsettled.
   */
  const oneShotJson = !session;
  /** A process of this turn that may outlive its settlement (background work): ended and awaited in finally. */
  let lingeringChild: ChildProcess | null = null;
  /** Background tasks this turn's process still runs (AD-3): visible at the root result, ended with the process. */
  const backgroundTasks = new ClaudeBackgroundTasks();
  const shellGate = (req.permission === "write" && !runReq.browserOnly && !runReq.untrustedNoTools) || remoteRowShellGateWanted(runReq)
    ? openShellDeleteGate(shellGateKey, {
      runtime: KIND, sessionKey: toolApprovalSessionKey(KIND, runReq.chatId, runCwd),
      ...((req.approvalChatId ?? runReq.chatId) ? { chatId: (req.approvalChatId ?? runReq.chatId)! } : {}),
      ...(runReq.agentId ? { agentId: runReq.agentId } : {}), cwd: runCwd,
      ...(req.unattended ? { unattended: true } : {}), ...(req.signal ? { signal: req.signal } : {}),
    }) : null;
  try {
    return await new Promise<RunnerResult>((resolve, reject) => {
    const rejectRuntime = (error: unknown) => {
      reject(
        runReq.untrustedNoTools
          ? createUntrustedRuntimeFailure()
          : error instanceof Error
            ? error
            : new Error(String(error)),
      );
    };
    let child: ReturnType<typeof spawnCli>;
    const runtimeAttemptId = crypto.randomUUID();
    let turnDispatchAttempted = false;
    /*
     * This turn's own client uuid on a resident process. Measured offline on 2.1.301: the CLI answers a uuid'd
     * stream-json user message with command_lifecycle queued/started frames and stamps the uuid as user_message_uuid(s)
     * on that turn's init, assistant and result frames. It binds settlement to this turn (a result raised by background
     * work carries none of our uuids) and gives native steering a confirmed turn to target.
     */
    const turnUuid = session || oneShotJson ? crypto.randomUUID() : null;
    /** Client uuids this runner turn owns: the turn message and every direction steered into it. */
    const ownUuids = new Set<string>(turnUuid ? [turnUuid] : []);
    /** Owned uuids a result of ours answered (its user_message_uuids). */
    const answeredUuids = new Set<string>();
    /** Owned directions the CLI dropped before they ran (command_lifecycle cancelled / discarded / refused). */
    const droppedUuids = new Set<string>();
    let turnAcknowledged = false;
    let lifecycleObserved = false;
    /** null = unknown; false = the CLI turn now streaming answers another message (a background notification). */
    let cliTurnOwned: boolean | null = null;
    /** A result answered every owned uuid: the turn is settling and takes no further direction. */
    let turnClosing = false;
    const steerWaiters = new Map<string, (result: RunnerNativeSteerResult) => void>();
    let nativeTurnController: RunnerNativeTurnController | null = null;
    const settleSteerWaiters = (decide: (uuid: string) => RunnerNativeSteerResult): void => {
      for (const [uuid, resolveSteer] of [...steerWaiters]) {
        steerWaiters.delete(uuid);
        try { resolveSteer(decide(uuid)); } catch { /* a waiter settles its own receipt */ }
      }
    };
    // The interrupt receipt names what survives a Stop (still_queued: it will still run, so it is never sent again) and
    // what the Stop withdrew (cancelled: it never reached the model).
    const settleSteersFromInterrupt = (receipt: ClaudeInterruptReceipt | null): void => {
      if (receipt) {
        events.onStatus(`[runtime-session] interrupt_receipt kind=${KIND} still_queued=${receipt.stillQueued.length} cancelled=${receipt.cancelled.length}`);
        for (const uuid of receipt.cancelled) if (ownUuids.has(uuid) && uuid !== turnUuid) droppedUuids.add(uuid);
      }
      settleSteerWaiters((uuid) => receipt?.cancelled.includes(uuid)
        ? { status: "rejected", code: "native_steer_cancelled", reason: "Stop withdrew this direction before Claude read it." }
        : receipt?.stillQueued.includes(uuid)
          ? { status: "uncertain", code: "native_steer_still_queued", reason: "The direction survived the stop in Claude's queue; it is not sent again." }
          : { status: "uncertain", code: "native_steer_ack_lost", reason: "The turn ended before Claude took this direction in." });
    };
    if (session) {
      child = session.child;
      // The CLI's sandbox leaves a hidden `.claude/.cc-writes` in the working folder; it is removed when the last process there exits (cli-staging-leftovers.ts).
      watchCliStagingFolder(runCwd, child);
    } else {
      try {
        child = spawnCli(bin, oneShotJson ? [...args, "--input-format", "stream-json"] : args, {
          stdio: ["pipe", "pipe", "pipe"],
          env: runEnv,
          cwd: runCwd,
          // POSIX 그룹킬 대상 — 취소/앱종료 시 CLI가 띄운 MCP 서버·빌드 손자까지 정리.
          ...detachedSpawnOpts(),
        });
      } catch (error) {
        cleanupSysFile();
        cleanupAgentAppMcpConfig();
        // Starting the process throws the errnos it does not report as an event (ENOTDIR, EPERM...): no process, nothing ran.
        rejectRuntime(spawnStartFailureRefusal(null, error, { runtimeKind: KIND, cwd: runCwd, locale: req.locale }) ?? error);
        return;
      }
      trackRunChild(child);
      watchCliStagingFolder(runCwd, child);
      lingeringChild = child;
      turnDispatchAttempted = true;
      // Context-reduction C01: a one-shot spawn seeds history+context (fresh) or sends a delta onto a resumed session (--resume).
      reportModelPayload(() => ledgerFromCliSent({ mode: resumeSessionId ? "reopen" : "fresh", sentText: flatUser, req: runReq,
        systemText: !resumeSessionId || resumeAppendArgs.length > 0 ? seededSystemPrompt : null,
        historyInSentText: !resumeSessionId, hostContextInSystem: !resumeSessionId, hostContextText: runReq.turnContext }));
      events.onRuntimeAttemptStarted?.(runtimeAttemptId);
      // The same message shape as writeClaudeResidentTurn; stdin then ends (the CLI runs what it read, then exits).
      writeStdin(child, oneShotJson
        ? `${JSON.stringify({ type: "user", message: { role: "user", content: claudeInputBlocks(flatUser, commandSuffix(flatUser, turnUuid), inlineImages) }, parent_tool_use_id: null, uuid: turnUuid })}\n`
        : flatUser);
    }
    // ★호스트 소유 생존 신호 — 러너 공통 규칙(runner.ts startCliHeartbeat 주석 참고).
    //   stream-json이라도 긴 생각/도구 구간은 수 분 침묵할 수 있고, 그 침묵은
    //   무활동 워치독에게 사망과 구별되지 않는다.
    const stopHeartbeatOnly = startCliHeartbeat(child, events.onStatus, "claude");
    // ★호스트 소유 침묵 한도(runner.ts startCliSilenceGuard): 자식이 낸 바이트·이벤트만 센다. 가드는 트리만 죽이고,
    // 아래 settle 이 유일한 정산 경로로 timeout 실패를 만든다. 사용자 취소·result 를 받은 턴은 건드리지 않는다.
    const silenceWindowMs = cliSilenceWindowMs(req.env ?? process.env);
    const silence = startCliSilenceGuard(child, {
      label: "claude", onStatus: events.onStatus, windowMs: silenceWindowMs,
      toolWindowMs: cliToolSilenceWindowMs(req.env ?? process.env), kill: () => killCliTree(child),
    });
    const stopHeartbeat = (): void => { stopHeartbeatOnly(); silence.stop(); };
    // ★죽은 자식이 close를 안 보내면 이 실행은 영영 안 끝난다 — runner.ts 주석 참고.
    // 상주 세션은 열 때 한 번만 건다(턴마다 걸면 리스너가 쌓인다).
    if (!session) {
      ensureChildCloseAfterExit(child, () => {
        events.onStatus("claude: process exited without closing its output — settling the run");
      });
    }

    // 취소 — 사용자가 Stop을 누르면 자식 프로세스 트리 종료. 병렬 세션 각각 독립 취소.
    // 상주 세션은 취소와 함께 버린다(상태를 모르는 세션을 다음 턴에 물려주지 않는다).
    //
    // Stop ends the turn through the CLI first (resident: control_request interrupt;
    // one-shot: SIGINT to the CLI), so the turn is recorded before the tree is
    // killed — SIGTERM alone records no result, and a steering message resumes
    // exactly this session. The tree kill still follows after a bounded grace.
    const onAbort = () => {
      broken = true;
      const graceful = session
        // Stop means stop: queued directions are withdrawn too where the CLI advertises it (interrupt_cancel_queued_v1).
        ? interruptClaudeResidentTurn(session, {
            cancelQueued: session.capabilities?.has("interrupt_cancel_queued_v1") === true,
            onReceipt: settleSteersFromInterrupt,
            receiptTimeoutMs: CLAUDE_INTERRUPT_GRACE_MS,
          })
        : process.platform !== "win32" && child.pid != null && child.exitCode === null && child.signalCode === null
          && (() => { try { return child.kill("SIGINT"); } catch { return false; } })();
      if (!graceful) {
        if (session) settleSteersFromInterrupt(null);
        killCliTree(child);
        return;
      }
      const fallback = setTimeout(() => killCliTree(child), CLAUDE_INTERRUPT_GRACE_MS);
      fallback.unref?.();
      // The leader exiting early still leaves its process group (MCP servers) to reap.
      child.once("close", () => { clearTimeout(fallback); killCliTree(child, 500); });
    };
    if (req.signal) {
      if (req.signal.aborted) onAbort();
      else req.signal.addEventListener("abort", onAbort, { once: true });
    }

    let acc = "";
    // 현재 메시지의 토큰 델타(stream_event) 누적분 — assistant 메시지 이벤트가 오면
    // 그 권위 전문으로 acc에 폴드되고 비워진다(델타 누락/중복이 있어도 자가 교정).
    let cur = "";
    let finalText = "";
    let tokens: number | undefined;
    let observedUsage: { inputTokens: number; outputTokens: number; cachedInputTokens?: number } | undefined;
    /** The runner turn's usage receipt: the sum of its own CLI results (addClaudeResultUsage). observedUsage is its logical half. */
    let usageReceipt: ClaudeUsageReceipt | undefined;
    // One incomplete root result makes the turn total unknown; the separate output token meter stays measured.
    let usageIncomplete = false;
    /** Usage of results this runner turn did not take as its own (background-attributed turns, sidechains): counted, never added. */
    const unattributedUsage = { results: 0, inputTokens: 0, outputTokens: 0 };
    /** Results that carried a `usage` block addClaudeResultUsage could not read (not exact non-negative integers): their spend is unknown, never added, and counted. */
    const unreadableUsage = { results: 0 };
    const noteUnreadableResultUsage = (): void => { unreadableUsage.results += 1; };
    const noteUnattributedResultUsage = (ev: Record<string, unknown>): void => {
      const usage = addClaudeResultUsage(undefined, ev.usage as ClaudeResultUsage | undefined)?.observed;
      if (!usage) {
        if (ev.usage) noteUnreadableResultUsage();
        return;
      }
      if (!Number.isSafeInteger(unattributedUsage.inputTokens + usage.inputTokens)
        || !Number.isSafeInteger(unattributedUsage.outputTokens + usage.outputTokens)) return;
      unattributedUsage.results += 1;
      unattributedUsage.inputTokens += usage.inputTokens;
      unattributedUsage.outputTokens += usage.outputTokens;
    };
    let usageSettled = false;
    /**
     * The turn's usage, reported once when the turn ends: the receipt for the attempt (total, cached read) and its split
     * (raw input, cache writes), both from the same sum. A receipt per result would give the collectors two different
     * totals for one attempt, which they read as a conflict and drop. The stream reader swallowed a throwing observer
     * when this ran inside the result handler; the turn's settlement still does not depend on one.
     */
    const settleUsage = (): void => {
      if (usageSettled) return;
      usageSettled = true;
      try {
        if (unattributedUsage.results > 0) {
          events.onStatus(`[runtime-session] result_usage_unattributed kind=${KIND} results=${unattributedUsage.results}`
            + ` input=${unattributedUsage.inputTokens} output=${unattributedUsage.outputTokens}`);
        }
        if (unreadableUsage.results > 0) events.onStatus(`[runtime-session] result_usage_unreadable kind=${KIND} results=${unreadableUsage.results}`);
        if (!usageReceipt || usageIncomplete) return;
        events.onTerminalObservedUsage?.(usageReceipt.observed, runtimeAttemptId);
        events.onModelUsageDetail?.(runtimeAttemptId, usageReceipt.detail);
      } catch { /* accounting observers never decide the turn */ }
    };
    /** Input of the turn's last root model request (fresh + cache read + cache write): what the next request starts from. */
    let contextInputTokens: number | undefined;
    let contextCachedInputTokens: number | undefined;
    /** The window the CLI reported for the turn's root model (claudeReportedContextWindow): the 80% rotation's W. */
    let contextWindowTokens: number | undefined;
    /** Root assistant messages only; result.modelUsage may include resumed turns. */
    const turnModel = new ClaudeTurnModelTracker();
    let stderr = "";
    let structuredRuntimeError: Error | null = null;
    /**
     * `--resume` named a session the CLI never wrote to disk: an error result with zero turns
     * ("No conversation found with session ID"). Measured 2026-09-25: an owner pause that stopped
     * the first turn while the CLI was starting stored the init session id; the owner's Resume then
     * failed at once as "claude error", and the Goal blocked on checkpoint_producer_no_effects.
     */
    let resumedConversationMissing = false;
    /** The typed cause of a zeroed startup-refusal result (claudeStartupRefusal): nothing ran and the binding stays. */
    let startupFailureReason: string | undefined;
    /** result_facts status lines this runner turn wrote (bounded). */
    let resultFactsEmitted = 0;
    /** 스트림 표식이 말한 실패 — 있으면 종료코드와 무관하게 이 턴은 답이 아니다. */
    let runnerFailure: import("./runner").RunnerFailure | null = null;
    /** The CLI relayed the usage window's own refusal (rate_limit_event "rejected"); see usageRefusedBeforeModel. */
    let usageWindowRejected = false;
    /** A stream delta or a non-synthetic assistant message: the model ran (the CLI's refusal notice is a "<synthetic>" message). */
    let modelWorkSeen = false;
    /** Stream events of a shape this adapter understands (assistant/user content, stream_event, typed result, ...). Zero + exit 0 = runtime_protocol_unrecognized. */
    let recognizedEventCount = 0;
    let lastEmit = 0;
    let sessionId: string | undefined;
    let commandInit: ReturnType<typeof claudeCommandInit> = null;
    let reviewCatalogOnly = false;
    let reviewFailure: RunnerFailure | undefined;
    let terminalSessionId = contextSessionId ?? null;
    let accCapped = false;
    // 런어웨이 출력(예: 장기 실행 GUI/서버 로그가 끝없이 스트리밍되는 명령)으로부터
    // 메모리를 보호한다. acc를 무제한 누적 + 매 partial마다 전체를 렌더러로 보내면
    // 메인 문자열과 렌더러 DOM이 동시에 폭주해 앱이 OOM된다(수십 GB). 2MB로 상한.
    const MAX_ACC = 2 * 1024 * 1024;
    const combined = () => (cur ? (acc ? acc + "\n" : "") + cur : acc);
    const capCombined = () => {
      if (accCapped || acc.length + cur.length < MAX_ACC) return;
      acc =
        combined().slice(0, MAX_ACC) +
        (req.locale === "ko"
          ? "\n\n[출력이 너무 길어 잘렸습니다 — 런어웨이 출력 메모리 보호]"
          : "\n\n[Output truncated — runaway output memory guard]");
      cur = "";
      accCapped = true;
    };
    // force: 도구 이벤트 직전 강제 플러시 — 스로틀로 밀린 본문 꼬리가 도구 카드 아래로
    // 밀리지 않게 앵커(anchorTextLen) 좌표를 최신으로 맞춘다. (중복 방출은 service의
    // 빈-델타 가드가 걸러낸다)
    const emitPartial = (force = false) => {
      const now = Date.now();
      if (!force && now - lastEmit <= 60) return;
      events.onPartial(combined());
      lastEmit = now;
    };

    // ── 라이브 토큰 카운트 — 상태줄 "{N}s · {tokens} tokens" 실시간 갱신용 ──
    // message_delta의 usage.output_tokens(현재 메시지 누적 실측)를 우선하고, 실측이 아직
    // 없는 스트리밍 구간은 델타 문자 수/4로 추정한다. 렌더러 표시는 단조 증가만 허용.
    let usageBase = 0; // 완결된 메시지들의 output_tokens 합
    let curMsgUsage = 0; // 현재 메시지의 마지막 usage 실측
    let curMsgEstChars = 0; // 현재 메시지에서 스트리밍된 문자 수(텍스트+thinking) — 추정용
    let lastUsageEmit = 0;
    let lastUsageVal = 0;
    const emitUsage = (force = false) => {
      const val = usageBase + Math.max(curMsgUsage, Math.ceil(curMsgEstChars / 4));
      if (val <= lastUsageVal) return;
      const now = Date.now();
      if (!force && now - lastUsageEmit < 500) return;
      lastUsageVal = val;
      lastUsageEmit = now;
      events.onUsage?.(val);
    };

    // ── thinking 구간 추적 — 상태줄 "생각 중…" 회전과 "N초 동안 생각함"의 근거 ──
    const thinkingBlocks = new Set<number>();
    let thinkingStartedAt = 0;
    const endThinking = () => {
      if (thinkingBlocks.size === 0) return;
      thinkingBlocks.clear();
      events.onThinking?.("end", Date.now() - thinkingStartedAt);
    };

    const toolNameById = new Map<string, string>();
    const toolRequestReplay = new ToolRequestReplayGuard();
    // Claude's own checklist (TodoWrite / TaskCreate·TaskUpdate·TaskList·TaskGet), from tool input + structured
    // tool_use_result only. Every product run offers these tools (claude-product-home.ts CLAUDE_PRODUCT_RUN_ENV).
    const planTracker = new ClaudeTaskPlanTracker();
    const emitPlan = createRuntimePlanEmitter(events.onPlan);

    /**

     * Claude implements --json-schema as a synthetic "StructuredOutput" tool call: the answer channel,

     * not an operation. Emitting it as a tool event made every schema-bound verifier judgment fail

     * closed with verification_effects_tool_observed (isolated live run 2026-09-25, after batch

     * judgments gained an output schema in 9353befb) and the Goal blocked on verification_unavailable.

     */

    const answerChannelToolIds = new Set<string>();
    /**
     * The structured answer itself (StructuredOutput input). With --json-schema, claude 2.1.282 streams prose first
     * (e.g. "4") and carries the schema JSON only here and in result.result; the display used to prefer the streamed
     * prose, so every schema-bound judgment on claude returned prose and automatic-goal intake failed
     * (automatic_goal_intake_unavailable — routed defect R1, 2026-09-25).
     */
    let structuredAnswer: string | null = null;
    const toolInputById = new Map<string, unknown>();
    const nativeFileProofById = new Map<string, NativeFileProofTicket>();
    const settledToolResultSignatures = new Map<string, string>();
    const settleNativeFileProof = (toolId: string | undefined, isError: boolean): void => {
      if (!toolId) return;
      const ticket = nativeFileProofById.get(toolId);
      try { if (!isError) ticket?.complete(); }
      finally { nativeFileProofById.delete(toolId); }
    };
    /*
     * ★무엇이 막혔는지는 거부 문구가 아니라 **그 호출**이 안다.
     *
     * claude 의 거부 tool_result 는 "This command requires approval" 한 줄이고 명령을
     * 담지 않는다(실측). 그래서 이름 없이 "도구가 막혔다"고만 알리게 되는데, 그건
     * 사용자에게 아무 정보가 아니다. tool_use 는 같은 id 로 먼저 지나가므로, 그때 무엇을
     * 하려 했는지 적어 두면 거부가 왔을 때 정확히 이름을 붙일 수 있다 — 추측이 아니라 연결.
     */
    const toolCallById = new Map<string, { name: string; detail?: string }>();
    const detailOfToolInput = (input: unknown): string | undefined => {
      if (!input || typeof input !== "object") return undefined;
      const o = input as Record<string, unknown>;
      for (const key of ["command", "file_path", "path", "url", "pattern"]) {
        const v = o[key];
        if (typeof v === "string" && v.trim()) return v.trim().slice(0, 300);
      }
      return undefined;
    };

    /*
     * ★승인이 없어 막힌 도구 호출을 사용자에게 말한다.
     *
     * 헤드리스에는 승인할 사람이 없어서 CLI가 그런 호출을 거부로 처리하고, 세션에는
     * `toolDenialKind: "user-rejected"` 로 남는다 — 사용자는 아무것도 거절한 적이 없는데도.
     * 예전에는 그 tool_result가 다른 도구 결과와 똑같이 흘러가 화면에 아무 표시도 남지
     * 않았다. 파일 편집은 되는데 `npm test`나 `git commit`만 조용히 안 되는 상태였다.
     *
     * 실행을 실패로 끝내지는 않는다(막힌 것이지 깨진 것이 아니다). 대신 대화에 남는
     * 사실로 올려서, 사용자가 권한을 올릴지 다시 시킬지 정할 수 있게 한다.
     */
    const announcedApprovalBlocks = new Set<string>();
    const announceApprovalBlock = (resultText: string, toolId?: string): void => {
      const blocked = detectApprovalRequired(resultText);
      if (!blocked) return;
      const call = toolId ? toolCallById.get(toolId) : undefined;
      const what0 = blocked.blocked ?? call?.detail;
      /*
       * 같은 tool_result 가 assistant 메시지와 user 메시지 두 경로로 들어온다(실측: 같은
       * 요청이 승인 카드에 두 번 떴다). 호출 id 를 열쇠에 넣어 한 호출은 한 번만 알린다.
       */
      const key = `${toolId ?? ""}|${what0 ?? blocked.message.slice(0, 120)}`;
      if (announcedApprovalBlocks.has(key)) return;
      announcedApprovalBlocks.add(key);
      const denial = {
                ...(runReq.signal ? { signal: runReq.signal } : {}),
        runtime: KIND,
        // 선택("다음부터 허용")을 반영하려면 어느 세션의 결정인지 알아야 한다.
        sessionKey: `${KIND}:${runReq.chatId ?? runReq.cwd ?? "default"}`,
        tool: call?.name ?? (blocked.blocked ? "Bash" : "tool"),
        detail: what0,
        cwd: runReq.cwd,
        deniedBy: "runtime-headless" as const,
      };
      const alreadyDeclined = announcedCallDeclined(denial);
      announceToolDenied(denial);
      // A path is shown by the card itself; in this line it only reaches the phone as the mask "[local-path]".
      // An MCP tool id (mcp__<server>__<tool>) is said as its tool words ("hephaestus network status"), never the raw id.
      const shown = what0 ? (/^mcp__.+?__(.+)$/.exec(what0)?.[1]?.replace(/_+/g, " ").trim() || what0) : what0;
      const what = shown && !path.isAbsolute(shown) && !/^[A-Za-z]:[\\/]/.test(shown) ? `: ${shown}` : "";
      // "자동으로 거부됐다"는 문장은 사람에게 '끝났다'로 읽힌다(페르소나 루프 라운드 1: 배너가 떠 있었는데도 실패로 기록).
      // 다음 행동 — 아래 승인 배너에서 허용 — 을 문장 안에 넣는다.
      const ko = alreadyDeclined ? `권한이 없어 이 단계는 하지 않았습니다${what}.`
        : `권한이 필요해 이 단계가 멈췄습니다${what}. 사용자가 거절한 것이 아닙니다 — 아래 "전체 액세스로 진행할까요?"에서 허용하면 여기서부터 이어집니다.`;
      const en = alreadyDeclined ? `This step was not done because it has no permission${what}.`
        : `This step stopped because it needs permission${what}. You did not reject it — allow it in "Continue with full access?" below and it resumes from here.`;
      events.onNotice?.({
        level: "warning",
        code: "approval-required",
        message: runReq.locale === "ko" ? ko : en,
        i18n: { ko, en },
      });
    };

    /*
     * 샌드박스 즉사(SIGILL·exit 132 등)는 권한 거절 문장이 없어 위 판별을 지나친다 — 라운드 2 실측:
     * 에뮬레이터가 seatbelt 안에서 가상화 엔진을 올리다 132 로 죽었고 배너가 안 떠 사람이 누를 것이 없었다.
     * 쓰기 샌드박스가 실제로 켜진 실행에서만, Bash 결과에 한해, 같은 approval-required 통로로 승격 칩을 띄운다.
     * (전체 액세스에는 샌드박스가 없으니 거기서의 132 는 진짜 기계 문제다 — 부르지 않는다.)
     */
    // Windows write runs carry no OS sandbox (claudeWorkspaceSandboxSettings), so a 132 there is not a sandbox kill.
    const sandboxActive = Boolean(executionSettings) && req.permission === "write" && process.platform !== "win32";
    /*
     * 끊긴 MCP 서버(실측: 컴퓨터 유즈 35건 "is not connected")는 이 턴 안에서 못 살린다 — 사람에게 한 번 말하고,
     * 앱 로그에 남긴다. 모델 쪽은 시스템 프롬프트 꼬리(toolOutageGuidance)가 "반복하지 말고 끝내라"를 맡는다.
     */
    const announcedOutages = new Set<string>();
    const announceMcpOutage = (resultText: string): void => {
      const outage = detectMcpServerDisconnected(resultText);
      if (!outage || announcedOutages.has(outage.serverKey)) return;
      announcedOutages.add(outage.serverKey);
      console.warn(`[mcp-proxy] tool result reports server disconnected server=${outage.serverKey} chat=${runReq.chatId ?? "-"}`);
      const notice = mcpOutageNotice(outage.serverKey, runReq.locale);
      events.onNotice?.({ level: "warning", code: "mcp-server-disconnected", message: notice.message, i18n: { ko: notice.ko, en: notice.en } });
    };
    const announceSandboxDeath = (resultText: string, toolId?: string): void => {
      announceMcpOutage(resultText);
      if (!sandboxActive) return;
      const call = toolId ? toolCallById.get(toolId) : undefined;
      if (call && call.name !== "Bash") return;
      const denial = detectSandboxLaunchDenial(resultText);
      if (denial) {
        const key = `${toolId ?? ""}|sandbox-launch|${denial.launcher}`;
        if (announcedApprovalBlocks.has(key)) return;
        announcedApprovalBlocks.add(key);
        announceToolDenied({
                ...(runReq.signal ? { signal: runReq.signal } : {}),
          runtime: KIND,
          sessionKey: `${KIND}:${runReq.chatId ?? runReq.cwd ?? "default"}`,
          tool: call?.name ?? "Bash",
          detail: call?.detail,
          cwd: runReq.cwd,
          deniedBy: "runtime-headless",
        });
        const notice = sandboxLaunchDenialNotice(denial.launcher, call?.detail, runReq.locale);
        events.onNotice?.({ level: "warning", code: "approval-required", message: notice.message, i18n: { ko: notice.ko, en: notice.en } });
        return;
      }
      const signal = detectSandboxDeath(resultText);
      if (!signal) return;
      const key = `${toolId ?? ""}|sandbox-death|${signal.evidence}`;
      if (announcedApprovalBlocks.has(key)) return;
      announcedApprovalBlocks.add(key);
      announceToolDenied({
                ...(runReq.signal ? { signal: runReq.signal } : {}),
        runtime: KIND,
        sessionKey: `${KIND}:${runReq.chatId ?? runReq.cwd ?? "default"}`,
        tool: call?.name ?? "Bash",
        detail: call?.detail,
        cwd: runReq.cwd,
        deniedBy: "runtime-headless",
      });
      const notice = sandboxDeathNotice(signal, call?.detail, runReq.locale);
      events.onNotice?.({
        level: "warning",
        code: "approval-required",
        message: notice.message,
        i18n: { ko: notice.ko, en: notice.en },
      });
    };

    let agentAppMcpInitFailed = false;
    let agentAppMcpInitConnected = false;
    let agentAppMcpUnavailableNotified = false;
    const markAgentAppMcpUnavailable = () => {
      if (agentAppMcpUnavailableNotified) return;
      agentAppMcpUnavailableNotified = true;
      try { runReq.onAgentAppMcpRuntimeUnavailable?.(); } catch { /* receipt reconciliation is best effort */ }
    };

    const truncateUi = (s: string, max = 12000): string =>
      s.length > max ? `${s.slice(0, max)}…` : s;
    const stringifyToolPayload = (payload: unknown): string => {
      if (typeof payload === "string") return payload;
      if (Array.isArray(payload)) {
        // MCP tool results use this array for more than prose. The old
        // compatibility shortcut joined only `text` fields, which silently
        // discarded standard `image`, `audio`, `resource`, and
        // `resource_link` content before it reached the Desktop surfaces.
        // Keep the readable shortcut for text-only arrays, but preserve the
        // typed envelope whenever a rich content item is present.
        const hasRichContent = payload.some((item) => (
          item && typeof item === "object" && !Array.isArray(item)
          && typeof (item as { type?: unknown }).type === "string"
          && (item as { type: string }).type !== "text"
        ));
        if (hasRichContent) {
          // Never place raw base64 media bytes in the live UI or run ledger.
          // Main binds a verified file artifact separately; the readable text
          // metadata remains available for status/debugging.
          const summary = payload.map((item) => {
            if (!item || typeof item !== "object" || Array.isArray(item)) return item;
            const block = item as Record<string, unknown>;
            const type = typeof block.type === "string" ? block.type : "unknown";
            if (type === "text") return { type, text: typeof block.text === "string" ? block.text : "" };
            if (type === "image" || type === "audio") {
              const mimeType = typeof block.mimeType === "string"
                ? block.mimeType
                : typeof block.mime_type === "string"
                  ? block.mime_type
                  : undefined;
              return { type, ...(mimeType ? { mimeType } : {}), mediaAvailable: true };
            }
            if (type === "resource") {
              const resource = block.resource && typeof block.resource === "object" && !Array.isArray(block.resource)
                ? block.resource as Record<string, unknown>
                : null;
              return {
                type,
                ...(typeof resource?.uri === "string" ? { uri: resource.uri } : {}),
                ...(typeof resource?.mimeType === "string" ? { mimeType: resource.mimeType } : {}),
                mediaAvailable: Boolean(resource?.blob),
              };
            }
            if (type === "resource_link") {
              return {
                type,
                ...(typeof block.uri === "string" ? { uri: block.uri } : {}),
                ...(typeof block.name === "string" ? { name: block.name } : {}),
                ...(typeof block.mimeType === "string" ? { mimeType: block.mimeType } : {}),
              };
            }
            return { type };
          });
          try { return JSON.stringify(summary); } catch { return "Rich MCP result"; }
        }
        const text = payload
          .map((item) => {
            if (typeof item === "string") return item;
            if (item && typeof item === "object" && "text" in item) {
              const text = (item as { text?: unknown }).text;
              return typeof text === "string" ? text : "";
            }
            return "";
          })
          .filter(Boolean)
          .join("\n");
        if (text) return text;
      }
      try {
        return JSON.stringify(payload ?? "", null, 2);
      } catch {
        return String(payload ?? "");
      }
    };

    function handleEvent(ev: {
      type?: string;
      subtype?: string;
      session_id?: string;
      uuid?: string;
      num_turns?: number;
      mcp_servers?: Array<{ name?: string; status?: string }>;
      slash_commands?: unknown;
      tools?: string[];
      message?: {
        model?: string;
        content?: Array<{
          type?: string;
          text?: string;
          name?: string;
          input?: unknown;
          id?: string;
          tool_use_id?: string;
          content?: unknown;
          is_error?: boolean;
        }>;
      };
      parent_tool_use_id?: string | null;
      isSidechain?: boolean;
      result?: unknown;
      // `result` 이벤트는 입력·출력·캐시 토큰을 **전부** 싣는다(실측 확인 2026-07-28).
      // 예전에는 output 만 읽고 나머지를 버려서, 할당 영수증의 `usage` 를 채울 수
      // 없었다 — 스키마가 non-null 일 때 입력·출력 둘 다를 요구하기 때문이다.
      usage?: {
        output_tokens?: number;
        input_tokens?: number;
        cache_read_input_tokens?: number;
        cache_creation_input_tokens?: number;
      };
      /** Session-cumulative usage, never a per-turn model receipt after --resume. */
      modelUsage?: Record<string, unknown>;
      error?: unknown;
      is_error?: boolean;
      terminal_reason?: string;
      origin?: { kind?: unknown } | null;
      deferred_tool_use?: unknown;
      stop_reason?: unknown;
      startup_failure_reason?: unknown;
      api_error_status?: number;
      rate_limit_info?: { status?: string; resetsAt?: number; errorCode?: string };
      event?: {
        type?: string;
        index?: number;
        content_block?: { type?: string };
        delta?: { type?: string; text?: string; thinking?: string };
        usage?: { output_tokens?: number };
      };
    }): void {
      reviewProof?.observe(ev);
      if (claudeStreamEventRecognized(ev)) recognizedEventCount += 1;
      if (hostObservation) {
        hostObservation.observe(ev);
        if (hostObservation.error) {
          killCliTree(child, 250);
          return;
        }
      }
      if (agentAppMcpInitFailed) return;
      const isAgentAppMcpInit = ev.type === "system" && ev.subtype === "init";
      if (isAgentAppMcpInit && !terminalSessionId && !ev.parent_tool_use_id && ev.isSidechain !== true
        && typeof ev.session_id === "string" && ev.session_id.trim()) {
        terminalSessionId = ev.session_id;
      }
      if (isAgentAppMcpInit) {
        recordClaudeCapabilityInit(ev.tools);
        if (workChat && !ev.parent_tool_use_id && !ev.isSidechain) {
          commandInit = claudeCommandInit(ev);
          if (session) session.advertisedCommands = residentCommandNames(commandInit && ev.slash_commands);
        }
      }
      if (
        hasExactUntrustedMcpGrant &&
        !runReq.agentAppMcpFallbackAttempted &&
        !agentAppMcpInitConnected &&
        !isAgentAppMcpInit &&
        // A typed startup refusal carries no model output and says why the CLI never reached init: it is that refusal,
        // not an unavailable MCP inventory (claudeStartupRefusal).
        !claudeStartupRefusal(ev as unknown as Record<string, unknown>)
      ) {
        // No model/tool/result event is trusted before Claude proves the exact
        // MCP inventory in system/init. Otherwise an init-less success could
        // leak a first answer before the no-tool replay starts.
        agentAppMcpInitFailed = true;
        markAgentAppMcpUnavailable();
        killCliTree(child, 250);
        return;
      }
      if (typeof ev.session_id === "string" && ev.session_id
        && !ev.parent_tool_use_id && ev.isSidechain !== true) {
        if (isAgentAppMcpInit && !contextSessionId && ev.session_id.trim()) {
          contextSessionId = ev.session_id;
          terminalSessionId = ev.session_id;
          invalidateStableTurnContext({ chatId: contextChatId, runtimeKind: KIND, sessionId: contextSessionId });
          if (!initialSeedCompacted) resumeContext = dedupeStableTurnContext({ chatId: contextChatId,
            runtimeKind: KIND, sessionId: contextSessionId, contextFingerprint, ...stableContextSnapshot,
            ...(session ? { retention: "native-compaction" as const } : {}) });
        }
        if (resumeContext?.delivery && ev.session_id !== resumeContext.delivery.identity.sessionId) {
          invalidateStableTurnContext(resumeContext.delivery.identity, true);
        }
        sessionId = ev.session_id;
        if (session) session.nativeSessionId = ev.session_id;
      }
      if (ev.type === "system" && ev.subtype === "compact_boundary"
        && !ev.parent_tool_use_id && ev.isSidechain !== true) {
        // G17: structured per-occurrence record (compact_metadata.{trigger,pre_tokens} when the CLI gives them).
        const compactMeta = (ev as { compact_metadata?: { trigger?: unknown; pre_tokens?: unknown } }).compact_metadata;
        compactionsThisTurn += 1;
        recordNativeCompaction({
          runtime: "claude-code", chatId: contextChatId, model: runReq.model, signal: "compact_boundary",
          nativeRef: typeof (ev as { uuid?: unknown }).uuid === "string" ? (ev as { uuid: string }).uuid : null,
          sessionRef: typeof ev.session_id === "string" ? ev.session_id : contextSessionId ?? null,
          reason: typeof compactMeta?.trigger === "string" ? compactMeta.trigger : null,
          tokensBefore: typeof compactMeta?.pre_tokens === "number" ? compactMeta.pre_tokens : null, tokensBeforeSource: "provider",
          compactionsThisTurn });
        if (!contextSessionId) initialSeedCompacted = true;
        else if (ev.session_id == null || ev.session_id === contextSessionId) {
          invalidateStableTurnContext({ chatId: contextChatId, runtimeKind: KIND, sessionId: contextSessionId }, true);
        }
      }
      if (ev.error === "authentication_failed") {
        runnerFailure = claudeFailureFromEvent(ev, finalText, runnerFailure, runReq.locale);
        structuredRuntimeError = new Error(
          runReq.locale === "ko"
            ? "Claude Code 로그인이 만료됐습니다. 설정에서 Claude를 다시 연결한 뒤 재시도해주세요."
            : "Claude Code is signed out. Reconnect Claude in Settings, then try again.",
        );
      }
      if (isAgentAppMcpInit && hasExactUntrustedMcpGrant &&
          !runReq.agentAppMcpFallbackAttempted) {
        // Claude has consumed the config and started the exact MCP inventory;
        // close the Windows pathname race before any model output is trusted.
        cleanupAgentAppMcpConfig();
        const expectedTools = [...(runReq.mcpAllowedTools ?? [])].sort();
        const expectedServers = hasExactWorkforceMcpGrant && workforceMcpConfig
          ? [...workforceMcpConfig.serverConfigKeys].sort()
          : ["agentlas-time"];
        const reportedTools = Array.isArray(ev.tools) && ev.tools.every((tool) => typeof tool === "string")
          ? [...ev.tools].sort()
          : [];
        const reportedServers = Array.isArray(ev.mcp_servers) && ev.mcp_servers.every((server) => (
          typeof server?.name === "string" && server.status === "connected"
        ))
          ? ev.mcp_servers.map((server) => server.name as string).sort()
          : [];
        agentAppMcpInitConnected = Boolean(
          JSON.stringify(reportedServers) === JSON.stringify(expectedServers) &&
          new Set(reportedTools).size === reportedTools.length &&
          JSON.stringify(reportedTools) === JSON.stringify(expectedTools)
        );
        if (!agentAppMcpInitConnected) {
          // Claude can omit, duplicate, or report a failed MCP bootstrap in
          // system/init and still exit 0. Stop before it answers under stale
          // tool authority, then replay once with the no-tool boundary.
          agentAppMcpInitFailed = true;
          markAgentAppMcpUnavailable();
          killCliTree(child, 250);
          return;
        }
      }
      // --include-partial-messages: 토큰 델타를 즉시 이어붙여 글자 단위 스트리밍을 만든다.
      // 본문은 text_delta만. thinking 블록은 본문에 싣지 않되 시작/종료 신호와 문자 수(토큰
      // 추정)는 소비한다 — 상태줄 "생각 중…" 회전의 근거 데이터.
      /*
       * A sub-agent (Task/Agent tool) streams as its own messages on this same
       * stdout, stamped with parent_tool_use_id = the root's tool_use id
       * (Claude Code 2.1.283: `yield{type:"assistant",…,parent_tool_use_id:e.parentToolUseID}`;
       * SDK type SDKAssistantMessage.parent_tool_use_id). Its text is the
       * sub-agent's report to the parent, delivered back as the Task tool_result —
       * never this turn's answer. Same class as the Codex spawn_agent leak
       * (52f4c734). Its tool calls stay visible as work; its text, thinking and
       * per-message usage counters do not touch the root answer.
       */
      const fromSubAgent = ev.parent_tool_use_id != null || ev.isSidechain === true;
      if (ev.type === "stream_event") {
        modelWorkSeen = true;
        if (fromSubAgent) return;
        const se = ev.event;
        if (se?.type === "message_start") {
          curMsgUsage = 0;
          curMsgEstChars = 0;
        } else if (se?.type === "message_delta" && se.usage?.output_tokens != null) {
          curMsgUsage = se.usage.output_tokens;
          emitUsage(true);
        } else if (se?.type === "message_stop") {
          usageBase += Math.max(curMsgUsage, Math.ceil(curMsgEstChars / 4));
          curMsgUsage = 0;
          curMsgEstChars = 0;
          endThinking();
        } else if (se?.type === "content_block_start") {
          const blockType = se.content_block?.type;
          if ((blockType === "thinking" || blockType === "redacted_thinking") && se.index != null) {
            if (thinkingBlocks.size === 0) {
              thinkingStartedAt = Date.now();
              events.onThinking?.("start");
            }
            thinkingBlocks.add(se.index);
          }
        } else if (se?.type === "content_block_stop") {
          if (se.index != null && thinkingBlocks.has(se.index)) {
            thinkingBlocks.delete(se.index);
            if (thinkingBlocks.size === 0) {
              events.onThinking?.("end", Date.now() - thinkingStartedAt);
            }
          }
        } else if (se?.type === "content_block_delta") {
          const delta = se.delta;
          if (delta?.type === "thinking_delta" && typeof delta.thinking === "string") {
            curMsgEstChars += delta.thinking.length;
            // 생각 텍스트는 본문(partial)에 싣지 않는다 — 자기 행(reasoning delta)으로 흘린다.
            // 화면은 접힌 "N초 동안 생각함 ›" 아래에서만 보여 준다(Codex/Claude 앱과 같은 계약).
            if (delta.thinking) events.onThinking?.("delta", undefined, delta.thinking);
            emitUsage();
          } else if (delta?.type === "text_delta" && delta.text && !accCapped) {
            cur += delta.text;
            curMsgEstChars += delta.text.length;
            capCombined();
            emitPartial();
            emitUsage();
          }
        }
        return;
      }
      // A root assistant message's typed provider error (rate_limit, billing_error, …) is the turn's cause; the terminal
      // result envelope then keeps it (claudeFailureFromEvent). Authentication was handled above.
      if (ev.type === "assistant" && !fromSubAgent && typeof ev.error === "string" && ev.error !== "authentication_failed") {
        runnerFailure = claudeFailureFromEvent(ev, finalText, runnerFailure, runReq.locale);
      }
      if (ev.type === "assistant" && ev.message?.content) {
        if ((ev.message as { model?: unknown }).model !== "<synthetic>") modelWorkSeen = true;
        turnModel.observe(ev);
        if (!fromSubAgent) {
          const u = (ev.message as { usage?: { input_tokens?: unknown; cache_read_input_tokens?: unknown; cache_creation_input_tokens?: unknown } }).usage;
          const part = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : undefined);
          const raw = part(u?.input_tokens), read = part(u?.cache_read_input_tokens), write = part(u?.cache_creation_input_tokens);
          const total = raw !== undefined && read !== undefined && write !== undefined ? raw + read + write : undefined;
          contextInputTokens = undefined;
          contextCachedInputTokens = undefined;
          if (total !== undefined && Number.isSafeInteger(total) && total >= 0) {
            // One assistant message is one API request: its own usage is the window, unlike the result envelope's turn sum.
            contextInputTokens = total;
            contextCachedInputTokens = part(u?.cache_read_input_tokens);
          }
        }
        for (const block of ev.message.content) {
          if (block.type === "text" && block.text) {
            if (fromSubAgent) continue;
            if (!accCapped) {
              // 메시지 완결 — 델타 누적분(cur)을 권위 전문으로 대체해 acc에 폴드.
              cur = "";
              acc += (acc ? "\n" : "") + block.text;
              capCombined();
              emitPartial();
            }
          } else if (block.type === "tool_use" && block.name) {
            if (runReq.outputSchema && block.name === "StructuredOutput" && !fromSubAgent) {
              if (block.id) answerChannelToolIds.add(block.id);
              try { structuredAnswer = JSON.stringify(block.input ?? null); } catch { /* result.result still carries it */ }
              continue;
            }
            let argStr = "";
            try {
              argStr = JSON.stringify(block.input ?? {});
            } catch {
              argStr = "";
            }
            if (!toolRequestReplay.accept(block.id, block.name, JSON.stringify(block),
              JSON.stringify([ev.session_id ?? null, ev.parent_tool_use_id ?? null, ev.isSidechain === true]))) continue;
            if (block.id) {
              toolNameById.set(block.id, block.name);
              toolInputById.set(block.id, block.input);
              toolCallById.set(block.id, { name: block.name, detail: detailOfToolInput(block.input) });
            }
            // A sub-agent's todo list is its own; only the root turn's checklist is this run's plan. Claude keeps the task
            // list per native session, so the tracker is told the session (runtime-plan.ts).
            if (!fromSubAgent) planTracker.toolUse(block.id, block.name, block.input, ev.session_id ?? sessionId);
            // 도구 이벤트 전에 본문을 강제 플러시 — 렌더러 인터리브 앵커가 최신 좌표를 본다.
            emitPartial(true);
            silence.toolStart(block.id);
            events.onTool?.(
              block.name,
              argStr.length > 2000 ? argStr.slice(0, 2000) + "…" : argStr,
              undefined,
              block.id,
              false,
            );
            if (block.id) {
              const candidate = claudeNativeFileProofCandidate(block.id, block.name, block.input, runReq)
                ?? claudeMcpFileProofCandidate(block.id, block.name, block.input, runReq);
              const ticket = candidate ? observeNativeFile(candidate) : null;
              if (ticket) nativeFileProofById.set(block.id, ticket);
            }
          } else if (block.type === "tool_result") {
            const toolId = block.tool_use_id;
            if (toolId && answerChannelToolIds.has(toolId)) continue;
            const toolName = toolId ? toolNameById.get(toolId) ?? "tool_result" : "tool_result";
            const result = truncateUi(stringifyToolPayload(block.content));
            const resultSignature = JSON.stringify([toolName, result, block.is_error === true]);
            if (toolId && settledToolResultSignatures.get(toolId) === resultSignature) continue;
            if (block.is_error === true) announceApprovalBlock(result, toolId);
            announceSandboxDeath(result, toolId);
            const artifactPaths = toolId && block.is_error !== true
              ? [
                  ...claudeArtifactPathsFromToolUse(toolName, toolInputById.get(toolId)),
                  ...claudeArtifactPathsFromToolResult(toolName, block.content),
                ]
              : [];
            silence.toolEnd(toolId);
            events.onTool?.(toolName, undefined, result, toolId, block.is_error === true, artifactPaths);
            if (!fromSubAgent) emitPlan(planTracker.toolResult(toolId, block.is_error === true, undefined));
            settleNativeFileProof(toolId, block.is_error === true);
            if (toolId) settledToolResultSignatures.set(toolId, resultSignature);
            if (toolId) toolInputById.delete(toolId);
          }
        }
      } else if (ev.type === "user" && ev.message?.content) {
        // stream-json puts the tool's structured result beside the message; it is unambiguous only for a lone tool_result.
        const structuredToolResult = ev.message.content.filter((candidate) => candidate.type === "tool_result").length === 1
          ? (ev as { tool_use_result?: unknown }).tool_use_result : undefined;
        for (const block of ev.message.content) {
          if (block.type !== "tool_result") continue;
          const toolId = block.tool_use_id;
          if (toolId && answerChannelToolIds.has(toolId)) continue;
          const toolName = toolId ? toolNameById.get(toolId) ?? "tool_result" : "tool_result";
          const result = truncateUi(stringifyToolPayload(block.content));
          const resultSignature = JSON.stringify([toolName, result, block.is_error === true]);
          if (toolId && settledToolResultSignatures.get(toolId) === resultSignature) continue;
          if (block.is_error === true) announceApprovalBlock(result, toolId);
          announceSandboxDeath(result, toolId);
          const artifactPaths = toolId && block.is_error !== true
            ? [
                ...claudeArtifactPathsFromToolUse(toolName, toolInputById.get(toolId)),
                ...claudeArtifactPathsFromToolResult(toolName, block.content),
              ]
            : [];
          silence.toolEnd(toolId);
          events.onTool?.(toolName, undefined, result, toolId, block.is_error === true, artifactPaths);
          if (!fromSubAgent) emitPlan(planTracker.toolResult(toolId, block.is_error === true, structuredToolResult));
          settleNativeFileProof(toolId, block.is_error === true);
          if (toolId) settledToolResultSignatures.set(toolId, resultSignature);
          if (toolId) toolInputById.delete(toolId);
        }
      } else if (ev.type === "rate_limit_event") {
        // ★한도 거절은 표식이다 — 예전에는 케이스가 없어 조용히 버려졌다(분류는 순수 함수 한 곳).
        if (ev.rate_limit_info?.status === "rejected") usageWindowRejected = true;
        runnerFailure = claudeFailureFromEvent(ev, finalText, runnerFailure, runReq.locale);
      } else if (ev.type === "result") {
        sawResult = true;
        // Older SDK results used success/is_error:false; newer versions also
        // distinguish completed from interrupted/deferred runs in terminal_reason.
        // The root result's native UUID, positive turn count and exact session
        // bind delivery to this prompt. system/init, stdin writes and host status do not.
        // A result naming one of our client uuids answers our turn whatever its origin: the CLI joins queued task
        // notifications into the turn that carries our message and attributes that turn to the notification.
        const answersOwnUuid = echoedUuids(ev as unknown as ClaudeStreamEvent).some((uuid) => ownUuids.has(uuid));
        const rootEnvelope = ev.is_error === false && !runnerFailure && !structuredRuntimeError && !broken
          && !ev.parent_tool_use_id && ev.isSidechain !== true
          && (answersOwnUuid || ev.origin == null || ev.origin.kind === "human")
          && typeof ev.session_id === "string" && Boolean(ev.session_id.trim())
          && (!terminalSessionId || ev.session_id === terminalSessionId)
          && typeof ev.uuid === "string" && Boolean(ev.uuid.trim())
          && !req.signal?.aborted;
        const rootResult = rootEnvelope && Number.isSafeInteger(ev.num_turns) && ev.num_turns! > 0;
        const receiptKey = JSON.stringify([contextChatId ?? null, runtimeSessionOwnerId ?? null, ev.session_id]);
        const seenResults = terminalResultReceipts.get(receiptKey);
        const freshResult = rootResult && !seenResults?.has(ev.uuid!);
        const successful = ev.subtype === "success"
          && (ev.terminal_reason === undefined || ev.terminal_reason === "completed")
          && ev.deferred_tool_use == null;
        const completedResult = freshResult && successful;
        // Claude Code runs /code-review as a task and can report zero main
        // turns. Its same-session init is still useful for the next menu.
        // The catalog alone proves neither delivery nor completion.
        reviewCatalogOnly = rootEnvelope && successful && ev.num_turns === 0
          && !!turnUuid && echoedUuids(ev as unknown as ClaudeStreamEvent).includes(turnUuid)
          && !seenResults?.has(ev.uuid!) && ev.session_id === contextSessionId
          && commandInit?.sessionId === ev.session_id && commandInit.names.includes("code-review")
          && /^\/code-review(?:\s|$)/.test(runReq.workCommandInput?.prompt ?? "");
        const reviewOutcome = reviewProof?.consume(ev);
        const matchedReview = reviewCatalogOnly && reviewOutcome !== undefined
          && ownUuids.size === 1 && backgroundTasks.count === 0;
        // An explicit task failure is settled too. Surface it without requesting
        // an automatic continuation or displacing a more specific provider error.
        if (matchedReview && reviewOutcome === "failed") {
          reviewFailure = { kind: "exit", source: "marker", runtime: "claude", message: String(ev.result).slice(-500) };
        }
        let acknowledgedResult = false;
        if (freshResult || matchedReview) {
          // A local fork never acknowledges a stable main-turn context.
          if (completedResult) {
            acknowledgedResult = acknowledgeStableTurnContext(resumeContext?.delivery,
              { sessionId: ev.session_id!, acknowledgementId: ev.uuid! });
            stableContextAcknowledged = acknowledgedResult || stableContextAcknowledged;
          }
          if (!seenResults && terminalResultReceipts.size >= 500) {
            const oldest = terminalResultReceipts.keys().next();
            if (!oldest.done) terminalResultReceipts.delete(oldest.value);
          }
          const receipts = seenResults ?? new Set<string>();
          if (receipts.size >= 256) receipts.delete(receipts.values().next().value!);
          receipts.add(ev.uuid!);
          terminalResultReceipts.set(receiptKey, receipts);
        }
        // Cache compaction can reject an old context ACK without invalidating
        // this exact native terminal. Neither receipt asserts external quiescence.
        terminalSucceeded = completedResult || (matchedReview && reviewOutcome === "completed");
        const resultShape = ev as { subtype?: unknown; num_turns?: unknown };
        // A zeroed result that names a typed startup refusal (session_held_by_background, cwd_unavailable, ...) is that
        // refusal, never a missing conversation: the stored binding stays (flow audit AD-2). Only a zero-turn error with
        // no typed cause keeps the measured "No conversation found" meaning.
        const startupRefusal = claudeStartupRefusal(ev as unknown as Record<string, unknown>);
        // The CLI's own typed code for a --resume target that does not exist is the missing conversation itself: the binding is
        // dropped and the turn starts fresh below. Kept as a refusal, every next attempt resumed the same missing session.
        if (startupRefusal && resumeSessionId && claudeResumeTargetGone(startupRefusal)) resumedConversationMissing = true;
        else if (startupRefusal) startupFailureReason = startupRefusal;
        else if (resumeSessionId && ev.is_error === true && resultShape.subtype === "error_during_execution"
          && resultShape.num_turns === 0) resumedConversationMissing = true;
        if (!ev.parent_tool_use_id && ev.isSidechain !== true && !terminalSucceeded && resultFactsEmitted < 8) {
          resultFactsEmitted += 1;
          events.onStatus(claudeResultFactsStatus(ev as unknown as Record<string, unknown>,
            { rootAccepted: rootResult, own: answersOwnUuid, backgroundLive: backgroundTasks.count }));
        }
        if (rootResult && backgroundTasks.count > 0) events.onStatus(`[runtime-session] background_live kind=${KIND} count=${backgroundTasks.count}`);
        if (typeof ev.result === "string") finalText = ev.result;
        // The window the CLI reported for this turn's root model, recorded under the alias the turn asked for (what the
        // agent-context rotation and the replay budget look up) and the concrete model it ran.
        if (!ev.parent_tool_use_id && ev.isSidechain !== true) {
          const reportedWindow = claudeReportedContextWindow(ev.modelUsage, turnModel.observedModel);
          if (reportedWindow) {
            contextWindowTokens = reportedWindow;
            for (const model of new Set([runReq.model?.trim(), turnModel.observedModel])) {
              if (model) recordObservedContextWindow(KIND, model, reportedWindow, "claude-code:result.modelUsage.contextWindow");
            }
          }
        }
        // A direction that ran as its own CLI turn ends with a second result of this runner turn: its usage adds up
        // (addClaudeResultUsage states the contract). A subagent-tagged result is not the root's own usage: counted aside.
        if (!ev.parent_tool_use_id && ev.isSidechain !== true) {
          if (ev.usage?.output_tokens != null) tokens = (tokens ?? 0) + ev.usage.output_tokens;
          // The receipt is reported once, when the turn ends (settleUsage): the usage collectors take a second, different
          // total for one attempt as a conflict and drop the turn's usage. A block it cannot read (addClaudeResultUsage hands the
          // prior receipt back unchanged) is counted, not dropped silently, so the unknown spend stays visible.
          const receiptBefore = usageReceipt;
          usageReceipt = addClaudeResultUsage(usageReceipt, ev.usage);
          if (usageReceipt === receiptBefore) {
            usageIncomplete = true;
            if (ev.usage) noteUnreadableResultUsage();
          }
          observedUsage = usageReceipt?.observed;
          if (usageIncomplete) observedUsage = undefined;
        } else noteUnattributedResultUsage(ev);
        // ★모든 is_error가 표식이다 — 예전에는 로그인 만료 한 케이스만 집고 나머지를
        //   버려서, 성공 분기(exit 0)가 거절문을 정상 답으로 내보냈다.
        runnerFailure = claudeFailureFromEvent(ev, finalText, runnerFailure, runReq.locale);
        if (
          ev.is_error === true
          && runnerFailure?.kind === "auth"
        ) {
          structuredRuntimeError = new Error(
            runReq.locale === "ko"
              ? "Claude Code 로그인이 만료됐습니다. 설정에서 Claude를 다시 연결한 뒤 재시도해주세요."
              : "Claude Code is signed out. Reconnect Claude in Settings, then try again.",
          );
        }
      }
    }

    /** 이 턴은 한 번만 정산된다 — 상주 경로는 result 이벤트와 프로세스 사망 둘 다 올 수 있다. */
    let settled = false;
    /** 이 턴이 result 까지 갔는가(상주 세션을 되돌려도 되는가의 판정). */
    let sawResult = false;
    let terminalSucceeded = false;
    let oneShotExitTimer: NodeJS.Timeout | null = null;
    /** RuntimeTurnDelivery from protocol facts: this turn's lifecycle/echo or its own result; null when the CLI cannot tell. */
    const turnDeliveryFact = (): "accepted" | "not-accepted" | undefined => {
      if (turnAcknowledged || sawResult) return "accepted";
      return session && (lifecycleObserved || session.capabilities?.has("msg_lifecycle_v1")) || oneShotJson && lifecycleObserved ? "not-accepted" : undefined;
    };
    /**
     * The usage window refused this turn before any model ran (runner.ts markProviderUsageRefusalBeforeModel): the typed limit
     * marker, no delta or real assistant message, no tool, no token either way. Then the request goes to the owner's next connected
     *
     */
    const markUsageRefusalBeforeModel = (): void => {
      if (!runnerFailure || !usageWindowRejected || modelWorkSeen || toolEvidence.count() !== 0 || req.signal?.aborted) return;
      if (observedUsage && (observedUsage.inputTokens !== 0 || observedUsage.outputTokens !== 0)) return;
      markProviderUsageRefusalBeforeModel(runnerFailure);
    };
    const appliedEffort = effortArgs.length === 2 ? effortArgs[1]! : null;
    const detachTurn = () => {
      settleUsage();
      stopHeartbeat();
      if (oneShotExitTimer) { clearTimeout(oneShotExitTimer); oneShotExitTimer = null; }
      if (nativeTurnController) {
        nativeTurnController = null;
        try { events.onNativeTurnController?.(null); } catch { /* the host's withdrawal is best effort */ }
      }
      // A direction still waiting when the turn ends without a Stop never reached a turn of ours: unknown, never resent.
      if (!req.signal?.aborted) settleSteerWaiters(() => ({ status: "uncertain", code: "native_steer_ack_lost",
        reason: "The turn ended before Claude took this direction in." }));
      if (session) {
        // 유휴 세션이 지난 턴의 events 로 상태를 흘리면 안 된다(ACP 와 같은 계약).
        if (session.active === turnSink) session.active = null;
      } else {
        // 프로세스 종료 시 stdout/stderr data 리스너를 제거해 누수 방지.
        child.stdout?.removeAllListeners("data");
        child.stderr?.removeAllListeners("data");
      }
      cleanupSysFile();
      cleanupAgentAppMcpConfig();
    };

    /** 줄 하나 → 이벤트 소비. 일회성/상주 두 경로가 같은 소비자를 쓴다. */
    const dispatchEvent = (ev: ClaudeStreamEvent): void =>
      handleEvent(ev as unknown as Parameters<typeof handleEvent>[0]);

    if (!session) {
      /*
       * One-shot settlement follows the root result, not process exit: a `-p` run that started background work stays
       * open after its result (headless docs; default since 2.1.292). A normal exit still settles through close (the
       * exit code and stderr keep their meaning); a process still alive CLAUDE_ONESHOT_EXIT_GRACE_MS after the result
       * is settled from the result and its tree ended.
       */
      const noteOneShotResult = (ev: ClaudeStreamEvent): void => {
        const origin = ev.origin && typeof ev.origin === "object" ? (ev.origin as { kind?: unknown }).kind : undefined;
        if (ev.type !== "result" || ev.parent_tool_use_id || ev.isSidechain === true || oneShotExitTimer || settled
          || (typeof origin === "string" && CLAUDE_BACKGROUND_ORIGINS.has(origin))) return;
        oneShotExitTimer = setTimeout(() => {
          oneShotExitTimer = null;
          if (settled) return;
          events.onStatus(`[runtime-session] result_settled_before_exit kind=${KIND}`);
          settle(structuredRuntimeError || runnerFailure ? 1 : 0);
          killCliTree(child);
        }, CLAUDE_ONESHOT_EXIT_GRACE_MS);
        oneShotExitTimer.unref?.();
      };
      const readNdjsonLines = createNdjsonLineReader((ev) => {
        // A uuid'd one-shot turn is owned like a resident one: frames of a turn naming none of our uuids are held, the
        // result naming ours settles this turn whatever its origin, and finally ends the process (background work).
        if (oneShotJson) { turnSink.onEvent(ev); return; }
        backgroundTasks.observe(ev);
        // Without uuids, a background result after our root result is never this turn's terminal (it used to overwrite it).
        if (ev.type === "result" && terminalSucceeded && claudeBackgroundOrigin(ev)) { noteUnattributedResultUsage(ev); return; }
        dispatchEvent(ev);
        noteOneShotResult(ev);
      });
      child.stdout?.on("data", (chunk: Buffer) => { silence.touch(); readNdjsonLines(chunk); });
      const stderrDecoder = new StringDecoder("utf8");
      child.stderr?.on("data", (chunk: Buffer) => {
        silence.touch();
        stderr += stderrDecoder.write(chunk);
      });
    }

    const onProcessError = (err: Error) => {
      if (settled) return;
      settled = true;
      broken = true;
      detachTurn();
      // A child that never got a pid never started (ENOENT, EACCES, EMFILE, a deleted working folder): nothing was sent.
      const notStarted = req.signal?.aborted ? null : spawnStartFailureRefusal(child, err, { runtimeKind: KIND, cwd: runCwd, locale: req.locale });
      if (notStarted) turnDispatchAttempted = false;
      rejectRuntime(notStarted ?? (turnDispatchAttempted && !sawResult && !req.signal?.aborted
        ? unsettledTurnError({ runtimeKind: KIND, locale: req.locale, sessionId, cause: runnerFailure ?? undefined,
          providerReason: runnerFailure?.message, turnDelivery: turnDeliveryFact() }) : err));
    };
    const settle = (code: number | null) => {
      if (settled) return;
      settled = true;
      if (code !== 0) broken = true;
      detachTurn();
      req.signal?.removeEventListener("abort", onAbort);
      if (req.signal?.aborted) {
        // 취소여도 CLI가 이미 세션을 디스크에 남겼으면 저장한다 → 사용자가 이어서 보내는
        // steering 메시지가 이 세션을 resume해 "실행 중 방향 전환"처럼 문맥을 유지한다.
        if (req.chatId && fingerprint && sessionId) {
          saveRuntimeSession(req.chatId, KIND, sessionId, fingerprint, { agentId: runtimeSessionOwnerId, isolateOwner: isolateRuntimeSessionOwner });
        }
        rejectRuntime(abortReasonError(req));
        return;
      }
      if (hostObservation?.error) {
        rejectRuntime(new Error(hostObservation.error));
        return;
      }
      // ★침묵 한도로 호스트가 끝낸 시도 — 이 settle 이 유일한 정산이다. result 를 받은 턴·사용자 취소는 해당 없다.
      if (silence.tripped && !sawResult) {
        broken = true;
        resolve({
          text: (combined() || finalText).trim(),
          ownerControlTerminal: "uncertain",
          failure: runtimeSilentTimeoutFailure("claude", silence.trippedWith?.limitMs ?? silenceWindowMs, { toolInFlight: silence.trippedWith?.toolInFlight === true }),
          sessionId,
          tokens,
          observedUsage,
          ...(contextInputTokens !== undefined ? { contextInputTokens, ...(contextCachedInputTokens !== undefined && contextCachedInputTokens <= contextInputTokens ? { contextCachedInputTokens } : {}) } : {}),
          ...(turnDeliveryFact() ? { turnDelivery: turnDeliveryFact() } : {}),
          appliedEffort,
        });
        return;
      }
      // A resident whose process never started (its spawn failed) read nothing from the pipe the turn was written into.
      const residentNotStarted = turnDispatchAttempted && !sawResult && session?.spawnError
        ? spawnStartFailureRefusal(session.child, session.spawnError, { runtimeKind: KIND, cwd: runCwd, locale: req.locale }) : null;
      if (residentNotStarted) {
        turnDispatchAttempted = false;
        broken = true;
        rejectRuntime(residentNotStarted);
        return;
      }
      // No result after a dispatched turn is uncertain, including tool-only
      // turns with no visible text. Only an unattempted resident write may fall
      // back to one-shot without risking another model or external action.
      if (turnDispatchAttempted && !sawResult) {
        // The failure the stream reported before it ended (sign-in, limit, rate limit) stays the typed cause; the provider's
        // own words lead the message, else the CLI's stderr.
        // Desktop R part 2: a child the computer's memory shortage ended (a machine fact, runtime/child-death.ts) is the typed cause; any other ending keeps what it had.
        if (!runnerFailure) runnerFailure = memoryDeathCause(session?.child ?? child, KIND) ?? null;
        rejectRuntime(unsettledTurnError({ runtimeKind: KIND, locale: req.locale, sessionId, cause: runnerFailure ?? undefined,
          providerReason: runnerFailure?.message ?? childExitReason(code, stderr || session?.stderrTail), turnDelivery: turnDeliveryFact() }));
        return;
      }
      if (session && !sawResult && !combined() && !finalText) {
        broken = true;
        void runClaudeTurn(req, events, false, observeNativeFile).then(resolve, reject);
        return;
      }
      if (startupFailureReason && !combined()) {
        /*
         * The CLI refused to start and named why (claudeStartupRefusal): nothing ran, no model request was made, and the
         * stored session is not missing. It used to read as "conversation missing" (any zero-turn resume error): the binding
         * was deleted and a fresh session started, so a session still held by its previous process
         *
         * refusal is returned typed, pre-dispatch, with the CLI's reason as its provider code.
         */
        broken = true;
        events.onStatus(`[runtime-session] startup_refused kind=${KIND} reason=${startupFailureReason}`);
        const failure: RunnerFailure = { ...(runnerFailure ?? { kind: "exit", message: startupFailureReason, runtime: "claude", source: "marker" }),
          providerCode: startupFailureReason };
        resolve({
          text: failure.message,
          ownerControlTerminal: "uncertain",
          failure,
          turnDelivery: "not-dispatched",
          ...(resumeSessionId ? { sessionId: resumeSessionId } : {}),
          appliedEffort,
        });
        return;
      }
      if (
        hasExactUntrustedMcpGrant &&
        !runReq.agentAppMcpFallbackAttempted &&
        !agentAppMcpInitConnected
      ) {
        markAgentAppMcpUnavailable();
        if (runReq.workforceRuntimeToolGrant) {
          rejectRuntime(new Error("workforce_runtime_tool_inventory_init_unverified"));
          return;
        }
        void runClaudeTurn({
          ...runReq,
          mcpConfigPath: undefined,
          mcpAllowedTools: undefined,
          untrustedAllowedMcpTools: undefined,
          env: stripAgentAppMcpSecretAliases(runReq.env),
          agentAppMcpFallbackAttempted: true,
        }, events, false, observeNativeFile).then(resolve, reject);
        return;
      }
      if (resumedConversationMissing && resumeSessionId && !combined() && !finalText.trim()) {
        // Nothing ran: the stored session does not exist. Drop it and take the same one fresh
        // retry as a failed resume (below) — never report it as a model failure.
        broken = true;
        if (req.chatId) clearRuntimeSession(req.chatId, KIND, runtimeSessionOwnerId, { isolateOwner: isolateRuntimeSessionOwner });
        events.onStatus(`[runtime-session] resume_missing kind=${KIND}`);
        // Nothing ran (a zero-turn result), so the turn continues in a fresh session that replaces the binding
        // (unattended-session-turns.ts): rule 2 for an unattended run, whose continuity is the host capsule its prompt
        // carries, and rule 4 for an owner turn. A resume of the agent-context handle carried no history (the session
        // held it): the fresh session starts from that journal, host facts first.
        events.onStatus(unattendedFreshSessionStatus(KIND, "session_not_found"));
        void agentContextColdBootstrapForRequest(req).then((bootstrap) => runClaudeTurn({ ...req, runtimeSessionId: undefined,
          ...(bootstrap ? { history: [...bootstrap.history], turnContext: bootstrap.turnContext } : {}) }, events, false, observeNativeFile))
          .then(resolve, reject);
        return;
      }
      if (code === 0) {
        if (recognizedEventCount === 0 && !runnerFailure && !structuredRuntimeError && !combined() && !finalText.trim()) {
          // Exit 0 but not one recognized protocol event (wrong-shape JSON only): a typed failure, never a quiet empty "success".
          broken = true;
          const protocolFailure = runtimeProtocolUnrecognizedFailure("claude", stderr || session?.stderrTail);
          resolve({
            text: protocolFailure.message,
            ownerControlTerminal: "uncertain",
            failure: protocolFailure,
            sessionId,
            tokens,
            observedUsage,
            ...(turnDeliveryFact() ? { turnDelivery: turnDeliveryFact() } : {}),
            appliedEffort,
          });
          return;
        }
        const observedModel = turnModel.observedModel;
        let observedHostEnforcement: RunnerResult["workforcePermissionEnforcement"];
        if (hostObservation && !runnerFailure && !structuredRuntimeError) {
          try {
            observedHostEnforcement = workforceObservedHostAuthorityEnforcement(runReq, KIND, hostObservation.finish());
          } catch (error) {
            rejectRuntime(error);
            return;
          }
        }
        // 표시 본문은 스트리밍 전사본(모든 assistant 메시지 \n-join) 우선 — result 이벤트의
        // finalText는 '마지막 메시지'만 담아, 이걸 우선하면 도구 사이 중간 해설이 완료 순간
        // 통째로 사라지고 인터리브 앵커가 전부 틀어진다. finalText는 스트리밍 전사본이 비었을 때만 쓴다.
        const streamed = combined();
        // Schema-bound runs answer on the structured channel; prose streamed around it is not the answer.
        const display = runReq.outputSchema ? (structuredAnswer ?? (finalText.trim() || streamed)) : (streamed || finalText);
        if (display) events.onPartial(display);
        if (req.chatId && fingerprint && sessionId) {
          if (!saveRuntimeSession(req.chatId, KIND, sessionId, fingerprint, { agentId: runtimeSessionOwnerId, isolateOwner: isolateRuntimeSessionOwner })) {
            events.onStatus(`[runtime-session] store_failed kind=${KIND}`);
          } else if (workChat && runtimeSessionOwnerId) {
            saveClaudeCommands({ chatId: workChat, cwd: runCwd, owner: runtimeSessionOwnerId, sessionId, fingerprint },
              (terminalSucceeded || (reviewCatalogOnly && display.trim().length > 0))
              && !runnerFailure && !structuredRuntimeError ? commandInit : null);
          }
        }
        if (modelHandoff) events.onStatus(`[runtime-session] model_handoff kind=${KIND}`);
        events.onStatus(`[runtime-session] ${resumeSessionId ? "resumed" : "created"} kind=${KIND}`);
        // Claude's own success result is a normal end: the shared rule settles it (R-065). A tool-only turn completed
        // with an empty text; one with neither text nor a tool call is the typed "empty" failure.
        runnerFailure ??= reviewFailure ?? null;
        const normalEnd = terminalSucceeded && !runnerFailure && !structuredRuntimeError
          ? settleNormalEnd({ text: display, toolCalls: toolEvidence.count() }) : null;
        markUsageRefusalBeforeModel();
        const emptyFailure: RunnerFailure | undefined = normalEnd?.outcome === "empty"
          ? { kind: "empty", message: (stderr || session?.stderrTail || "").slice(-500) || "claude returned no message", runtime: KIND, source: "marker" }
          : undefined;
        resolve({
          text: display.trim(),
          ownerControlTerminal: normalEnd?.outcome === "completed" ? "completed" : "uncertain",
          // ★exit 0이어도 표식이 실패를 말했으면 그대로 싣는다 — 소비자는 이 칸으로 판정한다.
          //   (실측: 한도 거절은 exit 1이었지만 종료코드는 버전·경로 따라 가변 — 이벤트가 진실.)
          ...(runnerFailure ? { failure: runnerFailure } : emptyFailure ? { failure: emptyFailure } : {}),
          ...(normalEnd ? normalEndToolEvidence(normalEnd) : {}),
          sessionId,
          tokens,
          observedUsage,
          ...(contextInputTokens !== undefined ? { contextInputTokens, ...(contextCachedInputTokens !== undefined && contextCachedInputTokens <= contextInputTokens ? { contextCachedInputTokens } : {}) } : {}),
          ...(contextWindowTokens ? { contextWindowTokens } : {}),
          ...(observedModel ? { observedModel } : {}),
          ...(turnDeliveryFact() ? { turnDelivery: turnDeliveryFact() } : {}),
          appliedEffort,
          workforcePermissionEnforcement: hostAuthorityWorkforce
            ? observedHostEnforcement
            : hasExactWorkforceMcpGrant
            ? workforceNativeToolEnforcement(
                runReq,
                KIND,
                ["builtins", "slash_commands", "chrome", "session_persistence"],
              )
            : workforceZeroToolsEnforcement(
                runReq,
                KIND,
                ["builtins", "mcp", "slash_commands", "chrome", "session_persistence"],
              ),
        });
      } else {
        // Provider markers are a completed typed outcome even when the CLI
        // exits non-zero. Returning RunnerResult.failure lets orchestrators
        // move to a different live provider without scraping a localized
        // error sentence or retrying the same signed-out account.
        if (runnerFailure) {
          const observedModel = turnModel.observedModel;
          markUsageRefusalBeforeModel();
          resolve({
            text: (combined() || finalText || runnerFailure.message).trim(),
            ownerControlTerminal: "uncertain",
            failure: runnerFailure,
            tokens,
            observedUsage,
            ...(contextInputTokens !== undefined ? { contextInputTokens, ...(contextCachedInputTokens !== undefined && contextCachedInputTokens <= contextInputTokens ? { contextCachedInputTokens } : {}) } : {}),
            ...(observedModel ? { observedModel } : {}),
            // A typed provider refusal of a turn the CLI took in: post-dispatch, with its provider code intact.
            ...(turnDeliveryFact() ? { turnDelivery: turnDeliveryFact() } : {}),
            appliedEffort,
            workforcePermissionEnforcement: hostAuthorityWorkforce
            ? undefined
            : hasExactWorkforceMcpGrant
              ? workforceNativeToolEnforcement(
                  runReq,
                  KIND,
                  ["builtins", "slash_commands", "chrome", "session_persistence"],
                )
              : workforceZeroToolsEnforcement(
                  runReq,
                  KIND,
                  ["builtins", "mcp", "slash_commands", "chrome", "session_persistence"],
                ),
          });
          return;
        }
        if (structuredRuntimeError) {
          rejectRuntime(structuredRuntimeError);
          return;
        }
        if (hostAuthorityWorkforce) {
          // A failed host invocation has no completed observation. Replaying
          // automatically would create a different invocation and hide that gap.
          rejectRuntime(new Error(`workforce_claude_host_observation_process_failed:${code}`));
          return;
        }
        if (runReq.untrustedNoTools) {
          // Pre-init failures already replay once through the exact init gate.
          // After a connected receipt, never issue a second model request: it
          // could duplicate output/cost after a later provider/runtime error.
          rejectRuntime(new Error("Agent App runtime process exited unsuccessfully."));
          return;
        }
        // Build continuation recovery is Main-owned and can change the exact
        // MCP config. Do not replay once here with the same fatal server first.
        if (
          resumeSessionId &&
          !req.chatId &&
          req.mcpConfigPath &&
          containsMcpStartupTransportFatal(stderr)
        ) {
          reject(new Error(`claude CLI exit ${code}${stderr ? `\n${stderr.slice(0, 500)}` : ""}`));
          return;
        }
        if (resumeSessionId) {
          events.onStatus(`[runtime-session] resume_failed kind=${KIND} exit=${code}`);
          // A settled failure alone does not prove that earlier tool effects
          // were absent. The typed zero-turn result above is the safe exception.
          if (!runnerFailure) runnerFailure = memoryDeathCause(session?.child ?? child, KIND) ?? null;
          rejectRuntime(unsettledTurnError({ runtimeKind: KIND, locale: req.locale, sessionId, cause: runnerFailure ?? undefined,
            turnDelivery: turnDeliveryFact() }));
          return;
        }
        reject(new Error(`claude CLI exit ${code}${stderr ? `\n${stderr.slice(0, 500)}` : ""}`));
      }
    };

    /**
     * 이번 턴의 수신자. 세션은 여러 턴을 살고 받는 사람은 턴마다 다르다 — 정산 신호가
     * close(종료코드)가 아니라 `result` 이벤트라는 점만 일회성 경로와 다르다.
     */
    const heldFrames: ClaudeStreamEvent[] = [];
    const replayHeldFrames = (): void => {
      const frames = heldFrames.splice(0, heldFrames.length);
      for (const frame of frames) dispatchEvent(frame);
    };
    /** Client uuids a frame names as the messages its turn answers (user_message_uuids, else user_message_uuid). */
    const echoedUuids = (ev: ClaudeStreamEvent): string[] => {
      const list = Array.isArray(ev.user_message_uuids)
        ? (ev.user_message_uuids as unknown[]).filter((item): item is string => typeof item === "string") : [];
      if (list.length === 0 && typeof ev.user_message_uuid === "string") list.push(ev.user_message_uuid);
      return list;
    };
    const acceptSteer = (uuid: string): void => {
      const resolveSteer = steerWaiters.get(uuid);
      if (!resolveSteer || !nativeTurnController) return;
      steerWaiters.delete(uuid);
      resolveSteer({ status: "accepted", turnId: nativeTurnController.binding.turnId });
    };
    /** command_lifecycle (msg_lifecycle_v1): queued → started → completed | cancelled | discarded | refused. */
    const observeLifecycle = (ev: ClaudeStreamEvent): void => {
      const uuid = typeof ev.command_uuid === "string" ? ev.command_uuid : "";
      const state = typeof ev.state === "string" ? ev.state : "";
      if (!uuid || !ownUuids.has(uuid)) return;
      lifecycleObserved = true;
      if (uuid === turnUuid) {
        if (state === "queued" || state === "started") turnAcknowledged = true;
        return;
      }
      // A direction counts once Claude takes it into a turn ("started": folded into this one, or run right after it).
      if (state === "started") acceptSteer(uuid);
      else if (state === "cancelled" || state === "discarded" || state === "refused") {
        if (!answeredUuids.has(uuid)) droppedUuids.add(uuid);
        const resolveSteer = steerWaiters.get(uuid);
        if (resolveSteer) {
          steerWaiters.delete(uuid);
          resolveSteer({ status: "rejected", code: "native_steer_rejected", reason: `Claude did not take this direction in (${state}).` });
        }
      }
    };
    /** Owned uuids no result of ours has answered yet (a dropped direction will not run). */
    const unansweredUuids = (): string[] => [...ownUuids].filter((uuid) => !answeredUuids.has(uuid) && !droppedUuids.has(uuid));
    /*
     * Native steering (turn-steer, claude-print): an owner's text written into this live turn as a stream-json user
     * message with priority "next" (read after the running tool calls) and a human origin. Published only for an
     * attended resident turn the CLI confirmed by echoing this turn's uuid, on a CLI that reports message lifecycle.
     */
    const nativeSteerEligible = Boolean(session && turnUuid && events.onNativeTurnController && runReq.chatId
      && !req.unattended && !runReq.judgmentOnly && !runReq.untrustedNoTools && !runReq.minimalObservation);
    const steerUuidFor = (requestId: string): string => {
      const h = crypto.createHash("sha256").update(`claude-steer-v1\0${turnUuid}\0${requestId}`).digest("hex");
      return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${((parseInt(h[16]!, 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
    };
    const maybePublishNativeController = (): void => {
      if (!nativeSteerEligible || nativeTurnController || settled || turnClosing || !turnAcknowledged || !sessionId
        || !session || !session.capabilities?.has("msg_lifecycle_v1") || req.signal?.aborted) return;
      const residentSession = session;
      const binding = Object.freeze({
        runtime: KIND, chatId: runReq.chatId!, runtimeSessionOwnerId: runtimeSessionOwnerId ?? null,
        threadId: sessionId, turnId: turnUuid!, model: runReq.model?.trim() || null,
        permission: (req.permission === "write" || req.permission === "full" ? req.permission : "read") as "read" | "write" | "full",
        cwd: runCwd,
      });
      const receipts = new Map<string, { text: string; promise: Promise<RunnerNativeSteerResult> }>();
      const rejected = (code: string, reason: string): Promise<RunnerNativeSteerResult> => Promise.resolve({ status: "rejected", code, reason });
      const controller: RunnerNativeTurnController = Object.freeze({
        binding,
        steer: (request: Parameters<RunnerNativeTurnController["steer"]>[0]): Promise<RunnerNativeSteerResult> => {
          if (!request || typeof request.requestId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/.test(request.requestId)
            || typeof request.text !== "string" || !request.text.trim() || request.text.length > 262_144) {
            return rejected("native_steer_invalid", "The native direction requires an exact request ID and nonempty bounded text.");
          }
          if (request.expectedThreadId !== binding.threadId || request.expectedTurnId !== binding.turnId) {
            return rejected("native_turn_stale", "The direction does not target this confirmed native turn.");
          }
          const previous = receipts.get(request.requestId);
          if (previous) return previous.text === request.text ? previous.promise
            : rejected("native_steer_request_conflict", "The request ID is already bound to different text.");
          if (settled || turnClosing || nativeTurnController !== controller || req.signal?.aborted || !claudeResidentSessionAlive(residentSession)) {
            return rejected("native_turn_stale", "The confirmed native turn is no longer active.");
          }
          if (receipts.size >= 1024) return rejected("native_steer_limit", "This native turn has reached its bounded direction receipt limit.");
          if (workChat && request.text.startsWith("/") && needsClaudeCommandRefresh(residentSession.advertisedCommands,
            request.text, runCwd, disabledClaudeNames(personalSelection.items), residentSession.projectCommandVersions)) {
            return rejected("native_steer_command_unavailable", req.locale === "ko"
              ? "현재 실행 중인 Claude가 이 명령을 아직 읽지 못했어요. 작업이 끝나면 다시 보내 주세요."
              : "This command is unavailable in the running Claude process. Send it after the current turn finishes.");
          }
          const uuid = steerUuidFor(request.requestId);
          const promise = new Promise<RunnerNativeSteerResult>((resolveSteer) => {
            steerWaiters.set(uuid, resolveSteer);
            ownUuids.add(uuid);
            if (!writeClaudeResidentTurn(residentSession, request.text, { uuid, priority: "next", origin: { kind: "human" } })) {
              steerWaiters.delete(uuid);
              ownUuids.delete(uuid);
              resolveSteer({ status: "rejected", code: "native_steer_write_failed", reason: "The direction could not be written to the live Claude process." });
            }
          });
          receipts.set(request.requestId, { text: request.text, promise });
          return promise;
        },
      });
      nativeTurnController = controller;
      try { events.onNativeTurnController?.(controller); } catch { nativeTurnController = null; }
    };

    const turnSink: ClaudeTurnSink = {
      onEvent: (ev) => {
        silence.touch();
        // Task lifecycle frames count whichever CLI turn carries them (a background turn's frames are held or dropped below).
        backgroundTasks.observe(ev);
        if (ev.type === "command_lifecycle") { observeLifecycle(ev); return; }
        const echoed = echoedUuids(ev);
        if (echoed.length > 0) {
          const ours = echoed.filter((uuid) => ownUuids.has(uuid));
          cliTurnOwned = ours.length > 0;
          if (cliTurnOwned) replayHeldFrames();
          for (const uuid of ours) {
            if (uuid === turnUuid) turnAcknowledged = true;
            else acceptSteer(uuid);
          }
        } else if (ev.type === "system" && ev.subtype === "init" && session && initEchoSessions.has(session)) {
          // This process stamps each turn's init with the client uuids it answers; one naming none of ours is a turn
          // started by background work (a task notification), not this one.
          cliTurnOwned = false;
        }
        if (session && echoed.length > 0 && ev.type === "system" && ev.subtype === "init") initEchoSessions.add(session);
        if (ev.type === "result") {
          const origin = ev.origin && typeof ev.origin === "object" ? (ev.origin as { kind?: unknown }).kind : undefined;
          // Ours: it names one of our uuids; or, from a CLI that echoes none, it is not attributed to background work
          // (a task notification, an observer or a coordinator). Anything else keeps the old "any result settles" rule.
          const ours = echoed.length > 0 ? echoed.some((uuid) => ownUuids.has(uuid))
            : cliTurnOwned !== false && !(typeof origin === "string" && CLAUDE_BACKGROUND_ORIGINS.has(origin));
          cliTurnOwned = null;
          // A result raised by background work (a task notification) is not this turn's terminal: skip it and its frames.
          if (!ours) { heldFrames.length = 0; noteUnattributedResultUsage(ev); return; }
          replayHeldFrames();
          for (const uuid of echoed) if (ownUuids.has(uuid)) answeredUuids.add(uuid);
          if (echoed.length === 0 && turnUuid) answeredUuids.add(turnUuid);
          dispatchEvent(ev);
          sawResult = true;
          // A direction taken in after this result runs as the next CLI turn: its result ends this runner turn.
          if (unansweredUuids().length > 0 && !req.signal?.aborted) return;
          turnClosing = true;
          // 같은 청크에 뒤따라오는 줄까지 소비한 뒤 정산한다.
          queueMicrotask(() => settle(structuredRuntimeError ? 1 : 0));
          return;
        }
        // Frames of a turn that names none of our uuids are held until its result says whose turn it was: dropped for
        // background work, replayed in order if the result turns out to be ours.
        if (cliTurnOwned === false) {
          if (heldFrames.length < 4096) heldFrames.push(ev);
          return;
        }
        dispatchEvent(ev);
        maybePublishNativeController();
      },
      onStderr: (chunk) => { silence.touch(); stderr += chunk; },
      onDeath: (code) => settle(code),
    };

    if (session) {
      /*
       * ★상주 턴 — 프로세스는 이미 살아 있고, 우리는 stdin 으로 한 줄을 보낸 뒤
       * 이 턴의 `result` 까지 읽는다.
       */
      session.active = turnSink;
      const turnText = lease && !lease.fresh ? continuationPrompt : flatUser;
      if (!claudeResidentSessionAlive(session)) {
        settle(null);
      } else {
        turnDispatchAttempted = true;
        // A live resident process keeps its system prompt, history and tools; a freshly opened one was seeded at spawn.
        reportModelPayload(() => ledgerFromCliSent({ mode: lease && !lease.fresh ? "resume" : resumeSessionId ? "reopen" : "fresh", sentText: turnText, req: runReq,
          systemText: lease && !lease.fresh ? null : seededSystemPrompt,
          historyInSentText: !(lease && !lease.fresh) && !resumeSessionId, hostContextInSystem: !resumeSessionId, hostContextText: runReq.turnContext }));
        events.onRuntimeAttemptStarted?.(runtimeAttemptId);
        if (!writeClaudeResidentTurn(session, turnText, { uuid: turnUuid!, command: commandSuffix(turnText, turnUuid), images: inlineImages })) settle(null);
      }
    } else {
      child.on("error", onProcessError);
      child.on("close", (code) => settle(typeof code === "number" ? code : null));
    }
    });
  } finally {
    shellGate?.close();
    if (contextSessionId && (broken || req.signal?.aborted || (resumeContext?.delivery && !stableContextAcknowledged))) {
      invalidateStableTurnContext({ chatId: contextChatId, runtimeKind: KIND, sessionId: contextSessionId });
    }
    if (lease) {
      // 취소·오류면 버리고, 아니면 반납한다(다음 턴이 이어 쓴다).
      // A resident still running background tasks is not returned idle: its notification turns would run with no listener
      // and interleave with the next turn (AD-3). It ends with this turn like a one-shot process does.
      if (broken || req.signal?.aborted || runReq.ephemeralToolGrant || runReq.singleUse || turnScopedResidency || backgroundTasks.count > 0) {
        lingeringChild = lease.session.child;
        pool.discard(lease);
      }
      else pool.release(lease);
    }
    /*
     * A settled turn's process may still run background work (a `-p` run stays open for its background tasks; a discarded
     * resident keeps its subagents). It is ended here and the runner returns only once it has exited, so the next pass
     * resumes the session in a process of its own and never races this one for it.
     */
    if (lingeringChild && lingeringChild.exitCode === null && lingeringChild.signalCode === null) {
      if (backgroundTasks.count > 0) events.onStatus(`[runtime-session] background_cut kind=${KIND} count=${backgroundTasks.count}`);
      try { await waitForRetiredCliExit(lingeringChild); }
      catch { events.onStatus(`[runtime-session] previous_process_exit_unconfirmed kind=${KIND}`); }
    }
  }
};

/**
 * Claude Code 러너. 상주(프로세스 재사용)를 먼저 시도하고, 그 경로가 막히면 조용히
 * 기존 1회성 `-p --resume` 경로로 떨어진다 — 사용자에게는 아무 차이가 없어야 한다.
 */
export const runClaudeCode: Runner = (req: RunnerRequest, events: RunnerEvents): Promise<RunnerResult> => {
  const observeNativeFile = bindNativeFileProofObserver();
  return runClaudeTurn(req, events, true, observeNativeFile);
};

// ---- Rust runtime group (AGENTLAS_RUST_RUNTIME; crates/desktop-runtime claude.rs). The TypeScript originals above keep the *Ts names. ----
export function claudeArtifactPathsFromToolUse(...args: Parameters<typeof claudeArtifactPathsFromToolUseTs>): ReturnType<typeof claudeArtifactPathsFromToolUseTs> {
  return rustCall("runtime", "runtime.claude.paths_use", () => claudeArtifactPathsFromToolUseTs(...args), (core) => runtimeRust(core, "claude.paths_use", args));
}
export function claudeArtifactPathsFromToolResult(...args: Parameters<typeof claudeArtifactPathsFromToolResultTs>): ReturnType<typeof claudeArtifactPathsFromToolResultTs> {
  return rustCall("runtime", "runtime.claude.paths_result", () => claudeArtifactPathsFromToolResultTs(...args), (core) => runtimeRust(core, "claude.paths_result", args));
}
export function observedClaudeModelId(...args: Parameters<typeof observedClaudeModelIdTs>): ReturnType<typeof observedClaudeModelIdTs> {
  return rustCall("runtime", "runtime.claude.model_id", () => observedClaudeModelIdTs(...args), (core) => runtimeRust(core, "claude.model_id", args));
}
export function claudeReportedContextWindow(...args: Parameters<typeof claudeReportedContextWindowTs>): ReturnType<typeof claudeReportedContextWindowTs> {
  return rustCall("runtime", "runtime.claude.window", () => claudeReportedContextWindowTs(...args), (core) => runtimeRust(core, "claude.window", args));
}
export function claudeStreamEventRecognized(...args: Parameters<typeof claudeStreamEventRecognizedTs>): ReturnType<typeof claudeStreamEventRecognizedTs> {
  return rustCall("runtime", "runtime.claude.recognized", () => claudeStreamEventRecognizedTs(...args), (core) => runtimeRust(core, "claude.recognized", args));
}
export function claudeFailureFromEvent(...args: Parameters<typeof claudeFailureFromEventTs>): ReturnType<typeof claudeFailureFromEventTs> {
  return rustCall("runtime", "runtime.claude.failure", () => claudeFailureFromEventTs(...args), (core) => runtimeRust(core, "claude.failure", args));
}
export function claudeResumeTargetGone(...args: Parameters<typeof claudeResumeTargetGoneTs>): ReturnType<typeof claudeResumeTargetGoneTs> {
  return rustCall("runtime", "runtime.claude.resume_gone", () => claudeResumeTargetGoneTs(...args), (core) => runtimeRust(core, "claude.resume_gone", args));
}
export function claudeStartupRefusal(...args: Parameters<typeof claudeStartupRefusalTs>): ReturnType<typeof claudeStartupRefusalTs> {
  return rustCall("runtime", "runtime.claude.startup_refusal", () => claudeStartupRefusalTs(...args), (core) => runtimeRust(core, "claude.startup_refusal", args));
}
export function claudeResultFactsStatus(...args: Parameters<typeof claudeResultFactsStatusTs>): ReturnType<typeof claudeResultFactsStatusTs> {
  return rustCall("runtime", "runtime.claude.result_facts", () => claudeResultFactsStatusTs(...args), (core) => runtimeRust(core, "claude.result_facts", [args[0], null, args[1]]));
}
export function addClaudeResultUsage(...args: Parameters<typeof addClaudeResultUsageTs>): ReturnType<typeof addClaudeResultUsageTs> {
  return rustCall("runtime", "runtime.claude.add_usage", () => addClaudeResultUsageTs(...args), (core) => runtimeRust(core, "claude.add_usage", args));
}

// ---- Rust-held turn state (plan.rs handles). The TypeScript object is fed every event so its state is always whole; the Rust handle
// runs in lockstep: shadow compares its answer after each event, on answers from it, and any Rust failure answers from TypeScript. ----
export class ClaudeTurnModelTracker {
  private readonly ts = new ClaudeTurnModelTrackerTs();
  private rs: RustHandle | null = openRustHandle(this, "model", "runtime.claude.model_tracker");
  private last: string | null = null;

  observe(event: unknown): void {
    this.ts.observe(event);
    const answer = this.ts.observedModel;
    const rs = this.rs;
    if (!rs) { this.last = answer; return; }
    try {
      this.last = rustCall("runtime", "runtime.claude.model_tracker", () => answer,
        (core) => runtimeRust<string | null>(core, "plan.handle.observe", [rs.id, event === undefined ? { $u: 1 } : event]));
    } catch {
      this.rs = null;
      this.last = answer;
    }
  }

  get observedModel(): string | null { return this.last; }
}

export class ClaudeBackgroundTasks {
  private readonly ts = new ClaudeBackgroundTasksTs();
  private rs: RustHandle | null = openRustHandle(this, "background", "runtime.claude.background_tasks");
  private last = 0;

  observe(ev: Record<string, unknown>): void {
    this.ts.observe(ev);
    const answer = this.ts.count;
    const rs = this.rs;
    if (!rs) { this.last = answer; return; }
    try {
      this.last = rustCall("runtime", "runtime.claude.background_tasks", () => answer,
        (core) => runtimeRust<number>(core, "plan.handle.observe", [rs.id, ev === undefined ? { $u: 1 } : ev]));
    } catch {
      this.rs = null;
      this.last = answer;
    }
  }

  get count(): number { return this.last; }
}
