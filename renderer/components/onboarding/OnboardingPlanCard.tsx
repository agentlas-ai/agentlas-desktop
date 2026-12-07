"use client";

import { useRef, type KeyboardEvent } from "react";
import type { BillingPlanOffer } from "@/lib/types";
import { PRICING_PAGE_URL } from "@/lib/plan-picker";
import type { Locale } from "@/lib/onboarding-flow";
import { RECOMMENDED_PLAN, formatMoney, planCopy, planLineText, trialApplies, type PaywallTrial } from "@/lib/onboarding-plan";
import styles from "./OnboardingPlanCard.module.css";

const SITE = PRICING_PAGE_URL.replace(/\/pricing$/, "");
const LEGAL_LINKS = { manage: `${SITE}/account`, terms: `${SITE}/docs/legal/terms`, privacy: `${SITE}/docs/legal/privacy`, refund: `${SITE}/docs/legal/refund` } as const;

export function openExternal(url: string): void {
  window.open(url, "_blank", "noopener,noreferrer");
}

/**
 * The plans, the trial schedule (only for a real server-side trial offer) and the subscription terms, as one card in a
 * chat bubble. Buttons (buy / free) are the chat's own chips, drawn by the caller under this card.
 */
export function OnboardingPlanCard({
  locale, paid, hasFree, trial, selected, active, onSelect,
}: {
  locale: Locale;
  paid: BillingPlanOffer[];
  /** The catalog has a Free plan (its basic AI usage is then mentioned). */
  hasFree: boolean;
  trial: PaywallTrial | null;
  selected: string;
  active: boolean;
  onSelect: (planId: string) => void;
}) {
  const c = planCopy(locale);
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const current = paid.find((plan) => plan.id === selected) ?? paid[0];
  if (!current) return null;
  const withTrial = trialApplies(trial, current.id) && trial;
  const price = formatMoney(locale, current.priceMonthly);

  const onKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = paid.length - 1;
    let next = index;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") next = index === last ? 0 : index + 1;
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft") next = index === 0 ? last : index - 1;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = last;
    else return;
    event.preventDefault();
    const target = paid[next];
    if (!target) return;
    onSelect(target.id);
    refs.current[target.id]?.focus();
  };

  const link = (url: string, label: string) => (
    <a key={url} className={styles.link} href={url} target="_blank" rel="noreferrer noopener" onClick={(event) => { event.preventDefault(); openExternal(url); }}>{label}</a>
  );

  return (
    <>
      <strong data-onboarding-plan-title>{withTrial ? c.titleTrial(withTrial.days) : c.titleChoose}</strong>
      <div className={styles.plans} role="radiogroup" aria-label={c.titleChoose}>
        {paid.map((plan, index) => {
          const checked = plan.id === current.id;
          return (
            <button
              key={plan.id}
              ref={(node) => { refs.current[plan.id] = node; }}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={checked ? 0 : -1}
              disabled={!active}
              className={styles.plan}
              data-plan={plan.id}
              onClick={() => onSelect(plan.id)}
              onKeyDown={(event) => onKey(event, index)}
            >
              <span className={styles.radio} aria-hidden="true" />
              <span className={styles.planBody}>
                <span className={styles.planName}>
                  {plan.name}
                  {plan.id === RECOMMENDED_PLAN && <span className={styles.tag}>{c.recommended}</span>}
                  {plan.id === RECOMMENDED_PLAN && trial && <span className={styles.tagSoft}>{c.trialTag(trial.days)}</span>}
                </span>
                <span className={styles.planLine}>{planLineText(locale, plan)}</span>
              </span>
              <span className={styles.price}><strong>{formatMoney(locale, plan.priceMonthly)}</strong><span>{c.perMonth}</span></span>
            </button>
          );
        })}
      </div>
      <p className={styles.note} data-paywall-free-note>{c.freeNote(hasFree)}</p>
      {withTrial && (
        <section className={styles.block} aria-label={c.scheduleTitle} data-paywall-schedule>
          <h3>{c.scheduleTitle}</h3>
          <ul className={styles.schedule}>
            <li><b>{c.sToday}</b><span>{withTrial.requiresPaymentMethod ? c.sTodayCard(formatMoney(locale, 0)) : c.sTodayNoCard}</span></li>
            <li><b>{c.sEnd(withTrial.days)}</b><span>{withTrial.requiresPaymentMethod ? c.sEndCharge(price) : c.sEndNoCard}</span></li>
            {withTrial.requiresPaymentMethod && <li><b>{c.sCancel}</b><span>{c.sCancelText(withTrial.days)}</span></li>}
          </ul>
        </section>
      )}
      <section className={styles.block} aria-label={c.legalTitle} data-paywall-legal>
        <h3>{c.legalTitle}</h3>
        <p className={styles.legalBody}>{c.legalBody}</p>
        <div className={styles.links}>
          {link(LEGAL_LINKS.manage, c.lManage)}
          {link(LEGAL_LINKS.terms, c.lTerms)}
          {link(LEGAL_LINKS.privacy, c.lPrivacy)}
          {link(LEGAL_LINKS.refund, c.lRefund)}
        </div>
      </section>
    </>
  );
}
