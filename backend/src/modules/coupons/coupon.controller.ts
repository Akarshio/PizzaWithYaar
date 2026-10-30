import type { Response } from "express";

import type { AuthenticatedCustomerRequest } from "../customers/customerAuth.middleware.js";
import type { CouponCartInputItem } from "./coupon.service.js";
import {
  getAvailableCoupons,
  getHomeCoupons,
  resolveCouponCart,
  validateCoupon,
} from "./coupon.service.js";

const parseCartItems = (value: unknown): CouponCartInputItem[] => {
  if (value === undefined || value === null || value === "") {
    throw new Error("Cart items are required to validate a coupon");
  }
  let raw: unknown = value;
  if (typeof value === "string") {
    try { raw = JSON.parse(value); } catch { throw new Error("Invalid coupon cart items"); }
  }
  if (!Array.isArray(raw) || raw.length === 0) throw new Error("Cart items are required to validate a coupon");

  return raw.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Invalid coupon cart item");
    const entry = item as Record<string, unknown>;
    const itemId = typeof entry.itemId === "string" ? entry.itemId.trim() : "";
    const variant = typeof entry.variant === "string" ? entry.variant.trim() : "";
    const quantity = Number(entry.quantity);
    if (!itemId || !variant || !Number.isInteger(quantity) || quantity < 1) throw new Error("Each coupon cart item needs a product ID, variant, and positive integer quantity");

    const rawAddons = entry.addons ?? [];
    if (!Array.isArray(rawAddons)) throw new Error("Invalid coupon cart add-ons");
    const addons = rawAddons.map((addon) => {
      if (!addon || typeof addon !== "object" || Array.isArray(addon)) throw new Error("Invalid coupon cart add-on");
      const addonEntry = addon as Record<string, unknown>;
      const name = typeof addonEntry.name === "string" ? addonEntry.name.trim() : "";
      const addonQuantity = addonEntry.quantity === undefined ? 1 : Number(addonEntry.quantity);
      if (!name || !Number.isInteger(addonQuantity) || addonQuantity < 1) throw new Error("Each coupon cart add-on needs a name and positive integer quantity");
      return { name, quantity: addonQuantity };
    });

    return {
      itemId,
      ...(typeof entry.itemName === "string" ? { itemName: entry.itemName } : {}),
      variant,
      quantity,
      addons,
    };
  });
};

export const getAvailableCouponsController = async (
  req: AuthenticatedCustomerRequest,
  res: Response,
): Promise<void> => {
  try {
    const customerId = req.customer?.id;
    const outletId = typeof req.query.outletId === "string" ? req.query.outletId : "";
    if (!customerId) {
      res.status(401).json({ success: false, message: "Customer authentication required" });
      return;
    }
    if (!outletId.trim()) {
      res.status(400).json({ success: false, message: "Outlet is required" });
      return;
    }

    const inputItems = parseCartItems(req.query.items);
    const cart = await resolveCouponCart(outletId, inputItems);
    const coupons = await getAvailableCoupons(customerId, outletId, cart.subtotal, cart.items);
    res.status(200).json({ success: true, data: { coupons, subtotal: cart.subtotal } });
  } catch (error) {
    res.status(400).json({ success: false, message: error instanceof Error ? error.message : "Failed to load coupons" });
  }
};

export const getHomeCouponsController = async (
  req: AuthenticatedCustomerRequest,
  res: Response,
): Promise<void> => {
  try {
    const customerId = req.customer?.id;
    const outletId = typeof req.query.outletId === "string" ? req.query.outletId : "";
    if (!customerId) {
      res.status(401).json({ success: false, message: "Customer authentication required" });
      return;
    }
    if (!outletId.trim()) {
      res.status(400).json({ success: false, message: "Outlet is required" });
      return;
    }

    const coupons = await getHomeCoupons(customerId, outletId);
    res.status(200).json({ success: true, data: { coupons } });
  } catch (error) {
    res.status(400).json({ success: false, message: error instanceof Error ? error.message : "Failed to load home coupons" });
  }
};

export const validateCouponController = async (
  req: AuthenticatedCustomerRequest,
  res: Response,
): Promise<void> => {
  try {
    const customerId = req.customer?.id;
    const { outletId, code } = req.body ?? {};
    if (!customerId) {
      res.status(401).json({ success: false, message: "Customer authentication required" });
      return;
    }
    if (typeof outletId !== "string" || !outletId.trim() || typeof code !== "string" || !code.trim()) {
      res.status(400).json({ success: false, message: "Outlet and coupon code are required" });
      return;
    }

    const inputItems = parseCartItems(req.body?.items);
    const cart = await resolveCouponCart(outletId, inputItems);
    const result = await validateCoupon(customerId, outletId, cart.subtotal, code, cart.items);
    res.status(200).json({
      success: true,
      data: {
        coupon: {
          id: result.coupon._id,
          code: result.coupon.code,
          name: result.coupon.name,
          type: result.coupon.type,
          discountType: result.coupon.discountType,
          discountValue: result.coupon.discountValue,
          minOrderValue: result.coupon.minOrderValue,
          maxDiscount: result.coupon.maxDiscount ?? null,
        },
        subtotal: result.subtotal,
        eligibleSubtotal: result.eligibleSubtotal,
        couponDiscount: result.couponDiscount,
        totalDiscount: result.couponDiscount,
        totalAfterDiscount: Math.max(0, result.subtotal - result.couponDiscount),
      },
    });
  } catch (error) {
    res.status(400).json({ success: false, message: error instanceof Error ? error.message : "Invalid coupon" });
  }
};
