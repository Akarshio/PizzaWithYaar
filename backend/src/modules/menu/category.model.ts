import mongoose, { Document, Schema } from "mongoose";

export interface IMenuCategory extends Document {
  outletId: mongoose.Types.ObjectId;
  name: string;
  active: boolean;
  /** Optional customer-facing thumbnail URL managed directly in the database. */
  thumbnailUrl?: string | null;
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
    // Intentionally has no default or seeded value. Existing categories remain
    // image-less until an owner populates a Cloudflare URL in MongoDB.
    thumbnailUrl: {
      type: String,
      trim: true,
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
