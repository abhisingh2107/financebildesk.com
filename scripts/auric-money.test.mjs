import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

async function boot() {
  const db = new PGlite();
  await db.waitReady;
  const files = readdirSync(new URL("../migrations/", import.meta.url))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  for (const name of files) {
    const sql = readFileSync(new URL(`../migrations/${name}`, import.meta.url), "utf8");
    await db.exec(sql);
  }
  return db;
}

async function person(db, id, email, cents, role = "user") {
  await db.query(
    `insert into "user" (id, name, email, "emailVerified") values ($1, $2, $3, true)`,
    [id, id, email],
  );
  await db.query(
    `insert into profiles (user_id, display_name, role) values ($1, $2, $3)`,
    [id, id, role],
  );
  await db.query(`insert into wallets (user_id, available_cents) values ($1, $2)`, [id, cents]);
  await db.query(`insert into bgmi_profiles (user_id, bgmi_uid, ign) values ($1, $2, $3)`, [
    id,
    id.replace(/\D/g, "").padEnd(8, "1").slice(0, 10),
    id.slice(0, 12),
  ]);
  await db.query(
    `insert into rule_acceptances (user_id, slug, version)
     select $1, 'tdm', version from site_rules where slug = 'tdm'`,
    [id],
  );
}

async function balance(db, id) {
  const rows = await db.query(`select available_cents from wallets where user_id = $1`, [id]);
  return Number(rows.rows[0].available_cents);
}

test("TDM entry debits once and a second create does not", async () => {
  const db = await boot();
  await person(db, "host", "host@auric.test", 20000);
  const first = await db.query(`select create_tdm_match('host', 'm1', 'ROOM01', 5000) as code`);
  assert.equal(first.rows[0].code, "ok");
  assert.equal(await balance(db, "host"), 15000);
  const second = await db.query(`select create_tdm_match('host', 'm2', 'ROOM02', 5000) as code`);
  assert.equal(second.rows[0].code, "busy");
  assert.equal(await balance(db, "host"), 15000);
  const ledger = await db.query(`select count(*)::int as n from ledger where user_id = 'host' and ref_type = 'tdm_entry'`);
  assert.equal(Number(ledger.rows[0].n), 1);
});

test("joining debits the guest once and a closed seat does not", async () => {
  const db = await boot();
  await person(db, "host", "host@auric.test", 20000);
  await person(db, "guest", "guest@auric.test", 20000);
  await person(db, "late", "late@auric.test", 20000);
  assert.equal((await db.query(`select create_tdm_match('host', 'm1', 'ROOM01', 10000) as code`)).rows[0].code, "ok");
  const joined = await db.query(`select join_tdm_match('guest', 'm1') as code`);
  assert.equal(joined.rows[0].code, "WAITING_FOR_ROOM");
  assert.equal(await balance(db, "guest"), 10000);
  const late = await db.query(`select join_tdm_match('late', 'm1') as code`);
  assert.equal(late.rows[0].code, "closed");
  assert.equal(await balance(db, "late"), 20000);
});

test("deposit approval credits once and then drops the screenshot", async () => {
  const db = await boot();
  await person(db, "payer", "payer@auric.test", 0);
  await db.query(
    `insert into deposits (id, user_id, amount_cents, utr, screenshot, status) values ('d1', 'payer', 2500, 'UTR123456', 'data:image/png;base64,aaa', 'pending')`,
  );
  const approved = await db.query(`select approve_deposit('d1', 'admin') as code`);
  assert.match(approved.rows[0].code, /^AUR-D-/);
  assert.equal(await balance(db, "payer"), 2500);
  const row = await db.query(`select status, screenshot from deposits where id = 'd1'`);
  assert.equal(row.rows[0].status, "approved");
  assert.equal(row.rows[0].screenshot, null);
  const again = await db.query(`select approve_deposit('d1', 'admin') as code`);
  assert.equal(again.rows[0].code, "bad_status");
  assert.equal(await balance(db, "payer"), 2500);
});

test("rejected deposits keep the screenshot and do not credit", async () => {
  const db = await boot();
  await person(db, "payer", "payer@auric.test", 100);
  await db.query(
    `insert into deposits (id, user_id, amount_cents, utr, screenshot, status) values ('d2', 'payer', 900, 'UTR654321', 'shot', 'pending')`,
  );
  const rejected = await db.query(`select reject_deposit('d2', 'admin', 'UTR mismatch') as code`);
  assert.equal(rejected.rows[0].code, "ok");
  assert.equal(await balance(db, "payer"), 100);
  const row = await db.query(`select status, screenshot from deposits where id = 'd2'`);
  assert.equal(row.rows[0].status, "rejected");
  assert.equal(row.rows[0].screenshot, "shot");
});

test("approval without a wallet keeps the screenshot", async () => {
  const db = await boot();
  await db.query(`insert into "user" (id, name, email, "emailVerified") values ('bare', 'bare', 'bare@auric.test', true)`);
  await db.query(`insert into profiles (user_id, display_name) values ('bare', 'bare')`);
  await db.query(
    `insert into deposits (id, user_id, amount_cents, utr, screenshot, status) values ('d3', 'bare', 500, 'UTR000111', 'keep-me', 'pending')`,
  );
  const result = await db.query(`select approve_deposit('d3', 'admin') as code`);
  assert.equal(result.rows[0].code, "no_wallet");
  const row = await db.query(`select status, screenshot from deposits where id = 'd3'`);
  assert.equal(row.rows[0].status, "pending");
  assert.equal(row.rows[0].screenshot, "keep-me");
});

test("bonus credits the same wallet once", async () => {
  const db = await boot();
  await person(db, "player", "player@auric.test", 100);
  const first = await db.query(`select grant_bonus('b1', 'admin', 'player', 700, 'Goodwill', 'token-1') as code`);
  assert.match(first.rows[0].code, /^AUR-B-/);
  const second = await db.query(`select grant_bonus('b2', 'admin', 'player', 700, 'Goodwill', 'token-1') as code`);
  assert.equal(second.rows[0].code, "duplicate");
  assert.equal(await balance(db, "player"), 800);
  const ledger = await db.query(`select count(*)::int as n from ledger where user_id = 'player' and ref_type = 'bonus'`);
  assert.equal(Number(ledger.rows[0].n), 1);
});

test("staff can refund an in-progress match once", async () => {
  const db = await boot();
  await person(db, "host", "host@auric.test", 0);
  await person(db, "guest", "guest@auric.test", 0);
  await db.query(
    `insert into tdm_matches (id, code, entry_fee, status, created_by, prize_pool, room_source, fee_percent, fee_amount, winner_payout)
     values ('live', 'LIVE01', 5000, 'IN_PROGRESS', 'host', 10000, 'player', 10, 1000, 9000)`,
  );
  await db.query(`insert into tdm_players (match_id, user_id, slot) values ('live', 'host', 1), ('live', 'guest', 2)`);
  await db.query(`insert into tdm_active (user_id, match_id) values ('host', 'live'), ('guest', 'live')`);
  const refunded = await db.query(`select tdm_refund_match('live', 'Staff refund', 'admin') as code`);
  assert.equal(refunded.rows[0].code, "ok");
  assert.equal(await balance(db, "host"), 5000);
  assert.equal(await balance(db, "guest"), 5000);
  const again = await db.query(`select tdm_refund_match('live', 'Staff refund', 'admin') as code`);
  assert.equal(again.rows[0].code, "already");
  assert.equal(await balance(db, "host"), 5000);
});

test("one late screenshot pays the first submitter once", async () => {
  const db = await boot();
  await person(db, "host", "host@auric.test", 0);
  await person(db, "guest", "guest@auric.test", 0);
  await db.query(
    `insert into tdm_matches (
       id, code, entry_fee, status, created_by, prize_pool, room_source, fee_percent, fee_amount, winner_payout,
       screenshot_deadline, settled
     ) values (
       'shot', 'SHOT01', 5000, 'WAITING_FOR_SCREENSHOT', 'host', 10000, 'admin', 15, 1500, 8500,
       now() - interval '1 minute', false
     )`,
  );
  await db.query(`insert into tdm_players (match_id, user_id, slot) values ('shot', 'host', 1), ('shot', 'guest', 2)`);
  await db.query(
    `insert into tdm_screenshots (id, match_id, user_id, image_data, claim) values ('s1', 'shot', 'host', 'img', 'win')`,
  );
  const settled = await db.query(`select tdm_resolve_timeouts() as n`);
  assert.equal(Number(settled.rows[0].n), 1);
  assert.equal(await balance(db, "host"), 8500);
  assert.equal(await balance(db, "guest"), 0);
  const again = await db.query(`select tdm_resolve_timeouts() as n`);
  assert.equal(Number(again.rows[0].n), 0);
  assert.equal(await balance(db, "host"), 8500);
  const payouts = await db.query(`select count(*)::int as n from ledger where ref_type = 'tdm_payout'`);
  assert.equal(Number(payouts.rows[0].n), 1);
});

test("two screenshots go to admin review instead of an automatic payout", async () => {
  const db = await boot();
  await person(db, "host", "host@auric.test", 0);
  await person(db, "guest", "guest@auric.test", 0);
  await db.query(
    `insert into tdm_matches (
       id, code, entry_fee, status, created_by, prize_pool, room_source, fee_percent, fee_amount, winner_payout,
       screenshot_deadline, settled
     ) values (
       'both', 'BOTH01', 5000, 'WAITING_FOR_SCREENSHOT', 'host', 10000, 'player', 10, 1000, 9000,
       now() - interval '1 minute', false
     )`,
  );
  await db.query(`insert into tdm_players (match_id, user_id, slot) values ('both', 'host', 1), ('both', 'guest', 2)`);
  await db.query(
    `insert into tdm_screenshots (id, match_id, user_id, image_data, claim) values
     ('s1', 'both', 'host', 'img', 'win'), ('s2', 'both', 'guest', 'img', 'win')`,
  );
  const settled = await db.query(`select tdm_resolve_timeouts() as n`);
  assert.equal(Number(settled.rows[0].n), 0);
  const status = await db.query(`select status, settled from tdm_matches where id = 'both'`);
  assert.equal(status.rows[0].status, "UNDER_ADMIN_REVIEW");
  assert.equal(status.rows[0].settled, false);
  assert.equal(await balance(db, "host"), 0);
});

test("suspension requires verified evidence and stores the reason", async () => {
  const db = await boot();
  await person(db, "admin", "admin@auric.test", 0, "admin");
  await person(db, "player", "player@auric.test", 0);
  await db.query(
    `insert into cheat_reports (id, reporter_id, accused_user_id, message, evidence, status)
     values ('r1', 'admin', 'player', 'ESP on the hill', 'data:image/png;base64,bbb', 'pending')`,
  );
  const blocked = await db.query(`select suspend_for_evidence('admin', 'player', 'r1', 'Confirmed ESP in the replay') as code`);
  assert.equal(blocked.rows[0].code, "not_verified");
  const still = await db.query(`select status from profiles where user_id = 'player'`);
  assert.equal(still.rows[0].status, "active");
  const verified = await db.query(
    `select review_cheat_report('admin', 'r1', 'verify', 'Clip matches the kill feed', 'player') as code`,
  );
  assert.equal(verified.rows[0].code, "ok");
  const suspended = await db.query(
    `select suspend_for_evidence('admin', 'player', 'r1', 'Confirmed ESP in the replay') as code`,
  );
  assert.equal(suspended.rows[0].code, "ok");
  const profile = await db.query(`select status, suspension_reason, suspended_report_id from profiles where user_id = 'player'`);
  assert.equal(profile.rows[0].status, "suspended");
  assert.equal(profile.rows[0].suspension_reason, "Confirmed ESP in the replay");
  assert.equal(profile.rows[0].suspended_report_id, "r1");
});

async function seated(db, id, code, source, percent, fee, payout) {
  await db.query(
    `insert into tdm_matches (
       id, code, entry_fee, status, created_by, prize_pool, room_source, fee_percent, fee_amount, winner_payout, settled
     ) values ($1, $2, 5000, 'UNDER_ADMIN_REVIEW', 'host', 10000, $3, $4, $5, $6, false)`,
    [id, code, source, percent, fee, payout],
  );
  await db.query(`insert into tdm_players (match_id, user_id, slot) values ($1, 'host', 1), ($1, 'guest', 2)`, [id]);
}

test("player room pays 90 percent once and the 10 percent fee splits cleanly", async () => {
  const db = await boot();
  await person(db, "host", "host@auric.test", 0);
  await person(db, "guest", "guest@auric.test", 0);
  await seated(db, "fee10", "FEE10", "player", 10, 1000, 9000);
  const paid = await db.query(
    `select tdm_settle_winner('fee10', 'guest', 'Admin review', 'admin', 'admin_winner', array['UNDER_ADMIN_REVIEW']) as code`,
  );
  assert.equal(paid.rows[0].code, "ok");
  assert.equal(await balance(db, "guest"), 9000);
  assert.equal(await balance(db, "host"), 0);
  const again = await db.query(
    `select tdm_settle_winner('fee10', 'host', 'Admin review', 'admin', 'admin_winner', array['UNDER_ADMIN_REVIEW']) as code`,
  );
  assert.equal(again.rows[0].code, "already");
  assert.equal(await balance(db, "guest"), 9000);
  const fees = await db.query(
    `select ref_type, amount_cents from ledger where user_id = 'platform' and ref_id = 'fee10' order by ref_type`,
  );
  const parts = Object.fromEntries(fees.rows.map((row) => [row.ref_type, Number(row.amount_cents)]));
  assert.equal(parts.platform_fee, 400);
  assert.equal(parts.admin_fee, 300);
  assert.equal(parts.room_fee, 300);
  assert.equal(parts.platform_fee + parts.admin_fee + parts.room_fee, 1000);
});

test("admin room pays 85 percent and the 15 percent fee splits cleanly", async () => {
  const db = await boot();
  await person(db, "host", "host@auric.test", 0);
  await person(db, "guest", "guest@auric.test", 0);
  await seated(db, "fee15", "FEE15", "admin", 15, 1500, 8500);
  const paid = await db.query(
    `select tdm_settle_winner('fee15', 'host', 'Staff room', 'admin', 'admin_winner', array['UNDER_ADMIN_REVIEW']) as code`,
  );
  assert.equal(paid.rows[0].code, "ok");
  assert.equal(await balance(db, "host"), 8500);
  const fees = await db.query(`select coalesce(sum(amount_cents), 0)::int as n from ledger where ref_id = 'fee15' and kind = 'fee'`);
  assert.equal(Number(fees.rows[0].n), 1500);
  const payouts = await db.query(`select count(*)::int as n from ledger where ref_type = 'tdm_payout' and ref_id = 'fee15'`);
  assert.equal(Number(payouts.rows[0].n), 1);
});

test("fees lock at 10 or 15 only after the room source is known and both players are seated", async () => {
  const db = await boot();
  await person(db, "host", "host@auric.test", 20000);
  await person(db, "guest", "guest@auric.test", 20000);
  assert.equal((await db.query(`select create_tdm_match('host', 'room', 'ROOM99', 10000) as code`)).rows[0].code, "ok");
  await db.query(`update tdm_players set has_room_card = true where match_id = 'room' and slot = 1`);
  const saved = await db.query(
    `with who as (
       select p.user_id from tdm_players p
       join tdm_matches m on m.id = p.match_id
       where p.match_id = 'room' and p.user_id = 'host' and p.has_room_card is true
         and m.settled = false and m.notified_at is null
         and m.status in ('WAITING_FOR_PLAYER', 'WAITING_FOR_ROOM')
         and not exists (select 1 from tdm_rooms r where r.match_id = m.id)
         and p.slot = 1
     ),
     ins as (
       insert into tdm_rooms (match_id, room_id, room_password, provided_by, provider_role)
       select 'room', 'ROOM1234', 'pass', 'host', 'player' from who
       returning match_id
     )
     update tdm_matches m
     set room_source = 'player',
         status = case when (select count(*) from tdm_players where match_id = m.id) < 2 then 'WAITING_FOR_PLAYER' else 'WAITING_FOR_ROOM_JOINED' end
     where m.id = 'room' and exists (select 1 from ins)
     returning status`,
  );
  assert.equal(saved.rows[0].status, "WAITING_FOR_PLAYER");
  assert.equal((await db.query(`select join_tdm_match('guest', 'room') as code`)).rows[0].code, "WAITING_FOR_ROOM_JOINED");
  await db.query(`update tdm_players set has_room_card = true where match_id = 'room' and slot = 2`);
  const blocked = await db.query(
    `with who as (
       select p.user_id from tdm_players p
       join tdm_matches m on m.id = p.match_id
       where p.match_id = 'room' and p.user_id = 'guest' and p.has_room_card is true
         and m.status in ('WAITING_FOR_PLAYER', 'WAITING_FOR_ROOM')
         and not exists (select 1 from tdm_rooms r where r.match_id = m.id)
         and p.slot = 2
         and exists (select 1 from tdm_players h where h.match_id = p.match_id and h.slot = 1 and h.has_room_card is false)
     )
     insert into tdm_rooms (match_id, room_id, room_password, provided_by, provider_role)
     select 'room', 'OTHER999', 'nope', 'guest', 'player' from who
     returning match_id`,
  );
  assert.equal(blocked.rows.length, 0);
  const room = await db.query(`select room_id, provider_role from tdm_rooms where match_id = 'room'`);
  assert.equal(room.rows[0].room_id, "ROOM1234");
  assert.equal(room.rows[0].provider_role, "player");
  await db.query(
    `update tdm_matches m
     set fee_percent = case when m.room_source = 'player' then 10 else 15 end,
         fee_amount = (round(m.entry_fee * 2 * (case when m.room_source = 'player' then 10 else 15 end) / 100.0))::int,
         winner_payout = m.entry_fee * 2 - (round(m.entry_fee * 2 * (case when m.room_source = 'player' then 10 else 15 end) / 100.0))::int
     where m.id = 'room' and m.room_source is not null and m.fee_percent is null
       and (select count(*) from tdm_players where match_id = m.id) = 2`,
  );
  const fees = await db.query(`select fee_percent, fee_amount, winner_payout from tdm_matches where id = 'room'`);
  assert.equal(Number(fees.rows[0].fee_percent), 10);
  assert.equal(Number(fees.rows[0].fee_amount), 2000);
  assert.equal(Number(fees.rows[0].winner_payout), 18000);
  await db.query(`update tdm_players set room_joined_at = now() where match_id = 'room' and slot = 1`);
  const early = await db.query(
    `update tdm_matches m set status = 'IN_PROGRESS'
     where m.id = 'room' and m.status = 'WAITING_FOR_ROOM_JOINED'
       and (select count(*) from tdm_players p where p.match_id = m.id and p.room_joined_at is not null) = 2
     returning status`,
  );
  assert.equal(early.rows.length, 0);
  await db.query(`update tdm_players set room_joined_at = now() where match_id = 'room' and slot = 2`);
  const started = await db.query(
    `update tdm_matches m set status = 'IN_PROGRESS'
     where m.id = 'room' and m.status = 'WAITING_FOR_ROOM_JOINED'
       and (select count(*) from tdm_players p where p.match_id = m.id and p.room_joined_at is not null) = 2
     returning status`,
  );
  assert.equal(started.rows[0].status, "IN_PROGRESS");
  await db.query(
    `insert into tdm_matches (id, code, entry_fee, status, created_by, prize_pool)
     values ('open2', 'OPEN02', 5000, 'WAITING_FOR_ROOM', 'host', 10000)`,
  );
  await db.query(
    `insert into tdm_players (match_id, user_id, slot, has_room_card)
     values ('open2', 'host', 1, true), ('open2', 'guest', 2, true)`,
  );
  const guestRoom = await db.query(
    `with who as (
       select p.user_id from tdm_players p
       join tdm_matches m on m.id = p.match_id
       where p.match_id = 'open2' and p.user_id = 'guest' and p.has_room_card is true
         and m.status in ('WAITING_FOR_PLAYER', 'WAITING_FOR_ROOM')
         and not exists (select 1 from tdm_rooms r where r.match_id = m.id)
         and (
           p.slot = 1
           or (p.slot = 2 and exists (
             select 1 from tdm_players h where h.match_id = p.match_id and h.slot = 1 and h.has_room_card is false
           ))
         )
     )
     insert into tdm_rooms (match_id, room_id, room_password, provided_by, provider_role)
     select 'open2', 'GUEST999', 'nope', 'guest', 'player' from who
     returning match_id`,
  );
  assert.equal(guestRoom.rows.length, 0);
  await db.query(`update tdm_players set has_room_card = false where match_id = 'open2' and slot = 1`);
  const guestOwnCard = await db.query(
    `with who as (
       select p.user_id from tdm_players p
       join tdm_matches m on m.id = p.match_id
       where p.match_id = 'open2' and p.user_id = 'guest' and p.has_room_card is true
         and m.status in ('WAITING_FOR_PLAYER', 'WAITING_FOR_ROOM')
         and not exists (select 1 from tdm_rooms r where r.match_id = m.id)
         and p.slot = 2
         and exists (select 1 from tdm_players h where h.match_id = p.match_id and h.slot = 1 and h.has_room_card is false)
     )
     insert into tdm_rooms (match_id, room_id, room_password, provided_by, provider_role)
     select 'open2', 'GUEST999', 'okpw', 'guest', 'player' from who
     returning match_id`,
  );
  assert.equal(guestOwnCard.rows.length, 1);
});

test("tournament entry debits the same wallet once", async () => {
  const db = await boot();
  await person(db, "player", "player@auric.test", 8000);
  await db.query(
    `insert into tournaments (id, title, entry_fee, prize_pool, status, created_by)
     values ('cup', 'Friday cup', 5000, 20000, 'open', 'player')`,
  );
  const join = `
    with cup as (
      select id, entry_fee, max_players from tournaments where id = 'cup' and status = 'open' for update
    ),
    eligible as (
      select c.id, c.entry_fee from cup c
      join wallets w on w.user_id = 'player'
      where w.available_cents >= c.entry_fee
        and (select count(*) from tournament_players tp where tp.tournament_id = c.id) < c.max_players
        and not exists (select 1 from tournament_players tp where tp.tournament_id = c.id and tp.user_id = 'player')
    ),
    debit as (
      update wallets w set available_cents = w.available_cents - e.entry_fee
      from eligible e where w.user_id = 'player' and w.available_cents >= e.entry_fee
      returning e.entry_fee
    ),
    seat as (
      insert into tournament_players (tournament_id, user_id, ign, bgmi_uid, entry_fee_paid)
      select 'cup', 'player', 'player', '11111111', entry_fee from debit
      returning user_id
    )
    insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note, public_id, source)
    select 'cup:player:t-entry', 'player', 'debit', 5000, 'tournament_entry', 'cup', 'Tournament entry', auric_txn('AUR-T-'), 'tournament'
    from seat
    returning id`;
  assert.equal((await db.query(join)).rows.length, 1);
  assert.equal(await balance(db, "player"), 3000);
  assert.equal((await db.query(join)).rows.length, 0);
  assert.equal(await balance(db, "player"), 3000);
});

