import { Types } from "mongoose";
import { RestaurantDevice } from "./device.model.js";

export const registerRestaurantDevice = async (
  token: string,
  identity: { adminId: string; role: "owner" | "manager"; outletId?: string | null; alertProtocolVersion?: number; appVersion?: string | null },
) => {
  const normalizedToken = String(token ?? "").trim();
  if (!normalizedToken) throw new Error("FCM token is required");
  if (!Types.ObjectId.isValid(identity.adminId)) throw new Error("Authenticated admin identity is required");
  if (identity.role === "manager" && !identity.outletId) throw new Error("Manager outlet is required");
  if (identity.role === "owner" && identity.outletId) throw new Error("Owner device must not be bound to a single outlet");
  const protocol = identity.alertProtocolVersion === 2 ? 2 : 1;
  const appVersion = typeof identity.appVersion === "string" ? identity.appVersion.trim().slice(0, 50) : null;
  return RestaurantDevice.findOneAndUpdate(
    { token: normalizedToken },
    { $set: {
      adminId: identity.adminId,
      role: identity.role,
      outletId: identity.outletId ?? null,
      platform: "android",
      active: true,
      alertProtocolVersion: protocol,
      appVersion: appVersion || null,
      lastSeenAt: new Date(),
    } },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  );
};

export const unregisterRestaurantDevice = async (
  token: string,
  adminId: string,
  legacyOutletId?: string | null,
) => {
  const normalizedToken = String(token ?? "").trim();
  if (!normalizedToken) throw new Error("FCM token is required");
  const filter: Record<string, unknown> = { token: normalizedToken, active: true };
  if (Types.ObjectId.isValid(adminId)) {
    filter.$or = [
      { adminId },
      ...(legacyOutletId ? [{ adminId: null, outletId: legacyOutletId }] : []),
    ];
  }
  return RestaurantDevice.findOneAndUpdate(filter, { $set: { active: false, lastSeenAt: new Date() } }, { new: true });
};

export const getActiveOutletDevices = async (outletId: string) => {
  const normalizedOutletId = String(outletId ?? "").trim();
  if (!normalizedOutletId) return [];
  return RestaurantDevice.find({ outletId: normalizedOutletId, active: true, token: { $exists: true, $ne: "" } })
    .select("_id token outletId platform active lastSeenAt adminId role alertProtocolVersion appVersion");
};
