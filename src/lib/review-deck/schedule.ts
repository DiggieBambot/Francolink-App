// src/lib/review-deck/schedule.ts
//
// SM-2, simplified to three buttons. Shared by the review deck's grade route
// (/api/ai-tutor/phrases) and Léon's spoken review (/api/review-deck/leon), so
// a card moves on the same schedule however it was reviewed.
//
// "Again" brings the card back in ten minutes and makes it harder; "good"
// grows the interval by the ease factor; "easy" grows it faster and makes the
// card easier.

export type ReviewGrade = "again" | "good" | "easy";

export interface ScheduleState {
  interval_days: number;
  ease: number;
  reps: number;
}

export function schedule(grade: ReviewGrade, card: ScheduleState) {
  const ease = Number(card.ease) || 2.5;
  if (grade === "again") {
    return {
      interval_days: 0,
      ease: Math.max(1.3, ease - 0.2),
      reps: 0,
      due_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    };
  }

  const newEase = grade === "easy" ? Math.min(3.0, ease + 0.15) : ease;
  let interval: number;
  if (card.reps === 0) interval = grade === "easy" ? 3 : 1;
  else if (card.reps === 1) interval = grade === "easy" ? 6 : 3;
  else interval = Math.round(card.interval_days * newEase * (grade === "easy" ? 1.3 : 1));

  return {
    interval_days: interval,
    ease: newEase,
    reps: card.reps + 1,
    due_at: new Date(Date.now() + interval * 24 * 3600 * 1000).toISOString(),
  };
}
