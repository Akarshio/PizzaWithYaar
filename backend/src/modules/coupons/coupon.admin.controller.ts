import type { Response } from "express";
import mongoose from "mongoose";
import type { AuthenticatedAdminRequest } from "../admin/adminAuth.middleware.js";
import { CustomerCoupon, type CustomerCouponType, type CustomerCouponDiscountType } from "./customerCoupon.model.js";
import { MenuItem } from "../menu/menu.model.js";
import { CouponUsage } from "./couponUsage.model.js";
import { CouponRedemption } from "./couponRedemption.model.js";
import { CouponCampaignCustomerUsage, CouponCampaignUsage } from "./couponCampaignUsage.model.js";
import { effectiveCampaignLimit, normalizeCouponCampaignSelection } from "./coupon.rules.js";
import { sendCustomerCouponPush, type CustomerCouponPushAudience, type CustomerCouponPushSegment } from "../coupons/coupon.push.service.js";

const normalizeCode = (value: unknown) => String(value ?? "").trim().toUpperCase();
const toObjectId = (
  value: unknown,
  fieldLabel: "outlet" | "campaign",
): mongoose.Types.ObjectId | null => {
  if (value === null || value === undefined || value === "") return null;
  const text = String(value).trim();
  if (!mongoose.isValidObjectId(text)) throw new Error(`Invalid ${fieldLabel} ID`);
  return new mongoose.Types.ObjectId(text);
};

const normalizeObjectIdArray = (
  value: unknown,
  fieldLabel: string,
): mongoose.Types.ObjectId[] => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error(`${fieldLabel} must be an array`);

  const normalized = new Map<string, mongoose.Types.ObjectId>();
  for (const item of value) {
    const text = item instanceof mongoose.Types.ObjectId
      ? item.toString()
      : typeof item === "string"
        ? item.trim()
        : "";

    // Empty form entries are harmless; non-empty IDs must be valid ObjectIds.
    if (!text) {
      if (item === "" || item === null || item === undefined) continue;
      throw new Error(`Invalid ${fieldLabel.toLowerCase()} ID`);
    }
    if (!mongoose.isValidObjectId(text)) {
      throw new Error(`Invalid ${fieldLabel.toLowerCase()} ID`);
    }

    const id = new mongoose.Types.ObjectId(text);
    normalized.set(id.toString(), id);
  }

  return [...normalized.values()];
};

const normalizeStringArray = (
  value: unknown,
  fieldLabel: string,
): string[] => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error(`${fieldLabel} must be an array`);

  const normalized = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") {
      throw new Error(`${fieldLabel} must contain only strings`);
    }
    const text = item.trim();
    if (text) normalized.add(text);
  }
  return [...normalized];
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const normalizePayload = (body: Record<string, unknown>): {
  code: string;
  name: string;
  type: CustomerCouponType;
  discountType: CustomerCouponDiscountType;
  discountValue: number;
  minOrderValue: number;
  maxDiscount: number | null;
  startAt: Date;
  endAt: Date;
  totalUsageLimit: number | null;
  perCustomerLimit: number;
  outletId: mongoose.Types.ObjectId | null;
  campaignId: mongoose.Types.ObjectId | null;
  selectedProducts: mongoose.Types.ObjectId[];
  selectedCategories: string[];
  excludedItems: {
    products: mongoose.Types.ObjectId[];
    categories: string[];
  };
  active: boolean;
  showInCouponList: boolean;
  restoresOnCancellation: boolean;
  pushNotificationEnabled: boolean;
  pushNotificationTitle: string | null;
  pushNotificationBody: string | null;
} => {
  const code = normalizeCode(body.code);
  const name = String(body.name ?? "").trim();
  const type = body.type === "new_user" || body.type === "normal" ? body.type : null;
  const discountType = body.discountType === "flat" || body.discountType === "percentage" ? body.discountType : null;
  const discountValue = Number(body.discountValue);
  const minOrderValue = Number(body.minOrderValue);
  const maxDiscount = body.maxDiscount === null || body.maxDiscount === undefined || body.maxDiscount === "" ? null : Number(body.maxDiscount);
  const startAt = new Date(String(body.startAt ?? ""));
  const endAt = new Date(String(body.endAt ?? ""));
  const totalUsageLimit = body.totalUsageLimit === null || body.totalUsageLimit === undefined || body.totalUsageLimit === "" ? null : Number(body.totalUsageLimit);
  const perCustomerLimit = Number(body.perCustomerLimit ?? 1);
  const pushNotificationEnabled = body.pushNotificationEnabled === undefined ? false : Boolean(body.pushNotificationEnabled);
  const pushNotificationTitle = body.pushNotificationTitle === undefined || body.pushNotificationTitle === null || body.pushNotificationTitle === "" ? null : String(body.pushNotificationTitle).trim();
  const pushNotificationBody = body.pushNotificationBody === undefined || body.pushNotificationBody === null || body.pushNotificationBody === "" ? null : String(body.pushNotificationBody).trim();
  const excludedItemsInput = body.excludedItems;
  if (excludedItemsInput !== undefined && excludedItemsInput !== null && !isRecord(excludedItemsInput)) {
    throw new Error("Excluded items must be an object");
  }
  const excludedItems = isRecord(excludedItemsInput) ? excludedItemsInput : {};
  const selectedProducts = normalizeObjectIdArray(body.selectedProducts, "Selected product");
  const selectedCategories = normalizeStringArray(body.selectedCategories, "Selected categories");
  const excludedProducts = normalizeObjectIdArray(excludedItems.products, "Excluded product");
  const excludedCategories = normalizeStringArray(excludedItems.categories, "Excluded categories");

  if (!code || !name) throw new Error("Coupon code and name are required");
  if (!type || !discountType) throw new Error("Valid coupon type and discount type are required");
  if (!Number.isFinite(discountValue) || discountValue <= 0) throw new Error("Discount value must be greater than 0");
  if (discountType === "percentage" && discountValue > 100) throw new Error("Percentage discount cannot exceed 100");
  if (!Number.isFinite(minOrderValue) || minOrderValue < 0) throw new Error("Minimum order value is invalid");
  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime()) || startAt >= endAt) throw new Error("Start and end dates are invalid");
  if (!Number.isFinite(perCustomerLimit) || perCustomerLimit < 1) throw new Error("Per-customer limit must be at least 1");
  if (type === "new_user" && perCustomerLimit !== 1) throw new Error("New-user coupons can only be used once per customer");
  if (maxDiscount !== null && (!Number.isFinite(maxDiscount) || maxDiscount < 0)) throw new Error("Max discount is invalid");
  if (totalUsageLimit !== null && (!Number.isFinite(totalUsageLimit) || totalUsageLimit < 1)) throw new Error("Total usage limit is invalid");
  if (pushNotificationTitle !== null && pushNotificationTitle.length > 80) throw new Error("Push notification title is too long");
  if (pushNotificationBody !== null && pushNotificationBody.length > 240) throw new Error("Push notification body is too long");

  return {
    code, name, type, discountType, discountValue, minOrderValue, maxDiscount, startAt, endAt,
    totalUsageLimit,
    perCustomerLimit,
    outletId: toObjectId(body.outletId, "outlet"),
    campaignId: toObjectId(body.campaignId, "campaign"),
    selectedProducts,
    selectedCategories,
    excludedItems: {
      products: excludedProducts,
      categories: excludedCategories,
    },
    active: body.active === undefined ? true : Boolean(body.active),
    showInCouponList: body.showInCouponList === undefined ? true : Boolean(body.showInCouponList),
    restoresOnCancellation: Boolean(body.restoresOnCancellation),
    pushNotificationEnabled,
    pushNotificationTitle,
    pushNotificationBody,
  };
};

const serialize = (coupon: InstanceType<typeof CustomerCoupon>) => ({
  id: coupon._id.toString(),
  campaignId: (coupon.campaignId ?? coupon._id).toString(),
  code: coupon.code, name: coupon.name, type: coupon.type, outletId: coupon.outletId?.toString() ?? null,
  selectedProducts: (coupon.selectedProducts ?? []).map((id) => id.toString()),
  selectedCategories: [...(coupon.selectedCategories ?? [])],
  excludedItems: {
    products: (coupon.excludedItems?.products ?? []).map((id) => id.toString()),
    categories: [...(coupon.excludedItems?.categories ?? [])],
  },
  discountType: coupon.discountType, discountValue: coupon.discountValue, minOrderValue: coupon.minOrderValue,
  maxDiscount: coupon.maxDiscount ?? null, startAt: coupon.startAt, endAt: coupon.endAt, active: coupon.active,
  showInCouponList: coupon.showInCouponList !== false,
  totalUsageLimit: coupon.totalUsageLimit ?? null, usedCount: coupon.usedCount, perCustomerLimit: coupon.perCustomerLimit,
  restoresOnCancellation: coupon.restoresOnCancellation,
  pushNotificationEnabled: coupon.pushNotificationEnabled === true,
  pushNotificationTitle: coupon.pushNotificationTitle ?? null,
  pushNotificationBody: coupon.pushNotificationBody ?? null,
  createdAt: coupon.createdAt, updatedAt: coupon.updatedAt,
});

/**
 * Admin reporting must use the canonical campaign aggregate, not the legacy
 * per-configuration usedCount. Batch reads avoid an N+1 query for the coupon table.
 * Missing aggregate data is surfaced as reconciliation-required; this path never
 * synthesizes a zero counter.
 */
const serializeManyWithCampaignUsage = async (
  coupons: InstanceType<typeof CustomerCoupon>[],
) => {
  if (!coupons.length) return [];

  const campaignIds = [...new Map(
    coupons.map((coupon) => {
      const campaignId = coupon.campaignId ?? coupon._id;
      return [campaignId.toString(), campaignId] as const;
    }),
  ).values()];

  const [usageRecords, campaignConfigs] = await Promise.all([
    CouponCampaignUsage.find({ _id: { $in: campaignIds } })
      .select("usedCount")
      .lean(),
    CustomerCoupon.find({
      $or: [
        { campaignId: { $in: campaignIds } },
        { _id: { $in: campaignIds }, campaignId: { $exists: false } },
      ],
    }).select("_id campaignId totalUsageLimit").lean(),
  ]);

  const usageByCampaign = new Map(
    usageRecords.map((usage) => [usage._id.toString(), Number(usage.usedCount)]),
  );
  const limitsByCampaign = new Map<string, Array<number | null | undefined>>();
  for (const config of campaignConfigs) {
    const campaignKey = (config.campaignId ?? config._id).toString();
    const limits = limitsByCampaign.get(campaignKey) ?? [];
    limits.push(config.totalUsageLimit);
    limitsByCampaign.set(campaignKey, limits);
  }

  return coupons.map((coupon) => {
    const campaignId = coupon.campaignId ?? coupon._id;
    const campaignKey = campaignId.toString();
    const usedCount = usageByCampaign.get(campaignKey);
    const campaignLimits = limitsByCampaign.get(campaignKey) ?? [];
    let campaignUsageLimit: number | null = null;
    let limitsValid = true;
    try {
      campaignUsageLimit = effectiveCampaignLimit(campaignLimits);
    } catch {
      // Do not make an invalid campaign cap look unlimited in the Admin UI.
      limitsValid = false;
    }

    return {
      ...serialize(coupon),
      campaignUsedCount: usedCount ?? null,
      campaignUsageLimit,
      campaignUsageReconciled: usedCount !== undefined && campaignLimits.length > 0 && limitsValid,
    };
  });
};

const serializeWithCampaignUsage = async (coupon: InstanceType<typeof CustomerCoupon>) =>
  (await serializeManyWithCampaignUsage([coupon]))[0];

class CouponAccessError extends Error {}
class CouponConflictError extends Error {}
class CouponNotFoundError extends Error {}

const assertCouponScope = (
  req: AuthenticatedAdminRequest,
  couponOutletId: mongoose.Types.ObjectId | null | undefined,
  operation: "read" | "mutate",
) => {
  if (req.admin?.role === "owner") return;
  const assignedOutletId = req.admin?.outletId;
  if (!assignedOutletId) throw new CouponAccessError("Manager has no assigned outlet");
  if (!couponOutletId) {
    if (operation === "mutate") throw new CouponAccessError("Only the owner can modify global coupons");
    return; // A global coupon is applicable to the manager's own outlet.
  }
  if (couponOutletId.toString() !== assignedOutletId) {
    throw new CouponAccessError("You are not authorized to access a coupon belonging to another outlet");
  }
};

const responseStatus = (error: unknown, fallback = 400) =>
  error instanceof CouponAccessError ? 403 : error instanceof CouponConflictError ? 409 : error instanceof CouponNotFoundError ? 404 : fallback;

const countOfCouponUsage = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0;

const validateOutletProductTargets = async (payload: {
  outletId: mongoose.Types.ObjectId | null;
  selectedProducts: mongoose.Types.ObjectId[];
  excludedItems: { products: mongoose.Types.ObjectId[]; categories: string[] };
}) => {
  if (!payload.outletId) return; // Keep legacy global coupon targeting compatible.
  const ids = [...new Set([
    ...payload.selectedProducts.map((id) => id.toString()),
    ...payload.excludedItems.products.map((id) => id.toString()),
  ])];
  if (!ids.length) return;
  const matches = await MenuItem.find({
    _id: { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) },
    outletId: payload.outletId,
  }).select("_id").lean();
  const found = new Set(matches.map((item) => item._id.toString()));
  const invalid = ids.filter((id) => !found.has(id));
  if (invalid.length) {
    throw new Error(`Selected/excluded product IDs must belong to this coupon's saved outlet. Invalid IDs: ${invalid.join(", ")}`);
  }
};

const resolveCampaignIdForCreate = async (
  code: string,
  outletId: mongoose.Types.ObjectId | null,
  requestedCampaignId: mongoose.Types.ObjectId | null,
  separateCampaign = false,
) => {
  const normalizedCode = normalizeCode(code);
  let campaignId = requestedCampaignId;
  if (!campaignId && outletId && !separateCampaign) {
    // Splitting a pre-existing global coupon into outlet configs inherits its
    // identity so past customer/campaign eligibility cannot be reset.
    const global = await CustomerCoupon.findOne({
      code: normalizedCode,
      $or: [{ outletId: null }, { outletId: { $exists: false } }],
    });
    if (global) campaignId = global.campaignId ?? global._id;
  }

  if (campaignId) {
    const linkedConfigs = await CustomerCoupon.find({
      $or: [
        { campaignId },
        { _id: campaignId, campaignId: { $exists: false } },
      ],
    });
    if (!linkedConfigs.length || linkedConfigs.some((item) => normalizeCode(item.code) !== normalizedCode)) {
      throw new Error("Shared campaign must reference an existing coupon campaign with the same normalized code");
    }
    const campaignUsage = await CouponCampaignUsage.findById(campaignId);
    if (!campaignUsage) throw new Error("Shared campaign usage is not reconciled; run the coupon reconciliation migration before adding this outlet");
    return campaignId;
  }

  return new mongoose.Types.ObjectId();
};

const ensureCampaignUsageForNewCampaign = async (
  campaignId: mongoose.Types.ObjectId,
  hasExistingConfigs: boolean,
  session?: mongoose.ClientSession,
) => {
  const query = CouponCampaignUsage.findById(campaignId);
  if (session) query.session(session);
  const existing = await query;
  if (existing) return;
  if (hasExistingConfigs) {
    throw new Error("Existing coupon campaign usage is not reconciled; refusing to initialize its counter to zero");
  }
  await CouponCampaignUsage.create([{ _id: campaignId, usedCount: 0 }], session ? { session } : undefined);
};

export const getAdminCustomerCouponsController = async (_req: AuthenticatedAdminRequest, res: Response) => {
  try {
    if (_req.admin?.role !== "owner" && !_req.admin?.outletId) {
      throw new CouponAccessError("Manager has no assigned outlet");
    }
    const filter = _req.admin?.role === "owner"
      ? {}
      : { $or: [{ outletId: _req.admin?.outletId }, { outletId: null }, { outletId: { $exists: false } }] };
    const coupons = await CustomerCoupon.find(filter).sort({ createdAt: -1 });
    res.json({ success: true, data: await serializeManyWithCampaignUsage(coupons) });
  } catch (error) {
    res.status(responseStatus(error, 500)).json({ success: false, message: error instanceof Error ? error.message : "Failed to load customer coupons" });
  }
};

export const getAdminCustomerCouponController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    if (!mongoose.isValidObjectId(String(req.params.id))) throw new Error("Invalid coupon ID");
    const coupon = await CustomerCoupon.findById(req.params.id);
    if (!coupon) { res.status(404).json({ success: false, message: "Customer coupon not found" }); return; }
    assertCouponScope(req, coupon.outletId, "read");
    res.json({ success: true, data: await serializeWithCampaignUsage(coupon) });
  } catch (error) {
    res.status(responseStatus(error)).json({ success: false, message: error instanceof Error ? error.message : "Failed to load customer coupon" });
  }
};

export const createAdminCustomerCouponController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    if (!req.admin) throw new CouponAccessError("Admin authentication required");
    const incoming = req.body ?? {};
    const campaignSelection = normalizeCouponCampaignSelection(
      incoming.campaignId,
      incoming.separateCampaign,
    );
    const trustedOutletId = req.admin.role === "owner"
      ? incoming.outletId
      : req.admin.outletId;
    if (req.admin.role !== "owner" && !req.admin.outletId) throw new CouponAccessError("Manager has no assigned outlet");
    const payload = normalizePayload({
      ...incoming,
      campaignId: campaignSelection.campaignId,
      outletId: trustedOutletId,
    });
    if (req.admin.role !== "owner" && !payload.outletId) throw new CouponAccessError("Managers cannot create global coupons");
    await validateOutletProductTargets(payload);
    const campaignId = await resolveCampaignIdForCreate(
      payload.code,
      payload.outletId,
      payload.campaignId,
      campaignSelection.separateCampaign,
    );
    const existingCampaignConfigs = await CustomerCoupon.find({ $or: [{ campaignId }, { _id: campaignId, campaignId: { $exists: false } }] });
    if (req.admin.role !== "owner") {
      for (const existingConfig of existingCampaignConfigs) {
        // A manager can create a local config sharing its own/global campaign,
        // but cannot bind it to a campaign that includes another outlet.
        assertCouponScope(req, existingConfig.outletId, "read");
      }
    }
    const session = await mongoose.startSession();
    let createdCoupon: InstanceType<typeof CustomerCoupon> | null = null;
    try {
      await session.withTransaction(async () => {
        await ensureCampaignUsageForNewCampaign(campaignId, existingCampaignConfigs.length > 0, session);
        const created = await CustomerCoupon.create([{ ...payload, campaignId }], { session });
        createdCoupon = created[0] ?? null;
        if (!createdCoupon) throw new Error("Failed to create customer coupon");
      });
    } finally {
      await session.endSession();
    }
    if (!createdCoupon) throw new Error("Failed to create customer coupon");
    res.status(201).json({ success: true, data: await serializeWithCampaignUsage(createdCoupon) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create customer coupon";
    res.status(responseStatus(error)).json({ success: false, message });
  }
};

export const updateAdminCustomerCouponController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    if (!mongoose.isValidObjectId(String(req.params.id))) throw new Error("Invalid coupon ID");
    const existing = await CustomerCoupon.findById(req.params.id);
    if (!existing) { res.status(404).json({ success: false, message: "Customer coupon not found" }); return; }
    assertCouponScope(req, existing.outletId, "mutate");
    const requestBody = req.body ?? {};
    const existingExcludedItems = isRecord(existing.excludedItems)
      ? existing.excludedItems
      : { products: [], categories: [] };
    const incomingExcludedItems = requestBody.excludedItems;
    const mergedExcludedItems = incomingExcludedItems === undefined
      ? existingExcludedItems
      : incomingExcludedItems === null
        ? { products: [], categories: [] }
        : isRecord(incomingExcludedItems)
          ? { ...existingExcludedItems, ...incomingExcludedItems }
          : incomingExcludedItems;
    const payload = normalizePayload({
      ...existing.toObject(),
      ...requestBody,
      // Persisted outlet and campaign identity are immutable on edit. Switching
      // the Admin selector or supplying IDs cannot move/reset this coupon.
      outletId: existing.outletId ?? null,
      campaignId: existing.campaignId ?? existing._id,
      // Merge nested targeting independently so an omitted exclusion field is
      // preserved, while an explicit empty array still clears that selection.
      excludedItems: mergedExcludedItems,
    });
    await validateOutletProductTargets(payload);
    if (normalizeCode(payload.code) !== normalizeCode(existing.code)) {
      const campaignId = existing.campaignId ?? existing._id;
      const [redeemCount, usageCount, campaignUsage, campaignCustomerUsageCount, siblingCount] = await Promise.all([
        CouponRedemption.countDocuments({ couponId: existing._id }),
        CouponUsage.countDocuments({ couponId: existing._id, usedCount: { $gt: 0 } }),
        CouponCampaignUsage.findById(campaignId),
        CouponCampaignCustomerUsage.countDocuments({ campaignId, usedCount: { $gt: 0 } }),
        CustomerCoupon.countDocuments({
          _id: { $ne: existing._id },
          $or: [{ campaignId }, { _id: campaignId, campaignId: { $exists: false } }],
        }),
      ]);
      if (siblingCount > 0) {
        throw new Error("A coupon code cannot be changed on one configuration of a shared campaign; create a separate campaign instead");
      }
      if (countOfCouponUsage(existing.usedCount) > 0 || redeemCount > 0 || usageCount > 0 || (campaignUsage?.usedCount ?? 0) > 0 || campaignCustomerUsageCount > 0) {
        throw new Error("A coupon code cannot be changed after its campaign has historical usage; create a separate campaign instead");
      }
    }
    Object.assign(existing, payload);
    await existing.save();
    res.json({ success: true, data: await serializeWithCampaignUsage(existing) });
  } catch (error) {
    res.status(responseStatus(error)).json({ success: false, message: error instanceof Error ? error.message : "Failed to update customer coupon" });
  }
};

export const toggleAdminCustomerCouponController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    if (!mongoose.isValidObjectId(String(req.params.id))) throw new Error("Invalid coupon ID");
    const coupon = await CustomerCoupon.findById(req.params.id);
    if (!coupon) { res.status(404).json({ success: false, message: "Customer coupon not found" }); return; }
    assertCouponScope(req, coupon.outletId, "mutate");
    coupon.active = req.body?.active === undefined ? !coupon.active : Boolean(req.body.active);
    await coupon.save();
    res.json({ success: true, data: await serializeWithCampaignUsage(coupon) });
  } catch (error) {
    res.status(responseStatus(error)).json({ success: false, message: error instanceof Error ? error.message : "Failed to toggle customer coupon" });
  }
};

export const deleteAdminCustomerCouponController = async (req: AuthenticatedAdminRequest, res: Response) => {
  let session: mongoose.ClientSession | null = null;
  try {
    if (!mongoose.isValidObjectId(String(req.params.id))) throw new Error("Invalid coupon ID");
    session = await mongoose.startSession();
    await session.withTransaction(async () => {
      const coupon = await CustomerCoupon.findById(req.params.id).session(session);
      if (!coupon) throw new CouponNotFoundError("Customer coupon not found");
      assertCouponScope(req, coupon.outletId, "mutate");
      const campaignId = coupon.campaignId ?? coupon._id;
      // Keep database operations sequential inside this transaction session.
      const redemptionCount = await CouponRedemption.countDocuments({ couponId: coupon._id }).session(session);
      const customerUsageCount = await CouponUsage.countDocuments({ couponId: coupon._id, usedCount: { $gt: 0 } }).session(session);
      const campaignUsage = await CouponCampaignUsage.findById(campaignId).session(session);
      const campaignCustomerUsageCount = await CouponCampaignCustomerUsage.countDocuments({ campaignId, usedCount: { $gt: 0 } }).session(session);
      if (redemptionCount > 0 || customerUsageCount > 0 || (campaignUsage?.usedCount ?? 0) > 0 || campaignCustomerUsageCount > 0) {
        throw new CouponConflictError("This coupon belongs to a campaign with historical usage and cannot be deleted. Disable it instead to preserve redemptions.");
      }

      // Take a write lock on the canonical campaign counter. Redemption claims
      // update this same row, so deletion cannot race a new campaign use after
      // checking that the campaign is unused.
      const lockedCampaignUsage = await CouponCampaignUsage.findOneAndUpdate(
        { _id: campaignId, usedCount: 0 },
        { $set: { updatedAt: new Date() } },
        { new: true, session },
      );
      if (!lockedCampaignUsage) {
        throw new CouponConflictError("Campaign usage is missing or changed during deletion; reconcile it before retrying.");
      }

      const siblingCount = await CustomerCoupon.countDocuments({
        _id: { $ne: coupon._id },
        $or: [{ campaignId }, { _id: campaignId, campaignId: { $exists: false } }],
      }).session(session);
      await CustomerCoupon.deleteOne({ _id: coupon._id }).session(session);
      if (siblingCount === 0) {
        // Do not leave an orphan zero-use aggregate for a campaign that no longer exists.
        await CouponCampaignUsage.deleteOne({ _id: campaignId, usedCount: 0 }).session(session);
        await CouponCampaignCustomerUsage.deleteMany({ campaignId, usedCount: 0 }).session(session);
      }
    });
    res.json({ success: true });
  } catch (error) {
    res.status(responseStatus(error)).json({ success: false, message: error instanceof Error ? error.message : "Failed to delete customer coupon" });
  } finally {
    if (session) await session.endSession();
  }
};

export const sendAdminCustomerCouponPushController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
) => {
  try {
    if (!mongoose.isValidObjectId(String(req.params.id))) {
      throw new Error("Invalid coupon ID");
    }

    const audience = req.body?.audience;
    const allowedAudiences: CustomerCouponPushAudience[] = [
      "all",
      "new_users",
      "inactive_30d",
      "specific_outlet",
      "segment",
    ];

    if (!allowedAudiences.includes(audience)) {
      throw new Error("Invalid customer push audience");
    }

    const segment = req.body?.segment;
    const allowedSegments: CustomerCouponPushSegment[] = [
      "never_ordered",
      "frequent",
      "high_value",
    ];

    if (audience === "segment" && !allowedSegments.includes(segment)) {
      throw new Error("Invalid customer segment");
    }

    if (
      audience === "specific_outlet" &&
      (typeof req.body?.outletId !== "string" || !req.body.outletId.trim())
    ) {
      throw new Error("Outlet is required for this audience");
    }

    if (req.admin?.role !== "owner") {
      res.status(403).json({
        success: false,
        message: "Only the owner can send customer coupon push notifications",
      });
      return;
    }

    const result = await sendCustomerCouponPush(
      String(req.params.id),
      {
        audience,
        outletId: typeof req.body?.outletId === "string" ? req.body.outletId : undefined,
        segment,
      },
    );

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    console.error("Customer coupon push error:", error);
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to send customer coupon push",
    });
  }
};

