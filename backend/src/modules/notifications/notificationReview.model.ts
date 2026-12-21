import mongoose, { Schema } from "mongoose";

const notificationReviewSettingsSchema = new Schema(
  {
    outletId: { type: Schema.Types.ObjectId, ref: "Outlet", required: true, unique: true, index: true },
    enabled: { type: Boolean, default: false },
    title: { type: String, trim: true, maxlength: 80, default: "Enjoyed your Pizza With Yaar order?" },
    body: { type: String, trim: true, maxlength: 240, default: "Share your experience and help us serve you better." },
    delayMinutes: { type: Number, enum: [30, 45, 60], default: 45 },
    updatedBy: { type: Schema.Types.ObjectId, ref: "AdminUser", required: true },
  },
  { timestamps: true },
);
export const NotificationReviewSettings = mongoose.models.NotificationReviewSettings ??
  mongoose.model("NotificationReviewSettings", notificationReviewSettingsSchema);

const notificationReviewReminderSchema = new Schema(
  {
    orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true, unique: true, index: true },
    customerId: { type: Schema.Types.ObjectId, ref: "Customer", required: true, index: true },
    outletId: { type: Schema.Types.ObjectId, ref: "Outlet", required: true, index: true },
    scheduledAt: { type: Date, required: true, index: true },
    delayMinutes: { type: Number, enum: [30, 45, 60], default: 45 },
    status: { type: String, enum: ["pending", "processing", "sent", "no_device", "failed", "skipped"], default: "pending", index: true },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: null, index: true },
    lastError: { type: String, default: "" },
  },
  { timestamps: true },
);
notificationReviewReminderSchema.index({ status: 1, scheduledAt: 1, nextAttemptAt: 1 });
export const NotificationReviewReminder = mongoose.models.NotificationReviewReminder ??
  mongoose.model("NotificationReviewReminder", notificationReviewReminderSchema);
