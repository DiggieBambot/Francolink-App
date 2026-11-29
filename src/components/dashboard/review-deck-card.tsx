// src/components/dashboard/review-deck-card.tsx
//
// "N words to review" banner. Only shown when something is due, so it reads as
// a nudge rather than another permanent widget.

import Link from "next/link";
import { Layers, ArrowRight } from "lucide-react";

export function ReviewDeckCard({ due }: { due: number }) {
  if (due <= 0) return null;
  const minutes = Math.max(1, Math.round(due / 6));

  return (
    <Link
      href="/student/review"
      className="flex items-center gap-4 bg-white rounded-2xl shadow-soft border border-gray-100 p-4 sm:p-5 hover:border-secondary transition-colors group"
    >
      <div className="w-11 h-11 rounded-xl bg-secondary-50 flex items-center justify-center shrink-0">
        <Layers className="w-5 h-5 text-secondary" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="font-heading font-bold text-primary">
          {due} {due === 1 ? "word" : "words"} to review
        </p>
        <p className="text-sm text-gray-500">
          About {minutes} min. Review them now, just before you&apos;d forget them.
        </p>
      </div>
      <ArrowRight className="w-5 h-5 text-gray-400 group-hover:text-secondary transition-colors shrink-0" />
    </Link>
  );
}
