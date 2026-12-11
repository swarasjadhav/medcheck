-- Checks the access rules. Every check raises an error if it fails.
\set ON_ERROR_STOP on
insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a', 'swara@test'),
  ('00000000-0000-0000-0000-00000000000b', 'revanth@test'),
  ('00000000-0000-0000-0000-00000000000c', 'stranger@test');
insert into public.team_members values
  ('00000000-0000-0000-0000-00000000000a', 'admin'),
  ('00000000-0000-0000-0000-00000000000b', 'reviewer');
insert into public.claims (id, claim, verdict, short, explanation, limitations, would_change, status)
values ('pub-claim', 'A published claim here', 'limited', 's', 'e', 'l', 'w', 'published'),
       ('old-claim', 'A retired claim here', 'unclear', 's', 'e', 'l', 'w', 'retired');
insert into public.sources (claim_id, position, title, url) values
  ('pub-claim', 0, 'T', 'https://pubmed.ncbi.nlm.nih.gov/1/'),
  ('old-claim', 0, 'T', 'https://pubmed.ncbi.nlm.nih.gov/2/');

create function pg_temp.expect_error(sql text, label text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then raise notice 'ok (blocked): %', label; return; end;
  raise exception 'FAILED: % should have been blocked', label;
end $$;
create function pg_temp.check(ok boolean, label text) returns void language plpgsql as $$
begin if not ok then raise exception 'FAILED: %', label; end if; raise notice 'ok: %', label; end $$;
grant execute on function pg_temp.expect_error(text, text), pg_temp.check(boolean, text) to anon, authenticated;

-- 1. Signed out
set role anon;
select pg_temp.check((select count(*) from public.claims) = 1, 'anon sees only published claims');
select pg_temp.check((select count(*) from public.sources) = 1, 'anon sees only sources of published claims');
select pg_temp.expect_error($q$insert into public.claims (id, claim, verdict, short, explanation, limitations, would_change) values ('x-y','hacked claim','strong','s','e','l','w')$q$, 'anon insert claim');
select pg_temp.expect_error($q$update public.claims set verdict = 'strong'$q$, 'anon update claim');
select pg_temp.expect_error($q$delete from public.claims$q$, 'anon delete claim');
insert into public.content_reports (claim_id, reason) values ('pub-claim', 'wrong');
select pg_temp.check(true, 'anon can report');
select pg_temp.expect_error($q$select * from public.content_reports$q$, 'anon read reports');
select pg_temp.expect_error($q$insert into public.claim_requests (claim_text) values ('does coffee stunt growth')$q$, 'anon request claim');
reset role;

-- 2. Signed in, not on the team
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
insert into public.claim_requests (claim_text) values ('does coffee stunt growth');
select pg_temp.check(true, 'stranger can request a claim');
select pg_temp.check((select count(*) from public.claim_requests) = 0, 'stranger cannot read requests');
select pg_temp.check((select count(*) from public.content_reports) = 0, 'stranger cannot read reports');
select pg_temp.expect_error($q$insert into public.claim_drafts (claim_id, content, origin) values ('a-b','{}','team')$q$, 'stranger make draft');
select pg_temp.expect_error($q$select public.publish_draft(gen_random_uuid())$q$, 'stranger publish');
select pg_temp.expect_error($q$select public.take_ai_quota(auth.uid(), 5, 2)$q$, 'app calls quota function');
select pg_temp.expect_error($q$insert into public.ai_drafts (claim_text, normalized_claim, result) values ('a','a','{}')$q$, 'app writes ai_drafts');
reset role;

-- 3. Team member A makes a draft and approves it
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.check((select count(*) from public.claim_requests) = 1, 'team reads requests');
select pg_temp.check((select count(*) from public.content_reports) = 1, 'team reads reports');
insert into public.claim_drafts (id, claim_id, content, origin, status) values
  ('11111111-1111-1111-1111-111111111111', 'coffee-growth',
   '{"claim":"Coffee stunts your growth","verdict":"contradicts","short":"No good evidence it does.","explanation":"Studies have not found this.","limitations":"Few studies in teens.","would_change":"Large studies in teens.","aliases":["coffee and height"],"sources":[{"title":"A study","url":"https://pubmed.ncbi.nlm.nih.gov/123/","pmid":"123","year":2020}]}',
   'ai', 'in_review');
select pg_temp.expect_error($q$update public.claim_drafts set status = 'published'$q$, 'mark published by hand');
select pg_temp.expect_error($q$select public.publish_draft('11111111-1111-1111-1111-111111111111')$q$, 'publish with 0 approvals');
insert into public.draft_reviews (draft_id, decision) values ('11111111-1111-1111-1111-111111111111', 'approve');
update public.claim_drafts set content = jsonb_set(content, '{short}', '"Edited."') where id = '11111111-1111-1111-1111-111111111111';
select pg_temp.check((select count(*) from public.draft_reviews) = 0, 'editing clears approvals');
insert into public.draft_reviews (draft_id, decision) values ('11111111-1111-1111-1111-111111111111', 'approve');
reset role;

-- 4. Two approvals required: one is not enough
update public.review_settings set required_approvals = 2;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.expect_error($q$select public.publish_draft('11111111-1111-1111-1111-111111111111')$q$, 'publish with 1 of 2 approvals');
select pg_temp.expect_error($q$insert into public.draft_reviews (draft_id, reviewer_id, decision) values ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-00000000000b', 'approve')$q$, 'approve on someone else''s behalf');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.draft_reviews (draft_id, decision) values ('11111111-1111-1111-1111-111111111111', 'approve');
select pg_temp.check(public.publish_draft('11111111-1111-1111-1111-111111111111') = 'coffee-growth', 'publish with 2 approvals');
reset role;
select pg_temp.check((select ai_assisted from public.claims where id = 'coffee-growth'), 'AI-origin claim is marked ai_assisted');
select pg_temp.check((select count(*) from public.sources where claim_id = 'coffee-growth') = 1, 'sources copied');

-- 5. Default of 1 approval works
update public.review_settings set required_approvals = 1;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.claim_drafts (id, claim_id, content, origin, status) values
  ('22222222-2222-2222-2222-222222222222', 'no-sources',
   '{"claim":"Claim with no sources","verdict":"limited","short":"s","explanation":"e","limitations":"l","would_change":"w","sources":[]}', 'team', 'in_review');
insert into public.draft_reviews (draft_id, decision) values ('22222222-2222-2222-2222-222222222222', 'approve');
select pg_temp.expect_error($q$select public.publish_draft('22222222-2222-2222-2222-222222222222')$q$, 'publish with no sources');
insert into public.claim_drafts (id, claim_id, content, origin, status) values
  ('33333333-3333-3333-3333-333333333333', 'one-approval',
   '{"claim":"Claim with one approval","verdict":"limited","short":"s","explanation":"e","limitations":"l","would_change":"w","sources":[{"title":"T","url":"https://pubmed.ncbi.nlm.nih.gov/9/","pmid":"9"}]}', 'team', 'in_review');
insert into public.draft_reviews (draft_id, decision) values ('33333333-3333-3333-3333-333333333333', 'approve');
select pg_temp.check(public.publish_draft('33333333-3333-3333-3333-333333333333') = 'one-approval', 'publish with 1 approval when setting is 1');
reset role;

-- 6. AI limits (as the server)
set role service_role;
select pg_temp.check(public.take_ai_quota('00000000-0000-0000-0000-00000000000c', 2, 1), 'preview 1 allowed');
select pg_temp.check(public.take_ai_quota('00000000-0000-0000-0000-00000000000c', 2, 1), 'preview 2 allowed');
select pg_temp.check(not public.take_ai_quota('00000000-0000-0000-0000-00000000000c', 2, 1), 'preview 3 refused at limit 2');
select public.add_ai_spend(1.5);
select pg_temp.check(not public.take_ai_quota(null, 2, 1), 'nothing runs once the budget is spent');
reset role;

-- 7. Translations
insert into public.claim_translations (claim_id, lang, claim, short, explanation, limitations, would_change, human_checked)
values ('pub-claim', 'es', 'c', 's', 'e', 'l', 'w', false);
set role anon;
select pg_temp.check((select count(*) from public.claim_translations) = 0, 'unchecked translation hidden');
reset role;

-- 8. AI double-check path (publishing with no person's approval)
\set aidraft '{"claim":"Walking after meals lowers blood sugar","verdict":"limited","short":"s","explanation":"e","limitations":"l","would_change":"w","sources":[{"title":"T","url":"https://pubmed.ncbi.nlm.nih.gov/7/","pmid":"7"}]}'
set role service_role;
insert into public.claim_drafts (id, claim_id, content, origin, status, ai_category, check_passed) values
  ('44444444-4444-4444-4444-444444444444', 'walking-after-meals', :'aidraft', 'ai', 'in_review', 'general_health_claim', true),
  ('55555555-5555-5555-5555-555555555555', 'some-medicine', :'aidraft', 'ai', 'in_review', 'treatment_or_medication_claim', true),
  ('66666666-6666-6666-6666-666666666666', 'pub-claim', :'aidraft', 'ai', 'in_review', 'general_health_claim', true),
  ('77777777-7777-7777-7777-777777777777', 'failed-check', :'aidraft', 'ai', 'in_review', 'general_health_claim', false);
select pg_temp.expect_error($q$select public.auto_publish_ai_draft('44444444-4444-4444-4444-444444444444')$q$, 'auto-publish while switched off (the default)');
update public.review_settings set ai_auto_publish = true;
select pg_temp.expect_error($q$select public.auto_publish_ai_draft('44444444-4444-4444-4444-444444444444')$q$, 'auto-publish with no accuracy test recorded');
update public.review_settings set accuracy_test_passed_on = current_date;
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.expect_error($q$select public.auto_publish_ai_draft('44444444-4444-4444-4444-444444444444')$q$, 'team member calls auto-publish directly');
select pg_temp.expect_error($q$insert into public.claim_drafts (claim_id, content, origin, status, check_passed) values ('x-y', '{}', 'ai', 'in_review', true)$q$, 'team marks a draft as checked by hand');
select pg_temp.expect_error($q$update public.claim_drafts set check_passed = true where id = '77777777-7777-7777-7777-777777777777'$q$, 'team flips check_passed by hand');
reset role;
set role service_role;
select pg_temp.expect_error($q$select public.auto_publish_ai_draft('55555555-5555-5555-5555-555555555555')$q$, 'auto-publish a medicine claim');
select pg_temp.expect_error($q$select public.auto_publish_ai_draft('66666666-6666-6666-6666-666666666666')$q$, 'auto-publish over a person-reviewed claim');
select pg_temp.expect_error($q$select public.auto_publish_ai_draft('77777777-7777-7777-7777-777777777777')$q$, 'auto-publish when the double-check failed');
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
update public.claim_drafts set content = jsonb_set(content, '{short}', '"edited"') where id = '44444444-4444-4444-4444-444444444444';
reset role;
select pg_temp.check(not (select check_passed from public.claim_drafts where id = '44444444-4444-4444-4444-444444444444'), 'editing clears the double-check');
update public.claim_drafts set content = :'aidraft' where id = '44444444-4444-4444-4444-444444444444';
-- (the server re-runs the double-check on the new text, then sets this)
update public.claim_drafts set check_passed = true where id = '44444444-4444-4444-4444-444444444444';
set role service_role;
select pg_temp.check(public.auto_publish_ai_draft('44444444-4444-4444-4444-444444444444') = 'walking-after-meals', 'auto-publish works when every condition holds');
reset role;
select pg_temp.check((select ai_assisted and checked_by = 'ai_checker' from public.claims where id = 'walking-after-meals'), 'auto-published claim is marked not checked by a person');
select pg_temp.check((select checked_by = 'team' from public.claims where id = 'one-approval'), 'approved claim is marked checked by a person');
set role anon;
select pg_temp.check((select count(*) from public.claims where id = 'walking-after-meals') = 1, 'public can see the labeled claim');
reset role;

-- 9. Safety valve: 2 reports pause an AI-checked claim, not a team claim
set role anon;
insert into public.content_reports (claim_id, reason) values ('walking-after-meals', 'wrong'), ('walking-after-meals', 'wrong');
insert into public.content_reports (claim_id, reason) values ('one-approval', 'wrong'), ('one-approval', 'wrong');
select pg_temp.check((select count(*) from public.claims where id = 'walking-after-meals') = 0, '2 reports pause an AI-checked claim');
select pg_temp.check((select count(*) from public.claims where id = 'one-approval') = 1, '2 reports do not pause a team claim');
select pg_temp.expect_error($q$select count(*) from public.ai_checks$q$, 'public reads the check log');
reset role;

-- 10. Team can see a paused claim and restore it; others can't change status
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
update public.claims set status = 'retired' where id = 'pub-claim';
reset role;
select pg_temp.check((select status from public.claims where id = 'pub-claim') = 'published', 'stranger cannot retire a claim');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.check((select status from public.claims where id = 'walking-after-meals') = 'paused', 'team sees the paused claim');
update public.claims set status = 'published' where id = 'walking-after-meals';
select pg_temp.expect_error($q$update public.claims set verdict = 'strong' where id = 'pub-claim'$q$, 'team edits a rating by hand instead of through a draft');
reset role;
select pg_temp.check((select status from public.claims where id = 'walking-after-meals') = 'published', 'team restores a paused claim after looking');
\echo ALL RLS CHECKS PASSED
