-- Referral + daily login streak
alter table profiles add column if not exists referral_code text;
alter table profiles add column if not exists referred_by text references profiles (user_id);
create unique index if not exists profiles_referral_code_uidx on profiles (referral_code) where referral_code is not null;

create table if not exists referral_rewards (
  id text primary key,
  referrer_id text not null references profiles (user_id),
  referred_id text not null references profiles (user_id),
  amount_each_cents int not null default 2500,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  unique (referred_id)
);

create table if not exists daily_streaks (
  user_id text primary key references profiles (user_id) on delete cascade,
  current_streak int not null default 0,
  last_claim_date date,
  updated_at timestamptz not null default now()
);

create table if not exists daily_streak_claims (
  id text primary key,
  user_id text not null references profiles (user_id),
  claim_date date not null,
  day_number int not null,
  amount_cents int not null,
  created_at timestamptz not null default now(),
  unique (user_id, claim_date)
);
