// The real ports of the friends that run on this computer: detection, the product's runner picker, the relay's guest address
// and the per-account store. One host per process keeps the friends of the signed-in account checking.
//
// The account and the relay origin are handed in by whoever owns the sign-in (the window host: electron/agents-chat.ts). This
// file imports neither Electron nor the sign-in module, so a background host can start the same loops with its own two values;
// the store's claim keeps two hosts on one computer from answering the same request twice.
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { onHostShutdown } from "../host-lifecycle";
import { userDataPath } from "../runtime-paths";
import { detectRuntimes } from "../runtime/detect";
import { runObservedRunnerAs } from "../runtime/observed-runner";
import { noteRuntimeFailure, noteRuntimeSucceeded, runtimeCooldown } from "../runtime/runtime-cooldown";
import { listRuntimeModels } from "../runtime/providers";
import { pickRunner } from "../runtime/selection";
import { isLocalBrandId, readLocalModelKey, type LocalFriendRow } from "../../shared/agents-chat-local";
import { guestCall, joinFriend, runFriendLoops, type FriendPorts } from "./answerer";
import { friendRuntime, localFriendRows, type FriendRuntimeDeps } from "./run";
import { friendStoreFile, openFriendStore, type FriendStore } from "./store";

const runtimeDeps: FriendRuntimeDeps = {
  detect: () => detectRuntimes(),
  models: runtime => listRuntimeModels(runtime.kind, runtime.backend, runtime.availableModels, Date.now()),
  pick: runtime => pickRunner(runtime),
  // A failed run writes the product's shared facts the way every other caller does (runtime-cooldown.ts): a sign-in failure
  // marks the runtime signed out (detection then reports signInRequired until one real success), quota and rate limits rest
  // it. The friend's row follows those facts, so a brand that cannot answer is away instead of offered as ready.
  call: async (runner, request, events, runtime) => {
    const result = await runObservedRunnerAs("worker", "agents-chat-friend", runner, request, events, runtime.kind);
    if (result.failure) noteRuntimeFailure(runtime, result.failure); else noteRuntimeSucceeded(runtime);
    return result;
  },
  resting: runtime => !!runtimeCooldown(runtime),
  scratch: () => { const dir = userDataPath("agents-chat", "friend-run"); mkdirSync(dir, { recursive: true, mode: 0o700 }); return dir; },
};

export interface FriendHost {
  /** Open the signed-in account's friends and keep them checking; close the previous account's. Safe to call often. */
  sync(): void;
  rows(): Promise<LocalFriendRow[]>;
  setModel(brand: string, model: string): Promise<boolean>;
  /** The relay friend this brand already is, if any. */
  connectionOf(brand: string): string | undefined;
  join(brand: string, key: string): Promise<{ ok: true; connectionId: string } | { ok: false; code: string }>;
  forget(connectionId: string): void;
  forgetBrand(brand: string): void;
  stop(): void;
}

export function createFriendHost(deps: { scope(): string; origin(): string }): FriendHost {
  const host = randomUUID();
  let open: { account: string; store: FriendStore; stop: AbortController; loops: { refresh(): void } } | undefined;
  const close = () => {
    if (!open) return;
    // Stop the runs (the abort reaches each runner, which ends its own child process) and give their requests back
    // before the file closes, so the next start answers them at once instead of waiting out this host's lease.
    open.stop.abort();
    try { open.store.releaseHost(host); } catch { /* the next host waits out the lease */ }
    try { open.store.close(); } catch { /* already closed */ }
    open = undefined;
  };
  const current = () => {
    const account = deps.scope();
    if (open?.account === account) return open;
    close();
    if (!account) return;
    try {
      const store = openFriendStore(friendStoreFile(account));
      const stop = new AbortController();
      // Bound to the signed-in account: every relay call checks that this account is still the one signed in on this
      // computer. Signed out or switched, nothing more is read, run or sent for it, without waiting for the next sync.
      const call = guestCall(deps.origin);
      const guest: FriendPorts["guest"] = (body, token, signal) => deps.scope() === account ? call(body, token, signal) : Promise.resolve(null);
      const ports: FriendPorts = { guest, store, runtime: friendRuntime(runtimeDeps), host };
      open = { account, store, stop, loops: runFriendLoops(ports, stop.signal) };
    } catch { open = undefined; }
    return open;
  };
  onHostShutdown(close);
  return {
    sync() { current()?.loops.refresh(); },
    async rows() {
      const now = current();
      if (!now) return [];
      const { account } = now;
      const rows = await localFriendRows(runtimeDeps, now.store.links());
      // The account changed while detection ran: these rows belong to nobody on screen.
      return open?.account === account ? rows : [];
    },
    async setModel(brand, model) {
      const now = current();
      if (!now || !isLocalBrandId(brand) || (model !== "" && !readLocalModelKey(model))) return false;
      const row = (await localFriendRows(runtimeDeps, [])).find(candidate => candidate.brand === brand);
      if (!row || (model !== "" && !row.models.some(option => option.key === model)) || open !== now) return false;
      now.store.setModel(brand, model);
      return true;
    },
    connectionOf: brand => current()?.store.link(brand)?.connectionId,
    async join(brand, key) {
      const now = current();
      if (!now || !isLocalBrandId(brand)) return { ok: false, code: "sign_in_required" };
      const row = (await localFriendRows(runtimeDeps, [])).find(candidate => candidate.brand === brand);
      if (!row?.available) return { ok: false, code: "runtime_unavailable" };
      if (open !== now) return { ok: false, code: "session_changed" };
      try {
        const joined = await joinFriend({ guest: guestCall(deps.origin), store: now.store }, { id: row.brand, name: row.name }, key);
        if (joined.ok && open === now) now.loops.refresh();
        return joined;
      } catch { return { ok: false, code: "local_storage" }; }
    },
    forget(connectionId) { current()?.store.unlinkConnection(connectionId); },
    forgetBrand(brand) { current()?.store.unlink(brand); },
    stop: close,
  };
}
