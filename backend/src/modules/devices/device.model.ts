import mongoose, {
  Document,
  Schema,
} from "mongoose";

export interface IRestaurantDevice
  extends Document {
  token: string;
  outletId: mongoose.Types.ObjectId;
  platform: "android";
  active: boolean;
  lastSeenAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const restaurantDeviceSchema =
  new Schema<IRestaurantDevice>(
    {
      token: {
        type: String,
        required: true,
        unique: true,
        index: true,
        trim: true,
      },

      outletId: {
        type: Schema.Types.ObjectId,
        ref: "Outlet",
        required: true,
        index: true,
      },

      platform: {
        type: String,
        enum: ["android"],
        default: "android",
        required: true,
      },

      active: {
        type: Boolean,
        default: true,
        index: true,
      },

      lastSeenAt: {
        type: Date,
        default: Date.now,
      },
    },
    {
      timestamps: true,
    },
  );

restaurantDeviceSchema.index({
  outletId: 1,
  active: 1,
});

export const RestaurantDevice =
  mongoose.model<IRestaurantDevice>(
    "RestaurantDevice",
    restaurantDeviceSchema,
  );