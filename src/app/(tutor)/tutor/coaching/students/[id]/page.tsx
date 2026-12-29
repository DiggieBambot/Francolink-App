// One coaching student's file. Top: the facts that drive every decision (exam
// date, target, sessions, next session, Premium+, intake). Then progress per
// skill, sessions and booking, follow-ups, scores, notes and a timeline; on
// the right their intake, exam details, payments and FrancoLink activity.

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCoach, getPublicState, svc } from "@/lib/coaching/server";
import { coachingSlots, getEntitlement } from "@/lib/coaching/booking";
import { loadActivity, type Activity, type TimelineEvent } from "@/lib/coaching/file";
import { DIAGNOSTIC, PROGRAMS, SKILLS, clockNow, formatCad, itemLabel, type PaymentItem, type ProgramKey } from "@/lib/coaching/programs";
import { CoachingSlotPicker } from "@/components/coaching/slot-picker";
import { LocalTime } from "@/components/coaching/local-time";
import {
  CancelPaymentButton,
  NoteForm,
  PaymentCreator,
  PremiumControls,
  ScoreForm,
  StudentForm,
  TaskCheckbox,
  TaskForm,
  type StudentFields,
} from "../../ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Coaching student | FrancoLink" };

const fmt = (d: string | null | undefined) =>
  d ? new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" }) : "—";
const ago = (d: string | null) => {
  if (!d) return "never";
  const days = Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
};

type Scores = Partial<Record<"CO" | "CE" | "EO" | "EE", number>> | null;
interface Intake {
  self_level: string | null;
  native_language: string | null;
  other_languages: string | null;
  previous_exam: string | null;
  previous_scores: Scores;
  test_booked: boolean | null;
  test_date: string | null;
  test_centre: string | null;
  required_nclc: Scores;
  timezone: string | null;
  availability: string | null;
  hours_per_week: number | null;
  prep_so_far: string | null;
  biggest_worry: string | null;
  phone: string | null;
  submitted_at: string;
  updated_at: string;
}

export default async function CoachingStudentPage({ params }: { params: Promise<{ id: string }> }) {
  const coach = await getCoach();
  if (!coach) redirect("/tutor");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();

  const db = svc();
  const { data: s } = await db.from("coaching_students").select("*").eq("id", id).maybeSingle();
  if (!s) notFound();

  const [scoresRes, notesRes, tasksRes, paysRes, appRes, intakeRes, state, ent] = await Promise.all([
    db.from("coaching_scores").select("id, skill, nclc, source, recorded_on, note, created_at").eq("student_id", id).order("recorded_on", { ascending: true }).order("created_at", { ascending: true }),
    db.from("coaching_notes").select("id, body, created_at").eq("student_id", id).order("created_at", { ascending: false }),
    db.from("coaching_tasks").select("id, title, due_on, done_at").eq("student_id", id).order("done_at", { ascending: true, nullsFirst: true }).order("due_on", { ascending: true, nullsFirst: true }),
    db.from("coaching_payments").select("id, item, amount_cents, status, paid_at, created_at, token").eq("student_id", id).order("created_at", { ascending: true }),
    s.application_id
      ? db.from("coaching_applications").select("test_window, target, purpose, weak_spots, source, created_at, decided_at").eq("id", s.application_id).maybeSingle()
      : Promise.resolve({ data: null }),
    db.from("coaching_intakes").select("*").eq("student_id", id).maybeSingle(),
    getPublicState(),
    getEntitlement(id, db),
  ]);

  type Grant = { ends_at: string; restore_plan: string | null };
  let grant = null as Grant | null;
  let activity = null as Activity | null;
  if (s.user_id) {
    const [g, a] = await Promise.all([
      db.from("premium_grants").select("ends_at, restore_plan").eq("user_id", s.user_id).eq("kind", "coaching").eq("status", "active").maybeSingle(),
      loadActivity(db, s.user_id),
    ]);
    grant = (g.data as Grant | null) ?? null;
    activity = a;
  }
  const slots = s.user_id && ent.next ? await coachingSlots(ent.next) : null;

  const scores = (scoresRes.data ?? []) as { id: string; skill: string; nclc: number; source: string; recorded_on: string; note: string | null; created_at: string }[];
  const notes = (notesRes.data ?? []) as { id: string; body: string; created_at: string }[];
  const tasks = (tasksRes.data ?? []) as { id: string; title: string; due_on: string | null; done_at: string | null }[];
  const pays = (paysRes.data ?? []) as { id: string; item: string; amount_cents: number; status: string; paid_at: string | null; created_at: string; token: string }[];
  const app = appRes.data as { test_window: string | null; target: string | null; purpose: string | null; weak_spots: string | null; source: string | null; created_at: string; decided_at: string | null } | null;
  const intake = intakeRes.data as Intake | null;

  const now = clockNow();
  const today = new Date().toISOString().slice(0, 10);
  const programLabel = s.program in PROGRAMS ? PROGRAMS[s.program as ProgramKey].label : "Diagnostic";
  const live = ent.bookings.filter((b) => ["confirmed", "completed", "no_show_student"].includes(b.status));
  const upcoming = live.filter((b) => b.status === "confirmed" && new Date(b.ends_at).getTime() > now);
  const past = ent.bookings.filter((b) => !upcoming.includes(b) && !["expired", "pending_payment"].includes(b.status)).reverse();
  const held = ent.bookings.filter((b) => b.status === "completed").length;
  const daysToExam = s.test_date ? Math.ceil((new Date(`${s.test_date}T12:00:00`).getTime() - now) / 86_400_000) : null;
  const paidTotal = pays.filter((p) => p.status === "paid").reduce((t, p) => t + p.amount_cents, 0);
  const openTasks = tasks.filter((t) => !t.done_at);
  const overdue = openTasks.filter((t) => t.due_on && t.due_on < today).length;

  // Per-skill series, and the NCLC each skill needs (intake beats the single target).
  const series = new Map<string, { nclc: number; on: string }[]>();
  for (const sc of scores) series.set(sc.skill, [...(series.get(sc.skill) ?? []), { nclc: Number(sc.nclc), on: sc.recorded_on }]);
  const need = (k: string) => (intake?.required_nclc?.[k as "CO"] as number | undefined) ?? s.target_nclc ?? null;

  // Timeline, newest first.
  const events: TimelineEvent[] = [];
  if (app) events.push({ at: app.created_at, kind: "application", text: `Applied${app.source ? ` (${app.source})` : ""}` });
  if (app?.decided_at) events.push({ at: app.decided_at, kind: "decision", text: "Accepted, diagnostic link sent" });
  for (const p of pays) {
    if (p.status === "paid" && p.paid_at) events.push({ at: p.paid_at, kind: "payment", text: `Paid ${itemLabel(p.item as PaymentItem)}, ${formatCad(p.amount_cents)}` });
    else if (p.status !== "cancelled" && p.item !== "diagnostic") events.push({ at: p.created_at, kind: "payment", text: `Payment link sent: ${itemLabel(p.item as PaymentItem)}, ${formatCad(p.amount_cents)}` });
  }
  if (intake) events.push({ at: intake.submitted_at, kind: "intake", text: "Filled in the intake" });
  for (const b of ent.bookings) {
    if (b.status === "expired" || b.status === "pending_payment") continue;
    const what = b.duration_minutes === DIAGNOSTIC.minutes ? "Diagnostic" : "Session";
    const label: Record<string, string> = {
      confirmed: new Date(b.starts_at).getTime() > now ? "booked" : "held",
      completed: "held",
      no_show_student: "missed (no-show)",
      cancelled_by_student: b.refund_status === "none" ? "cancelled late, counted" : "cancelled by student",
      cancelled_by_tutor: "cancelled by you",
      no_show_tutor: "you missed it",
    };
    events.push({ at: b.starts_at, kind: "session", text: `${what} ${label[b.status] ?? b.status}` });
  }
  for (const sc of scores) events.push({ at: `${sc.recorded_on}T12:00:00`, kind: "score", text: `${sc.skill} NCLC ${Number(sc.nclc)} (${sc.source})` });
  for (const n of notes) events.push({ at: n.created_at, kind: "note", text: n.body.length > 90 ? `${n.body.slice(0, 90)}…` : n.body });
  for (const t of tasks) if (t.done_at) events.push({ at: t.done_at, kind: "task", text: `Done: ${t.title}` });
  for (const l of activity?.levelChecks ?? []) events.push({ at: l.at, kind: "level", text: `Level check: ${l.level ?? "?"}` });
  events.sort((a, b) => b.at.localeCompare(a.at));

  return (
    <div className="max-w-6xl space-y-6">
      {/* Header */}
      <div>
        <Link href="/tutor/coaching?tab=students" className="text-sm text-gray-500 hover:text-primary">← All students</Link>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-heading text-2xl font-extrabold text-primary">
              {s.name}
              <Badge tone="blue">{programLabel}</Badge>
              {s.status !== s.program && (
                <Badge tone={s.status === "active" ? "green" : s.status === "cancelled" ? "red" : "gray"}>{s.status}</Badge>
              )}
              {s.founding && <Badge tone="orange">Founding</Badge>}
            </h1>
            <p className="mt-1 text-sm text-gray-500">
              {s.email}
              {intake?.phone ? ` · ${intake.phone}` : ""}
              {intake?.timezone || activity?.timezone ? ` · ${intake?.timezone || activity?.timezone}` : ""}
              {intake?.native_language ? ` · speaks ${intake.native_language}` : ""}
            </p>
          </div>
          <div className="flex gap-2">
            {s.user_id ? (
              <>
                <Link href="/messages" className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">Message</Link>
                {ent.next && <a href="#book" className="rounded-lg bg-primary px-3 py-2 text-sm font-bold text-white hover:bg-primary-600">Book a session</a>}
              </>
            ) : (
              <span className="text-sm text-amber-700">No FrancoLink account yet. It links when they pay, signed in.</span>
            )}
          </div>
        </div>
      </div>

      {/* Key facts */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <Fact label="Exam" value={s.exam || "—"} sub={s.test_date ? `${fmt(s.test_date)}${daysToExam !== null ? (daysToExam >= 0 ? ` · in ${daysToExam} d` : " · taken") : ""}` : "date not set"} warn={daysToExam !== null && daysToExam >= 0 && daysToExam <= 14} />
        <Fact label="Target" value={s.target_nclc ? `NCLC ${s.target_nclc}` : "—"} sub={intake?.required_nclc ? SKILLS.map((k) => `${k.key} ${intake.required_nclc?.[k.key] ?? "–"}`).join(" ") : app?.purpose || ""} />
        <Fact
          label="Sessions"
          value={s.sessions_total ? `${ent.sessions.used} / ${s.sessions_total}` : ent.diagnostic.paid ? (ent.diagnostic.used ? "Diag. booked" : "Diag. to book") : "—"}
          sub={`${held} held${ent.sessions.waitingOnPart2 ? " · part 2 unpaid" : ""}`}
        />
        <Fact label="Next session" value={upcoming[0] ? <LocalTime iso={upcoming[0].starts_at} short /> : "none booked"} sub={upcoming[0] ? `${upcoming[0].duration_minutes} min` : ent.next ? "can book" : ""} warn={!upcoming[0] && !!ent.next} />
        <Fact label="Premium+" value={grant ? `until ${fmt(grant.ends_at)}` : "off"} sub={activity?.plan ? `plan ${activity.plan}` : ""} />
        <Fact label="Intake" value={intake ? "done" : "missing"} sub={intake ? fmt(intake.submitted_at) : ent.diagnostic.paid || ent.sessions.allowed ? "prompted on their page" : "after payment"} warn={!intake && (ent.diagnostic.paid || ent.sessions.allowed > 0)} />
      </div>

      {/* Progress */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {SKILLS.map((sk) => {
          const pts = series.get(sk.key) ?? [];
          const last = pts.at(-1);
          const start = pts[0];
          const target = need(sk.key);
          const prev = intake?.previous_scores?.[sk.key];
          const gap = last && target ? +(target - last.nclc).toFixed(1) : null;
          return (
            <div key={sk.key} className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
              <div className="flex items-baseline justify-between">
                <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">{sk.en} · {sk.key}</div>
                {target && <div className="text-xs text-gray-400">needs {target}</div>}
              </div>
              <div className="mt-1 font-heading text-2xl font-black text-primary">{last ? `NCLC ${last.nclc}` : "—"}</div>
              <Sparkline points={pts.map((p) => p.nclc)} target={target} />
              <div className="mt-1 text-xs text-gray-500">
                {last
                  ? [start && start !== last ? `from ${start.nclc}` : null, gap !== null ? (gap <= 0 ? "at target ✓" : `${gap} to go`) : null].filter(Boolean).join(" · ")
                  : prev !== undefined
                    ? `last exam: ${prev}`
                    : "no score yet"}
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Sessions" id="book" right={`${held} held · ${upcoming.length} booked`}>
            {upcoming.length > 0 && (
              <ul className="mb-4 divide-y divide-gray-100 text-sm">
                {upcoming.map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="font-semibold text-gray-800"><LocalTime iso={b.starts_at} short /> <span className="font-normal text-gray-500">· {b.duration_minutes === DIAGNOSTIC.minutes ? "Diagnostic" : "Session"}, {b.duration_minutes} min</span></span>
                    {b.room_session_id && <Link href={`/room/${b.room_session_id}`} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white">Open room</Link>}
                  </li>
                ))}
              </ul>
            )}
            {ent.next && slots ? (
              <details className="rounded-xl border border-gray-100 bg-gray-50 p-4" open={upcoming.length === 0}>
                <summary className="cursor-pointer text-sm font-bold text-primary">
                  Book the {ent.next === DIAGNOSTIC.minutes ? "diagnostic (75 min)" : "next session (50 min)"} for {s.name.split(" ")[0]}
                </summary>
                <p className="mt-2 mb-3 text-xs text-gray-500">
                  They can also book it themselves at app.francolink.net/coaching. Slots come from your Availability page.
                </p>
                <CoachingSlotPicker
                  slots={slots.slots}
                  coachTimezone={slots.timezone}
                  studentId={id}
                  label="Book it"
                  emptyText="No open times in the next three weeks. Add hours on your Availability page."
                />
              </details>
            ) : (
              <p className="text-sm text-gray-500">
                {!s.user_id
                  ? "Booking opens once they pay, signed in."
                  : ent.sessions.waitingOnPart2
                    ? "All sessions the first payment covers are booked. Part 2 opens the rest."
                    : ent.diagnostic.paid || ent.sessions.allowed
                      ? "Everything paid for is booked."
                      : "Booking opens when they pay."}
              </p>
            )}
            {past.length > 0 && (
              <ul className="mt-4 divide-y divide-gray-100 border-t border-gray-100 text-sm">
                {past.map((b) => (
                  <li key={b.id} className="flex justify-between gap-3 py-2 text-gray-600">
                    <span><LocalTime iso={b.starts_at} short /> · {b.duration_minutes} min</span>
                    <span className={b.status === "completed" ? "text-green-700" : "text-gray-400"}>{b.status.replaceAll("_", " ")}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Follow-ups" right={overdue ? `${overdue} overdue` : `${openTasks.length} open`} rightTone={overdue ? "red" : undefined}>
            <ul className="mb-3 divide-y divide-gray-100">
              {tasks.length === 0 && <li className="py-2 text-sm text-gray-500">None yet.</li>}
              {tasks.map((t) => (
                <li key={t.id} className={`flex items-center gap-3 py-2 text-sm ${t.done_at ? "text-gray-400 line-through" : ""}`}>
                  <TaskCheckbox taskId={t.id} studentId={id} done={!!t.done_at} />
                  <span className="flex-1">{t.title}</span>
                  <span className={`text-xs ${!t.done_at && t.due_on && t.due_on < today ? "font-semibold text-red-600" : "text-gray-500"}`}>{t.due_on ? fmt(t.due_on) : ""}</span>
                </li>
              ))}
            </ul>
            <TaskForm studentId={id} />
          </Card>

          <Card title="Skill scores" right={`${scores.length} recorded`}>
            {scores.length > 0 && (
              <table className="mb-4 w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-gray-500">
                    <th className="py-1.5 pr-3">Date</th><th className="py-1.5 pr-3">Skill</th><th className="py-1.5 pr-3">NCLC</th><th className="py-1.5 pr-3">From</th><th className="py-1.5">Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {[...scores].reverse().map((sc) => (
                    <tr key={sc.id}>
                      <td className="py-1.5 pr-3 text-gray-500">{fmt(sc.recorded_on)}</td>
                      <td className="py-1.5 pr-3">{sc.skill}</td>
                      <td className="py-1.5 pr-3 font-semibold">{Number(sc.nclc)}</td>
                      <td className="py-1.5 pr-3 text-gray-500">{sc.source}</td>
                      <td className="py-1.5 text-gray-600">{sc.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <ScoreForm studentId={id} />
          </Card>

          <Card title="Private notes" right={`${notes.length}`}>
            <NoteForm studentId={id} />
            <ul className="mt-4 space-y-3">
              {notes.map((n) => (
                <li key={n.id} className="rounded-xl bg-gray-50 p-3 text-sm">
                  <div className="mb-1 text-xs text-gray-400">{fmt(n.created_at)}</div>
                  <div className="whitespace-pre-wrap text-gray-700">{n.body}</div>
                </li>
              ))}
            </ul>
          </Card>

          <Card title="Timeline">
            {events.length === 0 ? (
              <p className="text-sm text-gray-500">Nothing yet.</p>
            ) : (
              <ol className="relative ml-2 border-l border-gray-200">
                {events.slice(0, 40).map((e, i) => (
                  <li key={i} className="mb-3 ml-4">
                    <span className={`absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border-2 border-white ${DOT[e.kind]}`} />
                    <div className="text-xs text-gray-400">{fmt(e.at)}</div>
                    <div className="text-sm text-gray-700">{e.text}</div>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Intake" right={intake ? `updated ${fmt(intake.updated_at)}` : undefined}>
            {intake ? (
              <dl className="space-y-2 text-sm">
                <Row k="Own level guess" v={intake.self_level === "unsure" ? "not sure" : intake.self_level} />
                <Row k="Languages" v={[intake.native_language, intake.other_languages].filter(Boolean).join(" · ")} />
                <Row k="Past exam" v={intake.previous_exam} />
                {intake.previous_scores && <Row k="Past scores" v={SKILLS.map((k) => `${k.key} ${intake.previous_scores?.[k.key] ?? "–"}`).join("  ")} />}
                <Row k="Test" v={[intake.test_booked ? "booked" : "not booked yet", intake.test_date ? fmt(intake.test_date) : null, intake.test_centre].filter(Boolean).join(" · ")} />
                {intake.required_nclc && <Row k="Needs" v={SKILLS.map((k) => `${k.key} ${intake.required_nclc?.[k.key] ?? "–"}`).join("  ")} />}
                <Row k="Study time" v={intake.hours_per_week !== null ? `${intake.hours_per_week} h / week` : null} />
                <Row k="Free for sessions" v={intake.availability} />
                <Row k="Prep so far" v={intake.prep_so_far} />
                <Row k="Biggest worry" v={intake.biggest_worry} />
              </dl>
            ) : (
              <p className="text-sm text-gray-500">
                Not filled in yet. Once they&apos;ve paid, their coaching page asks for it first: past scores, the NCLC they need, test date and centre, study time, when they&apos;re free.
              </p>
            )}
          </Card>

          <Card title="Exam details">
            <StudentForm
              studentId={id}
              s={{
                exam: s.exam,
                target_nclc: s.target_nclc,
                test_date: s.test_date,
                status: s.status as StudentFields["status"],
                final_result: s.final_result,
                testimonial: s.testimonial,
              }}
            />
            {app && (
              <div className="mt-4 space-y-1 border-t border-gray-100 pt-3 text-sm text-gray-600">
                <div className="text-xs font-semibold uppercase tracking-wide text-gray-400">From their application, {fmt(app.created_at)}</div>
                {app.purpose && <div>Purpose: {app.purpose}</div>}
                {app.test_window && <div>Test: {app.test_window}</div>}
                {app.target && <div>Target: {app.target}</div>}
                {app.weak_spots && <div>“{app.weak_spots}”</div>}
                {app.source && <div className="text-xs text-gray-400">{app.source}</div>}
              </div>
            )}
          </Card>

          <Card title="Payments" right={paidTotal ? `${formatCad(paidTotal)} paid` : undefined}>
            <ul className="mb-4 divide-y divide-gray-100 text-sm">
              {pays.map((p) => (
                <li key={p.id} className="py-2">
                  <div className="flex justify-between gap-2">
                    <span>{itemLabel(p.item as PaymentItem)}</span>
                    <span className="font-semibold">{formatCad(p.amount_cents)}</span>
                  </div>
                  <div className="flex justify-between gap-2 text-xs text-gray-500">
                    <span className={p.status === "paid" ? "font-semibold text-green-700" : ""}>
                      {p.status === "paid" ? `paid ${fmt(p.paid_at)}` : p.status === "cancelled" ? "cancelled" : `sent ${fmt(p.created_at)}, not paid`}
                    </span>
                    {p.status !== "paid" && p.status !== "cancelled" && <CancelPaymentButton paymentId={p.id} studentId={id} />}
                  </div>
                </li>
              ))}
            </ul>
            <PaymentCreator studentId={id} foundingLeft={state.foundingLeft + (s.founding ? 1 : 0)} />
          </Card>

          <Card title="Premium+">
            {grant ? (
              <p className="mb-3 text-sm text-gray-700">
                Until <b>{fmt(grant.ends_at)}</b>.
                {activity?.planSource ? ` They also pay for ${activity.plan === "PREMIUM_PLUS" ? grant.restore_plan ?? "a plan" : activity.plan} themselves (${activity.planSource}); that keeps running and comes back when this ends.` : ""}
              </p>
            ) : (
              <p className="mb-3 text-sm text-gray-500">
                {s.user_id ? "Not active. It starts automatically when a programme is paid." : "Starts when they pay for a programme, signed in."}
              </p>
            )}
            {s.user_id && <PremiumControls studentId={id} active={!!grant} />}
          </Card>

          {activity && (
            <Card title="On FrancoLink">
              <div className="mb-3 grid grid-cols-2 gap-2">
                <Mini label="Last active" value={ago(activity.lastSeen)} />
                <Mini label="Active days (30 d)" value={`${activity.activeDays30}`} />
                <Mini label="Streak" value={`${activity.streak ?? 0} d`} sub={activity.longestStreak ? `best ${activity.longestStreak}` : undefined} />
                <Mini label="XP" value={`${activity.xp ?? 0}`} />
                <Mini label="Lessons done" value={`${activity.lessonsDone}`} sub={`${activity.lessonsDone30} in 30 d · ${activity.studyMinutes30} min`} />
                <Mini label="AI tutor" value={`${activity.aiMinutes7} min`} sub={`this week · ${activity.aiMinutes30} in 30 d`} />
              </div>
              <dl className="space-y-2 text-sm">
                <Row k="Plan" v={`${activity.plan ?? "FREE"}${activity.planSource ? ` (pays via ${activity.planSource})` : ""}`} />
                <Row k="Placement" v={activity.placementLevel} />
                <Row k="Level checks" v={activity.levelChecks.length ? activity.levelChecks.map((l) => `${l.level ?? "?"} (${fmt(l.at)})`).join(", ") : "none yet"} />
                <Row
                  k="AI corrections"
                  v={activity.corrections90 ? `${activity.corrections90} in 90 d${activity.topCorrectionTags.length ? `: ${activity.topCorrectionTags.map((t) => `${t.tag} ×${t.n}`).join(", ")}` : ""}` : "none in 90 d"}
                />
                <Row k="Homework" v={`${activity.homeworkSubmitted} submitted, ${activity.homeworkReviewed} reviewed`} />
                <Row k="Review deck" v={`${activity.reviewCards} cards added from lessons`} />
                <Row k="Other live lessons" v={`${activity.otherLessonsDone} done${activity.otherLessonsNext ? ` · next ${new Date(activity.otherLessonsNext).toISOString().slice(0, 10)}` : ""}`} />
              </dl>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

const DOT: Record<TimelineEvent["kind"], string> = {
  application: "bg-gray-400",
  decision: "bg-blue-500",
  payment: "bg-green-500",
  intake: "bg-purple-500",
  session: "bg-primary",
  score: "bg-orange-500",
  note: "bg-gray-300",
  task: "bg-teal-500",
  level: "bg-yellow-500",
};

function Sparkline({ points, target }: { points: number[]; target: number | null }) {
  const W = 200, H = 40, lo = 0, hi = 12;
  const y = (v: number) => H - 4 - ((v - lo) / (hi - lo)) * (H - 8);
  const x = (i: number) => (points.length <= 1 ? W / 2 : 4 + (i / (points.length - 1)) * (W - 8));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 h-10 w-full" aria-hidden>
      {target !== null && <line x1={0} x2={W} y1={y(target)} y2={y(target)} stroke="#94a3b8" strokeDasharray="4 4" strokeWidth={1} />}
      {points.length > 1 && (
        <polyline fill="none" stroke="#f08a24" strokeWidth={2} strokeLinejoin="round" points={points.map((p, i) => `${x(i)},${y(p)}`).join(" ")} />
      )}
      {points.map((p, i) => (
        <circle key={i} cx={x(i)} cy={y(p)} r={i === points.length - 1 ? 3.5 : 2.5} fill="#f08a24" />
      ))}
      {points.length === 0 && <text x={W / 2} y={H / 2 + 4} textAnchor="middle" fontSize="10" fill="#cbd5e1">no scores yet</text>}
    </svg>
  );
}

function Badge({ children, tone }: { children: React.ReactNode; tone: "blue" | "green" | "red" | "gray" | "orange" }) {
  const t = { blue: "bg-blue-50 text-blue-700", green: "bg-green-50 text-green-700", red: "bg-red-50 text-red-700", gray: "bg-gray-100 text-gray-600", orange: "bg-orange-100 text-orange-700" }[tone];
  return <span className={`ml-2 rounded px-2 py-0.5 align-middle text-xs font-bold uppercase ${t}`}>{children}</span>;
}

function Fact({ label, value, sub, warn }: { label: string; value: React.ReactNode; sub?: string; warn?: boolean }) {
  return (
    <div className={`rounded-2xl border bg-white p-3 shadow-sm ${warn ? "border-amber-300" : "border-gray-100"}`}>
      <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">{label}</div>
      <div className="mt-1 truncate font-heading text-base font-extrabold text-primary" title={typeof value === "string" ? value : undefined}>{value}</div>
      {sub && <div className={`truncate text-xs ${warn ? "text-amber-700" : "text-gray-500"}`} title={sub}>{sub}</div>}
    </div>
  );
}

function Mini({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl bg-gray-50 p-2.5">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{label}</div>
      <div className="font-heading text-lg font-extrabold text-primary">{value}</div>
      {sub && <div className="text-[11px] text-gray-500">{sub}</div>}
    </div>
  );
}

function Row({ k, v }: { k: string; v: string | null | undefined }) {
  if (!v) return null;
  return (
    <div className="grid grid-cols-[7.5rem_1fr] gap-2">
      <dt className="text-gray-500">{k}</dt>
      <dd className="text-gray-800">{v}</dd>
    </div>
  );
}

function Card({ title, children, right, rightTone, id }: { title: string; children: React.ReactNode; right?: string; rightTone?: "red"; id?: string }) {
  return (
    <div id={id} className="scroll-mt-20 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="font-heading font-bold text-primary">{title}</h2>
        {right && <span className={`text-xs ${rightTone === "red" ? "font-semibold text-red-600" : "text-gray-400"}`}>{right}</span>}
      </div>
      {children}
    </div>
  );
}
