import mongoose, { Document, Schema } from "mongoose";

export type ReviewJobStatus =
  | "pending"
  | "processing"
  | "retry"
  | "sent"
  | "partial"
  | "failed"
  | "uncertain"
  | "skipped";

export interface IReviewNotificationJob extends Document {
  orderObjectId: mongoose.Types.ObjectId;
  orderId: string;
  customerId: mongoose.Types.ObjectId;
  outletId: mongoose.Types.ObjectId;
  deliveredAt: Date;
  dueAt: Date;
  status: ReviewJobStatus;
  attemptCount: number;
  leaseId?: string | null;
  leaseExpiresAt?: Date | null;
  retryAt?: Date | null;
  targetedDevices: number;
  sent: number;
  failed: number;
  deactivated: number;
  uncertain: number;
  sentAt?: Date | null;
  error?: string | null;
  startedAt?: Date | null;
  completedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema<IReviewNotificationJob>(
  {
    orderObjectId: { type: Schema.Types.ObjectId, ref: "Order", required: true },
    orderId: { type: String, required: true, trim: true },
    customerId: { type: Schema.Types.ObjectId, ref: "Customer", required: true },
    outletId: { type: Schema.Types.ObjectId, ref: "Outlet", required: true },
    deliveredAt: { type: Date, required: true },
    dueAt: { type: Date, required: true, index: true },
    status: {
      type: String,
      enum: ["pending", "processing", "retry", "sent", "partial", "failed", "uncertain", "skipped"],
      default: "pending",
      index: true,
    },
    attemptCount: { type: Number, default: 0 },
    leaseId: { type: String, default: null },
    leaseExpiresAt: { type: Date, default: null },
    retryAt: { type: Date, default: null },
    targetedDevices: { type: Number, default: 0 },
    sent: { type: Number, default: 0 },
    failed: { type: Number, default: 0 },
    deactivated: { type: Number, default: 0 },
    uncertain: { type: Number, default: 0 },
    sentAt: { type: Date, default: null },
    error: { type: String, default: null },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

schema.index(
  { orderObjectId: 1 },
  { unique: true, name: "review_notification_order_unique_idx" },
);
schema.index(
  { status: 1, dueAt: 1, retryAt: 1, leaseExpiresAt: 1 },
  { name: "review_notification_due_idx" },
);
schema.index({ customerId: 1, createdAt: -1 }, { name: "review_notification_customer_idx" });

export const ReviewNotificationJob =
  mongoose.models.ReviewNotificationJob ??
  mongoose.model<IReviewNotificationJob>("ReviewNotificationJob", schema);
