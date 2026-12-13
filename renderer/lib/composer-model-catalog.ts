import { useEffect, useState } from "react";
import type { AgentlasIpc, RuntimeStatus } from "@shared/types";
import type { OneComposerModelOption } from "@/components/one/OneComposerControls";
import { ipc } from "./ipc";
import { llmLogoSrc } from "./llm-logo";

const providers: Partial<Record<RuntimeStatus["kind"], string>> = {
  "claude-code": "Claude", codex: "Codex", antigravity: "Antigravity",
  grok: "Grok", kimi: "Kimi",
};

// Each provider owns its rows. A slow or failed lookup cannot hide a working
// provider. Keep inventory order even when lookups complete in reverse order.
export function loadComposerModels(
  inventory: RuntimeStatus[],
  list: AgentlasIpc["runtime"]["listModels"],
  publish: (models: OneComposerModelOption[]) => void,
) {
  let active = true;
  const groups: OneComposerModelOption[][] = [];
  inventory.forEach(async (runtime, index) => {
    const { kind, backend, availableModels } = runtime;
    try {
      const listed = await list({ kind, backend, availableModels });
      if (!active || !listed.length) return;
      const provider = providers[kind] ?? runtime.label ?? (backend || kind);
      groups[index] = listed.map(model => ({
        ...model, runtime, tag: model.tag ?? provider,
        logo: llmLogoSrc({ model: model.id, backend, kind }),
      }));
    } catch {
      // This provider has no confirmed choices in this inventory.
      return;
    }
    publish(groups.flat());
  });
  return () => { active = false; };
}

const emptyModels: OneComposerModelOption[] = [];

export function useComposerModels(inventory: RuntimeStatus[]) {
  const [catalog, setCatalog] = useState<{
    inventory: RuntimeStatus[];
    models: OneComposerModelOption[];
  } | null>(null);
  useEffect(() => {
    const api = ipc();
    if (!api?.runtime?.listModels || !inventory.length) return;
    return loadComposerModels(inventory, query => api.runtime.listModels(query),
      models => setCatalog({ inventory, models }));
  }, [inventory]);
  // Invalidate old rows during render, before the next effect can run.
  return catalog?.inventory === inventory ? catalog.models : emptyModels;
}
