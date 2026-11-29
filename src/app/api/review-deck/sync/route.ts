// src/app/api/review-deck/sync/route.ts
//
// POST { lessonId? } → copy finished lessons' vocabulary into the review deck.
//
// Called right after a lesson is completed (with its id) and when the review
// page opens (without one, to catch up on lessons finished earlier). Idempotent:
// each lesson is imported once per student.

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { syncLessonVocab } from "@/lib/review-deck/from-lessons";

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const lessonId = typeof body?.lessonId === "string" ? body.lessonId : undefined;

  try {
    const result = await syncLessonVocab(supabase, user.id, { lessonId });
    return NextResponse.json(result);
  } catch (error) {
    // Most likely the 20261129 migration has not been run. The deck still
    // works with the cards it already has, so this is not worth surfacing.
    console.error("Review deck sync error:", error);
    return NextResponse.json({ lessons: 0, added: 0, error: "sync unavailable" }, { status: 503 });
  }
}
