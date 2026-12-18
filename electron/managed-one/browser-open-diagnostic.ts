/**
 * Why the agent browser did not open on the cloud computer, as one line of closed words. Used by the two managed browser
 * drivers (agents-chat-relay-browser.ts, cloud-sign-in-browser.ts) when open() fails, so the runner can log a cause an operator can read.
 *
 * The line holds only: the launcher's own stage and code (browserCdpHostFailureDiagnostic), or a driver error word; how long the attempt
 * took; and four facts about this computer read after the failure (is the browser program there, does its port answer, is a browser
 * process of our profile running, may this user make the namespaces the browser's sandbox needs). No address, no path, no page text.
 *
 * Measured in the managed image (arm64 build of 98e3de608c, Docker): where the kernel refuses unprivileged namespaces the browser exits at
 * once ("No usable sandbox"), the launcher waits its full 20 s and this reads
 *   stage=browser-call code=launcher-timeout elapsed_ms=20866 exe=present port=closed roots=0 userns=blocked
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import { RELAY_BROWSER_DIAGNOSTIC_PATTERN, relayBrowserFailureWords } from "./agents-chat-relay";
import { browserCdpBackoffPath, browserCdpHostFailureDiagnostic, browserCdpPortReady, inspectBrowserCdpProfileRoots, resolveChromeExe } from "../mcp-tools/browser-cdp-launcher";

/** May this user make the user, process and network namespaces the browser's sandbox starts with? Linux only; anything else is "unknown". */
function probeUserNamespaces(): Promise<"ok" | "blocked" | "unknown"> {
  if (process.platform !== "linux") return Promise.resolve("unknown");
  return new Promise(resolve => {
    try {
      execFile("unshare", ["--user", "--pid", "--net", "--fork", "true"], { timeout: 3_000, windowsHide: true }, error => {
        if (!error) return resolve("ok");
        // A missing program or a timeout says nothing about the kernel.
        const code = (error as NodeJS.ErrnoException).code;
        resolve(code === "ENOENT" || error.killed ? "unknown" : "blocked");
      });
    } catch { resolve("unknown"); }
  });
}

/** One line for the log. Never throws: a probe that fails reads "unknown". */
export async function managedBrowserOpenDiagnostic(error: unknown, startedAt: number, now: () => number = Date.now): Promise<string> {
  const launcher = browserCdpHostFailureDiagnostic(error);
  const cause = launcher.stage === "unknown" && launcher.code === "unknown" ? relayBrowserFailureWords(error) : `stage=${launcher.stage} code=${launcher.code}`;
  const exe = (() => { try { const file = resolveChromeExe(); return file && fs.existsSync(file) ? "present" : "missing"; } catch { return "unknown"; } })();
  const backoff = (() => { try { return fs.existsSync(browserCdpBackoffPath()) ? " backoff=yes" : ""; } catch { return ""; } })();
  const [port, roots, userns] = await Promise.all([
    browserCdpPortReady().then(ready => ready ? "ready" : "closed", () => "unknown"),
    inspectBrowserCdpProfileRoots().then(rows => String(rows.length), () => "unknown"),
    probeUserNamespaces(),
  ]);
  const line = `${cause} elapsed_ms=${Math.max(0, Math.round(now() - startedAt))} exe=${exe} port=${port} roots=${roots} userns=${userns}${backoff}`;
  return RELAY_BROWSER_DIAGNOSTIC_PATTERN.test(line) ? line : "error=unknown";
}

/** The error a managed driver's open() throws: `diagnostic` is the line above (the runner logs it: relayBrowserFailureWords). */
export class ManagedBrowserOpenError extends Error {
  constructor(readonly diagnostic: string) { super("managed_browser_open_failed"); this.name = "ManagedBrowserOpenError"; }
}
export async function managedBrowserOpenError(error: unknown, startedAt: number): Promise<ManagedBrowserOpenError> {
  let diagnostic = "error=unknown";
  try { diagnostic = await managedBrowserOpenDiagnostic(error, startedAt); } catch { /* reported as unknown */ }
  return new ManagedBrowserOpenError(diagnostic);
}
