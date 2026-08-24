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
} from "./order.controller.js";

import {
  requireCounterAuth,
} from "../counter/counterAuth.middleware.js";

import {
  requireAdminAuth,
  requireAdminRole,
} from "../admin/adminAuth.middleware.js";


const router =
  Router();


// ============================================================
// ADMIN - GET ALL ORDERS
//
// OWNER + MANAGER
// ============================================================

router.get(
  "/admin",
  requireAdminAuth,

  requireAdminRole(
    "owner",
    "manager"
  ),

  getAdminOrdersController
);


// ============================================================
// ADMIN - UPDATE ORDER STATUS
//
// OWNER + MANAGER
// ============================================================

router.patch(
  "/admin/:orderId/status",
  requireAdminAuth,

  requireAdminRole(
    "owner",
    "manager"
  ),

  updateAdminOrderStatusController
);


// ============================================================
// ADMIN - ACCEPT / CLAIM INCOMING ORDER
//
// OWNER + MANAGER
// ============================================================

router.post(
  "/admin/:orderId/accept",
  requireAdminAuth,

  requireAdminRole(
    "owner",
    "manager"
  ),

  acceptAdminOrderController
);


// ============================================================
// COUNTER - GET ALL ORDERS
// ============================================================

router.get(
  "/",
  requireCounterAuth,
  getAllOrdersController
);


// ============================================================
// COUNTER - UPDATE ORDER STATUS
// ============================================================

router.patch(
  "/:orderId/status",
  requireCounterAuth,
  updateOrderStatusController
);


// ============================================================
// COUNTER - CALCULATE ORDER
// ============================================================

router.post(
  "/calculate",
  requireCounterAuth,
  calculateOrderController
);


// ============================================================
// COUNTER - CREATE ORDER
// ============================================================

router.post(
  "/",
  requireCounterAuth,
  createOrderController
);


export default router;