"use client";

import { useState } from "react";

export function CoachingPayButton({ token }: { token: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pay() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/coaching/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.url) throw new Error(body.error || "Couldn't start checkout.");
      window.location.href = body.url;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start checkout.");
      setBusy(false);
    }
  }

  return (
    <>
      <button
        onClick={pay}
        disabled={busy}
        className="w-full sm:w-auto bg-secondary hover:bg-secondary-600 text-white font-heading font-extrabold px-8 py-3.5 rounded-xl disabled:opacity-60"
      >
        {busy ? "Opening checkout…" : "Pay securely"}
      </button>
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
    </>
  );
}
