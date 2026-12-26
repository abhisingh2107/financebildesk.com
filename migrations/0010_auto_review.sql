-- Automatic 10-second TDM result review + tournament chat + screenshot cleanup helpers.

alter table tdm_matches
  add column if not exists review_started_at timestamptz;

alter table tdm_matches drop constraint if exists tdm_matches_status_chk;
alter table tdm_matches add constraint tdm_matches_status_chk check (status in (
  'WAITING_FOR_PLAYER','WAITING_FOR_ROOM','WAITING_FOR_ROOM_JOINED','IN_PROGRESS',
  'WAITING_FOR_SCREENSHOT','REVIEW_IN_PROGRESS','UNDER_ADMIN_REVIEW','COMPLETED','DISPUTED','CANCELLED'
));

alter table player_warnings
  alter column issued_by drop not null;

-- Tournament lobby chat (keep only last 15 messages overall via prune)
create table if not exists tournament_chat (
  id text primary key,
  user_id text not null references profiles (user_id) on delete cascade,
  display_name text not null,
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists tournament_chat_created_idx on tournament_chat (created_at desc);

-- Resolve expired automatic reviews (NO warnings on WIN/NOT WIN cases)
create or replace function tdm_resolve_reviews() returns int
language plpgsql as $fn$
declare
  r record;
  n int := 0;
  res text;
  c1 text;
  c2 text;
  u1 text;
  u2 text;
begin
  for r in
    select m.id
    from tdm_matches m
    where m.status = 'REVIEW_IN_PROGRESS'
      and m.settled = false
      and m.review_started_at is not null
      and m.review_started_at + interval '10 seconds' <= now()
    for update of m
  loop
    select p.user_id, p.result_claim into u1, c1
    from tdm_players p where p.match_id = r.id and p.slot = 1;
    select p.user_id, p.result_claim into u2, c2
    from tdm_players p where p.match_id = r.id and p.slot = 2;

    if u1 is null or u2 is null or c1 is null or c2 is null then
      continue;
    end if;

    -- P1 WIN + P2 NOT WIN → P1 wins, no warning
    if c1 = 'win' and c2 = 'not_win' then
      res := tdm_settle_winner(
        r.id, u1,
        'Auto review (10s): Player 1 WIN, Player 2 NOT WIN. Winner: Player 1.',
        'system', 'auto_review_p1_win',
        array['REVIEW_IN_PROGRESS']::text[]
      );
      if res = 'ok' then
        insert into notifications (id, user_id, title, body)
        values (r.id || '-lose-auto', u2, 'Match result declared', 'Player 1 was declared the winner after auto review.')
        on conflict (id) do nothing;
        delete from tdm_screenshots where match_id = r.id;
        delete from tdm_match_chat where match_id = r.id;
        n := n + 1;
      end if;

    -- P1 NOT WIN + P2 WIN → P2 wins, no warning
    elsif c1 = 'not_win' and c2 = 'win' then
      res := tdm_settle_winner(
        r.id, u2,
        'Auto review (10s): Player 1 NOT WIN, Player 2 WIN. Winner: Player 2.',
        'system', 'auto_review_p2_win',
        array['REVIEW_IN_PROGRESS']::text[]
      );
      if res = 'ok' then
        insert into notifications (id, user_id, title, body)
        values (r.id || '-lose-auto', u1, 'Match result declared', 'Player 2 was declared the winner after auto review.')
        on conflict (id) do nothing;
        delete from tdm_screenshots where match_id = r.id;
        delete from tdm_match_chat where match_id = r.id;
        n := n + 1;
      end if;

    -- Both NOT WIN → refund both
    elsif c1 = 'not_win' and c2 = 'not_win' then
      res := tdm_refund_match(
        r.id,
        'Both players selected NOT WIN. Match cancelled and both entry fees refunded.',
        'system'
      );
      if res = 'ok' or res = 'already' then
        delete from tdm_screenshots where match_id = r.id;
        delete from tdm_match_chat where match_id = r.id;
        n := n + 1;
      end if;

    else
      -- Both WIN should be UNDER_ADMIN_REVIEW, not here
      update tdm_matches
      set status = 'UNDER_ADMIN_REVIEW', updated_at = now()
      where id = r.id and settled = false and status = 'REVIEW_IN_PROGRESS';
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
  if m.status not in (
    'WAITING_FOR_PLAYER', 'WAITING_FOR_ROOM', 'WAITING_FOR_ROOM_JOINED',
    'IN_PROGRESS', 'WAITING_FOR_SCREENSHOT', 'REVIEW_IN_PROGRESS',
    'UNDER_ADMIN_REVIEW', 'DISPUTED'
  ) then return 'bad_status'; end if;
  for player in select user_id from tdm_players where match_id = p_match order by slot loop
    update wallets set available_cents = available_cents + m.entry_fee where user_id = player.user_id;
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


-- Per-match TDM player chat (last 15 kept per match; purged on settle)
create table if not exists tdm_match_chat (
  id text primary key,
  match_id text not null references tdm_matches (id) on delete cascade,
  user_id text not null references profiles (user_id) on delete cascade,
  display_name text not null,
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists tdm_match_chat_match_idx on tdm_match_chat (match_id, created_at desc);
