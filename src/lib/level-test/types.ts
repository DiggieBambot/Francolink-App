// Shared types for the level test (placement + monthly re-level).

export const LEVELS = ["A1", "A2", "B1", "B2", "C1"] as const;
export type BankLevel = (typeof LEVELS)[number];
/** Profile levels also allow C2 (older placements could award it). */
export type CefrLevel = BankLevel | "C2";

export type Skill = "grammar" | "vocab" | "reading" | "listening";
export type LangCode = "fr" | "es" | "de" | "en";

/**
 * Compact authoring row: [skill, prompt, options, explanation, audio?]
 *
 * - skill:   g = grammar, v = vocab, r = reading, l = listening
 * - prompt:  the question. Reading rows carry the passage first, then a blank
 *            line, then the question.
 * - options: "|"-separated. THE FIRST OPTION IS ALWAYS THE CORRECT ONE; the
 *            engine shuffles them per attempt, so authors don't place answers.
 * - audio:   listening rows only: the text read aloud by TTS.
 *
 * Ids are positional (`fr-B1-07`), so only ever APPEND to a level's list —
 * inserting or deleting shifts ids and muddles "seen recently" tracking.
 */
export type Row = [s: "g" | "v" | "r" | "l", prompt: string, options: string, explanation?: string, audio?: string];

export type LevelBankSource = Record<BankLevel, Row[]>;

export interface LevelQuestion {
  id: string;
  level: BankLevel;
  skill: Skill;
  prompt: string;
  /** Options in authored order; options[0] is correct. */
  options: string[];
  explanation: string;
  audio?: string;
}

/** What the client sees: no answer, options already shuffled. */
export interface ClientQuestion {
  id: string;
  level: BankLevel;
  skill: Skill;
  prompt: string;
  options: string[];
  audio?: string;
}

export type LevelScores = Partial<Record<BankLevel, { correct: number; total: number }>>;
