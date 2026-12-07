// Server-side helpers for coaching. Every coaching table is service-role only,
// so the caller is always checked here first (requireCoach) and the service
// client does the reading and writing.

import { createClient as createServiceClient, type SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { GRACE_DAYS, PROGRAMS, type ProgramKey } from "./programs";

export function svc(): SupabaseClient {
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } },
  );
}

export interface CoachingSettings {
  coach_user_id: string | null;
  capacity: number;
  accepting: boolean;
  next_intake_on: string | null;
  next_spot_note: string | null;
  founding_spots: number;
}

export async function getSettings(db = svc()): Promise<CoachingSettings> {
  const { data } = await db
    .from("coaching_settings")
    .select("coach_user_id, capacity, accepting, next_intake_on, next_spot_note, founding_spots")
    .eq("id", 1)
    .maybeSingle();
  return (
    (data as CoachingSettings | null) ?? {
      coach_user_id: null,
      capacity: 5,
      accepting: true,
      next_intake_on: null,
      next_spot_note: null,
      founding_spots: 3,
    }
  );
}

/** Students holding a spot: in a live programme, or between diagnostic and enrolling. */
export async function spotsTaken(db = svc()): Promise<number> {
  const { count } = await db
    .from("coaching_students")
    .select("id", { count: "exact", head: true })
    .eq("status", "active");
  return count ?? 0;
}

export interface PublicCoachingState {
  open: boolean;
  spotsLeft: number;
  capacity: number;
  nextIntakeOn: string | null;
  nextSpotNote: string | null;
  waiting: number;
  foundingLeft: number;
}

/** What the public page needs: open or full, and the honest numbers. */
export async function getPublicState(): Promise<PublicCoachingState> {
  const db = svc();
  const [settings, taken, waitingRes, foundingRes] = await Promise.all([
    getSettings(db),
    spotsTaken(db),
    db
      .from("coaching_applications")
      .select("id", { count: "exact", head: true })
      .eq("status", "waitlisted"),
    db
      .from("coaching_students")
      .select("id", { count: "exact", head: true })
      .eq("founding", true),
  ]);
  const spotsLeft = Math.max(0, settings.capacity - taken);
  return {
    open: settings.accepting && spotsLeft > 0,
    spotsLeft,
    capacity: settings.capacity,
    nextIntakeOn: settings.next_intake_on,
    nextSpotNote: settings.next_spot_note,
    waiting: waitingRes.count ?? 0,
    foundingLeft: Math.max(0, settings.founding_spots - (foundingRes.count ?? 0)),
  };
}

export interface Coach {
  userId: string;
  email: string;
  name: string;
  isAdmin: boolean;
}

/** The signed-in user if they may run coaching (an admin, or the named coach). */
export async function getCoach(): Promise<Coach | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const db = svc();
  const [{ data: me }, settings] = await Promise.all([
    db.from("users").select("role, name, email").eq("id", user.id).maybeSingle(),
    getSettings(db),
  ]);
  const isAdmin = me?.role === "ADMIN";
  if (!isAdmin && settings.coach_user_id !== user.id) return null;
  return {
    userId: user.id,
    email: me?.email || user.email || "",
    name: me?.name || "Coach",
    isAdmin,
  };
}

export async function requireCoach(): Promise<Coach> {
  const coach = await getCoach();
  if (!coach) throw new Error("Not allowed");
  return coach;
}

/** The account the students are connected to: the named coach, else the caller. */
export async function coachUserId(caller: Coach, db = svc()): Promise<string> {
  const s = await getSettings(db);
  return s.coach_user_id ?? caller.userId;
}

/** Connect a student account to the coach, so 1:1 messages work. Idempotent. */
export async function connectToCoach(db: SupabaseClient, coachId: string, studentUserId: string) {
  const { data: existing } = await db
    .from("tutor_students")
    .select("status")
    .eq("tutor_id", coachId)
    .eq("student_id", studentUserId)
    .maybeSingle();
  if (existing?.status === "active") return;
  if (existing) {
    await db
      .from("tutor_students")
      .update({ status: "active", assigned_at: new Date().toISOString() })
      .eq("tutor_id", coachId)
      .eq("student_id", studentUserId);
    return;
  }
  const { error } = await db.from("tutor_students").insert({
    tutor_id: coachId,
    student_id: studentUserId,
    status: "active",
    assigned_at: new Date().toISOString(),
  });
  if (error && error.code !== "23505") console.error("[coaching] connect failed", error);
}

export async function findUserIdByEmail(db: SupabaseClient, email: string): Promise<string | null> {
  const { data } = await db
    .from("users")
    .select("id")
    .ilike("email", email.replace(/[\\%_]/g, (c) => `\\${c}`))
    .limit(1);
  return data?.[0]?.id ?? null;
}

const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
const isoDate = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Start (or restart) a programme: dates, session count, Premium+, follow-ups.
 * Called by the webhook when a programme payment (full or part 1) is paid.
 */
export async function startProgram(db: SupabaseClient, studentId: string, program: ProgramKey) {
  const p = PROGRAMS[program];
  const start = new Date();
  const end = addDays(start, p.weeks * 7);

  const { data: student } = await db
    .from("coaching_students")
    .update({
      program,
      status: "active",
      sessions_total: p.sessions,
      starts_on: isoDate(start),
      ends_on: isoDate(end),
    })
    .eq("id", studentId)
    .select("id, user_id, test_date")
    .single();

  if (student?.user_id) {
    await grantCoachingPlus(db, student.user_id, studentId, addDays(end, GRACE_DAYS));
  }
  await ensureAutoTasks(db, studentId);
}

/**
 * Premium+ until `endsAt`. Works for paying users too: the plan is raised to
 * PREMIUM_PLUS and their own plan is kept on the grant (restore_plan) for when
 * it ends. Their own billing is left alone.
 */
export async function grantCoachingPlus(
  db: SupabaseClient,
  userId: string,
  studentId: string,
  endsAt: Date,
) {
  const { data: user } = await db
    .from("users")
    .select("subscription_plan, subscription_source")
    .eq("id", userId)
    .maybeSingle();
  if (!user) return;

  const { data: live } = await db
    .from("premium_grants")
    .select("id, ends_at, restore_plan")
    .eq("user_id", userId)
    .eq("kind", "coaching")
    .eq("status", "active")
    .maybeSingle();

  if (live) {
    if (new Date(live.ends_at) < endsAt) {
      await db.from("premium_grants").update({ ends_at: endsAt.toISOString() }).eq("id", live.id);
    }
  } else {
    const current = (user.subscription_plan as string | null) || "FREE";
    await db.from("premium_grants").insert({
      user_id: userId,
      plan: "PREMIUM_PLUS",
      kind: "coaching",
      ends_at: endsAt.toISOString(),
      reason: "TCF/TEF coaching programme",
      restore_plan: current === "PREMIUM_PLUS" ? "PREMIUM_PLUS" : current,
      coaching_student_id: studentId,
    });
  }

  // A paying user keeps their own subscription_ends_at; only a grant-only
  // user shows the grant's end date.
  const patch: Record<string, string> = { subscription_plan: "PREMIUM_PLUS" };
  if (!user.subscription_source) {
    patch.subscription_ends_at = endsAt.toISOString();
    patch.subscription_started_at = new Date().toISOString();
  }
  await db.from("users").update(patch).eq("id", userId);
}

/** Follow-ups the app creates itself. Re-running adds nothing twice. */
export async function ensureAutoTasks(db: SupabaseClient, studentId: string) {
  const { data: s } = await db
    .from("coaching_students")
    .select("starts_on, ends_on, test_date, status")
    .eq("id", studentId)
    .maybeSingle();
  if (!s) return;

  const tasks: { auto_key: string; title: string; due_on: string | null }[] = [];
  if (s.status === "diagnostic") {
    tasks.push({ auto_key: "diagnostic_plan", title: "Send the written plan after the diagnostic", due_on: null });
  }
  if (s.starts_on && s.ends_on) {
    const start = new Date(s.starts_on);
    const end = new Date(s.ends_on);
    tasks.push(
      { auto_key: "mock_1", title: "Timed mock 1 + written feedback", due_on: isoDate(addDays(start, 21)) },
      { auto_key: "mock_2", title: "Timed mock 2 + written feedback", due_on: isoDate(addDays(start, 45)) },
      { auto_key: "part2_check", title: "Check part 2 payment (if paying in two parts)", due_on: isoDate(addDays(start, 28)) },
      { auto_key: "wrap_up", title: "Last session: exam-day plan", due_on: isoDate(end) },
    );
  }
  if (s.test_date) {
    const t = new Date(s.test_date);
    tasks.push(
      { auto_key: "pre_exam", title: "Check in 3 days before the exam", due_on: isoDate(addDays(t, -3)) },
      { auto_key: "post_exam", title: "Ask for their score and a testimonial", due_on: isoDate(addDays(t, 14)) },
    );
  }
  if (!tasks.length) return;
  await db
    .from("coaching_tasks")
    .upsert(
      tasks.map((t) => ({ ...t, student_id: studentId })),
      { onConflict: "student_id,auto_key", ignoreDuplicates: true },
    );
}
