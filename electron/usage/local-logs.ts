// 로컬 로그 기반 사용량 — 네트워크 0, rate-limit 0 (ccusage 방식).
//
// Claude Code / Codex CLI는 대화를 로컬 JSONL로 남기고 각 assistant 이벤트에 토큰 usage를
// 기록한다. 이를 파싱하면 서버 usage 엔드포인트를 치지 않고도 "최근 5시간 / 7일 토큰 합"을
// 계산할 수 있다 — 서버 조회가 429/실패할 때의 폴백이자, 평상시 신선한 실시간 값이다.
//
// 한계: 로컬 로그엔 "구독 한도 대비 %"가 없다(플랜 한도는 서버만 앎). 그래서 정확한 리셋 %는
// 서버(usage/*.ts)가, 절대 토큰량·추세는 로컬(여기)이 담당하는 하이브리드로 병합한다.
import fs from "node:fs";
import path from "node:path";
import { realClaudeConfigDir } from "../runtime/claude-product-home";
import { userDataPath } from "../runtime-paths";

export interface LocalWindowTokens {
  /** 5시간 롤링 윈도우 토큰 합(input+output+cache, 지금-5h 이후). */
  fiveHour: number;
  /** 7일 롤링 윈도우 토큰 합. */
  sevenDay: number;
  /** 가장 최근 활동 시각(ms) — 신선도 판단용. null이면 로그 없음. */
  lastActivity: number | null;
}

const FIVE_HOUR_MS = 5 * 60 * 60_000;
const SEVEN_DAY_MS = 7 * 24 * 60 * 60_000;
// 파싱 대상: 최근 7일 이내 수정된 파일만(오래된 세션은 윈도우 밖이라 볼 필요 없음).
const FILE_MTIME_WINDOW_MS = SEVEN_DAY_MS + 60 * 60_000;
// usage를 담은 라인만 파싱하려는 프리필터(라인별 JSON.parse 비용 절감).
const USAGE_HINT = Buffer.from('"usage"');
const OUTPUT_HINT = Buffer.from('"output_tokens"');
const NEWLINE = 0x0a;

const TTL_MS = 60_000;
const cache = new Map<string, { value: LocalWindowTokens; at: number }>();

function sumTokens(u: Record<string, unknown>): number {
  const n = (k: string) => {
    const v = Number(u[k]);
    return Number.isFinite(v) ? v : 0;
  };
  // 실제 새 소비 = input + output + cache_creation. cache_read(캐시 재사용)는 사용량 부담이
  // 거의 없어 제외한다 — 넣으면 5시간 합이 실사용의 수 배로 부풀어 리밋 근사가 왜곡된다.
  return n("input_tokens") + n("output_tokens") + n("cache_creation_input_tokens");
}

type Extract = (line: Record<string, unknown>) => { ts: number; tokens: number } | null;

/** Append [ts, tokens] when this JSONL line (raw bytes) carries a usage record. Screened as bytes; decoded and parsed only on a hit. */
function pushUsageHit(flat: number[], line: Buffer, extract: Extract): void {
  if (line.length === 0 || line.indexOf(USAGE_HINT) === -1 || line.indexOf(OUTPUT_HINT) === -1) return;
  try {
    const hit = extract(JSON.parse(line.toString("utf8")));
    if (hit && Number.isFinite(hit.ts) && hit.tokens > 0) flat.push(hit.ts, hit.tokens);
  } catch { /* malformed or partially written final line */ }
}

/*
 * 파일별 usage 기록 캐시 — (size, mtime)이 그대로인 파일은 다시 읽지 않는다. 성능 검토 MP-06(2026-10-17): 다시 계산할
 * 때마다 최근 JSONL 전부를 Main에서 동기로 다시 읽었다(오너 Mac: 401개·1억 5천만 자·1.66 s). 저장하는 것은 줄마다의
 * (시각, 토큰)뿐이고 5시간·7일 창은 매번 지금 시각으로 같은 순서로 더하므로, 결과는 전부 다시 읽을 때와 같다.
 * 이번 계산에서 보지 않은 파일의 항목은 지운다(최근 파일만 남는다).
 */
const fileHits = new Map<string, { size: number; mtimeMs: number; hits: Float64Array }>();

/**
 * Every folder one CLI's logs live in: the person's own, and the product home Agentlas's own runs of that CLI write to
 * (claude-product-home.ts, codex-product-home.ts). Product runs spend the same subscription, so a meter that read only the
 * person's folder undercounted once product sessions moved out of it (owner 2026-10-12/13). No userData (a host that never
 * set one) leaves the person's folder alone.
 */
function logRoots(personal: string[], product: () => string[]): string[] {
  try { return [...personal, ...product()]; } catch { return personal; }
}

const asyncLocalReads = new Map<string, Promise<LocalWindowTokens>>();

/** UI/IPC collection yields between filesystem work and parsing batches. The
 * synchronous exports remain available to callers that explicitly need them. */
async function recentJsonlFilesAsync(roots: string[], now: number): Promise<string[]> {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const root of roots) {
    const stack = [root];
    let count = 0, guard = 0;
    while (stack.length && count < 400 && guard < 20_000) {
      guard += 1;
      const dir = stack.pop()!;
      let entries: fs.Dirent[];
      try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { continue; }
      for (const entry of entries) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== "node_modules" && !entry.name.startsWith(".")) stack.push(file);
        } else if (entry.isFile() && entry.name.endsWith(".jsonl")) {
          try {
            const st = await fs.promises.stat(file);
            if (now - st.mtimeMs > FILE_MTIME_WINDOW_MS) continue;
            count += 1;
            const real = await fs.promises.realpath(file).catch(() => path.resolve(file));
            if (!seen.has(real)) { seen.add(real); out.push(file); }
          } catch { /* disappearing CLI log */ }
        }
      }
    }
  }
  return out;
}

async function fileUsageHitsAsync(key: string, file: string, extract: Extract): Promise<Float64Array | null> {
  let st: fs.Stats;
  try { st = await fs.promises.stat(file); } catch { return null; }
  const known = fileHits.get(key);
  if (known && known.size === st.size && known.mtimeMs === st.mtimeMs) return known.hits;
  const flat: number[] = [];
  // Raw byte chunks: a line is decoded only if it carries usage, so a multi-byte character split across two chunks is
  // never decoded in halves. `parts` holds the unfinished tail of a line that spans chunks; only the new chunk is
  // searched for a newline, so a very long line costs one copy, not one per chunk.
  const stream = fs.createReadStream(file, { highWaterMark: 64 * 1024 });
  let parts: Buffer[] = [];
  let yieldAt = performance.now() + 4;
  try {
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      let start = 0;
      for (let end = chunk.indexOf(NEWLINE, start); end !== -1; end = chunk.indexOf(NEWLINE, start)) {
        const head = chunk.subarray(start, end);
        pushUsageHit(flat, parts.length ? Buffer.concat([...parts, head]) : head, extract);
        parts = [];
        start = end + 1;
        if (performance.now() >= yieldAt) {
          await new Promise<void>((resolve) => setImmediate(resolve));
          yieldAt = performance.now() + 4;
        }
      }
      if (start < chunk.length) parts.push(chunk.subarray(start));
    }
    if (parts.length) pushUsageHit(flat, Buffer.concat(parts), extract);
  } catch { return null; }
  finally { stream.destroy(); }
  const hits = Float64Array.from(flat);
  fileHits.set(key, { size: st.size, mtimeMs: st.mtimeMs, hits });
  return hits;
}

/** Nonblocking counterpart for the subscription meter's only local fallback.
 * Concurrent consumers share both the scan and the completed token windows. */
export async function localTokensForAsync(provider: string): Promise<LocalWindowTokens | null> {
  if (provider !== "claude-code") return null;
  const kind = "claude";
  const now = Date.now();
  const hit = cache.get(kind);
  if (hit && now - hit.at < TTL_MS) return hit.value;
  const running = asyncLocalReads.get(kind);
  if (running) return running;
  const task = (async () => {
    const roots = logRoots([path.join(realClaudeConfigDir(), "projects")], () => [userDataPath("claude-product-home", "projects")]);
    const files = await recentJsonlFilesAsync(roots, now);
    const acc: LocalWindowTokens = { fiveHour: 0, sevenDay: 0, lastActivity: null };
    const seen = new Set<string>();
    for (const file of files) {
      const key = `${kind}\0${file}`;
      seen.add(key);
      const hits = await fileUsageHitsAsync(key, file, (obj) => {
        const msg = (obj.message ?? null) as Record<string, unknown> | null;
        const usage = (msg?.usage ?? null) as Record<string, unknown> | null;
        if (!usage || typeof obj.timestamp !== "string") return null;
        const ts = Date.parse(obj.timestamp);
        return Number.isNaN(ts) ? null : { ts, tokens: sumTokens(usage) };
      });
      if (!hits) continue;
      let yieldAt = performance.now() + 4;
      for (let index = 0; index < hits.length; index += 2) {
        if (index % 2048 === 0 && performance.now() >= yieldAt) {
          await new Promise<void>((resolve) => setImmediate(resolve));
          yieldAt = performance.now() + 4;
        }
        const ts = hits[index]!, tokens = hits[index + 1]!;
        const age = now - ts;
        if (age < 0 || age > SEVEN_DAY_MS) continue;
        acc.sevenDay += tokens;
        if (age <= FIVE_HOUR_MS) acc.fiveHour += tokens;
        if (acc.lastActivity == null || ts > acc.lastActivity) acc.lastActivity = ts;
      }
    }
    for (const key of fileHits.keys()) if (key.startsWith(`${kind}\0`) && !seen.has(key)) fileHits.delete(key);
    cache.set(kind, { value: acc, at: now });
    return acc;
  })();
  asyncLocalReads.set(kind, task);
  try { return await task; }
  finally { if (asyncLocalReads.get(kind) === task) asyncLocalReads.delete(kind); }
}
