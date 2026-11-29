// Level-test question bank, per language.
//
// Kept in TypeScript rather than a DB table: the bank is reviewed and edited
// like code (diffs, PRs), ships with the app without a seeding step, and the
// answer key never leaves the server because only the /api/level-test routes
// import it. The DB only records attempts (see level_test_attempts).

import { LEVELS, type LangCode, type LevelBankSource, type LevelQuestion, type Skill } from "../types";
import { fr } from "./fr";
import { es } from "./es";
import { de } from "./de";
import { en } from "./en";

const SKILL: Record<string, Skill> = { g: "grammar", v: "vocab", r: "reading", l: "listening" };

function build(lang: LangCode, src: LevelBankSource): LevelQuestion[] {
  const out: LevelQuestion[] = [];
  for (const level of LEVELS) {
    src[level].forEach(([s, prompt, options, explanation, audio], i) => {
      out.push({
        id: `${lang}-${level}-${String(i + 1).padStart(2, "0")}`,
        level,
        skill: SKILL[s],
        prompt,
        options: options.split("|").map((o) => o.trim()),
        explanation: explanation || "",
        ...(audio ? { audio } : {}),
      });
    });
  }
  return out;
}

const BANKS: Record<LangCode, LevelQuestion[]> = {
  fr: build("fr", fr),
  es: build("es", es),
  de: build("de", de),
  en: build("en", en),
};

const BY_ID = new Map<string, LevelQuestion>();
for (const bank of Object.values(BANKS)) for (const q of bank) BY_ID.set(q.id, q);

export function isLangCode(x: unknown): x is LangCode {
  return x === "fr" || x === "es" || x === "de" || x === "en";
}

export function getBank(lang: LangCode): LevelQuestion[] {
  return BANKS[lang];
}

export function getQuestion(id: string): LevelQuestion | undefined {
  return BY_ID.get(id);
}
