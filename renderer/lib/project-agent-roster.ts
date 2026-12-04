import { pickLocalized, type Locale } from "@/lib/i18n";
import { ipcErrorCode } from "@/lib/invocation-failure";
import {
  isUserFacingProjectAgent,
  projectPoolMemberKey,
} from "@shared/project-agent-pool";
import type {
  InstalledAgent,
  InstalledAgentExactBinding,
  InstalledFirm,
  ProjectAgentPoolMember,
} from "@/lib/types";

export type ProjectRosterSource = "local" | "cloud" | "hub";

// The pool key and the user-facing predicate are shared with the Mobile Bridge
// authority so both staffing surfaces accept exactly the same agents.
export { isUserFacingProjectAgent, projectPoolMemberKey };

/** Main rejects staffing changes with stable codes after Electron IPC wraps errors. */
export function projectAgentLimitMessage(error: unknown, ko: boolean): string | null {
  switch (ipcErrorCode(error)) {
    case "project-agent-sign-in-required":
      return ko ? "프로젝트에 에이전트나 팀을 추가하려면 로그인해 주세요." : "Sign in to add agents or teams to this project.";
    case "project-agent-entitlement-unavailable":
      return ko ? "요금제의 프로젝트 에이전트 한도를 확인할 수 없습니다. 연결을 확인하고 다시 시도해 주세요." : "Could not verify your plan's project agent limit. Check your connection and try again.";
    case "project-agent-limit-reached":
      return ko ? "현재 요금제의 프로젝트 에이전트·팀 한도를 초과했습니다. 일부를 제거하거나 요금제를 변경해 주세요." : "This exceeds your plan's project agent and team limit. Remove some members or change plans.";
    case "project-agent-safety-limit":
      return ko ? "프로젝트에는 에이전트와 팀을 합쳐 최대 32개까지 저장할 수 있습니다." : "A project can store at most 32 agents and teams in total.";
    default:
      return null;
  }
}

export function isUserFacingProjectPoolMember(
  member: ProjectAgentPoolMember,
  agents: InstalledAgent[],
): boolean {
  if (member.entityKind === "team") return true;
  if (!member.agentId) return true;
  const installed = agents.find((agent) => agent.id === member.agentId);
  // Preserve a deleted/unmounted saved agent so the project can explain and
  // repair it. Filter only identities we can prove are internal role cells.
  return !installed || isUserFacingProjectAgent(installed);
}

function bindingSource(binding: InstalledAgentExactBinding | null): ProjectRosterSource {
  if (binding?.source === "agent-cloud-restore") return "cloud";
  if (binding?.source === "hub-install") return "hub";
  return "local";
}

function installedSource(agent: InstalledAgent, binding: InstalledAgentExactBinding | null): ProjectRosterSource {
  const exactSource = bindingSource(binding);
  if (binding) return exactSource;
  if (agent.assetSource === "agent-cloud") return "cloud";
  if (agent.assetSource === "hub") return "hub";
  return "local";
}

/**
 * Pool members for installed assets, exported so the agents page's "attach to
 * project" buttons stage exactly what this roster stages. Those buttons used to
 * derive their own members behind their own copies of the Hub-pair gate, so an
 * asset could be selectable in one screen and refused in the other.
 */
export function installedAgentPoolMember(
  agent: InstalledAgent,
  binding: InstalledAgentExactBinding | null,
  locale: Locale,
): ProjectAgentPoolMember {
  return {
    entityKind: "agent",
    targetId: binding?.agentDefinitionId ?? agent.id,
    agentId: agent.id,
    firmId: null,
    controllerAgentId: null,
    source: installedSource(agent, binding),
    releaseId: binding?.agentReleaseId ?? null,
    nameSnapshot: pickLocalized(agent, locale).name,
  };
}

export function installedTeamPoolMember(
  agent: InstalledAgent,
  binding: InstalledAgentExactBinding | null,
  locale: Locale,
): ProjectAgentPoolMember {
  return {
    entityKind: "team",
    targetId: binding?.agentDefinitionId ?? agent.id,
    agentId: null,
    firmId: null,
    controllerAgentId: null,
    source: installedSource(agent, binding),
    releaseId: binding?.agentReleaseId ?? null,
    nameSnapshot: pickLocalized(agent, locale).name,
  };
}

export function firmPoolMember(
  firm: InstalledFirm,
  ceo: InstalledAgent,
  ceoBinding: InstalledAgentExactBinding | null,
  locale: Locale,
): ProjectAgentPoolMember {
  return {
    entityKind: "team",
    targetId: firm.id,
    agentId: null,
    firmId: firm.id,
    controllerAgentId: ceo.id,
    source: installedSource(ceo, ceoBinding),
    // Never the controller's release: a team is keyed by the firm alone.
    releaseId: null,
    nameSnapshot: pickLocalized(firm, locale).name,
  };
}
