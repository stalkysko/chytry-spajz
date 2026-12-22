-- Share reference images only with authenticated household members; writes remain owner-only.
create policy "household reads reference media" on public.pantry_media
for select to authenticated
using (exists (select 1 from public.household_members m where m.user_id = (select auth.uid())));
