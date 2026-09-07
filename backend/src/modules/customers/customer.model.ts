import {
  Document,
  Model,
  Schema,
  model,
} from "mongoose";

export interface ICustomer
  extends Document {
  phone: string;
  name: string;
  active: boolean;
  cashOnDeliveryEnabled: boolean;

  otpHash?: string;
  otpExpiresAt?: Date;
  otpLastSentAt?: Date;
  otpAttempts?: number;
  createdAt: Date;
  updatedAt: Date;
}

const customerSchema =
  new Schema<ICustomer>(
    {
      phone: {
        type: String,
        required: true,
        unique: true,
        index: true,
        trim: true,
      },

      name: {
        type: String,
        default: "",
        trim: true,
      },

      active: {
        type: Boolean,
        default: true,
        index: true,
      },

      cashOnDeliveryEnabled: {
        type: Boolean,
        default: true,
      },

      otpHash: {
        type: String,
        select: false,
      },

      otpExpiresAt: {
        type: Date,
        select: false,
      },

      otpLastSentAt: {
        type: Date,
        select: false,
      },

      otpAttempts: {
      type: Number,
     default: 0,
     select: false,
     },
    },
    {
      timestamps: true,
    },
  );

const Customer: Model<ICustomer> =
  model<ICustomer>(
    "Customer",
    customerSchema,
  );

export default Customer;