import mongoose, { Document, Model, Schema } from "mongoose";

/**
 * Transaction write-lock keyed by normalized coupon code. The default _id
 * index is the uniqueness constraint; revision writes serialize scope checks
 * performed by every coupon create/code-change path.
 */
export interface ICouponCodeScopeLock extends Document<string> {
  _id: string;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
}

const couponCodeScopeLockSchema = new Schema<ICouponCodeScopeLock>(
  {
    _id: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    revision: { type: Number, required: true, default: 0, min: 0 },
  },
  { timestamps: true, collection: "coupon_code_scope_locks", versionKey: false },
);

export const CouponCodeScopeLock: Model<ICouponCodeScopeLock> =
  mongoose.models.CouponCodeScopeLock ??
  mongoose.model<ICouponCodeScopeLock>("CouponCodeScopeLock", couponCodeScopeLockSchema);
