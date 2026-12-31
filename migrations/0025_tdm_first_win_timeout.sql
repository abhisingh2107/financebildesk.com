-- Restore first-Win auto settle after 5 minutes (broken when 0019 rewrote tdm_resolve_timeouts).
-- Also keeps lobby + cancel-agree timeouts from 0019.

create or replace function tdm_resolve_timeouts() returns int
language plpgsql as $fn$
declare
  n int := 0;
  r record;
  code text;
  res text;
begin
  -- Lobby: waiting for 2nd player more than 3 minutes
  for r in
    select m.id
    from tdm_matches m
    where m.settled = false
      and m.status = 'WAITING_FOR_PLAYER'
      and m.created_at < now() - interval '3 minutes'
      and (select count(*) from tdm_players p where p.match_id = m.id) < 2
  loop
    begin
      select tdm_refund_match(r.id, 'No opponent joined within 3 minutes', null) into code;
      if code = 'ok' then n := n + 1; end if;
    exception when others then null;
    end;
  end loop;

  -- Cancel request not answered in 3 minutes
  for r in
    select m.id
    from tdm_matches m
    where m.settled = false
      and m.cancel_requested_by is not null
      and m.cancel_requested_at is not null
      and m.cancel_requested_at < now() - interval '3 minutes'
      and m.status in ('WAITING_FOR_PLAYER', 'WAITING_FOR_ROOM', 'WAITING_FOR_ROOM_JOINED')
  loop
    begin
      select tdm_refund_match(r.id, 'Cancel request timed out (3 min) — auto refund', null) into code;
      if code = 'ok' then n := n + 1; end if;
    exception when others then null;
    end;
  end loop;

  -- Two results in → push to admin review if still waiting on screenshots
  update tdm_matches m
  set status = 'UNDER_ADMIN_REVIEW', updated_at = now()
  where m.status = 'WAITING_FOR_SCREENSHOT'
    and m.settled = false
    and (select count(*) from tdm_screenshots s where s.match_id = m.id) >= 2;

  -- First result only: if claim is WIN and 5 min passed with no second reply → auto-win
  for r in
    select m.id,
      (select s.user_id from tdm_screenshots s where s.match_id = m.id order by s.submitted_at asc, s.id asc limit 1) as first_user,
      (select s.claim from tdm_screenshots s where s.match_id = m.id order by s.submitted_at asc, s.id asc limit 1) as first_claim
    from tdm_matches m
    where m.settled = false
      and m.status in ('WAITING_FOR_SCREENSHOT', 'IN_PROGRESS')
      and m.screenshot_deadline is not null
      and m.screenshot_deadline <= now()
      and (select count(*) from tdm_screenshots s where s.match_id = m.id) = 1
      and (select count(*) from tdm_players p where p.match_id = m.id and p.result_claim is not null) = 1
    for update of m
  loop
    if r.first_user is not null and r.first_claim = 'win' then
      res := tdm_settle_winner(
        r.id, r.first_user,
        'Opponent did not respond within five minutes after the first Win claim.',
        'system', 'auto_timeout',
        array['WAITING_FOR_SCREENSHOT', 'IN_PROGRESS']::text[]
      );
      if res = 'ok' then n := n + 1; end if;
    else
      update tdm_matches set status = 'UNDER_ADMIN_REVIEW', updated_at = now()
      where id = r.id and settled = false;
    end if;
  end loop;

  return n;
end;
$fn$;
