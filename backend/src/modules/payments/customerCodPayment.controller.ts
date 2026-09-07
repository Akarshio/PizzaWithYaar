import type {
  Response,
} from "express";

import type {
  AuthenticatedAdminRequest,
} from "../admin/adminAuth.middleware.js";

import {
  markCustomerCodAsPaid,
} from "./customerCodPayment.service.js";


// ============================================================
// ADMIN / MANAGER - CUSTOMER COD PAYMENT COLLECTION
// ============================================================

export const markCustomerCodPaidController =
  async (
    req: AuthenticatedAdminRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const orderId =
        typeof req.params.orderId ===
        "string"
          ? req.params.orderId.trim()
          : "";

      const outletId =
        typeof req.body?.outletId ===
        "string"
          ? req.body.outletId.trim()
          : req.admin?.outletId ?? "";

      if (!orderId) {
        res.status(400).json({
          success: false,
          message:
            "Order ID is required",
        });

        return;
      }

      if (!outletId) {
        res.status(403).json({
          success: false,
          message:
            "Outlet is required",
        });

        return;
      }

      // ------------------------------------------------------
      // MANAGER MUST STAY WITHIN ASSIGNED OUTLET
      // ------------------------------------------------------

      if (
        req.admin?.role ===
          "manager" &&
        req.admin.outletId !==
          outletId
      ) {
        res.status(403).json({
          success: false,
          message:
            "Manager cannot access another outlet",
        });

        return;
      }

      const result =
        await markCustomerCodAsPaid(
          orderId,
          outletId,
        );

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      console.error(
        "Mark customer COD paid error:",
        error,
      );

      res.status(400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to collect customer COD payment",
      });
    }
  };