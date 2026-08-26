import mongoose from "mongoose";

import {
  Order,
} from "../orders/order.model.js";

import {
  Payment,
  PaymentMethod,
} from "./payment.model.js";

import {
  generateUpiQr,
} from "./qr.service.js";

import {
  createAuditLog,
} from "../audit/audit.service.js";

import {
  generateReceipt,
} from "../printing/print.service.js";

import {
  AgentSession,
} from "../../agent/agentSession.model.js";

import {
  createSession,
} from "../../agent/agentSession.service.js";

import {
  getFirebaseMessaging,
} from "../../config/firebaseAdmin.js";

import {
  RestaurantDevice,
} from "../devices/device.model.js";


// ============================================================
// CREATE PAYMENT
// ============================================================

export const createPayment =
  async (
    orderReference: string,
    method: PaymentMethod,
    outletId: string
  ) => {

    if (
      !outletId ||
      !outletId.trim()
    ) {
      throw new Error(
        "Outlet is required"
      );
    }

    // --------------------------------------------------------
    // FIND ORDER ONLY IN AUTHENTICATED OUTLET
    // --------------------------------------------------------

    const order =
      await Order.findOne({
        orderId:
          orderReference,

        outletId,
      });

    if (!order) {
      throw new Error(
        "Order not found"
      );
    }

    if (
      order.orderStatus ===
      "cancelled"
    ) {
      throw new Error(
        "Cancelled orders cannot receive payment"
      );
    }

    if (
      order.paymentStatus ===
      "paid"
    ) {
      throw new Error(
        "Order is already paid"
      );
    }

    // --------------------------------------------------------
    // EXISTING PENDING PAYMENT
    // --------------------------------------------------------

    const existingPayment =
      await Payment.findOne({
        orderReference,

        outletId,

        status:
          "pending",
      });

    if (existingPayment) {

      if (
        existingPayment.method !==
        method
      ) {
        throw new Error(
          `A ${existingPayment.method} payment is already pending for this order`
        );
      }

      return {
        payment:
          existingPayment,

        qr:
          method === "upi"
            ? await generateUpiQr({
                amount:
                  existingPayment.amount,

                orderId:
                  order.orderId,
              })
            : null,
      };
    }

    // --------------------------------------------------------
    // CREATE PAYMENT
    // --------------------------------------------------------

    const payment =
      await Payment.create({
        orderId:
          order._id,

        orderReference:
          order.orderId,

        outletId,

        amount:
          order.total,

        method,

        status:
          "pending",
      });

    // --------------------------------------------------------
    // UPI QR
    // --------------------------------------------------------

    let qr = null;

    if (
      method === "upi"
    ) {
      qr =
        await generateUpiQr({
          amount:
            order.total,

          orderId:
            order.orderId,
        });
    }

    return {
      payment,

      qr,
    };
  };


// ============================================================
// SEND NEW ORDER FCM
// ============================================================

const sendNewOrderFcm = async (
  order: {
    orderId: string;
    outletId: string;
    total: number;
  }
): Promise<void> => {

  try {

    const devices =
      await RestaurantDevice.find({
        outletId:
          order.outletId,

        active:
          true,

        token: {
          $exists: true,
          $ne: "",
        },
      }).select(
        "_id token"
      );

    if (
      devices.length ===
      0
    ) {
      console.log(
        "[FCM ORDER] No active restaurant devices:",
        order.outletId,
      );

      return;
    }

    const tokens =
      devices
        .map(
          (device) =>
            device.token?.trim()
        )
        .filter(
          (
            token
          ): token is string =>
            Boolean(token)
        );

    if (
      tokens.length ===
      0
    ) {
      console.log(
        "[FCM ORDER] No valid FCM tokens:",
        order.outletId,
      );

      return;
    }

    const messaging =
      getFirebaseMessaging();

    /*
     * FCM multicast limit is 500 tokens.
     * Send in chunks so a larger outlet/device
     * list does not fail.
     */
    const CHUNK_SIZE =
      500;

    for (
      let index = 0;
      index < tokens.length;
      index += CHUNK_SIZE
    ) {

      const chunk =
        tokens.slice(
          index,
          index + CHUNK_SIZE
        );

      const response =
        await messaging.sendEachForMulticast({
          tokens:
            chunk,

          data: {
            type:
              "NEW_ORDER",

            orderId:
              order.orderId,

            outletId:
              order.outletId,

            total:
              String(order.total),

            timestamp:
              Date.now().toString(),
          },

          android: {
            priority:
              "high",
          },
        });

      console.log(
        "[FCM ORDER] SENT:",
        {
          orderId:
            order.orderId,

          outletId:
            order.outletId,

          successCount:
            response.successCount,

          failureCount:
            response.failureCount,

          totalTokens:
            chunk.length,
        }
      );

      /*
       * Disable invalid/unregistered tokens.
       *
       * Do not delete on arbitrary errors;
       * only mark known invalid-token errors
       * inactive.
       */
      const invalidTokenIndexes =
        response.responses
          .map(
            (
              result,
              responseIndex
            ) => {
              if (
                result.success
              ) {
                return null;
              }

              const errorCode =
                result.error?.code;

              if (
                errorCode ===
                  "messaging/registration-token-not-registered" ||
                errorCode ===
                  "messaging/invalid-registration-token"
              ) {
                return responseIndex;
              }

              return null;
            }
          )
          .filter(
            (
              value
            ): value is number =>
              value !== null
          );

      for (
        const responseIndex
        of invalidTokenIndexes
      ) {

        const token =
          chunk[
            responseIndex
          ];

        await RestaurantDevice.updateOne(
          {
            token,
            outletId:
              order.outletId,
          },
          {
            $set: {
              active:
                false,
            },
          }
        );
      }
    }

  } catch (error) {

    /*
     * IMPORTANT:
     *
     * Payment/order confirmation must NOT
     * become a failed request simply because
     * FCM is temporarily unavailable.
     *
     * Log the FCM failure and allow the
     * payment flow to remain successful.
     */
    console.error(
      "[FCM ORDER] SEND ERROR:",
      error,
    );
  }
};


// ============================================================
// MARK PAYMENT AS PAID
// ============================================================

export const markPaymentAsPaid =
  async (
    paymentId: string,
    transactionId: string | undefined,
    outletId: string
  ) => {

    if (
      !mongoose.Types.ObjectId.isValid(
        paymentId
      )
    ) {
      throw new Error(
        "Invalid payment ID"
      );
    }

    if (
      !outletId ||
      !outletId.trim()
    ) {
      throw new Error(
        "Outlet is required"
      );
    }

    // --------------------------------------------------------
    // PAYMENT MUST BELONG TO OUTLET
    // --------------------------------------------------------

    const payment =
      await Payment.findOne({
        _id:
          paymentId,

        outletId,
      });

    if (!payment) {
      throw new Error(
        "Payment not found"
      );
    }

    // --------------------------------------------------------
    // ALREADY PAID
    // --------------------------------------------------------

    if (
      payment.status ===
      "paid"
    ) {
      return {
        payment,

        receipt:
          null,

        alreadyPaid:
          true,

        newSessionId:
          null,
      };
    }

    // --------------------------------------------------------
    // FAILED PAYMENT
    // --------------------------------------------------------

    if (
      payment.status ===
      "failed"
    ) {
      throw new Error(
        "Failed payment cannot be marked as paid"
      );
    }

    // --------------------------------------------------------
    // ASSOCIATED ORDER
    // --------------------------------------------------------

    const order =
      await Order.findOne({
        _id:
          payment.orderId,

        outletId,
      });

    if (!order) {
      throw new Error(
        "Associated order not found"
      );
    }

    if (
      order.orderStatus ===
      "cancelled"
    ) {
      throw new Error(
        "Cancelled orders cannot be marked as paid"
      );
    }

    // --------------------------------------------------------
    // MARK PAYMENT PAID
    // --------------------------------------------------------

    payment.status =
      "paid";

    payment.transactionId =
      transactionId;

    payment.paidAt =
      new Date();

    await payment.save();

    // --------------------------------------------------------
    // UPDATE ORDER
    // --------------------------------------------------------

    order.paymentMethod =
      payment.method;

    order.paymentStatus =
      "paid";

    order.orderStatus =
      "confirmed";

    await order.save();

    // --------------------------------------------------------
    // NEW ORDER FCM
    //
    // IMPORTANT:
    // FCM is sent AFTER the order is actually
    // paid + confirmed.
    // --------------------------------------------------------

    await sendNewOrderFcm({
      orderId:
        order.orderId,

      outletId:
        outletId,

      total:
        order.total,
    });

    // --------------------------------------------------------
    // FIND AGENT SESSION
    // --------------------------------------------------------

    const session =
      await AgentSession.findOne({
        orderId:
          order.orderId,

        outletId,
      });

    if (!session) {
      throw new Error(
        "Associated agent session not found"
      );
    }

    // --------------------------------------------------------
    // COMPLETE CURRENT SESSION
    // --------------------------------------------------------

    session.status =
      "completed";

    await session.save();

    // --------------------------------------------------------
    // GENERATE RECEIPT
    // --------------------------------------------------------

    const receipt =
      generateReceipt(
        order
      );

    // --------------------------------------------------------
    // CREATE NEXT SESSION IN SAME OUTLET
    // --------------------------------------------------------

    const nextSession =
      await createSession(
        outletId
      );

    // --------------------------------------------------------
    // AUDIT LOG
    // --------------------------------------------------------

    await createAuditLog({
      action:
        "PAYMENT_CONFIRMED",

      orderId:
        order.orderId,

      paymentId:
        payment._id,

      deviceId:
        "COUNTER-01",

      metadata: {
        method:
          payment.method,

        amount:
          payment.amount,

        transactionId:
          transactionId ??
          null,

        newSessionId:
          nextSession.sessionId,

        outletId,
      },
    });

    return {
      payment,

      receipt,

      alreadyPaid:
        false,

      newSessionId:
        nextSession.sessionId,
    };
  };


// ============================================================
// MARK PAYMENT AS FAILED
// ============================================================

export const markPaymentAsFailed =
  async (
    paymentId: string,
    outletId: string
  ) => {

    if (
      !mongoose.Types.ObjectId.isValid(
        paymentId
      )
    ) {
      throw new Error(
        "Invalid payment ID"
      );
    }

    if (
      !outletId ||
      !outletId.trim()
    ) {
      throw new Error(
        "Outlet is required"
      );
    }

    const payment =
      await Payment.findOne({
        _id:
          paymentId,

        outletId,
      });

    if (!payment) {
      throw new Error(
        "Payment not found"
      );
    }

    if (
      payment.status ===
      "paid"
    ) {
      throw new Error(
        "Paid payment cannot be marked as failed"
      );
    }

    payment.status =
      "failed";

    await payment.save();

    const order =
      await Order.findOne({
        _id:
          payment.orderId,

        outletId,
      });

    if (order) {

      order.paymentStatus =
        "failed";

      await order.save();

      await createAuditLog({
        action:
          "PAYMENT_FAILED",

        orderId:
          order.orderId,

        paymentId:
          payment._id,

        deviceId:
          "COUNTER-01",

        metadata: {
          method:
            payment.method,

          amount:
            payment.amount,

          outletId,
        },
      });
    }

    return payment;
  };


// ============================================================
// GET PAYMENT BY ORDER
// ============================================================

export const getPaymentByOrder =
  async (
    orderReference: string,
    outletId: string
  ) => {

    if (
      !outletId ||
      !outletId.trim()
    ) {
      throw new Error(
        "Outlet is required"
      );
    }

    return await Payment.findOne({
      orderReference,

      outletId,
    }).sort({
      createdAt: -1,
    });
  };


// ============================================================
// GET PAYMENTS
//
// OWNER:
//   outletId omitted -> all outlets
//
// MANAGER:
//   controller always passes assigned outletId
// ============================================================

export const getAllPayments =
  async (
    outletId?: string
  ) => {

    const filter: {
      outletId?: string;
    } = {};

    if (outletId) {
      filter.outletId =
        outletId;
    }

    return await Payment.find(
      filter
    ).sort({
      createdAt: -1,
    });
  };