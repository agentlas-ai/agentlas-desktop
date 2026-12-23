/**
 * An AI program's own sign-in, driven from the paired phone (shared/mobile-runtime-sign-in.ts). The window's connect popup
 * (runtime-connect.ts) opens a browser on this computer, which nobody away from it can use; here the command is asked for the form
 * meant for another device: a device code (Codex, Grok, Kimi), or the page that shows a code to bring back (Claude Code).
 *
 * "Signed in" is the program's own answer to its status question (probe), never a guess from the printed text or the exit code.
 */
import { randomBytes } from "node:crypto";
import type { ChildProcess, SpawnOptions } from "node:child_process";
import { StringDecoder } from "node:string_decoder";
import type { RuntimeAuthProbe } from "../../shared/runtime-connect";
import type { MobileRuntimeSignInFailure, MobileRuntimeSignInReply, MobileRuntimeSignInView } from "../../shared/mobile-runtime-sign-in";

export type PhoneSignInKind = "claude-code" | "codex" | "grok" | "kimi";

interface PhoneSignInPlan {
  args: string[];
  /** The provider's own hosts. An address anywhere else is never handed to the phone. */
  hosts: string[];
  /** The page shows a code that is typed into the command, which asks for it only in a terminal. */
  codeComesBack?: true;
}
const PLANS: Record<PhoneSignInKind, PhoneSignInPlan> = {
  codex: { args: ["login", "--device-auth"], hosts: ["openai.com", "chatgpt.com"] },
  grok: { args: ["login", "--device-auth"], hosts: ["x.ai", "grok.com"] },
  kimi: { args: ["login"], hosts: ["kimi.com", "moonshot.cn", "moonshot.ai"] },
  "claude-code": { args: ["auth", "login"], hosts: ["claude.ai", "claude.com", "anthropic.com"], codeComesBack: true },
};

const TERMINAL_WRAP = 'cat | exec /usr/bin/script -q /dev/null "$@"';
/** Only macOS has a tested way to give the command a terminal without a window; elsewhere Claude Code is signed in at the computer. */
export function phoneSignInOffered(kind: string, platform: NodeJS.Platform = process.platform): kind is PhoneSignInKind {
  return Object.hasOwn(PLANS, kind) && (!PLANS[kind as PhoneSignInKind].codeComesBack || platform === "darwin");
}

export function phoneSignInCommand(kind: PhoneSignInKind, binary: string): { file: string; args: string[] } {
  const plan = PLANS[kind];
  // `script` refuses the socket Node gives as stdin; the pipe from `cat` is one it takes.
  return plan.codeComesBack ? { file: "/bin/sh", args: ["-c", TERMINAL_WRAP, "sh", binary, ...plan.args] } : { file: binary, args: plan.args };
}

/** The page and the code in what the command printed so far. An address still being printed (no white space after it) is not taken. */
export function readPhoneSignInPrompt(kind: PhoneSignInKind, printed: string): { url?: string; userCode?: string } {
  const plan = PLANS[kind];
  const text = printed
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, "")
    .replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "")
    .replace(/\r/g, "\n");
  let url: string | undefined;
  for (const match of text.matchAll(/https:\/\/[^\s"'<>]+(?=\s)/g)) {
    try {
      const host = new URL(match[0]).hostname;
      if (plan.hosts.some((own) => host === own || host.endsWith(`.${own}`))) { url = match[0]; break; }
    } catch { /* not an address */ }
  }
  if (!url || plan.codeComesBack) return url ? { url } : {};
  const words = text.replace(/https:\/\/\S+/g, "");
  const userCode = /\bcode\b[^\n:]*:?\s*\n?\s*([A-Z0-9]{3,8}(?:-[A-Z0-9]{3,8}){1,3}|(?=[A-Z0-9]*[0-9])[A-Z0-9]{6,10})(?=\s)/.exec(words)?.[1];
  return { url, ...(userCode ? { userCode } : {}) };
}

export interface PhoneSignInDeps {
  binary(kind: PhoneSignInKind): string | null;
  env(): NodeJS.ProcessEnv;
  probe(kind: PhoneSignInKind): Promise<RuntimeAuthProbe>;
  kill(child: ChildProcess): void;
  signedIn(kind: PhoneSignInKind): void;
  spawn(file: string, args: string[], options: SpawnOptions): ChildProcess;
  platform?: NodeJS.Platform;
  pollMs?: number;
  timeoutMs?: number;
}
interface Session { view: MobileRuntimeSignInView; kind: PhoneSignInKind; deviceId: string; child: ChildProcess | null; exited: boolean }

const POLL_MS = 2_500;
const TIMEOUT_MS = 15 * 60_000;
const PRINTED_MAX = 16_384;

export function createPhoneSignIns(deps: PhoneSignInDeps) {
  const sessions = new Map<PhoneSignInKind, Session>();
  const running = (session: Session): boolean => sessions.get(session.kind) === session && (session.view.state === "starting" || session.view.state === "waiting");

  /** The address and the codes go with the sign-in: a finished one keeps only how it ended. */
  function end(session: Session, state: "done" | "failed" | "cancelled", more: Pick<MobileRuntimeSignInView, "reason" | "account"> = {}): void {
    if (!running(session)) return;
    session.view = { signInId: session.view.signInId, kind: session.kind, state, ...more };
    if (session.child) deps.kill(session.child);
    session.child = null;
  }

  function launch(session: Session, binary: string): void {
    const command = phoneSignInCommand(session.kind, binary);
    const env = { ...deps.env() };
    delete env.CI; // Claude Code does not ask for the code when it is set
    let child: ChildProcess;
    try {
      child = deps.spawn(command.file, command.args, { env, stdio: ["pipe", "pipe", "pipe"], detached: process.platform !== "win32", windowsHide: true });
    } catch { end(session, "failed", { reason: "start_failed" }); return; }
    session.child = child;
    let printed = "";
    const read = (text: string): void => {
      if (!running(session) || session.view.url && (session.view.userCode || session.view.needsCode)) return;
      printed = (printed + text).slice(-PRINTED_MAX);
      const found = readPhoneSignInPrompt(session.kind, printed);
      if (!found.url) return;
      session.view = { ...session.view, state: "waiting", ...found, ...(PLANS[session.kind].codeComesBack ? { needsCode: true as const } : {}) };
    };
    for (const stream of [child.stdout, child.stderr]) {
      const decoder = new StringDecoder("utf8");
      stream?.on("data", (chunk: Buffer) => read(decoder.write(chunk)));
    }
    child.stdin?.on("error", () => { /* the command ended */ });
    child.on("error", () => end(session, "failed", { reason: "start_failed" }));
    child.on("close", () => { read("\n"); session.exited = true; });
  }

  async function drive(session: Session): Promise<void> {
    const binary = deps.binary(session.kind);
    if (!binary) { end(session, "failed", { reason: "not_installed" }); return; }
    const done = (probe: RuntimeAuthProbe): void => {
      if (!running(session)) return;
      end(session, "done", probe.account ? { account: probe.account } : {});
      deps.signedIn(session.kind);
    };
    const before = await deps.probe(session.kind);
    if (!running(session)) return;
    if (before.state === "signed-in") { done(before); return; }
    launch(session, binary);
    const deadline = Date.now() + (deps.timeoutMs ?? TIMEOUT_MS);
    while (running(session)) {
      await new Promise((resolve) => setTimeout(resolve, deps.pollMs ?? POLL_MS));
      if (!running(session)) return;
      const exited = session.exited; // read before the question: an answer given after the command ended is final
      const probe = await deps.probe(session.kind);
      if (!running(session)) return;
      if (probe.state === "signed-in") done(probe);
      else if (exited) end(session, "failed", { reason: session.view.codeSent ? "code_refused" : "ended_early" });
      else if (Date.now() > deadline) end(session, "failed", { reason: "timed_out" });
    }
  }

  const own = (signInId: string, deviceId: string): Session | null =>
    [...sessions.values()].find((session) => session.view.signInId === signInId && session.deviceId === deviceId) ?? null;
  const answer = (session: Session | null): MobileRuntimeSignInReply =>
    session ? { ok: true, signIn: { ...session.view } } : { ok: false, code: "sign_in_not_found" };

  return {
    start(kind: string, deviceId: string): MobileRuntimeSignInReply {
      if (!phoneSignInOffered(kind, deps.platform)) return { ok: false, code: "sign_in_unavailable" };
      const current = sessions.get(kind);
      if (current && running(current)) return current.deviceId === deviceId ? answer(current) : { ok: false, code: "sign_in_busy" };
      const session: Session = { kind, deviceId, child: null, exited: false,
        view: { signInId: `rsi_${randomBytes(16).toString("hex")}`, kind, state: "starting" } };
      sessions.set(kind, session);
      void drive(session).catch(() => end(session, "failed", { reason: "start_failed" }));
      return answer(session);
    },
    get: (signInId: string, deviceId: string): MobileRuntimeSignInReply => answer(own(signInId, deviceId)),
    code(signInId: string, deviceId: string, code: string): MobileRuntimeSignInReply {
      const session = own(signInId, deviceId);
      if (session && running(session) && session.view.needsCode && !session.view.codeSent && session.child?.stdin?.writable) { // once: a resent request types nothing twice
        session.child.stdin.write(`${code}\n`);
        session.view = { ...session.view, codeSent: true };
      }
      return answer(session);
    },
    cancel(signInId: string, deviceId: string): MobileRuntimeSignInReply {
      const session = own(signInId, deviceId);
      if (session) end(session, "cancelled");
      return answer(session);
    },
    disposeAll(): void { for (const session of sessions.values()) end(session, "cancelled"); },
  };
}
export type PhoneSignIns = ReturnType<typeof createPhoneSignIns>;
