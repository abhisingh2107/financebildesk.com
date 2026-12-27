import { getRequest } from "@tanstack/react-start/server";
import type { Sql } from "@/lib/db";
import { getSql } from "@/lib/db";
import { logAdminAction, requireOwner } from "@/lib/play/rbac.server";
import type { DeviceAccount, DeviceCluster } from "./types";

export type DevicePayload = {
  deviceKey: string;
  fingerprint: string;
  platform: string;
  screen: string;
  timezone: string;
  language: string;
  touchPoints: number;
};

type SignalRow = {
  user_id: string;
  ip_address: string;
  device_key: string;
  fingerprint: string;
  user_agent: string;
  platform: string;
  screen: string;
  timezone: string;
  language: string;
  touch_points: number;
  last_seen: string;
  first_seen: string;
  name: string;
  email: string;
  status: string;
  role: string;
  is_owner: boolean;
};

function clientIp(headers: Headers) {
  const candidates = [
    headers.get("cf-connecting-ip"),
    headers.get("x-real-ip"),
    headers.get("x-vercel-forwarded-for"),
    headers.get("x-forwarded-for"),
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    const first = raw.split(",")[0]?.trim() ?? "";
    if (/^(\d{1,3}\.){3}\d{1,3}$/.test(first)) {
      const ok = first.split(".").every((part) => {
        const n = Number(part);
        return n >= 0 && n <= 255 && String(n) === String(Number(part));
      });
      if (ok) return first;
    } else if (/^[0-9a-fA-F:]{2,64}$/.test(first) && first.includes(":")) {
      return first.slice(0, 64);
    }
  }
  return "";
}

function tiny(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

function toAccount(row: SignalRow): DeviceAccount {
  return {
    userId: row.user_id,
    name: row.name,
    email: row.email,
    status: row.status,
    role: row.role,
    isOwner: Boolean(row.is_owner),
    lastSeen: row.last_seen,
    firstSeen: row.first_seen,
    platform: row.platform,
    screen: row.screen,
    timezone: row.timezone,
    touchPoints: Number(row.touch_points) || 0,
    userAgent: row.user_agent,
  };
}

function uniqueUsers(list: SignalRow[]) {
  const map = new Map<string, DeviceAccount>();
  for (const row of list) {
    const next = toAccount(row);
    const prev = map.get(row.user_id);
    if (!prev || next.lastSeen > prev.lastSeen) map.set(row.user_id, next);
  }
  return [...map.values()].sort((a, b) => b.lastSeen.localeCompare(a.lastSeen));
}

function shapeClusters(rows: SignalRow[]) {
  const deviceMap = new Map<string, SignalRow[]>();
  const phoneMap = new Map<string, SignalRow[]>();
  const ipMap = new Map<string, SignalRow[]>();
  for (const row of rows) {
    if (row.device_key) {
      const list = deviceMap.get(row.device_key) ?? [];
      list.push(row);
      deviceMap.set(row.device_key, list);
    }
    if (row.fingerprint && row.ip_address) {
      const key = `${row.fingerprint}|${row.ip_address}`;
      const list = phoneMap.get(key) ?? [];
      list.push(row);
      phoneMap.set(key, list);
    }
    if (row.ip_address) {
      const list = ipMap.get(row.ip_address) ?? [];
      list.push(row);
      ipMap.set(row.ip_address, list);
    }
  }

  const deviceClusters: DeviceCluster[] = [];
  for (const [key, list] of deviceMap) {
    const accounts = uniqueUsers(list);
    if (accounts.length < 2) continue;
    deviceClusters.push({
      id: `device:${key.slice(0, 18)}`,
      kind: "device",
      title: "Same phone / same browser",
      detail: "These accounts saved the same device id. That is one browser profile on one phone or computer.",
      signal: `Device ${key.slice(0, 8)}…`,
      accounts,
    });
  }
  for (const [key, list] of phoneMap) {
    const accounts = uniqueUsers(list);
    if (accounts.length < 2) continue;
    const deviceKeys = new Set(list.map((row) => row.device_key).filter(Boolean));
    if (deviceKeys.size <= 1) continue;
    const ip = key.split("|")[1] ?? "";
    deviceClusters.push({
      id: `phone:${tiny(key)}`,
      kind: "phone",
      title: "Same phone, storage cleared or another browser",
      detail: "Hardware fingerprint and IP match, but the saved device id does not. This is usually the same phone after clearing site data, or two browsers on that phone.",
      signal: ip || "matched phone",
      accounts,
    });
  }

  const networkClusters: DeviceCluster[] = [];
  for (const [ip, list] of ipMap) {
    const accounts = uniqueUsers(list);
    if (accounts.length < 2) continue;
    const local = ip === "127.0.0.1" || ip === "::1";
    networkClusters.push({
      id: `ip:${ip}`,
      kind: "network",
      title: local ? "Same network (preview / this server)" : "Same Wi-Fi or same IP",
      detail: local
        ? "These accounts checked in from this machine. On the live site this uses the visitor's public IP."
        : "Same public IP. It can be one phone, or two phones on the same Wi-Fi. Check the device line before you suspend anyone.",
      signal: ip,
      accounts,
    });
  }

  const byRecent = (a: DeviceCluster, b: DeviceCluster) =>
    (b.accounts[0]?.lastSeen ?? "").localeCompare(a.accounts[0]?.lastSeen ?? "");
  return {
    deviceClusters: deviceClusters.sort(byRecent).slice(0, 40),
    networkClusters: networkClusters.sort(byRecent).slice(0, 40),
    trackedAccounts: new Set(rows.map((row) => row.user_id)).size,
  };
}

async function notifyOwners(sql: Sql, userId: string, deviceKey: string, fingerprint: string, ip: string) {
  const others = await sql<{ user_id: string; name: string }>`
    select distinct s.user_id, coalesce(p.display_name, 'Member') as name
    from account_signals s
    join profiles p on p.user_id = s.user_id
    where s.user_id <> ${userId}
      and (
        (${deviceKey} <> '' and s.device_key = ${deviceKey})
        or (${ip} <> '' and ${fingerprint} <> '' and s.ip_address = ${ip} and s.fingerprint = ${fingerprint})
        or (${ip} <> '' and s.ip_address = ${ip})
      )
  `;
  if (!others.length) return;
  const me = await sql<{ name: string }>`select display_name as name from profiles where user_id = ${userId}`;
  const myName = me[0]?.name ?? "A user";
  const owners = await sql<{ user_id: string }>`
    select user_id from profiles where coalesce(is_owner, false) = true and role = 'admin' and status = 'active'
  `;
  const sample = others.slice(0, 6);
  for (const owner of owners) {
    for (const other of sample) {
      const nid = `dup-${owner.user_id.slice(0, 8)}-${[userId, other.user_id].sort().join("-").slice(0, 48)}`.slice(0, 80);
      await sql`
        insert into notifications (id, user_id, title, body)
        values (
          ${nid},
          ${owner.user_id},
          ${"Same device or IP"},
          ${`${myName} and ${other.name} were seen on the same phone or the same network. Open Admin → Same device.`}
        )
        on conflict (id) do nothing
      `;
    }
  }
}

export async function recordMyDeviceServer(userId: string, data: DevicePayload) {
  const sql = await getSql();
  const request = getRequest();
  const ip = request ? clientIp(request.headers) : "";
  const ua = (request?.headers.get("user-agent") ?? "").slice(0, 300);
  const id = `sig-${tiny(`${userId}|${data.deviceKey}|${ip}|${data.fingerprint}`)}`;
  await sql`
    insert into account_signals (
      id, user_id, ip_address, device_key, fingerprint, user_agent,
      platform, screen, timezone, language, touch_points
    ) values (
      ${id}, ${userId}, ${ip}, ${data.deviceKey}, ${data.fingerprint}, ${ua},
      ${data.platform}, ${data.screen}, ${data.timezone}, ${data.language}, ${data.touchPoints}
    )
    on conflict (user_id, device_key, ip_address, fingerprint)
    do update set
      last_seen = now(),
      user_agent = excluded.user_agent,
      platform = excluded.platform,
      screen = excluded.screen,
      timezone = excluded.timezone,
      language = excluded.language,
      touch_points = excluded.touch_points
  `;
  await notifyOwners(sql, userId, data.deviceKey, data.fingerprint, ip);
  return { ok: true as const };
}

export async function listDuplicateClustersServer(actorId: string) {
  const sql = await getSql();
  await requireOwner(sql, actorId);
  const rows = await sql<SignalRow>`
    select s.user_id, s.ip_address, s.device_key, s.fingerprint, substring(s.user_agent from 1 for 180) as user_agent,
           s.platform, s.screen, s.timezone, s.language, s.touch_points,
           to_char(s.last_seen at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as last_seen,
           to_char(s.first_seen at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as first_seen,
           coalesce(p.display_name, 'Member') as name,
           coalesce(u."email", '') as email,
           p.status, p.role, coalesce(p.is_owner, false) as is_owner
    from account_signals s
    join profiles p on p.user_id = s.user_id
    left join "user" u on u."id" = s.user_id
    order by s.last_seen desc
    limit 4000
  `;
  return shapeClusters(rows);
}

export async function ownerDeviceActionServer(
  actorId: string,
  targetUserId: string,
  action: "suspend" | "activate",
  note: string,
) {
  const sql = await getSql();
  await requireOwner(sql, actorId);
  if (actorId === targetUserId) throw new Error("You cannot change your own account from this desk.");
  const target = await sql<{ is_owner: boolean; name: string }>`
    select coalesce(is_owner, false) as is_owner, display_name as name
    from profiles where user_id = ${targetUserId}
  `;
  if (!target[0]) throw new Error("User not found.");
  if (target[0].is_owner) throw new Error("The owner account cannot be suspended from this desk.");
  if (action === "suspend") {
    const reason = (note || "Multiple accounts on the same device or the same IP.").trim();
    if (reason.length < 8) throw new Error("Write a reason of at least 8 characters.");
    await sql`
      update profiles
      set status = 'suspended', suspension_reason = ${reason}
      where user_id = ${targetUserId}
    `;
    const nid = `dupsus-${targetUserId.slice(0, 12)}-${Date.now()}`;
    await sql`
      insert into notifications (id, user_id, title, body)
      values (${nid}, ${targetUserId}, ${"Account suspended"}, ${reason})
    `;
    await logAdminAction(sql, actorId, "suspend_duplicate", "user", targetUserId, { reason });
  } else {
    await sql`
      update profiles
      set status = 'active', suspension_reason = null
      where user_id = ${targetUserId}
    `;
    await logAdminAction(sql, actorId, "activate_duplicate", "user", targetUserId, {});
  }
  return { ok: true as const };
}
