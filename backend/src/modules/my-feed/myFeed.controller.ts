import mongoose from "mongoose";
import type { Response } from "express";

import type { AuthenticatedAdminRequest } from "../admin/adminAuth.middleware.js";
import { getMyFeedReport } from "./myFeed.service.js";
import { getOrSetInsightsCache } from "../../lib/insightsCache.js";
import {
  MyFeedDateRangeError,
  type MyFeedPreset,
} from "./myFeedDateRange.js";

const ALLOWED_PRESETS: MyFeedPreset[] = [
  "today_so_far",
  "yesterday",
  "week_so_far",
  "last_week",
  "month_so_far",
  "last_month",
  "custom",
];

const readQueryString = (value: unknown): string | undefined =>
  typeof value === "string" ? value.trim() : undefined;

export const getMyFeedController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const presetValue = readQueryString(req.query.preset) ?? "today_so_far";
    if (!ALLOWED_PRESETS.includes(presetValue as MyFeedPreset)) {
      res.status(400).json({ success: false, message: "Invalid My Feed date preset" });
      return;
    }

    const requestedOutletId = readQueryString(req.query.outletId) ?? null;
    let effectiveOutletId: string | null = requestedOutletId;

    if (req.admin?.role === "manager") {
      const assignedOutletId = req.admin.outletId ?? null;
      if (!assignedOutletId) {
        res.status(403).json({
          success: false,
          message: "Manager is not assigned to an outlet",
        });
        return;
      }

      if (requestedOutletId && requestedOutletId !== assignedOutletId) {
        res.status(403).json({
          success: false,
          message: "Manager cannot access another outlet",
        });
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

    const customStartDate = readQueryString(req.query.startDate);
    const customEndDate = readQueryString(req.query.endDate);
    const report = await getOrSetInsightsCache(
      "my-feed",
      {
        preset: presetValue,
        outletId: effectiveOutletId,
        startDate: customStartDate,
        endDate: customEndDate,
      },
      () =>
        getMyFeedReport({
          preset: presetValue as MyFeedPreset,
          outletId: effectiveOutletId,
          customStartDate,
          customEndDate,
        }),
    );

    res.status(200).json({ success: true, data: report });
  } catch (error) {
    if (error instanceof MyFeedDateRangeError) {
      res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
      return;
    }

    console.error("My Feed report error:", error);
    res.status(500).json({
      success: false,
      message: "Unable to load My Feed reporting",
    });
  }
};
