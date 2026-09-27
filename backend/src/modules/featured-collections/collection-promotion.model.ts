import mongoose, { Schema } from "mongoose";
import {
  COLLECTION_PROMOTION_TYPES,
  type CollectionPromotionConfig,
  type CollectionPromotionType,
} from "./featured-collection.types.js";

export interface CollectionPromotionRecord {
  id: string;
  outletId: mongoose.Types.ObjectId;
  collectionId: string;
  name: string;
  type: CollectionPromotionType;
  enabled: boolean;
  startsAt?: string;
  endsAt?: string;
  config: CollectionPromotionConfig;
  createdAt?: Date;
  updatedAt?: Date;
}

const collectionPromotionSchema = new Schema<CollectionPromotionRecord>(
  {
    id: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
    },
    outletId: {
      type: Schema.Types.ObjectId,
      ref: "Outlet",
      required: true,
      index: true,
    },
    collectionId: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    type: {
      type: String,
      enum: COLLECTION_PROMOTION_TYPES,
      required: true,
    },
    enabled: {
      type: Boolean,
      default: true,
    },
    startsAt: {
      type: String,
    },
    endsAt: {
      type: String,
    },
    config: {
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  { timestamps: true },
);

collectionPromotionSchema.index({
  outletId: 1,
  collectionId: 1,
  enabled: 1,
});

const CollectionPromotionModel =
  mongoose.models.CollectionPromotion ||
  mongoose.model<CollectionPromotionRecord>(
    "CollectionPromotion",
    collectionPromotionSchema,
  );

export default CollectionPromotionModel;
