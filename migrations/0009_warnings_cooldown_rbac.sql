-- Additive migration: notify cooldown, warnings, and Owner/Secondary Admin RBAC.

alter table tdm_matches
  add column if not exists last_notify_opponent_at timestamptz;

create table if not exists player_warnings (
  id text primary key,
  user_id text not null references profiles (user_id) on delete cascade,
  match_id text,
  reason text not null,
  issued_by text not null references profiles (user_id),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists player_warnings_user_idx on player_warnings (user_id, active);

alter table profiles
  add column if not exists is_owner boolean not null default false;

create table if not exists admin_permissions (
  user_id text primary key references profiles (user_id) on delete cascade,
  permissions jsonb not null default '{}'::jsonb,
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_by text references profiles (user_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists admin_audit_logs (
  id text primary key,
  actor_id text not null references profiles (user_id),
  action text not null,
  target_type text not null,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists admin_audit_logs_created_idx on admin_audit_logs (created_at desc);
