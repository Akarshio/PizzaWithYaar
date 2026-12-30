import type {
  Request,
  Response,
} from "express";

import type {
  AuthenticatedCustomerRequest,
} from "../customers/customerAuth.middleware.js";
import { isGoogleRoutesDistanceUnavailableError } from "../location/googleMaps.service.js";

import {
  checkCustomerAddressServiceability,
  checkCustomerServiceability,
} from "./serviceability.service.js";

const parseOptionalCartSubtotal = (
  value: unknown,
): number | undefined => {
  if (
    value === undefined ||
    value === null
  ) {
    return undefined;
  }

  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0
  ) {
    throw new Error(
      "Invalid cart subtotal",
    );
  }

  return value;
};

export const checkServiceabilityController =
  async (
    req: Request,
    res: Response,
  ): Promise<void> => {
    try {
      const {
        latitude,
        longitude,
        cartSubtotal,
      } = req.body ?? {};

      if (
        typeof latitude !== "number" ||
        typeof longitude !== "number"
      ) {
        res.status(400).json({
          success: false,
          message:
            "Latitude and longitude are required",
        });

        return;
      }

      const parsedCartSubtotal =
        parseOptionalCartSubtotal(
          cartSubtotal,
        );

      const result =
        await checkCustomerServiceability(
          latitude,
          longitude,
          parsedCartSubtotal,
        );

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      res.status(isGoogleRoutesDistanceUnavailableError(error) ? 503 : 400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to check serviceability",
      });
    }
  };

export const checkAddressServiceabilityController =
  async (
    req: AuthenticatedCustomerRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const customerId =
        req.customer?.id;

      const addressId =
        Array.isArray(req.params.id)
          ? req.params.id[0]
          : req.params.id;

      const {
        cartSubtotal,
      } = req.body ?? {};

      if (!customerId) {
        res.status(401).json({
          success: false,
          message:
            "Customer authentication required",
        });

        return;
      }

      if (!addressId) {
        res.status(400).json({
          success: false,
          message:
            "Address ID is required",
        });

        return;
      }

      const parsedCartSubtotal =
        parseOptionalCartSubtotal(
          cartSubtotal,
        );

      const result =
        await checkCustomerAddressServiceability(
          customerId,
          addressId,
          parsedCartSubtotal,
        );

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      res.status(isGoogleRoutesDistanceUnavailableError(error) ? 503 : 400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to check address serviceability",
      });
    }
  };