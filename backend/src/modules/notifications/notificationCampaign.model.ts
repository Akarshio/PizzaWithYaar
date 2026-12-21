import mongoose, { Schema } from "mongoose";

export type NotificationCampaignStatus =
  | "draft"
  | "scheduled"
  | "processing"
  | "sent"
  | "partial"
  | "no_recipients"
  | "cancelled"
  | "failed";

const audienceSchema = new Schema(
  {
    type: { type: String, required: true, enum: ["existing_customers", "first_time_buyers", "repeat_customers", "frequent_customers", "high_value_customers", "lapsed_customers"] },
    signupDays: { type: Number, enum: [7, 15, 30] },
    minOrders: { type: Number, min: 2, max: 10000 },
    lifetimeSpend: { type: Number, min: 0 },
    lapsedDays: { type: Number, enum: [30, 60, 90] },
    platform: { type: String, enum: ["android", "ios"] },
    city: { type: String, trim: true },
    state: { type: String, trim: true },
    pincode: { type: String, trim: true, match: /^\d{6}$/ },
    couponUsed: { type: String, trim: true },
    productOrCategory: { type: String, trim: true },
    fulfillmentType: { type: String, enum: ["delivery", "takeaway"] },
  },
  { _id: false, strict: "throw" },
);

const notificationCampaignSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 80 },
    body: { type: String, required: true, trim: true, maxlength: 240 },
    category: {
      type: String,
      required: true,
      enum: ["offers_deals_flash_sales", "coupon_announcement", "menu_launch", "store_alert", "app_update", "other"],
      index: true,
    },
    outletIds: [{ type: Schema.Types.ObjectId, ref: "Outlet", required: true }],
    allOutlets: { type: Boolean, default: false, index: true },
    audience: { type: audienceSchema, required: true },
    couponCode: { type: String, trim: true, maxlength: 40, default: "" },
    discountInfo: { type: String, trim: true, maxlength: 120, default: "" },
    ctaLabel: { type: String, trim: true, maxlength: 40, default: "" },
    ctaUrl: { type: String, trim: true, maxlength: 500, default: "" },
    appDestination: { type: String, enum: ["", "home", "menu", "cart", "orders", "profile"], default: "" },
    imageUrl: { type: String, trim: true, default: "" },
    imageAssetKey: { type: String, trim: true, default: "" },
    status: {
      type: String,
      enum: ["draft", "scheduled", "processing", "sent", "partial", "no_recipients", "cancelled", "failed"],
      default: "draft",
      index: true,
    },
    scheduledAt: { type: Date, default: null, index: true },
    nextAttemptAt: { type: Date, default: null, index: true },
    sentAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: "AdminUser", required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: "AdminUser", required: true },
    recipientCount: { type: Number, default: 0 },
    deviceCount: { type: Number, default: 0 },
    deliveredCount: { type: Number, default: 0 }, // legacy alias for acceptedByFcmCount
    acceptedByFcmCount: { type: Number, default: 0 },
    deviceDeliveredCount: { type: Number, default: 0 },
    queuedCount: { type: Number, default: 0 },
    submittedToFcmCount: { type: Number, default: 0 },
    failedCount: { type: Number, default: 0 },
    lastError: { type: String, default: "" },
  },
  { timestamps: true },
);

notificationCampaignSchema.index({ outletIds: 1, status: 1, scheduledAt: 1 });

export const NotificationCampaign = mongoose.models.NotificationCampaign ??
  mongoose.model("NotificationCampaign", notificationCampaignSchema);
