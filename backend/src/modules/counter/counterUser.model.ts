import mongoose, {
  Document,
  Schema,
} from "mongoose";

export interface ICounterUser
  extends Document {
  userId: string;
  name: string;
  passwordHash: string;
  outletId: mongoose.Types.ObjectId;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const counterUserSchema =
  new Schema<ICounterUser>(
    {
      userId: {
        type: String,
        required: true,
        unique: true,
        index: true,
        lowercase: true,
        trim: true,
      },

      name: {
        type: String,
        required: true,
        trim: true,
      },

      passwordHash: {
        type: String,
        required: true,
      },

      outletId: {
        type: Schema.Types.ObjectId,
        ref: "Outlet",
        required: true,
        index: true,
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

export const CounterUser =
  mongoose.model<ICounterUser>(
    "CounterUser",
    counterUserSchema
  );
