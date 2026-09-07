import {
  Router,
} from "express";

import {
  createPaymentController,
  getAdminPaymentsController,
  getPaymentController,
  markPaymentFailedController,
  markPaymentPaidController,
} from "./payment.controller.js";

import {
  markCustomerCodPaidController,
} from "./customerCodPayment.controller.js";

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
// ADMIN - GET PAYMENTS
//
// OWNER + MANAGER
// ============================================================

router.get(
  "/admin",
  requireAdminAuth,

  requireAdminRole(
    "owner",
    "manager",
  ),

  getAdminPaymentsController,
);


// ============================================================
// ADMIN - CUSTOMER COD PAYMENT COLLECTION
//
// OWNER + MANAGER
//
// IMPORTANT:
// This route is deliberately above router.use(requireCounterAuth)
// so the Restaurant App can use the admin session.
// ============================================================

router.patch(
  "/admin/customer-cod/:orderId/paid",
  requireAdminAuth,

  requireAdminRole(
    "owner",
    "manager",
  ),

  markCustomerCodPaidController,
);


// ============================================================
// COUNTER PAYMENT AUTHENTICATION
// ============================================================

router.use(
  requireCounterAuth,
);


// ============================================================
// COUNTER - CREATE PAYMENT
// ============================================================

router.post(
  "/",
  createPaymentController,
);


// ============================================================
// COUNTER - GET PAYMENT BY ORDER
// ============================================================

router.get(
  "/order/:orderId",
  getPaymentController,
);


// ============================================================
// COUNTER - MARK PAID
// ============================================================

router.patch(
  "/:id/paid",
  markPaymentPaidController,
);


// ============================================================
// COUNTER - MARK FAILED
// ============================================================

router.patch(
  "/:id/failed",
  markPaymentFailedController,
);


export default router;