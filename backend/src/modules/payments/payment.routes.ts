import {
  Router,
} from "express";

import {
  createPaymentController,
  getAdminPaymentsController,
  getPaymentController,
  markPaymentFailedController,
  markPaymentPaidController,
  getCustomerUpiConfigController,
  recordCustomerUpiResultController,
  createCustomerCashfreeOrderController,
  getCustomerCashfreePaymentStatusController,
  cashfreeWebhookController,
  getCustomerActivePaymentAttemptController,
  getCustomerPaymentAttemptStatusController,
  cancelCustomerPaymentAttemptController,
  reconcilePaymentAttemptsController,
} from "./payment.controller.js";

import {
  markCustomerCodPaidController,
} from "./customerCodPayment.controller.js";

import {
  requireCounterAuth,
} from "../counter/counterAuth.middleware.js";

import {
  requireCustomerAuth,
} from "../customers/customerAuth.middleware.js";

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
// CASHFREE WEBHOOK
//
// Public route: signature verification happens inside the controller.
// ============================================================

router.post(
  "/customer/cashfree/webhook",
  cashfreeWebhookController,
);

// ============================================================
// INTERNAL - PAYMENT ATTEMPT RECONCILIATION
// ============================================================

router.post(
  "/internal/reconcile-attempts",
  reconcilePaymentAttemptsController,
);

// ============================================================
// CUSTOMER - UPI / CASHFREE
//
// These routes intentionally sit before counter authentication.
// ============================================================

router.post(
  "/customer/cashfree/order",
  requireCustomerAuth,
  createCustomerCashfreeOrderController,
);

router.get(
  "/customer/cashfree/payment/:paymentId/status",
  requireCustomerAuth,
  getCustomerCashfreePaymentStatusController,
);


router.get(
  "/customer/cashfree/attempt/active",
  requireCustomerAuth,
  getCustomerActivePaymentAttemptController,
);

router.get(
  "/customer/cashfree/attempt/:attemptId/status",
  requireCustomerAuth,
  getCustomerPaymentAttemptStatusController,
);

router.post(
  "/customer/cashfree/attempt/:attemptId/cancel-request",
  requireCustomerAuth,
  cancelCustomerPaymentAttemptController,
);

router.get(
  "/customer/upi/config",
  requireCustomerAuth,
  getCustomerUpiConfigController,
);

router.post(
  "/customer/upi/result",
  requireCustomerAuth,
  recordCustomerUpiResultController,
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