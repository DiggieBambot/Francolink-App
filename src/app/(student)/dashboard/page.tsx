// src/app/(student)/dashboard/page.tsx

import { createClient } from "@/lib/supabase/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import {
  Flame,
  Zap,
  BookOpen,
  TrendingUp,
  Brain,
  Users,
  Video,
  MessageSquare,
  ExternalLink,
  ArrowRight,
  Trophy,
  Target,
  Plus,
} from "lucide-react";
import { StatsCard } from "@/components/dashboard/stats-card";
import { ContinueLearning } from "@/components/dashboard/continue-learning";
import { DailyGoal } from "@/components/dashboard/daily-goal";
import { CourseCard } from "@/components/dashboard/course-card";
import { StreakCard } from "@/components/dashboard/streak-card";
import { MonthlyCheckinPopup } from "@/components/dashboard/monthly-checkin-popup";
import { getMonthlyCheckin } from "@/lib/monthly-checkin/server";
import { ReviewDeckCard } from "@/components/dashboard/review-deck-card";
import { countDueCards } from "@/lib/review-deck/from-lessons";
import { DailyLessonLimit } from "@/components/dashboard/daily-lesson-limit";
import { JoinTutorCode } from "@/components/dashboard/join-tutor-code";
import { findTutorUrl } from "@/lib/site/find-tutor";
import { BookClassButton } from "@/components/dashboard/book-class-button";
import { SubscribePrompt } from "@/components/dashboard/subscribe-prompt";
import { PlanCard } from "@/components/dashboard/plan-card";
import { TrackOnce } from "@/components/analytics/track-once";
import { UpcomingClasses } from "@/components/dashboard/upcoming-classes";
import { getUpcomingClasses } from "@/lib/booking/upcoming";
import { tutorBookingLinks } from "@/lib/booking/book-link";
import { hasActivePlan } from "@/lib/credits/plans";
import { creditBalance } from "@/lib/credits/ledger";
import { formatNumber } from "@/lib/utils";
import { getLessonUsage } from "@/lib/utils/lesson-limits";
import { getSettingsByCategory } from "@/lib/config/settings";
import { langSlug, LANGUAGE_INFO } from "@/lib/utils/language";
import Link from "next/link";

function calculateCurrentLevel(completedLessons: any[]): string {
  if (!completedLessons || completedLessons.length === 0) return "A1";

  const levelOrder = ["A1", "A2", "B1", "B2", "C1", "C2"];
  let highestLevel = "A1";

  for (const lesson of completedLessons) {
    const level = lesson.lessons?.units?.courses?.level;
    if (level && levelOrder.indexOf(level) > levelOrder.indexOf(highestLevel)) {
      highestLevel = level;
    }
  }

  return highestLevel;
}

export default async function DashboardPage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: profile } = await supabase
    .from("users")
    .select("*")
    .eq("id", user?.id)
    .single();

  // Prices come from the admin pricing settings, so the dashboard card and the
  // pricing page can never quote different numbers.
  const pricing = await getSettingsByCategory("pricing");
  const planPrices = {
    premiumMonthly: Number(pricing.premium_monthly_price ?? 7.99),
    premiumYearly: Number(pricing.premium_yearly_price ?? 59.99),
    premiumPlusMonthly: Number(pricing.premium_plus_monthly_price ?? 14.99),
    premiumPlusYearly: Number(pricing.premium_plus_yearly_price ?? 119.99),
  };

  // Get user's learning language (default to French for backwards compatibility)
  const userLanguage = profile?.learning_language || "fr";
  const languageInfo = LANGUAGE_INFO[userLanguage] || LANGUAGE_INFO.fr;
  const userLanguageSlug = langSlug(userLanguage);

  // Get per-language placement info for the active language
  const { data: activeLangData } = await supabase
    .from("user_languages")
    .select("placement_taken, placement_level")
    .eq("user_id", user?.id)
    .eq("language_code", userLanguage)
    .single();

  // A student can have multiple teachers. Their teachers are the active
  // tutor_students connections. Cross-user reads need the service client (RLS
  // blocks a student from selecting a tutor's row).
  const svc = createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );
  let teachers: { id: string; name: string | null; email: string | null; avatar_url: string | null; tutor_plan: string | null }[] = [];
  if (user?.id) {
    const { data: links } = await svc
      .from("tutor_students")
      .select("tutor_id")
      .eq("student_id", user.id)
      .eq("status", "active");
    const tutorIds = (links || []).map((l) => l.tutor_id).filter((id) => id && id !== user.id);
    if (tutorIds.length > 0) {
      const { data: rows } = await svc
        .from("users")
        .select("id, name, email, avatar_url, tutor_plan")
        .in("id", tutorIds);
      // Put the first-touch (commission) teacher first, if present.
      teachers = (rows || []).sort((a) =>
        a.id === profile?.referred_by_tutor_id ? -1 : 1
      );
    }
  }
  const tutor = teachers[0] || null;

  // Each teacher's "Book a lesson" goes to their public slot picker (the paid
  // flow). A connected student with no plan, no credits and no lesson yet also
  // gets a first-lesson prompt — connecting to a tutor costs nothing, so
  // without it nothing on this page leads to a lesson. Best-effort: a failure
  // here only hides the prompt / falls back to the request form.
  let bookLinks = new Map<string, string>();
  let needsFirstLesson = false;
  // Computed for every student, not only those with a teacher: a student a
  // teacher brought in for self-study (whose teacher may not take bookings
  // here) still gets a way to a live lesson — see the generic card below.
  if (user?.id) {
    try {
      const [links, planActive, balance, { count: lessonCount }] = await Promise.all([
        teachers.length > 0
          ? tutorBookingLinks(teachers.map((t) => t.id))
          : Promise.resolve(new Map<string, string>()),
        hasActivePlan(user.id),
        creditBalance(user.id),
        svc
          .from("bookings")
          .select("id", { count: "exact", head: true })
          .eq("student_id", user.id)
          .not("status", "in", "(pending_payment,expired)"),
      ]);
      bookLinks = links;
      needsFirstLesson = !planActive && balance <= 0 && (lessonCount ?? 0) === 0;
    } catch (e) {
      console.error("[dashboard] booking links failed", e);
    }
  }
  const firstLessonTutor = needsFirstLesson
    ? teachers.find((t) => bookLinks.has(t.id)) || null
    : null;

  // Best-effort: a missing table just hides the review banner.
  const reviewsDue = user ? await countDueCards(supabase, user.id).catch(() => 0) : 0;

  const { data: completedLessons } = await supabase
    .from("lesson_progress")
    .select(
      `
      id,
      status,
      lessons:lesson_id (
        id,
        title,
        units:unit_id (
          courses:course_id (
            id,
            level
          )
        )
      )
    `
    )
    .eq("user_id", user?.id)
    .eq("status", "COMPLETED");

  const currentLevel = calculateCurrentLevel(completedLessons || []);
  const lessonsCompleted = completedLessons?.length || 0;

  const { data: enrollments } = await supabase
    .from("enrollments")
    .select(
      `
      *,
      courses:course_id (
        id,
        title,
        slug,
        level,
        total_lessons,
        languages:language_id (
          name,
          flag_emoji
        )
      )
    `
    )
    .eq("user_id", user?.id);

  const usage = await getLessonUsage(supabase, user?.id || "");

  const stats = {
    streak: profile?.current_streak || 0,
    longestStreak: profile?.longest_streak || 0,
    lastActivityDate: profile?.last_activity_date || null,
    totalXp: profile?.total_xp || 0,
    lessonsCompleted: lessonsCompleted,
    currentLevel: activeLangData?.placement_level || profile?.placement_test_level || currentLevel,
  };

  // Course cards come from the published courses for the learner's language,
  // with progress counted from their completed lessons. Enrollments are never
  // written, so building the cards from them always fell through to a
  // placeholder showing 0% however many lessons had been done.
  const completedByCourse = new Map<string, number>();
  for (const row of completedLessons || []) {
    const courseId = (row as any).lessons?.units?.courses?.id;
    if (courseId) completedByCourse.set(courseId, (completedByCourse.get(courseId) || 0) + 1);
  }

  const { data: languageCourses } = await supabase
    .from("courses")
    .select(
      "id, title, slug, level, units ( order_index, lessons ( id, title, slug, order_index, estimated_minutes ) )"
    )
    .like("slug", `${userLanguageSlug}-%`)
    .eq("is_published", true)
    .order("level");

  const courses = (languageCourses || [])
    .map((c: any) => {
      const totalLessons = (c.units || []).reduce(
        (n: number, u: any) => n + (u.lessons?.length || 0),
        0
      );
      const completed = Math.min(completedByCourse.get(c.id) || 0, totalLessons);
      return {
        id: c.slug,
        title: c.title,
        flag: languageInfo.flag,
        level: c.level,
        progress: totalLessons > 0 ? Math.round((completed / totalLessons) * 100) : 0,
        totalLessons,
        completedLessons: completed,
      };
    })
    // Levels they've started, plus the one they're on now.
    .filter((c) => c.completedLessons > 0 || c.level === String(stats.currentLevel).toUpperCase());

  // "Continue Learning": the course at their current level, and the first
  // lesson in it they haven't completed. Without this the card fell back to a
  // hardcoded "Getting Started" at 0%.
  const completedIds = new Set(
    (completedLessons || []).map((r: any) => r.lessons?.id).filter(Boolean)
  );
  const byOrder = (a: any, b: any) => (a.order_index ?? 0) - (b.order_index ?? 0);
  const continueSource =
    (languageCourses || []).find(
      (c: any) => c.level === String(stats.currentLevel).toUpperCase()
    ) || (languageCourses || [])[0];
  const continueCard = courses.find((c) => c.id === continueSource?.slug);
  let continueCourse: Parameters<typeof ContinueLearning>[0]["course"];
  if (continueSource && continueCard) {
    const ordered = [...(continueSource.units || [])]
      .sort(byOrder)
      .flatMap((u: any) => [...(u.lessons || [])].sort(byOrder));
    const next = ordered.find((l: any) => !completedIds.has(l.id));
    const levelPath = `/learn/${userLanguageSlug}/${continueSource.level.toLowerCase()}`;
    continueCourse = {
      id: continueSource.slug,
      title: continueSource.title,
      language: languageInfo.name,
      level: continueSource.level,
      flag: languageInfo.flag,
      currentLesson: next ? next.title : "Level complete",
      progress: continueCard.progress,
      estimatedMinutes: next?.estimated_minutes || 10,
      href: next?.slug ? `${levelPath}/${next.slug}` : levelPath,
    };
  }

  if (courses.length === 0) {
    courses.push({
      id: `${userLanguageSlug}-a1`,
      title: `${languageInfo.name} Foundations`,
      flag: languageInfo.flag,
      level: "A1",
      progress: 0,
      totalLessons: 0,
      completedLessons: 0,
    });
  }

  // Per-language placement check — show banner if this language hasn't been tested
  const hasPlacementTest = activeLangData?.placement_taken === true;
  const firstName = profile?.name?.split(" ")[0] || "Learner";

  // Collect unique languages from enrollments for multi-language awareness
  const enrolledLanguages = new Set<string>();
  for (const e of enrollments || []) {
    const langName = (e.courses as any)?.languages?.name;
    if (langName) enrolledLanguages.add(langName);
  }
  const isMultiLanguage = enrolledLanguages.size > 1;

  // Best-effort: a slow or failing bookings read must not take the dashboard
  // down with it.
  let upcomingClasses: Awaited<ReturnType<typeof getUpcomingClasses>> = [];
  if (user?.id) {
    try {
      upcomingClasses = await getUpcomingClasses(user.id, "student", { limit: 6 });
    } catch (e) {
      console.error("[dashboard] upcoming classes failed", e);
    }
  }

  // Monthly check-in: congratulations popup + the level-check to-do in the bell.
  const checkin = user ? await getMonthlyCheckin(user.id) : null;

  // TCF/TEF coaching students get a way back to their coaching page.
  const { data: coachingRow } = user
    ? await svc
        .from("coaching_students")
        .select("id")
        .eq("user_id", user.id)
        .in("status", ["diagnostic", "active", "paused"])
        .limit(1)
        .maybeSingle()
    : { data: null };

  return (
    <div className="space-y-8 max-w-7xl mx-auto">
      {checkin?.showPopup && <MonthlyCheckinPopup checkin={checkin} />}
      <TrackOnce event="dashboard_viewed" once="dashboard_viewed" />

      {/* Live and upcoming lessons, above everything.
          A student's route from "I have a lesson" to "I am in it" used to run
          entirely through the confirmation email: the dashboard's own "View
          Sessions" button pointed at a page querying the legacy tutor_sessions
          table by tutor_id, which for a student is empty by construction. */}
      <UpcomingClasses classes={upcomingClasses} role="student" />
      {coachingRow && (
        <Link
          href="/coaching"
          className="flex items-center justify-between gap-3 rounded-2xl border border-secondary/30 bg-white px-5 py-4 shadow-sm hover:border-secondary"
        >
          <span>
            <span className="block font-heading font-bold text-primary">Your TCF / TEF coaching</span>
            <span className="text-sm text-gray-500">Book sessions, your intake and your progress</span>
          </span>
          <span className="text-sm font-bold text-secondary">Open →</span>
        </Link>
      )}
      {/* ============================================
          WELCOME HEADER
          ============================================ */}
      <div>
        <h1 className="text-2xl md:text-3xl font-heading font-extrabold text-primary">
          Welcome back, {firstName}! 👋
        </h1>
        <p className="text-gray-500 mt-1 text-sm">
          {isMultiLanguage
            ? "Ready to continue your language learning?"
            : `Ready to continue your ${languageInfo.name} journey?`}
        </p>
      </div>

      {/* ============================================
          TEACHER CARD
          ============================================ */}
      <SubscribePrompt plan={profile?.subscription_plan} />

      {tutor ? (
        <div className="space-y-3">
          <div className="bg-white rounded-2xl shadow-soft border border-gray-100 p-5 flex items-center gap-4">
          {/* Avatar */}
          <div className="w-12 h-12 rounded-full bg-gradient-to-br from-primary to-primary-600 flex items-center justify-center text-lg font-bold text-white flex-shrink-0 shadow-sm">
            {tutor.avatar_url ? (
              <img
                src={tutor.avatar_url}
                alt={tutor.name || "Teacher"}
                className="w-full h-full object-cover rounded-full"
              />
            ) : (
              tutor.name?.charAt(0)?.toUpperCase() || "T"
            )}
          </div>

          {/* Info */}
          <div className="flex-1 min-w-0">
            <p className="text-[11px] text-gray-400 font-medium uppercase tracking-wider">
              {teachers.length > 1 ? "My tutors" : "My tutor"}
            </p>
            <p className="font-heading font-bold text-primary truncate">
              {tutor.name || "Your Tutor"}
            </p>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2">
            <BookClassButton
              tutorName={tutor.name || "your tutor"}
              tutorId={tutor.id}
              bookHref={bookLinks.get(tutor.id)}
            />
            <Link
              href="/student/sessions"
              className="p-2.5 bg-primary-50 text-primary rounded-xl hover:bg-primary-100 transition-colors"
              title="View Sessions"
            >
              <Video className="w-5 h-5" />
            </Link>
            <Link
              href={`/messages?with=${tutor.id}`}
              className="p-2.5 bg-gray-50 text-gray-500 rounded-xl hover:bg-gray-100 transition-colors"
              title={`Message ${tutor.name || "your tutor"}`}
            >
              <MessageSquare className="w-5 h-5" />
            </Link>
          </div>
          </div>

          {/* Additional teachers */}
          {teachers.slice(1).map((t) => (
            <div key={t.id} className="bg-white rounded-2xl shadow-soft border border-gray-100 p-4 flex items-center gap-4">
              <div className="w-10 h-10 rounded-full bg-gradient-to-br from-primary to-primary-600 flex items-center justify-center text-base font-bold text-white flex-shrink-0 shadow-sm overflow-hidden">
                {t.avatar_url ? (
                  <img src={t.avatar_url} alt={t.name || "Teacher"} className="w-full h-full object-cover rounded-full" />
                ) : (
                  t.name?.charAt(0)?.toUpperCase() || "T"
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-heading font-bold text-primary truncate">{t.name || "Your Tutor"}</p>
              </div>
              <div className="flex items-center gap-2">
                <BookClassButton
                  tutorName={t.name || "your tutor"}
                  tutorId={t.id}
                  bookHref={bookLinks.get(t.id)}
                />
                <Link
                  href={`/messages?with=${t.id}`}
                  className="p-2.5 bg-gray-50 text-gray-500 rounded-xl hover:bg-gray-100 transition-colors"
                  title={`Message ${t.name || "your tutor"}`}
                >
                  <MessageSquare className="w-5 h-5" />
                </Link>
              </div>
            </div>
          ))}

          {firstLessonTutor ? (
            <div className="rounded-2xl border border-primary-100 bg-primary-50 p-5 flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="flex-1 min-w-0">
                <p className="font-heading font-bold text-primary">
                  Book your first lesson with {firstLessonTutor.name?.split(" ")[0] || "your tutor"}
                </p>
                <p className="mt-1 text-sm text-gray-600">
                  Pick a time that suits you. Live lessons are booked with the
                  3-lesson starter pack or a plan — you choose after picking your slot.
                </p>
              </div>
              <a
                href={bookLinks.get(firstLessonTutor.id)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary-800 flex-shrink-0"
              >
                See open times
                <ArrowRight className="w-4 h-4" />
              </a>
            </div>
          ) : needsFirstLesson ? (
            // Their teacher(s) don't take bookings on FrancoLink, so point at
            // the directory instead — every student should have a way to a
            // live lesson, whoever brought them in.
            <div className="rounded-2xl border border-primary-100 bg-primary-50 p-5 flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="flex-1 min-w-0">
                <p className="font-heading font-bold text-primary">
                  Learn live with a FrancoLink tutor
                </p>
                <p className="mt-1 text-sm text-gray-600">
                  Find a tutor who fits your level and schedule. Live lessons are
                  booked with the 3-lesson starter pack or a plan.
                </p>
              </div>
              <a
                href={findTutorUrl(activeLangData?.placement_level || profile?.placement_test_level)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary-800 flex-shrink-0"
              >
                Book a live lesson
                <ArrowRight className="w-4 h-4" />
              </a>
            </div>
          ) : null}

          <Link
            href="/student/live-lessons"
            className="flex items-center justify-between rounded-2xl border border-gray-100 bg-white px-5 py-3 text-sm font-semibold text-primary shadow-soft hover:bg-gray-50"
          >
            <span>Live lessons, all your tutors and how booking works</span>
            <ArrowRight className="w-4 h-4" />
          </Link>

          {/* Add another teacher with a class code */}
          <JoinTutorCode userId={user?.id} />
        </div>
      ) : (
        <div className="space-y-3">
          <div className="bg-white rounded-2xl p-5 flex items-center gap-4 border border-dashed border-gray-200 shadow-soft">
            <div className="w-11 h-11 rounded-full bg-gray-100 flex items-center justify-center flex-shrink-0">
              <Users className="w-5 h-5 text-gray-400" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-gray-700">
                No tutors yet
              </p>
              <p className="text-xs text-gray-400">
                Find a tutor for live lessons, or join one you know with their class code
              </p>
            </div>
            <a
              href={findTutorUrl(activeLangData?.placement_level || profile?.placement_test_level)}
              className="flex items-center gap-1.5 px-4 py-2 bg-primary text-white text-sm font-semibold rounded-xl hover:bg-primary-800 transition-colors flex-shrink-0 shadow-sm"
            >
              <span>Find a tutor</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
          <JoinTutorCode userId={user?.id} />
        </div>
      )}

      {/* ============================================
          PLACEMENT TEST BANNER
          ============================================ */}
      {!hasPlacementTest && (
        <Link
          href={`/placement-test?lang=${userLanguage}`}
          className="group block bg-gradient-to-r from-primary via-primary to-primary-800 rounded-2xl p-5 hover:shadow-medium transition-all"
        >
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 bg-white/15 rounded-xl flex items-center justify-center group-hover:bg-white/20 transition-colors">
              <span className="text-2xl">{languageInfo.flag}</span>
            </div>
            <div className="flex-1">
              <div className="font-heading font-bold text-white">
                Take the {languageInfo.name} Placement Test
              </div>
              <div className="text-sm text-white/70">
                Find your level in 5–10 minutes
              </div>
            </div>
            <ArrowRight className="w-5 h-5 text-white/60 group-hover:text-white group-hover:translate-x-1 transition-all" />
          </div>
        </Link>
      )}

      {/* ============================================
          STATS GRID
          ============================================ */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatsCard
          title="Current Streak"
          value={stats.streak}
          subtitle="days"
          icon={Flame}
          iconColor="text-orange-500"
          iconBgColor="bg-orange-50"
        />
        <StatsCard
          title="Total XP"
          value={formatNumber(stats.totalXp)}
          subtitle="points"
          icon={Zap}
          iconColor="text-secondary"
          iconBgColor="bg-secondary-50"
        />
        <StatsCard
          title="Lessons Done"
          value={stats.lessonsCompleted}
          subtitle="completed"
          icon={BookOpen}
          iconColor="text-primary"
          iconBgColor="bg-primary-50"
        />
        <StatsCard
          title="Current Level"
          value={stats.currentLevel}
          subtitle="progress"
          icon={TrendingUp}
          iconColor="text-green-600"
          iconBgColor="bg-green-50"
        />
      </div>

      {/* ============================================
          MAIN CONTENT GRID
          ============================================ */}
      <div className="grid lg:grid-cols-3 gap-6">
        {/* Left Column — 2/3 */}
        <div className="lg:col-span-2 space-y-6">
          <ReviewDeckCard due={reviewsDue} />

          {/* Continue Learning */}
          <ContinueLearning
          course={continueCourse}
          userLanguage={userLanguageSlug}
          userLevel={(activeLangData?.placement_level || profile?.placement_test_level || "A1").toLowerCase()}
          />

          {/* Your Courses */}
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-heading font-bold text-primary">
                Your Courses
              </h2>
              <Link
                href="/learn"
                className="text-sm font-semibold text-secondary hover:text-secondary-700 transition-colors flex items-center gap-1"
              >
                View All
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              {courses.map((course) => (
                <CourseCard key={course.id} {...course} />
              ))}

              <Link
                href="/learn"
                className="flex flex-col items-center justify-center bg-white rounded-2xl shadow-soft border-2 border-dashed border-gray-200 p-6 hover:border-secondary hover:bg-secondary-50/50 transition-all cursor-pointer min-h-[160px] group"
              >
                <div className="w-12 h-12 bg-gray-100 group-hover:bg-secondary-100 rounded-full flex items-center justify-center mb-3 transition-colors">
                  <Plus className="w-6 h-6 text-gray-400 group-hover:text-secondary transition-colors" />
                </div>
                <span className="font-heading font-semibold text-gray-500 group-hover:text-secondary transition-colors">
                  Add New Language
                </span>
              </Link>
            </div>
          </div>
        </div>

        {/* Right Column — 1/3 */}
        <div className="space-y-6">
          <PlanCard plan={profile?.subscription_plan} prices={planPrices} />

          <DailyLessonLimit usage={usage} />

          <StreakCard
            currentStreak={stats.streak}
            longestStreak={stats.longestStreak}
            lastActivityDate={stats.lastActivityDate}
          />

          <DailyGoal
            targetMinutes={profile?.daily_goal_minutes || 15}
            completedMinutes={0}
          />

          {/* Quick Actions */}
          <div className="bg-white rounded-2xl shadow-soft border border-gray-100 p-6">
            <h2 className="text-lg font-heading font-bold text-primary mb-4">
              Quick Actions
            </h2>
            <div className="space-y-2">
              {[
                {
                  href: `/learn/${userLanguageSlug}/${stats.currentLevel.toLowerCase()}`,
                  icon: languageInfo.flag,
                  label: `Continue ${languageInfo.name}`,
                  bg: "bg-primary-50 hover:bg-primary-100",
                },
                {
                  href: "/student/practice",
                  icon: "📝",
                  label: "Practice Vocabulary",
                  bg: "bg-gray-50 hover:bg-gray-100",
                },
                {
                  href: "/student/leaderboard",
                  icon: "🏆",
                  label: "Leaderboard",
                  bg: "bg-gray-50 hover:bg-gray-100",
                },
              ].map((action) => (
                <Link
                  key={action.href}
                  href={action.href}
                  className={`w-full flex items-center gap-3 p-3 rounded-xl transition-colors ${action.bg}`}
                >
                  <span className="text-xl">{action.icon}</span>
                  <span className="font-medium text-gray-700 text-sm">
                    {action.label}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-gray-400 ml-auto" />
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}