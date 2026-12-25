-- TDM result policy: first result may be answered for five minutes.
-- The first screenshot only auto-wins on timeout when its claim is Win.
-- This preserves the existing wallet/ledger settlement function.
create or replace function tdm_resolve_timeouts() returns int language plpgsql as $fn$
declare r record; n int := 0; res text;
begin
  update tdm_matches m
  set status = 'UNDER_ADMIN_REVIEW', updated_at = now()
  where m.status = 'WAITING_FOR_SCREENSHOT'
    and m.settled = false
    and (select count(*) from tdm_screenshots s where s.match_id = m.id) >= 2;

  for r in
    select m.id,
      (select s.user_id from tdm_screenshots s where s.match_id = m.id order by s.submitted_at asc, s.id asc limit 1) as first_user,
      (select s.claim from tdm_screenshots s where s.match_id = m.id order by s.submitted_at asc, s.id asc limit 1) as first_claim
    from tdm_matches m
    where m.status = 'WAITING_FOR_SCREENSHOT' and m.settled = false
      and m.screenshot_deadline is not null and m.screenshot_deadline <= now()
      and (select count(*) from tdm_screenshots s where s.match_id = m.id) = 1
    for update of m
  loop
    if r.first_user is not null and r.first_claim = 'win' then
      res := tdm_settle_winner(r.id, r.first_user,
        'Opponent did not respond within five minutes after the first Win proof.',
        'system', 'auto_timeout', array['WAITING_FOR_SCREENSHOT']);
      if res = 'ok' then n := n + 1; end if;
    else
      update tdm_matches set status = 'UNDER_ADMIN_REVIEW', updated_at = now() where id = r.id and settled = false;
    end if;
  end loop;
  return n;
end;
$fn$;
