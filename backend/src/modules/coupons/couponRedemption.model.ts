import mongoose, {
  Document,
  Model,
  Schema,
} from "mongoose";

export interface ICouponRedemption extends Document {
  couponId: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  orderId: mongoose.Types.ObjectId;
  orderReference: string;
  code: string;
  discount: number;
  createdAt: Date;
  updatedAt: Date;
}

const couponRedemptionSchema = new Schema<ICouponRedemption>(
  {
    couponId: {
      type: Schema.Types.ObjectId,
      ref: "CustomerCoupon",
      required: true,
      index: true,
    },
    customerId: {
      type: Schema.Types.ObjectId,
      ref: "Customer",
      required: true,
      index: true,
    },
    orderId: {
      type: Schema.Types.ObjectId,
      ref: "Order",
      required: true,
      index: true,
    },
    orderReference: {
      type: String,
      required: true,
      trim: true,
    },
    code: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    discount: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  { timestamps: true },
);

couponRedemptionSchema.index(
  { couponId: 1, orderId: 1 },
  { unique: true },
);

export const CouponRedemption: Model<ICouponRedemption> =
  mongoose.model<ICouponRedemption>(
    "CouponRedemption",
    couponRedemptionSchema,
  );
