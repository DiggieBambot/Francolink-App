// POST /api/support/tickets/[id]/reply  { body, status? }
// An agent (admin/community manager) replies to a ticket and optionally changes
// its status. Notifies the requester in-app.

import { NextRequest, NextResponse } from "next/server";
import { getDashboardUser } from "@/lib/admin/access";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { notifyUser } from "@/lib/notifications/create";
import { sendTransactionalEmail, firstNameOf } from "@/lib/email/transactional";
import { emailShell, escapeHtml, APP_URL } from "@/lib/email/shell";

function svc() {
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );
}

const STATUSES = ["open", "pending", "resolved", "closed"];

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const agent = await getDashboardUser();
  if (!agent) return NextResponse.json({ error: "Not authorised" }, { status: 403 });

  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const text = typeof body.body === "string" ? body.body.trim().slice(0, 5000) : "";
  const status = STATUSES.includes(body.status) ? body.status : null;

  const service = svc();
  const { data: ticket } = await service.from("support_tickets").select("id, user_id, subject, requester_name, requester_email").eq("id", id).maybeSingle();
  if (!ticket) return NextResponse.json({ error: "Ticket not found" }, { status: 404 });

  if (text) {
    await service.from("ticket_messages").insert({
      ticket_id: id, sender_id: agent.id, sender_role: "agent", body: text,
    });
    await service.from("support_tickets").update({
      last_message_at: new Date().toISOString(),
      assigned_to: agent.id,
      ...(status ? { status } : { status: "pending" }),
    }).eq("id", id);

    if (ticket.user_id) {
      await notifyUser({
        userId: ticket.user_id,
        type: "support_reply",
        title: "Support replied to you",
        body: text.length > 80 ? text.slice(0, 80) + "…" : text,
        url: "/notifications",
      });
    }

    // Email too: most people never open the bell. Replying to the email lands
    // in support@ (the From address), so the conversation can carry on there.
    if (ticket.requester_email) {
      const firstName = firstNameOf(ticket.requester_name, ticket.requester_email);
      const bodyHtml =
        `<p style="margin:0 0 16px 0;font-size:16px;">The FrancoLink team replied to your message about <strong>${escapeHtml(ticket.subject)}</strong>:</p>
         <div style="margin:0 0 16px 0;padding:16px;border-left:4px solid #f97316;background:#fff7ed;border-radius:6px;font-size:15px;white-space:pre-line;">${escapeHtml(text)}</div>
         <p style="margin:16px 0 0 0;font-size:14px;color:#475569;">You can reply to this email to answer us directly.</p>`;
      await sendTransactionalEmail(
        ticket.requester_email,
        `Re: ${ticket.subject}`,
        emailShell({ firstName, bodyHtml, ctaHref: `${APP_URL}/notifications`, ctaText: "Open FrancoLink" }),
        `Hi ${firstName},\n\nThe FrancoLink team replied to your message about ${ticket.subject}:\n\n${text}\n\nYou can reply to this email to answer us directly.`
      ).catch((e) => console.error("[support/reply] email failed", e));
    }
  } else if (status) {
    await service.from("support_tickets").update({ status, assigned_to: agent.id }).eq("id", id);
  } else {
    return NextResponse.json({ error: "Nothing to do" }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}
