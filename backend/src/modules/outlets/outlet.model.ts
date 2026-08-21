import mongoose, {
  Document,
  Schema,
} from "mongoose";

export interface IOutlet
  extends Document {
  code: string;
  name: string;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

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