-- Fixes that do not rewrite balances:
-- atomic TDM entry, deposit credit before screenshot removal,
-- staff refunds from live matches, both-screenshot timeout safety,
-- cheating reports and evidence-backed suspension.

alter table profiles
  add column if not exists suspension_reason text,
  add column if not exists suspended_report_id text;

create table if not exists cheat_reports (
  id text primary key,
  reporter_id text not null references profiles (user_id) on delete cascade,
  accused_user_id text references profiles (user_id),
  match_id text,
  message text not null,
  evidence text not null,
  status text not null default 'pending' check (status in ('pending', 'verified', 'dismissed')),
  review_note text,
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists cheat_reports_status_idx on cheat_reports (status, created_at desc);
create index if not exists cheat_reports_accused_idx on cheat_reports (accused_user_id, status);

create or replace function create_tdm_match(p_user text, p_match text, p_code text, p_fee int)
returns text language plpgsql as $fn$
declare
  v_avail int;
  v_status text;
  v_version int;
  v_accepted int;
begin
  if p_fee not in (5000, 10000, 25000, 50000) then return 'bad_fee'; end if;
  select status into v_status from profiles where user_id = p_user for update;
  if v_status is null then return 'no_profile'; end if;
  if v_status <> 'active' then return 'suspended'; end if;
  if not exists (select 1 from bgmi_profiles where user_id = p_user) then return 'bgmi'; end if;
  select version into v_version from site_rules where slug = 'tdm';
  select a.version into v_accepted
  from rule_acceptances a
  where a.user_id = p_user and a.slug = 'tdm' and a.version = v_version;
  if v_version is null or v_accepted is null then return 'rules'; end if;
  select available_cents into v_avail from wallets where user_id = p_user for update;
  if v_avail is null then return 'no_wallet'; end if;
  if exists (select 1 from tdm_active where user_id = p_user) then return 'busy'; end if;
  if v_avail < p_fee then return 'insufficient'; end if;
  if exists (select 1 from tdm_matches where code = p_code or id = p_match) then return 'code_taken'; end if;
  update wallets set available_cents = available_cents - p_fee where user_id = p_user;
  insert into tdm_matches (id, code, entry_fee, status, created_by, prize_pool)
  values (p_match, p_code, p_fee, 'WAITING_FOR_PLAYER', p_user, p_fee);
  insert into tdm_players (match_id, user_id, slot) values (p_match, p_user, 1);
  insert into tdm_active (user_id, match_id) values (p_user, p_match);
  insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note, public_id, source)
  values (
    p_match || ':' || p_user || ':entry', p_user, 'debit', p_fee, 'tdm_entry', p_match,
    'TDM entry · ' || p_code, auric_txn('AUR-TE-'), 'tdm'
  );
  return 'ok';
exception when unique_violation then
  return 'code_taken';
end;
$fn$;

create or replace function join_tdm_match(p_user text, p_match text)
returns text language plpgsql as $fn$
declare
  m tdm_matches%rowtype;
  v_status text;
  v_avail int;
  v_version int;
  v_accepted int;
  v_players int;
  v_next text;
begin
  select * into m from tdm_matches where id = p_match for update;
  if not found then return 'missing'; end if;
  if m.settled or m.status <> 'WAITING_FOR_PLAYER' then return 'closed'; end if;
  if m.created_by = p_user then return 'self'; end if;
  select status into v_status from profiles where user_id = p_user for update;
  if v_status is null then return 'no_profile'; end if;
  if v_status <> 'active' then return 'suspended'; end if;
  if not exists (select 1 from bgmi_profiles where user_id = p_user) then return 'bgmi'; end if;
  select version into v_version from site_rules where slug = 'tdm';
  select a.version into v_accepted
  from rule_acceptances a
  where a.user_id = p_user and a.slug = 'tdm' and a.version = v_version;
  if v_version is null or v_accepted is null then return 'rules'; end if;
  if exists (select 1 from tdm_active where user_id = p_user) then return 'busy'; end if;
  if exists (select 1 from tdm_players where match_id = p_match and user_id = p_user) then return 'seated'; end if;
  select count(*) into v_players from tdm_players where match_id = p_match;
  if v_players <> 1 then return 'full'; end if;
  select available_cents into v_avail from wallets where user_id = p_user for update;
  if v_avail is null then return 'no_wallet'; end if;
  if v_avail < m.entry_fee then return 'insufficient'; end if;
  update wallets set available_cents = available_cents - m.entry_fee where user_id = p_user;
  insert into tdm_active (user_id, match_id) values (p_user, p_match);
  insert into tdm_players (match_id, user_id, slot) values (p_match, p_user, 2);
  insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note, public_id, source)
  values (
    p_match || ':' || p_user || ':entry', p_user, 'debit', m.entry_fee, 'tdm_entry', p_match,
    'TDM entry', auric_txn('AUR-TE-'), 'tdm'
  );
  v_next := case
    when exists (select 1 from tdm_rooms where match_id = p_match) then 'WAITING_FOR_ROOM_JOINED'
    else 'WAITING_FOR_ROOM'
  end;
  update tdm_matches
  set prize_pool = entry_fee * 2, updated_at = now(), status = v_next
  where id = p_match;
  return v_next;
exception when unique_violation then
  return 'busy';
end;
$fn$;

create or replace function tdm_refund_match(p_match text, p_note text, p_actor text) returns text
language plpgsql as $fn$
declare m tdm_matches%rowtype; player record; v_public text;
begin
  select * into m from tdm_matches where id = p_match for update;
  if not found then return 'missing'; end if;
  if m.settled then return 'already'; end if;
  if m.status not in (
    'WAITING_FOR_PLAYER', 'WAITING_FOR_ROOM', 'WAITING_FOR_ROOM_JOINED',
    'IN_PROGRESS', 'WAITING_FOR_SCREENSHOT', 'UNDER_ADMIN_REVIEW', 'DISPUTED'
  ) then return 'bad_status'; end if;
  for player in select user_id from tdm_players where match_id = p_match order by slot loop
    update wallets set available_cents = available_cents + m.entry_fee where user_id = player.user_id;
    v_public := auric_txn('AUR-RF-');
    insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note, public_id, source)
    values (p_match || ':' || player.user_id || ':refund', player.user_id, 'refund', m.entry_fee, 'tdm_refund', p_match, p_note, v_public, 'tdm');
    insert into notifications (id, user_id, title, body)
    values (p_match || '-' || left(player.user_id, 8) || '-rf', player.user_id, 'TDM refund', p_note || ' ' || v_public);
  end loop;
  update tdm_matches set status = 'CANCELLED', settled = true, result_reason = p_note, updated_at = now() where id = p_match;
  insert into tdm_results (id, match_id, decision, reason, decided_by)
  values (p_match || ':cancel', p_match, 'refund', p_note, p_actor) on conflict (id) do nothing;
  delete from tdm_active where match_id = p_match;
  return 'ok';
exception when unique_violation then return 'duplicate';
end;
$fn$;

create or replace function tdm_resolve_timeouts() returns int language plpgsql as $fn$
declare r record; n int := 0; res text;
begin
  update tdm_matches m
  set status = 'UNDER_ADMIN_REVIEW', updated_at = now()
  where m.status = 'WAITING_FOR_SCREENSHOT'
    and m.settled = false
    and (select count(*) from tdm_screenshots s where s.match_id = m.id) >= 2;
  for r in
    select m.id, (
      select s.user_id from tdm_screenshots s where s.match_id = m.id order by s.submitted_at asc, s.id asc limit 1
    ) as winner
    from tdm_matches m
    where m.status = 'WAITING_FOR_SCREENSHOT' and m.settled = false
      and m.screenshot_deadline is not null and m.screenshot_deadline <= now()
      and (select count(*) from tdm_screenshots s where s.match_id = m.id) = 1
    for update of m
  loop
    if r.winner is not null then
      res := tdm_settle_winner(r.id, r.winner, 'SECOND PLAYER DID NOT SUBMIT SCREENSHOT WITHIN 5 MINUTES', 'system', 'auto_timeout', array['WAITING_FOR_SCREENSHOT']);
      if res = 'ok' then n := n + 1; end if;
    end if;
  end loop;
  return n;
end;
$fn$;

create or replace function approve_deposit(p_id text, p_admin text) returns text
language plpgsql as $fn$
declare d deposits%rowtype; v_public text; v_rows int;
begin
  select * into d from deposits where id = p_id for update;
  if not found then return 'missing'; end if;
  if d.status <> 'pending' then return 'bad_status'; end if;
  update wallets set available_cents = available_cents + d.amount_cents where user_id = d.user_id;
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then return 'no_wallet'; end if;
  v_public := auric_txn('AUR-D-');
  insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note, public_id, source)
  values ('deposit-' || p_id, d.user_id, 'deposit', d.amount_cents, 'deposit', p_id, 'Deposit approved · UTR ' || d.utr, v_public, 'deposit');
  update deposits set status = 'approved', screenshot = null, public_id = v_public, reviewed_by = p_admin, reviewed_at = now()
  where id = p_id and status = 'pending';
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then raise exception 'deposit_not_pending'; end if;
  insert into notifications (id, user_id, title, body) values (p_id || '-ok', d.user_id, 'Deposit approved', 'Added to your Auric wallet. ' || v_public);
  return v_public;
exception when unique_violation then return 'duplicate';
end;
$fn$;

create or replace function grant_bonus(
  p_id text, p_admin text, p_user text, p_amount int, p_reason text, p_token text
) returns text language plpgsql as $fn$
declare v_public text; v_status text; v_avail int;
begin
  if p_amount <= 0 then return 'bad_amount'; end if;
  if coalesce(length(trim(p_reason)), 0) < 3 then return 'reason_required'; end if;
  select status into v_status from profiles where user_id = p_user for update;
  if v_status is null then return 'missing'; end if;
  if exists (select 1 from bonuses where client_token = p_token) then return 'duplicate'; end if;
  select available_cents into v_avail from wallets where user_id = p_user for update;
  if v_avail is null then return 'no_wallet'; end if;
  v_public := auric_txn('AUR-B-');
  insert into bonuses (id, user_id, admin_id, amount_cents, reason, public_id, client_token)
  values (p_id, p_user, p_admin, p_amount, trim(p_reason), v_public, p_token);
  update wallets set available_cents = available_cents + p_amount where user_id = p_user;
  insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note, public_id, source)
  values ('bonus-' || p_id, p_user, 'bonus', p_amount, 'bonus', p_id, 'Bonus: ' || trim(p_reason), v_public, 'bonus');
  insert into notifications (id, user_id, title, body) values (p_id || '-b', p_user, 'Bonus added', trim(p_reason) || ' · ' || v_public);
  return v_public;
exception when unique_violation then return 'duplicate';
end;
$fn$;

create or replace function review_cheat_report(
  p_admin text, p_id text, p_decision text, p_note text, p_accused text
) returns text language plpgsql as $fn$
declare
  v_status text;
  v_accused text;
begin
  if coalesce(length(trim(p_note)), 0) < 3 then return 'note_required'; end if;
  select status, accused_user_id into v_status, v_accused from cheat_reports where id = p_id for update;
  if v_status is null then return 'missing'; end if;
  if v_status <> 'pending' then return 'already'; end if;
  if p_decision = 'dismiss' then
    update cheat_reports
    set status = 'dismissed', review_note = trim(p_note), reviewed_by = p_admin, reviewed_at = now()
    where id = p_id;
    insert into admin_audit (id, admin_id, action, target_id, detail)
    values (p_id || ':dismiss', p_admin, 'dismiss_report', p_id, trim(p_note));
    return 'ok';
  end if;
  if p_decision <> 'verify' then return 'bad_decision'; end if;
  v_accused := coalesce(nullif(trim(p_accused), ''), v_accused);
  if v_accused is null or not exists (select 1 from profiles where user_id = v_accused) then return 'accused_required'; end if;
  update cheat_reports
  set status = 'verified', accused_user_id = v_accused, review_note = trim(p_note), reviewed_by = p_admin, reviewed_at = now()
  where id = p_id;
  insert into admin_audit (id, admin_id, action, target_id, detail)
  values (p_id || ':verify', p_admin, 'verify_report', v_accused, trim(p_note));
  return 'ok';
end;
$fn$;

create or replace function suspend_for_evidence(p_admin text, p_user text, p_report text, p_reason text)
returns text language plpgsql as $fn$
declare
  v_accused text;
  v_status text;
  v_audit text;
begin
  if p_admin = p_user then return 'self'; end if;
  if coalesce(length(trim(p_reason)), 0) < 8 then return 'reason_required'; end if;
  select accused_user_id, status into v_accused, v_status from cheat_reports where id = p_report for update;
  if v_status is null then return 'missing_report'; end if;
  if v_status <> 'verified' then return 'not_verified'; end if;
  if v_accused is distinct from p_user then return 'wrong_user'; end if;
  if not exists (select 1 from profiles where user_id = p_user) then return 'missing'; end if;
  update profiles
  set status = 'suspended', suspension_reason = trim(p_reason), suspended_report_id = p_report
  where user_id = p_user;
  v_audit := p_report || '-sus-' || substr(md5(random()::text || clock_timestamp()::text), 1, 12);
  insert into admin_audit (id, admin_id, action, target_id, detail)
  values (v_audit, p_admin, 'suspend', p_user, trim(p_reason) || ' · report ' || p_report);
  insert into notifications (id, user_id, title, body)
  values (v_audit, p_user, 'Account suspended', trim(p_reason));
  return 'ok';
exception when unique_violation then return 'duplicate';
end;
$fn$;
