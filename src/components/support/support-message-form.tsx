"use client";

// "Send us a message" on the in-app Help & support page. Opens a support
// ticket (admin → Support → Tickets) and emails the team, so a signed-in
// student or tutor never has to leave the app or find the website form.

import { useState } from "react";
import { CheckCircle2, Loader2, Send } from "lucide-react";

const TOPICS = [
  "Lessons and learning",
  "My tutor or a booking",
  "Billing and subscription",
  "Something isn't working",
  "Something else",
];

type Status = "idle" | "sending" | "sent" | "error";

export function SupportMessageForm({ email }: { email?: string | null }) {
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setStatus("sending");
    setError(null);
    try {
      const res = await fetch("/api/support/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: String(form.get("topic") || "Something else"),
          message: String(form.get("message") || ""),
          source: "in_app",
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || "Something went wrong.");
      }
      setStatus("sent");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setStatus("error");
    }
  }

  if (status === "sent") {
    return (
      <div className="rounded-2xl border border-green-200 bg-green-50 p-5 text-center shadow-sm">
        <CheckCircle2 className="mx-auto mb-2 h-8 w-8 text-green-600" />
        <h2 className="font-heading text-sm! font-bold text-green-900">Message sent</h2>
        <p className="mt-1 text-sm text-green-800">
          A person from our team will reply within one working day
          {email ? <> by email to <strong>{email}</strong></> : null} and in your notifications.
        </p>
        <button
          type="button"
          onClick={() => setStatus("idle")}
          className="mt-3 text-sm font-semibold text-primary underline underline-offset-4"
        >
          Send another message
        </button>
      </div>
    );
  }

  const busy = status === "sending";

  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
      <h2 className="flex items-center gap-2 font-heading text-sm! font-bold text-gray-900">
        <Send className="h-4 w-4 text-primary" /> Send us a message
      </h2>
      <p className="text-sm text-gray-600">Goes straight to a person on our team.</p>

      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-gray-700">What&apos;s it about?</span>
        <select
          name="topic"
          defaultValue={TOPICS[0]}
          className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 outline-none focus:border-primary focus:ring-2 focus:ring-primary-100"
        >
          {TOPICS.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>

      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-gray-700">Message</span>
        <textarea
          name="message"
          rows={5}
          required
          minLength={10}
          maxLength={5000}
          placeholder="Tell us what you need…"
          className="w-full resize-y rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary-100"
        />
      </label>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <button
        type="submit"
        disabled={busy}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        {busy ? "Sending…" : "Send message"}
      </button>
    </form>
  );
}
