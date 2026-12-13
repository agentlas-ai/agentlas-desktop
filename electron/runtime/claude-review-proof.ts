type Frame = Record<string, unknown>;

function id(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

// Claude Code 2.1 runs its native /code-review outside the main model turn.
// A failed fork also produces a successful zero-turn result with stdout.
// Only join a single foreground task to this turn via its forked user event.
export class ClaudeReviewProof {
  private stage: "start" | "running" | "reported" | "initialized" | "linked" | "output" | "closed" = "start";
  private outcome?: "completed" | "failed";
  private task?: string;
  private run?: string;
  private output?: string;

  constructor(private readonly session: string, private readonly turn: string) {}

  private own(frame: Frame) {
    const ids = frame.user_message_uuids;
    return Array.isArray(ids) && ids.length === 1 && ids[0] === this.turn;
  }

  observe(frame: Frame) {
    if (this.stage === "closed") return;
    const system = frame.type === "system";
    if (system && frame.subtype !== "task_started" && frame.subtype !== "task_notification" && frame.subtype !== "init") return;
    if (!system && frame.type !== "user" && frame.type !== "assistant") return;

    const stage = this.stage;
    this.stage = "closed"; // Missing, out-of-order or conflicting evidence stays inconclusive.
    if (frame.session_id !== this.session || frame.isSidechain === true) return;
    if (frame.type === "user") {
      if (stage === "initialized" && frame.parent_tool_use_id === "forked-command-code-review"
        && frame.agent_id === this.task) this.stage = "linked";
      return;
    }
    if (frame.parent_tool_use_id != null) return;
    if (system && frame.subtype === "task_started") {
      if (stage !== "start" || frame.task_type !== "local_agent" || frame.ambient !== true
        || frame.is_backgrounded !== false || !id(frame.task_id) || !id(frame.run_id)) return;
      this.task = frame.task_id;
      this.run = frame.run_id;
      this.stage = "running";
    } else if (system && frame.subtype === "task_notification") {
      if (stage === "running" && frame.task_id === this.task && frame.run_id === this.run
        && frame.ambient === true && (frame.status === "completed" || frame.status === "failed")) {
        this.outcome = frame.status;
        this.stage = "reported";
      }
    } else if (system && frame.subtype === "init") {
      if (stage === "reported" && this.own(frame)) this.stage = "initialized";
    } else if (stage === "linked" && frame.type === "assistant") {
      const parts = (frame.message as {content?: unknown} | undefined)?.content;
      if (!Array.isArray(parts) || parts.length !== 1 || parts[0]?.type !== "text") return;
      const text = parts[0].text;
      if (!id(text) || frame.local_command_source !== "<local-command-stdout>" + text + "</local-command-stdout>") return;
      this.output = text;
      this.stage = "output";
    }
  }

  // Caller also checks the normal root envelope, result UUID freshness,
  // advertised command, sole active input and absence of live background tasks.
  consume(frame: Frame): "completed" | "failed" | undefined {
    const ready = this.stage === "output";
    this.stage = "closed";
    return ready && frame.type === "result" && frame.session_id === this.session
      && frame.subtype === "success" && frame.is_error === false
      && frame.num_turns === 0 && frame.local_command === "code_review"
      && frame.user_message_uuid === this.turn && this.own(frame)
      && frame.origin == null && frame.stop_reason == null && frame.startup_failure_reason == null
      && frame.queued_turn_count === 0 && frame.safety_stops === 0
      && Array.isArray(frame.permission_denials) && frame.permission_denials.length === 0
      && frame.result === this.output ? this.outcome : undefined;
  }
}
