-- Instagram "comment LINK / SAMPLE → get the free sample by DM".
--
-- The /api/cron/instagram-comment-dm poller reads recent comments on our own
-- reels and sends one private reply (DM) to each commenter who used a keyword.
-- Meta allows exactly one private reply per comment, so this table is both the
-- dedupe key and the log. Service role only: RLS on, no policies.
-- Safe to run twice.

create table if not exists public.instagram_comment_dms (
  comment_id    text primary key,
  media_id      text not null,
  commenter_id  text,
  username      text,
  comment_text  text,
  keyword       text not null,
  -- pending: claimed, not yet sent · sent: DM delivered · failed: will retry
  -- (up to 3 attempts, within Meta's 7-day window) · skipped: never send.
  status        text not null default 'pending'
                  check (status in ('pending', 'sent', 'failed', 'skipped')),
  attempts      int not null default 0,
  error         text,
  public_reply  boolean not null default false,
  commented_at  timestamptz,
  created_at    timestamptz not null default now(),
  sent_at       timestamptz
);

create index if not exists instagram_comment_dms_created_idx
  on public.instagram_comment_dms (created_at desc);

alter table public.instagram_comment_dms enable row level security;

-- Long-lived Instagram tokens expire after 60 days unless refreshed. The poller
-- refreshes them and keeps the current one here, so the env var only seeds it.
create table if not exists public.integration_tokens (
  provider       text primary key,
  access_token   text not null,
  -- sha256 of the env token this row was seeded from; a new env token reseeds.
  seed_hash      text not null,
  expires_at     timestamptz,
  refreshed_at   timestamptz,
  updated_at     timestamptz not null default now()
);

alter table public.integration_tokens enable row level security;
