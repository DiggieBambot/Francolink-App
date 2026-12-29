// Booking coaching sessions.
//
// A coaching session is a normal row in `bookings` (see
// 20261209_coaching_booking_intake.sql): same no-overlap guard, same lesson
// room, same reminders and calendar sync as a Live Lesson. What differs is how
// it is paid for. The money moved earlier, through coaching_payments, so the
// booking costs nothing and pays the tutor nothing, and what the student may
// book is worked out here from what they have paid for.

import type { SupabaseClient } from "@supabase/supabase-js";
import { getBookableSlots, isSlotStillBookable, HOLD_MINUTES, type TutorAvailability } from "@/lib/booking/availability";
import { confirmBooking } from "@/lib/booking/confirm";
import { DIAGNOSTIC, SESSION_MINUTES, programOf, isPart2, type PaymentItem } from "./programs";
import { getSettings, svc } from "./server";

export const COACHING_DURATIONS = [SESSION_MINUTES, DIAGNOSTIC.minutes];

/** Statuses that use up a session. A late student cancellation counts too. */
const USED = ["pending_payment", "confirmed", "completed", "no_show_student"];

export interface CoachingBookingRow {
  id: string;
  starts_at: string;
  ends_at: string;
  duration_minutes: number;
  status: string;
  room_session_id: string | null;
  refund_status: string | null;
}

export interface Entitlement {
  diagnostic: { paid: boolean; used: number };
  sessions: { allowed: number; used: number; total: number; waitingOnPart2: boolean };
  /** The length the next booking will be, or null when nothing is left to book. */
  next: number | null;
  bookings: CoachingBookingRow[];
}

function counts(b: CoachingBookingRow): boolean {
  if (USED.includes(b.status)) return true;
  return b.status === "cancelled_by_student" && b.refund_status === "none";
}

export async function getEntitlement(studentId: string, db: SupabaseClient = svc()): Promise<Entitlement> {
  const [{ data: student }, { data: pays }, { data: rows }] = await Promise.all([
    db.from("coaching_students").select("sessions_total").eq("id", studentId).maybeSingle(),
    db.from("coaching_payments").select("item").eq("student_id", studentId).eq("status", "paid"),
    db
      .from("bookings")
      .select("id, starts_at, ends_at, duration_minutes, status, room_session_id, refund_status")
      .eq("coaching_student_id", studentId)
      .order("starts_at", { ascending: true }),
  ]);

  const items = (pays ?? []).map((p) => p.item as PaymentItem);
  const bookings = (rows ?? []) as CoachingBookingRow[];
  const used = bookings.filter(counts);

  const diagnosticPaid = items.includes("diagnostic");
  const diagnosticUsed = used.filter((b) => b.duration_minutes === DIAGNOSTIC.minutes).length;

  const total = student?.sessions_total ?? 0;
  const full = items.some((i) => programOf(i) && !i.endsWith("_part1") && !isPart2(i));
  const part1 = items.some((i) => i.endsWith("_part1"));
  const part2 = items.some((i) => isPart2(i));
  // Paying in two parts opens the first half of the sessions, the second
  // payment opens the rest.
  const allowed = full || (part1 && part2) ? total : part1 ? Math.ceil(total / 2) : 0;
  const sessionsUsed = used.filter((b) => b.duration_minutes === SESSION_MINUTES).length;

  let next: number | null = null;
  if (diagnosticPaid && diagnosticUsed === 0) next = DIAGNOSTIC.minutes;
  else if (sessionsUsed < allowed) next = SESSION_MINUTES;

  return {
    diagnostic: { paid: diagnosticPaid, used: diagnosticUsed },
    sessions: { allowed, used: sessionsUsed, total, waitingOnPart2: part1 && !part2 && sessionsUsed >= allowed && allowed < total },
    next,
    bookings,
  };
}

export async function coachingSlots(duration: number): Promise<TutorAvailability | null> {
  const { coach_user_id } = await getSettings();
  if (!coach_user_id) return null;
  return getBookableSlots(coach_user_id, { durations: [duration], ignoreListing: true });
}

export class BookingRefused extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

/**
 * Book one session for a coaching student, at a time from the coach's
 * Availability. Called for the student themself or by the coach on their
 * behalf; the caller has already checked which.
 */
export async function bookCoachingSession(studentId: string, startIso: string, note?: string): Promise<string> {
  const db = svc();
  const { coach_user_id: coachId } = await getSettings(db);
  if (!coachId) throw new BookingRefused("Coaching isn't set up yet.", 503);

  const { data: student } = await db
    .from("coaching_students")
    .select("id, user_id, status")
    .eq("id", studentId)
    .maybeSingle();
  if (!student) throw new BookingRefused("No such student.", 404);
  if (!student.user_id) throw new BookingRefused("This student hasn't linked a FrancoLink account yet.", 409);
  if (student.status === "cancelled") throw new BookingRefused("This programme was cancelled.", 409);

  const ent = await getEntitlement(studentId, db);
  if (!ent.next) {
    throw new BookingRefused(
      ent.sessions.waitingOnPart2
        ? "The second payment opens the rest of the sessions."
        : "There are no sessions left to book.",
      402,
    );
  }
  const duration = ent.next;

  const free = await isSlotStillBookable(coachId, startIso, duration, new Date(), {
    ignoreListing: true,
    allowedDurations: COACHING_DURATIONS,
  });
  if (!free) throw new BookingRefused("That time was just taken. Pick another slot.", 409);

  const start = new Date(startIso);
  const end = new Date(start.getTime() + duration * 60_000);
  const { data: booking, error } = await db
    .from("bookings")
    .insert({
      tutor_id: coachId,
      student_id: student.user_id,
      coaching_student_id: studentId,
      starts_at: start.toISOString(),
      ends_at: end.toISOString(),
      duration_minutes: duration,
      status: "pending_payment",
      price_cents: 0,
      tutor_pay_cents: 0,
      currency: "CAD",
      tier: "coaching",
      is_trial: false,
      paid_with: "coaching",
      expires_at: new Date(Date.now() + HOLD_MINUTES * 60_000).toISOString(),
      student_note: note?.trim() || null,
    })
    .select("id")
    .single();

  if (error || !booking) {
    if (error?.code === "23P01" || error?.code === "23505") {
      throw new BookingRefused("That time was just taken. Pick another slot.", 409);
    }
    console.error("[coaching/book] insert failed", error);
    throw new BookingRefused("Couldn't book that time.", 500);
  }

  // Same transition as a paid Live Lesson: room, emails, calendar.
  const ok = await confirmBooking(booking.id);
  if (!ok) {
    await db.from("bookings").update({ status: "expired" }).eq("id", booking.id);
    throw new BookingRefused("Couldn't confirm that booking. Please try again.", 500);
  }
  return booking.id;
}
