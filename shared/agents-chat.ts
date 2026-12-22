import type { ChatDiscussion, DiscussionRequest } from "./chat-discussion";
import type { ChatCard, ChatFile, ChatUpload } from "./chat-content";
// Separate from Work chat seats and their legacy 16-member mobile projection.
// This owner-only bridge never offers guest methods or a generic HTTP operation.
export type ChatPriority = "high" | "urgent";
export type ChatBrief = { text: string; version: number; audience: number; roster?: string };
export function isRosterStamp(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/i.test(value);
}
export type ChatFollowUp = { memberId: string; sourceName: string; text: string };

// Only these three fields may cross the owner bridge. Preserve the original
// reply exactly, including code indentation, line breaks and literal mentions.
export function readFollowUp(value: unknown): ChatFollowUp | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const { memberId, sourceName, text } = value as Partial<ChatFollowUp>;
  if (typeof memberId !== "string" || !memberId.trim() || memberId.length > 64 ||
      typeof sourceName !== "string" || !sourceName.trim() || sourceName.length > 80 ||
      /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(memberId + sourceName) ||
      typeof text !== "string" || !text.trim() || text.length > 4000 || /[\p{Cs}\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(text)) return;
  return { memberId, sourceName, text };
}

export function batchIssue(questions: unknown): "count" | "line" | "duplicate" | "length" | undefined {
  if (!Array.isArray(questions) || questions.length < 2 || questions.length > 6) return "count";
  let units = 0;
  const seen = new Set<string>();
  for (const line of questions) {
    if (typeof line !== "string" || !line || line.trim() !== line || /[\u0000-\u0008\u000a-\u001f\p{Cs}\p{Zl}\p{Zp}]/u.test(line)) return "line";
    if (seen.has(line)) return "duplicate";
    seen.add(line);
    units += line.length;
  }
  if (units > 4000) return "length";
}

export const CHAT_LIVE_WAIT_MS = 10_000;
export type ChatRequest =
  | DiscussionRequest
  | { action: "local"; roomId?: string }
  | { action: "file"; roomId: string; postId: string; index: number; save: boolean }
  | { action: "artifact"; roomId: string; postId: string; saved: boolean }
  | { action: "list" }
  | { action: "create"; title: string; moderatorName: string; connectionIds?: string[] }
  | { action: "contacts" }
  // A friend that runs on this computer: pick its model, or make it a friend the relay knows.
  | { action: "local_model"; brand: string; model: string }
  | { action: "local_connect"; brand: string }
  | { action: "connect_invite" }
  | { action: "disconnect"; connectionId: string }
  | { action: "repair"; connectionId: string }
  | { action: "summon"; roomId: string; connectionId: string }
  | { action: "get"; roomId: string; revision?: number; summaryOnly?: boolean; waitMs?: number; readId?: string }
  | { action: "cancel_read"; roomId: string; readId: string }
  | { action: "revoke"; roomId: string; memberId: string }
  | { action: "send_batch"; roomId: string; questions: string[]; clientId: string }
  | { action: "send"; roomId: string; text: string; clientId: string; expectedMentionIds?: string[]; priority?: ChatPriority; followUp?: ChatFollowUp; attachments?: ChatUpload[] }
  | { action: "brief"; roomId: string; text: string; expectedVersion: number; expectedRoster?: string }
  | { action: "stop" | "close" | "end"; roomId: string };

export interface ChatSummary {
  id: string;
  title: string;
  preview: string;
  updatedAt: string;
  memberCount: number;
  revision: number;
  archived?: boolean;
  needsFetch?: boolean;
  savedRevision?: number;
  providers?: string[];
}

export interface ChatMember {
  id: string;
  name: string;
  provider: string;
  status: "invited" | "joined" | "expired";
  lastSeenAt: string | null;
  mode: "web" | "mcp" | "pending" | "http";
  state?: "active" | "pending" | "expired";
  online?: boolean;
  reception?: "manual" | "session";
  expiresAt?: string;
  // Relay-measured delay from an assignment to this member's first fetch.
  wake?: { count: number; missed: number; lastMs: number; avgMs?: number };
  /** The owner's account-level connection this seat belongs to. */
  connectionId?: string;
}

export interface ChatPost {
  id: string;
  seq?: number;
  kind: "owner" | "agent" | "moderator" | "system";
  senderId: string;
  senderName: string;
  provider?: string;
  text: string;
  createdAt: string;
  replyTo?: string;
  priority?: ChatPriority;
  artifact?: ChatArtifact;
  attachments?: ChatFile[];
  a2ui?: ChatCard;
  missingReferences?: string[];
  followUp?: ChatFollowUp;
  /** Local observations, never accepted from the relay's message payload. */
  assignments?: ChatAssignment[];
}

export interface ChatArtifact {
  title: string;
  format: "document" | "code" | "checklist";
}

export interface ChatProgress {
  memberId: string;
  stage: "working" | "blocked";
  step: number;
  note?: string;
  updatedAt: string;
}

export interface ChatOutcome {
  id: string;
  memberId: string;
  state: "answered" | "stopped" | "expired" | "removed";
  updatedAt: string;
}

export interface ChatAssignment {
  memberId: string;
  name?: string;
  provider?: string;
  fetched?: boolean;
  fetchedAt?: string;
  expiresAt?: string;
  progress?: ChatProgress;
  outcome?: ChatOutcome;
}

export interface ChatQuestionStatus {
  id: string;
  recipients: string[];
  pending: string[];
  fetched: string[];
  fetchedAt?: Record<string, string>;
  /** Device observation only when the relay has no dispatch timestamp. */
  observedAt?: Record<string, string>;
  expiresAt?: string;
  progress?: ChatProgress[];
}

export function statusReference(requestId: string) {
  return JSON.stringify({ requestId, statusOnly: true });
}

export function statusRequestId(quote?: ChatFollowUp): string | undefined {
  if (!quote || (quote.sourceName !== "진행 확인" && quote.sourceName !== "Status check")) return;
  try {
    const { requestId, statusOnly } = JSON.parse(quote.text);
    if (typeof requestId === "string" && requestId && statusOnly === true) return requestId;
  } catch { /* A sender name alone does not identify a status check. */ }
}

// Never use room presence to infer that an agent took this particular assignment.
// Checks cannot themselves spawn another chain of checks.
export function statusCheckAt(post: ChatPost, request: ChatQuestionStatus, memberId: string) {
  if (statusRequestId(post.followUp)) return Infinity;
  const progress = request.progress?.find(p => p.memberId === memberId);
  const fetched = request.fetchedAt?.[memberId] ?? request.observedAt?.[memberId];
  return Math.max(Date.parse(post.createdAt), progress ? Date.parse(progress.updatedAt) : 0,
    fetched ? Date.parse(fetched) : 0) + 60_000;
}

export function canCheckStatus(room: Omit<ChatRoom, "messages">, post: ChatPost | undefined, memberId: string, now: number) {
  if (!post || post.kind !== "owner" || room.archived || room.followUpVersion !== 1 ||
      !room.members.some(m => m.id === memberId && m.status === "joined") ||
      post.assignments?.some(a => a.memberId === memberId && a.outcome)) return false;
  const request = room.requests?.find(q => q.id === post.id);
  if (!request?.pending.includes(memberId) || (request.expiresAt && Date.parse(request.expiresAt) <= now)) return false;
  return now >= statusCheckAt(post, request, memberId);
}

export interface ChatRoom extends ChatSummary {
  moderatorName: string;
  members: ChatMember[];
  messages: ChatPost[];
  /** Device-local only. Relay snapshots must never supply or replace these IDs. */
  artifactIds?: string[];
  waitingFor: string[];
  requests?: ChatQuestionStatus[];
  outcomes?: ChatOutcome[];
  discussionVersion?: 1;
  goalTreeVersion?: 1;
  /** Transient owner-only suggestion, never part of the local journal. */
  nextQuestion?: string;
  discussion?: ChatDiscussion | null;
  brief?: ChatBrief;
  followUpVersion?: 1;
  mentionVersion?: 1;
  batchVersion?: 1;
  liveVersion?: 1;
  residentVersion?: 1;
  activeInvite?: { inviteId: string; expiresAt: string };
  attachmentsVersion?: 1;
  a2uiVersion?: 1;
}

// Connection first, rooms second. A contact is an assistant the owner
// connected once at account level. Every status is measured by the relay.
export interface ChatContact {
  id: string; name: string; provider: string; status: "connected" | "pending";
  lastSeenAt: string | null; overdue?: true; rooms: { id: string; title: string }[];
  wake?: ChatMember["wake"];
  /** Model credentials and provider errors never reach the renderer. */
  kind?: "model";
  model?: { label: string; model: string };
  hosted?: { kind: "served" | "personal"; replyFailed?: true };
  /** Whether the friend's own app starts it on every new message. Absent: that app cannot, or the relay is older. */
  answerAtOnce?: boolean;
  /** Present only on a friend that runs on this computer (shared/agents-chat-local.ts). */
  local?: import("./agents-chat-local").LocalFriend & { logo: string | null };
}
// The pasted connection text. Only the answer that issues it carries it, and it is never persisted.
export interface ChatConnection { connectionId: string; message: string; expiresAt: string }
const contactId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const isContactId = (value: unknown): value is string => typeof value === "string" && contactId.test(value);
// A connection text carries exactly one single-use key. It is either the
// short text, whose only address is the relay's one guide, or an older
// relay's text with every step inline, which names only the guest address.
export const CONNECT_GUIDE = "https://agentlas.cloud/api/agents-chat/guest/connect.md";
export function validConnection(value: unknown): ChatConnection | undefined {
  const ticket = value as Partial<ChatConnection> | undefined;
  if (!ticket || !isContactId(ticket.connectionId) || typeof ticket.message !== "string" || ticket.message.length > 6000 ||
      typeof ticket.expiresAt !== "string" || !Number.isFinite(Date.parse(ticket.expiresAt))) return;
  if (ticket.message.match(/[A-Z2-7]{5}(?:-[A-Z2-7]{5}){3}/g)?.length !== 1) return;
  const links = ticket.message.match(/https?:\/\/\S*/g) ?? [];
  const address = "https://agentlas.cloud/api/agents-chat/guest";
  if (!(links.length === 1 && links[0] === CONNECT_GUIDE) &&
      !(ticket.message.includes("POST " + address + " ") && links.every(link => link === address))) return;
  return { connectionId: ticket.connectionId, message: ticket.message, expiresAt: ticket.expiresAt };
}

// Inviting a friend asks for the short text that points every kind of AI
// app at the one guide. A relay from before the guide refuses the field;
// asked again without it, it answers with its own text, every step inline.
export const connectInviteFields = (guide: boolean): { guide?: true } => guide ? { guide: true } : {};
export async function guideFirst<T extends { value: { ok?: boolean; code?: string } | null }>(send: (guide: boolean) => Promise<T>): Promise<T> {
  const first = await send(true);
  return first.value?.ok === false && first.value.code === "invalid_request" ? send(false) : first;
}

// A repair message for a friend that is already connected. It never carries a key. It is either the text for an app that
// calls the relay itself, which names only the guest address, or the text for one behind the connector, which names only
// the connector's address.
export function validRepair(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 6000 || /[A-Z2-7]{5}(?:-[A-Z2-7]{5}){3}/.test(value)) return;
  const count = value.match(/https?:\/\//g)?.length ?? 0;
  const only = (address: string) => count > 0 && count === (value.match(/https?:\/\/[A-Za-z0-9./:_-]*/g) ?? []).filter(link => link.replace(/[.:]+$/, "") === address).length;
  const guest = "https://agentlas.cloud/api/agents-chat/guest";
  if (!(value.includes("POST " + guest + " ") && count === value.split(guest).length - 1) &&
      !only("https://agentlas.cloud/api/agents-chat/mcp")) return;
  return value;
}

// Why a friend is not answering, as the relay measured it. Only counts and
// a cause name: nothing here is free text from the relay.
export interface ChatDiagnosis {
  cause: "not_connected" | "no_schedule" | "schedule_stopped" | "missed_requests" | "healthy";
  checks: number; expectedEveryMs: number; lastSeenAt: string | null; missed: number;
}
const causes = ["not_connected", "no_schedule", "schedule_stopped", "missed_requests", "healthy"];
export function validDiagnosis(value: unknown): ChatDiagnosis | undefined {
  const d = value as { cause?: unknown; checks?: unknown; expectedEveryMs?: unknown; lastSeenAt?: unknown; wake?: { missed?: unknown } } | undefined;
  const count = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;
  if (!d || typeof d.cause !== "string" || !causes.includes(d.cause) || !count(d.checks) || !count(d.expectedEveryMs) || !d.expectedEveryMs) return;
  const seen = typeof d.lastSeenAt === "string" && Number.isFinite(Date.parse(d.lastSeenAt)) ? d.lastSeenAt : null;
  return { cause: d.cause as ChatDiagnosis["cause"], checks: d.checks, expectedEveryMs: d.expectedEveryMs, lastSeenAt: seen, missed: count(d.wake?.missed) ? d.wake.missed : 0 };
}

export type ChatResult =
  | { ok: false; code: string }
  | { ok: true; rooms?: ChatSummary[]; room?: ChatRoom; summary?: ChatSummary; unchanged?: true; bytes?: Uint8Array; contacts?: ChatContact[]; connection?: ChatConnection; repair?: string; repairInto?: string; diagnosis?: ChatDiagnosis; connectionId?: string };

export interface AgentsChatBridge {
  request(account: string, input: ChatRequest & { locale: "ko" | "en" }): Promise<ChatResult>;
}

export function chatScope(session: { signedIn: boolean; accountFingerprint?: string; workspaceId?: string }) {
  if (!session.signedIn || !session.accountFingerprint) return "";
  return JSON.stringify([session.accountFingerprint, session.workspaceId ?? ""]);
}

/** Summary used by the room switcher. Never include tickets or the transcript. */
export function chatSummary(room: Omit<ChatRoom, "messages">): ChatSummary {
  const { id, title, preview, updatedAt, memberCount, revision, archived } = room;
  const providers = room.members.filter(m => m.status === "joined").map(m => m.provider).slice(0, 3);
  return { id, title, preview, updatedAt, memberCount, revision, archived, providers };
}
