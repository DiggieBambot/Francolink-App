-- Unified review deck: lesson vocabulary joins the AI tutor's saved phrases.
--
-- Until now the deck (ai_tutor_saved_phrases) only held what students saved
-- from AI tutor recaps. Finished lessons now add their vocabulary too, so the
-- words a student studied come back on a spaced schedule instead of being
-- forgotten after the lesson.
--
-- `review_deck_lesson_imports` remembers which lessons were already copied in,
-- so a card the student deletes stays deleted. Safe to run twice.

-- ── New card source: 'lesson' ─────────────────────────────────────────────────
alter table public.ai_tutor_saved_phrases
  drop constraint if exists ai_tutor_saved_phrases_source_check;
alter table public.ai_tutor_saved_phrases
  add constraint ai_tutor_saved_phrases_source_check
  check (source in ('correction', 'vocab', 'manual', 'lesson'));

alter table public.ai_tutor_saved_phrases
  add column if not exists lesson_id uuid references public.lessons(id) on delete set null;

-- ── Which lessons each student has already imported ───────────────────────────
create table if not exists public.review_deck_lesson_imports (
  user_id     uuid not null references public.users(id) on delete cascade,
  lesson_id   uuid not null references public.lessons(id) on delete cascade,
  cards_added int not null default 0,
  imported_at timestamptz not null default now(),
  primary key (user_id, lesson_id)
);

alter table public.review_deck_lesson_imports enable row level security;

drop policy if exists "review_deck_lesson_imports_own" on public.review_deck_lesson_imports;
create policy "review_deck_lesson_imports_own"
  on public.review_deck_lesson_imports for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
