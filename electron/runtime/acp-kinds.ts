/**
 * Which runtime kinds the generic ACP runner serves, kept free of imports so the effect-boundary modules can read it without loading
 * the ACP runner (acp.ts re-exports ACP_PREFERRED_KINDS; nothing else defines it).
 */

/** Runtimes whose only transport is the ACP runner (acp.ts ACP_AGENTS). */
export const ACP_PREFERRED_KINDS = new Set(["cursor", "grok", "kimi"]);

/**
 * The adapter-effect scope kind a runtime kind reports under. The ACP runner opens its effect scope as "acp" for every agent it
 * serves, so a cursor/grok/kimi turn is attested by an "acp" scope.
 */
export function adapterEffectScopeKind(kind: string): string {
  return ACP_PREFERRED_KINDS.has(kind) ? "acp" : kind;
}
