-- 0005: Spanish translations. A translation shows in the app only after a fluent
-- Spanish speaker has checked it (human_checked = true). Run after 0002.
create table public.claim_translations (
  claim_id      text not null references public.claims(id) on delete cascade,
  lang          text not null check (lang in ('es')),
  claim         text not null,
  short         text not null,
  explanation   text not null,
  limitations   text not null,
  would_change  text not null,
  caution       text,
  checked_by    uuid references auth.users(id) on delete set null,
  checked_on    date,
  human_checked boolean not null default false,
  primary key (claim_id, lang)
);
alter table public.claim_translations enable row level security;
create policy "Anyone reads checked translations" on public.claim_translations
  for select to anon, authenticated using (human_checked);
create policy "Team reads and writes translations" on public.claim_translations
  for all to authenticated using ((select public.is_team())) with check ((select public.is_team()));
revoke all on public.claim_translations from anon, authenticated;
grant select on public.claim_translations to anon, authenticated;
grant insert, update, delete on public.claim_translations to authenticated;
