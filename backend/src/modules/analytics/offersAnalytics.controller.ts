import mongoose from "mongoose";
import type { Response } from "express";

import type { AuthenticatedAdminRequest } from "../admin/adminAuth.middleware.js";
import { Outlet } from "../outlets/outlet.model.js";
import { MyFeedDateRangeError, type MyFeedPreset } from "../my-feed/myFeedDateRange.js";
import { getOrSetInsightsCache } from "../../lib/insightsCache.js";
import { getOffersAnalyticsReport } from "./offersAnalytics.service.js";

const ALLOWED_PRESETS: MyFeedPreset[] = [
  "today_so_far",
  "yesterday",
  "week_so_far",
  "last_week",
  "month_so_far",
  "last_month",
  "custom",
];

const queryString = (value: unknown): string | undefined =>
  typeof value === "string" ? value.trim() : undefined;

export const getOffersAnalyticsReportController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const presetValue = queryString(req.query.preset) ?? "today_so_far";
    if (!ALLOWED_PRESETS.includes(presetValue as MyFeedPreset)) {
      res.status(400).json({ success: false, message: "Invalid Offers Analytics date preset" });
      return;
    }

    const requestedOutletId = queryString(req.query.outletId) ?? null;
    let effectiveOutletId = requestedOutletId;

    if (req.admin?.role === "manager") {
      const assignedOutletId = req.admin.outletId ? String(req.admin.outletId) : null;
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
    if (effectiveOutletId && !(await Outlet.exists({ _id: new mongoose.Types.ObjectId(effectiveOutletId) }))) {
      res.status(404).json({ success: false, message: "Selected outlet was not found" });
      return;
    }

    const customStartDate = queryString(req.query.startDate);
    const customEndDate = queryString(req.query.endDate);
    const report = await getOrSetInsightsCache(
      "offers",
      {
        preset: presetValue,
        outletId: effectiveOutletId,
        startDate: customStartDate,
        endDate: customEndDate,
      },
      () =>
        getOffersAnalyticsReport({
          preset: presetValue as MyFeedPreset,
          outletId: effectiveOutletId,
          customStartDate,
          customEndDate,
        }),
    );

    res.status(200).json({ success: true, data: report });
  } catch (error) {
    if (error instanceof MyFeedDateRangeError) {
      res.status(error.statusCode).json({ success: false, message: error.message });
      return;
    }

    console.error("[OFFERS_ANALYTICS] Report request failed:", error);
    res.status(500).json({ success: false, message: "Unable to load Offers Analytics reporting" });
  }
};
