import mongoose, { Document, Schema } from "mongoose";

export type PushAudienceType =
  | "all_outlet_customers"
  | "first_time_buyers"
  | "repeat_customers"
  | "frequent_customers"
  | "high_value_customers"
  | "recent_customers"
  | "lapsed_customers";

export interface IPushAudienceConfig {
  type: PushAudienceType;
  days?: number;
  minimumSpend?: number;
}

export type PushOutletTarget = "specific_outlet" | "all_outlets";

export interface IPushDailySchedule extends Document {
  name: string;
  targetScope: PushOutletTarget;
  outletId?: mongoose.Types.ObjectId | null;
  audience: IPushAudienceConfig;
  sendTime: string;
  timezone: "Asia/Kolkata";
  nextRunAt: Date;
  title: string;
  message: string;
  imageUrl?: string | null;
  imageAssetKey?: string | null;
  redirectUrl?: string | null;
  enabled: boolean;
  createdBy: mongoose.Types.ObjectId;
  updatedBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const audienceSchema = new Schema<IPushAudienceConfig>(
  {
    type: {
      type: String,
      enum: [
        "all_outlet_customers",
        "first_time_buyers",
        "repeat_customers",
        "frequent_customers",
        "high_value_customers",
        "recent_customers",
        "lapsed_customers",
      ],
      required: true,
    },
    days: { type: Number, min: 1, max: 365 },
    minimumSpend: { type: Number, min: 0, max: 10000000 },
  },
  { _id: false },
);

const pushDailyScheduleSchema = new Schema<IPushDailySchedule>(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    targetScope: {
      type: String,
      enum: ["specific_outlet", "all_outlets"],
      required: true,
    },
    outletId: {
      type: Schema.Types.ObjectId,
      ref: "Outlet",
      default: null,
      index: true,
    },
    audience: { type: audienceSchema, required: true },
    sendTime: {
      type: String,
      required: true,
      match: /^(?:[01]\d|2[0-3]):[0-5]\d$/,
    },
    timezone: { type: String, enum: ["Asia/Kolkata"], default: "Asia/Kolkata" },
    nextRunAt: { type: Date, required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 80 },
    message: { type: String, required: true, trim: true, maxlength: 240 },
    imageUrl: { type: String, default: null, trim: true },
    imageAssetKey: { type: String, default: null, trim: true },
    redirectUrl: { type: String, default: null, trim: true, maxlength: 2048 },
    enabled: { type: Boolean, default: true, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "AdminUser", required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: "AdminUser", required: true },
  },
  { timestamps: true },
);

pushDailyScheduleSchema.index(
  { enabled: 1, nextRunAt: 1 },
  { name: "push_daily_schedule_due_idx" },
);
pushDailyScheduleSchema.index(
  { targetScope: 1, outletId: 1, createdAt: -1 },
  { name: "push_daily_schedule_outlet_idx" },
);

export const PushDailySchedule =
  mongoose.models.PushDailySchedule ??
  mongoose.model<IPushDailySchedule>("PushDailySchedule", pushDailyScheduleSchema);
