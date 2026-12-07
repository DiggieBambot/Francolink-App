-- TCF/TEF coaching, part 2: students book their sessions from the coach's
-- Availability, and fill an intake questionnaire after paying.
--
-- Coaching sessions are ordinary rows in `bookings`, so they share the
-- double-booking guard, the lesson room, reminders and the calendar with Live
-- Lessons. What marks them: paid_with = 'coaching', a coaching_student_id,
-- price 0 and tutor pay 0 (the programme was paid through coaching_payments).

-- 75 minutes for the diagnostic. The old checks were declared inline, so
-- their names were generated; drop whatever check mentions the column.
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.bookings'::regclass and contype = 'c'
      and (pg_get_constraintdef(oid) ilike '%duration_minutes%'
        or pg_get_constraintdef(oid) ilike '%paid_with%')
  loop
    execute format('alter table public.bookings drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.bookings add constraint bookings_duration_minutes_check
  check (duration_minutes in (25, 50, 75));

alter table public.bookings add constraint bookings_paid_with_check
  check (paid_with in ('stripe', 'credit', 'coaching'));

alter table public.bookings
  add column if not exists coaching_student_id uuid
    references public.coaching_students(id) on delete set null;

create index if not exists bookings_coaching_student_idx
  on public.bookings (coaching_student_id) where coaching_student_id is not null;

-- The intake: one per coaching student, filled in by the student after paying.
create table if not exists public.coaching_intakes (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null unique references public.coaching_students(id) on delete cascade,
  self_level text check (self_level in ('A1','A2','B1','B2','C1','C2','unsure')),
  native_language text,
  other_languages text,
  previous_exam text,            -- e.g. 'TCF Canada, March 2026'
  previous_scores jsonb,         -- { "CO": 6, "CE": 7, "EO": 5, "EE": 5 } in NCLC
  test_booked boolean,
  test_date date,
  test_centre text,
  required_nclc jsonb,           -- { "CO": 7, "CE": 7, "EO": 7, "EE": 7 }
  timezone text,
  availability text,             -- free text: "weekday evenings after 6pm"
  hours_per_week int check (hours_per_week between 0 and 80),
  prep_so_far text,
  biggest_worry text,
  phone text,
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.coaching_intakes enable row level security;
