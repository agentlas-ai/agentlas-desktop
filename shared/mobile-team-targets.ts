/**
 * A team called for one message from the paired phone ("@team" in a Work conversation): the same target the window's "@" menu sends
 * (renderer/lib/mention-orchestration-target.ts). The phone could name agents only. A Desktop that takes it says so in the host
 * capabilities; an older one refuses the whole message, so the phone offers no team there. One's conversations take agents only.
 */
export const MOBILE_TEAM_TARGETS_CAPABILITY = "turn-team-targets-v1";

/** The Rust wire table of the bridge knows agent targets alone and would refuse the frame (electron/mobile-bridge/rust-service.ts). */
export function isMobileTeamTargetFrame(frame: unknown): boolean {
  const targets = (frame as { params?: { taskForceTargets?: unknown } | null } | null)?.params?.taskForceTargets;
  return Array.isArray(targets) && targets.some((target) => (target as { entityKind?: unknown } | null)?.entityKind === "team");
}
