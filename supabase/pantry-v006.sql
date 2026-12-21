-- V006. Reference photos and calibration belong to the owner, separate from the household feed.
create table public.pantry_media (
  product_id text primary key check (length(product_id) between 1 and 150),
  version_id text not null check (length(version_id) between 1 and 150),
  media jsonb not null check (
    jsonb_typeof(media) = 'object' and media ?& array['refs','calibration']
    and jsonb_typeof(media->'refs') = 'array' and jsonb_array_length(media->'refs') <= 20
    and jsonb_typeof(media->'calibration') = 'object' and pg_column_size(media) < 5000000)
);
alter table public.pantry_media enable row level security;
revoke all on public.pantry_media from public, anon, authenticated;
grant select,insert,update,delete on public.pantry_media to authenticated;
create policy "owner media" on public.pantry_media for all to authenticated
using (exists (select 1 from public.household_members where user_id=(select auth.uid()) and role='owner'))
with check (exists (select 1 from public.household_members where user_id=(select auth.uid()) and role='owner'));

-- A failed revision check or missing photo rolls the entire transaction back.
create function public.pantry_commit_v6(expected bigint, inventory jsonb, changes jsonb)
returns setof public.pantry_state language plpgsql security invoker set search_path = ''
as $$
declare
  saved public.pantry_state;
begin
  if not exists (select 1 from public.household_members where user_id=(select auth.uid()) and role='owner')
    then raise insufficient_privilege; end if;
  update public.pantry_state set payload=inventory, revision=expected+1
    where id=1 and revision=expected returning * into saved;
  if not found then return; end if;
  insert into public.pantry_media(product_id,version_id,media)
    select c->>'id', c->>'version', c->'media' from jsonb_array_elements(changes) c
    on conflict (product_id) do update set version_id=excluded.version_id, media=excluded.media;
  if exists (
    select 1 from jsonb_array_elements(inventory->'products') p
    where p->>'mediaVersion' is not null and not exists
    (select 1 from public.pantry_media m where m.product_id=p->>'id' and m.version_id=p->>'mediaVersion')
  ) then raise exception 'Missing product media'; end if;
  delete from public.pantry_media m where not exists
    (select 1 from jsonb_array_elements(inventory->'products') p where p->>'id'=m.product_id);
  return next saved;
end;
$$;
revoke all on function public.pantry_commit_v6(bigint,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.pantry_commit_v6(bigint,jsonb,jsonb) to authenticated;
