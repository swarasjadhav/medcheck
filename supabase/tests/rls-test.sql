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
-- 11. AI answers switch: on only when publishing without a person is on (set in section 8)
set role anon;
select pg_temp.check(public.ai_answers_enabled(), 'AI answers on when AI publishing is on and tested');
reset role;
update public.review_settings set ai_auto_publish = false;
set role anon;
select pg_temp.check(not public.ai_answers_enabled(), 'AI answers off when AI publishing is off');
select pg_temp.expect_error($q$update public.review_settings set ai_auto_publish = true$q$, 'public turns AI answers on');
reset role;

-- 12. Volunteers
insert into auth.users values ('00000000-0000-0000-0000-00000000000d', 'volunteer@test');
\set voldraft '{"claim":"Cold showers boost immunity","verdict":"unclear","short":"s","explanation":"e","limitations":"l","would_change":"w","sources":[{"title":"T","url":"https://pubmed.ncbi.nlm.nih.gov/9/","pmid":"9"}]}'
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.expect_error($q$insert into public.claim_drafts (claim_id, content, origin, status) values ('cold-showers', '{}', 'volunteer', 'in_review')$q$, 'not-yet-volunteer submits a draft');
select pg_temp.expect_error($q$insert into public.volunteers (display_name, school, status) values ('Dee', 'Central High', 'active')$q$, 'person makes themselves an active volunteer');
insert into public.volunteers (display_name, school) values ('Dee', 'Central High');
select pg_temp.expect_error($q$update public.volunteers set status = 'active'$q$, 'volunteer makes themselves active');
reset role;
select pg_temp.check((select status from public.volunteers where user_id = '00000000-0000-0000-0000-00000000000d') = 'pending', 'volunteer cannot approve themselves');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.check((select count(*) from public.volunteers) = 0, 'stranger cannot see volunteers');
select pg_temp.expect_error($q$select * from public.volunteer_hours()$q$, 'stranger reads the hours log');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update public.volunteers set status = 'active' where user_id = '00000000-0000-0000-0000-00000000000d';
reset role;
select pg_temp.check((select status = 'active' and approved_at is not null from public.volunteers where user_id = '00000000-0000-0000-0000-00000000000d'), 'team makes a volunteer active');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.expect_error($q$insert into public.claim_drafts (claim_id, content, origin, status) values ('cold-showers', '{}', 'team', 'in_review')$q$, 'volunteer submits as the team');
select pg_temp.expect_error($q$insert into public.claim_drafts (claim_id, content, origin, status) values ('cold-showers', '{}', 'volunteer', 'published')$q$, 'volunteer publishes directly');
select pg_temp.expect_error($q$insert into public.claim_drafts (claim_id, content, origin, status, check_passed) values ('cold-showers', '{}', 'volunteer', 'in_review', true)$q$, 'volunteer marks a draft as AI-checked');
insert into public.claim_drafts (id, claim_id, content, origin, status) values ('88888888-8888-8888-8888-888888888888', 'cold-showers', :'voldraft', 'volunteer', 'in_review');
select pg_temp.check((select count(*) from public.claim_drafts) = 1, 'volunteer sees only their own drafts');
update public.claim_drafts set content = '{}' where id = '88888888-8888-8888-8888-888888888888';
select pg_temp.expect_error($q$insert into public.draft_reviews (draft_id, decision) values ('88888888-8888-8888-8888-888888888888', 'approve')$q$, 'volunteer approves own draft');
select pg_temp.expect_error($q$select public.publish_draft('88888888-8888-8888-8888-888888888888')$q$, 'volunteer publishes own draft');
reset role;
select pg_temp.check((select content->>'claim' from public.claim_drafts where id = '88888888-8888-8888-8888-888888888888') = 'Cold showers boost immunity', 'volunteer cannot edit after submitting');
-- A volunteer who is also on the team still can't approve their own submission.
insert into public.team_members values ('00000000-0000-0000-0000-00000000000d', 'reviewer');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.expect_error($q$insert into public.draft_reviews (draft_id, decision) values ('88888888-8888-8888-8888-888888888888', 'approve')$q$, 'team member approves their own volunteer draft');
reset role;
delete from public.team_members where user_id = '00000000-0000-0000-0000-00000000000d';
update public.review_settings set required_approvals = 1;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.draft_reviews (draft_id, decision, note) values ('88888888-8888-8888-8888-888888888888', 'approve', 'Nice sources');
select pg_temp.check(public.publish_draft('88888888-8888-8888-8888-888888888888') = 'cold-showers', 'team publishes a volunteer draft after approving');
select pg_temp.check((select checked_by = 'team' and not ai_assisted from public.claims where id = 'cold-showers'), 'volunteer claim is marked checked by a person');
select pg_temp.check((select submitted = 1 and approved = 1 and hours = 0.5 and email = 'volunteer@test' from public.volunteer_hours() where display_name = 'Dee'), 'hours log counts 30 minutes per approved claim');
select pg_temp.check((select submitted = 0 from public.volunteer_hours(current_date + 1, null) where display_name = 'Dee'), 'hours log filters by date');
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.check((select note from public.draft_reviews where draft_id = '88888888-8888-8888-8888-888888888888') = 'Nice sources', 'volunteer reads the team''s note on their draft');
select pg_temp.check((select status from public.claim_drafts where id = '88888888-8888-8888-8888-888888888888') = 'published', 'volunteer sees their draft was published');
reset role;
\echo ALL RLS CHECKS PASSED

-- Research records and the monitor (0013)
insert into public.research_records (normalized_claim, claim_text, evidence) values ('a claim', 'A claim', '{}');
insert into public.claim_watch (claim_id) values ('pub-claim');
insert into public.research_alerts (claim_id, kind, pmid, title) values ('pub-claim', 'retracted', '1', 'T');
select pg_temp.expect_error($q$insert into public.research_alerts (claim_id, kind, pmid, title) values ('pub-claim', 'retracted', '1', 'T')$q$, 'the same alert twice');
select pg_temp.check((select count(*) from public.claim_history where claim_id = 'pub-claim' and kind = 'published') = 1, 'publishing a claim is written to its history');
update public.claims set verdict = 'strong', revision = revision + 1 where id = 'pub-claim';
select pg_temp.check((select count(*) from public.claim_history where claim_id = 'pub-claim' and old_verdict = 'limited' and new_verdict = 'strong') = 1, 'a changed rating is written to its history');
set role anon;
select pg_temp.check((select count(*) from public.claim_history where claim_id = 'pub-claim') = 2, 'anon reads the history of a published claim');
select pg_temp.check((select count(*) from public.claim_history where claim_id = 'old-claim') = 0, 'anon cannot read the history of a retired claim');
select pg_temp.expect_error($q$select * from public.research_records$q$, 'anon read research records');
select pg_temp.expect_error($q$select * from public.research_alerts$q$, 'anon read alerts');
select pg_temp.expect_error($q$select * from public.claim_watch$q$, 'anon read watch list');
select pg_temp.expect_error($q$select * from public.ai_work$q$, 'anon read work in progress');
select pg_temp.expect_error($q$insert into public.claim_history (claim_id, kind) values ('pub-claim', 'updated')$q$, 'anon write history');
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.check((select count(*) from public.research_alerts) = 0, 'stranger sees no alerts');
select pg_temp.check((select count(*) from public.research_records) = 0, 'stranger sees no research records');
update public.research_alerts set status = 'done';
select pg_temp.expect_error($q$insert into public.research_alerts (claim_id, kind, pmid, title) values ('pub-claim', 'new_study', '2', 'T')$q$, 'stranger add alert');
select pg_temp.expect_error($q$insert into public.ai_work (key) values ('x')$q$, 'signed-in person blocks an answer');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.check((select status from public.research_alerts where pmid = '1') = 'new', 'stranger could not close an alert');
update public.research_alerts set status = 'done' where pmid = '1';
select pg_temp.check((select status from public.research_alerts where pmid = '1') = 'done', 'team closes an alert');
select pg_temp.expect_error($q$update public.research_alerts set title = 'x'$q$, 'team rewrite an alert');
select pg_temp.expect_error($q$select public.log_claim_change()$q$, 'app calls the history trigger');
reset role;

-- Review > Paused claims: the team puts a paused claim back through a draft and an approval, or rejects it
insert into public.claims (id, claim, verdict, short, explanation, limitations, would_change, status, ai_assisted, checked_by) values
  ('paused-one', 'A paused claim here', 'unclear', 's', 'e', 'l', 'w', 'paused', true, 'ai_checker'),
  ('paused-two', 'Another paused claim', 'unclear', 's', 'e', 'l', 'w', 'paused', true, 'ai_checker');
set role anon;
select pg_temp.check((select count(*) from public.claims where id like 'paused-%') = 0, 'anon cannot see paused claims');
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
update public.claims set status = 'published' where id = 'paused-one';
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.check((select count(*) from public.claims where id like 'paused-%' and status = 'paused') = 2, 'team sees paused claims, and a stranger could not change one');
insert into public.claim_drafts (id, claim_id, content, origin, status) values
  ('7a7a7a7a-7777-4777-8777-777777777777', 'paused-one',
   '{"claim":"A paused claim here","aliases":[],"verdict":"contradicts","short":"fixed","explanation":"e","limitations":"l","would_change":"w","caution":"","sources":[{"title":"T","url":"https://pubmed.ncbi.nlm.nih.gov/7/","pmid":"7","year":2020}]}', 'ai', 'in_review');
select pg_temp.expect_error($q$select public.publish_draft('7a7a7a7a-7777-4777-8777-777777777777')$q$, 'put a paused claim back with no approval');
insert into public.draft_reviews (draft_id, decision, note) values ('7a7a7a7a-7777-4777-8777-777777777777', 'approve', null);
select pg_temp.check(public.publish_draft('7a7a7a7a-7777-4777-8777-777777777777') = 'paused-one', 'an approved paused claim goes back');
select pg_temp.check((select status = 'published' and checked_by = 'team' and ai_assisted and verdict = 'contradicts' and short = 'fixed' from public.claims where id = 'paused-one'), 'it is marked as checked by the team, with the fix');
update public.claims set status = 'retired' where id = 'paused-two' and status = 'paused';
select pg_temp.check((select status from public.claims where id = 'paused-two') = 'retired', 'team rejects a paused claim');
reset role;

-- Review > Paused claims, "Approve all": only the team, and the claims stay marked as not checked by a person
insert into public.claims (id, claim, verdict, short, explanation, limitations, would_change, status, ai_assisted, checked_by) values
  ('bulk-one', 'First of many claims', 'unclear', 's', 'e', 'l', 'w', 'paused', true, 'ai_checker'),
  ('bulk-two', 'Second of many claims', 'unclear', 's', 'e', 'l', 'w', 'paused', true, 'ai_checker');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
update public.claims set status = 'published' where id in ('bulk-one', 'bulk-two') and status = 'paused' and checked_by = 'ai_checker';
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.check((select count(*) from public.claims where id like 'bulk-%' and status = 'paused') = 2, 'a stranger cannot approve many claims');
update public.claims set status = 'published' where id in ('bulk-one', 'bulk-two') and status = 'paused' and checked_by = 'ai_checker';
select pg_temp.check((select count(*) from public.claims where id like 'bulk-%' and status = 'published' and checked_by = 'ai_checker' and ai_assisted) = 2, 'the team approves many claims, still marked Summarized by AI');
select pg_temp.expect_error($q$update public.claims set checked_by = 'team' where id = 'bulk-one'$q$, 'team changes who checked a claim by hand');
update public.claims set status = 'paused' where id in ('bulk-one', 'bulk-two') and status = 'published' and checked_by = 'ai_checker';
select pg_temp.check((select count(*) from public.claims where id like 'bulk-%' and status = 'paused') = 2, 'undo takes them out again');
reset role;

-- "Add a claim" (api/submit-claim.ts): the server saves it as a draft with origin 'request'. Only the
-- team sees it, and it can't be published until the answer is written and approved.
insert into public.claim_drafts (id, claim_id, origin, status, created_by, content) values
  ('8b8b8b8b-8888-4888-8888-888888888888', 'added-by-a-user', 'request', 'in_review', '00000000-0000-0000-0000-00000000000c',
   '{"claim":"A claim someone added","aliases":[],"verdict":"strong","short":"","explanation":"","limitations":"","would_change":"","caution":null,"sources":[{"title":"T","url":"https://pubmed.ncbi.nlm.nih.gov/8/","pmid":"8","year":2020,"opened":true}],"submission":{"rating":"strong","note":"my note"}}');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.check((select count(*) from public.claim_drafts where claim_id = 'added-by-a-user') = 0, 'the sender cannot read or change the draft');
select pg_temp.expect_error($q$insert into public.claim_drafts (claim_id, origin, status, content) values ('sneaky-claim', 'request', 'in_review', '{}')$q$, 'skip the server and its checks');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.draft_reviews (draft_id, decision, note) values ('8b8b8b8b-8888-4888-8888-888888888888', 'approve', null);
select pg_temp.expect_error($q$select public.publish_draft('8b8b8b8b-8888-4888-8888-888888888888')$q$, 'publish an added claim with no answer written');
update public.claim_drafts set content = content || '{"verdict":"unclear","short":"s","explanation":"e","limitations":"l","would_change":"w"}' where claim_id = 'added-by-a-user';
select pg_temp.expect_error($q$select public.publish_draft('8b8b8b8b-8888-4888-8888-888888888888')$q$, 'publish after an edit with no new approval');
insert into public.draft_reviews (draft_id, decision, note) values ('8b8b8b8b-8888-4888-8888-888888888888', 'approve', null);
select pg_temp.check(public.publish_draft('8b8b8b8b-8888-4888-8888-888888888888') = 'added-by-a-user', 'the team publishes it');
reset role;
set role anon;
select pg_temp.check((select verdict = 'unclear' and checked_by = 'team' and not ai_assisted and position('my note' in c::text) = 0 from public.claims c where id = 'added-by-a-user'), 'everyone sees the team''s rating and answer, not the sender''s note');
reset role;
