// One coaching student's file: exam details, skill scores over time, payments,
// Premium+, follow-ups, private notes and their FrancoLink activity.

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { coachUserId, getCoach, getPublicState, svc } from "@/lib/coaching/server";
import { PROGRAMS, SKILLS, formatCad, itemLabel, type PaymentItem, type ProgramKey } from "@/lib/coaching/programs";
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

const fmt = (d: string | null) =>
  d ? new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" }) : "—";

export default async function CoachingStudentPage({ params }: { params: Promise<{ id: string }> }) {
  const coach = await getCoach();
  if (!coach) redirect("/tutor");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();

  const db = svc();
  const { data: s } = await db.from("coaching_students").select("*").eq("id", id).maybeSingle();
  if (!s) notFound();

  const coachId = await coachUserId(coach, db);
  const [scoresRes, notesRes, tasksRes, paysRes, appRes, state] = await Promise.all([
    db.from("coaching_scores").select("id, skill, nclc, source, recorded_on, note").eq("student_id", id).order("recorded_on", { ascending: true }),
    db.from("coaching_notes").select("id, body, created_at").eq("student_id", id).order("created_at", { ascending: false }),
    db.from("coaching_tasks").select("id, title, due_on, done_at").eq("student_id", id).order("done_at", { ascending: true, nullsFirst: true }).order("due_on", { ascending: true, nullsFirst: true }),
    db.from("coaching_payments").select("id, item, amount_cents, status, paid_at, created_at, token").eq("student_id", id).order("created_at", { ascending: true }),
    s.application_id
      ? db.from("coaching_applications").select("test_window, target, weak_spots, source, created_at").eq("id", s.application_id).maybeSingle()
      : Promise.resolve({ data: null }),
    getPublicState(),
  ]);

  // Their account: plan, Premium+ grant, sessions with the coach, recent activity.
  let account: { plan: string | null; source: string | null; lastActive: string | null; xp: number | null } | null = null;
  type Grant = { ends_at: string; restore_plan: string | null };
  let grant = null as Grant | null;
  let sessions: { id: string; title: string; status: string; scheduled_at: string | null }[] = [];
  let levels: { measured_level: string | null; completed_at: string }[] = [];
  if (s.user_id) {
    const [u, g, sp, lt] = await Promise.all([
      db.from("users").select("subscription_plan, subscription_source, last_seen_at, total_xp").eq("id", s.user_id).maybeSingle(),
      db.from("premium_grants").select("ends_at, restore_plan").eq("user_id", s.user_id).eq("kind", "coaching").eq("status", "active").maybeSingle(),
      db
        .from("session_participants")
        .select("tutor_sessions!inner(id, title, status, scheduled_at, tutor_id)")
        .eq("student_id", s.user_id)
        .eq("tutor_sessions.tutor_id", coachId),
      db.from("level_test_attempts").select("measured_level, completed_at").eq("user_id", s.user_id).eq("status", "completed").order("completed_at", { ascending: false }).limit(3),
    ]);
    const ur = u.data as { subscription_plan: string | null; subscription_source: string | null; last_seen_at?: string | null; total_xp?: number | null } | null;
    account = ur ? { plan: ur.subscription_plan, source: ur.subscription_source, lastActive: ur.last_seen_at ?? null, xp: ur.total_xp ?? null } : null;
    grant = (g.data as Grant | null) ?? null;
    sessions = ((sp.data ?? []) as unknown as { tutor_sessions: { id: string; title: string; status: string; scheduled_at: string | null } }[])
      .map((r) => r.tutor_sessions)
      .sort((a, b) => (b.scheduled_at ?? "").localeCompare(a.scheduled_at ?? ""));
    levels = (lt.data ?? []) as typeof levels;
  }

  const scores = (scoresRes.data ?? []) as { id: string; skill: string; nclc: number; source: string; recorded_on: string; note: string | null }[];
  const latest = new Map<string, { nclc: number; recorded_on: string }>();
  for (const sc of scores) latest.set(sc.skill, { nclc: Number(sc.nclc), recorded_on: sc.recorded_on });
  const first = new Map<string, number>();
  for (const sc of scores) if (!first.has(sc.skill)) first.set(sc.skill, Number(sc.nclc));
  const held = sessions.filter((x) => x.status === "completed").length;
  const programLabel = s.program in PROGRAMS ? PROGRAMS[s.program as ProgramKey].label : "Diagnostic";
  const app = appRes.data as { test_window: string | null; target: string | null; weak_spots: string | null; source: string | null; created_at: string } | null;
  const tasks = (tasksRes.data ?? []) as { id: string; title: string; due_on: string | null; done_at: string | null }[];
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="max-w-6xl space-y-6">
      <div>
        <Link href="/tutor/coaching?tab=students" className="text-sm text-gray-500 hover:text-primary">← All students</Link>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-heading font-extrabold text-primary">
              {s.name}
              {s.founding && <span className="ml-2 align-middle rounded bg-orange-100 px-2 py-0.5 text-xs font-bold text-orange-700">FOUNDING</span>}
            </h1>
            <p className="text-sm text-gray-500">
              {s.email} · {programLabel} ({s.status})
              {s.starts_on ? ` · ${fmt(s.starts_on)} → ${fmt(s.ends_on)}` : ""}
            </p>
          </div>
          <div className="flex gap-2">
            {s.user_id ? (
              <>
                <Link href="/messages" className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">Message</Link>
                <Link href="/tutor/sessions/new" className="rounded-lg bg-primary px-3 py-2 text-sm font-bold text-white hover:bg-primary-600">Schedule session</Link>
              </>
            ) : (
              <span className="text-sm text-amber-700">No FrancoLink account yet. It links when they pay, signed in.</span>
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        {SKILLS.map((sk) => {
          const l = latest.get(sk.key);
          const start = first.get(sk.key);
          const gap = l && s.target_nclc ? s.target_nclc - l.nclc : null;
          return (
            <div key={sk.key} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">{sk.en} · {sk.key}</div>
              <div className="mt-1 text-2xl font-heading font-black text-primary">{l ? `NCLC ${l.nclc}` : "—"}</div>
              <div className="text-xs text-gray-500">
                {l
                  ? `${start !== undefined && start !== l.nclc ? `from ${start} · ` : ""}${gap !== null ? (gap <= 0 ? "at target ✓" : `${gap} to target`) : ""}`
                  : "no score yet"}
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-6">
          <Card title="Follow-ups">
            <ul className="divide-y divide-gray-100 mb-3">
              {tasks.length === 0 && <li className="py-2 text-sm text-gray-500">None yet.</li>}
              {tasks.map((t) => (
                <li key={t.id} className={`py-2 flex items-center gap-3 text-sm ${t.done_at ? "text-gray-400 line-through" : ""}`}>
                  <TaskCheckbox taskId={t.id} studentId={id} done={!!t.done_at} />
                  <span className="flex-1">{t.title}</span>
                  <span className={`text-xs ${!t.done_at && t.due_on && t.due_on < today ? "text-red-600 font-semibold" : "text-gray-500"}`}>{t.due_on ? fmt(t.due_on) : ""}</span>
                </li>
              ))}
            </ul>
            <TaskForm studentId={id} />
          </Card>

          <Card title="Skill scores">
            {scores.length > 0 && (
              <table className="w-full text-sm mb-4">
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

          <Card title="Private notes">
            <NoteForm studentId={id} />
            <ul className="mt-4 space-y-3">
              {((notesRes.data ?? []) as { id: string; body: string; created_at: string }[]).map((n) => (
                <li key={n.id} className="rounded-xl bg-gray-50 p-3 text-sm">
                  <div className="text-xs text-gray-400 mb-1">{fmt(n.created_at)}</div>
                  <div className="whitespace-pre-wrap text-gray-700">{n.body}</div>
                </li>
              ))}
            </ul>
          </Card>

          <Card title={`Sessions with you (${held}${s.sessions_total ? ` of ${s.sessions_total}` : ""} held)`}>
            {sessions.length === 0 ? (
              <p className="text-sm text-gray-500">None yet. Use &ldquo;Schedule session&rdquo; and add {s.name.split(" ")[0]} as the student.</p>
            ) : (
              <ul className="divide-y divide-gray-100 text-sm">
                {sessions.map((x) => (
                  <li key={x.id} className="py-2 flex justify-between gap-3">
                    <Link href={`/tutor/sessions/${x.id}`} className="text-primary hover:underline">{x.title}</Link>
                    <span className="text-gray-500">{fmt(x.scheduled_at)} · {x.status}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6">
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
              <div className="mt-4 border-t border-gray-100 pt-3 text-sm text-gray-600 space-y-1">
                <div className="text-xs font-semibold uppercase tracking-wide text-gray-400">From their application, {fmt(app.created_at)}</div>
                {app.test_window && <div>Test: {app.test_window}</div>}
                {app.target && <div>Target: {app.target}</div>}
                {app.weak_spots && <div>“{app.weak_spots}”</div>}
                {app.source && <div className="text-xs text-gray-400">{app.source}</div>}
              </div>
            )}
          </Card>

          <Card title="Payments">
            <ul className="divide-y divide-gray-100 text-sm mb-4">
              {((paysRes.data ?? []) as { id: string; item: string; amount_cents: number; status: string; paid_at: string | null; created_at: string; token: string }[]).map((p) => (
                <li key={p.id} className="py-2">
                  <div className="flex justify-between gap-2">
                    <span>{itemLabel(p.item as PaymentItem)}</span>
                    <span className="font-semibold">{formatCad(p.amount_cents)}</span>
                  </div>
                  <div className="flex justify-between gap-2 text-xs text-gray-500">
                    <span className={p.status === "paid" ? "text-green-700 font-semibold" : ""}>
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
              <p className="text-sm text-gray-700 mb-3">
                Until <b>{fmt(grant.ends_at)}</b>.
                {account?.source ? ` They also pay for ${account.plan === "PREMIUM_PLUS" ? grant.restore_plan ?? "a plan" : account.plan} themselves (${account.source}); that keeps running and comes back when this ends.` : ""}
              </p>
            ) : (
              <p className="text-sm text-gray-500 mb-3">
                {s.user_id ? "Not active. It starts automatically when a programme is paid." : "Starts when they pay for a programme, signed in."}
              </p>
            )}
            {s.user_id && <PremiumControls studentId={id} active={!!grant} />}
          </Card>

          {account && (
            <Card title="On FrancoLink">
              <div className="text-sm text-gray-700 space-y-1">
                <div>Plan: {account.plan ?? "FREE"}{account.source ? ` · pays via ${account.source}` : ""}</div>
                {account.lastActive && <div>Last active: {fmt(account.lastActive)}</div>}
                {account.xp !== null && <div>XP: {account.xp}</div>}
                {levels.length > 0 && <div>Level checks: {levels.map((l) => `${l.measured_level ?? "?"} (${fmt(l.completed_at)})`).join(", ")}</div>}
              </div>
            </Card>
          )}
        </div>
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
