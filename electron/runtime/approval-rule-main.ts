// The approval rule for Electron Main and the daemon: the same exports as ./approval-rule, with the pure classifiers answered through the Rust group
// `runtime` (crates/desktop-runtime). ./approval-rule itself stays import-free: the hook processes, shared/ and the renderer
// keep importing it directly and never load the addon.
import { rustCall, rustRequired } from "../rust-core/gate";
import { runtimeRust } from "../rust-core/runtime-call";
import * as rule from "./approval-rule";

export * from "./approval-rule";

export function approvalToolAnnotations(...args: Parameters<typeof rule.approvalToolAnnotations>): ReturnType<typeof rule.approvalToolAnnotations> {
  return rustRequired("runtime", "runtime.approval.annotations", (core) => runtimeRust(core, "approval.annotations", args));
}
export function approvalToolParts(...args: Parameters<typeof rule.approvalToolParts>): ReturnType<typeof rule.approvalToolParts> {
  return rustCall("runtime", "runtime.approval.parts", () => rule.approvalToolParts(...args), (core) => runtimeRust(core, "approval.parts", args));
}
export function approvalToolWords(...args: Parameters<typeof rule.approvalToolWords>): ReturnType<typeof rule.approvalToolWords> {
  return rustCall("runtime", "runtime.approval.words", () => rule.approvalToolWords(...args), (core) => runtimeRust(core, "approval.words", args));
}
export function classifyHostOperation(...args: Parameters<typeof rule.classifyHostOperation>): ReturnType<typeof rule.classifyHostOperation> {
  return rustCall("runtime", "runtime.approval.host_operation", () => rule.classifyHostOperation(...args), (core) => runtimeRust(core, "approval.host_operation", args));
}
export function classifyApprovalAction(...args: Parameters<typeof rule.classifyApprovalAction>): ReturnType<typeof rule.classifyApprovalAction> {
  return rustCall("runtime", "runtime.approval.classify", () => rule.classifyApprovalAction(...args), (core) => runtimeRust(core, "approval.classify", args));
}
export function shellCommandDeletes(...args: Parameters<typeof rule.shellCommandDeletes>): ReturnType<typeof rule.shellCommandDeletes> {
  return rustCall("runtime", "runtime.approval.deletes", () => rule.shellCommandDeletes(...args), (core) => runtimeRust(core, "approval.deletes", args));
}
/** The causes the shipped addon has a line for; it answers "next=undefined" for any other one, so TypeScript writes that line until the addon knows it. */
const RUST_REFUSAL_CAUSES: ReadonlySet<rule.ApprovalRefusalCause> = new Set(["owner_denied", "no_answer", "nobody_to_ask", "app_owns_schedules"]);
export function approvalRefusalResultText(...args: Parameters<typeof rule.approvalRefusalResultText>): ReturnType<typeof rule.approvalRefusalResultText> {
  return rustCall("runtime", "runtime.approval.refusal_text", () => rule.approvalRefusalResultText(...args), (core) => runtimeRust(core, "approval.refusal_text", args),
    { eligible: RUST_REFUSAL_CAUSES.has(args[0].cause) });
}
