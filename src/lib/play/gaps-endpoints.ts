import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import {
  cleanupSettledMatchScreenshotsServer,
  issuePlayerWarningServer,
  notifyOpponentServer,
  removePlayerWarningServer,
  removeSecondaryAdminServer,
  setSecondaryAdminPermissionsServer,
} from "./gaps-api.server";
import { requireOwner } from "./rbac.server";

export const notifyOpponent = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const matchId = String(
      input && typeof input === "object" && "matchId" in input
        ? (input as { matchId: unknown }).matchId
        : "",
    ).trim();
    if (!matchId) throw new Error("Match missing.");
    return { matchId };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    return notifyOpponentServer(sql, data.matchId, context.userId);
  });

export const issueWarning = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Invalid input.");
    const o = input as Record<string, unknown>;
    const targetUserId = String(o.targetUserId ?? "").trim();
    const reason = String(o.reason ?? "").trim();
    if (!targetUserId) throw new Error("Target user required.");
    if (reason.length < 3) throw new Error("Warning reason is required.");
    return {
      targetUserId,
      matchId: typeof o.matchId === "string" ? o.matchId : null,
      reason,
    };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    return issuePlayerWarningServer(
      sql,
      context.userId,
      data.targetUserId,
      data.matchId,
      data.reason,
    );
  });

export const removeWarning = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const warningId = String(
      input && typeof input === "object" && "warningId" in input
        ? (input as { warningId: unknown }).warningId
        : "",
    ).trim();
    if (!warningId) throw new Error("Warning missing.");
    return { warningId };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    return removePlayerWarningServer(sql, context.userId, data.warningId);
  });

export const cleanupMatchScreenshots = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const matchId = String(
      input && typeof input === "object" && "matchId" in input
        ? (input as { matchId: unknown }).matchId
        : "",
    ).trim();
    if (!matchId) throw new Error("Match missing.");
    return { matchId };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    return cleanupSettledMatchScreenshotsServer(sql, context.userId, data.matchId);
  });

export const listSecondaryAdmins = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await requireOwner(sql, context.userId);
    const rows = await sql<{
      user_id: string;
      display_name: string;
      status: "active" | "suspended";
      permissions: Record<string, boolean>;
    }>`
      select ap.user_id, p.display_name, ap.status, ap.permissions
      from admin_permissions ap
      join profiles p on p.user_id = ap.user_id
      where p.is_owner = false
      order by ap.created_at desc
    `;
    return rows.map((r) => ({
      userId: r.user_id,
      displayName: r.display_name,
      status: r.status,
      permissions: r.permissions ?? {},
    }));
  });

export const setSecondaryAdminPermissions = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Invalid input.");
    const o = input as Record<string, unknown>;
    const targetUserId = String(o.targetUserId ?? "").trim();
    if (!targetUserId) throw new Error("Target user required.");
    const permissions =
      o.permissions && typeof o.permissions === "object" && !Array.isArray(o.permissions)
        ? (o.permissions as Record<string, boolean>)
        : {};
    const status = o.status === "suspended" ? "suspended" : "active";
    return { targetUserId, permissions, status: status as "active" | "suspended" };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    return setSecondaryAdminPermissionsServer(
      sql,
      context.userId,
      data.targetUserId,
      data.permissions,
      data.status,
    );
  });

export const removeSecondaryAdmin = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const targetUserId = String(
      input && typeof input === "object" && "targetUserId" in input
        ? (input as { targetUserId: unknown }).targetUserId
        : "",
    ).trim();
    if (!targetUserId) throw new Error("Target user required.");
    return { targetUserId };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    return removeSecondaryAdminServer(sql, context.userId, data.targetUserId);
  });
