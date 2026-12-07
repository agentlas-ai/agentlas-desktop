/*
 * The plan step of the first-run chat: the pure part (no IPC, no React) so node can run it
 * (scripts/onboarding-flow-test.ts).
 *
 * This is the one-time first-run paywall folded into the chat (the
 * onboarding is a chatbot from the very start to the end, so the paywall is no longer a separate screen). Every rule of
 * the old screen is kept: the plans, prices and allowances are the server's catalog (nothing written here), Pro is
 * preselected and marked "Recommended", a trial is named only when the server says this account can start it, "Free" is
 * always one tap away, and money moves only on the web checkout the browser opens. The once-per-account record and the
 * bounded wait for the server to confirm are shared/billing-paywall.ts, unchanged.
 *
 * No cloud computer / VM wording: that product is paused. Plan value is only what the catalog states.
 */

import type { BillingPlanOffer } from "../../shared/types";
import type { ChoiceDef, Locale } from "./onboarding-flow";

export const CHECKOUT_PLANS: ReadonlySet<string> = new Set(["pro", "max", "wow"]);
export const RECOMMENDED_PLAN = "pro";

export function isFreePlan(plan: Pick<BillingPlanOffer, "priceMonthly" | "priceAnnual">): boolean {
  return plan.priceMonthly === 0 && plan.priceAnnual === 0;
}

export function isSellablePlan(plan: BillingPlanOffer): boolean {
  return !isFreePlan(plan) && CHECKOUT_PLANS.has(plan.id);
}

/** A catalog is usable only when it has at least one paid plan this app can open a checkout for. */
export function catalogUsable(plans: readonly BillingPlanOffer[]): boolean {
  return plans.some(isSellablePlan);
}

export interface PlanView {
  paid: BillingPlanOffer[];
  free: BillingPlanOffer | null;
  /** Pro when it is on sale, otherwise the first sellable plan. */
  selected: string;
}

export function planView(plans: readonly BillingPlanOffer[]): PlanView {
  const paid = plans.filter(isSellablePlan);
  const free = plans.find(isFreePlan) ?? null;
  const selected = paid.some((plan) => plan.id === RECOMMENDED_PLAN) ? RECOMMENDED_PLAN : (paid[0]?.id ?? RECOMMENDED_PLAN);
  return { paid, free, selected };
}

export function formatMoney(locale: Locale, amount: number): string {
  const whole = Number.isInteger(amount);
  return new Intl.NumberFormat(locale === "ko" ? "ko-KR" : "en-US", {
    style: "currency", currency: "USD", minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2,
  }).format(amount);
}

/** "Basic AI usage · 1 agent mail address (Coming soon)": only what the catalog says. */
export function planLineText(locale: Locale, plan: BillingPlanOffer): string {
  const c = planCopy(locale);
  const soon = new Set(plan.comingSoon ?? []);
  const parts = [c.usage(isFreePlan(plan))];
  const mail = plan.agentMailAddresses ?? 0;
  if (mail > 0) {
    const n = mail.toLocaleString(locale === "ko" ? "ko-KR" : "en-US");
    parts.push(soon.has("agentMail") ? `${c.mail(n)} (${c.soon})` : c.mail(n));
  }
  return parts.join(" · ");
}

export interface PaywallTrial { days: number; requiresPaymentMethod: boolean }

/** The trial applies to the recommended plan only, and only when the server offered it. */
export function trialApplies(trial: PaywallTrial | null, selectedId: string | undefined): boolean {
  return Boolean(trial && selectedId === RECOMMENDED_PLAN);
}

/** The buy chip: trial wording only for a real offer, otherwise the ordinary monthly price. */
export function buyLabel(locale: Locale, plan: Pick<BillingPlanOffer, "id" | "name" | "priceMonthly">, trial: PaywallTrial | null): string {
  const c = planCopy(locale);
  return trialApplies(trial, plan.id) && trial ? c.ctaTrial(trial.days) : c.ctaPaid(plan.name, formatMoney(locale, plan.priceMonthly));
}

/** The one sentence that says what happens money-wise (shown on the plan card and again on the approval). */
export function priceSummary(locale: Locale, plan: Pick<BillingPlanOffer, "id" | "priceMonthly">, trial: PaywallTrial | null): string {
  const c = planCopy(locale);
  const price = formatMoney(locale, plan.priceMonthly);
  if (trialApplies(trial, plan.id) && trial) return trial.requiresPaymentMethod ? c.dockTrial(trial.days, price) : c.dockTrialNoCard(trial.days);
  return c.dockPaid(price);
}

export interface PlanCopy {
  introLines: (trialDays: number | null) => string[];
  cardLead: string;
  titleChoose: string;
  titleTrial: (days: number) => string;
  recommended: string;
  trialTag: (days: number) => string;
  perMonth: string;
  usage: (free: boolean) => string;
  mail: (n: string) => string;
  soon: string;
  freeNote: (hasUsage: boolean) => string;
  scheduleTitle: string;
  sToday: string;
  sTodayCard: (zero: string) => string;
  sTodayNoCard: string;
  sEnd: (days: number) => string;
  sEndCharge: (price: string) => string;
  sEndNoCard: string;
  sCancel: string;
  sCancelText: (days: number) => string;
  legalTitle: string;
  legalBody: string;
  lManage: string;
  lTerms: string;
  lPrivacy: string;
  lRefund: string;
  ctaTrial: (days: number) => string;
  ctaPaid: (name: string, price: string) => string;
  ctaChecking: string;
  ctaFree: string;
  ctaPlans: string;
  dockTrial: (days: number, price: string) => string;
  dockTrialNoCard: (days: number) => string;
  dockPaid: (price: string) => string;
  errClosed: string;
  errNotOffered: string;
  errFailed: string;
  loadingStatus: string;
  unavailable: string;
  retry: string;
  freeOk: string;
  openApproval: (plan: string, summary: string) => { title: string; body: string; yes: string };
  declinedOpen: string;
  waitLead: string;
  waitPolling: string;
  waitTimeout: string;
  waitUnreachable: string;
  checkNow: string;
  pickAgain: string;
  doneTitle: string;
  doneLead: (name: string) => string;
}

const KO: PlanCopy = {
  introLines: (days) => [
    "먼저 요금제부터 알려드릴게요. 플랜을 고르거나, 결제 없이 Free로 바로 시작할 수 있어요.",
    ...(days ? [`Pro는 ${days}일 무료로 체험할 수 있어요.`] : []),
  ],
  cardLead: "요금제는 이래요. 마음에 드는 플랜을 고르면 아래에서 시작할 수 있어요.",
  titleChoose: "플랜 선택",
  titleTrial: (days) => `Pro ${days}일 무료 체험`,
  recommended: "추천",
  trialTag: (days) => `${days}일 무료`,
  perMonth: "/월",
  usage: (free) => (free ? "기본 AI 사용량" : "더 많은 AI 사용량"),
  mail: (n) => `에이전트 메일 ${n}개`,
  soon: "곧 출시",
  freeNote: (hasUsage) => `Free는 결제 없이 쓰는 플랜입니다${hasUsage ? " (기본 AI 사용량 포함)" : ""}. 내 AI 구독 연결과 로컬 실행도 Free에서 그대로 쓸 수 있어요.`,
  scheduleTitle: "무료 체험 일정",
  sToday: "오늘",
  sTodayCard: (zero) => `체험 시작 · 카드 등록 필요 · 오늘 결제 금액 ${zero}`,
  sTodayNoCard: "체험 시작 · 카드 없이 시작",
  sEnd: (days) => `${days}일 뒤`,
  sEndCharge: (price) => `월 ${price} 자동 결제가 시작되고, 이후 매월 갱신됩니다`,
  sEndNoCard: "체험이 끝납니다. 계속 쓰려면 그때 구독을 시작하세요",
  sCancel: "해지",
  sCancelText: (days) => `${days}일이 지나기 전에 웹 계정 페이지의 ‘결제 관리 열기’에서 해지하면 결제되지 않습니다`,
  legalTitle: "구독 안내",
  legalBody: "결제는 브라우저에서 Agentlas 웹 결제 페이지로 진행됩니다. 구독은 매월 같은 금액으로 자동 갱신되고, 최종 금액과 세금은 결제 페이지에 표시됩니다. 갱신을 멈추려면 웹 계정 페이지의 ‘결제 관리 열기’에서 해지하세요.",
  lManage: "결제 관리",
  lTerms: "이용약관",
  lPrivacy: "개인정보 처리방침",
  lRefund: "환불 정책",
  ctaTrial: (days) => `${days}일 무료로 시작`,
  ctaPaid: (name, price) => `${name} 시작 · ${price}/월`,
  ctaChecking: "결제 준비 확인 중…",
  ctaFree: "무료로 시작할게요",
  ctaPlans: "요금제 볼게요",
  dockTrial: (days, price) => `${days}일 무료, 이후 월 ${price} 자동 결제. 체험 기간 안에 해지하면 결제되지 않습니다.`,
  dockTrialNoCard: (days) => `${days}일 무료, 카드 등록 없이 시작합니다.`,
  dockPaid: (price) => `${price}/월 구독이 매월 자동 갱신됩니다. 웹 계정 페이지의 ‘결제 관리 열기’에서 해지할 수 있습니다.`,
  errClosed: "지금은 결제를 열 수 없어요. 잠시 뒤 다시 시도하거나 Free로 계속하세요.",
  errNotOffered: "이 플랜은 지금 판매하지 않아요. 다른 플랜을 고르거나 Free로 계속하세요.",
  errFailed: "결제 준비를 확인하지 못했어요. 연결을 확인하고 다시 시도하세요.",
  loadingStatus: "플랜을 확인하는 중이에요",
  unavailable: "플랜 정보를 불러오지 못했어요. 연결을 확인하고 다시 시도하세요. 지금은 Free로 계속 쓸 수 있고, 플랜은 설정에서 나중에 고를 수 있어요.",
  retry: "다시 시도할게요",
  freeOk: "알겠어요. Free로 시작할게요. 플랜은 설정에서 언제든 고를 수 있어요.",
  openApproval: (plan, summary) => ({ title: `${plan} 결제 페이지를 브라우저에서 열까요?`, body: `${summary} 여기서는 결제되지 않아요. 결제는 웹 결제 페이지에서 직접 확인한 뒤에 진행돼요.`, yes: "결제 페이지 열게요" }),
  declinedOpen: "알겠어요, 결제 페이지는 열지 않을게요.",
  waitLead: "브라우저에서 결제를 마치세요. 마친 뒤 이 창으로 돌아오면 서버가 구독을 확인하는 대로 자동으로 이어져요.",
  waitPolling: "서버에서 구독을 확인하는 중이에요",
  waitTimeout: "아직 구독이 확인되지 않았어요. 결제를 마쳤다면 잠시 뒤 ‘지금 확인’을 눌러 주세요.",
  waitUnreachable: "서버에 연결하지 못했어요. 연결을 확인한 뒤 ‘지금 확인’을 눌러 주세요.",
  checkNow: "지금 확인",
  pickAgain: "플랜 다시 고를게요",
  doneTitle: "구독이 확인됐어요.",
  doneLead: (name) => `서버가 ${name} 플랜을 확인했어요. 체험 적용 여부와 다음 결제일은 웹 계정 페이지에서 볼 수 있어요.`,
};

const EN: PlanCopy = {
  introLines: (days) => [
    "First, the plans. Pick one, or start right away with Free and no payment.",
    ...(days ? [`Pro comes with a ${days}-day free trial.`] : []),
  ],
  cardLead: "Here are the plans. Pick one and you can start below.",
  titleChoose: "Choose a plan",
  titleTrial: (days) => `Try Pro free for ${days} days`,
  recommended: "Recommended",
  trialTag: (days) => `${days} days free`,
  perMonth: "/mo",
  usage: (free) => (free ? "Basic AI usage" : "More AI usage"),
  mail: (n) => `${n} agent mail address${n === "1" ? "" : "es"}`,
  soon: "Coming soon",
  freeNote: (hasUsage) => `Free needs no payment${hasUsage ? " and includes basic AI usage" : ""}. Connecting your own AI subscription and running locally also work on Free.`,
  scheduleTitle: "Your trial schedule",
  sToday: "Today",
  sTodayCard: (zero) => `Trial starts · card required · charged today: ${zero}`,
  sTodayNoCard: "Trial starts · no card needed",
  sEnd: (days) => `In ${days} days`,
  sEndCharge: (price) => `${price} a month is charged automatically, then every month`,
  sEndNoCard: "The trial ends. Start a subscription then if you want to keep going",
  sCancel: "Cancel",
  sCancelText: (days) => `Cancel with ‘Open billing portal’ on the web Account page before the ${days} days are over and you are not charged`,
  legalTitle: "Subscription terms",
  legalBody: "Payment happens in your browser on the Agentlas web checkout. The subscription renews automatically each month at the same price, and the final amount and taxes are shown on the checkout page. To stop renewal, cancel with ‘Open billing portal’ on the web Account page.",
  lManage: "Billing portal",
  lTerms: "Terms of Use",
  lPrivacy: "Privacy Policy",
  lRefund: "Refund Policy",
  ctaTrial: (days) => `Start ${days} days free`,
  ctaPaid: (name, price) => `Start ${name} · ${price}/mo`,
  ctaChecking: "Checking checkout…",
  ctaFree: "Start free",
  ctaPlans: "Show me the plans",
  dockTrial: (days, price) => `Free for ${days} days, then ${price} a month, charged automatically. Cancel within the trial and you are not charged.`,
  dockTrialNoCard: (days) => `Free for ${days} days. No card is needed to start.`,
  dockPaid: (price) => `${price} a month, renewing automatically. Cancel with ‘Open billing portal’ on the web Account page.`,
  errClosed: "Checkout can't open right now. Try again shortly, or continue with Free.",
  errNotOffered: "This plan is not on sale right now. Pick another plan or continue with Free.",
  errFailed: "Couldn't check checkout. Check your connection and try again.",
  loadingStatus: "Checking your plan",
  unavailable: "I couldn't load the plan information. Check your connection and try again. You can continue with Free now and choose a plan later in Settings.",
  retry: "Try again",
  freeOk: "Okay, Free it is. You can pick a plan in Settings any time.",
  openApproval: (plan, summary) => ({ title: `Open the ${plan} checkout in your browser?`, body: `${summary} Nothing is charged here. Payment happens only after you confirm it on the web checkout.`, yes: "Open checkout" }),
  declinedOpen: "Okay, I won't open the checkout.",
  waitLead: "Finish checkout in your browser. Come back to this window when you are done. It continues by itself once the server confirms your subscription.",
  waitPolling: "Checking your subscription with the server",
  waitTimeout: "Your subscription is not confirmed yet. If you finished checkout, press ‘Check now’ in a moment.",
  waitUnreachable: "Couldn't reach the server. Check your connection, then press ‘Check now’.",
  checkNow: "Check now",
  pickAgain: "Choose a plan again",
  doneTitle: "Subscription confirmed.",
  doneLead: (name) => `The server confirmed your ${name} plan. Whether a trial applies and the next charge date are on the web Account page.`,
};

export function planCopy(locale: Locale): PlanCopy {
  return locale === "ko" ? KO : EN;
}

// ── Chips ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

const FREE_WORDS = ["무료", "free", "freeplan", "계속", "continue", "나중", "건너", "스킵", "다음에", "패스", "later", "skip", "notnow", "pass"];
const PLANS_WORDS = ["요금", "플랜", "plan", "plans", "price", "pricing", "보여", "볼게", "show"];
const BUY_WORDS = ["결제", "구독", "체험", "subscribe", "buy", "trial", "pro", "프로"];

export const PLAN_IDS = { free: "free", plans: "plans", buy: "buy", yes: "yes", retry: "retry", check: "check", again: "again" } as const;

function freeChoice(locale: Locale): ChoiceDef {
  return { id: PLAN_IDS.free, label: planCopy(locale).ctaFree, keywords: FREE_WORDS, priority: 2 };
}

/** First chips of the step: Free is the same weight as the plans; the person decides. */
export function planIntroChoices(locale: Locale): ChoiceDef[] {
  const c = planCopy(locale);
  return [freeChoice(locale), { id: PLAN_IDS.plans, label: c.ctaPlans, keywords: PLANS_WORDS, primary: true }];
}

/** The plan card's own buttons; `label` is the buy button for the plan that is selected right now. */
export function planCardChoices(locale: Locale, label: string): ChoiceDef[] {
  return [{ id: PLAN_IDS.buy, label, keywords: BUY_WORDS, primary: true }, freeChoice(locale)];
}

export function planUnavailableChoices(locale: Locale): ChoiceDef[] {
  return [{ id: PLAN_IDS.retry, label: planCopy(locale).retry, keywords: ["다시", "retry", "again", "try"] }, { ...freeChoice(locale), label: locale === "ko" ? "Free로 계속할게요" : "Continue with Free" }];
}

export function planWaitChoices(locale: Locale): ChoiceDef[] {
  const c = planCopy(locale);
  return [
    { id: PLAN_IDS.check, label: c.checkNow, keywords: ["확인", "check", "now"], primary: true },
    { id: PLAN_IDS.again, label: c.pickAgain, keywords: ["다시", "again", "other", "다른"] },
    { ...freeChoice(locale), label: locale === "ko" ? "Free로 계속할게요" : "Continue with Free" },
  ];
}
