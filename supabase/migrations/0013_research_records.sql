-- 0013: the research engine's records and the nightly monitor.
-- Run after 0008 (and 0010 to 0012 where they are used). Paste into Supabase > SQL Editor > Run.
-- Adds five tables and one trigger. It changes no existing table and no existing row.
-- To undo: drop trigger claims_history on public.claims; drop function public.log_claim_change();
--          drop table public.claim_history, public.research_alerts, public.claim_watch, public.research_records, public.ai_work;

-- 1. The evidence record for a searched claim: which databases answered, what was found, what was left
--    out and why. No abstracts (they can be copyrighted) and nothing about who searched.
create table public.research_records (
  normalized_claim text primary key check (char_length(normalized_claim) between 1 and 300),
  claim_text       text not null check (char_length(claim_text) <= 300),
  evidence         jsonb not null,
  searched_at      timestamptz not null default now()
);
create index research_records_searched on public.research_records (searched_at);

-- 2. When each published claim was last checked for new research, and when it's due again.
create table public.claim_watch (
  claim_id        text primary key references public.claims(id) on delete cascade,
  last_checked_at timestamptz,
  -- The search covered records added up to this day. Moves on only when a check finished.
  covered_until   date,
  next_check_on   date not null default current_date,
  last_complete   boolean
);
create index claim_watch_due on public.claim_watch (next_check_on);

-- 3. What the monitor found, for the team: new studies, retractions, corrections and warnings.
create table public.research_alerts (
  id         bigint generated always as identity primary key,
  claim_id   text not null references public.claims(id) on delete cascade,
  kind       text not null check (kind in ('new_study', 'retracted', 'corrected', 'concern', 'updated')),
  pmid       text not null check (pmid ~ '^[0-9]{1,9}$'),
  title      text not null check (char_length(title) <= 600),
  detail     text check (char_length(detail) <= 600),
  -- Could change the rating: a retraction, a warning, or a new review, guideline or trial.
  material   boolean not null default false,
  status     text not null default 'new' check (status in ('new', 'redrafted', 'done', 'dismissed')),
  created_at timestamptz not null default now(),
  -- The same news about the same paper is reported once, ever.
  unique (claim_id, kind, pmid)
);
create index research_alerts_open on public.research_alerts (created_at desc) where status in ('new', 'redrafted');

-- 4. What changed on a claim and when. Rows are only ever added.
create table public.claim_history (
  id          bigint generated always as identity primary key,
  claim_id    text not null references public.claims(id) on delete cascade,
  kind        text not null check (kind in ('published', 'updated', 'status', 'notice')),
  old_verdict public.evidence_rating,
  new_verdict public.evidence_rating,
  note        text check (char_length(note) <= 600),
  created_at  timestamptz not null default now()
);
create index claim_history_claim on public.claim_history (claim_id, created_at desc);

create function public.log_claim_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.claim_history (claim_id, kind, new_verdict, note)
    values (new.id, 'published', new.verdict, 'Added to MedCheck');
  elsif new.revision is distinct from old.revision then
    insert into public.claim_history (claim_id, kind, old_verdict, new_verdict, note)
    values (new.id, 'updated', old.verdict, new.verdict,
      case when new.verdict is distinct from old.verdict then 'The rating changed after new review' else 'Reviewed again. The rating stayed the same' end);
  elsif new.status is distinct from old.status then
    insert into public.claim_history (claim_id, kind, old_verdict, new_verdict, note)
    values (new.id, 'status', old.verdict, new.verdict, 'Now ' || new.status);
  end if;
  return null;
end $$;
revoke execute on function public.log_claim_change() from public, anon, authenticated;
create trigger claims_history after insert or update on public.claims
  for each row execute function public.log_claim_change();

-- 5. Answers being worked on right now, so two people asking the same thing at once pay for one answer.
--    A row lives for a minute or two and is deleted when the work ends.
create table public.ai_work (
  key        text primary key check (char_length(key) between 1 and 400),
  started_at timestamptz not null default now()
);

-- 6. Who can do what. Only the server writes records, the watch list and alerts. The team reads them
--    and can close an alert. Everyone can read the history of a claim they can already see.
alter table public.research_records enable row level security;
alter table public.claim_watch enable row level security;
alter table public.research_alerts enable row level security;
alter table public.claim_history enable row level security;
alter table public.ai_work enable row level security;  -- no policy: only the server

create policy "Team reads research records" on public.research_records
  for select to authenticated using ((select public.is_team()));
create policy "Team reads the watch list" on public.claim_watch
  for select to authenticated using ((select public.is_team()));
create policy "Team reads alerts" on public.research_alerts
  for select to authenticated using ((select public.is_team()));
create policy "Team closes alerts" on public.research_alerts
  for update to authenticated using ((select public.is_team())) with check ((select public.is_team()));
create policy "Anyone can read the history of published claims" on public.claim_history
  for select to anon, authenticated
  using (exists (select 1 from public.claims c where c.id = claim_id and c.status = 'published'));

revoke all on public.research_records, public.claim_watch, public.research_alerts, public.claim_history, public.ai_work from anon, authenticated;
grant select on public.research_records, public.claim_watch, public.research_alerts to authenticated;
grant update (status) on public.research_alerts to authenticated;
grant select on public.claim_history to anon, authenticated;
grant select, insert, update, delete on public.research_records, public.claim_watch, public.research_alerts, public.ai_work to service_role;
grant select, insert on public.claim_history to service_role;
