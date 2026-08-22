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

export const getAllPayments = async (
  outletId?: string
) => {
  const filter: {
    outletId?: string;
  } = {};

  if (outletId) {
    filter.outletId = outletId;
  }

  return await Payment.find(
    filter
  ).sort({
    createdAt: -1,
  });
};