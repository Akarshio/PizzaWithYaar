import type { Response } from "express";
import type { AuthenticatedAdminRequest } from "../admin/adminAuth.middleware.js";
import {
  getActiveOutletIdsForAdmin,
  getAdminOrderSummary,
  getLiveOrders,
  getOrderHistory,
  getPendingOrderAlertsForAdmin,
} from "./order.performance.service.js";

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

const resolveOutlets = async (req: AuthenticatedAdminRequest) => {
  if (!req.admin) throw new Error("Admin authentication required");
  return getActiveOutletIdsForAdmin(
    req.admin.role,
    req.admin.outletId ?? null,
    text(req.query.outletId),
  );
};

const respondError = (res: Response, error: unknown, fallback: string) => {
  const message = error instanceof Error ? error.message : fallback;
  const forbidden = /manager cannot|not assigned|inactive or unavailable/i.test(message);
  res.status(forbidden ? 403 : 400).json({ success: false, message });
};

export const getAdminLiveOrdersController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const outletIds = await resolveOutlets(req);
    const orders = await getLiveOrders(outletIds);
    res.status(200).json({ success: true, count: orders.length, data: orders });
  } catch (error) {
    respondError(res, error, "Failed to fetch live orders");
  }
};

export const getAdminOrderHistoryController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const outletIds = await resolveOutlets(req);
    const statusValue = text(req.query.status) ?? "all";
    if (!["all", "completed", "cancelled"].includes(statusValue)) {
      res.status(400).json({ success: false, message: "Invalid history status" });
      return;
    }
    const date = text(req.query.date) ?? new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(new Date());
    const limit = Number(text(req.query.limit) ?? 25);
    if (!Number.isFinite(limit) || limit < 1 || limit > 100) {
      res.status(400).json({ success: false, message: "History page size must be between 1 and 100" });
      return;
    }
    const result = await getOrderHistory({
      outletIds,
      status: statusValue as "all" | "completed" | "cancelled",
      date,
      cursor: text(req.query.cursor) ?? undefined,
      limit,
    });
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    respondError(res, error, "Failed to fetch order history");
  }
};

export const getAdminOrderSummaryController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const outletIds = await resolveOutlets(req);
    const summary = await getAdminOrderSummary(outletIds);
    res.status(200).json({ success: true, data: summary });
  } catch (error) {
    respondError(res, error, "Failed to fetch order summary");
  }
};


export const getAdminPendingOrdersController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    if (!req.admin || !["owner", "manager"].includes(req.admin.role)) {
      res.status(403).json({ success: false, message: "Admin authentication required" });
      return;
    }
    const rawCursor = typeof req.query.cursor === "string" ? req.query.cursor : undefined;
    const rawLimit = typeof req.query.limit === "string" ? Number(req.query.limit) : undefined;
    const page = await getPendingOrderAlertsForAdmin(req.admin, { cursor: rawCursor, limit: rawLimit });
    res.status(200).json({
      success: true,
      count: page.count,
      data: page.data,
      pagination: {
        pageSize: page.pageSize,
        hasMore: page.hasMore,
        nextCursor: page.nextCursor,
      },
    });
  } catch (error) {
    respondError(res, error, "Failed to reconcile pending order alerts");
  }
};
