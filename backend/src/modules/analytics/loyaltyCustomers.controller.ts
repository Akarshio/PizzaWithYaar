import mongoose from "mongoose";
import type { Response } from "express";

import type { AuthenticatedAdminRequest } from "../admin/adminAuth.middleware.js";
import { getOrSetInsightsCache } from "../../lib/insightsCache.js";
import {
  getLoyaltyCustomersReport,
  type LoyaltyCustomerSort,
} from "./loyaltyCustomers.service.js";

const ALLOWED_SORTS: LoyaltyCustomerSort[] = [
  "lowest_orders",
  "highest_orders",
  "most_frequent",
];

const queryString = (value: unknown): string | undefined =>
  typeof value === "string" ? value.trim() : undefined;

const parsePositiveInteger = (
  value: unknown,
  fallback: number,
  maximum: number,
): number | null => {
  if (value === undefined || value === null || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > maximum) return null;
  return parsed;
};

export const getLoyaltyCustomersController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const requestedSort = queryString(req.query.sort) ?? "highest_orders";
    if (!ALLOWED_SORTS.includes(requestedSort as LoyaltyCustomerSort)) {
      res.status(400).json({ success: false, message: "Invalid loyalty customer sort" });
      return;
    }

    const requestedOutletValue = queryString(req.query.outletId);
    const requestedOutletId = !requestedOutletValue || requestedOutletValue === "all"
      ? null
      : requestedOutletValue;
    let effectiveOutletId = requestedOutletId;

    if (req.admin?.role === "manager") {
      const assignedOutletId = req.admin.outletId ?? null;
      if (!assignedOutletId) {
        res.status(403).json({ success: false, message: "Manager is not assigned to an outlet" });
        return;
      }
      if (requestedOutletId && requestedOutletId !== assignedOutletId) {
        res.status(403).json({ success: false, message: "Manager cannot access another outlet" });
        return;
      }
      effectiveOutletId = assignedOutletId;
    } else if (req.admin?.role !== "owner") {
      res.status(403).json({ success: false, message: "Insufficient permissions" });
      return;
    }

    if (effectiveOutletId && !mongoose.isValidObjectId(effectiveOutletId)) {
      res.status(400).json({ success: false, message: "Invalid outletId" });
      return;
    }

    const page = parsePositiveInteger(req.query.page, 1, 10_000);
    const pageSize = parsePositiveInteger(req.query.pageSize, 25, 50);
    if (page === null || pageSize === null) {
      res.status(400).json({ success: false, message: "Invalid loyalty customer pagination" });
      return;
    }

    const sort = requestedSort as LoyaltyCustomerSort;
    const report = await getOrSetInsightsCache(
      "loyalty-customers",
      {
        preset: "today_so_far",
        outletId: effectiveOutletId,
        sort,
        page,
        pageSize,
      },
      () => getLoyaltyCustomersReport({
        outletId: effectiveOutletId,
        sort,
        page,
        pageSize,
      }),
    );

    res.status(200).json({ success: true, data: report });
  } catch (error) {
    console.error("[LOYALTY_CUSTOMERS] Report request failed:", error);
    res.status(500).json({ success: false, message: "Unable to load Loyalty Customers" });
  }
};
