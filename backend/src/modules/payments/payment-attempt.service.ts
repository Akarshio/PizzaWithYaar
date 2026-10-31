import mongoose from "mongoose";
import { randomUUID } from "node:crypto";

import { Order } from "../orders/order.model.js";
import { releaseCouponReservationForFailedOrder } from "../coupons/coupon.service.js";
import { releasePhoneNumberOfferReservationForFailedOrder } from "../phone-number-offers/phone-number-offer.service.js";
import { releasePromotionUsageForFailedOrder } from "../featured-collections/collection-promotion.usage.js";
import { Payment } from "./payment.model.js";
import {
  BLOCKING_PAYMENT_ATTEMPT_STATUSES,
  IPaymentAttempt,
  LATE_SUCCESS_RECONCILING_PAYMENT_ATTEMPT_STATUSES,
  PaymentAttempt,
  PaymentAttemptStatus,
} from "./payment-attempt.model.js";

export const PAYMENT_ATTEMPT_SOFT_DEADLINE_MS =
  Number(process.env.PWY_UPI_SOFT_DEADLINE_MS || 60_000);
const MIN_CASHFREE_ORDER_EXPIRY_MS = 16 * 60_000; // Cashfree requires strictly more than 15 minutes.
const MAX_CASHFREE_ORDER_EXPIRY_MS = 29 * 24 * 60 * 60_000; // Keep safely below Cashfree's 30-day limit.
const DEFAULT_CASHFREE_ORDER_EXPIRY_MS = 20 * 60_000;

const configuredCashfreeExpiryMs = Number(
  process.env.PWY_UPI_CASHFREE_EXPIRY_MS || DEFAULT_CASHFREE_ORDER_EXPIRY_MS,
);

export const CASHFREE_ORDER_EXPIRY_MS = Math.min(
  Math.max(
    Number.isFinite(configuredCashfreeExpiryMs)
      ? configuredCashfreeExpiryMs
      : DEFAULT_CASHFREE_ORDER_EXPIRY_MS,
    MIN_CASHFREE_ORDER_EXPIRY_MS,
  ),
  MAX_CASHFREE_ORDER_EXPIRY_MS,
);

export const PAYMENT_ATTEMPT_FINAL_GRACE_MS =
  Number(process.env.PWY_UPI_FINAL_GRACE_MS || 2 * 60_000);

const asObjectId = (value: string | mongoose.Types.ObjectId) =>
  value instanceof mongoose.Types.ObjectId
    ? value
    : new mongoose.Types.ObjectId(value);

const newAttemptId = () =>
  `PWY-UPI-${Date.now()}-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;

/**
 * The legacy v1 index used {customerId, status}, which allowed one PENDING
 * and one PROCESSING attempt for the same customer. Replace that index with
 * a true customer-level partial unique index covering all blocking states.
 */
export const ensurePaymentAttemptIndexes = async () => {
  const indexName = "customer_one_blocking_payment_attempt";
  const expectedKey = JSON.stringify({ customerId: 1 });
  const expectedPartial = JSON.stringify({
    status: { $in: [...BLOCKING_PAYMENT_ATTEMPT_STATUSES] },
  });

  const isValidTargetIndex = (index: any) => {
    if (!index) return false;
    const targetKey = JSON.stringify(index.key ?? {});
    const targetPartial = JSON.stringify(index.partialFilterExpression ?? {});
    return (
      targetKey === expectedKey &&
      targetPartial === expectedPartial &&
      index.unique === true
    );
  };

  const isLegacyCustomerStatusIndex = (index: any) => {
    if (!index?.name || index.name === indexName) return false;
    const keyEntries = Object.entries(index.key ?? {});
    return (
      keyEntries.length === 2 &&
      keyEntries.some(([field]) => field === "customerId") &&
      keyEntries.some(([field]) => field === "status")
    );
  };

  // Do not drop or replace anything until the required final index itself is
  // known to exist with the exact intended unique partial definition.
  // Existing documents are never rewritten, repaired, terminalized, or
  // migrated by this startup check.
  let indexes = await PaymentAttempt.collection.listIndexes().toArray();
  let target = indexes.find((index) => index.name === indexName);

  if (!isValidTargetIndex(target)) {
    if (target) {
      throw new Error(
        `PaymentAttempt index ${indexName} exists but does not match the required unique partial definition. No index was dropped or replaced and no data was migrated. Reconcile the existing index explicitly, then restart the backend.`,
      );
    }

    try {
      await PaymentAttempt.collection.createIndex(
        { customerId: 1 },
        {
          unique: true,
          name: indexName,
          partialFilterExpression: {
            status: { $in: [...BLOCKING_PAYMENT_ATTEMPT_STATUSES] },
          },
        },
      );
    } catch (error: any) {
      const message = error?.message || String(error);
      if (String(message).toLowerCase().includes("duplicate key")) {
        throw new Error(
          `PaymentAttempt blocking index could not be created because existing PaymentAttempt data contains duplicate blocking attempts. No data was migrated or changed. Reconcile the duplicate PaymentAttempt documents explicitly, then restart the backend. Original error: ${message}`,
        );
      }
      throw error;
    }
  }

  // Re-read and validate the final named index after creation. Only after this
  // exact unique partial constraint is confirmed may obsolete legacy indexes
  // be removed.
  indexes = await PaymentAttempt.collection.listIndexes().toArray();
  target = indexes.find((index) => index.name === indexName);

  if (!isValidTargetIndex(target)) {
    throw new Error(
      `PaymentAttempt index ${indexName} could not be validated with the required unique partial definition. No obsolete indexes were removed and no data was migrated.`,
    );
  }

  for (const index of indexes) {
    if (isLegacyCustomerStatusIndex(index)) {
      await PaymentAttempt.collection.dropIndex(index.name);
    }
  }
};

const canTransition = (from: PaymentAttemptStatus, to: PaymentAttemptStatus) => {
  if (from === to) return true;

  const transitions: Record<PaymentAttemptStatus, readonly PaymentAttemptStatus[]> = {
    CREATED: ["PROCESSING", "PENDING", "CANCEL_REQUESTED", "CANCELLED", "EXPIRED_SOFT", "EXPIRED_FINAL", "SUCCESS", "FAILED"],
    PROCESSING: ["PENDING", "CANCEL_REQUESTED", "CANCELLED", "EXPIRED_SOFT", "EXPIRED_FINAL", "SUCCESS", "FAILED"],
    PENDING: ["CANCEL_REQUESTED", "CANCELLED", "EXPIRED_SOFT", "EXPIRED_FINAL", "SUCCESS", "FAILED"],
    CANCEL_REQUESTED: ["CANCELLED", "EXPIRED_FINAL"],
    EXPIRED_SOFT: ["EXPIRED_FINAL", "CANCELLED", "FAILED"],
    CANCELLED: [],
    EXPIRED_FINAL: [],
    SUCCESS: [],
    FAILED: [],
  };

  return transitions[from].includes(to);
};

export const appendPaymentAttemptTransitionInPlace = (
  attempt: IPaymentAttempt,
  to: PaymentAttemptStatus,
  reason?: string,
) => {
  const from = attempt.status;
  if (!canTransition(from, to)) {
    throw new Error(`Invalid payment attempt transition: ${from} -> ${to}`);
  }

  if (from === to) return;
  const now = new Date();
  attempt.transitions = [
    ...(attempt.transitions ?? []),
    { from, to, at: now, ...(reason ? { reason } : {}) },
  ].slice(-20);
  attempt.status = to;

  if (["SUCCESS", "FAILED", "CANCELLED", "EXPIRED_FINAL"].includes(to)) {
    attempt.terminalAt = now;
  }
};

export const isBlockingPaymentAttempt = (status: PaymentAttemptStatus) =>
  (BLOCKING_PAYMENT_ATTEMPT_STATUSES as readonly PaymentAttemptStatus[]).includes(status);

export const createCustomerPaymentAttempt = async (
  session: mongoose.ClientSession,
  params: {
    customerId: string | mongoose.Types.ObjectId;
    orderId: mongoose.Types.ObjectId;
    paymentId: mongoose.Types.ObjectId;
    idempotencyKey: string;
    checkoutFingerprint: string;
  },
) => {
  const existingBlocking = await PaymentAttempt.findOne({
    customerId: asObjectId(params.customerId),
    status: { $in: [...BLOCKING_PAYMENT_ATTEMPT_STATUSES] },
  }).session(session);
  if (existingBlocking) {
    throw new Error(
      "Another UPI payment is already being verified. Please wait for it to finish or cancel it before starting another payment.",
    );
  }

  const createdAt = new Date();
  const reconciliationDeadlineAt = new Date(
    createdAt.getTime() + PAYMENT_ATTEMPT_SOFT_DEADLINE_MS,
  );
  const cashfreeExpiryAt = new Date(
    createdAt.getTime() + CASHFREE_ORDER_EXPIRY_MS,
  );
  const finalExpiryAt = new Date(
    cashfreeExpiryAt.getTime() + PAYMENT_ATTEMPT_FINAL_GRACE_MS,
  );

  const attempt = new PaymentAttempt({
    attemptId: newAttemptId(),
    customerId: asObjectId(params.customerId),
    orderId: params.orderId,
    paymentId: params.paymentId,
    idempotencyKey: params.idempotencyKey,
    cashfreeIdempotencyKey: randomUUID(),
    checkoutFingerprint: params.checkoutFingerprint,
    flow: "upi",
    status: "CREATED",
    reconciliationDeadlineAt,
    cashfreeExpiryAt,
    finalExpiryAt,
    transitions: [],
  });

  await attempt.save({ session });
  return attempt;
};

export const findPaymentAttemptById = async (
  attemptId: string,
  customerId?: string,
) => {
  const filter: Record<string, unknown> = { attemptId };
  if (customerId) filter.customerId = customerId;
  return PaymentAttempt.findOne(filter).populate("orderId").lean();
};

export const findPaymentAttemptByPaymentId = async (
  paymentId: string,
  customerId?: string,
) => {
  const filter: Record<string, unknown> = { paymentId };
  if (customerId) filter.customerId = customerId;
  return PaymentAttempt.findOne(filter).populate("orderId").lean();
};

const releaseReservations = async (
  session: mongoose.ClientSession,
  order: InstanceType<typeof Order>,
) => {
  await releaseCouponReservationForFailedOrder(session, order);
  await releasePhoneNumberOfferReservationForFailedOrder(session, order);
  await releasePromotionUsageForFailedOrder(
    order.collectionPromotions,
    session,
  );
};

const cancelAssociatedOrderAndReleaseReservations = async (
  session: mongoose.ClientSession,
  order: InstanceType<typeof Order>,
  reason: string,
) => {
  if (order.orderStatus !== "cancelled") {
    const now = new Date();
    order.orderStatus = "cancelled";
    order.cancelledAt = now;
    order.cancellationReason = reason;
    await order.save({ session });
  }

  // Release is deliberately independent of orderStatus so a second,
  // idempotent reconciliation can repair reservations that pre-date the
  // payment-attempt lifecycle without decrementing usage twice.
  await releaseReservations(session, order);
  order.markModified("collectionPromotions");
  await order.save({ session });
};

export const getBlockingCustomerPaymentAttempt = async (
  customerId: string,
) => {
  return PaymentAttempt.findOne({
    customerId: asObjectId(customerId),
    status: { $in: [...BLOCKING_PAYMENT_ATTEMPT_STATUSES] },
  })
    .sort({ createdAt: -1 })
    .populate("orderId")
    .lean();
};


export const transitionPaymentAttempt = async (
  attemptId: string,
  to: PaymentAttemptStatus,
  reason?: string,
  session?: mongoose.ClientSession,
) => {
  const query = PaymentAttempt.findOne({ attemptId });
  if (session) query.session(session);
  const attempt = await query.exec();
  if (!attempt) throw new Error("Payment attempt not found");

  const from = attempt.status;
  if (from === to) return attempt;
  if (!canTransition(from, to)) {
    throw new Error(`Invalid payment attempt transition: ${from} -> ${to}`);
  }

  const now = new Date();
  const transition = { from, to, at: now, ...(reason ? { reason } : {}) };
  const guarded = await PaymentAttempt.findOneAndUpdate(
    { attemptId, status: from },
    {
      $set: {
        status: to,
        lastReconciledAt: now,
        ...(terminalPaymentAttemptStatus(to) ? { terminalAt: now } : {}),
      },
      $push: {
        transitions: { $each: [transition], $slice: -20 },
      },
    },
    { new: true, session },
  );

  if (!guarded) {
    const latestQuery = PaymentAttempt.findOne({ attemptId });
    if (session) latestQuery.session(session);
    const latest = await latestQuery.exec();
    if (latest?.status === to) return latest;
    throw new Error(`Payment attempt transition race: ${from} -> ${to}`);
  }

  return guarded;
};

const terminalPaymentAttemptStatus = (status: PaymentAttemptStatus) =>
  ["SUCCESS", "FAILED", "CANCELLED", "EXPIRED_FINAL"].includes(status);


export const markPaymentAttemptProcessing = async (
  attemptId: string,
  details: {
    cashfreeOrderId: string;
    paymentSessionId: string;
    environment: "sandbox" | "production";
  },
) => {
  const attempt = await PaymentAttempt.findOneAndUpdate(
    {
      attemptId,
      status: { $in: [...BLOCKING_PAYMENT_ATTEMPT_STATUSES] },
    },
    {
      $set: {
        cashfreeOrderId: details.cashfreeOrderId,
        cashfreePaymentSessionId: details.paymentSessionId,
        cashfreeEnvironment: details.environment,
        lastReconciledAt: new Date(),
      },
    },
    { new: true },
  );

  if (!attempt) {
    const terminal = await PaymentAttempt.findOne({ attemptId });
    if (!terminal) throw new Error("Payment attempt not found");
    return terminal;
  }

  if (attempt.status === "CREATED") {
    await PaymentAttempt.updateOne(
      { attemptId, status: "CREATED" },
      {
        $set: { status: "PROCESSING", lastReconciledAt: new Date() },
        $push: {
          transitions: {
            from: "CREATED",
            to: "PROCESSING",
            at: new Date(),
            reason: "Cashfree session created",
          },
        },
      },
    );
  }

  return PaymentAttempt.findOne({ attemptId });
};


export const markPaymentAttemptPending = async (
  attemptId: string,
  cashfreeStatus?: string,
) => {
  const now = new Date();

  for (const from of ["CREATED", "PROCESSING"] as const) {
    const transitioned = await PaymentAttempt.findOneAndUpdate(
      { attemptId, status: from },
      {
        $set: {
          status: "PENDING",
          lastCashfreeStatus: cashfreeStatus,
          lastReconciledAt: now,
        },
        $push: {
          transitions: {
            from,
            to: "PENDING",
            at: now,
            reason: "Cashfree payment still unresolved",
          },
        },
      },
      { new: true },
    );

    if (transitioned) return transitioned;
  }

  const pending = await PaymentAttempt.findOneAndUpdate(
    { attemptId, status: "PENDING" },
    {
      $set: {
        lastCashfreeStatus: cashfreeStatus,
        lastReconciledAt: now,
      },
    },
    { new: true },
  );

  if (pending) return pending;

  const attempt = await PaymentAttempt.findOne({ attemptId });
  if (!attempt) throw new Error("Payment attempt not found");
  return attempt;
};


export const expirePaymentAttemptSoft = async (
  attemptId: string,
  customerId?: string,
) => {
  const session = await mongoose.startSession();
  try {
    let attempt: InstanceType<typeof PaymentAttempt> | null = null;
    await session.withTransaction(async () => {
      const filter: Record<string, unknown> = {
        attemptId,
        status: { $in: [...BLOCKING_PAYMENT_ATTEMPT_STATUSES] },
      };
      if (customerId) filter.customerId = asObjectId(customerId);

      attempt = await PaymentAttempt.findOne(filter).session(session);
      if (!attempt) return;

      appendPaymentAttemptTransitionInPlace(
        attempt,
        "EXPIRED_SOFT",
        "Reconciliation window elapsed; payment remains provider-reconcilable",
      );
      attempt.softExpiredAt = new Date();
      attempt.lastReconciledAt = new Date();
      await attempt.save({ session });

      const payment = await Payment.findById(attempt.paymentId).session(session);
      if (payment) {
        // EXPIRED_SOFT is deliberately not FAILED. The provider may still
        // report a SUCCESS later. We only make the attempt non-blocking and
        // release checkout-time reservations so a NEW order can retry safely.
        payment.cashfreeLastCheckedAt = new Date();
        payment.upiStatus = "unknown";
        payment.cashfreeStatus = payment.cashfreeStatus || "PENDING";
        await payment.save({ session });
      }

      const order = await Order.findOne({
        _id: attempt.orderId,
        source: "customer_app",
      }).session(session);
      if (order) {
        await releaseReservations(session, order);
        // EXPIRED_SOFT makes the PaymentAttempt non-blocking while the server
        // continues provider reconciliation. The associated unpaid customer
        // Order is nevertheless terminal from the user's perspective so it
        // can never appear as "Order received" or remain in Active Orders.
        // A later Cashfree SUCCESS is handled separately as STALE_SUCCESS and
        // can never resurrect this order.
        if (order.paymentStatus !== "paid") {
          order.paymentStatus = "failed";
          order.orderStatus = "cancelled";
          order.cancelledAt = order.cancelledAt || new Date();
          order.cancellationReason =
            order.cancellationReason ||
            "UPI payment could not be confirmed within the checkout window";
          await order.save({ session });
        }
      }
    });
    return attempt;
  } finally {
    await session.endSession();
  }
};


export const expirePaymentAttemptFinal = async (
  attemptId: string,
) => {
  const session = await mongoose.startSession();
  try {
    let result: { attempt: InstanceType<typeof PaymentAttempt>; payment: InstanceType<typeof Payment> } | null = null;
    await session.withTransaction(async () => {
      const attempt = await PaymentAttempt.findOne({
        attemptId,
        status: { $in: ["CANCEL_REQUESTED", "EXPIRED_SOFT", "PROCESSING", "PENDING", "CREATED"] },
      }).session(session);
      if (!attempt) return;

      appendPaymentAttemptTransitionInPlace(attempt, "EXPIRED_FINAL", "Server payment expiry reached");
      attempt.finalExpiredAt = new Date();
      await attempt.save({ session });

      const payment = await Payment.findById(attempt.paymentId).session(session);
      if (!payment) return;

      if (payment.status !== "paid") {
        payment.status = "failed";
        payment.upiStatus = "failed";
        payment.cashfreeStatus = payment.cashfreeStatus || "EXPIRED";
        payment.cashfreeLastCheckedAt = new Date();
        await payment.save({ session });
      }

      const order = await Order.findById(attempt.orderId).session(session);
      if (order) {
        await cancelAssociatedOrderAndReleaseReservations(
          session,
          order,
          "UPI payment attempt expired",
        );
        if (payment.status !== "paid") {
          order.paymentStatus = "failed";
          await order.save({ session });
        }
      }

      result = { attempt, payment };
    });
    return result;
  } finally {
    await session.endSession();
  }
};

export type PaymentAttemptCancelOutcome =
  | "CANCEL_REQUESTED"
  | "SUCCESS_ALREADY_COMMITTED"
  | "ALREADY_TERMINAL";

export const requestPaymentAttemptCancellation = async (
  attemptId: string,
  customerId: string,
) => {
  const session = await mongoose.startSession();
  try {
    let result: { attempt: InstanceType<typeof PaymentAttempt>; outcome: PaymentAttemptCancelOutcome } | null = null;
    await session.withTransaction(async () => {
      const attempt = await PaymentAttempt.findOne({
        attemptId,
        customerId: asObjectId(customerId),
      }).session(session);

      if (!attempt) {
        throw new Error("Payment attempt not found");
      }

      const payment = await Payment.findById(attempt.paymentId).session(session);
      const order = await Order.findOne({
        _id: attempt.orderId,
        customerId: asObjectId(customerId),
        source: "customer_app",
      }).session(session);

      // Race-safe rule: a payment/order that already reached SUCCESS wins over
      // a simultaneous cancel request. The client must stay on Checkout and
      // reconcile the already-committed success rather than navigating away.
      if (payment?.status === "paid" || attempt.status === "SUCCESS") {
        result = { attempt, outcome: "SUCCESS_ALREADY_COMMITTED" };
        return;
      }

      if (!isBlockingPaymentAttempt(attempt.status)) {
        result = { attempt, outcome: "ALREADY_TERMINAL" };
        return;
      }

      appendPaymentAttemptTransitionInPlace(
        attempt,
        "CANCEL_REQUESTED",
        "Customer requested payment cancellation",
      );
      attempt.cancelRequestedAt = new Date();
      await attempt.save({ session });

      // At this point SUCCESS_ALREADY_COMMITTED has already returned above,
      // so any loaded payment is safe to transition to the cancelled/failed
      // state for this cancel request.
      if (payment) {
        payment.status = "failed";
        payment.upiStatus = "cancelled";
        payment.cashfreeLastCheckedAt = new Date();
        await payment.save({ session });
      }

      if (order) {
        await releaseReservations(session, order);
        order.paymentStatus = "failed";
        order.orderStatus = "cancelled";
        order.cancelledAt = new Date();
        order.cancellationReason = "Customer cancelled the UPI payment attempt";
        await order.save({ session });
      }

      result = { attempt, outcome: "CANCEL_REQUESTED" };
    });
    return result;
  } finally {
    await session.endSession();
  }
};


export const getCustomerPaymentAttemptStatus = async (
  attemptId: string,
  customerId: string,
) => {
  const attempt = await PaymentAttempt.findOne({
    attemptId,
    customerId: asObjectId(customerId),
  }).lean();
  if (!attempt) throw new Error("Payment attempt not found");

  return attempt;
};

export const ensurePaymentAttemptForPayment = async (
  payment: InstanceType<typeof Payment>,
  session?: mongoose.ClientSession,
) => {
  if (payment.method !== "upi" || !payment.customerId || !payment.idempotencyKey) {
    return null;
  }

  if (payment.paymentAttemptId) {
    const existingQuery = PaymentAttempt.findById(payment.paymentAttemptId);
    if (session) existingQuery.session(session);
    const existing = await existingQuery.exec();
    if (existing) {
      if (!existing.checkoutFingerprint) {
        existing.checkoutFingerprint = `legacy-${String(payment._id)}`;
        await existing.save({ session });
      }
      return existing;
    }
  }

  const existingQuery = PaymentAttempt.findOne({ paymentId: payment._id });
  if (session) existingQuery.session(session);
  const existing = await existingQuery.exec();
  if (existing) {
    if (!existing.checkoutFingerprint) {
      existing.checkoutFingerprint = `legacy-${String(payment._id)}`;
      await existing.save({ session });
    }
    if (!payment.paymentAttemptId || String(payment.paymentAttemptId) !== String(existing._id)) {
      payment.paymentAttemptId = existing._id;
      await payment.save({ session });
    }
    return existing;
  }

  const createdAt = payment.createdAt || new Date();
  const attempt = new PaymentAttempt({
    attemptId: newAttemptId(),
    customerId: payment.customerId,
    orderId: payment.orderId,
    paymentId: payment._id,
    idempotencyKey: payment.idempotencyKey,
    cashfreeIdempotencyKey: randomUUID(),
    checkoutFingerprint: `legacy-${String(payment._id)}`,
    flow: "upi",
    status:
      payment.status === "paid"
        ? "SUCCESS"
        : payment.status === "failed"
          ? "FAILED"
          : "PENDING",
    reconciliationDeadlineAt: new Date(createdAt.getTime() + PAYMENT_ATTEMPT_SOFT_DEADLINE_MS),
    cashfreeExpiryAt: new Date(createdAt.getTime() + CASHFREE_ORDER_EXPIRY_MS),
    finalExpiryAt: new Date(createdAt.getTime() + CASHFREE_ORDER_EXPIRY_MS + PAYMENT_ATTEMPT_FINAL_GRACE_MS),
    cashfreeOrderId: payment.cashfreeOrderId,
    cashfreePaymentSessionId: payment.cashfreePaymentSessionId,
    cashfreePaymentId: payment.cashfreePaymentId,
    cashfreeEnvironment: payment.cashfreeEnvironment,
    transitions: [],
  });
  await attempt.save({ session });
  payment.paymentAttemptId = attempt._id;
  await payment.save({ session });
  return attempt;
};

export const listReconciliationCandidates = async () => {
  const now = new Date();
  return PaymentAttempt.find({
    $or: [
      {
        status: { $in: [...BLOCKING_PAYMENT_ATTEMPT_STATUSES] },
        reconciliationDeadlineAt: { $lte: now },
      },
      {
        status: { $in: ["CANCEL_REQUESTED", "CANCELLED", "EXPIRED_SOFT"] },
        cashfreeOrderId: { $exists: true, $ne: "" },
        finalExpiryAt: { $gt: now },
      },
      {
        status: { $in: [...LATE_SUCCESS_RECONCILING_PAYMENT_ATTEMPT_STATUSES] },
        cashfreeOrderId: { $exists: true, $ne: "" },
        finalExpiryAt: { $gt: now },
      },
      {
        status: { $in: ["CREATED", "PROCESSING", "PENDING", "CANCEL_REQUESTED", "EXPIRED_SOFT"] },
        finalExpiryAt: { $lte: now },
      },
    ],
  }).lean();
};
