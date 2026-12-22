import mongoose, { Document, Schema } from "mongoose";

export type AlertOutboxEvent = "INITIAL" | "REMINDER_OUTLET" | "REMINDER_OWNER" | "ACCEPTED" | "CANCELLED";
export type AlertOutboxStatus = "PENDING" | "LEASED" | "SENT" | "PARTIAL" | "SKIPPED" | "FAILED";

export interface IAlertDeviceResult {
  deviceId: mongoose.Types.ObjectId;
  tokenHash: string;
  status: "ACCEPTED_BY_FCM" | "INVALID" | "RETRYABLE_FAILURE";
  attempts: number;
  messageId?: string;
  lastError?: string;
  updatedAt: Date;
}

export interface IAlertOutbox extends Document {
  _id: mongoose.Types.ObjectId;
  orderId: mongoose.Types.ObjectId;
  outletId: mongoose.Types.ObjectId;
  event: AlertOutboxEvent;
  version: number;
  dueAt: Date;
  status: AlertOutboxStatus;
  leaseId?: string | null;
  leaseUntil?: Date | null;
  attempts: number;
  taskGeneration: number;
  taskName?: string | null;
  taskEnqueuedAt?: Date | null;
  sentAt?: Date | null;
  nextAttemptAt?: Date | null;
  lastError?: string | null;
  deviceResults: IAlertDeviceResult[];
  targetDeviceIds?: mongoose.Types.ObjectId[];
  resolvedExpireAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const alertDeviceResultSchema = new Schema<IAlertDeviceResult>({
  deviceId: { type: Schema.Types.ObjectId, ref: "RestaurantDevice", required: true },
  tokenHash: { type: String, required: true },
  status: { type: String, enum: ["ACCEPTED_BY_FCM", "INVALID", "RETRYABLE_FAILURE"], required: true },
  attempts: { type: Number, default: 0 },
  messageId: { type: String },
  lastError: { type: String },
  updatedAt: { type: Date, default: Date.now },
}, { _id: false });

const alertOutboxSchema = new Schema<IAlertOutbox>({
  orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true },
  outletId: { type: Schema.Types.ObjectId, ref: "Outlet", required: true },
  event: { type: String, enum: ["INITIAL", "REMINDER_OUTLET", "REMINDER_OWNER", "ACCEPTED", "CANCELLED"], required: true },
  version: { type: Number, required: true },
  dueAt: { type: Date, required: true, index: true },
  status: { type: String, enum: ["PENDING", "LEASED", "SENT", "PARTIAL", "SKIPPED", "FAILED"], default: "PENDING", index: true },
  leaseId: { type: String, default: null },
  leaseUntil: { type: Date, default: null },
  attempts: { type: Number, default: 0 },
  taskGeneration: { type: Number, default: 1 },
  taskName: { type: String, default: null },
  taskEnqueuedAt: { type: Date, default: null },
  sentAt: { type: Date, default: null },
  nextAttemptAt: { type: Date, default: null },
  lastError: { type: String, default: null },
  deviceResults: { type: [alertDeviceResultSchema], default: [] },
  // Snapshot of backup recipients persisted before FCM dispatch. Terminal
  // events use it to stop owner devices even while the backup send is in flight.
  targetDeviceIds: [{ type: Schema.Types.ObjectId, ref: "RestaurantDevice" }],
  // Only genuinely resolved rows receive this retention timestamp. In
  // particular, REMINDER_OWNER keeps no TTL while its Order is unaccepted,
  // including after SENT/PARTIAL FCM acceptance.
  resolvedExpireAt: { type: Date, default: null },
}, { timestamps: true });

alertOutboxSchema.index({ orderId: 1, event: 1 }, { unique: true, name: "alert_outbox_order_event_unique" });
alertOutboxSchema.index({ status: 1, dueAt: 1 }, { name: "alert_outbox_due_idx" });
alertOutboxSchema.index({ event: 1, dueAt: 1, _id: 1 }, { name: "alert_outbox_owner_reconciliation_idx" });
alertOutboxSchema.index({ status: 1, leaseUntil: 1 }, { name: "alert_outbox_lease_idx" });
alertOutboxSchema.index({ resolvedExpireAt: 1 }, { expireAfterSeconds: 0, name: "alert_outbox_resolved_ttl_idx" });

export const AlertOutbox = mongoose.model<IAlertOutbox>("AlertOutbox", alertOutboxSchema);
