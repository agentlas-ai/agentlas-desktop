// Renderer side of the "old team structures" choice (Main: electron/agents/legacy-structures.ts).
// Two window events, no polling: the Agents page line asks the popup to open; the popup tells the screens it decided something.
export const LEGACY_STRUCTURES_OPEN_EVENT = "agentlas:legacy-structures-open";
export const LEGACY_STRUCTURES_CHANGED_EVENT = "agentlas:legacy-structures-changed";

export function requestLegacyStructuresPopup(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(LEGACY_STRUCTURES_OPEN_EVENT));
}

export function announceLegacyStructuresChanged(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(LEGACY_STRUCTURES_CHANGED_EVENT));
}

export function onLegacyStructuresOpen(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(LEGACY_STRUCTURES_OPEN_EVENT, listener);
  return () => window.removeEventListener(LEGACY_STRUCTURES_OPEN_EVENT, listener);
}

export function onLegacyStructuresChange(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(LEGACY_STRUCTURES_CHANGED_EVENT, listener);
  return () => window.removeEventListener(LEGACY_STRUCTURES_CHANGED_EVENT, listener);
}

/** The machine code of a failed Main call: Electron wraps the message ("Error invoking remote method ...: LegacyStructureError: <code>|<detail>"). */
export function legacyStructureFailureCode(failure: unknown): string {
  const text = failure instanceof Error ? failure.message : String(failure ?? "");
  const match = /([a-z][a-z0-9]*(?:_[a-z0-9]+)+)(?:\|[^\n]*)?\s*$/.exec(text);
  return match?.[1] ?? "legacy_structure_convert_failed";
}

/** A short plain reason for the owner, by code. The code itself stays in parentheses so a report can quote it. */
export function legacyStructureFailureReason(code: string, ko: boolean): string {
  const known: Record<string, [string, string]> = {
    legacy_structure_not_found: ["이미 정리됐거나 찾을 수 없어요", "It was already handled or cannot be found"],
    legacy_structure_already_decided: ["이미 정리됐어요", "It was already handled"],
    legacy_structure_invalid_request: ["요청을 읽을 수 없어요", "The request could not be read"],
    managed_one_team_unavailable: ["로그인이 필요해요", "Sign in first"],
    needs_registration: ["구성원이 아직 이 컴퓨터에 등록되지 않았어요", "A member is not registered on this computer yet"],
    no_folder: ["구성원의 폴더가 없어요", "A member has no folder"],
    legacy_structure_convert_failed: ["바꾸지 못했어요", "It could not be converted"],
  };
  const [koText, enText] = known[code] ?? ["처리하지 못했어요", "It could not be handled"];
  return `${ko ? koText : enText} (${code})`;
}
