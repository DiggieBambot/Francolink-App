"use client";

// Review deck: one spaced-repetition deck for everything the student has
// studied: vocabulary from finished lessons, plus the corrections and new
// words they saved from AI tutor recaps.
//
// Two ways to review a card:
//   • Recall (default): see the meaning, type the word. Retrieving it is what
//     makes it stick, so this is the mode we lead with.
//   • Recognise: see the word, tap to reveal the meaning.
// Either way the student grades themselves and the card comes back on an SM-2
// schedule (see /api/ai-tutor/phrases).

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Eye,
  Keyboard,
  Loader2,
  PartyPopper,
  RotateCcw,
  Snail,
  Volume2,
  X,
} from "lucide-react";
import { useInworldTTS } from "@/hooks/use-inworld-tts";
import { checkAnswer, type AnswerVerdict } from "@/lib/review-deck/check-answer";

interface Card {
  id: string;
  language: string;
  front: string;
  back: string;
  note: string | null;
  source: string;
}

type Mode = "recall" | "recognise";
type Grade = "again" | "good" | "easy";

const MODE_KEY = "review-deck-mode";

const LANGUAGE_NAMES: Record<string, string> = {
  fr: "French",
  es: "Spanish",
  de: "German",
  en: "English",
};

const SOURCE_LABELS: Record<string, string> = {
  lesson: "From your lessons",
  correction: "Your tutor's correction",
  vocab: "From a tutor session",
  manual: "Saved word",
};

const VERDICTS: Record<AnswerVerdict["kind"], { text: string; tone: "good" | "close" | "bad"; suggest: Grade }> = {
  exact: { text: "Correct!", tone: "good", suggest: "good" },
  accents: { text: "Right, but check the accents", tone: "close", suggest: "good" },
  article: { text: "Right word, check the article", tone: "close", suggest: "good" },
  typo: { text: "Almost: check the spelling", tone: "close", suggest: "again" },
  wrong: { text: "Not quite", tone: "bad", suggest: "again" },
};

export default function ReviewDeckPage() {
  const [cards, setCards] = useState<Card[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [reviewed, setReviewed] = useState(0);
  const [mode, setMode] = useState<Mode>("recall");
  const [typed, setTyped] = useState("");
  const [verdict, setVerdict] = useState<AnswerVerdict | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const card = cards[0];
  const language = card?.language ?? "fr";
  const tts = useInworldTTS({ language });
  const slowTts = useInworldTTS({ language, speed: 0.7 });

  useEffect(() => {
    try {
      const saved = localStorage.getItem(MODE_KEY);
      if (saved === "recall" || saved === "recognise") setMode(saved);
    } catch {
      // Storage blocked: stay on the default.
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      // Catch up on lessons finished before the deck took lesson words, or
      // whose import was missed. Cheap when there is nothing to do.
      await fetch("/api/review-deck/sync", { method: "POST" }).catch(() => {});
      const res = await fetch("/api/ai-tutor/phrases?due=1");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setCards(data.phrases ?? []);
      setTotal(data.total ?? 0);
    } catch {
      setError("Your review deck isn't available right now.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Focus the answer box for each new recall card.
  useEffect(() => {
    if (mode === "recall" && card && !revealed) inputRef.current?.focus();
  }, [mode, card, revealed]);

  const hear = (slow = false) => {
    if (!card) return;
    (slow ? slowTts : tts).speak(card.front);
  };

  const reveal = (v: AnswerVerdict | null = null) => {
    setVerdict(v);
    setRevealed(true);
    hear();
  };

  const submitTyped = (e: React.FormEvent) => {
    e.preventDefault();
    if (!card || revealed) return;
    if (!typed.trim()) {
      reveal({ kind: "wrong" });
      return;
    }
    reveal(checkAnswer(typed, card.front));
  };

  const switchMode = (m: Mode) => {
    setMode(m);
    setRevealed(false);
    setVerdict(null);
    setTyped("");
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      // Not remembered next time; fine.
    }
  };

  const grade = (g: Grade) => {
    if (!card) return;
    tts.stop();
    slowTts.stop();
    setRevealed(false);
    setVerdict(null);
    setTyped("");
    setReviewed((n) => n + 1);
    // "Again" goes to the back of today's queue; the others leave it.
    setCards((prev) => (g === "again" ? [...prev.slice(1), prev[0]] : prev.slice(1)));
    fetch("/api/ai-tutor/phrases", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: card.id, grade: g }),
    }).catch(() => {});
  };

  const suggested = verdict ? VERDICTS[verdict.kind].suggest : null;
  const recall = mode === "recall";

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <header className="bg-white border-b border-gray-200">
        <div className="max-w-xl mx-auto px-4 py-3 flex items-center gap-3">
          <Link href="/dashboard" className="p-2 hover:bg-gray-100 rounded-lg" aria-label="Back to dashboard">
            <ArrowLeft className="w-5 h-5 text-gray-600" />
          </Link>
          <div className="flex-1 min-w-0">
            <h1 className="font-bold text-gray-900 text-sm">Review deck</h1>
            <p className="text-xs text-gray-500 truncate">
              {loading ? "Loading…" : `${cards.length} due · ${total} words and phrases in your deck`}
            </p>
          </div>
          <div className="flex rounded-lg bg-gray-100 p-0.5 text-xs font-medium shrink-0">
            <button
              onClick={() => switchMode("recall")}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md ${recall ? "bg-white shadow-sm text-gray-900" : "text-gray-500"}`}
              aria-pressed={recall}
            >
              <Keyboard className="w-3.5 h-3.5" /> Recall
            </button>
            <button
              onClick={() => switchMode("recognise")}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md ${!recall ? "bg-white shadow-sm text-gray-900" : "text-gray-500"}`}
              aria-pressed={!recall}
            >
              <Eye className="w-3.5 h-3.5" /> Recognise
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-xl w-full mx-auto px-4 py-8 flex flex-col">
        {loading ? (
          <div className="flex-1 flex items-center justify-center">
            <Loader2 className="w-8 h-8 text-primary animate-spin" />
          </div>
        ) : error ? (
          <p className="text-center text-gray-500">{error}</p>
        ) : !card ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center">
            <PartyPopper className="w-12 h-12 text-primary mb-4" />
            <h2 className="text-xl font-bold text-gray-900 mb-2">
              {total === 0 ? "Your deck is empty" : "All caught up"}
            </h2>
            <p className="text-gray-500 max-w-xs mb-6">
              {total === 0
                ? "Finish a lesson and its words land here, ready to review the next day."
                : reviewed > 0
                ? `Nice work: ${reviewed} reviewed. Cards come back just before you'd forget them.`
                : "No cards are due right now. Come back tomorrow, or learn something new."}
            </p>
            <Link
              href="/dashboard"
              className="px-5 py-2.5 bg-primary text-white rounded-xl text-sm font-medium hover:bg-primary/90"
            >
              Back to lessons
            </Link>
          </div>
        ) : (
          <>
            <div className="flex-1 min-h-[18rem] bg-white rounded-3xl border border-gray-200 shadow-sm px-6 py-8 flex flex-col items-center justify-center text-center">
              <p className="text-[11px] uppercase tracking-wider text-gray-400 font-semibold mb-4">
                {SOURCE_LABELS[card.source] ?? "Review"}
              </p>

              {recall ? (
                <>
                  <p className="text-xs text-gray-400 mb-1">
                    {card.source === "correction"
                      ? `Say it correctly in ${LANGUAGE_NAMES[language] ?? "the language you're learning"}`
                      : `How do you say this in ${LANGUAGE_NAMES[language] ?? "the language you're learning"}?`}
                  </p>
                  <p className="text-xl font-semibold text-gray-900 leading-snug">{card.back}</p>

                  {!revealed ? (
                    <form onSubmit={submitTyped} className="w-full mt-6 space-y-3">
                      <input
                        ref={inputRef}
                        value={typed}
                        onChange={(e) => setTyped(e.target.value)}
                        placeholder="Type your answer"
                        autoComplete="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        lang={language}
                        className="w-full rounded-xl border border-gray-300 px-4 py-3 text-lg text-center focus:outline-none focus:ring-2 focus:ring-primary/40"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => reveal({ kind: "wrong" })}
                          className="flex-1 py-2.5 rounded-xl text-sm text-gray-500 hover:bg-gray-100"
                        >
                          I don&apos;t know
                        </button>
                        <button
                          type="submit"
                          className="flex-1 py-2.5 rounded-xl bg-primary text-white text-sm font-semibold hover:bg-primary/90"
                        >
                          Check
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="mt-6 pt-6 border-t border-gray-100 w-full">
                      {verdict && typed.trim() && (
                        <p
                          className={`flex items-center justify-center gap-1.5 text-sm font-semibold mb-3 ${
                            VERDICTS[verdict.kind].tone === "good"
                              ? "text-green-700"
                              : VERDICTS[verdict.kind].tone === "close"
                              ? "text-amber-600"
                              : "text-red-600"
                          }`}
                        >
                          {VERDICTS[verdict.kind].tone === "bad" ? (
                            <X className="w-4 h-4" />
                          ) : (
                            <Check className="w-4 h-4" />
                          )}
                          {VERDICTS[verdict.kind].text}
                        </p>
                      )}
                      {verdict && verdict.kind !== "exact" && typed.trim() && (
                        <p className="text-sm text-gray-400 line-through mb-1">{typed}</p>
                      )}
                      <p className="text-2xl font-semibold text-gray-900">{card.front}</p>
                      {card.note && <p className="text-sm text-gray-400 mt-2">{card.note}</p>}
                    </div>
                  )}
                </>
              ) : (
                <button onClick={() => !revealed && reveal()} className="w-full flex flex-col items-center">
                  <p className="text-2xl font-semibold text-gray-900 leading-snug">{card.front}</p>
                  {revealed ? (
                    <div className="mt-6 pt-6 border-t border-gray-100 w-full">
                      <p className="text-lg text-gray-700">{card.back}</p>
                      {card.note && <p className="text-sm text-gray-400 mt-2">{card.note}</p>}
                    </div>
                  ) : (
                    <p className="mt-6 text-sm text-gray-400">Tap to hear it and see the meaning</p>
                  )}
                </button>
              )}
            </div>

            {(revealed || !recall) && (
              <div className="flex justify-center gap-2 mt-4">
                <button
                  onClick={() => hear()}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm text-gray-600 hover:bg-white"
                >
                  <Volume2 className="w-4 h-4" /> Listen
                </button>
                <button
                  onClick={() => hear(true)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm text-gray-600 hover:bg-white"
                >
                  <Snail className="w-4 h-4" /> Slowly
                </button>
              </div>
            )}

            {revealed && (
              <div className="grid grid-cols-3 gap-2 mt-4">
                <button
                  onClick={() => grade("again")}
                  className={`flex flex-col items-center py-3 rounded-xl bg-red-50 text-red-700 border hover:bg-red-100 ${
                    suggested === "again" ? "border-red-400 ring-2 ring-red-200" : "border-red-200"
                  }`}
                >
                  <RotateCcw className="w-4 h-4 mb-0.5" />
                  <span className="text-sm font-semibold">Again</span>
                </button>
                <button
                  onClick={() => grade("good")}
                  className={`py-3 rounded-xl bg-primary/10 text-primary border hover:bg-primary/15 text-sm font-semibold ${
                    suggested === "good" ? "border-primary ring-2 ring-primary/20" : "border-primary/20"
                  }`}
                >
                  Good
                </button>
                <button
                  onClick={() => grade("easy")}
                  className="py-3 rounded-xl bg-green-50 text-green-700 border border-green-200 hover:bg-green-100 text-sm font-semibold"
                >
                  Easy
                </button>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
