import type {
  Response,
} from "express";

import type {
  AuthenticatedAdminRequest,
} from "../admin/adminAuth.middleware.js";

import {
  getFirebaseMessaging,
} from "../../config/firebaseAdmin.js";

import { createTestAlertForDevice } from "../order-alerts/orderAlertOutbox.service.js";

import {
  registerRestaurantDevice,
  unregisterRestaurantDevice,
} from "./device.service.js";


// ============================================================
// REGISTER RESTAURANT DEVICE
// ============================================================

export const registerDeviceController =
  async (
    req: AuthenticatedAdminRequest,
    res: Response,
  ): Promise<void> => {

    try {

      const { token, alertProtocolVersion, appVersion } = req.body ?? {};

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

      if (
        req.admin?.role !== "manager" &&
        req.admin?.role !== "owner"
      ) {

        res.status(403).json({
          success: false,
          message:
            "Only owner or manager can register a restaurant device",
        });

        return;
      }

      const role = req.admin.role;
      const outletId = role === "manager" ? req.admin.outletId : null;
      if (role === "manager" && (!outletId || !String(outletId).trim())) {
        res.status(403).json({ success: false, message: "Manager is not assigned to an outlet" });
        return;
      }
      const protocol = Number(alertProtocolVersion) === 2 ? 2 : 1;
      const device = await registerRestaurantDevice(token.trim(), {
        adminId: req.admin.id,
        role,
        outletId: outletId ? String(outletId) : null,
        alertProtocolVersion: protocol,
        appVersion: typeof appVersion === "string" ? appVersion : null,
      });

      res.status(200).json({
        success: true,
        data: {
          deviceId:
            device?._id?.toString(),

          outletId:
            device?.outletId?.toString() ?? null,
          role: device?.role,
          alertProtocolVersion: device?.alertProtocolVersion,
          appVersion: device?.appVersion ?? null,

          platform:
            device?.platform,

          active:
            device?.active,

          lastSeenAt:
            device?.lastSeenAt,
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
          error instanceof Error
            ? error.message
            : "Failed to register device",
      });
    }
  };


// ============================================================
// UNREGISTER RESTAURANT DEVICE
//
// The outlet is taken from the authenticated admin and is NOT
// accepted from the client.
// ============================================================

export const unregisterDeviceController =
  async (
    req: AuthenticatedAdminRequest,
    res: Response,
  ): Promise<void> => {

    try {

      const {
        token,
      } = req.body ?? {};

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

      const device = await unregisterRestaurantDevice(
        token.trim(),
        req.admin!.id,
        req.admin?.outletId ?? null,
      );

      res.status(200).json({
        success: true,
        data: {
          deactivated:
            Boolean(device),
        },
      });

    } catch (error) {

      console.error(
        "Unregister restaurant device error:",
        error,
      );

      res.status(500).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to unregister device",
      });
    }
  };



// TEST ALERT — sends only to the authenticated admin's own active device.
export const testAlertController = async (
  req: AuthenticatedAdminRequest,
  res: Response,
): Promise<void> => {
  try {
    if (!req.admin?.id) {
      res.status(403).json({ success: false, message: "Authenticated admin required" });
      return;
    }
    const result = await createTestAlertForDevice(req.admin.id);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    res.status(400).json({ success: false, message: error instanceof Error ? error.message : "Failed to send test alert" });
  }
};

// ============================================================
// TEST FCM
// ============================================================

export const testFcmController =
  async (
    req: AuthenticatedAdminRequest,
    res: Response,
  ): Promise<void> => {

    try {

      const {
        token,
      } = req.body ?? {};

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

      if (
        req.admin?.role !== "manager" &&
        req.admin?.role !== "owner"
      ) {

        res.status(403).json({
          success: false,
          message:
            "Only owner or manager can send FCM test notifications",
        });

        return;
      }

      const outletId =
        req.admin?.outletId;

      if (
        !outletId ||
        !String(outletId).trim()
      ) {

        res.status(403).json({
          success: false,
          message:
            "Admin is not assigned to an outlet",
        });

        return;
      }

      const messaging =
        getFirebaseMessaging();

      const messageId =
        await messaging.send({
          token:
            token.trim(),

          notification: {
            title:
              "New Order",

            body:
              "Test order waiting for confirmation",
          },

          data: {
            type:
              "NEW_ORDER",

            orderId:
              `TEST-PWY-${Date.now()}`,

            outletId:
              String(outletId),

            total:
              "229",

            paymentMethod:
              "cash",

            paymentStatus:
              "pending",

            source:
              "customer_app",

            timestamp:
              Date.now().toString(),
          },

          android: {
            priority:
              "high",

            notification: {
              channelId:
                "pwy_order_alert_v3",

              sound:
                "new_order",

            },
          },
        });

      console.log(
        "[FCM TEST] SENT:",
        {
          messageId,
          outletId:
            String(outletId),
        },
      );

      res.status(200).json({
        success: true,
        data: {
          messageId,
          outletId:
            String(outletId),
        },
      });

    } catch (error) {

      console.error(
        "[FCM TEST] ERROR:",
        error,
      );

      res.status(500).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "FCM test failed",
      });
    }
  };
