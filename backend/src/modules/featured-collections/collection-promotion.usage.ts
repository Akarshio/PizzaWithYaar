import mongoose from "mongoose";
import { Order } from "../orders/order.model.js";
import CollectionPromotionUsageModel from "./collection-promotion-usage.model.js";
import type { CollectionPublicPromotion } from "./featured-collection.types.js";

const DEFAULT_TIMEZONE = "Asia/Kolkata";

const getLocalDateKey = (date: Date, timezone: string) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
};

export const getPromotionOrderCount = async (customerId: string) =>
  Order.countDocuments({
    customerId: new mongoose.Types.ObjectId(customerId),
    orderStatus: { $ne: "cancelled" },
  });

export const assertPromotionCustomerEligibility = async (
  promotion: CollectionPublicPromotion,
  customerId: string,
) => {
  const eligibility = promotion.config.eligibility;
  if (!eligibility) return;

  const orderCount = await getPromotionOrderCount(customerId);
  const audience = eligibility.audience ?? "everyone";

  if (audience === "new_users" && orderCount !== 0) {
    throw new Error("This Featured Collection promotion is available to new customers only");
  }
  if (audience === "existing_users" && orderCount < 1) {
    throw new Error("This Featured Collection promotion is available to existing customers only");
  }
  if (audience === "returning_users" && orderCount < 2) {
    throw new Error("This Featured Collection promotion is available to returning customers only");
  }

  if (
    eligibility.minimumOrderCount != null &&
    orderCount < Math.max(0, Math.floor(eligibility.minimumOrderCount))
  ) {
    throw new Error("This customer has not reached the minimum order requirement for this promotion");
  }
  if (
    eligibility.maximumOrderCount != null &&
    orderCount > Math.max(0, Math.floor(eligibility.maximumOrderCount))
  ) {
    throw new Error("This customer has exceeded the maximum order requirement for this promotion");
  }
};

const reserveScope = async (
  promotionId: string,
  scope: "customer" | "day" | "campaign",
  scopeKey: string,
  limit: number,
  session: mongoose.ClientSession,
) => {
  const normalizedLimit = Math.floor(limit);
  if (!Number.isFinite(normalizedLimit) || normalizedLimit < 1) return;

  try {
    const record = await CollectionPromotionUsageModel.findOneAndUpdate(
      {
        promotionId,
        scope,
        scopeKey,
        $or: [
          { count: { $lt: normalizedLimit } },
          { count: { $exists: false } },
        ],
      },
      {
        $inc: { count: 1 },
        $setOnInsert: { promotionId, scope, scopeKey },
      },
      {
        upsert: true,
        new: true,
        session,
        setDefaultsOnInsert: true,
      },
    );

    if (!record || record.count > normalizedLimit) {
      throw new Error("Featured Collection promotion usage limit has been reached");
    }
  } catch (error) {
    if (error instanceof Error && /duplicate key/i.test(error.message)) {
      throw new Error("Featured Collection promotion usage limit has been reached");
    }
    throw error;
  }
};

export const reservePromotionUsage = async (
  promotion: CollectionPublicPromotion,
  customerId: string,
  session: mongoose.ClientSession,
) => {
  const limits = promotion.config.limits;
  if (!limits) return;

  const timezone = promotion.config.schedule?.timezone || DEFAULT_TIMEZONE;

  if (limits.perCustomer != null) {
    await reserveScope(
      promotion.id,
      "customer",
      customerId,
      limits.perCustomer,
      session,
    );
  }

  if (limits.daily != null) {
    await reserveScope(
      promotion.id,
      "day",
      getLocalDateKey(new Date(), timezone),
      limits.daily,
      session,
    );
  }

  if (limits.campaign != null) {
    await reserveScope(
      promotion.id,
      "campaign",
      "global",
      limits.campaign,
      session,
    );
  }
};
