import type { Response } from "express";

import type {
  AuthenticatedAdminRequest,
} from "../admin/adminAuth.middleware.js";

import {
  createAdminAuditLog,
} from "../audit/audit.service.js";

import {
  setCustomerCodEligibility,
} from "./customer.service.js";

// ============================================================
// UPDATE CUSTOMER COD ELIGIBILITY
//
// OWNER ONLY
//
// enabled = false -> block future COD
// enabled = true  -> allow future COD
// ============================================================

export const updateCustomerCodEligibility =
  async (
    req: AuthenticatedAdminRequest,
    res: Response,
  ) => {
    try {
      // ======================================================
      // ADMIN AUTH CHECK
      // ======================================================

      const admin = req.admin;

      if (!admin) {
        return res.status(401).json({
          success: false,
          message:
            "Admin authentication required",
        });
      }

      // ======================================================
      // CUSTOMER ID
      // ======================================================

      const customerId =
        String(
          req.params.customerId ?? "",
        ).trim();

      if (!customerId) {
        return res.status(400).json({
          success: false,
          message:
            "Customer ID is required",
        });
      }

      // ======================================================
      // ENABLED VALUE
      // ======================================================

      const {
        enabled,
      } = req.body ?? {};

      if (
        typeof enabled !==
        "boolean"
      ) {
        return res.status(400).json({
          success: false,
          message:
            "enabled must be a boolean",
        });
      }

      // ======================================================
      // UPDATE CUSTOMER COD ELIGIBILITY
      // ======================================================

      const customer =
        await setCustomerCodEligibility(
          customerId,
          enabled,
        );

      // ======================================================
      // AUDIT LOG
      // ======================================================

      await createAdminAuditLog({
        action: enabled
          ? "CUSTOMER_COD_ENABLED"
          : "CUSTOMER_COD_DISABLED",

        admin: {
          id: String(
            admin.id,
          ),

          name: String(
            admin.name ?? "",
          ),

          email: String(
            admin.email ?? "",
          ),

          role: admin.role,
        },

        targetType:
          "CUSTOMER",

        targetId:
          customer.id,

        metadata: {
          cashOnDeliveryEnabled:
            customer.cashOnDeliveryEnabled,
        },
      });

      // ======================================================
      // SUCCESS RESPONSE
      // ======================================================

      return res.status(200).json({
        success: true,

        message: enabled
          ? "Customer COD enabled successfully"
          : "Customer COD blocked successfully",

        data: customer,
      });
    } catch (error: any) {
      console.error(
        "[ADMIN CUSTOMER COD] UPDATE ERROR:",
        error,
      );

      return res.status(400).json({
        success: false,
        message:
          error?.message ||
          "Failed to update customer COD eligibility",
      });
    }
  };