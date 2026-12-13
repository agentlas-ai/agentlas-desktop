import { AcpConnection } from "./acp-protocol";
import { agentRunCwd, detachedSpawnOpts, killCliTree, spawnCli, waitForCliTreeTermination } from "./exec";
import type { RuntimeAccountIdentity, RuntimeAuthState } from "../../shared/runtime-connect";

type AccountResult = { state: RuntimeAuthState; identity: RuntimeAccountIdentity | null };
type LoginResult = "done" | "login_exited" | "login_timeout" | "login_spawn_failed";

export function providerIdentity(email: unknown, id?: unknown): RuntimeAccountIdentity | null {
  const validEmail = typeof email === "string" && email.length <= 254 && /^[^\s\x00-\x1f\x7f@]+@[^\s\x00-\x1f\x7f@]+$/u.test(email)
    ? email : null;
  const validId = typeof id === "string" && /^[\w-]{1,128}$/.test(id) ? id : null;
  return validEmail || validId ? { email: validEmail, id: validId } : null;
}

function accountSelectionUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  try {
    const url = new URL(raw);
    if (url.origin !== "https://auth.openai.com" || url.pathname !== "/oauth/authorize"
      || url.username || url.password) return null;
    // Codex's add-account native flow uses this same OpenID Connect prompt.
    url.searchParams.set("prompt", "select_account");
    return url.href;
  } catch {
    return null;
  }
}

async function withCodexAccountChannel<T>(
  binary: string, env: NodeJS.ProcessEnv, signal: AbortSignal | undefined,
  run: (rpc: AcpConnection, observe: (listener: (method: string, value: unknown) => void) => void) => Promise<T>,
): Promise<T> {
  const child = spawnCli(binary, ["app-server", "--listen", "stdio://"], {
    env, cwd: agentRunCwd(), stdio: ["pipe", "pipe", "pipe"], ...detachedSpawnOpts(),
  });
  let observer: ((method: string, value: unknown) => void) | undefined;
  const rpc = new AcpConnection(child, {
    onNotification: (method, value) => observer?.(method, value),
    onClose: () => observer?.("transport/closed", null),
  });
  try {
    await rpc.request("initialize", {
      clientInfo: { name: "agentlas-desktop", version: "1.0" },
    }, { timeoutMs: 10_000, signal });
    rpc.notify("initialized", {});
    return await run(rpc, (listener) => { observer = listener; });
  } finally {
    rpc.close();
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      const stopped = waitForCliTreeTermination(child);
      killCliTree(child, 250);
      await stopped;
    }
  }
}

export async function readCodexAccount(binary: string, env: NodeJS.ProcessEnv, signal?: AbortSignal): Promise<AccountResult> {
  try {
    return await withCodexAccountChannel(binary, env, signal, async (rpc) => {
      // Read only. Codex resolves the correct file or Keychain account itself.
      const result = await rpc.request("account/read", { refreshToken: false }, { timeoutMs: 10_000, signal });
      if (result?.account === null && result.requiresOpenaiAuth === true) return { state: "signed-out", identity: null };
      if (typeof result?.account?.type !== "string") return { state: "unknown", identity: null };
      const { type, email, userId } = result.account;
      return { state: "signed-in", identity: type === "chatgpt" ? providerIdentity(email, userId) : null };
    });
  } catch {
    return { state: "unknown", identity: null };
  }
}

export async function switchCodexAccount(input: {
  binary: string;
  env: NodeJS.ProcessEnv;
  signal: AbortSignal;
  timeoutMs: number;
  open: (url: string) => Promise<void>;
}): Promise<LoginResult> {
  const { binary, env, signal, timeoutMs, open } = input;
  try {
    return await withCodexAccountChannel(binary, env, signal, async (rpc, observe) => {
      const completed = new Map<string, boolean>();
      let tracked: string | undefined;
      let transportClosed = false;
      let settle: ((result: LoginResult) => void) | undefined;
      observe((method, value) => {
        if (method === "transport/closed") {
          transportClosed = true;
          settle?.("login_exited");
          return;
        }
        if (method !== "account/login/completed" || !value || typeof value !== "object") return;
        const { loginId, success } = value as { loginId?: unknown; success?: unknown };
        if (typeof loginId !== "string" || typeof success !== "boolean") return;
        if (!tracked && completed.size < 10) completed.set(loginId, success);
        if (loginId === tracked) settle?.(success ? "done" : "login_exited");
      });
      const login = await rpc.request("account/login/start", { type: "chatgpt" }, { timeoutMs: 15_000, signal });
      const url = login?.type === "chatgpt" ? accountSelectionUrl(login.authUrl) : null;
      if (!url || typeof login.loginId !== "string" || signal.aborted) return "login_spawn_failed";
      const loginId: string = login.loginId;
      tracked = loginId;
      let abort: (() => void) | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const completion = new Promise<LoginResult>((resolve) => {
        settle = resolve;
        abort = () => resolve("login_exited");
        if (signal.aborted) abort();
        else if (completed.has(loginId)) resolve(completed.get(loginId) ? "done" : "login_exited");
        else if (transportClosed) resolve("login_exited");
        else {
          signal.addEventListener("abort", abort, { once: true });
          timer = setTimeout(() => resolve("login_timeout"), timeoutMs);
        }
      });
      try {
        const outcome = await Promise.race([completion, open(url).then(() => completion, () => "login_spawn_failed" as const)]);
        if (outcome !== "done" && !transportClosed) {
          await rpc.request("account/login/cancel", { loginId }, { timeoutMs: 1_000 }).catch(() => undefined);
        }
        return outcome;
      } finally {
        if (abort) signal.removeEventListener("abort", abort);
        if (timer) clearTimeout(timer);
        settle = undefined;
      }
    });
  } catch {
    return "login_spawn_failed";
  }
}
