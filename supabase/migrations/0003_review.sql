-- 0003: review dashboard, "Request a claim" and "Report".
-- Run after 0002_claims.sql.
--
-- How a claim gets published:
--   1. A draft is made: by the team, from a request, or by the AI agent (origin 'ai').
--   2. Team members approve it. How many approvals are needed is in review_settings
--      (starts at 1; set it to 2 for a two-person check).
--   3. publish_draft() checks the approvals itself, so the app can't skip this step.
--   Editing a draft after approval clears the approvals.

create table public.review_settings (
  id                 boolean primary key default true check (id),   -- only one row
  required_approvals integer not null default 1 check (required_approvals between 1 and 3),
  -- AI drafts may publish with no person's approval only when BOTH of these are set, and only for
  -- general health claims that passed the AI double-check (0006_ai_checked.sql). Off by default.
  -- Change them in the Supabase SQL editor, never from the app. Read docs/ai-double-check.md first.
  ai_auto_publish    boolean not null default false,
  accuracy_test_passed_on date
);
insert into public.review_settings default values;

create table public.claim_drafts (
  id          uuid primary key default gen_random_uuid(),
  claim_id    text not null check (claim_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(claim_id) <= 80),
  content     jsonb not null,
  origin      text not null check (origin in ('team', 'ai', 'request')),
  ai_draft_id uuid,
  created_by  uuid default auth.uid() references auth.users(id) on delete set null,
  status      text not null default 'editing'
              check (status in ('editing', 'in_review', 'published', 'rejected')),
  -- Set only by the server when it saves an AI draft. Editing the content clears check_passed.
  ai_category text,
  check_passed boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index on public.claim_drafts (status, created_at desc);

create table public.draft_reviews (
  draft_id    uuid not null references public.claim_drafts(id) on delete cascade,
  reviewer_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  decision    text not null check (decision in ('approve', 'request_changes')),
  note        text check (char_length(note) <= 2000),
  created_at  timestamptz not null default now(),
  primary key (draft_id, reviewer_id)
);

-- If anyone edits the draft, earlier approvals no longer count.
create function public.reset_reviews() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.content is distinct from old.content then
    delete from public.draft_reviews where draft_id = new.id;
    new.check_passed := false;
    new.updated_at := now();
  end if;
  return new;
end $$;
create trigger drafts_reset_reviews before update on public.claim_drafts
  for each row execute function public.reset_reviews();

alter table public.review_settings enable row level security;
alter table public.claim_drafts enable row level security;
alter table public.draft_reviews enable row level security;
create policy "Team reads settings" on public.review_settings
  for select to authenticated using ((select public.is_team()));
create policy "Team reads and writes drafts" on public.claim_drafts
  for all to authenticated using ((select public.is_team())) with check ((select public.is_team()));
-- Status 'published' is set only by publish_draft below, never by hand.
create policy "No hand-made publishing" on public.claim_drafts as restrictive
  for all to authenticated using (true) with check (status <> 'published');
create policy "Team reads reviews" on public.draft_reviews
  for select to authenticated using ((select public.is_team()));
create policy "Team adds own review" on public.draft_reviews
  for insert to authenticated with check ((select public.is_team()) and reviewer_id = (select auth.uid()));
create policy "Team changes own review" on public.draft_reviews
  for update to authenticated
  using ((select public.is_team()) and reviewer_id = (select auth.uid()))
  with check (reviewer_id = (select auth.uid()));

revoke all on public.review_settings, public.claim_drafts, public.draft_reviews from anon, authenticated;
grant select on public.review_settings to authenticated;
grant select, delete on public.claim_drafts to authenticated;
grant insert (id, claim_id, content, origin, ai_draft_id, status) on public.claim_drafts to authenticated;
grant update (content, status) on public.claim_drafts to authenticated;
grant select, insert on public.draft_reviews to authenticated;
grant update (decision, note) on public.draft_reviews to authenticated;

-- Copies a draft into claims and sources. Internal: only publish_draft and auto_publish_ai_draft call it.
create function public._copy_draft_to_claims(p_d public.claim_drafts, p_checked_by text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  c jsonb;
  src jsonb;
  i int := 0;
begin
  c := p_d.content;
  if jsonb_typeof(c->'sources') is distinct from 'array' or jsonb_array_length(c->'sources') = 0 then
    raise exception 'A claim needs at least one source';
  end if;
  if coalesce(c->>'claim', '') = '' or coalesce(c->>'explanation', '') = '' or coalesce(c->>'short', '') = ''
     or coalesce(c->>'limitations', '') = '' or coalesce(c->>'would_change', '') = '' then
    raise exception 'Fill in the claim, short answer, explanation, limitations and what would change it';
  end if;

  insert into public.claims as t (id, claim, aliases, verdict, short, explanation, limitations,
      would_change, caution, reviewed_on, status, ai_assisted, checked_by, revision, published_at)
  values (p_d.claim_id, c->>'claim',
      coalesce(array(select jsonb_array_elements_text(coalesce(c->'aliases', '[]'::jsonb))), '{}'),
      (c->>'verdict')::public.evidence_rating, c->>'short', c->>'explanation', c->>'limitations',
      c->>'would_change', nullif(c->>'caution', ''), current_date, 'published', p_d.origin = 'ai', p_checked_by, 1, now())
  on conflict (id) do update set
      claim = excluded.claim, aliases = excluded.aliases, verdict = excluded.verdict,
      short = excluded.short, explanation = excluded.explanation, limitations = excluded.limitations,
      would_change = excluded.would_change, caution = excluded.caution, reviewed_on = current_date,
      status = 'published', ai_assisted = t.ai_assisted or excluded.ai_assisted,
      checked_by = excluded.checked_by,
      revision = t.revision + 1, published_at = now();

  delete from public.sources where claim_id = p_d.claim_id;
  for src in select * from jsonb_array_elements(c->'sources') loop
    insert into public.sources (claim_id, position, title, publisher, year, url, pmid, study_type)
    values (p_d.claim_id, i, src->>'title', nullif(src->>'publisher', ''), (src->>'year')::int,
            src->>'url', nullif(src->>'pmid', ''), nullif(src->>'study_type', ''));
    i := i + 1;
  end loop;

  update public.claim_drafts set status = 'published' where id = p_d.id;
  return p_d.claim_id;
end $$;
revoke execute on function public._copy_draft_to_claims(public.claim_drafts, text) from public, anon, authenticated;

-- Publish: works only after enough different team members approve.
create function public.publish_draft(p_draft uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  d public.claim_drafts;
  approvals int;
  needed int;
begin
  if not public.is_team() then raise exception 'Only the team can publish'; end if;
  select * into d from public.claim_drafts where id = p_draft for update;
  if not found then raise exception 'Draft not found'; end if;
  if d.status = 'published' then raise exception 'Already published'; end if;

  select required_approvals into needed from public.review_settings;
  select count(distinct reviewer_id) into approvals
    from public.draft_reviews where draft_id = p_draft and decision = 'approve';
  if approvals < coalesce(needed, 1) then
    raise exception 'Needs approval from % team member(s) (has %)', coalesce(needed, 1), approvals;
  end if;
  if exists (select 1 from public.draft_reviews where draft_id = p_draft and decision = 'request_changes') then
    raise exception 'Someone asked for changes';
  end if;

  return public._copy_draft_to_claims(d, 'team');
end $$;
revoke execute on function public.publish_draft(uuid) from public, anon;
grant execute on function public.publish_draft(uuid) to authenticated;



-- "Request a claim": signed-in people can send one. Only the team can read them.
create table public.claim_requests (
  id         bigint generated always as identity primary key,
  user_id    uuid default auth.uid() references auth.users(id) on delete set null,
  claim_text text not null check (char_length(claim_text) between 5 and 200),
  status     text not null default 'new' check (status in ('new', 'planned', 'done', 'declined')),
  created_at timestamptz not null default now()
);

-- "Report": on every claim and every AI draft. Works signed in or not.
create table public.content_reports (
  id          bigint generated always as identity primary key,
  user_id     uuid default auth.uid() references auth.users(id) on delete set null,
  claim_id    text check (char_length(claim_id) <= 80),
  ai_draft_id uuid,
  reason      text not null check (reason in ('wrong', 'outdated', 'harmful', 'broken_link', 'other')),
  details     text check (char_length(details) <= 1000),
  status      text not null default 'new' check (status in ('new', 'fixed', 'no_change')),
  created_at  timestamptz not null default now(),
  check (claim_id is not null or ai_draft_id is not null)
);

alter table public.claim_requests enable row level security;
alter table public.content_reports enable row level security;
create policy "Signed-in people send requests" on public.claim_requests
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Team reads requests" on public.claim_requests
  for select to authenticated using ((select public.is_team()));
create policy "Team updates requests" on public.claim_requests
  for update to authenticated using ((select public.is_team()));
create policy "Anyone can report" on public.content_reports
  for insert to anon, authenticated
  with check (user_id is null or user_id = (select auth.uid()));
create policy "Team reads reports" on public.content_reports
  for select to authenticated using ((select public.is_team()));
create policy "Team updates reports" on public.content_reports
  for update to authenticated using ((select public.is_team()));

revoke all on public.claim_requests, public.content_reports from anon, authenticated;
grant insert (claim_text) on public.claim_requests to authenticated;
grant select on public.claim_requests to authenticated;
grant update (status) on public.claim_requests to authenticated;
grant insert (claim_id, ai_draft_id, reason, details) on public.content_reports to anon, authenticated;
grant select on public.content_reports to authenticated;
grant update (status) on public.content_reports to authenticated;
