import {
  Document,
  Model,
  Schema,
  Types,
  model,
} from "mongoose";

export type AddressLabel =
  | "home"
  | "work"
  | "other";

export interface ICustomerAddress
  extends Document {
  customerId: Types.ObjectId;

  label: AddressLabel;

  receiverName: string;
  receiverPhone: string;

  addressLine1: string;
  addressLine2?: string;
  landmark?: string;
  city: string;
  state: string;
  pincode: string;

  latitude: number;
  longitude: number;

  isDefault: boolean;

  createdAt: Date;
  updatedAt: Date;
}

const customerAddressSchema =
  new Schema<ICustomerAddress>(
    {
      customerId: {
        type: Schema.Types.ObjectId,
        ref: "Customer",
        required: true,
        index: true,
      },

      label: {
        type: String,
        enum: [
          "home",
          "work",
          "other",
        ],
        required: true,
        default: "home",
      },

      receiverName: {
        type: String,
        required: true,
        trim: true,
        maxlength: 80,
      },

      receiverPhone: {
        type: String,
        required: true,
        trim: true,
      },

      addressLine1: {
        type: String,
        required: true,
        trim: true,
        maxlength: 200,
      },

      addressLine2: {
        type: String,
        trim: true,
        maxlength: 200,
      },

      landmark: {
        type: String,
        trim: true,
        maxlength: 120,
      },

      city: {
        type: String,
        required: true,
        trim: true,
        maxlength: 100,
      },

      state: {
        type: String,
        required: true,
        trim: true,
        maxlength: 100,
      },

      pincode: {
        type: String,
        required: true,
        trim: true,
        match: /^\d{6}$/,
      },

      latitude: {
        type: Number,
        required: true,
        min: -90,
        max: 90,
      },

      longitude: {
        type: Number,
        required: true,
        min: -180,
        max: 180,
      },

      isDefault: {
        type: Boolean,
        default: false,
        index: true,
      },
    },
    {
      timestamps: true,
    },
  );

customerAddressSchema.index({
  customerId: 1,
  createdAt: -1,
});

customerAddressSchema.index({
  customerId: 1,
  isDefault: 1,
});

const CustomerAddress: Model<ICustomerAddress> =
  model<ICustomerAddress>(
    "CustomerAddress",
    customerAddressSchema,
  );

export default CustomerAddress;