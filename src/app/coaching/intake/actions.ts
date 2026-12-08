"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { myCoaching } from "@/lib/coaching/student";
import { svc } from "@/lib/coaching/server";
import { emailCoach } from "@/lib/coaching/email";

const Nclc = z.coerce.number().min(0).max(12).optional().catch(undefined);
const Skills = z.object({ CO: Nclc, CE: Nclc, EO: Nclc, EE: Nclc });

const Intake = z.object({
  self_level: z.enum(["A1", "A2", "B1", "B2", "C1", "C2", "unsure"]).optional().catch(undefined),
  native_language: z.string().trim().max(80).optional(),
  other_languages: z.string().trim().max(160).optional(),
  previous_exam: z.string().trim().max(160).optional(),
  previous_scores: Skills,
  test_booked: z.boolean(),
  test_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().catch(undefined),
  test_centre: z.string().trim().max(160).optional(),
  required_nclc: Skills,
  timezone: z.string().trim().max(64).optional(),
  availability: z.string().trim().max(500).optional(),
  hours_per_week: z.coerce.number().int().min(0).max(80).optional().catch(undefined),
  prep_so_far: z.string().trim().max(1500).optional(),
  biggest_worry: z.string().trim().max(1500).optional(),
  phone: z.string().trim().max(40).optional(),
});

export type IntakeInput = z.input<typeof Intake>;

function compact(o: Record<string, number | undefined>) {
  const out = Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === "number"));
  return Object.keys(out).length ? out : null;
}

export async function saveIntake(raw: IntakeInput): Promise<{ ok: true } | { ok: false; error: string }> {
  const { student } = await myCoaching("/coaching/intake");
  if (!student) return { ok: false, error: "No coaching programme on this account." };

  const parsed = Intake.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Some answers aren't valid. Check the form and try again." };
  const v = parsed.data;
  const blank = (s?: string) => (s ? s : null);

  const db = svc();
  const { data: existing } = await db.from("coaching_intakes").select("id").eq("student_id", student.id).maybeSingle();
  const row = {
    student_id: student.id,
    self_level: v.self_level ?? null,
    native_language: blank(v.native_language),
    other_languages: blank(v.other_languages),
    previous_exam: blank(v.previous_exam),
    previous_scores: compact(v.previous_scores),
    test_booked: v.test_booked,
    test_date: v.test_date ?? null,
    test_centre: blank(v.test_centre),
    required_nclc: compact(v.required_nclc),
    timezone: blank(v.timezone),
    availability: blank(v.availability),
    hours_per_week: v.hours_per_week ?? null,
    prep_so_far: blank(v.prep_so_far),
    biggest_worry: blank(v.biggest_worry),
    phone: blank(v.phone),
    updated_at: new Date().toISOString(),
  };
  const { error } = await db.from("coaching_intakes").upsert(row, { onConflict: "student_id" });
  if (error) {
    console.error("[coaching/intake] save failed", error);
    return { ok: false, error: "Couldn't save. Please try again." };
  }

  // Keep the file's headline facts in step: the real test date, and the
  // target as the highest NCLC they need in any skill.
  const patch: Record<string, unknown> = {};
  if (v.test_date) patch.test_date = v.test_date;
  const needs = Object.values(row.required_nclc ?? {}) as number[];
  if (needs.length && !student.target_nclc) patch.target_nclc = Math.round(Math.max(...needs));
  if (Object.keys(patch).length) await db.from("coaching_students").update(patch).eq("id", student.id);

  if (!existing) {
    await emailCoach(
      `${student.name} filled in the coaching intake`,
      [
        `${student.name} just sent their intake.`,
        [
          v.previous_exam ? `Previous exam: ${v.previous_exam}.` : "No previous exam.",
          v.test_date ? `Test date: ${v.test_date}${v.test_centre ? ` at ${v.test_centre}` : ""}.` : "No test date yet.",
          v.hours_per_week !== undefined ? `${v.hours_per_week} hours a week to study.` : "",
        ]
          .filter(Boolean)
          .join(" "),
      ],
      student.id,
    );
  }

  revalidatePath("/coaching");
  return { ok: true };
}
