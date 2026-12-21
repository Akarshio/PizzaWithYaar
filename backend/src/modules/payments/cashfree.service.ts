import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import axios from "axios";
import mongoose from "mongoose";

import { Order } from "../orders/order.model.js";
import { Payment } from "./payment.model.js";
import {
  expirePaymentAttemptFinal,
  appendPaymentAttemptTransitionInPlace,
  expirePaymentAttemptSoft,
  markPaymentAttemptPending,
  markPaymentAttemptProcessing,
  ensurePaymentAttemptForPayment,
  getCustomerPaymentAttemptStatus,
  isBlockingPaymentAttempt,
  PAYMENT_ATTEMPT_SOFT_DEADLINE_MS,
} from "./payment-attempt.service.js";
import { PaymentAttempt } from "./payment-attempt.model.js";
import { createAuditLog } from "../audit/audit.service.js";
import { releaseCouponReservationForFailedOrder } from "../coupons/coupon.service.js";
import { releasePhoneNumberOfferReservationForFailedOrder } from "../phone-number-offers/phone-number-offer.service.js";
import { releasePromotionUsageForFailedOrder } from "../featured-collections/collection-promotion.usage.js";
import { sendCustomerOrderPush } from "../customers/customerOrderPush.service.js";
import { sendRestaurantNewOrderFcm } from "../devices/restaurantOrderNotification.service.js";
import { CashfreeWebhookEvent } from "./cashfree-webhook-event.model.js";

const CASHFREE_SANDBOX_BASE_URL = "https://sandbox.cashfree.com";
const CASHFREE_PRODUCTION_BASE_URL = "https://api.cashfree.com";
const CASHFREE_API_VERSION =
  process.env.CASHFREE_API_VERSION?.trim() || "2025-01-01";
const CASHFREE_ENVIRONMENT_VALUE =
  process.env.CASHFREE_ENV?.trim().toLowerCase() || "sandbox";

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

const cashfreeHeaders = (options?: {
  idempotencyKey?: string;
  requestId?: string;
}) => {
  const { clientId, clientSecret } = getCashfreeCredentials();
  return {
    "x-client-id": clientId,
    "x-client-secret": clientSecret,
    Accept: "application/json",
    "Content-Type": "application/json",
    "x-api-version": CASHFREE_API_VERSION,
    ...(options?.idempotencyKey
      ? { "x-idempotency-key": options.idempotencyKey }
      : {}),
    ...(options?.requestId
      ? { "x-request-id": options.requestId }
      : {}),
  };
};

const buildCashfreeOrderId = (orderId: string) => {
  const cleanOrderId = orderId.replace(/[^a-zA-Z0-9_-]/g, "");
  return `PWYCF_${cleanOrderId}`;
};

export type CashfreePaymentState =
  | "SUCCESS"
  | "PENDING"
  | "FAILED"
  | "EXPIRED_SOFT"
  | "EXPIRED_FINAL"
  | "CANCELLED"
  | "STALE_SUCCESS";

export interface CashfreePaymentSyncResult {
  status: CashfreePaymentState;
  paymentId: string;
  orderId: string;
  attemptId?: string;
  cashfreeOrderId?: string;
  cashfreePaymentId?: string;
  bankReference?: string;
  paymentMessage?: string;
  cashfreeStatus?: string;
  reconciliationDeadlineAt?: string;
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

const transactionTimestamp = (transaction: CashfreePaymentTransaction) => {
  for (const value of [transaction.payment_completion_time, transaction.payment_time]) {
    const timestamp = value ? Date.parse(value) : Number.NaN;
    if (Number.isFinite(timestamp)) return timestamp;
  }
  const paymentId = Number(transaction.cf_payment_id);
  return Number.isFinite(paymentId) ? paymentId : 0;
};

const chooseAuthoritativeTransaction = (
  transactions: CashfreePaymentTransaction[],
) => {
  const ordered = [...transactions].sort((a, b) => {
    const delta = transactionTimestamp(a) - transactionTimestamp(b);
    if (delta !== 0) return delta;
    return String(a.cf_payment_id ?? "").localeCompare(
      String(b.cf_payment_id ?? ""),
      undefined,
      { numeric: true },
    );
  });

  const successful = ordered.filter(
    (item) => String(item.payment_status || "").toUpperCase() === "SUCCESS",
  );
  if (successful.length) return successful.at(-1)!;

  const pending = ordered.filter((item) =>
    ["PENDING", "NOT_ATTEMPTED", "ACTIVE", "PROCESSING"].includes(
      String(item.payment_status || "").toUpperCase(),
    ),
  );
  if (pending.length) return pending.at(-1)!;

  return ordered.at(-1);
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

const finalizeNormalSuccess = async (
  paymentId: string,
  transaction: CashfreePaymentTransaction,
  cashfreeOrderId: string,
) => {
  const session = await mongoose.startSession();
  let result:
    | {
        alreadyFinalized: boolean;
        stale: false;
        payment: InstanceType<typeof Payment>;
        order: InstanceType<typeof Order>;
        attempt: InstanceType<typeof PaymentAttempt>;
      }
    | {
        alreadyFinalized: true;
        stale: false;
        payment: InstanceType<typeof Payment>;
        order: InstanceType<typeof Order>;
        attempt: InstanceType<typeof PaymentAttempt>;
      }
    | {
        alreadyFinalized: false;
        stale: true;
        payment: InstanceType<typeof Payment>;
        order: InstanceType<typeof Order>;
        attempt: InstanceType<typeof PaymentAttempt>;
      };

  try {
    result = await session.withTransaction(async () => {
      const payment = await Payment.findOne({
        _id: paymentId,
        method: "upi",
      }).session(session);
      if (!payment) throw new Error("Cashfree payment record not found");

      const order = await Order.findOne({
        _id: payment.orderId,
        source: "customer_app",
      }).session(session);
      if (!order) throw new Error("Associated customer order not found");

      let attempt = payment.paymentAttemptId
        ? await PaymentAttempt.findById(payment.paymentAttemptId).session(session)
        : await PaymentAttempt.findOne({ paymentId: payment._id }).session(session);
      if (!attempt) {
        attempt = await ensurePaymentAttemptForPayment(payment, session);
      }
      if (!attempt) throw new Error("Payment attempt record not found");

      if (payment.status === "paid" && attempt.status === "SUCCESS") {
        return { alreadyFinalized: true, stale: false, payment, order, attempt };
      }

      const now = new Date();
      const cashfreePaymentId = toCashfreePaymentId(transaction.cf_payment_id);
      const isActiveAttempt = isBlockingPaymentAttempt(attempt.status);

      // A cancelled/expired attempt is permanently detached from its order.
      // A late Cashfree SUCCESS is recorded as a stale provider success only;
      // it MUST NOT turn the dead payment/order into a paid/confirmed order,
      // must not consume coupon/Featured/new-user state, and must not block a
      // future checkout. The provider success remains visible in cashfreeStatus
      // for operational reconciliation.
      if (!isActiveAttempt) {
        payment.cashfreeOrderId = cashfreeOrderId;
        payment.cashfreePaymentId = cashfreePaymentId;
        payment.cashfreeBankReference = transaction.bank_reference?.trim() || undefined;
        payment.cashfreeStatus = "SUCCESS";
        payment.cashfreeLastCheckedAt = now;
        payment.upiProviderTransactionId =
          cashfreePaymentId || payment.upiProviderTransactionId;
        payment.upiResponseMessage =
          transaction.payment_message?.trim() || payment.upiResponseMessage;
        payment.upiLastCallbackAt = now;
        if (payment.status === "pending") {
          payment.status = "failed";
          payment.upiStatus = "unknown";
        }
        await payment.save({ session });

        attempt.staleSuccessObservedAt = now;
        attempt.staleSuccessCashfreePaymentId = cashfreePaymentId;
        attempt.lastCashfreeStatus = "SUCCESS";
        attempt.lastReconciledAt = now;
        await attempt.save({ session });

        return { alreadyFinalized: false, stale: true, payment, order, attempt };
      }

      const paymentAmount = transaction.payment_amount;
      if (
        paymentAmount !== undefined &&
        Number(paymentAmount) !== Number(payment.amount)
      ) {
        throw new Error("Cashfree payment amount does not match the order amount");
      }

      payment.status = "paid";
      payment.transactionId =
        cashfreePaymentId ||
        transaction.bank_reference?.trim() ||
        payment.cashfreeOrderId ||
        payment.orderReference;
      payment.paidAt = now;
      payment.cashfreeOrderId = cashfreeOrderId;
      payment.cashfreePaymentId = cashfreePaymentId;
      payment.cashfreeBankReference = transaction.bank_reference?.trim() || undefined;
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
      order.preparingAt = order.preparingAt ?? now;

      appendPaymentAttemptTransitionInPlace(attempt, "SUCCESS", "Cashfree SUCCESS");
      attempt.lastCashfreeStatus = "SUCCESS";
      attempt.lastReconciledAt = now;
      attempt.cashfreePaymentId = cashfreePaymentId;
      attempt.cashfreeOrderId = cashfreeOrderId;

      await payment.save({ session });
      await order.save({ session });
      await attempt.save({ session });

      return { alreadyFinalized: false, stale: false, payment, order, attempt };
    });
  } finally {
    await session.endSession();
  }

  if (!result.alreadyFinalized && !result.stale) {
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
          cashfreeBankReference: result.payment.cashfreeBankReference || null,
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

const finalizeFailure = async (
  paymentId: string,
  transaction: CashfreePaymentTransaction,
  cashfreeOrderId: string,
) => {
  const session = await mongoose.startSession();
  try {
    let result: {
      alreadyFinalized: boolean;
      payment: InstanceType<typeof Payment>;
      order: InstanceType<typeof Order>;
      attempt: InstanceType<typeof PaymentAttempt>;
    } | null = null;

    await session.withTransaction(async () => {
      const payment = await Payment.findOne({ _id: paymentId, method: "upi" }).session(session);
      if (!payment) throw new Error("Cashfree payment record not found");
      const order = await Order.findOne({ _id: payment.orderId, source: "customer_app" }).session(session);
      if (!order) throw new Error("Associated customer order not found");

      const attempt = payment.paymentAttemptId
        ? await PaymentAttempt.findById(payment.paymentAttemptId).session(session)
        : await PaymentAttempt.findOne({ paymentId: payment._id }).session(session);
      if (!attempt) throw new Error("Payment attempt record not found");

      if (payment.status === "paid") {
        result = { alreadyFinalized: true, payment, order, attempt };
        return;
      }

      if (["FAILED", "CANCELLED", "EXPIRED_FINAL"].includes(attempt.status) && payment.status === "failed") {
        result = { alreadyFinalized: true, payment, order, attempt };
        return;
      }

      const now = new Date();
      const normalized = String(transaction.payment_status || "FAILED").toUpperCase();
      const cancelled = ["CANCELLED", "CANCELED", "USER_DROPPED"].includes(normalized);

      payment.status = "failed";
      payment.cashfreeOrderId = cashfreeOrderId;
      payment.cashfreePaymentId = toCashfreePaymentId(transaction.cf_payment_id);
      payment.cashfreeBankReference = transaction.bank_reference?.trim() || undefined;
      payment.cashfreeStatus = normalized;
      payment.cashfreeLastCheckedAt = now;
      payment.upiStatus = cancelled ? "cancelled" : "failed";
      payment.upiResponseMessage = transaction.payment_message?.trim() || payment.upiResponseMessage;
      payment.upiLastCallbackAt = now;

      order.paymentStatus = "failed";
      order.orderStatus = "cancelled";
      order.cancelledAt = now;
      order.cancellationReason = cancelled
        ? "UPI payment cancelled"
        : normalized === "EXPIRED"
          ? "UPI payment expired"
          : "UPI payment failed";

      if (attempt.status !== "FAILED" && attempt.status !== "CANCELLED" && attempt.status !== "EXPIRED_FINAL" && attempt.status !== "SUCCESS") {
        const targetStatus =
          attempt.status === "CANCEL_REQUESTED"
            ? "CANCELLED"
            : cancelled
              ? "CANCELLED"
              : "FAILED";
        appendPaymentAttemptTransitionInPlace(
          attempt,
          targetStatus,
          `Cashfree ${normalized}`,
        );
      }
      attempt.lastCashfreeStatus = normalized;
      attempt.lastReconciledAt = now;
      attempt.cashfreePaymentId = toCashfreePaymentId(transaction.cf_payment_id);
      attempt.cashfreeOrderId = cashfreeOrderId;

      await releaseCouponReservationForFailedOrder(session, order);
      await releasePhoneNumberOfferReservationForFailedOrder(session, order);
      await releasePromotionUsageForFailedOrder(order.collectionPromotions, session);

      await payment.save({ session });
      await order.save({ session });
      await attempt.save({ session });

      result = { alreadyFinalized: false, payment, order, attempt };
    });

    return result!;
  } finally {
    await session.endSession();
  }
};

export const createCashfreeOrderForCustomerPayment = async (
  customerId: string,
  paymentId: string,
) => {
  if (!mongoose.Types.ObjectId.isValid(paymentId)) throw new Error("Invalid payment ID");

  const payment = await Payment.findOne({
    _id: paymentId,
    customerId,
    method: "upi",
  });
  if (!payment) throw new Error("Cashfree payment not found");

  const order = await Order.findOne({
    _id: payment.orderId,
    customerId,
    source: "customer_app",
  });
  if (!order) throw new Error("Associated customer order not found");

  const attempt = await ensurePaymentAttemptForPayment(payment);
  if (!attempt) throw new Error("Payment attempt record not found");

  if (payment.status === "paid" && attempt.status === "SUCCESS") {
    return {
      status: "SUCCESS" as const,
      orderId: order.orderId,
      paymentId: String(payment._id),
      attemptId: attempt.attemptId,
      cashfreeOrderId: payment.cashfreeOrderId,
      paymentSessionId: payment.cashfreePaymentSessionId,
      environment: payment.cashfreeEnvironment,
    };
  }

  if (!isBlockingPaymentAttempt(attempt.status)) {
    throw new Error("This payment attempt is no longer active. Start a new order to retry payment.");
  }

  if (payment.cashfreeOrderId && payment.cashfreePaymentSessionId) {
    await markPaymentAttemptProcessing(attempt.attemptId, {
      cashfreeOrderId: payment.cashfreeOrderId,
      paymentSessionId: payment.cashfreePaymentSessionId,
      environment: payment.cashfreeEnvironment ?? CASHFREE_ENVIRONMENT,
    });
    return {
      status: "PENDING" as const,
      orderId: order.orderId,
      paymentId: String(payment._id),
      attemptId: attempt.attemptId,
      cashfreeOrderId: payment.cashfreeOrderId,
      paymentSessionId: payment.cashfreePaymentSessionId,
      environment: payment.cashfreeEnvironment ?? CASHFREE_ENVIRONMENT,
      reconciliationDeadlineAt: attempt.reconciliationDeadlineAt.toISOString(),
    };
  }

  if (attempt.cashfreeExpiryAt.getTime() <= Date.now()) {
    await expirePaymentAttemptFinal(attempt.attemptId);
    throw new Error("This payment attempt has expired. Start a new payment.");
  }

  const notifyUrl = process.env.CASHFREE_NOTIFY_URL?.trim();
  if (CASHFREE_ENVIRONMENT === "production" && !notifyUrl) {
    throw new Error("CASHFREE_NOTIFY_URL is required when CASHFREE_ENV=production");
  }

  const requestBody: Record<string, unknown> = {
    order_amount: Number(payment.amount.toFixed(2)),
    order_currency: "INR",
    order_id: buildCashfreeOrderId(order.orderId),
    order_expiry_time: attempt.cashfreeExpiryAt.toISOString(),
    customer_details: {
      customer_id: `pwy_${customerId.trim()}`,
      customer_phone: String(order.customerPhone || "").replace(/\D/g, ""),
    },
    order_note: `Pizza With Yaar ${order.orderId}`,
  };

  if (notifyUrl) {
    requestBody.order_meta = { notify_url: notifyUrl };
  }

  const phone = String((requestBody.customer_details as Record<string, unknown>).customer_phone || "");
  if (phone.length !== 10) throw new Error("Customer phone number is invalid for Cashfree");

  // Cashfree requires a UUID idempotency key for Create Order. Persist the
  // key on the PaymentAttempt so a retry after a network/API failure cannot
  // create a second Cashfree order for the same attempt.
  let cashfreeIdempotencyKey = attempt.cashfreeIdempotencyKey?.trim();
  if (!cashfreeIdempotencyKey) {
    cashfreeIdempotencyKey = randomUUID();
    const persistedAttempt = await PaymentAttempt.findOneAndUpdate(
      { _id: attempt._id, $or: [
        { cashfreeIdempotencyKey: { $exists: false } },
        { cashfreeIdempotencyKey: { $in: [null, ""] } },
      ] },
      { $set: { cashfreeIdempotencyKey } },
      { new: true },
    );
    if (persistedAttempt?.cashfreeIdempotencyKey) {
      cashfreeIdempotencyKey = persistedAttempt.cashfreeIdempotencyKey;
    } else {
      const refreshedAttempt = await PaymentAttempt.findById(attempt._id).lean();
      if (!refreshedAttempt?.cashfreeIdempotencyKey) {
        throw new Error("Unable to persist Cashfree idempotency key for payment attempt");
      }
      cashfreeIdempotencyKey = refreshedAttempt.cashfreeIdempotencyKey;
    }
  }

  const cashfreeRequestId = randomUUID();

  let response;
  try {
    response = await axios.post<CashfreeOrderResponse>(
      `${CASHFREE_BASE_URL}/pg/orders`,
      requestBody,
      {
        headers: cashfreeHeaders({
          idempotencyKey: cashfreeIdempotencyKey,
          requestId: cashfreeRequestId,
        }),
        timeout: 15_000,
      },
    );
  } catch (error: any) {
    const provider = error?.response?.data;
    const providerMessage =
      typeof provider?.message === "string" ? provider.message.trim() : "";
    const providerCode =
      typeof provider?.code === "string" ? provider.code.trim() : "";
    console.error("Cashfree Create Order failed", {
      status: error?.response?.status ?? null,
      code: providerCode || null,
      message: providerMessage || error?.message || "Unknown Cashfree error",
      type: typeof provider?.type === "string" ? provider.type : null,
      requestId: cashfreeRequestId,
      cashfreeOrderId: requestBody.order_id,
    });

    throw new Error(
      providerMessage
        ? `Cashfree Create Order failed: ${providerMessage}${providerCode ? ` (${providerCode})` : ""}`
        : `Cashfree Create Order failed (request ${cashfreeRequestId}).`,
    );
  }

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

  await markPaymentAttemptProcessing(attempt.attemptId, {
    cashfreeOrderId: cashfreeOrder.order_id,
    paymentSessionId: cashfreeOrder.payment_session_id,
    environment: CASHFREE_ENVIRONMENT,
  });

  return {
    status: "PENDING" as const,
    orderId: order.orderId,
    paymentId: String(payment._id),
    attemptId: attempt.attemptId,
    cashfreeOrderId: cashfreeOrder.order_id,
    paymentSessionId: cashfreeOrder.payment_session_id,
    environment: CASHFREE_ENVIRONMENT,
    reconciliationDeadlineAt: attempt.reconciliationDeadlineAt.toISOString(),
  };
};

export const syncCashfreeCustomerPayment = async (
  paymentId: string,
  customerId?: string,
  options?: { reconcileTerminal?: boolean },
): Promise<CashfreePaymentSyncResult> => {
  if (!mongoose.Types.ObjectId.isValid(paymentId)) throw new Error("Invalid payment ID");

  const filter: Record<string, unknown> = { _id: paymentId, method: "upi" };
  if (customerId?.trim()) filter.customerId = customerId.trim();

  const payment = await Payment.findOne(filter);
  if (!payment) throw new Error("Cashfree payment not found");

  const order = await Order.findOne({ _id: payment.orderId, source: "customer_app" });
  if (!order) throw new Error("Associated customer order not found");

  const attempt = await ensurePaymentAttemptForPayment(payment);
  if (!attempt) throw new Error("Payment attempt record not found");

  if (payment.status === "paid") {
    return {
      status: attempt.status === "SUCCESS" ? "SUCCESS" : "STALE_SUCCESS",
      paymentId: String(payment._id),
      orderId: order.orderId,
      attemptId: attempt.attemptId,
      cashfreeOrderId: payment.cashfreeOrderId,
      cashfreePaymentId: payment.cashfreePaymentId,
      bankReference: payment.cashfreeBankReference,
      paymentMessage: payment.upiResponseMessage,
      cashfreeStatus: payment.cashfreeStatus,
      reconciliationDeadlineAt: attempt.reconciliationDeadlineAt.toISOString(),
    };
  }

  const now = new Date();
  const reconcileTerminal = options?.reconcileTerminal === true;
  if (["FAILED", "CANCELLED", "EXPIRED_FINAL"].includes(attempt.status) && !reconcileTerminal) {
    return {
      status:
        attempt.status === "EXPIRED_FINAL"
          ? "EXPIRED_FINAL"
          : attempt.status === "CANCELLED"
            ? "CANCELLED"
            : "FAILED",
      paymentId: String(payment._id),
      orderId: order.orderId,
      attemptId: attempt.attemptId,
      cashfreeOrderId: payment.cashfreeOrderId,
      cashfreePaymentId: payment.cashfreePaymentId,
      bankReference: payment.cashfreeBankReference,
      paymentMessage: payment.upiResponseMessage,
      cashfreeStatus: payment.cashfreeStatus,
    };
  }

  if (!payment.cashfreeOrderId) {
    if (attempt.finalExpiryAt <= now) {
      await expirePaymentAttemptFinal(attempt.attemptId);
      return {
        status: "EXPIRED_FINAL",
        paymentId: String(payment._id),
        orderId: order.orderId,
        attemptId: attempt.attemptId,
      };
    }
    await markPaymentAttemptPending(attempt.attemptId, "NO_CASHFREE_TRANSACTION");
    return {
      status: "PENDING",
      paymentId: String(payment._id),
      orderId: order.orderId,
      attemptId: attempt.attemptId,
      reconciliationDeadlineAt: attempt.reconciliationDeadlineAt.toISOString(),
    };
  }

  // Once an attempt is non-blocking, keep its Checkout state non-blocking even
  // while the provider is still being reconciled. A provider terminal result or
  // late SUCCESS is handled below.
  if (attempt.status === "CANCEL_REQUESTED" && !reconcileTerminal) {
    return {
      status: "CANCELLED",
      paymentId: String(payment._id),
      orderId: order.orderId,
      attemptId: attempt.attemptId,
      cashfreeOrderId: payment.cashfreeOrderId,
      cashfreePaymentId: payment.cashfreePaymentId,
      cashfreeStatus: payment.cashfreeStatus,
    };
  }

  const transactions = await getPaymentTransactions(payment.cashfreeOrderId);
  const transaction = chooseAuthoritativeTransaction(transactions);
  const status = String(transaction?.payment_status || "PENDING").toUpperCase();

  payment.cashfreeLastCheckedAt = now;
  payment.cashfreeStatus = status;
  if (transaction?.cf_payment_id !== undefined) payment.cashfreePaymentId = toCashfreePaymentId(transaction.cf_payment_id);
  if (transaction?.bank_reference) payment.cashfreeBankReference = transaction.bank_reference.trim() || undefined;
  if (transaction?.payment_message) payment.upiResponseMessage = transaction.payment_message.trim() || undefined;
  await payment.save();

  if (status === "SUCCESS") {
    const finalized = await finalizeNormalSuccess(
      String(payment._id),
      transaction!,
      payment.cashfreeOrderId,
    );

    return {
      status: finalized.stale ? "STALE_SUCCESS" : "SUCCESS",
      paymentId: String(finalized.payment._id),
      orderId: finalized.order.orderId,
      attemptId: finalized.attempt.attemptId,
      cashfreeOrderId: payment.cashfreeOrderId,
      cashfreePaymentId: finalized.payment.cashfreePaymentId,
      bankReference: finalized.payment.cashfreeBankReference,
      paymentMessage: finalized.payment.upiResponseMessage,
      cashfreeStatus: "SUCCESS",
    };
  }

  if (["FAILED", "USER_DROPPED", "CANCELLED", "CANCELED", "EXPIRED"].includes(status)) {
    const finalized = await finalizeFailure(
      String(payment._id),
      transaction!,
      payment.cashfreeOrderId,
    );
    return {
      status: status === "CANCELLED" || status === "CANCELED" || status === "USER_DROPPED" ? "CANCELLED" : "FAILED",
      paymentId: String(finalized.payment._id),
      orderId: finalized.order.orderId,
      attemptId: finalized.attempt.attemptId,
      cashfreeOrderId: payment.cashfreeOrderId,
      cashfreePaymentId: finalized.payment.cashfreePaymentId,
      bankReference: finalized.payment.cashfreeBankReference,
      paymentMessage: finalized.payment.upiResponseMessage,
      cashfreeStatus: finalized.payment.cashfreeStatus,
    };
  }

  if (isBlockingPaymentAttempt(attempt.status)) {
    if (attempt.finalExpiryAt <= now) {
      await expirePaymentAttemptFinal(attempt.attemptId);
      return {
        status: "EXPIRED_FINAL",
        paymentId: String(payment._id),
        orderId: order.orderId,
        attemptId: attempt.attemptId,
        cashfreeOrderId: payment.cashfreeOrderId,
        cashfreePaymentId: payment.cashfreePaymentId,
        cashfreeStatus: payment.cashfreeStatus,
      };
    }

    if (attempt.reconciliationDeadlineAt <= now) {
      await expirePaymentAttemptSoft(attempt.attemptId, customerId);
      const refreshed = await PaymentAttempt.findById(attempt._id).lean();
      return {
        status: "EXPIRED_SOFT",
        paymentId: String(payment._id),
        orderId: order.orderId,
        attemptId: attempt.attemptId,
        cashfreeOrderId: payment.cashfreeOrderId,
        cashfreePaymentId: payment.cashfreePaymentId,
        cashfreeStatus: payment.cashfreeStatus,
        reconciliationDeadlineAt: refreshed?.reconciliationDeadlineAt.toISOString(),
      };
    }
  }

  if (attempt.status === "EXPIRED_SOFT") {
    return {
      status: "EXPIRED_SOFT",
      paymentId: String(payment._id),
      orderId: order.orderId,
      attemptId: attempt.attemptId,
      cashfreeOrderId: payment.cashfreeOrderId,
      cashfreePaymentId: payment.cashfreePaymentId,
      bankReference: payment.cashfreeBankReference,
      paymentMessage: payment.upiResponseMessage,
      cashfreeStatus: status,
      reconciliationDeadlineAt: attempt.reconciliationDeadlineAt.toISOString(),
    };
  }

  if (attempt.status === "CANCEL_REQUESTED") {
    return {
      status: "CANCELLED",
      paymentId: String(payment._id),
      orderId: order.orderId,
      attemptId: attempt.attemptId,
      cashfreeOrderId: payment.cashfreeOrderId,
      cashfreePaymentId: payment.cashfreePaymentId,
      bankReference: payment.cashfreeBankReference,
      paymentMessage: payment.upiResponseMessage,
      cashfreeStatus: status,
    };
  }

  await markPaymentAttemptPending(attempt.attemptId, status);
  return {
    status: "PENDING",
    paymentId: String(payment._id),
    orderId: order.orderId,
    attemptId: attempt.attemptId,
    cashfreeOrderId: payment.cashfreeOrderId,
    cashfreePaymentId: payment.cashfreePaymentId,
    bankReference: payment.cashfreeBankReference,
    paymentMessage: payment.upiResponseMessage,
    cashfreeStatus: status,
    reconciliationDeadlineAt: attempt.reconciliationDeadlineAt.toISOString(),
  };
};

export const verifyCashfreeWebhookSignature = (
  signature: string,
  timestamp: string,
  rawBody: string,
) => {
  const secret = process.env.CASHFREE_CLIENT_SECRET?.trim();
  if (!secret) throw new Error("Cashfree secret is not configured");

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

const buildWebhookEventKey = (rawBody: string, timestamp: string, payload: any) => {
  const explicit =
    payload?.event_id?.toString?.() ||
    payload?.data?.event_id?.toString?.();
  const basis =
    explicit ||
    `${payload?.type || ""}|${payload?.data?.order?.order_id || ""}|${payload?.data?.payment?.cf_payment_id || ""}|${payload?.data?.payment?.payment_status || ""}|${payload?.data?.payment?.payment_time || ""}|${timestamp}|${rawBody}`;
  return createHash("sha256").update(basis).digest("hex");
};

export const processCashfreeWebhook = async (rawBody: string, timestamp?: string) => {
  let payload: any;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    throw new Error("Invalid Cashfree webhook payload");
  }

  const eventKey = buildWebhookEventKey(rawBody, timestamp || "", payload);
  let event = await CashfreeWebhookEvent.findOne({ eventKey }).lean();

  if (event?.processedAt) {
    return { ignored: true, duplicate: true };
  }

  if (!event) {
    try {
      event = await CashfreeWebhookEvent.create({
        eventKey,
        receivedAt: new Date(),
        eventType: payload?.type?.toString?.() || "unknown",
      });
    } catch (error: any) {
      const code = Number(error?.code);
      if (code !== 11000) throw error;

      // Another webhook delivery for the same event won the insert race. The
      // event is intentionally NOT considered processed unless processedAt is
      // present, so a transient failure in that other attempt remains retryable.
      event = await CashfreeWebhookEvent.findOne({ eventKey }).lean();
      if (!event) throw error;
      if (event.processedAt) {
        return { ignored: true, duplicate: true };
      }
    }
  }

  const cashfreeOrderId = payload?.data?.order?.order_id?.toString?.().trim() || "";
  if (!cashfreeOrderId) return { ignored: true, duplicate: false };

  const payment = await Payment.findOne({ cashfreeOrderId });
  if (!payment) return { ignored: true, duplicate: false };

  payment.cashfreeLastWebhookAt = new Date();
  await payment.save();

  // The event is marked processed ONLY after payment reconciliation succeeds.
  // Any exception before this point leaves processedAt unset, so Cashfree can
  // safely retry the same webhook delivery.
  const result = await syncCashfreeCustomerPayment(String(payment._id), undefined, {
    reconcileTerminal: true,
  });

  await CashfreeWebhookEvent.updateOne(
    { eventKey },
    { $set: { processedAt: new Date() } },
  );

  return { ignored: false, duplicate: false, ...result };
};

export const getCustomerPaymentAttemptById = async (
  attemptId: string,
  customerId: string,
) => getCustomerPaymentAttemptStatus(attemptId, customerId);

export const PAYMENT_RECONCILIATION_SOFT_WINDOW_MS = PAYMENT_ATTEMPT_SOFT_DEADLINE_MS;
