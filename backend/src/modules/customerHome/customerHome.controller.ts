import type { Response } from "express";
import type { AuthenticatedCustomerRequest } from "../customers/customerAuth.middleware.js";
import { getCustomerHomeOffersForYou } from "./customerHome.service.js";

export const getCustomerHomeOffersForYouController = async (
  req: AuthenticatedCustomerRequest,
  res: Response,
): Promise<void> => {
  try {
    const customerId = req.customer?.id;
    const outletId =
      typeof req.query.outletId === "string"
        ? req.query.outletId.trim()
        : "";

    if (!customerId) {
      res.status(401).json({
        success: false,
        message: "Customer authentication required",
      });
      return;
    }

    if (!outletId) {
      res.status(400).json({
        success: false,
        message: "Outlet is required",
      });
      return;
    }

    const data = await getCustomerHomeOffersForYou(customerId, outletId);

    res.status(200).json({ success: true, data });
  } catch (error) {
    res.status(400).json({
      success: false,
      message:
        error instanceof Error ? error.message : "Failed to load home coupons",
    });
  }
};
