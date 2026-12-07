// Pay a coaching offer. The body names only the token; the amount, the item
// and who may pay all come from coaching_payments, server-side.
//
// Webhook path: metadata.kind = 'coaching' → handleCoachingPaid() in
// /api/webhooks/stripe, which marks the row paid and starts the programme.

import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { stripe } from "@/lib/stripe";
import { APP_URL } from "@/lib/site/hosts";
import { svc } from "@/lib/coaching/server";
import { itemLabel, type PaymentItem } from "@/lib/coaching/programs";
import { metaCheckoutMetadata } from "@/lib/meta/capi";

export const runtime = "nodejs";

const Body = z.object({ token: z.string().regex(/^[0-9a-f]{32}$/) });

export async function POST(request: Request) {
  if (!stripe) {
    return NextResponse.json({ error: "Payments aren't configured yet." }, { status: 503 });
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to pay.", needsLogin: true }, { status: 401 });
  }

  let input;
  try {
    input = Body.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "That link isn't valid." }, { status: 400 });
  }

  const db = svc();
  const { data: pay } = await db
    .from("coaching_payments")
    .select("id, item, amount_cents, currency, status, student_id, coaching_students!inner(email, user_id)")
    .eq("token", input.token)
    .maybeSingle();
  const student = pay?.coaching_students as unknown as { email: string; user_id: string | null } | undefined;
  if (!pay || !student || pay.status === "cancelled" || pay.status === "paid") {
    return NextResponse.json({ error: "This payment link isn't active." }, { status: 404 });
  }
  if ((user.email || "").toLowerCase() !== student.email.toLowerCase()) {
    return NextResponse.json({ error: "Sign in with the email you applied with." }, { status: 403 });
  }
  if (pay.amount_cents < 50) {
    return NextResponse.json({ error: "Nothing to pay on this link." }, { status: 400 });
  }

  // Tie the student row to this account the first time they pay.
  if (!student.user_id) {
    await db.from("coaching_students").update({ user_id: user.id }).eq("id", pay.student_id);
  }

  try {
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer_email: user.email ?? undefined,
      client_reference_id: pay.id,
      metadata: {
        kind: "coaching",
        coaching_payment_id: pay.id,
        supabase_user_id: user.id,
        ...metaCheckoutMetadata(request),
      },
      payment_intent_data: {
        metadata: { kind: "coaching", coaching_payment_id: pay.id },
      },
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: (pay.currency || "CAD").toLowerCase(),
            unit_amount: pay.amount_cents,
            product_data: {
              name: `FrancoLink TCF/TEF coaching: ${itemLabel(pay.item as PaymentItem)}`,
            },
          },
        },
      ],
      success_url: `${APP_URL}/coaching/pay/${input.token}?paid=1`,
      cancel_url: `${APP_URL}/coaching/pay/${input.token}`,
    });

    await db
      .from("coaching_payments")
      .update({ stripe_checkout_session_id: session.id, status: "pending" })
      .eq("id", pay.id)
      .neq("status", "paid");

    return NextResponse.json({ ok: true, url: session.url });
  } catch (err) {
    console.error("[coaching/checkout] stripe session failed", err);
    return NextResponse.json({ error: "Couldn't start checkout. Please try again." }, { status: 502 });
  }
}
