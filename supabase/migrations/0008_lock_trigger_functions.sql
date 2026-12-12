-- 0008: trigger functions can't be called directly through the API.
-- Supabase's security advisor flags functions that anon or signed-in users can execute.
-- These four only run as triggers, and triggers still fire after this change.
-- Run after 0007_answers_and_volunteers.sql. Safe to run again.
revoke execute on function public.reset_reviews() from public, anon, authenticated;
revoke execute on function public.pause_on_reports() from public, anon, authenticated;
revoke execute on function public.guard_volunteer_status() from public, anon, authenticated;
revoke execute on function public.no_self_approval() from public, anon, authenticated;
