// src/lib/review-deck/from-lessons.ts
//
// Copies the vocabulary of finished lessons into the student's review deck
// (ai_tutor_saved_phrases), so the words they studied come back on a spaced
// schedule.
//
// Each lesson is imported once per student (review_deck_lesson_imports), so a
// card the student deletes stays deleted. A word already in the deck from the
// tutor or an earlier lesson is skipped by the (user, language, front) key.
//
// New cards are spread out instead of all landing on day one: a student who
// finished 40 lessons before this existed should not open a 300-card queue.
// Runs on the request-scoped client; RLS limits every statement to the student.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Supabase = any;

/** New lesson cards scheduled per day, at most. */
export const NEW_CARDS_PER_DAY = 15;
/** Vocabulary taken from a single lesson, at most. */
const MAX_CARDS_PER_LESSON = 20;
/** Lessons imported per call; later calls pick up the rest. */
const MAX_LESSONS_PER_SYNC = 40;

const DAY_MS = 24 * 3600 * 1000;

interface VocabItem {
  term?: unknown;
  translation?: unknown;
  definition?: unknown;
  exampleSentence?: unknown;
}

function text(value: unknown, uiLang = "en"): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (value && typeof value === "object") {
    const v = value as Record<string, unknown>;
    const pick = v[uiLang] ?? v.en ?? v.original;
    return typeof pick === "string" ? pick.trim() || null : null;
  }
  return null;
}

/** Turns one lesson vocabulary item into a review card, or null if unusable. */
export function vocabToCard(item: VocabItem) {
  const front = text(item.term);
  // French/Spanish/German lessons carry a translation; English lessons are
  // monolingual and carry a definition instead.
  const back = text(item.translation) ?? text(item.definition);
  if (!front || !back || front.toLowerCase() === back.toLowerCase()) return null;

  const example = item.exampleSentence;
  const note =
    example && typeof example === "object"
      ? text((example as Record<string, unknown>).original)
      : text(example);

  return {
    front: front.slice(0, 200),
    back: back.slice(0, 300),
    note: note ? note.slice(0, 300) : null,
  };
}

interface LessonRow {
  id: string;
  content: { vocabulary?: VocabItem[] } | null;
  units: { courses: { languages: { code: string | null } | null } | null } | null;
}

export interface SyncResult {
  lessons: number;
  added: number;
}

/**
 * Imports vocabulary from the student's completed lessons that are not in the
 * deck yet. Pass `lessonId` right after a lesson is finished: its cards are
 * due tomorrow, when the first review does the most good. Without it, every
 * not-yet-imported completed lesson is caught up (spread out from today).
 */
export async function syncLessonVocab(
  supabase: Supabase,
  userId: string,
  opts: { lessonId?: string } = {}
): Promise<SyncResult> {
  let progress = supabase
    .from("lesson_progress")
    .select("lesson_id, completed_at")
    .eq("user_id", userId)
    .eq("status", "COMPLETED")
    .order("completed_at", { ascending: true });
  if (opts.lessonId) progress = progress.eq("lesson_id", opts.lessonId);

  const [{ data: done, error: doneErr }, { data: imported, error: impErr }] = await Promise.all([
    progress,
    supabase.from("review_deck_lesson_imports").select("lesson_id").eq("user_id", userId),
  ]);
  if (doneErr) throw doneErr;
  if (impErr) throw impErr; // migration not run yet

  const already = new Set((imported ?? []).map((r: { lesson_id: string }) => r.lesson_id));
  const todo = [
    ...new Set(
      ((done ?? []) as Array<{ lesson_id: string }>)
        .map((r) => r.lesson_id)
        .filter((id) => id && !already.has(id))
    ),
  ].slice(0, MAX_LESSONS_PER_SYNC);
  if (todo.length === 0) return { lessons: 0, added: 0 };

  const { data: lessons, error: lessonErr } = await supabase
    .from("lessons")
    .select("id, content, units:unit_id(courses:course_id(languages:language_id(code)))")
    .in("id", todo);
  if (lessonErr) throw lessonErr;

  const byId = new Map(((lessons ?? []) as LessonRow[]).map((l) => [l.id, l]));

  // New cards queue up behind lesson cards that are still waiting for their
  // first review, so a second catch-up never piles onto the same days.
  const { count: waiting } = await supabase
    .from("ai_tutor_saved_phrases")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("source", "lesson")
    .eq("reps", 0)
    .gt("due_at", new Date().toISOString());

  const startDay = opts.lessonId ? 1 : 0;
  let slot = waiting ?? 0;
  const now = Date.now();
  const seen = new Set<string>();
  const rows: Record<string, unknown>[] = [];
  const perLesson = new Map<string, number>();

  for (const lessonId of todo) {
    const lesson = byId.get(lessonId);
    const language = lesson?.units?.courses?.languages?.code || "fr";
    let n = 0;
    for (const item of lesson?.content?.vocabulary ?? []) {
      if (n >= MAX_CARDS_PER_LESSON) break;
      const card = vocabToCard(item);
      if (!card) continue;
      const key = `${language}|${card.front}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const day = startDay + Math.floor(slot / NEW_CARDS_PER_DAY);
      rows.push({
        user_id: userId,
        language,
        ...card,
        source: "lesson",
        lesson_id: lessonId,
        due_at: new Date(now + day * DAY_MS).toISOString(),
      });
      slot++;
      n++;
    }
    perLesson.set(lessonId, n);
  }

  let added = 0;
  if (rows.length > 0) {
    const { data, error } = await supabase
      .from("ai_tutor_saved_phrases")
      .upsert(rows, { onConflict: "user_id,language,front", ignoreDuplicates: true })
      .select("id");
    if (error) throw error;
    added = data?.length ?? 0;
  }

  const { error: markErr } = await supabase.from("review_deck_lesson_imports").upsert(
    todo.map((lessonId) => ({
      user_id: userId,
      lesson_id: lessonId,
      cards_added: perLesson.get(lessonId) ?? 0,
    })),
    { onConflict: "user_id,lesson_id", ignoreDuplicates: true }
  );
  if (markErr) throw markErr;

  return { lessons: todo.length, added };
}

/** Cards due now, for badges and reminders. */
export async function countDueCards(supabase: Supabase, userId: string): Promise<number> {
  const { count } = await supabase
    .from("ai_tutor_saved_phrases")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .lte("due_at", new Date().toISOString());
  return count ?? 0;
}
