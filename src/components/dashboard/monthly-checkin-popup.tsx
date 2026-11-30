"use client";

// Monthly congratulations popup: shown once, on the first dashboard visit of a
// new month. Celebrates last month (or encourages after a quiet one) and points
// at the monthly level check, which is also waiting as a to-do in the bell.

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { BookOpen, Flame, Layers, PartyPopper, Sparkles, TrendingUp, X } from "lucide-react";
import type { MonthlyCheckin } from "@/lib/monthly-checkin/server";

const SEEN_PREFIX = "monthly-checkin-seen-";

const CONFETTI = ["#F59E0B", "#10B981", "#3B82F6", "#EF4444", "#8B5CF6", "#F59E0B", "#10B981", "#3B82F6"];

const noopSubscribe = () => () => {};

function readSeen(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false; // Storage blocked: show it; dismissing just won't be remembered.
  }
}

export function MonthlyCheckinPopup({ checkin }: { checkin: MonthlyCheckin }) {
  const key = SEEN_PREFIX + checkin.monthKey;
  // Seen-before lives in this browser only. The server render assumes "seen",
  // so the popup appears only after hydration and never mismatches.
  const seenBefore = useSyncExternalStore(
    noopSubscribe,
    () => readSeen(key),
    () => true
  );
  const [dismissed, setDismissed] = useState(false);
  const open = !seenBefore && !dismissed;

  const close = () => {
    setDismissed(true);
    try {
      localStorage.setItem(key, "1");
    } catch {
      // Not remembered; fine.
    }
  };

  const active = checkin.lessonsLastMonth > 0;
  const lessonsWord = checkin.lessonsLastMonth === 1 ? "lesson" : "lessons";
  const opensOn = checkin.levelCheckOpensAt
    ? new Date(checkin.levelCheckOpensAt).toLocaleDateString("en-US", { month: "long", day: "numeric" })
    : null;

  const stats = [
    { icon: BookOpen, value: checkin.lessonsLastMonth, label: `${lessonsWord} in ${checkin.lastMonthName}` },
    { icon: Flame, value: checkin.streak, label: "day streak" },
    ...(checkin.wordsReviewed > 0 ? [{ icon: Layers, value: checkin.wordsReviewed, label: "words reviewed" }] : []),
  ];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-gray-900/50 backdrop-blur-sm p-0 sm:p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={close}
          role="dialog"
          aria-modal="true"
          aria-labelledby="monthly-checkin-title"
        >
          <motion.div
            className="relative w-full sm:max-w-md overflow-hidden rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl"
            initial={{ y: 40, scale: 0.96 }}
            animate={{ y: 0, scale: 1 }}
            exit={{ y: 40, scale: 0.96 }}
            transition={{ type: "spring", damping: 22, stiffness: 260 }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="relative bg-gradient-to-br from-primary to-primary/80 px-6 pt-8 pb-6 text-center text-white">
              {active &&
                CONFETTI.map((color, i) => (
                  <motion.span
                    key={i}
                    className="absolute top-0 h-2 w-2 rounded-sm"
                    style={{ left: `${8 + i * 12}%`, background: color }}
                    initial={{ y: -10, opacity: 1, rotate: 0 }}
                    animate={{ y: 150, opacity: 0, rotate: 200 + i * 40 }}
                    transition={{ duration: 1.6 + (i % 3) * 0.3, delay: 0.1 * i, ease: "easeOut" }}
                  />
                ))}
              <button
                onClick={close}
                className="absolute right-3 top-3 rounded-full p-1.5 hover:bg-white/15"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
              <motion.div
                className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-white/15"
                initial={{ rotate: -12, scale: 0.6 }}
                animate={{ rotate: 0, scale: 1 }}
                transition={{ type: "spring", delay: 0.15 }}
              >
                {active ? <PartyPopper className="h-7 w-7" /> : <Sparkles className="h-7 w-7" />}
              </motion.div>
              <h2 id="monthly-checkin-title" className="font-heading text-xl font-bold">
                {active
                  ? `Well done, ${checkin.firstName}!`
                  : `A fresh month, ${checkin.firstName}`}
              </h2>
              <p className="mt-1 text-sm text-white/85">
                {active
                  ? `Here's your ${checkin.lastMonthName} in ${checkin.langName}.`
                  : `${checkin.lastMonthName} was quiet, and that's okay. Ten minutes today restarts the habit.`}
              </p>
            </div>

            {/* Stats */}
            <div className="grid gap-2 px-6 pt-5" style={{ gridTemplateColumns: `repeat(${stats.length}, minmax(0, 1fr))` }}>
              {stats.map(({ icon: Icon, value, label }) => (
                <div key={label} className="rounded-2xl bg-gray-50 px-2 py-3 text-center">
                  <Icon className="mx-auto mb-1 h-4 w-4 text-secondary" />
                  <p className="font-heading text-xl font-bold text-gray-900">{value}</p>
                  <p className="text-[11px] leading-tight text-gray-500">{label}</p>
                </div>
              ))}
            </div>

            {/* Level check */}
            <div className="px-6 pt-5 pb-6">
              {checkin.levelCheckOpen ? (
                <>
                  <div className="mb-4 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4">
                    <TrendingUp className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                    <p className="text-sm text-amber-900">
                      <span className="font-semibold">Your monthly level check is ready.</span>{" "}
                      {checkin.level
                        ? `10 minutes to see if you've moved past ${checkin.level}.`
                        : "10 minutes to see where you are now."}{" "}
                      Your level updates with the result.
                    </p>
                  </div>
                  <Link
                    href={`/student/level-check?lang=${checkin.langCode}`}
                    onClick={close}
                    className="block w-full rounded-xl bg-primary py-3 text-center text-sm font-semibold text-white hover:bg-primary/90"
                  >
                    Take my level check
                  </Link>
                  <button onClick={close} className="mt-2 w-full py-2 text-sm text-gray-500 hover:text-gray-700">
                    Later: it&apos;s in your notifications
                  </button>
                </>
              ) : (
                <>
                  {opensOn && (
                    <p className="mb-4 text-center text-sm text-gray-500">
                      {checkin.level ? `You're at ${checkin.level}. ` : ""}Your next level check opens on {opensOn}.
                    </p>
                  )}
                  <button
                    onClick={close}
                    className="w-full rounded-xl bg-primary py-3 text-sm font-semibold text-white hover:bg-primary/90"
                  >
                    {active ? "Keep going" : "Let's start"}
                  </button>
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
