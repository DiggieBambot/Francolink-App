// Level-test engine: draw a randomised test, shuffle options per attempt,
// score answers to a CEFR level, and decide what level to save.
//
// Pure functions — no DB access — so the API routes stay thin and this is easy
// to reason about.

import { LEVELS, type BankLevel, type CefrLevel, type ClientQuestion, type LangCode, type LevelQuestion, type LevelScores, type Skill } from "./types";
import { getBank, getQuestion } from "./bank";

/** Questions drawn per level. 5 levels × 4 = 20 questions, ~10 minutes. */
export const PER_LEVEL = 4;
/** A level counts as passed at 3 of 4 (75%). */
const PASS_RATIO = 0.75;
/** Levels below the measured one must be at least half right. */
const FLOOR_RATIO = 0.5;
/** Questions from this many previous attempts are avoided when possible. */
export const AVOID_LAST_ATTEMPTS = 3;
/** Monthly re-level can be taken once per this many days. */
export const MONTHLY_COOLDOWN_DAYS = 25;

const SKILL_ORDER: Skill[] = ["grammar", "vocab", "reading", "listening"];

// ── Deterministic shuffling ──────────────────────────────────────────────────
// Options are shuffled by a seed derived from (attempt id, question id), so the
// server can re-derive the same order at scoring time without storing it.

function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Permutation p where shuffled[i] = options[p[i]]. */
export function optionOrder(attemptId: string, q: LevelQuestion): number[] {
  const rand = mulberry32(hash(`${attemptId}:${q.id}`));
  const idx = q.options.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx;
}

/** Position of the correct answer in the shuffled options. */
export function correctShuffledIndex(attemptId: string, q: LevelQuestion): number {
  return optionOrder(attemptId, q).indexOf(0);
}

export function toClientQuestion(attemptId: string, q: LevelQuestion): ClientQuestion {
  const order = optionOrder(attemptId, q);
  return {
    id: q.id,
    level: q.level,
    skill: q.skill,
    prompt: q.prompt,
    options: order.map((i) => q.options[i]),
    ...(q.audio ? { audio: q.audio } : {}),
  };
}

// ── Drawing a test ───────────────────────────────────────────────────────────

function shuffled<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Draw PER_LEVEL questions for every level, one per skill where the bank has
 * it, preferring questions not in `avoid` (ids from recent attempts). When a
 * level has too few unseen questions it tops up with seen ones, least recent
 * first (`avoid` is ordered most recent first).
 */
export function drawQuestionIds(lang: LangCode, avoid: string[] = []): string[] {
  const bank = getBank(lang);
  const recency = new Map<string, number>();
  avoid.forEach((id, i) => { if (!recency.has(id)) recency.set(id, i); });

  const out: string[] = [];
  for (const level of LEVELS) {
    const pool = bank.filter((q) => q.level === level);
    const fresh = shuffled(pool.filter((q) => !recency.has(q.id)));
    // Seen questions, least recently seen first.
    const seen = pool.filter((q) => recency.has(q.id)).sort((a, b) => recency.get(b.id)! - recency.get(a.id)!);
    const ordered = [...fresh, ...seen];

    const picked: LevelQuestion[] = [];
    // One per skill first (in random skill order), then fill.
    for (const skill of shuffled(SKILL_ORDER)) {
      if (picked.length >= PER_LEVEL) break;
      const q = ordered.find((x) => x.skill === skill && !picked.includes(x));
      if (q) picked.push(q);
    }
    for (const q of ordered) {
      if (picked.length >= PER_LEVEL) break;
      if (!picked.includes(q)) picked.push(q);
    }
    out.push(...shuffled(picked).map((q) => q.id));
  }
  return out;
}

// ── Scoring ──────────────────────────────────────────────────────────────────

export interface ScoredQuestion {
  id: string;
  level: BankLevel;
  skill: Skill;
  prompt: string;
  options: string[];      // shuffled, as the student saw them
  chosen: number | null;
  correctIndex: number;   // in the shuffled options
  correct: boolean;
  explanation: string;
  audio?: string;
}

export interface ScoreResult {
  score: number;
  levelScores: LevelScores;
  measured: BankLevel;
  review: ScoredQuestion[];
}

/**
 * Score answers (shuffled-option indexes keyed by question id).
 *
 * Measured level = the highest level passed (≥ 75%) whose lower levels are all
 * at least half right. Nothing passed → A1. This tolerates one slip at a lower
 * level without letting a lucky guess at C1 lift a student who failed A2.
 */
export function scoreAttempt(attemptId: string, questionIds: string[], answers: Record<string, number>): ScoreResult {
  const levelScores: LevelScores = {};
  const review: ScoredQuestion[] = [];
  let score = 0;

  for (const id of questionIds) {
    const q = getQuestion(id);
    if (!q) continue;
    const cq = toClientQuestion(attemptId, q);
    const correctIndex = correctShuffledIndex(attemptId, q);
    const raw = answers[id];
    const chosen = typeof raw === "number" && Number.isInteger(raw) ? raw : null;
    const correct = chosen === correctIndex;
    if (correct) score++;
    const ls = (levelScores[q.level] ||= { correct: 0, total: 0 });
    ls.total++;
    if (correct) ls.correct++;
    review.push({ ...cq, chosen, correctIndex, correct, explanation: q.explanation });
  }

  let measured: BankLevel = "A1";
  for (let i = 0; i < LEVELS.length; i++) {
    const s = levelScores[LEVELS[i]];
    if (!s || s.total === 0) continue;
    if (s.correct / s.total < PASS_RATIO) continue;
    const floorOk = LEVELS.slice(0, i).every((lv) => {
      const ls = levelScores[lv];
      return !ls || ls.total === 0 || ls.correct / ls.total >= FLOOR_RATIO;
    });
    if (floorOk) measured = LEVELS[i];
  }

  return { score, levelScores, measured, review };
}

// ── Deciding the saved level ─────────────────────────────────────────────────

const RANK: Record<CefrLevel, number> = { A1: 0, A2: 1, B1: 2, B2: 3, C1: 4, C2: 5 };
const BY_RANK: CefrLevel[] = ["A1", "A2", "B1", "B2", "C1", "C2"];

export function levelRank(l: string | null | undefined): number {
  return l && l in RANK ? RANK[l as CefrLevel] : -1;
}

export type LevelChange = "first" | "up" | "same" | "down" | "held";

export interface LevelDecision {
  applied: CefrLevel;
  change: LevelChange;
}

/**
 * - First placement: save what was measured.
 * - Up or same: save it.
 * - Down: one low result could be a bad day, so the level is held. If the
 *   previous monthly test was also below the current level, it comes down —
 *   by one step only. (The student can also choose to switch now.)
 * - C2 students who measure C1 (the bank tops out at C1) keep C2.
 */
export function decideLevel(
  previous: string | null | undefined,
  measured: BankLevel,
  previousMonthlyMeasured: string | null | undefined
): LevelDecision {
  const prev = levelRank(previous);
  const now = RANK[measured];
  if (prev < 0) return { applied: measured, change: "first" };
  if (previous === "C2" && measured === "C1") return { applied: "C2", change: "same" };
  if (now > prev) return { applied: measured, change: "up" };
  if (now === prev) return { applied: measured, change: "same" };
  const lastLow = levelRank(previousMonthlyMeasured);
  if (lastLow >= 0 && lastLow < prev) {
    return { applied: BY_RANK[prev - 1], change: "down" };
  }
  return { applied: previous as CefrLevel, change: "held" };
}
