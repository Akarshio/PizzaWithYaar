import mongoose, { Schema } from "mongoose";

export type CollectionPromotionUsageScope = "customer" | "day" | "campaign";

export interface CollectionPromotionUsageRecord extends mongoose.Document {
  promotionId: string;
  scope: CollectionPromotionUsageScope;
  scopeKey: string;
  count: number;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema<CollectionPromotionUsageRecord>(
  {
    promotionId: { type: String, required: true, index: true },
    scope: {
      type: String,
      enum: ["customer", "day", "campaign"],
      required: true,
    },
    scopeKey: { type: String, required: true },
    count: { type: Number, required: true, min: 0, default: 0 },
  },
  { timestamps: true },
);

schema.index({ promotionId: 1, scope: 1, scopeKey: 1 }, { unique: true });

export const CollectionPromotionUsageModel =
  mongoose.models.CollectionPromotionUsage ||
  mongoose.model<CollectionPromotionUsageRecord>(
    "CollectionPromotionUsage",
    schema,
  );

export default CollectionPromotionUsageModel;
