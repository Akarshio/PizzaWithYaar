import {
  Request,
  Response,
} from "express";
import mongoose from "mongoose";

import type {
  AuthenticatedAdminRequest,
} from "../admin/adminAuth.middleware.js";
import { CustomerCoupon } from "../coupons/customerCoupon.model.js";

import {
  getAllMenuItems,
  getPopularMenuItems,
  getRecentMenuItems,
  getAllMenuItemsAdmin,
  getItemPrice,
  createMenuItem,
  updateMenuItem,
  toggleMenuItemActive,
  toggleMenuVariantActive,
  toggleMenuAddOnActive,
} from "./menu.service.js";
import {
  confirmGlobalProductNotSold,
  getGlobalProductCoverageReport,
  reopenGlobalProductCoverage,
  remapGlobalProductKey,
} from "./globalProductCoverage.service.js";
import { isGlobalProductMappingOwner } from "./globalProductCoverage.rules.js";


// ============================================================
// HELPERS
// ============================================================

const readOutletId = (
  value: unknown
): string | null => {
  if (
    typeof value !== "string" ||
    !value.trim()
  ) {
    return null;
  }

  return value.trim();
};


const requireOutletId = (
  value: unknown
): string => {
  const outletId =
    readOutletId(value);

  if (!outletId) {
    throw new Error(
      "Outlet ID is required"
    );
  }

  return outletId;
};


// ============================================================
// CUSTOMER / AGENT MENU
//
// Public endpoint.
// Outlet ID is intentionally supplied by the caller because
// customer/agent requests are not admin-authenticated here.
// ============================================================

export const getMenu =
  async (
    req: Request,
    res: Response
  ): Promise<void> => {
    try {
      const outletId =
        requireOutletId(
          req.query.outletId
        );

      const menu =
        await getAllMenuItems(
          outletId
        );

      res.status(200).json({
        success: true,

        count:
          menu.length,

        data:
          menu,
      });
    } catch (error) {
      console.error(
        "Get menu error:",
        error
      );

      res.status(400).json({
        success: false,

        message:
          error instanceof Error
            ? error.message
            : "Failed to fetch menu",
      });
    }
  };



/**
 * CUSTOMER HOME - POPULAR MENU
 *
 * Public endpoint.
 * Outlet ID is supplied by the customer app.
 */
export const getPopularMenu =
  async (
    req: Request,
    res: Response
  ): Promise<void> => {
    try {
      const outletId =
        requireOutletId(
          req.query.outletId
        );

      const rawLimit =
        typeof req.query.limit === "string"
          ? Number(req.query.limit)
          : 6;

      const menu =
        await getPopularMenuItems(
          outletId,
          rawLimit
        );

      res.status(200).json({
        success: true,
        count: menu.length,
        data: menu,
      });
    } catch (error) {
      console.error(
        "Get popular menu error:",
        error
      );

      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to fetch popular menu",
      });
    }
  };
/**
 * CUSTOMER HOME - RECENTLY ADDED
 *
 * Public endpoint.
 */
export const getRecentMenu =
  async (
    req: Request,
    res: Response
  ): Promise<void> => {
    try {
      const outletId =
        requireOutletId(
          req.query.outletId
        );

      const rawLimit =
        typeof req.query.limit === "string"
          ? Number(req.query.limit)
          : 6;

      const menu =
        await getRecentMenuItems(
          outletId,
          rawLimit
        );

      res.status(200).json({
        success: true,
        count: menu.length,
        data: menu,
      });
    } catch (error) {
      console.error(
        "Get recent menu error:",
        error
      );

      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to fetch recently added menu",
      });
    }
  };

// ============================================================
// ADMIN - GET ALL MENU
//
// OWNER:
//   - Can view all outlets when no outletId is supplied.
//   - Can optionally filter to one outlet.
//
// MANAGER:
//   - MUST use req.admin.outletId.
//   - Client-supplied outletId is ignored for authorization.
//   - If client supplies another outletId, request is rejected.
// ============================================================

export const getAdminMenu =
  async (
    req: AuthenticatedAdminRequest,
    res: Response
  ): Promise<void> => {
    try {
      const requestedOutletId =
        readOutletId(
          req.query.outletId
        );

      // --------------------------------------------------------
      // MANAGER
      // --------------------------------------------------------

      if (
        req.admin?.role ===
        "manager"
      ) {
        const managerOutletId =
          req.admin.outletId;

        if (!managerOutletId) {
          res.status(403).json({
            success: false,
            message:
              "Manager is not assigned to an outlet",
          });

          return;
        }

        if (
          requestedOutletId &&
          requestedOutletId !==
            managerOutletId
        ) {
          res.status(403).json({
            success: false,
            message:
              "Manager cannot access another outlet",
          });

          return;
        }

        const menu =
          await getAllMenuItemsAdmin(
            managerOutletId
          );

        res.status(200).json({
          success: true,

          count:
            menu.length,

          data:
            menu,
        });

        return;
      }

      // --------------------------------------------------------
      // OWNER
      // --------------------------------------------------------

      const menu =
        await getAllMenuItemsAdmin(
          requestedOutletId ??
            undefined
        );

      res.status(200).json({
        success: true,

        count:
          menu.length,

        data:
          menu,
      });
    } catch (error) {
      console.error(
        "Get admin menu error:",
        error
      );

      res.status(400).json({
        success: false,

        message:
          error instanceof Error
            ? error.message
            : "Failed to fetch admin menu",
      });
    }
  };


// ============================================================
// GET PRICE
//
// Public endpoint.
// ============================================================

export const getPrice =
  async (
    req: Request,
    res: Response
  ): Promise<void> => {
    try {
      const {
        item,
        size,
        outletId,
      } = req.query;

      if (
        typeof item !== "string" ||
        typeof size !== "string"
      ) {
        res.status(400).json({
          success: false,
          message:
            "Item and size are required",
        });

        return;
      }

      const price =
        await getItemPrice(
          requireOutletId(
            outletId
          ),
          item,
          size
        );

      res.status(200).json({
        success: true,

        item,

        size,

        price,
      });
    } catch (error) {
      res.status(404).json({
        success: false,

        message:
          error instanceof Error
            ? error.message
            : "Something went wrong",
      });
    }
  };


// ============================================================
// ADMIN - CREATE
//
// OWNER ONLY
//
// Owner must explicitly provide outletId because owner can
// manage multiple outlets.
// ============================================================

export const createMenuItemController =
  async (
    req: AuthenticatedAdminRequest,
    res: Response
  ): Promise<void> => {
    try {
      const {
        outletId,
        globalProductKey,
        name,
        category,
        description,
        variants,
        addOns,
        active,
      } = req.body ?? {};

      if (
        typeof name !== "string" ||
        !name.trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "Menu item name is required",
        });

        return;
      }

      if (
        typeof category !== "string" ||
        !category.trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "Category is required",
        });

        return;
      }

      if (
        variants !== undefined &&
        !Array.isArray(variants)
      ) {
        res.status(400).json({
          success: false,
          message:
            "Variants must be an array",
        });

        return;
      }

      if (
        addOns !== undefined &&
        !Array.isArray(addOns)
      ) {
        res.status(400).json({
          success: false,
          message:
            "Add-ons must be an array",
        });

        return;
      }

      // Create route is owner-only.
      const targetOutletId =
        requireOutletId(
          outletId
        );

      const item =
        await createMenuItem({
          outletId:
            targetOutletId,

          globalProductKey,

          name,

          category,

          description,

          variants,

          addOns,

          active,
        });

      res.status(201).json({
        success: true,

        data:
          item,
      });
    } catch (error) {
      console.error(
        "Create menu item error:",
        error
      );

      res.status(400).json({
        success: false,

        message:
          error instanceof Error
            ? error.message
            : "Failed to create menu item",
      });
    }
  };


// ============================================================
// ADMIN - UPDATE
//
// OWNER ONLY
//
// Owner explicitly chooses the outlet.
// Manager cannot reach this route because the route is
// owner-only.
// ============================================================

export const updateMenuItemController =
  async (
    req: AuthenticatedAdminRequest & Request<{
      id: string;
    }>,
    res: Response
  ): Promise<void> => {
    try {
      const {
        id,
      } = req.params;

      const outletId =
        requireOutletId(
          req.body?.outletId
        );

      const item =
        await updateMenuItem(
          outletId,
          id,
          req.body,
          req.admin?.id ?? "system",
        );

      res.status(200).json({
        success: true,

        data:
          item,
      });
    } catch (error) {
      console.error(
        "Update menu item error:",
        error
      );

      res.status(400).json({
        success: false,

        message:
          error instanceof Error
            ? error.message
            : "Failed to update menu item",
      });
    }
  };


// ============================================================
// ADMIN - ACTIVATE / DEACTIVATE
//
// OWNER + MANAGER
//
// OWNER:
//   - Must provide outletId because owner manages multiple
//     outlets.
//
// MANAGER:
//   - Must use req.admin.outletId.
//   - Cannot switch to another outlet using request body.
// ============================================================

export const toggleMenuItemController =
  async (
    req: AuthenticatedAdminRequest & Request<{
      id: string;
    }>,
    res: Response
  ): Promise<void> => {
    try {
      const {
        id,
      } = req.params;

      const {
        active,
      } = req.body ?? {};

      if (
        typeof active !== "boolean"
      ) {
        res.status(400).json({
          success: false,
          message:
            "active must be boolean",
        });

        return;
      }

      // --------------------------------------------------------
      // MANAGER
      // --------------------------------------------------------

      if (
        req.admin?.role ===
        "manager"
      ) {
        const managerOutletId =
          req.admin.outletId;

        if (!managerOutletId) {
          res.status(403).json({
            success: false,
            message:
              "Manager is not assigned to an outlet",
          });

          return;
        }

        const requestedOutletId =
          readOutletId(
            req.body?.outletId
          );

        if (
          requestedOutletId &&
          requestedOutletId !==
            managerOutletId
        ) {
          res.status(403).json({
            success: false,
            message:
              "Manager cannot access another outlet",
          });

          return;
        }

        const item =
          await toggleMenuItemActive(
            managerOutletId,
            id,
            active,
            req.admin?.id ?? "system",
          );

        res.status(200).json({
          success: true,

          data:
            item,
        });

        return;
      }

      // --------------------------------------------------------
      // OWNER
      // --------------------------------------------------------

      const ownerOutletId =
        requireOutletId(
          req.body?.outletId
        );

      const item =
        await toggleMenuItemActive(
          ownerOutletId,
          id,
          active,
          req.admin?.id ?? "system",
        );

      res.status(200).json({
        success: true,

        data:
          item,
      });
    } catch (error) {
      console.error(
        "Toggle menu item error:",
        error
      );

      res.status(400).json({
        success: false,

        message:
          error instanceof Error
            ? error.message
            : "Failed to update menu status",
      });
    }
  };

export const toggleMenuVariantController = async (
  req: AuthenticatedAdminRequest & Request<{ id: string; variantName: string }>,
  res: Response,
): Promise<void> => {
  try {
    const { id, variantName } = req.params;
    const active = req.body?.active;
    if (typeof active !== "boolean") {
      res.status(400).json({ success: false, message: "active must be boolean" });
      return;
    }

    if (req.admin?.role === "manager") {
      const managerOutletId = req.admin.outletId;
      if (!managerOutletId) {
        res.status(403).json({ success: false, message: "Manager is not assigned to an outlet" });
        return;
      }
      const requestedOutletId = readOutletId(req.body?.outletId);
      if (requestedOutletId && requestedOutletId !== managerOutletId) {
        res.status(403).json({ success: false, message: "Manager cannot access another outlet" });
        return;
      }
      const item = await toggleMenuVariantActive(managerOutletId, id, variantName, active);
      res.status(200).json({ success: true, data: item });
      return;
    }

    const outletId = requireOutletId(req.body?.outletId);
    const item = await toggleMenuVariantActive(outletId, id, variantName, active);
    res.status(200).json({ success: true, data: item });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to update variant status",
    });
  }
};

export const toggleMenuAddOnController = async (
  req: AuthenticatedAdminRequest & Request<{ id: string; addOnName: string }>,
  res: Response,
): Promise<void> => {
  try {
    const { id, addOnName } = req.params;
    const active = req.body?.active;
    if (typeof active !== "boolean") {
      res.status(400).json({ success: false, message: "active must be boolean" });
      return;
    }

    if (req.admin?.role === "manager") {
      const managerOutletId = req.admin.outletId;
      if (!managerOutletId) {
        res.status(403).json({ success: false, message: "Manager is not assigned to an outlet" });
        return;
      }
      const requestedOutletId = readOutletId(req.body?.outletId);
      if (requestedOutletId && requestedOutletId !== managerOutletId) {
        res.status(403).json({ success: false, message: "Manager cannot access another outlet" });
        return;
      }
      const item = await toggleMenuAddOnActive(managerOutletId, id, addOnName, active);
      res.status(200).json({ success: true, data: item });
      return;
    }

    const outletId = requireOutletId(req.body?.outletId);
    const item = await toggleMenuAddOnActive(outletId, id, addOnName, active);
    res.status(200).json({ success: true, data: item });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to update add-on status",
    });
  }
};





/**
 * Owner-only read endpoint for the Admin Global Product Mapping screen.
 * It loads targeting keys from the persisted coupon and delegates all
 * coverage classification to the existing coverage service.
 */
export const getGlobalProductCoverageReportController = async (
  req: AuthenticatedAdminRequest & Request<{ couponId: string }>,
  res: Response,
): Promise<void> => {
  try {
    if (!req.admin || !isGlobalProductMappingOwner(req.admin.role)) {
      res.status(403).json({ success: false, message: "Only the owner can view global product mapping coverage" });
      return;
    }

    const couponId = String(req.params?.couponId ?? "");
    if (!mongoose.isValidObjectId(couponId)) {
      res.status(400).json({ success: false, message: "Valid coupon ID is required" });
      return;
    }

    const coupon = await CustomerCoupon.findById(couponId)
      .select("code scope selectedProductKeys excludedProductKeys")
      .lean();

    if (!coupon) {
      res.status(404).json({ success: false, message: "Customer coupon not found" });
      return;
    }
    if (coupon.scope !== "all_outlets") {
      res.status(409).json({ success: false, message: "Global product coverage is available only for explicit All Outlets coupons" });
      return;
    }

    const report = await getGlobalProductCoverageReport(
      coupon.code,
      [...(coupon.selectedProductKeys ?? []), ...(coupon.excludedProductKeys ?? [])],
    );
    res.status(200).json({ success: true, data: report });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to load global product mapping coverage",
    });
  }
};


/** Owner-only explicit confirmation that a selected global product key is not sold at an active outlet. */
export const confirmGlobalProductNotSoldController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    if (!req.admin || !isGlobalProductMappingOwner(req.admin.role)) {
      res.status(403).json({ success: false, message: "Only the owner can confirm cross-outlet product coverage" });
      return;
    }
    const result = await confirmGlobalProductNotSold({
      outletId: String(req.body?.outletId ?? ""),
      globalProductKey: String(req.body?.globalProductKey ?? ""),
      reason: String(req.body?.reason ?? ""),
      adminId: req.admin.id,
    });
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    res.status(400).json({ success: false, message: error instanceof Error ? error.message : "Failed to confirm product coverage" });
  }
};

/** Reopens a previous not-sold confirmation while retaining its audit history. */
export const reopenGlobalProductCoverageController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    if (!req.admin || !isGlobalProductMappingOwner(req.admin.role)) {
      res.status(403).json({ success: false, message: "Only the owner can reopen cross-outlet product coverage" });
      return;
    }
    const result = await reopenGlobalProductCoverage({
      outletId: String(req.body?.outletId ?? ""),
      globalProductKey: String(req.body?.globalProductKey ?? ""),
      reason: String(req.body?.reason ?? ""),
      adminId: req.admin.id,
    });
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    res.status(400).json({ success: false, message: error instanceof Error ? error.message : "Failed to reopen product coverage" });
  }
};


/** Owner-only explicit, audited remap of an already assigned global product key. */
export const remapGlobalProductKeyController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    if (!req.admin || !isGlobalProductMappingOwner(req.admin.role)) {
      res.status(403).json({ success: false, message: "Only the owner can remap global product identities" });
      return;
    }
    const result = await remapGlobalProductKey({
      outletId: String(req.body?.outletId ?? ""),
      menuItemId: String(req.body?.menuItemId ?? ""),
      newGlobalProductKey: String(req.body?.newGlobalProductKey ?? ""),
      confirmPreviousKeyNotSold: req.body?.confirmPreviousKeyNotSold === true,
      reason: String(req.body?.reason ?? ""),
      adminId: req.admin.id,
    });
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    res.status(409).json({ success: false, message: error instanceof Error ? error.message : "Failed to remap global product identity" });
  }
};
