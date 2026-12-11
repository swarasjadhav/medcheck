-- 0007: AI answers for searches, and student volunteers (HOSA). Run after 0006_ai_checked.sql.
--
-- AI answers: when a search matches no published claim, the app can ask the AI for an answer.
-- That uses the SAME switch as publishing without a person (review_settings.ai_auto_publish plus
-- a recorded accuracy test), so it's off until the team turns both on. Every answer is saved as
-- a draft for the review queue (origin 'ai'); answers are never published by themselves.
--
-- Volunteers: a signed-in person asks to join (name and school). A team member makes them active.
-- Active volunteers can submit claim drafts (origin 'volunteer'), which go to the review queue and
-- are published only after team approval. Nobody can approve their own volunteer draft.
-- volunteer_hours() gives the team an hours log for HOSA: approved claims x 30 minutes.

-- ---------------------------------------------------------------------------
-- AI answers switch (anyone can read whether it's on; only the team can change it)
-- ---------------------------------------------------------------------------
create function public.ai_answers_enabled() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select ai_auto_publish and accuracy_test_passed_on is not null
                   from public.review_settings), false)
$$;
revoke execute on function public.ai_answers_enabled() from public;
grant execute on function public.ai_answers_enabled() to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Volunteers
-- ---------------------------------------------------------------------------
create table public.volunteers (
  user_id      uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80),
  school       text not null check (char_length(btrim(school)) between 1 and 120),
  status       text not null default 'pending' check (status in ('pending', 'active', 'removed')),
  created_at   timestamptz not null default now(),
  approved_at  timestamptz
);

create function public.is_volunteer() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.volunteers where user_id = auth.uid() and status = 'active')
$$;
revoke execute on function public.is_volunteer() from public, anon;
grant execute on function public.is_volunteer() to authenticated;

-- Only the team can change a volunteer's status.
create function public.guard_volunteer_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status then
    if not public.is_team() then raise exception 'Only the team can change volunteer status'; end if;
    if new.status = 'active' then new.approved_at := now(); end if;
  end if;
  return new;
end $$;
create trigger volunteers_guard_status before update on public.volunteers
  for each row execute function public.guard_volunteer_status();

alter table public.volunteers enable row level security;
create policy "People ask to join as themselves" on public.volunteers
  for insert to authenticated with check (user_id = (select auth.uid()) and status = 'pending');
create policy "People read their own volunteer row, team reads all" on public.volunteers
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_team()));
create policy "People edit their own row, team edits all" on public.volunteers
  for update to authenticated
  using (user_id = (select auth.uid()) or (select public.is_team()))
  with check (user_id = (select auth.uid()) or (select public.is_team()));

revoke all on public.volunteers from anon, authenticated;
grant select on public.volunteers to authenticated;
grant insert (display_name, school) on public.volunteers to authenticated;
grant update (display_name, school, status) on public.volunteers to authenticated;

-- ---------------------------------------------------------------------------
-- Volunteer drafts
-- ---------------------------------------------------------------------------
alter table public.claim_drafts drop constraint claim_drafts_origin_check;
alter table public.claim_drafts add constraint claim_drafts_origin_check
  check (origin in ('team', 'ai', 'request', 'volunteer'));

create policy "Volunteers submit drafts for review" on public.claim_drafts
  for insert to authenticated
  with check ((select public.is_volunteer()) and origin = 'volunteer' and status = 'in_review'
              and created_by = (select auth.uid()));
create policy "Volunteers read their own drafts" on public.claim_drafts
  for select to authenticated using (origin = 'volunteer' and created_by = (select auth.uid()));
create policy "Volunteers read reviews of their own drafts" on public.draft_reviews
  for select to authenticated
  using (exists (select 1 from public.claim_drafts d
                 where d.id = draft_id and d.origin = 'volunteer' and d.created_by = (select auth.uid())));

-- Nobody approves their own volunteer draft, even if they're also on the team.
create function public.no_self_approval() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.decision = 'approve' and exists (
    select 1 from public.claim_drafts d
    where d.id = new.draft_id and d.origin = 'volunteer' and d.created_by = new.reviewer_id
  ) then
    raise exception 'You can''t approve a claim you submitted';
  end if;
  return new;
end $$;
create trigger draft_reviews_no_self_approval before insert or update on public.draft_reviews
  for each row execute function public.no_self_approval();

-- ---------------------------------------------------------------------------
-- Hours log for HOSA (team only). One approved claim = 30 minutes.
-- Dates count by when the draft was submitted.
-- ---------------------------------------------------------------------------
create function public.volunteer_hours(p_from date default null, p_to date default null)
returns table (display_name text, school text, email text, status text,
               submitted bigint, approved bigint, hours numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_team() then raise exception 'Only the team can see volunteer hours'; end if;
  return query
    select v.display_name, v.school, u.email::text, v.status,
           count(d.id) as submitted,
           count(d.id) filter (where d.status = 'published') as approved,
           (count(d.id) filter (where d.status = 'published')) * 0.5 as hours
    from public.volunteers v
    join auth.users u on u.id = v.user_id
    left join public.claim_drafts d
      on d.created_by = v.user_id and d.origin = 'volunteer'
     and (p_from is null or d.created_at >= p_from)
     and (p_to is null or d.created_at < p_to + 1)
    group by v.user_id, v.display_name, v.school, u.email, v.status
    order by v.display_name;
end $$;
revoke execute on function public.volunteer_hours(date, date) from public, anon;
grant execute on function public.volunteer_hours(date, date) to authenticated;
