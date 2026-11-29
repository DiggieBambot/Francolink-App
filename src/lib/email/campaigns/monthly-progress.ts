// Monthly progress email: congratulates (or gently encourages) each student on
// their month and invites them to the monthly level check, whose result
// becomes their level (src/lib/level-test).
//
// Sent once per calendar month, early in the month, by
// src/app/api/cron/monthly-progress/route.ts.

import { emailShell, escapeHtml, APP_URL } from "@/lib/email/shell";

export const CAMPAIGN = "monthly-progress";

export interface MonthlySignals {
  firstName: string;
  /** Language code ("fr") and display name ("French"). */
  langCode: string;
  lang: string;
  /** Name of the month just finished, e.g. "November". */
  monthName: string;
  lessonsThisMonth: number;
  streak: number;
  level: string | null;
  /** True when the level check is open (none taken in the last ~25 days). */
  levelCheckOpen: boolean;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export function levelCheckUrl(langCode: string): string {
  return `${APP_URL}/student/level-check?lang=${encodeURIComponent(langCode)}&utm_source=email&utm_campaign=${CAMPAIGN}`;
}

export function render(s: MonthlySignals, unsubscribeUrl?: string): RenderedEmail {
  const name = escapeHtml(s.firstName);
  const lang = escapeHtml(s.lang);
  const month = escapeHtml(s.monthName);
  const n = s.lessonsThisMonth;
  const active = n > 0;
  const lessons = `${n} lesson${n === 1 ? "" : "s"}`;

  const subject = active
    ? `${s.firstName}, your ${s.monthName} in ${s.lang}: ${lessons} done 🎉`
    : `A fresh month for your ${s.lang}, ${s.firstName}`;

  const paras: string[] = [];
  if (active) {
    paras.push(
      `Congratulations! In ${month} you completed <b>${lessons}</b> in ${lang}${s.streak >= 2 ? ` and you're on a <b>${s.streak}-day streak</b>` : ""}. That's real progress, and it adds up faster than it feels.`
    );
  } else {
    paras.push(
      `${month} got busy. That happens to everyone. A new month is a good moment to pick ${lang} back up, and even one short lesson a week keeps it alive.`
    );
  }

  if (s.levelCheckOpen) {
    paras.push(
      `Your <b>monthly level check</b> is ready: 20 questions, about 10 minutes, with grammar, vocabulary, reading and listening.${s.level ? ` You're at <b>${escapeHtml(s.level)}</b> right now.` : ""} If you've moved up, your lessons and Léon, your AI tutor, move up with you.`
    );
    paras.push(`The questions are new each month, so it's a fair check of where you are today.`);
  } else {
    paras.push(
      `You took a level check recently${s.level ? ` (you're at <b>${escapeHtml(s.level)}</b>)` : ""}, so the next one opens later this month. For now, keep going with your lessons.`
    );
  }

  const ctaText = s.levelCheckOpen ? "Take my level check" : `Continue my ${s.lang}`;
  const ctaHref = s.levelCheckOpen ? levelCheckUrl(s.langCode) : `${APP_URL}/dashboard`;

  const bodyHtml = paras.map((p) => `<p style="margin:0 0 16px 0;font-size:16px;">${p}</p>`).join("");
  const text = `Hi ${s.firstName},\n\n${paras.map((p) => p.replace(/<[^>]+>/g, "")).join("\n\n")}\n\n${ctaText}: ${ctaHref}`;
  return {
    subject,
    html: emailShell({ firstName: name, bodyHtml, ctaHref, ctaText, unsubscribeUrl, unsubscribeLabel: "Unsubscribe from these emails" }),
    text,
  };
}
