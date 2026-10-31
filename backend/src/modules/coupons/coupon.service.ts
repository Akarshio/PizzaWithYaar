import mongoose from "mongoose";

import { hasActualCustomerOrder } from "../orders/customer-order-eligibility.service.js";
import { Order } from "../orders/order.model.js";
import { CustomerCoupon } from "./customerCoupon.model.js";
import { CouponUsage } from "./couponUsage.model.js";
import { CouponRedemption } from "./couponRedemption.model.js";
import {
  CouponCampaignCustomerUsage,
  CouponCampaignUsage,
} from "./couponCampaignUsage.model.js";
import { AddOn } from "../menu/addon.model.js";
import { MenuItem } from "../menu/menu.model.js";
import {
  assertCampaignUsageEligible,
  assertGlobalCouponCartProductKeysResolved,
  calculateCouponDiscount,
  couponAppliesToOutlet,
  effectiveCampaignLimit,
  getCouponEligibleSubtotal,
  getCouponScopeConflict,
  normalizeCouponCode,
  resolveCouponByOutlet,
  type CouponRuleTargetItem,
} from "./coupon.rules.js";
import { assertGlobalProductCoverageForOutlet, assertGlobalProductCoverageForActivation } from "../menu/globalProductCoverage.service.js";
import { acquireCouponCodeScopeLocks, ensureCouponCodeScopeLocks } from "./couponScopeProtection.service.js";

export interface CouponPricingContext {
  coupon: InstanceType<typeof CustomerCoupon>;
  couponDiscount: number;
  subtotal: number;
  eligibleSubtotal: number;
}

export type CouponTargetItem = CouponRuleTargetItem & {
  itemId: mongoose.Types.ObjectId | string;
};

export type CouponCartInputItem = {
  itemId: string;
  itemName?: string;
  variant: string;
  quantity: number;
  addons?: { name: string; quantity?: number }[];
};

const toObjectId = (value: string): mongoose.Types.ObjectId => {
  if (!mongoose.isValidObjectId(value)) throw new Error("Invalid ID");
  return new mongoose.Types.ObjectId(value);
};

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const hasPreviousCustomerOrder = async (
  customerId: mongoose.Types.ObjectId,
  excludedOrderId?: mongoose.Types.ObjectId,
  session?: mongoose.ClientSession,
): Promise<boolean> =>
  hasActualCustomerOrder(customerId, excludedOrderId, session);

const campaignIdOf = (coupon: InstanceType<typeof CustomerCoupon>) =>
  coupon.campaignId ?? coupon._id;

const findCampaignCoupons = async (
  campaignId: mongoose.Types.ObjectId,
  session?: mongoose.ClientSession,
) => {
  const query = CustomerCoupon.find({
    $or: [
      { campaignId },
      // Compatibility during rolling deployment; the reconciliation migration
      // backfills this legacy document to campaignId=_id before release.
      { _id: campaignId, campaignId: { $exists: false } },
    ],
  });
  if (session) query.session(session);
  const coupons = await query;
  if (!coupons.length) throw new Error("Coupon campaign configuration was not found");
  return coupons;
};

const selectCoupon = async (
  code: string,
  outletId: mongoose.Types.ObjectId,
  session?: mongoose.ClientSession,
): Promise<InstanceType<typeof CustomerCoupon> | null> => {
  const normalizedCode = normalizeCouponCode(code);
  const exactQuery = CustomerCoupon.findOne({ code: normalizedCode, outletId });
  if (session) exactQuery.session(session);
  const exact = await exactQuery;
  if (exact) {
    // An exact persisted outlet configuration keeps precedence. A malformed
    // scope/outlet pair is rejected instead of falling through to a global coupon.
    return couponAppliesToOutlet(exact, outletId) ? exact : null;
  }

  // Legacy null-outlet coupons retain their global fallback behavior; new
  // all-outlet coupons are also resolved here for every existing/future outlet.
  const globalQuery = CustomerCoupon.findOne({
    code: normalizedCode,
    $or: [{ outletId: null }, { outletId: { $exists: false } }],
  });
  if (session) globalQuery.session(session);
  const global = await globalQuery;
  return global && couponAppliesToOutlet(global, outletId) ? global : null;
};

const resolveCampaignState = async (
  coupon: InstanceType<typeof CustomerCoupon>,
  customerId: mongoose.Types.ObjectId,
  session?: mongoose.ClientSession,
) => {
  const campaignId = campaignIdOf(coupon);
  const configs = await findCampaignCoupons(campaignId, session);
  const totalUsageLimit = effectiveCampaignLimit(configs.map((item) => item.totalUsageLimit));
  // The legacy schema's default is one use per customer. Do not reinterpret a
  // missing/null legacy field as unlimited during a campaign split.
  const perCustomerLimit = effectiveCampaignLimit(configs.map((item) => item.perCustomerLimit ?? 1));

  const usageQuery = CouponCampaignUsage.findById(campaignId);
  if (session) usageQuery.session(session);
  const aggregateUsage = await usageQuery;
  if (!aggregateUsage) {
    // Never synthesize a zero counter for a historical campaign. The migration
    // must reconcile its successful redemptions before this backend is enabled.
    throw new Error("Coupon campaign usage is not reconciled; redemption is temporarily unavailable");
  }

  const customerUsageQuery = CouponCampaignCustomerUsage.findOne({ campaignId, customerId });
  if (session) customerUsageQuery.session(session);
  let customerUsage = await customerUsageQuery;

  if (!customerUsage) {
    const couponIds = configs.map((config) => config._id);
    // Execute sequentially when called inside the order transaction; parallel
    // operations on a MongoDB transaction session are unsupported.
    const legacyUsage = await CouponUsage.findOne({
      couponId: { $in: couponIds }, customerId, usedCount: { $gt: 0 },
    }).session(session ?? null);
    const historicalRedemption = await CouponRedemption.findOne({
      couponId: { $in: couponIds }, customerId,
    }).session(session ?? null);
    if (legacyUsage || historicalRedemption) {
      throw new Error("Customer campaign usage is not reconciled; redemption is temporarily unavailable");
    }
    customerUsage = null;
  }

  return {
    campaignId,
    configs,
    totalUsageLimit,
    perCustomerLimit,
    usedCount: aggregateUsage.usedCount,
    customerUsedCount: customerUsage?.usedCount ?? 0,
    customerUsage,
  };
};

const assertCouponEligibility = async (
  coupon: InstanceType<typeof CustomerCoupon>,
  customerId: mongoose.Types.ObjectId,
  outletId: mongoose.Types.ObjectId,
  subtotal: number,
  options: { session?: mongoose.ClientSession; skipMinimumOrder?: boolean; excludedOrderId?: mongoose.Types.ObjectId } = {},
): Promise<void> => {
  const now = new Date();

  if (!coupon.active) throw new Error("Coupon is inactive");
  if (now < coupon.startAt || now > coupon.endAt) throw new Error("Coupon is not valid right now");
  if (!couponAppliesToOutlet(coupon, outletId)) {
    throw new Error("Coupon is not valid for this outlet");
  }
  if (!options.skipMinimumOrder && subtotal < coupon.minOrderValue) {
    throw new Error(`Minimum order value for this coupon is ₹${coupon.minOrderValue}`);
  }

  const campaign = await resolveCampaignState(coupon, customerId, options.session);
  assertCampaignUsageEligible(campaign);

  if (coupon.type === "new_user") {
    if (campaign.customerUsedCount > 0) throw new Error("This new-user coupon has already been used");
    if (await hasPreviousCustomerOrder(customerId, options.excludedOrderId, options.session)) {
      throw new Error("This coupon is only for your first order");
    }
  }
};

/**
 * Resolves cart items using server-owned MenuItem/AddOn records. No client price,
 * category, item total, product name, or claimed eligibility is trusted.
 */
export const resolveCouponCart = async (
  outletId: string,
  inputItems: CouponCartInputItem[],
): Promise<{ subtotal: number; items: CouponTargetItem[] }> => {
  const outletObjectId = toObjectId(outletId);
  if (!Array.isArray(inputItems) || inputItems.length === 0) {
    throw new Error("Cart items are required to validate a coupon");
  }

  const items: CouponTargetItem[] = [];
  let subtotal = 0;

  for (const input of inputItems) {
    if (!mongoose.isValidObjectId(input.itemId)) throw new Error("Invalid cart product ID");
    if (!Number.isInteger(input.quantity) || input.quantity < 1) throw new Error("Cart item quantity must be at least 1");
    if (typeof input.variant !== "string" || !input.variant.trim()) throw new Error("Cart item variant is required");

    const menuItem = await MenuItem.findOne({
      _id: toObjectId(input.itemId),
      outletId: outletObjectId,
      active: true,
    });
    if (!menuItem) throw new Error("One or more cart products are unavailable at the selected outlet");

    const variant = menuItem.variants.find((item) =>
      item.active !== false && item.name.trim().toLowerCase() === input.variant.trim().toLowerCase(),
    );
    if (!variant) throw new Error(`Variant "${input.variant}" is no longer available for "${menuItem.name}"`);

    let addonsTotal = 0;
    const configuredItemAddons = Array.isArray(menuItem.addOns) ? menuItem.addOns : [];
    const hasConfiguredItemAddons = configuredItemAddons.length > 0;
    for (const inputAddon of input.addons ?? []) {
      const name = typeof inputAddon.name === "string" ? inputAddon.name.trim() : "";
      const addonQuantity = inputAddon.quantity ?? 1;
      if (!name || !Number.isInteger(addonQuantity) || addonQuantity < 1) {
        throw new Error("Invalid cart add-on");
      }
      const configured = configuredItemAddons.find((item) =>
        item.active !== false && item.name.trim().toLowerCase() === name.toLowerCase(),
      );
      if (hasConfiguredItemAddons && !configured) {
        throw new Error(`Add-on "${name}" is not available for "${menuItem.name}"`);
      }
      const addon = await AddOn.findOne({
        outletId: outletObjectId,
        name: { $regex: `^${escapeRegex(name)}$`, $options: "i" },
        active: true,
      });
      if (!addon) throw new Error(`Add-on "${name}" is no longer available at the selected outlet`);
      const variantKey = variant.name.trim().toLowerCase() as keyof typeof addon.prices;
      const addonPrice = addon.prices[variantKey];
      if (addonPrice === undefined || !Number.isFinite(addonPrice) || addonPrice < 0) {
        throw new Error(`Add-on "${name}" is not available for variant "${variant.name}"`);
      }
      addonsTotal += addonPrice * addonQuantity;
    }

    const itemTotal = (variant.price + addonsTotal) * input.quantity;
    if (!Number.isFinite(itemTotal) || itemTotal < 0) throw new Error("Cart total is invalid");
    items.push({ itemId: menuItem._id, productKey: menuItem.globalProductKey ?? null, category: menuItem.category, itemTotal });
    subtotal += itemTotal;
  }

  return { subtotal, items };
};

const getCouponCandidatesForOutlet = async (
  outletId: mongoose.Types.ObjectId,
  now: Date,
) => {
  const allOutletCandidates = await CustomerCoupon.find({
    $or: [
      { outletId },
      { outletId: null },
      { outletId: { $exists: false } },
    ],
  }).sort({ createdAt: -1 });

  const codes = [...new Set(allOutletCandidates.map((coupon) => normalizeCouponCode(coupon.code)))];
  const chosen = codes
    .map((code) => resolveCouponByOutlet(allOutletCandidates, code, outletId.toString()))
    .filter((coupon): coupon is InstanceType<typeof CustomerCoupon> => coupon !== null);

  return chosen.filter((coupon) =>
    coupon.active && coupon.startAt <= now && coupon.endAt >= now && coupon.showInCouponList !== false,
  );
};

export const getHomeCoupons = async (customerId: string, outletId: string) => {
  const customerObjectId = toObjectId(customerId);
  const outletObjectId = toObjectId(outletId);
  const now = new Date();
  const coupons = await getCouponCandidatesForOutlet(outletObjectId, now);
  const results = [];

  for (const coupon of coupons) {
    try {
      await assertGlobalProductCoverageForOutlet(coupon, outletObjectId);
      await assertCouponEligibility(coupon, customerObjectId, outletObjectId, 0, { skipMinimumOrder: true });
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
      // Not eligible coupons are intentionally omitted from the home list.
    }
  }
  return results;
};

export const getAvailableCoupons = async (
  customerId: string,
  outletId: string,
  subtotal: number,
  items: CouponTargetItem[],
) => {
  const customerObjectId = toObjectId(customerId);
  const outletObjectId = toObjectId(outletId);
  const now = new Date();
  const coupons = await getCouponCandidatesForOutlet(outletObjectId, now);
  const results = [];

  for (const coupon of coupons) {
    try {
      await assertGlobalProductCoverageForOutlet(coupon, outletObjectId);
      assertGlobalCouponCartProductKeysResolved(coupon, items);
      await assertCouponEligibility(coupon, customerObjectId, outletObjectId, subtotal);
      const eligibleSubtotal = getCouponEligibleSubtotal(coupon, items);
      const estimatedDiscount = calculateCouponDiscount(coupon, eligibleSubtotal);
      if (eligibleSubtotal <= 0 || estimatedDiscount <= 0) continue;
      results.push({
        id: coupon._id,
        code: coupon.code,
        name: coupon.name,
        type: coupon.type,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
        maxDiscount: coupon.maxDiscount ?? null,
        minOrderValue: coupon.minOrderValue,
        estimatedDiscount,
        eligibleSubtotal,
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
  items: CouponTargetItem[],
): Promise<CouponPricingContext> => {
  if (!Number.isFinite(subtotal) || subtotal < 0) throw new Error("Invalid subtotal");
  const normalizedCode = normalizeCouponCode(code);
  if (!normalizedCode) throw new Error("Coupon code is required");

  const customerObjectId = toObjectId(customerId);
  const outletObjectId = toObjectId(outletId);
  const coupon = await selectCoupon(normalizedCode, outletObjectId);
  if (!coupon) throw new Error("Invalid coupon code");

  await assertGlobalProductCoverageForOutlet(coupon, outletObjectId);
  assertGlobalCouponCartProductKeysResolved(coupon, items);
  await assertCouponEligibility(coupon, customerObjectId, outletObjectId, subtotal);
  const eligibleSubtotal = getCouponEligibleSubtotal(coupon, items);
  if (eligibleSubtotal <= 0) throw new Error("This coupon does not apply to any available items in your cart");
  const couponDiscount = calculateCouponDiscount(coupon, eligibleSubtotal);
  if (couponDiscount <= 0) throw new Error("This coupon does not provide a discount for the current cart");

  return { coupon, couponDiscount, subtotal, eligibleSubtotal };
};

export const claimCouponForOrder = async (
  session: mongoose.ClientSession,
  data: {
    customerId: mongoose.Types.ObjectId;
    outletId: mongoose.Types.ObjectId;
    subtotal: number;
    couponCode: string;
    expectedCouponId: mongoose.Types.ObjectId;
    items: CouponTargetItem[];
    discount: number;
    orderId: mongoose.Types.ObjectId;
    orderReference: string;
  },
) => {
  const code = normalizeCouponCode(data.couponCode);
  const coupon = await selectCoupon(code, data.outletId, session);
  if (!coupon || coupon._id.toString() !== data.expectedCouponId.toString()) {
    throw new Error("Coupon configuration changed during checkout; please revalidate your cart");
  }

  const duplicateRedemption = await CouponRedemption.findOne({
    couponId: coupon._id,
    orderId: data.orderId,
  }).session(session);
  if (duplicateRedemption) {
    if (duplicateRedemption.customerId.toString() !== data.customerId.toString()) {
      throw new Error("Coupon redemption order/customer mismatch");
    }
    return coupon;
  }

  await assertGlobalProductCoverageForOutlet(coupon, data.outletId, session);
  assertGlobalCouponCartProductKeysResolved(coupon, data.items);
  await assertCouponEligibility(coupon, data.customerId, data.outletId, data.subtotal, {
    session,
    excludedOrderId: data.orderId,
  });
  const eligibleSubtotal = getCouponEligibleSubtotal(coupon, data.items);
  const recomputedDiscount = calculateCouponDiscount(coupon, eligibleSubtotal);
  if (eligibleSubtotal <= 0 || recomputedDiscount <= 0 || Math.abs(recomputedDiscount - data.discount) > 0.01) {
    throw new Error("Coupon benefit changed during checkout; please revalidate your cart");
  }

  const campaign = await resolveCampaignState(coupon, data.customerId, session);
  const capFilter: Record<string, unknown> = { _id: campaign.campaignId };
  if (campaign.totalUsageLimit !== null) capFilter.usedCount = { $lt: campaign.totalUsageLimit };
  const claimedCampaign = await CouponCampaignUsage.findOneAndUpdate(
    capFilter,
    { $inc: { usedCount: 1 } },
    { new: true, session },
  );
  if (!claimedCampaign) {
    throw new Error(campaign.totalUsageLimit === null
      ? "Coupon campaign usage is not reconciled; redemption is temporarily unavailable"
      : "Coupon campaign usage limit has been reached");
  }

  // Atomically enforce the customer cap across every outlet config in the campaign.
  await CouponCampaignCustomerUsage.updateOne(
    { campaignId: campaign.campaignId, customerId: data.customerId },
    { $setOnInsert: { usedCount: 0 } },
    { upsert: true, session },
  );
  const claimedCustomerUsage = await CouponCampaignCustomerUsage.findOneAndUpdate(
    {
      campaignId: campaign.campaignId,
      customerId: data.customerId,
      usedCount: { $lt: campaign.perCustomerLimit },
    },
    {
      $inc: { usedCount: 1 },
      $set: { lastOrderId: data.orderReference, lastUsedAt: new Date() },
    },
    { new: true, session },
  );
  if (!claimedCustomerUsage) {
    throw new Error("You have already used this coupon the maximum number of times for this campaign");
  }

  const claimedCoupon = await CustomerCoupon.findOneAndUpdate(
    {
      _id: coupon._id,
      active: true,
      startAt: { $lte: new Date() },
      endAt: { $gte: new Date() },
    },
    { $inc: { usedCount: 1 } },
    { new: true, session },
  );
  if (!claimedCoupon) throw new Error("Coupon is no longer valid");

  const existingUsage = await CouponUsage.findOne({
    couponId: coupon._id,
    customerId: data.customerId,
  }).session(session);

  if (existingUsage) {
    existingUsage.usedCount += 1;
    existingUsage.lastOrderId = data.orderReference;
    existingUsage.lastUsedAt = new Date();
    await existingUsage.save({ session });
  } else {
    await CouponUsage.create([{
      couponId: coupon._id,
      customerId: data.customerId,
      usedCount: 1,
      lastOrderId: data.orderReference,
      lastUsedAt: new Date(),
    }], { session });
  }

  await CouponRedemption.create([{
    couponId: coupon._id,
    customerId: data.customerId,
    orderId: data.orderId,
    orderReference: data.orderReference,
    code: coupon.code,
    discount: recomputedDiscount,
  }], { session });

  return claimedCoupon;
};

// Keep the existing usage-release policy: only a persisted redemption for this
// exact order can release its use (e.g. a terminal failed UPI attempt).
export const releaseCouponReservationForFailedOrder = async (
  session: mongoose.ClientSession,
  order: InstanceType<typeof Order>,
) => {
  if (!order.customerId || !order.coupon?.couponId) return;

  const couponId = order.coupon.couponId;
  const customerId = order.customerId;
  const redemption = await CouponRedemption.findOne({ couponId, customerId, orderId: order._id }).session(session);
  if (!redemption) return;

  const coupon = await CustomerCoupon.findById(couponId).session(session);
  if (!coupon) throw new Error("Cannot release coupon use: coupon configuration is missing");
  const campaignId = campaignIdOf(coupon);
  const campaignUsage = await CouponCampaignUsage.findOneAndUpdate(
    { _id: campaignId, usedCount: { $gt: 0 } },
    { $inc: { usedCount: -1 } },
    { new: true, session },
  );
  if (!campaignUsage) throw new Error("Cannot release coupon use: campaign counter needs reconciliation");
  const campaignCustomerUsage = await CouponCampaignCustomerUsage.findOneAndUpdate(
    { campaignId, customerId, usedCount: { $gt: 0 } },
    { $inc: { usedCount: -1 } },
    { new: true, session },
  );
  if (!campaignCustomerUsage) throw new Error("Cannot release coupon use: customer campaign counter needs reconciliation");

  const releasedCoupon = await CustomerCoupon.findOneAndUpdate(
    { _id: couponId, usedCount: { $gt: 0 } },
    { $inc: { usedCount: -1 } },
    { new: true, session },
  );
  if (!releasedCoupon) throw new Error("Cannot release coupon use: coupon counter needs reconciliation");
  await CouponRedemption.deleteOne({ _id: redemption._id }).session(session);

  const usage = await CouponUsage.findOne({ couponId, customerId }).session(session);
  if (!usage || usage.usedCount < 1) {
    throw new Error("Cannot release coupon use: customer counter needs reconciliation");
  }
  usage.usedCount -= 1;
  const latestRemainingRedemption = await CouponRedemption.findOne({ couponId, customerId })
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

  const campaignCoupons = await findCampaignCoupons(campaignId, session);
  const campaignCouponIds = campaignCoupons.map((item) => item._id);
  const latestForCampaign = await CouponRedemption.findOne({
    couponId: { $in: campaignCouponIds },
    customerId,
  }).sort({ createdAt: -1, _id: -1 }).session(session);
  if (latestForCampaign) {
    campaignCustomerUsage.lastOrderId = latestForCampaign.orderReference;
    campaignCustomerUsage.lastUsedAt = latestForCampaign.createdAt;
  } else {
    campaignCustomerUsage.lastOrderId = undefined;
    campaignCustomerUsage.lastUsedAt = undefined;
  }
  await campaignCustomerUsage.save({ session });
};

export const createCoupon = async (data: {
  code: string;
  name: string;
  type: "new_user" | "normal";
  outletId?: string | null;
  scope?: "specific_outlet" | "all_outlets";
  campaignId?: string | null;
  selectedProducts?: string[];
  selectedProductKeys?: string[];
  excludedProductKeys?: string[];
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
  const code = normalizeCouponCode(data.code);
  if (!code) throw new Error("Coupon code is required");
  if (!data.name.trim()) throw new Error("Coupon name is required");
  if (data.discountValue <= 0) throw new Error("Discount value must be greater than 0");
  if (data.discountType === "percentage" && data.discountValue > 100) throw new Error("Percentage discount cannot exceed 100");
  if (data.minOrderValue < 0) throw new Error("Minimum order value cannot be negative");
  if (data.startAt >= data.endAt) throw new Error("Start date must be before end date");
  if (data.type === "new_user" && (data.perCustomerLimit ?? 1) !== 1) throw new Error("New-user coupons can only be used once per customer");

  const outletId = data.outletId ? toObjectId(data.outletId) : null;
  const scope = data.scope ?? (outletId ? "specific_outlet" : "all_outlets");
  if (scope === "specific_outlet" && !outletId) throw new Error("Specific Outlet coupons require an outlet");
  if (scope === "all_outlets" && outletId) throw new Error("All Outlets coupons cannot be associated with a single outlet");
  if (scope === "all_outlets" && ((data.selectedProducts?.length ?? 0) > 0 || (data.excludedItems?.products?.length ?? 0) > 0)) {
    throw new Error("All Outlets product targeting must use shared global product keys, not outlet-specific product IDs");
  }
  if (scope === "all_outlets" && data.active !== false) {
    await assertGlobalProductCoverageForActivation(
      code,
      data.selectedProductKeys ?? [],
      data.excludedProductKeys ?? [],
      data.selectedProducts ?? [],
      data.excludedItems?.products ?? [],
    );
  }

  const normalizedCodes = await ensureCouponCodeScopeLocks([code]);
  const requestedCampaignId = data.campaignId ? toObjectId(data.campaignId) : null;
  const generatedCampaignId = new mongoose.Types.ObjectId();
  const session = await mongoose.startSession();
  let createdCoupon: InstanceType<typeof CustomerCoupon> | null = null;
  try {
    await session.withTransaction(async () => {
      await acquireCouponCodeScopeLocks(session, normalizedCodes);

      const sameCodeQuery = CustomerCoupon.find({ code: { $regex: `^${escapeRegex(code)}$`, $options: "i" } })
        .select("code scope outletId").session(session).lean();
      const sameCodeConfigs = await sameCodeQuery;
      const conflict = getCouponScopeConflict(sameCodeConfigs, code, scope, outletId);
      if (conflict) throw new Error(conflict);

      let campaignId = requestedCampaignId ?? generatedCampaignId;
      let hasExistingCampaignConfigs = false;
      if (!requestedCampaignId && scope === "specific_outlet") {
        const legacyGlobalQuery = CustomerCoupon.findOne({
          code: { $regex: `^${escapeRegex(code)}$`, $options: "i" },
          $or: [{ outletId: null }, { outletId: { $exists: false } }],
        }).session(session);
        const legacyGlobal = await legacyGlobalQuery;
        if (legacyGlobal) {
          campaignId = legacyGlobal.campaignId ?? legacyGlobal._id;
          hasExistingCampaignConfigs = true;
        }
      }
      if (requestedCampaignId) {
        const configs = await findCampaignCoupons(requestedCampaignId, session);
        if (configs.some((item) => normalizeCouponCode(item.code) !== code)) {
          throw new Error("Shared campaign must use the same normalized coupon code");
        }
        hasExistingCampaignConfigs = configs.length > 0;
        const usage = await CouponCampaignUsage.findById(requestedCampaignId).session(session);
        if (!usage) throw new Error("Shared campaign usage is not reconciled; refusing to initialize its counter to zero");
      }

      const usageQuery = CouponCampaignUsage.findById(campaignId).session(session);
      const currentUsage = await usageQuery;
      if (!currentUsage) {
        if (hasExistingCampaignConfigs) {
          throw new Error("Existing coupon campaign usage is not reconciled; refusing to initialize its counter to zero");
        }
        await CouponCampaignUsage.create([{ _id: campaignId, usedCount: 0 }], { session });
      }
      const created = await CustomerCoupon.create([{
        ...data,
        code,
        name: data.name.trim(),
        outletId,
        scope,
        campaignId,
        active: data.active ?? true,
        perCustomerLimit: data.type === "new_user" ? 1 : data.perCustomerLimit ?? 1,
        restoresOnCancellation: data.restoresOnCancellation ?? false,
      }], { session });
      createdCoupon = created[0] ?? null;
    });
  } finally {
    await session.endSession();
  }
  if (!createdCoupon) throw new Error("Failed to create customer coupon");
  return createdCoupon;
};
