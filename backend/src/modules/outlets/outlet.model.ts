import mongoose, {
  Document,
  Schema,
} from "mongoose";

// ============================================================
// OUTLET LOCATION
// ============================================================

export interface IOutletLocation {
  address?: string;
  latitude?: number;
  longitude?: number;
}


// ============================================================
// OUTLET
// ============================================================

export interface IOutlet
  extends Document {
  code: string;
  name: string;
  active: boolean;

  location?: IOutletLocation;

  createdAt: Date;
  updatedAt: Date;
}


// ============================================================
// LOCATION SCHEMA
// ============================================================

const outletLocationSchema =
  new Schema<IOutletLocation>(
    {
      address: {
        type: String,
        trim: true,
      },

      latitude: {
        type: Number,
        min: -90,
        max: 90,
      },

      longitude: {
        type: Number,
        min: -180,
        max: 180,
      },
    },
    {
      _id: false,
    }
  );


// ============================================================
// OUTLET SCHEMA
// ============================================================

const outletSchema =
  new Schema<IOutlet>(
    {
      code: {
        type: String,
        required: true,
        unique: true,
        index: true,
        uppercase: true,
        trim: true,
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

      location: {
        type: outletLocationSchema,
        default: undefined,
      },
    },
    {
      timestamps: true,
    }
  );


export const Outlet =
  mongoose.model<IOutlet>(
    "Outlet",
    outletSchema
  );