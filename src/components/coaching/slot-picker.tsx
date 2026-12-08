"use client";

// Picks a coaching session time from the coach's Availability and books it at
// once: the programme is already paid for, so there is no checkout step.
// Used by the student (/coaching/book) and by the coach on a student's file.
// Times are shown in the viewer's timezone, like the Live Lessons picker.

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, Clock, Globe2, Loader2 } from "lucide-react";
import type { BookableSlot } from "@/lib/booking/availability";
import { cn } from "@/lib/utils";

export function CoachingSlotPicker({
  slots,
  coachTimezone,
  studentId,
  label,
  emptyText,
  doneHref,
}: {
  slots: BookableSlot[];
  coachTimezone: string;
  /** Set when the coach books for a student; the student's own page leaves it out. */
  studentId?: string;
  label: string;
  emptyText: string;
  doneHref?: string;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const viewerTz = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);

  const days = useMemo(() => {
    const map = new Map<string, BookableSlot[]>();
    for (const s of slots) {
      const key = new Date(s.start).toLocaleDateString("en-CA", { timeZone: viewerTz });
      map.set(key, [...(map.get(key) ?? []), s]);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [slots, viewerTz]);

  async function book(start: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/coaching/book", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ start, note, student_id: studentId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Couldn't book that time.");
        setBusy(false);
        if (res.status === 409) router.refresh();
        return;
      }
      setSelected(null);
      setNote("");
      setBusy(false);
      if (doneHref) router.push(doneHref);
      else router.refresh();
    } catch {
      setError("Couldn't reach the server. Please try again.");
      setBusy(false);
    }
  }

  if (slots.length === 0) {
    return (
      <div className="rounded-2xl border border-gray-100 bg-gray-50 p-6 text-center">
        <CalendarDays className="mx-auto mb-3 h-8 w-8 text-gray-300" />
        <p className="text-sm text-gray-600">{emptyText}</p>
      </div>
    );
  }

  const chosen = slots.find((s) => s.start === selected);
  const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString("en-GB", { timeZone: viewerTz, ...o });

  return (
    <div>
      <p className="mb-4 flex items-center gap-2 text-xs text-gray-500">
        <Globe2 className="h-3.5 w-3.5" />
        Times in your timezone ({viewerTz}). The coach works from {coachTimezone}.
      </p>
      <div className="max-h-[24rem] space-y-4 overflow-y-auto pr-1">
        {days.map(([day, daySlots]) => (
          <div key={day}>
            <h4 className="mb-2 font-heading text-sm font-bold text-primary">
              {fmt(daySlots[0].start, { weekday: "long", day: "numeric", month: "long" })}
            </h4>
            <div className="flex flex-wrap gap-2">
              {daySlots.map((s) => (
                <button
                  key={s.start}
                  type="button"
                  onClick={() => setSelected(s.start)}
                  aria-pressed={selected === s.start}
                  className={cn(
                    "rounded-xl px-3 py-2 text-sm font-semibold tabular-nums transition-colors",
                    selected === s.start ? "bg-primary text-white" : "bg-success-light text-green-800 hover:bg-green-100",
                  )}
                >
                  {fmt(s.start, { hour: "2-digit", minute: "2-digit" })}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      {chosen && (
        <div className="mt-6 rounded-2xl border border-primary-100 bg-primary-50 p-5">
          <p className="flex items-center gap-2 font-heading font-bold text-primary">
            <Clock className="h-4 w-4" />
            {fmt(chosen.start, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}
            {" · "}
            {chosen.durationMinutes} min
          </p>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            placeholder={studentId ? "Note for the session (optional)" : "Anything to focus on? (optional)"}
            className="mt-3 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm"
          />
          <button
            type="button"
            onClick={() => book(chosen.start)}
            disabled={busy}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-primary px-6 py-3 font-bold text-white hover:bg-primary-800 disabled:opacity-60"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {busy ? "Booking…" : label}
          </button>
          {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
          <p className="mt-3 text-xs text-gray-500">Free to move or cancel up to 12 hours before. Later than that, the session counts.</p>
        </div>
      )}
    </div>
  );
}
