import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ChildProcess } from "node:child_process";
import { claimAttemptChild, releaseAttemptChild } from "./attempt-children";
import { runtimeAccountFingerprint } from "./runtime-account";
import { onRuntimeSignal } from "./runtime-signals";
import { detachedSpawnOpts, killCliTree, markRunChildResident, spawnCli, trackRunChild } from "./exec";

/**
 * A Claude CLI that is started and waits for its question. Two short questions stand before every message a person sends (is it a Goal, which
 * tools does it need); each started a CLI of its own, and that start is 0.3-0.4 s of the 1.5 s the person waits. The fixed part of such a
 * question never changes and the text goes in through stdin, so the next one can be started when this one is done.
 *
 * It serves one question and ends, like any one-shot CLI: no conversation, no tools, no MCP server, nothing of the last question in it. It is
 * taken only for the same program, arguments, instructions, folder, environment and signed-in account; anything else starts its own as before.
 */
const WAIT_MS = 10 * 60_000;
/** The start of the next one stays out of the way of the message's own CLI. */
const START_AFTER_MS = 3_000;
/** The two questions; about 45 MB each while they wait. */
const MAX_WAITING = 2;

export interface JudgeLaunch {
  bin: string;
  /** Changes when the program is updated in place. */
  generation: string;
  args: readonly string[];
  /** The one argument that differs per launch: the file with the instructions. */
  promptFile: string;
  instructions: string;
  cwd: string;
  env: NodeJS.ProcessEnv;
}
interface Waiting { child: ChildProcess; since: number; timer: NodeJS.Timeout; onEnd: () => void }
const waiting = new Map<string, Waiting>();
const planned = new Map<string, NodeJS.Timeout>();

function launchKey(launch: JudgeLaunch): string {
  const env = Object.entries(launch.env).filter(([, value]) => value !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return crypto.createHash("sha256").update(JSON.stringify([launch.bin, launch.generation, launch.cwd,
    launch.args.map((arg) => (arg === launch.promptFile ? "\0instructions" : arg)), launch.instructions, env,
    runtimeAccountFingerprint("claude-code") ?? ""])).digest("hex");
}

const alive = (child: ChildProcess): boolean => child.exitCode === null && child.signalCode === null && Boolean(child.pid) && child.stdin?.writable === true;

/** No longer waiting, whoever asked: its listeners and its clock go, the process is the caller's. */
function leave(key: string): Waiting | null {
  const entry = waiting.get(key);
  if (!entry) return null;
  waiting.delete(key);
  clearTimeout(entry.timer);
  entry.child.removeListener("exit", entry.onEnd);
  return entry;
}

function dismiss(key: string): void {
  const entry = leave(key);
  if (entry) killCliTree(entry.child, 500);
}

/** The CLI that waits for exactly this question, or null. It belongs to the caller's run from here on, as one it started itself. */
export function takeWaitingJudge(launch: JudgeLaunch): ChildProcess | null {
  const key = launchKey(launch);
  const plan = planned.get(key);
  if (plan) { clearTimeout(plan); planned.delete(key); }
  const entry = leave(key);
  if (!entry) return null;
  // The clock on the wall, not the timer: a computer that slept did not run it.
  if (!alive(entry.child) || Math.abs(Date.now() - entry.since) > WAIT_MS) { killCliTree(entry.child, 500); return null; }
  claimAttemptChild(entry.child);
  entry.child.ref?.();
  for (const pipe of [entry.child.stdin, entry.child.stdout, entry.child.stderr]) (pipe as unknown as { ref?: () => void } | null)?.ref?.();
  return entry.child;
}

/** Starts the next one shortly after this question was answered. Failing to is no failure: the next question starts its own CLI. */
export function keepJudgeWaiting(launch: JudgeLaunch, afterMs = START_AFTER_MS): boolean {
  const key = launchKey(launch);
  if (waiting.has(key) || planned.has(key)) return false;
  const timer = setTimeout(() => {
    planned.delete(key);
    try { start(launchKey(launch), launch); } catch (error) { console.warn("[claude] no judge is kept waiting:", error instanceof Error ? error.message : error); }
  }, afterMs);
  timer.unref?.();
  planned.set(key, timer);
  return true;
}

let watchingSignIn = false;
function start(key: string, launch: JudgeLaunch): void {
  if (waiting.has(key)) return;
  if (!watchingSignIn) {
    watchingSignIn = true; // a new sign-in, even to the same account, ends the one these were started with
    onRuntimeSignal((signal) => { if (signal.kind === "signed-in") dismissWaitingJudges(); });
  }
  while (waiting.size >= MAX_WAITING) dismiss(waiting.keys().next().value!); // the one that has waited longest
  const promptFile = path.join(os.tmpdir(), `agentlas-claude-sys-${process.pid}-${crypto.randomUUID()}.txt`);
  fs.writeFileSync(promptFile, launch.instructions, { encoding: "utf8", mode: 0o600 });
  const removePrompt = () => { fs.rm(promptFile, { force: true }, () => {}); };
  let child: ChildProcess;
  try {
    child = spawnCli(launch.bin, launch.args.map((arg) => (arg === launch.promptFile ? promptFile : arg)),
      { stdio: ["pipe", "pipe", "pipe"], env: launch.env, cwd: launch.cwd, ...detachedSpawnOpts() });
  } catch (error) { removePrompt(); throw error; }
  child.once("close", removePrompt);
  child.once("error", removePrompt);
  child.on("error", () => { if (waiting.get(key)?.child === child) dismiss(key); });
  child.stdin?.on("error", () => { /* it ended while it waited; the turn that takes one has its own listener */ });
  trackRunChild(child);
  releaseAttemptChild(child); // it belongs to no run while it waits, so the end of the run that asked last leaves it alone
  const onEnd = () => { if (waiting.get(key)?.child === child) leave(key); };
  child.once("exit", onEnd);
  const timer = setTimeout(() => dismiss(key), WAIT_MS);
  timer.unref?.();
  waiting.set(key, { child, since: Date.now(), timer, onEnd });
  markRunChildResident(child, () => waiting.get(key)?.child === child); // waiting is not work: an update or a quit does not wait for it
  child.unref?.();
  for (const pipe of [child.stdin, child.stdout, child.stderr]) (pipe as unknown as { unref?: () => void } | null)?.unref?.();
}

/** Ends every waiting CLI. */
export function dismissWaitingJudges(): void {
  for (const timer of planned.values()) clearTimeout(timer);
  planned.clear();
  for (const key of [...waiting.keys()]) dismiss(key);
}

export function waitingJudgesForTest(): number { return waiting.size; }
