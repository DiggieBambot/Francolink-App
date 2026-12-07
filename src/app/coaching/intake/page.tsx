// /coaching/intake — the questionnaire a student fills in after paying, before
// the diagnostic. They can come back and update it.

import type { Metadata } from "next";
import Link from "next/link";
import { myCoaching } from "@/lib/coaching/student";
import { svc } from "@/lib/coaching/server";
import { IntakeForm, type IntakeInitial } from "./form";

export const metadata: Metadata = { title: "Coaching intake | FrancoLink", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function IntakePage() {
  const { student } = await myCoaching("/coaching/intake");
  if (!student) return <p className="text-gray-600">There&apos;s no coaching programme on this account.</p>;

  const { data } = await svc().from("coaching_intakes").select("*").eq("student_id", student.id).maybeSingle();
  const initial: IntakeInitial = data
    ? (data as IntakeInitial)
    : { test_date: student.test_date, required_nclc: student.target_nclc ? { CO: student.target_nclc, CE: student.target_nclc, EO: student.target_nclc, EE: student.target_nclc } : null };

  return (
    <div className="space-y-6">
      <Link href="/coaching" className="text-sm font-semibold text-gray-500 hover:text-primary">
        ← Your coaching
      </Link>
      <div>
        <h1 className="font-heading text-3xl font-extrabold text-primary">{data ? "Your intake" : "Before your diagnostic"}</h1>
        <p className="mt-2 text-gray-600">
          About 5 minutes. Your answers shape the diagnostic and the plan, so the session is spent on French, not
          questions. Only your coach sees them.
        </p>
      </div>
      <IntakeForm initial={initial} exam={student.exam} />
    </div>
  );
}
