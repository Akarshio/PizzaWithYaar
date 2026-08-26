import type { Response } from "express";

import type {
  AuthenticatedAdminRequest,
} from "../admin/adminAuth.middleware";

import {
  createAdminAddOn,
  getAdminAddOns,
  toggleAdminAddOn,
  updateAdminAddOn,
} from "./addon.admin.service.js";

const readQueryString = (value: unknown): string => {
  return typeof value === "string" ? value.trim() : "";
};

const readParamString = (value: unknown): string | null => {
  return typeof value === "string" ? value : null;
};

// ============================================================
// GET
// OWNER: selected outlet
// MANAGER: assigned outlet only
// ============================================================
export const getAdminAddOnsController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const requestedOutletId = readQueryString(
      req.query.outletId,
    );

    const outletId =
      req.admin?.role === "manager"
        ? req.admin.outletId ?? ""
        : requestedOutletId;

    if (!outletId) {
      res.status(400).json({
        success: false,
        message: "Outlet ID is required",
      });
      return;
    }

    const data = await getAdminAddOns(outletId);

    res.status(200).json({
      success: true,
      count: data.length,
      data,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to fetch add-ons",
    });
  }
};

// ============================================================
// CREATE
// OWNER ONLY
// ============================================================
export const createAdminAddOnController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const outletId = readQueryString(req.body?.outletId);

    if (!outletId) {
      res.status(400).json({
        success: false,
        message: "Outlet ID is required",
      });
      return;
    }

    const addOn = await createAdminAddOn({
      outletId,
      name: req.body?.name,
      prices: req.body?.prices,
      active: req.body?.active,
    });

    res.status(201).json({
      success: true,
      data: addOn,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to create add-on",
    });
  }
};

// ============================================================
// UPDATE
// OWNER ONLY
// ============================================================
export const updateAdminAddOnController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const id = readParamString(req.params.id);

    if (!id) {
      res.status(400).json({
        success: false,
        message: "Invalid add-on ID",
      });
      return;
    }

    const outletId = readQueryString(req.body?.outletId);

    if (!outletId) {
      res.status(400).json({
        success: false,
        message: "Outlet ID is required",
      });
      return;
    }

    const addOn = await updateAdminAddOn(
      id,
      {
        outletId,
        name: req.body?.name,
        prices: req.body?.prices,
        active: req.body?.active,
      },
    );

    res.status(200).json({
      success: true,
      data: addOn,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to update add-on",
    });
  }
};

// ============================================================
// TOGGLE ACTIVE / INACTIVE
// OWNER + MANAGER
// ============================================================
export const toggleAdminAddOnController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    const id = readParamString(req.params.id);

    if (!id) {
      res.status(400).json({
        success: false,
        message: "Invalid add-on ID",
      });
      return;
    }

    const active = req.body?.active;

    if (typeof active !== "boolean") {
      res.status(400).json({
        success: false,
        message: "active must be boolean",
      });
      return;
    }

    const outletId =
      req.admin?.role === "manager"
        ? req.admin.outletId
        : readQueryString(req.body?.outletId) || null;

    const addOn = await toggleAdminAddOn(
      id,
      active,
      outletId,
    );

    res.status(200).json({
      success: true,
      data: addOn,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to update add-on status",
    });
  }
};
