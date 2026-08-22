import mongoose, { Document, Schema } from "mongoose";

export type DiscountType = "flat" | "percentage";

export interface IOffer extends Document {
  outletId: mongoose.Types.ObjectId;
  name: string;
  discountType: DiscountType;
  discountValue: number;
  minOrderValue: number;
  maxDiscount?: number;
  startAt: Date;
  endAt: Date;
  active: boolean;
}

const offerSchema = new Schema<IOffer>(
  {
    outletId: {
      type: Schema.Types.ObjectId,
      ref: "Outlet",
      required: true,
      index: true,
    },

    name: {
      type: String,
      required: true,
      trim: true,
    },

    discountType: {
      type: String,
      enum: ["flat", "percentage"],
      required: true,
    },

    discountValue: {
      type: Number,
      required: true,
      min: 0,
    },

    minOrderValue: {
      type: Number,
      required: true,
      min: 0,
    },

    maxDiscount: {
      type: Number,
      min: 0,
    },

    startAt: {
      type: Date,
      required: true,
    },

    endAt: {
      type: Date,
      required: true,
    },

    active: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

offerSchema.index({ outletId: 1, active: 1, startAt: 1, endAt: 1 });

export const Offer = mongoose.model<IOffer>("Offer", offerSchema);
