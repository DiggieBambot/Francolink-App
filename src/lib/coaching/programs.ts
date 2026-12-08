// The TCF / TEF coaching catalogue. Prices are CAD cents.
//
// Prices live in code, not a table: they change rarely and every change should
// be a reviewed commit. A founding or one-off price is set per payment by the
// coach (coaching_payments.amount_cents), not here.

export type ProgramKey = "exam_ready" | "intensive";
export type PaymentItem =
  | "diagnostic"
  | "exam_ready"
  | "exam_ready_part1"
  | "exam_ready_part2"
  | "intensive"
  | "intensive_part1"
  | "intensive_part2";

export const CURRENCY = "CAD";

/** Sessions are 50 minutes: the platform's standard "hour". */
export const SESSION_MINUTES = 50;

/** Premium+ runs for the programme plus this, to cover the exam itself. */
export const GRACE_DAYS = 14;

export const DIAGNOSTIC = {
  priceCents: 12900,
  minutes: 75,
  label: "Diagnostic session",
};

export const PROGRAMS: Record<
  ProgramKey,
  {
    label: string;
    priceCents: number;
    partCents: number;
    sessions: number;
    weeks: number;
    mocks: number;
  }
> = {
  exam_ready: {
    label: "Exam Ready",
    priceCents: 79000,
    partCents: 41000,
    sessions: 8,
    weeks: 8,
    mocks: 2,
  },
  intensive: {
    label: "Intensive",
    priceCents: 149000,
    partCents: 77000,
    sessions: 16,
    weeks: 8,
    mocks: 4,
  },
};

/** The founding-student price of Exam Ready, in exchange for a testimonial. */
export const FOUNDING_EXAM_READY_CENTS = 59000;

export function programOf(item: PaymentItem): ProgramKey | null {
  if (item.startsWith("exam_ready")) return "exam_ready";
  if (item.startsWith("intensive")) return "intensive";
  return null;
}

export function isPart2(item: PaymentItem): boolean {
  return item.endsWith("_part2");
}

export function itemLabel(item: PaymentItem): string {
  if (item === "diagnostic") return DIAGNOSTIC.label;
  const p = PROGRAMS[programOf(item)!];
  if (item.endsWith("_part1")) return `${p.label}, part 1 of 2`;
  if (item.endsWith("_part2")) return `${p.label}, part 2 of 2`;
  return p.label;
}

/** The list price of an item before any diagnostic credit or founding rate. */
export function listPriceCents(item: PaymentItem): number {
  if (item === "diagnostic") return DIAGNOSTIC.priceCents;
  const p = PROGRAMS[programOf(item)!];
  return item.endsWith("_part1") || item.endsWith("_part2")
    ? p.partCents
    : p.priceCents;
}

export function formatCad(cents: number): string {
  const dollars = cents / 100;
  return `$${dollars.toLocaleString("en-CA", {
    minimumFractionDigits: Number.isInteger(dollars) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export const SKILLS = [
  { key: "CO", fr: "Compréhension orale", en: "Listening" },
  { key: "CE", fr: "Compréhension écrite", en: "Reading" },
  { key: "EO", fr: "Expression orale", en: "Speaking" },
  { key: "EE", fr: "Expression écrite", en: "Writing" },
] as const;
export type SkillKey = (typeof SKILLS)[number]["key"];

/** The current time, for server components (kept out of render bodies for the purity lint). */
export function clockNow(): number {
  return Date.now();
}
