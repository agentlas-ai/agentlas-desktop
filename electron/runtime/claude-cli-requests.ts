import { answerCodexMcpElicitation, type CodexAskUser } from "./codex-elicitation";
import { ElicitationPages } from "./elicitation-page";
import { registerNativeApprovalChildSignal } from "./native-approval-provenance";
import type { ClaudeResidentSession, ClaudeStreamEvent } from "./claude-session";

/**
 * What the CLI asks of us while a turn runs. A tool server may ask the person something before it answers (MCP elicitation); a CLI whose input
 * stays open passes that on as a control_request and waits for the control_response, for as long as it takes. Nobody read it: no card, and the
 * turn stood still until the limit for a silent tool (defect 108). It now becomes the same card as under Codex, in the window and on the phone.
 * (A CLI whose input is closed cancels such a question by itself.)
 *
 * Every request gets an answer. One this app does not know is refused at once, so that a newer CLI cannot stand still here either.
 */
interface CliRequest { subtype?: unknown; mcp_server_name?: unknown; message?: unknown; mode?: unknown; requested_schema?: unknown; url?: unknown; elicitation_id?: unknown }

function respond(session: ClaudeResidentSession, requestId: string, response: Record<string, unknown>): void {
  try {
    if (!session.closed && !session.dead && session.child.stdin?.writable) {
      session.child.stdin.write(`${JSON.stringify({ type: "control_response", response: { request_id: requestId, ...response } })}\n`);
    }
  } catch { /* it ended meanwhile: nobody waits any more */ }
}

/** A request that came while no turn listens (work left in the background): there is nobody to ask. */
export function refuseClaudeCliRequest(session: ClaudeResidentSession, ev: ClaudeStreamEvent): void {
  if (typeof ev.request_id !== "string") return;
  const { subtype } = (ev.request ?? {}) as CliRequest;
  respond(session, ev.request_id, subtype === "elicitation" ? { subtype: "success", response: { action: "cancel" } }
    : { subtype: "error", error: `unsupported control request: ${String(subtype ?? "").slice(0, 80)}` });
}

export interface ClaudeCliRequestContext {
  chatId: string | undefined;
  turnId: string;
  locale: "ko" | "en";
  /** Nobody can be asked in this run. */
  unattended: boolean;
  signal?: AbortSignal;
  isCurrent: () => boolean;
  onStatus: (line: string) => void;
  /** Waiting for a person is not silence. */
  waiting: (requestId: string, open: boolean) => void;
  ask?: CodexAskUser;
  openPage?: (url: string) => Promise<boolean>;
}

/** The requests of one turn. */
export class ClaudeCliRequests {
  private readonly open = new Map<string, AbortController>();
  private readonly pages: ElicitationPages;
  constructor(private readonly session: ClaudeResidentSession, private readonly context: ClaudeCliRequestContext) { this.pages = new ElicitationPages(context.openPage); }

  /** True when the event was one of these. */
  take(ev: ClaudeStreamEvent): boolean {
    if (ev.type === "control_cancel_request") {
      if (typeof ev.request_id === "string") this.open.get(ev.request_id)?.abort(new Error("The CLI withdrew its question"));
      return true;
    }
    if (ev.type === "system" && ev.subtype === "elicitation_complete") {
      if (typeof ev.mcp_server_name === "string" && typeof ev.elicitation_id === "string") this.pages.finished(ev.mcp_server_name, ev.elicitation_id);
      return true;
    }
    if (ev.type !== "control_request") return false;
    const request = (ev.request ?? {}) as CliRequest, id = ev.request_id;
    if (typeof id !== "string" || this.open.has(id)) return true;
    if (request.subtype !== "elicitation" || !this.context.chatId) { refuseClaudeCliRequest(this.session, ev); return true; }
    void this.elicit(id, request, this.context.chatId);
    return true;
  }

  private async elicit(id: string, request: CliRequest, chatId: string): Promise<void> {
    const { context, session } = this;
    const withdrawn = new AbortController(), stop = () => withdrawn.abort(context.signal?.reason);
    registerNativeApprovalChildSignal(context.signal, withdrawn.signal);
    if (context.signal?.aborted) stop(); else context.signal?.addEventListener("abort", stop, { once: true });
    this.open.set(id, withdrawn);
    context.waiting(id, true);
    const isCurrent = () => context.isCurrent() && !withdrawn.signal.aborted;
    try {
      const { response, receipt } = await answerCodexMcpElicitation(
        { threadId: context.turnId, turnId: context.turnId, serverName: request.mcp_server_name, mode: request.mode ?? "form", message: request.message, requestedSchema: request.requested_schema,
          url: request.url, elicitationId: request.elicitation_id },
        { chatId, threadId: context.turnId, turnId: context.turnId, unattended: context.unattended, locale: context.locale, signal: withdrawn.signal, isCurrent, pages: this.pages },
        ...(context.ask ? [context.ask] : []),
      );
      respond(session, id, { subtype: "success", response: isCurrent() || response.action !== "accept" ? response : { action: "cancel" } });
      // Names and counts, never what was asked or answered.
      context.onStatus(`[mcp-elicitation] runtime=claude-code server=${receipt.serverName.replace(/[^a-zA-Z0-9_.:-]/g, "_").slice(0, 96) || "unknown"} action=${receipt.action} reason=${receipt.reason} fields=${receipt.fieldCount}`);
    } catch {
      respond(session, id, { subtype: "success", response: { action: "cancel" } });
    } finally {
      context.signal?.removeEventListener("abort", stop);
      this.open.delete(id);
      context.waiting(id, false);
    }
  }

  /** The turn is over: its open cards go. */
  close(): void { for (const open of [...this.open.values()]) open.abort(new Error("Claude turn settled")); }
}
