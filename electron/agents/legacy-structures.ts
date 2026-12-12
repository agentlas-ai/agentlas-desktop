// Pre-2.0 multi-agent structures: legacy firms (table `firms` with an org chart) and legacy team packages
// (installed_agents.entity_kind = 'team' whose members carry parent_team_id). Agentlas 2.0 cannot run them: the pickers drop kind "team",
// and its multi-agent concept is a group Agent Chat room (chats:createAgentChat, first member = lead).
//
// The owner decides per structure: "convert to 2.0" or "delete". Closing the popup is "decide later".
//   agents:legacyStructures                        -> the structures nobody decided yet
//   agents:convertLegacyStructure(id, type)        -> members become normal agents, the container leaves the list, one group room (no model call)
//   agents:deleteLegacyStructure(id, type)         -> the existing removal paths (members, memory, folder rule), members included
//
// Conversion rule (deterministic, one transaction, machine-readable error codes):
//   members   = the structure's user-facing member agents that exist, never built-in, never the container itself.
//               firm: org chart node agents (a normal CEO first = the lead); team: agents with parent_team_id = the team id.
//   each member -> visibility 'visible', parent_team_id NULL; a display name that collides with another visible agent becomes
//               "<structure name> · <member name>" (local display name only; the package name is never rewritten).
//   container -> firm: only the firm record goes (members and every folder stay); team-kind agent: visibility 'background'
//               (not listed, not pickable; memory and folder untouched; recoverRestoredTeamFirms skips hidden rows, so no firm comes back).
//   room      -> two or more members: one group Agent Chat room titled with the structure name, no project; one member: no room.
//   ledger    -> meta key below; a decided structure is never listed again.
import { getDb } from "../store/db";
import { desktopStoreTransaction, emitDesktopStoreChange } from "../store/change-bus";
import { getMeta, setMeta } from "../store/meta";
import { archivedAgentIds } from "../archive/auto-archive";
import { currentUiLocale } from "../ui-locale";
import { isUserFacingAgentText } from "../../shared/agent-user-facing";
import { isSpecialHiddenAgentSlug } from "../../shared/special-agents";

export type LegacyStructureType = "firm" | "team";

export interface LegacyStructure {
  id: string;
  type: LegacyStructureType;
  name: string;
  nameEn: string;
  memberCount: number;
  memberNames: string[];
}

export type LegacyStructureErrorCode =
  | "legacy_structure_invalid_request"
  | "legacy_structure_not_found"
  | "legacy_structure_already_decided"
  | "legacy_structure_convert_failed";

export class LegacyStructureError extends Error {
  readonly code: LegacyStructureErrorCode | string;
  /** The message is `<code>` or `<code>|<short detail>`: a caller across IPC reads the code before the bar and never parses the detail. */
  constructor(code: LegacyStructureErrorCode | string, cause?: unknown, detail?: string) {
    super(detail ? `${code}|${detail.replace(/\s+/g, " ").slice(0, 160)}` : code);
    this.name = "LegacyStructureError";
    this.code = code;
    if (cause !== undefined) (this as { cause?: unknown }).cause = cause;
  }
}

export interface LegacyConvertResult {
  id: string;
  type: LegacyStructureType;
  /** Agent ids that became normal agents, lead first. */
  memberIds: string[];
  /** Members whose display name was prefixed with the structure name. */
  renamedIds: string[];
  /** The group Agent Chat room, or null (fewer than two members). */
  chatId: string | null;
}

export interface LegacyDeleteResult {
  id: string;
  type: LegacyStructureType;
  removedAgentIds: string[];
  retainedAgentIds: string[];
  sourceMovedToTrash: boolean;
}

/** Test seams. Production uses the defaults. */
export interface LegacyConvertDeps {
  createRoom?: (input: { agentIds: string[]; title: string }) => { chat?: { id?: string } | null };
  /** Gives a freshly visible member the folder and character a 2.0 agent needs before it can sit in a room. Never throws. */
  registerMember?: (agentId: string) => void;
  now?: () => string;
  locale?: "ko" | "en";
}

const DECISIONS_KEY = "legacy-structures.decisions.v1";

interface Decision { type: LegacyStructureType; outcome: "converted" | "deleted"; at: string; memberIds?: string[]; chatId?: string | null }

function readDecisions(): Record<string, Decision> {
  try {
    const parsed = JSON.parse(getMeta(DECISIONS_KEY) ?? "{}") as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, Decision> : {};
  } catch { return {}; }
}
const keyOf = (type: LegacyStructureType, id: string): string => `${type}:${id}`;

interface AgentRow {
  id: string; slug: string; name: string; name_en: string; local_display_name: string | null;
  entity_kind: string | null; visibility: string; builtin: number; parent_team_id: string | null;
}
interface FirmRec { id: string; name: string; nameEn: string; ceoAgentId: string; nodes: Array<{ agentId: string; role: string }> }

function readAgents(): Map<string, AgentRow> {
  const rows = getDb().prepare(
    "SELECT id, slug, name, name_en, local_display_name, entity_kind, visibility, builtin, parent_team_id FROM installed_agents",
  ).all() as AgentRow[];
  return new Map(rows.map((row) => [row.id, row]));
}

function readFirms(): FirmRec[] {
  const rows = getDb().prepare("SELECT id, name, name_en, ceo_agent_id, org_chart_json FROM firms ORDER BY installed_at DESC")
    .all() as Array<{ id: string; name: string; name_en: string; ceo_agent_id: string; org_chart_json: string }>;
  const firms: FirmRec[] = [];
  for (const row of rows) {
    try {
      const chart = JSON.parse(row.org_chart_json) as Array<{ agentId?: unknown; role?: unknown }>;
      if (!Array.isArray(chart)) continue;
      firms.push({
        id: row.id, name: row.name, nameEn: row.name_en || row.name, ceoAgentId: row.ceo_agent_id,
        nodes: chart.filter((node) => typeof node?.agentId === "string").map((node) => ({ agentId: node.agentId as string, role: typeof node.role === "string" ? node.role : "" })),
      });
    } catch { /* A malformed firm row is not a structure we can reason about; the normal firm read path reports it. */ }
  }
  return firms;
}

/** The names the roster used to see: only agents the owner's list could show (visible, not a team member, not a special agent, not archived). */
function listedAgentName(agent: AgentRow | undefined, archived: ReadonlySet<string>): string | undefined {
  if (!agent || archived.has(agent.id) || agent.visibility !== "visible" || agent.parent_team_id || isSpecialHiddenAgentSlug(agent.slug)) return undefined;
  return agent.name;
}

/** Same rule as buildAgentRoster (renderer/lib/agent-roster.ts): a firm with two or more user-facing nodes is a multi-agent firm. */
function isLegacyFirm(firm: FirmRec, agents: Map<string, AgentRow>, archived: ReadonlySet<string>): boolean {
  const userNodes = firm.nodes.filter((node) => isUserFacingAgentText(listedAgentName(agents.get(node.agentId), archived) ?? node.role, node.role));
  return userNodes.length > 1;
}

interface Plan { type: LegacyStructureType; id: string; name: string; nameEn: string; containerId: string | null; members: AgentRow[] }

function firmPlan(firm: FirmRec, agents: Map<string, AgentRow>): Plan {
  const container = agents.get(firm.ceoAgentId);
  const containerId = container && container.entity_kind === "team" ? container.id : null;
  const members: AgentRow[] = [];
  const seen = new Set<string>();
  const consider = (agentId: string, role: string) => {
    const agent = agents.get(agentId);
    if (!agent || seen.has(agent.id) || agent.builtin === 1 || agent.id === containerId) return;
    if (!isUserFacingAgentText(agent.name, role)) return;
    seen.add(agent.id);
    members.push(agent);
  };
  // A normal (kind agent) CEO is a member and leads; a team-kind CEO is the container.
  consider(firm.ceoAgentId, "CEO");
  for (const node of firm.nodes) consider(node.agentId, node.role);
  return { type: "firm", id: firm.id, name: firm.name, nameEn: firm.nameEn, containerId, members };
}

function teamPlan(team: AgentRow, agents: Map<string, AgentRow>): Plan {
  const members = [...agents.values()]
    .filter((agent) => agent.parent_team_id === team.id && agent.builtin !== 1 && agent.id !== team.id && isUserFacingAgentText(agent.name, ""))
    .sort((a, b) => a.slug.localeCompare(b.slug));
  return { type: "team", id: team.id, name: team.name, nameEn: team.name_en || team.name, containerId: team.id, members };
}

function legacyTeams(agents: Map<string, AgentRow>, firms: FirmRec[]): AgentRow[] {
  const firmCeos = new Set(firms.map((firm) => firm.ceoAgentId));
  const decided = readDecisions();
  return [...agents.values()].filter((agent) =>
    agent.entity_kind === "team" && agent.builtin !== 1 && agent.visibility === "visible" && !agent.parent_team_id
    && !firmCeos.has(agent.id) && !decided[keyOf("team", agent.id)]);
}

const uiLocale = (): "ko" | "en" => (currentUiLocale() === "ko" ? "ko" : "en");
const displayOf = (agent: AgentRow, locale: "ko" | "en"): string =>
  agent.local_display_name?.trim() || (locale === "en" ? agent.name_en || agent.name : agent.name) || agent.slug;

function summarize(plan: Plan, locale: "ko" | "en"): LegacyStructure {
  return { id: plan.id, type: plan.type, name: plan.name, nameEn: plan.nameEn, memberCount: plan.members.length, memberNames: plan.members.map((member) => displayOf(member, locale)) };
}

/** Structures nobody has decided about yet. Read-only. */
export function listLegacyStructures(locale: "ko" | "en" = uiLocale()): LegacyStructure[] {
  const agents = readAgents();
  const archived = archivedAgentIds();
  const decided = readDecisions();
  const firms = readFirms();
  const out: LegacyStructure[] = [];
  for (const firm of firms) {
    if (decided[keyOf("firm", firm.id)] || !isLegacyFirm(firm, agents, archived)) continue;
    out.push(summarize(firmPlan(firm, agents), locale));
  }
  for (const team of legacyTeams(agents, firms)) out.push(summarize(teamPlan(team, agents), locale));
  return out;
}

function planFor(type: LegacyStructureType, id: string): Plan {
  if ((type !== "firm" && type !== "team") || typeof id !== "string" || !id.trim() || id.length > 256) throw new LegacyStructureError("legacy_structure_invalid_request");
  const agents = readAgents();
  if (readDecisions()[keyOf(type, id)]) throw new LegacyStructureError("legacy_structure_already_decided");
  if (type === "firm") {
    const firm = readFirms().find((candidate) => candidate.id === id);
    if (!firm) throw new LegacyStructureError("legacy_structure_not_found");
    return firmPlan(firm, agents);
  }
  const team = agents.get(id);
  if (!team || team.entity_kind !== "team" || team.builtin === 1) throw new LegacyStructureError("legacy_structure_not_found");
  return teamPlan(team, agents);
}

function defaultRegisterMember(agentId: string): void {
  try {
    const { ensureAgentStubFolder } = require("./files") as typeof import("./files"); // eslint-disable-line @typescript-eslint/no-require-imports
    ensureAgentStubFolder(agentId);
  } catch { /* the room join below names the refusal */ }
  try {
    const { ensureRegistrationCharacter } = require("./registration-character") as typeof import("./registration-character"); // eslint-disable-line @typescript-eslint/no-require-imports
    ensureRegistrationCharacter(agentId);
  } catch { /* a character is a step of registering, not a condition of using */ }
}

function defaultCreateRoom(input: { agentIds: string[]; title: string }): { chat?: { id?: string } | null } {
  const { createAgentChatRoom } = require("../one/agent-chat") as typeof import("../one/agent-chat"); // eslint-disable-line @typescript-eslint/no-require-imports
  return createAgentChatRoom({ agentIds: input.agentIds, projectId: null, title: input.title });
}

const clip80 = (text: string): string => Array.from(text).slice(0, 80).join("");

/** Refactor: convert one legacy structure to the 2.0 shape. All-or-nothing; throws LegacyStructureError with a machine code. */
export function convertLegacyStructure(id: string, type: LegacyStructureType, deps: LegacyConvertDeps = {}): LegacyConvertResult {
  const db = getDb();
  const locale = deps.locale ?? uiLocale();
  const register = deps.registerMember ?? defaultRegisterMember;
  const createRoom = deps.createRoom ?? defaultCreateRoom;
  const at = (deps.now ?? (() => new Date().toISOString()))();
  try {
    return desktopStoreTransaction(db, (): LegacyConvertResult => {
      const plan = planFor(type, id);
      const structureName = (locale === "en" ? plan.nameEn : plan.name) || plan.name;
      const memberIds = plan.members.map((member) => member.id);
      const memberSet = new Set(memberIds);

      // 1. Members become ordinary visible agents. Collisions are judged against the other visible agents and the members already placed.
      const taken = new Set<string>();
      for (const agent of readAgents().values()) {
        if (agent.visibility === "visible" && !agent.parent_team_id && !memberSet.has(agent.id)) taken.add(displayOf(agent, locale).toLocaleLowerCase());
      }
      const renamedIds: string[] = [];
      const update = db.prepare("UPDATE installed_agents SET visibility = 'visible', parent_team_id = NULL WHERE id = ?");
      const rename = db.prepare("UPDATE installed_agents SET local_display_name = ? WHERE id = ?");
      for (const member of plan.members) {
        update.run(member.id);
        let shown = displayOf(member, locale);
        if (taken.has(shown.toLocaleLowerCase())) {
          const prefixed = clip80(`${structureName} · ${shown}`);
          rename.run(prefixed, member.id);
          renamedIds.push(member.id);
          shown = prefixed;
        }
        taken.add(shown.toLocaleLowerCase());
        emitDesktopStoreChange({ entity: "agent", id: member.id });
      }

      // 2. The container leaves the list. A firm record goes; a team-kind agent is only hidden (memory and folder stay).
      if (plan.type === "firm") {
        const { uninstallFirm } = require("../store/firms") as typeof import("../store/firms"); // eslint-disable-line @typescript-eslint/no-require-imports
        uninstallFirm(plan.id);
        if (plan.containerId) {
          db.prepare("UPDATE installed_agents SET visibility = 'background', parent_team_id = NULL WHERE id = ?").run(plan.containerId);
          emitDesktopStoreChange({ entity: "agent", id: plan.containerId });
        }
      } else {
        db.prepare("UPDATE installed_agents SET visibility = 'background' WHERE id = ?").run(plan.id);
        emitDesktopStoreChange({ entity: "agent", id: plan.id });
      }

      // 3. Two or more members: one group Agent Chat room, lead first, no project. A failure here rolls every step above back.
      let chatId: string | null = null;
      if (memberIds.length >= 2) {
        for (const memberId of memberIds) register(memberId);
        const receipt = createRoom({ agentIds: memberIds, title: structureName });
        chatId = receipt.chat?.id ?? null;
      }

      // 4. The decision is durable in the same transaction.
      const decisions = readDecisions();
      decisions[keyOf(plan.type, plan.id)] = { type: plan.type, outcome: "converted", at, memberIds, chatId };
      setMeta(DECISIONS_KEY, JSON.stringify(decisions));
      emitDesktopStoreChange({ entity: "firm", id: plan.id });
      return { id: plan.id, type: plan.type, memberIds, renamedIds, chatId };
    }).immediate();
  } catch (error) {
    if (error instanceof LegacyStructureError) throw error;
    const inner = error as { code?: unknown; message?: unknown };
    // A refusal that already carries its own machine code (for example a member that needs registering) keeps it.
    const code = typeof inner?.code === "string" && /^[a-z0-9_]+$/.test(inner.code) ? inner.code
      : typeof inner?.message === "string" && /^[a-z0-9_]+$/.test(inner.message) ? inner.message
      : "legacy_structure_convert_failed";
    const prose = typeof inner?.message === "string" && inner.message !== code ? inner.message : undefined;
    throw new LegacyStructureError(code, error, prose);
  }
}

/**
 * Delete: the same removal paths as the Agents page used (firms:uninstall with removeMembers + removeSource, team:uninstall), but driven by the
 * structure id in Main. The old page needed the CEO agent from team:list; an archived CEO is not in that list, so the click returned silently.
 */
export async function deleteLegacyStructure(id: string, type: LegacyStructureType): Promise<LegacyDeleteResult> {
  const plan = planFor(type, id);
  const agents = readAgents();
  const { captureAgentRemovalContext, finishAgentRemovals } = await import("../harness/settings-agent-ops");
  const { uninstallAgent } = await import("../mcp/registry");
  const { removeFirmFromRoster } = await import("../store/firms");

  // Every agent that belongs to the structure: the container, its members, and anything still pointing at it with parent_team_id.
  const ownedIds = new Set<string>();
  const firm = plan.type === "firm" ? readFirms().find((candidate) => candidate.id === plan.id) : undefined;
  if (firm) { ownedIds.add(firm.ceoAgentId); for (const node of firm.nodes) ownedIds.add(node.agentId); }
  if (plan.containerId) ownedIds.add(plan.containerId);
  for (const agent of agents.values()) if (agent.parent_team_id === plan.id) ownedIds.add(agent.id);
  const removable = [...ownedIds].filter((agentId) => { const agent = agents.get(agentId); return Boolean(agent) && agent!.builtin !== 1; });

  // Each one is read BEFORE its rows go, then goes through the same follow-up as a single agent (memory, checkpoints, model assignment, rooms, folder rule).
  const contexts: Array<NonNullable<Awaited<ReturnType<typeof captureAgentRemovalContext>>>> = [];
  for (const agentId of removable) { const ctx = await captureAgentRemovalContext(agentId); if (ctx) contexts.push(ctx); }
  const removed = new Set<string>();
  const retained: string[] = [];
  if (plan.type === "firm") {
    const result = removeFirmFromRoster(plan.id);
    result.removedAgentIds.forEach((agentId) => removed.add(agentId));
    result.retainedAgentIds.forEach((agentId) => retained.push(agentId));
  }
  // Members that hang on the structure only through parent_team_id (no org chart node), then the team container itself.
  const rest = removable.filter((agentId) => !removed.has(agentId) && !retained.includes(agentId))
    .sort((a, b) => Number(a === plan.containerId) - Number(b === plan.containerId)); // the container last
  for (const agentId of rest) {
    try { uninstallAgent(agentId); removed.add(agentId); } catch { retained.push(agentId); } // a member shared with another installed firm stays
  }
  const finished = await finishAgentRemovals(contexts.filter((ctx) => removed.has(ctx.id)), { removeSource: true });
  const decisions = readDecisions();
  decisions[keyOf(plan.type, plan.id)] = { type: plan.type, outcome: "deleted", at: new Date().toISOString() };
  setMeta(DECISIONS_KEY, JSON.stringify(decisions));
  emitDesktopStoreChange({ entity: "firm", id: plan.id });
  return {
    id: plan.id, type: plan.type, removedAgentIds: [...removed], retainedAgentIds: retained,
    sourceMovedToTrash: finished.length > 0 && finished.every((entry) => entry.sourceMovedToTrash),
  };
}
