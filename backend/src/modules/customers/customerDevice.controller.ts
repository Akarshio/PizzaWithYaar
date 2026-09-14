import type { Response } from "express";
import type { AuthenticatedCustomerRequest } from "./customerAuth.middleware.js";
import {
  registerCustomerDevice,
  unregisterCustomerDevice,
} from "./customerDevice.service.js";

const getCustomerId = (req: AuthenticatedCustomerRequest): string => {
  const customerId = req.customer?.id;
  if (!customerId) {
    throw new Error("Customer authentication required");
  }
  return customerId;
};

const getPlatform = (value: unknown): "android" | "ios" =>
  value === "ios" ? "ios" : "android";

export const registerCustomerDeviceController = async (
  req: AuthenticatedCustomerRequest,
  res: Response,
): Promise<void> => {
  try {
    const token = req.body?.token;
    if (typeof token !== "string" || !token.trim()) {
      res.status(400).json({
        success: false,
        message: "FCM token is required",
      });
      return;
    }

    const device = await registerCustomerDevice(
      getCustomerId(req),
      token,
      getPlatform(req.body?.platform),
    );

    res.status(200).json({
      success: true,
      data: {
        deviceId: device?._id?.toString(),
        platform: device?.platform,
        active: device?.active,
        lastSeenAt: device?.lastSeenAt,
      },
    });
  } catch (error) {
    console.error("Register customer device error:", error);
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to register device",
    });
  }
};

export const unregisterCustomerDeviceController = async (
  req: AuthenticatedCustomerRequest,
  res: Response,
): Promise<void> => {
  try {
    const token = req.body?.token;
    if (typeof token !== "string" || !token.trim()) {
      res.status(400).json({
        success: false,
        message: "FCM token is required",
      });
      return;
    }

    const device = await unregisterCustomerDevice(
      getCustomerId(req),
      token,
    );

    res.status(200).json({
      success: true,
      data: {
        deactivated: Boolean(device),
      },
    });
  } catch (error) {
    console.error("Unregister customer device error:", error);
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to unregister device",
    });
  }
};
