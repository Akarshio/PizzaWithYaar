import mongoose from "mongoose";
import { getFirebaseMessaging } from "../../config/firebaseAdmin.js";
import Customer from "../customers/customer.model.js";
import { CustomerDevice } from "../customers/customerDevice.model.js";
import {Order} from "../orders/order.model.js";
import { CustomerCoupon } from "./customerCoupon.model.js";

export type CustomerCouponPushAudience =
  | "all"
  | "new_users"
  | "inactive_30d"
  | "specific_outlet"
  | "segment";

export type CustomerCouponPushSegment =
  | "never_ordered"
  | "frequent"
  | "high_value";

export interface SendCustomerCouponPushInput {
  audience: CustomerCouponPushAudience;
  outletId?: string;
  segment?: CustomerCouponPushSegment;
}

export interface SendCustomerCouponPushResult {
  targeted: number;
  sent: number;
  failed: number;
  deactivated: number;
  audience: CustomerCouponPushAudience;
  segment?: CustomerCouponPushSegment;
}

const toObjectId = (value: unknown, label: string): mongoose.Types.ObjectId => {
  const text = String(value ?? "").trim();
  if (!mongoose.isValidObjectId(text)) {
    throw new Error(`Invalid ${label}`);
  }
  return new mongoose.Types.ObjectId(text);
};

const chunk = <T>(items: T[], size: number): T[][] => {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
};

const resolveCustomerIdsForAudience = async (
  audience: CustomerCouponPushAudience,
  outletId?: string,
  segment?: CustomerCouponPushSegment,
): Promise<mongoose.Types.ObjectId[]> => {
  if (audience === "all") {
    return (await Customer.find({ active: true }).distinct("_id")) as mongoose.Types.ObjectId[];
  }

  if (audience === "new_users") {
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    return (await Customer.find({ active: true, createdAt: { $gte: since } }).distinct("_id")) as mongoose.Types.ObjectId[];
  }

  if (audience === "inactive_30d") {
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const recentCustomerIds = await Order.distinct("customerId", {
      source: "customer_app",
      customerId: { $ne: null },
      orderStatus: { $ne: "cancelled" },
      createdAt: { $gte: since },
    });

    return (await Customer.find({
      active: true,
      createdAt: { $lt: since },
      _id: { $nin: recentCustomerIds },
    }).distinct("_id")) as mongoose.Types.ObjectId[];
  }

  if (audience === "specific_outlet") {
    const outletObjectId = toObjectId(outletId, "outlet ID");
    return (await Order.distinct("customerId", {
      source: "customer_app",
      customerId: { $ne: null },
      orderStatus: { $ne: "cancelled" },
      outletId: outletObjectId,
    })) as mongoose.Types.ObjectId[];
  }

  if (!segment) {
    throw new Error("Customer segment is required");
  }

  if (segment === "never_ordered") {
    const orderedCustomerIds = await Order.distinct("customerId", {
      source: "customer_app",
      customerId: { $ne: null },
      orderStatus: { $ne: "cancelled" },
    });

    return (await Customer.find({
      active: true,
      _id: { $nin: orderedCustomerIds },
    }).distinct("_id")) as mongoose.Types.ObjectId[];
  }

  if (segment === "frequent") {
    const rows = await Order.aggregate([
      {
        $match: {
          source: "customer_app",
          customerId: { $ne: null },
          orderStatus: { $ne: "cancelled" },
        },
      },
      {
        $group: {
          _id: "$customerId",
          orderCount: { $sum: 1 },
        },
      },
      {
        $match: {
          orderCount: { $gte: 3 },
        },
      },
    ]);

    const ids = rows.map((row) => row._id).filter(Boolean);
    return (await Customer.find({ active: true, _id: { $in: ids } }).distinct("_id")) as mongoose.Types.ObjectId[];
  }

  const rows = await Order.aggregate([
    {
      $match: {
        source: "customer_app",
        customerId: { $ne: null },
        orderStatus: { $ne: "cancelled" },
      },
    },
    {
      $group: {
        _id: "$customerId",
        lifetimeSpend: { $sum: "$total" },
      },
    },
    {
      $match: {
        lifetimeSpend: { $gte: 1000 },
      },
    },
  ]);

  const ids = rows.map((row) => row._id).filter(Boolean);
  return (await Customer.find({ active: true, _id: { $in: ids } }).distinct("_id")) as mongoose.Types.ObjectId[];
};

const getActiveTokens = async (
  customerIds: mongoose.Types.ObjectId[],
): Promise<string[]> => {
  if (customerIds.length === 0) return [];

  const devices = await CustomerDevice.find({
    customerId: { $in: customerIds },
    active: true,
  })
    .select({ token: 1 })
    .lean();

  return Array.from(
    new Set(
      devices
        .map((device) => String(device.token ?? "").trim())
        .filter(Boolean),
    ),
  );
};

export const sendCustomerCouponPush = async (
  couponId: string,
  input: SendCustomerCouponPushInput,
): Promise<SendCustomerCouponPushResult> => {
  const couponObjectId = toObjectId(couponId, "coupon ID");
  const coupon = await CustomerCoupon.findById(couponObjectId);

  if (!coupon) {
    throw new Error("Customer coupon not found");
  }

  if (!coupon.pushNotificationEnabled) {
    throw new Error("Push notification is disabled for this coupon");
  }

  const title = String(coupon.pushNotificationTitle ?? "").trim() || `${coupon.name} 🎉`;
  const body =
    String(coupon.pushNotificationBody ?? "").trim() ||
    `Use code ${coupon.code} to get ${
      coupon.discountType === "percentage"
        ? `${coupon.discountValue}% OFF`
        : `₹${coupon.discountValue} OFF`
    } on your next order.`;

  const customerIds = await resolveCustomerIdsForAudience(
    input.audience,
    input.outletId,
    input.segment,
  );
  const tokens = await getActiveTokens(customerIds);

  let sent = 0;
  let failed = 0;
  let deactivated = 0;
  const invalidTokens: string[] = [];

  const messaging = getFirebaseMessaging();

  for (const tokenChunk of chunk(tokens, 500)) {
    const response = await messaging.sendEachForMulticast({
      tokens: tokenChunk,
      notification: {
        title,
        body,
      },
      data: {
        type: "COUPON_PROMOTION",
        couponId: coupon._id.toString(),
        code: coupon.code,
      },
    });

    sent += response.successCount;
    failed += response.failureCount;

    response.responses.forEach((item, index) => {
      const code = item.error?.code;
      if (
        code === "messaging/registration-token-not-registered" ||
        code === "messaging/invalid-registration-token"
      ) {
        invalidTokens.push(tokenChunk[index]);
      }
    });
  }

  if (invalidTokens.length > 0) {
    const updateResult = await CustomerDevice.updateMany(
      { token: { $in: invalidTokens } },
      { $set: { active: false, lastSeenAt: new Date() } },
    );
    deactivated = updateResult.modifiedCount;
  }

  return {
    targeted: tokens.length,
    sent,
    failed,
    deactivated,
    audience: input.audience,
    ...(input.audience === "segment" && input.segment
      ? { segment: input.segment }
      : {}),
  };
};
