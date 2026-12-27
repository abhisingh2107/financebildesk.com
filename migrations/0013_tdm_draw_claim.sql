-- Allow draw claims; refund when both draw / draw+not_win
alter table tdm_players drop constraint if exists tdm_players_claim_chk;
alter table tdm_players add constraint tdm_players_claim_chk
  check (result_claim is null or result_claim in ('win', 'not_win', 'draw'));

alter table tdm_screenshots drop constraint if exists tdm_shots_claim_chk;
alter table tdm_screenshots add constraint tdm_shots_claim_chk
  check (claim in ('win', 'not_win', 'draw'));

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

    elsif (c1 = 'not_win' and c2 = 'not_win')
       or (c1 = 'draw' and c2 = 'draw')
       or (c1 = 'draw' and c2 = 'not_win')
       or (c1 = 'not_win' and c2 = 'draw') then
      res := tdm_refund_match(
        r.id,
        'Match treated as draw / both not win. Both entry fees refunded.',
        'system'
      );
      if res = 'ok' or res = 'already' then
        delete from tdm_screenshots where match_id = r.id;
        delete from tdm_match_chat where match_id = r.id;
        n := n + 1;
      end if;

    else
      update tdm_matches
      set status = 'UNDER_ADMIN_REVIEW', updated_at = now()
      where id = r.id and settled = false and status = 'REVIEW_IN_PROGRESS';
    end if;
  end loop;
  return n;
end;
$fn$;
