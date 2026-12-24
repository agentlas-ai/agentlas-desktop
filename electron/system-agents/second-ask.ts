/**
 * The short questions before every message (is it a Goal, which tools does it need) are answered in 1-2 s. Now and then the model's server
 * takes 14-20 s to begin (4 of 2,986 measured), and the person's message stood still for that long. An answer that has not even begun when
 * twice the usual time has passed is asked for once more; the first usable answer counts and the other call is ended.
 *
 * Only for questions without tools and without effects: asking twice can cost a second short call, never do anything twice.
 */
const USUAL_FROM = 3;
const WINDOW = 20;
/** Before anything was measured, and the least there ever is: a question of ordinary slowness is not asked twice. */
const UNMEASURED_LATE_MS = 5_000;
const LEAST_LATE_MS = 3_000;

const taken = new Map<string, number[]>();

export function noteAnswerTime(key: string, ms: number): void {
  const times = taken.get(key) ?? [];
  times.push(Math.max(0, ms));
  taken.set(key, times.slice(-WINDOW));
}

/** When an answer that has not begun counts as late. */
export function lateAfterMs(key: string): number {
  const times = [...(taken.get(key) ?? [])].sort((a, b) => a - b);
  return times.length < USUAL_FROM ? UNMEASURED_LATE_MS : Math.max(LEAST_LATE_MS, 2 * times[Math.floor(times.length / 2)]!);
}

export async function askAgainWhenLate<T>(input: {
  key: string;
  signal?: AbortSignal;
  /** Text as it is written; from one of the two calls only, so that a reader never sees two answers mixed. */
  onText?: (chunk: string) => void;
  ask: (signal: AbortSignal, onText: (chunk: string) => void) => Promise<T>;
  usable: (answer: T) => boolean;
  onSecond?: () => void;
}): Promise<T> {
  let writing: number | null = null;
  const controllers: AbortController[] = [];
  const start = (): Promise<{ which: number; answer: T; ok: boolean }> => {
    const which = controllers.length, own = new AbortController(), startedAt = Date.now();
    controllers.push(own);
    return input.ask(input.signal ? AbortSignal.any([input.signal, own.signal]) : own.signal, (chunk) => {
      if (own.signal.aborted) return;
      writing ??= which;
      if (writing === which) input.onText?.(chunk);
    }).then((answer) => {
      const ok = input.usable(answer);
      if (ok) noteAnswerTime(input.key, Date.now() - startedAt);
      return { which, answer, ok };
    });
  };
  const first = start();
  let timer: NodeJS.Timeout | undefined;
  const late = await Promise.race([first.then(() => false, () => false),
    new Promise<true>((resolve) => { timer = setTimeout(() => resolve(true), lateAfterMs(input.key)); })]);
  clearTimeout(timer);
  if (!late || writing !== null || input.signal?.aborted) return (await first).answer;
  input.onSecond?.();
  const both = [first, start()];
  for (const call of both) call.catch(() => undefined);
  try {
    // The first usable answer; when neither is, what the first call said, as if it had been alone.
    return await Promise.any(both.map((call) => call.then((done) => { if (!done.ok) throw done; return done.answer; })))
      .catch(async () => (await first).answer);
  } finally {
    const reason = new Error("another call answered this question first");
    for (const own of controllers) own.abort(reason);
  }
}

export function forgetAnswerTimesForTest(): void { taken.clear(); }
