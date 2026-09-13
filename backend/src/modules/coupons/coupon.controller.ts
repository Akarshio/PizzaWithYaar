import type { Response } from "express";

import type { AuthenticatedCustomerRequest } from "../customers/customerAuth.middleware.js";
import type { CouponTargetItem } from "./coupon.service.js";
import {
  getAvailableCoupons,
  getHomeCoupons,
  validateCoupon,
} from "./coupon.service.js";


const parseTargetItems = (value: unknown): CouponTargetItem[] | undefined => {
  if (value === undefined || value === null || value === "") return undefined;
  let raw: unknown = value;
  if (typeof value === "string") {
    try { raw = JSON.parse(value); } catch { throw new Error("Invalid coupon items"); }
  }
  if (!Array.isArray(raw)) throw new Error("Invalid coupon items");
  return raw.map((item) => {
    if (!item || typeof item !== "object") throw new Error("Invalid coupon item");
    const value = item as Record<string, unknown>;
    const itemId = String(value.itemId ?? "").trim();
    const category = String(value.category ?? "").trim();
    const itemTotal = Number(value.itemTotal);
    if (!itemId || !category || !Number.isFinite(itemTotal) || itemTotal < 0) {
      throw new Error("Invalid coupon item");
    }
    return { itemId, category, itemTotal };
  });
};

export const getAvailableCouponsController = async (
  req: AuthenticatedCustomerRequest,
  res: Response,
): Promise<void> => {
  try {
    const customerId = req.customer?.id;
    const outletId = typeof req.query.outletId === "string" ? req.query.outletId : "";
    const subtotal = Number(req.query.subtotal);
    const items = parseTargetItems(req.query.items);

    if (!customerId) {
      res.status(401).json({ success: false, message: "Customer authentication required" });
      return;
    }

    if (!outletId || !Number.isFinite(subtotal) || subtotal < 0) {
      res.status(400).json({ success: false, message: "Outlet and valid subtotal are required" });
      return;
    }

    const coupons = await getAvailableCoupons(customerId, outletId, subtotal, items);

    res.status(200).json({
      success: true,
      data: { coupons },
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to load coupons",
    });
  }
};

export const getHomeCouponsController = async (
  req: AuthenticatedCustomerRequest,
  res: Response,
): Promise<void> => {
  try {
    const customerId = req.customer?.id;
    const outletId =
      typeof req.query.outletId === "string"
        ? req.query.outletId
        : "";

    if (!customerId) {
      res.status(401).json({
        success: false,
        message: "Customer authentication required",
      });
      return;
    }

    if (!outletId.trim()) {
      res.status(400).json({
        success: false,
        message: "Outlet is required",
      });
      return;
    }

    const coupons = await getHomeCoupons(
      customerId,
      outletId,
    );

    res.status(200).json({
      success: true,
      data: { coupons },
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to load home coupons",
    });
  }
};
export const validateCouponController = async (
  req: AuthenticatedCustomerRequest,
  res: Response,
): Promise<void> => {
  try {
    const customerId = req.customer?.id;
    const { outletId, subtotal, code, items: rawItems } = req.body ?? {};

    if (!customerId) {
      res.status(401).json({ success: false, message: "Customer authentication required" });
      return;
    }

    if (
      typeof outletId !== "string" ||
      !outletId.trim() ||
      typeof code !== "string" ||
      !code.trim()
    ) {
      res.status(400).json({ success: false, message: "Outlet and coupon code are required" });
      return;
    }

    const parsedSubtotal = Number(subtotal);
    if (!Number.isFinite(parsedSubtotal) || parsedSubtotal < 0) {
      res.status(400).json({ success: false, message: "Valid subtotal is required" });
      return;
    }

    const items = parseTargetItems(rawItems);

    const result = await validateCoupon(
      customerId,
      outletId,
      parsedSubtotal,
      code,
      items,
    );

    res.status(200).json({
      success: true,
      data: {
        coupon: {
          id: result.coupon?._id,
          code: result.coupon?.code,
          name: result.coupon?.name,
          type: result.coupon?.type,
          discountType: result.coupon?.discountType,
          discountValue: result.coupon?.discountValue,
          minOrderValue: result.coupon?.minOrderValue,
          maxDiscount: result.coupon?.maxDiscount ?? null,
        },
        couponDiscount: result.couponDiscount,
        totalDiscount: result.couponDiscount,
        totalAfterDiscount: Math.max(
          0,
          parsedSubtotal - result.couponDiscount,
        ),
      },
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Invalid coupon",
    });
  }
};

