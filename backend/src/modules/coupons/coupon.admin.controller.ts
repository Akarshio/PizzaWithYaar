import type { Response } from "express";
import mongoose from "mongoose";
import type { AuthenticatedAdminRequest } from "../admin/adminAuth.middleware.js";
import { CustomerCoupon, type CustomerCouponType, type CustomerCouponDiscountType } from "./customerCoupon.model.js";
import { sendCustomerCouponPush, type CustomerCouponPushAudience, type CustomerCouponPushSegment } from "../coupons/coupon.push.service.js";

const normalizeCode = (value: unknown) => String(value ?? "").trim().toUpperCase();
const toObjectId = (value: unknown): mongoose.Types.ObjectId | null => {
  if (value === null || value === undefined || value === "") return null;
  const text = String(value).trim();
  if (!mongoose.isValidObjectId(text)) throw new Error("Invalid outlet ID");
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
    totalUsageLimit, perCustomerLimit, outletId: toObjectId(body.outletId),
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

export const getAdminCustomerCouponsController = async (_req: AuthenticatedAdminRequest, res: Response) => {
  try {
    const coupons = await CustomerCoupon.find({}).sort({ createdAt: -1 });
    res.json({ success: true, data: coupons.map(serialize) });
  } catch (error) {
    res.status(500).json({ success: false, message: error instanceof Error ? error.message : "Failed to load customer coupons" });
  }
};

export const getAdminCustomerCouponController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    if (!mongoose.isValidObjectId(String(req.params.id))) throw new Error("Invalid coupon ID");
    const coupon = await CustomerCoupon.findById(req.params.id);
    if (!coupon) { res.status(404).json({ success: false, message: "Customer coupon not found" }); return; }
    res.json({ success: true, data: serialize(coupon) });
  } catch (error) {
    res.status(400).json({ success: false, message: error instanceof Error ? error.message : "Failed to load customer coupon" });
  }
};

export const createAdminCustomerCouponController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    const coupon = await CustomerCoupon.create(normalizePayload(req.body ?? {}));
    res.status(201).json({ success: true, data: serialize(coupon) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create customer coupon";
    res.status(400).json({ success: false, message });
  }
};

export const updateAdminCustomerCouponController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    if (!mongoose.isValidObjectId(String(req.params.id))) throw new Error("Invalid coupon ID");
    const existing = await CustomerCoupon.findById(req.params.id);
    if (!existing) { res.status(404).json({ success: false, message: "Customer coupon not found" }); return; }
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
      // Merge nested targeting independently so an omitted exclusion field is
      // preserved, while an explicit empty array still clears that selection.
      excludedItems: mergedExcludedItems,
    });
    Object.assign(existing, payload);
    await existing.save();
    res.json({ success: true, data: serialize(existing) });
  } catch (error) {
    res.status(400).json({ success: false, message: error instanceof Error ? error.message : "Failed to update customer coupon" });
  }
};

export const toggleAdminCustomerCouponController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    if (!mongoose.isValidObjectId(String(req.params.id))) throw new Error("Invalid coupon ID");
    const coupon = await CustomerCoupon.findById(req.params.id);
    if (!coupon) { res.status(404).json({ success: false, message: "Customer coupon not found" }); return; }
    coupon.active = req.body?.active === undefined ? !coupon.active : Boolean(req.body.active);
    await coupon.save();
    res.json({ success: true, data: serialize(coupon) });
  } catch (error) {
    res.status(400).json({ success: false, message: error instanceof Error ? error.message : "Failed to toggle customer coupon" });
  }
};

export const deleteAdminCustomerCouponController = async (req: AuthenticatedAdminRequest, res: Response) => {
  try {
    if (!mongoose.isValidObjectId(String(req.params.id))) throw new Error("Invalid coupon ID");
    const deleted = await CustomerCoupon.findByIdAndDelete(req.params.id);
    if (!deleted) { res.status(404).json({ success: false, message: "Customer coupon not found" }); return; }
    res.json({ success: true });
  } catch (error) {
    res.status(400).json({ success: false, message: error instanceof Error ? error.message : "Failed to delete customer coupon" });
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

