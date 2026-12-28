-- 0010: let the nightly job publish claims that pass the AI double-check (decided Dec 14, replacing
-- the Dec 13 rule that a person approves every AI rating, for the nightly job only).
-- auto_publish_ai_draft (0006) still refuses unless review_settings.ai_auto_publish is on with a
-- passed accuracy test, the draft is a general health claim, the AI check passed, nobody asked for
-- changes, and it wouldn't overwrite a claim a person reviewed. The job only calls it when
-- AI_CRON_AUTO_PUBLISH=true in Vercel. To stop it at once, revoke this grant again.
grant execute on function public.auto_publish_ai_draft(uuid) to service_role;
