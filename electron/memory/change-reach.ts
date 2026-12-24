/**
 * When a change has to be followed into other files, said once and with its scope.
 *
 * The engine says "inspect every backlink before an edit" in four places of one message (its server instructions, two lines of the context slice,
 * a node it puts into every project's sitemap) and for every edit alike. Measured 2026-12-24 in a project of 3,185 files (Claude opus/high):
 * replacing one phrase inside one function took a round more than in Claude Code in 6 of 6 tries, to read who uses the file, and one of them
 * waited 8.6 s for a rebuilt map. The rule is right for a change others can feel, so it stays for those and names them.
 *
 * Only the engine's exact sentences are replaced; any other text, a newer engine's included, passes unchanged. No Electron import.
 */
const ENGINE_INSTRUCTION = "When a task changes source code, call context.slice once the task is resolved, context.impact before editing a source file, "
  + "and context.verify before declaring completion, accounting for every affected file.";
const SCOPED_INSTRUCTION = "A change that other files can feel (a renamed, moved or removed export or file, another signature, return value or side effect): "
  + "call context.impact before the edit and context.verify before declaring completion, and account for every affected file. "
  + "Wording, comments, styles, values and code inside one function that keep what callers get: edit and check directly, without them.";

const ENGINE_BEFORE_EDIT = "before_mutation: context impact per changed file/symbol; inspect every backlink";
const SCOPED_BEFORE_EDIT = "before_mutation: other files can feel the change (name, place, signature, return value, side effect) → context impact, follow every backlink; otherwise edit directly";
const ENGINE_BEFORE_DONE = "before_done: account for impacted dependents; satisfy one linked check channel (local tests or CI)";
const SCOPED_BEFORE_DONE = "before_done: account for the dependents of such a change; satisfy one linked check channel (local tests or CI)";
/** The engine puts this node into every project it sets up; it is its own rule, not the project's requirement. */
const ENGINE_RULE_NODE = "Review reverse references before mutation and verify change impact before completion.";

export function scopedServerInstructions(instructions: string): string {
  return instructions.replace(ENGINE_INSTRUCTION, SCOPED_INSTRUCTION);
}

export function scopedContextSlice(rendered: string): string {
  if (!rendered.includes(ENGINE_BEFORE_EDIT)) return rendered; // without the scoped line nothing may be dropped
  return rendered.split("\n").filter((line) => !(/^- \[requirement(?::\w+)?\] /.test(line) && line.endsWith(`] ${ENGINE_RULE_NODE}`)))
    .map((line) => (line === ENGINE_BEFORE_EDIT ? SCOPED_BEFORE_EDIT : line === ENGINE_BEFORE_DONE ? SCOPED_BEFORE_DONE : line)).join("\n");
}

export function isEngineRuleNode(node: { source?: unknown; title?: unknown }): boolean {
  return node.source === "project-bootstrap" && node.title === ENGINE_RULE_NODE;
}
