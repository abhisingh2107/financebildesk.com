-- Run this once on Neon if create_tdm_match still rejects ₹20/₹30
CREATE OR REPLACE FUNCTION public.create_tdm_match(p_user text, p_match text, p_code text, p_fee integer)
 RETURNS text
 LANGUAGE plpgsql
AS $function$
declare
  v_avail int;
  v_status text;
  v_version int;
  v_accepted int;
begin
  if p_fee not in (2000, 3000, 5000, 10000, 25000, 50000) then return 'bad_fee'; end if;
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
$function$;
