import mongoose, {
  Document,
  Model,
  Schema,
} from "mongoose";

export type CouponType = "new_user" | "normal";
export type CouponDiscountType = "flat" | "percentage";

export interface ICoupon extends Document {
  code: string;
  name: string;
  type: CouponType;
  outletId?: mongoose.Types.ObjectId | null;
  applicableOfferIds: mongoose.Types.ObjectId[];
  discountType: CouponDiscountType;
  discountValue: number;
  minOrderValue: number;
  maxDiscount?: number | null;
  startAt: Date;
  endAt: Date;
  active: boolean;
  totalUsageLimit?: number | null;
  usedCount: number;
  perCustomerLimit: number;
  stackableWithOffer: boolean;
  restoresOnCancellation: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const couponSchema = new Schema<ICoupon>(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
      uppercase: true,
      maxlength: 40,
    },

    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },

    type: {
      type: String,
      enum: ["new_user", "normal"],
      required: true,
      index: true,
    },

    outletId: {
      type: Schema.Types.ObjectId,
      ref: "Outlet",
      default: null,
      index: true,
    },

    applicableOfferIds: [
      {
        type: Schema.Types.ObjectId,
        ref: "Offer",
      },
    ],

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
      default: null,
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
      index: true,
    },

    totalUsageLimit: {
      type: Number,
      min: 1,
      default: null,
    },

    usedCount: {
      type: Number,
      min: 0,
      default: 0,
    },

    perCustomerLimit: {
      type: Number,
      min: 1,
      default: 1,
    },

    stackableWithOffer: {
      type: Boolean,
      default: false,
    },

    restoresOnCancellation: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true },
);

couponSchema.index({
  active: 1,
  startAt: 1,
  endAt: 1,
  outletId: 1,
});

export const Coupon: Model<ICoupon> = mongoose.model<ICoupon>(
  "Coupon",
  couponSchema,
);

