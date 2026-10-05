import mongoose, { Document, Schema } from "mongoose";

export const PAYMENT_ATTEMPT_STATUSES = [
  "CREATED",
  "PROCESSING",
  "PENDING",
  "CANCEL_REQUESTED",
  "CANCELLED",
  "EXPIRED_SOFT",
  "EXPIRED_FINAL",
  "SUCCESS",
  "FAILED",
] as const;

export type PaymentAttemptStatus = (typeof PAYMENT_ATTEMPT_STATUSES)[number];

export const BLOCKING_PAYMENT_ATTEMPT_STATUSES = [
  "CREATED",
  "PROCESSING",
  "PENDING",
] as const satisfies readonly PaymentAttemptStatus[];

export type PaymentAttemptBlockingStatus =
  (typeof BLOCKING_PAYMENT_ATTEMPT_STATUSES)[number];

export const RECONCILING_PAYMENT_ATTEMPT_STATUSES = [
  ...BLOCKING_PAYMENT_ATTEMPT_STATUSES,
  "CANCEL_REQUESTED",
  "CANCELLED",
  "EXPIRED_SOFT",
  "FAILED",
  "EXPIRED_FINAL",
] as const satisfies readonly PaymentAttemptStatus[];

/**
 * Terminal states are still provider-reconcilable for a short bounded window.
 * A late Cashfree SUCCESS must be detected as STALE_SUCCESS, never used to
 * resurrect the old order or payment.
 */
export const LATE_SUCCESS_RECONCILING_PAYMENT_ATTEMPT_STATUSES = [
  "FAILED",
  "CANCELLED",
  "EXPIRED_FINAL",
] as const satisfies readonly PaymentAttemptStatus[];

export const TERMINAL_PAYMENT_ATTEMPT_STATUSES = [
  "CANCELLED",
  "EXPIRED_FINAL",
  "SUCCESS",
  "FAILED",
] as const satisfies readonly PaymentAttemptStatus[];

export interface IPaymentAttemptTransition {
  from: PaymentAttemptStatus;
  to: PaymentAttemptStatus;
  at: Date;
  reason?: string;
}

export interface IPaymentAttempt extends Document {
  attemptId: string;
  customerId: mongoose.Types.ObjectId;
  orderId: mongoose.Types.ObjectId;
  paymentId: mongoose.Types.ObjectId;
  idempotencyKey: string;
  /** Stable Cashfree Create Order idempotency key (UUID). */
  cashfreeIdempotencyKey?: string;
  checkoutFingerprint: string;
  flow: "upi";
  status: PaymentAttemptStatus;

  reconciliationDeadlineAt: Date;
  cashfreeExpiryAt: Date;
  finalExpiryAt: Date;

  cashfreeOrderId?: string;
  cashfreePaymentSessionId?: string;
  cashfreePaymentId?: string;
  cashfreeEnvironment?: "sandbox" | "production";

  lastReconciledAt?: Date;
  lastCashfreeStatus?: string;
  cancelRequestedAt?: Date;
  cancelledAt?: Date;
  softExpiredAt?: Date;
  finalExpiredAt?: Date;
  terminalAt?: Date;

  staleSuccessObservedAt?: Date;
  staleSuccessCashfreePaymentId?: string;

  transitions?: IPaymentAttemptTransition[];

  createdAt: Date;
  updatedAt: Date;
}

const transitionSchema = new Schema<IPaymentAttemptTransition>(
  {
    from: { type: String, required: true },
    to: { type: String, required: true },
    at: { type: Date, required: true },
    reason: { type: String, trim: true },
  },
  { _id: false },
);

const paymentAttemptSchema = new Schema<IPaymentAttempt>(
  {
    attemptId: { type: String, required: true, unique: true, index: true, trim: true },
    customerId: { type: Schema.Types.ObjectId, ref: "Customer", required: true, index: true },
    orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true, unique: true, index: true },
    paymentId: { type: Schema.Types.ObjectId, ref: "Payment", required: true, unique: true, index: true },
    idempotencyKey: { type: String, required: true, unique: true, index: true, trim: true },
    cashfreeIdempotencyKey: { type: String, unique: true, sparse: true, index: true, trim: true },
    checkoutFingerprint: { type: String, required: true, index: true },
    flow: { type: String, enum: ["upi"], default: "upi", required: true },
    status: { type: String, enum: PAYMENT_ATTEMPT_STATUSES, required: true, default: "CREATED", index: true },

    reconciliationDeadlineAt: { type: Date, required: true, index: true },
    cashfreeExpiryAt: { type: Date, required: true, index: true },
    finalExpiryAt: { type: Date, required: true, index: true },

    cashfreeOrderId: { type: String, trim: true },
    cashfreePaymentSessionId: { type: String, trim: true },
    cashfreePaymentId: { type: String, trim: true },
    cashfreeEnvironment: { type: String, enum: ["sandbox", "production"] },

    lastReconciledAt: { type: Date },
    lastCashfreeStatus: { type: String, trim: true },
    cancelRequestedAt: { type: Date },
    cancelledAt: { type: Date },
    softExpiredAt: { type: Date },
    finalExpiredAt: { type: Date },
    terminalAt: { type: Date },
    staleSuccessObservedAt: { type: Date },
    staleSuccessCashfreePaymentId: { type: String, trim: true },
    transitions: { type: [transitionSchema], default: [] },
  },
  { timestamps: true },
);

paymentAttemptSchema.index(
  { customerId: 1 },
  {
    unique: true,
    name: "customer_one_blocking_payment_attempt",
    partialFilterExpression: {
      status: { $in: [...BLOCKING_PAYMENT_ATTEMPT_STATUSES] },
    },
  },
);

export const PaymentAttempt = mongoose.model<IPaymentAttempt>(
  "PaymentAttempt",
  paymentAttemptSchema,
);
