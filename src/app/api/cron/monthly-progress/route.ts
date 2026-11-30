// Monthly progress email cron. Triggered HOURLY by an external scheduler
// (.github/workflows/monthly-progress-cron.yml), like the engagement cron.
// Each student gets one email per calendar month, at ~10am local time on the
// 1st (days 2–3 catch anyone a failed run missed): congratulations on the
// month just finished (or gentle encouragement if it was quiet) plus a link to
// the monthly level check.
//
// Query params:
//   ?dry=1                  — who WOULD get what (ignores the local-time gate), send nothing
//   ?preview=1&lang=fr&lessons=6&open=1 — render the email in the browser (no auth)
//   ?test=me@x.io&lang=fr   — send one real email to a test address
//   ?limit=300              — cap sends this run

import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { sendCampaignEmail } from "@/lib/email/send";
import { unsubscribeUrl } from "@/lib/email/link-token";
import { languageName } from "@/lib/email/campaigns/learning-tips";
import { CAMPAIGN, render, type MonthlySignals } from "@/lib/email/campaigns/monthly-progress";
import { getMonthlyCheckin } from "@/lib/monthly-checkin/server";
import { MONTHLY_COOLDOWN_DAYS } from "@/lib/level-test/engine";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

const DAY = 86400_000;
const TARGET_HOUR = 10;
const SEND_DAYS = new Set([1, 2, 3]);
/** New sign-ups get the drip campaign first; their first monthly email waits. */
const MIN_ACCOUNT_AGE_DAYS = 21;

function authorized(req: Request): boolean {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
  return (
    (!!process.env.CRON_SECRET && token === process.env.CRON_SECRET) ||
    (!!process.env.SUPABASE_SERVICE_ROLE_KEY && token === process.env.SUPABASE_SERVICE_ROLE_KEY)
  );
}

function isTestAccount(email: string | null | undefined): boolean {
  const e = (email || "").toLowerCase();
  if (!e.includes("@")) return true;
  if (/\.(test|local)$/.test(e) || e.endsWith("@example.com")) return true;
  if (/^test\d*@/.test(e)) return true;
  if (e.endsWith("@demo.francolink.net")) return true; // filming accounts
  return false;
}

/** Local date parts for a timezone; null for an invalid zone. */
function localParts(tz: string | null | undefined, at = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz || "UTC", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", hourCycle: "h23",
    }).formatToParts(at);
    const get = (t: string) => parseInt(parts.find((p) => p.type === t)?.value || "0", 10);
    return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour") };
  } catch {
    return null;
  }
}

/** Ledger step for a local month: 202612 etc. (UNIQUE(user, campaign, step) dedupes). */
const stepFor = (year: number, month: number) => year * 100 + month;

function previousMonthName(year: number, month: number): string {
  const d = new Date(Date.UTC(month === 1 ? year - 1 : year, month === 1 ? 11 : month - 2, 15));
  return d.toLocaleString("en-US", { month: "long", timeZone: "UTC" });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const dry = url.searchParams.get("dry") === "1";
  const testEmail = url.searchParams.get("test") || undefined;
  const limit = Number(url.searchParams.get("limit")) || 300;

  // --- Browser preview ------------------------------------------------------
  if (url.searchParams.get("preview")) {
    const code = url.searchParams.get("lang") || "fr";
    const now = localParts("UTC")!;
    const m = render({
      firstName: "Alex", langCode: code, lang: languageName(code), monthName: previousMonthName(now.year, now.month),
      lessonsThisMonth: Number(url.searchParams.get("lessons") ?? 6), streak: 4, level: "A2",
      levelCheckOpen: url.searchParams.get("open") !== "0",
    });
    return new NextResponse(m.html, { headers: { "content-type": "text/html; charset=utf-8" } });
  }

  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const s = createServiceClient();

  // --- Test send ------------------------------------------------------------
  if (testEmail) {
    const code = url.searchParams.get("lang") || "fr";
    const now = localParts("UTC")!;
    const m = render({
      firstName: testEmail.split("@")[0], langCode: code, lang: languageName(code), monthName: previousMonthName(now.year, now.month),
      lessonsThisMonth: 6, streak: 4, level: "A2", levelCheckOpen: true,
    });
    const id = await sendCampaignEmail({ to: testEmail, subject: m.subject, html: m.html, text: m.text });
    return NextResponse.json({ ok: true, sentTo: testEmail, resendId: id });
  }

  // --- Real run -------------------------------------------------------------
  const nowMs = Date.now();
  const { data: users, error } = await s
    .from("users")
    .select("id, email, name, learning_language, current_streak, timezone, created_at, placement_test_level")
    .eq("role", "USER")
    .eq("is_active", true)
    .eq("email_marketing_opt_out", false)
    .not("email", "is", null)
    .lte("created_at", new Date(nowMs - MIN_ACCOUNT_AGE_DAYS * DAY).toISOString());
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Who is due this run (local 1st–3rd of the month, 10am; any time in dry-run).
  const due: { u: NonNullable<typeof users>[number]; step: number; monthName: string }[] = [];
  let skippedTest = 0, skippedTime = 0;
  for (const u of users || []) {
    if (isTestAccount(u.email)) { skippedTest++; continue; }
    const lp = localParts(u.timezone);
    if (!lp) { skippedTime++; continue; }
    if (!dry && !(SEND_DAYS.has(lp.day) && lp.hour === TARGET_HOUR)) { skippedTime++; continue; }
    due.push({ u, step: stepFor(lp.year, lp.month), monthName: previousMonthName(lp.year, lp.month) });
  }
  const ids = due.map((d) => d.u.id);
  if (ids.length === 0) {
    return NextResponse.json({ ok: true, campaign: CAMPAIGN, mode: dry ? "dry-run" : "live", sent: 0, skippedTest, skippedTime });
  }

  const since30 = new Date(nowMs - 30 * DAY).toISOString();
  const sinceCooldown = new Date(nowMs - MONTHLY_COOLDOWN_DAYS * DAY).toISOString();
  const [{ data: ledger }, { data: progress }, { data: langs }, { data: attempts }] = await Promise.all([
    s.from("email_campaign_sends").select("user_id, step").eq("campaign", CAMPAIGN).in("user_id", ids),
    s.from("lesson_progress").select("user_id").eq("status", "COMPLETED").gte("completed_at", since30).in("user_id", ids),
    s.from("user_languages").select("user_id, language_code, placement_level, placement_taken_at").in("user_id", ids),
    s.from("level_test_attempts").select("user_id, language_code").eq("status", "completed").gte("completed_at", sinceCooldown).in("user_id", ids),
  ]);
  const alreadySent = new Set((ledger || []).map((r) => `${r.user_id}:${r.step}`));
  const lessonsBy = new Map<string, number>();
  for (const r of progress || []) lessonsBy.set(r.user_id, (lessonsBy.get(r.user_id) || 0) + 1);
  const langRow = new Map((langs || []).map((r) => [`${r.user_id}:${r.language_code}`, r]));
  const testedRecently = new Set((attempts || []).map((r) => `${r.user_id}:${r.language_code}`));

  let sent = 0, failed = 0, skippedDup = 0;
  const planned: { to: string; lang: string; lessons: number; levelCheckOpen: boolean }[] = [];

  for (const { u, step, monthName } of due) {
    if (sent >= limit) break;
    if (alreadySent.has(`${u.id}:${step}`)) { skippedDup++; continue; }
    const code = u.learning_language || "fr";
    const ul = langRow.get(`${u.id}:${code}`);
    const placedRecently = !!ul?.placement_taken_at && new Date(ul.placement_taken_at).getTime() > nowMs - MONTHLY_COOLDOWN_DAYS * DAY;
    const sig: MonthlySignals = {
      firstName: (u.name || u.email.split("@")[0]).split(/\s+/)[0],
      langCode: code,
      lang: languageName(code),
      monthName,
      lessonsThisMonth: lessonsBy.get(u.id) || 0,
      streak: u.current_streak || 0,
      level: ul?.placement_level || u.placement_test_level || null,
      levelCheckOpen: !testedRecently.has(`${u.id}:${code}`) && !placedRecently,
    };
    if (dry) { planned.push({ to: u.email, lang: code, lessons: sig.lessonsThisMonth, levelCheckOpen: sig.levelCheckOpen }); continue; }

    const unsub = unsubscribeUrl(u.id, CAMPAIGN);
    const m = render(sig, unsub);
    try {
      // Claim the ledger row first so a parallel run can't double-send.
      const { error: insErr } = await s.from("email_campaign_sends").insert({ user_id: u.id, campaign: CAMPAIGN, step });
      if (insErr) { if (insErr.message.includes("duplicate")) { skippedDup++; continue; } throw insErr; }
      const resendId = await sendCampaignEmail({ to: u.email, subject: m.subject, html: m.html, text: m.text, unsubscribeUrl: unsub });
      await s.from("email_campaign_sends").update({ resend_id: resendId }).eq("user_id", u.id).eq("campaign", CAMPAIGN).eq("step", step);
      sent++;
      // Same moment in the app: the level-check to-do in the bell, with a push.
      await getMonthlyCheckin(u.id);
    } catch (e) {
      failed++;
      // Release the claim so the next hourly run can retry.
      await s.from("email_campaign_sends").delete().eq("user_id", u.id).eq("campaign", CAMPAIGN).eq("step", step).is("resend_id", null);
      console.error(`[monthly-progress] failed for ${u.email}:`, (e as Error).message);
    }
  }

  return NextResponse.json({
    ok: true, campaign: CAMPAIGN, mode: dry ? "dry-run" : "live",
    sent, failed, skippedDup, skippedTest, skippedTime,
    ...(dry ? { planned } : {}),
  });
}
