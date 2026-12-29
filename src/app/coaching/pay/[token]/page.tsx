// /coaching/pay/<token>: the link the coach sends for a diagnostic, a
// programme, or a part payment. Signed-in only, and only for the account whose
// email the coach offered it to.

import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { svc } from "@/lib/coaching/server";
import { formatCad, itemLabel, programOf, PROGRAMS, DIAGNOSTIC, GRACE_DAYS, type PaymentItem } from "@/lib/coaching/programs";
import { CoachingPayButton } from "@/components/coaching/pay-button";

export const metadata: Metadata = {
  title: "Coaching payment | FrancoLink",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function CoachingPayPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[0-9a-f]{32}$/.test(token)) return <Gone />;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login/student?next=/coaching/pay/${token}`);

  const { data: pay } = await svc()
    .from("coaching_payments")
    .select("item, amount_cents, currency, status, note, coaching_students!inner(email, name)")
    .eq("token", token)
    .maybeSingle();
  if (!pay || pay.status === "cancelled") return <Gone />;

  const student = pay.coaching_students as unknown as { email: string; name: string };
  if ((user.email || "").toLowerCase() !== student.email.toLowerCase()) {
    return (
      <p className="text-gray-600 leading-relaxed">
        This payment link was sent to a different email address. Sign in with the email you applied with, or reply to
        the email to ask for a new link.
      </p>
    );
  }

  const item = pay.item as PaymentItem;
  const program = programOf(item);
  const lines: string[] =
    item === "diagnostic"
      ? [`${DIAGNOSTIC.minutes}-minute live diagnostic`, "Estimated NCLC level per skill", "Written plan and a recommendation", "Fee credited if you join a programme"]
      : [
          `${PROGRAMS[program!].sessions} × 50-minute live sessions over ${PROGRAMS[program!].weeks} weeks`,
          `${PROGRAMS[program!].mocks} timed mocks with written feedback`,
          "Message support between sessions",
          `Premium+ for the whole programme, plus ${GRACE_DAYS} days`,
        ];

  return (
    <>
      <p className="text-sm font-semibold uppercase tracking-wider text-secondary">TCF / TEF coaching</p>
      <h1 className="font-heading font-extrabold text-3xl text-primary mt-1">{itemLabel(item)}</h1>
      <div className="mt-6 bg-white rounded-2xl border border-gray-200 p-6">
        <div className="font-heading font-black text-4xl text-primary">
          {formatCad(pay.amount_cents)} <span className="text-base font-semibold text-gray-500">{pay.currency}</span>
        </div>
        {pay.note && <p className="mt-2 text-gray-600">{pay.note}</p>}
        <ul className="mt-5 space-y-2 text-gray-700">
          {lines.map((l) => (
            <li key={l} className="flex gap-2"><span className="text-green-600 font-bold">✓</span>{l}</li>
          ))}
        </ul>
        <div className="mt-6">
          {pay.status === "paid" ? (
            <div>
              <p className="font-semibold text-green-700">Paid. Thank you!</p>
              <Link href="/coaching" className="mt-3 inline-block rounded-xl bg-primary px-5 py-3 font-bold text-white hover:bg-primary-800">
                Next: intake and booking →
              </Link>
            </div>
          ) : (
            <CoachingPayButton token={token} />
          )}
        </div>
      </div>
    </>
  );
}

function Gone() {
  return (
    <p className="text-gray-600 leading-relaxed">
      This payment link isn&apos;t active. Reply to your coach&apos;s email and ask for a new one.
    </p>
  );
}
