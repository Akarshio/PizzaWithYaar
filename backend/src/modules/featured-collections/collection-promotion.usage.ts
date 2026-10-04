import mongoose from "mongoose";
import { type IOrderCollectionPromotion } from "../orders/order.model.js";
import { getActualCustomerOrderCount } from "../orders/customer-order-eligibility.service.js";
import CollectionPromotionUsageModel, { type CollectionPromotionUsageScope } from "./collection-promotion-usage.model.js";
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
  getActualCustomerOrderCount(customerId);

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
  scope: CollectionPromotionUsageScope,
  scopeKey: string,
  limit: number,
  session: mongoose.ClientSession,
): Promise<{ scope: CollectionPromotionUsageScope; scopeKey: string } | null> => {
  const normalizedLimit = Math.floor(limit);
  if (!Number.isFinite(normalizedLimit) || normalizedLimit < 1) return null;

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

    return { scope, scopeKey };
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
  const reservations: Array<{ scope: CollectionPromotionUsageScope; scopeKey: string }> = [];
  const limits = promotion.config.limits;
  if (!limits) return reservations;

  const timezone = promotion.config.schedule?.timezone || DEFAULT_TIMEZONE;

  if (limits.perCustomer != null) {
    const reservation = await reserveScope(
      promotion.id,
      "customer",
      customerId,
      limits.perCustomer,
      session,
    );
    if (reservation) reservations.push(reservation);
  }

  if (limits.daily != null) {
    const reservation = await reserveScope(
      promotion.id,
      "day",
      getLocalDateKey(new Date(), timezone),
      limits.daily,
      session,
    );
    if (reservation) reservations.push(reservation);
  }

  if (limits.campaign != null) {
    const reservation = await reserveScope(
      promotion.id,
      "campaign",
      "global",
      limits.campaign,
      session,
    );
    if (reservation) reservations.push(reservation);
  }

  return reservations;
};

export const releasePromotionUsageForFailedOrder = async (
  promotions: IOrderCollectionPromotion[] | undefined,
  session: mongoose.ClientSession,
) => {
  if (!Array.isArray(promotions) || promotions.length === 0) {
    return;
  }

  for (const promotion of promotions) {
    const reservations = Array.isArray(promotion.usageReservations)
      ? promotion.usageReservations
      : [];

    for (const reservation of reservations) {
      await CollectionPromotionUsageModel.updateOne(
        {
          promotionId: promotion.promotionId,
          scope: reservation.scope,
          scopeKey: reservation.scopeKey,
          count: { $gt: 0 },
        },
        { $inc: { count: -1 } },
        { session },
      );
    }

    // Make rollback idempotent. The same terminal payment can be observed
    // through client reconciliation, webhook delivery, and the background
    // worker. Once the exact reservations for this order have been released,
    // clear the snapshot so a later duplicate reconciliation cannot decrement
    // the same usage again.
    promotion.usageReservations = [];
  }
};
