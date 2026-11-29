"use client";

// Level test flow, used for both the first placement test and the monthly
// re-level. Questions come from /api/level-test/start with no answers; scoring
// and saving the level happen in /api/level-test/submit.

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { trackEvent } from "@/lib/analytics/client";
import { Button } from "@/components/ui";
import { useConfetti } from "@/components/games/use-confetti";
import { ArrowRight, BookOpen, Brain, CheckCircle, Clock, Headphones, Loader2, Sparkles, TrendingUp, Volume2, XCircle } from "lucide-react";
import type { ClientQuestion, LangCode, LevelScores } from "@/lib/level-test/types";

type Kind = "placement" | "monthly";
type Change = "first" | "up" | "same" | "down" | "held";

interface ReviewItem extends ClientQuestion {
  chosen: number | null;
  correctIndex: number;
  correct: boolean;
  explanation: string;
}

interface Result {
  kind: Kind;
  score: number;
  total: number;
  levelScores: LevelScores;
  previousLevel: string | null;
  measuredLevel: string;
  appliedLevel: string;
  change: Change;
  review: ReviewItem[];
}

export interface LevelTestFlowProps {
  kind: Kind;
  lang: LangCode;
  userName: string;
  currentLevel: string | null;
  /** ISO date when the monthly test opens again; null if open now. */
  nextAvailableAt: string | null;
}

const LANG_NAME: Record<LangCode, string> = { fr: "French", es: "Spanish", de: "German", en: "English" };
const LANG_SLUG: Record<LangCode, string> = { fr: "french", es: "spanish", de: "german", en: "english" };
const LANG_FLAG: Record<LangCode, string> = { fr: "🇫🇷", es: "🇪🇸", de: "🇩🇪", en: "🇬🇧" };
const LEVEL_TITLE: Record<string, string> = {
  A1: "Beginner", A2: "Elementary", B1: "Intermediate", B2: "Upper intermediate", C1: "Advanced", C2: "Mastery",
};
const SKILL_LABEL: Record<string, string> = { grammar: "Grammar", vocab: "Vocabulary", reading: "Reading", listening: "Listening" };

function fmtDate(iso: string) {
  // Fixed locale + zone: this renders on the server and the client, and they must match.
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
}

export default function LevelTestFlow({ kind, lang, userName, currentLevel, nextAvailableAt }: LevelTestFlowProps) {
  const router = useRouter();
  const langName = LANG_NAME[lang];
  const [phase, setPhase] = useState<"intro" | "loading" | "testing" | "submitting" | "result" | "cooldown">(
    nextAvailableAt && kind === "monthly" ? "cooldown" : "intro"
  );
  const [cooldownUntil, setCooldownUntil] = useState<string | null>(nextAvailableAt);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [questions, setQuestions] = useState<ClientQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);
  const [switched, setSwitched] = useState(false);

  const start = async () => {
    setPhase("loading");
    setError(null);
    try {
      const res = await fetch("/api/level-test/start", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lang, kind }),
      });
      const data = await res.json();
      if (data.ok === false && data.reason === "cooldown") {
        setCooldownUntil(data.nextAvailableAt);
        setPhase("cooldown");
        return;
      }
      if (!res.ok || !data.ok) throw new Error(data.error || "Could not start");
      setAttemptId(data.attemptId);
      setQuestions(data.questions);
      setIndex(0);
      setAnswers({});
      setPhase("testing");
      trackEvent("placement_started", { metadata: { kind: data.kind, lang } });
    } catch (e) {
      setError((e as Error).message);
      setPhase("intro");
    }
  };

  const submit = async (finalAnswers: Record<string, number>) => {
    if (!attemptId) return;
    setPhase("submitting");
    try {
      const res = await fetch("/api/level-test/submit", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attemptId, answers: finalAnswers }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save");
      setResult(data);
      setPhase("result");
      trackEvent("placement_completed", {
        metadata: { kind: data.kind, lang, level: data.appliedLevel, measured: data.measuredLevel, change: data.change, score: data.score, skipped: false },
      });
      router.refresh(); // sidebar level badge
    } catch (e) {
      setError((e as Error).message);
      setPhase("testing");
    }
  };

  const skip = async () => {
    setPhase("loading");
    await fetch("/api/level-test/skip", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lang }),
    }).catch(() => null);
    trackEvent("placement_completed", { metadata: { kind: "placement", lang, level: "A1", score: 0, skipped: true } });
    router.push(`/learn/${LANG_SLUG[lang]}/a1`);
  };

  const switchLevel = async () => {
    if (!result || !attemptId) return;
    setSwitching(true);
    const res = await fetch("/api/level-test/apply", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ attemptId }),
    }).catch(() => null);
    setSwitching(false);
    if (res?.ok) {
      setSwitched(true);
      setResult({ ...result, appliedLevel: result.measuredLevel });
      router.refresh();
    }
  };

  // ── Cooldown ───────────────────────────────────────────────────────────────
  if (phase === "cooldown" && cooldownUntil) {
    return (
      <Shell>
        <div className="text-center">
          <div className="text-5xl mb-4">{LANG_FLAG[lang]}</div>
          <h1 className="text-2xl font-bold text-gray-900 mb-2">Your next level check opens on {fmtDate(cooldownUntil)}</h1>
          <p className="text-gray-600 mb-6">
            {currentLevel ? <>You&apos;re currently at <b>{currentLevel}</b> in {langName}. </> : null}
            The level check runs once a month, so each result shows a real month of progress.
          </p>
          <Link href="/dashboard"><Button>Keep learning <ArrowRight className="w-4 h-4 ml-1 inline" /></Button></Link>
        </div>
      </Shell>
    );
  }

  // ── Intro ──────────────────────────────────────────────────────────────────
  if (phase === "intro" || phase === "loading") {
    const monthly = kind === "monthly";
    return (
      <Shell>
        <div className="text-center mb-8">
          <div className="w-20 h-20 bg-primary/10 rounded-full flex items-center justify-center mx-auto mb-6">
            <span className="text-4xl">{LANG_FLAG[lang]}</span>
          </div>
          <h1 className="text-3xl font-bold text-gray-900 mb-2">
            {monthly ? `Your monthly ${langName} level check` : `${langName} placement test`}
          </h1>
          <p className="text-gray-600">
            {monthly
              ? <>Hi {userName}! Let&apos;s see how far you&apos;ve come{currentLevel ? <> since <b>{currentLevel}</b></> : null}.</>
              : <>Hi {userName}! Let&apos;s find your {langName} level.</>}
          </p>
        </div>
        <div className="bg-white rounded-2xl shadow-sm p-6 sm:p-8 mb-6 space-y-4">
          <Feature icon={<Clock className="w-5 h-5 text-green-600" />} title="20 questions, about 10 minutes">
            Four questions at each level, from A1 to C1. No time limit.
          </Feature>
          <Feature icon={<Brain className="w-5 h-5 text-primary" />} title="Grammar, vocabulary, reading and listening">
            Questions are drawn at random from a large bank, so every month is a fresh test.
          </Feature>
          <Feature icon={<Headphones className="w-5 h-5 text-purple-600" />} title="Turn your sound on">
            Listening questions play a short clip. You can replay it.
          </Feature>
        </div>
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-6 text-amber-800 text-sm">
          💡 Don&apos;t worry about the hard ones — the test goes up to C1 on purpose. If you don&apos;t know, pick your best guess.
        </div>
        {error && <p className="text-red-600 text-sm mb-4 text-center">{error}</p>}
        <div className="flex flex-col sm:flex-row gap-3">
          <Button onClick={start} disabled={phase === "loading"} className="flex-1" size="lg">
            {phase === "loading" ? <Loader2 className="w-5 h-5 animate-spin mx-auto" /> : <>Start the test <ArrowRight className="w-4 h-4 ml-1 inline" /></>}
          </Button>
          {kind === "placement" ? (
            <Button variant="secondary" onClick={skip} disabled={phase === "loading"} size="lg">I&apos;m a complete beginner</Button>
          ) : (
            <Link href="/dashboard" className="sm:w-auto"><Button variant="secondary" size="lg" className="w-full">Maybe later</Button></Link>
          )}
        </div>
      </Shell>
    );
  }

  // ── Testing ────────────────────────────────────────────────────────────────
  if (phase === "testing" || phase === "submitting") {
    const q = questions[index];
    const chosen = q ? answers[q.id] : undefined;
    const last = index === questions.length - 1;
    const next = () => {
      if (!q || chosen === undefined) return;
      if (last) submit(answers);
      else setIndex(index + 1);
    };
    const [passage, question] = splitPrompt(q?.prompt || "");
    return (
      <Shell>
        <div className="mb-6">
          <div className="flex justify-between text-sm text-gray-500 mb-2">
            <span>Question {index + 1} of {questions.length}</span>
            <span>{q ? SKILL_LABEL[q.skill] : ""}</span>
          </div>
          <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
            <div className="h-full bg-primary transition-all" style={{ width: `${((index + 1) / questions.length) * 100}%` }} />
          </div>
        </div>
        {q && (
          <div className="bg-white rounded-2xl shadow-sm p-6 sm:p-8 mb-6">
            {q.audio && <ListenButton key={q.id} text={q.audio} lang={lang} />}
            {passage && (
              <blockquote className="bg-gray-50 border-l-4 border-primary/40 rounded-r-lg p-4 mb-4 text-gray-800 whitespace-pre-line leading-relaxed">
                {passage}
              </blockquote>
            )}
            <h2 className="text-xl font-semibold text-gray-900 mb-5 whitespace-pre-line">{question}</h2>
            <div className="space-y-3">
              {q.options.map((opt, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setAnswers({ ...answers, [q.id]: i })}
                  className={`w-full text-left px-4 py-3 rounded-xl border-2 transition-colors ${
                    chosen === i ? "border-primary bg-primary/5 text-gray-900" : "border-gray-200 hover:border-gray-300 text-gray-700"
                  }`}
                >
                  <span className="font-medium mr-2 text-gray-400">{String.fromCharCode(65 + i)}.</span>{opt}
                </button>
              ))}
            </div>
          </div>
        )}
        {error && <p className="text-red-600 text-sm mb-4 text-center">{error}</p>}
        <div className="flex gap-3">
          {index > 0 && (
            <Button variant="secondary" onClick={() => setIndex(index - 1)} disabled={phase === "submitting"}>Back</Button>
          )}
          <Button onClick={next} disabled={chosen === undefined || phase === "submitting"} className="flex-1" size="lg">
            {phase === "submitting" ? <Loader2 className="w-5 h-5 animate-spin mx-auto" /> : last ? "See my level" : "Next"}
          </Button>
        </div>
      </Shell>
    );
  }

  // ── Result ─────────────────────────────────────────────────────────────────
  if (phase === "result" && result) {
    return <ResultView result={result} lang={lang} userName={userName} onSwitch={switchLevel} switching={switching} switched={switched} />;
  }
  return null;
}

function splitPrompt(prompt: string): [string | null, string] {
  const parts = prompt.split(/\n\s*\n/);
  if (parts.length < 2) return [null, prompt];
  return [parts.slice(0, -1).join("\n\n"), parts[parts.length - 1]];
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="max-w-2xl mx-auto px-4 py-10">{children}</div>;
}

function Feature({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-4">
      <div className="w-10 h-10 bg-gray-50 rounded-lg flex items-center justify-center flex-shrink-0">{icon}</div>
      <div>
        <h3 className="font-medium text-gray-900">{title}</h3>
        <p className="text-gray-600 text-sm">{children}</p>
      </div>
    </div>
  );
}

function ListenButton({ text, lang }: { text: string; lang: LangCode }) {
  const [state, setState] = useState<"idle" | "loading" | "playing" | "error">("idle");
  const [showText, setShowText] = useState(false);
  const urlRef = useRef<string | null>(null);

  const play = async () => {
    try {
      if (!urlRef.current) {
        setState("loading");
        const res = await fetch("/api/tts", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, language: lang, speed: 0.95 }),
        });
        if (!res.ok) throw new Error("tts");
        const { audio, format } = await res.json();
        const bin = atob(audio);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        urlRef.current = URL.createObjectURL(new Blob([bytes], { type: format === "wav" ? "audio/wav" : "audio/mp3" }));
      }
      const a = new Audio(urlRef.current);
      setState("playing");
      a.onended = () => setState("idle");
      await a.play();
    } catch {
      setState("error");
    }
  };

  return (
    <div className="mb-5">
      <button
        type="button"
        onClick={play}
        disabled={state === "loading" || state === "playing"}
        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-primary text-white font-medium disabled:opacity-70"
      >
        {state === "loading" ? <Loader2 className="w-5 h-5 animate-spin" /> : <Volume2 className="w-5 h-5" />}
        {state === "playing" ? "Playing…" : urlRef.current ? "Play again" : "Play the clip"}
      </button>
      {state === "error" && (
        <div className="mt-3 text-sm text-gray-600">
          The audio didn&apos;t load.{" "}
          {showText
            ? <span className="block mt-2 italic text-gray-800">« {text} »</span>
            : <button type="button" className="underline text-primary" onClick={() => setShowText(true)}>Read it instead</button>}
        </div>
      )}
    </div>
  );
}

function ResultView({ result, lang, userName, onSwitch, switching, switched }: {
  result: Result; lang: LangCode; userName: string; onSwitch: () => void; switching: boolean; switched: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useConfetti(canvasRef, result.change === "up" || result.change === "first");
  const [showReview, setShowReview] = useState(false);
  const { change, previousLevel: prev, measuredLevel: measured, appliedLevel: level } = result;
  const langName = LANG_NAME[lang];

  const headline =
    change === "first" ? <>Your {langName} level is <span className="text-primary">{level}</span></>
    : change === "up" ? <>🎉 You moved up to <span className="text-primary">{level}</span>!</>
    : change === "same" ? <>You&apos;re holding strong at <span className="text-primary">{level}</span></>
    : change === "down" ? <>We&apos;ve set your lessons to <span className="text-primary">{level}</span></>
    : switched ? <>Your lessons are now at <span className="text-primary">{level}</span></>
    : <>You&apos;re still at <span className="text-primary">{level}</span></>;

  const message =
    change === "first" ? `${LEVEL_TITLE[level] || ""}. Your lessons and Léon, your AI tutor, will now pitch everything at ${level}.`
    : change === "up" ? `Great work, ${userName}. A month ago you were at ${prev}; this test puts you at ${level} (${LEVEL_TITLE[level]}). Your lessons and Léon will move up with you.`
    : change === "same" ? `Steady progress counts. Real jumps between levels take a few months, and you're building the base for the next one. Keep showing up and next month's check could be the one.`
    : change === "down" ? `This is the second check in a row below ${prev}, so we've stepped your lessons back one level to ${level} to firm up the foundations. It's a normal part of learning, and it isn't a judgement. You'll take the check again next month.`
    : switched ? `Done. Your lessons and Léon now work at ${level}. You can climb back up at next month's check.`
    : `This month's check came out at ${measured}, but one result can be an off day, so we've kept you at ${prev}. If ${prev} lessons feel too hard right now, you can switch to ${measured}. Otherwise just carry on, and we'll check again next month.`;

  const levels = ["A1", "A2", "B1", "B2", "C1"] as const;
  return (
    <Shell>
      <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 w-full h-full z-50" />
      <div className="text-center mb-8">
        <div className={`w-24 h-24 rounded-full flex items-center justify-center mx-auto mb-6 ${change === "held" || change === "down" ? "bg-sky-500" : "bg-primary"}`}>
          {change === "up" ? <TrendingUp className="w-12 h-12 text-white" /> : change === "held" || change === "down" ? <Sparkles className="w-12 h-12 text-white" /> : <span className="text-3xl font-bold text-white">{level}</span>}
        </div>
        <h1 className="text-3xl font-bold text-gray-900 mb-3">{headline}</h1>
        <p className="text-gray-600 max-w-lg mx-auto">{message}</p>
      </div>

      <div className="bg-white rounded-2xl shadow-sm p-6 mb-6">
        <div className="flex justify-between items-baseline mb-4">
          <h2 className="font-semibold text-gray-900">Your results by level</h2>
          <span className="text-sm text-gray-500">{result.score} / {result.total} correct</span>
        </div>
        <div className="space-y-3">
          {levels.map((lv) => {
            const s = result.levelScores[lv];
            if (!s) return null;
            const pct = s.total ? (s.correct / s.total) * 100 : 0;
            return (
              <div key={lv} className="flex items-center gap-3">
                <span className="w-8 text-sm font-semibold text-gray-700">{lv}</span>
                <div className="flex-1 h-2.5 bg-gray-100 rounded-full overflow-hidden">
                  <div className={`h-full rounded-full ${pct >= 75 ? "bg-green-500" : pct >= 50 ? "bg-amber-400" : "bg-gray-300"}`} style={{ width: `${pct}%` }} />
                </div>
                <span className="w-10 text-right text-sm text-gray-500">{s.correct}/{s.total}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-6">
        <Link href={`/learn/${LANG_SLUG[lang]}/${level.toLowerCase()}`} className="flex-1">
          <Button size="lg" className="w-full"><BookOpen className="w-4 h-4 mr-2 inline" />Go to my {level} lessons</Button>
        </Link>
        {change === "held" && !switched && (
          <Button variant="secondary" size="lg" onClick={onSwitch} disabled={switching}>
            {switching ? <Loader2 className="w-5 h-5 animate-spin" /> : `Switch to ${measured}`}
          </Button>
        )}
      </div>

      <button type="button" onClick={() => setShowReview(!showReview)} className="text-sm text-primary underline mb-4">
        {showReview ? "Hide" : "Review"} my answers
      </button>
      {showReview && (
        <div className="space-y-3">
          {result.review.map((r, i) => (
            <div key={r.id} className="bg-white rounded-xl border border-gray-100 p-4">
              <div className="flex items-start gap-2">
                {r.correct ? <CheckCircle className="w-5 h-5 text-green-500 flex-shrink-0 mt-0.5" /> : <XCircle className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" />}
                <div className="text-sm">
                  <p className="text-gray-400 text-xs mb-1">{i + 1}. {r.level} · {SKILL_LABEL[r.skill]}</p>
                  <p className="text-gray-900 whitespace-pre-line mb-1">{r.prompt}</p>
                  {r.audio && <p className="text-gray-500 italic mb-1">Audio: « {r.audio} »</p>}
                  <p className="text-gray-700">Answer: <b>{r.options[r.correctIndex]}</b>{!r.correct && r.chosen !== null ? <> · you chose {r.options[r.chosen]}</> : null}</p>
                  {r.explanation && <p className="text-gray-500 mt-1">{r.explanation}</p>}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </Shell>
  );
}
