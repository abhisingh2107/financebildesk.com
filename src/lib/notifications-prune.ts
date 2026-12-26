import type { Sql } from "@/lib/db";

/** Keep only the newest `keep` notifications per user; delete older rows from DB. */
export async function pruneUserNotifications(sql: Sql, userId: string, keep = 5) {
  if (!userId) return;
  await sql`
    delete from notifications
    where user_id = ${userId}
      and id not in (
        select id from notifications
        where user_id = ${userId}
        order by created_at desc, id desc
        limit ${keep}
      )
  `;
}
