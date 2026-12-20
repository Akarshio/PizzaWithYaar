import mongoose, { Schema } from "mongoose";

const notificationHistorySchema = new Schema(
  {
    sourceType: { type: String, enum: ["campaign", "automation", "review"], required: true, index: true },
    sourceId: { type: Schema.Types.ObjectId, required: true, index: true },
    outletId: { type: Schema.Types.ObjectId, ref: "Outlet", required: false, default: null, index: true },
    scope: { type: String, enum: ["specific_outlet", "all_outlets", "outlet_attributed"], default: "specific_outlet", index: true },
    title: { type: String, required: true },
    body: { type: String, required: true },
    category: { type: String, default: "" },
    localDate: { type: String, default: "" },
    status: { type: String, enum: ["sent", "partial", "no_recipients", "failed"], default: "sent" },
    recipientCount: { type: Number, default: 0 },
    deviceCount: { type: Number, default: 0 },
    deliveredCount: { type: Number, default: 0 }, // legacy alias; this is FCM acceptance, not device delivery
    acceptedByFcmCount: { type: Number, default: 0 },
    deviceDeliveredCount: { type: Number, default: 0 },
    queuedCount: { type: Number, default: 0 },
    submittedToFcmCount: { type: Number, default: 0 },
    failedCount: { type: Number, default: 0 },
    imageUrl: { type: String, default: "" },
    sentAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true },
);
notificationHistorySchema.index({ sourceType: 1, sourceId: 1, outletId: 1, localDate: 1 }, { unique: true, sparse: true });
export const NotificationHistory = mongoose.models.NotificationHistory ??
  mongoose.model("NotificationHistory", notificationHistorySchema);
