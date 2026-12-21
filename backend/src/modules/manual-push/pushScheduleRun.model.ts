import mongoose, { Document, Schema } from "mongoose";
import type { IPushAudienceConfig, PushOutletTarget } from "./pushSchedule.model.js";

export type PushExecutionStatus =
  | "pending"
  | "processing"
  | "retry"
  | "sent"
  | "partial"
  | "failed"
  | "uncertain"
  | "skipped";

export interface IPushScheduleRun extends Document {
  scheduleId: mongoose.Types.ObjectId;
  localDate: string;
  scheduledAt: Date;
  status: PushExecutionStatus;
  targetScope: PushOutletTarget;
  outletId?: mongoose.Types.ObjectId | null;
  audience: IPushAudienceConfig;
  title: string;
  message: string;
  imageUrl?: string | null;
  redirectUrl?: string | null;
  attemptCount: number;
  leaseId?: string | null;
  leaseExpiresAt?: Date | null;
  retryAt?: Date | null;
  targetedCustomers: number;
  targetedDevices: number;
  uniqueTokens: number;
  sent: number;
  failed: number;
  deactivated: number;
  uncertain: number;
  error?: string | null;
  startedAt?: Date | null;
  completedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const audienceSchema = new Schema<IPushAudienceConfig>(
  {
    type: { type: String, required: true },
    days: { type: Number },
    minimumSpend: { type: Number },
  },
  { _id: false },
);

const schema = new Schema<IPushScheduleRun>(
  {
    scheduleId: { type: Schema.Types.ObjectId, ref: "PushDailySchedule", required: true },
    localDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    scheduledAt: { type: Date, required: true },
    status: {
      type: String,
      enum: ["pending", "processing", "retry", "sent", "partial", "failed", "uncertain", "skipped"],
      default: "pending",
      index: true,
    },
    targetScope: { type: String, enum: ["specific_outlet", "all_outlets"], required: true },
    outletId: { type: Schema.Types.ObjectId, ref: "Outlet", default: null },
    audience: { type: audienceSchema, required: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    imageUrl: { type: String, default: null },
    redirectUrl: { type: String, default: null },
    attemptCount: { type: Number, default: 0 },
    leaseId: { type: String, default: null },
    leaseExpiresAt: { type: Date, default: null },
    retryAt: { type: Date, default: null },
    targetedCustomers: { type: Number, default: 0 },
    targetedDevices: { type: Number, default: 0 },
    uniqueTokens: { type: Number, default: 0 },
    sent: { type: Number, default: 0 },
    failed: { type: Number, default: 0 },
    deactivated: { type: Number, default: 0 },
    uncertain: { type: Number, default: 0 },
    error: { type: String, default: null },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

schema.index(
  { scheduleId: 1, localDate: 1 },
  { unique: true, name: "push_schedule_run_daily_unique_idx" },
);
schema.index(
  { status: 1, scheduledAt: 1, retryAt: 1, leaseExpiresAt: 1 },
  { name: "push_schedule_run_due_idx" },
);

export const PushScheduleRun =
  mongoose.models.PushScheduleRun ??
  mongoose.model<IPushScheduleRun>("PushScheduleRun", schema);
