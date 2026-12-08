// The student's side of coaching: find the signed-in person's programme.

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { svc } from "./server";

export interface MyCoaching {
  userId: string;
  student: {
    id: string;
    name: string;
    email: string;
    program: string;
    status: string;
    exam: string | null;
    target_nclc: number | null;
    test_date: string | null;
    sessions_total: number;
    starts_on: string | null;
    ends_on: string | null;
  } | null;
}

/**
 * The signed-in user's coaching record, matched by account and then by email
 * (a student accepted before they had an account links up here the first time
 * they visit). Redirects to login, back to `next`, when signed out.
 */
export async function myCoaching(next: string): Promise<MyCoaching> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login/student?next=${encodeURIComponent(next)}`);

  const db = svc();
  const cols = "id, name, email, program, status, exam, target_nclc, test_date, sessions_total, starts_on, ends_on, user_id";
  let { data } = await db
    .from("coaching_students")
    .select(cols)
    .eq("user_id", user.id)
    .neq("status", "cancelled")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!data && user.email) {
    const byEmail = await db
      .from("coaching_students")
      .select(cols)
      .eq("email", user.email.toLowerCase())
      .is("user_id", null)
      .neq("status", "cancelled")
      .limit(1)
      .maybeSingle();
    if (byEmail.data) {
      await db.from("coaching_students").update({ user_id: user.id }).eq("id", byEmail.data.id);
      data = byEmail.data;
    }
  }

  return { userId: user.id, student: data as MyCoaching["student"] };
}
