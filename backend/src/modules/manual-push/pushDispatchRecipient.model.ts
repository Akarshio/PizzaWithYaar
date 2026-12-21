import mongoose, { Document, Schema } from "mongoose";

export type PushDispatchType = "review" | "schedule";
export type PushRecipientStatus =
  | "pending"
  | "claimed"
  | "sending"
  | "sent"
  | "failed"
  | "deactivated"
  | "uncertain";

export interface IPushDispatchRecipient extends Document {
  dispatchType: PushDispatchType;
  dispatchId: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  deviceId: mongoose.Types.ObjectId;
  status: PushRecipientStatus;
  attemptCount: number;
  claimId?: string | null;
  leaseExpiresAt?: Date | null;
  nextAttemptAt?: Date | null;
  lastError?: string | null;
  sentAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema<IPushDispatchRecipient>(
  {
    dispatchType: { type: String, enum: ["review", "schedule"], required: true },
    dispatchId: { type: Schema.Types.ObjectId, required: true },
    customerId: { type: Schema.Types.ObjectId, ref: "Customer", required: true },
    deviceId: { type: Schema.Types.ObjectId, ref: "CustomerDevice", required: true },
    status: {
      type: String,
      enum: ["pending", "claimed", "sending", "sent", "failed", "deactivated", "uncertain"],
      default: "pending",
      index: true,
    },
    attemptCount: { type: Number, default: 0 },
    claimId: { type: String, default: null },
    leaseExpiresAt: { type: Date, default: null },
    nextAttemptAt: { type: Date, default: Date.now },
    lastError: { type: String, default: null },
    sentAt: { type: Date, default: null },
  },
  { timestamps: true },
);

schema.index(
  { dispatchType: 1, dispatchId: 1, deviceId: 1 },
  { unique: true, name: "push_dispatch_recipient_unique_idx" },
);
schema.index(
  { dispatchType: 1, dispatchId: 1, status: 1, nextAttemptAt: 1 },
  { name: "push_dispatch_recipient_due_idx" },
);
schema.index({ status: 1, leaseExpiresAt: 1 }, { name: "push_dispatch_recipient_lease_idx" });

export const PushDispatchRecipient =
  mongoose.models.PushDispatchRecipient ??
  mongoose.model<IPushDispatchRecipient>("PushDispatchRecipient", schema);
