import mongoose, { Schema } from "mongoose";

export interface FeaturedCollectionSettingsRecord {
  key: string;
  enabled: boolean;
  title: string;
  subtitle: string;
  homeLimit: number;
  updatedAt?: Date;
}

const schema = new Schema<FeaturedCollectionSettingsRecord>(
  {
    key: {
      type: String,
      default: "default",
      unique: true,
      index: true,
    },
    enabled: {
      type: Boolean,
      default: true,
    },
    title: {
      type: String,
      default: "Featured this week",
      trim: true,
    },
    subtitle: {
      type: String,
      default: "Curated offers picked for you",
      trim: true,
    },
    homeLimit: {
      type: Number,
      default: 4,
      min: 1,
      max: 20,
    },
  },
  { timestamps: true },
);

const FeaturedCollectionSettingsModel =
  mongoose.models.FeaturedCollectionSettings ||
  mongoose.model<FeaturedCollectionSettingsRecord>(
    "FeaturedCollectionSettings",
    schema,
  );

export default FeaturedCollectionSettingsModel;
