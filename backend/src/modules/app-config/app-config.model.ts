import mongoose, { Schema } from "mongoose";

const festivalCampaignSchema = new Schema(
  {
    id: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    enabled: { type: Boolean, default: false },
    assetBase: { type: String, required: true, trim: true },
    assetKey: { type: String, trim: true },
    imageUrl: { type: String, trim: true },
    title: { type: String, trim: true },
    subtitle: { type: String, trim: true },
    ctaText: { type: String, trim: true },
    startsAt: { type: String },
    endsAt: { type: String },
    priority: { type: Number, default: 0 },
  },
  { _id: false },
);

const appConfigSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, index: true },
    version: { type: Number, default: 1 },
    festivalCampaigns: { type: [festivalCampaignSchema], default: [] },
  },
  { timestamps: true },
);

const AppConfigModel = mongoose.models.AppConfig || mongoose.model("AppConfig", appConfigSchema);

export default AppConfigModel;
