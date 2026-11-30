-- Teams ACS trial is intentionally separate from the production Zoom meeting configuration.
-- Only service_role reads/writes the trial link; students/teachers receive it through
-- a server page after test-session authorization.
create table if not exists public.teams_trial_rooms (
  session_id bigint primary key references public.class_sessions(id) on delete cascade,
  meeting_url text not null check (length(meeting_url) between 35 and 4096),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.teams_trial_rooms enable row level security;
revoke all on table public.teams_trial_rooms from public, anon, authenticated;
-- Supabase SQL-created tables are not always auto-granted to service_role.
grant select, insert, update, delete on table public.teams_trial_rooms to service_role;
comment on table public.teams_trial_rooms is 'Admin-only isolated Microsoft Teams ACS trial meeting links for test-class sessions';
