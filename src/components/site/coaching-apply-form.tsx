"use client";

// The application form on /tcf-tef-coaching, or the waitlist form when the
// intake is full. The server has the final say on which one a submission is
// (see /api/site/coaching-apply), so a page that went stale while open still
// files the visitor in the right place.

import { useState } from "react";
import { useFormToken } from "@/hooks/use-form-token";
import { metaTrack } from "@/components/analytics/meta-pixel";

type Status = "idle" | "sending" | "sent" | "error";

interface Props {
  open: boolean;
  spotsLeft: number;
  waiting: number;
  nextIntakeOn: string | null;
  nextSpotNote: string | null;
  premiumHref: string;
}

function formatDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString("en-CA", { month: "long", day: "numeric" });
}

export function CoachingApplyForm({ open, spotsLeft, waiting, nextIntakeOn, nextSpotNote, premiumHref }: Props) {
  const formToken = useFormToken();
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ kind: string; already?: boolean; premium: boolean } | null>(null);
  const intake = formatDate(nextIntakeOn);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setStatus("sending");
    setError(null);
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) || "");
    const wantsPremium = !open && f.get("wants_premium") === "on";
    // Shared with the server's Conversions API call so Meta counts one Lead.
    const metaEventId = `lead_${crypto.randomUUID()}`;
    try {
      const res = await fetch("/api/site/coaching-apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: get("name"),
          email: get("email"),
          exam: get("exam"),
          test_window: get("test_window"),
          target: get("target"),
          purpose: get("purpose"),
          weak_spots: get("weak_spots"),
          wants_premium: wantsPremium,
          source: typeof window !== "undefined" ? window.location.search.slice(1, 200) : "",
          company: get("company"),
          form_token: formToken,
          meta_event_id: metaEventId,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Something went wrong.");
      const kind = body.kind || (open ? "application" : "waitlist");
      metaTrack("Lead", { content_name: "tcf_coaching", content_category: kind }, metaEventId);
      setResult({ kind, already: body.already, premium: wantsPremium });
      setStatus("sent");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setStatus("error");
    }
  }

  if (status === "sent" && result) {
    const waitlist = result.kind === "waitlist";
    return (
      <div className="apply">
        <div>
          <div className="eyebrow">{waitlist ? "Waitlist" : "Application"}</div>
          <h2>{result.already ? "We already have your details" : waitlist ? "You're on the waitlist" : "Application received"}</h2>
          <p>
            {waitlist
              ? "I'll email you as soon as a spot opens. Spots are offered in the order people joined."
              : "I read every application myself. If it's a fit, you'll get a link to book your diagnostic within one business day."}
          </p>
        </div>
        <div className="form">
          {waitlist && result.premium ? (
            <>
              <p style={{ fontWeight: 700 }}>Start Premium now so you&apos;re ready when your spot opens.</p>
              <a className="btn btn-o" href={premiumHref}>Start Premium →</a>
              <small>Opens FrancoLink in a new page. Cancel anytime.</small>
            </>
          ) : (
            <>
              <p style={{ fontWeight: 700 }}>While you wait, see where you stand.</p>
              <a className="btn btn-o" href={premiumHref.replace(/\/pricing$/, "/student/level-check")}>Take the free level check →</a>
              <small>A few minutes. Your result helps your diagnostic.</small>
            </>
          )}
        </div>
      </div>
    );
  }

  const fields = (
    <>
      {/* Honeypot: hidden from people, filled by bots. */}
      <input type="text" name="company" tabIndex={-1} autoComplete="off" style={{ position: "absolute", left: "-9999px" }} aria-hidden="true" />
      <div className="row">
        <label>Full name<input name="name" required maxLength={120} placeholder="Your name" autoComplete="name" /></label>
        <label>Email<input name="email" type="email" required maxLength={200} placeholder="you@email.com" autoComplete="email" /></label>
      </div>
      <div className="row">
        <label>Exam
          <select name="exam" defaultValue="TCF Canada">
            <option>TCF Canada</option><option>TEF Canada</option><option>Not sure yet</option>
          </select>
        </label>
        <label>Test date
          <select name="test_window" defaultValue="1–3 months">
            <option>Within 1 month</option><option>1–3 months</option><option>3–6 months</option><option>Not booked yet</option>
          </select>
        </label>
      </div>
      {open && (
        <>
          <div className="row">
            <label>Target
              <select name="target" defaultValue="NCLC 7">
                <option>NCLC 5</option><option>NCLC 7</option><option>NCLC 9+</option><option>Not sure</option>
              </select>
            </label>
            <label>What it&apos;s for
              <select name="purpose" defaultValue="Express Entry / PR">
                <option>Express Entry / PR</option><option>Citizenship</option><option>Work or study</option>
              </select>
            </label>
          </div>
          <label>Where do you lose points today?
            <textarea name="weak_spots" rows={3} maxLength={1500} placeholder="e.g. I freeze in the speaking part and run out of time in writing" />
          </label>
        </>
      )}
    </>
  );

  if (open) {
    return (
      <div className="apply">
        <div>
          <div className="eyebrow">Apply</div>
          <h2>Tell me about your exam</h2>
          <p>I read every application. If it&apos;s a fit, you&apos;ll get a link to book your diagnostic within one business day.</p>
          <ul className="apl">
            <li>Spots open: <b>{spotsLeft} this intake</b></li>
            {intake && <li>Next intake starts <b>{intake}</b></li>}
            <li>Diagnostic fee credited to your programme</li>
          </ul>
        </div>
        <form className="form" onSubmit={onSubmit} style={{ position: "relative" }}>
          {fields}
          <button className="btn btn-o" disabled={status === "sending"}>
            {status === "sending" ? "Sending…" : "Send my application →"}
          </button>
          {error && <small style={{ color: "#b91c1c" }}>{error}</small>}
          <small>No payment now. You&apos;ll pay for the diagnostic only when you book it.</small>
        </form>
      </div>
    );
  }

  return (
    <div className="apply">
      <div>
        <div className="fullbadge">● This intake is full</div>
        <h2>Join the waitlist and start preparing today</h2>
        <p>Spots open as students finish their exams. Waitlist members are offered the next spot first, in the order they joined.</p>
        <div className="wl">
          <div className="wl-h">While you wait: <b>FrancoLink Premium</b></div>
          <ul className="apl">
            <li>📘 Self-study lessons for your level</li>
            <li>🔁 Review deck for vocabulary and phrases</li>
            <li>💬 Conversation practice for speaking</li>
            <li>📈 Monthly level check to track progress</li>
          </ul>
          <div className="wl-note">When your spot opens, your diagnostic builds on the work you&apos;ve already done.</div>
        </div>
      </div>
      <form className="form" onSubmit={onSubmit} style={{ position: "relative" }}>
        {(nextSpotNote || waiting > 0) && (
          <div className="pos">
            <div>
              <div className="k">Waitlist</div>
              <div className="v">{nextSpotNote ? `Next spot expected ${nextSpotNote}` : "Spots open as students finish"}</div>
            </div>
            {waiting > 0 && <div className="cnt">{waiting} waiting</div>}
          </div>
        )}
        {fields}
        <label className="chk"><input type="checkbox" name="wants_premium" defaultChecked /> Start Premium now so I&apos;m ready when my spot opens</label>
        <button className="btn btn-o" disabled={status === "sending"}>
          {status === "sending" ? "Sending…" : "Join the waitlist →"}
        </button>
        {error && <small style={{ color: "#b91c1c" }}>{error}</small>}
        <small>Joining the waitlist is free. Premium is optional and you can cancel anytime.</small>
      </form>
    </div>
  );
}
