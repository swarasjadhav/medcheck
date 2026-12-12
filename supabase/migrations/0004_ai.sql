-- 0004: the AI evidence agent's tables and daily limits.
-- Run after 0003_review.sql, only when you start the AI phase.
-- Only the server (Vercel functions with the secret key) writes drafts, usage and spend.

create table public.ai_consent (
  user_id      uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  version      integer not null,          -- bump when the consent text changes
  consented_at timestamptz not null default now()
);

create table public.ai_drafts (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid references auth.users(id) on delete set null,
  claim_text       text not null,
  normalized_claim text not null,
  result           jsonb not null,
  est_cost_usd     numeric(10,6) not null default 0,
  created_at       timestamptz not null default now()
);
create index on public.ai_drafts (normalized_claim, created_at desc);

create table public.ai_usage_daily (
  user_id  uuid not null references auth.users(id) on delete cascade,
  day      date not null default current_date,
  previews integer not null default 0,
  primary key (user_id, day)
);

create table public.ai_spend_daily (
  day          date primary key default current_date,
  est_cost_usd numeric(10,4) not null default 0
);

-- Accounts the team has stopped from using the AI (Apple guideline 1.2).
create table public.ai_blocked (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  reason     text,
  blocked_at timestamptz not null default now()
);

alter table public.ai_consent enable row level security;
alter table public.ai_drafts enable row level security;
alter table public.ai_usage_daily enable row level security;
alter table public.ai_spend_daily enable row level security;
alter table public.ai_blocked enable row level security;

create policy "People manage their own consent" on public.ai_consent
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "People see their own drafts, team sees all" on public.ai_drafts
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_team()));
create policy "Team manages blocks" on public.ai_blocked
  for all to authenticated using ((select public.is_team())) with check ((select public.is_team()));

revoke all on public.ai_consent, public.ai_drafts, public.ai_usage_daily, public.ai_spend_daily, public.ai_blocked
  from anon, authenticated;
grant select, insert, delete on public.ai_consent to authenticated;
grant select on public.ai_drafts to authenticated;
grant select, insert, delete on public.ai_blocked to authenticated;

-- One call checks and counts, so two requests at once can't both get past the limit.
-- p_user null = a team run from the dashboard or script (counts only toward the app budget).
create function public.take_ai_quota(p_user uuid, p_user_limit int, p_budget_usd numeric)
returns boolean language plpgsql security definer set search_path = '' as $$
declare used int; spent numeric;
begin
  insert into public.ai_spend_daily (day) values (current_date) on conflict do nothing;
  select est_cost_usd into spent from public.ai_spend_daily where day = current_date for update;
  if spent >= p_budget_usd then return false; end if;
  if p_user is null then return true; end if;
  insert into public.ai_usage_daily (user_id, day, previews) values (p_user, current_date, 1)
    on conflict (user_id, day) do update set previews = public.ai_usage_daily.previews + 1
    returning previews into used;
  if used > p_user_limit then
    update public.ai_usage_daily set previews = previews - 1 where user_id = p_user and day = current_date;
    return false;
  end if;
  return true;
end $$;

create function public.add_ai_spend(p_cost_usd numeric)
returns void language sql security definer set search_path = '' as $$
  insert into public.ai_spend_daily (day, est_cost_usd) values (current_date, p_cost_usd)
  on conflict (day) do update set est_cost_usd = public.ai_spend_daily.est_cost_usd + excluded.est_cost_usd;
$$;

revoke execute on function public.take_ai_quota(uuid, int, numeric), public.add_ai_spend(numeric)
  from public, anon, authenticated;
grant execute on function public.take_ai_quota(uuid, int, numeric), public.add_ai_spend(numeric) to service_role;
