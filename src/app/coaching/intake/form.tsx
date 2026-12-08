"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { SKILLS } from "@/lib/coaching/programs";
import { saveIntake } from "./actions";

type Scores = Partial<Record<"CO" | "CE" | "EO" | "EE", number>> | null;

export interface IntakeInitial {
  self_level?: string | null;
  native_language?: string | null;
  other_languages?: string | null;
  previous_exam?: string | null;
  previous_scores?: Scores;
  test_booked?: boolean | null;
  test_date?: string | null;
  test_centre?: string | null;
  required_nclc?: Scores;
  timezone?: string | null;
  availability?: string | null;
  hours_per_week?: number | null;
  prep_so_far?: string | null;
  biggest_worry?: string | null;
  phone?: string | null;
}

const input = "w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:border-primary focus:outline-none";
const label = "mb-1 block text-sm font-semibold text-gray-700";

function SkillRow({ name, value, onChange }: { name: string; value: Scores; onChange: (v: Scores) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {SKILLS.map((k) => (
        <label key={k.key} className="text-xs text-gray-500">
          {k.en} ({k.key})
          <input
            name={`${name}_${k.key}`}
            type="number"
            min={0}
            max={12}
            step={0.5}
            value={value?.[k.key] ?? ""}
            onChange={(e) => {
              const n = e.target.value === "" ? undefined : Number(e.target.value);
              onChange({ ...(value ?? {}), [k.key]: n });
            }}
            className={`${input} mt-1`}
            placeholder="NCLC"
          />
        </label>
      ))}
    </div>
  );
}

export function IntakeForm({ initial, exam }: { initial: IntakeInitial; exam: string | null }) {
  const router = useRouter();
  const [f, setF] = useState<IntakeInitial>(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = <K extends keyof IntakeInitial>(k: K, v: IntakeInitial[K]) => setF((p) => ({ ...p, [k]: v }));
  const s = (v: string | null | undefined) => v ?? "";

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await saveIntake({
        self_level: (f.self_level || undefined) as never,
        native_language: s(f.native_language) || undefined,
        other_languages: s(f.other_languages) || undefined,
        previous_exam: s(f.previous_exam) || undefined,
        previous_scores: f.previous_scores ?? {},
        test_booked: !!f.test_booked,
        test_date: s(f.test_date) || undefined,
        test_centre: s(f.test_centre) || undefined,
        required_nclc: f.required_nclc ?? {},
        // Left blank? Use the browser's zone.
        timezone: s(f.timezone) || Intl.DateTimeFormat().resolvedOptions().timeZone,
        availability: s(f.availability) || undefined,
        hours_per_week: f.hours_per_week ?? undefined,
        prep_so_far: s(f.prep_so_far) || undefined,
        biggest_worry: s(f.biggest_worry) || undefined,
        phone: s(f.phone) || undefined,
      });
      if (!res.ok) return setError(res.error);
      router.push("/coaching");
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <Section title="Your French">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <span className={label}>Your level, as you&apos;d guess it</span>
            <select value={s(f.self_level)} onChange={(e) => set("self_level", e.target.value)} className={input}>
              <option value="">Choose…</option>
              {["A1", "A2", "B1", "B2", "C1", "C2"].map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
              <option value="unsure">Not sure</option>
            </select>
          </div>
          <div>
            <span className={label}>Native language</span>
            <input value={s(f.native_language)} onChange={(e) => set("native_language", e.target.value)} className={input} placeholder="e.g. English, Spanish" />
          </div>
          <div className="sm:col-span-2">
            <span className={label}>Other languages you speak</span>
            <input value={s(f.other_languages)} onChange={(e) => set("other_languages", e.target.value)} className={input} />
          </div>
        </div>
      </Section>

      <Section title="Past exams">
        <span className={label}>Have you taken the TCF or TEF before? Which, and when?</span>
        <input value={s(f.previous_exam)} onChange={(e) => set("previous_exam", e.target.value)} className={input} placeholder="e.g. TEF Canada, March 2026. Leave blank if never." />
        <p className="mt-4 mb-2 text-sm font-semibold text-gray-700">Your scores then, in NCLC (leave blank if none)</p>
        <SkillRow name="prev" value={f.previous_scores ?? null} onChange={(v) => set("previous_scores", v)} />
      </Section>

      <Section title={`Your ${exam || "exam"}`}>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={!!f.test_booked} onChange={(e) => set("test_booked", e.target.checked)} />
          I&apos;ve booked my test
        </label>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <span className={label}>{f.test_booked ? "Test date" : "Date you're aiming for"}</span>
            <input type="date" value={s(f.test_date)} onChange={(e) => set("test_date", e.target.value)} className={input} />
          </div>
          <div>
            <span className={label}>Test centre</span>
            <input value={s(f.test_centre)} onChange={(e) => set("test_centre", e.target.value)} className={input} placeholder="e.g. Alliance Française Toronto" />
          </div>
        </div>
        <p className="mt-4 mb-1 text-sm font-semibold text-gray-700">The NCLC you need in each skill</p>
        <p className="mb-2 text-xs text-gray-500">Express Entry, citizenship and some provincial programmes ask for different levels. Not sure? Leave it and we&apos;ll work it out together.</p>
        <SkillRow name="need" value={f.required_nclc ?? null} onChange={(v) => set("required_nclc", v)} />
      </Section>

      <Section title="Time and sessions">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <span className={label}>Your timezone</span>
            <input value={s(f.timezone)} onChange={(e) => set("timezone", e.target.value)} className={input} placeholder="Leave blank to use this device's" />
          </div>
          <div>
            <span className={label}>Hours a week you can study</span>
            <input type="number" min={0} max={80} value={f.hours_per_week ?? ""} onChange={(e) => set("hours_per_week", e.target.value === "" ? null : Number(e.target.value))} className={input} />
          </div>
          <div className="sm:col-span-2">
            <span className={label}>When are you free for sessions?</span>
            <input value={s(f.availability)} onChange={(e) => set("availability", e.target.value)} className={input} placeholder="e.g. weekday evenings after 6pm, Saturday mornings" />
          </div>
        </div>
      </Section>

      <Section title="Where you're at">
        <span className={label}>How have you prepared so far?</span>
        <textarea rows={3} value={s(f.prep_so_far)} onChange={(e) => set("prep_so_far", e.target.value)} className={input} placeholder="Apps, classes, books, practice tests…" />
        <span className={`${label} mt-4`}>What worries you most about the exam?</span>
        <textarea rows={3} value={s(f.biggest_worry)} onChange={(e) => set("biggest_worry", e.target.value)} className={input} />
        <span className={`${label} mt-4`}>Phone or WhatsApp (optional, for last-minute changes)</span>
        <input value={s(f.phone)} onChange={(e) => set("phone", e.target.value)} className={input} />
      </Section>

      {error && <p className="text-sm text-red-600">{error}</p>}
      <button type="submit" disabled={pending} className="inline-flex items-center gap-2 rounded-xl bg-primary px-6 py-3 font-bold text-white hover:bg-primary-800 disabled:opacity-60">
        {pending && <Loader2 className="h-4 w-4 animate-spin" />}
        Save my intake
      </button>
    </form>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
      <h2 className="mb-4 font-heading text-lg font-bold text-primary">{title}</h2>
      {children}
    </section>
  );
}
