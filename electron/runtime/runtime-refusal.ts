/**
 * 런타임 거절 고지문 판별 — **표식이 없는 런타임을 위한 최후 수단, 이 저장소에서 이 파일 하나뿐.**
 *
 * 원칙(2026-08-06 실측 사고에서): 실패 판정은 런타임의 기계 표식(RunnerResult.failure)으로
 * 한다. 텍스트 모양을 보는 것은 표식을 아예 안 주는 케이스(실측: codex 한도 — 거절문이
 * agent_message로 오고 turn.completed, 표식 0)에서만 허용되고, 그 판별 로직은 여기 한 곳에만
 * 산다. 흩어지면 조율 불가능한 키워드 그물이 여러 벌 생긴다.
 *
 * 오탐 방어(이게 이 모듈의 존재 이유다):
 *  - 전체 출력이 짧을 때만(고지문은 한두 문장이다 — 긴 답 속의 "429" 언급은 산출물).
 *  - 구조(JSON·코드펜스·다문단)가 보이면 산출물로 간주.
 *  - 앵커된 고지 문구만 — 낱말 하나로 판정하지 않는다.
 *  - 판별 결과는 항상 source:"heuristic"으로 표기 — 화면은 단정 대신 완곡하게,
 *    원문은 저널에 보존.
 */
import type { RunnerFailureKind } from "./runner";
import { rustRequired } from "../rust-core/gate";
import { runtimeRust } from "../rust-core/runtime-call";

/** Who wrote the text: a CLI's own notice (quota / login wording is its vocabulary), or a model's reply (never that vocabulary). */
export type RefusalTextScope = "cli-notice" | "model-text";

/*
 * ── 승인 대기로 막힌 도구 호출 ────────────────────────────────────────────────
 *
 * 헤드리스 실행에는 승인할 사람이 붙어 있지 않다. 그래서 CLI는 승인이 필요한
 * 도구를 **거부된 것으로** 처리하고 tool_result에 그 사유를 적어 보낸다.
 * 실측(사용자 제보, Claude Code 2.1.x):
 *   "This Bash command contains multiple operations.
 *    The following part requires approval: npm run verify 2>&1"
 *   "Claude requested permissions to write to <…>, but you haven't granted it yet."
 * 세션 이벤트에는 `toolDenialKind: "user-rejected"` 로 남는다 — 사용자는 아무것도
 * 거절한 적이 없는데도. 그리고 화면에는 그 사실이 **전혀 표시되지 않았다.**
 *
 * 이건 실패가 아니라 **막힌 것**이라 별도로 센다. 실패로 세면 실행이 끝나 버리고,
 * 무시하면 사용자는 왜 아무 일도 안 일어났는지 알 수 없다.
 *
 * 여기 두는 이유는 이 파일의 존재 이유와 같다 — 문구로 판정하는 코드는 저장소에
 * 한 곳만 둔다. 다만 이 판별은 **tool_result 본문**을 보므로 길이·구조 제한을
 * 적용하지 않는다(도구 결과는 길고 구조가 있을 수 있다).
 */

/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type detectApprovalRequiredTsSig = (toolResultText: string) => { message: string; blocked?: string } | null;

/** Signature of the deleted TypeScript original (answered by the Rust core alone since 2.0.36). */
type detectRuntimeRefusalTsSig = (text: string, scope?: RefusalTextScope) => { kind: RunnerFailureKind; message: string } | null;

// ---- Rust runtime group (AGENTLAS_RUST_RUNTIME; crates/desktop-runtime). The TypeScript originals above keep the *Ts names. ----
export function detectApprovalRequired(...args: Parameters<detectApprovalRequiredTsSig>): ReturnType<detectApprovalRequiredTsSig> {
  return rustRequired("runtime", "runtime.refusal.approval", (core) => runtimeRust(core, "refusal.approval", args));
}
export function detectRuntimeRefusal(...args: Parameters<detectRuntimeRefusalTsSig>): ReturnType<detectRuntimeRefusalTsSig> {
  return rustRequired("runtime", "runtime.refusal.detect", (core) => runtimeRust(core, "refusal.detect", [args[0], args[1] === "model-text"]));
}
