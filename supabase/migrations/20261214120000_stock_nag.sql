-- Zweite Erinnerung: Minuten nach der ersten (0 = aus)
alter table public.supp_config add column if not exists nag int not null default 60;
