// /tutor/coaching: the coach's desk for TCF / TEF coaching.
// Overview, applications, waitlist and students, one page with tabs.

import Link from "next/link";
import { redirect } from "next/navigation";
import { getCoach, getSettings, svc, coachUserId } from "@/lib/coaching/server";
import { PROGRAMS, type ProgramKey } from "@/lib/coaching/programs";
import { acceptApplication, declineApplication, waitlistApplication } from "./actions";
import { SettingsForm } from "./ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Coaching | FrancoLink" };

type Tab = "overview" | "applications" | "waitlist" | "students";

interface AppRow {
  id: string;
  created_at: string;
  kind: string;
  name: string;
  email: string;
  exam: string | null;
  test_window: string | null;
  target: string | null;
  purpose: string | null;
  weak_spots: string | null;
  wants_premium: boolean;
  status: string;
  source: string | null;
  offered_at: string | null;
}

interface StudentRow {
  id: string;
  name: string;
  email: string;
  user_id: string | null;
  program: string;
  status: string;
  exam: string | null;
  target_nclc: number | null;
  test_date: string | null;
  sessions_total: number;
  starts_on: string | null;
  ends_on: string | null;
  founding: boolean;
}

const fmt = (d: string | null) =>
  d ? new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString("en-CA", { month: "short", day: "numeric" }) : "—";

/** Today and a week from today, as YYYY-MM-DD. */
function window7() {
  const now = new Date();
  return {
    today: now.toISOString().slice(0, 10),
    weekOut: new Date(now.getTime() + 7 * 86_400_000).toISOString().slice(0, 10),
  };
}

export default async function CoachingPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const coach = await getCoach();
  if (!coach) redirect("/tutor");
  const { tab: rawTab } = await searchParams;
  const tab: Tab = (["overview", "applications", "waitlist", "students"] as const).includes(rawTab as Tab)
    ? (rawTab as Tab)
    : "overview";

  const db = svc();
  const coachId = await coachUserId(coach, db);
  // Students book from the coach's Availability; with no hours set they see no slots.
  const { count: hourRules } = await db.from("tutor_availability").select("tutor_id", { count: "exact", head: true }).eq("tutor_id", coachId);
  const [settings, appsRes, studentsRes, tasksRes] = await Promise.all([
    getSettings(db),
    db
      .from("coaching_applications")
      .select("id, created_at, kind, name, email, exam, test_window, target, purpose, weak_spots, wants_premium, status, source, offered_at")
      .in("status", ["new", "waitlisted", "accepted"])
      .order("created_at", { ascending: true }),
    db
      .from("coaching_students")
      .select("id, name, email, user_id, program, status, exam, target_nclc, test_date, sessions_total, starts_on, ends_on, founding")
      .in("status", ["diagnostic", "active", "paused"])
      .order("created_at", { ascending: true }),
    db
      .from("coaching_tasks")
      .select("id, title, due_on, student_id, coaching_students!inner(name, status)")
      .is("done_at", null)
      .order("due_on", { ascending: true, nullsFirst: true })
      .limit(50),
  ]);

  const migrationMissing = appsRes.error?.code === "42P01" || studentsRes.error?.code === "42P01";
  const apps = (appsRes.data ?? []) as AppRow[];
  const students = (studentsRes.data ?? []) as StudentRow[];
  const newApps = apps.filter((a) => a.status === "new");
  const waitlist = apps.filter((a) => a.status === "waitlisted");
  const accepted = apps.filter((a) => a.status === "accepted");
  const active = students.filter((s) => s.status === "active");

  // Sessions held so far, and Premium+ end, per student.
  const userIds = students.map((s) => s.user_id).filter(Boolean) as string[];
  const [sessionsRes, grantsRes] = await Promise.all([
    students.length
      ? db
          .from("bookings")
          .select("coaching_student_id, status, starts_at, ends_at")
          .in("coaching_student_id", students.map((s) => s.id))
          .in("status", ["confirmed", "completed"])
      : Promise.resolve({ data: [] as unknown[] }),
    userIds.length
      ? db.from("premium_grants").select("user_id, ends_at").eq("kind", "coaching").eq("status", "active").in("user_id", userIds)
      : Promise.resolve({ data: [] as unknown[] }),
  ]);
  // Keyed by the student's account id, which is what the table looks up.
  const uidOf = new Map(students.map((s) => [s.id, s.user_id as string | null]));
  const held = new Map<string, number>();
  const next = new Map<string, string>();
  const nowIso = new Date().toISOString();
  for (const r of (sessionsRes.data ?? []) as { coaching_student_id: string; status: string; starts_at: string; ends_at: string }[]) {
    const uid = uidOf.get(r.coaching_student_id);
    if (!uid) continue;
    if (r.status === "completed") held.set(uid, (held.get(uid) ?? 0) + 1);
    else if (r.ends_at > nowIso) {
      const cur = next.get(uid);
      if (!cur || r.starts_at < cur) next.set(uid, r.starts_at);
    }
  }
  const plusUntil = new Map(((grantsRes.data ?? []) as { user_id: string; ends_at: string }[]).map((g) => [g.user_id, g.ends_at]));

  const { today, weekOut } = window7();
  const tasks = ((tasksRes.data ?? []) as unknown as { id: string; title: string; due_on: string | null; student_id: string; coaching_students: { name: string; status: string } }[])
    .filter((t) => ["diagnostic", "active", "paused"].includes(t.coaching_students.status))
    .filter((t) => !t.due_on || t.due_on <= weekOut);

  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: "overview", label: "Overview" },
    { key: "applications", label: "Applications", count: newApps.length + accepted.length },
    { key: "waitlist", label: "Waitlist", count: waitlist.length },
    { key: "students", label: "Students", count: students.length },
  ];

  return (
    <div className="max-w-6xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-heading font-extrabold text-primary">TCF / TEF coaching</h1>
          <p className="text-sm text-gray-500 mt-1">
            {active.length} of {settings.capacity} spots in use ·{" "}
            {settings.accepting && active.length < settings.capacity ? (
              <span className="text-green-700 font-semibold">page is taking applications</span>
            ) : (
              <span className="text-red-700 font-semibold">page shows the waitlist</span>
            )}
          </p>
        </div>
        <a
          href="https://www.francolink.net/tcf-tef-coaching"
          target="_blank"
          rel="noreferrer"
          className="text-sm font-semibold text-primary-500 hover:underline"
        >
          View public page ↗
        </a>
      </div>

      {!hourRules && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Students book their diagnostic and sessions from your weekly hours, and you haven&apos;t set any yet.{" "}
          <Link href="/tutor/availability" className="font-semibold underline">Set your availability</Link>. You don&apos;t need a public tutor listing for coaching.
        </div>
      )}

      {migrationMissing && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          The coaching tables don&apos;t exist yet. Run <code>supabase/migrations/20261208_coaching.sql</code> in the
          Supabase SQL editor.
        </div>
      )}

      <nav className="flex gap-1 border-b border-gray-200 overflow-x-auto">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={t.key === "overview" ? "/tutor/coaching" : `/tutor/coaching?tab=${t.key}`}
            className={`px-4 py-2.5 text-sm font-semibold whitespace-nowrap border-b-2 -mb-px ${
              tab === t.key ? "border-secondary text-primary" : "border-transparent text-gray-500 hover:text-primary"
            }`}
          >
            {t.label}
            {t.count ? <span className="ml-1.5 rounded-full bg-gray-100 px-2 py-0.5 text-xs">{t.count}</span> : null}
          </Link>
        ))}
      </nav>

      {tab === "overview" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2 space-y-6">
            <div className="grid gap-4 sm:grid-cols-4">
              <Stat label="Spots in use" value={`${active.length}/${settings.capacity}`} />
              <Stat label="New applications" value={newApps.length} href="/tutor/coaching?tab=applications" />
              <Stat label="Waiting" value={waitlist.length} href="/tutor/coaching?tab=waitlist" />
              <Stat label="Diagnostics" value={students.filter((s) => s.status === "diagnostic").length} href="/tutor/coaching?tab=students" />
            </div>
            <Card title="Follow-ups due this week">
              {tasks.length === 0 ? (
                <Empty>Nothing due. Nice.</Empty>
              ) : (
                <ul className="divide-y divide-gray-100">
                  {tasks.map((t) => (
                    <li key={t.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                      <div>
                        <Link href={`/tutor/coaching/students/${t.student_id}`} className="font-semibold text-primary hover:underline">
                          {t.coaching_students.name}
                        </Link>{" "}
                        · {t.title}
                      </div>
                      <span className={`text-xs font-semibold ${t.due_on && t.due_on < today ? "text-red-600" : "text-gray-500"}`}>
                        {t.due_on ? (t.due_on < today ? `overdue ${fmt(t.due_on)}` : fmt(t.due_on)) : "anytime"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Active students">
              <StudentTable students={active} held={held} next={next} plusUntil={plusUntil} />
            </Card>
          </div>
          <Card title="Intake settings">
            <SettingsForm settings={settings} isNamedCoach={settings.coach_user_id === coach.userId} />
          </Card>
        </div>
      )}

      {tab === "applications" && (
        <div className="space-y-6">
          <Card title={`New (${newApps.length})`}>
            {newApps.length === 0 ? <Empty>No new applications.</Empty> : newApps.map((a) => <AppCard key={a.id} a={a} />)}
          </Card>
          {accepted.length > 0 && (
            <Card title={`Accepted, diagnostic not paid yet (${accepted.length})`}>
              {accepted.map((a) => <AppCard key={a.id} a={a} accepted />)}
            </Card>
          )}
        </div>
      )}

      {tab === "waitlist" && (
        <Card title={`Waitlist (${waitlist.length}), in the order they joined`}>
          {waitlist.length === 0 ? (
            <Empty>Nobody is waiting.</Empty>
          ) : (
            waitlist.map((a, i) => <AppCard key={a.id} a={a} position={i + 1} />)
          )}
        </Card>
      )}

      {tab === "students" && (
        <Card title="Students">
          <StudentTable students={students} held={held} next={next} plusUntil={plusUntil} />
        </Card>
      )}
    </div>
  );
}

function StudentTable({
  students,
  held,
  next,
  plusUntil,
}: {
  students: StudentRow[];
  held: Map<string, number>;
  next: Map<string, string>;
  plusUntil: Map<string, string>;
}) {
  if (students.length === 0) return <Empty>No students yet.</Empty>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wide text-gray-500">
            <th className="py-2 pr-3">Student</th>
            <th className="py-2 pr-3">Programme</th>
            <th className="py-2 pr-3">Sessions</th>
            <th className="py-2 pr-3">Next session</th>
            <th className="py-2 pr-3">Exam</th>
            <th className="py-2 pr-3">Premium+</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {students.map((s) => {
            const label = s.program in PROGRAMS ? PROGRAMS[s.program as ProgramKey].label : "Diagnostic";
            const uid = s.user_id ?? "";
            return (
              <tr key={s.id}>
                <td className="py-2.5 pr-3">
                  <Link href={`/tutor/coaching/students/${s.id}`} className="font-semibold text-primary hover:underline">
                    {s.name}
                  </Link>
                  {s.founding && <span className="ml-1.5 rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold text-orange-700">FOUNDING</span>}
                  <div className="text-xs text-gray-500">{s.email}</div>
                </td>
                <td className="py-2.5 pr-3">
                  {label}
                  {s.status !== "active" && <span className="ml-1 text-xs text-gray-500">({s.status})</span>}
                  {s.ends_on && <div className="text-xs text-gray-500">ends {fmt(s.ends_on)}</div>}
                </td>
                <td className="py-2.5 pr-3">{s.sessions_total ? `${held.get(uid) ?? 0} of ${s.sessions_total}` : "—"}</td>
                <td className="py-2.5 pr-3">{next.get(uid) ? fmt(next.get(uid)!) : <span className="text-gray-400">none booked</span>}</td>
                <td className="py-2.5 pr-3">
                  {s.exam ?? "—"} {s.target_nclc ? `· NCLC ${s.target_nclc}` : ""}
                  <div className="text-xs text-gray-500">{s.test_date ? fmt(s.test_date) : "date not set"}</div>
                </td>
                <td className="py-2.5 pr-3">{plusUntil.get(uid) ? `until ${fmt(plusUntil.get(uid)!)}` : <span className="text-gray-400">—</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function AppCard({ a, accepted, position }: { a: AppRow; accepted?: boolean; position?: number }) {
  const facts = [
    a.exam,
    a.test_window && `test: ${a.test_window}`,
    a.target && `target: ${a.target}`,
    a.purpose,
  ].filter(Boolean);
  return (
    <div className="py-4 border-b border-gray-100 last:border-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="font-semibold text-primary">
            {position ? <span className="mr-2 text-gray-400">#{position}</span> : null}
            {a.name} <span className="font-normal text-gray-500">· {a.email}</span>
          </div>
          <div className="text-sm text-gray-600 mt-0.5">{facts.join(" · ")}</div>
          {a.weak_spots && <p className="text-sm text-gray-700 mt-2 max-w-2xl">“{a.weak_spots}”</p>}
          <div className="text-xs text-gray-400 mt-1">
            {a.kind === "waitlist" ? "Joined waitlist" : "Applied"} {fmt(a.created_at)}
            {a.wants_premium ? " · wanted Premium while waiting" : ""}
            {a.offered_at ? ` · offered ${fmt(a.offered_at)}` : ""}
            {a.source ? ` · ${a.source}` : ""}
          </div>
        </div>
        {!accepted && (
          <div className="flex flex-wrap gap-2">
            <form action={acceptApplication.bind(null, a.id)}>
              <button className="rounded-lg bg-secondary px-3 py-2 text-sm font-bold text-white hover:bg-secondary-600">
                {a.status === "waitlisted" ? "Offer spot" : "Accept"}
              </button>
            </form>
            {a.status === "new" && (
              <form action={waitlistApplication.bind(null, a.id)}>
                <button className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">
                  Waitlist
                </button>
              </form>
            )}
            <form action={declineApplication.bind(null, a.id, true)}>
              <button className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-500 hover:bg-gray-50">
                Decline
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
      <h2 className="font-heading font-bold text-primary mb-3">{title}</h2>
      {children}
    </div>
  );
}

function Stat({ label, value, href }: { label: string; value: string | number; href?: string }) {
  const body = (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 h-full">
      <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">{label}</div>
      <div className="mt-1 text-2xl font-heading font-black text-primary">{value}</div>
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-gray-500 py-2">{children}</p>;
}
