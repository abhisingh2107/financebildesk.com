-- Public transaction ids on existing money paths, plus TDM/deposit/bonus settlement.
-- Replaces function bodies from 0002. Does not change historical balances.

create or replace function review_submission(
  p_id text, p_admin text, p_decision text, p_reason text
) returns text language plpgsql as $fn$
declare
  v_user text; v_status text; v_reward int; v_title text; v_public text;
begin
  select s.user_id, s.status, s.reward_cents, t.title
    into v_user, v_status, v_reward, v_title
  from submissions s join tasks t on t.id = s.task_id
  where s.id = p_id for update of s;
  if not found then return 'missing'; end if;
  if v_status <> 'pending' then return 'already_reviewed'; end if;
  if p_decision = 'rejected' then
    if coalesce(length(trim(p_reason)), 0) < 3 then return 'reason_required'; end if;
    update submissions set status = 'rejected', rejection_reason = trim(p_reason), reviewed_by = p_admin, reviewed_at = now(), updated_at = now() where id = p_id;
    update wallets set pending_cents = greatest(0, pending_cents - v_reward) where user_id = v_user;
    insert into notifications (id, user_id, title, body) values (p_id || '-rej', v_user, 'Submission rejected', trim(p_reason));
    return 'ok';
  end if;
  if p_decision <> 'approved' then return 'bad_decision'; end if;
  update submissions set status = 'approved', rejection_reason = null, reviewed_by = p_admin, reviewed_at = now(), updated_at = now() where id = p_id and status = 'pending';
  v_public := auric_txn('AUR-W-');
  insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note, public_id, source)
  values ('credit-' || p_id, v_user, 'credit', v_reward, 'submission', p_id, 'Reward: ' || v_title, v_public, 'work');
  update wallets set available_cents = available_cents + v_reward, earned_cents = earned_cents + v_reward, pending_cents = greatest(0, pending_cents - v_reward) where user_id = v_user;
  insert into notifications (id, user_id, title, body) values (p_id || '-ok', v_user, 'Reward added', v_title || ' was approved. ' || v_public);
  return 'ok';
exception when unique_violation then return 'duplicate_reward';
end;
$fn$;

create or replace function request_withdrawal(
  p_id text, p_user text, p_amount int, p_method text, p_upi text, p_holder text, p_bank text, p_account text, p_ifsc text
) returns text language plpgsql as $fn$
declare
  v_status text; v_avail int; v_min int; v_max int; v_methods jsonb; v_maint boolean; v_open int; v_public text;
begin
  select status into v_status from profiles where user_id = p_user for update;
  if v_status is null then return 'no_profile'; end if;
  if v_status <> 'active' then return 'suspended'; end if;
  select maintenance_mode, min_withdraw_cents, max_withdraw_cents, payment_methods into v_maint, v_min, v_max, v_methods from platform_settings where id = 1;
  if v_maint then return 'maintenance'; end if;
  if p_amount < v_min then return 'below_min'; end if;
  if p_amount > v_max then return 'above_max'; end if;
  if p_method not in (select jsonb_array_elements_text(v_methods)) then return 'method_disabled'; end if;
  if p_method = 'upi' and coalesce(length(trim(p_upi)), 0) < 5 then return 'upi_required'; end if;
  if p_method = 'bank' and (coalesce(length(trim(p_holder)), 0) < 2 or coalesce(length(trim(p_account)), 0) < 6 or coalesce(length(trim(p_ifsc)), 0) < 8) then return 'bank_required'; end if;
  select available_cents into v_avail from wallets where user_id = p_user for update;
  if v_avail is null then return 'no_wallet'; end if;
  select count(*) into v_open from withdrawals where user_id = p_user and status in ('pending', 'approved', 'processing');
  if v_open > 0 then return 'duplicate'; end if;
  if v_avail < p_amount then return 'insufficient'; end if;
  update wallets set available_cents = available_cents - p_amount where user_id = p_user;
  insert into withdrawals (id, user_id, amount_cents, method, upi_id, account_holder, bank_name, account_number, ifsc, status)
  values (p_id, p_user, p_amount, p_method, nullif(trim(p_upi), ''), nullif(trim(p_holder), ''), nullif(trim(p_bank), ''), nullif(trim(p_account), ''), nullif(upper(trim(p_ifsc)), ''), 'pending');
  v_public := auric_txn('AUR-WD-');
  insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note, public_id, source)
  values (p_id || '-hold', p_user, 'hold', p_amount, 'withdrawal', p_id, 'Reserved for withdrawal', v_public, 'withdrawal');
  return 'ok';
exception when unique_violation then return 'duplicate';
end;
$fn$;

create or replace function act_withdrawal(
  p_id text, p_admin text, p_action text, p_note text, p_utr text
) returns text language plpgsql as $fn$
declare
  v_user text; v_amount int; v_status text; v_public text;
begin
  select user_id, amount_cents, status into v_user, v_amount, v_status from withdrawals where id = p_id for update;
  if not found then return 'missing'; end if;
  if p_action = 'reject' then
    if v_status not in ('pending', 'approved', 'processing') then return 'bad_status'; end if;
    update wallets set available_cents = available_cents + v_amount where user_id = v_user;
    update withdrawals set status = 'rejected', note = nullif(trim(p_note), ''), updated_at = now() where id = p_id;
    v_public := auric_txn('AUR-RF-');
    insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note, public_id, source)
    values (p_id || '-refund', v_user, 'refund', v_amount, 'withdrawal', p_id, coalesce(nullif(trim(p_note), ''), 'Withdrawal rejected — amount returned'), v_public, 'withdrawal');
    insert into notifications (id, user_id, title, body) values (p_id || '-rej', v_user, 'Withdrawal returned', coalesce(nullif(trim(p_note), ''), 'The amount is back in your available balance.'));
    return 'ok';
  end if;
  if p_action = 'approve' then
    if v_status <> 'pending' then return 'bad_status'; end if;
    update withdrawals set status = 'approved', note = coalesce(nullif(trim(p_note), ''), note), updated_at = now() where id = p_id;
    insert into notifications (id, user_id, title, body) values (p_id || '-ap', v_user, 'Withdrawal approved', 'Your payout is approved and queued.');
    return 'ok';
  end if;
  if p_action = 'processing' then
    if v_status not in ('pending', 'approved') then return 'bad_status'; end if;
    update withdrawals set status = 'processing', note = coalesce(nullif(trim(p_note), ''), note), updated_at = now() where id = p_id;
    insert into notifications (id, user_id, title, body) values (p_id || '-pr', v_user, 'Withdrawal processing', 'Your payout is being sent.');
    return 'ok';
  end if;
  if p_action = 'paid' then
    if v_status not in ('pending', 'approved', 'processing') then return 'bad_status'; end if;
    if coalesce(length(trim(p_utr)), 0) < 4 then return 'utr_required'; end if;
    update withdrawals set status = 'paid', utr = trim(p_utr), note = coalesce(nullif(trim(p_note), ''), note), updated_at = now() where id = p_id;
    update wallets set withdrawn_cents = withdrawn_cents + v_amount where user_id = v_user;
    v_public := auric_txn('AUR-WD-');
    insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note, public_id, source)
    values (p_id || '-paid', v_user, 'payout', v_amount, 'withdrawal', p_id, 'Paid · UTR ' || trim(p_utr), v_public, 'withdrawal');
    insert into notifications (id, user_id, title, body) values (p_id || '-paid', v_user, 'Withdrawal paid', 'UTR ' || trim(p_utr) || ' · ' || v_public);
    return 'ok';
  end if;
  return 'bad_action';
end;
$fn$;

create or replace function auric_record_fee(p_match text, p_ref text, p_amount int, p_note text) returns void
language plpgsql as $fn$
begin
  if p_amount is null or p_amount <= 0 then return; end if;
  insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note, public_id, source)
  values (p_match || ':' || p_ref, 'platform', 'fee', p_amount, p_ref, p_match, p_note, auric_txn('AUR-F-'), 'tdm');
end;
$fn$;

create or replace function tdm_settle_winner(
  p_match text, p_winner text, p_reason text, p_actor text, p_decision text, p_statuses text[]
) returns text language plpgsql as $fn$
declare
  m tdm_matches%rowtype;
  v_platform int; v_admin int; v_room int; v_public text;
begin
  select * into m from tdm_matches where id = p_match for update;
  if not found then return 'missing'; end if;
  if m.settled then return 'already'; end if;
  if not (m.status = any (p_statuses)) then return 'bad_status'; end if;
  if m.winner_payout is null or m.fee_amount is null then return 'no_fee'; end if;
  if not exists (select 1 from tdm_players where match_id = p_match and user_id = p_winner) then return 'bad_winner'; end if;
  update tdm_matches set settled = true, status = 'COMPLETED', winner_user_id = p_winner, result_reason = p_reason, updated_at = now()
  where id = p_match and settled = false;
  update wallets set available_cents = available_cents + m.winner_payout where user_id = p_winner;
  v_public := auric_txn('AUR-TP-');
  insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note, public_id, source)
  values (p_match || ':payout', p_winner, 'credit', m.winner_payout, 'tdm_payout', p_match, 'TDM win · ' || m.fee_percent::text || '% total fee · ' || v_public, v_public, 'tournament');
  if m.room_source = 'player' then
    v_platform := round(m.prize_pool * 4 / 100.0)::int;
    v_admin := round(m.prize_pool * 3 / 100.0)::int;
  else
    v_platform := round(m.prize_pool * 5 / 100.0)::int;
    v_admin := round(m.prize_pool * 5 / 100.0)::int;
  end if;
  v_room := m.fee_amount - v_platform - v_admin;
  if v_room < 0 then v_admin := greatest(0, v_admin + v_room); v_room := 0; end if;
  perform auric_record_fee(p_match, 'platform_fee', v_platform, 'Platform fee · part of the ' || m.fee_percent::text || '% total');
  perform auric_record_fee(p_match, 'admin_fee', v_admin, 'Admin fee · part of the ' || m.fee_percent::text || '% total');
  perform auric_record_fee(p_match, 'room_fee', v_room, 'Room charge · part of the ' || m.fee_percent::text || '% total');
  insert into tdm_results (id, match_id, winner_user_id, decision, reason, decided_by)
  values (p_match || ':' || p_decision, p_match, p_winner, p_decision, p_reason, p_actor)
  on conflict (id) do nothing;
  delete from tdm_active where match_id = p_match;
  insert into notifications (id, user_id, title, body) values (p_match || '-win', p_winner, 'TDM won', 'Prize added to your Auric wallet. ' || v_public);
  return 'ok';
exception when unique_violation then return 'duplicate';
end;
$fn$;

create or replace function tdm_resolve_timeouts() returns int language plpgsql as $fn$
declare r record; n int := 0; res text;
begin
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

create or replace function tdm_refund_match(p_match text, p_note text, p_actor text) returns text
language plpgsql as $fn$
declare m tdm_matches%rowtype; player record; v_public text;
begin
  select * into m from tdm_matches where id = p_match for update;
  if not found then return 'missing'; end if;
  if m.settled then return 'already'; end if;
  if m.status not in ('WAITING_FOR_PLAYER', 'WAITING_FOR_ROOM', 'WAITING_FOR_ROOM_JOINED', 'DISPUTED') then return 'bad_status'; end if;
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

create or replace function approve_deposit(p_id text, p_admin text) returns text
language plpgsql as $fn$
declare d deposits%rowtype; v_public text;
begin
  select * into d from deposits where id = p_id for update;
  if not found then return 'missing'; end if;
  if d.status <> 'pending' then return 'bad_status'; end if;
  update wallets set available_cents = available_cents + d.amount_cents where user_id = d.user_id;
  v_public := auric_txn('AUR-D-');
  insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note, public_id, source)
  values ('deposit-' || p_id, d.user_id, 'deposit', d.amount_cents, 'deposit', p_id, 'Deposit approved · UTR ' || d.utr, v_public, 'deposit');
  update deposits set status = 'approved', screenshot = null, public_id = v_public, reviewed_by = p_admin, reviewed_at = now()
  where id = p_id and status = 'pending';
  insert into notifications (id, user_id, title, body) values (p_id || '-ok', d.user_id, 'Deposit approved', 'Added to your Auric wallet. ' || v_public);
  return v_public;
exception when unique_violation then return 'duplicate';
end;
$fn$;

create or replace function reject_deposit(p_id text, p_admin text, p_reason text) returns text
language plpgsql as $fn$
declare d deposits%rowtype;
begin
  if coalesce(length(trim(p_reason)), 0) < 3 then return 'reason_required'; end if;
  select * into d from deposits where id = p_id for update;
  if not found then return 'missing'; end if;
  if d.status <> 'pending' then return 'bad_status'; end if;
  update deposits set status = 'rejected', rejection_reason = trim(p_reason), reviewed_by = p_admin, reviewed_at = now() where id = p_id;
  insert into notifications (id, user_id, title, body) values (p_id || '-rej', d.user_id, 'Deposit rejected', trim(p_reason));
  return 'ok';
end;
$fn$;

create or replace function grant_bonus(
  p_id text, p_admin text, p_user text, p_amount int, p_reason text, p_token text
) returns text language plpgsql as $fn$
declare v_public text; v_status text;
begin
  if p_amount <= 0 then return 'bad_amount'; end if;
  if coalesce(length(trim(p_reason)), 0) < 3 then return 'reason_required'; end if;
  select status into v_status from profiles where user_id = p_user for update;
  if v_status is null then return 'missing'; end if;
  if exists (select 1 from bonuses where client_token = p_token) then return 'duplicate'; end if;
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

create or replace function award_tournament(
  p_id text, p_admin text, p_tournament text, p_user text, p_amount int, p_note text
) returns text language plpgsql as $fn$
declare v_public text; v_status text;
begin
  if p_amount <= 0 then return 'bad_amount'; end if;
  select status into v_status from tournaments where id = p_tournament for update;
  if v_status is null then return 'missing'; end if;
  if v_status = 'cancelled' then return 'bad_status'; end if;
  if not exists (select 1 from tournament_players where tournament_id = p_tournament and user_id = p_user) then return 'not_registered'; end if;
  v_public := auric_txn('AUR-T-');
  insert into tournament_awards (id, tournament_id, user_id, amount_cents, public_id, note, awarded_by)
  values (p_id, p_tournament, p_user, p_amount, v_public, coalesce(nullif(trim(p_note), ''), 'Tournament winnings'), p_admin);
  update wallets set available_cents = available_cents + p_amount where user_id = p_user;
  insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note, public_id, source)
  values ('taward-' || p_id, p_user, 'credit', p_amount, 'tournament_payout', p_tournament || ':' || p_user, coalesce(nullif(trim(p_note), ''), 'Tournament winnings'), v_public, 'tournament');
  insert into notifications (id, user_id, title, body) values (p_id || '-tw', p_user, 'Tournament winnings', coalesce(nullif(trim(p_note), ''), 'Added to your wallet.') || ' ' || v_public);
  return v_public;
exception when unique_violation then return 'duplicate';
end;
$fn$;

create or replace function cancel_tournament(p_id text, p_actor text) returns text
language plpgsql as $fn$
declare player record; v_public text; v_status text; v_refunded boolean;
begin
  select status, refunded into v_status, v_refunded from tournaments where id = p_id for update;
  if v_status is null then return 'missing'; end if;
  if v_status = 'cancelled' or v_refunded then return 'already'; end if;
  for player in select user_id, entry_fee_paid from tournament_players where tournament_id = p_id loop
    if player.entry_fee_paid > 0 then
      update wallets set available_cents = available_cents + player.entry_fee_paid where user_id = player.user_id;
      v_public := auric_txn('AUR-RF-');
      insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note, public_id, source)
      values (p_id || ':' || player.user_id || ':t-refund', player.user_id, 'refund', player.entry_fee_paid, 'tournament_refund', p_id, 'Tournament cancelled', v_public, 'tournament');
      insert into notifications (id, user_id, title, body)
      values (p_id || '-' || left(player.user_id, 8) || '-tr', player.user_id, 'Tournament refund', 'Entry returned. ' || v_public);
    end if;
  end loop;
  update tournaments set status = 'cancelled', refunded = true, updated_at = now() where id = p_id;
  insert into admin_audit (id, admin_id, action, target_id, detail)
  values (p_id || ':cancel-audit', p_actor, 'cancel_tournament', p_id, 'Registrations refunded');
  return 'ok';
exception when unique_violation then return 'duplicate';
end;
$fn$;
