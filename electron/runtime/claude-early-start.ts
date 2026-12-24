import crypto from "node:crypto";
import { claimAttemptChild, releaseAttemptChild } from "./attempt-children";
import { armCliStagingFolder, watchCliStagingFolder } from "./cli-staging-leftovers";
import { runtimeAccountFingerprint } from "./runtime-account";
import { SHELL_GATE_HANDLE_ENV, shellDeleteGateHandle } from "./shell-delete-gate";
import {
  claudeEnvDigestOmissions, claudeResidentSessionAlive, closeClaudeResidentSession, openClaudeResidentSession, sendClaudeResidentControl,
  type ClaudeResidentSession,
} from "./claude-session";

/**
 * The CLI of a new conversation is started when the message arrives, not after the short questions about it are answered (1.1 s later).
 * Starting takes 0.4-0.5 s, and all of it was waited for. Two things are not known yet when it starts: the instructions, which carry what was
 * looked up for this message, and the tool servers. It gets both through its input before the message (`initialize`, `mcp_set_servers`); the
 * request it then makes is the same, byte for byte, as when they stand in its arguments (measured on 2.1.357 against a local service).
 *
 * How it is started is taken from the last conversation of the same folder, model, effort and permission in this run of the app. The runner
 * asks for it with the arguments and the environment it would start its own with. Any difference, and the early one is ended and the runner
 * starts its own, as before. One that nobody asks for ends by itself. It has read no message, and costs no tokens.
 */
export interface ClaudeStart { bin: string; /** Changes when the program is updated in place. */ generation: string; args: readonly string[]; cwd: string; env: NodeJS.ProcessEnv }
export interface EarlyPlace { cwd: string; model: string | null | undefined; effort: string | null | undefined; permission: string | null | undefined }
interface Kept { start: ClaudeStart; key: string; gateOwner: string | null }
interface Early { key: string; gate: string | undefined; session: ClaudeResidentSession; timer: NodeJS.Timeout }

/** The version whose `initialize` was measured to take the instructions; an older one might leave them out without a word. */
const FIRST_VERSION = [2, 1, 357];
const UNASKED_MS = 30_000;
const HAND_OVER_MS = 5_000;
const MAX_KEPT = 8;
const MAX_EARLY = 2;
const kept = new Map<string, Kept>();
const early = new Map<string, Early>();
/** Starts whose tool servers did not connect in time. The next conversation there would wait the same HAND_OVER_MS for nothing. */
const tooSlow = new Set<string>();

/** False for a version nobody could read. */
function takesInstructionsLate(version: string | null | undefined): boolean {
  const parts = /^(\d+)\.(\d+)\.(\d+)/.exec(version ?? "")?.slice(1).map(Number);
  if (!parts) return false;
  const at = parts.findIndex((part, i) => part !== FIRST_VERSION[i]);
  return at < 0 || parts[at]! > FIRST_VERSION[at]!;
}

const placeOf = (place: EarlyPlace): string => JSON.stringify([place.cwd, place.model?.trim() ?? "", place.effort?.trim() ?? "", place.permission ?? ""]);
const gateRun = (chatId: string, cwd: string, owner: string): string => `claude-code\0${chatId}\0${cwd}\0${owner}`;

/** The arguments without the two that name this conversation's own files. */
function sharedArgs(args: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--append-system-prompt-file" || args[i] === "--mcp-config") { i += 1; continue; }
    out.push(args[i]!);
  }
  return out;
}

/** Everything that makes two starts the same one. Values of secrets go in as a digest only; one that the tool servers get from Main counts by name. */
function keyOf(start: ClaudeStart): string {
  const byName = claudeEnvDigestOmissions(start.env, [...start.args]);
  const env = Object.entries(start.env).filter(([name, value]) => value !== undefined && name !== SHELL_GATE_HANDLE_ENV)
    .map(([name, value]) => [name, byName.has(name) ? "\0by name" : value]).sort(([a], [b]) => (a! < b! ? -1 : a! > b! ? 1 : 0));
  return crypto.createHash("sha256").update(JSON.stringify([start.bin, start.generation, start.cwd, sharedArgs(start.args), env,
    SHELL_GATE_HANDLE_ENV in start.env, runtimeAccountFingerprint("claude-code") ?? ""])).digest("hex");
}

/** Called when a new conversation opened its CLI: the next one in this place starts the same way. */
export function rememberClaudeStart(place: EarlyPlace, start: ClaudeStart, chatId: string, owner: string | null): void {
  const gated = start.env[SHELL_GATE_HANDLE_ENV] !== undefined;
  // The gate's handle belongs to one conversation. It is made anew for the next, which works only when it is made of what is known then.
  if (gated && start.env[SHELL_GATE_HANDLE_ENV] !== shellDeleteGateHandle(gateRun(chatId, start.cwd, owner ?? ""))) return;
  const byName = claudeEnvDigestOmissions(start.env, [...start.args]);
  const env = Object.fromEntries(Object.entries(start.env).map(([name, value]) => [name, byName.has(name) ? "" : value]));
  const place_ = placeOf(place);
  kept.delete(place_);
  kept.set(place_, { start: { ...start, args: sharedArgs(start.args), env }, key: keyOf(start), gateOwner: gated ? owner ?? "" : null });
  if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value!);
}

/** A message for a new conversation arrived. Starts its CLI when the last one of this place says how. Never throws. */
export function startClaudeEarly(place: EarlyPlace, chatId: string, version: string | null | undefined): boolean {
  const known = kept.get(placeOf(place));
  if (!known || tooSlow.has(known.key) || early.has(chatId) || early.size >= MAX_EARLY || !takesInstructionsLate(version)) return false;
  try {
    const { start } = known;
    const env = known.gateOwner === null ? start.env
      : { ...start.env, [SHELL_GATE_HANDLE_ENV]: shellDeleteGateHandle(gateRun(chatId, start.cwd, known.gateOwner)) };
    armCliStagingFolder(start.cwd);
    const session = openClaudeResidentSession({ bin: start.bin, args: [...start.args], cwd: start.cwd, env, model: place.model,
      executableOwner: { chatId, sessionOwnerId: null, isolateOwner: false, generation: start.generation } });
    if (session instanceof Promise) { session.catch(() => undefined); return false; }
    watchCliStagingFolder(start.cwd, session.child);
    // Nobody's until the runner asks for it: the end of another run must not take it, nor may it keep the app from quitting.
    releaseAttemptChild(session.child);
    session.child.unref?.();
    for (const pipe of [session.child.stdin, session.child.stdout, session.child.stderr]) (pipe as unknown as { unref?: () => void } | null)?.unref?.();
    const timer = setTimeout(() => endClaudeEarly(chatId), UNASKED_MS);
    timer.unref?.();
    early.set(chatId, { key: known.key, gate: env[SHELL_GATE_HANDLE_ENV], session, timer });
    return true;
  } catch (error) {
    console.warn("[claude] no early start:", error instanceof Error ? error.message : error);
    return false;
  }
}

export function endClaudeEarly(chatId: string): void {
  const entry = early.get(chatId);
  if (!entry) return;
  early.delete(chatId);
  clearTimeout(entry.timer);
  void closeClaudeResidentSession(entry.session).catch(() => undefined);
}

/**
 * The early CLI of this conversation with its instructions and tool servers handed over, or null: then the caller starts its own.
 * `servers` is the payload of mcp_set_servers, null when the conversation has none.
 */
export async function takeClaudeEarly(input: {
  chatId: string; start: ClaudeStart; instructions: string; servers: Record<string, unknown> | null;
  own: Pick<ClaudeResidentSession, "executableOwner" | "projectCommandVersions" | "poolKey" | "mcpConfigDigest">;
  applied: (response: Record<string, unknown> | null) => boolean; signal?: AbortSignal;
}): Promise<ClaudeResidentSession | null> {
  const entry = early.get(input.chatId);
  if (!entry) return null;
  if (entry.key !== keyOf(input.start) || entry.gate !== input.start.env[SHELL_GATE_HANDLE_ENV] || !claudeResidentSessionAlive(entry.session) || input.signal?.aborted) { endClaudeEarly(input.chatId); return null; }
  early.delete(input.chatId);
  clearTimeout(entry.timer);
  const { session } = entry;
  try {
    claimAttemptChild(session.child);
    session.child.ref?.();
    for (const pipe of [session.child.stdin, session.child.stdout, session.child.stderr]) (pipe as unknown as { ref?: () => void } | null)?.ref?.();
    const opts = { timeoutMs: HAND_OVER_MS, ...(input.signal ? { signal: input.signal } : {}) };
    const [told, connected] = await Promise.all([
      sendClaudeResidentControl(session, { subtype: "initialize", appendSystemPrompt: input.instructions }, opts),
      input.servers ? sendClaudeResidentControl(session, { subtype: "mcp_set_servers", servers: input.servers }, opts).then(input.applied) : true,
    ]);
    if (told?.subtype === "success" && connected && claudeResidentSessionAlive(session)) return Object.assign(session, input.own);
  } catch { if (!input.signal?.aborted) tooSlow.add(entry.key); /* the caller starts its own */ }
  await closeClaudeResidentSession(session).catch(() => undefined);
  return null;
}

export function claudeEarlyForTest(): { kept: number; early: number } { return { kept: kept.size, early: early.size }; }
export function forgetClaudeEarlyForTest(): void { for (const chatId of [...early.keys()]) endClaudeEarly(chatId); kept.clear(); tooSlow.clear(); }
