import mongoose, {
  Document,
  Schema,
} from "mongoose";

export interface IVariant {
  name: string;
  price: number;
  active: boolean;
}

export interface IAddOn {
  name: string;
  active: boolean;

  prices: {
    regular?: number;
    medium?: number;
    big?: number;
  };
}

export interface IMenuItem
  extends Document {
  outletId: mongoose.Types.ObjectId;

  /** Stable identity shared deliberately by equivalent outlet menu records. */
  globalProductKey?: string | null;

  name: string;

  category: string;

  description?: string;

  imageUrl?: string;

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

      active: {
        type: Boolean,
        default: true,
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

      active: {
        type: Boolean,
        default: true,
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

      globalProductKey: {
        type: String,
        trim: true,
        lowercase: true,
        maxlength: 80,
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

      imageUrl: {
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

// The unique outlet/globalProductKey index is created only by the guarded Staging preflight script.
// Do not declare it here: Mongoose auto-indexing must not bypass the duplicate dry-run.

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