import type {
  Request,
  Response,
} from "express";

import type {
  AuthenticatedCounterRequest,
} from "../counter/counterAuth.middleware.js";

import type {
  AuthenticatedAdminRequest,
} from "../admin/adminAuth.middleware.js";

import type {
  AuthenticatedCustomerRequest,
} from "../customers/customerAuth.middleware.js";

import {
  createPayment,
  getAllPayments,
  getPaymentByOrder,
  markPaymentAsFailed,
  markPaymentAsPaid,
  markCustomerCodAsPaid,
  getCustomerUpiConfig,
  recordCustomerUpiResult,
} from "./payment.service.js";

import {
  createCashfreeOrderForCustomerPayment,
  processCashfreeWebhook,
  syncCashfreeCustomerPayment,
  verifyCashfreeWebhookSignature,
} from "./cashfree.service.js";

import {
  findPaymentAttemptById,
  getBlockingCustomerPaymentAttempt,
  requestPaymentAttemptCancellation,
} from "./payment-attempt.service.js";

import {
  reconcilePaymentAttempts,
} from "./payment-attempt.worker.js";


// ============================================================
// CUSTOMER - UPI CONFIG
// ============================================================

export const getCustomerUpiConfigController =
  async (
    req: AuthenticatedCustomerRequest,
    res: Response,
  ): Promise<void> => {
    try {
      if (!req.customer?.id) {
        res.status(401).json({
          success: false,
          message: "Customer authentication required",
        });
        return;
      }

      const config = getCustomerUpiConfig();
      res.status(200).json({
        success: true,
        data: config,
      });
    } catch (error) {
      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "UPI configuration is unavailable",
      });
    }
  };

// ============================================================
// CUSTOMER - RECORD UPI INTENT RESULT
// ============================================================

export const recordCustomerUpiResultController =
  async (
    req: AuthenticatedCustomerRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const customerId = req.customer?.id;
      if (!customerId) {
        res.status(401).json({
          success: false,
          message: "Customer authentication required",
        });
        return;
      }

      const {
        paymentId,
        transactionReference,
        appPackage,
        appVerified,
        status,
        providerTransactionId,
        responseCode,
        message,
      } = req.body ?? {};

      if (
        typeof paymentId !== "string" ||
        typeof transactionReference !== "string" ||
        typeof appPackage !== "string" ||
        typeof appVerified !== "boolean" ||
        !["SUCCESS", "FAILED", "CANCELLED", "UNKNOWN"].includes(status)
      ) {
        res.status(400).json({
          success: false,
          message: "Invalid UPI payment result",
        });
        return;
      }

      const result = await recordCustomerUpiResult(
        customerId,
        {
          paymentId: paymentId.trim(),
          transactionReference: transactionReference.trim(),
          appPackage: appPackage.trim(),
          appVerified,
          status,
          providerTransactionId:
            typeof providerTransactionId === "string"
              ? providerTransactionId.trim()
              : undefined,
          responseCode:
            typeof responseCode === "string"
              ? responseCode.trim()
              : undefined,
          message:
            typeof message === "string"
              ? message.trim()
              : undefined,
        },
      );

      res.status(200).json({
        success: true,
        data: {
          payment: result.payment,
          order: result.order,
          status: result.status,
          alreadyFinalized: result.alreadyFinalized,
        },
      });
    } catch (error) {
      console.error("Record customer UPI result error:", error);
      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to record UPI payment result",
      });
    }
  };


// ============================================================
// CUSTOMER - CASHFREE CREATE ORDER
// ============================================================

export const createCustomerCashfreeOrderController =
  async (
    req: AuthenticatedCustomerRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const customerId = req.customer?.id;
      const paymentId = req.body?.paymentId;

      if (!customerId) {
        res.status(401).json({
          success: false,
          message: "Customer authentication required",
        });
        return;
      }

      if (typeof paymentId !== "string" || !paymentId.trim()) {
        res.status(400).json({
          success: false,
          message: "Payment ID is required",
        });
        return;
      }

      const result = await createCashfreeOrderForCustomerPayment(
        customerId,
        paymentId.trim(),
      );

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      console.error("Create customer Cashfree order error:", error);
      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to create Cashfree payment order",
      });
    }
  };

// ============================================================
// CUSTOMER - CASHFREE PAYMENT STATUS
// ============================================================

export const getCustomerCashfreePaymentStatusController =
  async (
    req: AuthenticatedCustomerRequest & { params: { paymentId: string } },
    res: Response,
  ): Promise<void> => {
    try {
      const customerId = req.customer?.id;
      const paymentId = req.params.paymentId;

      if (!customerId) {
        res.status(401).json({
          success: false,
          message: "Customer authentication required",
        });
        return;
      }

      const result = await syncCashfreeCustomerPayment(
        paymentId,
        customerId,
      );

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      console.error("Get customer Cashfree status error:", error);
      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to verify Cashfree payment status",
      });
    }
  };

type RawBodyRequest = Request & {
  rawBody?: Buffer;
};


// ============================================================
// INTERNAL - PAYMENT ATTEMPT RECONCILIATION
//
// Cloud Scheduler/Cloud Run Job can invoke this endpoint. The
// process-local timer remains only as a best-effort fallback.
// ============================================================

export const reconcilePaymentAttemptsController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const expectedSecret = process.env.PWY_PAYMENT_RECONCILIATION_SECRET?.trim();
  const suppliedSecret = String(req.header("x-pwy-reconciliation-secret") ?? "").trim();

  if (!expectedSecret || suppliedSecret !== expectedSecret) {
    res.status(401).json({ success: false, message: "Unauthorized" });
    return;
  }

  try {
    await reconcilePaymentAttempts();
    res.status(200).json({ success: true });
  } catch (error) {
    console.error("Payment reconciliation endpoint failed:", error);
    res.status(500).json({
      success: false,
      message: error instanceof Error ? error.message : "Payment reconciliation failed",
    });
  }
};


// ============================================================
// CUSTOMER - ACTIVE PAYMENT ATTEMPT
// ============================================================

export const getCustomerActivePaymentAttemptController =
  async (
    req: AuthenticatedCustomerRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const customerId = req.customer?.id;
      if (!customerId) {
        res.status(401).json({ success: false, message: "Customer authentication required" });
        return;
      }

      const attempt = await getBlockingCustomerPaymentAttempt(customerId);
      res.status(200).json({
        success: true,
        data: attempt,
      });
    } catch (error) {
      console.error("Get active customer payment attempt error:", error);
      res.status(400).json({
        success: false,
        message: error instanceof Error ? error.message : "Failed to load active payment",
      });
    }
  };

export const getCustomerPaymentAttemptStatusController =
  async (
    req: AuthenticatedCustomerRequest & { params: { attemptId: string } },
    res: Response,
  ): Promise<void> => {
    try {
      const customerId = req.customer?.id;
      const attemptId = String(req.params.attemptId || "").trim();
      if (!customerId) {
        res.status(401).json({ success: false, message: "Customer authentication required" });
        return;
      }
      if (!attemptId) {
        res.status(400).json({ success: false, message: "Payment attempt ID is required" });
        return;
      }

      const attempt = await findPaymentAttemptById(attemptId, customerId);
      if (!attempt) {
        res.status(404).json({ success: false, message: "Payment attempt not found" });
        return;
      }

      const result = await syncCashfreeCustomerPayment(
        String(attempt.paymentId),
        customerId,
      );
      const refreshed = await findPaymentAttemptById(attemptId, customerId);
      res.status(200).json({
        success: true,
        data: {
          ...refreshed,
          status: result.status,
          attemptStatus: refreshed?.status ?? result.status,
          cashfreeOrderId: result.cashfreeOrderId ?? refreshed?.cashfreeOrderId,
          cashfreePaymentId: result.cashfreePaymentId ?? refreshed?.cashfreePaymentId,
          cashfreeStatus: result.cashfreeStatus ?? refreshed?.lastCashfreeStatus,
          reconciliationDeadlineAt:
            refreshed?.reconciliationDeadlineAt ??
            result.reconciliationDeadlineAt,
          syncStatus: result.status,
        },
      });
    } catch (error) {
      console.error("Get customer payment attempt status error:", error);
      res.status(400).json({
        success: false,
        message: error instanceof Error ? error.message : "Failed to load payment attempt status",
      });
    }
  };

export const cancelCustomerPaymentAttemptController =
  async (
    req: AuthenticatedCustomerRequest & { params: { attemptId: string } },
    res: Response,
  ): Promise<void> => {
    try {
      const customerId = req.customer?.id;
      const attemptId = String(req.params.attemptId || "").trim();
      if (!customerId) {
        res.status(401).json({ success: false, message: "Customer authentication required" });
        return;
      }
      if (!attemptId) {
        res.status(400).json({ success: false, message: "Payment attempt ID is required" });
        return;
      }

      const attempt = await requestPaymentAttemptCancellation(attemptId, customerId);
      res.status(200).json({ success: true, data: attempt });
    } catch (error) {
      console.error("Cancel customer payment attempt error:", error);
      res.status(400).json({
        success: false,
        message: error instanceof Error ? error.message : "Failed to cancel payment attempt",
      });
    }
  };

// ============================================================
// CASHFREE WEBHOOK
//
// Public route. Cashfree authenticates it with the webhook
// signature; customer authentication must NOT be required.
// ============================================================

export const cashfreeWebhookController =
  async (
    req: RawBodyRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const signature = String(req.get("x-webhook-signature") || "").trim();
      const timestamp = String(req.get("x-webhook-timestamp") || "").trim();
      const rawBody = req.rawBody?.toString("utf8") ?? "";

      if (!signature || !timestamp || !rawBody) {
        res.status(400).json({
          success: false,
          message: "Invalid Cashfree webhook request",
        });
        return;
      }

      verifyCashfreeWebhookSignature(
        signature,
        timestamp,
        rawBody,
      );

      const result = await processCashfreeWebhook(rawBody, timestamp);

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      console.error("Cashfree webhook processing error:", error);
      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Invalid Cashfree webhook",
      });
    }
  };

// ============================================================
// CREATE PAYMENT
// ============================================================

export const createPaymentController =
  async (
    req: AuthenticatedCounterRequest,
    res: Response
  ): Promise<void> => {

    try {

      const {
        orderId,
        method,
      } = req.body ?? {};

      if (
        typeof orderId !== "string" ||
        !orderId.trim() ||
        !["upi", "cash"].includes(
          method
        )
      ) {
        res.status(400).json({
          success: false,
          message:
            "Valid orderId and payment method are required",
        });

        return;
      }

      const outletId =
        req.counter?.outletId;

      if (!outletId) {
        res.status(403).json({
          success: false,
          message:
            "Outlet not assigned to counter",
        });

        return;
      }

      const result =
        await createPayment(
          orderId.trim(),
          method,
          outletId
        );

      res.status(201).json({
        success: true,
        data: result,
      });

    } catch (error) {

      console.error(
        "Create payment error:",
        error
      );

      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to create payment",
      });
    }
  };


// ============================================================
// MARK PAYMENT AS PAID
//
// EXISTING PwyAgent / COUNTER FLOW
//
// DO NOT CHANGE THIS FLOW.
// ============================================================

export const markPaymentPaidController =
  async (
    req: AuthenticatedCounterRequest & {
      params: {
        id: string;
      };
    },
    res: Response
  ): Promise<void> => {

    try {

      const {
        transactionId,
      } = req.body ?? {};

      const outletId =
        req.counter?.outletId;

      if (!outletId) {
        res.status(403).json({
          success: false,
          message:
            "Outlet not assigned to counter",
        });

        return;
      }

      const payment =
        await markPaymentAsPaid(
          req.params.id,
          transactionId,
          outletId
        );

      res.status(200).json({
        success: true,
        data: payment,
      });

    } catch (error) {

      console.error(
        "Mark payment paid error:",
        error
      );

      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to mark payment as paid",
      });
    }
  };


// ============================================================
// CUSTOMER COD - MARK CASH COLLECTED
//
// OWNER + MANAGER
//
// This is a completely separate flow from
// markPaymentPaidController.
//
// PwyAgent / counter payment flow is untouched.
// ============================================================

export const markCustomerCodPaidController =
  async (
    req: AuthenticatedAdminRequest & {
      params: {
        orderId: string;
      };
    },
    res: Response
  ): Promise<void> => {

    try {

      const orderId =
        Array.isArray(
          req.params.orderId
        )
          ? req.params.orderId[0]
          : req.params.orderId;

      if (
        typeof orderId !==
          "string" ||
        !orderId.trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "Order ID is required",
        });

        return;
      }

      let outletId:
        | string
        | null = null;


      // ------------------------------------------------------
      // MANAGER
      // ------------------------------------------------------

      if (
        req.admin?.role ===
        "manager"
      ) {

        outletId =
          req.admin.outletId ??
          null;

        if (!outletId) {
          res.status(403).json({
            success: false,
            message:
              "Manager is not assigned to an outlet",
          });

          return;
        }

      }


      // ------------------------------------------------------
      // OWNER
      // ------------------------------------------------------

      else if (
        req.admin?.role ===
        "owner"
      ) {

        const requestedOutletId =
          typeof req.body?.outletId ===
          "string"
            ? req.body.outletId.trim()
            : "";

        if (!requestedOutletId) {
          res.status(400).json({
            success: false,
            message:
              "outletId is required for owner",
          });

          return;
        }

        outletId =
          requestedOutletId;

      }


      // ------------------------------------------------------
      // INVALID ROLE
      // ------------------------------------------------------

      else {

        res.status(403).json({
          success: false,
          message:
            "Insufficient permissions",
        });

        return;
      }


      // ------------------------------------------------------
      // FINAL NULL SAFETY CHECK
      //
      // TypeScript now knows outletId is a string.
      // ------------------------------------------------------

      if (!outletId) {
        res.status(403).json({
          success: false,
          message:
            "Outlet could not be resolved",
        });

        return;
      }


      // ------------------------------------------------------
      // CUSTOMER COD PAYMENT SETTLEMENT
      // ------------------------------------------------------

      const result =
        await markCustomerCodAsPaid(
          orderId.trim(),
          outletId,
        );

      res.status(200).json({
        success: true,
        data: result,
      });

    } catch (error) {

      console.error(
        "Mark customer COD paid error:",
        error
      );

      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to mark customer COD as paid",
      });
    }
  };


// ============================================================
// MARK PAYMENT AS FAILED
// ============================================================

export const markPaymentFailedController =
  async (
    req: AuthenticatedCounterRequest & {
      params: {
        id: string;
      };
    },
    res: Response
  ): Promise<void> => {

    try {

      const outletId =
        req.counter?.outletId;

      if (!outletId) {
        res.status(403).json({
          success: false,
          message:
            "Outlet not assigned to counter",
        });

        return;
      }

      const payment =
        await markPaymentAsFailed(
          req.params.id,
          outletId
        );

      res.status(200).json({
        success: true,
        data: payment,
      });

    } catch (error) {

      console.error(
        "Mark payment failed error:",
        error
      );

      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to mark payment as failed",
      });
    }
  };


// ============================================================
// GET PAYMENT BY ORDER
// ============================================================

export const getPaymentController =
  async (
    req: AuthenticatedCounterRequest & {
      params: {
        orderId: string;
      };
    },
    res: Response
  ): Promise<void> => {

    try {

      const {
        orderId,
      } = req.params;

      if (
        typeof orderId !== "string" ||
        !orderId.trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "Order ID is required",
        });

        return;
      }

      const outletId =
        req.counter?.outletId;

      if (!outletId) {
        res.status(403).json({
          success: false,
          message:
            "Outlet not assigned to counter",
        });

        return;
      }

      const payment =
        await getPaymentByOrder(
          orderId.trim(),
          outletId
        );

      if (!payment) {
        res.status(404).json({
          success: false,
          message:
            "Payment not found",
        });

        return;
      }

      res.status(200).json({
        success: true,
        data: payment,
      });

    } catch (error) {

      console.error(
        "Get payment error:",
        error
      );

      res.status(500).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to get payment",
      });
    }
  };


// ============================================================
// ADMIN - GET ALL PAYMENTS
//
// OWNER:
//   no outletId -> all outlets
//   outletId -> selected outlet
//
// MANAGER:
//   authenticated outlet only
// ============================================================

export const getAdminPaymentsController =
  async (
    req: AuthenticatedAdminRequest,
    res: Response
  ): Promise<void> => {

    try {

      const requestedOutletId =
        typeof req.query.outletId ===
        "string"
          ? req.query.outletId.trim()
          : null;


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

        const payments =
          await getAllPayments(
            managerOutletId
          );

        res.status(200).json({
          success: true,
          count:
            payments.length,
          data:
            payments,
        });

        return;
      }


      // --------------------------------------------------------
      // OWNER
      // --------------------------------------------------------

      const payments =
        await getAllPayments(
          requestedOutletId ??
            undefined
        );

      res.status(200).json({
        success: true,
        count:
          payments.length,
        data:
          payments,
      });

    } catch (error) {

      console.error(
        "Get admin payments error:",
        error
      );

      res.status(500).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to fetch payments",
      });
    }
  };