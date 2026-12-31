import type { Sql } from "@/lib/db";

/** Permissions Owner can grant to Secondary Admins. */
export const ADMIN_PERMISSIONS = [
  "withdraw",
  "deposit",
  "bonus",
  "tournament",
  "tdm_matches",
  "cheating_reports",
  "transactions",
  "work_tasks",
  "notifications",
  "support_inbox",
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

export async function isOwner(sql: Sql, userId: string): Promise<boolean> {
  const rows = await sql<{ is_owner: boolean; role: string; status: string }>`
    select is_owner, role, status from profiles where user_id = ${userId}
  `;
  return Boolean(rows[0] && rows[0].role === "admin" && rows[0].status === "active" && rows[0].is_owner);
}

export async function hasAdminPermission(sql: Sql, userId: string, perm: AdminPermission): Promise<boolean> {
  const rows = await sql<{ is_owner: boolean; role: string; status: string; perm_status: string | null; perms: Record<string, boolean> | null }>`
    select p.is_owner, p.role, p.status, ap.status as perm_status, ap.permissions as perms
    from profiles p
    left join admin_permissions ap on ap.user_id = p.user_id
    where p.user_id = ${userId}
  `;
  const row = rows[0];
  if (!row || row.role !== "admin" || row.status !== "active") return false;
  if (row.is_owner) return true;
  if (row.perm_status !== "active") return false;
  return Boolean(row.perms && row.perms[perm] === true);
}

export async function requireOwner(sql: Sql, userId: string) {
  if (!(await isOwner(sql, userId))) {
    throw new Error("Only the Main Admin (Owner) can perform this action.");
  }
}

export async function requirePermission(sql: Sql, userId: string, perm: AdminPermission) {
  if (!(await hasAdminPermission(sql, userId, perm))) {
    throw new Error(`Missing required admin permission: ${perm}`);
  }
}

export async function logAdminAction(
  sql: Sql,
  actorId: string,
  action: string,
  targetType: string,
  targetId: string | null,
  details: Record<string, unknown> = {},
) {
  const id = `audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await sql`
    insert into admin_audit_logs (id, actor_id, action, target_type, target_id, details)
    values (${id}, ${actorId}, ${action}, ${targetType}, ${targetId}, ${JSON.stringify(details)}::jsonb)
  `;
}
