// /coaching/book — pick a time for the diagnostic or the next programme session.

import type { Metadata } from "next";
import Link from "next/link";
import { myCoaching } from "@/lib/coaching/student";
import { coachingSlots, getEntitlement } from "@/lib/coaching/booking";
import { DIAGNOSTIC } from "@/lib/coaching/programs";
import { CoachingSlotPicker } from "@/components/coaching/slot-picker";

export const metadata: Metadata = { title: "Book a coaching session | FrancoLink", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function CoachingBookPage() {
  const { student } = await myCoaching("/coaching/book");
  if (!student) {
    return <p className="text-gray-600">There&apos;s no coaching programme on this account.</p>;
  }

  const ent = await getEntitlement(student.id);
  const back = (
    <Link href="/coaching" className="text-sm font-semibold text-gray-500 hover:text-primary">
      ← Your coaching
    </Link>
  );

  if (!ent.next) {
    return (
      <div className="space-y-4">
        {back}
        <h1 className="font-heading text-3xl font-extrabold text-primary">Nothing to book right now</h1>
        <p className="text-gray-600">
          {ent.sessions.waitingOnPart2
            ? "You've booked every session the first payment covers. The second payment opens the rest."
            : ent.diagnostic.paid || ent.sessions.allowed
              ? "Every session you've paid for is booked."
              : "Once your payment goes through, you can pick a time here."}
        </p>
      </div>
    );
  }

  const availability = await coachingSlots(ent.next);
  const isDiagnostic = ent.next === DIAGNOSTIC.minutes;

  return (
    <div className="space-y-6">
      {back}
      <div>
        <h1 className="font-heading text-3xl font-extrabold text-primary">
          {isDiagnostic ? "Book your diagnostic" : "Book your next session"}
        </h1>
        <p className="mt-2 text-gray-600">
          {isDiagnostic
            ? "75 minutes, live. We test your speaking and writing in exam format, and you leave with an estimated NCLC per skill and a written plan."
            : `50 minutes, live. ${ent.sessions.allowed - ent.sessions.used} of ${ent.sessions.allowed} sessions left to book.`}
        </p>
      </div>
      <div className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
        <CoachingSlotPicker
          slots={availability?.slots ?? []}
          coachTimezone={availability?.timezone ?? "America/Toronto"}
          label={isDiagnostic ? "Book my diagnostic" : "Book this session"}
          emptyText="No open times in the next three weeks. Reply to your coaching email and we'll find one."
          doneHref="/coaching"
        />
      </div>
    </div>
  );
}
