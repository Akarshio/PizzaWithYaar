import {
  Router,
} from "express";

import {
  calculateOrderController,
  createOrderController,
  getAllOrdersController,
  updateOrderStatusController,
  getAdminOrdersController,
  updateAdminOrderStatusController,
  acceptAdminOrderController,
  cancelAdminOrderController,

  createCustomerOrderController,
  getCustomerOrdersController,
  getCustomerOrderController,
  cancelCustomerOrderController,
} from "./order.controller.js";

import {
  getAdminLiveOrdersController,
  getAdminOrderHistoryController,
  getAdminOrderSummaryController,
  getAdminPendingOrdersController,
} from "./order.performance.controller.js";

import {
  requireCounterAuth,
} from "../counter/counterAuth.middleware.js";

import {
  requireAdminAuth,
  requireAdminRole,
} from "../admin/adminAuth.middleware.js";

import {
  requireCustomerAuth,
  requireCustomerDeviceIdentityForOrder,
} from "../customers/customerAuth.middleware.js";

const router =
  Router();

// ============================================================
// CUSTOMER
// ============================================================

// ------------------------------------------------------------
// CREATE CUSTOMER ORDER
// ------------------------------------------------------------

router.post(
  "/customer",
  requireCustomerAuth,
  requireCustomerDeviceIdentityForOrder,
  createCustomerOrderController,
);

// ------------------------------------------------------------
// GET CUSTOMER ORDERS
// ------------------------------------------------------------

router.get(
  "/customer",
  requireCustomerAuth,
  getCustomerOrdersController,
);

// ------------------------------------------------------------
// GET SINGLE CUSTOMER ORDER
// ------------------------------------------------------------

router.get(
  "/customer/:orderId",
  requireCustomerAuth,
  getCustomerOrderController,
);

// ------------------------------------------------------------
// CANCEL CUSTOMER ORDER
// ------------------------------------------------------------

router.post(
  "/customer/:orderId/cancel",
  requireCustomerAuth,
  cancelCustomerOrderController,
);

// ============================================================
// ADMIN - OPTIMIZED LIVE / HISTORY / SUMMARY / PENDING
// These routes are additive; the legacy /admin endpoint is untouched.
// ============================================================

router.get(
  "/admin/live",
  requireAdminAuth,
  requireAdminRole("owner", "manager"),
  getAdminLiveOrdersController,
);

router.get(
  "/admin/history",
  requireAdminAuth,
  requireAdminRole("owner", "manager"),
  getAdminOrderHistoryController,
);

router.get(
  "/admin/summary",
  requireAdminAuth,
  requireAdminRole("owner", "manager"),
  getAdminOrderSummaryController,
);

router.get(
  "/admin/pending",
  requireAdminAuth,
  requireAdminRole("owner", "manager"),
  getAdminPendingOrdersController,
);

// ============================================================
// ADMIN - GET ALL ORDERS
// OWNER + MANAGER
// ============================================================

router.get(
  "/admin",
  requireAdminAuth,
  requireAdminRole(
    "owner",
    "manager",
  ),
  getAdminOrdersController,
);

// ============================================================
// ADMIN - UPDATE ORDER STATUS
// OWNER + MANAGER
// ============================================================

router.patch(
  "/admin/:orderId/status",
  requireAdminAuth,
  requireAdminRole(
    "owner",
    "manager",
  ),
  updateAdminOrderStatusController,
);

// ============================================================
// ADMIN - OWNER CANCEL ORDER
// ============================================================

router.post(
  "/admin/:orderId/cancel",
  requireAdminAuth,
  requireAdminRole("owner"),
  cancelAdminOrderController,
);

// ============================================================
// ADMIN - ACCEPT / CLAIM INCOMING ORDER
// OWNER + MANAGER
// ============================================================

router.post(
  "/admin/:orderId/accept",
  requireAdminAuth,
  requireAdminRole(
    "owner",
    "manager",
  ),
  acceptAdminOrderController,
);

// ============================================================
// COUNTER - GET ALL ORDERS
// ============================================================

router.get(
  "/",
  requireCounterAuth,
  getAllOrdersController,
);

// ============================================================
// COUNTER - UPDATE ORDER STATUS
// ============================================================

router.patch(
  "/:orderId/status",
  requireCounterAuth,
  updateOrderStatusController,
);

// ============================================================
// COUNTER - CALCULATE ORDER
// ============================================================

router.post(
  "/calculate",
  requireCounterAuth,
  calculateOrderController,
);

// ============================================================
// COUNTER - CREATE ORDER
// ============================================================

router.post(
  "/",
  requireCounterAuth,
  createOrderController,
);

export default router;