-- 0006: AI-checked claims. Published with no person checking them, always labeled, easy to pull back.
-- Everything here stays inactive until the team sets review_settings.ai_auto_publish = true AND
-- records accuracy_test_passed_on. Leave it off until Anthropic answers the open Usage Policy
-- question in the plan (does a general evidence rating count as a high-risk recommendation?).

-- 1. A log of every AI double-check, passed or failed, so the team can see why.
create table public.ai_checks (
  id          bigint generated always as identity primary key,
  draft_id    uuid references public.claim_drafts(id) on delete set null,
  claim_text  text not null,
  passed      boolean not null,
  reasons     text[] not null default '{}',
  checker     jsonb not null default '{}',
  est_cost_usd numeric(10,6) not null default 0,
  created_at  timestamptz not null default now()
);
alter table public.ai_checks enable row level security;
create policy "Team reads checks" on public.ai_checks
  for select to authenticated using ((select public.is_team()));
revoke all on public.ai_checks from anon, authenticated;
grant select on public.ai_checks to authenticated;

-- 2. AI double-check path: the server (service role) calls this after the AI checker passed.
-- Refuses unless the team turned it on AND recorded a passed accuracy test, the draft is a general
-- health claim (never treatments, medicines or doses), nobody edited it since the check, and it
-- wouldn't overwrite a claim a person reviewed.
create function public.auto_publish_ai_draft(p_draft uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  d public.claim_drafts;
  s public.review_settings;
begin
  select * into s from public.review_settings;
  if not coalesce(s.ai_auto_publish, false) or s.accuracy_test_passed_on is null then
    raise exception 'Publishing without a person is turned off';
  end if;
  select * into d from public.claim_drafts where id = p_draft for update;
  if not found then raise exception 'Draft not found'; end if;
  if d.status <> 'in_review' then raise exception 'Draft is not waiting for review'; end if;
  if d.origin <> 'ai' or d.ai_category is distinct from 'general_health_claim' then
    raise exception 'Only general health claims can publish without a person';
  end if;
  if not d.check_passed then raise exception 'The AI double-check did not pass'; end if;
  if exists (select 1 from public.draft_reviews where draft_id = p_draft and decision = 'request_changes') then
    raise exception 'Someone asked for changes';
  end if;
  if exists (select 1 from public.claims where id = d.claim_id and checked_by = 'team') then
    raise exception 'A person already reviewed this claim; a person has to approve changes to it';
  end if;
  return public._copy_draft_to_claims(d, 'ai_checker');
end $$;
revoke execute on function public.auto_publish_ai_draft(uuid) from public, anon, authenticated;
grant execute on function public.auto_publish_ai_draft(uuid) to service_role;

-- 3. Safety valve: an AI-checked claim with 2 open reports is paused right away, so it disappears
--    from the app until someone looks at it. Team-checked claims are never paused automatically.
create function public.pause_on_reports() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.claim_id is not null and (
    select count(*) from public.content_reports
    where claim_id = new.claim_id and status = 'new') >= 2 then
    update public.claims set status = 'paused'
    where id = new.claim_id and checked_by = 'ai_checker' and status = 'published';
  end if;
  return new;
end $$;
create trigger reports_pause_ai_claims after insert on public.content_reports
  for each row execute function public.pause_on_reports();

-- 4. The team can see paused and retired claims, and pause, retire or restore one after looking.
create policy "Team reads every claim" on public.claims
  for select to authenticated using ((select public.is_team()));
create policy "Team reads every source" on public.sources
  for select to authenticated using ((select public.is_team()));
create policy "Team changes claim status" on public.claims
  for update to authenticated using ((select public.is_team())) with check ((select public.is_team()));
grant update (status) on public.claims to authenticated;
