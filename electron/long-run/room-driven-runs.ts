/**
 * Goals a group room's own driver runs (one/room-goal.ts) are marked by one meta row `room-goal:<room chat id>`. The one-to-one Goal dispatchers - the startup replay
 * (startup-checkpoints.ts), the blocked-goal sweep, the chip's resume - start a turn on the Goal's root chat; a room chat never runs a turn, so they must not pick such a run
 * up: this predicate is added to each of their queries. `rootChatColumn` is the (qualified) column of the run's root chat in that query.
 */
export const ROOM_GOAL_META_PREFIX = "room-goal:";
/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.37). */
type roomDrivenRunSqlTsSig = (rootChatColumn?: string) => string;

// ---- Rust group `one` (AGENTLAS_RUST_ONE; agentlas-core crates/desktop-longrun). The TypeScript originals above keep the *Ts names. ----
import { rustRequired } from "../rust-core/gate";
import { longrunRust } from "../rust-core/one-call";
export function roomDrivenRunSql(...args: Parameters<roomDrivenRunSqlTsSig>): ReturnType<roomDrivenRunSqlTsSig> {
  return rustRequired("one", "longrun.room-driven-runs.roomDrivenRunSql", (core) => longrunRust<ReturnType<roomDrivenRunSqlTsSig>>(core, "room_sql", args[0] === undefined ? {} : { col: args[0] }));
}
