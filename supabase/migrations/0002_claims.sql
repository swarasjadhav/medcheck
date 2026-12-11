-- 0002: claims and sources move into the database.
-- Run after supabase/schema.sql (saved claims). Paste into Supabase → SQL Editor → Run.
--
-- Rule that keeps it safe: the public can only READ published claims.
-- Nothing in the app can write to claims or sources. Claims change only through
-- scripts/migrate-claims.ts (secret key, run once) or publish_draft() (0003).

create type public.evidence_rating as enum ('strong', 'limited', 'unclear', 'contradicts');

create table public.claims (
  id            text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(id) <= 80),
  claim         text not null check (char_length(claim) between 5 and 200),
  aliases       text[] not null default '{}',
  verdict       public.evidence_rating not null,
  short         text not null,
  explanation   text not null,
  limitations   text not null,
  would_change  text not null,
  caution       text,
  reviewed_on   date,
  status        text not null default 'published' check (status in ('published', 'paused', 'retired')),
  ai_assisted   boolean not null default false,
  -- Who checked it: 'team' (a person approved it) or 'ai_checker' (published after passing the
  -- AI double-check, with no person; the app labels these). See 0006_ai_checked.sql.
  checked_by    text not null default 'team' check (checked_by in ('team', 'ai_checker')),
  revision      integer not null default 1,
  published_at  timestamptz not null default now()
);

create table public.sources (
  id          bigint generated always as identity primary key,
  claim_id    text not null references public.claims(id) on delete cascade,
  position    integer not null,
  title       text not null,
  publisher   text,
  year        integer check (year between 1900 and 2100),
  url         text not null check (url like 'https://%'),
  pmid        text check (pmid ~ '^[0-9]{1,9}$'),
  study_type  text,
  unique (claim_id, position)
);

-- Who is on the team (used by the review dashboard).
create table public.team_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role    text not null check (role in ('reviewer', 'admin'))
);

create function public.is_team() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.team_members where user_id = (select auth.uid())) $$;

alter table public.claims enable row level security;
alter table public.sources enable row level security;
alter table public.team_members enable row level security;

create policy "Anyone can read published claims" on public.claims
  for select to anon, authenticated using (status = 'published');
create policy "Anyone can read sources of published claims" on public.sources
  for select to anon, authenticated
  using (exists (select 1 from public.claims c where c.id = claim_id and c.status = 'published'));
create policy "Team can see the team list" on public.team_members
  for select to authenticated using ((select public.is_team()));

revoke all on public.claims, public.sources, public.team_members from anon, authenticated;
grant select on public.claims, public.sources to anon, authenticated;
grant select on public.team_members to authenticated;
revoke execute on function public.is_team() from public, anon;
grant execute on function public.is_team() to authenticated;
