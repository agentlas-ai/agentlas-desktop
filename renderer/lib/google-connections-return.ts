import type { DesktopGoogleConnectionsSnapshot } from "@shared/desktop-google-connections";

/**
 * Google connections belong to the Agentlas account, so the phone can add or remove one while the Dashboard is open.
 * The page is told only about sign-ins this computer started; for the rest it asks again when the person comes back:
 * the window gets the focus, or the first touch after a quiet moment (a window that kept the focus while the phone was used).
 * No timer, and never two reads within `gapMs`: the account service counts reads, and an agent's turn uses the same allowance.
 */
export const GOOGLE_RETURN = Object.freeze({ gapMs: 15_000, quietMs: 20_000 });

type Target = Pick<Window, "addEventListener" | "removeEventListener">;

export function onReturnToGoogleConnections(target: Target, read: () => void, now: () => number = Date.now): () => void {
  let lastRead = now(); // the page itself reads when it opens
  let lastTouch = now();
  const again = () => {
    const at = now();
    lastTouch = at;
    if (at - lastRead < GOOGLE_RETURN.gapMs) return;
    lastRead = at;
    read();
  };
  const touched = () => {
    if (now() - lastTouch >= GOOGLE_RETURN.quietMs) again();
    else lastTouch = now();
  };
  const touches = ["pointermove", "pointerdown", "keydown"] as const;
  target.addEventListener("focus", again);
  for (const name of touches) target.addEventListener(name, touched, { passive: true });
  return () => {
    target.removeEventListener("focus", again);
    for (const name of touches) target.removeEventListener(name, touched);
  };
}

/** A look nobody asked for that got no answer leaves the rows as they were; what this computer itself is doing is always the new word. */
export function afterGoogleReturn(
  before: DesktopGoogleConnectionsSnapshot | null, now: DesktopGoogleConnectionsSnapshot,
): DesktopGoogleConnectionsSnapshot {
  return now.status === "unavailable" && before?.status === "ready" ? { ...before, pending: now.pending, notice: now.notice } : now;
}
