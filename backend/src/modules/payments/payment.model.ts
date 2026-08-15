import mongoose, { Document, Schema } from "mongoose";

export type PaymentMethod = "upi" | "cash";
export type PaymentStatus = "pending" | "paid" | "failed";

export interface IPayment extends Document {
  orderId: mongoose.Types.ObjectId;
  orderReference: string;

  amount: number;

  method: PaymentMethod;
  status: PaymentStatus;

  transactionId?: string;

  paidAt?: Date;
}

const paymentSchema = new Schema<IPayment>(
  {
    orderId: {
      type: Schema.Types.ObjectId,
      ref: "Order",
      required: true,
      index: true,
    },

    orderReference: {
      type: String,
      required: true,
      index: true,
    },

    amount: {
      type: Number,
      required: true,
      min: 0,
    },

    method: {
      type: String,
      enum: ["upi", "cash"],
      required: true,
    },

    status: {
      type: String,
      enum: ["pending", "paid", "failed"],
      default: "pending",
    },

    transactionId: {
      type: String,
      sparse: true,
    },

    paidAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

export const Payment = mongoose.model<IPayment>(
  "Payment",
  paymentSchema
);