import mongoose, { Document, Model, Schema } from "mongoose";

export type CustomerCouponType = "new_user" | "normal";
export type CustomerCouponDiscountType = "flat" | "percentage";
export type CustomerCouponScope = "specific_outlet" | "all_outlets";

export interface ICustomerCoupon extends Document {
  code: string;
  name: string;
  type: CustomerCouponType;
  outletId?: mongoose.Types.ObjectId | null;
  /** Missing on legacy records; inferred from outletId without rewriting history. */
  scope?: CustomerCouponScope;
  /** Shared campaign identity. Existing records are backfilled to their own _id before rollout. */
  campaignId?: mongoose.Types.ObjectId;
  selectedProducts: mongoose.Types.ObjectId[];
  /** Stable menu identity keys used only by explicitly configured all-outlet coupons. */
  selectedProductKeys: string[];
  excludedProductKeys: string[];
  selectedCategories: string[];
  excludedItems: {
    products: mongoose.Types.ObjectId[];
    categories: string[];
  };
  discountType: CustomerCouponDiscountType;
  discountValue: number;
  minOrderValue: number;
  maxDiscount?: number | null;
  startAt: Date;
  endAt: Date;
  active: boolean;
  showInCouponList: boolean;
  pushNotificationEnabled: boolean;
  pushNotificationTitle?: string | null;
  pushNotificationBody?: string | null;
  totalUsageLimit?: number | null;
  usedCount: number;
  perCustomerLimit: number;
  restoresOnCancellation: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const customerCouponSchema = new Schema<ICustomerCoupon>(
  {
    code: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    type: { type: String, enum: ["new_user", "normal"], required: true, index: true },
    outletId: { type: Schema.Types.ObjectId, ref: "Outlet", default: null, index: true },
    scope: { type: String, enum: ["specific_outlet", "all_outlets"] },
    campaignId: { type: Schema.Types.ObjectId, index: true },
    selectedProducts: [{ type: Schema.Types.ObjectId, ref: "MenuItem" }],
    selectedProductKeys: { type: [String], default: [] },
    excludedProductKeys: { type: [String], default: [] },
    selectedCategories: { type: [String], default: [] },
    excludedItems: {
      products: [{ type: Schema.Types.ObjectId, ref: "MenuItem" }],
      categories: { type: [String], default: [] },
    },
    discountType: { type: String, enum: ["flat", "percentage"], required: true },
    discountValue: { type: Number, required: true, min: 0 },
    minOrderValue: { type: Number, required: true, min: 0 },
    maxDiscount: { type: Number, min: 0, default: null },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    active: { type: Boolean, default: true, index: true },
    showInCouponList: { type: Boolean, default: true, index: true },
    pushNotificationEnabled: { type: Boolean, default: false, index: true },
    pushNotificationTitle: { type: String, default: null, trim: true, maxlength: 80 },
    pushNotificationBody: { type: String, default: null, trim: true, maxlength: 240 },
    totalUsageLimit: { type: Number, min: 1, default: null },
    usedCount: { type: Number, min: 0, default: 0 },
    perCustomerLimit: { type: Number, min: 1, default: 1 },
    restoresOnCancellation: { type: Boolean, default: false },
  },
  { timestamps: true, collection: "customer_coupons" },
);

customerCouponSchema.index({ active: 1, showInCouponList: 1, startAt: 1, endAt: 1, outletId: 1 });
// Global coupons use outletId=null; outlet configurations use their own outlet ID.
// The migration removes the old unique code-only index after reconciling legacy data.
customerCouponSchema.index(
  { code: 1, outletId: 1 },
  { unique: true, name: "customer_coupon_code_outlet_unique" },
);
customerCouponSchema.index({ pushNotificationEnabled: 1 });

export const CustomerCoupon: Model<ICustomerCoupon> =
  mongoose.models.CustomerCoupon ??
  mongoose.model<ICustomerCoupon>("CustomerCoupon", customerCouponSchema);
