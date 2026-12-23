-- ============================================================
-- Viraltor — Schéma PostgreSQL initial (Supabase)
-- À exécuter dans Supabase → SQL Editor
-- ============================================================

-- 1. Historique des recherches IA (analytics + cache rapide)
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

-- 2. Solutions sauvegardées / favoris (pour les utilisateurs connectés)
create table if not exists public.viraltor_saved (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id text not null,
  title text not null,
  translated_title text,
  channel_title text,
  thumbnail_url text,
  viraltor_score integer,
  ai_summary text,
  created_at timestamptz not null default now(),
  unique (user_id, video_id)
);

-- Row Level Security (RLS)
alter table public.viraltor_searches enable row level security;
alter table public.viraltor_saved enable row level security;

-- Politique searches : insertion ouverte (visiteurs + connectés), lecture limitée au propriétaire
create policy "viraltor_searches_insert_all"
  on public.viraltor_searches for insert
  with check (true);

create policy "viraltor_searches_select_own"
  on public.viraltor_searches for select
  using (auth.uid() = user_id);

-- Politique saved : accès strict au propriétaire
create policy "viraltor_saved_all_own"
  on public.viraltor_saved for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
