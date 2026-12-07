// POST /api/coaching/book — book a coaching session at one of the coach's open
// times. The student books for themself; the coach may pass student_id to book
// on a student's behalf.

import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCoach, svc } from "@/lib/coaching/server";
import { bookCoachingSession, BookingRefused } from "@/lib/coaching/booking";

export const runtime = "nodejs";

const Body = z.object({
  start: z.string().datetime(),
  note: z.string().max(500).optional().default(""),
  student_id: z.string().uuid().optional(),
});

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  let input;
  try {
    input = Body.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "That booking isn't valid." }, { status: 400 });
  }

  let studentId: string | null = null;
  if (input.student_id) {
    if (!(await getCoach())) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
    studentId = input.student_id;
  } else {
    const { data } = await svc()
      .from("coaching_students")
      .select("id")
      .eq("user_id", user.id)
      .neq("status", "cancelled")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    studentId = data?.id ?? null;
  }
  if (!studentId) return NextResponse.json({ error: "No coaching programme on this account." }, { status: 404 });

  try {
    const bookingId = await bookCoachingSession(studentId, input.start, input.note);
    return NextResponse.json({ booking_id: bookingId });
  } catch (e) {
    if (e instanceof BookingRefused) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("[coaching/book]", e);
    return NextResponse.json({ error: "Couldn't book that time." }, { status: 500 });
  }
}
