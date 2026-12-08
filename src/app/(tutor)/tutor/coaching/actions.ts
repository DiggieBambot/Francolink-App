"use server";

// Everything the coach does in /tutor/coaching. Every action checks the caller
// is the coach (requireCoach) before touching the service-role tables.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  coachUserId,
  connectToCoach,
  ensureAutoTasks,
  findUserIdByEmail,
  grantCoachingPlus,
  requireCoach,
  svc,
} from "@/lib/coaching/server";
import {
  DIAGNOSTIC,
  FOUNDING_EXAM_READY_CENTS,
  formatCad,
  itemLabel,
  listPriceCents,
  programOf,
  isPart2,
  type PaymentItem,
} from "@/lib/coaching/programs";
import { revokeGrant } from "@/lib/billing/premium-grants";
import { sendTransactionalEmail, firstNameOf } from "@/lib/email/transactional";
import { emailShell, escapeHtml } from "@/lib/email/shell";
import { APP_URL } from "@/lib/site/hosts";

const ROOT = "/tutor/coaching";

function done(studentId?: string) {
  revalidatePath(ROOT);
  if (studentId) revalidatePath(`${ROOT}/students/${studentId}`);
}

function payUrl(token: string) {
  return `${APP_URL}/coaching/pay/${token}`;
}

async function emailStudent(email: string, name: string, subject: string, paragraphs: string[], cta?: { href: string; text: string }) {
  const first = firstNameOf(name, email);
  const bodyHtml = paragraphs
    .map((p) => `<p style="margin:0 0 16px 0;font-size:16px;">${escapeHtml(p)}</p>`)
    .join("");
  await sendTransactionalEmail(
    email,
    subject,
    emailShell({ firstName: first, bodyHtml, ctaHref: cta?.href ?? `${APP_URL}/dashboard`, ctaText: cta?.text ?? "Open FrancoLink" }),
    `Hi ${first},\n\n${paragraphs.join("\n\n")}${cta ? `\n\n${cta.text}: ${cta.href}` : ""}\n\nFrancoLink`,
  );
}

const NCLC = /(\d{1,2})/;

/** Create (or reuse) the student row for an application. */
async function studentForApplication(appId: string) {
  const db = svc();
  const { data: app } = await db.from("coaching_applications").select("*").eq("id", appId).single();
  if (!app) throw new Error("Application not found");

  const { data: existing } = await db.from("coaching_students").select("id, user_id").eq("email", app.email).maybeSingle();
  if (existing) return { app, studentId: existing.id as string, userId: existing.user_id as string | null };

  const userId = await findUserIdByEmail(db, app.email);
  const target = app.target ? Number(NCLC.exec(app.target)?.[1]) || null : null;
  const { data: created, error } = await db
    .from("coaching_students")
    .insert({
      application_id: app.id,
      user_id: userId,
      email: app.email,
      name: app.name,
      exam: app.exam,
      purpose: app.purpose,
      target_nclc: target,
    })
    .select("id")
    .single();
  if (error || !created) throw new Error(error?.message || "Couldn't create the student");
  await ensureAutoTasks(db, created.id);
  return { app, studentId: created.id as string, userId };
}

async function createPaymentRow(studentId: string, item: PaymentItem, amountCents: number, note: string | null) {
  const { data, error } = await svc()
    .from("coaching_payments")
    .insert({ student_id: studentId, item, amount_cents: amountCents, note })
    .select("token")
    .single();
  if (error || !data) throw new Error(error?.message || "Couldn't create the payment link");
  return data.token as string;
}

/** Accept an application (or offer a waitlist spot): diagnostic link by email. */
export async function acceptApplication(appId: string) {
  const coach = await requireCoach();
  const db = svc();
  const { app, studentId, userId } = await studentForApplication(appId);
  if (userId) await connectToCoach(db, await coachUserId(coach, db), userId);

  const token = await createPaymentRow(studentId, "diagnostic", DIAGNOSTIC.priceCents, null);
  const wasWaiting = app.status === "waitlisted";
  await db
    .from("coaching_applications")
    .update({
      status: "accepted",
      decided_at: new Date().toISOString(),
      ...(wasWaiting ? { offered_at: new Date().toISOString() } : {}),
    })
    .eq("id", appId);

  await emailStudent(
    app.email,
    app.name,
    wasWaiting ? "A coaching spot is open for you" : "Your TCF/TEF coaching application: next step",
    [
      wasWaiting
        ? "Good news: a spot in TCF/TEF coaching has opened, and you're next on the waitlist."
        : "Thanks for applying. I'd be glad to work with you.",
      `The first step is a ${DIAGNOSTIC.minutes}-minute diagnostic session (${formatCad(DIAGNOSTIC.priceCents)} CAD). We test your speaking and writing in exam format, and you get an estimated NCLC level for each skill and a written plan. If you join a programme, the fee is credited.`,
      "Open the link below and sign in with this email address. No account yet? Create a free one with the same email; it takes a minute. After paying, you'll fill in a short intake and pick a time that suits you.",
    ],
    { href: payUrl(token), text: "Book my diagnostic" },
  );
  done();
}

export async function waitlistApplication(appId: string) {
  await requireCoach();
  const db = svc();
  const { data: app } = await db
    .from("coaching_applications")
    .update({ status: "waitlisted", decided_at: new Date().toISOString() })
    .eq("id", appId)
    .select("email, name")
    .single();
  if (app) {
    await emailStudent(app.email, app.name, "You're on the TCF/TEF coaching waitlist", [
      "Thanks for applying. This intake is full right now, so I've put you on the waitlist. Spots are offered in the order people joined, and I'll email you as soon as one is yours.",
      "In the meantime, FrancoLink Premium gives you self-study lessons, the review deck and speaking practice, so you're ahead when your spot opens.",
    ], { href: `${APP_URL}/pricing`, text: "Start Premium while you wait" });
  }
  done();
}

export async function declineApplication(appId: string, sendEmail: boolean) {
  await requireCoach();
  const db = svc();
  const { data: app } = await db
    .from("coaching_applications")
    .update({ status: "declined", decided_at: new Date().toISOString() })
    .eq("id", appId)
    .select("email, name")
    .single();
  if (app && sendEmail) {
    await emailStudent(app.email, app.name, "About your TCF/TEF coaching application", [
      "Thank you for applying. I don't think 1-on-1 coaching is the best fit for you right now, and I'd rather tell you honestly than take your money.",
      "FrancoLink's self-study lessons and the free level check are a good place to build up first. You're welcome to apply again later.",
    ], { href: `${APP_URL}/student/level-check`, text: "Take the free level check" });
  }
  done();
}

export async function saveApplicationNote(appId: string, note: string) {
  await requireCoach();
  await svc().from("coaching_applications").update({ coach_note: note.slice(0, 2000) || null }).eq("id", appId);
  done();
}

const PaymentInput = z.object({
  studentId: z.uuid(),
  item: z.enum(["diagnostic", "exam_ready", "exam_ready_part1", "exam_ready_part2", "intensive", "intensive_part1", "intensive_part2"]),
  amountCents: z.number().int().min(0).max(1_000_000),
  note: z.string().max(300).optional().default(""),
  founding: z.boolean().optional().default(false),
  sendEmail: z.boolean().optional().default(true),
});

/** Suggested price: list, minus a paid diagnostic on a full or part-1 programme. */
export async function suggestedPrice(studentId: string, item: PaymentItem, founding: boolean): Promise<number> {
  await requireCoach();
  let cents = founding && item === "exam_ready" ? FOUNDING_EXAM_READY_CENTS : listPriceCents(item);
  if (programOf(item) && !isPart2(item)) {
    const { count } = await svc()
      .from("coaching_payments")
      .select("id", { count: "exact", head: true })
      .eq("student_id", studentId)
      .eq("item", "diagnostic")
      .eq("status", "paid");
    if ((count ?? 0) > 0) cents = Math.max(0, cents - DIAGNOSTIC.priceCents);
  }
  return cents;
}

export async function createPayment(raw: z.input<typeof PaymentInput>) {
  await requireCoach();
  const input = PaymentInput.parse(raw);
  const db = svc();
  const { data: student } = await db.from("coaching_students").select("email, name").eq("id", input.studentId).single();
  if (!student) throw new Error("Student not found");

  const token = await createPaymentRow(input.studentId, input.item, input.amountCents, input.note || null);
  if (input.founding) await db.from("coaching_students").update({ founding: true }).eq("id", input.studentId);

  if (input.sendEmail) {
    const label = itemLabel(input.item);
    await emailStudent(student.email, student.name, `Your payment link: ${label}`, [
      `Here's your link for ${label}: ${formatCad(input.amountCents)} CAD.${input.note ? ` ${input.note}` : ""}`,
      programOf(input.item) && !isPart2(input.item)
        ? "Your programme and your Premium+ access start as soon as it's paid."
        : "Sign in (or create a free account) with this email address to pay.",
    ], { href: payUrl(token), text: "Pay now" });
  }
  done(input.studentId);
  return { url: payUrl(token) };
}

export async function cancelPayment(paymentId: string, studentId: string) {
  await requireCoach();
  await svc().from("coaching_payments").update({ status: "cancelled" }).eq("id", paymentId).neq("status", "paid");
  done(studentId);
}

const StudentInput = z.object({
  exam: z.string().max(40).nullable(),
  target_nclc: z.number().int().min(1).max(12).nullable(),
  test_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  status: z.enum(["diagnostic", "active", "completed", "paused", "cancelled"]),
  final_result: z.string().max(200).nullable(),
  testimonial: z.string().max(2000).nullable(),
});

export async function updateStudent(studentId: string, raw: z.input<typeof StudentInput>) {
  await requireCoach();
  const input = StudentInput.parse(raw);
  const db = svc();
  const { data: before } = await db.from("coaching_students").select("test_date").eq("id", studentId).single();
  await db.from("coaching_students").update(input).eq("id", studentId);

  // A moved exam moves the exam follow-ups with it.
  if (before && before.test_date !== input.test_date) {
    await db.from("coaching_tasks").delete().eq("student_id", studentId).in("auto_key", ["pre_exam", "post_exam"]).is("done_at", null);
  }
  await ensureAutoTasks(db, studentId);
  done(studentId);
}

export async function addScore(studentId: string, skill: string, nclc: number, source: string, note: string) {
  await requireCoach();
  const parsed = z
    .object({ skill: z.enum(["CO", "CE", "EO", "EE"]), nclc: z.number().min(0).max(12), source: z.enum(["diagnostic", "mock", "session", "exam"]) })
    .parse({ skill, nclc, source });
  await svc().from("coaching_scores").insert({ student_id: studentId, ...parsed, note: note.slice(0, 300) || null });
  done(studentId);
}

export async function addNote(studentId: string, body: string) {
  await requireCoach();
  const text = body.trim().slice(0, 5000);
  if (text) await svc().from("coaching_notes").insert({ student_id: studentId, body: text });
  done(studentId);
}

export async function addTask(studentId: string, title: string, dueOn: string | null) {
  await requireCoach();
  const t = title.trim().slice(0, 200);
  if (t) await svc().from("coaching_tasks").insert({ student_id: studentId, title: t, due_on: dueOn || null });
  done(studentId);
}

export async function toggleTask(taskId: string, studentId: string, isDone: boolean) {
  await requireCoach();
  await svc().from("coaching_tasks").update({ done_at: isDone ? new Date().toISOString() : null }).eq("id", taskId);
  done(studentId);
}

/** Push Premium+ out by `days` from its current end (or from today). */
export async function extendPremium(studentId: string, days: number) {
  await requireCoach();
  const db = svc();
  const { data: s } = await db.from("coaching_students").select("user_id").eq("id", studentId).single();
  if (!s?.user_id) throw new Error("This student hasn't got a FrancoLink account yet");
  const { data: live } = await db
    .from("premium_grants")
    .select("ends_at")
    .eq("user_id", s.user_id)
    .eq("kind", "coaching")
    .eq("status", "active")
    .maybeSingle();
  const from = live ? new Date(live.ends_at) : new Date();
  const n = Math.max(1, Math.min(120, Math.round(days)));
  await grantCoachingPlus(db, s.user_id, studentId, new Date(from.getTime() + n * 86_400_000));
  done(studentId);
}

export async function endPremium(studentId: string) {
  await requireCoach();
  const db = svc();
  const { data: s } = await db.from("coaching_students").select("user_id").eq("id", studentId).single();
  if (!s?.user_id) return;
  const { data: live } = await db
    .from("premium_grants")
    .select("id")
    .eq("user_id", s.user_id)
    .eq("kind", "coaching")
    .eq("status", "active")
    .maybeSingle();
  if (live) await revokeGrant(db, live.id);
  done(studentId);
}

const SettingsInput = z.object({
  capacity: z.number().int().min(0).max(50),
  accepting: z.boolean(),
  next_intake_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  next_spot_note: z.string().max(80).nullable(),
  founding_spots: z.number().int().min(0).max(20),
  make_me_coach: z.boolean().optional().default(false),
});

export async function saveSettings(raw: z.input<typeof SettingsInput>) {
  const coach = await requireCoach();
  const input = SettingsInput.parse(raw);
  const { make_me_coach, ...rest } = input;
  await svc()
    .from("coaching_settings")
    .update({ ...rest, ...(make_me_coach ? { coach_user_id: coach.userId } : {}), updated_at: new Date().toISOString() })
    .eq("id", 1);
  revalidatePath(ROOT);
  revalidatePath("/site/tcf-tef-coaching");
}
