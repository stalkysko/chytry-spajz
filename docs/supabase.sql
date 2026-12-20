-- Chytrý špajz V001: one private household, one owner, one or more read-only members.
-- Run in SQL Editor of a NEW Supabase project. Then assign real user UUIDs (see README).
begin;
create table if not exists public.household_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','viewer'))
);
create unique index if not exists pantry_single_owner on public.household_members ((role)) where role = 'owner';
create table if not exists public.pantry_state (
  id integer primary key check (id=1),
  revision bigint not null default 0 check (revision>=0),
  payload jsonb not null default '{"version":1,"products":[],"history":[],"shopping":[]}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint pantry_payload_shape check (jsonb_typeof(payload)='object' and payload ?& array['version','products','history','shopping'] and payload @> '{"version":1}'::jsonb and jsonb_typeof(payload->'products')='array' and jsonb_typeof(payload->'history')='array' and jsonb_typeof(payload->'shopping')='array' and pg_column_size(payload)<5000000)
);
insert into public.pantry_state (id) values (1) on conflict (id) do nothing;
alter table public.household_members enable row level security;
alter table public.pantry_state enable row level security;
revoke all on public.household_members,public.pantry_state from public,anon,authenticated;
grant select on public.household_members,public.pantry_state to authenticated;
grant update (payload,revision) on public.pantry_state to authenticated;
drop policy if exists "own membership" on public.household_members;
create policy "own membership" on public.household_members for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "household reads" on public.pantry_state;
create policy "household reads" on public.pantry_state for select to authenticated using (exists(select 1 from public.household_members where user_id=(select auth.uid())));
drop policy if exists "owner updates" on public.pantry_state;
create policy "owner updates" on public.pantry_state for update to authenticated using (exists(select 1 from public.household_members where user_id=(select auth.uid()) and role='owner')) with check (exists(select 1 from public.household_members where user_id=(select auth.uid()) and role='owner'));
create or replace function public.pantry_revision_guard() returns trigger language plpgsql set search_path='' as $$
begin
  if new.revision <> old.revision + 1 then raise exception 'Revision must advance by exactly one'; end if;
  new.updated_at := now(); return new;
end; $$;
drop trigger if exists pantry_revision_guard on public.pantry_state;
create trigger pantry_revision_guard before update on public.pantry_state for each row execute function public.pantry_revision_guard();
revoke execute on function public.pantry_revision_guard() from public,anon,authenticated;
commit;
-- AFTER creating two accounts in Authentication > Users, run separately with their actual UUIDs:
-- insert into public.household_members(user_id,role) values
-- ('<Martin UUID>'::uuid,'owner'), ('<Zuzka UUID>'::uuid,'viewer');
