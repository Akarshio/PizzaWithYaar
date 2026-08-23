import mongoose, {
  Document,
  Schema,
} from "mongoose";

export interface IVariant {
  name: string;
  price: number;
}

export interface IAddOn {
  name: string;

  prices: {
    regular?: number;
    medium?: number;
    big?: number;
  };
}

export interface IMenuItem
  extends Document {
  outletId: mongoose.Types.ObjectId;

  name: string;

  category: string;

  description?: string;

  variants: IVariant[];

  addOns: IAddOn[];

  active: boolean;
}

const variantSchema =
  new Schema<IVariant>(
    {
      name: {
        type: String,
        required: true,
        trim: true,
      },

      price: {
        type: Number,
        required: true,
      },
    },
    {
      _id: false,
    }
  );

const addOnSchema =
  new Schema<IAddOn>(
    {
      name: {
        type: String,
        required: true,
        trim: true,
      },

      prices: {
        regular: Number,
        medium: Number,
        big: Number,
      },
    },
    {
      _id: false,
    }
  );

const menuItemSchema =
  new Schema<IMenuItem>(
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

      category: {
        type: String,
        required: true,
        trim: true,
      },

      description: {
        type: String,
        trim: true,
      },

      variants: {
        type: [variantSchema],
        default: [],
      },

      addOns: {
        type: [addOnSchema],
        default: [],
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

// ============================================================
// UNIQUE MENU ITEM PER OUTLET + CATEGORY
//
// Allows:
// CHANDMARI + Veg Pizza + Peppy Paneer
// DHAKA     + Veg Pizza + Peppy Paneer
//
// Also allows:
// CHANDMARI + Veg Pizza + Peppy Paneer
// CHANDMARI + Volcano Pizza + Peppy Paneer
//
// But prevents exact duplicates.
// ============================================================

menuItemSchema.index(
  {
    outletId: 1,
    category: 1,
    name: 1,
  },
  {
    unique: true,
    name:
      "outletId_category_name_unique",
  }
);

export const MenuItem =
  mongoose.model<IMenuItem>(
    "MenuItem",
    menuItemSchema
  );