import {
  Document,
  Model,
  Schema,
  model,
  Types,
} from "mongoose";

export interface ICustomerSession
  extends Document {
  customerId: Types.ObjectId;
  refreshTokenHash: string;
  /** Stable OTP request identity for retry-safe session creation. */
  otpRequestId?: string;
  deviceId?: string;
  expiresAt: Date;
  revokedAt?: Date | null;
  lastUsedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const customerSessionSchema =
  new Schema<ICustomerSession>(
    {
      customerId: {
        type: Schema.Types.ObjectId,
        ref: "Customer",
        required: true,
        index: true,
      },

      refreshTokenHash: {
        type: String,
        required: true,
        unique: true,
        index: true,
      },

      otpRequestId: {
        type: String,
        unique: true,
        sparse: true,
      },

      deviceId: {
        type: String,
        trim: true,
        index: true,
      },

      expiresAt: {
        type: Date,
        required: true,
        index: true,
      },

      revokedAt: {
        type: Date,
        default: null,
        index: true,
      },

      lastUsedAt: {
        type: Date,
        default: Date.now,
      },
    },
    {
      timestamps: true,
    },
  );

const CustomerSession: Model<ICustomerSession> =
  model<ICustomerSession>(
    "CustomerSession",
    customerSessionSchema,
  );

export default CustomerSession;
/** Ensure the OTP idempotency constraint exists even when Mongoose autoIndex is disabled. */
export const ensureOtpRequestSessionIndex = async (): Promise<void> => {
  await CustomerSession.collection.createIndex(
    { otpRequestId: 1 },
    {
      unique: true,
      sparse: true,
      name: "otpRequestId_1",
    },
  );
};
