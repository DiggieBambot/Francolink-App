// src/app/api/ai-tutor/transcribe/route.ts
//
// Server-side speech-to-text for the AI tutor microphone.
//
// The tutor used the browser's Web Speech API, which does not exist in Firefox,
// is unreliable in Safari, and is poor with learner accents — exactly the
// speakers this feature is for. The page now records with MediaRecorder and
// posts the clip here.
//
// Deliberately no `language` hint: students switch to English when stuck, and
// forcing French makes the model "translate" those turns instead of
// transcribing them. The prompt tells it to expect both.

import { NextRequest, NextResponse, after } from "next/server";
import { getRequestAuth } from "@/lib/supabase/request-auth";
import { getOpenAIClient, isAIUnavailableError, AI_UNAVAILABLE_MESSAGE } from "@/lib/ai/client";
import { getTutorAccess } from "@/lib/ai/tutor-access";
import { transcribeCost } from "@/lib/ai/pricing";
import { logAiUsage } from "@/lib/ai/usage-log";

/** ~90 s of compressed speech. The page stops recording at 60 s. */
const MAX_BYTES = 3 * 1024 * 1024;

const LANGUAGE_NAMES: Record<string, string> = {
  fr: "French",
  es: "Spanish",
  de: "German",
  en: "English",
};

export async function POST(request: NextRequest) {
  try {
    // Website (cookies) or the mobile app (bearer token): see lib/supabase/request-auth.
    const { user, supabase } = await getRequestAuth(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Same gate as the chat route: no point transcribing a message the student
    // is not allowed to send.
    const access = await getTutorAccess(supabase, user.id);
    if (!access?.allowed) {
      return NextResponse.json(
        { error: access?.reason ?? "Not allowed", code: access?.code },
        { status: access?.code === "LIMIT_REACHED" ? 429 : 403 }
      );
    }

    const form = await request.formData();
    const audio = form.get("audio");
    if (!(audio instanceof File) || audio.size === 0) {
      return NextResponse.json({ error: "No audio received" }, { status: 400 });
    }
    if (audio.size > MAX_BYTES) {
      return NextResponse.json({ error: "Recording is too long" }, { status: 413 });
    }

    const lang = String(form.get("language") ?? access.learningLanguage)
      .split("-")[0]
      .toLowerCase();
    const langName = LANGUAGE_NAMES[lang] ?? "French";

    const openai = await getOpenAIClient();
    const result = await openai.audio.transcriptions.create({
      model: "gpt-4o-transcribe",
      file: audio,
      prompt: `A student learning ${langName} talking to their tutor. They speak mostly ${langName}, sometimes English. Transcribe exactly what they say, including their mistakes; do not correct grammar. If there is no clear speech, return nothing.`,
      response_format: "json",
      include: ["logprobs"],
    });

    // How sure the model is, 0–1 (mean token probability). Background noise
    // and Léon's own voice leaking into the mic come back as short, low-
    // confidence guesses ("La casa"), which the class asks about before sending.
    const probs = (result.logprobs ?? [])
      .map((l) => (typeof l.logprob === "number" ? Math.exp(l.logprob) : null))
      .filter((p): p is number => p !== null);
    const confidence = probs.length ? probs.reduce((a, b) => a + b, 0) / probs.length : null;

    // Billed by tokens when the API reports them; otherwise estimate the length
    // from the clip size (~4 KB per second of compressed speech).
    const { costUsd, seconds, tokensIn, tokensOut } = transcribeCost(
      result.usage,
      audio.size / 4096
    );
    after(() =>
      logAiUsage({
        userId: user.id,
        feature: "transcribe",
        model: "gpt-4o-transcribe",
        costUsd,
        tokensIn,
        tokensOut,
        audioSeconds: seconds,
      })
    );

    const text = (result.text ?? "").trim();
    const words = text.split(/\s+/).filter(Boolean).length;
    const unsure = !!text && confidence !== null && (confidence < 0.5 || (words <= 3 && confidence < 0.75));
    return NextResponse.json({ text, confidence, unsure });
  } catch (error) {
    console.error("Tutor transcription error:", error);
    if (isAIUnavailableError(error)) {
      return NextResponse.json(
        { error: AI_UNAVAILABLE_MESSAGE, code: "AI_UNAVAILABLE" },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "Couldn't hear that. Please try again." },
      { status: 500 }
    );
  }
}
