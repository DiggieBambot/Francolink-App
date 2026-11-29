// Live lessons: the one place in the app that explains, and sells, lessons
// with a human tutor.
//
// Why this page exists: Premium / Premium+ is the self-study + AI plan, and a
// live lesson is paid for separately (credits from a starter pack or a lesson
// plan). Students who joined a tutor and bought Premium+ reasonably assumed
// that covered classes with that tutor, then met a second checkout when they
// tried to book. This page says plainly what each plan is for, why live
// lessons are worth it, and lists EVERY tutor the student is connected to —
// a student can have as many tutors as they like.
//
// Claims here must stay inside docs/marketing rules: no free trial lesson, no
// "every tutor is certified" (only Professional tutors are credential-checked).

import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import {
  ArrowRight,
  BookOpen,
  Bot,
  CalendarCheck,
  Check,
  Ear,
  MessageSquare,
  Mic,
  Plus,
  Search,
  Target,
  Users,
  Video,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { JoinTutorCode } from "@/components/dashboard/join-tutor-code";
import { tutorBookingLinks } from "@/lib/booking/book-link";
import {
  getPlans,
  getStarterPacks,
  hasActivePlan,
  hasEverSubscribed,
  hasUsedStarterPack,
  WEEKS_PER_MONTH,
} from "@/lib/credits/plans";
import { creditBalance, formatCredits } from "@/lib/credits/ledger";
import { findTutorUrl } from "@/lib/site/find-tutor";
import { SITE_URL } from "@/lib/site/hosts";

export const metadata: Metadata = { title: "Live lessons | FrancoLink" };
export const dynamic = "force-dynamic";

const SELF = "/student/live-lessons";

function svc() {
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );
}

function money(cents: number, currency = "USD"): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}

const SELF_STUDY_NAMES: Record<string, string> = {
  FREE: "Free",
  PREMIUM: "Premium",
  PREMIUM_PLUS: "Premium+",
};

const WHY = [
  {
    icon: Mic,
    title: "You actually speak",
    body: "Apps and AI build what you know. A live lesson is where you use it, out loud, with a real person waiting for your answer. That's the skill that freezes up in real life.",
  },
  {
    icon: Ear,
    title: "Corrections made for you",
    body: "Your tutor hears your accent, your habits and the mistakes you repeat, and fixes those — not the ones in a generic lesson.",
  },
  {
    icon: CalendarCheck,
    title: "A reason to keep going",
    body: "A lesson in the calendar with someone expecting you is the best streak protection there is. Most people who stall on an app stall alone.",
  },
  {
    icon: Target,
    title: "Built on your goals",
    body: "Work, travel, an exam, family — tutors shape the lesson around it, then set homework and app lessons that follow on from it.",
  },
];

export default async function LiveLessonsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(SELF)}`);

  const db = svc();

  const [{ data: me }, { data: links }] = await Promise.all([
    db.from("users").select("subscription_plan").eq("id", user.id).maybeSingle(),
    db
      .from("tutor_students")
      .select("tutor_id, assigned_at")
      .eq("student_id", user.id)
      .eq("status", "active")
      .order("assigned_at", { ascending: true }),
  ]);

  const tutorIds = (links ?? []).map((l) => l.tutor_id as string).filter((id) => id && id !== user.id);

  const [tutorRows, profileRows, bookLinks, planActive, balance, plans, packs, everSubscribed, usedPack] =
    await Promise.all([
      tutorIds.length
        ? db.from("users").select("id, name, avatar_url").in("id", tutorIds).then((r) => r.data ?? [])
        : Promise.resolve([] as { id: string; name: string | null; avatar_url: string | null }[]),
      tutorIds.length
        ? db
            .from("tutor_public_profiles")
            .select("user_id, slug, headline, photo_url, tier, is_public")
            .in("user_id", tutorIds)
            .then((r) => r.data ?? [])
        : Promise.resolve([] as { user_id: string; slug: string; headline: string | null; photo_url: string | null; tier: string; is_public: boolean }[]),
      tutorIds.length ? tutorBookingLinks(tutorIds).catch(() => new Map<string, string>()) : Promise.resolve(new Map<string, string>()),
      hasActivePlan(user.id),
      creditBalance(user.id).catch(() => 0),
      getPlans().catch(() => []),
      getStarterPacks().catch(() => []),
      hasEverSubscribed(user.id),
      hasUsedStarterPack(user.id),
    ]);

  const profileById = new Map(profileRows.map((p) => [p.user_id, p]));
  const tutors = tutorIds
    .map((id) => {
      const u = tutorRows.find((r) => r.id === id);
      if (!u) return null;
      const p = profileById.get(id);
      return {
        id,
        name: u.name || "Your tutor",
        photo: p?.photo_url || u.avatar_url || null,
        headline: p?.headline || null,
        tier: p?.tier || null,
        profileUrl: p?.is_public && p.slug ? `${SITE_URL}/tutors/${p.slug}` : null,
        bookUrl: bookLinks.get(id) || null,
      };
    })
    .filter((t): t is NonNullable<typeof t> => t !== null);

  const selfStudy = SELF_STUDY_NAMES[me?.subscription_plan ?? "FREE"] ?? "Free";
  const hasLessons = planActive || balance > 0;
  const showPack = !usedPack && !everSubscribed;
  const cheapestPack = packs.reduce<(typeof packs)[number] | null>(
    (best, p) => (!best || p.priceCents / p.lessons < best.priceCents / best.lessons ? p : best),
    null
  );

  // Lead with the best real price for each plan, "starting at": the starter
  // pack (when this student can still buy one) or the longest-term plan. Both
  // are bookable today; the monthly price is shown alongside, never hidden.
  const offers = plans.map((p) => {
    const perLesson = p.prices
      .filter((x) => x.buyable)
      .map((x) => ({
        termMonths: x.termMonths,
        cents: Math.round(x.totalCents / (x.lessonsPerWeek * WEEKS_PER_MONTH * x.termMonths)),
      }));
    const bestPlan = perLesson.reduce<(typeof perLesson)[number] | null>(
      (b, x) => (!b || x.cents < b.cents ? x : b),
      null
    );
    // A plan's own tier is the most expensive tier it allows.
    const tier = p.allowedTiers.includes("professional") ? "professional" : "community";
    const pack = showPack ? packs.find((k) => k.tier === tier) ?? null : null;
    const packEach = pack ? Math.round(pack.priceCents / pack.lessons) : null;
    const startingAt = Math.min(
      p.perLessonCents,
      bestPlan?.cents ?? Infinity,
      packEach ?? Infinity
    );
    return { plan: p, pack, packEach, bestPlan, startingAt };
  });
  const lowestCents = offers.length
    ? Math.min(...offers.map((o) => o.startingAt).filter(Number.isFinite))
    : null;
  const startHref = `/start?next=${encodeURIComponent(SELF)}`;

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      {/* ---------------------------------------------------------------- hero */}
      <header className="rounded-3xl bg-primary px-6 py-8 text-white sm:px-10">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white/70">
          <Video className="h-4 w-4" /> Live lessons
        </p>
        <h1 className="mt-2 font-heading text-3xl! font-extrabold leading-tight text-white sm:text-4xl!">
          Speak French with a real tutor
        </h1>
        <p className="mt-3 max-w-2xl text-white/85">
          One-to-one video lessons, 50 minutes (or 25), with any FrancoLink tutor you choose. Live
          lessons are their own plan — separate from your app subscription
          {lowestCents !== null ? <>, starting at <strong className="text-white">{money(lowestCents)} a lesson</strong></> : null}.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          {hasLessons ? (
            <span className="inline-flex items-center gap-2 rounded-xl bg-white/15 px-4 py-2.5 text-sm font-semibold">
              <Check className="h-4 w-4" /> {formatCredits(balance)} to book
              {planActive ? " · lesson plan active" : ""}
            </span>
          ) : (
            <Link
              href={startHref}
              className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-primary hover:bg-white/90"
            >
              {showPack && cheapestPack
                ? `Start with ${cheapestPack.lessons} lessons for ${money(cheapestPack.priceCents, cheapestPack.currency)}`
                : "See lesson plans"}
              <ArrowRight className="h-4 w-4" />
            </Link>
          )}
          <a
            href={findTutorUrl()}
            className="inline-flex items-center gap-2 rounded-xl border border-white/30 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/10"
          >
            <Search className="h-4 w-4" /> Browse tutors
          </a>
        </div>
      </header>

      {/* --------------------------------------------- two plans, side by side */}
      <section aria-labelledby="two-plans">
        <h2 id="two-plans" className="font-heading text-xl! font-bold text-primary">
          Two different things, two different plans
        </h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-heading text-base! font-bold text-gray-900">
                <BookOpen className="h-5 w-5 text-primary" /> App plan
              </h3>
              <span className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-semibold text-gray-700">
                You have: {selfStudy}
              </span>
            </div>
            <p className="mt-1 text-sm text-gray-500">Free, Premium or Premium+</p>
            <ul className="mt-4 space-y-2 text-sm text-gray-700">
              <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-green-600" /> Lessons, audio and exercises from A1 up</li>
              <li className="flex gap-2"><Bot className="mt-0.5 h-4 w-4 flex-shrink-0 text-green-600" /> AI tutor practice (Premium and Premium+)</li>
              <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-green-600" /> Games, review and your streak</li>
              <li className="flex gap-2 text-gray-500"><span className="mt-0.5 w-4 text-center font-bold">✕</span> No lessons with a human tutor</li>
            </ul>
          </div>

          <div className="rounded-2xl border-2 border-primary bg-primary-50 p-5 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-heading text-base! font-bold text-gray-900">
                <Video className="h-5 w-5 text-primary" /> Live lessons
              </h3>
              <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-primary">
                {hasLessons ? `You have: ${formatCredits(balance)}` : "Not started yet"}
              </span>
            </div>
            <p className="mt-1 text-sm text-gray-500">Starter pack or a weekly lesson plan</p>
            <ul className="mt-4 space-y-2 text-sm text-gray-700">
              <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-green-600" /> 1-to-1 video lessons, booked in your timezone</li>
              <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-green-600" /> Use them with any tutor your plan covers</li>
              <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-green-600" /> A lesson plan includes Premium+ at no extra cost</li>
              <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-green-600" /> Homework and app lessons set by your tutor</li>
            </ul>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------- my tutors list */}
      <section aria-labelledby="my-tutors">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="my-tutors" className="flex items-center gap-2 font-heading text-xl! font-bold text-primary">
              <Users className="h-5 w-5" /> My tutors
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              You can learn with as many tutors as you like — for conversation with one, exam prep
              with another.
            </p>
          </div>
          <a href={findTutorUrl()} className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
            <Plus className="h-4 w-4" /> Add a tutor
          </a>
        </div>

        {tutors.length > 0 ? (
          <ul className="mt-4 grid grid-cols-1 gap-3 xl:grid-cols-2">
            {tutors.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
                <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-primary to-primary-600 text-lg font-bold text-white">
                  {t.photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={t.photo} alt={t.name} className="h-full w-full object-cover" />
                  ) : (
                    t.name.charAt(0).toUpperCase()
                  )}
                </div>
                <div className="min-w-0 flex-1 basis-40">
                  <p className="truncate font-heading font-bold text-primary">
                    {t.profileUrl ? (
                      <a href={t.profileUrl} className="hover:underline">{t.name}</a>
                    ) : (
                      t.name
                    )}
                  </p>
                  <p className="truncate text-xs text-gray-500">
                    {t.tier === "professional" ? "Professional tutor" : t.tier === "community" ? "Community tutor" : "Tutor"}
                    {t.headline ? ` · ${t.headline}` : ""}
                  </p>
                </div>
                <div className="ml-auto flex flex-shrink-0 items-center gap-2">
                  {t.bookUrl ? (
                    <a
                      href={t.bookUrl}
                      className="inline-flex items-center gap-1 rounded-xl bg-primary px-3 py-2 text-sm font-semibold text-white hover:bg-primary-800"
                    >
                      Book
                    </a>
                  ) : (
                    <span className="rounded-xl bg-gray-100 px-3 py-2 text-xs text-gray-500" title="This tutor isn't taking bookings on FrancoLink yet">
                      Not booking yet
                    </span>
                  )}
                  <Link
                    href={`/messages?with=${t.id}`}
                    title={`Message ${t.name}`}
                    className="rounded-xl bg-gray-50 p-2 text-gray-500 hover:bg-gray-100"
                  >
                    <MessageSquare className="h-4 w-4" />
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-4 rounded-2xl border border-dashed border-gray-300 bg-white p-6 text-center">
            <p className="font-semibold text-gray-800">No tutors yet</p>
            <p className="mt-1 text-sm text-gray-500">
              Browse tutors by level, schedule and price, or join a tutor you already know with their
              class code.
            </p>
            <a
              href={findTutorUrl()}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-white hover:bg-primary-800"
            >
              <Search className="h-4 w-4" /> Find a tutor
            </a>
          </div>
        )}

        <div className="mt-3">
          <JoinTutorCode userId={user.id} />
        </div>
      </section>

      {/* ------------------------------------------------------------- why live */}
      <section aria-labelledby="why-live">
        <h2 id="why-live" className="font-heading text-xl! font-bold text-primary">
          Why a live tutor makes the difference
        </h2>
        <p className="mt-1 max-w-3xl text-sm text-gray-500">
          The app and the AI tutor get you ready. A live lesson is where it turns into real
          conversation — and the two work best together.
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {WHY.map(({ icon: Icon, title, body }) => (
            <div key={title} className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
              <h3 className="flex items-center gap-2 font-heading text-base! font-bold text-gray-900">
                <Icon className="h-5 w-5 text-primary" /> {title}
              </h3>
              <p className="mt-2 text-sm text-gray-600">{body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ---------------------------------------------------------- how to pay */}
      <section aria-labelledby="how-to-pay" className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
        <h2 id="how-to-pay" className="font-heading text-xl! font-bold text-primary">
          How live lessons are paid for
        </h2>
        <ol className="mt-4 grid gap-4 text-sm text-gray-700 sm:grid-cols-3">
          <li>
            <p className="font-semibold text-gray-900">1. Get lessons</p>
            <p className="mt-1">
              {showPack && cheapestPack
                ? `Try ${cheapestPack.lessons} lessons for ${money(cheapestPack.priceCents, cheapestPack.currency)}, no subscription — or pick a weekly plan.`
                : "Pick a weekly lesson plan: lessons arrive every week and you choose the tutor."}
            </p>
          </li>
          <li>
            <p className="font-semibold text-gray-900">2. Pick a tutor and a time</p>
            <p className="mt-1">Book a 50-minute lesson (1 lesson) or 25 minutes (half) from their calendar.</p>
          </li>
          <li>
            <p className="font-semibold text-gray-900">3. Meet on video</p>
            <p className="mt-1">Join from Sessions. Your tutor can follow up with homework and app lessons.</p>
          </li>
        </ol>

        {offers.length > 0 && (
          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            {offers.map(({ plan: p, pack, packEach, bestPlan, startingAt }) => (
              <div key={p.planKey} className="rounded-xl bg-gray-50 p-4">
                <p className="font-semibold text-gray-900">{p.name}</p>
                <p className="mt-1 text-sm text-gray-600">
                  Starting at{" "}
                  <span className="font-heading text-2xl font-extrabold text-primary">{money(startingAt)}</span>{" "}
                  a lesson
                </p>
                <ul className="mt-3 space-y-1.5 text-sm text-gray-700">
                  {pack && packEach !== null && (
                    <li className="flex gap-2">
                      <Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-green-600" />
                      <span>
                        <strong>Starter pack:</strong> {pack.lessons} lessons for{" "}
                        {money(pack.priceCents, pack.currency)} ({money(packEach)} each), no subscription
                      </span>
                    </li>
                  )}
                  {bestPlan && bestPlan.cents < p.perLessonCents && (
                    <li className="flex gap-2">
                      <Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-green-600" />
                      <span>
                        <strong>{bestPlan.termMonths === 12 ? "Yearly" : `${bestPlan.termMonths}-month`} plan:</strong>{" "}
                        {money(bestPlan.cents)} a lesson
                      </span>
                    </li>
                  )}
                  <li className="flex gap-2 text-gray-500">
                    <Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-gray-400" />
                    <span>Month to month: {money(p.perLessonCents)} a lesson</span>
                  </li>
                </ul>
                <p className="mt-3 text-xs text-gray-500">
                  {p.allowedTiers.includes("professional")
                    ? "Any tutor, including Professional tutors (credential-checked)."
                    : "Community tutors: fluent speakers who passed our live teaching demo."}
                </p>
              </div>
            ))}
          </div>
        )}

        {!planActive && (
          <Link
            href={startHref}
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-white hover:bg-primary-800"
          >
            {showPack && cheapestPack ? "Start with a starter pack" : "Choose a lesson plan"}
            <ArrowRight className="h-4 w-4" />
          </Link>
        )}
        {selfStudy !== "Free" && !planActive && (
          <p className="mt-3 text-xs text-gray-500">
            Already paying for {selfStudy}? A lesson plan includes Premium+, so you won&apos;t need both.
            Questions about switching — <Link href="/support" className="underline">ask us</Link>.
          </p>
        )}
      </section>
    </div>
  );
}
