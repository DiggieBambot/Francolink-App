// src/lib/monthly-checkin/server.ts
//
// The in-app side of the monthly check-in (the email is the cron in
// /api/cron/monthly-progress):
//
//   • a congratulations popup on the first dashboard visit of the month, with
//     what the student did last month and a way into the level check;
//   • a "to-do" notification in the bell (plus a push) asking them to take the
//     monthly level check. It is marked read when they finish the check, so it
//     stays in the bell as something left to do until then.
//
// Runs for every student, email opt-outs included, because it lives in the app.

import { createServiceClient } from "@/lib/supabase/service";
import { getLevelStatus } from "@/lib/level-test/server";
import { isLangCode } from "@/lib/level-test/bank";
import { sendPush } from "@/lib/notifications/push";

import { CHECKIN_NOTIFICATION_TYPE } from "./constants";

export { CHECKIN_NOTIFICATION_TYPE };
/** The popup only greets students in the first days of a month. */
const POPUP_DAYS = 10;

const LANGUAGE_NAMES: Record<string, string> = { fr: "French", es: "Spanish", de: "German", en: "English" };

export interface MonthlyCheckin {
  /** "2026-12": the month being greeted; the popup's "seen" key. */
  monthKey: string;
  /** Name of the month just finished, e.g. "November". */
  lastMonthName: string;
  firstName: string;
  langCode: string;
  langName: string;
  lessonsLastMonth: number;
  wordsReviewed: number;
  streak: number;
  level: string | null;
  levelCheckOpen: boolean;
  /** When the check opens again, if it is not open now. */
  levelCheckOpensAt: string | null;
  showPopup: boolean;
}

/** Year, month (1–12) and day in the student's timezone. */
function localDate(tz: string | null | undefined) {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz || "UTC", year: "numeric", month: "numeric", day: "numeric",
    }).formatToParts(new Date());
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    return { year: get("year"), month: get("month"), day: get("day") };
  } catch {
    const d = new Date();
    return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
  }
}

/**
 * Builds this month's check-in for a student and makes sure the level-check
 * to-do exists in their bell. Best-effort: returns null on any failure so the
 * dashboard still renders.
 */
export async function getMonthlyCheckin(userId: string): Promise<MonthlyCheckin | null> {
  try {
    const s = createServiceClient();
    const { data: u } = await s
      .from("users")
      .select("name, email, role, learning_language, current_streak, timezone, created_at")
      .eq("id", userId)
      .maybeSingle();
    if (!u || (u.role && u.role !== "USER")) return null;

    const { year, month, day } = localDate(u.timezone);
    const monthKey = `${year}-${String(month).padStart(2, "0")}`;
    // Month boundaries, approximated in UTC: close enough for a monthly recap.
    const monthStart = new Date(Date.UTC(year, month - 1, 1));
    const lastMonthStart = new Date(Date.UTC(month === 1 ? year - 1 : year, month === 1 ? 11 : month - 2, 1));
    const lastMonthName = lastMonthStart.toLocaleString("en-US", { month: "long", timeZone: "UTC" });

    // Someone who joined this month has no "last month" to celebrate.
    const joinedThisMonth = u.created_at && new Date(u.created_at) >= monthStart;

    const langCode = isLangCode(u.learning_language) ? u.learning_language : "fr";
    const [status, lessons, reviewed] = await Promise.all([
      getLevelStatus(userId, langCode, s),
      s.from("lesson_progress").select("id", { count: "exact", head: true })
        .eq("user_id", userId).eq("status", "COMPLETED")
        .gte("completed_at", lastMonthStart.toISOString()).lt("completed_at", monthStart.toISOString()),
      // Cards reviewed at least once; a rough "words you kept" figure.
      s.from("ai_tutor_saved_phrases").select("id", { count: "exact", head: true })
        .eq("user_id", userId).gt("reps", 0),
    ]);

    const levelCheckOpen = status.placed && !status.nextAvailableAt;
    const checkin: MonthlyCheckin = {
      monthKey,
      lastMonthName,
      firstName: (u.name || (u.email || "").split("@")[0] || "there").split(/\s+/)[0],
      langCode,
      langName: LANGUAGE_NAMES[langCode] ?? "French",
      lessonsLastMonth: lessons.count ?? 0,
      wordsReviewed: reviewed.count ?? 0,
      streak: u.current_streak || 0,
      level: status.level,
      levelCheckOpen,
      levelCheckOpensAt: status.nextAvailableAt,
      showPopup: !joinedThisMonth && day <= POPUP_DAYS,
    };

    if (levelCheckOpen && !joinedThisMonth) {
      await ensureLevelCheckTodo(s, userId, checkin, monthStart);
    }
    return checkin;
  } catch (e) {
    console.error("[monthly-checkin]", (e as Error).message);
    return null;
  }
}

type Svc = ReturnType<typeof createServiceClient>;

/** One level-check to-do per student per month, with a push the first time. */
async function ensureLevelCheckTodo(s: Svc, userId: string, c: MonthlyCheckin, monthStart: Date) {
  const { count } = await s
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("type", CHECKIN_NOTIFICATION_TYPE)
    .gte("created_at", monthStart.toISOString());
  if ((count ?? 0) > 0) return;

  const title = `To do: your ${c.lastMonthName} level check`;
  const body = c.level
    ? `10 minutes to see if you've moved past ${c.level} in ${c.langName}.`
    : `10 minutes to see where your ${c.langName} is now.`;
  const url = `/student/level-check?lang=${c.langCode}`;

  const { error } = await s.from("notifications").insert({
    user_id: userId, type: CHECKIN_NOTIFICATION_TYPE, title, body, url,
  });
  if (error) throw error;
  await sendPush(userId, { title, body, deeplink: url, tag: CHECKIN_NOTIFICATION_TYPE });
}
