// Cursor Agent CLI discovery: the binary and its `agent models` listing. Runs go through the ACP runner
// (acp.ts ACP_AGENTS.cursor, `cursor-agent acp`); this file never starts a turn.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { StringDecoder } from "node:string_decoder";
import { probeCliVersion, spawnCli } from "./exec";
import { CURSOR_MODEL_RE, parseCursorModels, type DiscoveryOutcome } from "../../shared/model-discovery";
import { settleDiscovery } from "./model-discovery-store";

const CANDIDATES = [
  path.join(os.homedir(), ".cursor", "bin", "cursor-agent"),
  path.join(os.homedir(), ".local", "bin", "cursor-agent"),
  "cursor-agent",
  // Current Cursor CLI also installs the public `agent` command. Verify its
  // help signature so an unrelated command with the same generic name is not
  // mistaken for Cursor.
  path.join(os.homedir(), ".local", "bin", "agent"),
  "agent",
  // Native Windows: the official PowerShell installer (irm 'https://cursor.com/install?win32=true' | iex) puts
  // cursor-agent.cmd in %LOCALAPPDATA%\cursor-agent and adds that folder to the user PATH, which this already
  // running app does not see until it restarts.
  ...(process.platform === "win32"
    ? [path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "cursor-agent", "cursor-agent.cmd")]
    : []),
];

function isGenericAgentCandidate(candidate: string): boolean {
  return path.basename(candidate).toLowerCase() === "agent";
}

/**
 * xAI's Grok Build installs its own `agent` command (~/.grok/bin/agent), and its help
 * mentions Cursor once the two CLIs share a channel. A binary that lives under ~/.grok or
 * whose help names itself Grok Build is Grok, never Cursor: the Grok runner owns it.
 */
const GROK_HELP_RE = /^\s*grok build\b|^usage:\s*grok\b/im;

function realPathOf(candidate: string): string | null {
  if (!path.isAbsolute(candidate)) {
    const resolved = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean)
      .map((dir) => path.join(dir, candidate)).find((file) => fs.existsSync(file));
    if (!resolved) return null;
    candidate = resolved;
  }
  try { return fs.realpathSync(candidate); } catch { return null; }
}

function isGrokInstall(candidate: string): boolean {
  const real = realPathOf(candidate);
  if (!real) return false;
  const grokHome = path.join(os.homedir(), ".grok") + path.sep;
  return real.startsWith(grokHome) || path.basename(real).toLowerCase().startsWith("grok");
}

/** Pure so a check can pin it: what a candidate's `--help` must show to count as Cursor. */
export function cursorHelpAccepts(candidate: string, help: string): boolean {
  if (GROK_HELP_RE.test(help)) return false;
  // `cursor-agent` is Cursor's own name; only the generic `agent` must prove it.
  return !isGenericAgentCandidate(candidate) || /cursor\s+agent|cursor\.com/i.test(help);
}

async function hasCursorAgentSignature(candidate: string): Promise<boolean> {
  if (isGrokInstall(candidate)) return false;
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawnCli>;
    let output = "";
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(value);
    };
    try {
      child = spawnCli(candidate, ["--help"], { stdio: ["ignore", "pipe", "pipe"], env: process.env });
    } catch {
      finish(false);
      return;
    }
    timer = setTimeout(() => {
      try { child.kill(); } catch { /* best effort */ }
      finish(false);
    }, 2_500);
    const stdoutDecoder = new StringDecoder("utf8");
    const stderrDecoder = new StringDecoder("utf8");
    child.stdout?.on("data", (chunk: Buffer) => { output = (output + stdoutDecoder.write(chunk)).slice(0, 16_000); });
    child.stderr?.on("data", (chunk: Buffer) => { output = (output + stderrDecoder.write(chunk)).slice(0, 16_000); });
    child.on("error", () => finish(false));
    child.on("close", () => finish(cursorHelpAccepts(candidate, output)));
  });
}

async function resolveCursorBinary(): Promise<string | null> {
  for (const candidate of CANDIDATES) {
    if (await probeCliVersion(candidate, 2_500)) {
      if (await hasCursorAgentSignature(candidate)) return candidate;
    }
  }
  return null;
}

/** `agent models` is the account-authoritative inventory on current Cursor CLI. */
async function listCursorModels(bin: string): Promise<DiscoveryOutcome> {
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawnCli>;
    let stdout = "";
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    const finish = (input: { timedOut?: boolean; exitCode?: number | null }) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(settleDiscovery("cursor", { stdout, models: parseCursorModels(stdout), source: "cli", idRe: CURSOR_MODEL_RE, ...input }));
    };
    try {
      child = spawnCli(bin, ["models"], { stdio: ["ignore", "pipe", "pipe"], env: process.env });
    } catch {
      finish({ exitCode: null });
      return;
    }
    timer = setTimeout(() => {
      try { child.kill(); } catch { /* best effort */ }
      finish({ timedOut: parseCursorModels(stdout).length === 0 });
    }, 5_000);
    const probeDecoder = new StringDecoder("utf8");
    child.stdout?.on("data", (chunk: Buffer) => { stdout = (stdout + probeDecoder.write(chunk)).slice(0, 64_000); });
    child.on("error", () => finish({ exitCode: null }));
    child.on("close", (code) => finish({ exitCode: code }));
  });
}

export interface CursorProbe { path: string; version: string; models: string[]; discovery: DiscoveryOutcome; }

export async function probeCursor(): Promise<CursorProbe | null> {
  const bin = await resolveCursorBinary();
  if (!bin) return null;
  const [version, discovery] = await Promise.all([probeCliVersion(bin, 2_500), listCursorModels(bin)]);
  return { path: bin, version: version ?? "unknown", models: discovery.models, discovery };
}
