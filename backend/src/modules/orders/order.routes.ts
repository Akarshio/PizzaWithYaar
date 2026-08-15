import { Router } from "express";

import {
  calculateOrderController,
  createOrderController,
  getAllOrdersController,
  updateOrderStatusController,
} from "./order.controller.js";

import {
  requireAdminAuth,
  requireAdminRole,
} from "../admin/adminAuth.middleware.js";

const router = Router();


// ============================================================
// ADMIN - GET ALL ORDERS
// Owner + Manager
// ============================================================

router.get(
  "/",
  requireAdminAuth,
  requireAdminRole(
    "owner",
    "manager"
  ),
  getAllOrdersController
);


// ============================================================
// ADMIN - UPDATE ORDER STATUS
// Owner + Manager
// ============================================================

router.patch(
  "/:orderId/status",
  requireAdminAuth,
  requireAdminRole(
    "owner",
    "manager"
  ),
  updateOrderStatusController
);


// ============================================================
// CUSTOMER / COUNTER - CALCULATE ORDER
// NO ADMIN AUTH
// ============================================================

router.post(
  "/calculate",
  calculateOrderController
);


// ============================================================
// CUSTOMER / COUNTER - CREATE ORDER
// NO ADMIN AUTH
// ============================================================

router.post(
  "/",
  createOrderController
);


export default router;