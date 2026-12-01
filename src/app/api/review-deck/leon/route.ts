// src/app/api/review-deck/leon/route.ts
//
// Review with Léon: the review deck as a quick spoken quiz. Léon shows a
// card's meaning, the student says (or types) the word, and Léon judges it
// like a tutor would (meaning first, a slipped accent is not a wrong answer),
// replies in a line, and says the word in a short example sentence. The card
// then moves on the same SM-2 schedule as the plain deck.
//
//   GET                         → may this student review with Léon right now?
//   POST { cardId, typed?, practice? } → one turn (JSON), or multipart with `audio`
//
// `practice`: extra practice on a word that isn't due. A right answer leaves
// its schedule alone (reviewing early shouldn't push it further out); a miss
// still brings it back soon.
//
// Same gate and the same time allowance as the AI tutor: Premium plans only,
// off while the admin switch is off, 15 s of tutoring time per card. Called by
// the website and the mobile app (bearer token), see lib/supabase/request-auth.

import { NextRequest, NextResponse, after } from "next/server";
import { getRequestAuth } from "@/lib/supabase/request-auth";
import { getAIConfig, getOpenAIClient, isAIUnavailableError, AI_UNAVAILABLE_MESSAGE } from "@/lib/ai/client";
import { getTutorAccess, recordTutorTime } from "@/lib/ai/tutor-access";
import { costOf, transcribeCost } from "@/lib/ai/pricing";
import { logAiUsage } from "@/lib/ai/usage-log";
import { schedule, type ReviewGrade } from "@/lib/review-deck/schedule";

/** Tutoring time charged per card: an answer, Léon's reply and his example. */
const SECONDS_PER_CARD = 15;
/** A one-word answer is a few seconds; this is plenty and keeps uploads small. */
const MAX_AUDIO_BYTES = 1024 * 1024;

const LANGUAGE_NAMES: Record<string, string> = { fr: "French", es: "Spanish", de: "German", en: "English" };

type Verdict = "correct" | "close" | "wrong";
const GRADE: Record<Verdict, ReviewGrade> = { correct: "good", close: "good", wrong: "again" };

function denied(access: Awaited<ReturnType<typeof getTutorAccess>>) {
  const code = access?.code ?? "NO_ACCESS";
  const status = code === "LIMIT_REACHED" ? 429 : code === "DISABLED" ? 503 : 403;
  return NextResponse.json(
    { error: access?.reason ?? "Reviewing with Léon needs Premium.", code, remainingSeconds: access?.remainingSeconds ?? null },
    { status }
  );
}

export async function GET(request: NextRequest) {
  const { user, supabase } = await getRequestAuth(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const access = await getTutorAccess(supabase, user.id);
  // A free account on its intro may only "Meet Léon": the review stays Premium.
  const trial = !!access?.trial;
  return NextResponse.json({
    allowed: !!access?.allowed && !trial,
    code: trial ? "NO_ACCESS" : (access?.code ?? null),
    reason: trial ? "Reviewing with Léon is part of Premium." : (access?.reason ?? null),
    remainingSeconds: trial ? null : (access?.remainingSeconds ?? null),
    secondsPerCard: SECONDS_PER_CARD,
    /** Free account with its one-time "Meet Léon" intro available. */
    introAvailable: trial && !!access?.allowed,
    introSeconds: trial ? (access?.remainingSeconds ?? null) : null,
  });
}

export async function POST(request: NextRequest) {
  try {
    const { user, supabase } = await getRequestAuth(request);
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const access = await getTutorAccess(supabase, user.id);
    if (!access?.allowed || access.trial) return denied(access?.trial ? { ...access, allowed: false, code: "NO_ACCESS", reason: "Reviewing with Léon is part of Premium." } : access);

    let cardId = "";
    let typed = "";
    let practice = false;
    let audio: File | null = null;
    if ((request.headers.get("content-type") ?? "").includes("multipart/form-data")) {
      const form = await request.formData();
      cardId = String(form.get("cardId") ?? "");
      typed = String(form.get("typed") ?? "");
      practice = form.get("practice") === "1";
      const a = form.get("audio");
      if (a instanceof File && a.size > 0) audio = a;
    } else {
      const body = await request.json().catch(() => ({}));
      cardId = String(body?.cardId ?? "");
      typed = String(body?.typed ?? "");
      practice = body?.practice === true;
    }
    if (!cardId) return NextResponse.json({ error: "cardId is required" }, { status: 400 });
    if (audio && audio.size > MAX_AUDIO_BYTES) {
      return NextResponse.json({ error: "That recording is too long. Just say the word." }, { status: 413 });
    }

    // RLS: students only ever see their own cards.
    const { data: card } = await supabase
      .from("ai_tutor_saved_phrases")
      .select("id, language, front, back, note, interval_days, ease, reps")
      .eq("id", cardId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!card) return NextResponse.json({ error: "Card not found" }, { status: 404 });

    const langName = LANGUAGE_NAMES[card.language] ?? "French";
    const openai = await getOpenAIClient();

    // ── What did they say? ──────────────────────────────────────────────────
    let heard = typed.trim().slice(0, 200);
    const spoken = !!audio && !heard;
    if (audio && !heard) {
      const result = await openai.audio.transcriptions.create({
        model: "gpt-4o-transcribe",
        file: audio,
        prompt: `A student learning ${langName} saying one word or short phrase to their tutor, possibly with an article. Transcribe exactly what they say; do not correct it. If there is no clear speech, return nothing.`,
        response_format: "json",
      });
      heard = (result.text ?? "").trim().replace(/[.!?]+$/, "");
      const t = transcribeCost(result.usage, audio.size / 4096);
      after(() =>
        logAiUsage({ userId: user.id, feature: "transcribe", model: "gpt-4o-transcribe", costUsd: t.costUsd, tokensIn: t.tokensIn, tokensOut: t.tokensOut, audioSeconds: t.seconds })
      );
      // Nothing heard: ask again, no charge, card untouched.
      if (!heard) return NextResponse.json({ verdict: null, heard: "", retry: true });
    }

    // ── Léon judges and replies ─────────────────────────────────────────────
    const config = await getAIConfig();
    const model = config.openai.tutorModel;
    const completion = await openai.chat.completions.create({
      model,
      temperature: 0.7,
      max_tokens: 220,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            `You are Professor Léon, a warm, upbeat chameleon who teaches ${langName}. A student is reviewing vocabulary with you. ` +
            `You showed them a meaning and they answered with the ${langName} word. Judge it like a kind tutor:\n` +
            `- "correct": the right word (a missing article is fine; for a spoken answer ignore spelling and accents entirely)\n` +
            `- "close": recognisably the right word with a real slip (wrong gender or article, wrong ending, misspelt when typed, a near synonym)\n` +
            `- "wrong": a different word, English, or nothing useful\n` +
            `Reply with JSON only: {"verdict": "correct|close|wrong", "reply": "...", "say": "...", "sayEn": "..."}\n` +
            `- reply: one or two short sentences in English, max 22 words, encouraging and specific; for close or wrong, name the exact fix. Vary your wording; no "Great job!" every time.\n` +
            `- say: a short natural ${langName} sentence (max 10 words) that uses the correct word, at an easy level\n` +
            `- sayEn: its English translation`,
        },
        {
          role: "user",
          content: JSON.stringify({
            meaning: card.back,
            correctWord: card.front,
            exampleHint: card.note ?? undefined,
            studentAnswer: heard || "(no answer)",
            answeredBy: spoken ? "speaking" : "typing",
          }),
        },
      ],
    });

    let out: { verdict?: string; reply?: string; say?: string; sayEn?: string } = {};
    try {
      out = JSON.parse(completion.choices[0]?.message?.content ?? "{}");
    } catch {
      out = {};
    }
    const verdict: Verdict = out.verdict === "correct" || out.verdict === "close" ? out.verdict : "wrong";
    const tokensIn = completion.usage?.prompt_tokens ?? 0;
    const tokensOut = completion.usage?.completion_tokens ?? 0;

    // ── Schedule the card, charge the time, log the cost ────────────────────
    const next = practice && verdict !== "wrong" ? null : schedule(GRADE[verdict], card);
    if (next) await supabase.from("ai_tutor_saved_phrases").update(next).eq("id", card.id).eq("user_id", user.id);
    after(async () => {
      await recordTutorTime(access, user.id, SECONDS_PER_CARD);
      await logAiUsage({ userId: user.id, feature: "review", model, costUsd: costOf(model, tokensIn, tokensOut), tokensIn, tokensOut });
    });

    return NextResponse.json({
      verdict,
      heard,
      expected: card.front,
      reply: String(out.reply ?? "").slice(0, 300) || (verdict === "wrong" ? `It's "${card.front}".` : "Yes, that's it!"),
      say: String(out.say ?? "").slice(0, 200) || card.front,
      sayEn: String(out.sayEn ?? "").slice(0, 200),
      dueAt: next?.due_at ?? null,
    });
  } catch (error) {
    console.error("Review with Léon error:", error);
    if (isAIUnavailableError(error)) {
      return NextResponse.json({ error: AI_UNAVAILABLE_MESSAGE, code: "AI_UNAVAILABLE" }, { status: 503 });
    }
    return NextResponse.json({ error: "Léon couldn't check that one. Try again." }, { status: 500 });
  }
}
