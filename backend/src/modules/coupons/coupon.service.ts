import mongoose from "mongoose";

import { Order } from "../orders/order.model.js";
import { CustomerCoupon } from "./customerCoupon.model.js";
import { CouponUsage } from "./couponUsage.model.js";
import { CouponRedemption } from "./couponRedemption.model.js";

export interface CouponPricingContext {
  coupon: InstanceType<typeof CustomerCoupon>;
  couponDiscount: number;
}

const normalizeCode = (code: string): string =>
  code.trim().toUpperCase();

const toObjectId = (value: string): mongoose.Types.ObjectId => {
  if (!mongoose.isValidObjectId(value)) {
    throw new Error("Invalid ID");
  }
  return new mongoose.Types.ObjectId(value);
};


export type CouponTargetItem = {
  itemId: mongoose.Types.ObjectId | string;
  category: string;
  itemTotal: number;
};

const normalizeCategory = (value: string): string =>
  value.trim().toLowerCase();

const getCouponEligibleSubtotal = (
  coupon: InstanceType<typeof CustomerCoupon>,
  items: CouponTargetItem[] | undefined,
  subtotal: number,
): number => {
  if (!items || items.length === 0) {
    return subtotal;
  }

  const selectedProducts = new Set(
    (coupon.selectedProducts ?? []).map((id) => id.toString()),
  );
  const selectedCategories = new Set(
    (coupon.selectedCategories ?? []).map(normalizeCategory),
  );
  const excludedProducts = new Set(
    (coupon.excludedItems?.products ?? []).map((id) => id.toString()),
  );
  const excludedCategories = new Set(
    (coupon.excludedItems?.categories ?? []).map(normalizeCategory),
  );

  const hasSelection =
    selectedProducts.size > 0 || selectedCategories.size > 0;

  return items.reduce((sum, item) => {
    if (!Number.isFinite(item.itemTotal) || item.itemTotal <= 0) {
      return sum;
    }

    const itemId = item.itemId.toString();
    const category = normalizeCategory(item.category);

    // EXCLUSION always wins over selection.
    if (
      excludedProducts.has(itemId) ||
      excludedCategories.has(category)
    ) {
      return sum;
    }

    const selected =
      !hasSelection ||
      selectedProducts.has(itemId) ||
      selectedCategories.has(category);

    return selected ? sum + item.itemTotal : sum;
  }, 0);
};

const calculateDiscount = (
  coupon: InstanceType<typeof CustomerCoupon>,
  basis: number,
): number => {
  let discount =
    coupon.discountType === "flat"
      ? coupon.discountValue
      : (basis * coupon.discountValue) / 100;

  if (
    coupon.discountType === "percentage" &&
    coupon.maxDiscount !== undefined &&
    coupon.maxDiscount !== null
  ) {
    discount = Math.min(discount, coupon.maxDiscount);
  }

  return Math.max(0, Math.min(discount, basis));
};

const hasPreviousCustomerOrder = async (
  customerId: mongoose.Types.ObjectId,
  excludedOrderId?: mongoose.Types.ObjectId,
  session?: mongoose.ClientSession,
): Promise<boolean> => {
  const query = {
    customerId,
    source: "customer_app" as const,
    // A real customer order permanently consumes new-user eligibility.
    // The only customer-app records that must be ignored are UPI payment
    // attempts which never reached a successful payment. COD orders count as
    // real orders even while their cash payment is still pending, and a
    // previously paid UPI order still counts even if it was later cancelled
    // or refunded.
    $or: [
      { paymentMethod: { $ne: "upi" as const } },
      { paymentMethod: "upi" as const, paymentStatus: "paid" as const },
    ],
    ...(excludedOrderId ? { _id: { $ne: excludedOrderId } } : {}),
  };

  const queryResult = Order.exists(query);
  if (session) {
    queryResult.session(session);
  }

  const existing = await queryResult;

  return Boolean(existing);
};

const assertCouponEligibility = async (
  coupon: InstanceType<typeof CustomerCoupon>,
  customerId: mongoose.Types.ObjectId,
  outletId: mongoose.Types.ObjectId,
  subtotal: number,
): Promise<void> => {
  const now = new Date();

  if (!coupon.active) {
    throw new Error("Coupon is inactive");
  }

  if (now < coupon.startAt || now > coupon.endAt) {
    throw new Error("Coupon is not valid right now");
  }

  if (
    coupon.outletId &&
    coupon.outletId.toString() !== outletId.toString()
  ) {
    throw new Error("Coupon is not valid for this outlet");
  }

  if (subtotal < coupon.minOrderValue) {
    throw new Error(
      `Minimum order value for this coupon is â‚¹${coupon.minOrderValue}`,
    );
  }

  if (coupon.totalUsageLimit !== undefined && coupon.totalUsageLimit !== null) {
    if (coupon.usedCount >= coupon.totalUsageLimit) {
      throw new Error("Coupon usage limit has been reached");
    }
  }

  const usage = await CouponUsage.findOne({
    couponId: coupon._id,
    customerId,
  });

  if (
    usage &&
    usage.usedCount >= coupon.perCustomerLimit
  ) {
    throw new Error("You have already used this coupon the maximum number of times");
  }

  if (coupon.type === "new_user") {
    const usedByThisCustomer = Boolean(usage?.usedCount);
    if (usedByThisCustomer) {
      throw new Error("This new-user coupon has already been used");
    }

    if (await hasPreviousCustomerOrder(customerId)) {
      throw new Error("This coupon is only for your first order");
    }
  }
};

export const getHomeCoupons = async (
  customerId: string,
  outletId: string,
) => {
  const customerObjectId = toObjectId(customerId);
  const outletObjectId = toObjectId(outletId);
  const now = new Date();

  const coupons = await CustomerCoupon.find({
    active: true,
    startAt: { $lte: now },
    endAt: { $gte: now },
    $or: [
      { outletId: null },
      { outletId: outletObjectId },
    ],
    $and: [
      {
        $or: [
          { showInCouponList: true },
          { showInCouponList: { $exists: false } },
        ],
      },
    ],
  }).sort({ createdAt: -1 });

  const results = [];

  for (const coupon of coupons) {
    try {
      if (
        coupon.totalUsageLimit !== undefined &&
        coupon.totalUsageLimit !== null &&
        coupon.usedCount >= coupon.totalUsageLimit
      ) {
        continue;
      }

      const usage = await CouponUsage.findOne({
        couponId: coupon._id,
        customerId: customerObjectId,
      });

      if (usage && usage.usedCount >= coupon.perCustomerLimit) {
        continue;
      }

      if (coupon.type === "new_user") {
        if (Boolean(usage?.usedCount)) {
          continue;
        }

        if (await hasPreviousCustomerOrder(customerObjectId)) {
          continue;
        }
      }

      results.push({
        id: coupon._id,
        code: coupon.code,
        name: coupon.name,
        type: coupon.type,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
        maxDiscount: coupon.maxDiscount ?? null,
        minOrderValue: coupon.minOrderValue,
      });
    } catch {
      continue;
    }
  }

  return results;
};
export const getAvailableCoupons = async (
  customerId: string,
  outletId: string,
  subtotal: number,
  items?: CouponTargetItem[],
) => {
  const customerObjectId = toObjectId(customerId);
  const outletObjectId = toObjectId(outletId);

  const now = new Date();

  const coupons = await CustomerCoupon.find({
    active: true,
    startAt: { $lte: now },
    endAt: { $gte: now },
    $or: [
      { outletId: null },
      { outletId: outletObjectId },
    ],
    $and: [
      {
        $or: [
          { showInCouponList: true },
          { showInCouponList: { $exists: false } },
        ],
      },
    ],
  }).sort({ createdAt: -1 });

  const results = [];

  for (const coupon of coupons) {
    try {
      await assertCouponEligibility(
        coupon,
        customerObjectId,
        outletObjectId,
        subtotal,
      );

      const basis = getCouponEligibleSubtotal(coupon, items, subtotal);

      results.push({
        id: coupon._id,
        code: coupon.code,
        name: coupon.name,
        type: coupon.type,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
        maxDiscount: coupon.maxDiscount ?? null,
        minOrderValue: coupon.minOrderValue,
        estimatedDiscount: calculateDiscount(coupon, basis),
      });
    } catch {
      // Eligibility failures are intentionally omitted from the available list.
    }
  }

  return results;
};

export const validateCoupon = async (
  customerId: string,
  outletId: string,
  subtotal: number,
  code: string,
  items?: CouponTargetItem[],
): Promise<CouponPricingContext> => {
  if (!Number.isFinite(subtotal) || subtotal < 0) {
    throw new Error("Invalid subtotal");
  }

  const normalizedCode = normalizeCode(code);
  if (!normalizedCode) {
    throw new Error("Coupon code is required");
  }

  const customerObjectId = toObjectId(customerId);
  const outletObjectId = toObjectId(outletId);

  const coupon = await CustomerCoupon.findOne({
    code: normalizedCode,
  });

  if (!coupon) {
    throw new Error("Invalid coupon code");
  }

  await assertCouponEligibility(
    coupon,
    customerObjectId,
    outletObjectId,
    subtotal,
  );

  const couponBasis = getCouponEligibleSubtotal(coupon, items, subtotal);
  const couponDiscount = calculateDiscount(
    coupon,
    couponBasis,
  );

  return {
    coupon,
    couponDiscount,
  };
};

export const claimCouponForOrder = async (
  session: mongoose.ClientSession,
  data: {
    customerId: mongoose.Types.ObjectId;
    outletId: mongoose.Types.ObjectId;
    subtotal: number;
    couponCode: string;
    discount: number;
    orderId: mongoose.Types.ObjectId;
    orderReference: string;
  },
) => {
  const now = new Date();
  const code = normalizeCode(data.couponCode);

  const coupon = await CustomerCoupon.findOne({
    code,
    active: true,
    startAt: { $lte: now },
    endAt: { $gte: now },
    $or: [
      { outletId: null },
      { outletId: data.outletId },
    ],
  }).session(session);

  if (!coupon) {
    throw new Error("Coupon is no longer valid");
  }

  if (data.subtotal < coupon.minOrderValue) {
    throw new Error(
      `Minimum order value for this coupon is â‚¹${coupon.minOrderValue}`,
    );
  }

  const existingUsage = await CouponUsage.findOne({
    couponId: coupon._id,
    customerId: data.customerId,
  }).session(session);

  if (
    existingUsage &&
    existingUsage.usedCount >= coupon.perCustomerLimit
  ) {
    throw new Error(
      "You have already used this coupon the maximum number of times",
    );
  }

  if (coupon.type === "new_user") {
    const previousOrder = await hasPreviousCustomerOrder(
      data.customerId,
      data.orderId,
      session,
    );

    if (previousOrder) {
      throw new Error("This coupon is only for your first order");
    }
  }

  if (
    coupon.totalUsageLimit !== undefined &&
    coupon.totalUsageLimit !== null
  ) {
    const claimedCoupon = await CustomerCoupon.findOneAndUpdate(
      {
        _id: coupon._id,
        active: true,
        startAt: { $lte: now },
        endAt: { $gte: now },
        usedCount: { $lt: coupon.totalUsageLimit },
      },
      { $inc: { usedCount: 1 } },
      { new: true, session },
    );

    if (!claimedCoupon) {
      throw new Error("Coupon usage limit has been reached");
    }
  } else {
    await CustomerCoupon.updateOne(
      { _id: coupon._id },
      { $inc: { usedCount: 1 } },
      { session },
    );
  }

  if (existingUsage) {
    existingUsage.usedCount += 1;
    existingUsage.lastOrderId = data.orderReference;
    existingUsage.lastUsedAt = now;
    await existingUsage.save({ session });
  } else {
    await CouponUsage.create(
      [
        {
          couponId: coupon._id,
          customerId: data.customerId,
          usedCount: 1,
          lastOrderId: data.orderReference,
          lastUsedAt: now,
        },
      ],
      { session },
    );
  }

  await CouponRedemption.create(
    [
      {
        couponId: coupon._id,
        customerId: data.customerId,
        orderId: data.orderId,
        orderReference: data.orderReference,
        code: coupon.code,
        discount: data.discount,
      },
    ],
    { session },
  );

  return coupon;
};



// ============================================================
// CUSTOMER UPI - RELEASE UNPAID COUPON RESERVATION
//
// A terminally failed UPI attempt only releases a coupon reservation when
// this exact order has a persisted CouponRedemption. That redemption is the
// source of truth for whether this order actually consumed coupon usage.
// ============================================================

export const releaseCouponReservationForFailedOrder = async (
  session: mongoose.ClientSession,
  order: InstanceType<typeof Order>,
) => {
  if (!order.customerId || !order.coupon?.couponId) {
    return;
  }

  const couponId = order.coupon.couponId;
  const customerId = order.customerId;

  const redemption = await CouponRedemption.findOne({
    couponId,
    customerId,
    orderId: order._id,
  }).session(session);

  if (!redemption) {
    return;
  }

  await CustomerCoupon.updateOne(
    {
      _id: couponId,
      usedCount: { $gt: 0 },
    },
    { $inc: { usedCount: -1 } },
    { session },
  );

  await CouponRedemption.deleteOne({
    _id: redemption._id,
  }).session(session);

  const usage = await CouponUsage.findOne({
    couponId,
    customerId,
  }).session(session);

  if (!usage) {
    return;
  }

  usage.usedCount = Math.max(0, usage.usedCount - 1);

  const latestRemainingRedemption = await CouponRedemption.findOne({
    couponId,
    customerId,
  })
    .sort({ createdAt: -1, _id: -1 })
    .session(session);

  if (latestRemainingRedemption) {
    usage.lastOrderId = latestRemainingRedemption.orderReference;
    usage.lastUsedAt = latestRemainingRedemption.createdAt;
  } else {
    usage.lastOrderId = undefined;
    usage.lastUsedAt = undefined;
  }

  await usage.save({ session });
};

export const createCoupon = async (data: {
  code: string;
  name: string;
  type: "new_user" | "normal";
  outletId?: string | null;
  selectedProducts?: string[];
  selectedCategories?: string[];
  excludedItems?: { products?: string[]; categories?: string[] };
  discountType: "flat" | "percentage";
  discountValue: number;
  minOrderValue: number;
  maxDiscount?: number | null;
  startAt: Date;
  endAt: Date;
  active?: boolean;
  totalUsageLimit?: number | null;
  perCustomerLimit?: number;
  restoresOnCancellation?: boolean;
}) => {
  const code = normalizeCode(data.code);
  if (!code) throw new Error("Coupon code is required");
  if (!data.name.trim()) throw new Error("Coupon name is required");
  if (data.discountValue <= 0) throw new Error("Discount value must be greater than 0");
  if (data.discountType === "percentage" && data.discountValue > 100) {
    throw new Error("Percentage discount cannot exceed 100");
  }
  if (data.minOrderValue < 0) throw new Error("Minimum order value cannot be negative");
  if (data.startAt >= data.endAt) throw new Error("Start date must be before end date");
  if (data.type === "new_user" && (data.perCustomerLimit ?? 1) !== 1) {
    throw new Error("New-user coupons can only be used once per customer");
  }

  return CustomerCoupon.create({
    ...data,
    code,
    name: data.name.trim(),
    outletId: data.outletId ? toObjectId(data.outletId) : null,
    active: data.active ?? true,
    perCustomerLimit: data.type === "new_user" ? 1 : data.perCustomerLimit ?? 1,
    restoresOnCancellation: data.restoresOnCancellation ?? false,
  });
};


