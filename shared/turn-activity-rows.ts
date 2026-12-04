/**
 * ★작업 블록 줄 — 데스크탑 One/Work 와 Science 가 같은 규칙 한 벌로 만든다.
 *
 * 오너 지시 2026-09-14: "추론 과정 디스플레이는 모듈화해서 One 것을 쓰라." 실측(연구자 앱 한 턴 60줄):
 *   · "생각함" 30줄 — 1초 미만 생각마다 한 줄. One 은 연속된 생각을 합쳐 누적 시간을 보인다.
 *   · "도구 unknown" — 이름 없는 tool-use 727건이 전부 런타임 상태 하트비트였다. 도구가 아니다.
 *   · 도구 줄 객체에 셸 원문·절대 경로·영어 도구 이름이 그대로.
 *
 * 규칙(둘 다 이 함수를 부른다):
 *   1. 연속된 생각(reasoning)은 한 줄로 합치고 시간을 누적한다. 상태 하트비트는 생각을 끊지 않는다.
 *   2. 이름 없는/"unknown" 도구 이벤트는 줄이 되지 않는다(요약이 있으면 그 요약으로 남긴다).
 *   3. 도구 객체는 사람이 읽는 한 줄: 프로젝트 폴더·홈 경로 축약, 공백 정리, 96자 상한.
 *   4. 상태(status)는 줄이 아니다 — 작성창 상태 줄의 재료일 뿐이다.
 *   5. 오류·중단 요청은 그대로 남는다. 최근 80줄만 돌려준다.
 *
 * 이 파일은 의존성이 없고 프레임워크를 모른다. 정본은 agentlas_desktop/shared/turn-activity-rows.ts,
 * agentlas-science/src/turn-activity-rows.ts 는 바이트 동일 사본이며 계약이 두 파일의 해시를 대조한다
 * (런타임 닥터 3제품 싱크와 같은 방식). 사본을 고치지 말고 정본을 고친 뒤 복사하라.
 */

/** 이미 만들어진 줄에서 연속된 생각을 다시 합친다(One 의 셀 뒤처리 등에서 쓴다). */
export function mergeConsecutiveThoughts<T extends { kind: string; durationMs?: number | null }>(
  rows: readonly T[],
  isMergeable: (row: T) => boolean = () => true,
  merge: (into: T, from: T) => T = (into, from) => ({ ...into, durationMs: (into.durationMs ?? 0) + (from.durationMs ?? 0) }),
): T[] {
  const out: T[] = [];
  for (const row of rows) {
    const last = out[out.length - 1];
    if (last && last.kind === "reasoning" && row.kind === "reasoning" && isMergeable(last) && isMergeable(row)) {
      out[out.length - 1] = merge(last, row);
      continue;
    }
    if (last && last.kind === "thought" && row.kind === "thought" && isMergeable(last) && isMergeable(row)) {
      out[out.length - 1] = merge(last, row);
      continue;
    }
    out.push(row);
  }
  return out;
}
