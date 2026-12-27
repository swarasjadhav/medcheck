-- 0009: what each source found, a public list of corrections, and a new report reason.
-- Run after 0008_lock_trigger_functions.sql. Paste into Supabase → SQL Editor → Run. Safe to run again.
--
-- 1. sources.finding: what a source found compared with the claim as written
--    ('supports', 'against' or 'mixed'). Empty until a person or the AI drafter's checked study
--    notes set it, so the app never shows a source as agreeing or disagreeing on a guess.
-- 2. claim_corrections: every change to a claim's rating or facts, shown on the claim page.
--    Rating changes are logged automatically by a trigger, so none can slip through unlisted.
--    The team adds a note when fixing a report. Nobody can edit or delete a correction from the app.
-- 3. Reports can say "I know a study or source that says something different".

-- 1 ------------------------------------------------------------------------------------------
alter table public.sources add column if not exists finding text
  check (finding in ('supports', 'against', 'mixed'));

-- The same copy step as 0003, now also copying each source's finding from the draft.
create or replace function public._copy_draft_to_claims(p_d public.claim_drafts, p_checked_by text) returns text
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
    insert into public.sources (claim_id, position, title, publisher, year, url, pmid, study_type, finding)
    values (p_d.claim_id, i, src->>'title', nullif(src->>'publisher', ''), (src->>'year')::int,
            src->>'url', nullif(src->>'pmid', ''), nullif(src->>'study_type', ''),
            case when src->>'finding' in ('supports', 'against', 'mixed') then src->>'finding' end);
    i := i + 1;
  end loop;

  update public.claim_drafts set status = 'published' where id = p_d.id;
  return p_d.claim_id;
end $$;
revoke execute on function public._copy_draft_to_claims(public.claim_drafts, text) from public, anon, authenticated;

-- 2 ------------------------------------------------------------------------------------------
create table if not exists public.claim_corrections (
  id           bigint generated always as identity primary key,
  claim_id     text not null references public.claims(id) on delete cascade,
  changed_on   date not null default current_date,
  old_verdict  public.evidence_rating,
  new_verdict  public.evidence_rating,
  note         text check (char_length(note) between 5 and 500),
  report_id    bigint references public.content_reports(id) on delete set null,
  created_by   uuid default auth.uid() references auth.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  check (note is not null or old_verdict is distinct from new_verdict)
);
create index if not exists claim_corrections_claim_idx on public.claim_corrections (claim_id, changed_on desc);

alter table public.claim_corrections enable row level security;

drop policy if exists "Anyone reads corrections of published claims" on public.claim_corrections;
create policy "Anyone reads corrections of published claims" on public.claim_corrections
  for select to anon, authenticated
  using (exists (select 1 from public.claims c where c.id = claim_id and c.status = 'published'));
drop policy if exists "Team reads every correction" on public.claim_corrections;
create policy "Team reads every correction" on public.claim_corrections
  for select to authenticated using ((select public.is_team()));
drop policy if exists "Team adds corrections" on public.claim_corrections;
create policy "Team adds corrections" on public.claim_corrections
  for insert to authenticated
  with check ((select public.is_team()) and (created_by is null or created_by = (select auth.uid())));

revoke all on public.claim_corrections from anon, authenticated;
grant select on public.claim_corrections to anon, authenticated;
-- The team writes only a note (and which report it fixes). Ratings and dates come from the trigger.
grant insert (claim_id, note, report_id) on public.claim_corrections to authenticated;

-- Every rating change is listed, whichever way it happened (a new draft, a script, the SQL editor).
create or replace function public.log_rating_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.verdict is distinct from old.verdict then
    insert into public.claim_corrections (claim_id, old_verdict, new_verdict, created_by)
    values (new.id, old.verdict, new.verdict, null);
  end if;
  return new;
end $$;
revoke execute on function public.log_rating_change() from public, anon, authenticated;
drop trigger if exists claims_log_rating_change on public.claims;
create trigger claims_log_rating_change after update of verdict on public.claims
  for each row execute function public.log_rating_change();

-- The vitamin C change the team made on Dec 13, 2026 (before this list existed).
insert into public.claim_corrections (claim_id, changed_on, old_verdict, new_verdict, note, created_by)
select 'vitamin-c-colds', date '2026-12-13', 'limited', 'contradicts',
       'Large reviews of trials find regular vitamin C doesn''t meaningfully prevent colds for most people.', null
where exists (select 1 from public.claims where id = 'vitamin-c-colds' and verdict = 'contradicts')
  and not exists (select 1 from public.claim_corrections where claim_id = 'vitamin-c-colds');

-- 3 ------------------------------------------------------------------------------------------
alter table public.content_reports drop constraint if exists content_reports_reason_check;
alter table public.content_reports add constraint content_reports_reason_check
  check (reason in ('wrong', 'outdated', 'missing_study', 'harmful', 'broken_link', 'other'));
