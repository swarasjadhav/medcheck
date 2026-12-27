-- 0012: a second pair of eyes on hand-written drafts, and limits on reports and requests.
-- Run after 0011_stop_auto_publish.sql.

-- 1. Nobody approves a claim they wrote. Volunteers' drafts: always, as before. Drafts written or
--    started by a team member: as soon as the team has a second account (with only one account,
--    this would stop the team from publishing anything). Drafts the server saved from the AI are
--    exempt, because the person who pressed "Draft" didn't write them. ai_category tells them
--    apart: only the server can set it.
create or replace function public.no_self_approval() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.decision = 'approve' and exists (
    select 1 from public.claim_drafts d
    where d.id = new.draft_id and d.created_by = new.reviewer_id
      and (d.origin = 'volunteer'
           or (not (d.origin = 'ai' and d.ai_category is not null)
               and (select count(*) from public.team_members) > 1))
  ) then
    raise exception 'You can''t approve a claim you wrote. Ask another team member.';
  end if;
  return new;
end $$;

-- 2. Reports: limits that don't need to store anyone's IP address.
create index if not exists content_reports_claim_open on public.content_reports (claim_id) where status = 'new';
create index if not exists content_reports_created on public.content_reports (created_at);

create function public.limit_reports() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.user_id is not null then
    if exists (select 1 from public.content_reports r where r.user_id = new.user_id and r.status = 'new'
               and r.claim_id is not distinct from new.claim_id and r.ai_draft_id is not distinct from new.ai_draft_id) then
      raise exception 'You already reported this. Our team will look at it.' using errcode = 'P0429';
    end if;
    if (select count(*) from public.content_reports r where r.user_id = new.user_id
        and r.created_at > now() - interval '1 day') >= 20 then
      raise exception 'That''s a lot of reports for one day. Please email us instead.' using errcode = 'P0429';
    end if;
  else
    if (select count(*) from public.content_reports r where r.user_id is null and r.status = 'new'
        and r.claim_id is not distinct from new.claim_id and r.ai_draft_id is not distinct from new.ai_draft_id) >= 10 then
      raise exception 'Other people already reported this. Our team will look at it.' using errcode = 'P0429';
    end if;
    if (select count(*) from public.content_reports r where r.user_id is null
        and r.created_at > now() - interval '1 hour') >= 60 then
      raise exception 'We''re getting a lot of reports right now. Please try again later or email us.' using errcode = 'P0429';
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.limit_reports() from public, anon, authenticated, service_role;
create trigger reports_limit before insert on public.content_reports
  for each row execute function public.limit_reports();

-- 3. An AI-checked claim is paused when more than one person reports it. Signed-out reports count
--    as one person together, because nothing shows whether they came from different people.
create or replace function public.pause_on_reports() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.claim_id is not null and (
    select count(distinct r.user_id) + (count(*) filter (where r.user_id is null) > 0)::int
    from public.content_reports r
    where r.claim_id = new.claim_id and r.status = 'new') >= 2 then
    update public.claims set status = 'paused'
    where id = new.claim_id and checked_by = 'ai_checker' and status = 'published';
  end if;
  return new;
end $$;

-- 4. Requests sent from the app: 10 a day per person. The server's own inserts (searches that need
--    the team) have their own daily limits, so they're not counted here.
create index if not exists claim_requests_user on public.claim_requests (user_id, created_at);

create function public.limit_requests() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and (
    select count(*) from public.claim_requests r
    where r.user_id = auth.uid() and r.created_at > now() - interval '1 day') >= 10 then
    raise exception 'You''ve sent 10 requests today. Please try again tomorrow.' using errcode = 'P0429';
  end if;
  return new;
end $$;
revoke execute on function public.limit_requests() from public, anon, authenticated, service_role;
create trigger requests_limit before insert on public.claim_requests
  for each row execute function public.limit_requests();
