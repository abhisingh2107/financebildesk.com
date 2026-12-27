-- Owner desk: remember the IP, browser device id, and a short hardware
-- fingerprint each time someone signs in, so the same phone or the same
-- Wi-Fi can be spotted when it holds more than one account.

create table if not exists account_signals (
  id text primary key,
  user_id text not null references "user" ("id") on delete cascade,
  ip_address text not null default '',
  device_key text not null default '',
  fingerprint text not null default '',
  user_agent text not null default '',
  platform text not null default '',
  screen text not null default '',
  timezone text not null default '',
  language text not null default '',
  touch_points int not null default 0,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now()
);

create unique index if not exists account_signals_identity_uidx
  on account_signals (user_id, device_key, ip_address, fingerprint);

create index if not exists account_signals_ip_idx on account_signals (ip_address);
create index if not exists account_signals_device_idx on account_signals (device_key);
create index if not exists account_signals_fp_idx on account_signals (fingerprint);
