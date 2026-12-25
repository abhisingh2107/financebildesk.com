import { generateVAPIDKeys, sendNotification, setVapidDetails } from "web-push";
import type { Sql } from "@/lib/db";

export async function vapidPublicKey(sql: Sql) {
  const keys = await ensureVapid(sql);
  return keys.public_key;
}

async function ensureVapid(sql: Sql) {
  const rows = await sql<{ public_key: string | null; private_key: string | null }>`
    select public_key, private_key from push_config where id = 1
  `;
  if (rows[0]?.public_key && rows[0]?.private_key) return { public_key: rows[0].public_key, private_key: rows[0].private_key };
  const made = generateVAPIDKeys();
  await sql`
    update push_config
    set public_key = ${made.publicKey}, private_key = ${made.privateKey}
    where id = 1 and public_key is null
  `;
  const again = await sql<{ public_key: string; private_key: string }>`
    select public_key, private_key from push_config where id = 1
  `;
  return { public_key: again[0]?.public_key ?? made.publicKey, private_key: again[0]?.private_key ?? made.privateKey };
}

export async function pushToAdmins(sql: Sql, title: string, body: string, url: string) {
  try {
    const keys = await ensureVapid(sql);
    setVapidDetails("mailto:desk@auric.local", keys.public_key, keys.private_key);
    const subs = await sql<{ id: string; endpoint: string; p256dh: string; auth_key: string }>`
      select s.id, s.endpoint, s.p256dh, s.auth_key
      from push_subscriptions s
      join profiles p on p.user_id = s.user_id
      where p.role = 'admin' and p.status = 'active'
    `;
    await Promise.all(
      subs.map(async (sub) => {
        try {
          await sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth_key } },
            JSON.stringify({ title, body, url }),
          );
        } catch (error) {
          const status = typeof error === "object" && error && "statusCode" in error ? Number((error as { statusCode: unknown }).statusCode) : 0;
          if (status === 404 || status === 410) {
            await sql`delete from push_subscriptions where id = ${sub.id}`;
          }
        }
      }),
    );
  } catch {
    /* Stored notices still cover admins who reopen the desk. */
  }
}

export async function pushToUser(sql: Sql, userId: string, title: string, body: string, url: string) {
  try {
    const keys = await ensureVapid(sql);
    setVapidDetails("mailto:desk@auric.local", keys.public_key, keys.private_key);
    const subs = await sql<{ id: string; endpoint: string; p256dh: string; auth_key: string }>`
      select id, endpoint, p256dh, auth_key from push_subscriptions where user_id = ${userId}
    `;
    await Promise.all(subs.map(async (sub) => {
      try {
        await sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth_key } },
          JSON.stringify({ title, body, url }),
        );
      } catch (error) {
        const status = typeof error === "object" && error && "statusCode" in error ? Number((error as { statusCode: unknown }).statusCode) : 0;
        if (status === 404 || status === 410) await sql`delete from push_subscriptions where id = ${sub.id}`;
      }
    }));
  } catch {
    /* In-app match polling remains the fallback when push delivery is unavailable. */
  }
}
