-- Viraltor 2.0: Profiles, Saved Library, Search History & Watch History with strict RLS
-- Applied to Supabase project iblorvycprdihceswyql

create table if not exists public.viraltor_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  avatar_url text,
  preferred_lang text not null default 'original',
  plan text not null default 'free' check (plan in ('free', 'pro')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.viraltor_saved (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id text not null,
  video_data jsonb not null,
  created_at timestamptz not null default now(),
  unique (user_id, video_id)
);

create table if not exists public.viraltor_search_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  query text not null,
  result_count integer,
  searched_at timestamptz not null default now(),
  unique (user_id, query)
);

create table if not exists public.viraltor_watch_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id text not null,
  video_data jsonb not null,
  dub_lang text,
  query text,
  watched_at timestamptz not null default now(),
  unique (user_id, video_id)
);

create index if not exists idx_viraltor_saved_user on public.viraltor_saved (user_id, created_at desc);
create index if not exists idx_viraltor_search_history_user on public.viraltor_search_history (user_id, searched_at desc);
create index if not exists idx_viraltor_watch_history_user on public.viraltor_watch_history (user_id, watched_at desc);

alter table public.viraltor_profiles enable row level security;
alter table public.viraltor_saved enable row level security;
alter table public.viraltor_search_history enable row level security;
alter table public.viraltor_watch_history enable row level security;

create policy "viraltor_profiles_select_own" on public.viraltor_profiles for select to authenticated using ((select auth.uid()) = id);
create policy "viraltor_profiles_insert_own" on public.viraltor_profiles for insert to authenticated with check ((select auth.uid()) = id and plan = 'free');
create policy "viraltor_profiles_update_own" on public.viraltor_profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id and plan = (select p.plan from public.viraltor_profiles p where p.id = (select auth.uid())));

create policy "viraltor_saved_select_own" on public.viraltor_saved for select to authenticated using ((select auth.uid()) = user_id);
create policy "viraltor_saved_insert_own" on public.viraltor_saved for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "viraltor_saved_update_own" on public.viraltor_saved for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "viraltor_saved_delete_own" on public.viraltor_saved for delete to authenticated using ((select auth.uid()) = user_id);

create policy "viraltor_search_history_select_own" on public.viraltor_search_history for select to authenticated using ((select auth.uid()) = user_id);
create policy "viraltor_search_history_insert_own" on public.viraltor_search_history for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "viraltor_search_history_update_own" on public.viraltor_search_history for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "viraltor_search_history_delete_own" on public.viraltor_search_history for delete to authenticated using ((select auth.uid()) = user_id);

create policy "viraltor_watch_history_select_own" on public.viraltor_watch_history for select to authenticated using ((select auth.uid()) = user_id);
create policy "viraltor_watch_history_insert_own" on public.viraltor_watch_history for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "viraltor_watch_history_update_own" on public.viraltor_watch_history for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "viraltor_watch_history_delete_own" on public.viraltor_watch_history for delete to authenticated using ((select auth.uid()) = user_id);

create schema if not exists private;

create or replace function private.handle_new_viraltor_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.viraltor_profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data->>'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function private.handle_new_viraltor_user() from public;

drop trigger if exists on_auth_user_created_viraltor on auth.users;
create trigger on_auth_user_created_viraltor
  after insert on auth.users
  for each row execute function private.handle_new_viraltor_user();
