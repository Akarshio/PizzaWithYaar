import mongoose, {
  Document,
  Schema,
} from "mongoose";

export interface IAddOn extends Document {
  outletId: mongoose.Types.ObjectId;

  name: string;

  prices: {
    regular?: number;
    medium?: number;
    big?: number;
  };

  active: boolean;
}

const addOnSchema =
  new Schema<IAddOn>(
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

// ============================================================
// UNIQUE ADD-ON PER OUTLET
//
// Allows:
//
// CHANDMARI + Extra Cheese
// DHAKA     + Extra Cheese
//
// But prevents:
//
// CHANDMARI + Extra Cheese
// CHANDMARI + Extra Cheese
// ============================================================

addOnSchema.index(
  {
    outletId: 1,
    name: 1,
  },
  {
    unique: true,
    name: "outletId_name_unique",
  }
);

export const AddOn =
  mongoose.model<IAddOn>(
    "AddOn",
    addOnSchema
  );