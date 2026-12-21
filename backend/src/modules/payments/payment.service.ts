import { createHash } from "node:crypto";
import mongoose from "mongoose";

import {
  Order,
} from "../orders/order.model.js";

import {
  Payment,
  PaymentMethod,
} from "./payment.model.js";
import type { IPaymentAttempt } from "./payment-attempt.model.js";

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
  sendRestaurantNewOrderFcm,
} from "../devices/restaurantOrderNotification.service.js";

import {
  sendCustomerOrderPush,
} from "../customers/customerOrderPush.service.js";
import { ensureReviewNotificationJob } from "../manual-push/reviewNotification.service.js";
import { observeKitchenOrderLifecycle } from "../analytics/kitchenEfficiency.service.js";

import {
  appendPaymentAttemptTransitionInPlace,
  ensurePaymentAttemptForPayment,
  isBlockingPaymentAttempt,
} from "./payment-attempt.service.js";


// ============================================================
// CUSTOMER UPI CONFIGURATION
// ============================================================

const DEFAULT_TRUSTED_CUSTOMER_UPI_PACKAGES = [
  "com.google.android.apps.nbu.paisa.user",
  "com.phonepe.app",
  "net.one97.paytm",
];

export const getCustomerUpiConfig = () => {
  const merchantUpiId = process.env.MERCHANT_UPI_ID?.trim();
  const merchantName =
    process.env.MERCHANT_NAME?.trim() || "Pizza With Yaar";
  const merchantCode = process.env.MERCHANT_MCC?.trim() || "";
  const merchantUrl = process.env.MERCHANT_URL?.trim() || "";

  if (!merchantUpiId) {
    throw new Error("MERCHANT_UPI_ID is not configured");
  }

  return {
    merchantUpiId,
    merchantName,
    merchantCode,
    merchantUrl,
    currency: "INR" as const,
  };
};

export const getTrustedCustomerUpiPackages = () =>
  [...DEFAULT_TRUSTED_CUSTOMER_UPI_PACKAGES];

export const isTrustedCustomerUpiPackage = (packageName: string) =>
  getTrustedCustomerUpiPackages().includes(packageName.trim());

export const buildCustomerUpiTransactionReference = (
  orderReference: string,
) => {
  const cleanOrderReference = orderReference.trim();
  if (!cleanOrderReference) {
    throw new Error("Order reference is required");
  }

  // Keep the UPI transaction reference independent from the customer-order
  // identifier while remaining deterministic for the same order retry.
  const digest = createHash("sha256")
    .update(`pwy-upi:${cleanOrderReference}`)
    .digest();
  const value = BigInt(`0x${digest.subarray(0, 8).toString("hex")}`);
  const suffix = (value % 100_000_000_000_000_000n)
    .toString()
    .padStart(17, "0");

  return `1${suffix}`;
};

// ============================================================
// CUSTOMER UPI RESULT
//
// This records the verified-app intent result currently available
// to the customer app. It does NOT claim bank/PSP verification.
// ============================================================

export const recordCustomerUpiResult = async (
  customerId: string,
  input: {
    paymentId: string;
    transactionReference: string;
    appPackage: string;
    appVerified: boolean;
    status: "SUCCESS" | "FAILED" | "CANCELLED" | "UNKNOWN";
    providerTransactionId?: string;
    responseCode?: string;
    message?: string;
  },
) => {
  if (!customerId?.trim()) throw new Error("Customer is required");
  if (!mongoose.Types.ObjectId.isValid(input.paymentId)) throw new Error("Invalid payment ID");

  const appPackage = input.appPackage?.trim();
  if (!appPackage) throw new Error("UPI app package is required");
  if (!input.appVerified || !isTrustedCustomerUpiPackage(appPackage)) {
    throw new Error("UPI app verification failed");
  }

  const responseCode = input.responseCode?.trim() || "";
  if (input.status === "SUCCESS" && responseCode !== "0" && responseCode !== "00") {
    throw new Error("UPI success response is incomplete");
  }

  const transactionReference = input.transactionReference?.trim();
  if (!transactionReference) throw new Error("Transaction reference is required");

  type CustomerUpiResult = {
    payment: InstanceType<typeof Payment>;
    order: InstanceType<typeof Order>;
    attempt: IPaymentAttempt;
    alreadyFinalized: boolean;
    stale: boolean;
    status: "SUCCESS" | "FAILED" | "CANCELLED" | "UNKNOWN";
  };

  const session = await mongoose.startSession();
  let result: CustomerUpiResult;

  try {
    result = await session.withTransaction(async (): Promise<CustomerUpiResult> => {
      const payment = await Payment.findOne({
        _id: input.paymentId,
        customerId: customerId.trim(),
        method: "upi",
      }).session(session);
      if (!payment) throw new Error("UPI payment not found");

      const expectedReference = payment.upiTransactionReference || payment.orderReference;
      if (expectedReference !== transactionReference) {
        throw new Error("Transaction reference mismatch");
      }

      const order = await Order.findOne({
        _id: payment.orderId,
        customerId: customerId.trim(),
        source: "customer_app",
      }).session(session);
      if (!order) throw new Error("Associated customer order not found");

      const attempt = await ensurePaymentAttemptForPayment(payment, session);
      if (!attempt) throw new Error("Payment attempt record not found");

      if (payment.status === "paid" && attempt.status === "SUCCESS") {
        return { payment, order, attempt, alreadyFinalized: true, stale: false, status: "SUCCESS" };
      }

      const now = new Date();
      payment.upiAppPackage = appPackage;
      payment.upiAppVerified = true;
      payment.upiProviderTransactionId = input.providerTransactionId?.trim() || undefined;
      payment.upiResponseCode = input.responseCode?.trim() || undefined;
      payment.upiResponseMessage = input.message?.trim() || undefined;
      payment.upiStatus =
        input.status === "SUCCESS" ? "success" :
        input.status === "FAILED" ? "failed" :
        input.status === "CANCELLED" ? "cancelled" :
        "unknown";
      payment.upiLastCallbackAt = now;

      const activeAttempt = isBlockingPaymentAttempt(attempt.status);

      if (input.status === "SUCCESS") {
        if (!activeAttempt) {
          attempt.staleSuccessObservedAt = now;
          attempt.staleSuccessCashfreePaymentId = input.providerTransactionId?.trim() || undefined;
          attempt.lastCashfreeStatus = "SUCCESS";
          attempt.lastReconciledAt = now;
          payment.cashfreeStatus = "SUCCESS";
          payment.cashfreePaymentId = input.providerTransactionId?.trim() || payment.cashfreePaymentId;
          payment.status = payment.status === "pending" ? "failed" : payment.status;
          payment.upiStatus = "unknown";
          await payment.save({ session });
          await attempt.save({ session });
          return { payment, order, attempt, alreadyFinalized: false, stale: true, status: "SUCCESS" };
        }

        payment.status = "paid";
        payment.transactionId =
          input.providerTransactionId?.trim() ||
          payment.upiTransactionReference ||
          payment.orderReference;
        payment.paidAt = now;
        order.paymentMethod = "upi";
        order.paymentStatus = "paid";
        order.orderStatus = "confirmed";
        order.preparingAt = order.preparingAt ?? now;
        appendPaymentAttemptTransitionInPlace(attempt, "SUCCESS", "Verified customer UPI success result");
        attempt.lastCashfreeStatus = "SUCCESS";
        attempt.lastReconciledAt = now;
        attempt.cashfreePaymentId = input.providerTransactionId?.trim() || attempt.cashfreePaymentId;

        await payment.save({ session });
        await order.save({ session });
        await attempt.save({ session });
        return { payment, order, attempt, alreadyFinalized: false, stale: false, status: "SUCCESS" };
      }

      if (input.status === "FAILED" || input.status === "CANCELLED") {
        if (!activeAttempt && ["CANCELLED", "EXPIRED_SOFT", "EXPIRED_FINAL", "FAILED", "SUCCESS"].includes(attempt.status)) {
          await payment.save({ session });
          return {
            payment,
            order,
            attempt,
            alreadyFinalized: true,
            stale: false,
            status: input.status,
          };
        }

        payment.status = "failed";
        order.paymentStatus = "failed";
        order.orderStatus = "cancelled";
        order.cancelledAt = now;
        order.cancellationReason =
          input.status === "CANCELLED" ? "UPI payment cancelled by customer" : "UPI payment failed";

        const targetStatus =
          attempt.status === "CANCEL_REQUESTED" || input.status === "CANCELLED"
            ? "CANCELLED"
            : "FAILED";
        appendPaymentAttemptTransitionInPlace(
          attempt,
          targetStatus,
          `Customer UPI ${input.status.toLowerCase()}`,
        );

        await payment.save({ session });
        await order.save({ session });
        await attempt.save({ session });

        // Reservation release is idempotent and is already guarded by the
        // exact order-level reservation/redemption snapshots.
        const { releaseCouponReservationForFailedOrder } = await import("../coupons/coupon.service.js");
        const { releasePhoneNumberOfferReservationForFailedOrder } = await import("../phone-number-offers/phone-number-offer.service.js");
        const { releasePromotionUsageForFailedOrder } = await import("../featured-collections/collection-promotion.usage.js");
        await releaseCouponReservationForFailedOrder(session, order);
        await releasePhoneNumberOfferReservationForFailedOrder(session, order);
        await releasePromotionUsageForFailedOrder(order.collectionPromotions, session);

        return { payment, order, attempt, alreadyFinalized: false, stale: false, status: input.status };
      }

      await payment.save({ session });
      attempt.lastReconciledAt = now;
      await attempt.save({ session });
      return { payment, order, attempt, alreadyFinalized: false, stale: false, status: "UNKNOWN" };
    });
  } finally {
    await session.endSession();
  }

  if (!result.alreadyFinalized && !result.stale && result.status === "SUCCESS") {
    try {
      await createAuditLog({
        action: "PAYMENT_CONFIRMED",
        orderId: result.order.orderId,
        paymentId: result.payment._id,
        deviceId: "CUSTOMER-UPI",
        metadata: {
          method: result.payment.method,
          amount: result.payment.amount,
          transactionId: result.payment.transactionId || null,
          upiTransactionReference: result.payment.upiTransactionReference || null,
          upiAppPackage: result.payment.upiAppPackage || null,
          upiAppVerified: result.payment.upiAppVerified === true,
          customerUpiIntentResult: true,
        },
      });
    } catch (error) {
      console.error("Customer UPI audit log failed after commit:", error);
    }

    if (result.order.customerId) {
      try {
        await sendCustomerOrderPush(result.order.customerId, result.order.orderId, "order_placed");
      } catch (error) {
        console.error("Customer UPI customer push failed after commit:", error);
      }
    }

    try {
      await sendRestaurantNewOrderFcm({
        orderId: result.order.orderId,
        outletId: String(result.order.outletId),
        total: Number(result.order.total ?? 0),
        paymentMethod: "upi",
        paymentStatus: "paid",
        source: "customer_app",
      });
    } catch (error) {
      console.error("Customer UPI restaurant push failed after commit:", error);
    }
  }

  if (!result.alreadyFinalized && !result.stale && (result.status === "FAILED" || result.status === "CANCELLED")) {
    try {
      await createAuditLog({
        action: "PAYMENT_FAILED",
        orderId: result.order.orderId,
        paymentId: result.payment._id,
        deviceId: "CUSTOMER-UPI",
        metadata: {
          method: result.payment.method,
          amount: result.payment.amount,
          upiTransactionReference: result.payment.upiTransactionReference || null,
          upiAppPackage: result.payment.upiAppPackage || null,
          upiStatus: result.payment.upiStatus || null,
        },
      });
    } catch (error) {
      console.error("Customer UPI failure audit log failed after commit:", error);
    }
  }

  return result;
};


// ============================================================
// CREATE PAYMENT
// ============================================================

export const createPayment =
  async (
    orderReference:
      string,

    method:
      PaymentMethod,

    outletId:
      string,
  ) => {

    if (
      !outletId ||
      !outletId.trim()
    ) {
      throw new Error(
        "Outlet is required",
      );
    }


    const order =
      await Order.findOne({
        orderId:
          orderReference,

        outletId,
      });


    if (!order) {
      throw new Error(
        "Order not found",
      );
    }


    if (
      order.orderStatus ===
      "cancelled"
    ) {
      throw new Error(
        "Cancelled orders cannot receive payment",
      );
    }


    if (
      order.paymentStatus ===
      "paid"
    ) {
      throw new Error(
        "Order is already paid",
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
          `A ${existingPayment.method} payment is already pending for this order`,
        );
      }


      return {
        payment:
          existingPayment,

        qr:
          method ===
          "upi"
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

    let qr =
      null;


    if (
      method ===
      "upi"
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
//
// EXISTING PwyAgent / COUNTER FLOW
//
// DO NOT CHANGE BUSINESS BEHAVIOR.
// ============================================================

export const markPaymentAsPaid =
  async (
    paymentId:
      string,

    transactionId:
      string |
      undefined,

    outletId:
      string,
  ) => {

    if (
      !mongoose.Types.ObjectId.isValid(
        paymentId,
      )
    ) {
      throw new Error(
        "Invalid payment ID",
      );
    }


    if (
      !outletId ||
      !outletId.trim()
    ) {
      throw new Error(
        "Outlet is required",
      );
    }


    // --------------------------------------------------------
    // PAYMENT
    // --------------------------------------------------------

    const payment =
      await Payment.findOne({
        _id:
          paymentId,

        outletId,
      });


    if (!payment) {
      throw new Error(
        "Payment not found",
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
    // FAILED
    // --------------------------------------------------------

    if (
      payment.status ===
      "failed"
    ) {
      throw new Error(
        "Failed payment cannot be marked as paid",
      );
    }


    // --------------------------------------------------------
    // ORDER
    // --------------------------------------------------------

    const order =
      await Order.findOne({
        _id:
          payment.orderId,

        outletId,
      });


    if (!order) {
      throw new Error(
        "Associated order not found",
      );
    }


    if (
      order.orderStatus ===
      "cancelled"
    ) {
      throw new Error(
        "Cancelled orders cannot be marked as paid",
      );
    }


    // --------------------------------------------------------
    // PAYMENT = PAID
    // --------------------------------------------------------

    payment.status =
      "paid";

    payment.transactionId =
      transactionId;

    payment.paidAt =
      new Date();


    await payment.save();


    // --------------------------------------------------------
    // ORDER = CONFIRMED
    // --------------------------------------------------------

    order.paymentMethod =
      payment.method;

    order.paymentStatus =
      "paid";

    order.orderStatus =
      "confirmed";
    order.preparingAt = order.preparingAt ?? new Date();


    await order.save();


    // --------------------------------------------------------
    // RESTAURANT FCM
    //
    // Existing PwyAgent behavior remains:
    // payment paid → confirmed → FCM
    // --------------------------------------------------------

    await sendRestaurantNewOrderFcm({
      orderId:
        order.orderId,

      outletId:

        outletId,

      total:
        order.total,

      paymentMethod:
        payment.method,

      paymentStatus:
        payment.status,

      source:
        "counter",
    });


    // --------------------------------------------------------
    // AGENT SESSION
    //
    // PwyAgent-only existing behavior.
    // --------------------------------------------------------

    const session =
      await AgentSession.findOne({
        orderId:
          order.orderId,

        outletId,
      });


    if (!session) {
      throw new Error(
        "Associated agent session not found",
      );
    }


    // --------------------------------------------------------
    // COMPLETE SESSION
    // --------------------------------------------------------

    session.status =
      "completed";


    await session.save();


    // --------------------------------------------------------
    // RECEIPT
    // --------------------------------------------------------

    const receipt =
      generateReceipt(
        order,
      );


    // --------------------------------------------------------
    // NEXT SESSION
    // --------------------------------------------------------

    const nextSession =
      await createSession(
        outletId,
      );


    // --------------------------------------------------------
    // AUDIT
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
// CUSTOMER COD - MARK CASH COLLECTED
//
// SEPARATE FROM PwyAgent.
//
// Does NOT:
// - use AgentSession
// - rotate AgentSession
// - call markPaymentAsPaid()
// - generate PwyAgent receipt
// ============================================================

export const markCustomerCodAsPaid =
  async (
    orderReference:
      string,

    outletId:
      string,
  ) => {

    if (
      !orderReference ||
      !orderReference.trim()
    ) {
      throw new Error(
        "Order ID is required",
      );
    }


    if (
      !outletId ||
      !outletId.trim()
    ) {
      throw new Error(
        "Outlet is required",
      );
    }


    // --------------------------------------------------------
    // CUSTOMER COD ORDER
    // --------------------------------------------------------

    const order =
      await Order.findOne({
        orderId:
          orderReference.trim(),

        outletId:
          outletId.trim(),

        source:
          "customer_app",

        paymentMethod:
          "cash",
      });


    if (!order) {
      throw new Error(
        "Customer COD order not found",
      );
    }


    // --------------------------------------------------------
    // ALREADY PAID
    // --------------------------------------------------------

    if (
      order.paymentStatus ===
      "paid"
    ) {
      return {
        order,

        payment:
          null,

        alreadyPaid:
          true,
      };
    }


    // --------------------------------------------------------
    // MUST BE DELIVERY
    // --------------------------------------------------------

    if (
      order.orderStatus !==
      "delivery"
    ) {
      throw new Error(
        "Customer COD payment can only be collected when the order is in delivery",
      );
    }


    // --------------------------------------------------------
    // PENDING PAYMENT
    // --------------------------------------------------------

    const payment =
      await Payment.findOne({
        orderReference:
          order.orderId,

        outletId:
          outletId.trim(),

        method:
          "cash",

        status:
          "pending",
      });


    if (!payment) {
      throw new Error(
        "Pending customer COD payment not found",
      );
    }


    // --------------------------------------------------------
    // AMOUNT CHECK
    // --------------------------------------------------------

    if (
      payment.amount !==
      order.total
    ) {
      throw new Error(
        "Payment amount does not match order total",
      );
    }


    // --------------------------------------------------------
    // PAYMENT PAID
    // --------------------------------------------------------

    payment.status =
      "paid";

    payment.paidAt =
      new Date();


    await payment.save();


    // --------------------------------------------------------
    // ORDER COMPLETED
    // --------------------------------------------------------

    order.paymentStatus =
      "paid";

    order.orderStatus =
      "completed";

    if (!order.completedAt) {
      order.completedAt = new Date();
    }
    if (order.source === "customer_app") {
      order.reviewNotificationPending = true;
    }

    await order.save();

    // Queue the five-minute review reminder only after COD collection and
    // order completion have both persisted successfully. This side effect is
    // isolated so the established cash-collection response remains unchanged.
    try {
      await ensureReviewNotificationJob(order._id);
    } catch (reviewQueueError) {
      console.error("[REVIEW_PUSH] Failed to queue reminder after COD collection", order.orderId, reviewQueueError);
    }


    // --------------------------------------------------------
    // AUDIT
    //
    // No AgentSession.
    // --------------------------------------------------------

    await createAuditLog({
      action:
        "PAYMENT_CONFIRMED",

      orderId:
        order.orderId,

      paymentId:
        payment._id,

      deviceId:
        "RESTAURANT-COD",

      metadata: {
        method:
          payment.method,

        amount:
          payment.amount,

        transactionId:
          null,

        customerCod:
          true,

        outletId:
          outletId.trim(),
      },
    });

    // Post-success observer for this legacy Cash Collect service path too.
    // The analytics write is isolated and cannot change the payment result.
    void observeKitchenOrderLifecycle(
      order,
      "customer_handover",
      payment.paidAt ?? order.completedAt,
      {
        action: "cash_collect",
        previousStatus: "delivery",
        newStatus: "completed",
      },
    );

    return {
      order,

      payment,

      alreadyPaid:
        false,
    };
  };


// ============================================================
// MARK PAYMENT AS FAILED
// ============================================================

export const markPaymentAsFailed =
  async (
    paymentId:
      string,

    outletId:
      string,
  ) => {

    if (
      !mongoose.Types.ObjectId.isValid(
        paymentId,
      )
    ) {
      throw new Error(
        "Invalid payment ID",
      );
    }


    if (
      !outletId ||
      !outletId.trim()
    ) {
      throw new Error(
        "Outlet is required",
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
        "Payment not found",
      );
    }


    if (
      payment.status ===
      "paid"
    ) {
      throw new Error(
        "Paid payment cannot be marked as failed",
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
    orderReference:
      string,

    outletId:
      string,
  ) => {

    if (
      !outletId ||
      !outletId.trim()
    ) {
      throw new Error(
        "Outlet is required",
      );
    }


    return await Payment.findOne({
      orderReference,

      outletId,
    }).sort({
      createdAt:
        -1,
    });
  };


// ============================================================
// GET ALL PAYMENTS
// ============================================================

export const getAllPayments =
  async (
    outletId?:
      string,
  ) => {

    const filter: {
      outletId?:
        string;
    } = {};


    if (outletId) {
      filter.outletId =
        outletId;
    }


    return await Payment.find(
      filter,
    ).sort({
      createdAt:
        -1,
    });
  };