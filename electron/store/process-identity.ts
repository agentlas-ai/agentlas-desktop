import { execFileSync } from "node:child_process";
import fs from "node:fs";

/**
 * Process identity: a PID alone is never proof of custody (PIDs are reused), so a holder is fingerprinted by its start time.
 *   linux   linux:<boot_id>:<starttime ticks>   exact
 *   unix    ps:<start epoch seconds>            from `ps -o etime=`, within 3 s (timezone-proof)
 *   win32   win:<start epoch ms>                within 3 s
 * Gone = no process with that pid, or a different start token. A live pid whose token cannot be read is "unknown": kept.
 * Used by agent run leases (agents/workspace-service.ts) and Work input markers (invocation/work-attachments.ts).
 */
const TOLERANCE_MS = 3_000;

export interface ProcessIdentityDeps {
  platform?: NodeJS.Platform;
  exec?(file: string, args: string[]): string;
  readFile?(file: string): string;
  isPidAlive?(pid: number): boolean;
  processStartToken?(pid: number): string | null;
}

function pidAlive(pid: number): boolean {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { return (error as NodeJS.ErrnoException)?.code === "EPERM"; } // exists, not signalable
}

/** `ps -o etime=` forms: ss | mm:ss | hh:mm:ss | dd-hh:mm:ss, in seconds. */
function parseElapsedSeconds(text: string): number | null {
  const match = /^\s*(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)\s*$/.exec(String(text || ""));
  if (!match) return null;
  const [, days, hours, minutes, seconds] = match;
  return (Number(days || 0) * 24 + Number(hours || 0)) * 3600 + Number(minutes) * 60 + Number(seconds);
}

const defaultExec = (file: string, args: string[]): string =>
  execFileSync(file, args, { encoding: "utf8", timeout: 4_000, maxBuffer: 8 * 1024 * 1024, windowsHide: true, env: { ...process.env, LC_ALL: "C" } });

/** The start-time fingerprint of a live process, or null when the OS will not tell. Never throws. */
export function processStartToken(pid: number, deps: ProcessIdentityDeps = {}): string | null {
  if (!Number.isSafeInteger(pid) || pid <= 0) return null;
  const platform = deps.platform ?? process.platform;
  const exec = deps.exec ?? defaultExec;
  const readFile = deps.readFile ?? ((file: string) => fs.readFileSync(file, "utf8"));
  try {
    if (platform === "linux") {
      try {
        const stat = readFile(`/proc/${pid}/stat`);
        const ticks = stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19]; // field 22: starttime
        if (/^\d+$/.test(ticks ?? "")) {
          let bootId = "";
          try { bootId = readFile("/proc/sys/kernel/random/boot_id").trim(); } catch { /* the ticks alone still discriminate */ }
          return `linux:${bootId}:${ticks}`;
        }
      } catch { /* no readable /proc (a sandbox): ask ps below */ }
    }
    if (platform === "win32") {
      const out = exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
        `(Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToUniversalTime().Subtract([DateTime]'1970-01-01').TotalMilliseconds`]);
      const ms = Math.round(Number(String(out).trim()));
      return Number.isFinite(ms) && ms > 0 ? `win:${ms}` : null;
    }
    const seconds = parseElapsedSeconds(exec("/bin/ps", ["-o", "etime=", "-p", String(pid)]));
    return seconds === null ? null : `ps:${Math.round(Date.now() / 1000 - seconds)}`;
  } catch {
    return null;
  }
}

export function tokensMatch(recorded: string | null | undefined, current: string | null | undefined): boolean {
  if (typeof recorded !== "string" || typeof current !== "string") return false;
  const a = /^(win|ps):(\d+)$/.exec(recorded);
  const b = /^(win|ps):(\d+)$/.exec(current);
  if (a && b) {
    if (a[1] !== b[1]) return false;
    return Math.abs(Number(a[2]) - Number(b[2])) * (a[1] === "win" ? 1 : 1000) <= TOLERANCE_MS;
  }
  return recorded === current;
}

let ownTokenCache: string | null | undefined;
/** This process's own start fingerprint, read once (cheap on Windows: no PowerShell). Null when the OS will not tell. Never throws. */
export function ownProcessStartToken(deps: ProcessIdentityDeps = {}): string | null {
  const cached = deps.platform === undefined && deps.exec === undefined && deps.readFile === undefined;
  if (cached && ownTokenCache !== undefined) return ownTokenCache;
  const platform = deps.platform ?? process.platform;
  // Taking an agent run lease records this token, so it must never start a process (the owned agent-evolution fixture counts any
  // external effect as a failure): the process's own uptime is the same "ps:<start epoch seconds>" fingerprint another reader gets
  // from `ps etime` (within the tolerance), and /proc is read directly on Linux. Only an injected reader (tests) is asked instead.
  const uptimeToken = () => `ps:${Math.round(Date.now() / 1000 - process.uptime())}`;
  const token = platform === "win32" ? `win:${Math.round(Date.now() - process.uptime() * 1000)}`
    : deps.exec ? processStartToken(process.pid, deps)
    : platform === "linux" ? (processStartToken(process.pid, { ...deps, exec: () => { throw new Error("own_token_never_spawns"); } }) ?? uptimeToken())
    : uptimeToken();
  if (cached) ownTokenCache = token;
  return token;
}

/** "gone" | "alive" | "unknown" for one recorded process. Also how an agent run lease proves its holder gone (agents/workspace-service.ts). */
export function processState(pid: number, recordedToken: string | null, deps: ProcessIdentityDeps = {}): "gone" | "alive" | "unknown" {
  if (!(deps.isPidAlive ?? pidAlive)(pid)) return "gone";
  if (typeof recordedToken !== "string" || !recordedToken) return "unknown"; // a live pid and nothing to tell it from a reused one
  const current = (deps.processStartToken ?? ((p: number) => processStartToken(p, deps)))(pid);
  if (current === null) return "unknown";
  // Two readers that fingerprint differently (e.g. /proc readable for one, only ps for the other) say nothing about a reuse.
  if (recordedToken.split(":")[0] !== current.split(":")[0]) return "unknown";
  return tokensMatch(recordedToken, current) ? "alive" : "gone"; // a different start time: the pid now belongs to another process
}
