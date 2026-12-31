-- 3-minute lobby wait + 3-minute cancel-agree timeout
alter table tdm_matches
  add column if not exists cancel_requested_at timestamptz;

-- Application also resolves timeouts in API; this keeps cron path working.
create or replace function tdm_resolve_timeouts() returns int
language plpgsql
as $$
declare
  n int := 0;
  r record;
  code text;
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
      n := n + 1;
    exception when others then
      null;
    end;
  end loop;

  -- Cancel request not answered in 3 minutes → auto cancel both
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
      n := n + 1;
    exception when others then
      null;
    end;
  end loop;

  return n;
end;
$$;
