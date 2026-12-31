-- Tournament placement results: prize slots, rank claims, screenshots, owner review

alter table tournaments
  add column if not exists live_at timestamptz,
  add column if not exists result_upload_opens_at timestamptz;

create table if not exists tournament_prize_slots (
  tournament_id text not null references tournaments (id) on delete cascade,
  from_rank int not null check (from_rank >= 1),
  to_rank int not null check (to_rank >= from_rank),
  amount_cents int not null check (amount_cents >= 0),
  primary key (tournament_id, from_rank, to_rank)
);

create table if not exists tournament_result_submissions (
  id text primary key,
  tournament_id text not null references tournaments (id) on delete cascade,
  user_id text not null references profiles (user_id),
  claimed_rank int not null check (claimed_rank >= 1 and claimed_rank <= 256),
  image_data text,
  review_status text not null default 'pending',
  reviewed_by text,
  reviewed_at timestamptz,
  review_note text not null default '',
  submitted_at timestamptz not null default now(),
  unique (tournament_id, user_id),
  constraint tournament_result_review_chk check (review_status in ('pending', 'approved', 'rejected'))
);

create index if not exists tournament_results_rank_idx
  on tournament_result_submissions (tournament_id, claimed_rank);

alter table tournament_result_submissions
  add column if not exists review_status text not null default 'pending',
  add column if not exists reviewed_by text,
  add column if not exists reviewed_at timestamptz,
  add column if not exists review_note text not null default '';
