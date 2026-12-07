// /coaching — the student's coaching home: what to do next (intake, booking,
// a payment due), upcoming sessions with their room links, and progress.

import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, CheckCircle2, ClipboardList, Video } from "lucide-react";
import { myCoaching } from "@/lib/coaching/student";
import { getEntitlement } from "@/lib/coaching/booking";
import { svc } from "@/lib/coaching/server";
import { DIAGNOSTIC, PROGRAMS, SKILLS, clockNow, formatCad, itemLabel, type PaymentItem, type ProgramKey } from "@/lib/coaching/programs";

export const metadata: Metadata = { title: "Your coaching | FrancoLink", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-CA", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZoneName: "short" });

export default async function CoachingHome() {
  const { student } = await myCoaching("/coaching");
  if (!student) {
    return (
      <div>
        <h1 className="font-heading text-3xl font-extrabold text-primary">TCF / TEF coaching</h1>
        <p className="mt-3 text-gray-600">
          There&apos;s no coaching programme on this account. If you applied with a different email, sign in with that one.
        </p>
      </div>
    );
  }

  const db = svc();
  const [ent, { data: intake }, { data: due }, { data: scores }] = await Promise.all([
    getEntitlement(student.id, db),
    db.from("coaching_intakes").select("id").eq("student_id", student.id).maybeSingle(),
    db.from("coaching_payments").select("item, amount_cents, token").eq("student_id", student.id).in("status", ["offered", "pending"]),
    db.from("coaching_scores").select("skill, nclc, recorded_on, created_at").eq("student_id", student.id).order("recorded_on", { ascending: true }),
  ]);

  const now = clockNow();
  const live = ent.bookings.filter((b) => ["confirmed", "completed"].includes(b.status));
  const upcoming = live.filter((b) => new Date(b.ends_at).getTime() > now);
  const programme = student.program in PROGRAMS ? PROGRAMS[student.program as ProgramKey] : null;
  const latest = new Map<string, number>();
  for (const s of scores ?? []) latest.set(s.skill, Number(s.nclc));
  const daysToExam = student.test_date ? Math.ceil((new Date(student.test_date).getTime() - now) / 86_400_000) : null;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-semibold uppercase tracking-wider text-secondary">TCF / TEF coaching</p>
        <h1 className="mt-1 font-heading text-3xl font-extrabold text-primary">Hi {student.name.split(" ")[0]}</h1>
        <p className="mt-2 text-gray-600">
          {programme ? programme.label : "Diagnostic"} · {student.exam || "Exam to confirm"}
          {student.target_nclc ? ` · target NCLC ${student.target_nclc}` : ""}
          {daysToExam !== null && daysToExam >= 0 ? ` · exam in ${daysToExam} days` : ""}
        </p>
      </div>

      {/* Next steps, in the order they matter. */}
      <div className="space-y-3">
        {(due ?? []).map((p) => (
          <Step key={p.token} icon={<ClipboardList className="h-5 w-5" />} title={`Payment due: ${itemLabel(p.item as PaymentItem)} (${formatCad(p.amount_cents)})`} href={`/coaching/pay/${p.token}`} cta="Pay now" />
        ))}
        {!intake && (
          <Step
            icon={<ClipboardList className="h-5 w-5" />}
            title="Fill in your intake (5 minutes)"
            text="Your past scores, the NCLC you need, your test date and when you can do sessions. It shapes the diagnostic."
            href="/coaching/intake"
            cta="Start intake"
          />
        )}
        {ent.next && (
          <Step
            icon={<CalendarDays className="h-5 w-5" />}
            title={ent.next === DIAGNOSTIC.minutes ? "Book your diagnostic (75 min)" : "Book your next session (50 min)"}
            text={ent.next === DIAGNOSTIC.minutes ? undefined : `${ent.sessions.allowed - ent.sessions.used} of ${ent.sessions.allowed} sessions left to book.`}
            href="/coaching/book"
            cta="Pick a time"
          />
        )}
        {intake && !ent.next && upcoming.length === 0 && !(due ?? []).length && (
          <div className="flex items-center gap-3 rounded-2xl border border-green-100 bg-green-50 p-4 text-sm text-green-800">
            <CheckCircle2 className="h-5 w-5" /> You&apos;re all set. Your coach will be in touch.
          </div>
        )}
      </div>

      <section className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
        <h2 className="font-heading text-xl font-bold text-primary">Your sessions</h2>
        {programme && (
          <p className="mt-1 text-sm text-gray-500">
            {ent.sessions.used} of {ent.sessions.total} programme sessions booked or held
            {ent.sessions.waitingOnPart2 ? " · the second payment opens the rest" : ""}
          </p>
        )}
        {upcoming.length === 0 ? (
          <p className="mt-3 text-sm text-gray-500">Nothing booked yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-gray-100">
            {upcoming.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-semibold text-gray-800">{when(b.starts_at)}</p>
                  <p className="text-sm text-gray-500">{b.duration_minutes === DIAGNOSTIC.minutes ? "Diagnostic" : "Coaching session"} · {b.duration_minutes} min</p>
                </div>
                {b.room_session_id && (
                  <Link href={`/room/${b.room_session_id}`} className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-bold text-white">
                    <Video className="h-4 w-4" /> Lesson room
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-4 text-xs text-gray-400">To move a session, cancel it from your dashboard at least 12 hours before and book a new time.</p>
      </section>

      {latest.size > 0 && (
        <section className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
          <h2 className="font-heading text-xl font-bold text-primary">Where you are</h2>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {SKILLS.map((k) => (
              <div key={k.key} className="rounded-xl bg-gray-50 p-3">
                <p className="text-xs font-semibold uppercase text-gray-500">{k.en}</p>
                <p className="mt-1 font-heading text-2xl font-extrabold text-primary">{latest.has(k.key) ? latest.get(k.key) : "—"}</p>
                {student.target_nclc && <p className="text-xs text-gray-500">target {student.target_nclc}</p>}
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-gray-400">Estimated NCLC from your diagnostic, mocks and sessions. Not an official score.</p>
        </section>
      )}
    </div>
  );
}

function Step({ icon, title, text, href, cta }: { icon: React.ReactNode; title: string; text?: string; href: string; cta: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-secondary/30 bg-white p-4 shadow-sm">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 text-secondary">{icon}</span>
        <div>
          <p className="font-semibold text-gray-800">{title}</p>
          {text && <p className="text-sm text-gray-500">{text}</p>}
        </div>
      </div>
      <Link href={href} className="rounded-lg bg-secondary px-4 py-2 text-sm font-bold text-white hover:opacity-90">
        {cta}
      </Link>
    </div>
  );
}
