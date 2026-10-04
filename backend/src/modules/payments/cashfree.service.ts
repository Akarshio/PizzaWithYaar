import { createHmac, timingSafeEqual } from "node:crypto";
import axios from "axios";
import mongoose from "mongoose";

import { Order } from "../orders/order.model.js";
import { Payment } from "./payment.model.js";
import { createAuditLog } from "../audit/audit.service.js";
import { releaseCouponReservationForFailedOrder } from "../coupons/coupon.service.js";
import { releasePromotionUsageForFailedOrder } from "../featured-collections/collection-promotion.usage.js";
import { sendCustomerOrderPush } from "../customers/customerOrderPush.service.js";
import { sendRestaurantNewOrderFcm } from "../devices/restaurantOrderNotification.service.js";

const CASHFREE_SANDBOX_BASE_URL = "https://sandbox.cashfree.com";
const CASHFREE_PRODUCTION_BASE_URL = "https://api.cashfree.com";

const CASHFREE_API_VERSION =
  process.env.CASHFREE_API_VERSION?.trim() || "2025-01-01";

const CASHFREE_ENVIRONMENT_VALUE = process.env.CASHFREE_ENV?.trim().toLowerCase() || "sandbox";

if (CASHFREE_ENVIRONMENT_VALUE !== "sandbox" && CASHFREE_ENVIRONMENT_VALUE !== "production") {
  throw new Error(
    `Invalid CASHFREE_ENV value: ${CASHFREE_ENVIRONMENT_VALUE}. Use \"sandbox\" or \"production\".`,
  );
}

const CASHFREE_ENVIRONMENT =
  CASHFREE_ENVIRONMENT_VALUE as "sandbox" | "production";

const CASHFREE_BASE_URL =
  CASHFREE_ENVIRONMENT === "production"
    ? CASHFREE_PRODUCTION_BASE_URL
    : CASHFREE_SANDBOX_BASE_URL;

const getCashfreeCredentials = () => {
  const clientId = process.env.CASHFREE_CLIENT_ID?.trim();
  const clientSecret = process.env.CASHFREE_CLIENT_SECRET?.trim();

  if (!clientId || !clientSecret) {
    throw new Error("Cashfree credentials are not configured");
  }

  return { clientId, clientSecret };
};

const cashfreeHeaders = () => {
  const { clientId, clientSecret } = getCashfreeCredentials();
  return {
    "x-client-id": clientId,
    "x-client-secret": clientSecret,
    Accept: "application/json",
    "Content-Type": "application/json",
    "x-api-version": CASHFREE_API_VERSION,
  };
};

const buildCashfreeOrderId = (orderId: string) => {
  const cleanOrderId = orderId.replace(/[^a-zA-Z0-9_-]/g, "");
  return `PWYCF_${cleanOrderId}`;
};

export type CashfreePaymentState = "SUCCESS" | "PENDING" | "FAILED";

export interface CashfreePaymentSyncResult {
  status: CashfreePaymentState;
  paymentId: string;
  orderId: string;
  cashfreeOrderId: string;
  cashfreePaymentId?: string;
  bankReference?: string;
  paymentMessage?: string;
  cashfreeStatus?: string;
}

interface CashfreeOrderResponse {
  order_id: string;
  payment_session_id: string;
  order_status?: string;
}

interface CashfreePaymentTransaction {
  cf_payment_id?: string | number;
  payment_status?: string;
  payment_message?: string;
  bank_reference?: string;
  payment_amount?: number;
  order_amount?: number;
  payment_group?: string;
  payment_time?: string;
  payment_completion_time?: string;
}

const toCashfreePaymentId = (value: unknown): string | undefined => {
  if (value === undefined || value === null) return undefined;
  const clean = String(value).trim();
  return clean || undefined;
};

const getPaymentTransactions = async (cashfreeOrderId: string) => {
  try {
    const response = await axios.get<CashfreePaymentTransaction[]>(
      `${CASHFREE_BASE_URL}/pg/orders/${encodeURIComponent(cashfreeOrderId)}/payments`,
      { headers: cashfreeHeaders(), timeout: 15_000 },
    );

    return Array.isArray(response.data) ? response.data : [];
  } catch (error: any) {
    const message =
      error?.response?.data?.message ||
      error?.response?.data?.error_description ||
      error?.message ||
      "Cashfree payment status request failed";

    throw new Error(`Cashfree status check failed: ${message}`);
  }
};

const markCustomerCashfreeSuccess = async (
  paymentId: string,
  transaction: CashfreePaymentTransaction,
  cashfreeOrderId: string,
) => {
  const session = await mongoose.startSession();

  let result: {
    alreadyFinalized: boolean;
    payment: InstanceType<typeof Payment>;
    order: InstanceType<typeof Order>;
  };

  try {
    result = await session.withTransaction(async () => {
      const payment = await Payment.findOne({
        _id: paymentId,
        method: "upi",
      }).session(session);

      if (!payment) {
        throw new Error("Cashfree payment record not found");
      }

      const order = await Order.findOne({
        _id: payment.orderId,
        source: "customer_app",
      }).session(session);

      if (!order) {
        throw new Error("Associated customer order not found");
      }

      if (payment.status === "paid") {
        return {
          alreadyFinalized: true,
          payment,
          order,
        };
      }

      const now = new Date();
      const cashfreePaymentId = toCashfreePaymentId(transaction.cf_payment_id);

      payment.status = "paid";
      payment.transactionId =
        cashfreePaymentId ||
        transaction.bank_reference?.trim() ||
        payment.cashfreeOrderId ||
        payment.orderReference;
      payment.paidAt = now;
      payment.cashfreeOrderId = cashfreeOrderId;
      payment.cashfreePaymentId = cashfreePaymentId;
      payment.cashfreeBankReference =
        transaction.bank_reference?.trim() || undefined;
      payment.cashfreeStatus = "SUCCESS";
      payment.cashfreeLastCheckedAt = now;
      payment.upiStatus = "success";
      payment.upiProviderTransactionId =
        cashfreePaymentId || payment.upiProviderTransactionId;
      payment.upiResponseMessage =
        transaction.payment_message?.trim() || payment.upiResponseMessage;
      payment.upiLastCallbackAt = now;

      order.paymentMethod = "upi";
      order.paymentStatus = "paid";
      order.orderStatus = "confirmed";

      await payment.save({ session });
      await order.save({ session });

      return {
        alreadyFinalized: false,
        payment,
        order,
      };
    });
  } finally {
    await session.endSession();
  }

  if (!result.alreadyFinalized) {
    try {
      await createAuditLog({
        action: "PAYMENT_CONFIRMED",
        orderId: result.order.orderId,
        paymentId: result.payment._id,
        deviceId: "CUSTOMER-CASHFREE",
        metadata: {
          method: result.payment.method,
          amount: result.payment.amount,
          transactionId: result.payment.transactionId || null,
          cashfreeOrderId: result.payment.cashfreeOrderId || null,
          cashfreePaymentId: result.payment.cashfreePaymentId || null,
          cashfreeBankReference:
            result.payment.cashfreeBankReference || null,
        },
      });
    } catch (error) {
      console.error("Cashfree payment audit log failed after commit:", error);
    }

    if (result.order.customerId) {
      try {
        await sendCustomerOrderPush(
          result.order.customerId,
          result.order.orderId,
          "order_placed",
        );
      } catch (error) {
        console.error("Cashfree customer push failed after commit:", error);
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
      console.error("Cashfree restaurant push failed after commit:", error);
    }
  }

  return result;
};


const markCustomerCashfreeFailure = async (
  paymentId: string,
  transaction: CashfreePaymentTransaction,
  cashfreeOrderId: string,
) => {
  const session = await mongoose.startSession();

  let result: {
    alreadyFinalized: boolean;
    payment: InstanceType<typeof Payment>;
    order: InstanceType<typeof Order>;
  };

  try {
    result = await session.withTransaction(async () => {
      const payment = await Payment.findOne({
        _id: paymentId,
        method: "upi",
      }).session(session);

      if (!payment) {
        throw new Error("Cashfree payment record not found");
      }

      const order = await Order.findOne({
        _id: payment.orderId,
        source: "customer_app",
      }).session(session);

      if (!order) {
        throw new Error("Associated customer order not found");
      }

      if (payment.status === "paid") {
        return {
          alreadyFinalized: true,
          payment,
          order,
        };
      }

      if (payment.status === "failed") {
        return {
          alreadyFinalized: true,
          payment,
          order,
        };
      }

      const now = new Date();
      const normalizedCashfreeStatus = String(
        transaction.payment_status || "FAILED",
      ).toUpperCase();
      const cancelled = ["CANCELLED", "CANCELED"].includes(
        normalizedCashfreeStatus,
      );

      payment.status = "failed";
      payment.cashfreeOrderId = cashfreeOrderId;
      payment.cashfreePaymentId = toCashfreePaymentId(
        transaction.cf_payment_id,
      );
      payment.cashfreeBankReference =
        transaction.bank_reference?.trim() || undefined;
      payment.cashfreeStatus = normalizedCashfreeStatus;
      payment.cashfreeLastCheckedAt = now;
      payment.upiStatus = cancelled ? "cancelled" : "failed";
      payment.upiResponseMessage =
        transaction.payment_message?.trim() || payment.upiResponseMessage;
      payment.upiLastCallbackAt = now;

      order.paymentStatus = "failed";
      order.orderStatus = "cancelled";
      order.cancelledAt = now;
      order.cancellationReason = cancelled
        ? "UPI payment cancelled"
        : normalizedCashfreeStatus === "EXPIRED"
          ? "UPI payment expired"
          : "UPI payment failed";

      await releaseCouponReservationForFailedOrder(session, order);
      await releasePromotionUsageForFailedOrder(
        order.collectionPromotions,
        session,
      );

      await payment.save({ session });
      await order.save({ session });

      return {
        alreadyFinalized: false,
        payment,
        order,
      };
    });
  } finally {
    await session.endSession();
  }

  if (!result.alreadyFinalized) {
    try {
      await createAuditLog({
        action: "PAYMENT_FAILED",
        orderId: result.order.orderId,
        paymentId: result.payment._id,
        deviceId: "CUSTOMER-CASHFREE",
        metadata: {
          method: result.payment.method,
          amount: result.payment.amount,
          transactionId: result.payment.transactionId || null,
          cashfreeOrderId: result.payment.cashfreeOrderId || null,
          cashfreePaymentId: result.payment.cashfreePaymentId || null,
          cashfreeStatus: result.payment.cashfreeStatus || null,
          upiStatus: result.payment.upiStatus || null,
        },
      });
    } catch (error) {
      console.error("Cashfree payment failure audit log failed after commit:", error);
    }
  }

  return result;
};

export const createCashfreeOrderForCustomerPayment = async (
  customerId: string,
  paymentId: string,
) => {
  if (!mongoose.Types.ObjectId.isValid(paymentId)) {
    throw new Error("Invalid payment ID");
  }

  const payment = await Payment.findOne({
    _id: paymentId,
    customerId: customerId.trim(),
    method: "upi",
  });

  if (!payment) {
    throw new Error("UPI payment not found");
  }

  const order = await Order.findOne({
    _id: payment.orderId,
    customerId: customerId.trim(),
    source: "customer_app",
  });

  if (!order) {
    throw new Error("Associated customer order not found");
  }

  if (payment.status === "failed") {
    throw new Error("This payment attempt is closed. Please start a new checkout.");
  }

  if (payment.status === "paid" || order.paymentStatus === "paid") {
    return {
      status: "SUCCESS" as const,
      orderId: order.orderId,
      paymentId: String(payment._id),
      cashfreeOrderId: payment.cashfreeOrderId,
      paymentSessionId: payment.cashfreePaymentSessionId,
      transactionId: payment.transactionId,
      environment: CASHFREE_ENVIRONMENT,
    };
  }

  if (payment.cashfreeOrderId && payment.cashfreePaymentSessionId) {
    if (payment.cashfreeEnvironment === CASHFREE_ENVIRONMENT) {
      return {
        status: "PENDING" as const,
        orderId: order.orderId,
        paymentId: String(payment._id),
        cashfreeOrderId: payment.cashfreeOrderId,
        paymentSessionId: payment.cashfreePaymentSessionId,
        environment: CASHFREE_ENVIRONMENT,
      };
    }

    // A sandbox Cashfree attempt must never be reused from a production
    // backend (or vice versa). This also protects a shared Mongo database
    // during the sandbox -> production migration.
    payment.cashfreeOrderId = undefined;
    payment.cashfreePaymentSessionId = undefined;
    payment.cashfreeEnvironment = undefined;
    payment.cashfreePaymentId = undefined;
    payment.cashfreeBankReference = undefined;
    payment.cashfreeStatus = undefined;
    payment.cashfreeLastCheckedAt = undefined;
    payment.cashfreeLastWebhookAt = undefined;
    payment.upiStatus = "created";
    await payment.save();
  }

  if (order.paymentStatus !== "pending" || order.orderStatus === "cancelled") {
    throw new Error("This order is no longer payable");
  }

  const notifyUrl = process.env.CASHFREE_NOTIFY_URL?.trim();

  if (CASHFREE_ENVIRONMENT === "production" && !notifyUrl) {
    throw new Error(
      "CASHFREE_NOTIFY_URL is required when CASHFREE_ENV=production",
    );
  }

  const requestBody: Record<string, unknown> = {
    order_amount: Number(payment.amount.toFixed(2)),
    order_currency: "INR",
    order_id: buildCashfreeOrderId(order.orderId),
    customer_details: {
      customer_id: `pwy_${customerId.trim()}`,
      customer_phone: String(order.customerPhone || "").replace(/\D/g, ""),
    },
    order_note: `Pizza With Yaar ${order.orderId}`,
  };

  if (notifyUrl) {
    requestBody.order_meta = {
      notify_url: notifyUrl,
    };
  }

  if (
    typeof requestBody.customer_details === "object" &&
    requestBody.customer_details !== null
  ) {
    const details = requestBody.customer_details as Record<string, unknown>;
    if (String(details.customer_phone || "").length !== 10) {
      throw new Error("Customer phone number is invalid for Cashfree");
    }
  }

  const response = await axios.post<CashfreeOrderResponse>(
    `${CASHFREE_BASE_URL}/pg/orders`,
    requestBody,
    { headers: cashfreeHeaders(), timeout: 15_000 },
  );

  const cashfreeOrder = response.data;
  if (!cashfreeOrder?.order_id || !cashfreeOrder?.payment_session_id) {
    throw new Error("Cashfree did not return a payment session");
  }

  payment.cashfreeOrderId = cashfreeOrder.order_id;
  payment.cashfreeEnvironment = CASHFREE_ENVIRONMENT;
  payment.cashfreePaymentSessionId = cashfreeOrder.payment_session_id;
  payment.cashfreeStatus = cashfreeOrder.order_status || "ACTIVE";
  payment.cashfreeLastCheckedAt = new Date();
  payment.upiStatus = "launched";
  await payment.save();

  return {
    status: "PENDING" as const,
    orderId: order.orderId,
    paymentId: String(payment._id),
    cashfreeOrderId: cashfreeOrder.order_id,
    paymentSessionId: cashfreeOrder.payment_session_id,
    environment: CASHFREE_ENVIRONMENT,
  };
};

export const syncCashfreeCustomerPayment = async (
  paymentId: string,
  customerId?: string,
): Promise<CashfreePaymentSyncResult> => {
  if (!mongoose.Types.ObjectId.isValid(paymentId)) {
    throw new Error("Invalid payment ID");
  }

  const filter: Record<string, unknown> = {
    _id: paymentId,
    method: "upi",
  };

  if (customerId?.trim()) {
    filter.customerId = customerId.trim();
  }

  const payment = await Payment.findOne(filter);
  if (!payment) {
    throw new Error("Cashfree payment not found");
  }

  const order = await Order.findOne({
    _id: payment.orderId,
    source: "customer_app",
  });

  if (!order) {
    throw new Error("Associated customer order not found");
  }

  if (payment.status === "paid") {
    return {
      status: "SUCCESS",
      paymentId: String(payment._id),
      orderId: order.orderId,
      cashfreeOrderId: payment.cashfreeOrderId || "",
      cashfreePaymentId: payment.cashfreePaymentId,
      bankReference: payment.cashfreeBankReference,
      cashfreeStatus: payment.cashfreeStatus,
    };
  }

  if (payment.status === "failed" || order.orderStatus === "cancelled") {
    return {
      status: "FAILED",
      paymentId: String(payment._id),
      orderId: order.orderId,
      cashfreeOrderId: payment.cashfreeOrderId || "",
      cashfreePaymentId: payment.cashfreePaymentId,
      bankReference: payment.cashfreeBankReference,
      paymentMessage: payment.upiResponseMessage,
      cashfreeStatus: payment.cashfreeStatus || "FAILED",
    };
  }

  if (!payment.cashfreeOrderId) {
    throw new Error("Cashfree order has not been created yet");
  }

  const transactions = await getPaymentTransactions(payment.cashfreeOrderId);
  const terminalFailureStatuses = new Set([
    "FAILED",
    "USER_DROPPED",
    "CANCELLED",
    "CANCELED",
    "EXPIRED",
  ]);

  const transactionTimestamp = (transaction: CashfreePaymentTransaction) => {
    const candidates = [
      transaction.payment_completion_time,
      transaction.payment_time,
    ];

    for (const value of candidates) {
      const timestamp = value ? Date.parse(value) : Number.NaN;
      if (Number.isFinite(timestamp)) return timestamp;
    }

    const paymentId = Number(transaction.cf_payment_id);
    return Number.isFinite(paymentId) ? paymentId : 0;
  };

  const orderedTransactions = [...transactions].sort((a, b) => {
    const timeDelta = transactionTimestamp(a) - transactionTimestamp(b);
    if (timeDelta !== 0) return timeDelta;

    return String(a.cf_payment_id ?? "").localeCompare(
      String(b.cf_payment_id ?? ""),
      undefined,
      { numeric: true },
    );
  });

  const latestTransaction = orderedTransactions.at(-1);
  const checkedAt = new Date();
  const latestStatus = String(
    latestTransaction?.payment_status || "PENDING",
  ).toUpperCase();

  payment.cashfreeLastCheckedAt = checkedAt;
  if (latestTransaction?.payment_status) {
    payment.cashfreeStatus = String(latestTransaction.payment_status).toUpperCase();
  }
  if (latestTransaction?.cf_payment_id !== undefined) {
    payment.cashfreePaymentId = toCashfreePaymentId(latestTransaction.cf_payment_id);
  }
  if (latestTransaction?.bank_reference) {
    payment.cashfreeBankReference = latestTransaction.bank_reference.trim() || undefined;
  }
  if (latestTransaction?.payment_message) {
    payment.upiResponseMessage = latestTransaction.payment_message.trim() || undefined;
  }

  await payment.save();

  if (latestTransaction && latestStatus === "SUCCESS") {
    if (
      latestTransaction.payment_amount !== undefined &&
      Number(latestTransaction.payment_amount) !== Number(payment.amount)
    ) {
      throw new Error("Cashfree payment amount does not match the order amount");
    }

    const finalized = await markCustomerCashfreeSuccess(
      String(payment._id),
      latestTransaction,
      payment.cashfreeOrderId,
    );

    return {
      status: "SUCCESS",
      paymentId: String(finalized.payment._id),
      orderId: finalized.order.orderId,
      cashfreeOrderId: payment.cashfreeOrderId,
      cashfreePaymentId: finalized.payment.cashfreePaymentId,
      bankReference: finalized.payment.cashfreeBankReference,
      paymentMessage: finalized.payment.upiResponseMessage,
      cashfreeStatus: "SUCCESS",
    };
  }

  // No transaction yet, or the latest transaction is still in flight/unknown,
  // is never treated as terminal failure. The backend remains conservative
  // until Cashfree reports a terminal state.
  const status: CashfreePaymentState =
    terminalFailureStatuses.has(latestStatus) ? "FAILED" : "PENDING";

  if (status === "PENDING") {
    payment.upiStatus = "unknown";
    await payment.save();

    return {
      status,
      paymentId: String(payment._id),
      orderId: order.orderId,
      cashfreeOrderId: payment.cashfreeOrderId,
      cashfreePaymentId: payment.cashfreePaymentId,
      bankReference: payment.cashfreeBankReference,
      paymentMessage: payment.upiResponseMessage,
      cashfreeStatus: payment.cashfreeStatus,
    };
  }

  if (!latestTransaction) {
    return {
      status: "PENDING",
      paymentId: String(payment._id),
      orderId: order.orderId,
      cashfreeOrderId: payment.cashfreeOrderId,
      cashfreePaymentId: payment.cashfreePaymentId,
      bankReference: payment.cashfreeBankReference,
      paymentMessage: payment.upiResponseMessage,
      cashfreeStatus: payment.cashfreeStatus,
    };
  }

  const finalized = await markCustomerCashfreeFailure(
    String(payment._id),
    latestTransaction,
    payment.cashfreeOrderId,
  );

  return {
    status: "FAILED",
    paymentId: String(finalized.payment._id),
    orderId: finalized.order.orderId,
    cashfreeOrderId: payment.cashfreeOrderId,
    cashfreePaymentId: finalized.payment.cashfreePaymentId,
    bankReference: finalized.payment.cashfreeBankReference,
    paymentMessage: finalized.payment.upiResponseMessage,
    cashfreeStatus: finalized.payment.cashfreeStatus,
  };
};

export const verifyCashfreeWebhookSignature = (
  signature: string,
  timestamp: string,
  rawBody: string,
) => {
  const secret = process.env.CASHFREE_CLIENT_SECRET?.trim();
  if (!secret) {
    throw new Error("Cashfree secret is not configured");
  }

  const expected = createHmac("sha256", secret)
    .update(`${timestamp}${rawBody}`)
    .digest("base64");

  const expectedBuffer = Buffer.from(expected, "utf8");
  const signatureBuffer = Buffer.from(signature, "utf8");

  if (
    expectedBuffer.length !== signatureBuffer.length ||
    !timingSafeEqual(expectedBuffer, signatureBuffer)
  ) {
    throw new Error("Invalid Cashfree webhook signature");
  }
};

export const processCashfreeWebhook = async (rawBody: string) => {
  let payload: any;

  try {
    payload = JSON.parse(rawBody);
  } catch {
    throw new Error("Invalid Cashfree webhook payload");
  }

  const cashfreeOrderId =
    payload?.data?.order?.order_id?.toString?.().trim() || "";

  if (!cashfreeOrderId) {
    throw new Error("Cashfree webhook order ID is missing");
  }

  const payment = await Payment.findOne({ cashfreeOrderId });
  if (!payment) {
    console.warn("Cashfree webhook received for unknown order:", cashfreeOrderId);
    return { ignored: true };
  }

  payment.cashfreeLastWebhookAt = new Date();
  await payment.save();

  const result = await syncCashfreeCustomerPayment(
    String(payment._id),
  );

  return {
    ignored: false,
    ...result,
  };
};
