import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql, type Sql } from "@/lib/db";
import { pruneUserNotifications } from "@/lib/notifications-prune";

const FEES = [20, 30, 50, 100, 250, 500] as const;

function stamp(value: unknown): string | null {
  if (value == null) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asStringList(value: unknown, max = 5): string[] {
  let raw = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw) as unknown;
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    out.push(trimmed);
    if (out.length >= max) break;
  }
  return out;
}

async function ensureDepositSlotColumns(sql: Sql) {
  await sql`alter table platform_settings add column if not exists deposit_qr text`;
  await sql`alter table platform_settings add column if not exists deposit_upis jsonb not null default '[]'::jsonb`;
  await sql`alter table platform_settings add column if not exists deposit_qrs jsonb not null default '[]'::jsonb`;
  await sql`alter table deposits add column if not exists paid_upi text`;
}

function need(message: string): never {
  throw new Error(message);
}

function cleanBgmi(uidRaw: unknown, ignRaw: unknown) {
  const bgmiUid = String(uidRaw ?? "").trim();
  const ign = String(ignRaw ?? "").trim();
  if (!/^\d{6,15}$/.test(bgmiUid)) need("BGMI UID should be 6–15 digits.");
  if (!/^[\w .]{2,16}$/.test(ign)) need("BGMI name should be 2–16 characters.");
  return { bgmiUid, ign };
}

function cleanRoom(idRaw: unknown, passwordRaw: unknown) {
  const roomId = String(idRaw ?? "").trim();
  const roomPassword = String(passwordRaw ?? "").trim();
  if (!/^[A-Za-z0-9]{4,16}$/.test(roomId)) need("Room ID should be 4–16 letters or numbers.");
  if (roomPassword.length < 3 || roomPassword.length > 16 || /\s/.test(roomPassword)) {
    need("Password should be 3–16 characters with no spaces.");
  }
  return { roomId, roomPassword };
}

function cleanShot(raw: unknown) {
  if (typeof raw !== "string" || raw.length < 40 || raw.length > 450000) need("Screenshot is missing or too large.");
  if (!/^data:image\/(jpeg|png|webp);base64,/.test(raw)) need("Upload a JPG, PNG, or WebP screenshot.");
  return raw;
}

function feePaise(value: unknown) {
  const rupees = Number(value);
  if (!(FEES as readonly number[]).includes(rupees)) need("Pick an entry of ₹20, ₹30, ₹50, ₹100, ₹250, or ₹500.");
  return rupees * 100;
}

function rupeesToPaise(value: unknown, label: string) {
  const rupees = Number(value);
  if (!Number.isFinite(rupees) || rupees <= 0 || rupees > 1000000) need(`Enter a valid ${label}.`);
  return Math.round(rupees * 100);
}

function matchCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  let out = "";
  for (const byte of bytes) out += alphabet[byte % alphabet.length]!;
  return out;
}

async function assertActive(sql: Sql, userId: string) {
  const rows = await sql<{ status: string }>`select status from profiles where user_id = ${userId}`;
  if (rows[0]?.status !== "active") need("Your account is suspended.");
}

async function requireAdmin(sql: Sql, userId: string) {
  const rows = await sql<{ role: string; status: string; is_owner: boolean }>`
    select role, status, coalesce(is_owner, false) as is_owner from profiles where user_id = ${userId}
  `;
  if (rows[0]?.role !== "admin") need("Admins only.");
  if (rows[0].status === "suspended") need("Your account is suspended.");
  if (!rows[0].is_owner) {
    const ap = await sql<{ status: string }>`
      select status from admin_permissions where user_id = ${userId}
    `;
    if (!ap[0] || ap[0].status !== "active") need("Secondary admin access is suspended or not configured.");
  }
}

async function requireAdminPerm(sql: Sql, userId: string, perm: string) {
  await requireAdmin(sql, userId);
  const rows = await sql<{ is_owner: boolean; perms: Record<string, boolean> | null; perm_status: string | null }>`
    select p.is_owner, ap.permissions as perms, ap.status as perm_status
    from profiles p
    left join admin_permissions ap on ap.user_id = p.user_id
    where p.user_id = ${userId}
  `;
  const row = rows[0];
  if (!row) need("Admins only.");
  if (row.is_owner) return;
  if (row.perm_status !== "active") need("Secondary admin access is suspended.");
  if (!row.perms || row.perms[perm] !== true) need(`Missing required admin permission: ${perm}`);
}

async function touch(sql: Sql, userId: string) {
  await sql`
    insert into presence (user_id, last_seen) values (${userId}, now())
    on conflict (user_id) do update set last_seen = now()
  `;
}

async function audit(sql: Sql, adminId: string, action: string, targetId: string | null, detail: string) {
  await sql`
    insert into admin_audit (id, admin_id, action, target_id, detail)
    values (${crypto.randomUUID()}, ${adminId}, ${action}, ${targetId}, ${detail})
  `;
}

async function gatePlay(sql: Sql, userId: string) {
  await assertActive(sql, userId);
  const warn = await sql<{ cnt: string }>`
    select count(*)::text as cnt from player_warnings where user_id = ${userId} and active = true
  `;
  if (Number(warn[0]?.cnt ?? 0) >= 3) {
    need("TDM is suspended on this account after 3 warnings. Contact @Auric_Admin.");
  }
  const rows = await sql<{ ign: string | null; version: number | null; accepted: number | null }>`
    select b.ign,
      (select version from site_rules where slug = 'tdm') as version,
      (select a.version from rule_acceptances a where a.user_id = ${userId} and a.slug = 'tdm' order by a.version desc limit 1) as accepted
    from profiles p
    left join bgmi_profiles b on b.user_id = p.user_id
    where p.user_id = ${userId}
  `;
  const row = rows[0];
  if (!row?.ign) need("Save your BGMI UID and name first.");
  if (!row.version || row.accepted !== row.version) need("Accept the current TDM rules first.");
}

async function lockFees(sql: Sql, matchId: string) {
  await sql`
    update tdm_matches m
    set prize_pool = m.entry_fee * 2,
        fee_percent = case when m.room_source = 'player' then 10 else 15 end,
        fee_amount = (round(m.entry_fee * 2 * (case when m.room_source = 'player' then 10 else 15 end) / 100.0))::int,
        winner_payout = m.entry_fee * 2
          - (round(m.entry_fee * 2 * (case when m.room_source = 'player' then 10 else 15 end) / 100.0))::int
    where m.id = ${matchId}
      and m.room_source is not null
      and m.fee_percent is null
      and (select count(*) from tdm_players where match_id = m.id) = 2
  `;
}

async function advanceJoined(sql: Sql, matchId: string) {
  await lockFees(sql, matchId);
  await sql`
    update tdm_matches m
    set status = 'IN_PROGRESS', both_joined_at = coalesce(m.both_joined_at, now()), updated_at = now()
    where m.id = ${matchId}
      and m.status = 'WAITING_FOR_ROOM_JOINED'
      and (select count(*) from tdm_players p where p.match_id = m.id) = 2
      and (select count(*) from tdm_players p where p.match_id = m.id and p.room_joined_at is not null) = 2
  `;
}

async function alertStaff(sql: Sql, matchId: string, kind: string, title: string, body: string) {
  await sql`
    insert into tdm_notifications (id, match_id, kind, title, body)
    values (${crypto.randomUUID()}, ${matchId}, ${kind}, ${title}, ${body})
  `;
  const admins = await sql<{ user_id: string }>`
    select user_id from profiles where role = 'admin' and status = 'active'
  `;
  for (const admin of admins) {
    await sql`
      insert into notifications (id, user_id, title, body)
      values (${crypto.randomUUID()}, ${admin.user_id}, ${title}, ${body})
    `;
    await pruneUserNotifications(sql, admin.user_id, 5);
  }
  const { pushToAdmins } = await import("@/lib/play/push.server");
  await pushToAdmins(sql, title, body, `/tdm/${matchId}`);
}

async function rosterLine(sql: Sql, matchId: string) {
  const rows = await sql<{ ign: string | null; bgmi_uid: string | null }>`
    select b.ign, b.bgmi_uid
    from tdm_players p
    left join bgmi_profiles b on b.user_id = p.user_id
    where p.match_id = ${matchId}
    order by p.slot
  `;
  if (!rows.length) return "Players pending";
  return rows.map((row) => `${row.ign ?? "Player"} · UID ${row.bgmi_uid ?? "—"}`).join(" vs ");
}


/** App-level TDM timeouts — lobby, cancel-agree, and first-Win 5‑minute opponent timeout. */
async function resolveTdmTimeoutsApp(sql: Sql) {
  try {
    await sql`alter table tdm_matches add column if not exists cancel_requested_at timestamptz`;
  } catch { /* ignore */ }
  // Lobby timeout
  try {
    const stale = await sql<{ id: string }>`
      select m.id from tdm_matches m
      where m.settled = false
        and m.status = 'WAITING_FOR_PLAYER'
        and m.created_at < now() - interval '3 minutes'
        and (select count(*) from tdm_players p where p.match_id = m.id) < 2
      limit 20
    `;
    for (const row of stale) {
      try {
        await sql`select tdm_refund_match(${row.id}, ${"No opponent joined within 3 minutes"}, ${null})`;
      } catch { /* continue */ }
    }
  } catch { /* ignore */ }
  // Cancel-agree timeout
  try {
    const staleCancel = await sql<{ id: string }>`
      select m.id from tdm_matches m
      where m.settled = false
        and m.cancel_requested_by is not null
        and m.cancel_requested_at is not null
        and m.cancel_requested_at < now() - interval '3 minutes'
        and m.status in ('WAITING_FOR_PLAYER', 'WAITING_FOR_ROOM', 'WAITING_FOR_ROOM_JOINED')
      limit 20
    `;
    for (const row of staleCancel) {
      try {
        await sql`select tdm_refund_match(${row.id}, ${"Cancel request timed out — auto refund both"}, ${null})`;
      } catch { /* continue */ }
    }
  } catch { /* ignore */ }

  // First player claimed WIN + only one result + 5 min passed → auto-win for that player.
  // Second player silence after the first Win claim must not leave the match stuck.
  try {
    // Two results already in → staff / auto-review path
    await sql`
      update tdm_matches m
      set status = 'UNDER_ADMIN_REVIEW', updated_at = now()
      where m.status = 'WAITING_FOR_SCREENSHOT'
        and m.settled = false
        and (select count(*) from tdm_screenshots s where s.match_id = m.id) >= 2
        and (select count(*) from tdm_players p where p.match_id = m.id and p.result_claim is not null) >= 2
    `;

    const expired = await sql<{ id: string; first_user: string; first_claim: string }>`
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
      limit 30
    `;
    for (const row of expired) {
      if (!row.first_user) continue;
      if (row.first_claim === "win") {
        try {
          const paid = await sql<{ tdm_settle_winner: string }>`
            select tdm_settle_winner(
              ${row.id},
              ${row.first_user},
              ${"Opponent did not respond within five minutes after the first Win claim."},
              ${"system"},
              ${"auto_timeout"},
              array['WAITING_FOR_SCREENSHOT', 'IN_PROGRESS']::text[]
            ) as tdm_settle_winner
          `;
          if (paid[0]?.tdm_settle_winner === "ok") {
            const loser = await sql<{ user_id: string }>`
              select user_id from tdm_players where match_id = ${row.id} and user_id <> ${row.first_user}
            `;
            for (const L of loser) {
              const nid = `${row.id}-lose-timeout`;
              await sql`
                insert into notifications (id, user_id, title, body)
                values (
                  ${nid},
                  ${L.user_id},
                  ${"Match result declared"},
                  ${"You did not respond within 5 minutes after your opponent claimed WIN. They were awarded the win."}
                )
                on conflict (id) do nothing
              `;
            }
          }
        } catch { /* continue */ }
      } else {
        // First claim was not_win / draw and opponent never answered → staff
        try {
          await sql`
            update tdm_matches
            set status = 'UNDER_ADMIN_REVIEW', updated_at = now()
            where id = ${row.id} and settled = false
          `;
        } catch { /* continue */ }
      }
    }
  } catch { /* ignore */ }
}

/** Run auto-review, then pay referral rewards for matches that just settled as COMPLETED. */
async function resolveTdmReviews(sql: Sql) {
  try {
    await sql`select tdm_resolve_reviews()`;
  } catch {
    return;
  }
  await payPendingReferralRewards(sql);
}

export const getPlayState = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await touch(sql, context.userId);
    await sql`select tdm_resolve_timeouts()`;
    await resolveTdmTimeoutsApp(sql);
    await resolveTdmReviews(sql);
    const rows = await sql<{
      uid: string | null;
      ign: string | null;
      version: number | null;
      accepted: number | null;
      match_id: string | null;
    }>`
      select b.bgmi_uid as uid, b.ign,
        (select version from site_rules where slug = 'tdm') as version,
        (select a.version from rule_acceptances a where a.user_id = ${context.userId} and a.slug = 'tdm' order by a.version desc limit 1) as accepted,
        (select match_id from tdm_active where user_id = ${context.userId}) as match_id
      from profiles p
      left join bgmi_profiles b on b.user_id = p.user_id
      where p.user_id = ${context.userId}
    `;
    const row = rows[0];
    const rules = await sql<{ slug: string; title: string; body: string; version: number }>`
      select slug, title, body, version from site_rules order by slug
    `;
    return {
      bgmi: row?.uid && row.ign ? { uid: row.uid, ign: row.ign } : null,
      rulesAccepted: Boolean(row?.version && row.accepted === row.version),
      ruleVersion: Number(row?.version ?? 1),
      activeMatchId: row?.match_id ?? null,
      rules: rules.map((rule) => ({ slug: rule.slug, title: rule.title, body: rule.body, version: Number(rule.version) })),
    };
  });

export const saveBgmi = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input)) need("Invalid profile.");
    return cleanBgmi(input.uid, input.ign);
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await assertActive(sql, context.userId);
    await sql`
      insert into bgmi_profiles (user_id, bgmi_uid, ign)
      values (${context.userId}, ${data.bgmiUid}, ${data.ign})
      on conflict (user_id) do update set bgmi_uid = excluded.bgmi_uid, ign = excluded.ign, updated_at = now()
    `;
    return { ok: true as const };
  });

export const acceptRules = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await assertActive(sql, context.userId);
    await sql`
      insert into rule_acceptances (user_id, slug, version)
      select ${context.userId}, 'tdm', version from site_rules where slug = 'tdm'
      on conflict (user_id, slug, version) do nothing
    `;
    return { ok: true as const };
  });

export const getLobby = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await touch(sql, context.userId);
    await sql`select tdm_resolve_timeouts()`;
    await resolveTdmTimeoutsApp(sql);
    await resolveTdmReviews(sql);
    const waiting = await sql<{
      id: string;
      code: string;
      entry_fee: number;
      ign: string | null;
      bgmi_uid: string | null;
      host_id: string;
      created_at: unknown;
    }>`
      select m.id, m.code, m.entry_fee, b.ign, b.bgmi_uid, m.created_by as host_id, m.created_at
      from tdm_matches m
      left join bgmi_profiles b on b.user_id = m.created_by
      where m.status = 'WAITING_FOR_PLAYER' and m.settled = false
      order by m.created_at desc
      limit 30
    `;
    const active = await sql<{ match_id: string }>`select match_id from tdm_active where user_id = ${context.userId}`;
    return {
      activeMatchId: active[0]?.match_id ?? null,
      waiting: waiting.map((row) => ({
        id: row.id,
        code: row.code,
        entryFee: Number(row.entry_fee),
        hostIgn: row.ign ?? "Player",
        hostUid: row.bgmi_uid ?? "—",
        hostUserId: row.host_id,
        createdAt: stamp(row.created_at) ?? "",
      })),
    };
  });

export const createMatch = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input)) need("Invalid match.");
    return { fee: feePaise(input.entryFee) };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await gatePlay(sql, context.userId);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const matchId = crypto.randomUUID();
      const code = matchCode();
      const created = await sql<{ create_tdm_match: string }>`
        select create_tdm_match(${context.userId}, ${matchId}, ${code}, ${data.fee}) as create_tdm_match
      `;
      const result = created[0]?.create_tdm_match;
      if (result === "ok") {
        return { matchId };
      }
      if (result === "code_taken") continue;
      if (result === "insufficient") need("Not enough available balance.");
      if (result === "busy") need("You already have a live match.");
      if (result === "rules") need("Accept the current TDM rules first.");
      if (result === "bgmi") need("Save your BGMI UID and name first.");
      if (result === "suspended") need("Your account is suspended.");
      if (result === "bad_fee") need("Pick an entry of ₹20, ₹30, ₹50, ₹100, ₹250, or ₹500.");
      need("Could not open the match. Check your balance and try again.");
    }
    need("Could not open the match. Check your balance and try again.");
  });

export const joinMatch = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.matchId !== "string") need("Match missing.");
    return { matchId: input.matchId };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await gatePlay(sql, context.userId);
    const found = await sql<{ id: string; entry_fee: number; created_by: string }>`
      select id, entry_fee, created_by from tdm_matches
      where (id = ${data.matchId} or code = ${data.matchId}) and status = 'WAITING_FOR_PLAYER' and settled = false
    `;
    const match = found[0];
    if (!match) need("That match is no longer waiting.");
    if (match.created_by === context.userId) need("You cannot join your own match.");
    const seated = await sql<{ join_tdm_match: string }>`
      select join_tdm_match(${context.userId}, ${match.id}) as join_tdm_match
    `;
    const status = seated[0]?.join_tdm_match ?? "missing";
    if (!status.startsWith("WAITING_")) {
      if (status === "insufficient") need("Not enough available balance.");
      if (status === "busy") need("You already have a live match.");
      if (status === "self") need("You cannot join your own match.");
      if (status === "rules") need("Accept the current TDM rules first.");
      if (status === "bgmi") need("Save your BGMI UID and name first.");
      if (status === "suspended") need("Your account is suspended.");
      need("Could not join. The seat may be taken, or your balance is short.");
    }
    await lockFees(sql, match.id);
    // Real-time opponent notification: host learns that a player joined
    const hostId = match.created_by;
    if (hostId && hostId !== context.userId) {
      const noticeId = `opp-seat-${match.id}-${hostId}`;
      await sql`
        insert into notifications (id, user_id, title, body)
        values (
          ${noticeId},
          ${hostId},
          'Opponent joined your match',
          ${"A player joined your TDM match. Open the match and continue setup."}
        )
        on conflict (id) do nothing
      `;
      try {
        const { pushToUser } = await import("@/lib/play/push.server");
        await pushToUser(
          sql,
          hostId,
          "Opponent joined your match",
          "A player joined your TDM match. Open it now.",
          `/tdm/${match.id}`,
        );
      } catch {
        /* push optional */
      }
    }
    return { ok: true as const, matchId: match.id };
  });

export const setRoomChoice = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.matchId !== "string" || typeof input.hasCard !== "boolean") need("Choose a room option.");
    return { matchId: input.matchId, hasCard: input.hasCard };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const rows = await sql<{ slot: number }>`
      update tdm_players p
      set has_room_card = ${data.hasCard}
      from tdm_matches m
      where p.match_id = m.id
        and p.match_id = ${data.matchId}
        and p.user_id = ${context.userId}
        and m.settled = false
        and m.notified_at is null
        and m.status in ('WAITING_FOR_PLAYER', 'WAITING_FOR_ROOM')
        and not exists (select 1 from tdm_rooms r where r.match_id = m.id)
        and (
          p.slot = 1
          or (
            p.slot = 2
            and exists (
              select 1 from tdm_players h
              where h.match_id = p.match_id and h.slot = 1 and h.has_room_card is false
            )
          )
        )
      returning p.slot
    `;
    if (!rows[0]) need("Room choice is closed for this match.");
    return { ok: true as const };
  });

export const submitRoom = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.matchId !== "string") need("Match missing.");
    const room = cleanRoom(input.roomId, input.password);
    return { matchId: input.matchId, ...room };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const saved = await sql<{ status: string }>`
      with who as (
        select p.user_id
        from tdm_players p
        join tdm_matches m on m.id = p.match_id
        where p.match_id = ${data.matchId}
          and p.user_id = ${context.userId}
          and p.has_room_card is true
          and m.settled = false
          and m.notified_at is null
          and m.status in ('WAITING_FOR_PLAYER', 'WAITING_FOR_ROOM')
          and not exists (select 1 from tdm_rooms r where r.match_id = m.id)
          and (
            p.slot = 1
            or (
              p.slot = 2
              and exists (
                select 1 from tdm_players h
                where h.match_id = p.match_id and h.slot = 1 and h.has_room_card is false
              )
            )
          )
      ),
      ins as (
        insert into tdm_rooms (match_id, room_id, room_password, provided_by, provider_role)
        select ${data.matchId}, ${data.roomId}, ${data.roomPassword}, ${context.userId}, 'player'
        from who
        returning match_id
      ),
      upd as (
        update tdm_matches m
        set room_source = 'player',
            updated_at = now(),
            status = case
              when (select count(*) from tdm_players where match_id = m.id) < 2 then 'WAITING_FOR_PLAYER'
              else 'WAITING_FOR_ROOM_JOINED'
            end
        where m.id = ${data.matchId} and exists (select 1 from ins)
        returning status
      )
      select status from upd
    `;
    if (!saved[0]) need("You cannot submit a room for this match.");
    await lockFees(sql, data.matchId);
    // Notify the other player that room details are available
    const others = await sql<{ user_id: string }>`
      select user_id from tdm_players where match_id = ${data.matchId} and user_id <> ${context.userId}
    `;
    for (const other of others) {
      const nid = `room-ready-${data.matchId}-${other.user_id}`;
      await sql`
        insert into notifications (id, user_id, title, body)
        values (${nid}, ${other.user_id}, 'Match room is ready', 'Room ID and password are available. Join the room now.')
        on conflict (id) do nothing
      `;
      const { pushToUser } = await import("@/lib/play/push.server");
      await pushToUser(sql, other.user_id, "Match room is ready", "Room details are available. Open the match and join.", `/tdm/${data.matchId}`);
    }
    return { ok: true as const };
  });

export const notifyAdmin = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.matchId !== "string") need("Match missing.");
    return { matchId: input.matchId };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const marked = await sql<{ id: string }>`
      update tdm_matches m
      set notified_at = now(), updated_at = now()
      where m.id = ${data.matchId}
        and m.notified_at is null
        and m.settled = false
        and m.status in ('WAITING_FOR_ROOM', 'WAITING_FOR_PLAYER')
        and not exists (select 1 from tdm_rooms r where r.match_id = m.id)
        and exists (
          select 1 from tdm_players p
          where p.match_id = m.id and p.user_id = ${context.userId} and p.slot = 2 and p.has_room_card is not true
        )
        and exists (
          select 1 from tdm_players h
          where h.match_id = m.id and h.slot = 1 and h.has_room_card is false
        )
        and (select count(*) from tdm_players p where p.match_id = m.id) = 2
      returning m.id
    `;
    if (!marked[0]) need("Staff can only be called when neither player has a room card.");
    await sql`
      update tdm_players set has_room_card = false
      where match_id = ${data.matchId} and user_id = ${context.userId}
    `;
    const line = await rosterLine(sql, data.matchId);
    const codes = await sql<{ code: string }>`select code from tdm_matches where id = ${data.matchId}`;
    const title = `Room needed · ${codes[0]?.code ?? ""}`;
    const body = `${line}. Create the custom room and enter the Room ID and password.`;
    await alertStaff(sql, data.matchId, "room_needed", title, body);
    const online = await sql<{ n: number }>`
      select count(*)::int as n
      from presence pr
      join profiles p on p.user_id = pr.user_id
      where p.role = 'admin' and p.status = 'active' and pr.last_seen > now() - interval '45 seconds'
    `;
    return { online: Number(online[0]?.n ?? 0) };
  });

export const confirmJoined = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.matchId !== "string") need("Match missing.");
    return { matchId: input.matchId };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const rows = await sql<{ user_id: string }>`
      update tdm_players p
      set room_joined_at = coalesce(p.room_joined_at, now())
      from tdm_matches m
      where p.match_id = m.id
        and p.match_id = ${data.matchId}
        and p.user_id = ${context.userId}
        and m.status = 'WAITING_FOR_ROOM_JOINED'
        and exists (select 1 from tdm_rooms r where r.match_id = m.id)
      returning p.user_id
    `;
    if (!rows[0]) need("Room join is not open yet.");
    const opponents = await sql<{ user_id: string }>`
      select user_id from tdm_players where match_id = ${data.matchId} and user_id <> ${context.userId}
    `;
    await advanceJoined(sql, data.matchId);
    if (opponents[0]) {
      const title = "Opponent joined the room";
      const body = "Your opponent has joined. Please join the room now.";
      // Deterministic id prevents duplicate alerts if join is retried
      const noticeId = `opp-joined-${data.matchId}-${opponents[0].user_id}`;
      await sql`
        insert into notifications (id, user_id, title, body)
        values (${noticeId}, ${opponents[0].user_id}, ${title}, ${body})
        on conflict (id) do nothing
      `;
      const { pushToUser } = await import("@/lib/play/push.server");
      await pushToUser(sql, opponents[0].user_id, title, body, `/tdm/${data.matchId}`);
    }
    return { ok: true as const };
  });


export const notifyOpponent = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.matchId !== "string" || !input.matchId.trim()) need("Match missing.");
    return { matchId: String(input.matchId).trim() };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { notifyOpponentServer } = await import("./gaps-api.server");
    return notifyOpponentServer(sql, data.matchId, context.userId);
  });

export const setSlide = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.matchId !== "string") need("Match missing.");
    return { matchId: input.matchId, ok: input.ok === true };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await sql`
      update tdm_players set slide_ok = ${data.ok}
      where match_id = ${data.matchId} and user_id = ${context.userId}
    `;
    return { ok: true as const };
  });

export const requestCancel = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.matchId !== "string") need("Match missing.");
    return { matchId: input.matchId };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const matches = await sql<{ id: string; status: string; cancel_requested_by: string | null; players: number }>`
      select m.id, m.status, m.cancel_requested_by,
        (select count(*)::int from tdm_players p where p.match_id = m.id) as players
      from tdm_matches m
      join tdm_players me on me.match_id = m.id and me.user_id = ${context.userId}
      where m.id = ${data.matchId} and m.settled = false
    `;
    const match = matches[0];
    if (!match) need("Match not found.");
    const open = ["WAITING_FOR_PLAYER", "WAITING_FOR_ROOM", "WAITING_FOR_ROOM_JOINED"].includes(match.status);
    if (!open) need("This match can no longer be cancelled by players.");
    if (match.players < 2) {
      const rows = await sql<{ tdm_refund_match: string }>`
        select tdm_refund_match(${match.id}, 'Cancelled before an opponent joined', ${context.userId}) as tdm_refund_match
      `;
      const code = rows[0]?.tdm_refund_match;
      if (code !== "ok" && code !== "already") need("Could not cancel.");
      return { ok: true as const };
    }
    try {
      await sql`alter table tdm_matches add column if not exists cancel_requested_at timestamptz`;
    } catch { /* ignore */ }
    const claimed = await sql<{ id: string }>`
      update tdm_matches
      set cancel_requested_by = ${context.userId},
          cancel_requested_at = now(),
          updated_at = now()
      where id = ${match.id}
        and settled = false
        and cancel_requested_by is null
        and status in ('WAITING_FOR_PLAYER', 'WAITING_FOR_ROOM', 'WAITING_FOR_ROOM_JOINED')
      returning id
    `;
    if (claimed[0]) return { ok: true as const };
    const again = await sql<{ cancel_requested_by: string | null; settled: boolean }>`
      select cancel_requested_by, settled from tdm_matches where id = ${match.id}
    `;
    const row = again[0];
    if (!row || row.settled || row.cancel_requested_by === context.userId) return { ok: true as const };
    if (!row.cancel_requested_by) need("Could not cancel.");
    const rows = await sql<{ tdm_refund_match: string }>`
      select tdm_refund_match(${match.id}, 'Both players agreed to cancel', ${context.userId}) as tdm_refund_match
    `;
    const code = rows[0]?.tdm_refund_match;
    if (code !== "ok" && code !== "already") need("Could not cancel.");
    return { ok: true as const };
  });



export const rejectCancel = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.matchId !== "string") need("Match missing.");
    return { matchId: input.matchId };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const rows = await sql<{ id: string; cancel_requested_by: string | null }>`
      select m.id, m.cancel_requested_by
      from tdm_matches m
      join tdm_players me on me.match_id = m.id and me.user_id = ${context.userId}
      where m.id = ${data.matchId} and m.settled = false
    `;
    const match = rows[0];
    if (!match) need("Match not found.");
    if (!match.cancel_requested_by) need("No cancel request pending.");
    if (match.cancel_requested_by === context.userId) need("You sent the cancel request. Wait for the other player.");
    await sql`
      update tdm_matches
      set cancel_requested_by = null, cancel_requested_at = null, updated_at = now()
      where id = ${match.id} and settled = false
    `;
    return { ok: true as const };
  });

export type MatchView = {
  id: string;
  code: string;
  entryFee: number;
  status: string;
  roomSource: "player" | "admin" | null;
  prizePool: number;
  feePercent: number | null;
  feeAmount: number | null;
  winnerPayout: number | null;
  winnerUserId: string | null;
  resultReason: string | null;
  settled: boolean;
  serverNow: string;
  deadline: string | null;
  bothJoinedAt: string | null;
  firstScreenshotAt: string | null;
  reviewStartedAt: string | null;
  staff: boolean;
  yourUserId: string;
  yourSlot: number | null;
  cancelRequestedBy: string | null;
  cancelRequestedAt: string | null;
  lobbyExpiresAt: string | null;
  createdAt: string | null;
  notified: boolean;
  assignedAdminId: string | null;
  players: {
    userId: string;
    slot: number;
    ign: string;
    uid: string;
    hasRoomCard: boolean | null;
    roomJoinedAt: string | null;
    claim: "win" | "not_win" | "draw" | null;
    screenshotAt: string | null;
    slideOk: boolean;
  }[];
  room: { roomId: string; password: string } | null;
  shots: { userId: string; submittedAt: string; claim: "win" | "not_win" | "draw"; image: string | null }[];
  results: { decision: string; reason: string; at: string }[];
};

export const getMatch = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.matchId !== "string") return { matchId: "" };
    return { matchId: input.matchId };
  })
  .handler(async ({ context, data }): Promise<MatchView | null> => {
    if (!data.matchId) return null;
    const sql = await getSql();
    await touch(sql, context.userId);
    const keys = await sql<{ id: string }>`
      select id from tdm_matches where id = ${data.matchId} or code = ${data.matchId} limit 1
    `;
    const matchId = keys[0]?.id;
    if (!matchId) return null;
    await advanceJoined(sql, matchId);
    await sql`select tdm_resolve_timeouts()`;
    await resolveTdmTimeoutsApp(sql);
    await resolveTdmReviews(sql);
    type MatchRow = {
      id: string;
      code: string;
      entry_fee: number;
      status: string;
      room_source: "player" | "admin" | null;
      prize_pool: number;
      fee_percent: number | null;
      fee_amount: number | null;
      winner_payout: number | null;
      winner_user_id: string | null;
      result_reason: string | null;
      settled: boolean;
      screenshot_deadline: unknown;
      both_joined_at: unknown;
      first_screenshot_at: unknown;
      cancel_requested_by: string | null;
      cancel_requested_at?: unknown;
      notified_at: unknown;
      assigned_admin_id: string | null;
      review_started_at?: unknown;
      created_at?: unknown;
    };
    let matches: MatchRow[];
    try {
      matches = await sql<MatchRow>`
        select id, code, entry_fee, status, room_source, prize_pool, fee_percent, fee_amount,
               winner_payout, winner_user_id, result_reason, settled, screenshot_deadline,
               both_joined_at, first_screenshot_at, cancel_requested_by, cancel_requested_at, notified_at, assigned_admin_id,
               review_started_at, created_at
        from tdm_matches where id = ${matchId}
      `;
    } catch {
      matches = await sql<MatchRow>`
        select id, code, entry_fee, status, room_source, prize_pool, fee_percent, fee_amount,
               winner_payout, winner_user_id, result_reason, settled, screenshot_deadline,
               both_joined_at, first_screenshot_at, cancel_requested_by, notified_at, assigned_admin_id
        from tdm_matches where id = ${matchId}
      `;
    }
    const match = matches[0];
    if (!match) return null;
    const role = await sql<{ role: string }>`select role from profiles where user_id = ${context.userId}`;
    const staff = role[0]?.role === "admin";
    const players = await sql<{
      user_id: string;
      slot: number;
      has_room_card: boolean | null;
      room_joined_at: unknown;
      result_claim: "win" | "not_win" | "draw" | null;
      ign: string | null;
      bgmi_uid: string | null;
      submitted_at: unknown;
      slide_ok: boolean;
    }>`
      select p.user_id, p.slot, p.has_room_card, p.room_joined_at, p.result_claim, p.slide_ok,
             b.ign, b.bgmi_uid, s.submitted_at
      from tdm_players p
      left join bgmi_profiles b on b.user_id = p.user_id
      left join tdm_screenshots s on s.match_id = p.match_id and s.user_id = p.user_id
      where p.match_id = ${match.id}
      order by p.slot
    `;
    const mine = players.some((player) => player.user_id === context.userId);
    if (!mine && !staff) return null;
    const rooms = await sql<{ room_id: string; room_password: string }>`
      select room_id, room_password from tdm_rooms where match_id = ${match.id}
    `;
    const shots = await sql<{ user_id: string; image_data: string; claim: "win" | "not_win" | "draw"; submitted_at: unknown }>`
      select user_id, image_data, claim, submitted_at from tdm_screenshots
      where match_id = ${match.id}
      order by submitted_at asc, id asc
    `;
    const results = await sql<{ decision: string; reason: string; created_at: unknown }>`
      select decision, reason, created_at from tdm_results where match_id = ${match.id} order by created_at asc
    `;
    return {
      id: match.id,
      code: match.code,
      entryFee: Number(match.entry_fee),
      status: match.status,
      roomSource: match.room_source,
      prizePool: Number(match.prize_pool),
      feePercent: match.fee_percent == null ? null : Number(match.fee_percent),
      feeAmount: match.fee_amount == null ? null : Number(match.fee_amount),
      winnerPayout: match.winner_payout == null ? null : Number(match.winner_payout),
      winnerUserId: match.winner_user_id,
      resultReason: match.result_reason,
      settled: Boolean(match.settled),
      serverNow: new Date().toISOString(),
      deadline: stamp(match.screenshot_deadline),
      bothJoinedAt: stamp(match.both_joined_at),
      firstScreenshotAt: stamp(match.first_screenshot_at),
      reviewStartedAt: stamp(match.review_started_at),
      staff,
      yourUserId: context.userId,
      yourSlot: players.find((player) => player.user_id === context.userId)?.slot ?? null,
      cancelRequestedBy: match.cancel_requested_by,
      cancelRequestedAt: stamp(match.cancel_requested_at),
      createdAt: stamp(match.created_at),
      lobbyExpiresAt:
        match.status === "WAITING_FOR_PLAYER" && match.created_at
          ? new Date(new Date(String(match.created_at)).getTime() + 3 * 60 * 1000).toISOString()
          : null,
      notified: Boolean(match.notified_at),
      assignedAdminId: match.assigned_admin_id,
      players: players.map((player) => ({
        userId: player.user_id,
        slot: player.slot,
        ign: player.ign ?? "Player",
        uid: player.bgmi_uid ?? "—",
        hasRoomCard: player.has_room_card,
        roomJoinedAt: stamp(player.room_joined_at),
        claim: player.result_claim,
        screenshotAt: stamp(player.submitted_at),
        slideOk: Boolean(player.slide_ok),
      })),
      room: rooms[0] ? { roomId: rooms[0].room_id, password: rooms[0].room_password } : null,
      shots: shots.map((shot) => ({
        userId: shot.user_id,
        submittedAt: stamp(shot.submitted_at) ?? "",
        claim: shot.claim,
        image: staff || shot.user_id === context.userId ? shot.image_data : null,
      })),
      results: results.map((row) => ({ decision: row.decision, reason: row.reason, at: stamp(row.created_at) ?? "" })),
    };
  });

export const submitResult = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.matchId !== "string") need("Match missing.");
    if (input.claim !== "win" && input.claim !== "not_win" && input.claim !== "draw") {
      need("Mark Win, Not win, or Draw.");
    }
    const claim = input.claim as "win" | "not_win" | "draw";
    // Screenshot mandatory only for WIN. Draw / Not win can submit without proof.
    let image: string | null = null;
    if (claim === "win") {
      image = cleanShot(input.image);
    } else if (typeof input.image === "string" && input.image.length >= 40) {
      try {
        image = cleanShot(input.image);
      } catch {
        image = null;
      }
    }
    return { matchId: input.matchId, claim, image };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await sql`select tdm_resolve_timeouts()`;
    await resolveTdmTimeoutsApp(sql);
    await resolveTdmReviews(sql);

    try {
      await sql`alter table tdm_players drop constraint if exists tdm_players_claim_chk`;
      await sql`alter table tdm_players add constraint tdm_players_claim_chk check (result_claim is null or result_claim in ('win', 'not_win', 'draw'))`;
      await sql`alter table tdm_screenshots drop constraint if exists tdm_shots_claim_chk`;
      await sql`alter table tdm_screenshots add constraint tdm_shots_claim_chk check (claim in ('win', 'not_win', 'draw'))`;
    } catch { /* ignore */ }

    const eligible = await sql<{ ok: boolean }>`
      select exists (
        select 1 from tdm_matches m
        join tdm_players p on p.match_id = m.id and p.user_id = ${context.userId}
        where m.id = ${data.matchId}
          and m.settled = false
          and m.status in ('IN_PROGRESS', 'WAITING_FOR_SCREENSHOT')
          and m.both_joined_at is not null
          and m.both_joined_at + interval '3 minutes' <= now()
          and (
            m.status = 'IN_PROGRESS'
            or m.screenshot_deadline is null
            or m.screenshot_deadline > now()
            or (select count(*) from tdm_players tp where tp.match_id = m.id and tp.result_claim is not null) = 0
          )
          and p.result_claim is null
      ) as ok
    `;
    if (!eligible[0]?.ok) need("Result window is closed, or you already submitted.");

    const PLACEHOLDER =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    const imageData = data.image ?? PLACEHOLDER;
    const shotId = crypto.randomUUID();

    await sql`
      insert into tdm_screenshots (id, match_id, user_id, image_data, claim)
      values (${shotId}, ${data.matchId}, ${context.userId}, ${imageData}, ${data.claim})
      on conflict (match_id, user_id) do nothing
    `;
    await sql`
      update tdm_players set result_claim = ${data.claim}
      where match_id = ${data.matchId} and user_id = ${context.userId} and result_claim is null
    `;
    await sql`
      update tdm_matches m
      set status = 'WAITING_FOR_SCREENSHOT',
          first_screenshot_at = coalesce(m.first_screenshot_at, now()),
          screenshot_deadline = coalesce(m.screenshot_deadline, now() + interval '5 minutes'),
          updated_at = now()
      where m.id = ${data.matchId} and m.settled = false
    `;

    const bySlot = await sql<{ user_id: string; slot: number; claim: string }>`
      select p.user_id, p.slot, p.result_claim as claim
      from tdm_players p
      where p.match_id = ${data.matchId} and p.result_claim is not null
      order by p.slot asc
    `;
    if (bySlot.length >= 2) {
      const p1 = bySlot.find((p) => p.slot === 1);
      const p2 = bySlot.find((p) => p.slot === 2);
      if (p1 && p2) {
        const bothWin = p1.claim === "win" && p2.claim === "win";
        const drawVsWin =
          (p1.claim === "draw" && p2.claim === "win") ||
          (p1.claim === "win" && p2.claim === "draw");

        if (bothWin || drawVsWin) {
          await sql`
            update tdm_matches
            set status = 'UNDER_ADMIN_REVIEW',
                review_started_at = coalesce(review_started_at, now()),
                updated_at = now()
            where id = ${data.matchId} and settled = false
              and status in ('WAITING_FOR_SCREENSHOT', 'IN_PROGRESS', 'UNDER_ADMIN_REVIEW')
          `;
          for (const pl of [p1, p2]) {
            const nid = `${data.matchId}-bothwin-n-${pl.user_id}`;
            await sql`
              insert into notifications (id, user_id, title, body)
              values (
                ${nid},
                ${pl.user_id},
                ${bothWin ? "Both players claimed WIN" : "Result needs staff review"},
                ${bothWin
                  ? "Both players have claimed WIN. Your match is under Staff verification. Admin will declare the winner."
                  : "Claims do not match (Draw vs Win). Staff will review and settle the match."}
              )
              on conflict (id) do nothing
            `;
          }
          await alertStaff(
            sql,
            data.matchId,
            "review",
            bothWin ? `Both claimed WIN · needs staff` : `Draw vs Win · needs staff`,
            bothWin
              ? `Both players submitted WIN. Verify screenshots and name the winner.`
              : `One player claimed Draw and the other Win. Review and settle.`,
          );
        } else {
          await sql`
            update tdm_matches
            set status = 'REVIEW_IN_PROGRESS',
                review_started_at = coalesce(review_started_at, now()),
                updated_at = now()
            where id = ${data.matchId} and settled = false
              and status in ('WAITING_FOR_SCREENSHOT', 'IN_PROGRESS', 'REVIEW_IN_PROGRESS', 'UNDER_ADMIN_REVIEW')
          `;
        }
      }
    }

    const latest = await sql<{ status: string }>`select status from tdm_matches where id = ${data.matchId}`;
    const status = latest[0]?.status ?? "WAITING_FOR_SCREENSHOT";
    await sql`
      update tdm_matches m
      set assigned_admin_id = coalesce(m.assigned_admin_id, (
        select p.user_id from presence pr
        join profiles p on p.user_id = pr.user_id
        where p.role = 'admin' and p.status = 'active' and pr.last_seen > now() - interval '2 minutes'
        order by pr.last_seen desc
        limit 1
      ), (
        select user_id from profiles where role = 'admin' and status = 'active' order by created_at asc limit 1
      ))
      where m.id = ${data.matchId}
    `;
    const line = await rosterLine(sql, data.matchId);
    const codes = await sql<{ code: string }>`select code from tdm_matches where id = ${data.matchId}`;
    const assigned = await sql<{ display_name: string }>`
      select p.display_name
      from tdm_matches m
      join profiles p on p.user_id = m.assigned_admin_id
      where m.id = ${data.matchId}
    `;
    const code = codes[0]?.code ?? "";
    const owner = assigned[0]?.display_name ? ` Assigned to ${assigned[0].display_name}.` : "";
    if (status === "UNDER_ADMIN_REVIEW") {
      await alertStaff(sql, data.matchId, "review", `Staff review · ${code}`, `${line}. Staff verification needed.${owner}`);
    } else if (status === "WAITING_FOR_SCREENSHOT") {
      await alertStaff(sql, data.matchId, "screenshot", `First result · ${code}`, `${line}. The other player has 5 minutes.${owner}`);
    }
    return { ok: true as const };
  });


export const listTournaments = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const role = await sql<{ role: string }>`select role from profiles where user_id = ${context.userId}`;
    const staff = role[0]?.role === "admin";
    const rows = await sql<{
      id: string;
      title: string;
      description: string;
      format: string;
      map_name: string;
      entry_fee: number;
      prize_pool: number;
      prize_notes: string;
      rules: string;
      starts_at: unknown;
      max_players: number;
      status: string;
      result_notes: string;
      joined: number;
      mine: boolean;
    }>`
      select t.id, t.title, t.description, t.format, t.map_name, t.entry_fee, t.prize_pool,
             t.prize_notes, t.rules, t.starts_at, t.max_players, t.status, t.result_notes,
             (select count(*)::int from tournament_players tp where tp.tournament_id = t.id) as joined,
             exists (select 1 from tournament_players tp where tp.tournament_id = t.id and tp.user_id = ${context.userId}) as mine
      from tournaments t
      where ${staff}::boolean or t.status <> 'draft'
      order by t.created_at desc
      limit 40
    `;
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      format: row.format,
      mapName: row.map_name,
      entryFee: Number(row.entry_fee),
      prizePool: Number(row.prize_pool),
      prizeNotes: row.prize_notes,
      rules: row.rules,
      startsAt: stamp(row.starts_at),
      maxPlayers: Number(row.max_players),
      status: row.status,
      resultNotes: row.result_notes,
      joined: Number(row.joined),
      mine: Boolean(row.mine),
    }));
  });

export const getTournament = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.id !== "string") return { id: "" };
    return { id: input.id };
  })
  .handler(async ({ context, data }) => {
    if (!data.id) return null;
    const sql = await getSql();
    const role = await sql<{ role: string }>`select role from profiles where user_id = ${context.userId}`;
    const staff = role[0]?.role === "admin";
    let row: any = null;
    try {
      const rows = await sql<any>`
      select t.id, t.title, t.description, t.format, t.map_name, t.entry_fee, t.prize_pool,
             t.prize_notes, t.rules, t.starts_at, t.max_players, t.status, t.result_notes,
             t.room_id, t.room_password, t.room_published_at, t.room_request_user_id,
             t.pending_room_id, t.pending_room_password, t.pending_room_by, t.pending_room_at,
             t.live_at, t.result_upload_opens_at,
             (select count(*)::int from tournament_players tp where tp.tournament_id = t.id) as joined,
             exists (select 1 from tournament_players tp where tp.tournament_id = t.id and tp.user_id = ${context.userId}) as mine
      from tournaments t
      where t.id = ${data.id} and (${staff}::boolean or t.status <> 'draft')
    `;
      row = rows[0] ?? null;
    } catch {
      const rows = await sql<any>`
      select t.id, t.title, t.description, t.format, t.map_name, t.entry_fee, t.prize_pool,
             t.prize_notes, t.rules, t.starts_at, t.max_players, t.status, t.result_notes,
             (select count(*)::int from tournament_players tp where tp.tournament_id = t.id) as joined,
             exists (select 1 from tournament_players tp where tp.tournament_id = t.id and tp.user_id = ${context.userId}) as mine
      from tournaments t
      where t.id = ${data.id} and (${staff}::boolean or t.status <> 'draft')
    `;
      row = rows[0] ?? null;
    }
    if (!row) return null;
    let roster: { userId: string; ign: string; uid: string; paid: number; joinedAt: string }[] | null = null;
    if (staff) {
      const people = await sql<{ user_id: string; ign: string; bgmi_uid: string; entry_fee_paid: number; joined_at: unknown }>`
        select user_id, ign, bgmi_uid, entry_fee_paid, joined_at
        from tournament_players where tournament_id = ${row.id} order by joined_at asc
      `;
      roster = people.map((person) => ({
        userId: person.user_id,
        ign: person.ign,
        uid: person.bgmi_uid,
        paid: Number(person.entry_fee_paid),
        joinedAt: stamp(person.joined_at) ?? "",
      }));
    }
    const awards = staff
      ? await sql<{ user_id: string; amount_cents: number; public_id: string; note: string }>`
          select user_id, amount_cents, public_id, note from tournament_awards where tournament_id = ${row.id}
        `
      : [];
    const winners = await sql<{ ign: string; amount_cents: number; public_id: string; note: string }>`
      select p.ign, a.amount_cents, a.public_id, a.note
      from tournament_awards a
      join tournament_players p on p.tournament_id = a.tournament_id and p.user_id = a.user_id
      where a.tournament_id = ${row.id}
      order by a.created_at asc
    `;
    const roomPublished = Boolean(row.room_id && row.room_password && row.room_published_at);
    const uploadOpensMs = row.result_upload_opens_at ? new Date(String(row.result_upload_opens_at)).getTime() : 0;
    const resultWindowOpen = uploadOpensMs > 0 && Date.now() >= uploadOpensMs;
    // Room ONLY for registered players — never for guests (even if staff is browsing as user view).
    // Hide after 10-min proof window opens. Staff manages room from Admin → Tournaments.
    const showRoom =
      Boolean(row.mine) && roomPublished && row.status === "live" && !resultWindowOpen;
    const result = {
      id: row.id,
      title: row.title,
      description: row.description,
      format: row.format,
      mapName: row.map_name,
      entryFee: Number(row.entry_fee),
      prizePool: Number(row.prize_pool),
      prizeNotes: row.prize_notes,
      rules: row.rules,
      startsAt: stamp(row.starts_at),
      maxPlayers: Number(row.max_players),
      status: row.status,
      resultNotes: row.result_notes,
      joined: Number(row.joined),
      mine: Boolean(row.mine),
      room: showRoom
        ? {
            roomId: String(row.room_id || ""),
            password: String(row.room_password || ""),
            publishedAt: stamp(row.room_published_at),
          }
        : null,
      roomRequestUserId: staff || row.room_request_user_id === context.userId
        ? row.room_request_user_id || null
        : null,
      canProvideRoom: Boolean(row.mine) && String(row.room_request_user_id || "") === String(context.userId) && !roomPublished,
      assignedToCreateRoom: Boolean(row.mine) && String(row.room_request_user_id || "") === String(context.userId),
      pendingRoom: staff && row.pending_room_id
        ? {
            roomId: String(row.pending_room_id),
            password: String(row.pending_room_password || ""),
            by: row.pending_room_by || null,
            at: stamp(row.pending_room_at),
          }
        : null,
      roster,
      awards: awards.map((award) => ({
        userId: award.user_id,
        amountCents: Number(award.amount_cents),
        publicId: award.public_id,
        note: award.note,
      })),
      winners: winners.map((winner) => ({
        ign: winner.ign,
        amountCents: Number(winner.amount_cents),
        publicId: winner.public_id,
        note: winner.note,
      })),
      liveAt: stamp(row.live_at),
      resultUploadOpensAt: stamp(row.result_upload_opens_at),
      prizeSlots: [] as { fromRank: number; toRank: number; amountCents: number }[],
      myResult: null as { claimedRank: number; submittedAt: string | null; reviewStatus?: string } | null,
      verifiedPlacements: [] as { ign: string; rank: number; userId: string }[],
      resultWindowOpen: false,
      canSubmitResult: false,
      teamMaxSize: teamSizeForFormat(String(row.format || "Squad")),
      teamMinSize: minTeamSizeForFormat(String(row.format || "Squad")),
      myTeamName: "" as string,
      myTeam: [] as { userId: string; ign: string; uid: string; isCaptain: boolean }[],
      canInviteTeammate: false,
    };

    try {
      await ensureTournamentResultTables(sql);
      const slots = await sql<{ from_rank: number; to_rank: number; amount_cents: number }>`
        select from_rank, to_rank, amount_cents from tournament_prize_slots
        where tournament_id = ${row.id} order by from_rank asc
      `;
      result.prizeSlots = slots.map((s) => ({
        fromRank: Number(s.from_rank),
        toRank: Number(s.to_rank),
        amountCents: Number(s.amount_cents),
      }));
      if (row.mine) {
        const mine = await sql<{ claimed_rank: number; submitted_at: unknown; review_status: string }>`
          select claimed_rank, submitted_at, coalesce(review_status, 'pending') as review_status
          from tournament_result_submissions
          where tournament_id = ${row.id} and user_id = ${context.userId}
        `;
        if (mine[0]) {
          (result as any).myResult = {
            claimedRank: Number(mine[0].claimed_rank),
            submittedAt: stamp(mine[0].submitted_at),
            reviewStatus: mine[0].review_status || "pending",
          };
        }
      }
      // Approved placements (rank board) — visible once reviews start / match done
      const board = await sql<{ ign: string; claimed_rank: number; review_status: string; user_id: string }>`
        select p.ign, s.claimed_rank, coalesce(s.review_status, 'pending') as review_status, s.user_id
        from tournament_result_submissions s
        join tournament_players p on p.tournament_id = s.tournament_id and p.user_id = s.user_id
        where s.tournament_id = ${row.id}
          and coalesce(s.review_status, 'pending') = 'approved'
        order by s.claimed_rank asc
      `;
      (result as any).verifiedPlacements = board.map((b) => ({
        ign: b.ign,
        rank: Number(b.claimed_rank),
        userId: b.user_id,
      }));
      const opensAt = row.result_upload_opens_at ? new Date(String(row.result_upload_opens_at)).getTime() : 0;
      result.canSubmitResult =
        Boolean(row.mine) && row.status === "live" && !result.myResult && opensAt > 0 && Date.now() >= opensAt;
      (result as any).resultWindowOpen = opensAt > 0 && Date.now() >= opensAt;

      try {
        await ensureTournamentTeamTables(sql);
        const maxT = teamSizeForFormat(String(row.format || "Squad"));
        (result as any).teamMaxSize = maxT;
        if (row.mine) {
          const me = await sql<{ team_id: string | null; team_name: string | null; is_captain: boolean }>`
            select team_id, team_name, coalesce(is_captain, false) as is_captain
            from tournament_players
            where tournament_id = ${row.id} and user_id = ${context.userId}
          `;
          const teamId = me[0]?.team_id || null;
          let isCaptain = Boolean(me[0]?.is_captain);
          (result as any).myTeamName = me[0]?.team_name || "";
          if (teamId) {
            const mates = await sql<{ user_id: string; ign: string; bgmi_uid: string; is_captain: boolean; team_name: string | null }>`
              select user_id, ign, bgmi_uid, coalesce(is_captain, false) as is_captain, team_name
              from tournament_players
              where tournament_id = ${row.id} and team_id = ${teamId}
              order by is_captain desc, joined_at asc
            `;
            (result as any).myTeam = mates.map((m) => ({
              userId: m.user_id,
              ign: m.ign,
              uid: m.bgmi_uid,
              isCaptain: Boolean(m.is_captain),
            }));
            const self = mates.find((m) => m.user_id === context.userId);
            isCaptain = Boolean(self?.is_captain);
            const named = mates.find((m) => m.team_name)?.team_name || "";
            if (named) (result as any).myTeamName = named;
            const tn = await sql<{ name: string }>`
              select name from tournament_teams where id = ${teamId} limit 1
            `;
            if (tn[0]?.name) (result as any).myTeamName = tn[0].name;
          } else {
            // Solo registered — show self so UI is not empty
            const selfRow = await sql<{ ign: string; bgmi_uid: string }>`
              select ign, bgmi_uid from tournament_players
              where tournament_id = ${row.id} and user_id = ${context.userId}
            `;
            if (selfRow[0]) {
              (result as any).myTeam = [{
                userId: context.userId,
                ign: selfRow[0].ign,
                uid: selfRow[0].bgmi_uid,
                isCaptain: true,
              }];
              isCaptain = true;
            }
          }
          const minT = minTeamSizeForFormat(String(row.format || "Squad"));
          (result as any).teamMinSize = minT;
          const cur = ((result as any).myTeam || []).length || 1;
          (result as any).isCaptain = isCaptain;
          (result as any).canInviteTeammate =
            row.status === "open" && maxT > 1 && cur < maxT && isCaptain;
          (result as any).teamNeedsMore = maxT > 1 && cur < minT;
        }
      } catch { /* optional */ }
    } catch {
      /* migrate first */
    }
    return result;
  });

export const joinTournament = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.id !== "string") need("Tournament missing.");
    return { id: input.id };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await assertActive(sql, context.userId);
    const bgmi = await sql<{ ign: string; bgmi_uid: string }>`
      select ign, bgmi_uid from bgmi_profiles where user_id = ${context.userId}
    `;
    if (!bgmi[0]) need("Save your BGMI UID and name first.");
    const ledgerId = `${data.id}:${context.userId}:t-entry`;
    const joined = await sql<{ user_id: string | null }>`
      with cup as (
        select id, entry_fee, max_players from tournaments
        where id = ${data.id} and status = 'open'
        for update
      ),
      eligible as (
        select c.id, c.entry_fee
        from cup c
        join wallets w on w.user_id = ${context.userId}
        join profiles p on p.user_id = w.user_id
        where p.status = 'active'
          and w.available_cents >= c.entry_fee
          and (select count(*) from tournament_players tp where tp.tournament_id = c.id) < c.max_players
          and not exists (
            select 1 from tournament_players tp where tp.tournament_id = c.id and tp.user_id = ${context.userId}
          )
      ),
      debit as (
        update wallets w
        set available_cents = case when e.entry_fee > 0 then w.available_cents - e.entry_fee else w.available_cents end
        from eligible e
        where w.user_id = ${context.userId} and w.available_cents >= e.entry_fee
        returning e.entry_fee
      ),
      seat as (
        insert into tournament_players (tournament_id, user_id, ign, bgmi_uid, entry_fee_paid)
        select ${data.id}, ${context.userId}, ${bgmi[0].ign}, ${bgmi[0].bgmi_uid}, entry_fee from debit
        returning user_id, entry_fee_paid
      ),
      led as (
        insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note, public_id, source)
        select ${ledgerId}, ${context.userId}, 'debit', s.entry_fee_paid, 'tournament_entry', ${data.id},
               'Tournament entry', auric_txn('AUR-T-'), 'tournament'
        from seat s
        where s.entry_fee_paid > 0
        returning id
      )
      select user_id from seat
    `;
    if (!joined[0]?.user_id) need("Could not register. Check the fee, open spots, and that you are not already in.");
    try {
      const feeRows = await sql<{ entry_fee: number }>`select entry_fee from tournaments where id = ${data.id}`;
      const fee = Number(feeRows[0]?.entry_fee ?? 0);
      if (fee > 0) await sql`select apply_wager_play(${context.userId}, ${fee})`;
    } catch { /* migrate lag */ }

    // Attach to team if this player accepted an invite
    try {
      await ensureTournamentTeamTables(sql);
      const inv = await sql<{ team_id: string; id: string }>`
        select team_id, id from tournament_team_invites
        where tournament_id = ${data.id} and to_user_id = ${context.userId} and status = 'accepted'
        order by created_at desc limit 1
      `;
      if (inv[0]?.team_id) {
        const cupFmt = await sql<{ format: string }>`select format from tournaments where id = ${data.id}`;
        const maxTeam = teamSizeForFormat(cupFmt[0]?.format || "Squad");
        const members = await sql<{ n: number }>`
          select count(*)::int as n from tournament_players
          where tournament_id = ${data.id} and team_id = ${inv[0].team_id}
        `;
        if ((members[0]?.n ?? 0) < maxTeam) {
          await sql`
            update tournament_players
            set team_id = ${inv[0].team_id}, is_captain = false
            where tournament_id = ${data.id} and user_id = ${context.userId}
          `;
        }
      }
    } catch { /* optional */ }

    return { ok: true as const };
  });

export const getWalletView = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const sums = await sql<{
      tournament: number;
      deposits: number;
      bonuses: number;
    }>`
      select
        coalesce(sum(amount_cents) filter (where kind = 'credit' and ref_type in ('tdm_payout', 'tournament_payout')), 0)::int as tournament,
        coalesce(sum(amount_cents) filter (where kind = 'deposit'), 0)::int as deposits,
        coalesce(sum(amount_cents) filter (where kind = 'bonus'), 0)::int as bonuses
      from ledger where user_id = ${context.userId}
    `;
    const ledger = await sql<{
      id: string;
      public_id: string | null;
      kind: string;
      source: string | null;
      amount_cents: number;
      note: string | null;
      created_at: string;
    }>`
      select id, public_id, kind, source, amount_cents, note,
        to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at
      from ledger where user_id = ${context.userId}
      order by created_at desc limit 80
    `;
    const deposits = await sql<{
      id: string;
      amount_cents: number;
      utr: string;
      status: string;
      public_id: string | null;
      rejection_reason: string | null;
      created_at: string;
    }>`
      select id, amount_cents, utr, status, public_id, rejection_reason,
        to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at
      from deposits where user_id = ${context.userId}
      order by created_at desc limit 30
    `;
    const bonuses = await sql<{ public_id: string; amount_cents: number; reason: string; created_at: string }>`
      select public_id, amount_cents, reason,
        to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at
      from bonuses where user_id = ${context.userId}
      order by created_at desc limit 30
    `;
    try {
      await ensureDepositSlotColumns(sql);
    } catch {
      /* columns already present */
    }
    const pay = await sql<{
      deposit_upi: string;
      deposit_payee: string;
      deposit_qr: string | null;
      deposit_upis: unknown;
      deposit_qrs: unknown;
    }>`
      select deposit_upi, deposit_payee, coalesce(deposit_qr, '') as deposit_qr,
             coalesce(deposit_upis, '[]'::jsonb) as deposit_upis,
             coalesce(deposit_qrs, '[]'::jsonb) as deposit_qrs
      from platform_settings where id = 1
    `;
    const upiList = asStringList(pay[0]?.deposit_upis);
    const qrList = asStringList(pay[0]?.deposit_qrs);
    const depositUpis = upiList.length > 0 ? upiList : pay[0]?.deposit_upi ? [pay[0].deposit_upi] : [];
    const legacyQr = pay[0]?.deposit_qr ?? "";
    const depositQrs = qrList.length > 0 ? qrList : legacyQr ? [legacyQr] : [];
    const approvedDep = await sql<{ total: number }>`
      select coalesce(sum(amount_cents), 0)::int as total
      from deposits where user_id = ${context.userId} and status = 'approved'
    `;
    const approvedDepositCents = Number(approvedDep[0]?.total ?? 0);
    return {
      tournamentCents: Number(sums[0]?.tournament ?? 0),
      depositCents: Number(sums[0]?.deposits ?? 0),
      bonusCents: Number(sums[0]?.bonuses ?? 0),
      depositUpi: depositUpis[0] ?? "",
      depositPayee: pay[0]?.deposit_payee ?? "Auric",
      depositQr: depositQrs[0] ?? "",
      depositUpis,
      depositQrs,
      canWithdraw: approvedDepositCents >= 10000,
      approvedDepositCents,
      ledger: ledger.map((row) => ({
        id: row.public_id || row.id,
        kind: row.kind,
        source: row.source,
        amountCents: Number(row.amount_cents),
        note: row.note,
        createdAt: row.created_at,
      })),
      deposits: deposits.map((row) => ({
        id: row.id,
        amountCents: Number(row.amount_cents),
        utr: row.utr,
        status: row.status,
        publicId: row.public_id,
        rejectionReason: row.rejection_reason,
        createdAt: row.created_at,
      })),
      bonuses: bonuses.map((row) => ({
        publicId: row.public_id,
        amountCents: Number(row.amount_cents),
        reason: row.reason,
        createdAt: row.created_at,
      })),
    };
  });

export const submitDeposit = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input)) need("Invalid deposit.");
    const utr = String(input.utr ?? "").trim();
    if (!/^[A-Za-z0-9]{6,30}$/.test(utr)) need("UTR should be 6–30 letters or numbers.");
    const paidUpi = typeof input.paidUpi === "string" ? input.paidUpi.trim().slice(0, 80) : "";
    return { amountCents: rupeesToPaise(input.amount, "amount"), utr, image: cleanShot(input.image), paidUpi };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await assertActive(sql, context.userId);
    const maint = await sql<{ maintenance_mode: boolean }>`select maintenance_mode from platform_settings where id = 1`;
    if (maint[0]?.maintenance_mode) need("Deposits are paused during maintenance.");
    await ensureDepositSlotColumns(sql);
    const known = await sql<{ deposit_upis: unknown; deposit_upi: string }>`
      select coalesce(deposit_upis, '[]'::jsonb) as deposit_upis, deposit_upi from platform_settings where id = 1
    `;
    const allowed = asStringList(known[0]?.deposit_upis);
    if (known[0]?.deposit_upi && !allowed.includes(known[0].deposit_upi)) allowed.push(known[0].deposit_upi);
    const paidUpi = data.paidUpi && allowed.includes(data.paidUpi) ? data.paidUpi : null;
    const id = crypto.randomUUID();
    try {
      await sql`
        insert into deposits (id, user_id, amount_cents, utr, screenshot, status, paid_upi)
        values (${id}, ${context.userId}, ${data.amountCents}, ${data.utr}, ${data.image}, 'pending', ${paidUpi})
      `;
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? String((error as { code: unknown }).code) : "";
      if (code === "23505") need("That UTR is already on a deposit.");
      throw error;
    }
    return { ok: true as const };
  });

export const getHistory = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const tasks = await sql<{ title: string; at: string }>`
      select t.title, to_char(c.completed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at
      from task_completions c join tasks t on t.id = c.task_id
      where c.user_id = ${context.userId}
      order by c.completed_at desc limit 20
    `;
    const matches = await sql<{
      id: string;
      code: string;
      status: string;
      at: string;
      winner_user_id: string | null;
      winner_payout: number | null;
      fee_amount: number | null;
    }>`
      select m.id, m.code, m.status,
             to_char(m.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at,
             m.winner_user_id, m.winner_payout, m.fee_amount
      from tdm_players p join tdm_matches m on m.id = p.match_id
      where p.user_id = ${context.userId}
      order by m.updated_at desc limit 30
    `;
    let cups: {
      id: string;
      title: string;
      status: string;
      format: string;
      at: string;
      entry_fee_paid: number;
      claimed_rank: number | null;
      review_status: string | null;
      prize_cents: number | null;
      prize_public_id: string | null;
    }[] = [];
    try {
      cups = await sql`
        select t.id, t.title, t.status, t.format,
               to_char(tp.joined_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at,
               tp.entry_fee_paid,
               s.claimed_rank,
               s.review_status,
               a.amount_cents as prize_cents,
               a.public_id as prize_public_id
        from tournament_players tp
        join tournaments t on t.id = tp.tournament_id
        left join tournament_result_submissions s
          on s.tournament_id = tp.tournament_id and s.user_id = tp.user_id
        left join tournament_awards a
          on a.tournament_id = tp.tournament_id and a.user_id = tp.user_id
        where tp.user_id = ${context.userId}
        order by tp.joined_at desc limit 30
      `;
    } catch {
      cups = await sql`
        select t.id, t.title, t.status, t.format,
               to_char(tp.joined_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at,
               tp.entry_fee_paid,
               null::int as claimed_rank,
               null::text as review_status,
               null::int as prize_cents,
               null::text as prize_public_id
        from tournament_players tp join tournaments t on t.id = tp.tournament_id
        where tp.user_id = ${context.userId}
        order by tp.joined_at desc limit 30
      `;
    }
    return {
      tasks,
      matches: matches.map((row) => {
        const won = row.winner_user_id === context.userId;
        const decided = Boolean(row.winner_user_id);
        return {
          id: row.id,
          code: row.code,
          status: row.status,
          at: row.at,
          result: !decided ? null : won ? "win" : "loss",
          rewardCents: won ? Number(row.winner_payout ?? 0) : 0,
          entryCents: Number(row.fee_amount ?? 0),
        };
      }),
      cups: cups.map((row) => ({
        id: row.id,
        title: row.title,
        status: row.status,
        format: row.format,
        at: row.at,
        entryCents: Number(row.entry_fee_paid ?? 0),
        claimedRank: row.claimed_rank != null ? Number(row.claimed_rank) : null,
        reviewStatus: row.review_status || null,
        prizeCents: row.prize_cents != null ? Number(row.prize_cents) : null,
        prizePublicId: row.prize_public_id || null,
      })),
    };
  });

async function ensureSupportTables(sql: Sql) {
  await sql`
    create table if not exists support_threads (
      id text primary key,
      user_id text not null references profiles (user_id) on delete cascade,
      status text not null default 'pending' check (status in ('pending', 'replied', 'closed')),
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      unique (user_id)
    )
  `;
  await sql`
    create table if not exists support_messages (
      id text primary key,
      thread_id text not null references support_threads (id) on delete cascade,
      sender_role text not null check (sender_role in ('user', 'admin')),
      sender_id text not null,
      body text not null,
      client_token text,
      created_at timestamptz not null default now()
    )
  `;
  await sql`
    create unique index if not exists support_messages_token_uidx
    on support_messages (client_token) where client_token is not null
  `;
  await sql`create index if not exists support_messages_thread_idx on support_messages (thread_id, created_at)`;
}

async function ownSupportThread(sql: Sql, userId: string) {
  await ensureSupportTables(sql);
  const existing = await sql<{ id: string; status: string }>`
    select id, status from support_threads where user_id = ${userId}
  `;
  if (existing[0]) return existing[0];
  const id = `sup-${userId}`;
  await sql`
    insert into support_threads (id, user_id, status)
    values (${id}, ${userId}, 'pending')
    on conflict (user_id) do nothing
  `;
  const again = await sql<{ id: string; status: string }>`
    select id, status from support_threads where user_id = ${userId}
  `;
  if (!again[0]) need("Could not open support.");
  return again[0];
}

export const sendSupport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const message = String(isRecord(input) ? input.message : "").trim();
    if (message.length < 4 || message.length > 800) need("Write a short message (4–800 characters).");
    const clientToken = String(isRecord(input) ? input.clientToken ?? "" : "").trim().slice(0, 80);
    return { message, clientToken: clientToken || null };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await assertActive(sql, context.userId);
    const thread = await ownSupportThread(sql, context.userId);
    if (data.clientToken) {
      const dup = await sql<{ id: string }>`
        select id from support_messages where client_token = ${data.clientToken} limit 1
      `;
      if (dup[0]) return { ok: true as const, duplicate: true as const };
    }
    const recent = await sql<{ id: string }>`
      select id from support_messages
      where thread_id = ${thread.id} and sender_role = 'user' and sender_id = ${context.userId} and body = ${data.message}
        and created_at > now() - interval '20 seconds'
      limit 1
    `;
    if (recent[0]) return { ok: true as const, duplicate: true as const };

    const messageId = crypto.randomUUID();
    await sql`
      insert into support_messages (id, thread_id, sender_role, sender_id, body, client_token)
      values (${messageId}, ${thread.id}, 'user', ${context.userId}, ${data.message}, ${data.clientToken})
    `;
    await sql`
      update support_threads set status = 'pending', updated_at = now() where id = ${thread.id}
    `;
    const who = await sql<{ display_name: string; email: string }>`
      select p.display_name, u."email" as email
      from profiles p join "user" u on u."id" = p.user_id
      where p.user_id = ${context.userId}
    `;
    const admins = await sql<{ user_id: string }>`select user_id from profiles where role = 'admin' and status = 'active'`;
    const body = `${who[0]?.display_name ?? "Member"} (${who[0]?.email ?? ""}): ${data.message}`;
    for (const admin of admins) {
      await sql`
        insert into notifications (id, user_id, title, body)
        values (${`sup-n-${messageId}-${admin.user_id}`}, ${admin.user_id}, 'Support message', ${body})
        on conflict (id) do nothing
      `;
    }
    return { ok: true as const, duplicate: false as const };
  });

export const mySupport = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await ensureSupportTables(sql);
    const threads = await sql<{ id: string; status: string; updated_at: unknown }>`
      select id, status, updated_at from support_threads where user_id = ${context.userId}
    `;
    const thread = threads[0];
    if (!thread) return { status: null as string | null, messages: [] as { id: string; role: "user" | "admin"; body: string; at: string }[] };
    const rows = await sql<{ id: string; sender_role: "user" | "admin"; body: string; created_at: unknown }>`
      select id, sender_role, body, created_at
      from support_messages
      where thread_id = ${thread.id}
      order by created_at asc
      limit 200
    `;
    return {
      status: thread.status,
      messages: rows.map((row) => ({
        id: row.id,
        role: row.sender_role,
        body: row.body,
        at: stamp(row.created_at) ?? "",
      })),
    };
  });

export const adminListSupport = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const status = isRecord(input) ? String(input.status ?? "all") : "all";
    if (!["pending", "replied", "closed", "all"].includes(status)) need("Unknown status.");
    return { status: status as "pending" | "replied" | "closed" | "all" };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "support_inbox");
    await ensureSupportTables(sql);
    const rows = await sql<{
      id: string;
      user_id: string;
      status: string;
      updated_at: unknown;
      display_name: string;
      email: string;
      last_body: string | null;
    }>`
      select t.id, t.user_id, t.status, t.updated_at, p.display_name, u."email" as email,
        (
          select m.body from support_messages m
          where m.thread_id = t.id
          order by m.created_at desc
          limit 1
        ) as last_body
      from support_threads t
      join profiles p on p.user_id = t.user_id
      join "user" u on u."id" = t.user_id
      where ${data.status} = 'all' or t.status = ${data.status}
      order by t.updated_at desc
      limit 100
    `;
    return rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      name: row.display_name,
      email: row.email,
      status: row.status,
      updatedAt: stamp(row.updated_at) ?? "",
      preview: row.last_body ?? "",
    }));
  });

export const adminSupportThread = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.threadId !== "string") need("Conversation missing.");
    return { threadId: input.threadId };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "support_inbox");
    await ensureSupportTables(sql);
    const threads = await sql<{
      id: string;
      user_id: string;
      status: string;
      display_name: string;
      email: string;
    }>`
      select t.id, t.user_id, t.status, p.display_name, u."email" as email
      from support_threads t
      join profiles p on p.user_id = t.user_id
      join "user" u on u."id" = t.user_id
      where t.id = ${data.threadId}
    `;
    const thread = threads[0];
    if (!thread) need("Conversation not found.");
    const rows = await sql<{ id: string; sender_role: "user" | "admin"; body: string; created_at: unknown }>`
      select id, sender_role, body, created_at
      from support_messages where thread_id = ${thread.id}
      order by created_at asc
      limit 200
    `;
    return {
      id: thread.id,
      userId: thread.user_id,
      name: thread.display_name,
      email: thread.email,
      status: thread.status,
      messages: rows.map((row) => ({
        id: row.id,
        role: row.sender_role,
        body: row.body,
        at: stamp(row.created_at) ?? "",
      })),
    };
  });

export const adminReplySupport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.threadId !== "string") need("Conversation missing.");
    const message = String(input.message ?? "").trim();
    if (message.length < 1 || message.length > 800) need("Write a reply (1–800 characters).");
    const clientToken = String(input.clientToken ?? "").trim().slice(0, 80);
    return { threadId: input.threadId, message, clientToken: clientToken || null };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "support_inbox");
    await ensureSupportTables(sql);
    const threads = await sql<{ id: string; user_id: string }>`
      select id, user_id from support_threads where id = ${data.threadId}
    `;
    const thread = threads[0];
    if (!thread) need("Conversation not found.");
    if (data.clientToken) {
      const dup = await sql<{ id: string }>`select id from support_messages where client_token = ${data.clientToken} limit 1`;
      if (dup[0]) return { ok: true as const, duplicate: true as const };
    }
    const recent = await sql<{ id: string }>`
      select id from support_messages
      where thread_id = ${thread.id} and sender_role = 'admin' and sender_id = ${context.userId} and body = ${data.message}
        and created_at > now() - interval '20 seconds'
      limit 1
    `;
    if (recent[0]) return { ok: true as const, duplicate: true as const };
    const messageId = crypto.randomUUID();
    await sql`
      insert into support_messages (id, thread_id, sender_role, sender_id, body, client_token)
      values (${messageId}, ${thread.id}, 'admin', ${context.userId}, ${data.message}, ${data.clientToken})
    `;
    await sql`update support_threads set status = 'replied', updated_at = now() where id = ${thread.id}`;
    await sql`
      insert into notifications (id, user_id, title, body)
      values (${`sup-r-${messageId}`}, ${thread.user_id}, 'Support reply', ${data.message})
      on conflict (id) do nothing
    `;
    return { ok: true as const, duplicate: false as const };
  });

export const adminSetSupportStatus = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.threadId !== "string") need("Conversation missing.");
    const status = String(input.status ?? "");
    if (status !== "pending" && status !== "replied" && status !== "closed") need("Unknown status.");
    return { threadId: input.threadId, status: status as "pending" | "replied" | "closed" };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "support_inbox");
    await ensureSupportTables(sql);
    const rows = await sql<{ id: string }>`
      update support_threads set status = ${data.status}, updated_at = now()
      where id = ${data.threadId}
      returning id
    `;
    if (!rows[0]) need("Conversation not found.");
    return { ok: true as const };
  });

export const staffFeed = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const role = await sql<{ role: string }>`select role from profiles where user_id = ${context.userId}`;
    if (role[0]?.role !== "admin") return null;
    await touch(sql, context.userId);
    await sql`select tdm_resolve_timeouts()`;
    await resolveTdmTimeoutsApp(sql);
    await resolveTdmReviews(sql);
    const notes = await sql<{
      id: string;
      match_id: string;
      code: string;
      kind: string;
      title: string;
      body: string;
      created_at: unknown;
      acked_at: unknown;
    }>`
      select n.id, n.match_id, m.code, n.kind, n.title, n.body, n.created_at, n.acked_at
      from tdm_notifications n
      join tdm_matches m on m.id = n.match_id
      order by n.created_at desc
      limit 40
    `;
    return {
      notes: notes.map((note) => ({
        id: note.id,
        matchId: note.match_id,
        code: note.code,
        kind: note.kind,
        title: note.title,
        body: note.body,
        createdAt: stamp(note.created_at) ?? "",
        ackedAt: stamp(note.acked_at),
      })),
    };
  });

export const ackStaff = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.id !== "string") need("Notification missing.");
    return { id: input.id };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdmin(sql, context.userId);
    await sql`
      update tdm_notifications
      set acked_at = coalesce(acked_at, now()), acked_by = coalesce(acked_by, ${context.userId})
      where id = ${data.id}
    `;
    return { ok: true as const };
  });

export const pushSetup = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await assertActive(sql, context.userId);
    const { vapidPublicKey } = await import("@/lib/play/push.server");
    return { publicKey: await vapidPublicKey(sql) };
  });

export const savePushSubscription = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input)) need("Invalid subscription.");
    const endpoint = String(input.endpoint ?? "");
    const p256dh = String(input.p256dh ?? "");
    const auth = String(input.auth ?? "");
    if (!endpoint.startsWith("https://") || p256dh.length < 8 || auth.length < 4) need("Invalid subscription.");
    return { endpoint, p256dh, auth };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await assertActive(sql, context.userId);
    await sql`
      insert into push_subscriptions (id, user_id, endpoint, p256dh, auth_key)
      values (${crypto.randomUUID()}, ${context.userId}, ${data.endpoint}, ${data.p256dh}, ${data.auth})
      on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth_key = excluded.auth_key
    `;
    return { ok: true as const };
  });

export const adminSetRoom = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.matchId !== "string") need("Match missing.");
    return { matchId: input.matchId, ...cleanRoom(input.roomId, input.password) };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "tdm_matches");
    const saved = await sql<{ status: string }>`
      with ok as (
        select m.id from tdm_matches m
        where m.id = ${data.matchId}
          and m.settled = false
          and m.notified_at is not null
          and m.status in ('WAITING_FOR_PLAYER', 'WAITING_FOR_ROOM', 'WAITING_FOR_ROOM_JOINED')
          and not exists (select 1 from tdm_rooms r where r.match_id = m.id)
          and not exists (
            select 1 from tdm_players p where p.match_id = m.id and p.has_room_card is true
          )
          and (select count(*) from tdm_players p where p.match_id = m.id and p.has_room_card is false) = 2
      ),
      ins as (
        insert into tdm_rooms (match_id, room_id, room_password, provided_by, provider_role)
        select id, ${data.roomId}, ${data.roomPassword}, ${context.userId}, 'admin' from ok
        returning match_id
      ),
      upd as (
        update tdm_matches m
        set room_source = 'admin',
            assigned_admin_id = coalesce(m.assigned_admin_id, ${context.userId}),
            updated_at = now(),
            status = case
              when (select count(*) from tdm_players where match_id = m.id) < 2 then 'WAITING_FOR_PLAYER'
              else 'WAITING_FOR_ROOM_JOINED'
            end
        where m.id = ${data.matchId} and exists (select 1 from ins)
        returning status
      )
      select status from upd
    `;
    if (!saved[0]) need("A player room is already set, or both players have not asked staff for a room.");
    await lockFees(sql, data.matchId);
    await sql`
      update tdm_notifications
      set acked_at = coalesce(acked_at, now()), acked_by = coalesce(acked_by, ${context.userId})
      where match_id = ${data.matchId} and kind = 'room_needed' and acked_at is null
    `;
    await audit(sql, context.userId, "set_room", data.matchId, "Staff created the custom room");
    const players = await sql<{ user_id: string }>`select user_id from tdm_players where match_id = ${data.matchId}`;
    for (const p of players) {
      const nid = `room-admin-${data.matchId}-${p.user_id}`;
      await sql`
        insert into notifications (id, user_id, title, body)
        values (${nid}, ${p.user_id}, 'Staff room is ready', 'Admin shared Room ID and password. Join the match room now.')
        on conflict (id) do nothing
      `;
      const { pushToUser } = await import("@/lib/play/push.server");
      await pushToUser(sql, p.user_id, "Staff room is ready", "Room details are available. Open the match and join.", `/tdm/${data.matchId}`);
    }
    return { ok: true as const };
  });

export const adminDecide = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.matchId !== "string") need("Match missing.");
    const note = String(input.note ?? "").trim().slice(0, 240) || "Admin review";
    return {
      matchId: input.matchId,
      winnerUserId: typeof input.winnerUserId === "string" ? input.winnerUserId : "",
      dispute: input.dispute === true,
      note,
    };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "tdm_matches");
    if (data.dispute) {
      const rows = await sql<{ id: string }>`
        update tdm_matches
        set status = 'DISPUTED', result_reason = ${data.note}, updated_at = now(),
            assigned_admin_id = coalesce(assigned_admin_id, ${context.userId})
        where id = ${data.matchId} and settled = false
          and status in ('UNDER_ADMIN_REVIEW', 'WAITING_FOR_SCREENSHOT', 'IN_PROGRESS')
        returning id
      `;
      if (!rows[0]) need("This match cannot be disputed now.");
      await sql`delete from tdm_active where match_id = ${data.matchId}`;
      await sql`
        insert into tdm_results (id, match_id, decision, reason, decided_by)
        values (${crypto.randomUUID()}, ${data.matchId}, 'disputed', ${data.note}, ${context.userId})
      `;
      await audit(sql, context.userId, "dispute", data.matchId, data.note);
      return { ok: true as const };
    }
    if (!data.winnerUserId) need("Pick a winner.");
    const paid = await sql<{ tdm_settle_winner: string }>`
      select tdm_settle_winner(
        ${data.matchId},
        ${data.winnerUserId},
        ${data.note},
        ${context.userId},
        'admin_winner',
        array['UNDER_ADMIN_REVIEW', 'DISPUTED']::text[]
      ) as tdm_settle_winner
    `;
    const code = paid[0]?.tdm_settle_winner;
    if (code !== "ok") need(code === "duplicate" || code === "already" ? "This match was already paid." : "Winner was not paid.");
    await audit(sql, context.userId, "decide_winner", data.matchId, data.note);
    const losers = await sql<{ user_id: string }>`
      select user_id from tdm_players where match_id = ${data.matchId} and user_id <> ${data.winnerUserId}
    `;
    const claimRows = await sql<{ claim: string | null }>`
      select result_claim as claim from tdm_players where match_id = ${data.matchId}
    `;
    const bothClaimedWin =
      claimRows.length >= 2 && claimRows.every((row) => row.claim === "win");
    const { pushToUser } = await import("@/lib/play/push.server");
    for (const loser of losers) {
      const lid = `${data.matchId}-lose`;
      await sql`
        insert into notifications (id, user_id, title, body)
        values (${lid}, ${loser.user_id}, 'Match result declared', 'Admin review finished. You did not win this TDM match.')
        on conflict (id) do nothing
      `;
      await pushToUser(
        sql,
        loser.user_id,
        "Match result declared",
        "Admin review finished. You did not win this match.",
        `/tdm/${data.matchId}`,
      );
      // Critical warning ONLY when both players claimed WIN and admin named the other the winner
      if (bothClaimedWin) {
        const wid = `${data.matchId}-crit-${loser.user_id}`;
        await sql`
          insert into player_warnings (id, user_id, match_id, reason, issued_by, active)
          values (
            ${wid},
            ${loser.user_id},
            ${data.matchId},
            'Critical warning: both players claimed WIN; admin declared the opponent the winner.',
            ${context.userId},
            true
          )
          on conflict (id) do nothing
        `;
        const cntRows = await sql<{ cnt: string }>`
          select count(*)::text as cnt from player_warnings where user_id = ${loser.user_id} and active = true
        `;
        const activeWarnings = Number(cntRows[0]?.cnt ?? 0);
        const warnBody =
          activeWarnings >= 3
            ? `You received a critical warning (${activeWarnings}/3). TDM is now suspended on this account. Contact @Auric_Admin.`
            : `You received a critical warning (${activeWarnings}/3). After 3 warnings TDM is suspended.`;
        await sql`
          insert into notifications (id, user_id, title, body)
          values (${wid + "-n"}, ${loser.user_id}, 'Critical warning', ${warnBody})
          on conflict (id) do nothing
        `;
        await pushToUser(sql, loser.user_id, "Critical warning", warnBody, `/tdm/${data.matchId}`);
      }
    }
    // Screenshots auto-delete after winner is declared
    await sql`delete from tdm_screenshots where match_id = ${data.matchId}`;
    await sql`delete from tdm_match_chat where match_id = ${data.matchId}`;
    // Referral: if either player was referred and now has 5 completed TDMs, pay ₹25 each
    try {
      const pls = await sql<{ user_id: string }>`select user_id from tdm_players where match_id = ${data.matchId}`;
      for (const pl of pls) await maybePayReferralReward(sql, pl.user_id);
    } catch { /* optional */ }
    return { ok: true as const };
  });

export const adminRefund = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.matchId !== "string") need("Match missing.");
    return { matchId: input.matchId, note: String(input.note ?? "").trim().slice(0, 240) || "Refunded by staff" };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "transactions");
    const rows = await sql<{ tdm_refund_match: string }>`
      select tdm_refund_match(${data.matchId}, ${data.note}, ${context.userId}) as tdm_refund_match
    `;
    if (rows[0]?.tdm_refund_match !== "ok") need("This match cannot be refunded.");
    await audit(sql, context.userId, "refund", data.matchId, data.note);
    await sql`delete from tdm_screenshots where match_id = ${data.matchId}`;
    await sql`delete from tdm_match_chat where match_id = ${data.matchId}`;
    return { ok: true as const };
  });

export const adminListTdm = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "tdm_matches");
    await sql`select tdm_resolve_timeouts()`;
    await resolveTdmTimeoutsApp(sql);
    await resolveTdmReviews(sql);
    const rows = await sql<{
      id: string;
      code: string;
      status: string;
      entry_fee: number;
      prize_pool: number;
      fee_percent: number | null;
      room_source: string | null;
      assigned_admin_id: string | null;
      notified: boolean;
      updated_at: unknown;
    }>`
      select id, code, status, entry_fee, prize_pool, fee_percent, room_source, assigned_admin_id,
             (notified_at is not null) as notified, updated_at
      from tdm_matches
      order by updated_at desc
      limit 60
    `;
    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      status: row.status,
      entryFee: Number(row.entry_fee),
      prizePool: Number(row.prize_pool),
      feePercent: row.fee_percent,
      roomSource: row.room_source,
      assignedAdminId: row.assigned_admin_id,
      notified: Boolean(row.notified),
      updatedAt: stamp(row.updated_at) ?? "",
    }));
  });

export const adminListDeposits = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((status: unknown) => (status === "approved" || status === "rejected" || status === "all" ? status : "pending"))
  .handler(async ({ context, data: status }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "deposit");
    await ensureDepositSlotColumns(sql);
    const rows = await sql<{
      id: string;
      user_id: string;
      name: string;
      email: string;
      amount_cents: number;
      utr: string;
      status: string;
      has_shot: boolean;
      public_id: string | null;
      rejection_reason: string | null;
      paid_upi: string | null;
      created_at: string;
    }>`
      select d.id, d.user_id, p.display_name as name, u."email" as email, d.amount_cents, d.utr, d.status,
             (d.screenshot is not null) as has_shot, d.public_id, d.rejection_reason, d.paid_upi,
             to_char(d.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at
      from deposits d
      join profiles p on p.user_id = d.user_id
      join "user" u on u."id" = d.user_id
      where ${status}::text = 'all' or d.status = ${status}
      order by d.created_at desc
      limit 80
    `;
    return rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      name: row.name,
      email: row.email,
      amountCents: Number(row.amount_cents),
      utr: row.utr,
      status: row.status,
      hasShot: Boolean(row.has_shot),
      publicId: row.public_id,
      rejectionReason: row.rejection_reason,
      paidUpi: row.paid_upi,
      createdAt: row.created_at,
    }));
  });

export const adminDepositShot = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((id: unknown) => {
    if (typeof id !== "string" || id.length < 8) need("Deposit missing.");
    return id;
  })
  .handler(async ({ context, data: id }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "deposit");
    const rows = await sql<{ screenshot: string | null }>`select screenshot from deposits where id = ${id}`;
    return { image: rows[0]?.screenshot ?? null };
  });

export const adminActDeposit = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.id !== "string") need("Deposit missing.");
    if (input.action !== "approve" && input.action !== "reject") need("Choose approve or reject.");
    return { id: input.id, action: input.action, reason: String(input.reason ?? "") };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "deposit");
    if (data.action === "approve") {
      const rows = await sql<{ approve_deposit: string }>`select approve_deposit(${data.id}, ${context.userId}) as approve_deposit`;
      const code = rows[0]?.approve_deposit ?? "missing";
      if (code === "missing") need("That deposit is gone.");
      if (code === "bad_status") need("That deposit is no longer pending.");
      if (code === "duplicate") need("That deposit was already credited.");
      if (code === "no_wallet") need("That user has no wallet, so nothing was credited and the screenshot was kept.");
      await audit(sql, context.userId, "approve_deposit", data.id, code);
      return { publicId: code };
    }
    const rows = await sql<{ reject_deposit: string }>`
      select reject_deposit(${data.id}, ${context.userId}, ${data.reason}) as reject_deposit
    `;
    const code = rows[0]?.reject_deposit ?? "missing";
    if (code !== "ok") need(code === "reason_required" ? "Write a short rejection reason." : "Could not reject that deposit.");
    await audit(sql, context.userId, "reject_deposit", data.id, data.reason);
    return { publicId: null };
  });

export const adminGrantBonus = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.userId !== "string") need("Choose a user.");
    const reason = String(input.reason ?? "").trim();
    const token = String(input.token ?? "").trim();
    if (token.length < 8 || token.length > 80) need("Refresh and try the bonus again.");
    return { userId: input.userId, amountCents: rupeesToPaise(input.amount, "bonus"), reason, token };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "bonus");
    const id = crypto.randomUUID();
    const rows = await sql<{ grant_bonus: string }>`
      select grant_bonus(${id}, ${context.userId}, ${data.userId}, ${data.amountCents}, ${data.reason}, ${data.token}) as grant_bonus
    `;
    const code = rows[0]?.grant_bonus ?? "missing";
    if (code === "duplicate") need("This bonus was already granted.");
    if (code === "missing") need("That user was not found.");
    if (code === "reason_required") need("Write a short reason.");
    if (code === "bad_amount") need("Enter a bonus amount.");
    if (code === "no_wallet") need("That user has no wallet, so the bonus was not credited.");
    if (!code.startsWith("AUR-")) need("Could not grant the bonus.");
    await audit(sql, context.userId, "bonus", data.userId, `${code} ${data.reason}`);
    return { publicId: code };
  });

const TOURNEY = new Set(["draft", "open", "closed", "live", "completed", "cancelled"]);


/** Staff: publish room ID + password so registered players can see them. */

export const adminSetWager = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.userId !== "string") need("Pick a user.");
    const rupees = Number(input.wagerRupees);
    if (!Number.isFinite(rupees) || rupees < 0) need("Enter wager remaining in rupees (0 or more).");
    return { userId: input.userId, remainingCents: Math.round(rupees * 100) };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "bonus");
    try {
      const rows = await sql<{ admin_set_wager: string }>`
        select admin_set_wager(${data.userId}, ${data.remainingCents}) as admin_set_wager
      `;
      const code = rows[0]?.admin_set_wager ?? "error";
      if (code === "no_wallet") need("That user has no wallet.");
      if (code !== "ok") need("Could not update wager.");
    } catch {
      await sql`
        update wallets set wager_remaining_cents = ${data.remainingCents} where user_id = ${data.userId}
      `;
    }
    await audit(sql, context.userId, "wager", data.userId, `set remaining ${data.remainingCents}`);
    return { ok: true as const };
  });

export const adminPublishTournamentRoom = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.tournamentId !== "string") need("Tournament missing.");
    const roomId = String(input.roomId ?? "").trim();
    const roomPassword = String(input.roomPassword ?? "").trim();
    if (!/^[A-Za-z0-9]{4,20}$/.test(roomId)) need("Room ID should be 4–20 letters or numbers.");
    if (roomPassword.length < 3 || roomPassword.length > 20 || /\s/.test(roomPassword)) {
      need("Password should be 3–20 characters with no spaces.");
    }
    return { tournamentId: input.tournamentId, roomId, roomPassword };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "tournament");
    const updated = await sql<{ id: string }>`
      update tournaments
      set room_id = ${data.roomId},
          room_password = ${data.roomPassword},
          room_published_at = now(),
          pending_room_id = null,
          pending_room_password = null,
          pending_room_by = null,
          pending_room_at = null,
          room_request_user_id = null,
          updated_at = now()
      where id = ${data.tournamentId}
        and status in ('open', 'closed', 'live')
      returning id
    `;
    if (!updated[0]) need("Tournament not found or not in a liveable status.");
    // Notify all registered players
    const players = await sql<{ user_id: string }>`
      select user_id from tournament_players where tournament_id = ${data.tournamentId}
    `;
    for (const pl of players) {
      const nid = `tourn-room-${data.tournamentId}-${pl.user_id}`;
      await sql`
        insert into notifications (id, user_id, title, body)
        values (
          ${nid},
          ${pl.user_id},
          'Room credentials live',
          ${`Room ID and password are now available for this tournament. Open the tournament page to join.`}
        )
        on conflict (id) do nothing
      `;
      try {
        const { pruneUserNotifications } = await import("@/lib/notifications-prune");
        await pruneUserNotifications(sql, pl.user_id, 5);
      } catch { /* optional */ }
    }
    await audit(sql, context.userId, "publish_tournament_room", data.tournamentId, data.roomId);
    return { ok: true as const };
  });

/** Staff: ask one registered player to create the custom room and submit ID/password. */
export const adminRequestTournamentRoom = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.tournamentId !== "string" || typeof input.userId !== "string") {
      need("Pick a registered player.");
    }
    return { tournamentId: input.tournamentId, userId: input.userId };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "tournament");
    const seat = await sql<{ user_id: string; ign: string }>`
      select user_id, ign from tournament_players
      where tournament_id = ${data.tournamentId} and user_id = ${data.userId}
    `;
    if (!seat[0]) need("That player is not registered in this tournament.");
    await sql`
      update tournaments
      set room_request_user_id = ${data.userId},
          pending_room_id = null,
          pending_room_password = null,
          pending_room_by = null,
          pending_room_at = null,
          room_id = null,
          room_password = null,
          room_published_at = null,
          updated_at = now()
      where id = ${data.tournamentId}
    `;
    const nid = `tourn-room-req-${data.tournamentId}-${data.userId}`;
    await sql`
      insert into notifications (id, user_id, title, body)
      values (
        ${nid},
        ${data.userId},
        'Create tournament room',
        'Staff asked you to create the custom room. Open the tournament page, enter Room ID and password, then submit.'
      )
      on conflict (id) do update set title = excluded.title, body = excluded.body, read = false
    `;
    try {
      const { pruneUserNotifications } = await import("@/lib/notifications-prune");
      await pruneUserNotifications(sql, data.userId, 5);
    } catch { /* optional */ }
    await audit(sql, context.userId, "request_tournament_room", data.tournamentId, data.userId);
    return { ok: true as const, ign: seat[0].ign };
  });

/** Registered player who was asked: submit room ID/password for staff to publish. */
export const submitTournamentRoom = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.tournamentId !== "string") need("Tournament missing.");
    const roomId = String(input.roomId ?? "").trim();
    const roomPassword = String(input.roomPassword ?? "").trim();
    if (!/^[A-Za-z0-9]{4,20}$/.test(roomId)) need("Room ID should be 4–20 letters or numbers.");
    if (roomPassword.length < 3 || roomPassword.length > 20 || /\s/.test(roomPassword)) {
      need("Password should be 3–20 characters with no spaces.");
    }
    return { tournamentId: input.tournamentId, roomId, roomPassword };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const t = await sql<{ room_request_user_id: string | null; room_published_at: string | null }>`
      select room_request_user_id, room_published_at from tournaments where id = ${data.tournamentId}
    `;
    if (!t[0]) need("Tournament not found.");
    if (t[0].room_published_at) need("Room is already live.");
    if (t[0].room_request_user_id !== context.userId) need("Staff did not assign room creation to you.");
    await sql`
      update tournaments
      set pending_room_id = ${data.roomId},
          pending_room_password = ${data.roomPassword},
          pending_room_by = ${context.userId},
          pending_room_at = now(),
          updated_at = now()
      where id = ${data.tournamentId}
    `;
    // Notify staff
    const admins = await sql<{ user_id: string }>`
      select user_id from profiles where role = 'admin' and status = 'active'
    `;
    for (const admin of admins) {
      const nid = `tourn-room-pending-${data.tournamentId}-${admin.user_id}`;
      await sql`
        insert into notifications (id, user_id, title, body)
        values (
          ${nid},
          ${admin.user_id},
          'Player submitted room',
          'A player submitted room ID and password. Open Admin → Tournaments to review and publish for all players.'
        )
        on conflict (id) do update set title = excluded.title, body = excluded.body, read = false
      `;
    }
    return { ok: true as const };
  });

export const adminSaveTournament = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input)) need("Invalid tournament.");
    const title = String(input.title ?? "").trim();
    if (title.length < 3 || title.length > 80) need("Title should be 3–80 characters.");
    const status = String(input.status ?? "draft");
    if (!TOURNEY.has(status)) need("Unknown status.");
    const entry = Math.round(Number(input.entryFee ?? 0));
    const prize = Math.round(Number(input.prizePool ?? 0));
    if (!Number.isFinite(entry) || entry < 0 || !Number.isFinite(prize) || prize < 0) need("Fees must be numbers.");
    const startsRaw = String(input.startsAt ?? "").trim();
    if (startsRaw && Number.isNaN(new Date(startsRaw).getTime())) need("Start time is not valid.");
    return {
      id: typeof input.id === "string" ? input.id : "",
      title,
      description: String(input.description ?? "").trim().slice(0, 600),
      format: String(input.format ?? "Squad").trim().slice(0, 24) || "Squad",
      mapName: String(input.mapName ?? "").trim().slice(0, 40),
      entryFee: entry * 100,
      prizePool: prize * 100,
      prizeNotes: String(input.prizeNotes ?? "").trim().slice(0, 400),
      rules: String(input.rules ?? "").trim().slice(0, 800),
      resultNotes: String(input.resultNotes ?? "").trim().slice(0, 400),
      maxPlayers: Math.min(256, Math.max(2, Math.round(Number(input.maxPlayers ?? 16)))),
      startsAt: startsRaw ? new Date(startsRaw).toISOString() : null,
      status,
    };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "tournament");
    if (data.id) {
      const current = await sql<{ entry_fee: number; status: string }>`
        select entry_fee, status from tournaments where id = ${data.id}
      `;
      if (!current[0]) need("Tournament not found.");
      const taken = await sql<{ n: number }>`select count(*)::int as n from tournament_players where tournament_id = ${data.id}`;
      const fee = (taken[0]?.n ?? 0) > 0 ? current[0].entry_fee : data.entryFee;
      await sql`
        update tournaments
        set title = ${data.title}, description = ${data.description}, format = ${data.format}, map_name = ${data.mapName},
            entry_fee = ${fee}, prize_pool = ${data.prizePool}, prize_notes = ${data.prizeNotes}, rules = ${data.rules},
            starts_at = ${data.startsAt}, max_players = ${data.maxPlayers}, result_notes = ${data.resultNotes}, updated_at = now()
        where id = ${data.id}
      `;
      if (data.status !== current[0].status) await applyTournamentStatus(sql, data.id, data.status, context.userId);
      await audit(sql, context.userId, "edit_tournament", data.id, data.title);
      return { id: data.id };
    }
    const id = crypto.randomUUID();
    await sql`
      insert into tournaments (
        id, title, description, format, map_name, entry_fee, prize_pool, prize_notes, rules,
        starts_at, max_players, status, result_notes, created_by
      ) values (
        ${id}, ${data.title}, ${data.description}, ${data.format}, ${data.mapName}, ${data.entryFee}, ${data.prizePool},
        ${data.prizeNotes}, ${data.rules}, ${data.startsAt}, ${data.maxPlayers}, 'draft', ${data.resultNotes}, ${context.userId}
      )
    `;
    if (data.status !== "draft") await applyTournamentStatus(sql, id, data.status, context.userId);
    await audit(sql, context.userId, "create_tournament", id, data.title);
    return { id };
  });

async function applyTournamentStatus(sql: Sql, tournamentId: string, status: string, actor: string) {
  if (status === "cancelled") {
    const rows = await sql<{ cancel_tournament: string }>`
      select cancel_tournament(${tournamentId}, ${actor}) as cancel_tournament
    `;
    if (rows[0]?.cancel_tournament !== "ok") need("Tournament was already cancelled.");
    return;
  }
  if (status === "live") {
    await sql`
      update tournaments
      set status = 'live',
          live_at = coalesce(live_at, now()),
          result_upload_opens_at = coalesce(result_upload_opens_at, now() + interval '10 minutes'),
          updated_at = now()
      where id = ${tournamentId} and status <> 'cancelled'
    `;
    // Notify every registered player
    const titleRow = await sql<{ title: string }>`select title from tournaments where id = ${tournamentId}`;
    const cupTitle = titleRow[0]?.title || "Tournament";
    const players = await sql<{ user_id: string }>`
      select user_id from tournament_players where tournament_id = ${tournamentId}
    `;
    for (const p of players) {
      const nid = `tourn-live-${tournamentId}-${p.user_id}`;
      await sql`
        insert into notifications (id, user_id, title, body)
        values (
          ${nid},
          ${p.user_id},
          'Tournament is LIVE',
          ${`"${cupTitle}" is live now. Open the tournament for room details and join.` }
        )
        on conflict (id) do update set title = excluded.title, body = excluded.body, read = false
      `;
      try {
        const { pushToUser } = await import("@/lib/play/push.server");
        await pushToUser(
          sql,
          p.user_id,
          "Tournament is LIVE",
          `"${cupTitle}" is live. Open the app and join.`,
          `/tournaments/${tournamentId}`,
        );
      } catch { /* optional */ }
    }
  } else {
    await sql`
      update tournaments set status = ${status}, updated_at = now()
      where id = ${tournamentId} and status <> 'cancelled'
    `;
  }
  await audit(sql, actor, "tournament_status", tournamentId, status);
}

async function ensureTournamentResultTables(sql: Sql) {
  await sql`alter table tournaments add column if not exists live_at timestamptz`;
  await sql`alter table tournaments add column if not exists result_upload_opens_at timestamptz`;
  await sql`
    create table if not exists tournament_prize_slots (
      tournament_id text not null references tournaments (id) on delete cascade,
      from_rank int not null check (from_rank >= 1),
      to_rank int not null check (to_rank >= from_rank),
      amount_cents int not null check (amount_cents >= 0),
      primary key (tournament_id, from_rank, to_rank)
    )
  `;
  await sql`
    create table if not exists tournament_result_submissions (
      id text primary key,
      tournament_id text not null references tournaments (id) on delete cascade,
      user_id text not null references profiles (user_id),
      claimed_rank int not null check (claimed_rank >= 1 and claimed_rank <= 256),
      image_data text,
      review_status text not null default 'pending',
      reviewed_by text,
      reviewed_at timestamptz,
      review_note text not null default '',
      submitted_at timestamptz not null default now(),
      unique (tournament_id, user_id)
    )
  `;
  await sql`alter table tournament_result_submissions add column if not exists review_status text not null default 'pending'`;
  await sql`alter table tournament_result_submissions add column if not exists reviewed_by text`;
  await sql`alter table tournament_result_submissions add column if not exists reviewed_at timestamptz`;
  await sql`alter table tournament_result_submissions add column if not exists review_note text not null default ''`;
}

export const adminAwardTournament = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.tournamentId !== "string" || typeof input.userId !== "string") need("Pick a registered player.");
    return {
      tournamentId: input.tournamentId,
      userId: input.userId,
      amountCents: rupeesToPaise(input.amount, "prize"),
      note: String(input.note ?? "").slice(0, 200),
    };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "tournament");
    const id = crypto.randomUUID();
    const rows = await sql<{ award_tournament: string }>`
      select award_tournament(${id}, ${context.userId}, ${data.tournamentId}, ${data.userId}, ${data.amountCents}, ${data.note}) as award_tournament
    `;
    const code = rows[0]?.award_tournament ?? "missing";
    if (code === "duplicate") need("That player was already paid for this tournament.");
    if (code === "not_registered") need("That player is not registered.");
    if (!code.startsWith("AUR-")) need("Could not pay the prize.");
    await audit(sql, context.userId, "award_tournament", data.tournamentId, code);
    return { publicId: code };
  });

export const adminListBgmi = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((query: unknown) => (typeof query === "string" ? query.trim().slice(0, 80) : ""))
  .handler(async ({ context, data: query }) => {
    const sql = await getSql();
    await requireAdmin(sql, context.userId);
    const _ownerRows = await sql<{ is_owner: boolean }>`select coalesce(is_owner,false) as is_owner from profiles where user_id = ${context.userId}`;
    if (!_ownerRows[0]?.is_owner) throw new Error("Only the Main Admin (Owner) can perform this action.");
    const rows = await sql.query<{
      user_id: string;
      name: string;
      email: string;
      bgmi_uid: string;
      ign: string;
      status: string;
    }>(
      `select b.user_id, p.display_name as name, u."email" as email, b.bgmi_uid, b.ign, p.status
       from bgmi_profiles b
       join profiles p on p.user_id = b.user_id
       join "user" u on u."id" = b.user_id
       where ($1 = '' or b.bgmi_uid ilike '%' || $1 || '%' or b.ign ilike '%' || $1 || '%' or u."email" ilike '%' || $1 || '%' or p.display_name ilike '%' || $1 || '%')
       order by b.updated_at desc limit 80`,
      [query],
    );
    return rows.map((row) => ({
      userId: row.user_id,
      name: row.name,
      email: row.email,
      uid: row.bgmi_uid,
      ign: row.ign,
      status: row.status,
    }));
  });

export const adminSaveRule = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.slug !== "string") need("Rule missing.");
    const body = String(input.body ?? "").trim();
    const title = String(input.title ?? "").trim();
    if (title.length < 2 || body.length < 8) need("Write a title and the rule text.");
    return { slug: input.slug, title: title.slice(0, 80), body: body.slice(0, 4000), bump: input.bump === true };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdmin(sql, context.userId);
    const _ownerRows = await sql<{ is_owner: boolean }>`select coalesce(is_owner,false) as is_owner from profiles where user_id = ${context.userId}`;
    if (!_ownerRows[0]?.is_owner) throw new Error("Only the Main Admin (Owner) can perform this action.");
    const rows = await sql<{ slug: string }>`
      update site_rules
      set title = ${data.title},
          body = ${data.body},
          version = version + case when ${data.bump} then 1 else 0 end,
          updated_at = now()
      where slug = ${data.slug}
      returning slug
    `;
    if (!rows[0]) need("That rule was not found.");
    await audit(sql, context.userId, "edit_rule", data.slug, data.bump ? "Updated and bumped version" : "Updated text");
    return { ok: true as const };
  });

export const resolveTdmTimeouts = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await requireAdmin(sql, context.userId);
    const rows = await sql<{ tdm_resolve_timeouts: number }>`select tdm_resolve_timeouts() as tdm_resolve_timeouts`;
    return { settled: Number(rows[0]?.tdm_resolve_timeouts ?? 0) };
  });

export const submitCheatReport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input)) need("Invalid report.");
    const message = String(input.message ?? "").trim();
    if (message.length < 8 || message.length > 800) need("Describe what happened (8–800 characters).");
    const matchCode = String(input.matchCode ?? "").trim().slice(0, 40);
    return { message, matchCode, image: cleanShot(input.image) };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await assertActive(sql, context.userId);
    const id = crypto.randomUUID();
    let matchId: string | null = null;
    let accused: string | null = null;
    if (data.matchCode) {
      const matches = await sql<{ id: string }>`
        select id from tdm_matches where id = ${data.matchCode} or code = ${data.matchCode} limit 1
      `;
      matchId = matches[0]?.id ?? null;
      if (matchId) {
        const others = await sql<{ user_id: string }>`
          select user_id from tdm_players where match_id = ${matchId} and user_id <> ${context.userId}
        `;
        if (others.length === 1) accused = others[0]?.user_id ?? null;
      }
    }
    await sql`
      insert into cheat_reports (id, reporter_id, accused_user_id, match_id, message, evidence, status)
      values (${id}, ${context.userId}, ${accused}, ${matchId}, ${data.message}, ${data.image}, 'pending')
    `;
    const admins = await sql<{ user_id: string }>`select user_id from profiles where role = 'admin' and status = 'active'`;
    for (const admin of admins) {
      await sql`
        insert into notifications (id, user_id, title, body)
        values (${crypto.randomUUID()}, ${admin.user_id}, 'Cheating report', ${data.message.slice(0, 180)})
      `;
    }
    return { ok: true as const, id };
  });

export const myCheatReports = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const rows = await sql<{ id: string; status: string; message: string; review_note: string | null; created_at: string }>`
      select id, status, message, review_note,
        to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at
      from cheat_reports where reporter_id = ${context.userId}
      order by created_at desc limit 20
    `;
    return rows.map((row) => ({
      id: row.id,
      status: row.status,
      message: row.message,
      reviewNote: row.review_note,
      createdAt: row.created_at,
    }));
  });

export const adminListCheatReports = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((status: unknown) => (status === "verified" || status === "dismissed" || status === "all" ? status : "pending"))
  .handler(async ({ context, data: status }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "cheating_reports");
    const rows = await sql<{
      id: string;
      reporter_id: string;
      reporter_name: string;
      accused_user_id: string | null;
      accused_name: string | null;
      match_id: string | null;
      code: string | null;
      message: string;
      status: string;
      review_note: string | null;
      created_at: string;
    }>`
      select r.id, r.reporter_id, rp.display_name as reporter_name, r.accused_user_id, ap.display_name as accused_name,
             r.match_id, m.code, r.message, r.status, r.review_note,
             to_char(r.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at
      from cheat_reports r
      join profiles rp on rp.user_id = r.reporter_id
      left join profiles ap on ap.user_id = r.accused_user_id
      left join tdm_matches m on m.id = r.match_id
      where ${status}::text = 'all' or r.status = ${status}
      order by r.created_at desc
      limit 80
    `;
    return rows.map((row) => ({
      id: row.id,
      reporterId: row.reporter_id,
      reporterName: row.reporter_name,
      accusedUserId: row.accused_user_id,
      accusedName: row.accused_name,
      matchId: row.match_id,
      code: row.code,
      message: row.message,
      status: row.status,
      reviewNote: row.review_note,
      createdAt: row.created_at,
    }));
  });

export const adminCheatEvidence = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((id: unknown) => {
    if (typeof id !== "string" || id.length < 8) need("Report missing.");
    return id;
  })
  .handler(async ({ context, data: id }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "cheating_reports");
    const rows = await sql<{ evidence: string | null }>`select evidence from cheat_reports where id = ${id}`;
    return { image: rows[0]?.evidence ?? null };
  });

export const adminReviewCheat = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.id !== "string") need("Report missing.");
    if (input.decision !== "verify" && input.decision !== "dismiss") need("Choose verify or dismiss.");
    return {
      id: input.id,
      decision: input.decision,
      note: String(input.note ?? ""),
      accusedUserId: typeof input.accusedUserId === "string" ? input.accusedUserId.trim() : "",
    };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "cheating_reports");
    const rows = await sql<{ review_cheat_report: string }>`
      select review_cheat_report(${context.userId}, ${data.id}, ${data.decision}, ${data.note}, ${data.accusedUserId}) as review_cheat_report
    `;
    const code = rows[0]?.review_cheat_report ?? "missing";
    if (code === "note_required") need("Write a short review note.");
    if (code === "accused_required") need("Name the account the evidence is about.");
    if (code === "already") need("That report was already reviewed.");
    if (code !== "ok") need("Could not review that report.");
    return { ok: true as const };
  });



// BGMI Tournament section chat — keep only the latest 15 messages in the DB.
export const listTournamentChat = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async () => {
    const sql = await getSql();
    try {
      const rows = await sql<{
        id: string;
        user_id: string;
        display_name: string;
        body: string;
        created_at: string;
      }>`
        select id, user_id, display_name, body,
               to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at
        from tournament_chat
        order by created_at desc
        limit 15
      `;
      return rows
        .map((row) => ({
          id: row.id,
          userId: row.user_id,
          name: row.display_name,
          body: row.body,
          at: row.created_at,
        }))
        .reverse();
    } catch {
      // Table may not exist until migration 0010 is applied
      return [];
    }
  });

export const postTournamentChat = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const body = String(isRecord(input) ? input.body ?? "" : "").trim();
    if (body.length < 1 || body.length > 280) need("Message must be 1–280 characters.");
    return { body };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const who = await sql<{ display_name: string }>`
      select display_name from profiles where user_id = ${context.userId}
    `;
    const name = (who[0]?.display_name || "Player").slice(0, 40);
    const id = crypto.randomUUID();
    try {
      await sql`
        insert into tournament_chat (id, user_id, display_name, body)
        values (${id}, ${context.userId}, ${name}, ${data.body})
      `;
      // Auto-delete older than the latest 15
      await sql`
        delete from tournament_chat
        where id not in (
          select id from tournament_chat order by created_at desc limit 15
        )
      `;
    } catch {
      need("Tournament chat is not ready yet. Run database migrations (0010)." );
    }
    return { ok: true as const, id };
  });


// Per-match TDM chat (only the two players). Keep last 15 rows per match; purge on settle.
export const listMatchChat = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.matchId !== "string" || !input.matchId.trim()) need("Match missing.");
    return { matchId: String(input.matchId).trim() };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const seat = await sql<{ user_id: string }>`
      select user_id from tdm_players where match_id = ${data.matchId} and user_id = ${context.userId}
    `;
    const role = await sql<{ role: string }>`select role from profiles where user_id = ${context.userId}`;
    if (!seat[0] && role[0]?.role !== "admin") need("Only match players can view this chat.");
    try {
      const rows = await sql<{
        id: string;
        user_id: string;
        display_name: string;
        body: string;
        created_at: string;
      }>`
        select id, user_id, display_name, body,
               to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at
        from tdm_match_chat
        where match_id = ${data.matchId}
        order by created_at desc
        limit 15
      `;
      return rows
        .map((row) => ({
          id: row.id,
          userId: row.user_id,
          name: row.display_name,
          body: row.body,
          at: row.created_at,
        }))
        .reverse();
    } catch {
      return [];
    }
  });

export const postMatchChat = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.matchId !== "string") need("Match missing.");
    const body = String(input.body ?? "").trim();
    if (body.length < 1 || body.length > 280) need("Message must be 1–280 characters.");
    return { matchId: String(input.matchId).trim(), body };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const match = await sql<{ settled: boolean }>`
      select settled from tdm_matches where id = ${data.matchId}
    `;
    if (!match[0]) need("Match not found.");
    if (match[0].settled) need("Chat is closed. This match has ended.");
    const seat = await sql<{ user_id: string }>`
      select user_id from tdm_players where match_id = ${data.matchId} and user_id = ${context.userId}
    `;
    if (!seat[0]) need("Only match players can chat here.");
    const who = await sql<{ display_name: string }>`
      select display_name from profiles where user_id = ${context.userId}
    `;
    const name = (who[0]?.display_name || "Player").slice(0, 40);
    const id = crypto.randomUUID();
    try {
      await sql`
        insert into tdm_match_chat (id, match_id, user_id, display_name, body)
        values (${id}, ${data.matchId}, ${context.userId}, ${name}, ${data.body})
      `;
      await sql`
        delete from tdm_match_chat
        where match_id = ${data.matchId}
          and id not in (
            select id from tdm_match_chat where match_id = ${data.matchId}
            order by created_at desc limit 15
          )
      `;
    } catch {
      need("Match chat is not ready yet. Run database migrations (0010).");
    }
    return { ok: true as const, id };
  });

export const listAdminAudit = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const adminId =
      input && typeof input === "object" && "adminId" in input
        ? String((input as { adminId?: unknown }).adminId ?? "").trim().slice(0, 80)
        : "";
    return { adminId };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const me = await sql<{ is_owner: boolean; role: string; status: string }>`
      select coalesce(is_owner, false) as is_owner, role, status
      from profiles where user_id = ${context.userId}
    `;
    const who = me[0];
    if (!who || who.role !== "admin" || who.status !== "active") need("Admins only.");
    const target = data.adminId || context.userId;
    if (target !== context.userId && !who.is_owner) need("Only the owner can open another admin's history.");
    const rows = await sql<{
      id: string;
      action: string;
      target_id: string | null;
      detail: string;
      created_at: string;
    }>`
      select id, action, target_id, detail, created_at from (
        select id, action, target_id, detail,
          to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at
        from admin_audit
        where admin_id = ${target}
        union all
        select id, action, target_id,
          coalesce(details->>'reason', details->>'detail', target_type) as detail,
          to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at
        from admin_audit_logs
        where actor_id = ${target}
      ) events
      order by created_at desc
      limit 80
    `;
    return rows.map((row) => ({
      id: row.id,
      action: row.action,
      targetId: row.target_id,
      detail: row.detail || row.action,
      createdAt: row.created_at,
    }));
  });

/* ===== Tournament placement results (rank + proof) ===== */

export const adminSavePrizeSlots = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.tournamentId !== "string") need("Tournament missing.");
    if (!Array.isArray(input.slots)) need("Prize slots required.");
    const slots: { fromRank: number; toRank: number; amountCents: number }[] = [];
    for (const raw of input.slots) {
      if (!isRecord(raw)) continue;
      const fromRank = Math.round(Number(raw.fromRank));
      const toRank = Math.round(Number(raw.toRank));
      const amountRupees = Number(raw.amountRupees ?? raw.amount);
      if (!Number.isFinite(fromRank) || fromRank < 1) need("Invalid from rank.");
      if (!Number.isFinite(toRank) || toRank < fromRank) need("toRank must be >= fromRank.");
      if (!Number.isFinite(amountRupees) || amountRupees < 0) need("Invalid prize amount.");
      slots.push({ fromRank, toRank, amountCents: Math.round(amountRupees * 100) });
    }
    if (slots.length === 0) need("Add at least one prize slot.");
    return { tournamentId: input.tournamentId, slots };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "tournament");
    await ensureTournamentResultTables(sql);
    const t = await sql<{ id: string }>`select id from tournaments where id = ${data.tournamentId}`;
    if (!t[0]) need("Tournament not found.");
    await sql`delete from tournament_prize_slots where tournament_id = ${data.tournamentId}`;
    for (const slot of data.slots) {
      await sql`
        insert into tournament_prize_slots (tournament_id, from_rank, to_rank, amount_cents)
        values (${data.tournamentId}, ${slot.fromRank}, ${slot.toRank}, ${slot.amountCents})
      `;
    }
    await audit(sql, context.userId, "tournament_prize_slots", data.tournamentId, `${data.slots.length} slots`);
    return { ok: true as const };
  });

export const adminListResultSubmissions = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.tournamentId !== "string") need("Tournament missing.");
    return { tournamentId: input.tournamentId };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "tournament");
    await ensureTournamentResultTables(sql);
    const rows = await sql<{
      user_id: string;
      ign: string;
      bgmi_uid: string;
      claimed_rank: number;
      image_data: string | null;
      submitted_at: unknown;
      review_status: string;
      review_note: string;
    }>`
      select s.user_id, p.ign, p.bgmi_uid, s.claimed_rank, s.image_data, s.submitted_at,
             coalesce(s.review_status, 'pending') as review_status,
             coalesce(s.review_note, '') as review_note
      from tournament_result_submissions s
      join tournament_players p on p.tournament_id = s.tournament_id and p.user_id = s.user_id
      where s.tournament_id = ${data.tournamentId}
      order by s.claimed_rank asc, s.submitted_at asc
    `;
    const slots = await sql<{ from_rank: number; to_rank: number; amount_cents: number }>`
      select from_rank, to_rank, amount_cents from tournament_prize_slots
      where tournament_id = ${data.tournamentId}
      order by from_rank asc
    `;
    return {
      slots: slots.map((s) => ({
        fromRank: Number(s.from_rank),
        toRank: Number(s.to_rank),
        amountCents: Number(s.amount_cents),
      })),
      submissions: rows.map((r) => ({
        userId: r.user_id,
        ign: r.ign,
        uid: r.bgmi_uid,
        claimedRank: Number(r.claimed_rank),
        image: r.image_data,
        submittedAt: stamp(r.submitted_at),
        reviewStatus: r.review_status || "pending",
        reviewNote: r.review_note || "",
      })),
    };
  });


export const adminReviewTournamentResult = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.tournamentId !== "string" || typeof input.userId !== "string") {
      need("Pick a submission.");
    }
    const decision = String(input.decision ?? "");
    if (decision !== "approved" && decision !== "rejected") need("Choose approve or reject.");
    return {
      tournamentId: input.tournamentId,
      userId: input.userId,
      decision: decision as "approved" | "rejected",
      note: String(input.note ?? "").trim().slice(0, 300),
    };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "tournament");
    await ensureTournamentResultTables(sql);

    const rows = await sql<{ user_id: string; claimed_rank: number }>`
      select user_id, claimed_rank from tournament_result_submissions
      where tournament_id = ${data.tournamentId} and user_id = ${data.userId}
    `;
    if (!rows[0]) need("Submission not found.");

    const note =
      data.note ||
      (data.decision === "approved"
        ? `Rank #${rows[0].claimed_rank} verified`
        : `Fake/invalid proof for claimed rank #${rows[0].claimed_rank}`);

    await sql`
      update tournament_result_submissions
      set review_status = ${data.decision},
          reviewed_by = ${context.userId},
          reviewed_at = now(),
          review_note = ${note},
          image_data = case when ${data.decision} = 'rejected' then null else image_data end
      where tournament_id = ${data.tournamentId} and user_id = ${data.userId}
    `;

    if (data.decision === "rejected") {
      const wid = crypto.randomUUID();
      await sql`
        insert into player_warnings (id, user_id, match_id, reason, issued_by, active)
        values (
          ${wid},
          ${data.userId},
          null,
          ${`Tournament fake result: ${note}`},
          ${context.userId},
          true
        )
      `;
      const cnt = await sql<{ cnt: string }>`
        select count(*)::text as cnt from player_warnings where user_id = ${data.userId} and active = true
      `;
      const activeWarnings = Number(cnt[0]?.cnt ?? 0);
      const warnBody =
        activeWarnings >= 3
          ? `Your tournament result was rejected as fake/invalid (${activeWarnings}/3 warnings). TDM may be suspended. Contact @Auric_Admin.`
          : `Your tournament result was rejected as fake/invalid (${activeWarnings}/3 warnings). Do not submit false ranks.`;
      const nid = `tourn-reject-${data.tournamentId}-${data.userId}`;
      await sql`
        insert into notifications (id, user_id, title, body)
        values (${nid}, ${data.userId}, 'Tournament result rejected', ${warnBody})
        on conflict (id) do update set title = excluded.title, body = excluded.body, read = false
      `;
      try {
        const { pushToUser } = await import("@/lib/play/push.server");
        await pushToUser(sql, data.userId, "Tournament result rejected", warnBody, "/tournaments");
      } catch { /* optional */ }
    } else {
      const nid = `tourn-approve-${data.tournamentId}-${data.userId}`;
      await sql`
        insert into notifications (id, user_id, title, body)
        values (
          ${nid},
          ${data.userId},
          'Tournament result verified',
          ${`Owner verified your rank #${rows[0].claimed_rank}. Prize will be paid when the tournament is completed.`}
        )
        on conflict (id) do update set title = excluded.title, body = excluded.body, read = false
      `;
    }

    await audit(sql, context.userId, "tournament_result_review", data.tournamentId, `${data.userId}:${data.decision}`);
    return { ok: true as const, decision: data.decision };
  });

export const adminCompleteTournamentResults = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.tournamentId !== "string") need("Tournament missing.");
    return { tournamentId: input.tournamentId };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "tournament");
    await ensureTournamentResultTables(sql);

    const t = await sql<{ status: string }>`select status from tournaments where id = ${data.tournamentId}`;
    if (!t[0]) need("Tournament not found.");
    if (t[0].status === "completed") need("Already completed.");

    const slots = await sql<{ from_rank: number; to_rank: number; amount_cents: number }>`
      select from_rank, to_rank, amount_cents from tournament_prize_slots
      where tournament_id = ${data.tournamentId}
    `;
    const pending = await sql<{ n: number }>`
      select count(*)::int as n from tournament_result_submissions
      where tournament_id = ${data.tournamentId} and coalesce(review_status, 'pending') = 'pending'
    `;
    if ((pending[0]?.n ?? 0) > 0) {
      need("Review every screenshot first. Approve or reject each player, then confirm.");
    }

    const subs = await sql<{ user_id: string; claimed_rank: number }>`
      select user_id, claimed_rank from tournament_result_submissions
      where tournament_id = ${data.tournamentId}
        and coalesce(review_status, 'pending') = 'approved'
      order by claimed_rank asc
    `;

    let paid = 0;
    for (const sub of subs) {
      const rank = Number(sub.claimed_rank);
      const slot = slots.find((s) => rank >= Number(s.from_rank) && rank <= Number(s.to_rank));
      if (!slot || Number(slot.amount_cents) <= 0) continue;
      // skip if already awarded
      const existing = await sql<{ n: number }>`
        select count(*)::int as n from tournament_awards
        where tournament_id = ${data.tournamentId} and user_id = ${sub.user_id}
      `;
      if ((existing[0]?.n ?? 0) > 0) continue;
      const id = crypto.randomUUID();
      const rows = await sql<{ award_tournament: string }>`
        select award_tournament(
          ${id}, ${context.userId}, ${data.tournamentId}, ${sub.user_id},
          ${Number(slot.amount_cents)}, ${`Rank #${rank}`}
        ) as award_tournament
      `;
      const code = rows[0]?.award_tournament ?? "";
      if (code.startsWith("AUR-")) paid += 1;
    }

    // Delete all screenshots from DB
    await sql`
      update tournament_result_submissions
      set image_data = null
      where tournament_id = ${data.tournamentId}
    `;

    await sql`
      update tournaments
      set status = 'completed', updated_at = now()
      where id = ${data.tournamentId}
    `;
    await audit(sql, context.userId, "tournament_complete_results", data.tournamentId, `paid=${paid}`);
    return { ok: true as const, paid };
  });

export const submitTournamentResult = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.tournamentId !== "string") need("Tournament missing.");
    const rank = Math.round(Number(input.rank ?? input.claimedRank));
    if (!Number.isFinite(rank) || rank < 1 || rank > 256) need("Enter your finishing number (1–256).");
    const image = cleanShot(input.image);
    return { tournamentId: input.tournamentId, rank, image };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await assertActive(sql, context.userId);
    await ensureTournamentResultTables(sql);

    const t = await sql<{
      status: string;
      result_upload_opens_at: unknown;
    }>`
      select status, result_upload_opens_at from tournaments where id = ${data.tournamentId}
    `;
    if (!t[0]) need("Tournament not found.");
    if (t[0].status !== "live") need("Results can only be uploaded while the tournament is live.");
    const opensAt = t[0].result_upload_opens_at
      ? new Date(String(t[0].result_upload_opens_at)).getTime()
      : 0;
    if (!opensAt || Date.now() < opensAt) {
      need("Proof upload opens 10 minutes after the match goes live. Please wait.");
    }

    const seat = await sql<{ user_id: string }>`
      select user_id from tournament_players
      where tournament_id = ${data.tournamentId} and user_id = ${context.userId}
    `;
    if (!seat[0]) need("You are not registered in this tournament.");

    const already = await sql<{ n: number }>`
      select count(*)::int as n from tournament_result_submissions
      where tournament_id = ${data.tournamentId} and user_id = ${context.userId}
    `;
    if ((already[0]?.n ?? 0) > 0) need("You already submitted your result.");

    const id = crypto.randomUUID();
    await sql`
      insert into tournament_result_submissions (id, tournament_id, user_id, claimed_rank, image_data)
      values (${id}, ${data.tournamentId}, ${context.userId}, ${data.rank}, ${data.image})
    `;
    return { ok: true as const };
  });


/* ===== Tournament teams (Duo / Squad invites) ===== */

function teamSizeForFormat(format: string): number {
  const f = format.toLowerCase();
  if (f.includes("solo") || f.includes("1v1") || f.includes("1 v 1")) return 1;
  if (f.includes("duo") || f.includes("2v2") || f.includes("2 v 2")) return 2;
  if (f.includes("squad") || f.includes("4v4") || f.includes("4 v 4")) return 4;
  if (f.includes("trio")) return 3;
  return 4;
}

/** Minimum players required in a team for this format (Squad = 2, Duo = 2, Solo = 1). */
function minTeamSizeForFormat(format: string): number {
  const f = format.toLowerCase();
  if (f.includes("solo") || f.includes("1v1") || f.includes("1 v 1")) return 1;
  if (f.includes("duo") || f.includes("2v2") || f.includes("2 v 2")) return 2;
  if (f.includes("squad") || f.includes("4v4") || f.includes("4 v 4")) return 2; // 2 required, +2 optional
  if (f.includes("trio")) return 2;
  return 2;
}

async function ensureTournamentTeamTables(sql: Sql) {
  await sql`alter table tournament_players add column if not exists team_id text`;
  await sql`alter table tournament_players add column if not exists is_captain boolean not null default false`;
  await sql`alter table tournament_players add column if not exists team_name text`;
  await sql`
    create table if not exists tournament_team_invites (
      id text primary key,
      tournament_id text not null references tournaments (id) on delete cascade,
      from_user_id text not null references profiles (user_id),
      to_user_id text not null references profiles (user_id),
      team_id text not null,
      status text not null default 'pending',
      created_at timestamptz not null default now(),
      unique (tournament_id, to_user_id)
    )
  `;
  await sql`
    create table if not exists tournament_teams (
      id text primary key,
      tournament_id text not null references tournaments (id) on delete cascade,
      name text not null default '',
      captain_user_id text not null references profiles (user_id),
      created_at timestamptz not null default now(),
      unique (tournament_id, captain_user_id)
    )
  `;
}

export const inviteTournamentTeammate = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.tournamentId !== "string") need("Tournament missing.");
    const uid = String(input.bgmiUid ?? input.uid ?? "").trim();
    if (uid.length < 5 || uid.length > 20) need("Enter a valid BGMI UID.");
    return { tournamentId: input.tournamentId, bgmiUid: uid };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await assertActive(sql, context.userId);
    await ensureTournamentTeamTables(sql);

    const cup = await sql<{ id: string; status: string; format: string; title: string }>`
      select id, status, format, title from tournaments where id = ${data.tournamentId}
    `;
    if (!cup[0]) need("Tournament not found.");
    if (cup[0].status !== "open") need("Invites only while registration is open.");
    const maxTeam = teamSizeForFormat(cup[0].format);
    if (maxTeam <= 1) need("This is a Solo tournament — no teammates.");

    const me = await sql<{ team_id: string | null; is_captain: boolean; ign: string }>`
      select team_id, is_captain, ign from tournament_players
      where tournament_id = ${data.tournamentId} and user_id = ${context.userId}
    `;
    if (!me[0]) need("Register in this tournament first.");

    const target = await sql<{ user_id: string; ign: string }>`
      select user_id, ign from bgmi_profiles where bgmi_uid = ${data.bgmiUid} limit 1
    `;
    if (!target[0]) need("No Auric account found with that BGMI UID.");
    if (target[0].user_id === context.userId) need("You cannot invite yourself.");

    // Already registered in this cup?
    const already = await sql<{ user_id: string; team_id: string | null }>`
      select user_id, team_id from tournament_players
      where tournament_id = ${data.tournamentId} and user_id = ${target[0].user_id}
    `;
    if (already[0]) need("That player is already registered in this tournament.");

    let teamId = me[0].team_id;
    if (!teamId) {
      teamId = crypto.randomUUID();
      await sql`
        update tournament_players
        set team_id = ${teamId}, is_captain = true
        where tournament_id = ${data.tournamentId} and user_id = ${context.userId}
      `;
    }

    const members = await sql<{ n: number }>`
      select count(*)::int as n from tournament_players
      where tournament_id = ${data.tournamentId} and team_id = ${teamId}
    `;
    const pending = await sql<{ n: number }>`
      select count(*)::int as n from tournament_team_invites
      where tournament_id = ${data.tournamentId} and team_id = ${teamId} and status = 'pending'
    `;
    if ((members[0]?.n ?? 0) + (pending[0]?.n ?? 0) >= maxTeam) {
      need(`Team is full for this format (max ${maxTeam}).`);
    }

    const id = crypto.randomUUID();
    try {
      await sql`
        insert into tournament_team_invites (id, tournament_id, from_user_id, to_user_id, team_id, status)
        values (${id}, ${data.tournamentId}, ${context.userId}, ${target[0].user_id}, ${teamId}, 'pending')
      `;
    } catch {
      need("Invite already pending for this player.");
    }

    const nid = `tourn-invite-${data.tournamentId}-${target[0].user_id}`;
    await sql`
      insert into notifications (id, user_id, title, body)
      values (
        ${nid},
        ${target[0].user_id},
        'Tournament team invite',
        ${`${me[0].ign} invited you to team up in "${cup[0].title}". Open the tournament to accept and register.`}
      )
      on conflict (id) do update set title = excluded.title, body = excluded.body, read = false
    `;
    try {
      const { pushToUser } = await import("@/lib/play/push.server");
      await pushToUser(
        sql,
        target[0].user_id,
        "Tournament team invite",
        `${me[0].ign} invited you to "${cup[0].title}"`,
        `/tournaments/${data.tournamentId}`,
      );
    } catch { /* optional */ }

    return { ok: true as const, inviteId: id, toIgn: target[0].ign };
  });

export const respondTournamentInvite = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.inviteId !== "string") need("Invite missing.");
    const action = String(input.action ?? "");
    if (action !== "accept" && action !== "decline") need("Choose accept or decline.");
    return { inviteId: input.inviteId, action: action as "accept" | "decline" };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await assertActive(sql, context.userId);
    await ensureTournamentTeamTables(sql);

    const inv = await sql<{
      id: string;
      tournament_id: string;
      from_user_id: string;
      to_user_id: string;
      team_id: string;
      status: string;
    }>`
      select id, tournament_id, from_user_id, to_user_id, team_id, status
      from tournament_team_invites where id = ${data.inviteId}
    `;
    if (!inv[0] || inv[0].to_user_id !== context.userId) need("Invite not found.");
    if (inv[0].status !== "pending") need("Invite is no longer pending.");

    if (data.action === "decline") {
      await sql`update tournament_team_invites set status = 'declined' where id = ${data.inviteId}`;
      return { ok: true as const, action: "decline" as const };
    }

    const tournamentId = inv[0].tournament_id;
    const teamId = inv[0].team_id;
    const fromUserId = inv[0].from_user_id;

    const cup = await sql<{ status: string; format: string; title: string; entry_fee: number; max_players: number }>`
      select status, format, title, entry_fee, max_players from tournaments where id = ${tournamentId}
    `;
    if (!cup[0]) need("Tournament not found.");
    if (cup[0].status !== "open") need("Registration is closed.");

    const maxTeam = teamSizeForFormat(cup[0].format);
    const members = await sql<{ n: number }>`
      select count(*)::int as n from tournament_players
      where tournament_id = ${tournamentId} and team_id = ${teamId}
    `;
    if ((members[0]?.n ?? 0) >= maxTeam) need("This team is already full.");

    // Captain team name (if any)
    const captain = await sql<{ ign: string; team_name: string | null }>`
      select ign, team_name from tournament_players
      where tournament_id = ${tournamentId} and user_id = ${fromUserId}
    `;
    const teamName = captain[0]?.team_name || "";
    const captainIgn = captain[0]?.ign || "Player";

    const bgmi = await sql<{ ign: string; bgmi_uid: string }>`
      select ign, bgmi_uid from bgmi_profiles where user_id = ${context.userId}
    `;
    if (!bgmi[0]) need("Save your BGMI UID and name first.");

    // Already registered?
    const seat = await sql<{ user_id: string; team_id: string | null }>`
      select user_id, team_id from tournament_players
      where tournament_id = ${tournamentId} and user_id = ${context.userId}
    `;

    if (!seat[0]) {
      // Register + charge entry fee + join team in one step
      const fee = Number(cup[0].entry_fee);
      const joinedCount = await sql<{ n: number }>`
        select count(*)::int as n from tournament_players where tournament_id = ${tournamentId}
      `;
      if ((joinedCount[0]?.n ?? 0) >= Number(cup[0].max_players)) need("Tournament is full.");

      if (fee > 0) {
        const wallet = await sql<{ available_cents: number }>`
          select available_cents from wallets where user_id = ${context.userId}
        `;
        if ((wallet[0]?.available_cents ?? 0) < fee) need("Not enough balance for the entry fee.");
        await sql`
          update wallets set available_cents = available_cents - ${fee}
          where user_id = ${context.userId} and available_cents >= ${fee}
        `;
        const ledgerId = `${tournamentId}:${context.userId}:t-entry`;
        await sql`
          insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note, public_id, source)
          values (
            ${ledgerId}, ${context.userId}, 'debit', ${fee}, 'tournament_entry', ${tournamentId},
            'Tournament entry (team invite)', auric_txn('AUR-T-'), 'tournament'
          )
          on conflict (id) do nothing
        `;
      }

      await sql`
        insert into tournament_players (tournament_id, user_id, ign, bgmi_uid, entry_fee_paid, team_id, is_captain, team_name)
        values (
          ${tournamentId}, ${context.userId}, ${bgmi[0].ign}, ${bgmi[0].bgmi_uid}, ${fee},
          ${teamId}, false, ${teamName}
        )
        on conflict (tournament_id, user_id) do update
          set team_id = ${teamId}, is_captain = false, team_name = ${teamName}
      `;
    } else {
      // Already registered — just attach to the inviting team
      await sql`
        update tournament_players
        set team_id = ${teamId}, is_captain = false, team_name = ${teamName}
        where tournament_id = ${tournamentId} and user_id = ${context.userId}
      `;
    }

    await sql`update tournament_team_invites set status = 'accepted' where id = ${data.inviteId}`;

    // Notify the inviter
    const nid = `tourn-invite-ok-${tournamentId}-${context.userId}`;
    await sql`
      insert into notifications (id, user_id, title, body)
      values (
        ${nid},
        ${fromUserId},
        'Teammate joined your squad',
        ${`${bgmi[0].ign} accepted your invite and joined your team in "${cup[0].title}".`}
      )
      on conflict (id) do update set title = excluded.title, body = excluded.body, read = false
    `;
    try {
      const { pushToUser } = await import("@/lib/play/push.server");
      await pushToUser(
        sql,
        fromUserId,
        "Teammate joined",
        `${bgmi[0].ign} accepted your invite`,
        `/tournaments/${tournamentId}`,
      );
    } catch { /* optional */ }

    return {
      ok: true as const,
      action: "accept" as const,
      tournamentId,
      teamId,
      registered: true as const,
      message: `Joined ${captainIgn}'s team. Entry fee paid if required.`,
    };
  });

export const listMyTournamentInvites = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.tournamentId !== "string") need("Tournament missing.");
    return { tournamentId: input.tournamentId };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await ensureTournamentTeamTables(sql);
    const rows = await sql<{
      id: string;
      from_user_id: string;
      team_id: string;
      status: string;
      ign: string;
    }>`
      select i.id, i.from_user_id, i.team_id, i.status, coalesce(p.ign, 'Player') as ign
      from tournament_team_invites i
      left join tournament_players p on p.tournament_id = i.tournament_id and p.user_id = i.from_user_id
      where i.tournament_id = ${data.tournamentId} and i.to_user_id = ${context.userId} and i.status = 'pending'
    `;
    return rows.map((r) => ({
      id: r.id,
      fromUserId: r.from_user_id,
      fromIgn: r.ign,
      teamId: r.team_id,
      status: r.status,
    }));
  });


export const setTournamentTeamName = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input) || typeof input.tournamentId !== "string") need("Tournament missing.");
    const name = String(input.teamName ?? input.name ?? "").trim().slice(0, 40);
    return { tournamentId: input.tournamentId, teamName: name };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await assertActive(sql, context.userId);
    await ensureTournamentTeamTables(sql);

    const cup = await sql<{ status: string; format: string }>`
      select status, format from tournaments where id = ${data.tournamentId}
    `;
    if (!cup[0]) need("Tournament not found.");
    if (cup[0].status !== "open" && cup[0].status !== "live") need("Team name can only be set while open or live.");
    if (teamSizeForFormat(cup[0].format) <= 1) need("Solo has no team name.");

    const me = await sql<{ team_id: string | null; is_captain: boolean }>`
      select team_id, coalesce(is_captain, false) as is_captain
      from tournament_players
      where tournament_id = ${data.tournamentId} and user_id = ${context.userId}
    `;
    if (!me[0]) need("Register first.");

    let teamId = me[0].team_id;
    if (!teamId) {
      teamId = crypto.randomUUID();
      await sql`
        update tournament_players
        set team_id = ${teamId}, is_captain = true
        where tournament_id = ${data.tournamentId} and user_id = ${context.userId}
      `;
    }

    // Only captain (or first member) sets name — allow any member to set for simplicity
    await sql`
      insert into tournament_teams (id, tournament_id, name, captain_user_id)
      values (${teamId}, ${data.tournamentId}, ${data.teamName}, ${context.userId})
      on conflict (tournament_id, captain_user_id) do update set name = excluded.name
    `;
    // Also store on all current team members for easy read
    await sql`
      update tournament_players
      set team_name = ${data.teamName}, team_id = ${teamId}
      where tournament_id = ${data.tournamentId} and (team_id = ${teamId} or user_id = ${context.userId})
    `;
    return { ok: true as const, teamName: data.teamName, teamId };
  });


/* ===== Daily / Monthly TDM match rewards ===== */

/**
 * A verified completed TDM is a settled match whose status is COMPLETED,
 * with a declared winner and both players seated.
 * tdm_settle_winner is the only writer of status COMPLETED.
 * Refunds and lobby timeouts set status CANCELLED (settled = true) and must not count.
 * count(distinct m.id) keeps a replayed settlement from counting twice.
 * Classic tournament rows are not in tdm_matches, so they are untouched.
 */
async function countCompletedTdm(sql: Sql, userId: string, window: "day" | "month" | "all") {
  const rows =
    window === "day"
      ? await sql<{ n: number }>`
          select count(distinct m.id)::int as n
          from tdm_players p
          join tdm_matches m on m.id = p.match_id
          where p.user_id = ${userId}
            and m.settled = true
            and m.status = 'COMPLETED'
            and m.winner_user_id is not null
            and (select count(*) from tdm_players tp where tp.match_id = m.id) >= 2
            and m.updated_at >= date_trunc('day', now())
        `
      : window === "month"
        ? await sql<{ n: number }>`
            select count(distinct m.id)::int as n
            from tdm_players p
            join tdm_matches m on m.id = p.match_id
            where p.user_id = ${userId}
              and m.settled = true
              and m.status = 'COMPLETED'
              and m.winner_user_id is not null
              and (select count(*) from tdm_players tp where tp.match_id = m.id) >= 2
              and m.updated_at >= date_trunc('month', now())
          `
        : await sql<{ n: number }>`
            select count(distinct m.id)::int as n
            from tdm_players p
            join tdm_matches m on m.id = p.match_id
            where p.user_id = ${userId}
              and m.settled = true
              and m.status = 'COMPLETED'
              and m.winner_user_id is not null
              and (select count(*) from tdm_players tp where tp.match_id = m.id) >= 2
          `;
  return Number(rows[0]?.n ?? 0);
}

export const getRewardProgress = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const dailyCompleted = await countCompletedTdm(sql, context.userId, "day");
    const monthlyCompleted = await countCompletedTdm(sql, context.userId, "month");
    // Claims table (create if needed)
    await sql`
      create table if not exists reward_claims (
        id text primary key,
        user_id text not null references profiles (user_id),
        kind text not null,
        period_key text not null,
        amount_cents int not null default 0,
        created_at timestamptz not null default now(),
        unique (user_id, kind, period_key)
      )
    `;
    const dayKey = new Date().toISOString().slice(0, 10);
    const monthKey = new Date().toISOString().slice(0, 7);
    const claims = await sql<{ kind: string; amount_cents: number }>`
      select kind, amount_cents from reward_claims
      where user_id = ${context.userId}
        and ((kind like 'daily_%' and period_key = ${dayKey}) or (kind like 'monthly%' and period_key = ${monthKey}))
    `;
    const claimed = Object.fromEntries(claims.map((c) => [c.kind, Number(c.amount_cents)]));
    return {
      dailyCompleted,
      monthlyCompleted,
      claimedDaily3: Boolean(claimed["daily_milestone_3"]),
      claimedDaily15: Boolean(claimed["daily_milestone_15"]),
      claimedDaily25: Boolean(claimed["daily_milestone_25"]),
      claimedDailyRandom: Boolean(claimed["daily_random"]),
      claimedMonthly: Boolean(claimed["monthly"]),
      claimedAmounts: claimed,
    };
  });

export const claimDailyReward = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input)) need("Invalid claim.");
    const kind = String(input.kind ?? "");
    if (!["milestone_3", "milestone_15", "milestone_25", "random"].includes(kind)) {
      need("Unknown reward kind.");
    }
    return { kind: kind as "milestone_3" | "milestone_15" | "milestone_25" | "random" };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await assertActive(sql, context.userId);
    await sql`
      create table if not exists reward_claims (
        id text primary key,
        user_id text not null references profiles (user_id),
        kind text not null,
        period_key text not null,
        amount_cents int not null default 0,
        created_at timestamptz not null default now(),
        unique (user_id, kind, period_key)
      )
    `;
    const dayKey = new Date().toISOString().slice(0, 10);
    const completed = await countCompletedTdm(sql, context.userId, "day");
    let amount = 0;
    let claimKind = "";
    if (data.kind === "milestone_3") {
      if (completed < 3) need("Complete 3 Live TDM matches today first.");
      amount = 1000;
      claimKind = "daily_milestone_3";
    } else if (data.kind === "milestone_15") {
      if (completed < 15) need("Complete 15 Live TDM matches today first.");
      amount = 3000;
      claimKind = "daily_milestone_15";
    } else if (data.kind === "milestone_25") {
      if (completed < 25) need("Complete 25 Live TDM matches today first.");
      amount = 5000;
      claimKind = "daily_milestone_25";
    } else {
      if (completed < 1) need("Complete at least 1 Live TDM match today first.");
      // random ₹5–₹25
      amount = (5 + Math.floor(Math.random() * 21)) * 100;
      claimKind = "daily_random";
    }
    const id = crypto.randomUUID();
    try {
      await sql`
        insert into reward_claims (id, user_id, kind, period_key, amount_cents)
        values (${id}, ${context.userId}, ${claimKind}, ${dayKey}, ${amount})
      `;
    } catch {
      need("Already claimed this reward today.");
    }
    await sql`
      update wallets set available_cents = available_cents + ${amount}
      where user_id = ${context.userId}
    `;
    const ledgerId = `reward:${claimKind}:${dayKey}:${context.userId}`;
    await sql`
      insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note, public_id, source)
      values (
        ${ledgerId}, ${context.userId}, 'credit', ${amount}, 'reward', ${id},
        ${`Daily reward ${claimKind}`}, auric_txn('AUR-R-'), 'reward'
      )
      on conflict (id) do nothing
    `;
    return { ok: true as const, amountCents: amount };
  });

export const claimMonthlyReward = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await assertActive(sql, context.userId);
    await sql`
      create table if not exists reward_claims (
        id text primary key,
        user_id text not null references profiles (user_id),
        kind text not null,
        period_key text not null,
        amount_cents int not null default 0,
        created_at timestamptz not null default now(),
        unique (user_id, kind, period_key)
      )
    `;
    const monthKey = new Date().toISOString().slice(0, 7);
    const completed = await countCompletedTdm(sql, context.userId, "month");
    if (completed < 300) need("Need at least 300 verified Live TDM matches this month.");
    let amount = 0;
    if (completed >= 1000) amount = 50000;
    else if (completed >= 700) amount = 30000;
    else if (completed >= 500) amount = (200 + Math.floor(Math.random() * 101)) * 100;
    else amount = (100 + Math.floor(Math.random() * 51)) * 100;

    const id = crypto.randomUUID();
    try {
      await sql`
        insert into reward_claims (id, user_id, kind, period_key, amount_cents)
        values (${id}, ${context.userId}, 'monthly', ${monthKey}, ${amount})
      `;
    } catch {
      need("Monthly reward already claimed this month.");
    }
    await sql`
      update wallets set available_cents = available_cents + ${amount}
      where user_id = ${context.userId}
    `;
    const ledgerId = `reward:monthly:${monthKey}:${context.userId}`;
    await sql`
      insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note, public_id, source)
      values (
        ${ledgerId}, ${context.userId}, 'credit', ${amount}, 'reward', ${id},
        'Monthly challenge reward', auric_txn('AUR-R-'), 'reward'
      )
      on conflict (id) do nothing
    `;
    return { ok: true as const, amountCents: amount };
  });


/* ===== Referral (₹25 each after 5 settled TDMs) + Daily streak ===== */

const REFERRAL_EACH_CENTS = 1000; // ₹10 each = ₹20 total
const REFERRAL_TDM_NEED = 2;

async function ensureReferralTables(sql: Sql) {
  await sql`alter table profiles add column if not exists referral_code text`;
  await sql`alter table profiles add column if not exists referred_by text`;
  await sql`
    create table if not exists referral_rewards (
      id text primary key,
      referrer_id text not null,
      referred_id text not null,
      amount_each_cents int not null default 2500,
      paid_at timestamptz,
      created_at timestamptz not null default now(),
      unique (referred_id)
    )
  `;
  await sql`
    create table if not exists daily_streaks (
      user_id text primary key,
      current_streak int not null default 0,
      last_claim_date date,
      updated_at timestamptz not null default now()
    )
  `;
  await sql`
    create table if not exists daily_streak_claims (
      id text primary key,
      user_id text not null,
      claim_date date not null,
      day_number int not null,
      amount_cents int not null,
      created_at timestamptz not null default now(),
      unique (user_id, claim_date)
    )
  `;
}

function makeReferralCode(userId: string) {
  const base = userId.replace(/[^a-zA-Z0-9]/g, "").slice(-6).toUpperCase() || "AURIC";
  const rand = Math.random().toString(36).slice(2, 5).toUpperCase();
  return `AUR${base}${rand}`.slice(0, 12);
}

async function ensureUserReferralCode(sql: Sql, userId: string) {
  await ensureReferralTables(sql);
  const row = await sql<{ referral_code: string | null }>`
    select referral_code from profiles where user_id = ${userId}
  `;
  if (row[0]?.referral_code) return row[0].referral_code;
  for (let i = 0; i < 5; i++) {
    const code = makeReferralCode(userId);
    try {
      await sql`update profiles set referral_code = ${code} where user_id = ${userId} and referral_code is null`;
      const check = await sql<{ referral_code: string | null }>`select referral_code from profiles where user_id = ${userId}`;
      if (check[0]?.referral_code) return check[0].referral_code;
    } catch { /* collision */ }
  }
  const fallback = `AUR${Date.now().toString(36).toUpperCase()}`.slice(0, 12);
  await sql`update profiles set referral_code = ${fallback} where user_id = ${userId}`;
  return fallback;
}

async function creditWalletBonus(
  sql: Sql,
  userId: string,
  amountCents: number,
  refId: string,
  note: string,
) {
  await sql`
    update wallets set available_cents = available_cents + ${amountCents},
      earned_cents = earned_cents + ${amountCents},
      wager_remaining_cents = coalesce(wager_remaining_cents, 0) + (${amountCents} * 3)
    where user_id = ${userId}
  `;
  await sql`
    insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note, public_id, source)
    values (
      ${refId}, ${userId}, 'bonus', ${amountCents}, 'referral', ${refId},
      ${note}, auric_txn('AUR-R-'), 'referral'
    )
    on conflict (id) do nothing
  `;
  try {
    await sql`
      insert into bonuses (id, user_id, amount_cents, reason, awarded_by)
      values (${refId}, ${userId}, ${amountCents}, ${note}, 'system')
      on conflict do nothing
    `;
  } catch { /* bonuses schema may differ */ }
}

/** After a TDM settles, check if referred user hit 5 completed matches → pay both ₹25. */
export async function maybePayReferralReward(sql: Sql, userId: string) {
  try {
    await ensureReferralTables(sql);
    const prof = await sql<{ referred_by: string | null }>`
      select referred_by from profiles where user_id = ${userId}
    `;
    const referrerId = prof[0]?.referred_by;
    if (!referrerId) return;

    const existing = await sql<{ paid_at: string | null }>`
      select paid_at from referral_rewards where referred_id = ${userId}
    `;
    if (existing[0]?.paid_at) return; // already paid

    const completed = await countCompletedTdm(sql, userId, "all");
    if (completed < REFERRAL_TDM_NEED) return;

    // Ensure reward row
    const rid = `ref-${userId}`;
    await sql`
      insert into referral_rewards (id, referrer_id, referred_id, amount_each_cents)
      values (${rid}, ${referrerId}, ${userId}, ${REFERRAL_EACH_CENTS})
      on conflict (referred_id) do nothing
    `;
    const lock = await sql<{ id: string; paid_at: string | null }>`
      select id, paid_at from referral_rewards where referred_id = ${userId} for update
    `;
    if (!lock[0] || lock[0].paid_at) return;

    await creditWalletBonus(sql, referrerId, REFERRAL_EACH_CENTS, `${rid}-a`, "Referral reward (friend completed 2 TDM)");
    await creditWalletBonus(sql, userId, REFERRAL_EACH_CENTS, `${rid}-b`, "Referral welcome (2 TDM completed)");
    await sql`update referral_rewards set paid_at = now() where id = ${lock[0].id}`;

    for (const uid of [referrerId, userId]) {
      const nid = `ref-paid-${rid}-${uid}`;
      await sql`
        insert into notifications (id, user_id, title, body)
        values (
          ${nid}, ${uid},
          'Referral reward ₹10',
          'Referral bonus credited — referred player completed 2 TDM matches.'
        )
        on conflict (id) do nothing
      `;
    }
  } catch {
    /* non-fatal */
  }
}

/** Credit referral bonuses for players who just crossed the completed-TDM threshold. Idempotent. */
async function payPendingReferralRewards(sql: Sql) {
  try {
    await ensureReferralTables(sql);
    const rows = await sql<{ user_id: string }>`
      select p.user_id
      from profiles p
      where p.referred_by is not null
        and not exists (
          select 1 from referral_rewards r
          where r.referred_id = p.user_id and r.paid_at is not null
        )
      limit 40
    `;
    for (const row of rows) await maybePayReferralReward(sql, row.user_id);
  } catch {
    /* non-fatal */
  }
}

export const getReferral = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const code = await ensureUserReferralCode(sql, context.userId);
    await payPendingReferralRewards(sql);
    const stats = await sql<{ invited: number; paid: number }>`
      select
        (select count(*)::int from profiles where referred_by = ${context.userId}) as invited,
        (select count(*)::int from referral_rewards where referrer_id = ${context.userId} and paid_at is not null) as paid
    `;
    const mine = await sql<{ referred_by: string | null; paid: boolean }>`
      select p.referred_by,
        exists(select 1 from referral_rewards r where r.referred_id = p.user_id and r.paid_at is not null) as paid
      from profiles p where p.user_id = ${context.userId}
    `;
    const myTdmCompleted = await countCompletedTdm(sql, context.userId, "all");
    return {
      code,
      invited: Number(stats[0]?.invited ?? 0),
      paidRewards: Number(stats[0]?.paid ?? 0),
      referredBy: mine[0]?.referred_by ?? null,
      myRewardPaid: Boolean(mine[0]?.paid),
      myTdmCompleted,
      needTdm: REFERRAL_TDM_NEED,
      amountEachRupees: REFERRAL_EACH_CENTS / 100,
    };
  });

async function ensurePlayerProfile(sql: Sql, userId: string) {
  const existing = await sql<{ user_id: string }>`select user_id from profiles where user_id = ${userId}`;
  if (existing[0]) return;
  const person = await sql<{ name: string }>`select "name" as name from "user" where "id" = ${userId}`;
  if (!person[0]) need("Account not found.");
  const settings = await sql<{ registration_open: boolean }>`
    select registration_open from platform_settings where id = 1
  `;
  const existingCount = await sql<{ n: number }>`select count(*)::int as n from profiles`;
  if (settings[0] && settings[0].registration_open === false && Number(existingCount[0]?.n ?? 0) > 0) {
    need("Registration is closed.");
  }
  await sql`
    insert into profiles (user_id, display_name, role)
    values (${userId}, ${person[0].name || "Member"}, 'user')
    on conflict (user_id) do nothing
  `;
  await sql`insert into wallets (user_id) values (${userId}) on conflict (user_id) do nothing`;
  await sql`
    update profiles set role = 'admin', is_owner = true
    where user_id = ${userId}
      and not exists (select 1 from profiles where role = 'admin' and user_id <> ${userId})
  `;
}

export const applyReferralCode = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input)) need("Invalid code.");
    const code = String(input.code ?? "").trim().toUpperCase();
    if (code.length < 4 || code.length > 16) need("Enter a valid referral code.");
    return { code };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await ensureReferralTables(sql);
    await ensurePlayerProfile(sql, context.userId);
    await ensureUserReferralCode(sql, context.userId);

    const me = await sql<{ referred_by: string | null }>`
      select referred_by from profiles where user_id = ${context.userId}
    `;
    if (!me[0]) need("Profile missing.");
    if (me[0].referred_by) need("Referral code already applied.");

    const owner = await sql<{ user_id: string }>`
      select user_id from profiles where upper(referral_code) = ${data.code} limit 1
    `;
    if (!owner[0]) need("Referral code not found.");
    if (owner[0].user_id === context.userId) need("You cannot use your own code.");

    const updated = await sql<{ user_id: string }>`
      update profiles set referred_by = ${owner[0].user_id}
      where user_id = ${context.userId} and referred_by is null
      returning user_id
    `;
    if (!updated[0]) need("Referral code already applied.");
    await sql`
      insert into referral_rewards (id, referrer_id, referred_id, amount_each_cents)
      values (${`ref-${context.userId}`}, ${owner[0].user_id}, ${context.userId}, ${REFERRAL_EACH_CENTS})
      on conflict (referred_id) do nothing
    `;
    await maybePayReferralReward(sql, context.userId);
    return { ok: true as const };
  });

export const getDailyStreak = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await ensureReferralTables(sql);
    const row = await sql<{ current_streak: number; last_claim_date: string | null }>`
      select current_streak, last_claim_date::text from daily_streaks where user_id = ${context.userId}
    `;
    const today = await sql<{ d: string }>`select current_date::text as d`;
    const todayStr = today[0]?.d ?? "";
    const last = row[0]?.last_claim_date ?? null;
    const claimedToday = last === todayStr;
    const streak = Number(row[0]?.current_streak ?? 0);
    return {
      streak: claimedToday ? streak : streak, // show current
      claimedToday,
      nextDayNumber: claimedToday ? Math.min(streak, 7) : (last && isYesterday(last, todayStr) ? Math.min(streak + 1, 7) : 1),
      day7BonusRupees: 50,
      dailyRange: "₹1–₹20 random",
    };
  });

function isYesterday(last: string, today: string) {
  try {
    const a = new Date(last + "T12:00:00Z").getTime();
    const b = new Date(today + "T12:00:00Z").getTime();
    return Math.round((b - a) / 86400000) === 1;
  } catch {
    return false;
  }
}

export const claimDailyStreak = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await assertActive(sql, context.userId);
    await ensureReferralTables(sql);

    const today = await sql<{ d: string }>`select current_date::text as d`;
    const todayStr = today[0]?.d ?? "";
    const row = await sql<{ current_streak: number; last_claim_date: string | null }>`
      select current_streak, last_claim_date::text from daily_streaks where user_id = ${context.userId}
    `;
    if (row[0]?.last_claim_date === todayStr) need("Already claimed today. Come back tomorrow.");

    const last = row[0]?.last_claim_date ?? null;
    let dayNum = 1;
    if (last && isYesterday(last, todayStr)) {
      dayNum = Math.min((row[0]?.current_streak ?? 0) + 1, 7);
    }

    // Day 7 = flat ₹50; days 1–6 = random ₹1–₹20
    const amountCents = dayNum === 7 ? 5000 : (1 + Math.floor(Math.random() * 20)) * 100;
    const id = `streak-${context.userId}-${todayStr}`;

    try {
      await sql`
        insert into daily_streak_claims (id, user_id, claim_date, day_number, amount_cents)
        values (${id}, ${context.userId}, ${todayStr}::date, ${dayNum}, ${amountCents})
      `;
    } catch {
      need("Already claimed today.");
    }

    await sql`
      insert into daily_streaks (user_id, current_streak, last_claim_date, updated_at)
      values (${context.userId}, ${dayNum === 7 ? 0 : dayNum}, ${todayStr}::date, now())
      on conflict (user_id) do update
        set current_streak = excluded.current_streak,
            last_claim_date = excluded.last_claim_date,
            updated_at = now()
    `;

    await sql`
      update wallets set available_cents = available_cents + ${amountCents},
        earned_cents = earned_cents + ${amountCents}
      where user_id = ${context.userId}
    `;
    await sql`
      insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note, public_id, source)
      values (
        ${id}, ${context.userId}, 'bonus', ${amountCents}, 'daily_streak', ${id},
        ${`Daily streak day ${dayNum}`}, auric_txn('AUR-S-'), 'streak'
      )
      on conflict (id) do nothing
    `;

    return { ok: true as const, dayNumber: dayNum, amountCents, reset: dayNum === 7 };
  });
