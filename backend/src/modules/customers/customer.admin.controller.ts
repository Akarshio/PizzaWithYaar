import type { Response } from "express";

import type {
  AuthenticatedAdminRequest,
} from "../admin/adminAuth.middleware.js";

import {
  createAdminAuditLog,
} from "../audit/audit.service.js";

import {
  setCustomerCodEligibility,
  setCustomerCodEligibilityByPhone,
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

// ============================================================
// UPDATE CUSTOMER COD ELIGIBILITY BY VERIFIED PHONE
//
// OWNER ONLY
//
// Used when a customer account has already been deleted but
// an identity-level COD restriction must still be released or
// retained. This does not require a live Customer document.
// ============================================================

export const updateCustomerCodEligibilityByPhone =
  async (
    req: AuthenticatedAdminRequest,
    res: Response,
  ) => {
    try {
      const admin = req.admin;

      if (!admin) {
        return res.status(401).json({
          success: false,
          message:
            "Admin authentication required",
        });
      }

      const phone =
        typeof req.body?.phone === "string"
          ? req.body.phone.trim()
          : "";

      if (!phone) {
        return res.status(400).json({
          success: false,
          message:
            "Phone number is required",
        });
      }

      const enabled =
        req.body?.enabled;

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

      const result =
        await setCustomerCodEligibilityByPhone(
          phone,
          enabled,
        );

      await createAdminAuditLog({
        action: enabled
          ? "CUSTOMER_COD_IDENTITY_ENABLED"
          : "CUSTOMER_COD_IDENTITY_DISABLED",

        admin: {
          id: String(admin.id),
          name: String(admin.name ?? ""),
          email: String(admin.email ?? ""),
          role: admin.role,
        },

        targetType:
          "CUSTOMER_COD_IDENTITY",

        targetId:
          result.identityHash,

        metadata: {
          cashOnDeliveryEnabled:
            result.cashOnDeliveryEnabled,
          customerId:
            result.customer?.id ?? null,
        },
      });

      return res.status(200).json({
        success: true,
        message: enabled
          ? "Customer COD identity enabled successfully"
          : "Customer COD identity blocked successfully",
        data: {
          customer: result.customer,
          cashOnDeliveryEnabled:
            result.cashOnDeliveryEnabled,
        },
      });
    } catch (error: any) {
      console.error(
        "[ADMIN CUSTOMER COD BY PHONE] UPDATE ERROR:",
        error,
      );

      return res.status(400).json({
        success: false,
        message:
          error?.message ||
          "Failed to update customer COD identity eligibility",
      });
    }
  };

