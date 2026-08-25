import type {
  Response,
} from "express";

import type {
  AuthenticatedCounterRequest,
} from "../counter/counterAuth.middleware.js";

import {
  registerRestaurantDevice,
  unregisterRestaurantDevice,
} from "./device.service.js";

export const registerDeviceController =
  async (
    req: AuthenticatedCounterRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const { token } =
        req.body ?? {};

      if (
        typeof token !== "string" ||
        !token.trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "FCM token is required",
        });

        return;
      }

      const outletId =
        req.counter?.outletId;

      if (!outletId) {
        res.status(403).json({
          success: false,
          message:
            "Counter is not assigned to an outlet",
        });

        return;
      }

      const device =
        await registerRestaurantDevice(
          token,
          outletId.toString(),
        );

      res.status(200).json({
        success: true,
        data: {
          deviceId:
            device?._id?.toString(),
          outletId:
            device?.outletId?.toString(),
          platform:
            device?.platform,
          active:
            device?.active,
        },
      });
    } catch (error) {
      console.error(
        "Register restaurant device error:",
        error,
      );

      res.status(500).json({
        success: false,
        message:
          "Failed to register device",
      });
    }
  };

export const unregisterDeviceController =
  async (
    req: AuthenticatedCounterRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const { token } =
        req.body ?? {};

      if (
        typeof token !== "string" ||
        !token.trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "FCM token is required",
        });

        return;
      }

      await unregisterRestaurantDevice(
        token,
      );

      res.status(200).json({
        success: true,
      });
    } catch (error) {
      console.error(
        "Unregister restaurant device error:",
        error,
      );

      res.status(500).json({
        success: false,
        message:
          "Failed to unregister device",
      });
    }
  };