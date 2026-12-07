import mongoose, {
  Document,
  Schema,
} from "mongoose";


// ============================================================
// PAYMENT TYPES
// ============================================================

export type PaymentMethod =
  | "upi"
  | "cash";

export type PaymentStatus =
  | "pending"
  | "paid"
  | "failed";

export type CustomerUpiStatus =
  | "created"
  | "launched"
  | "success"
  | "failed"
  | "cancelled"
  | "unknown";


// ============================================================
// PAYMENT
// ============================================================

export interface IPayment
  extends Document {

  orderId:
    mongoose.Types.ObjectId;

  orderReference: string;

  outletId:
    mongoose.Types.ObjectId;

  amount: number;

  method:
    PaymentMethod;

  status:
    PaymentStatus;

  transactionId?: string;

  customerId?: mongoose.Types.ObjectId;

  idempotencyKey?: string;

  upiTransactionReference?: string;

  upiAppPackage?: string;

  upiAppVerified?: boolean;

  upiProviderTransactionId?: string;

  upiResponseCode?: string;

  upiResponseMessage?: string;

  upiStatus?: CustomerUpiStatus;

  upiLastCallbackAt?: Date;

  paidAt?: Date;

  cashfreeOrderId?: string;

  cashfreeEnvironment?: "sandbox" | "production";

  cashfreePaymentSessionId?: string;

  cashfreePaymentId?: string;

  cashfreeBankReference?: string;

  cashfreeStatus?: string;

  cashfreeLastCheckedAt?: Date;

  cashfreeLastWebhookAt?: Date;

  paymentAttemptId?: mongoose.Types.ObjectId;

  createdAt: Date;

  updatedAt: Date;
}


// ============================================================
// PAYMENT SCHEMA
// ============================================================

const paymentSchema =
  new Schema<IPayment>(
    {
      // --------------------------------------------------------
      // ORDER
      // --------------------------------------------------------

      orderId: {
        type:
          Schema.Types.ObjectId,

        ref: "Order",

        required: true,

        index: true,
      },

      // --------------------------------------------------------
      // ORDER REFERENCE
      // --------------------------------------------------------

      orderReference: {
        type: String,

        required: true,

        index: true,

        trim: true,
      },

      // --------------------------------------------------------
      // OUTLET
      // --------------------------------------------------------

      outletId: {
        type:
          Schema.Types.ObjectId,

        ref: "Outlet",

        required: true,

        index: true,
      },

      // --------------------------------------------------------
      // AMOUNT
      // --------------------------------------------------------

      amount: {
        type: Number,

        required: true,

        min: 0,
      },

      // --------------------------------------------------------
      // METHOD
      // --------------------------------------------------------

      method: {
        type: String,

        enum: [
          "upi",
          "cash",
        ],

        required: true,
      },

      // --------------------------------------------------------
      // STATUS
      // --------------------------------------------------------

      status: {
        type: String,

        enum: [
          "pending",
          "paid",
          "failed",
        ],

        default: "pending",
      },

      // --------------------------------------------------------
      // TRANSACTION ID
      // --------------------------------------------------------

      transactionId: {
        type: String,

        sparse: true,

        trim: true,
      },

      customerId: {
        type: Schema.Types.ObjectId,
        ref: "Customer",
        index: true,
      },

      idempotencyKey: {
        type: String,
        trim: true,
      },

      upiTransactionReference: {
        type: String,
        trim: true,
      },

      upiAppPackage: {
        type: String,
        trim: true,
      },

      upiAppVerified: {
        type: Boolean,
      },

      upiProviderTransactionId: {
        type: String,
        trim: true,
      },

      upiResponseCode: {
        type: String,
        trim: true,
      },

      upiResponseMessage: {
        type: String,
        trim: true,
      },

      upiStatus: {
        type: String,
        enum: [
          "created",
          "launched",
          "success",
          "failed",
          "cancelled",
          "unknown",
        ],
      },

      upiLastCallbackAt: {
        type: Date,
      },

      cashfreeOrderId: {
        type: String,
        trim: true,
      },

      cashfreeEnvironment: {
        type: String,
        enum: ["sandbox", "production"],
      },

      cashfreePaymentSessionId: {
        type: String,
        trim: true,
      },

      cashfreePaymentId: {
        type: String,
        trim: true,
      },

      cashfreeBankReference: {
        type: String,
        trim: true,
      },

      cashfreeStatus: {
        type: String,
        trim: true,
      },

      cashfreeLastCheckedAt: {
        type: Date,
      },

      cashfreeLastWebhookAt: {
        type: Date,
      },

      paymentAttemptId: {
        type: Schema.Types.ObjectId,
        ref: "PaymentAttempt",
        index: true,
      },

      // --------------------------------------------------------
      // PAID AT
      // --------------------------------------------------------

      paidAt: {
        type: Date,
      },
    },

    {
      timestamps: true,
    }
  );


// Read-only My Feed reporting indexes (paidAt-based financial sales).
paymentSchema.index(
  { status: 1, paidAt: -1 },
  { name: "my_feed_status_paid_at_idx" },
);
paymentSchema.index(
  { status: 1, outletId: 1, paidAt: -1 },
  { name: "my_feed_status_outlet_paid_at_idx" },
);

paymentSchema.index(
  { customerId: 1, idempotencyKey: 1 },
  {
    unique: true,
    name: "customer_payment_idempotency_unique",
    partialFilterExpression: {
      customerId: { $exists: true },
      idempotencyKey: { $exists: true },
    },
  },
);

paymentSchema.index(
  { upiTransactionReference: 1 },
  {
    unique: true,
    name: "upi_transaction_reference_unique",
    partialFilterExpression: {
      upiTransactionReference: { $exists: true },
    },
  },
);

paymentSchema.index(
  { cashfreeOrderId: 1 },
  {
    unique: true,
    name: "cashfree_order_id_unique",
    partialFilterExpression: {
      cashfreeOrderId: { $exists: true },
    },
  },
);

// ============================================================
// MODEL
// ============================================================

export const Payment =
  mongoose.model<IPayment>(
    "Payment",
    paymentSchema
  );