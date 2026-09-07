import type {
  Response,
} from "express";

import type {
  AuthenticatedCounterRequest,
} from "../counter/counterAuth.middleware.js";

import type {
  AuthenticatedAdminRequest,
} from "../admin/adminAuth.middleware.js";

import {
  createPayment,
  getAllPayments,
  getPaymentByOrder,
  markPaymentAsFailed,
  markPaymentAsPaid,
  markCustomerCodAsPaid,
} from "./payment.service.js";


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