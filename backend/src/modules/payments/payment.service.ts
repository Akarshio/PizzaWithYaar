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

export const createPayment = async (
  orderReference: string,
  method: PaymentMethod
) => {
  const order =
    await Order.findOne({
      orderId: orderReference,
    });

  if (!order) {
    throw new Error(
      "Order not found"
    );
  }

  if (
    order.orderStatus === "cancelled"
  ) {
    throw new Error(
      "Cancelled orders cannot receive payment"
    );
  }

  if (
    order.paymentStatus === "paid"
  ) {
    throw new Error(
      "Order is already paid"
    );
  }

  const existingPayment =
    await Payment.findOne({
      orderReference,
      status: "pending",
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
      payment: existingPayment,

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

  const payment =
    await Payment.create({
      orderId: order._id,

      orderReference:
        order.orderId,

      amount:
        order.total,

      method,

      status: "pending",
    });

  let qr = null;

  if (method === "upi") {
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
    transactionId?: string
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

    const payment =
      await Payment.findById(
        paymentId
      );

    if (!payment) {
      throw new Error(
        "Payment not found"
      );
    }

    // --------------------------------------------------------
    // Already paid
    // --------------------------------------------------------

    if (
      payment.status === "paid"
    ) {
      return {
        payment,
        receipt: null,
        alreadyPaid: true,
        newSessionId: null,
      };
    }

    // --------------------------------------------------------
    // Failed payment
    // --------------------------------------------------------

    if (
      payment.status === "failed"
    ) {
      throw new Error(
        "Failed payment cannot be marked as paid"
      );
    }

    // --------------------------------------------------------
    // Associated order
    // --------------------------------------------------------

    const order =
      await Order.findById(
        payment.orderId
      );

    if (!order) {
      throw new Error(
        "Associated order not found"
      );
    }

    if (
      order.orderStatus === "cancelled"
    ) {
      throw new Error(
        "Cancelled orders cannot be marked as paid"
      );
    }

    // --------------------------------------------------------
    // Mark payment paid
    // --------------------------------------------------------

    payment.status = "paid";

    payment.transactionId =
      transactionId;

    payment.paidAt =
      new Date();

    await payment.save();

    // --------------------------------------------------------
    // Update order
    // --------------------------------------------------------

    order.paymentMethod =
      payment.method;

    order.paymentStatus =
      "paid";

    order.orderStatus =
      "confirmed";

    await order.save();

    // --------------------------------------------------------
    // Complete current agent session
    // --------------------------------------------------------

    const session =
      await AgentSession.findOne({
        orderId:
          order.orderId,
      });

    if (!session) {
      throw new Error(
        "Associated agent session not found"
      );
    }

    const outletId =
      session.outletId.toString();

    session.status =
      "completed";

    await session.save();

    // --------------------------------------------------------
    // Generate receipt
    // --------------------------------------------------------

    const receipt =
      generateReceipt(order);

    // --------------------------------------------------------
    // Create next customer session
    // --------------------------------------------------------

    const nextSession =
      await createSession(
        outletId
      );

    // --------------------------------------------------------
    // Audit log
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
          transactionId ?? null,

        newSessionId:
          nextSession.sessionId,
      },
    });

    return {
      payment,

      receipt,

      alreadyPaid: false,

      newSessionId:
        nextSession.sessionId,
    };
  };


// ============================================================
// MARK PAYMENT AS FAILED
// ============================================================

export const markPaymentAsFailed =
  async (
    paymentId: string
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

    const payment =
      await Payment.findById(
        paymentId
      );

    if (!payment) {
      throw new Error(
        "Payment not found"
      );
    }

    if (
      payment.status === "paid"
    ) {
      throw new Error(
        "Paid payment cannot be marked as failed"
      );
    }

    payment.status =
      "failed";

    await payment.save();

    const order =
      await Order.findById(
        payment.orderId
      );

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
    orderReference: string
  ) => {

    return await Payment.findOne({
      orderReference,
    }).sort({
      createdAt: -1,
    });
  };
  