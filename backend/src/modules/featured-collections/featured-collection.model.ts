import mongoose, { Schema } from "mongoose";

export interface FeaturedCollectionRecord {
  id: string;
  outletId: mongoose.Types.ObjectId;
  name: string;
  description?: string;
  imageAssetKey?: string;
  displayOrder: number;
  showOnHome: boolean;
  active: boolean;
  productIds: mongoose.Types.ObjectId[];
  createdAt?: Date;
  updatedAt?: Date;
}

const featuredCollectionSchema = new Schema<FeaturedCollectionRecord>(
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
    name: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      trim: true,
    },
    imageAssetKey: {
      type: String,
      trim: true,
    },
    displayOrder: {
      type: Number,
      default: 0,
      index: true,
    },
    showOnHome: {
      type: Boolean,
      default: true,
      index: true,
    },
    active: {
      type: Boolean,
      default: true,
      index: true,
    },
    productIds: [
      {
        type: Schema.Types.ObjectId,
        ref: "MenuItem",
        required: true,
      },
    ],
  },
  { timestamps: true },
);

featuredCollectionSchema.index({
  outletId: 1,
  active: 1,
  showOnHome: 1,
  displayOrder: 1,
});

const FeaturedCollectionModel =
  mongoose.models.FeaturedCollection ||
  mongoose.model<FeaturedCollectionRecord>(
    "FeaturedCollection",
    featuredCollectionSchema,
  );

export default FeaturedCollectionModel;
