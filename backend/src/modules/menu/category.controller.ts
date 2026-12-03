import type { Response } from "express";
import type { Request } from "express";
import type { AuthenticatedAdminRequest } from "../admin/adminAuth.middleware.js";
import {
  createAdminCategory,
  getAdminCategories,
  getCustomerMenuCategories,
} from "./category.service.js";

const readQueryString = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

/** Public outlet-scoped category metadata used by the customer Home screen. */
export const getCustomerMenuCategoriesController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const outletId = readQueryString(req.query.outletId);
    if (!outletId) {
      res.status(400).json({ success: false, message: "Outlet ID is required" });
      return;
    }

    const data = await getCustomerMenuCategories(outletId);
    res.status(200).json({ success: true, count: data.length, data });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to fetch menu categories",
    });
  }
};

export const getAdminCategoriesController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const requested = readQueryString(req.query.outletId);
    const outletId = req.admin?.role === "manager" ? req.admin.outletId ?? "" : requested;

    if (!outletId) {
      res.status(400).json({ success: false, message: "Outlet ID is required" });
      return;
    }

    const data = await getAdminCategories(outletId);
    res.status(200).json({ success: true, count: data.length, data });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to fetch menu categories",
    });
  }
};

export const createAdminCategoryController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const outletId = readQueryString(req.body?.outletId);
    const name = readQueryString(req.body?.name);

    if (!outletId) {
      res.status(400).json({ success: false, message: "Outlet ID is required" });
      return;
    }
    if (!name) {
      res.status(400).json({ success: false, message: "Category name is required" });
      return;
    }

    const category = await createAdminCategory({ outletId, name });
    res.status(201).json({ success: true, data: category });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to create category",
    });
  }
};
