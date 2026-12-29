// Contact form on the front-facing website (francolink.net/contact).
//
// Stores the message so nothing is lost if email delivery fails, then tries to
// notify the team by email. A failed notification must never fail the request —
// the row is already saved.

import { NextResponse, after } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { classifyContact } from "@/lib/site/contact-spam";
import { looksHuman } from "@/lib/site/form-token";
import { DEFAULT_FROM, getResend } from "@/lib/email/resend";
import { relayContactToDiggieChat } from "@/lib/site/diggiechat-relay";

export const runtime = "nodejs";

const Body = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.email().max(200),
  topic: z.string().trim().max(120).optional().default(""),
  message: z.string().trim().min(10).max(4000),
  // Business enquiries only (FrancoLink for Business). Folded into the stored
  // message so the Support inbox, email and DiggieChat all see them unchanged.
  organization: z.string().trim().max(160).optional().default(""),
  learners: z.string().trim().max(12).optional().default(""),
  // Honeypot — a filled value means a bot.
  company: z.string().optional().default(""),
  // Proof the form was actually rendered — see lib/site/form-token.
  form_token: z.string().optional().default(""),
});

const SUPPORT_INBOX = process.env.SUPPORT_INBOX || "support@francolink.net";

export async function POST(request: Request) {
  let parsed;
  try {
    parsed = Body.parse(await request.json());
  } catch {
    return NextResponse.json(
      { error: "Please check the form and try again." },
      { status: 400 }
    );
  }

  // Silently accept honeypot hits: a bot that gets an error learns to retry.
  if (parsed.company.trim() !== "") {
    return NextResponse.json({ ok: true });
  }

  // Drive-by bots POST straight at this route without ever loading the form,
  // so they have no token. Answer 200 so they learn nothing and don't retry.
  if (!looksHuman(parsed.form_token)) {
    console.log("[site/contact] rejected: no valid form token");
    return NextResponse.json({ ok: true });
  }

  // Judged on what was typed, before the business fields are folded in.
  const verdict = classifyContact(parsed);

  const businessLines = [
    parsed.organization && `Organisation: ${parsed.organization}`,
    parsed.learners && `Learners: ${parsed.learners}`,
  ].filter(Boolean);
  if (businessLines.length) {
    parsed.message = `${businessLines.join("\n")}\n\n${parsed.message}`;
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );

  const { data: saved, error } = await supabase.from("contact_messages").insert({
    name: parsed.name,
    email: parsed.email,
    topic: parsed.topic || null,
    message: parsed.message,
    source: "website",
    status: verdict === "spam" ? "spam" : "new",
    user_agent: request.headers.get("user-agent")?.slice(0, 500) ?? null,
  }).select("id").single();

  if (error) {
    console.error("[site/contact] insert failed", error);
    return NextResponse.json(
      { error: "We couldn't save your message. Please email us directly." },
      { status: 500 }
    );
  }

  // Kept in Admin → Support as spam in case it's a mistake, but nobody is
  // emailed. Same 200 as a real message so the bot learns nothing.
  if (verdict === "spam") {
    console.log("[site/contact] marked as spam:", saved?.id);
    return NextResponse.json({ ok: true });
  }

  try {
    await getResend().emails.send({
      from: DEFAULT_FROM,
      to: SUPPORT_INBOX,
      replyTo: parsed.email,
      subject: `[Website] ${parsed.topic || "New message"} — ${parsed.name}`,
      text: [
        `From: ${parsed.name} <${parsed.email}>`,
        `Topic: ${parsed.topic || "—"}`,
        "",
        parsed.message,
      ].join("\n"),
    });
  } catch (err) {
    // Already persisted — surface in logs and let the visitor see success.
    console.error("[site/contact] email notification failed", err);
  }

  // Let DiggieChat answer it and put it in the DiggieChat inbox. After the
  // response so the visitor never waits on the bot. Messages with outside links
  // wait for a person: an automatic reply is how spammers reach strangers.
  if (saved && verdict === "allow") {
    after(() =>
      relayContactToDiggieChat({
        id: saved.id,
        name: parsed.name,
        email: parsed.email,
        topic: parsed.topic || null,
        message: parsed.message,
      })
    );
  }

  return NextResponse.json({ ok: true });
}
