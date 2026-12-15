import type {GoalWaitIntent} from "./wait-emitter";
import type {TimerWaitAuthority} from "./goal-deadline";
/** Existing host timer rule, shared by legacy Goal and canonical owner adapters.
 * This normalizes a request; it cannot create domain deadline authority. */
export function normalizeGoalWaitTimerTs(intent:GoalWaitIntent,authority:TimerWaitAuthority,now:number):GoalWaitIntent {
  if(intent.subject.kind!=="timer") return intent;
  if(!authority.ok) throw new Error(authority.reason);
  let due=Date.parse(intent.subject.notBefore);
  if(authority.deadlineAt && due>Date.parse(authority.deadlineAt)) due=Date.parse(authority.deadlineAt);
  if(Number.isFinite(due) && due<now+60_000) due=Math.min(now+60_000,authority.deadlineAt?Date.parse(authority.deadlineAt):Infinity);
  if(!Number.isFinite(due) || (authority.deadlineAt && due>Date.parse(authority.deadlineAt))
    || (intent.deadline && due>=Date.parse(intent.deadline))) throw new Error("goal_wait_timer_invalid");
  return {...intent,subject:{kind:"timer",notBefore:new Date(due).toISOString()}};
}

// ---- Rust group `one` (AGENTLAS_RUST_ONE; agentlas-core crates/desktop-longrun). The TypeScript originals above keep the *Ts names. ----
import { rustCall } from "../rust-core/gate";
import { longrunRust, localZoneIsFixed, localOffsetMinutesAt } from "../rust-core/one-call";
export function normalizeGoalWaitTimer(...args: Parameters<typeof normalizeGoalWaitTimerTs>): ReturnType<typeof normalizeGoalWaitTimerTs> {
  return rustCall("one", "longrun.normalize-timer.normalizeGoalWaitTimer", () => normalizeGoalWaitTimerTs(...args), (core) => longrunRust<ReturnType<typeof normalizeGoalWaitTimerTs>>(core, "normalize_timer", { intent: args[0], authority: args[1], now: args[2], $tz: localOffsetMinutesAt(Date.now()) }), { eligible: localZoneIsFixed() });
}
