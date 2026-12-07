"use client";

// Interactive pieces of /tutor/coaching. Each calls a server action from
// ./actions, which re-checks the caller is the coach.

import { useState, useTransition } from "react";
import type { CoachingSettings } from "@/lib/coaching/server";
import { formatCad, itemLabel, SKILLS, type PaymentItem } from "@/lib/coaching/programs";
import {
  addNote,
  addScore,
  addTask,
  cancelPayment,
  createPayment,
  endPremium,
  extendPremium,
  saveSettings,
  suggestedPrice,
  toggleTask,
  updateStudent,
} from "./actions";

const input = "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary-400 focus:outline-none";
const btn = "rounded-lg bg-secondary px-4 py-2 text-sm font-bold text-white hover:bg-secondary-600 disabled:opacity-50";
const btnGhost = "rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50";

function useAction() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const run = (fn: () => Promise<unknown>, ok?: string) =>
    start(async () => {
      setMsg(null);
      try {
        await fn();
        if (ok) setMsg(ok);
      } catch (e) {
        setMsg(e instanceof Error ? e.message : "Something went wrong");
      }
    });
  return { pending, msg, run };
}

export function SettingsForm({ settings, isNamedCoach }: { settings: CoachingSettings; isNamedCoach: boolean }) {
  const { pending, msg, run } = useAction();
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        run(
          () =>
            saveSettings({
              capacity: Number(f.get("capacity")),
              accepting: f.get("accepting") === "on",
              next_intake_on: (f.get("next_intake_on") as string) || null,
              next_spot_note: (f.get("next_spot_note") as string) || null,
              founding_spots: Number(f.get("founding_spots")),
              make_me_coach: f.get("make_me_coach") === "on",
            }),
          "Saved. The public page updates within a minute.",
        );
      }}
    >
      <label className="block text-sm font-medium text-gray-700">
        Spots per intake
        <input name="capacity" type="number" min={0} max={50} defaultValue={settings.capacity} className={`${input} mt-1`} />
      </label>
      <label className="flex items-center gap-2 text-sm text-gray-700">
        <input name="accepting" type="checkbox" defaultChecked={settings.accepting} /> Taking applications (untick to show
        the waitlist)
      </label>
      <label className="block text-sm font-medium text-gray-700">
        Next intake starts
        <input name="next_intake_on" type="date" defaultValue={settings.next_intake_on ?? ""} className={`${input} mt-1`} />
      </label>
      <label className="block text-sm font-medium text-gray-700">
        Next spot expected (shown on the waitlist)
        <input name="next_spot_note" maxLength={80} placeholder="e.g. late January" defaultValue={settings.next_spot_note ?? ""} className={`${input} mt-1`} />
      </label>
      <label className="block text-sm font-medium text-gray-700">
        Founding spots (total)
        <input name="founding_spots" type="number" min={0} max={20} defaultValue={settings.founding_spots} className={`${input} mt-1`} />
      </label>
      {!isNamedCoach && (
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input name="make_me_coach" type="checkbox" defaultChecked={!settings.coach_user_id} /> Make me the coach (students
          connect to my account, applications email me)
        </label>
      )}
      <button className={btn} disabled={pending}>{pending ? "Saving…" : "Save settings"}</button>
      {msg && <p className="text-sm text-gray-600">{msg}</p>}
    </form>
  );
}

const ITEMS: PaymentItem[] = ["diagnostic", "exam_ready", "exam_ready_part1", "exam_ready_part2", "intensive", "intensive_part1", "intensive_part2"];

export function PaymentCreator({ studentId, foundingLeft }: { studentId: string; foundingLeft: number }) {
  const { pending, msg, run } = useAction();
  const [item, setItem] = useState<PaymentItem>("exam_ready");
  const [founding, setFounding] = useState(false);
  const [amount, setAmount] = useState<string>("");
  const [link, setLink] = useState<string | null>(null);

  const refresh = (nextItem: PaymentItem, nextFounding: boolean) =>
    run(async () => {
      const cents = await suggestedPrice(studentId, nextItem, nextFounding);
      setAmount((cents / 100).toFixed(2).replace(/\.00$/, ""));
    });

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        run(async () => {
          const res = await createPayment({
            studentId,
            item,
            amountCents: Math.round(Number(amount) * 100),
            note: (f.get("note") as string) || "",
            founding,
            sendEmail: f.get("send") === "on",
          });
          setLink(res.url);
        }, "Payment link created.");
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-medium text-gray-700">
          What for
          <select
            className={`${input} mt-1`}
            value={item}
            onChange={(e) => {
              const v = e.target.value as PaymentItem;
              setItem(v);
              refresh(v, founding);
            }}
          >
            {ITEMS.map((i) => <option key={i} value={i}>{itemLabel(i)}</option>)}
          </select>
        </label>
        <label className="block text-sm font-medium text-gray-700">
          Amount (CAD)
          <div className="mt-1 flex gap-2">
            <input className={input} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 790" required />
            <button type="button" className={btnGhost} onClick={() => refresh(item, founding)} disabled={pending}>Suggest</button>
          </div>
        </label>
      </div>
      {item === "exam_ready" && (
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input
            type="checkbox"
            checked={founding}
            disabled={!founding && foundingLeft <= 0}
            onChange={(e) => {
              setFounding(e.target.checked);
              refresh(item, e.target.checked);
            }}
          />
          Founding rate ({foundingLeft} left)
        </label>
      )}
      <input name="note" maxLength={300} placeholder="Note shown on the pay page (optional)" className={input} />
      <label className="flex items-center gap-2 text-sm text-gray-700">
        <input name="send" type="checkbox" defaultChecked /> Email the link to the student
      </label>
      <p className="text-xs text-gray-500">
        &ldquo;Suggest&rdquo; uses the list price, minus the diagnostic if they paid one, or the founding rate.
        {amount ? ` Will charge ${formatCad(Math.round(Number(amount) * 100))} CAD.` : ""}
      </p>
      <button className={btn} disabled={pending || !amount}>{pending ? "Working…" : "Create payment link"}</button>
      {msg && <p className="text-sm text-gray-600">{msg}</p>}
      {link && (
        <p className="text-sm break-all">
          Link: <a className="text-primary-500 underline" href={link}>{link}</a>
        </p>
      )}
    </form>
  );
}

export function CancelPaymentButton({ paymentId, studentId }: { paymentId: string; studentId: string }) {
  const { pending, run } = useAction();
  return (
    <button className="text-xs font-semibold text-gray-500 hover:text-red-600" disabled={pending} onClick={() => run(() => cancelPayment(paymentId, studentId))}>
      Cancel link
    </button>
  );
}

export interface StudentFields {
  exam: string | null;
  target_nclc: number | null;
  test_date: string | null;
  status: "diagnostic" | "active" | "completed" | "paused" | "cancelled";
  final_result: string | null;
  testimonial: string | null;
}

export function StudentForm({ studentId, s }: { studentId: string; s: StudentFields }) {
  const { pending, msg, run } = useAction();
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const nclc = Number(f.get("target_nclc"));
        run(
          () =>
            updateStudent(studentId, {
              exam: (f.get("exam") as string) || null,
              target_nclc: nclc ? nclc : null,
              test_date: (f.get("test_date") as string) || null,
              status: f.get("status") as StudentFields["status"],
              final_result: (f.get("final_result") as string) || null,
              testimonial: (f.get("testimonial") as string) || null,
            }),
          "Saved.",
        );
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-medium text-gray-700">
          Exam
          <select name="exam" defaultValue={s.exam ?? ""} className={`${input} mt-1`}>
            <option value="">Not set</option>
            <option>TCF Canada</option>
            <option>TEF Canada</option>
            <option>Not sure yet</option>
          </select>
        </label>
        <label className="block text-sm font-medium text-gray-700">
          Target NCLC
          <input name="target_nclc" type="number" min={1} max={12} defaultValue={s.target_nclc ?? ""} className={`${input} mt-1`} />
        </label>
        <label className="block text-sm font-medium text-gray-700">
          Test date
          <input name="test_date" type="date" defaultValue={s.test_date ?? ""} className={`${input} mt-1`} />
        </label>
        <label className="block text-sm font-medium text-gray-700">
          Status
          <select name="status" defaultValue={s.status} className={`${input} mt-1`}>
            <option value="diagnostic">Diagnostic</option>
            <option value="active">Active (holds a spot)</option>
            <option value="paused">Paused</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </label>
      </div>
      <label className="block text-sm font-medium text-gray-700">
        Exam result
        <input name="final_result" maxLength={200} defaultValue={s.final_result ?? ""} placeholder="e.g. NCLC 8 in speaking, 7 overall" className={`${input} mt-1`} />
      </label>
      <label className="block text-sm font-medium text-gray-700">
        Testimonial (their words, with permission)
        <textarea name="testimonial" rows={2} maxLength={2000} defaultValue={s.testimonial ?? ""} className={`${input} mt-1`} />
      </label>
      <button className={btn} disabled={pending}>{pending ? "Saving…" : "Save"}</button>
      {msg && <span className="ml-3 text-sm text-gray-600">{msg}</span>}
    </form>
  );
}

export function ScoreForm({ studentId }: { studentId: string }) {
  const { pending, msg, run } = useAction();
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const f = new FormData(form);
        run(async () => {
          await addScore(studentId, String(f.get("skill")), Number(f.get("nclc")), String(f.get("source")), String(f.get("note") || ""));
          form.reset();
        });
      }}
    >
      <select name="skill" className={`${input} w-auto`}>
        {SKILLS.map((s) => <option key={s.key} value={s.key}>{s.en} ({s.key})</option>)}
      </select>
      <input name="nclc" type="number" step="0.5" min={0} max={12} required placeholder="NCLC" className={`${input} w-24`} />
      <select name="source" className={`${input} w-auto`} defaultValue="session">
        <option value="diagnostic">Diagnostic</option>
        <option value="mock">Mock</option>
        <option value="session">Session</option>
        <option value="exam">Real exam</option>
      </select>
      <input name="note" maxLength={300} placeholder="Note (optional)" className={`${input} flex-1 min-w-[140px]`} />
      <button className={btn} disabled={pending}>Add score</button>
      {msg && <span className="text-sm text-red-600">{msg}</span>}
    </form>
  );
}

export function NoteForm({ studentId }: { studentId: string }) {
  const { pending, run } = useAction();
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const body = String(new FormData(form).get("body") || "");
        run(async () => {
          await addNote(studentId, body);
          form.reset();
        });
      }}
    >
      <textarea name="body" rows={3} required maxLength={5000} placeholder="Private note: what you worked on, what to fix next…" className={input} />
      <button className={btn} disabled={pending}>Add note</button>
    </form>
  );
}

export function TaskForm({ studentId }: { studentId: string }) {
  const { pending, run } = useAction();
  return (
    <form
      className="flex flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const f = new FormData(form);
        run(async () => {
          await addTask(studentId, String(f.get("title") || ""), (f.get("due_on") as string) || null);
          form.reset();
        });
      }}
    >
      <input name="title" required maxLength={200} placeholder="e.g. Send writing corrections" className={`${input} flex-1 min-w-[180px]`} />
      <input name="due_on" type="date" className={`${input} w-auto`} />
      <button className={btn} disabled={pending}>Add</button>
    </form>
  );
}

export function TaskCheckbox({ taskId, studentId, done }: { taskId: string; studentId: string; done: boolean }) {
  const { pending, run } = useAction();
  return (
    <input type="checkbox" checked={done} disabled={pending} onChange={(e) => run(() => toggleTask(taskId, studentId, e.target.checked))} />
  );
}

export function PremiumControls({ studentId, active }: { studentId: string; active: boolean }) {
  const { pending, msg, run } = useAction();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button className={btnGhost} disabled={pending} onClick={() => run(() => extendPremium(studentId, 14), "Extended by 2 weeks.")}>
        {active ? "+2 weeks" : "Give 2 weeks"}
      </button>
      <button className={btnGhost} disabled={pending} onClick={() => run(() => extendPremium(studentId, 28), "Extended by 4 weeks.")}>
        {active ? "+4 weeks" : "Give 4 weeks"}
      </button>
      {active && (
        <button
          className="rounded-lg px-3 py-2 text-sm font-semibold text-red-600 hover:bg-red-50"
          disabled={pending}
          onClick={() => {
            if (confirm("End Premium+ now? They go back to their own plan.")) run(() => endPremium(studentId), "Ended.");
          }}
        >
          End now
        </button>
      )}
      {msg && <span className="text-sm text-gray-600">{msg}</span>}
    </div>
  );
}
