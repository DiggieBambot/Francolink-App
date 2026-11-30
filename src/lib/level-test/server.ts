// Server-side level-test operations (service role). Only API routes and server
// components import this — it pulls in the answer key via the bank.

import { createServiceClient } from "@/lib/supabase/service";
import { getQuestion } from "./bank";
import { completeLevelCheckTodo } from "@/lib/monthly-checkin/todo";
import {
  AVOID_LAST_ATTEMPTS, MONTHLY_COOLDOWN_DAYS, decideLevel, drawQuestionIds, scoreAttempt, toClientQuestion,
  type LevelChange, type ScoredQuestion,
} from "./engine";
import type { BankLevel, CefrLevel, ClientQuestion, LangCode, LevelScores } from "./types";

type Svc = ReturnType<typeof createServiceClient>;
export type TestKind = "placement" | "monthly";

const DAY = 86400_000;
/** An unfinished attempt younger than this is resumed instead of redrawn. */
const RESUME_MS = DAY;

export interface LevelStatus {
  /** Saved level for this language, or null if never placed. */
  level: CefrLevel | null;
  placed: boolean;
  /** When the monthly re-level opens again (ISO), or null if available now. */
  nextAvailableAt: string | null;
  lastTestedAt: string | null;
}

/** Current saved level + whether a monthly re-level is open right now. */
export async function getLevelStatus(userId: string, lang: LangCode, s: Svc = createServiceClient()): Promise<LevelStatus> {
  const [{ data: ul }, { data: profile }, { data: last }] = await Promise.all([
    s.from("user_languages").select("placement_taken, placement_level, placement_taken_at")
      .eq("user_id", userId).eq("language_code", lang).maybeSingle(),
    s.from("users").select("learning_language, placement_test_level, placement_test_taken").eq("id", userId).maybeSingle(),
    s.from("level_test_attempts").select("completed_at")
      .eq("user_id", userId).eq("language_code", lang).eq("status", "completed")
      .order("completed_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const fallback = profile?.learning_language === lang ? profile?.placement_test_level : null;
  const level = (ul?.placement_level || fallback || null) as CefrLevel | null;
  const placed = !!(ul?.placement_taken || (profile?.learning_language === lang && profile?.placement_test_taken));
  const lastTestedAt = (last?.completed_at as string | undefined) || (ul?.placement_taken_at as string | undefined) || null;
  let nextAvailableAt: string | null = null;
  if (lastTestedAt) {
    const next = new Date(lastTestedAt).getTime() + MONTHLY_COOLDOWN_DAYS * DAY;
    if (next > Date.now()) nextAvailableAt = new Date(next).toISOString();
  }
  return { level, placed, nextAvailableAt, lastTestedAt };
}

export type StartResult =
  | { ok: true; attemptId: string; kind: TestKind; questions: ClientQuestion[]; previousLevel: CefrLevel | null; resumed: boolean }
  | { ok: false; reason: "cooldown"; nextAvailableAt: string; level: CefrLevel | null };

export async function startAttempt(userId: string, lang: LangCode, requested: TestKind): Promise<StartResult> {
  const s = createServiceClient();
  const status = await getLevelStatus(userId, lang, s);
  // Someone already placed in this language takes the monthly test.
  const kind: TestKind = status.placed ? "monthly" : requested === "placement" ? "placement" : "monthly";

  if (kind === "monthly" && status.nextAvailableAt) {
    return { ok: false, reason: "cooldown", nextAvailableAt: status.nextAvailableAt, level: status.level };
  }

  const { data: recent } = await s.from("level_test_attempts")
    .select("id, status, kind, question_ids, started_at")
    .eq("user_id", userId).eq("language_code", lang)
    .order("started_at", { ascending: false }).limit(AVOID_LAST_ATTEMPTS + 1);

  const open = (recent || []).find((a) => a.status === "in_progress");
  if (open && Date.now() - new Date(open.started_at).getTime() < RESUME_MS) {
    const questions = (open.question_ids as string[]).map((id) => getQuestion(id)).filter(Boolean).map((q) => toClientQuestion(open.id, q!));
    return { ok: true, attemptId: open.id, kind: open.kind as TestKind, questions, previousLevel: status.level, resumed: true };
  }
  if (open) await s.from("level_test_attempts").update({ status: "abandoned" }).eq("id", open.id);

  const avoid = (recent || []).slice(0, AVOID_LAST_ATTEMPTS).flatMap((a) => a.question_ids as string[]);
  const ids = drawQuestionIds(lang, avoid);
  const { data: row, error } = await s.from("level_test_attempts")
    .insert({ user_id: userId, language_code: lang, kind, question_ids: ids, previous_level: status.level })
    .select("id").single();
  if (error || !row) throw new Error(error?.message || "could not create attempt");
  const questions = ids.map((id) => toClientQuestion(row.id, getQuestion(id)!));
  return { ok: true, attemptId: row.id, kind, questions, previousLevel: status.level, resumed: false };
}

export interface SubmitResult {
  kind: TestKind;
  language: LangCode;
  score: number;
  total: number;
  levelScores: LevelScores;
  previousLevel: CefrLevel | null;
  measuredLevel: BankLevel;
  appliedLevel: CefrLevel;
  change: LevelChange;
  review: ScoredQuestion[];
}

/** Write a level to the per-language row and, for the active language, the account. */
async function saveLevel(s: Svc, userId: string, lang: LangCode, level: CefrLevel, score: number, kind: TestKind) {
  const now = new Date().toISOString();
  await s.from("user_languages").upsert({
    user_id: userId, language_code: lang, placement_taken: true, placement_level: level,
    placement_score: score, placement_taken_at: now, updated_at: now,
    ...(kind === "placement" ? { is_active: true } : {}),
  }, { onConflict: "user_id,language_code" });

  const { data: profile } = await s.from("users").select("learning_language").eq("id", userId).maybeSingle();
  const isActiveLang = kind === "placement" || !profile?.learning_language || profile.learning_language === lang;

  if (kind === "placement") {
    // Same as the original placement flow: the placed language becomes active.
    await s.from("user_languages").update({ is_active: false }).eq("user_id", userId).neq("language_code", lang);
  }
  if (isActiveLang) {
    const { error } = await s.from("users").update({
      placement_test_taken: true, placement_test_level: level, placement_test_score: score, placement_test_taken_at: now,
      current_level: level,
      ...(kind === "placement" ? { learning_language: lang } : {}),
    }).eq("id", userId);
    if (error) console.error("[level-test] users update failed:", error.message);
  }
}

export async function submitAttempt(userId: string, attemptId: string, answers: Record<string, number>): Promise<SubmitResult> {
  const s = createServiceClient();
  const { data: attempt } = await s.from("level_test_attempts")
    .select("id, user_id, language_code, kind, status, question_ids, previous_level")
    .eq("id", attemptId).maybeSingle();
  if (!attempt || attempt.user_id !== userId) throw new HttpError(404, "Attempt not found");
  if (attempt.status !== "in_progress") throw new HttpError(409, "This test was already submitted");

  const lang = attempt.language_code as LangCode;
  const kind = attempt.kind as TestKind;
  const ids = attempt.question_ids as string[];
  const { score, levelScores, measured, review } = scoreAttempt(attempt.id, ids, answers);

  // Re-read the level now (it may have changed since the attempt started).
  const status = await getLevelStatus(userId, lang, s);
  const previous = status.level;
  const { data: lastMonthly } = await s.from("level_test_attempts")
    .select("measured_level")
    .eq("user_id", userId).eq("language_code", lang).eq("status", "completed").eq("kind", "monthly")
    .order("completed_at", { ascending: false }).limit(1).maybeSingle();

  // A first placement saves what it measured; a monthly test goes through the
  // up / same / held / down rules.
  const { applied, change } = kind === "placement"
    ? { applied: measured as CefrLevel, change: "first" as LevelChange }
    : decideLevel(previous, measured, lastMonthly?.measured_level as string | null);

  const { error } = await s.from("level_test_attempts").update({
    status: "completed", answers, level_scores: levelScores, score,
    previous_level: previous, measured_level: measured, applied_level: applied,
    completed_at: new Date().toISOString(),
  }).eq("id", attempt.id).eq("status", "in_progress");
  if (error) throw new Error(error.message);

  await saveLevel(s, userId, lang, applied, score, kind);
  // The monthly level-check to-do in the bell is done now.
  await completeLevelCheckTodo(userId);

  return {
    kind, language: lang, score, total: ids.length, levelScores,
    previousLevel: previous, measuredLevel: measured, appliedLevel: applied, change, review,
  };
}

/** Student chose to switch to the (lower) measured level after a "held" result. */
export async function applyMeasuredLevel(userId: string, attemptId: string): Promise<CefrLevel> {
  const s = createServiceClient();
  const { data: a } = await s.from("level_test_attempts")
    .select("id, user_id, language_code, kind, status, measured_level, applied_level, score")
    .eq("id", attemptId).maybeSingle();
  if (!a || a.user_id !== userId || a.status !== "completed" || !a.measured_level) throw new HttpError(404, "Attempt not found");
  // Only the latest attempt for that language can be applied.
  const { data: latest } = await s.from("level_test_attempts").select("id")
    .eq("user_id", userId).eq("language_code", a.language_code).eq("status", "completed")
    .order("completed_at", { ascending: false }).limit(1).maybeSingle();
  if (latest?.id !== a.id) throw new HttpError(409, "A newer test result exists");
  const level = a.measured_level as CefrLevel;
  await s.from("level_test_attempts").update({ applied_level: level }).eq("id", a.id);
  await saveLevel(s, userId, a.language_code as LangCode, level, a.score ?? 0, a.kind as TestKind);
  return level;
}

/** Skip the first placement: start at A1 (kept from the original flow). */
export async function skipPlacement(userId: string, lang: LangCode): Promise<void> {
  const s = createServiceClient();
  await saveLevel(s, userId, lang, "A1", 0, "placement");
}

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
