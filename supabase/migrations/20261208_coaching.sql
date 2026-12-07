-- TCF / TEF Canada exam coaching: one coach, a handful of students, sold by
-- application. Public page: francolink.net/tcf-tef-coaching. Coach dashboard:
-- /tutor/coaching.
--
-- Why coaching does NOT use lesson credits or private packs: a lesson credit
-- can be spent with any tutor of the right tier, and every marketplace booking
-- snapshots a tutor payout. Coaching money belongs to the coach's programme
-- alone and pays no per-lesson payout, so it has its own payments table and a
-- Stripe checkout of its own (metadata.kind = 'coaching'). Sessions are
-- scheduled by the coach through the existing tutor_sessions flow.
--
-- Premium+ during a programme rides on premium_grants (kind = 'coaching').
-- A coaching student may already PAY for Premium; their Stripe or Google Play
-- renewals would write PREMIUM back over Premium+ mid-programme. The trigger at
-- the bottom stops that: while a coaching Premium+ grant is live, any write
-- that lowers the plan is remembered on the grant (restore_plan) and the plan
-- stays PREMIUM_PLUS. When the grant ends, expireDueGrants() writes
-- restore_plan back. The student keeps paying their own Premium throughout
-- (decided 2026-12-07).
--
-- Every table here is service-role only: RLS on, no policies. The app reads
-- and writes through server code that checks the caller is the coach.
--
-- Safe to run twice.

-- ---------------------------------------------------------------------------
-- 1. Settings (one row)
-- ---------------------------------------------------------------------------
create table if not exists public.coaching_settings (
  id                  int primary key default 1 check (id = 1),
  -- Who sees /tutor/coaching besides admins, and who students are connected to.
  coach_user_id       uuid references public.users(id) on delete set null,
  -- Students in a live programme at once. At or over this, the page shows the
  -- waitlist instead of the application form.
  capacity            int  not null default 5 check (capacity between 0 and 50),
  -- Pause switch: the page shows the waitlist even with spots free.
  accepting           boolean not null default true,
  next_intake_on      date,
  -- Free text shown on the waitlist, e.g. "late January".
  next_spot_note      text,
  founding_spots      int  not null default 3 check (founding_spots >= 0),
  updated_at          timestamptz not null default now()
);
insert into public.coaching_settings (id) values (1) on conflict (id) do nothing;
alter table public.coaching_settings enable row level security;

-- ---------------------------------------------------------------------------
-- 2. Applications and waitlist sign-ups (from the public page)
-- ---------------------------------------------------------------------------
create table if not exists public.coaching_applications (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  -- 'application' when spots were open, 'waitlist' when the page was full.
  kind          text not null default 'application'
                  check (kind in ('application', 'waitlist')),
  name          text not null,
  email         text not null check (email = lower(trim(email)) and email like '%@%'),
  exam          text,
  test_window   text,
  target        text,
  purpose       text,
  weak_spots    text,
  -- Waitlist only: ticked "start Premium now".
  wants_premium boolean not null default false,
  source        text,
  status        text not null default 'new'
                  check (status in ('new', 'accepted', 'waitlisted', 'declined', 'enrolled', 'withdrawn')),
  decided_at    timestamptz,
  -- When the coach last offered this person a spot (waitlist).
  offered_at    timestamptz,
  user_id       uuid references public.users(id) on delete set null,
  coach_note    text
);
create index if not exists coaching_applications_status
  on public.coaching_applications (status, created_at);
-- One open application per email: a second submit updates nothing and the
-- route answers "already received".
create unique index if not exists coaching_applications_one_open
  on public.coaching_applications (email)
  where status in ('new', 'accepted', 'waitlisted');
alter table public.coaching_applications enable row level security;

-- ---------------------------------------------------------------------------
-- 3. Students (one row per person the coach is working with)
-- ---------------------------------------------------------------------------
create table if not exists public.coaching_students (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  application_id  uuid references public.coaching_applications(id) on delete set null,
  user_id         uuid references public.users(id) on delete set null,
  email           text not null,
  name            text not null,
  -- 'diagnostic' until a programme is bought.
  program         text not null default 'diagnostic'
                    check (program in ('diagnostic', 'exam_ready', 'intensive')),
  status          text not null default 'diagnostic'
                    check (status in ('diagnostic', 'active', 'completed', 'paused', 'cancelled')),
  exam            text,
  purpose         text,
  target_nclc     int check (target_nclc between 1 and 12),
  test_date       date,
  sessions_total  int not null default 0,
  starts_on       date,
  ends_on         date,
  founding        boolean not null default false,
  -- Their result after the exam, and whether a testimonial was given.
  final_result    text,
  testimonial     text
);
create unique index if not exists coaching_students_email
  on public.coaching_students (email);
alter table public.coaching_students enable row level security;

-- ---------------------------------------------------------------------------
-- 4. Payments: an offer the coach sends, paid through Stripe Checkout
-- ---------------------------------------------------------------------------
create table if not exists public.coaching_payments (
  id                          uuid primary key default gen_random_uuid(),
  created_at                  timestamptz not null default now(),
  student_id                  uuid not null references public.coaching_students(id) on delete cascade,
  item                        text not null check (item in (
                                'diagnostic',
                                'exam_ready', 'exam_ready_part1', 'exam_ready_part2',
                                'intensive',  'intensive_part1',  'intensive_part2')),
  amount_cents                int  not null check (amount_cents >= 0),
  currency                    text not null default 'CAD',
  -- The pay link is /coaching/pay/<token>; the buyer must also be signed in
  -- with the student's email.
  token                       text not null unique
                                default replace(gen_random_uuid()::text, '-', ''),
  status                      text not null default 'offered'
                                check (status in ('offered', 'pending', 'paid', 'cancelled')),
  stripe_checkout_session_id  text unique,
  paid_at                     timestamptz,
  note                        text
);
create index if not exists coaching_payments_student
  on public.coaching_payments (student_id, created_at);
alter table public.coaching_payments enable row level security;

-- ---------------------------------------------------------------------------
-- 5. The student's file: skill scores, notes, follow-ups
-- ---------------------------------------------------------------------------
create table if not exists public.coaching_scores (
  id           uuid primary key default gen_random_uuid(),
  student_id   uuid not null references public.coaching_students(id) on delete cascade,
  -- CO compréhension orale, CE compréhension écrite,
  -- EO expression orale, EE expression écrite.
  skill        text not null check (skill in ('CO', 'CE', 'EO', 'EE')),
  nclc         numeric(3,1) not null check (nclc between 0 and 12),
  source       text not null default 'session'
                 check (source in ('diagnostic', 'mock', 'session', 'exam')),
  recorded_on  date not null default current_date,
  note         text,
  created_at   timestamptz not null default now()
);
create index if not exists coaching_scores_student
  on public.coaching_scores (student_id, recorded_on);
alter table public.coaching_scores enable row level security;

create table if not exists public.coaching_notes (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references public.coaching_students(id) on delete cascade,
  body        text not null,
  created_at  timestamptz not null default now()
);
create index if not exists coaching_notes_student
  on public.coaching_notes (student_id, created_at desc);
alter table public.coaching_notes enable row level security;

create table if not exists public.coaching_tasks (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references public.coaching_students(id) on delete cascade,
  title       text not null,
  due_on      date,
  done_at     timestamptz,
  -- Set on follow-ups the app creates itself, so re-creating them is a no-op.
  auto_key    text,
  created_at  timestamptz not null default now()
);
-- Not partial, so upserts can target it; NULL keys (hand-written tasks) never collide.
create unique index if not exists coaching_tasks_auto
  on public.coaching_tasks (student_id, auto_key);
create index if not exists coaching_tasks_open
  on public.coaching_tasks (due_on) where done_at is null;
alter table public.coaching_tasks enable row level security;

-- ---------------------------------------------------------------------------
-- 6. Premium+ for the length of a programme
-- ---------------------------------------------------------------------------
alter table public.premium_grants
  add column if not exists kind text not null default 'manual'
    check (kind in ('manual', 'coaching')),
  -- Coaching grants only: the plan to put back when the grant ends. Starts as
  -- the plan the student had; the trigger below keeps it current if their own
  -- subscription changes during the programme.
  add column if not exists restore_plan text
    check (restore_plan is null or restore_plan in ('FREE', 'PREMIUM', 'PREMIUM_PLUS')),
  add column if not exists coaching_student_id uuid
    references public.coaching_students(id) on delete set null;

create or replace function public.keep_coaching_premium_plus()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  g_id uuid;
begin
  if new.subscription_plan is not distinct from old.subscription_plan then
    return new;
  end if;
  if new.subscription_plan = 'PREMIUM_PLUS' then
    return new;
  end if;

  select id into g_id
    from public.premium_grants
   where user_id = new.id
     and kind = 'coaching'
     and plan = 'PREMIUM_PLUS'
     and status = 'active'
     and ends_at > now()
   order by ends_at desc
   limit 1;

  if g_id is null then
    return new;
  end if;

  -- Remember what the payment side wanted, and keep Premium+ for now.
  update public.premium_grants
     set restore_plan = coalesce(new.subscription_plan, 'FREE')
   where user_id = new.id
     and kind = 'coaching'
     and status = 'active';

  new.subscription_plan := 'PREMIUM_PLUS';
  return new;
end;
$$;

drop trigger if exists keep_coaching_premium_plus on public.users;
create trigger keep_coaching_premium_plus
  before update of subscription_plan on public.users
  for each row execute function public.keep_coaching_premium_plus();
