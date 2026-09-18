import {
  getFirebaseMessaging,
} from "../../config/firebaseAdmin.js";

import {
  RestaurantDevice,
} from "./device.model.js";

export interface RestaurantNewOrderNotificationInput {
  orderId: string;
  outletId: string;
  total: number;
  paymentMethod: "cash" | "upi" | "pending";
  paymentStatus: "pending" | "paid" | "failed";
  source?: "counter" | "customer_app";
}

export const sendRestaurantNewOrderFcm =
  async (
    order: RestaurantNewOrderNotificationInput,
  ): Promise<void> => {
    try {
      const orderId = String(order.orderId ?? "").trim();
      const outletId = String(order.outletId ?? "").trim();

      if (!orderId || !outletId) {
        console.warn("[FCM ORDER] Missing orderId/outletId");
        return;
      }

      const devices =
        await RestaurantDevice.find({
          outletId,
          active: true,
          token: { $exists: true, $ne: "" },
        }).select("_id token");

      const tokens = devices
        .map((device) => device.token?.trim())
        .filter((token): token is string => Boolean(token));

      if (!tokens.length) {
        console.log("[FCM ORDER] No active restaurant devices:", outletId);
        return;
      }

      const messaging = getFirebaseMessaging();
      const CHUNK_SIZE = 500;

      for (let start = 0; start < tokens.length; start += CHUNK_SIZE) {
        const chunk = tokens.slice(start, start + CHUNK_SIZE);

        const response = await messaging.sendEachForMulticast({
          tokens: chunk,
          notification: {
            title: "New Order",
            body: `Order #${orderId} is waiting for confirmation.`,
          },
          data: {
            type: "NEW_ORDER",
            orderId,
            outletId,
            total: String(Number(order.total ?? 0)),
            paymentMethod: order.paymentMethod,
            paymentStatus: order.paymentStatus,
            source: order.source ?? "counter",
            timestamp: Date.now().toString(),
          },
          android: { priority: "high" },
        });

        console.log("[FCM ORDER] SENT:", {
          orderId,
          outletId,
          source: order.source ?? "counter",
          paymentMethod: order.paymentMethod,
          paymentStatus: order.paymentStatus,
          successCount: response.successCount,
          failureCount: response.failureCount,
          tokenCount: chunk.length,
        });

        for (let index = 0; index < response.responses.length; index += 1) {
          const result = response.responses[index];
          if (result.success) continue;

          const code = result.error?.code;
          if (
            code === "messaging/registration-token-not-registered" ||
            code === "messaging/invalid-registration-token"
          ) {
            const token = chunk[index];
            if (!token) continue;

            await RestaurantDevice.updateOne(
              { token, outletId },
              { $set: { active: false } },
            );
          }
        }
      }
    } catch (error) {
      console.error("[FCM ORDER] SEND ERROR:", error);
    }
  };

export interface RestaurantOrderAcceptedNotificationInput {
  orderId: string;
  outletId: string;
}

export const sendRestaurantOrderAcceptedFcm =
  async (
    order: RestaurantOrderAcceptedNotificationInput,
  ): Promise<void> => {
    try {
      const orderId = String(order.orderId ?? "").trim();
      const outletId = String(order.outletId ?? "").trim();

      if (!orderId || !outletId) {
        console.warn("[FCM ORDER ACCEPTED] Missing orderId/outletId");
        return;
      }

      const devices =
        await RestaurantDevice.find({
          outletId,
          active: true,
          token: { $exists: true, $ne: "" },
        }).select("_id token");

      const tokens = devices
        .map((device) => device.token?.trim())
        .filter((token): token is string => Boolean(token));

      if (!tokens.length) {
        console.log(
          "[FCM ORDER ACCEPTED] No active restaurant devices:",
          outletId,
        );
        return;
      }

      const messaging = getFirebaseMessaging();
      const CHUNK_SIZE = 500;

      for (let start = 0; start < tokens.length; start += CHUNK_SIZE) {
        const chunk = tokens.slice(start, start + CHUNK_SIZE);

        // Intentionally data-only: the Restaurant App's native FCM service
        // must receive this event while the app is backgrounded/locked so it
        // can stop the order-specific native alert immediately.
        const response = await messaging.sendEachForMulticast({
          tokens: chunk,
          data: {
            type: "ORDER_ACCEPTED",
            orderId,
            outletId,
            timestamp: Date.now().toString(),
          },
          android: {
            priority: "high",
          },
        });

        console.log("[FCM ORDER ACCEPTED] SENT:", {
          orderId,
          outletId,
          successCount: response.successCount,
          failureCount: response.failureCount,
          tokenCount: chunk.length,
        });

        for (let index = 0; index < response.responses.length; index += 1) {
          const result = response.responses[index];
          if (result.success) continue;

          const code = result.error?.code;
          if (
            code === "messaging/registration-token-not-registered" ||
            code === "messaging/invalid-registration-token"
          ) {
            const token = chunk[index];
            if (!token) continue;

            await RestaurantDevice.updateOne(
              { token, outletId },
              { $set: { active: false } },
            );
          }
        }
      }
    } catch (error) {
      // Acceptance itself must not fail because a restaurant push could not
      // be delivered. The DB acceptance has already succeeded at this point.
      console.error("[FCM ORDER ACCEPTED] SEND ERROR:", error);
    }
  };

