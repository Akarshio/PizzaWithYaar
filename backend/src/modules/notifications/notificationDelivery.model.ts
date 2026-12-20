import mongoose, { Schema } from "mongoose";

const notificationDeliverySchema = new Schema(
  {
    dedupeKey: { type: String, required: true, unique: true, index: true },
    sourceType: { type: String, enum: ["campaign", "automation", "review"], required: true, index: true },
    sourceId: { type: Schema.Types.ObjectId, required: true, index: true },
    outletId: { type: Schema.Types.ObjectId, ref: "Outlet", required: false, default: null, index: true },
    customerId: { type: Schema.Types.ObjectId, ref: "Customer", required: true, index: true },
    token: { type: String, required: true },
    notificationMessage: { type: Schema.Types.Mixed, required: true },
    status: { type: String, enum: ["pending", "sending", "sent", "accepted", "device_delivered", "failed"], default: "pending", index: true },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: Date.now, index: true },
    leaseUntil: { type: Date, default: null, index: true },
    messageId: { type: String, default: "" },
    lastError: { type: String, default: "" },
    sentAt: { type: Date, default: null },
  },
  { timestamps: true },
);
notificationDeliverySchema.index({ sourceType: 1, sourceId: 1, status: 1 });
notificationDeliverySchema.index({ status: 1, nextAttemptAt: 1 });
notificationDeliverySchema.index({ status: 1, leaseUntil: 1 });
export const NotificationDelivery = mongoose.models.NotificationDelivery ??
  mongoose.model("NotificationDelivery", notificationDeliverySchema);
