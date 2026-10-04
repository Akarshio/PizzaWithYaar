import mongoose, { Document, Schema } from "mongoose";

export interface IMenuCategory extends Document {
  outletId: mongoose.Types.ObjectId;
  name: string;
  active: boolean;
}

const menuCategorySchema = new Schema<IMenuCategory>(
  {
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
    active: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true },
);

menuCategorySchema.index(
  { outletId: 1, name: 1 },
  { unique: true, name: "outletId_name_unique" },
);

export const MenuCategory = mongoose.model<IMenuCategory>(
  "MenuCategory",
  menuCategorySchema,
);
