import mongoose, { Document, Model, Schema } from "mongoose";

/** Canonical successful-redemption counter shared by all coupon configurations in a campaign. */
export interface ICouponCampaignUsage extends Document {
  _id: mongoose.Types.ObjectId;
  usedCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const couponCampaignUsageSchema = new Schema<ICouponCampaignUsage>(
  {
    // _id is the campaignId referenced by the coupon configurations.
    usedCount: { type: Number, min: 0, required: true, default: 0 },
  },
  { timestamps: true, collection: "coupon_campaign_usages" },
);

export const CouponCampaignUsage: Model<ICouponCampaignUsage> =
  mongoose.models.CouponCampaignUsage ??
  mongoose.model<ICouponCampaignUsage>("CouponCampaignUsage", couponCampaignUsageSchema);

/** Aggregate per-customer usage for a campaign, independent of outlet configuration. */
export interface ICouponCampaignCustomerUsage extends Document {
  campaignId: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  usedCount: number;
  lastOrderId?: string;
  lastUsedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const couponCampaignCustomerUsageSchema = new Schema<ICouponCampaignCustomerUsage>(
  {
    campaignId: { type: Schema.Types.ObjectId, required: true, index: true },
    customerId: { type: Schema.Types.ObjectId, required: true, index: true },
    usedCount: { type: Number, min: 0, required: true, default: 0 },
    lastOrderId: { type: String, trim: true },
    lastUsedAt: Date,
  },
  { timestamps: true, collection: "coupon_campaign_customer_usages" },
);

couponCampaignCustomerUsageSchema.index(
  { campaignId: 1, customerId: 1 },
  { unique: true, name: "coupon_campaign_customer_unique" },
);

export const CouponCampaignCustomerUsage: Model<ICouponCampaignCustomerUsage> =
  mongoose.models.CouponCampaignCustomerUsage ??
  mongoose.model<ICouponCampaignCustomerUsage>(
    "CouponCampaignCustomerUsage",
    couponCampaignCustomerUsageSchema,
  );
