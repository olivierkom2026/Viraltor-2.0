-- Viraltor 2.0: Searches analytics (fixes 404 in /api/search) + PRO Subscriptions & Dubbing Quotas
-- Applied to Supabase project iblorvycprdihceswyql

create table if not exists public.viraltor_searches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  query text not null,
  target_lang text not null default 'fr',
  translated_queries jsonb default '[]'::jsonb,
  results_count integer not null default 0,
  top_video_id text,
  top_score integer,
  created_at timestamptz not null default now()
);

create index if not exists idx_viraltor_searches_created on public.viraltor_searches (created_at desc);

alter table public.viraltor_searches enable row level security;

create policy "viraltor_searches_insert_all"
  on public.viraltor_searches for insert
  to anon, authenticated
  with check (user_id is null or (select auth.uid()) = user_id);

create policy "viraltor_searches_select_own"
  on public.viraltor_searches for select
  to authenticated
  using ((select auth.uid()) = user_id);

create table if not exists public.viraltor_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'pro')),
  status text not null default 'active' check (status in ('active', 'trialing', 'past_due', 'canceled')),
  provider text,
  provider_ref text,
  dubbing_minutes_used integer not null default 0,
  dubbing_minutes_limit integer not null default 15,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.viraltor_subscriptions enable row level security;

create policy "viraltor_subscriptions_select_own"
  on public.viraltor_subscriptions for select
  to authenticated
  using ((select auth.uid()) = user_id);
