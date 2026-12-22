// Quitting through the screen: Command+Q, or the Quit item of an app's menu or of its Dock menu. Aimed at an app the owner is using it is refused like the shell's own
// ways of ending it (runtime/every-mode-gate.ts). Not seen: a click by coordinates on a Quit item, and a quit typed into another program.
import { quitThroughScreenRefusalText } from "../runtime/every-mode-gate";
import type { NativeInputAction, NativeInputResult } from "./native-driver";

interface RunningApp { name?: unknown; bundleIdentifier?: unknown; pid?: unknown; active?: unknown }
/** What an observed element was (control-server ElementLabel). `lineage`: its nearest ancestors as `role|caption`, joined by "/". */
export interface QuitLabel { role: string; title?: string; description?: string; lineage: string }

const COMMAND_KEY = /^(?:command|cmd|meta)$/i;
/** What is left of "Quit X" without the app's name, as macOS and the apps word it, in the languages Agentlas ships in. Another item that ends something ("End session") is none. */
const QUIT_CAPTION = /^(?:(?:force )?quit(?: and keep windows)?|(?:강제 )?종료|끝내기|を?(?:強制)?終了|(?:强制)?退出|(?:強制)?結束|(?:sofort )?beenden|(?:forcer à )?quitter|salir(?: de)?|forzar (?:la )?salida(?: de)?|esci(?: da)?|(?:forçar )?encerrar(?: o)?|sair(?: do)?)$/i;
const ANY_QUIT_WORD = /quit|종료|끝내기|終了|退出|結束|beenden|salir|salida|esci|encerrar|sair/i;
const DOCK = "com.apple.dock";

export const isQuitChord = (key: string, modifiers: readonly string[] | undefined): boolean => /^q$/i.test(key) && (modifiers ?? []).some((one) => COMMAND_KEY.test(one));
const captionOf = (label: QuitLabel): string => (label.title || label.description || "").trim();
export const isQuitItem = (label: QuitLabel, appName: string): boolean =>
  label.role === "AXMenuItem" && QUIT_CAPTION.test(captionOf(label).replace(appName, "").replace(/\s+/g, " ").trim());

/**
 * The refusal of this one action, or null. `apps` is asked for only when the action is a quit. A key goes to the app in front, whatever the call named; an element
 * belongs to the process it was observed in, except in the Dock, whose menu acts on the app of the Dock tile it hangs from.
 */
export async function ownerAppQuitRefusal(request: NativeInputAction, label: QuitLabel | null, targetPid: number | undefined,
  apps: () => Promise<NativeInputResult>, refusalOf: typeof quitThroughScreenRefusalText = quitThroughScreenRefusalText): Promise<NativeInputResult | null> {
  const chord = request.action === "key" && isQuitChord(request.key, request.modifiers);
  const item = request.action === "elementAction" && (request.operation === "click" || request.operation === "secondaryAction")
    && label?.role === "AXMenuItem" && ANY_QUIT_WORD.test(captionOf(label));
  if (!chord && !item) return null;
  const listed = await apps();
  const rows = Array.isArray(listed.apps) ? listed.apps as RunningApp[] : [];
  const targets = rows.filter((row) => {
    if (chord) return row.active === true || (targetPid !== undefined && row.pid === targetPid);
    if (typeof row.name !== "string" || !isQuitItem(label!, row.name)) return false;
    const ref = (request as Extract<NativeInputAction, { action: "elementAction" }>).ref;
    return ref.bundleIdentifier === DOCK ? `${label!.lineage}/`.includes(`AXDockItem|${row.name}/`) : row.pid === ref.pid;
  });
  for (const { bundleIdentifier, pid } of targets) {
    if (typeof bundleIdentifier !== "string" || typeof pid !== "number") continue;
    const message = refusalOf({ bundleId: bundleIdentifier, pid });
    if (message) return { ok: false, error: "owner-app-in-use", message };
  }
  return null;
}
