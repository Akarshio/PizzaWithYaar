import type { Response } from "express";
import Customer from "./customer.model.js";
import type { AuthenticatedCustomerRequest } from "./customerAuth.middleware.js";
import { resolveCustomerCodEligibility } from "./customerCodRestriction.service.js";
import { getOutletCodAvailability } from "../outlets/outletCodRestriction.service.js";

export const getCustomerCodAvailabilityController = async (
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

    const outletId = String(req.params.outletId ?? "").trim();
    const customer = await Customer.findById(customerId);
    if (!customer || !customer.active) {
      res.status(404).json({
        success: false,
        message: "Customer account not found or inactive",
      });
      return;
    }

    // Evaluate the legacy identity-level restriction independently. This
    // preserves its existing reconciliation behavior and does not write any
    // outlet state into the customer record.
    const customerEligibility = await resolveCustomerCodEligibility(
      customer.phone,
      customer.cashOnDeliveryEnabled,
    );

    if (customer.cashOnDeliveryEnabled !== customerEligibility.enabled) {
      customer.cashOnDeliveryEnabled = customerEligibility.enabled;
      await customer.save();
    }

    const outletEligibility = await getOutletCodAvailability(outletId);
    const available = customerEligibility.enabled && outletEligibility.outletCodAvailable;
    const reasonCode = !customerEligibility.enabled
      ? "CUSTOMER_COD_DISABLED"
      : !outletEligibility.outletCodAvailable
        ? "OUTLET_COD_TEMPORARILY_UNAVAILABLE"
        : null;

    res.status(200).json({
      success: true,
      data: {
        outletId: outletEligibility.outletId,
        available,
        customerCodEligible: customerEligibility.enabled,
        outletCodAvailable: outletEligibility.outletCodAvailable,
        reasonCode,
      },
    });
  } catch (error) {
    const restrictionError = error as {
      statusCode?: number;
      code?: string;
      message?: string;
    };
    const statusCode =
      typeof restrictionError?.statusCode === "number"
        ? restrictionError.statusCode
        : 500;
    if (statusCode >= 500) {
      console.error("Get customer COD availability error:", error);
    }
    res.status(statusCode).json({
      success: false,
      ...(restrictionError?.code ? { code: restrictionError.code } : {}),
      message: restrictionError?.message ?? "Failed to check COD availability",
    });
  }
};
