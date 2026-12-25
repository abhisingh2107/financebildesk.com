import type { Sql } from "@/lib/db";
import { pushToUser } from "./push.server";
import { ADMIN_PERMISSIONS, logAdminAction, requireOwner, requirePermission, type AdminPermission } from "./rbac.server";

// PART 4: Notify Opponent with strict 30s server-side cooldown
export async function notifyOpponentServer(sql: Sql, matchId: string, actorUserId: string) {
  const rows = await sql<{
    id: string;
    code: string;
    status: string;
    last_notify_opponent_at: string | null;
  }>`
    select id, code, status, last_notify_opponent_at
    from tdm_matches
    where id = ${matchId}
    for update
  `;
  const match = rows[0];
  if (!match) throw new Error("Match not found.");
  if (match.status !== "WAITING_FOR_ROOM_JOINED") {
    throw new Error("Opponent can only be notified while waiting to join the room.");
  }

  const players = await sql<{ user_id: string; room_joined_at: string | null }>`
    select user_id, room_joined_at from tdm_players where match_id = ${matchId}
  `;
  const me = players.find((p) => p.user_id === actorUserId);
  const opponent = players.find((p) => p.user_id !== actorUserId);
  if (!me || !opponent) throw new Error("Only match participants can notify the opponent.");
  if (opponent.room_joined_at) throw new Error("Your opponent has already joined the room.");

  if (match.last_notify_opponent_at) {
    const elapsedMs = Date.now() - new Date(match.last_notify_opponent_at).getTime();
    if (elapsedMs < 30_000) {
      const waitSec = Math.ceil((30_000 - elapsedMs) / 1000);
      throw new Error(`Please wait ${waitSec}s before notifying your opponent again.`);
    }
  }

  await sql`
    update tdm_matches set last_notify_opponent_at = now(), updated_at = now()
    where id = ${matchId}
  `;

  const noticeId = `notify-${matchId}-${Date.now()}`;
  const body = `Your opponent is waiting in room ${match.code}. Please join now!`;
  await sql`
    insert into notifications (id, user_id, title, body)
    values (${noticeId}, ${opponent.user_id}, 'Join your match now', ${body})
  `;

  await pushToUser(
    sql,
    opponent.user_id,
    "Opponent is waiting!",
    "Your opponent has joined the match! Please join now.",
    `/tdm/${matchId}`,
  );

  return { ok: true, cooldownSeconds: 30 };
}

// PART 10: Warning System (3 valid warnings block TDM joining)
export async function issuePlayerWarningServer(
  sql: Sql,
  adminId: string,
  targetUserId: string,
  matchId: string | null,
  reason: string,
) {
  await requirePermission(sql, adminId, "cheating_reports");
  const cleanReason = reason.trim();
  if (cleanReason.length < 3) throw new Error("Warning reason is required.");
  const id = `warn-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await sql`
    insert into player_warnings (id, user_id, match_id, reason, issued_by, active)
    values (${id}, ${targetUserId}, ${matchId}, ${cleanReason}, ${adminId}, true)
  `;
  const countRows = await sql<{ cnt: string }>`
    select count(*)::text as cnt from player_warnings where user_id = ${targetUserId} and active = true
  `;
  const activeWarnings = Number(countRows[0]?.cnt ?? 0);
  await sql`
    insert into notifications (id, user_id, title, body)
    values (${id + "-n"}, ${targetUserId}, 'Warning issued', ${cleanReason + (activeWarnings >= 3 ? " (TDM blocked after 3 warnings. Contact @Auric_Admin)" : "")})
  `;
  await pushToUser(sql, targetUserId, "Account warning issued", cleanReason, "/profile");
  await logAdminAction(sql, adminId, "warning_issued", "user", targetUserId, { matchId, reason: cleanReason, activeWarnings });
  return { ok: true, id, activeWarnings, tdmBlocked: activeWarnings >= 3 };
}

export async function removePlayerWarningServer(sql: Sql, adminId: string, warningId: string) {
  await requirePermission(sql, adminId, "cheating_reports");
  const rows = await sql<{ user_id: string }>`
    update player_warnings set active = false where id = ${warningId} returning user_id
  `;
  if (!rows[0]) throw new Error("Warning not found.");
  await logAdminAction(sql, adminId, "warning_removed", "warning", warningId, { userId: rows[0].user_id });
  return { ok: true };
}

export async function isTdmBlockedByWarnings(sql: Sql, userId: string): Promise<boolean> {
  const rows = await sql<{ cnt: string }>`
    select count(*)::text as cnt from player_warnings where user_id = ${userId} and active = true
  `;
  return Number(rows[0]?.cnt ?? 0) >= 3;
}

// PART 13: Safe Screenshot Cleanup (only after settlement & cheat report review are complete)
export async function cleanupSettledMatchScreenshotsServer(sql: Sql, adminId: string, matchId: string) {
  await requirePermission(sql, adminId, "tdm_matches");
  const mRows = await sql<{ settled: boolean }>`
    select settled from tdm_matches where id = ${matchId}
  `;
  if (!mRows[0]) throw new Error("Match not found.");
  if (!mRows[0].settled) throw new Error("Cannot delete screenshots before settlement is complete.");

  const pendingReports = await sql<{ cnt: string }>`
    select count(*)::text as cnt from cheat_reports where match_id = ${matchId} and status = 'pending'
  `;
  if (Number(pendingReports[0]?.cnt ?? 0) > 0) {
    throw new Error("Cannot delete screenshots while a cheating report is pending review.");
  }

  const deleted = await sql`
    update tdm_screenshots set image_data = null where match_id = ${matchId} and image_data is not null
  `;
  await logAdminAction(sql, adminId, "screenshots_cleaned", "tdm_match", matchId, { updated: true });
  return { ok: true, matchId, cleaned: Boolean(deleted) };
}

// PART 14: Owner-only Secondary Admin Management
export async function setSecondaryAdminPermissionsServer(
  sql: Sql,
  ownerId: string,
  targetUserId: string,
  permissions: Partial<Record<AdminPermission, boolean>>,
  status: "active" | "suspended",
) {
  await requireOwner(sql, ownerId);
  if (ownerId === targetUserId) throw new Error("Owner permissions cannot be modified.");
  const target = await sql<{ is_owner: boolean }>`select is_owner from profiles where user_id = ${targetUserId}`;
  if (!target[0]) throw new Error("User not found.");
  if (target[0].is_owner) throw new Error("Owner account cannot be downgraded.");

  // Only the 9 Owner-grantable keys are stored
  const clean: Record<string, boolean> = {};
  for (const key of ADMIN_PERMISSIONS) {
    if (permissions && permissions[key] === true) clean[key] = true;
  }

  await sql`update profiles set role = 'admin' where user_id = ${targetUserId}`;
  await sql`
    insert into admin_permissions (user_id, permissions, status, created_by, updated_at)
    values (${targetUserId}, ${JSON.stringify(clean)}::jsonb, ${status}, ${ownerId}, now())
    on conflict (user_id) do update
      set permissions = excluded.permissions,
          status = excluded.status,
          updated_at = now()
  `;
  await logAdminAction(sql, ownerId, "admin_permissions_updated", "admin", targetUserId, { permissions: clean, status });
  return { ok: true };
}

export async function removeSecondaryAdminServer(sql: Sql, ownerId: string, targetUserId: string) {
  await requireOwner(sql, ownerId);
  if (ownerId === targetUserId) throw new Error("Owner cannot remove themselves.");
  const target = await sql<{ is_owner: boolean }>`select is_owner from profiles where user_id = ${targetUserId}`;
  if (target[0]?.is_owner) throw new Error("Owner cannot be removed.");

  await sql`delete from admin_permissions where user_id = ${targetUserId}`;
  await sql`update profiles set role = 'user' where user_id = ${targetUserId}`;
  await logAdminAction(sql, ownerId, "admin_removed", "admin", targetUserId, {});
  return { ok: true };
}
