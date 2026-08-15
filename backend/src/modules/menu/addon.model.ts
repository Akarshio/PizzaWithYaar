import mongoose, { Document, Schema } from "mongoose";

export interface IAddOn extends Document {
  name: string;
  prices: {
    regular?: number;
    medium?: number;
    big?: number;
  };
  active: boolean;
}

const addOnSchema = new Schema<IAddOn>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      unique: true,
    },

    prices: {
      regular: Number,
      medium: Number,
      big: Number,
    },

    active: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

export const AddOn = mongoose.model<IAddOn>("AddOn", addOnSchema);