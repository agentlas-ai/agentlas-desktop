import { z } from "zod";

/**
 * finance.present: the answer's own result card. Two kinds the owner asked for by name ("Halo earning summary" and "What effect blue
 * wave in US election to US market."): a company's reported results, and how an event moves markets sector by sector.
 * The model supplies what it read (figures with their sources); the host draws it. The reaction chart of an impact card is never model-supplied:
 * the host reads the asset's daily closes itself (finance.query price_history) and draws those.
 * Input is forgiving about form (a number written as text or "$481.0M", a word in another case, a range given high-first); a value that is
 * genuinely missing still fails, so a card never shows a guess.
 */

const SCALE: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, mm: 1e6, mn: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9, t: 1e12, tn: 1e12, trillion: 1e12 };
/** "481.0M", "$1.835 billion", "1,234", "−0.9" (Unicode minus) and 481000000 all read as numbers; anything else is left for the schema to refuse. */
export function financePresentNumber(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const cleaned = value.trim().replace(/[−–]/g, "-").replace(/[$,\s]/g, "").replace(/^US\$/i, "");
  const match = /^(-?\d+(?:\.\d+)?)([a-z]*)$/i.exec(cleaned);
  if (!match) return value;
  const scale = match[2] ? SCALE[match[2].toLowerCase()] : 1;
  return scale ? Number(match[1]) * scale : value;
}

export const FINANCE_PRESENT_UNITS = ["usd", "usd_per_share", "percent", "count"] as const;

export const FinanceEarningsViewSchema = z.object({
  kind: z.literal("earnings"),
  asked: z.string().optional(),
  company: z.object({ symbol: z.string(), name: z.string(), exchange: z.string().optional() }).strict(),
  period: z.string(),
  priorPeriod: z.string().optional(),
  metrics: z.array(z.object({ label: z.string(), value: z.number(), prior: z.number().nullable().optional(), unit: z.enum(FINANCE_PRESENT_UNITS), note: z.string().optional() }).strict()).min(1).max(4),
  guidance: z.array(z.object({ label: z.string(), low: z.number(), high: z.number(), unit: z.enum(["usd", "usd_per_share", "percent"]), change: z.enum(["raised", "maintained", "lowered", "new"]).nullable().optional() }).strict()).max(3),
  guidancePeriod: z.string().optional(),
  nextReport: z.object({ date: z.string(), timing: z.enum(["before_open", "after_close", "during"]).nullable().optional() }).strict().nullable().optional(),
  sources: z.array(z.object({ title: z.string(), url: z.string() }).strict()).min(1).max(6),
}).strict();

export const FINANCE_PRESENT_DIRECTIONS = ["supportive", "pressure", "mixed", "unclear", "depends"] as const;
const reactionPoint = z.object({ date: z.string(), value: z.number(), change: z.number() }).strict();
export const FinanceImpactViewSchema = z.object({
  kind: z.literal("impact"),
  title: z.string(), subtitle: z.string().optional(), caveat: z.string().optional(),
  rows: z.array(z.object({ name: z.string(), direction: z.enum(FINANCE_PRESENT_DIRECTIONS), low: z.number(), high: z.number(), reason: z.string() }).strict()).min(2).max(8),
  reaction: z.object({ label: z.string(), symbol: z.string(), currency: z.string(), points: z.array(reactionPoint).min(2).max(400), annotations: z.array(z.object({ date: z.string(), label: z.string() }).strict()).max(3), sourceUrls: z.array(z.string()).max(4) }).strict().nullable(),
  watch: z.array(z.object({ symbol: z.string(), verdict: z.enum(["watch", "act", "hold"]), text: z.string() }).strict()).max(3),
  sources: z.array(z.object({ title: z.string(), url: z.string() }).strict()).min(1).max(6),
}).strict();
