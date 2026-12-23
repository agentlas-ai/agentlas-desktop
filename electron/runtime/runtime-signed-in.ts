/** What a finished sign-in of an AI program makes out of date, wherever it was finished: the window's popup or the paired phone. */
import type { ConnectableRuntime } from "../../shared/runtime-connect";
import { emitDesktopStoreChange } from "../store/change-bus";
import { invalidateUsage } from "../usage";
import { forgetFailedAcpModelProbes } from "./acp";
import { clearDetectCache } from "./detect";
import { forgetRuntimeSignIn } from "./runtime-cooldown";

export function refreshRuntimeAfterLogin(kind: ConnectableRuntime): void {
  // A finished sign-in is live: an earlier signed-out observation is out of date.
  forgetRuntimeSignIn({ kind });
  forgetFailedAcpModelProbes();
  clearDetectCache();
  if (kind === "claude-code" || kind === "codex") invalidateUsage(kind);
  emitDesktopStoreChange({ entity: "runtime" });
}
