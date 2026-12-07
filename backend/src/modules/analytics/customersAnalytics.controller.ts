import mongoose from "mongoose";
import type { Response } from "express";

import type { AuthenticatedAdminRequest } from "../admin/adminAuth.middleware.js";
import { getOrSetInsightsCache } from "../../lib/insightsCache.js";
import {
  MyFeedDateRangeError,
  type MyFeedPreset,
} from "../my-feed/myFeedDateRange.js";
import {
  getCustomersAnalyticsReport,
  type CustomerSegmentFilter,
} from "./customersAnalytics.service.js";

const ALLOWED_PRESETS: MyFeedPreset[] = [
  "today_so_far",
  "yesterday",
  "week_so_far",
  "last_week",
  "month_so_far",
  "last_month",
  "custom",
];

const ALLOWED_SEGMENTS: CustomerSegmentFilter[] = [
  "all",
  "new",
  "repeat",
  "lapsed",
  "never_ordered",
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

export const getCustomersAnalyticsReportController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const presetValue = queryString(req.query.preset) ?? "today_so_far";
    if (!ALLOWED_PRESETS.includes(presetValue as MyFeedPreset)) {
      res.status(400).json({ success: false, message: "Invalid Customers Analytics date preset" });
      return;
    }

    const requestedOutletId = queryString(req.query.outletId) ?? null;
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

    const segmentValue = queryString(req.query.segment) ?? "all";
    if (!ALLOWED_SEGMENTS.includes(segmentValue as CustomerSegmentFilter)) {
      res.status(400).json({ success: false, message: "Invalid customer segment filter" });
      return;
    }

    const page = parsePositiveInteger(req.query.page, 1, 1_000);
    const pageSize = parsePositiveInteger(req.query.pageSize, 20, 50);
    if (page === null || pageSize === null) {
      res.status(400).json({ success: false, message: "Invalid customer listing pagination" });
      return;
    }

    const customStartDate = queryString(req.query.startDate);
    const customEndDate = queryString(req.query.endDate);
    const report = await getOrSetInsightsCache(
      "customers",
      {
        preset: presetValue,
        outletId: effectiveOutletId,
        startDate: customStartDate,
        endDate: customEndDate,
        segment: segmentValue,
        page,
        pageSize,
      },
      () =>
        getCustomersAnalyticsReport({
          preset: presetValue as MyFeedPreset,
          outletId: effectiveOutletId,
          customStartDate,
          customEndDate,
          segment: segmentValue as CustomerSegmentFilter,
          page,
          pageSize,
        }),
    );

    res.status(200).json({ success: true, data: report });
  } catch (error) {
    if (error instanceof MyFeedDateRangeError) {
      res.status(error.statusCode).json({ success: false, message: error.message });
      return;
    }

    console.error("[CUSTOMERS_ANALYTICS] Report request failed:", error);
    res.status(500).json({ success: false, message: "Unable to load Customers Analytics reporting" });
  }
};
