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

  paidAt?: Date;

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


// ============================================================
// MODEL
// ============================================================

export const Payment =
  mongoose.model<IPayment>(
    "Payment",
    paymentSchema
  );