import {
  Router,
} from "express";

import {
  getMenu,
  synchronizeCartForOutlet,
  getPopularMenu,
  getRecentMenu,
  getPrice,
  getAdminMenu,
  createMenuItemController,
  updateMenuItemController,
  toggleMenuItemController,
  toggleMenuVariantController,
  toggleMenuAddOnController,
  getGlobalProductCoverageReportController,
  confirmGlobalProductNotSoldController,
  reopenGlobalProductCoverageController,
  remapGlobalProductKeyController,
} from "./menu.controller.js";

import { requireCustomerAuth } from "../customers/customerAuth.middleware.js";

import {
  requireAdminAuth,
  requireAdminRole,
} from "../admin/adminAuth.middleware.js";


const router =
  Router();


// ============================================================
// CUSTOMER / AGENT
// ============================================================

// Authenticated cart synchronization; internal global product identities stay private.
router.post("/cart-sync", requireCustomerAuth, synchronizeCartForOutlet);

// Public customer/agent menu
// Only active items are returned by getMenu.
router.get(
  "/",
  getMenu
);



// Public popular menu for Customer Home
router.get(
  "/popular",
  getPopularMenu
);

// Public recently added menu for Customer Home
router.get(
  "/recent",
  getRecentMenu
);
// Public price lookup
router.get(
  "/price",
  getPrice
);


// Owner-only read API for the existing cross-outlet coverage report.
router.get(
  "/global-product-coverage/:couponId",
  requireAdminAuth,
  requireAdminRole("owner"),
  getGlobalProductCoverageReportController,
);

// Owner-only, auditable declarations used by All Outlets coupon coverage.
router.post(
  "/global-product-coverage/not-sold",
  requireAdminAuth,
  requireAdminRole("owner"),
  confirmGlobalProductNotSoldController,
);
router.delete(
  "/global-product-coverage/not-sold",
  requireAdminAuth,
  requireAdminRole("owner"),
  reopenGlobalProductCoverageController,
);
router.post(
  "/global-product-coverage/remap",
  requireAdminAuth,
  requireAdminRole("owner"),
  remapGlobalProductKeyController,
);

// ============================================================
// ADMIN
// ============================================================

// Owner + Manager
// Can view all menu items, including inactive items.
router.get(
  "/admin",
  requireAdminAuth,
  requireAdminRole(
    "owner",
    "manager"
  ),
  getAdminMenu
);


// Owner only
// Create new menu item.
router.post(
  "/",
  requireAdminAuth,
  requireAdminRole(
    "owner"
  ),
  createMenuItemController
);


// Owner + Manager
// Activate / deactivate menu item.
router.patch(
  "/:id/active",
  requireAdminAuth,
  requireAdminRole(
    "owner",
    "manager"
  ),
  toggleMenuItemController
);




router.patch(
  "/:id/variants/:variantName/active",
  requireAdminAuth,
  requireAdminRole("owner", "manager"),
  toggleMenuVariantController,
);

router.patch(
  "/:id/addons/:addOnName/active",
  requireAdminAuth,
  requireAdminRole("owner", "manager"),
  toggleMenuAddOnController,
);

// Owner only
// Edit menu item.
router.patch(
  "/:id",
  requireAdminAuth,
  requireAdminRole(
    "owner"
  ),
  updateMenuItemController
);


export default router;
