// The one text rule for "is this org node a user-facing teammate or an internal system role" (orchestrator, PM Soul, curator, gates...).
// Shared by the renderer roster (renderer/lib/agent-visibility.ts, agent-roster.ts) and Main (electron/agents/legacy-structures.ts) so that
// "which firms are old multi-agent structures" gives the same answer on both sides.
export const SYSTEM_AGENT_RE =
  /(orchestrator|pm[\s-]?soul|memory[\s-]?curator|policy[\s-]?gate|eval[\s-]?qa|task[\s-]?bias|meta[\s-]?agent|app[\s-]?builder|marketplace[\s-]?packager|packager|governance)/i;

export function isUserFacingAgentText(name?: string | null, role?: string | null): boolean {
  return !SYSTEM_AGENT_RE.test(`${name ?? ""} ${role ?? ""}`);
}
