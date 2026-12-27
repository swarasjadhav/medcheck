-- 0011: nothing is published without a person. Undoes 0010.
-- Applied to the live database on Dec 27, 2026.
revoke execute on function public.auto_publish_ai_draft(uuid) from public, anon, authenticated, service_role;
