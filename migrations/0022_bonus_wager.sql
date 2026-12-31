-- Bonus wager: 3x play-through before withdraw
alter table wallets
  add column if not exists wager_remaining_cents int not null default 0
  constraint wallets_wager_nonneg check (wager_remaining_cents >= 0);

-- Reduce remaining wager when user plays (TDM / tournament entry)
create or replace function apply_wager_play(p_user text, p_amount int)
returns void language plpgsql as $fn$
begin
  if p_amount is null or p_amount <= 0 then return; end if;
  update wallets
    set wager_remaining_cents = greatest(0, wager_remaining_cents - p_amount)
  where user_id = p_user;
end;
$fn$;

-- Admin set absolute remaining wager (paise)
create or replace function admin_set_wager(p_user text, p_remaining int)
returns text language plpgsql as $fn$
begin
  if p_remaining is null or p_remaining < 0 then return 'bad_amount'; end if;
  update wallets set wager_remaining_cents = p_remaining where user_id = p_user;
  if not found then return 'no_wallet'; end if;
  return 'ok';
end;
$fn$;

-- Bonus credit adds 3x wager requirement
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
  update wallets
    set available_cents = available_cents + p_amount,
        wager_remaining_cents = wager_remaining_cents + (p_amount * 3)
  where user_id = p_user;
  insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note, public_id, source)
  values ('bonus-' || p_id, p_user, 'bonus', p_amount, 'bonus', p_id, 'Bonus: ' || trim(p_reason), v_public, 'bonus');
  insert into notifications (id, user_id, title, body)
  values (
    p_id || '-b', p_user, 'Bonus added',
    trim(p_reason) || ' · Wager ' || (p_amount * 3 / 100.0)::text || ' needed before withdraw · ' || v_public
  );
  return v_public;
exception when unique_violation then return 'duplicate';
end;
$fn$;

-- Block withdraw while wager remaining
create or replace function request_withdrawal(
  p_id text, p_user text, p_amount int, p_method text, p_upi text, p_holder text, p_bank text, p_account text, p_ifsc text
) returns text language plpgsql as $fn$
declare
  v_status text; v_avail int; v_min int; v_max int; v_methods jsonb; v_maint boolean; v_open int; v_wager int;
begin
  select status into v_status from profiles where user_id = p_user for update;
  if v_status is null then return 'no_profile'; end if;
  if v_status <> 'active' then return 'suspended'; end if;

  select maintenance_mode, min_withdraw_cents, max_withdraw_cents, payment_methods
    into v_maint, v_min, v_max, v_methods
  from platform_settings where id = 1;
  if v_maint then return 'maintenance'; end if;
  if p_amount < v_min then return 'below_min'; end if;
  if p_amount > v_max then return 'above_max'; end if;
  if p_method not in (select jsonb_array_elements_text(v_methods)) then return 'method_disabled'; end if;
  if p_method = 'upi' and coalesce(length(trim(p_upi)), 0) < 5 then return 'upi_required'; end if;
  if p_method = 'bank' and (
    coalesce(length(trim(p_holder)), 0) < 2
    or coalesce(length(trim(p_account)), 0) < 6
    or coalesce(length(trim(p_ifsc)), 0) < 8
  ) then return 'bank_required'; end if;

  select available_cents, coalesce(wager_remaining_cents, 0)
    into v_avail, v_wager
  from wallets where user_id = p_user for update;
  if v_avail is null then return 'no_wallet'; end if;
  if v_wager > 0 then return 'wager_locked'; end if;

  select count(*) into v_open from withdrawals
  where user_id = p_user and status in ('pending', 'approved', 'processing');
  if v_open > 0 then return 'duplicate'; end if;
  if v_avail < p_amount then return 'insufficient'; end if;

  update wallets set available_cents = available_cents - p_amount where user_id = p_user;

  insert into withdrawals (
    id, user_id, amount_cents, method, upi_id, account_holder, bank_name, account_number, ifsc, status
  ) values (
    p_id, p_user, p_amount, p_method,
    nullif(trim(p_upi), ''), nullif(trim(p_holder), ''), nullif(trim(p_bank), ''),
    nullif(trim(p_account), ''), nullif(upper(trim(p_ifsc)), ''), 'pending'
  );

  insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note)
  values (p_id || '-hold', p_user, 'hold', p_amount, 'withdrawal', p_id, 'Reserved for withdrawal');

  return 'ok';
exception
  when unique_violation then
    return 'duplicate';
end;
$fn$;
