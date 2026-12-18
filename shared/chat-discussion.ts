import type { ChatUpload } from "./chat-content";

export type DiscussionDecision =
  | { decision: "start"; goal: string; turnLimit: number; attachments?: ChatUpload[] }
  | { decision: "continue"; goal?: string; turnLimit?: 0 }
  | { decision: "pause" | "stop" };

export type DiscussionRequest = DiscussionDecision & {
  action: "discussion"; roomId: string; expectedVersion: number; clientId: string;
};

const reasons = ["criticism", "repeat", "timeout", "member_left", "owner", "deadline", "capacity", "limit", "done", "heated", "decision"] as const;
const phases = ["plan", "work", "verify", "summarize"] as const;
export interface ChatDiscussion {
  id: string;
  version: number;
  status: "running" | "paused" | "stopped" | "completed";
  goal: string;
  turns: number;
  /** 0 runs until completion, owner intervention or a safety hold. */
  limit: number;
  openEnded?: boolean;
  reason?: typeof reasons[number];
  phase?: typeof phases[number];
  goalTree?: {
    activeId: string;
    nodes: Array<{ id: string; title: string; status: "pending" | "active" | "done" }>;
  };
  nextMemberId?: string;
  highlights: { name: string; text: string }[];
  updatedAt: string;
}

// Optional data must never disable the owner's pause or stop controls.
function readGoalTree(tree: ChatDiscussion["goalTree"]): ChatDiscussion["goalTree"] {
  if (!tree || typeof tree.activeId !== "string" || !Array.isArray(tree.nodes) ||
      !tree.nodes.length || tree.nodes.length > 12) return;
  const ids = new Set<string>();
  const nodes = [];
  for (const node of tree.nodes) {
    if (!node || typeof node.id !== "string" || !node.id || node.id.length > 128 || ids.has(node.id) ||
        !validGoal(node.title) || node.title.length > 160 || !["pending", "active", "done"].includes(node.status)) return;
    ids.add(node.id);
    nodes.push({ id: node.id, status: node.status, title: node.title });
  }
  if (tree.activeId && !ids.has(tree.activeId)) return;
  return { activeId: tree.activeId, nodes };
}

export function validGoal(goal: unknown): goal is string {
  return typeof goal === "string" && !!goal.trim() && goal.length <= 1000 &&
    !/[\p{Cs}\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(goal);
}

export function validLimit(n: number) {
  // Older rooms retain their owner-selected finite budget until explicitly resumed.
  return n === 0 || (Number.isInteger(n) && n >= 5 && n <= 200);
}

// Only explicit owner decisions cross the bridge. No transcript, excerpts or
// previous goal may be attached to a simple resume, pause or stop.
export function validDiscussionRequest(input: DiscussionRequest) {
  if (typeof input.roomId !== "string" || !input.roomId || typeof input.clientId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.clientId) ||
      !Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 0) return false;
  if ("attachments" in input && input.decision !== "start") return false;
  switch (input.decision) {
    case "start": return validGoal(input.goal) && validLimit(input.turnLimit);
    case "continue": return (input.turnLimit === undefined || input.turnLimit === 0) && (input.goal === undefined || validGoal(input.goal));
    case "pause":
    case "stop": return !("goal" in input) && !("turnLimit" in input);
    default: return false;
  }
}

// Whitelist what enters the account's local room history. Treat a malformed
// snapshot as unavailable, never as an empty room ready to start again.
export function readDiscussion(value: ChatDiscussion | null | undefined): ChatDiscussion | undefined {
  if (!value || typeof value !== "object") return;
  const { id, version, status, goal, turns, limit, reason, phase, nextMemberId, highlights, updatedAt } = value;
  if (typeof id !== "string" || !id || id.length > 128 || !Number.isSafeInteger(version) || version < 0 ||
      !["running", "paused", "stopped", "completed"].includes(status) || !validGoal(goal) ||
      !validLimit(limit) || !Number.isSafeInteger(turns) || turns < 0 || (limit !== 0 && turns > limit) ||
      typeof updatedAt !== "string" || updatedAt.length >= 64 || !Number.isFinite(Date.parse(updatedAt))) return;
  // Excerpts are optional on recovery and never gate the owner's stop button.
  const excerpts = Array.isArray(highlights) ? highlights.slice(0, 20).filter(h =>
    h && typeof h.name === "string" && h.name && h.name.length <= 100 &&
    typeof h.text === "string" && h.text.trim() && h.text.length <= 180) : [];
  return {
    id, version, status, goal, turns, limit, updatedAt,
    ...(limit === 0 && { openEnded: true }),
    reason: reason && reasons.includes(reason) ? reason : undefined,
    goalTree: readGoalTree(value.goalTree),
    phase: status === "running" && phase && phases.includes(phase) ? phase : undefined,
    nextMemberId: status === "running" && typeof nextMemberId === "string" && nextMemberId.length <= 128 ? nextMemberId : undefined,
    highlights: excerpts.map(({ name, text }) => ({ name, text })),
  };
}
