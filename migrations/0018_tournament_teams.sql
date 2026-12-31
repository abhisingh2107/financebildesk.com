-- Tournament squad/duo teams + invites + team name
alter table tournament_players
  add column if not exists team_id text,
  add column if not exists is_captain boolean not null default false,
  add column if not exists team_name text;

create table if not exists tournament_team_invites (
  id text primary key,
  tournament_id text not null references tournaments (id) on delete cascade,
  from_user_id text not null references profiles (user_id),
  to_user_id text not null references profiles (user_id),
  team_id text not null,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  unique (tournament_id, to_user_id),
  constraint tournament_invite_status_chk check (status in ('pending', 'accepted', 'declined', 'cancelled'))
);

create index if not exists tournament_team_invites_to_idx
  on tournament_team_invites (to_user_id, status);

create table if not exists tournament_teams (
  id text primary key,
  tournament_id text not null references tournaments (id) on delete cascade,
  name text not null default '',
  captain_user_id text not null references profiles (user_id),
  created_at timestamptz not null default now(),
  unique (tournament_id, captain_user_id)
);
