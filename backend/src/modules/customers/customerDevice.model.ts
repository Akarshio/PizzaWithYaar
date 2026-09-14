import mongoose, { Document, Model, Schema } from "mongoose";

export interface ICustomerDevice extends Document {
  customerId: mongoose.Types.ObjectId;
  token: string;
  platform: "android" | "ios";
  active: boolean;
  lastSeenAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const customerDeviceSchema = new Schema<ICustomerDevice>(
  {
    customerId: {
      type: Schema.Types.ObjectId,
      ref: "Customer",
      required: true,
      index: true,
    },
    token: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
    },
    platform: {
      type: String,
      enum: ["android", "ios"],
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
  { timestamps: true },
);

customerDeviceSchema.index({ customerId: 1, active: 1 });

export const CustomerDevice: Model<ICustomerDevice> =
  mongoose.models.CustomerDevice ??
  mongoose.model<ICustomerDevice>("CustomerDevice", customerDeviceSchema);
