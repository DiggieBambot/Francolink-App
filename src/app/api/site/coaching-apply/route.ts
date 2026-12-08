// Applications and waitlist sign-ups from francolink.net/tcf-tef-coaching.
//
// The server decides which one it is, not the form: if the intake is full when
// the form arrives, it is a waitlist sign-up, whatever the page showed. The
// coach is emailed either way, and the applicant gets a short confirmation.

import { NextResponse } from "next/server";
import { z } from "zod";
import { looksHuman } from "@/lib/site/form-token";
import { getPublicState, getSettings, svc } from "@/lib/coaching/server";
import { sendTransactionalEmail, firstNameOf } from "@/lib/email/transactional";
import { emailShell, escapeHtml } from "@/lib/email/shell";
import { APP_URL } from "@/lib/site/hosts";
import { metaContextFromRequest, sendMetaEvent } from "@/lib/meta/capi";

export const runtime = "nodejs";

const opt = (max: number) => z.string().trim().max(max).optional().default("");

const Body = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.email().max(200),
  exam: opt(40),
  test_window: opt(40),
  target: opt(40),
  purpose: opt(60),
  weak_spots: opt(1500),
  wants_premium: z.boolean().optional().default(false),
  source: opt(200),
  meta_event_id: z.string().max(80).optional().default(""),
  // Honeypot.
  company: z.string().optional().default(""),
  form_token: z.string().optional().default(""),
});

export async function POST(request: Request) {
  let input;
  try {
    input = Body.parse(await request.json());
  } catch {
    return NextResponse.json(
      { error: "Please add your name and a valid email." },
      { status: 400 },
    );
  }
  if (input.company.trim() !== "") return NextResponse.json({ ok: true });
  if (!looksHuman(input.form_token)) {
    console.log("[coaching-apply] rejected: no valid form token");
    return NextResponse.json({ ok: true });
  }

  const email = input.email.trim().toLowerCase();
  const state = await getPublicState();
  const kind = state.open ? "application" : "waitlist";
  const db = svc();

  // Counted for ads on every real submit, a repeat included: the browser pixel
  // fires on the same submit, and the shared id keeps it to one Lead.
  if (input.meta_event_id) {
    await sendMetaEvent({
      name: "Lead",
      eventId: input.meta_event_id,
      email,
      browser: metaContextFromRequest(request),
      sourceUrl: request.headers.get("referer") || undefined,
      contentName: "tcf_coaching",
      contentCategory: kind,
    });
  }

  const { error } = await db.from("coaching_applications").insert({
    kind,
    name: input.name,
    email,
    exam: input.exam || null,
    test_window: input.test_window || null,
    target: input.target || null,
    purpose: input.purpose || null,
    weak_spots: input.weak_spots || null,
    wants_premium: kind === "waitlist" && input.wants_premium,
    source: input.source || null,
    status: kind === "waitlist" ? "waitlisted" : "new",
  });

  if (error) {
    if (error.code === "23505") {
      return NextResponse.json({ ok: true, kind, already: true });
    }
    console.error("[coaching-apply] insert failed", error);
    return NextResponse.json(
      { error: "We couldn't save that. Please try again." },
      { status: 500 },
    );
  }

  await Promise.all([notifyCoach(kind, input, email), confirmToApplicant(kind, input.name, email)]);
  return NextResponse.json({ ok: true, kind });
}

async function notifyCoach(kind: string, input: z.infer<typeof Body>, email: string) {
  const settings = await getSettings();
  let to = "support@francolink.net";
  if (settings.coach_user_id) {
    const { data } = await svc().from("users").select("email").eq("id", settings.coach_user_id).maybeSingle();
    if (data?.email) to = data.email;
  }
  const rows = [
    ["Name", input.name],
    ["Email", email],
    ["Exam", input.exam],
    ["Test date", input.test_window],
    ["Target", input.target],
    ["For", input.purpose],
    ["Loses points on", input.weak_spots],
    ...(kind === "waitlist" ? [["Start Premium now", input.wants_premium ? "Yes" : "No"]] : []),
    ["Source", input.source],
  ].filter(([, v]) => v);
  const label = kind === "waitlist" ? "New waitlist sign-up" : "New coaching application";
  const bodyHtml =
    `<p style="margin:0 0 12px 0;font-size:16px;"><b>${label}</b></p>` +
    rows
      .map(([k, v]) => `<p style="margin:0 0 6px 0;font-size:15px;"><b>${escapeHtml(k!)}:</b> ${escapeHtml(v!)}</p>`)
      .join("");
  await sendTransactionalEmail(
    to,
    `${label}: ${input.name}`,
    emailShell({ firstName: "there", bodyHtml, ctaHref: `${APP_URL}/tutor/coaching`, ctaText: "Open Coaching" }),
    rows.map(([k, v]) => `${k}: ${v}`).join("\n"),
  );
}

async function confirmToApplicant(kind: string, name: string, email: string) {
  const first = firstNameOf(name, email);
  const subject =
    kind === "waitlist"
      ? "You're on the TCF/TEF coaching waitlist"
      : "We received your TCF/TEF coaching application";
  const body =
    kind === "waitlist"
      ? "Thanks for joining the waitlist. Spots open as students finish their exams, and they're offered in the order people joined. I'll email you as soon as one is yours."
      : "Thanks for applying. I read every application myself. If coaching is a good fit, you'll get a link to book your diagnostic session within one business day.";
  await sendTransactionalEmail(
    email,
    subject,
    emailShell({
      firstName: first,
      bodyHtml: `<p style="margin:0 0 16px 0;font-size:16px;">${escapeHtml(body)}</p>`,
      ctaHref: kind === "waitlist" ? `${APP_URL}/pricing` : `${APP_URL}/student/level-check`,
      ctaText: kind === "waitlist" ? "Start Premium while you wait" : "Take the free level check",
    }),
    `Hi ${first},\n\n${body}\n\nFrancoLink`,
  );
}
