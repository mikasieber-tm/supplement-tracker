-- Supplement-Tracker: Tabellen. Zugriff nur über Edge Functions (Service-Rolle), daher RLS an und keine Policies.
create table if not exists public.supp_config (
  id int primary key default 1 check (id = 1),
  items jsonb not null default '[]'::jsonb,
  tz text not null default 'Europe/Berlin',
  updated_at timestamptz not null default now()
);
create table if not exists public.supp_days (
  day date primary key,
  taken text[] not null default '{}'
);
create table if not exists public.supp_push_subs (
  endpoint text primary key,
  sub jsonb not null,
  created_at timestamptz not null default now()
);
create table if not exists public.supp_sent (
  key text primary key,
  at timestamptz not null default now()
);

alter table public.supp_config enable row level security;
alter table public.supp_days enable row level security;
alter table public.supp_push_subs enable row level security;
alter table public.supp_sent enable row level security;

insert into public.supp_config (id, items) values (1,
  '[{"id":"kreatin","name":"Kreatin","dose":"","time":"08:00"},{"id":"magnesium","name":"Magnesium","dose":"","time":"20:00"}]'::jsonb)
on conflict (id) do nothing;

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
