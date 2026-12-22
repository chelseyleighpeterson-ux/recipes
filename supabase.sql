-- Run this once in Supabase: SQL Editor > New query > paste > Run.

create table if not exists public.recipes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  data jsonb not null,
  created_at bigint not null default (extract(epoch from now()) * 1000)::bigint
);
create index if not exists recipes_user_idx on public.recipes (user_id, created_at desc);

alter table public.recipes enable row level security;

drop policy if exists "own recipes select" on public.recipes;
drop policy if exists "own recipes insert" on public.recipes;
drop policy if exists "own recipes update" on public.recipes;
drop policy if exists "own recipes delete" on public.recipes;
create policy "own recipes select" on public.recipes for select to authenticated using (user_id = auth.uid());
create policy "own recipes insert" on public.recipes for insert to authenticated with check (user_id = auth.uid());
create policy "own recipes update" on public.recipes for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own recipes delete" on public.recipes for delete to authenticated using (user_id = auth.uid());

-- Photo storage. Files are named with a long random id inside your own folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recipe-photos', 'recipe-photos', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

drop policy if exists "own photos insert" on storage.objects;
drop policy if exists "own photos delete" on storage.objects;
create policy "own photos insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'recipe-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own photos delete" on storage.objects for delete to authenticated
  using (bucket_id = 'recipe-photos' and (storage.foldername(name))[1] = auth.uid()::text);
