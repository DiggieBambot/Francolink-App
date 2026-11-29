-- Level tests: one row per placement or monthly re-level attempt.
--
-- The question bank lives in code (src/lib/level-test/bank/*), versioned with
-- the app. This table records which questions each attempt drew (so the next
-- test avoids them), the answers, the per-level scores and the level result.
-- It is also the student's level history.
--
-- Writes go through the service role (the /api/level-test routes), which also
-- keeps the answer key off the client. Students can read their own history.
-- Safe to run twice.

create table if not exists public.level_test_attempts (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.users(id) on delete cascade,
  language_code   text not null check (language_code in ('fr', 'es', 'de', 'en')),
  -- 'placement' = first test at signup, 'monthly' = the monthly re-level.
  kind            text not null default 'monthly' check (kind in ('placement', 'monthly')),
  status          text not null default 'in_progress'
                    check (status in ('in_progress', 'completed', 'abandoned')),
  -- Question ids drawn for this attempt, in the order shown.
  question_ids    text[] not null,
  -- { "<question id>": <chosen option index> }
  answers         jsonb,
  -- { "A1": {"correct": 4, "total": 4}, "A2": {...}, ... }
  level_scores    jsonb,
  score           int,                 -- total correct answers
  previous_level  text check (previous_level in ('A1','A2','B1','B2','C1','C2')),
  -- Level the test measured.
  measured_level  text check (measured_level in ('A1','A2','B1','B2','C1','C2')),
  -- Level actually saved on the profile after this attempt. Differs from
  -- measured_level when a single low result is not applied straight away.
  applied_level   text check (applied_level in ('A1','A2','B1','B2','C1','C2')),
  started_at      timestamptz not null default now(),
  completed_at    timestamptz
);

create index if not exists idx_level_test_attempts_user_lang
  on public.level_test_attempts (user_id, language_code, started_at desc);

alter table public.level_test_attempts enable row level security;

drop policy if exists "level_test_attempts_read_own" on public.level_test_attempts;
create policy "level_test_attempts_read_own"
  on public.level_test_attempts for select
  using (auth.uid() = user_id);
-- No insert/update policies: only the service role writes.
