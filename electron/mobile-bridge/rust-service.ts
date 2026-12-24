// The Rust twins of the mobile bridge, at SERVICE granularity (crates/agentlas-core-node/src/bridge.rs, W0-3): one native call is one page, one push plan,
// one connector list or one received frame, never one tiny text. A request is ONE JSON text and the answer ONE JSON text, `{"r": value}` or
// `{"e": "Name: message"}` (the exception the original throws). Callers pick Rust or TypeScript through `rustCall("bridge", fn, ...)` (electron/rust-core/gate.ts),
// so off / shadow / on, the counters and the fall-back on a Rust error are the gate's.
import type { RustCore } from "../rust-core/loader";
import { rustCall } from "../rust-core/gate";
import { parseMobileBridgeRequest } from "../../shared/mobile-bridge";
import { isMobileCloudSignInMethod } from "../../shared/cloud-sign-in";
import { isMobileWorkspaceFrameOutsideRust } from "../../shared/mobile-workspace-v2";
import { isMobileQueuedMessageMethod } from "../../shared/mobile-queued-messages";
import { isMobileProjectEditMethod } from "../../shared/mobile-project-edit";
import { isMobileAutomationDescribeMethod } from "../../shared/mobile-automation-describe";
import { isMobileAutomationEditMethod } from "../../shared/mobile-automation-edit";
import { isMobileTurnFileMethod } from "../../shared/mobile-turn-files";
import { isMobileTeamTargetFrame } from "../../shared/mobile-team-targets";
import { isMobileStampedAnswerFrame } from "../../shared/mobile-answer-scope";
import { isMobileComposerMentionMethod } from "../../shared/mobile-composer-mentions";
import { isMobileComposingMethod } from "../../shared/mobile-composing";
import { isMobileAlwaysApprovalMethod } from "../../shared/mobile-always-approval";
import { isMobileConnectorSignInMethod } from "../../shared/mobile-connector-sign-in";
import { isMobileRuntimeSignInMethod } from "../../shared/mobile-runtime-sign-in";

type ServiceName = "bridgeHistoryPage" | "bridgePushPlan" | "bridgeGoalPush" | "bridgeLongOps" | "bridgeConnectors" | "bridgeServerFrame";

/** The answer of a service: the value, or the exception text of the original (`TypeError: ...`). */
export type ServiceAnswer = { r: unknown } | { e: string };

export function serviceCall(core: RustCore, service: ServiceName, request: unknown): ServiceAnswer {
  return JSON.parse(core[service](JSON.stringify(request))) as ServiceAnswer;
}

/** The value of a service that cannot fail on valid input; an exception answer is a Rust-side failure, so the gate falls back to TypeScript. */
export function serviceValue<T>(core: RustCore, service: ServiceName, request: unknown): T {
  const answer = serviceCall(core, service, request);
  if ("e" in answer) throw new Error(`bridge service ${service}: ${answer.e}`);
  return answer.r as T;
}

/** `Date#getTimezoneOffset()` as minutes EAST of UTC at `at`. */
export function utcOffsetMinutes(at: number): number {
  return -new Date(at).getTimezoneOffset() || 0;
}

/**
 * Rust models local time as one fixed offset (crates/desktop-bridge/src/push_pure.rs). True when `at` and the next 36 hours (the day a result can fall on)
 * share one offset, i.e. no daylight-saving change in between; otherwise the TypeScript path answers.
 */
export function localTimeIsFixedAround(at: number): boolean {
  const offset = new Date(at).getTimezoneOffset();
  return new Date(at + 36 * 3_600_000).getTimezoneOffset() === offset && new Date(at - 12 * 3_600_000).getTimezoneOffset() === offset;
}

/** Frames up to this size cross to Rust, which parses them on the calling thread (no worker hand-off: crates/agentlas-core-node bridge.rs FRAME_SYNC_UNITS is 2048, request wrapper included).
 *  A longer frame stays here: a hand-off would cost more than the parse (the 1 MiB attachment chunk most of all), and its validators are trivial. */
const RUST_FRAME_MAX_BYTES = 2000;

/**
 * One received frame, ONE Rust call (bridge service `bridgeServerFrame`): the wire layer's parse and validation of the request, answering the request or the
 * refusal frame, from the text as the socket delivered it. Same answer as `parseMobileBridgeRequest(decoded)` (server.ts message listener).
 */
export function parseRequestFrame(decoded: unknown, bytes: Buffer): ReturnType<typeof parseMobileBridgeRequest> {
  return rustCall<ReturnType<typeof parseMobileBridgeRequest>>("bridge", "serverFrameParse", () => parseMobileBridgeRequest(decoded),
    (core) => serviceValue<ReturnType<typeof parseMobileBridgeRequest>>(core, "bridgeServerFrame", { op: "parseText", text: bytes.toString("utf8") }),
    // cloudSignIn.* is parsed here only: the Rust wire table does not list those methods (they exist on the managed host alone), and its frames carry what a person types.
    // The morning brief's two operations likewise: the Rust table of workspace2 operations does not list them and would refuse the frame.
    // So do the queued-message methods (shared/mobile-queued-messages.ts) and the sign-in of an AI program or a connected app, whose frame may carry a one-time code,
    // and "always approve" of a chat (shared/mobile-always-approval.ts) and the files of an answer (shared/mobile-turn-files.ts), the "@" menu (shared/mobile-composer-mentions.ts), "someone is writing" (shared/mobile-composing.ts) and the drafts of an automation (shared/mobile-automation-describe.ts).
    // A message that calls a team (shared/mobile-team-targets.ts) too: its method is in the table, the team is not.
    // And an answer that carries the stamp of its card (shared/mobile-answer-scope.ts).
    { eligible: bytes.byteLength <= RUST_FRAME_MAX_BYTES && !isMobileCloudSignInMethod((decoded as { method?: unknown } | null)?.method) && !isMobileQueuedMessageMethod((decoded as { method?: unknown } | null)?.method) && !isMobileRuntimeSignInMethod((decoded as { method?: unknown } | null)?.method) && !isMobileConnectorSignInMethod((decoded as { method?: unknown } | null)?.method) && !isMobileAlwaysApprovalMethod((decoded as { method?: unknown } | null)?.method) && !isMobileComposerMentionMethod((decoded as { method?: unknown } | null)?.method) && !isMobileComposingMethod((decoded as { method?: unknown } | null)?.method) && !isMobileTurnFileMethod((decoded as { method?: unknown } | null)?.method) && !isMobileAutomationEditMethod((decoded as { method?: unknown } | null)?.method) && !isMobileAutomationDescribeMethod((decoded as { method?: unknown } | null)?.method) && !isMobileProjectEditMethod((decoded as { method?: unknown } | null)?.method) && !isMobileWorkspaceFrameOutsideRust(decoded) && !isMobileTeamTargetFrame(decoded) && !isMobileStampedAnswerFrame(decoded), sample: { always: 512, every: 8 }, equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) });
}

/** True when this machine's local time has no daylight-saving change in the year of `at` (one fixed offset), so a zone-less date text reads the same whatever its date. */
export function localTimeHasNoDst(at: number): boolean {
  const year = new Date(at).getFullYear();
  return new Date(year, 0, 1).getTimezoneOffset() === new Date(year, 6, 1).getTimezoneOffset();
}

/** A date text that names its own offset (`Z` or `+09:00`): its reading does not depend on the local zone. */
export const NAMES_ITS_OFFSET = /(?:z|[+-]\d\d(?::?\d\d)?)$/i;
