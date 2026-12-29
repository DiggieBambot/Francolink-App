"use client";

// A date and time in the VIEWER's timezone. Server components can't know it:
// on Vercel the server runs in UTC, so a server-formatted time would be wrong
// for everyone. Renders nothing until mounted, so there is no hydration
// mismatch between the server's zone and the browser's.

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

export function LocalTime({ iso, withZone = false, short = false }: { iso: string; withZone?: boolean; short?: boolean }) {
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  if (!mounted) return <span className="opacity-0">…</span>;
  return (
    <>
      {new Date(iso).toLocaleString("en-CA", {
        weekday: short ? "short" : "long",
        month: short ? "short" : "long",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        ...(withZone ? { timeZoneName: "short" } : {}),
      })}
    </>
  );
}
