// src/lib/review-deck/check-answer.ts
//
// Marks a typed answer in recall mode. Forgiving where a human tutor would be
// (case, punctuation, a missing article, one slip of the keyboard) and says
// which of those it forgave, so the student still learns the exact form.

export type AnswerVerdict =
  | { kind: "exact" }
  | { kind: "accents" } // right letters, accents missing or wrong
  | { kind: "article" } // right word, article left out
  | { kind: "typo" } // one or two letters off
  | { kind: "wrong" };

const ARTICLES =
  /^(l'|le |la |les |un |une |des |du |de la |de l'|der |die |das |ein |eine |el |los |las |unos |unas |the |a |an |to )/;

function clean(s: string): string {
  return s
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[.,!?¡¿;:"«»()…]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripAccents(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss");
}

function stripArticle(s: string): string {
  return s.replace(ARTICLES, "");
}

function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

export function checkAnswer(typed: string, expected: string): AnswerVerdict {
  const t = clean(typed);
  const e = clean(expected);
  if (!t) return { kind: "wrong" };
  if (t === e) return { kind: "exact" };

  const tA = stripAccents(t);
  const eA = stripAccents(e);
  if (tA === eA) return { kind: "accents" };

  const eBare = stripArticle(eA);
  if (eBare !== eA && stripArticle(tA) === eBare) return { kind: "article" };

  // Allow one slip in short words, two in longer ones, article or not.
  const allowed = eBare.length >= 8 ? 2 : eBare.length >= 4 ? 1 : 0;
  if (allowed > 0 && (distance(tA, eA) <= allowed || distance(stripArticle(tA), eBare) <= allowed)) {
    return { kind: "typo" };
  }

  return { kind: "wrong" };
}
