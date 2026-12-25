// A local model server that answers late is running, not missing. The 1.5 s probe also runs out while the app itself starts
// (its own timer fires before the reply is read), and the screens then kept "no model" until something else changed.

/** A probe that ended sooner was refused: nothing listens there, so nothing is asked again. */
const TIMED_OUT_AFTER_MS = 1_400;
const LATE_PROBE_MS = 10_000;
const LATE_ANSWER_KEPT_MS = 30_000;

const lateAnswers = new Map<string, { at: number; value: unknown }>();
const asking = new Set<string>();

/** The quick probe's answer; when it ran out of time, one longer probe goes on behind it and `onLate` runs if that one is answered. */
export async function probeLocalServer<T>(
  key: string,
  probe: (timeoutMs?: number) => Promise<T | null>,
  onLate: () => void,
): Promise<T | null> {
  const startedAt = Date.now();
  const quick = await probe();
  if (quick) { lateAnswers.delete(key); return quick; }
  if (Date.now() - startedAt < TIMED_OUT_AFTER_MS) { lateAnswers.delete(key); return null; }
  const kept = lateAnswers.get(key);
  if (kept && Date.now() - kept.at < LATE_ANSWER_KEPT_MS) return kept.value as T;
  if (!asking.has(key)) {
    asking.add(key);
    void probe(LATE_PROBE_MS)
      .then((value) => {
        if (!value) return;
        lateAnswers.set(key, { at: Date.now(), value });
        onLate();
      })
      .catch(() => undefined)
      .finally(() => asking.delete(key));
  }
  return null;
}
