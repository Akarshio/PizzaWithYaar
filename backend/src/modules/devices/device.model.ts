import mongoose, {
  Document,
  Schema,
} from "mongoose";

export interface IRestaurantDevice
  extends Document {
  token: string;
  outletId?: mongoose.Types.ObjectId | null;
  adminId?: mongoose.Types.ObjectId | null;
  role?: "owner" | "manager";
  alertProtocolVersion: 1 | 2;
  appVersion?: string | null;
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
        default: null,
        index: true,
      },
      adminId: {
        type: Schema.Types.ObjectId,
        ref: "AdminUser",
        default: null,
        index: true,
      },
      role: {
        type: String,
        enum: ["owner", "manager"],
        default: undefined,
        index: true,
      },
      alertProtocolVersion: {
        type: Number,
        enum: [1, 2],
        default: 1,
        required: true,
      },
      appVersion: {
        type: String,
        trim: true,
        maxlength: 50,
        default: null,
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

restaurantDeviceSchema.index({ outletId: 1, active: 1, role: 1 });
restaurantDeviceSchema.index({ adminId: 1, active: 1, role: 1 });

export const RestaurantDevice =
  mongoose.model<IRestaurantDevice>(
    "RestaurantDevice",
    restaurantDeviceSchema,
  );