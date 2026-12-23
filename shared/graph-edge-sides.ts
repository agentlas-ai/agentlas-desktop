// Which sides of two cards a connection is drawn between. Drawing only: the stored graph keeps its own handles.

/** A step card is this wide and at least this high (nodes/nodeShared.tsx). */
export const CARD_W = 216;
const CARD_H = 56;

interface Placed { id: string; type?: string; position: { x: number; y: number } }
interface Drawn { id: string; source: string; target: string; sourceHandle?: string | null; targetHandle?: string | null }

/**
 * A line is drawn only from an exit its card has. "On failure" lines and lines named after a value have none, and were not drawn at all:
 * two joined steps looked unconnected.
 */
function exitOnCard(handle: string | null | undefined, type: string | undefined): string | null | undefined {
  if (!type) return handle;
  if (type === "condition" || type === "eval") return handle === "true" || handle === "false" ? handle : handle === "error" || handle === "timeout" ? "false" : "true";
  return /^out-[tblr]$/.test(handle ?? "") ? handle : "out-b";
}

/**
 * Connections are kept bottom to top, which is right for steps under each other. Steps beside each other got a line that left at the bottom, went
 * round and came in from above; those now meet at the sides that face each other. A side a person chose, a branch and a loop back are left alone.
 */
export function withFacingSides<E extends Drawn>(nodes: readonly Placed[], edges: readonly E[], loopsBack: ReadonlySet<string>): E[] {
  const at = new Map(nodes.map((node) => [node.id, node.position]));
  const types = new Map(nodes.map((node) => [node.id, node.type]));
  return edges.map((stored) => {
    const exit = exitOnCard(stored.sourceHandle, types.get(stored.source));
    const edge = exit === stored.sourceHandle ? stored : { ...stored, sourceHandle: exit };
    const from = at.get(edge.source), to = at.get(edge.target);
    if (!from || !to || edge.sourceHandle !== "out-b" || edge.targetHandle !== "in-t" || loopsBack.has(edge.id)) return edge;
    const dx = to.x - from.x, dy = to.y - from.y;
    if (Math.abs(dx) > CARD_W && Math.abs(dx) > Math.abs(dy)) {
      return dx > 0 ? { ...edge, sourceHandle: "out-r", targetHandle: "in-l" } : { ...edge, sourceHandle: "out-l", targetHandle: "in-r" };
    }
    return dy < -CARD_H ? { ...edge, sourceHandle: "out-t", targetHandle: "in-b" } : edge;
  });
}
