import type { Response } from "express";
import mongoose from "mongoose";
import type { AuthenticatedAdminRequest } from "../admin/adminAuth.middleware.js";
import { CustomerCoupon, type CustomerCouponScope, type CustomerCouponType, type CustomerCouponDiscountType } from "./customerCoupon.model.js";
import { MenuItem } from "../menu/menu.model.js";
import { assertGlobalProductCoverageForActivation, GlobalProductMappingError } from "../menu/globalProductCoverage.service.js";
import { Outlet } from "../outlets/outlet.model.js";
import { CouponUsage } from "./couponUsage.model.js";
import { CouponRedemption } from "./couponRedemption.model.js";
import { CouponCampaignCustomerUsage, CouponCampaignUsage } from "./couponCampaignUsage.model.js";
import { effectiveCampaignLimit, getCouponScopeConflict, getEffectiveCouponScope, normalizeCouponCampaignSelection } from "./coupon.rules.js";
import { acquireCouponCodeScopeLocks, ensureCouponCodeScopeLocks } from "./couponScopeProtection.service.js";
import { sendCustomerCouponPush, type CustomerCouponPushAudience, type CustomerCouponPushSegment } from "../coupons/coupon.push.service.js";

const normalizeCode = (value: unknown) => String(value ?? "").trim().toUpperCase();
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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

const normalizeProductKeyArray = (value: unknown, fieldLabel: string): string[] => {
  const keys = normalizeStringArray(value, fieldLabel).map((key) => key.toLowerCase());
  const invalid = keys.find((key) => !/^[a-z0-9][a-z0-9._-]{0,79}$/.test(key));
  if (invalid) throw new Error(`${fieldLabel} contains an invalid global product key`);
  return [...new Set(keys)];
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
  scope: CustomerCouponScope;
  campaignId: mongoose.Types.ObjectId | null;
  selectedProducts: mongoose.Types.ObjectId[];
  selectedProductKeys: string[];
  excludedProductKeys: string[];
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
  const selectedProductKeys = normalizeProductKeyArray(body.selectedProductKeys, "Selected products");
  const excludedProductKeys = normalizeProductKeyArray(body.excludedProductKeys, "Excluded products");
  const selectedCategories = normalizeStringArray(body.selectedCategories, "Selected categories");
  const excludedProducts = normalizeObjectIdArray(excludedItems.products, "Excluded product");
  const excludedCategories = normalizeStringArray(excludedItems.categories, "Excluded categories");
  const outletId = toObjectId(body.outletId, "outlet");
  const scopeValue = body.scope;
  const scope: CustomerCouponScope = scopeValue === undefined
    ? (outletId ? "specific_outlet" : "all_outlets")
    : scopeValue === "specific_outlet" || scopeValue === "all_outlets"
      ? scopeValue
      : (() => { throw new Error("Coupon scope must be Specific Outlet or All Outlets"); })();
  if (scope === "specific_outlet" && !outletId) throw new Error("Select an outlet for a Specific Outlet coupon");
  if (scope === "all_outlets" && outletId) throw new Error("All Outlets coupons cannot be associated with one outlet");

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
    outletId,
    scope,
    campaignId: toObjectId(body.campaignId, "campaign"),
    selectedProducts,
    selectedProductKeys,
    excludedProductKeys,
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
  // Keep scope absent for legacy rows; the Admin can infer display scope from outletId
  // without mistaking legacy ID-based targeting for a new key-based global coupon.
  ...(coupon.scope ? { scope: coupon.scope } : {}),
  legacyGlobal: coupon.scope === undefined && !coupon.outletId,
  selectedProducts: (coupon.selectedProducts ?? []).map((id) => id.toString()),
  selectedProductKeys: [...(coupon.selectedProductKeys ?? [])],
  excludedProductKeys: [...(coupon.excludedProductKeys ?? [])],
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

  const outletIds = [...new Map(
    coupons.filter((coupon) => coupon.outletId).map((coupon) => [coupon.outletId!.toString(), coupon.outletId!] as const),
  ).values()];
  const [usageRecords, campaignConfigs, outlets] = await Promise.all([
    CouponCampaignUsage.find({ _id: { $in: campaignIds } })
      .select("usedCount")
      .lean(),
    CustomerCoupon.find({
      $or: [
        { campaignId: { $in: campaignIds } },
        { _id: { $in: campaignIds }, campaignId: { $exists: false } },
      ],
    }).select("_id campaignId totalUsageLimit").lean(),
    outletIds.length ? Outlet.find({ _id: { $in: outletIds } }).select("name").lean() : Promise.resolve([]),
  ]);

  const usageByCampaign = new Map(
    usageRecords.map((usage) => [usage._id.toString(), Number(usage.usedCount)]),
  );
  const outletNames = new Map(outlets.map((outlet) => [outlet._id.toString(), outlet.name]));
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
      outletName: coupon.outletId ? outletNames.get(coupon.outletId.toString()) ?? null : null,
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
  error instanceof CouponAccessError ? 403 : error instanceof CouponConflictError || error instanceof GlobalProductMappingError ? 409 : error instanceof CouponNotFoundError ? 404 : fallback;

const sendCouponMutationError = (res: Response, error: unknown, fallbackMessage: string) => {
  const message = error instanceof Error ? error.message : fallbackMessage;
  res.status(responseStatus(error)).json({
    success: false,
    message,
    ...(error instanceof GlobalProductMappingError ? { mappingReport: error.report } : {}),
  });
};

const countOfCouponUsage = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0;

const validateOutletProductTargets = async (payload: {
  scope: CustomerCouponScope;
  outletId: mongoose.Types.ObjectId | null;
  selectedProducts: mongoose.Types.ObjectId[];
  selectedProductKeys: string[];
  excludedProductKeys: string[];
  selectedCategories: string[];
  excludedItems: { products: mongoose.Types.ObjectId[]; categories: string[] };
}) => {
  const categories = [...new Set([
    ...payload.selectedCategories,
    ...payload.excludedItems.categories,
  ].map((category) => category.trim().toLowerCase()).filter(Boolean))];

  if (payload.scope === "specific_outlet") {
    if (!payload.outletId) throw new Error("Specific Outlet coupons require a saved outlet");
    if (payload.selectedProductKeys.length || payload.excludedProductKeys.length) {
      throw new Error("Specific Outlet coupons must target products using their saved outlet menu IDs");
    }
    const ids = [...new Set([
      ...payload.selectedProducts.map((id) => id.toString()),
      ...payload.excludedItems.products.map((id) => id.toString()),
    ])];
    if (ids.length) {
      const matches = await MenuItem.find({
        _id: { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) },
        outletId: payload.outletId,
      }).select("_id").lean();
      const found = new Set(matches.map((item) => item._id.toString()));
      const invalid = ids.filter((id) => !found.has(id));
      if (invalid.length) {
        throw new Error(`Selected/excluded product IDs must belong to this coupon's saved outlet. Invalid IDs: ${invalid.join(", ")}`);
      }
    }

    if (categories.length) {
      const outletCategories = await MenuItem.distinct("category", {
        outletId: payload.outletId,
        active: true,
      });
      const known = new Set(outletCategories.map((category) => String(category).trim().toLowerCase()));
      const invalid = categories.filter((category) => !known.has(category));
      if (invalid.length) {
        throw new Error(`Selected/excluded categories must exist in this coupon's outlet menu. Invalid categories: ${invalid.join(", ")}`);
      }
    }
    return;
  }

  if (payload.outletId) throw new Error("All Outlets coupons cannot have a saved outlet");
  if (payload.selectedProducts.length || payload.excludedItems.products.length) {
    throw new Error("All Outlets product targeting must use shared global product keys, not outlet-specific product IDs");
  }
  if (categories.length) {
    // MenuItem.category is the existing authoritative category label used by
    // coupon rules. Category document ObjectIds are outlet-local and are not
    // stored in coupon targeting; normalized labels are the cross-outlet key.
    const allActiveCategories = await MenuItem.distinct("category", { active: true });
    const known = new Set(allActiveCategories.map((category) => String(category).trim().toLowerCase()));
    const invalid = categories.filter((category) => !known.has(category));
    if (invalid.length) {
      throw new Error(`All Outlets categories must exist on at least one active outlet menu. Invalid categories: ${invalid.join(", ")}`);
    }
  }
};


const assertCouponScopeDoesNotConflict = async (
  code: string,
  scope: CustomerCouponScope,
  outletId: mongoose.Types.ObjectId | null,
  session?: mongoose.ClientSession,
  excludeCouponId?: mongoose.Types.ObjectId,
) => {
  const query = CustomerCoupon.find({
    code: { $regex: `^${escapeRegex(normalizeCode(code))}$`, $options: "i" },
    ...(excludeCouponId ? { _id: { $ne: excludeCouponId } } : {}),
  }).select("code scope outletId").lean();
  if (session) query.session(session);
  const sameCodeConfigs = await query;
  const conflict = getCouponScopeConflict(sameCodeConfigs, code, scope, outletId);
  if (conflict) throw new CouponConflictError(conflict);
};

/**
 * Legacy null-outlet coupons intentionally coexist with exact Specific Outlet
 * overrides. They must still reject a second legacy-global row or a new
 * explicit All Outlets row when being reactivated or renamed.
 */
const assertLegacyGlobalScopeDoesNotConflict = async (
  code: string,
  session: mongoose.ClientSession,
  excludeCouponId: mongoose.Types.ObjectId,
) => {
  const query = CustomerCoupon.find({
    code: { $regex: `^${escapeRegex(normalizeCode(code))}$`, $options: "i" },
    _id: { $ne: excludeCouponId },
  }).select("code scope outletId").session(session).lean();
  const sameCodeConfigs = await query;
  const conflicts = sameCodeConfigs.filter((config) =>
    config.scope === "all_outlets" || (config.scope === undefined && !config.outletId),
  );
  if (conflicts.length) {
    throw new CouponConflictError("This legacy global coupon has an overlapping global configuration. Reconcile the existing code scope before changing or reactivating it.");
  }
};

const resolveCampaignIdForCreate = async (
  code: string,
  outletId: mongoose.Types.ObjectId | null,
  requestedCampaignId: mongoose.Types.ObjectId | null,
  separateCampaign = false,
  session?: mongoose.ClientSession,
) => {
  const normalizedCode = normalizeCode(code);
  let campaignId = requestedCampaignId;
  if (!campaignId && outletId && !separateCampaign) {
    // Splitting a pre-existing global coupon into outlet configs inherits its
    // identity so past customer/campaign eligibility cannot be reset.
    const globalQuery = CustomerCoupon.findOne({
      code: { $regex: `^${escapeRegex(normalizedCode)}$`, $options: "i" },
      $or: [{ outletId: null }, { outletId: { $exists: false } }],
    });
    if (session) globalQuery.session(session);
    const global = await globalQuery;
    if (global) campaignId = global.campaignId ?? global._id;
  }

  if (campaignId) {
    const linkedConfigsQuery = CustomerCoupon.find({
      $or: [
        { campaignId },
        { _id: campaignId, campaignId: { $exists: false } },
      ],
    });
    if (session) linkedConfigsQuery.session(session);
    const linkedConfigs = await linkedConfigsQuery;
    if (!linkedConfigs.length || linkedConfigs.some((item) => normalizeCode(item.code) !== normalizedCode)) {
      throw new Error("Shared campaign must reference an existing coupon campaign with the same normalized code");
    }
    const campaignUsageQuery = CouponCampaignUsage.findById(campaignId);
    if (session) campaignUsageQuery.session(session);
    const campaignUsage = await campaignUsageQuery;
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
  let session: mongoose.ClientSession | null = null;
  try {
    if (!req.admin) throw new CouponAccessError("Admin authentication required");
    const incoming = req.body ?? {};
    const campaignSelection = normalizeCouponCampaignSelection(
      incoming.campaignId,
      incoming.separateCampaign,
    );
    if (incoming.scope !== undefined && incoming.scope !== "specific_outlet" && incoming.scope !== "all_outlets") {
      throw new Error("Coupon scope must be Specific Outlet or All Outlets");
    }
    const requestedScope = incoming.scope === "all_outlets" ? "all_outlets" : "specific_outlet";
    if (requestedScope === "all_outlets" && req.admin.role !== "owner") {
      throw new CouponAccessError("Only the owner can create All Outlets coupons");
    }
    const trustedOutletId = requestedScope === "all_outlets"
      ? null
      : req.admin.role === "owner"
        ? incoming.outletId
        : req.admin.outletId;
    if (req.admin.role !== "owner" && !req.admin.outletId) throw new CouponAccessError("Manager has no assigned outlet");
    const payload = normalizePayload({
      ...incoming,
      scope: requestedScope,
      campaignId: campaignSelection.campaignId,
      outletId: trustedOutletId,
    });
    if (req.admin.role !== "owner" && !payload.outletId) throw new CouponAccessError("Managers cannot create All Outlets coupons");
    if (payload.outletId) {
      const activeOutlet = await Outlet.findOne({ _id: payload.outletId, active: true }).select("_id").lean();
      if (!activeOutlet) throw new Error("Select an existing active outlet for this Specific Outlet coupon");
    }
    await validateOutletProductTargets(payload);
    if (payload.scope === "all_outlets" && payload.active) {
      await assertGlobalProductCoverageForActivation(
        payload.code,
        payload.selectedProductKeys,
        payload.excludedProductKeys,
        payload.selectedProducts,
        payload.excludedItems.products,
      );
    }

    // The persistent lock row is only a per-code transaction mutex. It does
    // not reserve a code by itself; existing coupon documents remain the
    // source of truth for every conflict decision.
    const normalizedCodes = await ensureCouponCodeScopeLocks([payload.code]);
    session = await mongoose.startSession();
    let createdCoupon: InstanceType<typeof CustomerCoupon> | null = null;
    await session.withTransaction(async () => {
      await acquireCouponCodeScopeLocks(session!, normalizedCodes);
      await assertCouponScopeDoesNotConflict(payload.code, payload.scope, payload.outletId, session!);

      const campaignId = await resolveCampaignIdForCreate(
        payload.code,
        payload.outletId,
        payload.campaignId,
        campaignSelection.separateCampaign,
        session!,
      );
      const existingCampaignConfigs = await CustomerCoupon.find({
        $or: [{ campaignId }, { _id: campaignId, campaignId: { $exists: false } }],
      }).session(session!);
      if (req.admin!.role !== "owner") {
        for (const existingConfig of existingCampaignConfigs) {
          // A manager can create a local config sharing its own/global campaign,
          // but cannot bind it to a campaign that includes another outlet.
          assertCouponScope(req, existingConfig.outletId, "read");
        }
      }

      await ensureCampaignUsageForNewCampaign(campaignId, existingCampaignConfigs.length > 0, session!);
      const created = await CustomerCoupon.create([{ ...payload, campaignId }], { session: session! });
      createdCoupon = created[0] ?? null;
      if (!createdCoupon) throw new Error("Failed to create customer coupon");
    });

    if (!createdCoupon) throw new Error("Failed to create customer coupon");
    res.status(201).json({ success: true, data: await serializeWithCampaignUsage(createdCoupon) });
  } catch (error) {
    sendCouponMutationError(res, error, "Failed to create customer coupon");
  } finally {
    if (session) await session.endSession();
  }
};

export const updateAdminCustomerCouponController = async (req: AuthenticatedAdminRequest, res: Response) => {
  let session: mongoose.ClientSession | null = null;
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
      scope: existing.scope ?? (existing.outletId ? "specific_outlet" : undefined),
      campaignId: existing.campaignId ?? existing._id,
      selectedProductKeys: requestBody.selectedProductKeys ?? existing.selectedProductKeys ?? [],
      excludedProductKeys: requestBody.excludedProductKeys ?? existing.excludedProductKeys ?? [],
      // Merge nested targeting independently so an omitted exclusion field is
      // preserved, while an explicit empty array still clears that selection.
      excludedItems: mergedExcludedItems,
    });
    const isLegacyGlobalCoupon = existing.scope === undefined && !existing.outletId;
    if (isLegacyGlobalCoupon) {
      // Keep legacy global coupons on their historical outlet-specific product-ID
      // targeting path. New explicit All Outlets coupons use globalProductKey.
      if (payload.selectedProductKeys.length || payload.excludedProductKeys.length) {
        throw new Error("Legacy global coupon targeting cannot be converted implicitly; create a new All Outlets coupon with mapped global product keys");
      }
      delete (payload as Partial<typeof payload>).scope;
    } else {
      await validateOutletProductTargets(payload);
      if (payload.scope === "all_outlets" && payload.active) {
        await assertGlobalProductCoverageForActivation(
        payload.code,
        payload.selectedProductKeys,
        payload.excludedProductKeys,
        payload.selectedProducts,
        payload.excludedItems.products,
      );
      }
    }

    const codeChanged = normalizeCode(payload.code) !== normalizeCode(existing.code);
    const reactivating = !existing.active && payload.active;
    if (codeChanged || reactivating) {
      // Code changes and reactivation both use the per-code transaction mutex.
      // Disabled records continue reserving their code, so reactivation must
      // re-check overlap before the coupon becomes visible again.
      const normalizedCodes = await ensureCouponCodeScopeLocks([existing.code, payload.code]);
      session = await mongoose.startSession();
      let updatedCoupon: InstanceType<typeof CustomerCoupon> | null = null;
      await session.withTransaction(async () => {
        await acquireCouponCodeScopeLocks(session!, normalizedCodes);
        const current = await CustomerCoupon.findById(existing._id).session(session!);
        if (!current) throw new CouponNotFoundError("Customer coupon not found");
        assertCouponScope(req, current.outletId, "mutate");
        if (normalizeCode(current.code) !== normalizeCode(existing.code)) {
          throw new CouponConflictError("This coupon was changed by another Admin request. Reload it and retry.");
        }

        if (current.scope === undefined && !current.outletId) {
          await assertLegacyGlobalScopeDoesNotConflict(payload.code, session!, current._id);
        } else {
          await assertCouponScopeDoesNotConflict(
            payload.code,
            getEffectiveCouponScope(current),
            current.outletId ?? null,
            session!,
            current._id,
          );
        }

        if (codeChanged) {
          // Changing a code is permitted only for an unused, unshared campaign.
          const campaignId = current.campaignId ?? current._id;
          const redeemCount = await CouponRedemption.countDocuments({ couponId: current._id }).session(session!);
          const usageCount = await CouponUsage.countDocuments({ couponId: current._id, usedCount: { $gt: 0 } }).session(session!);
          const campaignUsage = await CouponCampaignUsage.findById(campaignId).session(session!);
          const campaignCustomerUsageCount = await CouponCampaignCustomerUsage.countDocuments({ campaignId, usedCount: { $gt: 0 } }).session(session!);
          const siblingCount = await CustomerCoupon.countDocuments({
            _id: { $ne: current._id },
            $or: [{ campaignId }, { _id: campaignId, campaignId: { $exists: false } }],
          }).session(session!);
          if (siblingCount > 0) {
            throw new CouponConflictError("A coupon code cannot be changed on one configuration of a shared campaign; create a separate campaign instead");
          }
          if (countOfCouponUsage(current.usedCount) > 0 || redeemCount > 0 || usageCount > 0 || (campaignUsage?.usedCount ?? 0) > 0 || campaignCustomerUsageCount > 0) {
            throw new CouponConflictError("A coupon code cannot be changed after its campaign has historical usage; create a separate campaign instead");
          }
        }
        if (payload.active && current.scope === "all_outlets") {
          // Revalidate targeted mappings at the point an archived global coupon
          // is restored or its code is changed; never publish unresolved targets.
          await assertGlobalProductCoverageForActivation(
            current.code,
            payload.selectedProductKeys,
            payload.excludedProductKeys,
            payload.selectedProducts,
            payload.excludedItems.products,
          );
        }

        Object.assign(current, payload);
        await current.save({ session: session! });
        updatedCoupon = current;
      });
      if (!updatedCoupon) throw new Error("Failed to update customer coupon");
      res.json({ success: true, data: await serializeWithCampaignUsage(updatedCoupon) });
      return;
    }

    Object.assign(existing, payload);
    await existing.save();
    res.json({ success: true, data: await serializeWithCampaignUsage(existing) });
  } catch (error) {
    sendCouponMutationError(res, error, "Failed to update customer coupon");
  } finally {
    if (session) await session.endSession();
  }
};

export const toggleAdminCustomerCouponController = async (req: AuthenticatedAdminRequest, res: Response) => {
  let session: mongoose.ClientSession | null = null;
  try {
    if (!mongoose.isValidObjectId(String(req.params.id))) throw new Error("Invalid coupon ID");
    const existing = await CustomerCoupon.findById(req.params.id);
    if (!existing) { res.status(404).json({ success: false, message: "Customer coupon not found" }); return; }
    assertCouponScope(req, existing.outletId, "mutate");
    const nextActive = req.body?.active === undefined ? !existing.active : Boolean(req.body.active);

    if (!nextActive) {
      existing.active = false;
      await existing.save();
      res.json({ success: true, data: await serializeWithCampaignUsage(existing) });
      return;
    }

    // Reactivation uses the same per-code transaction mutex as creation and
    // code changes. Disabled records continue reserving their normalized code.
    const normalizedCodes = await ensureCouponCodeScopeLocks([existing.code]);
    session = await mongoose.startSession();
    let activatedCoupon: InstanceType<typeof CustomerCoupon> | null = null;
    await session.withTransaction(async () => {
      await acquireCouponCodeScopeLocks(session!, normalizedCodes);
      const current = await CustomerCoupon.findById(existing._id).session(session!);
      if (!current) throw new CouponNotFoundError("Customer coupon not found");
      assertCouponScope(req, current.outletId, "mutate");
      if (current.scope === undefined && !current.outletId) {
        await assertLegacyGlobalScopeDoesNotConflict(current.code, session!, current._id);
      } else {
        await assertCouponScopeDoesNotConflict(
          current.code,
          getEffectiveCouponScope(current),
          current.outletId ?? null,
          session!,
          current._id,
        );
      }
      if (current.scope === "all_outlets") {
        await assertGlobalProductCoverageForActivation(
          current.code,
          current.selectedProductKeys ?? [],
          current.excludedProductKeys ?? [],
          current.selectedProducts ?? [],
          current.excludedItems?.products ?? [],
        );
      }
      current.active = true;
      await current.save({ session: session! });
      activatedCoupon = current;
    });
    if (!activatedCoupon) throw new Error("Failed to reactivate customer coupon");
    res.json({ success: true, data: await serializeWithCampaignUsage(activatedCoupon) });
  } catch (error) {
    sendCouponMutationError(res, error, "Failed to toggle customer coupon");
  } finally {
    if (session) await session.endSession();
  }
};

export const deleteAdminCustomerCouponController = async (req: AuthenticatedAdminRequest, res: Response) => {
  let session: mongoose.ClientSession | null = null;
  try {
    if (!mongoose.isValidObjectId(String(req.params.id))) throw new Error("Invalid coupon ID");
    const initial = await CustomerCoupon.findById(req.params.id).select("code outletId").lean();
    if (!initial) throw new CouponNotFoundError("Customer coupon not found");
    assertCouponScope(req, initial.outletId, "mutate");
    const normalizedCodes = await ensureCouponCodeScopeLocks([initial.code]);
    session = await mongoose.startSession();
    await session.withTransaction(async () => {
      await acquireCouponCodeScopeLocks(session!, normalizedCodes);
      const coupon = await CustomerCoupon.findById(req.params.id).session(session!);
      if (!coupon) throw new CouponNotFoundError("Customer coupon not found");
      if (normalizeCode(coupon.code) !== normalizeCode(initial.code)) {
        throw new CouponConflictError("This coupon code changed while deletion was pending. Reload and retry.");
      }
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

