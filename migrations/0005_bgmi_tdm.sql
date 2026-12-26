-- BGMI profiles, TDM, tournaments, deposits, bonuses, public transaction ids.
-- Money stays on the existing wallets + ledger. Amounts are integer paise.

alter table platform_settings
  add column if not exists deposit_upi text not null default 'auric@upi',
  add column if not exists deposit_payee text not null default 'Auric',
  add column if not exists support_telegram text not null default '@Auric_Admin';

alter table ledger add column if not exists public_id text;
alter table ledger add column if not exists source text;

do $$
declare r record;
begin
  for r in
    select con.conname
    from pg_constraint con
    where con.conrelid = 'ledger'::regclass
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%kind%'
  loop
    execute format('alter table ledger drop constraint %I', r.conname);
  end loop;
end $$;

alter table ledger add constraint ledger_kind_check check (
  kind in ('credit', 'hold', 'refund', 'payout', 'debit', 'deposit', 'bonus', 'fee')
);

create unique index if not exists ledger_public_id_uidx on ledger (public_id) where public_id is not null;

create table if not exists txn_seq (
  id int primary key default 1 check (id = 1),
  n bigint not null default 100000
);
insert into txn_seq (id, n) values (1, 100000) on conflict (id) do nothing;

create or replace function auric_txn(p_prefix text) returns text
language plpgsql
as $fn$
declare
  v bigint;
begin
  update txn_seq set n = n + 1 where id = 1 returning n into v;
  if v is null then raise exception 'txn_seq missing'; end if;
  return p_prefix || v::text;
end;
$fn$;

update ledger
set public_id = auric_txn(
      case
        when ref_type = 'submission' and kind = 'credit' then 'AUR-W-'
        when ref_type = 'withdrawal' then 'AUR-WD-'
        when kind = 'refund' then 'AUR-RF-'
        else 'AUR-A-'
      end
    ),
    source = coalesce(source, case
      when ref_type = 'submission' then 'work'
      when ref_type = 'withdrawal' then 'withdrawal'
      else 'legacy'
    end)
where public_id is null;

create unique index if not exists ledger_tdm_payout_once on ledger (ref_id) where ref_type = 'tdm_payout' and kind = 'credit';
create unique index if not exists ledger_deposit_once on ledger (ref_id) where ref_type = 'deposit';
create unique index if not exists ledger_bonus_once on ledger (ref_id) where ref_type = 'bonus';
create unique index if not exists ledger_tdm_entry_once on ledger (user_id, ref_id) where ref_type = 'tdm_entry';
create unique index if not exists ledger_tdm_refund_once on ledger (user_id, ref_id) where ref_type = 'tdm_refund';
create unique index if not exists ledger_tourn_entry_once on ledger (user_id, ref_id) where ref_type = 'tournament_entry';
create unique index if not exists ledger_tourn_win_once on ledger (user_id, ref_id) where ref_type = 'tournament_payout';
create unique index if not exists ledger_tourn_refund_once on ledger (user_id, ref_id) where ref_type = 'tournament_refund';
create unique index if not exists ledger_fee_once on ledger (ref_type, ref_id) where ref_type in ('platform_fee', 'admin_fee', 'room_fee');

create table if not exists bgmi_profiles (
  user_id text primary key references profiles (user_id) on delete cascade,
  bgmi_uid text not null,
  ign text not null,
  updated_at timestamptz not null default now()
);
create index if not exists bgmi_profiles_uid_idx on bgmi_profiles (bgmi_uid);

create table if not exists site_rules (
  slug text primary key,
  title text not null,
  body text not null,
  version int not null default 1 check (version > 0),
  updated_at timestamptz not null default now()
);

create table if not exists rule_acceptances (
  user_id text not null references profiles (user_id) on delete cascade,
  slug text not null,
  version int not null,
  accepted_at timestamptz not null default now(),
  primary key (user_id, slug, version)
);

insert into site_rules (slug, title, body) values
('work', 'Work rules', E'Complete only the task that is posted.\nSubmit your own proof.\nEach task pays once.\nApproved rewards are added to your Auric wallet.'),
('tournament', 'Tournament rules', E'Registration uses your saved BGMI UID and in-game name.\nThe entry fee comes from your Auric wallet.\nYou can register once.\nWinnings are credited to the same wallet.'),
('tdm', 'TDM rules', E'1. Hacks and cheats are strictly prohibited.\n2. ESP is prohibited.\n3. No pistol is allowed.\n4. Slide is allowed only if both players agree.\n5. Report hackers with a screenshot or video.\n6. Send cheating evidence to Telegram: @Auric_Admin.\n7. Confirmed cheating can suspend the account.\n8. Fair play is mandatory.'),
('hack', 'Hack and ESP policy', E'Hacks, ESP, and any unfair client are prohibited.\nSend evidence to Telegram @Auric_Admin.\nAdmin may suspend the account when the evidence is sufficient.'),
('screenshot', 'Screenshot and winner rules', E'Each player uploads one screenshot and marks Win or Not win.\nThe first screenshot starts a 5-minute window.\nIf the second player misses it, the first submitter wins, checked on the server.\nIf both submit, Admin names the winner.\nA match is paid once.'),
('wallet', 'Wallet rules', E'There is one Auric wallet.\nWork, tournaments, deposits, and bonuses all use it.\nEvery movement has its own transaction ID.'),
('deposit', 'Deposit rules', E'Enter the amount, upload the payment screenshot, and enter the UTR.\nApproval credits the wallet and then removes the screenshot.\nRejection does not credit the wallet and keeps the screenshot.'),
('withdrawal', 'Withdrawal rules', E'A request reserves the amount immediately.\nOne open withdrawal at a time.\nA rejection returns the amount.\nPaid withdrawals record the UTR.'),
('bonus', 'Bonus policy', E'Only an authorized admin can grant a bonus.\nEach grant has an amount, a reason, and a unique transaction ID.\nIt is credited to the same Auric wallet.'),
('suspension', 'Account suspension policy', E'Admin can suspend an account for cheating or abuse.\nA suspended account cannot submit work, deposit, withdraw, or join matches.')
on conflict (slug) do nothing;

create table if not exists deposits (
  id text primary key,
  user_id text not null references profiles (user_id) on delete cascade,
  amount_cents int not null check (amount_cents > 0),
  utr text not null,
  screenshot text,
  status text not null check (status in ('pending', 'approved', 'rejected')),
  public_id text unique,
  reviewed_by text,
  reviewed_at timestamptz,
  rejection_reason text,
  created_at timestamptz not null default now()
);
create unique index if not exists deposits_utr_live on deposits (lower(utr)) where status <> 'rejected';
create index if not exists deposits_status_idx on deposits (status, created_at desc);

create table if not exists bonuses (
  id text primary key,
  user_id text not null references profiles (user_id) on delete cascade,
  admin_id text not null,
  amount_cents int not null check (amount_cents > 0),
  reason text not null,
  public_id text not null unique,
  client_token text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists tdm_matches (
  id text primary key,
  code text not null unique,
  entry_fee int not null check (entry_fee > 0),
  status text not null,
  room_source text,
  created_by text not null references profiles (user_id),
  assigned_admin_id text,
  prize_pool int not null default 0,
  fee_percent int,
  fee_amount int,
  winner_payout int,
  winner_user_id text,
  result_reason text,
  settled boolean not null default false,
  first_screenshot_at timestamptz,
  screenshot_deadline timestamptz,
  both_joined_at timestamptz,
  notified_at timestamptz,
  cancel_requested_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tdm_matches_status_chk check (status in (
    'WAITING_FOR_PLAYER','WAITING_FOR_ROOM','WAITING_FOR_ROOM_JOINED','IN_PROGRESS',
    'WAITING_FOR_SCREENSHOT','UNDER_ADMIN_REVIEW','COMPLETED','DISPUTED','CANCELLED'
  )),
  constraint tdm_matches_room_source_chk check (room_source is null or room_source in ('player', 'admin'))
);
create index if not exists tdm_matches_status_idx on tdm_matches (status, updated_at desc);

create table if not exists tdm_players (
  match_id text not null references tdm_matches (id) on delete cascade,
  user_id text not null references profiles (user_id),
  slot integer not null,
  has_room_card boolean,
  room_joined_at timestamptz,
  result_claim text,
  slide_ok boolean not null default false,
  primary key (match_id, user_id),
  unique (match_id, slot),
  constraint tdm_players_slot_chk check (slot in (1, 2)),
  constraint tdm_players_claim_chk check (result_claim is null or result_claim in ('win', 'not_win'))
);
create index if not exists tdm_players_user_idx on tdm_players (user_id);

create table if not exists tdm_active (
  user_id text primary key references profiles (user_id) on delete cascade,
  match_id text not null references tdm_matches (id) on delete cascade
);

create table if not exists tdm_rooms (
  match_id text primary key references tdm_matches (id) on delete cascade,
  room_id text not null,
  room_password text not null,
  provided_by text not null,
  provider_role text not null,
  created_at timestamptz not null default now(),
  constraint tdm_rooms_role_chk check (provider_role in ('player', 'admin'))
);

create table if not exists tdm_screenshots (
  id text primary key,
  match_id text not null references tdm_matches (id) on delete cascade,
  user_id text not null references profiles (user_id),
  image_data text not null,
  claim text not null,
  submitted_at timestamptz not null default now(),
  unique (match_id, user_id),
  constraint tdm_shots_claim_chk check (claim in ('win', 'not_win'))
);

create table if not exists tdm_results (
  id text primary key,
  match_id text not null references tdm_matches (id) on delete cascade,
  winner_user_id text,
  decision text not null,
  reason text not null,
  decided_by text,
  created_at timestamptz not null default now()
);

create table if not exists tdm_notifications (
  id text primary key,
  match_id text not null references tdm_matches (id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null,
  created_at timestamptz not null default now(),
  acked_by text,
  acked_at timestamptz
);
create index if not exists tdm_notifications_open_idx on tdm_notifications (acked_at, created_at desc);

create table if not exists admin_audit (
  id text primary key,
  admin_id text not null,
  action text not null,
  target_id text,
  detail text not null,
  created_at timestamptz not null default now()
);

create table if not exists presence (
  user_id text primary key references profiles (user_id) on delete cascade,
  last_seen timestamptz not null default now()
);

create table if not exists push_config (
  id int primary key default 1 check (id = 1),
  public_key text,
  private_key text
);
insert into push_config (id) values (1) on conflict (id) do nothing;

create table if not exists push_subscriptions (
  id text primary key,
  user_id text not null references profiles (user_id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth_key text not null,
  created_at timestamptz not null default now()
);

create table if not exists tournaments (
  id text primary key,
  title text not null,
  description text not null default '',
  format text not null default 'Squad',
  map_name text not null default '',
  entry_fee int not null default 0,
  prize_pool int not null default 0,
  prize_notes text not null default '',
  rules text not null default '',
  starts_at timestamptz,
  max_players integer not null default 100,
  status text not null default 'draft',
  result_notes text not null default '',
  refunded boolean not null default false,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tournaments_status_chk check (status in ('draft', 'open', 'closed', 'live', 'completed', 'cancelled')),
  constraint tournaments_fee_chk check (entry_fee >= 0 and prize_pool >= 0 and max_players > 1)
);

create table if not exists tournament_players (
  tournament_id text not null references tournaments (id) on delete cascade,
  user_id text not null references profiles (user_id),
  ign text not null,
  bgmi_uid text not null,
  entry_fee_paid int not null default 0,
  joined_at timestamptz not null default now(),
  primary key (tournament_id, user_id)
);

create table if not exists tournament_awards (
  id text primary key,
  tournament_id text not null references tournaments (id) on delete cascade,
  user_id text not null references profiles (user_id),
  amount_cents int not null check (amount_cents > 0),
  public_id text not null unique,
  note text not null,
  awarded_by text not null,
  created_at timestamptz not null default now(),
  unique (tournament_id, user_id)
);
