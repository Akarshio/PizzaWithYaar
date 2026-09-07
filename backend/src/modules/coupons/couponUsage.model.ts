import mongoose, {
  Document,
  Model,
  Schema,
} from "mongoose";

export interface ICouponUsage extends Document {
  couponId: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  usedCount: number;
  lastOrderId?: string;
  lastUsedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const couponUsageSchema = new Schema<ICouponUsage>(
  {
    couponId: {
      type: Schema.Types.ObjectId,
      ref: "CustomerCoupon",
      required: true,
    },
    customerId: {
      type: Schema.Types.ObjectId,
      ref: "Customer",
      required: true,
    },
    usedCount: {
      type: Number,
      min: 0,
      default: 0,
    },
    lastOrderId: {
      type: String,
      trim: true,
    },
    lastUsedAt: Date,
  },
  { timestamps: true },
);

couponUsageSchema.index(
  { couponId: 1, customerId: 1 },
  { unique: true },
);

export const CouponUsage: Model<ICouponUsage> =
  mongoose.model<ICouponUsage>(
    "CouponUsage",
    couponUsageSchema,
  );
