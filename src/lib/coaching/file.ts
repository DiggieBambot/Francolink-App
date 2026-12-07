// Everything the coach's student file shows about a student's life on
// FrancoLink outside coaching: study activity, level checks, AI tutor use,
// homework, other lessons. Read-only, service role, one round of queries.

import type { SupabaseClient } from "@supabase/supabase-js";

export interface Activity {
  plan: string | null;
  planSource: string | null;
  lastSeen: string | null;
  xp: number | null;
  streak: number | null;
  longestStreak: number | null;
  timezone: string | null;
  placementLevel: string | null;
  levelChecks: { level: string | null; at: string; kind: string }[];
  lessonsDone: number;
  lessonsDone30: number;
  studyMinutes30: number;
  activeDays30: number;
  aiMinutes7: number;
  aiMinutes30: number;
  corrections90: number;
  topCorrectionTags: { tag: string; n: number }[];
  homeworkSubmitted: number;
  homeworkReviewed: number;
  reviewCards: number;
  otherLessonsDone: number;
  otherLessonsNext: string | null;
}

const DAY = 86_400_000;

export async function loadActivity(db: SupabaseClient, userId: string): Promise<Activity> {
  const now = Date.now();
  const d7 = new Date(now - 7 * DAY).toISOString().slice(0, 10);
  const d30 = new Date(now - 30 * DAY).toISOString();
  const d90 = new Date(now - 90 * DAY).toISOString();

  const [u, langs, checks, lessonsAll, lessons30, act, ai, corr, hw, deck, other, otherNext] = await Promise.all([
    db
      .from("users")
      .select("subscription_plan, subscription_source, last_seen_at, total_xp, current_streak, longest_streak, timezone")
      .eq("id", userId)
      .maybeSingle(),
    db.from("user_languages").select("placement_level").eq("user_id", userId).eq("language_code", "fr").maybeSingle(),
    db
      .from("level_test_attempts")
      .select("measured_level, completed_at, kind")
      .eq("user_id", userId)
      .eq("language_code", "fr")
      .eq("status", "completed")
      .order("completed_at", { ascending: false })
      .limit(6),
    db.from("lesson_progress").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("status", "COMPLETED"),
    db.from("lesson_progress").select("time_spent_seconds").eq("user_id", userId).eq("status", "COMPLETED").gte("completed_at", d30),
    db.from("user_activity").select("occurred_at").eq("user_id", userId).gte("occurred_at", d30).limit(5000),
    db.from("ai_tutor_time_usage").select("day, plan_seconds, extra_seconds").eq("user_id", userId).gte("day", d30.slice(0, 10)),
    db.from("ai_tutor_corrections").select("tag").eq("user_id", userId).gte("created_at", d90).limit(2000),
    db.from("homework_submissions").select("status").eq("student_id", userId),
    db.from("review_deck_lesson_imports").select("cards_added").eq("user_id", userId),
    db
      .from("bookings")
      .select("id", { count: "exact", head: true })
      .eq("student_id", userId)
      .eq("status", "completed")
      .is("coaching_student_id", null),
    db
      .from("bookings")
      .select("starts_at")
      .eq("student_id", userId)
      .eq("status", "confirmed")
      .is("coaching_student_id", null)
      .gte("starts_at", new Date(now).toISOString())
      .order("starts_at")
      .limit(1)
      .maybeSingle(),
  ]);

  const tags = new Map<string, number>();
  for (const c of corr.data ?? []) {
    const t = (c.tag as string | null)?.trim();
    if (t) tags.set(t, (tags.get(t) ?? 0) + 1);
  }
  const aiRows = ai.data ?? [];
  const secs = (r: { plan_seconds: number; extra_seconds: number }) => (r.plan_seconds || 0) + (r.extra_seconds || 0);
  const ur = u.data as Record<string, unknown> | null;

  return {
    plan: (ur?.subscription_plan as string) ?? null,
    planSource: (ur?.subscription_source as string) ?? null,
    lastSeen: (ur?.last_seen_at as string) ?? null,
    xp: (ur?.total_xp as number) ?? null,
    streak: (ur?.current_streak as number) ?? null,
    longestStreak: (ur?.longest_streak as number) ?? null,
    timezone: (ur?.timezone as string) ?? null,
    placementLevel: (langs.data?.placement_level as string) ?? null,
    levelChecks: (checks.data ?? []).map((c) => ({ level: c.measured_level, at: c.completed_at, kind: c.kind })),
    lessonsDone: lessonsAll.count ?? 0,
    lessonsDone30: (lessons30.data ?? []).length,
    studyMinutes30: Math.round((lessons30.data ?? []).reduce((s, r) => s + (r.time_spent_seconds || 0), 0) / 60),
    activeDays30: new Set((act.data ?? []).map((r) => String(r.occurred_at).slice(0, 10))).size,
    aiMinutes7: Math.round(aiRows.filter((r) => r.day >= d7).reduce((s, r) => s + secs(r), 0) / 60),
    aiMinutes30: Math.round(aiRows.reduce((s, r) => s + secs(r), 0) / 60),
    corrections90: (corr.data ?? []).length,
    topCorrectionTags: [...tags.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([tag, n]) => ({ tag, n })),
    homeworkSubmitted: (hw.data ?? []).length,
    homeworkReviewed: (hw.data ?? []).filter((h) => h.status === "reviewed").length,
    reviewCards: (deck.data ?? []).reduce((s, r) => s + (r.cards_added || 0), 0),
    otherLessonsDone: other.count ?? 0,
    otherLessonsNext: (otherNext.data?.starts_at as string) ?? null,
  };
}

export interface TimelineEvent {
  at: string;
  kind: "application" | "decision" | "payment" | "intake" | "session" | "score" | "note" | "task" | "level";
  text: string;
}
