import { declaredInputNames, producedName } from "@shared/graph-code-vars";
import { parseGraphCondition } from "@shared/graph-condition";
import { resolveNodeEffect } from "@shared/graph-node-protocol";
import { capabilityLabel, findProvider } from "@shared/graph-tool-binding";
import type { WorkflowNode } from "@/lib/types";

/**
 * A step of an automation, said in the reader's words. The stored setting names (consumes, targetType, roleEn…) are for the program;
 * showing them made a person read "CONSUMES [ "weekly_totals" ]" where "Uses: the result of Add up sales" was meant.
 */
type Locale = "ko" | "en";
const pick = (locale: Locale, ko: string, en: string): string => (locale === "ko" ? ko : en);

const TYPE_WORDS: Record<WorkflowNode["type"], [ko: string, en: string]> = {
  trigger: ["시작", "Start"],
  agent: ["AI가 하는 일", "AI task"],
  tool: ["도구", "Tool"],
  action: ["보내거나 바꾸는 일", "Send or change"],
  condition: ["갈림길", "Branch"],
  eval: ["결과 확인", "Check"],
  transform: ["값 다듬기", "Reshape a value"],
  output: ["내보내기", "Send out"],
  subgraph: ["다른 자동화 실행", "Run another automation"],
  toolchain_call: ["저장된 도구 실행", "Run a saved tool"],
  code: ["계산", "Calculation"],
};
export function stepTypeWords(type: string, locale: Locale): string {
  const words = TYPE_WORDS[type as WorkflowNode["type"]];
  return words ? pick(locale, ...words) : type;
}

const TYPE_HINTS: Partial<Record<WorkflowNode["type"], [ko: string, en: string]>> = {
  trigger: ["자동화가 언제 도는지 정해요", "Sets when the automation runs"],
  code: ["더하기, 비교, 표 정리처럼 틀리면 안 되는 계산을 해요", "Sums, comparisons and tables that must be exact"],
  eval: ["앞에서 만든 것이 기준에 맞는지 확인해요", "Checks an earlier result against what you ask for"],
  condition: ["값을 보고 두 갈래 중 하나로 가요", "Looks at a value and takes one of two ways"],
  transform: ["글에서 숫자나 링크를 뽑거나 틀에 끼워 넣어요", "Picks a number or link out of a text, or fills in a template"],
  action: ["올리기, 보내기, 고치기를 AI가 해요", "The AI posts, sends or changes something"],
  output: ["적어 둔 글을 그대로 내보내요", "Sends out a text exactly as written"],
  subgraph: ["이미 만든 자동화를 통째로 실행해요", "Runs an automation you already made"],
};
export function stepTypeHint(type: string, locale: Locale): string | undefined {
  const words = TYPE_HINTS[type as WorkflowNode["type"]];
  return words && pick(locale, ...words);
}

/** What another step hands over: the name it is stored under and the step that makes it. */
export interface StepResult { name: string; step: string; /** Made before the chosen step, so it can be taken in. */ earlier: boolean }

/** What the steps other than `chosen` hand over. A step is earlier when the lines lead from it to the chosen one. */
export function stepResults(nodes: ReadonlyArray<Pick<WorkflowNode, "id" | "type" | "label" | "config">>, edges: ReadonlyArray<{ source: string; target: string }>, chosen: string | null, locale: Locale): StepResult[] {
  const earlier = new Set<string>(), queue = chosen ? [chosen] : [];
  for (let at = queue.pop(); at; at = queue.pop()) for (const edge of edges) if (edge.target === at && !earlier.has(edge.source)) { earlier.add(edge.source); queue.push(edge.source); }
  return nodes.flatMap((node) => {
    const name = producedName(node)?.trim();
    return name && node.id !== chosen ? [{ name, step: node.label || stepTypeWords(node.type, locale), earlier: earlier.has(node.id) }] : [];
  });
}

export const CONDITION_WORDS: Record<string, [ko: string, en: string]> = {
  truthy: ["값이 있을 때", "has a value"],
  falsy: ["값이 없을 때", "has no value"],
  eq: ["같을 때", "equals"],
  ne: ["다를 때", "is not"],
  gt: ["더 클 때", "is more than"],
  gte: ["크거나 같을 때", "is at least"],
  lt: ["더 작을 때", "is less than"],
  lte: ["작거나 같을 때", "is at most"],
  contains: ["들어 있을 때", "contains"],
};
/** The two ways out of a step that decides. */
export function branchWords(type: string, locale: Locale): { yes: string; no: string } {
  return type === "eval" ? { yes: pick(locale, "통과하면", "If it passes"), no: pick(locale, "아니면", "If not") } : { yes: pick(locale, "맞으면", "If so"), no: pick(locale, "아니면", "If not") };
}
/** What a line says about itself. The two ways out are named on the card, and an ordinary line needs no word. */
export function lineWords(edge: { sourceHandle?: string | null; maxIterations?: number }, locale: Locale): string | undefined {
  const words: Record<string, [ko: string, en: string]> = { error: ["실패하면", "If it fails"], timeout: ["시간이 지나면", "If it takes too long"], always: ["끝나면 항상", "Always, at the end"] };
  const when = words[edge.sourceHandle ?? ""], times = edge.maxIterations;
  return [when && pick(locale, ...when), times && pick(locale, `최대 ${times}번 반복`, `Up to ${times} ${times === 1 ? "time" : "times"}`)].filter(Boolean).join(" · ") || undefined;
}

/** What to pick out of a text, for a person who does not write patterns. */
export const PICK_OUT: ReadonlyArray<{ words: [ko: string, en: string]; pattern: string }> = [
  { words: ["첫 숫자", "First number"], pattern: "-?[0-9][0-9,]*(?:\\.[0-9]+)?" },
  { words: ["첫 링크", "First link"], pattern: "https?://[^\\s<>\"')\\]]+" },
  { words: ["첫 이메일", "First email"], pattern: "[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+" },
];
export function patternReads(pattern: string): boolean {
  try { new RegExp(pattern); return true; } catch { return false; }
}

/** The branch as the runner reads it, including the older one-line form ("{{amount}} > 100"). */
export function branchSetting(config: Record<string, unknown>): { variable: string; op: string; value: string; unread: string } {
  const parsed = parseGraphCondition(config), op = text(config.op) || "truthy";
  if (parsed.ok) return { variable: parsed.variable.trim(), op: parsed.op, value: parsed.value === undefined || parsed.value === null ? "" : String(parsed.value), unread: "" };
  return { variable: text(config.var), op: op in CONDITION_WORDS ? op : "truthy", value: config.value === undefined || config.value === null ? "" : String(config.value), unread: text(config.expression) };
}
function branchSentence(subject: string, known: boolean, op: string, value: string, locale: Locale): string {
  if (locale === "en") return [subject, CONDITION_WORDS[op]![1], op === "truthy" || op === "falsy" ? "" : value].filter(Boolean).join(" ");
  const it = known ? `${subject}가` : `${subject} 값이`;
  const say: Record<string, string> = { truthy: "있을 때", falsy: "없을 때", eq: `‘${value}’일 때`, ne: `‘${value}’ 말고 다른 값일 때`, gt: `${value}보다 클 때`, gte: `${value} 이상일 때`, lt: `${value}보다 작을 때`, lte: `${value} 이하일 때` };
  return op === "contains" ? `${known ? subject : `${subject} 값`}에 ‘${value}’ 글자가 있을 때` : `${it} ${say[op]}`;
}

export const RESHAPE_WORDS: Record<string, [ko: string, en: string]> = {
  identity: ["그대로 넘기기", "Pass it on as it is"],
  format: ["글 틀에 끼워 넣기", "Put it into a text"],
  json: ["표 형태의 데이터로 읽기", "Read it as structured data"],
  extract: ["필요한 부분만 뽑기", "Pick out one part"],
};

/** A length of time in whole minutes or hours where it is one. */
export function durationWords(seconds: number, locale: Locale): string {
  const [amount, ko, en] = seconds >= 3600 && seconds % 3600 === 0 ? [seconds / 3600, "시간", "hour"] : seconds >= 60 && seconds % 60 === 0 ? [seconds / 60, "분", "minute"] : [seconds, "초", "second"];
  return pick(locale, `${amount}${ko}`, `${amount} ${en}${amount === 1 ? "" : "s"}`);
}

export interface StepRow { key: string; label: string; text: string; mono?: boolean }

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : typeof value === "number" && Number.isFinite(value) ? String(value) : "");

/** Every setting of the step: `rows` in the reader's words, and whatever has no words yet, or means something only to the program, in `technical`. */
export function describeStep(node: WorkflowNode, context: {
  locale: Locale;
  /** When the automation runs, in words. */
  when: string;
  results: readonly StepResult[];
  /** The name of the agent or automation behind a stored id, when it is known. */
  nameOf?: (id: string) => string | undefined;
}): { rows: StepRow[]; technical: StepRow[] } {
  const { locale, results } = context;
  const config: Record<string, unknown> = node.config ?? {};
  const say = (ko: string, en: string): string => pick(locale, ko, en);
  const rows: StepRow[] = [];
  const told = new Set<string>();
  const add = (key: string, label: string, value: string, also: string[] = []): void => {
    if (!value) return;
    rows.push({ key, label, text: value });
    for (const name of [key, ...also]) told.add(name);
  };
  const made = (name: string): string => {
    const from = results.find((result) => result.name === name)?.step;
    return from ? say(`‘${from}’ 단계의 결과`, `The result of “${from}”`) : name;
  };
  const agentName = context.nameOf?.(text(config.ref));
  const effect = resolveNodeEffect(node);

  if (node.type === "trigger") {
    if (config.schedule || config.scheduleSpec) add("schedule", say("언제", "When"), context.when, ["scheduleSpec"]);
    else if (config.kind === "input" || config.kind === "manual") add("kind", say("언제", "When"), say("직접 시작할 때", "When you start it"));
    add("promptLabel", say("시작할 때 묻는 것", "Asked at the start"), text(config.promptLabel));
  }
  if (node.type === "condition") {
    const branch = branchSetting(config);
    if (!branch.unread) add("var", pick(locale, "‘맞으면’ 쪽으로 갈 때", "Takes “If so” when"), branch.variable && branchSentence(made(branch.variable), results.some((result) => result.name === branch.variable), branch.op, branch.value, locale), ["op", "value", "expression"]);
  }
  add("prompt", say("할 일", "What to do"), text(config.prompt));
  add("text", say("내보낼 내용", "What goes out"), text(config.text));
  add("note", node.type === "code" ? say("하는 일", "What it does") : say("메모", "Note"), text(config.note));
  add("graphRef", say("실행할 자동화", "Automation to run"), context.nameOf?.(text(config.graphRef)) ?? "");
  add("ref", say("맡은 에이전트", "Done by"), agentName ?? "", ["targetType", "targetVersion"]);
  add("role", say("역할", "Role"), (locale === "en" && text(config.roleEn)) || text(config.role) || text(config.roleEn), ["roleEn"]);
  add("runtime", say("AI 엔진", "AI engine"), text(config.runtime));
  const inputs = declaredInputNames(config);
  add("consumes", say("받는 것", "Uses"), inputs.map(made).join("\n"));
  add("subject", say("확인할 것", "What it checks"), text(config.subject) && made(text(config.subject)));
  if (Array.isArray(config.items)) {
    const items = (config.items as Array<{ text?: unknown; kind?: unknown }>).filter((item) => text(item?.text));
    add("items", say("확인 항목", "Checklist"), items.map((item) => (item.kind === "mustNot" ? say(`없어야 함: ${text(item.text)}`, `Must not: ${text(item.text)}`) : say(`있어야 함: ${text(item.text)}`, `Must have: ${text(item.text)}`))).join("\n"));
  }
  add("criteria", say("통과 기준", "Good enough when"), text(config.criteria));
  add("evidence", say("비교할 근거", "Compared with"), text(config.evidence) && made(text(config.evidence)));
  if (node.type === "transform") {
    add("from", say("받는 것", "Uses"), text(config.from) && made(text(config.from)));
    add("mode", say("다듬는 방법", "How"), pick(locale, ...(RESHAPE_WORDS[text(config.mode).toLowerCase() || "identity"] ?? ["", ""])));
    add("template", say("글 틀", "Text"), text(config.template));
    const picked = PICK_OUT.find((choice) => choice.pattern === config.pattern);
    add("pattern", say("뽑을 것", "Picks out"), picked ? pick(locale, ...picked.words) : "");
  }
  if (node.type !== "trigger" && node.type !== "condition" && node.type !== "transform" && node.type !== "eval" && node.type !== "tool") {
    add("effect", say("바깥에 하는 일", "Outside this app"), effect === "mutation" ? say("보내거나 바꿔요", "Sends or changes something") : effect === "pure" ? say("없음, 계산만 해요", "Nothing, it only computes") : say("가져와서 보기만 해요", "Only reads"));
  }
  if (Array.isArray(config.needs)) {
    const needs = (config.needs as Array<{ capability?: unknown; provider?: unknown }>).map((need) => {
      const service = findProvider(text(need?.provider));
      return service ? pick(locale, service.label, service.labelEn) : text(need?.capability) && capabilityLabel(text(need?.capability), locale);
    }).filter(Boolean);
    add("needs", say("필요한 연결", "Needs a connection to"), [...new Set(needs)].join(", "));
  }
  if (typeof config.retries === "number") add("retries", say("실패하면", "If it fails"), config.retries > 0 ? say("한 번 더 해요", "Tries once more") : say("다시 하지 않아요", "Does not try again"));
  if (typeof config.timeoutSeconds === "number") add("timeoutSeconds", say("제한 시간", "Time limit"), durationWords(config.timeoutSeconds, locale));
  if (typeof config.maxTokens === "number") add("maxTokens", say("AI 사용량 상한", "AI usage limit"), say(`${config.maxTokens.toLocaleString("en-US")}토큰`, `${config.maxTokens.toLocaleString("en-US")} tokens`));

  const technical = Object.entries(config).filter(([key, value]) => !told.has(key) && value !== null && value !== undefined && value !== "" && !(Array.isArray(value) && value.length === 0))
    .map(([key, value]) => ({ key, label: key, text: typeof value === "string" ? value : JSON.stringify(value, null, 2), mono: true }));
  return { rows, technical };
}
