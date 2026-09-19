import mongoose, { Document, Model, Schema } from "mongoose";

export type CustomerCodRestrictionStatus =
  | "active"
  | "released";

export type CustomerCodRestrictionReason =
  | "ADMIN_COD_BLOCK"
  | "LEGACY_COD_BLOCK";

export interface ICustomerCodRestriction
  extends Document {
  identityHash: string;
  status: CustomerCodRestrictionStatus;
  reasonCode: CustomerCodRestrictionReason;
  blockedAt: Date;
  releasedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const customerCodRestrictionSchema =
  new Schema<ICustomerCodRestriction>(
    {
      identityHash: {
        type: String,
        required: true,
        unique: true,
        index: true,
      },

      status: {
        type: String,
        enum: ["active", "released"],
        required: true,
        default: "active",
        index: true,
      },

      reasonCode: {
        type: String,
        enum: [
          "ADMIN_COD_BLOCK",
          "LEGACY_COD_BLOCK",
        ],
        required: true,
        default: "ADMIN_COD_BLOCK",
      },

      blockedAt: {
        type: Date,
        required: true,
        default: Date.now,
      },

      releasedAt: {
        type: Date,
        default: null,
      },
    },
    {
      timestamps: true,
    },
  );

export const CustomerCodRestriction: Model<ICustomerCodRestriction> =
  mongoose.models.CustomerCodRestriction ??
  mongoose.model<ICustomerCodRestriction>(
    "CustomerCodRestriction",
    customerCodRestrictionSchema,
  );

export default CustomerCodRestriction;
