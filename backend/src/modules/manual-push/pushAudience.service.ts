import mongoose from "mongoose";
import type { AuthenticatedAdminRequest } from "../admin/adminAuth.middleware.js";
import Customer from "../customers/customer.model.js";
import { CustomerDevice } from "../customers/customerDevice.model.js";
import { Order } from "../orders/order.model.js";
import { Outlet } from "../outlets/outlet.model.js";
import { actualOrderMatch } from "../phone-number-offers/phone-number-offer.push-audience.js";
import type { IPushAudienceConfig, PushOutletTarget } from "./pushSchedule.model.js";

export interface PushTargetInput {
  targetScope: PushOutletTarget;
  outletId?: string | null;
  audience: IPushAudienceConfig;
}

export interface ResolvedPushTarget {
  targetScope: PushOutletTarget;
  outletId: mongoose.Types.ObjectId | null;
  outletIds: mongoose.Types.ObjectId[];
  customerIds: mongoose.Types.ObjectId[];
  devices: Array<{
    _id: mongoose.Types.ObjectId;
    customerId: mongoose.Types.ObjectId;
    token: string;
  }>;
}

export const normalizeAudience = (input: unknown): IPushAudienceConfig => {
  if (!input || typeof input !== "object") {
    throw new Error("Audience configuration is required");
  }
  const raw = input as Record<string, unknown>;
  const type = String(raw.type ?? "").trim() as IPushAudienceConfig["type"];
  const allowed = new Set([
    "all_outlet_customers",
    "first_time_buyers",
    "repeat_customers",
    "frequent_customers",
    "high_value_customers",
    "recent_customers",
    "lapsed_customers",
  ]);
  if (!allowed.has(type)) throw new Error("Invalid audience type");

  if (type === "recent_customers" || type === "lapsed_customers") {
    const days = Number(raw.days ?? (type === "recent_customers" ? 7 : 30));
    const allowedDays = type === "recent_customers" ? new Set([7, 15, 30]) : new Set([30, 60, 90]);
    if (!allowedDays.has(days)) throw new Error("Invalid audience day range");
    return { type, days };
  }

  if (type === "high_value_customers") {
    const minimumSpend = Number(raw.minimumSpend ?? 1000);
    if (!Number.isFinite(minimumSpend) || minimumSpend < 0 || minimumSpend > 10_000_000) {
      throw new Error("Invalid high-value customer threshold");
    }
    return { type, minimumSpend };
  }

  return { type };
};

const toObjectId = (value: unknown, label: string): mongoose.Types.ObjectId => {
  const text = String(value ?? "").trim();
  if (!mongoose.isValidObjectId(text)) throw new Error(`Invalid ${label}`);
  return new mongoose.Types.ObjectId(text);
};

export const resolveAuthorizedOutletScope = async (
  admin: NonNullable<AuthenticatedAdminRequest["admin"]>,
  targetScope: PushOutletTarget,
  requestedOutletId?: string | null,
): Promise<{ targetScope: PushOutletTarget; outletId: mongoose.Types.ObjectId | null; outletIds: mongoose.Types.ObjectId[] }> => {
  if (targetScope !== "specific_outlet" && targetScope !== "all_outlets") {
    throw new Error("Invalid outlet target scope");
  }

  if (admin.role === "manager") {
    if (!admin.outletId) throw new Error("Manager has no assigned outlet");
    if (targetScope !== "specific_outlet") {
      throw new Error("Managers can only target their assigned outlet");
    }
    if (requestedOutletId && requestedOutletId !== admin.outletId) {
      throw new Error("You are not authorized to target this outlet");
    }
    const assignedId = toObjectId(admin.outletId, "assigned outlet ID");
    const active = await Outlet.exists({ _id: assignedId, active: true });
    if (!active) throw new Error("Assigned outlet is inactive");
    return { targetScope: "specific_outlet", outletId: assignedId, outletIds: [assignedId] };
  }

  if (admin.role !== "owner") throw new Error("Insufficient permissions");

  if (targetScope === "all_outlets") {
    const outlets = await Outlet.find({ active: true }).select({ _id: 1 }).lean();
    const outletIds = outlets.map((item) => item._id as mongoose.Types.ObjectId);
    if (outletIds.length === 0) throw new Error("No active outlets are available");
    return { targetScope: "all_outlets", outletId: null, outletIds };
  }

  const outletId = toObjectId(requestedOutletId, "outlet ID");
  const active = await Outlet.exists({ _id: outletId, active: true });
  if (!active) throw new Error("Selected outlet is inactive or unavailable");
  return { targetScope: "specific_outlet", outletId, outletIds: [outletId] };
};

export const resolveScheduleOutletIds = async (schedule: {
  targetScope: PushOutletTarget;
  outletId?: mongoose.Types.ObjectId | null;
}): Promise<mongoose.Types.ObjectId[]> => {
  if (schedule.targetScope === "all_outlets") {
    const outlets = await Outlet.find({ active: true }).select({ _id: 1 }).lean();
    return outlets.map((item) => item._id as mongoose.Types.ObjectId);
  }
  if (!schedule.outletId) return [];
  const outlet = await Outlet.exists({ _id: schedule.outletId, active: true });
  return outlet ? [schedule.outletId] : [];
};

export const resolvePushAudience = async (
  outletIds: mongoose.Types.ObjectId[],
  audienceInput: IPushAudienceConfig,
): Promise<{ customerIds: mongoose.Types.ObjectId[]; devices: ResolvedPushTarget["devices"] }> => {
  if (outletIds.length === 0) return { customerIds: [], devices: [] };
  const audience = normalizeAudience(audienceInput);
  // Reuse the approved Phone Number Offer actual-order definition, adding the
  // cancelled/failed exclusions required for customer marketing eligibility.
  const orderMatch = {
    ...actualOrderMatch,
    outletId: { $in: outletIds },
    orderStatus: { $ne: "cancelled" },
    paymentStatus: { $ne: "failed" },
  };

  const customerRows = await Order.aggregate<{
    _id: mongoose.Types.ObjectId;
    orderCount: number;
    lifetimeSpend: number;
    lastOrderAt: Date;
  }>([
    { $match: orderMatch },
    {
      $group: {
        _id: "$customerId",
        orderCount: { $sum: 1 },
        lifetimeSpend: { $sum: { $ifNull: ["$total", 0] } },
        lastOrderAt: { $max: "$createdAt" },
      },
    },
  ]);

  const now = Date.now();
  const since = audience.days ? now - audience.days * 86_400_000 : null;
  const minimumSpend = audience.minimumSpend ?? 1000;
  const selectedIds = customerRows
    .filter((row) => {
      const last = row.lastOrderAt instanceof Date ? row.lastOrderAt.getTime() : new Date(row.lastOrderAt).getTime();
      switch (audience.type) {
        case "all_outlet_customers": return true;
        case "first_time_buyers": return row.orderCount === 1;
        case "repeat_customers": return row.orderCount >= 2;
        case "frequent_customers": return row.orderCount >= 3;
        case "high_value_customers": return row.lifetimeSpend >= minimumSpend;
        case "recent_customers": return since !== null && last >= since;
        case "lapsed_customers": return since !== null && last < since;
        default: return false;
      }
    })
    .map((row) => row._id)
    .filter(Boolean);

  if (selectedIds.length === 0) return { customerIds: [], devices: [] };

  const activeCustomers = await Customer.find({ active: true, _id: { $in: selectedIds } })
    .select({ _id: 1 })
    .lean();
  const customerIds = activeCustomers.map((customer) => customer._id as mongoose.Types.ObjectId);
  if (customerIds.length === 0) return { customerIds: [], devices: [] };

  const deviceRows = await CustomerDevice.find({ customerId: { $in: customerIds }, active: true })
    .select({ _id: 1, customerId: 1, token: 1 })
    .lean();
  const tokenSeen = new Set<string>();
  const devices = deviceRows.filter((device) => {
    const token = String(device.token ?? "").trim();
    if (!token || tokenSeen.has(token)) return false;
    tokenSeen.add(token);
    return true;
  }).map((device) => ({
    _id: device._id as mongoose.Types.ObjectId,
    customerId: device.customerId as mongoose.Types.ObjectId,
    token: String(device.token).trim(),
  }));

  return { customerIds, devices };
};

export const resolvePushTarget = async (
  admin: NonNullable<AuthenticatedAdminRequest["admin"]>,
  input: PushTargetInput,
): Promise<ResolvedPushTarget> => {
  const audience = normalizeAudience(input.audience);
  const scope = await resolveAuthorizedOutletScope(admin, input.targetScope, input.outletId);
  const resolved = await resolvePushAudience(scope.outletIds, audience);
  return { ...scope, ...resolved };
};
