import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";

function clip(value: unknown, max: number) {
  return String(value ?? "").slice(0, max);
}

export const recordMyDevice = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Invalid device.");
    const row = input as Record<string, unknown>;
    const deviceKey = String(row.deviceKey ?? "").trim();
    const fingerprint = String(row.fingerprint ?? "").trim();
    if (!/^[a-zA-Z0-9-]{16,80}$/.test(deviceKey)) throw new Error("Device key missing.");
    if (!/^[a-f0-9]{16,64}$/.test(fingerprint)) throw new Error("Fingerprint missing.");
    const touch = Number(row.touchPoints);
    return {
      deviceKey,
      fingerprint,
      platform: clip(row.platform, 80),
      screen: clip(row.screen, 40),
      timezone: clip(row.timezone, 80),
      language: clip(row.language, 40),
      touchPoints: Number.isFinite(touch) ? Math.max(0, Math.min(32, Math.round(touch))) : 0,
    };
  })
  .handler(async ({ context, data }) => {
    const { recordMyDeviceServer } = await import("./api.server");
    return recordMyDeviceServer(context.userId, data);
  });

export const listDuplicateClusters = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { listDuplicateClustersServer } = await import("./api.server");
    return listDuplicateClustersServer(context.userId);
  });

export const ownerDeviceAction = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Invalid action.");
    const row = input as Record<string, unknown>;
    const targetUserId = String(row.targetUserId ?? "").trim();
    if (!targetUserId) throw new Error("User missing.");
    if (row.action !== "activate" && row.action !== "suspend") throw new Error("Action missing.");
    const action: "suspend" | "activate" = row.action === "activate" ? "activate" : "suspend";
    return { targetUserId, action, note: clip(row.note, 400) };
  })
  .handler(async ({ context, data }) => {
    const { ownerDeviceActionServer } = await import("./api.server");
    return ownerDeviceActionServer(context.userId, data.targetUserId, data.action, data.note);
  });
