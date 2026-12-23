// Where a step added by a person goes, and which lines it gets. A step used to land unconnected at the far right: it never ran until someone drew a line to it.
import { COL_W, ROW_H } from "./graph-layout";
import { producedName } from "./graph-code-vars";

interface Step { id: string; type: string; position: { x: number; y: number }; config?: Record<string, unknown> | null }
interface Line { id: string; source: string; target: string; sourceHandle?: string | null }
export interface InsertedStep {
  position: { x: number; y: number };
  /** Steps that make room, with their new places. */
  moved: Map<string, { x: number; y: number }>;
  /** Lines that are replaced by `added`. */
  removed: string[];
  added: Array<{ source: string; target: string; sourceHandle?: string }>;
  /** The step it follows, whose result it can take in. */
  after: string | null;
}

const BRANCHES = new Set(["condition", "eval"]);
const SIDE_EXITS = new Set(["error", "timeout", "always"]);
const NO_EXIT = new Set(["output", "tool"]);

/** The step a new one follows: the chosen step, or the end of the longest way through the automation. */
export function stepToFollow<S extends Step>(steps: readonly S[], lines: readonly Line[], chosen: string | null, loopsBack: ReadonlySet<string>): S | null {
  const usable = steps.filter((step) => step.type !== "tool");
  const picked = usable.find((step) => step.id === chosen);
  if (picked) return picked;
  const known = new Set(usable.map((step) => step.id));
  const forward = lines.filter((line) => !loopsBack.has(line.id) && known.has(line.source) && known.has(line.target));
  const depth = new Map(usable.map((step) => [step.id, 0]));
  // Every pass settles at least one more step of a chain; the bound also ends on lines that go round.
  for (let pass = 0, changed = true; changed && pass < usable.length; pass += 1) {
    changed = false;
    for (const line of forward) if (depth.get(line.target)! < depth.get(line.source)! + 1) { depth.set(line.target, depth.get(line.source)! + 1); changed = true; }
  }
  const joined = new Set(forward.flatMap((line) => [line.source, line.target]));
  const ends = usable.filter((step) => !forward.some((line) => line.source === step.id) && (joined.has(step.id) || step.type === "trigger" || usable.length === 1));
  return [...(ends.length ? ends : usable)].sort((a, b) => depth.get(b.id)! - depth.get(a.id)! || b.position.y - a.position.y)[0] ?? null;
}

export function insertStep(steps: readonly Step[], lines: readonly Line[], step: { id: string; type: string }, chosen: string | null, loopsBack: ReadonlySet<string>): InsertedStep {
  const at = new Map(steps.map((item) => [item.id, item]));
  const free = (x: number, y: number): { x: number; y: number } => {
    let spot = { x, y };
    for (let turn = 0; turn < steps.length && steps.some((item) => Math.abs(item.position.x - spot.x) < COL_W - 40 && Math.abs(item.position.y - spot.y) < ROW_H - 30); turn += 1) spot = { x: spot.x + COL_W, y };
    return spot;
  };
  const alone = (position: { x: number; y: number }): InsertedStep => ({ position, moved: new Map(), removed: [], added: [], after: null });
  const forward = lines.filter((line) => !loopsBack.has(line.id));

  if (step.type === "trigger") {
    const first = steps.filter((item) => item.type !== "trigger" && item.type !== "tool" && !forward.some((line) => line.target === item.id)).sort((a, b) => a.position.y - b.position.y)[0];
    return first ? { ...alone(free(first.position.x, first.position.y - ROW_H)), added: [{ source: step.id, target: first.id }] } : alone(free(0, ROW_H));
  }
  if (step.type === "tool") {
    // A tool belongs to an AI task; it is drawn beside it.
    const picked = at.get(chosen ?? "");
    const host = picked?.type === "agent" ? picked : [...steps].filter((item) => item.type === "agent").sort((a, b) => b.position.y - a.position.y)[0];
    return host ? { ...alone(free(host.position.x + COL_W, host.position.y)), added: [{ source: host.id, target: step.id }], after: host.id } : alone(free(0, ROW_H));
  }

  let after = stepToFollow(steps, lines, chosen, loopsBack);
  if (!after) return alone(free(0, ROW_H));
  let passing: Line[];
  const inFront = NO_EXIT.has(after.type) && !NO_EXIT.has(step.type);
  if (NO_EXIT.has(after.type)) {
    // Nothing follows a step that sends the result out, so the new step goes in front of it.
    const into = forward.filter((line) => line.target === after!.id && !SIDE_EXITS.has(line.sourceHandle ?? ""));
    const before = at.get(into[0]?.source ?? "");
    if (!before) return alone(free(after.position.x + COL_W, after.position.y));
    passing = into.slice(0, 1);
    after = before;
  } else {
    passing = forward.filter((line) => line.source === after!.id && !SIDE_EXITS.has(line.sourceHandle ?? "") && at.get(line.target)?.type !== "tool");
  }
  let exit: string | undefined = passing[0]?.sourceHandle ?? undefined;
  if (BRANCHES.has(after.type)) {
    const used = (side: string): Line[] => passing.filter((line) => (line.sourceHandle === "false" ? "false" : "true") === side);
    // A check goes on where it passes. A branch first fills the way that leads nowhere yet.
    exit = inFront ? passing[0]!.sourceHandle ?? "true" : after.type === "condition" ? ["true", "false"].find((side) => used(side).length === 0) ?? "true" : "true";
    passing = used(exit);
  }
  if (NO_EXIT.has(step.type)) passing = [];

  const next = passing.map((line) => at.get(line.target)!).filter(Boolean);
  const reference = next[0] ?? null, cameFrom = at.get(forward.find((line) => line.target === after!.id)?.source ?? "");
  const [a, b] = reference ? [after, reference] : [cameFrom, after];
  const sideways = Boolean(a && b && b.position.x - a.position.x > COL_W / 2 && Math.abs(b.position.x - a.position.x) > Math.abs(b.position.y - a.position.y) && !BRANCHES.has(after.type));
  const step1 = sideways ? { x: COL_W, y: 0 } : { x: 0, y: ROW_H };
  const wanted = { x: after.position.x + step1.x, y: after.position.y + step1.y };
  const moved = new Map<string, { x: number; y: number }>();
  if (next.length) {
    if (!sideways && BRANCHES.has(after.type)) wanted.x = next[0]!.position.x;
    const later = new Set<string>(), queue = next.map((item) => item.id);
    for (let id = queue.pop(); id; id = queue.pop()) if (!later.has(id) && id !== after.id) { later.add(id); for (const line of forward) if (line.source === id) queue.push(line.target); }
    const near = next.some((item) => sideways ? item.position.x - after!.position.x < 2 * COL_W - 40 : item.position.y - after!.position.y < 2 * ROW_H - 30);
    if (near) for (const id of later) {
      const { x, y } = at.get(id)!.position;
      if (sideways ? x > after.position.x : y > after.position.y) moved.set(id, { x: x + step1.x, y: y + step1.y });
    }
    return { position: wanted, moved, removed: passing.map((line) => line.id), after: after.id,
      added: [{ source: after.id, target: step.id, ...(exit ? { sourceHandle: exit } : {}) }, ...passing.map((line) => ({ source: step.id, target: line.target, ...(BRANCHES.has(step.type) ? { sourceHandle: "true" } : {}) }))] };
  }
  return { ...alone(free(wanted.x, wanted.y)), after: after.id, added: [{ source: after.id, target: step.id, ...(exit ? { sourceHandle: exit } : {}) }] };
}

/** What a new step starts with: it takes in the result of the step before it, and its own result has a name later steps can pick. */
export function startingConfig(type: string, before: Step | null, steps: readonly Step[]): Record<string, unknown> {
  const made = before ? producedName({ type: before.type, config: before.config }) : null;
  const names = new Set(steps.map((item) => producedName({ type: item.type, config: item.config })).filter(Boolean));
  let own = "result";
  for (let n = 2; names.has(own); n += 1) own = `result${n}`;
  const takes = made ? { [type === "condition" ? "var" : type === "transform" ? "from" : type === "eval" ? "subject" : "consumes"]: made } : {};
  if (type === "condition") return { ...takes, op: "truthy" };
  if (type === "transform") return { ...takes, to: own };
  if (type === "output") return made ? { text: `{{${made}}}` } : {};
  if (type === "agent" || type === "action" || type === "code" || type === "subgraph") return { ...(type === "subgraph" ? (made ? { input: `{{${made}}}` } : {}) : takes), produces: own };
  return type === "eval" ? takes : {};
}
