-- Joudy Game schema, v2. Safe to re-run: everything uses IF NOT EXISTS / ADD COLUMN IF NOT EXISTS.
create extension if not exists pgcrypto;

create table if not exists public.game_sessions (
  id uuid primary key default gen_random_uuid(),
  session_id text unique not null,
  player_id text not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  device text, browser text, language text, timezone text, screen text, orientation text,
  dpr numeric, referrer_host text, utm_source text, load_ms integer
);

-- v2 additions: persistent player identity + connection data captured server-side.
alter table public.game_sessions add column if not exists ip_address text;
alter table public.game_sessions add column if not exists user_agent text;
alter table public.game_sessions add column if not exists manufacturer text;
alter table public.game_sessions add column if not exists model text;
alter table public.game_sessions add column if not exists os_name text;
alter table public.game_sessions add column if not exists os_version text;
alter table public.game_sessions add column if not exists browser_version text;
alter table public.game_sessions add column if not exists device_type text;
alter table public.game_sessions add column if not exists country text;
alter table public.game_sessions add column if not exists region text;
alter table public.game_sessions add column if not exists city text;

create table if not exists public.player_events (
  id bigint generated always as identity primary key,
  session_id text not null,
  player_id text not null,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now()
);

-- v2: player profiles, one row per persistent player id. Records are never deleted.
create table if not exists public.player_profiles (
  player_id text primary key,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  session_count integer not null default 0,
  event_count integer not null default 0,
  last_ip text,
  last_device text,
  last_browser text,
  last_user_agent text,
  last_country text,
  last_city text,
  archived boolean not null default false
);

-- v2: audit log of admin panel actions. Append-only, never deleted.
create table if not exists public.admin_audit (
  id bigint generated always as identity primary key,
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  ip_address text,
  occurred_at timestamptz not null default now()
);

create index if not exists game_sessions_player_id_idx on public.game_sessions(player_id);
create index if not exists game_sessions_last_seen_idx on public.game_sessions(last_seen_at desc);
create index if not exists player_events_session_idx on public.player_events(session_id, occurred_at);
create index if not exists player_events_type_idx on public.player_events(event_type);
create index if not exists player_events_occurred_at_idx on public.player_events(occurred_at desc);
create index if not exists player_events_type_time_idx on public.player_events(event_type, occurred_at desc);
create index if not exists player_events_player_time_idx on public.player_events(player_id, occurred_at desc);
create index if not exists admin_audit_time_idx on public.admin_audit(occurred_at desc);

alter table public.game_sessions enable row level security;
alter table public.player_events enable row level security;
alter table public.player_profiles enable row level security;
alter table public.admin_audit enable row level security;
-- No public policies: only the Vercel server using the service-role key can access these tables.
revoke all on public.game_sessions, public.player_events, public.player_profiles, public.admin_audit from anon, authenticated;
grant all on public.game_sessions, public.player_events, public.player_profiles, public.admin_audit to service_role;
