// src/app/api/ai-tutor/phrases/route.ts
//
// The student's review deck: phrases saved from tutor recaps.
//
//   GET    ?due=1        → cards due now (default: all, newest first)
//   POST   { items }     → save cards (duplicates are ignored)
//   PATCH  { id, grade } → record a review: "again" | "good" | "easy"
//   DELETE { id }        → remove a card
//
// Runs on the request-scoped client: students own these rows outright and RLS
// restricts every statement to them.

import { NextRequest, NextResponse } from "next/server";
import { getRequestAuth } from "@/lib/supabase/request-auth";
import { schedule } from "@/lib/review-deck/schedule";

const MAX_ITEMS = 30;

/** Website (cookies) or the mobile app (bearer token): see lib/supabase/request-auth. */
async function requireUser(request: Request) {
  const { user, supabase } = await getRequestAuth(request);
  return { supabase, user };
}

export async function GET(request: NextRequest) {
  const { supabase, user } = await requireUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const dueOnly = request.nextUrl.searchParams.get("due") === "1";
  let query = supabase
    .from("ai_tutor_saved_phrases")
    .select("id, language, front, back, note, source, due_at, interval_days, reps, created_at")
    .eq("user_id", user.id);

  query = dueOnly
    ? query.lte("due_at", new Date().toISOString()).order("due_at", { ascending: true }).limit(50)
    : query.order("created_at", { ascending: false }).limit(500);

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: "Review deck unavailable" }, { status: 500 });
  }

  const { count } = await supabase
    .from("ai_tutor_saved_phrases")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id);

  return NextResponse.json({ phrases: data ?? [], total: count ?? 0 });
}

interface SaveItem {
  front?: string;
  back?: string;
  note?: string;
  source?: string;
  conversationId?: string;
  language?: string;
}

export async function POST(request: NextRequest) {
  const { supabase, user } = await requireUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json();
  const items: SaveItem[] = Array.isArray(body.items) ? body.items.slice(0, MAX_ITEMS) : [];

  const rows = items
    .map((i) => ({
      user_id: user.id,
      language: String(i.language ?? "fr").slice(0, 5),
      front: String(i.front ?? "").trim().slice(0, 200),
      back: String(i.back ?? "").trim().slice(0, 300),
      note: i.note ? String(i.note).trim().slice(0, 300) : null,
      source: ["correction", "vocab", "manual"].includes(String(i.source))
        ? String(i.source)
        : "manual",
      conversation_id: i.conversationId ?? null,
    }))
    .filter((r) => r.front && r.back);

  if (rows.length === 0) {
    return NextResponse.json({ error: "Nothing to save" }, { status: 400 });
  }

  // The same phrase can come in twice (a correction and a vocab word, or a
  // card saved last week); duplicates are skipped, so report what was new.
  const unique = rows.filter(
    (r, i) => rows.findIndex((o) => o.front === r.front && o.language === r.language) === i
  );
  const { data, error } = await supabase
    .from("ai_tutor_saved_phrases")
    .upsert(unique, { onConflict: "user_id,language,front", ignoreDuplicates: true })
    .select("id");

  if (error) {
    console.error("Save phrases error:", error);
    return NextResponse.json({ error: "Couldn't save to your review deck" }, { status: 500 });
  }
  return NextResponse.json({ saved: data?.length ?? unique.length });
}

export async function PATCH(request: NextRequest) {
  const { supabase, user } = await requireUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id, grade } = await request.json();
  if (!id || !["again", "good", "easy"].includes(grade)) {
    return NextResponse.json({ error: "id and grade are required" }, { status: 400 });
  }

  const { data: card } = await supabase
    .from("ai_tutor_saved_phrases")
    .select("interval_days, ease, reps")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!card) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const next = schedule(grade, card);
  const { error } = await supabase
    .from("ai_tutor_saved_phrases")
    .update(next)
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) return NextResponse.json({ error: "Couldn't save review" }, { status: 500 });
  return NextResponse.json({ ok: true, due_at: next.due_at });
}

export async function DELETE(request: NextRequest) {
  const { supabase, user } = await requireUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await request.json();
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });

  await supabase.from("ai_tutor_saved_phrases").delete().eq("id", id).eq("user_id", user.id);
  return NextResponse.json({ ok: true });
}
