-- TDM wager counts only when a match is completed (win or loss).
-- Cancel / refund / draw does not reduce the play-through.

create table if not exists wager_plays (
  user_id text not null,
  ref_type text not null,
  ref_id text not null,
  amount_cents int not null,
  primary key (user_id, ref_type, ref_id)
);

-- Open matches were already charged at create/join. Mark them so a later
-- cancel gives the wager back, and a later win/loss does not charge twice.
insert into wager_plays (user_id, ref_type, ref_id, amount_cents)
select p.user_id, 'tdm', m.id, m.entry_fee
from tdm_players p
join tdm_matches m on m.id = p.match_id
where m.settled = false and m.entry_fee > 0
on conflict (user_id, ref_type, ref_id) do nothing;

create or replace function apply_wager_play_once(p_user text, p_ref text, p_amount int)
returns void language plpgsql as $fn$
declare v_id text;
begin
  if p_user is null or p_amount is null or p_amount <= 0 then return; end if;
  insert into wager_plays (user_id, ref_type, ref_id, amount_cents)
  values (p_user, 'tdm', p_ref, p_amount)
  on conflict (user_id, ref_type, ref_id) do nothing
  returning user_id into v_id;
  if v_id is null then return; end if;
  update wallets
    set wager_remaining_cents = greatest(0, wager_remaining_cents - p_amount)
  where user_id = p_user;
end;
$fn$;

create or replace function reverse_wager_play(p_user text, p_ref text)
returns void language plpgsql as $fn$
declare v_amount int;
begin
  delete from wager_plays
  where user_id = p_user and ref_type = 'tdm' and ref_id = p_ref
  returning amount_cents into v_amount;
  if v_amount is null or v_amount <= 0 then return; end if;
  update wallets
    set wager_remaining_cents = wager_remaining_cents + v_amount
  where user_id = p_user;
end;
$fn$;

create or replace function tdm_settle_winner(
  p_match text, p_winner text, p_reason text, p_actor text, p_decision text, p_statuses text[]
) returns text language plpgsql as $fn$
declare
  m tdm_matches%rowtype;
  v_platform int; v_admin int; v_room int; v_public text;
  player record;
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
  -- Both players: entry fee counts as wager only because the match finished (win or loss).
  for player in select user_id from tdm_players where match_id = p_match loop
    perform apply_wager_play_once(player.user_id, p_match, m.entry_fee);
  end loop;
  delete from tdm_active where match_id = p_match;
  insert into notifications (id, user_id, title, body) values (p_match || '-win', p_winner, 'TDM won', 'Prize added to your Auric wallet. ' || v_public);
  return 'ok';
exception when unique_violation then return 'duplicate';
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
    'IN_PROGRESS', 'WAITING_FOR_SCREENSHOT', 'REVIEW_IN_PROGRESS',
    'UNDER_ADMIN_REVIEW', 'DISPUTED'
  ) then return 'bad_status'; end if;
  for player in select user_id from tdm_players where match_id = p_match order by slot loop
    update wallets set available_cents = available_cents + m.entry_fee where user_id = player.user_id;
    perform reverse_wager_play(player.user_id, p_match);
    v_public := auric_txn('AUR-RF-');
    insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note, public_id, source)
    values (p_match || ':' || player.user_id || ':refund', player.user_id, 'refund', m.entry_fee, 'tdm_refund', p_match, p_note, v_public, 'tdm');
    insert into notifications (id, user_id, title, body)
    values (p_match || '-' || left(player.user_id, 8) || '-rf', player.user_id, 'TDM refund', p_note || ' ' || v_public)
    on conflict (id) do nothing;
  end loop;
  update tdm_matches set status = 'CANCELLED', settled = true, result_reason = p_note, updated_at = now() where id = p_match;
  insert into tdm_results (id, match_id, decision, reason, decided_by)
  values (p_match || ':cancel', p_match, 'refund', p_note, p_actor) on conflict (id) do nothing;
  delete from tdm_active where match_id = p_match;
  delete from tdm_screenshots where match_id = p_match;
  delete from tdm_match_chat where match_id = p_match;
  return 'ok';
exception when unique_violation then return 'duplicate';
end;
$fn$;
