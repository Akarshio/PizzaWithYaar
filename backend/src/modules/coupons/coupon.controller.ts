import type { Response } from "express";

import type { AuthenticatedCustomerRequest } from "../customers/customerAuth.middleware.js";
import {
  getAvailableCoupons,
  getHomeCoupons,
  validateCoupon,
} from "./coupon.service.js";

export const getAvailableCouponsController = async (
  req: AuthenticatedCustomerRequest,
  res: Response,
): Promise<void> => {
  try {
    const customerId = req.customer?.id;
    const outletId = typeof req.query.outletId === "string" ? req.query.outletId : "";
    const subtotal = Number(req.query.subtotal);

    if (!customerId) {
      res.status(401).json({ success: false, message: "Customer authentication required" });
      return;
    }

    if (!outletId || !Number.isFinite(subtotal) || subtotal < 0) {
      res.status(400).json({ success: false, message: "Outlet and valid subtotal are required" });
      return;
    }

    const coupons = await getAvailableCoupons(customerId, outletId, subtotal);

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
    const { outletId, subtotal, code } = req.body ?? {};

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

    const result = await validateCoupon(
      customerId,
      outletId,
      parsedSubtotal,
      code,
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

