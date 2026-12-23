"use client";
import { UpgradeCta } from "@/components/UpgradeCta";
import { ownerRemedyOf } from "@shared/owner-remedy";

/** A failure whose cause is the person's own account or setting (shared/owner-remedy.ts), not a defect of the app: it is said in plain words, never offered as a defect report. */
export const isOwnerRemedy = (code: string | null | undefined): boolean => ownerRemedyOf(code) !== null;

/** The cause of such a failure in one line; an empty credit balance also carries the way to fill it. */
export function OwnerRemedyLine({ code, locale }: { code: string; locale: "ko" | "en" }) {
  const words = ownerRemedyOf(code)?.words[locale];
  if (!words) return null;
  if (code === "insufficient_credits") return <div data-owner-remedy={code}><UpgradeCta message={words} buttonLabel={locale === "ko" ? "충전하기" : "Get credits"} /></div>;
  return <p role="status" data-owner-remedy={code} style={{ margin: 0, fontSize: 12, color: "var(--muted-deep)", lineHeight: 1.5 }}>{words}</p>;
}
