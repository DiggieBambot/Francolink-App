// Plain coaching emails: a few paragraphs and one button.

import { sendTransactionalEmail, firstNameOf } from "@/lib/email/transactional";
import { emailShell, escapeHtml, APP_URL } from "@/lib/email/shell";
import { getSettings, svc } from "./server";

export async function emailPerson(
  email: string,
  name: string,
  subject: string,
  paragraphs: string[],
  cta: { href: string; text: string },
) {
  const first = firstNameOf(name, email);
  const bodyHtml = paragraphs.map((p) => `<p style="margin:0 0 16px 0;font-size:16px;">${escapeHtml(p)}</p>`).join("");
  await sendTransactionalEmail(
    email,
    subject,
    emailShell({ firstName: first, bodyHtml, ctaHref: cta.href, ctaText: cta.text }),
    `Hi ${first},\n\n${paragraphs.join("\n\n")}\n\n${cta.text}: ${cta.href}\n\nFrancoLink`,
  );
}

/** Tell the coach something happened on a student's file. Never throws. */
export async function emailCoach(subject: string, paragraphs: string[], studentId: string) {
  try {
    const settings = await getSettings();
    let to = "support@francolink.net";
    if (settings.coach_user_id) {
      const { data } = await svc().from("users").select("email").eq("id", settings.coach_user_id).maybeSingle();
      if (data?.email) to = data.email;
    }
    await emailPerson(to, "Coach", subject, paragraphs, {
      href: `${APP_URL}/tutor/coaching/students/${studentId}`,
      text: "Open the student file",
    });
  } catch (e) {
    console.error("[coaching/email] coach notice failed", e);
  }
}
