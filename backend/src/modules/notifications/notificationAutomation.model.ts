import mongoose, { Schema } from "mongoose";

const audienceSchema = new Schema(
  {
    type: { type: String, required: true, enum: ["existing_customers", "first_time_buyers", "repeat_customers", "frequent_customers", "high_value_customers", "lapsed_customers"] },
    signupDays: Number,
    minOrders: Number,
    lifetimeSpend: Number,
    lapsedDays: Number,
    platform: String,
    city: String,
    state: String,
    pincode: String,
    couponUsed: String,
    productOrCategory: String,
    fulfillmentType: String,
  },
  { _id: false },
);

const notificationAutomationSchema = new Schema(
  {
    outletId: { type: Schema.Types.ObjectId, ref: "Outlet", required: true, index: true },
    type: { type: String, enum: ["shop_opening", "dinner"], required: true },
    enabled: { type: Boolean, default: false, index: true },
    scheduleTime: { type: String, required: true, match: /^(?:[01]\d|2[0-3]):[0-5]\d$/ },
    title: { type: String, required: true, trim: true, maxlength: 80 },
    body: { type: String, required: true, trim: true, maxlength: 240 },
    audience: { type: audienceSchema, required: true },
    imageUrl: { type: String, trim: true, default: "" },
    imageAssetKey: { type: String, trim: true, default: "" },
    nextRunAt: { type: Date, default: null, index: true },
    lastRunLocalDate: { type: String, default: "" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "AdminUser", required: true },
  },
  { timestamps: true },
);

notificationAutomationSchema.index({ outletId: 1, type: 1 }, { unique: true });
notificationAutomationSchema.index({ enabled: 1, nextRunAt: 1 });

export const NotificationAutomation = mongoose.models.NotificationAutomation ??
  mongoose.model("NotificationAutomation", notificationAutomationSchema);

const notificationAutomationRunSchema = new Schema(
  {
    automationId: { type: Schema.Types.ObjectId, ref: "NotificationAutomation", required: true },
    outletId: { type: Schema.Types.ObjectId, ref: "Outlet", required: true },
    localDate: { type: String, required: true },
    status: { type: String, enum: ["processing", "sent", "retry", "failed", "skipped"], default: "processing", index: true },
    recipientCount: { type: Number, default: 0 },
    deviceCount: { type: Number, default: 0 },
    deliveredCount: { type: Number, default: 0 },
    failedCount: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: null },
    lastError: { type: String, default: "" },
  },
  { timestamps: true },
);
notificationAutomationRunSchema.index({ automationId: 1, outletId: 1, localDate: 1 }, { unique: true });

export const NotificationAutomationRun = mongoose.models.NotificationAutomationRun ??
  mongoose.model("NotificationAutomationRun", notificationAutomationRunSchema);
