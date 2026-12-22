/*
 * The live process table that approval-rule.ts refusedInEveryMode judges with: one `ps` on macOS, /proc on Linux, none on Windows. It is read only when a command needs it
 * (about 25 ms). Any failure means no table, and the rule then goes by exact names. The CLI hooks load this file too, so it imports nothing of the app.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import type { HostProcess, OwnerAppHost } from "./approval-rule";

/**
 * Rows of `ps -o pid=,ppid=,ucomm=,comm=,command=`. macOS pkill, pgrep and killall compare the last part of argv[0] (measured on macOS 27; neither `ucomm` nor a
 * 16-character cut). `comm` is argv[0] cut at 16 characters: when it is whole it says the name, otherwise the name is where the executable's own name ends the path.
 */
export function processesOfPs(text: string): HostProcess[] {
  const rows: HostProcess[] = [];
  for (const row of text.split("\n")) {
    const read = /^\s*(\d+)\s+(\d+) (.{16}) (.{16}) (.*)$/.exec(row);
    if (!read) continue;
    const line = read[5]!, executable = read[3]!.trimEnd(), started = read[4]!.trimEnd();
    let name = started.length < 16 ? started.replace(/^.*\//, "") : "";
    for (let at = line.indexOf(`/${executable}`); !name && at >= 0; at = line.indexOf(`/${executable}`, at + 1)) {
      const rest = /^[^/]*?(?= -| \/| [\w-]+:\/\/|$)/.exec(line.slice(at + 1 + executable.length))?.[0];
      if (rest !== undefined && (rest === "" || executable.length >= 15)) name = executable + rest;
    }
    rows.push({ pid: Number(read[1]), ppid: Number(read[2]), name: name || line.split(" ")[0]!.replace(/^.*\//, ""), line });
  }
  return rows;
}

export function processesOfProc(root = "/proc"): HostProcess[] {
  const rows: HostProcess[] = [];
  for (const entry of fs.readdirSync(root)) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      const stat = fs.readFileSync(`${root}/${entry}/stat`, "utf8");
      const close = stat.lastIndexOf(")"); // the name may hold parentheses
      const name = stat.slice(stat.indexOf("(") + 1, close);
      const line = fs.readFileSync(`${root}/${entry}/cmdline`, "utf8").replace(/\0+$/, "").replace(/\0/g, " ");
      rows.push({ pid: Number(entry), ppid: Number(stat.slice(close + 2).split(" ")[1]), name, line: line || `[${name}]` });
    } catch { /* it ended while the table was read */ }
  }
  return rows;
}

function readProcesses(): readonly HostProcess[] | null {
  if (process.platform === "win32") return null;
  try {
    if (process.platform !== "darwin") return processesOfProc();
    const out = spawnSync("/bin/ps", ["-axwwo", "pid=,ppid=,ucomm=,comm=,command="], { encoding: "utf8", timeout: 2_000, maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
    return out.status === 0 ? processesOfPs(out.stdout) : null;
  } catch { return null; }
}

/** The host of a judgment made in this process: a hook the CLI started, Main or the daemon. */
export function ownerAppHost(): OwnerAppHost {
  return { platform: process.platform === "win32" || process.platform === "darwin" ? process.platform : "linux", self: process.pid, processes: readProcesses };
}
